import type { Lesson } from '../../../types/content.ts'

export const lesson: Lesson = {
	id: 'l1-flow-switch',
	moduleId: 'l1-m7-control-flow',
	title: 'switch',
	minutes: 12,
	glossary: ['switch', 'fallthrough', 'type-switch', 'label'],
	objectives: [
		'Write expression switches with case lists, a default, and an init statement',
		'Use a tagless switch as a cleaner if/else-if chain',
		'Explain why Go has no implicit fallthrough and what the `fallthrough` keyword does exactly',
		'Avoid the “break inside switch inside for” trap with labeled break',
	],
	skills: ['fundamentals'],
	intro: `Go’s \`switch\` is a general multi-way branch, much more flexible than C’s. Cases are tried **top to bottom** and the **first match wins**; then the switch is done. There is **no implicit fallthrough**, so no \`break\` is needed at the end of each case — the single most common bug in C/Java switches simply cannot happen.

Three forms cover nearly everything:

- **Expression switch**: \`switch x { case 1, 2: ... }\` compares \`x\` against each case. A case may list several values, and values need not be constants.
- **Tagless switch**: \`switch { case n < 0: ... case n == 0: ... }\` — each case is a boolean condition. This is the idiomatic replacement for long if/else-if chains.
- **With init**: \`switch v := f(); v { ... }\`, scoped exactly like an \`if\` init statement.

When you genuinely want to continue into the next case, you write the \`fallthrough\` keyword — explicit, rare, and visible in review. (A fourth form, the **type switch** \`switch v := x.(type)\`, arrives with interfaces in Level 2.)`,
	analogy: `A Go switch is a **sorting machine with chutes**: a parcel rolls past the chutes in order and drops into the first one whose label matches; it never tumbles into the next chute by accident. \`fallthrough\` is a deliberate pipe from one chute’s bin straight into the next bin — it does not check the next label.`,
	visual: {
		spec: { kind: 'flow', props: { program: 'switch-fallthrough' } },
		caption: `Choose a value and follow the path. Without \`fallthrough\`, a matching case runs and control jumps to the end of the switch. With \`fallthrough\`, control enters the **next case’s body without testing its condition** — notice the skipped comparison.`,
	},
	internals: `**Spec guarantees.**

- The switch expression is evaluated **exactly once**; case expressions are evaluated left-to-right, top-to-bottom, only until one matches (so later cases with side effects may never run).
- A missing switch expression means \`true\`: each case must then be a boolean expression.
- \`default\` may appear anywhere (conventionally last) and runs only if nothing matches.
- \`fallthrough\` must be the **last statement** of a case body. It transfers control to the first statement of the next clause; the next clause’s expression is not evaluated. It cannot be used in the final case (\`cannot fallthrough final case in switch\`) or in a type switch.
- \`break\` inside a switch exits the **switch**, not an enclosing \`for\`. Use a labeled \`break\` to leave the loop.
- Duplicate *constant* cases: the spec lets implementations reject them, and gc does (\`duplicate case ... in expression switch\`).

**gc implementation details.** Small switches compile to sequential comparisons. For larger switches on integer or string constants the compiler uses binary search over sorted cases, and since Go 1.19 it can emit a **jump table** for large integer and string switches. That is why a switch can be faster than the equivalent if-chain — but write whichever reads best.`,
	deepDive: `**Why no implicit fallthrough?** Studies of C code found that fallthrough is intended in a small minority of cases, yet forgetting \`break\` is a classic bug. Go makes the common case the default and the rare case explicit. Case *lists* (\`case 'a', 'e', 'i':\`) cover most of the situations where C programmers used deliberate fallthrough between empty cases.

**Switch vs map lookup.** For mapping a fixed set of keys to values a \`switch\` returning a value is often clearer and allocation-free; a map is better when the set is data-driven or very large.`,
	example: {
		code: `package main

import "fmt"

// kind uses an expression switch with case lists.
func kind(r rune) string {
	switch r {
	case 'a', 'e', 'i', 'o', 'u':
		return "vowel"
	case ' ', '\\t', '\\n':
		return "space"
	default:
		return "other"
	}
}

// size uses a tagless switch: each case is a boolean condition.
func size(n int) string {
	switch {
	case n < 10:
		return "small"
	case n < 100:
		return "medium"
	default:
		return "large"
	}
}

func main() {
	fmt.Println(kind('e'), kind(' '), kind('z'))
	fmt.Println(size(5), size(50), size(500))

	switch n := 2; n {
	case 1:
		fmt.Println("one")
	case 2:
		fmt.Println("two")
		fallthrough
	case 3:
		fmt.Println("three (reached via fallthrough)")
	case 4:
		fmt.Println("four")
	}
}
`,
		runnable: true,
		expectedOutput: `vowel space other
small medium large
two
three (reached via fallthrough)`,
	},
	walkthrough: [
		{ lines: [7, 9], text: 'Expression switch on `r`. A **case list** matches any of the listed values — no fallthrough tricks needed to group cases.' },
		{ lines: [12, 13], text: '`default` runs only when no case matched. Every path returns, so the switch with a `default` is a terminating statement and no trailing `return` is required.' },
		{ lines: [19, 25], text: 'A **tagless** switch (`switch {`) means `switch true`. Cases are checked in order, so `n < 100` is only reached when `n < 10` was false — exactly like an if/else-if chain, but flatter.' },
		{ lines: [33, 33], text: 'An init statement `n := 2` followed by the tag `n`. Like with `if`, `n` is scoped to the switch.' },
		{ lines: [36, 38], text: 'Case 2 matches and prints. `fallthrough` then jumps into the **body** of the next case.' },
		{ lines: [39, 40], text: 'Case 3’s body runs even though `n` is not 3: `fallthrough` does not evaluate the next case expression. There is no `fallthrough` here, so the switch ends and case 4 never runs.' },
	],
	mistakes: [
		{
			title: 'Using break to leave a loop from inside a switch',
			wrong: `for _, cmd := range cmds {
	switch cmd {
	case "quit":
		break // only leaves the switch!
	default:
		run(cmd)
	}
}`,
			right: `loop:
for _, cmd := range cmds {
	switch cmd {
	case "quit":
		break loop
	default:
		run(cmd)
	}
}`,
			explanation: '`break` applies to the innermost `for`, `switch` or `select`. Here that is the switch, so the loop keeps going. Label the loop and use `break loop` (or `return` from a helper function).',
		},
		{
			title: 'Adding break at the end of every case',
			wrong: `switch x {
case 1:
	fmt.Println("one")
	break
case 2:
	fmt.Println("two")
	break
}`,
			right: `switch x {
case 1:
	fmt.Println("one")
case 2:
	fmt.Println("two")
}`,
			explanation: 'Harmless but noisy: Go cases never fall through by default. Trailing `break`s mark the code as written by someone thinking in C.',
		},
		{
			title: 'Expecting fallthrough to test the next case',
			wrong: `switch {
case x > 3:
	fmt.Println("gt3")
	fallthrough
case x > 100: // NOT checked after fallthrough
	fmt.Println("gt100")
}`,
			explanation: 'With `x := 5` this prints both lines. `fallthrough` unconditionally runs the next case body. If you need the next condition evaluated, use separate `if` statements instead.',
		},
		{
			title: 'Duplicate constant cases and fallthrough in the last case',
			wrong: `switch x {
case 1:
	fmt.Println("one")
case 1:
	fmt.Println("uno")
default:
	fallthrough
}`,
			explanation: 'gc rejects both: `duplicate case 1 (constant of type int) in expression switch` and `cannot fallthrough final case in switch`. Merge duplicates into one case; there is nothing to fall into after the final clause.',
		},
	],
	bestPractices: [
		'Replace if/else-if chains of three or more branches with a tagless `switch`.',
		'Group equivalent values in a case list (`case "y", "yes":`) instead of using `fallthrough`.',
		'Treat `fallthrough` as a code smell that needs a comment; it is legal but rarely the clearest option.',
		'Include a `default` when unexpected values are possible — even if it only returns an error or panics with a clear message.',
		'Inside loops, use a labeled `break`/`continue` or a helper function with `return` when a case should affect the loop.',
	],
	quiz: [
		{
			kind: 'predict',
			prompt: 'What does this print?',
			code: `package main

import "fmt"

func main() {
	x := 5
	switch {
	case x > 3:
		fmt.Println("gt3")
		fallthrough
	case x > 100:
		fmt.Println("gt100")
	case x > 4:
		fmt.Println("gt4")
	}
}
`,
			answer: `gt3
gt100`,
			explanation: 'The first case matches. `fallthrough` enters the next body **without** checking `x > 100`. That body has no fallthrough, so the switch ends and `gt4` is never printed even though `x > 4` is true.',
		},
		{
			kind: 'predict',
			prompt: 'Which cases run?',
			code: `package main

import "fmt"

func main() {
	for _, c := range []string{"b", "z", "a"} {
		switch c {
		case "a", "b":
			fmt.Println(c, "early")
		case "y", "z":
			fmt.Println(c, "late")
		}
	}
}
`,
			answer: `b early
z late
a early`,
			explanation: 'Case lists match any listed value. No default is needed when you are happy to do nothing for unmatched values.',
		},
		{
			kind: 'findbug',
			prompt: 'This loop is meant to stop processing at `"quit"`, but it prints `run a` **and** `run b`. Click the buggy line.',
			code: `package main

import "fmt"

func main() {
	cmds := []string{"a", "quit", "b"}
	for _, c := range cmds {
		switch c {
		case "quit":
			break
		default:
			fmt.Println("run", c)
		}
	}
}
`,
			bugLines: [10],
			explanation: '`break` exits the innermost switch, not the `for`. Label the loop (`loop: for ...`) and write `break loop`.',
		},
		{
			kind: 'mcq',
			prompt: 'What does `switch { ... }` with no expression compare against?',
			options: ['Nothing — it is a syntax error', '`true`: each case must be a boolean expression', '`nil`', 'The zero value of the first case’s type'],
			answer: 1,
			explanation: 'A missing switch expression is equivalent to `true`, so the first case whose condition is true runs.',
		},
	],
	exercises: [
		{
			id: 'l1-flow-switch-http',
			title: 'Classify HTTP status codes',
			kind: 'complete',
			difficulty: 'easy',
			prompt: `Implement \`statusClass(code int) string\` with a **tagless switch**:

- 100–199 → \`"informational"\`, 200–299 → \`"success"\`, 300–399 → \`"redirect"\`
- 400–499 → \`"client error"\`, 500–599 → \`"server error"\`
- anything else → \`"unknown"\``,
			starter: `package main

import "fmt"

func statusClass(code int) string {
	// TODO: use switch { case ...: }
	return ""
}

func main() {
	fmt.Println(statusClass(200), statusClass(404), statusClass(503))
}
`,
			solution: `package main

import "fmt"

func statusClass(code int) string {
	switch {
	case code >= 100 && code < 200:
		return "informational"
	case code >= 200 && code < 300:
		return "success"
	case code >= 300 && code < 400:
		return "redirect"
	case code >= 400 && code < 500:
		return "client error"
	case code >= 500 && code < 600:
		return "server error"
	default:
		return "unknown"
	}
}

func main() {
	fmt.Println(statusClass(200), statusClass(404), statusClass(503))
}
`,
			hints: [
				'`switch {` with no tag lets each case be a condition like `code >= 200 && code < 300`.',
				'Because cases are checked in order, you could also write `case code < 100: return "unknown"` first and then only upper bounds.',
				'A `default` case handles everything else, including 600+ and negative numbers.',
			],
			check: {
				type: 'test',
				testCode: `package main

import "testing"

func TestStatusClass(t *testing.T) {
	cases := map[int]string{
		100: "informational", 199: "informational", 200: "success", 204: "success",
		301: "redirect", 399: "redirect", 400: "client error", 404: "client error",
		500: "server error", 599: "server error", 99: "unknown", 600: "unknown", -1: "unknown",
	}
	for in, want := range cases {
		if got := statusClass(in); got != want {
			t.Errorf("statusClass(%d) = %q, want %q", in, got, want)
		}
	}
}
`,
			},
			expectedOutputDescription: 'All boundary cases (99, 100, 199, 200 … 599, 600) map to the right class.',
		},
		{
			id: 'l1-flow-switch-days',
			title: 'Weekday or weekend',
			kind: 'challenge',
			difficulty: 'easy',
			prompt: `Implement \`dayKind(day string) string\` using an **expression switch with case lists**: \`"Sat"\`/\`"Sun"\` → \`"weekend"\`, \`"Mon"\`…\`"Fri"\` → \`"weekday"\`, anything else → \`"invalid"\`.`,
			starter: `package main

import "fmt"

func dayKind(day string) string {
	// TODO
	return ""
}

func main() {
	fmt.Println(dayKind("Sat"), dayKind("Wed"), dayKind("Funday"))
}
`,
			solution: `package main

import "fmt"

func dayKind(day string) string {
	switch day {
	case "Sat", "Sun":
		return "weekend"
	case "Mon", "Tue", "Wed", "Thu", "Fri":
		return "weekday"
	default:
		return "invalid"
	}
}

func main() {
	fmt.Println(dayKind("Sat"), dayKind("Wed"), dayKind("Funday"))
}
`,
			hints: [
				'`switch day { case "Sat", "Sun": ... }` — one case can list several values.',
				'Use `default` for unrecognised input.',
			],
			check: { type: 'output', expected: 'weekend weekday invalid' },
			expectedOutputDescription: 'Prints `weekend weekday invalid`.',
		},
	],
	summary: [
		'Cases are tested top to bottom; the first match runs and the switch ends — no implicit fallthrough.',
		'Case lists (`case 1, 2, 3:`) group values; case values need not be constants.',
		'`switch { case cond: }` is the idiomatic if/else-if chain; init statements work like in `if`.',
		'`fallthrough` jumps into the next case body without testing it; not allowed in the last case or type switches.',
		'`break` inside a switch only exits the switch; use labels to exit loops.',
	],
	furtherReading: [
		{ title: 'The Go spec: Switch statements', url: 'https://go.dev/ref/spec#Switch_statements', kind: 'spec' },
		{ title: 'The Go spec: Fallthrough statements', url: 'https://go.dev/ref/spec#Fallthrough_statements', kind: 'spec' },
		{ title: 'Effective Go: Switch', url: 'https://go.dev/doc/effective_go#switch', kind: 'official' },
		{ title: 'Go by Example: Switch', url: 'https://gobyexample.com/switch', kind: 'tutorial' },
	],
  thinking: {
    model: 'A Go `switch` is a list of tests read top to bottom where the first true one wins and the rest are skipped. No case falls into the next unless you write `fallthrough`, so each case is a self-contained answer.',
    questions: [
      'Am I comparing one value against options, or checking unrelated conditions (tagless switch)?',
      'Does the order of cases matter because some conditions overlap?',
      'What should happen for a value no case expects?',
      'Is there a `break` here that I expect to leave a loop but only leaves the switch?',
    ],
    approach: [
      'Choose the form: expression switch for one value, tagless for ranges and mixed conditions.',
      'Order overlapping conditions from most specific to most general.',
      'Group cases that share behaviour with a comma list instead of `fallthrough`.',
      'Add a `default` that handles or reports unexpected values.',
    ],
    rulesOfThumb: [
      'Never write `break` at the end of a case; it is implied.',
      'To leave an enclosing loop from inside a switch, use a labelled `break` or `return`.',
      '`fallthrough` jumps into the next case body without testing it; you rarely want it.',
    ],
    misconceptions: [
      {
        myth: '`break` inside a switch inside a loop exits the loop.',
        reality: 'It exits only the switch; use a label to break the loop.',
      },
    ],
    models: ['run-it-in-your-head', 'invariants-first'],
  },
}
