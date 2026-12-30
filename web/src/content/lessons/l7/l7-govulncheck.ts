import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l7c.ts'

export const lesson: Lesson = {
  id: 'l7-govulncheck',
  moduleId: 'l7-m22-vulnerability-management',
  title: 'Scanning with govulncheck',
  minutes: 12,
  objectives: [
    'Explain how govulncheck uses the Go vulnerability database and reachability analysis',
    'Read a govulncheck report: symbol, package and module results',
    'Decide what to do about each finding: upgrade, stop calling, or accept for now',
    'Run govulncheck in CI and on built binaries, and process its JSON output',
  ],
  skills: ['security', 'production'],
  intro: md(
    "Your service depends on dozens of modules and on the standard library, and some versions of them have known vulnerabilities. Generic dependency scanners match module versions against advisories and report everything, so teams drown in alerts for code they never execute and learn to ignore them.",
    "`govulncheck` (`golang.org/x/vuln/cmd/govulncheck`) is the Go team's scanner. It uses the curated **Go vulnerability database** (vuln.go.dev), whose entries list not just affected module versions but the affected **packages and functions**. It then analyses your code's call graph and reports, first and loudly, only the vulnerabilities your code can actually reach. That reachability is what makes its output actionable.",
  ),
  analogy: md(
    "A product recall says \"airbags in cars built in March may fail\". A generic scanner tells every owner of any car from that maker. govulncheck checks your car's build date (module version), whether it has that airbag fitted (you import the package), and whether the wiring actually connects to it (your code calls the function). Only the last group gets \"take it to the garage today\"; the others get an informational letter.",
  ),
  internals: md(
    "### Data: the Go vulnerability database",
    "Each entry (IDs like `GO-2021-0113`) is in OSV format and lists the affected module, version ranges, the fixed version, and the vulnerable packages and **symbols**. The Go security team curates them from CVEs, GitHub advisories and direct reports. govulncheck sends the database only the module paths it needs to look up, never your code.",
    "### Analysis: three scan levels",
    "With the default `-scan symbol` on source (`govulncheck ./...`), it builds a call graph from your packages and reports, in three sections:",
    "- **Symbol results**: your code has a call path to a vulnerable function. These are the findings to act on. They include an example trace such as `main.go:12:29: vuln.main calls language.Parse`.\n- **Package results**: you import a vulnerable package but no path reaches the vulnerable symbol.\n- **Module results**: you require a vulnerable module but don't import the affected package.",
    "`-scan package` or `-scan module` stop earlier (faster, noisier). The analysis is conservative for interface and function-value calls (possible false positives) and can't see calls made through `reflect` or `unsafe` (possible false negatives).",
    "### Binaries",
    "`govulncheck -mode binary ./api` inspects a compiled Go binary's embedded module information and symbol table. It can't show call traces, but it tells you which deployed artifacts contain a vulnerable function, which is useful for images built long ago.",
    "### Exit codes",
    "In the default text mode, govulncheck exits with status **3** if it finds vulnerabilities your code is affected by (symbol results in a source scan) and 0 otherwise, so a CI step fails naturally. With `-format json`, `sarif` or `openvex` it exits 0 regardless, since you're expected to process the output yourself.",
  ),
  deepDive: md(
    "### Recorded output",
    "This is the module from the official [govulncheck tutorial](https://go.dev/doc/tutorial/govulncheck) (`golang.org/x/text` pinned to `v0.3.5`), scanned for this lesson with govulncheck v1.11.0, Go 1.27.5 and the database as of 2026-12-16. The tutorial page shows older output; wording and the number of findings change as tools and the database evolve.",
    fence(`$ govulncheck ./...
=== Symbol Results ===

Vulnerability #1: GO-2021-0113
    Out-of-bounds read in golang.org/x/text/language
  More info: https://pkg.go.dev/vuln/GO-2021-0113
  Module: golang.org/x/text
    Found in: golang.org/x/text@v0.3.5
    Fixed in: golang.org/x/text@v0.3.7
    Example traces found:
      #1: main.go:12:29: vuln.main calls language.Parse

Your code is affected by 1 vulnerability from 1 module.
This scan also found 1 vulnerability in packages you import and 2
vulnerabilities in modules you require, but your code doesn't appear to call
these vulnerabilities.
Use '-show verbose' for more details.
$ echo $?
3`, 'text'),
    "`-show verbose` adds the package and module sections:",
    fence(`=== Package Results ===

Vulnerability #1: GO-2022-1059
    Denial of service via crafted Accept-Language header in
    golang.org/x/text/language
  More info: https://pkg.go.dev/vuln/GO-2022-1059
  Module: golang.org/x/text
    Found in: golang.org/x/text@v0.3.5
    Fixed in: golang.org/x/text@v0.3.8

=== Module Results ===

Vulnerability #1: GO-2026-6629
    Panic parsing crafted input in x/text/secure/precis in golang.org/x/text
  ...
    Fixed in: golang.org/x/text@v0.41.0

Vulnerability #2: GO-2026-5970
    Infinite loop on invalid input in golang.org/x/text
  ...
    Fixed in: golang.org/x/text@v0.39.0`, 'text'),
    "### Acting on a report",
    "1. **Symbol results first.** Read the advisory: does the vulnerable behaviour apply to how you call it (for example, untrusted input)?\n2. **Upgrade** the module to at least the fixed version: `go get golang.org/x/text@v0.41.0` here fixes all four in one step, then `go mod tidy` and run the tests. For standard-library findings, upgrade Go itself (the `toolchain` line, the CI image and the build image).\n3. If no fix exists, **stop calling** the vulnerable function or add mitigations (input limits), and track it.\n4. Package and module results are lower priority, but the cheapest fix is usually the same upgrade.",
    "### In CI",
    "Run `govulncheck ./...` (or `golang/govulncheck-action@v1`) on every PR **and on a schedule**: new advisories appear for code that hasn't changed. Scan release binaries too (`-mode binary`) to know which running versions are affected. There's no built-in way to suppress a finding, so if you must ship with one, document the decision outside the tool.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"encoding/json"
	"fmt"
	"io"
	"maps"
	"slices"
	"strings"
)

// Recorded: govulncheck -format json ./... (govulncheck v1.11.0, Go 1.27.5)
// on the module from the official govulncheck tutorial. Config and OSV
// messages are omitted; finding messages are verbatim.
const stream = \`{"finding":{"osv":"GO-2021-0113","fixed_version":"v0.3.7","trace":[{"module":"golang.org/x/text","version":"v0.3.5"}]}}
{"finding":{"osv":"GO-2022-1059","fixed_version":"v0.3.8","trace":[{"module":"golang.org/x/text","version":"v0.3.5"}]}}
{"finding":{"osv":"GO-2026-5970","fixed_version":"v0.39.0","trace":[{"module":"golang.org/x/text","version":"v0.3.5"}]}}
{"finding":{"osv":"GO-2026-6629","fixed_version":"v0.41.0","trace":[{"module":"golang.org/x/text","version":"v0.3.5"}]}}
{"finding":{"osv":"GO-2021-0113","fixed_version":"v0.3.7","trace":[{"module":"golang.org/x/text","version":"v0.3.5","package":"golang.org/x/text/language"}]}}
{"finding":{"osv":"GO-2022-1059","fixed_version":"v0.3.8","trace":[{"module":"golang.org/x/text","version":"v0.3.5","package":"golang.org/x/text/language"}]}}
{"finding":{"osv":"GO-2021-0113","fixed_version":"v0.3.7","trace":[{"module":"golang.org/x/text","version":"v0.3.5","package":"golang.org/x/text/language","function":"Parse","position":{"filename":"language/parse.go","offset":1121,"line":33,"column":6}},{"module":"vuln.tutorial","package":"vuln.tutorial","function":"main","position":{"filename":"main.go","offset":147,"line":12,"column":29}}]}}
\`

type frame struct {
	Module   string \`json:"module"\`
	Version  string \`json:"version"\`
	Package  string \`json:"package"\`
	Function string \`json:"function"\`
}

type message struct {
	Finding *struct {
		OSV          string  \`json:"osv"\`
		FixedVersion string  \`json:"fixed_version"\`
		Trace        []frame \`json:"trace"\`
	} \`json:"finding"\`
}

// level reports how precisely a finding was located.
func level(trace []frame) int {
	switch {
	case trace[0].Function != "":
		return 3 // symbol: your code calls the vulnerable function
	case trace[0].Package != "":
		return 2 // package: you import the vulnerable package
	default:
		return 1 // module: you only require the module
	}
}

func main() {
	best := map[string]int{} // OSV id -> most precise level seen
	fixed := map[string]string{}
	dec := json.NewDecoder(strings.NewReader(stream))
	for {
		var m message
		if err := dec.Decode(&m); err == io.EOF {
			break
		} else if err != nil {
			fmt.Println("decode:", err)
			return
		}
		if f := m.Finding; f != nil && len(f.Trace) > 0 {
			best[f.OSV] = max(best[f.OSV], level(f.Trace))
			fixed[f.OSV] = f.Trace[0].Module + "@" + f.FixedVersion
		}
	}
	names := []string{"", "module", "package", "symbol"}
	for _, id := range slices.Sorted(maps.Keys(best)) {
		action := "informational"
		if best[id] == 3 {
			action = "FIX NOW"
		}
		fmt.Printf("%-13s %-8s fixed in %-26s %s\\n", id, names[best[id]], fixed[id], action)
	}
}`,
    expectedOutput: `GO-2021-0113  symbol   fixed in golang.org/x/text@v0.3.7   FIX NOW
GO-2022-1059  package  fixed in golang.org/x/text@v0.3.8   informational
GO-2026-5970  module   fixed in golang.org/x/text@v0.39.0  informational
GO-2026-6629  module   fixed in golang.org/x/text@v0.41.0  informational`,
  },
  walkthrough: [
    { lines: [12, 22], text: "Real `finding` messages from govulncheck's JSON stream. In symbol mode it emits module-level findings first, then package-level, then symbol-level ones as the analysis gets more precise, so one vulnerability can appear several times." },
    { lines: [24, 37], text: "Just the fields we need from the documented message format: `osv`, `fixed_version` and `trace`. The trace runs from the vulnerable symbol (first frame) to your code (last frame)." },
    { lines: [39, 49], text: "How precise a finding is depends on the first frame: a `function` means a reachable symbol, only a `package` means an import, only a `module` means a requirement." },
    { lines: [51, 67], text: "Decode the stream and keep the most precise level per vulnerability. `max` is the Go 1.21 builtin." },
    { lines: [68, 75], text: "Sorted output: only GO-2021-0113 is reached from `main.go`. All four are fixed by one upgrade to the highest fixed version, v0.41.0, which is what the exercise computes." },
  ],
  mistakes: [
    {
      title: 'Treating every finding as equally urgent (or ignoring them all)',
      explanation: "A list of 40 module-level matches trains people to ignore the scanner. Triage by the symbol results: those are reachable from your code. Still schedule the upgrades for the rest, since your call graph changes over time.",
    },
    {
      title: 'Running govulncheck only when code changes',
      wrong: `on:
  pull_request:`,
      right: `on:
  pull_request:
  schedule:
    - cron: '0 6 * * 1'   # weekly`,
      explanation: "Vulnerabilities are published for code you already shipped. A scan that only runs on PRs misses new advisories against an unchanged `main`. Add a scheduled run (and scan deployed binaries).",
    },
    {
      title: 'Upgrading the dependency but not the Go toolchain',
      explanation: "Many findings are in the standard library (`net/http`, `crypto/tls`, `encoding/...`), fixed in Go point releases. Bumping modules does nothing for those. Update the `go`/`toolchain` lines, the `golang:` build image and the CI Go version, then rebuild and redeploy.",
    },
    {
      title: 'Expecting -format json to fail the build',
      wrong: `- run: govulncheck -format json ./... > vulns.json`,
      right: `- run: govulncheck ./...            # exits 3 on findings
- run: govulncheck -format sarif ./... > vulns.sarif  # for upload`,
      explanation: "With JSON, SARIF or OpenVEX output govulncheck exits 0 even when it finds vulnerabilities. Either gate on the text-mode exit code or check the findings yourself.",
    },
  ],
  bestPractices: [
    "Run `govulncheck ./...` in CI on every change and on a schedule; also scan release binaries with `-mode binary`.",
    "Act on symbol results first; read the advisory to understand exploitability.",
    "Fix by upgrading to at least the fixed version, often the highest fixed version across findings for that module.",
    "Keep the Go toolchain current: standard-library fixes ship in point releases.",
    "Record any decision to ship with a known finding, since govulncheck has no suppression mechanism.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'govulncheck reports GO-2022-1059 under "Package Results". What does that mean?',
      options: [
        'Your code calls the vulnerable function',
        'You import the vulnerable package, but no call path to the vulnerable symbol was found',
        'The module is in go.mod but you do not import the package',
        'The vulnerability has no fix',
      ],
      answer: 1,
      explanation: "Symbol results mean a reachable call path; package results mean an import without a path to the symbol; module results mean the module is required but the package isn't imported.",
    },
    {
      kind: 'mcq',
      prompt: 'Which CI step fails when vulnerable code is reachable?',
      options: [
        '`govulncheck -format json ./...`',
        '`govulncheck ./...`',
        '`govulncheck -format sarif ./...`',
        'All of them',
      ],
      answer: 1,
      explanation: "Text mode exits 3 when your code is affected. The machine-readable formats exit 0 so you can collect the report.",
    },
    {
      kind: 'mcq',
      prompt: 'Which of these can make govulncheck miss a reachable vulnerability in source mode?',
      options: [
        'Calling the vulnerable function through an interface',
        'Calling it only via reflect',
        'Calling it from a test file when -test is set',
        'Calling it from another package in your module',
      ],
      answer: 1,
      explanation: "Calls through `reflect` (and some `unsafe` tricks) are invisible to static analysis. Interface calls are handled conservatively, which can produce false positives rather than misses.",
    },
    {
      kind: 'predict',
      prompt: 'Comparing versions as strings is a classic bug. What does this print?',
      code: `package main

import "fmt"

func main() {
	a, b := "v0.3.8", "v0.10.0"
	fmt.Println(a > b, len(a) > len(b))
}`,
      answer: `true false`,
      explanation: "String comparison is byte by byte: at index 3, `'3'` > `'1'`, so `\"v0.3.8\" > \"v0.10.0\"` is true even though v0.10.0 is the newer version. Compare the numeric parts instead, as in the exercise.",
    },
  ],
  exercises: [
    {
      id: 'l7-govulncheck-ex1',
      title: 'One upgrade to fix them all',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Given the `fixed_version` values of all findings for one module, find the lowest version that fixes every one of them, which is the **highest** of the fixed versions.",
        "Implement `upgradeTarget(fixed)`: compare `vMAJOR.MINOR.PATCH` versions **numerically** (use the provided `parse`). Return an error for an empty list, an empty string (govulncheck leaves `fixed_version` empty when no fix exists) or a malformed version.",
      ),
      starter: `package main

import (
	"fmt"
	"strconv"
	"strings"
)

// parse splits "vMAJOR.MINOR.PATCH" into numbers.
func parse(v string) ([3]int, bool) {
	var n [3]int
	parts := strings.Split(strings.TrimPrefix(v, "v"), ".")
	if !strings.HasPrefix(v, "v") || len(parts) != 3 {
		return n, false
	}
	for i, p := range parts {
		x, err := strconv.Atoi(p)
		if err != nil || x < 0 {
			return n, false
		}
		n[i] = x
	}
	return n, true
}

// upgradeTarget returns the lowest version that fixes every finding:
// the highest of the fixed versions, compared numerically.
// An empty fixed version means "no fix available" and is reported as an error.
func upgradeTarget(fixed []string) (string, error) {
	// TODO: reject empty input, "" entries and bad versions; return the
	// highest version, comparing MAJOR, MINOR, PATCH numerically (use parse).
	if len(fixed) == 0 {
		return "", fmt.Errorf("no fixed versions given")
	}
	return fixed[len(fixed)-1], nil
}

func main() {
	fmt.Println(upgradeTarget([]string{"v0.3.7", "v0.3.8", "v0.39.0", "v0.41.0"}))
	fmt.Println(upgradeTarget([]string{"v0.3.8", "v0.10.0"}))
	fmt.Println(upgradeTarget([]string{"v1.2.3", ""}))
}`,
      solution: `package main

import (
	"fmt"
	"slices"
	"strconv"
	"strings"
)

// parse splits "vMAJOR.MINOR.PATCH" into numbers.
func parse(v string) ([3]int, bool) {
	var n [3]int
	parts := strings.Split(strings.TrimPrefix(v, "v"), ".")
	if !strings.HasPrefix(v, "v") || len(parts) != 3 {
		return n, false
	}
	for i, p := range parts {
		x, err := strconv.Atoi(p)
		if err != nil || x < 0 {
			return n, false
		}
		n[i] = x
	}
	return n, true
}

// upgradeTarget returns the lowest version that fixes every finding:
// the highest of the fixed versions, compared numerically.
// An empty fixed version means "no fix available" and is reported as an error.
func upgradeTarget(fixed []string) (string, error) {
	if len(fixed) == 0 {
		return "", fmt.Errorf("no fixed versions given")
	}
	best := ""
	var bestN [3]int
	for _, v := range fixed {
		if v == "" {
			return "", fmt.Errorf("a finding has no fix available")
		}
		n, ok := parse(v)
		if !ok {
			return "", fmt.Errorf("bad version %q", v)
		}
		if best == "" || slices.Compare(n[:], bestN[:]) > 0 {
			best, bestN = v, n
		}
	}
	return best, nil
}

func main() {
	fmt.Println(upgradeTarget([]string{"v0.3.7", "v0.3.8", "v0.39.0", "v0.41.0"}))
	fmt.Println(upgradeTarget([]string{"v0.3.8", "v0.10.0"}))
	fmt.Println(upgradeTarget([]string{"v1.2.3", ""}))
}`,
      hints: [
        "Loop over `fixed`, calling `parse(v)` and returning an error when `v == \"\"` or `!ok`.",
        "Keep the best version and its parsed `[3]int`. `slices.Compare(n[:], bestN[:]) > 0` compares two versions numerically, part by part.",
        "String comparison gets `v0.3.8` vs `v0.10.0` wrong, which is exactly what the tests check.",
      ],
      check: { type: 'test', testCode: `package main

import "testing"

func TestUpgradeTarget(t *testing.T) {
	tests := []struct {
		fixed []string
		want  string
	}{
		{[]string{"v0.3.7"}, "v0.3.7"},
		{[]string{"v0.3.7", "v0.3.8", "v0.39.0", "v0.41.0"}, "v0.41.0"},
		{[]string{"v0.10.0", "v0.3.8"}, "v0.10.0"}, // numeric, not string order
		{[]string{"v0.3.10", "v0.3.9"}, "v0.3.10"},
		{[]string{"v2.0.0", "v1.99.99"}, "v2.0.0"},
		{[]string{"v1.4.2", "v1.4.2"}, "v1.4.2"},
	}
	for _, tt := range tests {
		got, err := upgradeTarget(tt.fixed)
		if err != nil || got != tt.want {
			t.Errorf("upgradeTarget(%q) = %q, %v; want %q, nil", tt.fixed, got, err, tt.want)
		}
	}
}

func TestUpgradeTargetErrors(t *testing.T) {
	for _, fixed := range [][]string{nil, {"v1.2.3", ""}, {"1.2.3"}, {"v1.2"}, {"v1.x.3"}} {
		if got, err := upgradeTarget(fixed); err == nil {
			t.Errorf("upgradeTarget(%q) = %q, want an error", fixed, got)
		}
	}
}` },
      expectedOutputDescription: '`TestUpgradeTarget` and `TestUpgradeTargetErrors` pass.',
    },
  ],
  summary: [
    'govulncheck matches your dependencies against the curated Go vulnerability database, down to vulnerable functions.',
    'Symbol results (reachable calls) are what to fix first; package and module results are informational.',
    'Text mode exits 3 when your code is affected; JSON, SARIF and OpenVEX output exit 0.',
    'Fix by upgrading to a fixed version, and keep the Go toolchain current for standard-library fixes.',
    'Scan on every change, on a schedule, and on release binaries with -mode binary.',
  ],
  furtherReading: [
    { title: 'Tutorial: Find and fix vulnerable dependencies with govulncheck', url: 'https://go.dev/doc/tutorial/govulncheck', kind: 'tutorial' },
    { title: 'Go Vulnerability Management', url: 'https://go.dev/doc/security/vuln/', kind: 'official' },
    { title: 'govulncheck command documentation', url: 'https://pkg.go.dev/golang.org/x/vuln/cmd/govulncheck', kind: 'package' },
    { title: 'Go blog: Vulnerability Management for Go', url: 'https://go.dev/blog/vuln', kind: 'blog' },
    { title: 'golang/govulncheck-action', url: 'https://github.com/golang/govulncheck-action', kind: 'repo' },
  ],
  glossary: ['govulncheck', 'module', 'sd-sbom'],
  thinking: {
    model:
      'A vulnerability in a module you import is a fire in a building you own; the question is whether any of your doors lead to that room. govulncheck walks your call graph to answer it: a symbol-level finding is an open door, and a module-level one is a locked room you should still renovate soon.',
    questions: [
      'Is this a symbol-level finding (my code reaches the vulnerable function) or only a package or module match?',
      'Is a fixed version available, and is the fix in a dependency or in the standard library (the Go toolchain)?',
      'Is the binary actually deployed affected, not just the source on main?',
      'Does CI fail on reachable findings, and is there also a scheduled scan?',
    ],
    approach: [
      'Run `govulncheck ./...` and read the symbol results first.',
      'For each, find the fixed version and upgrade with `go get`, or move to a newer Go toolchain for standard-library fixes.',
      'If no fix exists, see whether you can stop calling the vulnerable function, and record the decision.',
      'Rerun to confirm, then scan the release artifact with `-mode binary`.',
      'Schedule a daily scan so new advisories surface without any code change.',
    ],
    rulesOfThumb: [
      'Fix symbol results now; schedule package and module results with routine updates.',
      'Many findings are in the standard library; the fix is a newer Go toolchain and a rebuilt image.',
      'Gate CI on text mode\'s exit code 3; JSON and SARIF output always exit 0.',
    ],
    misconceptions: [
      {
        myth: 'No new commits means no new vulnerabilities.',
        reality: 'The database changes daily, so unchanged code can become affected overnight. That is why scheduled scans matter.',
      },
      {
        myth: 'An unreachable finding can be ignored forever.',
        reality: 'Reachability can change with your next commit. Unreachable findings are lower priority, not no priority.',
      },
    ],
    models: ['think-like-an-attacker', 'short-feedback-loops'],
  },
}
