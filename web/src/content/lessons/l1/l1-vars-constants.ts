import type { Lesson } from '../../../types/content.ts'

export const lesson: Lesson = {
  id: 'l1-vars-constants',
  moduleId: 'l1-m4-variables',
  title: 'Constants and iota',
  minutes: 14,
  glossary: ['constant', 'untyped-constant', 'iota', 'enum-pattern', 'representability', 'time-duration'],
  objectives: [
    'Declare typed and untyped constants and know what can be a constant',
    'Explain untyped constants, default types and exact compile-time arithmetic',
    'Build enumerations and bit-size sequences with iota',
    'Distinguish compile-time constant overflow from run-time integer wrap-around',
  ],
  skills: ['fundamentals'],
  intro: `A **constant** is a value fixed at compile time: \`const maxConns = 100\`. Only booleans, numbers (including runes) and strings can be constants - no slices, maps or structs - and the initializer must be computable by the compiler (\`math.Sqrt(2)\` is not; \`1 << 10\` and \`len("abc")\` are).

Go's twist is the **untyped constant**. \`const big = 1 << 100\` has no Go type yet; it is an exact mathematical number. It only takes a type when used: assigned to a \`float64\` it becomes a float, passed to a \`time.Duration\` parameter it becomes a duration. That's why \`2 * time.Second\` works without a conversion even though Go never converts between *variables* of different types implicitly.

\`iota\` is a counter inside a \`const ( ... )\` block - 0, 1, 2, ... per line - used to build enumerations and bit patterns without typing every value.`,
  analogy: `An untyped constant is a measurement written as a pure number on a recipe ("3"), not yet in cups or grams. It becomes "3 cups" or "3 grams" only when you pour it into a specific container (a typed variable or parameter) - and the kitchen scale (the compiler) refuses if it doesn't fit the container. A variable is already in a container: pour it into a smaller one at run time and it spills (wraps around) silently.`,
  visual: {
    spec: { kind: 'bits', props: { type: 'uint8', initial: 200, allowTypeSwitch: true } },
    caption: `The byte \`11001000\` is **200** as a \`uint8\`. Switch the type to \`int8\`: the same bits read as **-56**. That is what a run-time conversion of a *variable* does (\`int8(v)\` where \`v\` is a \`uint8\` 200). With a *constant* the compiler checks the value instead: \`int8(200)\` and \`var x int8 = 200\` are compile errors (\`constant 200 overflows int8\` and \`cannot use 200 (untyped int constant) as int8 value in variable declaration (overflows)\`). Constants never wrap.`,
  },
  internals: `### Untyped constants (spec)
- Literals like \`42\`, \`4.2\`, \`'x'\`, \`"s"\`, \`true\`, and \`const\` declarations without a type, are **untyped**. Each kind has a **default type** used when a type is needed and none is given: \`int\`, \`float64\`, \`rune\`, \`string\`, \`bool\`, \`complex128\`. So \`x := 42\` makes an \`int\`.
- Constant expressions are evaluated **exactly**. The spec requires implementations to represent integer constants with at least 256 bits and floats with at least a 256-bit mantissa; \`const big = 1 << 100\` is fine, and \`big >> 98\` is exactly 4.
- When a constant is used where a type is required, it must be **representable** in that type, or it's a compile error. Constants never overflow silently.
- A typed constant (\`const n int8 = 5\`) behaves like a typed value in expressions: it won't mix with other types.

### iota (spec)
Within a parenthesized \`const\` block, \`iota\` is the index of the current **ConstSpec** (line), starting at 0. A line with no expression repeats the previous expression (and type) with the new \`iota\`. \`iota\` resets to 0 in each new \`const\` block.

### gc implementation detail
Constants occupy no storage: the compiler substitutes their values directly into instructions or data. You can't take the address of a constant (\`&c\` is an error), and \`const\` cannot be assigned to.`,
  deepDive: `### Typed enums and their limits
\`type Weekday int\` plus \`iota\` constants gives you named values with a distinct type: \`Weekday\` and \`int\` don't mix without conversion. But Go enums are **open**: \`Weekday(42)\` is a valid value, so code should handle unknown values (e.g. a \`default\` in a switch). Add a \`String() string\` method (later lesson) or generate one with the \`stringer\` tool (\`golang.org/x/tools/cmd/stringer\`).

### Common iota patterns
\`\`\`go
const (
	_  = iota             // skip zero
	KB = 1 << (10 * iota) // 1 << 10
	MB                    // 1 << 20
	GB                    // 1 << 30
)

type Perm uint8

const (
	Read  Perm = 1 << iota // 1
	Write                  // 2
	Exec                   // 4
)
\`\`\`
Starting an enum at \`iota + 1\` (or skipping 0 with \`_\`) lets the zero value mean "unset".

### Exact arithmetic pays off
\`const c = 0.1; c*3 == 0.3\` is **true**, because the constant arithmetic is exact. With a \`float64\` variable, \`v*3 == 0.3\` is **false** - binary floating point can't represent 0.1 exactly.`,
  example: {
    code: `package main

import (
	"fmt"
	"time"
)

type Weekday int

const (
	Sunday Weekday = iota
	Monday
	Tuesday
)

const (
	_  = iota // skip 0
	KB = 1 << (10 * iota)
	MB
	GB
)

const huge = 1 << 100 // untyped: exact, no int could hold it

func main() {
	const timeout = 2 * time.Second
	var half float64 = 1 / 2.0
	small := huge >> 98 // exact constant arithmetic: 4

	fmt.Println(Sunday, Monday, Tuesday)
	fmt.Println(KB, MB, GB)
	fmt.Println(timeout, half, small)
	fmt.Printf("%T %T %T\\n", Tuesday, small, timeout)
}
`,
    runnable: true,
    expectedOutput: `0 1 2
1024 1048576 1073741824
2s 0.5 4
main.Weekday int time.Duration`,
  },
  walkthrough: [
    { lines: [8, 14], text: `A defined type \`Weekday\` and an enumeration: \`iota\` is 0, 1, 2 on successive lines. \`Monday\` and \`Tuesday\` repeat the expression \`Weekday = iota\` implicitly, so all three have type \`Weekday\`.` },
    { lines: [16, 21], text: `\`_\` throws away iota 0. Then \`1 << (10 * iota)\` repeats with iota 1, 2, 3: 2¹⁰, 2²⁰, 2³⁰. These are untyped, so they print as plain ints.` },
    { lines: [23, 23], text: `\`huge\` is 2¹⁰⁰ - far beyond \`int64\` - legal because it's an untyped constant. Using it directly as an \`int\` would be a compile error (\`overflows\`).` },
    { lines: [26, 26], text: `\`time.Second\` is a typed constant of type \`time.Duration\`; the untyped \`2\` adopts that type. \`Duration\` prints as \`2s\`.` },
    { lines: [27, 28], text: `\`1 / 2.0\` is an untyped float constant 0.5. \`huge >> 98\` is computed exactly by the compiler as 4, which fits in the default type \`int\`.` },
    { lines: [30, 33], text: `\`%T\` shows the types: the enum keeps its named type, \`small\` got the default \`int\`, and \`timeout\` is a \`time.Duration\`.` },
  ],
  mistakes: [
    {
      title: 'Non-constant initializer',
      wrong: `const root2 = math.Sqrt(2)`,
      right: `var root2 = math.Sqrt(2)
// or the exact constant: const root2 = math.Sqrt2`,
      explanation: `Function calls (except a few built-ins like \`len\` on constants) run at run time. Error: \`math.Sqrt(2) (value of type float64) is not constant\`.`,
    },
    {
      title: 'Wanting a constant slice or map',
      wrong: `const primes = []int{2, 3, 5}`,
      right: `var primes = []int{2, 3, 5}  // or a func returning a fresh copy`,
      explanation: `Only booleans, numbers and strings can be constants: \`[]int{…} (value of type []int) is not constant\`. Use a package-level \`var\`, and don't mutate it.`,
    },
    {
      title: 'Overflowing a typed constant or variable',
      wrong: `var level int8 = 200`,
      right: `var level int16 = 200   // or uint8`,
      explanation: `\`cannot use 200 (untyped int constant) as int8 value in variable declaration (overflows)\`. The compiler checks constants against the target type. (A run-time conversion of a variable would wrap instead - see the bits visual.)`,
    },
    {
      title: 'Mixing a typed enum with plain ints',
      wrong: `var d Weekday = Monday
n := 2
fmt.Println(d + n)`,
      right: `fmt.Println(d + Weekday(n))   // or: d + 2 (untyped constant)`,
      explanation: `\`invalid operation: d + n (mismatched types Weekday and int)\`. Untyped constants adapt (\`d + 2\` works); typed variables need an explicit conversion.`,
    },
  ],
  bestPractices: [
    `Use constants for values known at compile time; leave them untyped unless a specific type adds meaning or safety.`,
    `Give enumerations their own type (\`type Status int\`) so they can't be mixed up with unrelated ints.`,
    `Reserve the zero value for "unknown/unset" when it helps (\`_ = iota\` or start at \`iota + 1\`).`,
    `Always handle unexpected enum values; Go enums are open.`,
    `Express units with typed constants: \`5 * time.Second\`, not a bare \`5\`.`,
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'What does this print?',
      code: `package main

import "fmt"

const (
	A = iota * 10
	B
	_
	D
)

const E = iota

func main() {
	fmt.Println(A, B, D, E)
}
`,
      answer: `0 10 30 0`,
      explanation: `In the block, each line repeats \`iota * 10\` with iota 0, 1, 2, 3; the blank line-slot (iota 2) is skipped, so \`D\` is 30. \`iota\` restarts at 0 in every new \`const\` declaration, so \`E\` is 0.`,
    },
    {
      kind: 'predict',
      prompt: 'Constant vs variable arithmetic. What does this print?',
      code: `package main

import "fmt"

func main() {
	const c = 0.1
	v := 0.1
	fmt.Println(c*3 == 0.3, v*3 == 0.3)
	fmt.Println(7/2, 7/2.0)
}
`,
      answer: `true false
3 3.5`,
      explanation: `\`c*3\` is evaluated exactly at compile time, so it equals 0.3. \`v\` is a \`float64\`; 0.1 can't be represented exactly in binary, so \`v*3\` is 0.30000000000000004. \`7/2\` is untyped integer division (3); \`7/2.0\` is a float constant (3.5).`,
    },
    {
      kind: 'mcq',
      prompt: 'Why does `timeout := 3 * time.Second` compile, while `n := 3; timeout := n * time.Second` does not?',
      options: [
        'time.Second is untyped',
        '3 is an untyped constant that takes the type time.Duration; n is a typed int variable and Go never converts variables implicitly',
        'Multiplication with variables is not allowed in Go',
        'It\'s a bug in the compiler',
      ],
      answer: 1,
      explanation: `\`time.Second\` is a typed \`Duration\` constant. An untyped \`3\` converts to \`Duration\`; an \`int\` variable doesn't (\`mismatched types int and time.Duration\`). Fix: \`time.Duration(n) * time.Second\`.`,
    },
    {
      kind: 'findbug',
      prompt: 'Which line does not compile?',
      code: `package main

import (
	"fmt"
	"math"
)

const pi = math.Pi
const limit uint8 = 255
const half = limit / 2
const area = math.Pow(2, 2) * pi

func main() {
	fmt.Println(pi, limit, half, area)
}
`,
      bugLines: [11],
      explanation: `\`math.Pi\` is itself a constant, and arithmetic on constants is constant. But \`math.Pow\` is a function call evaluated at run time: \`math.Pow(2, 2) (value of type float64) is not constant\`.`,
    },
  ],
  exercises: [
    {
      id: 'l1-vars-constants-ex1',
      title: 'A log-level enum',
      kind: 'complete',
      difficulty: 'easy',
      prompt: `1. Using \`iota\`, declare constants \`Debug\`, \`Info\`, \`Warn\`, \`Error\` of type \`Level\` with values 0, 1, 2, 3.
2. Implement \`levelName(l Level) string\` returning \`"DEBUG"\`, \`"INFO"\`, \`"WARN"\`, \`"ERROR"\`, and for anything else \`"Level(N)"\` (e.g. \`"Level(7)"\`) - remember enums are open.`,
      starter: `package main

import "fmt"

type Level int

// TODO: declare Debug, Info, Warn, Error using iota
const Debug Level = 0

func levelName(l Level) string {
	// TODO
	return ""
}

func main() {
	fmt.Println(levelName(Debug))
}
`,
      solution: `package main

import "fmt"

type Level int

const (
	Debug Level = iota
	Info
	Warn
	Error
)

func levelName(l Level) string {
	switch l {
	case Debug:
		return "DEBUG"
	case Info:
		return "INFO"
	case Warn:
		return "WARN"
	case Error:
		return "ERROR"
	}
	return fmt.Sprintf("Level(%d)", int(l))
}

func main() {
	fmt.Println(levelName(Debug))
}
`,
      hints: [
        'In a `const ( ... )` block, write `Debug Level = iota` on the first line and just the names on the next lines.',
        'A `switch l { case Debug: return "DEBUG" ... }` maps values to names.',
        'For the fallback: `fmt.Sprintf("Level(%d)", int(l))`.',
      ],
      check: {
        type: 'test',
        testCode: `package main

import "testing"

func TestLevels(t *testing.T) {
	if Debug != 0 || Info != 1 || Warn != 2 || Error != 3 {
		t.Fatalf("values = %d %d %d %d, want 0 1 2 3", Debug, Info, Warn, Error)
	}
	tests := map[Level]string{Debug: "DEBUG", Info: "INFO", Warn: "WARN", Error: "ERROR", 7: "Level(7)"}
	for l, want := range tests {
		if got := levelName(l); got != want {
			t.Errorf("levelName(%d) = %q, want %q", int(l), got, want)
		}
	}
}
`,
      },
      expectedOutputDescription: 'Tests pass for all four levels and an unknown value.',
    },
    {
      id: 'l1-vars-constants-ex2',
      title: 'Fix the constants',
      kind: 'debug',
      difficulty: 'easy',
      prompt: `Make this program compile and print exactly:

\`\`\`text
300 1.4142135623730951 20
\`\`\`

Keep \`maxRetries\` a constant; decide for each of the others whether it can be one.`,
      starter: `package main

import (
	"fmt"
	"math"
)

const maxRetries int8 = 300
const root2 = math.Sqrt(2)

func main() {
	const limit = 10
	limit = limit * 2
	fmt.Println(maxRetries, root2, limit)
}
`,
      solution: `package main

import (
	"fmt"
	"math"
)

const maxRetries = 300

var root2 = math.Sqrt(2)

func main() {
	limit := 10
	limit = limit * 2
	fmt.Println(maxRetries, root2, limit)
}
`,
      hints: [
        '300 does not fit in `int8` (max 127). Drop the type or pick a larger one.',
        '`math.Sqrt` runs at run time, so its result can only initialize a variable.',
        'A constant can never be assigned to; make `limit` a variable (or compute `10 * 2` in the constant).',
      ],
      check: { type: 'output', expected: '300 1.4142135623730951 20' },
      expectedOutputDescription: '`300 1.4142135623730951 20`',
    },
  ],
  summary: [
    'Constants are compile-time booleans, numbers or strings; initializers must be constant expressions.',
    'Untyped constants are exact and take a type only when used (default types: int, float64, rune, string, bool, complex128).',
    'A constant that does not fit its target type is a compile error; variables wrap at run time.',
    'iota counts lines in a const block from 0; omitted expressions repeat; it resets per block.',
    'Typed enums (type Level int + iota) prevent mixing, but are open - handle unknown values.',
  ],
  furtherReading: [
    { title: 'Constants (The Go Blog)', url: 'https://go.dev/blog/constants', kind: 'blog', note: 'The definitive explanation of untyped constants.' },
    { title: 'Go spec: Constants', url: 'https://go.dev/ref/spec#Constants', kind: 'spec' },
    { title: 'Go spec: Iota', url: 'https://go.dev/ref/spec#Iota', kind: 'spec' },
    { title: 'Effective Go: Constants', url: 'https://go.dev/doc/effective_go#constants', kind: 'official' },
    { title: 'Go by Example: Constants', url: 'https://gobyexample.com/constants', kind: 'tutorial' },
  ],
  thinking: {
    model: 'An untyped constant is a pure number in the compiler\'s head, exact and without a type, that only becomes `int`, `float64` or `time.Duration` at the moment you use it. That is why `2 * time.Second` works and why constants can do arithmetic variables cannot.',
    questions: [
      'Can the compiler compute this value, or does it need run time?',
      'Is this constant typed or untyped, and what type will it take where it is used?',
      'Will the value fit the type it lands in?',
      'For an iota enum: what does the zero value mean, and what happens to unknown values?',
    ],
    approach: [
      'Check the initialiser is a constant expression (literals, other constants, `len` of a constant string).',
      'Leave it untyped unless you want the compiler to stop mixing it with other types.',
      'For enums, declare a named type and use iota; decide whether 0 is a real value or "unknown".',
      'Add a `String` method and a `default` case so new or bad values are visible.',
    ],
    rulesOfThumb: [
      'Make the zero value of an enum mean "unset" or the safest default.',
      'Constant overflow is a compile error, variable overflow wraps silently; constants are where the compiler can help.',
      'Never reorder or insert into the middle of a persisted iota list; append new values at the end.',
    ],
    misconceptions: [
      {
        myth: 'A typed enum restricts the variable to the declared values.',
        reality: 'It is just a named integer type; any value of that type is legal, so code must handle unknown ones.',
      },
    ],
    models: ['invariants-first', 'data-outlives-code'],
  },
}
