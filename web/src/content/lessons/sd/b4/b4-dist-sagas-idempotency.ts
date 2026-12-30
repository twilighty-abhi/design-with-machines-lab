import type { Lesson } from '../../../../types/content.ts'
import { fence, md } from './md.ts'

export const lesson: Lesson = {
  id: 'b4-dist-sagas-idempotency',
  moduleId: 'b4-m5-distributed-transactions',
  title: 'Distributed transactions, sagas and idempotency',
  minutes: 45,
  objectives: [
    'Explain two-phase commit, why it blocks when the coordinator fails, and where it is still used',
    'Design a saga with compensating transactions, and choose orchestration or choreography',
    'Explain why retries require idempotency, and why "exactly-once" usually means at-least-once delivery plus idempotent processing',
    'Use the transactional outbox and idempotent consumers to avoid dual writes',
    'Implement a saga runner with reverse-order compensation and an Idempotency-Key HTTP middleware in Go',
  ],
  skills: ['distributed', 'system-design', 'backend', 'errors'],
  glossary: ['sd-two-phase-commit', 'sd-saga', 'sd-compensating-transaction', 'sd-orchestration', 'sd-choreography', 'sd-idempotency', 'sd-idempotency-key', 'sd-outbox', 'sd-dual-write', 'sd-at-least-once', 'sd-exactly-once', 'sd-inbox-pattern', 'sd-commit-point'],
  intro: md(
    "Placing an order touches several services: create the order, reserve stock, charge the card, book shipping. Each has its own database. There is no single `BEGIN ... COMMIT` that spans them, yet the business wants all-or-nothing: no charge without stock, no shipment without payment.",
    "There are two families of answers. **Two-phase commit (2PC)** extends atomic commit across databases: everyone prepares, then everyone commits. It gives real atomicity but holds locks while it waits and blocks if the coordinator disappears. **Sagas** give up isolation and atomicity in the strict sense: run a sequence of *local* transactions, and if a later step fails, run **compensating** transactions that semantically undo the earlier ones (refund the charge, release the stock).",
    "Both depend on something more basic: networks fail **after** work was done, so the caller sees a timeout for an operation that actually succeeded. The only safe reaction is to retry, and retries are only safe if operations are **idempotent**: doing them twice has the same effect as doing them once. Idempotency keys, deduplicating consumers and the outbox pattern are the everyday tools that make distributed workflows correct.",
  ),
  analogy: md(
    "Booking a trip with a flight, hotel and car from three companies. Two-phase commit is a travel agent who puts all three on hold, and only when all three confirm the holds does she say \"book them all\". If she falls ill in the middle, the airline, hotel and car company all keep your holds open, blocking other customers, waiting for her.",
    "A saga books them one at a time for real. If the car company has nothing, you cancel the hotel and the flight (compensations), possibly paying a fee: the undo is a new action, not time travel. And if the line drops while booking the flight, you call back quoting your booking reference (an idempotency key) so you are not booked twice.",
  ),
  visual: {
    spec: { kind: 'dist', props: { experiment: 'saga' } },
    caption: md(
      "An order saga across order, inventory, payment and shipping services. Make the shipping step fail and watch compensations run in reverse order. Then crash the orchestrator mid-saga and restart it: it resumes from its persisted state. Try both **orchestration** and **choreography** modes. **Simulation**; services and the broker are modelled, not real.",
    ),
  },
  moreVisuals: [
    {
      spec: { kind: 'dist', props: { experiment: 'two-phase-commit' } },
      caption: md(
        "Three participants and a coordinator. Run a normal commit, then crash the coordinator after all participants voted YES: they stay *in doubt*, holding locks, until it recovers. Simulation of the classic protocol.",
      ),
    },
    {
      spec: { kind: 'dist', props: { experiment: 'idempotency' } },
      caption: md(
        "A client retries a payment after the response is lost. Without an idempotency key the card is charged twice; with one, the server replays the stored result. Simulation.",
      ),
    },
  ],
  internals: md(
    "### Two-phase commit (theory)",
    "1. **Prepare:** the coordinator asks every participant to prepare. A participant that votes YES must make its changes durable and keep its locks, promising it can commit later even after a crash.\n2. **Commit/abort:** if all voted YES, the coordinator durably logs COMMIT and tells everyone to commit; otherwise ABORT.",
    "Between voting YES and hearing the decision, a participant is **in doubt**: it cannot commit or abort on its own. If the coordinator crashes, participants wait, holding locks, until it recovers. 2PC is therefore a **blocking** protocol, and its latency is at least two round trips plus durable writes on every participant. Replicating the coordinator's decision with consensus reduces the blocking risk, a technique used inside some distributed databases to commit across shards.",
    "**PostgreSQL (documented):** `PREPARE TRANSACTION` / `COMMIT PREPARED` provide the participant side. The docs say it is *not intended for applications*, only for an external transaction manager; prepared transactions keep their locks and block VACUUM; and `max_prepared_transactions` defaults to **0**, which disables the feature.",
    "### Sagas (theory; Garcia-Molina and Salem, 1987)",
    "- A saga is a sequence of local transactions T1..Tn, each with a compensation C1..Cn. Success: T1..Tn. Failure at Tk: T1..Tk-1, then Ck-1..C1, in **reverse** order. Reverse order is the safe default because later steps usually depend on earlier ones; independent compensations may run in another order or in parallel.\n- Compensations are **semantic** undo (refund, cancel, release), not rollback: other transactions may already have seen the intermediate state. Sagas are ACD without I: you design around the missing isolation, e.g. with a `PENDING` state that other operations respect (a *semantic lock*), or by ordering steps so the ones most likely to fail come first and irreversible ones (send the email, ship the parcel) come last.\n- **Orchestration:** a coordinator (often a Go service with a state table, or a workflow engine) tells each service what to do and records progress. Easy to follow and change; one more component.\n- **Choreography:** each service reacts to events from the others (`OrderCreated` → reserve stock → `StockReserved` → charge...). No central coordinator, but the flow is spread across services and harder to see.\n- Steps and compensations must be **idempotent and retryable**, because the coordinator will retry after timeouts and after its own restarts.",
    "### Idempotency, delivery and the outbox (theory)",
    "- Messaging and RPC give **at-most-once** (send once, may be lost) or **at-least-once** (retry until acknowledged, may duplicate). Exactly-once *delivery* is not achievable over an unreliable network in general; what systems call \"exactly-once\" is **effectively-once processing**: at-least-once delivery plus deduplication or idempotent effects, within the boundary the system controls.\n- **Idempotency key:** the client generates a unique key per logical operation and sends it with every retry; the server stores the result under the key and replays it for duplicates. Stripe's API works this way.\n- **Idempotent consumer / inbox:** record processed message ids in the same database transaction as the effect, and skip ids already recorded.\n- **Dual write problem:** \"update the database, then publish an event\" can crash in between. The **transactional outbox** writes the event to an `outbox` table in the *same* local transaction as the state change; a relay publishes outbox rows afterwards (at least once), and consumers deduplicate.",
    "### Simplifications in the Go example",
    "Services are in-process functions; the orchestrator's progress is not persisted (a real one stores each step's status so it can resume after a crash); there is one retry policy and no backoff.",
  ),
  deepDive: md(
    "### A minimal outbox in SQL",
    fence(`BEGIN;
UPDATE orders SET status = 'PAID' WHERE id = $1 AND status = 'PENDING';
INSERT INTO outbox (id, topic, payload) VALUES (gen_random_uuid(), 'order.paid', $2);
COMMIT;
-- relay (separate process): read unsent rows in order, publish, mark sent.
-- consumers: INSERT INTO processed(msg_id) ... ON CONFLICT DO NOTHING, in the same tx as their effect.`, 'sql'),
    "The relay can publish a row twice (it crashed after publishing, before marking it sent), so consumers must deduplicate. Change data capture from the WAL (logical decoding) is an alternative relay that reads the outbox table's inserts from the replication stream.",
    "### Designing idempotency keys",
    "- Generate the key **once per user intent** (e.g. when the checkout page renders), not per HTTP attempt.\n- Scope keys per client/account, and store a fingerprint of the request: Stripe compares incoming parameters with the original request and errors if they differ.\n- Decide what to store: Stripe's v1 API saves the status code and body of the first request once the endpoint starts executing, **including 500 errors**, and keys can be removed after they are at least 24 hours old. The exercise below makes a different choice (don't store 5xx, so a retry can succeed). Both are defensible; document yours.\n- Handle concurrent duplicates: two requests with the same key in flight at once must not both execute (lock per key, or a unique insert that the second request fails).",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Order saga: orchestrator, services, broker and outboxes',
        design: {
          nodes: [
            { id: 'client', kind: 'client', label: 'Checkout UI', x: 70, y: 300 },
            { id: 'gw', kind: 'api-gateway', label: 'API gateway', x: 220, y: 300, replicas: 2, config: { requires: 'Idempotency-Key on POST' } },
            { id: 'orch', kind: 'go-service', label: 'Order orchestrator (Go)', x: 410, y: 300, replicas: 3, config: { state: 'saga table in Postgres', retries: 'idempotent steps' } },
            { id: 'odb', kind: 'postgres', label: 'Orders DB + outbox', x: 410, y: 500, replicas: 2 },
            { id: 'broker', kind: 'kafka', label: 'Command/event broker', x: 620, y: 300, replicas: 3 },
            { id: 'inv', kind: 'microservice', label: 'Inventory', x: 850, y: 130, replicas: 2, config: { dedup: 'processed message ids' } },
            { id: 'pay', kind: 'microservice', label: 'Payments', x: 850, y: 300, replicas: 2, config: { dedup: 'idempotency keys' } },
            { id: 'ship', kind: 'microservice', label: 'Shipping', x: 850, y: 470, replicas: 2 },
            { id: 'psp', kind: 'external-api', label: 'Card processor', x: 850, y: 580, config: { timeout: '5s', idempotencyKey: true } },
            { id: 'mon', kind: 'monitoring', label: 'Monitoring', x: 220, y: 110 },
          ],
          edges: [
            { id: 'e1', from: 'client', to: 'gw', protocol: 'https' },
            { id: 'e2', from: 'gw', to: 'orch', protocol: 'http' },
            { id: 'e3', from: 'orch', to: 'odb', protocol: 'sql', label: 'saga state + outbox' },
            { id: 'e4', from: 'orch', to: 'broker', protocol: 'kafka', async: true, label: 'commands (via outbox relay)' },
            { id: 'e5', from: 'broker', to: 'inv', protocol: 'kafka', async: true },
            { id: 'e6', from: 'broker', to: 'pay', protocol: 'kafka', async: true },
            { id: 'e7', from: 'broker', to: 'ship', protocol: 'kafka', async: true },
            { id: 'e8', from: 'pay', to: 'psp', protocol: 'https', label: 'charge (with key)' },
            { id: 'e9', from: 'inv', to: 'broker', protocol: 'kafka', async: true, label: 'replies/events' },
            { id: 'e10', from: 'orch', to: 'mon', protocol: 'otlp', async: true, label: 'saga outcomes' },
          ],
          flows: [
            {
              id: 'f1', name: 'Place order, shipping fails, compensate',
              steps: [
                { edge: 'e1', note: 'POST /orders with Idempotency-Key: 7f3c... generated once per checkout.' },
                { edge: 'e2' },
                { edge: 'e3', note: 'One local transaction: insert order (PENDING), saga row (step 1), outbox command ReserveStock.' },
                { edge: 'e2', reverse: true, note: '202 Accepted: the saga continues asynchronously.' },
                { edge: 'e4', note: 'The relay publishes outbox rows at least once.' },
                { edge: 'e5', note: 'Inventory reserves stock (deduplicating by message id) and replies.' },
                { edge: 'e9' },
                { edge: 'e6', note: 'Payments charges via the card processor with a key derived from the order id, so retries cannot double-charge.' },
                { edge: 'e8' }, { edge: 'e8', reverse: true },
                { edge: 'e7', note: 'Shipping: no courier available. Failure reply.' },
                { edge: 'e6', note: 'Compensate in reverse: RefundPayment...' },
                { edge: 'e5', note: '...then ReleaseStock; finally the orchestrator marks the order CANCELLED.' },
                { edge: 'e10', note: 'Record the outcome and how long the saga took.' },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "Every arrow that crosses a service boundary can be duplicated or lost, so every hop is protected: idempotency keys at the edge and toward the card processor, an outbox for publishing, deduplication in consumers, and persistent saga state so the orchestrator can resume after a crash. The saga trades atomic isolation for availability and loose coupling.",
    ),
  },
  tradeoffs: md(
    "- **2PC** gives atomic commit and isolation across resources, and fits a few homogeneous databases inside one trust boundary (or a distributed database doing it internally). Costs: locks held across round trips, blocking on coordinator failure, every participant must support prepare, and availability is the product of all participants'. Rarely a good fit across independently deployed microservices or third-party APIs, which cannot prepare at all.\n- **Sagas** fit long-running, cross-service business processes and external APIs. Costs: no isolation (intermediate states are visible), compensations to design, test and keep idempotent, and some actions cannot be compensated (an email sent).\n- **Orchestration vs choreography.** Orchestration centralises the flow: easier to understand, monitor and change; one more service to run. Choreography avoids a coordinator and suits simple flows with few steps; complex flows become hard to trace and easy to break.\n- **Avoid distribution where you can.** If the data involved can live in one database (a modular monolith, or the same service owning orders and payments ledger), a local ACID transaction is simpler than any saga. Splitting services along transaction boundaries is part of the design.\n- **What to store for idempotency** (successes only, or all outcomes) and **for how long** trades storage and replay fidelity against the client's ability to retry after server errors.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"errors"
	"fmt"
)

// Payments is a service that de-duplicates requests by idempotency key.
type Payments struct {
	results  map[string]string // idempotency key -> charge id
	balance  int
	nextID   int
	dropNext bool // simulate: the response to the next call is lost
}

var ErrTimeout = errors.New("timeout (response lost)")

func (p *Payments) Charge(key string, amount int) (string, error) {
	id, seen := p.results[key]
	if !seen {
		p.nextID++
		id = fmt.Sprintf("ch_%d", p.nextID)
		p.balance += amount
		p.results[key] = id
	}
	if p.dropNext {
		p.dropNext = false
		return "", ErrTimeout // the charge happened; the caller just can't know
	}
	return id, nil
}

func (p *Payments) Refund(key string, amount int) {
	if _, seen := p.results[key]; !seen {
		p.results[key] = "refunded"
		p.balance -= amount
	}
}

// Step is one local transaction plus the compensation that semantically undoes it.
type Step struct {
	Name       string
	Do         func() error
	Compensate func()
}

// RunSaga executes steps in order; on failure it compensates the completed
// steps in reverse order.
func RunSaga(steps []Step) error {
	for i, s := range steps {
		if err := s.Do(); err != nil {
			fmt.Printf("  %-18s FAILED: %v\\n", s.Name, err)
			for j := i - 1; j >= 0; j-- {
				fmt.Printf("  compensate %s\\n", steps[j].Name)
				steps[j].Compensate()
			}
			return fmt.Errorf("saga aborted at %s: %w", s.Name, err)
		}
		fmt.Printf("  %-18s ok\\n", s.Name)
	}
	return nil
}

// retry calls fn up to n times. Safe only because Charge is idempotent.
func retry(n int, fn func() error) error {
	var err error
	for range n {
		if err = fn(); err == nil {
			return nil
		}
	}
	return err
}

func main() {
	stock := 5
	order := "none"
	pay := &Payments{results: map[string]string{}, dropNext: true}

	steps := []Step{
		{"create order", func() error { order = "PENDING"; return nil },
			func() { order = "CANCELLED" }},
		{"reserve stock", func() error { stock--; return nil },
			func() { stock++ }},
		{"charge 30", func() error {
			return retry(3, func() error {
				id, err := pay.Charge("order-42/charge", 30)
				if err != nil {
					fmt.Println("    charge attempt:", err)
					return err
				}
				fmt.Println("    charge attempt: ok", id)
				return nil
			})
		}, func() { pay.Refund("order-42/refund", 30) }},
		{"schedule shipping", func() error { return errors.New("no courier for this address") },
			func() {}},
	}

	fmt.Println("saga order-42:")
	err := RunSaga(steps)
	fmt.Println("result:", err)
	fmt.Printf("order=%s stock=%d net charged=%d distinct charges=%d\\n",
		order, stock, pay.balance, pay.nextID)
}`,
    expectedOutput: `saga order-42:
  create order       ok
  reserve stock      ok
    charge attempt: timeout (response lost)
    charge attempt: ok ch_1
  charge 30          ok
  schedule shipping  FAILED: no courier for this address
  compensate charge 30
  compensate reserve stock
  compensate create order
result: saga aborted at schedule shipping: no courier for this address
order=CANCELLED stock=5 net charged=0 distinct charges=1`,
  },
  walkthrough: [
    { lines: [8, 31], text: "The payment service deduplicates by idempotency key: the first call with a key charges and stores the charge id; later calls with that key return the stored id without charging again. `dropNext` simulates the nasty case: the charge succeeds but the response is lost, so the caller sees a timeout." },
    { lines: [33, 38], text: "The refund is idempotent too, under its own key, so a retried compensation cannot refund twice." },
    { lines: [40, 62], text: "A `Step` pairs an action with its compensation. `RunSaga` runs steps in order; on the first failure it compensates the **completed** steps in reverse order (never the failed one, which did nothing) and returns a wrapped error." },
    { lines: [64, 73], text: "`retry` is deliberately naive (no backoff). It is only safe here because `Charge` is idempotent: retrying a non-idempotent charge after a timeout is how customers get charged twice." },
    { lines: [75, 98], text: "Four steps for order 42. The charge step retries with the same key `order-42/charge` on every attempt. Shipping always fails in this run." },
    { lines: [100, 105], text: "The output: the first charge attempt times out (but charged), the retry returns the same `ch_1`, shipping fails, and compensations run as refund → release stock → cancel order. Final state: order cancelled, stock back to 5, net charge 0, and exactly one charge was ever created." },
  ],
  failureExperiment: {
    spec: { kind: 'dist', props: { experiment: 'idempotency' } },
    instructions: md(
      "Turn a lost response into a double charge, then prevent it.",
      "1. Disable idempotency keys. Send a payment; make the network **drop the response** (the server processed it). Let the client retry. **Expect:** two charges for one intent.\n2. Enable idempotency keys (the client reuses one key for all retries of the same intent). Repeat. **Expect:** one charge; the retry receives the stored response.\n3. Send two requests with the same key **concurrently**. **Expect:** with a per-key lock or unique constraint, only one executes; the other waits for or receives the stored result (or a conflict error).\n4. Switch to the **saga** experiment. Fail the last step and watch compensations run in reverse. Then crash the orchestrator after the payment step and restart it. **Expect:** with persisted saga state, it resumes (or compensates) instead of leaving a charged order with no shipment.\n5. In the **two-phase commit** experiment, crash the coordinator after all participants vote YES. **Expect:** participants stay in doubt and keep their locks until it returns.",
    ),
  },
  production: md(
    "- **Persist saga state** (current step, status, attempts, timestamps) in the orchestrator's database, updated in the same transaction as its outbox messages. On restart, resume every saga that is not finished.\n- **Timeouts and dead ends.** Give each step a deadline; after bounded retries, compensate or park the saga for human review. Alert on sagas stuck in a state for too long and on compensation failures, which need manual handling.\n- **Idempotency storage.** Store key → (request fingerprint, status, response, created_at) with a unique constraint, expire keys after a documented window (Stripe: at least 24 hours), and scope keys per client.\n- **Pass keys downstream.** Derive deterministic keys for downstream calls from the saga id and step (`order-42/charge`), so the orchestrator's own retries are deduplicated by the payment provider.\n- **Outbox relay health.** Monitor outbox backlog age and size; it is your end-to-end latency for events. Consumers record processed message ids and handle redelivery.\n- **Observability.** Propagate a trace/correlation id through every step and message so one saga can be followed across services.\n- **From Go:** in HTTP handlers return `202 Accepted` for long sagas and expose status; in consumers, wrap \"check processed id + apply effect + record id\" in one `database/sql` transaction.",
  ),
  mistakes: [
    {
      title: 'Retrying a non-idempotent call after a timeout',
      wrong: `for attempt := 0; attempt < 3; attempt++ {
	if err := payments.Charge(ctx, orderID, amount); err == nil {
		break
	}
}`,
      right: `key := "order-" + orderID + "/charge" // same key on every attempt
for attempt := 0; attempt < 3; attempt++ {
	if err := payments.Charge(ctx, key, orderID, amount); err == nil {
		break
	}
}`,
      explanation: "A timeout does not mean the charge failed: the server may have charged and lost the response. Retrying without a key charges again. Every retried operation with side effects needs an idempotency key, chosen once per logical operation.",
    },
    {
      title: 'Compensating in the wrong order, or compensating the failed step',
      wrong: `for j := 0; j <= i; j++ { // forward, and includes the failed step i
	steps[j].Compensate()
}`,
      right: `for j := i - 1; j >= 0; j-- { // completed steps only, newest first
	steps[j].Compensate()
}`,
      explanation: "Later steps often depend on earlier ones (shipping on payment, payment on reservation), so undo them in reverse. The failed step did not complete, so it has nothing to compensate; running its compensation may, for example, refund a charge that never happened.",
    },
    {
      title: 'Writing a response header twice in idempotency middleware',
      wrong: `rec := httptest.NewRecorder()
next.ServeHTTP(rec, r)
w.WriteHeader(rec.Code)
w.WriteHeader(http.StatusOK) // or a later write that implies 200`,
      right: `rec := httptest.NewRecorder()
next.ServeHTTP(rec, r)
w.WriteHeader(rec.Code) // exactly once
w.Write(rec.Body.Bytes())`,
      explanation: md(
        "When wrapping a handler to capture and replay its response, it is easy to set the status twice. `net/http` ignores the second call and logs:",
        fence(`http: superfluous response.WriteHeader call from main.main.func1 (main.go:11)`, 'text'),
        "The client gets the first status, which may not be the one you meant. Also copy any headers you need before `WriteHeader`; headers set after it are ignored.",
      ),
    },
    {
      title: 'Updating the database and publishing an event as two separate steps',
      wrong: `tx.Commit()
broker.Publish(ctx, "order.paid", payload) // crash here = event lost forever`,
      right: `// same transaction: state change + outbox row
tx.ExecContext(ctx, "UPDATE orders SET status = 'PAID' WHERE id = $1", id)
tx.ExecContext(ctx, "INSERT INTO outbox (topic, payload) VALUES ($1, $2)", "order.paid", payload)
tx.Commit() // a relay publishes outbox rows afterwards, at least once`,
      explanation: "A crash between commit and publish loses the event; publishing before commit can announce something that then rolls back. The outbox makes the event part of the local transaction; consumers must deduplicate because the relay may publish a row more than once.",
    },
  ],
  bestPractices: [
    "Keep transactions local where possible; draw service boundaries so most business invariants live in one database.",
    "Use sagas for cross-service workflows, with persisted state, idempotent steps and compensations, and irreversible steps last.",
    "Require an idempotency key on every non-idempotent API operation and propagate deterministic keys downstream.",
    "Publish events through a transactional outbox and make every consumer idempotent.",
    "Say \"at-least-once delivery with idempotent processing\" rather than promising exactly-once.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: "A real HTTP server on loopback deduplicates POSTs by `Idempotency-Key`. The client posts with key `a1` twice, `b2` once, and twice with no key. What is printed?",
      code: `package main

import (
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"sync"
)

func main() {
	var mu sync.Mutex
	seen := map[string]string{} // idempotency key -> response body
	charges := 0

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		key := r.Header.Get("Idempotency-Key")
		mu.Lock()
		defer mu.Unlock()
		if body, ok := seen[key]; ok && key != "" {
			fmt.Fprint(w, body)
			return
		}
		charges++
		body := fmt.Sprintf("charge #%d", charges)
		if key != "" {
			seen[key] = body
		}
		fmt.Fprint(w, body)
	}))
	defer srv.Close()

	post := func(key string) string {
		req, _ := http.NewRequest("POST", srv.URL+"/charges", nil)
		if key != "" {
			req.Header.Set("Idempotency-Key", key)
		}
		resp, err := http.DefaultClient.Do(req)
		if err != nil {
			return err.Error()
		}
		defer resp.Body.Close()
		b, _ := io.ReadAll(resp.Body)
		return string(b)
	}

	fmt.Println(post("a1"), "|", post("a1"), "|", post("b2"), "|", post(""), "|", post(""))
	fmt.Println("charges:", charges)
}`,
      answer: `charge #1 | charge #1 | charge #2 | charge #3 | charge #4
charges: 4`,
      explanation: "The second `a1` request replays the stored body without charging. `b2` is a new key, so it charges. Requests without a key are never deduplicated, so each charges: four charges for five requests.",
    },
    {
      kind: 'mcq',
      prompt: "In two-phase commit, the coordinator crashes after every participant has voted YES but before sending the decision. What do participants do?",
      options: [
        'Commit, since everyone voted YES',
        'Abort after a timeout',
        'Wait in doubt, holding locks, until they learn the decision',
        'Elect a new coordinator and commit',
      ],
      answer: 2,
      explanation: "A participant that voted YES does not know whether *all* others did, or whether the coordinator logged COMMIT or ABORT. Deciding alone could contradict the decision. Plain 2PC blocks here, which is its main weakness (consensus-replicated coordinators mitigate it).",
    },
    {
      kind: 'mcq',
      prompt: "A saga reserved stock, charged a card, then failed to book shipping. Following the lesson's default rule, which compensation sequence is correct?",
      options: [
        'Release stock, then refund',
        'Refund, then release stock',
        'Cancel shipping, refund, release stock',
        'Nothing: roll back the database transactions',
      ],
      answer: 1,
      explanation: "Compensate completed steps in reverse order: the charge was the last completed step, so refund first, then release stock. Shipping never completed, so there is nothing to cancel, and the earlier local transactions already committed, so there is nothing to roll back.",
    },
    {
      kind: 'findbug',
      prompt: "This consumer handles `order.paid` messages, which the broker delivers at least once. Which line makes duplicates dangerous?",
      code: `func handle(ctx context.Context, db *sql.DB, msg Message) error {
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err := tx.ExecContext(ctx, "UPDATE accounts SET points = points + 10 WHERE user_id = $1", msg.UserID); err != nil {
		return err
	}
	return tx.Commit()
}`,
      bugLines: [7],
      explanation: "Adding points is not idempotent: a redelivered message adds 10 again. Record `msg.ID` in a processed-messages table with a unique constraint **in the same transaction** and skip the update when the insert conflicts (`INSERT ... ON CONFLICT DO NOTHING` and check rows affected).",
    },
  ],
  exercises: [
    {
      id: 'b4-saga-run',
      title: 'A saga runner with reverse compensation',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement `Run(steps)`.",
        "- Run each step's `Do` in order; return `nil` if all succeed.\n- If step *i* fails, call `Compensate` on steps *i-1* down to *0* (never on step *i*), **continuing even if a compensation fails**.\n- Return `errors.Join(fmt.Errorf(\"%s: %w\", failed.Name, err), <each compensation error, wrapped with its step name>)` so callers can test `errors.Is` for both the step error and compensation errors.",
      ),
      starter: `package main

import (
	"errors"
	"fmt"
)

type Step struct {
	Name       string
	Do         func() error
	Compensate func() error
}

// Run executes steps in order. If step i fails, it calls Compensate on steps
// i-1 down to 0 (never on the failed step itself), continuing even if a
// compensation fails. It returns nil on success; otherwise
// errors.Join(fmt.Errorf("%s: %w", failedStep.Name, err), <each compensation error>).
func Run(steps []Step) error {
	// TODO: compensate completed steps in reverse order on failure
	for _, s := range steps {
		if err := s.Do(); err != nil {
			return err
		}
	}
	return nil
}

func main() {
	var log []string
	step := func(name string, fail bool) Step {
		return Step{name,
			func() error {
				log = append(log, name)
				if fail {
					return errors.New("boom")
				}
				return nil
			},
			func() error { log = append(log, "undo "+name); return nil }}
	}
	err := Run([]Step{step("a", false), step("b", false), step("c", true)})
	fmt.Println(log, err)
}`,
      solution: `package main

import (
	"errors"
	"fmt"
)

type Step struct {
	Name       string
	Do         func() error
	Compensate func() error
}

// Run executes steps in order. If step i fails, it calls Compensate on steps
// i-1 down to 0 (never on the failed step itself), continuing even if a
// compensation fails. It returns nil on success; otherwise
// errors.Join(fmt.Errorf("%s: %w", failedStep.Name, err), <each compensation error>).
func Run(steps []Step) error {
	for i, s := range steps {
		err := s.Do()
		if err == nil {
			continue
		}
		errs := []error{fmt.Errorf("%s: %w", s.Name, err)}
		for j := i - 1; j >= 0; j-- {
			if cerr := steps[j].Compensate(); cerr != nil {
				errs = append(errs, fmt.Errorf("compensate %s: %w", steps[j].Name, cerr))
			}
		}
		return errors.Join(errs...)
	}
	return nil
}

func main() {
	var log []string
	step := func(name string, fail bool) Step {
		return Step{name,
			func() error {
				log = append(log, name)
				if fail {
					return errors.New("boom")
				}
				return nil
			},
			func() error { log = append(log, "undo "+name); return nil }}
	}
	err := Run([]Step{step("a", false), step("b", false), step("c", true)})
	fmt.Println(log, err)
}`,
      hints: [
        "Collect errors in a slice: start it with the wrapped step error.",
        "Loop `for j := i - 1; j >= 0; j--` and append any compensation error instead of returning early.",
        "`errors.Join` of a single error prints just that error's message, which the test relies on.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"errors"
	"slices"
	"testing"
)

var errBoom = errors.New("boom")
var errUndo = errors.New("undo failed")

func steps(log *[]string, failAt string, undoFails string) []Step {
	var out []Step
	for _, name := range []string{"order", "stock", "pay", "ship"} {
		out = append(out, Step{
			Name: name,
			Do: func() error {
				*log = append(*log, name)
				if name == failAt {
					return errBoom
				}
				return nil
			},
			Compensate: func() error {
				*log = append(*log, "undo "+name)
				if name == undoFails {
					return errUndo
				}
				return nil
			},
		})
	}
	return out
}

func TestAllSucceed(t *testing.T) {
	var log []string
	if err := Run(steps(&log, "", "")); err != nil {
		t.Fatalf("got %v, want nil", err)
	}
	if want := []string{"order", "stock", "pay", "ship"}; !slices.Equal(log, want) {
		t.Fatalf("log %v, want %v", log, want)
	}
}

func TestCompensatesInReverse(t *testing.T) {
	var log []string
	err := Run(steps(&log, "ship", ""))
	want := []string{"order", "stock", "pay", "ship", "undo pay", "undo stock", "undo order"}
	if !slices.Equal(log, want) {
		t.Fatalf("log %v, want %v", log, want)
	}
	if !errors.Is(err, errBoom) || err.Error() != "ship: boom" {
		t.Fatalf("err = %v, want \\"ship: boom\\" wrapping the step error", err)
	}
}

func TestFirstStepFails(t *testing.T) {
	var log []string
	err := Run(steps(&log, "order", ""))
	if !slices.Equal(log, []string{"order"}) || !errors.Is(err, errBoom) {
		t.Fatalf("log %v err %v; nothing completed, so nothing to compensate", log, err)
	}
}

func TestCompensationFailureDoesNotStopOthers(t *testing.T) {
	var log []string
	err := Run(steps(&log, "pay", "stock"))
	want := []string{"order", "stock", "pay", "undo stock", "undo order"}
	if !slices.Equal(log, want) {
		t.Fatalf("log %v, want %v", log, want)
	}
	if !errors.Is(err, errBoom) || !errors.Is(err, errUndo) {
		t.Fatalf("err = %v; want it to wrap both the step error and the compensation error", err)
	}
}` },
      expectedOutputDescription: "All four tests pass: success, reverse compensation, first-step failure, and a failing compensation that does not stop the others.",
    },
    {
      id: 'b4-idempotency-middleware',
      title: 'Idempotency-Key middleware',
      kind: 'challenge',
      difficulty: 'hard',
      prompt: md(
        "Implement `Idempotent(next http.Handler) http.Handler`.",
        "- Requests **without** an `Idempotency-Key` header always run `next`.\n- The first request with a key runs `next`, captures its status and body, and saves them under the key **if the status is below 500**.\n- Later requests with a saved key do not run `next`: they get the saved status and body plus the header `Idempotent-Replayed: true`.\n- It must be safe for concurrent use, and 50 concurrent requests with one key must run `next` only once.",
        "Capturing the response with `httptest.NewRecorder()` is acceptable here. Holding one mutex while `next` runs is the simplest correct solution (it serialises all keyed requests); a production version would lock per key.",
      ),
      starter: `package main

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
)

type saved struct {
	status int
	body   []byte
}

// Idempotent wraps next. For requests carrying an Idempotency-Key header:
//   - the first request runs next; if its status is below 500 the status and
//     body are saved under the key (5xx is not saved, so the client may retry);
//   - later requests with the same key do NOT run next: they get the saved
//     status and body plus the header "Idempotent-Replayed: true".
//
// Requests without the header always run next. Must be safe for concurrent use.
func Idempotent(next http.Handler) http.Handler {
	// TODO: save and replay responses per Idempotency-Key
	return next
}

func main() {
	charges := 0
	h := Idempotent(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		charges++
		w.WriteHeader(http.StatusCreated)
		fmt.Fprintf(w, "charge %d", charges)
	}))
	for range 2 {
		req := httptest.NewRequest("POST", "/charges", strings.NewReader("amount=30"))
		req.Header.Set("Idempotency-Key", "k1")
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		fmt.Println(rec.Code, rec.Body.String(), rec.Header().Get("Idempotent-Replayed"))
	}
	fmt.Println("charges:", charges)
}`,
      solution: `package main

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
)

