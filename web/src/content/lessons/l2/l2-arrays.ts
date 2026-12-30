import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md.ts'

const traceCode = `package main

import "fmt"

func double(a [3]int) [3]int {
	for i := range a {
		a[i] *= 2
	}
	return a
}

func main() {
	a := [3]int{1, 2, 3}
	b := a
	b[0] = 100
	c := double(a)
	fmt.Println(a, b, c)
}`

const A = '0xc000016018'
const B = '0xc000016030'

export const lesson: Lesson = {
  id: 'l2-arrays',
  moduleId: 'l2-m01-arrays',
  title: 'Arrays: fixed-size values',
  minutes: 12,
  glossary: ['array', 'comparable', 'zero-value', 'pass-by-value', 'slice'],
  objectives: [
    'Declare arrays with `[N]T`, array literals, indexed literals and `[...]T`',
    'Explain why the length is part of the type, so `[3]int` and `[4]int` are different types',
    'Predict that assignment, argument passing and `range` copy the whole array',
    'Compare arrays with `==` and modify an array through a pointer `*[N]T`',
  ],
  skills: ['data-structures', 'fundamentals'],
  intro: md(
    "An **array** `[N]T` is a sequence of exactly `N` elements of type `T`, stored contiguously. The length is a compile-time constant and is **part of the type**: `[3]int` and `[4]int` are as different as `int` and `string`.",
    "Arrays in Go are **values**, not references. Assigning an array, passing it to a function or returning it copies every element. That is the opposite of C (where an array decays to a pointer) and of Java or Python (where arrays and lists are references).",
    "Why does Go have such a rigid type? Because it makes memory layout fully predictable: a `[16]byte` is exactly 16 bytes inline in its struct or stack frame, with no header and no separate allocation. Arrays are the building block that slices are made of; the next lessons show slices as views over arrays.",
  ),
  analogy: md(
    "An array is an egg carton: it has a fixed number of slots molded into it, and a 6-egg carton is a different product from a 12-egg carton. When you hand someone an array, you hand them a **new carton with copies of every egg**; whatever they do to their eggs does not affect yours.",
  ),
  visual: {
    spec: {
      kind: 'exec',
      props: {
        title: 'Arrays copy on assignment and on calls',
        code: traceCode,
        steps: [
          {
            line: 13,
            note: '`a` is a `[3]int`: three ints stored inline in `main`\'s frame. No header, no pointer.',
            frames: [{ func: 'main', vars: [{ name: 'a', type: '[3]int', value: '[1 2 3]', addr: A, changed: true }] }],
          },
          {
            line: 14,
            note: '`b := a` copies all three elements into a **new** array at a different address.',
            frames: [{ func: 'main', vars: [
              { name: 'a', type: '[3]int', value: '[1 2 3]', addr: A },
              { name: 'b', type: '[3]int', value: '[1 2 3]', addr: B, changed: true },
            ] }],
          },
          {
            line: 15,
            note: 'Writing `b[0]` changes only `b`. `a` is untouched.',
            frames: [{ func: 'main', vars: [
              { name: 'a', type: '[3]int', value: '[1 2 3]', addr: A },
              { name: 'b', type: '[3]int', value: '[100 2 3]', addr: B, changed: true },
            ] }],
          },
          {
            line: 5,
            note: 'Calling `double(a)` copies the array again: the parameter `a` is the callee\'s own `[3]int`.',
            frames: [
              { func: 'main', vars: [
                { name: 'a', type: '[3]int', value: '[1 2 3]', addr: A },
                { name: 'b', type: '[3]int', value: '[100 2 3]', addr: B },
              ] },
              { func: 'double', vars: [{ name: 'a', type: '[3]int', value: '[1 2 3]', addr: '0xc000016060', changed: true }] },
            ],
          },
          {
            line: 7,
            note: 'The loop doubles the **copy** in place.',
            frames: [
              { func: 'main', vars: [
                { name: 'a', type: '[3]int', value: '[1 2 3]', addr: A },
                { name: 'b', type: '[3]int', value: '[100 2 3]', addr: B },
              ] },
              { func: 'double', vars: [{ name: 'a', type: '[3]int', value: '[2 4 6]', addr: '0xc000016060', changed: true }] },
            ],
          },
          {
            line: 9,
            note: '`return a` copies the doubled array back to the caller...',
            frames: [
              { func: 'main', vars: [
                { name: 'a', type: '[3]int', value: '[1 2 3]', addr: A },
                { name: 'b', type: '[3]int', value: '[100 2 3]', addr: B },
              ] },
              { func: 'double', vars: [{ name: 'a', type: '[3]int', value: '[2 4 6]', addr: '0xc000016060' }] },
            ],
          },
          {
            line: 16,
            note: '...where it lands in `c`. The callee\'s frame is gone.',
            frames: [{ func: 'main', vars: [
              { name: 'a', type: '[3]int', value: '[1 2 3]', addr: A },
              { name: 'b', type: '[3]int', value: '[100 2 3]', addr: B },
              { name: 'c', type: '[3]int', value: '[2 4 6]', addr: '0xc000016048', changed: true },
            ] }],
          },
          {
            line: 17,
            note: 'Three independent arrays. The original `a` never changed.',
            frames: [{ func: 'main', vars: [
              { name: 'a', type: '[3]int', value: '[1 2 3]', addr: A },
              { name: 'b', type: '[3]int', value: '[100 2 3]', addr: B },
              { name: 'c', type: '[3]int', value: '[2 4 6]', addr: '0xc000016048' },
            ] }],
            output: '[1 2 3] [100 2 3] [2 4 6]\n',
          },
        ],
      },
    },
    caption: md(
      "Every arrow you might expect is missing: there are no pointers here at all. Each variable owns its own three ints, so `b := a` and `double(a)` each produce an independent copy. Addresses are illustrative.",
    ),
  },
  internals: md(
    "### Spec guarantees",
    "- The length is part of the array type and must be a non-negative **constant** expression. `[3]int` and `[4]int` are distinct types; you cannot assign or convert between them.\n- An array is a value. Assignment, passing as an argument and returning all copy every element.\n- The zero value of `[N]T` is `N` zero values of `T`, so `var buf [4]int` is ready to use.\n- `len(a)` of an array is a compile-time constant. Constant indexes are bounds-checked at compile time; other indexes at run time (out of range panics).\n- Arrays are **comparable** with `==` and `!=` when the element type is comparable; they are equal when all elements are equal.\n- In `[...]T{...}` the compiler counts the elements for you; the result is still a fixed-length array.\n- `for i, v := range arr` evaluates `arr` once, before the loop: with a value variable, it iterates over a copy.",
    "### gc implementation detail",
    "An array has no header: a `[4]int` is exactly 32 bytes on 64-bit platforms, laid out inline wherever the variable lives (a stack frame, a struct, a heap object). Copying it is a plain memory copy, which is cheap for small arrays and expensive for big ones. Whether a local array lives on the stack or the heap is decided by escape analysis; very large arrays are typically heap-allocated.",
  ),
  deepDive: md(
    "### Pointer to array",
    "To let a function modify the caller's array without copying it, pass `*[N]T`. Indexing, `len` and `range` work directly on a pointer to an array, so the body reads like ordinary array code:",
    fence(`func reset(a *[5]int) {
	for i := range a { // range over *[5]int is allowed
		a[i] = 0 // same as (*a)[i] = 0
	}
}`),
    "In practice you would usually take a slice `a[:]` instead, which works for any length. The next lesson covers when the fixed-size array itself is what you want.",
    "### Multi-dimensional arrays",
    "`[2][3]int` is an array of two `[3]int` arrays, all stored contiguously: `[2][3]int{{1, 2, 3}, {4, 5, 6}}`. Every row has the same length, guaranteed by the type.",
  ),
  example: {
    runnable: true,
    code: `package main

import "fmt"

func main() {
	var zeros [4]int
	primes := [5]int{2, 3, 5, 7, 11}
	days := [...]string{"Mon", "Tue", "Wed"}
	sparse := [5]int{1: 10, 3: 30}
	fmt.Println(zeros, len(primes), len(days), sparse)
	fmt.Printf("%T %T\\n", primes, days)

	backup := primes
	primes[0] = 99
	fmt.Println(primes[0], backup[0])

	fmt.Println(backup == [5]int{2, 3, 5, 7, 11})

	sum := 0
	for _, p := range backup {
		sum += p
	}
	fmt.Println("sum:", sum)

	reset(&primes)
	fmt.Println(primes)
}

func reset(a *[5]int) {
	for i := range a {
		a[i] = 0
	}
}`,
    expectedOutput: `[0 0 0 0] 5 3 [0 10 0 30 0]
[5]int [3]string
99 2
true
sum: 28
[0 0 0 0 0]`,
  },
  walkthrough: [
    { lines: [6, 10], text: "Four ways to declare: the zero value (`[0 0 0 0]`), a full literal, `[...]` which counts the elements (3), and an **indexed literal** where `1: 10` sets index 1 and unlisted indexes stay zero." },
    { lines: [11, 11], text: "`%T` prints the type: the length really is part of it, `[5]int` and `[3]string`." },
    { lines: [13, 15], text: "`backup := primes` copies all five elements. Changing `primes[0]` afterwards leaves `backup[0]` at 2." },
    { lines: [17, 17], text: "Arrays of comparable elements compare element by element with `==`. You can compare against a literal of the same type." },
    { lines: [19, 23], text: "`range` over an array yields index and element. The total of 2+3+5+7+11 is 28." },
    { lines: [25, 32], text: "To modify the caller's array, pass a pointer `*[5]int`. Indexing and `range` work through the pointer, so `reset` zeroes `primes` itself." },
  ],
  mistakes: [
    {
      title: 'Using a variable as the length',
      wrong: `n := 3
var a [n]int`,
      right: `const n = 3
var a [n]int // constant length: fine

// length known only at run time? use a slice:
s := make([]int, size)`,
      explanation: md(
        "An array's length must be a constant because it is part of the type, and types are fixed at compile time:",
        fence(`./main.go:7:9: invalid array length n`, 'text'),
        "If the size comes from input or computation, you want a slice.",
      ),
    },
    {
      title: 'Expecting a function to modify an array argument',
      wrong: `func clear3(a [3]int) {
	a[0], a[1], a[2] = 0, 0, 0
}

clear3(arr) // arr is unchanged`,
      right: `func clear3(a *[3]int) {
	a[0], a[1], a[2] = 0, 0, 0
}

clear3(&arr)`,
      explanation: "No error, no warning: the function zeroes its own copy. Coming from C or Java this is the most surprising array behavior. Pass `*[N]T` (or a slice) when the callee must write to the caller's data, or return the new array.",
    },
    {
      title: 'Mixing array types of different lengths',
      wrong: `var b [3]int
var c [4]int = b`,
      right: `var b [3]int
var c [4]int
copy(c[:], b[:]) // copy element-wise through slices`,
      explanation: md(
        "There is no implicit conversion between lengths:",
        fence(`./main.go:10:17: cannot use b (variable of type [3]int) as [4]int value in variable declaration`, 'text'),
        "The same goes for passing a `[2]int` where `[]int` is expected: `cannot use d (variable of type [2]int) as []int value`. Slice the array with `d[:]` to get a `[]int`.",
      ),
    },
    {
      title: 'Constant index out of range',
      wrong: `var b [3]int
b[5] = 1`,
      right: `var b [3]int
b[2] = 1 // valid indexes are 0, 1, 2`,
      explanation: md(
        "With a constant index the compiler checks bounds for you:",
        fence(`./main.go:9:4: invalid argument: index 5 out of bounds [0:3]`, 'text'),
        "With a variable index the same mistake compiles and panics at run time with `index out of range [5] with length 3`.",
      ),
    },
  ],
  bestPractices: [
    "Use arrays when the size is a fixed fact of the problem (an RGB triple, a SHA-256 digest, a 3×3 board); use slices for everything else.",
    "Let `[...]T{...}` count elements for literal tables, so adding an entry never needs a length edit.",
    "Remember arrays copy. Pass `*[N]T` or a slice `a[:]` for large arrays or when the callee must modify them.",
    "Prefer `==` over hand-written loops to compare arrays; it is clear and the compiler generates efficient code.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: '`range` evaluates the array once, before the loop starts. What does this print?',
      code: `package main

import "fmt"

func main() {
	arr := [3]int{1, 2, 3}
	for i, v := range arr {
		arr[2] = 100
		if i == 2 {
			fmt.Println(v, arr[2])
		}
	}
}`,
      answer: '3 100',
      explanation: "With an element variable, `range arr` iterates over a **copy** of the array taken before the first iteration. The write to `arr[2]` changes the original, but `v` comes from the copy, so it is still 3.",
    },
    {
      kind: 'mcq',
      prompt: 'Which statement is true for `a := [...]int{4, 5, 6}`?',
      options: [
        '`a` is a slice whose length can grow with append',
        '`a` has type `[3]int`; `[...]` only asks the compiler to count the elements',
        '`a` has type `[...]int`, which accepts arrays of any length',
        'It does not compile; the length must be written explicitly',
      ],
      answer: 1,
      explanation: "`[...]` is shorthand in composite literals only. The resulting type is an ordinary fixed-length array, here `[3]int`. There is no \"any length\" array type.",
    },
    {
      kind: 'findbug',
      prompt: '`main` expects `scores` to be `[0 0 0]` after the call but it is unchanged. Click the line responsible.',
      code: `package main

import "fmt"

func resetAll(s [3]int) {
	for i := range s {
		s[i] = 0
	}
}

func main() {
	scores := [3]int{7, 8, 9}
	resetAll(scores)
	fmt.Println(scores)
}`,
      bugLines: [5],
      explanation: "The parameter type `[3]int` is a value: the function receives and zeroes a copy. Declare it as `s *[3]int` and call `resetAll(&scores)`.",
    },
    {
      kind: 'mcq',
      prompt: 'Which of these compiles?',
      options: [
        '`var x [2]int; var y [3]int; fmt.Println(x == y)`',
        '`var x [2][]int; fmt.Println(x == x)`',
        '`var x, y [2]string; fmt.Println(x == y)`',
        '`n := 2; var x [n]int`',
      ],
      answer: 2,
      explanation: "`[2]string` has comparable elements, so `==` works. Different lengths are different types (option 1), `[]int` elements are not comparable (option 2), and a length must be constant (option 4).",
    },
  ],
  exercises: [
    {
      id: 'l2-arrays-ex1',
      title: 'Reverse a fixed-size array',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Implement `Reverse(a [5]int) [5]int` that returns the elements in reverse order.",
        "Because arrays are values, `a` is already your private copy: you can swap in place and return it, and the caller's array is guaranteed to be unchanged. The test checks both.",
      ),
      starter: `package main

import "fmt"

// Reverse returns a with its elements in reverse order.
func Reverse(a [5]int) [5]int {
	// TODO: swap a[i] and a[len(a)-1-i] for the first half.
	return [5]int{}
}

func main() {
	orig := [5]int{1, 2, 3, 4, 5}
	fmt.Println(Reverse(orig), orig)
}`,
      solution: `package main

import "fmt"

// Reverse returns a with its elements in reverse order.
func Reverse(a [5]int) [5]int {
	for i, j := 0, len(a)-1; i < j; i, j = i+1, j-1 {
		a[i], a[j] = a[j], a[i]
	}
	return a
}

func main() {
	orig := [5]int{1, 2, 3, 4, 5}
	fmt.Println(Reverse(orig), orig)
}`,
      hints: [
        "Use two indexes, `i` from the front and `j` from the back, and stop when they meet.",
        "Go's tuple assignment swaps without a temporary: `a[i], a[j] = a[j], a[i]`.",
        "Return `a` itself. It is a copy, so the caller's array is not affected.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import "testing"

func TestReverse(t *testing.T) {
	orig := [5]int{1, 2, 3, 4, 5}
	got := Reverse(orig)
	if got != [5]int{5, 4, 3, 2, 1} {
		t.Fatalf("Reverse(%v) = %v, want [5 4 3 2 1]", orig, got)
	}
	if orig != [5]int{1, 2, 3, 4, 5} {
		t.Fatalf("the caller's array changed: %v", orig)
	}
	if got := Reverse([5]int{9, 9, 1, 9, 9}); got != [5]int{9, 9, 1, 9, 9} {
		t.Fatalf("Reverse of a palindrome = %v", got)
	}
}`,
      },
      expectedOutputDescription: '`TestReverse` passes.',
    },
  ],
  summary: [
    '`[N]T` has a constant length that is part of the type; `[3]int` and `[4]int` are different types.',
    'Arrays are values: assignment, calls, returns and `range` with a value variable copy every element.',
    'Literals: `[3]int{1, 2, 3}`, `[...]int{1, 2, 3}` (counted), `[5]int{1: 10}` (indexed).',
    'Arrays with comparable elements support `==`; pass `*[N]T` or a slice to modify in place.',
  ],
  furtherReading: [
    { title: 'Language spec: Array types', url: 'https://go.dev/ref/spec#Array_types', kind: 'spec' },
    { title: 'Go Slices: usage and internals (arrays section)', url: 'https://go.dev/blog/slices-intro', kind: 'blog' },
    { title: 'Effective Go: Arrays', url: 'https://go.dev/doc/effective_go#arrays', kind: 'official' },
    { title: 'Go by Example: Arrays', url: 'https://gobyexample.com/arrays', kind: 'tutorial' },
  ],
  thinking: {
    model: 'An array is a value with its size stamped into its type: `[3]int` is as different from `[4]int` as `int` is from `string`. Like an int, it is copied whole on every assignment, call and range, so nobody else can change your array unless you hand them a pointer or a slice of it.',
    questions: [
      'Is the length truly fixed by the problem, or does it depend on data?',
      'Will this assignment, call or range copy the whole array?',
      'Does the callee need to modify it, so it should take `*[N]T` or a slice?',
      'Is the array big enough that copying it is costly?',
    ],
    approach: [
      'Read `[N]T` as one value, not as a reference to storage.',
      'Trace each assignment and call as a full copy.',
      'Pass `*[N]T` or `a[:]` when the callee should write into the caller\'s array.',
      'Compare whole arrays with `==` when the element type is comparable.',
    ],
    rulesOfThumb: [
      'Small fixed arrays are cheap and safe to copy; large ones should be passed by pointer or slice.',
      'The length must be a constant expression; use a slice when the size comes from input.',
      'Range by index (`for i := range a`) to modify elements or avoid copying large ones.',
    ],
    misconceptions: [
      {
        myth: 'Arrays behave like slices, so a function can modify an array argument.',
        reality: 'Arrays are copied on calls; the function modifies its own copy.',
      },
    ],
    models: ['run-it-in-your-head', 'where-is-the-state'],
  },
}
