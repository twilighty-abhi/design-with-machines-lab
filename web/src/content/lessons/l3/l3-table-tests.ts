import type { Lesson } from '../../../types/content.ts'
import { fence, goPasses, md } from './md-l3d.ts'

const toggleFn = `// ParseToggle accepts on/off, yes/no and true/false, in any case.
func ParseToggle(s string) (bool, error) {
	switch strings.ToLower(s) {
	case "on", "yes", "true":
		return true, nil
	case "off", "no", "false":
		return false, nil
	}
	return false, fmt.Errorf("invalid toggle %q", s)
}`

const splitFn = `// SplitList splits a comma-separated list, trims spaces and drops empty items.
func SplitList(s string) []string {
	var out []string
	for _, f := range strings.Split(s, ",") {
		if f = strings.TrimSpace(f); f != "" {
			out = append(out, f)
		}
	}
	return out
}`

export const lesson: Lesson = {
  id: 'l3-table-tests',
  moduleId: 'l3-m23-table-driven-tests',
  title: 'Table-driven tests',
  minutes: 14,
  objectives: [
    'Write a table-driven test: a slice of case structs, a loop, and a t.Run per case',
    'Design case structs with inputs, expected outputs and expected errors',
    'Compare slices, maps and structs correctly (slices.Equal, maps.Equal, reflect.DeepEqual)',
    'Write failure messages that identify the case, the input, got and want',
  ],
  skills: ['testing'],
  intro: md(
    "Most functions need many checks that differ only in their data. Writing a separate `if` block (or a separate test function) for each one buries the interesting part, the inputs and expected outputs, under repeated code. A **table-driven test** puts the cases in a table, a slice of structs, and runs one loop over it.",
    "This is the most common shape of Go test, used throughout the standard library. Adding a case becomes adding one line. Wrapping each iteration in `t.Run(tt.name, ...)` turns every row into a named subtest, so a failure says exactly which row broke, and you can rerun just that row with `-run`.",
  ),
  analogy: md(
    "A table test is a spreadsheet of inputs and expected answers, plus one formula applied to every row. When a row turns red, its label tells you which one, and you fix it without touching the formula. Adding a row is cheap, which is exactly why people add the odd cases they would otherwise skip.",
  ),
  internals: md(
    "### Anatomy",
    "1. **The case type**, usually an anonymous struct: a `name`, the inputs, the wanted outputs, and often `wantErr bool` (or a wanted error value for `errors.Is`).\n2. **The table**, a `[]struct{...}` literal. Keyed fields (`{name: \"empty\", in: \"\", wantErr: true}`) let each row leave out what it doesn't need.\n3. **The loop**: `for _, tt := range tests { t.Run(tt.name, func(t *testing.T) { ... }) }`. Inside, the body uses the subtest's `t`, which shadows the outer one.",
    "### How the names appear",
    "`t.Run` makes the subtest name unique and printable: spaces become underscores (`plain bytes` → `TestParseSize/plain_bytes`), and a duplicate name gets a suffix such as `#01`. Use those names with `-run`: `go test -run 'TestParseSize/gigabytes'`.",
    "### Comparing values (spec facts)",
    "`==` works on comparable types: numbers, strings, pointers, channels, interfaces, and structs and arrays of comparable types. Slices, maps and functions are **not** comparable (except with `nil`), so `got != want` on a `[]string` is a compile error. Use `slices.Equal` and `maps.Equal` (Go 1.21) for slices and maps of comparable elements, and `reflect.DeepEqual` for nested data. Note that `slices.Equal` treats a nil slice and an empty slice as equal, while `reflect.DeepEqual` does not.",
  ),
  deepDive: md(
    "### Errors in tables",
    "`wantErr bool` is enough when any error will do. When the kind of error matters, store the sentinel and use `errors.Is`:",
    fence(`tests := []struct {
	in      string
	wantErr error
}{
	{"", ErrEmpty},
	{"x", nil},
}
for _, tt := range tests {
	if _, err := Parse(tt.in); !errors.Is(err, tt.wantErr) {
		t.Errorf("Parse(%q) error = %v, want %v", tt.in, err, tt.wantErr)
	}
}`),
    "`errors.Is(nil, nil)` is true, so the same check covers success rows.",
    "### Map tables",
    "Some code bases use `map[string]struct{...}` with the name as key. Map iteration order is random, so cases run in a different order each time, which can expose accidental dependencies between cases. The cost is that the output order changes too.",
    "### Readable diffs",
    "For large structs, a field-by-field diff beats printing both values. The standard library has no diff helper; many projects use the third-party `github.com/google/go-cmp/cmp` package (`cmp.Diff(want, got)`). Within the standard library, `%+v` prints field names.",
  ),
  example: {
    runnable: false,
    filename: 'size_test.go',
    notRunnableReason: 'This is a _test.go file run by `go test`, not `go run`. The `go test -v` output in the walkthrough was recorded with Go 1.27.5 against a ParseSize with a bug in its "GB" multiplier.',
    code: `package size

import "testing"

func TestParseSize(t *testing.T) {
	tests := []struct {
		name    string
		in      string
		want    int64
		wantErr bool
	}{
		{name: "plain bytes", in: "512", want: 512},
		{name: "kilobytes", in: "10KB", want: 10 << 10},
		{name: "megabytes", in: "3MB", want: 3 << 20},
		{name: "gigabytes", in: "2GB", want: 2 << 30},
		{name: "empty", in: "", wantErr: true},
		{name: "negative", in: "-1KB", wantErr: true},
		{name: "unknown unit", in: "5TB", wantErr: true},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got, err := ParseSize(tt.in)
			if (err != nil) != tt.wantErr {
				t.Fatalf("ParseSize(%q) error = %v, wantErr %v", tt.in, err, tt.wantErr)
			}
			if got != tt.want {
				t.Errorf("ParseSize(%q) = %d, want %d", tt.in, got, tt.want)
			}
		})
	}
}`,
  },
  walkthrough: [
    { lines: [6, 11], text: "The case type: a name, one input, the wanted value and whether an error is expected. Anonymous structs keep it local to this test." },
    { lines: [12, 19], text: "One row per behaviour, including the failure modes. Keyed fields let error rows omit `want` (its zero value, 0, is what `ParseSize` returns with an error)." },
    { lines: [20, 21], text: "One subtest per row. Inside the closure, `t` is the subtest's own `*testing.T`. Since Go 1.22 each iteration has its own `tt`, so the closure always sees the right row." },
    { lines: [22, 25], text: "`(err != nil) != tt.wantErr` checks both directions: an unexpected error and a missing error. It uses `t.Fatalf`, because comparing values after the wrong error outcome is meaningless. Only this subtest stops; the other rows still run." },
    { lines: [26, 28], text: "The value check. Recorded `go test -v` output with a bug that uses `1 << 20` for GB:\n\n```text\n=== RUN   TestParseSize/gigabytes\n    size_test.go:27: ParseSize(\"2GB\") = 2097152, want 2147483648\n...\n--- FAIL: TestParseSize (0.00s)\n    --- PASS: TestParseSize/plain_bytes (0.00s)\n    --- PASS: TestParseSize/kilobytes (0.00s)\n    --- PASS: TestParseSize/megabytes (0.00s)\n    --- FAIL: TestParseSize/gigabytes (0.00s)\n    --- PASS: TestParseSize/empty (0.00s)\n    --- PASS: TestParseSize/negative (0.00s)\n    --- PASS: TestParseSize/unknown_unit (0.00s)\n```\n\nNote `plain bytes` became `plain_bytes`." },
  ],
  mistakes: [
    {
      title: 'Comparing slices with ==',
      wrong: `if got := SplitList(tt.in); got != tt.want {
	t.Errorf("SplitList(%q) = %q, want %q", tt.in, got, tt.want)
}`,
      right: `if got := SplitList(tt.in); !slices.Equal(got, tt.want) {
	t.Errorf("SplitList(%q) = %q, want %q", tt.in, got, tt.want)
}`,
      explanation: md(
        "Slices are not comparable, so this does not compile:",
        fence(`invalid operation: got != tt.want (slice can only be compared to nil)`, 'text'),
        "Use `slices.Equal` for slices of comparable elements, `maps.Equal` for maps, and `reflect.DeepEqual` for nested structures.",
      ),
    },
    {
      title: 'Failure messages that do not identify the case',
      wrong: `if got != tt.want {
	t.Errorf("wrong result")
}`,
      right: `if got != tt.want {
	t.Errorf("ParseSize(%q) = %d, want %d", tt.in, got, tt.want)
}`,
      explanation: "With a loop, the same line fails for every bad row. The subtest name helps, but the message should still include the input, got and want so the log is enough to diagnose the failure.",
    },
    {
      title: 'Using the outer t inside the subtest',
      wrong: `for _, tt := range tests {
	t.Run(tt.name, func(st *testing.T) {
		if got := Double(tt.in); got != tt.want {
			t.Errorf("Double(%d) = %d", tt.in, got) // outer t!
		}
	})
}`,
      right: `for _, tt := range tests {
	t.Run(tt.name, func(t *testing.T) {
		if got := Double(tt.in); got != tt.want {
			t.Errorf("Double(%d) = %d", tt.in, got)
		}
	})
}`,
      explanation: "Reporting on the parent's `t` attributes the failure to the parent, not the row, and `t.Fatal` on the parent must not be called from the subtest's goroutine (`FailNow` only stops the goroutine that runs its own test). Name the closure parameter `t` so it shadows the outer one.",
    },
    {
      title: 'Happy-path-only tables',
      explanation: "A table makes extra rows nearly free, so add the uncomfortable ones: empty input, zero, negative numbers, boundaries, Unicode, very large values and every error the function can return. Bugs cluster at the edges.",
    },
  ],
  bestPractices: [
    "Give every row a short, unique `name`; it becomes the subtest name.",
    "Use keyed fields in case literals so rows only mention what they need.",
    "Include error rows and boundary rows, not just typical inputs.",
    "Compare with `==` for comparable values, `slices.Equal`/`maps.Equal` for slices and maps, `reflect.DeepEqual` for nested data.",
    "Keep the loop body short; if it grows branches per row, split the table into two tests.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'Subtest names are rewritten to be printable and unique. This program prints the names that `t.Run` would produce for these rows (it reproduces the rules in plain code). What does it print?',
      code: `package main

import (
	"fmt"
	"strings"
)

func main() {
	seen := map[string]int{}
	for _, name := range []string{"plain bytes", "empty", "empty"} {
		n := strings.ReplaceAll(name, " ", "_")
		if c := seen[n]; c > 0 {
			seen[n]++
			n = fmt.Sprintf("%s#%02d", n, c)
		} else {
			seen[n] = 1
		}
		fmt.Println("TestParseSize/" + n)
	}
}`,
      answer: `TestParseSize/plain_bytes
TestParseSize/empty
TestParseSize/empty#01`,
      explanation: "`t.Run` replaces spaces with underscores and adds `#01`, `#02`, ... to repeated names. Duplicate names usually mean a copy-paste mistake in the table, so make names unique yourself.",
    },
    {
      kind: 'findbug',
      prompt: 'This test does not compile. Click the line with the error.',
      code: `func TestSplitList(t *testing.T) {
	tests := []struct {
		in   string
		want []string
	}{
		{"a,b", []string{"a", "b"}},
	}
	for _, tt := range tests {
		if got := SplitList(tt.in); got != tt.want {
			t.Errorf("SplitList(%q) = %q, want %q", tt.in, got, tt.want)
		}
	}
}`,
      bugLines: [9],
      explanation: "Slices can only be compared to `nil`. Use `!slices.Equal(got, tt.want)`.",
    },
    {
      kind: 'mcq',
      prompt: 'Why wrap each row in `t.Run(tt.name, ...)` instead of looping with plain `t.Errorf` calls?',
      options: [
        't.Run makes the loop run faster',
        'Each row becomes a named subtest: failures name the row, t.Fatal stops only that row, and -run can select it',
        'Without t.Run, go test only runs the first row',
        't.Run is required to use anonymous structs',
      ],
      answer: 1,
      explanation: "Subtests give each row its own name, pass/fail status and `t`. A `t.Fatalf` inside one row's subtest ends that row only, and `go test -run 'TestX/rowname'` reruns just it.",
    },
    {
      kind: 'mcq',
      prompt: '`SplitList("")` returns a nil slice. A row expects `[]string{}`. Which comparison treats them as equal?',
      options: ['`reflect.DeepEqual(got, want)`', '`slices.Equal(got, want)`', 'Both', 'Neither'],
      answer: 1,
      explanation: "`slices.Equal` compares length and elements, so nil and empty are equal. `reflect.DeepEqual` distinguishes a nil slice from an empty non-nil one.",
    },
  ],
  exercises: [
    {
      id: 'l3-table-tests-ex1',
      title: 'Fill in the table for ParseToggle',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "`ParseToggle` accepts `on`/`off`, `yes`/`no` and `true`/`false` in any letter case, and returns an error for anything else. The loop and the checks are written; **fill in the table**.",
        "The grader runs `testParseToggle` against the real function (it must pass) and against four broken versions: one that is case-sensitive, one that forgot `yes`, one that returns `false, nil` for unknown input, and one that maps `off` to `true`. Your rows must catch all four.",
      ),
      starter: `package main

import (
	"fmt"
	"strings"
	"testing"
)

${toggleFn}

func testParseToggle(t *testing.T, parse func(string) (bool, error)) {
	tests := []struct {
		name    string
		in      string
		want    bool
		wantErr bool
	}{
		// TODO: add rows, for example:
		// {name: "on", in: "on", want: true},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got, err := parse(tt.in)
			if (err != nil) != tt.wantErr {
				t.Fatalf("parse(%q) error = %v, wantErr %v", tt.in, err, tt.wantErr)
			}
			if got != tt.want {
				t.Errorf("parse(%q) = %v, want %v", tt.in, got, tt.want)
			}
		})
	}
}

func main() {
	fmt.Println(ParseToggle("YES"))
}`,
      solution: `package main

import (
	"fmt"
	"strings"
	"testing"
)

${toggleFn}

func testParseToggle(t *testing.T, parse func(string) (bool, error)) {
	tests := []struct {
		name    string
		in      string
		want    bool
		wantErr bool
	}{
		{name: "on", in: "on", want: true},
		{name: "off", in: "off", want: false},
		{name: "yes", in: "yes", want: true},
		{name: "no", in: "no", want: false},
		{name: "true", in: "true", want: true},
		{name: "false", in: "false", want: false},
		{name: "upper case", in: "YES", want: true},
		{name: "mixed case", in: "Off", want: false},
		{name: "unknown", in: "maybe", wantErr: true},
		{name: "empty", in: "", wantErr: true},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got, err := parse(tt.in)
			if (err != nil) != tt.wantErr {
				t.Fatalf("parse(%q) error = %v, wantErr %v", tt.in, err, tt.wantErr)
			}
			if got != tt.want {
				t.Errorf("parse(%q) = %v, want %v", tt.in, got, tt.want)
			}
		})
	}
}

func main() {
	fmt.Println(ParseToggle("YES"))
}`,
      hints: [
        "Start with one row per accepted word (six rows), each with the right `want`.",
        "Add rows with upper-case and mixed-case input to catch the case-sensitive version.",
        "Add at least one row with `wantErr: true` for input that is not a toggle word.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"fmt"
	"os"
	"strings"
	"testing"
)

${goPasses}

func toggle(s string, fold bool, on, off []string) (bool, error) {
	if fold {
		s = strings.ToLower(s)
	}
	for _, w := range on {
		if s == w {
			return true, nil
		}
	}
	for _, w := range off {
		if s == w {
			return false, nil
		}
	}
	return false, fmt.Errorf("invalid toggle %q", s)
}

func TestYourTableOnParseToggle(t *testing.T) {
	testParseToggle(t, ParseToggle)
}

func TestYourTableCatchesBugs(t *testing.T) {
	on := []string{"on", "yes", "true"}
	off := []string{"off", "no", "false"}
	mutants := []struct {
		name  string
		parse func(string) (bool, error)
	}{
		{"case-sensitive", func(s string) (bool, error) { return toggle(s, false, on, off) }},
		{"forgot yes", func(s string) (bool, error) { return toggle(s, true, []string{"on", "true"}, off) }},
		{"unknown input is false", func(s string) (bool, error) {
			v, _ := toggle(s, true, on, off)
			return v, nil
		}},
		{"off means true", func(s string) (bool, error) {
			return toggle(s, true, []string{"on", "yes", "true", "off"}, []string{"no", "false"})
		}},
	}
	for _, m := range mutants {
		if passes(func(t *testing.T) { testParseToggle(t, m.parse) }) {
			t.Errorf("your table passes against a broken ParseToggle (%s); add a row that catches it", m.name)
		}
	}
}`,
      },
      expectedOutputDescription: 'Both grader tests pass.',
    },
    {
      id: 'l3-table-tests-ex2',
      title: 'Fix the slice comparison',
      kind: 'debug',
      difficulty: 'easy',
      prompt: md(
        "`testSplitList` does not compile: it compares slices with `!=`. Fix the comparison (and add the import you need). Then check the table: the grader also runs it against a version of `SplitList` that does not trim spaces and one that keeps empty items, and your table must catch both.",
      ),
      starter: `package main

import (
	"fmt"
	"strings"
	"testing"
)

${splitFn}

func testSplitList(t *testing.T, split func(string) []string) {
	tests := []struct {
		name string
		in   string
		want []string
	}{
		{name: "simple", in: "a,b,c", want: []string{"a", "b", "c"}},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := split(tt.in); got != tt.want {
				t.Errorf("split(%q) = %q, want %q", tt.in, got, tt.want)
			}
		})
	}
}

