import type { Lesson } from '../../../types/content.ts'

const traceCode = `package main

import "fmt"

func counter() func() int {
	n := 0
	return func() int {
		n++
		return n
	}
}

func main() {
	next := counter()
	fmt.Println(next())
	fmt.Println(next())
	other := counter()
	fmt.Println(other())
}`

const env = (k: number, n: number, changed = false) => ({
	id: `env${k}`,
	label: `closure env #${k}: n (moved to heap)`,
	fields: [{ name: 'n', type: 'int', value: String(n), addr: k === 1 ? '0xc000012080' : '0xc0000120a0', changed }],
})
const clo = (k: number) => ({
	id: `clo${k}`,
	label: `closure #${k} (func value)`,
	fields: [
		{ name: 'code', type: 'func', value: 'main.counter.func1' },
		{ name: '&n', type: '*int', value: k === 1 ? '0xc000012080' : '0xc0000120a0', pointsTo: `env${k}` },
	],
})
const NEXT = { name: 'next', type: 'func() int', value: 'closure #1', pointsTo: 'clo1' }
const OTHER = { name: 'other', type: 'func() int', value: 'closure #2', pointsTo: 'clo2' }
const callFrame = (k: number) => ({ func: `main.counter.func1 (closure #${k})`, vars: [{ name: '&n', type: '*int', value: k === 1 ? '0xc000012080' : '0xc0000120a0', pointsTo: `env${k}` }] })

