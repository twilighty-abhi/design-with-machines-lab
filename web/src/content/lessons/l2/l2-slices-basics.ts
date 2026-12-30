import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md.ts'

export const lesson: Lesson = {
  id: 'l2-slices-basics',
  moduleId: 'l2-m02-slices',
  title: 'Slices: dynamic views over arrays',
  minutes: 25,
  glossary: ['slice', 'array', 'backing-array', 'len-and-cap', 'append', 'make'],
  objectives: [
    'Explain the difference between an array type like `[5]int` and a slice type like `[]int`',
    'Create slices with literals, `make`, and slice expressions `a[low:high]`',
    'Tell a nil slice from an empty slice and know when the difference matters',
    'Predict when two slices share elements',
  ],
  skills: ['data-structures', 'fundamentals'],
  intro: md(
    "Go has two sequence types. An **array** `[5]int` has a fixed length that is part of its type, and it is a plain value: assigning or passing it copies all five elements. A **slice** `[]int` has no length in its type; it is a small descriptor that *refers to* a run of elements stored in an array somewhere else.",
    "Why both? Arrays give Go predictable, allocation-free memory layout (a `[16]byte` hash is just 16 bytes inline). But fixed lengths are useless for most data, and copying whole arrays on every call is expensive. Slices solve both problems: variable length, cheap to pass, and they still index straight into contiguous memory with bounds checks.",
    "In everyday Go you will write slices almost everywhere and arrays rarely. This lesson covers creating and slicing them; [Slice internals](/lesson/l2-slices-internals) opens the hood on `len`, `cap`, `append` and `copy`.",
  ),
  analogy: md(
    "An array is a row of numbered lockers bolted to the floor. A slice is a sticky note that says *\"lockers 2 through 4\"*. You can hand out many sticky notes for the same row; whoever opens locker 2 through any note sees the same contents. Photocopying the sticky note does not copy the lockers.",
  ),
  visual: {
    spec: {
      kind: 'slice',
      props: {
        initial: [10, 20, 30, 40, 50],
        script: ['t := s[1:4]', 't[0] = 99', 'u := s[0:2]', 'u[1] = 7'],
      },
    },
    caption: md(
      "Step through the script. `t := s[1:4]` does not copy anything: `t` points at element 1 of the same backing array, with `len(t) == 3` and `cap(t) == 4` (room up to the end of the array). Writing `t[0] = 99` changes what `s[1]` sees, and `u[1] = 7` hits the very same element again. Every slice here is a window onto one array.",
    ),
  },
  internals: md(
    "### Spec guarantee",
    "- An array type includes its length: `[3]int` and `[4]int` are different, incompatible types. Arrays are values; assignment copies every element.\n- A slice is a descriptor for a contiguous segment of an *underlying array*. Slicing (`a[low:high]`) never copies elements: the result shares the underlying array with the operand.\n- For `a[low:high]`, `len = high - low` and indexes must satisfy `0 <= low <= high <= cap(a)`. Omitted `low` defaults to 0, omitted `high` to `len(a)`.\n- The zero value of a slice type is `nil`: length 0, capacity 0, no underlying array. Slices can only be compared to `nil` with `==`.\n- `make([]T, len, cap)` allocates a new zeroed underlying array and returns a slice of it.",
    "### gc implementation detail",
    "In the gc compiler a slice value is a three-word header: a pointer to the first element it can see, the length, and the capacity (24 bytes on 64-bit platforms). That is why passing a slice to a function is cheap no matter how many elements it covers. Whether the backing array lives on the stack or the heap is decided by escape analysis, not by how you created it.",
  ),
  deepDive: md(
    "### Arrays still have real uses",
    "Arrays shine where the size is part of the meaning: `[32]byte` from `crypto/sha256.Sum256`, `[4]byte` for an IPv4 address, composite map keys such as `[2]int` grid coordinates. [When arrays are the right tool](/lesson/l2-arrays-when) covers these cases.",
    "### `[]T{}` versus `nil` in practice",
    "Most of the standard library treats nil and empty slices identically: `len`, `range`, `append` all work on nil. The difference shows up when something inspects nil-ness: `encoding/json` encodes a nil slice as `null` and an empty slice as `[]`, and `reflect.DeepEqual(nilSlice, []int{})` is `false`. Return nil for \"no results\" unless an API contract says otherwise.",
  ),
  example: {
    runnable: true,
    code: `package main

import "fmt"

func main() {
	arr := [5]int{10, 20, 30, 40, 50}
	s := arr[1:4]
	fmt.Println(s, len(s), cap(s))

	s[0] = 99
	fmt.Println(arr)

	copyOfArr := arr
	copyOfArr[0] = -1
	fmt.Println(arr[0], copyOfArr[0])

	var nilSlice []int
	empty := []int{}
	fmt.Println(nilSlice == nil, empty == nil, len(nilSlice), len(empty))

	buf := make([]string, 2, 5)
	buf[1] = "b"
	fmt.Printf("%q len=%d cap=%d\\n", buf, len(buf), cap(buf))

	primes := []int{2, 3, 5, 7, 11}
	fmt.Println(primes[:2], primes[3:], primes[1:3])
}`,
    expectedOutput: `[20 30 40] 3 4
[10 99 30 40 50]
10 -1
true false 0 0
["" "b"] len=2 cap=5
[2 3] [7 11] [3 5]`,
  },
  walkthrough: [
    { lines: [6, 8], text: "`arr` is an array: five ints stored inline. `arr[1:4]` makes a slice covering indexes 1, 2, 3, so `len(s)` is 3. Its capacity runs from index 1 to the end of `arr`, so `cap(s)` is 4." },
    { lines: [10, 11], text: "`s[0]` *is* `arr[1]`; there is only one copy of the data. Writing through the slice changes the array." },
    { lines: [13, 15], text: "Assigning an array copies it. `copyOfArr` is an independent `[5]int`, so changing it leaves `arr[0]` at 10. (Assigning a *slice* would copy only the header and keep sharing.)" },
    { lines: [17, 19], text: "`var nilSlice []int` is the zero value: nil, len 0. `[]int{}` is an empty but non-nil slice. Both have length 0 and both can be ranged over and appended to." },
    { lines: [21, 23], text: "`make([]string, 2, 5)` allocates a 5-element backing array of zero values (`\"\"`) and returns a slice of length 2 over it. Only indexes 0 and 1 are accessible; `%q` shows the empty string at index 0." },
    { lines: [25, 26], text: "A slice literal creates the backing array for you. Slice expressions can omit bounds: `[:2]` means `[0:2]` and `[3:]` means `[3:len]`." },
  ],
  mistakes: [
    {
      title: 'Indexing beyond len after make([]T, 0, n)',
      wrong: `out := make([]int, 0, 5)
out[0] = 1 // capacity is 5, but length is 0`,
      right: `out := make([]int, 0, 5)
out = append(out, 1) // grows the length
// or: out := make([]int, 5); out[0] = 1`,
      explanation: md(
        "Indexing is bounded by **length**, not capacity. Capacity is just reserved room for future `append`s. The program compiles and then panics:",
        fence(`panic: runtime error: index out of range [0] with length 0`, 'text'),
      ),
    },
    {
      title: 'make with a length, then append',
      wrong: `s := make([]int, 3)
s = append(s, 1)
fmt.Println(s) // [0 0 0 1]`,
      right: `s := make([]int, 0, 3) // length 0, room for 3
s = append(s, 1)
fmt.Println(s) // [1]`,
      explanation: "`make([]int, 3)` already contains three zeros; `append` adds *after* them. Decide up front: either `make([]T, n)` and assign by index, or `make([]T, 0, n)` and `append`. Mixing the two is a very common source of mysterious leading zero values.",
    },
    {
      title: 'Comparing slices with ==',
      wrong: `a := []int{1, 2}
b := []int{1, 2}
fmt.Println(a == b)`,
      right: `fmt.Println(slices.Equal(a, b)) // true (package slices, Go 1.21)`,
      explanation: md(
        "Slices are deliberately not comparable (should `==` compare headers or elements?). The compiler rejects it:",
        fence(`./main.go:8:14: invalid operation: a == b (slice can only be compared to nil)`, 'text'),
        "Use `slices.Equal` for element-wise comparison.",
      ),
    },
    {
      title: 'Expecting arrays of different lengths to be interchangeable',
      wrong: `var a [3]int
var b [4]int = a`,
      right: `a := []int{0, 0, 0}
var b []int = a // slices of any length share one type`,
      explanation: md(
        "The length is part of an array's type, so `[3]int` and `[4]int` are unrelated types:",
        fence(`./main.go:7:17: cannot use a (variable of type [3]int) as [4]int value in variable declaration`, 'text'),
        "If the length varies at run time, you want a slice.",
      ),
    },
  ],
  bestPractices: [
    "Default to slices (`[]T`) for sequences; reach for arrays only when the fixed size is part of the meaning (hashes, coordinates, small lookup tables).",
    "When you know roughly how many elements you will add, preallocate: `make([]T, 0, n)` plus `append`. It avoids repeated reallocation without changing behavior.",
    "Treat nil and empty slices the same in your own code (`len(s) == 0`, not `s == nil`), and return `nil` for \"nothing\" unless a format such as JSON needs `[]`.",
    "Remember that `s[a:b]` shares memory. If the caller must not see your writes, copy first (`slices.Clone`, Go 1.21).",
    "Use the `slices` package (`slices.Equal`, `slices.Contains`, `slices.Index`, `slices.Sort`) instead of hand-written loops for common operations.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'Arrays copy, slices share. What does this print?',
      code: `package main

import "fmt"

func main() {
	a := [3]int{1, 2, 3}
	b := a
	b[0] = 9
	s := a[:]
	t := s
	t[1] = 8
	fmt.Println(a, b, s)
}`,
      answer: '[1 8 3] [9 2 3] [1 8 3]',
      explanation: "`b := a` copies the array, so `b[0] = 9` only touches `b`. `s := a[:]` is a slice over `a`, and `t := s` copies only the slice header, so `t[1] = 8` writes into `a` itself, which `s` also sees.",
    },
    {
      kind: 'mcq',
      prompt: 'Which statement about `var x []int` and `y := []int{}` is true?',
      options: [
        'Both have length 0 and both can be ranged over and passed to append',
        'Only y can be passed to append; appending to x panics',
        'x == y compiles and is true',
        'x has capacity 0 but y has capacity 1',
      ],
      answer: 0,
      explanation: "A nil slice behaves like an empty slice for `len`, `cap`, `range` and `append`. The only difference is `x == nil` is true and `y == nil` is false. `x == y` does not compile (slices compare only to nil), and both capacities are 0.",
    },
    {
      kind: 'findbug',
      prompt: 'This function panics on the first iteration. Click the line that causes the panic.',
      code: `func squares(n int) []int {
	out := make([]int, 0, n)
	for i := 0; i < n; i++ {
		out[i] = i * i
	}
	return out
}`,
      bugLines: [4],
      explanation: "`out` has length 0, so `out[0]` is out of range even though capacity is `n`: `index out of range [0] with length 0`. Either `append(out, i*i)` or create it with `make([]int, n)`.",
    },
    {
      kind: 'mcq',
      prompt: 'Given `arr := [6]int{}` and `s := arr[2:4]`, what are `len(s)` and `cap(s)`?',
      options: ['len 2, cap 2', 'len 2, cap 4', 'len 4, cap 6', 'len 2, cap 6'],
      answer: 1,
      explanation: "`len = high - low = 4 - 2 = 2`. Capacity counts from `low` to the end of the underlying array: `6 - 2 = 4`.",
    },
  ],
  exercises: [
    {
      id: 'l2-slices-basics-ex1',
      title: 'Chunk a slice',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Implement `Chunk(s []int, size int) [][]int` that splits `s` into consecutive pieces of at most `size` elements, using slice expressions (no element copying needed).",
        "- `Chunk([]int{1, 2, 3, 4, 5}, 2)` → `[[1 2] [3 4] [5]]`\n- `Chunk([]int{1, 2}, 5)` → `[[1 2]]`\n- `Chunk(nil, 3)` → a result of length 0\n\nYou may assume `size >= 1`.",
      ),
      starter: `package main

import "fmt"

// Chunk splits s into consecutive sub-slices of at most size elements.
func Chunk(s []int, size int) [][]int {
	// TODO: loop while s is longer than size, slicing off the front each time.
	return nil
}

func main() {
	fmt.Println(Chunk([]int{1, 2, 3, 4, 5}, 2))
}`,
      solution: `package main

import "fmt"

// Chunk splits s into consecutive sub-slices of at most size elements.
func Chunk(s []int, size int) [][]int {
	var chunks [][]int
	for len(s) > size {
		// s[:size:size] caps each chunk so appending to it can never
		// overwrite the next chunk (the full slice expression, covered
		// in the reslicing lesson).
		chunks = append(chunks, s[:size:size])
		s = s[size:]
	}
	if len(s) > 0 {
		chunks = append(chunks, s)
	}
	return chunks
}

func main() {
	fmt.Println(Chunk([]int{1, 2, 3, 4, 5}, 2))
}`,
      hints: [
        "Keep a result `var chunks [][]int` and append `s[:size]` to it while `len(s) > size`.",
        "After taking a chunk, move the window forward with `s = s[size:]`.",
        "When the loop ends, whatever is left in `s` (if non-empty) is the final, shorter chunk.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"fmt"
	"testing"
)

func TestChunk(t *testing.T) {
	cases := []struct {
		in   []int
		size int
		want string
	}{
		{[]int{1, 2, 3, 4, 5}, 2, "[[1 2] [3 4] [5]]"},
		{[]int{1, 2}, 5, "[[1 2]]"},
		{[]int{1, 2, 3}, 1, "[[1] [2] [3]]"},
		{[]int{1, 2, 3, 4}, 2, "[[1 2] [3 4]]"},
	}
	for _, c := range cases {
		if got := fmt.Sprint(Chunk(c.in, c.size)); got != c.want {
			t.Errorf("Chunk(%v, %d) = %s, want %s", c.in, c.size, got, c.want)
		}
	}
	if got := Chunk(nil, 3); len(got) != 0 {
		t.Errorf("Chunk(nil, 3) = %v, want empty", got)
	}
}`,
      },
      expectedOutputDescription: 'All `TestChunk` cases pass.',
    },
  ],
  summary: [
    'Arrays have a fixed length that is part of their type and are copied on assignment.',
    'A slice is a (pointer, length, capacity) view onto an underlying array; slicing shares memory, it never copies.',
    'Indexing is bounded by len; capacity is room reserved for append.',
    'A nil slice and an empty slice both have length 0; prefer len(s) == 0 checks.',
    'Slices compare only to nil; use slices.Equal for contents.',
  ],
  furtherReading: [
    { title: 'Go Slices: usage and internals', url: 'https://go.dev/blog/slices-intro', kind: 'blog' },
    { title: 'Language spec: Slice types', url: 'https://go.dev/ref/spec#Slice_types', kind: 'spec' },
    { title: 'Language spec: Slice expressions', url: 'https://go.dev/ref/spec#Slice_expressions', kind: 'spec' },
    { title: 'Effective Go: Slices', url: 'https://go.dev/doc/effective_go#slices', kind: 'official' },
    { title: 'Package slices', url: 'https://pkg.go.dev/slices', kind: 'package' },
  ],
  thinking: {
    model: 'A slice is a small window (pointer, length, capacity) onto an array that may be shared. Every question about slices is a question about who else is looking through a window onto the same array.',
    questions: [
      'Is this a fixed-size array (`[N]T`) or a slice (`[]T`)?',
      'Where did this slice come from: a literal, `make`, or slicing something else?',
      'Who else holds a window onto the same backing array?',
      'Am I indexing within `len`, or confusing length with capacity?',
    ],
    approach: [
      'Draw the backing array as boxes and each slice as a bracket over some of them.',
      'For each slicing expression, move the bracket; nothing is copied.',
      'For each write, ask which brackets cover that box; all of them see the change.',
      'Check emptiness with `len(s) == 0`, which works for nil and empty slices alike.',
    ],
    rulesOfThumb: [
      'Use slices for almost everything; arrays are for sizes that are part of the meaning.',
      '`make([]T, 0, n)` plus append, or `make([]T, n)` plus index writes; mixing the two leaves zeros at the front.',
      'Compare contents with `slices.Equal`; `==` works only against nil.',
    ],
    misconceptions: [
      {
        myth: 'Slicing creates a new copy of the data.',
        reality: 'Slicing creates a new header over the same array; writes through one slice show up in the other.',
      },
    ],
    models: ['where-is-the-state', 'run-it-in-your-head'],
  },
}