type saved struct {
	status int
	body   []byte
}

// Idempotent wraps next. For requests carrying an Idempotency-Key header:
//   - the first request runs next; if its status is below 500 the status and
//     body are saved under the key (5xx is not saved, so the client may retry);
//   - later requests with the same key do NOT run next: they get the saved
//     status and body plus the header "Idempotent-Replayed: true".
//
// Requests without the header always run next. Must be safe for concurrent use.
func Idempotent(next http.Handler) http.Handler {
	var mu sync.Mutex
	store := map[string]saved{}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		key := r.Header.Get("Idempotency-Key")
		if key == "" {
			next.ServeHTTP(w, r)
			return
		}
		mu.Lock() // simple: one request at a time per process; see lesson for per-key locks
		defer mu.Unlock()
		if s, ok := store[key]; ok {
			w.Header().Set("Idempotent-Replayed", "true")
			w.WriteHeader(s.status)
			w.Write(s.body)
			return
		}
		rec := httptest.NewRecorder()
		next.ServeHTTP(rec, r)
		if rec.Code < 500 {
			store[key] = saved{rec.Code, rec.Body.Bytes()}
		}
		w.WriteHeader(rec.Code)
		w.Write(rec.Body.Bytes())
	})
}

func main() {
	charges := 0
	h := Idempotent(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		charges++
		w.WriteHeader(http.StatusCreated)
		fmt.Fprintf(w, "charge %d", charges)
	}))
	for range 2 {
		req := httptest.NewRequest("POST", "/charges", strings.NewReader("amount=30"))
		req.Header.Set("Idempotency-Key", "k1")
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		fmt.Println(rec.Code, rec.Body.String(), rec.Header().Get("Idempotent-Replayed"))
	}
	fmt.Println("charges:", charges)
}`,
      hints: [
        "Keep `store := map[string]saved{}` and a `sync.Mutex` in the closure returned by `Idempotent`.",
        "Check the store, and if missing, run `next` into a recorder, all while holding the lock, so two concurrent requests cannot both miss.",
        "Write the response with `w.WriteHeader(code)` once, then `w.Write(body)`. Set `Idempotent-Replayed` before `WriteHeader`. You will need `\"sync\"` in the imports.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"sync"
	"sync/atomic"
	"testing"
)

