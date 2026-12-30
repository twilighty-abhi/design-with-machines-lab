import type { Lesson } from '../../../types/content.ts'

export const lesson: Lesson = {
	id: 'l1-flow-for',
	moduleId: 'l1-m7-control-flow',
	title: 'for loops, break and continue',
	minutes: 14,
	glossary: ['for-loop', 'label', 'loop-variable', 'short-variable-declaration'],
	objectives: [
		'Write all three forms of Go’s only loop: three-clause, condition-only and infinite',
		'Use break and continue, and labeled break/continue for nested loops',
		'Explain per-iteration loop variables (Go 1.22+) and why they matter for closures',
		'Recognise the syntax errors people coming from C, Java or Python hit first',
	],
	skills: ['fundamentals'],
	intro: `Go has exactly **one loop keyword: \`for\`**. There is no \`while\`, no \`do … while\`, and no \`foreach\` keyword. Instead \`for\` comes in three shapes:

- **Three-clause**: \`for i := 0; i < n; i++ { }\` — C-style init; condition; post.
- **Condition-only**: \`for cond { }\` — this *is* Go’s while loop.
- **Infinite**: \`for { }\` — exit with \`break\` or \`return\`.

A fourth form, \`for … range\`, iterates over collections and gets its own lesson next.

Why one keyword? Fewer constructs means less to learn and fewer style arguments, and every loop is instantly recognisable. Go leans on the same idea elsewhere: \`++\` and \`--\` are **statements**, not expressions, so \`x = i++\` and the subtle pre/post-increment puzzles of C do not exist.

For nested loops, Go adds **labels**: \`break outer\` and \`continue outer\` act on a named enclosing loop, which removes the need for “found” flags or \`goto\`.`,
	analogy: `Think of a **treadmill with one control panel**. Set a lap count and it counts laps (three-clause); set a target heart rate and it runs until you reach it (condition-only); or just press start and stop it yourself (infinite). Same machine, three settings — Go doesn’t ship three treadmills.`,
	visual: {
		spec: { kind: 'flow', props: { program: 'break-continue' } },
		caption: `Step through a loop and watch the two exits: \`continue\` jumps back to the **post statement and condition** (the iteration is skipped, the loop goes on), while \`break\` jumps **past the loop** entirely.`,
	},
	internals: `**Spec guarantees.**

- In \`for init; cond; post\`, \`init\` runs once, \`cond\` is checked before every iteration, and \`post\` runs after each iteration — including after \`continue\`. Any clause may be omitted; \`for ;; {}\` is just \`for {}\` (gofmt removes the semicolons).
- \`init\` may be a short variable declaration but \`post\` may not, and each clause is a single simple statement. Use parallel assignment for two counters: \`for i, j := 0, n-1; i < j; i, j = i+1, j-1\`.
- **Per-iteration variables (Go 1.22+).** Variables declared by the init statement are *fresh for each iteration*: each iteration gets its own \`i\`, initialised from the previous iteration’s value before \`post\` runs. Before Go 1.22 one \`i\` was shared by all iterations, so closures and goroutines capturing it all saw the final value. The new semantics apply to packages in a module whose \`go.mod\` declares \`go 1.22\` or later.
- \`break\` terminates the innermost \`for\`, \`switch\` or \`select\`; \`continue\` advances the innermost \`for\`. With a label, both act on the labeled \`for\` (for \`break\`, a labeled \`switch\`/\`select\` too).
- An unused label is a compile error (\`label outer defined and not used\`).

**gc implementation details.** A \`for\` compiles to a conditional jump at the top (or bottom) and an unconditional jump back — no iterator objects. Per-iteration variables cost nothing unless captured: if a closure captures \`i\`, escape analysis may place each iteration’s copy on the heap; otherwise it stays in a register or stack slot.`,
	example: {
		code: `package main

import "fmt"

func main() {
	// 1. Three-clause loop: init; condition; post.
	sum := 0
	for i := 1; i <= 5; i++ {
		sum += i
	}
	fmt.Println("sum 1..5:", sum)

	// 2. Condition-only loop: Go's "while".
	n, steps := 27, 0
	for n != 1 {
		if n%2 == 0 {
			n /= 2
		} else {
			n = 3*n + 1
		}
		steps++
	}
	fmt.Println("collatz(27) steps:", steps)

	// 3. Infinite loop, left with break.
	x := 1
	for {
		x *= 3
		if x > 100 {
			break
		}
	}
	fmt.Println("first power of 3 over 100:", x)

	// 4. continue skips the rest of the body; the post statement still runs.
	for i := 0; i < 10; i++ {
		if i%4 != 0 {
			continue
		}
		fmt.Println("multiple of 4:", i)
	}

	// 5. A labeled break exits the outer loop from inside the inner one.
outer:
	for i := 1; i <= 9; i++ {
		for j := i; j <= 9; j++ {
			if i*j == 24 {
				fmt.Println("found:", i, j)
				break outer
			}
		}
	}
}
`,
		runnable: true,
		expectedOutput: `sum 1..5: 15
collatz(27) steps: 111
first power of 3 over 100: 243
multiple of 4: 0
multiple of 4: 4
multiple of 4: 8
found: 3 8`,
	},
	walkthrough: [
		{ lines: [7, 11], text: 'Classic three-clause loop. `i` exists only inside the loop. `i++` is a statement — it cannot be used as a value.' },
		{ lines: [14, 23], text: 'The condition-only form is Go’s while loop: it runs until `n` reaches 1. The loop body is responsible for making progress.' },
		{ lines: [26, 33], text: '`for {}` runs forever; `break` leaves it once `x` exceeds 100 (3 → 9 → 27 → 81 → 243).' },
		{ lines: [36, 41], text: '`continue` skips the `Println` for non-multiples of 4. The post statement `i++` still runs, so the loop advances.' },
		{ lines: [44, 46], text: 'A label (`outer:`) names the outer loop. gofmt outdents labels by one level.' },
		{ lines: [47, 50], text: 'At i=3, j=8 the product is 24. `break outer` exits **both** loops in one step; a plain `break` would only end the inner loop and the outer loop would keep searching.' },
	],
	mistakes: [
		{
			title: 'Writing while',
			wrong: `i := 0
while i < 3 {
	i++
}`,
			right: `i := 0
for i < 3 {
	i++
}`,
			explanation: '`while` is not a keyword, so the parser sees an identifier followed by junk: `syntax error: unexpected name i at end of statement`. Use `for cond {}`.',
		},
		{
			title: 'Declaring two loop variables with a comma',
			wrong: `for i := 0, j := 3; i < j; i++ {
}`,
			right: `for i, j := 0, 3; i < j; i, j = i+1, j-1 {
}`,
			explanation: 'The init clause is one simple statement: `syntax error: unexpected :=, expected {`. Declare both with one `:=` and update both with a parallel assignment in the post clause.',
		},
		{
			title: 'Using ++ as an expression',
			wrong: `x = i++`,
			right: `i++
x = i`,
			explanation: '`++` and `--` are statements in Go, and there is no prefix form: `syntax error: unexpected ++ at end of statement`.',
		},
		{
			title: 'break inside switch or select inside a loop',
			wrong: `for {
	switch next() {
	case "done":
		break // exits the switch, loop continues forever
	}
}`,
			right: `loop:
for {
	switch next() {
	case "done":
		break loop
	}
}`,
			explanation: '`break` binds to the innermost `for`, `switch` or `select`. Use a labeled break (or move the loop into a function and `return`).',
		},
	],
	bestPractices: [
		'Use `for cond {}` for while-style loops and `for {}` with an explicit exit for event loops.',
		'Prefer `for i := range n` (Go 1.22+, next lesson) over `for i := 0; i < n; i++` when you just need 0..n-1.',
		'Use labeled break/continue instead of boolean “found” flags in nested loops; name labels for intent (`outer`, `search`, `retry`).',
		'Keep loop bodies short; extract a function when a body grows — `return` from a helper is often clearer than labels.',
	],
	quiz: [
		{
			kind: 'predict',
			prompt: 'What does this print?',
			code: `package main

import "fmt"

func main() {
	for i := 0; i < 5; i++ {
		if i == 2 {
			continue
		}
		if i == 4 {
			break
		}
		fmt.Println(i)
	}
}
`,
			answer: `0
1
3`,
			explanation: '`continue` skips printing 2 but `i++` still runs. At 4 the loop breaks before printing.',
		},
		{
			kind: 'predict',
			prompt: 'Go 1.22+ semantics (this module uses `go 1.27`). What does it print?',
			code: `package main

import "fmt"

func main() {
	var prints []func()
	for i := 0; i < 3; i++ {
		prints = append(prints, func() { fmt.Println(i) })
	}
	for _, p := range prints {
		p()
	}
}
`,
			answer: `0
1
2`,
			explanation: 'Since Go 1.22 each iteration has its own `i`, so each closure captured a different variable. Under the old (pre-1.22) semantics all three closures shared one `i` and would print `3 3 3`.',
		},
		{
			kind: 'mcq',
			prompt: 'Which of these is valid Go?',
			options: ['`while x < 10 { x++ }`', '`do { x++ } while (x < 10)`', '`for x < 10 { x++ }`', '`for (x < 10) x++`'],
			answer: 2,
			explanation: 'Go only has `for`. The condition-only form `for cond { }` is the while loop; parentheses are unnecessary and braces are mandatory.',
		},
		{
			kind: 'findbug',
			prompt: 'This program never finishes. Click the line responsible.',
			code: `package main

import "fmt"

func main() {
	i := 0
	for i < 3 {
		fmt.Println("tick", i)
	}
	fmt.Println("done")
}
`,
			bugLines: [7, 8],
			explanation: 'A condition-only loop has no post statement, so the body must make progress. Nothing changes `i`, so `i < 3` stays true forever. Add `i++` in the body (or use the three-clause form).',
		},
	],
	exercises: [
		{
			id: 'l1-flow-for-primes',
			title: 'Primes with a labeled continue',
			kind: 'complete',
			difficulty: 'medium',
			prompt: `Print every prime number below 30, one per line, in increasing order.

Use two nested loops: the outer over candidates \`n\`, the inner over divisors \`d\` while \`d*d <= n\`. When a divisor is found, skip straight to the next candidate with a **labeled continue**.`,
			starter: `package main

import "fmt"

func main() {
	// TODO: print the primes below 30, one per line
	fmt.Println()
}
`,
			solution: `package main

import "fmt"

func main() {
next:
	for n := 2; n < 30; n++ {
		for d := 2; d*d <= n; d++ {
			if n%d == 0 {
				continue next
			}
		}
		fmt.Println(n)
	}
}
`,
			hints: [
				'Put a label such as `next:` on the line before the outer `for`.',
				'Inside the inner loop, `if n%d == 0 { continue next }` abandons this candidate.',
				'If the inner loop finishes without finding a divisor, the number is prime — print it after the inner loop.',
			],
			check: { type: 'output', expected: '2\n3\n5\n7\n11\n13\n17\n19\n23\n29' },
			expectedOutputDescription: 'The ten primes 2 … 29, one per line.',
		},
		{
			id: 'l1-flow-for-digitsum',
			title: 'Digit sum with a while-style loop',
			kind: 'challenge',
			difficulty: 'easy',
			prompt: 'Implement `digitSum(n int) int` returning the sum of the decimal digits of `n` (assume `n >= 0`). Use a condition-only `for` loop with `%` and `/` — no strings.',
			starter: `package main

import "fmt"

func digitSum(n int) int {
	// TODO
	return 0
}

func main() {
	fmt.Println(digitSum(1234))
}
`,
			solution: `package main

import "fmt"

func digitSum(n int) int {
	sum := 0
	for n > 0 {
		sum += n % 10
		n /= 10
	}
	return sum
}

func main() {
	fmt.Println(digitSum(1234))
}
`,
			hints: [
				'`n % 10` is the last digit; `n / 10` drops it.',
				'Loop `for n > 0 { ... }` — modifying the parameter `n` is fine; it is a local copy.',
			],
			check: {
				type: 'test',
				testCode: `package main

import "testing"

func TestDigitSum(t *testing.T) {
	cases := []struct{ in, want int }{{0, 0}, {7, 7}, {10, 1}, {1234, 10}, {99999, 45}, {1000000, 1}}
	for _, c := range cases {
		if got := digitSum(c.in); got != c.want {
			t.Errorf("digitSum(%d) = %d, want %d", c.in, got, c.want)
		}
	}
}
`,
			},
			expectedOutputDescription: 'All cases pass, including 0 and numbers containing zeros.',
		},
	],
	summary: [
		'`for` is Go’s only loop: three-clause, condition-only (while), and infinite `for {}`.',
		'`++`/`--` are statements; use parallel assignment for multiple loop variables.',
		'`continue` still runs the post statement; `break` exits the innermost for/switch/select.',
		'Labels let `break`/`continue` target an outer loop.',
		'Since Go 1.22, loop variables are per-iteration, so closures capture distinct values.',
	],
	furtherReading: [
		{ title: 'The Go spec: For statements', url: 'https://go.dev/ref/spec#For_statements', kind: 'spec' },
		{ title: 'The Go spec: Break statements', url: 'https://go.dev/ref/spec#Break_statements', kind: 'spec', note: 'Also see Continue and Labeled statements.' },
		{ title: 'Fixing For Loops in Go 1.22', url: 'https://go.dev/blog/loopvar-preview', kind: 'blog', note: 'Why per-iteration loop variables were introduced.' },
		{ title: 'Go by Example: For', url: 'https://gobyexample.com/for', kind: 'tutorial' },
	],
  thinking: {
    model: 'Every loop is three answers: where do I start, when do I stop, how do I move forward. Go\'s single `for` keyword just lets you leave out the answers you do not need. If you cannot name the step that brings you closer to stopping, the loop may never end.',
    questions: [
      'What is the loop variable\'s start value, stop condition and step?',
      'Does every iteration make progress toward the stop condition?',
      'What is the state just before the loop and just after it ends?',
      'Which loop does each `break` and `continue` apply to, especially inside a `switch` or `select`?',
    ],
    approach: [
      'Write the stop condition first, then the step that moves toward it.',
      'Trace the first two iterations and the last one by hand.',
      'Check the off-by-one edges: empty input, one element, the final index.',
      'Use a label when you need to break or continue an outer loop.',
    ],
    rulesOfThumb: [
      'Prefer `range` for collections and plain counting; use the three-clause form when the step is unusual.',
      'An infinite `for {}` must have a clear exit (`return`, `break`, a context cancel).',
      'Keep loop bodies short; extract a function when the body needs its own name.',
    ],
    misconceptions: [
      {
        myth: 'Go has no while loop.',
        reality: '`for cond { }` is Go\'s while loop; it just uses the same keyword.',
      },
    ],
    models: ['run-it-in-your-head', 'invariants-first'],
  },
}
