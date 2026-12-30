import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md.ts'

const traceCode = `package main

import "fmt"

func modify(s []int) {
	s[0] = 99
	s = append(s, 4)
	s[1] = 77
}

func main() {
	s := make([]int, 3, 4)
	modify(s)
	fmt.Println(s, len(s), s[:4])
}`

const arr = (vals: string[], changed: number[] = []) => ({
  id: 'arr',
  label: '[4]int (backing array)',
  fields: vals.map((v, i) => ({ name: String(i), type: 'int', value: v, changed: changed.includes(i) || undefined })),
})

export const lesson: Lesson = {
  id: 'l2-slices-functions',
  moduleId: 'l2-m03-slice-internals',
  title: 'Passing slices to functions',
  minutes: 12,
  glossary: ['slice', 'backing-array', 'append', 'slice-aliasing', 'pass-by-value', 'full-slice-expression'],
  objectives: [
    'Explain that a slice argument is a copied header sharing the caller\'s backing array',
    'Predict which callee changes the caller sees: element writes yes, length changes no',
    'Spot hidden writes into the caller\'s spare capacity',
    'Choose an API shape: return the slice, take a pointer receiver on a named slice type, or clone at the boundary',
  ],
  skills: ['data-structures', 'fundamentals'],
  intro: md(
    "Go passes everything by value, and a slice value is its **header**: pointer, length, capacity. So a function that receives `[]int` gets its own copy of those three words, but the pointer inside still leads to the **caller's** backing array.",
    "That split explains every slice-parameter surprise. Writing `s[i] = x` goes through the shared pointer, so the caller sees it. Changing `s` itself (with `append`, or `s = s[1:]`) only updates the callee's private header; the caller's length never moves.",
    "This is why `append` is a function that *returns* a slice, and why idiomatic Go APIs that grow a slice return it too: `s = add(s, v)`.",
  ),
  analogy: md(
    "Passing a slice is like giving a colleague a photocopy of your shelf label (\"shelf 3, books 1–5, room for 8\"). They can walk to shelf 3 and swap books around, and you will see that. But if they cross out \"1–5\" on **their** copy and write \"1–6\", your label still says \"1–5\". Worse, the sixth book they put on the shelf is now sitting in the space *you* thought was empty.",
  ),
  visual: {
    spec: {
      kind: 'exec',
      props: {
        title: 'A callee shares elements, not length',
        code: traceCode,
        steps: [
          {
            line: 12,
            note: '`make([]int, 3, 4)`: length 3, capacity 4. One spare slot.',
            frames: [{ func: 'main', vars: [{ name: 's', type: '[]int', value: '[0 0 0] (len 3, cap 4)', pointsTo: 'arr', changed: true }] }],
            heap: [arr(['0', '0', '0', '0'])],
          },
          {
            line: 5,
            note: 'Calling `modify(s)` copies the **header**. Both headers point at the same array.',
            frames: [
              { func: 'main', vars: [{ name: 's', type: '[]int', value: '[0 0 0] (len 3, cap 4)', pointsTo: 'arr' }] },
              { func: 'modify', vars: [{ name: 's', type: '[]int', value: '[0 0 0] (len 3, cap 4)', pointsTo: 'arr', changed: true }] },
            ],
            heap: [arr(['0', '0', '0', '0'])],
          },
          {
            line: 6,
            note: '`s[0] = 99` writes through the shared pointer. The caller will see it.',
            frames: [
              { func: 'main', vars: [{ name: 's', type: '[]int', value: '[99 0 0] (len 3, cap 4)', pointsTo: 'arr', changed: true }] },
              { func: 'modify', vars: [{ name: 's', type: '[]int', value: '[99 0 0] (len 3, cap 4)', pointsTo: 'arr' }] },
            ],
            heap: [arr(['99', '0', '0', '0'], [0])],
          },
          {
            line: 7,
            note: 'There is spare capacity, so `append` writes 4 into slot 3 **of the shared array** and returns a header with len 4. Only the callee\'s `s` gets that header.',
            frames: [
              { func: 'main', vars: [{ name: 's', type: '[]int', value: '[99 0 0] (len 3, cap 4)', pointsTo: 'arr' }] },
              { func: 'modify', vars: [{ name: 's', type: '[]int', value: '[99 0 0 4] (len 4, cap 4)', pointsTo: 'arr', changed: true }] },
            ],
            heap: [arr(['99', '0', '0', '4'], [3])],
          },
          {
            line: 8,
            note: '`s[1] = 77` still targets the shared array: visible to the caller.',
            frames: [
              { func: 'main', vars: [{ name: 's', type: '[]int', value: '[99 77 0] (len 3, cap 4)', pointsTo: 'arr', changed: true }] },
              { func: 'modify', vars: [{ name: 's', type: '[]int', value: '[99 77 0 4] (len 4, cap 4)', pointsTo: 'arr' }] },
            ],
            heap: [arr(['99', '77', '0', '4'], [1])],
          },
          {
            line: 13,
            note: 'Back in `main`: the header is unchanged (len 3), but the elements changed. The 4 is hidden beyond `len`.',
            frames: [{ func: 'main', vars: [{ name: 's', type: '[]int', value: '[99 77 0] (len 3, cap 4)', pointsTo: 'arr' }] }],
            heap: [arr(['99', '77', '0', '4'])],
          },
          {
            line: 14,
            note: 'Reslicing up to the capacity, `s[:4]`, reveals the value the callee appended.',
            frames: [{ func: 'main', vars: [{ name: 's', type: '[]int', value: '[99 77 0] (len 3, cap 4)', pointsTo: 'arr' }] }],
            heap: [arr(['99', '77', '0', '4'])],
            output: '[99 77 0] 3 [99 77 0 4]\n',
          },
        ],
      },
    },
    caption: md(
      "Two headers, one array. Element writes travel through the shared pointer; the callee's new length dies with its frame. If `append` had needed to grow (no spare capacity), the callee's later `s[1] = 77` would have gone to a **new** array and the caller would not have seen it either. The backing array is drawn on the heap as a model.",
    ),
  },
  internals: md(
    "### Spec guarantees",
    "- Function arguments are passed by value. For a slice, the value is the descriptor (pointer, length, capacity); elements are not copied.\n- Elements of a slice are addressable variables in the underlying array, so `s[i] = x` in any function holding a slice of that array changes them for everyone.\n- `append` writes into the existing underlying array when capacity allows, and otherwise allocates a new one. Either way it returns a new slice value; it never modifies the length of the slice you passed in.",
    "### gc implementation detail",
    "The header is three machine words (24 bytes on 64-bit), passed in registers on amd64 and arm64. Passing `[]T` costs the same whether it covers 3 elements or 3 million. Taking `*[]T` instead adds an indirection and usually forces the header itself into memory, so it is not a performance win.",
  ),
  deepDive: md(
    "### Three API shapes",
    "1. **Return the slice** (the `append` convention): `func add(s []T, v T) []T`. Callers write `s = add(s, v)`. Best default.\n2. **Pointer receiver on a named slice type**, when the slice *is* the object: `type Stack []int; func (st *Stack) Push(v int) { *st = append(*st, v) }`.\n3. **Plain `*[]T` parameter**: legal but unusual; prefer 1 or 2.",
    "### In-place filtering",
    "A classic idiom reuses the input's backing array to avoid allocation. It is only safe when the caller no longer needs the original contents:",
    fence(`func evens(s []int) []int {
	out := s[:0] // len 0, same array, full capacity
	for _, v := range s {
		if v%2 == 0 {
			out = append(out, v) // never overtakes the read position
		}
	}
	return out
}`),
    "`slices.DeleteFunc` does the same thing and also zeroes the leftover tail.",
    "### Ownership at boundaries",
    "If a function **keeps** a slice it was given (stores it in a struct, sends it to a goroutine), the caller can still modify the elements later. Copy at the boundary with `slices.Clone` when that would be a problem, and document which side owns the data.",
  ),
  example: {
    runnable: true,
    code: `package main

import "fmt"

func double(s []int) {
	for i := range s {
		s[i] *= 2
	}
}

func addBroken(s []int, v int) {
	s = append(s, v)
}

func add(s []int, v int) []int {
	return append(s, v)
}

func evens(s []int) []int {
	out := s[:0]
	for _, v := range s {
		if v%2 == 0 {
			out = append(out, v)
		}
	}
	return out
}

type Stack []int

func (st *Stack) Push(v int) {
	*st = append(*st, v)
}

func main() {
	nums := []int{1, 2, 3}
	double(nums)
	fmt.Println(nums)

	addBroken(nums, 4)
	fmt.Println(nums, len(nums))

	nums = add(nums, 4)
	fmt.Println(nums, len(nums))

	data := []int{1, 2, 3, 4, 5, 6}
	data = evens(data)
	fmt.Println(data)

	var st Stack
	st.Push(1)
	st.Push(2)
	fmt.Println(st)
}`,
    expectedOutput: `[2 4 6]
[2 4 6] 3
[2 4 6 4] 4
[2 4 6]
[1 2]`,
  },
  walkthrough: [
    { lines: [36, 38], text: "`double` writes elements through its copy of the header. The writes land in `nums`'s backing array, so the caller sees `[2 4 6]`." },
    { lines: [11, 13], text: "`addBroken` appends to its own header and throws it away. Nothing the caller can observe changes." },
    { lines: [40, 41], text: "So `nums` is still length 3. (Here the literal had no spare capacity, so `append` even allocated a new array that was immediately garbage.)" },
    { lines: [15, 17], text: "`add` returns the new header; the caller stores it with `nums = add(nums, 4)`. This is the idiomatic shape." },
    { lines: [19, 27], text: "`evens` filters in place: `s[:0]` reuses the array, and each `append` writes at or behind the read position, so no unread element is overwritten." },
    { lines: [29, 33], text: "When the slice *is* the object, a named slice type with a pointer receiver lets `Push` update the caller's header through `*st`." },
    { lines: [50, 53], text: "`st.Push(1)` is shorthand for `(&st).Push(1)`, so both pushes are kept." },
  ],
  mistakes: [
    {
      title: 'Appending in a callee and expecting the caller to grow',
      wrong: `func addItem(cart []string, item string) {
	cart = append(cart, item)
}

addItem(cart, "apple") // cart unchanged`,
      right: `func addItem(cart []string, item string) []string {
	return append(cart, item)
}

cart = addItem(cart, "apple")`,
      explanation: "No compiler error and no vet warning: the callee's header is updated and discarded. Any function that changes a slice's length must return the slice (or work through a pointer).",
    },
    {
      title: 'A callee appending into the caller\'s spare capacity',
      wrong: `buf := make([]int, 0, 10)
buf = append(buf, 1)
log := withExtra(buf) // appends 2 into buf's array
buf = append(buf, 3)  // overwrites the 2 in log!`,
      right: `// callee side: never let append write into the caller's array
func withExtra(s []int) []int {
	return append(s[:len(s):len(s)], 2) // full slice expression: cap == len
}`,
      explanation: "When the caller's slice has spare capacity, a callee's `append` writes into memory the caller considers free. The two results then alias each other. Capping capacity with `s[:len(s):len(s)]` (or cloning) forces `append` to allocate. The full slice expression was introduced in [Slice internals](/lesson/l2-slices-internals); [Reslicing and the full slice expression](/lesson/l2-len-cap-reslicing) covers it in depth.",
    },
    {
      title: 'Storing a caller\'s slice without copying',
      wrong: `func NewRoster(names []string) *Roster {
	return &Roster{names: names} // shares the caller's array
}`,
      right: `func NewRoster(names []string) *Roster {
	return &Roster{names: slices.Clone(names)}
}`,
      explanation: "If the caller later writes `names[0] = \"x\"`, the roster changes too. When a function retains a slice beyond the call, copy it at the boundary (or document that ownership transfers).",
    },
  ],
  bestPractices: [
    "If a function changes a slice's length, return the new slice; follow `append`'s shape.",
    "Write elements in place freely, but document it (\"Sort sorts s in place\").",
    "Clone at API boundaries when you retain a slice or when the caller must not see your writes.",
    "Use a named slice type with pointer-receiver methods when the slice is the object (stacks, queues).",
    "Avoid `*[]T` parameters; they are rarely clearer than returning the slice.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'Same function, two slices with different capacities. What is printed?',
      code: `package main

import "fmt"

func f(s []int) {
	s = append(s, 100)
	s[0] = -1
}

func main() {
	a := []int{1, 2, 3}
	f(a)
	b := make([]int, 3, 10)
	f(b)
	fmt.Println(a, b, b[:4])
}`,
      answer: '[1 2 3] [-1 0 0] [-1 0 0 100]',
      explanation: "`a` has no spare capacity, so `append` allocates a new array and `s[0] = -1` writes there: `a` is untouched. `b` has room, so `append` writes 100 into `b`'s array and `s[0] = -1` hits the shared array. `b` still has length 3; `b[:4]` reveals the appended 100.",
    },
    {
      kind: 'mcq',
      prompt: 'A function receives `s []int` and runs `s = s[1:]`. What does the caller observe?',
      options: [
        'The caller\'s slice loses its first element',
        'Nothing; only the callee\'s copy of the header changed',
        'The first element is set to zero',
        'A compile error: cannot assign to a parameter',
      ],
      answer: 1,
      explanation: "Reslicing creates a new header and assigns it to the parameter, a local variable. The caller's header and the array contents are unchanged.",
    },
    {
      kind: 'findbug',
      prompt: '`main` prints `[]` instead of `[a b]`. Click the line that is the root cause.',
      code: `package main

import "fmt"

func collect(dst []string, items ...string) {
	for _, it := range items {
		dst = append(dst, it)
	}
}

func main() {
	var out []string
	collect(out, "a", "b")
	fmt.Println(out)
}`,
      bugLines: [5],
      explanation: "`collect` grows its own copy of the header and returns nothing. Change the signature to return `[]string` (and `return dst`), then call `out = collect(out, \"a\", \"b\")`.",
    },
  ],
  exercises: [
    {
      id: 'l2-slices-functions-ex1',
      title: 'Fix the shopping cart',
      kind: 'debug',
      difficulty: 'easy',
      prompt: md(
        "This program should print `[milk eggs bread] 3`, but the cart stays empty. Fix `addItems` so the caller sees the new items. Keep the variadic parameter.",
      ),
      starter: `package main

import "fmt"

func addItems(cart []string, items ...string) {
	cart = append(cart, items...)
}

func main() {
	var cart []string
	addItems(cart, "milk", "eggs")
	addItems(cart, "bread")
	fmt.Println(cart, len(cart))
}`,
      solution: `package main

import "fmt"

func addItems(cart []string, items ...string) []string {
	return append(cart, items...)
}

func main() {
	var cart []string
	cart = addItems(cart, "milk", "eggs")
	cart = addItems(cart, "bread")
	fmt.Println(cart, len(cart))
}`,
      hints: [
        "The callee's `append` result is assigned to its own parameter and lost.",
        "Return the new slice from `addItems`.",
        "In `main`, store the result: `cart = addItems(cart, ...)`.",
      ],
      check: { type: 'output', expected: '[milk eggs bread] 3' },
      expectedOutputDescription: 'Prints `[milk eggs bread] 3`.',
    },
    {
      id: 'l2-slices-functions-ex2',
      title: 'Filter in place',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement `KeepPositive(s []int) []int` that returns only the positive numbers, in order, **reusing `s`'s backing array** (no new allocation). The test checks that the result starts at the same address as `s`.",
        "This is safe here because the caller replaces its slice with the result: `s = KeepPositive(s)`.",
      ),
      starter: `package main

import "fmt"

// KeepPositive returns the positive elements of s, reusing s's backing array.
func KeepPositive(s []int) []int {
	// TODO: out := s[:0], then append the elements you keep.
	return nil
}

func main() {
	s := []int{3, -1, 0, 7, -5, 2}
	s = KeepPositive(s)
	fmt.Println(s)
}`,
      solution: `package main

import "fmt"

// KeepPositive returns the positive elements of s, reusing s's backing array.
func KeepPositive(s []int) []int {
	out := s[:0]
	for _, v := range s {
		if v > 0 {
			out = append(out, v)
		}
	}
	return out
}

func main() {
	s := []int{3, -1, 0, 7, -5, 2}
	s = KeepPositive(s)
	fmt.Println(s)
}`,
      hints: [
        "`s[:0]` has length 0 but the same pointer and capacity as `s`.",
        "Appending to it overwrites `s` from the front; the write position never passes the read position.",
        "Return `out`; the caller must use the returned length.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"slices"
	"testing"
)

func TestKeepPositive(t *testing.T) {
	s := []int{3, -1, 0, 7, -5, 2}
	got := KeepPositive(s)
	if !slices.Equal(got, []int{3, 7, 2}) {
		t.Fatalf("KeepPositive = %v, want [3 7 2]", got)
	}
	if &got[0] != &s[0] {
		t.Fatal("result should reuse the input's backing array")
	}
	if got := KeepPositive([]int{-1, -2}); len(got) != 0 {
		t.Fatalf("KeepPositive([-1 -2]) = %v, want empty", got)
	}
	if got := KeepPositive(nil); len(got) != 0 {
		t.Fatalf("KeepPositive(nil) = %v, want empty", got)
	}
}`,
      },
      expectedOutputDescription: '`TestKeepPositive` passes.',
    },
  ],
  summary: [
    'A slice argument is a copied header that shares the caller\'s backing array.',
    'Element writes are visible to the caller; length changes (append, reslicing) are not.',
    'A callee\'s append can silently write into the caller\'s spare capacity.',
    'Return the slice from functions that change its length; use pointer receivers on named slice types when the slice is the object.',
    'Clone at boundaries when you retain a slice or must not affect the caller.',
  ],
  furtherReading: [
    { title: 'Arrays, slices (and strings): The mechanics of append', url: 'https://go.dev/blog/slices', kind: 'blog' },
    { title: 'Go Slices: usage and internals', url: 'https://go.dev/blog/slices-intro', kind: 'blog' },
    { title: 'Language spec: Appending to and copying slices', url: 'https://go.dev/ref/spec#Appending_and_copying_slices', kind: 'spec' },
    { title: 'Go Wiki: SliceTricks', url: 'https://go.dev/wiki/SliceTricks', kind: 'official' },
  ],
  thinking: {
    model: 'When you pass a slice, the caller and callee each hold their own copy of the same header. They share the elements, so writes travel both ways, but each has a private length, so appends and reslices do not. The leftover capacity is a no-man\'s-land the callee can scribble on without the caller noticing.',
    questions: [
      'Does the callee only read, write elements, or change the length?',
      'If it changes the length, how does the caller get the new slice back?',
      'Does the caller\'s slice have spare capacity the callee could append into?',
      'Does the callee keep the slice after returning (store it in a struct, send it to a goroutine)?',
    ],
    approach: [
      'Write the API contract: does this function mutate, grow or retain its argument?',
      'If it grows or shrinks the slice, return the new slice (`s = f(s)`).',
      'If it retains the slice, clone at the boundary so later caller changes do not leak in.',
      'If the slice is the object (a named slice type), use pointer receivers for methods that change its length.',
    ],
    rulesOfThumb: [
      'Functions that change length return the slice, as `append` does.',
      'Clone when storing a caller\'s slice or handing it to another goroutine.',
      'Document "modifies its argument in place" in the doc comment when it does.',
    ],
    misconceptions: [
      {
        myth: 'Slices are passed by reference, so appends in the callee are visible to the caller.',
        reality: 'The header is passed by value; element writes are shared but a new length stays in the callee\'s copy.',
      },
    ],
    models: ['boundaries-and-contracts', 'where-is-the-state', 'run-it-in-your-head'],
  },
}
