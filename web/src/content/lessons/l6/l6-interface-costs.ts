import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l6b.ts'

const exStarter = `package main

import "fmt"

type Metric struct {
	Name  string
	Value float64
}

// Recorder keeps the most recent metrics in a fixed-size ring.
type Recorder struct {
	buf []any
	n   int
}

func NewRecorder(size int) *Recorder { return &Recorder{buf: make([]any, size)} }

// Record is called on every request.
func (r *Recorder) Record(m Metric) {
	r.buf[r.n%len(r.buf)] = m
	r.n++
}

// Last returns the most recently recorded metric.
func (r *Recorder) Last() Metric {
	return r.buf[(r.n-1)%len(r.buf)].(Metric)
}

func main() {
	r := NewRecorder(4)
	r.Record(Metric{"latency_ms", 12.5})
	r.Record(Metric{"latency_ms", 9})
	fmt.Println(r.Last())
}`

const exSolution = `package main

import "fmt"

type Metric struct {
	Name  string
	Value float64
}

// Recorder keeps the most recent metrics in a fixed-size ring.
type Recorder struct {
	buf []Metric
	n   int
}

func NewRecorder(size int) *Recorder { return &Recorder{buf: make([]Metric, size)} }

// Record is called on every request.
func (r *Recorder) Record(m Metric) {
	r.buf[r.n%len(r.buf)] = m
	r.n++
}

// Last returns the most recently recorded metric.
func (r *Recorder) Last() Metric {
	return r.buf[(r.n-1)%len(r.buf)]
}

func main() {
	r := NewRecorder(4)
	r.Record(Metric{"latency_ms", 12.5})
	r.Record(Metric{"latency_ms", 9})
	fmt.Println(r.Last())
}`

