import type { Scene, SceneEntity, SceneFlow, SceneLink, SceneTag, Story } from '../../types/story.ts'

// --- scene helpers (local to this story) -----------------------------------
// A small checkout: shoppers → load balancer → Go API, which reads prices from Redis, stores
// orders in Postgres, charges cards at a payment provider and sends a receipt email.
const tag = (text: string, tone?: SceneTag['tone'], icon?: SceneTag['icon']): SceneTag => ({ text, tone, icon })
const ent = (base: SceneEntity) => (extra: Partial<SceneEntity> = {}): SceneEntity => ({ ...base, ...extra })

const users = ent({ kind: 'users', x: -9, y: -9, count: 8, label: 'shoppers' })
const lb = ent({ kind: 'lb', x: -4.5, y: -4.5, label: 'Load balancer' })
const api = ent({ kind: 'server', x: 0, y: 0, label: 'checkout API', sub: 'Go · 3 instances', go: 'http.Server', load: 0.3 })
const cache = ent({ kind: 'cache', x: 13, y: -7, label: 'Redis', sub: 'prices', load: 0.25 })
const db = ent({ kind: 'db', x: 12, y: 4, label: 'Postgres', sub: 'orders, payments', go: 'database/sql', load: 0.35 })
const pay = ent({ kind: 'service', x: 0, y: 11, label: 'payment provider', sub: 'HTTPS · external' })
const mail = ent({ kind: 'service', x: -2, y: 26, label: 'email provider', sub: 'HTTPS · external' })
const queue = ent({ kind: 'queue', x: -12, y: 16, label: 'email jobs', count: 1, capacity: 12 })
const worker = ent({ kind: 'worker', x: -7, y: 21, label: 'email worker', go: 'go sendLoop()' })
const replica = ent({ kind: 'replica', x: 17.5, y: 9.5, label: 'standby', sub: 'Postgres replica' })
const alerts = ent({ kind: 'monitor', x: 6, y: -16, label: 'alerts', sub: 'metrics + runbooks' })

type LinkPatch = Record<string, Partial<SceneLink>>
const core = (p: LinkPatch = {}): Record<string, SceneLink> => ({
  ul: { from: 'users', to: 'lb', ...p.ul },
  la: { from: 'lb', to: 'api', ...p.la },
  ac: { from: 'api', to: 'cache', ...p.ac },
  ad: { from: 'api', to: 'db', ...p.ad },
  ap: { from: 'api', to: 'pay', ...p.ap },
})
// version 1: the receipt is sent inline, inside the checkout request
const inlineMail = (p: Partial<SceneLink> = {}): Record<string, SceneLink> => ({ am: { from: 'api', to: 'mail', via: [[-5, 0], [-5, 26]], ...p } })
// version 2: the receipt goes through a queue and a worker
const asyncMail = (p: LinkPatch = {}): Record<string, SceneLink> => ({
  aq: { from: 'api', to: 'queue', style: 'dashed', via: [[-6, 0], [-6, 10], [-12, 10]], ...p.aq },
  qw: { from: 'queue', to: 'worker', ...p.qw },
  wm: { from: 'worker', to: 'mail', ...p.wm },
})

const browse = (rate = 2, extra: Partial<SceneFlow> = {}): SceneFlow => ({ route: ['ul', 'la', 'ac'], rate, back: true, ...extra })
const orders = (rate = 1, extra: Partial<SceneFlow> = {}): SceneFlow => ({ route: ['ul', 'la', 'ad'], rate, back: true, ...extra })
const charge = (rate = 0.8, extra: Partial<SceneFlow> = {}): SceneFlow => ({ route: ['ul', 'la', 'ap'], rate, back: true, ...extra })
const receipts = (rate = 0.8, extra: Partial<SceneFlow> = {}): SceneFlow => ({ route: ['am'], rate, back: true, ...extra })
const queued = (rate = 0.8): SceneFlow[] => [
  { route: ['aq'], kind: 'msg', rate },
  { route: ['qw', 'wm'], kind: 'msg', rate },
]

