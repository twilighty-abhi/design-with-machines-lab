import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l6c.ts'

const traceCode = `package main

import "fmt"

type Vec struct{ X, Y float64 }

func NewVec(x, y float64) *Vec {
	return &Vec{x, y}
}

//go:noinline
func newVecNoInline(x, y float64) *Vec {
	return &Vec{x, y}
}

func main() {
	a := NewVec(1, 2)
	b := newVecNoInline(3, 4)
	fmt.Println(a.X+b.X, a.Y+b.Y)
}`

const A = '0xc000012080'
const heapB = (on = true) => (on ? [{ id: 'hb', label: 'Vec (heap: escaped from newVecNoInline)', fields: [{ name: 'X', type: 'float64', value: '3' }, { name: 'Y', type: 'float64', value: '4' }] }] : [])

const pairStarter = `package main

import (
	"errors"
	"fmt"
)

type Pair struct{ A, B int }

var errNegative = errors.New("negative value")

// NewPair validates and builds a Pair.
func NewPair(a, b int) (*Pair, error) {
	defer func() {}() // "just in case" cleanup hook
	if a < 0 || b < 0 {
		return nil, errNegative
	}
	return &Pair{a, b}, nil
}

func (p *Pair) Sum() int { return p.A + p.B }

func main() {
	p, err := NewPair(2, 3)
	fmt.Println(p.Sum(), err)
}`

