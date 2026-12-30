import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l7d.ts'

const traceCode = `package main

import (
	"fmt"
	"path/filepath"
	"runtime"
	"strings"
)

type Order struct{ Items []string }

func firstItem(o *Order) string {
	return o.Items[0]
}

// panicSite reports the innermost non-runtime frame of a panicking
// goroutine. Call it from a deferred function that recovers.
func panicSite() string {
	pcs := make([]uintptr, 32)
	n := runtime.Callers(3, pcs) // skip Callers, panicSite and the deferred func
	frames := runtime.CallersFrames(pcs[:n])
	for {
		f, more := frames.Next()
		if !strings.HasPrefix(f.Function, "runtime.") {
			return fmt.Sprintf("%s %s:%d", f.Function, filepath.Base(f.File), f.Line)
		}
		if !more {
			return "unknown"
		}
	}
}

func handle(o *Order) (resp string, err error) {
	defer func() {
		if r := recover(); r != nil {
			err = fmt.Errorf("%v [at %s]", r, panicSite())
		}
	}()
	return "first=" + firstItem(o), nil
}

func main() {
	for _, o := range []*Order{{Items: []string{"book"}}, {}, nil} {
		resp, err := handle(o)
		if err != nil {
			fmt.Println("recovered:", err)
			continue
		}
		fmt.Println(resp)
	}
}`

