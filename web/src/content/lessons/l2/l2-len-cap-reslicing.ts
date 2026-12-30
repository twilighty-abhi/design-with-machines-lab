import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md.ts'

export const lesson: Lesson = {
  id: 'l2-len-cap-reslicing',
  moduleId: 'l2-m04-len-cap',
  title: 'Reslicing and the full slice expression',
  minutes: 14,
  glossary: ['full-slice-expression', 'len-and-cap', 'backing-array', 'slice-aliasing', 'slice', 'append'],
  objectives: [
    'Compute `len` and `cap` of `s[i:j]` and `s[i:j:k]` without running the code',
    'Extend a slice up to its capacity with `s[:cap(s)]`, and know the bounds that panic',
    'Use the full slice expression to cap capacity so `append` cannot overwrite neighbors',
    'Recognize which bound errors are caught at compile time and which at run time',
  ],
  skills: ['data-structures', 'fundamentals'],
  intro: md(
    "Every slice has two sizes. `len(s)` is how many elements you can index. `cap(s)` is how many elements exist in the backing array from the slice's start to the array's end. Reslicing moves that window: `s[i:j]` starts at `i`, ends before `j`, and **keeps everything after the start as capacity**.",
    "That leftover capacity is a feature (it lets `append` grow without allocating) and a hazard (an `append` on one slice can write into elements another slice is using). The **full slice expression** `s[i:j:k]` (Go 1.2) lets you set the capacity explicitly to `k - i`, so you decide how far an `append` may reach.",
  ),
  analogy: md(
    "Think of a ruler lying on a long board. `len` is the part of the board under the ruler; `cap` is how much board remains from the ruler's left edge to the end. Reslicing slides or stretches the ruler. `s[i:j:k]` saws the board at `k`: whoever holds this piece can stretch the ruler only up to the cut, and must fetch a new board to go further.",
  ),
  visual: {
    spec: {
      kind: 'slice',
      props: {
        initial: [10, 20, 30, 40, 50],
        script: ['t := s[1:3]', 'cap(t)', 't = append(t, 99)', 'u := s[1:3:3]', 'cap(u)', 'u = append(u, 7)', 'fmt.Println(s, t, u)'],
      },
    },
    caption: md(
      "`t := s[1:3]` has length 2 but capacity 4, because the array continues to index 4. So `append(t, 99)` fits in place and **overwrites `s[3]`** (40 becomes 99). `u := s[1:3:3]` has the same elements but capacity 2; its `append` has no room and allocates a new array, leaving `s` untouched. Try your own reslices, including ones that exceed the capacity.",
    ),
  },
  internals: md(
    "### Spec guarantees",
    "- `a[low:high]`: `len = high - low`, `cap = cap(a) - low`. Bounds for a slice operand: `0 <= low <= high <= cap(a)` (for an array or string operand the upper limit is `len(a)`). Note that for slices the upper bound is the **capacity**, not the length, so you can reslice forward into spare room: `s[:cap(s)]`.\n- `a[low:high:max]`: `len = high - low`, `cap = max - low`. Bounds: `0 <= low <= high <= max <= cap(a)`. Only `low` may be omitted (defaults to 0).\n- The full slice expression is not allowed on strings (strings have no capacity).\n- Constant indexes that are out of order or out of range for an array are **compile-time** errors. Everything else is checked at run time and **panics** with `slice bounds out of range`.\n- Slicing never copies elements; the result shares the underlying array.",
    "### gc implementation detail",
    "A reslice just computes a new header: pointer advanced by `low * sizeof(T)`, new len, new cap. The compiler inserts bounds checks and removes the ones it can prove unnecessary (bounds check elimination). When the result would have capacity 0, the compiler avoids advancing the pointer past the end of the array, so a zero-capacity slice never points outside its allocation.",
  ),
  deepDive: md(
    "### Reading the panic",
    "Run-time slice panics name the failing bound and what it was compared with:",
    fence(`s := make([]int, 3, 5)
_ = s[:n] // n == 6
// panic: runtime error: slice bounds out of range [:6] with capacity 5`, 'text'),
    "### Where s[i:j:k] shows up",
    "- Splitting a buffer into parts that callers may append to: `left := buf[:i:i]`.\n- Handing out a view of internal data while preventing appends from scribbling past it.\n- `slices.Clip(s)` is exactly `s[:len(s):len(s)]`: it removes unused capacity.",
    "### Strings",
    "Strings support `s[i:j]` (sharing the bytes, which is safe because strings are immutable) but not the three-index form or `cap`.",
  ),
  example: {
    runnable: true,
    code: `package main

import "fmt"

func show(name string, s []int) {
	fmt.Printf("%s=%v len=%d cap=%d\\n", name, s, len(s), cap(s))
}

func main() {
	s := []int{10, 20, 30, 40, 50}
	t := s[1:3]
	show("t", t)

	t = t[:cap(t)]
	show("t", t)

	u := s[1:3:3]
	show("u", u)

	v := s[1:3]
	v = append(v, 99)
	show("s", s)

	u = append(u, 77)
	show("s", s)
	show("u", u)

	head, tail := s[:2], s[2:]
	show("head", head)
	show("tail", tail)
}`,
    expectedOutput: `t=[20 30] len=2 cap=4
t=[20 30 40 50] len=4 cap=4
u=[20 30] len=2 cap=2
s=[10 20 30 99 50] len=5 cap=5
s=[10 20 30 99 50] len=5 cap=5
u=[20 30 77] len=3 cap=4
head=[10 20] len=2 cap=5
tail=[30 99 50] len=3 cap=3`,
  },
  walkthrough: [
    { lines: [10, 12], text: "`s[1:3]`: length 3-1 = 2, capacity 5-1 = 4 (from index 1 to the end of the array)." },
    { lines: [14, 15], text: "Reslicing up to the capacity is legal even though it exceeds the old length. The elements 40 and 50 were there all along." },
    { lines: [17, 18], text: "`s[1:3:3]` caps the capacity at 3-1 = 2: the slice cannot see or reach past index 2 of `s`." },
    { lines: [20, 22], text: "`v` has spare capacity, so `append` writes 99 into `s[3]`. This is the aliasing hazard of plain reslicing." },
    { lines: [24, 26], text: "`u` has no spare capacity, so `append` allocates a new array; `s` is unchanged. The new capacity (4 here) is chosen by the runtime and is not a spec guarantee." },
    { lines: [28, 30], text: "`head` keeps the full capacity of `s` (5), so appending to `head` would overwrite `tail[0]`. `tail` ends at the array's end, so its cap equals its len." },
  ],
  mistakes: [
    {
      title: 'Handing out a reslice that can be appended into its neighbor',
      wrong: `left, right := s[:mid], s[mid:]
left = append(left, x) // overwrites right[0]!`,
      right: `left, right := s[:mid:mid], s[mid:]
left = append(left, x) // cap exhausted: allocates, right is safe`,
      explanation: "There is no error: `append` sees spare capacity and uses it. Cap the left part with the full slice expression whenever two slices of one array are given to code that might append.",
    },
    {
      title: 'Reslicing past the capacity',
      wrong: `s := make([]int, 3, 5)
t := s[:n] // n is 6`,
      right: `if n > cap(s) {
	s = slices.Grow(s, n-len(s)) // make room first
}
t := s[:n]`,
      explanation: md(
        "Reslicing may exceed `len` but never `cap`. With a run-time value it panics:",
        fence(`panic: runtime error: slice bounds out of range [:6] with capacity 5`, 'text'),
      ),
    },
    {
      title: 'Using the three-index form on a string or with bad constants',
      wrong: `str := "hello"
fmt.Println(str[1:2:3])

a := [5]int{}
fmt.Println(a[1:3:2])`,
      right: `fmt.Println(str[1:2])
fmt.Println(a[1:3:3])`,
      explanation: md(
        "Both are compile errors:",
        fence(`./main.go:7:22: invalid operation: 3-index slice of string
./main.go:9:20: invalid slice indices: 2 < 3`, 'text'),
        "Strings have no capacity, and the indices must satisfy `low <= high <= max`.",
      ),
    },
  ],
  bestPractices: [
    "Compute `len = j - i` and `cap = cap(s) - i` (or `k - i`) mentally whenever you reslice; most slice bugs start with a wrong guess about capacity.",
    "Use `s[i:j:j]` (or `slices.Clip`) before returning a sub-slice that callers may append to.",
    "Prefer reslicing `s[:cap(s)]` only in low-level buffer code; in application code, `append` is clearer.",
    "Never depend on the exact capacity `append` chooses; it is a runtime detail.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'Compute each length and capacity. What is printed?',
      code: `package main

import "fmt"

func main() {
	a := make([]int, 4, 10)
	b := a[2:]
	c := a[2:3]
	d := a[2:3:5]
	e := c[:5]
	fmt.Println(len(b), cap(b), len(c), cap(c), len(d), cap(d), len(e), cap(e))
}`,
      answer: '2 8 1 8 1 3 5 8',
      explanation: "`b = a[2:4]`: len 2, cap 10-2 = 8. `c`: len 1, cap 8. `d`: len 1, cap 5-2 = 3. `e = c[:5]` is legal because 5 <= cap(c): len 5, cap 8.",
    },
    {
      kind: 'mcq',
      prompt: 'Given `s := make([]int, 2, 4)`, which expression panics at run time when `n == 5`?',
      options: ['`s[:n-1]`', '`s[1:n-1]`', '`s[:n]`', '`s[n-3:]`'],
      answer: 2,
      explanation: "The upper bound may go up to `cap(s) = 4`. `s[:5]` exceeds it. `s[:4]` and `s[1:4]` are fine (beyond len, within cap), and `s[2:]` is `s[2:2]`, an empty slice.",
    },
    {
      kind: 'findbug',
      prompt: 'Callers append to the returned `first` part and corrupt `rest`. Click the line to change.',
      code: `func cut(s []byte, sep byte) (first, rest []byte) {
	for i, b := range s {
		if b == sep {
			return s[:i], s[i+1:]
		}
	}
	return s, nil
}`,
      bugLines: [4],
      explanation: "`s[:i]` keeps the capacity running past the separator into `rest`. Return `s[:i:i]` so an `append` to `first` must allocate.",
    },
    {
      kind: 'mcq',
      prompt: 'What does `slices.Clip(s)` return?',
      options: ['`s[:0]`', '`s[:len(s):len(s)]`', '`s[:cap(s)]`', 'A copy of s in a new array'],
      answer: 1,
      explanation: "`Clip` removes unused capacity by reslicing with the full slice expression. It does not copy.",
    },
  ],
  exercises: [
    {
      id: 'l2-len-cap-reslicing-ex1',
      title: 'A safe split',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement `SplitAt(s []int, i int) (left, right []int)` returning `s[:i]`'s elements and `s[i:]`'s elements **without copying**, such that appending to `left` can never overwrite `right`.",
        "The test appends to `left` and checks that `right` and `s` are unchanged, and that `left` still shares `s`'s array before the append. The starter's obvious version fails that test.",
      ),
      starter: `package main

import "fmt"

// SplitAt splits s at i without copying; appending to left must not touch right.
func SplitAt(s []int, i int) (left, right []int) {
	return s[:i], s[i:]
}

func main() {
	s := []int{1, 2, 3, 4}
	left, right := SplitAt(s, 2)
	left = append(left, 100)
	fmt.Println(left, right, s)
}`,
      solution: `package main

import "fmt"

// SplitAt splits s at i without copying; appending to left must not touch right.
func SplitAt(s []int, i int) (left, right []int) {
	return s[:i:i], s[i:]
}

func main() {
	s := []int{1, 2, 3, 4}
	left, right := SplitAt(s, 2)
	left = append(left, 100)
	fmt.Println(left, right, s)
}`,
      hints: [
        "`left` currently has capacity `cap(s)`, which reaches into `right`.",
        "The full slice expression `s[low:high:max]` sets capacity to `max - low`.",
        "Make `left`'s capacity equal to its length: `s[:i:i]`.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"slices"
	"testing"
)

func TestSplitAt(t *testing.T) {
	s := []int{1, 2, 3, 4}
	left, right := SplitAt(s, 2)
	if !slices.Equal(left, []int{1, 2}) || !slices.Equal(right, []int{3, 4}) {
		t.Fatalf("SplitAt = %v, %v; want [1 2], [3 4]", left, right)
	}
	if &left[0] != &s[0] || &right[0] != &s[2] {
		t.Fatal("SplitAt should not copy elements")
	}
	left = append(left, 100)
	if !slices.Equal(right, []int{3, 4}) || !slices.Equal(s, []int{1, 2, 3, 4}) {
		t.Fatalf("append to left overwrote data: right=%v s=%v", right, s)
	}
	if !slices.Equal(left, []int{1, 2, 100}) {
		t.Fatalf("left after append = %v", left)
	}
}`,
      },
      expectedOutputDescription: '`TestSplitAt` passes.',
    },
  ],
  summary: [
    '`s[i:j]` has len `j-i` and cap `cap(s)-i`; the upper bound may reach `cap(s)`, not just `len(s)`.',
    '`s[i:j:k]` sets cap to `k-i`, limiting how far `append` can write in place.',
    'A reslice with spare capacity lets `append` overwrite elements other slices see.',
    'Bad constant bounds are compile errors; bad run-time bounds panic with `slice bounds out of range`.',
    'Strings support `s[i:j]` but not the three-index form.',
  ],
  furtherReading: [
    { title: 'Language spec: Slice expressions (full slice expressions)', url: 'https://go.dev/ref/spec#Slice_expressions', kind: 'spec' },
    { title: 'Go 1.2 release notes: three-index slices', url: 'https://go.dev/doc/go1.2#three_index', kind: 'official' },
    { title: 'Go Slices: usage and internals', url: 'https://go.dev/blog/slices-intro', kind: 'blog' },
    { title: 'slices.Clip', url: 'https://pkg.go.dev/slices#Clip', kind: 'package' },
  ],
  thinking: {
    model: 'Picture the backing array as a ruler. `s[i:j]` puts the start at i and the visible end at j, while capacity is how far the ruler still extends to the right of the start. The three-index form `s[i:j:k]` cuts the ruler at k so nobody holding this slice can append past it.',
    questions: [
      'For `s[i:j]`, what are the new len (`j-i`) and cap (`cap(s)-i`)?',
      'Is the upper bound within `cap(s)` (allowed) rather than only `len(s)`?',
      'Will someone append to this reslice, and whose elements live just past its end?',
      'Are the bounds constants (compile-time check) or variables (run-time panic)?',
    ],
    approach: [
      'Write the original as (start, len, cap) on a ruler.',
      'Apply each slice expression as arithmetic on that ruler.',
      'Before handing a reslice to other code, ask whether its spare capacity overlaps live data.',
      'Cap it with `s[i:j:j]` so a later append must copy.',
    ],
    rulesOfThumb: [
      'Bounds must satisfy `0 <= i <= j <= k <= cap(s)`; anything else panics.',
      'Use the three-index form whenever you return a sub-slice of a buffer you will keep using.',
      'Strings support `s[i:j]` but not the three-index form.',
    ],
    misconceptions: [
      {
        myth: 'A slice expression cannot go past `len(s)`.',
        reality: 'The upper bound may go up to `cap(s)`, which can bring previously hidden elements back into view.',
      },
    ],
    models: ['run-it-in-your-head', 'predict-then-check'],
  },
}
