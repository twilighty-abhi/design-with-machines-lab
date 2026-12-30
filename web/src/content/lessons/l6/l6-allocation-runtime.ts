import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l6a.ts'

export const lesson: Lesson = {
  id: 'l6-allocation-runtime',
  moduleId: 'l6-m06-allocation',
  title: 'How the runtime allocates memory',
  minutes: 16,
  objectives: [
    'Explain size classes, spans and pages, and see size-class rounding from Go code',
    'Describe the mcache → mcentral → mheap hierarchy and why most allocations take no lock',
    'Know the tiny allocator and the large-object path',
    'State what Go 1.27\'s size-specialized allocation routines change',
  ],
  skills: ['performance'],
  intro: md(
    "Every heap allocation in Go ends up in the runtime's allocator. It has to be fast (Go programs allocate a lot), safe to call from thousands of goroutines at once, and cooperate with the garbage collector, which needs to find object boundaries and pointers. The gc runtime's design descends from TCMalloc: memory is carved into **size classes**, each served from **spans** of pages, through **per-P caches** so that the common path needs no locks.",
    "Knowing the shape of the allocator explains several things you can observe: why `append` gives you a capacity of 48 when you asked for 33 bytes, why allocating many tiny strings is cheaper than you'd guess, why objects over 32 KiB behave differently, and what Go 1.27's \"faster memory allocation\" release note is about.",
  ),
  analogy: md(
    "A warehouse of shoeboxes. Requests are rounded up to the next standard box size (size class). Each worker (P) keeps a private shelf with a box of each size ready (mcache), so most requests are served without talking to anyone. When a worker's shelf runs out of a size, they fetch a fresh carton of that size from the size's central shelf (mcentral), which is restocked from the loading dock of raw pallets (mheap, pages). Oversized items skip the boxes and get a pallet of their own.",
  ),
  visual: {
    spec: {
      kind: 'exec',
      props: {
        title: 'Size-class rounding seen through append',
        code: `package main

import "fmt"

func main() {
	a := append([]byte(nil), make([]byte, 33)...)
	b := append([]byte(nil), make([]byte, 100)...)
	c := append([]byte(nil), make([]byte, 40000)...)
	fmt.Println(cap(a), cap(b), cap(c))
}`,
        steps: [
          {
            line: 6,
            note: 'append needs a new backing array for 33 bytes. The allocator serves it from **size class 5 (48 bytes)**, and append uses the whole slot as capacity.',
            frames: [{ func: 'main', vars: [{ name: 'a', type: '[]byte', value: 'len 33, cap 48', pointsTo: 'arrA', changed: true }] }],
            heap: [{ id: 'arrA', label: '[48]byte (size class 48)', fields: [{ name: 'used', type: 'bytes', value: '33' }, { name: 'slack', type: 'bytes', value: '15' }] }],
          },
          {
            line: 7,
            note: '100 bytes round up to the **112-byte** class.',
            frames: [{ func: 'main', vars: [
              { name: 'a', type: '[]byte', value: 'len 33, cap 48', pointsTo: 'arrA' },
              { name: 'b', type: '[]byte', value: 'len 100, cap 112', pointsTo: 'arrB', changed: true },
            ] }],
            heap: [
              { id: 'arrA', label: '[48]byte (size class 48)', fields: [{ name: 'used', type: 'bytes', value: '33' }, { name: 'slack', type: 'bytes', value: '15' }] },
              { id: 'arrB', label: '[112]byte (size class 112)', fields: [{ name: 'used', type: 'bytes', value: '100' }, { name: 'slack', type: 'bytes', value: '12' }] },
            ],
          },
          {
            line: 8,
            note: '40000 bytes is over the 32 KiB small-object limit: a **large object** gets its own span, rounded up to whole 8 KiB pages: 40960 bytes (5 pages).',
            frames: [{ func: 'main', vars: [
              { name: 'a', type: '[]byte', value: 'len 33, cap 48', pointsTo: 'arrA' },
              { name: 'b', type: '[]byte', value: 'len 100, cap 112', pointsTo: 'arrB' },
              { name: 'c', type: '[]byte', value: 'len 40000, cap 40960', pointsTo: 'arrC', changed: true },
            ] }],
            heap: [
              { id: 'arrA', label: '[48]byte (size class 48)', fields: [{ name: 'used', type: 'bytes', value: '33' }] },
              { id: 'arrB', label: '[112]byte (size class 112)', fields: [{ name: 'used', type: 'bytes', value: '100' }] },
              { id: 'arrC', label: 'large span, 5 pages', fields: [{ name: 'used', type: 'bytes', value: '40000' }, { name: 'slack', type: 'bytes', value: '960' }] },
            ],
          },
          {
            line: 9,
            note: 'Prints `48 112 40960`. The rounding is a gc runtime detail; code must never depend on a particular capacity.',
            frames: [{ func: 'main', vars: [
              { name: 'a', type: '[]byte', value: 'len 33, cap 48', pointsTo: 'arrA' },
              { name: 'b', type: '[]byte', value: 'len 100, cap 112', pointsTo: 'arrB' },
              { name: 'c', type: '[]byte', value: 'len 40000, cap 40960', pointsTo: 'arrC' },
            ] }],
            heap: [
              { id: 'arrA', label: '[48]byte (size class 48)', fields: [{ name: 'used', type: 'bytes', value: '33' }] },
              { id: 'arrB', label: '[112]byte (size class 112)', fields: [{ name: 'used', type: 'bytes', value: '100' }] },
              { id: 'arrC', label: 'large span, 5 pages', fields: [{ name: 'used', type: 'bytes', value: '40000' }] },
            ],
            output: '48 112 40960\n',
          },
        ],
      },
    },
    caption: md(
      "Capacities are real (Go 1.27.5, 64-bit); the heap boxes are a conceptual picture of size-class slots and a large span. The slack bytes are *internal fragmentation*: the price of fixed size classes.",
    ),
  },
  internals: md(
    "All of this is **gc runtime implementation detail**. The spec only says `make` and `new` allocate and that memory is zeroed.",
    "### Size classes, spans, pages",
    "- Objects up to **32 KiB** are *small*. Their size is rounded up to one of **67 size classes** (8, 16, 24, 32, 48, 64, 80, 96, 112, 128, 144, ... 32768 bytes), defined in a generated table in the runtime.\n- A **span** is a run of 8 KiB **pages** holding objects of a single size class (and a flag for whether they contain pointers: *scan* vs *noscan* spans, so the GC can skip pointer-free spans entirely).\n- Objects over 32 KiB are **large**: each gets a dedicated span rounded up to whole pages.",
    "### mcache → mcentral → mheap",
    "- Each P (processor in the scheduler) owns an **mcache** with one current span per size class and pointer kind. Allocating a small object usually means: compute the size class, find the next free slot in that span via a bitmap, done. No lock, because only one goroutine runs on a P at a time.\n- When the mcache span is full, the P gets a fresh one from that class's **mcentral**, which has lists of partially free spans (swept or unswept).\n- When an mcentral needs a new span, it asks the **mheap**, which manages pages and requests memory from the OS when needed. The mheap uses a lock, but it is reached rarely.",
    "### The tiny allocator",
    "Pointer-free allocations smaller than 16 bytes (small strings, single numbers escaping to the heap) are packed together into one 16-byte block per P. Several tiny objects share a block, which is freed only when all of them are dead. This is why weak pointers and cleanups make no promises for tiny objects (previous module).",
    "### Zeroing and GC metadata",
    "Memory is zeroed before it's handed out (the spec requires zero values), unless the runtime knows it's already zero, e.g. fresh from the OS. For objects with pointers the allocator also records where the pointers are, so the GC can scan precisely. During a GC cycle, new objects are allocated already marked, and the allocating goroutine may owe a mark assist (previous module).",
    "### Go 1.27: size-specialized allocation",
    "From the Go 1.27 release notes: *\"The compiler now generates calls to size-specialized memory allocation routines, reducing the cost of some small (<80 byte) memory allocations by up to 30%.\"* The notes expect ~1% overall improvement in real allocation-heavy programs, a binary-size increase of about 60 KB, and an opt-out with `GOEXPERIMENT=nosizespecializedmalloc` that is expected to be removed in Go 1.28. In the 1.27.5 runtime source these are generated functions such as `mallocgcSmallScanNoHeaderSC1` … `SC7` and `mallocgcSmallNoScanSC2` … `SC7` (`runtime/malloc_generated.go`): one fast path per small size class (classes 1–7, up to 80 bytes), with the class's constants baked in instead of looked up at run time.",
  ),
  deepDive: md(
    "### The size-class table",
    "An excerpt of the generated table in `internal/runtime/gc/sizeclasses.go` (Go 1.27.5):",
    fence(`// class  bytes/obj  bytes/span  objects  tail waste  max waste  min align
//     1          8        8192     1024           0     87.50%          8
//     2         16        8192      512           0     43.75%         16
//     3         24        8192      341           8     29.24%          8
//     4         32        8192      256           0     21.88%         32
//     5         48        8192      170          32     31.52%         16
//     6         64        8192      128           0     23.44%         64
//     7         80        8192      102          32     19.07%         16
//     8         96        8192       85          32     15.95%         32
// ...
//    67      32768       32768        1           0     12.50%       8192`, 'text'),
    "*Max waste* is the worst case: e.g. a 9-byte object in the 16-byte class wastes 7/16 = 43.75%. The table is generated to keep waste bounded (about 12.5% for most classes) while keeping the number of classes small.",
    "### Why the sizes in your structs matter a little",
    "A 49-byte struct takes a 64-byte slot; shaving it to 48 bytes (by reordering fields, see the struct layout module) saves 25% of its heap memory. This is rarely worth contorting code for, but for types allocated by the million it adds up.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"testing"
)

var sinkInts []int64

func main() {
	// append rounds a new backing array up to the allocator's size class.
	for _, n := range []int{1, 9, 17, 33, 49, 100, 1000, 40000} {
		s := append([]byte(nil), make([]byte, n)...)
		fmt.Printf("asked %5d bytes -> cap %5d\\n", n, cap(s))
	}

	// Allocation counts don't depend on the size class.
	n := testing.AllocsPerRun(100, func() { sinkInts = make([]int64, 3) })
	fmt.Println("allocs for make([]int64, 3):", n)
}`,
    expectedOutput: `asked     1 bytes -> cap     8
asked     9 bytes -> cap    16
asked    17 bytes -> cap    24
asked    33 bytes -> cap    48
asked    49 bytes -> cap    64
asked   100 bytes -> cap   112
asked  1000 bytes -> cap  1024
asked 40000 bytes -> cap 40960
allocs for make([]int64, 3): 1`,
  },
  walkthrough: [
    { lines: [11, 15], text: "When `append` must allocate, it asks the runtime for room for `n` bytes and then uses the *whole* slot as capacity, so the capacity reveals the size class: 8, 16, 24, 48, 64, 112, 1024." },
    { lines: [12, 14], text: "40000 bytes exceeds the 32 KiB small-object limit and gets a dedicated span rounded to whole 8 KiB pages: 40960." },
    { lines: [17, 19], text: "A 24-byte `make` that escapes is one allocation, served from the 24-byte class (and, in Go 1.27, through a size-specialized fast path)." },
  ],
  mistakes: [
    {
      title: 'Depending on a specific capacity',
      wrong: `s := append([]byte(nil), data...)
if cap(s) == len(s) { // assumes no rounding
	...
}`,
      right: `s := slices.Clone(data)
// Only rely on cap(s) >= len(s).`,
      explanation: "Size classes, growth formulas and rounding are runtime details that have changed between releases. The spec guarantees only `len <= cap`.",
    },
    {
      title: 'Assuming every allocation takes a global lock',
      wrong: `// "allocation is slow because malloc locks; batch everything into
// one giant slice and hand out sub-slices manually"`,
      right: `// Small allocations go through a per-P cache without locks.
// Measure (allocs/op, CPU profile) before building a custom allocator.`,
      explanation: "The common path is lock-free and costs tens of nanoseconds. Hand-rolled arenas complicate lifetimes and often retain more memory (a single live sub-slice pins the whole slab, as in the retention lesson).",
    },
    {
      title: 'Ignoring pointers when designing large long-lived data',
      wrong: `type Index struct {
	entries []*Entry // millions of tiny heap objects, all scanned
}`,
      right: `type Index struct {
	entries []Entry // one big allocation; scanned only if Entry has pointers
}`,
      explanation: "Each `*Entry` is a separate small allocation and a pointer the GC must follow. A slice of values is one allocation, and if `Entry` has no pointers it lives in a noscan span the GC skips.",
    },
  ],
  bestPractices: [
    "Never depend on exact capacities or size classes in program logic.",
    "Prefer slices of values over slices of pointers for large, long-lived collections.",
    "Use pointer-free types (ints, fixed arrays) for bulk data where it's natural; they're cheaper to allocate and free for the GC.",
    "Measure allocations with `-benchmem` and `AllocsPerRun`, not by reasoning about the allocator alone.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'Why does the common allocation path in the gc runtime not need a lock?',
      options: [
        'Because Go only runs one goroutine at a time',
        'Because each P has its own mcache with a current span per size class',
        'Because all allocation happens on the stack',
        'Because the GC allocates on behalf of goroutines',
      ],
      answer: 1,
      explanation: "Only one goroutine runs on a P at a time, so the P's mcache can be used without locking. Locks are needed only when refilling from mcentral or growing the heap.",
    },
    {
      kind: 'predict',
      prompt: 'On 64-bit Go 1.27, what does this print?',
      code: `package main

import "fmt"

func main() {
	a := append([]byte(nil), make([]byte, 20)...)
	b := append([]byte(nil), make([]byte, 65)...)
	c := append([]byte(nil), make([]byte, 129)...)
	fmt.Println(cap(a), cap(b), cap(c))
}`,
      answer: '24 80 144',
      explanation: "Each `append` to a nil slice allocates a new backing array and uses the whole size-class slot as capacity: 20 bytes round up to the 24-byte class, 65 to the 80-byte class, 129 to the 144-byte class.",
    },
    {
      kind: 'mcq',
      prompt: 'What did Go 1.27 change about memory allocation, according to its release notes?',
      options: [
        'It introduced a generational allocator',
        'The compiler generates calls to size-specialized allocation routines, making some small (<80 byte) allocations up to 30% cheaper',
        'It removed the tiny allocator',
        'All allocations under 80 bytes now go on the stack',
      ],
      answer: 1,
      explanation: "Go 1.27 added size-specialized fast paths for small allocations (opt-out: GOEXPERIMENT=nosizespecializedmalloc). Expected overall gain is about 1% in allocation-heavy programs.",
    },
  ],
  exercises: [
    {
      id: 'l6-allocation-runtime-ex1',
      title: 'Round to a size class',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Implement `RoundUp(n int) int`, returning the number of bytes the allocator actually reserves for an `n`-byte object (n ≥ 1), using the first size classes given in `classes` (up to 256 bytes).",
        "For `n` above the last class in the table, pretend everything is a large object: round up to a whole number of 8192-byte pages.",
      ),
      starter: `package main

import "fmt"

var classes = []int{8, 16, 24, 32, 48, 64, 80, 96, 112, 128, 144, 160, 176, 192, 208, 224, 240, 256}

const pageSize = 8192

// RoundUp returns the allocation size used for an n-byte object.
func RoundUp(n int) int {
	// TODO
	return n
}

func main() {
	fmt.Println(RoundUp(33), RoundUp(100), RoundUp(300))
}`,
      solution: `package main

import "fmt"

var classes = []int{8, 16, 24, 32, 48, 64, 80, 96, 112, 128, 144, 160, 176, 192, 208, 224, 240, 256}

const pageSize = 8192

// RoundUp returns the allocation size used for an n-byte object.
func RoundUp(n int) int {
	for _, c := range classes {
		if n <= c {
			return c
		}
	}
	return (n + pageSize - 1) / pageSize * pageSize
}

func main() {
	fmt.Println(RoundUp(33), RoundUp(100), RoundUp(300))
}`,
      hints: [
        "Walk `classes` in order and return the first class that is `>= n`.",
        "For larger `n`, round up to a multiple of `pageSize`: `(n + pageSize - 1) / pageSize * pageSize`.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import "testing"

func TestRoundUp(t *testing.T) {
	cases := map[int]int{
		1: 8, 8: 8, 9: 16, 17: 24, 25: 32, 33: 48, 49: 64, 65: 80,
		100: 112, 129: 144, 250: 256, 256: 256,
		257: 8192, 8192: 8192, 8193: 16384, 40000: 40960,
	}
	for n, want := range cases {
		if got := RoundUp(n); got != want {
			t.Errorf("RoundUp(%d) = %d, want %d", n, got, want)
		}
	}
}`,
      },
      expectedOutputDescription: '`TestRoundUp` passes.',
    },
  ],
  summary: [
    'Small objects (≤ 32 KiB) are rounded up to one of 67 size classes and carved from spans of 8 KiB pages; large objects get their own span.',
    'Per-P mcaches make the common allocation path lock-free; mcentral and mheap refill them.',
    'Pointer-free allocations under 16 bytes share 16-byte blocks via the tiny allocator.',
    'Go 1.27 adds compiler-selected, size-specialized allocation routines for small (<80 byte) objects.',
    'All of this is a gc runtime detail; programs must only rely on len ≤ cap and zeroed memory.',
  ],
  furtherReading: [
    { title: 'Go 1.27 release notes', url: 'https://go.dev/doc/go1.27', kind: 'official' },
    { title: 'A Guide to the Go Garbage Collector', url: 'https://go.dev/doc/gc-guide', kind: 'official' },
    { title: 'runtime/malloc.go (source)', url: 'https://go.dev/src/runtime/malloc.go', kind: 'repo' },
  ],
  glossary: ['allocation', 'heap-allocation', 'backing-array', 'garbage-collector', 'mark-assist'],
  thinking: {
    model: 'The allocator is a set of per-size bins. Each request is rounded up to a size class and served from a span the current P already holds, so most allocations are a lock-free pointer bump; only refills reach the shared levels below.',
    questions: [
      'What size class will this request round up to, and how much is wasted?',
      'Does the object contain pointers (scanned by the GC) or not (a noscan span)?',
      'Is it tiny (combined by the tiny allocator), small (size classes) or large (straight from the heap)?',
      'How many such objects stay live, and what does that mean for GC scan work?',
    ],
    approach: [
      'Estimate object size and count; check the rounding to a size class for sizes you allocate in bulk.',
      'Think about the path: per-P cache for most small objects, central lists on refill, the page heap for large objects.',
      'For large long-lived data, prefer layouts with fewer pointers (indexes into slices, byte blobs) to cut scan cost.',
      'Measure with the allocation profile and runtime/metrics rather than reasoning from internals alone.',
    ],
    rulesOfThumb: [
      'Capacity growth and size-class rounding are implementation details; never let code depend on an exact cap.',
      'Pointer-free objects are cheaper for the GC than pointer-rich ones of the same size.',
      'The allocation count usually matters more than the byte count for small objects.',
    ],
    misconceptions: [
      { myth: 'Every allocation takes a global lock.', reality: 'Most small allocations are served from a per-P cache without locking; locks appear only when a cache needs a new span.' },
    ],
    models: ['first-principles-physics', 'estimate-first'],
  },
}
