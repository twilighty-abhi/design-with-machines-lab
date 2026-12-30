import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l5c.ts'

export const lesson: Lesson = {
  id: 'l5-message-queues',
  moduleId: 'l5-m24-message-queues',
  title: 'Message queues and delivery guarantees',
  minutes: 14,
  glossary: ['sd-message-queue', 'sd-at-least-once', 'sd-visibility-timeout', 'sd-dead-letter-queue', 'sd-poison-message', 'sd-inbox-pattern', 'sd-consumer-group'],
  objectives: [
    'Explain what a broker adds over direct calls: decoupling, buffering and fan-out',
    'Distinguish at-most-once from at-least-once delivery by where the acknowledgement happens',
    'Write idempotent consumers that turn at-least-once delivery into exactly-once effects',
    'Handle poison messages with bounded retries and a dead-letter queue',
    'Recognize the shape of a NATS JetStream consumer in Go',
  ],
  skills: ['backend', 'distributed'],
  intro: md(
    "A message queue (or broker: RabbitMQ, Kafka, NATS JetStream, Amazon SQS) sits between services. The producer publishes a message and moves on; consumers receive it when they are ready. That buys **decoupling** (the producer doesn't know who consumes), **buffering** (a traffic spike waits in the queue instead of overloading the consumer) and **fan-out** (several services react to the same event).",
    "What it cannot buy is *exactly once* delivery over an unreliable network. A consumer can crash after doing the work but before telling the broker. The broker must then choose: redeliver (at-least-once, possible duplicates) or not (at-most-once, possible loss). Almost every system picks at-least-once and makes consumers **idempotent**. That one idea is the core of this lesson.",
  ),
  analogy: md(
    "A broker is a registered-mail counter. The courier keeps trying to deliver a parcel until someone signs for it (the ack). If you take the parcel inside and faint before signing, the courier comes back tomorrow with it again, so you keep a list of tracking numbers you have already unpacked. A parcel that cannot be delivered after several tries goes to the dead-letter office for a human to look at.",
  ),
  visual: {
    spec: { kind: 'concept', props: { concept: 'message-queue' } },
    caption: md(
      "Partitions feed a consumer group. Keep **commit after** selected with the crash on and commit every 10 messages: after the rebalance the replacement consumer re-reads from the last committed offset and processes some messages **twice**. Switch to **commit before**: no duplicates, but the message in flight is **lost**. Raise the poison rate to see retries block a partition and then land in the dead-letter queue. This is a conceptual simulation; the assumptions are listed under it.",
    ),
  },
  internals: md(
    "### Delivery guarantees come from when you ack",
    "- **At-most-once**: acknowledge (or commit the offset) *before* processing. A crash mid-processing loses the message, but it is never processed twice. Acceptable for metrics samples or presence pings.\n- **At-least-once**: acknowledge *after* processing succeeds. A crash between the work and the ack causes a redelivery, so the work may run twice. The default for anything that matters.\n- **Exactly-once effects**: at-least-once delivery plus an idempotent consumer. Some brokers offer deduplication windows or transactions that help, but end-to-end you still need idempotency at the side effect.",
    "### Acks, redelivery and visibility timeouts",
    "Queue-style brokers (RabbitMQ, SQS, JetStream consumers) keep a delivered message *in flight* until it is acked. If no ack arrives within a timeout (SQS calls it the visibility timeout, JetStream `AckWait`), it is delivered again. A **nack** asks for redelivery right away or after a delay. Log-style brokers (Kafka) instead store an **offset** per consumer group; committing an offset acknowledges everything before it.",
    "### Idempotent consumers",
    "Give every message a stable ID chosen by the producer (an order ID, an event UUID). The consumer records the IDs it has applied in the **same transaction** as the effect, for example a `processed_messages(id PRIMARY KEY)` table: `INSERT ... ON CONFLICT DO NOTHING`, and if no row was inserted, it's a duplicate, so ack and skip. An in-memory set (as in the example) is only correct for a single process that never restarts.",
    "### Poison messages and dead-letter queues",
    "A message that always fails (bad payload, a bug) would otherwise be retried forever, and on an ordered partition it blocks everything behind it. Count attempts (brokers expose a delivery count) and after N failures move it to a **dead-letter queue** (DLQ) with the error attached. Alert on DLQ growth; somebody must look.",
    "### Consumer groups and ordering",
    "Consumers in the same group share the work: each message goes to one of them. Different groups each get every message (fan-out). Ordering is only guaranteed within a partition or ordered stream; route messages that must stay in order (all events for one order) by a key to the same partition.",
  ),
  deepDive: md(
    "### NATS JetStream in Go (static)",
    "`github.com/nats-io/nats.go` provides core NATS (fire-and-forget pub/sub, at-most-once) and the `jetstream` package for persistent streams with acks:",
    fence(`nc, err := nats.Connect(nats.DefaultURL)
if err != nil {
	return err
}
defer nc.Drain()

js, err := jetstream.New(nc)
if err != nil {
	return err
}

// Publish with a message ID: the stream drops duplicates within its dedup window.
_, err = js.Publish(ctx, "orders.created", payload, jetstream.WithMsgID(orderID))

cons, err := js.CreateOrUpdateConsumer(ctx, "ORDERS", jetstream.ConsumerConfig{
	Durable:    "billing",
	AckPolicy:  jetstream.AckExplicitPolicy,
	MaxDeliver: 5,
})
if err != nil {
	return err
}
cc, err := cons.Consume(func(msg jetstream.Msg) {
	if err := handle(ctx, msg.Data()); err != nil {
		msg.NakWithDelay(10 * time.Second) // redeliver later
		return
	}
	msg.Ack()
})
if err != nil {
	return err
}
defer cc.Stop()`),
    "Every broker has the same three knobs under different names: when you ack, how long until an unacked message is redelivered, and how many deliveries before giving up.",
    "### Queue or log?",
    "Queue-style brokers delete a message once it is acked and are good at work distribution with per-message retries. Log-style brokers (Kafka, JetStream streams with limits retention) keep messages for a retention period, so new consumers can replay history, at the cost of offset management and per-partition head-of-line blocking.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"errors"
	"fmt"
)

type Message struct {
	ID       string
	Amount   int
	Attempts int
}

// Broker is a toy at-least-once queue: a received message stays "in flight"
// until it is acked; unacked messages are redelivered.
type Broker struct {
	queue       []Message
	inflight    map[string]Message
	dead        []Message
	maxAttempts int
}

func (b *Broker) Publish(m Message) { b.queue = append(b.queue, m) }

func (b *Broker) Receive() (Message, bool) {
	if len(b.queue) == 0 {
		return Message{}, false
	}
	m := b.queue[0]
	b.queue = b.queue[1:]
	m.Attempts++
	b.inflight[m.ID] = m
	return m, true
}

func (b *Broker) Ack(id string) { delete(b.inflight, id) }

// Nack requeues a failed message, or dead-letters it after maxAttempts.
func (b *Broker) Nack(id string) {
	m := b.inflight[id]
	delete(b.inflight, id)
	if m.Attempts >= b.maxAttempts {
		b.dead = append(b.dead, m)
		return
	}
	b.queue = append(b.queue, m)
}

// Timeout simulates the visibility timeout: unacked messages go back.
func (b *Broker) Timeout() int {
	n := 0
	for id, m := range b.inflight {
		b.queue = append(b.queue, m)
		delete(b.inflight, id)
		n++
	}
	return n
}

// Consumer is idempotent: it remembers which message IDs it has applied.
type Consumer struct {
	applied map[string]bool
	balance int
}

func (c *Consumer) Handle(m Message) (duplicate bool, err error) {
	if c.applied[m.ID] {
		return true, nil
	}
	if m.Amount < 0 {
		return false, errors.New("invalid amount")
	}
	c.balance += m.Amount
	c.applied[m.ID] = true
	return false, nil
}

func main() {
	b := &Broker{inflight: map[string]Message{}, maxAttempts: 2}
	c := &Consumer{applied: map[string]bool{}}
	b.Publish(Message{ID: "pay-1", Amount: 10})
	b.Publish(Message{ID: "pay-2", Amount: 5})
	b.Publish(Message{ID: "pay-3", Amount: -1})

	crashed := false
	for {
		m, ok := b.Receive()
		if !ok {
			if b.Timeout() == 0 {
				break
			}
			fmt.Println("timeout: redelivering unacked messages")
			continue
		}
		dup, err := c.Handle(m)
		switch {
		case err != nil:
			fmt.Printf("%s attempt %d: %v\\n", m.ID, m.Attempts, err)
			b.Nack(m.ID)
		case m.ID == "pay-1" && !crashed:
			crashed = true
			fmt.Println(m.ID, "applied, consumer crashed before ack")
		case dup:
			fmt.Println(m.ID, "duplicate, skipped and acked")
			b.Ack(m.ID)
		default:
			fmt.Println(m.ID, "applied and acked")
			b.Ack(m.ID)
		}
	}
	fmt.Println("balance:", c.balance)
	fmt.Println("dead letters:", len(b.dead), b.dead[0].ID)
}`,
    expectedOutput: `pay-1 applied, consumer crashed before ack
pay-2 applied and acked
pay-3 attempt 1: invalid amount
pay-3 attempt 2: invalid amount
timeout: redelivering unacked messages
pay-1 duplicate, skipped and acked
balance: 15
dead letters: 1 pay-3`,
  },
  walkthrough: [
    { lines: [14, 34], text: "The toy broker keeps a queue and an in-flight set. `Receive` moves a message to in-flight and counts the delivery attempt, as a real broker's delivery counter would." },
    { lines: [36, 58], text: "`Ack` forgets the message. `Nack` requeues it, or dead-letters it once it has used up `maxAttempts`. `Timeout` plays the visibility timeout: anything still unacked goes back on the queue." },
    { lines: [60, 76], text: "The consumer is idempotent: it records applied IDs and treats a repeat as a no-op. In production, that record and the balance update must commit in the same database transaction." },
    { lines: [85, 94], text: "The consumer loop. When the queue is empty, the simulated visibility timeout puts unacked messages back; when nothing is left in flight either, the loop ends." },
    { lines: [95, 102], text: "`pay-1` is applied but the consumer \"crashes\" before acking, so it stays in flight. `pay-3` has an invalid amount: it fails, is retried once and is dead-lettered after 2 attempts." },
    { lines: [103, 112], text: "The redelivered `pay-1` is recognized as a duplicate and acked without applying it again, so the balance is 15, not 25. The poison message waits in the DLQ for a human." },
  ],
  mistakes: [
    {
      title: 'Acking before the work is done',
      wrong: `cons.Consume(func(msg jetstream.Msg) {
	msg.Ack()
	sendInvoice(msg.Data()) // crash here = invoice never sent
})`,
      right: `cons.Consume(func(msg jetstream.Msg) {
	if err := sendInvoice(msg.Data()); err != nil {
		msg.Nak()
		return
	}
	msg.Ack()
})`,
      explanation: "Acking first silently turns the queue into at-most-once: any failure or crash during processing loses the message. Ack only after the effect is durable.",
    },
    {
      title: 'Assuming each message arrives exactly once',
      wrong: `func onPayment(p Payment) error {
	_, err := db.Exec("UPDATE accounts SET balance = balance + $1 WHERE id = $2", p.Amount, p.Account)
	return err // a redelivery credits the account twice
}`,
      right: `func onPayment(ctx context.Context, p Payment) error {
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	res, err := tx.ExecContext(ctx, "INSERT INTO processed_messages (id) VALUES ($1) ON CONFLICT DO NOTHING", p.MessageID)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return nil // duplicate: already applied
	}
	if _, err := tx.ExecContext(ctx, "UPDATE accounts SET balance = balance + $1 WHERE id = $2", p.Amount, p.Account); err != nil {
		return err
	}
	return tx.Commit()
}`,
      explanation: "With at-least-once delivery, duplicates are normal, not exotic. Recording the message ID and applying the effect in one transaction makes the handler idempotent.",
    },
    {
      title: 'Retrying poison messages forever',
      wrong: `if err := handle(msg); err != nil {
	msg.Nak() // a malformed payload fails every time, forever
}`,
      right: `if err := handle(msg); err != nil {
	md, _ := msg.Metadata()
	if md != nil && md.NumDelivered >= 5 {
		deadLetter(msg, err) // park it with the error, alert a human
		msg.Term()          // tell the broker never to redeliver it
		return
	}
	msg.NakWithDelay(backoff(md))
}`,
      explanation: "Some failures are permanent. Unbounded retries burn CPU, flood logs and, on ordered streams, block every message behind the poison one. Cap attempts and move the message aside. (In JetStream, `MaxDeliver` on the consumer also caps redeliveries.)",
    },
  ],
  bestPractices: [
    "Default to at-least-once: ack after the effect is committed.",
    "Give every message a producer-assigned ID and make consumers idempotent by recording processed IDs in the same transaction as the effect.",
    "Bound retries with backoff, then dead-letter with the error attached, and alert on dead-letter growth.",
    "Partition by a key when order matters, and only rely on ordering within a partition.",
    "Keep handlers short relative to the ack timeout, or extend the deadline (JetStream `InProgress`) for long work.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'A consumer commits its offset **before** processing each message, then crashes halfway through one. After restart, what happens to that message?',
      options: [
        'It is processed again (a duplicate)',
        'It is lost: the committed offset is already past it',
        'The broker detects the crash and rolls the offset back',
        'It goes to the dead-letter queue',
      ],
      answer: 1,
      explanation: "Commit-before-process is at-most-once. The restarted consumer resumes after the committed offset and never sees the message again.",
    },
    {
      kind: 'mcq',
      prompt: 'Which combination gives exactly-once *effects* in practice?',
      options: [
        'At-most-once delivery and fast consumers',
        'At-least-once delivery and an idempotent consumer',
        'A single partition',
        'Acking every message twice',
      ],
      answer: 1,
      explanation: "Redelivery guarantees nothing is lost; idempotency makes the duplicates harmless.",
    },
    {
      kind: 'predict',
      prompt: 'An idempotent consumer receives this stream of deliveries (including redeliveries). What does it print?',
      code: `package main

