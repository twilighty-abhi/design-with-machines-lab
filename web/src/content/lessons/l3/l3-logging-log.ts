import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l3d.ts'

export const lesson: Lesson = {
  id: 'l3-logging-log',
  moduleId: 'l3-m28-logging',
  title: 'The log package',
  minutes: 10,
  objectives: [
    'Use the default logger (log.Print, Printf, Println) and know where it writes by default',
    'Create dedicated loggers with log.New, a prefix, flags and any io.Writer',
    'Choose flags such as Lshortfile, Lmsgprefix and LUTC, and remove timestamps for stable output',
    'Explain why log.Fatal skips deferred calls and keep it out of library code',
  ],
  skills: ['production'],
  intro: md(
    "The standard library's `log` package is the simplest way to emit diagnostic lines. `log.Println(\"starting\")` writes a line to **standard error**, prefixed with the local date and time, through a package-level *default logger*. No setup, no configuration file and no dependency.",
    "For more control you create a `*log.Logger` with `log.New(out, prefix, flags)`. The writer can be anything that implements `io.Writer`: a file, a `bytes.Buffer` in a test, or a network connection. The prefix tags every line, and the flags choose which header fields (date, time, file:line) appear.",
    "`log` produces unstructured text, so it's fine for small tools and scripts. Services that ship logs to an aggregator usually want key-value records and levels; that's `log/slog` (Go 1.21), covered in the next module. Both exist side by side, and `slog` can take over the default `log` logger.",
  ),
  analogy: md(
    "A `log.Logger` is a rubber stamp attached to a pen. The stamp (prefix and flags) prints the same header on every line: a department name, the date, the line of the form you're on. The pen writes wherever you point it: the official ledger (stderr), a scratch pad (a buffer in a test) or a file. `log.Fatal` is the stamp that says \"office closed\": after it's printed, everyone leaves immediately, even if they were in the middle of tidying up.",
  ),
  internals: md(
    "### Documented behavior (package API)",
    "- The default logger writes to `os.Stderr` with flags `LstdFlags` (`Ldate | Ltime`) and no prefix. `log.Default()` (Go 1.16) returns it; `log.SetOutput`, `log.SetFlags` and `log.SetPrefix` change it.\n- **Each logging call makes a single `Write` call** on the writer, and a `Logger` serializes access to its writer, so it's safe to use from many goroutines; lines from concurrent goroutines don't interleave mid-line.\n- A newline is appended if the message doesn't already end in one. `Printf(\"x\\n\")` therefore prints one line, not two.\n- `Fatal`, `Fatalf` and `Fatalln` are a `Print` followed by `os.Exit(1)`. `Panic`, `Panicf` and `Panicln` are a `Print` followed by `panic(msg)`, which does run deferred calls and can be recovered.\n- With the exception of `Lmsgprefix`, you can't reorder the header fields; they always appear as prefix, date, time, file:line, message. A colon follows the prefix only when a file flag is set.",
    "### Implementation detail",
    "The logger formats the header and message into a reusable byte buffer and then performs one `Write`. When `Lshortfile` or `Llongfile` is set it calls `runtime.Caller` to find the caller, which costs noticeably more per line than formatting alone. `Lshortfile` overrides `Llongfile`.",
    "### Integration with slog",
    "Calling `slog.SetDefault(l)` (Go 1.21) redirects the `log` package's default logger through `l`'s handler, so old `log.Printf` calls in your dependencies show up as structured records. `slog.NewLogLogger(handler, level)` goes the other way and builds a `*log.Logger` for APIs that still require one, such as `http.Server.ErrorLog`.",
  ),
  deepDive: md(
    "### Why `log.Fatal` is dangerous",
    "`os.Exit` terminates the process **immediately**: deferred functions in every goroutine are skipped, buffered writers are not flushed, temporary files are not removed and open transactions are not rolled back. Running this program prints only the log line and exits with status 1; the deferred `cleanup` message never appears:",
    fence(`func main() {
	defer fmt.Println("cleanup: flushing buffers")
	log.SetFlags(0)
	log.Fatal("config missing")
}`),
    fence(`config missing
exit status 1`, 'text'),
    "In a test, a `log.Fatal` reached from the code under test kills the whole test binary: `go test` reports the package as failed with `exit status 1`, and the remaining tests never run. Library code should return an error and let `main` decide whether to exit.",
    "### A common main pattern",
    fence(`func main() {
	if err := run(os.Args[1:]); err != nil {
		log.Fatal(err) // the only Fatal in the program; nothing left to defer
	}
}`),
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"bytes"
	"fmt"
	"log"
	"os"
)

func main() {
	// The default logger writes to stderr with the date and time.
	// Point it at stdout and drop the timestamp so the output is stable.
	log.SetOutput(os.Stdout)
	log.SetFlags(0)
	log.Println("server starting")
	log.Printf("listening on port %d", 8080)

	// A dedicated logger with a prefix and the caller's file:line.
	db := log.New(os.Stdout, "db: ", log.Lshortfile)
	db.Println("connected")

	// Lmsgprefix moves the prefix from the start of the line to just before the message.
	api := log.New(os.Stdout, "[api] ", log.Lshortfile|log.Lmsgprefix)
	api.Printf("GET /items took %dms", 12)

	// Any io.Writer works, which makes log output easy to capture in tests.
	var buf bytes.Buffer
	audit := log.New(&buf, "audit ", 0)
	audit.Print("user=42 action=delete")
	audit.Print("no newline needed")
	fmt.Printf("%q\\n", buf.String())
}`,
    expectedOutput: `server starting
listening on port 8080
db: main.go:20: connected
main.go:24: [api] GET /items took 12ms
"audit user=42 action=delete\\naudit no newline needed\\n"`,
  },
  walkthrough: [
    { lines: [11, 16], text: "The default logger normally writes `2026/12/23 13:00:00 server starting` to stderr. Redirecting it to stdout and clearing the flags gives plain, repeatable lines. `Printf` adds the trailing newline for you." },
    { lines: [18, 20], text: "`log.New` builds an independent logger. With `Lshortfile` the header becomes `prefix file:line: `, where the line is that of the **call** to `Println` (line 20), found with `runtime.Caller`." },
    { lines: [22, 24], text: "`Lmsgprefix` puts the prefix right before the message, after the file:line. This keeps headers aligned when several components share one output." },
    { lines: [26, 31], text: "Writing to a `bytes.Buffer` shows what the logger actually emits: each call is one write ending in exactly one newline. This is how you capture and assert on log output in tests." },
  ],
  mistakes: [
    {
      title: 'Calling log.Fatal from library code',
      wrong: `func LoadConfig(path string) Config {
	data, err := os.ReadFile(path)
	if err != nil {
		log.Fatalf("read config: %v", err)
	}
	return parse(data)
}`,
      right: `func LoadConfig(path string) (Config, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		return Config{}, fmt.Errorf("read config: %w", err)
	}
	return parse(data), nil
}`,
      explanation: "`log.Fatalf` calls `os.Exit(1)`: the caller can't recover, retry or fall back to defaults, deferred cleanups are skipped, and in a test the whole test binary dies with `exit status 1`. Return the error; only `main` (or `run`'s caller) should decide to exit.",
    },
    {
      title: 'Expecting deferred calls to run after log.Fatal',
      wrong: `f, _ := os.Create("out.txt")
