import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l4c.ts'

export const lesson: Lesson = {
  id: 'l4-goroutine-leaks',
  moduleId: 'l4-m30-common-mistakes',
  title: 'Goroutine leaks',
  minutes: 14,
  glossary: ['goroutine-leak', 'goroutineleak-profile', 'synctest', 'pprof', 'context'],
  objectives: [
    'Explain what a goroutine leak is and why the garbage collector does not reclaim leaked goroutines',
    'Recognize the common leak shapes: abandoned senders, receivers on channels nobody closes, ignored contexts',
    'Find leaks with runtime.NumGoroutine, the goroutine profile, and the goroutineleak profile (GA in Go 1.27)',
    'Prevent leaks by giving every goroutine a guaranteed way to finish, and test for it',
  ],
  skills: ['concurrency', 'performance', 'production'],
  intro: md(
    "A **goroutine leak** is a goroutine that will never finish: it is blocked forever on a channel, a lock or a condition that nothing will ever satisfy, or it loops forever without a way to stop. Each one keeps its stack (at least a few KiB) and everything its stack references alive. One leak per request in a busy server adds up to millions of goroutines and gigabytes of memory, usually discovered by an out-of-memory kill days after a deploy.",
    "Go does not garbage-collect blocked goroutines: a goroutine is a root, not an object, and the runtime can't generally know whether it will ever be woken. So the rule is a design rule: **whenever you start a goroutine, know how it will stop**.",
    "Go 1.27 helps find violations. The new **`goroutineleak` profile** (an experiment in Go 1.26, generally available in 1.27) uses the garbage collector to find goroutines blocked on a channel, mutex or condition variable that no running goroutine can reach anymore, which means nothing can ever unblock them.",
  ),
  analogy: md(
    "A leaked goroutine is a waiter who was told \"wait here until table 7 calls you\", after table 7 has already paid and left. Nobody will ever call; the waiter stands there for the rest of the shift, taking up space and drawing a salary. Each one is cheap. A restaurant that strands one waiter per customer runs out of floor space by dinner.",
  ),
  visual: {
    spec: { kind: 'concurrency', props: { scenario: 'unbuffered' } },
    caption: md(
      "A **conceptual simulation** of an unbuffered channel: a send blocks until a receiver arrives. The most common leak is exactly this send with the receiver gone: a caller that stopped listening (it took the first result, hit a timeout, or returned an error), leaving the sender blocked forever.",
    ),
  },
  internals: md(
    "### Why the runtime can't just collect them",
    "A blocked goroutine is waiting on a synchronization object. In general, something might still wake it: another goroutine, a timer, a global variable someone will use later. The runtime keeps every goroutine until it returns, and its stack keeps everything it references alive. That is the specified behavior: nothing in the language allows a goroutine to be discarded while blocked.",
    "### The goroutineleak profile (Go 1.27)",
    "From the Go 1.27 release notes: a leaked goroutine is one blocked on some concurrency primitive (channels, `sync.Mutex`, `sync.Cond`, ...) that **cannot possibly become unblocked**. The runtime detects them with a special GC cycle: if goroutine G is blocked on primitive P, and P is not reachable from any runnable goroutine (or from goroutines those could unblock), then nothing can ever unblock G.",
    "- Use it with `pprof.Lookup(\"goroutineleak\")` from `runtime/pprof`, or the `net/http/pprof` endpoint `/debug/pprof/goroutineleak`.\n- Writing the profile first runs that leak-detecting GC, then reports the leaked goroutines' stacks.\n- It **under-reports** by design: a goroutine blocked on a channel reachable from a global variable, or from a local variable of a runnable goroutine, is not flagged, because something *could* still use that channel. It has no false positives of the \"this might still wake up\" kind.",
    "Recorded output (Go 1.27.5) of `pprof.Lookup(\"goroutineleak\").WriteTo(os.Stdout, 1)` in a small program that calls a `firstResult(3)` like the example's twice (its send is on line 13 of that file):",
    fence(`goroutineleak profile: total 4
4 @ 0x47d88a 0x41421c 0x413e17 0x4dea65 0x4835c1
#	0x4dea64	main.firstResult.func1+0x84	/tmp/play/main.go:13`, 'text'),
    "Four goroutines, all parked at the same line: the send in `firstResult`'s closure.",
    "### Other tools",
    "- `runtime.NumGoroutine()`: a cheap gauge. Export it as a metric; steady growth under steady load is the classic leak signature.\n- The `goroutine` profile (`/debug/pprof/goroutine?debug=2`) dumps every goroutine's stack with its wait reason and how long it has been blocked (e.g. `[chan send, 42 minutes]`). Thousands of goroutines with the same stack are a leak.\n- In tests, `testing/synctest` fails a test whose goroutines are still blocked when it returns.",
  ),
  deepDive: md(
    "### The usual suspects",
    "1. **Abandoned sender**: send on an unbuffered channel after the receiver gave up (timeout, first-result-wins, early error return). Fix: buffer the channel for all possible sends, or select on `ctx.Done()` while sending.\n2. **Receiver waiting for a close that never comes**: `for v := range ch` where the producer returns early on an error without `close(ch)`. Fix: `defer close(ch)` in the producer.\n3. **Ignored context**: a worker loop that never checks `ctx.Done()`.\n4. **Forgotten timers and tickers**: before Go 1.23 an unstopped `time.Ticker` was never collected; since Go 1.23 unreferenced timers and tickers are collectable, but a goroutine looping over `ticker.C` still runs forever unless told to stop.\n5. **Locks never released**: a goroutine blocked on a `Mutex` whose holder returned early without `Unlock`.",
    "### A checklist for every `go` statement",
    "- What does this goroutine block on, and who will unblock it in **every** outcome (success, error, timeout, cancellation)?\n- Does the goroutine's owner wait for it to finish (`WaitGroup`, errgroup, a done channel)?\n- If its result is no longer wanted, can it still complete its final send (buffer) or notice (context)?",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"bytes"
	"fmt"
	"runtime"
	"runtime/pprof"
	"strings"
	"time"
)

// firstResult asks several replicas and returns the fastest answer.
// BUG: the slower replicas block forever on the unbuffered send.
func firstResult(replicas int) string {
	ch := make(chan string)
	for i := range replicas {
		go func() { ch <- fmt.Sprint("replica ", i) }()
	}
	return <-ch
}

// firstResultFixed gives every sender a slot, so all of them can finish.
func firstResultFixed(replicas int) string {
	ch := make(chan string, replicas)
	for i := range replicas {
		go func() { ch <- fmt.Sprint("replica ", i) }()
	}
	return <-ch
}

// leakProfile runs the goroutineleak profile (Go 1.27) until it reports
// want leaked goroutines, or gives up after about a second.
func leakProfile(want int) (int, string) {
	p := pprof.Lookup("goroutineleak")
	var buf bytes.Buffer
	for range 100 {
		buf.Reset()
		p.WriteTo(&buf, 1) // runs a leak-detecting GC first
		if p.Count() >= want {
			break
		}
		time.Sleep(10 * time.Millisecond)
	}
	return p.Count(), buf.String()
}

func main() {
	for range 2 {
		firstResult(3)
	}
	n, report := leakProfile(4)
	fmt.Println("leaked goroutines:", n)
	fmt.Println("leak site found:", strings.Contains(report, "main.firstResult.func1"))

	for range 2 {
		firstResultFixed(3)
	}
	time.Sleep(50 * time.Millisecond) // let the fixed senders finish
	n, _ = leakProfile(4)
	fmt.Println("still leaked after the fix:", n)
	fmt.Println("goroutines alive:", runtime.NumGoroutine())
}`,
    expectedOutput: `leaked goroutines: 4
leak site found: true
still leaked after the fix: 4
goroutines alive: 5`,
  },
  walkthrough: [
    { lines: [12, 20], text: "`firstResult` starts one goroutine per replica and returns the first answer. The other senders block forever on the unbuffered `ch`: two leaks per call." },
    { lines: [22, 29], text: "The fix: a buffer with room for every sender. Each goroutine completes its send and exits, whether or not anyone reads the value; the channel is then garbage." },
    { lines: [31, 45], text: "`leakProfile` writes the `goroutineleak` profile, which first runs a leak-detecting GC, and reads its count. It retries briefly because a freshly started goroutine isn't blocked (and so isn't leaked) until it has reached its send." },
    { lines: [47, 53], text: "Two buggy calls leak 2 goroutines each. The profile finds exactly 4 and its stacks name `main.firstResult.func1`, the closure on line 17." },
    { lines: [55, 61], text: "The fixed version leaks nothing, but the 4 old leaks are still there: leaked goroutines are never reclaimed while the process runs. `NumGoroutine` counts `main` plus the 4 stuck senders." },
  ],
  mistakes: [
    {
      title: 'Timing out on a result but leaving the worker blocked',
      wrong: `ch := make(chan string)
go func() { ch <- fetch() }()
select {
case r := <-ch:
	return r, nil
case <-time.After(time.Second):
	return "", ErrTimeout // fetch's goroutine blocks forever on ch
}`,
      right: `ch := make(chan string, 1) // room for the late result
go func() { ch <- fetch() }()
select {
case r := <-ch:
	return r, nil
case <-time.After(time.Second):
	return "", ErrTimeout
}`,
      explanation: "After the timeout nobody receives from `ch`, so the unbuffered send never completes. A buffer of 1 lets the late sender finish and exit. Better still, pass a context to `fetch` so it stops working, not just stops blocking.",
    },
    {
      title: 'Producer returns early without closing',
      wrong: `go func() {
	for _, line := range lines {
		if err := validate(line); err != nil {
			return // consumers ranging over out wait forever
		}
		out <- line
	}
	close(out)
}()`,
      right: `go func() {
	defer close(out) // closes on every path
	for _, line := range lines {
		if err := validate(line); err != nil {
			return
		}
		out <- line
	}
}()`,
      explanation: "A `for range out` loop ends only when `out` is closed. Any early `return` that skips `close` leaks every consumer. `defer close(out)` covers all paths, including panics.",
    },
    {
      title: 'Fan-in that ignores cancellation',
      wrong: `for _, in := range inputs {
	go func() {
		for v := range in {
			out <- v // blocks forever once the consumer stops reading
		}
	}()
}`,
      right: `for _, in := range inputs {
	wg.Go(func() {
		for v := range in {
			select {
			case out <- v:
			case <-ctx.Done():
				return
			}
		}
	})
}
go func() { wg.Wait(); close(out) }()`,
      explanation: "When the consumer stops early and cancels, the forwarding goroutines must be able to give up their pending send. Selecting on `ctx.Done()` makes every send abandonable; the WaitGroup lets `out` be closed exactly once, after all forwarders exit.",
    },
  ],
  bestPractices: [
    "For every `go` statement, be able to say how the goroutine ends in each outcome: success, error, timeout and cancellation.",
    "Buffer result channels for all senders when the receiver may stop listening, or select on `ctx.Done()` around sends.",
    "`defer close(ch)` in the goroutine that owns `ch`.",
    "Export `runtime.NumGoroutine()` as a metric and enable `net/http/pprof` (on an internal port) so `/debug/pprof/goroutine` and `/debug/pprof/goroutineleak` are available in production.",
    "Run concurrency tests inside `testing/synctest` so leftover blocked goroutines fail the test.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'A goroutine is blocked forever receiving from a channel that no other goroutine references anymore. What does the garbage collector do?',
      options: [
        'Collects the goroutine and the channel during the next GC cycle',
        'Nothing in a normal GC cycle: the goroutine and everything it references stay alive; the goroutineleak profile (Go 1.27) can report it',
        'Panics with "goroutine leak detected"',
        'Closes the channel so the receive returns the zero value',
      ],
      answer: 1,
      explanation: "Goroutines are never discarded while blocked. Go 1.27's leak profile runs a special GC to *detect* such goroutines, but it reports them; it doesn't free them.",
    },
    {
      kind: 'mcq',
      prompt: 'Why might the goroutineleak profile NOT report a goroutine blocked forever on a channel stored in a package-level variable?',
      options: [
        'Package-level channels are always buffered',
        'Detection is based on reachability: a channel reachable from a global could still be used by some goroutine, so the runtime cannot prove the goroutine is stuck',
        'The profile only looks at goroutines started in main',
        'It only reports mutex waits, not channel operations',
      ],
      answer: 1,
      explanation: "The release notes call this out: leaks through primitives reachable from globals or from runnable goroutines' locals may be missed. The profile under-reports rather than guessing.",
    },
    {
      kind: 'findbug',
      prompt: 'Under load this service\'s goroutine count grows without bound. Click the line where goroutines get stuck.',
      code: `func (s *Service) Lookup(ctx context.Context, key string) (string, error) {
	res := make(chan string)
	go func() {
		res <- s.backend.Get(key)
	}()
	select {
	case v := <-res:
		return v, nil
	case <-ctx.Done():
		return "", ctx.Err()
	}
}`,
      bugLines: [4],
      explanation: "When `ctx` ends first, `Lookup` returns and nobody will ever receive from `res`, so the send on line 4 blocks forever. Make `res` buffered (`make(chan string, 1)`) and ideally pass `ctx` to the backend.",
    },
    {
      kind: 'mcq',
      prompt: 'Which observation most strongly suggests a goroutine leak in production?',
      options: [
        'runtime.NumGoroutine() is above 10,000',
        'runtime.NumGoroutine() rises steadily under constant load and never comes back down',
        'GC pauses are long',
        'CPU usage is at 100%',
      ],
      answer: 1,
      explanation: "A large but stable count can be normal for a busy server. Monotonic growth at a steady request rate means goroutines are started faster than they finish.",
    },
  ],
  exercises: [
    {
      id: 'l4-goroutine-leaks-ex1',
      title: 'Stop leaking on timeout',
      kind: 'debug',
      difficulty: 'easy',
      prompt: md(
        "`FetchWithTimeout` returns `false` if `fetch` takes longer than `timeout`. Every timeout leaks a goroutine. Fix the leak without changing the function's signature or behavior.",
        "The test runs inside `testing/synctest`: after a timeout it lets the slow fetch finish, and if that goroutine is still blocked when the test returns, `synctest.Test` fails with `main bubble goroutine has exited but blocked goroutines remain`.",
      ),
      starter: `package main

import (
	"fmt"
	"time"
)

// FetchWithTimeout runs fetch in a goroutine and waits at most timeout.
// It reports false if fetch was too slow.
func FetchWithTimeout(timeout time.Duration, fetch func() string) (string, bool) {
	ch := make(chan string)
	go func() { ch <- fetch() }()
	select {
	case r := <-ch:
		return r, true
	case <-time.After(timeout):
		return "", false
	}
}

func main() {
	fast := func() string { return "fresh data" }
	fmt.Println(FetchWithTimeout(time.Second, fast))
}`,
      solution: `package main

import (
	"fmt"
	"time"
)

// FetchWithTimeout runs fetch in a goroutine and waits at most timeout.
// It reports false if fetch was too slow.
func FetchWithTimeout(timeout time.Duration, fetch func() string) (string, bool) {
	ch := make(chan string, 1)
	go func() { ch <- fetch() }()
	select {
	case r := <-ch:
		return r, true
	case <-time.After(timeout):
		return "", false
	}
}

func main() {
	fast := func() string { return "fresh data" }
	fmt.Println(FetchWithTimeout(time.Second, fast))
}`,
      hints: [
        "After the timeout branch wins, who will ever receive from `ch`?",
        "The goroutine running `fetch` blocks on `ch <- fetch()` because the channel is unbuffered and the receiver is gone.",
        "Give the channel room for the one value: `make(chan string, 1)`. The late send then completes and the goroutine exits.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"testing"
	"testing/synctest"
	"time"
)

func TestFast(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		r, ok := FetchWithTimeout(time.Second, func() string { return "hi" })
		if !ok || r != "hi" {
			t.Fatalf("got %q, %v; want \\"hi\\", true", r, ok)
		}
	})
}

// If the slow fetch's goroutine is still blocked when this function
// returns, synctest.Test fails the test with
// "main bubble goroutine has exited but blocked goroutines remain".
func TestTimeoutDoesNotLeak(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		slow := func() string {
			time.Sleep(2 * time.Second)
			return "late"
		}
		r, ok := FetchWithTimeout(time.Second, slow)
		if ok || r != "" {
			t.Fatalf("got %q, %v; want \\"\\", false", r, ok)
		}
		synctest.Sleep(5 * time.Second) // plenty of time for the fetch to finish
	})
}`,
      },
      expectedOutputDescription: 'Both tests pass.',
    },
    {
      id: 'l4-goroutine-leaks-ex2',
      title: 'A fan-in that cleans up after itself',
      kind: 'debug',
      difficulty: 'medium',
      prompt: md(
        "`Merge` forwards values from several input channels to one output channel and closes it when all inputs are done. But when the consumer stops reading early and cancels `ctx`, the forwarding goroutines stay blocked on `out <- v` forever.",
        "Fix `Merge` so that after `ctx` is cancelled every goroutine it started exits and `out` gets closed. The test reads three values from two infinite inputs, cancels, waits for the bubble to settle with `synctest.Wait()`, and expects `out` to be closed.",
      ),
      starter: `package main

import (
	"context"
	"fmt"
	"sync"
)

// Merge forwards values from every input channel to one output channel.
// The output is closed when all inputs are closed or ctx is cancelled;
// either way, every goroutine Merge started exits.
func Merge(ctx context.Context, inputs ...<-chan int) <-chan int {
	out := make(chan int)
	var wg sync.WaitGroup
	for _, in := range inputs {
		wg.Go(func() {
			for v := range in {
				out <- v
			}
		})
	}
	go func() {
		wg.Wait()
		close(out)
	}()
	return out
}

func main() {
	a, b := make(chan int), make(chan int)
	go func() { a <- 1; close(a) }()
	go func() { b <- 2; close(b) }()
	sum := 0
	for v := range Merge(context.Background(), a, b) {
		sum += v
	}
	fmt.Println(sum)
}`,
      solution: `package main

import (
	"context"
	"fmt"
	"sync"
)

// Merge forwards values from every input channel to one output channel.
// The output is closed when all inputs are closed or ctx is cancelled;
// either way, every goroutine Merge started exits.
func Merge(ctx context.Context, inputs ...<-chan int) <-chan int {
	out := make(chan int)
	var wg sync.WaitGroup
	for _, in := range inputs {
		wg.Go(func() {
			for v := range in {
				select {
				case out <- v:
				case <-ctx.Done():
					return
				}
			}
		})
	}
	go func() {
		wg.Wait()
		close(out)
	}()
	return out
}

func main() {
	a, b := make(chan int), make(chan int)
	go func() { a <- 1; close(a) }()
	go func() { b <- 2; close(b) }()
	sum := 0
	for v := range Merge(context.Background(), a, b) {
		sum += v
	}
	fmt.Println(sum)
}`,
      hints: [
        "The only place a forwarding goroutine can get stuck is the send `out <- v`.",
        "Make the send abandonable: `select { case out <- v: case <-ctx.Done(): return }`.",
        "The existing `wg.Wait(); close(out)` goroutine then closes `out` once every forwarder has returned.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"context"
	"testing"
	"testing/synctest"
)

// busy is an upstream that always has more values ready and is never
// closed, so a forwarder that ignores ctx always gets stuck sending.
func busy(start, n int) <-chan int {
	ch := make(chan int, n)
	for i := range n {
		ch <- start + i
	}
	return ch
}

func TestMergeAll(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		a, b := make(chan int), make(chan int)
		go func() { a <- 1; a <- 2; close(a) }()
		go func() { b <- 10; close(b) }()
		sum := 0
		for v := range Merge(t.Context(), a, b) {
			sum += v
		}
		if sum != 13 {
			t.Fatalf("sum = %d, want 13", sum)
		}
	})
}

