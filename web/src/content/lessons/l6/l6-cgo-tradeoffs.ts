import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l6c.ts'

export const lesson: Lesson = {
  id: 'l6-cgo-tradeoffs',
  moduleId: 'l6-m20-cgo',
  title: 'The real cost of cgo',
  minutes: 12,
  glossary: ['cgo', 'cgo-handle', 'cross-compilation', 'goroutine-stack'],
  objectives: [
    'List where cgo per-call overhead comes from and how to amortize it by batching',
    'Explain why blocking C calls consume OS threads',
    'Pass long-lived references to Go values through C with runtime/cgo.Handle',
    'Weigh the build, deploy, tooling and safety costs of cgo against pure-Go alternatives',
  ],
  skills: ['production', 'performance'],
  intro: md(
    "The previous lesson showed that cgo works. This one is about whether you should use it. Dave Cheney's well-known summary is *\"cgo is not Go\"*: the moment a package imports `\"C\"`, you lose several things that make Go pleasant. Trivial cross-compilation goes, so do static binaries by default, fast builds, a memory-safe process, and profiles and stack traces that cover everything.",
    "Sometimes that trade is right: there is no pure-Go version of the library, or the C code is a heavily optimized codec you couldn't match. The point is to make it deliberately, knowing the costs: per-call overhead, threads, builds, and safety.",
  ),
  analogy: md(
    "A cgo call is an international phone call. Each call has a fixed connection charge, however short the conversation, so you batch what you have to say into fewer, longer calls. And if the person on the other end puts you on hold, your line (an OS thread) is tied up until they come back.",
  ),
  visual: {
    spec: { kind: 'concurrency', props: { scenario: 'scheduler', workers: 4 } },
    caption: md(
      "A cgo call is treated like a **blocking system call**: the goroutine keeps its M (OS thread) while C runs, and if it stays there, the runtime hands the P to another M so other goroutines keep running. Watch a goroutine enter a syscall in this **conceptual** model: that M is unusable until the call returns. A thousand goroutines blocked in C means about a thousand OS threads.",
    ),
  },
  internals: md(
    "### Where the per-call cost comes from (gc runtime implementation)",
    "A Go-to-Go call is a few instructions, and small functions are inlined away entirely. A Go-to-C call goes through `runtime.cgocall` (see `runtime/cgocall.go`), which:",
    "1. calls `entersyscall`, recording state so the scheduler and GC can proceed without this goroutine;\n2. switches from the goroutine stack to the thread's system stack (`asmcgocall`) and adapts to the C calling convention;\n3. runs the C function, which the Go compiler can't inline or optimize across;\n4. switches back and calls `exitsyscall`, which may have to wait for a P.",
    "With the default `GODEBUG=cgocheck=1`, arguments containing pointers are also checked. The result is a fixed overhead per call that is far larger than a Go call, though it keeps improving: Go 1.26's release notes report the baseline runtime overhead of cgo calls was cut by about 30%. Callbacks from C into Go are more expensive still. The practical rule: **cross the boundary rarely, and do real work per crossing**. Pass a whole buffer, not one element per call.",
    "### Threads",
    "Because a C function can block without the Go runtime knowing why, the goroutine's OS thread stays inside it for the whole call. If other goroutines are runnable, the runtime starts or wakes another thread. `runtime/debug.SetMaxThreads` documents that a new thread is created only when all existing ones are blocked in system calls, cgo calls, or locked; the default limit is 10,000 threads, and exceeding it **crashes** the program. Calling a slow blocking C function from many goroutines is a classic way to hit it; bound concurrency with a semaphore.",
    "### Passing Go values through C: runtime/cgo.Handle",
    "C callbacks usually come with a `void *user_data`. You can't store a Go pointer there (C may not retain Go pointers), so `runtime/cgo.Handle` gives you an integer instead: `cgo.NewHandle(v)` stores `v` in a global map and returns a non-zero key; C keeps the key; your exported callback calls `h.Value()`; you call `h.Delete()` when done. Its implementation in `runtime/cgo/handle.go` is a `sync.Map` plus an atomic counter, which the example reproduces in pure Go.",
    "### The costs that aren't per call",
    "- **Builds**: a C compiler is required, and every target needs its own C cross-compiler (`CC=...`). `GOOS=windows go build` stops being free.\n- **Binaries**: cgo programs are dynamically linked against libc by default; a static build needs extra linker flags and a static libc (glibc discourages this; musl works).\n- **Safety**: a buffer overflow or use-after-free in C corrupts the Go heap too, and a C crash kills the process with no `recover`.\n- **Tooling**: the race detector doesn't see C memory accesses, and Go stack traces stop at the C boundary.\n- **Concurrency**: thread-local C libraries (OpenGL, some GUI toolkits) need `runtime.LockOSThread`.",
  ),
  deepDive: md(
    "### Alternatives to consider first",
    "- **A pure-Go implementation.** Many popular C libraries have one: `modernc.org/sqlite` is SQLite machine-translated to Go, and the standard library covers crypto, compression and image formats.\n- **A subprocess.** `os/exec` a CLI tool and talk over stdin/stdout. That costs milliseconds per call but isolates crashes and needs no C toolchain at build time.\n- **WebAssembly.** Compile the C library to wasm once and run it in a pure-Go runtime such as `wazero`. You get memory isolation and keep cross-compilation.\n- **Dynamic loading without cgo.** `github.com/ebitengine/purego` calls functions in shared libraries from pure Go on some platforms, keeping `CGO_ENABLED=0` builds.",
    "### Build-tag fallbacks",
    "Libraries that offer an optional C fast path usually pair a cgo file with a pure-Go one, selected with constraints from the build-constraints lesson:",
    fence(`// hash_cgo.go
//go:build cgo && !purego

// hash_pure.go
//go:build !cgo || purego`),
    "Then `CGO_ENABLED=0` users, and anyone who passes `-tags purego`, still get a working package.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"sync"
	"sync/atomic"
)

// Handle mirrors runtime/cgo.Handle: an integer that stands for a Go value.
type Handle uintptr

var (
	handles sync.Map // Handle -> any
	next    atomic.Uintptr
)

func NewHandle(v any) Handle {
	h := Handle(next.Add(1)) // never 0, so 0 can mean "no handle"
	handles.Store(h, v)
	return h
}

func (h Handle) Value() any {
	v, ok := handles.Load(h)
	if !ok {
		panic("invalid handle")
	}
	return v
}

func (h Handle) Delete() { handles.Delete(h) }

// A stand-in for a C library that stores an opaque integer
// ("user data") and hands it back on every callback.
var cUserData uintptr

func cRegister(userData uintptr) { cUserData = userData }
func cFire() uintptr             { return cUserData }

type logger struct {
	prefix string
	lines  []string
}

func main() {
	l := &logger{prefix: "cb"}
	h := NewHandle(l)
	cRegister(uintptr(h)) // C keeps an integer, not a Go pointer

	for i := range 3 {
		got := Handle(cFire()).Value().(*logger)
		got.lines = append(got.lines, fmt.Sprintf("%s %d", got.prefix, i))
	}
	fmt.Println(l.lines)
	fmt.Println(uintptr(h))

	h.Delete()
	_, ok := handles.Load(h)
	fmt.Println(ok)
}`,
    expectedOutput: `[cb 0 cb 1 cb 2]
1
false`,
  },
  walkthrough: [
    { lines: [9, 31], text: "The same design as `runtime/cgo.Handle`: a global `sync.Map` from integer to value and an atomic counter. The value stays reachable from the map, so the GC keeps it alive however long C holds the integer." },
    { lines: [33, 38], text: "A pure-Go stand-in for a C API with a `void *user_data` slot (the sandbox has no C compiler). What matters is the type: C stores a plain integer." },
    { lines: [46, 48], text: "Register the handle, not `&l`. C may legally keep an integer forever; it may not keep a Go pointer after the call returns." },
    { lines: [50, 53], text: "Each \"callback\" turns the integer back into the Go value with `Value()` and a type assertion, then mutates it. All three appends land in the same `logger`." },
    { lines: [54, 55], text: "The first handle is 1. Zero is never issued, so C code can use 0 as \"no handle\"." },
    { lines: [57, 59], text: "`Delete` removes the map entry. Forgetting it is a leak: the value stays reachable from the global map forever. The real `Handle.Value` panics if used after `Delete`." },
  ],
  mistakes: [
    {
      title: 'One cgo call per element',
      wrong: `for i, px := range pixels {
	pixels[i] = byte(C.adjust(C.uchar(px))) // a million boundary crossings
}`,
      right: `C.adjust_all((*C.uchar)(unsafe.Pointer(&pixels[0])), C.size_t(len(pixels)))`,
      explanation: "The fixed per-call overhead dwarfs the work of adjusting one byte. Move the loop into C and pass the whole buffer once; it's pointer-free Go memory, so passing it for the duration of the call is allowed.",
    },
    {
      title: 'Smuggling a Go pointer through uintptr',
      wrong: `C.set_user_data(C.uintptr_t(uintptr(unsafe.Pointer(obj))))`,
      right: `h := cgo.NewHandle(obj)
C.set_user_data(C.uintptr_t(h))
// later, when C is done with it: h.Delete()`,
      explanation: "Converting the pointer to an integer hides it from both the GC and the cgo checks. C now holds a Go pointer after the call returns, which the rules forbid, and nothing keeps `obj` alive. `cgo.Handle` exists exactly for this.",
    },
    {
      title: 'Unbounded goroutines calling blocking C',
      wrong: `for _, f := range files {
	go func() { C.slow_decode(...) }() // each blocked call pins an OS thread
}`,
      right: `sem := make(chan struct{}, runtime.GOMAXPROCS(0))
for _, f := range files {
	sem <- struct{}{}
	go func() {
		defer func() { <-sem }()
		C.slow_decode(...)
	}()
}`,
      explanation: "Blocked goroutines are cheap; blocked threads are not. With enough concurrent blocking C calls the runtime keeps creating threads, and at the 10,000-thread default it crashes. Bound the concurrency.",
    },
  ],
  bestPractices: [
    "Look for a pure-Go library (or subprocess or wasm) before adding cgo.",
    "Design C boundaries to be coarse: whole buffers and whole operations per call.",
    "Use `runtime/cgo.Handle` for any Go value C must hold on to, and always `Delete` it.",
    "Bound the number of goroutines that can be inside blocking C calls at once.",
    "Ship a pure-Go fallback behind `//go:build !cgo` so `CGO_ENABLED=0` builds still work.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'Which is **not** part of the fixed cost of a Go→C call in the gc runtime?',
      options: [
        'entersyscall / exitsyscall bookkeeping',
        'Switching from the goroutine stack to the system stack',
        'Copying every argument slice into C memory',
        'Losing inlining across the call boundary',
      ],
      answer: 2,
      explanation: "cgo doesn't copy slices automatically: passing `&buf[0]` passes a pointer to Go memory, pinned for the call. Copies happen only when you ask for them (`C.CBytes`, `C.CString`).",
    },
    {
      kind: 'mcq',
      prompt: '2,000 goroutines each call a C function that blocks for 5 seconds. Roughly how many OS threads will the process use?',
      options: [
        'GOMAXPROCS threads, as usual',
        'About 2,000, since each blocked C call holds its thread',
        'One: cgo calls are serialized',
        'Zero extra: C calls run on goroutine stacks',
      ],
      answer: 1,
      explanation: "The runtime can't park a goroutine that is inside C, so each keeps its M. To keep other goroutines running, the runtime creates more Ms, up to the SetMaxThreads limit.",
    },
    {
      kind: 'findbug',
      prompt: 'This registers a Go callback object with a C event loop that calls back much later. Click the line that breaks the cgo rules.',
      code: `type handler struct{ name string }

func Register(loop *C.loop_t, h *handler) {
	C.loop_on_event(loop, unsafe.Pointer(h))
}`,
      bugLines: [4],
      explanation: "C keeps `h` after `loop_on_event` returns, but Go memory is only pinned for the call, and `handler` contains a Go string. Pass a `cgo.Handle` (an integer) instead.",
    },
    {
      kind: 'mcq',
      prompt: 'Your service imports a package that uses cgo. What changes when you run `GOOS=linux GOARCH=arm64 go build` on an amd64 laptop?',
      options: [
        'Nothing: Go cross-compiles cgo automatically',
        'cgo is disabled by default when cross-compiling, so the cgo files are excluded; it builds only if the package has a pure-Go fallback, or if you set CGO_ENABLED=1 and an arm64 C cross-compiler with CC',
        'The C code is compiled to Go automatically',
        'The build uses the laptop\'s amd64 C library',
      ],
      answer: 1,
      explanation: "cgo is off by default for cross builds. Without a fallback file the package fails to build (often as undefined symbols); with `CGO_ENABLED=1` you need a C toolchain for the target.",
    },
  ],
  exercises: [
    {
      id: 'l6-cgo-tradeoffs-ex1',
      title: 'A handle registry',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "Implement a `Registry` that does what `runtime/cgo.Handle` does, but as a type you can create many of:",
        "- `New(v any) uintptr` stores `v` and returns a key that is **never 0** and never reused.\n- `Get(h uintptr) (any, bool)` returns the value and whether `h` is valid.\n- `Delete(h uintptr)` invalidates the key.\n- `Len() int` reports how many values are stored, so leaks are visible.",
        "It must be safe for concurrent use: the test calls it from many goroutines (callbacks from C can arrive on any thread).",
      ),
      starter: `package main

import "fmt"

type Registry struct {
	// TODO
}

func (r *Registry) New(v any) uintptr            { return 0 }
func (r *Registry) Get(h uintptr) (any, bool)    { return nil, false }
func (r *Registry) Delete(h uintptr)             {}
func (r *Registry) Len() int                     { return 0 }

func main() {
	var r Registry
	h := r.New("hello")
	v, ok := r.Get(h)
	fmt.Println(h, v, ok)
}`,
      solution: `package main

import (
	"fmt"
	"sync"
)

type Registry struct {
	mu   sync.Mutex
	next uintptr
	vals map[uintptr]any
}

func (r *Registry) New(v any) uintptr {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.vals == nil {
		r.vals = make(map[uintptr]any)
	}
	r.next++
	r.vals[r.next] = v
	return r.next
}

func (r *Registry) Get(h uintptr) (any, bool) {
	r.mu.Lock()
	defer r.mu.Unlock()
	v, ok := r.vals[h]
	return v, ok
}

func (r *Registry) Delete(h uintptr) {
	r.mu.Lock()
	defer r.mu.Unlock()
	delete(r.vals, h)
}

func (r *Registry) Len() int {
	r.mu.Lock()
	defer r.mu.Unlock()
	return len(r.vals)
}

func main() {
	var r Registry
	h := r.New("hello")
	v, ok := r.Get(h)
	fmt.Println(h, v, ok)
}`,
      hints: [
        "A `map[uintptr]any` plus a counter is enough; guard both with a `sync.Mutex`.",
        "Increment the counter *before* using it, so the first key is 1 and 0 is never issued.",
        "Make the zero `Registry` usable by creating the map lazily in `New`.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"sync"
	"testing"
)

func TestBasic(t *testing.T) {
	var r Registry
	a, b := r.New("a"), r.New(42)
	if a == 0 || b == 0 || a == b {
		t.Fatalf("keys must be non-zero and distinct: %d %d", a, b)
	}
	if v, ok := r.Get(b); !ok || v != 42 {
		t.Fatalf("Get(b) = %v, %v", v, ok)
	}
	r.Delete(a)
	if _, ok := r.Get(a); ok {
		t.Fatal("Get after Delete should report !ok")
	}
	if _, ok := r.Get(0); ok {
		t.Fatal("0 is never a valid handle")
	}
	c := r.New("c")
	if c == a {
		t.Fatal("keys must not be reused")
	}
	if r.Len() != 2 {
		t.Fatalf("Len = %d, want 2", r.Len())
	}
}

func TestConcurrent(t *testing.T) {
	var r Registry
	var wg sync.WaitGroup
	keys := make(chan uintptr, 800)
	for g := 0; g < 8; g++ {
		wg.Go(func() {
			for i := 0; i < 100; i++ {
				h := r.New(i)
				if v, ok := r.Get(h); !ok || v != i {
					t.Errorf("Get(%d) = %v, %v", h, v, ok)
				}
				keys <- h
			}
		})
	}
	wg.Wait()
	close(keys)
	seen := map[uintptr]bool{}
	for h := range keys {
		if seen[h] {
			t.Fatalf("duplicate key %d", h)
		}
		seen[h] = true
		r.Delete(h)
	}
	if r.Len() != 0 {
		t.Fatalf("Len = %d after deleting everything", r.Len())
	}
}`,
      },
      expectedOutputDescription: 'Both tests pass.',
    },
    {
      id: 'l6-cgo-tradeoffs-ex2',
      title: 'Batch the boundary crossings',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "`cSum` stands in for a C function: each call has a fixed cost, so the test counts calls. Implement `SumAll(xs []int, batch int) int` that returns the sum of `xs` by calling `cSum` on consecutive chunks of **at most `batch` elements**, so the number of calls is `ceil(len(xs)/batch)`. Don't call `cSum` for an empty input.",
      ),
      starter: `package main

import "fmt"

var calls int

// cSum stands in for an expensive-to-call C function.
func cSum(chunk []int) int {
	calls++
	s := 0
	for _, x := range chunk {
		s += x
	}
	return s
}

// SumAll sums xs, crossing the "C boundary" once per chunk of at most batch elements.
func SumAll(xs []int, batch int) int {
	total := 0
	for _, x := range xs {
		total += cSum([]int{x}) // one crossing per element
	}
	return total
}

func main() {
	xs := make([]int, 10)
	for i := range xs {
		xs[i] = i + 1
	}
	fmt.Println(SumAll(xs, 4), calls)
}`,
      solution: `package main

import (
	"fmt"
	"slices"
)

var calls int

// cSum stands in for an expensive-to-call C function.
func cSum(chunk []int) int {
	calls++
	s := 0
	for _, x := range chunk {
		s += x
	}
	return s
}

// SumAll sums xs, crossing the "C boundary" once per chunk of at most batch elements.
func SumAll(xs []int, batch int) int {
	total := 0
	for chunk := range slices.Chunk(xs, batch) {
		total += cSum(chunk)
	}
	return total
}

func main() {
	xs := make([]int, 10)
	for i := range xs {
		xs[i] = i + 1
	}
	fmt.Println(SumAll(xs, 4), calls)
}`,
      hints: [
        "Loop over `xs` in steps of `batch` and slice out `xs[i:min(i+batch, len(xs))]`.",
        "Or use `slices.Chunk(xs, batch)` (Go 1.23), which yields exactly these chunks.",
        "A range loop over an empty slice or empty chunk sequence makes no calls.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import "testing"

func TestBatched(t *testing.T) {
	cases := []struct{ n, batch, wantCalls int }{
		{10, 4, 3},
		{8, 4, 2},
		{1, 100, 1},
		{0, 4, 0},
		{1000, 256, 4},
	}
	for _, c := range cases {
		xs := make([]int, c.n)
		want := 0
		for i := range xs {
			xs[i] = i + 1
			want += i + 1
		}
		calls = 0
		if got := SumAll(xs, c.batch); got != want {
			t.Errorf("SumAll(n=%d, batch=%d) = %d, want %d", c.n, c.batch, got, want)
		}
		if calls != c.wantCalls {
			t.Errorf("n=%d batch=%d: %d calls, want %d", c.n, c.batch, calls, c.wantCalls)
		}
	}
}`,
      },
      expectedOutputDescription: '`TestBatched` passes.',
    },
  ],
  summary: [
    'Every cgo call pays entersyscall/exitsyscall, a stack switch and lost inlining; batch work so you cross rarely.',
    'A goroutine blocked in C holds an OS thread; bound concurrency to stay far from the 10,000-thread crash limit.',
    'Give C an integer runtime/cgo.Handle, never a Go pointer it keeps; Delete handles when done.',
    'cgo costs builds (C toolchains per target), static linking, memory safety and tooling coverage.',
    'Prefer pure-Go libraries, subprocesses or wasm; if you must use cgo, ship a !cgo fallback.',
  ],
  furtherReading: [
    { title: 'runtime/cgo: Handle', url: 'https://pkg.go.dev/runtime/cgo', kind: 'package' },
    { title: 'cgo is not Go (Dave Cheney)', url: 'https://dave.cheney.net/2016/01/18/cgo-is-not-go', kind: 'blog' },
    { title: 'Go 1.26 release notes (faster cgo calls)', url: 'https://go.dev/doc/go1.26', kind: 'official' },
    { title: 'runtime/debug.SetMaxThreads', url: 'https://pkg.go.dev/runtime/debug#SetMaxThreads', kind: 'package' },
    { title: 'modernc.org/sqlite (pure-Go SQLite)', url: 'https://pkg.go.dev/modernc.org/sqlite', kind: 'package' },
  ],
  thinking: {
    model: 'Each cgo call is a toll booth: crossing costs far more than a Go call, and a blocking C call parks an OS thread. Beyond runtime cost, cgo charges you in builds, deployment, tooling and memory safety, every day the dependency exists.',
    questions: [
      'How many boundary crossings happen per unit of work, and can they be batched?',
      'Can these C calls block, and how many could run at once?',
      'How will C hold references to Go values: handles, or something unsafe?',
      'Is there a pure-Go alternative good enough to drop cgo entirely?',
      'What does cgo cost the build: cross-compilation, static binaries, container images, CI time?',
    ],
    approach: [
      'Count crossings per request and estimate their cost against the work done on the C side.',
      'Batch: pass a slice of inputs in one call instead of one call per element.',
      'Bound concurrency for blocking C calls with a semaphore so they cannot consume unlimited threads.',
      'Give C long-lived references with runtime/cgo.Handle and delete each handle when done.',
      'Weigh the whole cost list against a pure-Go library before committing to cgo.',
    ],
    rulesOfThumb: [
      'Make the work on the C side large compared with the crossing; tiny functions are the worst case.',
      'A blocking C call holds an OS thread for its whole duration; ten thousand of them means ten thousand threads.',
      'Prefer a pure-Go implementation when one exists and is fast enough; the build simplicity pays back for years.',
      'Memory bugs in C crash the whole Go process and bypass recover.',
    ],
    misconceptions: [
      { myth: 'Calling C is always faster because C is faster.', reality: 'For small operations the crossing cost dominates, and many pure-Go libraries match C closely enough for most services.' },
    ],
    models: ['name-the-tradeoff', 'estimate-first', 'blast-radius'],
  },
}
