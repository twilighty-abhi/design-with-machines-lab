import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l6c.ts'

const asmTrace = `TEXT main.sum(SB), NOSPLIT|NOFRAME|ABIInternal, $0-24
	MOVQ	AX, main.xs+8(FP)
	XORL	CX, CX
	XORL	DX, DX
	JMP	check
loop:
	ADDQ	(AX)(CX*8), DX
	INCQ	CX
check:
	CMPQ	BX, CX
	JGT	loop
	MOVQ	DX, AX
	RET`

const XS = 'xsarr'
const arr = { id: XS, label: 'xs backing array [3]int', fields: [{ name: '[0]', type: 'int', value: '1' }, { name: '[1]', type: 'int', value: '2' }, { name: '[2]', type: 'int', value: '3' }] }
const regs = (cx: string, dx: string, changed: '' | 'CX' | 'DX' | 'AX' | 'both' = '', ax?: string) => [{
  func: 'main.sum (registers)',
  vars: [
    ax !== undefined
      ? { name: 'AX', type: 'result', value: ax, changed: changed === 'AX' }
      : { name: 'AX', type: 'xs.ptr', value: '0xc000012080', pointsTo: XS },
    { name: 'BX', type: 'xs.len', value: '3' },
    { name: 'CX', type: cx === '3 (cap)' ? 'xs.cap' : 'i', value: cx, changed: changed === 'CX' || changed === 'both' },
    { name: 'DX', type: 'total', value: dx, changed: changed === 'DX' || changed === 'both' },
  ],
}]

const goProgram = `package main

import "fmt"

//go:noinline
func add(a, b int) int {
	return a + b
}

//go:noinline
func sum(xs []int) int {
	total := 0
	for _, x := range xs {
		total += x
	}
	return total
}

func main() {
	fmt.Println(add(2, 3), sum([]int{1, 2, 3}))
}`

