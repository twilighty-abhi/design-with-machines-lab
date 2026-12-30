import type { Lesson } from '../../../types/content.ts'

const traceCode = `package main

import "fmt"

func trace() (result int) {
	x := 1
	defer fmt.Println("deferred print, x was", x)
	defer func() {
		result *= 10
	}()
	x = 2
	fmt.Println("body, x is", x)
	return x + 1
}

func main() {
	fmt.Println("result:", trace())
}`

const D1 = 'fmt.Println("deferred print, x was", 1)'
const D2 = 'func() { result *= 10 }()'
const main0 = { func: 'main', vars: [] }

export const lesson: Lesson = {
	id: 'l1-flow-defer',
	moduleId: 'l1-m7-control-flow',
	title: 'defer',
	minutes: 12,
	glossary: ['defer', 'named-result', 'panic', 'recover', 'closure'],
	objectives: [
		'Explain when a deferred call runs and in what order (LIFO)',
		'Predict defer behaviour: arguments are evaluated at the defer statement, not at the call',
		'Use defer for cleanup that must run on every return path, including panics',
		'Avoid the defer-in-a-loop pitfall and know that os.Exit skips deferred calls',
	],
	skills: ['fundamentals', 'errors'],
	intro: `\`defer f(args)\` schedules the call \`f(args)\` to run **when the surrounding function returns** — whether it returns normally, returns early from any of its \`return\` statements, or unwinds because of a panic.

The problem it solves is cleanup. Without it, every exit path of a function must remember to close the file, unlock the mutex or finish the span — and the one path someone adds next year forgets. With \`defer\`, you put the cleanup **right next to the acquisition**:

\`\`\`go
f, err := os.Open(path)
if err != nil {
	return err
}
defer f.Close()
\`\`\`

Three rules explain every defer puzzle:

1. Deferred calls run in **LIFO** order — last deferred, first run — so resources are released in reverse order of acquisition.
2. The function value and its **arguments are evaluated immediately**, when the \`defer\` statement executes; only the call is postponed.
3. Deferred calls run **after** the return values are set and **before** the function actually returns to its caller — so a deferred closure can read and even modify **named results**.

Go has no \`try/finally\` and no destructors; \`defer\` is the single mechanism for both.`,
	analogy: `Deferring is like **stacking plates while you cook**: each time you use a pan you put a “wash me” note on top of a pile. When dinner is over (the function returns) you wash from the top of the pile down — the last pan used is washed first. And the note records *which* pan at the moment you wrote it, not whatever is in your hand later.`,
	visual: {
		spec: {
			kind: 'exec',
			props: {
				title: 'defer: LIFO, eager arguments, named results',
				code: traceCode,
				steps: [
					{ line: 17, note: '`main` calls `trace`. The named result `result` starts at its zero value, 0.', frames: [main0, { func: 'trace', vars: [{ name: 'result', type: 'int', value: '0', addr: '0xc000012080', changed: true }] }] },
					{ line: 6, note: '`x := 1`.', frames: [main0, { func: 'trace', vars: [{ name: 'result', type: 'int', value: '0', addr: '0xc000012080' }, { name: 'x', type: 'int', value: '1', addr: '0xc000012088', changed: true }] }] },
					{ line: 7, note: 'The `defer` statement evaluates `fmt.Println` and its arguments **now**: `x` is 1, so `1` is stored with the deferred call. Nothing is printed yet.', frames: [main0, { func: 'trace', vars: [{ name: 'result', type: 'int', value: '0', addr: '0xc000012080' }, { name: 'x', type: 'int', value: '1', addr: '0xc000012088' }], deferred: [D1] }] },
					{ line: 8, note: 'A second deferred call: a closure that refers to the variable `result` itself (not a copy of its value).', frames: [main0, { func: 'trace', vars: [{ name: 'result', type: 'int', value: '0', addr: '0xc000012080' }, { name: 'x', type: 'int', value: '1', addr: '0xc000012088' }], deferred: [D1, D2] }] },
					{ line: 11, note: '`x = 2`. The first deferred call already captured the value 1 and is unaffected.', frames: [main0, { func: 'trace', vars: [{ name: 'result', type: 'int', value: '0', addr: '0xc000012080' }, { name: 'x', type: 'int', value: '2', addr: '0xc000012088', changed: true }], deferred: [D1, D2] }] },
					{ line: 12, note: 'The body prints.', frames: [main0, { func: 'trace', vars: [{ name: 'result', type: 'int', value: '0', addr: '0xc000012080' }, { name: 'x', type: 'int', value: '2', addr: '0xc000012088' }], deferred: [D1, D2] }], output: 'body, x is 2\n' },
					{ line: 13, note: '`return x + 1` first **assigns** 3 to `result`. The function has not returned yet: now the deferred calls run.', frames: [main0, { func: 'trace', vars: [{ name: 'result', type: 'int', value: '3', addr: '0xc000012080', changed: true }, { name: 'x', type: 'int', value: '2', addr: '0xc000012088' }], deferred: [D1, D2] }], output: 'body, x is 2\n' },
					{ line: 9, note: 'LIFO: the **last** deferred call (the closure) runs first and multiplies the named result: `result` becomes 30.', frames: [main0, { func: 'trace', vars: [{ name: 'result', type: 'int', value: '30', addr: '0xc000012080', changed: true }, { name: 'x', type: 'int', value: '2', addr: '0xc000012088' }], deferred: [D1] }], output: 'body, x is 2\n' },
					{ line: 7, note: 'Then the first deferred call runs with the argument captured back at line 7: it prints `x was 1`, not 2.', frames: [main0, { func: 'trace', vars: [{ name: 'result', type: 'int', value: '30', addr: '0xc000012080' }, { name: 'x', type: 'int', value: '2', addr: '0xc000012088' }], deferred: [] }], output: 'body, x is 2\ndeferred print, x was 1\n' },
					{ line: 17, note: '`trace` returns the **current** value of `result` — 30, not 3 — and `main` prints it.', frames: [main0], output: 'body, x is 2\ndeferred print, x was 1\nresult: 30\n' },
				],
			},
		},
		caption: `Watch the **deferred list** on the \`trace\` frame grow in registration order and drain from the end (LIFO). Note that the deferred \`Println\` stored \`1\` when it was registered, and the deferred closure changed the named result *after* \`return\` set it. Addresses are illustrative.`,
	},
	internals: `**Spec guarantees.**

- Each time a \`defer\` statement executes, the function value and parameters are evaluated as usual and saved, but the function is not invoked. Deferred functions are invoked immediately before the surrounding function returns, **in the reverse order they were deferred**.
- If the surrounding function returns through an explicit \`return\`, deferred functions run **after** the result parameters are set by that return statement and before the function returns to its caller. That is why a deferred closure can modify named results.
- Deferred calls also run when a function is unwinding because of a **panic** — which is how \`recover\` works: it is only useful inside a deferred function (Level 2 covers panic/recover).
- The expression must be a function or method **call** (\`defer f\` is an error), and the call’s results are discarded. If the deferred function value is \`nil\`, the panic happens when it is *invoked* at return time, not at the \`defer\` statement.
- Deferred calls belong to the **function**, not the block: a defer inside a loop or an \`if\` body still waits for the whole function to return.
- \`os.Exit\` (and \`log.Fatal\`, which calls it) terminates the program immediately — **deferred calls do not run**.

**gc implementation details.** Historically each defer allocated a record on the heap, which made \`defer\` noticeably slow. Go 1.13 made most defers about 30% faster by allocating their records on the stack, and Go 1.14 introduced **open-coded defers**: for functions with at most 8 defers, none of them in a loop, the compiler inlines the deferred calls at each exit and tracks which ones are active with a bitmask, making defer “almost zero overhead”. A defer inside a loop still uses the slower, runtime-managed path — one more reason to avoid it.`,
	example: {
		code: `package main

import "fmt"

func acquire(name string) string {
	fmt.Println("acquire", name)
	return name
}

func release(name string) {
	fmt.Println("release", name)
}

// work releases resources in reverse order of acquisition.
func work() {
	a := acquire("db")
	defer release(a)
	b := acquire("cache")
	defer release(b)
	fmt.Println("working with", a, "and", b)
}

// countdown shows LIFO order and argument evaluation at defer time.
func countdown() {
	for i := range 3 {
		defer fmt.Println("deferred", i)
	}
	fmt.Println("loop done")
}

// safeDivide turns a panic into an error: deferred calls run during panics too.
func safeDivide(a, b int) (q int, err error) {
	defer func() {
		if r := recover(); r != nil {
			err = fmt.Errorf("recovered: %v", r)
		}
	}()
	return a / b, nil
}

func main() {
	work()
	countdown()
	fmt.Println(safeDivide(10, 2))
	fmt.Println(safeDivide(1, 0))
}
`,
		runnable: true,
		expectedOutput: `acquire db
acquire cache
working with db and cache
release cache
release db
loop done
deferred 2
deferred 1
deferred 0
5 <nil>
0 recovered: runtime error: integer divide by zero`,
	},
	walkthrough: [
		{ lines: [15, 19], text: 'Each `defer release(...)` sits right after the matching `acquire`, so the pairing is obvious and no exit path can forget it.' },
		{ lines: [20, 21], text: 'When `work` returns, the deferred calls run in LIFO order: `cache` (deferred last) is released first, then `db`.' },
		{ lines: [24, 29], text: 'Three defers are registered in the loop with `i` evaluated **at each defer** (0, 1, 2). They run after "loop done", newest first: 2, 1, 0. (Fine here for a demo — see the defer-in-loop mistake below for real resources.)' },
		{ lines: [32, 37], text: '`safeDivide` defers a closure that calls `recover()`. If the body panics, deferred calls still run, and `recover` stops the panic and returns its value.' },
		{ lines: [38, 38], text: 'For `b == 0`, `a / b` panics with an integer divide by zero before `return` assigns anything, so `q` stays 0. The deferred closure sets the named result `err`.' },
		{ lines: [41, 46], text: '`main` drives the three demos. `safeDivide(10, 2)` returns `5 <nil>`; `safeDivide(1, 0)` returns the recovered error instead of crashing.' },
	],
	mistakes: [
		{
			title: 'Deferring inside a loop',
			wrong: `for _, p := range paths {
	f, err := os.Open(p)
	if err != nil {
		return err
	}
	defer f.Close() // runs only when the whole function returns
	process(f)
}`,
			right: `for _, p := range paths {
	if err := processFile(p); err != nil {
		return err
	}
}

func processFile(p string) error {
	f, err := os.Open(p)
	if err != nil {
		return err
	}
	defer f.Close() // runs at the end of each call
	return process(f)
}`,
			explanation: 'Defers are tied to the function, not the loop iteration. With 10,000 paths you keep 10,000 files open until the function ends and may hit the OS file-descriptor limit. Move the body into a helper function so each iteration’s defer runs promptly.',
		},
		{
			title: 'Expecting deferred arguments to be read later',
			wrong: `status := "starting"
defer fmt.Println("final status:", status) // captures "starting"
status = "done"`,
			right: `status := "starting"
defer func() {
	fmt.Println("final status:", status) // reads status at run time
}()
status = "done"`,
			explanation: 'Arguments are evaluated when the `defer` statement executes. To observe the value at return time, defer a closure that reads the variable when it runs.',
		},
		{
			title: 'Deferring something that is not a call',
			wrong: `defer f.Close`,
			right: `defer f.Close()`,
			explanation: 'The compiler requires a call: `expression in defer must be function call`.',
		},
		{
			title: 'Relying on defer with os.Exit or log.Fatal',
			wrong: `func main() {
	defer flushLogs()
	if err := run(); err != nil {
		log.Fatal(err) // flushLogs never runs
	}
}`,
			right: `func main() {
	if err := run(); err != nil {
		log.Print(err)
		os.Exit(1)
	}
}

func run() error {
	defer flushLogs()
	// ...
	return nil
}`,
			explanation: '`os.Exit` ends the process immediately without running deferred calls. Keep `main` tiny: do the work (and the defers) in `run()`, then decide the exit code.',
		},
	],
	bestPractices: [
		'Write `defer cleanup()` on the line right after a successful acquire (and after the error check, so you never defer on a nil resource).',
		'Don’t defer inside loops; extract the loop body into a function.',
		'Use a deferred closure plus named results only where it pays off (wrapping errors, recover); it is subtle, so comment it.',
		'For writable files, `Close` can return an error that matters — handle it rather than silently deferring it away (Level 3).',
		'Keep `main` small and call `os.Exit` only after deferred work has run (the `run() error` pattern).',
	],
	quiz: [
		{
			kind: 'predict',
			prompt: 'What does this print?',
			code: `package main

import "fmt"

func main() {
	for i := range 3 {
		defer fmt.Print(i)
	}
	fmt.Print("go:")
}
`,
			answer: 'go:210',
			explanation: 'The three calls are deferred with arguments 0, 1, 2 and run in LIFO order after the body prints `go:`.',
		},
		{
			kind: 'predict',
			prompt: 'What does this print?',
			code: `package main

import "fmt"

func main() {
	x := 1
	defer fmt.Println("deferred:", x)
	x = 5
	fmt.Println("now:", x)
}
`,
			answer: `now: 5
deferred: 1`,
			explanation: 'The deferred call’s argument `x` was evaluated (as 1) when the `defer` statement ran.',
		},
		{
			kind: 'predict',
			prompt: 'What does this print?',
			code: `package main

import "fmt"

func answer() (n int) {
	defer func() { n++ }()
	return 41
}

func main() {
	fmt.Println(answer())
}
`,
			answer: '42',
			explanation: '`return 41` assigns 41 to the named result `n`; then the deferred closure increments `n`; then the function returns 42.',
		},
		{
			kind: 'findbug',
			prompt: 'This function leaks file descriptors on large inputs. Click the problematic line.',
			code: `package main

import "os"

func sizes(paths []string) (int64, error) {
	var total int64
	for _, p := range paths {
		f, err := os.Open(p)
		if err != nil {
			return 0, err
		}
		defer f.Close()
		info, err := f.Stat()
		if err != nil {
			return 0, err
		}
		total += info.Size()
	}
	return total, nil
}

func main() {
	_, _ = sizes(os.Args[1:])
}
`,
			bugLines: [12],
			explanation: 'The deferred `Close` calls pile up until `sizes` returns, so every file stays open for the whole loop. Close each file per iteration — typically by moving the body into a helper function with its own `defer`.',
		},
		{
			kind: 'mcq',
			prompt: '`main` contains `defer cleanup()` and later calls `os.Exit(1)`. Does `cleanup` run?',
			options: ['Yes, defers always run', 'No, os.Exit terminates immediately without running deferred calls', 'Only if the exit code is 0', 'Only if cleanup was deferred before any goroutines started'],
			answer: 1,
			explanation: '`os.Exit` does not run deferred functions (its documentation says so explicitly). The same applies to `log.Fatal`.',
		},
	],
	exercises: [
		{
			id: 'l1-flow-defer-trace',
			title: 'begin/end tracing with defer',
			kind: 'complete',
			difficulty: 'medium',
			prompt: `Complete \`section\` so that the line \`defer section("name")()\` prints \`begin name\` **immediately** and \`end name\` **when the calling function returns**.

The trick: \`section\` itself runs at the \`defer\` statement (its result is the function value being deferred), so it should print \`begin\` and **return a closure** that prints \`end\`.

Expected output:
\`\`\`
begin outer
begin inner
work
end inner
end outer
\`\`\``,
			starter: `package main

import "fmt"

func section(name string) func() {
	fmt.Println("begin", name)
	// TODO: return a function that prints "end <name>"
	return func() {}
}

func inner() {
	defer section("inner")()
	fmt.Println("work")
}

func outer() {
	defer section("outer")()
	inner()
}

func main() {
	outer()
}
`,
			solution: `package main

import "fmt"

func section(name string) func() {
	fmt.Println("begin", name)
	return func() {
		fmt.Println("end", name)
	}
}

func inner() {
	defer section("inner")()
	fmt.Println("work")
}

func outer() {
	defer section("outer")()
	inner()
}

func main() {
	outer()
}
`,
			hints: [
				'In `defer section("inner")()`, the function value being deferred is `section("inner")` — which is evaluated immediately.',
				'The returned closure can use the `name` parameter; it will still be available when the closure runs.',
				'`return func() { fmt.Println("end", name) }`',
			],
			check: { type: 'output', expected: 'begin outer\nbegin inner\nwork\nend inner\nend outer' },
			expectedOutputDescription: 'Five lines: begin outer, begin inner, work, end inner, end outer.',
		},
		{
			id: 'l1-flow-defer-status',
			title: 'Log the final status',
			kind: 'debug',
			difficulty: 'medium',
			prompt: '`process` should record its **final** status (the value it returns) in the `history` log via a deferred call. The test shows it always records an empty string. Fix the deferred call without removing `defer`.',
			starter: `package main

import "fmt"

var history []string

func record(s string) { history = append(history, s) }

func process(n int) (status string) {
	defer record(status)
	if n < 0 {
		return "rejected"
	}
	return "ok"
}

func main() {
	process(-1)
	process(3)
	fmt.Println(history)
}
`,
			solution: `package main

import "fmt"

var history []string

func record(s string) { history = append(history, s) }

func process(n int) (status string) {
	defer func() {
		record(status)
	}()
	if n < 0 {
		return "rejected"
	}
	return "ok"
}

func main() {
	process(-1)
	process(3)
	fmt.Println(history)
}
`,
			hints: [
				'When is `status` read in `defer record(status)`?',
				'Arguments are evaluated at the defer statement, when `status` is still its zero value `""`.',
				'Defer a closure instead: `defer func() { record(status) }()` reads `status` after `return` has set it.',
			],
			check: {
				type: 'test',
				testCode: `package main

import "testing"

func TestProcessRecordsFinalStatus(t *testing.T) {
	history = nil
	if got := process(-1); got != "rejected" {
		t.Fatalf("process(-1) = %q", got)
	}
	if got := process(5); got != "ok" {
		t.Fatalf("process(5) = %q", got)
	}
	if len(history) != 2 || history[0] != "rejected" || history[1] != "ok" {
		t.Errorf("history = %q, want [rejected ok]", history)
	}
}
`,
			},
			expectedOutputDescription: '`history` ends up as `[rejected ok]`.',
		},
	],
	summary: [
		'`defer f(x)` runs `f(x)` when the surrounding function returns — normally, early, or during a panic.',
		'Deferred calls run LIFO; arguments are evaluated at the defer statement.',
		'Deferred closures run after `return` sets the results, so they can modify named results.',
		'Defers are per function, not per block: avoid them in loops.',
		'`os.Exit` and `log.Fatal` skip deferred calls.',
	],
	furtherReading: [
		{ title: 'The Go spec: Defer statements', url: 'https://go.dev/ref/spec#Defer_statements', kind: 'spec' },
		{ title: 'Defer, Panic, and Recover', url: 'https://go.dev/blog/defer-panic-and-recover', kind: 'blog', note: 'The three rules of defer, from the Go team.' },
		{ title: 'Effective Go: Defer', url: 'https://go.dev/doc/effective_go#defer', kind: 'official' },
		{ title: 'Go by Example: Defer', url: 'https://gobyexample.com/defer', kind: 'tutorial' },
	],
  thinking: {
    model: '`defer` pins a cleanup note to the current function\'s exit door, and notes come off last-pinned first. The note\'s arguments are filled in when you pin it, not when it runs, and the door is the function\'s return, not the end of a block or loop.',
    questions: [
      'Which resource did I just acquire, and is its cleanup deferred on the next line?',
      'Which function\'s exit will this run at? Am I inside a loop?',
      'Are the arguments evaluated now (when deferred) or should they be read later (use a closure)?',
      'Does the cleanup return an error that matters (closing a written file)?',
      'Will this path end in `os.Exit` or `log.Fatal`, which skip defers?',
    ],
    approach: [
      'Acquire, check the error, then defer the release on the very next line.',
      'If you are in a loop, move the body into a function so each iteration\'s defer runs at the end of that iteration.',
      'Decide whether arguments should be captured now (pass them) or read at exit (closure).',
      'For writes, capture the `Close` error into a named result so it is not lost.',
    ],
    rulesOfThumb: [
      'Deferring in a long loop delays every cleanup to the end of the function and can exhaust file handles.',
      'Defers run in LIFO order, which releases resources in the reverse order you acquired them, usually what you want.',
      'Ignoring the error from `Close` is fine for reads and risky for writes.',
    ],
    misconceptions: [
      {
        myth: 'A deferred call reads its arguments when it runs.',
        reality: 'Arguments are evaluated when the defer statement executes; only the call is postponed.',
      },
    ],
    models: ['one-owner-per-resource', 'run-it-in-your-head'],
  },
}
