import type { Lesson } from '../../../../types/content.ts'
import { fence, md } from './md.ts'

export const lesson: Lesson = {
  id: 'b2-found-modularity-dependencies',
  moduleId: 'b2-m1-foundations',
  title: 'Modules and dependency direction',
  minutes: 16,
  glossary: ['sd-information-hiding', 'sd-acyclic-dependencies', 'sd-dependency-inversion', 'sd-instability', 'sd-coupling', 'internal-package'],
  objectives: [
    'Explain information hiding: modules are defined by the design decisions they hide',
    'State the acyclic dependencies principle and why Go enforces it for packages',
    'Apply the dependency inversion principle with a small interface owned by the consumer',
    'Break an import cycle and check, with a test, that domain code does not mention an adapter',
  ],
  skills: ['architecture', 'interfaces'],
  intro: md(
    "A **module** is a unit you can understand, change and test mostly on its own: a Go package, a group of packages, or a service. The previous lesson measured coupling; this one is about the two decisions that control it: **what each module hides**, and **which way the arrows between modules point**.",
    "David Parnas's 1972 paper *On the Criteria To Be Used in Decomposing Systems into Modules* made the case that a system should be split by **information hiding**: each module hides a design decision that is likely to change (a data format, an algorithm, a vendor), behind an interface that is unlikely to change. Splitting by processing steps (read input, then transform, then print) spreads every such decision across all modules.",
    "Direction matters as much as boundaries. If business rules import the database package, every storage change can break business rules. Robert C. Martin's **dependency inversion principle** says high-level policy should not depend on low-level details; both should depend on abstractions. In Go that abstraction is a **small interface declared by the code that uses it**, and Go's compiler adds one more rule for free: **package imports may not form a cycle**.",
  ),
  analogy: md(
    "A wall socket. The building's wiring (the high-level policy: deliver 230 V safely) defines the socket shape. Appliance makers build plugs to fit it. The building does not change when you buy a new kettle, and the kettle maker never needs your building's wiring diagram. If instead each building were wired specifically for the appliances in it, replacing a kettle would mean calling an electrician.",
    "The socket is the **interface owned by the consumer of power**; the plug is the adapter. The dependency (\"must fit the socket\") points from the appliance to the building's standard, even though electricity flows the other way.",
  ),
  visual: {
    spec: {
      kind: 'interface',
      props: {
        interfaces: [
          { name: 'orders.Payments (declared by orders)', methods: [{ sig: 'Charge(o Order) (string, error)' }] },
          { name: 'signup.Notifier (declared by signup)', methods: [{ sig: 'Notify(to, msg string) error' }] },
        ],
        types: [
          { name: 'billing.Billing', methods: [{ sig: 'Charge(o Order) (string, error)', receiver: 'pointer' }] },
          { name: 'billing.FakeBilling', methods: [{ sig: 'Charge(o Order) (string, error)', receiver: 'value' }] },
          { name: 'email.SMTPMailer', methods: [{ sig: 'Notify(to, msg string) error', receiver: 'pointer' }] },
          { name: 'sms.Sender', methods: [{ sig: 'Send(phone, msg string) error', receiver: 'value' }] },
        ],
      },
    },
    caption: md(
      "The interfaces live in the packages that **use** them (`orders`, `signup`). Connect the concrete types: `*billing.Billing` and the test fake satisfy `Payments`; `*email.SMTPMailer` satisfies `Notifier`. `sms.Sender` does not (its method is called `Send`), so plugging SMS in needs a tiny adapter type. None of the implementers had to import or declare anything to satisfy the interface: Go interfaces are satisfied implicitly, which is what makes consumer-owned interfaces cheap.",
    ),
  },
  internals: md(
    "### Information hiding",
    "Ask of every module: **what decision does it hide?** A `storage` package hides \"we use Postgres and this schema\". A `pricing` package hides \"discounts are computed with these rules\". If you cannot name the hidden decision, the module is probably split by step or by technical type, and changes will cut across it. In Go, the unexported identifiers of a package are its hidden part; the exported API is the promise.",
    "### Acyclic dependencies",
    "Martin's **acyclic dependencies principle** says the dependency graph of modules must have no cycles. A cycle makes all modules in it one unit in practice: you cannot build, test, version or understand one without the others. Go makes this a compiler rule. The spec's [import declarations](https://go.dev/ref/spec#Import_declarations) section states that it is illegal for a package to import itself, directly or indirectly. The go command reports a cycle like this (recorded output, Go 1.27.5):",
    fence(`package example.com/shop/billing
	imports example.com/shop/orders from billing.go
	imports example.com/shop/billing from orders.go: import cycle not allowed`, 'text'),
    "### Three ways to break a cycle",
    "1. **Dependency inversion**: the package that calls out (`orders`) declares an interface for what it needs; the other package (`billing`) implements it and may import `orders` for its types. The source dependency now points one way only.\n2. **Move the shared part down**: if both need `Order`, and nothing else ties them, put `Order` in a third, more stable package both import. Use with care; a growing `types` package becomes a coupling magnet.\n3. **Merge**: if two packages cannot be understood separately, they may really be one module.",
    "### Dependency inversion",
    "The principle has two parts: high-level modules should not depend on low-level modules (both depend on abstractions), and abstractions should not depend on details. The key move is **ownership**: the abstraction belongs with the policy, not with the detail. Control flow still goes from `orders` to `billing` at runtime, but the **source code dependency** goes from `billing` to `orders`. That inversion is where the name comes from.",
    "Go idiom matches this exactly: [Go Code Review Comments](https://go.dev/wiki/CodeReviewComments#interfaces) advises that interfaces generally belong in the package that uses values of the interface type, not the package that implements them, and that you should not define interfaces before they are used.",
  ),
  deepDive: md(
    "### Stable dependencies and stable abstractions",
    "Two companion principles from Martin tie this to the instability metric (`I = Ce / (Ca + Ce)`) from the coupling lesson:",
    "- **Stable dependencies**: depend in the direction of stability. A package with I = 0.2 should not import one with I = 0.9.\n- **Stable abstractions**: a stable package should be abstract (interfaces, core types), so it can be extended without being modified. A stable **concrete** package is painful: everything depends on it and every change to it ripples.",
    "Dependency inversion is how you fix a violation: when a stable package needs something volatile, it declares an interface (abstract, stable) and the volatile package implements it.",
    "### Runtime vs source dependencies",
    "Diagrams often mix two different arrows. A **runtime** arrow says who calls whom; a **source** arrow says who imports whom. With dependency inversion they point in opposite directions. When you review a design, ask which kind of arrow a diagram shows; the architecture diagram below draws runtime calls and labels the source dependency separately.",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Runtime calls vs source dependencies in one Go binary',
        design: {
          nodes: [
            { id: 'client', kind: 'client', label: 'Shopper', x: 80, y: 300 },
            { id: 'http', kind: 'go-service', label: 'cmd/shop (main + HTTP)', x: 280, y: 300, config: { imports: 'orders, billing, storage', role: 'composition root' } },
            { id: 'orders', kind: 'go-service', label: 'package orders (policy)', x: 500, y: 300, config: { imports: 'nothing internal', declares: 'Payments, Store interfaces' } },
            { id: 'billing', kind: 'go-service', label: 'package billing (detail)', x: 720, y: 170, config: { imports: 'orders', implements: 'orders.Payments' } },
            { id: 'storage', kind: 'go-service', label: 'package storage (detail)', x: 720, y: 430, config: { imports: 'orders', implements: 'orders.Store' } },
            { id: 'psp', kind: 'external-api', label: 'Payment provider', x: 910, y: 170, config: { timeoutMs: 3000 } },
            { id: 'db', kind: 'postgres', label: 'Postgres', x: 910, y: 430, replicas: 2 },
          ],
          edges: [
            { id: 'c-h', from: 'client', to: 'http', protocol: 'https' },
            { id: 'h-o', from: 'http', to: 'orders', protocol: 'tcp', label: 'call: Place(order)' },
            { id: 'o-b', from: 'orders', to: 'billing', protocol: 'tcp', label: 'call via Payments (source arrow points back)' },
            { id: 'o-s', from: 'orders', to: 'storage', protocol: 'tcp', label: 'call via Store (source arrow points back)' },
            { id: 'b-p', from: 'billing', to: 'psp', protocol: 'https' },
            { id: 's-d', from: 'storage', to: 'db', protocol: 'sql' },
          ],
          flows: [
            {
              id: 'place', name: 'Place an order', steps: [
                { edge: 'c-h', note: 'POST /orders' },
                { edge: 'h-o', note: 'main wired orders with billing + storage' },
                { edge: 'o-s', note: 'Store.Save: orders only knows the interface' },
                { edge: 's-d', note: 'INSERT ...' },
                { edge: 's-d', reverse: true },
                { edge: 'o-s', reverse: true },
                { edge: 'o-b', note: 'Payments.Charge' },
                { edge: 'b-p' },
                { edge: 'b-p', reverse: true },
                { edge: 'o-b', reverse: true, note: 'receipt or wrapped error' },
                { edge: 'h-o', reverse: true },
                { edge: 'c-h', reverse: true },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "The four Go boxes are packages compiled into **one binary**; edges between them are in-process calls. At **runtime** `orders` calls `billing` and `storage`. In **source code** the arrows point the other way: `billing` and `storage` import `orders` to implement its interfaces, and `orders` imports neither. Only `cmd/shop` imports everything, because it wires concrete types together. Replace the payment provider or the database and `orders` does not recompile.",
    ),
  },
  tradeoffs: md(
    "- **Consumer-owned interface vs direct import**: the interface makes the policy testable with fakes and lets details change independently. It costs one more type and a little indirection; with a single implementation and no tests needing a fake, a direct call is simpler and fine.\n- **Moving shared types down vs inversion**: a shared lower package is easy but tends to grow into `common`. Inversion keeps ownership clear but means detail packages import the policy package.\n- **Many small packages vs few cohesive ones**: small packages give fine-grained hiding but more import paths and more exported surface. Go's standard library leans towards fewer, cohesive packages.\n- **Enforcing direction**: Go enforces acyclicity, not direction. \"domain must not import storage\" is a convention unless you test it (as the exercise does) or lint it.",
    "Invert a dependency when the arrow points from something stable or important to something volatile or replaceable; leave it alone otherwise.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"errors"
	"fmt"
	"sort"
	"strings"
)

// ===== Part 1: Go refuses import cycles; the package graph must be a DAG =====

// buildOrder returns packages with dependencies first, like the order the
// go command compiles them, or an error naming the cycle.
func buildOrder(g map[string][]string) ([]string, error) {
	const (
		unvisited = iota
		visiting
		done
	)
	state := map[string]int{}
	var order, stack []string
	var visit func(p string) error
	visit = func(p string) error {
		switch state[p] {
		case visiting:
			i := 0
			for stack[i] != p {
				i++
			}
			cycle := append(append([]string{}, stack[i:]...), p)
			return errors.New("import cycle not allowed: " + strings.Join(cycle, " -> "))
		case done:
			return nil
		}
		state[p] = visiting
		stack = append(stack, p)
		deps := append([]string{}, g[p]...)
		sort.Strings(deps)
		for _, d := range deps {
			if err := visit(d); err != nil {
				return err
			}
		}
		stack = stack[:len(stack)-1]
		state[p] = done
		order = append(order, p)
		return nil
	}
	pkgs := make([]string, 0, len(g))
	for p := range g {
		pkgs = append(pkgs, p)
	}
	sort.Strings(pkgs)
	for _, p := range pkgs {
		if err := visit(p); err != nil {
			return nil, err
		}
	}
	return order, nil
}

// ===== Part 2: dependency inversion with a consumer-owned interface =====

// --- "package orders": high-level policy. Imports nothing about billing. ---

type Order struct {
	Customer string
	Cents    int
}

// Payments is declared HERE, by the code that needs it, in its own terms.
type Payments interface {
	Charge(o Order) (receipt string, err error)
}

type OrderService struct{ pay Payments }

func (s *OrderService) Place(o Order) (string, error) {
	if o.Cents <= 0 {
		return "", errors.New("orders: empty order")
	}
	r, err := s.pay.Charge(o)
	if err != nil {
		return "", fmt.Errorf("orders: payment failed: %w", err)
	}
	return r, nil
}

// --- "package billing": a detail. It imports orders (for Order) and satisfies orders.Payments. ---

type Billing struct{ next int }

func (b *Billing) Charge(o Order) (string, error) {
	if o.Customer == "blocked" {
		return "", errors.New("card declined")
	}
	b.next++
	return fmt.Sprintf("INV-%03d %s %d.%02d", b.next, o.Customer, o.Cents/100, o.Cents%100), nil
}

func main() {
	before := map[string][]string{
		"main":    {"orders", "billing"},
		"orders":  {"billing"}, // orders calls billing.Charge
		"billing": {"orders"},  // billing needs orders.Order for invoices
	}
	after := map[string][]string{
		"main":    {"orders", "billing"},
		"orders":  {},         // owns the Payments interface
		"billing": {"orders"}, // implements orders.Payments
	}
	if _, err := buildOrder(before); err != nil {
		fmt.Println("before:", err)
	}
	order, _ := buildOrder(after)
	fmt.Println("after: build order", order)

	// main is the composition root: the only place that knows both packages.
	svc := &OrderService{pay: &Billing{}}
	for _, o := range []Order{{"ada", 1999}, {"blocked", 500}, {"bob", 0}} {
		r, err := svc.Place(o)
		fmt.Printf("%-8s -> %q %v\\n", o.Customer, r, err)
	}
}`,
    expectedOutput: `before: import cycle not allowed: billing -> orders -> billing
after: build order [orders billing main]
ada      -> "INV-001 ada 19.99" <nil>
blocked  -> "" orders: payment failed: card declined
bob      -> "" orders: empty order`,
  },
  walkthrough: [
    { lines: [12, 60], text: "`buildOrder` is a depth-first topological sort, the same idea the go command uses to compile dependencies first. A package seen again while still `visiting` closes a cycle, and the error names it. Keys and dependencies are sorted so the output is deterministic." },
    { lines: [64, 74], text: "The policy side (`orders`). It owns `Order` and declares `Payments`, the one operation it needs, in its own vocabulary. Nothing here knows how charging works." },
    { lines: [76, 87], text: "`OrderService` depends only on the interface. It validates, charges and wraps errors with `%w` so callers can still inspect the cause." },
    { lines: [89, 99], text: "The detail side (`billing`). It uses `orders.Order` (source dependency billing → orders) and satisfies `orders.Payments` implicitly, just by having the method." },
    { lines: [102, 117], text: "Two package graphs. **Before**: orders imports billing to charge, and billing imports orders for the `Order` type: a cycle Go would reject. **After**: orders imports nothing, billing imports orders, main imports both. The build order is a valid DAG order." },
    { lines: [119, 124], text: "`main` is the composition root: it is the only place that picks `*Billing` as the `Payments`. Three orders show the success path, a wrapped payment error, and a rule enforced before any payment is attempted." },
  ],
  failureExperiment: {
    instructions: md(
      "**Experiment 1 (Go, real execution).** In the `after` graph, add `\"billing\"` to the dependencies of `\"orders\"` and run again. The program reports `import cycle not allowed: billing -> orders -> billing`. This is the situation you would be in if `orders` imported `billing` to get a helper constant: one small convenience import re-creates the cycle.",
      "**Experiment 2 (Go, real execution).** Add a second implementation of `Payments`:",
      fence(`type FailingBilling struct{}

func (FailingBilling) Charge(Order) (string, error) { return "", errors.New("provider timeout") }`),
      "Wire `&OrderService{pay: FailingBilling{}}` and place an order. `OrderService` did not change, and you just tested its error path without a payment provider. Now try to wire `&OrderService{pay: \"stripe\"}`: the compiler rejects it because `string` does not implement `Payments` (missing method `Charge`).",
      "**Experiment 3 (real toolchain, locally).** Create a module with two packages that import each other (as in *Technical fundamentals*) and run `go build ./...` to see the cycle error yourself. The sandbox only runs single-file programs, so this one needs your own machine.",
    ),
  },
  production: md(
    "- **Make direction a test, not a hope**: a small test or CI script using `go list -deps` (or `go/parser`, as in the exercise) that fails when `internal/orders` imports `internal/storage` keeps the rule alive after the people who designed it move on.\n- **Use `internal/`** to hide packages that are implementation details of a module or subtree; the go command refuses imports from outside.\n- **Keep interfaces small**: one to three methods, named for the role (`Payments`, `Store`), not the implementation (`PostgresStoreInterface`).\n- **Constructor injection in `main`**: build concrete adapters once at startup and pass them in. Avoid package-level globals that hide dependencies (common coupling).\n- **Watch for re-coupling through types**: an interface method that returns `*sql.Rows` or `*http.Response` hides nothing; return domain types.",
  ),
  mistakes: [
    {
      title: 'Declaring the interface next to its only implementation',
      wrong: `package billing

type PaymentsInterface interface { Charge(o orders.Order) (string, error) }
type Billing struct{}`,
      right: `package orders

// declared where it is used
type Payments interface { Charge(o Order) (string, error) }`,
      explanation: "If `orders` must import `billing` to get the interface, the source arrow still points from policy to detail, and with `billing` importing `orders.Order` you have a cycle. Declare the interface in the consumer.",
    },
    {
      title: 'Breaking a cycle with a growing "types" package',
      explanation: "Moving every shared struct into `models` or `types` removes the cycle but creates a package everything imports, with low cohesion. It is fine for a few genuinely shared value types; it is a smell when it holds most of the domain.",
    },
    {
      title: 'Interfaces that leak the detail',
      wrong: `type Store interface {
	Query(sql string, args ...any) (*sql.Rows, error)
}`,
      right: `type Store interface {
	SaveOrder(ctx context.Context, o Order) error
	OrderByID(ctx context.Context, id string) (Order, error)
}`,
      explanation: "An interface shaped like the detail's API hides nothing; the policy still writes SQL and imports `database/sql`. Shape the interface around what the policy needs.",
    },
    {
      title: 'Hiding dependencies in package-level variables',
      wrong: `var DefaultMailer = &SMTPMailer{Host: "smtp.internal"}

func Register(email string) error { return DefaultMailer.Notify(email, "hi") }`,
      explanation: "The dependency is invisible in signatures and shared by every caller and test. Tests that replace it interfere with each other when run in parallel. Pass the dependency in through a constructor.",
    },
  ],
  bestPractices: [
    "Split modules by the design decision they hide, not by processing step or technical type.",
    "Keep the package graph acyclic by design; Go will reject cycles, so plan the direction early.",
    "Declare small interfaces in the package that uses them; let implementations satisfy them implicitly.",
    "Point dependencies towards stable, abstract code; wire concrete details in `main`.",
    "Check important dependency rules automatically in CI.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'The policy depends on a consumer-owned `Clock` interface. What does this print?',
      code: `package main

import "fmt"

type Clock interface{ Now() int }

type fixed int

func (f fixed) Now() int { return int(f) }

type Token struct {
	clock Clock
	ttl   int
}

func (t Token) Expired(issued int) bool { return t.clock.Now()-issued > t.ttl }

func main() {
	t := Token{clock: fixed(100), ttl: 30}
	fmt.Println(t.Expired(80), t.Expired(60))
	t.clock = fixed(200)
	fmt.Println(t.Expired(180))
}`,
      answer: `false true
false`,
      explanation: "100 − 80 = 20 is not more than 30; 100 − 60 = 40 is. After swapping in a different clock, 200 − 180 = 20. Injecting the clock through an interface makes time-dependent policy deterministic to test.",
    },
    {
      kind: 'mcq',
      prompt: 'Package `orders` calls `billing.Charge`, and package `billing` needs `orders.Order`. Which change removes the import cycle while keeping business rules independent of billing?',
      options: [
        'Make billing import orders and orders import billing through a blank import',
        'Declare a `Payments` interface in `orders`; `billing` implements it; `main` wires them',
        'Copy the Charge function into orders',
        'Move all of orders into billing',
      ],
      answer: 1,
      explanation: "Dependency inversion: the policy owns the abstraction, the detail implements it, and the source dependency points from billing to orders only.",
    },
    {
      kind: 'mcq',
      prompt: 'According to Parnas, what should determine module boundaries?',
      options: [
        'The steps of the processing pipeline, in order',
        'The design decisions that are likely to change, each hidden inside one module',
        'One module per database table',
        'Team seniority',
      ],
      answer: 1,
      explanation: "Information hiding: each module hides a decision behind an interface, so when the decision changes, only that module changes.",
    },
    {
      kind: 'findbug',
      prompt: 'This file is the domain package `orders`. Which line breaks the intended dependency direction?',
      code: `package orders

import (
	"context"
	"example.com/shop/internal/postgres"
)

type Store interface {
	Save(ctx context.Context, o Order) error
}

type Service struct{ store Store }

func NewService() *Service {
	return &Service{store: postgres.NewStore()}
}`,
      bugLines: [5, 15],
      explanation: "The domain declares a `Store` port but then imports the Postgres adapter and constructs it itself, so `orders` depends on `postgres` again. Take the `Store` as a constructor parameter and let `main` choose the implementation.",
    },
  ],
  exercises: [
    {
      id: 'b2-dip-notifier',
      title: 'Invert the dependency on the mailer',
      kind: 'debug',
      difficulty: 'medium',
      prompt: md(
        "The signup policy depends directly on the `SMTPMailer` adapter, so it cannot be tested without it and any change to email delivery touches the domain.",
        "- Declare a `Notifier` interface in the domain section with the method `Notify(to, msg string) error`.\n- Change `Signup` and `NewSignup` to depend on `Notifier` instead of `*SMTPMailer`.\n- Keep the behavior: emails are trimmed and lowercased, invalid ones return `ErrInvalidEmail`, duplicates send nothing, and notifier errors are wrapped.",
        "One test drives `Signup` with a fake. A second test is a small **fitness function**: it parses `main.go` and fails if `Signup`, `NewSignup` or any `Signup` method mentions `SMTPMailer`.",
      ),
      starter: `package main

import (
	"errors"
	"fmt"
	"strings"
)

// ===== domain: signup policy. Must not mention SMTPMailer. =====

var ErrInvalidEmail = errors.New("invalid email")

// TODO: declare a Notifier interface here (the port the domain needs)
// and make Signup depend on it instead of on *SMTPMailer.

type Signup struct {
	mailer *SMTPMailer
	users  map[string]bool
}

func NewSignup(m *SMTPMailer) *Signup {
	return &Signup{mailer: m, users: map[string]bool{}}
}

// Register stores a new user and sends a welcome message.
// Duplicate registrations are a no-op that sends nothing.
func (s *Signup) Register(email string) error {
	email = strings.ToLower(strings.TrimSpace(email))
	if !strings.Contains(email, "@") {
		return ErrInvalidEmail
	}
	if s.users[email] {
		return nil
	}
	s.users[email] = true
	if err := s.mailer.Notify(email, "welcome!"); err != nil {
		return fmt.Errorf("signup: %w", err)
	}
	return nil
}

// ===== infrastructure: an email adapter (a detail) =====

type SMTPMailer struct{ Sent []string }

func (m *SMTPMailer) Notify(to, msg string) error {
	m.Sent = append(m.Sent, to+": "+msg)
	return nil
}

func main() {
	mailer := &SMTPMailer{}
	s := NewSignup(mailer) // composition root
	fmt.Println(s.Register("Ada@example.com"), s.Register("nope"))
	fmt.Println(mailer.Sent)
}`,
      solution: `package main

import (
	"errors"
	"fmt"
	"strings"
)

// ===== domain: signup policy. Must not mention SMTPMailer. =====

var ErrInvalidEmail = errors.New("invalid email")

// Notifier is the port the domain needs, declared by the domain.
type Notifier interface {
	Notify(to, msg string) error
}

type Signup struct {
	notify Notifier
	users  map[string]bool
}

func NewSignup(n Notifier) *Signup {
	return &Signup{notify: n, users: map[string]bool{}}
}

// Register stores a new user and sends a welcome message.
// Duplicate registrations are a no-op that sends nothing.
func (s *Signup) Register(email string) error {
	email = strings.ToLower(strings.TrimSpace(email))
	if !strings.Contains(email, "@") {
		return ErrInvalidEmail
	}
	if s.users[email] {
		return nil
	}
	s.users[email] = true
	if err := s.notify.Notify(email, "welcome!"); err != nil {
		return fmt.Errorf("signup: %w", err)
	}
	return nil
}

// ===== infrastructure: an email adapter (a detail) =====

type SMTPMailer struct{ Sent []string }

func (m *SMTPMailer) Notify(to, msg string) error {
	m.Sent = append(m.Sent, to+": "+msg)
	return nil
}

func main() {
	mailer := &SMTPMailer{}
	s := NewSignup(mailer) // composition root
	fmt.Println(s.Register("Ada@example.com"), s.Register("nope"))
	fmt.Println(mailer.Sent)
}`,
      hints: [
        "`type Notifier interface { Notify(to, msg string) error }` goes in the domain section.",
        "Rename the field too (e.g. `notify Notifier`), since the test checks for the identifier `SMTPMailer`, not the field name.",
        "`*SMTPMailer` already has the right method, so `main` keeps working unchanged.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"errors"
	"go/ast"
	"go/parser"
	"go/token"
	"testing"
)

type fakeNotifier struct {
	to  []string
	err error
}

func (f *fakeNotifier) Notify(to, msg string) error {
	if f.err != nil {
		return f.err
	}
	f.to = append(f.to, to)
	return nil
}

func TestSignupUsesAnyNotifier(t *testing.T) {
	f := &fakeNotifier{}
	s := NewSignup(f) // must accept any type with Notify(to, msg string) error
	if err := s.Register(" Ada@Example.com "); err != nil {
		t.Fatal(err)
	}
	if err := s.Register("ada@example.com"); err != nil {
		t.Fatal(err)
	}
	if len(f.to) != 1 || f.to[0] != "ada@example.com" {
		t.Fatalf("notified %v, want exactly [ada@example.com]", f.to)
	}
	if err := s.Register("not-an-email"); !errors.Is(err, ErrInvalidEmail) {
		t.Fatalf("err = %v, want ErrInvalidEmail", err)
	}
	boom := errors.New("smtp down")
	if err := NewSignup(&fakeNotifier{err: boom}).Register("bob@example.com"); !errors.Is(err, boom) {
		t.Fatalf("err = %v, want it to wrap the notifier error", err)
	}
}

// A fitness function: the domain (Signup, NewSignup and Signup's methods)
// must not mention the SMTPMailer adapter anywhere.
func TestDomainDoesNotDependOnAdapter(t *testing.T) {
	f, err := parser.ParseFile(token.NewFileSet(), "main.go", nil, 0)
	if err != nil {
		t.Fatal(err)
	}
	isDomain := func(d ast.Decl) bool {
		switch d := d.(type) {
		case *ast.FuncDecl:
			if d.Name.Name == "NewSignup" {
				return true
			}
			if d.Recv != nil && len(d.Recv.List) == 1 {
				if star, ok := d.Recv.List[0].Type.(*ast.StarExpr); ok {
					if id, ok := star.X.(*ast.Ident); ok && id.Name == "Signup" {
						return true
					}
				}
			}
		case *ast.GenDecl:
			for _, s := range d.Specs {
				if ts, ok := s.(*ast.TypeSpec); ok && ts.Name.Name == "Signup" {
					return true
				}
			}
		}
		return false
	}
	for _, d := range f.Decls {
		if !isDomain(d) {
			continue
		}
		ast.Inspect(d, func(n ast.Node) bool {
			if id, ok := n.(*ast.Ident); ok && id.Name == "SMTPMailer" {
				t.Errorf("domain code at offset %d refers to SMTPMailer; depend on an interface instead", id.Pos())
			}
			return true
		})
	}
}` },
      expectedOutputDescription: 'Both tests pass: Signup works with any Notifier, and the domain code no longer mentions SMTPMailer.',
    },
  ],
  realWorld: md(
    "- Parnas's 1972 paper (*Communications of the ACM*, vol. 15, no. 12) compared two decompositions of a KWIC index program and showed that the information-hiding one localized every likely change; it is still the standard reference for modular design.\n- The Go standard library uses consumer-side interfaces throughout: `io.Reader` and `io.Writer` are tiny abstractions that `os`, `net`, `bytes`, `compress/gzip` and `net/http` all implement without depending on each other. Dave Cheney's [SOLID Go Design](https://dave.cheney.net/2016/08/20/solid-go-design) walks through this with dependency inversion in mind.\n- Martin Fowler's [DIP in the Wild](https://martinfowler.com/articles/dipInTheWild.html) (by Brett Schuchert) shows the principle applied to real code, including when not to bother.",
  ),
  goConnection: {
    lessons: ['l2-packages', 'l2-internal-packages', 'l2-interfaces', 'l2-interface-satisfaction', 'l2-interface-design', 'l3-package-api', 'l3-di-constructor', 'l7-dependency-inversion', 'l7-solid-in-go'],
    note: md(
      "Go turns these principles into compiler rules and idioms. **Import cycles are a compile error**, so the package graph is always a DAG. **Implicit interface satisfaction** lets the consumer declare the interface without the implementer importing it, which is exactly dependency inversion. **Unexported identifiers** and `internal/` directories implement information hiding. And **constructor injection** in `main` is how the concrete pieces meet. The exercise's AST-based test uses `go/parser` and `go/ast`, the same packages linters are built on.",
    ),
  },
  summary: [
    'Split modules by the design decisions they hide (information hiding), not by processing step.',
    'Dependency graphs must be acyclic; Go enforces this for packages with "import cycle not allowed".',
    'Dependency inversion: policy declares the interface it needs; details implement it; main wires them.',
    'Runtime call direction and source dependency direction can differ; inversion makes them opposite.',
    'Depend towards stability, and check important direction rules automatically.',
  ],
  furtherReading: [
    { title: 'The Go spec: Import declarations', url: 'https://go.dev/ref/spec#Import_declarations', kind: 'spec' },
    { title: 'Go Code Review Comments: Interfaces', url: 'https://go.dev/wiki/CodeReviewComments#interfaces', kind: 'official' },
    { title: 'SOLID Go Design (Dave Cheney)', url: 'https://dave.cheney.net/2016/08/20/solid-go-design', kind: 'blog' },
    { title: 'DIP in the Wild (martinfowler.com)', url: 'https://martinfowler.com/articles/dipInTheWild.html', kind: 'blog' },
    { title: 'Dependency inversion principle (Wikipedia)', url: 'https://en.wikipedia.org/wiki/Dependency_inversion_principle', kind: 'tutorial' },
  ],
	thinking: {
		model: 'A good module is a secret keeper: it is defined by the design decision it hides (which database, which file format, which vendor), so changing that decision changes only that module. Dependencies should point toward things that change rarely, and the interface between them belongs to whoever uses it.',
		questions: [
			'What design decision does this module hide, in one sentence?',
			'If that decision changed, would only this module change?',
			'Which way do source dependencies point, and do they point toward the more stable code?',
			'Who owns this interface: the consumer that needs it or the provider that implements it?',
			'Is there a cycle, or a dependency hidden in a package-level variable?',
		],
		approach: [
			'List the decisions likely to change and give each its own module that hides it.',
			'Draw the import graph; make sure business policy does not import infrastructure details.',
			'Where policy must call a detail, let the policy package declare a small interface and have the detail implement it.',
			'Break cycles by moving the shared concept to the package that owns it or by inverting a dependency, not with a catch-all types package.',
			'Add a test or linter rule that fails if the domain imports an adapter.',
		],
		rulesOfThumb: [
			'Split modules by what they hide, not by processing step (parse, validate, save).',
			'An interface with one implementation, declared next to that implementation, is usually indirection without benefit.',
			'Go forbids import cycles between packages, which forces you to decide direction early; treat the error as design feedback.',
			'Pass dependencies explicitly (constructor arguments), not through package-level variables.',
		],
		misconceptions: [
			{ myth: 'Code that calls another package must import it.', reality: 'With dependency inversion, the caller declares an interface and the callee implements it; the call goes one way while the import goes the other.' },
		],
		models: ['small-interfaces', 'boundaries-and-contracts', 'data-outlives-code'],
	},
}
