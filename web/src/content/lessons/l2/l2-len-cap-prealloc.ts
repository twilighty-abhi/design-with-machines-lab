import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md.ts'

export const lesson: Lesson = {
  id: 'l2-len-cap-prealloc',
  moduleId: 'l2-m04-len-cap',
  title: 'Preallocating and memory retention',
  minutes: 10,
  glossary: ['len-and-cap', 'make', 'append', 'backing-array', 'garbage-collector', 'allocation'],
  objectives: [
    'Preallocate with `make([]T, 0, n)` or `slices.Grow` when the final size is known',
    'Measure allocations with `testing.AllocsPerRun`',
    'Explain how a small sub-slice keeps a huge backing array alive, and fix it by copying',
    'Avoid sizing allocations from untrusted input',
  ],
  skills: ['data-structures', 'performance'],
  intro: md(
    "`append` grows a slice by allocating a bigger array and copying the old elements over. That is cheap per element on average, but building a 1000-element slice from nil still costs several allocations and copies. If you know (or can estimate) the final size, `make([]T, 0, n)` reserves the room up front: one allocation, no copying.",
    "The flip side of capacity is **retention**. A slice keeps its whole backing array reachable, not just the elements it shows. Keep a 3-byte sub-slice of a 1 MiB buffer and the garbage collector must keep all 1 MiB. The fix is to copy the bytes you need into a small, independent slice.",
  ),
  analogy: md(
    "Preallocating is booking a table for eight when you know eight people are coming, instead of moving to a bigger table every time someone arrives. Retention is the opposite problem: you keep the reservation for the whole banquet hall because one friend is still sitting in a corner. Move the friend to a small table (copy) and the hall can be released.",
  ),
  visual: {
    spec: { kind: 'gc', props: { preset: 'slice-leak' } },
    caption: md(
      "`keep = data[:3]` stores a header that points into the 1 MiB array. Press **load() returns**: the stack reference goes away, but the global `keep` still reaches the array, so a GC cycle cannot free it. Apply the `copy()` fix and run the collector again: only 3 bytes stay live. This preset is exact about reachability; the collector itself is a model.",
    ),
  },
  moreVisuals: [
    {
      spec: {
        kind: 'slice',
        props: {
          initial: [],
          cap: 4,
          script: ['s = append(s, 1)', 's = append(s, 2)', 's = append(s, 3, 4)', 'cap(s)', 's = append(s, 5)', 'cap(s)'],
        },
      },
      caption: md(
        "`s` starts with length 0 and capacity 4, the same as `make([]int, 0, 4)`. The first four appends fill the reserved room in place, with no allocation. The fifth exceeds the capacity: `append` allocates a new array, copies four elements, and the old array becomes garbage. Preallocating the right capacity means that last step never happens.",
      ),
    },
  ],
  internals: md(
    "### Spec guarantees",
    "- `make([]T, length, capacity)` allocates an underlying array of `capacity` elements and returns a slice of the first `length`. Elements are zeroed.\n- A slice refers to its underlying array; as long as any slice (or pointer) into the array is reachable, the **whole** array is reachable.\n- `copy(dst, src)` copies `min(len(dst), len(src))` elements and returns the count.",
    "### Library guarantees",
    "- `slices.Grow(s, n)` increases capacity, if necessary, so that `n` more elements can be appended without another allocation. It does not change `len`.\n- `slices.Clone(s)` returns a new slice with the same elements; its capacity may be larger than its length.",
    "### gc implementation detail",
    "- How much `append` grows is chosen by `runtime.growslice` (roughly doubling for small slices, about 1.25× for large ones) and rounded up to a **size class**, so capacities like 3 often become 4 or 8. Never rely on exact numbers.\n- The garbage collector traces from roots (globals, goroutine stacks) and frees only unreachable objects. It cannot free \"part\" of an array.\n- Whether a `make` lands on the stack or the heap is decided by escape analysis; a slice returned from a function or stored in a global goes to the heap.",
  ),
  deepDive: md(
    "### Recorded allocation counts",
    "The example measures with `testing.AllocsPerRun`, which works in any program, not only tests. On Go 1.27.5, building 1000 ints from a nil slice took 9 allocations; with `make([]int, 0, 1000)` it took 1. Different element types and future runtimes may give different counts, which is why the habit is *measure*, not memorize.",
    "### Untrusted sizes",
    "A size hint that comes from outside (a length prefix in a network message, a `count` query parameter) can be a denial-of-service vector: `make([]T, 0, hugeNumber)` allocates immediately. Clamp hints to a sane maximum and let `append` grow beyond it if the data really is that large.",
    fence(`n := min(header.Count, 4096) // trust, but cap
items := make([]Item, 0, n)`),
    "### Clearing for reuse",
    "`s = s[:0]` keeps the array for reuse (good for hot loops), but the old elements are still referenced by the array. For slices of pointers, call `clear(s)` (Go 1.21) first so the GC can collect what they pointed to.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"slices"
	"testing"
)

var sink []int

func noHint(n int) []int {
	var s []int
	for i := range n {
		s = append(s, i)
	}
	return s
}

func withHint(n int) []int {
	s := make([]int, 0, n)
	for i := range n {
		s = append(s, i)
	}
	return s
}

func main() {
	a := testing.AllocsPerRun(100, func() { sink = noHint(1000) })
	b := testing.AllocsPerRun(100, func() { sink = withHint(1000) })
	fmt.Println("allocs without hint:", a)
	fmt.Println("allocs with hint:   ", b)

	s := slices.Grow([]int{1, 2}, 10)
	fmt.Println(len(s), cap(s) >= 12)

	big := make([]byte, 1<<20)
	head := big[:3]
	small := slices.Clone(head)
	fmt.Println(len(head), cap(head))
	fmt.Println(len(small), cap(small) < 64)
}`,
    expectedOutput: `allocs without hint: 9
allocs with hint:    1
2 true
3 1048576
3 true`,
  },
  walkthrough: [
    { lines: [11, 17], text: "`noHint` starts from a nil slice. Each time capacity runs out, `append` allocates a larger array and copies everything so far." },
    { lines: [19, 25], text: "`withHint` reserves room for all `n` elements once. Every `append` then writes in place." },
    { lines: [28, 31], text: "`testing.AllocsPerRun` runs the function repeatedly and reports the average number of heap allocations. Storing the result in the package-level `sink` forces it onto the heap, so the count is honest. Recorded on Go 1.27.5: 9 vs 1." },
    { lines: [33, 34], text: "`slices.Grow` guarantees room for at least 10 more elements (cap >= 12) without changing the length." },
    { lines: [36, 38], text: "`head` has length 3 but capacity 1 MiB: it pins the whole array. `small` is a clone with its own tiny array." },
    { lines: [39, 40], text: "Once nothing else references `big`, keeping `small` instead of `head` lets the GC reclaim 1 MiB." },
  ],
  mistakes: [
    {
      title: 'Passing the hint as the length',
      wrong: `out := make([]string, len(users))
for _, u := range users {
	out = append(out, u.Name) // len(users) empty strings first
}`,
      right: `out := make([]string, 0, len(users))
for _, u := range users {
	out = append(out, u.Name)
}`,
      explanation: "The second argument of `make` is the **length**. With `append`, you want length 0 and the hint as the third argument. Otherwise the result starts with `n` zero values and ends up twice as long.",
    },
    {
      title: 'Keeping a small piece of a large buffer',
      wrong: `func firstLine(data []byte) []byte {
	i := bytes.IndexByte(data, '\\n')
	return data[:i] // pins all of data
}`,
      right: `func firstLine(data []byte) []byte {
	i := bytes.IndexByte(data, '\\n')
	return bytes.Clone(data[:i]) // or slices.Clone
}`,
      explanation: "Nothing fails; memory just never comes back. If you read a 100 MB file and keep a header line in a long-lived cache, the whole 100 MB stays alive. Copy what you retain.",
    },
    {
      title: 'Trusting an external size hint',
      wrong: `n := msg.Count // from the network
items := make([]Item, 0, n)`,
      right: `n := min(msg.Count, 1024)
items := make([]Item, 0, n)`,
      explanation: "A hostile or corrupt `Count` of a few billion makes your server try to allocate gigabytes before reading a single item. Clamp the hint; `append` still handles genuinely large inputs.",
    },
  ],
  bestPractices: [
    "Preallocate when the size is known or cheaply bounded: `make([]T, 0, n)` plus `append`.",
    "Use `slices.Grow` to reserve room on an existing slice before a known batch of appends.",
    "Copy (`slices.Clone`, `bytes.Clone`, `strings.Clone`) the small parts you keep from large buffers.",
    "Measure with `testing.AllocsPerRun` or benchmarks before micro-optimizing; don't guess.",
    "Clamp size hints that come from untrusted input.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'What does this print?',
      code: `package main

import "fmt"

func main() {
	a := make([]int, 3)
	a = append(a, 1)
	b := make([]int, 0, 3)
	b = append(b, 1)
	fmt.Println(a, len(a), b, len(b), cap(b))
}`,
      answer: '[0 0 0 1] 4 [1] 1 3',
      explanation: "`make([]int, 3)` already holds three zeros, so `append` adds a fourth element. `make([]int, 0, 3)` is empty with room for three; the append fills the first slot without allocating.",
    },
    {
      kind: 'mcq',
      prompt: 'A cache stores `line := buf[:40]` for each 64 KiB buffer it reads. What happens to memory?',
      options: [
        'Each entry uses 40 bytes; the rest of buf is freed',
        'Each entry keeps the whole 64 KiB buffer reachable',
        'Go copies the 40 bytes automatically when buf goes out of scope',
        'The program panics when buf is reused',
      ],
      answer: 1,
      explanation: "The sub-slice points into buf's array, so the GC must keep the entire array. Store `slices.Clone(buf[:40])` instead.",
    },
    {
      kind: 'mcq',
      prompt: 'Which statement about `slices.Grow(s, n)` is true?',
      options: [
        'It appends n zero values to s',
        'It returns s with len(s)+n elements',
        'It ensures at least n more elements can be appended without reallocating; len is unchanged',
        'It sets cap(s) to exactly n',
      ],
      answer: 2,
      explanation: "`Grow` only affects capacity. Use the returned slice, since it may point to a new array.",
    },
  ],
  exercises: [
    {
      id: 'l2-len-cap-prealloc-ex1',
      title: 'One allocation',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "`Squares(n)` returns `[0 1 4 9 ...]` with `n` elements. The starter is correct but allocates many times. Make it allocate **at most once**. The test measures with `testing.AllocsPerRun` for `n = 1000`.",
      ),
      starter: `package main

import "fmt"

// Squares returns the squares of 0..n-1.
func Squares(n int) []int {
	var out []int
	for i := range n {
		out = append(out, i*i)
	}
	return out
}

func main() {
	fmt.Println(Squares(5))
}`,
      solution: `package main

import "fmt"

// Squares returns the squares of 0..n-1.
func Squares(n int) []int {
	out := make([]int, 0, n)
	for i := range n {
		out = append(out, i*i)
	}
	return out
}

func main() {
	fmt.Println(Squares(5))
}`,
      hints: [
        "The final length is known before the loop starts: it is `n`.",
        "Reserve the capacity with `make([]int, 0, n)` and keep the `append`.",
        "Alternatively `make([]int, n)` and assign `out[i] = i*i`.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"slices"
	"testing"
)

var sink []int

func TestSquares(t *testing.T) {
	if got := Squares(5); !slices.Equal(got, []int{0, 1, 4, 9, 16}) {
		t.Fatalf("Squares(5) = %v", got)
	}
	if got := Squares(0); len(got) != 0 {
		t.Fatalf("Squares(0) = %v, want empty", got)
	}
	allocs := testing.AllocsPerRun(50, func() { sink = Squares(1000) })
	if allocs > 1 {
		t.Fatalf("Squares(1000) made %v allocations, want at most 1", allocs)
	}
}`,
      },
      expectedOutputDescription: '`TestSquares` passes (correct values, at most 1 allocation).',
    },
    {
      id: 'l2-len-cap-prealloc-ex2',
      title: 'Don\'t pin the buffer',
      kind: 'debug',
      difficulty: 'easy',
      prompt: md(
        "`FirstWord(buf []byte) []byte` returns the bytes before the first space (or all of `buf` if there is none). The result is stored for a long time while `buf` is reused for the next read, so the result must **not share** `buf`'s array. The test overwrites `buf` and checks your result is unaffected.",
      ),
      starter: `package main

import (
	"bytes"
	"fmt"
)

// FirstWord returns the bytes before the first space, as an independent copy.
func FirstWord(buf []byte) []byte {
	if i := bytes.IndexByte(buf, ' '); i >= 0 {
		return buf[:i]
	}
	return buf
}

func main() {
	fmt.Printf("%s\\n", FirstWord([]byte("hello world")))
}`,
      solution: `package main

import (
	"bytes"
	"fmt"
)

// FirstWord returns the bytes before the first space, as an independent copy.
func FirstWord(buf []byte) []byte {
	if i := bytes.IndexByte(buf, ' '); i >= 0 {
		buf = buf[:i]
	}
	return bytes.Clone(buf)
}

func main() {
	fmt.Printf("%s\\n", FirstWord([]byte("hello world")))
}`,
      hints: [
        "`buf[:i]` shares `buf`'s backing array and keeps it alive.",
        "Copy the bytes you return: `bytes.Clone` or `slices.Clone`.",
        "Make sure the no-space case returns a copy too.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import "testing"

func TestFirstWord(t *testing.T) {
	buf := []byte("hello world")
	w := FirstWord(buf)
	copy(buf, "XXXXXXXXXXX")
	if string(w) != "hello" {
		t.Fatalf("result changed when buf was reused: %q", w)
	}
	buf2 := []byte("single")
	w2 := FirstWord(buf2)
	buf2[0] = 'Z'
	if string(w2) != "single" {
		t.Fatalf("no-space case should also copy, got %q", w2)
	}
}`,
      },
      expectedOutputDescription: '`TestFirstWord` passes.',
    },
  ],
  summary: [
    '`make([]T, 0, n)` reserves capacity so appends do not reallocate; the second argument is the length.',
    '`slices.Grow` reserves room on an existing slice; `testing.AllocsPerRun` measures the effect.',
    'A sub-slice keeps its entire backing array alive; copy what you retain.',
    'Exact growth sizes are a runtime detail; size hints from untrusted input must be clamped.',
  ],
  furtherReading: [
    { title: 'Go Slices: usage and internals (A possible "gotcha")', url: 'https://go.dev/blog/slices-intro', kind: 'blog' },
    { title: 'A Guide to the Go Garbage Collector', url: 'https://go.dev/doc/gc-guide', kind: 'official' },
    { title: 'testing.AllocsPerRun', url: 'https://pkg.go.dev/testing#AllocsPerRun', kind: 'package' },
    { title: 'slices.Grow', url: 'https://pkg.go.dev/slices#Grow', kind: 'package' },
  ],
  thinking: {
    model:
      "Capacity is a promise about the future, and a backing array's lifetime is set by its longest-lived viewer. Preallocating spends memory now to skip copies later; retaining a tiny sub-slice quietly keeps the whole array paid for until that last view dies.",
    questions: [
      'Do I know, or can I cheaply bound, how many elements this will end up holding?',
      'Is this code hot enough that allocations show up in a profile or benchmark?',
      'Where did the size hint come from, and could a client make it huge?',
      'How long will the slice I return or store live compared with the buffer it was cut from?',
      'Is the big array still reachable through any small slice I kept?',
    ],
    approach: [
      'Write the plain `append` version first and measure it with `testing.AllocsPerRun` or a benchmark.',
      'If the final length is known, use `make([]T, 0, n)`; if you are adding to an existing slice, use `slices.Grow`.',
      'Clamp any size that comes from input to a sane maximum before passing it to `make`.',
      'For every sub-slice that outlives its source buffer, ask whether it should be a copy (`slices.Clone`, `bytes.Clone`, `string(b)`).',
      'Re-measure allocations and, for retention, watch heap size in a profile rather than guessing.',
    ],
    rulesOfThumb: [
      'Preallocate when the size is known exactly (converting one slice into another); skip it when the estimate is a wild guess.',
      'A sub-slice that escapes a function or goes into a cache or map is a retention risk; copy it.',
      'Never pass an untrusted length straight to `make`; cap it and let `append` grow past the cap if the data really is that big.',
      'Growth factors are a runtime detail; tests should check allocation counts or behaviour, never exact capacities.',
    ],
    misconceptions: [
      {
        myth: '`make([]T, n)` and `make([]T, 0, n)` are the same thing.',
        reality: 'The first has length n (n zero values already in it), so appending adds after them. Only the second is an empty slice with room for n.',
      },
      {
        myth: 'Slicing a big buffer down to a few bytes frees the rest.',
        reality: 'The garbage collector keeps the whole backing array alive while any slice points into it. Only copying the bytes out lets the big array go.',
      },
    ],
    models: ['measure-before-optimizing', 'where-is-the-state', 'think-like-an-attacker'],
  },
}