func TestMergeStopsOnCancel(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		ctx, cancel := context.WithCancel(t.Context())
		out := Merge(ctx, busy(0, 50), busy(1000, 50))
		for range 3 {
			<-out // the consumer only wants three values
		}
		cancel()
		synctest.Wait() // let every goroutine react to the cancellation
		select {
		case v, ok := <-out:
			if ok {
				t.Fatalf("Merge still sending (%d) after cancel: its goroutines leak", v)
			}
		default:
			t.Fatal("out was not closed after cancel: Merge's goroutines are stuck")
		}
	})
}`,
      },
      expectedOutputDescription: 'Both tests pass.',
    },
  ],
  summary: [
    'A goroutine leak is a goroutine that can never finish; it pins its stack and everything it references.',
    'Blocked goroutines are never garbage-collected, so every go statement needs a guaranteed exit path.',
    'Common causes: senders whose receiver left, receivers on channels never closed, workers that ignore ctx.',
    'Find them with NumGoroutine trends, the goroutine profile, and the goroutineleak profile, GA in Go 1.27.',
    'Prevent them with buffered result channels, defer close, select on ctx.Done(), and test them with synctest.',
  ],
  furtherReading: [
    { title: 'Go 1.27 release notes', url: 'https://go.dev/doc/go1.27', kind: 'official' },
    { title: 'Package runtime/pprof', url: 'https://pkg.go.dev/runtime/pprof', kind: 'package' },
    { title: 'Package net/http/pprof', url: 'https://pkg.go.dev/net/http/pprof', kind: 'package' },
    { title: 'Go Concurrency Patterns: Pipelines and cancellation', url: 'https://go.dev/blog/pipelines', kind: 'blog' },
  ],
	thinking: {
		model: 'Every `go` statement opens a tab that someone must close. A goroutine ends only when its function returns, so for each one ask: which event lets it return, and who guarantees that event happens, even on the error path and the timeout path?',
		questions: [
			'What is this goroutine blocked on right now: a send, a receive, a lock, or I/O?',
			'If the caller gives up early (timeout, error, return), who is left waiting on the other end of that channel?',
			'Which context does it watch, and does every blocking operation select on `ctx.Done()`?',
			'Who closes the channel this goroutine ranges over, and on which code paths?',
			'Is the goroutine count flat under steady load, or does it climb with every request?',
		],
		approach: [
			'List every `go` statement on the path and write next to each the exact condition that makes it return.',
			'Walk the unhappy paths (early return, timeout, panic recovery, cancelled context) and check each condition still happens.',
			'For each channel operation that can block, make sure the other side is guaranteed to exist, or give the send a buffer or a `select` with `ctx.Done()`.',
			'Confirm in production with a `runtime.NumGoroutine` metric and the goroutine profile, grouping stacks by the line they are parked on.',
			'Lock the fix in with a test that checks the goroutine count returns to its baseline, or a `testing/synctest` bubble.',
		],
		rulesOfThumb: [
			'If you cannot say in one sentence how a goroutine stops, it leaks; the exception is a deliberate process-lifetime goroutine, which should still stop on shutdown.',
			'A result channel for a single worker gets a buffer of 1 so the worker can always deliver and exit, even if nobody is listening any more.',
			'Thousands of goroutines parked on the same line in a profile is almost always a leak, not load.',
			'Whoever starts a goroutine owns its shutdown; pass it a context and wait for it before returning.',
		],
		misconceptions: [
			{ myth: 'The garbage collector cleans up goroutines that nobody references any more.', reality: 'A blocked goroutine is a GC root; it and everything it references stay in memory until the process exits.' },
			{ myth: 'A timeout on the caller side stops the work.', reality: 'The timeout only stops the caller waiting. The worker keeps running, and keeps blocking, unless it watches the same context.' },
		],
		models: ['one-owner-per-resource', 'what-if-it-fails', 'run-it-in-your-head'],
	},
}