export const lesson: Lesson = {
  id: 'l7-debugging-delve',
  moduleId: 'l7-m24-production-debugging',
  title: 'Delve and post-mortem debugging',
  minutes: 14,
  glossary: ['inlining', 'panic', 'goroutine', 'go-build'],
  objectives: [
    'Drive Delve: breakpoints, stepping, locals, stack and goroutine inspection',
    'Know when to debug live (dlv attach) and when to debug after the fact (dlv core)',
    'Produce core dumps with GOTRACEBACK=crash and keep crash output with debug.SetCrashOutput',
    'Locate a panic site programmatically with runtime.Callers and CallersFrames',
  ],
  skills: ['production', 'errors'],
  intro: md(
    "Logs and profiles tell you *that* something went wrong. A debugger tells you *exactly what state* the program was in: the value of every local, which goroutine was where, and how it got there. **Delve** (`dlv`) is the Go debugger. It understands goroutines, interfaces, slices, maps and the Go runtime in a way that generic debuggers like gdb do not.",
    "There are two ways to use it. **Live**: start the program under dlv, or attach to a running process, set breakpoints and step. **Post-mortem**: load a **core dump**, a snapshot of the process memory written when it crashed, and inspect it at leisure, long after the process is gone. For production incidents post-mortem is often the only option, because pausing a live server at a breakpoint stops it serving traffic.",
  ),
  analogy: md(
    "Live debugging is pausing a film to inspect a frame, then playing it one frame at a time. A core dump is a single photograph taken at the moment of the crash: you can't press play, but you can zoom in on every detail, as many times as you like.",
  ),
  visual: {
    spec: {
      kind: 'exec',
      props: {
        title: 'What Delve shows at a breakpoint in firstItem (stack, args, locals)',
        code: traceCode,
        steps: [
          {
            line: 44,
            note: 'First iteration: `o` points at an order with one item. `handle(o)` is called. In dlv: `break main.go:13`, then `continue`.',
            frames: [{ func: 'main', vars: [{ name: 'o', type: '*Order', value: '0xc000010018', pointsTo: 'order1', changed: true }] }],
            heap: [{ id: 'order1', label: 'Order', fields: [{ name: 'Items', type: '[]string', value: '[book]' }] }],
          },
          {
            line: 34,
            note: '`handle` registers its deferred recover function before doing anything else. `resp` and `err` are named results, so the deferred function can set `err`.',
            frames: [
              { func: 'main', vars: [{ name: 'o', type: '*Order', value: '0xc000010018', pointsTo: 'order1' }] },
              { func: 'handle', vars: [
                { name: 'o', type: '*Order', value: '0xc000010018', pointsTo: 'order1' },
                { name: 'resp', type: 'string', value: '""' },
                { name: 'err', type: 'error', value: '<nil>' },
              ], deferred: ['func1 (recover)'] },
            ],
            heap: [{ id: 'order1', label: 'Order', fields: [{ name: 'Items', type: '[]string', value: '[book]' }] }],
          },
          {
            line: 13,
            note: 'Breakpoint hit. `bt` lists these three frames; `args` shows `o`; `print o.Items` shows `[]string len: 1, cap: 1, ["book"]`.',
            frames: [
              { func: 'main', vars: [{ name: 'o', type: '*Order', value: '0xc000010018', pointsTo: 'order1' }] },
              { func: 'handle', vars: [
                { name: 'o', type: '*Order', value: '0xc000010018', pointsTo: 'order1' },
                { name: 'resp', type: 'string', value: '""' },
                { name: 'err', type: 'error', value: '<nil>' },
              ], deferred: ['func1 (recover)'] },
              { func: 'firstItem', vars: [{ name: 'o', type: '*Order', value: '0xc000010018', pointsTo: 'order1', changed: true }] },
            ],
            heap: [{ id: 'order1', label: 'Order', fields: [{ name: 'Items', type: '[]string', value: '[book]' }] }],
          },
          {
            line: 49,
            note: '`stepout` twice returns to `main`; no panic, so the deferred function found `recover() == nil`. `resp` is printed.',
            frames: [{ func: 'main', vars: [
              { name: 'o', type: '*Order', value: '0xc000010018', pointsTo: 'order1' },
              { name: 'resp', type: 'string', value: '"first=book"', changed: true },
              { name: 'err', type: 'error', value: '<nil>' },
            ] }],
            heap: [{ id: 'order1', label: 'Order', fields: [{ name: 'Items', type: '[]string', value: '[book]' }] }],
            output: 'first=book\n',
          },
          {
            line: 13,
            note: 'Second iteration, breakpoint hit again. `print o.Items` shows `[]string len: 0, cap: 0, nil`: the bug is visible **before** the panic. `next` would panic here.',
            frames: [
              { func: 'main', vars: [{ name: 'o', type: '*Order', value: '0xc000010030', pointsTo: 'order2', changed: true }] },
              { func: 'handle', vars: [
                { name: 'o', type: '*Order', value: '0xc000010030', pointsTo: 'order2' },
                { name: 'resp', type: 'string', value: '""' },
                { name: 'err', type: 'error', value: '<nil>' },
              ], deferred: ['func1 (recover)'] },
              { func: 'firstItem', vars: [{ name: 'o', type: '*Order', value: '0xc000010030', pointsTo: 'order2' }] },
            ],
            heap: [
              { id: 'order2', label: 'Order', fields: [{ name: 'Items', type: '[]string', value: '[]' }] },
            ],
            output: 'first=book\n',
          },
          {
            line: 36,
            note: 'The index panics. While unwinding, the runtime runs `handle`\'s deferred function. `recover()` returns the runtime error, and `panicSite` walks the stack, which still contains the panicking `firstItem` frame, to name the site.',
            frames: [
              { func: 'main', vars: [{ name: 'o', type: '*Order', value: '0xc000010030', pointsTo: 'order2' }] },
              { func: 'handle', vars: [
                { name: 'o', type: '*Order', value: '0xc000010030', pointsTo: 'order2' },
                { name: 'resp', type: 'string', value: '""' },
                { name: 'err', type: 'error', value: 'runtime error: index out of range [0] with length 0 [at main.firstItem main.go:13]', changed: true },
              ] },
              { func: 'handle.func1', vars: [{ name: 'r', type: 'any', value: 'runtime error: index out of range [0] with length 0', changed: true }] },
            ],
            heap: [{ id: 'order2', label: 'Order', fields: [{ name: 'Items', type: '[]string', value: '[]' }] }],
            output: 'first=book\n',
          },
          {
            line: 46,
            note: '`handle` returns normally with the named `err` set, and `main` logs it. The third order (`nil`) follows the same path with a nil pointer dereference.',
            frames: [{ func: 'main', vars: [
              { name: 'o', type: '*Order', value: '0xc000010030', pointsTo: 'order2' },
              { name: 'resp', type: 'string', value: '""' },
              { name: 'err', type: 'error', value: 'runtime error: index out of range [0] with length 0 [at main.firstItem main.go:13]', changed: true },
            ] }],
            heap: [{ id: 'order2', label: 'Order', fields: [{ name: 'Items', type: '[]string', value: '[]' }] }],
            output: 'first=book\nrecovered: runtime error: index out of range [0] with length 0 [at main.firstItem main.go:13]\n',
          },
        ],
      },
    },
    caption: md(
      "The frames panel is what `bt` (stack) prints and the variables are what `args`, `locals` and `print` show. Addresses are illustrative. The `[]` and `nil` notes about Delve's output describe its documented display format; this lesson's sandbox has no debugger.",
    ),
  },
  internals: md(
    "### Delve essentials",
    "Install with `go install github.com/go-delve/delve/cmd/dlv@latest`. The entry points:",
    "- `dlv debug [pkg]` builds the package with optimizations off and starts it under the debugger. `dlv test [pkg]` does the same for tests.\n- `dlv exec ./bin` debugs an existing binary. Build it with `go build -gcflags=all=\"-N -l\"` (no optimizations, no inlining) or many variables will show as optimized away.\n- `dlv attach <pid>` attaches to a running process. On Linux this needs ptrace permission; in a container that usually means `CAP_SYS_PTRACE`.\n- `dlv core ./bin ./core` opens a core dump.\n- `--headless --listen=:2345 --api-version=2` runs any of these as a server for an editor (VS Code, GoLand) to connect to.",
    fence(`(dlv) break main.go:13          # or: break main.firstItem
(dlv) condition 1 len(o.Items) == 0   # only stop on the interesting case
(dlv) continue
(dlv) bt                        # stack of the current goroutine
(dlv) args                      # function arguments
(dlv) locals                    # local variables
(dlv) print o.Items             # any Go expression over the program's state
(dlv) next / step / stepout     # line over, into, out of
(dlv) goroutines                # every goroutine and where it is
(dlv) goroutine 42 bt           # stack of another goroutine
(dlv) frame 2 locals            # locals of a caller frame`, 'text'),
    "### Optimized binaries",
    "Production binaries are built with optimizations and inlining. Delve can still debug them, but some variables live only in registers and appear as `(optimized away)`, and inlined functions have no frame of their own. That is the trade-off: debug builds are easier to inspect but are not what you ship. You can ship with DWARF intact (the default) and accept the reduced fidelity; stripping with `-ldflags=\"-s -w\"` removes the symbol table and DWARF, and a core from such a binary is far less useful.",
    "### Core dumps",
    "By default an unrecovered panic prints the panicking goroutine's stack and exits with status 2. `GOTRACEBACK` changes that: `all` prints every goroutine, `system` adds runtime frames, and `crash` prints everything and then aborts with `SIGABRT` so the OS writes a core dump (on Linux, if `ulimit -c` allows it; `kernel.core_pattern` decides where). `debug.SetTraceback(\"crash\")` sets the same level from code.",
    "Separately, `debug.SetCrashOutput(f, debug.CrashOptions{})` (Go 1.23+) copies fatal crash output to a file in addition to stderr, so the stack survives even if your log pipeline drops stderr during a crash loop.",
  ),
  deepDive: md(
    "### Live vs post-mortem in production",
    "Attaching a debugger to a production process **stops it** at every breakpoint: health checks fail, requests time out, the orchestrator may kill it. If you must debug live, take the instance out of the load balancer first. Usually it is better to capture state (goroutine dump, heap profile, core dump) and analyze offline.",
    "### Getting a core without crashing",
    "On Linux, `gcore <pid>` (part of gdb) writes a core of a running process without stopping it for long; `dlv core` can open it. Core files contain the full heap, including secrets and user data, so handle them like production data: restricted access, short retention.",
    "### Why not gdb?",
    "gdb works on Go binaries for some tasks, but it does not understand goroutines scheduled across threads, Go's calling convention details or runtime data structures as well as Delve does. The Go documentation recommends Delve for Go programs.",
    "### Finding the panic site in code",
    "The example uses `runtime.Callers` and `runtime.CallersFrames` from inside a deferred `recover`. During a panic the deferred function runs **on top of** the panicking frames, so the stack still contains the function that panicked. `CallersFrames` also expands inlined calls, which raw program counters would hide.",
  ),
  example: {
    runnable: true,
    code: traceCode,
    expectedOutput: `first=book
recovered: runtime error: index out of range [0] with length 0 [at main.firstItem main.go:13]
recovered: runtime error: invalid memory address or nil pointer dereference [at main.firstItem main.go:13]`,
  },
  walkthrough: [
    { lines: [12, 14], text: "`firstItem` has two latent bugs: an empty `Items` slice panics with index out of range, and a nil `*Order` panics with a nil pointer dereference. Both happen on line 13." },
    { lines: [18, 21], text: "`runtime.Callers(3, pcs)` fills `pcs` with return addresses, skipping `Callers` itself, `panicSite` and the deferred closure. `CallersFrames` turns them into function, file and line, including inlined frames." },
    { lines: [22, 30], text: "The innermost frames belong to the runtime's panic machinery (`runtime.gopanic`, `runtime.goPanicIndex`, `runtime.panicmem`...). The first non-`runtime.` frame is where *your* code went wrong." },
    { lines: [33, 40], text: "`handle` is a recovery boundary, like the one `net/http` puts around each handler. The deferred function converts the panic into an error through the named result `err`." },
    { lines: [42, 51], text: "Three orders: a good one, an empty one, a nil one. The program survives both panics and reports exactly where each happened." },
  ],
  mistakes: [
    {
      title: 'Debugging an optimized binary and trusting "optimized away"',
      wrong: `go build -o app .
dlv exec ./app
(dlv) print total
# many locals are reported as optimized away or unreadable`,
      right: `dlv debug .                          # builds with -N -l for you
# or for an existing build:
go build -gcflags=all="-N -l" -o app .
dlv exec ./app`,
      explanation: "With optimizations on, variables may live only in registers, be merged, or disappear, and inlined calls have no frame. For local debugging, disable optimizations and inlining for all packages (`all=`). For production cores you get the optimized view; read it knowing that missing values are not necessarily zero.",
    },
    {
      title: 'Expecting a core dump from a plain panic',
      wrong: `ulimit -c unlimited
./app   # panics, exits with status 2, no core file`,
      right: `ulimit -c unlimited
GOTRACEBACK=crash ./app   # prints all goroutines, then SIGABRT -> core file`,
      explanation: "A normal Go panic exits the process cleanly with status 2; it does not raise a signal that produces a core. `GOTRACEBACK=crash` (or `debug.SetTraceback(\"crash\")`) makes the runtime abort instead. Also check the core size limit and `kernel.core_pattern`, especially in containers.",
    },
    {
      title: 'Recovering and continuing without recording where it happened',
      wrong: `defer func() {
	if r := recover(); r != nil {
		log.Println("recovered:", r) // which line? which request?
	}
}()`,
      right: `defer func() {
	if r := recover(); r != nil {
		slog.Error("panic", "value", r, "stack", string(debug.Stack()))
	}
}()`,
      explanation: "A recovered panic without a stack trace is nearly impossible to fix. `debug.Stack()` returns the current goroutine's formatted stack, which during a deferred call still includes the panicking frames. Log it (once per panic, not per request in a crash loop).",
    },
  ],
  bestPractices: [
    "Use `dlv debug` or `dlv test` locally; they build with optimizations and inlining off for you.",
    "In production, prefer capturing state (dumps, profiles, cores) over attaching a debugger to a live, serving process.",
    "Enable `GOTRACEBACK=crash` where you want cores, and treat core files as sensitive production data.",
    "Keep DWARF in shipped binaries if you want useful cores; stripping with `-s -w` trades debuggability for size.",
    "Every recovery boundary should log the panic value and a stack trace.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'Your service crashes about once a day with a nil pointer dereference that never reproduces locally. What gets you the most information about the state at the crash?',
      options: [
        'Attach dlv to one instance and set a breakpoint, waiting for the crash',
        'Run with GOTRACEBACK=crash and core dumps enabled, then open the core with dlv core',
        'Add more log lines and wait for the next crash',
        'Increase GOMAXPROCS',
      ],
      answer: 1,
      explanation: "A core dump captures every goroutine and the whole heap at the moment of the crash, and `dlv core` lets you inspect it offline. Attaching a debugger to a serving instance for a day disrupts it; extra logs only show what you guessed to log.",
    },
    {
      kind: 'predict',
      prompt: 'What does this print? Count lines from `package main` as line 1.',
      code: `package main

import (
	"fmt"
	"runtime"
)

func boom() {
	_, _, line, _ := runtime.Caller(0)
	fmt.Println("in boom at line", line)
	_, _, line, _ = runtime.Caller(1)
	fmt.Println("called from line", line)
}

func main() {
	boom()
}`,
      answer: 'in boom at line 9\ncalled from line 16',
      explanation: "`runtime.Caller(0)` reports the line of the `Caller` call itself (line 9). `Caller(1)` reports the caller's frame: the call to `boom()` on line 16.",
    },
    {
      kind: 'findbug',
      prompt: 'An engineer runs this to debug a production binary and sees most locals as "optimized away". Which line should change?',
      code: `# build.sh
go build -ldflags="-s -w" -o app ./cmd/app
dlv exec ./app
break main.process
continue`,
      bugLines: [2],
      explanation: "This build is optimized and also strips the symbol table and DWARF (`-s -w`), so Delve has almost nothing to work with. For debugging, build with `-gcflags=all=\"-N -l\"` and without `-s -w`, or simply use `dlv debug ./cmd/app`.",
    },
    {
      kind: 'mcq',
      prompt: 'What does `debug.SetCrashOutput` (Go 1.23+) do?',
      options: [
        'Writes a core dump to the given file',
        'Suppresses crash output on stderr',
        'Additionally writes unhandled-panic and fatal-error output to the given file',
        'Turns panics into errors',
      ],
      answer: 2,
      explanation: "It configures one extra file that receives the crash report, in addition to stderr. It does not produce a core dump and does not change panic semantics.",
    },
  ],
  exercises: [
    {
      id: 'l7-debugging-delve-ex1',
      title: 'A recovery boundary that names the panic site',
      kind: 'complete',
      difficulty: 'hard',
      prompt: md(
        "Implement `Protect(f func()) (err error)`. It runs `f`; if `f` returns normally, `Protect` returns `nil`. If `f` panics, `Protect` recovers and returns an error with the message:",
        fence('panic: <value> [at <function> <file>:<line>]', 'text'),
        "where the frame is the innermost frame whose function name does **not** start with `runtime.`, and `<file>` is the base name of the file (`main_test.go`, not a full path). Example: `panic: runtime error: integer divide by zero [at play.divide main_test.go:9]`.",
      ),
      starter: `package main

import "fmt"

// Protect runs f. If f panics, Protect recovers and returns an error
// "panic: <value> [at <function> <file>:<line>]" naming the innermost
// non-runtime frame where the panic happened. Otherwise it returns nil.
func Protect(f func()) (err error) {
	// TODO: defer a function that calls recover(). If it got a panic value,
	// walk runtime.Callers / runtime.CallersFrames, skip "runtime." frames,
	// and set err to the formatted message.
	f()
	return nil
}

func main() {
	fmt.Println(Protect(func() {}))
	fmt.Println(Protect(func() {
		var m map[string]int
		m["x"] = 1
	}))
}`,
      solution: `package main

import (
	"fmt"
	"path/filepath"
	"runtime"
	"strings"
)

// Protect runs f. If f panics, Protect recovers and returns an error
// "panic: <value> [at <function> <file>:<line>]" naming the innermost
// non-runtime frame where the panic happened. Otherwise it returns nil.
func Protect(f func()) (err error) {
	defer func() {
		r := recover()
		if r == nil {
			return
		}
		site := "unknown"
		pcs := make([]uintptr, 32)
		n := runtime.Callers(2, pcs) // skip Callers and this deferred func
		frames := runtime.CallersFrames(pcs[:n])
		for {
			fr, more := frames.Next()
			if !strings.HasPrefix(fr.Function, "runtime.") {
				site = fmt.Sprintf("%s %s:%d", fr.Function, filepath.Base(fr.File), fr.Line)
				break
			}
			if !more {
				break
			}
		}
		err = fmt.Errorf("panic: %v [at %s]", r, site)
	}()
	f()
	return nil
}

func main() {
	fmt.Println(Protect(func() {}))
	fmt.Println(Protect(func() {
		var m map[string]int
		m["x"] = 1
	}))
}`,
      hints: [
        "Use `defer func() { r := recover(); ... }()` and set the named result `err` inside it.",
        "Inside the deferred function, `runtime.Callers(2, pcs)` skips `Callers` and the deferred function itself; the panicking frames are still on the stack.",
        "Loop over `runtime.CallersFrames(pcs[:n]).Next()`, skip functions with the `runtime.` prefix, and format with `filepath.Base(frame.File)` and `frame.Line`.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"strings"
	"testing"
)

func divide(a, b int) int {
	return a / b
}

func TestProtect(t *testing.T) {
	if err := Protect(func() {}); err != nil {
		t.Fatalf("no panic: want nil error, got %v", err)
	}

	err := Protect(func() { divide(1, 0) })
	if err == nil {
		t.Fatal("divide by zero: want an error, got nil")
	}
	msg := err.Error()
	if !strings.HasPrefix(msg, "panic: runtime error: integer divide by zero [at ") {
		t.Errorf("message should start with the panic value, got %q", msg)
	}
	if !strings.HasSuffix(msg, ".divide main_test.go:9]") {
		t.Errorf("should point at divide in main_test.go:9, got %q", msg)
	}

	err = Protect(func() {
		panic("boom") // line 30
	})
	if err == nil || !strings.HasPrefix(err.Error(), "panic: boom [at ") ||
		!strings.HasSuffix(err.Error(), "main_test.go:30]") {
		t.Errorf("explicit panic: got %v", err)
	}
}` },
      expectedOutputDescription: '`TestProtect` passes.',
    },
  ],
  summary: [
    'Delve understands goroutines and Go types; use dlv debug/test locally, exec/attach for binaries and processes, core for crashes.',
    'Disable optimizations and inlining (-gcflags=all="-N -l") for faithful local debugging; production binaries show "optimized away".',
    'A plain panic exits with status 2; GOTRACEBACK=crash aborts and lets the OS write a core dump.',
    'debug.SetCrashOutput (Go 1.23+) mirrors crash output to a file.',
    'During a deferred recover, the panicking frames are still on the stack: runtime.Callers or debug.Stack can report them.',
  ],
  furtherReading: [
    { title: 'Delve: getting started', url: 'https://github.com/go-delve/delve/tree/master/Documentation/cli', kind: 'repo' },
    { title: 'Diagnostics: debugging', url: 'https://go.dev/doc/diagnostics#debugging', kind: 'official' },
    { title: 'runtime package: environment variables (GOTRACEBACK)', url: 'https://pkg.go.dev/runtime#hdr-Environment_Variables', kind: 'package' },
    { title: 'runtime/debug: SetCrashOutput', url: 'https://pkg.go.dev/runtime/debug#SetCrashOutput', kind: 'package' },
  ],
  thinking: {
    model:
      'A debugger freezes time so you can walk around the program\'s state. Use it live when you can reproduce the bug and pausing is acceptable; use a core dump when the moment has passed or production cannot stop. Either way the question is "what state is this, and how did we get here?", answered by the stack, the locals and the goroutines.',
    questions: [
      'Can I reproduce this locally, or can I only examine it after the fact?',
      'Is the binary optimized, so some locals will be missing or misleading?',
      'Will a crash on this host leave a core dump (`GOTRACEBACK`, `ulimit -c`, the core pattern)?',
      'Which goroutine matters, and what are the others doing?',
      'If we recover from panics, do we record the stack before carrying on?',
    ],
    approach: [
      'Reproduce under `dlv test` or `dlv debug`, built with `-gcflags=all="-N -l"`.',
      'Break near the symptom, then walk up the stack to find where the bad value came from.',
      'List goroutines and inspect the ones that are blocked or holding the contested resource.',
      'For production crashes, enable `GOTRACEBACK=crash` and core dumps ahead of time, and `debug.SetCrashOutput` to keep the trace.',
      'Open the core with `dlv core` next to the exact binary that crashed.',
    ],
    rulesOfThumb: [
      'Read "optimized away" as missing information, never as a value.',
      'Keep the exact binary of every release; a core is useless without it.',
      'Attaching to a live production process pauses it; take it out of rotation first.',
    ],
    misconceptions: [
      {
        myth: 'A panic leaves a core dump to inspect.',
        reality: 'A plain panic prints a trace and exits with status 2. You need `GOTRACEBACK=crash`, and an OS configured to keep cores, to get one.',
      },
      {
        myth: 'gdb is just as good for Go.',
        reality: 'gdb copes poorly with goroutines, interfaces and the Go scheduler; Delve understands Go\'s runtime and types.',
      },
    ],
    models: ['run-it-in-your-head', 'predict-then-check'],
  },
}
