import type { Lesson } from '../../../types/content.ts'

const traceCode = `package main

import "fmt"

func sum(label string, nums ...int) (total int) {
	for _, n := range nums {
		total += n
	}
	fmt.Println(label, len(nums), total)
	return
}

func main() {
	sum("none:")
	sum("three:", 1, 2, 3)
	s := []int{10, 20}
	sum("spread:", s...)
}`

const main0 = { func: 'main', vars: [] }
const implicitArr = {
	id: 'impl',
	label: '[3]int (implicit, built by the compiler)',
	fields: [
		{ name: '[0]', type: 'int', value: '1' },
		{ name: '[1]', type: 'int', value: '2' },
		{ name: '[2]', type: 'int', value: '3' },
	],
}
const sArr = {
	id: 'sarr',
	label: '[2]int (backing array of s)',
	fields: [
		{ name: '[0]', type: 'int', value: '10' },
		{ name: '[1]', type: 'int', value: '20' },
	],
}
const S = { name: 's', type: '[]int', value: '[10 20]', addr: '0xc000010018', pointsTo: 'sarr' }
const sumFrame = (label: string, nums: string, total: string, opts: { pointsTo?: string; changed?: 'nums' | 'total' | 'all'; n?: string } = {}) => ({
	func: 'sum',
	vars: [
		{ name: 'label', type: 'string', value: `"${label}"`, changed: opts.changed === 'all' },
		{ name: 'nums', type: '[]int', value: nums, pointsTo: opts.pointsTo, changed: opts.changed === 'all' || opts.changed === 'nums' },
		...(opts.n ? [{ name: 'n', type: 'int', value: opts.n }] : []),
		{ name: 'total', type: 'int (named result)', value: total, changed: opts.changed === 'all' || opts.changed === 'total' },
	],
})

