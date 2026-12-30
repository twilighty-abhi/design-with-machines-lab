import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l6a.ts'

const traceCode = `package main

import "fmt"

type Point struct{ X, Y int }

//go:noinline
func sumLocal(n int) int {
	p := Point{X: n, Y: n * 2}
	return p.X + p.Y
}

//go:noinline
func newPoint(n int) *Point {
	return &Point{X: n, Y: n * 2}
}

func main() {
	s := sumLocal(3)
	p := newPoint(3)
	fmt.Println(s, *p)
}`

const P = 'pt1'

export const lesson: Lesson = {
  id: 'l6-stack-heap-basics',
  moduleId: 'l6-m02-stack-heap',
  title: 'Stacks, heaps and Go’s growable stacks',
  minutes: 16,
  objectives: [
    'Separate what the spec says about variable lifetime from how the gc toolchain places variables',
    'Explain why a stack allocation is nearly free and a heap allocation costs allocator and GC work',
    'Explain why returning a pointer to a local variable is safe in Go',
    'Count allocations of a function with testing.AllocsPerRun',
  ],
  skills: ['performance'],
  intro: md(
    "The Go spec never uses the words *stack* or *heap*. It only says a variable lives as long as it is reachable. That is why `return &local` is safe in Go while it is a classic bug in C: the language guarantees the variable survives as long as someone can reach it.",
    "The gc toolchain implements that guarantee with two kinds of memory. Each goroutine has its own **stack**, a contiguous block holding the frames of the functions it is running; a frame is reclaimed for free when its function returns. Everything that might outlive its frame, or whose size isn't known at compile time, goes on the **heap**, which is shared by all goroutines and reclaimed by the garbage collector.",
    "Where a variable lives doesn't change what your program computes. It changes what it costs: heap allocations take allocator time, add work for the GC, and spread data around memory. This module and the next teach you to see and control that placement; the GC modules then explain the cost on the other side.",
  ),
  analogy: md(
    "A goroutine's stack is a notepad on your desk: you write on the next free line, and when a task is done you tear off its pages in one motion. The heap is a shared warehouse: putting something there means finding a shelf, labeling it, and later someone (the GC) walks the aisles to find what nobody needs any more. Notepad pages are cheap but vanish when you finish; warehouse shelves cost more but stay as long as anyone holds a ticket for them.",
  ),
  visual: {
    spec: {
      kind: 'exec',
      props: {
        title: 'A value that dies with its frame vs a value that outlives it',
        code: traceCode,
        steps: [
          {
            line: 19,
            note: '`main` starts with an empty frame on the main goroutine\'s stack.',
            frames: [{ func: 'main', vars: [] }],
          },
          {
            line: 9,
            note: '`sumLocal(3)` pushes a frame. `p` is a `Point` **in that frame**: no allocator call, just stack space reserved by the function prologue.',
            frames: [
              { func: 'main', vars: [] },
              { func: 'sumLocal', vars: [{ name: 'n', type: 'int', value: '3' }, { name: 'p', type: 'Point', value: '{3 6}', addr: '0xc000066f18', changed: true }] },
            ],
          },
          {
            line: 19,
            note: 'The function returns 9 and its whole frame, including `p`, is discarded by moving the stack pointer. Nothing for the GC to do.',
            frames: [{ func: 'main', vars: [{ name: 's', type: 'int', value: '9', changed: true }] }],
          },
          {
            line: 15,
            note: '`newPoint` returns `&Point{...}`. The `Point` must outlive this frame, and escape analysis reports `&Point{...} escapes to heap`, so it is allocated on the **heap**.',
            frames: [
              { func: 'main', vars: [{ name: 's', type: 'int', value: '9' }] },
              { func: 'newPoint', vars: [{ name: 'n', type: 'int', value: '3' }] },
            ],
            heap: [{ id: P, label: 'Point', fields: [{ name: 'X', type: 'int', value: '3', changed: true }, { name: 'Y', type: 'int', value: '6', changed: true }] }],
          },
          {
            line: 20,
            note: '`newPoint`\'s frame is gone; the heap `Point` is still reachable through `p`. This is why returning a pointer to a local is safe.',
            frames: [{ func: 'main', vars: [{ name: 's', type: 'int', value: '9' }, { name: 'p', type: '*Point', value: '0xc000012100', pointsTo: P, changed: true }] }],
            heap: [{ id: P, label: 'Point', fields: [{ name: 'X', type: 'int', value: '3' }, { name: 'Y', type: 'int', value: '6' }] }],
          },
          {
            line: 21,
            note: 'Prints `9 {3 6}`. When `main` drops `p`, the `Point` becomes unreachable and a later GC cycle frees it.',
            frames: [{ func: 'main', vars: [{ name: 's', type: 'int', value: '9' }, { name: 'p', type: '*Point', value: '0xc000012100', pointsTo: P }] }],
            heap: [{ id: P, label: 'Point', fields: [{ name: 'X', type: 'int', value: '3' }, { name: 'Y', type: 'int', value: '6' }] }],
            output: '9 {3 6}\n',
          },
        ],
      },
    },
    caption: md(
      "Addresses are illustrative. The `//go:noinline` directives keep this trace faithful to what the compiler does: without them, both functions would be inlined into `main` and the `Point` would not need the heap at all (the next module shows how inlining changes escape decisions).",
    ),
  },
  internals: md(
    "### Spec guarantee",
    "Variables have unlimited lifetime as long as they are reachable. `&x`, `new(T)` and composite literals create variables; the spec doesn't say where. So `return &Point{}` is always correct; only its cost depends on the implementation.",
    "### gc implementation detail: stacks",
    "- Every goroutine gets its own stack, allocated by the runtime. A new goroutine starts small (2 KiB minimum on most platforms; since Go 1.19 the runtime may start new goroutines with the *average* stack size it observed during the last GC) and grows as needed (next lesson).\n- Each function call reserves a frame by moving the stack pointer. Locals whose address doesn't escape live in the frame. Allocation and deallocation cost essentially nothing, and the data is hot in the CPU cache.\n- The GC still *scans* stacks, because stack variables can point into the heap; stacks are GC roots.",
    "### gc implementation detail: the heap",
    "- A heap allocation is a call into the runtime allocator (`runtime.mallocgc` and friends): pick a size class, take a slot from a per-P cache, zero it, and record whether it contains pointers. Typically tens of nanoseconds for small objects.\n- Every heap byte allocated brings the next GC cycle closer, and every live heap object with pointers must be scanned during marking. Allocation rate is the main driver of GC cost.\n- The compiler decides placement with **escape analysis**: a variable goes on the heap if the compiler can't prove it is unreachable after its function returns, or if it is too large or its size is not a compile-time constant (for example `make([]byte, n)` with variable `n`).",
    "### Measuring it",
    "`testing.AllocsPerRun(runs, f)` (usable outside tests too) runs `f` and returns the average number of heap allocations per run, measured from runtime counters. `go test -benchmem` reports the same figure for benchmarks as `allocs/op`. The compiler's own explanation comes from `go build -gcflags=-m`, recorded here with Go 1.27.5 for the example program (excerpt):",
    fence(`./main.go:20:9: &Point{...} escapes to heap
./main.go:28:37: func literal does not escape
./main.go:31:39: func literal does not escape`, 'text'),
    "`sumLocal`'s `Point` doesn't appear because it is a plain local that never had its address taken.",
  ),
  deepDive: md(
    "### Why not put everything on the stack?",
    "A stack frame disappears on return, so anything referenced after the return can't live there: returned pointers, values stored in globals, in heap objects, in channels, or captured by a goroutine's closure. Values whose size is only known at run time can't be laid out in a fixed-size frame either. And stacks are per-goroutine, so data shared between goroutines generally has to be on the heap.",
    "### Why not put everything on the heap?",
    "Some languages effectively do, and rely on a generational GC to make short-lived objects cheap. Go's collector is non-generational and non-moving (see the GC modules), so Go instead tries hard to avoid creating short-lived heap objects in the first place, via escape analysis and inlining. That combination is a deliberate design trade-off: value types and stack allocation keep GC pressure low without a moving collector.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"testing"
)

type Point struct{ X, Y int }

var sink *Point

//go:noinline
func sumLocal(n int) int {
	p := Point{X: n, Y: n * 2} // stays in this frame
	return p.X + p.Y
}

//go:noinline
func newPoint(n int) *Point {
	return &Point{X: n, Y: n * 2} // outlives the frame
}

func main() {
	fmt.Println(sumLocal(3))
	p := newPoint(3)
	fmt.Println(*p)

	local := testing.AllocsPerRun(100, func() {
		_ = sumLocal(7)
	})
	escaped := testing.AllocsPerRun(100, func() {
		sink = newPoint(7)
	})
	fmt.Println("allocs per call, sumLocal:", local)
	fmt.Println("allocs per call, newPoint:", escaped)
}`,
    expectedOutput: `9
{3 6}
allocs per call, sumLocal: 0
allocs per call, newPoint: 1`,
  },
  walkthrough: [
    { lines: [12, 16], text: "`p` never has its address taken and is gone when `sumLocal` returns: a pure stack value. `//go:noinline` keeps the function a real call so the measurement isn't distorted by inlining." },
    { lines: [18, 21], text: "Returning `&Point{...}` is safe. Because the pointer outlives the frame, the compiler heap-allocates the `Point`." },
    { lines: [28, 33], text: "`testing.AllocsPerRun` runs each closure 100 times (plus a warm-up) and reports the average heap allocations per run. Assigning to the package-level `sink` guarantees the result is really used, so it can't be optimized away." },
    { lines: [34, 35], text: "Exactly 0 and 1. Allocation *counts* are deterministic for a given compiler; allocation *times* are not, which is why tests assert counts." },
  ],
  mistakes: [
    {
      title: 'Avoiding "return &local" out of C habits',
      wrong: `func NewServer(addr string, s *Server) {
	// caller must pass in storage, "to avoid dangling pointers"
	s.addr = addr
}`,
      right: `func NewServer(addr string) *Server {
	return &Server{addr: addr}
}`,
      explanation: "In Go there are no dangling pointers to locals; the variable lives as long as it is reachable. Constructors returning `&T{...}` are idiomatic. Caller-provided storage is a legitimate optimization only after profiling shows the allocation matters.",
    },
    {
      title: 'Assuming new(T) means heap and var x T means stack',
      wrong: `p := new(Point) // "this is a heap allocation"
var q Point      // "this is on the stack"
sink = &q`,
      right: `// Placement is decided by escape analysis, not syntax:
p := new(Point) // stays on the stack if p doesn't escape
var q Point
sink = &q       // q escapes: moved to heap`,
      explanation: "`new`, `&T{}` and `var` all create a variable; the compiler decides where it lives based on how it is used. Read `-gcflags=-m` output instead of guessing from syntax.",
    },
    {
      title: 'Measuring allocations with timing alone',
      wrong: `start := time.Now()
f()
fmt.Println(time.Since(start)) // "it's fast, so it doesn't allocate"`,
      right: `n := testing.AllocsPerRun(1000, f)
fmt.Println(n) // allocations per call, deterministic`,
      explanation: "A single timing is noisy and says nothing about GC pressure, which shows up later as GC cycles. Count allocations with `AllocsPerRun` or `-benchmem`, and time with proper benchmarks.",
    },
  ],
  bestPractices: [
    "Write the clear code first (`return &T{...}` is fine); optimize placement only where profiles show allocation cost.",
    "Treat stack vs heap as a gc implementation detail: never rely on it for correctness.",
    "Use `testing.AllocsPerRun` or `-benchmem` to assert allocation counts in tests for hot paths.",
    "Prefer values over pointers for small, short-lived data; they tend to stay on the stack and need no GC scanning.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'What does the **Go spec** say about where a local variable is stored?',
      options: [
        'Locals are always on the stack; new(T) is always on the heap',
        'Nothing: a variable lives as long as it is reachable, and storage location is an implementation detail',
        'Locals whose address is taken are on the heap',
        'The programmer chooses with the stack and heap keywords',
      ],
      answer: 1,
      explanation: "The spec only guarantees lifetime-by-reachability. Stack vs heap is decided by the gc compiler's escape analysis and can change between releases.",
    },
    {
      kind: 'predict',
      prompt: 'What does this print? (Allocation counts are deterministic here.)',
      code: `package main

import (
	"fmt"
	"testing"
)

var sink []int

//go:noinline
func fixed() int {
	var a [8]int
	for i := range a {
		a[i] = i
	}
	return a[7]
}

//go:noinline
func dynamic(n int) {
	sink = make([]int, n)
}

func main() {
	fmt.Println(testing.AllocsPerRun(50, func() { fixed() }))
	fmt.Println(testing.AllocsPerRun(50, func() { dynamic(8) }))
}`,
      answer: '0\n1',
      explanation: "The array has a fixed size and never escapes, so it lives in `fixed`'s frame: 0 allocations. `make([]int, n)` stored in a global must outlive the call and also has a size unknown at compile time: 1 heap allocation per call.",
    },
    {
      kind: 'mcq',
      prompt: 'Why is a heap allocation more expensive than a stack allocation in the gc runtime?',
      options: [
        'Heap memory is slower RAM than stack memory',
        'It calls the allocator and creates work for the garbage collector, while a stack frame is reclaimed by moving the stack pointer',
        'Heap allocations require a system call each time',
        'The heap is locked by a global mutex on every allocation',
      ],
      answer: 1,
      explanation: "Both are ordinary memory. The cost is the allocator path (size class, per-P cache, zeroing) plus GC: allocation drives how often GC runs, and live objects must be scanned. Most small allocations need neither a system call nor a global lock thanks to per-P caches.",
    },
  ],
  exercises: [
    {
      id: 'l6-stack-heap-basics-ex1',
      title: 'Return a value, not a pointer',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "`Midpoint` currently doesn't exist. Write `Midpoint(a, b Point) Point` returning the point halfway between `a` and `b` (integer division).",
        "Because it returns a small value instead of a pointer, a call should cause **zero heap allocations**. The test checks the result and uses `testing.AllocsPerRun` to assert 0 allocations.",
      ),
      starter: `package main

import "fmt"

type Point struct{ X, Y int }

// Midpoint returns the point halfway between a and b.
func Midpoint(a, b Point) Point {
	// TODO
	return Point{}
}

func main() {
	fmt.Println(Midpoint(Point{0, 0}, Point{4, 6}))
}`,
      solution: `package main

import "fmt"

type Point struct{ X, Y int }

// Midpoint returns the point halfway between a and b.
func Midpoint(a, b Point) Point {
	return Point{X: (a.X + b.X) / 2, Y: (a.Y + b.Y) / 2}
}

func main() {
	fmt.Println(Midpoint(Point{0, 0}, Point{4, 6}))
}`,
      hints: [
        "Average each coordinate: `(a.X + b.X) / 2`.",
        "Return a `Point` value; a 16-byte struct is returned in registers or the caller's frame, with no heap involved.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import "testing"

var sinkPoint Point

func TestMidpoint(t *testing.T) {
	cases := []struct{ a, b, want Point }{
		{Point{0, 0}, Point{4, 6}, Point{2, 3}},
		{Point{-2, 10}, Point{2, 0}, Point{0, 5}},
		{Point{1, 1}, Point{1, 1}, Point{1, 1}},
	}
	for _, c := range cases {
		if got := Midpoint(c.a, c.b); got != c.want {
			t.Errorf("Midpoint(%v, %v) = %v, want %v", c.a, c.b, got, c.want)
		}
	}
}

func TestMidpointAllocs(t *testing.T) {
	a, b := Point{1, 2}, Point{3, 4}
	n := testing.AllocsPerRun(100, func() { sinkPoint = Midpoint(a, b) })
	if n != 0 {
		t.Fatalf("Midpoint allocates %v times per call, want 0", n)
	}
}`,
      },
      expectedOutputDescription: 'Both tests pass.',
    },
  ],
  summary: [
    'The spec guarantees lifetime by reachability; stack vs heap is a gc implementation detail.',
    'Each goroutine has its own growable stack; frames are reclaimed for free on return.',
    'Heap allocations cost allocator time and GC work (more frequent cycles, more scanning).',
    'Returning a pointer to a local is safe; the compiler heap-allocates when needed.',
    'Count allocations with testing.AllocsPerRun or -benchmem; ask the compiler why with -gcflags=-m.',
  ],
  furtherReading: [
    { title: 'Go FAQ: Stack or heap?', url: 'https://go.dev/doc/faq#stack_or_heap', kind: 'official' },
    { title: 'A Guide to the Go Garbage Collector', url: 'https://go.dev/doc/gc-guide', kind: 'official' },
    { title: 'testing.AllocsPerRun', url: 'https://pkg.go.dev/testing#AllocsPerRun', kind: 'package' },
  ],
  glossary: ['stack-allocation', 'heap-allocation', 'goroutine-stack', 'escape-analysis', 'allocation'],
  thinking: {
    model: 'The spec only promises that a variable lives as long as something can reach it. Where it lives is the compiler\'s choice: on the goroutine\'s stack if it provably dies with the call, on the heap otherwise, where the garbage collector must later find and free it.',
    questions: [
      'Can anything still reference this variable after the function returns?',
      'Is this question about language semantics (always safe) or about performance (stack versus heap)?',
      'Does this function run often enough that its allocations matter?',
      'How many allocations does it make per call, measured rather than guessed?',
    ],
    approach: [
      'Write the code for clarity first; returning a pointer to a local is always correct in Go.',
      'If the function is hot, measure allocations per call with testing.AllocsPerRun or -benchmem.',
      'If the count is higher than expected, ask which values outlive the call and why.',
      'Try returning values instead of pointers, or letting the caller supply the destination, and measure again.',
    ],
    rulesOfThumb: [
      'Allocation sites, not syntax, decide cost: new(T), &T{} and var x T can each end up on either the stack or the heap.',
      'Small values returned by value are usually cheaper than pointers to them.',
      'Heap allocation costs twice: once in the allocator, and again as GC work proportional to what stays live.',
      'Do not reshape code for the stack until a profile says that function\'s allocations matter.',
    ],
    misconceptions: [
      { myth: 'Returning &local is a dangling pointer bug, as in C.', reality: 'In Go the compiler moves that variable to the heap; it is safe by definition.' },
    ],
    models: ['measure-before-optimizing', 'run-it-in-your-head'],
  },
}
