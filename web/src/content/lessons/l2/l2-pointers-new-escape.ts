import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md.ts'

const traceCode = `package main

import "fmt"

type Point struct{ X, Y int }

func newPoint(x, y int) *Point {
	return &Point{X: x, Y: y}
}

func sum(p *Point) int {
	return p.X + p.Y
}

func main() {
	p := Point{X: 1, Y: 2}
	s := sum(&p)
	q := newPoint(3, 4)
	fmt.Println(s, q.X+q.Y)
}`

const P = '0xc000012080'
const pv = { name: 'p', type: 'Point', value: '{1 2}', addr: P }

const escDemo = `package main

type Point struct{ X, Y int }

var global *Point

//go:noinline
func newPoint(x, y int) *Point {
	return &Point{X: x, Y: y}
}

//go:noinline
func sum(p *Point) int {
	return p.X + p.Y
}

//go:noinline
func local() int {
	p := Point{X: 1, Y: 2}
	return sum(&p)
}

//go:noinline
func keep() {
	global = new(Point)
}

//go:noinline
func counter() *int {
	n := 0
	return &n
}

func main() {
	_ = newPoint(1, 2)
	_ = local()
	keep()
	_ = counter()
}`

export const lesson: Lesson = {
  id: 'l2-pointers-new-escape',
  moduleId: 'l2-m10-pointers',
  title: 'new, composite literal addresses and where values live',
  minutes: 12,
  glossary: ['new', 'escape-analysis', 'heap-allocation', 'stack-allocation', 'composite-literal', 'address-operator'],
  objectives: [
    'Create pointers with `new(T)`, `&T{...}`, `&x` and, since Go 1.26, `new(expr)`',
    'Know which expressions are addressable and which `&` rejects',
    'Read `go build -gcflags=-m` output: "escapes to heap", "does not escape", "moved to heap"',
    'Measure heap allocations with `testing.AllocsPerRun` instead of guessing',
  ],
  skills: ['fundamentals', 'performance'],
  intro: md(
    "There are several ways to get a pointer in Go: take the address of a variable (`&x`), of a composite literal (`&Point{1, 2}`), or ask `new` for a fresh zeroed variable (`new(Point)`). Since **Go 1.26**, `new` also accepts an expression, `new(42)`, which finally gives a one-step way to point at a value of a basic type.",
    "None of these say *where* the variable lives. The spec has no stack or heap. The gc compiler decides with **escape analysis**: if a variable can't be referenced after its function returns, it stays on the cheap stack; otherwise it goes to the heap, where the garbage collector manages it.",
    "This lesson connects the syntax to that decision. Knowing it matters in hot code paths, where heap allocations dominate cost, and it removes the C-programmer worry about returning `&local`.",
  ),
  analogy: md(
    "The stack is a desk you clear at the end of every task; the heap is a filing cabinet that a janitor (the GC) periodically tidies. You don't choose where your papers go. An assistant (escape analysis) looks at each paper: if anyone will still need it after you finish the task, it goes in the cabinet; otherwise it stays on the desk and is swept away for free.",
  ),
  visual: {
    spec: {
      kind: 'exec',
      props: {
        title: 'A pointer that stays local vs one that outlives its frame',
        code: traceCode,
        steps: [
          { line: 16, note: '`p` is a local `Point` in `main`\'s frame.', frames: [{ func: 'main', vars: [{ ...pv, changed: true }] }] },
          { line: 12, note: '`sum(&p)` passes the address of `main`\'s `p`. `sum` only reads through it and keeps no copy, so `p` does **not** escape: it can stay on the stack.', frames: [{ func: 'main', vars: [pv] }, { func: 'sum', vars: [{ name: 'p', type: '*Point', value: P, pointsTo: P, changed: true }] }] },
          { line: 17, note: '`sum` returns 3; its pointer parameter is gone. Nothing refers to `p` from outside `main`.', frames: [{ func: 'main', vars: [pv, { name: 's', type: 'int', value: '3', changed: true }] }] },
          { line: 7, note: '`newPoint(3, 4)` builds a `Point`...', frames: [{ func: 'main', vars: [pv, { name: 's', type: 'int', value: '3' }] }, { func: 'newPoint', vars: [{ name: 'x', type: 'int', value: '3', changed: true }, { name: 'y', type: 'int', value: '4', changed: true }] }] },
          { line: 8, note: '...and returns its address. The value must outlive `newPoint`\'s frame, so in this model it is placed on the **heap**.', frames: [{ func: 'main', vars: [pv, { name: 's', type: 'int', value: '3' }] }, { func: 'newPoint', vars: [{ name: 'x', type: 'int', value: '3' }, { name: 'y', type: 'int', value: '4' }] }], heap: [{ id: 'pt', label: 'Point', fields: [{ name: 'X', type: 'int', value: '3', changed: true }, { name: 'Y', type: 'int', value: '4', changed: true }] }] },
          { line: 18, note: '`newPoint`\'s frame is gone; `q` keeps the `Point` alive.', frames: [{ func: 'main', vars: [pv, { name: 's', type: 'int', value: '3' }, { name: 'q', type: '*Point', value: '0xc000014090', pointsTo: 'pt', changed: true }] }], heap: [{ id: 'pt', label: 'Point', fields: [{ name: 'X', type: 'int', value: '3' }, { name: 'Y', type: 'int', value: '4' }] }] },
          { line: 19, note: 'Prints `3 7`.', frames: [{ func: 'main', vars: [pv, { name: 's', type: 'int', value: '3' }, { name: 'q', type: '*Point', value: '0xc000014090', pointsTo: 'pt' }] }], heap: [{ id: 'pt', label: 'Point', fields: [{ name: 'X', type: 'int', value: '3' }, { name: 'Y', type: 'int', value: '4' }] }], output: '3 7\n' },
        ],
      },
    },
    caption: md(
      "Taking an address does not force a heap allocation; *outliving the frame* does. The heap box is the **model** for a value that escapes. In this exact program the compiler inlines `newPoint` into `main`, sees `q` never leaves `main`, and keeps that `Point` on the stack too. The recorded `-gcflags=-m` output in Internals shows the verdicts with inlining disabled. Addresses are illustrative.",
    ),
  },
  internals: md(
    "### Spec guarantees",
    "- `new(T)` allocates a variable of type `T`, initialized to its zero value, and returns `*T`. Since **Go 1.26**, the operand may instead be an expression: `new(expr)` allocates a variable of the expression's type initialized to its value. An untyped constant gets its default type, so `new(42)` is `*int` and `new(1.5)` is `*float64`.\n- `&x` requires `x` to be **addressable**: a variable, a pointer indirection, a slice index, a field of an addressable struct, or an array index of an addressable array. As a special exception, `&` may be applied to a composite literal (`&Point{}`), which allocates a new variable.\n- You cannot take the address of constants, function results or map elements.\n- Variables live as long as they are reachable. Storage location is not specified.",
    "### gc implementation detail: recorded escape analysis",
    "With inlining disabled by `//go:noinline` (a compiler directive, used here only to make each verdict visible), this program:",
    fence(escDemo),
    "produces, with `go build -gcflags=-m` on Go 1.27.5:",
    fence(`./main.go:9:9: &Point{...} escapes to heap
./main.go:13:10: p does not escape
./main.go:25:14: new(Point) escapes to heap
./main.go:30:2: moved to heap: n`, 'text'),
    "- `&Point{...} escapes to heap`: the address is returned.\n- `p does not escape`: `sum`'s parameter is only read, so callers may pass addresses of stack variables. `local`'s `p` gets no message: it stays on the stack.\n- `new(Point) escapes to heap`: stored in a package-level variable.\n- `moved to heap: n`: a local variable whose address is returned is allocated on the heap from the start.",
    "Common causes of escape: returning a pointer, storing it in a global, a heap object, or a channel, capturing it in a closure that outlives the call, and passing values to functions taking `any` or interfaces the compiler can't see through (such as the arguments to `fmt.Println`).",
  ),
  deepDive: md(
    "### `new(expr)` vs the old helper",
    "Optional fields as pointers (`Retries *int` meaning \"unset\" when nil) used to need a helper, since `&3` is illegal:",
    fence(`func ptr[T any](v T) *T { return &v }

cfg := Config{Retries: ptr(3)}       // before Go 1.26
cfg := Config{Retries: new(3)}       // Go 1.26+
cfg := Config{Timeout: new(5 * time.Second)} // *time.Duration`),
    "`new(expr)` requires the module's `go` line to be 1.26 or later; with an older `go` line the 1.27 toolchain reports:",
    fence(`./main.go:6:7: new(42) requires go1.26 or later (-lang was set to go1.25; check go.mod)`, 'text'),
    "### Does it matter?",
    "A heap allocation costs an allocator call now and GC work later; a stack allocation is nearly free. In most code the difference is invisible. In hot loops it adds up, which is why the performance level comes back to this with profiles and benchmarks. Rules of thumb: measure first (`testing.AllocsPerRun`, `-benchmem`), and don't contort code to avoid an allocation that a profile doesn't show.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"testing"
	"time"
)

type Point struct{ X, Y int }

type Config struct {
	Name    string
	Retries *int
	Timeout *time.Duration
}

var sink *Point

//go:noinline
func newPoint(x, y int) *Point {
	return &Point{X: x, Y: y}
}

//go:noinline
func sum(p *Point) int {
	return p.X + p.Y
}

func local() int {
	p := Point{X: 1, Y: 2}
	return sum(&p)
}

func ptr[T any](v T) *T { return &v }

func main() {
	a := new(Point)
	b := &Point{}
	var c Point
	d := &c
	fmt.Println(*a == *b, *d == c, a != b)

	cfg := Config{Name: "api", Retries: new(3), Timeout: new(5 * time.Second)}
	fmt.Println(*cfg.Retries, *cfg.Timeout)
	old := Config{Retries: ptr(3)}
	fmt.Println(*old.Retries)

	fmt.Println(testing.AllocsPerRun(100, func() { sink = newPoint(1, 2) }))
	fmt.Println(testing.AllocsPerRun(100, func() { _ = local() }))
}`,
    expectedOutput: `true true true
3 5s
3
1
0`,
  },
  walkthrough: [
    { lines: [37, 41], text: "Three ways to a `*Point`: `new(Point)`, `&Point{}`, and `&c` of a declared variable. All point at zero `Point`s, so the values compare equal; `a` and `b` are distinct variables, so the pointers differ." },
    { lines: [43, 44], text: "Go 1.26 `new(expr)`: `new(3)` is a `*int` pointing at 3; `new(5 * time.Second)` is a `*time.Duration`. Ideal for optional pointer fields." },
    { lines: [34, 34], text: "The pre-1.26 helper: a generic function returns the address of its parameter (which escapes to the heap)." },
    { lines: [45, 46], text: "Same result with the helper; you'll still see this pattern in older code." },
    { lines: [19, 32], text: "`newPoint` returns an address (escapes); `local` passes `&p` to a function that doesn't retain it (no escape). `//go:noinline` keeps the compiler from inlining them away so the measurement is stable." },
    { lines: [48, 49], text: "`testing.AllocsPerRun` measures heap allocations: 1 per `newPoint` call, 0 for `local`. Measured, not guessed." },
  ],
  mistakes: [
    {
      title: 'Taking the address of a constant, call result or map element',
      wrong: `a := &42
b := &f()
c := &m["k"]`,
      right: `a := new(42)  // Go 1.26+
b := new(f()) // Go 1.26+
v := m["k"]   // copy out of the map
c := &v`,
      explanation: md(
        "Only addressable operands (and composite literals) accept `&`:",
        fence(`./main.go:8:8: invalid operation: cannot take address of 42 (untyped int constant)
./main.go:9:8: invalid operation: cannot take address of f() (value of type int)
./main.go:11:8: invalid operation: cannot take address of m["k"] (map index expression of type int)`, 'text'),
        "Map elements can move when the map grows, so Go forbids pointers to them.",
      ),
    },
    {
      title: 'Believing `new` or `&` decides heap vs stack',
      wrong: `// "use a value, not new(), so it goes on the stack"
p := new(Point) // assumed to be a heap allocation`,
      right: `// Both forms are equivalent; escape analysis decides.
p := new(Point)
q := &Point{}`,
      explanation: "Syntax doesn't choose the location. `new(Point)` used locally can live on the stack; a plain `var p Point` whose address is returned is moved to the heap. Use `-gcflags=-m` to see the real decision.",
    },
    {
      title: 'Returning pointers "for performance"',
      wrong: `func makeColor() *RGB { return &RGB{1, 2, 3} } // 3 bytes behind a pointer`,
      right: `func makeColor() RGB { return RGB{1, 2, 3} } // copied in registers`,
      explanation: "Returning a pointer to a small struct usually forces a heap allocation and adds GC work, which costs far more than copying a few bytes. Use pointers for sharing and mutation; for performance, measure.",
    },
  ],
  bestPractices: [
    "Return `&T{...}` from constructors freely when the type has pointer semantics; it is safe and idiomatic.",
    "Use `new(expr)` (Go 1.26+) for optional pointer fields instead of temporary variables or helpers.",
    "Prefer values for small, immutable data; don't introduce pointers to \"save copying\" without measurements.",
    "Use `go build -gcflags=-m` and `testing.AllocsPerRun` to understand allocations in hot paths.",
    "Never rely on a specific escape decision for correctness; it can change with inlining and compiler versions.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'Go 1.26+ `new(expr)`: what does this print?',
      code: `package main

import "fmt"

func next() int {
	return 7
}

func main() {
	a := new(int)
	b := new(10)
	c := new(next())
	f := new(2.5)
	*a += *b + *c
	fmt.Printf("%d %d %T\\n", *a, *c, f)
}`,
      answer: '17 7 *float64',
      explanation: "`new(int)` points at 0, `new(10)` at 10, `new(next())` at 7, so `*a` becomes 17. The untyped constant 2.5 takes its default type `float64`.",
    },
    {
      kind: 'mcq',
      prompt: 'Which `-gcflags=-m` message do you expect for `func f() *int { x := 1; return &x }`?',
      options: ['`x does not escape`', '`moved to heap: x`', '`&x escapes to stack`', 'No message; returning &x is a compile error'],
      answer: 1,
      explanation: "The address of a local is returned, so the variable must outlive the frame. The compiler reports `moved to heap: x`. Returning `&x` is perfectly legal in Go.",
    },
    {
      kind: 'mcq',
      prompt: 'Which expression does NOT compile?',
      options: ['`&Point{1, 2}`', '`&arr[0]` for an array variable `arr`', '`&m["k"]` for a map `m`', '`&s[2]` for a slice `s`'],
      answer: 2,
      explanation: "Map elements are not addressable. Composite literals have a special exception; array elements of addressable arrays and slice elements are addressable.",
    },
    {
      kind: 'findbug',
      prompt: 'This file has `go 1.25` in its go.mod. Click the line the compiler rejects.',
      code: `package main

import "fmt"

type Opts struct{ Limit *int }

func main() {
	n := 5
	o := Opts{Limit: &n}
	p := Opts{Limit: new(10)}
	fmt.Println(*o.Limit, *p.Limit)
}`,
      bugLines: [10],
      explanation: "`new(10)` needs language version 1.26 or later: `new(10) requires go1.26 or later (-lang was set to go1.25; check go.mod)`. `&n` works in every version.",
    },
  ],
  exercises: [
    {
      id: 'l2-pointers-new-escape-ex1',
      title: 'Optional settings',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "`Options` uses pointer fields so \"not set\" (nil) differs from zero. Implement:",
        "- `Defaults() Options` returning `Workers` = 4 and `Verbose` = false, both **set** (non-nil)\n- `Merge(base, override Options) Options` returning `base` with every non-nil field of `override` applied. Fields of the result must not alias `override`'s variables (copy the value into a new variable, e.g. with `new(*override.Workers)`).",
      ),
      starter: `package main

import "fmt"

type Options struct {
	Workers *int
	Verbose *bool
}

func Defaults() Options {
	// TODO
	return Options{}
}

func Merge(base, override Options) Options {
	// TODO
	return base
}

func main() {
	o := Merge(Defaults(), Options{Verbose: new(true)})
	fmt.Println(*o.Workers, *o.Verbose)
}`,
      solution: `package main

import "fmt"

type Options struct {
	Workers *int
	Verbose *bool
}

func Defaults() Options {
	return Options{Workers: new(4), Verbose: new(false)}
}

func Merge(base, override Options) Options {
	out := base
	if override.Workers != nil {
		out.Workers = new(*override.Workers)
	}
	if override.Verbose != nil {
		out.Verbose = new(*override.Verbose)
	}
	return out
}

func main() {
	o := Merge(Defaults(), Options{Verbose: new(true)})
	fmt.Println(*o.Workers, *o.Verbose)
}`,
      hints: [
        "`new(4)` and `new(false)` create set fields in one step (Go 1.26+).",
        "Start from `out := base` and replace a field only when the override's pointer is non-nil.",
        "`new(*override.Workers)` copies the value into a fresh variable, so later changes to the override don't leak in.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import "testing"

func TestDefaults(t *testing.T) {
	d := Defaults()
	if d.Workers == nil || *d.Workers != 4 || d.Verbose == nil || *d.Verbose {
		t.Fatalf("Defaults() = %+v", d)
	}
}

func TestMerge(t *testing.T) {
	ov := Options{Workers: new(8)}
	m := Merge(Defaults(), ov)
	if *m.Workers != 8 || *m.Verbose {
		t.Fatalf("merge result wrong: workers=%d verbose=%v", *m.Workers, *m.Verbose)
	}
	if m.Workers == ov.Workers {
		t.Fatal("result must not share the override's variable")
	}
	*ov.Workers = 99
	if *m.Workers != 8 {
		t.Fatal("changing the override changed the merged result")
	}
	m2 := Merge(Defaults(), Options{})
	if *m2.Workers != 4 {
		t.Fatal("empty override should keep defaults")
	}
}`,
      },
      expectedOutputDescription: '`TestDefaults` and `TestMerge` pass.',
    },
  ],
  summary: [
    '`new(T)`, `&T{...}` and `&x` all give pointers; `new(expr)` (Go 1.26) points at a value directly.',
    '`&` needs an addressable operand or a composite literal; not constants, call results or map elements.',
    'Escape analysis (gc implementation detail) puts variables that outlive their frame on the heap, others on the stack.',
    'Read `-gcflags=-m`: "escapes to heap", "does not escape", "moved to heap: x".',
    'Measure allocations (`testing.AllocsPerRun`) before optimizing.',
  ],
  furtherReading: [
    { title: 'Language spec: Allocation (new)', url: 'https://go.dev/ref/spec#Allocation', kind: 'spec' },
    { title: 'Language spec: Address operators', url: 'https://go.dev/ref/spec#Address_operators', kind: 'spec' },
    { title: 'Go 1.26 release notes', url: 'https://go.dev/doc/go1.26', kind: 'official' },
    { title: 'A Guide to the Go Garbage Collector: Escape analysis', url: 'https://go.dev/doc/gc-guide#Escape_analysis', kind: 'official' },
    { title: 'Go FAQ: Stack or heap?', url: 'https://go.dev/doc/faq#stack_or_heap', kind: 'official' },
  ],
  thinking: {
    model:
      "Syntax decides that you get a pointer; the compiler decides where the variable lives. Escape analysis asks one question per variable, \"can anything still reach this after the function returns?\", and only a yes sends it to the heap.",
    questions: [
      'Is the thing I want to point at addressable (a variable, field, slice element or composite literal)?',
      'Does the pointer outlive the function: returned, stored in a field, global, interface or channel, or captured by a goroutine?',
      'Is this a hot path where an extra allocation per call matters?',
      'What does `go build -gcflags=-m` actually say about this line?',
      'Do I need a pointer for sharing or mutation, or am I using one out of habit?',
    ],
    approach: [
      'Choose the form: `&x` for an existing variable, `&T{...}` for a new struct, `new(T)` for a zeroed value.',
      'If `&` is rejected, copy the value into a local variable first (map elements, call results and constants are not addressable).',
      'Ask whether the pointer escapes: returned, stored somewhere long-lived, converted to an interface, or captured by a goroutine.',
      'Confirm with `-gcflags=-m` and count allocations with `testing.AllocsPerRun` or `go test -benchmem`.',
      'Only restructure (return values, pass buffers in) if the measurement shows the allocation matters.',
    ],
    rulesOfThumb: [
      'Returning a small struct by value is usually as fast as, or faster than, returning a pointer to it.',
      'Converting a value to an interface (including passing it to `fmt.Println`) often makes it escape.',
      'Escape decisions can change between compiler versions; never build correctness on them, only performance.',
      'Taking `&local` and returning it is safe in Go; the compiler moves the variable to the heap.',
    ],
    misconceptions: [
      {
        myth: '`new` and `&` put things on the heap; plain variables live on the stack.',
        reality: 'The spec has no stack or heap. The compiler decides from how the variable is used, not from how it was created.',
      },
      {
        myth: 'Returning a pointer to a local variable is a dangling-pointer bug, as in C.',
        reality: 'It is safe. The variable escapes to the heap and lives as long as something references it.',
      },
    ],
    models: ['measure-before-optimizing', 'run-it-in-your-head'],
  },
}
