import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md.ts'

const traceCode = `package main

import "fmt"

func safeDiv(a, b int) (q int, err error) {
	defer func() {
		if r := recover(); r != nil {
			err = fmt.Errorf("recovered: %v", r)
		}
	}()
	q = a / b
	return q, nil
}

func main() {
	fmt.Println(safeDiv(10, 2))
	fmt.Println(safeDiv(1, 0))
	fmt.Println("still running")
}`

type V = { name: string; type: string; value: string; changed?: boolean }
const D = 'func() { if r := recover(); ... }'
const sd = (a: number, b: number, q: string, err: string, changed: string[] = [], deferred = true) => ({
  func: 'safeDiv',
  vars: [
    { name: 'a', type: 'int', value: String(a) },
    { name: 'b', type: 'int', value: String(b) },
    { name: 'q', type: 'int', value: q, changed: changed.includes('q') },
    { name: 'err', type: 'error', value: err, changed: changed.includes('err') },
  ] as V[],
  ...(deferred ? { deferred: [D] } : {}),
})
const OUT1 = '5 <nil>\n'
const OUT2 = OUT1 + '0 recovered: runtime error: integer divide by zero\n'
const panicVal = 'runtime error: integer divide by zero'

export const lesson: Lesson = {
  id: 'l2-recover',
  moduleId: 'l2-m26-panic-recover',
  title: 'recover and when to use it',
  minutes: 12,
  glossary: ['recover', 'panic', 'defer', 'named-result', 'goroutine', 'middleware'],
  objectives: [
    'Stop a panic with recover called directly in a deferred function',
    'Convert a panic into an error through a named result parameter',
    'Recover at API and goroutine boundaries, and nowhere else',
    'Avoid the classic mistakes: recover in the wrong place, swallowed panics, unnamed results',
  ],
  skills: ['errors'],
  intro: md(
    "`recover` is a built-in function that stops a panic in progress. Called from a deferred function while its goroutine is panicking, it returns the value passed to `panic` and the goroutine resumes normally: the function whose deferred call recovered returns to its caller as if nothing had happened. Called at any other time, it returns `nil` and does nothing.",
    "Recovery exists for **boundaries**: places where one failing piece of work must not take down everything else. An HTTP server recovers a panicking handler so other requests keep being served; a job runner turns a crashing job into a failed-job error; a parser that uses panics internally for deep error exits turns them back into an `error` before returning to callers.",
    "It is not a `try/catch`. You don't sprinkle it around to handle failures; those are `error` values. A recovered panic still means a bug happened, so the boundary should log it, with the stack, and report a failure.",
  ),
  analogy: md(
    "A circuit breaker in a house. A short circuit in one appliance trips the breaker for that room instead of burning down the house, and the rest of the house keeps its power. But the breaker doesn't fix the appliance: someone still has to look at what shorted. And a breaker only works if it's installed in that room's circuit (a deferred call in the panicking goroutine); one in the neighbour's house does nothing.",
  ),
  visual: {
    spec: {
      kind: 'exec',
      props: {
        title: 'Turning a panic into an error',
        code: traceCode,
        steps: [
          {
            line: 16,
            note: '`main` calls `safeDiv(10, 2)`. Named results `q` and `err` start at their zero values.',
            frames: [{ func: 'main', vars: [] }, sd(10, 2, '0', 'nil', [], false)],
          },
          {
            line: 6,
            note: 'The deferred closure is registered. It captures the **named result** `err`, so it can change what `safeDiv` returns.',
            frames: [{ func: 'main', vars: [] }, sd(10, 2, '0', 'nil')],
          },
          {
            line: 12,
            note: '`q` becomes 5 and `return q, nil` sets the results. Then the deferred closure runs: there is no panic, so `recover()` returns `nil` and nothing changes.',
            frames: [{ func: 'main', vars: [] }, sd(10, 2, '5', 'nil', ['q'])],
          },
          {
            line: 16,
            note: '`main` prints the results.',
            frames: [{ func: 'main', vars: [] }],
            output: OUT1,
          },
          {
            line: 11,
            note: 'Second call, `b == 0`: integer division by zero **panics**. `q` is never assigned and `return` never runs.',
            frames: [{ func: 'main', vars: [] }, { ...sd(1, 0, '0', 'nil'), func: 'safeDiv (panicking)' }],
            output: OUT1,
          },
          {
            line: 7,
            note: 'Unwinding runs the deferred closure. It calls `recover()` **directly**, so it receives the panic value (a `runtime.Error`) and the panic **stops**.',
            frames: [{ func: 'main', vars: [] }, sd(1, 0, '0', 'nil'), { func: 'safeDiv.func1 (deferred)', vars: [{ name: 'r', type: 'any', value: panicVal, changed: true }] }],
            output: OUT1,
          },
          {
            line: 8,
            note: 'The closure assigns the named result `err`. This is the only way to change what a function returns after it panicked.',
            frames: [{ func: 'main', vars: [] }, sd(1, 0, '0', '"recovered: runtime error: integer divide by zero"', ['err']), { func: 'safeDiv.func1 (deferred)', vars: [{ name: 'r', type: 'any', value: panicVal }] }],
            output: OUT1,
          },
          {
            line: 17,
            note: '`safeDiv` returns **normally** with `(0, err)`. From `main`\'s point of view it was an ordinary error.',
            frames: [{ func: 'main', vars: [] }],
            output: OUT2,
          },
          {
            line: 18,
            note: 'The program keeps running.',
            frames: [{ func: 'main', vars: [] }],
            output: OUT2 + 'still running\n',
          },
        ],
      },
    },
    caption: md(
      "`safeDiv.func1` is the name the compiler gives the anonymous deferred function (you'll see such names in stack traces). Real code would just check `b == 0`; dividing by zero here is only a convenient way to trigger a run-time panic.",
    ),
  },
  internals: md(
    "### Spec guarantees",
    "- `recover()` returns `nil` (and has no effect) if the goroutine is not panicking, or if `recover` was **not called directly by a deferred function**.\n- Otherwise it stops the panicking sequence and returns the panic value. The function that deferred the recovering call then returns normally to its caller, with whatever values its result parameters hold.\n- Only **named** result parameters can be changed by a deferred function. With unnamed results, a function that panicked before its `return` statement ran returns their zero values after recovery.\n- Recovery is per goroutine: a deferred `recover` in one goroutine never sees a panic in another. An unrecovered panic in any goroutine terminates the program.\n- Since Go 1.21, `panic(nil)` panics with a `*runtime.PanicNilError`, so `recover() != nil` reliably means \"a panic was stopped\".",
    "### gc implementation detail",
    "When unwinding finds a deferred call that recovered, the runtime adjusts the stack and resumes execution at the deferring function's return sequence, so its result parameters are returned as they are. This makes the panicking path much slower than a normal return (stack scanning, unwinding), which is one more reason not to use panic/recover for ordinary control flow. `runtime/debug.Stack()` called inside the recovering deferred function still sees the frames of the panicking code, so you can log where the panic happened.",
  ),
  deepDive: md(
    "### Boundary 1: APIs",
    "A package may use `panic` internally (for example, to bail out of deep recursion in a parser or encoder; `encoding/json`'s encoder does this with an internal `jsonError` type), but it should convert the panic to an `error` at its exported API and re-panic anything it didn't create itself:",
    fence(`type parseError struct{ msg string }

func Parse(src string) (n Node, err error) {
	defer func() {
		if r := recover(); r != nil {
			pe, ok := r.(parseError)
			if !ok {
				panic(r) // not ours: a real bug, keep crashing
			}
			err = errors.New(pe.msg)
		}
	}()
	return parseExpr(src), nil
}`),
    "### Boundary 2: goroutines",
    "Each goroutine you start must protect itself; `main`'s deferred calls can't. A worker that must not crash the process recovers at its top and reports the failure:",
    fence(`go func() {
	defer func() {
		if r := recover(); r != nil {
			log.Printf("job %d panicked: %v\\n%s", id, r, debug.Stack())
			results <- fmt.Errorf("job %d: panic: %v", id, r)
		}
	}()
	results <- runJob(id)
}()`),
    "### Boundary 3: servers",
    "`net/http` already recovers a panicking handler, logs the value and stack, and closes that connection; the server keeps running. (`http.ErrAbortHandler` is the one panic value it deliberately doesn't log.) Middleware that turns panics into `500` responses follows the same pattern.",
    "### Should you recover at all?",
    "After a panic, the program's state may be inconsistent: a mutex left locked, a half-updated data structure. Recovering is safe when the failed work is isolated (one request, one job). If shared state might be corrupted, crashing and restarting is often the more honest choice.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"errors"
	"fmt"
	"runtime"
)

var ErrInternal = errors.New("internal error")

// call runs f and converts a panic into an error.
func call(name string, f func() int) (result int, err error) {
	defer func() {
		r := recover()
		if r == nil {
			return
		}
		if e, ok := r.(error); ok {
			err = fmt.Errorf("%s: %w: %w", name, ErrInternal, e)
		} else {
			err = fmt.Errorf("%s: %w: %v", name, ErrInternal, r)
		}
	}()
	return f(), nil
}

func main() {
	fmt.Println(recover())

	n, err := call("ok", func() int { return 42 })
	fmt.Println(n, err)

	_, err = call("index", func() int {
		var s []int
		return s[3]
	})
	fmt.Println(err)
	_, isRuntime := errors.AsType[runtime.Error](err)
	fmt.Println(errors.Is(err, ErrInternal), isRuntime)

	_, err = call("explicit", func() int { panic("unreachable state") })
	fmt.Println(err)
}`,
    expectedOutput: `<nil>
42 <nil>
index: internal error: runtime error: index out of range [3] with length 0
true true
explicit: internal error: unreachable state`,
  },
  walkthrough: [
    { lines: [12, 25], text: "`call` is a boundary. Its results are **named**, so the deferred closure can set `err` after a panic." },
    { lines: [13, 17], text: "`recover()` is called directly in the deferred function. `nil` means no panic: leave the results alone." },
    { lines: [18, 22], text: "Panic values can be anything. If it's an `error`, wrap it with `%w` so callers can still inspect it; otherwise format it with `%v`. Both forms also wrap the `ErrInternal` sentinel (two `%w` verbs, Go 1.20)." },
    { lines: [28, 28], text: "Outside a deferred call, or when nothing is panicking, `recover` returns `nil` and does nothing." },
    { lines: [30, 31], text: "No panic: `call` returns `f()`'s result and a nil error." },
    { lines: [33, 39], text: "The out-of-range index panics with a `runtime.Error`. `call` returns it as an ordinary error; because it was wrapped with `%w`, `errors.AsType[runtime.Error]` still finds it." },
    { lines: [41, 42], text: "A non-error panic value (a string) is formatted into the message." },
  ],
  mistakes: [
    {
      title: 'Calling recover from a helper inside the deferred function',
      wrong: `func logPanic() {
	if r := recover(); r != nil {
		fmt.Println("recovered:", r)
	}
}

func a() {
	defer func() { logPanic() }() // recover is NOT called directly by the deferred function
	panic("a")
}`,
      right: `func a() {
	defer logPanic() // logPanic itself is the deferred function
	panic("a")
}`,
      explanation: md(
        "`recover` only works when called **directly** by the deferred function. One extra call level and it returns `nil`; the panic continues:",
        fence(`panic: a

goroutine 1 [running]:`, 'text'),
        "`defer logPanic()` works because then `logPanic` *is* the deferred function.",
      ),
    },
    {
      title: 'Recovering without named results (silent success)',
      wrong: `func half(n int) (int, error) {
	var err error
	defer func() {
		if r := recover(); r != nil {
			err = fmt.Errorf("panic: %v", r)
		}
	}()
	return 10 / n, err
}`,
      right: `func half(n int) (q int, err error) {
	defer func() {
		if r := recover(); r != nil {
			err = fmt.Errorf("panic: %v", r)
		}
	}()
	return 10 / n, nil
}`,
      explanation: "The deferred closure sets a local variable, but the `return` statement never ran, so the unnamed results stay at their zero values. `half(0)` returns `0 <nil>`: the failure disappears. Only named results let a deferred function change the return values.",
    },
    {
      title: 'Expecting main to recover a panic in another goroutine',
      wrong: `func main() {
	defer func() { recover() }()
	go func() {
		panic("worker failed") // crashes the whole program
	}()
	time.Sleep(time.Second)
}`,
      right: `go func() {
	defer func() {
		if r := recover(); r != nil {
			log.Printf("worker: %v", r)
		}
	}()
	panic("worker failed")
}()`,
      explanation: "Panics unwind only the goroutine they happen in. `main`'s deferred function is on a different stack and never sees it. Every goroutine that might panic and must not crash the process needs its own recover at the top.",
    },
    {
      title: 'Swallowing panics',
      wrong: `defer func() { recover() }()`,
      right: `defer func() {
	if r := recover(); r != nil {
		log.Printf("panic: %v\\n%s", r, debug.Stack())
		err = fmt.Errorf("internal error: %v", r)
	}
}()`,
      explanation: "A bare `recover()` hides a bug: the operation quietly does nothing and nobody learns why. Always log the value and stack (`runtime/debug.Stack()`) and report failure to the caller.",
    },
  ],
  bestPractices: [
    "Recover only at boundaries: exported APIs that use panics internally, goroutine tops, request or job runners.",
    "Call `recover` directly in the deferred function (`defer func() { if r := recover(); r != nil {...} }()` or `defer handler()`).",
    "Use named results so the deferred function can return an error after recovering.",
    "Log the panic value and `debug.Stack()`; never discard a recovered panic silently.",
    "Re-panic values you don't recognize; don't turn other code's bugs into ordinary errors.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'Where does the panic stop? What is printed?',
      code: `package main

import "fmt"

func inner() {
	defer fmt.Println("inner deferred")
	panic("boom")
}

func middle() (s string) {
	defer func() {
		if r := recover(); r != nil {
			s = fmt.Sprint("middle recovered ", r)
		}
	}()
	inner()
	return "middle finished"
}

func main() {
	fmt.Println(middle())
	fmt.Println(recover())
}`,
      answer: `inner deferred
middle recovered boom
<nil>`,
      explanation: "The panic unwinds `inner` (running its deferred call) and reaches `middle`, whose deferred closure recovers and sets the named result. `return \"middle finished\"` never runs. Back in `main`, nothing is panicking, so `recover()` returns `nil`.",
    },
    {
      kind: 'mcq',
      prompt: 'Which deferred call actually stops a panic in `f`?',
      code: `func h() { recover() }

func f() {
	defer h()              // (A)
	defer func() { h() }() // (B)
	panic("x")
}`,
      options: ['(A) only', '(B) only', 'Both', 'Neither'],
      answer: 0,
      explanation: "Deferred calls run LIFO, so (B) runs first: `h` is called *by* the deferred closure, not as the deferred function itself, so its `recover` returns nil. Then (A) runs: `h` **is** the deferred function, so its `recover` stops the panic.",
    },
    {
      kind: 'findbug',
      prompt: 'This function is meant to report panics as errors, but callers always get a nil error. Click the line responsible.',
      code: `func Run(job func()) error {
	var err error
	defer func() {
		if r := recover(); r != nil {
			err = fmt.Errorf("job panicked: %v", r)
		}
	}()
	job()
	return err
}`,
      bugLines: [1],
      explanation: "The result is unnamed. After a panic, `return err` never executes, and assigning the local `err` in the deferred closure doesn't affect the return value. Declare `func Run(job func()) (err error)` and drop the local variable.",
    },
    {
      kind: 'mcq',
      prompt: 'When is recovering from a panic most clearly appropriate?',
      options: [
        'Around every call that might fail, instead of checking errors',
        'At the top of each request handler or background job, to keep one failure from crashing the service',
        'In main, to catch panics from all goroutines',
        'Never: recover is deprecated',
      ],
      answer: 1,
      explanation: "Isolated units of work are the classic boundary. Recover is not error handling, can't see other goroutines' panics, and is certainly not deprecated.",
    },
  ],
  exercises: [
    {
      id: 'l2-recover-ex1',
      title: 'A panic-safe runner',
      kind: 'debug',
      difficulty: 'medium',
      prompt: md(
        "`SafeRun` should run `f` and turn any panic into a returned error instead of crashing, but callers always get `nil`. Fix it so that:",
        "- if `f` returns normally, `SafeRun` returns `nil`\n- if `f` panics with an **error** value `e`, it returns an error with message `panic: <e>` that **wraps** `e` (so `errors.Is` / `errors.As` still work on it)\n- if `f` panics with any other value `v`, it returns an error with message `panic: <v>`",
      ),
      starter: `package main

import (
	"fmt"
	"io"
)

// SafeRun runs f and converts a panic into an error.
func SafeRun(f func()) error {
	var err error
	defer func() {
		if r := recover(); r != nil {
			err = fmt.Errorf("panic: %v", r)
		}
	}()
	f()
	return err
}

func main() {
	fmt.Println(SafeRun(func() {}))
	fmt.Println(SafeRun(func() { panic("boom") }))
	fmt.Println(SafeRun(func() { panic(io.EOF) }))
}`,
      solution: `package main

import (
	"fmt"
	"io"
)

// SafeRun runs f and converts a panic into an error.
func SafeRun(f func()) (err error) {
	defer func() {
		r := recover()
		if r == nil {
			return
		}
		if e, ok := r.(error); ok {
			err = fmt.Errorf("panic: %w", e)
			return
		}
		err = fmt.Errorf("panic: %v", r)
	}()
	f()
	return nil
}

func main() {
	fmt.Println(SafeRun(func() {}))
	fmt.Println(SafeRun(func() { panic("boom") }))
	fmt.Println(SafeRun(func() { panic(io.EOF) }))
}`,
      hints: [
        "After a panic, `return err` never runs. How can a deferred function change a return value?",
        "Name the result: `func SafeRun(f func()) (err error)`, and assign `err` in the deferred closure.",
        "Use a comma-ok assertion `e, ok := r.(error)` and wrap with `%w` when it is an error, `%v` otherwise.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"errors"
	"io"
	"runtime"
	"testing"
)

func TestSafeRun(t *testing.T) {
	if err := SafeRun(func() {}); err != nil {
		t.Errorf("no panic: got %v, want nil", err)
	}
	err := SafeRun(func() { panic("boom") })
	if err == nil || err.Error() != "panic: boom" {
		t.Errorf("string panic: got %v, want panic: boom", err)
	}
	err = SafeRun(func() { panic(io.EOF) })
	if err == nil || err.Error() != "panic: EOF" || !errors.Is(err, io.EOF) {
		t.Errorf("error panic: got %v; want message panic: EOF wrapping io.EOF", err)
	}
	err = SafeRun(func() {
		var m map[string]int
		m["x"] = 1
	})
	if _, ok := errors.AsType[runtime.Error](err); !ok {
		t.Errorf("runtime panic should be wrapped as a runtime.Error, got %v", err)
	}
}`,
      },
      expectedOutputDescription: '`TestSafeRun` passes.',
    },
  ],
  summary: [
    'recover stops a panic only when called directly by a deferred function in the panicking goroutine; otherwise it returns nil.',
    'After recovery the deferring function returns normally; only named results can carry an error out.',
    'Recover at boundaries (APIs, goroutine tops, request and job runners), never as everyday error handling.',
    'Each goroutine needs its own recover; an unrecovered panic anywhere crashes the program.',
    'Never swallow panics: log the value and stack, report a failure, and re-panic values you don’t own.',
  ],
  furtherReading: [
    { title: 'Defer, Panic, and Recover', url: 'https://go.dev/blog/defer-panic-and-recover', kind: 'blog' },
    { title: 'Language spec: Handling panics', url: 'https://go.dev/ref/spec#Handling_panics', kind: 'spec' },
    { title: 'Effective Go: Recover', url: 'https://go.dev/doc/effective_go#recover', kind: 'official' },
    { title: 'Package runtime/debug: Stack', url: 'https://pkg.go.dev/runtime/debug#Stack', kind: 'package' },
  ],
  thinking: {
    model:
      'Recover is a bulkhead, not a mop: you install it at a boundary (one HTTP request, one job, one goroutine) so a bug in one unit of work does not sink the whole process. Below the boundary, let panics travel; at it, log the value and stack and turn the panic into a failure for that unit.',
    questions: [
      'Where is the boundary of one independent unit of work here?',
      'Is the `recover` call made directly by a deferred function in the same goroutine that may panic?',
      'How does the caller learn the work failed: a named error result, a status code, a failed-job record?',
      'Is the shared state still consistent after a panic halfway through, or should the process exit?',
      'Is this a panic value I own and expect, or one I should re-panic?',
    ],
    approach: [
      'Identify the boundaries: request handlers, job runners, the top of each long-lived goroutine.',
      'At each, `defer func() { if r := recover(); r != nil { ... } }()` directly in the function that runs the work.',
      'Log the value with `debug.Stack()`, increment a metric, and convert it to an error through a named result.',
      'Decide whether to continue: if locks or shared data could be half-updated, prefer crashing and restarting.',
    ],
    rulesOfThumb: [
      'Every goroutine you start that must not crash the process needs its own `recover`.',
      'Never recover just to ignore; a silent recover hides bugs and corrupt state.',
      '`net/http` already recovers handler panics but just drops the connection; your own middleware should log with request context and return a 500.',
      'Inside a package, panic plus recover can simplify deep error exits, but never let it cross the API.',
    ],
    misconceptions: [
      {
        myth: 'A `recover` in `main` protects the whole program.',
        reality: 'Recover only works in the panicking goroutine. A panic in any other goroutine still crashes the program.',
      },
      {
        myth: 'Calling `recover` anywhere in a deferred chain stops the panic.',
        reality: 'It must be called directly by the deferred function. Called from a helper that the deferred function calls, it returns nil.',
      },
    ],
    models: ['blast-radius', 'what-if-it-fails'],
  },
}
