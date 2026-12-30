import type { Lesson } from '../../../types/content.ts'

export const lesson: Lesson = {
  id: 'l1-ops-arith',
  moduleId: 'l1-m6-operators',
  title: 'Arithmetic and assignment operators',
  minutes: 12,
  glossary: ['operator-precedence', 'integer-overflow', 'constant', 'untyped-constant'],
  objectives: [
    'Predict integer division (truncation toward zero) and the sign of %',
    'Distinguish integer and floating-point division, including division by zero',
    'Use ++/-- correctly as statements, and compound assignment operators',
    'Avoid the negative-remainder trap when testing odd numbers',
  ],
  skills: ['fundamentals'],
  intro: `Go's arithmetic operators are the familiar \`+ - * / %\`, plus \`+\` for string concatenation. What's Go-specific is how strictly they're defined:

- **Both operands must have the same type.** \`int + int64\` doesn't compile (untyped constants adapt, typed values don't).
- **Integer \`/\` truncates toward zero**, so \`-7 / 2\` is \`-3\` (not \`-4\` as in Python). **\`%\` takes the sign of the dividend**: \`-7 % 2\` is \`-1\`.
- **Division by zero** depends on what's dividing: integer division by a *constant* zero is a compile error, by a zero *variable* a runtime panic, and floating-point division by zero yields \`+Inf\`, \`-Inf\` or \`NaN\`.
- **\`++\` and \`--\` are statements**, not expressions. \`x++\` is fine; \`y := x++\` and \`f(x++)\` don't compile, and there's no prefix \`++x\`.

**Why?** Each rule removes a classic source of bugs. Statement-only \`++\` eliminates the \`i++ + ++i\` puzzles and order-of-evaluation surprises from C. Same-type operands eliminate silent promotions. Defined semantics for \`/\` and \`%\` make results identical on every platform.`,
  analogy: `Integer division is **sharing candy among kids and keeping the leftovers**: 7 candies among 2 kids gives each 3, with 1 left over. Go always rounds the share toward zero, and the leftover carries the sign of what you started with — if you *owed* 7 candies (−7), each kid owes 3 and you still owe 1 (−1).

\`x++\` is a **tally-counter click**: an action you perform, not a value you can hand to someone.`,
  visual: {
    spec: {
      kind: 'expr',
      props: {
        initial: '-7 / 2 * 2 + -7 % 2',
        presets: ['7 / 2', '-7 / 2', '-7 % 2', '7 % -2', '1 + 2 * 3 - 4 / 2', '(1 + 2) * 3', '10 - 4 - 3'],
      },
    },
    caption: 'The tree shows how Go groups the expression (`*`, `/`, `%` bind tighter than `+`, `-`; same-level operators group left to right) and evaluates it step by step. The initial expression checks Go\'s defining identity for integer division: `(x / y) * y + x % y == x`. Try the presets with negative operands.',
  },
  internals: `### What the spec guarantees
- **Integer quotient and remainder** satisfy \`x == (x/y)*y + x%y\` with \`|x%y| < |y|\`, and \`x / y\` is **truncated toward zero**. That forces \`%\` to have the sign of \`x\`.
- One exception: dividing the most negative value by −1 (\`math.MinInt64 / -1\`) wraps to \`math.MinInt64\` and doesn't panic.
- **Division by zero:** for integers, a runtime panic (\`runtime error: integer divide by zero\`); if the divisor is a **constant** zero, a compile error (\`invalid operation: division by zero\`). For floats at runtime, IEEE-754 applies: \`1/0.0 = +Inf\`, \`0/0.0 = NaN\`. Constant float division by zero is also a compile error.
- **\`x++\` / \`x--\`** are *IncDec statements*, equivalent to \`x += 1\` / \`x -= 1\`. They can't appear inside expressions.
- **\`x op= y\`** means \`x = x op y\`, but \`x\` is evaluated only once (matters for \`a[f()] += 1\`).
- \`+\` on strings concatenates and allocates a new string.

### gc implementation detail
Division by a constant compiles to multiply-and-shift sequences (much faster than a divide instruction), and \`x / 8\` on unsigned values becomes \`x >> 3\`. Before an integer division by a non-constant divisor, the compiler inserts an explicit zero check that calls the runtime's divide panic, so the failure is a normal Go panic rather than a hardware trap. Float arithmetic follows IEEE-754 directly in hardware.`,
  example: {
    code: `package main

import "fmt"

func main() {
	fmt.Println(7/2, -7/2, 7%3, -7%3, 7%-3)
	fmt.Println(7.0/2, float64(7)/2)

	total := 10
	total += 5
	total *= 2
	total -= 4
	total /= 3
	total %= 5
	fmt.Println(total)

	n := 0
	n++
	n++
	n--
	fmt.Println(n)

	var zero float64
	fmt.Println(1/zero, -1/zero, zero/zero)

	s := "go"
	s += "pher"
	fmt.Println(s, len(s)*2)
}
`,
    runnable: true,
    expectedOutput: `3 -3 1 -1 1
3.5 3.5
3
1
+Inf -Inf NaN
gopher 12`,
  },
  walkthrough: [
    { lines: [6, 6], text: 'Integer division truncates toward zero: 7/2 = 3, −7/2 = −3. The remainder takes the sign of the dividend: −7 % 3 = −1, while 7 % −3 = 1.' },
    { lines: [7, 7], text: '`7.0` is an untyped floating-point constant, so `7.0/2` is float division: 3.5. With a typed integer you must convert one operand: `float64(7)/2`.' },
    { lines: [9, 15], text: 'Compound assignment: 10 → 15 → 30 → 26 → 8 (26/3 truncates) → 3 (8 % 5).' },
    { lines: [17, 21], text: '`n++` and `n--` are statements on their own lines. 0 → 1 → 2 → 1.' },
    { lines: [23, 24], text: 'Float division by a zero *variable* doesn\'t panic: IEEE-754 gives +Inf, −Inf, and NaN for 0/0. (With an `int` zero variable this would panic; with a literal `1/0` it wouldn\'t compile.)' },
    { lines: [26, 28], text: '`+=` works on strings too: concatenation builds a new string. `len` returns an `int`, so `len(s)*2` is ordinary integer math.' },
  ],
  mistakes: [
    {
      title: 'Using ++ as an expression',
      wrong: `i := 1
j := i++`,
      right: `i := 1
i++
j := i`,
      explanation: 'Compile error: `syntax error: unexpected ++ at end of statement`. In Go, `++` and `--` are statements only, and there is no prefix form. Increment, then use the value.',
    },
    {
      title: 'Integer division when you wanted a fraction',
      wrong: `hits, total := 7, 9
rate := hits / total * 100 // 0`,
      right: `hits, total := 7, 9
rate := float64(hits) / float64(total) * 100 // 77.77...`,
      explanation: 'With `int` operands `/` is integer division: 7/9 is 0, and 0*100 is 0. Convert before dividing. (Alternatively multiply first: `hits * 100 / total` gives the integer percentage 77.)',
    },
    {
      title: 'Testing for odd with n%2 == 1',
      wrong: `func isOdd(n int) bool {
	return n%2 == 1 // false for -3
}`,
      right: `func isOdd(n int) bool {
	return n%2 != 0
}`,
      explanation: 'Because `%` takes the sign of the dividend, `-3 % 2` is `-1`, not `1`. Compare with zero instead.',
    },
    {
      title: 'Dividing by a value that might be zero',
      wrong: `avg := sum / count // panics if count == 0`,
      right: `if count == 0 {
	return 0, errors.New("no samples")
}
avg := sum / count`,
      explanation: 'Integer division by zero at runtime is `panic: runtime error: integer divide by zero`, which crashes the program unless recovered. Validate divisors that come from data. (A literal `10 / 0` is caught at compile time: `invalid operation: division by zero`.)',
    },
  ],
  bestPractices: [
    'Convert to `float64` *before* dividing when you need a fractional result.',
    'Guard every integer division whose divisor comes from input or data.',
    'Test parity with `n%2 == 0` / `n%2 != 0`, never `== 1`.',
    'Use `x++` and `x += n` for clarity; keep each on its own statement.',
    'For true modulo (always non-negative), write `((x % n) + n) % n`.',
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'What does this print?',
      code: `package main

import "fmt"

func main() {
	a, b := -9, 4
	fmt.Println(a/b, a%b, (a/b)*b+a%b)
}
`,
      answer: '-2 -1 -9',
      explanation: '−9/4 = −2.25, truncated toward zero → −2. The remainder must satisfy (−2)·4 + r = −9, so r = −1 (sign of the dividend). The identity always reconstructs `a`.',
    },
    {
      kind: 'mcq',
      prompt: 'Which line compiles?',
      options: ['`fmt.Println(x++)`', '`y := x++`', '`++x`', '`x++`'],
      answer: 3,
      explanation: '`x++` is a statement on its own. It can\'t be used as a value, and Go has no prefix increment.',
    },
    {
      kind: 'findbug',
      prompt: '`countOdd` returns the wrong answer for `[]int{-3, -1, 2, 5}` (it returns 1 instead of 3). Click the buggy line.',
      code: `package main

import "fmt"

func countOdd(nums []int) int {
	count := 0
	for _, n := range nums {
		if n%2 == 1 {
			count++
		}
	}
	return count
}

func main() {
	fmt.Println(countOdd([]int{-3, -1, 2, 5}))
}
`,
      bugLines: [8],
      explanation: 'For negative odd numbers `n%2` is −1, so `== 1` misses them. Use `n%2 != 0`.',
    },
    {
      kind: 'mcq',
      prompt: '`x` and `y` are `float64` variables, `y` is 0, and `x` is 5. What does `x / y` do?',
      options: ['Compile error', 'Runtime panic', 'Evaluates to `+Inf`', 'Evaluates to 0'],
      answer: 2,
      explanation: 'Floating-point division follows IEEE-754: a positive number divided by zero is +Inf. Only *integer* division by zero panics, and only *constant* division by zero fails to compile.',
    },
  ],
  exercises: [
    {
      id: 'l1-ops-arith-ex1',
      title: 'Split a duration',
      kind: 'complete',
      difficulty: 'easy',
      prompt: 'Implement `Split(total int) (h, m, s int)` that splits a non-negative number of seconds into hours, minutes and seconds using `/` and `%`. `Split(3725)` is `1, 2, 5`.',
      starter: `package main

import "fmt"

// Split converts total seconds (>= 0) into hours, minutes and seconds.
func Split(total int) (h, m, s int) {
	// TODO
	return 0, 0, 0
}

func main() {
	fmt.Println(Split(3725))
}
`,
      solution: `package main

import "fmt"

// Split converts total seconds (>= 0) into hours, minutes and seconds.
func Split(total int) (h, m, s int) {
	h = total / 3600
	m = total % 3600 / 60
	s = total % 60
	return h, m, s
}

func main() {
	fmt.Println(Split(3725))
}
`,
      hints: [
        'Hours are how many whole 3600s fit: `total / 3600`.',
        'The seconds left over after hours are `total % 3600`; divide that by 60 for minutes.',
        '`%` and `/` have the same precedence and group left to right, so `total % 3600 / 60` means `(total % 3600) / 60`.',
      ],
      check: {
        type: 'test',
        testCode: `package main

import "testing"

func TestSplit(t *testing.T) {
	cases := []struct{ in, h, m, s int }{
		{0, 0, 0, 0},
		{59, 0, 0, 59},
		{60, 0, 1, 0},
		{3725, 1, 2, 5},
		{86399, 23, 59, 59},
		{90061, 25, 1, 1},
	}
	for _, c := range cases {
		h, m, s := Split(c.in)
		if h != c.h || m != c.m || s != c.s {
			t.Errorf("Split(%d) = %d, %d, %d; want %d, %d, %d", c.in, h, m, s, c.h, c.m, c.s)
		}
	}
}
`,
      },
    },
    {
      id: 'l1-ops-arith-ex2',
      title: 'Wrap-around index',
      kind: 'debug',
      difficulty: 'medium',
      prompt: '`Wrap(i, n)` should map any integer `i` (including negatives) to the range `0..n-1`, like a circular buffer index: `Wrap(-1, 5)` is 4 and `Wrap(7, 5)` is 2. The current version fails for negative inputs. Fix it.',
      starter: `package main

import "fmt"

// Wrap maps i into [0, n) for n > 0.
func Wrap(i, n int) int {
	return i % n
}

func main() {
	fmt.Println(Wrap(7, 5), Wrap(-1, 5), Wrap(-6, 5))
}
`,
      solution: `package main

import "fmt"

// Wrap maps i into [0, n) for n > 0.
func Wrap(i, n int) int {
	return ((i % n) + n) % n
}

func main() {
	fmt.Println(Wrap(7, 5), Wrap(-1, 5), Wrap(-6, 5))
}
`,
      hints: [
        'What is `-1 % 5` in Go? Remember the sign rule.',
        'The result of `i % n` lies in `-(n-1)..n-1`. Adding `n` makes it non-negative.',
        'Take `% n` once more so non-negative inputs stay in range: `((i % n) + n) % n`.',
      ],
      check: {
        type: 'test',
        testCode: `package main

import "testing"

func TestWrap(t *testing.T) {
	cases := []struct{ i, n, want int }{
		{0, 5, 0},
		{7, 5, 2},
		{5, 5, 0},
		{-1, 5, 4},
		{-5, 5, 0},
		{-6, 5, 4},
		{-11, 3, 1},
	}
	for _, c := range cases {
		if got := Wrap(c.i, c.n); got != c.want {
			t.Errorf("Wrap(%d, %d) = %d; want %d", c.i, c.n, got, c.want)
		}
	}
}
`,
      },
    },
  ],
  summary: [
    'Operands must share a type; only untyped constants adapt.',
    'Integer `/` truncates toward zero; `%` has the sign of the dividend (`-7 % 2 == -1`).',
    'Integer ÷ 0: compile error for constants, runtime panic for variables. Float ÷ 0: ±Inf or NaN.',
    '`++`/`--` are statements, postfix only; `op=` evaluates the left side once.',
  ],
  furtherReading: [
    { title: 'Go spec: Arithmetic operators', url: 'https://go.dev/ref/spec#Arithmetic_operators', kind: 'spec' },
    { title: 'Go spec: Integer operators', url: 'https://go.dev/ref/spec#Integer_operators', kind: 'spec', note: 'Truncated division and the remainder identity.' },
    { title: 'Go spec: IncDec statements', url: 'https://go.dev/ref/spec#IncDec_statements', kind: 'spec' },
    { title: 'Go spec: Assignment statements', url: 'https://go.dev/ref/spec#Assignment_statements', kind: 'spec' },
  ],
  thinking: {
    model: 'Integer arithmetic in Go is exact until it is not: division throws away the fraction toward zero, the remainder keeps the sign of the left operand, and the box can overflow. Before trusting any expression, ask what it does at the edges: negative inputs, zero divisors and huge values.',
    questions: [
      'Are both operands the same type, and is that integer or float?',
      'Can either operand be negative, and does the code assume it cannot?',
      'Can the divisor be zero, and is it a constant or a variable?',
      'Do I need the fraction, so I should convert to float before dividing?',
    ],
    approach: [
      'Pick the arithmetic type first (int for counts, float64 for ratios).',
      'Evaluate the expression by hand with a negative input and with zero.',
      'Guard variable divisors before dividing.',
      'Convert to float64 before the division, not after, when you need a fraction.',
    ],
    rulesOfThumb: [
      'Test oddness with `n%2 != 0`, not `n%2 == 1`, because negative odd numbers give -1.',
      'For wrap-around indexes, use `((i % n) + n) % n` when i can be negative.',
      '`float64(a / b)` is integer division followed by a conversion; `float64(a) / float64(b)` is what you usually want.',
    ],
    misconceptions: [
      {
        myth: '`-7 / 2` is -4, as in Python.',
        reality: 'Go truncates toward zero, so it is -3, and `-7 % 2` is -1.',
      },
    ],
    models: ['run-it-in-your-head', 'predict-then-check'],
  },
}
