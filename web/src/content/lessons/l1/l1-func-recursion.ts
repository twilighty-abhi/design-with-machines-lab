import type { Lesson } from '../../../types/content.ts'

const traceCode = `package main

import "fmt"

func factorial(n int) int {
	if n <= 1 {
		return 1
	}
	return n * factorial(n-1)
}

func main() {
	fmt.Println(factorial(3))
}`

const M = { func: 'main', vars: [] }
const f = (n: number, extra: { result?: string; changed?: boolean } = {}) => ({
	func: `factorial(${n})`,
	vars: [
		{ name: 'n', type: 'int', value: String(n), changed: extra.changed && !extra.result },
		...(extra.result ? [{ name: 'returns', type: 'int', value: extra.result, changed: true }] : []),
	],
})

export const lesson: Lesson = {
	id: 'l1-func-recursion',
	moduleId: 'l1-m8-functions',
	title: 'Recursion',
	minutes: 12,
	glossary: ['recursion', 'call-stack', 'goroutine-stack'],
	objectives: [
		'Write recursive functions with a correct base case and a shrinking recursive case',
		'Picture the call stack growing and unwinding during recursion',
		'Explain Go’s growable goroutine stacks, the 1 GB default limit and why there is no tail-call guarantee',
		'Recognise when recursion is the right tool and when a loop (or memoisation) is better',
	],
	skills: ['fundamentals', 'data-structures'],
	intro: `A function is **recursive** when it calls itself. Every correct recursive function has two parts:

- a **base case** that answers directly without recursing, and
- a **recursive case** that reduces the problem to a *smaller* instance and calls itself on it.

Recursion shines when the data or the problem is itself recursive: trees (file systems, ASTs, JSON), divide-and-conquer algorithms (merge sort, binary search), backtracking (permutations, puzzles). The code mirrors the structure, so it is often shorter and easier to prove correct than an explicit loop with a hand-managed stack.

Go supports recursion — and mutual recursion between functions — with no special syntax or forward declarations. Two Go-specific facts shape how you use it:

1. **Stacks grow dynamically.** Each goroutine starts with a small stack that the runtime grows as needed, so deep recursion (tens of thousands of frames) is fine. But there is a ceiling: by default a single goroutine stack may grow to **1 GB on 64-bit systems** (250 MB on 32-bit), after which the program dies with \`fatal error: stack overflow\`.
2. **No tail-call optimisation is guaranteed.** Unlike Scheme, Go never promises to reuse a frame for a call in tail position. Every call costs a frame, so “infinite” recursion is never an acceptable loop substitute — write a \`for\` loop instead.`,
	analogy: `Recursion is like a **stack of Russian dolls** you open to find a note at the very centre. You keep opening (calling) — each doll waiting, half-open, on the table (a stack frame) — until the smallest doll holds the answer (the base case). Then you close them back up in reverse order, each one adding its part of the result as it closes.`,
	visual: {
		spec: {
			kind: 'exec',
			props: {
				title: 'factorial(3): the stack grows, then unwinds',
				code: traceCode,
				steps: [
					{ line: 13, note: '`main` calls `factorial(3)`: a new frame is pushed with its own `n`.', frames: [M, f(3, { changed: true })] },
					{ line: 6, note: '`3 <= 1` is false: not the base case.', frames: [M, f(3)] },
					{ line: 9, note: 'To compute `3 * factorial(2)`, the multiplication must wait. A second frame is pushed — a separate `n`, equal to 2.', frames: [M, f(3), f(2, { changed: true })] },
					{ line: 9, note: '`factorial(2)` is not a base case either, so it pushes `factorial(1)`. Three `factorial` frames are now live, each with its own `n`.', frames: [M, f(3), f(2), f(1, { changed: true })] },
					{ line: 6, note: '`1 <= 1` is true — the **base case**. Recursion stops growing here.', frames: [M, f(3), f(2), f(1)] },
					{ line: 7, note: '`factorial(1)` returns 1 without recursing. Its frame is about to be popped.', frames: [M, f(3), f(2), f(1, { result: '1' })] },
					{ line: 9, note: 'Unwinding: `factorial(2)` resumes the pending multiplication `2 * 1` and returns 2.', frames: [M, f(3), f(2, { result: '2' })] },
					{ line: 9, note: '`factorial(3)` resumes: `3 * 2` = 6.', frames: [M, f(3, { result: '6' })] },
					{ line: 13, note: 'All factorial frames are gone; `main` prints 6.', frames: [M], output: '6\n' },
				],
			},
		},
		caption: `Each call gets **its own frame and its own \`n\`**; nothing is shared between levels. The stack grows until the base case, then shrinks as each pending multiplication completes. Frames are drawn bottom (\`main\`) to top (most recent call).`,
	},
	internals: `**Spec.** The language spec says nothing special about recursion: a function may call itself or any other function declared anywhere in the package. It makes **no promise of tail-call elimination**, and gc does not do it in general — every call, including one in tail position, gets its own frame.

**Runtime implementation details (gc).**

- Each goroutine starts with a small stack: at least 2 KB, and since Go 1.19 the runtime sizes new stacks from the average stack usage it has observed, so it may start a little larger. Since Go 1.3 stacks are **contiguous**: when a function’s prologue detects there isn’t enough room, the runtime allocates a stack twice as large, copies the old frames into it, and fixes up pointers into the stack. This is why goroutines are cheap to create yet can still recurse deeply. Stacks can also shrink during garbage collection.
- The maximum stack size per goroutine defaults to **1 GB on 64-bit and 250 MB on 32-bit systems**, as documented by \`runtime/debug.SetMaxStack\`, which can change it. Exceeding it prints \`runtime: goroutine stack exceeds 1000000000-byte limit\` and \`fatal error: stack overflow\` — a fatal error, **not** a panic, so \`recover\` cannot catch it.
- Recursive functions are generally not inlined, so each level pays a real call.

**Cost model.** Recursion depth equals stack usage: depth 1,000,000 with a 100-byte frame is ~100 MB of stack. Breadth matters too: naive Fibonacci makes ~fib(n) calls (exponential); caching results (**memoisation**) or iterating makes it linear.`,
	deepDive: `**Turning recursion into iteration.** Any recursion can be rewritten with an explicit stack (a slice you push to and pop from). Do this when depth is driven by untrusted or unbounded input — e.g. walking a user-supplied deeply nested JSON document or a linked list with millions of nodes — so that pathological input produces an error instead of a crash.

**Memoisation sketch.**
\`\`\`go
func fibMemo(n int, memo map[int]int) int {
	if n < 2 {
		return n
	}
	if v, ok := memo[n]; ok {
		return v
	}
	memo[n] = fibMemo(n-1, memo) + fibMemo(n-2, memo)
	return memo[n]
}
\`\`\``,
	example: {
		code: `package main

import "fmt"

func factorial(n int) int {
	if n <= 1 {
		return 1 // base case
	}
	return n * factorial(n-1) // recursive case: a smaller problem
}

// hanoi moves n disks from one peg to another: naturally recursive.
func hanoi(n int, from, to, via string) {
	if n == 0 {
		return
	}
	hanoi(n-1, from, via, to)
	fmt.Println("move disk", n, "from", from, "to", to)
	hanoi(n-1, via, to, from)
}

var calls int

// fibNaive recomputes the same subproblems again and again.
func fibNaive(n int) int {
	calls++
	if n < 2 {
		return n
	}
	return fibNaive(n-1) + fibNaive(n-2)
}

// fibIter does the same job in a loop with constant stack use.
func fibIter(n int) int {
	a, b := 0, 1
	for range n {
		a, b = b, a+b
	}
	return a
}

func main() {
	fmt.Println("5! =", factorial(5))
	hanoi(2, "A", "C", "B")
	f := fibNaive(25)
	fmt.Println("fib(25) =", f, "calls:", calls)
	fmt.Println("fib(90) =", fibIter(90))
}
`,
		runnable: true,
		expectedOutput: `5! = 120
move disk 1 from A to B
move disk 2 from A to C
move disk 1 from B to C
fib(25) = 75025 calls: 242785
fib(90) = 2880067194370816120`,
	},
	walkthrough: [
		{ lines: [5, 10], text: 'The classic shape: base case first, then a recursive call on a strictly smaller input (`n-1`), so every chain of calls reaches the base case.' },
		{ lines: [13, 20], text: 'Towers of Hanoi: move n-1 disks out of the way, move the largest, move the n-1 disks back on top. The recursive version is three lines; an iterative one is far harder to read.' },
		{ lines: [22, 31], text: '`fibNaive` calls itself twice per level, recomputing the same values. The package-level `calls` counter shows the cost.' },
		{ lines: [34, 40], text: 'The iterative version keeps just two numbers and uses one stack frame regardless of `n`.' },
		{ lines: [45, 46], text: '`fibNaive(25)` makes **242,785** calls to compute 75,025. We call it on its own line first: in `Println("...", fibNaive(25), calls)` Go does not specify whether `calls` is read before or after the call.' },
		{ lines: [47, 47], text: '`fibIter(90)` runs 90 loop iterations instantly; `fibNaive(90)` would need on the order of 10^19 calls.' },
	],
	mistakes: [
		{
			title: 'Missing or unreachable base case',
			wrong: `func countDown(n int) {
	fmt.Println(n)
	countDown(n - 1) // never stops
}`,
			right: `func countDown(n int) {
	if n < 0 {
		return
	}
	fmt.Println(n)
	countDown(n - 1)
}`,
			explanation: 'Without a reachable base case the stack grows until the limit: `runtime: goroutine stack exceeds 1000000000-byte limit` followed by `fatal error: stack overflow`. This cannot be recovered. Also check that every input actually reaches the base case (e.g. stepping by 2 can skip `n == 0`).',
		},
		{
			title: 'Exponential recursion on overlapping subproblems',
			wrong: `func fib(n int) int {
	if n < 2 {
		return n
	}
	return fib(n-1) + fib(n-2) // fib(50) takes minutes
}`,
			right: `func fib(n int) int {
	a, b := 0, 1
	for range n {
		a, b = b, a+b
	}
	return a
}`,
			explanation: 'The same subproblems are recomputed exponentially many times. Use iteration or memoisation (cache results in a map or slice).',
		},
		{
			title: 'Relying on tail calls to save stack',
			wrong: `func sumTo(n, acc int) int {
	if n == 0 {
		return acc
	}
	return sumTo(n-1, acc+n) // still one frame per call
}
// sumTo(100_000_000, 0) uses gigabytes of stack`,
			right: `func sumTo(n int) int {
	acc := 0
	for i := 1; i <= n; i++ {
		acc += i
	}
	return acc
}`,
			explanation: 'Go does not guarantee tail-call elimination, so accumulator-style recursion still uses one frame per level and can overflow on large inputs. Use a loop.',
		},
	],
	bestPractices: [
		'Write the base case first, and make sure each recursive call moves strictly toward it.',
		'Use recursion for naturally recursive structures (trees, nested data, divide and conquer) where depth is bounded (often ~log n).',
		'Use loops for linear processes (counting, summing, walking lists) — Go has no tail-call guarantee.',
		'Memoise or iterate when subproblems overlap (Fibonacci, many DP problems).',
		'For depth controlled by external input, use an explicit stack or enforce a depth limit and return an error.',
	],
	quiz: [
		{
			kind: 'predict',
			prompt: 'What does this print?',
			code: `package main

import "fmt"

func show(n int) {
	if n == 0 {
		return
	}
	fmt.Println("down", n)
	show(n - 1)
	fmt.Println("up", n)
}

func main() {
	show(2)
}
`,
			answer: `down 2
down 1
up 1
up 2`,
			explanation: 'Code before the recursive call runs as the stack grows; code after it runs as the stack unwinds, in reverse order.',
		},
		{
			kind: 'findbug',
			prompt: '`sumEvens(5)` never returns and eventually crashes. Click the line with the bug.',
			code: `package main

import "fmt"

// sumEvens returns n + (n-2) + (n-4) + ... down to 0.
func sumEvens(n int) int {
	if n == 0 {
		return 0
	}
	return n + sumEvens(n-2)
}

func main() {
	fmt.Println(sumEvens(4))
	fmt.Println(sumEvens(5))
}
`,
			bugLines: [7],
			explanation: 'For odd `n` the sequence goes 5, 3, 1, -1, … and skips 0, so the base case is never reached. Use `if n <= 0`.',
		},
		{
			kind: 'mcq',
			prompt: 'A goroutine recurses without a base case. What happens with default settings on 64-bit Linux?',
			options: [
				'Go converts the tail call into a loop and it runs forever',
				'It panics with a stack overflow that `recover` can catch',
				'Its stack grows until about 1 GB, then the program dies with “fatal error: stack overflow”',
				'It is limited to 8 MB like a C thread and segfaults',
			],
			answer: 2,
			explanation: 'Goroutine stacks grow dynamically up to the max set by `debug.SetMaxStack` (default 1 GB on 64-bit). Exceeding it is a fatal runtime error, not a recoverable panic.',
		},
		{
			kind: 'mcq',
			prompt: 'Which is true about tail calls in Go?',
			options: [
				'The spec guarantees tail-call elimination',
				'gc eliminates tail calls only for self-recursion',
				'There is no tail-call elimination guarantee; each call uses a stack frame',
				'Tail calls are a compile error',
			],
			answer: 2,
			explanation: 'Go makes no promise of tail-call optimisation. Write loops for long-running iterative processes.',
		},
	],
	exercises: [
		{
			id: 'l1-func-recursion-sumdigits',
			title: 'Recursive digit sum',
			kind: 'complete',
			difficulty: 'easy',
			prompt: 'Implement `sumDigits(n int) int` **recursively** (no loops). Assume `n >= 0`. Base case: a single digit. Recursive case: last digit plus `sumDigits` of the rest.',
			starter: `package main

import "fmt"

func sumDigits(n int) int {
	// TODO: base case, then recursive case
	return n
}

func main() {
	fmt.Println(sumDigits(9045))
}
`,
			solution: `package main

import "fmt"

func sumDigits(n int) int {
	if n < 10 {
		return n
	}
	return n%10 + sumDigits(n/10)
}

func main() {
	fmt.Println(sumDigits(9045))
}
`,
			hints: [
				'If `n < 10`, the answer is `n` itself.',
				'`n % 10` is the last digit and `n / 10` is the number without it.',
				'Return `n%10 + sumDigits(n/10)`.',
			],
			check: {
				type: 'test',
				testCode: `package main

import "testing"

func TestSumDigits(t *testing.T) {
	cases := []struct{ in, want int }{{0, 0}, {7, 7}, {10, 1}, {9045, 18}, {999999, 54}}
	for _, c := range cases {
		if got := sumDigits(c.in); got != c.want {
			t.Errorf("sumDigits(%d) = %d, want %d", c.in, got, c.want)
		}
	}
}
`,
			},
			expectedOutputDescription: '`sumDigits(9045)` is 18; single digits return themselves.',
		},
		{
			id: 'l1-func-recursion-bsearch',
			title: 'Recursive binary search',
			kind: 'challenge',
			difficulty: 'medium',
			prompt: `Implement \`search(xs []int, target, lo, hi int) int\` that returns the index of \`target\` in the **sorted** slice \`xs\`, searching only the half-open range \`[lo, hi)\`, or \`-1\` if it is absent. It must be recursive: look at the middle element and recurse into one half.

Callers use it as \`search(xs, target, 0, len(xs))\`. Recursion depth is only about log₂(n) — a good fit for recursion.`,
			starter: `package main

import "fmt"

func search(xs []int, target, lo, hi int) int {
	// TODO
	return 0
}

func main() {
	xs := []int{1, 3, 5, 7, 9, 11}
	fmt.Println(search(xs, 7, 0, len(xs)), search(xs, 4, 0, len(xs)))
}
`,
			solution: `package main

import "fmt"

func search(xs []int, target, lo, hi int) int {
	if lo >= hi {
		return -1
	}
	mid := lo + (hi-lo)/2
	switch {
	case xs[mid] == target:
		return mid
	case xs[mid] < target:
		return search(xs, target, mid+1, hi)
	default:
		return search(xs, target, lo, mid)
	}
}

func main() {
	xs := []int{1, 3, 5, 7, 9, 11}
	fmt.Println(search(xs, 7, 0, len(xs)), search(xs, 4, 0, len(xs)))
}
`,
			hints: [
				'Base case: an empty range (`lo >= hi`) means the target is not there — return -1.',
				'Compute `mid := lo + (hi-lo)/2` and compare `xs[mid]` with `target`.',
				'If `xs[mid] < target`, search `[mid+1, hi)`; otherwise search `[lo, mid)`.',
			],
			check: {
				type: 'test',
				testCode: `package main

import "testing"

func TestSearch(t *testing.T) {
	xs := []int{1, 3, 5, 7, 9, 11}
	for i, v := range xs {
		if got := search(xs, v, 0, len(xs)); got != i {
			t.Errorf("search(%d) = %d, want %d", v, got, i)
		}
	}
	for _, v := range []int{0, 4, 12} {
		if got := search(xs, v, 0, len(xs)); got != -1 {
			t.Errorf("search(%d) = %d, want -1", v, got)
		}
	}
	if got := search(nil, 1, 0, 0); got != -1 {
		t.Errorf("search on empty slice = %d, want -1", got)
	}
}
`,
			},
			expectedOutputDescription: 'Finds every element at its index and returns -1 for absent values and empty input.',
		},
	],
	summary: [
		'A recursive function needs a reachable base case and a recursive case on a smaller input.',
		'Each call gets its own stack frame; the stack grows until the base case, then unwinds.',
		'Goroutine stacks start small (a few KB in gc, at least 2 KB) and grow by copying, up to 1 GB on 64-bit by default.',
		'Stack overflow is a fatal error, not a recoverable panic; Go has no tail-call guarantee.',
		'Prefer loops for linear work and memoisation for overlapping subproblems.',
	],
	furtherReading: [
		{ title: 'runtime/debug.SetMaxStack', url: 'https://pkg.go.dev/runtime/debug#SetMaxStack', kind: 'package', note: 'Documents the default 1 GB / 250 MB stack limit.' },
		{ title: 'Go 1.3 release notes (contiguous stacks)', url: 'https://go.dev/doc/go1.3', kind: 'official' },
		{ title: 'Go by Example: Recursion', url: 'https://gobyexample.com/recursion', kind: 'tutorial' },
		{ title: 'Go FAQ: Why goroutines instead of threads?', url: 'https://go.dev/doc/faq#goroutines', kind: 'official', note: 'Explains small, growable goroutine stacks.' },
	],
  thinking: {
    model: 'Recursion is trusting a smaller version of yourself: if the function is correct for every smaller input, and the base case is correct, it is correct for this one. Each call is a frame on a real stack, so depth costs memory and Go does not optimise tail calls away.',
    questions: [
      'What is the base case, and is it reachable from every input?',
      'Does each recursive call work on a strictly smaller problem?',
      'How deep can the recursion get on the largest real input?',
      'Are the same subproblems being solved more than once?',
    ],
    approach: [
      'Write the base case first.',
      'Assume the recursive call already works and write only the step that combines its answer.',
      'Trace a tiny input by hand, frame by frame, down and back up.',
      'Estimate the worst-case depth; switch to a loop or explicit stack if input size is unbounded.',
      'Memoise when subproblems overlap.',
    ],
    rulesOfThumb: [
      'Recursion fits recursive data: trees, nested JSON, divide and conquer.',
      'Do not rely on tail calls; Go grows goroutine stacks but does not eliminate tail calls.',
      'Naive recursive Fibonacci-style code is exponential; cache results or iterate.',
    ],
    misconceptions: [
      {
        myth: 'A goroutine stack can grow forever, so deep recursion is always safe.',
        reality: 'Stacks grow but have a maximum size (1 GB on 64-bit gc by default); unbounded recursion ends in a fatal stack overflow.',
      },
    ],
    models: ['run-it-in-your-head', 'invariants-first'],
  },
}
