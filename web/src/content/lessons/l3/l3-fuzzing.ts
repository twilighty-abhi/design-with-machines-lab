import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l3d.ts'

export const lesson: Lesson = {
  id: 'l3-fuzzing',
  moduleId: 'l3-m26-fuzzing',
  title: 'Fuzz testing',
  minutes: 14,
  objectives: [
    'Write a fuzz test with `f.Add` seeds and an `f.Fuzz` target',
    'Choose properties that hold for any input: round trips, invariants, no panics, agreement with a reference',
    'Run the fuzzer with `go test -fuzz` and `-fuzztime`, and read its output',
    'Turn a failing input in `testdata/fuzz` into a permanent regression test',
    'Know what plain `go test` does with fuzz tests and which argument types are supported',
  ],
  skills: ['testing'],
  intro: md(
    "Table tests check the inputs you thought of. **Fuzzing** checks the ones you didn't: the tool generates thousands of inputs per second, mutating the interesting ones, and reports any input that makes your test fail or panic. Go has had native, coverage-guided fuzzing in `go test` since Go 1.18.",
    "A fuzz test is a function `FuzzXxx(f *testing.F)` in a `_test.go` file. You give it a few **seed** inputs with `f.Add`, then a **fuzz target** with `f.Fuzz(func(t *testing.T, ...))` that checks a property for whatever input it receives. Because you can't know the expected output of a random input, the property is a rule that must always hold: *decoding what I encoded gives back the original*, *the output is sorted*, *this never panics*.",
    "Fuzzing finds parser crashes, encoding bugs and security problems (out-of-range indexes, unbounded allocations) that example-based tests miss. Parsers, decoders, and anything that handles untrusted input are the best candidates.",
  ),
  analogy: md(
    "Unit tests are a checklist an inspector walks through. Fuzzing is a crash-test lab that keeps throwing slightly different cars at the wall, and keeps the variations that dented something new. You don't tell it what the dents should look like; you tell it the rule (\"the passenger cell must not collapse\") and it hunts for a car that breaks the rule.",
  ),
  internals: md(
    "### What the testing package and go command document",
    "- **Plain `go test`** runs every fuzz test as an ordinary test over its **seed corpus**: the `f.Add` values plus the files in `testdata/fuzz/FuzzXxx/`. Each seed is a subtest (`FuzzXxx/seed#0`, or the file name). No random inputs are generated, so CI stays fast and deterministic.\n- **`go test -fuzz=Regexp`** also generates new inputs. The regexp must match exactly one fuzz test, and the package argument exactly one package. It runs until a failure, until `-fuzztime` elapses (a duration such as `30s`, or `1000x` iterations), or until interrupted.\n- When an input fails, the fuzzer **minimises** it (default up to `-fuzzminimizetime=60s`), writes it to `testdata/fuzz/FuzzXxx/<hash>`, and exits with the failure. From then on, plain `go test` runs that file as a seed.\n- Fuzz arguments may only be `[]byte`, `string`, `bool`, `byte`, `rune`, `float32`, `float64`, `int`, `int8`, `int16`, `int32`, `int64`, `uint`, `uint8`, `uint16`, `uint32`, `uint64`. Each `f.Add` call must pass values of exactly the types the target takes, in order (`go vet` checks this).\n- The target must not call `*F` methods (except `f.Failed` and `f.Name`), should be fast and deterministic, and must not keep or modify its arguments.",
    "### gc implementation details",
    "- The coordinator process starts workers (one per `GOMAXPROCS` by default; `-parallel` changes it) and sends them inputs. Inputs that reach new code are kept as **interesting** and mutated further. Coverage guidance needs compiler instrumentation, which is currently available on amd64, arm64 and loong64 (other platforms fuzz without coverage guidance).\n- The generated corpus (everything interesting, not just failures) lives in the build cache under `$GOCACHE/fuzz`, so later fuzzing runs resume from it; `go clean -fuzzcache` removes it. Only failing inputs go to `testdata/`, which you commit.\n- Corpus files are plain text: a `go test fuzz v1` header line, then one Go-syntax value per argument, e.g. `string(\"0\")`.",
  ),
  deepDive: md(
    "### Good properties",
    "- **Round trip:** `Decode(Encode(x)) == x`, `Parse(Format(v)) == v`.\n- **Invariants:** the output of `Sort` is sorted and has the same length; a sanitised string contains no `<`.\n- **Differential:** a fast implementation agrees with a simple, obviously correct one (or with the standard library).\n- **No crash:** just call the function. Any panic fails the target, which alone finds many parser bugs.\n- **Skip invalid input:** if the property only applies to valid input, return early (`if !utf8.ValidString(s) { t.Skip() }` or just `return`), rather than writing a weaker property.",
    "### Several arguments",
    fence(`func FuzzClamp(f *testing.F) {
	f.Add(5, 0, 10)
	f.Fuzz(func(t *testing.T, v, lo, hi int) {
		if lo > hi {
			return // precondition not met
		}
		got := Clamp(v, lo, hi)
		if got < lo || got > hi {
			t.Errorf("Clamp(%d, %d, %d) = %d", v, lo, hi, got)
		}
	})
}`),
    "### How long to fuzz",
    "Locally, a few minutes after changing a parser. Continuous fuzzing for long periods is what services such as OSS-Fuzz do for open-source projects. In CI, the plain `go test` seed run is the regression guard.",
  ),
  example: {
    runnable: false,
    notRunnableReason: 'This is a _test.go file. Fuzzing (`go test -fuzz`) runs for a long time with many worker processes, which the playground does not do. The outputs shown were recorded with Go 1.27.5 on one machine.',
    filename: 'rle_test.go',
    code: `package rle

import "testing"

func FuzzRoundTrip(f *testing.F) {
	f.Add("")
	f.Add("aaab")
	f.Add("héllo")
	f.Fuzz(func(t *testing.T, s string) {
		enc := Encode(s)
		got, err := Decode(enc)
		if err != nil {
			t.Fatalf("Decode(%q): %v", enc, err)
		}
		if got != s {
			t.Errorf("round trip of %q: encoded %q, decoded %q", s, enc, got)
		}
	})
}`,
  },
  walkthrough: [
    { lines: [1, 5], text: md(
      "Package `rle` has a run-length encoder: `Encode(\"aaab\")` returns `\"3a1b\"`, and `Decode` reads digits as a count and the next rune as the character to repeat. The fuzz test lives next to it in `rle_test.go` and takes a `*testing.F`.",
    ) },
    { lines: [6, 8], text: "Seeds: the empty string, a normal run, and non-ASCII text. They document the shapes of input we expect and give the fuzzer a starting point to mutate." },
    { lines: [9, 18], text: md(
      "The target receives one `string` per call (the types after `*testing.T` define the inputs). The property is a round trip: no error, and the decoded value equals the input. It uses `t`, never `f`. Under plain `go test -v`, only the seeds run (**recorded**):",
      fence(`=== RUN   FuzzRoundTrip
=== RUN   FuzzRoundTrip/seed#0
=== RUN   FuzzRoundTrip/seed#1
=== RUN   FuzzRoundTrip/seed#2
--- PASS: FuzzRoundTrip (0.00s)
    --- PASS: FuzzRoundTrip/seed#0 (0.00s)
    --- PASS: FuzzRoundTrip/seed#1 (0.00s)
    --- PASS: FuzzRoundTrip/seed#2 (0.00s)
PASS`, 'text'),
    ) },
    { lines: [5, 19], text: md(
      "Now fuzz for up to 30 seconds. It took about half a second to break (**recorded**):",
      fence(`$ go test -fuzz=FuzzRoundTrip -fuzztime=30s
fuzz: elapsed: 0s, gathering baseline coverage: 0/3 completed
fuzz: elapsed: 0s, gathering baseline coverage: 3/3 completed, now fuzzing with 16 workers
fuzz: minimizing 33-byte failing input file
fuzz: elapsed: 1s, minimizing
--- FAIL: FuzzRoundTrip (0.55s)
    --- FAIL: FuzzRoundTrip (0.00s)
        rle_test.go:16: round trip of "0": encoded "10", decoded ""

    Failing input written to testdata/fuzz/FuzzRoundTrip/771e938e4458e983
    To re-run:
    go test -run=FuzzRoundTrip/771e938e4458e983
FAIL`, 'text'),
      "Input `\"0\"` encodes to `\"10\"` (one `0`), and `Decode` reads `10` as a count with no character after it. The format is ambiguous whenever the data contains digits: a real design bug that none of the seeds hinted at. The fuzzer found a 33-byte input and minimised it to one byte.",
    ) },
    { lines: [1, 19], text: md(
      "The saved file is the regression test:",
      fence(`$ cat testdata/fuzz/FuzzRoundTrip/771e938e4458e983
go test fuzz v1
string("0")`, 'text'),
      "Commit it. Plain `go test` now runs it as `FuzzRoundTrip/771e938e4458e983` and fails until `Encode`/`Decode` are fixed (for example by escaping digits), then guards against the bug coming back.",
    ) },
  ],
  mistakes: [
    {
      title: 'Asserting a specific output for random input',
      wrong: `f.Fuzz(func(t *testing.T, s string) {
	if Encode(s) != "3a1b" {
		t.Errorf("unexpected encoding")
	}
})`,
      right: `f.Fuzz(func(t *testing.T, s string) {
	got, err := Decode(Encode(s))
	if err != nil || got != s {
		t.Errorf("round trip of %q failed: %q, %v", s, got, err)
	}
})`,
      explanation: "The target runs on inputs you don't know in advance, so it can only check properties that hold for **every** input. Keep exact expected outputs in table tests.",
    },
    {
      title: 'Using f instead of t inside the target',
      wrong: `f.Fuzz(func(t *testing.T, s string) {
	if _, err := Parse(s); err != nil {
		f.Errorf("Parse: %v", err)
	}
})`,
      right: `f.Fuzz(func(t *testing.T, s string) {
	if _, err := Parse(s); err != nil {
		t.Errorf("Parse: %v", err)
	}
})`,
      explanation: "The docs forbid calling `*F` methods (other than `Failed` and `Name`) in the target. Some of them panic, e.g. `testing: f.Fail was called inside the fuzz target, use t.Fail instead`; others attribute the failure to the wrong test. Each call gets its own `*testing.T`: use it.",
    },
    {
      title: 'Seeds of the wrong type',
      wrong: `f.Add(5)
f.Fuzz(func(t *testing.T, s string) { /* ... */ })`,
      right: `f.Add("5")
f.Fuzz(func(t *testing.T, s string) { /* ... */ })`,
      explanation: md(
        "Every `f.Add` must match the target's parameter types exactly; there is no conversion. `go test` runs vet first and stops (recorded):",
        fence(`./bad_test.go:6:8: mismatched type in call to (*testing.F).Add: int, fuzz target expects string`, 'text'),
      ),
    },
    {
      title: 'Fuzzing more than one package or target at once',
      wrong: `$ go test -fuzz=. ./...
cannot use -fuzz flag with multiple packages`,
      right: `$ go test -fuzz=FuzzRoundTrip ./rle`,
      explanation: "`-fuzz` must select exactly one package and exactly one fuzz test in it. Run separate commands (or separate CI jobs) per target.",
    },
  ],
  bestPractices: [
    "Fuzz code that parses or decodes untrusted input, and code with an obvious round-trip or reference implementation.",
    "Seed with realistic and edge-case inputs: empty, ASCII, non-ASCII, the special characters of your format. In CI, the seeds are all that runs.",
    "Write properties, not expected outputs: round trip, invariants, agreement with a simple reference, no panic.",
    "Commit `testdata/fuzz/FuzzXxx/*` files the fuzzer writes: they are your regression tests.",
    "Keep targets fast and deterministic, with no shared mutable state between calls.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'A package has `FuzzRoundTrip`. What does plain `go test` (no `-fuzz` flag) do with it?',
      options: [
        'Skips it entirely',
        'Fuzzes it for the default -fuzztime',
        'Runs the target once for each seed: the f.Add values and the files in testdata/fuzz/FuzzRoundTrip',
        'Only checks that it compiles',
      ],
      answer: 2,
      explanation: "Without `-fuzz`, a fuzz test is a table test over its seed corpus. That's why good seeds matter and why committed failure files act as regression tests.",
    },
    {
      kind: 'mcq',
      prompt: 'Which of these cannot be a parameter of a fuzz target?',
      options: ['[]byte', 'rune', 'float64', '[]string'],
      answer: 3,
      explanation: "Only `[]byte`, `string`, `bool` and the numeric basic types are supported. To fuzz structured input, fuzz a `string` or `[]byte` and parse it (or split it) inside the target.",
    },
    {
      kind: 'findbug',
      prompt: 'This fuzz test fails to build. Click the line at fault.',
      code: `func FuzzParseAge(f *testing.F) {
	f.Add("42")
	f.Add(7)
	f.Fuzz(func(t *testing.T, s string) {
		age, err := ParseAge(s)
		if err == nil && (age < 0 || age > 150) {
			t.Errorf("ParseAge(%q) = %d", s, age)
		}
	})
}`,
      bugLines: [3],
      explanation: "`f.Add(7)` adds an `int`, but the target takes a `string`. vet reports `mismatched type in call to (*testing.F).Add: int, fuzz target expects string`. Use `f.Add(\"7\")`.",
    },
    {
      kind: 'mcq',
      prompt: 'Fuzz targets can\'t take `[]int`, so to fuzz your `SortInts([]int)` you take a `[]byte` and turn each byte into an int. Which property is best?',
      options: [
        'The result equals []int{1, 2, 3}',
        'The result equals a copy of the input sorted with slices.Sort (a reference implementation)',
        'The function returns in under 1 ms',
        'The result has the same first element as the input',
      ],
      answer: 1,
      explanation: "A differential check against a trusted reference (here the standard library) catches both unsorted output and lost or duplicated elements. Timing checks are flaky, and fixed expected outputs can't work for random input.",
    },
  ],
  exercises: [
    {
      id: 'l3-fuzzing-ex1',
      title: 'Seeds and a property that catch real bugs',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "`Escape` and `Unescape` let any string sit inside a comma-separated line: a backslash becomes `\\\\` and a comma becomes `\\,`. Complete `fuzzEscape`, the body of a fuzz test (the grader calls it from `FuzzEscape(f)` with the real functions):",
        "1. In the target, escape `s`, unescape the result, and fail if `unescape` returns an error or the result differs from `s`.\n2. Add seeds with `f.Add` so the **seed run alone** catches bugs: the grader re-runs your fuzz test against three broken implementations, without the fuzzing engine (just like plain `go test` in CI), and each must fail.",
        "The broken versions are realistic: one forgets to escape something, one mishandles non-ASCII text, one mishandles what follows a comma. Your fuzz test must still pass on the real functions.",
      ),
      starter: `package main

import (
	"fmt"
	"strings"
	"testing"
)

// Escape makes s safe to put in a comma-separated line:
// a backslash becomes \\\\ and a comma becomes \\,.
func Escape(s string) string {
	var b strings.Builder
	for i := 0; i < len(s); i++ {
		if s[i] == '\\\\' || s[i] == ',' {
			b.WriteByte('\\\\')
		}
		b.WriteByte(s[i])
	}
	return b.String()
}

// Unescape reverses Escape.
func Unescape(s string) (string, error) {
	var b strings.Builder
	for i := 0; i < len(s); i++ {
		if s[i] != '\\\\' {
			b.WriteByte(s[i])
			continue
		}
		i++
		if i == len(s) || (s[i] != '\\\\' && s[i] != ',') {
			return "", fmt.Errorf("bad escape at byte %d", i-1)
		}
		b.WriteByte(s[i])
	}
	return b.String(), nil
}

// fuzzEscape is the body of a fuzz test for an escape/unescape pair.
func fuzzEscape(f *testing.F, escape func(string) string, unescape func(string) (string, error)) {
	f.Add("hello")
	f.Fuzz(func(t *testing.T, s string) {
		// TODO: escape s, unescape the result, and fail the test if
		// unescape returns an error or the result differs from s.
	})
}

func main() {
	e := Escape(\`a,b\\c\`)
	u, err := Unescape(e)
	fmt.Println(e, u, err)
}`,
      solution: `package main

import (
	"fmt"
	"strings"
	"testing"
)

// Escape makes s safe to put in a comma-separated line:
// a backslash becomes \\\\ and a comma becomes \\,.
func Escape(s string) string {
	var b strings.Builder
	for i := 0; i < len(s); i++ {
		if s[i] == '\\\\' || s[i] == ',' {
			b.WriteByte('\\\\')
		}
		b.WriteByte(s[i])
	}
	return b.String()
}

// Unescape reverses Escape.
func Unescape(s string) (string, error) {
	var b strings.Builder
	for i := 0; i < len(s); i++ {
		if s[i] != '\\\\' {
			b.WriteByte(s[i])
			continue
		}
		i++
		if i == len(s) || (s[i] != '\\\\' && s[i] != ',') {
			return "", fmt.Errorf("bad escape at byte %d", i-1)
		}
		b.WriteByte(s[i])
	}
	return b.String(), nil
}

// fuzzEscape is the body of a fuzz test for an escape/unescape pair.
func fuzzEscape(f *testing.F, escape func(string) string, unescape func(string) (string, error)) {
	for _, seed := range []string{"", "hello", "a,b", "back\\\\slash", "héllo, wörld"} {
		f.Add(seed)
	}
	f.Fuzz(func(t *testing.T, s string) {
		esc := escape(s)
		got, err := unescape(esc)
		if err != nil {
			t.Fatalf("unescape(%q): %v", esc, err)
		}
		if got != s {
			t.Errorf("round trip of %q: escaped %q, unescaped %q", s, esc, got)
		}
	})
}

func main() {
	e := Escape(\`a,b\\c\`)
	u, err := Unescape(e)
	fmt.Println(e, u, err)
}`,
      hints: [
        "The property: `esc := escape(s)`, then `got, err := unescape(esc)`; call `t.Fatalf` on error and `t.Errorf` if `got != s`. Use the `escape` and `unescape` parameters, not `Escape` and `Unescape` directly.",
        "A seed only catches a bug if it contains the characters the bug mishandles: think backslash, comma, and a multi-byte character such as `é`.",
        "Position matters: a bug that drops the character *after* a comma is invisible if the comma is the last character. `\"a,b\"` works; `\",\"` doesn't.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"errors"
	"os"
	"os/exec"
	"strings"
	"testing"
)

// FuzzEscape runs your fuzz target on the real functions. Under plain
// go test only the seed corpus runs: each seed is a subtest.
func FuzzEscape(f *testing.F) {
	fuzzEscape(f, Escape, Unescape)
}

// Broken implementations that your seeds and property must catch.
var mutants = []struct {
	name, bug string
	escape    func(string) string
	unescape  func(string) (string, error)
}{
	{
		name:     "no-backslash-escape",
		bug:      "Escape forgets to escape backslashes",
		escape:   func(s string) string { return strings.ReplaceAll(s, ",", "\\\\,") },
		unescape: Unescape,
	},
	{
		name:   "rune-per-byte",
		bug:    "Unescape turns each byte into a rune, breaking non-ASCII text",
		escape: Escape,
		unescape: func(s string) (string, error) {
			u, err := Unescape(s)
			var b strings.Builder
			for i := 0; i < len(u); i++ {
				b.WriteRune(rune(u[i]))
			}
			return b.String(), err
		},
	},
	{
		name:   "skip-after-comma",
		bug:    "Unescape drops the character after a comma",
		escape: Escape,
		unescape: func(s string) (string, error) {
			u, err := Unescape(s)
			var b strings.Builder
			for i := 0; i < len(u); i++ {
				b.WriteByte(u[i])
				if u[i] == ',' {
					i++
				}
			}
			return b.String(), err
		},
	},
}

// FuzzMutantChild only does something in a child process started by
// TestSeedsCatchBugs; in the normal run it is skipped.
func FuzzMutantChild(f *testing.F) {
	name := os.Getenv("FUZZ_MUTANT")
	for _, m := range mutants {
		if m.name == name {
			fuzzEscape(f, m.escape, m.unescape)
			return
		}
	}
	f.Skip("runs only in the grader's child process")
}

// TestSeedsCatchBugs re-runs this test binary once per broken
// implementation. Each run must fail.
func TestSeedsCatchBugs(t *testing.T) {
	for _, m := range mutants {
		cmd := exec.Command(os.Args[0], "-test.run=^FuzzMutantChild$")
		cmd.Env = append(os.Environ(), "FUZZ_MUTANT="+m.name)
		err := cmd.Run()
		var exit *exec.ExitError
		switch {
		case err == nil:
			t.Errorf("your fuzz target passes when %s: add a seed (and a check) that catches it", m.bug)
		case !errors.As(err, &exit):
			t.Fatalf("could not start the child test process: %v", err)
		}
	}
}`,
      },
      expectedOutputDescription: '`FuzzEscape` passes on its seeds and `TestSeedsCatchBugs` passes: your fuzz test fails against all three broken implementations. `FuzzMutantChild` is reported as skipped; it only runs inside the grader\'s child processes.',
    },
  ],
  summary: [
    'A fuzz test is `FuzzXxx(f *testing.F)`: seeds with `f.Add`, then `f.Fuzz(func(t *testing.T, args...))` checking a property.',
    'Plain `go test` runs only the seed corpus (f.Add values and testdata/fuzz files); `go test -fuzz=FuzzXxx -fuzztime=30s` generates new inputs.',
    'Failures are minimised and saved to testdata/fuzz/FuzzXxx/; commit them as regression tests.',
    'Properties must hold for every input: round trips, invariants, differential checks against a reference, no panics.',
    'Arguments are limited to []byte, string, bool and numeric basic types; seeds must match them exactly.',
  ],
  furtherReading: [
    { title: 'Go Fuzzing (go.dev/doc/security/fuzz)', url: 'https://go.dev/doc/security/fuzz/', kind: 'official' },
    { title: 'Tutorial: Getting started with fuzzing', url: 'https://go.dev/doc/tutorial/fuzz', kind: 'tutorial' },
    { title: 'testing package: Fuzzing', url: 'https://pkg.go.dev/testing#hdr-Fuzzing', kind: 'package' },
    { title: 'go command: Testing flags (-fuzz, -fuzztime, -fuzzminimizetime)', url: 'https://pkg.go.dev/cmd/go#hdr-Testing_flags', kind: 'official' },
  ],
  glossary: ['fuzzing', 'go-test', 'testdata', 'subtest'],
  thinking: {
    model:
      'A fuzzer is a tireless, mischievous tester that invents inputs you would never think of. It cannot know the right answer for a random input, so you give it a **property** that must hold for every input ("decode(encode(x)) == x", "never panics"), and it hunts for a counterexample.',
    questions: [
      'What must be true for every possible input, not just the ones I can list?',
      'Is there a round trip, an invariant, or a reference implementation to compare against?',
      'Which seeds represent the interesting shapes of real input?',
      'Does this code parse untrusted input, where a crash would be a security bug?',
      'Do the target\'s argument types fit what the fuzzer supports?',
    ],
    approach: [
      'Pick a property first: round trip, invariant, agreement with a simple reference, or "no panic, no hang".',
      'Seed the corpus with `f.Add` values covering normal, edge and previously buggy inputs.',
      'Write the target with `t`, rejecting inputs that are out of scope with `t.Skip` rather than failing.',
      'Run `go test -fuzz=FuzzName -fuzztime=30s` locally or in a scheduled job.',
      'Commit any failing input saved under `testdata/fuzz/`, fix the bug, and keep it as a regression test.',
    ],
    rulesOfThumb: [
      'Fuzz parsers, decoders and anything that reads untrusted bytes first; they gain the most.',
      'Plain `go test` runs only the seed corpus, so it is cheap enough for every CI run; long fuzzing belongs in a separate job.',
      'Bound input size inside the target if large inputs would only find slowness, not bugs.',
    ],
    misconceptions: [
      {
        myth: 'Fuzzing needs me to predict the expected output for each input.',
        reality: 'It needs a property that relates input to output. Asserting a fixed output for random input just fails immediately.',
      },
    ],
    models: ['think-like-an-attacker', 'invariants-first', 'what-if-it-fails'],
  },
}
