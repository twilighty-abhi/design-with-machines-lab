import type { SceneEntity, SceneLink, SceneTag, Story } from '../../types/story.ts'

// --- scene helpers (local to this story) -----------------------------------
// A grocery delivery app. Placing an order touches three Go services, each with its own
// database: Inventory (reserve stock), Payments (charge the card), Delivery (book a rider).
type Svc = 'inv' | 'pay' | 'dlv'
const X: Record<Svc, number> = { inv: -10, pay: 0, dlv: 10 }
const NAME: Record<Svc, string> = { inv: 'Inventory', pay: 'Payments', dlv: 'Delivery' }
const DB: Record<Svc, string> = { inv: 'stock db', pay: 'payments db', dlv: 'riders db' }
const svc = (s: Svc, tags: SceneTag[] = [], extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'service', x: X[s], y: 0, label: NAME[s], sub: 'Go service', go: 'http.Server', load: 0.35, tags, ...extra,
})
const db = (s: Svc, extra: Partial<SceneEntity> = {}): SceneEntity => ({ kind: 'db', x: X[s], y: 8, label: DB[s], ...extra })
const customer = (): SceneEntity => ({ kind: 'phone', x: 0, y: -23, label: 'Customer', sub: 'order #81' })
const order = (tags: SceneTag[] = [], extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'service', x: 0, y: -15, label: 'Order service', sub: 'Go service', go: 'http.Server', load: 0.4, tags, ...extra,
})
type SvcOpts = { tags?: SceneTag[]; extra?: Partial<SceneEntity>; db?: Partial<SceneEntity> }
const world = (o: { order?: SceneTag[]; orderX?: Partial<SceneEntity> } = {}, inv: SvcOpts = {}, pay: SvcOpts = {}, dlv: SvcOpts = {}): Record<string, SceneEntity> => ({
  user: customer(),
  order: order(o.order, o.orderX),
  inv: svc('inv', inv.tags, inv.extra),
  pay: svc('pay', pay.tags, pay.extra),
  dlv: svc('dlv', dlv.tags, dlv.extra),
  invDb: db('inv', inv.db),
  payDb: db('pay', pay.db),
  dlvDb: db('dlv', dlv.db),
})
const calls = (extra: Record<string, Partial<SceneLink>> = {}): Record<string, SceneLink> => ({
  uo: { from: 'user', to: 'order' },
  oi: { from: 'order', to: 'inv', ...extra.oi },
  op: { from: 'order', to: 'pay', ...extra.op },
  od: { from: 'order', to: 'dlv', ...extra.od },
  ii: { from: 'inv', to: 'invDb' },
  pp: { from: 'pay', to: 'payDb' },
  dd: { from: 'dlv', to: 'dlvDb' },
})
const bus = (extra: Partial<SceneEntity> = {}): SceneEntity => ({ kind: 'topic', x: 0, y: -9, label: 'Event bus', sub: 'order events', ...extra })
const busLinks = (): Record<string, SceneLink> => ({
  ob: { from: 'order', to: 'bus' },
  bi: { from: 'bus', to: 'inv', via: [[-10, -9]] },
  bp: { from: 'bus', to: 'pay' },
  bd: { from: 'bus', to: 'dlv', via: [[10, -9]] },
  ii: { from: 'inv', to: 'invDb' },
  pp: { from: 'pay', to: 'payDb' },
  dd: { from: 'dlv', to: 'dlvDb' },
  uo: { from: 'user', to: 'order' },
})
const orderDb = (tags: SceneTag[] = []): SceneEntity => ({ kind: 'db', x: -8, y: -15, label: 'orders db', sub: 'orders + outbox', tags })

