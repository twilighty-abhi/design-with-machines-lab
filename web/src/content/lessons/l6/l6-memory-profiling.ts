import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l6b.ts'

export const lesson: Lesson = {
  id: 'l6-memory-profiling',
  moduleId: 'l6-m10-memory-profiling',
  title: 'Heap and allocation profiles',
  minutes: 16,
  glossary: ['heap-profile', 'pprof', 'pprof-flat-cum', 'allocation', 'heap-allocation'],
  objectives: [
    'Distinguish in-use memory (what is live) from allocated memory (what was ever allocated)',
    'Collect heap profiles with go test -memprofile and pprof.WriteHeapProfile, and pick the right sample index',
    'Read -benchmem, testing.AllocsPerRun, runtime.MemStats and runtime/metrics',
    'Find an allocation hot spot and verify the fix with an allocation budget',
  ],
  skills: ['performance', 'testing'],
  intro: md(
    "Memory problems come in two different shapes. A **leak or bloat** problem is about memory that stays **live**: the heap grows and the process gets OOM-killed. A **churn** problem is about memory that is **allocated** and quickly becomes garbage: nothing leaks, but the allocator and the garbage collector burn CPU. The fixes are different, so the first job is telling them apart.",
    "Go's heap profile records both. It samples allocation sites (with their call stacks) and tracks which sampled objects are still alive after the last GC. You choose the view in `go tool pprof`: `inuse_space`/`inuse_objects` for what is live, `alloc_space`/`alloc_objects` for everything allocated since the program started.",
  ),
  analogy: md(
    "A warehouse tracks two numbers. **Stock on the shelves** is in-use memory: if it keeps rising, you'll run out of room. **Deliveries received this year** is allocated memory: a store that receives and throws out a truckload every hour has little stock but a huge handling bill. The heap profile is the delivery log with a note next to each delivery saying whether it's still on the shelf.",
  ),
  internals: md(
    "### How the heap profile is collected (gc runtime)",
    "The allocator samples on average **one allocation per `runtime.MemProfileRate` bytes** (default 512 KiB), recording the allocation's stack. Sampling keeps the overhead low enough to leave on in production; pprof scales the samples back up to estimates. For an exact profile in a test or demo, set `runtime.MemProfileRate = 1` once, at the start of `main` (or `go test -memprofilerate=1`).",
    "The heap profile reports statistics **as of the most recently completed garbage collection**, so in-use numbers reflect what survived a GC. Call `runtime.GC()` before writing a heap profile by hand if you want it up to date. The `heap` and `allocs` profiles contain the same data; they only differ in which sample index pprof shows by default (`inuse_space` vs `alloc_space`).",
    "### One profile, two answers",
    "This program keeps 4 KiB per id in a global map (`remember`) and builds a throwaway string per id with `fmt.Sprintf` (`render`). It ran with `MemProfileRate = 1`, called `runtime.GC()`, then `pprof.WriteHeapProfile`. Recorded output:",
    fence(`$ go tool pprof -sample_index=inuse_space -top memdemo heap.out
Type: inuse_space
Showing nodes accounting for 8160.39kB, 99.56% of 8196.58kB total
      flat  flat%   sum%        cum   cum%
 8160.38kB 99.56% 99.56%  8160.38kB 99.56%  main.remember (inline)
    0.02kB 0.00019% 99.56%  8163.24kB 99.59%  main.main
         0     0% 99.56%  8163.24kB 99.59%  runtime.main

$ go tool pprof -sample_index=alloc_space -top memdemo heap.out
Type: alloc_space
Showing nodes accounting for 15928.43kB, 99.71% of 15974.87kB total
      flat  flat%   sum%        cum   cum%
 8317.26kB 52.06% 52.06%  8317.26kB 52.06%  main.remember (inline)
 4806.31kB 30.09% 82.15%  7624.10kB 47.73%  main.render
 1561.72kB  9.78% 91.93%  1574.66kB  9.86%  fmt.Sprintf
 1243.12kB  7.78% 99.71%  1243.12kB  7.78%  internal/bytealg.MakeNoZero

$ go tool pprof -sample_index=alloc_objects -top memdemo heap.out
Type: alloc_objects
      flat  flat%   sum%        cum   cum%
     99950 63.38% 63.38%      99980 63.40%  fmt.Sprintf
     53604 33.99% 97.38%     155584 98.67%  main.render
      2049  1.30% 98.68%       2049  1.30%  main.remember (inline)`, 'text'),
    "- **inuse_space**: only `remember` matters. If the process were running out of memory, this is the view that finds the culprit (the ever-growing map).\n- **alloc_space**: `render` allocated almost as many bytes as `remember`, all of it now garbage.\n- **alloc_objects**: `render` and `fmt.Sprintf` account for 97% of all allocations by count. Allocation *count* is what costs CPU in the allocator and GC, so this view finds churn.",
    "### Cheaper signals",
    "- `go test -bench=. -benchmem` adds `B/op` and `allocs/op` columns: the quickest churn check.\n- `testing.AllocsPerRun(n, f)` returns the average allocations per call; use it in unit tests as an **allocation budget**.\n- `runtime.ReadMemStats` gives `HeapAlloc` (live heap bytes), `TotalAlloc` (cumulative bytes) and `Mallocs`, but it briefly stops the world, so don't call it in a hot loop.\n- `runtime/metrics` (Go 1.16+) is the cheaper, stable interface for monitoring, with names such as `/gc/heap/allocs:bytes`, `/gc/heap/allocs:objects` and `/gc/heap/live:bytes`.",
  ),
  deepDive: md(
    "### From a benchmark",
    fence(`go test -bench=Top -run='^$' -benchmem -memprofile mem.out
go tool pprof -sample_index=alloc_objects -top mem.out
go tool pprof -sample_index=alloc_space -list 'Top' mem.out`, 'text'),
    "`-memprofile` writes the `allocs` profile at the end of the test run, so its in-use numbers describe the state after the benchmarks finished and are rarely meaningful. Use the alloc views there; use a live service's `heap` profile for leaks.",
    "### Comparing snapshots to find a leak",
    "A single in-use profile shows what is big, not what is growing. Take two heap profiles minutes apart and diff them: `go tool pprof -base heap1.out heap2.out` shows only the growth. The pprof lessons cover `-base` and the `/debug/pprof/heap` endpoint.",
    "### Why allocations cost CPU",
    "Each heap allocation runs `runtime.mallocgc` (Go 1.27 adds size-specialized fast paths for small objects, up to 30% cheaper per the release notes), and every allocated byte brings the next GC cycle closer. Fewer, larger allocations and stack-allocated values (see the escape-analysis lessons) reduce both costs.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"runtime"
	"strconv"
	"strings"
	"testing"
)

var keep [][]byte

func joinSprintf(id int) string {
	var parts []string
	for i := 0; i < 50; i++ {
		parts = append(parts, fmt.Sprintf("item-%d-%d", id, i))
	}
	return strings.Join(parts, ",")
}

func joinBuilder(id int) string {
	var b strings.Builder
	b.Grow(50 * 16)
	for i := 0; i < 50; i++ {
		if i > 0 {
			b.WriteByte(',')
		}
		b.WriteString("item-")
		b.WriteString(strconv.Itoa(id))
		b.WriteByte('-')
		b.WriteString(strconv.Itoa(i))
	}
	return b.String()
}

func main() {
	fmt.Println("same result:", joinSprintf(7) == joinBuilder(7))
	fmt.Println("allocs/op Sprintf:", testing.AllocsPerRun(100, func() { joinSprintf(7) }))
	fmt.Println("allocs/op Builder:", testing.AllocsPerRun(100, func() { joinBuilder(7) }))

	var before, after runtime.MemStats
	runtime.GC()
	runtime.ReadMemStats(&before)
	for i := 0; i < 1000; i++ {
		_ = joinSprintf(i)                       // garbage
		keep = append(keep, make([]byte, 1024)) // stays live
	}
	runtime.GC()
	runtime.ReadMemStats(&after)
	allocated := after.TotalAlloc - before.TotalAlloc
	live := after.HeapAlloc - before.HeapAlloc
	fmt.Println("allocated > 3 MiB:", allocated > 3<<20)
	fmt.Println("still live ~1 MiB:", live > 1<<20 && live < 2<<20)
}`,
    expectedOutput: `same result: true
allocs/op Sprintf: 56
allocs/op Builder: 1
allocated > 3 MiB: true
still live ~1 MiB: true`,
  },
  walkthrough: [
    { lines: [13, 19], text: "`joinSprintf` allocates a string per `Sprintf`, grows the `parts` slice several times, and allocates the joined result: 56 allocations per call." },
    { lines: [21, 34], text: "`joinBuilder` reserves its buffer once with `Grow` and writes into it. `strconv.Itoa` of a small number returns a preallocated string, and `b.String()` doesn't copy: one allocation." },
    { lines: [37, 39], text: "`testing.AllocsPerRun` runs the function (plus one warm-up) and reports the average mallocs per run. It works outside tests too, which makes it a handy allocation budget." },
    { lines: [41, 48], text: "Bracket a workload with `runtime.GC()` and `ReadMemStats`. `joinSprintf`'s results are discarded immediately; the 1 KiB slices are kept in a global." },
    { lines: [49, 53], text: "`TotalAlloc` (everything ever allocated) grew by several MiB, but `HeapAlloc` (live after GC) only by about the 1 MiB that `keep` holds. The program prints thresholds instead of raw numbers because exact byte counts vary slightly between runs." },
  ],
  mistakes: [
    {
      title: 'Hunting a leak in the alloc_space view',
      explanation: "In the recorded example, `render` looks like a big consumer under `alloc_space`, but none of its memory is retained. For \"the process keeps growing\", use `inuse_space` (and diff two snapshots with `-base`); for \"too much GC CPU\", use `alloc_objects`.",
    },
    {
      title: 'Writing a heap profile without a recent GC',
      wrong: `pprof.WriteHeapProfile(f) // right after the interesting work`,
      right: `runtime.GC() // heap profile reflects the last completed GC
pprof.WriteHeapProfile(f)`,
      explanation: "In-use numbers come from the last completed GC cycle. Without one, recently freed or recently allocated objects may be missing or still counted. In a live server, `/debug/pprof/heap?gc=1` does the same.",
    },
    {
      title: 'Changing MemProfileRate in the middle of a run',
      wrong: `func handler(w http.ResponseWriter, r *http.Request) {
	runtime.MemProfileRate = 1 // "just for this request"
	...
}`,
      explanation: "pprof scales samples assuming one constant rate for the whole process. Set it once, as early as possible in `main`, or not at all. A rate of 1 also makes every allocation slower, so keep it out of production.",
    },
    {
      title: 'Calling runtime.ReadMemStats on every request',
      explanation: "`ReadMemStats` stops the world to collect consistent numbers. Exporting it on each scrape is fine; calling it in a hot path adds latency. `runtime/metrics.Read` is designed for frequent sampling.",
    },
  ],
  bestPractices: [
    "Ask first whether the problem is live memory (inuse) or churn (alloc_objects), then pick the view.",
    "Always run benchmarks with `-benchmem`; allocs/op is often the first number to move.",
    "Lock in wins with a test using `testing.AllocsPerRun` as an allocation budget.",
    "Use `runtime/metrics` for continuous monitoring and save heap profiles for investigation.",
    "Find leaks by diffing two in-use profiles taken some time apart.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'A service\'s memory grows by 200 MB per hour until it is OOM-killed. Which pprof view of the heap profile should you start with?',
      options: ['alloc_objects', 'alloc_space', 'inuse_space', 'The CPU profile'],
      answer: 2,
      explanation: "Growth is about memory that stays live, which `inuse_space` shows. Diffing two inuse snapshots with `-base` isolates what grew.",
    },
    {
      kind: 'mcq',
      prompt: 'The CPU profile shows 25% in `runtime.mallocgc` and the GC. Which view helps most?',
      options: ['inuse_space', 'alloc_objects', 'goroutine', 'threadcreate'],
      answer: 1,
      explanation: "Allocator and GC CPU are driven by allocation volume, especially the number of objects. `alloc_objects` ranks the sites that allocate most often.",
    },
    {
      kind: 'predict',
      prompt: 'What does this print? (`strconv.Itoa` of a value below 100 returns a preallocated string.)',
      code: `package main

import (
	"fmt"
	"strconv"
	"strings"
	"testing"
)

func a() string { return strconv.Itoa(7) + "-" + strconv.Itoa(42) }

func b() string {
	var sb strings.Builder
	sb.Grow(8)
	sb.WriteString(strconv.Itoa(7))
	sb.WriteByte('-')
	sb.WriteString(strconv.Itoa(42))
	return sb.String()
}

func main() {
	fmt.Println(a() == b())
	fmt.Println(testing.AllocsPerRun(100, func() { _ = b() }))
}`,
      answer: `true
1`,
      explanation: "Both build `\"7-42\"`. `b` allocates only the builder's buffer once (`Grow`), and `String()` returns it without copying, so one allocation per run.",
    },
    {
      kind: 'mcq',
      prompt: 'Why does `go tool pprof` report memory sizes that are estimates rather than exact counts by default?',
      options: [
        'The GC moves objects, so their sizes change',
        'The runtime samples about one allocation per 512 KiB allocated and scales the samples up',
        'Heap profiles only include objects larger than 512 KiB',
        'pprof rounds everything to the nearest kilobyte',
      ],
      answer: 1,
      explanation: "With the default `MemProfileRate` (512 KiB) only a sample of allocations is recorded, which is what keeps the profiler cheap enough for production. Set the rate to 1 for exact numbers in tests.",
    },
  ],
  exercises: [
    {
      id: 'l6-memory-profiling-ex1',
      title: 'Join IDs within an allocation budget',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "An `alloc_objects` profile of a reporting service puts `joinIDs` at the top. It turns `[]int{3, 14, 159}` into `\"3,14,159\"`.",
        "Rewrite it so it produces the same output with **at most 2 allocations per call** for a 100-element input. The test checks results (including the empty slice) and the budget with `testing.AllocsPerRun`.",
      ),
      starter: `package main

import "fmt"

func joinIDs(ids []int) string {
	s := ""
	for i, id := range ids {
		if i > 0 {
			s += ","
		}
		s += fmt.Sprint(id)
	}
	return s
}

func main() {
	fmt.Println(joinIDs([]int{3, 14, 159}))
}`,
      solution: `package main

import (
	"fmt"
	"strconv"
)

func joinIDs(ids []int) string {
	buf := make([]byte, 0, len(ids)*8)
	for i, id := range ids {
		if i > 0 {
			buf = append(buf, ',')
		}
		buf = strconv.AppendInt(buf, int64(id), 10)
	}
	return string(buf)
}

func main() {
	fmt.Println(joinIDs([]int{3, 14, 159}))
}`,
      hints: [
        "Every `s += ...` creates a new string, and `fmt.Sprint` allocates too. Build into one buffer instead.",
        "`strconv.AppendInt(buf, int64(id), 10)` appends the digits to a `[]byte` without allocating if there is capacity.",
        "Preallocate the buffer with a capacity estimate (`len(ids)*8` is plenty for 5-digit IDs), then convert once with `string(buf)`. A `strings.Builder` with `Grow` works too.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"strconv"
	"strings"
	"testing"
)

func TestJoinIDs(t *testing.T) {
	if got := joinIDs(nil); got != "" {
		t.Errorf("joinIDs(nil) = %q, want \\"\\"", got)
	}
	if got := joinIDs([]int{3, 14, 159}); got != "3,14,159" {
		t.Errorf("got %q, want %q", got, "3,14,159")
	}
	if got := joinIDs([]int{-5, 0}); got != "-5,0" {
		t.Errorf("got %q, want %q", got, "-5,0")
	}
}

func TestJoinIDsAllocs(t *testing.T) {
	ids := make([]int, 100)
	parts := make([]string, 100)
	for i := range ids {
		ids[i] = i * 997
		parts[i] = strconv.Itoa(ids[i])
	}
	if got, want := joinIDs(ids), strings.Join(parts, ","); got != want {
		t.Fatalf("wrong result for 100 ids")
	}
	if n := testing.AllocsPerRun(50, func() { joinIDs(ids) }); n > 2 {
		t.Fatalf("joinIDs allocates %.0f times per call, budget is 2", n)
	}
}`,
      },
      expectedOutputDescription: '`TestJoinIDs` and `TestJoinIDsAllocs` pass.',
    },
  ],
  summary: [
    'In-use memory (live after GC) finds leaks; allocated memory and object counts find churn.',
    'The heap profile samples ~1 allocation per 512 KiB by default and reports in-use data as of the last GC.',
    'Choose the view with -sample_index: inuse_space, inuse_objects, alloc_space, alloc_objects.',
    '-benchmem and testing.AllocsPerRun are the fastest allocation checks; AllocsPerRun makes a good test budget.',
    'MemStats stops the world; runtime/metrics is the cheap monitoring interface.',
  ],
  furtherReading: [
    { title: 'Go Diagnostics: Profiling', url: 'https://go.dev/doc/diagnostics#profiling', kind: 'official' },
    { title: 'Package runtime/pprof (heap and allocs profiles)', url: 'https://pkg.go.dev/runtime/pprof', kind: 'package' },
    { title: 'Package runtime/metrics', url: 'https://pkg.go.dev/runtime/metrics', kind: 'package' },
    { title: 'A Guide to the Go Garbage Collector', url: 'https://go.dev/doc/gc-guide', kind: 'official' },
  ],
  thinking: {
    model: 'There are two questions about memory: what is alive right now (in-use) and what was ever allocated (alloc). Leaks and high memory are in-use questions; GC pressure and slow allocation-heavy code are alloc questions. Pick the view that matches the question.',
    questions: [
      'Is the complaint high memory use (look at in-use) or high GC cost and allocation churn (look at alloc)?',
      'Is the heap profile recent, given that it reflects the state at the last completed GC?',
      'Which call sites allocate most per operation, and how many allocations per call?',
      'Is the growth real over time, or one snapshot of a busy moment?',
    ],
    approach: [
      'Decide the question, then pick -sample_index: inuse_space for retention, alloc_space or alloc_objects for churn.',
      'For benchmarks use -benchmem and -memprofile; for services fetch heap profiles from the live endpoint at intervals.',
      'Follow the top allocation sites with list, then reduce or reuse the allocations.',
      'Lock in the fix with an AllocsPerRun budget test.',
    ],
    rulesOfThumb: [
      'For a leak, compare two in-use snapshots; alloc views include garbage that was long since freed.',
      'The heap profile is sampled (one sample per about 512 KiB allocated by default), so small totals are estimates.',
      'Set MemProfileRate once, at the start of the program, if at all.',
      'Read runtime/metrics or MemStats on a timer, not per request; ReadMemStats briefly stops the world.',
    ],
    misconceptions: [
      { myth: 'The heap profile shows the process\'s total memory use.', reality: 'It shows sampled Go heap allocations; RSS also includes stacks, runtime overhead, cgo memory and freed memory not yet returned to the OS.' },
    ],
    models: ['measure-before-optimizing', 'where-is-the-state'],
  },
}
