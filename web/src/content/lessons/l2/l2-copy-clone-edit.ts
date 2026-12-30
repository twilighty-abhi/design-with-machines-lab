import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md.ts'

export const lesson: Lesson = {
  id: 'l2-copy-clone-edit',
  moduleId: 'l2-m05-append-copy',
  title: 'copy, clone, insert and delete',
  minutes: 12,
  glossary: ['copy-builtin', 'shallow-copy', 'slice', 'backing-array', 'len-and-cap'],
  objectives: [
    'Use `copy` correctly: it copies `min(len(dst), len(src))` elements and returns the count',
    'Make an independent slice with `slices.Clone` and join slices with `slices.Concat`',
    'Edit slices with `slices.Insert`, `Delete` and `DeleteFunc`, knowing they work in place',
    'Build 2D slices row by row',
  ],
  skills: ['data-structures', 'fundamentals'],
  intro: md(
    "`append` adds to the end. For everything else (copying, duplicating, inserting in the middle, removing) Go gives you one built-in, `copy`, and a set of helpers in package `slices`.",
    "`copy(dst, src)` is the low-level primitive: it moves elements between existing slices, never allocates, and copies only as many elements as **both** slices have room for. The `slices` helpers are built on it and handle the bookkeeping: `Clone` duplicates, `Insert` opens a gap, `Delete` closes one.",
    "The key thing to know about the editing helpers is that they work **in place** on the backing array when they can, just like `append`. Use the returned slice, and don't keep using the old one.",
  ),
  analogy: md(
    "`copy` is pouring from one row of cups into another: you fill as many cups as the shorter row has, and you get told how many you filled. `Clone` is buying a new row of cups and filling all of them. `Insert` and `Delete` slide the existing cups along the shelf to make or close a gap.",
  ),
  visual: {
    spec: {
      kind: 'slice',
      props: {
        initial: [1, 2, 3, 4, 5],
        script: ['d := make([]int, 3)', 'n := copy(d, s)', 'd[0] = 99', 'fmt.Println(s, d)', 't := s[1:]', 'copy(t, s)', 'fmt.Println(s)'],
      },
    },
    caption: md(
      "`copy(d, s)` copies `min(3, 5) = 3` elements into `d`'s own array, so writing `d[0]` leaves `s` alone. Then an **overlapping** copy: `t` is `s` shifted by one, and `copy(t, s)` moves everything one slot right, producing `[1 1 2 3 4]`. `copy` handles overlap correctly (like `memmove`), which is exactly what `Insert` relies on.",
    ),
  },
  internals: md(
    "### Spec guarantees",
    "- `copy(dst, src []T) int` copies `min(len(dst), len(src))` elements and returns that number. The source and destination may overlap.\n- As a special case, `copy(dst []byte, src string)` copies bytes from a string.\n- `copy` never allocates and never changes lengths. Copying into a nil or zero-length `dst` copies nothing.",
    "### Library guarantees (package slices)",
    "- `Clone(s)` returns a new slice with the same elements (a **shallow** copy: pointers inside are copied, not what they point to). `Clone(nil)` is nil.\n- `Insert(s, i, v...)` inserts at index `i`, shifting later elements up; panics if `i > len(s)`. It may reuse `s`'s array.\n- `Delete(s, i, j)` removes `s[i:j]`; `DeleteFunc(s, f)` removes elements where `f` returns true. Both modify `s` in place, and since **Go 1.22** they zero the elements between the new and old length.\n- `Concat(slices...)` (Go 1.22) returns a new slice with all elements, allocating once.",
    "### gc implementation detail",
    "`copy` compiles to a `memmove` of `n * sizeof(T)` bytes (plus GC write barriers when `T` contains pointers). It is as fast as copying gets; a hand-written loop is rarely faster and often slower.",
  ),
  deepDive: md(
    "### Why Delete zeroes the tail",
    "Before Go 1.22, `slices.Delete` left the old values in the slots past the new length. For a `[]*User`, those stale pointers kept users reachable, a memory leak no one could see. Zeroing them fixes the leak, but means another slice sharing the array observes zeros:",
    fence(`orig := []int{1, 2, 3, 4}
t := slices.Delete(orig, 1, 2)
fmt.Println(t, orig) // [1 3 4] [1 3 4 0]`),
    "### Non-destructive editing",
    "If the original must survive, build a new slice instead: `slices.Concat(s[:i], s[i+1:])` removes index `i` into fresh memory, and `slices.Insert(slices.Clone(s), i, v)` inserts without touching `s`.",
    "### 2D slices",
    "Go has no built-in matrix type. A `[][]T` is a slice of independent row slices; `make([][]T, rows)` only creates the outer slice of nil rows, so each row needs its own `make`. For large dense matrices, one `make([]T, rows*cols)` indexed as `m[r*cols+c]` uses a single allocation.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"slices"
)

func main() {
	src := []int{1, 2, 3, 4, 5}

	dst := make([]int, 3)
	n := copy(dst, src)
	fmt.Println(n, dst)

	b := make([]byte, 5)
	copy(b, "héllo")
	fmt.Println(b)

	c := slices.Clone(src)
	c[0] = 100
	fmt.Println(src[0], c[0])

	s := []string{"a", "b", "e"}
	s = slices.Insert(s, 2, "c", "d")
	fmt.Println(s)

	s = slices.Delete(s, 1, 3)
	fmt.Println(s, len(s))

	nums := []int{1, 2, 3, 4, 5, 6}
	nums = slices.DeleteFunc(nums, func(x int) bool { return x%2 == 0 })
	fmt.Println(nums)

	grid := make([][]int, 2)
	for i := range grid {
		grid[i] = make([]int, 3)
	}
	grid[1][2] = 7
	fmt.Println(grid)

	all := slices.Concat([]int{1}, []int{2, 3}, nil, []int{4})
	fmt.Println(all)
}`,
    expectedOutput: `3 [1 2 3]
[104 195 169 108 108]
1 100
[a b c d e]
[a d e] 3
[1 3 5]
[[0 0 0] [0 0 7]]
[1 2 3 4]`,
  },
  walkthrough: [
    { lines: [11, 13], text: "`dst` has length 3, so only 3 elements are copied, and `copy` reports 3. The destination's **length** (not capacity) is the limit." },
    { lines: [15, 17], text: "Copying a string into `[]byte` copies bytes, not characters: \"héllo\" is 6 bytes (é is two), and only the first 5 fit." },
    { lines: [19, 21], text: "`Clone` allocates a new array, so `c` and `src` are independent." },
    { lines: [23, 25], text: "`Insert` at index 2 shifts \"e\" right and puts \"c\", \"d\" in the gap. It may reallocate, so assign the result." },
    { lines: [27, 28], text: "`Delete(s, 1, 3)` removes `s[1:3]` (\"b\", \"c\") by shifting the tail left in place." },
    { lines: [30, 32], text: "`DeleteFunc` removes every element matching the predicate, in place, in one pass." },
    { lines: [34, 39], text: "A 2D slice: the outer `make` creates two nil rows; each row needs its own `make`." },
    { lines: [41, 42], text: "`Concat` joins any number of slices into one freshly allocated slice; nil inputs contribute nothing." },
  ],
  mistakes: [
    {
      title: 'Copying into an empty destination',
      wrong: `var dst []int
n := copy(dst, src) // n == 0, dst still empty`,
      right: `dst := make([]int, len(src))
copy(dst, src)
// or simply: dst := slices.Clone(src)`,
      explanation: "`copy` never grows `dst`; it copies into existing elements only. With a nil or zero-length destination it silently copies nothing. Size the destination first, or use `Clone`.",
    },
    {
      title: 'Keeping the old slice after Delete',
      wrong: `kept := slices.Delete(items, 0, 1)
fmt.Println(items) // last element is now a zero value`,
      right: `items = slices.Delete(items, 0, 1) // reassign; forget the old header`,
      explanation: "`Delete` shifts elements inside the same array and (since Go 1.22) zeroes the vacated tail. The old header still has the old length, so it shows shifted values and a zero at the end. Always reassign the result to the same variable.",
    },
    {
      title: 'Forgetting to allocate the rows of a 2D slice',
      wrong: `grid := make([][]int, 2)
grid[0][0] = 1`,
      right: `grid := make([][]int, 2)
for i := range grid {
	grid[i] = make([]int, 3)
}
grid[0][0] = 1`,
      explanation: md(
        "The outer slice holds two nil rows, so indexing a row panics:",
        fence(`panic: runtime error: index out of range [0] with length 0`, 'text'),
      ),
    },
    {
      title: 'Inserting past the end',
      wrong: `s := []int{1, 2, 3}
s = slices.Insert(s, 5, 9)`,
      right: `s = slices.Insert(s, len(s), 9) // same as append(s, 9)`,
      explanation: md(
        "The index must be in `0..len(s)`; anything else panics:",
        fence(`panic: runtime error: slice bounds out of range [5:3]`, 'text'),
      ),
    },
  ],
  bestPractices: [
    "Use `slices.Clone` to duplicate; use `copy` when you already have a sized destination (buffers, ring buffers).",
    "Check or use `copy`'s return value when lengths can differ.",
    "Reassign the result of `Insert`, `Delete`, `DeleteFunc` and `Compact` to the same variable.",
    "Build a new slice (`Concat`, `Clone` + edit) when the original must not change.",
    "For dense matrices, consider one flat slice with computed indexes.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'What does this print?',
      code: `package main

import (
	"fmt"
	"slices"
)

func main() {
	a := []int{1, 2, 3, 4}
	b := make([]int, 2, 10)
	n := copy(b, a)
	fmt.Println(n, b)

	orig := []int{1, 2, 3, 4}
	t := slices.Delete(orig, 1, 2)
	fmt.Println(t, orig)
}`,
      answer: `2 [1 2]
[1 3 4] [1 3 4 0]`,
      explanation: "`copy` is limited by `len(b)` (2), not its capacity. `Delete` shifts 3 and 4 left inside `orig`'s array and zeroes the now-unused last slot, which `orig` (still length 4) shows as 0.",
    },
    {
      kind: 'mcq',
      prompt: 'Which expression removes index `i` from `s` **without modifying** `s`?',
      options: [
        '`slices.Delete(s, i, i+1)`',
        '`append(s[:i], s[i+1:]...)`',
        '`slices.Concat(s[:i], s[i+1:])`',
        '`s[:i]`',
      ],
      answer: 2,
      explanation: "`Concat` allocates a new slice. `Delete` and the `append` idiom both shift elements inside `s`'s array; `s[:i]` drops everything after `i`, not just one element.",
    },
    {
      kind: 'findbug',
      prompt: '`backup` should be an independent copy of `data`, but it ends up empty. Click the buggy line.',
      code: `func snapshot(data []float64) []float64 {
	var backup []float64
	copy(backup, data)
	return backup
}`,
      bugLines: [2],
      explanation: "`backup` is nil with length 0, so `copy` copies nothing. Declare it as `backup := make([]float64, len(data))`, or replace the function body with `return slices.Clone(data)`.",
    },
  ],
  exercises: [
    {
      id: 'l2-copy-clone-edit-ex1',
      title: 'Non-destructive remove',
      kind: 'debug',
      difficulty: 'easy',
      prompt: md(
        "`Without(s, i)` must return `s` with index `i` removed, and leave `s` **exactly as it was** (the caller keeps using it). The starter uses `slices.Delete`, which edits in place. Fix it.",
      ),
      starter: `package main

import (
	"fmt"
	"slices"
)

// Without returns a copy of s without element i; s is not modified.
func Without(s []string, i int) []string {
	return slices.Delete(s, i, i+1)
}

func main() {
	names := []string{"ann", "bob", "cid"}
	fmt.Println(Without(names, 1), names)
}`,
      solution: `package main

import (
	"fmt"
	"slices"
)

// Without returns a copy of s without element i; s is not modified.
func Without(s []string, i int) []string {
	return slices.Concat(s[:i], s[i+1:])
}

func main() {
	names := []string{"ann", "bob", "cid"}
	fmt.Println(Without(names, 1), names)
}`,
      hints: [
        "`slices.Delete` shifts and zeroes inside `s`'s array.",
        "You need fresh memory for the result.",
        "`slices.Concat(s[:i], s[i+1:])` allocates once and copies both parts. (`slices.Delete(slices.Clone(s), i, i+1)` also works.)",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"slices"
	"testing"
)

func TestWithout(t *testing.T) {
	s := []string{"ann", "bob", "cid", "dee"}
	got := Without(s, 1)
	if !slices.Equal(got, []string{"ann", "cid", "dee"}) {
		t.Fatalf("Without(s, 1) = %q", got)
	}
	if !slices.Equal(s, []string{"ann", "bob", "cid", "dee"}) {
		t.Fatalf("input was modified: %q", s)
	}
	got[0] = "zzz"
	if s[0] != "ann" {
		t.Fatal("result must not share memory with the input")
	}
	if got := Without(s, 3); !slices.Equal(got, []string{"ann", "bob", "cid"}) {
		t.Fatalf("Without(s, 3) = %q", got)
	}
}`,
      },
      expectedOutputDescription: '`TestWithout` passes.',
    },
    {
      id: 'l2-copy-clone-edit-ex2',
      title: 'Transpose a matrix',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement `Transpose(m [][]int) [][]int` for a rectangular matrix with at least one row: the result has `len(m[0])` rows and `len(m)` columns, and `t[c][r] == m[r][c]`. Allocate every row of the result.",
        "`Transpose([][]int{{1, 2, 3}, {4, 5, 6}})` → `[[1 4] [2 5] [3 6]]`",
      ),
      starter: `package main

import "fmt"

// Transpose returns the transpose of a rectangular matrix.
func Transpose(m [][]int) [][]int {
	// TODO: make the outer slice, make each row, then fill t[c][r] = m[r][c].
	return nil
}

func main() {
	fmt.Println(Transpose([][]int{{1, 2, 3}, {4, 5, 6}}))
}`,
      solution: `package main

import "fmt"

// Transpose returns the transpose of a rectangular matrix.
func Transpose(m [][]int) [][]int {
	rows, cols := len(m), len(m[0])
	t := make([][]int, cols)
	for c := range t {
		t[c] = make([]int, rows)
		for r := range rows {
			t[c][r] = m[r][c]
		}
	}
	return t
}

func main() {
	fmt.Println(Transpose([][]int{{1, 2, 3}, {4, 5, 6}}))
}`,
      hints: [
        "The result has `len(m[0])` rows: `t := make([][]int, len(m[0]))`.",
        "Each row needs its own `make([]int, len(m))`; otherwise indexing panics.",
        "Fill with two nested loops: `t[c][r] = m[r][c]`.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"fmt"
	"testing"
)

func TestTranspose(t *testing.T) {
	cases := []struct {
		in   [][]int
		want string
	}{
		{[][]int{{1, 2, 3}, {4, 5, 6}}, "[[1 4] [2 5] [3 6]]"},
		{[][]int{{7}}, "[[7]]"},
		{[][]int{{1, 2}}, "[[1] [2]]"},
		{[][]int{{1}, {2}, {3}}, "[[1 2 3]]"},
	}
	for _, c := range cases {
		if got := fmt.Sprint(Transpose(c.in)); got != c.want {
			t.Errorf("Transpose(%v) = %s, want %s", c.in, got, c.want)
		}
	}
}`,
      },
      expectedOutputDescription: '`TestTranspose` passes.',
    },
  ],
  summary: [
    '`copy(dst, src)` copies min(len(dst), len(src)) elements, handles overlap, and never allocates or grows dst.',
    '`slices.Clone` and `slices.Concat` allocate new, independent slices (shallow copies).',
    '`Insert`, `Delete` and `DeleteFunc` edit in place; reassign their results. Since Go 1.22 the vacated tail is zeroed.',
    'A `[][]T` needs every row allocated separately.',
  ],
  furtherReading: [
    { title: 'Language spec: Appending to and copying slices', url: 'https://go.dev/ref/spec#Appending_and_copying_slices', kind: 'spec' },
    { title: 'Package slices', url: 'https://pkg.go.dev/slices', kind: 'package' },
    { title: 'Robust generic functions on slices (why Delete zeroes)', url: 'https://go.dev/blog/generic-slice-functions', kind: 'blog' },
    { title: 'Go 1.22 release notes', url: 'https://go.dev/doc/go1.22', kind: 'official' },
  ],
  thinking: {
    model:
      "There are two kinds of slice operations: ones that move elements inside memory you already have (`copy`, `Insert` when there is room, `Delete`) and ones that make new memory (`Clone`, `Concat`, a growing `Insert`). Know which kind you are calling, because only the second kind leaves the old slice untouched.",
    questions: [
      'Does the destination already have the length I need, or is it empty?',
      'Do I need an independent copy, or is editing in place fine?',
      'Is anyone else holding the old slice header after this edit?',
      'Are the elements themselves pointers, slices or maps, so a clone still shares data?',
      'For a 2D slice, has every row been allocated?',
    ],
    approach: [
      'Decide first: independent result (`Clone`, `Concat`) or in-place edit (`Insert`, `Delete`, `DeleteFunc`).',
      'For `copy`, size the destination with `make([]T, len(src))` and check the returned count when lengths can differ.',
      'Assign the result of every editing helper back, and stop using the old header.',
      'If elements contain references, decide whether a shallow copy is enough or whether each element needs its own copy.',
      'Build 2D slices with an outer `make` and a loop that makes each row.',
    ],
    rulesOfThumb: [
      '`copy` never grows anything; if `dst` is empty, nothing is copied.',
      'Every `slices` editing helper returns a slice; ignoring the return value is almost always a bug.',
      'Use `slices.Clone` before handing a slice to code you do not control, or before keeping one you were given.',
      'Hand-written index shuffling is rarely worth it now; the `slices` helpers handle overlap and zero the vacated tail.',
    ],
    misconceptions: [
      {
        myth: '`copy(dst, src)` makes `dst` big enough to hold `src`.',
        reality: 'It copies min(len(dst), len(src)) elements and never allocates. An empty `dst` receives nothing.',
      },
      {
        myth: '`slices.Clone` gives a fully independent copy.',
        reality: 'It copies the elements one level deep. If they are pointers or maps, both slices still point at the same data.',
      },
    ],
    models: ['where-is-the-state', 'run-it-in-your-head'],
  },
}
