import type { Lesson } from '../../../../types/content.ts'
import { md } from '../b2/md.ts'

export const lesson: Lesson = {
  id: 'b5-async-kafka-rabbitmq',
  moduleId: 'b5-m3-async-processing',
  title: 'Logs vs brokers: Kafka and RabbitMQ',
  minutes: 18,
  objectives: [
    'Contrast a retained, partitioned log (Kafka) with a routed queue of acknowledged messages (RabbitMQ)',
    'Explain ordering per partition, consumer groups, offsets and replay',
    'Explain exchanges, bindings, acknowledgements, prefetch and redelivery',
    'Choose between the two for event streaming, task distribution and fan-out, and know what each costs to operate',
  ],
  skills: ['scalability', 'distributed', 'architecture'],
  intro: md(
    "The queues-and-backpressure lesson treated a queue as a buffer. In practice there are two quite different designs behind the word *queue*, and the difference decides what your system can do:",
    "- A **log-based broker** such as Apache Kafka appends every message to a partitioned, **retained** log. Consumers don't remove messages; each consumer group remembers an **offset**, a position in each partition. Many independent groups can read the same data, and any of them can rewind and **replay** it.\n- A **message broker** such as RabbitMQ **routes** each message through exchanges into queues. A message in a queue is delivered to one consumer, and once the consumer **acknowledges** it, it is gone. The broker tracks per-message state: ready, delivered and unacknowledged, redelivered.",
    "Both can move work from a request path into the background. They differ in ordering, replay, fan-out, per-message handling and in how they scale.",
  ),
  analogy: md(
    "Kafka is a **ship's logbook**. Entries are written in order and never torn out (until the retention period removes old pages). Each reader keeps their own bookmark: the captain, the auditor and the insurance company all read the same book at their own pace, and the auditor can go back to page 1.",
    "RabbitMQ is a **post room with pigeonholes**. A clerk (the exchange) sorts each letter into one or more pigeonholes by its address (the routing key and bindings). Workers take letters from a pigeonhole, and once a worker signs for a letter (ack) it is no longer there. A letter a worker hands back unopened (nack) goes back in the pigeonhole for someone else.",
  ),
  visual: {
    spec: { kind: 'concept', props: { concept: 'message-queue' } },
    caption: md(
      "Producers, a broker and consumers. Add consumers and watch throughput; slow a consumer and watch the backlog (consumer lag) grow. Compare what happens to a message after it is processed in each model: removed after ack versus kept in the log with only the offset moving. Conceptual simulation; assumptions are listed in the panel.",
    ),
  },
  internals: md(
    "### Kafka: partitioned, retained logs",
    "- A **topic** is split into **partitions**; each partition is an append-only, ordered log replicated across brokers. A producer chooses the partition, by default from a hash of the message key, so all messages with the same key land in the same partition **in order**. There is no ordering *across* partitions.\n- A **consumer group** shares the work: each partition is assigned to exactly one consumer in the group, so a group can use at most as many consumers as there are partitions. Extra consumers sit idle.\n- Consumers **commit offsets**. Committing before processing gives at-most-once delivery; committing after gives at-least-once (a crash between processing and commit means reprocessing). Processing must be idempotent either way.\n- Messages are kept for a configured **retention** time or size, or by key with **log compaction** (the latest value per key survives). A new group, or one that resets its offsets, can reprocess history. This is what makes Kafka useful as an event store feeding many systems ([Kafka design](https://kafka.apache.org/42/design/design/)).\n- Throughput comes from sequential disk I/O and batching, and from adding partitions. The partition count bounds consumer parallelism and is awkward to change later, because changing it changes which partition a key maps to.",
    "### RabbitMQ: exchanges, queues and acks",
    "- Producers publish to an **exchange**, never directly to a queue. The exchange type decides routing: **direct** (exact routing key), **topic** (pattern such as `order.*.eu`), **fanout** (every bound queue), **headers**. **Bindings** connect exchanges to queues ([AMQP 0-9-1 concepts](https://www.rabbitmq.com/tutorials/amqp-concepts)).\n- Each queue delivers a message to one of its consumers (competing consumers). Fan-out to several services means one queue per service bound to the same exchange.\n- **Acknowledgements**: a delivered message stays *unacked* until the consumer acks it. If the consumer nacks with requeue, or its channel closes, the message is redelivered with the `redelivered` flag set. **Prefetch** (`basic.qos`) caps unacked messages per consumer, which is RabbitMQ's backpressure on consumers ([Consumer acknowledgements](https://www.rabbitmq.com/docs/confirms)).\n- **Per-message features**: TTLs, dead-letter exchanges for rejected or expired messages, priorities, delayed redelivery via dead-lettering. Ordering is per queue, but redeliveries and multiple consumers mean processing order is not publish order.\n- Classic queues are designed to be **short**: they perform best when consumers keep up. RabbitMQ also offers **quorum queues** (Raft-replicated, for durability) and **streams**, an append-only, replayable log type, which narrows the gap with Kafka ([Streams](https://www.rabbitmq.com/docs/streams)).",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Events on a log for many consumers; tasks on a broker for a worker pool',
        design: {
          nodes: [
            { id: 'client', kind: 'client', label: 'Clients', x: 70, y: 300 },
            { id: 'orders', kind: 'go-service', label: 'orders service', x: 250, y: 300, replicas: 3 },
            { id: 'kafka', kind: 'kafka', label: 'Kafka topic: order-events (12 partitions, key = order id)', x: 500, y: 170, replicas: 3, config: { retention: '7 days', replication: 3 } },
            { id: 'billing', kind: 'microservice', label: 'billing (group: billing)', x: 780, y: 80, replicas: 3 },
            { id: 'search', kind: 'search', label: 'search indexer (group: search)', x: 800, y: 210 },
            { id: 'notify', kind: 'microservice', label: 'notifications', x: 780, y: 340 },
            { id: 'rabbit', kind: 'rabbitmq', label: 'RabbitMQ: email exchange → email.send queue', x: 560, y: 450, config: { prefetch: 10, dlx: 'email.dead' } },
            { id: 'workers', kind: 'worker', label: 'email workers', x: 820, y: 500, replicas: 4 },
            { id: 'db', kind: 'postgres', label: 'orders DB', x: 250, y: 500 },
          ],
          edges: [
            { id: 'c-o', from: 'client', to: 'orders', protocol: 'https' },
            { id: 'o-db', from: 'orders', to: 'db', protocol: 'sql' },
            { id: 'o-k', from: 'orders', to: 'kafka', protocol: 'kafka', async: true, label: 'OrderPaid' },
            { id: 'k-b', from: 'kafka', to: 'billing', protocol: 'kafka', async: true },
            { id: 'k-s', from: 'kafka', to: 'search', protocol: 'kafka', async: true },
            { id: 'k-n', from: 'kafka', to: 'notify', protocol: 'kafka', async: true },
            { id: 'n-r', from: 'notify', to: 'rabbit', protocol: 'amqp', async: true, label: 'send email task' },
            { id: 'r-w', from: 'rabbit', to: 'workers', protocol: 'amqp', async: true },
          ],
          flows: [
            {
              id: 'paid', name: 'Order paid', steps: [
                { edge: 'c-o' },
                { edge: 'o-db', note: 'commit the order (an outbox makes the publish reliable)' },
                { edge: 'o-k', note: 'append to partition hash(order id): per-order ordering' },
                { edge: 'c-o', reverse: true, note: 'respond without waiting for consumers' },
                { edge: 'k-b', note: 'each group reads every event at its own offset' },
                { edge: 'k-s' },
                { edge: 'k-n' },
                { edge: 'n-r', note: 'one task per email: per-message ack, retries, dead-lettering' },
                { edge: 'r-w', note: 'competing workers; prefetch caps unacked messages each' },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "A common combination. Domain events go to a Kafka topic, keyed by order id so each order's events stay in order, and three independent consumer groups read them; any of them can replay after a bug fix. Individual jobs with retry and dead-letter needs (send this email) go to a RabbitMQ queue served by a pool of workers. Many systems use only one of the two; the point is which properties each step needs.",
    ),
  },
  tradeoffs: md(
    "- **Many independent consumers of the same events, replay, audit, stream processing**: a log (Kafka, or RabbitMQ streams). Cost: you manage partition counts, ordering only within a partition, and consumers track offsets.\n- **Task distribution with per-message acks, retries, TTLs, priorities and dead-lettering**: a broker queue (RabbitMQ). Cost: no replay once acked, and deep backlogs hurt; queues should usually be near empty.\n- **Flexible routing** (topic patterns, headers, fan-out to some services but not others): RabbitMQ exchanges do this in the broker. With Kafka you route by choosing topics, or consumers filter.\n- **Strict per-entity ordering**: Kafka with the entity id as key, one consumer per partition. With RabbitMQ you need a single consumer per queue (or consistent-hash routing to several queues), and redeliveries can still reorder.\n- **Throughput at very high volume and long retention**: logs are built for sequential append and batching. Brokers with per-message state do more work per message.\n- **Operations**: Kafka clusters (brokers plus KRaft controllers) need capacity planning for disk and partitions. RabbitMQ is often simpler to start with and needs care with queue length, memory alarms and quorum-queue sizing. Managed services remove much of either cost.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"hash/fnv"
	"strings"
)

// ---- Kafka-style: a partitioned, retained log; consumers track offsets ----

type Record struct{ Key, Value string }

type Topic struct{ partitions [][]Record }

func (t *Topic) Produce(key, value string) int {
	h := fnv.New32a()
	h.Write([]byte(key))
	p := int(h.Sum32() % uint32(len(t.partitions))) // same key -> same partition
	t.partitions[p] = append(t.partitions[p], Record{key, value})
	return p
}

// Group is a consumer group: one committed offset per partition. Reading
// does not remove anything from the log.
type Group struct {
	name    string
	offsets []int
}

func (g *Group) Poll(t *Topic, p int) []string {
	var out []string
	for _, r := range t.partitions[p][g.offsets[p]:] {
		out = append(out, r.Value)
	}
	g.offsets[p] = len(t.partitions[p]) // commit
	return out
}

// ---- RabbitMQ-style: a queue; messages are gone once acknowledged ----

type Queue struct{ ready []string }

// Deliver hands the next message to a consumer, which must ack or nack it.
func (q *Queue) Deliver() (string, bool) {
	if len(q.ready) == 0 {
		return "", false
	}
	m := q.ready[0]
	q.ready = q.ready[1:]
	return m, true
}

// Nack with requeue: RabbitMQ puts the message back at (or near) its
// original position, but other consumers have already moved past it.
func (q *Queue) Nack(m string) { q.ready = append([]string{m}, q.ready...) }

func main() {
	topic := &Topic{partitions: make([][]Record, 3)}
	events := [][2]string{
		{"order-1", "created"}, {"order-3", "created"}, {"order-1", "paid"},
		{"order-5", "created"}, {"order-1", "shipped"}, {"order-3", "paid"},
	}
	for _, e := range events {
		p := topic.Produce(e[0], e[0]+":"+e[1])
		fmt.Printf("produce %-16s -> partition %d\\n", e[0]+":"+e[1], p)
	}

	billing := &Group{"billing", make([]int, 3)}
	analytics := &Group{"analytics", make([]int, 3)}
	for p := range 3 {
		fmt.Printf("billing   p%d: %s\\n", p, strings.Join(billing.Poll(topic, p), ", "))
	}
	fmt.Println("analytics p1:", len(analytics.Poll(topic, 1)), "records (its own offsets)")
	analytics.offsets[1] = 0 // replay: rewind the offset, the data is still there
	fmt.Println("analytics p1 after rewind:", len(analytics.Poll(topic, 1)), "records again")
	fmt.Println("billing   p1 polled again:", len(billing.Poll(topic, 1)), "new records")

	fmt.Println()
	q := &Queue{ready: []string{"email-1", "email-2", "email-3", "email-4"}}
	failOnce := map[string]bool{"email-1": true} // first attempt times out
	for round := 1; len(q.ready) > 0; round++ {
		// Competing consumers: each worker takes one message per round.
		got := map[string]string{}
		for _, w := range []string{"w1", "w2"} {
			if m, ok := q.Deliver(); ok {
				got[w] = m
			}
		}
		for _, w := range []string{"w1", "w2"} {
			m, ok := got[w]
			if !ok {
				continue
			}
			if failOnce[m] {
				delete(failOnce, m)
				fmt.Printf("round %d: %s %s -> SMTP timeout, nack (requeue)\\n", round, w, m)
				q.Nack(m)
				continue
			}
			fmt.Printf("round %d: %s %s -> sent, ack (removed)\\n", round, w, m)
		}
	}
	fmt.Println("queue empty: a consumer added now has nothing to replay")
}`,
    expectedOutput: `produce order-1:created  -> partition 1
produce order-3:created  -> partition 0
produce order-1:paid     -> partition 1
produce order-5:created  -> partition 2
produce order-1:shipped  -> partition 1
produce order-3:paid     -> partition 0
billing   p0: order-3:created, order-3:paid
billing   p1: order-1:created, order-1:paid, order-1:shipped
billing   p2: order-5:created
analytics p1: 3 records (its own offsets)
analytics p1 after rewind: 3 records again
billing   p1 polled again: 0 new records

round 1: w1 email-1 -> SMTP timeout, nack (requeue)
round 1: w2 email-2 -> sent, ack (removed)
round 2: w1 email-1 -> sent, ack (removed)
round 2: w2 email-3 -> sent, ack (removed)
round 3: w1 email-4 -> sent, ack (removed)
queue empty: a consumer added now has nothing to replay`,
  },
  walkthrough: [
    { lines: [9, 21], text: "A topic is a slice of partitions. `Produce` hashes the key to choose the partition, so every event for `order-1` goes to the same partition in order. (Kafka's default partitioner uses murmur2; FNV-1a from the standard library keeps the example short.)" },
    { lines: [23, 37], text: "A consumer group is just **offsets**. `Poll` returns everything after the group's offset and commits the new position. Nothing is removed from the log." },
    { lines: [39, 55], text: "The broker-style queue: `Deliver` removes the next ready message; the consumer must ack (do nothing more here) or `Nack`, which puts it back near its original position." },
    { lines: [57, 76], text: "Six events for three orders. Each order's events stay together and ordered in one partition. `billing` reads every partition. `analytics` reads partition 1 with **its own** offsets, rewinds to 0 and reads the same three records again: replay. `billing` meanwhile has nothing new, because its offset is at the end." },
    { lines: [77, 103], text: "Two competing workers take one message each per round. `email-1` fails on its first attempt and is requeued, so `email-2` is completed **before** `email-1`: redelivery changes processing order. Once everything is acked the queue is empty; a consumer that joins now has nothing to read." },
  ],
  failureExperiment: {
    spec: { kind: 'concept', props: { concept: 'message-queue' } },
    instructions: md(
      "**Simulation**, then Go.",
      "1. In the visual, set the producer rate above what one consumer can process and watch the backlog (consumer lag) grow. Add consumers until it drains. In a Kafka-style system you could only add as many useful consumers as there are partitions.\n2. In the Go example, add a third consumer group that starts reading late (after all six events). Predict what it sees: everything, because the log retained it. A RabbitMQ queue created after the messages were consumed would receive nothing.\n3. Change the topic to 2 partitions and rerun. Which orders now share a partition? Ordering for each order still holds, but the partition-to-key mapping changed. That is why adding partitions to an existing keyed topic breaks per-key ordering for in-flight data.\n4. Make `email-1` fail on every attempt (do not delete it from `failOnce`). The loop never ends: a poison message. Real brokers cap redeliveries (RabbitMQ quorum queues have a delivery limit) and dead-letter the message instead.",
    ),
  },
  production: md(
    "- **Idempotent consumers** are mandatory in both: Kafka redelivers after a crash before commit, RabbitMQ redelivers unacked messages. Deduplicate by message or business id.\n- **Kafka**: choose partition counts for peak consumer parallelism up front; pick keys that spread load (a hot key makes a hot partition); monitor **consumer lag** per group and partition; set retention to cover the longest replay you will need; replicate topics (replication factor 3, `min.insync.replicas` 2 is a common choice) and use `acks=all` producers for data you cannot lose.\n- **RabbitMQ**: always use manual acks for work that matters; set prefetch so one consumer cannot hoard thousands of unacked messages; configure dead-letter exchanges and a delivery limit for poison messages; use quorum queues for durability; alert on queue depth and on unacked counts; keep queues short.\n- **Publishing reliably** from a service that also writes a database needs the outbox pattern or CDC; publishing after commit without one can lose events on a crash.\n- **Schemas**: events on a retained log live for days or forever. Version them and keep consumers tolerant of unknown fields.",
  ),
  mistakes: [
    {
      title: 'More consumers than partitions',
      explanation: "A Kafka topic with 6 partitions consumed by a group of 10 instances has 4 idle instances. Scaling consumers beyond the partition count does nothing; plan partitions for the parallelism you need.",
    },
    {
      title: 'Expecting global ordering from Kafka',
      explanation: "Order is guaranteed only within a partition. Events for different keys in different partitions can be consumed in any relative order. Key by the entity whose order matters (order id, account id).",
    },
    {
      title: 'Auto-ack in RabbitMQ for important work',
      explanation: "With automatic acknowledgement the broker considers a message handled as soon as it is sent to the consumer. If the consumer crashes mid-processing, the message is lost. Use manual acks after the work (and its side effects) complete.",
    },
    {
      title: 'Using a broker queue as a long-term store',
      explanation: "Millions of messages parked in a classic RabbitMQ queue consume memory and disk and slow the broker. If you need history or replay, use a log (Kafka or RabbitMQ streams) or a database.",
    },
  ],
  bestPractices: [
    "Use a log when many consumers need the same events or replay matters; use a broker queue for tasks that need per-message acks, retries and dead-lettering.",
    "Key Kafka messages by the entity whose order matters, and size partitions for peak consumer parallelism.",
    "Commit offsets or ack messages after processing, and make consumers idempotent.",
    "Monitor consumer lag (Kafka) and queue depth plus unacked counts (RabbitMQ), not just broker health.",
    "Route poison messages to a dead-letter destination after a bounded number of attempts.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'A consumer crashes once while handling message 3, before its side effect. It restarts from the committed offset. What does each strategy print?',
      code: `package main

import "fmt"

// The consumer crashes once while handling message 3, before its side effect
// (e.g. sending an email) happens. After a restart it resumes from the
// committed offset.
func run(commitFirst bool) []int {
	log := []int{1, 2, 3, 4, 5}
	committed, crashed := 0, false
	var sent []int
	for committed < len(log) {
		off := committed
		if commitFirst {
			committed = off + 1
		}
		if log[off] == 3 && !crashed {
			crashed = true
			continue // crash: restart from the committed offset
		}
		sent = append(sent, log[off])
		if !commitFirst {
			committed = off + 1
		}
	}
	return sent
}

func main() {
	fmt.Println("commit first:", run(true))
	fmt.Println("commit after:", run(false))
}`,
      answer: `commit first: [1 2 4 5]
commit after: [1 2 3 4 5]`,
      explanation: "Committing first moved the offset past 3 before the crash, so 3 is never processed: at-most-once. Committing after processing retries 3. If the crash had come *after* the side effect but before the commit, commit-after would process 3 twice: at-least-once, which is why consumers must be idempotent.",
    },
    {
      kind: 'mcq',
      prompt: 'A topic has 8 partitions. The `billing` consumer group runs 12 instances. How many are actively consuming?',
      options: ['12', '8', '4', '1'],
      answer: 1,
      explanation: "Each partition is assigned to exactly one consumer in a group, so at most 8 instances have work and 4 are idle. Separate groups each get their own assignment.",
    },
    {
      kind: 'mcq',
      prompt: 'A bug in the search indexer corrupted a week of index updates. Which design makes recovery simplest?',
      options: [
        'Events on a RabbitMQ classic queue, acknowledged after indexing',
        'Events on a Kafka topic with 14-day retention: fix the bug and reset the search group\'s offsets to a week ago',
        'Synchronous calls from the order service to the indexer',
        'A RabbitMQ fanout exchange',
      ],
      answer: 1,
      explanation: "A retained log lets one consumer group replay history without affecting other groups. Acknowledged messages in a classic queue are gone.",
    },
    {
      kind: 'mcq',
      prompt: 'You need to send each `order.*.eu` event to the EU compliance service and every order event to audit, without either consumer filtering. Which RabbitMQ feature fits?',
      options: [
        'Prefetch',
        'A topic exchange with two queues bound by different patterns (`order.*.eu` and `order.#`)',
        'Quorum queues',
        'Publisher confirms',
      ],
      answer: 1,
      explanation: "Topic exchanges route by pattern on the routing key into whichever queues are bound with matching patterns, so each service gets exactly its subset.",
    },
  ],
  exercises: [
    {
      id: 'b5-kafka-range-assign',
      title: 'Assign partitions to a consumer group',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Implement `Assign(n int, consumers []string) map[string][]int`, a range assignor for one consumer group:",
        "1. Sort the consumer ids (without modifying the caller's slice).\n2. Each consumer gets `n / c` **consecutive** partitions, and the first `n % c` consumers in sorted order get one extra.\n3. Every consumer appears in the result, with an empty (non-nil) slice if it gets nothing: an idle consumer.\n4. No consumers: return an empty map.",
        "Example: 6 partitions over `c2, c1, c3, c4` gives `c1:[0 1] c2:[2 3] c3:[4] c4:[5]`.",
      ),
      starter: `package main

import (
	"fmt"
	"slices"
)

// Assign spreads partitions 0..n-1 over the consumers of one group, the way
// a range assignor does: sort consumer ids; each gets n/c consecutive
// partitions and the first n%c consumers get one extra. Every consumer id
// appears in the result, even with no partitions (an idle consumer).
func Assign(n int, consumers []string) map[string][]int {
	out := map[string][]int{}
	_ = slices.Sort[[]string]
	// TODO
	return out
}

func main() {
	fmt.Println(Assign(6, []string{"c2", "c1", "c3", "c4"}))
}`,
      solution: `package main

import (
	"fmt"
	"slices"
)

// Assign spreads partitions 0..n-1 over the consumers of one group, the way
// a range assignor does: sort consumer ids; each gets n/c consecutive
// partitions and the first n%c consumers get one extra. Every consumer id
// appears in the result, even with no partitions (an idle consumer).
func Assign(n int, consumers []string) map[string][]int {
	out := map[string][]int{}
	if len(consumers) == 0 {
		return out
	}
	ids := slices.Clone(consumers)
	slices.Sort(ids)
	per, extra := n/len(ids), n%len(ids)
	next := 0
	for i, id := range ids {
		count := per
		if i < extra {
			count++
		}
		out[id] = []int{}
		for range count {
			out[id] = append(out[id], next)
			next++
		}
	}
	return out
}

func main() {
	fmt.Println(Assign(6, []string{"c2", "c1", "c3", "c4"}))
}`,
      hints: [
        "`slices.Clone` then `slices.Sort` keeps the caller's slice untouched.",
        "`per, extra := n/len(ids), n%len(ids)`; consumer i gets `per+1` partitions if `i < extra`.",
        "Initialize each consumer's entry with `[]int{}` so idle consumers compare equal to `{}` in the test.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"reflect"
	"testing"
)

func TestAssign(t *testing.T) {
	tests := []struct {
		name      string
		n         int
		consumers []string
		want      map[string][]int
	}{
		{"even split", 4, []string{"a", "b"}, map[string][]int{"a": {0, 1}, "b": {2, 3}}},
		{"extra goes first", 6, []string{"c2", "c1", "c3", "c4"},
			map[string][]int{"c1": {0, 1}, "c2": {2, 3}, "c3": {4}, "c4": {5}}},
		{"more consumers than partitions", 2, []string{"z", "x", "y"},
			map[string][]int{"x": {0}, "y": {1}, "z": {}}},
		{"one consumer takes all", 3, []string{"solo"}, map[string][]int{"solo": {0, 1, 2}}},
		{"no consumers", 3, nil, map[string][]int{}},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			in := append([]string(nil), tc.consumers...)
			got := Assign(tc.n, tc.consumers)
			if !reflect.DeepEqual(got, tc.want) {
				t.Fatalf("Assign(%d, %v) = %v, want %v", tc.n, in, got, tc.want)
			}
			if !reflect.DeepEqual(in, tc.consumers) {
				t.Fatalf("Assign modified its input slice: %v", tc.consumers)
			}
		})
	}
}` },
      expectedOutputDescription: 'All cases pass: even splits, extra partitions to the first consumers, idle consumers and an empty group.',
    },
  ],
  realWorld: md(
    "- **Apache Kafka**'s documentation describes topics, partitions, consumer groups, offsets, retention and log compaction, and the design choices behind them (sequential I/O, batching, the page cache) ([Kafka documentation](https://kafka.apache.org/documentation/)).\n- **RabbitMQ** documents exchanges, bindings and routing ([AMQP 0-9-1 model](https://www.rabbitmq.com/tutorials/amqp-concepts)), consumer acknowledgements and prefetch ([Consumer acknowledgements and publisher confirms](https://www.rabbitmq.com/docs/confirms)), and its log-like stream queues ([Streams](https://www.rabbitmq.com/docs/streams)).",
  ),
  goConnection: {
    lessons: ['l5-message-queues', 'l5-background-jobs', 'l5-outbox', 'l4-worker-pool', 'l4-context-cancel'],
    note: md(
      "Go has no Kafka or AMQP client in the standard library; widely used third-party clients exist for both. The consumer shape is the same either way: a loop that fetches a message, processes it with a `context.Context` deadline, and then commits or acks, feeding a bounded worker pool. Keep the broker-specific code behind a small interface (`Fetch(ctx) (Msg, error)`, `Ack(Msg) error`) so handlers are testable with an in-memory fake like the one in this lesson's example.",
    ),
  },
  summary: [
    'Kafka is a partitioned, retained log: consumers track offsets, many groups read the same data, and replay is a rewind.',
    'RabbitMQ routes messages through exchanges into queues: per-message acks, redelivery, TTLs and dead-lettering; acked messages are gone.',
    'Kafka orders messages within a partition; consumer parallelism is capped by the partition count.',
    'In both, delivery is at-least-once in practice, so consumers must be idempotent.',
    'Choose by need: event streams and replay favor a log; task queues with rich per-message handling favor a broker.',
  ],
  furtherReading: [
    { title: 'Apache Kafka documentation', url: 'https://kafka.apache.org/documentation/', kind: 'official' },
    { title: 'RabbitMQ: AMQP 0-9-1 Model Explained', url: 'https://www.rabbitmq.com/tutorials/amqp-concepts', kind: 'official' },
    { title: 'RabbitMQ: Consumer Acknowledgements and Publisher Confirms', url: 'https://www.rabbitmq.com/docs/confirms', kind: 'official' },
    { title: 'RabbitMQ: Streams', url: 'https://www.rabbitmq.com/docs/streams', kind: 'official' },
    { title: 'Kafka 4.2 documentation: Design', url: 'https://kafka.apache.org/42/design/design/', kind: 'official' },
  ],
  glossary: ['sd-log-based-broker', 'sd-message-queue', 'sd-consumer-group', 'sd-consumer-lag', 'sd-competing-consumers', 'sd-at-least-once', 'sd-dead-letter-queue', 'sd-poison-message', 'sd-pub-sub'],
  thinking: {
    model:
      'Kafka is a book that everyone reads at their own bookmark: messages stay after reading, and replay is moving the bookmark back. RabbitMQ is a post office: each message is handed to one worker, tracked until acknowledged, and then gone. Choose by whether you need history or per-message handling.',
    questions: [
      'Do several independent consumers need the same events, or does each task need exactly one worker?',
      'Will we ever need to replay past messages, for a new consumer or after a bug?',
      'What ordering is required, and per which key?',
      'How much consumer parallelism do we need, and does the partition count allow it?',
      'Do we need per-message features: priorities, delays, TTLs, routing by pattern, dead-lettering per message?',
    ],
    approach: [
      "Describe the workload as either 'a stream of facts many systems read' or 'a queue of jobs to get done'.",
      'For streams, size partitions for peak parallelism, key by the ordering entity, and set retention to the replay window you need.',
      'For job queues, use manual acks, prefetch limits, a retry delay and a dead-letter queue.',
      'In both, make consumers idempotent, since redelivery happens on crashes and rebalances.',
      'Check operations: lag monitoring, disk or memory limits on the broker, and what happens when consumers stop for an hour.',
    ],
    rulesOfThumb: [
      'Need replay or many readers: a log. Need rich per-message routing and acknowledgment: a broker.',
      'Partitions cap Kafka consumer parallelism; queues let you add workers freely but drop ordering guarantees across them.',
      'Never auto-ack work you cannot afford to lose.',
      'A queue is not a database; if you need to query or keep messages for months, write them to a store.',
    ],
    misconceptions: [
      {
        myth: 'Kafka gives global ordering for a topic.',
        reality: 'Ordering holds within a partition only.',
      },
      {
        myth: 'RabbitMQ cannot be used for event streams at all.',
        reality: 'It can fan out through exchanges, and it has a stream queue type, but classic queues delete messages once acked, so replay is not their model.',
      },
    ],
    models: ['name-the-tradeoff', 'where-is-the-state', 'assume-it-happens-twice'],
  },
}
