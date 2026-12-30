import type { Lesson } from '../../../types/content.ts'
import { md } from './md-l6a.ts'

const exampleCode = `package main

import (
	"bytes"
	"fmt"
	"strconv"
	"strings"
	"sync"
	"testing"
)

var (
	sinkInts []int
	sinkMap  map[int]int
	sinkStr  string
)

func squaresNaive(n int) []int {
	var out []int
	for i := range n {
		out = append(out, i*i)
	}
	return out
}

func squaresPrealloc(n int) []int {
	out := make([]int, 0, n)
	for i := range n {
		out = append(out, i*i)
	}
	return out
}

func joinConcat(ids []int) string {
	s := ""
	for _, id := range ids {
		s += strconv.Itoa(id) + ","
	}
	return s
}

func joinBuilder(ids []int) string {
	var b strings.Builder
	b.Grow(len(ids) * 8)
	for _, id := range ids {
		b.WriteString(strconv.Itoa(id))
		b.WriteByte(',')
	}
	return b.String()
}

var bufPool = sync.Pool{New: func() any { return new(bytes.Buffer) }}

func render(ids []int) int {
	buf := bufPool.Get().(*bytes.Buffer)
	buf.Reset()
	for _, id := range ids {
		buf.Write(strconv.AppendInt(buf.AvailableBuffer(), int64(id), 10))
		buf.WriteByte(',')
	}
	n := buf.Len()
	bufPool.Put(buf)
	return n
}

func main() {
	ids := make([]int, 100)
	for i := range ids {
		ids[i] = i
	}
	measure := func(name string, f func()) {
		fmt.Printf("%-16s %4.0f allocs/op\\n", name, testing.AllocsPerRun(200, f))
	}
	measure("append naive", func() { sinkInts = squaresNaive(1000) })
	measure("append prealloc", func() { sinkInts = squaresPrealloc(1000) })
	measure("map naive", func() {
		m := map[int]int{}
		for i := range 1000 {
			m[i] = i
		}
		sinkMap = m
	})
	measure("map size hint", func() {
		m := make(map[int]int, 1000)
		for i := range 1000 {
			m[i] = i
		}
		sinkMap = m
	})
	measure("string +=", func() { sinkStr = joinConcat(ids) })
	measure("strings.Builder", func() { sinkStr = joinBuilder(ids) })
	measure("pooled buffer", func() { render(ids) })
	fmt.Println(joinConcat(ids[:5]) == joinBuilder(ids[:5]), render(ids[:5]))
}`

