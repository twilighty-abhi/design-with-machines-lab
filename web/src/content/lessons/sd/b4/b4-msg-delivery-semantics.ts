import type { Lesson } from '../../../../types/content.ts'
import { fence, md } from './md.ts'

export const lesson: Lesson = {
  id: 'b4-msg-delivery-semantics',
  moduleId: 'b4-m7-messaging',
  title: 'Delivery semantics and the exactly-once myth',
  minutes: 18,
  objectives: [
    'Locate every point where a message can be lost or duplicated between producer, broker and consumer',
    'Define at-most-once, at-least-once and effectively-once processing precisely',
    'Show how the order of "process" and "acknowledge" decides the guarantee',
    'Explain what Kafka\'s idempotent producer and transactions do guarantee, and where the guarantee ends',
    'Build effectively-once processing from at-least-once delivery plus idempotence or atomic offset commits',
  ],
  skills: ['distributed', 'backend'],
  glossary: ['sd-at-most-once', 'sd-at-least-once', 'sd-exactly-once', 'sd-idempotency', 'sd-message-queue', 'sd-log-based-broker', 'sd-inbox-pattern', 'sd-dead-letter-queue', 'sd-consumer-lag', 'sd-visibility-timeout'],
  intro: md(
    "Messaging systems advertise delivery guarantees: at-most-once, at-least-once, exactly-once. The first two are about **delivery**; the interesting one is really about **effects**. A network cannot guarantee that a message is delivered exactly once to a consumer that may crash, because acknowledgements can be lost just like requests (`b4-fund-failure-models`). What systems can guarantee is that the **effect** of each message is applied exactly once, by combining retries with deduplication or with atomic commits.",
    "This lesson walks the path of one message, marks every loss and duplication point, and shows which ordering of steps produces which guarantee, including what Kafka's \"exactly-once semantics\" covers and where your own code takes over.",
  ),
  analogy: md(
    "A courier delivering parcels that need a signature. If the courier leaves the parcel at the door without waiting for a signature, some parcels are lost (at most once). If the courier redelivers until they get a signature, a parcel whose signature slip blew away is delivered twice (at least once). \"Exactly once\" happens only if the recipient checks the parcel number against a list of parcels already received and refuses duplicates: the recipient, not the courier, makes it exactly once.",
  ),
  visual: {
    spec: { kind: 'concept', props: { concept: 'message-queue' } },
    caption: md(
      "Producers, a broker and consumers. Follow a message through publish, store, deliver, process and acknowledge, and see where a lost acknowledgement causes redelivery. A **model** of a generic broker.",
    ),
  },
  moreVisuals: [
    {
      spec: { kind: 'dist', props: { experiment: 'backpressure' } },
      caption: md(
        "When consumers fall behind, a bounded queue either blocks producers or drops messages. \"Drop when full\" is at-most-once by policy; blocking keeps at-least-once but pushes the slowdown upstream. **Simulation.**",
      ),
    },
  ],
  internals: md(
    "### Where messages are lost or duplicated",
    fence(`producer --publish--> broker --deliver--> consumer --effect--> database
   (1) publish lost        (3) delivery lost    (5) crash after effect,
   (2) ack lost: producer      / redelivered        before ack: redelivered
       retries -> duplicate (4) broker loses     (6) ack before effect,
                               unreplicated msg     crash: lost`, 'text'),
    "Every arrow is a network call or a crash window. Producers that retry after a lost ack (2) create duplicates in the broker; brokers that acknowledge before replicating (4) can lose messages on failover; consumers that crash between the effect and the acknowledgement (5) get the message again.",
    "### The three guarantees, precisely",
    "- **At-most-once**: each message is processed zero or one times. Achieved by acknowledging (committing the offset) **before** processing, and by producers not retrying. Loss is possible; duplicates are not. Fine for metrics samples, telemetry, and anything where a newer message soon supersedes an older one.\n- **At-least-once**: each message is processed one or more times. Achieved by producers retrying until acknowledged and consumers acknowledging **after** processing. Duplicates are possible; loss is not (given a durable broker). This is the default you should assume.\n- **Exactly-once effect** (often called effectively-once): the observable effect of each message happens once, even if delivery happened several times. Achieved by at-least-once delivery **plus** either an idempotent effect (dedup by message id, conditional or naturally idempotent writes, `b4-msg-inbox-dedup`) or by committing the effect and the consumer position **in the same transaction**.",
    "### Kafka's exactly-once semantics",
    "- **Idempotent producer** (`enable.idempotence=true`, the default since Kafka 3.0, with `acks=all`): the broker deduplicates producer retries per partition using a producer id and sequence numbers. This removes duplicates of type (2) within a producer session.\n- **Transactions** (`transactional.id`): a producer can write to several partitions **and** commit consumer offsets (`sendOffsetsToTransaction`) atomically. Consumers reading with `isolation.level=read_committed` see only committed transactional writes. This gives exactly-once for **read-process-write pipelines that stay inside Kafka** (Kafka Streams uses it via `processing.guarantee=exactly_once_v2`).\n- **Where it ends**: an effect outside Kafka (a database write, an email, a payment API call) is not part of the Kafka transaction. For those, use an idempotent effect or store the consumed offset in the same database transaction as the effect.",
    "### Other brokers",
    "- **RabbitMQ**: publisher confirms (broker acknowledges the publish) and consumer acknowledgements; unacknowledged messages are redelivered with a `redelivered` flag. At-least-once with both enabled.\n- **Amazon SQS standard queues**: at-least-once, best-effort ordering; a received message becomes invisible for the **visibility timeout** and reappears if not deleted. **FIFO queues** add exactly-once *processing* within a 5-minute deduplication interval, using a deduplication id: a bounded window, not a forever guarantee.",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Effectively-once payment notifications',
        design: {
          nodes: [
            { id: 'svc', kind: 'go-service', label: 'Payments (producer)', x: 120, y: 300, config: { producer: 'acks=all, idempotent' } },
            { id: 'kafka', kind: 'kafka', label: 'Kafka: payments', x: 400, y: 300, replicas: 3, config: { 'min.insync.replicas': 2 } },
            { id: 'cons', kind: 'worker', label: 'Ledger consumer (Go)', x: 680, y: 300, replicas: 2 },
            { id: 'db', kind: 'postgres', label: 'Ledger DB', x: 900, y: 160, config: { tables: 'entries, consumer_offsets / processed_ids' } },
            { id: 'email', kind: 'external-api', label: 'Email provider', x: 900, y: 460, config: { idempotency: 'message id as key' } },
          ],
          edges: [
            { id: 'e1', from: 'svc', to: 'kafka', protocol: 'kafka' },
            { id: 'e2', from: 'kafka', to: 'cons', protocol: 'kafka', async: true },
            { id: 'e3', from: 'cons', to: 'db', protocol: 'sql', label: 'effect + offset, one tx' },
            { id: 'e4', from: 'cons', to: 'email', protocol: 'https', label: 'idempotency key' },
          ],
          flows: [
            {
              id: 'f1', name: 'Consume one payment event',
              steps: [
                { edge: 'e1', note: 'Producer retries are deduplicated by the broker (idempotent producer); acks=all waits for in-sync replicas.' },
                { edge: 'e2', note: 'The consumer polls; after a crash it may get this record again.' },
                { edge: 'e3', note: 'BEGIN; insert ledger entry; upsert (partition, offset) or the message id; COMMIT. A redelivery finds the offset/id already recorded and is skipped.' },
                { edge: 'e4', note: 'The email is outside the transaction: send it with the message id as the provider\'s idempotency key, or accept a rare duplicate.' },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "Delivery is at-least-once everywhere; exactly-once appears only where the effect is either transactional with the position or idempotent by id. Each side effect needs its own answer.",
    ),
  },
  tradeoffs: md(
    "- **At-most-once**: lowest latency and simplest; acceptable only when losing a message is harmless.\n- **At-least-once + idempotent consumers**: the general-purpose choice; costs a dedup store (or naturally idempotent operations) and its retention policy.\n- **Atomic effect + offset in the consumer's database**: precise and simple to reason about; ties consumer offsets to one database, so the broker's own offset tracking becomes secondary (you seek to the stored offset on startup).\n- **Kafka transactions**: exactly-once within Kafka pipelines; adds latency (transaction commits, read_committed consumers wait for the last stable offset) and operational complexity; does not cover external effects.\n- **Synchronous replication on the broker** (`acks=all`, `min.insync.replicas`): prevents loss on broker failover at the cost of publish latency and availability when too few replicas are in sync.",
  ),
  example: {
    runnable: true,
    code: `package main

import "fmt"

// A partition of 5 messages, each adding 10 to a balance.
var partition = []int{10, 10, 10, 10, 10}

type Strategy int

const (
	CommitFirst  Strategy = iota // commit offset, then process: at-most-once
	ProcessFirst                 // process, then commit offset: at-least-once
	Atomic                       // effect and offset in one transaction: effectively once
)

var names = []string{"commit then process", "process then commit", "atomic effect+offset"}

// Store is the consumer's database. For Atomic, the offset lives here too.
type Store struct {
	balance int
	offset  int // only used by Atomic
}

// run consumes the partition; the consumer crashes once, right after
// handling message crashAt (between its two steps), then restarts.
func run(s Strategy, crashAt int) {
	db := &Store{}
	brokerOffset := 0 // committed consumer offset kept by the broker
	crashed := false

	for {
		start := brokerOffset
		if s == Atomic {
			start = db.offset
		}
		if start >= len(partition) {
			break
		}
		restart := false
		for i := start; i < len(partition); i++ {
			switch s {
			case CommitFirst:
				brokerOffset = i + 1
				if i == crashAt && !crashed {
					crashed, restart = true, true
				} else {
					db.balance += partition[i]
				}
			case ProcessFirst:
				db.balance += partition[i]
				if i == crashAt && !crashed {
					crashed, restart = true, true
				} else {
					brokerOffset = i + 1
				}
			case Atomic:
				// BEGIN; apply effect; store offset; COMMIT (all or nothing)
				db.balance += partition[i]
				db.offset = i + 1
			}
			if restart {
				break
			}
		}
	}
	fmt.Printf("%-22s balance=%d (want 50)\\n", names[s], db.balance)
}

func main() {
	for s := CommitFirst; s <= Atomic; s++ {
		run(s, 2)
	}
}`,
    expectedOutput: `commit then process    balance=40 (want 50)
process then commit    balance=60 (want 50)
atomic effect+offset   balance=50 (want 50)`,
  },
  walkthrough: [
    { lines: [5, 16], text: "Five messages, each adding 10. Three consumer strategies that differ only in the order of \"apply the effect\" and \"record the position\"." },
    { lines: [18, 22], text: "The consumer's database. Only the atomic strategy keeps the consumed offset here, next to the effect." },
    { lines: [24, 38], text: "On every (re)start the consumer resumes from its committed position: the broker's committed offset for the first two strategies, the database's for the atomic one." },
    { lines: [42, 48], text: "**Commit then process**: the offset for message 2 is committed, then the consumer crashes before applying it. After restart it resumes at 3. Message 2's effect is lost: at-most-once." },
    { lines: [49, 55], text: "**Process then commit**: message 2 is applied, then the consumer crashes before committing. After restart it resumes at 2 and applies it again: at-least-once, here a duplicate credit." },
    { lines: [56, 59], text: "**Atomic**: the effect and the new offset are written in one database transaction. A crash before COMMIT loses both, so the message is simply redone; a crash after keeps both. There is no window in between, so every effect happens once." },
    { lines: [69, 73], text: "Run all three with the crash at message 2: 40, 60, 50." },
  ],
  failureExperiment: {
    spec: { kind: 'dist', props: { experiment: 'idempotency' } },
    instructions: md(
      "A lost acknowledgement is the root of every duplicate. **Simulation** of a payment API; treat the client as a producer or broker redelivering a message.",
      "1. Idempotency key **off**, play. **Expect:** the first response (the ack) is lost, the client retries, and the ledger shows a duplicate charge. That is at-least-once delivery without idempotent processing.\n2. Turn the key **on**. **Expect:** the retry returns the stored result; one charge. That is at-least-once delivery with an exactly-once effect.\n3. Press **Make the next charge slow** so processing outlasts the client timeout. **Expect without key:** two concurrent executions. With key: a 409 \"in progress\", then the stored result. A broker's visibility timeout that is shorter than processing time causes exactly this.\n4. Add 20% loss. Count duplicates with the key off. Could the broker have prevented them? (No: it cannot tell a lost ack from a lost message.)",
    ),
  },
  production: md(
    "- **Assume at-least-once** for every consumer and make processing idempotent; treat any stronger claim as covering only the part of the pipeline it names.\n- **Commit offsets after processing**, and never hand messages to other goroutines and let auto-commit advance the offset before they finish.\n- **Producers**: `acks=all`, idempotence on, and a replication factor of 3 with `min.insync.replicas=2` for data you cannot lose.\n- **Set visibility timeouts and max-poll intervals above processing time**, or extend them while working, or messages are redelivered to a second consumer while the first is still processing.\n- **Route poison messages to a dead-letter queue** after a bounded number of attempts, so at-least-once does not mean \"forever\" (`b4-msg-ordering-partitions`).\n- **Monitor consumer lag, redelivery counts and dedup hits**: they show how often the duplicate path is exercised.",
  ),
  mistakes: [
    {
      title: 'Believing "exactly-once" in the broker covers your database writes',
      explanation: "Kafka transactions make a consume-transform-produce step atomic within Kafka. If your consumer also inserts into PostgreSQL or calls an API, that effect is outside the transaction: a crash after the insert and before the Kafka commit redelivers the record and the insert runs again. Make the external effect idempotent or store the offset in the same database transaction.",
    },
    {
      title: 'Acknowledging before the work is durable',
      wrong: `for msg := range deliveries {
	msg.Ack(false)       // acknowledged...
	go process(msg.Body) // ...but processing can still fail or crash
}`,
      right: `for msg := range deliveries {
	if err := process(msg.Body); err != nil {
		msg.Nack(false, true) // requeue (or dead-letter after N attempts)
		continue
	}
	msg.Ack(false) // only after the effect is committed
}`,
      explanation: "Acknowledging first turns an at-least-once broker into at-most-once processing: any crash or error after the ack loses the message. Acknowledge after the effect is durable (the method names follow the RabbitMQ Go client's `Delivery`).",
    },
    {
      title: 'Using a deduplication window as a forever guarantee',
      explanation: "SQS FIFO deduplicates within 5 minutes; a Kafka idempotent producer deduplicates within one producer session and partition. A retry that arrives after the window, or from a restarted producer with a new id, is not deduplicated. End-to-end idempotence keyed by a business id is what holds forever.",
    },
  ],
  bestPractices: [
    "Say \"at-least-once delivery with idempotent processing\" instead of \"exactly-once\".",
    "Acknowledge or commit offsets only after the effect is durable.",
    "Make each effect idempotent by message id, or commit it atomically with the consumed position.",
    "Configure producers for durability: acks=all, idempotence, adequate in-sync replicas.",
    "Bound retries and dead-letter poison messages; monitor lag and redeliveries.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: "A consumer commits its offset, then writes to the database, and crashes between the two. What guarantee does it provide?",
      options: ['At-most-once', 'At-least-once', 'Exactly-once', 'None at all'],
      answer: 0,
      explanation: "The offset says the message is done although its effect never happened. On restart the consumer moves past it: lost, never duplicated.",
    },
    {
      kind: 'mcq',
      prompt: "What does Kafka's idempotent producer prevent?",
      options: [
        'Consumers processing a record twice',
        'Duplicate records in a partition caused by the producer retrying a send whose acknowledgement was lost',
        'Records being lost when a broker fails',
        'Out-of-order processing across partitions',
      ],
      answer: 1,
      explanation: "The broker uses the producer id and per-partition sequence numbers to drop retried duplicates. Consumer-side duplicates still need consumer-side handling.",
    },
    {
      kind: 'predict',
      prompt: "A consumer records processed message ids in the same transaction as the effect. Message 2 is delivered twice. What is the final total?",
      code: `package main

import "fmt"

func main() {
	deliveries := []struct {
		id, amount int
	}{{1, 5}, {2, 7}, {2, 7}, {3, 1}}
	processed := map[int]bool{}
	total := 0
	for _, d := range deliveries {
		if processed[d.id] {
			continue
		}
		total += d.amount // effect
		processed[d.id] = true // same transaction as the effect
	}
	fmt.Println(total)
}`,
      answer: `13`,
      explanation: "5 + 7 + 1 = 13. The duplicate delivery of id 2 is skipped: at-least-once delivery, exactly-once effect.",
    },
    {
      kind: 'mcq',
      prompt: "An SQS consumer takes 90 s to process a message, but the visibility timeout is 30 s. What happens?",
      options: [
        'The message is deleted after 30 s',
        'The message becomes visible again and another consumer may process it concurrently',
        'SQS extends the timeout automatically',
        'The message moves to the dead-letter queue immediately',
      ],
      answer: 1,
      explanation: "After the visibility timeout an undeleted message is redelivered. Extend the timeout while processing (ChangeMessageVisibility) or set it above processing time, and be idempotent anyway.",
    },
  ],
  exercises: [
    {
      id: 'b4-msg-visibility-queue',
      title: 'An at-least-once queue with visibility timeouts',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement an SQS-style queue on a simulated clock:",
        "- `Send(body string) int`: append a message, return its id (1, 2, 3, …).\n- `Receive(now int) (Msg, bool)`: return the **oldest** message that is visible at `now` (not acknowledged, and either never received or its invisibility has ended: `now >= invisibleUntil`). Mark it invisible until `now + Timeout` and increment its `Receives` count. Return false if none is visible.\n- `Ack(id int) bool`: delete the message; return false if it does not exist (already acked).",
        "A message that is received but never acknowledged must be delivered again after the timeout: that is what makes the queue at-least-once.",
      ),
      starter: `package main

import "fmt"

type Msg struct {
	ID       int
	Body     string
	Receives int
}

type Queue struct {
	Timeout int
	msgs    []*entry
	nextID  int
}

type entry struct {
	Msg
	invisibleUntil int
	acked          bool
}

func (q *Queue) Send(body string) int {
	q.nextID++
	q.msgs = append(q.msgs, &entry{Msg: Msg{ID: q.nextID, Body: body}})
	return q.nextID
}

func (q *Queue) Receive(now int) (Msg, bool) {
	// TODO
	return Msg{}, false
}

func (q *Queue) Ack(id int) bool {
	// TODO
	return false
}

func main() {
	q := &Queue{Timeout: 30}
	q.Send("a")
	m, _ := q.Receive(0)
	_, ok := q.Receive(10)
	again, _ := q.Receive(30)
	fmt.Println(m.ID, ok, again.ID, again.Receives, q.Ack(1), q.Ack(1))
}`,
      solution: `package main

import "fmt"

type Msg struct {
	ID       int
	Body     string
	Receives int
}

type Queue struct {
	Timeout int
	msgs    []*entry
	nextID  int
}

type entry struct {
	Msg
	invisibleUntil int
	acked          bool
}

func (q *Queue) Send(body string) int {
	q.nextID++
	q.msgs = append(q.msgs, &entry{Msg: Msg{ID: q.nextID, Body: body}})
	return q.nextID
}

func (q *Queue) Receive(now int) (Msg, bool) {
	for _, e := range q.msgs {
		if e.acked || now < e.invisibleUntil {
			continue
		}
		e.invisibleUntil = now + q.Timeout
		e.Receives++
		return e.Msg, true
	}
	return Msg{}, false
}

func (q *Queue) Ack(id int) bool {
	for _, e := range q.msgs {
		if e.ID == id && !e.acked {
			e.acked = true
			return true
		}
	}
	return false
}

func main() {
	q := &Queue{Timeout: 30}
	q.Send("a")
	m, _ := q.Receive(0)
	_, ok := q.Receive(10)
	again, _ := q.Receive(30)
	fmt.Println(m.ID, ok, again.ID, again.Receives, q.Ack(1), q.Ack(1))
}`,
      hints: [
        "A fresh message has invisibleUntil 0, so it is visible at any now >= 0.",
        "Scan in send order and return the first visible, unacknowledged message.",
        "Ack marks the entry acknowledged; acknowledging twice returns false.",
      ],
      check: { type: 'test', testCode: `package main

import "testing"

func TestRedeliveryAfterTimeout(t *testing.T) {
	q := &Queue{Timeout: 30}
	id := q.Send("charge")
	m, ok := q.Receive(0)
	if !ok || m.ID != id || m.Receives != 1 {
		t.Fatalf("first receive = %+v %v", m, ok)
	}
	if _, ok := q.Receive(29); ok {
		t.Fatal("message visible again before the timeout")
	}
	m, ok = q.Receive(30)
	if !ok || m.ID != id || m.Receives != 2 {
		t.Fatalf("redelivery = %+v %v; want the same message with Receives 2", m, ok)
	}
}

func TestAckDeletes(t *testing.T) {
	q := &Queue{Timeout: 10}
	q.Send("a")
	m, _ := q.Receive(0)
	if !q.Ack(m.ID) {
		t.Fatal("ack failed")
	}
	if q.Ack(m.ID) {
		t.Fatal("second ack should return false")
	}
	if _, ok := q.Receive(100); ok {
		t.Fatal("acknowledged message delivered again")
	}
}

func TestOldestVisibleFirst(t *testing.T) {
	q := &Queue{Timeout: 10}
	a := q.Send("a")
	b := q.Send("b")
	c := q.Send("c")
	if m, _ := q.Receive(0); m.ID != a {
		t.Fatalf("got %d, want %d", m.ID, a)
	}
	if m, _ := q.Receive(1); m.ID != b {
		t.Fatalf("a is in flight; got %d, want %d", m.ID, b)
	}
	q.Ack(b)
	if m, _ := q.Receive(2); m.ID != c {
		t.Fatalf("got %d, want %d", m.ID, c)
	}
	if m, ok := q.Receive(10); !ok || m.ID != a {
		t.Fatalf("after a's timeout got %+v %v, want a again", m, ok)
	}
}

func TestEmpty(t *testing.T) {
	if _, ok := (&Queue{Timeout: 5}).Receive(0); ok {
		t.Fatal("empty queue returned a message")
	}
}` },
      expectedOutputDescription: "All four tests pass: redelivery after the timeout, acknowledgement, oldest-first delivery and the empty queue.",
    },
  ],
  realWorld: md(
    "- **Apache Kafka's design documentation** discusses message delivery semantics, the idempotent producer and transactions ([Kafka 4.1: Design](https://kafka.apache.org/41/design/design/)); the original proposal is [KIP-98](https://cwiki.apache.org/confluence/display/KAFKA/KIP-98+-+Exactly+Once+Delivery+and+Transactional+Messaging), and Confluent's announcement explains the scope of the guarantee ([Exactly-once semantics are possible](https://www.confluent.io/blog/exactly-once-semantics-are-possible-heres-how-apache-kafka-does-it/)).\n- **Amazon SQS** documents at-least-once delivery for standard queues and exactly-once processing within a deduplication interval for FIFO queues ([standard queues](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/standard-queues.html), [FIFO exactly-once processing](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/FIFO-queues-exactly-once-processing.html)).\n- **RabbitMQ** documents consumer acknowledgements and publisher confirms as the basis of its delivery guarantees ([Consumer acknowledgements and publisher confirms](https://www.rabbitmq.com/docs/confirms)).",
  ),
  goConnection: {
    lessons: ['l5-message-queues', 'l5-background-jobs', 'l5-transactions', 'l4-worker-pool-errors', 'l7-communication-choosing'],
    note: md(
      "In Go consumers the ordering \"process, then ack\" is easy to break by accident: a `for msg := range deliveries` loop that hands messages to a worker pool (`l4-worker-pool-errors`) must ack from the worker after it finishes, not from the loop. `l5-message-queues` builds producers and consumers; storing the offset or message id with the effect is one `*sql.Tx` (`l5-transactions`). `l7-communication-choosing` covers when to use a broker at all.",
    ),
  },
  summary: [
    "Messages can be lost or duplicated at every hop; a lost acknowledgement is indistinguishable from a lost message.",
    "Ack before processing: at-most-once. Process then ack: at-least-once.",
    "Exactly-once is about effects: at-least-once delivery plus idempotence, or the effect and offset in one transaction.",
    "Kafka's idempotent producer and transactions give exactly-once within Kafka; external side effects still need idempotence.",
    "Deduplication windows are bounded; end-to-end idempotence by business id is not.",
  ],
  furtherReading: [
    { title: 'Apache Kafka 4.1 documentation: Design (delivery semantics)', url: 'https://kafka.apache.org/41/design/design/', kind: 'official' },
    { title: 'KIP-98: Exactly Once Delivery and Transactional Messaging', url: 'https://cwiki.apache.org/confluence/display/KAFKA/KIP-98+-+Exactly+Once+Delivery+and+Transactional+Messaging', kind: 'spec' },
    { title: 'Confluent: Exactly-once semantics are possible: here\'s how Kafka does it', url: 'https://www.confluent.io/blog/exactly-once-semantics-are-possible-heres-how-apache-kafka-does-it/', kind: 'blog' },
    { title: 'Amazon SQS: exactly-once processing (FIFO)', url: 'https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/FIFO-queues-exactly-once-processing.html', kind: 'official' },
    { title: 'RabbitMQ: consumer acknowledgements and publisher confirms', url: 'https://www.rabbitmq.com/docs/confirms', kind: 'official' },
  ],
  thinking: {
    model: 'Delivery is a choice between two failures: sometimes lose a message or sometimes deliver it twice, because a lost acknowledgement looks exactly like a lost message. "Exactly once" is not something the network gives you; it is something your consumer builds by making the second delivery harmless.',
    questions: [
      'At each hop (producer to broker, broker to consumer, consumer to database), what happens if the acknowledgement is lost?',
      'Does the consumer acknowledge before or after its work is durable?',
      'Which effect must happen exactly once, and is it inside the broker\'s transaction or outside it?',
      'What business id makes a repeated message recognisable, and how long is it remembered?',
      'What happens to ordering when messages are retried or redelivered?',
    ],
    approach: [
      'Trace one message through every hop and mark where it can be lost and where duplicated.',
      'Pick the order of process and acknowledge: process then acknowledge for at-least-once.',
      'Make the effect idempotent by a business id stored with the effect, or commit the effect and the consumer offset in one transaction.',
      'For Kafka-to-Kafka pipelines, use the idempotent producer and transactions; for external side effects, still deduplicate.',
      'Test it by killing the consumer between processing and acknowledging, and check the effect happened once.',
    ],
    rulesOfThumb: [
      'Default to at-least-once plus idempotent consumers; it is the combination that works across systems.',
      'At-most-once is acceptable only for data you can afford to lose, such as some metrics.',
      'A broker\'s deduplication window is bounded in time; a business-id check in your database is not.',
      'Never acknowledge before the effect is durable.',
    ],
    misconceptions: [
      { myth: 'Kafka exactly-once means my consumer\'s database writes happen exactly once.', reality: 'Kafka\'s guarantee covers reads and writes within Kafka; writes to an external database still need idempotence or a shared transaction with the offset.' },
    ],
    models: ['assume-it-happens-twice', 'what-if-it-fails', 'follow-one-request'],
  },
}
