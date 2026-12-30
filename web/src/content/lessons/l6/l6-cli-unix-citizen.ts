import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l6d.ts'

export const lesson: Lesson = {
  id: 'l6-cli-unix-citizen',
  moduleId: 'l6-m29-cli-tools',
  title: 'Being a good Unix citizen',
  minutes: 14,
  glossary: ['io-reader', 'io-writer', 'bufio', 'context'],
  objectives: [
    'Keep data on stdout and diagnostics on stderr, and stream input instead of slurping it',
    'Use exit codes that scripts can rely on',
    'Handle Ctrl-C and SIGTERM with signal.NotifyContext and clean shutdown',
    'Layer configuration with a clear precedence: flags > environment > config file > defaults',
  ],
  skills: ['production'],
  intro: md(
    "A command-line tool is rarely used alone. It is piped into `grep`, run from shell scripts, cron jobs and CI, wrapped by other tools and killed by supervisors. A tool that works in those settings follows a small set of Unix conventions: **read stdin, write results to stdout, write everything else to stderr, exit with a meaningful status, stop promptly and cleanly when signaled**, and take configuration from the usual places in a predictable order.",
    "None of this needs a framework. It needs discipline about which stream gets which bytes, where `os.Exit` is called, and how `context` cancellation reaches the code doing the work.",
  ),
  analogy: md(
    "A good CLI tool is a well-behaved factory machine on an assembly line. Raw material comes in on one belt (stdin), finished parts leave on another (stdout), and warning lights (stderr) never drop onto the parts belt. When the line supervisor hits stop (SIGINT/SIGTERM), the machine finishes or sets aside the current part instead of jamming. Its status light (exit code) tells the next station whether to proceed.",
  ),
  internals: md(
    "### Streams",
    "`os.Stdin`, `os.Stdout` and `os.Stderr` are `*os.File`s for file descriptors 0, 1 and 2. They are **unbuffered** in Go: every `fmt.Println` to `os.Stdout` is a `write` system call. Tools that emit many lines should wrap stdout in a `bufio.Writer` and `Flush` it before exiting. `bufio.Scanner` reads input line by line; its default maximum token size is 64 KiB, so raise it with `sc.Buffer` if lines can be longer, and always check `sc.Err()` after the loop.",
    "### Exit codes",
    "0 means success. Beyond that, conventions vary by tool, so **document yours**. Common choices: 1 for failure, 2 for usage errors; `grep` uses 0 for \"found\", 1 for \"not found\" and 2 for errors, which lets scripts write `if grep -q …`. A process killed by a signal reports 128+N in the shell (130 for SIGINT).",
    "### Signals (os/signal contract)",
    "By default, SIGINT (Ctrl-C) and SIGTERM terminate a Go program immediately, without running deferred functions. `signal.NotifyContext(ctx, os.Interrupt, syscall.SIGTERM)` (Go 1.16) returns a context that is cancelled when one of those signals arrives, and stops the default behavior for them until you call `stop()`. Pass that context to the work so it can stop at a safe point:",
    fence(`func main() {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	os.Exit(run(ctx, os.Args[1:], os.Stdin, os.Stdout, os.Stderr))
}

func run(ctx context.Context, args []string, stdin io.Reader, stdout, stderr io.Writer) int {
	for job := range jobs(stdin) {
		if err := process(ctx, job); err != nil {
			if ctx.Err() != nil {
				fmt.Fprintln(stderr, "interrupted; partial results flushed")
				return 130
			}
			fmt.Fprintln(stderr, "error:", err)
			return 1
		}
	}
	return 0
}`),
    "Calling `stop()` restores default handling, so a **second** Ctrl-C kills a program that hangs during cleanup, which users expect. Since Go 1.26, `context.Cause(ctx)` on a NotifyContext context reports which signal arrived.",
    "This example isn't runnable in the course sandbox: it can't deliver signals to your program.",
    "### Broken pipes",
    "In `mytool | head -1`, `head` exits after one line and later writes to stdout fail with EPIPE. The `os/signal` docs specify that if the program isn't handling SIGPIPE, a write to a broken pipe on file descriptors 1 or 2 makes the program exit with SIGPIPE, silently, like C tools. That's usually what you want. Writes to other descriptors just return an error.",
  ),
  deepDive: md(
    "### Detecting a terminal",
    "Color, progress bars and interactive prompts are for humans. Check whether a stream is a terminal before using them:",
    fence(`fi, err := os.Stdout.Stat()
isTTY := err == nil && fi.Mode()&os.ModeCharDevice != 0`),
    "Also honor the `NO_COLOR` environment variable convention (no-color.org): if it is set and non-empty, don't emit ANSI colors.",
    "### Configuration precedence",
    "The widely followed order, from lowest to highest priority: **built-in defaults < system config file < user config file < environment variables < command-line flags**. The most specific, most temporary setting wins: a flag typed for this run beats an env var exported for the session, which beats a file edited last month. Two practical rules: let explicitly set flags win even when their value equals the default (the example does this by using the merged value as the flag's default), and say in `-h` output which env var maps to which flag.",
    "Find per-user config locations with `os.UserConfigDir()` (`$XDG_CONFIG_HOME` or `~/.config` on Linux, `~/Library/Application Support` on macOS, `%AppData%` on Windows) rather than hard-coding paths.",
    "### Distribution",
    "`go install example.com/tool@latest` builds and installs into `$GOBIN` (default `$GOPATH/bin`) for anyone with a Go toolchain. For everyone else, publish prebuilt binaries per OS and architecture (`GOOS=darwin GOARCH=arm64 go build`). Embed a version with `-ldflags \"-X main.version=v1.2.3\"`, or read the module version that `go install` records with `debug.ReadBuildInfo()`.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"bufio"
	"flag"
	"fmt"
	"io"
	"strconv"
	"strings"
)

type Config struct {
	Prefix string
	Upper  bool
}

// loadConfig applies sources from lowest to highest precedence:
// defaults < config file < environment < flags.
func loadConfig(args []string, getenv func(string) string, file string) (Config, error) {
	cfg := Config{Prefix: "> "}

	for line := range strings.Lines(file) {
		key, val, ok := strings.Cut(strings.TrimSuffix(line, "\\n"), "=")
		switch {
		case !ok:
			continue
		case key == "prefix":
			cfg.Prefix = val
		case key == "upper":
			cfg.Upper = val == "true"
		}
	}

	if v := getenv("QUOTE_PREFIX"); v != "" {
		cfg.Prefix = v
	}
	if v := getenv("QUOTE_UPPER"); v != "" {
		b, err := strconv.ParseBool(v)
		if err != nil {
			return cfg, fmt.Errorf("QUOTE_UPPER: %w", err)
		}
		cfg.Upper = b
	}

	// Flag defaults are the values so far, so only flags that are
	// actually given override them.
	fs := flag.NewFlagSet("quote", flag.ContinueOnError)
	fs.SetOutput(io.Discard)
	fs.StringVar(&cfg.Prefix, "prefix", cfg.Prefix, "line prefix")
	fs.BoolVar(&cfg.Upper, "upper", cfg.Upper, "upper-case lines")
	err := fs.Parse(args)
	return cfg, err
}

// run reads lines from stdin and writes them quoted to stdout.
// Diagnostics go to stderr; the return value is the exit code.
func run(args []string, stdin io.Reader, stdout, stderr io.Writer,
	getenv func(string) string, file string) int {
	cfg, err := loadConfig(args, getenv, file)
	if err != nil {
		fmt.Fprintln(stderr, "quote:", err)
		return 2
	}
	sc := bufio.NewScanner(stdin)
	w := bufio.NewWriter(stdout)
	defer w.Flush()
	for sc.Scan() {
		line := sc.Text()
		if cfg.Upper {
			line = strings.ToUpper(line)
		}
		fmt.Fprintln(w, cfg.Prefix+line)
	}
	if err := sc.Err(); err != nil {
		fmt.Fprintln(stderr, "quote: reading input:", err)
		return 1
	}
	return 0
}

func main() {
	file := "prefix=# \\nupper=false\\n"
	env := map[string]string{"QUOTE_UPPER": "true"}
	getenv := func(k string) string { return env[k] }
	input := "first line\\nsecond line\\n"

	for _, args := range [][]string{nil, {"-upper=false"}, {"-prefix", "| "}, {"-colour"}} {
		var out, errs strings.Builder
		code := run(args, strings.NewReader(input), &out, &errs, getenv, file)
		fmt.Printf("args=%q exit=%d\\n%s", args, code, out.String())
		if errs.Len() > 0 {
			fmt.Printf("stderr: %s", errs.String())
		}
	}
}`,
    expectedOutput: `args=[] exit=0
# FIRST LINE
# SECOND LINE
args=["-upper=false"] exit=0
# first line
# second line
args=["-prefix" "| "] exit=0
| FIRST LINE
| SECOND LINE
args=["-colour"] exit=2
stderr: quote: flag provided but not defined: -colour`,
  },
  walkthrough: [
    { lines: [17, 32], text: "Precedence is implemented as layers applied in order: defaults first, then each `key=value` line of the config file (`strings.Lines`, Go 1.24, iterates lines including their newline)." },
    { lines: [34, 43], text: "Environment variables override the file. A malformed value is an error that names the variable, rather than being silently ignored." },
    { lines: [45, 52], text: "Flags come last. Each flag's **default is the value merged so far**, so a flag only changes something when it's actually given, and an explicit `-upper=false` still beats `QUOTE_UPPER=true`." },
    { lines: [55, 79], text: "`run` takes stdin, stdout, stderr and `getenv` as parameters, so the program can be tested with strings and maps. Output goes through a `bufio.Writer` flushed by `defer`; input is streamed line by line, and `sc.Err()` is checked after the loop." },
    { lines: [81, 95], text: "Four runs with the same file (`prefix=# `, `upper=false`) and env (`QUOTE_UPPER=true`). No flags: the file's prefix and the env's upper-casing apply. `-upper=false` overrides the env. `-prefix` overrides the file. An unknown flag gives exit 2 and a message on stderr only." },
  ],
  mistakes: [
    {
      title: 'Reading all of stdin before producing output',
      wrong: `data, _ := io.ReadAll(os.Stdin)
for _, line := range strings.Split(string(data), "\\n") {
	process(line)
}`,
      right: `sc := bufio.NewScanner(os.Stdin)
for sc.Scan() {
	process(sc.Text())
}
if err := sc.Err(); err != nil {
	return fmt.Errorf("reading input: %w", err)
}`,
      explanation: "`ReadAll` holds the whole input in memory and produces nothing until input ends, so `tail -f log | mytool` never prints. Streaming keeps memory constant and output flowing. Don't forget `sc.Err()`: a line over 64 KiB stops the scan with `bufio.ErrTooLong`.",
    },
    {
      title: 'Unflushed buffered output at exit',
      wrong: `w := bufio.NewWriter(os.Stdout)
fmt.Fprintln(w, result)
os.Exit(0) // the buffer is never flushed: output lost`,
      right: `func run(...) int {
	w := bufio.NewWriter(stdout)
	defer w.Flush()
	fmt.Fprintln(w, result)
	return 0
}`,
      explanation: "`os.Exit` doesn't run deferred calls and doesn't flush buffers. Keep buffered writers inside `run`, flush them on every return path, and call `os.Exit` only in `main` after `run` returns.",
    },
    {
      title: 'Ignoring cancellation after catching the signal',
      wrong: `ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt)
defer stop()
for _, f := range files {
	upload(context.Background(), f) // ctx never reaches the work
}`,
      right: `for _, f := range files {
	if err := upload(ctx, f); err != nil {
		return err // returns promptly after Ctrl-C
	}
}`,
      explanation: "`NotifyContext` disables the default \"die on Ctrl-C\" behavior. If the context isn't passed down, Ctrl-C now does nothing at all, and users reach for `kill -9`. Thread `ctx` into every blocking call.",
    },
    {
      title: 'Exit status 0 after a failure',
      wrong: `if err != nil {
	fmt.Fprintln(os.Stderr, "error:", err)
	return // main returns: exit status 0
}`,
      right: `if err != nil {
	fmt.Fprintln(stderr, "error:", err)
	return 1
}`,
      explanation: "Scripts, `make`, CI and `set -e` only see the exit status. A failure reported with status 0 lets a broken pipeline continue as if nothing happened.",
    },
  ],
  bestPractices: [
    "Results to stdout, everything else (errors, progress, prompts) to stderr.",
    "Stream input with `bufio.Scanner` (check `Err`) and buffer output with `bufio.Writer` (flush before returning).",
    "Use documented exit codes, and call `os.Exit` only in `main`.",
    "Use `signal.NotifyContext` and pass the context to all work; call `stop()` so a second Ctrl-C still kills the program.",
    "Apply config as defaults < file < env < flags, and show the env var names in `-h`.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: '`mytool | sort > out.txt` produces a file that contains the line `warning: 3 records skipped`. What should change?',
      options: [
        'Nothing; warnings belong in the output',
        'Write the warning to stderr, so it reaches the terminal and not the data stream',
        'Sort should filter warnings',
        'Exit with status 1 instead of printing',
      ],
      answer: 1,
      explanation: "stdout is the data channel and stderr is for humans and logs. Only stdout is piped into `sort`; stderr still shows on the terminal.",
    },
    {
      kind: 'mcq',
      prompt: 'A program calls `signal.NotifyContext(ctx, os.Interrupt)` and never checks the returned context. What happens when the user presses Ctrl-C?',
      options: [
        'The program exits immediately, as usual',
        'Nothing visible: the signal is delivered to the context, which nobody watches, so the program keeps running',
        'The program panics',
        'Deferred functions run and then the program exits',
      ],
      answer: 1,
      explanation: "While the NotifyContext is active, SIGINT no longer terminates the program; it only cancels the context. If nothing observes it, Ctrl-C appears to be ignored.",
    },
    {
      kind: 'findbug',
      prompt: 'This tool sometimes prints nothing at all, even though it computed results. Click the line responsible.',
      code: `func main() {
	w := bufio.NewWriter(os.Stdout)
	defer w.Flush()
	results, err := compute()
	for _, r := range results {
		fmt.Fprintln(w, r)
	}
	if err != nil {
		fmt.Fprintln(os.Stderr, "error:", err)
		os.Exit(1)
	}
}`,
      bugLines: [10],
      explanation: "`os.Exit` terminates immediately: the deferred `w.Flush()` never runs, so buffered results are lost whenever there's an error. Move the logic into `run` returning an exit code, or flush explicitly before exiting.",
    },
    {
      kind: 'mcq',
      prompt: 'A user has `APP_LEVEL=debug` in their shell profile, `level = info` in the config file, and runs `app -level warn`. Which level should apply?',
      options: ['debug', 'info', 'warn', 'The built-in default'],
      answer: 2,
      explanation: "Flags have the highest precedence: they're the most explicit and specific to this invocation. Env beats the file, and the file beats defaults.",
    },
  ],
  exercises: [
    {
      id: 'l6-cli-unix-citizen-ex1',
      title: 'A grep-style counter with proper streams and exit codes',
      kind: 'debug',
      difficulty: 'medium',
      prompt: md(
        "`count -match WORD` reads lines from stdin and prints how many contain `WORD`. Its exit codes should follow `grep`: **0** if at least one line matched, **1** if none did, **2** for usage errors. The starter gets several Unix conventions wrong. Fix it so that:",
        "- the count (and only the count) goes to stdout, followed by a newline;\n- a missing `-match` is a usage error (exit 2) with a message mentioning `-match` on **stderr**;\n- flag errors (such as an unknown flag) are reported on stderr, not stdout, with exit 2;\n- no match gives exit 1 (still printing `0`);\n- a read error (`sc.Err()`) is reported on stderr with exit 2.",
      ),
      starter: `package main

import (
	"bufio"
	"flag"
	"fmt"
	"io"
	"os"
	"strings"
)

// run implements \`count -match WORD\`: it reads lines from stdin and prints
// how many contain WORD. Exit codes follow grep: 0 if at least one line
// matched, 1 if none did, 2 for usage errors.
func run(args []string, stdin io.Reader, stdout, stderr io.Writer) int {
	fs := flag.NewFlagSet("count", flag.ContinueOnError)
	match := fs.String("match", "", "substring to look for (required)")
	if err := fs.Parse(args); err != nil {
		fmt.Println("error:", err)
		return 1
	}
	n := 0
	sc := bufio.NewScanner(stdin)
	for sc.Scan() {
		if strings.Contains(sc.Text(), *match) {
			n++
		}
	}
	fmt.Fprintln(stdout, n)
	return 0
}

func main() {
	os.Exit(run(os.Args[1:], os.Stdin, os.Stdout, os.Stderr))
}`,
      solution: `package main

import (
	"bufio"
	"flag"
	"fmt"
	"io"
	"os"
	"strings"
)

// run implements \`count -match WORD\`: it reads lines from stdin and prints
// how many contain WORD. Exit codes follow grep: 0 if at least one line
// matched, 1 if none did, 2 for usage errors.
func run(args []string, stdin io.Reader, stdout, stderr io.Writer) int {
	fs := flag.NewFlagSet("count", flag.ContinueOnError)
	fs.SetOutput(stderr)
	match := fs.String("match", "", "substring to look for (required)")
	if err := fs.Parse(args); err != nil {
		return 2
	}
	if *match == "" {
		fmt.Fprintln(stderr, "count: -match is required")
		return 2
	}
	n := 0
	sc := bufio.NewScanner(stdin)
	for sc.Scan() {
		if strings.Contains(sc.Text(), *match) {
			n++
		}
	}
	if err := sc.Err(); err != nil {
		fmt.Fprintln(stderr, "count:", err)
		return 2
	}
	fmt.Fprintln(stdout, n)
	if n == 0 {
		return 1
	}
	return 0
}

func main() {
	os.Exit(run(os.Args[1:], os.Stdin, os.Stdout, os.Stderr))
}`,
      hints: [
        "`fs.SetOutput(stderr)` sends the flag package's own messages to stderr. Then the parse error needs no extra printing, just `return 2`.",
        "After parsing, check `*match == \"\"` and print to `stderr` with `fmt.Fprintln(stderr, …)`.",
        "After the scan loop, check `sc.Err()`, print the count, and return 1 if it is zero, otherwise 0.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"strings"
	"testing"
)

const logs = \`GET /index 200
GET /login 500
POST /login 302
GET /static/app.js 200
\`

func count(input string, args ...string) (int, string, string) {
	var out, errs strings.Builder
	code := run(args, strings.NewReader(input), &out, &errs)
	return code, out.String(), errs.String()
}

func TestMatches(t *testing.T) {
	code, out, errs := count(logs, "-match", "login")
	if code != 0 || out != "2\\n" || errs != "" {
		t.Fatalf("-match login: exit %d, stdout %q, stderr %q; want 0, \\"2\\\\n\\", \\"\\"", code, out, errs)
	}
	code, out, _ = count(logs, "-match=200")
	if code != 0 || out != "2\\n" {
		t.Fatalf("-match=200: exit %d, stdout %q; want 0, \\"2\\\\n\\"", code, out)
	}
}

func TestNoMatchExitsOne(t *testing.T) {
	code, out, _ := count(logs, "-match", "DELETE")
	if code != 1 || out != "0\\n" {
		t.Fatalf("no match: exit %d, stdout %q; want 1, \\"0\\\\n\\"", code, out)
	}
}

func TestUsageErrors(t *testing.T) {
	code, out, errs := count(logs)
	if code != 2 || out != "" || !strings.Contains(errs, "-match") {
		t.Fatalf("missing -match: exit %d, stdout %q, stderr %q; want 2, nothing on stdout, a message mentioning -match on stderr", code, out, errs)
	}
	code, out, errs = count(logs, "-regex", "x")
	if code != 2 || out != "" || !strings.Contains(errs, "-regex") {
		t.Fatalf("unknown flag: exit %d, stdout %q, stderr %q; want 2 with the error on stderr only", code, out, errs)
	}
}` },
      expectedOutputDescription: '`TestMatches`, `TestNoMatchExitsOne` and `TestUsageErrors` pass.',
    },
  ],
  summary: [
    'stdout is for data, stderr for diagnostics; stream input and buffer output.',
    'Exit codes are your API for scripts: document them and return them from run; call os.Exit only in main.',
    'signal.NotifyContext turns SIGINT/SIGTERM into context cancellation; pass the context to the work and call stop().',
    'Configuration precedence: defaults < config file < environment < flags.',
  ],
  furtherReading: [
    { title: 'Package os/signal', url: 'https://pkg.go.dev/os/signal', kind: 'package' },
    { title: 'Package bufio: Scanner', url: 'https://pkg.go.dev/bufio#Scanner', kind: 'package' },
    { title: 'Package os: UserConfigDir', url: 'https://pkg.go.dev/os#UserConfigDir', kind: 'package' },
    { title: 'Command Line Interface Guidelines', url: 'https://clig.dev/', kind: 'tutorial', note: 'Community guide to CLI design (not Go-specific).' },
  ],
  thinking: {
    model:
      "A CLI is one stage in a pipeline it cannot see. Its contract with that pipeline is narrow and strict: data on stdout, everything else on stderr, a truthful exit status, a prompt and clean stop on signals, and configuration from predictable places.",
    questions: [
      'If my output is piped into another program, does anything besides data land on stdout?',
      'Can I start producing output before all the input has arrived?',
      'Does a calling script learn about failure from the exit status alone?',
      'When Ctrl-C or SIGTERM arrives, does the work actually stop, flush and clean up?',
      'Where does each setting come from, and can a user tell which source won?',
    ],
    approach: [
      'Route bytes deliberately: results to a buffered stdout, diagnostics to stderr.',
      'Stream input with bufio.Scanner or a Reader and process it piece by piece.',
      'Create the context with signal.NotifyContext in run, pass it to the work, and check it inside loops.',
      'Flush buffered output on every exit path and fold the flush error into the exit code.',
      'Load config as defaults, then file, then environment, then flags; test the precedence and document exit codes.',
    ],
    rulesOfThumb: [
      'If it is not the answer, it goes to stderr.',
      'Exit non-zero for any failure, even a partial one; scripts trust the status.',
      'Check the error from Flush; a full disk or closed pipe shows up there.',
      'Call stop() once the first signal has been handled, so a second Ctrl-C kills the program immediately.',
    ],
    misconceptions: [
      {
        myth: 'Logging to stdout is fine for a command-line tool.',
        reality: 'Everything on stdout becomes input to the next program in a pipe; logs belong on stderr.',
      },
      {
        myth: 'Catching SIGINT is enough for a clean shutdown.',
        reality: 'The signal only cancels the context; the work has to check the context and stop for it to matter.',
      },
    ],
    models: ['boundaries-and-contracts', 'what-if-it-fails', 'errors-are-values'],
  },
}