export const lesson: Lesson = {
	id: 'l1-func-named-variadic',
	moduleId: 'l1-m8-functions',
	title: 'Named results and variadic functions',
	minutes: 12,
	glossary: ['named-result', 'variadic-function', 'shadowing', 'slice'],
	objectives: [
		'Declare named result parameters and know they start at their zero values',
		'Decide when a naked `return` helps and when it hurts',
		'Write and call variadic functions, including spreading a slice with `s...`',
		'Explain that a variadic parameter is a slice — and when it shares memory with the caller',
	],
	skills: ['fundamentals'],
	intro: `**Named results.** Results can have names, just like parameters: \`func parseKV(s string) (key, value string, ok bool)\`. Named results are ordinary local variables, **initialised to their zero values** when the function starts. Two things follow:

- They **document** the signature: \`(key, value string, ok bool)\` tells the reader what each result means, which plain \`(string, string, bool)\` does not.
- A bare \`return\` (a **naked return**) returns their current values. Handy in very short functions; in longer ones it hides what is being returned, so most Go style guides discourage it there.

Their most important practical use is with \`defer\`: a deferred closure can read and modify named results after \`return\` has set them (you saw this in the defer lesson).

**Variadic functions.** The final parameter may have type \`...T\`, accepting **zero or more** arguments of type \`T\`: \`func sum(nums ...int)\`. Inside the function, \`nums\` is simply a \`[]int\`. \`fmt.Println(a ...any)\` and \`append(s []T, x ...T)\` are the variadics you already use.

At the call site you pass individual values (\`sum(1, 2, 3)\`) or **spread an existing slice** with \`sum(s...)\`. The spread form does **not** copy: \`nums\` *is* your slice, sharing its backing array. This replaces C’s \`va_list\` and Java’s varargs with something fully type-checked.`,
	analogy: `A variadic parameter is a **delivery tray**. If you hand over loose items, the courier puts them on a fresh tray for you. If you hand over your *own* tray (\`s...\`), they take that very tray — so if they rearrange items on it, you’ll see the change when you get it back.`,
	visual: {
		spec: {
			kind: 'exec',
			props: {
				title: 'Variadic params are slices; named results start at zero',
				code: traceCode,
				steps: [
					{ line: 14, note: 'No variadic arguments: `nums` is a **nil** slice (len 0). The named result `total` starts at its zero value 0.', frames: [main0, sumFrame('none:', '[]', '0', { changed: 'all' })] },
					{ line: 9, note: 'The loop body never runs; `len(nums)` is 0.', frames: [main0, sumFrame('none:', '[]', '0')], output: 'none: 0 0\n' },
					{ line: 10, note: 'A **naked return** returns the current value of `total` (0). Its frame is popped.', frames: [main0], output: 'none: 0 0\n' },
					{ line: 15, note: 'Loose arguments `1, 2, 3`: the compiler builds an implicit `[3]int` and passes a slice of it as `nums`.', frames: [main0, sumFrame('three:', '[1 2 3]', '0', { pointsTo: 'impl', changed: 'all' })], heap: [implicitArr], output: 'none: 0 0\n' },
					{ line: 7, note: 'First iteration: `n = 1`, `total` becomes 1.', frames: [main0, sumFrame('three:', '[1 2 3]', '1', { pointsTo: 'impl', changed: 'total', n: '1' })], heap: [implicitArr], output: 'none: 0 0\n' },
					{ line: 7, note: 'After the remaining iterations (`n = 2`, then `n = 3`), `total` is 6.', frames: [main0, sumFrame('three:', '[1 2 3]', '6', { pointsTo: 'impl', changed: 'total', n: '3' })], heap: [implicitArr], output: 'none: 0 0\n' },
					{ line: 9, note: 'Prints label, `len(nums)` and `total`.', frames: [main0, sumFrame('three:', '[1 2 3]', '6', { pointsTo: 'impl' })], heap: [implicitArr], output: 'none: 0 0\nthree: 3 6\n' },
					{ line: 16, note: 'Back in `main` (the call’s result is ignored). `s` is a slice with its own backing array. The implicit array from the previous call is gone with that call.', frames: [{ func: 'main', vars: [{ ...S, changed: true }] }], heap: [sArr], output: 'none: 0 0\nthree: 3 6\n' },
					{ line: 17, note: '`s...` passes the slice **itself**: `nums` points at the **same** backing array as `s`. No new array is built.', frames: [{ func: 'main', vars: [S] }, sumFrame('spread:', '[10 20]', '0', { pointsTo: 'sarr', changed: 'all' })], heap: [sArr], output: 'none: 0 0\nthree: 3 6\n' },
					{ line: 7, note: 'After both iterations `total` is 30.', frames: [{ func: 'main', vars: [S] }, sumFrame('spread:', '[10 20]', '30', { pointsTo: 'sarr', changed: 'total', n: '20' })], heap: [sArr], output: 'none: 0 0\nthree: 3 6\n' },
					{ line: 9, note: 'Prints `spread: 2 30`. Had `sum` written `nums[0] = 0`, `main` would see `s[0] == 0`.', frames: [{ func: 'main', vars: [S] }, sumFrame('spread:', '[10 20]', '30', { pointsTo: 'sarr' })], heap: [sArr], output: 'none: 0 0\nthree: 3 6\nspread: 2 30\n' },
					{ line: 18, note: '`main` returns.', frames: [{ func: 'main', vars: [S] }], heap: [sArr], output: 'none: 0 0\nthree: 3 6\nspread: 2 30\n' },
				],
			},
		},
		caption: `Follow \`nums\`: **nil** with no arguments, a slice of a compiler-built array for loose arguments, and **the caller’s own backing array** for \`s...\`. Whether these backing arrays live on the stack or the heap is decided by escape analysis — in this program neither escapes (\`go build -gcflags=-m\` reports \`... argument does not escape\` and \`[]int{...} does not escape\`), so gc keeps both on the stack; they are drawn in a separate panel only for clarity.`,
	},
	internals: `**Spec guarantees.**

- Named results are declared like parameters and initialised to the zero value of their type when the function begins. A \`return\` with no operands returns their current values. A \`return\` *with* operands assigns those to the named results first (which is why deferred functions see the returned values).
- A naked return is not allowed if a named result is **shadowed** at that point: \`result parameter err not in scope at return\`.
- Only the **final** parameter can be variadic (\`can only use ... with final parameter\`). Inside the function its type is \`[]T\`.
- If no arguments are passed for the variadic parameter, its value is \`nil\`. Otherwise a new slice is created whose underlying array holds the arguments.
- If the final argument is \`s...\` (assignable to \`[]T\`), it is passed **unchanged** — no new slice is created. You cannot mix loose values into the spread: for \`func f(xs ...int)\`, \`f(1, s...)\` is rejected (\`too many arguments in call to f\`). Non-variadic parameters before it are fine: \`maxOf(1, s...)\` works for \`func maxOf(first int, rest ...int)\` because \`1\` binds to \`first\`.

**gc implementation details.** For loose variadic arguments the compiler materialises an array and a slice header pointing at it; if the callee doesn’t let the slice escape, the array stays on the stack, so variadic calls are usually allocation-free. \`fmt.Println(x)\` is a common exception: converting \`x\` to \`any\` can allocate (Level 2 covers interfaces).`,
	example: {
		code: `package main

import (
	"fmt"
	"strings"
)

// join is variadic: inside the function, parts is a []string.
func join(sep string, parts ...string) string {
	return strings.Join(parts, sep)
}

// parseKV uses named results to document what each value means.
func parseKV(s string) (key, value string, ok bool) {
	key, value, ok = strings.Cut(s, "=")
	return key, value, ok
}

// zeroFirst shows that nums may share memory with the caller's slice.
func zeroFirst(nums ...int) {
	if len(nums) > 0 {
		nums[0] = 0
	}
}

func main() {
	fmt.Println(join("-", "a", "b", "c"))
	fmt.Printf("%q\\n", join("-"))

	k, v, ok := parseKV("lang=go")
	fmt.Println(k, v, ok)

	data := []int{7, 8, 9}
	zeroFirst(data[1], data[2]) // a fresh slice: data unchanged
	fmt.Println(data)
	zeroFirst(data...) // nums IS data: same backing array
	fmt.Println(data)
}
`,
		runnable: true,
		expectedOutput: `a-b-c
""
lang go true
[7 8 9]
[0 8 9]`,
	},
	walkthrough: [
		{ lines: [9, 11], text: '`parts ...string` accepts any number of strings. It is a plain `[]string` inside, so it can be passed straight to `strings.Join`.' },
		{ lines: [14, 17], text: 'The named results `key, value, ok` document the three return values. We assign them and then return them explicitly — clearer than a naked `return` for most readers.' },
		{ lines: [27, 28], text: 'Calling with zero variadic arguments is legal: `parts` is nil and the join is the empty string (printed with `%q` so you can see it).' },
		{ lines: [33, 35], text: 'Loose arguments are copied into a brand-new slice, so `zeroFirst` modifies that temporary — `data` is untouched.' },
		{ lines: [36, 37], text: 'With `data...` the function receives `data` itself (same backing array), so `nums[0] = 0` is visible to the caller.' },
	],
	mistakes: [
		{
			title: 'Passing a slice without ...',
			wrong: `s := []int{1, 2, 3}
fmt.Println(sum(s))`,
			right: `s := []int{1, 2, 3}
fmt.Println(sum(s...))`,
			explanation: 'A `[]int` is not an `int`: `cannot use s (variable of type []int) as int value in argument to sum`. Spread it with `s...`.',
		},
		{
			title: 'Shadowing a named result, then returning nakedly',
			wrong: `func parse(s string) (n int, err error) {
	if s != "" {
		n, err := strconv.Atoi(s)
		if err != nil {
			return
		}
		_ = n
	}
	return
}`,
			right: `func parse(s string) (n int, err error) {
	if s != "" {
		n, err = strconv.Atoi(s) // assign, don't redeclare
	}
	return n, err
}`,
			explanation: '`:=` inside the block declares new `n` and `err` that hide the results, and the compiler refuses: `result parameter n not in scope at return`. Use `=` to assign to the named results — and prefer explicit returns.',
		},
		{
			title: 'Variadic parameter not last',
			wrong: `func log(parts ...string, level int) {}`,
			right: `func log(level int, parts ...string) {}`,
			explanation: '`can only use ... with final parameter`. Only the last parameter may be variadic.',
		},
		{
			title: 'Being surprised by aliasing through s...',
			wrong: `func normalize(xs ...int) {
	for i := range xs {
		xs[i] = max(xs[i], 0)
	}
}
normalize(scores...) // silently rewrites scores`,
			explanation: 'Spreading passes the caller’s slice itself. A variadic function that mutates its parameter mutates the caller’s data. Either don’t mutate variadic params, or document it loudly (or copy first with `slices.Clone`).',
		},
	],
	bestPractices: [
		'Name results when it clarifies meaning (`(lat, long float64)`) or when a deferred closure must modify them.',
		'Avoid naked returns except in very short functions; explicit `return x, err` is easier to review.',
		'Use a required first parameter plus a variadic rest (`func max(first int, rest ...int)`) when zero arguments make no sense.',
		'Don’t mutate a variadic slice parameter — callers using `s...` will see the change.',
		'Prefer a variadic over requiring callers to build a slice for the common case of a few values.',
	],
	quiz: [
		{
			kind: 'predict',
			prompt: 'What does this print?',
			code: `package main

import "fmt"

func count(xs ...int) int {
	return len(xs)
}

func main() {
	fmt.Println(count(), count(1, 2), count([]int{4, 5, 6}...))
}
`,
			answer: '0 2 3',
			explanation: 'Zero arguments → nil slice of length 0; loose arguments → length 2; a spread slice is passed as-is with length 3.',
		},
		{
			kind: 'predict',
			prompt: 'What does this print?',
			code: `package main

import "fmt"

func stats(xs []int) (count, sum int) {
	for _, x := range xs {
		count++
		sum += x
	}
	return
}

func main() {
	fmt.Println(stats([]int{3, 4, 5}))
	fmt.Println(stats(nil))
}
`,
			answer: `3 12
0 0`,
			explanation: 'Named results start at zero; the naked `return` returns their current values. For a nil slice the loop does nothing, so both stay 0.',
		},
		{
			kind: 'mcq',
			prompt: 'Inside `func f(prefix string, vals ...float64)`, what is the type of `vals`?',
			options: ['`...float64`', '`[]float64`', '`[...]float64` (an array)', '`any`'],
			answer: 1,
			explanation: 'A variadic parameter of type `...T` is a `[]T` inside the function.',
		},
		{
			kind: 'findbug',
			prompt: 'This does not compile. Click the line the compiler complains about.',
			code: `package main

import (
	"fmt"
	"strconv"
)

func parse(s string) (n int, err error) {
	if s != "" {
		n, err := strconv.Atoi(s)
		if err != nil {
			return
		}
		fmt.Println("parsed", n)
	}
	return
}

func main() {
	fmt.Println(parse("7"))
}
`,
			bugLines: [10, 12],
			explanation: 'Line 10 redeclares `n` and `err` with `:=`, shadowing the named results, so the naked `return` on line 12 is rejected: `result parameter n not in scope at return`. Use `=` on line 10.',
		},
	],
	exercises: [
		{
			id: 'l1-func-nv-maxof',
			title: 'A variadic max that needs at least one value',
			kind: 'complete',
			difficulty: 'easy',
			prompt: 'Implement `maxOf(first int, rest ...int) int`, returning the largest of all arguments. Requiring `first` makes “no arguments” impossible at compile time. Don’t use the built-in `max`.',
			starter: `package main

import "fmt"

func maxOf(first int, rest ...int) int {
	// TODO
	return 0
}

func main() {
	nums := []int{4, 9, 2}
	fmt.Println(maxOf(3), maxOf(1, 7, 5), maxOf(-1, nums...))
}
`,
			solution: `package main

import "fmt"

func maxOf(first int, rest ...int) int {
	m := first
	for _, v := range rest {
		if v > m {
			m = v
		}
	}
	return m
}

func main() {
	nums := []int{4, 9, 2}
	fmt.Println(maxOf(3), maxOf(1, 7, 5), maxOf(-1, nums...))
}
`,
			hints: [
				'Start with `m := first`.',
				'`rest` is a `[]int`; range over it and keep the bigger value.',
			],
			check: {
				type: 'test',
				testCode: `package main

import "testing"

func TestMaxOf(t *testing.T) {
	if got := maxOf(3); got != 3 {
		t.Errorf("maxOf(3) = %d", got)
	}
	if got := maxOf(-5, -2, -9); got != -2 {
		t.Errorf("maxOf(-5, -2, -9) = %d, want -2", got)
	}
	nums := []int{4, 9, 2}
	if got := maxOf(-1, nums...); got != 9 {
		t.Errorf("maxOf(-1, nums...) = %d, want 9", got)
	}
	if got := maxOf(10, nums...); got != 10 {
		t.Errorf("maxOf(10, nums...) = %d, want 10", got)
	}
}
`,
			},
			expectedOutputDescription: 'Works for a single value, all-negative values and a spread slice.',
		},
		{
			id: 'l1-func-nv-bounds',
			title: 'Named results: bounds',
			kind: 'challenge',
			difficulty: 'medium',
			prompt: 'Implement `bounds(nums ...int) (lo, hi int, ok bool)`. With no arguments return `0, 0, false`. Otherwise return the smallest and largest values and `true`. Use the named results.',
			starter: `package main

import "fmt"

func bounds(nums ...int) (lo, hi int, ok bool) {
	// TODO
	return
}

func main() {
	fmt.Println(bounds(5, -3, 8))
	fmt.Println(bounds())
}
`,
			solution: `package main

import "fmt"

func bounds(nums ...int) (lo, hi int, ok bool) {
	if len(nums) == 0 {
		return 0, 0, false
	}
	lo, hi = nums[0], nums[0]
	for _, n := range nums[1:] {
		lo = min(lo, n)
		hi = max(hi, n)
	}
	return lo, hi, true
}

func main() {
	fmt.Println(bounds(5, -3, 8))
	fmt.Println(bounds())
}
`,
			hints: [
				'Handle `len(nums) == 0` first — the named results are already 0, 0, false.',
				'Initialise `lo, hi = nums[0], nums[0]` (with `=`, not `:=`, so you assign the named results).',
				'Loop over `nums[1:]` updating `lo` and `hi`, then return them with `true`.',
			],
			check: {
				type: 'test',
				testCode: `package main

import "testing"

func TestBounds(t *testing.T) {
	if lo, hi, ok := bounds(5, -3, 8); lo != -3 || hi != 8 || !ok {
		t.Errorf("bounds(5, -3, 8) = %d, %d, %v", lo, hi, ok)
	}
	if lo, hi, ok := bounds(4); lo != 4 || hi != 4 || !ok {
		t.Errorf("bounds(4) = %d, %d, %v", lo, hi, ok)
	}
	if lo, hi, ok := bounds(); lo != 0 || hi != 0 || ok {
		t.Errorf("bounds() = %d, %d, %v", lo, hi, ok)
	}
}
`,
			},
			expectedOutputDescription: '`bounds(5, -3, 8)` → `-3 8 true`; `bounds()` → `0 0 false`.',
		},
	],
	summary: [
		'Named results are zero-initialised locals that document the signature.',
		'A naked `return` returns named results’ current values — fine for tiny functions only.',
		'`...T` must be the last parameter; inside, it is a `[]T` (nil if no args).',
		'`f(s...)` passes your slice itself — mutations are visible to the caller.',
		'Loose variadic arguments get a fresh slice built by the compiler.',
	],
	furtherReading: [
		{ title: 'The Go spec: Passing arguments to ... parameters', url: 'https://go.dev/ref/spec#Passing_arguments_to_..._parameters', kind: 'spec' },
		{ title: 'The Go spec: Return statements', url: 'https://go.dev/ref/spec#Return_statements', kind: 'spec', note: 'Named results and naked returns.' },
		{ title: 'Effective Go: Named result parameters', url: 'https://go.dev/doc/effective_go#named-results', kind: 'official' },
		{ title: 'Go by Example: Variadic Functions', url: 'https://gobyexample.com/variadic-functions', kind: 'tutorial' },
	],
  thinking: {
    model: 'Named results are local variables that already exist when the function starts and that a deferred closure can still change after `return`. A variadic parameter is a slice in disguise, and passing `s...` hands over your slice itself, not a copy.',
    questions: [
      'Do the result names document something the types alone do not?',
      'Does a deferred function need to read or adjust a result (wrapping an error)?',
      'Is the function long enough that a naked `return` would hide what is returned?',
      'When I call with `s...`, can the callee modify or keep my slice?',
    ],
    approach: [
      'Name results when the types are ambiguous, such as two strings or several ints.',
      'Use named results with `defer` to annotate or replace the returned error.',
      'Write explicit `return x, y` in anything longer than a few lines.',
      'For variadic functions, decide what zero arguments means and handle it.',
    ],
    rulesOfThumb: [
      'Avoid naked returns except in very short functions.',
      'Watch for `err :=` inside a block shadowing a named `err` result.',
      'If a variadic function must have at least one value, take it as a separate first parameter.',
    ],
    misconceptions: [
      {
        myth: '`f(s...)` copies the slice into the variadic parameter.',
        reality: 'The parameter is the same slice header, so the callee can modify your elements.',
      },
    ],
    models: ['run-it-in-your-head', 'errors-are-values'],
  },
}
