import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l6d.ts'

const DICT_INT = 'dict-int'
const DICT_ID = 'dict-id'

export const lesson: Lesson = {
  id: 'l6-generics-implementation',
  moduleId: 'l6-m25-advanced-generics',
  title: 'How generics are compiled',
  minutes: 14,
  glossary: ['gc-shape-stenciling', 'generics-dictionary', 'instantiation', 'boxing', 'inlining'],
  objectives: [
    'Compare the three classic strategies for compiling generics: full monomorphization, boxing, and GC-shape stenciling',
    'Explain what a GC shape and a dictionary are in the gc compiler, and find them in a binary with go tool nm',
    'Predict when generic code is as fast as hand-written code and when it behaves like an interface call',
    'Use generics to remove boxing allocations, and verify it with testing.AllocsPerRun',
  ],
  skills: ['performance', 'interfaces'],
  intro: md(
    "A generic function is written once but called with many type arguments. The compiler has to turn that into machine code somehow, and there are two extremes. **Monomorphization** (C++ templates, Rust) compiles a separate copy per type argument: fastest code, but bigger binaries and slower builds. **Boxing** (Java erasure) compiles one copy that handles every value through a pointer: small and quick to build, but every value is indirect and often heap-allocated.",
    "The gc compiler chooses a middle path called **GC-shape stenciling with dictionaries**. Type arguments with the same memory *shape* share one compiled body, and a hidden **dictionary** argument carries the exact type information each call needs. Knowing this tells you when generic code is as fast as hand-written code and when it costs about as much as an interface call.",
  ),
  analogy: md(
    "A print shop has one stencil per **envelope size**, not per customer. Every letter-size order goes through the letter stencil; the customer's name and address come from an order slip clipped to the job. The stencil is the shape-specialized code; the order slip is the dictionary. Two customers with the same envelope size share the stencil but never get each other's address.",
  ),
  visual: {
    spec: {
      kind: 'exec',
      props: {
        title: 'Two instantiations, one compiled body, two dictionaries (gc model)',
        code: `package main

import "fmt"

type ID int

func Sum[T ~int | ~float64](xs []T) T {
	var total T
	for _, x := range xs {
		total += x
	}
	return total
}

func main() {
	a := Sum([]int{1, 2})
	b := Sum([]ID{3})
	fmt.Println(a, b)
}`,
        steps: [
          {
            line: 16,
            note: '`Sum([]int{1, 2})` instantiates `T = int`. The compiler emits a call to the shape body `Sum[go.shape.int]`, passing a pointer to the dictionary `.dict.Sum[int]` as a hidden first argument.',
            frames: [{ func: 'main', vars: [] }],
            heap: [{ id: DICT_INT, label: '.dict.Sum[int] (read-only data, not heap)', fields: [{ name: 'T', type: 'type descriptor', value: 'int' }] }],
          },
          {
            line: 8,
            note: 'Inside the shape body, `var total T` is laid out as an 8-byte integer: the shape fixes size and operations. The dictionary says the exact type is `int`.',
            frames: [
              { func: 'main', vars: [] },
              { func: 'Sum[go.shape.int]', vars: [
                { name: '.dict', type: '*dictionary', value: '&.dict.Sum[int]', pointsTo: DICT_INT, changed: true },
                { name: 'xs', type: '[]int', value: '[1 2]', changed: true },
                { name: 'total', type: 'int', value: '0', changed: true },
              ] },
            ],
            heap: [{ id: DICT_INT, label: '.dict.Sum[int] (read-only data, not heap)', fields: [{ name: 'T', type: 'type descriptor', value: 'int' }] }],
          },
          {
            line: 10,
            note: '`total += x` compiles to a plain integer add, with no dictionary lookup, because every type in the `go.shape.int` shape adds the same way.',
            frames: [
              { func: 'main', vars: [] },
              { func: 'Sum[go.shape.int]', vars: [
                { name: '.dict', type: '*dictionary', value: '&.dict.Sum[int]', pointsTo: DICT_INT },
                { name: 'xs', type: '[]int', value: '[1 2]' },
                { name: 'total', type: 'int', value: '3', changed: true },
              ] },
            ],
            heap: [{ id: DICT_INT, label: '.dict.Sum[int] (read-only data, not heap)', fields: [{ name: 'T', type: 'type descriptor', value: 'int' }] }],
          },
          {
            line: 17,
            note: 'Back in `main`, `a = 3`. Next, `Sum([]ID{3})` instantiates `T = ID`. `ID`\'s underlying type is `int`, so it has the **same shape**: the same body is called, with a different dictionary.',
            frames: [{ func: 'main', vars: [{ name: 'a', type: 'int', value: '3', changed: true }] }],
            heap: [
              { id: DICT_INT, label: '.dict.Sum[int] (read-only data, not heap)', fields: [{ name: 'T', type: 'type descriptor', value: 'int' }] },
              { id: DICT_ID, label: '.dict.Sum[main.ID] (read-only data, not heap)', fields: [{ name: 'T', type: 'type descriptor', value: 'main.ID' }] },
            ],
          },
          {
            line: 10,
            note: 'Same machine code, now with `.dict` pointing at `.dict.Sum[main.ID]`. If the body did `fmt.Printf("%T", total)` or converted `total` to `any`, the dictionary would supply `main.ID`, not `int`.',
            frames: [
              { func: 'main', vars: [{ name: 'a', type: 'int', value: '3' }] },
              { func: 'Sum[go.shape.int]', vars: [
                { name: '.dict', type: '*dictionary', value: '&.dict.Sum[main.ID]', pointsTo: DICT_ID, changed: true },
                { name: 'xs', type: '[]main.ID', value: '[3]', changed: true },
                { name: 'total', type: 'main.ID', value: '3', changed: true },
              ] },
            ],
            heap: [
              { id: DICT_INT, label: '.dict.Sum[int] (read-only data, not heap)', fields: [{ name: 'T', type: 'type descriptor', value: 'int' }] },
              { id: DICT_ID, label: '.dict.Sum[main.ID] (read-only data, not heap)', fields: [{ name: 'T', type: 'type descriptor', value: 'main.ID' }] },
            ],
          },
          {
            line: 18,
            note: 'Both results printed. One compiled body served two type arguments.',
            frames: [{ func: 'main', vars: [
              { name: 'a', type: 'int', value: '3' },
              { name: 'b', type: 'main.ID', value: '3', changed: true },
            ] }],
            heap: [
              { id: DICT_INT, label: '.dict.Sum[int] (read-only data, not heap)', fields: [{ name: 'T', type: 'type descriptor', value: 'int' }] },
              { id: DICT_ID, label: '.dict.Sum[main.ID] (read-only data, not heap)', fields: [{ name: 'T', type: 'type descriptor', value: 'main.ID' }] },
            ],
            output: '3 3\n',
          },
        ],
      },
    },
    caption: md(
      "A **model** of the gc implementation (not a spec guarantee). Dictionaries are static read-only data, shown in the heap panel only for lack of a better place. Real dictionaries also hold sub-dictionaries, itabs and other derived types; the names match what `go tool nm` prints (see Internals). Values and output are from the real program.",
    ),
  },
  internals: md(
    "### Spec guarantee",
    "The spec says only what generic code *means*: an instantiated function behaves as if the type arguments were substituted. It says nothing about how code is generated. Everything below is a **gc implementation detail** (Go 1.18 through 1.27) and may change.",
    "### GC shapes",
    "A type's **GC shape** is its underlying type, with all pointer types collapsed into one shape. So `int`, `ID` (`type ID int`) and `time.Duration` share `go.shape.int`; `float64` and `Celsius` share `go.shape.float64`; and **every pointer type** shares `go.shape.*uint8`. Each shape gets one compiled body.",
    "### Dictionaries",
    "Each instantiation (each distinct type-argument list) gets a read-only **dictionary**, passed as a hidden first argument. It holds what the shared body can't know from the shape: the exact type descriptors (for `%T`, conversions to `any`, type switches, `reflect`), itabs for calling methods of the constraint, and dictionaries for generic functions this one calls.",
    "Here is the real symbol table of a program that calls `Sum` with `int`, `ID`, `float64` and `Celsius`, and `First` with `*int`, `*string` and `string` (recorded with Go 1.27.5 on linux/amd64; `-gcflags=-l` disables inlining so every body is kept):",
    fence(`$ go build -gcflags=-l -o app . && go tool nm -sort name app | grep ' main\\.'
  4a4920 R main..dict.First[*int]
  4a4930 R main..dict.First[*string]
  4a4940 R main..dict.First[string]
  4a4e60 R main..dict.Sum[float64]
  4a4e20 R main..dict.Sum[int]
  4a4e80 R main..dict.Sum[main.Celsius]
  4a4e40 R main..dict.Sum[main.ID]
  49a160 T main.First[go.shape.*uint8]
  49a140 T main.First[go.shape.string]
  49a180 T main.Sum[go.shape.float64]
  49a1a0 T main.Sum[go.shape.int]
  499ea0 T main.main`, 'text'),
    "Seven instantiations produced seven dictionaries (`R`, read-only data) but only four function bodies (`T`, text). `First[*int]` and `First[*string]` share `go.shape.*uint8`.",
    "### What it costs",
    "- **Operations fixed by the shape** (arithmetic on `go.shape.int`, copying a `go.shape.string`, indexing slices) compile to the same instructions as non-generic code.\n- **Method calls through a constraint** (`x.Less(y)` where `T` is constrained by an interface) look up the method in the dictionary and call it indirectly, much like an interface call. They are usually **not inlined**, and the argument may escape.\n- **Pointer-shaped type arguments** all share one body, so method calls on them always go through the dictionary.",
    "The compiler's inlining diagnostics show the dictionary being passed. For `func ViaGeneric[A Adder](a A, n int) int` called with `*Inc`:",
    fence(`$ go test -c -o /dev/null -gcflags=-m=2 . 2>&1 | grep ViaGeneric
./s.go:25:6: cannot inline ViaGeneric[go.shape.*uint8]: function too complex: cost 86 exceeds budget 80
./s.go:25:6: can inline ViaGeneric[*play.Inc] with cost 64 as: func(*Inc, int) int { return ViaGeneric[go.shape.*uint8](&.dict.ViaGeneric[*play.Inc], a, n) }`, 'text'),
    "`ViaGeneric[*play.Inc]` is a tiny wrapper that calls the shared shape body with `&.dict.ViaGeneric[*play.Inc]`. Inside the shape body, `a.Add(s)` is an indirect call, so the same loop written against the concrete `*Inc` (where `Add` inlines) is faster.",
  ),
  deepDive: md(
    "### Where generics clearly win",
    "Generics avoid **boxing**. Storing an `int` in an `any` usually allocates (the runtime keeps preallocated boxes only for small values such as 0–255). A `[]T` stores values inline. Containers (`Stack[T]`, `Ring[T]`, `Set[K]`) and algorithms over slices (`slices.Sort`, `slices.Index`) get real speedups from this.",
    "### Where they don't",
    "A generic function whose main work is calling methods of its constraint performs roughly like the interface version, because both make an indirect call. If a profile shows such a call is hot, try a concrete-type version for the hot path or pass a function value. Don't assume: benchmark it. (Benchmark numbers recorded on a shared, heavily loaded machine while writing this lesson were too noisy to quote, which is itself a reminder to benchmark on quiet hardware with `-count` and `benchstat`.)",
    "### Measuring allocations",
    fence(`func BenchmarkPush(b *testing.B) {
	s := &Stack[int]{}
	b.ReportAllocs()
	for b.Loop() {
		s.items = s.items[:0]
		s.Push(12345)
	}
}`),
    "Or in a test, `testing.AllocsPerRun(100, f)` returns the average number of allocations per call of `f`, which you can assert on.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"testing"
)

type ID int

// Sum is instantiated for int, ID and float64 below.
// int and ID share one GC shape; float64 gets its own.
func Sum[T ~int | ~float64](xs []T) T {
	var total T
	for _, x := range xs {
		total += x
	}
	return total
}

// Stack[T] stores T values directly in its slice.
type Stack[T any] struct{ items []T }

func (s *Stack[T]) Push(v T) { s.items = append(s.items, v) }

// AnyStack stores interface values: each int must be boxed.
type AnyStack struct{ items []any }

func (s *AnyStack) Push(v any) { s.items = append(s.items, v) }

func main() {
	fmt.Println(Sum([]int{1, 2, 3}), Sum([]ID{4, 5}), Sum([]float64{0.5, 0.25}))

	g := &Stack[int]{items: make([]int, 0, 16)}
	a := &AnyStack{items: make([]any, 0, 16)}

	genericAllocs := testing.AllocsPerRun(100, func() {
		g.items = g.items[:0]
		for i := range 10 {
			g.Push(1000 + i)
		}
	})
	anyAllocs := testing.AllocsPerRun(100, func() {
		a.items = a.items[:0]
		for i := range 10 {
			a.Push(1000 + i)
		}
	})
	fmt.Println("Stack[int] allocs per run:", genericAllocs)
	fmt.Println("AnyStack allocs per run:  ", anyAllocs)
}`,
    expectedOutput: `6 9 0.75
Stack[int] allocs per run: 0
AnyStack allocs per run:   10`,
  },
  walkthrough: [
    { lines: [8, 18], text: "`Sum` is constrained to integer-like and float-like types. In gc, `Sum[int]` and `Sum[ID]` share the `go.shape.int` body; `Sum[float64]` uses `go.shape.float64`. Arithmetic is plain machine arithmetic in both." },
    { lines: [20, 23], text: "`Stack[T]` keeps values in a `[]T`. For `Stack[int]` the backing array holds raw 8-byte integers." },
    { lines: [25, 28], text: "`AnyStack` keeps `[]any`. Each element is an interface value (type word plus data pointer), so an `int` must be **boxed** into a heap cell before it can be stored." },
    { lines: [31, 31], text: "Three instantiations, real results: 6, 9 and 0.75." },
    { lines: [33, 41], text: "`testing.AllocsPerRun` runs the closure 100 times (after a warm-up) and reports the average allocations per run. The slice already has capacity 16, so pushing 10 ints into `Stack[int]` allocates nothing." },
    { lines: [42, 47], text: "Pushing the same 10 values into `AnyStack` allocates once per value: 10 per run. Values from 1000 up are used because the runtime avoids allocating when boxing very small integers." },
    { lines: [48, 49], text: "The difference is the boxing cost that generic containers remove. The counts are deterministic for this program with Go 1.27.5." },
  ],
  mistakes: [
    {
      title: 'Assuming generics are always as fast as hand-written code',
      wrong: `// "Generic, so it's monomorphized and inlined like C++."
func Total[A Adder](items []A) int {
	s := 0
	for _, it := range items {
		s = it.Add(s) // method of the constraint
	}
	return s
}`,
      right: `// Hot path on a known type: concrete code, Add can inline.
func TotalInc(items []*Inc) int {
	s := 0
	for _, it := range items {
		s = it.Add(s)
	}
	return s
}`,
      explanation: "gc does **not** monomorphize per type. For pointer type arguments the body is shared (`go.shape.*uint8`) and `it.Add` is an indirect call through the dictionary, roughly like an interface call. Most code never needs to care; when a profile says it matters, specialize the hot path and measure.",
    },
    {
      title: 'Boxing inside a generic container',
      wrong: `type Ring[T any] struct {
	buf []any // every Put boxes the value
}`,
      right: `type Ring[T any] struct {
	buf []T // values stored inline
}`,
      explanation: "A generic API with `any` storage gets none of the allocation benefit: converting a `T` to `any` still boxes it. Store `T` values directly. The exercise below measures exactly this.",
    },
    {
      title: 'Expecting different types with the same shape to be the same type',
      wrong: `func Kind[T ~int](v T) string {
	return fmt.Sprintf("%T", v) // "they share code, so it's always int"?
}`,
      right: `// Kind(ID(1)) returns "main.ID": the dictionary carries the exact type.`,
      explanation: "Shape sharing is invisible to program semantics. `%T`, type switches, `reflect` and conversions to `any` all see the exact type argument, because the dictionary provides it. Never reason about program *behavior* from shapes; they only affect performance.",
    },
  ],
  bestPractices: [
    "Use generics for containers and slice algorithms: storing `T` inline removes boxing and allocations.",
    "Treat method calls through a type-parameter constraint as costing about as much as an interface call.",
    "Verify performance claims with benchmarks (`b.Loop`, `-benchmem`, `benchstat`) and `testing.AllocsPerRun`, not with assumptions about how generics compile.",
    "Inspect what the compiler did with `-gcflags=-m` and `go tool nm` when you need to know; treat names like `go.shape.int` as unstable implementation details.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'Three named and unnamed number types go through one generic function. What is printed?',
      code: `package main

import "fmt"

type ID int

type Celsius float64

func Describe[T ~int | ~float64](v T) string {
	var zero T
	return fmt.Sprintf("%T(%v) zero=%v", v, v, zero)
}

func main() {
	fmt.Println(Describe(7))
	fmt.Println(Describe(ID(7)))
	fmt.Println(Describe(Celsius(7)))
}`,
      answer: `int(7) zero=0
main.ID(7) zero=0
main.Celsius(7) zero=0`,
      explanation: "`int` and `ID` share one compiled body in gc, but the dictionary supplies the exact type, so `%T` prints `main.ID`. Shapes affect code generation only, never semantics. `Celsius(7)` prints as `7` because `%v` of a whole float64 has no decimal point.",
    },
    {
      kind: 'mcq',
      prompt: 'In the gc compiler, which instantiations of `func First[T any](xs []T) T` share one compiled function body?',
      options: [
        'None: every instantiation gets its own copy',
        '`First[*bytes.Buffer]` and `First[*strings.Builder]`',
        '`First[int]` and `First[string]`',
        'All of them: generics are compiled once, like Java erasure',
      ],
      answer: 1,
      explanation: "All pointer types have the same GC shape (`go.shape.*uint8`), so they share a body. `int` and `string` have different shapes (different size and pointer layout) and get separate bodies.",
    },
    {
      kind: 'mcq',
      prompt: 'What does the hidden dictionary argument of a shape-stenciled function provide?',
      options: [
        'The values of the function\'s arguments',
        'The garbage collector\'s pointer bitmap for the stack frame',
        'Exact type information for the instantiation: type descriptors, method itabs and sub-dictionaries',
        'A cache of previous results, for memoization',
      ],
      answer: 2,
      explanation: "The body knows only the shape. The dictionary tells it the actual type arguments, how to call constraint methods on them, and which dictionaries to pass to generic functions it calls.",
    },
    {
      kind: 'mcq',
      prompt: 'Which change is most likely to remove allocations from a hot path?',
      options: [
        'Replacing `[]any` storage in a container with `[]T` in a generic container',
        'Replacing a concrete `func(*Inc)` with a generic `func[A Adder](A)`',
        'Adding more type parameters to a function',
        'Converting values to `any` before passing them to a generic function',
      ],
      answer: 0,
      explanation: "Storing values as `T` avoids boxing, so `Stack[int]` pushes allocate nothing while `[]any` pushes allocate per value. Making concrete code generic does not make it faster, and converting to `any` reintroduces boxing.",
    },
  ],
  exercises: [
    {
      id: 'l6-generics-implementation-ex1',
      title: 'Make a generic ring buffer allocation-free',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "`Ring[T]` has a generic API, but it stores values in a `[]any`, so every `Put` boxes its argument and allocates. A test uses `testing.AllocsPerRun` to require **zero** allocations per `Put` (with values well above 255).",
        "Change the storage so values are kept as `T`, without changing the API or behavior. `Values` must still return values oldest first.",
      ),
      starter: `package main

import "fmt"

// Ring is a fixed-size ring buffer that overwrites the oldest value when full.
// It works, but every Put allocates. Make Put allocation-free.
type Ring[T any] struct {
	buf   []any // TODO: this forces every value to be boxed
	start int
	n     int
}

func NewRing[T any](size int) *Ring[T] {
	return &Ring[T]{buf: make([]any, size)}
}

// Put appends v, overwriting the oldest value when the ring is full.
func (r *Ring[T]) Put(v T) {
	i := (r.start + r.n) % len(r.buf)
	r.buf[i] = v
	if r.n < len(r.buf) {
		r.n++
	} else {
		r.start = (r.start + 1) % len(r.buf)
	}
}

// Values returns the stored values, oldest first.
func (r *Ring[T]) Values() []T {
	out := make([]T, 0, r.n)
	for k := range r.n {
		out = append(out, r.buf[(r.start+k)%len(r.buf)].(T))
	}
	return out
}

func main() {
	r := NewRing[int](3)
	for i := 1; i <= 5; i++ {
		r.Put(i * 1000)
	}
	fmt.Println(r.Values())
}`,
      solution: `package main

import "fmt"

// Ring is a fixed-size ring buffer that overwrites the oldest value when full.
// Values are stored as T, so Put never allocates.
type Ring[T any] struct {
	buf   []T
	start int
	n     int
}

func NewRing[T any](size int) *Ring[T] {
	return &Ring[T]{buf: make([]T, size)}
}

// Put appends v, overwriting the oldest value when the ring is full.
func (r *Ring[T]) Put(v T) {
	i := (r.start + r.n) % len(r.buf)
	r.buf[i] = v
	if r.n < len(r.buf) {
		r.n++
	} else {
		r.start = (r.start + 1) % len(r.buf)
	}
}

// Values returns the stored values, oldest first.
func (r *Ring[T]) Values() []T {
	out := make([]T, 0, r.n)
	for k := range r.n {
		out = append(out, r.buf[(r.start+k)%len(r.buf)])
	}
	return out
}

func main() {
	r := NewRing[int](3)
	for i := 1; i <= 5; i++ {
		r.Put(i * 1000)
	}
	fmt.Println(r.Values())
}`,
      hints: [
        "The allocation comes from `r.buf[i] = v`, where `v` (a `T`) is converted to `any`.",
        "Change the field to `buf []T` and allocate it with `make([]T, size)`.",
        "Once `buf` is `[]T`, the type assertion `.(T)` in `Values` is no longer needed (and no longer compiles).",
      ],
      check: { type: 'test', testCode: `package main

import (
	"slices"
	"testing"
)

func TestRingValues(t *testing.T) {
	r := NewRing[string](2)
	if got := r.Values(); len(got) != 0 {
		t.Fatalf("empty ring Values() = %v", got)
	}
	r.Put("a")
	r.Put("b")
	r.Put("c")
	if got := r.Values(); !slices.Equal(got, []string{"b", "c"}) {
		t.Fatalf("Values() = %q, want [b c]", got)
	}
}

func TestPutDoesNotAllocate(t *testing.T) {
	r := NewRing[int](8)
	i := 0
	allocs := testing.AllocsPerRun(100, func() {
		r.Put(100000 + i)
		i++
	})
	if allocs != 0 {
		t.Fatalf("Put allocates %.1f times per call, want 0 (values are being boxed into interfaces)", allocs)
	}
	if got := r.Values(); len(got) != 8 || got[7] != 100000+i-1 {
		t.Fatalf("after many Puts, Values() = %v", got)
	}
}` },
      expectedOutputDescription: '`TestRingValues` and `TestPutDoesNotAllocate` pass.',
    },
  ],
  summary: [
    'gc compiles generics with GC-shape stenciling: one body per shape, plus a read-only dictionary per instantiation.',
    'Types with the same underlying type share a shape, and all pointer types share one shape.',
    'Shape-fixed operations (arithmetic, copying, indexing) are as fast as non-generic code.',
    'Method calls through a constraint go through the dictionary, much like interface calls, and usually aren\'t inlined.',
    'Generics remove boxing: a []T container doesn\'t allocate per element the way []any does.',
    'All of this is an implementation detail; semantics (%T, reflect, type switches) always see the exact type.',
  ],
  furtherReading: [
    { title: 'Go blog: An Introduction To Generics', url: 'https://go.dev/blog/intro-generics', kind: 'blog' },
    { title: 'Design: Generics implementation - GC Shape Stenciling', url: 'https://github.com/golang/proposal/blob/master/design/generics-implementation-gcshape.md', kind: 'repo' },
    { title: 'Design: Go 1.18 implementation of generics via dictionaries and gcshape stenciling', url: 'https://github.com/golang/proposal/blob/master/design/generics-implementation-dictionaries-go1.18.md', kind: 'repo' },
    { title: 'Package testing: AllocsPerRun', url: 'https://pkg.go.dev/testing#AllocsPerRun', kind: 'package' },
  ],
  thinking: {
    model:
      'The compiler sorts type arguments by memory shape, compiles one body per shape, and slips a dictionary with the exact type details into every call. Generic code is therefore as fast as hand-written code where the shape decides the work (copying, indexing, arithmetic) and interface-like where it must consult the dictionary (method calls through the constraint).',
    questions: [
      'What shapes do my type arguments have: distinct underlying types, or pointers that all share one shape?',
      'Does the hot loop do shape-fixed work, or does it call methods through the constraint?',
      'Is the alternative boxing values in `any`, which allocates per value?',
      'Has a benchmark compared the generic version with a hand-written one on the real types?',
    ],
    approach: [
      'List the type arguments used on the hot path and group them by shape.',
      'Mark the operations in the loop body that need the dictionary: constraint method calls and type-dependent conversions.',
      'Benchmark generic against concrete code and check allocations with `-benchmem` or testing.AllocsPerRun.',
      'If dictionary calls dominate, pass a function value or hand-specialize only the hottest instantiation.',
    ],
    rulesOfThumb: [
      'A generic container beats a `[]any` one: it removes per-element boxing and allocation.',
      'All pointer type arguments share one body, so constraint method calls on them cost about as much as interface calls.',
      'Do not assume full specialization; measure before hand-specializing.',
      'Treat the stenciling strategy as an implementation detail that may change; write for clarity, then measure.',
    ],
    misconceptions: [
      {
        myth: 'Go generics work like C++ templates, with a fully specialized copy per type.',
        reality: 'gc shares one body per GC shape and passes a dictionary, so specialization is only partial.',
      },
      {
        myth: 'Two types with the same shape become the same type.',
        reality: 'Shape only affects code sharing; `%T`, reflect and type switches always see the exact type.',
      },
    ],
    models: ['measure-before-optimizing', 'name-the-tradeoff', 'predict-then-check'],
  },
}