import "fmt"

func main() {
	deliveries := []string{"m1", "m2", "m1", "m3", "m2", "m1"}
	seen := map[string]bool{}
	applied := 0
	for _, id := range deliveries {
		if seen[id] {
			continue
		}
		seen[id] = true
		applied++
	}
	fmt.Println(len(deliveries), applied)
}`,
      answer: '6 3',
      explanation: "Six deliveries, three distinct message IDs. Duplicates are acknowledged but not re-applied.",
    },
    {
      kind: 'findbug',
      prompt: 'This consumer is meant to be at-least-once. Click the line that breaks that guarantee.',
      code: `func consume(ctx context.Context, q Queue) {
	for {
		msg, err := q.Receive(ctx)
		if err != nil {
			return
		}
		q.Ack(msg.ID)
		if err := handle(ctx, msg); err != nil {
			log.Printf("handle %s: %v", msg.ID, err)
		}
	}
}`,
      bugLines: [7],
      explanation: "Acking before `handle` runs means a failure or crash loses the message. Ack after `handle` succeeds, and nack (or let it time out) on error.",
    },
  ],
  exercises: [
    {
      id: 'l5-message-queues-ex1',
      title: 'An idempotent consumer with a dead-letter policy',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "The queue delivers at least once: the same `ID` may arrive several times, and `Attempt` counts deliveries of that ID starting at 1. Implement `Consumer.Handle` so that:",
        "1. A message whose ID was already applied returns `Ack` and does **not** change `Balance`.\n2. A message with a negative `Amount` is a processing failure: return `Retry` while `Attempt < MaxAttempts`; on the attempt that reaches `MaxAttempts`, append the ID to `DeadLetters` and return `Dead`. Failures never change `Balance`.\n3. Otherwise add `Amount` to `Balance`, remember the ID, and return `Ack`.",
        "A zero-value `applied` map must work (initialize it lazily).",
      ),
      starter: `package main