export const story: Story = {
  id: 'sagas',
  part: 'architecture',
  title: 'Sagas & Distributed Transactions',
  summary: 'One business action across services: steps with compensations, and an outbox so events are never lost.',
  minutes: 12,
  level: 'advanced',
  metrics: [
    { id: 'halfDone', label: 'Half-finished orders', unit: 'count', good: 'low' },
    { id: 'lost', label: 'Lost events', unit: 'count', good: 'low' },
    { id: 'dup', label: 'Double charges', unit: 'count', good: 'low' },
    { id: 'p95', label: 'Checkout p95', unit: 'ms', good: 'low' },
  ],
  legend: ['req', 'res', 'write', { kind: 'msg', label: 'event' }, { kind: 'retry', label: 'retry / compensation' }, 'fail'],
  goals: [
    { text: 'Why one COMMIT cannot span services', step: 0 },
    { text: 'Two-phase commit, and why it blocks', step: 2 },
    { text: 'Sagas: local steps with compensating actions', step: 3 },
    { text: 'Orchestration versus choreography', step: 5 },
    { text: 'The transactional outbox', step: 7 },
    { text: 'Resuming a saga after a crash', step: 8 },
    { text: 'Idempotency keys, unknown outcomes and failing undos', step: 9 },
  ],
  steps: [
    {
      short: 'Half an order',
      chapter: 'problem',
      title: 'Three services, three databases',
      body: [
        'Placing an order means three changes: Inventory reserves the groceries, Payments charges the card, Delivery books a rider. Each Go service owns its own database, as it should.',
        'Tonight it rains and there are no riders. The stock is reserved and the card is charged, but no one will deliver. Nothing undoes the first two, because `BEGIN … COMMIT` only works inside *one* database.',
      ],
      callout: { kind: 'warn', text: 'Across services there is no built-in "roll back everything". If you need it, you build it.' },
      metrics: { halfDone: 14, lost: 0, dup: 0, p95: 420 },
      scene: {
        entities: world(
          {},
          { db: { tags: [{ text: 'reserved', tone: 'amber' }] } },
          { db: { tags: [{ text: 'charged ₹1,240', tone: 'amber' }] } },
          { tags: [{ text: 'no riders', tone: 'red', icon: 'alert' }], extra: { state: 'hot' } },
        ),
        links: calls({ od: { fail: 1 } }),
        flows: [
          { route: ['uo', 'oi', 'ii'], kind: 'write', rate: 0.6 },
          { route: ['uo', 'op', 'pp'], kind: 'write', rate: 0.6 },
          { route: ['uo', 'od'], kind: 'fail', rate: 0.6 },
        ],
      },
    },
    {
      short: '2PC',
      chapter: 'technique',
      title: 'Two-phase commit',
      body: [
        'The textbook answer is **two-phase commit (2PC)**. A coordinator asks every participant to *prepare*: do the work, write it durably, hold the locks and vote yes or no. Only if every vote is yes does it tell them all to *commit*; otherwise everyone rolls back.',
        'Here Delivery votes no, so nothing is reserved or charged. Atomic across three databases.',
      ],
      callout: { kind: 'tip', text: '2PC lives inside some distributed databases and in XA transactions. Every participant must support "prepare", and most HTTP APIs, card networks included, do not.' },
      changes: ['+ Order service as coordinator', '+ Phase 1: prepare and vote', '~ Votes yes · yes · no → roll back all'],
      metrics: { halfDone: 0, lost: 0, dup: 0, p95: 900 },
      scene: {
        entities: world(
          { order: [{ text: 'coordinator', tone: 'violet', icon: 'flag' }] },
          { tags: [{ text: 'prepared · yes', tone: 'green', icon: 'check' }] },
          { tags: [{ text: 'prepared · yes', tone: 'green', icon: 'check' }] },
          { tags: [{ text: 'vote: no', tone: 'red', icon: 'ban' }] },
        ),
        links: calls(),
        flows: [{ route: ['op'], rate: 0.8, back: true }, { route: ['oi'], rate: 0.8, back: true }, { route: ['od'], rate: 0.8, back: true }],
      },
    },
    {
      short: 'Blocked',
      chapter: 'problem',
      title: 'When the coordinator dies',
      body: [
        'All three vote yes, and the coordinator crashes before sending the decision. The participants have promised to commit if told to, so they cannot roll back on their own, and they cannot commit either. They wait, **holding their locks**, until the coordinator returns.',
        'Every other order touching those rows queues up behind them. 2PC is a **blocking** protocol: one dead coordinator freezes everyone. Across services and the public internet that is rarely acceptable.',
      ],
      predict: {
        question: 'All three participants voted yes, then the coordinator crashed before announcing the decision. What can a participant safely do on its own?',
        hint: 'It promised to commit if told to. Could the decision have been "commit"? Could it have been "abort"?',
      },
      callout: { kind: 'warn', text: 'Prepared-but-undecided transactions are called *in doubt*. Operators sometimes have to resolve them by hand.' },
      changes: ['− Coordinator crashed after the votes', '~ Participants wait, holding locks', '~ Other orders queue behind them'],
      metrics: { halfDone: 0, lost: 0, dup: 0, p95: 'blocked' },
      scene: {
        entities: world(
          { orderX: { state: 'down' }, order: [{ text: 'crashed', tone: 'red', icon: 'alert' }] },
          { tags: [{ text: 'in doubt · locked', tone: 'amber', icon: 'lock' }], extra: { state: 'slow' } },
          { tags: [{ text: 'in doubt · locked', tone: 'amber', icon: 'lock' }], extra: { state: 'slow' } },
          { tags: [{ text: 'in doubt · locked', tone: 'amber', icon: 'lock' }], extra: { state: 'slow' } },
        ),
        links: calls({ oi: { style: 'off' }, op: { style: 'off' }, od: { style: 'off' } }),
        flows: [{ route: ['uo'], kind: 'fail', rate: 0.8 }],
      },
    },
    {
      short: 'Saga',
      chapter: 'solution',
      title: 'A saga: commit each step, undo on failure',
      body: [
        'A **saga** splits the action into local transactions, each committed straight away in its own service, and gives every step a **compensating action**: reserve stock ↔ release stock, charge card ↔ refund.',
        'When booking a rider fails, the saga runs the compensations for the steps that succeeded, in reverse: refund, then release. No locks are held across services, so nothing blocks.',
      ],
      predict: {
        question: 'Stock is reserved and the card is charged, then booking a rider fails. Which actions run next, and in what order?',
        hint: 'Only steps that succeeded need undoing.',
      },
      callout: { kind: 'insight', text: 'A saga trades isolation for availability. For a while the system is visibly in between: stock reserved, card charged, rider not yet booked.' },
      changes: ['− Two-phase commit', '+ Each step commits locally', '+ Compensations: refund, release stock'],
      metrics: { halfDone: 0, lost: 0, dup: 0, p95: 450 },
      scene: {
        entities: world(
          { order: [{ text: 'order #81 cancelled', tone: 'gray' }] },
          { tags: [{ text: 'reserved → released', tone: 'blue', icon: 'undo' }] },
          { tags: [{ text: 'charged → refunded', tone: 'blue', icon: 'undo' }] },
          { tags: [{ text: 'no riders', tone: 'red', icon: 'alert' }] },
        ),
        links: calls(),
        flows: [
          { route: ['od'], kind: 'fail', rate: 0.5 },
          { route: ['op', 'pp'], kind: 'retry', rate: 0.6 },
          { route: ['oi', 'ii'], kind: 'retry', rate: 0.6 },
        ],
      },
    },
    {
      short: 'Orchestration',
      chapter: 'technique',
      title: 'Orchestration: one service runs the saga',
      body: [
        'In **orchestration**, the Order service is in charge. It stores the saga\'s state ("#81: stock ✓, payment ✓, rider pending") in its own database, calls each step in turn and decides when to compensate.',
        'The whole flow lives in one place, so it is easy to read, test and monitor. The price is a central component that knows about every participant.',
      ],
      callout: { kind: 'tip', text: 'Workflow engines such as Temporal and AWS Step Functions exist for this: durable, resumable sagas with retries and timers built in. Temporal\'s SDKs include Go.' },
      changes: ['+ Saga state stored by the Order service', '~ Steps run one at a time, in order'],
      metrics: { halfDone: 0, lost: 0, dup: 0, p95: 450 },
      scene: {
        entities: world(
          { order: [{ text: 'orchestrator', tone: 'violet', icon: 'flag' }, { text: '#81: stock ✓ pay ✓', tone: 'green', icon: 'list' }] },
          { tags: [{ text: 'step 1 ✓', tone: 'green', icon: 'check' }] },
          { tags: [{ text: 'step 2 ✓', tone: 'green', icon: 'check' }] },
          { tags: [{ text: 'step 3 …', tone: 'amber', icon: 'hourglass' }] },
        ),
        links: calls(),
        flows: [{ route: ['uo', ['oi', 'op', 'od']], pick: 'rr', rate: 1, back: true }],
      },
      go: {
        code: `type Step struct {
	Name       string
	Do         func(ctx context.Context, o *Order) error
	Compensate func(ctx context.Context, o *Order) error
}

func RunSaga(ctx context.Context, o *Order, steps []Step) error {
	for i, s := range steps {
		err := s.Do(ctx, o)
		if err == nil {
			continue
		}
		for j := i - 1; j >= 0; j-- { // undo in reverse order
			if cerr := steps[j].Compensate(ctx, o); cerr != nil {
				return errors.Join(err, fmt.Errorf("compensate %s: %w", steps[j].Name, cerr))
			}
		}
		return fmt.Errorf("step %s: %w", s.Name, err)
	}
	return nil
}`,
        caption: 'The shape of an orchestrator. A real one also saves progress after every step so it can resume after a crash, and keeps retrying a failed compensation instead of giving up.',
        lesson: 'b4-dist-sagas-idempotency',
      },
    },
    {
      short: 'Choreography',
      chapter: 'technique',
      title: 'Choreography: services react to events',
      body: [
        'In **choreography** there is no conductor. Order publishes `OrderPlaced`; Inventory reacts and publishes `StockReserved`; Payments reacts and publishes `PaymentCaptured`; Delivery books a rider. A failure event, such as `RiderUnavailable`, makes the earlier services compensate themselves.',
        'Services stay loosely coupled and new listeners can join freely. But the flow exists only as a chain of reactions spread across codebases, which gets hard to follow and debug as steps are added.',
      ],
      callout: { kind: 'tip', text: 'Choreography suits short sagas with two or three steps. Past that, most teams find an orchestrator easier to reason about.' },
      changes: ['+ Event bus', '− Direct calls from the Order service', '~ Each service reacts to the previous event'],
      metrics: { halfDone: 0, lost: 0, dup: 0, p95: 400 },
      scene: {
        entities: {
          ...world(
            { order: [{ text: '→ OrderPlaced', tone: 'blue', icon: 'mail' }] },
            { tags: [{ text: '→ StockReserved', tone: 'blue', icon: 'mail' }] },
            { tags: [{ text: '→ PaymentCaptured', tone: 'blue', icon: 'mail' }] },
            { tags: [{ text: '→ RiderBooked', tone: 'blue', icon: 'mail' }] },
          ),
          bus: bus({ state: 'new' }),
        },
        links: busLinks(),
        flows: [
          { route: ['ob', ['bi', 'bp', 'bd']], pick: 'rr', kind: 'msg', rate: 1.2 },
          { route: ['ii'], kind: 'write', rate: 0.4 },
          { route: ['pp'], kind: 'write', rate: 0.4 },
          { route: ['dd'], kind: 'write', rate: 0.4 },
        ],
      },
    },
    {
      short: 'Lost event',
      chapter: 'problem',
      title: 'Save, then publish, then crash',
      body: [
        'Payments commits "charged" to its database, then publishes `PaymentCaptured`. One night the process is killed between the two lines. The charge is saved; the event never leaves. Delivery never hears about the order, and the customer waits forever.',
        'Swapping the order is no better: publish first, then the database write fails, and Delivery dispatches a rider for an order that was never paid. Writing to two systems without a shared transaction is the **dual-write problem**.',
      ],
      callout: { kind: 'warn', text: 'Any code that does "update the database, then send a message" has this bug. It only needs bad timing once.' },
      changes: ['− Payments crashed between commit and publish', '~ Charge saved, event lost', '~ Order #81 stuck'],
      metrics: { halfDone: 3, lost: 3, dup: 0, p95: 400 },
      scene: {
        entities: {
          ...world(
            {},
            {},
            { tags: [{ text: 'crashed after commit', tone: 'red', icon: 'alert' }], extra: { state: 'down' }, db: { tags: [{ text: 'charged ✓', tone: 'green' }] } },
            { tags: [{ text: 'never heard', tone: 'gray', icon: 'hourglass' }], extra: { state: 'off' } },
          ),
          bus: bus(),
        },
        links: { ...busLinks(), pb: { from: 'pay', to: 'bus', fail: 1 } },
        flows: [
          { route: ['pp'], kind: 'write', rate: 0.6 },
          { route: ['pb'], kind: 'msg', rate: 0.6 },
        ],
      },
    },
    {
      short: 'Outbox',
      chapter: 'solution',
      title: 'The transactional outbox',
      body: [
        'Write the event into an **outbox** table in the *same* local transaction as the business change. Both commit, or neither does. A separate relay goroutine reads unsent outbox rows, publishes them and marks them sent.',
        'If the relay crashes after publishing but before marking, it publishes again on restart. So delivery is **at least once**, and every consumer must tolerate duplicates, for example by recording the event ids it has processed.',
      ],
      callout: { kind: 'tip', text: 'Instead of polling, **change data capture** tools (Debezium is a well-known one) can read new outbox rows straight from the database\'s write-ahead log.' },
      changes: ['+ outbox table, same transaction', '+ Relay goroutine publishes unsent rows', '~ Lost events 3 → 0'],
      metrics: { halfDone: 0, lost: 0, dup: 0, p95: 410 },
      scene: {
        entities: {
          user: customer(),
          order: order([{ text: 'one transaction', tone: 'green', icon: 'check' }]),
          odb: orderDb([{ text: 'outbox: 3 unsent', tone: 'blue', icon: 'list' }]),
          relay: { kind: 'goroutine', x: 8, y: -15, label: 'Outbox relay', sub: 'polls every 200 ms', go: 'time.Ticker', state: 'new' },
          bus: bus(),
          inv: svc('inv'),
          pay: svc('pay'),
          dlv: svc('dlv'),
        },
        links: {
          uo: { from: 'user', to: 'order' },
          oo: { from: 'order', to: 'odb' },
          rr: { from: 'odb', to: 'relay', via: [[-8, -18.5], [8, -18.5]] },
          rb: { from: 'relay', to: 'bus', via: [[8, -9]] },
          bi: { from: 'bus', to: 'inv', via: [[-10, -9]] },
          bp: { from: 'bus', to: 'pay' },
          bd: { from: 'bus', to: 'dlv', via: [[10, -9]] },
        },
        flows: [
          { route: ['uo', 'oo'], kind: 'write', rate: 0.8 },
          { route: ['rr', 'rb', ['bi', 'bp', 'bd']], pick: 'rr', kind: 'msg', rate: 1 },
        ],
      },
      go: {
        code: `tx, err := db.BeginTx(ctx, nil)
if err != nil {
	return err
}
defer tx.Rollback()

if _, err := tx.ExecContext(ctx,
	\`UPDATE orders SET status = 'placed' WHERE id = $1\`, o.ID); err != nil {
	return err
}
payload, err := json.Marshal(OrderPlaced{OrderID: o.ID, Total: o.Total})
if err != nil {
	return err
}
if _, err := tx.ExecContext(ctx,
	\`INSERT INTO outbox (topic, payload) VALUES ('orders', $1)\`, payload); err != nil {
	return err
}
return tx.Commit() // the order and its event, together or not at all`,
        caption: 'Two statements, one `*sql.Tx`. The relay (a goroutine with a ticker) is the only code that talks to the broker.',
        lesson: 'l5-outbox',
      },
    },
    {
      short: 'Resume',
      chapter: 'case',
      title: 'Case: the orchestrator restarts mid-saga',
      body: [
        'The Order service is redeployed while order #81 is halfway: stock reserved, card charged, rider not yet booked. Everything in memory is gone. But the orchestrator writes a **saga log** row after every step ("#81: step 2 done"), so the new process scans for unfinished sagas on start and resumes #81 at step 3.',
        'There is a gap: it can crash *after* a step succeeded but *before* recording it. On resume it repeats that step, so every step must be idempotent, keyed by saga id plus step. A periodic sweeper also picks up sagas stuck in one state for too long, every step has a deadline, and a dashboard of stuck and compensating sagas tells on-call where to look.',
      ],
      callout: { kind: 'insight', text: 'Persist, then proceed. The saga log, not the running process, is the truth about where each saga stands.' },
      predict: {
        question: 'The orchestrator charged the card, then crashed before writing "step 2 done". What does it do after restarting, and what could go wrong?',
        hint: 'Read the saga log the way the new process does.',
      },
      changes: ['− Order service restarted mid-saga', '+ Saga log row after every step', '~ Resumes #81 at step 3', '+ Sweeper for stuck sagas'],
      metrics: { halfDone: 1, lost: 0, dup: 0, p95: 450 },
      scene: {
        entities: {
          ...world(
            { order: [{ text: 'restarted · resuming', tone: 'amber', icon: 'replay' }], orderX: { state: 'new' } },
            { tags: [{ text: 'step 1 ✓', tone: 'green', icon: 'check' }] },
            { tags: [{ text: 'step 2 ✓', tone: 'green', icon: 'check' }] },
            { tags: [{ text: 'step 3 · resumed', tone: 'amber', icon: 'hourglass' }] },
          ),
          odb: orderDb([{ text: 'saga #81: step 2 done', tone: 'blue', icon: 'list' }]),
        },
        links: { ...calls(), oo: { from: 'order', to: 'odb', label: 'saga log' } },
        flows: [
          { route: ['oo'], kind: 'req', rate: 0.6, back: true },
          { route: ['od', 'dd'], kind: 'write', rate: 0.6 },
        ],
      },
    },
    {
      short: 'Retry safely',
      chapter: 'case',
      title: 'Case: a timeout means "unknown"',
      body: [
        'The orchestrator calls the card provider to charge ₹1,240 and gets a timeout. Did the charge happen? It cannot know: the request may have died on the way there, or the reply on the way back. Every remote step has three outcomes: *succeeded*, *failed* and **unknown**.',
        'Refunding blindly could undo a charge that never happened; giving up could leave a real one. First find out: query the provider for the key\'s status, or simply retry. So steps must be safe to repeat. The orchestrator sends an **idempotency key** derived from the order and step, such as `order-81-charge`. On retry, the provider sees the key, does not charge again and returns the original result. Sagas are at-least-once by nature; idempotency makes that harmless.',
      ],
      callout: { kind: 'tip', text: 'Many payment APIs accept an `Idempotency-Key` header. For your own services, store processed keys in the same transaction as the work.' },
      predict: {
        question: 'The charge call times out after 5 seconds. Should the orchestrator refund, give up, or do something else?',
        hint: 'Did the charge happen? Can the orchestrator know yet?',
      },
      changes: ['~ Charge request timed out', '+ Retry with the same idempotency key', '~ Provider returns the first charge'],
      metrics: { halfDone: 0, lost: 0, dup: 0, p95: 450 },
      scene: {
        entities: world(
          { order: [{ text: 'charge: unknown → retry', tone: 'amber', icon: 'refresh' }] },
          { tags: [{ text: 'step 1 ✓', tone: 'green', icon: 'check' }] },
          { tags: [{ text: 'key seen → same charge', tone: 'green', icon: 'key' }] },
          {},
        ),
        links: calls(),
        flows: [
          { route: ['op'], kind: 'retry', rate: 0.8, back: true },
          { route: ['pp'], kind: 'req', rate: 0.5, back: true },
        ],
      },
      go: {
        code: `req, err := http.NewRequestWithContext(ctx, http.MethodPost, chargeURL, bytes.NewReader(body))
if err != nil {
	return err
}
// The same key on every attempt of this step: at most one real charge.
req.Header.Set("Idempotency-Key", fmt.Sprintf("order-%d-charge", o.ID))
req.Header.Set("Content-Type", "application/json")

resp, err := client.Do(req)
if err != nil {
	return fmt.Errorf("charge outcome unknown, will retry: %w", err)
}
defer resp.Body.Close()`,
        caption: 'A fresh request with a fresh body on every attempt, but always the same key. A transport error is treated as "unknown", never as "failed".',
        lesson: 'b2-api-pagination-idempotency',
      },
    },
    {
      short: 'In between',
      chapter: 'tradeoff',
      title: 'No isolation, and undos that fail',
      body: [
        'Other requests can see a saga half done. Mark the order `PENDING` so the app shows "processing" and other features leave it alone (a *semantic lock*). Where you can, order the steps so the one most likely to fail runs early and the hardest to undo, the charge, runs last. Some effects cannot be undone at all, such as a "your order is on its way" text, so they go at the very end.',
        'Name the **pivot**: the step after which the saga only moves forward (here, once the rider is dispatched). Steps before it must be compensatable; steps after it must be retryable until they succeed. Concurrent sagas can also trip over each other, two orders taking the last bag of rice; guard with conditional updates (`UPDATE … SET qty = qty - 1 WHERE qty > 0`) rather than read-then-write.',
        'A compensation is a new action, not a rollback: a refund is not the same as never charging. And it must eventually succeed. If the refund API is down, keep retrying with backoff, persist that it is pending, and after a few hours move it to a queue a person works through.',
      ],
      callout: { kind: 'warn', text: 'Never design a compensation that can legitimately fail. "Refund rejected" leaves you with no way back.' },
      changes: ['+ PENDING status visible to the app', '+ Pivot: dispatch, then forward only', '~ Rider cancels after the charge', '~ Refund retried with backoff'],
      metrics: { halfDone: 1, lost: 0, dup: 0, p95: 450 },
      scene: {
        entities: world(
          { order: [{ text: '#77 PENDING', tone: 'amber', icon: 'lock' }, { text: 'refund · attempt 4', tone: 'amber', icon: 'refresh' }] },
          { tags: [{ text: 'released ✓', tone: 'blue', icon: 'undo' }] },
          { tags: [{ text: 'provider down', tone: 'red', icon: 'alert' }], extra: { state: 'slow' } },
          { tags: [{ text: 'rider cancelled', tone: 'red', icon: 'alert' }] },
        ),
        links: calls({ op: { fail: 0.6 } }),
        flows: [{ route: ['op'], kind: 'retry', rate: 0.7 }, { route: ['oi', 'ii'], kind: 'write', rate: 0.4 }],
      },
    },
    {
      short: 'Recap',
      chapter: 'recap',
      title: 'Recap',
      body: [
        'One database transaction cannot span services. Two-phase commit can, but blocks when the coordinator fails and needs participants that support it. A saga commits step by step and compensates on failure, run by an orchestrator or by choreographed events. The outbox makes "save and publish" atomic, a saga log lets the orchestrator resume after a crash, idempotency keys make retries safe, a timeout means "unknown", and compensations must be able to succeed eventually.',
        'Sagas lean on events flowing reliably between services. To see how publishers and subscribers stay decoupled, read **Pub/Sub & Events**.',
      ],
      metrics: { halfDone: 0, lost: 0, dup: 0, p95: 410 },
      scene: {
        entities: world(
          { order: [{ text: 'orchestrator', tone: 'violet', icon: 'flag' }] },
          { tags: [{ text: 'reserve ↔ release', tone: 'blue' }] },
          { tags: [{ text: 'charge ↔ refund', tone: 'blue' }] },
          { tags: [{ text: 'book ↔ cancel', tone: 'blue' }] },
        ),
        links: calls(),
        flows: [{ route: ['uo', ['oi', 'op', 'od']], pick: 'rr', rate: 1, back: true }],
      },
    },
  ],
  lessons: ['b4-dist-sagas-idempotency', 'b4-dtx-outbox-cdc', 'l5-outbox', 'b2-api-pagination-idempotency', 'b4-msg-delivery-semantics'],
  goTakeaway:
    'In Go a saga is mostly plain code with discipline: a slice of steps with `Do` and `Compensate` funcs, progress saved to the database after each one, every call carrying a `context.Context` with a deadline, and errors split into "failed" and "unknown". The outbox is one `*sql.Tx` that updates the business row and inserts the event, plus a goroutine with a `time.Ticker` that publishes unsent rows. Idempotency shows up twice: an `Idempotency-Key` header on outgoing calls, and a processed-ids table that consumers check inside the same transaction as their work.',
  thinking: {
    model: 'A saga is a state machine written to disk. Each step is a local commit with a planned way back, and at every moment you should be able to point at the saga log and say where each order stands and what happens next, even if every process restarted a second ago.',
    questions: [
      'What must be true at the end, and what in-between states may users see?',
      'For each step: how is it undone, and can the undo itself fail?',
      'Which step is the pivot, after which we only move forward?',
      'If the process dies between any two lines, what is left behind and who finishes it?',
      'Which calls can time out, and how do we learn their real outcome?',
    ],
    approach: [
      'List the steps and pair each with its compensation, or mark it forward-only.',
      'Order them: likely failures early, irreversible effects last, and find the pivot.',
      'Choose who drives the flow: an orchestrator for anything past two or three steps, events for short, loosely coupled chains.',
      'Make every step and compensation idempotent with a key derived from saga id and step.',
      'Persist state after each step, publish through an outbox, and add deadlines, a sweeper and alerts for stuck sagas.',
    ],
    rulesOfThumb: [
      'Avoid the distributed transaction if you can: put data that must change together in one service and one database.',
      'Treat a timeout as "unknown": find out or retry with the same key, never compensate blindly.',
      'Any "save, then send" is a dual write; use an outbox.',
      'A compensation that can be rejected is a design bug; make undos always eventually possible.',
    ],
    misconceptions: [
      { myth: 'A compensation rolls back as if the step never happened.', reality: 'It is a new forward action, such as a refund, and others may already have seen the original effect.' },
      { myth: 'Two-phase commit gives atomicity without downsides.', reality: 'It blocks while the coordinator is down, holds locks across services, and needs every participant to support prepare.' },
    ],
    models: ['invariants-first', 'what-if-it-fails', 'assume-it-happens-twice'],
  },
  modelNote: 'A conceptual model: counts and latencies are illustrative, the steps are slowed down to be followed, and real sagas also need timeouts, persistence and monitoring that the scene leaves out.',
}
