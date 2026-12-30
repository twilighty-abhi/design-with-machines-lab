import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l4c.ts'

const fetchStarter = `package main

import (
	"context"
	"errors"
	"fmt"
	"time"
)

// FetchWithin calls fetch with a context that expires after d.
// On timeout it returns an error like
// "fetch timed out after 2s: context deadline exceeded".
func FetchWithin(ctx context.Context, d time.Duration, fetch func(context.Context) (string, error)) (string, error) {
	// TODO: derive a context with a timeout, always cancel it,
	// and wrap context.DeadlineExceeded errors.
	_ = errors.Is
	return fetch(ctx)
}

func main() {
	fast := func(ctx context.Context) (string, error) { return "ok", nil }
	fmt.Println(FetchWithin(context.Background(), time.Second, fast))
}`

const fetchSolution = `package main

import (
	"context"
	"errors"
	"fmt"
	"time"
)

// FetchWithin calls fetch with a context that expires after d.
// On timeout it returns an error like
// "fetch timed out after 2s: context deadline exceeded".
func FetchWithin(ctx context.Context, d time.Duration, fetch func(context.Context) (string, error)) (string, error) {
	ctx, cancel := context.WithTimeout(ctx, d)
	defer cancel()
	s, err := fetch(ctx)
	if errors.Is(err, context.DeadlineExceeded) {
		return "", fmt.Errorf("fetch timed out after %v: %w", d, err)
	}
	return s, err
}

func main() {
	fast := func(ctx context.Context) (string, error) { return "ok", nil }
	fmt.Println(FetchWithin(context.Background(), time.Second, fast))
}`

const collectStarter = `package main

import (
	"fmt"
	"time"
)

// Collect gathers events until total time has passed since it was called.
func Collect(events <-chan string, total time.Duration) []string {
	var got []string
	for {
		select {
		case e := <-events:
			got = append(got, e)
		case <-time.After(total):
			return got
		}
	}
}

func main() {
	events := make(chan string, 3)
	events <- "a"
	events <- "b"
	fmt.Println(Collect(events, 50*time.Millisecond))
}`

const collectSolution = `package main

import (
	"fmt"
	"time"
)

// Collect gathers events until total time has passed since it was called.
func Collect(events <-chan string, total time.Duration) []string {
	var got []string
	timeout := time.After(total)
	for {
		select {
		case e := <-events:
			got = append(got, e)
		case <-timeout:
			return got
		}
	}
}

func main() {
	events := make(chan string, 3)
	events <- "a"
	events <- "b"
	fmt.Println(Collect(events, 50*time.Millisecond))
}`

