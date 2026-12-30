import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l6a.ts'

const traceCode = `package main

import "fmt"

func counter() func() int {
	n := 0
	return func() int {
		n++
		return n
	}
}

func main() {
	c := counter()
	c()
	fmt.Println(c())
}`

const ENV = 'env1'
const FN = 'fn1'

const exampleCode = `package main

import (
	"fmt"
	"strconv"
	"testing"
)

type Shape interface{ Area() int }

type Rect struct{ W, H int }

func (r Rect) Area() int { return r.W * r.H }

var (
	sinkInt  int
	sinkFunc func() int
	sinkStr  string
	sinkBuf  []byte
)

// counter returns a closure; n must outlive the call.
func counter() func() int {
	n := 0
	return func() int { n++; return n }
}

// total calls Area through an interface.
//
//go:noinline
func total(shapes []Shape) int {
	t := 0
	for _, s := range shapes {
		t += s.Area()
	}
	return t
}

// label allocates a new string on every call.
func label(id int) string {
	return "user-" + strconv.Itoa(id)
}

// appendLabel writes into a caller-provided buffer instead.
func appendLabel(dst []byte, id int) []byte {
	dst = append(dst, "user-"...)
	return strconv.AppendInt(dst, int64(id), 10)
}

func main() {
	c := counter()
	c()
	fmt.Println("counter:", c())

	shapes := []Shape{Rect{2, 3}, Rect{4, 5}}
	fmt.Println("total:", total(shapes))
	fmt.Println(label(42), string(appendLabel(nil, 42)))

	buf := make([]byte, 0, 32)
	id := 1000
	allocs := func(f func()) float64 { return testing.AllocsPerRun(100, f) }
	fmt.Println("closure:    ", allocs(func() { sinkFunc = counter() }))
	fmt.Println("label:      ", allocs(func() { id++; sinkStr = label(id) }))
	fmt.Println("appendLabel:", allocs(func() { id++; buf = appendLabel(buf[:0], id) }))
	r := Rect{3, 3}
	fmt.Println("interface:  ", allocs(func() { sinkInt = total([]Shape{r}) }))
}`

