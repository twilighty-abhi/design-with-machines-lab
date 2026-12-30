import type { Lesson } from '../../../types/content.ts'

const traceCode = `package main

import "fmt"

func divmod(a, b int) (int, int) {
	q := a / b
	r := a % b
	return q, r
}

func bump(n int, arr [3]int) {
	n++
	arr[0] = 99
}

func main() {
	x := 17
	nums := [3]int{1, 2, 3}
	bump(x, nums)
	q, r := divmod(x, 5)
	fmt.Println(x, nums, q, r)
}`

const X = { name: 'x', type: 'int', value: '17', addr: '0xc000012080' }
const NUMS = { name: 'nums', type: '[3]int', value: '[1 2 3]', addr: '0xc000012088' }

export const lesson: Lesson = {
	id: 'l1-func-basics',
	moduleId: 'l1-m8-functions',
	title: 'Functions and multiple return values',
	minutes: 14,
	glossary: ['multiple-return-values', 'pass-by-value', 'blank-identifier', 'error'],
	objectives: [
		'Declare functions with grouped parameters and one or more results',
		'Explain Go’s pass-by-value rule and what it means for ints, arrays, and (preview) slices and maps',
		'Use the `(value, error)` return convention and the blank identifier',
		'Know what Go deliberately leaves out: default parameters and overloading',
	],
	skills: ['fundamentals', 'errors'],
	intro: `A Go function declaration reads left to right: \`func name(params) results { body }\`.

\`\`\`go
func area(w, h float64) float64     // consecutive params can share a type
func divmod(a, b int) (int, int)    // several results go in parentheses
\`\`\`

Two Go-specific ideas matter most:

**1. Multiple return values.** A function can return several values, and the caller receives them with one assignment: \`q, r := divmod(17, 5)\`. This is how Go reports failure: the last result is an \`error\`, and \`nil\` means success. There are no exceptions for ordinary errors — the possibility of failure is visible in the signature, and the caller must consciously handle or discard it (\`_\`). It also removes the need for out-parameters and sentinel values like \`-1\`.

**2. Everything is passed by value.** Each argument is **copied** into the callee’s parameter. An \`int\` or an **array** (\`[3]int\`) modified inside the callee does not change the caller’s variable. To let a function modify a caller’s value you pass a pointer (Level 2) — explicitly, visible at the call site. Slices, maps, channels and pointers are also copied, but what gets copied is a small header that *refers to* shared data, so changes through them are visible to the caller (Level 2 explains why).

What Go leaves out, on purpose: **no default parameter values and no overloading** (one name, one signature per package). Call sites are therefore unambiguous; when you want optional settings you use a config struct or “functional options” (Level 3).`,
	analogy: `Calling a Go function is like **handing someone a photocopy** of your documents. They can scribble on their copy all they like; your originals are untouched. If you want them to change your original, you must give them its **address** (a pointer) — and everyone can see you did.`,
	visual: {
		spec: {
			kind: 'exec',
			props: {
				title: 'Call frames, copies and multiple returns',
				code: traceCode,
				steps: [
					{ line: 17, note: '`main`’s frame gets `x`.', frames: [{ func: 'main', vars: [{ ...X, changed: true }] }] },
					{ line: 18, note: 'An **array** is a value: all three ints live directly in `main`’s frame.', frames: [{ func: 'main', vars: [X, { ...NUMS, changed: true }] }] },
					{ line: 19, note: 'Calling `bump` pushes a new frame. `n` and `arr` are **copies** of `x` and `nums`, at their own addresses.', frames: [{ func: 'main', vars: [X, NUMS] }, { func: 'bump', vars: [{ name: 'n', type: 'int', value: '17', addr: '0xc0000140a0', changed: true }, { name: 'arr', type: '[3]int', value: '[1 2 3]', addr: '0xc0000140a8', changed: true }] }] },
					{ line: 12, note: '`n++` changes the copy only.', frames: [{ func: 'main', vars: [X, NUMS] }, { func: 'bump', vars: [{ name: 'n', type: 'int', value: '18', addr: '0xc0000140a0', changed: true }, { name: 'arr', type: '[3]int', value: '[1 2 3]', addr: '0xc0000140a8' }] }] },
					{ line: 13, note: '`arr[0] = 99` changes the copied array. `main.nums` is still `[1 2 3]`.', frames: [{ func: 'main', vars: [X, NUMS] }, { func: 'bump', vars: [{ name: 'n', type: 'int', value: '18', addr: '0xc0000140a0' }, { name: 'arr', type: '[3]int', value: '[99 2 3]', addr: '0xc0000140a8', changed: true }] }] },
					{ line: 19, note: '`bump` returns; its frame — and its copies — are gone. Nothing in `main` changed.', frames: [{ func: 'main', vars: [X, NUMS] }] },
					{ line: 20, note: 'Calling `divmod(x, 5)`: `a` receives a copy of `x`, `b` receives 5.', frames: [{ func: 'main', vars: [X, NUMS] }, { func: 'divmod', vars: [{ name: 'a', type: 'int', value: '17', addr: '0xc0000140a0', changed: true }, { name: 'b', type: 'int', value: '5', addr: '0xc0000140a8', changed: true }] }] },
					{ line: 6, note: 'Integer division truncates toward zero: `q = 3`.', frames: [{ func: 'main', vars: [X, NUMS] }, { func: 'divmod', vars: [{ name: 'a', type: 'int', value: '17', addr: '0xc0000140a0' }, { name: 'b', type: 'int', value: '5', addr: '0xc0000140a8' }, { name: 'q', type: 'int', value: '3', addr: '0xc0000140b0', changed: true }] }] },
					{ line: 7, note: '`r = 17 % 5 = 2`.', frames: [{ func: 'main', vars: [X, NUMS] }, { func: 'divmod', vars: [{ name: 'a', type: 'int', value: '17', addr: '0xc0000140a0' }, { name: 'b', type: 'int', value: '5', addr: '0xc0000140a8' }, { name: 'q', type: 'int', value: '3', addr: '0xc0000140b0' }, { name: 'r', type: 'int', value: '2', addr: '0xc0000140b8', changed: true }] }] },
					{ line: 8, note: '`return q, r` copies **both** values out to the caller (in gc’s register ABI they travel back in registers).', frames: [{ func: 'main', vars: [X, NUMS] }, { func: 'divmod', vars: [{ name: 'a', type: 'int', value: '17', addr: '0xc0000140a0' }, { name: 'b', type: 'int', value: '5', addr: '0xc0000140a8' }, { name: 'q', type: 'int', value: '3', addr: '0xc0000140b0' }, { name: 'r', type: 'int', value: '2', addr: '0xc0000140b8' }] }] },
					{ line: 20, note: 'Back in `main`, the two results are assigned in one statement to new variables `q` and `r`.', frames: [{ func: 'main', vars: [X, NUMS, { name: 'q', type: 'int', value: '3', addr: '0xc0000120a0', changed: true }, { name: 'r', type: 'int', value: '2', addr: '0xc0000120a8', changed: true }] }] },
					{ line: 21, note: '`x` and `nums` are unchanged by `bump`.', frames: [{ func: 'main', vars: [X, NUMS, { name: 'q', type: 'int', value: '3', addr: '0xc0000120a0' }, { name: 'r', type: 'int', value: '2', addr: '0xc0000120a8' }] }], output: '17 [1 2 3] 3 2\n' },
				],
			},
		},
		caption: `Each call pushes a **frame** holding copies of the arguments; returning pops it. Watch \`bump\` change only its own copies. Addresses are illustrative (and gc often keeps such small values in registers instead of memory).`,
	},
	internals: `**Spec guarantees.**

- In a call, the function value and arguments are evaluated in the usual order, then **assigned** to the function’s parameters — that assignment is the copy. Results are likewise assigned back to the caller.
- A function with results must end in a **terminating statement** (a \`return\`, a \`panic\`, an infinite \`for\` without break, an if/else where both branches terminate, …) or the compiler reports \`missing return\`.
- A multi-value call can be used only where a matching number of values is expected: in an assignment with the right number of variables, as the sole argument list of another call (\`f(g())\` when \`g\` returns exactly what \`f\` takes), or in a \`return\`. It cannot appear inside a larger expression.
- Every function name in a package scope must be unique — hence no overloading (\`greet redeclared in this block\`).

**gc implementation details.** Since Go 1.17 (amd64) and 1.18 (other major architectures), gc passes arguments and results in **registers** where possible (the “register-based ABI”), so multiple returns cost about the same as one. Small functions are often **inlined** at their call sites, removing the call entirely. Each goroutine has its own growable stack for frames (see the Recursion lesson).

**Why no exceptions for errors?** Returning \`error\` makes failure part of the type signature and keeps control flow visible: you can see every place a function can fail by reading it. \`panic\` exists, but is reserved for truly exceptional, programmer-error situations (Level 2).`,
	example: {
		code: `package main

import (
	"errors"
	"fmt"
)

// area: parameters of the same type can share one type name.
func area(w, h float64) float64 {
	return w * h
}

// minMax returns two results plus an error, Go's standard failure signal.
func minMax(xs []int) (int, int, error) {
	if len(xs) == 0 {
		return 0, 0, errors.New("minMax: empty input")
	}
	lo, hi := xs[0], xs[0]
	for _, x := range xs[1:] {
		lo = min(lo, x)
		hi = max(hi, x)
	}
	return lo, hi, nil
}

func main() {
	fmt.Println(area(3, 4.5))

	lo, hi, err := minMax([]int{4, -2, 9, 7})
	if err != nil {
		fmt.Println("error:", err)
		return
	}
	fmt.Println("min", lo, "max", hi)

	_, _, err = minMax(nil)
	fmt.Println("error:", err)
}
`,
		runnable: true,
		expectedOutput: `13.5
min -2 max 9
error: minMax: empty input`,
	},
	walkthrough: [
		{ lines: [9, 11], text: '`w, h float64` declares two parameters of the same type. The untyped constants `3` and `4.5` at the call site become `float64`.' },
		{ lines: [14, 17], text: 'Three results: two ints and an `error`. On failure, return zero values for the data and a non-nil error. `errors.New` builds a simple error value.' },
		{ lines: [18, 23], text: 'On success the error is `nil`. `min` and `max` are built-in functions since Go 1.21.' },
		{ lines: [29, 34], text: 'The idiomatic call: receive all results, check `err` first, return early on failure, then use the values.' },
		{ lines: [36, 37], text: 'The blank identifier `_` discards results you don’t need. Here only the error matters; `err` is reused with `=` because it already exists.' },
	],
	mistakes: [
		{
			title: 'Receiving fewer values than the function returns',
			wrong: `n := strconv.Atoi("12")`,
			right: `n, err := strconv.Atoi("12")
if err != nil {
	return err
}`,
			explanation: 'Compile error: `assignment mismatch: 1 variable but strconv.Atoi returns 2 values`. You must receive every result; use `_` to discard deliberately.',
		},
		{
			title: 'Forgetting a final return',
			wrong: `func sign(x int) string {
	if x < 0 {
		return "neg"
	} else if x >= 0 {
		return "non-neg"
	}
}`,
			right: `func sign(x int) string {
	if x < 0 {
		return "neg"
	}
	return "non-neg"
}`,
			explanation: 'The function does not end in a terminating statement: `missing return`. The compiler does not analyse whether your conditions are exhaustive.',
		},
		{
			title: 'Trying to overload or use default parameters',
			wrong: `func greet(name string) string { return "hi " + name }
func greet(name, greeting string) string { return greeting + " " + name }`,
			right: `func greet(name string) string { return greetWith("hi", name) }
func greetWith(greeting, name string) string { return greeting + " " + name }`,
			explanation: '`greet redeclared in this block`. Go has no overloading or default arguments; give variants distinct, descriptive names (like `strings.Split` / `strings.SplitN`) or take an options struct.',
		},
		{
			title: 'Expecting the callee to modify your int or array',
			wrong: `func reset(a [3]int) { a[0] = 0 }

nums := [3]int{7, 8, 9}
reset(nums)
fmt.Println(nums) // [7 8 9]`,
			right: `func reset(a [3]int) [3]int {
	a[0] = 0
	return a
}

nums = reset(nums) // or pass a pointer (Level 2)`,
			explanation: 'Arguments are copies. Return the new value, or (later) pass a pointer `*[3]int` so the function can write to the original.',
		},
	],
	bestPractices: [
		'Return `error` as the last result; return zero values for other results when the error is non-nil.',
		'Check errors immediately after the call (`if err != nil { return ... }`) — never use the other results first.',
		'Discard results only deliberately with `_`, and never discard an error without a comment explaining why.',
		'Prefer returning a new value over mutating parameters; it makes data flow obvious.',
		'Keep parameter lists short; group same-typed params (`a, b int`) and switch to a struct when there are many.',
	],
	quiz: [
		{
			kind: 'predict',
			prompt: 'What does this print?',
			code: `package main

import "fmt"

func change(n int, a [2]int) {
	n = 100
	a[0] = 100
}

func main() {
	n := 1
	a := [2]int{1, 2}
	change(n, a)
	fmt.Println(n, a)
}
`,
			answer: '1 [1 2]',
			explanation: 'Both the int and the array are copied into `change`. Modifying the copies has no effect on `main`’s variables.',
		},
		{
			kind: 'predict',
			prompt: 'What does this print?',
			code: `package main

import "fmt"

func swap(a, b string) (string, string) {
	return b, a
}

func main() {
	x, y := swap("left", "right")
	fmt.Println(x, y)
	x, y = y, x
	fmt.Println(x, y)
}
`,
			answer: `right left
left right`,
			explanation: '`swap` returns two values. Go’s tuple assignment `x, y = y, x` also swaps directly, because all right-hand values are evaluated before any assignment.',
		},
		{
			kind: 'findbug',
			prompt: 'This does not compile. Click the line the compiler reports.',
			code: `package main

import (
	"fmt"
	"strconv"
)

func main() {
	port := strconv.Atoi("8080")
	fmt.Println(port)
}
`,
			bugLines: [9],
			explanation: '`strconv.Atoi` returns `(int, error)`: `assignment mismatch: 1 variable but strconv.Atoi returns 2 values`. Write `port, err := strconv.Atoi("8080")` and handle `err`.',
		},
		{
			kind: 'mcq',
			prompt: 'You want `connect(host)` with an optional timeout. What is the idiomatic Go approach?',
			options: [
				'Declare `func connect(host string, timeout = 5)`',
				'Declare a second `func connect(host string, timeout int)`',
				'Use a distinct name or an options/config struct, since Go has no default params or overloading',
				'Use `...interface{}` and inspect the arguments at runtime',
			],
			answer: 2,
			explanation: 'Go supports neither default parameter values nor overloading. Use distinct names (`connect` / `connectTimeout`), a config struct, or functional options.',
		},
	],
	exercises: [
		{
			id: 'l1-func-basics-divide',
			title: 'Division that can fail',
			kind: 'complete',
			difficulty: 'easy',
			prompt: 'Implement `divide(a, b int) (int, error)`. Return `a / b` and a `nil` error; if `b` is 0, return `0` and a non-nil error (use `errors.New`). Do not panic.',
			starter: `package main

import "fmt"

func divide(a, b int) (int, error) {
	// TODO
	return a, nil
}

func main() {
	fmt.Println(divide(10, 3))
	fmt.Println(divide(1, 0))
}
`,
			solution: `package main

import (
	"errors"
	"fmt"
)

func divide(a, b int) (int, error) {
	if b == 0 {
		return 0, errors.New("divide by zero")
	}
	return a / b, nil
}

func main() {
	fmt.Println(divide(10, 3))
	fmt.Println(divide(1, 0))
}
`,
			hints: [
				'Check `b == 0` first and return early.',
				'`errors.New("divide by zero")` creates an error; you will need to import `errors`.',
				'For the success path, return `a / b, nil`.',
			],
			check: {
				type: 'test',
				testCode: `package main

import "testing"

func TestDivide(t *testing.T) {
	if q, err := divide(10, 3); err != nil || q != 3 {
		t.Errorf("divide(10, 3) = %d, %v; want 3, nil", q, err)
	}
	if q, err := divide(-9, 3); err != nil || q != -3 {
		t.Errorf("divide(-9, 3) = %d, %v; want -3, nil", q, err)
	}
	if q, err := divide(1, 0); err == nil || q != 0 {
		t.Errorf("divide(1, 0) = %d, %v; want 0 and an error", q, err)
	}
}
`,
			},
			expectedOutputDescription: 'Correct quotients for normal input; `0` plus a non-nil error for division by zero.',
		},
		{
			id: 'l1-func-basics-split',
			title: 'Split a full name',
			kind: 'challenge',
			difficulty: 'easy',
			prompt: 'Implement `splitName(full string) (string, string)` returning the first name and the rest of the name, split at the **first** space. If there is no space, return `full` and `""`. Hint: `strings.Cut` returns three values.',
			starter: `package main

import "fmt"

func splitName(full string) (string, string) {
	// TODO
	return "", ""
}

func main() {
	first, last := splitName("Ada Lovelace")
	fmt.Println(first, "/", last)
}
`,
			solution: `package main

import (
	"fmt"
	"strings"
)

func splitName(full string) (string, string) {
	first, rest, _ := strings.Cut(full, " ")
	return first, rest
}

func main() {
	first, last := splitName("Ada Lovelace")
	fmt.Println(first, "/", last)
}
`,
			hints: [
				'`strings.Cut(s, sep)` returns `(before, after string, found bool)`.',
				'When the separator is missing, `before` is the whole string and `after` is empty — exactly what we want, so you can discard `found` with `_`.',
			],
			check: {
				type: 'test',
				testCode: `package main

import "testing"

func TestSplitName(t *testing.T) {
	cases := []struct{ in, first, rest string }{
		{"Ada Lovelace", "Ada", "Lovelace"},
		{"Grace Brewster Hopper", "Grace", "Brewster Hopper"},
		{"Plato", "Plato", ""},
		{"", "", ""},
	}
	for _, c := range cases {
		f, r := splitName(c.in)
		if f != c.first || r != c.rest {
			t.Errorf("splitName(%q) = %q, %q; want %q, %q", c.in, f, r, c.first, c.rest)
		}
	}
}
`,
			},
			expectedOutputDescription: 'Splits at the first space only; a single word returns an empty second part.',
		},
	],
	summary: [
		'`func name(a, b int) (int, error)` — grouped params, parenthesised multiple results.',
		'All arguments are passed by value (copied); arrays are copied whole.',
		'Return `error` last; `nil` means success; check it immediately.',
		'Receive every result, discarding deliberately with `_`.',
		'No overloading, no default parameters — use distinct names or options structs.',
	],
	furtherReading: [
		{ title: 'The Go spec: Function declarations', url: 'https://go.dev/ref/spec#Function_declarations', kind: 'spec' },
		{ title: 'The Go spec: Calls', url: 'https://go.dev/ref/spec#Calls', kind: 'spec' },
		{ title: 'Effective Go: Multiple return values', url: 'https://go.dev/doc/effective_go#multiple-returns', kind: 'official' },
		{ title: 'Go FAQ: Why does Go not support overloading?', url: 'https://go.dev/doc/faq#overloading', kind: 'official' },
		{ title: 'Go by Example: Multiple Return Values', url: 'https://gobyexample.com/multiple-return-values', kind: 'tutorial' },
	],
  thinking: {
    model: 'A function signature is a contract you can read without opening the body: what goes in, what comes out, and, through a final `error`, whether it can fail. Every argument is a copy, so the callee only changes your data if what you passed already points to shared memory.',
    questions: [
      'What does this function need, and what does it promise to return?',
      'Can it fail, and does the signature say so with an `error` result?',
      'Is each argument a copy of a value, or a value that refers to shared data (pointer, slice, map)?',
      'Does every path through the body end in a `return`?',
    ],
    approach: [
      'Write the signature first, as if for a caller who cannot see the body.',
      'Put `error` last when the function can fail, and return zero values alongside a non-nil error.',
      'At the call site, receive every result; discard one with `_` only on purpose.',
      'When a caller needs to see changes, return the new value or take a pointer.',
    ],
    rulesOfThumb: [
      'Return new values rather than mutating arguments, unless the type is large or naturally shared.',
      'Two or three results is fine; more usually means a struct.',
      'Go has no overloading or default parameters; use distinct names, an options struct, or variadic options.',
    ],
    misconceptions: [
      {
        myth: 'Passing an array or struct lets the callee modify the caller\'s copy.',
        reality: 'Go passes everything by value; arrays and structs are copied, so changes stay inside the callee.',
      },
    ],
    models: ['boundaries-and-contracts', 'errors-are-values'],
  },
}
