import type { Lesson } from '../../../types/content.ts'

export const lesson: Lesson = {
  id: 'l1-types-numbers',
  moduleId: 'l1-m5-types',
  title: 'Integers and floating-point numbers',
  minutes: 16,
  glossary: ['basic-types', 'integer-overflow', 'untyped-constant', 'representability', 'conversion', 'constant'],
  objectives: [
    'Pick the right numeric type: int, sized integers, unsigned, float64',
    'Explain why int is 32 or 64 bits depending on the platform',
    'Predict two\'s-complement wraparound for runtime overflow, and recognize constant overflow as a compile error',
    'Explain why 0.1+0.2 != 0.3 for float64 and compare floats safely',
    'Use untyped constants and know their default types',
  ],
  skills: ['fundamentals'],
  intro: `Go has a small, explicit set of numeric types. Integers come in fixed sizes — \`int8\`, \`int16\`, \`int32\`, \`int64\` and their unsigned twins \`uint8\`…\`uint64\` — plus the platform-sized \`int\` and \`uint\`. Floating point is \`float32\` and \`float64\` (IEEE-754), and there are \`complex64\`/\`complex128\`.

**Why so many?** Go is a systems language: it talks to file formats, network protocols and hardware where an exact width matters. But for everyday counting, indexing and lengths you use plain \`int\` — \`len()\` returns \`int\`, loop counters are \`int\`, and the standard library speaks \`int\`.

**The problem it solves:** numbers in Go behave predictably. There is no silent promotion between types (an \`int32\` plus an \`int64\` is a compile error), overflow is *defined* (it wraps; it is never undefined behavior like signed overflow in C), and constants are checked at compile time, so \`var b int8 = 300\` never compiles.

The default choices: \`int\` for integers, \`float64\` for real numbers. Reach for sized or unsigned types only when an API, a format or memory layout demands it.`,
  analogy: `Integer types are like **car odometers** with a fixed number of wheels. An \`int8\` has room for 256 distinct readings (−128…127). Roll it past the last reading and it wraps around to the other end — the odometer doesn't explode, it just shows a wrong-looking number.

\`float64\` is like **scientific notation with a fixed number of significant digits**: it covers huge and tiny magnitudes, but most decimal fractions (like 0.1) can only be approximated, the same way 1/3 can't be written exactly in decimal.`,
  visual: {
    spec: { kind: 'bits', props: { type: 'int8', initial: 127, allowTypeSwitch: true } },
    caption: `Each box is one bit. For signed types the top bit carries weight **−2ⁿ⁻¹** (two's complement), so \`01111111\` is 127 and adding 1 gives \`10000000\` = −128. Try incrementing past the maximum, then switch the type to \`uint8\` to see the same bits read as 128. This is exactly how Go represents integers.`,
  },
  internals: `### What the spec guarantees
- **Sized integers** are exactly the width in their name. Signed integers use **two's complement** representation.
- **\`int\` and \`uint\`** are "either 32 or 64 bits" — the spec leaves it to the platform. \`uintptr\` is big enough to hold a pointer. \`byte\` is an alias for \`uint8\`, \`rune\` an alias for \`int32\`.
- **Overflow of non-constant integers wraps.** Unsigned arithmetic is computed modulo 2ⁿ; signed arithmetic wraps the same way in two's complement, and "overflow does not cause a run-time panic". The compiler may **not** assume overflow can't happen — unlike C, where signed overflow is undefined behavior.
- **Constant expressions are exact.** Untyped constants have arbitrary precision; converting one to a type that can't represent it is a compile error. That's why \`0.1 + 0.2 == 0.3\` is *true* when all three are constants.
- **float32/float64** are IEEE-754 binary floating point.
- **Default types:** an untyped integer constant becomes \`int\`, a floating constant \`float64\`, a rune constant \`rune\`, a complex constant \`complex128\` — e.g. in \`x := 3\` and \`y := 2.5\`.

### gc implementation detail
On the 64-bit targets you'll use almost everywhere (amd64, arm64), \`int\` and \`uint\` are **64 bits**; on 32-bit targets (386, arm, mips) they're 32. \`strconv.IntSize\` reports which one you got. Arithmetic compiles to plain machine instructions — no overflow checks are inserted, which is why wrapping costs nothing.`,
  deepDive: `### Floating-point details worth knowing
- **Fused multiply-add:** the spec allows an implementation to fuse operations like \`x*y + z\` into one FMA instruction (one rounding instead of two), and gc does so on some architectures (arm64, for example). An explicit conversion \`float64(x*y) + z\` forces the intermediate rounding if you need bit-for-bit reproducibility across architectures.
- **NaN:** \`math.NaN()\` is not equal to anything, including itself. Use \`math.IsNaN\`.
- **Integer vs float exactness:** \`float64\` has a 53-bit significand, so integers above 2⁵³ (9007199254740992) can't all be represented. Don't store 64-bit IDs in a float64 (a common JSON-in-JavaScript pitfall too).
- **Overflow detection:** Go has no checked-arithmetic operators. Check before you compute (for \`b > 0\`, \`a > math.MaxInt64 - b\` means \`a + b\` would overflow), or use \`math/bits\` (\`bits.Add64\`, \`bits.Mul64\`) which return carry/high bits, or \`math/big\` for arbitrary precision.`,
  example: {
    code: `package main

import (
	"fmt"
	"math"
	"strconv"
)

func main() {
	fmt.Println("int bits:", strconv.IntSize)
	fmt.Println("int8 range:", math.MinInt8, "to", math.MaxInt8)
	fmt.Println("uint8 max:", math.MaxUint8)

	var small int8 = 127
	small++
	fmt.Println("127+1 as int8:", small)

	var u uint8 = 0
	u--
	fmt.Println("0-1 as uint8:", u)

	a, b := 0.1, 0.2
	fmt.Println(a+b == 0.3, a+b)
	fmt.Println(math.Abs((a+b)-0.3) < 1e-9)
	fmt.Printf("%.2f\\n", a+b)
	fmt.Println(0.1+0.2 == 0.3)
}
`,
    runnable: true,
    expectedOutput: `int bits: 64
int8 range: -128 to 127
uint8 max: 255
127+1 as int8: -128
0-1 as uint8: 255
false 0.30000000000000004
true
0.30
true`,
  },
  walkthrough: [
    { lines: [10, 10], text: '`strconv.IntSize` is a constant: 64 on the sandbox (amd64). On a 32-bit platform this line would print 32.' },
    { lines: [11, 12], text: 'The `math` package defines `MinInt8`, `MaxInt8`, `MaxUint8`, … as untyped constants, so they print as plain numbers.' },
    { lines: [14, 16], text: '`small` is a *variable*, so `small++` is a runtime operation: `01111111 + 1 = 10000000`, which reads as −128 in two\'s complement. No panic, no error — it wraps.' },
    { lines: [18, 20], text: 'Unsigned wraps the other way: 0 − 1 is computed modulo 2⁸, giving 255.' },
    { lines: [22, 23], text: '`a` and `b` are `float64` variables. Neither 0.1 nor 0.2 is exactly representable in binary, and their rounded sum is one ULP above the float64 closest to 0.3, so `==` is false.' },
    { lines: [24, 25], text: 'Compare floats with a tolerance, and round only when *displaying* (`%.2f`).' },
    { lines: [26, 26], text: 'Here all operands are **untyped constants**, evaluated exactly at compile time: 0.1 + 0.2 is exactly 0.3, so this prints `true`. Same digits, different rules.' },
  ],
  mistakes: [
    {
      title: 'Assuming overflow is detected',
      wrong: `var count int8 = 120
for i := 0; i < 10; i++ {
	count++ // silently wraps to -126 at the end
}`,
      right: `var count int = 120 // use int unless you need a specific width
for i := 0; i < 10; i++ {
	count++
}`,
      explanation: 'Runtime integer overflow wraps silently in Go — no panic, no error. Small types make it easy to hit. Default to `int`; if overflow matters (money, sizes from untrusted input), check bounds explicitly or use `math/bits` / `math/big`.',
    },
    {
      title: 'Constant that does not fit the type',
      wrong: `var b int8 = 300`,
      right: `var b int16 = 300 // or keep int8 and pick a value in -128..127`,
      explanation: 'Constants are checked at compile time:\n\n`cannot use 300 (untyped int constant) as int8 value in variable declaration (overflows)`\n\nThis is a feature: the compiler catches the bug before the program runs. Only *non-constant* arithmetic wraps.',
    },
    {
      title: 'Comparing floats with ==',
      wrong: `if total == 0.3 { /* rarely true after arithmetic */ }`,
      right: `const eps = 1e-9
if math.Abs(total-0.3) < eps { /* ... */ }`,
      explanation: 'Computed `float64` values carry rounding error. Use a tolerance appropriate to your magnitudes. For money, don\'t use floats at all: store integer cents (`int64`) or use a decimal library.',
    },
    {
      title: 'Choosing uint to mean "never negative"',
      wrong: `func remaining(total, used uint) uint {
	return total - used // used > total wraps to a huge number
}`,
      right: `func remaining(total, used int) int {
	return total - used // can be negative; check it
}`,
      explanation: 'Unsigned types don\'t prevent negative results — they wrap them into enormous positive values (`3 - 5` becomes 18446744073709551614 as `uint`). Use `int` for quantities and validate ranges; keep unsigned types for bit manipulation and wire formats.',
    },
  ],
  bestPractices: [
    'Use `int` for counts, indexes and lengths; use `float64` for real numbers. Sized types only when a format, API or memory layout requires them.',
    'Never use floating point for money. Use integer minor units (cents) in an `int64`.',
    'Compare floats with a tolerance; format with `%.Nf` for display instead of rounding the stored value.',
    'Use the `math` constants (`math.MaxInt64`, `math.MaxUint8`, …) instead of hand-typed limits.',
    'If overflow is possible, guard against it explicitly — Go will not tell you at runtime.',
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'How many bits is `int` in Go?',
      options: [
        'Always 32',
        'Always 64',
        'Either 32 or 64 depending on the target platform (64 on amd64/arm64)',
        'Arbitrary precision, like Python',
      ],
      answer: 2,
      explanation: 'The spec says `int` and `uint` are implementation-specific, either 32 or 64 bits. On today\'s 64-bit platforms it is 64. Use `int64` when you need exactly 64 bits regardless of platform.',
    },
    {
      kind: 'predict',
      prompt: 'What does this print?',
      code: `package main

import "fmt"

func main() {
	var x uint8 = 250
	x += 10
	fmt.Println(x)

	var y int8 = -128
	y--
	fmt.Println(y)
}
`,
      answer: `4
127`,
      explanation: '250 + 10 = 260, and 260 mod 256 = 4. For `int8`, −128 − 1 wraps to the other end of the range: 127. Runtime overflow wraps silently.',
    },
    {
      kind: 'predict',
      prompt: 'Constants vs variables. What does this print?',
      code: `package main

import "fmt"

func main() {
	fmt.Println(0.1+0.2 == 0.3)
	a := 0.1
	fmt.Println(a+0.2 == 0.3)
}
`,
      answer: `true
false`,
      explanation: 'The first comparison is between untyped constants, computed exactly at compile time. In the second, `a` is a `float64` variable, so the addition happens in IEEE-754 binary floating point and picks up rounding error.',
    },
    {
      kind: 'findbug',
      prompt: 'This program does not compile. Click the line the compiler rejects.',
      code: `package main

import "fmt"

func main() {
	var level int8 = 100
	level += 100
	var max int8 = 200
	fmt.Println(level, max)
}
`,
      bugLines: [8],
      explanation: 'Line 8 assigns the constant 200 to an `int8` (range −128…127): `cannot use 200 (untyped int constant) as int8 value in variable declaration (overflows)`. Line 7 compiles — `level` is a variable, so the addition wraps at runtime (to −56).',
    },
    {
      kind: 'mcq',
      prompt: 'You are storing account balances. Which representation is most appropriate?',
      options: ['`float64` dollars', '`float32` dollars', '`int64` cents', '`uint` dollars'],
      answer: 2,
      explanation: 'Integer minor units are exact. Floats can\'t represent most decimal fractions, and `uint` wraps negative balances into huge positives.',
    },
  ],
  exercises: [
    {
      id: 'l1-types-numbers-ex1',
      title: 'Overflow-checked addition',
      kind: 'complete',
      difficulty: 'medium',
      prompt: `Go won't tell you when \`int8\` arithmetic overflows, so write a function that does.

Implement \`AddInt8(a, b int8) (int8, bool)\` that returns the sum and \`true\` if it fits in an \`int8\`, or \`0, false\` if the true mathematical result would be outside −128…127.`,
      starter: `package main

import "fmt"

// AddInt8 returns a+b and true, or 0 and false if a+b overflows int8.
func AddInt8(a, b int8) (int8, bool) {
	// TODO
	return 0, false
}

func main() {
	fmt.Println(AddInt8(100, 27))
	fmt.Println(AddInt8(100, 28))
	fmt.Println(AddInt8(-100, -29))
}
`,
      solution: `package main

import (
	"fmt"
	"math"
)

// AddInt8 returns a+b and true, or 0 and false if a+b overflows int8.
func AddInt8(a, b int8) (int8, bool) {
	sum := int(a) + int(b) // compute in a wider type: no wrap possible
	if sum > math.MaxInt8 || sum < math.MinInt8 {
		return 0, false
	}
	return int8(sum), true
}

func main() {
	fmt.Println(AddInt8(100, 27))
	fmt.Println(AddInt8(100, 28))
	fmt.Println(AddInt8(-100, -29))
}
`,
      hints: [
        'If you add two `int8` values directly, the result has already wrapped by the time you look at it.',
        'Convert both operands to a wider type (`int`) first, then add. The wide sum is the true mathematical result.',
        'Compare the wide sum with `math.MinInt8` and `math.MaxInt8`; if it fits, convert back with `int8(sum)`.',
      ],
      check: {
        type: 'test',
        testCode: `package main

import "testing"

func TestAddInt8(t *testing.T) {
	cases := []struct {
		a, b int8
		want int8
		ok   bool
	}{
		{1, 2, 3, true},
		{100, 27, 127, true},
		{100, 28, 0, false},
		{-100, -28, -128, true},
		{-100, -29, 0, false},
		{127, -128, -1, true},
		{0, 0, 0, true},
	}
	for _, c := range cases {
		got, ok := AddInt8(c.a, c.b)
		if got != c.want || ok != c.ok {
			t.Errorf("AddInt8(%d, %d) = %d, %v; want %d, %v", c.a, c.b, got, ok, c.want, c.ok)
		}
	}
}
`,
      },
      expectedOutputDescription: 'All test cases pass, including the boundaries 127 and −128.',
    },
    {
      id: 'l1-types-numbers-ex2',
      title: 'Explore the edges',
      kind: 'challenge',
      difficulty: 'easy',
      prompt: `Print exactly these four lines using variables and arithmetic (not by typing the numbers):

\`\`\`
-128
0
false
true
\`\`\`

1. An \`int8\` variable holding \`math.MaxInt8\`, incremented once.
2. A \`uint16\` variable holding \`math.MaxUint16\`, incremented once.
3. Whether \`float64\` variables \`x := 0.1\` times 3 equals \`0.3\`.
4. Whether that product is within \`1e-9\` of 0.3.`,
      starter: `package main

import (
	"fmt"
	"math"
)

func main() {
	var a int8 = math.MaxInt8
	// TODO: increment a and print it

	var b uint16 = math.MaxUint16
	// TODO: increment b and print it

	x := 0.1
	// TODO: print whether x*3 == 0.3, then whether it is within 1e-9 of 0.3
	_ = x
	fmt.Println(a, b)
}
`,
      solution: `package main

import (
	"fmt"
	"math"
)

func main() {
	var a int8 = math.MaxInt8
	a++
	fmt.Println(a)

	var b uint16 = math.MaxUint16
	b++
	fmt.Println(b)

	x := 0.1
	fmt.Println(x*3 == 0.3)
	fmt.Println(math.Abs(x*3-0.3) < 1e-9)
}
`,
      hints: [
        '`a++` on a variable at its maximum wraps to the minimum.',
        'An unsigned type at its maximum wraps to 0.',
        'Use `math.Abs(x*3 - 0.3) < 1e-9` for the tolerant comparison.',
      ],
      check: { type: 'output', expected: '-128\n0\nfalse\ntrue' },
    },
  ],
  summary: [
    'Use `int` and `float64` by default; sized and unsigned types are for formats, APIs and bit work.',
    '`int`/`uint` are 32 or 64 bits depending on the platform — 64 on amd64/arm64.',
    'Non-constant integer overflow wraps (two\'s complement), with no panic; it is defined behavior, not UB.',
    'Constant overflow is a compile error, and untyped constants are computed exactly.',
    '`float64` is IEEE-754: 0.1+0.2 != 0.3 at runtime. Compare with a tolerance; never use floats for money.',
  ],
  furtherReading: [
    { title: 'Go spec: Numeric types', url: 'https://go.dev/ref/spec#Numeric_types', kind: 'spec' },
    { title: 'Go spec: Integer overflow', url: 'https://go.dev/ref/spec#Integer_overflow', kind: 'spec' },
    { title: 'Constants (Go blog)', url: 'https://go.dev/blog/constants', kind: 'blog', note: 'Why untyped constants behave like exact numbers.' },
    { title: 'Package math/bits', url: 'https://pkg.go.dev/math/bits', kind: 'package', note: 'Add64/Mul64 with carry for overflow-aware arithmetic.' },
    { title: 'A Tour of Go: Basic types', url: 'https://go.dev/tour/basics/11', kind: 'tutorial' },
  ],
  thinking: {
    model: 'Every number type is a fixed-size box. Integers wrap around like an odometer when they overflow, and floats are binary approximations with about 15–16 significant decimal digits. Go never silently changes a number\'s box, so conversions are where you make the risk visible.',
    questions: [
      'What is the largest and smallest value this quantity can reach in production?',
      'Does it fit the type, including on a 32-bit platform if I use `int`?',
      'Is this exact (counts, money in cents) or measured (ratios, physics)?',
      'Where do conversions happen, and can any of them truncate or wrap?',
    ],
    approach: [
      'Default to `int` for counts and indexes and `float64` for measurements.',
      'Estimate the maximum value and check it against the type\'s range.',
      'At every explicit conversion, ask what happens to values that do not fit.',
      'For floats, compare with a tolerance; for money, use integer minor units.',
    ],
    rulesOfThumb: [
      'Use sized and unsigned types for file formats, protocols and bit work, not to mean "never negative".',
      'Runtime overflow wraps silently and is defined; add a check where it would be a bug.',
      'Never compare computed floats with `==`, except against exact values like 0 that you set yourself.',
    ],
    misconceptions: [
      {
        myth: 'Integer overflow panics or is undefined behaviour, as in C.',
        reality: 'In Go, non-constant integer overflow is defined two\'s-complement wrap-around with no panic.',
      },
      {
        myth: '`uint` is the right type for values that cannot be negative.',
        reality: 'Subtracting past zero wraps to a huge number; `int` with a validation check is usually safer.',
      },
    ],
    models: ['run-it-in-your-head', 'invariants-first'],
  },
}