func counter(status *int, calls *atomic.Int64) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		n := calls.Add(1)
		w.WriteHeader(*status)
		fmt.Fprintf(w, "result %d", n)
	})
}

func do(h http.Handler, key string) *httptest.ResponseRecorder {
	req := httptest.NewRequest("POST", "/charges", nil)
	if key != "" {
		req.Header.Set("Idempotency-Key", key)
	}
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	return rec
}

func TestReplaysSameKey(t *testing.T) {
	var calls atomic.Int64
	status := http.StatusCreated
	h := Idempotent(counter(&status, &calls))
	first := do(h, "k1")
	second := do(h, "k1")
	if calls.Load() != 1 {
		t.Fatalf("handler ran %d times for one key, want 1", calls.Load())
	}
	if second.Code != 201 || second.Body.String() != "result 1" {
		t.Fatalf("replay = %d %q, want 201 \\"result 1\\"", second.Code, second.Body.String())
	}
	if first.Header().Get("Idempotent-Replayed") != "" || second.Header().Get("Idempotent-Replayed") != "true" {
		t.Fatalf("Idempotent-Replayed must be set on the replay only")
	}
	if do(h, "k2").Body.String() != "result 2" {
		t.Fatalf("a different key must run the handler")
	}
}

func TestNoKeyAlwaysRuns(t *testing.T) {
	var calls atomic.Int64
	status := 200
	h := Idempotent(counter(&status, &calls))
	do(h, "")
	do(h, "")
	if calls.Load() != 2 {
		t.Fatalf("requests without a key ran %d times, want 2", calls.Load())
	}
}

