import type { Lesson } from '../../../../types/content.ts'
import { fence, md } from './md.ts'

export const lesson: Lesson = {
  id: 'b2-arch-layered-hexagonal',
  moduleId: 'b2-m2-architecture-styles',
  title: 'Layered and hexagonal architecture',
  minutes: 35,
  glossary: ['sd-layered-architecture', 'sd-hexagonal-architecture', 'sd-port', 'sd-adapter', 'sd-dependency-rule', 'sd-composition-root'],
  objectives: [
    'Describe layered architecture and the dependency rule it enforces',
    'Explain ports and adapters (hexagonal architecture): driving vs driven sides, and who owns the port',
    'Implement a domain service in Go that depends on a repository port, with in-memory and HTTP adapters',
    'Test the core with a fake adapter and map domain errors to HTTP at the edge',
    'Judge when the extra indirection pays off and when it is ceremony',
  ],
  skills: ['architecture', 'interfaces', 'testing'],
  intro: md(
    "Architecture has two scales. Boundaries **between** deployables (monolith or microservices) come later in this module; this lesson is about structure **inside** one service: where business rules live, and how they are kept independent of HTTP, SQL, queues and third-party APIs.",
    "**Layered architecture** stacks code by responsibility: presentation (handlers) → application/domain (services) → data access (repositories). Each layer only calls the one below. It is familiar and easy to start with, but the domain often ends up depending on the database layer's types.",
    "**Hexagonal architecture**, also called **ports and adapters** (Alistair Cockburn, 2005), flips that dependency. The domain core sits in the middle and declares **ports**: interfaces describing what it offers and what it needs. Everything technical (HTTP handlers, SQL repositories, message consumers, payment clients) is an **adapter** that plugs into a port from the outside. The core depends on nothing technical, so it can be driven by tests, a CLI or a queue exactly as by HTTP, and its storage can be swapped without touching business rules.",
  ),
  analogy: md(
    "Think of a laptop. The motherboard (domain core) defines its **ports**: USB-C, HDMI, a headphone jack. It doesn't know or care whether a monitor, a projector or a test rig is attached; anything that speaks the port's protocol works. The cables and dongles are **adapters**: an HDMI-to-VGA dongle lets an old projector speak the port's language.",
    "Some devices **drive** the laptop (keyboard, mouse: they initiate). Others are **driven** by it (screen, printer: the laptop initiates). Hexagonal architecture names the same two sides: HTTP handlers and consumers drive the core; databases and external APIs are driven by it.",
  ),
  visual: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Layered: each layer calls the one below',
        design: {
          nodes: [
            { id: 'client', kind: 'client', label: 'HTTP client', x: 120, y: 300 },
            { id: 'handlers', kind: 'go-service', label: 'Presentation: handlers', x: 330, y: 300, config: { knows: 'HTTP, JSON', calls: 'service layer' } },
            { id: 'service', kind: 'go-service', label: 'Domain/service layer', x: 550, y: 300, config: { knows: 'business rules', calls: 'repository layer' } },
            { id: 'repo', kind: 'go-service', label: 'Data access: repositories', x: 760, y: 300, config: { knows: 'SQL', returns: 'rows/structs' } },
            { id: 'db', kind: 'postgres', label: 'Postgres', x: 920, y: 300 },
          ],
          edges: [
            { id: 'e1', from: 'client', to: 'handlers', protocol: 'http' },
            { id: 'e2', from: 'handlers', to: 'service', protocol: 'tcp', label: 'function call' },
            { id: 'e3', from: 'service', to: 'repo', protocol: 'tcp', label: 'function call' },
            { id: 'e4', from: 'repo', to: 'db', protocol: 'sql' },
          ],
          flows: [
            {
              id: 'transfer', name: 'POST /transfers through the layers', steps: [
                { edge: 'e1', note: 'decode JSON, validate shape' },
                { edge: 'e2', note: 'Transfer(from, to, amount)' },
                { edge: 'e3', note: 'Get / Save accounts' },
                { edge: 'e4', note: 'SELECT ... / UPDATE ...' },
                { edge: 'e4', reverse: true },
                { edge: 'e3', reverse: true },
                { edge: 'e2', reverse: true, note: 'domain error or nil' },
                { edge: 'e1', reverse: true, note: 'status code chosen by the handler' },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "The edges here are in-process function calls (drawn with a generic protocol), not network hops. In strict layering, dependencies point **down**: the service layer imports the repository layer, so business code tends to absorb database concerns (row types, `sql.ErrNoRows`). Compare with the hexagonal diagram below, where the arrow between service and storage is inverted by an interface the domain owns.",
    ),
  },
  moreVisuals: [
    {
      spec: {
        kind: 'interface',
        props: {
          interfaces: [
            { name: 'AccountRepository (driven port)', methods: [{ sig: 'Get(id string) (Account, error)' }, { sig: 'Save(a Account) error' }] },
            { name: 'Transferer (driving port)', methods: [{ sig: 'Transfer(from, to string, amount int) error' }] },
          ],
          types: [
            { name: 'MemoryRepo', methods: [{ sig: 'Get(id string) (Account, error)', receiver: 'pointer' }, { sig: 'Save(a Account) error', receiver: 'pointer' }] },
            { name: 'PostgresRepo', methods: [{ sig: 'Get(id string) (Account, error)', receiver: 'pointer' }, { sig: 'Save(a Account) error', receiver: 'pointer' }] },
            { name: 'ReadOnlyCache', methods: [{ sig: 'Get(id string) (Account, error)', receiver: 'value' }] },
            { name: 'Bank', methods: [{ sig: 'Transfer(from, to string, amount int) error', receiver: 'pointer' }] },
          ],
        },
      },
      caption: md(
        "Ports are just Go interfaces. Connect the adapters: `*MemoryRepo` and `*PostgresRepo` both satisfy the driven port, so the core can't tell them apart. `ReadOnlyCache` lacks `Save`, so it does not satisfy it (the compiler would say `missing method Save`). `*Bank` satisfies the driving port that HTTP and CLI adapters call.",
      ),
    },
  ],
  internals: md(
    "### Layered architecture",
    "A layered system groups code by technical responsibility and allows calls only downward (strict) or to any lower layer (relaxed). Its strength is familiarity: every engineer knows where the handler, service and repository go. Its weakness is the **direction of dependencies**: the domain layer imports the data layer, so domain code is shaped by storage, and testing a business rule needs the database or a mock of a concrete type. Fowler's [PresentationDomainDataLayering](https://martinfowler.com/bliki/PresentationDomainDataLayering.html) covers the classic three layers.",
    "### Ports and adapters",
    "Cockburn's [original article](https://alistair.cockburn.us/hexagonal-architecture/) states the intent: let an application be driven equally by users, programs, automated tests or batch scripts, and be developed and tested in isolation from its eventual run-time devices and databases.",
    "- **Core (domain + application services)**: entities, invariants and use cases. Imports no HTTP, SQL or broker packages.\n- **Driving (primary) ports**: what the core offers, e.g. `Transfer(from, to, amount)`. Driving adapters (HTTP handler, gRPC server, CLI, queue consumer, tests) translate their input into calls on these.\n- **Driven (secondary) ports**: what the core needs, e.g. `AccountRepository`, `PaymentGateway`, `Clock`. They are **declared by the core**, in the core's terms. Driven adapters (Postgres repository, Stripe client, in-memory fake) implement them.\n- **Composition root**: `main` builds the adapters and injects them. It is the only place that knows every concrete type.",
    "### The dependency rule",
    "Source code dependencies point **inward**: adapters import the core, never the reverse. Because the core owns the port interface, the arrow from \"domain\" to \"database\" is inverted (dependency inversion). Clean Architecture and Onion Architecture are variations on the same rule with more named rings.",
    "### Error translation at the edge",
    "The core returns domain errors (`ErrInsufficientFunds`). Each driving adapter maps them to its protocol: HTTP 422, a gRPC `FailedPrecondition` code, a CLI exit status. Each driven adapter maps infrastructure errors into domain terms (`sql.ErrNoRows` → `ErrNotFound`). Neither HTTP status codes nor SQL errors leak across the hexagon.",
  ),
  deepDive: md(
    "### Transactions are the hard part",
    "In the example, `Transfer` calls `Save` twice. If the second `Save` fails, money disappears. With a real database you want both writes in one transaction, but `BeginTx` is a SQL concept the core shouldn't know. Common Go answers:",
    "- A coarser port: `repo.Transfer(ctx, from, to, amount)` implemented by the adapter in one SQL transaction. Simple; some logic moves to the adapter.\n- A **unit-of-work** port: `uow.Do(ctx, func(r AccountRepository) error { ... })`. The adapter starts a transaction, passes a transaction-bound repository to the callback, and commits or rolls back on its return value.\n- Optimistic concurrency: a `Version` field on `Account`, and `Save` fails with `ErrConflict` if the row changed since it was read.",
    fence(`type UnitOfWork interface {
	// Do runs fn in one transaction: commit if fn returns nil, roll back otherwise.
	Do(ctx context.Context, fn func(repo AccountRepository) error) error
}`),
    "### How much structure is enough?",
    "For a CRUD service with no real rules, a handler that calls `database/sql` directly is fine; ports would only add indirection. Ports pay off when there is domain logic worth testing without infrastructure, more than one driving adapter (HTTP + queue + CLI), or infrastructure you expect to change. Introduce an interface when a second implementation exists (often: the test fake), not speculatively.",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Hexagonal: adapters around a core that owns its ports',
        design: {
          nodes: [
            { id: 'web', kind: 'client', label: 'Web client', x: 70, y: 160 },
            { id: 'http', kind: 'go-service', label: 'HTTP adapter (driving)', x: 280, y: 160, config: { implements: 'decode JSON, map errors → status codes', port: 'Transferer' } },
            { id: 'bus', kind: 'kafka', label: 'Kafka: payout requests', x: 70, y: 440 },
            { id: 'consumer', kind: 'worker', label: 'Consumer adapter (driving)', x: 280, y: 440, config: { port: 'Transferer' } },
            { id: 'core', kind: 'go-service', label: 'Core: Bank service', x: 520, y: 300, config: { imports: 'no net/http, no database/sql', ports: 'Transferer (in), AccountRepository + PaymentGateway (out)' } },
            { id: 'repo', kind: 'go-service', label: 'Postgres adapter (driven)', x: 760, y: 160, config: { implements: 'AccountRepository' } },
            { id: 'db', kind: 'postgres', label: 'Postgres', x: 930, y: 160 },
            { id: 'pay', kind: 'go-service', label: 'Payments adapter (driven)', x: 760, y: 440, config: { implements: 'PaymentGateway' } },
            { id: 'psp', kind: 'external-api', label: 'Payment provider', x: 930, y: 440 },
          ],
          edges: [
            { id: 'w-h', from: 'web', to: 'http', protocol: 'https' },
            { id: 'h-c', from: 'http', to: 'core', protocol: 'tcp', label: 'Transferer port' },
            { id: 'b-k', from: 'bus', to: 'consumer', protocol: 'kafka', async: true },
            { id: 'k-c', from: 'consumer', to: 'core', protocol: 'tcp', label: 'Transferer port' },
            { id: 'c-r', from: 'core', to: 'repo', protocol: 'tcp', label: 'AccountRepository port' },
            { id: 'r-d', from: 'repo', to: 'db', protocol: 'sql' },
            { id: 'c-p', from: 'core', to: 'pay', protocol: 'tcp', label: 'PaymentGateway port' },
            { id: 'p-x', from: 'pay', to: 'psp', protocol: 'https' },
          ],
          flows: [
            {
              id: 'http', name: 'Driven by HTTP', steps: [
                { edge: 'w-h', note: 'POST /transfers' },
                { edge: 'h-c', note: 'adapter calls the port with plain Go values' },
                { edge: 'c-r', note: 'core asks its own interface for accounts' },
                { edge: 'r-d', note: 'adapter speaks SQL' },
                { edge: 'r-d', reverse: true },
                { edge: 'c-r', reverse: true, note: 'sql.ErrNoRows already mapped to ErrNotFound' },
                { edge: 'h-c', reverse: true, note: 'domain error' },
                { edge: 'w-h', reverse: true, note: '422 / 404 / 204 chosen by the adapter' },
              ],
            },
            {
              id: 'queue', name: 'Same core, driven by a queue', steps: [
                { edge: 'b-k', note: 'payout message' },
                { edge: 'k-c', note: 'identical call into the core' },
                { edge: 'c-p', note: 'driven port: send money' },
                { edge: 'p-x' },
                { edge: 'p-x', reverse: true },
                { edge: 'c-p', reverse: true },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "All boxes except Postgres, Kafka and the payment provider are **code components in one Go process**; the edges labeled with port names are interface method calls. The core in the middle declares three ports and imports nothing technical. Play both flows: HTTP and Kafka drive the very same `Transfer` use case, and the core reaches storage and payments only through interfaces it owns. Swap the Postgres adapter for an in-memory one and the core does not change; that is exactly what the tests do.",
    ),
  },
  tradeoffs: md(
    "- **Layered, used directly**: fastest to write and read for CRUD-heavy services with thin rules. Cost: domain code depends on storage types; tests of business rules need a database or awkward mocks.\n- **Hexagonal / ports and adapters**: core is testable in milliseconds with fakes, several entry points share one use-case implementation, infrastructure can change (Postgres → DynamoDB, REST → gRPC) without touching rules. Cost: more types, mapping between domain structs and DTOs/rows, and a real design question around transactions.\n- **Team and codebase size**: a small service with one adapter on each side rarely needs formal ports. A long-lived service with rich rules, or several teams contributing, benefits from the explicit seams.\n- **Performance**: an interface call is an indirect call (a few nanoseconds); it is never the bottleneck next to I/O. The real performance risk is a port designed too fine-grained (`GetBalance` then `GetOwner` then ...) that forces N queries where one would do. Design ports around use cases.",
    "Pick the lightest structure that keeps business rules testable without infrastructure. You can move from layered to hexagonal incrementally: start by having the service layer declare the repository interface it needs.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
)

// ===== domain (core): no HTTP, no SQL, no JSON =====

type Account struct {
	ID      string
	Balance int // cents
}

var (
	ErrNotFound          = errors.New("account not found")
	ErrInsufficientFunds = errors.New("insufficient funds")
	ErrInvalidAmount     = errors.New("amount must be positive")
)

// AccountRepository is a driven (secondary) port, owned by the domain.
type AccountRepository interface {
	Get(id string) (Account, error)
	Save(a Account) error
}

// Bank is the application service: the driving (primary) port's implementation.
type Bank struct{ repo AccountRepository }

func NewBank(repo AccountRepository) *Bank { return &Bank{repo: repo} }

func (b *Bank) Transfer(from, to string, amount int) error {
	if amount <= 0 {
		return ErrInvalidAmount
	}
	src, err := b.repo.Get(from)
	if err != nil {
		return fmt.Errorf("transfer: %w", err)
	}
	dst, err := b.repo.Get(to)
	if err != nil {
		return fmt.Errorf("transfer: %w", err)
	}
	if src.Balance < amount {
		return fmt.Errorf("transfer: %w", ErrInsufficientFunds)
	}
	src.Balance -= amount
	dst.Balance += amount
	if err := b.repo.Save(src); err != nil {
		return err
	}
	return b.repo.Save(dst)
}

func (b *Bank) Balance(id string) (int, error) {
	a, err := b.repo.Get(id)
	return a.Balance, err
}

// ===== driven adapter: in-memory repository (Postgres would be another) =====

type MemoryRepo struct {
	mu   sync.Mutex // HTTP handlers call it concurrently
	rows map[string]Account
}

func NewMemoryRepo(accts ...Account) *MemoryRepo {
	r := &MemoryRepo{rows: map[string]Account{}}
	for _, a := range accts {
		r.rows[a.ID] = a
	}
	return r
}

func (r *MemoryRepo) Get(id string) (Account, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	a, ok := r.rows[id]
	if !ok {
		return Account{}, ErrNotFound
	}
	return a, nil
}

func (r *MemoryRepo) Save(a Account) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.rows[a.ID] = a
	return nil
}

// ===== driving adapter: HTTP translates requests and errors =====

type transferReq struct {
	From   string \`json:"from"\`
	To     string \`json:"to"\`
	Amount int    \`json:"amount"\`
}

func NewHTTPHandler(b *Bank) http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("POST /transfers", func(w http.ResponseWriter, r *http.Request) {
		var req transferReq
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			http.Error(w, "malformed JSON", http.StatusBadRequest)
			return
		}
		err := b.Transfer(req.From, req.To, req.Amount)
		switch {
		case err == nil:
			w.WriteHeader(http.StatusNoContent)
		case errors.Is(err, ErrNotFound):
			http.Error(w, err.Error(), http.StatusNotFound)
		case errors.Is(err, ErrInsufficientFunds), errors.Is(err, ErrInvalidAmount):
			http.Error(w, err.Error(), http.StatusUnprocessableEntity)
		default:
			http.Error(w, "internal error", http.StatusInternalServerError)
		}
	})
	return mux
}

func post(c *http.Client, url, body string) {
	resp, err := c.Post(url+"/transfers", "application/json", strings.NewReader(body))
	if err != nil {
		fmt.Println("request failed:", err)
		return
	}
	defer resp.Body.Close()
	msg, _ := io.ReadAll(resp.Body)
	line := fmt.Sprint(resp.StatusCode, " ", http.StatusText(resp.StatusCode))
	if m := strings.TrimSpace(string(msg)); m != "" {
		line += ": " + m
	}
	fmt.Println(line)
}

func main() {
	// Composition root: the only place that knows every concrete type.
	repo := NewMemoryRepo(Account{"alice", 10000}, Account{"bob", 500})
	bank := NewBank(repo)
	srv := httptest.NewServer(NewHTTPHandler(bank))
	defer srv.Close()

	post(srv.Client(), srv.URL, \`{"from":"alice","to":"bob","amount":2500}\`)
	post(srv.Client(), srv.URL, \`{"from":"bob","to":"alice","amount":99999}\`)
	post(srv.Client(), srv.URL, \`{"from":"alice","to":"zoe","amount":100}\`)
	post(srv.Client(), srv.URL, \`{"from":"alice",\`)

	// A second driving adapter (a CLI, a test, a queue consumer) uses the same core.
	if err := bank.Transfer("bob", "alice", 0); err != nil {
		fmt.Println("direct call:", err)
	}
	a, _ := bank.Balance("alice")
	b, _ := bank.Balance("bob")
	fmt.Println("alice:", a, "bob:", b)
}`,
    expectedOutput: `204 No Content
422 Unprocessable Entity: transfer: insufficient funds
404 Not Found: transfer: account not found
400 Bad Request: malformed JSON
direct call: amount must be positive
alice: 7500 bob: 3000`,
  },
  walkthrough: [
    { lines: [14, 25], text: "The **core's vocabulary**: an `Account` entity and domain errors. Nothing here mentions HTTP or SQL." },
    { lines: [27, 36], text: "`AccountRepository` is a **driven port**, declared by the core in the core's terms. `Bank` depends on the interface, injected through `NewBank`." },
    { lines: [38, 64], text: "The **use case**. Validation, lookups, the funds rule and the balance update are pure business logic. Errors are wrapped with `%w` so adapters can still recognize them with `errors.Is`." },
    { lines: [66, 96], text: "A **driven adapter**: an in-memory repository behind a mutex (HTTP handlers run concurrently). A Postgres adapter would implement the same two methods with SQL and map `sql.ErrNoRows` to `ErrNotFound`." },
    { lines: [98, 127], text: "A **driving adapter**: decodes JSON, calls the core, and translates domain errors into status codes. This `switch` is the only place that knows `ErrInsufficientFunds` means 422." },
    { lines: [144, 149], text: "The **composition root**: `main` is the only code that names concrete types and wires adapter → core → adapter." },
    { lines: [151, 154], text: "Four real HTTP requests over loopback: a valid transfer (204), a rule violation (422), an unknown account (404) and malformed JSON, rejected by the adapter before the core is called (400)." },
    { lines: [156, 162], text: "A second driving adapter (here just `main`, in practice a CLI, test or consumer) calls the same core directly. Final balances reflect only the one successful transfer." },
  ],
  failureExperiment: {
    spec: { kind: 'dblab', props: { scenario: 'transactions-acid' } },
    instructions: md(
      "**Experiment 1 (Go, real execution).** Add a driven adapter that fails on purpose:",
      fence(`type flakyRepo struct {
	*MemoryRepo
	saves int
}

func (f *flakyRepo) Save(a Account) error {
	f.saves++
	if f.saves == 2 {
		return errors.New("connection reset")
	}
	return f.MemoryRepo.Save(a)
}`),
      "Wire it in `main` with `NewBank(&flakyRepo{MemoryRepo: repo})` and send the first transfer again. Observe: the HTTP adapter answers **500 internal error** (the `default` case, which hides the cause from the client), and alice has been debited while bob was never credited. The core's two `Save` calls are not atomic.",
      "**Experiment 2 (simulation).** In the database lab, run a transfer as two updates, crash between them, and compare with the same updates inside `BEGIN ... COMMIT`. Atomicity is a property of the **adapter's** storage. The design question for the core is how to ask for it without importing SQL: a coarser `Transfer` port, or a unit-of-work port (see *Go deeper*).",
    ),
  },
  production: md(
    "- **Keep the core free of infrastructure imports.** A quick check: `go list -deps ./internal/core/...` should not list `net/http` or `database/sql`. Some teams enforce this with a lint rule.\n- **Contexts cross the boundary**: real ports take `ctx context.Context` as the first parameter so deadlines and cancellation flow from the HTTP request into the repository's query.\n- **Map errors at both edges**: driven adapters convert driver errors into domain errors; driving adapters convert domain errors into protocol responses and log unexpected ones with request IDs. Never send raw internal errors to clients.\n- **Observability lives in adapters or middleware**: logging, metrics and tracing wrap ports (a decorator implementing the same interface) rather than polluting domain code.\n- **Test pyramid**: fast unit tests of the core with fakes; a smaller set of adapter integration tests against real Postgres/Kafka (containers in CI); a few end-to-end tests through HTTP.",
  ),
  mistakes: [
    {
      title: 'Declaring the port next to the adapter instead of in the core',
      wrong: `package postgres

type AccountRepository interface { ... } // core imports postgres to get it`,
      right: `package bank // the core

type AccountRepository interface {
	Get(ctx context.Context, id string) (Account, error)
	Save(ctx context.Context, a Account) error
}`,
      explanation: "If the core imports the adapter's package for the interface, the dependency points outward again and you have layering with extra steps. Go's implicit interfaces make the right direction free: the core declares what it needs, and the adapter satisfies it without importing anything but the core's types.",
    },
    {
      title: 'Leaking protocol types into the domain',
      wrong: `func (b *Bank) Transfer(w http.ResponseWriter, r *http.Request) {
	// parse, validate, update, write status...
}`,
      right: `func (b *Bank) Transfer(ctx context.Context, from, to string, amount int) error`,
      explanation: "A use case that takes `*http.Request` can only be driven by HTTP and can only be tested through HTTP. Keep signatures in domain terms; let the adapter parse and respond.",
    },
    {
      title: 'An adapter that does not satisfy the port',
      wrong: `type ReadOnlyCache struct{}

func (ReadOnlyCache) Get(id string) (Account, error) { ... }

bank := NewBank(ReadOnlyCache{})`,
      right: `// implement Save too, or wrap a full repository:
type CachedRepo struct {
	next  AccountRepository
	cache map[string]Account
}`,
      explanation: md(
        "The compiler checks the port at the composition root:",
        fence(`cannot use ReadOnlyCache{} (value of struct type ReadOnlyCache) as AccountRepository value in argument to NewBank: ReadOnlyCache does not implement AccountRepository (missing method Save)`, 'text'),
        "A decorator that holds the next repository (`CachedRepo`) and implements both methods is the usual way to add caching or metrics around a port.",
      ),
    },
    {
      title: 'One interface per struct, "just in case"',
      explanation: "Creating `UserServiceInterface` for every type, with a single implementation and no test fake, is ceremony from other languages. In Go, introduce an interface where the consumer needs substitutability, and keep it small (often one to three methods).",
    },
  ],
  bestPractices: [
    "Let the core declare its driven ports in its own terms; adapters implement them.",
    "Keep use-case signatures free of transport and storage types, and pass `context.Context` through ports.",
    "Translate errors at both edges: driver errors into domain errors, domain errors into status codes.",
    "Wire concrete adapters only in `main` (the composition root) using constructor injection.",
    "Design ports around use cases, not tables; add structure only where it buys testability or replaceability.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'In ports and adapters, which package should declare the `AccountRepository` interface?',
      options: [
        'The Postgres adapter package, since it implements it',
        'The domain core package that uses it',
        'A shared `interfaces` package imported by everything',
        'The HTTP handler package',
      ],
      answer: 1,
      explanation: "The consumer (the core) owns the driven port. That makes source dependencies point inward: the adapter imports the core's types, never the reverse.",
    },
    {
      kind: 'predict',
      prompt: 'A core service with two driven adapters. What does this print?',
      code: `package main

import (
	"errors"
	"fmt"
	"strings"
)

var ErrInvalid = errors.New("invalid name")

// UserStore is the port, declared by the core.
type UserStore interface {
	Save(name string) error
}

type memStore struct{ names []string }

func (m *memStore) Save(n string) error { m.names = append(m.names, n); return nil }

type downStore struct{}

func (downStore) Save(string) error { return errors.New("db down") }

type Signup struct{ store UserStore }

func (s Signup) Register(name string) error {
	if name == "" {
		return ErrInvalid
	}
	if err := s.store.Save(strings.ToLower(name)); err != nil {
		return fmt.Errorf("register: %w", err)
	}
	return nil
}

func main() {
	m := &memStore{}
	s := Signup{store: m}
	fmt.Println(s.Register("Ada"), s.Register(""))
	fmt.Println(m.names)
	fmt.Println(Signup{store: downStore{}}.Register("Bob"))
}`,
      answer: `<nil> invalid name
[ada]
register: db down`,
      explanation: "The core validates before touching the port, so `Register(\"\")` returns `ErrInvalid` without calling `Save`. The in-memory adapter records the lowercased name. With the failing adapter, the core wraps the infrastructure error; the core never needed to know which adapter it had.",
    },
    {
      kind: 'findbug',
      prompt: 'This is meant to be the domain core of a billing service. Which line violates the hexagonal dependency rule?',
      code: `package billing

import "net/http"

type Service struct{ repo OrderRepository }

func (s *Service) Refund(w http.ResponseWriter, orderID string, cents int) {
	order, err := s.repo.Get(orderID)
	if err != nil {
		http.Error(w, "not found", http.StatusNotFound)
		return
	}
	order.Refunded += cents
	s.repo.Save(order)
}`,
      bugLines: [3, 7],
      explanation: "The core imports `net/http` and its use case takes an `http.ResponseWriter`, so it can only be driven by HTTP and tested through HTTP. Return a domain error (`ErrNotFound`) and let the HTTP adapter choose the status code. (Ignoring `Save`'s error is a second bug.)",
    },
    {
      kind: 'mcq',
      prompt: 'Which situation gains the **least** from formal ports and adapters?',
      options: [
        'A payments service driven by HTTP, a Kafka consumer and a nightly batch job',
        'A service with complex pricing rules that must be unit-tested exhaustively',
        'A small internal CRUD API that maps forms to one table, with no business rules',
        'A service migrating from one database to another',
      ],
      answer: 2,
      explanation: "With no rules to protect and a single adapter on each side, ports add indirection without buying testability or replaceability. A thin handler over `database/sql` is a fine design there.",
    },
  ],
  exercises: [
    {
      id: 'b2-hex-transfer',
      title: 'The Transfer use case, tested with a fake repository',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement `Bank.Transfer` in the core. It talks to storage only through the `AccountRepository` port.",
        "- `amount <= 0` → return `ErrInvalidAmount` without touching the repository.\n- Load both accounts; if either `Get` fails, return an error that wraps it.\n- If the source balance is too low, return an error wrapping `ErrInsufficientFunds` and **save nothing**.\n- Otherwise update both balances and save both accounts, returning (wrapped) any `Save` error.",
        "The tests use a hand-written fake repository that counts saves and can be told to fail.",
      ),
      starter: `package main

import (
	"errors"
	"fmt"
)

type Account struct {
	ID      string
	Balance int
}

var (
	ErrNotFound          = errors.New("account not found")
	ErrInsufficientFunds = errors.New("insufficient funds")
	ErrInvalidAmount     = errors.New("amount must be positive")
)

type AccountRepository interface {
	Get(id string) (Account, error)
	Save(a Account) error
}

type Bank struct{ repo AccountRepository }

func NewBank(repo AccountRepository) *Bank { return &Bank{repo: repo} }

// Transfer moves amount from one account to another.
//   - amount <= 0           -> ErrInvalidAmount (nothing loaded or saved)
//   - unknown account       -> an error wrapping the repository's error
//   - not enough balance    -> an error wrapping ErrInsufficientFunds, nothing saved
//   - otherwise save both accounts and return the first Save error, if any
func (b *Bank) Transfer(from, to string, amount int) error {
	// TODO: validate, load both accounts through b.repo, check funds, save both.
	return nil
}

func main() {
	fmt.Println("run the tests")
}`,
      solution: `package main

import (
	"errors"
	"fmt"
)

type Account struct {
	ID      string
	Balance int
}

var (
	ErrNotFound          = errors.New("account not found")
	ErrInsufficientFunds = errors.New("insufficient funds")
	ErrInvalidAmount     = errors.New("amount must be positive")
)

type AccountRepository interface {
	Get(id string) (Account, error)
	Save(a Account) error
}

type Bank struct{ repo AccountRepository }

func NewBank(repo AccountRepository) *Bank { return &Bank{repo: repo} }

// Transfer moves amount from one account to another.
//   - amount <= 0           -> ErrInvalidAmount (nothing loaded or saved)
//   - unknown account       -> an error wrapping the repository's error
//   - not enough balance    -> an error wrapping ErrInsufficientFunds, nothing saved
//   - otherwise save both accounts and return the first Save error, if any
func (b *Bank) Transfer(from, to string, amount int) error {
	if amount <= 0 {
		return ErrInvalidAmount
	}
	src, err := b.repo.Get(from)
	if err != nil {
		return fmt.Errorf("transfer: %w", err)
	}
	dst, err := b.repo.Get(to)
	if err != nil {
		return fmt.Errorf("transfer: %w", err)
	}
	if src.Balance < amount {
		return fmt.Errorf("transfer: %w", ErrInsufficientFunds)
	}
	src.Balance -= amount
	dst.Balance += amount
	if err := b.repo.Save(src); err != nil {
		return fmt.Errorf("transfer: %w", err)
	}
	if err := b.repo.Save(dst); err != nil {
		return fmt.Errorf("transfer: %w", err)
	}
	return nil
}

func main() {
	fmt.Println("run the tests")
}`,
      hints: [
        "Check the amount first, then `src, err := b.repo.Get(from)` and the same for `to`.",
        "Wrap with `fmt.Errorf(\"transfer: %w\", err)` so `errors.Is` still matches the sentinel errors.",
        "Do the funds check before any `Save`, then modify the local copies and save both.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"errors"
	"testing"
)

// fakeRepo is a hand-written test double for the AccountRepository port.
type fakeRepo struct {
	rows    map[string]Account
	saves   int
	saveErr error
}

func (f *fakeRepo) Get(id string) (Account, error) {
	a, ok := f.rows[id]
	if !ok {
		return Account{}, ErrNotFound
	}
	return a, nil
}

func (f *fakeRepo) Save(a Account) error {
	if f.saveErr != nil {
		return f.saveErr
	}
	f.saves++
	f.rows[a.ID] = a
	return nil
}

func newRepo() *fakeRepo {
	return &fakeRepo{rows: map[string]Account{"a": {"a", 100}, "b": {"b", 0}}}
}

func TestTransferMovesMoney(t *testing.T) {
	r := newRepo()
	if err := NewBank(r).Transfer("a", "b", 40); err != nil {
		t.Fatalf("Transfer: %v", err)
	}
	if r.rows["a"].Balance != 60 || r.rows["b"].Balance != 40 || r.saves != 2 {
		t.Fatalf("got a=%d b=%d saves=%d, want 60 40 2", r.rows["a"].Balance, r.rows["b"].Balance, r.saves)
	}
}

func TestTransferRules(t *testing.T) {
	tests := []struct {
		name     string
		from, to string
		amount   int
		want     error
	}{
		{"zero amount", "a", "b", 0, ErrInvalidAmount},
		{"negative amount", "a", "b", -5, ErrInvalidAmount},
		{"unknown source", "x", "b", 10, ErrNotFound},
		{"unknown destination", "a", "x", 10, ErrNotFound},
		{"insufficient funds", "a", "b", 101, ErrInsufficientFunds},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			r := newRepo()
			err := NewBank(r).Transfer(tc.from, tc.to, tc.amount)
			if !errors.Is(err, tc.want) {
				t.Fatalf("err = %v, want %v", err, tc.want)
			}
			if r.saves != 0 {
				t.Fatalf("saved %d accounts on a failed transfer", r.saves)
			}
		})
	}
}

func TestTransferPropagatesSaveError(t *testing.T) {
	boom := errors.New("disk full")
	r := newRepo()
	r.saveErr = boom
	if err := NewBank(r).Transfer("a", "b", 10); !errors.Is(err, boom) {
		t.Fatalf("err = %v, want it to wrap the repository error", err)
	}
}` },
      expectedOutputDescription: 'All tests pass, including "nothing saved on a failed transfer".',
    },
    {
      id: 'b2-hex-http-adapter',
      title: 'Error mapping in the HTTP adapter',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "The HTTP adapter depends on the driving port `Transferer`. Implement `statusFor(err)` so the handler answers:",
        "- `nil` → 204\n- anything wrapping `ErrNotFound` → 404\n- anything wrapping `ErrInsufficientFunds` or `ErrInvalidAmount` → 422\n- any other error → 500 (the handler already hides its message)",
        "The test drives the handler with `httptest.NewRecorder` and a stub service, so no core and no network are needed.",
      ),
      starter: `package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
)

var (
	ErrNotFound          = errors.New("account not found")
	ErrInsufficientFunds = errors.New("insufficient funds")
	ErrInvalidAmount     = errors.New("amount must be positive")
)

// Transferer is the driving port the HTTP adapter depends on.
type Transferer interface {
	Transfer(from, to string, amount int) error
}

// statusFor maps domain errors (possibly wrapped) to HTTP status codes:
// nil -> 204, ErrNotFound -> 404, ErrInsufficientFunds or ErrInvalidAmount -> 422,
// anything else -> 500.
func statusFor(err error) int {
	// TODO: use errors.Is so wrapped errors are recognized.
	return http.StatusOK
}

func NewHTTPHandler(svc Transferer) http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("POST /transfers", func(w http.ResponseWriter, r *http.Request) {
		var req struct {
			From   string \`json:"from"\`
			To     string \`json:"to"\`
			Amount int    \`json:"amount"\`
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			http.Error(w, "malformed JSON", http.StatusBadRequest)
			return
		}
		err := svc.Transfer(req.From, req.To, req.Amount)
		code := statusFor(err)
		if code == http.StatusInternalServerError {
			http.Error(w, "internal error", code) // never leak internal details
			return
		}
		if err != nil {
			http.Error(w, err.Error(), code)
			return
		}
		w.WriteHeader(code)
	})
	return mux
}

func main() {
	fmt.Println(statusFor(nil), statusFor(fmt.Errorf("transfer: %w", ErrNotFound)))
}`,
      solution: `package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
)

var (
	ErrNotFound          = errors.New("account not found")
	ErrInsufficientFunds = errors.New("insufficient funds")
	ErrInvalidAmount     = errors.New("amount must be positive")
)

// Transferer is the driving port the HTTP adapter depends on.
type Transferer interface {
	Transfer(from, to string, amount int) error
}

// statusFor maps domain errors (possibly wrapped) to HTTP status codes:
// nil -> 204, ErrNotFound -> 404, ErrInsufficientFunds or ErrInvalidAmount -> 422,
// anything else -> 500.
func statusFor(err error) int {
	switch {
	case err == nil:
		return http.StatusNoContent
	case errors.Is(err, ErrNotFound):
		return http.StatusNotFound
	case errors.Is(err, ErrInsufficientFunds), errors.Is(err, ErrInvalidAmount):
		return http.StatusUnprocessableEntity
	default:
		return http.StatusInternalServerError
	}
}

func NewHTTPHandler(svc Transferer) http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("POST /transfers", func(w http.ResponseWriter, r *http.Request) {
		var req struct {
			From   string \`json:"from"\`
			To     string \`json:"to"\`
			Amount int    \`json:"amount"\`
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			http.Error(w, "malformed JSON", http.StatusBadRequest)
			return
		}
		err := svc.Transfer(req.From, req.To, req.Amount)
		code := statusFor(err)
		if code == http.StatusInternalServerError {
			http.Error(w, "internal error", code) // never leak internal details
			return
		}
		if err != nil {
			http.Error(w, err.Error(), code)
			return
		}
		w.WriteHeader(code)
	})
	return mux
}

func main() {
	fmt.Println(statusFor(nil), statusFor(fmt.Errorf("transfer: %w", ErrNotFound)))
}`,
      hints: [
        "Use a tagless `switch { case err == nil: ... }`.",
        "`errors.Is(err, ErrNotFound)` sees through `fmt.Errorf(\"...: %w\", err)` wrapping; `err == ErrNotFound` does not.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

// stubService lets the test choose what the domain returns.
type stubService struct{ err error }

func (s stubService) Transfer(string, string, int) error { return s.err }

func TestHandlerMapsDomainErrors(t *testing.T) {
	tests := []struct {
		name string
		err  error
		want int
	}{
		{"ok", nil, http.StatusNoContent},
		{"not found (wrapped)", fmt.Errorf("transfer: %w", ErrNotFound), http.StatusNotFound},
		{"insufficient (wrapped)", fmt.Errorf("transfer: %w", ErrInsufficientFunds), http.StatusUnprocessableEntity},
		{"invalid amount", ErrInvalidAmount, http.StatusUnprocessableEntity},
		{"unexpected", errors.New("db: connection reset"), http.StatusInternalServerError},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			h := NewHTTPHandler(stubService{err: tc.err})
			req := httptest.NewRequest("POST", "/transfers", strings.NewReader(\`{"from":"a","to":"b","amount":1}\`))
			rec := httptest.NewRecorder()
			h.ServeHTTP(rec, req)
			if rec.Code != tc.want {
				t.Fatalf("status = %d, want %d", rec.Code, tc.want)
			}
			if strings.Contains(rec.Body.String(), "connection reset") {
				t.Fatalf("internal error details leaked to the client: %q", rec.Body.String())
			}
		})
	}
}` },
      expectedOutputDescription: 'Every case maps to the right status and internal details never reach the client.',
    },
  ],
  realWorld: md(
    "- Alistair Cockburn's [Hexagonal Architecture](https://alistair.cockburn.us/hexagonal-architecture/) article (originally 2005) introduced \"ports and adapters\" with the explicit goal of running the application without its UI or database, for automated regression tests.\n- Martin Fowler's [PresentationDomainDataLayering](https://martinfowler.com/bliki/PresentationDomainDataLayering.html) describes the classic three-layer split and why the domain layer is the one worth isolating.\n- In Go codebases the pattern usually appears without the name: a domain package that declares small interfaces (`Store`, `Clock`, `Notifier`), adapters in their own packages, and wiring in `cmd/<app>/main.go`. The Go module layout guide ([go.dev/doc/modules/layout](https://go.dev/doc/modules/layout)) recommends putting non-exported implementation packages under `internal/`, which fits this structure.",
  ),
  goConnection: {
    lessons: ['l2-interfaces', 'l2-interface-design', 'l2-methods-receivers', 'l2-errors', 'l2-errors-is-as', 'l3-di-constructor', 'l3-fakes-mocks', 'l3-http-testing-handlers', 'l5-repository', 'l7-hexagonal-ports-adapters', 'l7-hexagonal-wiring', 'l7-dependency-inversion'],
    note: md(
      "Hexagonal architecture is close to idiomatic Go by default. Ports are **small interfaces declared by the consumer** (the core), adapters satisfy them **implicitly**, and `main` performs **constructor injection**. Domain errors are sentinel values checked with `errors.Is` through `%w` wrapping. Driving adapters are `http.Handler`s you test with `httptest.NewRecorder`; driven adapters get hand-written fakes like the one in this lesson's tests. Pointer receivers on adapters (`*MemoryRepo`) matter: only the pointer type has the methods, so you pass `&MemoryRepo{}` or a constructor's pointer.",
    ),
  },
  summary: [
    'Layered architecture stacks handlers → services → repositories; simple, but the domain tends to depend on storage.',
    'Ports and adapters put the domain core in the middle; the core declares driving and driven ports, adapters plug in from outside.',
    'Dependencies point inward: adapters import the core, main wires concrete types.',
    'Errors are translated at the edges: driver errors → domain errors → protocol status codes.',
    'Transactions across port calls need an explicit design (coarser port or unit of work).',
    'Use the lightest structure that keeps business rules testable; skip ports for thin CRUD.',
  ],
  furtherReading: [
    { title: 'Hexagonal Architecture (Alistair Cockburn)', url: 'https://alistair.cockburn.us/hexagonal-architecture/', kind: 'blog' },
    { title: 'PresentationDomainDataLayering (Martin Fowler)', url: 'https://martinfowler.com/bliki/PresentationDomainDataLayering.html', kind: 'blog' },
    { title: 'Organizing a Go module', url: 'https://go.dev/doc/modules/layout', kind: 'official' },
    { title: 'net/http/httptest', url: 'https://pkg.go.dev/net/http/httptest', kind: 'package' },
  ],
	thinking: {
		model: 'Put the business rules in a room with no outside doors, only sockets the room itself defines (ports). The database, HTTP server and message queue are appliances that plug into those sockets from outside. If a rule can be tested with a fake plug and no network, the shape is right.',
		questions: [
			'Can I test the core business rule without a database, network or clock?',
			'Which package declares this interface: the core that needs it, or the adapter that implements it?',
			'Do protocol or driver types (`*http.Request`, `sql.ErrNoRows`) leak into the domain?',
			'Where do errors change meaning: driver error to domain error to status code?',
			'Where does a transaction that spans several port calls begin and end?',
		],
		approach: [
			'Write the use case as a plain Go function or method on a service that takes and returns domain types.',
			'Declare the interfaces it needs (driven ports) in the core package, as small as the use case requires.',
			'Implement adapters outside the core: a Postgres repository, an HTTP handler, an in-memory fake for tests.',
			'Translate errors at each edge, and wire concrete types together in `main`.',
			'Stop adding indirection when a part is thin CRUD with no rules to protect.',
		],
		rulesOfThumb: [
			'Arrows point inward: adapters import the core, the core imports nothing that does I/O.',
			'Define the interface where it is used, not next to its implementation.',
			'One interface per real substitution need (tests, a second backend), not one per struct.',
			'For a small CRUD service, plain handler, service and store packages are enough; reach for ports when rules grow.',
		],
		misconceptions: [
			{ myth: 'Hexagonal architecture means lots of packages and interfaces.', reality: 'It means one rule: the core does not depend on infrastructure. A single package with two small interfaces can satisfy it.' },
		],
		models: ['boundaries-and-contracts', 'small-interfaces', 'simplest-thing-then-evolve'],
	},
}
