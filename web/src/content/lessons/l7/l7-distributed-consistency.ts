import type { Lesson } from '../../../types/content.ts'
import { fence, go, list, md } from './md-l7b.ts'

export const lesson: Lesson = {
  id: 'l7-distributed-consistency',
  moduleId: 'l7-m08-distributed-systems',
  title: 'Consistency and messaging',
  minutes: 16,
  glossary: ['sd-outbox', 'sd-dual-write', 'sd-eventual-consistency', 'sd-inbox-pattern', 'sd-saga', 'sd-projection'],
  objectives: [
    'Distinguish strong, eventual and read-your-writes consistency and when each is acceptable',
    'Explain why message delivery is at-least-once in practice and what that requires of consumers',
    'Solve the dual-write problem with the transactional outbox pattern',
    'Write idempotent consumers that tolerate duplicates and out-of-order events',
  ],
  skills: ['distributed', 'backend', 'databases'],
  intro: md(
    "Once data lives in more than one service, a change can't be visible everywhere at the same instant without coordination that costs latency and availability. Most systems settle for **eventual consistency**: replicas and downstream services converge, but readers may briefly see old data.",
    "Messaging makes this practical and adds its own rule: brokers and relays deliver **at least once**. A message can arrive twice (a redelivery after a crash) or late (after a newer one). \"Exactly-once\" processing is something *you* build by making the effect idempotent, not something the network gives you. This lesson covers the two patterns Go services lean on: the **transactional outbox** on the producer side and the **idempotent consumer** on the other.",
  ),
  analogy: md(
    "A shop updates its till and then phones the warehouse to ship. If the phone call fails after the sale is rung up, the order is never shipped; if the shop phones first and the till crashes, the warehouse ships an unpaid order. The outbox is writing \"call warehouse about order A1\" on the same receipt as the sale, so both exist or neither does, and a clerk works through the unsent notes later. The warehouse keeps a list of order numbers it has already shipped, so a clerk who calls twice causes no harm.",
  ),
  visual: {
    spec: { kind: 'dist', props: { experiment: 'eventual-consistency' } },
    caption: md(
      "A simulated replicated store. Write to one node and watch the change propagate; read from a lagging replica in between and you get stale data. Partition the network and replicas diverge until it heals. Simulation, not a measurement of any specific database.",
    ),
  },
  internals: md(
    "### Consistency models, briefly",
    list(
      "**Linearizable (strong)**: every read sees the latest completed write, as if there were one copy. Needs coordination (consensus, a single leader); during a partition some requests must fail or wait.",
      "**Read-your-writes / session**: a client always sees its own writes. Often enough for UX, cheap to provide by routing a user to the primary after they write.",
      "**Eventual**: if writes stop, replicas converge. No bound on *when* unless you measure it. Most caches, search indexes and event-driven projections are here.",
    ),
    "Pick per use case: a bank balance check before withdrawal needs strong reads; a \"recently viewed\" list does not.",
    "### The dual-write problem",
    "A handler that does `db.Exec(insert order)` and then `broker.Publish(OrderPlaced)` has two independent writes. A crash, timeout or deploy between them leaves the database and the event stream disagreeing forever. Reversing the order only changes which inconsistency you get.",
    "### Transactional outbox",
    "Write the event into an `outbox` table **in the same database transaction** as the business change. A separate relay (a goroutine polling the table, or change-data-capture) publishes unsent rows and then marks them sent. The relay can crash between publish and mark, so it will republish: delivery is at-least-once by construction.",
    fence(`BEGIN;
INSERT INTO orders (id, status) VALUES ($1, 'placed');
INSERT INTO outbox (id, topic, payload) VALUES ($2, 'orders', $3);
COMMIT;`, 'sql'),
    "### Idempotent consumers",
    list(
      "**Dedup by event ID**: record processed IDs (ideally in the same transaction as the consumer's own state change) and skip repeats.",
      "**Version or sequence checks**: apply an update only if its version is newer than what you hold, which also handles out-of-order delivery.",
      "**Naturally idempotent operations**: `SET status = 'shipped'` is safe to repeat; `balance = balance + 10` is not.",
    ),
    "Ordering is usually guaranteed only per partition/key (for example per Kafka partition), never globally. Design consumers so that per-entity versions, not arrival order, decide what wins.",
  ),
  deepDive: md(
    "### Why not distributed transactions?",
    "Two-phase commit across a database and a broker exists (XA), but it blocks when the coordinator fails, couples the availability of both systems, and many brokers and cloud databases don't support it. The outbox needs only a local transaction, which every SQL database gives you.",
    "### Outbox relay in Go",
    "A typical relay is a goroutine with a `time.Ticker` that runs `SELECT ... FROM outbox WHERE sent_at IS NULL ORDER BY id LIMIT 100 FOR UPDATE SKIP LOCKED` (PostgreSQL), publishes each row, and sets `sent_at`. `SKIP LOCKED` lets several replicas run relays without double-publishing the same batch at the same time (they can still re-publish after a crash, which consumers tolerate). Delete or archive sent rows so the table stays small.",
    "### Sagas",
    "Multi-service workflows (reserve stock, charge card, ship) use a chain of local transactions plus compensating actions when a later step fails, each step communicating through outbox events. The System Design track covers sagas in depth.",
  ),
  example: {
    runnable: true,
    code: go`package main

import (
	"fmt"
	"sync"
)

type Event struct {
	ID      string // unique per event: the consumer's dedup key
	OrderID string
	Type    string
}

// DB stands in for one database: orders and the outbox commit together.
type DB struct {
	mu     sync.Mutex
	orders map[string]string
	outbox []Event
	sent   map[string]bool
}

func (db *DB) PlaceOrder(id string) {
	db.mu.Lock() // BEGIN
	defer db.mu.Unlock()
	db.orders[id] = "placed"
	db.outbox = append(db.outbox, Event{ID: "evt-" + id, OrderID: id, Type: "OrderPlaced"})
} // COMMIT: both rows or neither

// Relay publishes unsent outbox rows, then marks them sent.
// crashAfterPublish simulates dying between the two steps.
func (db *DB) Relay(publish func(Event), crashAfterPublish bool) {
	db.mu.Lock()
	defer db.mu.Unlock()
	for _, e := range db.outbox {
		if db.sent[e.ID] {
			continue
		}
		publish(e)
		if crashAfterPublish {
			fmt.Println("relay crashed before marking", e.ID, "sent")
			return
		}
		db.sent[e.ID] = true
	}
}

// Consumer is idempotent: it remembers processed event IDs.
type Consumer struct {
	seen    map[string]bool
	shipped []string
}

func (c *Consumer) Handle(e Event) {
	if c.seen[e.ID] {
		fmt.Println("duplicate", e.ID, "ignored")
		return
	}
	c.seen[e.ID] = true
	c.shipped = append(c.shipped, e.OrderID)
	fmt.Println("shipping", e.OrderID)
}

func main() {
	db := &DB{orders: map[string]string{}, sent: map[string]bool{}}
	c := &Consumer{seen: map[string]bool{}}

	db.PlaceOrder("A1")
	db.PlaceOrder("B2")

	db.Relay(c.Handle, true)  // delivers evt-A1, crashes
	db.Relay(c.Handle, false) // restart: redelivers evt-A1, then evt-B2
	db.Relay(c.Handle, false) // nothing left to send

	fmt.Println("shipped:", c.shipped)
}`,
    expectedOutput: `shipping A1
relay crashed before marking evt-A1 sent
duplicate evt-A1 ignored
shipping B2
shipped: [A1 B2]`,
  },
  walkthrough: [
    { lines: [14, 27], text: "The order row and its event are written under one lock, standing in for one database transaction: there is no moment where the order exists without its event." },
    { lines: [29, 45], text: "The relay publishes unsent events and *then* marks them sent. Those are two steps, so a crash between them is possible, which `crashAfterPublish` simulates." },
    { lines: [47, 61], text: "The consumer keeps the set of processed event IDs. A repeat is acknowledged and skipped instead of shipping twice." },
    { lines: [67, 68], text: "Two orders commit, each with its outbox row." },
    { lines: [70, 72], text: "First relay run publishes `evt-A1` and dies before recording it. The restarted relay publishes `evt-A1` again (the at-least-once duplicate) plus `evt-B2`. The third run finds nothing unsent." },
    { lines: [74, 74], text: "Despite the duplicate delivery, each order shipped exactly once: exactly-once *effect* built from at-least-once *delivery* plus idempotency." },
  ],
  mistakes: [
    {
      title: 'Dual write: commit, then publish',
      wrong: go`if _, err := tx.Exec("INSERT INTO orders ..."); err != nil {
	return err
}
if err := tx.Commit(); err != nil {
	return err
}
return broker.Publish(ctx, "orders", evt) // crash here = event lost forever`,
      right: go`if _, err := tx.Exec("INSERT INTO orders ..."); err != nil {
	return err
}
if _, err := tx.Exec("INSERT INTO outbox (id, topic, payload) VALUES ($1, $2, $3)", evt.ID, "orders", payload); err != nil {
	return err
}
return tx.Commit() // a relay publishes outbox rows afterwards`,
      explanation: "Any failure between commit and publish silently drops the event and downstream services never learn about the order. Writing the event in the same transaction makes it durable with the change.",
    },
    {
      title: 'Assuming exactly-once delivery',
      wrong: go`func (h *Handler) OnPaymentCaptured(e Event) error {
	return h.db.Exec("UPDATE wallets SET balance = balance + $1 WHERE id = $2", e.Amount, e.Wallet)
}`,
      right: go`func (h *Handler) OnPaymentCaptured(e Event) error {
	// one transaction: insert the event id (unique) and apply the effect
	return h.inTx(func(tx *sql.Tx) error {
		if _, err := tx.Exec("INSERT INTO processed_events (id) VALUES ($1)", e.ID); err != nil {
			return err // unique violation: already processed
		}
		_, err := tx.Exec("UPDATE wallets SET balance = balance + $1 WHERE id = $2", e.Amount, e.Wallet)
		return err
	})
}`,
      explanation: "A redelivered event credits the wallet twice. Recording the event ID under a unique constraint in the same transaction as the effect makes the handler idempotent. (Treat a unique-violation as \"already done\" and acknowledge the message.)",
    },
    {
      title: 'Letting arrival order decide the winner',
      explanation: "If `PriceChanged{v=3}` arrives before `PriceChanged{v=2}`, a consumer that blindly applies each event ends up with the older price. Carry a per-entity version (or a timestamp from a single source) and ignore updates that are not newer.",
    },
  ],
  bestPractices: [
    "Never write to a database and a broker as two independent steps; use an outbox (or CDC).",
    "Give every event a unique ID and a per-entity version.",
    "Make every consumer idempotent and tolerant of reordering; assume at-least-once.",
    "Decide the consistency each read needs; read from the primary only where staleness is unacceptable.",
    "Monitor outbox lag (oldest unsent row) and consumer lag as first-class metrics.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'Six deliveries arrive with at-least-once semantics. What does the deduplicating loop print?',
      code: go`package main

import "fmt"

func main() {
	deliveries := []string{"m1", "m2", "m1", "m3", "m2", "m1"}
	seen := map[string]bool{}
	total, applied := 0, 0
	for _, id := range deliveries {
		total++
		if seen[id] {
			continue
		}
		seen[id] = true
		applied++
	}
	fmt.Println(total, applied, len(seen))
}`,
      answer: '6 3 3',
      explanation: "All six deliveries are counted, but only the first sighting of `m1`, `m2` and `m3` is applied.",
    },
    {
      kind: 'mcq',
      prompt: 'An outbox relay publishes a row, then crashes before marking it sent. What happens next?',
      options: [
        'The event is lost',
        'The broker rejects the second publish',
        'After restart the relay publishes it again, so consumers see a duplicate',
        'The database transaction that created the row rolls back',
      ],
      answer: 2,
      explanation: "The relay only knows what it recorded. Republishing is how the outbox guarantees no event is lost; the cost is duplicates, which consumers absorb.",
    },
    {
      kind: 'mcq',
      prompt: 'Which operation is naturally idempotent?',
      options: [
        '`UPDATE accounts SET balance = balance - 10 WHERE id = 7`',
        '`INSERT INTO logs (msg) VALUES (\'x\')` with an auto-increment key',
        '`UPDATE orders SET status = \'shipped\' WHERE id = 42`',
        'Sending a confirmation email',
      ],
      answer: 2,
      explanation: "Setting a field to a fixed value has the same result however many times it runs. Increments, inserts with generated keys and side effects like email all repeat.",
    },
    {
      kind: 'findbug',
      prompt: 'This consumer tries to be idempotent but can still apply an event twice if the process crashes at the wrong moment. Click the line that should be inside the same transaction as the update.',
      code: go`func (c *Consumer) Handle(ctx context.Context, e Event) error {
	if c.alreadyProcessed(ctx, e.ID) {
		return nil
	}
	if err := c.applyUpdate(ctx, e); err != nil {
		return err
	}
	return c.markProcessed(ctx, e.ID)
}`,
      bugLines: [8],
      explanation: "If the process dies after `applyUpdate` commits but before `markProcessed`, the redelivered event is applied again. Record the ID and apply the effect atomically in one transaction.",
    },
  ],
  exercises: [
    {
      id: 'l7-distributed-consistency-ex1',
      title: 'An idempotent, order-tolerant projection',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "A service keeps a local projection of account balances from `Update` events that arrive **at least once** and **possibly out of order**.",
        "Complete `Apply` so it returns `true` and stores the balance only for a new event ID whose `Version` is newer than the stored version for that account. Duplicates (same `ID`) and stale updates (version less than or equal to the stored one) return `false` and change nothing.",
      ),
      starter: go`package main

import "fmt"

// Update is an event from the accounts service, delivered at least once
// and possibly out of order.
type Update struct {
	ID      string // unique event id
	Account string
	Version int // increases with every change to the account
	Balance int
}

type Projection struct {
	seen    map[string]bool
	version map[string]int
	balance map[string]int
}

func NewProjection() *Projection {
	return &Projection{seen: map[string]bool{}, version: map[string]int{}, balance: map[string]int{}}
}

// Apply reports whether u changed the projection. Duplicate event IDs and
// stale updates (Version not newer than what is stored) are ignored.
func (p *Projection) Apply(u Update) bool {
	// TODO: ignore duplicate IDs and stale versions.
	p.balance[u.Account] = u.Balance
	return true
}

func (p *Projection) Balance(account string) int { return p.balance[account] }

func main() {
	p := NewProjection()
	for _, u := range []Update{
		{"e1", "acc", 1, 100},
		{"e3", "acc", 3, 250},
		{"e2", "acc", 2, 180}, // late
		{"e3", "acc", 3, 250}, // duplicate
	} {
		fmt.Println(u.ID, p.Apply(u), p.Balance("acc"))
	}
}`,
      solution: go`package main

import "fmt"

// Update is an event from the accounts service, delivered at least once
// and possibly out of order.
type Update struct {
	ID      string // unique event id
	Account string
	Version int // increases with every change to the account
	Balance int
}

type Projection struct {
	seen    map[string]bool
	version map[string]int
	balance map[string]int
}

func NewProjection() *Projection {
	return &Projection{seen: map[string]bool{}, version: map[string]int{}, balance: map[string]int{}}
}

// Apply reports whether u changed the projection. Duplicate event IDs and
// stale updates (Version not newer than what is stored) are ignored.
func (p *Projection) Apply(u Update) bool {
	if p.seen[u.ID] {
		return false
	}
	p.seen[u.ID] = true
	if u.Version <= p.version[u.Account] {
		return false
	}
	p.version[u.Account] = u.Version
	p.balance[u.Account] = u.Balance
	return true
}

func (p *Projection) Balance(account string) int { return p.balance[account] }

func main() {
	p := NewProjection()
	for _, u := range []Update{
		{"e1", "acc", 1, 100},
		{"e3", "acc", 3, 250},
		{"e2", "acc", 2, 180}, // late
		{"e3", "acc", 3, 250}, // duplicate
	} {
		fmt.Println(u.ID, p.Apply(u), p.Balance("acc"))
	}
}`,
      hints: [
        "Check `p.seen[u.ID]` first and record the ID once you've looked at it.",
        "A missing key in `p.version` reads as 0, so the first update with version 1 counts as newer.",
        "Compare with `<=`: an update with the same version but a different ID is not newer.",
      ],
      check: { type: 'test', testCode: go`package main

import "testing"

func TestProjection(t *testing.T) {
	p := NewProjection()
	steps := []struct {
		u    Update
		want bool
		bal  int
	}{
		{Update{"e1", "acc", 1, 100}, true, 100},
		{Update{"e1", "acc", 1, 100}, false, 100}, // redelivery
		{Update{"e3", "acc", 3, 250}, true, 250},  // e2 not yet arrived: fine
		{Update{"e2", "acc", 2, 180}, false, 250}, // late, stale
		{Update{"e4", "acc", 3, 999}, false, 250}, // same version, different id: not newer
		{Update{"e5", "acc", 4, 300}, true, 300},
		{Update{"x1", "other", 1, 7}, true, 300},
	}
	for i, s := range steps {
		if got := p.Apply(s.u); got != s.want {
			t.Fatalf("step %d Apply(%+v) = %v, want %v", i, s.u, got, s.want)
		}
		if got := p.Balance("acc"); got != s.bal {
			t.Fatalf("step %d Balance(acc) = %d, want %d", i, got, s.bal)
		}
	}
	if got := p.Balance("other"); got != 7 {
		t.Fatalf("Balance(other) = %d, want 7 (accounts are independent)", got)
	}
}` },
      expectedOutputDescription: '`TestProjection` passes.',
    },
  ],
  summary: [
    'Across services you usually get eventual consistency; choose stronger guarantees only where needed.',
    'Delivery is at-least-once in practice; exactly-once effects come from idempotent consumers.',
    'The transactional outbox removes the dual-write problem with one local transaction.',
    'Dedup by event ID and resolve conflicts by per-entity version, not arrival order.',
  ],
  furtherReading: [
    { title: 'microservices.io: Transactional outbox', url: 'https://microservices.io/patterns/data/transactional-outbox.html', kind: 'tutorial' },
    { title: 'Jepsen: Consistency models', url: 'https://jepsen.io/consistency', kind: 'official', note: 'A map of consistency models and what each guarantees.' },
    { title: 'Stripe: Designing robust and predictable APIs with idempotency', url: 'https://stripe.com/blog/idempotency', kind: 'blog' },
  ],
  thinking: {
    model:
      'Across services there is no shared "now": each copy of the data catches up on its own schedule, and messages can arrive twice or late. Design for that by writing the change and its message in one local transaction (the outbox) and by making every consumer able to say "seen this already" (dedupe) and "this is older" (versions).',
    questions: [
      'Which reads truly need the latest value, and which can be a few seconds stale?',
      'Does any code commit to the database and then publish separately, a dual write?',
      'What happens if this message is delivered twice?',
      'What happens if an older event arrives after a newer one?',
      'Must users read their own writes immediately after making them?',
    ],
    approach: [
      'Label each read as needing strong, read-your-writes or eventual consistency.',
      'Replace commit-then-publish with an outbox row written in the same transaction, plus a relay that publishes it.',
      'Give every event a unique ID and a per-entity version.',
      'In consumers, record processed IDs in the same transaction as the effect and skip repeats.',
      'Apply an update only when its version is newer than the one you hold.',
    ],
    rulesOfThumb: [
      'Assume at-least-once delivery from every broker and relay.',
      'Exactly-once effects come from idempotent consumers, not from the transport.',
      'Order by entity version, never by arrival time or wall clock.',
      'Pay for strong consistency only where a stale read costs real money or trust.',
    ],
    misconceptions: [
      {
        myth: 'If the broker offers exactly-once, consumers do not need dedupe.',
        reality: "Broker guarantees end at the broker; side effects in your own database still need idempotency.",
      },
      {
        myth: 'Eventual consistency means data may stay wrong forever.',
        reality: 'It means copies converge once updates stop; the design question is how stale, and for how long.',
      },
    ],
    models: ['assume-it-happens-twice', 'clocks-lie', 'coordination-is-expensive'],
  },
}
