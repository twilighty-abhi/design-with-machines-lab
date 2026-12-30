import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l6c.ts'

const asmFile = `//go:build !purego

#include "textflag.h"

// func sum(xs []int64) int64
TEXT ·sum(SB), NOSPLIT, $0-32
	MOVQ xs_base+0(FP), SI  // SI = &xs[0]
	MOVQ xs_len+8(FP), CX   // CX = len(xs)
	XORQ AX, AX             // AX = 0 (running total)
	TESTQ CX, CX
	JZ done
loop:
	ADDQ (SI), AX           // AX += *SI
	ADDQ $8, SI             // SI++ (next int64)
	DECQ CX
	JNZ loop
done:
	MOVQ AX, ret+24(FP)     // return AX
	RET`

export const lesson: Lesson = {
  id: 'l6-assembly-writing',
  moduleId: 'l6-m21-assembly',
  title: 'Writing a small assembly function',
  minutes: 16,
  glossary: ['abi-internal', 'build-constraint', 'go-vet'],
  objectives: [
    'Lay out a package with a Go declaration, an architecture-specific .s file and a pure-Go fallback',
    'Write an ABI0 TEXT block that reads arguments and writes results through FP',
    'Compute ABI0 argument offsets and let go vet (asmdecl) check them',
    'Use //go:noescape, NOSPLIT and the purego tag correctly',
    'Decide, with benchmarks, whether assembly is worth maintaining',
  ],
  skills: ['performance'],
  intro: md(
    "Go lets you implement a function in assembly: declare it in Go **without a body**, and provide the body in a `.s` file next to it. The go command assembles `.s` files with Go's own assembler (`go tool asm`), so no C toolchain is needed, and the result is linked like any other function.",
    "The standard library uses this for things the compiler can't do well: `crypto` primitives using AES-NI and SHA instructions, `math/big` multi-word arithmetic, `internal/bytealg` searching with SIMD, and the runtime's context switches. In application code it is almost never the right tool. The compiler keeps improving, assembly blocks inlining, it must be written per architecture, and every line is a place for a memory-safety bug.",
    "This lesson builds a complete, correct example anyway, because knowing the structure lets you read and review the assembly you'll find in dependencies.",
  ),
  analogy: md(
    "Hand-written assembly is like custom-machining one part of a car engine. It can beat the factory part, but only for that one engine model, the warranty (the compiler's safety checks and future optimizations) no longer covers it, and you need to keep a factory part on the shelf (the pure-Go fallback) for every other model you sell.",
  ),
  visual: {
    spec: { kind: 'toolchain', props: { command: 'build' } },
    caption: md(
      "In the **compile** stage the go command runs two tools for a package with assembly: `compile` for the `.go` files and `asm` for the `.s` files. It also generates a symbol ABI file so the compiler knows which functions are implemented in assembly. The **link** stage then joins them, adding wrappers between the register ABI that Go code uses and the stack-based ABI0 that hand-written assembly uses.",
    ),
  },
  internals: md(
    "### The package layout",
    "A complete, working package, built and tested with Go 1.27.5 on linux/amd64:",
    fence(`sum/
├── sum.go           // exported API: func Sum(xs []int64) int64 { return sum(xs) }
├── sum_amd64.go     // //go:build !purego  — declaration only: func sum(xs []int64) int64
├── sum_amd64.s      // //go:build !purego  — the body, in amd64 assembly
├── sum_generic.go   // //go:build !amd64 || purego  — pure-Go body
└── sum_test.go      // tests and a benchmark that run against whichever body is built`, 'text'),
    "The declaration file:",
    fence(`//go:build !purego

package sum

// sum is implemented in sum_amd64.s.
//
//go:noescape
func sum(xs []int64) int64`),
    "And the assembly (`sum_amd64.s`):",
    fence(asmFile, 'asm'),
    "### Reading the TEXT block",
    "- `·sum(SB)`: the middle dot (U+00B7) stands for \"this package\", so the symbol becomes `example.com/fastsum/sum.sum`.\n- `NOSPLIT`, from `textflag.h`: don't insert a stack-growth check. It is only safe for small leaf functions that call nothing and use little stack.\n- `$0-32`: a 0-byte local frame and 32 bytes of arguments and results (24 for the slice header, 8 for the `int64` result).\n- Arguments are named `name+offset(FP)`. For a slice the assembler-checker expects the parts as `xs_base`, `xs_len`, `xs_cap`. The result of an unnamed return value is `ret`.",
    "### ABI0: the stack-based convention for assembly",
    "Hand-written assembly uses **ABI0**: all arguments and results live in memory at fixed offsets from the `FP` pseudo-register. Each value sits at the next offset aligned to its size, and **results start at the next pointer-aligned offset** after the arguments. Go code calls through ABIInternal (registers), so the linker generates small wrappers that move values between registers and the stack. That indirection is one reason tiny assembly functions can be *slower* than the Go code they replace, and why the compiler can never inline them.",
    "### go vet checks your offsets",
    "The `asmdecl` analyzer in `go vet` compares every `TEXT` block with its Go declaration. Recorded with Go 1.27.5 after deliberately breaking the file three ways: the frame size changed to `$0-24`, the result stored at `ret+16(FP)`, and an extra 4-byte `MOVL` to `ret+24(FP)` on the next line:",
    fence(`sum/sum_amd64.s:6:1: [amd64] sum: wrong argument size 24; expected $...-32
sum/sum_amd64.s:18:1: [amd64] sum: invalid offset ret+16(FP); expected ret+24(FP)
sum/sum_amd64.s:19:1: [amd64] sum: invalid MOVL of ret+24(FP); int64 is 8-byte value`, 'text'),
    "Run `go vet` for every GOARCH you have assembly for. Wrong offsets otherwise compile fine and corrupt memory.",
    "### //go:noescape",
    "The compiler can't see inside assembly, so by default it assumes any pointer argument escapes and moves the data to the heap. `//go:noescape` on the declaration promises the function does not retain or leak its pointer arguments, so callers can keep slices on the stack. A false promise is a memory-safety bug.",
  ),
  deepDive: md(
    "### Recorded: tests, the purego tag and file selection",
    fence(`$ go vet ./... && go test -v ./sum/
=== RUN   TestSum
--- PASS: TestSum (0.00s)
PASS
$ go test -tags purego ./sum/
ok  	example.com/fastsum/sum	0.003s
$ go list -f '{{.GoFiles}} {{.SFiles}}' ./sum
[sum.go sum_amd64.go] [sum_amd64.s]
$ go list -tags purego -f '{{.GoFiles}} {{.SFiles}}' ./sum
[sum.go sum_generic.go] []`, 'text'),
    "`purego` is the conventional tag (documented in `go help buildconstraint`) that forces the Go fallback. It lets you test the fallback on amd64 and lets users build where assembly is unwelcome.",
    "### Recorded: is it faster?",
    "`go test -bench . -count 3` on a 1,024-element slice, on a shared and heavily loaded 16-thread machine:",
    fence(`asm:     357.5 ns/op   547.4 ns/op   404.4 ns/op
pure Go: 700.6 ns/op   620.9 ns/op   605.7 ns/op`, 'text'),
    "The assembly looks faster here, but don't trust it yet: the runs vary by 50% from one to the next, and both versions execute essentially the same loop of one load-and-add per element, which is what the compiler already emits for the range loop. A gap like this is unproven until `benchstat` on quiet hardware confirms it. Real wins come from instructions the compiler won't use for you (SIMD, carry chains, crypto extensions), and they must be demonstrated with `benchstat` over many runs on quiet hardware. Go 1.27 also ships experimental `simd` and `simd/archsimd` packages (enabled with `GOEXPERIMENT=simd`) that expose vector instructions from Go code, which may make some hand-written vector assembly unnecessary over time.",
    "### What goes wrong without a fallback",
    "If the fallback's constraint misses a platform, that platform fails to build. Recorded with `sum_generic.go` limited to `//go:build purego` and `GOARCH=arm64 go build ./sum/`:",
    fence(`# example.com/fastsum/sum
sum/sum.go:6:9: undefined: sum`, 'text'),
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"math/rand/v2"
)

// sumGeneric is the reference: the pure-Go fallback that every
// platform gets (//go:build !amd64 || purego in a real package).
func sumGeneric(xs []int64) int64 {
	var total int64
	for _, x := range xs {
		total += x
	}
	return total
}

// sumFast stands in for the assembly version. In a real package it is a
// body-less declaration implemented in sum_amd64.s; here it is a
// 4-way unrolled loop with the same structure: main body plus tail.
func sumFast(xs []int64) int64 {
	var a, b, c, d int64
	i := 0
	for ; i+4 <= len(xs); i += 4 {
		a += xs[i]
		b += xs[i+1]
		c += xs[i+2]
		d += xs[i+3]
	}
	for ; i < len(xs); i++ {
		a += xs[i]
	}
	return a + b + c + d
}

func main() {
	r := rand.New(rand.NewPCG(1, 2))
	mismatches := 0
	for n := 0; n <= 64; n++ { // every length, so every tail size is hit
		xs := make([]int64, n)
		for i := range xs {
			xs[i] = r.Int64N(1000) - 500
		}
		if sumFast(xs) != sumGeneric(xs) {
			mismatches++
		}
	}
	fmt.Println("lengths tested: 65, mismatches:", mismatches)
	fmt.Println(sumFast([]int64{1, 2, 3, 4, 5}), sumGeneric(nil))
}`,
    expectedOutput: `lengths tested: 65, mismatches: 0
15 0`,
  },
  walkthrough: [
    { lines: [8, 16], text: "The fallback is the specification. Keep it simple and obviously correct; the fast version is tested against it." },
    { lines: [18, 34], text: "The sandbox can't take a `.s` file, so a 4-way unrolled Go loop stands in for the assembly. It has the same shape as most vectorized assembly: a main loop over blocks and a scalar tail. Tails are where the bugs live." },
    { lines: [36, 47], text: "A **differential test**: run both implementations on every length from 0 to 64 with seeded random data, so every tail length (0–3) and the empty slice are covered. In a real package this is a `_test.go` that runs with and without `-tags purego`." },
    { lines: [48, 49], text: "No mismatches, and spot checks agree: 1+2+3+4+5 is 15, and the empty sum is 0." },
  ],
  mistakes: [
    {
      title: 'Wrong argument offsets',
      wrong: `TEXT ·sum(SB), NOSPLIT, $0-24
	...
	MOVQ AX, ret+16(FP)   // overwrites xs's capacity slot`,
      right: `TEXT ·sum(SB), NOSPLIT, $0-32
	...
	MOVQ AX, ret+24(FP)`,
      explanation: "A slice header is 24 bytes, so the result starts at offset 24 and the frame is 32. The wrong version assembles and links; it just writes the result into the wrong slot. `go vet` (asmdecl) catches it with `invalid offset ret+16(FP); expected ret+24(FP)`. Run vet in CI for every GOARCH with assembly.",
    },
    {
      title: 'No fallback for other architectures',
      wrong: `sum_amd64.go     // func sum(xs []int64) int64   (declaration)
sum_amd64.s
sum_generic.go   //go:build purego`,
      right: `sum_generic.go   //go:build !amd64 || purego`,
      explanation: "On arm64 neither the declaration nor a body is built: `undefined: sum`. The fallback's constraint must be the exact complement of the assembly's (`!purego` on amd64).",
    },
    {
      title: 'Marking a function NOSPLIT when it needs stack',
      wrong: `TEXT ·big(SB), NOSPLIT, $4096-8   // large frame, no stack check`,
      right: `TEXT ·big(SB), $4096-8            // let the assembler insert the check`,
      explanation: "`NOSPLIT` skips the stack-growth prologue. With a big frame (or calls to other functions) the function can run off the end of the goroutine's small stack. The linker rejects some cases (\"nosplit stack overflow\"), not all. Use it only for small leaf functions.",
    },
    {
      title: '//go:noescape on a function that keeps the pointer',
      wrong: `//go:noescape
func register(buf *[64]byte) // assembly stores buf in a global`,
      right: `func register(buf *[64]byte) // no directive: let it escape`,
      explanation: "With `noescape`, callers may allocate `buf` on their stack. When the frame returns or the stack moves, the stored pointer refers to garbage. Use the directive only when the assembly reads or writes through the pointer during the call and keeps nothing.",
    },
  ],
  bestPractices: [
    "Write the pure-Go version first, keep it, and test the assembly against it (differential tests over all tail lengths).",
    "Use the complement constraint pair: `!purego` on the assembly files and `!GOARCH || purego` on the fallback.",
    "Run `go vet` (asmdecl) for every architecture that has assembly.",
    "Prove the win with benchmarks and `benchstat` on quiet hardware before merging, and re-check with each Go release.",
    "Prefer the standard library (which already has tuned assembly) or compiler-friendly Go over new assembly.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'For `func f(a int32, b int64, c byte) int32`, `go vet` on amd64 expects `TEXT ·f(SB), NOSPLIT, $0-N`. What is N?',
      options: ['17', '21', '24', '28'],
      answer: 3,
      explanation: "a at 0 (4 bytes), b aligned to 8, c at 16: arguments end at 17. Results start at the next pointer-aligned offset, 24, and the int32 result ends at 28. The real asmdecl message was `expected $...-28`, with `ret+24(FP)`.",
    },
    {
      kind: 'mcq',
      prompt: 'Why can a tiny assembly function be **slower** than the equivalent Go?',
      options: [
        'Go\'s assembler produces slower machine code than the compiler',
        'The compiler can\'t inline it, and calls from register-ABI Go code go through an ABI0 wrapper that moves arguments to the stack',
        'Assembly functions always run with the race detector on',
        'The GC scans assembly functions twice',
      ],
      answer: 1,
      explanation: "A Go call of a 3-instruction function is often inlined to nothing. An assembly function always costs a real call, plus the ABIInternal↔ABI0 wrapper.",
    },
    {
      kind: 'findbug',
      prompt: 'This package builds on amd64 but fails on arm64 with `undefined: dot`. Click the line responsible.',
      code: `// dot_amd64.go
//go:build !purego
func dot(a, b []float64) float64

// dot_amd64.s
//go:build !purego
TEXT ·dot(SB), NOSPLIT, $0-56

// dot_generic.go
//go:build purego
func dot(a, b []float64) float64 { ... }`,
      bugLines: [10],
      explanation: "The fallback only builds with `-tags purego`. It must also build on every non-amd64 platform: `//go:build !amd64 || purego`.",
    },
    {
      kind: 'mcq',
      prompt: 'What does the `·` in `TEXT ·sum(SB)` mean?',
      options: [
        'The function is exported',
        'The current package\'s import path; the symbol is `<pkgpath>.sum`',
        'The function uses ABIInternal',
        'A comment marker',
      ],
      answer: 1,
      explanation: "In Go assembly the middle dot separates package and name, and an empty package means the one being compiled. The `/` in import paths is written as `∕` (U+2215) when you need to name another package's symbol.",
    },
  ],
  exercises: [
    {
      id: 'l6-assembly-writing-ex1',
      title: 'Compute the ABI0 frame',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "Implement `Frame(args, results []int) (argOff, resOff []int, size int)` that computes the ABI0 layout `go vet` expects on amd64, for scalar types whose size is 1, 2, 4 or 8 bytes (alignment equals size):",
        "- each argument goes at the next offset aligned to its size;\n- results start at the next offset that is a multiple of 8 after the arguments, then follow the same rule;\n- `size` is the end offset of the last result (or of the arguments, if there are no results), with no final rounding.",
        "These are real vet expectations recorded with Go 1.27.5: `f(int32, int64, byte) int32` → args at 0, 8, 16, result at 24, size 28. `h(int16, int16, int32) uint8` → args at 0, 2, 4, result at 8, size 9.",
      ),
      starter: `package main

import "fmt"

// Frame returns ABI0 offsets on amd64 for scalar argument and result sizes.
func Frame(args, results []int) (argOff, resOff []int, size int) {
	// TODO
	return nil, nil, 0
}

func main() {
	fmt.Println(Frame([]int{4, 8, 1}, []int{4}))
}`,
      solution: `package main

import "fmt"

func align(off, a int) int {
	return (off + a - 1) / a * a
}

// Frame returns ABI0 offsets on amd64 for scalar argument and result sizes.
func Frame(args, results []int) (argOff, resOff []int, size int) {
	off := 0
	for _, s := range args {
		off = align(off, s)
		argOff = append(argOff, off)
		off += s
	}
	if len(results) > 0 {
		off = align(off, 8)
	}
	for _, s := range results {
		off = align(off, s)
		resOff = append(resOff, off)
		off += s
	}
	return argOff, resOff, off
}

func main() {
	fmt.Println(Frame([]int{4, 8, 1}, []int{4}))
}`,
      hints: [
        "Write a helper `align(off, a int) int` that rounds `off` up to a multiple of `a`.",
        "Walk the arguments, aligning before placing each one and advancing by its size.",
        "Before the first result, align to 8. With no results, don't align at all.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"slices"
	"testing"
)

func TestFrame(t *testing.T) {
	cases := []struct {
		args, results  []int
		argOff, resOff []int
		size           int
	}{
		{[]int{4, 8, 1}, []int{4}, []int{0, 8, 16}, []int{24}, 28},
		{[]int{2, 2, 4}, []int{1}, []int{0, 2, 4}, []int{8}, 9},
		{[]int{8}, []int{8}, []int{0}, []int{8}, 16},
		{[]int{1}, []int{2, 1}, []int{0}, []int{8, 10}, 11},
		{[]int{1, 4}, nil, []int{0, 4}, nil, 8},
		{nil, []int{4}, nil, []int{0}, 4},
	}
	for _, c := range cases {
		a, r, s := Frame(c.args, c.results)
		if !slices.Equal(a, c.argOff) || !slices.Equal(r, c.resOff) || s != c.size {
			t.Errorf("Frame(%v, %v) = %v %v %d, want %v %v %d", c.args, c.results, a, r, s, c.argOff, c.resOff, c.size)
		}
	}
}`,
      },
      expectedOutputDescription: '`TestFrame` passes.',
    },
    {
      id: 'l6-assembly-writing-ex2',
      title: 'Write the fallback',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "This amd64 assembly (it builds and passes its tests with Go 1.27.5) implements `func maxByte(b []byte) byte`. Write the pure-Go fallback `MaxByte(b []byte) byte` with identical behavior, including the empty case.",
        fence(`TEXT ·maxByte(SB), NOSPLIT, $0-25
	MOVQ b_base+0(FP), SI
	MOVQ b_len+8(FP), CX
	XORL AX, AX          // result = 0
	TESTQ CX, CX
	JZ done              // empty: return 0
loop:
	MOVBLZX (SI), DX     // DX = *SI (zero-extended byte)
	CMPL DX, AX
	JLS next             // DX <= AX (unsigned): skip
	MOVL DX, AX          // new maximum
next:
	INCQ SI
	DECQ CX
	JNZ loop
done:
	MOVB AX, ret+24(FP)
	RET`, 'asm'),
      ),
      starter: `package main

import "fmt"

// MaxByte returns the largest byte in b, or 0 if b is empty.
func MaxByte(b []byte) byte {
	// TODO
	return 0
}

func main() {
	fmt.Println(MaxByte([]byte("hello")))
}`,
      solution: `package main

import "fmt"

// MaxByte returns the largest byte in b, or 0 if b is empty.
func MaxByte(b []byte) byte {
	var m byte
	for _, c := range b {
		if c > m {
			m = c
		}
	}
	return m
}

func main() {
	fmt.Println(MaxByte([]byte("hello")))
}`,
      hints: [
        "AX starts at 0 and is only replaced by a larger byte.",
        "Bytes are unsigned, so 255 is the largest possible value.",
        "`slices.Max` would panic on an empty slice, so a plain loop that starts from 0 matches the assembly exactly.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import "testing"

func TestMaxByte(t *testing.T) {
	cases := []struct {
		in   []byte
		want byte
	}{
		{nil, 0},
		{[]byte{}, 0},
		{[]byte{3, 9, 2}, 9},
		{[]byte{255, 1}, 255},
		{[]byte("hello"), 'o'},
		{[]byte{0, 0}, 0},
	}
	for _, c := range cases {
		if got := MaxByte(c.in); got != c.want {
			t.Errorf("MaxByte(%v) = %d, want %d", c.in, got, c.want)
		}
	}
}`,
      },
      expectedOutputDescription: '`TestMaxByte` passes.',
    },
  ],
  summary: [
    'An assembly function is a body-less Go declaration plus a TEXT block in a .s file, assembled by go tool asm (no C toolchain).',
    'Hand-written assembly uses ABI0: arguments and results at FP offsets, results starting pointer-aligned; wrappers bridge to the register ABI.',
    'go vet\'s asmdecl check catches wrong offsets and sizes; run it for every GOARCH.',
    'Always ship a pure-Go fallback with the complementary constraint, and support the purego tag.',
    'Assembly blocks inlining and is costly to maintain; prove the speedup with benchmarks first.',
  ],
  furtherReading: [
    { title: 'A Quick Guide to Go\'s Assembler', url: 'https://go.dev/doc/asm', kind: 'official' },
    { title: 'asmdecl analyzer', url: 'https://pkg.go.dev/golang.org/x/tools/go/analysis/passes/asmdecl', kind: 'package' },
    { title: 'Go Wiki: Assembly Policy', url: 'https://go.dev/wiki/AssemblyPolicy', kind: 'official' },
    { title: 'Build constraints: purego', url: 'https://pkg.go.dev/cmd/go#hdr-Build_constraints', kind: 'official' },
  ],
  thinking: {
    model:
      'A hand-written assembly function is a fork of the compiler for one function. Everything the compiler used to keep right for you (argument offsets, frame size, pointer escape, every architecture) is now a contract you maintain by hand, so it is worth it only when the measured gap is large and lasting.',
    questions: [
      'Is there a benchmark showing the pure-Go version is the bottleneck, and how big is the gap on real hardware?',
      'Does the win come from an instruction the compiler cannot emit (SIMD, AES-NI, carry chains), or from cleverness a future compiler may learn?',
      'Which architectures do we ship, and what runs on all the others?',
      'Do the FP offsets and frame size match the Go declaration, and does go vet agree for every GOARCH?',
      'Does the function keep, store or return any pointer argument (which rules out //go:noescape)?',
    ],
    approach: [
      'Write and benchmark the pure-Go version first; it becomes both the fallback and the test oracle.',
      'Declare the body-less Go function and lay out the ABI0 argument frame by hand to get each offset.',
      'Write a short TEXT block: one hot loop, no calls, explicit frame and argument sizes.',
      'Add complementary build constraints for the .s file and the fallback, including the purego tag.',
      'Run go vet for each GOARCH and a fuzz test that compares the assembly against the Go version.',
      'Benchmark again on the target hardware and delete the assembly if the win is small.',
    ],
    rulesOfThumb: [
      'If the speedup on the real workload is well under 2x, the maintenance cost usually wins; small gaps also shrink as the compiler improves.',
      'Keep assembly to leaf functions that call nothing; then NOSPLIT with a small frame is safe.',
      'Every .s file needs a pure-Go twin with the opposite build constraint.',
      'Differential testing (fuzz the assembly against the Go version) finds offset and edge-case bugs quickly.',
    ],
    misconceptions: [
      {
        myth: 'Assembly is always faster than Go.',
        reality:
          'Assembly functions cannot be inlined and are reached through an ABI wrapper, so for small functions the call overhead can make them slower than inlined Go.',
      },
      {
        myth: 'Assembly in Go needs cgo or a C toolchain.',
        reality: "The go command assembles .s files with Go's own assembler; no C compiler is involved.",
      },
    ],
    models: ['measure-before-optimizing', 'name-the-tradeoff', 'blast-radius'],
  },
}
