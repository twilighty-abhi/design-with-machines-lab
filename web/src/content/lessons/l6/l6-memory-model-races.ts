import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l6a.ts'

export const lesson: Lesson = {
  id: 'l6-memory-model-races',
  moduleId: 'l6-m01-memory-model',
  title: 'What a data race really means',
  minutes: 16,
  objectives: [
    'Define a data race precisely, and tell racing accesses from safe ones (distinct fields, distinct elements)',
    'State DRF-SC: data-race-free programs behave as if sequentially consistent',
    'Explain what can go wrong in a racy program: lost updates, stale reads, torn multiword values, memory corruption',
    'Fix races with atomics, mutexes, ownership (sharding) or immutable snapshots',
  ],
  skills: ['concurrency', 'performance'],
  intro: md(
    "A **data race** is a write to a memory location happening concurrently with another read or write to the same location, unless all the accesses involved are atomic (`sync/atomic`). \"Concurrently\" means precisely: neither access happens before the other (previous lesson).",
    "Data races matter because they are the boundary of the Go memory model's main promise, **DRF-SC**: if your program is *data-race-free*, every execution behaves as if the goroutines' operations were interleaved one at a time in some order (sequentially consistent). You can reason about it with simple interleavings. Once there is a race, that promise is gone: you can see stale values, lost updates, combinations of values no interleaving could produce, and with multiword values even memory corruption.",
    "So the practical goal is not \"races that are probably fine\" but **no races at all**. This lesson shows what races do, what is and is not a race, and the four standard fixes.",
  ),
  analogy: md(
    "Two people editing the same paper form with pens at the same time. With a single checkbox, the result is one of their marks (a single-word race: some value wins). With a long field like an address, you can end up with the first half of one person's address and the second half of the other's: a value **neither of them wrote**. That second case is what a torn interface or slice header is, and the program then follows a pointer that belongs to the wrong length or type.",
  ),
  visual: {
    spec: { kind: 'concurrency', props: { scenario: 'race', workers: 3 } },
    caption: md(
      "A **conceptual simulation** of `counter++` from several goroutines with no synchronization. `++` is a load, an add and a store; when two goroutines load the same old value, one increment is lost. Compare with the mutex scenario from the previous lesson. In real hardware the loss is also affected by caches and compiler reordering, which the model doesn't draw.",
    ),
  },
  internals: md(
    "### Spec guarantee: what counts as a race",
    "A race needs **the same memory location**, **at least one write**, **no happens-before order**, and **at least one non-atomic access**. Not races: two goroutines writing different fields of a struct, different elements of a slice or array, or anything only read concurrently. Races: concurrent writes to a map (even to different keys, since the map's internal structure is shared), `append` to a shared slice, a `string` or interface variable assigned in one goroutine while read in another.",
    "### Spec guarantee: limits on the damage",
    "Unlike C and C++, where a race makes the entire program undefined, Go limits the effect of races on **single machine words**: a racy read of a word-sized-or-smaller location observes some write that actually happened to it (or the initial value), never an invented value. The model also forbids some compiler optimizations that would make races worse, such as inventing writes that the program didn't contain.",
    "**Multiword** values get no such protection. An interface is (type, data), a string is (pointer, length), a slice is (pointer, length, capacity). A racy read can see the pointer from one write and the length from another. The memory model says plainly that such races can lead to **arbitrary memory corruption**: e.g. a string header pointing at a 5-byte array with length 100, or an interface whose type word says `*BigStruct` while its data word points at a small int.",
    "### gc implementation detail: what the compiler may do",
    "Within a goroutine the compiler may reorder, merge or delete memory accesses as long as that goroutine can't tell. Example: in `for !stop { n++ }` with a plain `bool stop` written by another goroutine, the compiler may load `stop` once and keep it in a register, so the loop never ends. (When we ran exactly that program with Go 1.27.5 on amd64 it happened to stop. That is luck, not a guarantee, and a different compiler version or a slightly different loop body can change it.)",
    "### The race detector",
    "`go test -race` / `go run -race` instrument every memory access and report pairs of accesses with no happens-before edge *that actually occurred during the run*. It has no false positives but can't find races on paths your tests don't execute. It costs roughly 5–10× memory and 2–20× CPU. It requires cgo (`CGO_ENABLED=1` and a C toolchain); this course's runner has both, behind the **Race detector** switch. A classic: using a sleep as if it were synchronization.",
    fence(`package main

import (
	"fmt"
	"time"
)

func main() {
	ready := false
	go func() {
		ready = true
	}()
	time.Sleep(10 * time.Millisecond) // not synchronization
	fmt.Println("ready:", ready)
}`),
    "It prints `ready: true` every time, yet under `go run -race` it reports (**recorded output** from this course's runner, Go 1.27.5; paste it into the playground with the race detector on to reproduce):",
    fence(`==================
WARNING: DATA RACE
Read at 0x00c00009602f by main goroutine:
  main.main()
      /work/main.go:14 +0xe8

Previous write at 0x00c00009602f by goroutine 8:
  main.main.func1()
      /work/main.go:11 +0x2e

Goroutine 8 (finished) created at:
  main.main()
      /work/main.go:10 +0xa4
==================
Found 1 data race(s)`, 'text'),
    "The goroutine had **finished** 10 ms before the read, and the detector still reports it: it doesn't measure time, it checks for a happens-before edge, and `time.Sleep` creates none. The program exits with status 66.",
  ),
  deepDive: md(
    "### \"Benign\" races",
    "A common argument: \"it's just a stats counter, a lost update is fine\". The problem is that the cost isn't only a wrong number. The race detector will flag it forever, hiding real races in noise; the compiler may optimize the racy access in surprising ways; and the value may be multiword (a `time.Time` or `string` field) without anyone noticing. `atomic.Int64.Add` costs a few nanoseconds; use it.",
    "### Choosing the fix",
    "- **Atomic types** (`atomic.Int64`, `atomic.Bool`, `atomic.Pointer[T]`, Go 1.19+): single-variable counters, flags and pointer swaps.\n- **Mutex**: invariants over *several* variables, e.g. a map plus its size, or a balance plus a history slice.\n- **Ownership / sharding**: give each goroutine its own slot and combine at the end; no sharing, no contention.\n- **Immutable snapshots**: build a new value, publish it with `atomic.Pointer.Store`, never modify it afterwards. Readers are lock-free.\n- **Channels**: transfer ownership of a value from one goroutine to another.",
  ),
  example: {
    runnable: true,
    race: true,
    code: `package main

import (
	"fmt"
	"sync"
	"sync/atomic"
)

type Settings struct {
	Mode  string
	Limit int
}

var current atomic.Pointer[Settings]

func main() {
	// Counter: atomic read-modify-write, no lost updates.
	var hits atomic.Int64
	var wg sync.WaitGroup
	for range 8 {
		wg.Go(func() {
			for range 1000 {
				hits.Add(1)
			}
		})
	}
	wg.Wait()
	fmt.Println("hits:", hits.Load())

	// Sharding: each goroutine owns one slot, no sharing at all.
	sums := make([]int, 4)
	for w := range sums {
		wg.Go(func() {
			for i := range 100 {
				sums[w] += i
			}
		})
	}
	wg.Wait()
	fmt.Println("sums:", sums)

	// Immutable snapshot: build fully, then publish the pointer.
	current.Store(&Settings{Mode: "safe", Limit: 10})
	wg.Go(func() {
		next := &Settings{Mode: "fast", Limit: 100}
		current.Store(next)
	})
	wg.Wait()
	s := current.Load()
	fmt.Println("settings:", s.Mode, s.Limit)
}`,
    expectedOutput: `hits: 8000
sums: [4950 4950 4950 4950]
settings: fast 100`,
  },
  walkthrough: [
    { lines: [17, 28], text: "Eight goroutines each add 1000. `hits.Add(1)` is an atomic read-modify-write, so no increment is lost; with `hits++` on a plain `int64` the total would usually come out below 8000 and the race detector would report it." },
    { lines: [30, 40], text: "Each goroutine writes only `sums[w]`, its own element. Distinct slice elements are distinct memory locations, so this is race-free without any lock. `wg.Wait` then orders all writes before the print. The example runs with the race detector on and exits 0 with no report: the detector agrees that all three patterns are race-free." },
    { lines: [42, 50], text: "The writer builds `next` completely, then stores the pointer. Readers `Load` the pointer and get a fully initialized `Settings`. The rule that keeps this safe: never modify a `Settings` after publishing it." },
  ],
  mistakes: [
    {
      title: 'Concurrent map writes to "different keys"',
      wrong: `m := map[string]int{}
var wg sync.WaitGroup
for _, k := range []string{"a", "b"} {
	wg.Go(func() { m[k] = 1 })
}
wg.Wait()`,
      right: `var mu sync.Mutex
m := map[string]int{}
var wg sync.WaitGroup
for _, k := range []string{"a", "b"} {
	wg.Go(func() {
		mu.Lock()
		m[k] = 1
		mu.Unlock()
	})
}
wg.Wait()`,
      explanation: md(
        "A map is one data structure; inserting any key may rehash or grow shared memory. The runtime detects some concurrent map writes on its own and crashes the program (this is not recoverable):",
        fence('fatal error: concurrent map writes', 'text'),
        "Guard the map with a mutex, give each goroutine its own map and merge, or use `sync.Map` for its specific use cases.",
      ),
    },
    {
      title: 'Reading a shared interface or string while another goroutine assigns it',
      wrong: `var last any // written by a handler goroutine

go func() { last = bigStruct }()
fmt.Println(last) // racy multiword read`,
      right: `var last atomic.Value // or atomic.Pointer[T]

go func() { last.Store(bigStruct) }()
fmt.Println(last.Load())`,
      explanation: "An interface value is two words. A racy read can pair the type word of one write with the data word of another, which the memory model says may corrupt memory. Use `atomic.Value`, `atomic.Pointer[T]` or a mutex.",
    },
    {
      title: 'Thinking a race is only about wrong numbers',
      wrong: `// "lost updates are fine for metrics"
var requests int
func handle() { requests++ }`,
      right: `var requests atomic.Int64
func handle() { requests.Add(1) }`,
      explanation: "Even if a wrong count were acceptable, the program is no longer data-race-free, so DRF-SC no longer applies to it and the race detector output becomes noise that hides real bugs. The atomic version is nearly as cheap.",
    },
  ],
  bestPractices: [
    "Aim for zero data races; don't classify races as benign.",
    "Run `go test -race` in CI (on a platform with cgo and a C compiler) and exercise concurrent paths in tests so the detector can see them.",
    "Use typed atomics (`atomic.Int64`, `atomic.Bool`, `atomic.Pointer[T]`) rather than the older function forms on plain integers.",
    "Use a mutex whenever an invariant spans more than one variable.",
    "Prefer designs without sharing: per-goroutine state, ownership transfer over channels, immutable snapshots.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'Which of these is a **data race**?',
      options: [
        'Two goroutines write `p.X` and `p.Y` (different fields of the same struct) concurrently',
        'Two goroutines write `s[0]` and `s[1]` concurrently',
        'Two goroutines insert different keys into the same map concurrently',
        'Many goroutines read a global slice that nobody writes after main starts them',
      ],
      answer: 2,
      explanation: "Distinct fields and distinct elements are distinct memory locations. A map is one shared structure, so concurrent inserts conflict (and the runtime may crash with `concurrent map writes`). Concurrent reads alone are never a race.",
    },
    {
      kind: 'mcq',
      prompt: 'What does **DRF-SC** promise?',
      options: [
        'Every Go program behaves sequentially consistently',
        'Programs without data races behave as if goroutines\' operations were interleaved in a single order',
        'The race detector finds every race in a program',
        'Racy programs only lose updates, never corrupt memory',
      ],
      answer: 1,
      explanation: "DRF-SC = data-race-free programs are sequentially consistent. It says nothing good about racy programs, and the race detector only reports races that occur during the run.",
    },
    {
      kind: 'predict',
      prompt: 'Each goroutine owns one element. What is printed?',
      code: `package main

import (
	"fmt"
	"sync"
)

func main() {
	counts := make([]int, 3)
	var wg sync.WaitGroup
	for g := range counts {
		wg.Go(func() {
			for range 10 * (g + 1) {
				counts[g]++
			}
		})
	}
	wg.Wait()
	total := 0
	for _, c := range counts {
		total += c
	}
	fmt.Println(counts, total)
}`,
      answer: '[10 20 30] 60',
      explanation: "Goroutine g increments only `counts[g]`, so there is no conflict: 10, 20 and 30 increments. `wg.Wait` orders all of them before the reads in `main`.",
    },
    {
      kind: 'findbug',
      prompt: 'The program prints a total that is often below 4000. Click the racing line.',
      code: `package main

import (
	"fmt"
	"sync"
)

func main() {
	total := 0
	var wg sync.WaitGroup
	for range 4 {
		wg.Go(func() {
			for range 1000 {
				total++
			}
		})
	}
	wg.Wait()
	fmt.Println(total)
}`,
      bugLines: [14],
      explanation: "`total++` is a non-atomic load-add-store on a shared variable from four goroutines with no happens-before order between them. Use `atomic.Int64` or a mutex, or give each goroutine its own counter.",
    },
  ],
  exercises: [
    {
      id: 'l6-memory-model-races-ex1',
      title: 'Fix the racy stats counter',
      kind: 'debug',
      difficulty: 'easy',
      prompt: md(
        "`Stats` is updated by many request goroutines at once. Its `n` field is a plain `int64`, so `Hit` races and loses updates.",
        "Fix it by changing `n` to an **`atomic.Int64`** (package `sync/atomic`) and updating `Hit` and `Count` to use `Add` and `Load`. The test hammers `Hit` from 8 goroutines, also reads `s.n.Load()` directly, and runs under `go test -race`, so any remaining race fails it.",
      ),
      starter: `package main

import (
	"fmt"
	"sync"
)

type Stats struct {
	n int64
}

func (s *Stats) Hit() { s.n++ }

func (s *Stats) Count() int64 { return s.n }

func main() {
	var s Stats
	var wg sync.WaitGroup
	for range 8 {
		wg.Go(func() {
			for range 1000 {
				s.Hit()
			}
		})
	}
	wg.Wait()
	fmt.Println(s.Count())
}`,
      solution: `package main

import (
	"fmt"
	"sync"
	"sync/atomic"
)

type Stats struct {
	n atomic.Int64
}

func (s *Stats) Hit() { s.n.Add(1) }

func (s *Stats) Count() int64 { return s.n.Load() }

func main() {
	var s Stats
	var wg sync.WaitGroup
	for range 8 {
		wg.Go(func() {
			for range 1000 {
				s.Hit()
			}
		})
	}
	wg.Wait()
	fmt.Println(s.Count())
}`,
      hints: [
        "Import `sync/atomic` and declare the field as `n atomic.Int64`.",
        "`Add(1)` is an atomic increment; `Load()` is an atomic read.",
        "Atomic types must not be copied after first use, so keep the pointer receivers.",
      ],
      check: {
        type: 'test',
        race: true,
        testCode: `package main

import (
	"sync"
	"testing"
)

func TestStatsConcurrent(t *testing.T) {
	var s Stats
	var wg sync.WaitGroup
	for range 8 {
		wg.Go(func() {
			for range 5000 {
				s.Hit()
			}
		})
	}
	wg.Wait()
	if got := s.Count(); got != 40000 {
		t.Fatalf("Count() = %d, want 40000", got)
	}
	if got := s.n.Load(); got != 40000 {
		t.Fatalf("n.Load() = %d, want 40000", got)
	}
}`,
      },
      expectedOutputDescription: '`TestStatsConcurrent` passes.',
    },
  ],
  summary: [
    'A data race: concurrent accesses to one location, at least one a write, not all atomic, with no happens-before order.',
    'DRF-SC: race-free programs behave sequentially consistently; racy programs lose that guarantee.',
    'Single-word races read some written value; multiword races (strings, slices, interfaces) can tear and corrupt memory.',
    'Distinct struct fields and slice elements do not race; map writes do.',
    'Fix with atomics, a mutex, ownership/sharding, or immutable snapshots; find races with -race (needs cgo).',
  ],
  furtherReading: [
    { title: 'The Go Memory Model', url: 'https://go.dev/ref/mem', kind: 'spec' },
    { title: 'Data Race Detector', url: 'https://go.dev/doc/articles/race_detector', kind: 'official' },
    { title: 'Russ Cox: Programming Language Memory Models', url: 'https://research.swtch.com/plmm', kind: 'blog' },
  ],
  glossary: ['data-race', 'race-detector', 'memory-model', 'atomic', 'happens-before', 'mutex'],
  thinking: {
    model: 'A data race is two goroutines touching the same memory location, at least one writing, with no happens-before order between them. Race-free programs behave as if one access happened at a time; racy ones make no such promise, and in Go a race on a multiword value can corrupt memory.',
    questions: [
      'Which memory location exactly is shared: the whole map, one struct field, one slice element, an interface value?',
      'Is at least one access a write, and is there any synchronization between them?',
      'Is the value multiword (string, slice, interface), so a torn read could pair one word with another\'s?',
      'Who should own this data: one goroutine, a mutex, an atomic, or an immutable snapshot?',
    ],
    approach: [
      'Run the tests and a realistic load with -race to find races that actually execute.',
      'For each report, read both stacks and name the shared location and the two goroutines.',
      'Choose the fix by access pattern: an atomic for a single counter or flag, a mutex for a group of fields that change together, sharding or ownership for heavy writes, a snapshot swapped by atomic.Pointer for read-mostly data.',
      'Re-run with -race, and add a test that exercises the concurrent path so the race cannot quietly return.',
    ],
    rulesOfThumb: [
      'Distinct struct fields and distinct slice elements are distinct locations and do not race with each other; distinct keys in one map do race, because the map is one structure.',
      'There is no such thing as a benign race in Go; the compiler is allowed to assume races do not exist.',
      'A clean -race run proves only that the paths you ran were race-free.',
      'If several fields must stay consistent with each other, separate atomics are not enough; use a mutex or an immutable snapshot.',
    ],
    misconceptions: [
      { myth: 'A race only matters if the number comes out slightly wrong.', reality: 'Races on maps can crash the program, and races on strings, slices or interfaces can produce values that point at the wrong memory.' },
    ],
    models: ['invariants-first', 'one-owner-per-resource', 'share-by-communicating'],
  },
}
