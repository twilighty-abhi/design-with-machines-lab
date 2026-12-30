import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l6a.ts'

export const lesson: Lesson = {
  id: 'l6-gc-green-tea',
  moduleId: 'l6-m05-gc-internals',
  title: 'Green Tea: the current collector',
  minutes: 14,
  objectives: [
    'Explain the locality problem of object-at-a-time marking on large heaps of small objects',
    'Describe Green Tea\'s idea: queue spans, not objects, and scan the accumulated objects of a span together',
    'State the version history accurately: experiment in Go 1.25, default in Go 1.26, still the collector in Go 1.27',
    'Check which collector a binary was built with and know when to expect a difference',
  ],
  skills: ['performance'],
  intro: md(
    "Since **Go 1.26** the default garbage collector uses a new marking algorithm called **Green Tea**. It was available as an experiment (`GOEXPERIMENT=greenteagc`) in Go 1.25, became the default in 1.26, and is the collector you get in Go 1.27. Nothing changes in the Go language or the GC's contract: it is still the concurrent, non-moving, tri-color mark-sweep collector from the previous lessons, with the same `GOGC` and `GOMEMLIMIT` knobs.",
    "What changes is *how marking walks memory*. The classic marker processes one object at a time in whatever order pointers lead it, which for heaps of many small objects means jumping all over memory and stalling on cache misses. Green Tea instead batches work **by memory span**: when it finds a pointer to a small object, it records the object and queues its span; later it scans all the accumulated objects of that span together. The Go 1.26 release notes describe the expected effect as a 10–40% reduction in GC overhead for real-world programs that use the GC heavily.",
  ),
  analogy: md(
    "Delivering letters. The old way: take the next letter off the pile and drive to its address, even if the previous letter went to the house next door and the one before that to the other end of town. Green Tea sorts letters into street bins first, and once a street's bin has collected a few letters, drives there once and delivers them all. Same letters, same houses, far less driving.",
  ),
  visual: {
    spec: { kind: 'gc', props: { preset: 'basic' } },
    caption: md(
      "The **conceptual** tri-color model still describes Green Tea exactly: objects go from white to grey to black, and the sweep frees white objects. What the drawing can't show is the *order* of grey work: Green Tea defers small grey objects into per-span batches, so objects that sit next to each other in memory are scanned together.",
    ),
  },
  internals: md(
    "### Version history (from the release notes)",
    "- **Go 1.25**: Green Tea available as an experiment with `GOEXPERIMENT=greenteagc` at build time.\n- **Go 1.26**: enabled by default. The notes expect a 10–40% reduction in GC overhead in programs that heavily use the GC, plus around 10% more on newer amd64 CPUs (Intel Ice Lake or AMD Zen 4 and newer), where it uses vector instructions to scan small objects. Opt-out at build time with `GOEXPERIMENT=nogreenteagc`, which the 1.26 notes say is expected to be removed in Go 1.27.\n- **Go 1.27**: the 1.27 release notes don't mention a GC algorithm change. In the Go 1.27.5 toolchain used by this course, Green Tea is the default (`GreenTeaGC: true` in `internal/buildcfg`) and `GOEXPERIMENT=nogreenteagc` still builds the old marker.",
    "### How it works (gc implementation detail, from the runtime source)",
    "- Heap memory is divided into **spans**: runs of pages holding objects of one size class (allocation module). Small objects store their metadata at the end of the span.\n- For small objects (in 1.27's source, objects of at least 16 bytes whose pointer bitmap lives in the span, which means up to 512 bytes on 64-bit), the span carries two bitmaps: **marks** (\"seen a pointer to this object\") and **scans** (\"already scanned\").\n- When the marker finds a pointer to such an object it sets the object's mark bit and, if the span isn't queued yet, enqueues the **span** on a FIFO work queue, rather than pushing the object on a LIFO stack as the classic marker does.\n- When a span is dequeued, the objects that are marked but not yet scanned are scanned together, in address order. The FIFO policy gives a span time to collect several marked objects before it is processed.\n- Larger objects are still handled one at a time, as before.",
    "The runtime source summarizes the goal: batching objects by span *\"increase[s] the chance that adjacent objects will be accessed, amortize[s] the cost of accessing object metadata, and create[s] better opportunities for prefetching\"*.",
    "### Who benefits",
    "Programs whose live heap is many small, pointer-rich objects: trees, linked structures, maps of small structs, ASTs, caches of small records. Programs with few large objects, or that rarely GC, see little change. The trade-off is extra bookkeeping per span; on heaps where marked objects are sparse and scattered, batching buys less.",
    "### Checking which collector a binary uses",
    "A non-default experiment is recorded in the binary's build info:",
    fence(`$ GOEXPERIMENT=nogreenteagc go build -o old .
$ go version old
old: go1.27.5-X:nogreenteagc
$ go version -m old | grep GOEXPERIMENT
	build	GOEXPERIMENT=nogreenteagc`, 'text'),
    "Recorded with Go 1.27.5. A default build has no `GOEXPERIMENT` line, so Green Tea is in use.",
  ),
  deepDive: md(
    "### A small measurement (recorded, noisy)",
    "We built a program that keeps a binary tree of about 2 million 24-byte nodes live and churns smaller trees, once with the default and once with `GOEXPERIMENT=nogreenteagc`, and ran each three times with `GOMAXPROCS=4` on a busy shared linux/amd64 machine **without** AVX-512 (so no vector scanning). Total GC CPU from `/cpu/classes/gc/total:cpu-seconds`:",
    fence(`default (Green Tea):   0.233s  0.246s  0.227s   (7 cycles each)
nogreenteagc:          0.271s  0.268s  0.312s   (6 cycles each)`, 'text'),
    "Per cycle that is roughly 0.034 s vs 0.048 s of GC CPU for this pointer-heavy, small-object heap. Treat it as an illustration, not a benchmark: three runs on a loaded machine. For real decisions, measure your own service with `gctrace`, `runtime/metrics` and CPU profiles before and after.",
    "### Why not move or compact objects instead?",
    "Moving collectors get locality by copying live objects together, but Go promises stable addresses (cgo, `unsafe`, and interior pointers all rely on it). Green Tea improves locality of *marking* without moving anything.",
    "### Further reading",
    "The Go blog post introducing Green Tea and the design discussion on GitHub (linked from the Go 1.25 release notes) explain the measurements and design alternatives in depth.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"runtime"
	"runtime/debug"
	"unsafe"
)

// A typical Green Tea-friendly object: small and pointer-rich.
type Node struct {
	Left, Right *Node
	Val         int
}

func build(depth int) *Node {
	if depth == 0 {
		return &Node{Val: 1}
	}
	return &Node{Left: build(depth - 1), Right: build(depth - 1), Val: depth}
}

func (n *Node) Count() int {
	if n == nil {
		return 0
	}
	return 1 + n.Left.Count() + n.Right.Count()
}

func main() {
	root := build(16)
	runtime.GC() // marks 131071 small objects
	fmt.Println("nodes:", root.Count(), "bytes each:", unsafe.Sizeof(Node{}))

	exp := "(default set)"
	if info, ok := debug.ReadBuildInfo(); ok {
		for _, s := range info.Settings {
			if s.Key == "GOEXPERIMENT" {
				exp = s.Value
			}
		}
	}
	fmt.Println("GOEXPERIMENT:", exp)
}`,
    expectedOutput: `nodes: 131071 bytes each: 24
GOEXPERIMENT: (default set)`,
  },
  walkthrough: [
    { lines: [10, 14], text: "Each `Node` is 24 bytes on 64-bit platforms (two pointers and an int): exactly the small, pointer-rich object Green Tea batches. The allocator packs them into spans of the 24-byte size class, so siblings allocated together often share a span." },
    { lines: [30, 33], text: "`runtime.GC()` marks all 131,071 reachable nodes. With Green Tea, pointers found to nodes in the same span are accumulated and scanned together rather than one at a time." },
    { lines: [35, 43], text: "Build settings recorded in the binary list `GOEXPERIMENT` only when it differs from the toolchain default. In this sandbox the program is built with defaults, so Green Tea is in use. Build it locally with `GOEXPERIMENT=nogreenteagc` and this line prints `nogreenteagc`." },
  ],
  mistakes: [
    {
      title: 'Expecting Green Tea to change program semantics or tuning',
      wrong: `// "With the new GC I need new GOGC values and finalizer behavior"`,
      right: `// Same contract: same GOGC/GOMEMLIMIT meaning, same reachability,
// same finalizer/cleanup semantics. Only marking speed changes.`,
      explanation: "Green Tea is an implementation change inside the mark phase. Your existing tuning still means the same thing; the GC may simply use less CPU for the same work.",
    },
    {
      title: 'Disabling it "just in case" after upgrading',
      wrong: `GOEXPERIMENT=nogreenteagc go build ./...   # every build, forever`,
      right: `# Only if you measured a regression; then file an issue.
# The opt-out is temporary and slated for removal.`,
      explanation: "The 1.26 release notes describe the opt-out as temporary and ask anyone disabling it for performance reasons to file an issue. Building with it permanently pins you to an old marker that will disappear.",
    },
    {
      title: 'Quoting a single speedup number for every program',
      wrong: `// "Green Tea makes GC 40% faster"`,
      right: `// "Expected 10–40% less GC overhead in GC-heavy programs
// (Go 1.26 notes); measured X% on our service."`,
      explanation: "Benefit depends on the heap's shape: many small pointer-rich objects benefit most, few large objects barely at all. Quote ranges and your own measurements.",
    },
  ],
  bestPractices: [
    "State version facts precisely: experiment in 1.25, default since 1.26.",
    "Measure GC CPU before and after a Go upgrade with `runtime/metrics` and `gctrace`, not by assumption.",
    "Keep using the usual levers: fewer allocations, fewer pointers in long-lived data, sensible GOGC/GOMEMLIMIT.",
    "If you find a regression, confirm with `GOEXPERIMENT=nogreenteagc` (while it exists) and report it upstream.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'Which statement about Green Tea is accurate?',
      options: [
        'It is a generational collector introduced in Go 1.24',
        'It was an experiment in Go 1.25 and became the default in Go 1.26',
        'It moves small objects together to improve locality',
        'It must be enabled with GOEXPERIMENT=greenteagc in Go 1.27',
      ],
      answer: 1,
      explanation: "Green Tea shipped as an experiment in 1.25 and became the default in 1.26 (still the default in 1.27). It is a non-moving, non-generational marking strategy.",
    },
    {
      kind: 'mcq',
      prompt: 'What is the core idea of Green Tea\'s marking?',
      options: [
        'Scan only objects allocated since the last cycle',
        'Queue the spans that contain newly marked small objects and scan each span\'s accumulated objects together',
        'Mark objects in parallel using one thread per span with no queues',
        'Skip scanning objects that contain no pointers',
      ],
      answer: 1,
      explanation: "Marking small objects records a mark bit and enqueues the span (FIFO). When processed, all marked-but-unscanned objects of the span are scanned together, improving memory locality. (Skipping pointer-free objects is something every Go GC already does.)",
    },
    {
      kind: 'mcq',
      prompt: 'Which program is most likely to see a large reduction in GC CPU from Green Tea?',
      options: [
        'One that keeps a few 100 MiB []byte buffers live',
        'One whose live heap is millions of small structs linked by pointers (trees, graphs)',
        'One that almost never allocates',
        'One that only uses goroutine stacks',
      ],
      answer: 1,
      explanation: "Green Tea targets the worst case for locality: many small, pointer-rich objects. Large pointer-free buffers need almost no marking work in either collector.",
    },
  ],
  exercises: [
    {
      id: 'l6-gc-green-tea-ex1',
      title: 'Batch objects by span',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Model Green Tea's batching. Given the addresses of marked small objects in the order the marker discovers them, group them by span, assuming every span is `SpanSize` (8 KiB) bytes and aligned to that size.",
        "Implement `Batches(addrs []uintptr) [][]uintptr`: return one batch per span, **in the order each span was first seen** (FIFO), each batch containing that span's addresses **sorted ascending** with duplicates removed (an object is scanned once).",
      ),
      starter: `package main

import "fmt"

const SpanSize = 8192

// Batches groups object addresses by span, spans in first-seen order,
// addresses within a span sorted and de-duplicated.
func Batches(addrs []uintptr) [][]uintptr {
	// TODO
	return nil
}

func main() {
	fmt.Println(Batches([]uintptr{0x4000, 0x6010, 0x4018, 0x4000}))
}`,
      solution: `package main

import (
	"fmt"
	"slices"
)

const SpanSize = 8192

// Batches groups object addresses by span, spans in first-seen order,
// addresses within a span sorted and de-duplicated.
func Batches(addrs []uintptr) [][]uintptr {
	index := map[uintptr]int{} // span base -> position in out
	var out [][]uintptr
	for _, a := range addrs {
		base := a &^ (SpanSize - 1)
		i, ok := index[base]
		if !ok {
			i = len(out)
			index[base] = i
			out = append(out, nil)
		}
		out[i] = append(out[i], a)
	}
	for i := range out {
		slices.Sort(out[i])
		out[i] = slices.Compact(out[i])
	}
	return out
}

func main() {
	fmt.Println(Batches([]uintptr{0x4000, 0x6010, 0x4018, 0x4000}))
}`,
      hints: [
        "The span base of an address is `a &^ (SpanSize - 1)` (clear the low 13 bits).",
        "Keep a map from span base to the batch's index in your result, so spans stay in first-seen order.",
        "Finish each batch with `slices.Sort` then `slices.Compact` to sort and remove duplicates.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"reflect"
	"testing"
)

func TestBatches(t *testing.T) {
	got := Batches([]uintptr{0x4000, 0x6010, 0x4018, 0x4000})
	want := [][]uintptr{{0x4000, 0x4018}, {0x6010}}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("got %#x, want %#x", got, want)
	}
	got = Batches([]uintptr{0x9ff8, 0x2000, 0x8000, 0x3ff0, 0x2fe8, 0x8010})
	want = [][]uintptr{{0x8000, 0x8010, 0x9ff8}, {0x2000, 0x2fe8, 0x3ff0}}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("got %#x, want %#x", got, want)
	}
	if got := Batches(nil); len(got) != 0 {
		t.Fatalf("Batches(nil) = %v, want empty", got)
	}
}`,
      },
      expectedOutputDescription: '`TestBatches` passes.',
    },
  ],
  summary: [
    'Green Tea is the gc runtime\'s marking algorithm: experiment in Go 1.25, default since Go 1.26, still default in 1.27.',
    'It queues spans (FIFO) instead of individual small objects and scans a span\'s marked objects together, improving locality.',
    'Go 1.26 notes: 10–40% less GC overhead expected in GC-heavy programs, more with vector instructions on newer amd64 CPUs.',
    'Semantics and tuning knobs are unchanged; only marking efficiency changes.',
    'A non-default GOEXPERIMENT shows up in `go version -m` output.',
  ],
  furtherReading: [
    { title: 'Go 1.26 release notes: New garbage collector', url: 'https://go.dev/doc/go1.26#new-garbage-collector', kind: 'official' },
    { title: 'Go 1.25 release notes', url: 'https://go.dev/doc/go1.25', kind: 'official' },
    { title: 'The Green Tea Garbage Collector (Go blog)', url: 'https://go.dev/blog/greenteagc', kind: 'blog' },
  ],
  glossary: ['green-tea-gc', 'garbage-collector', 'gogc', 'gomemlimit', 'allocation'],
  thinking: {
    model: 'Green Tea changes the order of marking, not its meaning: instead of chasing one object at a time across memory, it queues whole spans and scans the objects collected in each span together, so the CPU works on nearby memory. Same reachability, better cache behaviour.',
    questions: [
      'Is GC CPU a meaningful share of this program\'s time?',
      'Does the heap consist of many small objects spread across memory?',
      'Which Go version and collector was this binary built with?',
      'What did a before-and-after benchmark on my own workload show?',
    ],
    approach: [
      'Check the Go version and build settings of the binary to know which collector it uses.',
      'Measure GC CPU fraction and latency on the old and new toolchains with the same workload.',
      'Attribute any change to the collector only after ruling out other toolchain changes.',
      'Keep the default unless a measured regression justifies opting out, and record why.',
    ],
    rulesOfThumb: [
      'Programs with small, pointer-rich heaps tend to gain most; programs with large objects or little GC time may see little change.',
      'GOGC and GOMEMLIMIT mean the same thing under Green Tea; existing tuning stays valid.',
      'Never quote one speedup figure for every program; measure yours.',
    ],
    misconceptions: [
      { myth: 'A new collector might change when finalizers run or what gets freed.', reality: 'What is garbage is defined by reachability, which is unchanged; only the order and locality of marking differ.' },
    ],
    models: ['measure-before-optimizing', 'first-principles-physics'],
  },
}