export const lesson: Lesson = {
  id: 'l4-timeouts',
  moduleId: 'l4-m27-timeouts-deadlines',
  title: 'Timeouts and deadlines',
  minutes: 14,
  glossary: ['context', 'sd-timeout', 'synctest', 'select', 'durably-blocked'],
  objectives: [
    'Bound work with context.WithTimeout and context.WithDeadline and always defer cancel()',
    'Explain deadline propagation: a child can shorten but never extend its parent\'s deadline',
    'Recognize context.DeadlineExceeded and attach a cause with WithTimeoutCause (Go 1.21)',
    'Use time.After and time.Timer correctly in select loops, including Go 1.27\'s always-unbuffered timer channels',
    'Test timeout logic instantly and deterministically with testing/synctest',
  ],
  skills: ['concurrency', 'backend', 'testing'],
  intro: md(
    "Every call that waits on something outside your control (a database, another service, a lock held by slow code) needs an upper bound. Without one, a single stuck dependency turns into goroutines piling up, memory growing, and eventually an outage. A **timeout** says \"give up after this long\"; a **deadline** says \"give up at this moment\".",
    "In Go both are contexts. `context.WithTimeout(parent, 2*time.Second)` is shorthand for `context.WithDeadline(parent, time.Now().Add(2*time.Second))`. When the deadline passes, the runtime cancels the context: `Done()` closes and `Err()` returns `context.DeadlineExceeded`. Because the deadline travels inside the context, every function down the call chain shares one time budget, and none of them needs its own timeout parameter.",
    "For timing inside a single `select`, the `time` package gives you `time.After` and `time.Timer`. And to test any of this without slow, flaky sleeps, Go 1.25 made `testing/synctest` generally available: tests run in a bubble with a fake clock that jumps forward instantly.",
  ),
  analogy: md(
    "A deadline is the departure time printed on your boarding pass. Everyone in the chain (check-in, security, the gate) works against the same fixed time, not their own stopwatch. Security can decide to close its lane early, but nothing a gate agent does can make the plane leave later. A timeout is just \"departure = now + 2 hours\", written down once at the start.",
  ),
  visual: {
    spec: { kind: 'concurrency', props: { scenario: 'select' } },
    caption: md(
      "A **conceptual simulation** of a `select` with a `time.After` branch: whichever channel becomes ready first wins. A context deadline works the same way, with `<-ctx.Done()` as the timeout case, except that the deadline is shared by every function the context is passed to.",
    ),
  },
  internals: md(
    "### Context deadlines (documented behavior)",
    "- `WithDeadline(parent, d)` returns a context whose deadline is the **earlier** of `d` and the parent's deadline. If the parent's deadline is already earlier, the result is semantically just `WithCancel(parent)`.\n- `ctx.Deadline()` returns `(deadline, true)` if one is set. Use it to skip work that can't finish in the remaining budget or to pass a timeout to APIs that need a duration.\n- When the deadline passes, `Err()` returns `context.DeadlineExceeded`. Its error value also has a `Timeout() bool` method returning true, so code checking for `net.Error`-style timeouts recognizes it.\n- `WithTimeoutCause` / `WithDeadlineCause` (Go 1.21) set the value `context.Cause` returns when the deadline fires. `Err()` is still `DeadlineExceeded`.\n- The returned `cancel` must be called. It releases the context's timer and its registration in the parent as soon as the work is done, rather than when the deadline eventually fires.",
    "### Implementation detail",
    "A deadline context is a `*timerCtx`: a `cancelCtx` plus a `*time.Timer` created with `time.AfterFunc(d, ...)` that cancels it. No goroutine sleeps while waiting; the runtime's timer heap fires the callback.",
    "### time.After and time.Timer",
    "- `time.After(d)` returns a channel that receives the current time once, after `d`. Each call creates a **new** timer.\n- `time.NewTimer(d)` gives you a `*Timer` you can `Stop()` and `Reset()`.\n- Since Go 1.23, timers and tickers that are no longer referenced can be garbage-collected even if never stopped, so a `time.After` in a short-lived `select` no longer pins memory until it fires.\n- Since Go 1.23 timer channels are synchronous (unbuffered), so after `Stop` or `Reset` returns no stale value can be received. **Go 1.27 removed the `asynctimerchan` GODEBUG setting** that could restore the old buffered behavior: channels created by package `time` are now always unbuffered.",
  ),
  deepDive: md(
    "### Testing timeouts with testing/synctest",
    "Real-time tests are slow (you wait for the timeout) and flaky (a loaded CI machine runs late). `synctest.Test` (Go 1.25) runs a function in a **bubble** with a fake clock starting at midnight UTC 2000-01-01. Time only advances when every goroutine in the bubble is *durably blocked* (on bubble channels, `time.Sleep`, `sync.WaitGroup.Wait`, `sync.Cond.Wait`); then it jumps straight to the next timer. A 5-second timeout takes microseconds, and `time.Since(start)` is exactly 5s.",
    fence(`func TestHandlerTimeout(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		start := time.Now()
		err := handler(t.Context(), time.Hour) // the query never finishes
		if !errors.Is(err, context.DeadlineExceeded) {
			t.Fatalf("err = %v", err)
		}
		if got := time.Since(start); got != 100*time.Millisecond {
			t.Fatalf("took %v, want exactly 100ms", got)
		}
	})
}`),
    "Rules to remember: every goroutine started in the bubble must have exited when the function returns, otherwise `Test` panics with `deadlock: main bubble goroutine has exited but blocked goroutines remain`; and locking a `sync.Mutex` or doing real I/O is not durable blocking, so the fake clock won't advance past it. `synctest.Wait()` blocks until all other bubble goroutines are durably blocked; Go 1.27 adds `synctest.Sleep(d)`, exactly `time.Sleep(d)` followed by `synctest.Wait()`. The next module covers synctest in depth.",
    "### Budgets across services",
    "When a request fans out, give the whole request one deadline at the edge (e.g. in HTTP middleware) and let each downstream call use what's left. If a call needs a minimum to be useful, check `ctx.Deadline()` first and fail fast instead of starting work that will be cut off.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"context"
	"errors"
	"fmt"
	"time"
)

var ErrSLA = errors.New("exceeded 10ms SLA")

// slowQuery simulates a call that takes d unless ctx ends first.
func slowQuery(ctx context.Context, d time.Duration) (string, error) {
	select {
	case <-time.After(d):
		return "rows", nil
	case <-ctx.Done():
		return "", ctx.Err()
	}
}

func handler(ctx context.Context, queryTime time.Duration) error {
	ctx, cancel := context.WithTimeout(ctx, 100*time.Millisecond)
	defer cancel()
	res, err := slowQuery(ctx, queryTime)
	if err != nil {
		return fmt.Errorf("handler: %w", err)
	}
	fmt.Println("got", res)
	return nil
}

func main() {
	fmt.Println(handler(context.Background(), time.Millisecond))
	err := handler(context.Background(), time.Hour)
	fmt.Println(err, errors.Is(err, context.DeadlineExceeded))

	// A child can shorten its parent's deadline, never extend it.
	parent, cancel := context.WithTimeout(context.Background(), time.Second)
	defer cancel()
	child, cancelChild := context.WithTimeout(parent, time.Hour)
	defer cancelChild()
	pd, _ := parent.Deadline()
	cd, _ := child.Deadline()
	fmt.Println("child deadline == parent deadline:", cd.Equal(pd))

	// WithTimeoutCause records why the deadline mattered.
	ctx, cancelSLA := context.WithTimeoutCause(context.Background(), 10*time.Millisecond, ErrSLA)
	defer cancelSLA()
	<-ctx.Done()
	fmt.Println(ctx.Err(), "/", context.Cause(ctx))
}`,
    expectedOutput: `got rows
<nil>
handler: context deadline exceeded true
child deadline == parent deadline: true
context deadline exceeded / exceeded 10ms SLA`,
  },
  walkthrough: [
    { lines: [12, 20], text: "`slowQuery` stands in for any call that respects its context: it finishes after `d`, or returns `ctx.Err()` as soon as the context ends." },
    { lines: [22, 31], text: "`handler` sets a 100 ms budget for its work and defers `cancel()`. When the query returns early, `cancel` stops the deadline timer right away." },
    { lines: [34, 36], text: "A 1 ms query succeeds. A one-hour query is cut off after 100 ms: the error wraps `context.DeadlineExceeded`, so `errors.Is` finds it through `handler`'s `%w`." },
    { lines: [38, 45], text: "The child asked for an hour, but its parent ends in a second, so the child's deadline **is** the parent's. Deadlines only ever get shorter down the tree." },
    { lines: [47, 51], text: "`WithTimeoutCause` keeps `Err()` standard while `context.Cause` explains which limit was hit." },
  ],
  mistakes: [
    {
      title: 'Not calling cancel on a timeout context',
      wrong: `ctx, _ := context.WithTimeout(ctx, 5*time.Second)
return db.QueryContext(ctx, q)`,
      right: `ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
defer cancel()
return db.QueryContext(ctx, q)`,
      explanation: "Without `cancel`, the timer and the child's registration in its parent live until the deadline fires, for every call. Under load that's a steady leak of timers. `go vet` reports the discarded cancel function (`lostcancel`).",
    },
    {
      title: 'time.After inside a loop as an overall timeout',
      wrong: `for {
	select {
	case e := <-events:
		handle(e)
	case <-time.After(5 * time.Second): // restarts every iteration
		return
	}
}`,
      right: `timeout := time.After(5 * time.Second)
for {
	select {
	case e := <-events:
		handle(e)
	case <-timeout:
		return
	}
}`,
      explanation: "Each iteration creates a fresh timer, so as long as events keep arriving more often than every 5 seconds, the loop never times out. That is an *idle* timeout, not a total one. Create the timer once outside the loop (or use a context with a deadline).",
    },
    {
      title: 'Creating a fresh Background context deep in the call chain',
      wrong: `func (s *Store) Load(ctx context.Context, id string) (*Item, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	return s.query(ctx, id)
}`,
      right: `func (s *Store) Load(ctx context.Context, id string) (*Item, error) {
	ctx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	return s.query(ctx, id)
}`,
      explanation: "Starting from `context.Background()` discards the caller's deadline and cancellation: when the request times out after 2 seconds, this query keeps running for 30. Always derive from the `ctx` you were given.",
    },
  ],
  bestPractices: [
    "Set one deadline at the edge of a request and pass `ctx` down; inner calls may only tighten it.",
    "Follow every `WithTimeout`/`WithDeadline` with `defer cancel()`.",
    "Check `errors.Is(err, context.DeadlineExceeded)` rather than comparing error strings, and use `context.Cause` for the reason.",
    "Create a `time.After`/`time.NewTimer` outside a loop when it represents a total budget; use a context when the budget must cross function boundaries.",
    "Test timeout behavior with `testing/synctest` instead of real sleeps.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'Nested timeouts. What does this print?',
      code: `package main

import (
	"context"
	"fmt"
	"time"
)

func main() {
	outer, cancel := context.WithTimeout(context.Background(), 20*time.Millisecond)
	defer cancel()
	inner, cancelInner := context.WithTimeout(outer, time.Hour)
	defer cancelInner()

	<-inner.Done()
	fmt.Println(inner.Err())
	fmt.Println(outer.Err())
}`,
      answer: `context deadline exceeded
context deadline exceeded`,
      explanation: "The inner context's effective deadline is the outer's 20 ms. When it passes, the outer context is cancelled with `DeadlineExceeded`, and that error propagates to the child.",
    },
    {
      kind: 'mcq',
      prompt: 'What does Go 1.27 change about timer channels?',
      options: [
        'time.After now returns a buffered channel of capacity 1',
        'The asynctimerchan GODEBUG setting was removed: channels created by package time are always unbuffered (synchronous)',
        'time.After was deprecated in favor of context.WithTimeout',
        'Timers are no longer garbage collected until stopped',
      ],
      answer: 1,
      explanation: "Go 1.23 made timer channels synchronous and added `asynctimerchan` to opt out; Go 1.27 removed the opt-out. Since 1.23, unreferenced timers are also collectable without `Stop`.",
    },
    {
      kind: 'findbug',
      prompt: 'Requests have a 2 s deadline, but this lookup can run for 10 s after the request is gone. Click the line responsible.',
      code: `func (c *Client) Lookup(ctx context.Context, key string) (string, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	return c.get(ctx, key)
}`,
      bugLines: [2],
      explanation: "Deriving from `context.Background()` throws away the caller's deadline and cancellation. Use `context.WithTimeout(ctx, 10*time.Second)`: the result then ends at whichever is earlier.",
    },
    {
      kind: 'mcq',
      prompt: 'Inside `synctest.Test`, a goroutine calls `time.Sleep(time.Hour)` while the test goroutine waits for it on a bubble channel. How long does the test take in real time?',
      options: [
        'One hour',
        'Almost no time: when every bubble goroutine is durably blocked, the fake clock jumps to the next timer',
        'It never finishes, because fake time does not advance',
        'It panics: Sleep is not allowed in a bubble',
      ],
      answer: 1,
      explanation: "Both goroutines are durably blocked (sleep, receive on a bubble channel), so the bubble's clock advances straight to the sleep's end.",
    },
  ],
  exercises: [
    {
      id: 'l4-timeouts-ex1',
      title: 'Fetch with a time budget',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Implement `FetchWithin(ctx, d, fetch)`: call `fetch` with a context derived from `ctx` that expires after `d`, and always release it.",
        "If `fetch` fails with `context.DeadlineExceeded`, return `\"\"` and an error formatted as `fetch timed out after <d>: <err>` that still wraps the original (use `%v` for `d` and `%w` for the error). Otherwise return `fetch`'s results unchanged.",
        "The tests use `testing/synctest`, so a 5-second fake call takes no real time, and they check that your function returns after **exactly** 2 seconds of virtual time.",
      ),
      starter: fetchStarter,
      solution: fetchSolution,
      hints: [
        "`ctx, cancel := context.WithTimeout(ctx, d)` then `defer cancel()`.",
        "Call `fetch(ctx)` with the new context, not the original one.",
        "`if errors.Is(err, context.DeadlineExceeded) { return \"\", fmt.Errorf(\"fetch timed out after %v: %w\", d, err) }`.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"context"
	"errors"
	"testing"
	"testing/synctest"
	"time"
)