func TestServerErrorsNotSaved(t *testing.T) {
	var calls atomic.Int64
	status := http.StatusServiceUnavailable
	h := Idempotent(counter(&status, &calls))
	if r := do(h, "k"); r.Code != 503 {
		t.Fatalf("got %d, want 503 passed through", r.Code)
	}
	status = http.StatusCreated
	if r := do(h, "k"); r.Code != 201 || calls.Load() != 2 {
		t.Fatalf("after a 503 the retry must run the handler again; got %d after %d calls", r.Code, calls.Load())
	}
	do(h, "k")
	if calls.Load() != 2 {
		t.Fatalf("the successful result must now be replayed")
	}
	status = http.StatusConflict
	do(h, "c")
	do(h, "c")
	if calls.Load() != 3 {
		t.Fatalf("4xx responses are saved and replayed too")
	}
}

func TestConcurrentSameKey(t *testing.T) {
	var calls atomic.Int64
	status := 201
	h := Idempotent(counter(&status, &calls))
	var wg sync.WaitGroup
	for range 50 {
		wg.Go(func() { do(h, "same") })
	}
	wg.Wait()
	if calls.Load() != 1 {
		t.Fatalf("50 concurrent requests with one key ran the handler %d times, want 1", calls.Load())
	}
}` },
      expectedOutputDescription: "All four tests pass: replay of the same key, no-key passthrough, 5xx not saved (4xx saved), and a single execution under 50 concurrent duplicates.",
    },
  ],
  realWorld: md(
    "- **Stripe** documents idempotent requests: clients send an `Idempotency-Key` header; for API v1 Stripe saves the status code and body of the first request once the endpoint starts executing (including 500 errors), compares parameters on reuse, and removes keys after they are at least 24 hours old ([Stripe API: Idempotent requests](https://docs.stripe.com/api/idempotent_requests)). Their engineering blog explains the design ([Designing robust and predictable APIs with idempotency](https://stripe.com/blog/idempotency)).\n- **microservices.io** describes the saga pattern with orchestration and choreography, the transactional outbox, and idempotent consumers ([Saga](https://microservices.io/patterns/data/saga.html), [Transactional outbox](https://microservices.io/patterns/data/transactional-outbox.html), [Idempotent consumer](https://microservices.io/patterns/communication-style/idempotent-consumer.html)).\n- **Azure Architecture Center** documents the Saga and Compensating Transaction patterns, including the points that a compensation should apply business-specific undo rather than restore old data (other instances may have changed it since) and need not always run in exact reverse order ([Saga](https://learn.microsoft.com/en-us/azure/architecture/patterns/saga), [Compensating transaction](https://learn.microsoft.com/en-us/azure/architecture/patterns/compensating-transaction)).\n- **PostgreSQL** supports the participant side of 2PC with `PREPARE TRANSACTION`, disabled by default (`max_prepared_transactions = 0`) and documented as intended for external transaction managers only ([PREPARE TRANSACTION](https://www.postgresql.org/docs/current/sql-prepare-transaction.html)).\n- **The original Sagas paper** (Garcia-Molina and Salem, 1987) introduced the idea for long-lived transactions inside one database ([PDF](https://www.cs.cornell.edu/andru/cs711/2002fa/reading/sagas.pdf)).",
  ),
  goConnection: {
    lessons: ['l2-errors-wrapping', 'l2-errors-is-as', 'l1-func-values-closures', 'l3-middleware-pattern', 'l3-http-testing-handlers', 'l5-outbox'],
    note: md(
      "A saga step is a pair of closures (`l1-func-values-closures`), and the runner's error is built with `%w` and `errors.Join` so callers can inspect every failure (`l2-errors-wrapping`, `l2-errors-is-as`).",
      "Idempotency keys belong in HTTP middleware: a `func(http.Handler) http.Handler` that wraps your handlers (`l3-middleware-pattern`), tested with `httptest.NewRecorder` and `httptest.NewServer` (`l3-http-testing-handlers`). The Level 5 lesson `l5-outbox` builds the transactional outbox on PostgreSQL with `database/sql`.",
    ),
  },
  summary: [
    "2PC gives atomic commit across resources but holds locks and blocks when the coordinator fails after YES votes; PostgreSQL's PREPARE TRANSACTION is off by default and meant for transaction managers.",
    "A saga is a sequence of local transactions with compensations run in reverse on failure; it trades isolation for availability and loose coupling.",
    "Orchestration centralises the flow; choreography distributes it through events.",
    "Timeouts hide successes, so retries are necessary and must be idempotent: idempotency keys, deduplicating consumers.",
    "Use the transactional outbox instead of dual writes, and describe delivery as at-least-once with idempotent processing.",
  ],
  furtherReading: [
    { title: 'microservices.io: Saga pattern', url: 'https://microservices.io/patterns/data/saga.html', kind: 'blog' },
    { title: 'microservices.io: Transactional outbox', url: 'https://microservices.io/patterns/data/transactional-outbox.html', kind: 'blog' },
    { title: 'Stripe API: Idempotent requests', url: 'https://docs.stripe.com/api/idempotent_requests', kind: 'official' },
    { title: 'Patterns of Distributed Systems: Two-Phase Commit', url: 'https://martinfowler.com/articles/patterns-of-distributed-systems/two-phase-commit.html', kind: 'blog' },
    { title: 'Patterns of Distributed Systems: Idempotent Receiver', url: 'https://martinfowler.com/articles/patterns-of-distributed-systems/idempotent-receiver.html', kind: 'blog' },
  ],
	thinking: {
		model: 'Across services there is no global undo button and no way to know whether a timed-out call happened. So design every step to be safe to repeat (idempotent) and to have a matching "undo" step (compensation), and accept that the overall operation is briefly visible half-done.',
		questions: [
			'If this call times out, did it happen? What makes calling it again safe?',
			'For each step, what is the compensating action, and can it fail too?',
			'What does a user or another service see while the saga is half-done?',
			'Am I writing to my database and publishing a message as two separate steps that can diverge?',
			'Who drives the flow, one orchestrator or services reacting to events, and where can I see its state?',
		],
		approach: [
			'List the steps, the service that owns each, and its compensation; note steps that cannot be undone and put them last.',
			'Give each request an idempotency key and store results so retries return the first answer instead of repeating the work.',
			'Use a transactional outbox: write the state change and the outgoing message in one local transaction, then relay.',
			'Make consumers deduplicate by message id, because delivery is at least once.',
			'Persist saga state so a crash mid-flow resumes or compensates instead of leaving it stuck, and alert on stuck sagas.',
		],
		rulesOfThumb: [
			'Treat a timeout as "unknown", never as "failed".',
			'Compensate in reverse order, and only the steps that actually completed.',
			'Irreversible actions (sending an email, charging a card with no refund path) go as late in the saga as possible.',
			'"Exactly once" in practice means at-least-once delivery plus idempotent processing.',
		],
		misconceptions: [
			{ myth: 'A message broker can guarantee exactly-once delivery end to end.', reality: 'Retries and redeliveries are unavoidable across a network; only the consumer, by deduplicating, can make the effect happen once.' },
			{ myth: 'A compensation is a rollback.', reality: 'It is a new forward action (a refund, a cancellation) that others may already have observed the original effect of.' },
		],
		models: ['assume-it-happens-twice', 'what-if-it-fails', 'invariants-first'],
	},
}