import "fmt"

// Delivery is one delivery of a message. The same ID can be delivered more
// than once; Attempt counts deliveries of this ID, starting at 1.
type Delivery struct {
	ID      string
	Amount  int
	Attempt int
}

type Action string

const (
	Ack   Action = "ack"   // done: remove the message
	Retry Action = "retry" // failed: deliver it again later
	Dead  Action = "dead"  // failed too often: move it to the dead-letter queue
)

type Consumer struct {
	MaxAttempts int
	Balance     int
	DeadLetters []string
	applied     map[string]bool
}

// Handle applies a payment exactly once per message ID, even though the
// queue delivers at least once. Negative amounts are processing failures.
func (c *Consumer) Handle(d Delivery) Action {
	// TODO: skip IDs that were already applied (still ack them), retry
	// failures until MaxAttempts, then dead-letter them.
	c.Balance += d.Amount
	return Ack
}

func main() {
	c := &Consumer{MaxAttempts: 3}
	fmt.Println(c.Handle(Delivery{ID: "a", Amount: 10, Attempt: 1}))
	fmt.Println(c.Handle(Delivery{ID: "a", Amount: 10, Attempt: 2}))
	fmt.Println(c.Balance)
}`,
      solution: `package main

import "fmt"

// Delivery is one delivery of a message. The same ID can be delivered more
// than once; Attempt counts deliveries of this ID, starting at 1.
type Delivery struct {
	ID      string
	Amount  int
	Attempt int
}

