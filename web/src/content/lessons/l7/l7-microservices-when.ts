import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l7a.ts'

export const lesson: Lesson = {
  id: 'l7-microservices-when',
  moduleId: 'l7-m07-microservices',
  title: 'Monolith or microservices?',
  minutes: 14,
  glossary: ['sd-monolith', 'sd-modular-monolith', 'sd-microservices', 'sd-distributed-monolith', 'sd-conways-law'],
  objectives: [
    'State what microservices buy (independent deployment, scaling, fault isolation) and what they cost',
    'Quantify the distributed-systems tax: availability and latency of synchronous call chains',
    'Build a modular monolith in Go whose module boundaries are packages, interfaces and internal/',
    'Enforce module boundaries automatically with a fitness function over the import graph',
    'Recognize the signals that justify extracting a module into a service',
  ],
  skills: ['production', 'backend'],
  intro: md(
    "A **microservice** architecture splits a system into independently deployable services, each owning its data and talking over the network. A **monolith** is one deployable. A **modular monolith** is one deployable with strong internal module boundaries. The system design track compares these in depth in [Monoliths, modular monoliths and microservices](/lesson/b2-arch-monolith-microservices); this lesson is about making the decision as a Go engineer and building the version you'll most often start with.",
    "Microservices mostly solve an **organizational** problem: many teams that need to ship independently without coordinating every release. They also allow scaling and isolating parts with very different load or risk. In exchange, every call between modules becomes a network call that can be slow, fail, or succeed without you knowing, and every cross-module transaction becomes a distributed one.",
    "Go is well suited to both styles. A single static binary deploys easily, and packages with `internal/` give real, compiler-enforced module boundaries inside one module. That makes \"modular monolith first, extract when there's a reason\" a cheap default.",
  ),
  analogy: md(
    "Splitting a monolith is like turning one office into several buildings. Teams get their own space and schedules, and a fire in one building doesn't stop the others. But every quick question across the hall becomes a phone call that might not be answered, and any decision involving three teams now needs a meeting. If you have five people, one office with separate rooms (a modular monolith) gives most of the order with none of the phone bills.",
  ),
  internals: md(
    "### The distributed-systems tax, in numbers",
    "If a request needs *n* services to respond synchronously and each is independently available a fraction *p* of the time, the chain is available about *pⁿ*. At 99.9% per service: one hop 99.90%, five hops 99.50%, ten hops 99.00%, which is over seven hours of failed requests a month. Latency compounds too: in a sequential chain the hops' latencies add, and in a fan-out the request waits for the slowest of *n* calls, so the chance that *some* call hits its own p99 grows with *n* (tail amplification). (Real failures are often correlated, so treat this as a model, not a law.)",
    "### What else you sign up for",
    "- Network failure handling on every call: timeouts, retries, idempotency (see [Designing for partial failure](/lesson/l7-distributed-failure)).\n- No cross-service transactions: sagas, outboxes and eventual consistency.\n- Versioned contracts between teams (protobuf or OpenAPI), deployed independently.\n- Per-service CI/CD, observability (distributed tracing), on-call and infrastructure cost.",
    "### A modular monolith in Go",
    fence(`shop/                         one module, one binary
  cmd/shop/main.go            wires modules together
  internal/
    orders/                   module: owns orders tables, exposes orders.Service
      internal/postgres/      only orders/... can import this
    inventory/
      api.go                  the module's public surface: Reserve, Release
      internal/stock/         implementation; invisible to other modules
    billing/`, 'text'),
    "- Each module exposes a small API (types and functions in its top package) and hides its implementation in a nested `internal/`. **Go toolchain rule:** `orders` cannot import `inventory/internal/stock`; the build fails.\n- Modules call each other through interfaces declared by the caller (`orders` declares `type Inventory interface{ Reserve(...) error }`), so an in-process implementation can later be replaced by a gRPC client without touching `orders`.\n- Each module owns its tables. No module queries another module's tables, even though they share a database server.",
    "### When to extract a service",
    "Good reasons: a team that needs its own release cadence; a component with very different scaling or resource needs (an image-processing worker); a component with a different security or compliance boundary; a domain boundary that has stayed stable for months. Weak reasons: \"it's more scalable\" (a stateless monolith scales horizontally too), \"it's modern\", or résumé-driven design.",
  ),
  deepDive: md(
    "### Fitness functions",
    "Boundaries that aren't checked erode. `internal/` catches imports of implementation packages, but not, say, `billing` importing `orders` when the agreed direction is the reverse. A **fitness function** is an automated check of an architectural rule that runs in CI; for Go, the input is the import graph from `go list -deps -json ./...` (or `golang.org/x/tools/go/packages`). The exercise implements the core of one. The system design track covers the idea in [Guarding architecture with fitness functions](/lesson/b2-evo-fitness-functions).",
    "### Extraction is a refactor, not a rewrite",
    "If `orders` already depends on an `Inventory` interface, extraction means: write an inventory service that wraps the existing module, write a client adapter that satisfies `Inventory` over gRPC or HTTP, and switch the wiring in `main`. The new failure modes (timeouts, unavailability) show up as new errors from the adapter, which is why domain code should already handle `Reserve` failing.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"errors"
	"fmt"
)

var (
	ErrOutOfStock  = errors.New("out of stock")
	ErrUnavailable = errors.New("inventory unavailable")
)

// ---- orders module: declares what it needs from inventory ----

type Inventory interface {
	Reserve(sku string, qty int) error
}

type Orders struct{ inv Inventory }

func (o Orders) Place(sku string, qty int) string {
	switch err := o.inv.Reserve(sku, qty); {
	case err == nil:
		return "placed"
	case errors.Is(err, ErrOutOfStock):
		return "rejected: out of stock"
	default:
		return "try later: " + err.Error()
	}
}

// ---- inventory module, in-process (modular monolith) ----

type localInventory struct{ stock map[string]int }

func (l *localInventory) Reserve(sku string, qty int) error {
	if l.stock[sku] < qty {
		return ErrOutOfStock
	}
	l.stock[sku] -= qty
	return nil
}

// ---- the same port after extraction: calls can now fail on the network ----

type remoteInventory struct {
	svc     *localInventory
	outages []bool // scripted outcomes standing in for a real network client
	calls   int
}

func (r *remoteInventory) Reserve(sku string, qty int) error {
	i := r.calls
	r.calls++
	if i < len(r.outages) && r.outages[i] {
		return fmt.Errorf("reserve %s: %w", sku, ErrUnavailable)
	}
	return r.svc.Reserve(sku, qty)
}

func chainAvailability(perHop float64, hops int) float64 {
	a := 1.0
	for range hops {
		a *= perHop
	}
	return a
}

func main() {
	local := &localInventory{stock: map[string]int{"pen": 2}}
	mono := Orders{inv: local}
	fmt.Println("monolith:", mono.Place("pen", 1), "|", mono.Place("pen", 5))

	remote := &remoteInventory{svc: local, outages: []bool{false, true}}
	split := Orders{inv: remote}
	fmt.Println("services:", split.Place("pen", 1), "|", split.Place("pen", 1))

	for _, hops := range []int{1, 3, 5, 10} {
		fmt.Printf("%2d sync hops at 99.9%%: %.2f%%\\n", hops, 100*chainAvailability(0.999, hops))
	}
}`,
    expectedOutput: `monolith: placed | rejected: out of stock
services: placed | try later: reserve pen: inventory unavailable
 1 sync hops at 99.9%: 99.90%
 3 sync hops at 99.9%: 99.70%
 5 sync hops at 99.9%: 99.50%
10 sync hops at 99.9%: 99.00%`,
  },
  walkthrough: [
    { lines: [13, 30], text: "The `orders` module declares the `Inventory` port it needs and handles three outcomes: success, a business rejection, and anything else. That third branch is what makes later extraction safe." },
    { lines: [32, 42], text: "In a modular monolith, inventory is a package and `Reserve` is a function call: no serialization, no timeouts, and a failure can only be a business rule." },
    { lines: [44, 59], text: "After extraction the same port is satisfied by a network client. Here the outcomes are scripted to stay deterministic; a real adapter would make a gRPC or HTTP call with a deadline. The second call hits an outage, a failure mode that didn't exist in-process." },
    { lines: [61, 67], text: "The availability model: multiply per-hop availability across a synchronous chain (`for range hops` is range-over-int, Go 1.22)." },
    { lines: [69, 81], text: "`orders` code is unchanged between the two wirings in `main`; only the adapter differs. The table shows how quickly synchronous hops erode availability." },
  ],
  mistakes: [
    {
      title: 'Starting with microservices for a new product',
      explanation: "Early on, domain boundaries are still moving. Each boundary you get wrong becomes a cross-service API to version and a distributed transaction to manage. Start with a modular monolith, learn where the seams are, and extract when there's a concrete reason (team autonomy, scaling profile, isolation).",
    },
    {
      title: 'A "modular" monolith whose modules reach into each other',
      wrong: `package billing

import "example.com/shop/internal/orders/internal/postgres" // build error, good
import "example.com/shop/internal/orders/store"             // compiles, still wrong`,
      right: `package billing

type OrderTotals interface {
	TotalFor(orderID string) (Money, error)
}
// main passes orders.Service, which satisfies OrderTotals`,
      explanation: "Without a nested `internal/`, any module can import another's storage package and couple itself to its tables. Hide implementations under each module's `internal/`, expose a small API, and check direction rules with a fitness function.",
    },
    {
      title: 'Treating an extracted service like a function call',
      wrong: `if err := inv.Reserve(sku, qty); err != nil {
	return ErrOutOfStock // every error assumed to be "no stock"
}`,
      right: `switch err := inv.Reserve(sku, qty); {
case errors.Is(err, ErrOutOfStock):
	return ErrOutOfStock
case err != nil:
	return fmt.Errorf("reserve: %w", err) // retryable, maybe 503 to the client
}`,
      explanation: "A timeout or connection error is not a business rejection. Collapsing them tells customers an item is out of stock when the network blipped. Distinguish business errors from infrastructure errors at module boundaries from day one.",
    },
  ],
  bestPractices: [
    "Default to a modular monolith: one binary, modules as packages with nested internal/ implementations.",
    "Let modules depend on each other through caller-declared interfaces, so any module can later become a remote adapter.",
    "Give each module its own tables and never query another module's.",
    "Keep synchronous call chains short; every hop multiplies failure probability and adds latency.",
    "Extract a service for a concrete reason (team autonomy, scaling profile, isolation), and check module rules in CI.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'A request synchronously calls four services, each 99.5% available. What does the model print?',
      code: `package main

import "fmt"

func main() {
	a := 1.0
	for range 4 {
		a *= 0.995
	}
	fmt.Printf("%.2f%%\\n", a*100)
}`,
      answer: '98.01%',
      explanation: "0.995⁴ ≈ 0.9801. Four 99.5% services in a synchronous chain give roughly 98%, about 14 hours of failed requests in a 30-day month.",
    },
    {
      kind: 'mcq',
      prompt: 'Which is the strongest reason to extract a module into its own service?',
      options: [
        'Microservices are more modern',
        'A separate team needs to release it independently, and its domain boundary has been stable for months',
        'The monolith can\'t scale horizontally',
        'It makes local development simpler',
      ],
      answer: 1,
      explanation: "Independent deployment for an independent team on a stable boundary is the core benefit. A stateless monolith scales horizontally fine, and local development usually gets harder with more services.",
    },
    {
      kind: 'mcq',
      prompt: 'In a Go modular monolith, `orders` tries to import `example.com/shop/internal/inventory/internal/stock`. What happens?',
      options: [
        'It compiles; internal/ is only a naming convention',
        'The go command rejects it: use of internal package ... not allowed',
        'It compiles with a vet warning',
        'It works only if both packages are in the same directory',
      ],
      answer: 1,
      explanation: "`inventory/internal/stock` is importable only from the tree rooted at `inventory`. That makes the module boundary compiler-enforced.",
    },
  ],
  exercises: [
    {
      id: 'l7-microservices-when-ex1',
      title: 'A fitness function for module boundaries',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "The shop is a modular monolith. Packages under `shop/modules/<name>/...` belong to module `<name>`. The rules:",
        "1. A package in module A may import packages of another module B **only** via `shop/modules/B/api`.\n2. Imports within the same module, and imports of anything outside `shop/modules/` (stdlib, `shop/platform/...`), are always allowed.",
        "Implement `Violations(graph map[string][]string) []string`, where `graph` maps each package path to its imports (as `go list -deps -json` would provide). Return one string per violation, `\"<from> -> <to>\"`, **sorted**. Packages outside `shop/modules/` are never checked as importers.",
      ),
      starter: `package main

import (
	"fmt"
	"strings"
)

const prefix = "shop/modules/"

// module returns the module name for a package path, or "" if it is not in a module.
func module(pkg string) string {
	rest, ok := strings.CutPrefix(pkg, prefix)
	if !ok {
		return ""
	}
	name, _, _ := strings.Cut(rest, "/")
	return name
}

func Violations(graph map[string][]string) []string {
	// TODO: apply the rules and return sorted "<from> -> <to>" strings
	return nil
}

func main() {
	fmt.Println(Violations(map[string][]string{
		"shop/modules/orders":    {"shop/modules/inventory/api", "shop/modules/billing/internal/ledger"},
		"shop/modules/billing/x": {"shop/modules/billing/internal/ledger", "fmt"},
	}))
}`,
      solution: `package main

import (
	"fmt"
	"sort"
	"strings"
)

const prefix = "shop/modules/"

// module returns the module name for a package path, or "" if it is not in a module.
func module(pkg string) string {
	rest, ok := strings.CutPrefix(pkg, prefix)
	if !ok {
		return ""
	}
	name, _, _ := strings.Cut(rest, "/")
	return name
}

func Violations(graph map[string][]string) []string {
	var out []string
	for from, imports := range graph {
		a := module(from)
		if a == "" {
			continue
		}
		for _, to := range imports {
			b := module(to)
			if b == "" || b == a || to == prefix+b+"/api" {
				continue
			}
			out = append(out, from+" -> "+to)
		}
	}
	sort.Strings(out)
	return out
}

func main() {
	fmt.Println(Violations(map[string][]string{
		"shop/modules/orders":    {"shop/modules/inventory/api", "shop/modules/billing/internal/ledger"},
		"shop/modules/billing/x": {"shop/modules/billing/internal/ledger", "fmt"},
	}))
}`,
      hints: [
        "Use the provided `module` helper on both ends of each import edge.",
        "Skip the edge when the importer isn't in a module, the target isn't in a module, both are the same module, or the target is exactly `prefix + B + \"/api\"`.",
        "Map iteration order is random, so collect everything and `sort.Strings` before returning.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"reflect"
	"testing"
)

func TestViolations(t *testing.T) {
	graph := map[string][]string{
		"shop/modules/orders": {
			"fmt",
			"shop/platform/log",
			"shop/modules/orders/internal/store",
			"shop/modules/inventory/api",
			"shop/modules/inventory/internal/stock",
		},
		"shop/modules/billing/invoice": {
			"shop/modules/orders/api",
			"shop/modules/orders",
			"shop/modules/billing/internal/ledger",
		},
		"shop/modules/inventory/api": {"shop/modules/inventory/internal/stock"},
		"shop/cmd/shop": {
			"shop/modules/orders/internal/store",
			"shop/modules/billing/invoice",
		},
		"shop/platform/log": {"shop/modules/orders/api"},
	}
	want := []string{
		"shop/modules/billing/invoice -> shop/modules/orders",
		"shop/modules/orders -> shop/modules/inventory/internal/stock",
	}
	got := Violations(graph)
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("Violations =\\n%q\\nwant\\n%q", got, want)
	}
}

