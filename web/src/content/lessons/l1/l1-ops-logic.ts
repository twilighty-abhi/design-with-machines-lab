import type { Lesson } from '../../../types/content.ts'

export const lesson: Lesson = {
  id: 'l1-ops-logic',
  moduleId: 'l1-m6-operators',
  title: 'Comparison, logic and precedence',
  minutes: 14,
  glossary: ['short-circuit-evaluation', 'operator-precedence', 'comparable'],
  objectives: [
    'Use comparison operators and know which types are comparable and ordered',
    'Rely on short-circuit evaluation of && and || to guard expressions',
    'Apply Go\'s five binary precedence levels without guessing',
    'Recognize the compile errors Go gives for C-style logic habits',
  ],
  skills: ['fundamentals'],
  intro: `Comparison operators (\`== != < <= > >=\`) produce an untyped boolean; logical operators (\`&& || !\`) combine booleans. Three Go-specific points matter:

1. **Only booleans are logical.** \`&&\`, \`||\` and \`!\` accept only \`bool\` operands, and conditions must be \`bool\`. There's no truthiness, so \`if n && ok\` is a compile error, not a hidden \`n != 0\`.
2. **Short-circuit evaluation is guaranteed.** In \`a && b\`, \`b\` is evaluated only if \`a\` is true; in \`a || b\`, only if \`a\` is false. This is what makes guards like \`d != 0 && x/d > 1\` safe.
3. **There are just five precedence levels** for binary operators, and Go chose them so that common expressions read naturally — for example \`x&mask == 0\` means \`(x&mask) == 0\`, unlike C.

**Why Go does it this way:** fewer levels and no implicit conversions mean you can read any expression without a precedence table taped to your monitor, and chained comparisons like \`a < b < c\` — which silently do the wrong thing in C — are rejected at compile time.`,
  analogy: `\`&&\` is a **series of locked doors**: if the first door is locked, you never even look at the second. \`||\` is a **set of alternative routes**: the moment one is open, you go — no need to check the others. That's why you put the cheap or safety check first: "is the divisor non-zero?" is the first door, and the division is behind it.`,
  visual: {
    spec: {
      kind: 'expr',
      props: {
        initial: '1 + 2 * 3 > 6 && 4 / 2 == 2 || false',
        presets: ['true || false && false', '!(3 < 2) && 5 >= 5', '1 < 2 == true', 'false && 1 / 1 == 1', '2 + 3 << 1', '(true || false) && false'],
      },
    },
    caption: 'The tree shows Go\'s grouping: arithmetic (levels 5 and 4) binds tighter than comparison (3), which binds tighter than `&&` (2), then `||` (1). Step through evaluation and watch `&&`/`||` skip their right operand when the left already decides the result. Try `2 + 3 << 1`: in Go `<<` binds like `*`, so it\'s 8, not 10.',
  },
  internals: `### What the spec guarantees
**Precedence** (higher binds tighter; unary operators bind tightest of all):

- **5:** \`*  /  %  <<  >>  &  &^\`
- **4:** \`+  -  |  ^\`
- **3:** \`==  !=  <  <=  >  >=\`
- **2:** \`&&\`
- **1:** \`||\`

Binary operators of the same level associate left to right. So \`a || b && c\` is \`a || (b && c)\`.

- **Short-circuit:** "The right operand is evaluated conditionally." This is a language guarantee, not an optimization.
- **Comparability:** \`==\`/\`!=\` work on booleans, numbers, strings, pointers, channels, interfaces, and structs/arrays whose elements are comparable. Slices, maps and functions are *not* comparable (except with \`nil\`). **Ordering** (\`<\` etc.) works on integers, floats and strings; strings compare **byte-wise** (lexicographic by UTF-8 bytes, so "Z" < "a").
- Both operands must be of the same type (or one an untyped constant that converts). The result is an untyped boolean.

### gc implementation detail
\`&&\` and \`||\` compile to conditional branches, exactly as an \`if\` would; the right operand's code is simply jumped over. String equality compares the lengths first and only then the bytes, so strings of different lengths are rejected immediately.`,
  example: {
    code: `package main

import "fmt"

func check(name string, v bool) bool {
	fmt.Println("eval", name)
	return v
}

func main() {
	if check("A", false) && check("B", true) {
		fmt.Println("both")
	}
	if check("C", true) || check("D", true) {
		fmt.Println("either")
	}

	x := 5
	fmt.Println(x > 3 && x < 10, !(x == 5), x != 5 || x >= 5)
	a, b, c := true, false, false
	fmt.Println(a || b && c, (a || b) && c)

	d := 0
	if d != 0 && 10/d > 1 {
		fmt.Println("big ratio")
	} else {
		fmt.Println("skipped division")
	}

	fmt.Println("apple" < "banana", "Z" < "a", "go" == "g"+"o")
}
`,
    runnable: true,
    expectedOutput: `eval A
eval C
either
true false true
true false
skipped division
true true true`,
  },
  walkthrough: [
    { lines: [5, 8], text: '`check` prints when it\'s called, so we can see which operands are actually evaluated.' },
    { lines: [11, 13], text: '`check("A", false)` is false, so `&&` already knows the result is false: `check("B", …)` is never called. Nothing else prints.' },
    { lines: [14, 16], text: '`check("C", true)` is true, so `||` is already true: `check("D", …)` is skipped. Output: "eval C", then "either".' },
    { lines: [18, 19], text: 'Comparisons produce `bool`s that `&&`, `||` and `!` combine. `x != 5 || x >= 5` is `false || true`.' },
    { lines: [20, 21], text: '`&&` binds tighter than `||`: `a || (b && c)` is `true || false` = true, while `(a || b) && c` is `true && false` = false.' },
    { lines: [23, 28], text: 'The guard pattern: because `d != 0` is false, `10/d` is never evaluated — no divide-by-zero panic.' },
    { lines: [30, 30], text: 'Strings compare byte-wise: "Z" (0x5A) sorts before "a" (0x61). `==` compares contents, not identity.' },
  ],
  mistakes: [
    {
      title: 'Using a non-bool in a logical expression',
      wrong: `n := 3
if n && ok {
	// ...
}`,
      right: `if n != 0 && ok {
	// ...
}`,
      explanation: 'Compile error: `invalid operation: n && ok (mismatched types int and bool)` (with an untyped `true` it reads `mismatched types int and untyped bool`). There is no truthiness; write the comparison.',
    },
    {
      title: 'Chained comparisons',
      wrong: `if a < b < c { /* ... */ }`,
      right: `if a < b && b < c { /* ... */ }`,
      explanation: 'Compile error: `invalid operation: a < b < c (mismatched types untyped bool and int)`. `a < b` is a bool, which can\'t be compared to an int. Spell out both comparisons.',
    },
    {
      title: 'Guard in the wrong order',
      wrong: `if total/count > 10 && count > 0 {`,
      right: `if count > 0 && total/count > 10 {`,
      explanation: 'Operands are evaluated left to right. If the risky expression comes first, it runs before the guard and panics (`integer divide by zero`). Put the guard first so short-circuiting protects the rest.',
    },
    {
      title: 'Using & or | where you meant && or ||',
      wrong: `if x > 0 & y > 0 {`,
      right: `if x > 0 && y > 0 {`,
      explanation: '`&` is bitwise AND with precedence 5, so this parses as `x > (0 & y) > 0`: `invalid operation: x > 0 & y > 0 (mismatched types untyped bool and untyped int)`. Go catches it because bools and ints don\'t mix.',
    },
  ],
  bestPractices: [
    'Put cheap checks and safety guards first in `&&`/`||` chains.',
    'Add parentheses when mixing `&&` and `||`, even though precedence is defined — readers will thank you.',
    'Prefer early returns over deeply nested boolean expressions.',
    'Name complex conditions: `isAdult := age >= 18`, then `if isAdult && hasID`.',
    'Don\'t compare booleans to `true`/`false` (`if ok == true`); write `if ok` / `if !ok`.',
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'What does this print?',
      code: `package main

import "fmt"

func t(s string) bool {
	fmt.Print(s)
	return true
}

func f(s string) bool {
	fmt.Print(s)
	return false
}

func main() {
	_ = f("1") && t("2")
	_ = t("3") || f("4")
	_ = f("5") || t("6") && f("7")
	fmt.Println()
}
`,
      answer: '13567',
      explanation: '`f("1")` is false, so `t("2")` is skipped. `t("3")` is true, so `f("4")` is skipped. The last line is `f("5") || (t("6") && f("7"))`: 5 is false, so the right side runs: 6 is true, so 7 is also evaluated.',
    },
    {
      kind: 'mcq',
      prompt: 'How does Go parse `a || b && c`?',
      options: ['`(a || b) && c`', '`a || (b && c)`', 'It\'s a compile error without parentheses', 'Left to right regardless of operator'],
      answer: 1,
      explanation: '`&&` (level 2) binds tighter than `||` (level 1), as in most languages.',
    },
    {
      kind: 'findbug',
      prompt: 'This function can panic. Click the line responsible.',
      code: `package main

import "fmt"

func aboveAverage(score, sum, n int) bool {
	return score > sum/n && n > 0
}

func main() {
	fmt.Println(aboveAverage(80, 0, 0))
}
`,
      bugLines: [6],
      explanation: '`sum/n` runs before `n > 0` because operands are evaluated left to right. With n = 0 that panics. Swap the operands: `n > 0 && score > sum/n`.',
    },
    {
      kind: 'mcq',
      prompt: 'What does `"Zebra" < "apple"` evaluate to in Go?',
      options: ['`false`, because Z comes after a alphabetically', '`true`, because strings compare byte-wise and "Z" (0x5A) < "a" (0x61)', 'Compile error: strings are not ordered', 'Depends on the locale'],
      answer: 1,
      explanation: 'String ordering is lexicographic over bytes. Use `strings.ToLower` or the `golang.org/x/text/collate` package for case-insensitive or locale-aware ordering.',
    },
  ],
  exercises: [
    {
      id: 'l1-ops-logic-ex1',
      title: 'Leap years',
      kind: 'complete',
      difficulty: 'easy',
      prompt: 'Implement `IsLeap(year int) bool` with a single boolean expression. A year is a leap year if it is divisible by 4, **except** years divisible by 100, **unless** they are also divisible by 400. (2000 and 2024 are leap years; 1900 and 2023 are not.)',
      starter: `package main

import "fmt"

// IsLeap reports whether year is a Gregorian leap year.
func IsLeap(year int) bool {
	// TODO: one boolean expression using %, ==, !=, && and ||
	return false
}

func main() {
	fmt.Println(IsLeap(2000), IsLeap(1900), IsLeap(2024), IsLeap(2023))
}
`,
      solution: `package main

import "fmt"

// IsLeap reports whether year is a Gregorian leap year.
func IsLeap(year int) bool {
	return year%4 == 0 && (year%100 != 0 || year%400 == 0)
}

func main() {
	fmt.Println(IsLeap(2000), IsLeap(1900), IsLeap(2024), IsLeap(2023))
}
`,
      hints: [
        'Start with "divisible by 4": `year%4 == 0`.',
        'The exception and its exception combine as: not divisible by 100, OR divisible by 400.',
        '`&&` binds tighter than `||`, so you need parentheses: `a && (b || c)`.',
      ],
      check: {
        type: 'test',
        testCode: `package main

import "testing"

func TestIsLeap(t *testing.T) {
	cases := map[int]bool{
		1600: true, 1700: false, 1900: false, 2000: true,
		2023: false, 2024: true, 2100: false, 2400: true, 4: true, 1: false,
	}
	for y, want := range cases {
		if got := IsLeap(y); got != want {
			t.Errorf("IsLeap(%d) = %v; want %v", y, got, want)
		}
	}
}
`,
      },
    },
    {
      id: 'l1-ops-logic-ex2',
      title: 'Fix the guard',
      kind: 'debug',
      difficulty: 'easy',
      prompt: '`HighRatio(n, d)` reports whether `n/d` is greater than 2, and must return `false` (not panic) when `d` is 0. The tests panic. Fix it without adding an `if` statement.',
      starter: `package main

import "fmt"

// HighRatio reports whether n/d > 2; it returns false when d == 0.
func HighRatio(n, d int) bool {
	return n/d > 2 && d != 0
}

func main() {
	fmt.Println(HighRatio(10, 3), HighRatio(10, 0))
}
`,
      solution: `package main

import "fmt"

// HighRatio reports whether n/d > 2; it returns false when d == 0.
func HighRatio(n, d int) bool {
	return d != 0 && n/d > 2
}

func main() {
	fmt.Println(HighRatio(10, 3), HighRatio(10, 0))
}
`,
      hints: [
        'Which operand of `&&` is evaluated first?',
        'The guard only protects what comes *after* it.',
        'Swap the operands so `d != 0` short-circuits the division.',
      ],
      check: {
        type: 'test',
        testCode: `package main

import "testing"

func TestHighRatio(t *testing.T) {
	cases := []struct {
		n, d int
		want bool
	}{
		{10, 3, true},
		{10, 5, false},
		{10, 0, false},
		{0, 0, false},
		{-9, -3, true},
	}
	for _, c := range cases {
		if got := HighRatio(c.n, c.d); got != c.want {
			t.Errorf("HighRatio(%d, %d) = %v; want %v", c.n, c.d, got, c.want)
		}
	}
}
`,
      },
    },
  ],
  summary: [
    'Logical operators and conditions take only `bool`; there is no truthiness.',
    '`&&` and `||` short-circuit, left to right — put guards first.',
    'Five binary precedence levels: `* / % << >> & &^` > `+ - | ^` > comparisons > `&&` > `||`.',
    'Chained comparisons and mixing `&` with comparisons are compile errors, not silent bugs.',
    'Strings compare byte-wise; slices, maps and funcs are only comparable to `nil`.',
  ],
  furtherReading: [
    { title: 'Go spec: Operator precedence', url: 'https://go.dev/ref/spec#Operator_precedence', kind: 'spec' },
    { title: 'Go spec: Logical operators', url: 'https://go.dev/ref/spec#Logical_operators', kind: 'spec' },
    { title: 'Go spec: Comparison operators', url: 'https://go.dev/ref/spec#Comparison_operators', kind: 'spec' },
    { title: 'Effective Go', url: 'https://go.dev/doc/effective_go', kind: 'official' },
  ],
  thinking: {
    model: 'Think of `&&` and `||` as gates read left to right: each one decides whether the right side is evaluated at all. That makes order a tool. Put the cheap check, or the one that makes the next one safe, first.',
    questions: [
      'Is every operand here a real `bool`?',
      'Does the right side depend on the left side being true (a nil check, a non-zero divisor)?',
      'Which operator binds tighter here, and would parentheses make it obvious?',
      'Are the types I am comparing actually comparable or ordered?',
    ],
    approach: [
      'Split the condition into its smallest boolean pieces.',
      'Order the pieces so guards come before the expressions they protect.',
      'Put cheap checks before expensive ones when the result is the same.',
      'Add parentheses wherever a reader might hesitate, even if precedence makes them optional.',
    ],
    rulesOfThumb: [
      'Write `p != nil && p.ok`, never the reverse.',
      'If a condition needs a comment to explain it, pull it into a named boolean or a small function.',
      'Go has no chained comparisons; write `lo <= x && x < hi`.',
    ],
    misconceptions: [
      {
        myth: '`&` and `|` are just stricter versions of `&&` and `||` on booleans.',
        reality: 'On integers they are bitwise operators, and they do not short-circuit; use `&&` and `||` for logic.',
      },
    ],
    models: ['run-it-in-your-head', 'invariants-first'],
  },
}
