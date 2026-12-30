import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l6c.ts'

const traceCode = `package main

import (
	"fmt"
	"unsafe"
)

type header struct {
	tag   uint8
	count uint32
	total int64
}

func main() {
	h := header{tag: 7, count: 3, total: 42}
	p := unsafe.Pointer(&h)
	off := unsafe.Offsetof(h.total)
	total := (*int64)(unsafe.Add(p, off))
	*total += 100
	fmt.Println(h.total)
}`

const H = '0xc000012080'
const HC = '0xc000012084'
const HT = '0xc000012088'

const hVars = (total: string, changed = false) => [
  { name: 'h.tag', type: 'uint8 (offset 0)', value: '7', addr: H },
  { name: 'h.count', type: 'uint32 (offset 4)', value: '3', addr: HC },
  { name: 'h.total', type: 'int64 (offset 8)', value: total, addr: HT, changed },
]

export const lesson: Lesson = {
  id: 'l6-unsafe-pointer-rules',
  moduleId: 'l6-m17-unsafe',
  title: 'unsafe.Pointer and its rules',
  minutes: 16,
  glossary: ['unsafe', 'pointer', 'garbage-collector', 'go-vet'],
  objectives: [
    'Explain what unsafe.Pointer can do that ordinary pointers cannot',
    'Apply the documented valid conversion patterns, especially reinterpretation and in-object arithmetic',
    'Explain why a uintptr holding an address is invisible to the garbage collector',
    'Use unsafe.Add, unsafe.Offsetof and unsafe.Sizeof instead of raw uintptr arithmetic',
    'Check unsafe code with go vet and -gcflags=all=-d=checkptr, and know their limits',
  ],
  skills: ['performance', 'fundamentals'],
  intro: md(
    "Go's type system stops you from treating a `*float64` as a `*uint64`, from doing pointer arithmetic, and from turning an integer into a pointer. Package `unsafe` is the escape hatch. Its central type, `unsafe.Pointer`, can be converted to and from **any** pointer type and to and from `uintptr`, so with it you can read and write arbitrary memory.",
    "Why does a memory-safe language ship this at all? The runtime, `reflect`, `sync/atomic`, `math` (`Float64bits`), `strings.Builder` and `syscall` all need it, and a few performance-critical libraries use it to avoid copies. The price is high: code that imports `unsafe` is **not covered by the Go 1 compatibility promise**, and a single mistake can corrupt memory in ways the garbage collector turns into crashes far from the bug.",
    "The package documentation lists six conversion patterns that are valid. Its own words: *\"Code not using these patterns is likely to be invalid today or to become invalid in the future.\"* This lesson is about those rules and the reasons behind them.",
  ),
  analogy: md(
    "An ordinary pointer is a key cut for one door. `unsafe.Pointer` is a master key: it opens any door, including ones with nothing behind them. A `uintptr` is a photo of the key: it shows the shape, but the building manager (the garbage collector) doesn't know you have it. If the manager moves the room or clears it out, your photo still shows the old door, and walking through it lands you somewhere else entirely.",
  ),
  visual: {
    spec: {
      kind: 'exec',
      props: {
        title: 'Reaching a struct field through unsafe.Add and Offsetof',
        code: traceCode,
        steps: [
          {
            line: 15,
            note: 'A `header` has fields at offsets 0, 4 and 8 on 64-bit platforms (`uint32` needs 4-byte alignment, `int64` needs 8), so there are 3 bytes of padding after `tag`. The struct is 16 bytes.',
            frames: [{ func: 'main', vars: hVars('42', true) }],
          },
          {
            line: 16,
            note: '`unsafe.Pointer(&h)` converts a `*header` to an untyped pointer. It still points at the start of `h`, and the GC still sees it as a reference.',
            frames: [{ func: 'main', vars: [...hVars('42'), { name: 'p', type: 'unsafe.Pointer', value: H, pointsTo: H, changed: true }] }],
          },
          {
            line: 17,
            note: '`unsafe.Offsetof(h.total)` is a compile-time constant: 8. It is computed by the compiler from the layout, so it stays correct if fields move.',
            frames: [{ func: 'main', vars: [...hVars('42'), { name: 'p', type: 'unsafe.Pointer', value: H, pointsTo: H }, { name: 'off', type: 'uintptr', value: '8', changed: true }] }],
          },
          {
            line: 18,
            note: '`unsafe.Add(p, off)` advances the pointer 8 bytes **inside the same allocation**, and the result is converted to `*int64`. This is pattern 3 of the package docs, written with the helper added in Go 1.17.',
            frames: [{ func: 'main', vars: [...hVars('42'), { name: 'p', type: 'unsafe.Pointer', value: H, pointsTo: H }, { name: 'off', type: 'uintptr', value: '8' }, { name: 'total', type: '*int64', value: HT, pointsTo: HT, changed: true }] }],
          },
          {
            line: 19,
            note: 'Writing through `total` writes `h.total` directly: 42 + 100.',
            frames: [{ func: 'main', vars: [...hVars('142', true), { name: 'p', type: 'unsafe.Pointer', value: H, pointsTo: H }, { name: 'off', type: 'uintptr', value: '8' }, { name: 'total', type: '*int64', value: HT, pointsTo: HT }] }],
          },
          {
            line: 20,
            note: 'The ordinary field read sees the change.',
            frames: [{ func: 'main', vars: [...hVars('142'), { name: 'p', type: 'unsafe.Pointer', value: H, pointsTo: H }, { name: 'off', type: 'uintptr', value: '8' }, { name: 'total', type: '*int64', value: HT, pointsTo: HT }] }],
            output: '142\n',
          },
        ],
      },
    },
    caption: md(
      "Each field is shown as its own memory cell with its offset, so you can see `unsafe.Add(p, 8)` landing on `h.total`. Addresses are illustrative; the offsets (0, 4, 8) and the size (16) are real for amd64 and arm64, and the program prints `142`. Note that `p` and `total` are pointers the GC tracks. A `uintptr` would not be.",
    ),
  },
  internals: md(
    "### Spec guarantees",
    "The language spec defines `unsafe.Pointer` and the functions `Sizeof`, `Alignof`, `Offsetof`, `Add`, `Slice`, `SliceData`, `String` and `StringData`. It says a pointer of any type and a `uintptr` can be converted to `Pointer` and back, and that `Sizeof`/`Alignof`/`Offsetof` are compile-time constants for fixed-size types. It says nothing about *which* conversions produce valid memory accesses: that is in the package documentation.",
    "### The package contract: six valid patterns",
    "1. **`*T1` → `Pointer` → `*T2`**, if `T2` is no larger than `T1` and the layouts are equivalent. This is how `math.Float64bits` is implemented: `*(*uint64)(unsafe.Pointer(&f))`.\n2. **`Pointer` → `uintptr`** (not back). Only useful to print or inspect the number, e.g. checking alignment.\n3. **`Pointer` → `uintptr` → arithmetic → `Pointer`**, in **one expression**, and the result must still point **into the same allocated object**. `unsafe.Add(p, n)` is the modern spelling.\n4. **`uintptr(unsafe.Pointer(p))` written directly in the argument list of `syscall.Syscall`** and similar assembly-implemented calls.\n5. **The result of `reflect.Value.Pointer` or `UnsafeAddr`** converted to `Pointer` in the same expression as the call.\n6. **The `Data` field of `reflect.SliceHeader`/`StringHeader`**, only through a pointer to a real slice or string header. (These types are deprecated; use `unsafe.Slice`, `unsafe.String` and friends, covered in the next lesson.)",
    "### Why uintptr is dangerous: gc implementation detail",
    "The garbage collector finds live objects by following pointers. It knows which words in a stack frame or heap object are pointers from type information. A `uintptr` is typed as an integer, so the GC treats it as a number: it does **not** keep the object alive. Goroutine stacks also **move** when they grow (they are copied to a larger block and every pointer into them is adjusted), and a `uintptr` is not adjusted. So in",
    fence(`u := uintptr(unsafe.Pointer(&x)) // just a number now
// ... a GC cycle or a stack copy can happen here ...
p := unsafe.Pointer(u + 8)       // may point at freed or moved memory`),
    "the object may be gone or relocated before `u` is turned back into a pointer. In the single-expression form `unsafe.Pointer(uintptr(p) + off)` the compiler keeps the original pointer live across the arithmetic. That is why the docs insist both conversions appear in the same expression.",
    "### Tools: vet and checkptr",
    "`go vet` runs the `unsafeptr` analyzer, which flags `uintptr` → `Pointer` conversions that aren't one of the patterns. Its message is terse:",
    fence(`main.go:15:16: possible misuse of unsafe.Pointer`, 'text'),
    "At run time, `-gcflags=all=-d=checkptr` instruments conversions involving `unsafe.Pointer` and throws when arithmetic leaves the original allocation or a converted pointer straddles two heap objects. `-race`, `-msan` and `-asan` turn it on automatically. Both tools catch only some misuse. The docs say plainly that silence from vet is not a guarantee.",
  ),
  deepDive: md(
    "### Recorded: checkptr catching a one-past-the-end pointer",
    "In C, a pointer one past the end of an array is legal. In Go it is invalid, because it may point at the *next* object and keep it alive or confuse the GC. This program computes exactly that pointer:",
    fence(`package main

import (
	"fmt"
	"unsafe"
)

var sink unsafe.Pointer

func main() {
	b := make([]byte, 64)
	end := unsafe.Pointer(uintptr(unsafe.Pointer(&b[0])) + 64)
	sink = end
	fmt.Println(sink != nil)
}`),
    "`go vet` is silent (the conversion is in one expression, so it matches pattern 3 syntactically). A normal `go run` prints `true`. Recorded output of `go run -gcflags=all=-d=checkptr .` with Go 1.27.5 (paths shortened):",
    fence(`fatal error: checkptr: pointer arithmetic result points to invalid allocation

goroutine 1 gp=0x8f3c71941e0 m=0 mp=0x57e220 [running]:
runtime.throw({0x4a8e1e?, 0x8f3c71941e0?})
	.../src/runtime/panic.go:1245 +0x48
runtime.checkptrArithmetic(0x4512df?, {0x8f3c7238ea0, 0x1, 0x70?})
	.../src/runtime/checkptr.go:69 +0x9c
main.main()`, 'text'),
    "Running your tests with `-race` in CI gets you this checking for free on platforms where the race detector works. Recorded on the course machine: `go run -race .` on the same program stops with the identical `fatal error: checkptr: pointer arithmetic result points to invalid allocation`, because `-race` implies `-d=checkptr`.",
    "### go fix unsafefuncs (Go 1.27)",
    "Go 1.27's `go fix` includes an `unsafefuncs` modernizer that rewrites `unsafe.Pointer(uintptr(ptr) + uintptr(n))` into `unsafe.Add(ptr, n)`. The two are equivalent, but `Add` can't be split into a stored `uintptr` by a later edit, which is the most common way pattern 3 code goes wrong.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"math"
	"unsafe"
)

type header struct {
	tag   uint8
	count uint32
	total int64
}

// bits reinterprets a float64's memory as a uint64 (pattern 1).
func bits(f float64) uint64 {
	return *(*uint64)(unsafe.Pointer(&f))
}

func main() {
	fmt.Println(bits(1.0) == math.Float64bits(1.0))
	fmt.Printf("%#x\\n", bits(1.0))

	h := header{tag: 7, count: 3, total: 42}
	fmt.Println(unsafe.Sizeof(h), unsafe.Offsetof(h.count), unsafe.Offsetof(h.total))

	// Pattern 3: arithmetic that stays inside one allocation.
	p := unsafe.Pointer(&h)
	total := (*int64)(unsafe.Add(p, unsafe.Offsetof(h.total)))
	*total += 100
	fmt.Println(h.total)

	arr := [4]int32{10, 20, 30, 40}
	third := (*int32)(unsafe.Add(unsafe.Pointer(&arr[0]), 2*unsafe.Sizeof(arr[0])))
	fmt.Println(*third)

	// Pattern 2: Pointer to uintptr, only to look at the number.
	addr := uintptr(unsafe.Pointer(&h.total))
	fmt.Println(addr%unsafe.Alignof(h.total) == 0)
}`,
    expectedOutput: `true
0x3ff0000000000000
16 4 8
142
30
true`,
  },
  walkthrough: [
    { lines: [15, 18], text: "Pattern 1: `float64` and `uint64` are both 8 bytes with no internal structure, so reinterpreting one as the other is valid. This is literally how `math.Float64bits` is written." },
    { lines: [21, 22], text: "The result matches the standard library. `0x3ff0000000000000` is the IEEE 754 encoding of 1.0: sign 0, exponent 1023, mantissa 0." },
    { lines: [24, 25], text: "`Sizeof`, `Offsetof` are constants computed from the layout: `count` is padded to offset 4, `total` to offset 8, and the struct is 16 bytes." },
    { lines: [27, 31], text: "Pattern 3 with `unsafe.Add`: move 8 bytes from the start of `h` and you are at `h.total`. The result is still inside `h`, so it is valid." },
    { lines: [33, 35], text: "The same pattern indexes an array: element 2 starts `2*Sizeof(int32)` = 8 bytes in. Note this is only valid because the result stays within `arr`." },
    { lines: [37, 39], text: "Pattern 2: turning a pointer into a `uintptr` to inspect it is fine. You must not turn this stored number back into a pointer later." },
  ],
  mistakes: [
    {
      title: 'Storing the address in a uintptr variable',
      wrong: `u := uintptr(unsafe.Pointer(p))
y := (*int64)(unsafe.Pointer(u + unsafe.Offsetof(p.y)))`,
      right: `y := (*int64)(unsafe.Add(unsafe.Pointer(p), unsafe.Offsetof(p.y)))`,
      explanation: md(
        "Between the two lines, `p`'s object is referenced only by an integer, so the GC may free it, or a stack copy may move it. The code usually works in tests and fails rarely in production. `go vet` reports it:",
        fence(`main.go:15:16: possible misuse of unsafe.Pointer`, 'text'),
        "Keep both conversions in one expression, or better, use `unsafe.Add`.",
      ),
    },
    {
      title: 'Reinterpreting as a larger type',
      wrong: `var small [4]byte
big := (*[64]byte)(unsafe.Pointer(&small))
big[10] = 1 // writes past the 4-byte object`,
      right: `var buf [64]byte
small := (*[4]byte)(unsafe.Pointer(&buf)) // T2 no larger than T1`,
      explanation: "Pattern 1 requires the target type to be **no larger** than the source. Going bigger reads or writes whatever happens to sit next to the object: another variable, another goroutine's data, or GC metadata. Nothing stops it at compile time.",
    },
    {
      title: 'Computing a pointer just past the end',
      wrong: `end := unsafe.Add(unsafe.Pointer(&b[0]), len(b)) // C-style end pointer`,
      right: `for i := range b {
	_ = b[i] // use indexes or slices instead of end pointers
}`,
      explanation: "C allows a one-past-the-end pointer; Go does not, because it may point into the next allocation. `-d=checkptr` throws `pointer arithmetic result points to invalid allocation`. Use lengths and indexes, not end pointers.",
    },
    {
      title: 'Hard-coding offsets and sizes',
      wrong: `total := (*int64)(unsafe.Add(p, 8)) // "total is at byte 8"`,
      right: `total := (*int64)(unsafe.Add(p, unsafe.Offsetof(h.total)))`,
      explanation: "Layout depends on field order, field types and the platform (`int` and pointers are 4 bytes on 386 and arm). A magic `8` silently breaks when someone adds a field or you build for another GOARCH. `Offsetof`, `Sizeof` and `Alignof` are constants, so they cost nothing.",
    },
  ],
  bestPractices: [
    "Don't use `unsafe` until a profile shows a real cost that a safe rewrite can't remove. Most code never needs it.",
    "Use `unsafe.Add`, `unsafe.Slice` and `unsafe.String` instead of hand-written `uintptr` arithmetic; they can't be split into a stored integer by accident.",
    "Compute layout with `unsafe.Offsetof`/`Sizeof`/`Alignof`, never with literal numbers.",
    "Keep `unsafe` code in one small, well-tested function, with a comment naming which documented pattern it relies on.",
    "Run `go vet` and run tests with `-race` (or `-gcflags=all=-d=checkptr`) to catch the misuse those tools can detect.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'Which of these is a **valid** use of `unsafe.Pointer` according to the package documentation?',
      options: [
        '`u := uintptr(unsafe.Pointer(p)); q := unsafe.Pointer(u + 8)`',
        '`q := unsafe.Add(unsafe.Pointer(&arr[0]), 3*unsafe.Sizeof(arr[0]))` where `arr` has 8 elements',
        '`end := unsafe.Add(unsafe.Pointer(&arr[0]), len(arr)*int(unsafe.Sizeof(arr[0])))`',
        '`big := (*[100]int)(unsafe.Pointer(&small))` where `small` is a `[10]int`',
      ],
      answer: 1,
      explanation: "Advancing to element 3 of an 8-element array stays inside the allocation, and it's done in one expression. Option A stores the address in a `uintptr` first; C points one past the end; D reinterprets as a larger type.",
    },
    {
      kind: 'predict',
      prompt: 'Layout constants on amd64. What does this print?',
      code: `package main

import (
	"fmt"
	"unsafe"
)

type rec struct {
	a bool
	b int64
	c bool
}

type packed struct {
	b int64
	a bool
	c bool
}

func main() {
	var r rec
	var p packed
	fmt.Println(unsafe.Sizeof(r), unsafe.Offsetof(r.b), unsafe.Offsetof(r.c))
	fmt.Println(unsafe.Sizeof(p), unsafe.Offsetof(p.a), unsafe.Offsetof(p.c))
}`,
      answer: `24 8 16
16 8 9`,
      explanation: "In `rec`, `b` needs 8-byte alignment, so 7 bytes of padding follow `a`; `c` sits at 16 and the size is rounded up to 24. Putting the `int64` first lets the two bools share one 8-byte slot: size 16.",
    },
    {
      kind: 'findbug',
      prompt: 'This code passes its tests but crashes rarely in production. Click the line that creates the problem.',
      code: `func secondField(s *pair) *int64 {
	base := uintptr(unsafe.Pointer(s))
	off := unsafe.Offsetof(s.b)
	return (*int64)(unsafe.Pointer(base + off))
}`,
      bugLines: [2],
      explanation: "Line 2 stores the address in a `uintptr`, which the GC does not treat as a reference and does not update when stacks move. Write `(*int64)(unsafe.Add(unsafe.Pointer(s), unsafe.Offsetof(s.b)))` instead.",
    },
    {
      kind: 'mcq',
      prompt: '`go vet` reports nothing for your package that uses `unsafe`. What does that tell you?',
      options: [
        'The code follows the documented unsafe.Pointer patterns',
        'The code is safe on all architectures',
        'Only that vet found none of the misuse it can detect; the code may still be invalid',
        'The code is covered by the Go 1 compatibility promise',
      ],
      answer: 2,
      explanation: "The package docs say it directly: \"silence from go vet is not a guarantee that the code is valid.\" One-past-the-end arithmetic, for example, passes vet. Packages importing `unsafe` are also explicitly outside the compatibility promise.",
    },
  ],
  exercises: [
    {
      id: 'l6-unsafe-pointer-rules-ex1',
      title: 'Float32 bits, the way math does it',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Implement `Float32bits(f float32) uint32` using pattern 1 (reinterpret `*float32` as `*uint32`), without calling package `math`. The test compares your result to `math.Float32bits` for several values, including negative zero and infinity.",
      ),
      starter: `package main

import (
	"fmt"
	"unsafe"
)

// Float32bits returns the IEEE 754 bit pattern of f.
func Float32bits(f float32) uint32 {
	// TODO: reinterpret &f as a *uint32
	_ = unsafe.Pointer(nil)
	return 0
}

func main() {
	fmt.Printf("%#x\\n", Float32bits(1.5))
}`,
      solution: `package main

import (
	"fmt"
	"unsafe"
)

// Float32bits returns the IEEE 754 bit pattern of f.
func Float32bits(f float32) uint32 {
	return *(*uint32)(unsafe.Pointer(&f))
}

func main() {
	fmt.Printf("%#x\\n", Float32bits(1.5))
}`,
      hints: [
        "`float32` and `uint32` are both 4 bytes, so pattern 1 applies.",
        "Take the address of the parameter: `&f` is a `*float32`.",
        "`*(*uint32)(unsafe.Pointer(&f))`: convert to `unsafe.Pointer`, then to `*uint32`, then dereference.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"math"
	"testing"
)

func TestFloat32bits(t *testing.T) {
	for _, f := range []float32{0, 1, 1.5, -2.25, float32(math.Copysign(0, -1)), float32(math.Inf(1)), 3.4e38} {
		if got, want := Float32bits(f), math.Float32bits(f); got != want {
			t.Errorf("Float32bits(%v) = %#x, want %#x", f, got, want)
		}
	}
}`,
      },
      expectedOutputDescription: '`TestFloat32bits` passes.',
    },
    {
      id: 'l6-unsafe-pointer-rules-ex2',
      title: 'Generic element arithmetic',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "Implement `Nth[T any](first *T, i int) *T`, which returns a pointer to the element `i` positions after `first`, assuming `first` points into an array with enough elements. You only get the pointer to the first element, so you need pattern 3.",
        "Use `unsafe.Add` and `unsafe.Sizeof`. (For a type parameter, `Sizeof` is not a constant, but it is still allowed.) The test checks `Nth(&s[0], i) == &s[i]` for several element types, and that writing through the result changes the slice.",
      ),
      starter: `package main

import (
	"fmt"
	"unsafe"
)

// Nth returns a pointer to the element i positions after first.
func Nth[T any](first *T, i int) *T {
	// TODO
	_ = unsafe.Pointer(first)
	return first
}

func main() {
	s := []int16{1, 2, 3, 4}
	*Nth(&s[0], 2) = 30
	fmt.Println(s)
}`,
      solution: `package main

import (
	"fmt"
	"unsafe"
)

// Nth returns a pointer to the element i positions after first.
func Nth[T any](first *T, i int) *T {
	return (*T)(unsafe.Add(unsafe.Pointer(first), uintptr(i)*unsafe.Sizeof(*first)))
}

func main() {
	s := []int16{1, 2, 3, 4}
	*Nth(&s[0], 2) = 30
	fmt.Println(s)
}`,
      hints: [
        "The byte offset of element i is `i * size of one element`.",
        "`unsafe.Sizeof(*first)` gives the element size; it returns a `uintptr`, so convert `i` too.",
        "`(*T)(unsafe.Add(unsafe.Pointer(first), uintptr(i)*unsafe.Sizeof(*first)))`",
      ],
      check: {
        type: 'test',
        testCode: `package main

import "testing"

type triple struct {
	a byte
	b int64
	c byte
}

func TestNthInt16(t *testing.T) {
	s := []int16{1, 2, 3, 4}
	for i := range s {
		if Nth(&s[0], i) != &s[i] {
			t.Fatalf("Nth(&s[0], %d) != &s[%d]", i, i)
		}
	}
	*Nth(&s[0], 3) = 40
	if s[3] != 40 {
		t.Fatalf("writing through Nth should change s[3], got %v", s)
	}
}

func TestNthStruct(t *testing.T) {
	s := make([]triple, 5)
	for i := range s {
		if Nth(&s[0], i) != &s[i] {
			t.Fatalf("Nth(&s[0], %d) != &s[%d] for 24-byte elements", i, i)
		}
	}
}

func TestNthString(t *testing.T) {
	s := []string{"a", "b", "c"}
	if *Nth(&s[1], 1) != "c" {
		t.Fatal("Nth(&s[1], 1) should be the last element")
	}
}`,
      },
      expectedOutputDescription: 'All three tests pass.',
    },
  ],
  summary: [
    'unsafe.Pointer converts to and from any pointer type and uintptr; packages importing unsafe are outside the Go 1 compatibility promise.',
    'Only the six patterns in the unsafe package docs are valid; the two you will use most are reinterpretation (T2 no larger than T1) and arithmetic inside one allocation.',
    'A uintptr is an integer: the GC neither keeps its object alive nor updates it when stacks move, so never store an address in one and convert back later.',
    'Prefer unsafe.Add and layout constants (Offsetof, Sizeof, Alignof) over raw arithmetic and magic numbers.',
    'go vet and -d=checkptr (implied by -race) catch some misuse, never all of it.',
  ],
  furtherReading: [
    { title: 'Package unsafe', url: 'https://pkg.go.dev/unsafe', kind: 'package', note: 'The six valid patterns, verbatim.' },
    { title: 'Language spec: Package unsafe', url: 'https://go.dev/ref/spec#Package_unsafe', kind: 'spec' },
    { title: 'unsafeptr analyzer', url: 'https://pkg.go.dev/golang.org/x/tools/go/analysis/passes/unsafeptr', kind: 'package' },
    { title: 'Go 1 and the Future of Go Programs (compatibility)', url: 'https://go.dev/doc/go1compat', kind: 'official' },
  ],
  thinking: {
    model: 'unsafe.Pointer switches off the type system for one conversion, and the documented patterns are the only conversions the runtime and garbage collector promise to understand. Outside them the code may work today and break with the next compiler or GC change.',
    questions: [
      'Which documented pattern is this conversion, exactly?',
      'Is an address ever held only in a uintptr, where the GC cannot see it or update it?',
      'Does the reinterpreted type fit inside the original memory, with compatible layout and alignment?',
      'Could a safe API (math.Float32bits, encoding/binary, unsafe.Add, unsafe.Slice) do this instead?',
    ],
    approach: [
      'Look for a safe stdlib function first; most reasons to reach for unsafe already have one.',
      'If unsafe is needed, match the code to a documented pattern and keep the conversion in a single expression.',
      'Compute offsets with unsafe.Offsetof and unsafe.Add, never hard-coded numbers.',
      'Run go vet and tests with -gcflags=all=-d=checkptr (also enabled by -race) to catch misuse.',
      'Wrap the unsafe code in a tiny, well-tested function with a comment naming the rule it relies on.',
    ],
    rulesOfThumb: [
      'A uintptr is a number, not a pointer; converting it back is safe only within the same expression where it was made.',
      'Never point past the end of an allocation, even if you never dereference it.',
      'Never reinterpret a smaller object as a larger type.',
      'unsafe code is excluded from Go\'s compatibility promise; isolate it so upgrades are easy to check.',
    ],
    misconceptions: [
      { myth: 'If the unsafe code passes the tests, it is correct.', reality: 'GC timing, stack moves and compiler changes can break invalid patterns months later; only following the documented rules is safe.' },
    ],
    models: ['invariants-first', 'boundaries-and-contracts'],
  },
}