func main() {
	fmt.Printf("%q\\n", SplitList(" a, b,,c "))
}`,
      solution: `package main

import (
	"fmt"
	"slices"
	"strings"
	"testing"
)

${splitFn}

func testSplitList(t *testing.T, split func(string) []string) {
	tests := []struct {
		name string
		in   string
		want []string
	}{
		{name: "simple", in: "a,b,c", want: []string{"a", "b", "c"}},
		{name: "spaces", in: " a , b ", want: []string{"a", "b"}},
		{name: "empty items", in: "a,,b,", want: []string{"a", "b"}},
		{name: "empty input", in: "", want: nil},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := split(tt.in); !slices.Equal(got, tt.want) {
				t.Errorf("split(%q) = %q, want %q", tt.in, got, tt.want)
			}
		})
	}
}

func main() {
	fmt.Printf("%q\\n", SplitList(" a, b,,c "))
}`,
      hints: [
        "The compiler says `slice can only be compared to nil`. Which function in the `slices` package compares two slices?",
        "`!slices.Equal(got, tt.want)` and an `\"slices\"` import fix the build.",
        "Then add rows with spaces around items and with empty items (`\"a,,b\"`).",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"os"
	"strings"
	"testing"
)

${goPasses}

func TestYourTableOnSplitList(t *testing.T) {
	testSplitList(t, SplitList)
}

