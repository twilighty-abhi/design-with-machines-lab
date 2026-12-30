import type { Lesson } from '../../../../types/content.ts'
import { fence, md } from './md.ts'

export const lesson: Lesson = {
  id: 'b4-dtx-outbox-cdc',
  moduleId: 'b4-m5-distributed-transactions',
  title: 'Transactional outbox and change data capture',
  minutes: 16,
  objectives: [
    'Explain the dual-write problem and why neither write order fixes it',
    'Implement the transactional outbox: the event is written in the same transaction as the state change',
    'Compare a polling relay with log-based change data capture (CDC)',
    'Explain why outbox delivery is at-least-once and what consumers must do about it',
    'Preserve per-entity ordering from the outbox to the broker',
  ],
  skills: ['distributed', 'backend', 'databases'],
  glossary: ['sd-dual-write', 'sd-outbox', 'sd-cdc', 'sd-at-least-once', 'sd-idempotency', 'sd-inbox-pattern', 'sd-wal', 'sd-domain-event', 'sd-log-based-broker'],
  intro: md(
    "A service saves an order to its database and publishes `OrderPlaced` to Kafka so other services can react. Two writes to two systems: the **dual-write problem**. If it writes the database first and crashes before publishing, the order exists but nobody hears about it. If it publishes first and the database write fails, everyone hears about an order that does not exist. Retrying does not help with a crash, and 2PC between a database and a broker is rarely available or wise.",
    "The **transactional outbox** turns two writes into one: insert the event into an `outbox` table **in the same local transaction** as the order. The database guarantees both rows commit or neither does. A separate **relay** then reads the outbox and publishes to the broker, retrying until it succeeds. **Change data capture (CDC)** is the same idea using the database's own replication log instead of a table poll.",
  ),
  analogy: md(
    "A shop assistant who must both record a sale in the ledger and post a receipt to head office. Instead of doing both (and sometimes forgetting the second), they write the receipt on a carbon-copy slip in the ledger itself as part of the same entry. A courier comes by regularly, takes every slip not yet marked \"sent\", posts it and ticks it. If the courier is hit by a bus after posting but before ticking, the next courier posts the slip again; head office ignores receipts it has already filed.",
  ),
  visual: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Transactional outbox with a polling relay',
        design: {
          nodes: [
            { id: 'client', kind: 'client', label: 'Client', x: 80, y: 300 },
            { id: 'svc', kind: 'go-service', label: 'Order service (Go)', x: 300, y: 300, replicas: 2 },
            { id: 'db', kind: 'postgres', label: 'orders + outbox (one DB)', x: 540, y: 300 },
            { id: 'relay', kind: 'worker', label: 'Outbox relay', x: 540, y: 110, config: { poll: 'published_at IS NULL ORDER BY id' } },
            { id: 'kafka', kind: 'kafka', label: 'Kafka: orders topic', x: 800, y: 110, config: { key: 'order id' } },
            { id: 'cons', kind: 'worker', label: 'Shipping consumer', x: 800, y: 420, replicas: 2, config: { dedup: 'processed_events table' } },
          ],
          edges: [
            { id: 'e1', from: 'client', to: 'svc', protocol: 'https' },
            { id: 'e2', from: 'svc', to: 'db', protocol: 'sql', label: 'INSERT order + INSERT outbox, one tx' },
            { id: 'e3', from: 'relay', to: 'db', protocol: 'sql', label: 'poll / mark published' },
            { id: 'e4', from: 'relay', to: 'kafka', protocol: 'kafka', async: true },
            { id: 'e5', from: 'kafka', to: 'cons', protocol: 'kafka', async: true },
          ],
          flows: [
            {
              id: 'f1', name: 'Place an order',
              steps: [
                { edge: 'e1', note: 'POST /orders' },
                { edge: 'e2', note: 'One local transaction writes the order row and the OrderPlaced row. No broker call on the request path.' },
                { edge: 'e2', reverse: true },
                { edge: 'e1', reverse: true, note: 'The client gets 201 as soon as the transaction commits.' },
                { edge: 'e3', note: 'The relay reads unpublished rows in id order.' },
                { edge: 'e4', note: 'Publishes each with the order id as key, waits for the broker ack...' },
                { edge: 'e3', note: '...then marks the rows published. A crash between ack and mark republishes them: at-least-once.' },
                { edge: 'e5', note: 'Consumers deduplicate by event id.' },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "The request path touches only the database. The relay, the broker and the consumers can each fail and retry independently; the outbox row is the durable promise that the event will eventually be published.",
    ),
  },
  internals: md(
    "### Why the obvious fixes fail",
    fence(`db.Commit(order)        ; crash here -> order saved, event never sent
broker.Publish(event)

broker.Publish(event)    ; crash or rollback here -> event sent, no order
db.Commit(order)`, 'text'),
    "Retries cannot recover from a crash between the two writes, because nothing durable remembers that the second write is owed. The outbox makes the database remember.",
    "### The outbox table",
    "Typical columns: `id` (or a UUID event id), `aggregate_type`, `aggregate_id` (used as the message key), `event_type`, `payload` (JSON), `created_at`, and either `published_at` or a deletion after publishing. The service inserts into it in the same transaction as the business change; events are part of the service's state.",
    "### Relay option 1: polling publisher",
    "A worker repeatedly selects unpublished rows in order, publishes them, waits for the broker's acknowledgement, and marks them published (or deletes them). Details that matter:",
    "- **Mark after the ack**, never before: marking first and crashing loses the event.\n- **Select by a published flag, not by \"id greater than the last one I saw\"**: sequence values are assigned at insert time but become visible at commit time, so a transaction that got id 41 can commit after one that got 42. A poller that remembered \"done up to 42\" would skip 41 forever. Polling by flag in id order fixes the loss but is still not strict commit order (41 is published after 42); per-entity order holds as long as writes to one aggregate are serialised, e.g. by a row lock on the aggregate, because the second transaction can then only take its id after the first committed.\n- **One relay at a time per ordering domain**, or partition the work (e.g. by aggregate id hash) with row locks (`FOR UPDATE SKIP LOCKED`); otherwise two relays interleave and reorder events.\n- Polling adds latency (the poll interval) and load on the database; clean up old rows.",
    "### Relay option 2: change data capture",
    "Instead of polling, read the database's **replication log**: PostgreSQL **logical decoding** through a replication slot, MySQL's binlog, MongoDB change streams. Tools such as **Debezium** stream committed changes to Kafka in commit order; its *outbox event router* turns inserts into the outbox table into properly keyed messages. CDC has lower latency and no polling load, but a stalled consumer makes the database **retain WAL** for its replication slot, which can fill the disk, and it adds a component (Kafka Connect) to operate.",
    "CDC can also publish changes to business tables directly, without an outbox. That leaks the internal schema to consumers; the outbox keeps an explicit, versioned event contract.",
    "### Delivery guarantees",
    "Both relays are **at-least-once**: a crash after publishing and before marking (or before committing the connector's offset) republishes. Consumers must be **idempotent**, typically by recording processed event ids (the inbox pattern, `b4-msg-inbox-dedup`). Ordering is preserved **per key** if the relay publishes in commit order and uses the aggregate id as the message key, so all events for one order land in one partition.",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Outbox via log-based CDC (Debezium)',
        design: {
          nodes: [
            { id: 'svc', kind: 'go-service', label: 'Order service (Go)', x: 120, y: 300, replicas: 2 },
            { id: 'db', kind: 'postgres', label: 'PostgreSQL (wal_level=logical)', x: 380, y: 300, config: { slot: 'debezium', table: 'outbox' } },
            { id: 'cdc', kind: 'worker', label: 'Kafka Connect + Debezium', x: 620, y: 300, config: { transform: 'outbox event router' } },
            { id: 'kafka', kind: 'kafka', label: 'Kafka topics per aggregate', x: 860, y: 180 },
            { id: 'mon', kind: 'monitoring', label: 'Slot lag / WAL retained', x: 620, y: 500 },
            { id: 'cons', kind: 'microservice', label: 'Consumers', x: 860, y: 420, replicas: 3 },
          ],
          edges: [
            { id: 'e1', from: 'svc', to: 'db', protocol: 'sql', label: 'tx: state + outbox row' },
            { id: 'e2', from: 'cdc', to: 'db', protocol: 'tcp', label: 'logical replication stream' },
            { id: 'e3', from: 'cdc', to: 'kafka', protocol: 'kafka', async: true },
            { id: 'e4', from: 'kafka', to: 'cons', protocol: 'kafka', async: true },
            { id: 'e5', from: 'cdc', to: 'mon', protocol: 'otlp', async: true },
          ],
          flows: [
            {
              id: 'f1', name: 'Commit to consumer',
              steps: [
                { edge: 'e1', note: 'The transaction commits; its WAL records include the outbox insert.' },
                { edge: 'e2', note: 'The connector receives committed changes in commit order from the replication slot.' },
                { edge: 'e3', note: 'The outbox router publishes the payload keyed by aggregate id, then records its position.' },
                { edge: 'e4', note: 'Consumers process idempotently; a connector restart can replay recent events.' },
                { edge: 'e5', note: 'If the connector stops, the slot holds WAL on the primary: alert before the disk fills.' },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "Same contract (an outbox row per event), different relay. CDC follows commit order and avoids polling, at the cost of a replication slot that must be monitored.",
    ),
  },
  tradeoffs: md(
    "- **Polling relay**: simple, works with any SQL database, easy to reason about; adds poll latency and database load; ordering requires a single active relay per ordering domain.\n- **Log-based CDC**: low latency, commit order, no extra queries; more infrastructure, database-specific setup, replication-slot risks.\n- **Outbox vs publishing directly**: the outbox costs an extra insert per event and a relay to run; publishing directly costs correctness under crashes.\n- **Outbox vs 2PC (XA)**: the outbox needs no broker support for transactions and keeps the broker out of the request path; it gives at-least-once delivery instead of atomic delivery, so consumers must deduplicate.\n- **Event sourcing** goes further: the event log *is* the source of truth, so there is no dual write at all, at the cost of a very different programming model.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"errors"
	"fmt"
)

type OutboxRow struct {
	ID        int
	Key       string // aggregate id, used as the message key
	Payload   string
	Published bool
}

// DB stands in for one relational database: a business table and an outbox
// table that are always written in the same local transaction.
type DB struct {
	orders map[string]string
	outbox []OutboxRow
}

func (db *DB) PlaceOrder(id, item string) {
	// BEGIN
	db.orders[id] = item
	db.outbox = append(db.outbox, OutboxRow{ID: len(db.outbox) + 1, Key: id, Payload: "OrderPlaced " + item})
	// COMMIT: both rows or neither
}

type Broker struct{ log []string }

// Relay publishes unpublished rows in id order, then marks them published.
// crashBeforeMark simulates dying after the broker accepted a message.
func Relay(db *DB, b *Broker, crashBeforeMark int) error {
	for i := range db.outbox {
		row := &db.outbox[i]
		if row.Published {
			continue
		}
		b.log = append(b.log, fmt.Sprintf("id=%d key=%s %s", row.ID, row.Key, row.Payload))
		if row.ID == crashBeforeMark {
			return errors.New("relay crashed before marking row published")
		}
		row.Published = true
	}
	return nil
}

// Consumer applies each event id at most once (an inbox of processed ids).
type Consumer struct {
	seen    map[int]bool
	applied int
}

func (c *Consumer) Handle(id int) {
	if c.seen[id] {
		fmt.Printf("  consumer: id=%d already processed, skip\\n", id)
		return
	}
	c.seen[id] = true
	c.applied++
}

func main() {
	db := &DB{orders: map[string]string{}}
	b := &Broker{}
	db.PlaceOrder("o-1", "book")
	db.PlaceOrder("o-2", "lamp")
	db.PlaceOrder("o-3", "desk")

	if err := Relay(db, b, 2); err != nil {
		fmt.Println("relay:", err)
	}
	if err := Relay(db, b, 0); err == nil {
		fmt.Println("relay restarted and caught up")
	}
	fmt.Println("broker log (at-least-once):")
	for _, m := range b.log {
		fmt.Println(" ", m)
	}

	c := &Consumer{seen: map[int]bool{}}
	for i := range b.log {
		var id int
		fmt.Sscanf(b.log[i], "id=%d", &id)
		c.Handle(id)
	}
	fmt.Printf("orders=%d, messages=%d, effects applied=%d\\n", len(db.orders), len(b.log), c.applied)
}`,
    expectedOutput: `relay: relay crashed before marking row published
relay restarted and caught up
broker log (at-least-once):
  id=1 key=o-1 OrderPlaced book
  id=2 key=o-2 OrderPlaced lamp
  id=2 key=o-2 OrderPlaced lamp
  id=3 key=o-3 OrderPlaced desk
  consumer: id=2 already processed, skip
orders=3, messages=4, effects applied=3`,
  },
  walkthrough: [
    { lines: [8, 20], text: "An outbox row carries an id, the aggregate key (for partitioning and ordering) and the payload. The `DB` stands in for one database with two tables." },
    { lines: [22, 27], text: "`PlaceOrder` writes the order and its event together. In real code this is one `*sql.Tx`: both inserts commit or neither does, which is the whole point." },
    { lines: [31, 46], text: "The relay walks rows in id order, publishes each unpublished one, and only then marks it. `crashBeforeMark` makes it die after the broker has the message but before the mark is saved." },
    { lines: [48, 61], text: "The consumer remembers processed event ids and skips repeats. In production this set lives in the consumer's database, written in the same transaction as the effect." },
    { lines: [63, 79], text: "Three orders. The first relay run crashes after publishing event 2. The restarted relay finds row 2 still unpublished and sends it again, then continues with 3." },
    { lines: [81, 88], text: "The broker holds four messages for three events, and the consumer applies three effects. At-least-once delivery plus idempotent consumers gives effectively-once processing." },
  ],
  failureExperiment: {
    spec: { kind: 'dist', props: { experiment: 'outbox' } },
    instructions: md(
      "Break both designs at the worst moment. **Simulation (model)**: an order service, its database, a polling relay, a broker and a consumer that reserves stock; crashed services are restarted after 10 ticks.",
      "1. Mode **dual write**. Play, then press **Crash service after commit**. **Expect:** the order is in the database but no event was ever published: the orders table marks it EVENT LOST, and no retry can recover it.\n2. Crash the broker for about 20 ticks, then restart it. **Expect:** every order placed meanwhile is committed without an event.\n3. Switch to **outbox** (the same injections replay). **Expect:** nothing is lost: the event rows committed with the orders, the backlog grows while the broker is down and drains afterwards.\n4. Press **Crash relay after publish**. **Expect:** the broker has the event, the row is still unpublished, and after the restart the relay publishes it again. Without the inbox the consumer reserves stock twice.\n5. Turn on the **consumer inbox**. **Expect:** the duplicate is skipped. Why must the inbox record and the stock reservation be written in one transaction, and why can the relay not simply mark the row before publishing?",
    ),
  },
  production: md(
    "- **Insert the outbox row with the same `*sql.Tx`** as the business change; code review should reject any broker call inside a request transaction.\n- **Publish with the aggregate id as the message key** so a consumer sees each entity's events in order.\n- **Monitor relay lag**: age of the oldest unpublished row (polling) or replication slot lag and retained WAL (CDC). Alert before it affects users or disk space.\n- **Delete or archive published rows** on a schedule; an ever-growing outbox slows the poll query.\n- **Version event payloads** and treat the outbox schema as a public contract.\n- **Make every consumer idempotent** by event id; duplicates will happen during relay restarts and broker retries.",
  ),
  mistakes: [
    {
      title: 'Publishing inside the request after commit',
      wrong: `tx.Exec("INSERT INTO orders ...")
tx.Commit()
producer.Publish(ctx, "orders", event) // crash or broker outage here: event lost`,
      right: `tx.Exec("INSERT INTO orders ...")
tx.Exec("INSERT INTO outbox (aggregate_id, type, payload) VALUES ($1, $2, $3)", id, "OrderPlaced", payload)
tx.Commit() // the relay publishes later, with retries`,
      explanation: "There is no durable record that the event is owed, so a crash or a broker outage between commit and publish silently drops it. The outbox makes the obligation part of the committed state (error handling elided).",
    },
    {
      title: 'Polling with "id > last seen"',
      wrong: `rows, _ := db.Query("SELECT id, payload FROM outbox WHERE id > $1 ORDER BY id", lastID)`,
      right: `rows, _ := db.Query("SELECT id, payload FROM outbox WHERE published_at IS NULL ORDER BY id LIMIT 100")`,
      explanation: "Ids come from a sequence at insert time, but rows become visible at commit time. A long transaction holding id 41 can commit after id 42 was already polled; a high-water mark skips 41 forever. Poll by state (unpublished), or use CDC, which follows commit order.",
    },
    {
      title: 'Marking rows published before the broker acknowledges',
      explanation: "If the relay marks a row and then crashes before the broker has the message, the event is lost: the opposite failure from duplicates, and much worse. Always wait for the broker's ack (e.g. Kafka `acks=all`), then mark; accept duplicates and deduplicate downstream.",
    },
  ],
  bestPractices: [
    "Never write to a database and a broker as two independent steps on the request path.",
    "Write the event to an outbox table in the same transaction as the state change.",
    "Relay in commit order with the aggregate id as key; mark only after the broker acknowledges.",
    "Assume at-least-once delivery and make consumers idempotent by event id.",
    "Monitor relay lag, replication slots and outbox size.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: "A service commits an order and then publishes an event. The process crashes between the two. What happens with the outbox pattern compared with publishing directly?",
      options: [
        'Both lose the event',
        'Direct publishing loses the event; with an outbox the committed outbox row is published by the relay later',
        'The outbox rolls back the order',
        'Direct publishing duplicates the event',
      ],
      answer: 1,
      explanation: "The outbox row committed with the order, so the obligation to publish survives the crash. Direct publishing had no durable record of it.",
    },
    {
      kind: 'mcq',
      prompt: "Why are outbox relays at-least-once rather than exactly-once?",
      options: [
        'Because Kafka cannot store messages durably',
        'Because the relay can crash after the broker accepted a message but before recording that the row was published',
        'Because the database may lose the outbox row',
        'Because consumers request messages twice',
      ],
      answer: 1,
      explanation: "Publishing and marking are two writes to two systems: a small dual write of its own. The relay chooses the safe order (publish, then mark) and accepts duplicates.",
    },
    {
      kind: 'mcq',
      prompt: "A Debezium connector reading a PostgreSQL replication slot is stopped for two days. What is the main risk to the database?",
      options: [
        'Outbox rows are deleted',
        'The slot retains WAL, which can fill the primary\'s disk',
        'Transactions become read-only immediately',
        'Indexes are dropped',
      ],
      answer: 1,
      explanation: "A replication slot prevents removal of WAL its consumer has not confirmed. Monitor slot lag and retained WAL, and have a procedure to drop an abandoned slot.",
    },
    {
      kind: 'predict',
      prompt: "A relay uses a high-water mark. Transaction T1 got id 7 but commits after T2 (id 8) was polled. What does the relay publish over two polls?",
      code: `package main

import "fmt"

func main() {
	visible := []int{8} // poll 1: only T2 has committed
	last := 0
	for _, id := range visible {
		if id > last {
			fmt.Print(id, " ")
			last = id
		}
	}
	visible = []int{7, 8} // poll 2: T1 has now committed too
	for _, id := range visible {
		if id > last {
			fmt.Print(id, " ")
			last = id
		}
	}
	fmt.Println()
}`,
      answer: `8`,
      explanation: "After poll 1 the high-water mark is 8, so row 7 (committed later) is never published. Poll by a published flag or use CDC in commit order.",
    },
  ],
  exercises: [
    {
      id: 'b4-outbox-relay',
      title: 'An outbox relay that never loses or reorders events',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement `RelayOnce(rows []Row, publish func(Row) error) int`. `rows` are sorted by `ID`.",
        "- Skip rows already `Published`.\n- Publish each other row in order; on success, set `Published = true`.\n- If `publish` returns an error, **stop immediately**: do not mark that row and do not publish any later row (later events for the same entity must not overtake it).\n- Return the number of rows published in this call.",
        "Running `RelayOnce` again after a failure must resume at the failed row and never republish rows already marked.",
      ),
      starter: `package main

import (
	"errors"
	"fmt"
)

type Row struct {
	ID        int
	Payload   string
	Published bool
}

// RelayOnce publishes unpublished rows in order, marking each after a
// successful publish, and stops at the first failure.
func RelayOnce(rows []Row, publish func(Row) error) int {
	n := 0
	for _, r := range rows {
		publish(r)
		n++
	}
	return n
}

func main() {
	rows := []Row{{1, "a", false}, {2, "b", false}}
	fail := true
	pub := func(r Row) error {
		if r.ID == 2 && fail {
			fail = false
			return errors.New("broker unavailable")
		}
		fmt.Println("published", r.ID)
		return nil
	}
	fmt.Println(RelayOnce(rows, pub))
	fmt.Println(RelayOnce(rows, pub))
}`,
      solution: `package main

import (
	"errors"
	"fmt"
)

type Row struct {
	ID        int
	Payload   string
	Published bool
}

// RelayOnce publishes unpublished rows in order, marking each after a
// successful publish, and stops at the first failure.
func RelayOnce(rows []Row, publish func(Row) error) int {
	n := 0
	for i := range rows {
		if rows[i].Published {
			continue
		}
		if err := publish(rows[i]); err != nil {
			return n
		}
		rows[i].Published = true
		n++
	}
	return n
}

func main() {
	rows := []Row{{1, "a", false}, {2, "b", false}}
	fail := true
	pub := func(r Row) error {
		if r.ID == 2 && fail {
			fail = false
			return errors.New("broker unavailable")
		}
		fmt.Println("published", r.ID)
		return nil
	}
	fmt.Println(RelayOnce(rows, pub))
	fmt.Println(RelayOnce(rows, pub))
}`,
      hints: [
        "Range over indexes (for i := range rows) so you can set rows[i].Published.",
        "Mark a row only after publish returned nil.",
        "Return as soon as publish fails; do not continue to later rows.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"errors"
	"reflect"
	"testing"
)

func TestPublishesInOrderAndMarks(t *testing.T) {
	rows := []Row{{1, "a", false}, {2, "b", true}, {3, "c", false}}
	var got []int
	n := RelayOnce(rows, func(r Row) error { got = append(got, r.ID); return nil })
	if n != 2 || !reflect.DeepEqual(got, []int{1, 3}) {
		t.Fatalf("published %v (n=%d), want [1 3] (n=2)", got, n)
	}
	for _, r := range rows {
		if !r.Published {
			t.Fatalf("row %d not marked", r.ID)
		}
	}
}

func TestStopsAtFailureAndResumes(t *testing.T) {
	rows := []Row{{1, "a", false}, {2, "b", false}, {3, "c", false}}
	var got []int
	down := true
	pub := func(r Row) error {
		if r.ID == 2 && down {
			return errors.New("broker down")
		}
		got = append(got, r.ID)
		return nil
	}
	if n := RelayOnce(rows, pub); n != 1 {
		t.Fatalf("first run published %d, want 1", n)
	}
	if rows[1].Published || rows[2].Published {
		t.Fatal("rows after the failure must stay unpublished")
	}
	down = false
	if n := RelayOnce(rows, pub); n != 2 {
		t.Fatalf("second run published %d, want 2", n)
	}
	if !reflect.DeepEqual(got, []int{1, 2, 3}) {
		t.Fatalf("publish order %v, want [1 2 3] with no repeats and no overtaking", got)
	}
}

func TestNothingToDo(t *testing.T) {
	rows := []Row{{1, "a", true}}
	called := false
	if n := RelayOnce(rows, func(Row) error { called = true; return nil }); n != 0 || called {
		t.Fatal("published an already-published row")
	}
}` },
      expectedOutputDescription: "All three tests pass: in-order publishing with marking, stop-and-resume after a failure, and no republishing.",
    },
  ],
  realWorld: md(
    "- **microservices.io** describes the transactional outbox and its polling-publisher and transaction-log-tailing variants ([Transactional outbox](https://microservices.io/patterns/data/transactional-outbox.html)).\n- **Debezium** provides an *outbox event router* that turns outbox-table inserts captured by CDC into Kafka messages routed by aggregate type and keyed by aggregate id ([Outbox event router](https://debezium.io/documentation/reference/stable/transformations/outbox-event-router.html)).\n- **PostgreSQL logical decoding** streams committed changes through replication slots, and documents that slots retain WAL until consumed ([Logical decoding](https://www.postgresql.org/docs/current/logicaldecoding.html)).",
  ),
  goConnection: {
    lessons: ['l5-outbox', 'l5-transactions', 'l5-message-queues', 'l5-background-jobs', 'l4-graceful-shutdown'],
    note: md(
      "The Go track builds this end to end in `l5-outbox`: the insert shares a `*sql.Tx` with the business write (`l5-transactions`), and the relay is a background worker (`l5-background-jobs`) with a ticker loop that stops cleanly on shutdown (`l4-graceful-shutdown`). The exercise's `publish func(Row) error` is the seam that lets you test the relay without a broker; in production it wraps a Kafka or RabbitMQ producer (`l5-message-queues`) and waits for the acknowledgement.",
    ),
  },
  summary: [
    "Writing to a database and a broker separately (dual write) loses or invents events on crashes.",
    "The outbox writes the event in the same local transaction as the state change.",
    "A polling relay (in id order) or log-based CDC (in commit order) publishes outbox rows later, with retries.",
    "Mark after the broker acks; delivery is at-least-once, so consumers deduplicate by event id.",
    "Key messages by aggregate id for per-entity order; monitor relay lag and replication slots.",
  ],
  furtherReading: [
    { title: 'microservices.io: Transactional outbox', url: 'https://microservices.io/patterns/data/transactional-outbox.html', kind: 'blog' },
    { title: 'Debezium: Outbox event router', url: 'https://debezium.io/documentation/reference/stable/transformations/outbox-event-router.html', kind: 'official' },
    { title: 'PostgreSQL: Logical decoding', url: 'https://www.postgresql.org/docs/current/logicaldecoding.html', kind: 'official' },
    { title: 'microservices.io: Idempotent consumer', url: 'https://microservices.io/patterns/communication-style/idempotent-consumer.html', kind: 'blog' },
  ],
  thinking: {
    model: 'You cannot make a database and a message broker commit together, so do not try: write the message into the same database, in the same transaction, as a row in an outbox table. Then something else reads that table and keeps retrying until the broker has it.',
    questions: [
      'What happens if the process crashes between the database commit and the publish, or the other way round?',
      'Is the event written in the same transaction as the state change?',
      'Does the relay read rows in an order that cannot skip rows committed late?',
      'When is a row marked published, and what happens if the relay crashes before marking?',
      'Are messages keyed by entity id so one entity\'s events stay in order, and do consumers deduplicate?',
    ],
    approach: [
      'Find every place code does "write to the DB, then publish" and list the crash points between them.',
      'Add an outbox row in the same transaction as each state change, with an event id and an aggregate id.',
      'Choose a relay: polling with care for commit order, or log-based CDC from the WAL or binlog.',
      'Publish, wait for the broker\'s acknowledgement, then mark or delete the row.',
      'Make consumers idempotent by event id, and monitor relay lag and replication slot growth.',
    ],
    rulesOfThumb: [
      'Delivery from an outbox is at-least-once; plan for duplicates, never for zero.',
      'Polling by `id > last_seen` can skip a row whose transaction committed after a higher id; use commit-ordered CDC or re-scan unpublished rows.',
      'An unused replication slot keeps WAL forever; alert on its retained size.',
      'Clean up published outbox rows on a schedule, or the table will grow without bound.',
    ],
    misconceptions: [
      { myth: 'Publishing right after the commit succeeds is good enough.', reality: 'A crash, deploy or broker outage between commit and publish loses the event with no trace.' },
    ],
    models: ['assume-it-happens-twice', 'what-if-it-fails', 'where-is-the-state'],
  },
}
