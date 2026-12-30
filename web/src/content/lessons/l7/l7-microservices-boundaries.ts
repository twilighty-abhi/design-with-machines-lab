import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l7a.ts'

export const lesson: Lesson = {
  id: 'l7-microservices-boundaries',
  moduleId: 'l7-m07-microservices',
  title: 'Drawing service boundaries',
  minutes: 14,
  glossary: ['sd-bounded-context', 'sd-distributed-monolith', 'sd-event-carried-state-transfer', 'sd-tolerant-reader', 'sd-microservices'],
  objectives: [
    'Draw service boundaries around bounded contexts and data ownership, not around tables or technical layers',
    'Recognize a distributed monolith: shared databases, chatty synchronous calls, lockstep deploys',
    'Treat messages and APIs between services as versioned contracts, and read them tolerantly in Go',
    'Keep a local, eventually consistent copy of another service\'s data from events, idempotently',
  ],
  skills: ['production', 'backend', 'distributed'],
  intro: md(
    "If you split a system into services along the wrong lines, you get all the costs of distribution and none of the independence. The classic failure is the **distributed monolith**: services that share a database, call each other synchronously for every request, and must be deployed together. It's harder to run than the monolith it replaced.",
    "Good boundaries follow **bounded contexts** (see [Bounded contexts and ubiquitous language](/lesson/l7-ddd-strategic)) and one rule above all: **each piece of data has exactly one owner**. Only the owning service writes it, and other services get it through the owner's API or its published events, never by reading its tables.",
    "The communication between services is then a **contract**: an API or event schema that evolves compatibly, like a Go module's exported API. This lesson shows what that looks like in Go: a consumer that keeps a local copy of another service's data from events, tolerating duplicates, reordering and new fields.",
  ),
  analogy: md(
    "Departments in a company each keep their own records. Sales doesn't walk into Accounting and edit the ledger; it sends an invoice, a document in an agreed format. If Accounting changes its filing system, Sales doesn't notice. When Sales needs today's prices, it keeps its own price list updated from Product's announcements, rather than phoning Product for every quote. That's data ownership, contracts and event-carried state.",
  ),
  visual: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Each service owns its data; orders keeps a local copy of prices from events',
        showValidation: false,
        design: {
          nodes: [
            { id: 'client', kind: 'client', label: 'Web / mobile', x: 80, y: 300 },
            { id: 'gw', kind: 'api-gateway', label: 'API gateway', x: 250, y: 300 },
            { id: 'catalog', kind: 'microservice', label: 'catalog (owns products, prices)', x: 480, y: 140, replicas: 2 },
            { id: 'catdb', kind: 'postgres', label: 'catalog DB', x: 780, y: 80 },
            { id: 'orders', kind: 'microservice', label: 'orders (owns orders, price copy)', x: 480, y: 460, replicas: 2 },
            { id: 'orddb', kind: 'postgres', label: 'orders DB', x: 780, y: 520 },
            { id: 'bus', kind: 'kafka', label: 'events: PriceChanged', x: 780, y: 300 },
          ],
          edges: [
            { id: 'e1', from: 'client', to: 'gw', protocol: 'https' },
            { id: 'e2', from: 'gw', to: 'catalog', protocol: 'http' },
            { id: 'e3', from: 'gw', to: 'orders', protocol: 'http' },
            { id: 'e4', from: 'catalog', to: 'catdb', protocol: 'sql' },
            { id: 'e5', from: 'catalog', to: 'bus', protocol: 'kafka', async: true, label: 'publish' },
            { id: 'e6', from: 'bus', to: 'orders', protocol: 'kafka', async: true, label: 'consume' },
            { id: 'e7', from: 'orders', to: 'orddb', protocol: 'sql' },
          ],
          flows: [
            {
              id: 'price', name: 'A price changes', steps: [
                { edge: 'e1', note: 'PUT /products/pen/price' },
                { edge: 'e2' },
                { edge: 'e4', note: 'catalog writes its own table (the source of truth)' },
                { edge: 'e5', note: 'publishes PriceChanged{sku, cents, version}' },
                { edge: 'e6', note: 'delivered at least once, possibly late or duplicated' },
                { edge: 'e7', note: 'orders updates its local copy if the version is newer' },
              ],
            },
            {
              id: 'order', name: 'Place an order (no call to catalog)', steps: [
                { edge: 'e1', note: 'POST /orders' },
                { edge: 'e3' },
                { edge: 'e7', note: 'price read from orders\' own copy; catalog may be down' },
                { edge: 'e7', reverse: true },
                { edge: 'e3', reverse: true },
                { edge: 'e1', reverse: true, note: '201 Created' },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "Play both flows. Catalog is the only writer of prices; orders never queries the catalog database. Placing an order needs no synchronous call to catalog at all, so a catalog outage doesn't stop orders. The price is *eventually* consistent: for a short time after a change, orders may quote the old price. Whether that's acceptable is a business decision, not a technical one.",
    ),
  },
  internals: md(
    "### Signs of a distributed monolith",
    "- Two services read or write the same tables. A schema change now needs a coordinated deploy, and neither service can enforce its invariants.\n- Most requests fan out into synchronous calls to several services (\"chatty\" boundaries). Availability multiplies down and latency adds up.\n- Services must be released in a specific order, or together.\n- A change to one business rule touches several services: the boundary cuts through a context instead of around it.",
    "### Contracts between services",
    "An API or event schema is a public API with the same rules as a Go module: add fields, never remove or repurpose them, version when you must break. On the reading side, be a **tolerant reader**. Go's `encoding/json` already helps: **documented behavior:** `json.Unmarshal` ignores object keys that don't match any struct field (unless you opt into `DisallowUnknownFields` on a `Decoder`), and leaves missing fields at their zero value. So a newer producer can add `currency` without breaking older consumers.",
    "### Event-carried state transfer",
    "Instead of calling catalog for every quote, orders consumes `PriceChanged` events and keeps its own copy. Messaging systems typically deliver **at least once** and don't guarantee global ordering, so the consumer must be:",
    "- **Idempotent**: remember processed event IDs (or make the update naturally idempotent) so redelivery has no effect.\n- **Order-aware**: carry a per-entity version (or timestamp from the owner) and ignore anything older than what you have.",
    fence(`func (p *PriceBook) Apply(ev PriceChanged) {
	if p.seen[ev.EventID] {             // duplicate delivery
		return
	}
	p.seen[ev.EventID] = true
	if cur, ok := p.prices[ev.SKU]; ok && ev.Version <= cur.version {
		return                          // stale: arrived after a newer one
	}
	p.prices[ev.SKU] = priceEntry{cents: ev.Cents, version: ev.Version}
}`),
    "In production the seen-set and the copy live in the consumer's database and are updated in the same transaction; publishing reliably on the producer side uses a transactional outbox ([Consistency and messaging](/lesson/l7-distributed-consistency)).",
  ),
  deepDive: md(
    "### Choosing a boundary",
    "Ask, for each candidate service: Which data does it own outright? Which business invariants can it enforce alone, without a synchronous call? Which team owns it? Can it be deployed without coordinating with anyone? If the answers are vague, the boundary is probably in the wrong place, or it should stay a module inside a monolith for now.",
    "### Shared libraries",
    "Sharing a Go module of *generated contract types* (protobuf messages, event structs) is fine; that's the published language. Sharing a module of *domain logic* across services recreates coupling: a change to it forces every service to upgrade and redeploy together.",
    "### Where this goes next",
    "The mechanics of calls between services (gRPC, timeouts, retries, circuit breakers) are later modules in this level; the architectural patterns (sync vs async, choreography vs orchestration) are in the system design track: [Synchronous and asynchronous communication](/lesson/b2-comm-sync-async).",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"encoding/json"
	"fmt"
)

// ---- the contract: catalog publishes this; consumers depend only on it ----

// PriceChanged (v1). Fields may be added; never removed or repurposed.
type PriceChanged struct {
	EventID string \`json:"event_id"\`
	SKU     string \`json:"sku"\`
	Cents   int64  \`json:"cents"\`
	Version int64  \`json:"version"\` // per SKU, increases with every change
}

// ---- orders service: owns a local, eventually consistent copy of prices ----

type priceEntry struct {
	cents   int64
	version int64
}

type PriceBook struct {
	prices map[string]priceEntry
	seen   map[string]bool
}

func NewPriceBook() *PriceBook {
	return &PriceBook{prices: map[string]priceEntry{}, seen: map[string]bool{}}
}

func (p *PriceBook) Handle(msg []byte) string {
	var ev PriceChanged
	if err := json.Unmarshal(msg, &ev); err != nil {
		return "bad message: " + err.Error()
	}
	if p.seen[ev.EventID] {
		return "duplicate " + ev.EventID
	}
	p.seen[ev.EventID] = true
	if cur, ok := p.prices[ev.SKU]; ok && ev.Version <= cur.version {
		return fmt.Sprintf("stale %s v%d", ev.SKU, ev.Version)
	}
	p.prices[ev.SKU] = priceEntry{cents: ev.Cents, version: ev.Version}
	return fmt.Sprintf("set %s=%d (v%d)", ev.SKU, ev.Cents, ev.Version)
}

func (p *PriceBook) Quote(sku string, qty int) (int64, bool) {
	e, ok := p.prices[sku]
	return e.cents * int64(qty), ok
}

func main() {
	book := NewPriceBook()
	deliveries := []string{
		\`{"event_id":"e1","sku":"pen","cents":250,"version":1}\`,
		\`{"event_id":"e3","sku":"pen","cents":300,"version":3}\`,
		\`{"event_id":"e2","sku":"pen","cents":275,"version":2}\`,
		\`{"event_id":"e3","sku":"pen","cents":300,"version":3}\`,
		\`{"event_id":"e4","sku":"pad","cents":1200,"version":1,"currency":"EUR"}\`,
		\`{"event_id":"e5","sku":\`,
	}
	for _, d := range deliveries {
		fmt.Println(book.Handle([]byte(d)))
	}
	fmt.Println(book.Quote("pen", 2))
	fmt.Println(book.Quote("ink", 1))
}`,
    expectedOutput: `set pen=250 (v1)
set pen=300 (v3)
stale pen v2
duplicate e3
set pad=1200 (v1)
bad message: unexpected end of JSON input
600 true
0 false`,
  },
  walkthrough: [
    { lines: [8, 16], text: "The **contract**. Catalog owns it and evolves it compatibly. The per-SKU `Version` comes from the owner, so consumers can order updates without trusting delivery order." },
    { lines: [18, 32], text: "Orders' **own copy** of the data it needs: just cents and version per SKU, plus the set of event IDs already processed. In production both live in the orders database." },
    { lines: [34, 48], text: "The consumer. Decode tolerantly, drop duplicates by event ID, drop stale versions, and only then update. Each check makes at-least-once, out-of-order delivery safe." },
    { lines: [50, 53], text: "Quotes are served from the local copy: no synchronous call to catalog, so catalog being down doesn't block ordering." },
    { lines: [55, 70], text: "Six deliveries: v1, then v3, then v2 arriving late (stale), e3 redelivered (duplicate), an event from a newer producer with an extra `currency` field (ignored by `encoding/json`), and a truncated message. Two pens cost 600 at v3." },
  ],
  mistakes: [
    {
      title: 'Reading another service\'s tables',
      wrong: `// in the orders service
row := db.QueryRow("SELECT cents FROM catalog.products WHERE sku = $1", sku)`,
      right: `// orders keeps its own copy, fed by catalog's PriceChanged events
cents, ok := priceBook.Quote(sku, 1)`,
      explanation: "Catalog can no longer change its schema, enforce its invariants, or move to another database without breaking orders. Shared tables are the defining feature of a distributed monolith. Consume the owner's API or events instead.",
    },
    {
      title: 'Assuming exactly-once, in-order delivery',
      wrong: `func (p *PriceBook) Apply(ev PriceChanged) {
	p.prices[ev.SKU] = ev.Cents // last delivery wins
}`,
      right: `func (p *PriceBook) Apply(ev PriceChanged) {
	if p.seen[ev.EventID] { return }
	p.seen[ev.EventID] = true
	if cur, ok := p.prices[ev.SKU]; ok && ev.Version <= cur.version { return }
	p.prices[ev.SKU] = priceEntry{ev.Cents, ev.Version}
}`,
      explanation: "With at-least-once delivery and no global ordering, \"last delivery wins\" lets an old price overwrite a new one. Make handlers idempotent and version-aware.",
    },
    {
      title: 'A strict reader that breaks on new fields',
      wrong: `dec := json.NewDecoder(r)
dec.DisallowUnknownFields() // fails when the producer adds "currency"`,
      right: `dec := json.NewDecoder(r) // unknown fields are ignored by default`,
      explanation: "Strictness is right for validating *client input* to your own API, but for consuming another team's events it turns every compatible producer change into an outage. Be tolerant of additions in what you consume.",
    },
    {
      title: 'Splitting by technical layer or entity',
      explanation: "A \"user service\", \"product service\" and \"order service\" that are just CRUD over one table each force every business operation (place an order: check stock, price, credit) to orchestrate several synchronous calls. Split by business capability (ordering, catalog management, fulfilment), each owning the data its rules need.",
    },
  ],
  bestPractices: [
    "Give every piece of data exactly one owning service; others use its API or events, never its tables.",
    "Draw boundaries around business capabilities whose invariants can be enforced without synchronous calls to others.",
    "Version contracts like Go module APIs: add fields, never remove or repurpose them.",
    "Consume tolerantly: ignore unknown fields, default missing ones.",
    "Make event handlers idempotent (event IDs) and order-aware (owner-assigned versions).",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'Which is the clearest sign of a distributed monolith?',
      options: [
        'Services communicate over gRPC',
        'Two services write to the same database tables and must be deployed together',
        'A service has three replicas',
        'Services publish events to Kafka',
      ],
      answer: 1,
      explanation: "Shared data and lockstep deploys mean the services aren't independent, so you pay distribution costs without the benefits.",
    },
    {
      kind: 'predict',
      prompt: 'A newer producer added a field. What does the older consumer print?',
      code: `package main

import (
	"encoding/json"
	"fmt"
)

type PriceChanged struct {
	SKU   string \`json:"sku"\`
	Cents int64  \`json:"cents"\`
	Note  string \`json:"note"\`
}

func main() {
	var ev PriceChanged
	err := json.Unmarshal([]byte(\`{"sku":"pen","cents":300,"currency":"EUR"}\`), &ev)
	fmt.Printf("%+v %v\\n", ev, err)
}`,
      answer: '{SKU:pen Cents:300 Note:} <nil>',
      explanation: "`json.Unmarshal` ignores the unknown `currency` key and leaves the missing `note` at its zero value. That tolerance is what lets producers add fields compatibly.",
    },
    {
      kind: 'findbug',
      prompt: 'Events are delivered at least once and may arrive out of order. Click the line that lets an old price overwrite a newer one.',
      code: `func (p *PriceBook) Apply(ev PriceChanged) {
	if p.seen[ev.EventID] {
		return
	}
	p.seen[ev.EventID] = true
	cur := p.prices[ev.SKU]
	if ev.Version < 0 {
		return
	}
	p.prices[ev.SKU] = priceEntry{cents: ev.Cents, version: ev.Version}
	_ = cur
}`,
      bugLines: [7],
      explanation: "The check compares against 0 instead of the current version, so a late v2 replaces v3. It should be `if ev.Version <= cur.version { return }` (for an existing entry).",
    },
    {
      kind: 'mcq',
      prompt: 'Orders keeps a local copy of prices from catalog events. What is the trade-off?',
      options: [
        'Orders now writes prices, so catalog is no longer the owner',
        'Orders stays available when catalog is down, but may briefly quote a stale price',
        'Prices are always strongly consistent',
        'Catalog must call orders synchronously on every price change',
      ],
      answer: 1,
      explanation: "Event-carried state transfer trades immediate consistency for availability and lower latency. Catalog still owns and writes prices.",
    },
  ],
  exercises: [
    {
      id: 'l7-microservices-boundaries-ex1',
      title: 'An idempotent, order-aware stock projection',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "The storefront service keeps its own projection of stock levels from the inventory service's `StockChanged` events. Delivery is at least once and per-SKU order is not guaranteed.",
        "Implement `(*Stock).Apply(ev StockChanged) bool`, returning whether the projection changed:",
        "- Ignore an event whose `EventID` was already applied (return false).\n- Ignore an event whose `Version` is not greater than the stored version for that SKU (return false), but still remember its ID.\n- Otherwise store `Available` and `Version` for the SKU and return true.",
        "Also implement `InStock(sku string) bool` (true when the projected `Available` is greater than 0; unknown SKUs are not in stock).",
      ),
      starter: `package main

import "fmt"

type StockChanged struct {
	EventID   string
	SKU       string
	Available int
	Version   int64
}

type level struct {
	available int
	version   int64
}

type Stock struct {
	levels map[string]level
	seen   map[string]bool
}

func NewStock() *Stock {
	return &Stock{levels: map[string]level{}, seen: map[string]bool{}}
}

// Apply updates the projection and reports whether it changed.
func (s *Stock) Apply(ev StockChanged) bool {
	// TODO: dedupe by EventID, ignore stale versions, then store
	return false
}

func (s *Stock) InStock(sku string) bool {
	// TODO
	return false
}

func main() {
	s := NewStock()
	fmt.Println(s.Apply(StockChanged{"e1", "pen", 3, 1}), s.InStock("pen"))
}`,
      solution: `package main

import "fmt"

type StockChanged struct {
	EventID   string
	SKU       string
	Available int
	Version   int64
}

type level struct {
	available int
	version   int64
}

type Stock struct {
	levels map[string]level
	seen   map[string]bool
}

func NewStock() *Stock {
	return &Stock{levels: map[string]level{}, seen: map[string]bool{}}
}

// Apply updates the projection and reports whether it changed.
func (s *Stock) Apply(ev StockChanged) bool {
	if s.seen[ev.EventID] {
		return false
	}
	s.seen[ev.EventID] = true
	if cur, ok := s.levels[ev.SKU]; ok && ev.Version <= cur.version {
		return false
	}
	s.levels[ev.SKU] = level{available: ev.Available, version: ev.Version}
	return true
}

func (s *Stock) InStock(sku string) bool {
	return s.levels[sku].available > 0
}

func main() {
	s := NewStock()
	fmt.Println(s.Apply(StockChanged{"e1", "pen", 3, 1}), s.InStock("pen"))
}`,
      hints: [
        "Check `s.seen[ev.EventID]` first, then mark it as seen before the version check, so a stale event redelivered later is also a duplicate.",
        "`if cur, ok := s.levels[ev.SKU]; ok && ev.Version <= cur.version` detects stale events; a SKU seen for the first time always applies.",
        "`InStock` can read the map directly: a missing SKU yields the zero `level`, whose `available` is 0.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import "testing"

func TestApplyInOrder(t *testing.T) {
	s := NewStock()
	if !s.Apply(StockChanged{"e1", "pen", 3, 1}) || !s.InStock("pen") {
		t.Fatal("first event should apply and make pen in stock")
	}
	if !s.Apply(StockChanged{"e2", "pen", 0, 2}) || s.InStock("pen") {
		t.Fatal("v2 with 0 available should apply and make pen out of stock")
	}
}

func TestDuplicatesAndStale(t *testing.T) {
	s := NewStock()
	s.Apply(StockChanged{"e1", "pen", 5, 1})
	if !s.Apply(StockChanged{"e3", "pen", 0, 3}) {
		t.Fatal("v3 should apply")
	}
	if s.Apply(StockChanged{"e2", "pen", 9, 2}) {
		t.Fatal("late v2 must be ignored")
	}
	if s.InStock("pen") {
		t.Fatal("stale v2 overwrote v3")
	}
	if s.Apply(StockChanged{"e3", "pen", 0, 3}) {
		t.Fatal("redelivered e3 must be ignored")
	}
	if s.Apply(StockChanged{"e2", "pen", 9, 2}) {
		t.Fatal("redelivered stale e2 must be ignored")
	}
	if s.levels["pen"].version != 3 {
		t.Fatalf("version = %d, want 3", s.levels["pen"].version)
	}
}

func TestSkusAreIndependent(t *testing.T) {
	s := NewStock()
	s.Apply(StockChanged{"a1", "pen", 1, 7})
	if !s.Apply(StockChanged{"b1", "pad", 4, 1}) {
		t.Fatal("versions are per SKU: pad v1 should apply after pen v7")
	}
	if !s.InStock("pad") || s.InStock("ink") {
		t.Fatal("InStock wrong for pad or unknown ink")
	}
}`,
      },
      expectedOutputDescription: 'All three tests pass.',
    },
  ],
  summary: [
    'Draw service boundaries around bounded contexts and data ownership; each piece of data has one writer.',
    'A distributed monolith shares tables, chats synchronously and deploys in lockstep: avoid it.',
    'APIs and events between services are contracts; evolve them additively and read them tolerantly.',
    'encoding/json ignores unknown fields and zero-fills missing ones, which supports compatible evolution.',
    'Local copies built from events must be idempotent and version-aware under at-least-once, unordered delivery.',
  ],
  furtherReading: [
    { title: 'Martin Fowler: What do you mean by "Event-Driven"?', url: 'https://martinfowler.com/articles/201701-event-driven.html', kind: 'blog', note: 'Event notification vs event-carried state transfer.' },
    { title: 'Martin Fowler: TolerantReader', url: 'https://martinfowler.com/bliki/TolerantReader.html', kind: 'blog' },
    { title: 'Pattern: Database per service', url: 'https://microservices.io/patterns/data/database-per-service.html', kind: 'blog', note: 'Chris Richardson\'s pattern catalog.' },
    { title: 'Package encoding/json: Unmarshal', url: 'https://pkg.go.dev/encoding/json#Unmarshal', kind: 'package' },
  ],
  thinking: {
    model:
      "Draw boundaries around data ownership: each piece of data has exactly one service that writes it, and everyone else learns about it through that owner's API or events. If two services must change together, read the same tables, or call each other on every request, the boundary is in the wrong place.",
    questions: [
      'Who is the single writer of this data?',
      'Would a change in one service force a lockstep deploy of another?',
      'How many synchronous cross-service calls does one user request make?',
      'Can the consumer tolerate duplicates, reordering and fields it does not know?',
      'Does this boundary match a bounded context, or a technical layer or table?',
    ],
    approach: [
      'List the data and give each entity a single owning service.',
      'Draw boundaries around the business capabilities that own that data.',
      'Define APIs and events as versioned contracts that evolve additively.',
      "Where a service needs another's data often, keep a local copy updated from events.",
      'Make that copy idempotent and version-aware: dedupe by event ID and apply only newer versions.',
    ],
    rulesOfThumb: [
      "Never read another service's database; use its API or consume its events.",
      'Change contracts by adding optional fields; never repurpose or remove a field in place.',
      'Read tolerantly: ignore unknown fields and default missing ones.',
      'If two services always deploy together, merge them or move the boundary.',
    ],
    misconceptions: [
      {
        myth: 'One service per entity or table gives clean boundaries.',
        reality: 'Entity services become chatty and tightly coupled; boundaries should follow capabilities and contexts.',
      },
      {
        myth: 'Events arrive exactly once and in order.',
        reality: 'Delivery is usually at-least-once and can be reordered, so consumers must dedupe and compare versions.',
      },
    ],
    models: ['boundaries-and-contracts', 'where-is-the-state', 'assume-it-happens-twice'],
  },
}
