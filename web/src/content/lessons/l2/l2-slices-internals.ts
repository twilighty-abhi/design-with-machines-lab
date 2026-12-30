import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md.ts'

export const lesson: Lesson = {
  id: 'l2-slices-internals',
  moduleId: 'l2-m03-slice-internals',
  title: 'Slice internals: len, cap, append and copy',
  minutes: 30,
  glossary: ['slice', 'backing-array', 'len-and-cap', 'append', 'copy-builtin', 'full-slice-expression'],
  objectives: [
    'Describe a slice as a (pointer, length, capacity) header over a backing array',
    'Predict whether append writes in place or reallocates',
    'Use the full slice expression s[low:high:max] to stop aliasing',
    'Use copy and slices.Clone to get independent data',
    'Recognize and fix the classic shared-backing-array bug',
  ],
  skills: ['data-structures', 'performance'],
  intro: md(
    "`append` is the most-used function in Go, and the one that surprises newcomers most. Sometimes appending to one slice silently changes another; sometimes it doesn't. The behavior is fully deterministic once you see what a slice really is: a tiny header pointing into an array that may be shared.",
    "Go chose this design so that slices are cheap to pass and slice, and so that `append` is amortized O(1) without hiding a heap-allocated object behind every list. The price is that *you* must know when memory is shared. This lesson gives you the mental model to always know.",
  ),
  analogy: md(
    "Think of a shared whiteboard with 4 columns. Your slice is a note saying \"start at column 1, I'm using 2 columns, I may grow up to column 4\". If you append and there is still room, you write in column 3, right where a colleague whose note covers column 3 is looking. When you run out of room, you move to a fresh, bigger whiteboard, copy your columns over and update your note. From then on, your edits no longer affect anyone else.",
  ),
  visual: {
    spec: {
      kind: 'slice',
      props: {
        initial: [1, 2, 3, 4],
        cap: 4,
        script: [
          't := s[0:2]',
          't = append(t, 99)',
          'u := s[0:2:2]',
          'u = append(u, 100)',
          'u[0] = -1',
          's = append(s, 5)',
          's[0] = 0',
        ],
      },
    },
    caption: md(
      "`t` has len 2 but cap 4, so `append(t, 99)` writes **in place**, overwriting `s[2]`. `u := s[0:2:2]` limits capacity to 2, so the next append has no room and **reallocates**: `u` moves to a new array and `u[0] = -1` no longer touches `s`. Finally `s` itself is full (len 4, cap 4), so appending 5 allocates a new array too; after that `s` and `t` are independent. Capacities after growth follow the gc runtime's growth rule, a **runtime implementation detail** that can change between Go versions.",
    ),
  },
  internals: md(
    "### Spec guarantee",
    "- A slice value describes a segment of an underlying array: where it starts, its length, and its capacity (how far it may extend).\n- `append(s, x...)`: if `cap(s)` is large enough, the result reslices `s` and **writes into the same underlying array**. Otherwise append allocates a new, sufficiently large underlying array, copies the existing elements, and the result refers to that new array.\n- The full slice expression `a[low:high:max]` sets `cap = max - low` (requires `low <= high <= max <= cap(a)`).\n- `copy(dst, src)` copies `min(len(dst), len(src))` elements, returns that count, and handles overlapping slices correctly.",
    "### gc implementation detail",
    "- The header is three machine words: `ptr`, `len`, `cap` (`runtime.slice` in the runtime source). Passing a slice copies these three words, never the elements.\n- **How much** capacity grows is up to the runtime (`runtime.growslice`). Currently small slices roughly double, larger ones grow by a smaller factor, and the result is rounded up to a memory size class, so you will see capacities like 848 or 1280. Never write code that depends on specific capacities; if you need one, print it from a real program or use `slices.Grow` / `make` to set it explicitly.",
    "Here is what Go 1.27 actually printed (on `amd64`) for appending one `int` at a time to a nil slice, printing `cap` each time it changed. First when the slice is stored in a package-level variable afterwards (so it escapes to the heap):",
    fence(`1 2 3 4 8 16 32 64 128 256 512 848 1280 1792 2560`, 'text'),
    "And the same loop when the slice never leaves `main`:",
    fence(`4 8 16 32 64 128 256 512 848 1280 1792 2560`, 'text'),
    "The second run starts at 4 because the slice never escapes (`-gcflags=-m` reports `append does not escape`), so the compiler can give the first appends a small stack-allocated backing store (Go 1.25 and 1.26 both extended stack allocation of slice backing stores). Same source, different capacities: exactly why capacity growth must never be relied upon.",
  ),
  deepDive: md(
    "### Why append returns a value",
    "`append` might return a header with a different pointer (after reallocation) and always returns a different length. Since the slice header was passed by value, the only way to hand those new values back is to return them, which is why the idiom is always `s = append(s, x)`. The compiler enforces using the result: `append(s, 2) (value of type []int) is not used`.",
    "### Memory retention",
    "A small slice keeps its *entire* backing array reachable. `small := huge[:3]` pins all of `huge` in memory for as long as `small` lives. If you keep a tiny piece of a large buffer long-term, copy it out with `slices.Clone(huge[:3])` so the big array can be collected. [Preallocating and memory retention](/lesson/l2-len-cap-prealloc) covers this in depth.",
    "### Useful helpers (package slices, Go 1.21+)",
    "`slices.Clone` (independent copy), `slices.Grow(s, n)` (ensure room for n more without changing len), `slices.Clip(s)` (equivalent to `s[:len(s):len(s)]`), `slices.Insert` and `slices.Delete`. `slices.Concat` arrived in Go 1.22.",
  ),
  example: {
    runnable: true,
    code: `package main

import "fmt"

func main() {
	s := []int{1, 2, 3, 4}
	t := s[:2]
	fmt.Println(len(t), cap(t))

	t = append(t, 99)
	fmt.Println(s, t)

	u := s[:2:2]
	u = append(u, 100)
	u[0] = -1
	fmt.Println(s, u, cap(u))

	dst := make([]int, 3)
	n := copy(dst, s)
	fmt.Println(n, dst)

	s = append(s, 5)
	fmt.Println(len(s), cap(s))
	s[0] = 0
	fmt.Println(t[0], s[0])
}`,
    expectedOutput: `2 4
[1 2 99 4] [1 2 99]
[1 2 99 4] [-1 2 100] 4
3 [1 2 99]
5 8
1 0`,
  },
  walkthrough: [
    { lines: [6, 8], text: "`s` has len 4, cap 4. `t := s[:2]` shares the array: len 2, but cap is still 4 because capacity runs to the end of the backing array." },
    { lines: [10, 11], text: "`t` has room (len 2 < cap 4), so append writes 99 into index 2 **of the shared array**. `s` now shows `[1 2 99 4]`. This is the aliasing behavior that bites people." },
    { lines: [13, 16], text: "`s[:2:2]` is a full slice expression: len 2, **cap 2**. Appending 100 needs a third slot, so append allocates a new array, copies `[1 2]`, adds 100. `u` is now independent: `u[0] = -1` does not touch `s`. The new cap (4) comes from the runtime's growth policy." },
    { lines: [18, 20], text: "`copy` copies `min(len(dst), len(src)) = 3` elements into `dst`'s own array and returns 3. `dst` shares nothing with `s`." },
    { lines: [22, 23], text: "`s` is full (len 4 == cap 4), so this append reallocates. Go 1.27 picked cap 8 here; that number is a runtime detail, printed rather than assumed." },
    { lines: [24, 25], text: "`s` now lives in a new array, so `s[0] = 0` leaves the old array (still referenced by `t`) unchanged: `t[0]` is 1." },
  ],
  mistakes: [
    {
      title: 'Discarding the result of append',
      wrong: `s := []int{1}
append(s, 2)`,
      right: `s := []int{1}
s = append(s, 2)`,
      explanation: md(
        "`append` cannot change your header in place; it returns the new one. The compiler refuses the statement:",
        fence(`./main.go:7:2: append(s, 2) (value of type []int) is not used`, 'text'),
      ),
    },
    {
      title: 'Appending to a parameter and expecting the caller to see it',
      wrong: `func add(s []int, v int) {
	s = append(s, v) // updates only the local header
}`,
      right: `func add(s []int, v int) []int {
	return append(s, v)
}

// caller: a = add(a, 7)`,
      explanation: "The function receives a *copy* of the header. Appending may even write into the caller's backing array (if there was spare capacity), but the caller's `len` is unchanged, so the new element is invisible. Return the new slice, like `append` itself does.",
    },
    {
      title: 'The classic bug: two appends to one base',
      wrong: `base := make([]int, 0, 4)
base = append(base, 1, 2)
a := append(base, 3)
b := append(base, 4)
fmt.Println(a, b) // [1 2 4] [1 2 4]`,
      right: `a := append(base[:len(base):len(base)], 3) // force a copy
b := append(base[:len(base):len(base)], 4)
// or: a := append(slices.Clone(base), 3)
fmt.Println(a, b) // [1 2 3] [1 2 4]`,
      explanation: "`base` has spare capacity, so both appends write index 2 of the **same** array; the second overwrites the first. This shows up in backtracking/path-building code, and in any API that appends to a slice it was handed. Capping capacity with a full slice expression (or cloning) forces a fresh array.",
    },
    {
      title: 'Keeping a tiny sub-slice of a huge buffer',
      wrong: `func header(data []byte) []byte {
	return data[:16] // pins all of data in memory
}`,
      right: `func header(data []byte) []byte {
	return slices.Clone(data[:16]) // only 16 bytes stay alive
}`,
      explanation: "There is no error and no crash: the whole underlying array simply stays reachable as long as the small slice does. With large inputs (files, network buffers) this looks like a memory leak. Copy out what you keep.",
    },
  ],
  bestPractices: [
    "Always write `s = append(s, ...)`, assigning back to the same slice you appended to.",
    "If a function appends to a slice it was given, return the result and document whether it may modify the caller's backing array.",
    "Use `s[low:high:high]` (or `slices.Clip`) when handing out a sub-slice others may append to.",
    "Use `slices.Clone` or `copy` when you need independence; use `make([]T, 0, n)` or `slices.Grow` when you know the final size.",
    "Never depend on exact capacity growth; it is a runtime detail. Print `cap` in a real program if you need to see it.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'The function appends and writes through a copy of the header. What does `main` print?',
      code: `package main

import "fmt"

func add(s []int, v int) {
	s = append(s, v)
	s[0] = v
}

func main() {
	a := make([]int, 1, 4)
	add(a, 7)
	fmt.Println(a, len(a), a[:2])
}`,
      answer: '[7] 1 [7 7]',
      explanation: "`a` has spare capacity, so append inside `add` writes 7 into index 1 of the shared array without reallocating, and `s[0] = v` writes index 0 of the same array. But `a`'s own length is still 1, so printing `a` shows `[7]`. Reslicing to `a[:2]` reveals the hidden element: `[7 7]`.",
    },
    {
      kind: 'mcq',
      prompt: 'When `append` needs more room than `cap(s)`, what does the **language spec** guarantee?',
      options: [
        'The new capacity is exactly double the old one',
        'A new, sufficiently large underlying array is allocated and the result refers to it',
        'The existing array is extended in place if memory after it is free',
        'Append panics; you must call make first',
      ],
      answer: 1,
      explanation: "The spec only says a new sufficiently large array is allocated and existing elements are copied. The growth factor (roughly doubling for small slices, rounded to size classes) is a gc runtime detail.",
    },
    {
      kind: 'findbug',
      prompt: 'This prints `[1 2 4] [1 2 4]` instead of `[1 2 3] [1 2 4]`. Click a line responsible.',
      code: `func main() {
	base := make([]int, 0, 4)
	base = append(base, 1, 2)
	a := append(base, 3)
	b := append(base, 4)
	fmt.Println(a, b)
}`,
      bugLines: [4, 5],
      explanation: "`base` has len 2, cap 4, so both appends write into index 2 of the same array and `b`'s write wins. Use `append(base[:2:2], ...)` or `slices.Clone(base)` so each append gets its own array.",
    },
    {
      kind: 'mcq',
      prompt: 'Given `s := make([]int, 10)`, what are len and cap of `s[2:5:7]`?',
      options: ['len 3, cap 5', 'len 3, cap 8', 'len 5, cap 7', 'len 3, cap 7'],
      answer: 0,
      explanation: "`len = high - low = 5 - 2 = 3`, `cap = max - low = 7 - 2 = 5`.",
    },
  ],
  exercises: [
    {
      id: 'l2-slices-internals-ex1',
      title: 'Remove without clobbering the caller',
      kind: 'debug',
      difficulty: 'medium',
      prompt: md(
        "`Remove(s, i)` should return a slice with element `i` removed **and leave the input slice unchanged**. The current one-liner returns the right answer but corrupts the caller's data, because `append(s[:i], ...)` writes into `s`'s backing array.",
        "Fix it so the input is never modified. Tests check both the result and that the original still reads `[1 2 3 4]`.",
      ),
      starter: `package main

import "fmt"

// Remove returns a new slice without s[i]. It must not modify s.
func Remove(s []int, i int) []int {
	return append(s[:i], s[i+1:]...)
}

func main() {
	in := []int{1, 2, 3, 4}
	out := Remove(in, 1)
	fmt.Println(out, in)
}`,
      solution: `package main

import "fmt"

// Remove returns a new slice without s[i]. It must not modify s.
func Remove(s []int, i int) []int {
	out := make([]int, 0, len(s)-1)
	out = append(out, s[:i]...)
	return append(out, s[i+1:]...)
}

func main() {
	in := []int{1, 2, 3, 4}
	out := Remove(in, 1)
	fmt.Println(out, in)
}`,
      hints: [
        "Run the starter: the input prints as `[1 3 4 4]`. `s[:i]` has spare capacity, so append overwrites `s[i]`, `s[i+1]`, ...",
        "Build the result in a brand-new backing array: `out := make([]int, 0, len(s)-1)`.",
        "Append `s[:i]...` and then `s[i+1:]...` onto `out`; both only read from `s`.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"slices"
	"testing"
)

func TestRemove(t *testing.T) {
	in := []int{1, 2, 3, 4}
	got := Remove(in, 1)
	if !slices.Equal(got, []int{1, 3, 4}) {
		t.Fatalf("Remove(in, 1) = %v, want [1 3 4]", got)
	}
	if !slices.Equal(in, []int{1, 2, 3, 4}) {
		t.Fatalf("input was modified: %v, want [1 2 3 4]", in)
	}
	last := Remove(in, 3)
	if !slices.Equal(last, []int{1, 2, 3}) {
		t.Fatalf("Remove(in, 3) = %v, want [1 2 3]", last)
	}
	last = append(last, 99)
	if !slices.Equal(in, []int{1, 2, 3, 4}) {
		t.Fatalf("appending to the result changed the input: %v", in)
	}
}`,
      },
      expectedOutputDescription: '`TestRemove` passes: correct result and the input is untouched.',
    },
  ],
  summary: [
    'A slice header is (pointer, len, cap); copying a slice copies only the header.',
    'append writes in place when there is capacity and reallocates when there is not; always use the returned slice.',
    'Slices that share a backing array see each other\'s writes until one of them reallocates.',
    's[low:high:max] limits capacity so a later append must copy, which is the standard defense against aliasing.',
    'Capacity growth amounts are a runtime implementation detail; print them, never assume them.',
  ],
  furtherReading: [
    { title: "Arrays, slices (and strings): The mechanics of 'append'", url: 'https://go.dev/blog/slices', kind: 'blog' },
    { title: 'Go Slices: usage and internals', url: 'https://go.dev/blog/slices-intro', kind: 'blog' },
    { title: 'Language spec: Appending to and copying slices', url: 'https://go.dev/ref/spec#Appending_and_copying_slices', kind: 'spec' },
    { title: 'Language spec: Slice expressions (incl. full slice expressions)', url: 'https://go.dev/ref/spec#Slice_expressions', kind: 'spec' },
    { title: 'Package slices', url: 'https://pkg.go.dev/slices', kind: 'package' },
  ],
  thinking: {
    model: 'Every `append` makes one decision: is there room to the right inside the current array? If yes, it writes in place and anyone sharing that array sees it. If no, it moves to a new, bigger array and the old sharers are left behind. Most slice bugs come from not knowing which branch ran.',
    questions: [
      'What are `len` and `cap` right before this append?',
      'Will this append fit in place or reallocate?',
      'Does another slice share the region this append will write into?',
      'Am I keeping the slice that `append` returned?',
      'Does a small sub-slice keep a large array alive?',
    ],
    approach: [
      'Write down (pointer, len, cap) for each slice involved.',
      'For each append, compare the new length with cap to decide in place or move.',
      'If in place, list every other slice whose window covers the written boxes.',
      'Break unwanted sharing with `s[lo:hi:hi]`, `slices.Clone` or `copy` into a new slice.',
    ],
    rulesOfThumb: [
      'Always assign the result: `s = append(s, x)`.',
      'Two appends to the same base slice can overwrite each other; clone or cap the base first.',
      'Copy out small pieces of big buffers so the big array can be garbage-collected.',
      'Never depend on a specific growth factor; it is a runtime detail that has changed between releases.',
    ],
    misconceptions: [
      {
        myth: '`append` always returns a new, independent slice.',
        reality: 'With spare capacity it writes into the same backing array and returns a header over it.',
      },
    ],
    models: ['where-is-the-state', 'run-it-in-your-head', 'predict-then-check'],
  },
}
