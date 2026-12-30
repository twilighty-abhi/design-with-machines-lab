import type { Lesson } from '../../../../types/content.ts'
import { fence, md } from './md.ts'

export const lesson: Lesson = {
  id: 'b2-ddd-aggregates',
  moduleId: 'b2-m3-domain-design',
  title: 'Entities, value objects and aggregates',
  minutes: 18,
  glossary: ['sd-entity', 'sd-value-object', 'sd-aggregate', 'sd-domain-event', 'sd-optimistic-locking'],
  objectives: [
    'Distinguish entities (identity) from value objects (equality by value) and model both in Go',
    'Define an aggregate as a consistency boundary with one root that enforces its invariants',
    'Apply the aggregate design rules: small aggregates, references by id, one aggregate per transaction',
    'Use domain events and eventual consistency between aggregates',
    'Protect an aggregate from lost updates with optimistic concurrency (a version number)',
  ],
  skills: ['architecture', 'data-structures', 'system-design'],
  intro: md(
    "Bounded contexts decide **where** a model lives. This lesson is about the model's inner structure: the building blocks Evans called *tactical* DDD, which decide **which rules hold at every moment** and which may lag behind.",
    "An **entity** has an identity that persists while its attributes change: customer `c-42` is the same customer after she changes her name. A **value object** has no identity; it *is* its values: 5.00 EUR equals any other 5.00 EUR, and you replace it rather than modify it.",
    "An **aggregate** is a cluster of entities and values treated as one unit for changes, with a single **root** entity as its only entry point. Its job is to protect **invariants**: rules that must be true after every operation (an order's total is never negative; a submitted order can't change). Everything inside one aggregate is consistent immediately; everything between aggregates is consistent **eventually**, through domain events.",
  ),
  analogy: md(
    "A passport is an **entity**: it has a number, and it is still your passport after you get a new visa stamp. A €20 note is a **value**: you do not care which €20 note you get back, only that it is €20.",
    "A **shopping trolley at the checkout** is an aggregate. The cashier (the root) is the only one who may add or remove items once you're in line, and the receipt total always matches the items. The warehouse stock is a **different** aggregate: it is updated afterwards, and if it briefly says 3 left when there are 2, the system recovers. Nobody locks the warehouse while you pay.",
  ),
  visual: {
    spec: {
      kind: 'interface',
      props: {
        interfaces: [
          { name: 'OrderRepository (loads/saves whole aggregates)', methods: [{ sig: 'Load(id string) (*Order, error)' }, { sig: 'Save(o *Order) error' }] },
        ],
        types: [
          { name: 'PostgresOrderRepo', methods: [{ sig: 'Load(id string) (*Order, error)', receiver: 'pointer' }, { sig: 'Save(o *Order) error', receiver: 'pointer' }] },
          { name: 'OrderLineRepo', methods: [{ sig: 'Load(id string) (*OrderLine, error)', receiver: 'pointer' }, { sig: 'Save(l *OrderLine) error', receiver: 'pointer' }] },
        ],
      },
    },
    caption: md(
      "One repository **per aggregate root**, never per table. Try connecting both types: `PostgresOrderRepo` saves the whole `Order` (root plus lines) in one transaction. `OrderLineRepo` does not fit the port, and it shouldn't exist: saving a line on its own would bypass the root, and with it every invariant the root enforces.",
    ),
  },
  internals: md(
    "### Entities and value objects",
    "- **Entity**: defined by identity (`ID`), mutable over its lifecycle, compared by id. In Go, usually a struct with an id field and methods on a pointer receiver.\n- **Value object**: defined by its attributes, immutable, compared by value, freely copied. In Go, a small struct with value receivers whose methods return new values (`m.Add(o)` returns a new `Money`). Comparable structs get `==` for free. Fowler's [ValueObject](https://martinfowler.com/bliki/ValueObject.html) explains why immutability matters: shared mutable values cause aliasing bugs.",
    "Prefer value objects aggressively: `Money`, `EmailAddress`, `DateRange`, `Quantity`. They put validation in one constructor and remove primitive obsession (`int64` cents passed around next to a `string` currency that someone forgets).",
    "### Aggregates",
    "Fowler's [DDD_Aggregate](https://martinfowler.com/bliki/DDD_Aggregate.html): a cluster of domain objects treated as a single unit, with one root; outside objects may hold references only to the root. The root's methods are the **only** way to change anything inside, so they can check every invariant before and after.",
    "Vaughn Vernon's *Effective Aggregate Design* ([part I](https://www.dddcommunity.org/library/vernon_2011/)) distills the rules most teams use:",
    "1. **Model true invariants in consistency boundaries.** Put things in one aggregate only if a rule must hold between them *immediately*.\n2. **Design small aggregates.** Large ones (a `Customer` holding every order ever) load slowly and collide constantly under concurrent writes.\n3. **Reference other aggregates by identity.** An `Order` stores `customerID`, not a `*Customer`.\n4. **Use eventual consistency outside the boundary.** One transaction modifies one aggregate; other aggregates react to a **domain event** (`OrderSubmitted`) in their own transactions.",
    "### Domain events",
    "A domain event records something that happened, named in the past tense (`OrderSubmitted`, `PaymentCaptured`). The aggregate appends events as it changes; after the save commits, they are published (often through a transactional outbox so the event is stored in the same transaction as the state). Other aggregates and contexts react.",
    "### Concurrency: optimistic locking",
    "Two requests can load the same aggregate, change it differently and save. Without protection the second save silently overwrites the first (**lost update**). The usual fix is a `version` column: `UPDATE orders SET ..., version = version + 1 WHERE id = $1 AND version = $2`; zero rows updated means someone else saved first, and the caller reloads and retries or reports a conflict. Small aggregates make such conflicts rare.",
  ),
  deepDive: md(
    "### Mapping an aggregate to tables",
    "An aggregate is a unit of consistency, not of storage. `Order` can be two tables (`orders`, `order_lines`) written in one transaction by the repository, a single JSONB document, or a document in a document store. What matters is that the repository loads and saves the **whole** aggregate, and that the version check covers it.",
    fence(`BEGIN;
UPDATE orders SET status = 'submitted', total_cents = 5997, version = version + 1
 WHERE id = 'ord-1' AND version = 1;        -- 0 rows → ErrConflict, ROLLBACK
DELETE FROM order_lines WHERE order_id = 'ord-1';
INSERT INTO order_lines (order_id, sku, qty, price_cents) VALUES (...);
INSERT INTO outbox (topic, payload) VALUES ('OrderSubmitted', '{...}');
COMMIT;`, 'sql'),
    "### When an invariant spans aggregates",
    "\"Never sell more than we have in stock\" involves `Order` and `StockItem`. Options: accept eventual consistency (reserve stock after `OrderSubmitted`; if it fails, cancel or back-order: a saga), make the stock check part of a *reservation* aggregate, or (if the business really requires it and the volume allows) put both in one aggregate and accept the contention. Ask the domain expert how bad a temporary violation really is; the answer is often \"we handle it today by emailing the customer\".",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'One aggregate per transaction; other aggregates react to events',
        design: {
          nodes: [
            { id: 'c', kind: 'client', label: 'Web shop', x: 70, y: 300 },
            { id: 'gw', kind: 'api-gateway', label: 'API gateway', x: 220, y: 300, replicas: 2 },
            { id: 'orders', kind: 'microservice', label: 'Orders (Order aggregate)', x: 430, y: 300, replicas: 2, config: { root: 'Order', inside: 'lines, discount, status', references: 'customerID (by id)' } },
            { id: 'odb', kind: 'postgres', label: 'orders DB: orders, order_lines, outbox', x: 430, y: 100, replicas: 2 },
            { id: 'relay', kind: 'worker', label: 'Outbox relay', x: 660, y: 100, config: { schedule: 'polls the outbox table' } },
            { id: 'k', kind: 'kafka', label: 'Kafka: OrderSubmitted', x: 660, y: 300, replicas: 3 },
            { id: 'inv', kind: 'microservice', label: 'Inventory (StockItem aggregate per SKU)', x: 870, y: 300, replicas: 2 },
            { id: 'idb', kind: 'postgres', label: 'inventory DB', x: 870, y: 500, replicas: 2 },
            { id: 'mon', kind: 'monitoring', label: 'Monitoring', x: 220, y: 500 },
          ],
          edges: [
            { id: 'c-gw', from: 'c', to: 'gw', protocol: 'https' },
            { id: 'gw-o', from: 'gw', to: 'orders', protocol: 'https' },
            { id: 'o-db', from: 'orders', to: 'odb', protocol: 'sql', label: 'one tx: order + lines + outbox row, WHERE version = n' },
            { id: 'r-db', from: 'relay', to: 'odb', protocol: 'sql', label: 'read unpublished outbox rows' },
            { id: 'r-k', from: 'relay', to: 'k', protocol: 'kafka', async: true, label: 'publish OrderSubmitted' },
            { id: 'k-i', from: 'k', to: 'inv', protocol: 'kafka', async: true, label: 'reserve stock' },
            { id: 'i-db', from: 'inv', to: 'idb', protocol: 'sql', label: 'separate tx per StockItem' },
            { id: 'o-mon', from: 'orders', to: 'mon', protocol: 'otlp', async: true },
          ],
          flows: [
            {
              id: 'submit', name: 'Submit: one aggregate, one transaction', steps: [
                { edge: 'c-gw', note: 'POST /orders/ord-1/submit' },
                { edge: 'gw-o', note: 'load Order, call order.Submit()' },
                { edge: 'o-db', note: 'save Order v1 → v2 and the OrderSubmitted outbox row atomically' },
                { edge: 'o-db', reverse: true, note: '0 rows updated would mean a concurrent change: 409' },
                { edge: 'gw-o', reverse: true },
                { edge: 'c-gw', reverse: true, note: '200: the order is submitted; stock is not reserved yet' },
              ],
            },
            {
              id: 'react', name: 'Another aggregate reacts later', steps: [
                { edge: 'r-db', note: 'relay finds the committed event' },
                { edge: 'r-db', reverse: true },
                { edge: 'r-k', note: 'publish (at least once)' },
                { edge: 'k-i', note: 'Inventory handles OrderSubmitted idempotently' },
                { edge: 'i-db', note: 'StockItem.Reserve in its own transaction' },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "Play both flows. The first changes **only** the `Order` aggregate, in one transaction that also stores the event (a transactional outbox). The second runs later: Inventory updates `StockItem` aggregates in **separate** transactions. Between the two flows the system is briefly inconsistent by design (order submitted, stock not yet reserved), which is the price of small aggregates and independent services.",
    ),
  },
  tradeoffs: md(
    "- **Small aggregates** (Vernon's default): fast loads, few write conflicts, scale well. Cost: rules between aggregates become eventual, so you need events, idempotent handlers and compensations for the cases where the later step fails.\n- **Large aggregates**: more rules hold immediately and the code is simpler. Cost: every write to any part conflicts with every other write; loading pulls in data you don't need; transactions hold locks longer.\n- **Optimistic vs pessimistic concurrency**: a version check costs nothing until there's a conflict, and fits short web requests on small aggregates. `SELECT ... FOR UPDATE` (pessimistic) suits hot rows where conflicts are frequent, at the cost of lock waits and deadlock risk.\n- **Rich domain model vs transaction scripts**: aggregates pay off where there are real invariants. For CRUD with no rules, a struct and a SQL statement are clearer; Fowler calls the alternative *transaction script*.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"errors"
	"fmt"
	"slices"
)

// ===== Value object: immutable, equal when its values are equal =====

type Money struct {
	Cents    int64
	Currency string
}

func (m Money) Add(o Money) Money { return Money{m.Cents + o.Cents, m.Currency} }
func (m Money) Times(n int) Money { return Money{m.Cents * int64(n), m.Currency} }
func (m Money) String() string {
	return fmt.Sprintf("%d.%02d %s", m.Cents/100, m.Cents%100, m.Currency)
}

// ===== Aggregate: Order is the root; lines are only reachable through it =====

type line struct {
	sku   string
	qty   int
	price Money
}

type OrderSubmitted struct { // domain event: a fact, named in the past tense
	OrderID string
	Total   Money
}

var (
	ErrSubmitted = errors.New("order already submitted")
	ErrQuantity  = errors.New("quantity must be positive")
	ErrCurrency  = errors.New("currency mismatch")
	ErrEmpty     = errors.New("order has no lines")
	ErrConflict  = errors.New("concurrent modification")
)

type Order struct {
	id         string
	customerID string // another aggregate, referenced by id only
	currency   string
	lines      []line
	submitted  bool
	version    int
	events     []OrderSubmitted
}

func NewOrder(id, customerID, currency string) *Order {
	return &Order{id: id, customerID: customerID, currency: currency}
}

func (o *Order) AddLine(sku string, qty int, price Money) error {
	switch {
	case o.submitted:
		return ErrSubmitted
	case qty <= 0:
		return ErrQuantity
	case price.Currency != o.currency:
		return ErrCurrency
	}
	for i := range o.lines {
		if o.lines[i].sku == sku && o.lines[i].price == price { // Money compares by value
			o.lines[i].qty += qty
			return nil
		}
	}
	o.lines = append(o.lines, line{sku, qty, price})
	return nil
}

func (o *Order) Total() Money {
	t := Money{0, o.currency}
	for _, l := range o.lines {
		t = t.Add(l.price.Times(l.qty))
	}
	return t
}

func (o *Order) Submit() error {
	if o.submitted {
		return ErrSubmitted
	}
	if len(o.lines) == 0 {
		return ErrEmpty
	}
	o.submitted = true
	o.events = append(o.events, OrderSubmitted{o.id, o.Total()})
	return nil
}

func (o *Order) PullEvents() []OrderSubmitted {
	ev := o.events
	o.events = nil
	return ev
}

// ===== Repository: loads and saves whole aggregates, with optimistic locking =====

type Repo struct{ rows map[string]Order }

func (r *Repo) Load(id string) *Order {
	o := r.rows[id]
	o.lines = slices.Clone(o.lines) // each caller gets its own copy
	return &o
}

func (r *Repo) Save(o *Order) error {
	if cur, ok := r.rows[o.id]; ok && cur.version != o.version {
		return fmt.Errorf("save %s v%d (stored v%d): %w", o.id, o.version, cur.version, ErrConflict)
	}
	o.version++
	saved := *o
	saved.lines = slices.Clone(o.lines)
	saved.events = nil
	r.rows[o.id] = saved
	return nil
}

func main() {
	eur := func(c int64) Money { return Money{c, "EUR"} }
	o := NewOrder("ord-1", "cust-42", "EUR")
	fmt.Println(o.AddLine("book", 1, eur(1999)))
	fmt.Println(o.AddLine("book", 2, eur(1999)))
	fmt.Println("lines:", len(o.lines))
	fmt.Println(o.AddLine("pen", 0, eur(150)))
	fmt.Println(o.AddLine("pen", 1, Money{150, "USD"}))
	fmt.Println("total:", o.Total())

	repo := &Repo{rows: map[string]Order{}}
	fmt.Println("save:", repo.Save(o))

	a, b := repo.Load("ord-1"), repo.Load("ord-1") // two requests, same version
	fmt.Println(a.Submit(), a.PullEvents())
	fmt.Println("save a:", repo.Save(a))
	fmt.Println(b.AddLine("pen", 1, eur(150)))
	fmt.Println("save b:", repo.Save(b))
	fmt.Println(repo.Load("ord-1").AddLine("pen", 1, eur(150)))
}`,
    expectedOutput: `<nil>
<nil>
lines: 1
quantity must be positive
currency mismatch
total: 59.97 EUR
save: <nil>
<nil> [{ord-1 59.97 EUR}]
save a: <nil>
<nil>
save b: save ord-1 v1 (stored v2): concurrent modification
order already submitted`,
  },
  walkthrough: [
    { lines: [9, 20], text: "`Money` is a **value object**: value receivers, methods return new values, and Go's `==` compares it by value. Nothing can mutate a `Money` someone else holds." },
    { lines: [22, 41], text: "The aggregate's internals: `line` is unexported, so code outside the package cannot build or modify lines directly. `OrderSubmitted` is a **domain event**. Each broken invariant has a sentinel error." },
    { lines: [43, 55], text: "`Order` is the **aggregate root**. All fields are unexported; the only way in is through its methods. It references the customer **by id**, and carries a `version` for optimistic locking and a list of pending events." },
    { lines: [57, 74], text: "`AddLine` checks the invariants **before** changing anything: not submitted, positive quantity, same currency. Adding the same SKU at the same price merges lines, comparing `Money` with `==`." },
    { lines: [76, 100], text: "`Submit` enforces \"not twice\" and \"not empty\", flips the state, and records `OrderSubmitted` with the total. `PullEvents` hands the pending events to whoever publishes them after the save." },
    { lines: [102, 122], text: "The repository loads and saves **whole aggregates** (copying the lines so callers don't share slices). `Save` is optimistic: if the stored version moved on since this copy was loaded, it refuses with `ErrConflict`; otherwise it bumps the version." },
    { lines: [124, 135], text: "Invariants in action: valid lines succeed and merge (one line, quantity 3), a zero quantity and a USD price are rejected, and the total is 3 × 19.99 = 59.97 EUR." },
    { lines: [136, 142], text: "Two requests load version 1. `a` submits and saves first (v2). `b` added a line to its stale copy; its save is rejected instead of silently undoing the submission. Reloading shows the truth: the order is submitted and refuses new lines." },
  ],
  failureExperiment: {
    spec: { kind: 'dblab', props: { scenario: 'mvcc' } },
    instructions: md(
      "**Experiment 1 (Go, real execution): the lost update.** In `Repo.Save`, delete the version check (the `if cur, ok := ...` block) and run again. `save b` now succeeds, and the final `AddLine` prints `<nil>`: request `b` overwrote the submitted order with its stale, unsubmitted copy. The submission is gone, and so is the invariant \"a submitted order cannot change\". Nothing failed loudly.",
      "**Experiment 2 (Go): bypassing the root.** Add `func (o *Order) Lines() []line { return o.lines }` and in `main` do `o.Lines()[0].qty = -5` before printing the total. The total goes negative without any method checking it, because the caller got a reference to internal state. Return a copy (`slices.Clone`) or read-only views instead.",
      "**Experiment 3 (simulation).** In the database lab's MVCC view, run two transactions that read the same row and both update it. Compare what each sees, and how a `WHERE version = n` condition turns the second write into a detectable conflict.",
    ),
  },
  production: md(
    "- **Map `ErrConflict` to HTTP 409** (or retry the command once by reloading, if the operation is safe to repeat). Pair it with `ETag`/`If-Match` so clients can do the same check across requests.\n- **Publish events reliably**: store them in the same transaction as the aggregate (transactional outbox) and publish afterwards; consumers must be idempotent because delivery is at least once.\n- **Watch aggregate size**: log the number of child entities loaded per aggregate. An `Order` with 20 lines is fine; a `Customer` that loads 50,000 orders is a design bug.\n- **Measure conflicts**: a rising 409 rate on one aggregate type means it is too large or too hot (many users editing one thing). Split it, or change the business process.\n- **Keep invariants in the domain, enforce critical ones in the database too** (`CHECK (total_cents >= 0)`, unique constraints) as a safety net against bugs and manual fixes.",
  ),
  mistakes: [
    {
      title: 'Exported fields let callers break invariants',
      wrong: `type Order struct {
	Lines     []Line
	Submitted bool
}

order.Lines = append(order.Lines, Line{Qty: -3}) // no check runs`,
      right: `type Order struct {
	lines     []line
	submitted bool
}

func (o *Order) AddLine(sku string, qty int, price Money) error { /* checks */ }`,
      explanation: "If anyone can write the fields, the root cannot guarantee anything. Unexported fields plus methods make the root the only gate. Go's package-level visibility is the enforcement mechanism: keep the aggregate in its own package.",
    },
    {
      title: 'Holding other aggregates by pointer',
      wrong: `type Order struct {
	customer *Customer // loaded and saved with the order?
}`,
      right: `type Order struct {
	customerID string
}`,
      explanation: "A pointer invites changing the customer inside an order transaction, which couples two aggregates' consistency and locking. Reference by id and load the other aggregate separately when you need it.",
    },
    {
      title: 'Updating two aggregates in one transaction "to be safe"',
      explanation: "Saving `Order` and `StockItem` together seems simpler, but it makes every order contend with every other order for the same stock rows, and it stops working the moment Inventory becomes its own service. Use a domain event and an idempotent handler; design the compensation for when reservation fails.",
    },
  ],
  bestPractices: [
    "Make value objects immutable small structs with value receivers; validate in their constructors.",
    "Give each aggregate one root with unexported state; change it only through methods that check invariants first.",
    "Keep aggregates small: include only what must be consistent immediately.",
    "Reference other aggregates by id; change one aggregate per transaction.",
    "Record domain events in the aggregate, store them with the state (outbox), and make handlers idempotent.",
    "Protect saves with a version number and treat conflicts as a normal outcome.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'Value objects versus entities. What does this print?',
      code: `package main

import "fmt"

// Value object: no identity, equal when all values are equal.
type Money struct {
	Cents    int64
	Currency string
}

// Entity: has an identity that survives changes to its attributes.
type Customer struct {
	ID   string
	Name string
}

func sameCustomer(a, b Customer) bool { return a.ID == b.ID }

func main() {
	a, b := Money{500, "EUR"}, Money{500, "EUR"}
	fmt.Println(a == b)
	before := Customer{"c-1", "Ada"}
	after := Customer{"c-1", "Ada Lovelace"} // she updated her profile
	fmt.Println(before == after, sameCustomer(before, after))
}`,
      answer: `true
false true`,
      explanation: "`Money` is a value object: two values with the same fields are equal. `Customer` is an entity: struct `==` compares every field and says `false` after the rename, but the domain question \"same customer?\" is answered by identity, and the id did not change.",
    },
    {
      kind: 'mcq',
      prompt: 'An `Order` must never contain more than 100 lines. Where should that rule be enforced?',
      options: [
        'In the HTTP handler, before calling the service',
        'In the `Order` root\'s `AddLine` method',
        'In a nightly job that finds and fixes large orders',
        'In the `OrderLine` repository',
      ],
      answer: 1,
      explanation: "It is an invariant of the aggregate, so the root enforces it in the only method that adds lines. Then every caller (HTTP, queue consumer, admin tool, tests) gets the rule for free.",
    },
    {
      kind: 'mcq',
      prompt: 'Submitting an order should reserve stock in the Inventory aggregate. Following the aggregate rules, how?',
      options: [
        'Load the Order and every StockItem and save them all in one transaction',
        'Give Order a pointer to each StockItem and call Reserve through it',
        'Save the Order with an OrderSubmitted event; an idempotent handler reserves stock in its own transaction',
        'Let the client call both services and hope both succeed',
      ],
      answer: 2,
      explanation: "One aggregate per transaction, references by id, and eventual consistency between aggregates via domain events. The handler must cope with redelivery and with reservation failing (compensate or back-order).",
    },
    {
      kind: 'findbug',
      prompt: 'This `Save` is meant to use optimistic locking. Which line makes it lose updates?',
      code: `func (r *Repo) Save(ctx context.Context, o *Order) error {
	res, err := r.db.ExecContext(ctx,
		\`UPDATE orders SET status = $1, total_cents = $2, version = version + 1
		 WHERE id = $3\`,
		o.status, o.totalCents, o.id)
	if err != nil {
		return err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return ErrConflict
	}
	o.version++
	return nil
}`,
      bugLines: [4],
      explanation: "The `WHERE` clause doesn't include `AND version = $4` (the version this copy was loaded at), so a stale copy always updates one row and overwrites a newer state. With the version in the condition, a concurrent change leaves 0 rows affected and `ErrConflict` is returned.",
    },
  ],
  exercises: [
    {
      id: 'b2-ddd-order-aggregate',
      title: 'An Order aggregate that protects its invariants',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement the four methods of the `Order` aggregate root so these invariants always hold:",
        "1. Once submitted, nothing changes: `AddLine`, `RemoveLine`, `ApplyDiscount` and a second `Submit` return `ErrSubmitted`.\n2. Every line has `qty > 0` and `price >= 0`, otherwise `ErrInvalidLine`. Adding an existing SKU increases its quantity and keeps its original price.\n3. The total (lines minus discount) is never negative: a discount below zero or above the subtotal, or a `RemoveLine` that would push the total below zero, returns `ErrNegativeTotal`. Removing an unknown SKU returns `ErrNoSuchLine`.\n4. `Submit` on an order with no lines returns `ErrEmpty`.",
        "A rejected operation must leave the order **unchanged**: check first, then mutate.",
      ),
      starter: `package main

import (
	"errors"
	"fmt"
)

var (
	ErrSubmitted     = errors.New("order already submitted")
	ErrInvalidLine   = errors.New("quantity must be positive and price not negative")
	ErrNoSuchLine    = errors.New("no such line")
	ErrNegativeTotal = errors.New("total would be negative")
	ErrEmpty         = errors.New("order has no lines")
)

type line struct {
	qty        int
	priceCents int64
}

// Order is an aggregate root. Its invariants:
//  1. once submitted, nothing can change (no lines added or removed, no discounts);
//  2. every line has qty > 0 and price >= 0;
//  3. the total (sum of lines minus discount) is never negative;
//  4. an order can only be submitted if it has at least one line.
type Order struct {
	lines         map[string]line // by SKU
	discountCents int64
	submitted     bool
}

func NewOrder() *Order { return &Order{lines: map[string]line{}} }

func (o *Order) subtotal() int64 {
	var s int64
	for _, l := range o.lines {
		s += int64(l.qty) * l.priceCents
	}
	return s
}

// Total is the sum of all lines minus the discount.
func (o *Order) Total() int64 { return o.subtotal() - o.discountCents }

// AddLine adds qty of sku at priceCents. Adding an existing SKU increases its
// quantity and keeps the original price.
func (o *Order) AddLine(sku string, qty int, priceCents int64) error {
	// TODO
	return nil
}

// RemoveLine removes a SKU entirely. It must not leave the total negative.
func (o *Order) RemoveLine(sku string) error {
	// TODO
	return nil
}

// ApplyDiscount sets the order's discount (replacing any earlier one).
func (o *Order) ApplyDiscount(cents int64) error {
	// TODO
	return nil
}

// Submit freezes the order.
func (o *Order) Submit() error {
	// TODO
	return nil
}

func main() {
	o := NewOrder()
	fmt.Println(o.AddLine("book", 2, 1000), o.ApplyDiscount(500), o.Total())
}`,
      solution: `package main

import (
	"errors"
	"fmt"
)

var (
	ErrSubmitted     = errors.New("order already submitted")
	ErrInvalidLine   = errors.New("quantity must be positive and price not negative")
	ErrNoSuchLine    = errors.New("no such line")
	ErrNegativeTotal = errors.New("total would be negative")
	ErrEmpty         = errors.New("order has no lines")
)

type line struct {
	qty        int
	priceCents int64
}

// Order is an aggregate root. Its invariants:
//  1. once submitted, nothing can change (no lines added or removed, no discounts);
//  2. every line has qty > 0 and price >= 0;
//  3. the total (sum of lines minus discount) is never negative;
//  4. an order can only be submitted if it has at least one line.
type Order struct {
	lines         map[string]line // by SKU
	discountCents int64
	submitted     bool
}

func NewOrder() *Order { return &Order{lines: map[string]line{}} }

func (o *Order) subtotal() int64 {
	var s int64
	for _, l := range o.lines {
		s += int64(l.qty) * l.priceCents
	}
	return s
}

// Total is the sum of all lines minus the discount.
func (o *Order) Total() int64 { return o.subtotal() - o.discountCents }

// AddLine adds qty of sku at priceCents. Adding an existing SKU increases its
// quantity and keeps the original price.
func (o *Order) AddLine(sku string, qty int, priceCents int64) error {
	if o.submitted {
		return ErrSubmitted
	}
	if qty <= 0 || priceCents < 0 {
		return ErrInvalidLine
	}
	l, ok := o.lines[sku]
	if !ok {
		l.priceCents = priceCents
	}
	l.qty += qty
	o.lines[sku] = l
	return nil
}

// RemoveLine removes a SKU entirely. It must not leave the total negative.
func (o *Order) RemoveLine(sku string) error {
	if o.submitted {
		return ErrSubmitted
	}
	l, ok := o.lines[sku]
	if !ok {
		return ErrNoSuchLine
	}
	if o.Total()-int64(l.qty)*l.priceCents < 0 {
		return ErrNegativeTotal
	}
	delete(o.lines, sku)
	return nil
}

// ApplyDiscount sets the order's discount (replacing any earlier one).
func (o *Order) ApplyDiscount(cents int64) error {
	if o.submitted {
		return ErrSubmitted
	}
	if cents < 0 || cents > o.subtotal() {
		return ErrNegativeTotal
	}
	o.discountCents = cents
	return nil
}

// Submit freezes the order.
func (o *Order) Submit() error {
	if o.submitted {
		return ErrSubmitted
	}
	if len(o.lines) == 0 {
		return ErrEmpty
	}
	o.submitted = true
	return nil
}

func main() {
	o := NewOrder()
	fmt.Println(o.AddLine("book", 2, 1000), o.ApplyDiscount(500), o.Total())
}`,
      hints: [
        "Start every mutating method with `if o.submitted { return ErrSubmitted }`.",
        "For a new SKU, set the price; for an existing one, only add to `qty`. Remember to write the struct back into the map.",
        "In `RemoveLine`, compute what the total *would* be (`o.Total() - qty*price`) before deleting.",
        "`ApplyDiscount` replaces the discount, so compare against `o.subtotal()`, not `o.Total()`.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"errors"
	"testing"
)

func mustAdd(t *testing.T, o *Order, sku string, qty int, price int64) {
	t.Helper()
	if err := o.AddLine(sku, qty, price); err != nil {
		t.Fatalf("AddLine(%s, %d, %d): %v", sku, qty, price, err)
	}
}

func TestAddLineMergesAndTotals(t *testing.T) {
	o := NewOrder()
	mustAdd(t, o, "book", 1, 1000)
	mustAdd(t, o, "book", 2, 9999) // existing SKU keeps its price
	mustAdd(t, o, "pen", 3, 150)
	if got := o.Total(); got != 3450 {
		t.Fatalf("Total = %d, want 3450", got)
	}
}

func TestInvalidLines(t *testing.T) {
	o := NewOrder()
	for _, c := range []struct {
		qty   int
		price int64
	}{{0, 100}, {-1, 100}, {1, -5}} {
		if err := o.AddLine("x", c.qty, c.price); !errors.Is(err, ErrInvalidLine) {
			t.Errorf("AddLine(qty=%d, price=%d) = %v, want ErrInvalidLine", c.qty, c.price, err)
		}
	}
	if o.Total() != 0 {
		t.Fatalf("invalid lines changed the total to %d", o.Total())
	}
	if err := o.AddLine("free-sample", 1, 0); err != nil {
		t.Fatalf("a zero price is allowed: %v", err)
	}
}

func TestTotalNeverNegative(t *testing.T) {
	o := NewOrder()
	mustAdd(t, o, "book", 1, 1000)
	mustAdd(t, o, "pen", 1, 200)
	if err := o.ApplyDiscount(1300); !errors.Is(err, ErrNegativeTotal) {
		t.Fatalf("discount above subtotal: err = %v, want ErrNegativeTotal", err)
	}
	if err := o.ApplyDiscount(-1); !errors.Is(err, ErrNegativeTotal) {
		t.Fatalf("negative discount: err = %v, want ErrNegativeTotal", err)
	}
	if err := o.ApplyDiscount(900); err != nil {
		t.Fatalf("ApplyDiscount(900): %v", err)
	}
	if err := o.RemoveLine("book"); !errors.Is(err, ErrNegativeTotal) {
		t.Fatalf("removing the book would leave 200-900: err = %v, want ErrNegativeTotal", err)
	}
	if got := o.Total(); got != 300 {
		t.Fatalf("Total = %d, want 300 (rejected operations must not change state)", got)
	}
	if err := o.RemoveLine("pen"); err != nil {
		t.Fatalf("RemoveLine(pen): %v", err)
	}
	if err := o.RemoveLine("pen"); !errors.Is(err, ErrNoSuchLine) {
		t.Fatalf("second RemoveLine(pen): err = %v, want ErrNoSuchLine", err)
	}
	if got := o.Total(); got != 100 {
		t.Fatalf("Total = %d, want 100", got)
	}
}

func TestSubmitFreezesOrder(t *testing.T) {
	o := NewOrder()
	if err := o.Submit(); !errors.Is(err, ErrEmpty) {
		t.Fatalf("empty submit: err = %v, want ErrEmpty", err)
	}
	mustAdd(t, o, "book", 1, 1000)
	if err := o.Submit(); err != nil {
		t.Fatalf("Submit: %v", err)
	}
	checks := map[string]error{
		"AddLine":       o.AddLine("pen", 1, 100),
		"RemoveLine":    o.RemoveLine("book"),
		"ApplyDiscount": o.ApplyDiscount(100),
		"Submit again":  o.Submit(),
	}
	for name, err := range checks {
		if !errors.Is(err, ErrSubmitted) {
			t.Errorf("%s after submit: err = %v, want ErrSubmitted", name, err)
		}
	}
	if o.Total() != 1000 {
		t.Fatalf("submitted order changed: total %d", o.Total())
	}
}` },
      expectedOutputDescription: 'All tests pass: lines merge, invalid input is rejected, the total never goes negative, and a submitted order is frozen.',
    },
  ],
  realWorld: md(
    "- Eric Evans defined entities, value objects, aggregates and repositories in *Domain-Driven Design* (2003); the [DDD Reference](https://www.domainlanguage.com/ddd/reference/) is his free summary.\n- Vaughn Vernon's three-part essay *Effective Aggregate Design* ([part I on the DDD Community site](https://www.dddcommunity.org/library/vernon_2011/)) is the source of the \"small aggregates, reference by identity, eventual consistency between aggregates\" rules, with a worked example of an oversized aggregate causing concurrency failures.\n- Martin Fowler's bliki: [DDD_Aggregate](https://martinfowler.com/bliki/DDD_Aggregate.html), [ValueObject](https://martinfowler.com/bliki/ValueObject.html) and [EvansClassification](https://martinfowler.com/bliki/EvansClassification.html) (entities, values and services).\n- Optimistic locking with a version column is a general pattern supported by most ORMs and easy to hand-write in Go with `database/sql`: check `RowsAffected()` after a conditional `UPDATE`.",
  ),
  goConnection: {
    lessons: ['l2-structs', 'l2-structs-constructors', 'l2-methods-receivers', 'l2-receivers-choosing', 'l2-value-vs-pointer', 'l2-copy-safety', 'l2-exported-identifiers', 'l2-sentinel-errors', 'l5-repository', 'l5-transactions', 'l5-outbox', 'l7-ddd-tactical-go'],
    note: md(
      "Go maps onto tactical DDD directly. **Value objects** are small comparable structs with value receivers (`==` works when every field is comparable). **Aggregates** live in their own package with **unexported fields**, so the compiler enforces that only the root's methods can change them; constructors (`NewOrder`) establish the initial invariants. Be careful with slices and maps: returning `o.lines` hands out a reference to internal state, so return `slices.Clone(o.lines)` or an iterator. Repositories are interfaces taking and returning the root (`*Order`), and optimistic locking is a conditional `UPDATE` plus `RowsAffected()` in `database/sql`.",
    ),
  },
  summary: [
    'Entities have identity that survives change; value objects are immutable and equal by value.',
    'An aggregate is a consistency boundary with one root; only the root\'s methods change its state.',
    'Keep aggregates small, reference others by id, and change one aggregate per transaction.',
    'Rules between aggregates are eventually consistent, via domain events and idempotent handlers.',
    'Optimistic locking with a version number turns lost updates into explicit conflicts.',
    'Use aggregates where there are real invariants; plain CRUD does not need them.',
  ],
  furtherReading: [
    { title: 'DDD_Aggregate (Martin Fowler)', url: 'https://martinfowler.com/bliki/DDD_Aggregate.html', kind: 'blog' },
    { title: 'ValueObject (Martin Fowler)', url: 'https://martinfowler.com/bliki/ValueObject.html', kind: 'blog' },
    { title: 'Effective Aggregate Design, part I (Vaughn Vernon)', url: 'https://www.dddcommunity.org/library/vernon_2011/', kind: 'blog' },
    { title: 'Domain-Driven Design Reference (Eric Evans)', url: 'https://www.domainlanguage.com/ddd/reference/', kind: 'book' },
  ],
	thinking: {
		model: 'An aggregate is a cluster of objects with one front door (the root) and a promise: whatever happens through that door, the rules inside always hold. Draw the boundary around the smallest set of data that one rule needs to check in one transaction; everything outside it is reached by id and kept in step later.',
		questions: [
			'Which rule must always be true, immediately, not just eventually?',
			'What is the smallest set of data that rule needs to check?',
			'Can any code change the state without going through the root\'s methods (exported fields, direct SQL)?',
			'Does this operation try to change two aggregates in one transaction, and could the second one be updated by an event instead?',
			'What happens when two users change the same aggregate at once?',
		],
		approach: [
			'Write the invariants down, then draw the aggregate boundary around exactly the data each invariant touches.',
			'Model identity-bearing things as entities and descriptive things (money, address) as immutable value objects.',
			'Expose behaviour through root methods that check invariants; keep fields unexported in Go.',
			'Reference other aggregates by id, and propagate cross-aggregate rules with domain events and idempotent handlers.',
			'Store a version number and reject saves whose version has moved (optimistic concurrency).',
		],
		rulesOfThumb: [
			'Small aggregates: if loading one pulls in hundreds of rows, the boundary is too wide.',
			'One aggregate per transaction; a rule spanning two aggregates is a sign of either a wrong boundary or an eventual rule.',
			'In Go, unexported fields plus constructor and methods are what make an aggregate a real boundary.',
			'Plain CRUD data with no invariants does not need aggregates.',
		],
		misconceptions: [
			{ myth: 'An aggregate should contain everything related to the concept, so you have it all in one place.', reality: 'Large aggregates cause lock contention and slow loads; the boundary should be set by invariants, not by relationships.' },
		],
		models: ['invariants-first', 'boundaries-and-contracts', 'coordination-is-expensive'],
	},
}
