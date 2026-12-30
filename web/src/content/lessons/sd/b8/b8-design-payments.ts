import type { Lesson } from '../../../../types/content.ts'
import { fence, md } from '../b2/md.ts'

export const lesson: Lesson = {
  id: 'b8-design-payments',
  moduleId: 'b8-m5-transactions-coordination',
  title: 'Designing a payment system',
  minutes: 26,
  glossary: ['sd-psp', 'sd-double-entry-ledger', 'sd-reconciliation', 'sd-idempotency-key', 'sd-outbox', 'sd-exactly-once'],
  objectives: [
    'Explain why payments need an exactly-once *effect* built from at-least-once delivery, idempotency keys and deduplication',
    'Model money with a double-entry ledger in integer minor units, with balances derived from immutable entries',
    'Integrate an external payment service provider (PSP) safely: idempotent calls, unknown outcomes, signed and duplicated webhooks',
    'Design reconciliation as the safety net that compares your ledger with the PSP and the bank',
    'Implement a ledger that rejects unbalanced transactions and duplicate idempotency keys in Go',
  ],
  skills: ['system-design', 'distributed', 'databases'],
  intro: md(
    "Most systems can tolerate an occasional duplicate or a lost update. A payment system cannot: charging a customer twice, or recording a payout that never happened, is a real-money incident with legal consequences. Yet payments run over the same unreliable networks as everything else. Requests time out after the card was charged, clients retry, the provider's webhooks arrive late, twice or out of order, and services crash between steps.",
    "Exactly-once *delivery* is not available, so the design builds an exactly-once **effect**: every operation carries an **idempotency key** and is deduplicated, every state change is a transition in an explicit **state machine**, money movements are recorded in an append-only **double-entry ledger** whose entries always sum to zero, and a daily **reconciliation** compares your records with the provider's and the bank's to catch whatever slipped through.",
    "This lesson works the method from `b8-sd-method` for a marketplace payment backend (the reference for the `ch-payments` challenge) and builds an idempotent double-entry ledger in Go.",
  ),
  analogy: md(
    "A careful bookkeeper never erases anything. Every sale is written as two lines that cancel out (\"cash +100, sales -100\"), so if the columns ever fail to add up to zero, something is wrong and it is visible. Every receipt has a number; when the same receipt is handed in twice, it is recognized and filed once. And at the end of the month the bookkeeper sits down with the bank statement and ticks off every line against the books, because a perfect process still meets an imperfect world.",
  ),
  visual: {
    spec: { kind: 'dist', props: { experiment: 'saga' } },
    caption: md(
      "A checkout is a sequence of steps across systems you do not share a transaction with: reserve the order, charge through the PSP, record in the ledger, notify fulfillment. A **saga** runs them in order and, when a later step fails, runs compensating actions (release the reservation, refund the charge) instead of a distributed rollback. Fail a step in the simulator and watch the compensations run. (A simulation.)",
    ),
  },
  moreVisuals: [
    {
      spec: { kind: 'dist', props: { experiment: 'idempotency' } },
      caption: md(
        "The single most important property of a payment API: a retried request with the same idempotency key returns the original result instead of charging again. Retry a request whose response was lost, with and without a key, and compare the number of charges.",
      ),
    },
    {
      spec: { kind: 'dblab', props: { scenario: 'transactions-acid' } },
      caption: md(
        "Inside your own database you *do* have ACID transactions: the payment's status change, its ledger entries and its outbox event are written in one transaction, so either all of them happen or none. Abort a transaction midway in the lab and check that no partial rows remain.",
      ),
    },
  ],
  internals: md(
    "### Idempotency everywhere",
    "- **Your API**: clients send an `Idempotency-Key` header (the IETF is standardizing it as an HTTP header: [draft-ietf-httpapi-idempotency-key-header](https://datatracker.ietf.org/doc/draft-ietf-httpapi-idempotency-key-header/)). Store the key with a fingerprint of the request and the response, in the same database transaction as the effect. A repeat with the same key returns the stored response; the same key with a different request body is an error. Stripe documents exactly these semantics for its API ([idempotent requests](https://docs.stripe.com/api/idempotent_requests)).\n- **Calls to the PSP**: pass your own payment intent id as the PSP's idempotency key, so retrying after a timeout cannot create a second charge.\n- **Webhooks and events**: deduplicate by event id; process each event at most once in effect, in any order.",
    "### The unknown outcome",
    "When the call to the PSP times out you do not know whether the card was charged. Never assume failure and never charge again with a new key. Retry with the **same** key, or query the PSP for the payment's status; if neither resolves it, leave the payment `pending` and let the webhook or reconciliation settle it. This is the core reason payment systems model every payment as a state machine: `created → processing → succeeded | failed | requires_action`, with `refunded` and `disputed` later, and only legal transitions allowed.",
    "### Double-entry ledger",
    "Every money movement is a **transaction** of two or more **entries** (account, amount) that sum to zero: a debit somewhere is a credit somewhere else ([double-entry bookkeeping](https://en.wikipedia.org/wiki/Double-entry_bookkeeping)). Entries are immutable; a mistake is fixed with a new, reversing transaction, never an update. Balances are sums of entries (cached, but always derivable), so the sum of all balances is zero at every moment: a cheap invariant that catches whole classes of bugs. Amounts are integers in **minor units** (cents) with a currency, never floating point; fees and splits compute one part and assign the **remainder** to the other so rounding cannot unbalance a transaction.",
    fence(`Buyer pays $100.00 through the PSP, marketplace fee 3%:
  psp_receivable      +10000   (the PSP owes us)
  fee_revenue           -300   (our income)
  seller_payable       -9700   (we owe the seller)
                       -----
                           0`, 'text'),
    "### Webhooks, outbox and reconciliation",
    "The PSP reports asynchronous outcomes (3-D Secure completed, capture succeeded, dispute opened) through **webhooks**: verify the signature, store the event, acknowledge quickly with `2xx`, and process it idempotently, because providers retry deliveries and may send duplicates or out-of-order events ([Stripe webhooks](https://docs.stripe.com/webhooks)). Events for the rest of the company (\"payment succeeded\" → fulfillment) are written to an **outbox** table in the same transaction as the state change and published by a relay, so no event is lost or invented. Finally, **reconciliation** jobs compare your ledger with the PSP's settlement reports and the bank statement and raise every mismatch for investigation.",
  ),
  deepDive: md(
    "### Worked design (the ch-payments challenge at teaching pace)",
    "**1. Requirements.** Functional: create a payment for an order (amount, currency, buyer, seller); authorize and capture via a PSP; report status to checkout; refunds; record fees and seller balances; pay sellers out on a schedule; daily reconciliation. Non-functional: never charge twice for one order; the ledger always balances and is auditable (append-only); a payment's outcome is eventually known even after crashes and timeouts; availability is important but correctness wins: when unsure, stay `pending`. Card numbers never touch our servers (the PSP's hosted fields or SDK tokenize them), which keeps most of the system out of PCI DSS card-data scope ([PCI Security Standards Council](https://www.pcisecuritystandards.org/)). Out of scope: building a card processor, fraud models.",
    "**2. Estimates** (assumptions): 10M payments/day; peak factor 5 (sales events); ~4 ledger entries plus an intent, an idempotency record and an outbox row per payment; ~200 bytes per row.",
    "- Payments: 10M / 86,400 ≈ 116/s average, ≈ 580/s peak. Rows: × 7 ≈ 4K inserts/s at peak. One well-provisioned relational primary handles this; the design effort goes into correctness, not throughput.\n- Ledger growth: 10M × 4 × 200 B ≈ 8 GB/day ≈ 3 TB/year. Partition entries by month, keep them forever (or for the legal retention period), and keep balance snapshots so queries never sum years of entries.\n- PSP calls: ≈ 580/s at peak with latencies of hundreds of ms to seconds: size the outbound connection pools and set timeouts deliberately.",
    "**3. API.**",
    fence(`POST /v1/payment_intents          Idempotency-Key: <uuid>
     {"order_id": "o_9", "amount": 10000, "currency": "USD", "seller_id": "s_7"}
     → 201 {"id": "pi_123", "status": "processing" | "succeeded" | "requires_action", "client_secret": "..."}
GET  /v1/payment_intents/pi_123   → current status
POST /v1/refunds                  Idempotency-Key: <uuid>  {"payment_intent": "pi_123", "amount": 2500}
POST /webhooks/psp                (from the PSP; signature verified; deduplicated by event id)`, 'text'),
    "**4. Data model** (one relational database, strong consistency):",
    fence(`payment_intents(id PK, order_id UNIQUE, amount, currency, status, psp_charge_id, version)
idempotency_keys(key PK, request_hash, response, created_at)
ledger_transactions(id PK, kind, ref_id UNIQUE, created_at)
ledger_entries(tx_id, account_id, amount, currency)        -- append-only, sum(amount) per tx = 0
accounts(id PK, type, owner_id, currency)                  -- psp_receivable, fee_revenue, seller:<id>…
webhook_events(event_id PK, type, payload, processed_at)
outbox(id PK, topic, payload, published_at NULL)`, 'text'),
    "`order_id UNIQUE` is a second line of defence: even two different idempotency keys cannot create two payments for one order. `ref_id UNIQUE` on ledger transactions makes posting idempotent at the database level.",
    "**5. High-level design.** See the architecture diagram: checkout → payments API → Postgres (intents, ledger, idempotency, webhook events, outbox); the API calls the PSP with a timeout and an idempotency key; PSP webhooks come back through the load balancer; an outbox relay publishes events; a scheduled reconciliation job compares settlement reports with the ledger.",
    "**6. Deep dives.** *Create payment*: in one DB transaction, insert the idempotency key and the intent (`processing`); commit; call the PSP with key `pi_123`; in a second transaction record the result, post the ledger transaction and write an outbox row. A crash between the two leaves the intent `processing`, which a recovery job resolves by querying the PSP. *Webhooks*: insert into `webhook_events` (duplicate → no-op), apply the state transition only if legal from the current state (`succeeded` never goes back to `processing`), post ledger entries with `ref_id` = the event's object id. *Payouts*: a scheduled saga that debits `seller_payable` and credits `bank_clearing`, calls the payout API idempotently, and reverses on failure. *Reconciliation*: for each settlement line, match by charge id; flag missing on either side, amount mismatches and status mismatches; auto-resolve known patterns, queue the rest for humans.",
    "**7. Bottlenecks and failures.** PSP outage: fail fast with a circuit breaker and show checkout an error, or fail over to a second PSP (which then needs its own reconciliation). Hot accounts (the fee account receives an entry for every payment): avoid updating one balance row per payment; derive balances from entries or batch the cached balance. DB primary failover: use synchronous replication for the ledger so an acknowledged payment is never lost (an RPO of zero), accepting extra write latency.",
    "**8. Trade-offs.** Correctness over availability for ambiguous states (pending instead of guessing). One relational database for intents and ledger (ACID within one system) over microservices with sagas for every step, until scale or organization forces a split. A homegrown ledger table vs a dedicated ledger service or database: start with the table and strict invariants.",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Marketplace payments: idempotent API, ledger, webhooks and reconciliation',
        design: {
          nodes: [
            { id: 'client', kind: 'client', label: 'Checkout (web / app)', x: 70, y: 260 },
            { id: 'lb', kind: 'load-balancer', label: 'Load balancer (TLS)', x: 240, y: 260, replicas: 2 },
            { id: 'api', kind: 'go-service', label: 'Payments API', x: 440, y: 260, replicas: 3, config: { idempotency: 'Idempotency-Key, stored in the same tx' } },
            { id: 'pg', kind: 'postgres', label: 'Payments DB (intents, ledger, outbox)', x: 680, y: 260, replicas: 3, config: { replication: 'synchronous standby (RPO 0)' } },
            { id: 'psp', kind: 'external-api', label: 'Payment service provider', x: 440, y: 70, config: { timeout: '10s', idempotencyKey: 'payment intent id' } },
            { id: 'relay', kind: 'worker', label: 'Outbox relay', x: 680, y: 470, replicas: 2, config: { schedule: 'continuous poll of unpublished outbox rows' } },
            { id: 'events', kind: 'kafka', label: 'Payment events', x: 440, y: 520, replicas: 3 },
            { id: 'fulfil', kind: 'worker', label: 'Fulfillment & receipts consumers', x: 220, y: 520, replicas: 2 },
            { id: 'recon', kind: 'worker', label: 'Reconciliation', x: 900, y: 120, config: { schedule: 'daily, after settlement files arrive' } },
            { id: 'mon', kind: 'monitoring', label: 'Metrics, alerts, audit', x: 900, y: 420 },
          ],
          edges: [
            { id: 'c-lb', from: 'client', to: 'lb', protocol: 'https' },
            { id: 'lb-api', from: 'lb', to: 'api', protocol: 'http' },
            { id: 'api-pg', from: 'api', to: 'pg', protocol: 'sql' },
            { id: 'api-psp', from: 'api', to: 'psp', protocol: 'https', label: 'charge, Idempotency-Key = pi_123' },
            { id: 'psp-lb', from: 'psp', to: 'lb', protocol: 'https', async: true, label: 'signed webhooks' },
            { id: 'relay-pg', from: 'relay', to: 'pg', protocol: 'sql', label: 'read + mark outbox' },
            { id: 'relay-ev', from: 'relay', to: 'events', protocol: 'kafka', async: true },
            { id: 'ev-fulfil', from: 'events', to: 'fulfil', protocol: 'kafka', async: true },
            { id: 'recon-psp', from: 'recon', to: 'psp', protocol: 'https', label: 'settlement reports' },
            { id: 'recon-pg', from: 'recon', to: 'pg', protocol: 'sql', label: 'match against ledger' },
            { id: 'api-mon', from: 'api', to: 'mon', protocol: 'otlp', async: true },
            { id: 'relay-mon', from: 'relay', to: 'mon', protocol: 'otlp', async: true },
            { id: 'recon-mon', from: 'recon', to: 'mon', protocol: 'otlp', async: true, label: 'mismatch counts' },
          ],
          flows: [
            {
              id: 'pay', name: 'Pay for an order', steps: [
                { edge: 'c-lb', note: 'POST /payment_intents, Idempotency-Key: 7f3…' },
                { edge: 'lb-api' },
                { edge: 'api-pg', note: 'tx 1: insert key + intent (processing); order_id UNIQUE' },
                { edge: 'api-pg', reverse: true },
                { edge: 'api-psp', note: 'charge with key pi_123 (timeout 10s)' },
                { edge: 'api-psp', reverse: true, note: 'succeeded, ch_88' },
                { edge: 'api-pg', note: 'tx 2: status=succeeded, ledger entries (sum 0), outbox row' },
                { edge: 'api-pg', reverse: true },
                { edge: 'lb-api', reverse: true },
                { edge: 'c-lb', reverse: true, note: '201 succeeded (a retry gets the same response)' },
              ],
            },
            {
              id: 'webhook', name: 'Webhook arrives (maybe twice)', steps: [
                { edge: 'psp-lb', note: 'charge.succeeded evt_51 (signed)' },
                { edge: 'lb-api', note: 'verify signature' },
                { edge: 'api-pg', note: 'insert evt_51 into webhook_events: duplicate → no-op; legal transition only' },
                { edge: 'api-pg', reverse: true },
                { edge: 'lb-api', reverse: true },
                { edge: 'psp-lb', reverse: true, note: '200 quickly; processing is idempotent' },
              ],
            },
            {
              id: 'outbox', name: 'Publish payment events', steps: [
                { edge: 'relay-pg', note: 'SELECT unpublished outbox rows' },
                { edge: 'relay-pg', reverse: true },
                { edge: 'relay-ev', note: 'payment.succeeded pi_123' },
                { edge: 'ev-fulfil', note: 'ship the order; consumers dedupe by event id' },
              ],
            },
            {
              id: 'recon', name: 'Daily reconciliation', steps: [
                { edge: 'recon-psp', note: 'download yesterday’s settlement report' },
                { edge: 'recon-psp', reverse: true },
                { edge: 'recon-pg', note: 'match every line by charge id and amount' },
                { edge: 'recon-pg', reverse: true, note: 'mismatches → investigation queue' },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "Everything that must be atomic lives in **one** database: the intent's status, its ledger entries, the idempotency record, webhook dedup and the outbox row change together in local ACID transactions. Only the PSP call crosses a boundary, and it is made safe by an idempotency key, a timeout, the webhook as a second path to the truth, and reconciliation as the third. The webhook edge is asynchronous (the PSP calls us later), which is also why the diagram has no synchronous cycle between the API and the PSP. Play the webhook flow and imagine it arriving twice, or before tx 2 commits: the state machine and the `webhook_events` primary key make both harmless.",
    ),
  },
  tradeoffs: md(
    "- **Synchronous charge vs async (accept, then confirm).** Charging inside the checkout request gives an immediate answer but holds a request open on a third party; accepting the payment as `processing` and confirming by webhook or polling is more robust and is required anyway for flows like 3-D Secure. Most designs do both: try synchronously with a timeout, fall back to async.\n- **One database vs a ledger service.** Keeping intents and ledger in one relational database gives local transactions and simple invariants. A separate ledger service scales and isolates teams but turns each payment into a cross-service workflow (saga or outbox) with its own failure modes.\n- **Stored balances vs derived balances.** Updating a balance row per entry is simple and fast to read but creates hot rows and can drift; deriving balances from entries (with periodic snapshots) is always consistent and costs reads.\n- **Single vs multiple PSPs.** One PSP is simple; two give resilience and negotiating leverage at the cost of routing logic, two integrations and two reconciliations.\n- **Strict consistency vs availability.** For money, prefer refusing or deferring (`pending`) over guessing; for non-critical reads (receipt pages) cached or replica reads are fine.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"errors"
	"fmt"
)

// Money is an integer number of minor units (cents). Never float64.
type Money int64

// Entry is one line of a double-entry transaction: + debit, - credit.
type Entry struct {
	Account string
	Amount  Money
}

type Ledger struct {
	lines  []Entry
	posted map[string]bool // transaction ids already applied
}

// Post applies a balanced transaction exactly once per id.
func (l *Ledger) Post(id string, entries ...Entry) error {
	if l.posted[id] {
		return nil // a retry or duplicate webhook: already applied
	}
	var sum Money
	for _, e := range entries {
		sum += e.Amount
	}
	if sum != 0 {
		return fmt.Errorf("tx %s unbalanced by %d", id, sum)
	}
	l.lines = append(l.lines, entries...)
	l.posted[id] = true
	return nil
}

func (l *Ledger) Balance(account string) Money {
	var b Money
	for _, e := range l.lines {
		if e.Account == account {
			b += e.Amount
		}
	}
	return b
}

// PSP fakes a payment provider that honours idempotency keys and whose
// first \`drop\` responses get lost on the network.
type PSP struct {
	charges map[string]string // idempotency key -> charge id
	drop    int
}

var ErrTimeout = errors.New("timeout")

func (p *PSP) Charge(key string, amount Money) (string, error) {
	id, seen := p.charges[key]
	if !seen {
		id = fmt.Sprintf("ch_%d", len(p.charges)+1)
		p.charges[key] = id // the card is charged here...
	}
	if p.drop > 0 {
		p.drop--
		return "", ErrTimeout // ...but our service never hears back
	}
	return id, nil
}

// pay retries with the SAME key, then records the money movement.
func pay(l *Ledger, psp *PSP, intent string, amount Money) {
	for attempt := 1; attempt <= 3; attempt++ {
		ch, err := psp.Charge(intent, amount)
		if err != nil {
			fmt.Printf("%s try %d: %v\\n", intent, attempt, err)
			continue
		}
		fee := amount * 3 / 100 // 3% fee, rounded down
		err = l.Post(intent,
			Entry{"psp_receivable", amount},
			Entry{"fee_revenue", -fee},
			Entry{"merchant_payable", -(amount - fee)}) // remainder, not 97%
		fmt.Printf("%s try %d: %s, ledger err=%v\\n", intent, attempt, ch, err)
		return
	}
	fmt.Printf("%s: outcome unknown, leave pending for reconciliation\\n", intent)
}

func main() {
	l := &Ledger{posted: map[string]bool{}}
	psp := &PSP{charges: map[string]string{}, drop: 1}

	pay(l, psp, "pi_1", 10000)
	pay(l, psp, "pi_2", 2599)
	pay(l, psp, "pi_1", 10000) // a client retry of the same intent

	fmt.Println("charges at PSP:", len(psp.charges))
	var total Money
	for _, a := range []string{"psp_receivable", "fee_revenue", "merchant_payable"} {
		fmt.Printf("%-17s %7d\\n", a, l.Balance(a))
		total += l.Balance(a)
	}
	fmt.Println("sum of balances:", total)
}`,
    expectedOutput: `pi_1 try 1: timeout
pi_1 try 2: ch_1, ledger err=<nil>
pi_2 try 1: ch_2, ledger err=<nil>
pi_1 try 1: ch_1, ledger err=<nil>
charges at PSP: 2
psp_receivable      12599
fee_revenue          -377
merchant_payable   -12222
sum of balances: 0`,
  },
  walkthrough: [
    { lines: [8, 20], text: "`Money` is an integer of minor units; an `Entry` is one line of a transaction with a signed amount (+ debit, − credit). The `Ledger` keeps append-only lines and the set of transaction ids already posted." },
    { lines: [22, 37], text: "`Post` is idempotent and validating: a transaction id seen before is a no-op (a retried request or duplicate webhook), and entries must sum to exactly zero or nothing is written. In a database this is `ref_id UNIQUE` plus a check before insert, in one transaction." },
    { lines: [39, 47], text: "`Balance` derives an account's balance from its entries. Nothing ever updates a balance in place, so the ledger is an audit trail by construction." },
    { lines: [49, 69], text: "The fake PSP behaves like a real one in the way that matters: it remembers idempotency keys, and the charge happens **before** the response is sent. With `drop: 1` the first response is lost: the card is charged but our service sees a timeout." },
    { lines: [71, 88], text: "`pay` retries with the **same** key (the intent id), so the retry returns the existing charge `ch_1` instead of charging again. The fee is computed once and the merchant gets the **remainder**, which keeps the transaction balanced whatever the rounding. After three failures the outcome is unknown: the payment stays pending for reconciliation rather than being marked failed." },
    { lines: [90, 105], text: "The output shows the story: a timeout, a safe retry, a second payment, and a duplicate `pay` for `pi_1` that neither charges again (still 2 charges at the PSP) nor posts again (the receivable is 10,000 + 2,599). The balances sum to zero, the invariant to alert on in production." },
  ],
  failureExperiment: {
    spec: { kind: 'dist', props: { experiment: 'idempotency' } },
    instructions: md(
      "**Simulation: duplicates and lost responses.** Send a request, drop its response, and retry. Without an idempotency key the server applies it twice; with a key it returns the stored result. Then duplicate a message in flight and check that the effect still happens once. This is the payments API, the PSP call and the webhook handler in miniature.",
      "**Try it in Go:**\n1. In `pay`, build the PSP key from the attempt number (`fmt.Sprintf(\"%s-%d\", intent, attempt)`). Run it: how many charges does the PSP now hold for `pi_1`? That is a double charge caused by a timeout.\n2. Set `drop: 3`. What does the program print for `pi_1`, and what should a real system do next (query the PSP, wait for the webhook, reconcile)?\n3. Replace `-(amount - fee)` with `-amount * 97 / 100`. Which payment is now rejected, and why is \"assign the remainder\" the rule for splitting money?",
    ),
  },
  production: md(
    "- **Invariants as alerts**: the sum of all ledger entries is zero; every succeeded intent has exactly one ledger transaction; no intent stays `processing` longer than N minutes. Run these checks continuously and page on violations.\n- **Reconciliation** daily (or more often) against PSP settlement reports and bank statements; track unmatched counts and amounts as metrics, and age the investigation queue.\n- **Security**: never handle raw card data (tokenize with the PSP's client SDK); verify webhook signatures and reject old timestamps; least-privilege database roles (the API cannot `UPDATE` or `DELETE` ledger entries); encrypt and audit-log access to financial data.\n- **Audit and retention**: entries are immutable; corrections are reversing transactions with a reason; keep records for the legally required period.\n- **Operations**: PSP latency and error rate per method and country, circuit breakers on the PSP client, runbooks for \"PSP down\", \"webhooks delayed\" and \"reconciliation mismatch spike\". Load-test sales peaks with the PSP's test mode.",
  ),
  mistakes: [
    {
      title: 'Treating a timeout as a failure and charging again',
      wrong: `if err := psp.Charge(newKey(), amount); err != nil {
	return psp.Charge(newKey(), amount) // "retry"
}`,
      right: `ch, err := psp.Charge(intent.ID, amount) // same key on every attempt
if errors.Is(err, ErrTimeout) {
	// unknown outcome: retry with the same key, or query status,
	// otherwise leave the intent pending for webhook/reconciliation
}`,
      explanation: "A timeout means \"unknown\", not \"failed\": the PSP may have charged the card. A retry with a new key is a new charge. Use one key per logical payment.",
    },
    {
      title: 'Floating-point money',
      wrong: `price, tax := 0.1, 0.2
total := price + tax // float64: 0.30000000000000004`,
      right: `price, tax := int64(10), int64(20)
total := price + tax // 30 cents, exact; format as 0.30 only for display`,
      explanation: "Binary floating point cannot represent most decimal fractions exactly, so sums drift and comparisons fail. Use integer minor units (or a decimal type) plus an explicit currency.",
    },
    {
      title: 'Updating balances in place',
      explanation: "`UPDATE accounts SET balance = balance - 100` loses the history, cannot be audited and drifts silently after a bug. Append balanced entries and derive (or cache) balances from them; fix mistakes with reversing entries.",
    },
    {
      title: 'Processing webhooks without dedup or state checks',
      explanation: "Providers retry webhooks and do not guarantee order. Store each event id once (primary key), and apply a transition only if it is legal from the current state, so a late `payment.processing` cannot overwrite `succeeded`.",
    },
  ],
  bestPractices: [
    "Require an idempotency key for every money-moving request and pass your own id as the PSP's key.",
    "Model payments as explicit state machines; treat timeouts as unknown and resolve them, never guess.",
    "Record money in an append-only double-entry ledger, in integer minor units, with the remainder rule for splits.",
    "Keep status, ledger entries and outbox events in one local transaction; publish events through an outbox.",
    "Reconcile against the PSP and the bank daily and alert on ledger invariants.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'Why money is stored in integer cents. What does this print?',
      code: `package main

import "fmt"

func main() {
	var f float64
	for i := 0; i < 10; i++ {
		f += 0.10 // ten payments of $0.10 as float64 dollars
	}
	fmt.Println(f == 1.0, f)

	var c int64
	for i := 0; i < 10; i++ {
		c += 10 // the same payments in integer cents
	}
	fmt.Println(c == 100, c)

	amount := int64(2599)
	fee := amount * 3 / 100
	fmt.Println(fee, amount-fee, amount*97/100)
}`,
      answer: `false 0.9999999999999999
true 100
77 2522 2521`,
      explanation: "0.10 has no exact binary representation, so ten additions give 0.9999999999999999 and the equality fails. Integer cents are exact. And splitting 2,599 cents: the fee is 77 (3% rounded down); the merchant must get the remainder 2,522, because computing 97% separately gives 2,521 and the transaction no longer sums to zero.",
    },
    {
      kind: 'mcq',
      prompt: 'Your call to the PSP to charge $50 times out after 10 seconds. What should the payment service do?',
      options: [
        'Mark the payment failed and tell the buyer to try again',
        'Immediately charge again with a new idempotency key',
        'Treat the outcome as unknown: retry with the same idempotency key or query the PSP, and otherwise keep the payment pending until a webhook or reconciliation resolves it',
        'Mark the payment succeeded, because most charges succeed',
      ],
      answer: 2,
      explanation: "The charge may or may not have happened. Only the same key makes a retry safe, and a pending state with a resolution path (status query, webhook, reconciliation) avoids both double charges and lost payments.",
    },
    {
      kind: 'mcq',
      prompt: 'What does the double-entry rule (every transaction\'s entries sum to zero) buy you?',
      options: [
        'Faster writes than a single balance column',
        'An invariant that is cheap to check: the sum of all balances is always zero, so many recording bugs become visible immediately, and every movement shows where money came from and went',
        'It makes reconciliation with the PSP unnecessary',
        'It removes the need for idempotency keys',
      ],
      answer: 1,
      explanation: "Double entry does not prevent duplicates or replace reconciliation, but it makes the books self-checking and fully traceable, which is why accounting has used it for centuries.",
    },
    {
      kind: 'findbug',
      prompt: 'This function records a payment with a 3% fee. For some amounts the ledger rejects it as unbalanced. Which line is the bug?',
      code: `// settle records a card payment with a 3% fee.
func settle(amount int64) []Entry {
	fee := amount * 3 / 100
	return []Entry{
		{"psp_receivable", amount},
		{"fee_revenue", -fee},
		{"merchant_payable", -amount * 97 / 100},
	}
}`,
      bugLines: [7],
      explanation: "The fee and the merchant's share are rounded independently, so for 2,599 cents the parts are 77 and 2,521, which sum to 2,598: one cent disappears. Compute one part and give the other the remainder: `-(amount - fee)`.",
    },
  ],
  exercises: [
    {
      id: 'b8-payments-ledger',
      title: 'An idempotent double-entry ledger',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement `Post(key, entries)` for a double-entry ledger, in this order of checks:",
        "1. If `key` was already applied with **identical** entries, it is a retry: return `(false, nil)` and change nothing.\n2. If `key` was already applied with **different** entries: return `(false, ErrKeyReused)`.\n3. Fewer than two entries: `(false, ErrTooFew)`.\n4. Entries that do not sum to zero: `(false, ErrUnbalanced)`.\n5. Otherwise apply **all** entries to the balances, remember the key with a copy of the entries, and return `(true, nil)`.",
        "A rejected transaction must not change any balance and must **not** use up its key, so a corrected request with the same key can still be applied. The starter applies everything blindly, like a ledger with no rules.",
      ),
      starter: `package main

import (
	"errors"
	"fmt"
	"slices"
)

type Entry struct {
	Account string
	Amount  int64 // minor units: + debit, - credit
}

var (
	ErrTooFew     = errors.New("a transaction needs at least two entries")
	ErrUnbalanced = errors.New("entries do not sum to zero")
	ErrKeyReused  = errors.New("idempotency key reused with different entries")
)

type Ledger struct {
	applied  map[string][]Entry // idempotency key -> entries applied
	balances map[string]int64
}

func NewLedger() *Ledger {
	return &Ledger{applied: map[string][]Entry{}, balances: map[string]int64{}}
}

// Post applies a transaction atomically (all entries or none).
//   - same key, identical entries again: (false, nil), nothing changes (a retry)
//   - same key, different entries:       (false, ErrKeyReused)
//   - fewer than two entries:            (false, ErrTooFew)
//   - entries not summing to zero:       (false, ErrUnbalanced)
//   - otherwise:                         (true, nil), balances updated
//
// A rejected transaction does not use up its key.
func (l *Ledger) Post(key string, entries []Entry) (bool, error) {
	// TODO: check the key first, then validate, then apply.
	_ = slices.Equal[[]Entry]
	for _, e := range entries {
		l.balances[e.Account] += e.Amount
	}
	return true, nil
}

func (l *Ledger) Balance(account string) int64 { return l.balances[account] }

func main() {
	l := NewLedger()
	tx := []Entry{{"cash", 500}, {"revenue", -500}}
	fmt.Println(l.Post("k1", tx))
	fmt.Println(l.Post("k1", tx))
	fmt.Println(l.Balance("cash"), l.Balance("revenue"))
}`,
      solution: `package main

import (
	"errors"
	"fmt"
	"slices"
)

type Entry struct {
	Account string
	Amount  int64 // minor units: + debit, - credit
}

var (
	ErrTooFew     = errors.New("a transaction needs at least two entries")
	ErrUnbalanced = errors.New("entries do not sum to zero")
	ErrKeyReused  = errors.New("idempotency key reused with different entries")
)

type Ledger struct {
	applied  map[string][]Entry // idempotency key -> entries applied
	balances map[string]int64
}

func NewLedger() *Ledger {
	return &Ledger{applied: map[string][]Entry{}, balances: map[string]int64{}}
}

// Post applies a transaction atomically (all entries or none).
//   - same key, identical entries again: (false, nil), nothing changes (a retry)
//   - same key, different entries:       (false, ErrKeyReused)
//   - fewer than two entries:            (false, ErrTooFew)
//   - entries not summing to zero:       (false, ErrUnbalanced)
//   - otherwise:                         (true, nil), balances updated
//
// A rejected transaction does not use up its key.
func (l *Ledger) Post(key string, entries []Entry) (bool, error) {
	if prev, ok := l.applied[key]; ok {
		if slices.Equal(prev, entries) {
			return false, nil
		}
		return false, ErrKeyReused
	}
	if len(entries) < 2 {
		return false, ErrTooFew
	}
	var sum int64
	for _, e := range entries {
		sum += e.Amount
	}
	if sum != 0 {
		return false, ErrUnbalanced
	}
	for _, e := range entries {
		l.balances[e.Account] += e.Amount
	}
	l.applied[key] = slices.Clone(entries)
	return true, nil
}

func (l *Ledger) Balance(account string) int64 { return l.balances[account] }

func main() {
	l := NewLedger()
	tx := []Entry{{"cash", 500}, {"revenue", -500}}
	fmt.Println(l.Post("k1", tx))
	fmt.Println(l.Post("k1", tx))
	fmt.Println(l.Balance("cash"), l.Balance("revenue"))
}`,
      hints: [
        "Look up the key first: `if prev, ok := l.applied[key]; ok { … }` and compare with `slices.Equal(prev, entries)` (Entry is a comparable struct).",
        "Validate completely before touching `l.balances`, so a rejection leaves no partial effect.",
        "Store `slices.Clone(entries)` so a caller that later modifies its slice cannot change your record.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"errors"
	"testing"
)

func sale(amount, fee int64) []Entry {
	return []Entry{
		{"psp_receivable", amount},
		{"fee_revenue", -fee},
		{"merchant_payable", -(amount - fee)},
	}
}

func TestBalancedPost(t *testing.T) {
	l := NewLedger()
	ok, err := l.Post("pi_1", sale(10000, 300))
	if !ok || err != nil {
		t.Fatalf("Post(pi_1) = %v, %v; want true, nil", ok, err)
	}
	if b := l.Balance("merchant_payable"); b != -9700 {
		t.Fatalf("merchant_payable = %d, want -9700", b)
	}
}

func TestRetryIsNoOp(t *testing.T) {
	l := NewLedger()
	l.Post("pi_1", sale(10000, 300))
	ok, err := l.Post("pi_1", sale(10000, 300))
	if ok || err != nil {
		t.Fatalf("retry with same key and entries = %v, %v; want false, nil", ok, err)
	}
	if b := l.Balance("psp_receivable"); b != 10000 {
		t.Fatalf("psp_receivable = %d after a retry, want 10000 (applied once)", b)
	}
}

func TestKeyReuse(t *testing.T) {
	l := NewLedger()
	l.Post("pi_1", sale(10000, 300))
	ok, err := l.Post("pi_1", sale(5000, 150))
	if ok || !errors.Is(err, ErrKeyReused) {
		t.Fatalf("same key, different entries = %v, %v; want false, ErrKeyReused", ok, err)
	}
	if b := l.Balance("psp_receivable"); b != 10000 {
		t.Fatalf("psp_receivable = %d, want 10000 (second tx must not apply)", b)
	}
}

func TestRejected(t *testing.T) {
	l := NewLedger()
	if ok, err := l.Post("bad", []Entry{{"cash", 100}, {"revenue", -99}}); ok || !errors.Is(err, ErrUnbalanced) {
		t.Fatalf("unbalanced = %v, %v; want false, ErrUnbalanced", ok, err)
	}
	if ok, err := l.Post("one", []Entry{{"cash", 0}}); ok || !errors.Is(err, ErrTooFew) {
		t.Fatalf("single entry = %v, %v; want false, ErrTooFew", ok, err)
	}
	if l.Balance("cash") != 0 || l.Balance("revenue") != 0 {
		t.Fatalf("a rejected transaction changed balances: cash=%d revenue=%d", l.Balance("cash"), l.Balance("revenue"))
	}
	// A rejected transaction must not burn its key: the corrected one applies.
	if ok, err := l.Post("bad", []Entry{{"cash", 100}, {"revenue", -100}}); !ok || err != nil {
		t.Fatalf("corrected tx with the same key = %v, %v; want true, nil", ok, err)
	}
}` },
      expectedOutputDescription: 'Balanced transactions apply once; retries are no-ops; key reuse, single entries and unbalanced transactions are rejected without side effects.',
    },
  ],
  realWorld: md(
    "- Stripe's API makes idempotency keys a first-class feature: keys are stored with the first response, a repeat returns that response, and reusing a key with different parameters is an error ([idempotent requests](https://docs.stripe.com/api/idempotent_requests)). Its engineering blog explains the reasoning and the client-side retry pattern ([Designing robust and predictable APIs with idempotency](https://stripe.com/blog/idempotency)). Its [webhooks guide](https://docs.stripe.com/webhooks) describes signature verification, retries and duplicate events, which are exactly the cases this design handles.\n- AWS's Builders' Library article [Making retries safe with idempotent APIs](https://aws.amazon.com/builders-library/making-retries-safe-with-idempotent-APIs/) covers the same pattern from the provider side, including the semantics of a repeated request with different parameters.\n- Modern Treasury's [Accounting for developers](https://www.moderntreasury.com/journal/accounting-for-developers-part-i) series introduces double-entry accounting for engineers building ledgers; Martin Fowler's [Accounting Entry](https://martinfowler.com/eaaDev/AccountingEntry.html) pattern describes immutable entries as the basis of account balances.\n- Airbnb's engineering blog has also written about this problem (\"Avoiding Double Payments in a Distributed Payments System\", 2019). Across these write-ups the recurring themes are idempotency keys, explicit states and treating unknown outcomes as unknown; the details of any one company's implementation are its own.",
  ),
  goConnection: {
    lessons: ['l2-sentinel-errors', 'l2-errors-is-as', 'l5-transactions', 'l5-outbox', 'l3-http-client-production', 'l7-communication-resilience'],
    note: md(
      "The ledger rules are plain Go: integer types for money, sentinel errors (`ErrUnbalanced`, `ErrKeyReused`) checked with `errors.Is`, and validation before mutation. In a service, `Post` becomes one `database/sql` transaction (`l5-transactions`) that inserts the transaction row (with a `UNIQUE` reference), its entries and an outbox row (`l5-outbox`). The PSP client is a production HTTP client with timeouts via `context.WithTimeout`, retries that reuse the idempotency key, and a circuit breaker (`l3-http-client-production`, `l7-communication-resilience`).",
    ),
  },
  summary: [
    'Payments need an exactly-once effect: idempotency keys on every money-moving call, dedup of events, explicit state machines.',
    'A timeout from the PSP is an unknown outcome: retry with the same key, query, or stay pending; never charge with a new key.',
    'Record money in an append-only double-entry ledger in integer minor units; entries sum to zero and splits use the remainder.',
    'Keep status, ledger and outbox in one local transaction; webhooks are verified, deduplicated and applied only as legal transitions.',
    'Reconciliation against the PSP and the bank is the safety net that catches everything else.',
  ],
  furtherReading: [
    { title: 'Stripe: Idempotent requests', url: 'https://docs.stripe.com/api/idempotent_requests', kind: 'official' },
    { title: 'Stripe: Designing robust and predictable APIs with idempotency', url: 'https://stripe.com/blog/idempotency', kind: 'blog' },
    { title: 'Stripe: Webhooks', url: 'https://docs.stripe.com/webhooks', kind: 'official' },
    { title: 'IETF draft: The Idempotency-Key HTTP header field', url: 'https://datatracker.ietf.org/doc/draft-ietf-httpapi-idempotency-key-header/', kind: 'spec' },
    { title: 'AWS Builders’ Library: Making retries safe with idempotent APIs', url: 'https://aws.amazon.com/builders-library/making-retries-safe-with-idempotent-APIs/', kind: 'blog' },
    { title: 'Modern Treasury: Accounting for developers, part I', url: 'https://www.moderntreasury.com/journal/accounting-for-developers-part-i', kind: 'blog' },
    { title: 'Martin Fowler: Accounting Entry', url: 'https://martinfowler.com/eaaDev/AccountingEntry.html', kind: 'blog' },
  ],
  thinking: {
    model: 'Money never moves by editing a number; it moves by appending balanced entries that sum to zero, each tied to a key that makes repeating it harmless. Assume every call can end in an unknown outcome, and let reconciliation catch what the code misses.',
    questions: [
      'What is the idempotency key for this operation, and is it stored atomically with the result?',
      'If the provider call timed out, did the charge happen, and how do we find out?',
      'Which state transitions are legal, and what does a late or duplicate webhook do?',
      'Does every ledger transaction balance to zero, in integer minor units?',
      'How does reconciliation catch a mismatch with the provider or the bank, and who acts on it?',
    ],
    approach: [
      'Draw the payment state machine first, with every legal transition.',
      'Give each operation an idempotency key and store key, outcome and state change in one transaction.',
      'Retry provider calls with the same key; after a timeout mark the payment unknown and query it, never charge again blindly.',
      'Record money movement as balanced, append-only ledger entries and derive balances from them.',
      'Verify webhook signatures, dedup them, and apply one only if it is a legal transition from the current state.',
      'Reconcile daily against provider and bank reports and alert on every difference.',
    ],
    rulesOfThumb: [
      'Integer minor units plus a currency code; never floating point for money.',
      'A timeout means unknown, not failed.',
      'Never update a balance in place; append and derive, so history explains every number.',
      'When two systems disagree about money, trust neither until reconciliation explains the gap.',
    ],
    misconceptions: [
      {
        myth: 'A reliable enough network or queue gives exactly-once payments.',
        reality: 'No network delivers exactly once; the property you can build is an exactly-once effect from retries plus idempotency keys and dedup.',
      },
      {
        myth: 'Correct code makes reconciliation unnecessary.',
        reality: 'Providers, banks, manual refunds and partial outages create differences no code path sees; reconciliation is the net that finds them.',
      },
    ],
    models: ['assume-it-happens-twice', 'invariants-first', 'what-if-it-fails'],
  },
}
