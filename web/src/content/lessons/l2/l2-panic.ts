import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md.ts'

const traceCode = `package main

import "fmt"

func inner() {
	defer fmt.Println("inner: deferred")
	var m map[string]int
	m["x"] = 1
	fmt.Println("inner: unreachable")
}

func outer() {
	defer fmt.Println("outer: deferred")
	inner()
	fmt.Println("outer: unreachable")
}

func main() {
	defer fmt.Println("main: deferred")
	outer()
}`

const dMain = 'fmt.Println("main: deferred")'
const dOuter = 'fmt.Println("outer: deferred")'
const dInner = 'fmt.Println("inner: deferred")'
const mVar = (changed = false) => ({ name: 'm', type: 'map[string]int', value: 'map[] (nil)', changed })

export const lesson: Lesson = {
  id: 'l2-panic',
  moduleId: 'l2-m26-panic-recover',
  title: 'panic and stack unwinding',
  minutes: 12,
  glossary: ['panic', 'defer', 'call-stack', 'recover'],
  objectives: [
    'List the common run-time panics and what triggers them',
    'Describe how a panic unwinds the stack, running deferred calls on the way',
    'Read a panic message and goroutine trace to find the failing line',
    'Decide when panic is appropriate (bugs, impossible states, Must-functions) and when to return an error',
  ],
  skills: ['errors'],
  intro: md(
    "A **panic** stops the normal flow of a goroutine. It happens when the runtime detects a bug it can't continue past (indexing out of range, writing to a nil map, dereferencing a nil pointer, a failed type assertion, integer division by zero) or when code calls the built-in `panic(v)` itself.",
    "When a function panics, it stops immediately, but its **deferred calls still run**. Then the same happens in its caller, and the caller's caller, all the way up the goroutine's stack. If nothing stops it (with `recover`, next lesson), the program prints the panic value and a stack trace for each goroutine, then exits with status 2.",
    "Panics are not Go's error-handling mechanism. Expected failures (missing files, bad input, timeouts) are returned as `error` values. A panic means \"this program has a bug, or reached a state it can't sensibly continue from\". Crashing loudly, with a trace pointing at the line, is the right response to a bug.",
  ),
  analogy: md(
    "A fire alarm in an office building. Normal work stops at once on every floor. As people leave each floor, they still do their mandatory shutdown checklist (deferred calls: switch off the gas, close the fire doors). Unless a fire warden somewhere on the way down declares the situation handled (`recover`), the building is evacuated completely (the program exits) and an incident report is filed (the stack trace).",
  ),
  visual: {
    spec: {
      kind: 'exec',
      props: {
        title: 'A panic unwinding through deferred calls',
        code: traceCode,
        steps: [
          {
            line: 19,
            note: '`main` registers a deferred call. It will run when `main` returns, normally **or** by panicking.',
            frames: [{ func: 'main', vars: [], deferred: [dMain] }],
          },
          {
            line: 13,
            note: '`main` calls `outer`, which registers its own deferred call.',
            frames: [{ func: 'main', vars: [], deferred: [dMain] }, { func: 'outer', vars: [], deferred: [dOuter] }],
          },
          {
            line: 6,
            note: '`outer` calls `inner`, which defers a third call.',
            frames: [{ func: 'main', vars: [], deferred: [dMain] }, { func: 'outer', vars: [], deferred: [dOuter] }, { func: 'inner', vars: [], deferred: [dInner] }],
          },
          {
            line: 7,
            note: '`m` is a nil map: reading from it is fine, writing is not.',
            frames: [{ func: 'main', vars: [], deferred: [dMain] }, { func: 'outer', vars: [], deferred: [dOuter] }, { func: 'inner', vars: [mVar(true)], deferred: [dInner] }],
          },
          {
            line: 8,
            note: '**Panic:** `assignment to entry in nil map`. Normal execution of `inner` stops here; line 9 will never run. Unwinding begins with the top frame.',
            frames: [{ func: 'main', vars: [], deferred: [dMain] }, { func: 'outer', vars: [], deferred: [dOuter] }, { func: 'inner (panicking)', vars: [mVar()], deferred: [dInner] }],
          },
          {
            line: 6,
            note: '`inner`\'s deferred call runs, then `inner`\'s frame is gone.',
            frames: [{ func: 'main', vars: [], deferred: [dMain] }, { func: 'outer (panicking)', vars: [], deferred: [dOuter] }],
            output: 'inner: deferred\n',
          },
          {
            line: 13,
            note: 'The panic continues in `outer`: line 15 is skipped, its deferred call runs.',
            frames: [{ func: 'main (panicking)', vars: [], deferred: [dMain] }],
            output: 'inner: deferred\nouter: deferred\n',
          },
          {
            line: 19,
            note: '`main`\'s deferred call runs too.',
            frames: [{ func: 'main (panicking)', vars: [] }],
            output: 'inner: deferred\nouter: deferred\nmain: deferred\n',
          },
          {
            line: 20,
            note: 'The stack is empty and nobody recovered. The runtime prints `panic: assignment to entry in nil map` and the goroutine trace to **stderr**, and exits with status 2.',
            frames: [],
            output: 'inner: deferred\nouter: deferred\nmain: deferred\n',
          },
        ],
      },
    },
    caption: md(
      "The output panel shows stdout only. The panic report goes to stderr; the real one for this program is shown in *How Go implements it* below. Deferred calls run innermost-first during unwinding, the same LIFO order as on a normal return.",
    ),
  },
  internals: md(
    "### Spec guarantees",
    "- Calling `panic(v)` (or hitting a run-time error) stops normal execution of the current function. Its deferred functions run as usual, then the function returns to its caller, where the process repeats. When the goroutine's top-level function is reached, the program terminates and reports the error, including the value passed to `panic`.\n- Run-time errors (out-of-range index, nil map write, nil pointer dereference, failed type assertion, integer division by zero...) panic with a value implementing the `runtime.Error` interface.\n- An unrecovered panic in **any** goroutine crashes the whole program, not just that goroutine.\n- Since Go 1.21, `panic(nil)` panics with a `*runtime.PanicNilError` instead of a nil value (for modules declaring `go 1.21` or later).",
    "### Reading the report (recorded output, paths shortened)",
    fence(`inner: deferred
outer: deferred
main: deferred
panic: assignment to entry in nil map

goroutine 1 [running]:
main.inner()
	/tmp/play/main.go:8 +0x6b
main.outer()
	/tmp/play/main.go:14 +0x56
main.main()
	/tmp/play/main.go:20 +0x52
exit status 2`, 'text'),
    "Read it top-down: the panic value first, then the panicking goroutine (`goroutine 1` is the one running `main`). Each pair of lines is a frame, **innermost first**: function name, then file:line of the call or failing statement. The first frame in *your* code is usually where to look. `+0x6b` is the instruction offset within the function, useful only with a disassembler. `exit status 2` is printed by `go run`; the program's exit code is 2.",
    "### gc implementation detail",
    "The `GOTRACEBACK` environment variable controls how much is printed (`none`, `single` (default), `all`, `system`, `crash`). Go 1.27 adds goroutine `runtime/pprof` labels to the goroutine header line for modules declaring `go 1.27` or later (opt out with `GODEBUG=tracebacklabels=0`). Deferred calls in the common case are compiled inline (\"open-coded defers\", since Go 1.14), which makes `defer` nearly free on the normal path; the runtime finds them during unwinding using metadata the compiler records.",
  ),
  deepDive: md(
    "### When is panicking right?",
    "- **Bugs and broken invariants**: a `switch` over an enum hits a value that can't exist; an internal data structure is corrupted. Returning an error would push an impossible case onto every caller.\n- **Must-functions at initialization**: `regexp.MustCompile`, `template.Must`. They wrap a function returning `(T, error)` and panic on error, for use with constant inputs at package level where an error can only mean a typo the programmer must fix.\n- **Never** for expected conditions: user input, I/O, network, missing records. Library code especially should not panic across its API for those; return an error.",
    fence(`var validID = regexp.MustCompile(\`^[a-z]+\\[[0-9]+\\]$\`) // panics at startup if the pattern is wrong

func MustParse(s string) Config {
	c, err := Parse(s)
	if err != nil {
		panic(err)
	}
	return c
}`),
    "### panic vs os.Exit vs log.Fatal",
    "`os.Exit(code)` ends the program immediately **without running deferred calls**. `log.Fatal` logs and then calls `os.Exit(1)`. `panic` unwinds and runs deferred calls, and can be recovered. In `main`, for a clean failure with a message, `log.Fatal` or printing and `os.Exit(1)` is normal; `panic` is for bugs.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"errors"
	"fmt"
	"regexp"
	"runtime"
)

func observe(name string, f func()) {
	defer func() {
		r := recover()
		_, isRuntime := r.(runtime.Error)
		fmt.Printf("%s: %v (runtime error: %v)\\n", name, r, isRuntime)
	}()
	f()
}

func main() {
	observe("index", func() {
		s := []int{1, 2, 3}
		i := 5
		fmt.Println(s[i])
	})
	observe("nil map", func() {
		var m map[string]int
		m["a"] = 1
	})
	observe("assertion", func() {
		var x any = "go"
		fmt.Println(x.(int))
	})
	observe("explicit", func() {
		defer fmt.Println("deferred call runs first")
		panic(errors.New("invariant violated"))
	})
	observe("must", func() {
		regexp.MustCompile("a(b")
	})
}`,
    expectedOutput: `index: runtime error: index out of range [5] with length 3 (runtime error: true)
nil map: assignment to entry in nil map (runtime error: true)
assertion: interface conversion: interface {} is string, not int (runtime error: true)
deferred call runs first
explicit: invariant violated (runtime error: false)
must: regexp: Compile(\`a(b\`): error parsing regexp: missing closing ): \`a(b\` (runtime error: false)`,
  },
  walkthrough: [
    { lines: [10, 17], text: "`observe` runs `f` and uses `defer` + `recover` (next lesson) only so this one program can show several panics without crashing. It prints the panic value and whether it implements `runtime.Error`." },
    { lines: [20, 24], text: "Indexing past the length. Every index is bounds-checked; the message names the index and the length." },
    { lines: [25, 28], text: "Writing to a nil map panics (reading would return the zero value)." },
    { lines: [29, 32], text: "A single-value type assertion that doesn't hold panics with the dynamic type in the message." },
    { lines: [33, 36], text: "An explicit `panic` with an error value. It is not a `runtime.Error`. The deferred `Println` inside the panicking function runs **before** the panic reaches `observe`." },
    { lines: [37, 39], text: "`regexp.MustCompile` panics on an invalid pattern. Must-functions are for patterns fixed in source code, where an error is a programmer mistake." },
  ],
  mistakes: [
    {
      title: 'Panicking on an expected failure',
      wrong: `func LoadConfig(path string) Config {
	data, err := os.ReadFile(path)
	if err != nil {
		panic(err)
	}
	// ...
}`,
      right: `func LoadConfig(path string) (Config, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		return Config{}, fmt.Errorf("load config: %w", err)
	}
	// ...
}`,
      explanation: "A missing file is a normal, expected condition. Panicking takes the decision away from the caller (who might fall back to defaults) and crashes servers on bad input. Return an error; let `main` decide to exit.",
    },
    {
      title: 'Using a Must-function on run-time input',
      wrong: `func handler(w http.ResponseWriter, r *http.Request) {
	re := regexp.MustCompile(r.URL.Query().Get("pattern"))
	// ...
}`,
      right: `re, err := regexp.Compile(r.URL.Query().Get("pattern"))
if err != nil {
	http.Error(w, "bad pattern", http.StatusBadRequest)
	return
}`,
      explanation: "`MustCompile` is for constants in your source. With user input, a typo becomes a panic in a request handler. (net/http recovers panics per request and logs them, but that is a safety net, not error handling.)",
    },
    {
      title: 'Expecting deferred calls to run after os.Exit',
      wrong: `func main() {
	defer cleanup()
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1) // cleanup never runs
	}
}`,
      right: `func main() {
	if err := run(); err != nil { // run defers its own cleanup
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}`,
      explanation: "`os.Exit` (and `log.Fatal`) terminate immediately; deferred calls in that goroutine do **not** run. A panic does run them. Keep cleanup in a function that returns normally, and call `os.Exit` only at the very end of `main`.",
    },
  ],
  bestPractices: [
    "Return errors for anything that can go wrong in normal operation; panic only for bugs and impossible states.",
    "Name panicking helpers `MustXxx` and use them only with inputs fixed in source code, typically at package initialization.",
    "Panic with a descriptive value (an error or a string that explains the broken invariant), not `panic(\"bad\")`.",
    "When reading a trace, find the first frame in your own code; that's usually where the bug is.",
    "Keep cleanup in `defer` so it runs on normal return and during a panic alike.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'Deferred calls during a panic (the panic is recovered at the end so the program exits normally). What is printed?',
      code: `package main

import "fmt"

func f() {
	defer fmt.Println("f 1")
	defer fmt.Println("f 2")
	var p *int
	fmt.Println("before")
	fmt.Println(*p)
	fmt.Println("after")
}

func main() {
	defer func() {
		fmt.Println("recovered:", recover() != nil)
	}()
	f()
	fmt.Println("main done")
}`,
      answer: `before
f 2
f 1
recovered: true`,
      explanation: "Dereferencing the nil pointer panics, so `after` is skipped. `f`'s deferred calls run in LIFO order, then the panic leaves `f`; `main done` is skipped too. `main`'s deferred function recovers it.",
    },
    {
      kind: 'mcq',
      prompt: 'A goroutine started with `go worker()` panics and nothing recovers. What happens?',
      options: [
        'Only that goroutine stops; main keeps running',
        'The whole program crashes with the panic message and a trace',
        'The panic is delivered to main as an error',
        'The goroutine restarts automatically',
      ],
      answer: 1,
      explanation: "An unrecovered panic in any goroutine terminates the entire program. Recovery must happen inside the goroutine that panics.",
    },
    {
      kind: 'mcq',
      prompt: 'Which of these is an appropriate use of panic?',
      options: [
        'A function that parses a user-supplied date string',
        'An HTTP client that receives a 500 response',
        'var tmpl = template.Must(template.New("x").Parse(constTemplate)) at package level',
        'A database query that returns no rows',
      ],
      answer: 2,
      explanation: "A template string fixed in source is a programmer-controlled input; if it's broken, crashing at startup is the fastest way to find out. The others are expected run-time conditions and should be errors.",
    },
    {
      kind: 'findbug',
      prompt: 'This program crashes with `panic: runtime error: index out of range [3] with length 3`. Click the faulty line.',
      code: `func sum(xs []int) int {
	total := 0
	for i := 0; i <= len(xs); i++ {
		total += xs[i]
	}
	return total
}`,
      bugLines: [3],
      explanation: "The loop condition uses `<=`, so the last iteration reads `xs[len(xs)]`. Use `i < len(xs)`, or better, `for _, x := range xs`.",
    },
  ],
  exercises: [
    {
      id: 'l2-panic-ex1',
      title: 'Parse and MustParse',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Implement both halves of a common pair:",
        "- `ParsePort(s string) (int, error)` returns the port for a decimal string in 1..65535. For anything else it returns an error with the message `invalid port \"<s>\"` (use `%q`).\n- `MustParsePort(s string) int` calls `ParsePort` and **panics with the error** if there is one.",
      ),
      starter: `package main

import (
	"fmt"
	"strconv"
)

// ParsePort parses a TCP port number.
func ParsePort(s string) (int, error) {
	// TODO
	_ = strconv.Atoi
	return 0, nil
}

// MustParsePort is like ParsePort but panics on error.
func MustParsePort(s string) int {
	// TODO
	return 0
}

var defaultPort = MustParsePort("8080")

func main() {
	fmt.Println(defaultPort)
	fmt.Println(ParsePort("http"))
}`,
      solution: `package main

import (
	"fmt"
	"strconv"
)

// ParsePort parses a TCP port number.
func ParsePort(s string) (int, error) {
	n, err := strconv.Atoi(s)
	if err != nil || n < 1 || n > 65535 {
		return 0, fmt.Errorf("invalid port %q", s)
	}
	return n, nil
}

// MustParsePort is like ParsePort but panics on error.
func MustParsePort(s string) int {
	n, err := ParsePort(s)
	if err != nil {
		panic(err)
	}
	return n
}

var defaultPort = MustParsePort("8080")

func main() {
	fmt.Println(defaultPort)
	fmt.Println(ParsePort("http"))
}`,
      hints: [
        "`strconv.Atoi` handles the decimal parsing; check the range separately.",
        "`fmt.Errorf(\"invalid port %q\", s)` gives the exact message.",
        "`MustParsePort` is four lines: call, `if err != nil { panic(err) }`, return.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import "testing"

func TestParsePort(t *testing.T) {
	for _, ok := range []struct {
		in   string
		want int
	}{{"1", 1}, {"8080", 8080}, {"65535", 65535}} {
		if got, err := ParsePort(ok.in); err != nil || got != ok.want {
			t.Errorf("ParsePort(%q) = %d, %v", ok.in, got, err)
		}
	}
	for _, bad := range []string{"0", "65536", "http", "", "-1"} {
		_, err := ParsePort(bad)
		if err == nil {
			t.Errorf("ParsePort(%q) returned nil error", bad)
			continue
		}
		if want := "invalid port \\"" + bad + "\\""; err.Error() != want {
			t.Errorf("ParsePort(%q) error = %q, want %q", bad, err.Error(), want)
		}
	}
}

func TestMustParsePort(t *testing.T) {
	if got := MustParsePort("443"); got != 443 {
		t.Errorf("MustParsePort(443) = %d", got)
	}
	defer func() {
		r := recover()
		err, ok := r.(error)
		if !ok || err.Error() != "invalid port \\"x\\"" {
			t.Errorf("MustParsePort(x) should panic with the ParsePort error, got %v", r)
		}
	}()
	MustParsePort("x")
	t.Errorf("MustParsePort(x) did not panic")
}`,
      },
      expectedOutputDescription: '`TestParsePort` and `TestMustParsePort` pass.',
    },
    {
      id: 'l2-panic-ex2',
      title: 'The last element',
      kind: 'debug',
      difficulty: 'easy',
      prompt: md(
        "This program crashes with `panic: runtime error: index out of range [3] with length 3`. Fix `last` so it returns the final element and `true`, or `0, false` for an empty slice. Don't change `main`.",
        "Expected output:",
        fence(`3 true
0 false`, 'text'),
      ),
      starter: `package main

import "fmt"

func last(s []int) (int, bool) {
	return s[len(s)], true
}

func main() {
	fmt.Println(last([]int{1, 2, 3}))
	fmt.Println(last(nil))
}`,
      solution: `package main

import "fmt"

func last(s []int) (int, bool) {
	if len(s) == 0 {
		return 0, false
	}
	return s[len(s)-1], true
}

func main() {
	fmt.Println(last([]int{1, 2, 3}))
	fmt.Println(last(nil))
}`,
      hints: [
        "Valid indexes run from 0 to `len(s)-1`.",
        "An empty (or nil) slice has no last element: indexing it at all would panic.",
        "Check `len(s) == 0` first and return `0, false`.",
      ],
      check: { type: 'output', expected: `3 true
0 false` },
    },
  ],
  summary: [
    'A panic stops normal execution; it comes from run-time errors (index, nil map, nil pointer, assertion, division) or an explicit panic(v).',
    'During unwinding each function’s deferred calls run (LIFO) before the panic moves to the caller.',
    'Unrecovered, a panic in any goroutine prints the value and a trace to stderr and exits with status 2.',
    'Read traces top-down: panic value, then frames innermost first; find the first frame in your code.',
    'Panic for bugs and Must-style initialization; return errors for everything expected. os.Exit skips deferred calls.',
  ],
  furtherReading: [
    { title: 'Defer, Panic, and Recover', url: 'https://go.dev/blog/defer-panic-and-recover', kind: 'blog' },
    { title: 'Language spec: Handling panics', url: 'https://go.dev/ref/spec#Handling_panics', kind: 'spec' },
    { title: 'Language spec: Run-time panics', url: 'https://go.dev/ref/spec#Run_time_panics', kind: 'spec' },
    { title: 'Effective Go: Panic', url: 'https://go.dev/doc/effective_go#panic', kind: 'official' },
    { title: 'Package runtime: Error', url: 'https://pkg.go.dev/runtime#Error', kind: 'package' },
  ],
  thinking: {
    model:
      'A panic means "the program is in a state the code did not expect, so stop": a bug or an impossible invariant. Errors are for things that can go wrong in a correct program (missing files, bad input, timeouts). Unwinding still runs defers, so cleanup happens on the way out.',
    questions: [
      'Can this happen in a correct program with valid but unlucky input? Then it is an error, not a panic.',
      'Is this an invariant violation that means my own code is broken?',
      'Is this start-up code where failing fast (a `Must` function on a constant) is clearer than an error?',
      'Which deferred calls run as this unwinds, and do they release locks and files?',
      'In the trace, which is the first frame in my own code?',
    ],
    approach: [
      'Read the first line of the trace: the panic value says what kind of run-time error it was.',
      'Find the goroutine that panicked, then the topmost frame in your code, with its file and line.',
      'Ask which value was nil, out of range or of the wrong type, and how it got there.',
      'Fix the cause; if the input can legitimately be like that, replace the panic path with an error return.',
    ],
    rulesOfThumb: [
      'Library code should almost never panic across its API; return errors instead.',
      '`Must` helpers are for compile-time constants such as `regexp.MustCompile` on a literal, never for user input.',
      '`os.Exit` and `log.Fatal` skip deferred calls; a panic does not.',
      'An unrecovered panic in any goroutine kills the whole program, not just that goroutine.',
    ],
    misconceptions: [
      {
        myth: "Panic is Go's version of exceptions, for any failure.",
        reality: 'Idiomatic Go returns errors for expected failures and reserves panic for bugs and impossible states.',
      },
    ],
    models: ['errors-are-values', 'invariants-first', 'what-if-it-fails'],
  },
}
