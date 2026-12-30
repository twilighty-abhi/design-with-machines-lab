import type { Lesson } from '../../../../types/content.ts'
import { md } from './md.ts'

export const lesson: Lesson = {
  id: 'b4-msg-ordering-partitions',
  moduleId: 'b4-m7-messaging',
  title: 'Ordering, partitions and consumer groups',
  minutes: 16,
  objectives: [
    'Explain why total ordering does not scale and what per-partition ordering guarantees',
    'Choose a message key so that events that must stay ordered share a partition',
    'Describe consumer groups, partition assignment and rebalancing',
    'Handle poison messages without blocking a partition forever or breaking per-key order',
    'Preserve per-key order with concurrent processing in Go',
  ],
  skills: ['distributed', 'concurrency', 'backend'],
  glossary: ['sd-consumer-group', 'sd-partition-key', 'sd-log-based-broker', 'sd-competing-consumers', 'sd-poison-message', 'sd-dead-letter-queue', 'sd-consumer-lag', 'sd-hot-key', 'sd-rebalancing', 'sd-head-of-line-blocking'],
  intro: md(
    "A single queue consumed by a single worker processes messages in exactly the order they were sent, and is limited to one worker's speed. Adding workers to the same queue (competing consumers) scales throughput but destroys order: message 2 can finish before message 1. Most systems do not need a **total** order anyway; they need events **for the same entity** (one account, one order, one user) processed in order.",
    "Log-based brokers such as Kafka make that the unit of scaling: a topic is split into **partitions**, each an ordered log; a message's **key** decides its partition; and each partition is consumed by exactly one member of a **consumer group** at a time. Order holds per partition, parallelism comes from many partitions. This lesson covers how to choose keys, how assignment and rebalancing work, and how one bad message can stall a partition.",
  ),
  analogy: md(
    "A bank with several tellers, each serving one queue. Customers are sent to a queue by the last digit of their account number. Everything one customer does happens at one teller in the order they asked, while different customers are served in parallel. If one customer's request cannot be handled (a missing document), the whole queue behind them waits unless the teller steps them aside to a supervisor's desk.",
  ),
  visual: {
    spec: {
      kind: 'arch',
      props: {
        title: 'A topic with 6 partitions consumed by a group of 3',
        design: {
          nodes: [
            { id: 'prod', kind: 'go-service', label: 'Producers (key = account id)', x: 110, y: 300, replicas: 3 },
            { id: 'kafka', kind: 'kafka', label: 'Topic: transactions (6 partitions)', x: 430, y: 300, replicas: 3, config: { partitioner: 'hash(key) mod 6' } },
            { id: 'w1', kind: 'worker', label: 'Consumer 1 (p0, p1)', x: 760, y: 120 },
            { id: 'w2', kind: 'worker', label: 'Consumer 2 (p2, p3)', x: 760, y: 300 },
            { id: 'w3', kind: 'worker', label: 'Consumer 3 (p4, p5)', x: 760, y: 480 },
            { id: 'dlq', kind: 'kafka', label: 'transactions.DLQ', x: 430, y: 520 },
          ],
          edges: [
            { id: 'e1', from: 'prod', to: 'kafka', protocol: 'kafka' },
            { id: 'e2', from: 'kafka', to: 'w1', protocol: 'kafka', async: true },
            { id: 'e3', from: 'kafka', to: 'w2', protocol: 'kafka', async: true },
            { id: 'e4', from: 'kafka', to: 'w3', protocol: 'kafka', async: true },
            { id: 'e5', from: 'w2', to: 'dlq', protocol: 'kafka', async: true, label: 'after N failures' },
          ],
          flows: [
            {
              id: 'f1', name: 'Two events for account 42',
              steps: [
                { edge: 'e1', note: 'deposit(42) and withdraw(42) both have key 42, so both go to partition 3, in send order.' },
                { edge: 'e3', note: 'Partition 3 belongs to consumer 2 alone, which processes deposit before withdraw.' },
                { edge: 'e5', note: 'A record that keeps failing is moved to a dead-letter topic after a bounded number of attempts so the partition can continue.' },
                { edge: 'e2', note: 'Meanwhile other partitions progress independently on other consumers.' },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "Parallelism = number of partitions. Ordering = per partition, hence per key. A group with more consumers than partitions leaves the extras idle.",
    ),
  },
  internals: md(
    "### Ordering guarantees",
    "- A Kafka partition is an append-only log; records are stored and delivered to a consumer **in offset order**. There is **no ordering across partitions**.\n- For keyed records the default partitioner picks the partition from a hash of the key (murmur2) modulo the partition count, so equal keys go to the same partition. Records without a key are spread across partitions.\n- **Producer retries can reorder** unless idempotence is enabled: with `enable.idempotence=true` (the default in modern clients) the broker preserves order for up to 5 in-flight requests per connection.\n- **Changing the partition count changes the key→partition mapping** for most keys (the mod-N problem from `b4-repl-consistent-hashing`), so events for a key can briefly be split across two partitions and processed out of order. Choose the partition count generously up front.",
    "### Choosing a key",
    "Key by the entity whose events must be ordered: account id for ledger entries, order id for order lifecycle events. Too coarse a key (all events of one large tenant) creates a **hot partition** that limits throughput for that tenant; too fine a key (a random id) loses the ordering you needed. Skew is normal: with few keys, some partitions get several and some none.",
    "### Consumer groups and rebalancing",
    "Consumers sharing a `group.id` divide the topic's partitions among themselves; each partition is assigned to exactly one member, which commits its offsets per partition. When members join, leave, crash or stop polling for longer than `max.poll.interval.ms`, the group **rebalances**: partitions are reassigned and the new owner resumes from the last committed offset. Records processed but not yet committed are therefore redelivered to the new owner (at-least-once, `b4-msg-delivery-semantics`).",
    "Classic **eager** rebalancing revokes all partitions from everyone, pausing the whole group. **Cooperative incremental** rebalancing (KIP-429) moves only the partitions that need to move. Newer Kafka versions also move assignment logic to the broker with a new consumer group protocol (KIP-848). Static membership (`group.instance.id`) avoids rebalances on quick restarts.",
    "### Poison messages",
    "A record that makes the consumer fail every time (malformed payload, a bug, a permanently failing dependency) blocks its partition: the consumer cannot commit past it, and everything behind it waits (**head-of-line blocking**). Options, in order of preference:",
    "- Retry a few times with backoff, for transient failures.\n- Move it to a **dead-letter topic** (with the error and original offset) and continue. This **skips** the record, so later events for the same key are processed without it; if that would break the entity's invariants, also park subsequent events for that key until the poison one is resolved.\n- Use **retry topics** with increasing delays for failures that may resolve later, accepting that order for that key is relaxed.",
    "### Other brokers",
    "RabbitMQ preserves order within a single queue with a single consumer; requeues and competing consumers reorder. SQS FIFO queues order messages within a **message group id**, which plays the role of the key. Standard SQS queues provide best-effort ordering only.",
  ),
  tradeoffs: md(
    "- **Total order (one partition)**: simplest semantics; throughput of one consumer.\n- **Per-key order (many partitions)**: scales with partitions; no order across keys; hot keys limit per-key throughput.\n- **No ordering (unkeyed, competing consumers)**: maximum parallelism and simplest scaling; only for independent messages or idempotent, commutative effects.\n- **More partitions**: more parallelism and smaller per-partition load; more files, more replication traffic, longer rebalances and leader elections. Increasing later remaps keys.\n- **Dead-lettering**: keeps the partition flowing; breaks order for the affected key unless you also park that key's later events.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"hash/fnv"
	"maps"
	"slices"
	"sync"
)

type Event struct {
	Key string // e.g. account id: events for one key must stay in order
	Seq int    // per-key sequence number assigned by the producer
}

func partitionFor(key string, n int) int {
	h := fnv.New32a()
	h.Write([]byte(key))
	return int(h.Sum32() % uint32(n))
}

func main() {
	const partitions = 3
	var events []Event
	for seq := 1; seq <= 4; seq++ {
		for _, k := range []string{"acct-a", "acct-b", "acct-c", "acct-d", "acct-e"} {
			events = append(events, Event{k, seq})
		}
	}

	// One channel and one goroutine per partition: like one consumer per partition.
	chans := make([]chan Event, partitions)
	seen := make([]map[string][]int, partitions) // each partition's goroutine owns its map
	var wg sync.WaitGroup
	for p := range partitions {
		chans[p] = make(chan Event, 16)
		seen[p] = map[string][]int{}
		wg.Go(func() {
			for e := range chans[p] {
				seen[p][e.Key] = append(seen[p][e.Key], e.Seq) // processed in arrival order
			}
		})
	}
	for _, e := range events { // the producer routes by key
		chans[partitionFor(e.Key, partitions)] <- e
	}
	for _, c := range chans {
		close(c)
	}
	wg.Wait()

	for p := range partitions {
		for _, k := range slices.Sorted(maps.Keys(seen[p])) {
			fmt.Printf("partition %d: %s processed %v in order: %v\\n", p, k, seen[p][k], slices.IsSorted(seen[p][k]))
		}
	}
	fmt.Println("partition of acct-a with 3 partitions:", partitionFor("acct-a", 3), "with 4:", partitionFor("acct-a", 4))
}`,
    expectedOutput: `partition 0: acct-c processed [1 2 3 4] in order: true
partition 0: acct-e processed [1 2 3 4] in order: true
partition 2: acct-a processed [1 2 3 4] in order: true
partition 2: acct-b processed [1 2 3 4] in order: true
partition 2: acct-d processed [1 2 3 4] in order: true
partition of acct-a with 3 partitions: 2 with 4: 0`,
  },
  walkthrough: [
    { lines: [11, 20], text: "Each event has a key and a per-key sequence number. `partitionFor` is a stable hash of the key modulo the partition count, like Kafka's default partitioner (which uses murmur2)." },
    { lines: [22, 29], text: "Twenty events: four per account, produced in interleaved order." },
    { lines: [31, 43], text: "One buffered channel and one goroutine per partition. Each goroutine is the only writer to its own map, so no lock is needed, and it processes its channel strictly in arrival order. `sync.WaitGroup.Go` starts and tracks the goroutine." },
    { lines: [44, 50], text: "The producer sends each event to its key's partition. Closing the channels lets the goroutines finish; `wg.Wait` waits for them." },
    { lines: [52, 56], text: "Every key's events were processed in sequence order, while three partitions ran concurrently. Notice the skew: five keys landed on only two partitions, and partition 1 did nothing. With few keys, hash distribution is lumpy." },
    { lines: [57, 57], text: "The same key maps to a different partition when the partition count changes from 3 to 4, which is why adding partitions can reorder events for a key." },
  ],
  failureExperiment: {
    spec: { kind: 'dist', props: { experiment: 'backpressure' } },
    instructions: md(
      "A stalled consumer is what a poison message or a slow partition looks like from the broker. **Simulation**: aggregate queue model in ticks.",
      "1. Producer 0.8/tick, consumer 1.0/tick, policy **unbounded**. **Expect:** a short queue and low latency: the consumer keeps up.\n2. Press **Consumer stalls**. **Expect:** the queue (consumer lag) grows linearly while the consumer is stuck, and latency for every message behind it rises. That is head-of-line blocking on a partition.\n3. When it resumes, **expect** the lag to drain at (consumer rate − producer rate) per tick. How long does recovery take compared with the stall?\n4. Switch to **bounded, drop when full** and stall again. **Expect:** drops. A broker keeps the log instead of dropping, but your retention period is the bound: lag beyond retention means lost data.",
    ),
  },
  production: md(
    "- **Monitor consumer lag per partition**, not just per group; one stuck partition hides behind a healthy average.\n- **Set `max.poll.interval.ms` above worst-case batch processing time**, or a slow batch triggers a rebalance and redelivery to another member.\n- **Dead-letter with context**: original topic, partition, offset, key, error and attempt count, and a tool to replay from the DLQ.\n- **Plan partition counts** for future throughput; increasing them later remaps keys.\n- **Process within a partition concurrently only by key**: if you fan a partition out to a worker pool, route by key to sub-queues and commit an offset only when every record before it is done.",
  ),
  mistakes: [
    {
      title: 'Fanning a partition out to an unordered worker pool',
      wrong: `for rec := range records {
	go handle(rec) // events for the same account now race
}`,
      right: `workers := make([]chan Record, n)
// ... start one goroutine per channel ...
for rec := range records {
	workers[hash(rec.Key)%n] <- rec // same key, same worker, same order
}`,
      explanation: "Kafka delivered the partition in order; spawning a goroutine per record throws that away. Route by key to a fixed set of sequential workers, and track the highest offset for which all earlier records are done before committing.",
    },
    {
      title: 'Using a random or missing key for events that must be ordered',
      explanation: "Without a key, a deposit and a withdrawal for the same account can land on different partitions and be processed by different consumers in either order. Key by the entity whose invariant you care about.",
    },
    {
      title: 'Retrying a poison message forever',
      explanation: "Infinite retries on a record that will never succeed stall the partition and grow lag without bound. Cap attempts, then dead-letter (and park the key if order matters), and alert.",
    },
  ],
  bestPractices: [
    "Require order only per entity, and key messages by that entity.",
    "Size partitions for future parallelism; avoid changing the count for ordered topics.",
    "Keep per-key processing sequential even when processing concurrently.",
    "Cap retries, dead-letter poison messages with full context, and monitor per-partition lag.",
    "Use cooperative rebalancing and static membership to reduce rebalance pauses.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: "A topic has 4 partitions and a consumer group has 6 members. What happens?",
      options: [
        'Each partition is shared by 1.5 consumers',
        'Four consumers get one partition each; two are idle',
        'Kafka creates two more partitions',
        'All six consume every partition',
      ],
      answer: 1,
      explanation: "Within a group a partition is assigned to exactly one member. Parallelism is capped by the partition count.",
    },
    {
      kind: 'mcq',
      prompt: "Events for one order must be processed in order. Which key should the producer use?",
      options: ['A random UUID per event', 'The event type', 'The order id', 'No key, for even distribution'],
      answer: 2,
      explanation: "All events with the same order id hash to the same partition and are consumed in order by one consumer.",
    },
    {
      kind: 'predict',
      prompt: "A partition-to-key mapping uses `key % partitions`. Which keys change partition when going from 3 to 4 partitions?",
      code: `package main

import "fmt"

func main() {
	for key := 0; key < 8; key++ {
		if key%3 != key%4 {
			fmt.Print(key, " ")
		}
	}
	fmt.Println()
}`,
      answer: `3 4 5 6 7`,
      explanation: "Only keys 0, 1 and 2 keep their partition. Most keys move, so events already queued for a key in its old partition may be processed after newer events in its new one.",
    },
    {
      kind: 'mcq',
      prompt: "A consumer moves a poison record to a dead-letter topic and continues. What ordering risk does this introduce?",
      options: [
        'None: dead-lettering preserves order',
        'Later events for the same key are processed without the dead-lettered one, possibly violating that entity\'s invariants',
        'All partitions are reordered',
        'The dead-letter topic is processed first',
      ],
      answer: 1,
      explanation: "Skipping a record means its successors for the same key run without it. If that matters, park the key's later events until the poison record is fixed.",
    },
  ],
  exercises: [
    {
      id: 'b4-ordered-by-key',
      title: 'Concurrent processing that keeps per-key order',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement `ProcessByKey(msgs []Msg, workers int, handle func(Msg))`. It must:",
        "- start `workers` goroutines, each reading from its own channel and calling `handle` sequentially;\n- route each message to worker `hash(Key) % workers` (use the provided `hash`), in input order;\n- return only after every message has been handled.",
        "The tests check that every message is handled exactly once and that, for every key, messages are handled in input order, while `handle` sleeps briefly to tempt goroutines to overtake each other.",
      ),
      starter: `package main

import (
	"fmt"
	"hash/fnv"
)

type Msg struct {
	Key string
	Seq int
}

func hash(s string) uint32 {
	h := fnv.New32a()
	h.Write([]byte(s))
	return h.Sum32()
}

// ProcessByKey handles msgs concurrently across workers while keeping the
// order of messages that share a key.
func ProcessByKey(msgs []Msg, workers int, handle func(Msg)) {
	// TODO
}

func main() {
	msgs := []Msg{{"a", 1}, {"b", 1}, {"a", 2}, {"b", 2}}
	ProcessByKey(msgs, 2, func(m Msg) { fmt.Println(m.Key, m.Seq) })
}`,
      solution: `package main

import (
	"fmt"
	"hash/fnv"
	"sync"
)

type Msg struct {
	Key string
	Seq int
}

func hash(s string) uint32 {
	h := fnv.New32a()
	h.Write([]byte(s))
	return h.Sum32()
}

// ProcessByKey handles msgs concurrently across workers while keeping the
// order of messages that share a key.
func ProcessByKey(msgs []Msg, workers int, handle func(Msg)) {
	chans := make([]chan Msg, workers)
	var wg sync.WaitGroup
	for i := range chans {
		chans[i] = make(chan Msg, 8)
		ch := chans[i]
		wg.Go(func() {
			for m := range ch {
				handle(m)
			}
		})
	}
	for _, m := range msgs {
		chans[hash(m.Key)%uint32(workers)] <- m
	}
	for _, ch := range chans {
		close(ch)
	}
	wg.Wait()
}

func main() {
	msgs := []Msg{{"a", 1}, {"b", 1}, {"a", 2}, {"b", 2}}
	ProcessByKey(msgs, 2, func(m Msg) { fmt.Println(m.Key, m.Seq) })
}`,
      hints: [
        "Create one channel per worker and one goroutine ranging over each channel.",
        "Send each message to chans[hash(m.Key) % uint32(workers)].",
        "Close every channel after sending, then wait on a sync.WaitGroup.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"fmt"
	"sync"
	"testing"
	"time"
)

func TestPerKeyOrder(t *testing.T) {
	var msgs []Msg
	for seq := 1; seq <= 20; seq++ {
		for k := 0; k < 6; k++ {
			msgs = append(msgs, Msg{fmt.Sprintf("k%d", k), seq})
		}
	}
	var mu sync.Mutex
	got := map[string][]int{}
	total := 0
	ProcessByKey(msgs, 4, func(m Msg) {
		if m.Seq%3 == 0 {
			time.Sleep(200 * time.Microsecond) // tempt later messages to overtake
		}
		mu.Lock()
		got[m.Key] = append(got[m.Key], m.Seq)
		total++
		mu.Unlock()
	})
	if total != len(msgs) {
		t.Fatalf("handled %d messages, want %d (ProcessByKey must wait for all)", total, len(msgs))
	}
	for k, seqs := range got {
		for i, s := range seqs {
			if s != i+1 {
				t.Fatalf("key %s handled out of order: %v", k, seqs)
			}
		}
	}
}

func TestSingleWorker(t *testing.T) {
	var order []string
	ProcessByKey([]Msg{{"x", 1}, {"y", 1}, {"x", 2}}, 1, func(m Msg) {
		order = append(order, fmt.Sprint(m.Key, m.Seq))
	})
	if fmt.Sprint(order) != "[x1 y1 x2]" {
		t.Fatalf("one worker must preserve total order, got %v", order)
	}
}` },
      expectedOutputDescription: "Both tests pass: all 120 messages handled with per-key order kept across 4 workers, and total order with 1 worker.",
    },
  ],
  realWorld: md(
    "- **Apache Kafka's design documentation** describes partitions as ordered logs, consumer groups and offset tracking ([Kafka 4.1: Design](https://kafka.apache.org/41/design/design/)).\n- **Confluent's consumer documentation** covers group membership, partition assignment, rebalancing and the relevant configuration such as `max.poll.interval.ms` ([Kafka consumer](https://docs.confluent.io/platform/current/clients/consumer.html)).\n- **Amazon SQS FIFO queues** order messages within a message group, the SQS equivalent of a partition key ([FIFO exactly-once processing](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/FIFO-queues-exactly-once-processing.html)).",
  ),
  goConnection: {
    lessons: ['l4-fan-out-fan-in', 'l4-worker-pool', 'l4-closing-channels', 'l4-waitgroup-go', 'l5-message-queues'],
    note: md(
      "Per-key ordering with concurrency is a keyed fan-out (`l4-fan-out-fan-in`): one channel per worker, routing by hash, each worker draining its channel sequentially. Compare with the unkeyed worker pool in `l4-worker-pool`, which maximises throughput and gives up order. Closing the channels ends the workers (`l4-closing-channels`), and `sync.WaitGroup.Go` (`l4-waitgroup-go`) waits for them. `l5-message-queues` connects this to a real broker client.",
    ),
  },
  summary: [
    "Brokers order messages per partition (or queue, or message group), never globally across them.",
    "Key messages by the entity that needs ordering; equal keys share a partition.",
    "A consumer group assigns each partition to one member; rebalances move partitions and redeliver uncommitted records.",
    "Poison messages block their partition; cap retries, dead-letter, and park the key if order matters.",
    "Concurrent processing must stay sequential per key: route by key to fixed workers.",
  ],
  furtherReading: [
    { title: 'Apache Kafka 4.1 documentation: Design', url: 'https://kafka.apache.org/41/design/design/', kind: 'official' },
    { title: 'Confluent: Kafka consumer (groups, rebalancing, configuration)', url: 'https://docs.confluent.io/platform/current/clients/consumer.html', kind: 'official' },
    { title: 'Patterns of Distributed Systems: Fixed Partitions', url: 'https://martinfowler.com/articles/patterns-of-distributed-systems/fixed-partitions.html', kind: 'blog' },
    { title: 'Designing Data-Intensive Applications (Kleppmann), chapter 11', url: 'https://dataintensive.net/', kind: 'book' },
  ],
  thinking: {
    model:
      "Picture each partition as a single-lane road: cars on one lane never overtake, but nothing orders cars on different lanes. Ordering is something you buy for one key by forcing all its messages into one lane, and you pay for it with that lane's speed and its blockages.",
    questions: [
      'Which entity actually needs its events in order: the order, the account, the user, or nothing at all?',
      'Is that entity id the message key, so all its events share one partition?',
      'What happens to order when a consumer crashes mid-batch and its partition moves to another member?',
      'If one message for a key fails forever, what happens to every later message for that key?',
      'Does the consumer process anything concurrently, and if so, is it still sequential per key?',
    ],
    approach: [
      "Write down the ordering requirement as 'events for X must apply in the order they were produced'; if no X exists, you do not need ordering.",
      'Key every message by X and check that producers cannot reorder (retries with idempotent producers, one in-flight batch where needed).',
      'Trace a rebalance: which offsets were committed, which records get redelivered, and whether the handler tolerates seeing them again.',
      'Decide the poison-message policy up front: bounded retries, dead-letter, and whether later messages for that key must wait (park the key) or may skip ahead.',
      'If you add worker concurrency, route by hash(key) to fixed workers instead of a shared pool, and commit only offsets below the lowest unfinished one.',
    ],
    rulesOfThumb: [
      'Order per entity, never globally; a design that needs global order usually needs one partition and will not scale.',
      "Partition count caps consumer parallelism inside one group, so choose it for future peak, not today's load.",
      'Treat every rebalance as a redelivery event; handlers must be idempotent anyway.',
      'Version or sequence-number your events when consumers can detect gaps or stale updates; it is cheaper than perfect delivery order. This fails when the consumer cannot hold or reorder state per key.',
    ],
    misconceptions: [
      {
        myth: 'A topic is an ordered queue.',
        reality: 'Only each partition is ordered; a topic with 12 partitions is 12 independent orders.',
      },
      {
        myth: 'More consumers always means more throughput.',
        reality: 'Members beyond the partition count sit idle; the partition count is the ceiling.',
      },
    ],
    models: ['invariants-first', 'assume-it-happens-twice', 'name-the-tradeoff'],
  },
}
