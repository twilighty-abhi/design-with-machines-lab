import type { Lesson } from '../../../../types/content.ts'
import { fence, md } from './md.ts'

export const lesson: Lesson = {
  id: 'b2-arch-clean-dependency-rule',
  moduleId: 'b2-m2-architecture-styles',
  title: 'Clean architecture and the dependency rule',
  minutes: 14,
  glossary: ['sd-clean-architecture', 'sd-dependency-rule', 'sd-dependency-inversion', 'sd-entity', 'sd-port', 'sd-adapter'],
  objectives: [
    'Name the four rings of clean architecture and what belongs in each',
    'State the dependency rule and show how data crosses a boundary without breaking it',
    'Relate clean architecture to hexagonal and onion architecture',
    'Check the dependency rule automatically and judge when the rings are ceremony',
  ],
  skills: ['architecture', 'interfaces'],
  intro: md(
    "Robert C. Martin's [The Clean Architecture](https://blog.cleancoder.com/uncle-bob/2012/08/13/the-clean-architecture.html) (2012) noticed that hexagonal architecture, onion architecture and several others share one idea, and drew it as concentric rings: **entities** in the middle, then **use cases**, then **interface adapters**, then **frameworks and drivers** (web framework, database, UI) on the outside.",
    "One rule holds it together, the **dependency rule**: source code dependencies point only **inward**. Nothing in an inner ring may name anything declared in an outer ring: no functions, types, variables or data formats. Business rules therefore never import HTTP, SQL or JSON packages, and you can change those outer details without touching the rules.",
    "You already used this idea in the layered and hexagonal lesson. This lesson adds the finer split between enterprise rules and application rules, shows how results travel **outward** without the inner ring knowing who receives them (presenters and output ports), and is honest about when the four rings are more structure than a service needs.",
  ),
  analogy: md(
    "A legal system. The **constitution** (entities) states principles that rarely change. **Laws** (use cases) apply those principles to specific situations and may change each session. **Forms and procedures** (adapters) turn real-world events into something the laws can be applied to. The **courthouse building, the filing software and the post office** (frameworks and drivers) can all be replaced.",
    "The constitution never mentions a particular filing system, and a law does not reference a specific form number. Dependencies point inward: a form cites the law it implements, never the reverse.",
  ),
  visual: {
    spec: { kind: 'http', props: { routes: ['POST /loans/{id}/approve', 'GET /loans/{id}'], middleware: ['logging', 'auth'], withDB: true } },
    caption: md(
      "Follow one request through a Go server and map each stage to a ring. The `ServeMux`, middleware and `net/http` itself are **frameworks and drivers**. The handler that decodes the path and writes JSON is an **interface adapter** (a controller plus presenter). The call it makes into `ApproveLoan.Execute` enters the **use case** ring, which applies the loan's **entity** rule. The DB step is an outer-ring driver reached through a repository interface the use case owns.",
    ),
  },
  internals: md(
    "### The four rings",
    "- **Entities**: enterprise-wide business rules and data, valid regardless of this application (a loan may not exceed four times income). In Go: plain structs and methods, no imports beyond the standard library's basics.\n- **Use cases**: application-specific rules that orchestrate entities for one goal (\"approve a loan\"). They define **input** data, **output** data and the **ports** they need (repository, presenter, clock).\n- **Interface adapters**: convert between the use cases' data and the outside world's formats: controllers (HTTP request → input), presenters (output → JSON view model), repositories (entity ↔ rows).\n- **Frameworks and drivers**: `net/http`, `database/sql` and the driver, message clients, `main`. Mostly glue.",
    "### The dependency rule",
    "Inner rings may not mention outer-ring names. Concretely in Go: the use-case package may import the entity package; it may not import the adapter or driver packages. An outer ring may import any inner ring. Martin notes the number of rings is not fixed; the rule is what matters.",
    "### Crossing a boundary outward",
    "Control flow often has to go outward: the use case finishes and the result must reach the HTTP response. To keep the source dependency inward, the use case calls an **output port** it declares itself (an `ApprovePresenter` interface); the presenter adapter implements it. This is dependency inversion again, used for output instead of storage.",
    "Data that crosses a boundary should be **simple structures in the inner ring's terms**: an `ApproveOutput` with strings and numbers, not an `http.Request`, a `sql.Row` or a struct with JSON tags. The adapter maps it to its own format (a view model with tags, a row, a protobuf message).",
    "### Relation to hexagonal and onion",
    "- **Hexagonal** ([Cockburn](https://alistair.cockburn.us/hexagonal-architecture/)) has an inside (the application) and an outside (adapters), connected by ports. It does not prescribe rings inside the application.\n- **Onion** ([Jeffrey Palermo, 2008](https://jeffreypalermo.com/2008/07/the-onion-architecture-part-1/)) draws domain model, domain services and application services as inner layers, with infrastructure and UI outside.\n- **Clean** generalizes both: same inward dependencies, with entities and use cases named as separate rings.",
    "In code the three usually look the same. Pick vocabulary your team shares and enforce the rule.",
  ),
  deepDive: md(
    "### Where Go packages go",
    "A common Go layout for a service with real rules:",
    fence(`cmd/loans/main.go              # ring 4: wiring, flags, http.Server
internal/loan/loan.go          # ring 1: Loan entity, rules, domain errors
internal/approve/approve.go    # ring 2: use case, input/output types, ports
internal/httpapi/handler.go    # ring 3: controller + presenter for HTTP
internal/postgres/repo.go      # ring 3: LoanRepository with database/sql`, 'text'),
    "For a small service, entities and use cases often share one package (`internal/loans`), and adapters are a few files. Splitting into one package per ring pays off when several teams or many use cases share the entities.",
    "### Presenter or return value?",
    "Martin's diagram has the use case call a presenter. In Go, returning an output struct (`func (uc ApproveLoan) Execute(in ApproveInput) (ApproveOutput, error)`) and letting the controller format it is simpler and keeps the dependency rule just as well. Use a presenter port when the use case produces output incrementally (streaming, progress) or must not know when output is written; otherwise return values are the idiomatic choice. The example uses a presenter so you can see the mechanism.",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'One use case, two delivery mechanisms, dependencies pointing inward',
        design: {
          nodes: [
            { id: 'web', kind: 'client', label: 'Web app', x: 80, y: 170 },
            { id: 'ops', kind: 'client', label: 'Ops CLI', x: 80, y: 430 },
            { id: 'ctl', kind: 'go-service', label: 'HTTP controller + JSON presenter (ring 3)', x: 300, y: 170, config: { imports: 'approve, net/http, encoding/json' } },
            { id: 'cli', kind: 'go-service', label: 'CLI adapter + text presenter (ring 3)', x: 300, y: 430, config: { imports: 'approve, flag' } },
            { id: 'uc', kind: 'go-service', label: 'ApproveLoan use case (ring 2)', x: 530, y: 300, config: { imports: 'loan only', declares: 'ApproveInput, ApproveOutput, LoanRepository, ApprovePresenter' } },
            { id: 'ent', kind: 'go-service', label: 'Loan entity (ring 1)', x: 530, y: 520, config: { imports: 'errors' } },
            { id: 'repo', kind: 'go-service', label: 'Postgres repository (ring 3)', x: 760, y: 300, config: { imports: 'approve, loan, database/sql', implements: 'LoanRepository' } },
            { id: 'db', kind: 'postgres', label: 'Postgres (ring 4 driver)', x: 920, y: 300, replicas: 2 },
          ],
          edges: [
            { id: 'w-c', from: 'web', to: 'ctl', protocol: 'https' },
            { id: 'o-l', from: 'ops', to: 'cli', protocol: 'tcp', label: 'stdin/args' },
            { id: 'c-u', from: 'ctl', to: 'uc', protocol: 'tcp', label: 'Execute(ApproveInput)' },
            { id: 'l-u', from: 'cli', to: 'uc', protocol: 'tcp', label: 'Execute(ApproveInput)' },
            { id: 'u-e', from: 'uc', to: 'ent', protocol: 'tcp', label: 'loan.Approve()' },
            { id: 'u-r', from: 'uc', to: 'repo', protocol: 'tcp', label: 'via LoanRepository port' },
            { id: 'r-d', from: 'repo', to: 'db', protocol: 'sql' },
          ],
          flows: [
            {
              id: 'http', name: 'Approve over HTTP', steps: [
                { edge: 'w-c', note: 'POST /loans/L1/approve' },
                { edge: 'c-u', note: 'controller builds ApproveInput' },
                { edge: 'u-r', note: 'Get(L1)' },
                { edge: 'r-d' },
                { edge: 'r-d', reverse: true },
                { edge: 'u-r', reverse: true, note: 'row mapped to a Loan entity' },
                { edge: 'u-e', note: 'enterprise rule: amount <= 4x income' },
                { edge: 'u-e', reverse: true },
                { edge: 'c-u', reverse: true, note: 'presenter port receives ApproveOutput' },
                { edge: 'w-c', reverse: true, note: 'JSON view model, status code' },
              ],
            },
            {
              id: 'cli', name: 'Same use case from the CLI', steps: [
                { edge: 'o-l', note: 'loans approve L1' },
                { edge: 'l-u', note: 'identical Execute call' },
                { edge: 'u-e' },
                { edge: 'u-e', reverse: true },
                { edge: 'l-u', reverse: true, note: 'text presenter prints a line' },
                { edge: 'o-l', reverse: true },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "All Go boxes are packages in one binary; edges between them are in-process calls, labeled with the call. Each box's inspector lists what it **imports**: every import points to the same or an inner ring. The use case is reached from HTTP and from a CLI, persists through a port it owns, and never learns which presenter or database it is talking to.",
    ),
  },
  tradeoffs: md(
    "- **What it buys**: business rules testable in microseconds without servers or databases; delivery mechanisms (HTTP, gRPC, CLI, queue) added without touching rules; frameworks and drivers upgraded or replaced at the edge.\n- **What it costs**: more types (input, output, view model, row struct) and mapping code between them; more packages to navigate; a learning curve for people new to the vocabulary.\n- **When it is ceremony**: a CRUD service whose \"rules\" are field validation, a prototype you expect to throw away, or a small tool with one entry point. There, a handler calling `database/sql` directly is clearer, and you can introduce rings later when rules appear.\n- **Go-specific cost**: one package per ring with interfaces for every struct produces stutter (`approve.ApproveInput`) and indirection that Go readers find noisy. Keep rings as a rule about imports, not as a mandate for a folder per circle.",
    "Adopt the dependency rule wherever business rules are worth protecting; adopt the full set of rings only as far as the codebase's size and team structure need.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
)

// ===== Ring 1, entities: enterprise rules. Import nothing from outer rings. =====

var ErrTooRisky = errors.New("loan exceeds 4x annual income")

type Loan struct {
	ID     string
	Amount int // euros
	Income int // annual, euros
	Status string
}

func (l *Loan) Approve() error {
	if l.Amount > 4*l.Income {
		l.Status = "rejected"
		return ErrTooRisky
	}
	l.Status = "approved"
	return nil
}

// ===== Ring 2, use cases: application rules, plus the ports they own =====

type ApproveInput struct{ LoanID string }

type ApproveOutput struct { // plain data: no JSON tags, no HTTP types
	LoanID, Status, Reason string
}

type LoanRepository interface { // output port: storage
	Get(id string) (Loan, error)
	Save(l Loan) error
}

type ApprovePresenter interface { // output port: how results leave the use case
	Present(out ApproveOutput)
}

type ApproveLoan struct {
	Repo LoanRepository
	Out  ApprovePresenter
}

func (uc ApproveLoan) Execute(in ApproveInput) error {
	loan, err := uc.Repo.Get(in.LoanID)
	if err != nil {
		return err
	}
	out := ApproveOutput{LoanID: loan.ID}
	if err := loan.Approve(); err != nil {
		out.Reason = err.Error()
	}
	out.Status = loan.Status
	if err := uc.Repo.Save(loan); err != nil {
		return err
	}
	uc.Out.Present(out)
	return nil
}

// ===== Ring 3, interface adapters: convert data for the outside world =====

type memRepo map[string]Loan

func (m memRepo) Get(id string) (Loan, error) {
	l, ok := m[id]
	if !ok {
		return Loan{}, fmt.Errorf("loan %s not found", id)
	}
	return l, nil
}

func (m memRepo) Save(l Loan) error { m[l.ID] = l; return nil }

// jsonPresenter owns the wire format: field names and tags live here.
type loanView struct {
	ID     string \`json:"loanId"\`
	Status string \`json:"status"\`
	Reason string \`json:"reason,omitempty"\`
}

type jsonPresenter struct{ enc *json.Encoder }

func (p jsonPresenter) Present(out ApproveOutput) {
	p.enc.Encode(loanView{ID: out.LoanID, Status: out.Status, Reason: out.Reason})
}

type textPresenter struct{}

func (textPresenter) Present(out ApproveOutput) {
	line := "Loan " + out.LoanID + ": " + out.Status
	if out.Reason != "" {
		line += " (" + out.Reason + ")"
	}
	fmt.Println(line)
}

// ===== Ring 4, frameworks and drivers: main wires everything =====

func main() {
	repo := memRepo{
		"L1": {ID: "L1", Amount: 120000, Income: 40000},
		"L2": {ID: "L2", Amount: 300000, Income: 50000},
	}
	api := ApproveLoan{Repo: repo, Out: jsonPresenter{json.NewEncoder(os.Stdout)}}
	cli := ApproveLoan{Repo: repo, Out: textPresenter{}}

	api.Execute(ApproveInput{"L1"})
	api.Execute(ApproveInput{"L2"})
	cli.Execute(ApproveInput{"L1"})
	if err := cli.Execute(ApproveInput{"L9"}); err != nil {
		fmt.Println("error:", err)
	}
	fmt.Println("stored:", repo["L1"].Status, repo["L2"].Status)
}`,
    expectedOutput: `{"loanId":"L1","status":"approved"}
{"loanId":"L2","status":"rejected","reason":"loan exceeds 4x annual income"}
Loan L1: approved
error: loan L9 not found
stored: approved rejected`,
  },
  walkthrough: [
    { lines: [10, 28], text: "**Entities.** The `Loan` and its rule. It knows nothing about storage or delivery; it would be the same in any application the bank builds." },
    { lines: [30, 50], text: "**Use-case ring declarations.** Input and output are plain data (no JSON tags, no HTTP types). The use case **owns** both output ports: the repository it reads and writes, and the presenter that receives results." },
    { lines: [52, 67], text: "**The use case.** It loads the loan, applies the entity rule, saves, and hands an `ApproveOutput` to whatever presenter it was given. A rejected loan is a normal outcome, not an error; a missing loan is an error returned to the caller." },
    { lines: [69, 81], text: "**A repository adapter** (in-memory here; Postgres would map rows to `Loan`)." },
    { lines: [83, 94], text: "**A JSON presenter.** The wire format, including field names and `omitempty`, lives in this adapter's `loanView`, not in the use case. Changing the API's JSON never touches ring 2." },
    { lines: [96, 104], text: "**A text presenter** for a CLI: same output data, different format." },
    { lines: [106, 123], text: "**Frameworks and drivers.** `main` builds the adapters and two use-case instances with different presenters, then drives them. The last line shows both decisions were persisted through the port." },
  ],
  failureExperiment: {
    instructions: md(
      "**Experiment 1 (Go, real execution): break the rule and see what it costs.** Add JSON tags back to `ApproveOutput` and change the JSON presenter to `p.enc.Encode(out)`. It works. Now the product team asks for the CLI to print `loan_id` and the API to keep `loanId`. Both presenters share the tagged struct, so you need a second type anyway, and every API rename now edits the use case ring. This is the slow erosion the dependency rule prevents.",
      "**Experiment 2 (Go, real execution): a failing driver.** Replace `memRepo.Save` with a version that returns `errors.New(\"disk full\")`. Run again: `Execute` returns the error and **no presenter is called**, so the API adapter must decide what to show (a 500, with the cause logged). Check that neither the entity nor the use case had to change to support that decision.",
      "**Experiment 3 (exercise).** Feed the checker from the exercise a graph where `approve` imports `postgres`. It reports `approve -> postgres`. Running such a check in CI is the cheapest way to keep a clean architecture clean.",
    ),
  },
  production: md(
    "- **Enforce the rule in CI**: a test that walks `go list -deps` output (or the AST, as in the modules lesson) and fails on outward imports. Without it, the rings erode one convenient import at a time.\n- **Context and cancellation cross every ring**: pass `context.Context` through use-case ports so request deadlines reach database calls. It is a standard-library type, so it does not violate the rule.\n- **Transactions** are a use-case concern implemented by an adapter: expose a unit-of-work port (see the layered and hexagonal lesson) rather than passing `*sql.Tx` inward.\n- **Errors**: inner rings return domain errors; controllers map them to status codes; repositories map driver errors (`sql.ErrNoRows`) to domain errors. Log unexpected ones with request IDs at the edge.\n- **Observability** lives in adapters and middleware (decorators around ports), not inside entities.",
  ),
  mistakes: [
    {
      title: 'Wire-format details in the use-case ring',
      wrong: `type ApproveOutput struct {
	LoanID string \`json:"loanId"\`
	HTTPStatus int
}`,
      right: `type ApproveOutput struct { LoanID, Status, Reason string }

// in the HTTP adapter
type loanView struct {
	ID string \`json:"loanId"\`
}`,
      explanation: "JSON tags and status codes are knowledge about the outermost ring. Put them in the adapter's own view model so API changes do not edit use cases.",
    },
    {
      title: 'Entities that are ORM rows',
      explanation: "Making the database row struct the entity (with `db:` tags, nullable `sql.NullString` fields and lazy-loading helpers) couples enterprise rules to one storage technology. Map rows to entities in the repository adapter; the duplication is the price of independence, and for simple rows it is small.",
    },
    {
      title: 'Rings as folders, rule unenforced',
      explanation: "Creating `entities/`, `usecases/`, `adapters/` folders without checking imports gives the look of clean architecture and none of the benefit. The rule is about **import direction**; a single package with disciplined imports is cleaner than four folders that import each other freely.",
    },
    {
      title: 'Every service gets every ring',
      explanation: "A 300-line CRUD service with input DTOs, output DTOs, presenters, interactors and four packages is harder to change than the direct version. Scale the structure to the amount of business logic.",
    },
  ],
  bestPractices: [
    "Make the dependency rule the non-negotiable part; treat the number of rings as a choice.",
    "Keep data that crosses boundaries simple and in the inner ring's terms; map formats in adapters.",
    "Let use cases own their ports (repositories, presenters, clocks) as small Go interfaces.",
    "Prefer returning output structs; use presenter ports when output timing or streaming demands it.",
    "Check the rule automatically in CI.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'One use case, two presenters. What does this print?',
      code: `package main

import (
	"fmt"
	"strings"
)

type Output struct {
	Name  string
	Total int
}

type Presenter interface{ Present(Output) }

type upper struct{}

func (upper) Present(o Output) { fmt.Println(strings.ToUpper(o.Name), o.Total) }

type money struct{}

func (money) Present(o Output) { fmt.Printf("%s=%d.%02d\\n", o.Name, o.Total/100, o.Total%100) }

func Checkout(items []int, name string, p Presenter) {
	sum := 0
	for _, c := range items {
		sum += c
	}
	p.Present(Output{name, sum})
}

func main() {
	Checkout([]int{250, 199}, "ada", upper{})
	Checkout([]int{250, 199}, "ada", money{})
}`,
      answer: `ADA 449
ada=4.49`,
      explanation: "The use case computes 449 once and hands plain output data to whichever presenter it was given. Formatting is entirely the adapter's business.",
    },
    {
      kind: 'mcq',
      prompt: 'Which import would violate the dependency rule?',
      options: [
        'The Postgres repository adapter imports the use-case package',
        'The use-case package imports the entity package',
        'The entity package imports the HTTP adapter package to reuse a validation helper',
        '`main` imports every package',
      ],
      answer: 2,
      explanation: "Entities are the innermost ring; importing an adapter points a dependency outward. Move the helper inward (or duplicate it) instead.",
    },
    {
      kind: 'mcq',
      prompt: 'The use case must send its result to the HTTP response without importing the HTTP package. What mechanism keeps the dependency rule?',
      options: [
        'A global variable holding the `http.ResponseWriter`',
        'An output port (presenter interface) declared by the use case and implemented by the HTTP adapter, or simply returning an output struct to the controller',
        'Importing `net/http` only inside one function',
        'Panicking with the result and recovering in the handler',
      ],
      answer: 1,
      explanation: "Either the use case calls an interface it owns (dependency inversion) or returns plain data. Both keep source dependencies pointing inward.",
    },
    {
      kind: 'mcq',
      prompt: 'For which service is the full four-ring structure most likely ceremony?',
      options: [
        'A lending service with complex eligibility rules used by web, mobile and batch jobs',
        'A small admin API that stores and lists feature flags with no rules beyond field validation',
        'An insurance pricing engine maintained by three teams',
        'A payments core expected to change providers',
      ],
      answer: 1,
      explanation: "With no business rules to protect and one delivery mechanism, the extra types and mapping buy little. Keep the imports tidy and skip the rings until rules appear.",
    },
  ],
  exercises: [
    {
      id: 'b2-clean-rule-checker',
      title: 'A dependency-rule checker',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Write the check that keeps a clean architecture clean. `rings` assigns packages to rings (1 = entities, innermost; higher numbers are further out). `imports` is the import graph.",
        "`Violations(rings, imports)` returns every import from a package in ring *r* to a package in a ring **greater than** *r*, formatted `\"importer -> imported\"`, **sorted**. Ignore packages with no ring, both as importer and as imported (the standard library, tools). Same-ring and inward imports are allowed.",
      ),
      starter: `package main

import (
	"fmt"
	"sort"
)

// Ring numbers: 1 = entities (innermost), 2 = use cases, 3 = adapters, 4 = frameworks/drivers.

// Violations returns every import that points outward (from an inner ring to an
// outer one) as "importer -> imported", sorted. Imports of packages with no
// ring (e.g. the standard library) are ignored. Imports within the same ring
// or inward are allowed.
func Violations(rings map[string]int, imports map[string][]string) []string {
	// TODO: for each importer with a ring, report each import of a package
	// in an OUTER ring (higher number). Sort the result with sort.Strings.
	_ = sort.Strings
	return nil
}

func main() {
	rings := map[string]int{"loan": 1, "approve": 2, "postgres": 3, "httpapi": 3, "main": 4}
	imports := map[string][]string{
		"loan":     {"time"},
		"approve":  {"loan", "postgres"},
		"postgres": {"approve", "loan", "database/sql"},
		"httpapi":  {"approve", "net/http"},
		"main":     {"approve", "postgres", "httpapi"},
	}
	fmt.Println(Violations(rings, imports))
}`,
      solution: `package main

import (
	"fmt"
	"sort"
)

// Ring numbers: 1 = entities (innermost), 2 = use cases, 3 = adapters, 4 = frameworks/drivers.

// Violations returns every import that points outward (from an inner ring to an
// outer one) as "importer -> imported", sorted. Imports of packages with no
// ring (e.g. the standard library) are ignored. Imports within the same ring
// or inward are allowed.
func Violations(rings map[string]int, imports map[string][]string) []string {
	var out []string
	for pkg, deps := range imports {
		from, ok := rings[pkg]
		if !ok {
			continue
		}
		for _, d := range deps {
			to, ok := rings[d]
			if !ok {
				continue
			}
			if to > from {
				out = append(out, pkg+" -> "+d)
			}
		}
	}
	sort.Strings(out)
	return out
}

func main() {
	rings := map[string]int{"loan": 1, "approve": 2, "postgres": 3, "httpapi": 3, "main": 4}
	imports := map[string][]string{
		"loan":     {"time"},
		"approve":  {"loan", "postgres"},
		"postgres": {"approve", "loan", "database/sql"},
		"httpapi":  {"approve", "net/http"},
		"main":     {"approve", "postgres", "httpapi"},
	}
	fmt.Println(Violations(rings, imports))
}`,
      hints: [
        "Look up `from, ok := rings[pkg]` and skip when `!ok`; do the same for each dependency.",
        "A violation is `to > from` (the imported package is further out).",
        "Map iteration order is random: `sort.Strings` the result before returning.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"reflect"
	"testing"
)

func TestViolations(t *testing.T) {
	rings := map[string]int{"loan": 1, "approve": 2, "postgres": 3, "httpapi": 3, "main": 4}
	imports := map[string][]string{
		"loan":     {"time", "httpapi"},              // entity -> adapter: violation
		"approve":  {"loan", "postgres", "approve2"}, // use case -> adapter: violation; approve2 unknown: ignored
		"postgres": {"approve", "loan", "database/sql"},
		"httpapi":  {"approve", "postgres"}, // same ring: allowed
		"main":     {"approve", "postgres", "httpapi"},
	}
	want := []string{"approve -> postgres", "loan -> httpapi"}
	if got := Violations(rings, imports); !reflect.DeepEqual(got, want) {
		t.Fatalf("Violations = %q, want %q", got, want)
	}
}

func TestCleanGraphHasNoViolations(t *testing.T) {
	rings := map[string]int{"loan": 1, "approve": 2, "postgres": 3, "main": 4}
	imports := map[string][]string{
		"approve":  {"loan"},
		"postgres": {"approve", "loan"},
		"main":     {"approve", "postgres"},
		"tools":    {"main"}, // not in any ring: ignored as an importer too
	}
	if got := Violations(rings, imports); len(got) != 0 {
		t.Fatalf("Violations = %q, want none", got)
	}
}

func TestNeedsEveryOutwardImport(t *testing.T) {
	rings := map[string]int{"a": 1, "b": 2, "c": 3, "d": 4}
	imports := map[string][]string{"a": {"d", "c", "b"}}
	want := []string{"a -> b", "a -> c", "a -> d"}
	if got := Violations(rings, imports); !reflect.DeepEqual(got, want) {
		t.Fatalf("Violations = %q, want %q", got, want)
	}
}` },
      expectedOutputDescription: 'All tests pass: outward imports are reported in sorted order; inward, same-ring and unknown imports are not.',
    },
  ],
  realWorld: md(
    "- Robert C. Martin's [The Clean Architecture](https://blog.cleancoder.com/uncle-bob/2012/08/13/the-clean-architecture.html) blog post is the original short description, including the diagram, the dependency rule and the presenter crossing; the 2017 book *Clean Architecture* expands it.\n- Jeffrey Palermo's [Onion Architecture](https://jeffreypalermo.com/2008/07/the-onion-architecture-part-1/) series (2008) describes the same inward dependencies from a .NET perspective, with infrastructure on the outside.\n- Go teams rarely use the vocabulary literally. The common Go form is the one in *Go deeper*: an `internal/` domain package with small interfaces, adapters in sibling packages, wiring in `cmd/`. The official [module layout guide](https://go.dev/doc/modules/layout) recommends `internal/` and `cmd/` for server projects; how you divide packages inside `internal/` is left to you.",
  ),
  goConnection: {
    lessons: ['l2-interfaces', 'l2-interface-design', 'l2-struct-tags', 'l3-json-basics', 'l3-di-constructor', 'l7-clean-architecture-principles', 'l7-clean-architecture-go', 'l7-hexagonal-ports-adapters'],
    note: md(
      "The dependency rule is an **import rule**, and Go's package system makes import rules easy to state and check. Ports are small consumer-owned interfaces; adapters satisfy them implicitly. **Struct tags** (`json:\"loanId\"`) are a quick test of where a type belongs: a type with wire-format tags is an adapter's view model. Returning values (`(ApproveOutput, error)`) is usually more idiomatic than presenter callbacks. The Go track's `l7-clean-architecture-go` lesson builds a full service in this shape.",
    ),
  },
  summary: [
    'Clean architecture arranges code in rings: entities, use cases, interface adapters, frameworks and drivers.',
    'The dependency rule: source dependencies point only inward; inner rings never name outer-ring things.',
    'Results cross outward through ports the use case owns (presenters) or plain return values.',
    'Data crossing a boundary is simple and in the inner ring\'s terms; adapters own wire formats.',
    'Hexagonal, onion and clean share the rule; enforce it in CI and scale the rings to the amount of business logic.',
  ],
  furtherReading: [
    { title: 'The Clean Architecture (Robert C. Martin)', url: 'https://blog.cleancoder.com/uncle-bob/2012/08/13/the-clean-architecture.html', kind: 'blog' },
    { title: 'The Onion Architecture, part 1 (Jeffrey Palermo)', url: 'https://jeffreypalermo.com/2008/07/the-onion-architecture-part-1/', kind: 'blog' },
    { title: 'Hexagonal Architecture (Alistair Cockburn)', url: 'https://alistair.cockburn.us/hexagonal-architecture/', kind: 'blog' },
    { title: 'Organizing a Go module', url: 'https://go.dev/doc/modules/layout', kind: 'official' },
  ],
	thinking: {
		model: 'Picture concentric rings with the business rules at the centre and frameworks, databases and the web on the outside. Code may only name things in its own ring or rings further in. Data crossing outward travels in the inner ring\'s vocabulary, and the outer ring translates it into JSON, SQL or whatever it speaks.',
		questions: [
			'Which ring does this type or function belong to: entity, use case, adapter, or framework?',
			'Does any inner-ring file import something from an outer ring (a driver, an HTTP package, an ORM)?',
			'What shape does data take when it crosses a ring boundary, and whose terms is it in?',
			'How much business logic is there really: enough to justify four rings?',
			'What checks the rule automatically, so it survives the next deadline?',
		],
		approach: [
			'Identify the business rules that would survive a change of database or framework; they are the inner rings.',
			'Write use cases that take simple input structs and return results or call output ports they own.',
			'Put wire formats, ORM structs and framework code in adapters that translate at the boundary.',
			'Enforce the rule in CI with an import check, not with folder names alone.',
			'Collapse rings that hold no logic; a thin service may need only two.',
		],
		rulesOfThumb: [
			'If an entity has database tags or a JSON shape decided by an API, it is an adapter type in disguise.',
			'Folders do not enforce anything; an import rule in CI does.',
			'Clean, hexagonal and onion architecture share one rule; argue about the rule, not the names of the rings.',
			'Scale the number of rings to the amount of business logic, not to the size of the team.',
		],
		misconceptions: [
			{ myth: 'Clean architecture means every service has entities, use cases, controllers, presenters and gateways folders.', reality: 'The only requirement is that dependencies point inward; the number of rings and folders should match the logic you have.' },
		],
		models: ['boundaries-and-contracts', 'simplest-thing-then-evolve', 'small-interfaces'],
	},
}