type Action string

const (
	Ack   Action = "ack"   // done: remove the message
	Retry Action = "retry" // failed: deliver it again later
	Dead  Action = "dead"  // failed too often: move it to the dead-letter queue
)

type Consumer struct {
	MaxAttempts int
	Balance     int
	DeadLetters []string
	applied     map[string]bool
}

// Handle applies a payment exactly once per message ID, even though the
// queue delivers at least once. Negative amounts are processing failures.
func (c *Consumer) Handle(d Delivery) Action {
	if c.applied == nil {
		c.applied = make(map[string]bool)
	}
	if c.applied[d.ID] {
		return Ack // duplicate delivery: already applied, just ack it again
	}
	if d.Amount < 0 {
		if d.Attempt >= c.MaxAttempts {
			c.DeadLetters = append(c.DeadLetters, d.ID)
			return Dead
		}
		return Retry
	}
	c.Balance += d.Amount
	c.applied[d.ID] = true
	return Ack
}

func main() {
	c := &Consumer{MaxAttempts: 3}
	fmt.Println(c.Handle(Delivery{ID: "a", Amount: 10, Attempt: 1}))
	fmt.Println(c.Handle(Delivery{ID: "a", Amount: 10, Attempt: 2}))
	fmt.Println(c.Balance)
}`,
      hints: [
        "Check `c.applied[d.ID]` first; reading a nil map is fine, but writing needs `c.applied = make(map[string]bool)`.",
        "For failures compare `d.Attempt >= c.MaxAttempts` to decide between `Retry` and `Dead`.",
        "Only mark the ID as applied after the balance change, never for failures.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"slices"
	"testing"
)

func TestAppliesOnce(t *testing.T) {
	c := &Consumer{MaxAttempts: 3}
	for attempt := 1; attempt <= 3; attempt++ {
		if got := c.Handle(Delivery{ID: "pay-1", Amount: 10, Attempt: attempt}); got != Ack {
			t.Fatalf("delivery %d of pay-1: action %q, want %q", attempt, got, Ack)
		}
	}
	c.Handle(Delivery{ID: "pay-2", Amount: 5, Attempt: 1})
	if c.Balance != 15 {
		t.Fatalf("Balance = %d, want 15 (pay-1 applied once, pay-2 once)", c.Balance)
	}
}

func TestRetriesThenDeadLetters(t *testing.T) {
	c := &Consumer{MaxAttempts: 3}
	want := []Action{Retry, Retry, Dead}
	for i, w := range want {
		if got := c.Handle(Delivery{ID: "bad", Amount: -1, Attempt: i + 1}); got != w {
			t.Fatalf("attempt %d: action %q, want %q", i+1, got, w)
		}
	}
	if !slices.Equal(c.DeadLetters, []string{"bad"}) {
		t.Fatalf("DeadLetters = %v, want [bad]", c.DeadLetters)
	}
	if c.Balance != 0 {
		t.Fatalf("Balance = %d, want 0: failed messages must not change state", c.Balance)
	}
}

func TestZeroValueConsumerWorks(t *testing.T) {
	c := &Consumer{MaxAttempts: 1}
	if got := c.Handle(Delivery{ID: "x", Amount: 1, Attempt: 1}); got != Ack {
		t.Fatalf("action %q, want %q", got, Ack)
	}
}` },
      expectedOutputDescription: 'All three tests pass: duplicates are acked without effect, failures retry then dead-letter.',
    },
  ],
  summary: [
    'Brokers decouple producers from consumers, buffer bursts and fan events out.',
    'Ack before processing = at-most-once (loss); ack after = at-least-once (duplicates).',
    'Exactly-once effects = at-least-once delivery + idempotent consumers keyed by message ID.',
    'Cap retries and send poison messages to a dead-letter queue that someone watches.',
    'Ordering holds only within a partition or ordered stream; partition by key when it matters.',
  ],
  furtherReading: [
    { title: 'NATS docs: JetStream consumers', url: 'https://docs.nats.io/nats-concepts/jetstream/consumers', kind: 'official' },
    { title: 'nats.go jetstream package', url: 'https://pkg.go.dev/github.com/nats-io/nats.go/jetstream', kind: 'package' },
    { title: 'Amazon SQS: visibility timeout', url: 'https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/sqs-visibility-timeout.html', kind: 'official' },
    { title: 'RabbitMQ: Consumer acknowledgements and publisher confirms', url: 'https://www.rabbitmq.com/docs/confirms', kind: 'official' },
  ],
  thinking: {
    model:
      'A broker is a durable buffer between services that do not have to be up at the same time. The guarantee you get depends on one moment: when the consumer says "done". Ack too early and you lose messages; ack after the work and you get duplicates, which you then make harmless.',
    questions: [
      'Does the producer need an answer now, or just to know the message is safely stored?',
      'When does the consumer acknowledge, before or after the effect is durable?',
      'What happens if the same message is processed twice?',
      'What happens to a message that fails every time?',
      'Does order matter, and if so, per what key?',
    ],
    approach: [
      'Pick at-least-once by default: ack only after the work is committed.',
      'Make the consumer idempotent by recording processed message IDs in the same transaction as the effect.',
      'Cap retries with backoff and route repeat failures to a dead-letter queue with an alert.',
      'If order matters, partition by the entity key and process each partition in order.',
      'Monitor consumer lag; it is the queue telling you consumers cannot keep up.',
    ],
    rulesOfThumb: [
      'Exactly-once delivery is not available end to end; exactly-once effects are, with idempotency.',
      'A dead-letter queue nobody watches is just a slower way to lose data.',
      'Global ordering kills throughput; ask for ordering only per key.',
    ],
    misconceptions: [
      {
        myth: 'The broker guarantees each message is handled exactly once.',
        reality: 'Brokers redeliver after timeouts or crashes; consumers must handle duplicates.',
      },
    ],
    models: ['assume-it-happens-twice', 'everything-is-a-queue', 'what-if-it-fails'],
  },
}
