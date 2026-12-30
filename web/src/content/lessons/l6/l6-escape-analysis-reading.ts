import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l6a.ts'

const exampleCode = `package main

import (
	"fmt"
	"testing"
)

type User struct {
	Name string
	Age  int
}

var (
	sinkUser *User
	sinkAny  any
	sinkInt  int
)

func newUser(name string) *User {
	u := User{Name: name}
	return &u // moved to heap: u
}

func ageOf(u *User) int { // u does not escape
	return u.Age
}

func checksum() byte {
	buf := make([]byte, 64) // constant size, does not escape
	for i := range buf {
		buf[i] = byte(i)
	}
	return buf[63]
}

func main() {
	b := User{Name: "bob", Age: 30}
	n := 1000

	report := func(label string, f func()) {
		fmt.Printf("%-22s %v allocs\\n", label, testing.AllocsPerRun(100, f))
	}
	report("newUser", func() { sinkUser = newUser("ann") })
	report("ageOf(&b)", func() { sinkInt = ageOf(&b) })
	report("local make([]byte,64)", func() { sinkInt = int(checksum()) })
	report("any(n), n >= 1000", func() { n++; sinkAny = n })
	report("any(byte(n))", func() { n++; sinkAny = byte(n) })
}`

export const lesson: Lesson = {
  id: 'l6-escape-analysis-reading',
  moduleId: 'l6-m03-escape-analysis',
  title: 'Reading escape analysis output',
  minutes: 16,
  objectives: [
    'Run go build -gcflags=-m (and -m=2) and find the lines that matter',
    'Interpret "moved to heap", "escapes to heap", "does not escape" and "leaking param"',
    'Account for inlining when reading the output, and use -l to switch it off',
    'Confirm the compiler\'s report with an allocation count',
  ],
  skills: ['performance'],
  intro: md(
    "**Escape analysis** is the gc compiler pass that decides, for every variable and every allocation site, whether the value can live in the current stack frame or must go to the heap. It runs on each function after inlining. A value *escapes* when the compiler can't prove that no reference to it survives the function: it is returned by pointer, stored in a global or a heap object, sent on a channel, captured by an escaping closure, passed to a function whose parameter leaks, or converted to an interface that escapes.",
    "You don't have to guess what it decided. `go build -gcflags=-m` prints its decisions, line by line. This lesson is about reading that output correctly. It is verbose, it mixes inlining decisions with escape decisions, and one of its most common phrases, \"escapes to heap\", doesn't always mean an allocation happens. The next lesson covers the patterns that make values escape and what to do about them.",
  ),
  analogy: md(
    "Escape analysis is a customs officer looking at every item you pack for a trip (a function call). Items that stay in the hotel room (the frame) need no paperwork. Items that will leave the country with someone else (returned, stored globally, handed to another goroutine) must be declared and shipped via the warehouse (the heap). `-gcflags=-m` is the officer's log. It is conservative: when in doubt, the item is shipped.",
  ),
  internals: md(
    "### How to run it",
    fence(`go build -gcflags=-m ./...        # decisions for the packages you build
go build -gcflags='-m -m' .        # same as -m=2: explains *why*, with flow paths
go build -gcflags='-m -l' .        # -l disables inlining, to read one function at a time
go test -gcflags=-m -run=NONE .    # for test-only code`, 'text'),
    "`-gcflags` applies to the packages named on the command line; use `-gcflags=all=-m` to include dependencies (very noisy).",
    "### The vocabulary",
    "- **`moved to heap: x`**: the *variable* `x` (typically because its address is taken and escapes) is heap-allocated at its declaration.\n- **`<expr> escapes to heap`**: the *value* produced by an expression (a composite literal, `make`, `new`, a closure, or a value converted to an interface) is allocated on the heap, or needs storage that outlives the frame.\n- **`<expr> does not escape`**: allocated in the frame. Also printed for parameters: `u does not escape` means the callee doesn't retain the pointer, so callers can pass `&local` without forcing it to the heap.\n- **`leaking param: p`**: the pointer passed in `p` flows somewhere that outlives the call (heap, global, or the result). Callers who pass `&x` will have `x` moved to the heap. `leaking param content: p` means what `p` points *to* leaks, not `p` itself.\n- **`can inline f`** / **`inlining call to f`**: inlining decisions, printed by the same flag. They matter because escape analysis runs after inlining.",
    "### Real output",
    "Recorded with Go 1.27.5 for the example program on this page (inlining and `fmt` lines removed):",
    fence(`./main.go:19:6: can inline newUser
./main.go:24:6: can inline ageOf
./main.go:19:14: leaking param: name
./main.go:20:2: moved to heap: u
./main.go:24:12: u does not escape
./main.go:29:13: make([]byte, 64) does not escape
./main.go:43:47: moved to heap: u
./main.go:45:65: make([]byte, 64) does not escape
./main.go:46:54: n escapes to heap
./main.go:47:53: byte(n) escapes to heap`, 'text'),
    "Note the repeats at lines 43 and 45: once inlined into the closures in `main`, the compiler re-analyzes each copy at the call site and reports again with the call site's position. `leaking param: name` means the string's data pointer is stored into `u`, which escapes.",
    "### Asking why: -m=2",
    "With a second `-m`, each decision comes with the data flow that caused it. For `newUser` in the example (recorded with `-gcflags='-m=2 -l'`, excerpt):",
    fence(`./main.go:20:2: u escapes to heap in newUser:
./main.go:20:2:   flow: ~r0 ← &u:
./main.go:20:2:     from &u (address-of) at ./main.go:21:9
./main.go:20:2:     from return &u (return) at ./main.go:21:2
./main.go:19:14: parameter name leaks to u for newUser with derefs=0:`, 'text'),
    "Read the flow bottom-up: `&u` is returned, so it flows into the result `~r0`, which outlives the frame.",
    "### \"escapes to heap\" is not always an allocation",
    "For interface conversions, -m reports that the value needs storage outside the frame, but the runtime avoids allocating for some values: zero-size values, single-byte values and small integers (0–255) are served from a static table, and constants are stored in read-only data. The example shows it: `byte(n) escapes to heap`, yet 0 allocations are measured. Always confirm with `testing.AllocsPerRun`, `-benchmem` or a memory profile before optimizing.",
    "### Spec vs implementation",
    "Everything here is a gc compiler implementation detail. The output format and the decisions change between releases (for example, the Go 1.25 and 1.26 release notes both describe new cases where slice backing stores can stay on the stack). Never write code whose *correctness* depends on it.",
  ),
  deepDive: md(
    "### Filtering the noise",
    "On a real package, `-m` prints thousands of lines. Useful filters:",
    fence(`go build -gcflags=-m ./internal/parse 2>&1 | grep -E 'moved to heap|escapes to heap' | grep -v '_test.go'
go build -gcflags=-m . 2>&1 | grep 'parse.go:142'   # one hot line from a profile`, 'text'),
    "Work from a profile: find the hot allocation site in a memory profile first, then ask `-m` about that line. Reading `-m` top to bottom for a whole package is rarely a good use of time.",
    "### Interprocedural summaries",
    "Escape analysis is per function, but it records a summary for each function's parameters (\"leaks to heap\", \"leaks to result\", \"does not escape\") in the export data, so callers in other packages can use it. That's why a call to `strings.ToUpper(s)` doesn't force `s` to escape, while passing a pointer to `fmt.Println` does: `fmt` stores its arguments in interfaces whose analysis says they leak.",
  ),
  example: {
    runnable: true,
    code: exampleCode,
    expectedOutput: `newUser                1 allocs
ageOf(&b)              0 allocs
local make([]byte,64)  0 allocs
any(n), n >= 1000      1 allocs
any(byte(n))           0 allocs`,
  },
  walkthrough: [
    { lines: [19, 22], text: "`-m` says `moved to heap: u`: the address of `u` is returned. Measured: 1 allocation per call." },
    { lines: [24, 26], text: "`u does not escape`: `ageOf` only reads through the pointer. Passing `&b` therefore doesn't move `b` to the heap: 0 allocations." },
    { lines: [28, 34], text: "`make([]byte, 64) does not escape`: constant size, never leaves the function, so the 64 bytes live in the frame." },
    { lines: [40, 42], text: "`report` runs each closure through `testing.AllocsPerRun`. The closures themselves `do not escape`, so creating them is free." },
    { lines: [46, 47], text: "Both conversions are reported as `escapes to heap`, but only the first allocates: an `int` of 1000 or more needs a heap box, while a `byte` is served from the runtime's static table of small values. Read `-m` as \"needs storage outside the frame\", then measure." },
  ],
  mistakes: [
    {
      title: 'Reading "escapes to heap" as "allocates every time"',
      wrong: `// -m: ./main.go:12:14: x escapes to heap
// "so this Println allocates; rewrite it"`,
      right: `n := testing.AllocsPerRun(1000, func() { f() })
// or: go test -bench . -benchmem`,
      explanation: "Interface conversions of small integers, single bytes, zero-size values and constants don't allocate even when reported as escaping. And a one-off allocation outside a hot path doesn't matter at all. Measure first.",
    },
    {
      title: 'Forgetting that inlining changes the verdict',
      wrong: `// -m on newUser alone: "moved to heap: u"
// conclusion: every caller pays an allocation`,
      right: `// Check the call site's line too:
// ./main.go:43:47: moved to heap: u   (escapes here)
// a caller that only uses the result locally
// gets no "moved to heap" line at its call site:
// the inlined u stays in the caller's frame`,
      explanation: "Escape analysis runs after inlining. A small constructor whose result escapes on its own can be inlined into a caller where the value doesn't escape, so the caller allocates nothing. Look at the call site's report, or compile with `-l` when you want to study one function in isolation.",
    },
    {
      title: 'Treating -m output as an API',
      wrong: `// test that greps compiler output in CI:
// expect "does not escape" for parse.go:88`,
      right: `func TestParseAllocs(t *testing.T) {
	n := testing.AllocsPerRun(100, func() { parse(input) })
	if n > 0 {
		t.Fatalf("parse allocates %v times", n)
	}
}`,
      explanation: "Message wording, line/column positions and decisions all change between Go releases. Guard performance-critical properties with allocation-count tests instead.",
    },
  ],
  bestPractices: [
    "Start from a memory profile or `-benchmem`, then ask `-gcflags=-m` about the specific hot line.",
    "Use `-m=2` when you need the reason, and `-l` to study a function without inlining effects.",
    "Read \"does not escape\" on parameters as an API property: callers can pass pointers to locals cheaply.",
    "Confirm every conclusion with `testing.AllocsPerRun` and lock it in with a test for hot paths.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'What does `leaking param: p` mean in `-gcflags=-m` output for function `f(p *T)`?',
      options: [
        'p is never used, so it can be removed',
        'The pointer passed as p flows somewhere that outlives the call, so arguments passed as &x will be moved to the heap',
        'f leaks memory and the GC can never free *p',
        'p is copied to the heap on every call',
      ],
      answer: 1,
      explanation: "A leaking parameter is stored in the heap, a global or the result. Callers must then heap-allocate whatever they pass the address of. A memory leak is a different thing entirely.",
    },
    {
      kind: 'mcq',
      prompt: 'The compiler prints `./main.go:9:14: v escapes to heap` for `fmt.Println(v)` where `v` is a `byte`. `AllocsPerRun` reports 0 allocations for that line. Which explanation is right?',
      options: [
        'AllocsPerRun is broken for fmt calls',
        'The -m output is wrong',
        '-m reports that the interface value needs storage outside the frame, but the runtime serves single-byte values from a static table without allocating',
        'Bytes are always stored on the stack regardless of -m',
      ],
      answer: 2,
      explanation: "Converting a value to an interface needs a pointer to data that may outlive the frame. For small values (bytes, small integers, zero-size values, constants) the runtime points at preallocated memory instead of allocating.",
    },
    {
      kind: 'predict',
      prompt: 'Which function allocates? (Allocation counts are deterministic here.)',
      code: `package main

import (
	"fmt"
	"testing"
)

type Buf struct{ data [16]byte }

var sink *Buf

//go:noinline
func fill(b *Buf) {
	for i := range b.data {
		b.data[i] = byte(i)
	}
}

//go:noinline
func keep(b *Buf) {
	sink = b
}

func main() {
	a := testing.AllocsPerRun(100, func() {
		var b Buf
		fill(&b)
	})
	k := testing.AllocsPerRun(100, func() {
		var b Buf
		keep(&b)
	})
	fmt.Println(a, k)
}`,
      answer: '0 1',
      explanation: "`fill`'s parameter does not escape (it only writes through it), so the caller's `b` stays on the stack. `keep` stores its parameter in a global (`leaking param: b`), so the caller's `b` is moved to the heap: one allocation.",
    },
  ],
  exercises: [
    {
      id: 'l6-escape-analysis-reading-ex1',
      title: 'Predict the allocations',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "The program defines five small functions and measures each one with `testing.AllocsPerRun`. Fill in `guesses` with the number of heap allocations you expect per call for `a` through `e` (all are `//go:noinline`, so inlining doesn't change the picture).",
        "Reason like escape analysis: does a pointer outlive the frame? Is a size unknown at compile time and large? Is a non-constant integer of 1000+ put into an interface that escapes? The program checks your guesses against real measurements and must print `5/5 correct`.",
      ),
      starter: `package main

import (
	"fmt"
	"testing"
)

var (
	sinkP   *int
	sinkS   []int
	sinkAny any
	sinkInt int
)

//go:noinline
func a() int { x := 1; p := &x; return *p }

//go:noinline
func b() *int { x := 1; return &x }

//go:noinline
func c(n int) []int { return make([]int, n) }

//go:noinline
func d() int { s := make([]int, 8); return len(s) }

//go:noinline
func e(v int) any { return v }

// TODO: your predicted allocations per call for a, b, c, d, e.
var guesses = [5]float64{-1, -1, -1, -1, -1}

func main() {
	v := 1000
	got := [5]float64{
		testing.AllocsPerRun(100, func() { sinkInt = a() }),
		testing.AllocsPerRun(100, func() { sinkP = b() }),
		testing.AllocsPerRun(100, func() { sinkS = c(100) }),
		testing.AllocsPerRun(100, func() { sinkInt = d() }),
		testing.AllocsPerRun(100, func() { v++; sinkAny = e(v) }),
	}
	correct := 0
	for i := range got {
		if got[i] == guesses[i] {
			correct++
		}
	}
	fmt.Printf("%d/5 correct\\n", correct)
}`,
      solution: `package main

import (
	"fmt"
	"testing"
)

var (
	sinkP   *int
	sinkS   []int
	sinkAny any
	sinkInt int
)

//go:noinline
func a() int { x := 1; p := &x; return *p }

//go:noinline
func b() *int { x := 1; return &x }

//go:noinline
func c(n int) []int { return make([]int, n) }

//go:noinline
func d() int { s := make([]int, 8); return len(s) }

//go:noinline
func e(v int) any { return v }

// a: &x never leaves a -> 0
// b: &x is returned -> moved to heap -> 1
// c: returned slice of runtime size -> 1
// d: constant-size make that doesn't escape -> 0
// e: int >= 256 boxed in a returned interface -> 1
var guesses = [5]float64{0, 1, 1, 0, 1}

func main() {
	v := 1000
	got := [5]float64{
		testing.AllocsPerRun(100, func() { sinkInt = a() }),
		testing.AllocsPerRun(100, func() { sinkP = b() }),
		testing.AllocsPerRun(100, func() { sinkS = c(100) }),
		testing.AllocsPerRun(100, func() { sinkInt = d() }),
		testing.AllocsPerRun(100, func() { v++; sinkAny = e(v) }),
	}
	correct := 0
	for i := range got {
		if got[i] == guesses[i] {
			correct++
		}
	}
	fmt.Printf("%d/5 correct\\n", correct)
}`,
      hints: [
        "Taking an address is not enough to escape; the pointer must outlive the frame.",
        "A returned slice's backing array outlives the call. A slice that is only used locally with a constant size can live in the frame.",
        "Boxing an `int` into an interface allocates unless the value is small (0–255) or constant. Here `v` is 1001, 1002, ...",
      ],
      check: { type: 'output', expected: '5/5 correct' },
    },
  ],
  summary: [
    'go build -gcflags=-m prints escape and inlining decisions; -m=2 adds the data flow; -l disables inlining.',
    '"moved to heap: x" is about a variable; "escapes to heap" about a value; "does not escape" on a parameter means callers can pass &local cheaply.',
    '"leaking param" means the pointer argument outlives the call, so callers\' variables move to the heap.',
    'Escape analysis runs after inlining; check the call site, not just the callee.',
    '"escapes to heap" is not always an allocation; confirm with AllocsPerRun or -benchmem.',
  ],
  furtherReading: [
    { title: 'A Guide to the Go Garbage Collector: Eliminating heap allocations', url: 'https://go.dev/doc/gc-guide#Eliminating_heap_allocations', kind: 'official' },
    { title: 'Go FAQ: Stack or heap?', url: 'https://go.dev/doc/faq#stack_or_heap', kind: 'official' },
    { title: 'cmd/compile documentation (compiler flags)', url: 'https://pkg.go.dev/cmd/compile', kind: 'official' },
  ],
  glossary: ['escape-analysis', 'inlining', 'heap-allocation', 'boxing'],
  thinking: {
    model: 'The -m output is the compiler explaining, line by line, which values it could prove die with their function. Treat it as evidence about one build of one compiler, and confirm the verdict with an allocation count.',
    questions: [
      'Which exact line and variable does this message refer to?',
      'Is the value "moved to heap" (a variable) or does it "escape to heap" (a value flowing somewhere), and on which path?',
      'Was the function inlined, so the verdict at the call site differs from the verdict in the callee?',
      'Does an allocation test agree with what the compiler printed?',
    ],
    approach: [
      'Build only the package you care about with -gcflags=-m and filter the output to the file and lines under study.',
      'Look for "moved to heap" and "escapes to heap" in hot functions; ignore the rest.',
      'Use -m=2 to see the chain of reasons, and -l to switch off inlining if you need to see the callee alone.',
      'Write a testing.AllocsPerRun check to confirm the real count, and keep it as a regression test.',
    ],
    rulesOfThumb: [
      '"Leaking param" means the parameter flows out of the function; it only allocates if the caller\'s value had to move to the heap because of it.',
      'An escape inside a function that gets inlined may disappear at the call site; read verdicts where the code actually runs.',
      'Escape messages change between Go releases; never write tooling that depends on their wording.',
      'An allocation in a cold path is fine; only chase escapes the profile points at.',
    ],
    misconceptions: [
      { myth: '"escapes to heap" means the line allocates on every call.', reality: 'It may sit on a rare branch, or vanish after inlining; the allocation count is the ground truth.' },
    ],
    models: ['predict-then-check', 'measure-before-optimizing'],
  },
}
