import type { Lesson } from '../../../types/content.ts'
import { fence, goPasses, md } from './md-l3d.ts'

const exercise = (body: string) => `package main

import (
	"bytes"
	"fmt"
	"os"
	"testing"
)

// checkGolden compares got with the golden file at path.
// When update is true it first rewrites the golden file with got.
func checkGolden(t *testing.T, path string, got []byte, update bool) {
${body}
}

func main() {
	fmt.Println("run the tests")
}`

export const lesson: Lesson = {
  id: 'l3-fixtures-golden',
  moduleId: 'l3-m24-test-fixtures',
  title: 'testdata and golden files',
  minutes: 12,
  objectives: [
    'Store test inputs in a testdata directory and read them with relative paths',
    'Compare large outputs against golden files instead of string literals',
    'Regenerate golden files with an -update flag and review the change',
    'Test code that reads files without touching disk, using fs.FS and testing/fstest.MapFS',
  ],
  skills: ['testing'],
  intro: md(
    "Some outputs are too big to write as a string literal in a test: a rendered report, generated code, a formatted config file, an HTTP response body. Keeping them inline makes tests unreadable, and updating them by hand after an intended change is tedious and error-prone.",
    "Go projects solve this with two conventions. Input files live in a directory named **`testdata`**, which the go tool ignores when it looks for packages. Expected outputs live there too, as **golden files**: the test renders the input and compares the result byte for byte with `name.golden`. When the output changes on purpose, you rerun the tests with `-update` to rewrite the golden files, then review the diff in version control like any other change.",
  ),
  analogy: md(
    "A golden file is the reference print a photo lab keeps on the wall. Every new batch is held up against it. If the lab changes its paper on purpose, it prints a new reference (`-update`) and the manager approves it by comparing old and new side by side (the git diff). Nobody re-describes the photo in words.",
  ),
  internals: md(
    "### What the go tool guarantees",
    "- Directories named `testdata` are ignored when the go command matches packages (as are names starting with `.` or `_`). You can put anything there, including `.go` files that should not compile.\n- `go test` runs the test binary **with the package's source directory as the working directory**, so `os.ReadFile(\"testdata/x.csv\")` works from any test in that package, whatever directory you ran `go test` from.\n- Custom flags are defined with the `flag` package at package level in a `_test.go` file. `go test` parses flags it doesn't know and passes them to the test binary: `go test -run TestRender -update`.",
    "### The golden-file loop (recorded with Go 1.27.5)",
    fence(`$ go test .                      # first run: no golden files yet
--- FAIL: TestRender (0.00s)
    --- FAIL: TestRender/groceries (0.00s)
        report_test.go:30: open testdata/groceries.golden: no such file or directory
...
$ go test -update .              # write them
ok  	example.com/report	0.012s
$ cat testdata/groceries.golden
ITEM     QTY
apples   3
bananas  12
kiwi     1
$ go test -count=1 .             # now they pass
ok  	example.com/report	0.007s`, 'text'),
    "After changing the header from `ITEM` to `NAME`, the test fails and shows both versions; if the change was intended, run `-update` again and commit the new golden files with the code change.",
    fence(`--- FAIL: TestRender/groceries (0.00s)
    report_test.go:33: Render(groceries.csv) mismatch
        --- got
        NAME     QTY
        apples   3
        ...
        --- want
        ITEM     QTY
        apples   3
        ...`, 'text'),
  ),
  deepDive: md(
    "### Files without disk: fs.FS and fstest.MapFS",
    "If the code under test accepts an `fs.FS` instead of calling `os.Open`, tests can hand it an in-memory file system. `testing/fstest.MapFS` is a map from path to file:",
    fence(`func CountLines(fsys fs.FS, name string) (int, error) {
	b, err := fs.ReadFile(fsys, name)
	if err != nil {
		return 0, err
	}
	return bytes.Count(b, []byte("\\n")), nil
}

func TestCountLines(t *testing.T) {
	fsys := fstest.MapFS{
		"notes/todo.txt": {Data: []byte("milk\\neggs\\n")},
	}
	if got, err := CountLines(fsys, "notes/todo.txt"); err != nil || got != 2 {
		t.Errorf("CountLines = %d, %v; want 2, nil", got, err)
	}
}`),
    "Production code passes `os.DirFS(dir)`; tests pass a `MapFS`. `fstest.TestFS` checks that your own `fs.FS` implementation behaves correctly. Real files under `testdata` are still the better choice for large or binary fixtures you want to inspect by hand.",
    "### -update and ./...",
    "A custom flag exists only in the packages that define it. `go test ./... -update` fails in other packages with `flag provided but not defined: -update`. Run it per package (`go test ./report -update`), or define the flag in every package that has golden files.",
  ),
  example: {
    runnable: false,
    filename: 'report_test.go',
    notRunnableReason: 'Golden-file tests read and write files under testdata/ in the package directory, which the playground does not have. The runs shown in the internals section were recorded with Go 1.27.5; the exercise uses a temporary directory instead.',
    code: `package report

import (
	"bytes"
	"flag"
	"os"
	"path/filepath"
	"testing"
)

var update = flag.Bool("update", false, "rewrite golden files")

func TestRender(t *testing.T) {
	for _, name := range []string{"groceries", "empty"} {
		t.Run(name, func(t *testing.T) {
			in, err := os.ReadFile(filepath.Join("testdata", name+".csv"))
			if err != nil {
				t.Fatal(err)
			}
			got := Render(in)

			golden := filepath.Join("testdata", name+".golden")
			if *update {
				if err := os.WriteFile(golden, got, 0o644); err != nil {
					t.Fatal(err)
				}
			}
			want, err := os.ReadFile(golden)
			if err != nil {
				t.Fatal(err)
			}
			if !bytes.Equal(got, want) {
				t.Errorf("Render(%s.csv) mismatch\\n--- got\\n%s--- want\\n%s", name, got, want)
			}
		})
	}
}`,
  },
  walkthrough: [
    { lines: [11, 11], text: "A package-level flag in the test file. `go test -update` sets it; normal runs leave it `false`." },
    { lines: [13, 20], text: "Each case is a pair of files: `testdata/<name>.csv` as input. The path is relative because `go test` runs in the package directory. `Render` turns the CSV into an aligned table." },
    { lines: [22, 27], text: "In update mode, write the current output as the new expectation. The test then compares the file with itself and passes; the real review happens in `git diff testdata/`." },
    { lines: [28, 34], text: "Normal mode: read the golden file and compare bytes. A missing golden file is a failure that tells you to run `-update`. The message prints both versions so the difference is visible in the log." },
  ],
  mistakes: [
    {
      title: 'Updating golden files without reviewing them',
      explanation: "`-update` makes every golden test pass by definition, including when the new output is wrong. Treat it like accepting a snapshot: run it only when the change is intended, then read `git diff testdata/` before committing.",
    },
    {
      title: 'Building paths from the wrong working directory',
      wrong: `in, err := os.ReadFile("report/testdata/groceries.csv")`,
      right: `in, err := os.ReadFile(filepath.Join("testdata", "groceries.csv"))`,
      explanation: "Tests run in their package directory, not in the directory where you typed `go test`. Paths should be relative to the package; the first version only works if the module root happens to be the package's parent.",
    },
    {
      title: 'Writing the golden file in the comparison branch',
      wrong: `want, err := os.ReadFile(golden)
if err != nil || !bytes.Equal(got, want) {
	os.WriteFile(golden, got, 0o644) // "fix" the expectation
	t.Errorf("mismatch")
}`,
      right: `if *update {
	os.WriteFile(golden, got, 0o644)
}
want, err := os.ReadFile(golden)
if err != nil {
	t.Fatal(err)
}
if !bytes.Equal(got, want) {
	t.Errorf("mismatch")
}`,
      explanation: "Overwriting the golden file whenever the test fails means the next run passes no matter what. Writing must happen only when explicitly requested.",
    },
  ],
  bestPractices: [
    "Keep inputs and golden files in `testdata/`, named after the case (`name.csv`, `name.golden`).",
    "Regenerate with an explicit `-update` flag, and review the diff before committing.",
    "Commit golden files together with the code change that alters them.",
    "Make output deterministic (sorted keys, no times or addresses) or golden files will churn.",
    "Accept `fs.FS` in file-reading code so tests can use `fstest.MapFS` for small cases.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'You run `go test ./internal/report/` from the module root. What is the working directory of the test binary?',
      options: ['The module root', 'internal/report (the package directory)', 'A fresh temporary directory', 'Your home directory'],
      answer: 1,
      explanation: "`go test` runs each test binary in its package's source directory, which is why `testdata/...` relative paths work.",
    },
    {
      kind: 'mcq',
      prompt: 'Why can `testdata/` contain `.go` files that don\'t compile?',
      options: [
        'go vet skips files with errors',
        'The go tool ignores directories named testdata when matching packages',
        'Files in testdata are compiled with a special build tag',
        'It cannot; the build fails',
      ],
      answer: 1,
      explanation: "Directories named `testdata` (and those starting with `.` or `_`) are ignored by the go command's package matching, so their contents are just data.",
    },
    {
      kind: 'findbug',
      prompt: 'This golden test can never fail after its first run. Click the line that causes it.',
      code: `func TestFormat(t *testing.T) {
	got := Format(input)
	golden := filepath.Join("testdata", "format.golden")
	want, _ := os.ReadFile(golden)
	if !bytes.Equal(got, want) {
		os.WriteFile(golden, got, 0o644)
		t.Log("golden file updated")
	}
}`,
      bugLines: [6],
      explanation: "On a mismatch it rewrites the expectation and only logs, so the test passes and the next run compares the output with itself. Write only under an explicit `-update` flag, and report mismatches with `t.Errorf`.",
    },
    {
      kind: 'mcq',
      prompt: 'Which value can you pass to a function that takes an `fs.FS`, to test it without touching disk?',
      options: ['`os.Stdin`', '`fstest.MapFS{"a.txt": {Data: []byte("hi")}}`', '`bytes.NewReader([]byte("hi"))`', '`t.TempDir()`'],
      answer: 1,
      explanation: "`testing/fstest.MapFS` is an in-memory `fs.FS`. `t.TempDir()` returns a path string; you could wrap it with `os.DirFS`, but that is on disk.",
    },
  ],
  exercises: [
    {
      id: 'l3-fixtures-golden-ex1',
      title: 'Write a golden-file helper',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement `checkGolden(t, path, got, update)`, the helper every golden test can share:",
        "- When `update` is true, write `got` to `path` first (fail with `t.Fatal` if writing fails).\n- Read `path`. If it can't be read, fail with `t.Fatalf` and a message that mentions `-update`.\n- If the content differs from `got`, report it with `t.Errorf`, showing both versions.\n- Call `t.Helper()`.",
        "The grader drives your helper in a temporary directory: it updates a file, checks that a matching run passes, that a mismatching run fails **without** changing the file, and that a missing file fails.",
      ),
      starter: exercise(`	// TODO: write when update is set, then read and compare.
	_ = bytes.Equal
	_ = os.ReadFile`),
      solution: exercise(`	t.Helper()
	if update {
		if err := os.WriteFile(path, got, 0o644); err != nil {
			t.Fatalf("updating golden file: %v", err)
		}
	}
	want, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("reading golden file: %v (run with -update to create it)", err)
	}
	if !bytes.Equal(got, want) {
		t.Errorf("output does not match %s\\n--- got\\n%s\\n--- want\\n%s", path, got, want)
	}`),
      hints: [
        "Handle `update` first: `os.WriteFile(path, got, 0o644)`.",
        "Then always read the file back with `os.ReadFile(path)`; a read error is fatal for the test.",
        "Compare with `bytes.Equal(got, want)` and report with `t.Errorf`; never write the file in the mismatch branch.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"os"
	"path/filepath"
	"testing"
)

${goPasses}

func TestCheckGolden(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "report.golden")

	if !passes(func(t *testing.T) { checkGolden(t, path, []byte("v1\\n"), true) }) {
		t.Fatal("update run failed; it should write the file and pass")
	}
	if b, err := os.ReadFile(path); err != nil || string(b) != "v1\\n" {
		t.Fatalf("after update, file = %q, %v; want %q", b, err, "v1\\n")
	}
	if !passes(func(t *testing.T) { checkGolden(t, path, []byte("v1\\n"), false) }) {
		t.Error("matching output should pass")
	}
	if passes(func(t *testing.T) { checkGolden(t, path, []byte("v2\\n"), false) }) {
		t.Error("different output should fail")
	}
	if b, _ := os.ReadFile(path); string(b) != "v1\\n" {
		t.Errorf("a normal (non-update) run changed the golden file to %q", b)
	}
	missing := filepath.Join(dir, "missing.golden")
	if passes(func(t *testing.T) { checkGolden(t, missing, []byte("x"), false) }) {
		t.Error("a missing golden file should fail")
	}
}`,
      },
      expectedOutputDescription: '`TestCheckGolden` passes.',
    },
  ],
  summary: [
    'testdata/ holds fixtures; the go tool ignores it and tests run in the package directory, so relative paths work.',
    'Golden files store expected output; the test compares bytes and prints both versions on mismatch.',
    'An explicit -update flag rewrites golden files; review the git diff before committing.',
    'Never rewrite expectations in the failure path.',
    'Code that takes fs.FS can be tested with in-memory testing/fstest.MapFS.',
  ],
  furtherReading: [
    { title: 'cmd/go: Test packages (testdata, working directory)', url: 'https://pkg.go.dev/cmd/go#hdr-Test_packages', kind: 'official' },
    { title: 'Package testing/fstest', url: 'https://pkg.go.dev/testing/fstest', kind: 'package' },
    { title: 'Package io/fs', url: 'https://pkg.go.dev/io/fs', kind: 'package' },
  ],
  glossary: ['go-test', 'testdata', 'golden-file', 'test-helper', 'table-driven-test'],
  thinking: {
    model:
      'A golden file is a **snapshot of the right answer** kept next to the test. The test compares today\'s output with the snapshot byte for byte; when the output should change, you regenerate the snapshot on purpose and review the diff like code, because the diff *is* the behaviour change.',
    questions: [
      'Is the output large or structured enough that an inline string literal would be unreadable?',
      'Is the output deterministic (no timestamps, random IDs, map order)?',
      'How is the snapshot updated, and who reviews the change?',
      'Does the code read files through `fs.FS`, so tests could use an in-memory filesystem instead?',
    ],
    approach: [
      'Put inputs and expected outputs under `testdata/` and read them with paths relative to the package directory.',
      'Normalise anything non-deterministic before comparing (fixed clock, sorted keys).',
      'Compare bytes; on mismatch print a readable diff or both versions.',
      'Add an explicit `-update` flag that rewrites golden files only when set, then inspect `git diff` before committing.',
      'For small file-reading tests, pass a `fstest.MapFS` instead of touching disk.',
    ],
    rulesOfThumb: [
      'Never rewrite the golden file inside the failure branch; a test that fixes itself proves nothing.',
      'Review golden-file diffs as carefully as code diffs.',
      'Keep golden files small and focused, one behaviour each, so diffs stay readable.',
    ],
    misconceptions: [
      {
        myth: 'Golden tests are self-maintaining: just run `-update` when they fail.',
        reality: 'Running `-update` blindly accepts whatever the code now does, including the bug. The update is only as good as the review of its diff.',
      },
    ],
    models: ['data-outlives-code', 'short-feedback-loops', 'predict-then-check'],
  },
}
