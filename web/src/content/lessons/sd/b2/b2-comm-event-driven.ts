import type { Lesson } from '../../../../types/content.ts'
import { md } from './md.ts'

export const lesson: Lesson = {
  id: 'b2-comm-event-driven',
  moduleId: 'b2-m5-communication',
  title: 'Event-driven architecture',
  minutes: 18,
  glossary: ['sd-event-driven-architecture', 'sd-event-notification', 'sd-event-carried-state-transfer', 'sd-event-sourcing', 'sd-cqrs', 'sd-projection', 'sd-domain-event'],
  objectives: [
    'Distinguish commands from events, and name the four patterns Fowler groups under "event-driven"',
    'Explain event notification and event-carried state transfer, and what each does to coupling and data freshness',
    'Describe event sourcing and CQRS, and implement a replayable event log and an idempotent projection in Go',
    'Design consumers for at-least-once delivery, duplicates and out-of-order events',
    'Recognize when event-driven designs make a system harder to understand rather than easier',
  ],
  skills: ['architecture', 'distributed'],
  intro: md(
    "An **event** is a record of something that **happened**: `OrderPlaced`, `PaymentCaptured`, `AddressChanged`. It is named in the past tense, it is immutable, and the publisher does not know or care who reacts. A **command** is a request for something to **happen**: `PlaceOrder`, `ChargeCard`. It has one intended receiver, which may refuse it.",
    "\"Event-driven\" is used for several quite different designs. Martin Fowler's article [What do you mean by \"Event-Driven\"?](https://martinfowler.com/articles/201701-event-driven.html) separates four patterns that are often mixed up:",
    "1. **Event notification**: a service emits a small event to say something changed; interested services react, and fetch details if they need them.\n2. **Event-carried state transfer**: events carry the changed data, so consumers keep their own copy and never call back.\n3. **Event sourcing**: the event log is the source of truth; current state is derived by replaying events.\n4. **CQRS** (command query responsibility segregation): separate models for writes and reads, often connected by events.",
    "They have different costs. Notification and state transfer are about **communication between services**; event sourcing and CQRS are about **how one service stores and serves its data**. You can use any of them without the others.",
  ),
  analogy: md(
    "A newspaper does not phone each reader when something happens; it publishes, and readers decide what to do with the news. That is **event notification**: the publisher is decoupled from its audience. If the article only says \"the council made a decision, call the town hall for details\", readers still depend on the town hall. If it prints the full decision, readers can act without calling anyone: **event-carried state transfer**.",
    "A bank statement is **event sourcing**: the list of transactions is the truth, and your balance is just the sum. You can recompute the balance at any past date, and you can produce new summaries (spending by category) from the same history. The summary page at the top of the statement is a **read model**: convenient, derived, and rebuildable.",
  ),
  visual: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Event notification vs event-carried state transfer',
        design: {
          nodes: [
            { id: 'client', kind: 'client', label: 'Shop frontend', x: 80, y: 300 },
            { id: 'orders', kind: 'go-service', label: 'orders', x: 270, y: 300, replicas: 2 },
            { id: 'odb', kind: 'postgres', label: 'orders DB', x: 270, y: 480, replicas: 2 },
            { id: 'kafka', kind: 'kafka', label: 'Kafka: order events', x: 490, y: 300, replicas: 3 },
            { id: 'shipping', kind: 'worker', label: 'shipping (notification)', x: 730, y: 140, replicas: 2, config: { event: '{orderId}', thenCalls: 'GET /orders/{id}' } },
            { id: 'search', kind: 'worker', label: 'search indexer (state transfer)', x: 730, y: 460, replicas: 2, config: { event: 'full order snapshot', callsBack: 'never' } },
            { id: 'idx', kind: 'search', label: 'Search index', x: 920, y: 460, replicas: 2 },
          ],
          edges: [
            { id: 'c-o', from: 'client', to: 'orders', protocol: 'https' },
            { id: 'o-db', from: 'orders', to: 'odb', protocol: 'sql' },
            { id: 'o-k', from: 'orders', to: 'kafka', protocol: 'kafka', async: true, label: 'OrderPlaced' },
            { id: 'k-s', from: 'kafka', to: 'shipping', protocol: 'kafka', async: true },
            { id: 's-o', from: 'shipping', to: 'orders', protocol: 'grpc', label: 'fetch details' },
            { id: 'k-i', from: 'kafka', to: 'search', protocol: 'kafka', async: true },
            { id: 'i-x', from: 'search', to: 'idx', protocol: 'https', label: 'index document' },
          ],
          flows: [
            {
              id: 'notify', name: 'Notification: thin event, then a call back', steps: [
                { edge: 'o-k', note: 'OrderPlaced {orderId: 42}' },
                { edge: 'k-s' },
                { edge: 's-o', note: 'shipping needs the address, so it calls orders' },
                { edge: 'o-db' },
                { edge: 'o-db', reverse: true },
                { edge: 's-o', reverse: true },
              ],
            },
            {
              id: 'ecst', name: 'State transfer: fat event, no call back', steps: [
                { edge: 'o-k', note: 'OrderPlaced {orderId, items, address, total}' },
                { edge: 'k-i' },
                { edge: 'i-x', note: 'everything needed is in the event' },
                { edge: 'i-x', reverse: true },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "Play both flows. With a **thin notification**, shipping must call orders back, so it is coupled to orders' availability and API again (just later). With a **fat event**, the search indexer works even while orders is down, at the price of a larger event contract and a local copy that may be slightly stale.",
    ),
  },
  internals: md(
    "### Commands, events and who owns the contract",
    "A command's schema is owned by the **receiver** (\"here is what I accept\"). An event's schema is owned by the **publisher** (\"here is what happened in my domain\"). That ownership is what lets new consumers appear without changing the publisher, and it is also why event schemas need the same compatibility discipline as APIs (add fields, never repurpose them).",
    "### 1. Event notification",
    "The publisher emits a minimal event (`{type: OrderPlaced, orderId: 42}`). Coupling is low at the publisher: it doesn't know who listens. Fowler's warning: the overall behavior becomes hard to see, because it only exists as the sum of reactions spread across services. And if consumers routinely call back for details, you have rebuilt a synchronous dependency with extra latency.",
    "### 2. Event-carried state transfer",
    "Events carry the state consumers need (the full address, line items, prices). Consumers store their own replica and answer their queries locally: better availability and latency, less load on the source. Costs: consumers hold **eventually consistent copies**, the event schema is larger and harder to change, and data is duplicated (including personal data you now have to delete in several places).",
    "### 3. Event sourcing",
    "Instead of storing current state and overwriting it, the service stores the **sequence of events** and derives state by folding over them (see Fowler's [Event Sourcing](https://martinfowler.com/eaaDev/EventSourcing.html)). Benefits: a complete audit log, the ability to rebuild state as of any point, and new read models built later by replaying history. Costs: event schemas live forever (old events must still be readable), replays get slow without **snapshots**, correcting a mistake means appending a compensating event rather than editing a row, and the model is unfamiliar to most teams.",
    "### 4. CQRS",
    "Commands go to a write model that enforces invariants; queries go to one or more **read models** (projections) shaped for the screens that use them, updated from the write side's events. Fowler's [CQRS](https://martinfowler.com/bliki/CQRS.html) note says plainly that for most systems it adds risky complexity; it pays off when read and write workloads or shapes differ a lot. Read models lag the write model: a user may not see their own change immediately unless you design for it.",
    "### Delivery semantics shape every consumer",
    "Brokers such as Kafka and RabbitMQ are normally used with **at-least-once** delivery: a message whose processing was not acknowledged is delivered again. Consumers must be **idempotent**: track processed event ids, or apply events by sequence number and skip ones already seen (the [Idempotent Receiver](https://www.enterpriseintegrationpatterns.com/patterns/messaging/IdempotentReceiver.html) pattern). Ordering is only guaranteed within a partition or queue, so key events by aggregate id (all events for order 42 go to the same partition) when order matters.",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Event sourcing with CQRS read models',
        design: {
          nodes: [
            { id: 'client', kind: 'client', label: 'Banking app', x: 80, y: 300 },
            { id: 'gw', kind: 'api-gateway', label: 'API gateway', x: 230, y: 300, replicas: 2 },
            { id: 'cmd', kind: 'go-service', label: 'accounts: command side', x: 430, y: 170, replicas: 2, config: { validates: 'invariants (no overdraft)', writes: 'append-only events' } },
            { id: 'es', kind: 'postgres', label: 'Event store (append-only)', x: 430, y: 70, replicas: 2 },
            { id: 'kafka', kind: 'kafka', label: 'Kafka: account events', x: 640, y: 170, replicas: 3 },
            { id: 'proj', kind: 'worker', label: 'projector', x: 830, y: 300, replicas: 2, config: { dedup: 'last applied seq per account' } },
            { id: 'rm', kind: 'redis', label: 'Read model: balances', x: 640, y: 430, replicas: 2 },
            { id: 'qry', kind: 'go-service', label: 'accounts: query side', x: 430, y: 430, replicas: 2 },
          ],
          edges: [
            { id: 'c-g', from: 'client', to: 'gw', protocol: 'https' },
            { id: 'g-c', from: 'gw', to: 'cmd', protocol: 'grpc', label: 'Withdraw (command)' },
            { id: 'c-es', from: 'cmd', to: 'es', protocol: 'sql', label: 'load + append events' },
            { id: 'c-k', from: 'cmd', to: 'kafka', protocol: 'kafka', async: true, label: 'Withdrawn' },
            { id: 'k-p', from: 'kafka', to: 'proj', protocol: 'kafka', async: true },
            { id: 'p-r', from: 'proj', to: 'rm', protocol: 'redis', label: 'update balance' },
            { id: 'g-q', from: 'gw', to: 'qry', protocol: 'grpc', label: 'GetBalance (query)' },
            { id: 'q-r', from: 'qry', to: 'rm', protocol: 'redis' },
          ],
          flows: [
            {
              id: 'write', name: 'Command: withdraw', steps: [
                { edge: 'c-g', note: 'POST /accounts/1/withdrawals' },
                { edge: 'g-c' },
                { edge: 'c-es', note: 'replay events → balance 70; 30 is fine' },
                { edge: 'c-es', reverse: true, note: 'Withdrawn appended at seq 3' },
                { edge: 'c-k', note: 'event published (outbox or log tailing)' },
                { edge: 'g-c', reverse: true },
                { edge: 'c-g', reverse: true, note: '202 / 201: accepted' },
              ],
            },
            {
              id: 'project', name: 'Projection catches up', steps: [
                { edge: 'k-p', note: 'redelivered events are skipped by seq' },
                { edge: 'p-r', note: 'balances:1 = 40' },
                { edge: 'p-r', reverse: true },
              ],
            },
            {
              id: 'read', name: 'Query: read model', steps: [
                { edge: 'c-g', note: 'GET /accounts/1' },
                { edge: 'g-q' },
                { edge: 'q-r', note: 'may lag the write by the projection delay' },
                { edge: 'q-r', reverse: true },
                { edge: 'g-q', reverse: true },
                { edge: 'c-g', reverse: true },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "Writes and reads take different paths. The command side loads an account by replaying its events from the append-only store, checks the invariant and appends a new event. A projector consumes events and maintains a read model shaped for queries. Play the three flows in different orders: a read played before the projection shows the old balance. That window is the eventual consistency CQRS asks you to accept.",
    ),
  },
  tradeoffs: md(
    "- **Event notification**: lowest coupling at the publisher, easy to add consumers. Cost: behavior is implicit and spread out; call-backs for details reintroduce runtime coupling.\n- **Event-carried state transfer**: consumers are autonomous and fast. Cost: duplicated, eventually consistent data; bigger event contracts; personal data copied into many stores.\n- **Event sourcing**: full history, temporal queries, rebuildable projections, natural audit. Cost: schema evolution of events forever, snapshots for performance, harder ad hoc querying of current state, and a steep learning curve. It fits domains that already think in ledgers (accounting, inventory movements); it is overkill for a typical CRUD service.\n- **CQRS**: read models tuned per screen and scaled independently. Cost: two models, a projection pipeline, lag between write and read, and more moving parts to debug.",
    "These are tools for specific problems, not an architecture to adopt wholesale. A common, successful middle ground is a conventional database-backed service that **also** publishes domain events (via an outbox) for other services, without event sourcing internally.",
  ),
  example: {
    runnable: true,
    code: `package main

import "fmt"

// Event is an immutable fact: something that happened, in the past tense.
type Event struct {
	Seq     int
	Type    string // "Opened", "Deposited", "Withdrawn"
	Account string
	Amount  int
}

// EventStore is append-only: the log is the source of truth.
type EventStore struct{ log []Event }

func (s *EventStore) Append(e Event) Event {
	e.Seq = len(s.log) + 1
	s.log = append(s.log, e)
	return e
}

// Balance rebuilds current state by replaying (folding) events up to seq.
func (s *EventStore) Balance(account string, uptoSeq int) int {
	bal := 0
	for _, e := range s.log {
		if e.Seq > uptoSeq || e.Account != account {
			continue
		}
		switch e.Type {
		case "Deposited":
			bal += e.Amount
		case "Withdrawn":
			bal -= e.Amount
		}
	}
	return bal
}

// Projection is a read model (the "Q" in CQRS), updated from events.
// Tracking the last applied Seq makes it idempotent under redelivery.
type Projection struct {
	lastSeq  int
	accounts int
	deposits int
}

func (p *Projection) Apply(e Event) {
	if e.Seq <= p.lastSeq {
		return // duplicate or old event: already applied
	}
	p.lastSeq = e.Seq
	switch e.Type {
	case "Opened":
		p.accounts++
	case "Deposited":
		p.deposits += e.Amount
	}
}

func main() {
	store := &EventStore{}
	var published []Event
	for _, e := range []Event{
		{Type: "Opened", Account: "acc-1"},
		{Type: "Deposited", Account: "acc-1", Amount: 100},
		{Type: "Withdrawn", Account: "acc-1", Amount: 30},
		{Type: "Opened", Account: "acc-2"},
		{Type: "Deposited", Account: "acc-2", Amount: 50},
	} {
		published = append(published, store.Append(e))
	}

	fmt.Println("acc-1 now:", store.Balance("acc-1", len(store.log)))
	fmt.Println("acc-1 as of event 2:", store.Balance("acc-1", 2))

	// The broker redelivers event 2 (at-least-once); the projection ignores it.
	deliveries := append(published[:3:3], published[1], published[3], published[4])
	proj := &Projection{}
	for _, e := range deliveries {
		proj.Apply(e)
	}
	fmt.Printf("read model: %d accounts, %d deposited, last seq %d\\n", proj.accounts, proj.deposits, proj.lastSeq)

	// A new read model can be built at any time by replaying the whole log.
	rebuilt := &Projection{}
	for _, e := range store.log {
		rebuilt.Apply(e)
	}
	fmt.Println("rebuilt matches:", *rebuilt == *proj)
}`,
    expectedOutput: `acc-1 now: 70
acc-1 as of event 2: 100
read model: 2 accounts, 150 deposited, last seq 5
rebuilt matches: true`,
  },
  walkthrough: [
    { lines: [5, 11], text: "An `Event` is a past-tense fact with a sequence number. Nothing ever updates or deletes one." },
    { lines: [13, 20], text: "The **event store** only appends and assigns the next sequence number. In production this is a table with a unique `(stream_id, version)` constraint, or a dedicated event store." },
    { lines: [22, 37], text: "**Event sourcing**: current state is a fold over the log. Passing `uptoSeq` gives state as of any past point, which a state-only table cannot answer." },
    { lines: [39, 58], text: "A **projection** (read model) applies events in order and remembers the last sequence applied, so a redelivered or old event is skipped. This is what makes it safe under at-least-once delivery." },
    { lines: [60, 71], text: "Five events are appended; `published` is what would go out on the broker." },
    { lines: [73, 74], text: "Replaying gives the current balance (100 − 30 = 70) and the balance as of event 2 (100)." },
    { lines: [76, 82], text: "Event 2 (the 100 deposit) is delivered a second time after event 3, as a broker does after a lost acknowledgement. The projection's sequence check ignores the duplicate, so the deposit total is still 150." },
    { lines: [84, 89], text: "Because the log is the source of truth, a brand-new read model built by replaying from the start ends up identical. This is how you add a new query view, or fix a buggy projection, after the fact." },
  ],
  failureExperiment: {
    spec: { kind: 'dist', props: { experiment: 'idempotency' } },
    instructions: md(
      "**Experiment 1 (simulation).** In the idempotency experiment, drop the acknowledgement after the consumer has done its work, so the message is redelivered. Run it with deduplication off and then on. Without it, the side effect happens twice. This is the normal failure mode of at-least-once delivery, not an edge case.",
      "**Experiment 2 (Go, real execution).** In the example, delete the `if e.Seq <= p.lastSeq` check in `Apply` and run again. The read model now reports `250 deposited` while the event log (and the rebuilt projection, which received no duplicates) still says 150, and `rebuilt matches` prints `false`. Then try delivering event 5 before event 4 with the check restored: the sequence-based guard drops event 4 entirely. Ordering and dedup interact, which is why consumers keyed by aggregate rely on per-partition ordering, or track processed event ids instead of a single high-water mark.",
    ),
  },
  production: md(
    "- **Publish reliably**: use a transactional outbox or change data capture so the state change and the event cannot diverge. \"Commit, then publish\" loses events on a crash.\n- **Schema evolution**: version event types, only add optional fields, and keep consumers tolerant of unknown fields. A schema registry (Avro, Protobuf, JSON Schema) enforces compatibility in CI. Specifications such as [CloudEvents](https://cloudevents.io/) standardize the envelope (id, source, type, time).\n- **Partition by aggregate id** so all events of one entity are processed in order; accept that there is no global order.\n- **Observe the flow**: put a correlation id and causation id on every event; monitor consumer lag per consumer group; dead-letter poison events with the error attached.\n- **Replays and backfills**: projections must be rebuildable from scratch; measure how long a full replay takes and add snapshots before it becomes hours.\n- **Data protection**: events are hard to delete. Keep personal data out of long-lived event streams, or encrypt it per subject so deleting the key \"forgets\" it (crypto-shredding).",
  ),
  mistakes: [
    {
      title: 'Commands disguised as events',
      wrong: `publish(Event{Type: "SendWelcomeEmail", UserID: id}) // only one consumer is meant to act`,
      right: `publish(Event{Type: "UserRegistered", UserID: id, Email: email})
// the email service decides on its own to send a welcome message`,
      explanation: "An event named as an instruction for one specific receiver is a command routed through a broker. The publisher now depends on that consumer's behavior, and other consumers can't reuse the fact. Publish what happened in your domain; let consumers decide what it means for them.",
    },
    {
      title: 'Non-idempotent consumers',
      wrong: `func (h *Handler) OnPaymentCaptured(e Event) error {
	_, err := h.db.Exec("UPDATE accounts SET balance = balance + $1 WHERE id = $2", e.Amount, e.Account)
	return err
}`,
      right: `func (h *Handler) OnPaymentCaptured(e Event) error {
	// one transaction: record the event id (unique) and apply the effect
	return h.db.InTx(func(tx Tx) error {
		if inserted, err := tx.InsertProcessed(e.ID); err != nil || !inserted {
			return err // already applied: acknowledge without changing anything
		}
		return tx.AddToBalance(e.Account, e.Amount)
	})
}`,
      explanation: "With at-least-once delivery, the first version adds the amount again on every redelivery. Recording processed event ids in the same transaction as the effect makes the handler safe to run twice.",
    },
    {
      title: 'Event sourcing everything',
      explanation: "Applying event sourcing to every entity (user profiles, settings, lookup tables) brings schema-evolution and replay costs everywhere for little benefit. Use it where history is the domain (ledgers, inventory movements, workflows) and a plain table elsewhere.",
    },
    {
      title: 'Reading your own write from a lagging read model',
      explanation: "With CQRS, a client that writes and immediately reads from the projection may see the old value. Options: return the new state in the command's response, let the client read from the write side for its own recent changes, or wait for the projection to reach the event's sequence number.",
    },
  ],
  bestPractices: [
    "Name events in the past tense after domain facts; keep commands and events distinct.",
    "Choose deliberately between thin notifications and fat state-transfer events, and document the event schema like an API.",
    "Make every consumer idempotent and decide how it handles duplicates and out-of-order events.",
    "Publish via a transactional outbox or CDC, never \"commit then publish\".",
    "Partition by aggregate id when order matters, and carry correlation ids on every event.",
    "Reserve event sourcing and CQRS for parts of the domain where history or very different read shapes justify them.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'A projection guarded by a high-water mark receives events out of order. What does this print?',
      code: `package main

import "fmt"

type Event struct {
	Seq    int
	Amount int
}

type Projection struct {
	last  int
	total int
}

func (p *Projection) Apply(e Event) {
	if e.Seq <= p.last {
		return
	}
	p.last = e.Seq
	p.total += e.Amount
}

func main() {
	p := &Projection{}
	for _, e := range []Event{{1, 10}, {2, 20}, {2, 20}, {4, 40}, {3, 30}} {
		p.Apply(e)
	}
	fmt.Println(p.total, p.last)
}`,
      answer: `70 4`,
      explanation: "Event 1 and 2 apply (30), the duplicate 2 is skipped, event 4 applies (70, last = 4), and the late event 3 is skipped because 3 ≤ 4. The guard handles duplicates but silently drops reordered events, which is why ordering per aggregate (one partition) matters.",
    },
    {
      kind: 'mcq',
      prompt: 'Which pattern lets a consumer keep working while the publishing service is down, because it never needs to call that service?',
      options: [
        'Event notification with thin events',
        'Event-carried state transfer',
        'Request-response over HTTP',
        'Two-phase commit',
      ],
      answer: 1,
      explanation: "With event-carried state transfer the events contain the data the consumer needs, so it keeps a local copy and never calls back. Thin notifications usually force a call back for details.",
    },
    {
      kind: 'mcq',
      prompt: 'Which statement about event sourcing is accurate?',
      options: [
        'Current state is stored and events are discarded after processing',
        'Events are updated in place when a mistake is found',
        'State is derived by replaying an append-only log, so state at any past point can be reconstructed',
        'It removes the need for schema versioning because events are immutable',
      ],
      answer: 2,
      explanation: "The log is the source of truth and is only appended to; mistakes are corrected with new (compensating) events. Immutability makes versioning **more** important: old events must stay readable forever.",
    },
    {
      kind: 'findbug',
      prompt: 'This handler consumes `OrderPlaced` from a broker with at-least-once delivery. Which line makes duplicates harmful?',
      code: `func (s *Stock) OnOrderPlaced(e OrderPlaced) error {
	for _, line := range e.Lines {
		item, err := s.repo.Get(line.SKU)
		if err != nil {
			return err
		}
		item.Reserved += line.Qty
		if err := s.repo.Save(item); err != nil {
			return err
		}
	}
	return nil
}`,
      bugLines: [7],
      explanation: "`Reserved += Qty` is not idempotent: a redelivered event reserves the stock again. Record processed `(event id)` in the same transaction, or store reservations keyed by order id so re-applying overwrites rather than adds.",
    },
  ],
  exercises: [
    {
      id: 'b2-event-bus-at-least-once',
      title: 'An at-least-once event bus with an idempotent subscriber',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Build an in-process event bus and a subscriber that is safe under redelivery.",
        "- `Bus.Publish(e)` delivers `e` to **every** subscriber. If a handler returns an error, retry it until it succeeds or has been tried `maxAttempts` times **in total**. One subscriber's failure must not stop delivery to the others. Return `nil` if all eventually succeeded, otherwise an error that wraps each failing subscriber's last error (use `errors.Join`).\n- `Ledger.Handle(e)` applies `Deposited` (+) and `Withdrawn` (−) to `Balance`. An event ID that was already applied is acknowledged with `nil` and changes nothing. Unknown event types return an error.",
        "The tests simulate a consumer that does the work and then loses the acknowledgement, so the bus redelivers the same event.",
      ),
      starter: `package main

import "fmt"

type Event struct {
	ID     string
	Type   string
	Amount int
}

type Handler func(Event) error

// Bus is an in-process event bus with at-least-once delivery.
type Bus struct {
	subs        []Handler
	maxAttempts int
}

func NewBus(maxAttempts int) *Bus { return &Bus{maxAttempts: maxAttempts} }

func (b *Bus) Subscribe(h Handler) { b.subs = append(b.subs, h) }

// Publish delivers e to every subscriber. A handler that returns an error is
// retried until it succeeds or has been tried maxAttempts times in total.
// One subscriber's failure must not stop delivery to the others. Publish
// returns nil if every subscriber eventually succeeded, otherwise an error
// that wraps each subscriber's last error (errors.Join).
func (b *Bus) Publish(e Event) error {
	// TODO: retries and error reporting
	for _, h := range b.subs {
		_ = h(e)
	}
	return nil
}

// Ledger is an idempotent subscriber: an event ID it has already applied
// is acknowledged (nil) without changing the balance again.
type Ledger struct {
	seen    map[string]bool
	Balance int
}

func NewLedger() *Ledger { return &Ledger{seen: map[string]bool{}} }

func (l *Ledger) Handle(e Event) error {
	// TODO: skip already-applied IDs, reject unknown types
	switch e.Type {
	case "Deposited":
		l.Balance += e.Amount
	case "Withdrawn":
		l.Balance -= e.Amount
	}
	return nil
}

func main() {
	bus := NewBus(3)
	ledger := NewLedger()
	bus.Subscribe(ledger.Handle)
	fmt.Println(bus.Publish(Event{ID: "e1", Type: "Deposited", Amount: 100}))
	fmt.Println(bus.Publish(Event{ID: "e1", Type: "Deposited", Amount: 100}))
	fmt.Println(ledger.Balance)
}`,
      solution: `package main

import (
	"errors"
	"fmt"
)

type Event struct {
	ID     string
	Type   string
	Amount int
}

type Handler func(Event) error

// Bus is an in-process event bus with at-least-once delivery.
type Bus struct {
	subs        []Handler
	maxAttempts int
}

func NewBus(maxAttempts int) *Bus { return &Bus{maxAttempts: maxAttempts} }

func (b *Bus) Subscribe(h Handler) { b.subs = append(b.subs, h) }

// Publish delivers e to every subscriber. A handler that returns an error is
// retried until it succeeds or has been tried maxAttempts times in total.
// One subscriber's failure must not stop delivery to the others. Publish
// returns nil if every subscriber eventually succeeded, otherwise an error
// that wraps each subscriber's last error (errors.Join).
func (b *Bus) Publish(e Event) error {
	var errs []error
	for _, h := range b.subs {
		var err error
		for attempt := 1; attempt <= b.maxAttempts; attempt++ {
			if err = h(e); err == nil {
				break
			}
		}
		if err != nil {
			errs = append(errs, fmt.Errorf("event %s: %w", e.ID, err))
		}
	}
	return errors.Join(errs...)
}

// Ledger is an idempotent subscriber: an event ID it has already applied
// is acknowledged (nil) without changing the balance again.
type Ledger struct {
	seen    map[string]bool
	Balance int
}

func NewLedger() *Ledger { return &Ledger{seen: map[string]bool{}} }

func (l *Ledger) Handle(e Event) error {
	if l.seen[e.ID] {
		return nil
	}
	switch e.Type {
	case "Deposited":
		l.Balance += e.Amount
	case "Withdrawn":
		l.Balance -= e.Amount
	default:
		return fmt.Errorf("unknown event type %q", e.Type)
	}
	l.seen[e.ID] = true
	return nil
}

func main() {
	bus := NewBus(3)
	ledger := NewLedger()
	bus.Subscribe(ledger.Handle)
	fmt.Println(bus.Publish(Event{ID: "e1", Type: "Deposited", Amount: 100}))
	fmt.Println(bus.Publish(Event{ID: "e1", Type: "Deposited", Amount: 100}))
	fmt.Println(ledger.Balance)
}`,
      hints: [
        "In `Publish`, loop `for attempt := 1; attempt <= b.maxAttempts; attempt++` and `break` on success; keep the last error.",
        "Collect failures in a `[]error` and `return errors.Join(errs...)`: it returns nil for an empty list, and `errors.Is` sees through it.",
        "In `Handle`, check `l.seen[e.ID]` first, and mark the ID as seen only after the effect was applied.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"errors"
	"testing"
)

// lostAck applies the event, then reports failure the first time it sees each
// event ID: like a consumer that crashes after doing the work but before acking.
func lostAck(l *Ledger) (Handler, *int) {
	calls := 0
	failed := map[string]bool{}
	return func(e Event) error {
		calls++
		_ = l.Handle(e)
		if !failed[e.ID] {
			failed[e.ID] = true
			return errors.New("ack lost")
		}
		return nil
	}, &calls
}

func TestRedeliveryIsIdempotent(t *testing.T) {
	bus := NewBus(3)
	l := NewLedger()
	h, calls := lostAck(l)
	bus.Subscribe(h)
	if err := bus.Publish(Event{ID: "e1", Type: "Deposited", Amount: 100}); err != nil {
		t.Fatalf("Publish: %v (the second attempt succeeded, so Publish should return nil)", err)
	}
	if *calls != 2 {
		t.Fatalf("handler called %d times, want 2 (one failure, one retry)", *calls)
	}
	if l.Balance != 100 {
		t.Fatalf("Balance = %d after a redelivered deposit, want 100", l.Balance)
	}
	// The producer publishes the same event again (e.g. its own retry).
	if err := bus.Publish(Event{ID: "e1", Type: "Deposited", Amount: 100}); err != nil {
		t.Fatalf("second Publish: %v", err)
	}
	if err := bus.Publish(Event{ID: "e2", Type: "Withdrawn", Amount: 30}); err != nil {
		t.Fatalf("Publish e2: %v", err)
	}
	if l.Balance != 70 {
		t.Fatalf("Balance = %d, want 70", l.Balance)
	}
}

func TestGivesUpAfterMaxAttemptsAndKeepsDelivering(t *testing.T) {
	bus := NewBus(3)
	attempts := 0
	boom := errors.New("handler down")
	bus.Subscribe(func(Event) error { attempts++; return boom })
	l := NewLedger()
	bus.Subscribe(l.Handle)
	err := bus.Publish(Event{ID: "e9", Type: "Deposited", Amount: 5})
	if !errors.Is(err, boom) {
		t.Fatalf("Publish error = %v, want it to wrap the failing handler's error", err)
	}
	if attempts != 3 {
		t.Fatalf("failing handler tried %d times, want exactly 3", attempts)
	}
	if l.Balance != 5 {
		t.Fatalf("second subscriber Balance = %d, want 5 (one failure must not block others)", l.Balance)
	}
}

func TestLedgerRejectsUnknownType(t *testing.T) {
	l := NewLedger()
	if err := l.Handle(Event{ID: "x", Type: "Teleported"}); err == nil {
		t.Fatal("unknown event type should return an error")
	}
	if l.Balance != 0 {
		t.Fatalf("Balance = %d, want 0", l.Balance)
	}
}` },
      expectedOutputDescription: 'Redelivered events change the balance once; a failing subscriber is retried exactly maxAttempts times without blocking the others.',
    },
  ],
  realWorld: md(
    "- Martin Fowler's [What do you mean by \"Event-Driven\"?](https://martinfowler.com/articles/201701-event-driven.html) (2017) is the source of the four-pattern split used here, and of the warning that event notification can make it hard to see what a system actually does.\n- The Azure Architecture Center documents [Event Sourcing](https://learn.microsoft.com/en-us/azure/architecture/patterns/event-sourcing) and [CQRS](https://learn.microsoft.com/en-us/azure/architecture/patterns/cqrs) as separate patterns, each with a \"when not to use this pattern\" section worth reading before adopting them.\n- Accounting ledgers and version control systems are long-standing examples of the event-sourcing idea: the history of entries (or commits) is primary, and balances (or working trees) are derived from it.\n- [CloudEvents](https://cloudevents.io/), a CNCF specification, standardizes event metadata (id, source, type, time) so events can move between brokers and platforms.",
  ),
  goConnection: {
    lessons: ['l2-structs', 'l2-maps', 'l2-errors-wrapping', 'l5-message-queues', 'l5-outbox', 'l7-communication-choosing', 'l7-ddd-tactical-go'],
    note: md(
      "Events are plain Go structs (often with a `Type` string or one struct per event type plus a type switch). A subscriber is a `func(Event) error`, which keeps a bus testable in memory as in the exercise. Deduplication is a `map[string]bool` in a test and a table with a unique constraint in production. `errors.Join` (Go 1.20+) collects failures from several subscribers while keeping each one visible to `errors.Is`. In real services, the bus is a port (`Publisher`, `Subscriber` interfaces) with Kafka or NATS adapters behind it.",
    ),
  },
  summary: [
    'Events are past-tense facts owned by the publisher; commands are requests owned by the receiver.',
    'Event notification decouples publishers but hides the flow; state transfer makes consumers autonomous at the cost of copies.',
    'Event sourcing makes an append-only log the source of truth; state is a fold and can be rebuilt at any point.',
    'CQRS splits write and read models; read models lag and must be rebuildable.',
    'At-least-once delivery means every consumer must be idempotent and must handle ordering explicitly.',
  ],
  furtherReading: [
    { title: 'What do you mean by "Event-Driven"? (Martin Fowler)', url: 'https://martinfowler.com/articles/201701-event-driven.html', kind: 'blog' },
    { title: 'Event Sourcing (Martin Fowler)', url: 'https://martinfowler.com/eaaDev/EventSourcing.html', kind: 'blog' },
    { title: 'CQRS (Martin Fowler)', url: 'https://martinfowler.com/bliki/CQRS.html', kind: 'blog' },
    { title: 'Event Sourcing pattern (Azure Architecture Center)', url: 'https://learn.microsoft.com/en-us/azure/architecture/patterns/event-sourcing', kind: 'official' },
    { title: 'Idempotent Receiver (Enterprise Integration Patterns)', url: 'https://www.enterpriseintegrationpatterns.com/patterns/messaging/IdempotentReceiver.html', kind: 'book' },
    { title: 'CloudEvents', url: 'https://cloudevents.io/', kind: 'spec' },
  ],
  thinking: {
    model: 'An event is a published fact the producer will never take back, read by consumers it has never met. Every design question is about the gap that opens between "it happened" and "everyone who cares has acted on it": how wide it gets, who notices, and what happens when the same fact arrives twice or late.',
    questions: [
      'Is this message a fact that already happened, or a request someone can refuse? Which side owns its schema?',
      'Does the consumer need to call back for details, or does the event carry everything it needs?',
      'What does the consumer do with the second copy of this event, and with an older one arriving after a newer one?',
      'Where must a user see their own change immediately, and is that read served from a model that lags?',
      'If a consumer is down for an hour, can it catch up from the log, and can a read model be rebuilt from scratch?',
      'When something goes wrong, how will anyone trace the chain of reactions this event triggered?',
    ],
    approach: [
      'Name the business facts in the past tense and decide who owns each one; anything phrased as an instruction to one receiver is a command, so send it as one.',
      'For each consumer, choose a thin notification or a full state transfer by asking whether it may depend on the publisher being up.',
      'Give every event a stable id and a per-entity version, then make each handler a no-op on an id it has seen and on a version older than the one it stored.',
      'Mark the reads that need read-your-writes and serve them from the write side or wait for the projection to reach the write\'s version.',
      'Draw the full reaction chain for one event, with a correlation id carried through, before adding another subscriber.',
    ],
    rulesOfThumb: [
      'Start with event notification plus a call back; move to state transfer when the callbacks become a load or availability problem.',
      'Use event sourcing for a domain where the history is itself the product (ledgers, audits); for ordinary CRUD it mostly adds cost.',
      'Order is only promised within a partition; key events by entity id so one entity\'s events stay in order.',
      'If you cannot replay a read model from the log, treat it as a second source of truth and back it up like one.',
    ],
    misconceptions: [
      { myth: 'Publishing events removes the coupling between services.', reality: 'It moves the coupling into the event schema and the timing assumptions; consumers still break when a field changes meaning.' },
      { myth: 'Event sourcing and CQRS come as a pair.', reality: 'They are independent: you can have separate read models over a normal database, or an event log with a single model.' },
    ],
    models: ['assume-it-happens-twice', 'boundaries-and-contracts', 'where-is-the-state'],
  },
}
