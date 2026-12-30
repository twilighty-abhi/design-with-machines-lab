import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l6a.ts'

export const lesson: Lesson = {
  id: 'l6-gc-reachability',
  moduleId: 'l6-m04-garbage-collection',
  title: 'Reachability and the mark-sweep cycle',
  minutes: 16,
  objectives: [
    'Define garbage as unreachable memory and list the GC roots in a Go program',
    'Trace tri-color marking (white, grey, black) and the sweep that follows',
    'Explain why cycles are collected by a tracing GC',
    'Describe Go\'s collector: concurrent, non-moving, non-generational mark-sweep with a write barrier',
  ],
  skills: ['performance'],
  intro: md(
    "Go frees heap memory automatically with a **tracing garbage collector**. It doesn't count references and it doesn't track scopes. It asks one question: starting from the **roots**, which objects can the program still reach by following pointers? Everything reachable is kept; everything else is garbage and its memory is reused.",
    "The roots are the places the running program can read pointers from directly: **global variables**, the **stacks** of all goroutines (only the slots that are still live), and registers. From there the GC follows every pointer field, slice, map, interface and closure. Because reachability is the only criterion, data structures that point at each other in a cycle are collected as soon as no root reaches them, which reference counting can't do on its own.",
    "This lesson builds that model; the next two cover tuning (`GOGC`, `GOMEMLIMIT`) and memory that never becomes garbage because something keeps reaching it.",
  ),
  analogy: md(
    "A museum at closing time. Guards start at the entrances (roots) and walk every corridor (pointer) they can reach, putting a sticker on every room they visit. Rooms with a sticker stay open tomorrow; rooms nobody could walk to are cleared out, even if those rooms have doors to each other (a cycle). A room you *could* reach but never will visit again still gets a sticker: reachability, not usefulness, is the rule.",
  ),
  visual: {
    spec: { kind: 'gc', props: { preset: 'basic' } },
    caption: md(
      "A **conceptual model** of Go's mark-sweep collector. Roots (a global and a stack) point into the heap. Step through marking: white = not yet seen, grey = reached but its pointers not yet scanned, black = scanned. When no grey objects remain, every white object is unreachable and the sweep frees it. The real collector does this concurrently with your program and per memory span, not per drawing.",
    ),
  },
  moreVisuals: [
    {
      spec: { kind: 'gc', props: { preset: 'cycle' } },
      caption: md("Two objects that point at each other but are unreachable from any root stay white through marking and are swept together. A tracing collector handles cycles for free."),
    },
  ],
  internals: md(
    "### Spec guarantee",
    "The spec says nothing about garbage collection beyond lifetimes: a variable lives while it is reachable. Whether, when and how unreachable memory is reclaimed is up to the implementation.",
    "### gc implementation detail: the collector",
    "- **Mark-sweep, tri-color.** Objects start white. Roots are shaded grey. Workers repeatedly take a grey object, shade every white object it points to grey, then mark it black. When no grey objects remain, black = reachable, white = garbage.\n- **Concurrent.** Marking runs alongside your goroutines, using about 25% of `GOMAXPROCS` worth of CPU in dedicated background workers, plus *assists* from goroutines that allocate fast (next module). Stop-the-world pauses are short: one to start a cycle (enable the write barrier) and one to finish marking, typically tens to hundreds of microseconds.\n- **Write barrier.** While marking runs, your code keeps moving pointers. If it stored a pointer to a white object into an already-black object and deleted the last grey path to it, the object would wrongly be freed. A **write barrier** (extra code on pointer writes, active only during marking) shades the relevant pointers so the tri-color invariant holds.\n- **Sweep.** After marking, spans are swept lazily: before a span is reused for allocation, and by a background sweeper. Freed slots go back to the allocator; the GC never compacts.\n- **Non-moving and non-generational.** Go doesn't move objects (so pointers stay stable, which matters for cgo and `unsafe`) and doesn't split the heap into young and old generations. Escape analysis keeps many short-lived values off the heap instead.\n- **Precise roots.** The compiler emits stack maps saying which stack slots hold *live* pointers at each safe point. A local variable that is still in scope but never used again is not a root.",
    "### What it costs",
    "GC CPU cost scales with the amount of **live** heap that must be scanned (and the number of pointers in it), and GC frequency scales with the **allocation rate**. Garbage itself is nearly free to collect: the sweep just marks slots as reusable.",
  ),
  deepDive: md(
    "### Why the write barrier is needed, concretely",
    fence(`// Marking is in progress: A is black (scanned), B is grey, C is white.
// A -> nothing, B -> C
a.child = b.child // A now points at C (black -> white)
b.child = nil     // the only grey path to C is gone`),
    "Without intervention, marking finishes with C still white and frees it while `a.child` points at it. Go's hybrid write barrier (a combination of Yuasa-style deletion and Dijkstra-style insertion barriers, introduced in Go 1.8) shades pointers on such writes so C gets marked. This is also why stacks don't need to be re-scanned at the end of a cycle.",
    "### runtime.GC()",
    "`runtime.GC()` runs a full collection and blocks the caller until it completes. It's useful in tests and demos (like the example below) to get a deterministic snapshot. In production code it is almost always a mistake: the pacer already schedules cycles, and forcing them just burns CPU.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"runtime"
)

type Node struct {
	next    *Node
	payload [1 << 20]byte // 1 MiB
}

var registry []*Node // a global: a GC root

// liveMiB runs a full GC and reports live heap in MiB.
func liveMiB() uint64 {
	runtime.GC()
	var m runtime.MemStats
	runtime.ReadMemStats(&m)
	return m.HeapAlloc >> 20
}

func main() {
	base := liveMiB()

	// 8 MiB reachable from a global.
	for range 8 {
		registry = append(registry, &Node{})
	}
	fmt.Println("global holds 8 MiB:", liveMiB()-base >= 8)

	// A 2-node cycle reachable only from a local variable.
	a := &Node{}
	b := &Node{next: a}
	a.next = b
	fmt.Println("cycle reachable:", liveMiB()-base >= 10)
	runtime.KeepAlive(a) // a is a live root up to here

	// a is never used again, so the cycle a->b->a is garbage now,
	// even though the variables are still in scope.
	fmt.Println("cycle collected:", liveMiB()-base < 10)

	// Drop the global's references too.
	registry = nil
	fmt.Println("all collected:", liveMiB()-base < 2)
}`,
    expectedOutput: `global holds 8 MiB: true
cycle reachable: true
cycle collected: true
all collected: true`,
  },
  walkthrough: [
    { lines: [15, 21], text: "`runtime.GC()` forces a complete cycle and waits for it; `HeapAlloc` then counts only reachable objects (plus anything allocated since). Exact byte counts vary, so the program prints comparisons." },
    { lines: [26, 30], text: "Eight 1 MiB nodes appended to a package-level slice. Globals are roots, so all 8 MiB survive the GC." },
    { lines: [32, 37], text: "`a` and `b` point at each other. While `a` is live on `main`'s stack, the whole cycle is reachable. `runtime.KeepAlive(a)` marks the point up to which `a` must be kept alive." },
    { lines: [39, 41], text: "After `KeepAlive`, `main` never reads `a` or `b` again, so the compiler's stack map no longer lists them as roots. The cycle is unreachable and collected, although both variables are still in scope. (Without the `KeepAlive`, it could be collected even before the previous print. That's precise liveness, a gc implementation detail.)" },
    { lines: [43, 45], text: "Setting `registry = nil` removes the last path to the eight nodes; the next cycle frees them." },
  ],
  mistakes: [
    {
      title: 'Expecting memory to be freed when a variable goes out of scope',
      wrong: `func handle() {
	buf := make([]byte, 64<<20)
	use(buf)
} // "64 MiB is freed here"`,
      right: `// buf becomes unreachable after its last use; the memory is
// reclaimed by a later GC cycle, whose timing is decided by GOGC.`,
      explanation: "Go has no deterministic destruction. Unreachable memory is reclaimed during the next cycle's sweep, which may be much later. If you need prompt release of a non-memory resource (files, locks), use `defer Close()`, not the GC.",
    },
    {
      title: 'Calling runtime.GC() to "help" the collector',
      wrong: `for _, batch := range batches {
	process(batch)
	runtime.GC() // "free memory between batches"
}`,
      right: `for _, batch := range batches {
	process(batch)
}
// Tune with GOGC / GOMEMLIMIT if memory is too high.`,
      explanation: "A forced GC is a full, blocking cycle that marks the entire live heap each time. It costs a lot of CPU and rarely lowers peak memory. Use the tuning knobs from the next lesson instead.",
    },
    {
      title: 'Assuming cycles leak in Go',
      wrong: `// "parent and child point at each other, so I must
// break the cycle manually or it will never be freed"
child.parent = nil`,
      right: `// Nothing to do: once no root reaches either object,
// both are collected together.`,
      explanation: "That's true for reference counting (Swift, CPython's refcounts, `Rc` in Rust), not for a tracing GC. Breaking cycles by hand adds code without freeing anything sooner.",
    },
  ],
  bestPractices: [
    "Think in terms of reachability: memory is retained exactly as long as some root can reach it.",
    "Release non-memory resources explicitly with `defer`; never rely on the GC for them.",
    "Don't call `runtime.GC()` in production paths; use it only in tests, benchmarks and demos.",
    "Reduce GC cost by allocating less and by keeping long-lived data compact and low in pointers.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'Which of these is **not** a GC root in a running Go program?',
      options: [
        'A package-level variable holding a pointer',
        'A live pointer variable on some goroutine\'s stack',
        'A heap object that points to itself and nothing else points to',
        'A pointer held in a register by a running goroutine',
      ],
      answer: 2,
      explanation: "Roots are globals, live stack slots and registers. A heap object is only reachable if a path from a root leads to it; a self-referencing object with no incoming path is garbage.",
    },
    {
      kind: 'mcq',
      prompt: 'During concurrent marking, why does Go enable a write barrier?',
      options: [
        'To stop goroutines from writing to the heap while the GC runs',
        'To make pointer writes atomic',
        'So that pointer writes by the program can\'t hide a reachable object from the marker',
        'To count references for reference counting',
      ],
      answer: 2,
      explanation: "The program keeps mutating pointers while marking proceeds. Without a barrier it could move the only reference to a white object into an already-scanned (black) object, and the object would be freed while still reachable.",
    },
    {
      kind: 'mcq',
      prompt: 'Which statement about Go\'s collector (gc runtime, Go 1.27) is accurate?',
      options: [
        'It is a generational, compacting collector like the JVM\'s default',
        'It is concurrent, non-moving and non-generational mark-sweep, with short stop-the-world phases',
        'It uses reference counting with a backup cycle collector',
        'It stops all goroutines for the entire mark phase',
      ],
      answer: 1,
      explanation: "Go uses concurrent tri-color mark-sweep with a write barrier, doesn't move objects, and has no generations. Stop-the-world pauses happen only at the start and end of marking.",
    },
  ],
  exercises: [
    {
      id: 'l6-gc-reachability-ex1',
      title: 'Find the garbage',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Model a heap as a map from object id to the ids it points to. Implement `Garbage(h Heap, roots []string) []string`, returning the ids that are **not reachable** from any root, sorted.",
        "Use the tri-color idea: a grey worklist starting with the roots; pop an object, shade each white child grey, repeat until the worklist is empty. Everything never shaded is garbage. Cycles must not loop forever.",
      ),
      starter: `package main

import (
	"fmt"
	"slices"
)

// Heap maps each object id to the ids it points to.
type Heap map[string][]string

// Garbage returns the sorted ids of objects unreachable from roots.
func Garbage(h Heap, roots []string) []string {
	var garbage []string
	// TODO: mark everything reachable from roots, then collect the rest.
	slices.Sort(garbage)
	return garbage
}

func main() {
	h := Heap{
		"A": {"B"}, "B": {"C"}, "C": nil,
		"D": {"E"}, "E": {"D"}, // unreachable cycle
	}
	fmt.Println(Garbage(h, []string{"A"}))
}`,
      solution: `package main

import (
	"fmt"
	"slices"
)

// Heap maps each object id to the ids it points to.
type Heap map[string][]string

// Garbage returns the sorted ids of objects unreachable from roots.
func Garbage(h Heap, roots []string) []string {
	marked := map[string]bool{}
	grey := []string{}
	for _, r := range roots {
		if !marked[r] {
			marked[r] = true
			grey = append(grey, r)
		}
	}
	for len(grey) > 0 {
		obj := grey[len(grey)-1]
		grey = grey[:len(grey)-1]
		for _, child := range h[obj] {
			if !marked[child] {
				marked[child] = true
				grey = append(grey, child)
			}
		}
	}
	var garbage []string
	for id := range h {
		if !marked[id] {
			garbage = append(garbage, id)
		}
	}
	slices.Sort(garbage)
	return garbage
}

func main() {
	h := Heap{
		"A": {"B"}, "B": {"C"}, "C": nil,
		"D": {"E"}, "E": {"D"}, // unreachable cycle
	}
	fmt.Println(Garbage(h, []string{"A"}))
}`,
      hints: [
        "Keep a `marked` set (grey or black) and a `grey` slice used as a stack.",
        "Mark an object when you first push it, so a cycle can't push it twice.",
        "Finally collect every key of `h` that isn't marked, and sort with `slices.Sort`.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"slices"
	"testing"
)

func TestGarbage(t *testing.T) {
	h := Heap{
		"A": {"B"}, "B": {"C"}, "C": nil,
		"D": {"E"}, "E": {"D"},
		"F": {"A"},
	}
	if got, want := Garbage(h, []string{"A"}), []string{"D", "E", "F"}; !slices.Equal(got, want) {
		t.Fatalf("Garbage(roots=A) = %v, want %v", got, want)
	}
	if got := Garbage(h, []string{"F", "D"}); len(got) != 0 {
		t.Fatalf("everything is reachable from F and D, got garbage %v", got)
	}
	if got, want := Garbage(h, nil), []string{"A", "B", "C", "D", "E", "F"}; !slices.Equal(got, want) {
		t.Fatalf("no roots: got %v, want %v", got, want)
	}
	self := Heap{"X": {"X"}, "Y": {"X"}}
	if got, want := Garbage(self, []string{"Y"}), []string(nil); !slices.Equal(got, want) {
		t.Fatalf("self-cycle reachable from Y: got %v", got)
	}
}`,
      },
      expectedOutputDescription: '`TestGarbage` passes.',
    },
  ],
  summary: [
    'Garbage = heap memory unreachable from the roots: globals, live stack slots and registers.',
    'Tri-color marking: white (unseen), grey (to scan), black (scanned); when no grey remains, white is garbage.',
    'Cycles are collected like anything else unreachable.',
    'Go\'s GC is concurrent, non-moving, non-generational mark-sweep with a write barrier and short STW phases.',
    'GC cost grows with live heap and allocation rate; garbage itself is cheap to free.',
  ],
  furtherReading: [
    { title: 'A Guide to the Go Garbage Collector', url: 'https://go.dev/doc/gc-guide', kind: 'official' },
    { title: 'Getting to Go: The Journey of Go\'s Garbage Collector', url: 'https://go.dev/blog/ismmkeynote', kind: 'blog' },
    { title: 'runtime.KeepAlive', url: 'https://pkg.go.dev/runtime#KeepAlive', kind: 'package' },
  ],
  glossary: ['garbage-collector', 'gc-root', 'tri-color-marking', 'write-barrier', 'gogc'],
  thinking: {
    model: 'The garbage collector never asks "is this still needed?", only "can I reach it from a root?". Starting from globals, goroutine stacks and registers, it marks everything reachable; whatever is left unmarked is garbage, cycles included.',
    questions: [
      'What are the roots here: globals, live stack variables, running goroutines?',
      'Is there any path from a root to this object, even an accidental one through a cache, map or closure?',
      'When does the next cycle run, and what does the object cost until then?',
      'Does the mutator (my code) change pointers while marking runs, and how does the write barrier keep that safe?',
    ],
    approach: [
      'Draw the object graph from the roots for the data in question.',
      'Walk it as the marker does: grey the roots, scan grey objects to grey their children, blacken them, until nothing is grey.',
      'Everything still white after marking is swept, regardless of cycles between white objects.',
      'If memory you expected to be freed is not, look for the path from a root that keeps it reachable.',
    ],
    rulesOfThumb: [
      'Going out of scope does not free anything; it only removes one possible path to the object.',
      'Go\'s collector is concurrent and non-moving, so addresses stay stable, but it is not generational: cost tracks the live heap, not just the young garbage.',
      'Calling runtime.GC() in production code almost always makes things slower.',
      'Fewer pointers in long-lived data means less for the marker to scan.',
    ],
    misconceptions: [
      { myth: 'Two objects that point at each other will leak.', reality: 'A tracing collector reclaims cycles; only reference counting struggles with them.' },
    ],
    models: ['where-is-the-state', 'run-it-in-your-head'],
  },
}
