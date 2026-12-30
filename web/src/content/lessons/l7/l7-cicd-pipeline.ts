import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l7c.ts'

export const lesson: Lesson = {
  id: 'l7-cicd-pipeline',
  moduleId: 'l7-m19-ci-cd',
  title: 'Designing a Go CI pipeline',
  minutes: 14,
  objectives: [
    'Order CI stages so the cheapest, most common failures are reported first',
    'Use the Go toolchain\'s own checks: gofmt, go mod tidy -diff, go vet, go test -race -cover',
    'Add a linter and govulncheck, and pin tool versions with go.mod tool directives',
    'Make CI and local runs execute the same commands',
    'Gate on coverage sensibly, and know what -race needs',
  ],
  skills: ['production', 'testing'],
  intro: md(
    "Continuous integration means every change is built and tested automatically before it merges. The goal isn't to run every tool you can find; it's **fast, trustworthy feedback**: a developer should learn within minutes whether their change is safe, and a green build should actually mean something.",
    "Go makes this unusually easy. The toolchain ships a formatter, a static checker (`go vet`), a test runner with coverage and race detection, and module verification. A solid Go pipeline is mostly a handful of `go` commands in the right order, plus a linter and a vulnerability scanner.",
  ),
  analogy: md(
    "Airport security is ordered by cost. The boarding-pass check takes seconds and stops most problems before anyone queues for the scanner; the expensive manual search is reserved for the few who get that far. A CI pipeline works the same way: formatting and vet run in seconds and catch the most common mistakes, so the minutes-long race-enabled test run only happens for changes that already pass the cheap checks.",
  ),
  visual: {
    spec: { kind: 'cloud', props: { scenario: 'cicd' } },
    caption: md(
      "A conceptual pipeline from commit to deploy. This lesson covers the left half, CI: checks, tests, scans and a build. Each stage gates the next; a failure stops the pipeline and reports which stage failed. The next lesson covers the right half: versioned artifacts and promotion.",
    ),
  },
  internals: md(
    "### The stages, cheapest first",
    "1. **Format:** `gofmt -l .` lists files whose formatting differs; CI fails if the list is non-empty. Formatting disputes never reach code review.\n2. **Module hygiene:** `go mod tidy -diff` (Go 1.23) prints the changes tidy would make and exits non-zero if there are any, so `go.mod`/`go.sum` always match the imports. `go mod verify` checks the module cache against `go.sum`.\n3. **Static analysis:** `go vet ./...` (printf mistakes, copied locks, unreachable code, bad struct tags, slog key-value pairs and more). Then a linter: `staticcheck` or `golangci-lint`, which bundles many linters.\n4. **Tests:** `go test -race -shuffle=on -coverprofile=cover.out ./...`. `-race` instruments memory accesses and fails the test on a detected data race. `-shuffle=on` randomizes test order to expose hidden dependencies between tests.\n5. **Vulnerabilities:** `govulncheck ./...` reports known vulnerabilities your code actually reaches (next module).\n6. **Build:** `CGO_ENABLED=0 go build -trimpath ./...` and the container image.",
    "### Facts that shape the pipeline",
    "- `go test` already runs a high-confidence subset of `go vet` checks on the packages it tests; a full `go vet` stage still adds the rest. Since Go 1.27 that subset includes the `stdversion` check, which flags standard-library symbols newer than your `go.mod`'s `go` version.\n- The race detector needs cgo (and so a C compiler) and is supported on common 64-bit platforms such as linux/amd64 and linux/arm64. It only finds races that actually happen during the run, and it slows tests down severalfold, which is why it's a test-stage flag, not a production build flag.\n- `go test` caches successful results for unchanged packages. Use `-count=1` when you need to force a re-run (for example, integration tests that depend on external state).",
    "### Pinning tools",
    "Since Go 1.24, `go get -tool honnef.co/go/tools/cmd/staticcheck@latest` records a `tool` directive in `go.mod`, and `go tool staticcheck ./...` runs exactly that version. Tool versions are then reviewed, updated and cached like any dependency, and CI and laptops can't drift apart.",
  ),
  deepDive: md(
    "### One entry point for CI and humans",
    "Put the pipeline in a script or Makefile in the repo and have CI call it, so \"works on my machine\" means \"passes CI\":",
    fence(`#!/usr/bin/env bash
# scripts/ci.sh
set -euo pipefail

echo "--- format"
unformatted=$(gofmt -l .)
if [ -n "$unformatted" ]; then echo "$unformatted"; exit 1; fi

echo "--- modules"
go mod tidy -diff
go mod verify

echo "--- vet & lint"
go vet ./...
go tool staticcheck ./...

echo "--- test"
go test -race -shuffle=on -coverprofile=cover.out ./...
go tool cover -func=cover.out | tail -n 1

echo "--- vulnerabilities"
go tool govulncheck ./...

echo "--- build"
CGO_ENABLED=0 go build -trimpath -o bin/ ./cmd/...`, 'sh'),
    "This assumes `staticcheck` and `govulncheck` were added with `go get -tool`. Note `gofmt -l` exits 0 even when it lists files, hence the explicit check.",
    "### Recorded output",
    "These were captured locally with Go 1.27.5 on a small sample module.",
    "`go vet` on a format-string bug:",
    fence(`$ go vet ./...
price/bad.go:6:29: fmt.Sprintf format %s has arg cents of wrong type int`, 'text'),
    "`go test -cover` and the per-function report:",
    fence(`$ go test -cover ./...
ok  	example.com/shop/price	0.004s	coverage: 71.4% of statements
$ go tool cover -func=cover.out
example.com/shop/price/price.go:6:	Total		83.3%
example.com/shop/price/price.go:18:	Label		0.0%
total:					(statements)	71.4%`, 'text'),
    "And `-race` where no C compiler is available, as in this course's code sandbox (CI runners such as GitHub's `ubuntu-latest` do have one):",
    fence(`$ go test -race ./...
go: -race requires cgo; enable cgo by setting CGO_ENABLED=1`, 'text'),
    "### Keeping it fast",
    "- Cache the module cache and build cache between runs (`actions/setup-go` does it by default; see the GitHub Actions module).\n- Run independent stages as parallel jobs: lint, test and vulnerability scan don't depend on each other.\n- Split slow integration tests (real Postgres, containers) into their own job or behind a build tag or `testing.Short()`, so the unit-test signal arrives first.",
    "### Coverage gates",
    "A minimum total coverage catches \"added a package with no tests\", but don't chase a number: 100% coverage of trivial getters says less than good tests of the tricky 20%. A gate a bit below current coverage that ratchets upward over time works better than a fixed high target.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"bytes"
	"fmt"
	"go/format"
	"maps"
	"slices"
	"strings"
)

// unformatted reports, like gofmt -l, which files gofmt would change.
// Files that don't parse are reported as errors.
func unformatted(files map[string]string) (changed []string, errs []string) {
	// Sorted names give deterministic output, as a CI log should have.
	for _, name := range slices.Sorted(maps.Keys(files)) {
		src := []byte(files[name])
		out, err := format.Source(src)
		switch {
		case err != nil:
			errs = append(errs, fmt.Sprintf("%s: %v", name, err))
		case !bytes.Equal(out, src):
			changed = append(changed, name)
		}
	}
	return changed, errs
}

func main() {
	files := map[string]string{
		"price/total.go": "package price\\n\\nfunc Total(a, b int) int { return a + b }\\n",
		"price/label.go": "package price\\nfunc  Label( ) string {return \\"$\\"}\\n",
		"price/tax.go":   "package price\\n\\nfunc Tax( int {\\n",
	}
	changed, errs := unformatted(files)
	fmt.Println("needs gofmt:", strings.Join(changed, " "))
	for _, e := range errs {
		fmt.Println("error:", e)
	}
	if len(changed) > 0 || len(errs) > 0 {
		fmt.Println("CI step failed: run gofmt -w . and commit")
	}
}`,
    expectedOutput: `needs gofmt: price/label.go
error: price/tax.go: 3:15: missing ',' in parameter list
CI step failed: run gofmt -w . and commit`,
  },
  walkthrough: [
    { lines: [12, 16], text: "`unformatted` is a tiny `gofmt -l`. `slices.Sorted(maps.Keys(files))` (Go 1.23 iterators) walks the files in a stable order; CI logs that change order between runs make diffs and searches painful." },
    { lines: [17, 24], text: "`go/format.Source` is the same formatter `gofmt` uses. If its output differs from the input, the file isn't gofmt-clean. If the file doesn't parse, `Source` returns the syntax error." },
    { lines: [30, 34], text: "Three cases: an already-formatted file, one with stray spaces and a missing blank line, and one with a syntax error." },
    { lines: [35, 42], text: "Only `label.go` needs formatting; `tax.go` is reported with its position. A non-empty result fails the stage with a message telling the developer exactly what to run." },
  ],
  mistakes: [
    {
      title: 'Trusting gofmt -l\'s exit code',
      wrong: `- run: gofmt -l .`,
      right: `- run: test -z "$(gofmt -l .)"`,
      explanation: "`gofmt -l` prints the files that need formatting but exits 0, so the step always passes. Check that its output is empty.",
    },
    {
      title: 'Running the race detector only locally, or not at all',
      wrong: `go test ./...`,
      right: `go test -race ./...`,
      explanation: "Data races are timing-dependent and rarely show up on a developer laptop. The race detector reports them deterministically when the racy accesses happen during the test, but only if CI runs with `-race`. It needs cgo, which standard Linux CI runners have.",
    },
    {
      title: 'Unpinned tool versions',
      wrong: `- run: go install honnef.co/go/tools/cmd/staticcheck@latest
- run: staticcheck ./...`,
      right: `# once, locally:
go get -tool honnef.co/go/tools/cmd/staticcheck@latest
# in CI:
go tool staticcheck ./...`,
      explanation: "`@latest` changes underneath you: a new linter release can fail every open PR with no code change, and you can't reproduce an old build. A `tool` directive pins the version in `go.mod`, where updates are reviewed.",
    },
    {
      title: 'A pipeline that only lives in the CI config',
      explanation: "If the steps exist only in workflow YAML, developers can't run them before pushing and the CI config becomes the only documentation. Put them in `scripts/ci.sh` or a Makefile and have CI invoke it.",
    },
  ],
  bestPractices: [
    "Order stages cheapest-first: format, modules, vet/lint, tests, vulnerability scan, build.",
    "Run tests with `-race` (and `-shuffle=on`) in CI; run `go mod tidy -diff` so go.mod/go.sum stay honest.",
    "Pin linters and scanners with go.mod `tool` directives and run them with `go tool`.",
    "Keep the pipeline in a repo script that CI calls, so local and CI runs match.",
    "Cache modules and build outputs, and parallelize independent stages to keep feedback under a few minutes.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'Which command fails CI when `go.mod` or `go.sum` is out of sync with the code\'s imports, without modifying the files?',
      options: ['go mod verify', 'go mod tidy -diff', 'go vet ./...', 'go list -m all'],
      answer: 1,
      explanation: "`go mod tidy -diff` (Go 1.23) prints the needed changes as a diff and exits non-zero if there are any. `go mod verify` checks downloaded modules against `go.sum`, a different problem.",
    },
    {
      kind: 'findbug',
      prompt: 'This CI script always passes the format check, even for badly formatted code. Click the faulty line.',
      code: `#!/usr/bin/env bash
set -euo pipefail
gofmt -l .
go vet ./...
go test -race ./...`,
      bugLines: [3],
      explanation: "`gofmt -l` lists files but exits 0. Use `test -z \"$(gofmt -l .)\"` or capture the output and fail when it's non-empty.",
    },
    {
      kind: 'mcq',
      prompt: 'What does `go test -race` guarantee?',
      options: [
        'The code has no data races',
        'Any data race that occurs during the test run is reported',
        'Goroutines run in a deterministic order',
        'Tests run faster because of instrumentation',
      ],
      answer: 1,
      explanation: "The race detector is dynamic: it reports races in code paths the tests actually execute concurrently. Code that isn't exercised, or never runs concurrently in tests, can still race in production.",
    },
    {
      kind: 'predict',
      prompt: 'What does this tiny format check print?',
      code: `package main

import (
	"bytes"
	"fmt"
	"go/format"
)

func main() {
	for _, src := range []string{
		"package p\\n\\nvar x = 1\\n",
		"package p\\nvar  x=1\\n",
	} {
		out, err := format.Source([]byte(src))
		fmt.Println(bytes.Equal(out, []byte(src)), err)
	}
}`,
      answer: `true <nil>
false <nil>`,
      explanation: "The first source is already gofmt-clean. The second parses fine but gofmt would add a blank line after the package clause and normalize the spacing in `var  x=1`.",
    },
  ],
  exercises: [
    {
      id: 'l7-cicd-pipeline-ex1',
      title: 'A coverage gate',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Implement `checkCoverage(report, minPct)`, which reads the output of `go tool cover -func=cover.out` and gates on the total. The last line looks like this (fields separated by tabs):",
        fence(`total:					(statements)	71.4%`, 'text'),
        "- Find the line whose first field is `total:` and parse its last field as a percentage.\n- Return the percentage and `nil` if it is at least `minPct`.\n- Below the minimum, return the percentage and an error showing both values with one decimal, for example `coverage 71.4% is below the 80.0% minimum`.\n- Return an error if there is no total line or the number doesn't parse.",
      ),
      starter: `package main

import "fmt"

// checkCoverage reads the output of \`go tool cover -func=cover.out\`
// and returns an error if the total is below minPct (a percentage).
func checkCoverage(report string, minPct float64) (float64, error) {
	// TODO: find the line starting with "total:", parse its last field
	// (e.g. "71.4%"), and compare it with minPct.
	return 0, nil
}

func main() {
	report := "example.com/shop/price/price.go:6:\\tTotal\\t\\t83.3%\\n" +
		"example.com/shop/price/price.go:18:\\tLabel\\t\\t0.0%\\n" +
		"total:\\t\\t\\t\\t\\t(statements)\\t71.4%\\n"
	fmt.Println(checkCoverage(report, 70))
	fmt.Println(checkCoverage(report, 80))
}`,
      solution: `package main

import (
	"fmt"
	"strconv"
	"strings"
)

// checkCoverage reads the output of \`go tool cover -func=cover.out\`
// and returns an error if the total is below minPct (a percentage).
func checkCoverage(report string, minPct float64) (float64, error) {
	for _, line := range strings.Split(report, "\\n") {
		fields := strings.Fields(line)
		if len(fields) == 3 && fields[0] == "total:" {
			pct, err := strconv.ParseFloat(strings.TrimSuffix(fields[2], "%"), 64)
			if err != nil {
				return 0, fmt.Errorf("bad total %q: %w", fields[2], err)
			}
			if pct < minPct {
				return pct, fmt.Errorf("coverage %.1f%% is below the %.1f%% minimum", pct, minPct)
			}
			return pct, nil
		}
	}
	return 0, fmt.Errorf("no total line in coverage report")
}

func main() {
	report := "example.com/shop/price/price.go:6:\\tTotal\\t\\t83.3%\\n" +
		"example.com/shop/price/price.go:18:\\tLabel\\t\\t0.0%\\n" +
		"total:\\t\\t\\t\\t\\t(statements)\\t71.4%\\n"
	fmt.Println(checkCoverage(report, 70))
	fmt.Println(checkCoverage(report, 80))
}`,
      hints: [
        "`strings.Fields(line)` splits on runs of tabs and spaces; the total line has exactly three fields.",
        "`strconv.ParseFloat(strings.TrimSuffix(f, \"%\"), 64)` turns `71.4%` into `71.4`.",
        "`fmt.Errorf(\"coverage %.1f%% is below the %.1f%% minimum\", pct, minPct)`: `%%` prints a literal percent sign.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"strings"
	"testing"
)

const report = "example.com/shop/price/price.go:6:\\tTotal\\t\\t83.3%\\n" +
	"example.com/shop/price/price.go:18:\\tLabel\\t\\t0.0%\\n" +
	"total:\\t\\t\\t\\t\\t(statements)\\t71.4%\\n"

func TestPasses(t *testing.T) {
	pct, err := checkCoverage(report, 70)
	if err != nil || pct != 71.4 {
		t.Fatalf("got (%v, %v), want (71.4, nil)", pct, err)
	}
	if _, err := checkCoverage(report, 71.4); err != nil {
		t.Fatalf("exactly at the minimum should pass, got %v", err)
	}
}

func TestBelowMinimum(t *testing.T) {
	pct, err := checkCoverage(report, 80)
	if err == nil {
		t.Fatal("want an error below the minimum")
	}
	if pct != 71.4 {
		t.Errorf("pct = %v, want 71.4 even on failure", pct)
	}
	if !strings.Contains(err.Error(), "71.4%") || !strings.Contains(err.Error(), "80.0%") {
		t.Errorf("error %q should show both 71.4%% and 80.0%%", err)
	}
}

func TestIgnoresFunctionLines(t *testing.T) {
	// A function line must not be mistaken for the total.
	r := "x.go:1:\\ttotal\\t\\t10.0%\\ntotal:\\t(statements)\\t95.0%\\n"
	if pct, err := checkCoverage(r, 90); err != nil || pct != 95 {
		t.Fatalf("got (%v, %v), want (95, nil)", pct, err)
	}
}

func TestMissingTotal(t *testing.T) {
	if _, err := checkCoverage("no tests ran\\n", 50); err == nil {
		t.Fatal("want an error when there is no total line")
	}
	if _, err := checkCoverage("total:\\t(statements)\\tabc%\\n", 50); err == nil {
		t.Fatal("want an error for an unparseable total")
	}
}` },
      expectedOutputDescription: 'All four tests pass.',
    },
  ],
  summary: [
    'A good CI pipeline gives fast, trustworthy feedback; order stages from cheapest to most expensive.',
    'The Go toolchain covers most of it: gofmt, go mod tidy -diff, go vet, go test -race -cover, go build.',
    'Add a linter and govulncheck, pinned with go.mod tool directives and run via go tool.',
    'The race detector needs cgo and only reports races that happen during the run.',
    'Keep the pipeline in a repo script so local and CI runs are identical.',
  ],
  furtherReading: [
    { title: 'cmd/go: Test packages (testing flags)', url: 'https://pkg.go.dev/cmd/go#hdr-Testing_flags', kind: 'official' },
    { title: 'cmd/vet', url: 'https://pkg.go.dev/cmd/vet', kind: 'official' },
    { title: 'Data Race Detector', url: 'https://go.dev/doc/articles/race_detector', kind: 'official' },
    { title: 'Go Modules Reference: tool directive', url: 'https://go.dev/ref/mod#go-mod-file-tool', kind: 'spec' },
    { title: 'Staticcheck', url: 'https://staticcheck.dev/docs/', kind: 'official' },
  ],
  glossary: ['go-vet', 'gofmt', 'race-detector', 'test-coverage', 'go-mod-tidy', 'govulncheck', 'sd-ci'],
  thinking: {
    model:
      'CI is a funnel of filters with the cheapest and most likely to fail at the top. Its job is to tell a developer "safe" or "not safe" within minutes, and to mean it; a pipeline that is slow or flaky trains people to ignore it.',
    questions: [
      'Which checks fail most often, and do they run first?',
      'Does a green build actually prove something: race detector on, tests deterministic, tools pinned?',
      'Can a developer run exactly the same commands locally?',
      'How long does the pipeline take, and where does the time go?',
      'What does each gate protect against, and is any gate there only out of habit?',
    ],
    approach: [
      'List the checks: format, tidy, vet, lint, build, test with race and coverage, vulnerability scan.',
      'Order them by cost and failure rate, and run independent slow ones in parallel.',
      'Put the commands in one repo script or Makefile target that CI calls.',
      'Pin tool versions with `tool` directives in `go.mod` and run them with `go tool`.',
      'Track duration and flake rate, and regularly fix the worst offender.',
    ],
    rulesOfThumb: [
      '`gofmt -l` exits 0 even when files are unformatted; fail on non-empty output.',
      'Run tests with `-race` in CI; it needs cgo and only finds races the tests actually exercise.',
      'Aim for feedback in about ten minutes or less; beyond that people switch context and stop watching.',
      'Treat a flaky test as a broken test: quarantine it with an owner rather than retrying it into green.',
    ],
    misconceptions: [
      {
        myth: 'More tools in CI means more safety.',
        reality: 'Every check costs time and noise. A small set of fast, trustworthy checks catches more, because people act on it.',
      },
      {
        myth: 'A coverage percentage measures test quality.',
        reality: 'It shows which lines ran, not whether behaviour was checked. Use it to find untested areas, and gate on drops rather than on an arbitrary number.',
      },
    ],
    models: ['short-feedback-loops', 'name-the-tradeoff'],
  },
}