func TestYourTableCatchesBugs(t *testing.T) {
	mutants := []struct {
		name  string
		split func(string) []string
	}{
		{"no trimming", func(s string) []string {
			var out []string
			for _, f := range strings.Split(s, ",") {
				if f != "" {
					out = append(out, f)
				}
			}
			return out
		}},
		{"keeps empty items", func(s string) []string {
			var out []string
			for _, f := range strings.Split(s, ",") {
				out = append(out, strings.TrimSpace(f))
			}
			return out
		}},
	}
	for _, m := range mutants {
		if passes(func(t *testing.T) { testSplitList(t, m.split) }) {
			t.Errorf("your table passes against a broken SplitList (%s); add a row that catches it", m.name)
		}
	}
}`,
      },
      expectedOutputDescription: 'The test file compiles and both grader tests pass.',
    },
  ],
  summary: [
    'A table-driven test is a slice of case structs and one loop; adding a case is adding a row.',
    'Wrap each row in t.Run(tt.name, ...) so failures name the row and t.Fatal stops only that row.',
    'Include error and boundary rows; check errors in both directions with (err != nil) != tt.wantErr.',
    'Slices and maps are not comparable with ==: use slices.Equal, maps.Equal or reflect.DeepEqual.',
    'Failure messages should still show input, got and want.',
  ],
  furtherReading: [
    { title: 'Go wiki: TableDrivenTests', url: 'https://go.dev/wiki/TableDrivenTests', kind: 'official' },
    { title: 'Using Subtests and Sub-benchmarks', url: 'https://go.dev/blog/subtests', kind: 'blog' },
    { title: 'Package slices: Equal', url: 'https://pkg.go.dev/slices#Equal', kind: 'package' },
    { title: 'Package testing: T.Run', url: 'https://pkg.go.dev/testing#T.Run', kind: 'package' },
  ],
  glossary: ['table-driven-test', 'subtest', 'go-test', 'comparable', 'errors-is'],
  thinking: {
    model:
      'A table test separates **what to check** (rows of data) from **how to check** (one loop). Once the loop is right, adding coverage is adding a row, so the table becomes a readable specification of the function\'s behaviour, edge cases included.',
    questions: [
      'What are the input fields and the expected outputs, including the expected error?',
      'Which rows cover the boundaries and the failure cases, not just the happy path?',
      'Does each row have a name that says what it is about?',
      'How do I compare the result: `==`, `slices.Equal`, `maps.Equal`, or a deep comparison?',
    ],
    approach: [
      'Define a case struct with `name`, inputs, `want` and `wantErr`.',
      'Fill rows by category: normal, boundary, invalid input, empty input.',
      'Loop with `t.Run(tt.name, func(t *testing.T) {...})`, using the inner `t`.',
      'Check the error first in both directions, `(err != nil) != tt.wantErr`, then compare values with the right equality.',
      'Print `F(input) = got, want want` so a failing row explains itself.',
    ],
    rulesOfThumb: [
      'If two rows need different checking logic, they probably belong in different tests.',
      'Name rows by the situation (`"empty string"`), not by number.',
      'Slices and maps need `slices.Equal`, `maps.Equal` or `reflect.DeepEqual`; `==` does not compile for them.',
    ],
    misconceptions: [
      {
        myth: 'More rows always mean a better test.',
        reality: 'Rows that exercise the same path add noise. One row per distinct behaviour or boundary is the goal.',
      },
    ],
    models: ['short-feedback-loops', 'invariants-first', 'explain-it-simply'],
  },
}
