import type { Lesson } from '../../../types/content.ts'

export const lesson: Lesson = {
	id: 'l1-flow-if',
	moduleId: 'l1-m7-control-flow',
	title: 'if and else',
	minutes: 10,
	glossary: ['if-with-init', 'scope', 'shadowing'],
	objectives: [
		'Write if / else if / else chains with Go’s mandatory braces and no parentheses',
		'Use an init statement (`if v, err := f(); err != nil`) and know exactly where its variables are visible',
		'Prefer early returns over deep else nesting (“line of sight” style)',
		'Recognise the compiler errors for non-bool conditions, misplaced else and missing return',
	],
	skills: ['fundamentals'],
	intro: `Go’s \`if\` looks familiar, with three deliberate differences: the condition has **no parentheses**, the braces are **always required** (even for one statement), and the condition must be a real \`bool\` — there is no truthiness, so \`if n\` or \`if ptr\` do not compile.

The Go-specific feature is the **init statement**: \`if x := compute(); x > 10 { ... }\`. A short statement runs first, and the variables it declares are scoped to the \`if\` and all of its \`else if\` / \`else\` branches — and nowhere else. That is what makes the ubiquitous \`if err := doThing(); err != nil { ... }\` idiom tidy: the \`err\` cannot leak into, or collide with, the rest of the function.

The problem it solves: in languages where a temporary must be declared before the \`if\`, it stays alive and in scope for the rest of the block. Go shrinks the scope to exactly where the value is needed, which also lets you reuse the name \`err\` in the next \`if\` without shadowing surprises.

Idiomatic Go code also favours **early returns**: handle the error or edge case, \`return\`, and keep the happy path un-indented down the left edge. You will see far more \`if err != nil { return ... }\` than \`else\` blocks.`,
	analogy: `An \`if\` with an init statement is like a **security checkpoint with a locker**: you get a locker (the variable) on the way in, you can use it in any of the lanes (if / else if / else), and the locker is emptied when you leave the checkpoint. Nobody further down the corridor can open it.`,
	visual: {
		spec: { kind: 'flow', props: { program: 'if-else' } },
		caption: `Pick an input and watch which branch runs. Conditions are tested **top to bottom** and the first true one wins; the rest are not evaluated. The \`else\` branch only runs when every condition above it was false.`,
	},
	internals: `**Spec guarantees.** The condition must be of boolean type. The init statement, if present, executes before the condition is evaluated. The \`if\` statement forms an *implicit block*, and each branch is another nested block — so variables from the init statement are visible in every branch but not after the closing brace. \`else if\` is not special syntax: it is just an \`else\` whose body is another \`if\` statement.

**Why braces are mandatory.** Optional braces enable the “dangling else” ambiguity and bugs like a second, mis-indented statement that looks guarded but is not. Requiring braces removes the whole class. Go’s automatic semicolon insertion is also why \`else\` must sit on the same line as the closing \`}\`: a newline after \`}\` ends the statement, and the following \`else\` is then a syntax error.

**Terminating statements.** A function with results must end in a *terminating statement*. An \`if\` counts only if it has an \`else\` and both branches terminate. That is why a function ending in \`if ... { return a } else if ... { return b }\` (no final else) gets \`missing return\`, even if you know the cases are exhaustive — the compiler does not reason about values.

**gc implementation detail.** An \`if\` compiles to a compare-and-branch; there is no runtime cost to the init statement versus declaring the variable on the line above.`,
	example: {
		code: `package main

import (
	"fmt"
	"strconv"
)

// classify uses early returns: each case exits, so no else is needed.
func classify(n int) string {
	if n < 0 {
		return "negative"
	}
	if n == 0 {
		return "zero"
	}
	return "positive"
}

// report uses an init statement: n and err exist only inside the if/else chain.
func report(s string) {
	if n, err := strconv.Atoi(s); err != nil {
		fmt.Println(s, "-> error:", err)
	} else if n > 1000 {
		fmt.Println(s, "-> too large")
	} else {
		fmt.Println(s, "->", classify(n))
	}
}

func main() {
	report("-7")
	report("0")
	report("42")
	report("5000")
	report("abc")
}
`,
		runnable: true,
		expectedOutput: `-7 -> negative
0 -> zero
42 -> positive
5000 -> too large
abc -> error: strconv.Atoi: parsing "abc": invalid syntax`,
	},
	walkthrough: [
		{ lines: [9, 17], text: '`classify` is written in **early-return** style: each special case returns immediately, so the normal path (`return "positive"`) needs no `else` and no indentation.' },
		{ lines: [21, 22], text: 'The init statement `n, err := strconv.Atoi(s)` runs first; then the condition `err != nil` is checked. For `"abc"` the conversion fails and this branch prints the error.' },
		{ lines: [23, 24], text: '`n` from the init statement is still visible in the `else if`. `"5000"` parses fine, so the first condition is false and this one is true.' },
		{ lines: [25, 27], text: 'The final `else` also sees `n`. Here the else is justified: both branches need `n`, which only exists inside the chain.' },
		{ lines: [27, 27], text: 'After this closing brace `n` and `err` are gone. Referring to them here would fail with `undefined: n`.' },
		{ lines: [30, 36], text: '`main` calls `report` with five inputs, one per path through the chain.' },
	],
	mistakes: [
		{
			title: 'Using a non-boolean condition',
			wrong: `n := 3
if n {
	fmt.Println("non-zero")
}`,
			right: `n := 3
if n != 0 {
	fmt.Println("non-zero")
}`,
			explanation: 'Go has no truthiness. The compiler reports `non-boolean condition in if statement`. Write the comparison explicitly (`!= 0`, `!= nil`, `!= ""`).',
		},
		{
			title: 'Putting else on its own line',
			wrong: `if n > 2 {
	fmt.Println("big")
}
else {
	fmt.Println("small")
}`,
			right: `if n > 2 {
	fmt.Println("big")
} else {
	fmt.Println("small")
}`,
			explanation: 'A semicolon is automatically inserted after the `}` at the end of the line, so the `if` statement is complete and `else` starts a new statement: `syntax error: unexpected keyword else, expected }`. gofmt always produces `} else {`.',
		},
		{
			title: 'Using an init-statement variable after the if',
			wrong: `if v, err := strconv.Atoi("42"); err == nil {
	fmt.Println(v)
}
fmt.Println(v)`,
			right: `v, err := strconv.Atoi("42")
if err != nil {
	return err
}
fmt.Println(v)`,
			explanation: 'Variables declared in the init statement are scoped to the if/else chain: `undefined: v`. If you need the value afterwards, declare it before the `if` — which also enables the early-return style.',
		},
		{
			title: 'Expecting the compiler to see exhaustive branches',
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
			explanation: 'The last statement is an `if` without a final `else`, so it is not a terminating statement: `missing return`. The compiler does not prove the conditions cover every value. End with an unconditional `return`.',
		},
	],
	bestPractices: [
		'Handle errors and edge cases first and `return` early; keep the happy path at the left margin.',
		'Use `if v, err := f(); err != nil { ... }` when the values are only needed inside the chain; declare them on the line before when you need them afterwards.',
		'Omit `else` after a branch that ends in `return`, `break`, `continue` or `panic` — linters (and reviewers) flag it as noise.',
		'Write explicit comparisons (`err != nil`, `len(s) > 0`); there is no truthiness to rely on.',
		'If an if/else-if chain compares one value against many alternatives, a `switch` usually reads better.',
	],
	quiz: [
		{
			kind: 'predict',
			prompt: 'What does this program print?',
			code: `package main

import "fmt"

func main() {
	x := 1
	if x := 2; x > 1 {
		fmt.Println(x)
	}
	fmt.Println(x)
}
`,
			answer: `2
1`,
			explanation: 'The init statement declares a **new** `x` that shadows the outer one only inside the if. After the if, the outer `x` (still 1) is visible again.',
		},
		{
			kind: 'mcq',
			prompt: 'In `if v, err := load(); err != nil { A } else if v > 10 { B } else { C }`, where can `v` be used?',
			options: ['Only in A', 'In A, B and C, but not after the whole statement', 'In A, B, C and after the statement', 'Only in the conditions, not in any body'],
			answer: 1,
			explanation: 'Init-statement variables are scoped to the entire if/else chain (every condition and every branch) and end at the final closing brace.',
		},
		{
			kind: 'findbug',
			prompt: 'This function does not compile. Click the offending line.',
			code: `package main

import "strconv"

func parsePort(s string) int {
	if p, err := strconv.Atoi(s); err != nil {
		return 8080
	}
	return p
}

func main() {
	_ = parsePort("9000")
}
`,
			bugLines: [6, 9],
			explanation: '`p` was declared in the init statement, so it does not exist after the if. The compiler reports both ends of the mistake: `declared and not used: p` on line 6 (nothing inside the if uses `p`) and `undefined: p` on line 9. Declare `p, err := strconv.Atoi(s)` on its own line, then `if err != nil { return 8080 }`.',
		},
		{
			kind: 'mcq',
			prompt: 'Why does Go require braces around every if body?',
			options: [
				'To make the parser faster',
				'To eliminate dangling-else ambiguity and “looks guarded but isn’t” bugs',
				'Because Go has no semicolons',
				'So that the init statement has somewhere to live',
			],
			answer: 1,
			explanation: 'Mandatory braces make the guarded region explicit. A mis-indented second statement can never silently escape the condition, and `else` always binds unambiguously.',
		},
	],
	exercises: [
		{
			id: 'l1-flow-if-grade',
			title: 'Letter grades',
			kind: 'complete',
			difficulty: 'easy',
			prompt: `Implement \`grade(score int) string\`:

- scores outside 0–100 return \`"invalid"\`
- 90 and above → \`"A"\`, 80 and above → \`"B"\`, 70 and above → \`"C"\`, otherwise \`"F"\`

Use early returns rather than a deep else chain.`,
			starter: `package main

import "fmt"

func grade(score int) string {
	// TODO: return "invalid", "A", "B", "C" or "F"
	return ""
}

func main() {
	fmt.Println(grade(95), grade(85), grade(72), grade(10), grade(101))
}
`,
			solution: `package main

import "fmt"

func grade(score int) string {
	if score < 0 || score > 100 {
		return "invalid"
	}
	if score >= 90 {
		return "A"
	}
	if score >= 80 {
		return "B"
	}
	if score >= 70 {
		return "C"
	}
	return "F"
}

func main() {
	fmt.Println(grade(95), grade(85), grade(72), grade(10), grade(101))
}
`,
			hints: [
				'Check the invalid range first and return immediately.',
				'Then test thresholds from highest to lowest: once `score >= 90` is false you already know it is below 90.',
				'The last line of the function should be an unconditional `return "F"` so the compiler sees a terminating statement.',
			],
			check: {
				type: 'test',
				testCode: `package main

import "testing"

func TestGrade(t *testing.T) {
	cases := []struct {
		in   int
		want string
	}{
		{100, "A"}, {90, "A"}, {89, "B"}, {80, "B"}, {79, "C"}, {70, "C"},
		{69, "F"}, {0, "F"}, {-1, "invalid"}, {101, "invalid"},
	}
	for _, c := range cases {
		if got := grade(c.in); got != c.want {
			t.Errorf("grade(%d) = %q, want %q", c.in, got, c.want)
		}
	}
}
`,
			},
			expectedOutputDescription: 'All table cases pass, including the boundaries 90/80/70 and the invalid values -1 and 101.',
		},
		{
			id: 'l1-flow-if-scope',
			title: 'Fix the scope error',
			kind: 'debug',
			difficulty: 'easy',
			prompt: `\`doubleOrZero\` should parse \`s\` and return twice its value, or \`0\` if parsing fails. It does not compile. Fix it without changing its signature.`,
			starter: `package main

import (
	"fmt"
	"strconv"
)

func doubleOrZero(s string) int {
	if n, err := strconv.Atoi(s); err != nil {
		return 0
	}
	return n * 2
}

func main() {
	fmt.Println(doubleOrZero("21"), doubleOrZero("x"))
}
`,
			solution: `package main

import (
	"fmt"
	"strconv"
)

func doubleOrZero(s string) int {
	n, err := strconv.Atoi(s)
	if err != nil {
		return 0
	}
	return n * 2
}

func main() {
	fmt.Println(doubleOrZero("21"), doubleOrZero("x"))
}
`,
			hints: [
				'Read the compiler message: which name is undefined, and where was it declared?',
				'Variables from an if init statement die at the closing brace of the if.',
				'Move the `strconv.Atoi` call to its own line before the `if`.',
			],
			check: { type: 'output', expected: '42 0' },
			expectedOutputDescription: 'Prints `42 0`.',
		},
	],
	summary: [
		'No parentheses around the condition; braces are mandatory; the condition must be a `bool`.',
		'`if init; cond { }` scopes init variables to the whole if/else chain and nothing beyond.',
		'`} else {` must be on one line because of automatic semicolon insertion.',
		'An `if` is a terminating statement only with an `else` where every branch terminates — otherwise `missing return`.',
		'Idiomatic Go returns early and keeps the happy path unindented.',
	],
	furtherReading: [
		{ title: 'The Go spec: If statements', url: 'https://go.dev/ref/spec#If_statements', kind: 'spec' },
		{ title: 'Effective Go: If', url: 'https://go.dev/doc/effective_go#if', kind: 'official', note: 'Init statements and the early-return style.' },
		{ title: 'A Tour of Go: Flow control', url: 'https://go.dev/tour/flowcontrol/1', kind: 'tutorial' },
		{ title: 'Go by Example: If/Else', url: 'https://gobyexample.com/if-else', kind: 'tutorial' },
	],
  thinking: {
    model: 'An `if` with an init statement is a tiny room: whatever you declare in the init lives only in that room and its `else` branches. Use the room for values you need only to decide, and keep the main path of the function flush left.',
    questions: [
      'Is the condition a real `bool` comparison?',
      'Is this variable needed after the `if`, or only to make the decision?',
      'Which branch is the normal path, and which are the exceptions?',
      'Could an early `return` remove an `else` and a level of nesting?',
    ],
    approach: [
      'Find the happy path and keep it at the lowest indentation.',
      'Handle errors and edge cases first with early returns.',
      'Use `if v, err := f(); err != nil` only when `v` is not needed after the `if`.',
      'Read the final code top to bottom: each `if` should exit or fall through, rarely both.',
    ],
    rulesOfThumb: [
      'Prefer early return over `else` after a branch that returns.',
      'If you need the value later, declare it before the `if` instead of inside the init.',
      'More than three `else if` arms on one value usually reads better as a tagless `switch`.',
    ],
    misconceptions: [
      {
        myth: 'The compiler knows an if/else chain covers every case, so a final return is optional.',
        reality: 'The compiler does not reason about conditions: `if x > 0 { return 1 } else if x <= 0 { return 2 }` still needs a return after it. Only a chain ending in a plain `else`, with every branch returning, counts as terminating.',
      },
    ],
    models: ['run-it-in-your-head', 'errors-are-values'],
  },
}
