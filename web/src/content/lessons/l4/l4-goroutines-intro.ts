import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l4a.ts'

export const lesson: Lesson = {
  id: 'l4-goroutines-intro',
  moduleId: 'l4-m03-goroutines',
  title: 'Starting goroutines',
  minutes: 14,
  objectives: [
    'Start a goroutine with the go statement and explain what it does and does not wait for',
    'Explain that the function value and arguments are evaluated immediately, in the calling goroutine',
    'Explain why returning from main ends the program and every other goroutine',
    'Wait for goroutines with sync.WaitGroup, using wg.Go (Go 1.25+) or Add/Done',
  ],
  skills: ['concurrency'],
  intro: md(
    "A **goroutine** is a function call running concurrently with the rest of the program. You start one by putting `go` in front of a call: `go handle(conn)`. The `go` statement returns immediately; the caller keeps running while `handle` runs on its own.",
    "That is the whole syntax. There is no thread object, no handle, no join method and no return value. A goroutine ends when its function returns. If you need to know when it finishes or what it produced, you arrange that yourself, most often with `sync.WaitGroup` (this lesson) or a channel (module 7).",
    "The one rule that surprises everyone: **when `main` returns, the program exits**, even if other goroutines are still running. They are not waited for and not given a chance to clean up.",
  ),
  analogy: md(
    "`go f()` is like dropping a letter in the mailbox: you have handed off the work and walk away immediately. You don't get a reply unless you arranged one (a return address: a channel), and you don't know when it was delivered unless you asked for confirmation (a WaitGroup). And if the post office closes for good (main returns), letters still in transit are simply lost.",
  ),
  visual: {
    spec: { kind: 'concurrency', props: { scenario: 'goroutines', workers: 3 } },
    caption: md(
      "**Conceptual simulation.** Without the fix, `main` starts the workers and returns; the program exits and the workers are stopped before they print `done`. Turn on **WaitGroup fix**: each `go` is preceded by `wg.Add(1)`, each worker calls `wg.Done()`, and `wg.Wait()` blocks `main` until the counter is back to zero. Change the worker count and step through both versions.",
    ),
  },
  internals: md(
    "### Spec guarantees",
    "- `go` must be followed by a function or method call. \"The function value and parameters are evaluated as usual in the calling goroutine, but unlike with a regular call, program execution does not wait for the invoked function to complete.\"\n- If the function has results, they are **discarded**.\n- Program execution ends when `main.main` returns: \"It does not wait for other (non-main) goroutines to complete.\" `os.Exit` ends it immediately too, without running deferred calls.\n- An unrecovered panic in **any** goroutine crashes the whole program, not just that goroutine. `recover` only works in the panicking goroutine's own deferred functions.",
    "### What goroutines do not have",
    "There is no goroutine ID in the language, no way to kill a goroutine from outside, and no way to wait for one directly. Stopping is cooperative: a goroutine has to check a signal (a closed channel in module 10, a `context.Context` later in this level) and return.",
    "### sync.WaitGroup",
    "A `WaitGroup` is a counter. `Add(n)` increments it, `Done()` decrements it, `Wait()` blocks until it reaches zero. **Go 1.25** added `wg.Go(f)`, which does `Add(1)`, starts `f` in a new goroutine and calls `Done` when `f` returns. Memory model guarantee: the return of each task \"synchronizes before\" the return of the `Wait` it unblocks, so everything a goroutine wrote is visible after `Wait`.",
    "Rules that matter: call `Add` (or `wg.Go`) **before** the `Wait` can run, which in practice means in the goroutine that starts the work, not inside the new goroutine. Never copy a `WaitGroup` after first use; pass `*sync.WaitGroup`.",
    "### gc implementation detail",
    "`go f(x)` compiles to a runtime call that evaluates `f` and `x`, allocates (or reuses) a goroutine descriptor with a small stack, and puts it on the current P's run queue. The caller continues immediately; the new goroutine runs whenever the scheduler picks it (module 5).",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"sync"
)

func show(wg *sync.WaitGroup, label string, v int) {
	defer wg.Done()
	fmt.Println(label, v)
}

func main() {
	var wg sync.WaitGroup

	// 1. The go statement evaluates arguments now, runs the call later.
	x := 1
	wg.Add(1)
	go show(&wg, "goroutine saw x =", x)
	x = 2
	wg.Wait()
	fmt.Println("main sees x =", x)

	// 2. Many goroutines, each writing its own slot. wg.Go (Go 1.25+)
	//    does the Add and the Done for you.
	names := []string{"ada", "grace", "ken"}
	lengths := make([]int, len(names))
	for i, n := range names {
		wg.Go(func() {
			lengths[i] = len(n)
		})
	}
	wg.Wait()
	fmt.Println(lengths)
}`,
    expectedOutput: `goroutine saw x = 1
main sees x = 2
[3 5 3]`,
  },
  walkthrough: [
    { lines: [17, 19], text: "`go show(&wg, ..., x)` evaluates `&wg`, the label and `x` (which is 1) **right now**, in `main`. `wg.Add(1)` comes first so `Wait` cannot run while the counter is still zero." },
    { lines: [20, 20], text: "`main` changes `x` to 2 while the goroutine may not even have started. It doesn't matter: the goroutine received its own copy of the value 1." },
    { lines: [8, 11], text: "The goroutine prints its copy and `defer wg.Done()` decrements the counter when it returns." },
    { lines: [21, 22], text: "`wg.Wait()` blocks until the counter is zero, so `goroutine saw x = 1` is always printed before `main sees x = 2`." },
    { lines: [26, 32], text: "Three goroutines started with `wg.Go`. Each closure captures its own `i` and `n` (per-iteration loop variables, next lesson) and writes a different element of `lengths`, so no lock is needed." },
    { lines: [33, 34], text: "After `Wait`, all writes are visible to `main`: `[3 5 3]`. The goroutines may have run in any order; the output is fixed because each one owns its slot." },
  ],
  mistakes: [
    {
      title: 'Letting main return before the goroutines finish',
      wrong: `func main() {
	for i := range 3 {
		go fmt.Println("worker", i)
	}
	fmt.Println("main: done")
}`,
      right: `func main() {
	var wg sync.WaitGroup
	for i := range 3 {
		wg.Go(func() {
			fmt.Println("worker", i)
		})
	}
	wg.Wait()
	fmt.Println("main: done")
}`,
      explanation: "The wrong version usually prints only `main: done`, sometimes a worker line or two: it depends on timing. Returning from `main` exits the program without waiting. Always give `main` something to wait on.",
    },
    {
      title: 'Calling wg.Add inside the new goroutine',
      wrong: `for i := range 3 {
	go func() {
		wg.Add(1) // too late: Wait may already have returned
		defer wg.Done()
		work(i)
	}()
}
wg.Wait()`,
      right: `for i := range 3 {
	wg.Add(1)
	go func() {
		defer wg.Done()
		work(i)
	}()
}
wg.Wait()
// or simply: wg.Go(func() { work(i) })`,
      explanation: md(
        "If `main` reaches `Wait` before the goroutines have run `Add`, the counter is still 0 and `Wait` returns immediately. Since Go 1.25, `go vet` catches this. Recorded output with Go 1.27.5:",
        fence(`main.go:12:10: WaitGroup.Add called from inside new goroutine`, 'text'),
      ),
    },
    {
      title: 'Expecting a result from a go statement',
      wrong: `v := go compute()`,
      right: `var v int
var wg sync.WaitGroup
wg.Go(func() { v = compute() })
wg.Wait()
fmt.Println(v)`,
      explanation: md(
        "`go` is a statement, not an expression, so it has no value:",
        fence(`./main.go:6:7: syntax error: unexpected keyword go, expected expression`, 'text'),
        "Results come back through shared memory that is synchronized (as above) or through a channel. `go compute()` on its own compiles, but the result is silently discarded.",
      ),
    },
    {
      title: 'Waiting with time.Sleep',
      wrong: `go work()
time.Sleep(100 * time.Millisecond) // hope it's done by now`,
      right: `var wg sync.WaitGroup
wg.Go(work)
wg.Wait()`,
      explanation: "A sleep is a guess. On a loaded machine the goroutine may need longer; on a fast one you waste time. Sleep also creates no happens-before edge, so reading the goroutine's results afterwards is still a data race. Wait on a real event.",
    },
  ],
  bestPractices: [
    "Before writing `go`, decide how the goroutine will end and who waits for it.",
    "Prefer `wg.Go(f)` (Go 1.25+); with Add/Done, call `Add` before `go` and `defer wg.Done()` first thing in the goroutine.",
    "Pass a `*sync.WaitGroup`, never a copy; better, keep the WaitGroup in the function that starts and waits.",
    "Remember that a panic in any goroutine kills the program; recover inside the goroutine if it must survive bad input.",
    "Never use `time.Sleep` as synchronization.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'Arguments to a `go` call are evaluated when? What does this print?',
      code: `package main

import (
	"fmt"
	"sync"
)

func main() {
	var wg sync.WaitGroup
	msg := "first"
	wg.Add(1)
	go func(m string) {
		defer wg.Done()
		fmt.Println("goroutine:", m)
	}(msg)
	msg = "second"
	wg.Wait()
	fmt.Println("main:", msg)
}`,
      answer: `goroutine: first
main: second`,
      explanation: "The argument `msg` is evaluated at the `go` statement, so the goroutine's parameter `m` is \"first\" regardless of the later assignment. `Wait` orders the two prints.",
    },
    {
      kind: 'mcq',
      prompt: '`main` starts 10 goroutines and then returns immediately. What happens to the goroutines?',
      options: [
        'The runtime waits for them to finish, then exits',
        'They keep running in the background after the program exits',
        'The program exits and they are stopped wherever they are; deferred calls in them do not run',
        'Compile error: main must wait for its goroutines',
      ],
      answer: 2,
      explanation: "Returning from `main.main` ends the program. Other goroutines are not waited for, not notified and do not run their deferred functions.",
    },
    {
      kind: 'findbug',
      prompt: 'Sometimes this prints all three results, sometimes fewer. Click the line that causes it.',
      code: `func main() {
	var wg sync.WaitGroup
	for i := range 3 {
		go func() {
			wg.Add(1)
			defer wg.Done()
			fmt.Println(i * i)
		}()
	}
	wg.Wait()
}`,
      bugLines: [5],
      explanation: "`wg.Add(1)` runs inside the goroutine, possibly after `main` has already called `Wait` with a counter of 0. Move it before the `go` statement, or use `wg.Go`.",
    },
    {
      kind: 'mcq',
      prompt: 'A goroutine panics and nothing recovers it. What happens?',
      options: [
        'Only that goroutine stops; the rest keep running',
        'The whole program crashes with the panic message and a stack trace',
        'main receives the panic as an error from wg.Wait',
        'The goroutine is restarted',
      ],
      answer: 1,
      explanation: "An unrecovered panic in any goroutine terminates the entire program. `recover` only works in a deferred function of the goroutine that panicked.",
    },
  ],
  exercises: [
    {
      id: 'l4-goroutines-intro-ex1',
      title: 'Wait for the workers',
      kind: 'debug',
      difficulty: 'easy',
      prompt: md(
        "`MapConcurrent(nums, f)` should call `f` on every element **in its own goroutine** and return the results in the original order. The current version returns before the goroutines have finished, so the results are mostly zeros.",
        "Fix it with a `sync.WaitGroup`. Keep one goroutine per element: the test passes an `f` that only returns once **all** calls are running at the same time, so a sequential loop will fail.",
      ),
      starter: `package main

import "fmt"

// MapConcurrent applies f to every element, one goroutine per element,
// and returns the results in order.
func MapConcurrent(nums []int, f func(int) int) []int {
	out := make([]int, len(nums))
	for i, n := range nums {
		go func() {
			out[i] = f(n)
		}()
	}
	return out // BUG: the goroutines may not have run yet
}

func main() {
	double := func(n int) int { return 2 * n }
	fmt.Println(MapConcurrent([]int{1, 2, 3}, double))
}`,
      solution: `package main

import (
	"fmt"
	"sync"
)

// MapConcurrent applies f to every element, one goroutine per element,
// and returns the results in order.
func MapConcurrent(nums []int, f func(int) int) []int {
	out := make([]int, len(nums))
	var wg sync.WaitGroup
	for i, n := range nums {
		wg.Go(func() {
			out[i] = f(n)
		})
	}
	wg.Wait()
	return out
}

func main() {
	double := func(n int) int { return 2 * n }
	fmt.Println(MapConcurrent([]int{1, 2, 3}, double))
}`,
      hints: [
        "Declare `var wg sync.WaitGroup` before the loop and call `wg.Wait()` before `return out`.",
        "Start each goroutine with `wg.Go(func() { ... })`, or `wg.Add(1)` before `go` plus `defer wg.Done()` inside.",
        "Don't remove the goroutines: each element's `f` call must run concurrently with the others.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"slices"
	"sync"
	"testing"
	"time"
)

func TestMapConcurrent(t *testing.T) {
	const n = 8
	var started sync.WaitGroup
	started.Add(n)
	allRunning := make(chan struct{})
	go func() {
		started.Wait()
		close(allRunning)
	}()
	f := func(x int) int {
		started.Done()
		select {
		case <-allRunning:
		case <-time.After(2 * time.Second):
			return -1 // calls were not concurrent
		}
		time.Sleep(20 * time.Millisecond)
		return x * x
	}
	in := []int{1, 2, 3, 4, 5, 6, 7, 8}
	got := MapConcurrent(in, f)
	want := []int{1, 4, 9, 16, 25, 36, 49, 64}
	if !slices.Equal(got, want) {
		t.Fatalf("MapConcurrent = %v, want %v (zeros: returned too early; -1: calls were not concurrent)", got, want)
	}
	if got := MapConcurrent(nil, f); len(got) != 0 {
		t.Fatalf("MapConcurrent(nil) = %v, want empty", got)
	}
}`,
      },
      expectedOutputDescription: '`TestMapConcurrent` passes; `main` prints `[2 4 6]`.',
    },
  ],
  summary: [
    '`go f(x)` evaluates `f` and `x` immediately, starts the call in a new goroutine and returns at once; results are discarded.',
    'Returning from main ends the program; other goroutines are not waited for and their defers do not run.',
    'sync.WaitGroup waits for a group of goroutines; `wg.Go` (Go 1.25+) is the simplest form, Add-before-go plus defer Done the classic one.',
    'Goroutines have no IDs, handles or kill switch: stopping is cooperative, and a panic in any goroutine kills the program.',
  ],
  furtherReading: [
    { title: 'Language spec: Go statements', url: 'https://go.dev/ref/spec#Go_statements', kind: 'spec' },
    { title: 'Language spec: Program execution', url: 'https://go.dev/ref/spec#Program_execution', kind: 'spec' },
    { title: 'sync.WaitGroup.Go', url: 'https://pkg.go.dev/sync#WaitGroup.Go', kind: 'package' },
    { title: 'A Tour of Go: Goroutines', url: 'https://go.dev/tour/concurrency/1', kind: 'tutorial' },
    { title: 'Go by Example: WaitGroups', url: 'https://gobyexample.com/waitgroups', kind: 'tutorial' },
  ],
  glossary: ['goroutine', 'go-statement', 'waitgroup', 'data-race'],
  thinking: {
    model:
      '`go f()` hands work off and walks away: no handle, no result, no automatic join. Every goroutine you start is therefore a promise you must keep yourself: know how it will end, and how someone will know it ended.',
    questions: [
      'When and how does this goroutine stop?',
      'Who waits for it, and how (WaitGroup, channel, context)?',
      'Where does its result or error go?',
      'Are the function and its arguments evaluated now, and do they capture anything that will change?',
      'What happens if it panics?',
    ],
    approach: [
      "Before typing `go`, write down the goroutine's exit condition.",
      'Choose how completion is observed: `wg.Go(f)` (Go 1.25+) or `wg.Add(1)` before `go` with `defer wg.Done()`, or a channel for results.',
      'Pass values as arguments or rely on per-iteration loop variables (Go 1.22+) instead of sharing changing state.',
      'Make sure `main` (or the owning function) waits before returning.',
      'Add a stop signal (context or a done channel) for anything long-lived.',
    ],
    rulesOfThumb: [
      'Never wait with `time.Sleep`; it is a race that usually wins in tests and loses in production.',
      'Call `wg.Add` before the `go` statement, never inside the new goroutine.',
      'A goroutine with no way to stop is a leak waiting for enough traffic.',
      'The code that starts a goroutine owns it and is responsible for its end.',
    ],
    misconceptions: [
      {
        myth: 'The program waits for all goroutines before exiting.',
        reality: 'When `main` returns the program exits at once, and the other goroutines stop without running their defers.',
      },
      {
        myth: '`go f(x)` evaluates `x` when the goroutine gets around to running.',
        reality: 'The function value and its arguments are evaluated immediately in the calling goroutine; only the call runs later.',
      },
    ],
    models: ['one-owner-per-resource', 'run-it-in-your-head'],
  },
}
