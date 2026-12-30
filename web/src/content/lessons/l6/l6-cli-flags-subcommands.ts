import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l6d.ts'

export const lesson: Lesson = {
  id: 'l6-cli-flags-subcommands',
  moduleId: 'l6-m29-cli-tools',
  title: 'Flags and subcommands',
  minutes: 14,
  glossary: ['io-writer'],
  objectives: [
    'Structure a CLI as run(args, stdout, stderr) int so every path is testable',
    'Implement git-style subcommands with one flag.FlagSet each',
    'Use typed flags, flag.Func for custom values, and ContinueOnError to control errors and exit codes',
    'Know the flag package\'s parsing rules: single or double dash, stop at the first non-flag, and --',
  ],
  skills: ['production', 'fundamentals'],
  intro: md(
    "Command-line tools are where many Go programs start, and Go is good at them: one static binary, fast startup, easy cross-compilation. The standard `flag` package covers most needs without a framework. Its global functions (`flag.String`, `flag.Parse`) suit tiny programs; anything with **subcommands** (`git commit`, `go build`) uses one `flag.FlagSet` per subcommand.",
    "The most useful design decision isn't about flags at all: put the whole program in a function `run(args []string, stdout, stderr io.Writer) int` and keep `main` to one line. Then tests can call `run` with any arguments and inspect output and exit codes, with no subprocesses or global state.",
  ),
  analogy: md(
    "A subcommand CLI is a receptionist and several departments. The receptionist (`run`) reads the first word (\"add\", \"list\") and sends you to the right desk. Each desk has its own form (a `FlagSet`) with its own fields, and rejects incomplete forms with an explanation (usage text on stderr, exit code 2).",
  ),
  internals: md(
    "### The flag package's rules (standard library contract)",
    "- Flags may be written `-name` or `--name`, and values as `-n=3` or `-n 3`. Boolean flags must use `-v` or `-v=false`; `-v false` treats `false` as a positional argument.\n- Parsing **stops at the first non-flag argument** or after a lone `--`. Everything after that is in `fs.Args()`. So `todo add milk -p 1` leaves `-p` and `1` as positional arguments.\n- `fs.Parse` with **`flag.ContinueOnError`** returns errors instead of exiting. On `-h` or `-help` (when not defined) it prints usage and returns `flag.ErrHelp`. With `flag.ExitOnError` (what the global `flag.Parse` uses), parse errors call `os.Exit(2)` and `-h` exits with status 0.\n- `fs.SetOutput(w)` redirects usage and error messages (default `os.Stderr`). `fs.Usage` is a func you can replace; `fs.PrintDefaults()` prints the flag list.\n- A word wrapped in backquotes inside a usage string names the flag's value in the help text: the usage text for `-p` in the example quotes the word level, so help prints `-p level`.",
    "### Typed and custom flags",
    "Built-ins cover `Bool`, `Int`, `Int64`, `Uint`, `Uint64`, `Float64`, `String` and `Duration` (parsed with `time.ParseDuration`). For anything else:\n- `fs.Func(name, usage, func(string) error)` (Go 1.16) runs your function for each occurrence, perfect for repeatable flags and validation.\n- `fs.BoolFunc` (Go 1.21) is the same for boolean-style flags.\n- `fs.TextVar(p, name, default, usage)` (Go 1.19) accepts any `encoding.TextUnmarshaler`, such as `netip.Addr` or `slog.Level`.\n- `fs.Var(value, name, usage)` takes any `flag.Value` (`String() string`, `Set(string) error`).",
    "### Exit codes",
    "Unix convention: 0 for success, 1 for a general failure, 2 for incorrect usage. The flag package itself uses 2 for parse errors under `ExitOnError`. Returning an `int` from `run` keeps those decisions explicit and testable; only `main` calls `os.Exit`.",
  ),
  deepDive: md(
    "### The main function",
    fence(`func main() {
	os.Exit(run(os.Args[1:], os.Stdout, os.Stderr))
}`),
    "`os.Exit` doesn't run deferred functions, so keep defers inside `run`, where they complete before `run` returns its code.",
    "### Help text for the whole tool",
    "Each `FlagSet` prints its own flags. For the top level, write a short usage string listing subcommands and print it on no arguments, an unknown command or `help`. Large tools often build a small table: `map[string]struct{ run func([]string) int; summary string }`, from which both dispatch and help are generated.",
    "### When to reach for a library",
    "The standard library has no built-in support for flags after positional arguments, short/long pairs like `-v/--verbose`, shell completion or nested command trees. Libraries such as `spf13/cobra` (used by kubectl and Hugo) and `urfave/cli` add those. Start with `flag`; switch when you actually need those features, since a dependency also brings its conventions and API surface.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"errors"
	"flag"
	"fmt"
	"io"
	"strings"
	"time"
)

// run is the whole CLI. main only wires it to os.Args, os.Stdout,
// os.Stderr and os.Exit, which makes every path testable.
func run(args []string, stdout, stderr io.Writer) int {
	if len(args) < 1 {
		fmt.Fprintln(stderr, "usage: todo <add|list> [flags]")
		return 2
	}
	switch cmd, rest := args[0], args[1:]; cmd {
	case "add":
		return runAdd(rest, stdout, stderr)
	case "list":
		return runList(rest, stdout, stderr)
	default:
		fmt.Fprintf(stderr, "todo: unknown command %q\\n", cmd)
		return 2
	}
}

func runAdd(args []string, stdout, stderr io.Writer) int {
	fs := flag.NewFlagSet("add", flag.ContinueOnError)
	fs.SetOutput(stderr)
	prio := fs.Int("p", 2, "priority \`level\` (1-3)")
	due := fs.Duration("due", 24*time.Hour, "time until due")
	var tags []string
	fs.Func("tag", "add a tag (repeatable)", func(s string) error {
		if s == "" {
			return errors.New("empty tag")
		}
		tags = append(tags, s)
		return nil
	})
	if err := fs.Parse(args); err != nil {
		if errors.Is(err, flag.ErrHelp) {
			return 0
		}
		return 2
	}
	if *prio < 1 || *prio > 3 || fs.NArg() == 0 {
		fmt.Fprintln(stderr, "add: need a title and -p between 1 and 3")
		fs.Usage()
		return 2
	}
	title := strings.Join(fs.Args(), " ")
	fmt.Fprintf(stdout, "added %q p%d due in %v tags=%v\\n", title, *prio, *due, tags)
	return 0
}

func runList(args []string, stdout, stderr io.Writer) int {
	fs := flag.NewFlagSet("list", flag.ContinueOnError)
	fs.SetOutput(stderr)
	all := fs.Bool("all", false, "include finished items")
	if err := fs.Parse(args); err != nil {
		return 2
	}
	fmt.Fprintf(stdout, "listing (all=%v)\\n", *all)
	return 0
}

func main() {
	var out, errs strings.Builder
	for _, cmdline := range []string{
		"add -p 1 -tag home -tag urgent buy milk",
		"add -due 90m call the bank",
		"list -all",
		"add -p 7 fix roof",
		"add -x",
		"remove 3",
	} {
		out.Reset()
		errs.Reset()
		code := run(strings.Fields(cmdline), &out, &errs)
		fmt.Printf("$ todo %s\\n%s%s[exit %d]\\n", cmdline, out.String(), errs.String(), code)
	}
}`,
    expectedOutput: `$ todo add -p 1 -tag home -tag urgent buy milk
added "buy milk" p1 due in 24h0m0s tags=[home urgent]
[exit 0]
$ todo add -due 90m call the bank
added "call the bank" p2 due in 1h30m0s tags=[]
[exit 0]
$ todo list -all
listing (all=true)
[exit 0]
$ todo add -p 7 fix roof
add: need a title and -p between 1 and 3
Usage of add:
  -due duration
    	time until due (default 24h0m0s)
  -p level
    	priority level (1-3) (default 2)
  -tag value
    	add a tag (repeatable)
[exit 2]
$ todo add -x
flag provided but not defined: -x
Usage of add:
  -due duration
    	time until due (default 24h0m0s)
  -p level
    	priority level (1-3) (default 2)
  -tag value
    	add a tag (repeatable)
[exit 2]
$ todo remove 3
todo: unknown command "remove"
[exit 2]`,
  },
  walkthrough: [
    { lines: [12, 28], text: "`run` dispatches on the first argument. Each subcommand receives the remaining arguments. Unknown commands print to **stderr** and return 2 (usage error)." },
    { lines: [30, 34], text: "A fresh `FlagSet` per subcommand, with `ContinueOnError` so parse errors come back to us, and output sent to the injected `stderr`. The backquoted word in the `-p` usage string becomes the placeholder in `-p level`." },
    { lines: [35, 42], text: "`fs.Func` defines a repeatable flag: the function runs once per `-tag` occurrence and can reject values by returning an error." },
    { lines: [43, 48], text: "`-h` yields `flag.ErrHelp` (usage was already printed), which is a success. Other errors (like `-x`) were already reported by the FlagSet, so we only return 2." },
    { lines: [49, 56], text: "Validation that flags can't express: a title is required and `-p` must be 1–3. On failure, print a reason plus `fs.Usage()`. `fs.Args()` holds the positional words after the flags." },
    { lines: [59, 68], text: "`list` has its own independent flag set; `-all` means nothing to `add`." },
    { lines: [70, 85], text: "Because `run` takes its I/O as parameters, `main` can call it repeatedly with strings.Builders, exactly as a test would. Note how errors and usage appear only in the stderr part." },
  ],
  mistakes: [
    {
      title: 'Putting flags after positional arguments',
      wrong: `$ todo add buy milk -p 1
added "buy milk -p 1" p2 ...`,
      right: `$ todo add -p 1 buy milk`,
      explanation: "The flag package stops parsing at the first non-flag argument, so `-p 1` becomes part of the title. Document flags-first usage, or check `fs.Args()` for strings starting with `-` and warn.",
    },
    {
      title: 'Calling os.Exit or log.Fatal deep inside the program',
      wrong: `func runAdd(args []string) {
	fs := flag.NewFlagSet("add", flag.ExitOnError)
	fs.Parse(args)
	if fs.NArg() == 0 {
		log.Fatal("need a title") // exits; defers don't run; untestable
	}
}`,
      right: `func runAdd(args []string, stdout, stderr io.Writer) int {
	fs := flag.NewFlagSet("add", flag.ContinueOnError)
	…
	if fs.NArg() == 0 {
		fmt.Fprintln(stderr, "add: need a title")
		return 2
	}
	return 0
}`,
      explanation: "`os.Exit` (and `log.Fatal`, which calls it) skips deferred cleanup and kills the test binary if called from a test. Return exit codes up to `main` and exit in exactly one place.",
    },
    {
      title: 'Writing errors and usage to stdout',
      wrong: `fmt.Println("error: unknown command", cmd)
fs.SetOutput(os.Stdout)`,
      right: `fmt.Fprintln(stderr, "error: unknown command", cmd)
fs.SetOutput(stderr)`,
      explanation: "stdout is data. In `todo list | wc -l`, an error printed to stdout is counted as a line and the user never sees it. Diagnostics, usage and progress go to stderr.",
    },
    {
      title: 'Using the global flag set for subcommands',
      wrong: `var all = flag.Bool("all", false, "…") // visible to every subcommand
var prio = flag.Int("p", 2, "…")`,
      right: `addFlags := flag.NewFlagSet("add", flag.ContinueOnError)
listFlags := flag.NewFlagSet("list", flag.ContinueOnError)`,
      explanation: "With the global set, `todo add -all` is accepted silently and `-h` shows every flag of every command. Separate FlagSets give each subcommand its own flags, help text and validation.",
    },
  ],
  bestPractices: [
    "Structure the program as `run(args, stdout, stderr) int`; `main` is `os.Exit(run(os.Args[1:], os.Stdout, os.Stderr))`.",
    "Use one `flag.FlagSet` per subcommand with `ContinueOnError` and output to stderr.",
    "Treat `flag.ErrHelp` as success, usage errors as exit code 2, and runtime failures as 1.",
    "Use typed flags (`Duration`, `TextVar`, `Func`) so parsing and validation happen in one place.",
    "Test the CLI by calling `run` with argument slices and asserting stdout, stderr and the exit code.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'How does the flag package split these argument lists? What is printed?',
      code: `package main

import (
	"flag"
	"fmt"
)

func parse(args ...string) {
	fs := flag.NewFlagSet("x", flag.ContinueOnError)
	v := fs.Bool("v", false, "verbose")
	n := fs.Int("n", 1, "count")
	err := fs.Parse(args)
	fmt.Println(*v, *n, fs.Args(), err == nil)
}

func main() {
	parse("-v", "-n", "3", "a.txt")
	parse("a.txt", "-v")
	parse("--n=5", "--", "-v")
}`,
      answer: `true 3 [a.txt] true
false 1 [a.txt -v] true
false 5 [-v] true`,
      explanation: "Case 1: both flags parse, `a.txt` is positional. Case 2: parsing stops at `a.txt`, the first non-flag, so `-v` is positional too. Case 3: `--n=5` is the same as `-n=5`, and a lone `--` ends flag parsing, so `-v` is positional.",
    },
    {
      kind: 'mcq',
      prompt: 'With `flag.NewFlagSet("add", flag.ContinueOnError)`, what does `fs.Parse([]string{"-h"})` do when no `-h` flag is defined?',
      options: [
        'Exits the process with status 0',
        'Prints usage and returns flag.ErrHelp',
        'Returns an "unknown flag" error without printing',
        'Treats -h as a positional argument',
      ],
      answer: 1,
      explanation: "`-h` and `-help` trigger the usage output and return `flag.ErrHelp`. With `ContinueOnError` the caller decides what to do (usually exit 0). With `ExitOnError` it would exit.",
    },
    {
      kind: 'findbug',
      prompt: 'This CLI\'s tests crash the test binary instead of failing when the title is missing. Click the line responsible.',
      code: `func run(args []string, stdout, stderr io.Writer) int {
	fs := flag.NewFlagSet("add", flag.ContinueOnError)
	fs.SetOutput(stderr)
	prio := fs.Int("p", 2, "priority")
	if err := fs.Parse(args); err != nil {
		return 2
	}
	if fs.NArg() == 0 {
		log.Fatalf("add: need a title")
	}
	fmt.Fprintf(stdout, "added %v p%d\\n", fs.Args(), *prio)
	return 0
}`,
      bugLines: [9],
      explanation: "`log.Fatalf` calls `os.Exit(1)`, terminating the process (including `go test`) and skipping defers. Print to `stderr` and `return 2` instead.",
    },
    {
      kind: 'mcq',
      prompt: 'Which exit code does Unix convention (and the flag package) use for a usage error such as an unknown flag?',
      options: ['0', '1', '2', '127'],
      answer: 2,
      explanation: "2 means incorrect usage. 1 is a general runtime failure, 0 success, and 127 is what shells return for \"command not found\".",
    },
  ],
  exercises: [
    {
      id: 'l6-cli-flags-subcommands-ex1',
      title: 'A greet CLI with subcommands',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "`run` already handles `version`, missing arguments and unknown commands. Add the `hello` subcommand:",
        "- Its own `FlagSet` named `hello`, using `ContinueOnError` and writing messages to `stderr`.\n- `-name` (default `world`) and `-n` (default 1): print `hello, NAME` on its own line `n` times to `stdout`.\n- `-h` prints usage (to stderr) and returns 0. Unknown flags, bad values and `-n` below 1 return 2 and print nothing to stdout.",
      ),
      starter: `package main

import (
	"fmt"
	"io"
	"os"
)

const usage = "usage: greet <hello|version> [flags]"

// run implements the greet CLI and returns the process exit code.
func run(args []string, stdout, stderr io.Writer) int {
	if len(args) == 0 {
		fmt.Fprintln(stderr, usage)
		return 2
	}
	switch args[0] {
	case "version":
		fmt.Fprintln(stdout, "greet 1.0.0")
		return 0
	// TODO: add the "hello" subcommand (see runHello).
	default:
		fmt.Fprintf(stderr, "greet: unknown command %q\\n%s\\n", args[0], usage)
		return 2
	}
}

func runHello(args []string, stdout, stderr io.Writer) int {
	// TODO: a FlagSet named "hello" with ContinueOnError, output to stderr,
	// flags -name (default "world") and -n (default 1).
	// -h returns 0; other parse errors and -n < 1 return 2.
	return 0
}

func main() {
	os.Exit(run(os.Args[1:], os.Stdout, os.Stderr))
}`,
      solution: `package main

import (
	"errors"
	"flag"
	"fmt"
	"io"
	"os"
)

const usage = "usage: greet <hello|version> [flags]"

// run implements the greet CLI and returns the process exit code.
func run(args []string, stdout, stderr io.Writer) int {
	if len(args) == 0 {
		fmt.Fprintln(stderr, usage)
		return 2
	}
	switch args[0] {
	case "version":
		fmt.Fprintln(stdout, "greet 1.0.0")
		return 0
	case "hello":
		return runHello(args[1:], stdout, stderr)
	default:
		fmt.Fprintf(stderr, "greet: unknown command %q\\n%s\\n", args[0], usage)
		return 2
	}
}

func runHello(args []string, stdout, stderr io.Writer) int {
	fs := flag.NewFlagSet("hello", flag.ContinueOnError)
	fs.SetOutput(stderr)
	name := fs.String("name", "world", "who to greet")
	n := fs.Int("n", 1, "how many times")
	if err := fs.Parse(args); err != nil {
		if errors.Is(err, flag.ErrHelp) {
			return 0
		}
		return 2
	}
	if *n < 1 {
		fmt.Fprintln(stderr, "hello: -n must be at least 1")
		return 2
	}
	for range *n {
		fmt.Fprintf(stdout, "hello, %s\\n", *name)
	}
	return 0
}

func main() {
	os.Exit(run(os.Args[1:], os.Stdout, os.Stderr))
}`,
      hints: [
        "Add `case \"hello\": return runHello(args[1:], stdout, stderr)` to the switch.",
        "In `runHello`: `fs := flag.NewFlagSet(\"hello\", flag.ContinueOnError)`, `fs.SetOutput(stderr)`, then `fs.String` and `fs.Int` for the flags (import `flag`).",
        "After `fs.Parse(args)`, return 0 for `errors.Is(err, flag.ErrHelp)` and 2 for other errors. Check `*n < 1` before printing.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"strings"
	"testing"
)