export const lesson: Lesson = {
  id: 'l6-inlining',
  moduleId: 'l6-m22-compiler-optimizations',
  title: 'Inlining',
  minutes: 14,
  glossary: ['inlining', 'pgo', 'devirtualization', 'escape-analysis'],
  objectives: [
    'Explain what inlining is and why it matters more for what it enables than for the saved call',
    'Read the compiler\'s inlining decisions and costs with -gcflags=-m and -m=2',
    'Name the things that block inlining (budget, defer, recover, go:noinline) in Go 1.27',
    'Show how inlining lets escape analysis and devirtualization do their work',
    'Use PGO to let hot functions exceed the normal budget',
  ],
  skills: ['performance'],
  intro: md(
    "**Inlining** replaces a function call with a copy of the function's body. The direct saving is the call itself, a few nanoseconds. The real value is what it unlocks: once the body is inside the caller, the compiler can optimize the two together. A pointer returned by a constructor may no longer escape, so the allocation disappears. An interface call may turn into a direct call. Constant arguments fold away whole branches.",
    "That's why Go programmers can write small functions, getters and constructors without paying for them, and why a small change that pushes a hot function over the inlining budget can make a benchmark mysteriously slower. The gc compiler tells you every decision it makes if you ask.",
  ),
  analogy: md(
    "Calling a function is like phoning a colleague for an answer. Inlining is having that colleague sit at your desk: no dialing, but more importantly you can now see the whole problem together. \"Oh, you only need the first number? Then I don't have to fetch the rest.\" The desk has limited space (the budget), so only small colleagues get a seat.",
  ),
  visual: {
    spec: {
      kind: 'exec',
      props: {
        title: 'Same constructor, inlined vs not inlined',
        code: traceCode,
        steps: [
          {
            line: 17,
            note: '`NewVec` was **inlined** into `main`. Its `&Vec{1, 2}` became part of `main`, where escape analysis can see that the pointer never leaves, so the `Vec` lives in `main`\'s own stack frame. There is no `NewVec` frame at all.',
            frames: [{ func: 'main', vars: [
              { name: 'Vec (from inlined NewVec)', type: 'Vec', value: '{1 2}', addr: A, changed: true },
              { name: 'a', type: '*Vec', value: A, pointsTo: A, changed: true },
            ] }],
          },
          {
            line: 13,
            note: '`newVecNoInline` is a real call with its own frame. Inside it the compiler only knows the pointer is returned, so `&Vec{3, 4}` **escapes to the heap**.',
            frames: [
              { func: 'main', vars: [
                { name: 'Vec (from inlined NewVec)', type: 'Vec', value: '{1 2}', addr: A },
                { name: 'a', type: '*Vec', value: A, pointsTo: A },
              ] },
              { func: 'newVecNoInline', vars: [{ name: 'x', type: 'float64', value: '3' }, { name: 'y', type: 'float64', value: '4' }] },
            ],
            heap: heapB(),
          },
          {
            line: 18,
            note: 'Back in `main`, `b` points to the heap object, which the GC will have to collect later.',
            frames: [{ func: 'main', vars: [
              { name: 'Vec (from inlined NewVec)', type: 'Vec', value: '{1 2}', addr: A },
              { name: 'a', type: '*Vec', value: A, pointsTo: A },
              { name: 'b', type: '*Vec', value: '0xc000014090', pointsTo: 'hb', changed: true },
            ] }],
            heap: heapB(),
          },
          {
            line: 19,
            note: 'Both work identically; only the cost differs. 1+3 and 2+4.',
            frames: [{ func: 'main', vars: [
              { name: 'Vec (from inlined NewVec)', type: 'Vec', value: '{1 2}', addr: A },
              { name: 'a', type: '*Vec', value: A, pointsTo: A },
              { name: 'b', type: '*Vec', value: '0xc000014090', pointsTo: 'hb' },
            ] }],
            heap: heapB(),
            output: '4 6\n',
          },
        ],
      },
    },
    caption: md(
      "Placement here matches the compiler's own report for this program (Go 1.27.5, `-gcflags=-m`): `inlining call to NewVec`, then `&Vec{...} does not escape` at line 17, but `&Vec{...} escapes to heap` inside `newVecNoInline`. Addresses are illustrative.",
    ),
  },
  internals: md(
    "### How gc decides (implementation detail, Go 1.27)",
    "The spec says nothing about inlining; it's purely a gc optimization. The compiler assigns each function a **cost**, roughly the number of nodes in its syntax tree, with extra charges: a call to a non-inlinable function costs 57. If the cost is at most the budget of **80** (`inlineMaxBudget` in `cmd/compile/internal/inline/inl.go`), the function is inlinable. Some constructs make a function non-inlinable regardless of size:",
    "- `defer` and `go` statements (\"unhandled op DEFER\")\n- calls to `recover`\n- a `//go:noinline` directive\n- functions with no Go body (assembly)\n- recursion is limited: a recursive function can be inlined once into a caller, but not repeatedly.",
    "Since Go 1.12, **mid-stack inlining** means a function that calls other, non-inlinable functions can itself be inlined, as long as it fits the budget. Before that, only leaf functions were inlined.",
    "### Seeing the decisions",
    "Recorded with Go 1.27.5, `go build -gcflags=-m=2` on a small program (line numbers refer to that program):",
    fence(`./main.go:10:6: can inline point.add with cost 14 as: method(point) func(point) point { return point{...} }
./main.go:12:6: can inline clamp with cost 14 as: func(int, int, int) int { if v < lo { return lo }; ... }
./main.go:22:6: cannot inline normalize: function too complex: cost 120 exceeds budget 80
./main.go:26:6: cannot inline classify: function too complex: cost 96 exceeds budget 80
./main.go:42:6: can inline fact with cost 71 as: func(int) int { if n <= 1 { return 1 }; return n * fact(n - 1) }
./main.go:49:6: cannot inline safeDiv: unhandled op DEFER
./main.go:50:8: cannot inline safeDiv.func1: call to recover
./main.go:60:76: cannot inline fact into main: repeated recursive cycle`, 'text'),
    "`normalize` is just `strings.ToLower(strings.TrimSpace(s))`, two lines, but those two calls are themselves inlined into it and their bodies count toward its cost. Plain `-m` prints the shorter `can inline X` and `inlining call to X` lines, the latter at each call site where it actually happened.",
    "### What inlining enables",
    "**Escape analysis** runs after inlining. A constructor returning `&T{}` always escapes when analyzed alone; inlined into a caller that keeps the pointer local, it doesn't. The example measures exactly that.",
    "**Devirtualization**: when the compiler can see the concrete type behind an interface, it replaces the dynamic call with a direct one, which can then be inlined too. Recorded `-m` output for `total(Square{2})` where `func total(s Shape) float64 { return s.Area() * 2 }`:",
    fence(`./main.go:26:29: inlining call to total
./main.go:26:29: devirtualizing s.Area to Square
./main.go:26:29: inlining call to Square.Area`, 'text'),
    "Inline `total`, discover `s` is a `Square`, call `Square.Area` directly, inline that as well: an interface method call compiled down to a multiply.",
  ),
  deepDive: md(
    "### Profile-guided optimization (Go 1.21+)",
    "With PGO the compiler reads a CPU profile from production (or a representative benchmark) and spends a much larger inlining budget, up to 2000, on **hot** call sites. If a file named `default.pgo` is in the main package's directory, `go build` uses it automatically (`-pgo=auto` is the default since Go 1.21). Recorded experiment with Go 1.27.5: `classify` (cost 96) from above, called in a hot loop:",
    fence(`$ go build -gcflags=-m=2 . 2>&1 | grep classify       # no profile
./main.go:9:6: cannot inline classify: function too complex: cost 96 exceeds budget 80

$ ./app cpu.pprof                                         # collect a CPU profile
$ go build -pgo=cpu.pprof -gcflags=-m=2 . 2>&1 | grep classify
./main.go:9:6: can inline classify with cost 96 as: func(int) string { switch statement; return fmt.Sprintf(...) }
./main.go:33:18: inlining call to classify

$ mv cpu.pprof default.pgo && go build -o app2 . && go version -m app2 | grep pgo
	build	-pgo=/.../default.pgo`, 'text'),
    "The Go team reports typical improvements of 2–14% from PGO, mostly from this inlining and from devirtualizing hot interface calls. Commit `default.pgo` to the repo and refresh it from production occasionally.",
    "### Directives and flags",
    "- `//go:noinline` keeps a function out-of-line. Use it in benchmarks and for reading assembly, rarely in real code.\n- `-gcflags=-l` disables inlining for a build (debugging); `-gcflags=all=-l` for all packages.\n- There is no `//go:inline` directive; you influence inlining by keeping hot functions small and moving rare paths into separate functions.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"testing"
)

type Vec struct{ X, Y, Z float64 }

// NewVec is small, so the compiler inlines it into callers.
func NewVec(x, y, z float64) *Vec {
	return &Vec{x, y, z}
}

// newVecNoInline is identical but may not be inlined.
//
//go:noinline
func newVecNoInline(x, y, z float64) *Vec {
	return &Vec{x, y, z}
}

func (v *Vec) Dot(w *Vec) float64 {
	return v.X*w.X + v.Y*w.Y + v.Z*w.Z
}

var sink float64

func main() {
	inlined := testing.AllocsPerRun(1000, func() {
		a, b := NewVec(1, 2, 3), NewVec(4, 5, 6)
		sink = a.Dot(b)
	})
	notInlined := testing.AllocsPerRun(1000, func() {
		a, b := newVecNoInline(1, 2, 3), newVecNoInline(4, 5, 6)
		sink = a.Dot(b)
	})
	fmt.Println("allocations per call, inlined:", inlined)
	fmt.Println("allocations per call, not inlined:", notInlined)
	fmt.Println("dot product:", sink)
}`,
    expectedOutput: `allocations per call, inlined: 0
allocations per call, not inlined: 2
dot product: 32`,
  },
  walkthrough: [
    { lines: [10, 20], text: "Two identical constructors. Each returns a pointer, so analyzed on its own, `&Vec{...}` escapes. The `//go:noinline` line must directly precede the function, with the doc comment above it." },
    { lines: [22, 24], text: "`Dot` takes pointers but doesn't keep them (`-m` reports `v does not escape`, `w does not escape`), and it's inlinable too." },
    { lines: [29, 32], text: "Here `NewVec` and `Dot` are both inlined into the closure. The compiler sees the whole lifetime of both `Vec`s, so it keeps them on the stack: 0 allocations." },
    { lines: [33, 36], text: "The non-inlined constructor must return a heap pointer, because it can't know what the caller will do with it: 2 allocations per call, and future GC work." },
    { lines: [37, 39], text: "Same result either way (1·4 + 2·5 + 3·6 = 32); only the cost changes. `testing.AllocsPerRun` gives an exact, deterministic count, unlike a timing benchmark." },
  ],
  mistakes: [
    {
      title: 'A defer in a tiny hot function',
      wrong: `func (c *Counter) Inc() {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.n++
}`,
      right: `func (c *Counter) Inc() {
	c.mu.Lock()
	c.n++
	c.mu.Unlock()
}`,
      explanation: "In Go 1.27, any `defer` makes a function non-inlinable (`cannot inline (*Counter).Inc: unhandled op DEFER`). `defer` itself is cheap since Go 1.14's open-coded defers, so keep it wherever it guards real logic or panics are possible; but for a 3-line accessor on a hot path, explicit unlock keeps it inlinable. Measure before changing.",
    },
    {
      title: 'Putting the rare path inline with the common one',
      wrong: `func (b *Buf) WriteByte(c byte) {
	if len(b.data) == cap(b.data) {
		// 30 lines of growth logic...
	}
	b.data = append(b.data, c)
}`,
      right: `func (b *Buf) WriteByte(c byte) {
	if len(b.data) == cap(b.data) {
		b.grow() // rare path, out of line
	}
	b.data = append(b.data, c)
}`,
      explanation: "The growth logic's cost pushes the whole function over 80, so even the common fast path pays for a call. Moving the slow path into its own function (\"outlining\") keeps the fast path inlinable. The standard library does this all over, e.g. in `bytes.Buffer`.",
    },
    {
      title: 'Leaving //go:noinline in production code',
      wrong: `//go:noinline // added while benchmarking
func key(id int) string { ... }`,
      right: `func key(id int) string { ... }`,
      explanation: "`//go:noinline` is a debugging and benchmarking tool. Left in, it silently prevents inlining, devirtualization and escape-analysis wins at every call site.",
    },
  ],
  bestPractices: [
    "Write small, clear functions; the compiler inlines them. Don't manually inline code for speed.",
    "Check hot functions with `go build -gcflags=-m=2 2>&1 | grep funcName` when a profile points at them.",
    "Keep fast paths small and move rare, large paths into separate functions.",
    "Use PGO (`default.pgo`) for services with stable hot paths; it's the easiest way to get more inlining.",
    "Verify allocation wins with `testing.AllocsPerRun` or `-benchmem`, not by reading code.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'Which of these functions can the Go 1.27 gc compiler inline (ignoring PGO)?',
      code: `func a(x int) int { defer log.Println("done"); return x * 2 }
func b(x int) int { if x < 0 { return slowPath(x) }; return x * 2 }  // slowPath is not inlinable
func c(f func()) { go f() }
func d() (err error) { defer func() { recover() }(); return nil }`,
      options: ['a', 'b', 'c', 'd'],
      answer: 1,
      explanation: "`b` is small and mid-stack inlining allows it to contain a call to a non-inlinable function (charged extra cost). `a` and `d` contain `defer`, `c` contains a `go` statement: all \"unhandled op\".",
    },
    {
      kind: 'mcq',
      prompt: 'A constructor `func New() *T { return &T{} }` is inlined into a caller that only uses the result locally. Why can that remove a heap allocation?',
      options: [
        'Inlined functions never allocate',
        'Escape analysis runs after inlining, so it sees the pointer never leaves the caller and can keep T on the caller\'s stack',
        'The GC skips inlined objects',
        'Inlining converts pointers into values',
      ],
      answer: 1,
      explanation: "Analyzed alone, `New` returns its pointer, which escapes. Inside the caller the compiler sees the whole lifetime and proves it doesn't escape.",
    },
    {
      kind: 'predict',
      prompt: '`testing.AllocsPerRun` gives exact, repeatable counts. What does this print with Go 1.27?',
      code: `package main

import (
	"fmt"
	"testing"
)

type Pair struct{ A, B int }

func newPair(a, b int) *Pair { return &Pair{a, b} }

func newPairDefer(a, b int) *Pair {
	defer func() {}()
	return &Pair{a, b}
}

var sink int

func main() {
	fmt.Println(testing.AllocsPerRun(100, func() { sink = newPair(1, 2).A }))
	fmt.Println(testing.AllocsPerRun(100, func() { sink = newPairDefer(1, 2).A }))
}`,
      answer: `0
1`,
      explanation: "`newPair` is inlined, so its `Pair` stays on the stack. The empty `defer` makes `newPairDefer` non-inlinable, so its result escapes and is heap-allocated every call.",
    },
    {
      kind: 'mcq',
      prompt: 'You add `default.pgo` (a CPU profile) to your main package directory. What changes when you run `go build`?',
      options: [
        'Nothing unless you pass -pgo=default.pgo',
        'The compiler uses it automatically and may inline hot call sites beyond the normal 80 budget',
        'The binary records the profile and sends it to the Go team',
        'Debug symbols are removed',
      ],
      answer: 1,
      explanation: "`-pgo=auto` is the default since Go 1.21: a `default.pgo` in the main package's directory is used, and hot functions get a larger budget (2000). `go version -m` shows the `-pgo` build setting.",
    },
  ],
  exercises: [
    {
      id: 'l6-inlining-ex1',
      title: 'Let the constructor inline',
      kind: 'debug',
      difficulty: 'medium',
      prompt: md(
        "`NewPair` is called on a hot path, and a profile shows it allocating. The test requires `NewPair(2, 3)` followed by `.Sum()` to make **zero** allocations, which only happens if `NewPair` is inlined so the `Pair` can stay on the caller's stack. It also checks that validation still works.",
        "Find what prevents inlining and fix it without changing the function's behavior.",
      ),
      starter: pairStarter,
      solution: `package main

import (
	"errors"
	"fmt"
)

type Pair struct{ A, B int }

var errNegative = errors.New("negative value")

// NewPair validates and builds a Pair.
func NewPair(a, b int) (*Pair, error) {
	if a < 0 || b < 0 {
		return nil, errNegative
	}
	return &Pair{a, b}, nil
}

func (p *Pair) Sum() int { return p.A + p.B }

func main() {
	p, err := NewPair(2, 3)
	fmt.Println(p.Sum(), err)
}`,
      hints: [
        "Build locally with `go build -gcflags=-m=2` and look for `cannot inline NewPair`.",
        "The reason given is `unhandled op DEFER`.",
        "The deferred function does nothing; delete the `defer` line.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import "testing"

var sink int

func TestNoAllocs(t *testing.T) {
	n := testing.AllocsPerRun(100, func() {
		p, err := NewPair(2, 3)
		if err != nil {
			t.Fatal(err)
		}
		sink = p.Sum()
	})
	if n != 0 {
		t.Fatalf("NewPair+Sum allocated %v times per call; it should be inlined so the Pair stays on the stack", n)
	}
}

func TestValidation(t *testing.T) {
	if _, err := NewPair(-1, 2); err == nil {
		t.Fatal("negative values must be rejected")
	}
	if p, err := NewPair(4, 5); err != nil || p.Sum() != 9 {
		t.Fatal("NewPair(4, 5) should work")
	}
}`,
      },
      expectedOutputDescription: 'Both tests pass.',
    },
  ],
  summary: [
    'Inlining copies a callee into its caller; the main win is enabling escape analysis, devirtualization and constant folding.',
    'gc inlines functions whose cost is at most 80; defer, go, recover and //go:noinline block it in Go 1.27.',
    'Mid-stack inlining (Go 1.12+) lets non-leaf functions inline; recursion inlines at most once.',
    'Read decisions with -gcflags=-m (what happened) and -m=2 (costs and reasons).',
    'PGO (default.pgo, Go 1.21+) raises the budget for hot call sites.',
  ],
  furtherReading: [
    { title: 'Profile-guided optimization', url: 'https://go.dev/doc/pgo', kind: 'official' },
    { title: 'Mid-stack inlining in the Go compiler (design doc)', url: 'https://go.googlesource.com/proposal/+/master/design/19348-midstack-inlining.md', kind: 'official' },
    { title: 'Go wiki: Compiler And Runtime Optimizations', url: 'https://go.dev/wiki/CompilerOptimizations', kind: 'official' },
    { title: 'A Guide to the Go Garbage Collector: Eliminating heap allocations', url: 'https://go.dev/doc/gc-guide#Eliminating_heap_allocations', kind: 'official' },
  ],
  thinking: {
    model:
      'Inlining is less about saving a call than about removing a wall. While a body sits behind a call, the compiler must assume the worst about what crosses it (pointers escape, interfaces stay dynamic); inline it and the compiler sees both sides and optimizes them as one.',
    questions: [
      'Is this function on a hot path according to a profile?',
      'Does `-gcflags=-m` say it inlines, and if not, what cost or reason does `-m=2` give?',
      'What would inlining unlock here: an allocation removed, an interface call made direct, a branch folded away?',
      'Is the cost inflated by a rare path (error formatting, logging) that could move into its own function?',
      'Would a PGO profile solve this without touching the code?',
    ],
    approach: [
      'Find the hot callee in a CPU profile, not by guessing.',
      'Run `go build -gcflags=-m=2` and grep for the function to read its cost and any blocking reason.',
      'If it is over budget, move the cold path (errors, slow fallback) into a separate function so the fast path stays small.',
      'Remove blockers such as a defer in a tiny hot function when a direct cleanup is just as clear.',
      'Rebuild, confirm the decision changed, and check that the benchmark and allocation count actually moved.',
    ],
    rulesOfThumb: [
      'Small leaf functions (getters, simple constructors) inline for free; write them without worrying.',
      'Fast path inline, slow path out of line: keep the common case tiny and call out for the rare case.',
      "A constructor's result often stays on the stack only because the constructor inlines; recheck `-m` for \"escapes to heap\" after a refactor.",
      "Prefer PGO to hand-tuning costs; hand tuning breaks when the compiler's cost model changes.",
    ],
    misconceptions: [
      {
        myth: 'Inlining matters because function calls are slow.',
        reality:
          'A Go call costs a few nanoseconds; the larger wins are the allocations, dynamic dispatch and branches the compiler can remove once it sees the body.',
      },
      {
        myth: 'More inlining is always better.',
        reality: 'Inlining grows code size and can hurt instruction-cache behaviour; the budget exists for a reason.',
      },
    ],
    models: ['measure-before-optimizing', 'find-the-bottleneck', 'predict-then-check'],
  },
}