export const lesson: Lesson = {
  id: 'l6-interface-costs',
  moduleId: 'l6-m15-interface-internals',
  title: 'Costs and pitfalls of interfaces',
  minutes: 14,
  glossary: ['boxing', 'devirtualization', 'itab', 'pgo', 'inlining'],
  objectives: [
    'Predict which conversions to an interface allocate, and confirm with testing.AllocsPerRun',
    'Explain why interface calls block inlining and push arguments to the heap',
    'Recognize when the compiler devirtualizes an interface call',
    'Avoid the typed-nil error and other interface pitfalls in hot and error paths',
  ],
  skills: ['interfaces', 'performance'],
  intro: md(
    "Interfaces are Go's main abstraction tool, and in most code their cost is irrelevant. In hot paths, though, three costs show up in profiles: **boxing** (converting a non-pointer value to an interface may heap-allocate a copy), **lost inlining** (a call through an itab is indirect, so the compiler can't inline it or see what it does with its arguments), and **escape pessimism** (because the callee is unknown, arguments passed to interface methods are assumed to escape).",
    "None of these are reasons to avoid interfaces. They are reasons to know where the boundaries are: keep hot inner loops and per-request containers concrete, accept interfaces at API edges, and let the compiler devirtualize where it can. This lesson measures each cost with real allocation counts and compiler output.",
  ),
  analogy: md(
    "Calling through an interface is like ordering through a switchboard instead of calling a colleague's direct line. The switchboard works for everyone, but each call takes an extra hop, you can't shout across the desk (inline), and anything you hand over has to be packed in a box that can travel anywhere (escape). If you always call the same person in a tight loop, get their direct number.",
  ),
  visual: {
    spec: {
      kind: 'interface',
      props: {
        interfaces: [
          { name: 'fmt.Stringer', methods: [{ sig: 'String() string' }] },
          { name: 'Adder', methods: [{ sig: 'Add(n int) int' }] },
          { name: 'error', methods: [{ sig: 'Error() string' }] },
        ],
        types: [
          { name: 'Point', methods: [{ sig: 'String() string', receiver: 'value' }] },
          { name: 'Base', methods: [{ sig: 'Add(n int) int', receiver: 'value' }] },
          { name: 'MyErr', methods: [{ sig: 'Error() string', receiver: 'pointer' }] },
        ],
      },
    },
    caption: md(
      "`Point` and `Base` satisfy their interfaces as values: storing them boxes a copy (the data word points to it). `*MyErr` satisfies `error` only as a pointer, which fits the data word directly but brings the typed-nil trap: store a nil `*MyErr` in an `error` and inspect the result.",
    ),
  },
  internals: md(
    "### Boxing: when conversion allocates (gc implementation)",
    "Converting a value to an interface needs a pointer for the data word. Recorded with `testing.AllocsPerRun` (the example below):",
    fence(`int 7 -> any:      0     small integers 0..255: shared static table
int 1000 -> any:   1     heap copy of the int
Point -> any:      1     heap copy of the struct
*Point -> any:     0     pointer stored directly
Point -> Stringer: 1     same as any, plus a static itab
const -> any:      0     constants point into read-only data`, 'text'),
    "Note that `-gcflags=-m` reports `small escapes to heap` and `1000 escapes to heap` for the first and last lines, yet they don't allocate: the runtime's small-integer table and read-only constants handle them. Trust `AllocsPerRun` or `-benchmem` for the final answer.",
    "Typical hidden boxing sites: `fmt.Println(x)` and friends (every argument becomes `any`), `[]any` or `map[string]any` containers, `sort.Sort` on a value type, `errors.New` per call, and generic-looking APIs that take `any`.",
    "### Lost inlining and escape pessimism",
    "A call `a.Add(x)` through an interface compiles to an indirect call. The compiler can't inline it, so it can't constant-fold or eliminate checks across the call, and escape analysis records the interface receiver as `leaking param: a` (recorded for `sumIface` below): anything passed in might be stored by an unknown implementation, so pointer arguments must live on the heap.",
    "### Devirtualization",
    "When the compiler **can** see the concrete type, it removes the indirection. In the example, `sumIface(Base(1), 10)` is inlined into `main`, where the argument's type is known, and the compiler reports (recorded):",
    fence(`./main.go:49:46: devirtualizing a.Add to Base`, 'text'),
    "Static devirtualization needs the concrete type at the call site (usually after inlining). PGO adds guarded devirtualization for call sites where the profile shows one dominant type (the PGO lesson). Generics with a type parameter constrained by an interface are another option, though the gc compiler's GC-shape stenciling means calls through the type parameter are often still dynamic for pointer types.",
    "### The typed-nil error",
    "A nil `*MyErr` stored in an `error` has a type word, so `err != nil` is true. The fix is always to return the literal `nil`. In the two-word model the bug is obvious; in code review it is easy to miss, especially when a helper returns a concrete pointer type and the caller assigns it to an `error` variable.",
  ),
  deepDive: md(
    "### Measuring an interface call",
    "Benchmarks of `sumDirect` versus `sumIface` typically show the interface version several times slower **per call** when `Add` is tiny, because the direct version is inlined and the loop collapses to arithmetic. With a method that does real work (a hash, a syscall, JSON encoding) the difference vanishes in the noise. Profile first: an interface call only matters inside a loop that a profile says is hot.",
    "### Avoiding boxing in hot paths",
    "- Keep per-request containers typed: `[]Metric`, not `[]any`.\n- For logging, use `log/slog` with typed attributes (`slog.Int`, `slog.String`), which store small values without boxing.\n- Use generic functions (`func Max[T cmp.Ordered](a, b T) T`) instead of `any` parameters.\n- Return sentinel errors (`var ErrNotFound = errors.New(...)`) instead of building new error values in hot loops.",
    "### Interface method sets and embedding",
    "Embedding an interface in a struct (`type loggingStore struct{ Store }`) adds a layer of dispatch per call and a nil-interface panic if the field is unset. It's a fine decorator pattern; just don't stack ten of them on a hot path.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"testing"
)

type Point struct{ X, Y int }

var sinkAny any
var sinkStringer fmt.Stringer

var small, big = 7, 1000

func (p Point) String() string { return "pt" }

type Adder interface{ Add(int) int }

type Base int

func (b Base) Add(n int) int { return int(b) + n }

func sumDirect(b Base, n int) int {
	s := 0
	for i := range n {
		s = b.Add(s + i)
	}
	return s
}

func sumIface(a Adder, n int) int {
	s := 0
	for i := range n {
		s = a.Add(s + i)
	}
	return s
}

func main() {
	allocs := func(f func()) float64 { return testing.AllocsPerRun(1000, f) }
	p := Point{1, 2}
	fmt.Println("int 7 -> any:     ", allocs(func() { sinkAny = small }))
	fmt.Println("int 1000 -> any:  ", allocs(func() { sinkAny = big }))
	fmt.Println("Point -> any:     ", allocs(func() { sinkAny = p }))
	fmt.Println("*Point -> any:    ", allocs(func() { sinkAny = &p }))
	fmt.Println("Point -> Stringer:", allocs(func() { sinkStringer = p }))
	fmt.Println("const -> any:     ", allocs(func() { sinkAny = 1000 }))

	fmt.Println(sumDirect(Base(1), 10), sumIface(Base(1), 10))
}`,
    expectedOutput: `int 7 -> any:      0
int 1000 -> any:   1
Point -> any:      1
*Point -> any:     0
Point -> Stringer: 1
const -> any:      0
55 55`,
  },
  walkthrough: [
    { lines: [10, 13], text: "Package-level sinks force each conversion to really happen (a value stored in a global must outlive the call). `small` and `big` are variables, so the compiler can't treat them as constants." },
    { lines: [40, 43], text: "`AllocsPerRun` counts heap allocations per call. 7 comes from the runtime's static table of 0–255; 1000 needs a fresh 8-byte allocation." },
    { lines: [44, 46], text: "A struct value is copied to the heap; a pointer goes straight into the data word. Converting to a non-empty interface (`fmt.Stringer`) costs the same: its itab is static." },
    { lines: [47, 47], text: "A constant converted to `any` points into read-only data: no allocation." },
    { lines: [23, 37], text: "Same loop, concrete versus interface receiver. Compiled on its own, `sumIface` can't inline `a.Add` and reports `leaking param: a`." },
    { lines: [49, 49], text: "Inlined into `main` with a known `Base`, the compiler devirtualizes `a.Add` to `Base.Add`. Both print 55." },
  ],
  mistakes: [
    {
      title: 'Hot containers of any',
      wrong: `events := make([]any, 0, n)
for _, e := range batch {
	events = append(events, e) // boxes every Event
}`,
      right: `events := make([]Event, 0, n)
events = append(events, batch...)`,
      explanation: "Each `Event` value stored in `[]any` is copied to the heap, and every read needs a type assertion. Use the concrete type (or a type parameter) for data on hot paths.",
    },
    {
      title: 'Returning a typed nil pointer as error',
      wrong: `func validate(in Input) error {
	var verr *ValidationError
	if in.Name == "" {
		verr = &ValidationError{Field: "name"}
	}
	return verr
}`,
      right: `func validate(in Input) error {
	if in.Name == "" {
		return &ValidationError{Field: "name"}
	}
	return nil
}`,
      explanation: "The first version always returns a non-nil `error` (type word `*ValidationError`, data word nil). Callers see a failure for valid input. Return `nil` literally.",
    },
    {
      title: 'Introducing an interface only for a hot loop\'s single implementation',
      wrong: `type hasher interface{ Sum(b []byte) uint64 }

func index(h hasher, keys [][]byte) { for _, k := range keys { _ = h.Sum(k) } }`,
      right: `func index(h *fnvHasher, keys [][]byte) { for _, k := range keys { _ = h.Sum(k) } }`,
      explanation: "With one implementation, the interface buys nothing but an indirect call per key, no inlining and `leaking param` on the byte slices. Introduce the interface when a second implementation (or a test fake at an API boundary) actually needs it.",
    },
  ],
  bestPractices: [
    "Accept interfaces at API boundaries; keep inner loops and hot containers concrete.",
    "Check boxing with `testing.AllocsPerRun` or `-benchmem`, not just `-m` escape messages.",
    "Pass pointers when storing large values in interfaces, or keep them out of interfaces entirely.",
    "Look for `devirtualizing` in `-gcflags=-m` and consider PGO for dominant-type call sites.",
    "Return literal `nil` for errors and use sentinel errors in hot paths.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'How many allocations per run does each conversion cost?',
      code: `package main

import (
	"fmt"
	"testing"
)

type pair struct{ a, b int64 }

var sink any
var n = 42
var m = 4242
var pr = pair{1, 2}

func main() {
	fmt.Println(testing.AllocsPerRun(100, func() { sink = n }))
	fmt.Println(testing.AllocsPerRun(100, func() { sink = m }))
	fmt.Println(testing.AllocsPerRun(100, func() { sink = &pr }))
	fmt.Println(testing.AllocsPerRun(100, func() { sink = pr }))
}`,
      answer: `0
1
0
1`,
      explanation: "42 is below 256 and comes from the static table; 4242 needs a heap copy. A pointer fits in the data word. A two-field struct is copied to the heap.",
    },
    {
      kind: 'mcq',
      prompt: 'Why is a call through an interface usually more expensive than the call instruction alone suggests?',
      options: [
        'Interface calls take a global lock',
        'The compiler can\'t inline an indirect call, and must assume its arguments escape',
        'Each interface call allocates an itab',
        'Interface calls always go through reflection',
      ],
      answer: 1,
      explanation: "The indirect call itself is cheap. Losing inlining (and the optimizations it enables) and the pessimistic escape analysis are the real costs.",
    },
    {
      kind: 'mcq',
      prompt: 'When does the gc compiler statically devirtualize `x.M()` where `x` is an interface?',
      options: [
        'Never; only PGO can devirtualize',
        'When it can prove the concrete type at that call site, e.g. after inlining a function whose argument has a known type',
        'Whenever the interface has a single method',
        'Whenever the program has only one type implementing the interface',
      ],
      answer: 1,
      explanation: "Static devirtualization needs the concrete type to be visible at the call site. A whole-program \"only one implementation\" analysis isn't done; PGO covers the dynamic case.",
    },
    {
      kind: 'findbug',
      prompt: 'Valid configs are reported as invalid. Click the line responsible.',
      code: `func check(c Config) error {
	var err *ConfigError
	if c.Port == 0 {
		err = &ConfigError{"port"}
	}
	return err
}`,
      bugLines: [6],
      explanation: "Returning the `*ConfigError` variable converts a nil pointer to a non-nil `error`. Return `&ConfigError{...}` inside the `if` and `nil` at the end.",
    },
  ],
  exercises: [
    {
      id: 'l6-interface-costs-ex1',
      title: 'Stop boxing in the metrics ring',
      kind: 'debug',
      difficulty: 'easy',
      prompt: md(
        "`Recorder.Record` runs on every request, and `-benchmem` shows one allocation per call. The ring stores `Metric` values in a `[]any`, so each `Record` boxes a copy on the heap.",
        "Remove the allocation without changing the API (`NewRecorder`, `Record`, `Last`). The test checks results and requires zero allocations per `Record`.",
      ),
      starter: exStarter,
      solution: exSolution,
      hints: [
        "Where does a `Metric` get converted to an interface?",
        "The ring only ever holds `Metric` values; it doesn't need `any`.",
        "Change `buf` to `[]Metric`, allocate it with `make([]Metric, size)`, and drop the type assertion in `Last`.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import "testing"

func TestRecorder(t *testing.T) {
	r := NewRecorder(3)
	for i := range 5 {
		r.Record(Metric{"m", float64(i)})
	}
	if got := r.Last(); got != (Metric{"m", 4}) {
		t.Fatalf("Last() = %v, want {m 4}", got)
	}
}

func TestRecordDoesNotAllocate(t *testing.T) {
	r := NewRecorder(16)
	m := Metric{"latency_ms", 12.5}
	if n := testing.AllocsPerRun(1000, func() { r.Record(m) }); n != 0 {
		t.Fatalf("Record allocates %.0f times per call, want 0", n)
	}
}`,
      },
      expectedOutputDescription: 'Both tests pass: correct results and zero allocations per Record.',
    },
  ],
  summary: [
    'Converting a non-pointer value to an interface usually heap-allocates a copy (small ints, constants and zero values excepted).',
    'Interface calls are indirect: no inlining, and arguments are assumed to escape.',
    'The compiler devirtualizes when the concrete type is visible (often after inlining); PGO handles dominant types.',
    'Keep hot loops and containers concrete; use interfaces at boundaries.',
    'Typed nil in an interface is not nil: return the literal nil.',
  ],
  furtherReading: [
    { title: 'Go FAQ: Why is my nil error value not equal to nil?', url: 'https://go.dev/doc/faq#nil_error', kind: 'official' },
    { title: 'Russ Cox: Go Data Structures: Interfaces', url: 'https://research.swtch.com/interfaces', kind: 'blog' },
    { title: 'Profile-guided optimization (devirtualization)', url: 'https://go.dev/doc/pgo', kind: 'official' },
    { title: 'Package log/slog (allocation-free attributes)', url: 'https://pkg.go.dev/log/slog', kind: 'package' },
  ],
  thinking: {
    model: 'Interfaces buy flexibility with three small taxes: putting a non-pointer value in one may allocate, calling through one is an indirect call the compiler usually cannot inline, and arguments passed to it often escape. Pay them freely at boundaries, and think twice in the innermost loop.',
    questions: [
      'Is this conversion to an interface on a hot path, and does it allocate?',
      'Does this interface have more than one real implementation, or is it there only for a single type?',
      'Can the compiler see the concrete type here, so it can devirtualize the call?',
      'Could this function return a typed nil as an error?',
    ],
    approach: [
      'Measure first: AllocsPerRun and a benchmark on the hot path.',
      'If boxing shows up, store concrete types in hot containers (a []float64 rather than []any) or use generics.',
      'Keep interfaces at module boundaries (storage, transport, logging) where the flexibility is worth it.',
      'Check error-returning functions for paths that return a typed nil pointer.',
    ],
    rulesOfThumb: [
      'Accept interfaces, return concrete types: the caller keeps the option to devirtualize.',
      'Pointer-shaped values go into interfaces without allocation; most other values need one, with small special cases.',
      'An interface call costs a few nanoseconds; that matters only in loops running millions of times.',
      'Generics with type parameters avoid boxing for many container uses.',
    ],
    misconceptions: [
      { myth: 'Interfaces are slow, so avoid them.', reality: 'The cost is small and local; it matters only in very hot code, while interfaces at boundaries make code testable and flexible.' },
    ],
    models: ['small-interfaces', 'measure-before-optimizing', 'name-the-tradeoff'],
  },
}
