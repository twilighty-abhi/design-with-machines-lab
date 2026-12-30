import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md.ts'

const traceCode = `package main

import "fmt"

func main() {
	base := make([]int, 3, 4)
	a := append(base, 1)
	b := append(base, 2)
	fmt.Println(a, b)
	c := append(a, 5)
	c[0] = 9
	fmt.Println(a, c)
}`

type V = { name: string; type: string; value: string; pointsTo?: string; changed?: boolean }
const arr1 = (last: string, changed = false) => ({
  id: 'arr1',
  label: '[4]int (array 1)',
  fields: ['0', '0', '0', last].map((v, i) => ({ name: String(i), type: 'int', value: v, changed: (changed && i === 3) || undefined })),
})
const v = (name: string, value: string, pointsTo: string, changed = false): V => ({ name, type: '[]int', value, pointsTo, changed: changed || undefined })

export const lesson: Lesson = {
  id: 'l2-append-aliasing',
  moduleId: 'l2-m05-append-copy',
  title: 'append and the aliasing trap',
  minutes: 14,
  glossary: ['append', 'slice-aliasing', 'backing-array', 'len-and-cap', 'full-slice-expression'],
  objectives: [
    'Predict whether `append` writes in place or allocates, from len and cap',
    'Explain why two appends to the same base slice can overwrite each other',
    'Recognize the "collect a reused buffer" bug in loops and recursion',
    'Apply the fixes: assign back to the same variable, clip capacity, or clone',
  ],
  skills: ['data-structures', 'fundamentals'],
  intro: md(
    "`append(s, x)` has two possible behaviors. If `s` has spare capacity, it writes `x` into the **existing** backing array and returns a header with a longer length. If not, it allocates a **new** array, copies, writes `x`, and returns a header to that. Both results look identical to the caller.",
    "The aliasing trap appears when you keep using the *input* slice after appending, or append to the same base twice. In the in-place case, the result and the base share memory, so a later write through either one shows up in the other. In the allocation case they don't. Since which case you get depends on capacity, the same code can work in a test and break in production.",
    "The safe mental rule: **after `t := append(s, ...)`, assume `s` and `t` may share memory.** Idiomatic code avoids the question entirely with `s = append(s, ...)`.",
  ),
  analogy: md(
    "Two people are handed the same notebook open at page 3, each told \"write your note on the next blank page\". Both write on page 4, and the second note overwrites the first. If the notebook had been full, each would have been given a fresh notebook and both notes would survive. Whether you lose data depends on how full the notebook was, not on what you wrote.",
  ),
  visual: {
    spec: {
      kind: 'exec',
      props: {
        title: 'Two appends to one base share the spare slot',
        code: traceCode,
        steps: [
          {
            line: 6,
            note: '`base` has len 3 and cap 4: one spare slot at index 3.',
            frames: [{ func: 'main', vars: [v('base', '[0 0 0] (len 3, cap 4)', 'arr1', true)] }],
            heap: [arr1('0')],
          },
          {
            line: 7,
            note: 'Room available, so `append` writes 1 into slot 3 of **the same array** and returns a len-4 header.',
            frames: [{ func: 'main', vars: [v('base', '[0 0 0] (len 3, cap 4)', 'arr1'), v('a', '[0 0 0 1] (len 4, cap 4)', 'arr1', true)] }],
            heap: [arr1('1', true)],
          },
          {
            line: 8,
            note: '`base` still has len 3 and that spare slot, so the second `append` writes 2 into **the same slot 3**. `a` now sees 2.',
            frames: [{ func: 'main', vars: [v('base', '[0 0 0] (len 3, cap 4)', 'arr1'), v('a', '[0 0 0 2] (len 4, cap 4)', 'arr1', true), v('b', '[0 0 0 2] (len 4, cap 4)', 'arr1', true)] }],
            heap: [arr1('2', true)],
          },
          {
            line: 9,
            note: 'Both print the last write.',
            frames: [{ func: 'main', vars: [v('base', '[0 0 0] (len 3, cap 4)', 'arr1'), v('a', '[0 0 0 2] (len 4, cap 4)', 'arr1'), v('b', '[0 0 0 2] (len 4, cap 4)', 'arr1')] }],
            heap: [arr1('2')],
            output: '[0 0 0 2] [0 0 0 2]\n',
          },
          {
            line: 10,
            note: '`a` is full (len == cap), so this `append` **allocates** a new array, copies 4 elements and adds 5. `c` no longer shares with `a`.',
            frames: [{ func: 'main', vars: [v('base', '[0 0 0] (len 3, cap 4)', 'arr1'), v('a', '[0 0 0 2] (len 4, cap 4)', 'arr1'), v('b', '[0 0 0 2] (len 4, cap 4)', 'arr1'), v('c', '[0 0 0 2 5] (len 5, cap 8)', 'arr2', true)] }],
            heap: [arr1('2'), { id: 'arr2', label: '[8]int (array 2, new)', fields: ['0', '0', '0', '2', '5'].map((x, i) => ({ name: String(i), type: 'int', value: x, changed: i === 4 || undefined })) }],
            output: '[0 0 0 2] [0 0 0 2]\n',
          },
          {
            line: 11,
            note: '`c[0] = 9` writes to array 2 only.',
            frames: [{ func: 'main', vars: [v('base', '[0 0 0] (len 3, cap 4)', 'arr1'), v('a', '[0 0 0 2] (len 4, cap 4)', 'arr1'), v('b', '[0 0 0 2] (len 4, cap 4)', 'arr1'), v('c', '[9 0 0 2 5] (len 5, cap 8)', 'arr2', true)] }],
            heap: [arr1('2'), { id: 'arr2', label: '[8]int (array 2, new)', fields: ['9', '0', '0', '2', '5'].map((x, i) => ({ name: String(i), type: 'int', value: x, changed: i === 0 || undefined })) }],
            output: '[0 0 0 2] [0 0 0 2]\n',
          },
          {
            line: 12,
            note: '`a` is unaffected this time. Same operation, opposite outcome, decided purely by capacity.',
            frames: [{ func: 'main', vars: [v('base', '[0 0 0] (len 3, cap 4)', 'arr1'), v('a', '[0 0 0 2] (len 4, cap 4)', 'arr1'), v('b', '[0 0 0 2] (len 4, cap 4)', 'arr1'), v('c', '[9 0 0 2 5] (len 5, cap 8)', 'arr2')] }],
            heap: [arr1('2'), { id: 'arr2', label: '[8]int (array 2, new)', fields: ['9', '0', '0', '2', '5'].map((x, i) => ({ name: String(i), type: 'int', value: x })) }],
            output: '[0 0 0 2] [0 0 0 2]\n[0 0 0 2] [9 0 0 2 5]\n',
          },
        ],
      },
    },
    caption: md(
      "Lines 7 and 8 both write into array 1's spare slot; line 10 has no spare slot and gets a fresh array. The new capacity of 8 is what Go 1.27 picks for this case; the exact growth is a runtime detail. Array 2 only shows its five used slots. Backing arrays are drawn on the heap as a model.",
    ),
  },
  moreVisuals: [
    {
      spec: { kind: 'slice', props: { initial: [0, 0, 0], cap: 4, script: ['a := append(s, 1)', 'b := append(s, 2)', 'fmt.Println(a, b)', 's = s[0:3:3]', 'a = append(s, 1)', 'b = append(s, 2)', 'fmt.Println(a, b)'] } },
      caption: md(
        "The same bug in the slice lab, then the fix: `s = s[0:3:3]` removes the spare capacity, so each `append` must allocate its own array and `a` and `b` stop interfering.",
      ),
    },
  ],
  internals: md(
    "### Spec guarantees",
    "- \"If the capacity of `s` is not large enough to fit the additional values, `append` allocates a new, sufficiently large underlying array that fits both the existing slice elements and the additional values. Otherwise, `append` re-uses the underlying array.\"\n- `append` never changes the slice value you pass in (it can't: arguments are copies). It only returns a new slice value.\n- So whether the result aliases the input is determined by `cap(s) - len(s)` at the moment of the call.",
    "### gc implementation detail",
    "When growth is needed, `runtime.growslice` picks the new capacity (roughly doubling for small slices) and rounds it up to an allocation size class. That is why you cannot reliably predict *when* the next reallocation will happen after the first one, and why aliasing bugs seem to come and go as data sizes change.",
  ),
  deepDive: md(
    "### The three fixes",
    "1. **Assign back:** `s = append(s, x)`. Only one variable holds the slice, so there is nothing to alias. This covers 95% of code.\n2. **Clip:** `base = base[:len(base):len(base)]` (or `slices.Clip(base)`). Every append from `base` must allocate, so results are independent of each other.\n3. **Clone:** `out = append(out, slices.Clone(buf))`. When a buffer is reused (loops, recursion, readers), store a snapshot, not the buffer.",
    "### The deletion variant",
    "`append(s[:i], s[i+1:]...)` removes element `i` by shifting the tail left **inside `s`'s array**. If anyone else holds `s`, they see shifted elements and a stale duplicate at the end:",
    fence(`s := []int{1, 2, 3, 4}
t := append(s[:1], s[2:]...) // t = [1 3 4]
fmt.Println(s)               // [1 3 4 4]`),
    "Use `slices.Delete` on a slice you own, or build a new slice if the original must survive (next lesson).",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"slices"
)

func main() {
	base := make([]int, 0, 4)
	base = append(base, 1, 2)
	x := append(base, 3)
	y := append(base, 4)
	fmt.Println(x, y)

	base = slices.Clip(base)
	x = append(base, 3)
	y = append(base, 4)
	fmt.Println(x, y)

	var buggy, fixed [][]int
	path := make([]int, 0, 8)
	for i := 1; i <= 3; i++ {
		path = append(path, i)
		buggy = append(buggy, path)
		fixed = append(fixed, slices.Clone(path))
	}
	path[0] = 100
	fmt.Println(buggy)
	fmt.Println(fixed)
}`,
    expectedOutput: `[1 2 4] [1 2 4]
[1 2 3] [1 2 4]
[[100] [100 2] [100 2 3]]
[[1] [1 2] [1 2 3]]`,
  },
  walkthrough: [
    { lines: [9, 13], text: "`base` is `[1 2]` with capacity 4. Both appends write into index 2 of the same array, so `x` and `y` both end up `[1 2 4]`." },
    { lines: [15, 18], text: "`slices.Clip` sets cap = len. Now each `append` allocates its own array and the results are independent." },
    { lines: [20, 26], text: "A reused buffer: each `buggy` entry is a header into `path`'s one array. `fixed` stores a fresh clone each time." },
    { lines: [27, 29], text: "One write to `path[0]` shows up in every `buggy` entry. `fixed` is unaffected." },
  ],
  mistakes: [
    {
      title: 'Two appends to one base',
      wrong: `prefix := s[:2]
withA := append(prefix, "a")
withB := append(prefix, "b") // may overwrite withA[2]`,
      right: `prefix := s[:2:2] // no spare capacity
withA := append(prefix, "a")
withB := append(prefix, "b")`,
      explanation: "Whenever two results derive from one base, either clip the base or clone. There is no compiler error or vet check for this; you must reason about capacity.",
    },
    {
      title: 'Storing a buffer that you keep modifying',
      wrong: `out = append(out, cur) // cur is reused by the next iteration`,
      right: `out = append(out, slices.Clone(cur))`,
      explanation: "Common in backtracking (subsets, permutations, paths) and when reading records into a reused `[]byte`. Every stored entry ends up showing the buffer's latest contents.",
    },
    {
      title: '"It works in my test"',
      wrong: `func tags(base []string) ([]string, []string) {
	return append(base, "x"), append(base, "y")
}
// test: tags([]string{"a"}) works (literal has cap == len)
// prod: base came from make(..., 0, 16): both results end in "y"`,
      right: `func tags(base []string) ([]string, []string) {
	base = slices.Clip(base)
	return append(base, "x"), append(base, "y")
}`,
      explanation: "Slice literals have `cap == len`, so `append` always allocates in small tests. Real inputs with spare capacity expose the bug. Test with `make([]T, n, bigger)` inputs too.",
    },
  ],
  bestPractices: [
    "Always write `s = append(s, ...)`, assigning to the same variable you appended to.",
    "When deriving several slices from one base, clip it first (`slices.Clip` or `s[:n:n]`).",
    "Clone reused buffers before storing them.",
    "Write tests whose inputs have spare capacity; literals hide aliasing bugs.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'What does this print?',
      code: `package main

import "fmt"

func main() {
	s := make([]int, 1, 3)
	a := append(s, 10)
	b := append(s, 20)
	c := append(a, 30)
	d := append(c, 40)
	d[0] = 7
	fmt.Println(a, b, c, d)
}`,
      answer: '[0 20] [0 20] [0 20 30] [7 20 30 40]',
      explanation: "`a` and `b` both write index 1 of the cap-3 array; `b`'s 20 wins. `c` fills index 2 (still in place, cap 3). `d` needs a fourth slot, so it gets a new array; `d[0] = 7` affects only `d`.",
    },
    {
      kind: 'mcq',
      prompt: 'After `t := append(s, v)`, which statement is always true?',
      options: [
        '`t` and `s` share the same backing array',
        '`t` and `s` never share memory',
        '`len(t) == len(s)+1` and `s` itself is unchanged; sharing depends on `cap(s)`',
        '`s` now has length `len(s)+1`',
      ],
      answer: 2,
      explanation: "`append` returns a new header; the input header can't change. Whether they share depends on whether `s` had spare capacity.",
    },
    {
      kind: 'findbug',
      prompt: 'This collects every prefix of `words`, but after the loop all stored prefixes start with "Z". Click the line to fix.',
      code: `func prefixes(words []string) [][]string {
	var out [][]string
	cur := make([]string, 0, len(words))
	for _, w := range words {
		cur = append(cur, w)
		out = append(out, cur)
	}
	cur[0] = "Z"
	return out
}`,
      bugLines: [6],
      explanation: "Every stored entry is a header into `cur`'s single array, so the later `cur[0] = \"Z\"` shows up in all of them. Store `slices.Clone(cur)`.",
    },
  ],
  exercises: [
    {
      id: 'l2-append-aliasing-ex1',
      title: 'Fix the subsets generator',
      kind: 'debug',
      difficulty: 'medium',
      prompt: md(
        "`Subsets(nums)` should return every subset, in the order the recursion finds them. For `[1 2 3]` that is:",
        fence(`[[] [3] [2] [2 3] [1] [1 3] [1 2] [1 2 3]]`, 'text'),
        "The starter returns duplicates and missing subsets because the stored slices alias the shared `cur` buffer. Fix it with a one-line change.",
      ),
      starter: `package main

import "fmt"

// Subsets returns all subsets of nums.
func Subsets(nums []int) [][]int {
	var out [][]int
	var cur []int
	var walk func(i int)
	walk = func(i int) {
		if i == len(nums) {
			out = append(out, cur)
			return
		}
		walk(i + 1) // skip nums[i]
		cur = append(cur, nums[i])
		walk(i + 1) // take nums[i]
		cur = cur[:len(cur)-1]
	}
	walk(0)
	return out
}

func main() {
	fmt.Println(Subsets([]int{1, 2, 3}))
}`,
      solution: `package main

import (
	"fmt"
	"slices"
)

// Subsets returns all subsets of nums.
func Subsets(nums []int) [][]int {
	var out [][]int
	var cur []int
	var walk func(i int)
	walk = func(i int) {
		if i == len(nums) {
			out = append(out, slices.Clone(cur))
			return
		}
		walk(i + 1) // skip nums[i]
		cur = append(cur, nums[i])
		walk(i + 1) // take nums[i]
		cur = cur[:len(cur)-1]
	}
	walk(0)
	return out
}

func main() {
	fmt.Println(Subsets([]int{1, 2, 3}))
}`,
      hints: [
        "`cur` is one buffer that the recursion keeps changing.",
        "When a subset is complete, store a snapshot rather than `cur` itself.",
        "`slices.Clone(cur)` (import `slices`). An empty subset prints as `[]` either way.",
      ],
      check: { type: 'output', expected: '[[] [3] [2] [2 3] [1] [1 3] [1 2] [1 2 3]]' },
      expectedOutputDescription: 'Prints `[[] [3] [2] [2 3] [1] [1 3] [1 2] [1 2 3]]`.',
    },
  ],
  summary: [
    '`append` writes in place when there is spare capacity and allocates otherwise; the result looks the same either way.',
    'Two appends to one base with spare capacity overwrite each other.',
    'Storing a reused buffer stores a view, not a snapshot; clone it.',
    'Fixes: `s = append(s, ...)`, clip the base, or clone.',
    'Literals have cap == len, so tests with literals can hide aliasing bugs.',
  ],
  furtherReading: [
    { title: 'Language spec: Appending to and copying slices', url: 'https://go.dev/ref/spec#Appending_and_copying_slices', kind: 'spec' },
    { title: 'Arrays, slices (and strings): The mechanics of append', url: 'https://go.dev/blog/slices', kind: 'blog' },
    { title: 'slices.Clip', url: 'https://pkg.go.dev/slices#Clip', kind: 'package' },
    { title: 'slices.Clone', url: 'https://pkg.go.dev/slices#Clone', kind: 'package' },
  ],
  thinking: {
    model:
      'Treat `append` as a function that may or may not hand you back the same array, and you are not told which. Any code whose correctness depends on that hidden answer is a bug waiting for a different capacity.',
    questions: [
      'After this `append`, is anyone still using the input slice?',
      'Does the base slice have spare capacity (len < cap), so the write lands in a shared array?',
      'Am I appending to the same base twice, for example in two branches or two recursion levels?',
      'Am I storing a slice that the loop will keep writing into?',
      'Would this still be correct if cap were larger, or smaller, than in my test?',
    ],
    approach: [
      'Draw each slice header as (pointer, len, cap) and mark which headers point at the same array.',
      'For every `append`, check len against cap to see whether it writes in place or reallocates.',
      'Walk both cases: if the code is only correct in one of them, it is wrong.',
      'Pick a fix: assign back to the same variable, clip the base with `s[:len(s):len(s)]` or `slices.Clip`, or `slices.Clone` before storing.',
      'Write a test whose base slice has extra capacity (built with `make`), since literals have cap == len and hide the bug.',
    ],
    rulesOfThumb: [
      'Always write `s = append(s, ...)`; reading the old `s` after appending is a smell.',
      'If you store a slice into a result, map or channel while still reusing the buffer, store a clone.',
      'In backtracking code that collects paths, clone the path when you record it.',
      'Clipping the base is the cheapest fix when many callers append to one shared prefix.',
    ],
    misconceptions: [
      {
        myth: '`append` always makes a copy, so the original slice is safe.',
        reality: 'With spare capacity it writes into the existing array, and the old slice and the new one share memory.',
      },
      {
        myth: 'If the tests pass, the aliasing is fine.',
        reality: 'Whether the bug appears depends on capacity, which differs between literals in tests and slices grown in production.',
      },
    ],
    models: ['run-it-in-your-head', 'where-is-the-state', 'predict-then-check'],
  },
}
