import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l4b.ts'

export const lesson: Lesson = {
  id: 'l4-waitgroup',
  moduleId: 'l4-m20-waitgroup',
  title: 'Waiting with sync.WaitGroup',
  minutes: 12,
  objectives: [
    'Wait for a group of goroutines with `Add`, `Done` and `Wait`',
    'Explain why `Add` must happen before the `go` statement, not inside the goroutine',
    'Pass a WaitGroup by pointer and recognize the copy bug',
    'Use `Wait` as a happens-before edge to read results written by goroutines',
  ],
  skills: ['concurrency'],
  intro: md(
    "A `go` statement starts a goroutine and immediately moves on; it gives you no handle to wait on. If `main` returns, the program exits and every other goroutine is stopped mid-flight. You need a way to say \"wait until these N goroutines have finished\". That is `sync.WaitGroup`: a counter of outstanding tasks that you increase with `Add`, decrease with `Done`, and block on with `Wait` until it reaches zero.",
    "WaitGroup appears in almost every concurrent Go program: closing a results channel after all workers finish, waiting for a fan-out, collecting results into a slice. The API is tiny, but its contract is strict, and the two classic bugs (calling `Add` too late, and copying the WaitGroup) are easy to write. Go 1.25 added `WaitGroup.Go`, which removes both; that's the next lesson. This one teaches the underlying contract.",
  ),
  analogy: md(
    "A tour guide counting heads. Before each person leaves the bus, the guide adds one to the tally (Add). Each person checks back in when they return (Done). The bus leaves only when the tally is zero (Wait). If people slip off the bus *before* the guide counts them, the guide may see zero and leave without them.",
  ),
  visual: {
    spec: { kind: 'concurrency', props: { scenario: 'goroutines', workers: 3 } },
    caption: md(
      "**Conceptual simulation** (not real execution). With the fix off, main starts three workers and returns at once; the program ends and the workers are stopped before printing \"done\". Turn on **WaitGroup fix**: main calls `wg.Add(1)` before each `go`, each worker runs `defer wg.Done()`, and `wg.Wait()` blocks main until the counter, shown as shared state, is back to zero.",
    ),
  },
  internals: md(
    "### The contract (from the sync package docs)",
    "- `Add(delta)` adds to the counter. If the counter becomes zero, all goroutines blocked in `Wait` are released. If it goes **negative**, `Add` panics (`sync: negative WaitGroup counter`).\n- `Done()` is `Add(-1)`.\n- `Wait()` blocks until the counter is zero.\n- Calls to `Add` with a positive delta that occur **when the counter is zero must happen before `Wait`**. In practice: call `Add` in the goroutine that will call `Wait`, before the `go` statement.\n- A WaitGroup must not be copied after first use.\n- Memory model: each `Done` (and each return from a `WaitGroup.Go` function) **synchronizes before** the return of the `Wait` it unblocks. So after `Wait` returns, everything the goroutines wrote is visible to you without extra locking.",
    "### Why Add goes before go",
    "If the goroutine calls `Add(1)` itself, nothing guarantees it runs before main reaches `Wait`. Main can see a counter of 0 and return immediately while the goroutines haven't even started. It's a race on the counter's logical state, and `go vet` (the waitgroup analyzer, added in Go 1.25) reports it:",
    fence(`main.go:12:10: WaitGroup.Add called from inside new goroutine`, 'text'),
    "### How gc implements it (implementation detail)",
    "The WaitGroup packs the counter and the number of waiters into one 64-bit atomic word plus a semaphore. `Add` and `Done` are atomic adds; when the counter hits zero with waiters present, they are all woken via the semaphore. It also embeds a `noCopy` marker, which is why `go vet`'s copylocks check catches copies: `sync.WaitGroup contains sync.noCopy`.",
    "### Reuse",
    "A WaitGroup can be reused for a new batch, but only after the previous `Wait` has returned. Mixing a new batch's `Add` with a still-running `Wait` may panic with `sync: WaitGroup is reused before previous Wait has returned`.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"strings"
	"sync"
)

// lengths measures each word in its own goroutine.
func lengths(words []string) []int {
	out := make([]int, len(words))
	var wg sync.WaitGroup
	for i, w := range words {
		wg.Add(1) // count it BEFORE starting the goroutine
		go func() {
			defer wg.Done() // runs even if the work panics or returns early
			out[i] = len(w) // each goroutine writes only its own element
		}()
	}
	wg.Wait() // blocks until the counter is back to zero
	return out
}

// shout is a named worker: the WaitGroup must be passed by pointer.
func shout(word string, dst *string, wg *sync.WaitGroup) {
	defer wg.Done()
	*dst = strings.ToUpper(word)
}

func main() {
	fmt.Println(lengths([]string{"go", "gopher", "goroutine"}))

	words := []string{"wait", "for", "us"}
	loud := make([]string, len(words))
	var wg sync.WaitGroup
	wg.Add(len(words)) // or add the whole batch at once
	for i, w := range words {
		go shout(w, &loud[i], &wg)
	}
	wg.Wait()
	fmt.Println(loud)

	// A WaitGroup can be reused once Wait has returned.
	for batch := 1; batch <= 2; batch++ {
		var mu sync.Mutex
		sum := 0
		for n := range 4 {
			wg.Add(1)
			go func() {
				defer wg.Done()
				mu.Lock()
				sum += n * batch
				mu.Unlock()
			}()
		}
		wg.Wait()
		fmt.Println("batch", batch, "sum", sum)
	}
}`,
    expectedOutput: `[2 6 9]
[WAIT FOR US]
batch 1 sum 6
batch 2 sum 12`,
  },
  walkthrough: [
    { lines: [12, 18], text: "The canonical shape: `wg.Add(1)` in the launching goroutine, then `go func() { defer wg.Done(); ... }()`. Since Go 1.22, `i` and `w` are fresh variables per iteration, so each closure sees its own." },
    { lines: [17, 17], text: "Each goroutine writes a different slice element, so the writes don't conflict with each other. No mutex is needed for that." },
    { lines: [20, 21], text: "`Wait` returns only after every `Done`. Because each `Done` synchronizes before `Wait` returns, main can read `out` safely." },
    { lines: [24, 28], text: "A named worker receives `*sync.WaitGroup`. Passing the WaitGroup by value would give the worker its own copy: its `Done` would never reach main's counter." },
    { lines: [33, 41], text: "When the batch size is known, `Add(len(words))` once works just as well. `&loud[i]` gives each worker a pointer to its own result slot." },
    { lines: [43, 57], text: "The same `wg` is reused for two more batches. That's allowed because each batch's `Add` calls happen after the previous `Wait` returned. Here the goroutines do update shared state (`sum`), so they need a mutex." },
  ],
  mistakes: [
    {
      title: 'Calling Add inside the goroutine',
      wrong: `for i := range 3 {
	go func() {
		wg.Add(1) // may run after wg.Wait() already returned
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
wg.Wait()`,
      explanation: md(
        "Main can reach `Wait` while the counter is still 0 and return immediately, skipping some or all of the work. It usually works in testing and fails under load. `go vet` reports it:",
        fence(`main.go:12:10: WaitGroup.Add called from inside new goroutine`, 'text'),
      ),
    },
    {
      title: 'Passing the WaitGroup by value',
      wrong: `func worker(id int, wg sync.WaitGroup) {
	defer wg.Done() // Done on a copy
	fmt.Println(id)
}

// main:
wg.Add(1)
go worker(1, wg)
wg.Wait() // never returns`,
      right: `func worker(id int, wg *sync.WaitGroup) {
	defer wg.Done()
	fmt.Println(id)
}

// main:
wg.Add(1)
go worker(1, &wg)
wg.Wait()`,
      explanation: md(
        "The worker decrements its own copy, so main's counter stays at 1 forever. If nothing else is running:",
        fence(`fatal error: all goroutines are asleep - deadlock!

goroutine 1 [sync.WaitGroup.Wait]:`, 'text'),
        "`go vet` catches it before you run: `worker passes lock by value: sync.WaitGroup contains sync.noCopy`.",
      ),
    },
    {
      title: 'Done without a matching Add (or twice)',
      wrong: `wg.Add(1)
go func() {
	defer wg.Done()
	if err := step(); err != nil {
		wg.Done() // second Done for one Add
		return
	}
}()`,
      right: `wg.Add(1)
go func() {
	defer wg.Done() // the only Done
	if err := step(); err != nil {
		return
	}
}()`,
      explanation: md(
        "The counter drops below zero and the program crashes:",
        fence(`panic: sync: negative WaitGroup counter`, 'text'),
        "Make `defer wg.Done()` the first line of the goroutine and never call `Done` anywhere else in it.",
      ),
    },
    {
      title: 'Using a WaitGroup to collect results without separate slots or a lock',
      wrong: `var results []int
for _, n := range nums {
	wg.Add(1)
	go func() {
		defer wg.Done()
		results = append(results, n*n) // data race on results
	}()
}
wg.Wait()`,
      right: `results := make([]int, len(nums))
for i, n := range nums {
	wg.Add(1)
	go func() {
		defer wg.Done()
		results[i] = n * n // own slot per goroutine
	}()
}
wg.Wait()`,
      explanation: "A WaitGroup only orders the goroutines' work before `Wait` returns; it does not stop them from racing **with each other**. Concurrent appends lose elements or corrupt the slice. Give each goroutine its own slot, use a mutex, or send results on a channel.",
    },
  ],
  bestPractices: [
    "Call `Add` in the launching goroutine before the `go` statement (or `Add(n)` once before the loop).",
    "Make `defer wg.Done()` the first statement of each goroutine.",
    "Pass `*sync.WaitGroup`, never a copy; better still, keep the WaitGroup local and use closures.",
    "Rely on `Wait` for visibility of results, but still synchronize goroutines that share state with each other.",
    "In new code on Go 1.25+, prefer `wg.Go(f)`, which makes both classic bugs impossible (next lesson).",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'What does this print?',
      code: `package main

import (
	"fmt"
	"sync"
)

func main() {
	var wg sync.WaitGroup
	squares := make([]int, 5)
	wg.Add(len(squares))
	for i := range squares {
		go func() {
			defer wg.Done()
			squares[i] = i * i
		}()
	}
	wg.Wait()
	fmt.Println(squares)
}`,
      answer: '[0 1 4 9 16]',
      explanation: "`Add(5)` covers all five goroutines up front. Each writes its own element (per-iteration `i` since Go 1.22), and `Wait` makes all writes visible before printing.",
    },
    {
      kind: 'findbug',
      prompt: 'Sometimes this prints fewer than 3 lines, sometimes none at all. Click the buggy line.',
      code: `func main() {
	var wg sync.WaitGroup
	for i := range 3 {
		go func() {
			wg.Add(1)
			defer wg.Done()
			fmt.Println("task", i)
		}()
	}
	wg.Wait()
}`,
      bugLines: [5],
      explanation: "`Add` runs inside the new goroutine, so main can reach `Wait` while the counter is still 0. Move `wg.Add(1)` before the `go` statement.",
    },
    {
      kind: 'mcq',
      prompt: 'After `wg.Wait()` returns, can main read variables the goroutines wrote, without a mutex?',
      options: [
        'No, you always need a mutex to read data written by another goroutine',
        'Yes: each Done synchronizes before the return of Wait, so those writes are visible',
        'Only if the variables are atomic',
        'Only if GOMAXPROCS is 1',
      ],
      answer: 1,
      explanation: "WaitGroup provides a happens-before edge from each `Done` to `Wait` returning. That covers everything each goroutine did before its `Done`.",
    },
    {
      kind: 'mcq',
      prompt: 'What happens when the counter would go below zero?',
      options: [
        'It is clamped to zero',
        'Wait returns immediately',
        '`Add` panics with "sync: negative WaitGroup counter"',
        'Nothing; the next Add fixes it',
      ],
      answer: 2,
      explanation: "A negative counter means Add and Done are unbalanced, which is always a bug, so the sync package panics.",
    },
  ],
  exercises: [
    {
      id: 'l4-waitgroup-ex1',
      title: 'RunAll returns too early',
      kind: 'debug',
      difficulty: 'easy',
      prompt: md(
        "`RunAll(tasks)` must run every task in its own goroutine and return only after **all** of them have finished. The current version often returns before any task has run.",
        "Fix it. The test runs with `GOMAXPROCS(1)`, which makes the bug show up every time.",
      ),
      starter: `package main

import (
	"fmt"
	"sync"
)

// RunAll runs each task in its own goroutine and waits for all of them.
func RunAll(tasks []func()) {
	var wg sync.WaitGroup
	for _, task := range tasks {
		go func() {
			wg.Add(1)
			defer wg.Done()
			task()
		}()
	}
	wg.Wait()
}

func main() {
	results := make([]string, 3)
	RunAll([]func(){
		func() { results[0] = "a" },
		func() { results[1] = "b" },
		func() { results[2] = "c" },
	})
	fmt.Println(results)
}`,
      solution: `package main

import (
	"fmt"
	"sync"
)

// RunAll runs each task in its own goroutine and waits for all of them.
func RunAll(tasks []func()) {
	var wg sync.WaitGroup
	for _, task := range tasks {
		wg.Add(1)
		go func() {
			defer wg.Done()
			task()
		}()
	}
	wg.Wait()
}

func main() {
	results := make([]string, 3)
	RunAll([]func(){
		func() { results[0] = "a" },
		func() { results[1] = "b" },
		func() { results[2] = "c" },
	})
	fmt.Println(results)
}`,
      hints: [
        "When does `wg.Add(1)` run relative to `wg.Wait()`? Nothing forces the new goroutine to start first.",
        "With one P (GOMAXPROCS=1), main keeps running after each `go` statement and reaches `Wait` while the counter is still 0.",
        "Move `wg.Add(1)` out of the goroutine, just before the `go` statement.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"runtime"
	"sync/atomic"
	"testing"
)

func TestRunAllWaits(t *testing.T) {
	defer runtime.GOMAXPROCS(runtime.GOMAXPROCS(1))
	var done atomic.Int64
	tasks := make([]func(), 5)
	for i := range tasks {
		tasks[i] = func() { done.Add(1) }
	}
	RunAll(tasks)
	if n := done.Load(); n != 5 {
		t.Fatalf("RunAll returned after %d of 5 tasks finished", n)
	}
}

func TestRunAllEmpty(t *testing.T) {
	RunAll(nil) // must not block or panic
}`,
      },
      expectedOutputDescription: 'Both tests pass: all 5 tasks have finished when RunAll returns.',
    },
    {
      id: 'l4-waitgroup-ex2',
      title: 'A worker that never checks in',
      kind: 'debug',
      difficulty: 'easy',
      prompt: md(
        "`SumChunks` adds up each chunk in its own goroutine using a named `sumChunk` worker, then totals the partial sums. It hangs forever. Find out why and fix it, keeping the named worker function.",
      ),
      starter: `package main

import (
	"fmt"
	"sync"
)

func sumChunk(chunk []int, dst *int, wg sync.WaitGroup) {
	defer wg.Done()
	for _, v := range chunk {
		*dst += v
	}
}

// SumChunks sums every chunk concurrently and returns the grand total.
func SumChunks(chunks [][]int) int {
	partial := make([]int, len(chunks))
	var wg sync.WaitGroup
	for i, c := range chunks {
		wg.Add(1)
		go sumChunk(c, &partial[i], wg)
	}
	wg.Wait()
	total := 0
	for _, p := range partial {
		total += p
	}
	return total
}

func main() {
	fmt.Println(SumChunks([][]int{{1, 2}, {3, 4}, {5}}))
}`,
      solution: `package main

import (
	"fmt"
	"sync"
)

func sumChunk(chunk []int, dst *int, wg *sync.WaitGroup) {
	defer wg.Done()
	for _, v := range chunk {
		*dst += v
	}
}

// SumChunks sums every chunk concurrently and returns the grand total.
func SumChunks(chunks [][]int) int {
	partial := make([]int, len(chunks))
	var wg sync.WaitGroup
	for i, c := range chunks {
		wg.Add(1)
		go sumChunk(c, &partial[i], &wg)
	}
	wg.Wait()
	total := 0
	for _, p := range partial {
		total += p
	}
	return total
}

func main() {
	fmt.Println(SumChunks([][]int{{1, 2}, {3, 4}, {5}}))
}`,
      hints: [
        "Whose counter does `wg.Done()` inside `sumChunk` decrement?",
        "`sync.WaitGroup` is a struct; passing it as a parameter copies it. `go vet` would say `sumChunk passes lock by value`.",
        "Change the parameter to `*sync.WaitGroup` and pass `&wg`.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"testing"
	"time"
)

func TestSumChunks(t *testing.T) {
	res := make(chan int, 1)
	go func() { res <- SumChunks([][]int{{1, 2, 3}, {10, 20}, {}, {100}}) }()
	select {
	case got := <-res:
		if got != 136 {
			t.Fatalf("SumChunks = %d, want 136", got)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("SumChunks did not return within 2s: Wait is stuck")
	}
}`,
      },
      expectedOutputDescription: '`TestSumChunks` passes: 136, returned promptly.',
    },
  ],
  summary: [
    '`sync.WaitGroup` counts outstanding tasks: `Add` before starting, `Done` when finished, `Wait` until zero.',
    'Call `Add` before the `go` statement; `Add` inside the goroutine races with `Wait` (go vet reports it since Go 1.25).',
    'Pass WaitGroups by pointer; a copy\'s `Done` never reaches the original (go vet copylocks catches it).',
    'Each `Done` synchronizes before `Wait` returns, so results are visible afterwards; goroutines still must not race with each other.',
    'A negative counter panics; a WaitGroup may be reused only after the previous Wait has returned.',
  ],
  furtherReading: [
    { title: 'Package sync: WaitGroup', url: 'https://pkg.go.dev/sync#WaitGroup', kind: 'package' },
    { title: 'Go by Example: WaitGroups', url: 'https://gobyexample.com/waitgroups', kind: 'tutorial' },
    { title: 'The Go Memory Model', url: 'https://go.dev/ref/mem', kind: 'spec' },
    { title: 'Go 1.25 release notes (vet waitgroup analyzer, WaitGroup.Go)', url: 'https://go.dev/doc/go1.25', kind: 'official' },
  ],
  glossary: ['waitgroup', 'goroutine', 'happens-before', 'copylocks', 'go-vet'],
  thinking: {
    model: 'A WaitGroup is a counter of unfinished work with a door that opens at zero. The count must go up before the work could possibly finish, which is why Add belongs before the `go` statement, in the goroutine that will Wait.',
    questions: [
      'Is Add called before the goroutine starts, by the code that will Wait?',
      'Does every Add have exactly one matching Done, on every path?',
      'Is the WaitGroup shared by pointer and never copied?',
      'How do results come back, and are they read only after Wait?',
    ],
    approach: [
      'Call `wg.Add(1)` (or `Add(n)`) just before starting the goroutines.',
      'Make `defer wg.Done()` the first line inside each goroutine.',
      'Give each goroutine its own result slot (a slice index) or guard a shared result with a lock.',
      'Read results only after `wg.Wait()` returns.',
    ],
    rulesOfThumb: [
      'Add inside the goroutine races with Wait, which may see zero and return early.',
      'A negative counter panics; an extra Done is not harmless.',
      'On Go 1.25 or later, prefer `wg.Go` so the Add/Done pairing cannot be wrong.',
    ],
    misconceptions: [
      {
        myth: 'A WaitGroup collects results.',
        reality: 'It only counts; Wait gives a happens-before edge, so results written to separate slots are safe to read afterwards.',
      },
    ],
    models: ['run-it-in-your-head', 'invariants-first'],
  },
}