func TestApiPrefixIsExact(t *testing.T) {
	got := Violations(map[string][]string{
		"shop/modules/a": {"shop/modules/b/api/internal/x", "shop/modules/b/apix", "shop/modules/b/api"},
	})
	want := []string{
		"shop/modules/a -> shop/modules/b/api/internal/x",
		"shop/modules/a -> shop/modules/b/apix",
	}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("Violations = %q, want %q", got, want)
	}
}

func TestClean(t *testing.T) {
	if got := Violations(map[string][]string{"shop/modules/a": {"shop/modules/a/x", "net/http"}}); len(got) != 0 {
		t.Fatalf("Violations = %q, want none", got)
	}
}`,
      },
      expectedOutputDescription: 'All three tests pass.',
    },
  ],
  summary: [
    'Microservices mainly buy independent deployment for independent teams; they cost network failure, distributed data and operations.',
    'Synchronous chains multiply unavailability: 0.999ⁿ falls fast as n grows.',
    'A Go modular monolith uses packages, caller-declared interfaces and nested internal/ for real module boundaries.',
    'Check module dependency rules automatically with a fitness function over the import graph.',
    'Extract a service for a concrete reason; with ports in place, extraction is a new adapter plus rewiring.',
  ],
  furtherReading: [
    { title: 'Martin Fowler: MonolithFirst', url: 'https://martinfowler.com/bliki/MonolithFirst.html', kind: 'blog' },
    { title: 'Martin Fowler: Microservice Trade-Offs', url: 'https://martinfowler.com/articles/microservice-trade-offs.html', kind: 'blog' },
    { title: 'Organizing a Go module', url: 'https://go.dev/doc/modules/layout', kind: 'official' },
    { title: 'cmd/go: List packages or modules', url: 'https://pkg.go.dev/cmd/go#hdr-List_packages_or_modules', kind: 'official', note: 'go list -deps -json provides the import graph for checks like the exercise.' },
  ],
  thinking: {
    model:
      'A service boundary turns a function call into a network call, trading in-process guarantees (it returns, in nanoseconds, inside one transaction) for organisational independence. Pay that tax only when independent teams, scaling or failure isolation are a present need, not a hoped-for one.',
    questions: [
      'How many teams ship this system, and do their releases block each other today?',
      'Does one part have very different load, scaling or risk from the rest?',
      'How many synchronous hops would a user request cross, and what does that do to availability and latency?',
      'Are module boundaries already clean inside the monolith, or would we be distributing a tangle?',
      'Can we operate more services: deploy pipelines, tracing, on-call?',
    ],
    approach: [
      'Start as a modular monolith: feature packages, interfaces at module edges, nested `internal/`.',
      'Enforce module rules with an automated import-graph check in CI.',
      'Estimate the cost of a split: multiply availabilities and add latencies along the call chain.',
      'Extract a module only when a named signal appears: team contention, divergent scaling or an isolation need.',
      'Extract by writing a network adapter behind the existing port and rewiring main.',
    ],
    rulesOfThumb: [
      'With one or two teams, a modular monolith is almost always the right default.',
      'Synchronous chains multiply downtime: five 99.9% services in series give roughly 99.5%.',
      'If modules cannot stay apart inside one binary, a network between them will not fix it.',
      'Prefer asynchronous messages between services to long synchronous call chains.',
    ],
    misconceptions: [
      {
        myth: 'Microservices are mainly a scaling technique.',
        reality: 'They mostly buy team independence; a monolith can scale horizontally too.',
      },
      {
        myth: 'A remote call is just a slower function call.',
        reality: 'It can fail partway or time out with an unknown outcome, which changes how the caller must be written.',
      },
    ],
    models: ['simplest-thing-then-evolve', 'coordination-is-expensive', 'estimate-first'],
  },
}