export const lesson: Lesson = {
	id: 'l1-func-values-closures',
	moduleId: 'l1-m8-functions',
	title: 'Function values and closures',
	minutes: 16,
	glossary: ['function-value', 'anonymous-function', 'closure', 'loop-variable'],
	objectives: [
		'Treat functions as values: assign them, pass them, return them, store them in maps',
		'Write anonymous function literals and know when they are closures',
		'Explain that closures capture variables (not values) and how captured variables outlive their function',
		'Know that func values are comparable only to nil, and why',
	],
	skills: ['fundamentals'],
	intro: `In Go, **functions are first-class values**. A function has a type such as \`func(int) int\`, and a value of that type can be stored in a variable, passed as an argument, returned from another function, or put in a map or struct field. The zero value of a func type is \`nil\`, and calling a nil func panics.

A **function literal** (anonymous function) is written inline: \`func(x int) int { return x * 2 }\`. When a literal refers to variables of the surrounding function, it is a **closure**: it captures those **variables themselves**, not a snapshot of their values. If the outer function changes the variable later, the closure sees the change; if the closure changes it, the outer function sees that too.

Captured variables live **as long as any closure can reach them**, even after the function that declared them has returned. That is how \`counter()\` below returns a function with private, persistent state — no class or object needed.

Why it matters in Go: closures power callbacks (\`sort.Slice\`, \`http.HandlerFunc\`), deferred cleanup (\`defer func() { ... }()\`), goroutines (\`go func() { ... }()\`), middleware, and iterators. They replace many uses of single-method classes in other languages.`,
	analogy: `A closure is a **function with a backpack**. When it is created, it packs references to the variables it uses — not photos of them, but the actual items. Wherever the function goes, the backpack goes too, and the items inside stay alive as long as someone holds the function.`,
	visual: {
		spec: {
			kind: 'exec',
			props: {
				title: 'A counter closure: captured n lives on',
				code: traceCode,
				steps: [
					{ line: 14, note: '`main` calls `counter()`.', frames: [{ func: 'main', vars: [{ name: 'next', type: 'func() int', value: 'nil' }] }, { func: 'counter', vars: [] }] },
					{ line: 6, note: '`n := 0`. Because a closure that **outlives** `counter` refers to `n`, escape analysis moves `n` to the heap (`-gcflags=-m` prints `moved to heap: n`). The frame only holds its address.', frames: [{ func: 'main', vars: [{ name: 'next', type: 'func() int', value: 'nil' }] }, { func: 'counter', vars: [{ name: '&n', type: '*int', value: '0xc000012080', pointsTo: 'env1', changed: true }] }], heap: [env(1, 0, true)] },
					{ line: 7, note: 'The function literal creates a **func value**: a small object holding the code pointer plus a reference to the captured `n`.', frames: [{ func: 'main', vars: [{ name: 'next', type: 'func() int', value: 'nil' }] }, { func: 'counter', vars: [{ name: '&n', type: '*int', value: '0xc000012080', pointsTo: 'env1' }] }], heap: [clo(1), env(1, 0)] },
					{ line: 14, note: '`counter` returns and its frame disappears — but `n` survives, reachable through `next`.', frames: [{ func: 'main', vars: [{ ...NEXT, changed: true }] }], heap: [clo(1), env(1, 0)] },
					{ line: 15, note: 'Calling `next()` runs the literal’s code with **its** environment.', frames: [{ func: 'main', vars: [NEXT] }, callFrame(1)], heap: [clo(1), env(1, 0)] },
					{ line: 8, note: '`n++` updates the captured variable on the heap: 1.', frames: [{ func: 'main', vars: [NEXT] }, callFrame(1)], heap: [clo(1), env(1, 1, true)] },
					{ line: 15, note: 'It returns 1, which `main` prints.', frames: [{ func: 'main', vars: [NEXT] }], heap: [clo(1), env(1, 1)], output: '1\n' },
					{ line: 16, note: 'Second call: the **same** `n` is incremented again — state persists between calls.', frames: [{ func: 'main', vars: [NEXT] }], heap: [clo(1), env(1, 2, true)], output: '1\n2\n' },
					{ line: 17, note: 'A second `counter()` call creates a **new** `n` and a new closure. The two counters share code but not state.', frames: [{ func: 'main', vars: [NEXT, { ...OTHER, changed: true }] }], heap: [clo(1), env(1, 2), clo(2), env(2, 0, true)] },
					{ line: 8, note: '`other()` increments its own `n` (env #2). env #1 still holds 2.', frames: [{ func: 'main', vars: [NEXT, OTHER] }, callFrame(2)], heap: [clo(1), env(1, 2), clo(2), env(2, 1, true)], output: '1\n2\n' },
					{ line: 18, note: 'So it prints 1, not 3.', frames: [{ func: 'main', vars: [NEXT, OTHER] }], heap: [clo(1), env(1, 2), clo(2), env(2, 1)], output: '1\n2\n1\n' },
				],
			},
		},
		caption: `Follow the arrows from \`next\` and \`other\` to their closure objects and on to each one’s captured \`n\`. The layout (code pointer + pointer to \`n\`) matches what gc builds for a variable that is modified after capture; addresses are illustrative. **Escape analysis decides** placement: here \`counter\` returns the closure, so \`n\` goes to the heap — but if \`counter\` is inlined into a caller where the closure does not escape, the compiler may keep everything on the stack.`,
	},
	internals: `**Spec guarantees.**

- Function types are written \`func(params) results\`. Two func values can be compared **only with \`nil\`**; \`f == g\` is a compile error (\`func can only be compared to nil\`). Consequently funcs cannot be map keys.
- Function literals are closures: “they may refer to variables defined in a surrounding function. Those variables are then shared between the surrounding function and the function literal, and they survive as long as they are accessible.”
- Calling a nil function value causes a run-time panic.

**gc implementation details.**

- A func value is a pointer to a **closure object** (“funcval”): the code pointer, followed by the captured variables. A plain top-level function used as a value has no captures, so its funcval is static and costs nothing.
- Captured variables that are **never reassigned after capture** (and are small) may be copied into the closure **by value**; variables that are modified — like \`n\` in \`counter\` — are captured **by reference**, which usually forces them onto the heap (\`moved to heap: n\`). Either way the *semantics* are “shared variable”.
- Calls through a func value are indirect calls and generally can’t be inlined, so a closure in a hot loop costs a little more than a direct call.

**Why are funcs not comparable?** It is unclear what equality should mean: same code? same captured variables? And the compiler is free to inline, deduplicate or specialise functions. Go 1.27 even generates simpler names for function literals and may combine instances of the same literal, so code-pointer tricks that compare funcs are more fragile than ever.`,
	example: {
		code: `package main

import (
	"fmt"
	"strings"
)

// apply takes a function value as a parameter.
func apply(xs []int, f func(int) int) []int {
	var out []int
	for _, x := range xs {
		out = append(out, f(x))
	}
	return out
}

func square(x int) int { return x * x }

func main() {
	nums := []int{1, 2, 3}

	// 1. A named function used as a value.
	fmt.Println(apply(nums, square))

	// 2. An anonymous function literal, passed inline.
	fmt.Println(apply(nums, func(x int) int { return x + 100 }))

	// 3. A closure captures the variable factor, not its current value.
	factor := 2
	scale := func(x int) int { return x * factor }
	factor = 10
	fmt.Println(apply(nums, scale))

	// 4. Functions stored in a map: a dispatch table.
	ops := map[string]func(int, int) int{
		"add": func(a, b int) int { return a + b },
		"mul": func(a, b int) int { return a * b },
	}
	fmt.Println(ops["add"](3, 4), ops["mul"](3, 4))

	// 5. The zero value of a func type is nil; compare only with nil.
	var hook func(string) string
	if hook == nil {
		hook = strings.ToUpper
	}
	fmt.Println(hook("done"))
}
`,
		runnable: true,
		expectedOutput: `[1 4 9]
[101 102 103]
[10 20 30]
7 12
DONE`,
	},
	walkthrough: [
		{ lines: [9, 15], text: '`apply` takes `f func(int) int`. Any function with exactly that signature — named or anonymous — can be passed.' },
		{ lines: [17, 23], text: 'A named function used as a value: write its name without calling it (`square`, not `square()`).' },
		{ lines: [26, 26], text: 'A function literal written inline. It captures nothing, so it is just an anonymous function.' },
		{ lines: [29, 32], text: '`scale` captures the **variable** `factor`. It is changed to 10 before `scale` runs, so the result is `[10 20 30]`, not `[2 4 6]`.' },
		{ lines: [35, 39], text: 'A map from names to functions — a simple command dispatcher. `ops["add"](3, 4)` looks up the func and calls it.' },
		{ lines: [42, 46], text: 'An unset func variable is `nil`. Comparing with `nil` is the only comparison allowed. Standard-library functions like `strings.ToUpper` are ordinary func values too.' },
	],
	mistakes: [
		{
			title: 'Comparing two functions',
			wrong: `if handler == defaultHandler {
	// ...
}`,
			right: `// Compare with nil only, or track identity some other way
if handler == nil {
	handler = defaultHandler
}`,
			explanation: 'Compile error: `invalid operation: handler == defaultHandler (func can only be compared to nil)`. If you need identity, compare a name/ID stored alongside the function.',
		},
		{
			title: 'Calling a nil func',
			wrong: `var onDone func()
onDone() // panics`,
			right: `if onDone != nil {
	onDone()
}`,
			explanation: 'Runtime panic: `invalid memory address or nil pointer dereference`. Check optional callbacks before calling them, or default them to a no-op `func() {}`.',
		},
		{
			title: 'Expecting a closure to snapshot a value',
			wrong: `var fns []func()
i := 0
for i < 3 {
	fns = append(fns, func() { fmt.Println(i) })
	i++
}
for _, f := range fns {
	f() // 3 3 3
}`,
			right: `var fns []func()
for i := range 3 {
	fns = append(fns, func() { fmt.Println(i) })
}
for _, f := range fns {
	f() // 0 1 2
}`,
			explanation: 'All three closures captured the **one** variable `i` declared outside the loop, which is 3 by the time they run. Go 1.22’s per-iteration variables only apply to variables declared **by the for statement itself**. Declare the variable in the loop header, or copy it inside the body (`i := i`).',
		},
		{
			title: 'Forgetting to call the function you just wrote',
			wrong: `defer func() {
	fmt.Println("cleanup")
}`,
			right: `defer func() {
	fmt.Println("cleanup")
}()`,
			explanation: 'A function literal is just a value until you call it. Without the trailing `()` the compiler reports `expression in defer must be function call` (and for `go`, `expression in go must be function call`).',
		},
	],
	bestPractices: [
		'Accept small function parameters (`func(T) bool`) instead of defining one-method interfaces for simple callbacks.',
		'Keep closures short; if a literal grows beyond a few lines, give it a name as a top-level function.',
		'Be deliberate about what a closure captures — especially when it runs later (defer, goroutines, callbacks).',
		'Check optional func fields/vars against `nil` before calling them, or default them to no-ops.',
		'Define a named func type (`type HandlerFunc func(...)`) when the signature appears repeatedly.',
	],
	quiz: [
		{
			kind: 'predict',
			prompt: 'What does this print?',
			code: `package main

import "fmt"

func counter() func() int {
	n := 0
	return func() int {
		n++
		return n
	}
}

func main() {
	a := counter()
	b := counter()
	fmt.Println(a(), a(), b(), a())
}
`,
			answer: '1 2 1 3',
			explanation: 'Each `counter()` call creates its own `n`. `a` and `b` never share state. Arguments are evaluated left to right.',
		},
		{
			kind: 'predict',
			prompt: 'What does this print?',
			code: `package main

import "fmt"

func main() {
	x := 1
	show := func() { fmt.Println("x =", x) }
	x = 2
	show()
	inc := func() { x++ }
	inc()
	inc()
	fmt.Println(x)
}
`,
			answer: `x = 2
4`,
			explanation: 'Closures share the variable: `show` sees the update to 2, and `inc` modifies the outer `x` directly.',
		},
		{
			kind: 'mcq',
			prompt: 'Which of these is valid Go?',
			options: [
				'`f == g` where both are `func()`',
				'`map[func()]string{}`',
				'`f == nil` where `f` is a `func()`',
				'`switch f { case g: }` with funcs',
			],
			answer: 2,
			explanation: 'Func values are comparable only to `nil`. Because they are not comparable, they also cannot be map keys or switch-case operands against other funcs.',
		},
		{
			kind: 'findbug',
			prompt: 'This program compiles but crashes at runtime. Click the line that panics.',
			code: `package main

import "fmt"

type Config struct {
	OnStart func(name string)
}

func start(c Config, name string) {
	fmt.Println("starting", name)
	c.OnStart(name)
}

func main() {
	start(Config{}, "server")
}
`,
			bugLines: [11],
			explanation: '`OnStart` was never set, so it is `nil`, and calling a nil func panics. Guard it: `if c.OnStart != nil { c.OnStart(name) }`.',
		},
	],
	exercises: [
		{
			id: 'l1-func-closures-acc',
			title: 'Running total',
			kind: 'complete',
			difficulty: 'easy',
			prompt: 'Implement `makeAccumulator() func(int) int`. Each returned function keeps its own running total: every call adds its argument and returns the new total. Two accumulators must be independent.',
			starter: `package main

import "fmt"

func makeAccumulator() func(int) int {
	// TODO: declare state, return a closure that updates it
	return func(x int) int { return x }
}

func main() {
	acc := makeAccumulator()
	fmt.Println(acc(10), acc(5), acc(-3))
}
`,
			solution: `package main

import "fmt"

func makeAccumulator() func(int) int {
	total := 0
	return func(x int) int {
		total += x
		return total
	}
}

func main() {
	acc := makeAccumulator()
	fmt.Println(acc(10), acc(5), acc(-3))
}
`,
			hints: [
				'Declare `total := 0` inside `makeAccumulator`, before the `return`.',
				'The returned literal can modify `total`; it lives on after `makeAccumulator` returns.',
			],
			check: {
				type: 'test',
				testCode: `package main

import "testing"

func TestAccumulator(t *testing.T) {
	a := makeAccumulator()
	b := makeAccumulator()
	if got := a(10); got != 10 {
		t.Fatalf("a(10) = %d, want 10", got)
	}
	if got := a(5); got != 15 {
		t.Fatalf("a(5) = %d, want 15", got)
	}
	if got := b(1); got != 1 {
		t.Fatalf("b(1) = %d, want 1 (accumulators must be independent)", got)
	}
	if got := a(-3); got != 12 {
		t.Fatalf("a(-3) = %d, want 12", got)
	}
}
`,
			},
			expectedOutputDescription: '`acc(10), acc(5), acc(-3)` returns `10 15 12`, and a second accumulator starts from zero.',
		},
		{
			id: 'l1-func-closures-compose',
			title: 'Compose functions',
			kind: 'challenge',
			difficulty: 'medium',
			prompt: 'Implement `compose(fs ...func(int) int) func(int) int` returning a function that applies the given functions **right to left**: `compose(f, g, h)(x) == f(g(h(x)))`. With no functions it returns the identity function.',
			starter: `package main

import "fmt"

func compose(fs ...func(int) int) func(int) int {
	// TODO
	return nil
}

func main() {
	inc := func(x int) int { return x + 1 }
	double := func(x int) int { return x * 2 }
	fmt.Println(compose(inc, double)(5))
}
`,
			solution: `package main

import "fmt"

func compose(fs ...func(int) int) func(int) int {
	return func(x int) int {
		for i := len(fs) - 1; i >= 0; i-- {
			x = fs[i](x)
		}
		return x
	}
}

func main() {
	inc := func(x int) int { return x + 1 }
	double := func(x int) int { return x * 2 }
	fmt.Println(compose(inc, double)(5))
}
`,
			hints: [
				'Return a closure `func(x int) int { ... }` that captures `fs`.',
				'Inside it, loop over `fs` from the **last** index down to 0, replacing `x` with `fs[i](x)` each time.',
				'With no functions the loop does nothing and `x` is returned unchanged — the identity.',
			],
			check: {
				type: 'test',
				testCode: `package main

import "testing"

func TestCompose(t *testing.T) {
	inc := func(x int) int { return x + 1 }
	double := func(x int) int { return x * 2 }
	square := func(x int) int { return x * x }
	if f := compose(); f == nil || f(7) != 7 {
		t.Fatalf("compose() must be the identity")
	}
	if got := compose(inc, double)(5); got != 11 {
		t.Errorf("compose(inc, double)(5) = %d, want 11", got)
	}
	if got := compose(double, inc)(5); got != 12 {
		t.Errorf("compose(double, inc)(5) = %d, want 12", got)
	}
	if got := compose(square, inc, double)(3); got != 49 {
		t.Errorf("compose(square, inc, double)(3) = %d, want 49", got)
	}
}
`,
			},
			expectedOutputDescription: '`compose(inc, double)(5)` is `inc(double(5))` = 11; an empty compose is the identity.',
		},
	],
	summary: [
		'Functions are values with types like `func(int) int`; their zero value is `nil`.',
		'Function literals that reference outer variables are closures — they capture variables, not values.',
		'Captured variables live as long as a closure can reach them; escape analysis decides heap vs stack.',
		'Func values compare only with `nil`, so they can’t be map keys.',
		'Closures replace many small classes: counters, callbacks, middleware, deferred cleanup.',
	],
	furtherReading: [
		{ title: 'The Go spec: Function literals', url: 'https://go.dev/ref/spec#Function_literals', kind: 'spec' },
		{ title: 'The Go spec: Function types', url: 'https://go.dev/ref/spec#Function_types', kind: 'spec' },
		{ title: 'A Tour of Go: Function closures', url: 'https://go.dev/tour/moretypes/25', kind: 'tutorial' },
		{ title: 'Codewalk: First-Class Functions in Go', url: 'https://go.dev/doc/codewalk/functions/', kind: 'official' },
		{ title: 'Go by Example: Closures', url: 'https://gobyexample.com/closures', kind: 'tutorial' },
	],
  thinking: {
    model: 'A closure is a function plus a backpack holding *references* to the variables it uses from outside, not copies of their values. Whoever holds the function holds the backpack, so those variables live as long as the function does and every holder sees the same ones.',
    questions: [
      'Which outer variables does this function literal use?',
      'Does it need the variable itself (shared, live) or its value at this moment (copy it first)?',
      'Who else can change that variable, and could that happen concurrently?',
      'Can this func value ever be nil when it is called?',
    ],
    approach: [
      'List every free variable the literal mentions.',
      'For each one, decide: share it, or copy it into a local or parameter now.',
      'Follow where the closure is stored or passed; that is how long the variables live.',
      'If several goroutines call it, protect the captured state.',
    ],
    rulesOfThumb: [
      'Pass values as parameters when you want a snapshot; capture when you want shared state.',
      'Closures make small stateful helpers (counters, middleware) without a struct; use a struct when the state grows.',
      'Functions are comparable only to nil; compare behaviour in tests, not function values.',
    ],
    misconceptions: [
      {
        myth: 'A closure copies the values of outer variables when it is created.',
        reality: 'It captures the variables themselves; later changes on either side are visible to both.',
      },
    ],
    models: ['where-is-the-state', 'run-it-in-your-head'],
  },
}
