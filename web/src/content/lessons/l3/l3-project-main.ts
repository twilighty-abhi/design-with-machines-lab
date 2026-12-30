import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l3a.ts'

const traceCode = `package main

import (
	"errors"
	"fmt"
	"io"
	"os"
)

func main() {
	if err := run([]string{"gopher"}, os.Stdout); err != nil {
		fmt.Fprintln(os.Stderr, "error:", err)
		os.Exit(1)
	}
}

func run(args []string, out io.Writer) error {
	if len(args) != 1 {
		return errors.New("usage: greet NAME")
	}
	_, err := fmt.Fprintln(out, greeting(args[0]))
	return err
}

func greeting(name string) string {
	return "hello, " + name
}`

export const lesson: Lesson = {
  id: 'l3-project-main',
  moduleId: 'l3-m01-project-structure',
  title: 'Keeping main small',
  minutes: 10,
  glossary: ['package-main', 'dependency-injection', 'io-writer', 'context'],
  objectives: [
    'Write a main that only wires the process environment into a run function',
    'Pass arguments, output streams and configuration into run as parameters',
    'Turn an error from run into a message on stderr and a non-zero exit status',
    'Explain why os.Exit and log.Fatal skip deferred calls',
    'Test a command-line program by calling run directly',
  ],
  skills: ['fundamentals', 'testing'],
  intro: md(
    "`func main()` takes no parameters and returns nothing. A program gets its inputs from globals (`os.Args`, `os.Stdin`, `os.Getenv`) and reports failure with `os.Exit`. When the whole program lives inside `main`, the only way to test it is to build the binary and run it as a subprocess.",
    "The common fix is a **thin main**: `main` gathers what it needs from the process, calls `run(...) error` with those values, and turns a returned error into a message and an exit status. Everything interesting lives in `run` and the functions it calls. A test can call `run` with any arguments and a `bytes.Buffer` for output, and check the result in microseconds.",
    "This pattern is not a language rule. It is a widely used convention, popularised among others by Mat Ryer's [How I write HTTP services in Go after 13 years](https://grafana.com/blog/2024/02/09/how-i-write-http-services-in-go-after-13-years/), where `main` only calls `run(ctx, os.Args, os.Getenv, os.Stdin, os.Stdout, os.Stderr)`.",
  ),
  analogy: md(
    "`main` is the plug on an appliance's power cord. It adapts the wall socket (the operating system's arguments, environment and file descriptors) to the device. The device itself (`run`) has a normal input jack, so on the test bench you can feed it a lab power supply (a slice of strings and a buffer) without wiring it into the house.",
  ),
  visual: {
    spec: {
      kind: 'exec',
      props: {
        title: 'main → run → greeting',
        code: traceCode,
        steps: [
          { line: 11, note: "`main` gathers inputs and calls `run`. In a real program this would be `os.Args[1:]`; here it is fixed so the trace is deterministic.", frames: [{ func: 'main', vars: [] }] },
          { line: 18, note: "`run` receives everything as parameters. `out` is an `io.Writer` holding `os.Stdout`; a test would pass a `*bytes.Buffer`.", frames: [{ func: 'main', vars: [] }, { func: 'run', vars: [{ name: 'args', type: '[]string', value: '[gopher]', changed: true }, { name: 'out', type: 'io.Writer', value: '*os.File (stdout)', changed: true }] }] },
          { line: 21, note: "One argument, so validation passes. `run` calls the pure helper `greeting`.", frames: [{ func: 'main', vars: [] }, { func: 'run', vars: [{ name: 'args', type: '[]string', value: '[gopher]' }, { name: 'out', type: 'io.Writer', value: '*os.File (stdout)' }] }, { func: 'greeting', vars: [{ name: 'name', type: 'string', value: '"gopher"', changed: true }] }] },
          { line: 26, note: "`greeting` has no I/O at all: the easiest kind of function to test.", frames: [{ func: 'main', vars: [] }, { func: 'run', vars: [{ name: 'args', type: '[]string', value: '[gopher]' }, { name: 'out', type: 'io.Writer', value: '*os.File (stdout)' }] }, { func: 'greeting', vars: [{ name: 'name', type: 'string', value: '"gopher"' }] }] },
          { line: 21, note: "Back in `run`, `fmt.Fprintln` writes to `out`, whatever it is. The write error is kept, not dropped.", frames: [{ func: 'main', vars: [] }, { func: 'run', vars: [{ name: 'args', type: '[]string', value: '[gopher]' }, { name: 'out', type: 'io.Writer', value: '*os.File (stdout)' }, { name: 'err', type: 'error', value: '<nil>', changed: true }] }], output: 'hello, gopher\n' },
          { line: 22, note: "`run` returns `nil`: success.", frames: [{ func: 'main', vars: [] }, { func: 'run', vars: [{ name: 'args', type: '[]string', value: '[gopher]' }, { name: 'out', type: 'io.Writer', value: '*os.File (stdout)' }, { name: 'err', type: 'error', value: '<nil>' }] }], output: 'hello, gopher\n' },
          { line: 11, note: "`err` is nil, so `main` skips the error branch and returns. Returning from `main` exits with status 0. With an error it would print to stderr and call `os.Exit(1)`, the only place the program exits.", frames: [{ func: 'main', vars: [{ name: 'err', type: 'error', value: '<nil>', changed: true }] }], output: 'hello, gopher\n' },
        ],
      },
    },
    caption: md(
      "Step through a successful run. Notice which function touches which global: only `main` mentions `os.Stdout` and `os.Exit`. `run` sees an `io.Writer` and a slice, and `greeting` sees a string.",
    ),
  },
  internals: md(
    "### Spec guarantees",
    "- Program execution starts by initializing package `main` (and its imports), then calling `main.main`, which takes no arguments and returns no value. When `main` returns, the program exits; it does not wait for other goroutines.\n- Deferred functions run when the surrounding function returns or panics.",
    "### Library behavior",
    "- `os.Exit(code)` terminates the process **immediately**. Deferred functions are not run ([pkg.go.dev/os#Exit](https://pkg.go.dev/os#Exit)). By convention 0 means success and non-zero means failure.\n- `log.Fatal` and `log.Fatalf` print, then call `os.Exit(1)`, so they skip defers too.\n- Returning normally from `main` exits with status 0. An unrecovered panic exits with status 2 and a stack trace.\n- The `flag` package's top-level functions (`flag.Bool`, `flag.Parse`) use the global `flag.CommandLine` set, which reads `os.Args` and exits the process on a parse error. A `flag.NewFlagSet(name, flag.ContinueOnError)` is a local value that returns errors instead, so it belongs in `run`.",
    "Together these explain the shape of a thin main: put `os.Exit` in exactly one place, after `run` has returned and all of its defers (closing files, flushing buffers) have already run.",
  ),
  deepDive: md(
    "### A fuller signature",
    "For a server you typically pass more of the environment into `run`, plus a context that is cancelled on Ctrl-C:",
    fence(`func main() {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt)
	defer stop()
	if err := run(ctx, os.Args[1:], os.Getenv, os.Stdin, os.Stdout, os.Stderr); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}

func run(ctx context.Context, args []string, getenv func(string) string,
	stdin io.Reader, stdout, stderr io.Writer) error {
	// parse flags with a FlagSet, read config via getenv, build dependencies,
	// start the server, and return when ctx is done.
}`),
    "Passing `os.Getenv` as a `func(string) string` lets a test supply a map-backed fake instead of mutating real environment variables. Note that here `os.Exit(1)` would skip the deferred `stop()`, which is harmless because the process is ending anyway; what matters is that `run`'s own defers already ran.",
    "### Where dependencies get built",
    "`run` (or a function it calls) is also where you construct the program's object graph: open the database, create the logger, build the HTTP handler from those. Keeping construction in one place and passing dependencies explicitly avoids package-level globals and `init` functions doing hidden work.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"errors"
	"flag"
	"fmt"
	"io"
	"os"
	"strings"
)

func main() {
	if err := run(os.Args[1:], os.Stdout); err != nil {
		fmt.Fprintln(os.Stderr, "greet:", err)
		os.Exit(1)
	}
}

// run is the whole program. Its inputs are parameters, so a test
// can call it with any arguments and capture what it writes.
func run(args []string, stdout io.Writer) error {
	fs := flag.NewFlagSet("greet", flag.ContinueOnError)
	shout := fs.Bool("shout", false, "print the greeting in upper case")
	if err := fs.Parse(args); err != nil {
		return err
	}
	if fs.NArg() > 1 {
		return errors.New("at most one name")
	}
	name := "world"
	if fs.NArg() == 1 {
		name = fs.Arg(0)
	}
	msg := greeting(name)
	if *shout {
		msg = strings.ToUpper(msg)
	}
	_, err := fmt.Fprintln(stdout, msg)
	return err
}

func greeting(name string) string {
	return "hello, " + name
}`,
    expectedOutput: `hello, world`,
  },
  walkthrough: [
    { lines: [12, 17], text: "`main` is five lines: pass `os.Args[1:]` (the arguments after the program name) and `os.Stdout` to `run`, and on error print to stderr and exit with status 1. The playground passes no arguments, so `os.Args[1:]` is empty." },
    { lines: [21, 26], text: "A local `FlagSet` with `ContinueOnError` returns parse errors instead of calling `os.Exit(2)`, and it starts fresh on every call, so tests can call `run` many times without a `flag redefined` panic." },
    { lines: [27, 33], text: "Validation returns errors; it never prints and exits. With no positional argument the name defaults to `world`." },
    { lines: [34, 39], text: "The output goes to the `stdout` parameter. In a test that is a `*bytes.Buffer`; here it is the real standard output, so this run prints `hello, world`." },
    { lines: [42, 44], text: "Pure logic such as `greeting` is split out so it can be tested without any I/O." },
  ],
  mistakes: [
    {
      title: 'Exiting from deep inside the program',
      wrong: `func loadConfig(path string) Config {
	f, err := os.Open(path)
	if err != nil {
		log.Fatal(err) // exits right here
	}
	defer f.Close()
	// ...
}`,
      right: `func loadConfig(path string) (Config, error) {
	f, err := os.Open(path)
	if err != nil {
		return Config{}, fmt.Errorf("load config: %w", err)
	}
	defer f.Close()
	// ...
}`,
      explanation: "`log.Fatal` calls `os.Exit(1)`: no deferred calls run anywhere on the stack, so buffered output is lost and files are left open. It also makes `loadConfig` impossible to test for the failure case, since the test binary itself exits. Return the error and let `main` decide.",
    },
    {
      title: 'Using the global flag set inside run',
      wrong: `func run(args []string, out io.Writer) error {
	verbose := flag.Bool("v", false, "verbose")
	flag.Parse()
	// ...
}`,
      right: `func run(args []string, out io.Writer) error {
	fs := flag.NewFlagSet("app", flag.ContinueOnError)
	verbose := fs.Bool("v", false, "verbose")
	if err := fs.Parse(args); err != nil {
		return err
	}
	// ...
}`,
      explanation: "The top-level `flag` functions register on the global `flag.CommandLine` and parse `os.Args`, ignoring the `args` parameter. Calling `run` twice in a test panics with `flag redefined: v`, and a bad flag exits the whole test binary.",
    },
    {
      title: 'Expecting defers to run before os.Exit',
      wrong: `func main() {
	w := bufio.NewWriter(os.Stdout)
	defer w.Flush()
	fmt.Fprintln(w, "report")
	os.Exit(0)
}`,
      right: `func main() {
	if err := run(os.Stdout); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}

func run(out io.Writer) error {
	w := bufio.NewWriter(out)
	fmt.Fprintln(w, "report")
	return w.Flush()
}`,
      explanation: "`os.Exit` ends the process immediately, so the deferred `Flush` never runs and nothing is printed. When `run` returns first, its cleanup has already happened before `main` decides on the exit status.",
    },
  ],
  bestPractices: [
    "Keep `main` to a few lines: gather inputs from the process, call `run`, report the error, choose the exit status.",
    "Pass arguments, output writers and configuration into `run`; don't read `os.Args`, `os.Stdout` or `os.Getenv` deep inside the program.",
    "Call `os.Exit` (or `log.Fatal`) only in `main`; everywhere else, return errors.",
    "Parse flags with `flag.NewFlagSet(..., flag.ContinueOnError)` inside `run`.",
    "Write errors to stderr and data to stdout so the program composes in shell pipelines.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'What does this program print?',
      code: `package main

import (
	"fmt"
	"os"
)

func main() {
	defer fmt.Println("cleanup")
	fmt.Println("start")
	os.Exit(0)
}`,
      answer: `start`,
      explanation: "`os.Exit` terminates the process immediately without running deferred functions, even with status 0. `cleanup` is never printed.",
    },
    {
      kind: 'predict',
      prompt: 'A test-style harness calls `run` several times. What is printed?',
      code: `package main

import (
	"bytes"
	"errors"
	"fmt"
	"io"
	"strconv"
)

func run(args []string, out io.Writer) error {
	if len(args) == 0 {
		return errors.New("no numbers")
	}
	sum := 0
	for _, a := range args {
		n, err := strconv.Atoi(a)
		if err != nil {
			return fmt.Errorf("bad number %q", a)
		}
		sum += n
	}
	fmt.Fprintln(out, sum)
	return nil
}

func main() {
	for _, args := range [][]string{{"1", "2"}, {}, {"4", "x"}} {
		var buf bytes.Buffer
		err := run(args, &buf)
		fmt.Printf("%q %v\\n", buf.String(), err)
	}
}`,
      answer: `"3\\n" <nil>
"" no numbers
"" bad number "x"`,
      explanation: "Because `run` takes its arguments and writer as parameters, the harness can call it repeatedly and inspect both the output and the error. `%q` shows the newline `Fprintln` wrote as `\\n`.",
    },
    {
      kind: 'findbug',
      prompt: 'This `run` is hard to test: a test that passes invalid input kills the whole test binary. Click the line responsible.',
      code: `func run(args []string, out io.Writer) error {
	if len(args) != 1 {
		return errors.New("usage: count FILE")
	}
	n, err := countLines(args[0])
	if err != nil {
		log.Fatalf("count: %v", err)
	}
	fmt.Fprintln(out, n)
	return nil
}`,
      bugLines: [7],
      explanation: "`log.Fatalf` calls `os.Exit(1)`. Inside `run` it should be `return fmt.Errorf(\"count: %w\", err)`, leaving the exit decision to `main`.",
    },
    {
      kind: 'mcq',
      prompt: 'Why does a thin `main` call `os.Exit(1)` only *after* `run` returns?',
      options: [
        'Because `os.Exit` is not allowed inside functions other than main',
        'So that all of run\'s deferred cleanup (closing files, flushing buffers) has already executed',
        'Because `os.Exit` inside `run` would return 0 instead of 1',
        'Because returning an error from main sets the exit status automatically',
      ],
      answer: 1,
      explanation: "`os.Exit` skips deferred calls on every frame. Exiting only after `run` has returned guarantees its defers ran. (`main` can't return an error at all; its signature is fixed.)",
    },
  ],
  exercises: [
    {
      id: 'l3-project-main-ex1',
      title: 'Refactor a word counter into run',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "The starter does everything inside `main`: it reads `os.Args`, prints to `os.Stdout`, and calls `os.Exit`. Move the logic into `run(args []string, stdout io.Writer) error` so it can be tested, and make `main` a thin wrapper.",
        "Behaviour of `run`:",
        "- With no arguments, return an error whose message is exactly `usage: wc WORD...`.\n- Otherwise write one line `N words, M letters` to `stdout`, where N is the number of arguments and M is the total number of bytes in them (all inputs are ASCII). For example `run([]string{\"go\", \"gopher\"}, w)` writes `2 words, 8 letters\\n`.",
      ),
      starter: `package main

import (
	"fmt"
	"io"
	"os"
)

func main() {
	args := os.Args[1:]
	if len(args) == 0 {
		fmt.Println("usage: wc WORD...")
		os.Exit(1)
	}
	letters := 0
	for _, a := range args {
		letters += len(a)
	}
	fmt.Printf("%d words, %d letters\\n", len(args), letters)
}

// run should hold the program logic above.
func run(args []string, stdout io.Writer) error {
	// TODO: move the logic here, return errors instead of exiting,
	// and write to stdout instead of os.Stdout.
	return nil
}`,
      solution: `package main

import (
	"errors"
	"fmt"
	"io"
	"os"
)

func main() {
	if err := run(os.Args[1:], os.Stdout); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}

func run(args []string, stdout io.Writer) error {
	if len(args) == 0 {
		return errors.New("usage: wc WORD...")
	}
	letters := 0
	for _, a := range args {
		letters += len(a)
	}
	_, err := fmt.Fprintf(stdout, "%d words, %d letters\\n", len(args), letters)
	return err
}`,
      hints: [
        "Replace `fmt.Println`/`fmt.Printf` with `fmt.Fprintf(stdout, ...)` so output goes to the parameter.",
        "Replace the print-and-exit branch with `return errors.New(\"usage: wc WORD...\")`.",
        "Then `main` becomes: call `run(os.Args[1:], os.Stdout)`, and if it returns an error, print it to `os.Stderr` and `os.Exit(1)`.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"bytes"
	"testing"
)

func TestRun(t *testing.T) {
	var buf bytes.Buffer
	if err := run([]string{"go", "gopher"}, &buf); err != nil {
		t.Fatalf("run returned error %v", err)
	}
	if got, want := buf.String(), "2 words, 8 letters\\n"; got != want {
		t.Fatalf("output = %q, want %q", got, want)
	}

	buf.Reset()
	if err := run([]string{"a"}, &buf); err != nil || buf.String() != "1 words, 1 letters\\n" {
		t.Fatalf("run([a]) = %q, %v", buf.String(), err)
	}
}

func TestRunNoArgs(t *testing.T) {
	var buf bytes.Buffer
	err := run(nil, &buf)
	if err == nil {
		t.Fatal("run(nil) returned nil error, want usage error")
	}
	if err.Error() != "usage: wc WORD..." {
		t.Fatalf("error = %q, want %q", err, "usage: wc WORD...")
	}
	if buf.Len() != 0 {
		t.Fatalf("run(nil) wrote %q, want nothing", buf.String())
	}
}`,
      },
      expectedOutputDescription: '`TestRun` and `TestRunNoArgs` pass.',
    },
  ],
  summary: [
    'main has a fixed signature and reads the process through globals, which makes it hard to test.',
    'A thin main passes os.Args, os.Stdout and friends into run(...) error and handles the result.',
    'os.Exit and log.Fatal skip deferred calls, so exit only in main, after run has returned.',
    'Use a local flag.FlagSet with ContinueOnError inside run.',
    'Tests call run directly with a slice of arguments and a bytes.Buffer.',
  ],
  furtherReading: [
    { title: 'Package os: Exit', url: 'https://pkg.go.dev/os#Exit', kind: 'package' },
    { title: 'Package flag: FlagSet', url: 'https://pkg.go.dev/flag#FlagSet', kind: 'package' },
    { title: 'Mat Ryer: How I write HTTP services in Go after 13 years', url: 'https://grafana.com/blog/2024/02/09/how-i-write-http-services-in-go-after-13-years/', kind: 'blog', note: 'The func main() only calls run() section.' },
    { title: 'Language spec: Program execution', url: 'https://go.dev/ref/spec#Program_execution', kind: 'spec' },
  ],
  thinking: {
    model: '`main` is an adapter between the operating system and your program: it collects the globals (arguments, environment, standard streams), calls `run`, and turns a returned error into an exit status. Everything below that line is ordinary Go that receives its world as parameters, so a test can hand it a fake one.',
    questions: [
      'Which globals does this code reach for: os.Args, os.Stdout, os.Getenv, the global flag set?',
      'Can a test call it with made-up arguments and a buffer for output?',
      'Where is the single place that decides the exit status?',
      'Will any deferred cleanup be skipped by an exit?',
    ],
    approach: [
      'List every process-level input and output the program touches.',
      'Turn each into a parameter of run: args, an io.Writer, a getenv function, a context.',
      'Return errors up to run; main prints them to stderr and calls os.Exit(1) exactly once.',
      'Build a local flag.FlagSet inside run instead of using the global flag set.',
      'Test run directly with table cases and a bytes.Buffer.',
    ],
    rulesOfThumb: [
      'Only main may call os.Exit or log.Fatal.',
      'A function that reads a global cannot be tested in parallel safely; pass the value in instead.',
      'Exit statuses are part of a CLI\'s contract: 0 for success, non-zero for failure, documented if there is more than one.',
    ],
    misconceptions: [
      {
        myth: 'Deferred calls run when the program exits.',
        reality: 'os.Exit ends the process immediately without running defers, and log.Fatal calls os.Exit, so it skips them too.',
      },
      {
        myth: 'Testing a command-line program means building and running the binary.',
        reality: 'With a thin main, run is an ordinary function a unit test calls in microseconds; only main itself needs a subprocess test, if any.',
      },
    ],
    models: ['boundaries-and-contracts', 'errors-are-values', 'short-feedback-loops'],
  },
}