export const lesson: Lesson = {
  id: 'l6-assembly-reading',
  moduleId: 'l6-m21-assembly',
  title: 'Reading Go assembly',
  minutes: 16,
  glossary: ['abi-internal', 'go-build', 'inlining'],
  objectives: [
    'Produce assembly listings with go build -gcflags=-S and go tool objdump',
    'Read Go\'s Plan 9-style syntax: operand order, size suffixes, TEXT lines and pseudo-registers',
    'Map registers to arguments and results under the amd64 register ABI (ABIInternal)',
    'Recognize compiler-inserted code: stack-growth checks, bounds checks and spills',
  ],
  skills: ['performance'],
  intro: md(
    "You rarely write assembly in Go, but reading it is a practical skill. It is the ground truth for questions like: was this function inlined? did the bounds check go away? why is this loop slower than that one? The compiler will show you exactly what it generated.",
    "Go's assembly looks unfamiliar even to people who know x86 or ARM, because it uses the syntax of the **Plan 9 assembler** that Go inherited: operands go source-first, sizes are suffixes on instructions, and there are a few **pseudo-registers** that don't exist in hardware. Once you know those conventions, the listings are short and readable.",
  ),
  analogy: md(
    "Reading compiler output is like reading the actual recipe a restaurant kitchen uses after the chef's \"house style\" is applied. The menu (Go source) says \"sum the list\"; the kitchen card (assembly) shows that they pre-zeroed two bowls, reused the bowl the ingredients came in, and never checked whether the shelf was empty because they already knew. You don't need to cook from the card, just read it when the dish surprises you.",
  ),
  visual: {
    spec: {
      kind: 'exec',
      props: {
        title: 'Stepping through main.sum([]int{1, 2, 3}) on amd64',
        code: asmTrace,
        steps: [
          { line: 1, note: 'Entry. Under the register ABI the slice arrives in three registers: **AX** = pointer, **BX** = length, **CX** = capacity.', frames: regs('3 (cap)', '?'), heap: [arr] },
          { line: 2, note: 'Spill: the compiler also stores the pointer to the argument\'s stack slot (`xs+8(FP)`) so tracebacks and debuggers can find it. It is not needed for the computation.', frames: regs('3 (cap)', '?'), heap: [arr] },
          { line: 3, note: '`XORL CX, CX` zeroes CX. The capacity is never used, so its register is recycled as the loop index `i`. (XOR of a register with itself is the idiomatic zero.)', frames: regs('0', '?', 'CX'), heap: [arr] },
          { line: 4, note: 'DX becomes `total = 0`.', frames: regs('0', '0', 'DX'), heap: [arr] },
          { line: 10, note: 'After `JMP check`: compare length with index. In Go\'s syntax `CMPQ BX, CX` then `JGT` means "jump if BX > CX", i.e. `i < len(xs)`.', frames: regs('0', '0'), heap: [arr] },
          { line: 7, note: '`ADDQ (AX)(CX*8), DX`: load the 8-byte element at `AX + CX*8` and add it to DX. Note there is **no bounds check**: the loop condition already proves `i < len`.', frames: regs('0', '1', 'DX'), heap: [arr] },
          { line: 8, note: '`INCQ CX`: i = 1.', frames: regs('1', '1', 'CX'), heap: [arr] },
          { line: 7, note: 'Second iteration (after the compare and jump): total = 1 + 2.', frames: regs('1', '3', 'DX'), heap: [arr] },
          { line: 8, note: 'i = 2.', frames: regs('2', '3', 'CX'), heap: [arr] },
          { line: 7, note: 'Third iteration: total = 3 + 3.', frames: regs('2', '6', 'DX'), heap: [arr] },
          { line: 11, note: 'i becomes 3; `CMPQ BX, CX` compares 3 with 3, so `JGT` falls through.', frames: regs('3', '6', 'CX'), heap: [arr] },
          { line: 12, note: 'The result goes in **AX**, the first result register.', frames: regs('3', '6', 'AX', '6'), heap: [arr] },
          { line: 13, note: '`RET`. The function had no stack frame at all (`$0` and `NOFRAME`).', frames: regs('3', '6', '', '6'), heap: [arr] },
        ],
      },
    },
    caption: md(
      "This is the real instruction sequence the Go 1.27.5 compiler produced for `sum` (see the listing below), with jump offsets replaced by the labels `loop` and `check` for readability. Registers are shown as variables; the address in AX is illustrative.",
    ),
  },
  internals: md(
    "### Getting a listing",
    "- `go build -gcflags=-S .` prints the compiler's assembly for the packages named (use `-gcflags=all=-S` for dependencies too). Add `-trimpath` to shorten paths.\n- `go tool objdump -s 'main\\.sum$' ./binary` disassembles the final linked binary, with machine-code bytes and addresses.\n- `go tool compile -S file.go` works on a single file.",
    "Recorded with Go 1.27.5 on linux/amd64 for the example program, reformatted: offsets and `FUNCDATA`/`PCDATA` lines removed, source lines moved to the right:",
    fence(`main.add STEXT nosplit size=4 args=0x10 locals=0x0
	TEXT	main.add(SB), NOSPLIT|NOFRAME|ABIInternal, $0-16
	ADDQ	BX, AX                     (main.go:7)
	RET                                (main.go:7)
main.sum STEXT nosplit size=27 args=0x18 locals=0x0
	TEXT	main.sum(SB), NOSPLIT|NOFRAME|ABIInternal, $0-24
	MOVQ	AX, main.xs+8(FP)          (main.go:11)
	XORL	CX, CX                     (main.go:13)
	XORL	DX, DX                     (main.go:13)
	JMP	18                         (main.go:13)
	ADDQ	(AX)(CX*8), DX             (main.go:14)
	INCQ	CX                         (main.go:13)
	CMPQ	BX, CX                     (main.go:13)
	JGT	11                         (main.go:13)
	MOVQ	DX, AX                     (main.go:16)
	RET                                (main.go:16)`, 'text'),
    "### Reading the syntax",
    "- **Operand order is source, destination**: `ADDQ BX, AX` means `AX += BX`; `MOVQ DX, AX` copies DX into AX.\n- **Size suffix**: `B` 1 byte, `W` 2, `L` 4, `Q` 8. `XORL CX, CX` zeroes all of CX, because 32-bit operations on amd64 clear the upper half.\n- **Memory operands**: `16(AX)` is the address AX+16; `(AX)(CX*8)` is AX + CX×8.\n- **TEXT line**: `TEXT main.sum(SB), flags, $frame-args`. `$0-24` means a 0-byte local frame and 24 bytes of arguments plus results (a slice header is 24 bytes).\n- **Jumps** in `-S` output target instruction offsets (`JMP 18`); objdump shows absolute addresses.",
    "### Pseudo-registers",
    "- `SB` (static base): global symbols, `main.sum(SB)`, `os.Stdout(SB)`.\n- `FP` (frame pointer): arguments, by name and offset, `xs+8(FP)` in the listing above.\n- `SP` (pseudo stack pointer): locals, as `name-8(SP)`. On amd64, `SP` without a symbol name refers to the hardware register.\n- `PC`: the program counter, rarely written by hand.",
    "### The register ABI (gc implementation detail)",
    "Since **Go 1.17** on amd64 (and 1.18 on arm64 and others), compiled Go code passes arguments and results in registers. That is **ABIInternal**, documented in `src/cmd/compile/abi-internal.md`. On amd64 integer arguments use `AX, BX, CX, DI, SI, R8, R9, R10, R11` in order, and results use the same sequence. Floating-point values use X0–X14. Some registers have fixed jobs: **R14 holds the current goroutine (g)**, **X15 is always zero**, and DX carries the closure context. The older stack-based convention, **ABI0**, is what hand-written assembly uses; the toolchain generates wrappers between the two.",
  ),
  deepDive: md(
    "### Compiler-inserted code you will see everywhere",
    "The listing of `main.main` from the same program starts and ends like this:",
    fence(`TEXT	main.main(SB), ABIInternal, $120-0
CMPQ	SP, 16(R14)                   ; compare SP with g.stackguard0
JLS	196                           ; too close to the limit: grow the stack
PUSHQ	BP
MOVQ	SP, BP
SUBQ	$112, SP
...
CALL	main.add(SB)
...
ADDQ	$112, SP
POPQ	BP
RET
CALL	runtime.morestack_noctxt(SB)  ; offset 196: grow, then restart main`, 'text'),
    "That's the **stack-growth prologue**: every function that isn't marked `NOSPLIT` compares the stack pointer with the goroutine's stack guard (reached through R14) and calls `runtime.morestack` if it needs more room. It is how goroutines can start with tiny stacks. Small leaf functions like `add` and `sum` get `NOSPLIT` automatically and skip it.",
    "A **bounds check** looks like this (from `func third(xs []int) int { return xs[2] }`):",
    fence(`CMPQ	BX, $2                    ; len(xs) vs 2
JLS	21                            ; len <= 2: out of range
MOVQ	16(AX), AX                    ; xs[2]: pointer + 2*8
POPQ	BP
RET
CALL	runtime.panicBounds(SB)       ; offset 21`, 'text'),
    "The compiler orders code so the common case falls straight through and the panic path is at the end. The bounds-check-elimination lesson shows how to make such checks disappear.",
    "### Other architectures",
    "The syntax is shared across architectures but the instructions are not: arm64 output uses `MOVD`, `ADD R1, R0, R0` and registers R0–R30. The same `-S` flag works when cross-compiling, so `GOARCH=arm64 go build -gcflags=-S` lets you inspect arm64 code from an amd64 laptop.",
  ),
  example: {
    runnable: true,
    code: goProgram,
    expectedOutput: '5 6',
  },
  walkthrough: [
    { lines: [5, 8], text: "`//go:noinline` keeps `add` as a real function so it shows up in the listing; without it, the compiler would inline it into `main`. Its whole body compiles to `ADDQ BX, AX; RET`: arguments in AX and BX, result in AX." },
    { lines: [10, 17], text: "`sum` takes a slice, which is three words: pointer, length, capacity in AX, BX, CX. The whole function is the 10 instructions in the visual; the loop itself is just four (`ADDQ`, `INCQ`, `CMPQ`, `JGT`), with no bounds check." },
    { lines: [19, 21], text: "In `main`, the listing shows `MOVL $2, AX; MOVL $3, BX; CALL main.add(SB)`: the constants loaded straight into the argument registers. Then the converted results are passed to `fmt.Fprintln`." },
  ],
  mistakes: [
    {
      title: 'Reading operands in Intel order',
      wrong: `MOVQ DX, AX   ; "move AX into DX"?`,
      right: `MOVQ DX, AX   ; AX = DX  (source first, destination last)`,
      explanation: "Go's assembler puts the destination last, like AT&T syntax but with Plan 9 mnemonics. If you're used to Intel syntax (`mov rax, rdx`), every listing reads backwards until you flip this habit.",
    },
    {
      title: 'Inspecting a function that was inlined',
      wrong: `go build -gcflags=-S . 2>&1 | grep 'main.add STEXT'   # nothing found`,
      right: `//go:noinline        // temporarily, for reading
func add(a, b int) int { ... }

// or read the caller's listing, where the inlined body appears`,
      explanation: "Small functions are inlined into their callers, so they may have no listing of their own, or a listing that's never called. Look at the caller, or mark the function `//go:noinline` while investigating. Remove the directive afterwards, because it changes performance.",
    },
    {
      title: 'Benchmarking conclusions from the wrong build',
      wrong: `go build -gcflags='-N -l' -gcflags=-S .   # optimizations off`,
      right: `go build -gcflags=-S .`,
      explanation: "`-N` disables optimizations and `-l` disables inlining. That's useful for debuggers, but the code is nothing like what ships: every variable lives on the stack and nothing is inlined. Read the optimized output when reasoning about performance.",
    },
  ],
  bestPractices: [
    "Use `-gcflags=-S` for compiler-level questions and `go tool objdump` for what's actually in the binary.",
    "Add `-trimpath` and filter out `FUNCDATA`/`PCDATA` lines to make listings readable.",
    "Find the line numbers in parentheses first: they map each instruction back to your source.",
    "Look for `CALL runtime.panicBounds`, `runtime.morestack` and `runtime.newobject` / `mallocgc` calls; they explain most surprises.",
    "Check the arm64 output too (`GOARCH=arm64`) if you deploy there; codegen differs.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'In Go assembly, what does `SUBQ BX, AX` compute?',
      options: ['BX = BX - AX', 'AX = AX - BX', 'AX = BX - AX', 'Compares AX and BX'],
      answer: 1,
      explanation: "Source first, destination last: subtract BX from AX and store in AX. The `Q` suffix means 64-bit.",
    },
    {
      kind: 'mcq',
      prompt: 'A listing starts with `TEXT main.scale(SB), NOSPLIT|NOFRAME|ABIInternal, $0-24`. Which is true?',
      options: [
        'The function has a 24-byte stack frame',
        'The function uses no local stack frame, and its arguments plus results occupy 24 bytes',
        'The function takes 24 arguments',
        'The function cannot be called from Go',
      ],
      answer: 1,
      explanation: "`$frame-args`: frame size 0, argument-and-result size 24 (for example two ints in and one int out). `NOSPLIT` means no stack-growth check is emitted.",
    },
    {
      kind: 'findbug',
      prompt: 'This is the real listing for `func third(xs []int) int { return xs[2] }`. Click the line that is the **bounds check** comparison.',
      code: `TEXT	main.third(SB), NOSPLIT|ABIInternal, $8-24
PUSHQ	BP
MOVQ	SP, BP
MOVQ	AX, main.xs+16(FP)
CMPQ	BX, $2
JLS	21
MOVQ	16(AX), AX
POPQ	BP
RET
CALL	runtime.panicBounds(SB)`,
      bugLines: [5],
      explanation: "BX holds `len(xs)`. `CMPQ BX, $2` followed by `JLS` (jump if lower or same, unsigned) jumps to the panic when len ≤ 2. `MOVQ 16(AX), AX` is the actual load of `xs[2]`.",
    },
    {
      kind: 'mcq',
      prompt: 'Under ABIInternal on amd64, what does register R14 hold inside Go code?',
      options: ['The first argument', 'The current goroutine (g)', 'Always zero', 'The closure context'],
      answer: 1,
      explanation: "R14 is the g register. That's why the stack check reads `CMPQ SP, 16(R14)`: offset 16 of the g struct is `stackguard0`. X15 is the zero register; DX holds the closure context.",
    },
  ],
  exercises: [
    {
      id: 'l6-assembly-reading-ex1',
      title: 'Decompile a LEA trick',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "This is the real Go 1.27.5 amd64 listing of a function `mystery(x int) int`:",
        fence(`TEXT	main.mystery(SB), NOSPLIT|NOFRAME|ABIInternal, $0-8
LEAQ	(AX)(AX*8), AX
LEAQ	7(AX), AX
RET`, 'text'),
        "`LEAQ` computes an address expression *without* loading memory, so compilers use it for cheap arithmetic. Write `Mystery(x int) int` in Go that computes the same thing.",
      ),
      starter: `package main

import "fmt"

// Mystery does what the listing does.
func Mystery(x int) int {
	// TODO
	return x
}

func main() {
	fmt.Println(Mystery(1), Mystery(10))
}`,
      solution: `package main

import "fmt"

// Mystery does what the listing does.
func Mystery(x int) int {
	return x*9 + 7
}

func main() {
	fmt.Println(Mystery(1), Mystery(10))
}`,
      hints: [
        "The argument x arrives in AX, and the result is returned in AX.",
        "`(AX)(AX*8)` is the address AX + AX×8.",
        "`7(AX)` adds 7. So the result is x + 8x + 7.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import "testing"

func TestMystery(t *testing.T) {
	for _, x := range []int{0, 1, 10, -3, 1 << 40} {
		if got, want := Mystery(x), x*9+7; got != want {
			t.Errorf("Mystery(%d) = %d, want %d", x, got, want)
		}
	}
}`,
      },
      expectedOutputDescription: '`TestMystery` passes.',
    },
    {
      id: 'l6-assembly-reading-ex2',
      title: 'Decompile a loop',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "Here is the real listing of `func f(xs []int, limit int) int` (each instruction's offset is on the left in hex; jump targets are the same offsets in decimal, so `JMP 32` goes to 0x20):",
        fence(`TEXT	main.f(SB), NOSPLIT|NOFRAME|ABIInternal, $0-32
0x00	MOVQ	AX, main.xs+8(FP)
0x05	XORL	CX, CX
0x07	XORL	DX, DX
0x09	JMP	32
0x0b	MOVQ	(AX)(CX*8), SI
0x0f	CMPQ	SI, DI
0x12	SETGT	SIB
0x16	MOVBLZX	SIB, SI
0x1a	ADDQ	SI, DX
0x1d	INCQ	CX
0x20	CMPQ	BX, CX
0x23	JGT	11
0x25	MOVQ	DX, AX
0x28	RET`, 'text'),
        "Remember the argument registers: the slice takes AX, BX, CX, so `limit` is in **DI**. `SETGT SIB` sets the low byte of SI to 1 if the last comparison was \"greater than\", else 0; `MOVBLZX` zero-extends it. Implement it as `F(xs []int, limit int) int`.",
      ),
      starter: `package main

import "fmt"

// F does what the listing does.
func F(xs []int, limit int) int {
	// TODO
	return 0
}

func main() {
	fmt.Println(F([]int{1, 5, 9, 2}, 3))
}`,
      solution: `package main

import "fmt"

// F does what the listing does.
func F(xs []int, limit int) int {
	n := 0
	for _, x := range xs {
		if x > limit {
			n++
		}
	}
	return n
}

func main() {
	fmt.Println(F([]int{1, 5, 9, 2}, 3))
}`,
      hints: [
        "CX is the index and DX is an accumulator that is returned at the end.",
        "Each iteration loads `xs[i]` into SI and compares it with `limit` (DI).",
        "The compiler turned `if x > limit { n++ }` into a branch-free `n += (x > limit ? 1 : 0)`.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import "testing"

func TestF(t *testing.T) {
	cases := []struct {
		xs    []int
		limit int
		want  int
	}{
		{[]int{1, 5, 9, 2}, 3, 2},
		{nil, 0, 0},
		{[]int{3, 3, 3}, 3, 0},
		{[]int{-1, -5, 0}, -2, 2},
		{[]int{10, 20, 30}, 0, 3},
	}
	for _, c := range cases {
		if got := F(c.xs, c.limit); got != c.want {
			t.Errorf("F(%v, %d) = %d, want %d", c.xs, c.limit, got, c.want)
		}
	}
}`,
      },
      expectedOutputDescription: '`TestF` passes.',
    },
  ],
  summary: [
    'go build -gcflags=-S shows compiler output; go tool objdump disassembles the linked binary.',
    'Plan 9 syntax: source then destination, size suffixes B/W/L/Q, memory operands like 16(AX) and (AX)(CX*8).',
    'Pseudo-registers: SB for globals, FP for arguments, SP for locals; TEXT $frame-args gives frame and argument sizes.',
    'ABIInternal (Go 1.17+ on amd64) passes ints in AX, BX, CX, DI, SI, R8...; R14 is g, X15 is zero.',
    'Recognize the stack-growth prologue (morestack), bounds checks (panicBounds) and argument spills.',
  ],
  furtherReading: [
    { title: 'A Quick Guide to Go\'s Assembler', url: 'https://go.dev/doc/asm', kind: 'official' },
    { title: 'Go internal ABI specification', url: 'https://go.googlesource.com/go/+/refs/heads/master/src/cmd/compile/abi-internal.md', kind: 'official' },
    { title: 'cmd/objdump', url: 'https://pkg.go.dev/cmd/objdump', kind: 'official' },
    { title: 'Compiler Explorer (Go support)', url: 'https://godbolt.org/', kind: 'tutorial' },
  ],
  thinking: {
    model:
      "Assembly is the compiler's answer sheet. Every performance question about Go code (did it inline? did it allocate? is the bounds check gone?) has a definite answer in the listing, and reading it means finding the few lines that answer your question, not understanding every instruction.",
    questions: [
      'What exactly am I trying to confirm: inlining, a bounds check, an allocation, the shape of a loop?',
      'Am I looking at the build that actually runs, with the same flags, GOARCH, Go version and PGO profile?',
      'Does this function have its own TEXT block, or was it inlined into the caller I care about?',
      'Which lines are the hot loop, and which are prologue, spills and panic paths that rarely run?',
      'Is there a CALL into the runtime (newobject, a bounds panic, morestack) where I did not expect one?',
    ],
    approach: [
      'Write the question down as a yes/no claim before opening the listing.',
      "Build with production flags and narrow the output to one function (`go build -gcflags=-S 2>&1 | grep -A40 'Func'` or `go tool objdump -s 'pkg.Func'`).",
      'Skip the stack-growth prologue at the top and the cold block of panic calls at the bottom.',
      'Find the loop by its backward jump, then map registers to variables, reading operands source-first.',
      'Answer the claim, change one thing in the source, and diff the new listing against the old one.',
    ],
    rulesOfThumb: [
      'Look for runtime.newobject or runtime.mallocgc first: a call to either in a hot function means a heap allocation.',
      'A shorter inner loop is usually faster, but memory access patterns can matter more than instruction count.',
      'Never trust a listing from another Go version or GOARCH; code generation changes between releases.',
      'If the function you expect is missing at a call site, read the caller: it was inlined.',
    ],
    misconceptions: [
      {
        myth: 'You need to know x86 or ARM well to get value from Go assembly.',
        reality:
          'Most questions are settled by spotting calls, branches and the length of the loop body; full instruction-set knowledge is rarely needed.',
      },
      {
        myth: 'Go assembly reads like Intel syntax, destination first.',
        reality: 'Plan 9 syntax puts the source first, so `MOVQ AX, BX` copies AX into BX.',
      },
    ],
    models: ['measure-before-optimizing', 'predict-then-check', 'change-one-thing'],
  },
}
