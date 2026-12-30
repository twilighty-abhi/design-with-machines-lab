import type { Lesson } from '../../../types/content.ts'

export const lesson: Lesson = {
  id: 'l1-ops-bitwise',
  moduleId: 'l1-m6-operators',
  title: 'Bitwise operators',
  minutes: 12,
  glossary: ['bit-clear', 'operator-precedence', 'iota', 'untyped-constant'],
  objectives: [
    'Use &, |, ^, &^ and the unary ^ (bitwise NOT) on integers',
    'Shift with << and >>, knowing arithmetic vs logical right shift and signed shift counts (Go 1.13+)',
    'Build and test bit flags with iota and a defined type',
    'Avoid the classic precedence and operator-confusion bugs',
  ],
  skills: ['fundamentals'],
  intro: `Bitwise operators work on the individual bits of integers. Go has the usual set plus one of its own:

- \`&\` AND, \`|\` OR, \`^\` XOR — and **\`^x\` as a unary operator is bitwise NOT** (Go has no \`~\` operator for this).
- **\`&^\` AND NOT ("bit clear")**: \`x &^ y\` clears in \`x\` every bit that is set in \`y\`. It's \`x & (^y)\` in one operator.
- \`<<\` and \`>>\` shift left and right. Right shift is **arithmetic** for signed types (copies the sign bit) and **logical** for unsigned types (fills with zeros).

**Why you care as a backend engineer:** bit flags (permissions, feature toggles, protocol headers), masks for parsing binary formats, hashing, and fast power-of-two arithmetic. Go's standard library is full of them — \`os.O_RDONLY|os.O_CREATE\`, \`fs.ModePerm\`, \`log.Ldate|log.Ltime\`.

**What Go fixed:** bitwise operators sit at the *same* precedence as their arithmetic cousins (\`&\` with \`*\`, \`|\` and \`^\` with \`+\`), so \`x&mask == 0\` means \`(x&mask) == 0\` — the opposite of C, where it's a famous bug. And mixing bools with bits is a compile error.`,
  analogy: `Think of an integer as a **row of light switches**. A *mask* is a stencil you lay over the row:
- \`|\` flips the stencil's switches **on**,
- \`&^\` flips them **off**,
- \`^\` **toggles** them,
- \`&\` asks "which of the stenciled switches are on?"

Shifting slides the whole row left or right, with switches falling off one end.`,
  visual: {
    spec: { kind: 'bits', props: { type: 'uint8', initial: 178, allowTypeSwitch: true } },
    caption: '178 is `10110010`. Toggle bits to see the value change, then switch to `int8`: the same bit pattern reads as −78, because the top bit now carries weight −128. That\'s why `>>` on a negative signed value fills with 1s (arithmetic shift) while on unsigned it fills with 0s.',
  },
  internals: `### What the spec guarantees
- Bitwise operators apply to **integers only** (not floats, not bools). Both operands must have the same type, like arithmetic.
- **Precedence:** \`<< >> & &^\` are at level 5 with \`* / %\`; \`| ^\` at level 4 with \`+ -\`. So \`a + b<<1\` is \`a + (b<<1)\`, and \`x&1 == 0\` is \`(x&1) == 0\`.
- **Unary \`^x\`** is bitwise complement: for unsigned, all bits flipped; for signed, \`-x - 1\` (so \`^0 == -1\`).
- **Shifts:** the right operand (shift count) must be an integer; since **Go 1.13** it may be a signed type, but a negative count at runtime panics (\`runtime error: negative shift amount\`). Shifting by ≥ the width is fine: results are 0 (or −1 for negative signed values on \`>>\`). Shifts of non-constant values behave "as if the left operand is shifted n times by 1" — so bits shifted out of the type are lost (wraparound).
- **Untyped constant shifts:** in \`1 << n\` with a non-constant \`n\`, the constant \`1\` takes the type the context requires (e.g. \`int\`).

### gc implementation detail
Bitwise operators map directly to CPU instructions (AND, OR, XOR, shifts; on arm64 \`&^\` is a single BIC instruction). When the compiler can't prove the shift count is in range it adds a little code to produce Go's defined result for large counts (CPUs mask the count instead). \`math/bits\` functions such as \`bits.OnesCount\` and \`bits.TrailingZeros\` are compiler intrinsics that become single instructions (POPCNT, TZCNT) where the CPU supports them.`,
  example: {
    code: `package main

import "fmt"

type Perm uint8

const (
	Read Perm = 1 << iota
	Write
	Exec
)

func main() {
	p := Read | Write
	fmt.Printf("%03b\\n", p)
	fmt.Println(p&Write != 0, p&Exec != 0)

	p |= Exec
	p &^= Write
	fmt.Printf("%03b\\n", p)

	p ^= Read
	fmt.Printf("%03b\\n", p)

	fmt.Println(6&3, 6|3, 6^3, 6&^3, ^0)

	x := uint8(0b1011_0000)
	fmt.Println(x>>4, x<<1)

	n := 3
	y := -16
	fmt.Println(1<<n, y>>2, 2^10)
}
`,
    runnable: true,
    expectedOutput: `011
true false
101
100
2 7 5 4 -1
11 96
8 -4 8`,
  },
  walkthrough: [
    { lines: [5, 11], text: 'A defined type plus `1 << iota` gives each flag its own bit: Read = 001, Write = 010, Exec = 100. Repeating the expression implicitly is how constant blocks work.' },
    { lines: [14, 15], text: '`|` combines flags. `%03b` prints binary padded to 3 digits: 011.' },
    { lines: [16, 16], text: 'Test a flag with `p&Flag != 0`. No parentheses needed: `&` binds tighter than `!=` in Go.' },
    { lines: [18, 20], text: '`|=` sets Exec (111); `&^=` clears Write (101).' },
    { lines: [22, 23], text: '`^=` toggles Read off (100). Toggling again would turn it back on.' },
    { lines: [25, 25], text: '6 = 110, 3 = 011. AND 010 = 2, OR 111 = 7, XOR 101 = 5, AND NOT 100 = 4. Unary `^0` flips every bit of the int 0, giving −1.' },
    { lines: [27, 28], text: '`x` is a `uint8` variable. `>> 4` moves the high nibble down (1011 = 11). `<< 1` shifts the top 1 out of the 8-bit type: 0110_0000 = 96.' },
    { lines: [30, 32], text: 'A signed variable as shift count is allowed since Go 1.13: `1<<n` = 8. `>>` on a negative signed value is arithmetic: −16 >> 2 = −4. And `2^10` is XOR (8), **not** a power.' },
  ],
  mistakes: [
    {
      title: 'Using ^ as exponentiation',
      wrong: `kb := 2^10 // 8, not 1024`,
      right: `kb := 1 << 10 // 1024 (or math.Pow for floats)`,
      explanation: '`^` is XOR: 0b0010 ^ 0b1010 = 0b1000 = 8. Use shifts for powers of two and `math.Pow` for general float exponents.',
    },
    {
      title: 'Writing ~x for bitwise NOT',
      wrong: `mask := ~x`,
      right: `mask := ^x`,
      explanation: 'Compile error: `cannot use ~ outside of interface or type constraint (use ^ for bitwise complement)`. In Go `~` only appears in generic constraints like `~int`.',
    },
    {
      title: 'Using a masked value as a condition',
      wrong: `if p&Write {
	// ...
}`,
      right: `if p&Write != 0 {
	// ...
}`,
      explanation: 'Compile error: `non-boolean condition in if statement`. A masked integer is still an integer. Compare it with 0 (or with the flag for multi-bit masks: `p&mask == mask`).',
    },
    {
      title: 'Clearing a flag with & instead of &^',
      wrong: `p &= Write // keeps ONLY Write, clears everything else`,
      right: `p &^= Write // clears Write, keeps everything else`,
      explanation: '`p & Write` keeps the bits that are in both. To remove a flag, AND with its complement — which is exactly what `&^` does.',
    },
  ],
  bestPractices: [
    'Model flags as a defined unsigned type with `1 << iota` constants, and give the type a `String()` method if you print it.',
    'Test flags with `p&f != 0`; set with `|=`; clear with `&^=`; toggle with `^=`.',
    'Prefer unsigned types for bit manipulation so `>>` is a logical shift and no sign bit surprises you.',
    'Use `math/bits` (`OnesCount`, `LeadingZeros`, `RotateLeft`, …) instead of hand-rolled loops.',
    'Use binary literals with separators (`0b1011_0000`) for masks; they read like the bits they represent.',
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'What does this print?',
      code: `package main

import "fmt"

func main() {
	a, b := 12, 10
	fmt.Println(a&b, a|b, a^b, a&^b)
	fmt.Println(2^3, 1<<3)
}
`,
      answer: `8 14 6 4
1 8`,
      explanation: '12 = 1100, 10 = 1010. AND 1000 = 8, OR 1110 = 14, XOR 0110 = 6, AND NOT (bits of 12 not in 10) 0100 = 4. `2^3` is XOR (10 ^ 11 = 01 = 1), while `1<<3` is 8.',
    },
    {
      kind: 'mcq',
      prompt: 'How does Go parse `x&1 == 0`?',
      options: ['`x & (1 == 0)`, a compile error', '`(x & 1) == 0`', 'It depends on the type of `x`', '`x && (1 == 0)`'],
      answer: 1,
      explanation: '`&` is at precedence level 5, `==` at level 3, so the mask is applied first. (In C it\'s the other way round.)',
    },
    {
      kind: 'findbug',
      prompt: '`revoke` should remove `Write` but keep every other permission. Click the buggy line.',
      code: `package main

import "fmt"

type Perm uint8

const (
	Read Perm = 1 << iota
	Write
	Exec
)

func revoke(p Perm) Perm {
	p &= Write
	return p
}

func main() {
	fmt.Printf("%03b\\n", revoke(Read|Write|Exec))
}
`,
      bugLines: [14],
      explanation: '`p &= Write` keeps only the Write bit (prints 010). Clearing a bit is `p &^= Write` (prints 101).',
    },
    {
      kind: 'predict',
      prompt: 'Signed vs unsigned right shift. What does this print?',
      code: `package main

import "fmt"

func main() {
	var s int8 = -8
	var u uint8 = 248
	fmt.Println(s>>1, u>>1)
	fmt.Printf("%08b %08b\\n", uint8(s), u)
}
`,
      answer: `-4 124
11111000 11111000`,
      explanation: '−8 and 248 have the same bits (11111000). `>>` on a signed value copies the sign bit (11111100 = −4); on unsigned it shifts in a zero (01111100 = 124).',
    },
  ],
  exercises: [
    {
      id: 'l1-ops-bitwise-ex1',
      title: 'Permission flags',
      kind: 'complete',
      difficulty: 'easy',
      prompt: `Implement three functions for the \`Perm\` bit flags:

- \`Grant(p, f Perm) Perm\` — returns \`p\` with all bits of \`f\` set.
- \`Revoke(p, f Perm) Perm\` — returns \`p\` with all bits of \`f\` cleared.
- \`HasAll(p, f Perm) bool\` — reports whether **every** bit of \`f\` is set in \`p\`.`,
      starter: `package main

import "fmt"

type Perm uint8

const (
	Read Perm = 1 << iota
	Write
	Exec
)

func Grant(p, f Perm) Perm {
	// TODO
	return p
}

func Revoke(p, f Perm) Perm {
	// TODO
	return p
}

func HasAll(p, f Perm) bool {
	// TODO
	return false
}

func main() {
	p := Grant(0, Read|Write)
	fmt.Println(HasAll(p, Read|Write), HasAll(Revoke(p, Write), Read|Write))
}
`,
      solution: `package main

import "fmt"

type Perm uint8

const (
	Read Perm = 1 << iota
	Write
	Exec
)

func Grant(p, f Perm) Perm {
	return p | f
}

func Revoke(p, f Perm) Perm {
	return p &^ f
}

func HasAll(p, f Perm) bool {
	return p&f == f
}

func main() {
	p := Grant(0, Read|Write)
	fmt.Println(HasAll(p, Read|Write), HasAll(Revoke(p, Write), Read|Write))
}
`,
      hints: [
        'Setting bits is OR; clearing bits is AND NOT.',
        '`p&f != 0` only tells you that *some* bit of `f` is set.',
        'For "all bits", mask and compare with the mask itself: `p&f == f`.',
      ],
      check: {
        type: 'test',
        testCode: `package main

import "testing"

func TestPerm(t *testing.T) {
	if got := Grant(Read, Write|Exec); got != Read|Write|Exec {
		t.Errorf("Grant(Read, Write|Exec) = %03b; want 111", got)
	}
	if got := Revoke(Read|Write|Exec, Write); got != Read|Exec {
		t.Errorf("Revoke(111, Write) = %03b; want 101", got)
	}
	if got := Revoke(Read, Write); got != Read {
		t.Errorf("Revoke(Read, Write) = %03b; want 001", got)
	}
	if !HasAll(Read|Write, Read|Write) {
		t.Error("HasAll(Read|Write, Read|Write) = false; want true")
	}
	if HasAll(Read, Read|Write) {
		t.Error("HasAll(Read, Read|Write) = true; want false")
	}
	if !HasAll(Exec, 0) {
		t.Error("HasAll(Exec, 0) = false; want true")
	}
}
`,
      },
    },
    {
      id: 'l1-ops-bitwise-ex2',
      title: 'Count the set bits',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: 'Implement `PopCount(x uint8) int` — the number of 1 bits in `x` — using only bitwise operators and a loop (don\'t call `math/bits`). The test compares your function with `bits.OnesCount8` for all 256 values.',
      starter: `package main

import "fmt"

// PopCount returns the number of set bits in x.
func PopCount(x uint8) int {
	// TODO
	return 0
}

func main() {
	fmt.Println(PopCount(0b1011_0010))
}
`,
      solution: `package main

import "fmt"

// PopCount returns the number of set bits in x.
func PopCount(x uint8) int {
	n := 0
	for x != 0 {
		x &= x - 1 // clear the lowest set bit
		n++
	}
	return n
}

func main() {
	fmt.Println(PopCount(0b1011_0010))
}
`,
      hints: [
        'Simple approach: loop 8 times, add `x & 1` to a counter, then shift `x >>= 1`.',
        'Because `x` is unsigned, `>>` fills with zeros, so the loop can also stop when `x == 0`.',
        'Clever approach (Kernighan): `x &= x - 1` clears the lowest set bit; count how many times you can do it.',
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"math/bits"
	"testing"
)

func TestPopCount(t *testing.T) {
	for i := 0; i < 256; i++ {
		x := uint8(i)
		if got, want := PopCount(x), bits.OnesCount8(x); got != want {
			t.Fatalf("PopCount(%08b) = %d; want %d", x, got, want)
		}
	}
}
`,
      },
    },
  ],
  summary: [
    '`&` AND, `|` OR, `^` XOR, `&^` AND NOT (bit clear); unary `^x` is NOT — there is no `~` operator.',
    'Bitwise operators share precedence with arithmetic: `x&mask == 0` means `(x&mask) == 0`.',
    '`>>` is arithmetic on signed types and logical on unsigned; bits shifted out are lost.',
    'Shift counts may be signed since Go 1.13; a negative count panics at runtime.',
    'Bit flags: defined unsigned type + `1 << iota`; set `|=`, clear `&^=`, toggle `^=`, test `p&f != 0`.',
  ],
  furtherReading: [
    { title: 'Go spec: Arithmetic operators (bitwise and shifts)', url: 'https://go.dev/ref/spec#Arithmetic_operators', kind: 'spec' },
    { title: 'Go spec: Operator precedence', url: 'https://go.dev/ref/spec#Operator_precedence', kind: 'spec' },
    { title: 'Package math/bits', url: 'https://pkg.go.dev/math/bits', kind: 'package' },
    { title: 'Go 1.13 release notes: signed shift counts', url: 'https://go.dev/doc/go1.13', kind: 'official' },
  ],
  thinking: {
    model: 'An unsigned integer is a row of switches. `|` turns switches on, `&^` turns them off, `^` flips them, and `&` with a mask asks "are these on?". Every bit trick is one of those four moves on a picture of the bits.',
    questions: [
      'Which bits does this mask cover? Write it in binary.',
      'Am I setting, clearing, flipping or testing?',
      'Is the type signed (arithmetic right shift) or unsigned (logical)?',
      'Does precedence group this the way I think (`x&mask == 0` means `(x&mask) == 0`)?',
    ],
    approach: [
      'Draw the value and the mask as 8 or 16 bits.',
      'Apply the operator column by column.',
      'For flags, define an unsigned type with `1 << iota` constants and a `String` method.',
      'Turn masked values into booleans explicitly: `p&flag != 0`.',
    ],
    rulesOfThumb: [
      'Use unsigned types for bit fields so shifts and NOT behave predictably.',
      'Clear with `&^=`, not `&=` with the flag.',
      '`^` is XOR or NOT in Go, never exponentiation; use repeated multiplication or `math.Pow` for powers.',
      'Use `math/bits` (OnesCount, LeadingZeros) instead of hand-rolled loops.',
    ],
    misconceptions: [
      {
        myth: 'Go uses `~x` for bitwise NOT.',
        reality: 'Unary `^x` is bitwise NOT; `~` appears only in generic type constraints.',
      },
    ],
    models: ['run-it-in-your-head', 'predict-then-check'],
  },
}
