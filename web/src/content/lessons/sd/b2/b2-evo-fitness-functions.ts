import type { Lesson } from '../../../../types/content.ts'
import { fence, md } from './md.ts'

export const lesson: Lesson = {
  id: 'b2-evo-fitness-functions',
  moduleId: 'b2-m8-evolution',
  title: 'Guarding architecture with fitness functions',
  minutes: 12,
  glossary: ['sd-fitness-function', 'sd-dependency-rule', 'sd-quality-attribute', 'sd-acyclic-dependencies'],
  objectives: [
    'Define an architectural fitness function and give examples for structure, performance and compatibility',
    'Write a Go test that enforces a dependency rule by parsing import declarations',
    'Turn a latency budget and an API-compatibility rule into automated checks that run in CI',
    'Decide which properties deserve a fitness function and where it should run',
  ],
  skills: ['architecture', 'testing', 'production'],
  intro: md(
    "Every architecture decision you have made in this level (the domain does not import SQL, the public API stays backward compatible, checkout answers within 250 ms) is a **property the system should keep**. Written down in an ADR or a wiki, such a property erodes: one urgent fix imports `database/sql` into the domain, one refactor renames an exported function, and nobody notices until something breaks.",
    "An **architectural fitness function**, as defined in *Building Evolutionary Architectures* (Neal Ford, Rebecca Parsons, Patrick Kua), \"provides an objective integrity assessment of some architectural characteristic(s)\". In practice it is an automated check with a pass/fail answer: a test that fails when a forbidden import appears, a CI step that fails when an exported identifier disappears, an alert when p99 latency exceeds its budget.",
    "The idea is the same one you already use for behaviour: unit tests stop functional regressions. Fitness functions stop **architectural** regressions, so the architecture can keep evolving without silently losing the qualities you chose it for.",
  ),
  analogy: md(
    "A building has a structural engineer's design, but it also has smoke detectors, load limits on lifts and periodic inspections. The design documents say what should be true; the detectors and inspections **check** that it still is, years after the architect left.",
    "Some checks run once at a gate (an inspection before occupancy, like a CI test on every pull request). Others run all the time (a smoke detector, like a production latency alert). Fitness functions come in both kinds.",
  ),
  visual: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Package dependencies: the red line a fitness test catches',
        design: {
          nodes: [
            { id: 'api', kind: 'go-service', label: 'httpapi (driving adapter)', x: 140, y: 300, config: { 'may import': 'net/http, orders, billing' } },
            { id: 'orders', kind: 'go-service', label: 'orders (domain)', x: 420, y: 170, config: { rule: 'no database/sql, net/http or adapters' } },
            { id: 'billing', kind: 'go-service', label: 'billing (domain)', x: 420, y: 430, config: { rule: 'no database/sql, net/http or adapters', status: 'VIOLATION: imports database/sql' } },
            { id: 'pg', kind: 'go-service', label: 'postgres (driven adapter)', x: 690, y: 300, config: { implements: 'orders.Repository, billing.Ledger' } },
            { id: 'db', kind: 'postgres', label: 'Postgres', x: 900, y: 300 },
          ],
          edges: [
            { id: 'a-o', from: 'api', to: 'orders', protocol: 'tcp', label: 'imports (allowed)' },
            { id: 'a-b', from: 'api', to: 'billing', protocol: 'tcp', label: 'imports (allowed)' },
            { id: 'b-o', from: 'billing', to: 'orders', protocol: 'tcp', label: 'imports (allowed)' },
            { id: 'b-db', from: 'billing', to: 'db', protocol: 'sql', label: 'database/sql in the domain (forbidden)' },
            { id: 'p-db', from: 'pg', to: 'db', protocol: 'sql' },
          ],
        },
      },
    },
    caption: md(
      "Here edges are **import relationships** inside one Go module, not network calls. The rule from the hexagonal lesson says domain packages talk to storage only through ports implemented by the `postgres` adapter. Someone added a direct `database/sql` query to `billing`. Code review can miss this; a fitness test that parses imports cannot. (The `postgres` adapter is drawn unconnected to the domain because it imports the domain's port types, an arrow pointing inward that is omitted for clarity.)",
    ),
  },
  internals: md(
    "### Kinds of fitness function",
    "Ford, Parsons and Kua classify them along a few axes. The useful ones in day-to-day work:",
    "- **Atomic vs holistic.** Atomic checks one characteristic in isolation (an import rule). Holistic checks several interacting ones together (latency *while* a security scanner and failover are active).\n- **Triggered vs continual.** Triggered run on an event: every commit, every release. Continual run all the time in production: an SLO alert, a synthetic probe.\n- **Static vs dynamic.** Static have a fixed threshold (no forbidden imports, p99 < 250 ms). Dynamic thresholds depend on context (allowed latency scales with load).",
    "### What to guard, with examples in Go",
    "- **Structure / dependency rules.** \"Domain packages import no infrastructure\", \"no import cycles between modules\", \"only `cmd/` imports the composition root\". Implement with `go/parser` (imports only) in a test, `go list -deps -json ./...`, or the `golang.org/x/tools/go/packages` loader. Go's own `internal/` directories are a built-in fitness function the compiler enforces.\n- **Compatibility.** \"No exported identifier removed and no signature changed without a major version.\" Tools: `golang.org/x/exp/apidiff` and `gorelease`; for HTTP and gRPC, compare OpenAPI or protobuf descriptors against the last release.\n- **Performance budgets.** \"Checkout p99 ≤ 250 ms at 200 requests per second\" from a load test in CI (triggered), and the same objective as an SLO alert in production (continual).\n- **Operability and security.** Every service exposes `/healthz`, no dependency has a known vulnerability (`govulncheck`), containers do not run as root.",
    "### Properties of a good fitness function",
    "It is **objective** (pass/fail, no judgment), **fast enough** to run where it matters (structure checks on every commit, a 20-minute load test nightly), **owned** (someone fixes or updates it) and **traceable** to the decision it protects (link the ADR in the test's comment or failure message).",
  ),
  deepDive: md(
    "### Static checks with `go list`",
    "For a real module you don't need to hand-parse files. `go list` reports each package's imports, and a small test or script can fail on violations:",
    fence(`go list -f '{{.ImportPath}}: {{join .Imports " "}}' ./internal/...`, 'text'),
    "`.Imports` lists direct imports; `.Deps` lists all transitive dependencies, which catches a domain package that reaches `database/sql` through a helper package. Parsing with `go/parser` (as in this lesson's example) works on source text alone and needs no build, which makes it easy to unit-test the rule itself.",
    "### Avoiding false confidence",
    "A fitness function checks only what it encodes. The import rule above does not stop someone passing a `*sql.Tx` hidden in an `any`; the API diff below sees removed names but not changed behaviour. Treat fitness functions as guard rails for the decisions you care most about, not as proof the architecture is good.",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Where fitness functions run: CI gates and production monitors',
        design: {
          nodes: [
            { id: 'dev', kind: 'client', label: 'Pull request', x: 90, y: 300 },
            { id: 'ci', kind: 'worker', label: 'CI: go vet, go test, fitness tests', x: 330, y: 300, config: { trigger: 'every push', schedule: 'nightly load test', checks: 'import rules, API diff, p99 budget' } },
            { id: 'host', kind: 'external-api', label: 'Code host status check', x: 330, y: 110 },
            { id: 'art', kind: 'object-storage', label: 'Release artifacts', x: 580, y: 110 },
            { id: 'lb', kind: 'load-balancer', label: 'Load balancer', x: 580, y: 420, replicas: 2 },
            { id: 'svc', kind: 'go-service', label: 'Checkout service', x: 800, y: 420, replicas: 3 },
            { id: 'mon', kind: 'monitoring', label: 'SLO: p99 ≤ 250 ms (continual)', x: 800, y: 200 },
          ],
          edges: [
            { id: 'd-ci', from: 'dev', to: 'ci', protocol: 'https', label: 'push' },
            { id: 'ci-h', from: 'ci', to: 'host', protocol: 'https', label: 'pass / fail' },
            { id: 'ci-a', from: 'ci', to: 'art', protocol: 's3', label: 'only if all checks pass' },
            { id: 'ci-lb', from: 'ci', to: 'lb', protocol: 'https', label: 'deploy' },
            { id: 'lb-s', from: 'lb', to: 'svc', protocol: 'http' },
            { id: 's-m', from: 'svc', to: 'mon', protocol: 'otlp', async: true, label: 'latency histograms' },
          ],
          flows: [
            {
              id: 'gate', name: 'Triggered: a PR that breaks the dependency rule', steps: [
                { edge: 'd-ci', note: 'billing now imports database/sql' },
                { edge: 'ci-h', note: 'fitness test fails: merge blocked' },
              ],
            },
            {
              id: 'continual', name: 'Continual: the latency budget in production', steps: [
                { edge: 'lb-s', note: 'real traffic' },
                { edge: 's-m', note: 'p99 computed over a window, alert if over budget' },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "Triggered fitness functions run in CI and gate the merge or the release: structure and compatibility checks on every push, the slower load test on a schedule. Continual fitness functions run against production: the same p99 budget becomes an SLO with an alert. A failed gate never produces an artifact; a failed monitor pages someone. (Edges from CI are drawn generically; the deploy step is whatever your CD tool does.)",
    ),
  },
  tradeoffs: md(
    "- **Cost of writing and running them.** A structure check is minutes to write and milliseconds to run, so it belongs on every commit. A realistic load test needs an environment and minutes of runtime, so it runs nightly or before releases, and catches regressions later.\n- **Strictness vs flexibility.** A strict rule stops erosion but also stops a deliberate, good change until someone updates the rule. That friction is intended: changing a fitness function should be a visible decision (ideally with an ADR), not a side effect.\n- **Flaky thresholds.** Performance checks in shared CI runners are noisy. Use generous budgets, compare against a baseline from the same environment, or run them on dedicated hardware; a check that fails randomly gets disabled.\n- **Coverage vs maintenance.** Guard the few properties you would be most upset to lose (dependency direction, public API, latency SLO). Dozens of fine-grained rules become a second codebase nobody wants to maintain.",
    "A rule of thumb: if an ADR says \"we will always/never...\" and violating it is cheap to detect, write the fitness function the same day.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"go/parser"
	"go/token"
	"maps"
	"slices"
	"strconv"
	"strings"
	"time"
)

// The repository, in memory: package path -> source of one file.
var repo = map[string]string{
	"shop/internal/orders": \`package orders

import (
	"errors"
	"shop/internal/money"
)

var ErrEmpty = errors.New("empty order")
var _ = money.Cents(0)
\`,
	"shop/internal/billing": \`package billing

import (
	"database/sql"
	"shop/internal/orders"
)

var _ *sql.DB
var _ = orders.ErrEmpty
\`,
	"shop/internal/postgres": \`package postgres

import "database/sql"

var _ *sql.DB
\`,
}

// Fitness function 1: domain packages must not import infrastructure.
var domain = []string{"shop/internal/orders", "shop/internal/billing", "shop/internal/money"}
var forbidden = []string{"database/sql", "net/http", "shop/internal/postgres"}

func importRule() []string {
	var violations []string
	fset := token.NewFileSet()
	for _, pkg := range slices.Sorted(maps.Keys(repo)) {
		if !slices.Contains(domain, pkg) {
			continue // adapters may import whatever they need
		}
		f, err := parser.ParseFile(fset, pkg+".go", repo[pkg], parser.ImportsOnly)
		if err != nil {
			return []string{err.Error()}
		}
		for _, imp := range f.Imports {
			path, _ := strconv.Unquote(imp.Path.Value)
			for _, bad := range forbidden {
				if path == bad || strings.HasPrefix(path, bad+"/") {
					violations = append(violations, pkg+" imports "+path)
				}
			}
		}
	}
	return violations
}

// Fitness function 2: p99 latency of checkout stays within its budget.
func p99(samples []time.Duration) time.Duration {
	s := slices.Clone(samples)
	slices.Sort(s)
	rank := (99*len(s) + 99) / 100 // nearest rank: ceil(0.99 * n)
	return s[rank-1]
}

func main() {
	failed := 0

	fmt.Println("fitness: domain packages must not import infrastructure")
	if v := importRule(); len(v) > 0 {
		failed++
		for _, msg := range v {
			fmt.Println("  FAIL", msg)
		}
	} else {
		fmt.Println("  PASS")
	}

	// Durations recorded by a load test (fixed here so the run is deterministic).
	var samples []time.Duration
	for i := 1; i <= 98; i++ {
		samples = append(samples, time.Duration(40+i)*time.Millisecond)
	}
	samples = append(samples, 180*time.Millisecond, 900*time.Millisecond)

	budget := 250 * time.Millisecond
	got := p99(samples)
	fmt.Println("fitness: checkout p99 latency <=", budget)
	if got > budget {
		failed++
		fmt.Println("  FAIL p99 =", got)
	} else {
		fmt.Println("  PASS p99 =", got, "max =", slices.Max(samples))
	}

	fmt.Printf("%d of 2 fitness functions failed\\n", failed)
}`,
    expectedOutput: `fitness: domain packages must not import infrastructure
  FAIL shop/internal/billing imports database/sql
fitness: checkout p99 latency <= 250ms
  PASS p99 = 180ms max = 900ms
1 of 2 fitness functions failed`,
  },
  walkthrough: [
    { lines: [14, 42], text: "A tiny **repository in memory**: three packages with their import blocks. In a real project the check reads files from disk or asks `go list`; the rule logic is the same." },
    { lines: [44, 46], text: "The **rule** as data: which packages are domain, and which imports are forbidden for them. Keeping the rule declarative makes it easy to review and to link to the ADR that motivated it." },
    { lines: [48, 69], text: "`parser.ParseFile` with `parser.ImportsOnly` stops after the import block, so it is cheap. Each import path is a quoted string literal, hence `strconv.Unquote`. Forbidden prefixes match whole path segments. Packages are visited in sorted order so the report is deterministic." },
    { lines: [71, 77], text: "The **nearest-rank percentile**: sort a copy, take the value at rank ⌈0.99·n⌉. Integer arithmetic `(99*n + 99) / 100` computes the ceiling without floats." },
    { lines: [82, 90], text: "Fitness function 1 runs and reports the violation in `billing`. In a `_test.go` file this would be `t.Errorf` per violation, failing the CI job." },
    { lines: [92, 107], text: "Fitness function 2 checks fixed load-test samples against a 250 ms p99 budget. 99 of 100 requests are at most 180 ms, so it passes even though one request took 900 ms: a p99 budget deliberately tolerates the worst 1%." },
  ],
  failureExperiment: {
    spec: { kind: 'scale', props: { scenario: 'db-bottleneck' } },
    instructions: md(
      "**Experiment 1 (Go, real execution).** Fix the violation by deleting the `database/sql` import (and its `var _ *sql.DB`) from `billing`. Run again: the structure check passes. Now add `\"net/http/httptest\"` to `orders`. Does it fail? It does, because `net/http` is matched as a segment prefix. Then add `\"net/httpx\"` (a hypothetical package): it must **not** fail. Change the match to `strings.HasPrefix(path, bad)` and see the false positive appear.",
      "**Experiment 2 (Go).** Change the 180 ms sample to 260 ms. The p99 budget now fails although only one request moved. With 100 samples, the p99 is the second-largest value; the fewer samples you have, the more a single outlier decides a percentile. Load tests behind performance fitness functions need enough requests for the percentile you assert.",
      "**Experiment 3 (simulation).** In the scalability lab's database-bottleneck scenario, raise the load until latency climbs. Note the load at which a 250 ms p99 budget would first fail. That number is what a triggered performance fitness function should test at, and what the continual SLO alert protects in production.",
    ),
  },
  production: md(
    "- **Run structure and compatibility checks on every pull request**; they are fast and their failures are precise. Put the failure message in terms of the decision: \"billing imports database/sql; the domain must use ports (ADR-0007)\".\n- **Version the rules with the code.** Fitness tests live in the repository, so a deliberate change to the architecture changes the test in the same pull request, where reviewers see it.\n- **Performance fitness functions need a stable environment**: dedicated runners or a staging environment, a fixed dataset, a warm-up period, and enough requests for the percentile.\n- **Continual checks are SLOs and alerts.** The p99 budget you test before release should be the same number your production monitoring alerts on; otherwise the two drift apart.\n- **Treat a disabled fitness function as an incident in slow motion.** If a check is flaky, fix or delete it deliberately; a permanently skipped test documents a rule nobody enforces.",
  ),
  mistakes: [
    {
      title: 'Checking substrings instead of import paths',
      wrong: `if strings.Contains(path, "sql") { // also flags "github.com/acme/sqlfmt"`,
      right: `if path == "database/sql" || strings.HasPrefix(path, "database/sql/") {`,
      explanation: "Import paths are slash-separated segments. Substring and naive prefix checks produce false positives (which train people to ignore the check) and false negatives. Match whole segments.",
    },
    {
      title: 'A performance budget on the average',
      explanation: "An average hides the tail: 99 fast requests and one 10-second request average out fine. Budgets and SLOs are stated as percentiles (p95, p99) over enough samples, because users experience the slow requests.",
    },
    {
      title: 'Rules nobody can trace to a decision',
      explanation: "A test named `TestArch3` that fails with `forbidden import` gets deleted the first time it blocks an urgent fix. Name the rule, explain why in the failure message and link the ADR, so the person who trips it can decide properly whether to change the code or the rule.",
    },
  ],
  bestPractices: [
    "Encode the few architectural decisions you care most about as automated pass/fail checks.",
    "Run fast structural and compatibility checks on every pull request; run expensive ones on a schedule.",
    "Use percentiles and enough samples for performance budgets, and use the same numbers for production SLOs.",
    "Match import paths and API names exactly; precise checks are trusted checks.",
    "Keep rules in the repository, named after the decision and linked to its ADR.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'Which of these is an architectural fitness function?',
      options: [
        'A wiki page stating that the domain must not depend on the database',
        'A CI test that fails if any package under internal/domain imports database/sql',
        'A code review checklist item about layering',
        'A diagram of the hexagonal architecture',
      ],
      answer: 1,
      explanation: "A fitness function is an **objective, automated** assessment of an architectural characteristic. Documents, checklists and diagrams describe the rule; only the test enforces it.",
    },
    {
      kind: 'predict',
      prompt: 'A nearest-rank percentile over 10 latency samples (ms). What does it print?',
      code: `package main

import (
	"fmt"
	"slices"
)

func pct(p int, s []int) int {
	s = slices.Clone(s)
	slices.Sort(s)
	rank := (p*len(s) + 99) / 100
	return s[rank-1]
}

func main() {
	ms := []int{12, 15, 11, 300, 14, 13, 16, 12, 18, 17}
	fmt.Println(pct(50, ms), pct(90, ms), pct(99, ms))
}`,
      answer: `14 18 300`,
      explanation: "Sorted: 11 12 12 13 14 15 16 17 18 300. Ranks are ⌈p·n/100⌉: 5, 9 and 10. With only 10 samples the p99 **is** the maximum, so one outlier decides it. Percentile budgets need many more samples than the percentile suggests.",
    },
    {
      kind: 'findbug',
      prompt: 'The ADR says "checkout p99 must stay under 250 ms". Which lines make this fitness test unable to catch a tail-latency regression?',
      code: `func TestCheckoutLatencyBudget(t *testing.T) {
	samples := loadTest("checkout", 1000)
	var total time.Duration
	for _, s := range samples {
		total += s
	}
	avg := total / time.Duration(len(samples))
	if avg > 250*time.Millisecond {
		t.Fatalf("checkout too slow: %v", avg)
	}
}`,
      bugLines: [7, 8],
      explanation: "The test asserts the **mean**, not the p99. If 2% of requests jump to 2 seconds the mean barely moves and the test passes while the stated budget is broken. Sort the samples and compare the 99th percentile instead.",
    },
    {
      kind: 'mcq',
      prompt: 'Your load test takes 25 minutes and needs a staging database. Where should the latency fitness function run?',
      options: [
        'On every commit, blocking merges',
        'Nowhere; performance cannot be tested automatically',
        'On a schedule or before releases (triggered), with the same budget also monitored continually in production as an SLO',
        'Only manually when someone remembers',
      ],
      answer: 2,
      explanation: "Expensive checks run less often but still automatically, and the continual production check covers the time in between. Fast structural checks are the ones that belong on every commit.",
    },
  ],
  exercises: [
    {
      id: 'b2-fitness-api-diff',
      title: 'An API-compatibility fitness function',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Removing an exported identifier breaks every caller. Complete `exported(src)` so that `Removed(old, new)` lists, sorted, the exported API that disappeared between two versions of a file:",
        "- top-level **functions** by name (`Parse`)\n- **methods** as `Type.Method`, whether the receiver is `T` or `*T` (`Order.Lines`); skip methods of unexported types\n- **types** by name, and **every** name in `var` and `const` declarations (`var A, b = ...` declares two names)\n- unexported names never count",
        "`Removed` and the parsing are given. The tests compare two versions of an `orders` package. Real tools (`apidiff`, `gorelease`) also detect changed signatures; this exercise covers removals only.",
      ),
      starter: `package main

import (
	"fmt"
	"go/ast"
	"go/parser"
	"go/token"
	"slices"
)

// exported returns the exported API of one Go source file: top-level funcs,
// types, vars and consts by name, and methods as "Type.Method".
func exported(src string) (map[string]bool, error) {
	f, err := parser.ParseFile(token.NewFileSet(), "api.go", src, 0)
	if err != nil {
		return nil, err
	}
	api := map[string]bool{}
	for _, d := range f.Decls {
		switch d := d.(type) {
		case *ast.FuncDecl:
			// TODO: plain functions by name; methods as "Type.Method"
			// (the receiver may be T or *T). Skip unexported names.
			_ = d
		case *ast.GenDecl:
			// TODO: *ast.TypeSpec names and every name in *ast.ValueSpec.
			_ = d
		}
	}
	return api, nil
}

// Removed lists, sorted, the exported identifiers of oldSrc that are missing
// from newSrc. Any parse error is returned.
func Removed(oldSrc, newSrc string) ([]string, error) {
	before, err := exported(oldSrc)
	if err != nil {
		return nil, err
	}
	after, err := exported(newSrc)
	if err != nil {
		return nil, err
	}
	var gone []string
	for name := range before {
		if !after[name] {
			gone = append(gone, name)
		}
	}
	slices.Sort(gone)
	return gone, nil
}

func main() {
	gone, err := Removed("package p\\n\\nfunc A() {}\\nfunc B() {}\\n", "package p\\n\\nfunc A() {}\\n")
	fmt.Println(gone, err)
}`,
      solution: `package main

import (
	"fmt"
	"go/ast"
	"go/parser"
	"go/token"
	"slices"
)

// exported returns the exported API of one Go source file: top-level funcs,
// types, vars and consts by name, and methods as "Type.Method".
func exported(src string) (map[string]bool, error) {
	f, err := parser.ParseFile(token.NewFileSet(), "api.go", src, 0)
	if err != nil {
		return nil, err
	}
	api := map[string]bool{}
	for _, d := range f.Decls {
		switch d := d.(type) {
		case *ast.FuncDecl:
			if !d.Name.IsExported() {
				continue
			}
			if d.Recv == nil {
				api[d.Name.Name] = true
				continue
			}
			t := d.Recv.List[0].Type
			if star, ok := t.(*ast.StarExpr); ok {
				t = star.X
			}
			if id, ok := t.(*ast.Ident); ok && id.IsExported() {
				api[id.Name+"."+d.Name.Name] = true
			}
		case *ast.GenDecl:
			for _, s := range d.Specs {
				switch s := s.(type) {
				case *ast.TypeSpec:
					if s.Name.IsExported() {
						api[s.Name.Name] = true
					}
				case *ast.ValueSpec:
					for _, n := range s.Names {
						if n.IsExported() {
							api[n.Name] = true
						}
					}
				}
			}
		}
	}
	return api, nil
}

// Removed lists, sorted, the exported identifiers of oldSrc that are missing
// from newSrc. Any parse error is returned.
func Removed(oldSrc, newSrc string) ([]string, error) {
	before, err := exported(oldSrc)
	if err != nil {
		return nil, err
	}
	after, err := exported(newSrc)
	if err != nil {
		return nil, err
	}
	var gone []string
	for name := range before {
		if !after[name] {
			gone = append(gone, name)
		}
	}
	slices.Sort(gone)
	return gone, nil
}

func main() {
	gone, err := Removed("package p\\n\\nfunc A() {}\\nfunc B() {}\\n", "package p\\n\\nfunc A() {}\\n")
	fmt.Println(gone, err)
}`,
      hints: [
        "`*ast.FuncDecl` has `Recv == nil` for plain functions. For methods, `d.Recv.List[0].Type` is an `*ast.Ident` (T) or an `*ast.StarExpr` whose `X` is the ident (*T).",
        "`*ast.Ident` has an `IsExported()` method.",
        "In a `*ast.GenDecl`, loop over `d.Specs` and type-switch on `*ast.TypeSpec` (`s.Name`) and `*ast.ValueSpec` (`s.Names`, a slice).",
      ],
      check: { type: 'test', testCode: `package main

import (
	"slices"
	"testing"
)

const v1 = \`package orders

import "errors"

const MaxLines = 50

var ErrEmpty = errors.New("empty order")
var ErrClosed, errInternal = errors.New("closed"), errors.New("x")

type Order struct{ lines int }
type Status int
type draft struct{}

func New() *Order              { return &Order{} }
func (o *Order) AddLine()      { o.lines++ }
func (o Order) Lines() int     { return o.lines }
func (o *Order) recount()      {}
func (d draft) Publish()       {}
func Parse(s string) (Status, error) { return 0, nil }
func helper()                  {}
\`

func TestNoBreakingChange(t *testing.T) {
	v2 := v1 + "\\nfunc NewWithLines(n int) *Order { return &Order{lines: n} }\\n"
	gone, err := Removed(v1, v2)
	if err != nil || len(gone) != 0 {
		t.Fatalf("adding API is compatible: got %v, %v; want no removals", gone, err)
	}
}

func TestDetectsRemovals(t *testing.T) {
	v2 := \`package orders

import "errors"

var ErrEmpty = errors.New("empty order")

type Order struct{ lines int }
type draft struct{}

func New() *Order          { return &Order{} }
func (o *Order) AddLine()  { o.lines++ }
func (d draft) Publish()   {}
func helper()              {}
\`
	gone, err := Removed(v1, v2)
	if err != nil {
		t.Fatal(err)
	}
	want := []string{"ErrClosed", "MaxLines", "Order.Lines", "Parse", "Status"}
	if !slices.Equal(gone, want) {
		t.Fatalf("Removed = %v, want %v (unexported names never count)", gone, want)
	}
}

func TestParseError(t *testing.T) {
	if _, err := Removed(v1, "package orders\\nfunc ("); err == nil {
		t.Fatal("want an error for source that does not parse")
	}
}` },
      expectedOutputDescription: 'Adding API reports nothing; removing a const, a var, a type, a function and a method reports exactly those five; unparsable source returns an error.',
    },
  ],
  realWorld: md(
    "- *Building Evolutionary Architectures* by Neal Ford, Rebecca Parsons and Patrick Kua introduced the term; the book's site is [evolutionaryarchitecture.com](https://evolutionaryarchitecture.com/). Thoughtworks put [architectural fitness functions](https://www.thoughtworks.com/radar/techniques/architectural-fitness-function) on its Technology Radar, quoting the book's definition.\n- In the Java world, [ArchUnit](https://www.archunit.org/) is a widely used library for writing dependency rules as unit tests; in Go the same checks are usually small tests over `go list` output or `go/parser`, plus the compiler-enforced `internal/` rule.\n- The Go team's [`apidiff`](https://pkg.go.dev/golang.org/x/exp/apidiff) package and [`gorelease`](https://pkg.go.dev/golang.org/x/exp/cmd/gorelease) tool (both experimental, in `golang.org/x/exp`) compare a module's API against a previous version and report incompatible changes, a ready-made compatibility fitness function for libraries.\n- Google's SRE book chapter on [Service Level Objectives](https://sre.google/sre-book/service-level-objectives/) explains why latency objectives are expressed as percentiles, the basis of continual performance fitness functions.",
  ),
  goConnection: {
    lessons: ['l3-testing-basics', 'l3-table-tests', 'l2-internal-packages', 'l3-package-api', 'l7-packages-evolution', 'l7-reliability-slos', 'l7-cicd-pipeline'],
    note: md(
      "Go makes fitness functions cheap: the standard library ships the parser (`go/parser`, `go/ast`) and `go list` exposes the import graph, so dependency rules are ordinary `go test` tests. The compiler already enforces one architectural rule for you: packages under an `internal/` directory can only be imported from inside the tree rooted at its parent. Go's module compatibility rules (a breaking change needs a new major version path) are what API-diff checks protect.",
    ),
  },
  summary: [
    'A fitness function is an objective, automated check of an architectural characteristic.',
    'Guard structure (import rules), compatibility (exported API, schemas) and performance (percentile budgets).',
    'Triggered checks run in CI; continual checks run in production as SLOs and alerts.',
    'Make checks precise, fast where they run often, and traceable to the decision they protect.',
    'Changing a fitness function should be a deliberate, reviewed decision, not a way around a failing build.',
  ],
  furtherReading: [
    { title: 'Building Evolutionary Architectures (book site)', url: 'https://evolutionaryarchitecture.com/', kind: 'book' },
    { title: 'Architectural fitness function (Thoughtworks Technology Radar)', url: 'https://www.thoughtworks.com/radar/techniques/architectural-fitness-function', kind: 'blog' },
    { title: 'go/parser', url: 'https://pkg.go.dev/go/parser', kind: 'package' },
    { title: 'golang.org/x/exp/apidiff', url: 'https://pkg.go.dev/golang.org/x/exp/apidiff', kind: 'package' },
    { title: 'Service Level Objectives (Google SRE book)', url: 'https://sre.google/sre-book/service-level-objectives/', kind: 'book' },
  ],
  thinking: {
    model: 'Architecture decays one reasonable pull request at a time. A fitness function turns a decision ("handlers never import the database package", "p99 under 200 ms") into a test that fails the moment someone crosses the line, so the rule survives after its author leaves.',
    questions: [
      'Which architectural property, if it slowly eroded, would hurt us most?',
      'Can I state it as something a machine can check with a yes or no answer?',
      'Where should the check run: on every commit, nightly, or continuously in production?',
      'Which decision or ADR does this rule protect, and is that link written next to it?',
      'How will we notice if the check is flaky or has quietly stopped checking anything?',
    ],
    approach: [
      'Pick one property from a real decision: a dependency rule, an API compatibility promise, or a latency budget.',
      'Make it measurable precisely: parse imports instead of grepping, compare exported APIs, use percentiles instead of averages.',
      'Place it where feedback is fast enough: structural checks in unit tests, performance checks in CI benchmarks or production SLO alerts.',
      'Link the check to its ADR and require review to change the check.',
      'Prove it bites by introducing a violation on purpose and watching it fail.',
    ],
    rulesOfThumb: [
      'Guard a few properties that really matter; dozens of rules become noise people bypass.',
      'Structural rules belong in fast tests that run on every change; noisy performance checks need thresholds with headroom.',
      'A rule nobody can trace to a decision will be deleted the first time it gets in the way.',
    ],
    misconceptions: [
      { myth: 'Code review is enough to keep the architecture clean.', reality: 'Reviewers see one diff at a time and miss gradual drift; an automated check sees every change the same way.' },
    ],
    models: ['invariants-first', 'short-feedback-loops', 'tails-not-averages'],
  },
}
