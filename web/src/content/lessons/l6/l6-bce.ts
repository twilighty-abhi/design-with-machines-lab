import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l6c.ts'

export const lesson: Lesson = {
  id: 'l6-bce',
  moduleId: 'l6-m22-compiler-optimizations',
  title: 'Bounds-check elimination',
  minutes: 14,
  glossary: ['bounds-check-elimination', 'ssa', 'slice', 'panic'],
  objectives: [
    'Explain why Go checks every index and slice expression, and what a bounds check costs',
    'List the remaining checks in a package with -gcflags=-d=ssa/check_bce',
    'Write code the prove pass can reason about: range loops, early hints, re-slicing, masks with arrays',
    'Understand that eliminating checks never changes behavior, only which panic happens first',
  ],
  skills: ['performance'],
  intro: md(
    "The Go spec requires that `a[i]` and `a[lo:hi]` panic at run time if the index is out of range. That single rule removes a whole class of memory-corruption bugs that C programs suffer from. Mechanically, it means the compiler emits a compare and a conditional branch before most index operations, plus a call to a panic function that never runs in correct code.",
    "Each check is cheap, a well-predicted branch, but in tight loops over byte buffers, hashes or codecs they add up, and they can prevent other optimizations such as combining four byte loads into one 32-bit load. The gc compiler's **prove pass** removes every check it can prove is unnecessary. This lesson is about seeing which checks remain and writing code that makes the proof easy.",
  ),
  analogy: md(
    "A bounds check is a guard at every door of a building checking your badge. If the guard at the entrance already checked that you're cleared for floors 1–4, the guards on floors 1, 2 and 3 can wave you through. A bounds-check hint is asking to be checked for the highest floor first, at the lobby, so that every later door is free.",
  ),
  internals: md(
    "### Spec guarantee vs implementation",
    "**Spec**: for arrays, slices and strings, an out-of-range index or slice bound is a run-time panic (constant indexes into arrays are rejected at compile time). **gc implementation**: the SSA backend inserts `IsInBounds` / `IsSliceInBounds` checks, and the **prove** pass deletes those it can prove always succeed, using facts from loop conditions, earlier checks, lengths and value ranges. Removing a check can never change what a correct program does, which is why it's safe to do automatically.",
    "### Listing the checks that remain",
    "`-gcflags=-d=ssa/check_bce/debug=1` (or simply `-d=ssa/check_bce`) prints each check that survived. Recorded with Go 1.27.5 for a set of small functions; only the lines listed still have checks:",
    fence(`func sumRange(xs []int) int   { for _, x := range xs { t += x } ... }           // no checks
func sumIndex(xs []int) int   { for i := 0; i < len(xs); i++ { t += xs[i] } ... } // no checks
func first3(xs []int) int     { return xs[0] + xs[1] + xs[2] }                    // line 25
func first3Hint(xs []int) int { _ = xs[2]; return xs[0] + xs[1] + xs[2] }        // line 29
func le32(b []byte) uint32    { return uint32(b[0]) | ... | uint32(b[3])<<24 }    // line 34
func copyPairs(dst, src []int)     { for i := range src { dst[i] = src[i] } }     // line 39
func copyPairsHint(dst, src []int) { dst = dst[:len(src)]; for i := range src { dst[i] = src[i] } } // line 44
func lookup(t *[256]byte, b byte) byte { return t[b] }                            // no checks
func mask(xs []int, i int) int     { return xs[i&7] }                             // line 55
func maskArr(xs *[8]int, i int) int { return xs[i&7] }                            // no checks`),
    fence(`./main.go:25:11: Found IsInBounds
./main.go:25:19: Found IsInBounds
./main.go:25:27: Found IsInBounds
./main.go:29:8: Found IsInBounds
./main.go:34:17: Found IsInBounds
./main.go:34:32: Found IsInBounds
./main.go:34:50: Found IsInBounds
./main.go:34:69: Found IsInBounds
./main.go:39:6: Found IsInBounds
./main.go:44:11: Found IsSliceInBounds
./main.go:55:11: Found IsInBounds`, 'text'),
    "### Patterns the prove pass understands",
    "- **Range loops and `i < len(xs)` loops**: the index is proven in range. No check.\n- **Check the largest index first**: after `_ = xs[2]` succeeds, `xs[0]`, `xs[1]` and `xs[2]` are free. `first3` has three checks; `first3Hint` has one. `le32` without a hint has four; `encoding/binary` writes `_ = b[3] // bounds check hint to compiler; see golang.org/issue/14808` for exactly this reason.\n- **Re-slice to the length you'll use**: `dst = dst[:len(src)]` is one slice check, after which `dst[i]` for `i < len(src)` is free inside the loop.\n- **Array types with masked or small-typed indexes**: a `byte` index into a `[256]T`, or `i&7` into a `[8]T`, can't be out of range. The same mask into a *slice* still needs a check, because the slice's length isn't known at compile time.",
    "### What the checks look like in machine code",
    "Recorded amd64 output from Go 1.27.5 (`-gcflags=-S`, trimmed). Without the hint, `le32` compares the length four times before the compiler's combined 4-byte load:",
    fence(`TESTQ	BX, BX        ; len(b) == 0? -> panic
JLS	57
CMPQ	BX, $1        ; len(b) <= 1? -> panic
JLS	52
CMPQ	BX, $2
JLS	47
CMPQ	BX, $3
JLS	42
MOVL	(AX), AX      ; all four bytes in one 32-bit load
RET`, 'text'),
    "With `_ = b[3]` first, one comparison remains:",
    fence(`CMPQ	BX, $3
JLS	...           ; panic path
MOVL	(AX), AX
RET`, 'text'),
    "Each check is a compare and a well-predicted branch, so the saving per call is small. It matters in loops that run billions of times, and in code where the checks stop the compiler from vectorizing or reordering work.",
  ),
  deepDive: md(
    "### Don't disable checks globally",
    "`-gcflags=-B` turns off bounds checking entirely. It exists for compiler debugging. Programs built with it are no longer memory-safe: an out-of-range index silently reads or writes other memory. Never ship it, and don't benchmark with it to \"see the potential\", because it also changes code layout and register allocation.",
    "### Verifying in CI",
    "For a codec or hash where checks really matter, some projects keep a test that builds the package with `-d=ssa/check_bce` and compares the reported lines with an expected list, so a refactor that adds a check in the hot loop is caught. The Go repository's own `test/prove.go` and `test/checkbce.go` do the same for the compiler.",
    "### What prove can't see",
    "It reasons within a function (after inlining) about lengths, constants and simple arithmetic. It won't follow an index through a map lookup, a value loaded from memory, or a complex expression like `i*3+1`. In those cases a single explicit check before the loop (`if len(b) < n*3+1 { return errShort }` followed by `b = b[:n*3+1]`) usually lets the loop run check-free.",
  ),
  example: {
    runnable: true,
    code: `package main

import "fmt"

// le32 reads a little-endian uint32. The first line is a bounds-check
// hint: once b[3] is known to be valid, b[0..2] need no checks.
func le32(b []byte) uint32 {
	_ = b[3]
	return uint32(b[0]) | uint32(b[1])<<8 | uint32(b[2])<<16 | uint32(b[3])<<24
}

// sumPairs adds a[i]+b[i]. Re-slicing b to len(a) proves every b[i]
// is in range, so the loop body has no checks.
func sumPairs(a, b []int) int {
	b = b[:len(a)]
	t := 0
	for i := range a {
		t += a[i] + b[i]
	}
	return t
}

// try runs f and reports a panic as a string instead of crashing.
func try(f func()) (msg string) {
	defer func() {
		if r := recover(); r != nil {
			msg = fmt.Sprint(r)
		}
	}()
	f()
	return "ok"
}

func main() {
	fmt.Println(le32([]byte{0x78, 0x56, 0x34, 0x12, 0xff}) == 0x12345678)
	fmt.Println(sumPairs([]int{1, 2, 3}, []int{10, 20, 30, 40}))

	// Bounds checks are part of the language: removing them never
	// changes behavior, it only proves the panic cannot happen.
	fmt.Println(try(func() { le32([]byte{1, 2}) }))
	fmt.Println(try(func() { sumPairs([]int{1, 2, 3}, []int{1}) }))
}`,
    expectedOutput: `true
66
runtime error: index out of range [3] with length 2
runtime error: slice bounds out of range [:3] with capacity 1`,
  },
  walkthrough: [
    { lines: [5, 10], text: "`_ = b[3]` is the only check left in `le32`: recorded `-d=ssa/check_bce` output reports `main.go:8:7: Found IsInBounds` and nothing on line 9. The blank assignment has no other effect." },
    { lines: [12, 21], text: "`b = b[:len(a)]` is the only check in `sumPairs` (`Found IsSliceInBounds` on line 15). Inside the loop, `i` comes from ranging over `a`, so `a[i]` is in range, and `b` now has the same length, so `b[i]` is too." },
    { lines: [35, 36], text: "Normal use: extra bytes after the first four are ignored (0x12345678 is read), and 1+10 + 2+20 + 3+30 = 66." },
    { lines: [38, 41], text: "The hints are also where short inputs fail, **before** any work: `index out of range [3] with length 2` for `le32`, and a slice-bounds panic for `sumPairs` because `b` has capacity 1. Failing early is a nice side effect, since no partial results are produced." },
  ],
  mistakes: [
    {
      title: 'Checking the smallest index first',
      wrong: `func readHeader(b []byte) (uint16, uint16) {
	a := uint16(b[0])<<8 | uint16(b[1])
	c := uint16(b[2])<<8 | uint16(b[3])
	return a, c
}`,
      right: `func readHeader(b []byte) (uint16, uint16) {
	_ = b[3] // one check covers b[0..3]
	a := uint16(b[0])<<8 | uint16(b[1])
	c := uint16(b[2])<<8 | uint16(b[3])
	return a, c
}`,
      explanation: "Knowing `b[0]` is valid says nothing about `b[1]`, so each access gets its own check (`le32` without a hint had four). Knowing `b[3]` is valid proves all lower indexes. Put the highest index first.",
    },
    {
      title: 'Indexing a second slice by the first slice\'s index',
      wrong: `for i := range src {
	dst[i] = src[i] * 2 // dst[i] checked every iteration
}`,
      right: `dst = dst[:len(src)] // one check; panics here if dst is too short
for i := range src {
	dst[i] = src[i] * 2
}`,
      explanation: "The compiler knows `i < len(src)`, not `i < len(dst)`. Recorded: `copyPairs` kept a check on `dst[i]` (line 39) while `copyPairsHint` had a single `IsSliceInBounds` before the loop.",
    },
    {
      title: 'Masking into a slice instead of an array',
      wrong: `var table = make([]uint32, 256)
v := table[b] // b is a byte: still checked`,
      right: `var table [256]uint32
v := table[b] // a byte can't exceed 255: no check`,
      explanation: "A `byte` index or `i&7` mask only proves the index is small. It's in range for a fixed-size **array** of that size, but a slice's length is only known at run time. Use arrays (or pointers to arrays) for lookup tables.",
    },
    {
      title: 'Building with -B to "remove the overhead"',
      wrong: `go build -gcflags=-B ./...`,
      right: `go build -gcflags=-d=ssa/check_bce ./...   # find the checks, then fix the hot ones`,
      explanation: "`-B` disables all bounds checks, turning out-of-range accesses into silent memory corruption. Eliminate checks by proof, in the few functions where a profile says it matters.",
    },
  ],
  bestPractices: [
    "Prefer `for i, x := range xs` and `i < len(xs)` loops; they're check-free and clearest.",
    "In fixed-width decoders, touch the highest index first (`_ = b[n-1]`) and comment it as a bounds-check hint.",
    "Re-slice secondary slices to the primary length before a loop.",
    "Use arrays for fixed-size lookup tables indexed by bytes or masks.",
    "Only chase checks in profiled hot loops, and confirm with `-d=ssa/check_bce` plus a benchmark.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'How many bounds checks remain in this function, according to `-d=ssa/check_bce` in Go 1.27?',
      code: `func sum(xs []int) int {
	t := 0
	for i := 0; i < len(xs); i++ {
		t += xs[i]
	}
	return t
}`,
      options: ['0', '1', '1 per iteration', '2'],
      answer: 0,
      explanation: "The loop condition proves `0 <= i < len(xs)` inside the body, so `xs[i]` needs no check. The recorded output listed nothing for `sumIndex`.",
    },
    {
      kind: 'findbug',
      prompt: 'This decoder has eight bounds checks where one would do. Click the first line that performs a checked access: a single hint `_ = b[7]` belongs immediately before it.',
      code: `func be64(b []byte) uint64 {
	var v uint64
	v |= uint64(b[0]) << 56
	v |= uint64(b[1]) << 48
	v |= uint64(b[2]) << 40
	v |= uint64(b[3]) << 32
	v |= uint64(b[4]) << 24
	v |= uint64(b[5]) << 16
	v |= uint64(b[6]) << 8
	v |= uint64(b[7])
	return v
}`,
      bugLines: [3],
      explanation: "`b[0]` on this line is the first indexed access. Insert `_ = b[7]` just before it (after `var v uint64`); then all eight accesses are proven in range. Without it each access is checked in turn, eight checks in total.",
    },
    {
      kind: 'mcq',
      prompt: 'Which access needs **no** bounds check?',
      options: [
        '`s[i&7]` where `s` is a `[]int` of length 8',
        '`a[i&7]` where `a` is a `[8]int`',
        '`s[len(s)-1]` where `s` is a `[]int`',
        '`m[k]` where `m` is a map',
      ],
      answer: 1,
      explanation: "`i&7` is between 0 and 7 and the array's length is the constant 8. For the slice, its length is only known at run time. `s[len(s)-1]` fails when `s` is empty. Map lookups don't have bounds checks at all.",
    },
    {
      kind: 'predict',
      prompt: 'Bounds-check hints change where a panic happens, not whether. What does this print?',
      code: `package main

import "fmt"

func put(b []byte, v uint16) {
	_ = b[1]
	b[0] = byte(v)
	b[1] = byte(v >> 8)
}

func main() {
	b := []byte{9}
	func() {
		defer func() { fmt.Println(recover()) }()
		put(b, 0x0102)
	}()
	fmt.Println(b)
}`,
      answer: `runtime error: index out of range [1] with length 1
[9]`,
      explanation: "The hint `_ = b[1]` panics before anything is written, so `b` keeps its original byte. Without the hint, `b[0]` would have been set to 2 before `b[1]` panicked.",
    },
  ],
  exercises: [
    {
      id: 'l6-bce-ex1',
      title: 'All or nothing PutLE32',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Implement `PutLE32(b []byte, v uint32)`, which writes `v` little-endian into `b[0:4]`. Use a bounds-check hint so that the compiler needs one check, and so that a too-short buffer panics **before any byte is written**. The test checks both the encoding and that a 2-byte buffer is left untouched by the panicking call.",
      ),
      starter: `package main

import "fmt"

// PutLE32 writes v into b[0:4], least significant byte first.
func PutLE32(b []byte, v uint32) {
	b[0] = byte(v)
	b[1] = byte(v >> 8)
	b[2] = byte(v >> 16)
	b[3] = byte(v >> 24)
}

func main() {
	b := make([]byte, 4)
	PutLE32(b, 0x12345678)
	fmt.Printf("% x\\n", b)
}`,
      solution: `package main

import "fmt"

// PutLE32 writes v into b[0:4], least significant byte first.
func PutLE32(b []byte, v uint32) {
	_ = b[3] // bounds check hint: one check, and no partial writes
	b[0] = byte(v)
	b[1] = byte(v >> 8)
	b[2] = byte(v >> 16)
	b[3] = byte(v >> 24)
}

func main() {
	b := make([]byte, 4)
	PutLE32(b, 0x12345678)
	fmt.Printf("% x\\n", b)
}`,
      hints: [
        "The encoding is already right; the problem is what happens on a short buffer.",
        "Which index, if valid, proves all the others are valid?",
        "Add `_ = b[3]` as the first statement.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"bytes"
	"testing"
)

func TestEncode(t *testing.T) {
	b := make([]byte, 6)
	PutLE32(b, 0x12345678)
	if !bytes.Equal(b, []byte{0x78, 0x56, 0x34, 0x12, 0, 0}) {
		t.Fatalf("got % x", b)
	}
}

func TestShortBufferUntouched(t *testing.T) {
	b := []byte{0xaa, 0xbb}
	func() {
		defer func() {
			if recover() == nil {
				t.Fatal("expected a panic for a 2-byte buffer")
			}
		}()
		PutLE32(b, 0x12345678)
	}()
	if !bytes.Equal(b, []byte{0xaa, 0xbb}) {
		t.Fatalf("buffer was partially written before the panic: % x", b)
	}
}`,
      },
      expectedOutputDescription: 'Both tests pass.',
    },
    {
      id: 'l6-bce-ex2',
      title: 'Check once, then loop',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "Implement `AddInto(dst, a, b []int)` that sets `dst[i] = a[i] + b[i]` for every `i` in `a`. Re-slice `dst` and `b` to `len(a)` before the loop, so the loop has no bounds checks and a too-short `dst` or `b` panics before anything is written. The test checks the result and that `dst` is untouched when `b` is too short.",
      ),
      starter: `package main

import "fmt"

// AddInto sets dst[i] = a[i] + b[i] for each i in a.
func AddInto(dst, a, b []int) {
	for i := range a {
		dst[i] = a[i] + b[i]
	}
}

func main() {
	dst := make([]int, 3)
	AddInto(dst, []int{1, 2, 3}, []int{10, 20, 30})
	fmt.Println(dst)
}`,
      solution: `package main

import "fmt"

// AddInto sets dst[i] = a[i] + b[i] for each i in a.
func AddInto(dst, a, b []int) {
	dst = dst[:len(a)]
	b = b[:len(a)]
	for i := range a {
		dst[i] = a[i] + b[i]
	}
}

func main() {
	dst := make([]int, 3)
	AddInto(dst, []int{1, 2, 3}, []int{10, 20, 30})
	fmt.Println(dst)
}`,
      hints: [
        "Inside `for i := range a`, the compiler knows `i < len(a)`, but nothing about `dst` or `b`.",
        "Re-slicing `x = x[:len(a)]` either panics or makes `len(x) == len(a)`.",
        "Do it for both `dst` and `b` before the loop.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"slices"
	"testing"
)

func TestAddInto(t *testing.T) {
	dst := make([]int, 4)
	AddInto(dst, []int{1, 2, 3}, []int{10, 20, 30, 40})
	if !slices.Equal(dst, []int{11, 22, 33, 0}) {
		t.Fatalf("got %v", dst)
	}
}

func TestShortB(t *testing.T) {
	dst := []int{7, 7, 7}
	func() {
		defer func() {
			if recover() == nil {
				t.Fatal("expected a panic when b is shorter than a")
			}
		}()
		AddInto(dst, []int{1, 2, 3}, make([]int, 2, 2))
	}()
	if !slices.Equal(dst, []int{7, 7, 7}) {
		t.Fatalf("dst was partially written: %v", dst)
	}
}`,
      },
      expectedOutputDescription: 'Both tests pass.',
    },
  ],
  summary: [
    'The spec requires a run-time panic for out-of-range indexes; gc inserts checks and the prove pass removes provable ones.',
    'See what remains with go build -gcflags=-d=ssa/check_bce.',
    'Range loops are free; check the highest index first; re-slice secondary slices to the loop length; use arrays for masked or byte indexes.',
    'Hints never change correct behavior; they make failures happen earlier, before partial work.',
    'Never build with -B; fix only the checks a profile says matter.',
  ],
  furtherReading: [
    { title: 'Language spec: Index expressions', url: 'https://go.dev/ref/spec#Index_expressions', kind: 'spec' },
    { title: 'Go wiki: Compiler And Runtime Optimizations', url: 'https://go.dev/wiki/CompilerOptimizations', kind: 'official' },
    { title: 'Go issue 14808: bounds check hint in encoding/binary', url: 'https://go.dev/issue/14808', kind: 'official' },
    { title: 'encoding/binary source (LittleEndian.Uint32)', url: 'https://cs.opensource.google/go/go/+/refs/tags/go1.27.5:src/encoding/binary/binary.go', kind: 'repo' },
  ],
  thinking: {
    model:
      'The compiler is a skeptical guard that skips a bounds check only when facts it has already seen prove the index is in range. Your job is to hand it those facts early, usually one check on the largest index, so every later index is already proven.',
    questions: [
      'Does a profile show this loop is hot enough for bounds checks to matter?',
      'Which checks remain? (`-gcflags=-d=ssa/check_bce` lists them by line.)',
      'What fact would prove this index safe: a length comparison, a range loop, a mask into a fixed-size array?',
      'Are two slices indexed by one loop variable when the compiler only knows the length of one?',
      'If a check stays, would failing earlier, before any partial writes, be better behaviour anyway?',
    ],
    approach: [
      'Profile first and pick the one loop that matters.',
      'List the remaining checks for that file with check_bce.',
      'For each, say what the compiler would need to know, then supply it: `_ = b[n-1]` before the loop, re-slice the second slice to the length of the first, or index an array with a masked value.',
      'Rebuild and confirm the line disappeared from the list.',
      'Benchmark, and keep the change only if it helped, since hints add noise for readers.',
    ],
    rulesOfThumb: [
      'Range over the slice you index; the index from a range loop is proven in range for free.',
      'Check the largest index first (`b[3]` before `b[0]`) so one check covers the rest.',
      'Masking with `&` removes the check only when the length is known, as with a fixed-size array.',
      'Leave checks alone in code that is not hot; there they cost almost nothing and still protect you.',
    ],
    misconceptions: [
      {
        myth: 'Bounds checks make Go slow, so production builds should use -B.',
        reality:
          'Each check is a well-predicted branch; -B throws away memory safety for a gain that is usually a few percent at most, and only in tight loops.',
      },
      {
        myth: 'Eliminating a bounds check changes what the program does.',
        reality:
          'Checks are removed only where they are provably redundant; a hint can make a panic happen earlier but never lets bad code run unchecked.',
      },
    ],
    models: ['measure-before-optimizing', 'invariants-first', 'run-it-in-your-head'],
  },
}
