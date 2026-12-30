import type { Lesson } from '../../../types/content.ts'
import { go, list, md } from './md-l7b.ts'

export const lesson: Lesson = {
  id: 'l7-communication-choosing',
  moduleId: 'l7-m11-service-communication',
  title: 'Choosing how services talk',
  minutes: 14,
  glossary: ['sd-grpc', 'sd-rest', 'sd-temporal-coupling', 'sd-message-queue', 'sd-coupling', 'sd-eventual-consistency'],
  objectives: [
    'Compare HTTP/JSON, gRPC and asynchronous messaging on coupling, latency and failure behaviour',
    'Recognise temporal coupling and compute how synchronous call chains multiply unavailability',
    'Decide when a caller needs an answer now (request/response) and when it only needs to announce a fact (event)',
    'Isolate slow consumers with bounded, non-blocking queues',
  ],
  skills: ['distributed', 'architecture', 'backend'],
  intro: md(
    "Once a system is split into services, every interaction is a design choice. **Request/response** (HTTP/JSON or gRPC) is simple to reason about: you call, you get an answer or an error. **Messaging** (a broker such as Kafka, RabbitMQ or NATS) decouples sender and receiver in time: the sender records a fact, and whoever cares processes it later.",
    "Each style creates a different kind of coupling. Synchronous calls couple **availability and latency**: if any service in the chain is down or slow, the request is too. Events remove that, at the price of eventual consistency, duplicate handling and harder debugging. Good designs use both: synchronous for what the user is waiting on, events for everything that can happen afterwards.",
  ),
  analogy: md(
    "A phone call versus a letter. On the phone you get an immediate answer, but only if the other person picks up right now, and you're stuck on the line while they look something up. A letter goes in the postbox whether or not the recipient is home, and several people can get copies, but you won't know when it was read, and you can't use the reply in this conversation.",
  ),
  visual: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Synchronous where the user waits, events for the rest',
        showValidation: false,
        design: {
          nodes: [
            { id: 'client', kind: 'client', label: 'Mobile app', x: 80, y: 300 },
            { id: 'gw', kind: 'api-gateway', label: 'API gateway', x: 260, y: 300 },
            { id: 'orders', kind: 'go-service', label: 'orders', x: 460, y: 300 },
            { id: 'pay', kind: 'microservice', label: 'payments', x: 680, y: 140 },
            { id: 'bus', kind: 'kafka', label: 'orders topic', x: 680, y: 430 },
            { id: 'email', kind: 'worker', label: 'email', x: 890, y: 360 },
            { id: 'analytics', kind: 'worker', label: 'analytics', x: 890, y: 520 },
          ],
          edges: [
            { id: 'e1', from: 'client', to: 'gw', protocol: 'https', label: 'JSON' },
            { id: 'e2', from: 'gw', to: 'orders', protocol: 'grpc' },
            { id: 'e3', from: 'orders', to: 'pay', protocol: 'grpc', label: 'needs the answer now' },
            { id: 'e4', from: 'orders', to: 'bus', protocol: 'kafka', async: true, label: 'OrderPlaced' },
            { id: 'e5', from: 'bus', to: 'email', protocol: 'kafka', async: true },
            { id: 'e6', from: 'bus', to: 'analytics', protocol: 'kafka', async: true },
          ],
          flows: [
            {
              id: 'f1',
              name: 'Place an order',
              steps: [
                { edge: 'e1' },
                { edge: 'e2' },
                { edge: 'e3', note: 'Synchronous: the order cannot be confirmed without a payment result' },
                { edge: 'e3', reverse: true },
                { edge: 'e4', note: 'Fact published (via outbox); orders does not wait for consumers' },
                { edge: 'e2', reverse: true },
                { edge: 'e1', reverse: true, note: 'User gets a response before email is sent' },
                { edge: 'e5', note: 'Email sent later; retried if the email service is down' },
                { edge: 'e6' },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "Play the flow. Payment is on the synchronous path because the response depends on it. Email and analytics consume an event, so their outages and slowness never reach the user. External clients speak HTTP/JSON; internal hops use gRPC. A model of the design, not a benchmark.",
    ),
  },
  internals: md(
    "### Three options",
    list(
      "**HTTP/JSON (REST)**: universal, human-readable, easy to debug with curl, works from browsers. No enforced schema unless you add OpenAPI; JSON encoding costs CPU. Best for public APIs and simple internal ones.",
      "**gRPC**: schema-first, generated clients, binary protobuf, streaming, deadlines in the protocol. Needs HTTP/2 end to end and tooling for debugging; browsers need gRPC-Web or a gateway. Best for internal service-to-service calls with many clients in several languages.",
      "**Messaging/events**: sender and receiver don't need to be up at the same time; one event can fan out to many consumers; load spikes are absorbed by the queue. Costs: eventual consistency, at-least-once duplicates, ordering limited to a partition, and a broker to run and monitor.",
    ),
    "### Coupling you can measure",
    "In a synchronous chain, availability multiplies: four services at 99.9% each give at most 0.999⁴ ≈ 99.6%, about 35 hours of failures a year instead of 9. Latency adds up along the chain, and the tail (p99) of the whole is worse than any single hop's because a slow response anywhere makes the request slow.",
    "### Commands vs events",
    "A **command** (\"charge this card\") asks a specific service to do something and usually needs an answer; that's request/response. An **event** (\"order A1 was placed\") states a fact; the publisher neither knows nor cares who reacts. If you find yourself publishing an event and then waiting for a specific reply event, you've built a slow, hard-to-debug RPC.",
    "### In Go",
    "`net/http` and `encoding/json` cover HTTP/JSON with the stdlib. gRPC needs `google.golang.org/grpc`. Broker clients are third-party modules (for example `github.com/segmentio/kafka-go` or `github.com/twmb/franz-go` for Kafka). Inside one process, channels give the same trade-offs in miniature: an unbuffered send couples sender and receiver in time, a bounded buffer decouples them up to its capacity.",
  ),
  example: {
    runnable: true,
    code: go`package main

import (
	"errors"
	"fmt"
)

var errDown = errors.New("email service unavailable")

type EmailService struct{ up bool }

func (e *EmailService) Send(orderID string) error {
	if !e.up {
		return errDown
	}
	fmt.Println("  email: confirmation for", orderID)
	return nil
}

// Synchronous: the order request waits on the email service.
func placeOrderSync(id string, email *EmailService) error {
	if err := email.Send(id); err != nil {
		return fmt.Errorf("place order %s: %w", id, err)
	}
	return nil
}

// Asynchronous: the order service records an event; a consumer sends email later.
type Queue struct{ events []string }

func placeOrderAsync(id string, q *Queue) error {
	q.events = append(q.events, id) // in production: outbox + broker
	return nil
}

func drain(q *Queue, email *EmailService) {
	for len(q.events) > 0 {
		if err := email.Send(q.events[0]); err != nil {
			fmt.Println("  consumer: will retry later:", err)
			return
		}
		q.events = q.events[1:]
	}
}

func chainAvailability(services ...float64) float64 {
	a := 1.0
	for _, s := range services {
		a *= s
	}
	return a
}

func main() {
	fmt.Printf("4 sync hops at 99.9%%: %.2f%%\n", 100*chainAvailability(0.999, 0.999, 0.999, 0.999))

	email := &EmailService{up: false}
	fmt.Println("sync:", placeOrderSync("A1", email))

	q := &Queue{}
	err := placeOrderAsync("A1", q)
	fmt.Println("async:", err, "queued:", len(q.events))
	drain(q, email)

	email.up = true
	drain(q, email)
	fmt.Println("queued:", len(q.events))
}`,
    expectedOutput: `4 sync hops at 99.9%: 99.60%
sync: place order A1: email service unavailable
async: <nil> queued: 1
  consumer: will retry later: email service unavailable
  email: confirmation for A1
queued: 0`,
  },
  walkthrough: [
    { lines: [10, 18], text: "A dependency that can be down. In real life: a remote service, called over HTTP or gRPC." },
    { lines: [20, 26], text: "Synchronous design: placing an order calls email inline, so the order fails whenever email is down. Temporal coupling." },
    { lines: [28, 34], text: "Asynchronous design: placing an order only records an event. (Production code uses the outbox from the consistency lesson so the event commits with the order.)" },
    { lines: [36, 44], text: "The consumer processes the backlog when it can and stops to retry later on failure, keeping the event." },
    { lines: [46, 52], text: "Availability of a synchronous chain is the product of each hop's availability." },
    { lines: [54, 68], text: "With email down, the sync order fails; the async order succeeds and the email is sent once the service recovers." },
  ],
  mistakes: [
    {
      title: 'Request/response disguised as events',
      wrong: go`bus.Publish("inventory.check", req)
reply := waitFor("inventory.checked", req.ID, 5*time.Second) // blocks the user request`,
      right: go`ctx, cancel := context.WithTimeout(ctx, 300*time.Millisecond)
defer cancel()
avail, err := inventory.Check(ctx, req) // a plain RPC, honest about the dependency`,
      explanation: "If the caller needs the answer to continue, it's a synchronous dependency whatever the transport. Hiding it behind two topics adds latency, correlation logic and failure modes without removing the coupling.",
    },
    {
      title: 'Long synchronous chains',
      explanation: "A request that fans through gateway → orders → pricing → discounts → users → ... multiplies failure probability and adds every hop's tail latency. Collapse chatty hops, cache reference data locally, or move non-essential work to events.",
    },
    {
      title: 'A slow consumer blocking the publisher',
      wrong: go`for _, ch := range subscribers {
	ch <- evt // one stuck subscriber blocks everyone
}`,
      right: go`for _, ch := range subscribers {
	select {
	case ch <- evt:
	default:
		dropped.Add(1) // or spill to durable storage
	}
}`,
      explanation: "An unbounded wait on one consumer couples all of them. Give each consumer its own bounded queue and decide explicitly what happens when it's full.",
    },
  ],
  bestPractices: [
    "Put only what the response depends on in the synchronous path.",
    "Use events for facts that others react to; use RPC for commands that need an answer.",
    "Prefer gRPC for internal calls with many clients and HTTP/JSON at the public edge.",
    "Keep synchronous chains short; every hop multiplies failure and adds tail latency.",
    "Bound every queue and decide what happens when it fills.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'Checkout must tell the user whether their card was charged. Sending the receipt email can be delayed. Which design fits?',
      options: [
        'Both via events',
        'Both via synchronous RPC',
        'Charge via synchronous RPC; receipt via an event',
        'Charge via an event; receipt via synchronous RPC',
      ],
      answer: 2,
      explanation: "The response depends on the charge result, so it belongs on the synchronous path. The receipt is a reaction to a fact and should not make checkout fail when email is down.",
    },
    {
      kind: 'mcq',
      prompt: 'Five services each have 99.9% availability and a request calls all of them in sequence. Roughly what is the best-case availability of the request?',
      options: ['99.9%', '99.5%', '99.0%', '95%'],
      answer: 1,
      explanation: "0.999⁵ ≈ 0.995. Each extra synchronous dependency adds its unavailability to the request's.",
    },
    {
      kind: 'mcq',
      prompt: 'What is a real cost of switching a call from RPC to asynchronous events?',
      options: [
        'Senders must know every consumer',
        'Consumers must handle duplicates and eventual consistency',
        'The sender fails when a consumer is down',
        'Events can only have one consumer',
      ],
      answer: 1,
      explanation: "Brokers deliver at least once and consumers lag, so state converges eventually and handlers must be idempotent.",
    },
  ],
  exercises: [
    {
      id: 'l7-communication-choosing-ex1',
      title: 'A publisher that slow consumers cannot block',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "`Bus` fans events out to subscribers of a topic, each with its own **bounded** channel. The starter's `Publish` does a blocking send, so one stuck subscriber freezes the publisher and every other subscriber.",
        "Rewrite `Publish` so it **never blocks**: deliver to each subscriber whose queue has room, skip those whose queue is full, and return the skipped subscribers' names **sorted**. Subscribers of other topics must not receive the event.",
      ),
      starter: go`package main

import "fmt"

type Event struct {
	Topic string
	ID    string
}

// Bus delivers events to subscribers through bounded per-subscriber queues,
// so one slow subscriber can't block the publisher or the others.
type Bus struct {
	subs map[string][]sub // topic -> subscribers
}

type sub struct {
	name string
	ch   chan Event
}

func NewBus() *Bus { return &Bus{subs: map[string][]sub{}} }

// Subscribe registers name for topic with a queue of the given capacity.
func (b *Bus) Subscribe(topic, name string, capacity int) <-chan Event {
	ch := make(chan Event, capacity)
	b.subs[topic] = append(b.subs[topic], sub{name, ch})
	return ch
}

// Publish never blocks. It returns the sorted names of subscribers whose
// queue was full; those subscribers miss the event.
func (b *Bus) Publish(e Event) []string {
	// TODO: try each subscriber without blocking; collect and sort the full ones.
	for _, s := range b.subs[e.Topic] {
		s.ch <- e
	}
	return nil
}

func main() {
	bus := NewBus()
	email := bus.Subscribe("orders", "email", 1)
	analytics := bus.Subscribe("orders", "analytics", 10)
	fmt.Println(bus.Publish(Event{"orders", "A1"}))
	fmt.Println(bus.Publish(Event{"orders", "A2"})) // email hasn't read yet
	fmt.Println(len(email), len(analytics))
}`,
      solution: go`package main

import (
	"fmt"
	"slices"
)

type Event struct {
	Topic string
	ID    string
}

// Bus delivers events to subscribers through bounded per-subscriber queues,
// so one slow subscriber can't block the publisher or the others.
type Bus struct {
	subs map[string][]sub // topic -> subscribers
}

type sub struct {
	name string
	ch   chan Event
}

func NewBus() *Bus { return &Bus{subs: map[string][]sub{}} }

// Subscribe registers name for topic with a queue of the given capacity.
func (b *Bus) Subscribe(topic, name string, capacity int) <-chan Event {
	ch := make(chan Event, capacity)
	b.subs[topic] = append(b.subs[topic], sub{name, ch})
	return ch
}

// Publish never blocks. It returns the sorted names of subscribers whose
// queue was full; those subscribers miss the event.
func (b *Bus) Publish(e Event) []string {
	var full []string
	for _, s := range b.subs[e.Topic] {
		select {
		case s.ch <- e:
		default:
			full = append(full, s.name)
		}
	}
	slices.Sort(full)
	return full
}

func main() {
	bus := NewBus()
	email := bus.Subscribe("orders", "email", 1)
	analytics := bus.Subscribe("orders", "analytics", 10)
	fmt.Println(bus.Publish(Event{"orders", "A1"}))
	fmt.Println(bus.Publish(Event{"orders", "A2"})) // email hasn't read yet
	fmt.Println(len(email), len(analytics))
}`,
      hints: [
        "A `select` with a `default` case turns a channel send into a try-send.",
        "Collect names in a slice and sort with `slices.Sort` before returning.",
        "A channel created with capacity 0 has no room unless a receiver is waiting, so it is always \"full\" here.",
      ],
      check: { type: 'test', testCode: go`package main

import (
	"slices"
	"testing"
	"time"
)

func TestBus(t *testing.T) {
	bus := NewBus()
	slow := bus.Subscribe("orders", "slow", 1)
	fast := bus.Subscribe("orders", "fast", 3)
	other := bus.Subscribe("payments", "ledger", 1)

	done := make(chan []string)
	go func() { done <- bus.Publish(Event{"orders", "A1"}) }()
	select {
	case full := <-done:
		if len(full) != 0 {
			t.Fatalf("first publish: full = %v, want none", full)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("Publish blocked")
	}

	go func() { done <- bus.Publish(Event{"orders", "A2"}) }()
	select {
	case full := <-done:
		if !slices.Equal(full, []string{"slow"}) {
			t.Fatalf("second publish: full = %v, want [slow]", full)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("Publish blocked on a full subscriber queue; it must never block")
	}

	if got := <-slow; got.ID != "A1" {
		t.Fatalf("slow got %v, want A1", got)
	}
	if len(fast) != 2 {
		t.Fatalf("fast has %d queued events, want 2 (a slow peer must not affect it)", len(fast))
	}
	if len(other) != 0 {
		t.Fatalf("payments subscriber received orders events")
	}
	if full := bus.Publish(Event{"nobody", "X"}); len(full) != 0 {
		t.Fatalf("topic without subscribers: full = %v", full)
	}

	b2 := NewBus()
	b2.Subscribe("t", "zeta", 0)
	b2.Subscribe("t", "alpha", 0)
	if full := b2.Publish(Event{"t", "1"}); !slices.Equal(full, []string{"alpha", "zeta"}) {
		t.Fatalf("full = %v, want sorted [alpha zeta]", full)
	}
}` },
      expectedOutputDescription: '`TestBus` passes.',
    },
  ],
  summary: [
    'Request/response couples availability and latency; messaging decouples them in time.',
    'Synchronous chains multiply unavailability and accumulate tail latency.',
    'Use RPC for commands that need an answer, events for facts others react to.',
    'gRPC suits internal calls; HTTP/JSON suits public edges and simple APIs.',
    'Isolate consumers with bounded queues so one slow reader can\'t stall the rest.',
  ],
  furtherReading: [
    { title: 'gRPC: Core concepts', url: 'https://grpc.io/docs/what-is-grpc/core-concepts/', kind: 'official' },
    { title: 'Google SRE book: Addressing Cascading Failures', url: 'https://sre.google/sre-book/addressing-cascading-failures/', kind: 'book' },
    { title: 'microservices.io: Transactional outbox', url: 'https://microservices.io/patterns/data/transactional-outbox.html', kind: 'tutorial' },
  ],
  thinking: {
    model:
      'Every call between services is a decision about who has to be awake at the same time. A synchronous call says "I cannot finish until you answer", which chains your availability to theirs; an event says "this happened, react when you can", which trades that chain for delay and duplicates.',
    questions: [
      'Is the user waiting for this answer, or only for confirmation that the request was accepted?',
      'Is this a command (do this, tell me whether it worked) or a fact (this happened)?',
      'How many synchronous hops sit on the request path, and what are their combined availability and tail latency?',
      'If the receiver is down for ten minutes, what should happen to the work?',
      'Can every consumer cope with the same message twice, or out of order?',
    ],
    approach: [
      'Draw the request path and mark which steps the user actually waits for.',
      'Keep those on request/response; move everything else behind an event or a queue.',
      'Multiply the availabilities of the remaining synchronous hops and add up their p99s to see what the chain costs.',
      'For each event, decide the delivery guarantee, the idempotency key and how a lagging consumer catches up.',
      'Bound every queue between producer and consumer, and decide what happens when one fills.',
    ],
    rulesOfThumb: [
      'Synchronous for what the user waits on; asynchronous for side effects such as email, analytics and search indexing.',
      'If the publisher needs to know whether the consumer succeeded, it is a command, not an event; do not disguise it.',
      'Each synchronous hop costs availability multiplicatively: three hops at 99.9% leave about 99.7%.',
      'gRPC inside the cluster and HTTP/JSON at public edges, unless a client constraint says otherwise.',
    ],
    misconceptions: [
      {
        myth: 'Moving to events makes a system more reliable for free.',
        reality: 'It removes temporal coupling but adds eventual consistency, duplicates, ordering questions and harder debugging. The reliability is real only once those are handled.',
      },
      {
        myth: 'With a message broker, the publisher never waits.',
        reality: 'A synchronous publish to a slow broker, or a full in-process buffer, still blocks the caller. Isolation needs bounded, non-blocking queues.',
      },
    ],
    models: ['coordination-is-expensive', 'name-the-tradeoff', 'what-if-it-fails'],
  },
}