func call(cmdline string) (code int, stdout, stderr string) {
	var out, errs strings.Builder
	code = run(strings.Fields(cmdline), &out, &errs)
	return code, out.String(), errs.String()
}

func TestHello(t *testing.T) {
	cases := []struct {
		cmdline string
		code    int
		stdout  string
	}{
		{"hello", 0, "hello, world\\n"},
		{"hello -name gopher", 0, "hello, gopher\\n"},
		{"hello -n 2 -name=ada", 0, "hello, ada\\nhello, ada\\n"},
		{"version", 0, "greet 1.0.0\\n"},
		{"hello -n 0", 2, ""},
		{"hello -n two", 2, ""},
		{"hello -loud", 2, ""},
		{"hello -h", 0, ""},
	}
	for _, c := range cases {
		code, stdout, _ := call(c.cmdline)
		if code != c.code || stdout != c.stdout {
			t.Errorf("greet %s: exit %d, stdout %q; want exit %d, stdout %q", c.cmdline, code, stdout, c.code, c.stdout)
		}
	}
}

func TestErrorsGoToStderr(t *testing.T) {
	code, stdout, stderr := call("hello -loud")
	if code != 2 || stdout != "" || !strings.Contains(stderr, "flag provided but not defined: -loud") {
		t.Errorf("unknown flag: exit %d, stdout %q, stderr %q", code, stdout, stderr)
	}
	if _, _, stderr := call("hello -h"); !strings.Contains(stderr, "-name") {
		t.Errorf("-h should print usage listing -name to stderr, got %q", stderr)
	}
	code, stdout, stderr = call("")
	if code != 2 || stdout != "" || !strings.Contains(stderr, "usage") {
		t.Errorf("no args: exit %d, stdout %q, stderr %q", code, stdout, stderr)
	}
	code, _, stderr = call("wave")
	if code != 2 || !strings.Contains(stderr, \`unknown command "wave"\`) {
		t.Errorf("unknown command: exit %d, stderr %q", code, stderr)
	}
}` },
      expectedOutputDescription: '`TestHello` and `TestErrorsGoToStderr` pass.',
    },
  ],
  summary: [
    'Put the CLI in run(args, stdout, stderr) int and keep os.Exit in main only.',
    'Give each subcommand its own flag.FlagSet with ContinueOnError and stderr output.',
    'Flag parsing stops at the first non-flag or --; flags go before positional arguments.',
    'flag.Func, BoolFunc, TextVar and Duration handle custom and typed values.',
    'Exit 0 on success (including -h), 2 on usage errors, 1 on runtime failures.',
  ],
  furtherReading: [
    { title: 'Package flag', url: 'https://pkg.go.dev/flag', kind: 'package' },
    { title: 'Go by Example: Command-Line Subcommands', url: 'https://gobyexample.com/command-line-subcommands', kind: 'tutorial' },
    { title: 'Go by Example: Exit', url: 'https://gobyexample.com/exit', kind: 'tutorial' },
    { title: 'Command Line Interface Guidelines', url: 'https://clig.dev/', kind: 'tutorial', note: 'Community guide to CLI design (not Go-specific).' },
  ],
  thinking: {
    model:
      'Treat a CLI as a pure function from arguments and input to output, error text and an exit code. Once the whole program lives in `run(args, stdout, stderr) int`, every flag, subcommand and error path becomes a row in a table-driven test, with no subprocesses.',
    questions: [
      'Can a test call the whole program without touching os.Args, os.Exit or global state?',
      'Which words are subcommands, which are flags, and which are positional arguments?',
      'What does a user see after a typo: a clear message on stderr and exit code 2?',
      'Does any code below run call os.Exit or log.Fatal and skip cleanup?',
      'Which values need validation or a custom type (durations, lists, enums)?',
    ],
    approach: [
      'Write main as one line: `os.Exit(run(os.Args[1:], os.Stdout, os.Stderr))`.',
      'Dispatch on the first argument to one function per subcommand, each with its own FlagSet set to ContinueOnError with output on stderr.',
      'Parse into typed values (Duration, Func, TextVar) so validation happens during parsing.',
      'Return errors up to run, which maps them to exit code 1 or 2.',
      'Table-test run with argument slices, asserting stdout, stderr and the exit code.',
    ],
    rulesOfThumb: [
      'Data goes to stdout; usage and errors go to stderr.',
      'Exit 0 on success and on -h, 2 on usage errors, 1 on runtime failures.',
      'Put flags before positional arguments, because parsing stops at the first non-flag.',
      'Reach for a CLI framework only for what flag lacks, such as shell completion or deep nesting.',
    ],
    misconceptions: [
      {
        myth: 'The flag package accepts flags anywhere on the command line.',
        reality: 'It stops at the first non-flag argument, so in `tool file.txt -v` the -v is a positional argument.',
      },
      {
        myth: 'A single dash and a double dash mean different things to flag.',
        reality: 'Both forms are the same flag; only a bare `--` is special, ending flag parsing.',
      },
    ],
    models: ['errors-are-values', 'boundaries-and-contracts', 'short-feedback-loops'],
  },
}
