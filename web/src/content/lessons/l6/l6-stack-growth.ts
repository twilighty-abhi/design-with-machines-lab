import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l6a.ts'

const traceCode = `package main

import "fmt"

//go:noinline
func depth(n int) int {
	if n == 0 {
		return 0
	}
	return depth(n-1) + 1
}

func main() {
	x := 42
	p := &x
	d := depth(100_000)
	fmt.Println(d, *p)
}`

const X1 = '0xc000047f28'
const X2 = '0xc0003bff28'

export const lesson: Lesson = {
  id: 'l6-stack-growth',
  moduleId: 'l6-m02-stack-heap',
  title: 'How goroutine stacks grow',
  minutes: 12,
  objectives: [
    'Explain why goroutines can start with tiny stacks and still recurse deeply',
    'Describe stack growth by copying and why pointers into the stack are rewritten',
    'Know the default maximum stack size and what a stack overflow looks like',
    'Replace unbounded recursion with an explicit stack where depth is data-driven',
  ],
  skills: ['performance', 'concurrency'],
  intro: md(
    "An OS thread typically reserves a fixed stack of megabytes. If goroutines did the same, a server with 100,000 goroutines would need hundreds of gigabytes of address space. Go makes goroutines cheap by giving each one a **small stack that grows on demand**, starting at a few kilobytes.",
    "Growth works by **copying**: when a function needs more stack than is left, the runtime allocates a stack twice the size, copies the old one over, and fixes every pointer that pointed into the old stack. Your code never notices, except for a small, amortized cost, which is why deep recursion \"just works\" in Go up to a generous limit.",
  ),
  analogy: md(
    "A hermit crab outgrowing its shell moves into one twice as big, bringing everything with it. Anyone who had written down \"the crab is in shell #1\" would now be wrong, so the runtime is the friendly postman who updates every address card that pointed into the old shell. Cards pointing elsewhere (into the heap) don't need updating.",
  ),
  visual: {
    spec: {
      kind: 'exec',
      props: {
        title: 'A stack-allocated variable moves when the stack is copied',
        code: traceCode,
        steps: [
          {
            line: 14,
            note: '`x` is a local in `main`\'s frame on the main goroutine\'s stack.',
            frames: [{ func: 'main', vars: [{ name: 'x', type: 'int', value: '42', addr: X1, changed: true }] }],
          },
          {
            line: 15,
            note: '`p := &x` points into the stack. Escape analysis finds `p` never leaves `main`, so `x` stays on the stack.',
            frames: [{ func: 'main', vars: [
              { name: 'x', type: 'int', value: '42', addr: X1 },
              { name: 'p', type: '*int', value: X1, pointsTo: X1, changed: true },
            ] }],
          },
          {
            line: 10,
            note: 'Recursion pushes frame after frame. Each function prologue checks the stack pointer against a guard; when space runs out it calls `runtime.morestack`.',
            frames: [
              { func: 'main', vars: [{ name: 'x', type: 'int', value: '42', addr: X1 }, { name: 'p', type: '*int', value: X1, pointsTo: X1 }] },
              { func: 'depth(100000)', vars: [{ name: 'n', type: 'int', value: '100000' }] },
              { func: 'depth(99999)', vars: [{ name: 'n', type: 'int', value: '99999' }] },
              { func: '… thousands more', vars: [] },
            ],
          },
          {
            line: 10,
            note: 'The runtime allocates a stack twice as large, copies every frame, and **adjusts pointers into the stack**: `x` now has a new address and `p` was rewritten to match. This repeats each time the stack fills.',
            frames: [
              { func: 'main', vars: [{ name: 'x', type: 'int', value: '42', addr: X2, changed: true }, { name: 'p', type: '*int', value: X2, pointsTo: X2, changed: true }] },
              { func: 'depth(100000)', vars: [{ name: 'n', type: 'int', value: '100000' }] },
              { func: '… all frames copied', vars: [] },
            ],
          },
          {
            line: 17,
            note: 'Back in `main`, `*p` still reads 42. The program prints `100000 42`. A later GC may shrink the now mostly unused stack by half.',
            frames: [{ func: 'main', vars: [
              { name: 'x', type: 'int', value: '42', addr: X2 },
              { name: 'p', type: '*int', value: X2, pointsTo: X2 },
              { name: 'd', type: 'int', value: '100000', changed: true },
            ] }],
            output: '100000 42\n',
          },
        ],
      },
    },
    caption: md(
      "Addresses are illustrative, but the move is real: the example program below prints `x moved: true` after deep recursion. This is a **gc implementation detail**; the spec only promises that `p` keeps referring to `x`.",
    ),
  },
  internals: md(
    "### Spec guarantee",
    "None about stacks. The spec promises that a pointer keeps denoting its variable for as long as the variable is reachable, and that recursion works. How much depth you get is implementation-defined.",
    "### gc implementation detail: growth",
    "- Every non-leaf function (and leaf functions with large frames) starts with a **stack check** in its prologue: compare the stack pointer with the goroutine's guard. If there isn't room, call `runtime.morestack`, which calls `newstack`.\n- `newstack` allocates a new stack of **double** the size, copies the contents, and walks every frame using compiler-generated stack maps to adjust each pointer that points into the old stack. Then the old stack is freed.\n- This is why Go doesn't allow pointers into a stack to be stored where the runtime can't find them, and why `uintptr` values holding stack addresses go stale.\n- Before Go 1.3, Go used *segmented* stacks (linked chunks). Calls that repeatedly crossed a chunk boundary (the \"hot split\" problem) were slow; contiguous, copying stacks fixed that.",
    "### gc implementation detail: sizes and limits",
    "- Minimum stack: 2 KiB (`stackMin = 2048` in the runtime). Since Go 1.19 new goroutines may start with the **average stack size observed** at the last GC (GODEBUG `adaptivestackstart`, on by default), exposed as the runtime metric `/gc/stack/starting-size:bytes`.\n- Shrinking: during GC, a goroutine using less than a quarter of its stack gets its stack halved.\n- Maximum: 1 GB on 64-bit platforms (250 MB on 32-bit) by default, adjustable with `runtime/debug.SetMaxStack`. Exceeding it is a fatal error, not a recoverable panic.",
    "Recorded output of infinite recursion, Go 1.27.5, linux/amd64 (first lines):",
    fence(`runtime: goroutine stack exceeds 1000000000-byte limit
runtime: sp=0x1f25c2d60390 stack=[0x1f25c2d60000, 0x1f25e2d60000]
fatal error: stack overflow

runtime stack:
runtime.throw({0x47f5ed?, 0x52b701?})`, 'text'),
  ),
  deepDive: md(
    "### Costs",
    "Growth is amortized: doubling means total copy work is proportional to the final size, like `append`. But a goroutine that repeatedly grows deep, returns, gets shrunk by GC and grows again pays repeatedly; the adaptive starting size reduces that for workloads where most goroutines need similar depth.",
    "### Why cgo and syscalls are different",
    "C code can hold raw pointers into its stack that the Go runtime can't see or fix, so C code never runs on a goroutine's movable stack. cgo calls switch to the thread's system stack (the `g0` stack), which is one reason cgo calls cost more than Go calls.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"runtime/metrics"
	"unsafe"
)

//go:noinline
func depth(n int) int {
	var pad [64]byte // make each frame a bit bigger
	pad[0] = byte(n)
	if n == 0 {
		return int(pad[0])
	}
	return depth(n-1) + int(pad[0]&1)
}

func main() {
	x := 42
	p := &x
	before := uintptr(unsafe.Pointer(&x))

	fmt.Println("depth result:", depth(100_000))

	after := uintptr(unsafe.Pointer(&x))
	fmt.Println("x moved:", before != after)
	fmt.Println("p still finds x:", *p, p == &x)

	s := []metrics.Sample{{Name: "/gc/stack/starting-size:bytes"}}
	metrics.Read(s)
	fmt.Println("starting stack size >= 2048:", s[0].Value.Uint64() >= 2048)
}`,
    expectedOutput: `depth result: 50000
x moved: true
p still finds x: 42 true
starting stack size >= 2048: true`,
  },
  walkthrough: [
    { lines: [9, 17], text: "Each `depth` frame holds a 64-byte array plus bookkeeping; 100,000 of them need several megabytes, far beyond any starting stack, so the stack grows many times. (The result is 50000 because half the values of `n` are odd.)" },
    { lines: [20, 22], text: "`x` stays on the stack: `go build -gcflags=-m` reports no `moved to heap: x`. We record its address as a plain number, `uintptr`, which the runtime does *not* update." },
    { lines: [26, 28], text: "After the recursion, `&x` is different: the stack was copied. The real pointer `p` was adjusted during the copy, so it still finds `x`. The stale `uintptr` is exactly why the `unsafe` rules forbid keeping addresses in integers." },
    { lines: [30, 32], text: "`runtime/metrics` exposes the starting size for new goroutines. Its exact value depends on the adaptive heuristic, so the program only prints a comparison." },
  ],
  mistakes: [
    {
      title: 'Expecting to recover from a stack overflow',
      wrong: `defer func() {
	if r := recover(); r != nil {
		fmt.Println("recovered:", r)
	}
}()
infinite(0)`,
      right: `// Bound the depth yourself (or go iterative):
func walk(n *Node, depth int) error {
	if depth > maxDepth {
		return errTooDeep
	}
	...
}`,
      explanation: "Exceeding the max stack is `fatal error: stack overflow`, which kills the process; `recover` never sees it. Parsers and tree walkers over untrusted input must bound depth themselves.",
    },
    {
      title: 'Keeping a stack address in a uintptr',
      wrong: `addr := uintptr(unsafe.Pointer(&x))
deepRecursion()
y := *(*int)(unsafe.Pointer(addr)) // may read garbage`,
      right: `p := &x
deepRecursion()
y := *p // pointers are updated when the stack moves`,
      explanation: "The runtime rewrites real pointers into the stack when it copies it, but a `uintptr` is just an integer. This violates the `unsafe.Pointer` rules and `go vet` flags the conversion back (`possible misuse of unsafe.Pointer`).",
    },
    {
      title: 'Giving goroutines huge local arrays "to avoid the heap"',
      wrong: `go func() {
	var buf [1 << 20]byte // 1 MiB local
	...
}()`,
      right: `go func() {
	buf := make([]byte, 1<<20) // heap, or reuse a pooled buffer
	...
}()`,
      explanation: "The gc compiler moves explicitly declared locals larger than 128 KiB to the heap anyway (its current limit), and large arrays under that limit force big stack-growth copies. Reuse buffers rather than fighting placement.",
    },
  ],
  bestPractices: [
    "Write natural recursion for naturally bounded depth (balanced trees, small structures); use an explicit slice-based stack when depth is driven by input size.",
    "Bound recursion on untrusted input (JSON nesting, expression parsers) and return an error instead of overflowing.",
    "Don't fight stack placement with giant local arrays.",
    "Never keep stack addresses in `uintptr` variables; use real pointers.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'When a goroutine\'s stack grows in the gc runtime, what happens to pointers that point into the old stack?',
      options: [
        'They dangle; Go forbids pointers into stacks',
        'The runtime updates them while copying the stack, using stack maps',
        'Nothing; the stack is extended in place with a new linked segment',
        'They are converted to heap pointers by the GC',
      ],
      answer: 1,
      explanation: "Since Go 1.3 stacks are contiguous and grow by copying to a larger block. The compiler emits stack maps so the runtime knows where the pointers are, and it adjusts those pointing into the old stack.",
    },
    {
      kind: 'mcq',
      prompt: 'A JSON-like parser recurses once per nesting level, and an attacker sends 50 million `[` characters. What happens by default on 64-bit?',
      options: [
        'A recoverable panic: runtime error: stack overflow',
        'The stack grows until the 1 GB default limit, then the process dies with fatal error: stack overflow',
        'The runtime switches to heap-allocated frames automatically',
        'The goroutine is silently terminated and others keep running',
      ],
      answer: 1,
      explanation: "Exceeding the maximum stack (1 GB default on 64-bit, configurable with `debug.SetMaxStack`) is fatal for the whole process. Bound the depth or use an iterative algorithm.",
    },
    {
      kind: 'predict',
      prompt: 'What does this print?',
      code: `package main

import "fmt"

func sumTo(n int) int {
	if n == 0 {
		return 0
	}
	return n + sumTo(n-1)
}

func main() {
	done := make(chan int)
	go func() { done <- sumTo(200_000) }()
	fmt.Println(<-done)
}`,
      answer: '20000100000',
      explanation: "The goroutine starts with a small stack and grows it by copying as the 200,000 frames are pushed, all transparently. The sum 1..200000 is 200000·200001/2 = 20000100000.",
    },
  ],
  exercises: [
    {
      id: 'l6-stack-growth-ex1',
      title: 'Walk a long list without deep recursion',
      kind: 'debug',
      difficulty: 'medium',
      prompt: md(
        "`Sum` adds the values of a linked list recursively, one stack frame per node. That's fine for short lists, but the test sets a small maximum stack with `debug.SetMaxStack(256 << 10)` (256 KiB) and sums a list of 200,000 nodes, so the recursive version dies with `fatal error: stack overflow`.",
        "Rewrite `Sum` so its stack use doesn't depend on the list length.",
      ),
      starter: `package main

import "fmt"

type Node struct {
	Val  int
	Next *Node
}

// Sum returns the sum of all values in the list starting at n.
func Sum(n *Node) int {
	if n == nil {
		return 0
	}
	return n.Val + Sum(n.Next)
}

func main() {
	var head *Node
	for i := 1; i <= 5; i++ {
		head = &Node{Val: i, Next: head}
	}
	fmt.Println(Sum(head))
}`,
      solution: `package main

import "fmt"

type Node struct {
	Val  int
	Next *Node
}

// Sum returns the sum of all values in the list starting at n.
func Sum(n *Node) int {
	total := 0
	for ; n != nil; n = n.Next {
		total += n.Val
	}
	return total
}

func main() {
	var head *Node
	for i := 1; i <= 5; i++ {
		head = &Node{Val: i, Next: head}
	}
	fmt.Println(Sum(head))
}`,
      hints: [
        "A list is linear: you don't need the call stack to remember where you came from.",
        "Use a `for` loop that advances `n = n.Next` and accumulates into a local `total`.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"runtime/debug"
	"testing"
)

func TestSumShort(t *testing.T) {
	var head *Node
	for i := 1; i <= 5; i++ {
		head = &Node{Val: i, Next: head}
	}
	if got := Sum(head); got != 15 {
		t.Fatalf("Sum = %d, want 15", got)
	}
	if Sum(nil) != 0 {
		t.Fatal("Sum(nil) should be 0")
	}
}

func TestSumLongWithSmallStack(t *testing.T) {
	old := debug.SetMaxStack(256 << 10)
	defer debug.SetMaxStack(old)
	var head *Node
	for range 200_000 {
		head = &Node{Val: 1, Next: head}
	}
	if got := Sum(head); got != 200_000 {
		t.Fatalf("Sum = %d, want 200000", got)
	}
}`,
      },
      expectedOutputDescription: 'Both tests pass (the starter crashes with `fatal error: stack overflow`).',
    },
  ],
  summary: [
    'Goroutines start with small stacks (2 KiB minimum, adaptively larger since Go 1.19) and grow on demand.',
    'Growth allocates a stack twice as large, copies it, and adjusts every pointer into the old stack.',
    'GC halves stacks that use less than a quarter of their space.',
    'The default max is 1 GB on 64-bit; overflow is a fatal error, not a panic.',
    'All of this is gc implementation detail; the spec only guarantees pointers stay valid.',
  ],
  furtherReading: [
    { title: 'Go 1.3 release notes: stack changes', url: 'https://go.dev/doc/go1.3#stacks', kind: 'official' },
    { title: 'runtime/debug.SetMaxStack', url: 'https://pkg.go.dev/runtime/debug#SetMaxStack', kind: 'package' },
    { title: 'runtime/metrics: supported metrics', url: 'https://pkg.go.dev/runtime/metrics#hdr-Supported_metrics', kind: 'package' },
  ],
  glossary: ['goroutine-stack', 'call-stack', 'recursion', 'preemption'],
  thinking: {
    model: 'Each goroutine starts with a small stack that the runtime grows by copying it to a bigger block and fixing up every pointer into it. Stacks are cheap to start and can grow very large, but not without limit, and every byte of address on a stack can move.',
    questions: [
      'How deep can this recursion go, and is the depth controlled by me or by the input?',
      'How much stack does each frame use (large local arrays make frames big)?',
      'Does any code hold a stack address somewhere the runtime cannot see and fix up, such as a uintptr?',
      'What happens to the process if the stack limit is hit?',
    ],
    approach: [
      'Estimate maximum depth times frame size for the worst input you accept.',
      'If depth depends on untrusted or unbounded data (a long list, a deep tree, nested JSON), replace recursion with a loop and an explicit slice-based stack.',
      'Keep large buffers out of frames on deep paths; allocate them once and pass them down.',
      'Test with a pathological input (a million-node list) to confirm there is no overflow.',
    ],
    rulesOfThumb: [
      'Recursion is fine when depth is logarithmic or small by construction; it is a risk when depth equals input size.',
      'A stack overflow is a fatal error, not a panic: recover cannot catch it, so prevention is the only defence.',
      'Never keep a stack address in a uintptr; after the stack moves it points at freed memory.',
      'Lots of goroutines are cheap because stacks start small; the cost appears when each one grows big.',
    ],
    misconceptions: [
      { myth: 'Big local arrays are a free way to avoid heap allocation.', reality: 'They make the stack grow and get copied, and very large ones are moved to the heap anyway.' },
    ],
    models: ['what-if-it-fails', 'run-it-in-your-head'],
  },
}
