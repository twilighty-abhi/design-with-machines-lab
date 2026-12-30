import type { Lesson } from '../../../../types/content.ts'
import { fence, md } from './md.ts'

export const lesson: Lesson = {
  id: 'b2-arch-monolith-microservices',
  moduleId: 'b2-m2-architecture-styles',
  title: 'Monoliths, modular monoliths and microservices',
  minutes: 40,
  glossary: ['sd-monolith', 'sd-modular-monolith', 'sd-microservices', 'sd-distributed-monolith', 'sd-conways-law', 'sd-partial-failure'],
  objectives: [
    'Define monolith, modular monolith and microservices by their deployment and data boundaries, not by code size',
    'Weigh team size, deployment independence, data ownership, latency, consistency and operational cost when choosing',
    'Explain why a well-modularized monolith is often the right starting point, and what signals justify extracting a service',
    'Implement module boundaries in Go with packages and interfaces, and see what changes when a boundary becomes a network call',
    'Recognize the "distributed monolith" failure mode',
  ],
  skills: ['architecture', 'system-design'],
  intro: md(
    "Every backend has to decide where its **boundaries** are: which code is deployed together, which code shares a database, and which calls cross a network. The three common answers are a **monolith** (one deployable unit, usually one database), a **modular monolith** (still one deployable, but split internally into modules with explicit APIs and owned data), and **microservices** (many independently deployable services, each owning its data and talking over the network).",
    "These are not maturity levels where microservices are the \"advanced\" end. They are trade-offs. A process boundary buys independent deployment, independent scaling and fault isolation; it costs network latency, partial failure, distributed data and a lot of operational machinery. Whether that trade is worth it depends on team structure, scale and how well you already understand the domain.",
    "This lesson builds the vocabulary, then makes it concrete in Go: a modular monolith whose modules talk through interfaces, and the same `OrderService` running unchanged after one module is extracted behind HTTP, where it suddenly has to deal with errors that did not exist before.",
  ),
  analogy: md(
    "A monolith is one restaurant kitchen: every cook shares the same counters and fridge. Passing a plate is instant, but if the fridge is a mess everyone suffers, and you can't renovate the grill without closing the kitchen.",
    "A modular monolith is the same kitchen with **stations**: pastry, grill and salads each own their shelf and take orders through the pass. Still one building, one opening time, but people stop reaching into each other's fridges.",
    "Microservices are separate food trucks that coordinate by phone. Each truck opens, closes and upgrades on its own schedule, and one breaking down doesn't stop the others. But every order now needs a phone call that can drop, be slow, or arrive twice, and nobody can see the whole meal at once.",
  ),
  visual: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Modular monolith: one deployable, internal module boundaries',
        design: {
          nodes: [
            { id: 'client', kind: 'client', label: 'Web / mobile', x: 80, y: 300 },
            { id: 'lb', kind: 'load-balancer', label: 'Load balancer', x: 270, y: 300 },
            { id: 'app', kind: 'go-service', label: 'shop (modular monolith)', x: 520, y: 300, replicas: 3, config: { modules: 'orders, inventory, billing', deploy: 'one binary', calls: 'in-process via interfaces' } },
            { id: 'db', kind: 'postgres', label: 'Postgres (schema per module)', x: 800, y: 220, config: { schemas: 'orders, inventory, billing', rule: 'a module only touches its own schema' } },
            { id: 'cache', kind: 'redis', label: 'Redis', x: 800, y: 400 },
          ],
          edges: [
            { id: 'e1', from: 'client', to: 'lb', protocol: 'https' },
            { id: 'e2', from: 'lb', to: 'app', protocol: 'http' },
            { id: 'e3', from: 'app', to: 'db', protocol: 'sql' },
            { id: 'e4', from: 'app', to: 'cache', protocol: 'redis' },
          ],
          flows: [
            {
              id: 'place', name: 'Place order (all in one process)', steps: [
                { edge: 'e1', note: 'POST /orders' },
                { edge: 'e2' },
                { edge: 'e3', note: 'orders → inventory.Reserve → billing.Charge are function calls; one local transaction can cover them' },
                { edge: 'e3', reverse: true },
                { edge: 'e2', reverse: true },
                { edge: 'e1', reverse: true, note: '201 Created' },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "A modular monolith scales horizontally like any stateless service (three replicas behind the load balancer) while keeping **one** deployable and **one** database. The modules are boundaries in the code, enforced by package APIs (and in Go, `internal/` directories), and each module owns its own tables. Play the flow: placing an order is a chain of in-process calls, so a single database transaction can make it atomic.",
    ),
  },
  internals: md(
    "### Defining the styles by their boundaries",
    "- **Monolith**: one deployable unit. All features ship together, scale together and usually share one database. Code size is irrelevant: a 5,000-line service with three microservice-sized responsibilities is still a monolith.\n- **Modular monolith**: one deployable unit, but internally partitioned into modules along business capabilities (bounded contexts). Each module exposes a narrow API, hides its internals and owns its data; other modules may not reach into its tables.\n- **Microservices**: independently deployable services, each owning its data store, communicating over the network (HTTP/gRPC calls or asynchronous messages). Martin Fowler and James Lewis' [definition](https://martinfowler.com/articles/microservices.html) stresses independent deployability, organization around business capabilities and decentralized data management.",
    "### What a process boundary changes",
    "Moving a call from in-process to over-the-network is not a refactor; it changes the semantics:",
    "1. **Latency**: a function call costs nanoseconds; a round trip within one datacenter is on the order of 0.5 ms in the widely quoted [latency numbers table](https://github.com/donnemartin/system-design-primer#latency-numbers-every-programmer-should-know) (order of magnitude, not a benchmark), plus serialization. Chatty interfaces that were fine in-process become slow.\n2. **Partial failure**: the callee can be down, slow, or succeed after the caller timed out. The caller now needs timeouts, retries, idempotency and a plan for \"unknown outcome\".\n3. **Consistency**: a local database transaction can no longer span the call. Cross-service invariants need sagas, outboxes and eventual consistency (Level B4).\n4. **Versioning**: the interface is now a wire contract consumed by separately deployed code, so changes must be backward compatible.\n5. **Operations**: each service needs its own build, deploy, configuration, dashboards, alerts and on-call knowledge.",
    "### Data ownership is the real boundary",
    "If two services read and write the same tables, they are not independent: a schema change in one breaks the other, and they must deploy in lockstep. The pattern [database per service](https://microservices.io/patterns/data/database-per-service.html) makes each service the only writer of its data. The same rule inside a monolith (a module owns its schema) is what makes later extraction feasible.",
    "### The distributed monolith",
    "The worst of both worlds: services that are separately deployed but must be released together, share a database, or call each other synchronously in long chains. You pay all the network costs and get none of the independence. The usual causes are boundaries drawn along technical layers (\"the user-DB service\") instead of business capabilities, and splitting before the domain is understood.",
  ),
  deepDive: md(
    "### How Go supports modular monoliths",
    "- A **package** is the unit of encapsulation: unexported identifiers are invisible outside it. Put each module in its own package tree (`shop/orders`, `shop/inventory`) and export only the module's API.\n- An **`internal/` directory** can only be imported by code rooted at its parent. `shop/inventory/internal/stock` is invisible to `shop/orders`; the toolchain rejects the import (`use of internal package shop/inventory/internal/stock not allowed`).\n- **Import cycles are compile errors** (`import cycle not allowed`), so a module dependency graph stays a DAG. If two modules need each other, that's a design smell: introduce an interface owned by the consumer, or an event.\n- **Consumer-owned interfaces**: `orders` declares the small `Inventory` interface it needs; the inventory module's concrete type satisfies it implicitly. That interface is the seam where a remote client can later be plugged in.",
    "### Extraction path (strangler fig)",
    "When a module really needs its own deployment, extract it gradually: give the module a network API, route traffic to the new service behind a facade or gateway, migrate its data, then delete the in-process implementation. Fowler calls this the [strangler fig](https://martinfowler.com/bliki/StranglerFigApplication.html) approach; it avoids a risky big-bang rewrite.",
    "### Communication styles after a split",
    "Synchronous request-response (REST or gRPC) is simple to reason about but couples availability: if billing is down, checkout is down. Asynchronous events through a broker (Kafka, RabbitMQ) decouple availability and absorb bursts, at the cost of eventual consistency and harder debugging. Most systems use both: queries are synchronous, side effects (emails, analytics, search indexing) are events. See the next lessons on API design and queues.",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Microservices behind an API gateway, each owning its data',
        design: {
          nodes: [
            { id: 'client', kind: 'client', label: 'Web / mobile', x: 70, y: 300 },
            { id: 'gw', kind: 'api-gateway', label: 'API gateway', x: 230, y: 300, replicas: 2, config: { auth: 'JWT', routing: '/orders, /inventory, /billing' } },
            { id: 'orders', kind: 'microservice', label: 'orders', x: 450, y: 150, replicas: 3 },
            { id: 'inventory', kind: 'microservice', label: 'inventory', x: 450, y: 320, replicas: 2 },
            { id: 'billing', kind: 'microservice', label: 'billing', x: 450, y: 490, replicas: 2 },
            { id: 'ordersdb', kind: 'postgres', label: 'orders DB', x: 680, y: 90 },
            { id: 'invdb', kind: 'postgres', label: 'inventory DB', x: 680, y: 320 },
            { id: 'billdb', kind: 'postgres', label: 'billing DB', x: 680, y: 540 },
            { id: 'bus', kind: 'kafka', label: 'Kafka: order events', x: 680, y: 210 },
            { id: 'notify', kind: 'worker', label: 'notifications', x: 900, y: 210, replicas: 2 },
            { id: 'obs', kind: 'monitoring', label: 'Tracing + metrics', x: 900, y: 450 },
          ],
          edges: [
            { id: 'c-gw', from: 'client', to: 'gw', protocol: 'https' },
            { id: 'gw-o', from: 'gw', to: 'orders', protocol: 'http' },
            { id: 'o-i', from: 'orders', to: 'inventory', protocol: 'grpc', label: 'Reserve' },
            { id: 'o-b', from: 'orders', to: 'billing', protocol: 'grpc', label: 'Charge' },
            { id: 'o-db', from: 'orders', to: 'ordersdb', protocol: 'sql' },
            { id: 'i-db', from: 'inventory', to: 'invdb', protocol: 'sql' },
            { id: 'b-db', from: 'billing', to: 'billdb', protocol: 'sql' },
            { id: 'o-bus', from: 'orders', to: 'bus', protocol: 'kafka', async: true, label: 'OrderPlaced' },
            { id: 'bus-n', from: 'bus', to: 'notify', protocol: 'kafka', async: true },
            { id: 'o-obs', from: 'orders', to: 'obs', protocol: 'otlp', async: true },
          ],
          flows: [
            {
              id: 'checkout', name: 'Checkout: two synchronous calls, one event', steps: [
                { edge: 'c-gw', note: 'POST /orders (authenticated at the gateway)' },
                { edge: 'gw-o' },
                { edge: 'o-i', note: 'network call #1: can time out or fail' },
                { edge: 'i-db' },
                { edge: 'o-i', reverse: true },
                { edge: 'o-b', note: 'network call #2: if it fails, orders must release the reservation (compensation)' },
                { edge: 'b-db' },
                { edge: 'o-b', reverse: true },
                { edge: 'o-db', note: 'local transaction: order row + outbox row' },
                { edge: 'o-bus', note: 'OrderPlaced published asynchronously' },
                { edge: 'bus-n', note: 'notifications react later; checkout does not wait' },
                { edge: 'gw-o', reverse: true },
                { edge: 'c-gw', reverse: true, note: '201 Created' },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "The same three business capabilities as separately deployed services. Each owns its database, so no service can break another by changing a table. Play the checkout flow and count what is new compared with the monolith: two network hops that can fail independently, a compensation step instead of a rollback, an event broker for side effects, and a tracing backend because a single request now spans several processes. That machinery is the price of independent deployment and scaling.",
    ),
  },
  tradeoffs: md(
    "There is no universally better style. Decide with explicit criteria:",
    "- **Team size and structure.** Monolith: one team, or a few teams that coordinate easily. Microservices: many teams that need to ship without a shared release train.\n- **Domain understanding.** Monolith: new product, boundaries still moving. Microservices: stable, well-understood bounded contexts.\n- **Deployment independence.** Monolith: deploying everything together is cheap and fast. Microservices: parts change at very different rates or carry different risk.\n- **Scaling profile.** Monolith: load is roughly uniform, replicas of the whole app are cheap. Microservices: one capability needs very different scale or hardware (GPU, lots of memory).\n- **Data and consistency.** Monolith: invariants span modules and need ACID transactions. Microservices: data splits cleanly and eventual consistency between parts is acceptable.\n- **Latency.** Monolith: request paths touch many capabilities, so calls stay in-process. Microservices: most request paths stay inside one service.\n- **Fault isolation.** Monolith: a crash taking down the whole process is rare or tolerable. Microservices: a failing capability must not take down the others.\n- **Operational maturity and cost.** Monolith: little platform tooling, small budget for infrastructure and on-call. Microservices: automated per-service deploys, tracing, service discovery, and people to run them.",
    "### When a monolith is the right call",
    "Early in a product's life, with one or two teams, or when the domain is still being discovered, a modular monolith is usually the better choice: refactoring a boundary is a code change, not a migration of data and APIs across services. Fowler's [MonolithFirst](https://martinfowler.com/bliki/MonolithFirst.html) reports that almost all successful microservice stories he heard of started as a monolith that was broken up, and [MicroservicePremium](https://martinfowler.com/bliki/MicroservicePremium.html) argues the microservice overhead only pays off above a certain complexity.",
    "### When to extract a service",
    "Extract when you can name the concrete pain the split removes: a team blocked by others' release schedule, a component whose scaling or reliability needs differ sharply, a security or compliance boundary (e.g. isolating card data), or a different technology requirement. \"It's cleaner\" is not a reason; good modules give you that already.",
    "### Costs people underestimate",
    "Distributed debugging (you need tracing), contract versioning, data duplication and reconciliation, local development environments, and the latency of call chains: N sequential network hops each adding their tail latency.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
)

// ---- inventory module: its public API is this interface + errors ----

type Inventory interface {
	Reserve(sku string, qty int) error
	Release(sku string, qty int)
}

var ErrOutOfStock = errors.New("out of stock")

// Stock owns its data; other modules never touch the map.
type Stock struct{ levels map[string]int }

func NewStock(levels map[string]int) *Stock { return &Stock{levels: levels} }

func (s *Stock) Reserve(sku string, qty int) error {
	if s.levels[sku] < qty {
		return ErrOutOfStock
	}
	s.levels[sku] -= qty
	return nil
}
func (s *Stock) Release(sku string, qty int) { s.levels[sku] += qty }
func (s *Stock) Level(sku string) int        { return s.levels[sku] }

// ---- billing module ----

type Payments interface {
	Charge(customer string, cents int) error
}

var ErrDeclined = errors.New("card declined")

type Billing struct{ limit int }

func (b *Billing) Charge(customer string, cents int) error {
	if cents > b.limit {
		return ErrDeclined
	}
	return nil
}

// ---- orders module: depends only on the other modules' interfaces ----

type OrderService struct {
	inv    Inventory
	pay    Payments
	nextID int
}

func (s *OrderService) Place(customer, sku string, qty, cents int) (string, error) {
	if err := s.inv.Reserve(sku, qty); err != nil {
		return "", fmt.Errorf("place order: %w", err)
	}
	if err := s.pay.Charge(customer, cents); err != nil {
		s.inv.Release(sku, qty) // compensate: give the stock back
		return "", fmt.Errorf("place order: %w", err)
	}
	s.nextID++
	return fmt.Sprintf("ord-%d", s.nextID), nil
}

// ---- later: inventory extracted into its own service ----

var ErrUnavailable = errors.New("inventory unavailable")

type reserveReq struct {
	SKU string \`json:"sku"\`
	Qty int    \`json:"qty"\`
}

func InventoryHandler(s *Stock) http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("POST /reserve", func(w http.ResponseWriter, r *http.Request) {
		var req reserveReq
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			http.Error(w, "bad request", http.StatusBadRequest)
			return
		}
		if err := s.Reserve(req.SKU, req.Qty); err != nil {
			http.Error(w, err.Error(), http.StatusConflict)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	})
	mux.HandleFunc("POST /release", func(w http.ResponseWriter, r *http.Request) {
		var req reserveReq
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			http.Error(w, "bad request", http.StatusBadRequest)
			return
		}
		s.Release(req.SKU, req.Qty)
		w.WriteHeader(http.StatusNoContent)
	})
	return mux
}

// RemoteInventory satisfies the same Inventory interface over HTTP.
type RemoteInventory struct {
	base   string
	client *http.Client
	Calls  int
}

func (r *RemoteInventory) Reserve(sku string, qty int) error {
	r.Calls++
	body, _ := json.Marshal(reserveReq{SKU: sku, Qty: qty})
	resp, err := r.client.Post(r.base+"/reserve", "application/json", bytes.NewReader(body))
	if err != nil {
		return ErrUnavailable // network failure: a new kind of error
	}
	defer resp.Body.Close()
	switch resp.StatusCode {
	case http.StatusNoContent:
		return nil
	case http.StatusConflict:
		return ErrOutOfStock // map the wire contract back to the domain error
	default:
		return fmt.Errorf("inventory: unexpected status %d", resp.StatusCode)
	}
}

func (r *RemoteInventory) Release(sku string, qty int) {
	r.Calls++
	body, _ := json.Marshal(reserveReq{SKU: sku, Qty: qty})
	resp, err := r.client.Post(r.base+"/release", "application/json", bytes.NewReader(body))
	if err != nil {
		return // lost compensation: stock stays reserved (see sagas/outbox)
	}
	resp.Body.Close()
}

func place(s *OrderService, customer, sku string, qty, cents int) {
	id, err := s.Place(customer, sku, qty, cents)
	if err != nil {
		fmt.Printf("%-4s %s: %v (out of stock? %t)\\n", customer, sku, err, errors.Is(err, ErrOutOfStock))
		return
	}
	fmt.Printf("%-4s %s: %s\\n", customer, sku, id)
}

func main() {
	stock := NewStock(map[string]int{"book": 2, "pen": 0})

	fmt.Println("== modular monolith: in-process calls ==")
	mono := &OrderService{inv: stock, pay: &Billing{limit: 5000}}
	place(mono, "ana", "book", 1, 1200)
	place(mono, "ben", "pen", 1, 300)
	place(mono, "cy", "book", 1, 9900)
	fmt.Println("book stock:", stock.Level("book"))

	fmt.Println("== inventory extracted: same interface, now over HTTP ==")
	srv := httptest.NewServer(InventoryHandler(stock))
	remote := &RemoteInventory{base: srv.URL, client: srv.Client()}
	svc := &OrderService{inv: remote, pay: &Billing{limit: 5000}}
	place(svc, "eve", "book", 1, 9900)
	place(svc, "dee", "book", 1, 800)
	place(svc, "fred", "book", 1, 800)
	srv.Close() // the inventory service goes down
	place(svc, "fay", "book", 1, 800)
	fmt.Println("book stock:", stock.Level("book"), "remote calls:", remote.Calls)
}`,
    expectedOutput: `== modular monolith: in-process calls ==
ana  book: ord-1
ben  pen: place order: out of stock (out of stock? true)
cy   book: place order: card declined (out of stock? false)
book stock: 1
== inventory extracted: same interface, now over HTTP ==
eve  book: place order: card declined (out of stock? false)
dee  book: ord-1
fred book: place order: out of stock (out of stock? true)
fay  book: place order: inventory unavailable (out of stock? false)
book stock: 0 remote calls: 5`,
  },
  walkthrough: [
    { lines: [12, 34], text: "The **inventory module**. Its public API is the `Inventory` interface plus the sentinel error `ErrOutOfStock`. `Stock` owns its map; no other module touches it. In a real repo this would be package `shop/inventory` with the implementation under `internal/`." },
    { lines: [36, 51], text: "The **billing module**, same shape: a small `Payments` interface, an implementation and a domain error." },
    { lines: [53, 71], text: "The **orders module** depends only on the two interfaces. If charging fails it **compensates** by releasing the reservation. In a monolith with one database you could instead wrap both in one transaction; the compensation is here so the same code survives the split." },
    { lines: [73, 107], text: "Later, inventory is **extracted**: `InventoryHandler` exposes the module over HTTP with a JSON contract. Domain errors become status codes (`409 Conflict` for out of stock)." },
    { lines: [109, 141], text: "`RemoteInventory` satisfies the same `Inventory` interface by making HTTP calls. It must translate the wire contract back into domain errors (`409` → `ErrOutOfStock`) and it introduces a brand-new failure: `ErrUnavailable`. A failed `Release` is silently lost, which is exactly the problem sagas and outboxes solve (Level B4)." },
    { lines: [152, 160], text: "Modular monolith run: an order succeeds, an out-of-stock order fails with a wrapped error (`errors.Is` still sees `ErrOutOfStock`), and a declined card releases the reservation, so stock is back to 1." },
    { lines: [162, 171], text: "Same `OrderService`, now wired to the remote client via `httptest` on loopback. Behavior is identical while the service is up, including compensation over HTTP. After `srv.Close()`, orders fail with an error the monolith could never produce: the dependency is unavailable. Note that `RemoteInventory` made 5 network calls for 4 orders." },
  ],
  failureExperiment: {
    spec: { kind: 'dist', props: { experiment: 'retries', nodes: 3 } },
    instructions: md(
      "**Simulation.** Model a call chain like checkout → inventory → its database, where each caller retries on timeout.",
      "1. Start with healthy nodes and note the request rate reaching the last service.\n2. Make the last node slow (or drop a share of its responses). Turn on retries with no backoff at each layer.\n3. Watch the load on the slow node. With 3 attempts at each of 2 layers, one user request can become up to 3 × 3 = 9 requests at the bottom: the retries amplify the overload they react to.\n4. Now enable retries only at the edge (one layer), add exponential backoff with jitter, and set a retry budget. Compare the load and the success rate.",
      "**What to notice:** in a monolith those layers would be function calls and the failure mode would not exist. Splitting into services turns a slow dependency into a potential **cascading failure**. Microservices need timeouts, bounded retries, circuit breakers and load shedding (Level B7) as part of their price.",
      "**Try it in Go:** in the example, change `RemoteInventory` to retry `Reserve` up to 3 times and point it at a handler that sleeps longer than the client timeout. Count how many times the handler runs per order. Then ask: is `Reserve` safe to retry if the first attempt actually succeeded? (It isn't, without an idempotency key: the stock would be reserved twice.)",
    ),
  },
  production: md(
    "- **Enforce module boundaries mechanically.** In Go, use `internal/` packages and keep the module dependency graph acyclic; review new cross-module imports like API changes. Without enforcement a modular monolith decays into a big ball of mud.\n- **Own data per module even in one database**: separate schemas or table prefixes, and no cross-module joins in application code. This is what keeps later extraction possible.\n- **Before splitting, invest in the platform**: per-service CI/CD, centralized logs, metrics and distributed tracing (OpenTelemetry), service discovery, and a standard service template. Splitting without these makes incidents much harder to debug.\n- **Every network call needs a timeout**, a retry policy that is bounded and only for idempotent operations, and metrics for latency and errors per dependency.\n- **Version wire contracts** (Protocol Buffers field numbers, additive JSON changes) and test them with consumer-driven contract tests.\n- **Cost**: each service adds deploy pipelines, dashboards, alerts, on-call surface and infrastructure (at least two replicas each for availability). Multiply by the number of services before you decide.",
  ),
  mistakes: [
    {
      title: 'Splitting into microservices to "be scalable" on day one',
      explanation: "A stateless monolith already scales horizontally: run more replicas behind a load balancer. Splitting early freezes boundaries before you understand the domain, and moving a wrong boundary later means migrating data between services. Split for a named reason (team autonomy, different scaling or reliability needs, isolation), not as a default.",
    },
    {
      title: 'Services sharing one database (the distributed monolith)',
      wrong: `// billing service
db.Exec("UPDATE inventory.stock SET qty = qty - 1 WHERE sku = $1", sku)`,
      right: `// billing service asks the owner
if err := inventoryClient.Reserve(ctx, sku, 1); err != nil {
	return err
}`,
      explanation: "When a service writes another service's tables, the two can no longer change their schemas or deploy independently, and invariants are enforced nowhere. One owner per table; others go through its API or consume its events.",
    },
    {
      title: 'Modules reaching into each other\'s internals',
      wrong: `package orders

import "shop/inventory/internal/stock"

func place(sku string) { stock.Levels[sku]-- }`,
      right: `package orders

type Inventory interface {
	Reserve(sku string, qty int) error
}`,
      explanation: md(
        "Go stops this when the implementation lives under `internal/`:",
        fence(`package shop/orders
	orders/orders.go:5:2: use of internal package shop/inventory/internal/stock not allowed`, 'text'),
        "Depend on a small consumer-owned interface instead. And if two modules end up importing each other, Go reports `import cycle not allowed`: a sign the boundary is wrong.",
      ),
    },
    {
      title: 'Treating a remote call like a local call',
      explanation: "Swapping an in-process implementation for an HTTP client \"because it satisfies the same interface\" hides new failure modes: timeouts, unknown outcomes, lost compensations and retries that double-apply. The interface type matches; the semantics don't. Add context deadlines, idempotency keys for writes, and explicit handling of `ErrUnavailable`.",
    },
  ],
  bestPractices: [
    "Start with a modular monolith unless you can name the concrete problem a service split solves.",
    "Draw boundaries around business capabilities (orders, billing), not technical layers (\"the database service\").",
    "Give each module or service exclusive ownership of its data; integrate through APIs or events, never shared tables.",
    "In Go, express module APIs as small consumer-owned interfaces and hide implementations in `internal/` packages.",
    "Extract services incrementally (strangler fig) and only after the platform supports per-service deploys and tracing.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'A startup has 6 engineers in one team, a product that pivoted twice this year, and uniform traffic. Which architecture fits best?',
      options: [
        'Microservices, so each feature can scale independently',
        'A modular monolith with clear module boundaries and data ownership',
        'One service per database table',
        'Serverless functions for every endpoint',
      ],
      answer: 1,
      explanation: "One team gains little from independent deployment, the domain is still moving (boundaries will change), and uniform load means replicas of one app scale fine. A modular monolith keeps boundaries cheap to move while preserving the option to extract later.",
    },
    {
      kind: 'mcq',
      prompt: 'Which observation most strongly suggests you have built a **distributed monolith**?',
      options: [
        'Services are written in different languages',
        'Each service has its own CI pipeline',
        'Three services must always be deployed together because they read and write the same tables',
        'Services communicate through Kafka',
      ],
      answer: 2,
      explanation: "Lockstep deployment and shared tables mean the services are not independent: you pay the network costs of microservices without their main benefit.",
    },
    {
      kind: 'predict',
      prompt: 'The same `Inventory` interface, implemented locally and by a fake remote client. What is printed?',
      code: `package main

import (
	"errors"
	"fmt"
)

var ErrOutOfStock = errors.New("out of stock")

type Inventory interface{ Reserve(sku string) error }

type local struct{ n int }

func (l *local) Reserve(string) error {
	if l.n == 0 {
		return ErrOutOfStock
	}
	l.n--
	return nil
}

// remote pretends to call the inventory service over the network.
type remote struct {
	up    bool
	inner Inventory
}

func (r remote) Reserve(sku string) error {
	if !r.up {
		return errors.New("inventory unavailable")
	}
	if err := r.inner.Reserve(sku); err != nil {
		return fmt.Errorf("remote: %w", err)
	}
	return nil
}

func main() {
	l := &local{n: 1}
	for _, inv := range []Inventory{l, remote{up: true, inner: l}, remote{up: false, inner: l}} {
		err := inv.Reserve("book")
		fmt.Println(err, errors.Is(err, ErrOutOfStock))
	}
}`,
      answer: `<nil> false
remote: out of stock true
inventory unavailable false`,
      explanation: "The local call succeeds and uses the only unit. The remote wrapper forwards to the same stock and wraps the error with `%w`, so `errors.Is` still finds `ErrOutOfStock` across the boundary. When the remote is down, the caller sees a different kind of error entirely: availability failures are new with a network boundary.",
    },
    {
      kind: 'findbug',
      prompt: 'This order flow was moved from a modular monolith into two services. Which line breaks after the split?',
      code: `func (s *Orders) Place(ctx context.Context, o Order) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if err := insertOrder(ctx, tx, o); err != nil {
		return err
	}
	if err := s.billing.Charge(ctx, o.Customer, o.Cents); err != nil {
		return err // relies on tx.Rollback to undo the charge too
	}
	return tx.Commit()
}`,
      bugLines: [11],
      explanation: "In the monolith, billing wrote to the same database inside the same transaction, so a rollback undid everything. Now `Charge` is a network call to a service with its own database: rolling back the local transaction cannot undo a charge that may have succeeded remotely. The same gap exists on the success path: if `Charge` succeeds and `tx.Commit()` then fails, the customer is charged for an order that does not exist. You need a saga (compensating refund) or an outbox-driven flow.",
    },
  ],
  exercises: [
    {
      id: 'b2-mono-place-order',
      title: 'Orders module with compensation',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement `OrderService.Place` in the orders module. It may only use the `Inventory` and `Payments` interfaces (the other modules' public APIs):",
        "1. Reserve the stock; on error return it wrapped as `place order: %w`.\n2. Charge the customer; on error **release the reservation** and return the error wrapped the same way.\n3. On success return `ord-1`, `ord-2`, ... Failed attempts must not consume an id.",
        "The tests use hand-written fakes for both interfaces: exactly how a module is tested in isolation.",
      ),
      starter: `package main

import (
	"errors"
	"fmt"
)

type Inventory interface {
	Reserve(sku string, qty int) error
	Release(sku string, qty int)
}

type Payments interface {
	Charge(customer string, cents int) error
}

var ErrOutOfStock = errors.New("out of stock")

type OrderService struct {
	inv    Inventory
	pay    Payments
	nextID int
}

// Place reserves stock, then charges the customer. If the charge fails, it
// releases the reservation. Errors are wrapped with "place order: %w".
// On success it returns "ord-1", "ord-2", ... (failures don't use up an id).
func (s *OrderService) Place(customer, sku string, qty, cents int) (string, error) {
	// TODO: reserve, charge, compensate on failure, then assign an id.
	return "", nil
}

func main() {
	fmt.Println("run the tests")
}`,
      solution: `package main

import (
	"errors"
	"fmt"
)

type Inventory interface {
	Reserve(sku string, qty int) error
	Release(sku string, qty int)
}

type Payments interface {
	Charge(customer string, cents int) error
}

var ErrOutOfStock = errors.New("out of stock")

type OrderService struct {
	inv    Inventory
	pay    Payments
	nextID int
}

// Place reserves stock, then charges the customer. If the charge fails, it
// releases the reservation. Errors are wrapped with "place order: %w".
// On success it returns "ord-1", "ord-2", ... (failures don't use up an id).
func (s *OrderService) Place(customer, sku string, qty, cents int) (string, error) {
	if err := s.inv.Reserve(sku, qty); err != nil {
		return "", fmt.Errorf("place order: %w", err)
	}
	if err := s.pay.Charge(customer, cents); err != nil {
		s.inv.Release(sku, qty)
		return "", fmt.Errorf("place order: %w", err)
	}
	s.nextID++
	return fmt.Sprintf("ord-%d", s.nextID), nil
}

func main() {
	fmt.Println("run the tests")
}`,
      hints: [
        "Each step is `if err := ...; err != nil { return \"\", fmt.Errorf(\"place order: %w\", err) }`.",
        "Call `s.inv.Release(sku, qty)` before returning the payment error.",
        "Increment `s.nextID` only after both steps succeed, then `fmt.Sprintf(\"ord-%d\", s.nextID)`.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"errors"
	"testing"
)

type fakeInv struct {
	stock map[string]int
	log   []string
}

func (f *fakeInv) Reserve(sku string, qty int) error {
	f.log = append(f.log, "reserve "+sku)
	if f.stock[sku] < qty {
		return ErrOutOfStock
	}
	f.stock[sku] -= qty
	return nil
}

func (f *fakeInv) Release(sku string, qty int) {
	f.log = append(f.log, "release "+sku)
	f.stock[sku] += qty
}

var errDeclined = errors.New("declined")

type fakePay struct{ fail bool }

func (p fakePay) Charge(string, int) error {
	if p.fail {
		return errDeclined
	}
	return nil
}

func TestPlaceSuccess(t *testing.T) {
	inv := &fakeInv{stock: map[string]int{"book": 2}}
	s := &OrderService{inv: inv, pay: fakePay{}}
	for _, want := range []string{"ord-1", "ord-2"} {
		id, err := s.Place("ana", "book", 1, 100)
		if err != nil || id != want {
			t.Fatalf("Place = %q, %v; want %q, nil", id, err, want)
		}
	}
	if inv.stock["book"] != 0 {
		t.Fatalf("stock = %d, want 0", inv.stock["book"])
	}
}

func TestPlaceOutOfStock(t *testing.T) {
	inv := &fakeInv{stock: map[string]int{}}
	s := &OrderService{inv: inv, pay: fakePay{}}
	_, err := s.Place("ana", "book", 1, 100)
	if !errors.Is(err, ErrOutOfStock) {
		t.Fatalf("err = %v, want it to wrap ErrOutOfStock", err)
	}
	if err.Error() != "place order: out of stock" {
		t.Fatalf("err text = %q", err.Error())
	}
}

func TestPlaceCompensatesOnDecline(t *testing.T) {
	inv := &fakeInv{stock: map[string]int{"book": 1}}
	s := &OrderService{inv: inv, pay: fakePay{fail: true}}
	_, err := s.Place("ana", "book", 1, 100)
	if !errors.Is(err, errDeclined) {
		t.Fatalf("err = %v, want it to wrap the payment error", err)
	}
	if inv.stock["book"] != 1 {
		t.Fatalf("stock = %d after declined payment, want 1 (reservation released)", inv.stock["book"])
	}
	if len(inv.log) != 2 || inv.log[1] != "release book" {
		t.Fatalf("calls = %v, want [reserve book release book]", inv.log)
	}
	s.pay = fakePay{}
	inv.stock["book"] = 1
	if id, _ := s.Place("ana", "book", 1, 100); id != "ord-1" {
		t.Fatalf("first successful order id = %q, want ord-1 (failures must not use an id)", id)
	}
}` },
      expectedOutputDescription: 'All tests pass: success ids, wrapped out-of-stock error, and release on a declined payment.',
    },
  ],
  realWorld: md(
    "- **Shopify** describes evolving one of the largest Ruby on Rails codebases into a **modular monolith** rather than microservices: one codebase, with enforced boundaries between components ([Deconstructing the Monolith](https://shopify.engineering/deconstructing-monolith-designing-software-maximizes-developer-productivity)). They later built a tool, Packwerk, to check static references across component boundaries ([Under Deconstruction: The State of Shopify's Monolith](https://shopify.engineering/shopify-monolith)).\n- **Segment** went the other way after splitting too far: they consolidated over 140 per-destination services back into a single service because the operational overhead had become \"a huge tax\" on the team ([Goodbye Microservices](https://segment.com/blog/goodbye-microservices/)).\n- **Martin Fowler** observes that successful microservice systems usually started as monoliths that were broken up ([MonolithFirst](https://martinfowler.com/bliki/MonolithFirst.html)), and advises not to consider microservices unless the system is too complex to manage as a monolith ([MicroservicePremium](https://martinfowler.com/bliki/MicroservicePremium.html)).\n- Large organizations with hundreds of teams commonly run microservices because deployment independence across teams is worth the platform cost; the pattern catalog at [microservices.io](https://microservices.io/patterns/microservices.html) documents both the benefits and the drawbacks.",
  ),
  goConnection: {
    lessons: ['l2-packages', 'l2-internal-packages', 'l2-interfaces', 'l2-interface-design', 'l2-errors-wrapping', 'l3-project-layout', 'l3-di-constructor', 'l5-http-architecture', 'l7-microservices-when', 'l7-microservices-boundaries', 'l7-distributed-failure'],
    note: md(
      "Go's tools map directly onto modular-monolith design: **packages** are the module boundary, **`internal/`** hides implementations, the **acyclic import rule** keeps module dependencies a DAG, and **implicit interfaces** let the consuming module declare exactly what it needs (`Inventory`) so the provider can be a struct today and an HTTP or gRPC client tomorrow. Error wrapping with `%w` keeps domain errors recognizable across the seam. Constructor injection in `main` (the composition root) is where you choose in-process or remote implementations.",
    ),
  },
  summary: [
    'Monolith, modular monolith and microservices differ in deployment and data boundaries, not in code size.',
    'A process boundary buys independent deployment, scaling and fault isolation; it costs latency, partial failure, distributed consistency and operations.',
    'A modular monolith with owned data per module is often the right starting point and keeps extraction possible.',
    'Shared databases and lockstep deploys produce a distributed monolith: the costs of both, the benefits of neither.',
    'In Go, packages, internal/ and consumer-owned interfaces enforce module boundaries; a remote implementation of the same interface still has new failure semantics.',
  ],
  furtherReading: [
    { title: 'Microservices (Lewis and Fowler)', url: 'https://martinfowler.com/articles/microservices.html', kind: 'blog' },
    { title: 'MonolithFirst', url: 'https://martinfowler.com/bliki/MonolithFirst.html', kind: 'blog' },
    { title: 'Microservice Trade-Offs', url: 'https://martinfowler.com/articles/microservice-trade-offs.html', kind: 'blog' },
    { title: 'Pattern: Database per service', url: 'https://microservices.io/patterns/data/database-per-service.html', kind: 'official', note: 'Chris Richardson\'s pattern catalog' },
    { title: 'Organizing a Go module', url: 'https://go.dev/doc/modules/layout', kind: 'official' },
  ],
	thinking: {
		model: 'A service boundary is a wall with a network cable through it. It lets teams deploy and scale their side alone, but every call through the wall can now be slow, fail halfway or be retried, and data on both sides can disagree. Draw module walls early; turn a wall into a network only when something forces you.',
		questions: [
			'What concrete problem would a separate service solve: team independence, a different scaling need, fault isolation, a different runtime?',
			'Who owns this data, and does any other module read or write its tables directly?',
			'If this in-process call became a network call, what new failures and latency appear, and who handles them?',
			'Can the parts deploy independently today, or must they release together?',
			'Do we have the operational base (CI/CD, tracing, on-call) that many services require?',
		],
		approach: [
			'Start with a modular monolith: one deployable, packages per business capability, each owning its data.',
			'Enforce boundaries in code (`internal/`, consumer-owned interfaces, no shared tables).',
			'Watch for signals that justify extraction: deploy contention between teams, very different scaling or reliability needs.',
			'Extract one module at a time behind its existing interface, adding timeouts, retries and idempotency for the new network hop.',
			'Check after each extraction that the parts deploy and fail independently; if not, you built a distributed monolith.',
		],
		rulesOfThumb: [
			'Service count should follow team count and real boundaries, not ambition.',
			'Two services sharing one database are one service with extra network hops.',
			'If every feature needs coordinated changes in several services, the boundaries are in the wrong place.',
			'A remote call has the same signature as a local one but different semantics: it needs a deadline and a plan for failure.',
		],
		misconceptions: [
			{ myth: 'Microservices are needed to scale.', reality: 'A monolith scales horizontally behind a load balancer just fine; microservices mainly scale the number of teams that can ship independently.' },
		],
		models: ['boundaries-and-contracts', 'simplest-thing-then-evolve', 'reversible-decisions'],
	},
}
