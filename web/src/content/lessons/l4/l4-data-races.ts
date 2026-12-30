import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l4c.ts'

export const lesson: Lesson = {
  id: 'l4-data-races',
  moduleId: 'l4-m23-race-conditions',
  title: 'Data races',
  minutes: 14,
  glossary: ['data-race', 'race-detector', 'memory-model', 'happens-before', 'critical-section', 'mutex'],
  objectives: [
    'Define a data race precisely, the way the Go memory model does',
    'Explain why counter++ from several goroutines loses updates',
    'Know why a racy Go program has no guaranteed behavior, including torn reads of multi-word values',
    "Recognize the runtime's \"concurrent map writes\" fatal error and fix races with a mutex, atomics, or by not sharing",
  ],
  skills: ['concurrency'],
  intro: md(
    "A **data race** happens when two goroutines access the same memory location at the same time, at least one of the accesses is a write, and nothing orders them (no mutex, channel operation, atomic, or other synchronization between them). It is the single most common concurrency bug, and Go's answer to it is blunt: a program with a data race has no guaranteed behavior.",
    "The classic example is `counter++` from several goroutines. It looks like one step but is three: load the value, add one, store it back. Two goroutines that load the same value both store the same result, and one increment vanishes. That is a **lost update**.",
    "Races are hard because they are timing-dependent. The same program may print the right answer a thousand times and then the wrong one in production under load. You cannot test your way to confidence by running it more; you fix races by construction: synchronize every shared access, or stop sharing.",
  ),
  analogy: md(
    "Two people editing the same paragraph of a document offline. Each downloads the current text, edits it, and uploads the result. Whoever uploads last wins and silently erases the other's change. Neither did anything wrong individually; the bug is that nothing coordinated them. A mutex is a \"checked out by\" lock on the paragraph.",
  ),
  visual: {
    spec: { kind: 'concurrency', props: { scenario: 'race', workers: 3 } },
    caption: md(
      "A **conceptual simulation** (not real execution) of `counter++` split into `tmp := counter` and `counter = tmp + 1`. Step through it and watch two goroutines load the same value before either stores. Change the number of goroutines and reshuffle the seed: some interleavings lose updates, some don't, which is exactly why races slip through testing.",
    ),
  },
  moreVisuals: [
    {
      spec: { kind: 'concurrency', props: { scenario: 'mutex', workers: 3 } },
      caption: md(
        "The same counter with a `sync.Mutex` (also a **conceptual simulation**). The load and store happen inside the critical section, so no other goroutine can interleave between them; the total is right for every seed.",
      ),
    },
  ],
  internals: md(
    "### What the memory model says (spec-level)",
    "The Go memory model defines a data race as a write to a memory location happening concurrently with another read or write to that same location, unless all the accesses involved are atomic (`sync/atomic`). \"Concurrently\" means neither access *happens before* the other through synchronization: channel sends and receives, mutex Lock/Unlock, `sync.WaitGroup`, `sync.Once`, atomics, and goroutine creation.",
    "- **Data-race-free programs** behave as if goroutines' steps were interleaved one at a time (sequential consistency). This is the guarantee you get by synchronizing properly.\n- **Racy programs**: for a read of a single machine word or smaller, Go promises only that you see *some* value actually written to that location (not out-of-thin-air values). For anything larger, including strings, slices, interfaces and structs, a racy read can see a **torn value**: half old, half new. A torn interface or slice header can point at the wrong data and corrupt memory or crash. The memory model explicitly allows implementations to report a race and stop the program.",
    "### Distinct locations do not race",
    "Each struct field and each slice or array element is its own memory location. Two goroutines writing `results[0]` and `results[1]` do **not** race. That is the basis of the simplest safe pattern: give each goroutine its own slot and combine after `Wait`.",
    "### Runtime map checks (gc implementation detail)",
    "Maps are not safe for concurrent use when any goroutine writes. The runtime keeps a cheap \"writing\" flag in each map and, if it notices a conflict, kills the program with a fatal error that **cannot be recovered**:",
    fence(`fatal error: concurrent map writes

goroutine 8 [running]:
internal/runtime/maps.fatal({0x48180c?, 0x0?})
	.../runtime/panic.go:1197 +0x18
main.main.func1()
	.../main.go:11 +0x56`, 'text'),
    "(Recorded output from Go 1.27.5.) Variants include `concurrent map read and map write` and `concurrent map iteration and map write`. The check is best-effort: a racy map program can also run without the message and silently corrupt the map. Don't rely on it; it is a smoke alarm, not a sprinkler.",
  ),
  deepDive: md(
    "### Why \"benign\" races aren't",
    "A common rationalization: \"it's just a flag, a stale read is fine\". But the compiler is allowed to assume no other goroutine changes a variable between synchronization points. In this loop it may load `done` once and spin forever:",
    fence(`var done bool

go func() { work(); done = true }()
for !done { // racy: may never observe the write
}`),
    "Use `atomic.Bool`, a channel, or a `sync.WaitGroup` instead. The fix also makes the intent obvious to readers and tools.",
    "### Fixing a race: three options",
    "1. **Don't share.** Each goroutine owns its data; results flow back over a channel or into separate slots. Usually the cleanest.\n2. **Lock.** Guard the shared data with a `sync.Mutex` (or `RWMutex`) around every access.\n3. **Atomics.** For a single independent value, `sync/atomic`.",
    "### Seeing it with the race detector",
    "The example below runs with the **Race detector** switch on (`go run -race`). The output still shows the lost updates, but stderr now starts with a report naming the exact load and store (**recorded output** from this course's runner, first report of several; switch the detector off to get exit status 0 and no report):",
    fence(`==================
WARNING: DATA RACE
Write at 0x00c00009a038 by goroutine 10:
  main.main.func1()
      /work/main.go:18 +0x53

Previous read at 0x00c00009a038 by goroutine 9:
  main.main.func1()
      /work/main.go:16 +0x37
...
Found 2 data race(s)`, 'text'),
    "Line 18 is the store `racy = v + 1` in one goroutine, line 16 the load `v := racy` in another. The `safe` loop produces no report: its accesses are ordered by the mutex. The detector finds data races that actually execute in a run; it cannot prove their absence (details in [Using the race detector](/lesson/l4-race-detector)).",
  ),
  example: {
    runnable: true,
    nondeterministic: true,
    race: true,
    expectRace: true,
    code: `package main

import (
	"fmt"
	"runtime"
	"sync"
)

func main() {
	var wg sync.WaitGroup

	racy := 0
	for range 4 {
		wg.Go(func() {
			for range 1000 {
				v := racy // load
				runtime.Gosched()
				racy = v + 1 // store
			}
		})
	}
	wg.Wait()

	var mu sync.Mutex
	safe := 0
	for range 4 {
		wg.Go(func() {
			for range 1000 {
				mu.Lock()
				v := safe
				runtime.Gosched()
				safe = v + 1
				mu.Unlock()
			}
		})
	}
	wg.Wait()

	fmt.Println("racy:", racy)
	fmt.Println("safe:", safe)
}`,
  },
  walkthrough: [
    { lines: [12, 22], text: "Four goroutines each increment `racy` 1000 times, written as an explicit load and store. `runtime.Gosched()` yields the processor between them; it doesn't create the bug, it just widens the window that `racy++` always has so you can see it in a short run. This is a data race." },
    { lines: [16, 18], text: "Goroutine A loads 7 and yields; B, C and D also load 7 and yield; then each stores 8. Four increments, one effect. In our runs the result was 1000 instead of 4000, but a racy program has no guaranteed result at all." },
    { lines: [24, 37], text: "The same loop under a mutex. The load, the yield and the store all happen while holding `mu`, so other goroutines wait at `Lock`. Yielding inside the critical section is harmless: nobody else can enter it." },
    { lines: [39, 40], text: "Reading `racy` and `safe` after `wg.Wait()` is not a race: `Wait` returning happens after every goroutine's `Done`, which orders their writes before these reads. `safe` is always 4000; `racy` varies (run it a few times). With the race detector on, the program then exits with status 66 because races were reported." },
  ],
  mistakes: [
    {
      title: 'Sharing a map between goroutines without a lock',
      wrong: `counts := map[string]int{}
for _, doc := range docs {
	wg.Go(func() {
		for _, w := range doc {
			counts[w]++ // concurrent map writes
		}
	})
}`,
      right: `var mu sync.Mutex
counts := map[string]int{}
for _, doc := range docs {
	wg.Go(func() {
		for _, w := range doc {
			mu.Lock()
			counts[w]++
			mu.Unlock()
		}
	})
}`,
      explanation: "Built-in maps are not safe for concurrent writes. You'll usually get `fatal error: concurrent map writes` (unrecoverable), sometimes just wrong counts. Lock around every access, or let each goroutine count into its own map and merge after `Wait` (no lock needed, often faster).",
    },
    {
      title: 'Polling a plain bool as a "done" flag',
      wrong: `var stop bool
go func() {
	for !stop {
		poll()
	}
}()
stop = true`,
      right: `var stop atomic.Bool
go func() {
	for !stop.Load() {
		poll()
	}
}()
stop.Store(true)`,
      explanation: "The write and the reads are unsynchronized: a data race. Besides being undefined, the compiler may hoist the read out of the loop so the goroutine never stops. Use `atomic.Bool`, or better, a `context.Context` or a closed channel for cancellation.",
    },
    {
      title: 'Believing a correct result means no race',
      explanation: "A racy counter often prints the right total when there are few iterations or one CPU, because the goroutines happen not to overlap. Concurrency bugs are about what *can* happen under any scheduling, not what did happen once. Reason from synchronization, and run tests with `-race` (the exercises below are graded that way).",
    },
  ],
  bestPractices: [
    "For every variable touched by more than one goroutine, be able to name what synchronizes it (a mutex, a channel, an atomic, `WaitGroup.Wait`).",
    "Prefer designs that don't share: per-goroutine slots or maps merged after `Wait`, or results sent over a channel.",
    "Never \"optimize away\" synchronization for a flag or counter; use `sync/atomic` if a mutex feels heavy.",
    "Run tests with `go test -race` in CI on a platform that supports it.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'Which of these is a data race?',
      options: [
        'Two goroutines read the same global string at the same time, and nobody writes it',
        'Goroutine A writes results[0] while goroutine B writes results[1] of the same slice',
        'Goroutine A writes a package-level int while goroutine B reads it, with no synchronization',
        'Two goroutines call Add(1) on the same atomic.Int64',
      ],
      answer: 2,
      explanation: "A race needs the same location, concurrent access, and at least one non-atomic write. Concurrent reads are fine; different slice elements are different locations; atomic operations are excluded by definition.",
    },
    {
      kind: 'mcq',
      prompt: 'A racy program reads a `string` variable while another goroutine assigns a new string to it. What can the reader see?',
      options: [
        'Either the old or the new string, guaranteed',
        'Possibly a torn value: the new pointer with the old length (or vice versa), which can read out of bounds',
        'Always the old string, because strings are immutable',
        'Nothing: the read blocks until the write finishes',
      ],
      answer: 1,
      explanation: "A string is two words (pointer, length). The memory model only guarantees whole values for racy reads of single-word-or-smaller locations; a string can be torn. Immutability of the bytes doesn't help when the header itself is half-written.",
    },
    {
      kind: 'findbug',
      prompt: 'This function is supposed to sum results computed in parallel. Click the line with the data race.',
      code: `func parallelSum(nums []int) int {
	var wg sync.WaitGroup
	total := 0
	for _, n := range nums {
		wg.Go(func() {
			total += square(n)
		})
	}
	wg.Wait()
	return total
}`,
      bugLines: [6],
      explanation: "Every goroutine reads and writes `total` without synchronization: a data race with lost updates. Write each result into its own slice element and sum after `Wait`, or protect `total` with a mutex.",
    },
    {
      kind: 'mcq',
      prompt: 'Your service crashed with `fatal error: concurrent map writes`. Can you add a `recover()` in the goroutine to keep the server alive?',
      options: [
        'Yes, recover catches all runtime errors',
        'No: it is a fatal error, not a panic, so it cannot be recovered; the fix is to synchronize map access',
        'Yes, but only in the goroutine that started the write',
        'No, but setting GODEBUG=mapcheck=0 disables it',
      ],
      answer: 1,
      explanation: "The runtime reports map misuse with `fatal error`, which terminates the program and bypasses `recover`. There is no setting to turn it off; protect the map with a mutex, use per-goroutine maps, or use `sync.Map` for its specific use cases.",
    },
  ],
  exercises: [
    {
      id: 'l4-data-races-ex1',
      title: 'Fix the lost updates',
      kind: 'debug',
      difficulty: 'easy',
      prompt: md(
        "`Counter.Inc` reads the count, does some work (simulated with `runtime.Gosched()`, which lets other goroutines run), then writes the count back. When several goroutines call it, updates are lost.",
        "Fix `Counter` so that concurrent `Inc` calls never lose an update and `Value` is safe to call concurrently too. Keep the `runtime.Gosched()` call inside `Inc`: real code does work between reading and writing all the time. The test runs 4 goroutines × 500 increments, expects 2000, and runs under `go test -race`: any data race fails it, even when the total happens to be right.",
      ),
      starter: `package main

import (
	"fmt"
	"runtime"
	"sync"
)

type Counter struct {
	n int
}

func (c *Counter) Inc() {
	v := c.n
	runtime.Gosched() // some work between read and write
	c.n = v + 1
}

func (c *Counter) Value() int {
	return c.n
}

func main() {
	var c Counter
	var wg sync.WaitGroup
	for range 4 {
		wg.Go(func() {
			for range 500 {
				c.Inc()
			}
		})
	}
	wg.Wait()
	fmt.Println(c.Value())
}`,
      solution: `package main

import (
	"fmt"
	"runtime"
	"sync"
)

type Counter struct {
	mu sync.Mutex
	n  int
}

func (c *Counter) Inc() {
	c.mu.Lock()
	defer c.mu.Unlock()
	v := c.n
	runtime.Gosched() // some work between read and write
	c.n = v + 1
}

func (c *Counter) Value() int {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.n
}

func main() {
	var c Counter
	var wg sync.WaitGroup
	for range 4 {
		wg.Go(func() {
			for range 500 {
				c.Inc()
			}
		})
	}
	wg.Wait()
	fmt.Println(c.Value())
}`,
      hints: [
        "The read (`v := c.n`) and the write (`c.n = v + 1`) must happen as one unit that no other goroutine can interleave with.",
        "Add a `mu sync.Mutex` field to `Counter`.",
        "Lock at the start of `Inc` and `Value` and `defer c.mu.Unlock()`. An `atomic.Int64` can't help here: the work happens between the read and the write.",
      ],
      check: {
        type: 'test',
        race: true,
        testCode: `package main

import (
	"sync"
	"testing"
)

func TestCounter(t *testing.T) {
	var c Counter
	var wg sync.WaitGroup
	for range 4 {
		wg.Go(func() {
			for range 500 {
				c.Inc()
				_ = c.Value()
			}
		})
	}
	wg.Wait()
	if got := c.Value(); got != 2000 {
		t.Fatalf("Value() = %d after 2000 increments, want 2000", got)
	}
}`,
      },
      expectedOutputDescription: '`TestCounter` passes.',
    },
    {
      id: 'l4-data-races-ex2',
      title: 'Parallel results without sharing',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Implement `SquareAll(nums []int) []int`: return a slice where element `i` is `nums[i]*nums[i]`, computing each square in **its own goroutine**.",
        "Avoid both locks and data races by giving every goroutine its own element of a pre-allocated result slice; different elements are different memory locations. Wait for all goroutines before returning. The test runs under `go test -race`.",
      ),
      starter: `package main

import (
	"fmt"
	"sync"
)

// SquareAll squares every number, one goroutine per element.
func SquareAll(nums []int) []int {
	var wg sync.WaitGroup
	// TODO: allocate the result, start one goroutine per element, wait.
	wg.Wait()
	return nil
}

func main() {
	fmt.Println(SquareAll([]int{1, 2, 3, 4}))
}`,
      solution: `package main

import (
	"fmt"
	"sync"
)

// SquareAll squares every number, one goroutine per element.
func SquareAll(nums []int) []int {
	var wg sync.WaitGroup
	out := make([]int, len(nums))
	for i, n := range nums {
		wg.Go(func() {
			out[i] = n * n
		})
	}
	wg.Wait()
	return out
}

func main() {
	fmt.Println(SquareAll([]int{1, 2, 3, 4}))
}`,
      hints: [
        "`out := make([]int, len(nums))` allocates every slot up front, so no goroutine needs `append` (which would race on the slice header).",
        "Since Go 1.22 each loop iteration has its own `i` and `n`, so the closure can use them directly.",
        "`wg.Go(func() { out[i] = n * n })`, then `wg.Wait()` before `return out`.",
      ],
      check: {
        type: 'test',
        race: true,
        testCode: `package main

import (
	"slices"
	"testing"
)

func TestSquareAll(t *testing.T) {
	in := make([]int, 200)
	want := make([]int, 200)
	for i := range in {
		in[i] = i - 100
		want[i] = (i - 100) * (i - 100)
	}
	if got := SquareAll(in); !slices.Equal(got, want) {
		t.Fatalf("SquareAll wrong: got %v", got)
	}
	if got := SquareAll(nil); len(got) != 0 {
		t.Fatalf("SquareAll(nil) = %v, want empty", got)
	}
}`,
      },
      expectedOutputDescription: '`TestSquareAll` passes.',
    },
  ],
  summary: [
    'A data race: concurrent accesses to one memory location, at least one a write, not ordered by synchronization, not all atomic.',
    'counter++ is load, add, store; interleaving goroutines lose updates.',
    'Racy Go programs have no guaranteed behavior; multi-word values (strings, slices, interfaces) can be torn.',
    'Concurrent map writes trigger an unrecoverable fatal error, on a best-effort basis.',
    'Fix races by not sharing, by locking every access, or with atomics for single values; a correct output proves nothing.',
  ],
  furtherReading: [
    { title: 'The Go Memory Model', url: 'https://go.dev/ref/mem', kind: 'spec' },
    { title: 'Data Race Detector', url: 'https://go.dev/doc/articles/race_detector', kind: 'official' },
    { title: 'Go FAQ: Why are map operations not defined to be atomic?', url: 'https://go.dev/doc/faq#atomic_maps', kind: 'official' },
  ],
  thinking: {
    model: "A data race is a precise thing: two goroutines access the same memory, at least one writes, and nothing orders the two. It is a property of the program's possible executions, not of the output you happened to see, so 'the result looked right' proves nothing.",
    questions: [
      'Which memory location do two goroutines touch?',
      'Is at least one of those accesses a write?',
      'What happens-before edge (channel, lock, atomic, Wait, Once) orders them, if any?',
      'Is the type multi-word (string, slice, interface, map), so a race could tear a value or crash?',
    ],
    approach: [
      'Name the shared location and both accesses.',
      'Look for a synchronization edge between them; if there is none, it is a race.',
      'Fix by not sharing (separate slots, confinement), by a mutex, or by an atomic for a single value.',
      'Confirm with `go test -race` on a test that really runs the concurrent path.',
    ],
    rulesOfThumb: [
      'Polling a plain bool as a done flag is a race; the compiler may even hoist the read out of the loop.',
      'Concurrent map writes can kill the process with a fatal error that `recover` cannot catch.',
      'Give each goroutine its own slice index and read after Wait; nothing is shared.',
    ],
    misconceptions: [
      {
        myth: 'A race on a single integer is harmless.',
        reality: 'Increments still lose updates, and the compiler may cache or hoist racy reads, so the program can behave in ways the source does not suggest.',
      },
    ],
    models: ['where-is-the-state', 'run-it-in-your-head'],
  },
}
