import type { Lesson } from '../../../../types/content.ts'
import { fence, md } from './md.ts'

export const lesson: Lesson = {
  id: 'b2-comm-sync-async',
  moduleId: 'b2-m5-communication',
  title: 'Synchronous and asynchronous communication',
  minutes: 14,
  glossary: ['sd-temporal-coupling', 'sd-message-queue', 'sd-backpressure', 'sd-dead-letter-queue', 'sd-outbox', 'sd-inbox-pattern', 'sd-at-least-once', 'sd-pub-sub'],
  objectives: [
    'Distinguish synchronous request-response from asynchronous messaging by who waits and who must be up',
    'Compute the availability of a synchronous call chain and explain why it multiplies down',
    'Explain temporal coupling and how a queue removes it, and what a queue adds (delivery semantics, lag, ordering)',
    'Decide per interaction which parts of a use case must be synchronous and which can be deferred',
    'Implement a bounded queue in Go that applies backpressure instead of growing without limit',
  ],
  skills: ['architecture', 'distributed', 'concurrency'],
  intro: md(
    "Every interaction between two components has a **communication style**. In **synchronous** request-response the caller sends a request and waits for the answer before it continues: an HTTP call, a gRPC call, a SQL query. In **asynchronous** messaging the sender hands a message to a channel (a queue or a log such as RabbitMQ or Kafka) and carries on; a consumer processes it later, possibly seconds or hours later.",
    "The difference is not syntax (you can make an HTTP call in a goroutine and not wait) but **coupling in time**. A synchronous call needs the callee to be **up and fast right now**, for every request. Chain five such calls and a user request needs all five services healthy at the same moment. A message only needs the broker to be up when it is sent; the consumer can be down, slow or being deployed.",
    "Asynchrony is not free. A queue introduces **delivery semantics** (at-most-once, at-least-once, and the duplicates that come with retries), **lag** (the result is not visible immediately), **ordering** questions and a new component to operate. This lesson is about choosing deliberately, interaction by interaction.",
  ),
  analogy: md(
    "A phone call is synchronous: both people must be available at the same time, and while you are on hold you can do nothing else. If the other person is busy, the call fails.",
    "A letter in a mailbox is asynchronous: you post it and walk away. The recipient reads it when they get home. If they are on holiday the letters pile up (a **backlog**) and are read on their return. But you don't get an answer straight away, a letter can be delivered twice if the post office re-sends it, and if the mailbox is full the postman cannot leave any more (**backpressure**).",
  ),
  visual: {
    spec: { kind: 'concept', props: { concept: 'message-queue' } },
    caption: md(
      "A queue between a producer and consumers. Produce faster than consumers can handle and watch the backlog grow; stop a consumer and messages wait instead of failing. That waiting is the whole point, and also the cost: someone has to watch the backlog and the lag.",
    ),
  },
  internals: md(
    "### Who waits, and who must be up",
    "- **Synchronous (request-response)**: the caller blocks (or holds a goroutine and a connection) until the reply or a timeout. Caller and callee must both be available, and the caller's latency includes the callee's. Errors come back directly, so the caller can react (show a message, try another path).\n- **Asynchronous (messaging)**: the sender's work ends when the broker has durably accepted the message. The consumer pulls or is pushed messages later. The sender learns about failures only indirectly (a reply message, a dead-letter queue, a status it can poll).",
    "### Availability multiplies along a synchronous chain",
    "If a request needs services A, B and C to all succeed, and their failures are independent, the request succeeds with probability `a × b × c`. Five dependencies at 99.9% each give about 99.5%: roughly five times the downtime of any single one. A deep synchronous call graph inherits every dependency's bad day, and overload makes it worse: Google's SRE book chapter on [cascading failures](https://sre.google/sre-book/addressing-cascading-failures/) shows how one slow dependency exhausts its callers' threads and queues. (Real failures are often correlated, a shared database or network, which can make things worse than the product suggests.)",
    "Latency adds up the same way: the caller's p99 is at least the sum along the slowest path, and **tail latency amplifies** when a request fans out to many callees, because the slowest of N answers is what the user waits for.",
    "### Temporal coupling and what a queue changes",
    "**Temporal coupling** means two components must be running at the same time for work to happen. A queue removes it: the producer writes, the consumer reads whenever it can. That also gives **load leveling** (Azure Architecture Center's [Queue-Based Load Leveling](https://learn.microsoft.com/en-us/azure/architecture/patterns/queue-based-load-leveling) pattern): bursts are absorbed by the queue and drained at the consumer's pace.",
    "What you take on in exchange:",
    "- **Delivery semantics.** Brokers typically offer at-least-once delivery: a message is redelivered if the consumer crashes before acknowledging it. Consumers must therefore be **idempotent** (processing a message twice has the same effect as once). Exactly-once *processing* is something you build (dedup by message id, transactional writes), not something the network gives you.\n- **Eventual results.** The user sees \"order received\", not \"email sent\". The UI and API must model pending states.\n- **Ordering.** A single queue with one consumer is FIFO; several consumers or partitions process in parallel and may reorder. Kafka guarantees order only within a partition.\n- **Backlog and backpressure.** A queue is a buffer, and buffers fill. If consumers are permanently slower than producers, the backlog grows until memory, disk or retention limits are hit. A bounded queue must either block the producer, reject (`429`, `ErrFull`) or drop, and you have to choose which.\n- **Operations.** A broker is another stateful system to run, monitor (lag, depth, oldest message age) and secure.",
    "### Hybrid is the norm",
    "Most real use cases mix both. In a checkout, charging the card is synchronous because the user must know whether it worked; sending the receipt, updating analytics and notifying the warehouse can be messages. The design question is per interaction: **does the caller need the result to answer its own caller?** If yes, synchronous (with a timeout). If no, consider a message.",
  ),
  deepDive: md(
    "### Synchronous APIs over asynchronous work",
    "A common shape for long work is the **asynchronous request-reply** pattern: `POST /reports` returns `202 Accepted` with a `Location: /reports/42` header; the client polls `GET /reports/42` (or receives a webhook) until the status is `done`. RFC 9110 defines 202 as \"the request has been accepted for processing, but the processing has not been completed\".",
    "### Publishing reliably",
    "\"Write to the database, then publish to Kafka\" has a gap: crash between the two and the event is lost; publish first and the database write may fail. The **transactional outbox** pattern writes the event into an `outbox` table in the same transaction as the business change, and a relay publishes outbox rows to the broker (see [microservices.io](https://microservices.io/patterns/data/transactional-outbox.html)). It turns the publish into at-least-once, which is why consumers still need idempotency.",
    fence(`BEGIN;
INSERT INTO orders (id, total) VALUES ('o-2', 4200);
INSERT INTO outbox (id, topic, payload) VALUES ('evt-91', 'order.placed', '{"order":"o-2"}');
COMMIT;
-- a separate relay reads outbox rows, publishes them, then marks them sent`, 'sql'),
    "### Go: channels are not a broker",
    "A buffered Go channel is an in-process queue with backpressure built in (a send blocks when the buffer is full). It is a fine way to decouple goroutines, but it lives in one process's memory: a crash or a deploy loses everything in it. Use a durable broker when messages must survive the process.",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Checkout: synchronous where the user needs the answer, messages for the rest',
        design: {
          nodes: [
            { id: 'client', kind: 'client', label: 'Shopper', x: 70, y: 260 },
            { id: 'lb', kind: 'load-balancer', label: 'Load balancer', x: 220, y: 260, replicas: 2 },
            { id: 'checkout', kind: 'go-service', label: 'checkout', x: 400, y: 260, replicas: 3, config: { sync: 'payments, orders DB', async: 'order.placed event' } },
            { id: 'payments', kind: 'microservice', label: 'payments', x: 600, y: 110, replicas: 2, config: { timeout: '2s' } },
            { id: 'db', kind: 'postgres', label: 'orders DB', x: 600, y: 260, replicas: 2 },
            { id: 'kafka', kind: 'kafka', label: 'Kafka: order.placed', x: 600, y: 430, replicas: 3 },
            { id: 'email', kind: 'worker', label: 'receipt emailer', x: 830, y: 360, replicas: 2 },
            { id: 'warehouse', kind: 'worker', label: 'warehouse notifier', x: 830, y: 500, replicas: 2 },
            { id: 'mon', kind: 'monitoring', label: 'Monitoring (consumer lag)', x: 400, y: 500 },
          ],
          edges: [
            { id: 'c-lb', from: 'client', to: 'lb', protocol: 'https' },
            { id: 'lb-co', from: 'lb', to: 'checkout', protocol: 'http' },
            { id: 'co-pay', from: 'checkout', to: 'payments', protocol: 'grpc', label: 'Charge (sync)' },
            { id: 'co-db', from: 'checkout', to: 'db', protocol: 'sql', label: 'order + outbox row' },
            { id: 'co-k', from: 'checkout', to: 'kafka', protocol: 'kafka', async: true, label: 'publish order.placed' },
            { id: 'k-em', from: 'kafka', to: 'email', protocol: 'kafka', async: true },
            { id: 'k-wh', from: 'kafka', to: 'warehouse', protocol: 'kafka', async: true },
            { id: 'co-mon', from: 'checkout', to: 'mon', protocol: 'otlp', async: true },
          ],
          flows: [
            {
              id: 'checkout', name: 'Place an order', steps: [
                { edge: 'c-lb', note: 'POST /orders' },
                { edge: 'lb-co' },
                { edge: 'co-pay', note: 'the user must know if the charge worked' },
                { edge: 'co-pay', reverse: true, note: 'approved' },
                { edge: 'co-db', note: 'order row and outbox row in one transaction' },
                { edge: 'co-db', reverse: true },
                { edge: 'co-k', note: 'fire and forget: checkout does not wait for consumers' },
                { edge: 'lb-co', reverse: true },
                { edge: 'c-lb', reverse: true, note: '201 Created, receipt "on its way"' },
              ],
            },
            {
              id: 'later', name: 'Later, at the consumers\' pace', steps: [
                { edge: 'k-em', note: 'receipt email; redelivered if the emailer crashes' },
                { edge: 'k-wh', note: 'warehouse notified; can be down for minutes without failing checkouts' },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "The synchronous path (shopper → load balancer → checkout → payments / orders DB) is what the user waits for and what must be up. The emailer and warehouse notifier hang off Kafka: they can be slow, deployed or down without failing a single checkout, but their work happens later and may be delivered twice. Play both flows and count the hops each user request depends on.",
    ),
  },
  tradeoffs: md(
    "- **Synchronous request-response**: simple to write, read and debug; immediate result and error; easy to trace. Cost: temporal coupling, availability multiplies down the chain, latency adds up, and an overloaded callee drags its callers down (threads, goroutines and connections pile up waiting).\n- **Asynchronous messaging**: absorbs bursts, survives consumer outages, lets producers and consumers scale and deploy independently, and fans out to many consumers. Cost: a broker to run, eventual results, duplicates and reordering to design for, harder end-to-end debugging (you need correlation ids and lag metrics), and no natural place to return an error to the user.\n- **Hybrid**: synchronous for what the caller needs to answer *now* (authorization, payment, read-your-own-write), asynchronous for side effects (notifications, search indexing, analytics). This is the usual answer, but the boundary must be explicit in the API (pending states, 202 Accepted).",
    "There is no universal winner. A small system with one database and two services may be best served by plain synchronous calls with timeouts. A system with spiky load and many downstream reactions benefits from a queue. Pick per interaction, and write down why.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"errors"
	"fmt"
)

var ErrUnavailable = errors.New("unavailable")

// Service is a downstream dependency that is either up or down right now.
type Service struct {
	Name string
	Up   bool
}

func (s *Service) Call(msg string) error {
	if !s.Up {
		return fmt.Errorf("%s: %w", s.Name, ErrUnavailable)
	}
	return nil
}

// availability of a chain where every hop must succeed: the product.
func availability(parts ...float64) float64 {
	a := 1.0
	for _, p := range parts {
		a *= p
	}
	return a
}

// Synchronous: the caller waits for every dependency, so any one failure fails the request.
func checkoutSync(order string, deps ...*Service) error {
	for _, d := range deps {
		if err := d.Call(order); err != nil {
			return fmt.Errorf("checkout %s: %w", order, err)
		}
	}
	return nil
}

// Queue is an in-memory FIFO standing in for a broker.
type Queue struct{ msgs []string }

func (q *Queue) Publish(m string) { q.msgs = append(q.msgs, m) }

// drain delivers queued messages; failed ones stay queued for a later retry.
func drain(q *Queue, consumer *Service) (delivered int) {
	var keep []string
	for _, m := range q.msgs {
		if err := consumer.Call(m); err != nil {
			keep = append(keep, m)
			continue
		}
		delivered++
	}
	q.msgs = keep
	return delivered
}

func main() {
	fmt.Printf("1 hop at 99.9%%:   %.4f\\n", availability(0.999))
	fmt.Printf("5 hops at 99.9%%:  %.4f\\n", availability(0.999, 0.999, 0.999, 0.999, 0.999))
	fmt.Printf("10 hops at 99.5%%: %.4f\\n", availability(0.995, 0.995, 0.995, 0.995, 0.995, 0.995, 0.995, 0.995, 0.995, 0.995))

	payments := &Service{Name: "payments", Up: true}
	email := &Service{Name: "email", Up: false}

	// Everything synchronous: the email outage fails the checkout.
	fmt.Println("sync:", checkoutSync("o-1", payments, email))

	// Payment stays synchronous (the user must know); the email becomes a message.
	q := &Queue{}
	if err := checkoutSync("o-2", payments); err == nil {
		q.Publish("send receipt for o-2")
		fmt.Println("async: o-2 accepted, queued:", len(q.msgs))
	}
	n := drain(q, email)
	fmt.Println("drain while email is down:", n, "delivered,", len(q.msgs), "waiting")
	email.Up = true
	n = drain(q, email)
	fmt.Println("drain after recovery:", n, "delivered,", len(q.msgs), "waiting")
}`,
    expectedOutput: `1 hop at 99.9%:   0.9990
5 hops at 99.9%:  0.9950
10 hops at 99.5%: 0.9511
sync: checkout o-1: email: unavailable
async: o-2 accepted, queued: 1
drain while email is down: 0 delivered, 1 waiting
drain after recovery: 1 delivered, 0 waiting`,
  },
  walkthrough: [
    { lines: [10, 21], text: "A `Service` stands in for a remote dependency that is up or down at the moment of the call. A real one would be an HTTP or gRPC client with a timeout." },
    { lines: [23, 30], text: "Serial availability is the **product** of the parts, assuming independent failures. Every extra synchronous hop can only lower it." },
    { lines: [32, 40], text: "`checkoutSync` waits on each dependency in turn. The first failure aborts the whole request and is returned to the caller: that is temporal coupling in code." },
    { lines: [42, 59], text: "A minimal queue. `drain` plays the consumer: messages it cannot process stay queued for the next attempt instead of being lost or failing the producer." },
    { lines: [61, 65], text: "Five hops at 99.9% give 99.5%, ten at 99.5% give about 95.1%. These are model numbers (independent failures), but the direction is always down." },
    { lines: [67, 71], text: "With the receipt email on the synchronous path, an email outage fails the checkout even though the payment succeeded." },
    { lines: [73, 83], text: "Split the use case: the payment stays synchronous, the receipt becomes a message. The checkout succeeds during the email outage; the message waits and is delivered after recovery." },
  ],
  failureExperiment: {
    spec: { kind: 'dist', props: { experiment: 'backpressure' } },
    instructions: md(
      "**Experiment 1 (simulation).** In the backpressure experiment, set the producer rate above the consumer rate. Watch the queue depth grow and the age of the oldest message rise: every new message now waits longer. Then bound the queue and compare the three policies: **block** the producer, **reject** new work, or **drop**. Which one keeps latency bounded, and who pays for it?",
      "**Experiment 2 (Go, real execution).** In the example, set `payments.Up = false` before the async checkout. Observe that nothing is queued: the synchronous part still fails the request, and moving the email to a queue did not protect you from the payment dependency. Then make the queue unbounded and imagine the email service down for a day at 100 orders a second: the backlog is 8.64 million messages. A queue moves the failure in time; it does not make it disappear.",
    ),
  },
  production: md(
    "- **Every synchronous call needs a timeout** (and a deadline propagated with `context.Context`). Without one, a slow dependency holds goroutines and connections until the caller runs out of them.\n- **Monitor queues by lag, not just depth**: oldest-message age and consumer lag (Kafka: offsets behind) tell you how stale the downstream state is. Alert when lag exceeds what the business tolerates.\n- **Dead-letter queues**: a message that fails every retry (a poison message) must be parked somewhere visible instead of blocking the queue or being retried forever.\n- **Idempotent consumers**: assume at-least-once delivery. Deduplicate by a message id or make the effect naturally idempotent (`UPSERT`, `SET status = 'shipped'`).\n- **Correlation ids** travel in message headers so a trace or log search can follow one order across the synchronous call and every asynchronous consumer.\n- **Capacity**: size consumers for the steady-state arrival rate plus catch-up headroom after an outage; a queue that drains slower than it fills never recovers.",
  ),
  mistakes: [
    {
      title: 'Putting side effects on the synchronous path',
      wrong: `func (h *Handler) PlaceOrder(ctx context.Context, o Order) error {
	if err := h.payments.Charge(ctx, o); err != nil {
		return err
	}
	if err := h.mailer.SendReceipt(ctx, o); err != nil {
		return err // the order is paid, but the user sees an error
	}
	return h.analytics.Track(ctx, "order_placed", o.ID)
}`,
      right: `func (h *Handler) PlaceOrder(ctx context.Context, o Order) error {
	if err := h.payments.Charge(ctx, o); err != nil {
		return err
	}
	// one durable event; receipt and analytics consume it later
	return h.orders.SaveWithOutbox(ctx, o, Event{Type: "order.placed", OrderID: o.ID})
}`,
      explanation: "The email and analytics calls add two more dependencies whose outages now fail paid orders, and a retry by the client may charge twice. Keep only what the caller needs on the synchronous path; publish the rest.",
    },
    {
      title: 'An unbounded queue as a shock absorber',
      wrong: `jobs := make(chan Job, 1_000_000) // "big enough"`,
      right: `jobs := make(chan Job, 1000)
select {
case jobs <- j:
default:
	return ErrOverloaded // tell the caller to back off (e.g. 429/503)
}`,
      explanation: "A huge buffer hides overload until memory runs out, and every queued item waits longer and longer (often past the point the client still cares). A bounded queue with an explicit policy (block, reject, drop) makes overload visible and keeps latency bounded.",
    },
    {
      title: 'Assuming the broker delivers exactly once',
      explanation: "At-least-once is the normal guarantee: a consumer that crashes after doing the work but before acknowledging will get the message again. A consumer that, for example, `INSERT`s a payment row per message will double-charge. Store processed message ids or make the write idempotent.",
    },
    {
      title: 'Making async calls look synchronous',
      explanation: "Publishing a request message and then blocking the HTTP handler until a reply message arrives (request-reply over a queue) brings back temporal coupling plus broker latency and a correlation problem. If the caller must wait, use a synchronous call with a timeout; if it need not, return `202 Accepted` and a status resource.",
    },
  ],
  bestPractices: [
    "Ask per interaction: does the caller need this result to answer its own caller? If not, consider a message.",
    "Keep synchronous chains short, and give every hop a timeout and a deadline from `context.Context`.",
    "Bound every queue and choose an overload policy explicitly: block, reject or drop.",
    "Design consumers to be idempotent; at-least-once delivery means duplicates.",
    "Publish events reliably with a transactional outbox rather than \"write, then publish\".",
    "Monitor consumer lag and oldest-message age, and route poison messages to a dead-letter queue.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'Serial chains multiply; redundancy helps. What does this print?',
      code: `package main

import "fmt"

func serial(ps ...float64) float64 {
	a := 1.0
	for _, p := range ps {
		a *= p
	}
	return a
}

func main() {
	fmt.Printf("%.4f\\n", serial(0.99, 0.99, 0.99))
	// two independent replicas of a 99% service: fails only if both fail
	pair := 1 - (1-0.99)*(1-0.99)
	fmt.Printf("%.4f\\n", pair)
	fmt.Printf("%.4f\\n", serial(0.99, pair))
}`,
      answer: `0.9703
0.9999
0.9899`,
      explanation: "Three 99% hops in series: 0.99³ ≈ 0.9703. Two independent replicas fail together with probability 0.01 × 0.01, so the pair is 99.99% available. A 99% hop followed by that pair is limited by the weakest link: 0.99 × 0.9999 ≈ 0.9899.",
    },
    {
      kind: 'mcq',
      prompt: 'What does putting a queue between a producer and a consumer remove?',
      options: [
        'The need for the consumer to be idempotent',
        'Temporal coupling: the consumer no longer has to be up when the producer sends',
        'All latency between the two components',
        'The possibility of message reordering',
      ],
      answer: 1,
      explanation: "A queue lets the two sides run at different times and speeds. It adds latency rather than removing it, and it introduces duplicates (so idempotency matters more) and, with several consumers or partitions, reordering.",
    },
    {
      kind: 'findbug',
      prompt: 'This checkout handler is meant to succeed whenever the payment succeeds. Which line breaks that?',
      code: `func (h *Handler) Checkout(ctx context.Context, o Order) error {
	if err := h.payments.Charge(ctx, o); err != nil {
		return fmt.Errorf("charge: %w", err)
	}
	if err := h.store.Save(ctx, o); err != nil {
		return fmt.Errorf("save: %w", err)
	}
	if err := h.email.Send(ctx, o.Customer, receipt(o)); err != nil {
		return fmt.Errorf("email: %w", err)
	}
	return nil
}`,
      bugLines: [8, 9],
      explanation: "The receipt email is a side effect the caller does not need to answer the request, yet it sits on the synchronous path and returns an error for an order that is already paid and saved. Publish an event (ideally via an outbox written in the same transaction as the order) and let a consumer send the email.",
    },
    {
      kind: 'mcq',
      prompt: 'Producers send 500 msg/s; consumers can process 400 msg/s; the queue is unbounded. What happens over a long period?',
      options: [
        'The queue reaches a steady size and stays there',
        'The backlog grows by about 100 msg/s, so waiting time keeps rising until a resource limit is hit',
        'The broker automatically slows the producers to 400 msg/s',
        'Messages are processed out of order but nothing else changes',
      ],
      answer: 1,
      explanation: "If arrival rate exceeds service rate, a queue never stabilizes: depth and the age of the oldest message grow without bound. You must add consumers, shed load, or bound the queue and push back on producers.",
    },
  ],
  exercises: [
    {
      id: 'b2-sync-async-mailbox',
      title: 'Chain availability and a bounded mailbox',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Implement two building blocks:",
        "- `SerialAvailability(parts ...float64) float64`: the availability of a synchronous chain where every hop must succeed (the product; `1.0` for no parts).\n- A bounded FIFO `Mailbox`: `Offer(m)` enqueues or returns `ErrFull` **without storing** the message when it already holds `cap` messages; `Poll()` removes and returns the oldest message, with `ok == false` when empty; `Len()` reports how many are waiting.",
        "Rejecting instead of growing is backpressure: the producer learns it must slow down.",
      ),
      starter: `package main

import (
	"errors"
	"fmt"
)

var ErrFull = errors.New("queue full")

// SerialAvailability is the availability of a synchronous chain in which
// every hop must succeed: the product of the parts (1.0 for no parts).
func SerialAvailability(parts ...float64) float64 {
	// TODO
	return 0
}

// Mailbox is a bounded FIFO queue between a producer and a consumer.
type Mailbox struct {
	cap  int
	msgs []string
}

func NewMailbox(capacity int) *Mailbox { return &Mailbox{cap: capacity} }

// Offer enqueues m, or returns ErrFull without blocking when the mailbox
// already holds cap messages (backpressure: the producer must slow down).
func (b *Mailbox) Offer(m string) error {
	// TODO: enforce the bound
	b.msgs = append(b.msgs, m)
	return nil
}

// Poll removes and returns the oldest message; ok is false when empty.
func (b *Mailbox) Poll() (m string, ok bool) {
	// TODO
	return "", false
}

func (b *Mailbox) Len() int { return len(b.msgs) }

func main() {
	b := NewMailbox(2)
	fmt.Println(b.Offer("a"), b.Offer("b"), b.Offer("c"))
	fmt.Printf("%.3f\\n", SerialAvailability(0.99, 0.99))
}`,
      solution: `package main

import (
	"errors"
	"fmt"
)

var ErrFull = errors.New("queue full")

// SerialAvailability is the availability of a synchronous chain in which
// every hop must succeed: the product of the parts (1.0 for no parts).
func SerialAvailability(parts ...float64) float64 {
	a := 1.0
	for _, p := range parts {
		a *= p
	}
	return a
}

// Mailbox is a bounded FIFO queue between a producer and a consumer.
type Mailbox struct {
	cap  int
	msgs []string
}

func NewMailbox(capacity int) *Mailbox { return &Mailbox{cap: capacity} }

// Offer enqueues m, or returns ErrFull without blocking when the mailbox
// already holds cap messages (backpressure: the producer must slow down).
func (b *Mailbox) Offer(m string) error {
	if len(b.msgs) >= b.cap {
		return ErrFull
	}
	b.msgs = append(b.msgs, m)
	return nil
}

// Poll removes and returns the oldest message; ok is false when empty.
func (b *Mailbox) Poll() (m string, ok bool) {
	if len(b.msgs) == 0 {
		return "", false
	}
	m = b.msgs[0]
	b.msgs = b.msgs[1:]
	return m, true
}

func (b *Mailbox) Len() int { return len(b.msgs) }

func main() {
	b := NewMailbox(2)
	fmt.Println(b.Offer("a"), b.Offer("b"), b.Offer("c"))
	fmt.Printf("%.3f\\n", SerialAvailability(0.99, 0.99))
}`,
      hints: [
        "Start the product at `1.0` and multiply each part in.",
        "In `Offer`, check `len(b.msgs) >= b.cap` before appending and return `ErrFull`.",
        "In `Poll`, take `b.msgs[0]` and reslice with `b.msgs = b.msgs[1:]`.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"errors"
	"math"
	"testing"
)

func TestSerialAvailability(t *testing.T) {
	cases := []struct {
		parts []float64
		want  float64
	}{
		{nil, 1},
		{[]float64{0.999}, 0.999},
		{[]float64{0.99, 0.99}, 0.9801},
		{[]float64{0.999, 0.999, 0.999}, 0.997002999},
	}
	for _, c := range cases {
		if got := SerialAvailability(c.parts...); math.Abs(got-c.want) > 1e-9 {
			t.Errorf("SerialAvailability(%v) = %v, want %v", c.parts, got, c.want)
		}
	}
}

func TestMailboxFIFOAndBackpressure(t *testing.T) {
	b := NewMailbox(2)
	if err := b.Offer("a"); err != nil {
		t.Fatalf("Offer a: %v", err)
	}
	if err := b.Offer("b"); err != nil {
		t.Fatalf("Offer b: %v", err)
	}
	if err := b.Offer("c"); !errors.Is(err, ErrFull) {
		t.Fatalf("Offer on a full mailbox = %v, want ErrFull", err)
	}
	if b.Len() != 2 {
		t.Fatalf("Len = %d, want 2 (rejected message must not be stored)", b.Len())
	}
	if m, ok := b.Poll(); !ok || m != "a" {
		t.Fatalf("Poll = %q,%v, want a,true (FIFO)", m, ok)
	}
	if err := b.Offer("c"); err != nil {
		t.Fatalf("Offer after Poll freed a slot: %v", err)
	}
	for _, want := range []string{"b", "c"} {
		if m, ok := b.Poll(); !ok || m != want {
			t.Fatalf("Poll = %q,%v, want %q,true", m, ok, want)
		}
	}
	if _, ok := b.Poll(); ok {
		t.Fatal("Poll on empty mailbox returned ok=true")
	}
}` },
      expectedOutputDescription: 'Availability is a product; the mailbox is FIFO and rejects with ErrFull when full.',
    },
  ],
  realWorld: md(
    "- Google's SRE book chapter [Addressing Cascading Failures](https://sre.google/sre-book/addressing-cascading-failures/) explains how overload in one synchronous dependency spreads to its callers through exhausted threads, queues and retries, and recommends bounded queues, load shedding and deadlines.\n- The Azure Architecture Center's [Queue-Based Load Leveling](https://learn.microsoft.com/en-us/azure/architecture/patterns/queue-based-load-leveling) pattern describes using a queue as a buffer so a service handles bursts at its own pace, and lists its limits (it does not help when the caller needs a reply with minimal latency).\n- E-commerce checkouts commonly follow the shape in the diagram: charge synchronously, then emit an order event consumed by fulfillment, email and analytics. The [transactional outbox](https://microservices.io/patterns/data/transactional-outbox.html) pattern from Chris Richardson's catalog is the usual way to emit that event reliably.",
  ),
  goConnection: {
    lessons: ['l3-context-basics', 'l3-http-client-production', 'l5-message-queues', 'l5-outbox', 'l5-background-jobs', 'l7-communication-choosing', 'l7-communication-resilience'],
    note: md(
      "In Go, a synchronous dependency is a client call that takes a `context.Context` with a deadline (`context.WithTimeout`) and an `http.Client` with its own `Timeout`. In-process asynchrony is a goroutine plus a **buffered channel**, whose blocking send is backpressure for free, and `select` with `default` turns it into reject-when-full. Durable asynchrony uses a broker client (Kafka, RabbitMQ, NATS) behind a small port interface such as `Publisher`, so the core can be tested with an in-memory fake exactly like the `Queue` in this lesson.",
    ),
  },
  summary: [
    'Synchronous calls need the callee up and fast now; asynchronous messages only need the broker.',
    'Availability multiplies down a synchronous chain and latency adds up; keep chains short with timeouts.',
    'Queues remove temporal coupling and level load, but add lag, duplicates, ordering questions and a broker to run.',
    'Keep on the synchronous path only what the caller needs to answer; publish side effects as messages.',
    'Bound every queue and pick an overload policy; monitor lag and dead-letter poison messages.',
  ],
  furtherReading: [
    { title: 'Addressing Cascading Failures (Google SRE book)', url: 'https://sre.google/sre-book/addressing-cascading-failures/', kind: 'book' },
    { title: 'Queue-Based Load Leveling pattern', url: 'https://learn.microsoft.com/en-us/azure/architecture/patterns/queue-based-load-leveling', kind: 'official', note: 'Azure Architecture Center' },
    { title: 'Pattern: Transactional outbox', url: 'https://microservices.io/patterns/data/transactional-outbox.html', kind: 'blog' },
    { title: 'Enterprise Integration Patterns: Messaging', url: 'https://www.enterpriseintegrationpatterns.com/patterns/messaging/', kind: 'book' },
    { title: 'context package', url: 'https://pkg.go.dev/context', kind: 'package' },
  ],
	thinking: {
		model: 'A synchronous call is a phone call: both sides must be there now, and the caller waits on the line. An asynchronous message is a letter: the sender moves on, and the receiver handles it when it can. Put on the phone only what the caller needs to hear before hanging up; send everything else by letter.',
		questions: [
			'What does the caller need in the response to continue, and what can happen after it has its answer?',
			'If the callee is down or slow right now, what should the caller experience?',
			'How long is the synchronous chain, and what is its combined availability and latency?',
			'If this becomes a message, who handles duplicates, ordering and a message that always fails?',
			'Does the user need to see the result of the deferred work, and how will they find out?',
		],
		approach: [
			'Split the use case into what must be true when the response returns and what may follow.',
			'Keep the first part synchronous, with deadlines on each hop and the shortest possible chain.',
			'Publish the rest as messages (through an outbox if it must not be lost), handled by idempotent consumers.',
			'Bound queues, monitor consumer lag and dead-letter poison messages.',
			'Show deferred work honestly in the product (pending states, notifications) instead of faking a synchronous answer.',
		],
		rulesOfThumb: [
			'Availability multiplies down a synchronous chain: five 99.9 percent hops give about 99.5 percent.',
			'Emails, analytics, search indexing and thumbnails rarely belong on the request path.',
			'Async removes the need for both sides to be up at once; it does not remove the need to agree on the message format.',
			'Wrapping a queue in a request that blocks until the reply arrives brings back all the synchronous coupling, plus a broker.',
		],
		misconceptions: [
			{ myth: 'Making a call asynchronous makes the system faster.', reality: 'It makes the caller\'s response faster; the total work and its completion time stay the same or grow, now with lag to monitor.' },
		],
		models: ['boundaries-and-contracts', 'what-if-it-fails', 'everything-is-a-queue'],
	},
}
