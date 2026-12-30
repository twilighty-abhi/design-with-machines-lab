import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l5c.ts'

export const lesson: Lesson = {
  id: 'l5-outbox',
  moduleId: 'l5-m24-message-queues',
  title: 'The transactional outbox',
  minutes: 12,
  glossary: ['sd-outbox', 'sd-dual-write', 'sd-inbox-pattern', 'sd-cdc', 'sql-tx', 'sd-at-least-once'],
  objectives: [
    'Explain why "write to the database, then publish to the broker" (a dual write) loses or invents events',
    'Store events in an outbox table in the same transaction as the business data',
    'Write a relay that publishes outbox rows in order and marks them only after the broker accepts them',
    'Accept that the outbox is at-least-once and pair it with idempotent consumers',
  ],
  skills: ['backend', 'distributed', 'databases'],
  intro: md(
    "A service that places an order must do two things: save the order and tell other services (\"order.placed\"). The obvious code is a **dual write**: commit to Postgres, then publish to the broker. Those are two systems with no shared transaction. If the process crashes or the broker is down between the two, the order exists but nobody hears about it. Publish first instead, and a failed commit announces an order that does not exist.",
    "The **transactional outbox** removes the second write from the request. The handler inserts the event into an `outbox` table **in the same database transaction** as the order, so both commit or neither does. A separate **relay** reads unpublished outbox rows and publishes them, retrying until the broker accepts each one. The database becomes the single source of truth for both the data and the events about it.",
  ),
  analogy: md(
    "Instead of mailing a letter on your way home from the bank (and sometimes forgetting), the bank clerk puts the letter in the outgoing-mail tray as part of the same transaction that updates your account. A mail clerk empties the tray all day, ticking off each letter once the post office has taken it. If the post office is closed, the letters wait in the tray. Occasionally a letter is handed over twice, because the clerk was interrupted before ticking it off.",
  ),
  visual: {
    spec: { kind: 'db', props: { scenario: 'transaction' } },
    caption: md(
      "Step through a transaction: `BEGIN`, statements, then `COMMIT` or `ROLLBACK`. Picture the two statements as `INSERT INTO orders` and `INSERT INTO outbox`: on commit both rows become visible together, and a rollback discards both. That atomicity is the whole trick of the outbox. This is a **conceptual simulation** of `database/sql`, not a real database.",
    ),
  },
  internals: md(
    "### The write path",
    fence(`func (s *Store) PlaceOrder(ctx context.Context, o Order) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback() // no-op after a successful Commit

	if _, err := tx.ExecContext(ctx,
		"INSERT INTO orders (id, customer_id, total_cents) VALUES ($1, $2, $3)",
		o.ID, o.CustomerID, o.TotalCents); err != nil {
		return err
	}
	payload, err := json.Marshal(OrderPlaced{OrderID: o.ID, TotalCents: o.TotalCents})
	if err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx,
		"INSERT INTO outbox (topic, payload) VALUES ($1, $2)",
		"order.placed", payload); err != nil {
		return err
	}
	return tx.Commit()
}`),
    "### The relay",
    "The relay is a background loop (a goroutine in the same service, or a separate process) that repeatedly runs:",
    fence(`SELECT id, topic, payload FROM outbox
WHERE published_at IS NULL
ORDER BY id
LIMIT 100;
-- for each row, after the broker confirms:
UPDATE outbox SET published_at = now() WHERE id = $1;`, 'sql'),
    "It must mark a row **only after** the broker confirms it, and should stop at the first failure so events keep their order. With several relay instances, add `FOR UPDATE SKIP LOCKED` inside a transaction (as with job queues), or run a single leader to preserve global order. One subtlety: a `bigserial` ID is assigned when the row is inserted, not when its transaction commits, so a slow transaction can commit row 10 after the relay has already published row 11. Nothing is lost (row 10 is still unpublished and goes out on the next pass), but strict ordering across concurrent writers is not guaranteed by `ORDER BY id`. If consumers need order, rely on it per entity (for example a per-order version number they check), or use log-based CDC, which reads changes in commit order.",
    "### Delivery semantics",
    "The relay can publish a row and crash before the `UPDATE`. On restart it publishes that row again. The outbox is therefore **at-least-once**: give each event a stable ID (the outbox row ID or a UUID in the payload) and make consumers idempotent, exactly as in the previous lesson. Publish with that ID as the broker's deduplication key where supported (JetStream `WithMsgID`, Kafka idempotent producers) to shrink the duplicate window further.",
    "### Housekeeping",
    "Delete or archive published rows on a schedule so the table stays small, index `WHERE published_at IS NULL` (a partial index), and alert when the oldest unpublished row gets old: that is your end-to-end event lag.",
  ),
  deepDive: md(
    "### Change data capture instead of polling",
    "Instead of a polling relay, a CDC tool (Debezium is the best known) can read the database's write-ahead log and stream outbox inserts to Kafka. That gives lower latency and no polling queries, at the cost of operating another component. The table and the guarantees are the same.",
    "### The inbox pattern",
    "The consumer-side mirror is an **inbox**: the consumer inserts each message ID into a `processed_messages` table in the same transaction as its own state change. Outbox on the producer plus inbox on the consumer gives end-to-end exactly-once *effects* over an at-least-once pipe.",
    "### Why not a distributed transaction?",
    "Two-phase commit across the database and the broker would make the dual write atomic, but few brokers support it, it couples availability of both systems, and it is slow. The outbox reaches the same outcome with one local transaction and retries.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"errors"
	"fmt"
)

type Event struct {
	ID        int
	Topic     string
	Payload   string
	Published bool
}

// DB is a toy database with two tables: orders and outbox.
type DB struct {
	orders map[string]int
	outbox []Event
}

// Tx buffers writes; Commit applies them all together, like a real transaction.
type Tx struct {
	db     *DB
	orders map[string]int
	events []Event
}

func (db *DB) Begin() *Tx { return &Tx{db: db, orders: map[string]int{}} }

func (tx *Tx) InsertOrder(id string, total int) { tx.orders[id] = total }

func (tx *Tx) InsertOutbox(topic, payload string) {
	tx.events = append(tx.events, Event{Topic: topic, Payload: payload})
}

func (tx *Tx) Commit() {
	for id, total := range tx.orders {
		tx.db.orders[id] = total
	}
	for _, e := range tx.events {
		e.ID = len(tx.db.outbox) + 1
		tx.db.outbox = append(tx.db.outbox, e)
	}
}

// PlaceOrder writes the order and its event in ONE transaction.
func PlaceOrder(db *DB, id string, total int) error {
	tx := db.Begin()
	tx.InsertOrder(id, total)
	tx.InsertOutbox("order.placed", id)
	if total <= 0 {
		return errors.New("invalid total") // rollback: neither row exists
	}
	tx.Commit()
	return nil
}

type Broker struct {
	down bool
	got  []string
}

func (b *Broker) Publish(topic, payload string) error {
	if b.down {
		return errors.New("broker unavailable")
	}
	b.got = append(b.got, topic+":"+payload)
	return nil
}

// Relay publishes unpublished outbox rows in order and marks each one
// only after the broker accepted it.
func Relay(db *DB, b *Broker) (int, error) {
	n := 0
	for i := range db.outbox {
		e := &db.outbox[i]
		if e.Published {
			continue
		}
		if err := b.Publish(e.Topic, e.Payload); err != nil {
			return n, err
		}
		e.Published = true
		n++
	}
	return n, nil
}

func main() {
	db := &DB{orders: map[string]int{}}
	fmt.Println(PlaceOrder(db, "o-1", 30))
	fmt.Println(PlaceOrder(db, "o-2", 0))
	fmt.Println(PlaceOrder(db, "o-3", 12))
	fmt.Println("orders:", len(db.orders), "outbox rows:", len(db.outbox))

	b := &Broker{down: true}
	fmt.Println(Relay(db, b))
	b.down = false
	fmt.Println(Relay(db, b))
	fmt.Println(Relay(db, b))
	fmt.Println("broker received:", b.got)
}`,
    expectedOutput: `<nil>
invalid total
<nil>
orders: 2 outbox rows: 2
0 broker unavailable
2 <nil>
0 <nil>
broker received: [order.placed:o-1 order.placed:o-3]`,
  },
  walkthrough: [
    { lines: [15, 44], text: "A toy database whose transaction buffers writes to both tables; `Commit` applies them together. A real `*sql.Tx` gives the same all-or-nothing guarantee." },
    { lines: [46, 56], text: "`PlaceOrder` inserts the order **and** its `order.placed` event in the same transaction. When validation fails it returns before `Commit`, so neither the order nor the event exists. There is no broker call in the request path at all." },
    { lines: [58, 69], text: "The broker can be down. With a dual write, this is where events would be lost; with the outbox, the request already succeeded and the event is safe in the table." },
    { lines: [71, 87], text: "The relay walks unpublished rows in ID order, marks each **after** a successful publish, and stops at the first error so a later event never overtakes an earlier one." },
    { lines: [90, 94], text: "`o-2` was rejected and rolled back, so only two orders and two outbox rows exist." },
    { lines: [96, 101], text: "While the broker is down the relay publishes nothing and returns the error. Once it recovers, the next run delivers both events in order, and a further run finds nothing left to do." },
  ],
  mistakes: [
    {
      title: 'Dual write: commit, then publish',
      wrong: `if err := tx.Commit(); err != nil {
	return err
}
return broker.Publish(ctx, "order.placed", payload) // crash or outage here = lost event`,
      right: `// inside the transaction:
tx.ExecContext(ctx, "INSERT INTO outbox (topic, payload) VALUES ($1, $2)", "order.placed", payload)
return tx.Commit() // the relay publishes it later`,
      explanation: "The database and the broker cannot commit atomically together. Any failure between the two calls leaves them disagreeing: an order nobody hears about, or (if you publish first) an event about an order that was rolled back.",
    },
    {
      title: 'Marking the row before publishing',
      wrong: `db.Exec("UPDATE outbox SET published_at = now() WHERE id = $1", e.ID)
broker.Publish(ctx, e.Topic, e.Payload) // fails: event is now lost forever`,
      right: `if err := broker.Publish(ctx, e.Topic, e.Payload); err != nil {
	return err // row stays unpublished; retried next tick
}
db.Exec("UPDATE outbox SET published_at = now() WHERE id = $1", e.ID)`,
      explanation: "Marking first is at-most-once: a publish failure drops the event. Mark after the broker confirms; the worst case becomes a duplicate, which idempotent consumers absorb.",
    },
    {
      title: 'Skipping past a failed event',
      wrong: `for _, e := range pending {
	if err := broker.Publish(ctx, e.Topic, e.Payload); err != nil {
		log.Print(err)
		continue // order.cancelled may now arrive before order.placed
	}
	markPublished(e.ID)
}`,
      right: `for _, e := range pending {
	if err := broker.Publish(ctx, e.Topic, e.Payload); err != nil {
		return err // retry from this event next time
	}
	if err := markPublished(e.ID); err != nil {
		return err
	}
}`,
      explanation: "Consumers usually assume events about one entity arrive in order. Continuing after a failure publishes later events first. Stop and retry from the failed row.",
    },
  ],
  bestPractices: [
    "Insert the event into the outbox in the same transaction as the state change; never call the broker inside the request's transaction.",
    "Relay in ID order, mark rows only after the broker confirms, and stop at the first failure.",
    "Give every event a stable ID and make consumers idempotent; the outbox is at-least-once.",
    "Monitor the age of the oldest unpublished row, and prune published rows regularly.",
    "Use a partial index on unpublished rows so the relay's query stays fast as the table grows.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'A handler commits the order, then calls `broker.Publish`, and the pod is killed between the two. What is the state afterwards?',
      options: [
        'Neither the order nor the event exists',
        'The order exists, but no event was ever published',
        'The broker retries the publish automatically',
        'The database rolls back the order because the publish did not happen',
      ],
      answer: 1,
      explanation: "The commit is durable and the publish never happened. This is the dual-write problem the outbox solves.",
    },
    {
      kind: 'mcq',
      prompt: 'With an outbox relay that marks rows after publishing, which failure can still happen?',
      options: [
        'An event is lost',
        'An event is published for an order that was rolled back',
        'An event is published twice',
        'Two events swap order even though the relay stops at failures',
      ],
      answer: 2,
      explanation: "The relay can crash after the broker accepted the event but before the `UPDATE`. It republishes on restart. Loss and phantom events are ruled out by the single transaction.",
    },
    {
      kind: 'predict',
      prompt: 'A relay publishes pending events in order and stops at the first failure. The broker rejects event 3 on the first run only. What is printed?',
      code: `package main

import "fmt"

func main() {
	pending := []int{1, 2, 3, 4}
	failOnce := map[int]bool{3: true}
	var published []int
	for run := 1; run <= 2; run++ {
		for len(pending) > 0 {
			e := pending[0]
			if failOnce[e] {
				delete(failOnce, e)
				break
			}
			published = append(published, e)
			pending = pending[1:]
		}
		fmt.Println("run", run, published)
	}
}`,
      answer: `run 1 [1 2]
run 2 [1 2 3 4]`,
      explanation: "Run 1 stops at event 3 without marking it, so nothing after it is published. Run 2 resumes at 3 and preserves the order.",
    },
    {
      kind: 'findbug',
      prompt: 'This relay can lose events. Click the line that causes it.',
      code: `func relay(ctx context.Context, db *sql.DB, b Broker) error {
	rows, err := pending(ctx, db)
	if err != nil {
		return err
	}
	for _, e := range rows {
		if err := markPublished(ctx, db, e.ID); err != nil {
			return err
		}
		if err := b.Publish(ctx, e); err != nil {
			return err
		}
	}
	return nil
}`,
      bugLines: [7],
      explanation: "The row is marked published before the broker has accepted it. If `Publish` fails, the event is never retried. Publish first, then mark.",
    },
  ],
  exercises: [
    {
      id: 'l5-outbox-ex1',
      title: 'An outbox relay',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement `RelayOnce(s, p, limit)`, one pass of an outbox relay:",
        "1. Fetch up to `limit` pending events with `s.Pending(limit)` (oldest first).\n2. For each event: `p.Publish(e)`, **then** `s.MarkPublished(e.ID)`.\n3. On the first error from either call, stop and return the number of events marked so far plus the error. Never mark an event the broker rejected, and never skip past it.\n4. Return the count and `nil` when the batch is done.",
        "The starter marks before publishing and ignores errors; the tests catch both.",
      ),
      starter: `package main

import (
	"errors"
	"fmt"
	"slices"
)

type Event struct {
	ID      int
	Payload string
}

// Store is the outbox table.
type Store interface {
	// Pending returns up to limit unpublished events, oldest first.
	Pending(limit int) ([]Event, error)
	// MarkPublished records that the event reached the broker.
	MarkPublished(id int) error
}

type Publisher interface {
	Publish(e Event) error
}

// RelayOnce publishes one batch of pending events in order. It marks an event
// only after Publish succeeds and stops at the first error, so a failed event
// is retried (in order) on the next run. It returns how many events it marked.
func RelayOnce(s Store, p Publisher, limit int) (int, error) {
	events, err := s.Pending(limit)
	if err != nil {
		return 0, err
	}
	n := 0
	for _, e := range events {
		// TODO: publish e, then mark it; stop at the first error.
		s.MarkPublished(e.ID)
		p.Publish(e)
		n++
	}
	return n, nil
}

type memStore struct{ rows []Event }

func (m *memStore) Pending(limit int) ([]Event, error) {
	return slices.Clone(m.rows[:min(limit, len(m.rows))]), nil
}

func (m *memStore) MarkPublished(id int) error {
	for i, e := range m.rows {
		if e.ID == id {
			m.rows = append(m.rows[:i], m.rows[i+1:]...)
			return nil
		}
	}
	return errors.New("no such event")
}

type printer struct{}

func (printer) Publish(e Event) error {
	fmt.Println("published", e.ID, e.Payload)
	return nil
}

func main() {
	s := &memStore{rows: []Event{{1, "a"}, {2, "b"}, {3, "c"}}}
	fmt.Println(RelayOnce(s, printer{}, 2))
	fmt.Println(RelayOnce(s, printer{}, 2))
}`,
      solution: `package main

import (
	"errors"
	"fmt"
	"slices"
)

type Event struct {
	ID      int
	Payload string
}

// Store is the outbox table.
type Store interface {
	// Pending returns up to limit unpublished events, oldest first.
	Pending(limit int) ([]Event, error)
	// MarkPublished records that the event reached the broker.
	MarkPublished(id int) error
}

type Publisher interface {
	Publish(e Event) error
}

// RelayOnce publishes one batch of pending events in order. It marks an event
// only after Publish succeeds and stops at the first error, so a failed event
// is retried (in order) on the next run. It returns how many events it marked.
func RelayOnce(s Store, p Publisher, limit int) (int, error) {
	events, err := s.Pending(limit)
	if err != nil {
		return 0, err
	}
	n := 0
	for _, e := range events {
		if err := p.Publish(e); err != nil {
			return n, fmt.Errorf("publish event %d: %w", e.ID, err)
		}
		if err := s.MarkPublished(e.ID); err != nil {
			// The broker has it but we could not record that: it will be
			// published again next time (at-least-once).
			return n, fmt.Errorf("mark event %d: %w", e.ID, err)
		}
		n++
	}
	return n, nil
}

type memStore struct{ rows []Event }

func (m *memStore) Pending(limit int) ([]Event, error) {
	return slices.Clone(m.rows[:min(limit, len(m.rows))]), nil
}

func (m *memStore) MarkPublished(id int) error {
	for i, e := range m.rows {
		if e.ID == id {
			m.rows = append(m.rows[:i], m.rows[i+1:]...)
			return nil
		}
	}
	return errors.New("no such event")
}

type printer struct{}

func (printer) Publish(e Event) error {
	fmt.Println("published", e.ID, e.Payload)
	return nil
}

func main() {
	s := &memStore{rows: []Event{{1, "a"}, {2, "b"}, {3, "c"}}}
	fmt.Println(RelayOnce(s, printer{}, 2))
	fmt.Println(RelayOnce(s, printer{}, 2))
}`,
      hints: [
        "Swap the order: publish first, and only then mark.",
        "Check both errors and `return n, err` immediately; `n` counts only events that were marked.",
        "Wrapping with `fmt.Errorf(\"publish event %d: %w\", e.ID, err)` keeps the cause inspectable with `errors.Is`.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"errors"
	"slices"
	"testing"
)

type fakeStore struct {
	rows     []Event // pending, oldest first
	marked   []int
	markFail map[int]bool
	limits   []int
}

func (f *fakeStore) Pending(limit int) ([]Event, error) {
	f.limits = append(f.limits, limit)
	var out []Event
	for _, e := range f.rows {
		if !slices.Contains(f.marked, e.ID) && len(out) < limit {
			out = append(out, e)
		}
	}
	return out, nil
}

func (f *fakeStore) MarkPublished(id int) error {
	if f.markFail[id] {
		return errors.New("db timeout")
	}
	f.marked = append(f.marked, id)
	return nil
}

type fakeBroker struct {
	got    []int
	failOn map[int]bool
}

func (b *fakeBroker) Publish(e Event) error {
	if b.failOn[e.ID] {
		return errors.New("broker unavailable")
	}
	b.got = append(b.got, e.ID)
	return nil
}

func events(ids ...int) []Event {
	var out []Event
	for _, id := range ids {
		out = append(out, Event{ID: id})
	}
	return out
}

func TestPublishesBatchInOrder(t *testing.T) {
	s := &fakeStore{rows: events(1, 2, 3, 4, 5)}
	b := &fakeBroker{}
	n, err := RelayOnce(s, b, 3)
	if err != nil || n != 3 {
		t.Fatalf("RelayOnce = %d, %v; want 3, nil", n, err)
	}
	if !slices.Equal(s.limits, []int{3}) {
		t.Fatalf("Pending called with %v, want [3]", s.limits)
	}
	if !slices.Equal(b.got, []int{1, 2, 3}) || !slices.Equal(s.marked, []int{1, 2, 3}) {
		t.Fatalf("published %v, marked %v; want [1 2 3] for both", b.got, s.marked)
	}
}

func TestStopsAtFirstPublishFailure(t *testing.T) {
	s := &fakeStore{rows: events(1, 2, 3)}
	b := &fakeBroker{failOn: map[int]bool{2: true}}
	n, err := RelayOnce(s, b, 10)
	if err == nil || n != 1 {
		t.Fatalf("RelayOnce = %d, %v; want 1 and an error", n, err)
	}
	if !slices.Equal(b.got, []int{1}) {
		t.Fatalf("published %v; must not skip past the failed event 2 (order!)", b.got)
	}
	if !slices.Equal(s.marked, []int{1}) {
		t.Fatalf("marked %v, want [1]: never mark an event the broker rejected", s.marked)
	}
	// Broker recovers: the next run resumes at event 2.
	b.failOn = nil
	if n, err := RelayOnce(s, b, 10); err != nil || n != 2 {
		t.Fatalf("second RelayOnce = %d, %v; want 2, nil", n, err)
	}
	if !slices.Equal(b.got, []int{1, 2, 3}) {
		t.Fatalf("published %v, want [1 2 3]", b.got)
	}
}

func TestMarkFailureMeansRepublish(t *testing.T) {
	s := &fakeStore{rows: events(1, 2), markFail: map[int]bool{1: true}}
	b := &fakeBroker{}
	if _, err := RelayOnce(s, b, 10); err == nil {
		t.Fatal("want the MarkPublished error to be returned")
	}
	s.markFail = nil
	if _, err := RelayOnce(s, b, 10); err != nil {
		t.Fatal(err)
	}
	if !slices.Equal(b.got, []int{1, 1, 2}) {
		t.Fatalf("published %v, want [1 1 2]: event 1 is delivered again (at-least-once)", b.got)
	}
}` },
      expectedOutputDescription: 'All three tests pass: in-order batches, stopping at a publish failure, and republishing after a mark failure.',
    },
  ],
  summary: [
    'Committing to the database and publishing to a broker are two writes that cannot be atomic together.',
    'The outbox stores the event in the same transaction as the data, so both exist or neither does.',
    'A relay publishes outbox rows in order, marks them after the broker confirms, and stops at failures.',
    'The result is at-least-once delivery with no lost or phantom events; consumers must be idempotent.',
    'Monitor unpublished-row age and prune published rows.',
  ],
  furtherReading: [
    { title: 'microservices.io: Transactional outbox', url: 'https://microservices.io/patterns/data/transactional-outbox.html', kind: 'blog' },
    { title: 'Debezium: Outbox Event Router', url: 'https://debezium.io/documentation/reference/stable/transformations/outbox-event-router.html', kind: 'official' },
    { title: 'database/sql: Executing transactions', url: 'https://go.dev/doc/database/execute-transactions', kind: 'official' },
  ],
  thinking: {
    model:
      'You cannot commit to two systems atomically, so do not try. Write the event into your own database in the same transaction as the change, and let a separate relay carry it to the broker later. The database becomes the single source of truth for "this happened".',
    questions: [
      'Do I write to the database and publish to a broker in the same code path?',
      'What happens if the process dies between the two?',
      'Does the relay mark an event as sent before or after the broker confirms?',
      'Must events for the same entity arrive in order?',
      'How do I notice the relay falling behind?',
    ],
    approach: [
      'Find every dual write and list the crash points between the two writes.',
      'Insert an outbox row in the same transaction as the business change.',
      'Run a relay that reads rows in order, publishes, and marks them only after the broker accepts.',
      'On a publish failure, stop and retry instead of skipping ahead, if order matters.',
      'Make consumers idempotent, alert on the age of the oldest unpublished row, and prune old rows.',
    ],
    rulesOfThumb: [
      'If two writes must agree, put both in one transaction or accept they can disagree.',
      'The outbox gives at-least-once delivery; duplicates are normal.',
      'Oldest-unpublished-age is the one metric that tells you the outbox is healthy.',
    ],
    misconceptions: [
      {
        myth: 'Publishing right after commit is safe enough because crashes are rare.',
        reality: 'At scale, rare means daily; each crash in that gap is a lost or phantom event that nobody notices.',
      },
    ],
    models: ['what-if-it-fails', 'assume-it-happens-twice', 'invariants-first'],
  },
}
