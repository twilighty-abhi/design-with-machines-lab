import type { Lesson } from '../../../types/content.ts'
import { fence, goPasses, md } from './md-l3d.ts'

const gradeFn = `// Grade turns a score from 0 to 100 into a letter.
func Grade(score int) string {
	switch {
	case score >= 90:
		return "A"
	case score >= 75:
		return "B"
	case score >= 50:
		return "C"
	default:
		return "F"
	}
}`

export const lesson: Lesson = {
  id: 'l3-testing-coverage-examples',
  moduleId: 'l3-m22-testing',
  title: 'Coverage and testable examples',
  minutes: 12,
  objectives: [
    'Measure statement coverage with go test -cover and inspect it per function and per line',
    'Explain what coverage proves (a line ran) and what it does not (that its result was checked)',
    'Write Example functions whose // Output: comment is verified by go test',
    'Name examples so that pkg.go.dev attaches them to the right package, function or method',
  ],
  skills: ['testing'],
  intro: md(
    "Two tools sit next to ordinary tests. **Coverage** tells you which statements your tests executed, so you can find code that no test reaches. **Examples** are functions named `ExampleXxx` that print something and declare the expected output in a comment; `go test` runs them and compares, and `go doc` and pkg.go.dev show them as documentation.",
    "Both exist to close a gap. Coverage closes the gap between \"we have tests\" and \"we have tests for *this branch*\". Examples close the gap between documentation and code: a usage sample that is compiled and checked on every test run cannot silently go stale.",
    "The code under test in this lesson:",
    fence(gradeFn),
  ),
  analogy: md(
    "Coverage is the GPS trace of a delivery driver: it proves the van drove down every street, not that each parcel reached the right door. An example is a recipe card with a photo of the finished dish, where the kitchen re-cooks the recipe every night and complains if the result no longer matches the photo.",
  ),
  internals: md(
    "### How coverage is measured (gc toolchain)",
    "With `-cover`, `go test` rewrites the package's source before compiling it: each basic block (a straight run of statements) gets a counter that is set or incremented when it executes. When the test binary exits, the counters are written out and summarised. The mode decides what a counter holds: `set` (did it run? the default), `count` (how many times), or `atomic` (count, safe for concurrent tests; the default with `-race`).",
    "Recorded with Go 1.27.5, running only the `Test` functions (`-run '^Test'`) for a package whose tests check `Grade(95)` and `Grade(10)`:",
    fence(`$ go test -run '^Test' -coverprofile=c.out .
ok  	example.com/stats	0.017s	coverage: 72.7% of statements
$ go tool cover -func=c.out
example.com/stats/stats.go:10:	Mean		83.3%
example.com/stats/stats.go:22:	Grade		60.0%
total:				(statements)	72.7%`, 'text'),
    "`Grade` is at 60% because the `B` and `C` returns never ran. `go tool cover -html=c.out` opens the source with covered lines in green and missed lines in red. Each line of the profile is `file:startLine.col,endLine.col statements count`, for example `example.com/stats/stats.go:12.3,13.1 1 0` (a one-statement block that ran 0 times).",
    "### How examples run (documented in package testing)",
    "- An example is `func ExampleXxx()` with no parameters and no results, in a `_test.go` file.\n- If its body ends with a `// Output:` comment, `go test` runs it, captures standard output, and compares it with the comment (leading and trailing space ignored). `// Unordered output:` compares the lines in any order.\n- An example **without** an output comment is compiled but not run.\n- Names attach examples to identifiers: `Example` (package), `ExampleMean` (function `Mean`), `ExampleStack_Push` (method `Push` on `Stack`); a suffix starting with a lowercase letter adds variants, as in `ExampleMean_empty`.",
  ),
  deepDive: md(
    "### Coverage is necessary, not sufficient",
    "A test that calls `Grade(80)` and checks nothing reaches the `B` line, so coverage counts it. And a test with 100% coverage can still miss the classic off-by-one: `score > 90` instead of `score >= 90` only shows up if some test uses exactly 90. That is why the exercise below grades your tests by **mutation**: it runs them against deliberately broken versions of `Grade`, and good tests must fail on each. Mutation testing asks the question coverage cannot: would my tests notice if this line were wrong?",
    "### Coverage across packages and binaries",
    "`-coverpkg=./...` also counts statements in other packages exercised by the tests (useful for integration tests in a separate package). Since Go 1.20, `go build -cover` produces an instrumented *program* that writes coverage data to the directory in `GOCOVERDIR` when it exits, so end-to-end runs can be measured too; `go tool covdata` merges and converts that data.",
    "### Good uses for examples",
    "Show the most common call of each important function, with realistic inputs and the printed result. Keep them short and deterministic: map iteration order, times and pointers in the output make examples fail randomly.",
  ),
  example: {
    runnable: false,
    filename: 'example_test.go',
    notRunnableReason: 'Example functions live in a _test.go file and are run by `go test`, not `go run`. The results shown in the walkthrough were recorded with Go 1.27.5.',
    code: `package stats_test

import (
	"fmt"

	"example.com/stats"
)

func ExampleMean() {
	m, err := stats.Mean([]float64{2, 4, 9})
	fmt.Println(m, err)
	// Output: 5 <nil>
}

func ExampleGrade() {
	for _, s := range []int{95, 80, 50, 12} {
		fmt.Print(stats.Grade(s), " ")
	}
	fmt.Println()
	// Output: A B C F
}`,
  },
  walkthrough: [
    { lines: [1, 7], text: "Examples usually live in the black-box package `stats_test`, so they call `stats.Mean` exactly as a reader of the docs would." },
    { lines: [9, 13], text: "`ExampleMean` is attached to `Mean` in the generated documentation. The `// Output:` comment makes it a test: `go test -v` lists `=== RUN   ExampleMean` and `--- PASS: ExampleMean`." },
    { lines: [15, 21], text: "The comparison ignores leading and trailing spaces, so the trailing `\" \"` before the newline doesn't matter. Running the examples also counts toward coverage: with them included, `Grade` reaches 100%." },
    { lines: [21, 21], text: "If the output drifts, the example fails like a test. Recorded after changing the comment to `A B C D`:\n\n```text\n--- FAIL: ExampleGrade (0.00s)\ngot:\nA B C F\nwant:\nA B C D\nFAIL\n```" },
  ],
  mistakes: [
    {
      title: 'Treating a coverage percentage as proof of correctness',
      wrong: `func TestGrade(t *testing.T) {
	for _, s := range []int{95, 80, 60, 10} {
		Grade(s) // every branch runs: 100% coverage
	}
}`,
      right: `func TestGrade(t *testing.T) {
	if got := Grade(90); got != "A" {
		t.Errorf("Grade(90) = %q, want %q", got, "A")
	}
	// ...one check per branch and per boundary
}`,
      explanation: "Coverage only records that statements ran. The first test reports 100% for `Grade` and catches nothing. Check results, and include boundary values (90, 89, 75, 74, 50, 49) where off-by-one bugs hide.",
    },
    {
      title: 'An example without an output comment',
      wrong: `func ExampleGrade() {
	fmt.Println(stats.Grade(95))
}`,
      right: `func ExampleGrade() {
	fmt.Println(stats.Grade(95))
	// Output: A
}`,
      explanation: "Without `// Output:` the example is compiled but never run, so it can show wrong results forever. Add the comment unless the output is genuinely nondeterministic.",
    },
    {
      title: 'Printing map contents in an example',
      wrong: `func ExampleCounts() {
	for word, n := range stats.Counts([]string{"a", "b", "a"}) {
		fmt.Println(word, n)
	}
	// Output:
	// a 2
	// b 1
}`,
      right: `func ExampleCounts() {
	c := stats.Counts([]string{"a", "b", "a"})
	fmt.Println(c["a"], c["b"])
	// Output: 2 1
}`,
      explanation: "Ranging over a map visits keys in an unspecified order that changes between runs, so this example fails at random. (Printing the whole map with `fmt.Println(m)` is safe, because `fmt` sorts map keys; times and pointers are not.) Print specific values, sort the keys first, or use `// Unordered output:` when only the line order varies.",
    },
  ],
  bestPractices: [
    "Look at `go tool cover -html` for the lines that are red, then decide if they deserve a test; don't chase a number.",
    "Test the boundaries of every condition, not just one value per branch.",
    "Write an example for every important exported function, with a `// Output:` comment.",
    "Put examples in `package x_test` so they show real client code.",
    "Use `-coverpkg` when integration tests in one package exercise code in others.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'A test calls `Grade(80)` but never checks the result. What does it do to coverage and to bug detection?',
      options: [
        'Raises coverage for the B branch; catches no bug in it',
        'No change to coverage, because results are not checked',
        'Raises coverage and catches any bug in the B branch',
        'go test rejects tests that ignore results',
      ],
      answer: 0,
      explanation: "Coverage counts executed statements, regardless of assertions. Only a check like `if got != \"B\"` turns execution into a test.",
    },
    {
      kind: 'mcq',
      prompt: 'Which function is run by `go test` and compared against its expected output?',
      code: `func ExampleMean() {
	fmt.Println(stats.Mean(nil))
}

func ExampleGrade() {
	fmt.Println(stats.Grade(95))
	// Prints: A
}

func ExampleGrade_boundary() {
	fmt.Println(stats.Grade(90))
	// Output: A
}`,
      options: ['Only ExampleMean', 'ExampleGrade and ExampleGrade_boundary', 'Only ExampleGrade_boundary', 'All three'],
      answer: 2,
      explanation: "An example is run and checked only when its last comment starts with `Output:` (or `Unordered output:`). `ExampleMean` has no comment, and `// Prints: A` is just a comment. Both are compiled but not run.",
    },
    {
      kind: 'mcq',
      prompt: 'Which name attaches an example to the method `Push` of type `Stack`?',
      options: ['`ExamplePush`', '`ExampleStack.Push`', '`ExampleStack_Push`', '`Example_Stack_Push`'],
      answer: 2,
      explanation: "`ExampleT_M` documents method `M` on type `T`. A further suffix starting with a lowercase letter (`ExampleStack_Push_empty`) adds another variant.",
    },
    {
      kind: 'mcq',
      prompt: 'Your tests reach 100% statement coverage of `Grade`. Which bug can they still miss?',
      options: [
        'A missing `return` statement',
        '`score >= 90` changed to `score > 90`',
        'A compile error in `Grade`',
        'None: 100% coverage catches every bug in Grade',
      ],
      answer: 1,
      explanation: "With `> 90`, every line still runs for inputs like 95 and 80; only a test with exactly 90 notices the change. Coverage shows what ran, not which boundaries were checked.",
    },
  ],
  exercises: [
    {
      id: 'l3-testing-coverage-examples-ex1',
      title: 'Tests that cover every branch and boundary',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "Write `testGrade` so that it checks `grade` thoroughly. Running each branch once would give 100% coverage, but the grader is stricter: it runs your tests against four broken versions of `Grade` (a shifted boundary, a missing branch, and so on) and your tests must fail on every one, while passing on the real `Grade`.",
        "Report problems with `t.Errorf` and a `got`/`want` message. A table of `{score, want}` pairs and a loop keeps this short (the next lesson is all about that pattern).",
      ),
      starter: `package main

import (
	"fmt"
	"testing"
)

${gradeFn}

// testGrade checks grade. The grader calls it with Grade and with broken versions.
func testGrade(t *testing.T, grade func(int) string) {
	// TODO: check every branch, and the values on both sides of each boundary.
	if got := grade(95); got != "A" {
		t.Errorf("grade(95) = %q, want %q", got, "A")
	}
}

func main() {
	fmt.Println(Grade(95), Grade(80), Grade(60), Grade(10))
}`,
      solution: `package main

import (
	"fmt"
	"testing"
)

${gradeFn}

// testGrade checks grade. The grader calls it with Grade and with broken versions.
func testGrade(t *testing.T, grade func(int) string) {
	cases := []struct {
		score int
		want  string
	}{
		{100, "A"}, {90, "A"},
		{89, "B"}, {75, "B"},
		{74, "C"}, {50, "C"},
		{49, "F"}, {0, "F"},
	}
	for _, c := range cases {
		if got := grade(c.score); got != c.want {
			t.Errorf("grade(%d) = %q, want %q", c.score, got, c.want)
		}
	}
}

func main() {
	fmt.Println(Grade(95), Grade(80), Grade(60), Grade(10))
}`,
      hints: [
        "Each `case` has a boundary: 90, 75 and 50. Check the value at the boundary and the one just below it.",
        "Don't forget the `default` branch: at least one score below 50 must expect `\"F\"`.",
        "A slice of `struct{ score int; want string }` plus one loop covers all eight checks.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"os"
	"testing"
)

${goPasses}

func letter(score, a, b, c int) string {
	switch {
	case score >= a:
		return "A"
	case score >= b:
		return "B"
	case score >= c:
		return "C"
	default:
		return "F"
	}
}

func TestYourTestsPassOnGrade(t *testing.T) {
	testGrade(t, Grade)
}

func TestYourTestsCatchBugs(t *testing.T) {
	mutants := []struct {
		name  string
		grade func(int) string
	}{
		{"A needs more than 90", func(s int) string { return letter(s, 91, 75, 50) }},
		{"B starts at 76", func(s int) string { return letter(s, 90, 76, 50) }},
		{"C starts at 51", func(s int) string { return letter(s, 90, 75, 51) }},
		{"no F grade", func(s int) string { return letter(s, 90, 75, -1) }},
	}
	for _, m := range mutants {
		if passes(func(t *testing.T) { testGrade(t, m.grade) }) {
			t.Errorf("your tests pass against a broken Grade (%s); add a case that catches it", m.name)
		}
	}
}`,
      },
      expectedOutputDescription: 'Both grader tests pass: your tests accept `Grade` and reject all four broken versions.',
    },
  ],
  summary: [
    'go test -cover reports the share of statements executed; -coverprofile plus go tool cover -func / -html show where.',
    'Coverage proves code ran, not that it was checked; test boundaries, not just branches.',
    'ExampleXxx functions with a // Output: comment are run and compared by go test.',
    'Examples without an output comment are compiled but not run.',
    'Example names (Example, ExampleF, ExampleT_M, _suffix) attach them to docs on pkg.go.dev.',
  ],
  furtherReading: [
    { title: 'Package testing: Examples', url: 'https://pkg.go.dev/testing#hdr-Examples', kind: 'package' },
    { title: 'Testable Examples in Go', url: 'https://go.dev/blog/examples', kind: 'blog' },
    { title: 'The cover story', url: 'https://go.dev/blog/cover', kind: 'blog' },
    { title: 'Coverage profiling support for integration tests', url: 'https://go.dev/doc/build-cover', kind: 'official' },
  ],
  glossary: ['test-coverage', 'example-test', 'go-test', 'mutation-testing', 'go-doc'],
  thinking: {
    model:
      'Coverage is a **map of where tests have walked**, not a grade for what they checked. A covered line ran at least once; it may never have been compared with an expected value. Use the map to find untouched territory, then ask what each uncovered branch would break.',
    questions: [
      'Which branches and error paths did no test reach?',
      'For each covered line, does some test check its result, or merely execute it?',
      'Which boundaries (zero, one, max, empty, off-by-one) are tested?',
      'Would a short example in the docs show users how to call this, and keep itself honest?',
    ],
    approach: [
      'Run `go test -coverprofile=c.out` and open `go tool cover -html=c.out` to see red lines.',
      'For each red branch, decide: write a test, delete dead code, or accept it with a reason.',
      'For green code, try a mental mutation ("what if `<` were `<=`?") and check a test would fail.',
      'Add `Example` functions with an `// Output:` comment for the main entry points of the package.',
    ],
    rulesOfThumb: [
      'Treat coverage as a floor and a search tool, never as a target to hit.',
      'Error-handling paths are where uncovered bugs hide; look there first.',
      'An example without `// Output:` is compiled but never run, so it can rot silently.',
      'Examples must print deterministic output: sort map keys before printing.',
    ],
    misconceptions: [
      {
        myth: '100% coverage means the code is correct.',
        reality: 'It means every statement ran. A test that calls a function and checks nothing gives full coverage and zero confidence.',
      },
    ],
    models: ['measure-before-optimizing', 'predict-then-check', 'what-if-it-fails'],
  },
}