export const lesson: Lesson = {
  id: 'l6-allocation-reducing',
  moduleId: 'l6-m06-allocation',
  title: 'Allocating less',
  minutes: 16,
  objectives: [
    'Preallocate slices and maps when the size is known or estimable',
    'Build strings and byte output with strings.Builder, bytes.Buffer and append-style APIs',
    'Reuse buffers with sync.Pool correctly, and know its caveats',
    'Prove an improvement with allocation counts in a test',
  ],
  skills: ['performance'],
  intro: md(
    "Every heap allocation costs allocator time now and GC work later. In hot paths, the cheapest allocation is the one you don't make. Most savings come from a few well-known techniques: **size slices and maps up front**, **build strings in one buffer** instead of concatenating, **append into caller-provided buffers**, and **reuse** temporary objects.",
    "The rule that keeps this from turning into premature optimization: **measure first, measure after**. Use a profile to find which code allocates the most, apply the technique, and pin the result down with `testing.AllocsPerRun` or `-benchmem` so it doesn't quietly regress.",
  ),
  analogy: md(
    "Packing for a move. Buying a new box every time the current one is full (naive `append`) means a trip to the shop, plus unpacking everything into the bigger box. Counting your things first and buying one box of the right size (`make(..., 0, n)`) is one trip. Reusing the same boxes for every move (`sync.Pool`) saves even that, as long as you empty them before reuse.",
  ),
  internals: md(
    "### Slices: preallocate",
    "`append` beyond capacity allocates a larger array and copies. Starting from nil, 1000 `int`s take 9 allocations with Go 1.27.5 (the growth policy doubles small slices, then grows more slowly). `make([]T, 0, n)` makes it exactly one. If you only know an upper bound, preallocating to it is usually still a win; if you know nothing, don't guess wildly.",
    "### Maps: size hint",
    "`make(map[K]V, n)` sizes the table for about `n` entries. Measured with Go 1.27.5's Swiss-table maps for 1000 `int` keys: 22 allocations without a hint, 6 with. (The exact counts depend on the map implementation and change between releases; the direction doesn't.)",
    "### Strings and bytes",
    "- `s += x` creates a new string each time: O(n) allocations and O(n²) copying in a loop.\n- `strings.Builder` appends into one growing `[]byte` and `String()` returns it without copying. Call `Grow` when you can estimate the size: 1 allocation total.\n- `bytes.Buffer` is the read/write variant; `AvailableBuffer()` (Go 1.21) plus `strconv.Append*` writes digits straight into its spare capacity.\n- `fmt.Sprintf` is convenient but boxes each argument in an interface and allocates the result; avoid it in tight loops.\n- Append-style APIs (`strconv.AppendInt`, `fmt.Appendf`, `binary.Append`, `time.Time.AppendFormat`) let the caller own the buffer.",
    "### sync.Pool",
    "A `sync.Pool` caches temporary objects for reuse across goroutines. `Get` returns a cached object or calls `New`; `Put` returns it.",
    "- Pooled objects may be dropped at any GC (since Go 1.13 a victim cache keeps them for one extra cycle), so a pool is a cache, never storage.\n- Always reset objects (`buf.Reset()`) before use; never `Put` something still referenced elsewhere.\n- Store pointers (`*bytes.Buffer`), not values: putting a non-pointer value into the pool's `any` allocates.\n- Don't pool very large buffers indiscriminately: one huge request can leave giant buffers pinned in the pool. Drop buffers above a size cap instead of `Put`ting them.\n- The pool has per-P storage, so `Get`/`Put` are cheap and mostly lock-free.",
    "### Measuring",
    "`testing.AllocsPerRun(runs, f)` returns the *integer* average number of allocations per call (it divides total mallocs by runs). In benchmarks, `b.ReportAllocs()` or `go test -bench . -benchmem` adds `B/op` and `allocs/op` columns. Allocation counts are deterministic for a given compiler and input, which is what makes them good test assertions; time is not.",
  ),
  deepDive: md(
    "### When reducing allocations is the wrong goal",
    "Fewer allocations aren't automatically faster: a pool can cost more than the allocation it saves for tiny objects, and preallocating a huge capacity \"just in case\" raises memory usage. Optimize what profiles show is hot, and compare with a benchmark (`benchstat` in the optimization module).",
    "### Reusing slices across iterations",
    "In a loop that builds a temporary slice per iteration, `buf = buf[:0]` reuses the backing array. Combine with `clear(buf)` (Go 1.21) when elements hold pointers that should be released, as in the retention lesson.",
    "### Arenas?",
    "An experimental `arena` package existed behind `GOEXPERIMENT=arenas`; it is on hold and not something to build on. The techniques in this lesson are the supported way to cut allocation.",
  ),
  example: {
    runnable: true,
    code: exampleCode,
    expectedOutput: `append naive        9 allocs/op
append prealloc     1 allocs/op
map naive          22 allocs/op
map size hint       6 allocs/op
string +=         100 allocs/op
strings.Builder     1 allocs/op
pooled buffer       0 allocs/op
true 10`,
  },
  walkthrough: [
    { lines: [18, 32], text: "Same output, different allocation profile: naive `append` reallocates as it grows (9 allocations for 1000 ints); `make([]int, 0, n)` allocates once." },
    { lines: [34, 50], text: "`+=` builds a new string per element: 100 allocations for 100 ids (`strconv.Itoa` doesn't allocate for numbers below 100). The `Builder` with `Grow` writes into one buffer: 1 allocation, for the result." },
    { lines: [52, 64], text: "`render` borrows a `*bytes.Buffer` from the pool, resets it, appends digits directly into the buffer's spare capacity with `AvailableBuffer` + `AppendInt`, and returns it. After warm-up the buffer has enough capacity, so the steady state is 0 allocations." },
    { lines: [71, 73], text: "`testing.AllocsPerRun` runs each function 200 times after a warm-up call and reports the average as a whole number." },
    { lines: [76, 89], text: "Map growth costs allocations too: the size hint removes most of them. These exact counts are specific to Go 1.27.5's map implementation." },
  ],
  mistakes: [
    {
      title: 'Putting values instead of pointers into a sync.Pool',
      wrong: `var pool = sync.Pool{New: func() any { return make([]byte, 0, 4096) }}

b := pool.Get().([]byte)
...
pool.Put(b[:0]) // converting a slice to any allocates`,
      right: `var pool = sync.Pool{New: func() any { return new(bytes.Buffer) }}

b := pool.Get().(*bytes.Buffer)
b.Reset()
...
pool.Put(b)`,
      explanation: "A slice header is three words; storing it in an `any` heap-allocates a copy on every `Put` (`staticcheck` reports this as SA6002). Pool pointers.",
    },
    {
      title: 'Forgetting to reset pooled objects',
      wrong: `buf := pool.Get().(*bytes.Buffer)
buf.WriteString(msg) // still contains the previous user's data`,
      right: `buf := pool.Get().(*bytes.Buffer)
buf.Reset()
buf.WriteString(msg)`,
      explanation: "Objects come back in whatever state the last user left them, which is a correctness bug and, for request data, a security bug.",
    },
    {
      title: 'Preallocating with the wrong length',
      wrong: `out := make([]int, n) // length n, all zeros
for _, x := range in {
	out = append(out, x*2) // appends after the n zeros
}`,
      right: `out := make([]int, 0, n) // length 0, capacity n
for _, x := range in {
	out = append(out, x*2)
}`,
      explanation: "`make([]T, n)` sets the length; `append` then adds after the zero values, doubling the length and still reallocating. Use length 0 and capacity n with `append`, or length n with indexed assignment.",
    },
  ],
  bestPractices: [
    "Find allocation hot spots with a memory profile or `-benchmem` before changing code.",
    "Preallocate slices (`make([]T, 0, n)`) and maps (`make(map[K]V, n)`) when you know the size.",
    "Use `strings.Builder` with `Grow`, and append-style APIs, instead of `+=` or `Sprintf` in loops.",
    "Use `sync.Pool` for frequently allocated, short-lived, resettable objects; store pointers and cap the size you put back.",
    "Lock in wins with `testing.AllocsPerRun` assertions in tests.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'Which statement about `sync.Pool` is true?',
      options: [
        'Objects in a pool are kept until the program exits',
        'Objects may be removed from the pool at any garbage collection, so it must only be used as a cache',
        'Pool.Get always returns the most recently Put object',
        'A pool is only safe to use from a single goroutine',
      ],
      answer: 1,
      explanation: "The runtime clears pools during GC (keeping a victim cache for one extra cycle since Go 1.13). Pools are safe for concurrent use and make no promises about which object you get.",
    },
    {
      kind: 'predict',
      prompt: 'How many allocations per call? (Deterministic for this Go version.)',
      code: `package main

import (
	"fmt"
	"strings"
	"testing"
)

var sink string

func repeatGrow(s string, n int) string {
	var b strings.Builder
	b.Grow(len(s) * n)
	for range n {
		b.WriteString(s)
	}
	return b.String()
}

func main() {
	fmt.Println(testing.AllocsPerRun(100, func() { sink = repeatGrow("ab", 50) }))
}`,
      answer: '1',
      explanation: "`Grow` allocates the full 100 bytes once; every `WriteString` fits, and `String()` returns the buffer's bytes without copying. One allocation per call.",
    },
    {
      kind: 'findbug',
      prompt: 'This function is meant to allocate once, but it allocates repeatedly and returns too many elements. Click the buggy line.',
      code: `package main

import "fmt"

func doubled(in []int) []int {
	out := make([]int, len(in))
	for _, x := range in {
		out = append(out, x*2)
	}
	return out
}

func main() {
	fmt.Println(doubled([]int{1, 2, 3}))
}`,
      bugLines: [6],
      explanation: "`make([]int, len(in))` creates `len(in)` zeros, then `append` adds after them: it prints `[0 0 0 2 4 6]` and reallocates. Use `make([]int, 0, len(in))`.",
    },
  ],
  exercises: [
    {
      id: 'l6-allocation-reducing-ex1',
      title: 'Encode with at most one allocation',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "`Encode(keys, vals)` returns `\"k1=v1;k2=v2;\"`. The current version uses `+=` and `strconv.Itoa`, allocating several times per pair.",
        "Rewrite it so that a call performs **at most one allocation** (the result string) for 50 pairs, while producing exactly the same output for any `int` values, including negative numbers and the extremes of `int64`. The test checks both.",
      ),
      starter: `package main

import (
	"fmt"
	"strconv"
)

// Encode returns "k1=v1;k2=v2;..." for parallel slices keys and vals.
func Encode(keys []string, vals []int) string {
	s := ""
	for i, k := range keys {
		s += k + "=" + strconv.Itoa(vals[i]) + ";"
	}
	return s
}

func main() {
	fmt.Println(Encode([]string{"a", "bb"}, []int{1, -20}))
}`,
      solution: `package main

import (
	"fmt"
	"strconv"
	"strings"
)

// Encode returns "k1=v1;k2=v2;..." for parallel slices keys and vals.
func Encode(keys []string, vals []int) string {
	n := 0
	for _, k := range keys {
		n += len(k) + 22 // '=', up to 20 digits incl. sign, ';'
	}
	var b strings.Builder
	b.Grow(n)
	var scratch [24]byte
	for i, k := range keys {
		b.WriteString(k)
		b.WriteByte('=')
		b.Write(strconv.AppendInt(scratch[:0], int64(vals[i]), 10))
		b.WriteByte(';')
	}
	return b.String()
}

func main() {
	fmt.Println(Encode([]string{"a", "bb"}, []int{1, -20}))
}`,
      hints: [
        "Use a `strings.Builder` and call `Grow` once with an upper bound: each pair needs `len(k)` plus at most 22 bytes.",
        "`strconv.Itoa` allocates for most numbers. `strconv.AppendInt(scratch[:0], v, 10)` with a local `var scratch [24]byte` writes the digits without allocating.",
        "`b.String()` returns the builder's bytes without another copy, so the `Grow` is the only allocation.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"fmt"
	"testing"
)

var sinkEncode string

func TestEncode(t *testing.T) {
	cases := []struct {
		keys []string
		vals []int
		want string
	}{
		{nil, nil, ""},
		{[]string{"a"}, []int{1}, "a=1;"},
		{[]string{"a", "bb"}, []int{1, -20}, "a=1;bb=-20;"},
		{[]string{"max"}, []int{9223372036854775807}, "max=9223372036854775807;"},
		{[]string{"min"}, []int{-9223372036854775808}, "min=-9223372036854775808;"},
	}
	for _, c := range cases {
		if got := Encode(c.keys, c.vals); got != c.want {
			t.Errorf("Encode(%v, %v) = %q, want %q", c.keys, c.vals, got, c.want)
		}
	}
}

func TestEncodeAllocs(t *testing.T) {
	keys := make([]string, 50)
	vals := make([]int, 50)
	for i := range keys {
		keys[i] = fmt.Sprintf("key%d", i)
		vals[i] = i * 1000003
	}
	n := testing.AllocsPerRun(100, func() { sinkEncode = Encode(keys, vals) })
	if n > 1 {
		t.Fatalf("Encode allocates %v times per call, want at most 1", n)
	}
}`,
      },
      expectedOutputDescription: 'Both tests pass.',
    },
  ],
  summary: [
    'Measure first: profiles and -benchmem show which allocations matter.',
    'Preallocate slices with make([]T, 0, n) and maps with make(map[K]V, n).',
    'Build text with strings.Builder (plus Grow) or append-style APIs, not += or Sprintf in loops.',
    'sync.Pool reuses temporary objects; it may drop them at any GC, needs Reset, and should hold pointers.',
    'Assert allocation counts with testing.AllocsPerRun so improvements don\'t regress.',
  ],
  furtherReading: [
    { title: 'Package sync: Pool', url: 'https://pkg.go.dev/sync#Pool', kind: 'package' },
    { title: 'strings.Builder', url: 'https://pkg.go.dev/strings#Builder', kind: 'package' },
    { title: 'A Guide to the Go Garbage Collector: Eliminating heap allocations', url: 'https://go.dev/doc/gc-guide#Eliminating_heap_allocations', kind: 'official' },
    { title: 'testing: Benchmarks (ReportAllocs, -benchmem)', url: 'https://pkg.go.dev/testing#hdr-Benchmarks', kind: 'package' },
  ],
  glossary: ['allocation', 'sync-pool', 'strings-builder', 'benchmark', 'sync-pool-victim-cache', 'heap-allocation'],
  thinking: {
    model: 'Every allocation you avoid is work removed twice: from the allocator now and from the garbage collector later. The big wins come from sizing things once, writing into buffers the caller owns, and reusing memory that a hot path keeps asking for.',
    questions: [
      'How many allocations does one call make, and which line makes each?',
      'Is the final size known or estimable, so the slice or map can be sized once?',
      'Is a string or byte slice being built piece by piece with + or Sprintf?',
      'Is the same temporary buffer allocated on every request, so it could be reused?',
      'How will I prove the improvement and stop it regressing?',
    ],
    approach: [
      'Write a benchmark with b.ReportAllocs and an AllocsPerRun test that states the budget.',
      'Preallocate with make(T, 0, n) where n is known, and build output with strings.Builder, bytes.Buffer or append-style functions.',
      'For buffers reused across goroutines, use a sync.Pool of pointers, reset objects on Get or Put, and drop oversized ones.',
      'Re-run the benchmark, compare with benchstat, and keep the allocation test as a guard.',
    ],
    rulesOfThumb: [
      'make([]T, n) followed by append doubles the length you wanted; use make([]T, 0, n) when appending.',
      'Put pointers into a sync.Pool; putting a slice or struct value boxes it and allocates.',
      'A pool is a cache the GC may empty at any cycle, not a guaranteed free list.',
      'Do not pool small, cheap objects; the pool\'s own overhead can exceed the saving.',
    ],
    misconceptions: [
      { myth: 'sync.Pool always makes code faster.', reality: 'It helps only for objects that are expensive to allocate and frequently reused; for small objects or rare use it adds cost and risk of stale data.' },
    ],
    models: ['measure-before-optimizing', 'change-one-thing'],
  },
}