func after(d time.Duration, val string) func(context.Context) (string, error) {
	return func(ctx context.Context) (string, error) {
		select {
		case <-time.After(d):
			return val, nil
		case <-ctx.Done():
			return "", ctx.Err()
		}
	}
}

func TestFetchWithinTimesOut(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		start := time.Now()
		got, err := FetchWithin(context.Background(), 2*time.Second, after(5*time.Second, "slow"))
		if !errors.Is(err, context.DeadlineExceeded) {
			t.Fatalf("got %q, %v; want a context.DeadlineExceeded error", got, err)
		}
		if want := "fetch timed out after 2s: context deadline exceeded"; err.Error() != want {
			t.Fatalf("error = %q, want %q", err.Error(), want)
		}
		if elapsed := time.Since(start); elapsed != 2*time.Second {
			t.Fatalf("returned after %v of (virtual) time, want exactly 2s", elapsed)
		}
	})
}

func TestFetchWithinFast(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		start := time.Now()
		got, err := FetchWithin(context.Background(), 2*time.Second, after(time.Second, "fast"))
		if got != "fast" || err != nil {
			t.Fatalf("got %q, %v; want \\"fast\\", nil", got, err)
		}
		if elapsed := time.Since(start); elapsed != time.Second {
			t.Fatalf("returned after %v, want exactly 1s", elapsed)
		}
	})
}`,
      },
      expectedOutputDescription: 'Both tests pass instantly (virtual time).',
    },
    {
      id: 'l4-timeouts-ex2',
      title: 'A total timeout that never fires',
      kind: 'debug',
      difficulty: 'medium',
      prompt: md(
        "`Collect` should gather events for at most `total` time **since it was called** and then return them. With a steady stream of events it keeps collecting far longer than `total`.",
        "Fix it. The test (using `testing/synctest`) sends one event per second and calls `Collect(events, 3500*time.Millisecond)`: it must return after exactly 3.5 s with the first three events.",
      ),
      starter: collectStarter,
      solution: collectSolution,
      hints: [
        "How many timers does the loop create? When does each one start counting?",
        "`time.After(total)` inside the `select` is evaluated again on every iteration, so every event restarts the countdown.",
        "Create the timer once before the loop: `timeout := time.After(total)`, and select on `<-timeout`.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"fmt"
	"slices"
	"testing"
	"testing/synctest"
	"time"
)

func TestCollectStopsOnTime(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		events := make(chan string, 10)
		stop := make(chan struct{})
		finished := make(chan struct{})
		go func() { // one event per second, ten at most
			defer close(finished)
			for i := 1; i <= 10; i++ {
				select {
				case <-stop:
					return
				case <-time.After(time.Second):
					events <- fmt.Sprint("e", i)
				}
			}
		}()
		start := time.Now()
		got := Collect(events, 3500*time.Millisecond)
		elapsed := time.Since(start)
		close(stop)
		<-finished
		if elapsed != 3500*time.Millisecond {
			t.Errorf("Collect returned after %v, want exactly 3.5s", elapsed)
		}
		if want := []string{"e1", "e2", "e3"}; !slices.Equal(got, want) {
			t.Errorf("Collect = %v, want %v", got, want)
		}
	})
}`,
      },
      expectedOutputDescription: '`TestCollectStopsOnTime` passes.',
    },
  ],
  summary: [
    'WithTimeout(ctx, d) is WithDeadline(ctx, now+d); when it passes, Done closes and Err returns context.DeadlineExceeded.',
    'Deadlines propagate: a child can only shorten its parent\'s deadline. Always derive from the ctx you were given.',
    'Always defer cancel() to release the timer as soon as the work is done.',
    'time.After in a loop is a per-iteration timer; hoist it out for a total timeout. Timer channels are always unbuffered as of Go 1.27.',
    'testing/synctest (Go 1.25) runs timeout tests on a fake clock: instant, exact and deterministic.',
  ],
  furtherReading: [
    { title: 'context.WithTimeout', url: 'https://pkg.go.dev/context#WithTimeout', kind: 'package' },
    { title: 'Package time: Timer', url: 'https://pkg.go.dev/time#Timer', kind: 'package' },
    { title: 'Package testing/synctest', url: 'https://pkg.go.dev/testing/synctest', kind: 'package' },
    { title: 'Go blog: Testing concurrent code with testing/synctest', url: 'https://go.dev/blog/synctest', kind: 'blog' },
  ],
  thinking: {
    model: 'A deadline is a budget handed down the call chain: each layer may spend less than it was given, never more. The edge of the request sets the total, and every call below inherits what is left.',
    questions: [
      'What is the total budget for this request, and where is it set?',
      'Does each downstream call get the remaining budget through ctx, or a fresh Background with none?',
      'Is cancel deferred for every `WithTimeout` and `WithDeadline`?',
      'When the deadline hits, can callers tell (`DeadlineExceeded`, a cause) and react sensibly?',
      "Is a select loop's timer an idle timeout or an overall deadline?",
    ],
    approach: [
      'Set one deadline at the edge (handler or job start) with `WithTimeout`.',
      'Pass ctx through every layer; never start `context.Background()` in the middle of a request.',
      "Give sub-calls their own shorter timeout only when they need one, remembering it cannot exceed the parent's.",
      'Check errors with `errors.Is(err, context.DeadlineExceeded)` and attach causes with `WithTimeoutCause`.',
      'Test in a `testing/synctest` bubble so timeouts fire instantly on a fake clock.',
    ],
    rulesOfThumb: [
      "A child timeout longer than the parent's remaining time is silently capped by the parent.",
      'Every outbound network call needs a deadline; without one a slow dependency holds your goroutine indefinitely.',
      'Leave headroom: a downstream budget a little below yours lets you return a useful error before your caller gives up.',
    ],
    misconceptions: [
      {
        myth: '`WithTimeout(ctx, 10*time.Second)` guarantees the work gets 10 seconds.',
        reality: "It gets the smaller of 10 seconds and whatever remains of the parent's deadline.",
      },
    ],
    models: ['tails-not-averages', 'what-if-it-fails'],
  },
}
