import type { Lesson } from '../../../types/content.ts'

export const lesson: Lesson = {
  id: 'l1-types-bool-conversion',
  moduleId: 'l1-m5-types',
  title: 'Booleans and type conversion',
  minutes: 12,
  glossary: ['conversion', 'strconv', 'basic-types', 'representability', 'zero-value'],
  objectives: [
    'Use bool without truthiness: conditions must be boolean expressions',
    'Convert between numeric types explicitly with T(x) and predict truncation and wraparound',
    'Convert between numbers and text with strconv, handling errors',
    'Choose between strconv and fmt for formatting',
  ],
  skills: ['fundamentals'],
  intro: `Go's \`bool\` has two values, \`true\` and \`false\`, and its zero value is \`false\`. There is **no truthiness**: \`0\`, \`""\` and \`nil\` are not false, and \`if n { }\` doesn't compile. You write the comparison you mean: \`if n != 0\`.

Go also has **no implicit numeric conversion**. Adding an \`int32\` to an \`int64\`, or assigning an \`int\` to a \`float64\` variable, is a compile error. You convert explicitly with the type name as a function: \`float64(i)\`, \`int64(x)\`, \`uint8(n)\`.

**Why?** Implicit conversions in C and JavaScript hide bugs: silent truncation, sign changes, \`"5" + 1\`. Go makes every conversion visible in the code, so a reviewer can see exactly where precision might be lost. The cost is a little verbosity.

Conversions between **numbers and text** are not type conversions at all — they're parsing and formatting, which can fail. That's the job of the \`strconv\` package, which returns an \`error\` you must handle.`,
  analogy: `Think of each numeric type as a **differently-sized container** at a lab bench. Go won't pour liquid from one into another behind your back; you have to do the pour yourself (\`T(x)\`). Pour a big beaker into a small vial and it overflows — what's left is the wraparound value. Pour 2.7 ml into a container that only measures whole ml and you get 2.

Text is a **label written on the container**, not the liquid. Reading the label back into a quantity (\`strconv.Atoi\`) can fail if the label says "42x".`,
  visual: {
    spec: {
      kind: 'exec',
      props: {
        title: 'Explicit conversions, step by step',
        code: `package main

import (
	"fmt"
	"strconv"
)

func main() {
	i := 300
	f := float64(i) / 7
	t := int(f)
	b := uint8(i)
	s := strconv.Itoa(i)
	n, err := strconv.Atoi("12a")
	ok := err == nil
	fmt.Println(f, t, b, s, n, ok)
}
`,
        steps: [
          {
            line: 9,
            note: '`i := 300` — an untyped constant gets its default type, `int`.',
            frames: [{ func: 'main', vars: [{ name: 'i', type: 'int', value: '300', changed: true }] }],
          },
          {
            line: 10,
            note: '`float64(i)` converts the value to IEEE-754 double; dividing by the constant 7 is float division. Without the conversion, `i / 7` would be integer division (42).',
            frames: [{ func: 'main', vars: [
              { name: 'i', type: 'int', value: '300' },
              { name: 'f', type: 'float64', value: '42.857142857142854', changed: true },
            ] }],
          },
          {
            line: 11,
            note: '`int(f)` **truncates toward zero** — it does not round. The fraction is simply dropped.',
            frames: [{ func: 'main', vars: [
              { name: 'i', type: 'int', value: '300' },
              { name: 'f', type: 'float64', value: '42.857142857142854' },
              { name: 't', type: 'int', value: '42', changed: true },
            ] }],
          },
          {
            line: 12,
            note: '`uint8(i)` keeps only the low 8 bits: 300 = 0b1_0010_1100 → 0b0010_1100 = **44**. No error, no panic — integer conversion of a variable wraps.',
            frames: [{ func: 'main', vars: [
              { name: 'i', type: 'int', value: '300' },
              { name: 'f', type: 'float64', value: '42.857142857142854' },
              { name: 't', type: 'int', value: '42' },
              { name: 'b', type: 'uint8', value: '44', changed: true },
            ] }],
          },
          {
            line: 13,
            note: '`strconv.Itoa` *formats* the number as decimal text. (`string(i)` would instead produce the character with code point 300, "Ĭ".)',
            frames: [{ func: 'main', vars: [
              { name: 'i', type: 'int', value: '300' },
              { name: 'f', type: 'float64', value: '42.857142857142854' },
              { name: 't', type: 'int', value: '42' },
              { name: 'b', type: 'uint8', value: '44' },
              { name: 's', type: 'string', value: '"300"', changed: true },
            ] }],
          },
          {
            line: 14,
            note: '`strconv.Atoi` *parses* text and can fail. On failure it returns 0 and a non-nil `error` describing the problem.',
            frames: [{ func: 'main', vars: [
              { name: 'i', type: 'int', value: '300' },
              { name: 'f', type: 'float64', value: '42.857142857142854' },
              { name: 't', type: 'int', value: '42' },
              { name: 'b', type: 'uint8', value: '44' },
              { name: 's', type: 'string', value: '"300"' },
              { name: 'n', type: 'int', value: '0', changed: true },
              { name: 'err', type: 'error', value: 'strconv.Atoi: parsing "12a": invalid syntax', changed: true },
            ] }],
          },
          {
            line: 15,
            note: 'A comparison produces a `bool`. This is the idiomatic way to get a boolean from another value — there is no `bool(x)` conversion from numbers or pointers.',
            frames: [{ func: 'main', vars: [
              { name: 'i', type: 'int', value: '300' },
              { name: 'f', type: 'float64', value: '42.857142857142854' },
              { name: 't', type: 'int', value: '42' },
              { name: 'b', type: 'uint8', value: '44' },
              { name: 's', type: 'string', value: '"300"' },
              { name: 'n', type: 'int', value: '0' },
              { name: 'err', type: 'error', value: 'strconv.Atoi: parsing "12a": invalid syntax' },
              { name: 'ok', type: 'bool', value: 'false', changed: true },
            ] }],
          },
          {
            line: 16,
            note: '`fmt.Println` prints each value with its default format: the float in shortest round-trip form, the string without quotes.',
            frames: [{ func: 'main', vars: [
              { name: 'i', type: 'int', value: '300' },
              { name: 'f', type: 'float64', value: '42.857142857142854' },
              { name: 't', type: 'int', value: '42' },
              { name: 'b', type: 'uint8', value: '44' },
              { name: 's', type: 'string', value: '"300"' },
              { name: 'n', type: 'int', value: '0' },
              { name: 'err', type: 'error', value: 'strconv.Atoi: parsing "12a": invalid syntax' },
              { name: 'ok', type: 'bool', value: 'false' },
            ] }],
            output: '42.857142857142854 42 44 300 0 false\n',
          },
        ],
      },
    },
    caption: 'Watch each value change type. Conversions between numeric types never fail at runtime — they truncate (float → int) or wrap (int → smaller int). Parsing text is different: it returns an error. Values match the real program\'s output.',
  },
  internals: `### What the spec guarantees
- **Conversion syntax** is \`T(x)\`. It's allowed between any integer and floating-point types, between a string and \`[]byte\`/\`[]rune\`, from an integer to a string (one rune), and between types with identical underlying types.
- **Integer → integer** (non-constant): the value is sign-extended or truncated to the new width; it never panics. That's why \`uint8(300)\` on a variable is 44.
- **Float → integer**: the fraction is discarded (**truncation toward zero**). If the result doesn't fit in the target type, the conversion still succeeds but the **value is implementation-dependent** — so never rely on it.
- **Integer → float**: rounds to the nearest representable value (large \`int64\`s may lose precision).
- **Constants** must be representable: \`int(2.5)\`, \`uint8(256)\` and \`int8(-129)\` are compile errors.
- **bool** cannot be converted to or from any numeric type. Conditions in \`if\`, \`for\` and \`&&\`/\`||\` must be \`bool\`.

### gc implementation detail
Numeric conversions compile to single machine instructions (sign/zero extension, truncation, or CVT* float instructions) — there's no runtime check. \`strconv\` functions are hand-optimized and don't allocate for small integers in \`Itoa\`. \`fmt\` is reflection-based and slower, which only matters in hot loops.`,
  deepDive: `### strconv in more detail
- \`strconv.ParseInt(s, base, bitSize)\` checks range for the requested size: \`ParseInt("300", 10, 8)\` returns \`strconv.ParseInt: parsing "300": value out of range\`. \`Atoi\` is \`ParseInt(s, 10, 0)\` returning \`int\`.
- Errors are \`*strconv.NumError\` with \`Func\`, \`Num\` and \`Err\` fields; compare \`Err\` with \`strconv.ErrSyntax\` / \`strconv.ErrRange\` via \`errors.Is\`.
- \`strconv.FormatFloat(f, 'f', 2, 64)\` gives fixed decimals; \`'g'\` with precision \`-1\` gives the shortest string that round-trips — the same thing \`fmt.Println\` prints.
- \`strconv.Quote\` / \`Unquote\` convert to and from Go string-literal syntax.`,
  example: {
    code: `package main

import (
	"fmt"
	"strconv"
)

func main() {
	var ready bool
	fmt.Println(ready, !ready)

	count := 3
	ratio := float64(count) / 2
	fmt.Println(count/2, ratio)

	big := 1000
	fmt.Println(int8(big), uint16(big))

	temp := -2.7
	fmt.Println(int(temp))

	s := strconv.Itoa(count) + " items"
	fmt.Println(s)

	n, err := strconv.Atoi("42x")
	fmt.Println(n, err)

	on, err := strconv.ParseBool("true")
	fmt.Println(on, err)

	fmt.Println(strconv.FormatFloat(ratio, 'f', 2, 64), fmt.Sprint(ratio))
}
`,
    runnable: true,
    expectedOutput: `false true
1 1.5
-24 1000
-2
3 items
0 strconv.Atoi: parsing "42x": invalid syntax
true <nil>
1.50 1.5`,
  },
  walkthrough: [
    { lines: [9, 10], text: 'A declared `bool` starts as `false`. `!` negates it.' },
    { lines: [12, 14], text: '`count/2` is integer division (1). Converting one operand with `float64(count)` makes the whole expression float: 1.5. The constant `2` adapts to `float64` automatically because it is untyped.' },
    { lines: [16, 17], text: '1000 is `0x3E8`. `int8` keeps the low byte `0xE8` = 232, which as signed 8-bit is −24. `uint16` can hold 1000, so it\'s unchanged.' },
    { lines: [19, 20], text: 'Float → int truncates toward zero: −2.7 becomes −2, not −3.' },
    { lines: [22, 23], text: '`strconv.Itoa` formats an `int` as decimal. You can\'t write `count + " items"` — Go won\'t mix types.' },
    { lines: [25, 26], text: 'Parsing returns `(value, error)`. "42x" isn\'t a number, so `n` is 0 and `err` explains why. Always check `err`.' },
    { lines: [28, 29], text: '`ParseBool` accepts 1, t, T, TRUE, true, True and the false equivalents. Success returns a nil error, printed as `<nil>`.' },
    { lines: [31, 31], text: '`FormatFloat` with `\'f\', 2` gives two decimals; `fmt.Sprint` gives the shortest round-trip form.' },
  ],
  mistakes: [
    {
      title: 'Using a number (or anything) as a condition',
      wrong: `n := len(items)
if n {
	fmt.Println("have items")
}`,
      right: `if n > 0 {
	fmt.Println("have items")
}`,
      explanation: 'Compile error: `non-boolean condition in if statement`. Go has no truthiness. Write the comparison explicitly; it also documents intent.',
    },
    {
      title: 'Expecting implicit numeric conversion',
      wrong: `i := 3
var f float64 = i`,
      right: `i := 3
var f float64 = float64(i)`,
      explanation: 'Compile error: `cannot use i (variable of type int) as float64 value in variable declaration`. Mixed arithmetic fails the same way: `invalid operation: a + b (mismatched types int32 and int64)`. Convert explicitly — the explicitness is the point.',
    },
    {
      title: 'Using string(n) instead of strconv',
      wrong: `id := 42
key := "user:" + string(id)`,
      right: `id := 42
key := "user:" + strconv.Itoa(id)`,
      explanation: '`string(42)` is "*" (U+002A), not "42". `go vet` reports: `conversion from int to string yields a string of one rune, not a string of digits`.',
    },
    {
      title: 'Ignoring the parse error',
      wrong: `port, _ := strconv.Atoi(os.Getenv("PORT"))
// empty or bad PORT silently becomes 0`,
      right: `port, err := strconv.Atoi(os.Getenv("PORT"))
if err != nil {
	return fmt.Errorf("invalid PORT: %w", err)
}`,
      explanation: 'On failure `Atoi` returns 0, which is often a valid-looking value. Discarding `err` turns bad input into silent wrong behavior.',
    },
  ],
  bestPractices: [
    'Write explicit comparisons in conditions: `n > 0`, `s != ""`, `err != nil`.',
    'Convert at the boundary, once, to the type your code needs — don\'t sprinkle conversions through every expression.',
    'Use `strconv` for number ↔ text in code paths you care about; use `fmt.Sprintf` when composing larger formatted strings.',
    'Always handle the `error` from `strconv.Parse*`/`Atoi`.',
    'When converting to a smaller integer type or from float, check the range first if out-of-range values are possible.',
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'What does this print?',
      code: `package main

import "fmt"

func main() {
	f := 9.99
	n := 257
	fmt.Println(int(f), int(-f), uint8(n), float64(n)/2)
}
`,
      answer: '9 -9 1 128.5',
      explanation: 'Float → int truncates toward zero (9 and −9). `uint8(257)` keeps the low 8 bits: 257 mod 256 = 1. `float64(n)/2` is float division.',
    },
    {
      kind: 'mcq',
      prompt: 'Which expression produces the string `"65"` from `n := 65`?',
      options: ['`string(n)`', '`strconv.Itoa(n)`', '`string(rune(n))`', '`[]byte(n)`'],
      answer: 1,
      explanation: '`strconv.Itoa` formats the decimal digits. `string(n)` and `string(rune(n))` both give "A" (code point 65); `[]byte(n)` doesn\'t compile.',
    },
    {
      kind: 'findbug',
      prompt: 'This program fails to compile. Click the line with the error.',
      code: `package main

import "fmt"

func main() {
	var total int64 = 100
	count := 3
	avg := total / count
	fmt.Println(avg)
}
`,
      bugLines: [8],
      explanation: '`total` is `int64` and `count` is `int`: `invalid operation: total / count (mismatched types int64 and int)`. Fix with `total / int64(count)` (or a float conversion if you want a fractional average).',
    },
    {
      kind: 'mcq',
      prompt: 'Which of these compiles?',
      options: ['`var b bool = 1`', '`ok := bool(1)`', '`ok := 1 != 0`', '`if 1 { }`'],
      answer: 2,
      explanation: 'Only a comparison produces a `bool` from a number. There is no numeric ↔ bool conversion in Go.',
    },
  ],
  exercises: [
    {
      id: 'l1-types-bool-conversion-ex1',
      title: 'Fix the average',
      kind: 'debug',
      difficulty: 'easy',
      prompt: '`Mean(a, b, c int) float64` should return the exact average, e.g. `Mean(1, 2, 2)` is 1.666…. It currently returns 1. Find and fix the conversion bug.',
      starter: `package main

import "fmt"

// Mean returns the arithmetic mean of a, b and c.
func Mean(a, b, c int) float64 {
	return float64((a + b + c) / 3)
}

func main() {
	fmt.Println(Mean(1, 2, 2))
}
`,
      solution: `package main

import "fmt"

// Mean returns the arithmetic mean of a, b and c.
func Mean(a, b, c int) float64 {
	return float64(a+b+c) / 3
}

func main() {
	fmt.Println(Mean(1, 2, 2))
}
`,
      hints: [
        'The conversion happens, but at the wrong time. What type is `(a + b + c) / 3`?',
        'Integer division has already thrown away the fraction before `float64(...)` runs.',
        'Convert the sum first, then divide: `float64(a+b+c) / 3`.',
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"math"
	"testing"
)

func TestMean(t *testing.T) {
	cases := []struct {
		a, b, c int
		want    float64
	}{
		{1, 2, 2, 5.0 / 3},
		{1, 1, 1, 1},
		{0, 0, 1, 1.0 / 3},
		{-1, -2, 0, -1},
	}
	for _, c := range cases {
		if got := Mean(c.a, c.b, c.c); math.Abs(got-c.want) > 1e-12 {
			t.Errorf("Mean(%d, %d, %d) = %v; want %v", c.a, c.b, c.c, got, c.want)
		}
	}
}
`,
      },
    },
    {
      id: 'l1-types-bool-conversion-ex2',
      title: 'Parse and classify',
      kind: 'complete',
      difficulty: 'easy',
      prompt: `Implement \`Classify(s string) string\`:
- if \`s\` is not a valid integer, return \`"invalid"\`
- if it is even, return \`"even"\`
- otherwise return \`"odd"\`

Leading/trailing spaces should be ignored (\`" 7 "\` is odd). Negative numbers count too.`,
      starter: `package main

import (
	"fmt"
	"strconv"
	"strings"
)

// Classify reports whether s is an even integer, an odd integer, or invalid.
func Classify(s string) string {
	// TODO: trim spaces, parse with strconv.Atoi, handle the error
	_ = strings.TrimSpace
	_ = strconv.Atoi
	return ""
}

func main() {
	fmt.Println(Classify("42"), Classify(" 7 "), Classify("x1"))
}
`,
      solution: `package main

import (
	"fmt"
	"strconv"
	"strings"
)

// Classify reports whether s is an even integer, an odd integer, or invalid.
func Classify(s string) string {
	n, err := strconv.Atoi(strings.TrimSpace(s))
	if err != nil {
		return "invalid"
	}
	if n%2 == 0 {
		return "even"
	}
	return "odd"
}

func main() {
	fmt.Println(Classify("42"), Classify(" 7 "), Classify("x1"))
}
`,
      hints: [
        '`strings.TrimSpace(s)` removes surrounding whitespace.',
        '`n, err := strconv.Atoi(...)`; if `err != nil`, the input was not an integer.',
        'Use `n%2 == 0` for even. Don\'t test `n%2 == 1` for odd — it\'s −1 for negative odd numbers.',
      ],
      check: {
        type: 'test',
        testCode: `package main

import "testing"

func TestClassify(t *testing.T) {
	cases := []struct{ in, want string }{
		{"42", "even"},
		{" 7 ", "odd"},
		{"-3", "odd"},
		{"0", "even"},
		{"x1", "invalid"},
		{"", "invalid"},
		{"4.0", "invalid"},
	}
	for _, c := range cases {
		if got := Classify(c.in); got != c.want {
			t.Errorf("Classify(%q) = %q; want %q", c.in, got, c.want)
		}
	}
}
`,
      },
    },
  ],
  summary: [
    '`bool` is `true`/`false` with zero value `false`; there is no truthiness and no numeric ↔ bool conversion.',
    'Go never converts numeric types implicitly; write `T(x)`.',
    'Integer narrowing wraps; float → int truncates toward zero; out-of-range float → int is implementation-dependent.',
    'Constant conversions must be representable or the program doesn\'t compile.',
    'Numbers ↔ text is parsing/formatting: use `strconv` and handle its errors; `string(n)` is a rune, not digits.',
  ],
  furtherReading: [
    { title: 'Go spec: Conversions', url: 'https://go.dev/ref/spec#Conversions', kind: 'spec' },
    { title: 'Go spec: Boolean types', url: 'https://go.dev/ref/spec#Boolean_types', kind: 'spec' },
    { title: 'Package strconv', url: 'https://pkg.go.dev/strconv', kind: 'package' },
    { title: 'A Tour of Go: Type conversions', url: 'https://go.dev/tour/basics/13', kind: 'tutorial' },
    { title: 'Go by Example: Number Parsing', url: 'https://gobyexample.com/number-parsing', kind: 'tutorial' },
  ],
  thinking: {
    model: 'Go makes you say every change of shape out loud. A condition must already be a `bool`, a number changes type only through `T(x)`, and text becomes a number only through a parser that can fail. Each explicit conversion is a spot where information can be lost, so each one deserves a glance.',
    questions: [
      'Is this condition a real comparison, or am I relying on truthiness from another language?',
      'Can the value I am converting be outside the target type\'s range?',
      'Am I converting between number types (`T(x)`) or between text and numbers (`strconv`)?',
      'What should happen when parsing fails?',
    ],
    approach: [
      'Write the comparison you mean (`n != 0`, `s != ""`, `p != nil`).',
      'At each `T(x)`, ask: narrower type, sign change, or float to int? Each can lose data.',
      'Use `strconv` for text and handle its error at the point of parsing.',
      'Add a range check before narrowing when out-of-range values are possible.',
    ],
    rulesOfThumb: [
      '`string(n)` gives a rune, not digits; use `strconv.Itoa` or `fmt.Sprint`.',
      'Float to int truncates toward zero; round first with `math.Round` if you meant rounding.',
      'Prefer `strconv` over `fmt.Sprintf` in hot paths; prefer `fmt` when readability matters more.',
      'Never ignore a parse error; a silent 0 is a wrong answer that looks right.',
    ],
    misconceptions: [
      {
        myth: 'Converting a float that is too big to `int` gives the maximum int or panics.',
        reality: 'The result of an out-of-range float-to-int conversion is implementation-dependent; check the range first.',
      },
    ],
    models: ['invariants-first', 'errors-are-values'],
  },
}