const original = (e: Record<string, SceneEntity> = {}, l: LinkPatch = {}): Scene => ({
  entities: { users: users(), lb: lb(), api: api(), cache: cache(), db: db(), pay: pay(), mail: mail(), ...e },
  links: { ...core(l), ...inlineMail(l.am) },
  flows: [browse(), orders(), charge(), receipts()],
})

const hardened = (e: Record<string, SceneEntity> = {}): Record<string, SceneEntity> => ({
  users: users(),
  lb: lb(),
  api: api(),
  cache: cache(),
  db: db(),
  pay: pay(),
  queue: queue(),
  worker: worker(),
  mail: mail(),
  ...e,
})

export const story: Story = {
  id: 'think-failure-modes',
  part: 'thinking',
  title: 'What Happens When It Fails?',
  summary: 'Walk every box and arrow, break each one on purpose, and decide in advance what should happen.',
  minutes: 10,
  level: 'beginner',
  metrics: [
    { id: 'failed', label: 'Checkout errors', unit: 'pct', good: 'low' },
    { id: 'p95', label: 'Checkout p95', unit: 'ms', good: 'low' },
    { id: 'inflight', label: 'In-flight requests', unit: 'count', good: 'low' },
    { id: 'dupes', label: 'Double charges / wk', unit: 'count', good: 'low' },
  ],
  legend: [
    'req',
    'res',
    { kind: 'slow', label: 'slow call' },
    'fail',
    { kind: 'retry', label: 'retry' },
    { kind: 'mine', label: 'the payment we follow' },
    { kind: 'msg', label: 'queued email' },
    { kind: 'write', label: 'replication' },
  ],
  goals: [
    { text: 'The five questions to ask of every box and arrow', step: 1 },
    { text: 'Why a slow dependency is worse than a dead one', step: 2 },
    { text: 'How one failure spreads through a shared resource', step: 4 },
    { text: 'Degrading gracefully when a non-essential part is down', step: 5 },
    { text: 'Making retries safe with idempotency keys', step: 7 },
    { text: 'Finding the single point of failure', step: 8 },
    { text: 'Writing the failure table before the incident', step: 9 },
  ],
  steps: [
    {
      short: 'Draw it',
      chapter: 'setup',
      title: 'First, draw every box and arrow',
      body: [
        'Here is a small shop. A shopper presses **Pay**. The load balancer passes the request to our Go API, which reads the price from Redis, saves the order in Postgres, charges the card at a payment provider and sends a receipt through an email provider.',
        'On a good day every box answers in milliseconds. The method in this story is simple: take the drawing, point at one box or one arrow at a time, and break it on purpose. On paper first, so production does not have to do it for you.',
      ],
      callout: { kind: 'tip', text: 'Count the arrows as well as the boxes. Six boxes and six arrows means twelve things that can fail.' },
      metrics: { failed: 0.2, p95: 240, inflight: 25, dupes: 0 },
      scene: original(),
    },
    {
      short: 'Five questions',
      chapter: 'technique',
      title: 'Five questions for every piece',
      body: [
        'For each box and arrow ask: **How can it fail?** (crash, slow, wrong answer, half done, done twice). **How would we know?** **What does the shopper see?** **What else breaks with it** (the blast radius)? **What should happen instead?**',
        'Engineers call this a failure mode analysis, or a *pre-mortem*: imagine the incident report has already been written and work out what it says. It takes an hour with a whiteboard.',
      ],
      callout: { kind: 'insight', text: 'Arrows fail in their own ways. A box can be perfectly healthy while the reply to your request is lost on the way back.' },
      changes: ['+ A question on every box and arrow'],
      metrics: { failed: 0.2, p95: 240, inflight: 25, dupes: 0 },
      scene: original(
        {
          lb: lb({ tags: [tag('down?', 'gray', 'search')] }),
          api: api({ tags: [tag('crash?', 'gray', 'search')] }),
          cache: cache({ tags: [tag('down? stale?', 'gray', 'search')] }),
          db: db({ tags: [tag('down? full?', 'gray', 'search')] }),
          pay: pay({ tags: [tag('twice?', 'gray', 'search')] }),
          mail: mail({ tags: [tag('slow?', 'gray', 'search')] }),
        },
      ),
    },
    {
      short: 'Slow',
      chapter: 'problem',
      title: 'Slow is worse than down',
      predict: {
        question: 'What does the shopper see when the email provider takes 30 seconds to answer?',
        hint: 'The receipt is sent inside the checkout request, after the card is charged.',
      },
      body: [
        'The email provider has a bad day and answers in 30 seconds instead of 200 ms. Every checkout now waits for it. At 30 checkouts a second, about 900 requests are stuck at once, each holding a goroutine, memory and a connection.',
        'The shopper watches a spinner until the load balancer gives up with an error page. Worse, the card was already charged, so the order went through while the screen says it failed. Many will press Pay again.',
        'If the provider were simply down, the call would fail in milliseconds and nothing would pile up. **Slow** is the dangerous mode, because it holds on to everything.',
      ],
      callout: { kind: 'warn', text: 'Go\'s default `http.Client` has no timeout at all. A call without a deadline can wait for as long as the other side wants.' },
      changes: ['~ Email provider 200 ms → 30 s', '~ In-flight requests 25 → 950', '~ Checkout errors 0.2% → 86%'],
      metrics: { failed: 86, p95: 30000, inflight: 950, dupes: 0 },
      scene: {
        entities: {
          users: users(),
          lb: lb({ tags: [tag('504 after 30 s', 'red', 'alert')] }),
          api: api({ load: 1, state: 'hot', tags: [tag('950 stuck', 'red', 'hourglass')] }),
          cache: cache(),
          db: db(),
          pay: pay(),
          mail: mail({ state: 'slow', tags: [tag('30 s per call', 'amber', 'clock')] }),
        },
        links: { ...core({ la: { fail: 0.6 } }), ...inlineMail() },
        flows: [browse(1.5), charge(0.8), receipts(1.5, { kind: 'slow', back: false, speed: 0.3 })],
      },
    },
    {
      short: 'Deadlines',
      chapter: 'solution',
      title: 'Every outbound call gets a deadline',
      body: [
        'Give each call a budget with `context.WithTimeout`. If the email provider has not answered in 2 seconds, we stop waiting, free the goroutine and decide what to do next.',
        'We also decide what a failed receipt means. The order and the payment are what the shopper came for; the receipt is not. So the handler logs the failure and answers "order placed". A deadline turns an endless wait into a fast, clear error you can handle.',
      ],
      callout: { kind: 'tip', text: 'Pick the timeout from what you measured: a little above the dependency\'s normal p99, and well inside the time the caller is willing to wait.' },
      changes: ['+ 2 s deadline on the email call', '~ Receipt failure no longer fails checkout', '~ In-flight requests 950 → 85'],
      metrics: { failed: 0.5, p95: 2100, inflight: 85, dupes: 0 },
      scene: {
        entities: {
          users: users(),
          lb: lb(),
          api: api({ load: 0.45, tags: [tag('2 s deadline', 'green', 'timer')] }),
          cache: cache(),
          db: db(),
          pay: pay(),
          mail: mail({ state: 'slow', tags: [tag('30 s per call', 'amber', 'clock')] }),
        },
        links: { ...core(), ...inlineMail({ fail: 0.9 }) },
        flows: [browse(), orders(), charge(), receipts(1, { kind: 'slow', back: false })],
      },
      go: {
        code: `func (m *Mailer) SendReceipt(ctx context.Context, body []byte) error {
	ctx, cancel := context.WithTimeout(ctx, 2*time.Second)
	defer cancel()

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, m.url, bytes.NewReader(body))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")

	resp, err := m.client.Do(req)
	if err != nil {
		return fmt.Errorf("send receipt: %w", err) // wraps context.DeadlineExceeded
	}
	defer resp.Body.Close()
	if resp.StatusCode >= 300 {
		return fmt.Errorf("send receipt: %s", resp.Status)
	}
	return nil
}`,
        caption: 'The deadline travels with the request: when it expires, `Do` returns an error and the goroutine is free again. The caller can check `errors.Is(err, context.DeadlineExceeded)`.',
        lesson: 'l3-http-client-production',
      },
    },
    {
      short: 'Blast radius',
      chapter: 'insight',
      title: 'The failure spreads through what is shared',
      predict: {
        question: 'Product pages never call the email provider. Why are they failing too?',
        hint: 'Look at what the checkout handler is still holding while it waits for the email.',
      },
      body: [
        'The checkout handler opens a database transaction, saves the order, calls the email provider and only then commits. For those 2 seconds it holds a Postgres connection. The pool has 20, and 60 checkouts are waiting on email at any moment.',
        'Product pages need a connection to read stock. There are none left, so they queue and time out. A slow email provider, three arrows away, is now breaking browsing. That reach is the **blast radius**.',
      ],
      callout: { kind: 'insight', text: 'Limit the blast radius with **bulkheads**: never hold a connection or lock across a network call, and give each dependency its own small pool or limit so it can only exhaust its own.' },
      changes: ['~ DB pool 20 / 20 busy', '~ Product pages wait for connections', '~ Checkout errors 0.5% → 29%'],
      metrics: { failed: 29, p95: 2400, inflight: 410, dupes: 0 },
      scene: {
        entities: {
          users: users(),
          lb: lb(),
          api: api({ load: 0.9, state: 'hot', tags: [tag('tx open during email', 'red', 'lock')] }),
          cache: cache(),
          db: db({ load: 1, state: 'hot', tags: [tag('pool 20 / 20', 'red', 'database'), tag('340 waiting', 'red', 'hourglass')] }),
          pay: pay(),
          mail: mail({ state: 'slow', tags: [tag('slow', 'amber', 'clock')] }),
        },
        links: { ...core({ ad: { fail: 0.5, label: 'no free conn' } }), ...inlineMail({ fail: 0.9 }) },
        flows: [orders(2.2), browse(1.2), receipts(1, { kind: 'slow', back: false })],
      },
    },
    {
      short: 'Degrade',
      chapter: 'solution',
      title: 'Down: fail fast and degrade',
      body: [
        'Now break things harder. The email provider is fully down and Redis has crashed. For each, ask: is it essential to placing an order? Neither is.',
        'Receipts move off the request path: the API drops a job on a queue and a separate worker sends it, retrying with backoff until the provider is back. The worker has its own connections, which is a bulkhead too. Without Redis, prices come straight from Postgres: slower, but correct.',
        'Check the degraded path can carry the load. Here Postgres takes 40% more reads; if it could not, we would shed browsing traffic before checkout.',
      ],
      callout: { kind: 'tip', text: 'The arrow to the queue can fail too. Writing the job into Postgres in the same transaction as the order (an *outbox*) means you never get an order without its email.' },
      changes: ['+ Queue and email worker', '− Email provider down', '− Redis down', '~ Prices read from Postgres', '~ Checkout errors 29% → 0.3%'],
      metrics: { failed: 0.3, p95: 320, inflight: 30, dupes: 0 },
      scene: {
        entities: hardened({
          api: api({ load: 0.4, tags: [tag('degraded: no cache', 'amber', 'alert')] }),
          cache: cache({ load: 0, state: 'down', tags: [tag('crashed', 'red', 'alert')] }),
          db: db({ load: 0.62, tags: [tag('reads +40%', 'amber', 'trend')] }),
          queue: queue({ state: 'new', count: 9, sub: '1,800 waiting' }),
          worker: worker({ state: 'new', tags: [tag('retry + backoff', 'blue', 'replay')] }),
          mail: mail({ state: 'down', tags: [tag('outage', 'red', 'ban')] }),
        }),
        links: { ...core({ ac: { style: 'cut' } }), ...asyncMail({ wm: { style: 'cut' } }) },
        flows: [orders(2.4), charge(0.8), { route: ['aq'], kind: 'msg', rate: 0.8 }, { route: ['qw', 'wm'], kind: 'fail', rate: 0.4 }],
      },
      go: {
        code: `func (s *Catalog) Price(ctx context.Context, sku string) (int64, error) {
	cents, err := s.cache.Get(ctx, sku)
	if err == nil {
		return cents, nil
	}
	if !errors.Is(err, ErrCacheMiss) {
		// Redis is down or slow: note it and serve from the database.
		s.log.WarnContext(ctx, "cache unavailable", "err", err)
	}
	err = s.db.QueryRowContext(ctx,
		"SELECT price_cents FROM products WHERE sku = $1", sku).Scan(&cents)
	return cents, err
}`,
        caption: 'The cache is an optimisation, so its errors are logged, not returned. The database stays the source of truth. Give the cache call a short deadline too, or a slow Redis becomes the next pile-up.',
        lesson: 'b7-res-bulkheads-degradation',
      },
    },
    {
      short: 'Twice',
      chapter: 'problem',
      title: 'The arrow that fails after the work is done',
      predict: {
        question: 'The provider charged the card, but its reply arrived after our 3-second deadline. What happens when the shopper presses Pay again?',
      },
      body: [
        'Now break the arrow to the payment provider, not the box. The request arrives, the card is charged, and the reply is lost or late. Our API sees a timeout and shows an error.',
        'The shopper presses Pay again, or our own retry fires. The provider sees a brand new request and charges again. A timeout told us *nothing* about whether the work happened.',
      ],
      callout: { kind: 'warn', text: 'Every arrow has three outcomes, not two: it worked, it failed, or **we do not know**. Retries live in the third one.' },
      changes: ['~ Reply from the provider lost', '+ Shopper and client retry', '~ Double charges 0 → 14 a week'],
      metrics: { failed: 0.4, p95: 260, inflight: 25, dupes: 14 },
      scene: {
        entities: hardened({
          users: users({ tags: [tag('presses Pay again', 'amber', 'replay')] }),
          pay: pay({ state: 'hot', tags: [tag('charged 2×', 'red', 'alert')] }),
        }),
        links: { ...core({ ap: { fail: 0.5 } }), ...asyncMail() },
        flows: [charge(0.6, { kind: 'mine' }), charge(0.5, { kind: 'retry', back: false }), browse(1.5), ...queued(0.5)],
      },
    },
    {
      short: 'Same key',
      chapter: 'solution',
      title: 'Assume it happens twice: idempotency keys',
      body: [
        'The checkout page creates a random **idempotency key** once per order and sends it with every attempt. The API stores the key with a unique constraint before charging. A second request with the same key gets the first result back instead of a second charge.',
        'We pass the same key to the payment provider too; many payment APIs accept one for exactly this reason. Now a retry is harmless, so retrying after a timeout is safe.',
      ],
      callout: { kind: 'insight', text: 'Ask of every write: *what if this runs twice?* Queues, retries and impatient users will make sure it does.' },
      changes: ['+ Idempotency key per order', '+ Unique constraint on the key', '~ Double charges 14 → 0'],
      metrics: { failed: 0.2, p95: 250, inflight: 25, dupes: 0 },
      scene: {
        entities: hardened({
          db: db({ tags: [tag('idem_key UNIQUE', 'blue', 'key')] }),
          pay: pay({ tags: [tag('same key → 1 charge', 'green', 'check')] }),
        }),
        links: { ...core(), ...asyncMail() },
        flows: [charge(0.6, { kind: 'mine' }), orders(0.5, { kind: 'retry' }), browse(1.5), ...queued(0.5)],
      },
      go: {
        code: `func (s *Checkout) Pay(ctx context.Context, key string, o Order) (Payment, error) {
	res, err := s.db.ExecContext(ctx,
		\`INSERT INTO payments (idem_key, order_id, status)
		 VALUES ($1, $2, 'pending') ON CONFLICT (idem_key) DO NOTHING\`,
		key, o.ID)
	if err != nil {
		return Payment{}, err
	}
	if n, err := res.RowsAffected(); err != nil {
		return Payment{}, err
	} else if n == 0 {
		return s.lookup(ctx, key) // seen before: return the first result
	}

	p, err := s.provider.Charge(ctx, key, o) // same key, so the provider dedupes too
	if err != nil {
		return Payment{}, err
	}
	return p, s.markPaid(ctx, key, p)
}`,
        caption: 'The unique key turns "charge" into "charge once". `RowsAffected` tells us whether this request is the first; a repeat gets the stored payment back.',
        lesson: 'b4-dist-sagas-idempotency',
      },
    },
    {
      short: 'No spare',
      chapter: 'problem',
      title: 'Which box has no spare?',
      body: [
        'Walk the boxes once more with one question: *if only this one dies, does checkout stop?* The load balancer is a managed pair across zones. The API runs three copies. Redis and email now degrade. Postgres is one machine: when it dies, every order fails.',
        'That is a **single point of failure**. Either add a standby replica that takes over (often within a minute; with async replication the last writes can be lost), or decide on purpose that an outage of that length is acceptable, and write the decision down.',
      ],
      callout: { kind: 'warn', text: 'Parts in a chain multiply. Five parts that are each up 99.9% of the time give about 99.5% together: roughly 3.6 hours down a month.' },
      changes: ['− Postgres crashed', '~ Every order fails fast', '+ Planned: standby replica'],
      metrics: { failed: 100, p95: 80, inflight: 20, dupes: 0 },
      scene: {
        entities: hardened({
          lb: lb({ tags: [tag('managed pair', 'green', 'check')] }),
          api: api({ load: 0.15, tags: [tag('3 copies', 'green', 'check')] }),
          db: db({ load: 0, state: 'down', tags: [tag('no spare', 'red', 'alert')] }),
          replica: replica({ state: 'ghost', tags: [tag('planned', 'gray')] }),
        }),
        links: { ...core({ ad: { style: 'cut' } }), ...asyncMail(), dr: { from: 'db', to: 'replica', style: 'dashed' } },
        flows: [orders(2, { kind: 'fail', back: false }), browse(1.2)],
      },
    },
    {
      short: 'Write it down',
      chapter: 'case',
      title: 'Case: the failure table, written before the incident',
      body: [
        'The output of the method is a short table, one row per box and arrow: how it fails, the alert that tells us, what the shopper sees, what the system does instead, and a link to the runbook. Ours has rows like *Redis down → read Postgres, alert on cache errors* and *payment reply lost → retry with the same key*.',
        'Alerts watch symptoms the shopper feels: checkout errors, p95 latency, the age of the oldest email job. Each alert links to its row, so whoever is on call at 3 a.m. follows a plan instead of inventing one.',
        'Then test the table. Inject a slow email provider in staging, or run a game day and kill Redis on purpose. A row nobody has tested is a guess.',
      ],
      callout: { kind: 'tip', text: 'Redo the walk whenever you add a box or an arrow. A new dependency is a new row.' },
      changes: ['+ Standby replica with failover', '+ Alerts linked to runbooks', '~ Every box has a written plan'],
      metrics: { failed: 0.1, p95: 240, inflight: 25, dupes: 0 },
      scene: {
        entities: hardened({
          api: api({ tags: [tag('deadlines', 'green', 'timer')] }),
          cache: cache({ tags: [tag('down → read db', 'blue', 'file')] }),
          db: db({ tags: [tag('failover', 'blue', 'file')] }),
          replica: replica({ state: 'new' }),
          pay: pay({ tags: [tag('retry, same key', 'blue', 'file')] }),
          mail: mail({ tags: [tag('down → queue', 'blue', 'file')] }),
          alerts: alerts({ state: 'new', tags: [tag('symptom alerts', 'violet', 'activity')] }),
        }),
        links: {
          ...core(),
          ...asyncMail(),
          dr: { from: 'db', to: 'replica' },
          ma: { from: 'alerts', to: 'api', style: 'dashed', label: 'metrics' },
        },
        flows: [browse(), orders(), charge(), ...queued(0.6), { route: ['dr'], kind: 'write', rate: 0.8 }],
      },
    },
    {
      short: 'Recap',
      chapter: 'recap',
      title: 'Recap',
      body: [
        'Draw every box and arrow, then break each one on purpose: crash, slow, wrong, half done, done twice. Give every call a deadline, because slow is worse than down. Keep non-essential work off the request path and degrade without it. Bound the blast radius with separate pools. Make retries safe with idempotency keys, find the box with no spare, and write the answers down next to the alerts before you need them.',
        'Deadlines and retries deserve a closer look of their own. That is the story **Timeouts & Retries**.',
      ],
      metrics: { failed: 0.1, p95: 240, inflight: 25, dupes: 0 },
      scene: {
        entities: hardened({ replica: replica(), alerts: alerts() }),
        links: {
          ...core(),
          ...asyncMail(),
          dr: { from: 'db', to: 'replica' },
          ma: { from: 'alerts', to: 'api', style: 'dashed' },
        },
        flows: [browse(), orders(), charge(), ...queued(0.6), { route: ['dr'], kind: 'write', rate: 0.6 }],
      },
    },
  ],
  lessons: [
    'b4-fund-failure-models',
    'b7-rel-resilience-patterns',
    'b7-res-bulkheads-degradation',
    'b2-api-pagination-idempotency',
    'b7-res-redundancy-failover',
    'b7-chaos-game-days',
  ],
  goTakeaway:
    'In Go, failure planning shows up in a few small habits. Every outbound call takes a `context.Context` and runs under `context.WithTimeout`, and every `http.Client` you build has a timeout, because the default has none. Errors from optional dependencies such as a cache are logged with `slog` and the code falls back, while errors from essential ones are wrapped with `%w` and returned. Writes that may be retried carry an idempotency key enforced by a unique constraint in the database. Slow work like email moves to a worker goroutine or process reading from a queue, and each dependency gets its own bounded pool (`SetMaxOpenConns`, a semaphore channel) so it can only exhaust its own resources.',
  modelNote:
    'A conceptual model: numbers are illustrative, rates are slowed down so packets can be followed, and one API box stands for three instances. Real failure tables are longer and also cover the load balancer, DNS, disks and deploys.',
  thinking: {
    model:
      'Every box can crash, slow down, give a wrong answer or act twice, and every arrow can lose the request or the reply. Walk the drawing one piece at a time, break it on purpose, and decide calmly what should happen, so that during the incident you only follow the plan.',
    questions: [
      'What are all the boxes and arrows, including the services we do not run?',
      'How can this piece fail: crash, slow, wrong answer, half done or done twice?',
      'How would we notice, and how quickly?',
      'What does the user see, and what else breaks along with it?',
      'Is this piece essential to what the user came to do, or can we live without it for an hour?',
      'If the reply is lost, did the work happen or not?',
    ],
    approach: [
      'Draw the request path with every box, every arrow and every external service.',
      'For each piece, list its failure modes: down, slow, wrong, partial, duplicate.',
      'For each failure, write what the user sees and how far the damage spreads.',
      'Choose a response: a deadline, fail fast, degrade, queue it, retry with an idempotency key, or add a spare.',
      'Put it in a table with the alert and the runbook, then test it by breaking it on purpose.',
    ],
    rulesOfThumb: [
      'Every network call gets a deadline. A call without one is a slow failure waiting to happen.',
      'Slow is worse than down: down fails fast, slow holds goroutines, connections and locks.',
      'A timeout means *unknown*, not *failed*, so anything you retry must be safe to run twice.',
      'Keep non-essential work such as emails and analytics off the request path, so its failure cannot fail the request.',
      'Anything every request passes through needs a spare, unless you decided in writing that its downtime is acceptable.',
    ],
    misconceptions: [
      {
        myth: 'If every part is reliable, the system is reliable.',
        reality: 'Parts in a chain multiply: five parts at 99.9% give about 99.5%. And failures in the gaps, such as lost replies and duplicate retries, belong to no single part.',
      },
      {
        myth: 'A timeout means the other side did nothing.',
        reality: 'The work may have finished and only the reply was lost. Design for the unknown outcome with idempotency keys or a status check.',
      },
      {
        myth: 'You work out what to do when the incident happens.',
        reality: 'During an incident people are tired and rushed. Decisions are cheapest on a calm afternoon, written down next to the alert that will fire.',
      },
    ],
    models: ['what-if-it-fails', 'blast-radius', 'assume-it-happens-twice'],
  },
}