w := bufio.NewWriter(f)
defer w.Flush()
// ...
log.Fatal("bad input") // buffered data is lost`,
      right: `if err := run(); err != nil {
	log.Fatal(err) // run's defers already ran when it returned
}`,
      explanation: "`os.Exit` doesn't unwind the stack, so `defer w.Flush()` never runs and buffered output is lost. Do the work in a function that returns an error, and call `log.Fatal` only after it has returned and its defers have run.",
    },
    {
      title: 'Adding a newline yourself and getting blank lines',
      wrong: `log.Println("done\\n")`,
      right: `log.Println("done")`,
      explanation: "The logger only appends a newline when the message doesn't end with one. `Println` already adds one, so `\"done\\n\"` with `Println` produces `done` followed by an empty line. `Printf(\"done\\n\")` is fine: the message already ends in a newline, so nothing is added.",
    },
  ],
  bestPractices: [
    "Give each component its own `*log.Logger` (or pass one in) instead of reconfiguring the global default from library code.",
    "Use `log.Fatal` only in `main`, after all work that needs cleanup has returned; everywhere else return errors.",
    "Accept an `io.Writer` (or a `*log.Logger`) as a dependency so tests can capture output in a `bytes.Buffer`.",
    "Drop timestamps (`SetFlags(0)`) when another system (systemd, Docker, a log collector) already timestamps each line.",
    "Reach for `log/slog` when logs are read by machines: levels and key-value attributes beat parsing free text.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'Two loggers with the same prefix, one with `Lmsgprefix`. What does this print? (Trailing spaces are ignored.)',
      code: `package main

import (
	"log"
	"os"
)

func main() {
	a := log.New(os.Stdout, "app: ", 0)
	b := log.New(os.Stdout, "app: ", log.Lmsgprefix)
	a.Print("one")
	b.Print("two")
	a.SetPrefix("")
	a.Printf("%d items\\n", 3)
	b.Println()
}`,
      answer: `app: one
app: two
3 items
app:`,
      explanation: "With no file or time flags, `Lmsgprefix` makes no visible difference: the prefix still comes first. `Printf` with a trailing `\\n` doesn't get a second newline. `b.Println()` logs an empty message, so the line is just the prefix.",
    },
    {
      kind: 'mcq',
      prompt: '`main` has `defer db.Close()` and later calls `log.Fatal(err)`. What happens?',
      options: [
        'The error is printed, db.Close runs, and the program exits with status 1',
        'The error is printed and the program exits with status 1; db.Close does not run',
        'The program panics and db.Close runs during unwinding',
        'Nothing is printed because Fatal skips the writer',
      ],
      answer: 1,
      explanation: "`log.Fatal` is `Print` followed by `os.Exit(1)`. `os.Exit` ends the process immediately without running deferred functions. (`log.Panic` would run defers, because it panics.)",
    },
    {
      kind: 'findbug',
      prompt: 'This package is imported by a long-running server. Click the line that makes it a bad library citizen.',
      code: `package rates

func Parse(s string) (float64, error) {
	v, err := strconv.ParseFloat(s, 64)
	if err != nil {
		log.Fatalf("bad rate %q: %v", s, err)
	}
	return v, nil
}`,
      bugLines: [6],
      explanation: "One malformed input would terminate the whole server. The function already returns an `error`: use `return 0, fmt.Errorf(\"bad rate %q: %w\", s, err)` and let the caller decide.",
    },
    {
      kind: 'mcq',
      prompt: 'Where does `log.Println("hi")` write if the program never configures the log package?',
      options: ['Standard output, with no header', 'Standard error, prefixed with the date and time', 'A file named after the program', 'Nowhere until SetOutput is called'],
      answer: 1,
      explanation: "The default logger writes to `os.Stderr` with `LstdFlags`, which is `Ldate | Ltime`.",
    },
  ],
  exercises: [
    {
      id: 'l3-logging-log-ex1',
      title: 'A component logger',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Write `newLogger(w io.Writer, component string) *log.Logger` that returns a logger writing to `w` whose lines look like this (no date or time):",
        fence(`main_test.go:15: orders: placed id=7`, 'text'),
        "That is: the caller's short file name and line, then the component name followed by `: `, then the message. The test captures output in a `bytes.Buffer` and checks the shape with a regular expression.",
      ),
      starter: `package main

import (
	"io"
	"log"
	"os"
)

// newLogger returns a logger for one component of the program.
func newLogger(w io.Writer, component string) *log.Logger {
	// TODO: choose the prefix and flags
	return log.New(w, "", log.LstdFlags)
}

func main() {
	l := newLogger(os.Stdout, "orders")
	l.Println("placed id=7")
}`,
      solution: `package main

import (
	"io"
	"log"
	"os"
)

// newLogger returns a logger for one component of the program.
func newLogger(w io.Writer, component string) *log.Logger {
	return log.New(w, component+": ", log.Lshortfile|log.Lmsgprefix)
}

func main() {
	l := newLogger(os.Stdout, "orders")
	l.Println("placed id=7")
}`,
      hints: [
        "The prefix is `component + \": \"`.",
        "`log.Lshortfile` adds `file.go:line: `; no `Ldate` or `Ltime` means no timestamp.",
        "By default the prefix goes first. `log.Lmsgprefix` moves it to just before the message.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"bytes"
	"regexp"
	"testing"
)

func TestNewLogger(t *testing.T) {
	var buf bytes.Buffer
	l := newLogger(&buf, "orders")
	l.Println("placed id=7")
	l.Printf("cancelled id=%d", 8)
	want := regexp.MustCompile(\`^main_test\\.go:\\d+: orders: placed id=7\\nmain_test\\.go:\\d+: orders: cancelled id=8\\n$\`)
	if !want.MatchString(buf.String()) {
		t.Fatalf("output:\\n%s\\nwant lines like %q", buf.String(), "main_test.go:12: orders: placed id=7")
	}
}`,
      },
      expectedOutputDescription: '`TestNewLogger` passes.',
    },
    {
      id: 'l3-logging-log-ex2',
      title: 'Stop exiting from a library function',
      kind: 'debug',
      difficulty: 'medium',
      prompt: md(
        "`parsePorts` converts strings like `\"8080\"` to ints. On bad input it calls `logger.Fatalf`, which exits the process: in the test below that kills the test binary, so `go test` fails with `exit status 1` before any assertion can run.",
        "Fix it without changing the signature: on the first invalid item, return `nil` and an error that mentions the bad item, and don't log anything (the caller decides whether to log). Valid input must still work.",
      ),
      starter: `package main

import (
	"fmt"
	"log"
	"os"
	"strconv"
)

func parsePorts(items []string, logger *log.Logger) ([]int, error) {
	var ports []int
	for _, s := range items {
		p, err := strconv.Atoi(s)
		if err != nil {
			logger.Fatalf("bad port %q: %v", s, err)
		}
		ports = append(ports, p)
	}
	return ports, nil
}

func main() {
	logger := log.New(os.Stderr, "", 0)
	ports, err := parsePorts([]string{"80", "443"}, logger)
	fmt.Println(ports, err)
}`,
      solution: `package main

import (
	"fmt"
	"log"
	"os"
	"strconv"
)

func parsePorts(items []string, logger *log.Logger) ([]int, error) {
	var ports []int
	for _, s := range items {
		p, err := strconv.Atoi(s)
		if err != nil {
			return nil, fmt.Errorf("bad port %q: %w", s, err)
		}
		ports = append(ports, p)
	}
	return ports, nil
}

func main() {
	logger := log.New(os.Stderr, "", 0)
	ports, err := parsePorts([]string{"80", "443"}, logger)
	fmt.Println(ports, err)
}`,
      hints: [
        "`Fatalf` never returns: it calls `os.Exit(1)`.",
        "Replace the `Fatalf` call with a `return` of an error built with `fmt.Errorf`.",
        "Wrap with `%w` so callers can still inspect the `*strconv.NumError` with `errors.As`.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"bytes"
	"log"
	"slices"
	"strings"
	"testing"
)

func TestParsePorts(t *testing.T) {
	var buf bytes.Buffer
	logger := log.New(&buf, "", 0)

	got, err := parsePorts([]string{"80", "443"}, logger)
	if err != nil || !slices.Equal(got, []int{80, 443}) {
		t.Fatalf("parsePorts(80, 443) = %v, %v; want [80 443], nil", got, err)
	}

	got, err = parsePorts([]string{"80", "http", "443"}, logger)
	if err == nil {
		t.Fatalf("parsePorts with a bad item returned %v, nil; want an error", got)
	}
	if got != nil {
		t.Errorf("got ports %v with an error; want nil", got)
	}
	if !strings.Contains(err.Error(), "http") {
		t.Errorf("error %q should mention the bad item", err)
	}
	if buf.Len() != 0 {
		t.Errorf("parsePorts logged %q; a library function should return the error instead", buf.String())
	}
}`,
      },
      expectedOutputDescription: '`TestParsePorts` passes instead of the test binary exiting.',
    },
  ],
  summary: [
    'The default logger writes to stderr with date and time; log.SetOutput, SetFlags and SetPrefix change it.',
    'log.New(w, prefix, flags) creates an independent logger over any io.Writer; one Write per call, safe for concurrent use.',
    'Flags pick the header fields; Lshortfile adds file:line, Lmsgprefix moves the prefix before the message.',
    'log.Fatal is Print plus os.Exit(1): deferred calls do not run. Keep it in main; libraries return errors.',
    'For machine-readable logs with levels and attributes, use log/slog.',
  ],
  furtherReading: [
    { title: 'Package log', url: 'https://pkg.go.dev/log', kind: 'package' },
    { title: 'Package os: Exit', url: 'https://pkg.go.dev/os#Exit', kind: 'package', note: 'Deferred functions are not run.' },
    { title: 'Go by Example: Logging', url: 'https://gobyexample.com/logging', kind: 'tutorial' },
  ],
  glossary: ['slog', 'io-writer'],
  thinking: {
    model:
      'The `log` package is a thin pipe: format a line, add a header (time, file, prefix), and write it in one `Write` call to an `io.Writer`. It has no levels and no structure. Its one sharp edge is that `Fatal` and `Panic` change control flow, not just output.',
    questions: [
      'Where does this output go (stderr by default), and who reads it: a person or a machine?',
      'Which header fields help the reader: time, UTC, file and line, a component prefix?',
      'Does any call here exit the program, and would deferred cleanup be skipped?',
      'Is this library code that should return an error instead of logging or exiting?',
      'Would structured, levelled logs (`log/slog`) serve the reader better?',
    ],
    approach: [
      'For a small tool, configure the default logger once in `main` with `SetFlags` and `SetPrefix`.',
      'For a component, create its own logger with `log.New(w, prefix, flags)` and inject it.',
      'Keep `log.Fatal` in `main` only; everywhere else, return errors upward.',
      'In tests, point the logger at a `bytes.Buffer` with flags `0` for stable output.',
    ],
    rulesOfThumb: [
      'Libraries never call `log.Fatal` or `os.Exit`; they return errors and let `main` decide.',
      'Use `LUTC` when logs from several machines are compared.',
      'Do not end messages with `\\n`; `log` adds one if missing.',
      'For services, start with `log/slog` instead.',
    ],
    misconceptions: [
      {
        myth: '`log.Fatal` runs deferred cleanup before exiting.',
        reality: 'It calls `os.Exit(1)`, which skips deferred functions: files may not be flushed and connections not closed.',
      },
    ],
    models: ['errors-are-values', 'one-owner-per-resource', 'boundaries-and-contracts'],
  },
}