export const lesson: Lesson = {
  id: 'l6-escape-analysis-patterns',
  moduleId: 'l6-m03-escape-analysis',
  title: 'Why values escape and how to keep them local',
  minutes: 16,
  objectives: [
    'Recognize the common causes of escape: returned pointers, stores into heap or globals, escaping closures, interface calls, goroutines and unknown or large sizes',
    'Apply the standard fixes: return values, append into caller-owned buffers, avoid boxing in hot loops',
    'Know the size limits that force heap allocation in the gc compiler',
    'Decide when an escape is not worth fixing',
  ],
  skills: ['performance'],
  intro: md(
    "Values escape for a handful of recurring reasons. Once you know them, `-gcflags=-m` output stops being a wall of text and becomes a list of familiar patterns, each with a known fix, or a known reason to leave it alone.",
    "The core rule: a value must go to the heap when **a reference to it may be used after the current function returns**, or when the compiler **can't see** where a reference goes (a call through an interface or function value it can't resolve), or when the value is **too big or of unknown size** for a frame. Every pattern below is one of those three.",
  ),
  analogy: md(
    "A restaurant kitchen (the stack frame) cleans every pan when the order is done. Food that leaves the kitchen in a takeaway box (returned pointer), goes into the shared fridge (global or heap object), is handed to a courier whose route the kitchen doesn't know (interface call, goroutine) or simply doesn't fit on the counter (huge or unknown size) has to be packed for storage. Cheaper alternatives: serve it on the customer's own plate (caller-provided buffer) or hand over a copy instead of the pan (return a value).",
  ),
  visual: {
    spec: {
      kind: 'exec',
      props: {
        title: 'A captured variable outlives its function, so it moves to the heap',
        code: traceCode,
        steps: [
          {
            line: 6,
            note: '`counter` declares `n`. The closure below captures `n` by reference and is returned, so `-gcflags=-m` reports `moved to heap: n`.',
            frames: [{ func: 'main', vars: [] }, { func: 'counter', vars: [{ name: 'n', type: '*int (heap)', value: ENV, pointsTo: ENV }] }],
            heap: [{ id: ENV, label: 'n (moved to heap)', fields: [{ name: 'n', type: 'int', value: '0', changed: true }] }],
          },
          {
            line: 7,
            note: 'The function literal is a closure value: code pointer plus a reference to `n`. It is returned, so `func literal escapes to heap`.',
            frames: [{ func: 'main', vars: [] }, { func: 'counter', vars: [{ name: 'n', type: '*int (heap)', value: ENV, pointsTo: ENV }] }],
            heap: [
              { id: ENV, label: 'n (moved to heap)', fields: [{ name: 'n', type: 'int', value: '0' }] },
              { id: FN, label: 'closure', fields: [{ name: 'F', type: 'code', value: 'counter.func1' }, { name: '&n', type: '*int', value: ENV, pointsTo: ENV, changed: true }] },
            ],
          },
          {
            line: 14,
            note: '`counter`\'s frame is gone; `c` holds the closure, which still reaches `n`. Two heap allocations per `counter()` call.',
            frames: [{ func: 'main', vars: [{ name: 'c', type: 'func() int', value: FN, pointsTo: FN, changed: true }] }],
            heap: [
              { id: ENV, label: 'n (moved to heap)', fields: [{ name: 'n', type: 'int', value: '0' }] },
              { id: FN, label: 'closure', fields: [{ name: 'F', type: 'code', value: 'counter.func1' }, { name: '&n', type: '*int', value: ENV, pointsTo: ENV }] },
            ],
          },
          {
            line: 8,
            note: 'Calling `c()` increments the shared heap `n`.',
            frames: [{ func: 'main', vars: [{ name: 'c', type: 'func() int', value: FN, pointsTo: FN }] }, { func: 'counter.func1', vars: [] }],
            heap: [
              { id: ENV, label: 'n (moved to heap)', fields: [{ name: 'n', type: 'int', value: '1', changed: true }] },
              { id: FN, label: 'closure', fields: [{ name: 'F', type: 'code', value: 'counter.func1' }, { name: '&n', type: '*int', value: ENV, pointsTo: ENV }] },
            ],
          },
          {
            line: 16,
            note: 'The second call sees the same `n` and returns 2.',
            frames: [{ func: 'main', vars: [{ name: 'c', type: 'func() int', value: FN, pointsTo: FN }] }],
            heap: [
              { id: ENV, label: 'n (moved to heap)', fields: [{ name: 'n', type: 'int', value: '2', changed: true }] },
              { id: FN, label: 'closure', fields: [{ name: 'F', type: 'code', value: 'counter.func1' }, { name: '&n', type: '*int', value: ENV, pointsTo: ENV }] },
            ],
            output: '2\n',
          },
        ],
      },
    },
    caption: md(
      "A conceptual picture of what `-gcflags=-m` reports for a returned closure: `moved to heap: n` and `func literal escapes to heap`. The closure layout (code pointer plus captured references) is a gc implementation detail; when `counter` is inlined into a caller that keeps the closure local, the compiler can keep both on the stack. Addresses and ids are illustrative.",
    ),
  },
  internals: md(
    "### The patterns (gc implementation behavior)",
    "1. **Returning a pointer** to a local (`return &x`, `return &T{}`): the value outlives the frame. Fix where it matters: return the value (`T`) if it's small, or let the caller pass a `*T` to fill.\n2. **Storing a pointer somewhere longer-lived**: a global, a field of a heap object, a map, a channel send. The stored value escapes.\n3. **Escaping closures**: a closure that is returned, stored, or started with `go` captures its variables by reference, so they move to the heap. A closure only called locally (like `sort.Slice`'s less func, when the callee's parameter doesn't escape) stays on the stack.\n4. **Interface method calls and conversions**: when `s.Area()` is called through an interface, the compiler doesn't know which method runs, so it assumes the receiver data may leak (`leaking param content: shapes`). Values converted to interfaces then need heap boxes (except small/constant values). If the compiler can **devirtualize** (it knows the dynamic type, sometimes helped by PGO), the escape can disappear.\n5. **Unknown or large size**: `make([]T, n)` with a non-constant `n`, or anything over the compiler's limits: 128 KiB for explicitly declared variables, 64 KiB for implicit ones such as `new`, `&T{}` and `make`. (Recent releases keep small variable-size `make`s on the stack: with Go 1.27.5 we measured `make([]byte, n)` that doesn't escape at 0 allocations up to 32 bytes and 1 allocation from 33 bytes.)\n6. **`append` growth** on a slice whose backing array escapes, and string building with `+` or `fmt.Sprintf`, which create new heap objects.",
    "### Real output for the example (excerpt)",
    "Recorded with Go 1.27.5, `go build -gcflags=-m` (inlining lines removed):",
    fence(`./main.go:24:2: moved to heap: n
./main.go:25:9: func literal escapes to heap
./main.go:31:12: leaking param content: shapes
./main.go:41:17: "user-" + ~r0 escapes to heap
./main.go:45:18: leaking param: dst to result ~r0 level=0
./main.go:59:13: make([]byte, 0, 32) does not escape
./main.go:66:70: r escapes to heap`, 'text'),
    "`leaking param: dst to result` is the good kind of leak: `appendLabel` returns what it was given, so whether `dst` escapes is decided by the *caller*. That's the trick behind the `strconv.Append*`, `fmt.Appendf` and `binary.Append` family of APIs.",
    "### When not to care",
    "An escape costs an allocation (tens of nanoseconds) and some GC work. In code that runs once per request or less, that's noise compared to I/O. Fix escapes only on paths a profile shows as allocation-heavy, and keep the API idiomatic elsewhere: constructors returning `*T`, functions taking `io.Writer`, errors as interfaces.",
  ),
  deepDive: md(
    "### Goroutines",
    "`go f(&x)` or `go func() { use(x) }()` makes `x` escape: the new goroutine has its own stack and may outlive the current frame. Pass values (`go f(x)`) when the goroutine doesn't need to share the variable.",
    "### Method values",
    "`f := obj.Method` creates a closure binding `obj`. Stored or passed to something that retains it, it allocates. In hot loops, call the method directly.",
    "### Fixed-size arrays as scratch space",
    "A local `var buf [64]byte` used as `buf[:0]` scratch space stays on the stack as long as the slice doesn't escape. Combined with append-style APIs it avoids allocations entirely: `b := strconv.AppendInt(buf[:0], n, 10)`. If you then write `string(b)` you allocate one string; `w.Write(b)` doesn't.",
  ),
  example: {
    runnable: true,
    code: exampleCode,
    expectedOutput: `counter: 2
total: 26
user-42 user-42
closure:     2
label:       2
appendLabel: 0
interface:   1`,
  },
  walkthrough: [
    { lines: [22, 26], text: "The returned closure captures `n`: `moved to heap: n` plus `func literal escapes to heap`. Measured: 2 allocations per `counter()` call." },
    { lines: [28, 37], text: "`s.Area()` is a dynamic call, so the compiler assumes the receiver data may be retained: `leaking param content: shapes`. Every `Rect` put into the `[]Shape` therefore needs a heap box: 1 allocation for one shape." },
    { lines: [39, 42], text: "`strconv.Itoa(1001)` allocates the digits and `+` allocates the concatenated result: 2 allocations. (Small numbers below 100 would come from a static table in `strconv`.)" },
    { lines: [44, 48], text: "`appendLabel` writes into the caller's buffer. When the buffer has room (`buf[:0]` with cap 32), it allocates nothing: 0." },
    { lines: [59, 66], text: "Each pattern measured with `testing.AllocsPerRun`. The counts are deterministic for this compiler version, which is what makes them testable." },
  ],
  mistakes: [
    {
      title: 'Returning a pointer to a small struct in a hot path',
      wrong: `//go:noinline
func bounds(xs []int) *Range {
	r := Range{Min: xs[0], Max: xs[0]}
	...
	return &r // moved to heap: r
}`,
      right: `func bounds(xs []int) Range {
	r := Range{Min: xs[0], Max: xs[0]}
	...
	return r // copied to the caller, no heap
}`,
      explanation: "Copying a two- or three-word struct is cheaper than an allocation plus GC work. Return small values by value; reserve pointer returns for large or identity-bearing objects.",
    },
    {
      title: 'Building strings with Sprintf inside a tight loop',
      wrong: `for _, id := range ids {
	key := fmt.Sprintf("user-%d", id) // boxes id, allocates key
	total += scores[key]
}`,
      right: `buf := make([]byte, 0, 32)
for _, id := range ids {
	buf = strconv.AppendInt(append(buf[:0], "user-"...), int64(id), 10)
	total += scores[string(buf)] // lookup with string(buf) doesn't allocate
}`,
      explanation: "`Sprintf` boxes each argument in an interface and allocates the result. The append-style version reuses one buffer, and a map *read* indexed by `string(buf)` is optimized not to allocate. (Writes such as `m[string(buf)]++` do allocate the key string: we measured 1 allocation per call with Go 1.27.5.)",
    },
    {
      title: 'Starting goroutines with pointers to loop-local data',
      wrong: `for _, job := range jobs {
	go process(&job) // job escapes for every iteration
}`,
      right: `for _, job := range jobs {
	go process(job) // pass by value if process doesn't need to mutate
}`,
      explanation: "Since Go 1.22 each iteration has its own `job`, so the pointer version is correct, but every iteration's variable moves to the heap. Passing the value avoids that extra allocation: the copy travels in the small wrapper closure the `go` statement allocates anyway (measured with Go 1.27.5: 1 allocation per `go` statement instead of 2).",
    },
  ],
  bestPractices: [
    "Return small structs by value; offer `AppendX(dst []byte, ...) []byte` style APIs for hot formatting paths.",
    "Keep interfaces at API boundaries, but avoid boxing values into interfaces inside inner loops.",
    "Don't capture variables in closures that are stored or launched as goroutines unless sharing is the point.",
    "Preallocate with a constant size when you know a small upper bound.",
    "Fix escapes only where a profile says allocations matter; then lock the win in with an allocation test.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'Why does `func total(shapes []Shape) int { ... s.Area() ... }` get `leaking param content: shapes`?',
      options: [
        'Because slices always escape',
        'Because the compiler can\'t see which Area method runs, so it must assume the receiver data may be retained',
        'Because total is too large to inline',
        'Because Area has a value receiver',
      ],
      answer: 1,
      explanation: "A dynamic interface call is opaque to escape analysis. It conservatively assumes the method may store its receiver, so the data behind each interface value must be on the heap. Devirtualization (static knowledge of the dynamic type) can remove this.",
    },
    {
      kind: 'predict',
      prompt: 'How many allocations per call? (Deterministic for Go 1.27.)',
      code: `package main

import (
	"fmt"
	"strconv"
	"testing"
)

var sink []byte

//go:noinline
func format(dst []byte, n int) []byte {
	return strconv.AppendInt(append(dst, '#'), int64(n), 10)
}

func main() {
	buf := make([]byte, 0, 64)
	n := 12345
	a := testing.AllocsPerRun(100, func() { sink = format(buf[:0], n) })
	b := testing.AllocsPerRun(100, func() { sink = format(nil, n) })
	fmt.Println(a, b)
}`,
      answer: '0 1',
      explanation: "With a 64-byte buffer there is room, so `append` and `AppendInt` write in place: 0. Starting from `nil`, the first `append` must allocate a backing array (which then has enough capacity for the digits): 1.",
    },
    {
      kind: 'findbug',
      prompt: 'A profile shows `parse` allocating once per call because of one variable. Click the line that makes `tok` escape.',
      code: `package main

type Token struct {
	Kind  int
	Start int
	End   int
}

var last *Token

func parse(src string) int {
	tok := Token{Kind: 1, Start: 0, End: len(src)}
	if tok.End > 10 {
		last = &tok
	}
	return tok.End - tok.Start
}

func main() {
	println(parse("hello"))
}`,
      bugLines: [14],
      explanation: "Storing `&tok` in the package-level `last` lets it outlive `parse`, so `tok` is moved to the heap on *every* call, even when the branch isn't taken. Escape analysis is static: it reasons about all paths. Store a copy (`last = new(Token); *last = tok`, only on that path) or redesign.",
    },
  ],
  exercises: [
    {
      id: 'l6-escape-analysis-patterns-ex1',
      title: 'Make Spread allocation-free',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "`Spread(xs)` returns `max - min` of a non-empty slice using a helper `Compute`, which is marked `//go:noinline` (pretend it is too big to inline). Because `Compute` returns `*Stats`, every call allocates.",
        "Change the code so `Spread` performs **zero heap allocations** and still returns the right answer. Keep `Compute` as a separate, non-inlined function. The test uses `testing.AllocsPerRun`.",
      ),
      starter: `package main

import "fmt"

type Stats struct {
	Min, Max, Sum int
}

//go:noinline
func Compute(xs []int) *Stats {
	s := &Stats{Min: xs[0], Max: xs[0]}
	for _, x := range xs {
		s.Min = min(s.Min, x)
		s.Max = max(s.Max, x)
		s.Sum += x
	}
	return s
}

// Spread returns max(xs) - min(xs) for a non-empty slice.
func Spread(xs []int) int {
	s := Compute(xs)
	return s.Max - s.Min
}

func main() {
	fmt.Println(Spread([]int{4, 9, 1, 7}))
}`,
      solution: `package main

import "fmt"

type Stats struct {
	Min, Max, Sum int
}

//go:noinline
func Compute(xs []int) Stats {
	s := Stats{Min: xs[0], Max: xs[0]}
	for _, x := range xs {
		s.Min = min(s.Min, x)
		s.Max = max(s.Max, x)
		s.Sum += x
	}
	return s
}

// Spread returns max(xs) - min(xs) for a non-empty slice.
func Spread(xs []int) int {
	s := Compute(xs)
	return s.Max - s.Min
}

func main() {
	fmt.Println(Spread([]int{4, 9, 1, 7}))
}`,
      hints: [
        "Run `go build -gcflags=-m` on the starter: which line says `escapes to heap`?",
        "`Stats` is three ints, 24 bytes. Copying it is cheaper than allocating it.",
        "Return `Stats` by value (or have `Spread` pass a pointer to its own local `Stats` for `Compute` to fill).",
      ],
      check: {
        type: 'test',
        testCode: `package main

import "testing"

var sinkSpread int

func TestSpread(t *testing.T) {
	cases := []struct {
		xs   []int
		want int
	}{
		{[]int{4, 9, 1, 7}, 8},
		{[]int{5}, 0},
		{[]int{-3, 3}, 6},
	}
	for _, c := range cases {
		if got := Spread(c.xs); got != c.want {
			t.Errorf("Spread(%v) = %d, want %d", c.xs, got, c.want)
		}
	}
}

func TestSpreadAllocs(t *testing.T) {
	xs := []int{4, 9, 1, 7, 3}
	n := testing.AllocsPerRun(100, func() { sinkSpread = Spread(xs) })
	if n != 0 {
		t.Fatalf("Spread allocates %v times per call, want 0", n)
	}
}`,
      },
      expectedOutputDescription: 'Both tests pass.',
    },
  ],
  summary: [
    'Values escape when a reference may outlive the frame, when the compiler can\'t see where it goes, or when the size is too large or unknown.',
    'Common causes: returned pointers, stores into globals/heap/channels, escaping closures and goroutines, interface calls and conversions, non-constant make.',
    'Fixes: return small values, append into caller-owned buffers, avoid boxing in hot loops, pass values to goroutines.',
    'gc limits: 128 KiB for declared variables, 64 KiB for implicit allocations; small variable-size makes may now stay on the stack.',
    'Only fix escapes a profile cares about, and protect the fix with an allocation test.',
  ],
  furtherReading: [
    { title: 'A Guide to the Go Garbage Collector: Escape analysis', url: 'https://go.dev/doc/gc-guide#Escape_analysis', kind: 'official' },
    { title: 'Go 1.26 release notes: compiler', url: 'https://go.dev/doc/go1.26#compiler', kind: 'official' },
    { title: 'strconv.AppendInt', url: 'https://pkg.go.dev/strconv#AppendInt', kind: 'package' },
  ],
  glossary: ['escape-analysis', 'closure', 'interface-value', 'devirtualization', 'boxing', 'heap-allocation'],
  thinking: {
    model: 'A value escapes when the compiler cannot prove its lifetime ends with the call: because it is returned by pointer, stored somewhere longer-lived, captured by something that outlives the frame, hidden behind an interface, or too big or unknown in size. Each fix is a way to give the compiler that proof back.',
    questions: [
      'Where does this value\'s address go: returned, stored in a heap object or global, captured by a closure or goroutine?',
      'Is it being converted to an interface (fmt, any, an interface method call the compiler cannot see through)?',
      'Is its size unknown at compile time or very large?',
      'Who could own the memory instead: the caller, via a buffer passed in?',
      'Is this function hot enough that fixing the escape will show up in a benchmark?',
    ],
    approach: [
      'Confirm the allocation with a benchmark or AllocsPerRun and locate it with -gcflags=-m.',
      'Classify the cause (returned pointer, stored pointer, closure, goroutine, interface, size).',
      'Apply the matching fix: return by value, take a caller-owned destination (append-style API), avoid boxing in the loop, or give a fixed size.',
      'Measure again and keep the fix only if the benchmark moved and the code is still clear.',
    ],
    rulesOfThumb: [
      'Append-style APIs (func AppendX(dst []byte, ...) []byte) move allocation decisions to the caller, who can reuse buffers.',
      'fmt functions box their arguments; in a hot loop, strconv and a reused buffer avoid that.',
      'Anything a goroutine uses must outlive the current frame, so pointers passed to it escape.',
      'Leave escapes in code that runs rarely; readability wins there.',
    ],
    misconceptions: [
      { myth: 'Using pointers everywhere avoids copying and is therefore faster.', reality: 'Returning small structs by value often avoids an allocation entirely, which costs far more than a copy of a few words.' },
    ],
    models: ['measure-before-optimizing', 'one-owner-per-resource'],
  },
}
