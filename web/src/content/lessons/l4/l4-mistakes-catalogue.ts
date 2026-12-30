import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l4c.ts'

export const lesson: Lesson = {
  id: 'l4-mistakes-catalogue',
  moduleId: 'l4-m30-common-mistakes',
  title: 'A catalogue of concurrency bugs',
  minutes: 16,
  glossary: ['data-race', 'race-condition', 'deadlock', 'goroutine-leak', 'copylocks', 'nil-channel', 'loop-variable'],
  objectives: [
    'Recognize the classic Go concurrency bugs on sight: WaitGroup misuse, double close, send on closed, copied locks, nil channels, loop-variable capture',
    'Know which of them the compiler, go vet, the runtime or the race detector catches, and which nothing catches',
    'Explain why loop-variable capture depends on the go version in go.mod (per-iteration variables since Go 1.22)',
    'Fix each bug with the idiomatic pattern',
  ],
  skills: ['concurrency'],
  intro: md(
    "Most concurrency bugs in Go code fall into a small number of recurring shapes. Once you know them, code review gets much faster: you scan each `go` statement, each `close`, each `sync` value, and ask a handful of questions. This lesson is that list, with the tool that catches each bug (if any) and the fix.",
    "Some bugs are loud: the runtime panics (`close of closed channel`, `send on closed channel`, `sync: negative WaitGroup counter`) or kills the program (`all goroutines are asleep`, `concurrent map writes`, `sync: unlock of unlocked mutex`). Some are caught statically by `go vet` (copied locks, `WaitGroup.Add` inside the new goroutine, discarded cancel functions). The dangerous ones are silent: data races only `-race` sees, and race conditions and leaks that nothing reports until production.",
  ),
  analogy: md(
    "A pilot's pre-flight checklist. Experienced pilots don't skip it, because the failures it guards against are rare, quick to check for, and catastrophic when missed. Every `go` statement and every `close` gets the same short checklist.",
  ),
  visual: {
    spec: { kind: 'concurrency', props: { scenario: 'goroutines', workers: 3 } },
    caption: md(
      "**Drill 1, conceptual simulation:** `main` starts goroutines and returns. When `main` returns, the program exits and the goroutines die mid-work: no error, just missing output. Toggle the **WaitGroup fix** to see `main` wait. (With the fix, the Add happens in `main` before each `go`, never inside the goroutine.)",
    ),
  },
  moreVisuals: [
    {
      spec: { kind: 'concurrency', props: { scenario: 'race', workers: 3 } },
      caption: md("**Drill 2, conceptual simulation:** unsynchronized `counter++`. Silent unless you run `-race`; find the interleaving that loses an update."),
    },
    {
      spec: { kind: 'concurrency', props: { scenario: 'deadlock', workers: 2 } },
      caption: md("**Drill 3, conceptual simulation:** `wg.Wait()` before draining an unbuffered results channel. Loud: the runtime reports `all goroutines are asleep`. Apply the fix and compare."),
    },
  ],
  internals: md(
    "### Who catches what",
    "- **Compiler**: sending on a receive-only channel (`invalid operation: cannot send to receive-only channel`), closing a receive-only channel.\n- **go vet** (run it explicitly, e.g. in CI: the small subset of checks that `go test` runs automatically does not include these three): `copylocks` (copying values containing `sync.Mutex`, `WaitGroup`, `Once`, atomics), `waitgroup` (Go 1.25: `WaitGroup.Add called from inside new goroutine`), `lostcancel` (discarded cancel functions).\n- **Runtime panics** (recoverable): `close of closed channel`, `close of nil channel`, `send on closed channel`, `sync: negative WaitGroup counter`.\n- **Runtime fatal errors** (not recoverable): `all goroutines are asleep - deadlock!`, `concurrent map writes` (best-effort detection), `sync: unlock of unlocked mutex`.\n- **Race detector** (`-race`, needs cgo): data races that execute during the run.\n- **goroutineleak profile** (Go 1.27): goroutines blocked on unreachable primitives.\n- **Nothing**: race conditions without data races, partial deadlocks in busy programs, unbounded goroutine creation.",
    "### Loop variables and the go directive",
    "Before Go 1.22, a `for` loop had **one** variable shared by all iterations, so `go func() { use(i) }()` in a loop typically saw the final value. Since Go 1.22, each iteration of a `for` loop gets a fresh variable. The new semantics apply to a module based on the **`go` line in its `go.mod`**: a module that says `go 1.21` still compiles with the old shared variable even on a Go 1.27 toolchain. Old code may still pass the variable explicitly (`go func(i int) { ... }(i)`) or copy it (`i := i`); both are harmless but unnecessary under `go 1.22` and later.",
    "### Channel close rules",
    "Closing is a broadcast from the **sender** side meaning \"no more values\". Only a sender closes, only once, and only when no other goroutine can still send. With several senders, nobody of them can know they're last, so a separate goroutine closes after `wg.Wait()`. Receivers never close. Receiving from a closed channel returns the zero value immediately, with `ok == false` in the two-value form.",
  ),
  deepDive: md(
    "### More shapes to recognize",
    "- **Unlocking in the wrong place**: `mu.Lock()` followed by an early `return` without `Unlock` blocks the next caller forever. `defer mu.Unlock()` right after `Lock`.\n- **Holding a lock across a channel send or I/O**: turns a slow receiver into a stalled program. Copy what you need, unlock, then send.\n- **RWMutex recursive read lock**: `RLock` twice in one goroutine can deadlock with a waiting writer.\n- **`time.Sleep` as synchronization**: \"sleep 100ms so the goroutine has started\" is a race condition with a delay. Use channels, `WaitGroup` or `synctest.Wait`.\n- **Unbounded goroutines**: one goroutine per incoming item with no limit. Bound with a semaphore or `errgroup.SetLimit`.\n- **Ignoring `ctx`**: accepting a context and never checking `ctx.Done()`.\n- **Mutating published data**: modifying a struct after sending its pointer on a channel, or after storing it in an `atomic.Pointer`.",
    "### A review checklist",
    fence(`For every go statement:   how does it end on success, error, timeout, cancel? who waits for it?
For every channel:        who owns it (sends + closes)? can a send block forever?
For every close:          is the closer the last sender? can it run twice?
For every shared var:     what synchronizes it? is every access covered?
For every sync value:     is it ever copied? (pointer receivers, no value params)
For every lock:           released on all paths? held across I/O or sends? acquired in a fixed order?`, 'text'),
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"sync"
)

// try runs f and reports a panic instead of crashing.
func try(name string, f func()) {
	defer func() {
		if r := recover(); r != nil {
			fmt.Printf("%s: panic: %v\\n", name, r)
		}
	}()
	f()
	fmt.Printf("%s: ok\\n", name)
}

func main() {
	// Since Go 1.22 each iteration has its own i, so closures are safe.
	var wg sync.WaitGroup
	out := make([]int, 3)
	for i := range 3 {
		wg.Go(func() { out[i] = i * 10 })
	}
	wg.Wait()
	fmt.Println("loop variables:", out)

	try("double close", func() {
		ch := make(chan int)
		close(ch)
		close(ch)
	})

	try("send on closed", func() {
		ch := make(chan int, 1)
		close(ch)
		v, ok := <-ch
		fmt.Println("receive from closed:", v, ok)
		ch <- 1
	})

	try("negative WaitGroup", func() {
		var wg sync.WaitGroup
		wg.Add(1)
		wg.Done()
		wg.Done()
	})

	// A nil channel is never ready: it switches a select case off.
	ready := make(chan int, 1)
	var disabled chan int
	ready <- 42
	select {
	case v := <-ready:
		fmt.Println("select picked ready:", v)
	case v := <-disabled:
		fmt.Println("never printed", v)
	}
}`,
    expectedOutput: `loop variables: [0 10 20]
double close: panic: close of closed channel
receive from closed: 0 false
send on closed: panic: send on closed channel
negative WaitGroup: panic: sync: negative WaitGroup counter
select picked ready: 42`,
  },
  walkthrough: [
    { lines: [8, 17], text: "`try` recovers a panic and prints it, so we can see several loud failures in one run. (This only works for panics: fatal errors like `concurrent map writes` or `unlock of unlocked mutex` can't be recovered.)" },
    { lines: [20, 27], text: "With `go 1.27` in go.mod, each iteration has its own `i`, so each goroutine writes its own slot. In a module declaring `go 1.21`, all three closures would share one `i`." },
    { lines: [29, 33], text: "Closing a channel twice panics. It usually happens when several senders each think they're responsible for closing." },
    { lines: [35, 41], text: "Receiving from a closed channel never blocks: it yields the zero value and `ok == false`. Sending on it panics." },
    { lines: [43, 48], text: "More `Done` than `Add` drives the counter negative: a panic. The opposite (missing `Done`) makes `Wait` hang forever." },
    { lines: [50, 59], text: "A `nil` channel is never ready, so its `select` case is effectively switched off. That's a useful tool (disable a case by setting its channel to nil) and a bug when a channel was simply never `make`d." },
  ],
  mistakes: [
    {
      title: 'Calling wg.Add inside the goroutine',
      wrong: `for _, job := range jobs {
	go func() {
		wg.Add(1) // may run after wg.Wait() has already returned
		defer wg.Done()
		process(job)
	}()
}
wg.Wait()`,
      right: `for _, job := range jobs {
	wg.Go(func() { // Go 1.25: Add(1) before starting, Done when f returns
		process(job)
	})
}
wg.Wait()`,
      explanation: md(
        "If `main` reaches `Wait` before the goroutines have run their `Add`, the counter is still 0 and `Wait` returns immediately. `Add` must happen *before* the `go` statement; `wg.Go` (Go 1.25) does that for you. go vet reports the wrong version (recorded output):",
        fence(`main.go:12:10: WaitGroup.Add called from inside new goroutine`, 'text'),
      ),
    },
    {
      title: 'Every sender closes the channel',
      wrong: `for _, src := range sources {
	go func() {
		defer close(out) // the first one to finish closes; the rest panic
		for v := range src {
			out <- v
		}
	}()
}`,
      right: `for _, src := range sources {
	wg.Go(func() {
		for v := range src {
			out <- v
		}
	})
}
go func() {
	wg.Wait()
	close(out) // exactly once, after the last sender
}()`,
      explanation: "The first finisher closes `out`; any other sender then panics with `send on closed channel`, or `close of closed channel` when it reaches its own `close`. With multiple senders, close from a coordinator that waits for all of them.",
    },
    {
      title: 'Passing a WaitGroup or Mutex by value',
      wrong: `func worker(id int, wg sync.WaitGroup) {
	defer wg.Done() // decrements a copy
	// ...
}

go worker(1, wg)`,
      right: `func worker(id int, wg *sync.WaitGroup) {
	defer wg.Done()
	// ...
}

go worker(1, &wg)`,
      explanation: "`Done` on a copy never reaches the original, so `Wait` blocks forever (often reported as `all goroutines are asleep`). The same applies to a `Mutex` copied by a value receiver: each call locks its own private copy, which protects nothing. `go vet`'s `copylocks` check reports both: `call of worker copies lock value: sync.WaitGroup contains sync.noCopy`.",
    },
    {
      title: 'Loop variable capture in a module older than go 1.22',
      wrong: `// go.mod: go 1.21
for _, u := range urls {
	go func() {
		fetch(u) // all goroutines may see the last u
	}()
}`,
      right: `// go.mod: go 1.22 or later (per-iteration loop variables)
for _, u := range urls {
	go func() {
		fetch(u)
	}()
}`,
      explanation: "The semantics follow the module's `go` directive, not the toolchain. Updating the `go` line to 1.22+ fixes this class of bug for the whole module (review for code that relied on the old sharing). In code that must keep an older `go` line, pass the value as an argument: `go func(u string) { fetch(u) }(u)`.",
    },
  ],
  bestPractices: [
    "Use `wg.Go` (Go 1.25) instead of `Add`/`Done` pairs; when you must use `Add`, call it before the `go` statement.",
    "Close a channel only from its single owner (the last sender), typically via `defer close(ch)` or a `wg.Wait(); close(ch)` goroutine.",
    "Pass `sync` values by pointer and use pointer receivers on types that contain them; keep `go vet` in CI.",
    "Keep modules on a `go` directive of 1.22 or later to get per-iteration loop variables.",
    "Treat every `go` statement as a review checkpoint: how does it end, and who waits for it?",
  ],
  quiz: [
    {
      kind: 'findbug',
      prompt: 'This program sometimes prints fewer than 3 lines and sometimes all 3. Click the bug.',
      code: `func main() {
	var wg sync.WaitGroup
	for i := range 3 {
		go func() {
			wg.Add(1)
			defer wg.Done()
			fmt.Println("worker", i)
		}()
	}
	wg.Wait()
}`,
      bugLines: [5],
      explanation: "`Add` runs inside the new goroutine, possibly after `Wait` has already seen a zero counter and returned. Move `wg.Add(1)` before `go`, or use `wg.Go(func() { ... })`.",
    },
    {
      kind: 'findbug',
      prompt: '`results` is never ready and the program hangs. Click the line with the bug.',
      code: `type Batch struct {
	results chan int
}

func (b *Batch) Run(n int) int {
	go func() { b.results <- n * n }()
	return <-b.results
}

func main() {
	b := &Batch{}
	fmt.Println(b.Run(4))
}`,
      bugLines: [11],
      explanation: "`Batch{}` leaves `results` as a `nil` channel; sends and receives on a nil channel block forever, so the program dies with `all goroutines are asleep`. Initialize it: `&Batch{results: make(chan int)}` (or with a constructor).",
    },
    {
      kind: 'findbug',
      prompt: 'Under load, all requests eventually hang. Click the line that leaves the lock held.',
      code: `func (c *Cache) Get(key string) (string, error) {
	c.mu.Lock()
	v, ok := c.items[key]
	if !ok {
		return "", ErrMiss
	}
	c.mu.Unlock()
	return v, nil
}`,
      bugLines: [5],
      explanation: "The early return on a miss skips `Unlock`; the next `Lock` blocks forever. Use `c.mu.Lock(); defer c.mu.Unlock()` so every path releases it.",
    },
    {
      kind: 'mcq',
      prompt: 'A module\'s go.mod says `go 1.21`. It is built with the Go 1.27 toolchain. Do closures in `for` loops get a new variable per iteration?',
      options: [
        'Yes: the toolchain version decides',
        'No: loop variable semantics follow the go directive of the module, so this module keeps the pre-1.22 shared variable',
        'Only for range-over-int loops',
        'Only if GOEXPERIMENT=loopvar is set',
      ],
      answer: 1,
      explanation: "Go 1.22 changed loop variables to per-iteration, gated on the module's `go` line so old code keeps compiling with its original meaning. Raise the `go` line to opt in.",
    },
    {
      kind: 'mcq',
      prompt: 'Which of these can `recover()` catch?',
      options: [
        'fatal error: concurrent map writes',
        'fatal error: all goroutines are asleep - deadlock!',
        'panic: send on closed channel',
        'fatal error: sync: unlock of unlocked mutex',
      ],
      answer: 2,
      explanation: "Channel misuse and negative WaitGroup counters are ordinary panics. Map races, global deadlocks and unlocking an unlocked mutex are fatal errors that end the program regardless of `recover`.",
    },
  ],
  exercises: [
    {
      id: 'l4-mistakes-catalogue-ex1',
      title: 'Two copied sync values',
      kind: 'debug',
      difficulty: 'medium',
      prompt: md(
        "This program should add up all the numbers using three goroutines and print `total: 55`. Instead it crashes with `fatal error: all goroutines are asleep - deadlock!`. There are **two** bugs of the same kind; `go vet` reports both. Fix them so the program prints `total: 55`.",
      ),
      starter: `package main

import (
	"fmt"
	"sync"
)

type Stats struct {
	mu    sync.Mutex
	total int
}

func (s Stats) Add(n int) {
	s.mu.Lock()
	s.total += n
	s.mu.Unlock()
}

func worker(nums []int, s *Stats, wg sync.WaitGroup) {
	defer wg.Done()
	for _, n := range nums {
		s.Add(n)
	}
}

func main() {
	var s Stats
	var wg sync.WaitGroup
	chunks := [][]int{{1, 2, 3}, {4, 5, 6}, {7, 8, 9, 10}}
	for _, c := range chunks {
		wg.Add(1)
		go worker(c, &s, wg)
	}
	wg.Wait()
	fmt.Println("total:", s.total)
}`,
      solution: `package main

import (
	"fmt"
	"sync"
)

type Stats struct {
	mu    sync.Mutex
	total int
}

func (s *Stats) Add(n int) {
	s.mu.Lock()
	s.total += n
	s.mu.Unlock()
}

func worker(nums []int, s *Stats, wg *sync.WaitGroup) {
	defer wg.Done()
	for _, n := range nums {
		s.Add(n)
	}
}

func main() {
	var s Stats
	var wg sync.WaitGroup
	chunks := [][]int{{1, 2, 3}, {4, 5, 6}, {7, 8, 9, 10}}
	for _, c := range chunks {
		wg.Add(1)
		go worker(c, &s, &wg)
	}
	wg.Wait()
	fmt.Println("total:", s.total)
}`,
      hints: [
        "Both bugs are copies of values from the `sync` package. Look at every parameter and receiver whose type contains one.",
        "`worker` receives the `WaitGroup` by value, so `Done` decrements a copy and `Wait` in `main` never returns. Take `*sync.WaitGroup` and pass `&wg`.",
        "Once it stops deadlocking it prints `total: 0`: `Add` has a value receiver, so it updates (and locks) a copy of `Stats`. Use `func (s *Stats) Add`.",
      ],
      check: { type: 'output', expected: 'total: 55' },
      expectedOutputDescription: 'Prints `total: 55`.',
    },
    {
      id: 'l4-mistakes-catalogue-ex2',
      title: 'Who closes the channel?',
      kind: 'debug',
      difficulty: 'medium',
      prompt: md(
        "`Produce` starts one goroutine per delay; goroutine `i` sleeps `delays[i]` and sends `i`. The channel should be closed once **all** of them have sent. Each goroutine currently closes it when it finishes, so the first one to finish ends the stream early and the others panic.",
        "Fix `Produce` so the channel is closed exactly once, after the last send. The test (on `testing/synctest`'s fake clock) expects to receive `[0 1 2]`.",
      ),
      starter: `package main

import (
	"fmt"
	"sync"
	"time"
)

// Produce starts one goroutine per delay. Goroutine i sleeps delays[i]
// and then sends i. The returned channel is closed after every
// goroutine has sent its value.
func Produce(delays []time.Duration) <-chan int {
	out := make(chan int)
	var wg sync.WaitGroup
	for i, d := range delays {
		wg.Go(func() {
			defer close(out) // done sending
			time.Sleep(d)
			out <- i
		})
	}
	return out
}

func main() {
	for v := range Produce([]time.Duration{0, 10 * time.Millisecond}) {
		fmt.Println(v)
	}
}`,
      solution: `package main

import (
	"fmt"
	"sync"
	"time"
)

// Produce starts one goroutine per delay. Goroutine i sleeps delays[i]
// and then sends i. The returned channel is closed after every
// goroutine has sent its value.
func Produce(delays []time.Duration) <-chan int {
	out := make(chan int)
	var wg sync.WaitGroup
	for i, d := range delays {
		wg.Go(func() {
			time.Sleep(d)
			out <- i
		})
	}
	go func() {
		wg.Wait()
		close(out)
	}()
	return out
}

func main() {
	for v := range Produce([]time.Duration{0, 10 * time.Millisecond}) {
		fmt.Println(v)
	}
}`,
      hints: [
        "With several senders, none of them can know it's the last one.",
        "The `WaitGroup` already tracks the senders. Remove the `defer close(out)` from the goroutines.",
        "Add a separate goroutine: `go func() { wg.Wait(); close(out) }()` before returning `out`.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"slices"
	"testing"
	"testing/synctest"
	"time"
)

func TestProduceAll(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		var got []int
		for v := range Produce([]time.Duration{0, time.Second, 2 * time.Second}) {
			got = append(got, v)
		}
		if !slices.Equal(got, []int{0, 1, 2}) {
			t.Fatalf("got %v, want [0 1 2]", got)
		}
	})
}`,
      },
      expectedOutputDescription: '`TestProduceAll` passes.',
    },
  ],
  summary: [
    'Add before go (or use wg.Go); never copy WaitGroups, Mutexes, Onces or atomics; go vet catches these.',
    'Only the last sender closes a channel, exactly once; receivers never close. Double close and send-on-closed panic.',
    'nil channels block forever: a tool for disabling select cases, a bug when a channel was never made.',
    'Per-iteration loop variables depend on the module\'s go directive being 1.22 or later.',
    'Panics are recoverable; deadlock, concurrent map writes and unlock-of-unlocked are fatal. Race conditions and leaks are silent.',
  ],
  furtherReading: [
    { title: 'Go blog: Fixing For Loops in Go 1.22', url: 'https://go.dev/blog/loopvar-preview', kind: 'blog' },
    { title: 'sync.WaitGroup', url: 'https://pkg.go.dev/sync#WaitGroup', kind: 'package' },
    { title: 'cmd/vet', url: 'https://pkg.go.dev/cmd/vet', kind: 'official' },
    { title: 'Effective Go: Concurrency', url: 'https://go.dev/doc/effective_go#concurrency', kind: 'official' },
  ],
	thinking: {
		model: 'Every concurrency bug in the catalogue breaks one of three rules: each sync value has one identity (never copy it), each channel has one closer, and each goroutine is accounted for before anyone waits. The other useful question is *which tool would catch this bug*: compiler, vet, runtime panic, race detector, or nothing.',
		questions: [
			'Is any sync value (Mutex, WaitGroup, Once, atomic) copied: passed by value, held in a value receiver, or stored in a copied struct?',
			'Who closes this channel, is it exactly one party, and does it close only after every send is done?',
			'Is `wg.Add` called before the goroutine starts, so `Wait` cannot return early?',
			'Could this channel be nil here, and is that intended (a disabled select case) or a missing `make`?',
			'What does the `go` directive in go.mod say, and does this closure capture a loop variable?',
			'Which layer catches this class of bug, and if the answer is "nothing", what test would?',
		],
		approach: [
			'Run `go vet` and the tests with `-race` first; let tools remove the bugs they can see.',
			'For each channel, write down its senders, its closer and its receivers; flag any channel with more than one possible closer.',
			'For each WaitGroup, check that the counter goes up before the goroutine exists and down in a `defer`, or use `wg.Go`.',
			'Search for value receivers and struct copies on types that embed sync values.',
			'For what is left (leaks, logic races), reason about interleavings by hand and add a test that forces the bad order.',
		],
		rulesOfThumb: [
			'The sender closes, never the receiver; with many senders, a coordinator closes after a WaitGroup says they are all done.',
			'Types holding a Mutex get pointer receivers everywhere, and are passed by pointer.',
			'A clean `-race` run proves only that no race happened in the paths that ran; it cannot prove none exist.',
			'A panic is the good outcome: deadlocks of some goroutines, leaks and logic races are silent.',
		],
		misconceptions: [
			{ myth: 'If the program does not crash and `-race` is clean, the concurrency is correct.', reality: 'Leaks, partial deadlocks and higher-level races (check-then-act across two locked calls) pass both silently.' },
			{ myth: 'Closing a channel is how you free it.', reality: 'Closing is a signal to receivers that no more values will come. Unclosed channels are collected like any other value once unreachable.' },
		],
		models: ['one-owner-per-resource', 'run-it-in-your-head', 'predict-then-check'],
	},
}
