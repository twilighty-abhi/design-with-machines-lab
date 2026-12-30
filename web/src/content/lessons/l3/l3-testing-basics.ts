import type { Lesson } from '../../../types/content.ts'
import { fence, goPasses, md } from './md-l3d.ts'

const maxTest = `func TestMax(t *testing.T) {
	t.Run("positive", func(t *testing.T) {
		if got := Max([]float64{3, 9, 4}); got != 9 {
			t.Errorf("Max = %v, want 9", got)
		}
	})
	t.Run("negative", func(t *testing.T) {
		if got := Max([]float64{-3, -9, -4}); got != -3 {
			t.Errorf("Max = %v, want -3", got)
		}
	})
}`

const outRunMax = '=== RUN   TestMax\n'
const outRunPos = outRunMax + '=== RUN   TestMax/positive\n'
const outRunNeg = outRunPos + '=== RUN   TestMax/negative\n'
const outErr = outRunNeg + '    stats_test.go:33: Max = 0, want -3\n'
const outDone = outErr + `--- FAIL: TestMax (0.00s)
    --- PASS: TestMax/positive (0.00s)
    --- FAIL: TestMax/negative (0.00s)
FAIL`

const tMax = { name: 't', type: '*testing.T', value: 'TestMax' }

export const lesson: Lesson = {
  id: 'l3-testing-basics',
  moduleId: 'l3-m22-testing',
  title: 'Writing and running tests',
  minutes: 14,
  objectives: [
    'Write test functions in _test.go files and run them with go test',
    'Choose between t.Error (record and continue) and t.Fatal (record and stop)',
    'Group checks into named subtests with t.Run and select them with -run',
    'Read go test output, and use t.Helper so failures point at the right line',
    'Decide between in-package tests and black-box tests in package x_test',
  ],
  skills: ['testing'],
  intro: md(
    "Go ships its test framework in the standard library. A test is an ordinary function named `TestXxx` that takes a `*testing.T`, lives in a file ending in `_test.go`, and reports problems by calling methods on `t`. There are no assertion macros, no annotations and no separate runner to install: `go test` finds the functions, builds a test binary and runs it.",
    "The design is deliberately plain. A failing check is an `if` statement plus a message that says what you got and what you wanted. That keeps tests readable by anyone who reads Go, and it puts the effort where it pays off: in good failure messages.",
    "Throughout this module we test a tiny package:",
    fence(`// Package stats computes simple statistics.
package stats

import "errors"

// ErrEmpty is returned for an empty input.
var ErrEmpty = errors.New("stats: empty input")

// Mean returns the arithmetic mean of xs.
func Mean(xs []float64) (float64, error) {
	if len(xs) == 0 {
		return 0, ErrEmpty
	}
	sum := 0.0
	for _, x := range xs {
		sum += x
	}
	return sum / float64(len(xs)), nil
}

// Max returns the largest value in xs. (It has a bug: it starts from 0.)
func Max(xs []float64) float64 {
	m := 0.0
	for _, x := range xs {
		if x > m {
			m = x
		}
	}
	return m
}`),
  ),
  analogy: md(
    "A test function is an inspector with a clipboard. `t.Error` is writing a defect on the clipboard and moving on to the next item; the batch is rejected at the end, but you get the full list. `t.Fatal` is stopping the line: there is no point inspecting the paint if the car has no wheels. Subtests are separate rows on the clipboard, each with its own name and its own pass or fail.",
  ),
  visual: {
    spec: {
      kind: 'exec',
      props: {
        title: 'go test -v running TestMax and its two subtests',
        code: maxTest,
        steps: [
          { line: 1, note: '`go test` calls `TestMax` with a fresh `*testing.T` and prints `=== RUN` (in `-v` mode).', frames: [{ func: 'TestMax', vars: [tMax] }], output: outRunMax },
          { line: 2, note: '`t.Run` starts the subtest `TestMax/positive` in its own goroutine with its own `*testing.T`. The parent waits until it finishes.', frames: [{ func: 'TestMax', vars: [tMax] }, { func: 'TestMax/positive', vars: [{ name: 't', type: '*testing.T', value: 'TestMax/positive', changed: true }] }], output: outRunPos },
          { line: 3, note: '`Max([3 9 4])` is 9, so the check passes and nothing is logged.', frames: [{ func: 'TestMax', vars: [tMax] }, { func: 'TestMax/positive', vars: [{ name: 't', type: '*testing.T', value: 'TestMax/positive' }, { name: 'got', type: 'float64', value: '9', changed: true }] }], output: outRunPos },
          { line: 6, note: 'The subtest function returns without failing: `TestMax/positive` passed. `t.Run` returns `true` to the parent.', frames: [{ func: 'TestMax', vars: [tMax] }], output: outRunPos },
          { line: 7, note: 'Second subtest, again with its own `t`.', frames: [{ func: 'TestMax', vars: [tMax] }, { func: 'TestMax/negative', vars: [{ name: 't', type: '*testing.T', value: 'TestMax/negative', changed: true }] }], output: outRunNeg },
          { line: 8, note: 'The bug shows up: `Max` starts from 0, and no negative number is greater than 0, so `got` is 0.', frames: [{ func: 'TestMax', vars: [tMax] }, { func: 'TestMax/negative', vars: [{ name: 't', type: '*testing.T', value: 'TestMax/negative' }, { name: 'got', type: 'float64', value: '0', changed: true }] }], output: outRunNeg },
          { line: 9, note: '`t.Errorf` logs the message with the file and line of the call, marks the subtest failed, and **keeps going**. (The 33 is this line\'s number in the full `stats_test.go`.)', frames: [{ func: 'TestMax', vars: [tMax] }, { func: 'TestMax/negative', vars: [{ name: 't', type: '*testing.T', value: 'TestMax/negative (failed)', changed: true }, { name: 'got', type: 'float64', value: '0' }] }], output: outErr },
          { line: 11, note: 'The subtest returns. A failed subtest also marks its parent failed.', frames: [{ func: 'TestMax', vars: [{ name: 't', type: '*testing.T', value: 'TestMax (failed)', changed: true }] }], output: outErr },
          { line: 12, note: '`TestMax` returns. The results are printed as a tree: the parent first, then each subtest, indented. The package result is `FAIL`.', frames: [], output: outDone },
        ],
      },
    },
    caption: md(
      "Step through a real `go test -v` run of `TestMax` (lines 25–36 of `stats_test.go`; the output is recorded from Go 1.27.5). Each `t.Run` gets its own `*testing.T`, a failure in one subtest doesn't stop the next, and the parent fails if any child fails.",
    ),
  },
  internals: md(
    "### What go test does",
    "1. Compiles the package **together with** its `_test.go` files. Files ending in `_test.go` are never part of a normal `go build`.\n2. Generates a `main` package that lists every `TestXxx`, `BenchmarkXxx`, `FuzzXxx` and `ExampleXxx` it found, links it into a test binary, and runs that binary in the package's source directory.\n3. Before running, it runs a subset of `go vet` checks; a vet failure fails the test run.\n4. Caches successful results. Rerunning unchanged tests prints `(cached)`; `-count=1` forces a real run.",
    "### Documented guarantees (package testing)",
    "- A test function has the signature `func TestXxx(*testing.T)`, where `Xxx` does not start with a lowercase letter.\n- `t.Error`/`t.Errorf` = `t.Log` + `t.Fail`: record the failure and continue.\n- `t.Fatal`/`t.Fatalf` = `t.Log` + `t.FailNow`: record and stop this test by calling `runtime.Goexit`. Deferred calls still run.\n- `FailNow` (so `Fatal`, `Skip` and friends) must be called from the goroutine running the test, not from goroutines it starts.\n- `t.Run(name, f)` runs `f` as a subtest in a separate goroutine and blocks until it finishes (unless it calls `t.Parallel`). A subtest's failure fails its parent.\n- `t.Helper()` marks the calling function as a helper: file and line in failure messages skip it and point at its caller.",
    "### Running a subset",
    "`-run` takes a regular expression, split on `/` into one pattern per subtest level. `go test -run 'TestMax/negative'` runs only that subtest (its parent runs too, to reach it). Other everyday flags: `-v` (verbose), `-count=1` (no cache), `-failfast` (stop after the first failing test), `-short` (tests can check `testing.Short()` and skip slow work), `./...` (every package under the current directory).",
  ),
  deepDive: md(
    "### Black-box tests: package x_test",
    "A `_test.go` file may declare `package stats_test` instead of `package stats`. It is compiled as a separate package that imports `stats` like any other client, so it can only use exported names. This is the only exception to the one-package-per-directory rule.",
    fence(`package stats_test

import (
	"testing"

	"example.com/stats"
)

func TestMeanPublicAPI(t *testing.T) {
	if got, _ := stats.Mean([]float64{2, 4}); got != 3 {
		t.Errorf("Mean = %v, want 3", got)
	}
}`),
    "Use in-package tests (white-box) when you need to test unexported helpers; use `x_test` when you want the tests to read like client code, or to break an import cycle (a test in package `a` that needs package `b`, which already imports `a`). Many packages mix both.",
    "### What t.Helper changes",
    "Recorded with Go 1.27.5: a helper `checkMean` called on line 15 fails. Without `t.Helper()` the message points inside the helper; with it, at the caller:",
    fence(`--- FAIL: TestHelper (0.00s)
    h_test.go:9: Mean([1 2]) = 1.5, want 2     // without t.Helper()
--- FAIL: TestHelper (0.00s)
    h_test.go:15: Mean([1 2]) = 1.5, want 2    // with t.Helper()`, 'text'),
  ),
  example: {
    runnable: false,
    filename: 'stats_test.go',
    notRunnableReason: 'This is a _test.go file: it is run by `go test` in the stats package, not by `go run`. The output of `go test -v` (recorded with Go 1.27.5) is shown in the visual and the walkthrough; the exercises below run real tests.',
    code: `package stats

import (
	"errors"
	"testing"
)

func TestMean(t *testing.T) {
	got, err := Mean([]float64{1, 2, 3, 4})
	if err != nil {
		t.Fatalf("Mean returned error: %v", err)
	}
	if got != 2.5 {
		t.Errorf("Mean([1 2 3 4]) = %v, want 2.5", got)
	}
}

func TestMeanEmpty(t *testing.T) {
	_, err := Mean(nil)
	if !errors.Is(err, ErrEmpty) {
		t.Errorf("Mean(nil) error = %v, want ErrEmpty", err)
	}
}

func TestMax(t *testing.T) {
	t.Run("positive", func(t *testing.T) {
		if got := Max([]float64{3, 9, 4}); got != 9 {
			t.Errorf("Max = %v, want 9", got)
		}
	})
	t.Run("negative", func(t *testing.T) {
		if got := Max([]float64{-3, -9, -4}); got != -3 {
			t.Errorf("Max = %v, want -3", got)
		}
	})
}`,
  },
  walkthrough: [
    { lines: [1, 6], text: "Same package as the code under test (`package stats`), so the test can see unexported names too. The only import a test needs is `testing`." },
    { lines: [8, 12], text: "If `Mean` returns an error, `got` is meaningless and every later check would just add noise, so this uses `t.Fatalf`: log and stop this test." },
    { lines: [13, 15], text: "The value check uses `t.Errorf`, the usual choice: report and keep checking. The message follows the Go convention `F(input) = got, want expected`." },
    { lines: [18, 23], text: "Test the error path too. `errors.Is` works even if `Mean` later wraps `ErrEmpty` with more context." },
    { lines: [25, 36], text: "Two named subtests. Recorded `go test` output with the buggy `Max` (only failures are printed without `-v`):\n\n```text\n--- FAIL: TestMax (0.00s)\n    --- FAIL: TestMax/negative (0.00s)\n        stats_test.go:33: Max = 0, want -3\nFAIL\nexit status 1\nFAIL\texample.com/stats\t0.015s\n```\n\n`go test -run 'TestMax/positive' -v` runs only the passing subtest and ends with `ok`." },
  ],
  mistakes: [
    {
      title: 'Using t.Error when later lines depend on the result',
      wrong: `cfg, err := Load("app.conf")
if err != nil {
	t.Errorf("Load: %v", err)
}
if cfg.Port != 8080 { // cfg is nil here when Load failed
	t.Errorf("Port = %d, want 8080", cfg.Port)
}`,
      right: `cfg, err := Load("app.conf")
if err != nil {
	t.Fatalf("Load: %v", err)
}
if cfg.Port != 8080 {
	t.Errorf("Port = %d, want 8080", cfg.Port)
}`,
      explanation: "`t.Errorf` does not stop the test, so the next line dereferences a nil `*Config` and the whole test binary panics with `invalid memory address or nil pointer dereference`. Use `t.Fatal` when continuing makes no sense; use `t.Error` for independent checks so one run reports every problem.",
    },
    {
      title: 'Calling t.Fatal from a goroutine the test started',
      wrong: `go func() {
	defer close(done)
	if _, err := Mean(nil); err == nil {
		t.Fatal("want error")
	}
}()
<-done`,
      right: `go func() {
	defer close(done)
	if _, err := Mean(nil); err == nil {
		t.Error("want error")
	}
}()
<-done`,
      explanation: md(
        "`FailNow` stops the goroutine that calls it, not the test, so the test function keeps running. `go vet` flags it (this `testinggoroutine` check is not in the subset of vet checks that `go test` runs automatically, so run `go vet` yourself or in CI):",
        fence(`bad_test.go:14:4: call to (*testing.T).Fatal from a non-test goroutine`, 'text'),
        "Report with `t.Error` from other goroutines, or send the result back on a channel and check it in the test goroutine.",
      ),
    },
    {
      title: 'A test name that go test does not recognise',
      wrong: `func Testmean(t *testing.T) { ... }`,
      right: `func TestMean(t *testing.T) { ... }`,
      explanation: md(
        "After `Test` the next character must not be a lowercase letter (`Test_mean` or plain `Test` are fine). `go test` refuses to build:",
        fence(`./bad_test.go:5:6: Testmean has malformed name: first letter after 'Test' must not be lowercase
FAIL	example.com/stats [build failed]`, 'text'),
        "A wrong signature is rejected too: `func TestMean(t testing.T)` makes `go test` stop with `wrong signature for TestMean, must be: func TestMean(t *testing.T)`. The silent trap is a test in a file whose name does not end in `_test.go`: `go test` never sees it, so it never runs.",
      ),
    },
    {
      title: 'Failure messages without the input or the expected value',
      wrong: `if Max(xs) != 9 {
	t.Error("wrong max")
}`,
      right: `if got := Max(xs); got != 9 {
	t.Errorf("Max(%v) = %v, want 9", xs, got)
}`,
      explanation: "When this fails in CI, \"wrong max\" forces someone to rerun the test under a debugger. A message with the input, what you got and what you wanted usually explains the bug on its own.",
    },
  ],
  bestPractices: [
    "Write failure messages as `F(input) = got, want expected`; put `got` before `want`.",
    "Use `t.Errorf` for independent checks and `t.Fatalf` only when the rest of the test cannot run meaningfully.",
    "Mark shared assertion functions with `t.Helper()` so failures point at the calling line.",
    "Give subtests short, distinct names; they become part of the test name and of `-run` patterns.",
    "Run `go test -count=1 ./...` in CI so cached results never hide a change in the environment.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'A test calls `t.Errorf` and then, two lines later, `t.Fatalf`. Both conditions are true. What happens?',
      options: [
        'Only the Errorf message is reported; Errorf stops the test',
        'Both messages are reported, then the test stops at the Fatalf',
        'The test is marked as skipped',
        'The whole `go test` process exits immediately',
      ],
      answer: 1,
      explanation: "`Errorf` marks the test failed and continues. `Fatalf` logs, marks failed, and stops this test's goroutine with `runtime.Goexit`. Other tests still run.",
    },
    {
      kind: 'mcq',
      prompt: 'Which command runs only the `negative` subtest of `TestMax`?',
      options: [
        "`go test -run TestMax.negative`",
        "`go test -run 'TestMax/negative'`",
        "`go test -sub negative TestMax`",
        "`go test TestMax/negative`",
      ],
      answer: 1,
      explanation: "`-run` takes a regular expression per level, separated by `/`. The parent `TestMax` runs too, but only the matching child subtest runs inside it.",
    },
    {
      kind: 'findbug',
      prompt: 'When `Parse` fails, this test panics instead of failing cleanly. Click the line to change.',
      code: `func TestParse(t *testing.T) {
	u, err := Parse("https://go.dev/doc")
	if err != nil {
		t.Errorf("Parse: %v", err)
	}
	if u.Host != "go.dev" {
		t.Errorf("Host = %q, want %q", u.Host, "go.dev")
	}
}`,
      bugLines: [4],
      explanation: "After a failed `Parse`, `u` is nil and line 6 dereferences it. Use `t.Fatalf` on line 4 so the test stops when there is nothing to check.",
    },
    {
      kind: 'mcq',
      prompt: 'Why might you put tests in `package stats_test` instead of `package stats`?',
      options: [
        'Tests in package stats_test run faster',
        'It is required for subtests to work',
        'They can only use the exported API, so they test the package the way clients use it',
        'They are included in the normal build of the package',
      ],
      answer: 2,
      explanation: "An `_test` package is compiled separately and imports `stats` like a client. That keeps tests honest about the public API and can break import cycles. In-package tests are still the right choice for unexported helpers.",
    },
  ],
  exercises: [
    {
      id: 'l3-testing-basics-ex1',
      title: 'Write the tests for Clamp',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "`Clamp(v, lo, hi)` limits `v` to the range `[lo, hi]`. Write the tests: fill in `testClamp` so that it checks `clamp` with values below, inside, above and exactly at the edges of a range, reporting each problem with `t.Errorf` and a `got`/`want` message.",
        "The function under test is passed in as `clamp` because the grader runs **your tests** twice: against the real `Clamp` (your tests must pass) and against three deliberately broken versions (your tests must fail on each). Your tests are only as good as the bugs they catch.",
      ),
      starter: `package main

import (
	"fmt"
	"testing"
)

// Clamp limits v to the range [lo, hi].
func Clamp(v, lo, hi int) int {
	if v < lo {
		return lo
	}
	if v > hi {
		return hi
	}
	return v
}

// testClamp checks clamp. The grader calls it with Clamp and with broken versions.
func testClamp(t *testing.T, clamp func(v, lo, hi int) int) {
	// TODO: check values below, inside, above and at the edges of [0, 10].
	// Example check:
	//	if got := clamp(5, 0, 10); got != 5 {
	//		t.Errorf("clamp(5, 0, 10) = %d, want 5", got)
	//	}
}

func main() {
	fmt.Println(Clamp(-3, 0, 10), Clamp(5, 0, 10), Clamp(42, 0, 10))
}`,
      solution: `package main

import (
	"fmt"
	"testing"
)

// Clamp limits v to the range [lo, hi].
func Clamp(v, lo, hi int) int {
	if v < lo {
		return lo
	}
	if v > hi {
		return hi
	}
	return v
}

// testClamp checks clamp. The grader calls it with Clamp and with broken versions.
func testClamp(t *testing.T, clamp func(v, lo, hi int) int) {
	if got := clamp(-3, 0, 10); got != 0 {
		t.Errorf("clamp(-3, 0, 10) = %d, want 0", got)
	}
	if got := clamp(5, 0, 10); got != 5 {
		t.Errorf("clamp(5, 0, 10) = %d, want 5", got)
	}
	if got := clamp(42, 0, 10); got != 10 {
		t.Errorf("clamp(42, 0, 10) = %d, want 10", got)
	}
	if got := clamp(0, 0, 10); got != 0 {
		t.Errorf("clamp(0, 0, 10) = %d, want 0", got)
	}
	if got := clamp(10, 0, 10); got != 10 {
		t.Errorf("clamp(10, 0, 10) = %d, want 10", got)
	}
}

func main() {
	fmt.Println(Clamp(-3, 0, 10), Clamp(5, 0, 10), Clamp(42, 0, 10))
}`,
      hints: [
        "Write one `if got := clamp(...); got != want { t.Errorf(...) }` block per case.",
        "You need at least one value below `lo`, one inside, and one above `hi`. A broken version that ignores one bound passes any test that never crosses that bound.",
        "Also check the edges (`v == lo`, `v == hi`): off-by-one bugs live there.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"os"
	"testing"
)

${goPasses}

func TestYourTestsPassOnClamp(t *testing.T) {
	testClamp(t, Clamp)
}

func TestYourTestsCatchBugs(t *testing.T) {
	mutants := []struct {
		name  string
		clamp func(v, lo, hi int) int
	}{
		{"ignores lo", func(v, lo, hi int) int { return min(v, hi) }},
		{"ignores hi", func(v, lo, hi int) int { return max(v, lo) }},
		{"bounds swapped", func(v, lo, hi int) int {
			if v < lo {
				return hi
			}
			if v > hi {
				return lo
			}
			return v
		}},
	}
	for _, m := range mutants {
		if passes(func(t *testing.T) { testClamp(t, m.clamp) }) {
			t.Errorf("your tests pass against a broken Clamp (%s); add a case that catches it", m.name)
		}
	}
}`,
      },
      expectedOutputDescription: 'Both grader tests pass: your tests pass on `Clamp` and fail on every broken version.',
    },
    {
      id: 'l3-testing-basics-ex2',
      title: 'Fix a test that panics instead of failing',
      kind: 'debug',
      difficulty: 'medium',
      prompt: md(
        "`testParseAddr` checks a parser for `host:port` strings. When the parser is broken and returns an error, this test should **fail with a clear message**. Instead it crashes the whole test binary with a nil pointer dereference.",
        "Fix `testParseAddr` (not `ParseAddr`). The grader runs it against the real `ParseAddr` and against a broken parser that always returns an error.",
      ),
      starter: `package main

import (
	"errors"
	"fmt"
	"strconv"
	"strings"
	"testing"
)

type Addr struct {
	Host string
	Port int
}

// ParseAddr parses "host:port".
func ParseAddr(s string) (*Addr, error) {
	host, port, ok := strings.Cut(s, ":")
	if !ok || host == "" {
		return nil, errors.New("want host:port")
	}
	n, err := strconv.Atoi(port)
	if err != nil {
		return nil, fmt.Errorf("bad port: %w", err)
	}
	return &Addr{Host: host, Port: n}, nil
}

func testParseAddr(t *testing.T, parse func(string) (*Addr, error)) {
	a, err := parse("db:5432")
	if err != nil {
		t.Errorf("parse(%q) error: %v", "db:5432", err)
	}
	if a.Host != "db" {
		t.Errorf("Host = %q, want %q", a.Host, "db")
	}
	if a.Port != 5432 {
		t.Errorf("Port = %d, want 5432", a.Port)
	}
}

func main() {
	a, err := ParseAddr("db:5432")
	fmt.Println(a.Host, a.Port, err)
}`,
      solution: `package main

import (
	"errors"
	"fmt"
	"strconv"
	"strings"
	"testing"
)

type Addr struct {
	Host string
	Port int
}

// ParseAddr parses "host:port".
func ParseAddr(s string) (*Addr, error) {
	host, port, ok := strings.Cut(s, ":")
	if !ok || host == "" {
		return nil, errors.New("want host:port")
	}
	n, err := strconv.Atoi(port)
	if err != nil {
		return nil, fmt.Errorf("bad port: %w", err)
	}
	return &Addr{Host: host, Port: n}, nil
}

func testParseAddr(t *testing.T, parse func(string) (*Addr, error)) {
	a, err := parse("db:5432")
	if err != nil {
		t.Fatalf("parse(%q) error: %v", "db:5432", err)
	}
	if a.Host != "db" {
		t.Errorf("Host = %q, want %q", a.Host, "db")
	}
	if a.Port != 5432 {
		t.Errorf("Port = %d, want 5432", a.Port)
	}
}

func main() {
	a, err := ParseAddr("db:5432")
	fmt.Println(a.Host, a.Port, err)
}`,
      hints: [
        "Run the tests and read the panic: which line dereferences a nil pointer, and why is the pointer nil?",
        "After an error, `a` is nil. Should the test keep going at that point?",
        "One word changes: `t.Errorf` → `t.Fatalf` on the error check.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"errors"
	"os"
	"testing"
)

${goPasses}

func TestYourTestPassesOnParseAddr(t *testing.T) {
	testParseAddr(t, ParseAddr)
}

func TestYourTestFailsCleanlyOnError(t *testing.T) {
	broken := func(string) (*Addr, error) { return nil, errors.New("broken parser") }
	if passes(func(t *testing.T) { testParseAddr(t, broken) }) {
		t.Error("your test passes against a parser that always fails")
	}
}`,
      },
      expectedOutputDescription: 'Both grader tests pass, with no panic.',
    },
  ],
  summary: [
    'Tests are TestXxx(t *testing.T) functions in _test.go files; go test builds and runs them.',
    't.Error records a failure and continues; t.Fatal records it and stops the current test.',
    't.Run creates named subtests with their own *testing.T; -run selects them with a/b patterns.',
    'Write failure messages as F(input) = got, want expected, and use t.Helper in assertion helpers.',
    'Use package x_test for black-box tests of the exported API.',
  ],
  furtherReading: [
    { title: 'Package testing', url: 'https://pkg.go.dev/testing', kind: 'package' },
    { title: 'Add a test (Go tutorial)', url: 'https://go.dev/doc/tutorial/add-a-test', kind: 'tutorial' },
    { title: 'go test flags (cmd/go: Testing flags)', url: 'https://pkg.go.dev/cmd/go#hdr-Testing_flags', kind: 'official' },
    { title: 'Go Code Review Comments: Useful Test Failures', url: 'https://go.dev/wiki/CodeReviewComments#useful-test-failures', kind: 'official' },
    { title: 'Using Subtests and Sub-benchmarks', url: 'https://go.dev/blog/subtests', kind: 'blog' },
  ],
  glossary: ['go-test', 'subtest', 'test-helper', 'table-driven-test', 'go-vet'],
  thinking: {
    model:
      'A test is a tiny program that states a fact about your code and shouts when the fact stops being true. Its failure message is a bug report written in advance, so it should tell a stranger what was called, what came back and what was expected, without opening the test file.',
    questions: [
      'What behaviour am I pinning down, in one sentence?',
      'If this check fails, can the rest of the test still run meaningfully (Error) or not (Fatal)?',
      'Will the failure message show the input, the result and the expectation?',
      'Am I testing through the exported API (`package x_test`) or poking at internals?',
      'Can I run just this case quickly with `-run`?',
    ],
    approach: [
      'Name the test after the behaviour: `TestClamp`, with subtests for each situation.',
      'Arrange inputs, call the function once, then compare got with want.',
      'Use `t.Fatalf` when later lines depend on the result (a nil error, a non-nil value); `t.Errorf` otherwise.',
      'Format failures as `F(input) = got, want want`, and mark assertion helpers with `t.Helper()`.',
      'Run `go test -run TestName/subtest -v` while iterating, then the whole package with `-race`.',
    ],
    rulesOfThumb: [
      'Check errors with `t.Fatal` before touching a result that may be nil.',
      'Call `t.Fatal` only from the test goroutine; from other goroutines report with `t.Error` and return.',
      'Prefer black-box tests in `package x_test`; drop to in-package tests only for internals worth checking alone.',
      'Watch a new test fail once (break the code on purpose) so you know it can fail.',
    ],
    misconceptions: [
      {
        myth: '`t.Error` stops the test.',
        reality: 'It records the failure and keeps going; `t.Fatal` is the one that stops the current test (by calling `runtime.Goexit`).',
      },
    ],
    models: ['short-feedback-loops', 'predict-then-check', 'explain-it-simply'],
  },
}
