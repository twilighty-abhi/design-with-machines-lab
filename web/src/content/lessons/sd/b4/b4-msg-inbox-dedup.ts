import type { Lesson } from '../../../../types/content.ts'
import { md } from './md.ts'

export const lesson: Lesson = {
  id: 'b4-msg-inbox-dedup',
  moduleId: 'b4-m7-messaging',
  title: 'The inbox pattern and deduplication',
  minutes: 12,
  objectives: [
    'Implement an idempotent consumer by recording processed message ids in the same transaction as the effect',
    'Use a unique constraint so concurrent duplicates cannot both apply',
    'Choose a retention window for processed ids from the longest possible redelivery delay',
    'Compare the inbox with natural idempotence, per-partition offsets and probabilistic filters',
  ],
  skills: ['distributed', 'backend', 'databases'],
  glossary: ['sd-inbox-pattern', 'sd-idempotency', 'sd-at-least-once', 'sd-exactly-once', 'sd-outbox', 'sd-dead-letter-queue', 'sd-bloom-filter'],
  intro: md(
    "At-least-once delivery means every consumer will, sooner or later, see the same message twice: after a lost acknowledgement, a rebalance, a relay restart, or an operator replaying a dead-letter queue. The **inbox pattern** (also called the idempotent consumer) makes that harmless: the consumer records each message id it has processed, in the **same database transaction** as the message's effect, and skips any id it has already recorded.",
    "The pattern is small, but three details decide whether it actually works: atomicity with the effect, behaviour under concurrent duplicates, and how long ids are kept.",
  ),
  analogy: md(
    "An accounts clerk who stamps \"PAID\" on every invoice they pay, in the same motion as signing the cheque. A duplicate invoice arrives and the stamped copy is right there in the file. But the clerk only keeps stamped invoices for a year; a duplicate that turns up after two years is paid again. The filing period has to be longer than the longest delay with which duplicates can arrive.",
  ),
  visual: {
    spec: { kind: 'dist', props: { experiment: 'idempotency' } },
    caption: md(
      "A lost response triggers a retry. Without a key the side effect happens twice; with the key recorded atomically with the effect, the retry returns the stored result. An inbox consumer is the same mechanism with the message id as the key. **Simulation.**",
    ),
  },
  internals: md(
    "### The inbox table",
    "A minimal schema: `processed_messages(handler text, message_id text, processed_at timestamptz, PRIMARY KEY (handler, message_id))`. Scoping by handler lets several independent handlers in one service each process the same message once.",
    "### The transaction",
    "1. `BEGIN`\n2. `INSERT INTO processed_messages (handler, message_id, processed_at) VALUES (...) ON CONFLICT DO NOTHING`\n3. If no row was inserted, this message was already processed: `ROLLBACK` (or commit nothing) and acknowledge it.\n4. Otherwise apply the effect (insert the ledger entry, update the order) in the same transaction.\n5. `COMMIT`, then acknowledge the message to the broker.",
    "If the consumer crashes before COMMIT, neither the id nor the effect exists and the redelivery processes it normally. If it crashes after COMMIT but before acknowledging, the redelivery finds the id and skips. There is no window in which the effect exists without the id.",
    "### Concurrent duplicates",
    "Two consumers can receive the same message at once (a rebalance, a visibility timeout shorter than processing). The **primary key** makes this safe: in PostgreSQL the second `INSERT` waits for the first transaction; if that one commits, the second sees a conflict and inserts nothing; if it rolls back, the second proceeds. A check-then-insert in application code (`SELECT` first, then `INSERT`) has a race window and must not be used without the constraint.",
    "### Retention: the deduplication window",
    "Keeping every id forever is safe but grows without bound. Deleting ids after a retention period is common, and it is only safe if **no duplicate can arrive after that period**. Duplicates arrive late more often than expected: broker retention (a consumer group reset to an old offset), manual replays of dead-letter queues, backfills, and producer retries after long outages. Set retention above the longest of those, and make replay tools aware of it.",
    "### Alternatives and complements",
    "- **Natural idempotence**: design the effect so applying it twice is the same as once: `UPDATE ... SET status = 'shipped'` (not `count = count + 1`), upserts keyed by a business id, or a conditional write `WHERE version = $expected`. No inbox needed, and no window. Watch out for late replays, though: `SET status = 'shipped'` replayed after the order moved on to `'delivered'` moves it backwards, so guard such writes with the expected current state or a version.\n- **Per-partition offsets**: with ordered, single-consumer partitions, store the last processed offset per partition next to the effect and skip anything at or below it. Constant space, but only valid if each partition is processed in order by one consumer at a time.\n- **Probabilistic filters** (Bloom filters): cheap pre-checks, but false positives would **drop** new messages, so they can only short-cut a definite \"not seen\" before checking the real store.\n- **Inbox as a buffer**: some frameworks use \"inbox\" for storing incoming messages in a table first and processing them asynchronously from there; that also needs the id check.",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Outbox on the producer, inbox on the consumer',
        design: {
          nodes: [
            { id: 'orders', kind: 'go-service', label: 'Order service', x: 110, y: 300 },
            { id: 'odb', kind: 'postgres', label: 'orders + outbox', x: 110, y: 500 },
            { id: 'relay', kind: 'worker', label: 'Outbox relay', x: 330, y: 500 },
            { id: 'kafka', kind: 'kafka', label: 'Kafka: orders', x: 520, y: 300 },
            { id: 'ship', kind: 'worker', label: 'Shipping consumer (Go)', x: 760, y: 300, replicas: 2 },
            { id: 'sdb', kind: 'postgres', label: 'shipments + processed_messages', x: 760, y: 500, config: { pk: '(handler, message_id)', retention: '30 days' } },
          ],
          edges: [
            { id: 'e1', from: 'orders', to: 'odb', protocol: 'sql', label: 'state + event, one tx' },
            { id: 'e2', from: 'relay', to: 'odb', protocol: 'sql' },
            { id: 'e3', from: 'relay', to: 'kafka', protocol: 'kafka', async: true, label: 'at-least-once' },
            { id: 'e4', from: 'kafka', to: 'ship', protocol: 'kafka', async: true },
            { id: 'e5', from: 'ship', to: 'sdb', protocol: 'sql', label: 'inbox row + effect, one tx' },
          ],
          flows: [
            {
              id: 'f1', name: 'An event delivered twice',
              steps: [
                { edge: 'e1', note: 'OrderPlaced is written to the outbox with a unique event id.' },
                { edge: 'e2' },
                { edge: 'e3', note: 'The relay publishes, crashes before marking, restarts and publishes again: two copies with the same id.' },
                { edge: 'e4', note: 'The first copy arrives.' },
                { edge: 'e5', note: 'INSERT processed_messages (shipping, evt-123) succeeds; create the shipment; COMMIT; ack.' },
                { edge: 'e4', note: 'The duplicate arrives (maybe at the other consumer replica).' },
                { edge: 'e5', note: 'INSERT conflicts on the primary key: nothing to do, ack. One shipment.' },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "The outbox guarantees the event is published at least once; the inbox guarantees its effect happens at most once. Together: effectively once, without distributed transactions.",
    ),
  },
  tradeoffs: md(
    "- **Inbox table**: works for any effect in the same database; costs an extra insert per message and storage for the window.\n- **Natural idempotence**: no extra storage or window; requires effects that can be expressed as idempotent writes, which is not always possible (sending an email, incrementing a counter).\n- **Per-partition offsets**: constant space; only valid with strictly ordered single-consumer processing.\n- **Long vs short retention**: long retention is safer against late duplicates; short retention keeps the table small. Partitioning the inbox table by time makes dropping old ids cheap.\n- **Effects outside the database** (emails, third-party APIs) cannot join the transaction: pass the message id to the external system as its idempotency key, or accept rare duplicates.",
  ),
  example: {
    runnable: true,
    code: `package main

import "fmt"

// DB models the consumer's database: the effect (balances) and the inbox
// (processed message ids with the time they were processed).
type DB struct {
	balance map[string]int
	inbox   map[string]int // message id -> processed at (simulated seconds)
}

type Msg struct {
	ID      string
	Account string
	Amount  int
}

// Handle runs one "transaction": INSERT INTO inbox ... ON CONFLICT DO NOTHING;
// if the row was new, apply the effect; COMMIT.
func (db *DB) Handle(m Msg, now int) string {
	if _, dup := db.inbox[m.ID]; dup {
		return "duplicate, skipped"
	}
	db.inbox[m.ID] = now
	db.balance[m.Account] += m.Amount
	return "applied"
}

// Purge deletes inbox rows older than the retention window.
func (db *DB) Purge(now, retention int) int {
	n := 0
	for id, at := range db.inbox {
		if now-at > retention {
			delete(db.inbox, id)
			n++
		}
	}
	return n
}

func main() {
	db := &DB{balance: map[string]int{}, inbox: map[string]int{}}
	const retention = 3600 // keep ids for one hour

	deliveries := []struct {
		at  int
		msg Msg
	}{
		{0, Msg{"m-1", "acct-7", 100}},
		{5, Msg{"m-2", "acct-7", -30}},
		{9, Msg{"m-1", "acct-7", 100}},    // redelivered after a lost ack
		{4000, Msg{"m-3", "acct-7", 10}},  // purge runs before this one
		{7300, Msg{"m-2", "acct-7", -30}}, // replayed from a DLQ two hours later
	}
	for _, d := range deliveries {
		if d.at == 4000 {
			fmt.Printf("t=%-4d purge removed %d inbox rows\\n", d.at, db.Purge(d.at, retention))
		}
		fmt.Printf("t=%-4d %s %+d: %s\\n", d.at, d.msg.ID, d.msg.Amount, db.Handle(d.msg, d.at))
	}
	fmt.Println("balance:", db.balance["acct-7"], "(correct: 80)")
}`,
    expectedOutput: `t=0    m-1 +100: applied
t=5    m-2 -30: applied
t=9    m-1 +100: duplicate, skipped
t=4000 purge removed 2 inbox rows
t=4000 m-3 +10: applied
t=7300 m-2 -30: applied
balance: 50 (correct: 80)`,
  },
  walkthrough: [
    { lines: [5, 16], text: "The consumer's database holds both the effect (balances) and the inbox (processed ids with the time they were processed)." },
    { lines: [18, 27], text: "`Handle` models one transaction: insert the id unless it exists; if it was new, apply the effect. In SQL the existence check is the `ON CONFLICT DO NOTHING` insert itself, so concurrent duplicates are also safe." },
    { lines: [29, 39], text: "`Purge` deletes ids older than the retention window, keeping the table bounded." },
    { lines: [41, 54], text: "Five deliveries: two new messages, a quick redelivery of m-1, a new message after an hour, and a replay of m-2 from a dead-letter queue two hours later." },
    { lines: [55, 61], text: "The quick duplicate is skipped. But the purge removed m-2's id before the late replay, so the replay is applied again: the balance ends at 50 instead of 80. The window was shorter than the longest redelivery delay." },
  ],
  failureExperiment: {
    spec: { kind: 'dist', props: { experiment: 'idempotency' } },
    instructions: md(
      "Stress the deduplication path. **Simulation**: the ledger and key store are written in one atomic step.",
      "1. Key **on**, add 20% message loss and play for a while. **Expect:** many retries and zero duplicates in the ledger: each retry finds its key.\n2. Press **Make the next charge slow**. **Expect:** the retry arrives while the first attempt is still processing and gets a conflict (409) rather than running again. An inbox with a primary key behaves the same way for concurrent duplicates: the second insert waits, then conflicts.\n3. Read the assumptions panel: the key and the effect are written atomically. Imagine they were two separate writes. Which crash point would produce a duplicate charge?\n4. Turn the key **off** to see what every at-least-once consumer without an inbox does.",
    ),
  },
  production: md(
    "- **Insert the inbox row and apply the effect with the same `*sql.Tx`**; acknowledge the broker only after `Commit` returns.\n- **Rely on the primary key**, not an application-level check, for concurrent duplicates.\n- **Pick retention from the worst case**: broker retention, the oldest offset a consumer group could be reset to, and DLQ replay policy. Document it next to the replay tooling.\n- **Partition or batch-delete** the inbox table by time to keep cleanup cheap.\n- **Use stable message ids** generated by the producer (the outbox row's id), never ids assigned per delivery by the broker, which differ on redelivery.\n- **Count duplicates skipped**: a sudden rise points at relay restarts, rebalances or a visibility timeout that is too short.",
  ),
  mistakes: [
    {
      title: 'Recording the id in a separate transaction from the effect',
      wrong: `applyEffect(ctx, db, msg)                      // tx 1
db.Exec("INSERT INTO processed_messages ...", msg.ID) // tx 2: crash between = duplicate later`,
      right: `tx, _ := db.BeginTx(ctx, nil)
res, _ := tx.Exec("INSERT INTO processed_messages (handler, message_id) VALUES ($1, $2) ON CONFLICT DO NOTHING", "shipping", msg.ID)
if n, _ := res.RowsAffected(); n == 1 {
	applyEffectTx(ctx, tx, msg)
}
tx.Commit()`,
      explanation: "If the process dies between two separate transactions, the effect exists without the id and the redelivery applies it again. One transaction makes them inseparable (error handling elided).",
    },
    {
      title: 'Deduplicating on a broker-assigned delivery id',
      explanation: "Some brokers assign a delivery tag or receipt handle per delivery; a redelivered message gets a new one. Deduplicate on an id the producer assigned to the message itself (an event id from the outbox, an idempotency key), which is identical in every copy.",
    },
    {
      title: 'A retention window shorter than replays',
      explanation: "Purging ids after 24 hours while the dead-letter queue is replayed weekly re-applies every replayed message that had in fact succeeded earlier. Retention must exceed the longest path by which a duplicate can come back.",
    },
  ],
  bestPractices: [
    "Record processed message ids in the same transaction as the effect, keyed by (handler, message id).",
    "Let a unique constraint resolve concurrent duplicates.",
    "Use producer-assigned, stable message ids.",
    "Set id retention above the longest redelivery or replay delay.",
    "Prefer naturally idempotent effects where possible; use the inbox where not.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: "A consumer inserts the message id and applies the effect in one transaction, commits, then crashes before acknowledging. What happens on redelivery?",
      options: [
        'The effect is applied again',
        'The insert conflicts, the consumer skips the effect and acknowledges',
        'The message is lost',
        'The transaction is rolled back retroactively',
      ],
      answer: 1,
      explanation: "The id was committed with the effect, so the redelivered copy is recognised as already processed.",
    },
    {
      kind: 'mcq',
      prompt: "Two consumer replicas receive the same message at the same moment. What prevents both from applying the effect?",
      options: [
        'Checking for the id with a SELECT before inserting',
        'The primary key on the inbox table: the second insert waits for the first transaction and then conflicts',
        'The broker never delivers concurrently',
        'Go\'s sync.Mutex',
      ],
      answer: 1,
      explanation: "A SELECT-then-INSERT has a race. The unique constraint is enforced by the database across connections and machines.",
    },
    {
      kind: 'predict',
      prompt: "Processed ids are purged when older than 60 s. A duplicate of id 7 (first processed at t=10) arrives at t=100. Is it applied again?",
      code: `package main

import "fmt"

func main() {
	inbox := map[int]int{7: 10} // id -> processed at
	now, retention := 100, 60
	for id, at := range inbox {
		if now-at > retention {
			delete(inbox, id)
		}
	}
	_, seen := inbox[7]
	fmt.Println("applied again:", !seen)
}`,
      answer: `applied again: true`,
      explanation: "100 − 10 = 90 > 60, so id 7 was purged and the late duplicate looks new. The retention window must exceed the maximum redelivery delay.",
    },
    {
      kind: 'mcq',
      prompt: "Which effect is naturally idempotent and does not need an inbox?",
      options: [
        'UPDATE accounts SET balance = balance + 10 WHERE id = 7',
        'UPDATE orders SET status = \'shipped\' WHERE id = 42',
        'INSERT INTO ledger (account, amount) VALUES (7, 10) with no unique key',
        'Sending a confirmation email',
      ],
      answer: 1,
      explanation: "Setting a field to a fixed value has the same result however many times it runs. Increments, keyless inserts and emails do not.",
    },
  ],
  exercises: [
    {
      id: 'b4-inbox-handler',
      title: 'An inbox with a retention window',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Implement the inbox:",
        "- `Handle(id string, now int, effect func() error) (applied bool, err error)`: if `id` is in the inbox, return `false, nil` without calling `effect`. Otherwise call `effect`; if it fails, return `false, err` and do **not** record the id (the transaction rolled back, so a retry must run it again). If it succeeds, record `id` with time `now` and return `true, nil`.\n- `Purge(now int) int`: delete ids recorded more than `Retention` seconds ago (`now − at > Retention`) and return how many were deleted.",
      ),
      starter: `package main

import "fmt"

type Inbox struct {
	Retention int
	seen      map[string]int
}

func NewInbox(retention int) *Inbox { return &Inbox{Retention: retention, seen: map[string]int{}} }

func (in *Inbox) Handle(id string, now int, effect func() error) (bool, error) {
	err := effect()
	return err == nil, err
}

func (in *Inbox) Purge(now int) int { return 0 }

func main() {
	in := NewInbox(60)
	n := 0
	inc := func() error { n++; return nil }
	in.Handle("a", 0, inc)
	in.Handle("a", 5, inc)
	fmt.Println(n, in.Purge(100))
}`,
      solution: `package main

import "fmt"

type Inbox struct {
	Retention int
	seen      map[string]int
}

func NewInbox(retention int) *Inbox { return &Inbox{Retention: retention, seen: map[string]int{}} }

func (in *Inbox) Handle(id string, now int, effect func() error) (bool, error) {
	if _, ok := in.seen[id]; ok {
		return false, nil
	}
	if err := effect(); err != nil {
		return false, err
	}
	in.seen[id] = now
	return true, nil
}

func (in *Inbox) Purge(now int) int {
	n := 0
	for id, at := range in.seen {
		if now-at > in.Retention {
			delete(in.seen, id)
			n++
		}
	}
	return n
}

func main() {
	in := NewInbox(60)
	n := 0
	inc := func() error { n++; return nil }
	in.Handle("a", 0, inc)
	in.Handle("a", 5, inc)
	fmt.Println(n, in.Purge(100))
}`,
      hints: [
        "Check the map before calling the effect.",
        "Record the id only after the effect returned nil.",
        "Deleting from a map while ranging over it is allowed in Go.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"errors"
	"testing"
)

func TestDuplicateSkipped(t *testing.T) {
	in := NewInbox(60)
	calls := 0
	eff := func() error { calls++; return nil }
	if ok, err := in.Handle("m1", 0, eff); !ok || err != nil {
		t.Fatalf("first: %v %v", ok, err)
	}
	if ok, err := in.Handle("m1", 10, eff); ok || err != nil {
		t.Fatalf("duplicate: applied=%v err=%v; want false, nil", ok, err)
	}
	if calls != 1 {
		t.Fatalf("effect ran %d times, want 1", calls)
	}
}

func TestFailedEffectNotRecorded(t *testing.T) {
	in := NewInbox(60)
	boom := errors.New("db down")
	if ok, err := in.Handle("m1", 0, func() error { return boom }); ok || !errors.Is(err, boom) {
		t.Fatalf("failed effect: %v %v", ok, err)
	}
	calls := 0
	if ok, _ := in.Handle("m1", 1, func() error { calls++; return nil }); !ok || calls != 1 {
		t.Fatal("retry after a failed effect must run the effect")
	}
}

func TestPurgeWindow(t *testing.T) {
	in := NewInbox(60)
	nop := func() error { return nil }
	in.Handle("old", 0, nop)
	in.Handle("edge", 40, nop)
	in.Handle("new", 90, nop)
	if n := in.Purge(100); n != 1 {
		t.Fatalf("purged %d, want 1 (only 'old': 100-0 > 60; 100-40 = 60 is kept)", n)
	}
	if ok, _ := in.Handle("edge", 100, nop); ok {
		t.Fatal("'edge' should still be deduplicated")
	}
	if ok, _ := in.Handle("old", 100, nop); !ok {
		t.Fatal("'old' was purged, so a late duplicate is applied again (that is the window's limit)")
	}
}` },
      expectedOutputDescription: "All three tests pass: duplicates skipped, failed effects retried, and the retention window boundary.",
    },
  ],
  realWorld: md(
    "- **microservices.io** describes the idempotent consumer pattern: record processed message ids in the database as part of the transaction that updates business entities ([Idempotent consumer](https://microservices.io/patterns/communication-style/idempotent-consumer.html)).\n- **Patterns of Distributed Systems** describes the related *Idempotent Receiver*, which tracks requests by client id and request number and discards old entries ([Idempotent Receiver](https://martinfowler.com/articles/patterns-of-distributed-systems/idempotent-receiver.html)).\n- **Amazon SQS FIFO** deduplicates within a fixed 5-minute interval, a concrete example of a bounded deduplication window ([exactly-once processing](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/FIFO-queues-exactly-once-processing.html)).",
  ),
  goConnection: {
    lessons: ['l5-transactions', 'l5-outbox', 'l5-message-queues', 'l2-maps-idioms', 'l5-database-sql-pitfalls'],
    note: md(
      "The inbox is one `*sql.Tx` (`l5-transactions`): `tx.ExecContext` the `INSERT ... ON CONFLICT DO NOTHING`, check `RowsAffected()`, apply the effect on the same `tx`, then `Commit` and only then acknowledge the message (`l5-message-queues`). It pairs with the producer-side outbox from `l5-outbox`. Ranging over a map while deleting from it, as `Purge` does, is explicitly allowed by the Go spec (`l2-maps-idioms`).",
    ),
  },
  summary: [
    "At-least-once delivery guarantees duplicates; the inbox makes them harmless.",
    "Record (handler, message id) in the same transaction as the effect; acknowledge after commit.",
    "A primary key on the inbox resolves concurrent duplicates; application-level checks race.",
    "Retention bounds the table but must exceed the longest redelivery or replay delay.",
    "Naturally idempotent effects need no inbox; external effects need the id passed as an idempotency key.",
  ],
  furtherReading: [
    { title: 'microservices.io: Idempotent consumer', url: 'https://microservices.io/patterns/communication-style/idempotent-consumer.html', kind: 'blog' },
    { title: 'Patterns of Distributed Systems: Idempotent Receiver', url: 'https://martinfowler.com/articles/patterns-of-distributed-systems/idempotent-receiver.html', kind: 'blog' },
    { title: 'microservices.io: Transactional outbox', url: 'https://microservices.io/patterns/data/transactional-outbox.html', kind: 'blog' },
    { title: 'PostgreSQL: INSERT ... ON CONFLICT', url: 'https://www.postgresql.org/docs/current/sql-insert.html', kind: 'official' },
  ],
  thinking: {
    model:
      'The inbox is a guest book at the door: before doing the work, the handler signs the message id in the same transaction as the work itself. If the signature already exists, the work already happened, so the duplicate is dropped without a second effect.',
    questions: [
      'Is the effect already idempotent (an upsert, a set-to-value), so no inbox is needed?',
      'Is the message id assigned by the producer and stable across redeliveries and replays?',
      'Do the inbox insert and the business write commit in one transaction?',
      'What is the longest gap between a first delivery and a possible redelivery or replay?',
      'Does the effect leave the database (email, payment API), and if so, does that system accept an idempotency key?',
    ],
    approach: [
      'Classify the effect: naturally idempotent, local database write, or external call.',
      'For local writes, insert (handler, message_id) with a primary key and the effect in one transaction; on a unique violation, roll back and acknowledge.',
      'Acknowledge the broker only after the transaction commits, never before.',
      "For external calls, pass the message id as the provider's idempotency key, since no local transaction can cover them.",
      'Set inbox retention longer than the worst redelivery or replay window, and alert if replays are planned beyond it.',
    ],
    rulesOfThumb: [
      "Let the database's unique constraint decide who wins a race; a SELECT-then-INSERT check is not enough under concurrency.",
      'Key the inbox per handler, so two handlers can each process the same message once.',
      'Dedupe on what the producer controls (event id), never on what the broker assigns per delivery.',
      'If you can make the write idempotent by design, do that first; the inbox is for effects that cannot be.',
    ],
    misconceptions: [
      {
        myth: 'Exactly-once delivery from the broker removes the need for dedup.',
        reality: 'Delivery across a network is at-least-once in practice; exactly-once is an effect you build at the consumer.',
      },
      {
        myth: "Checking 'have I seen this id?' before processing is enough.",
        reality: 'Two concurrent deliveries can both pass the check; only an atomic insert in the same transaction as the effect is safe.',
      },
    ],
    models: ['assume-it-happens-twice', 'invariants-first', 'where-is-the-state'],
  },
}
