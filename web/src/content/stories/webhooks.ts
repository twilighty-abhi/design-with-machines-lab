import type { Scene, SceneEntity, SceneFlow, SceneLink, Story } from '../../types/story.ts'

// --- scene helpers (local to this story) -----------------------------------
// Layout: the billing API and its database on the left, a dispatcher in the middle,
// delivery queues next, and three customer endpoints on the right.
// Positions are in screen units: `at(sx, sy)` turns them into board x/y, so a column of
// queues or shops stacks straight down the screen instead of along a diagonal.
const at = (sx: number, sy: number) => ({ x: (sx - sy) / 2, y: (sx + sy) / 2 })
const api = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'service', ...at(-28, -4), label: 'Billing API', sub: 'Go service', go: 'http.Server', load: 0.3, ...extra,
})
const db = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'db', ...at(-18, 14), label: 'billing db', sub: 'invoices + outbox', ...extra,
})
const disp = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'worker', ...at(-8, 0), label: 'Dispatcher', sub: 'reads the outbox', go: 'go dispatch(ctx)', ...extra,
})
const shop = (name: string, sy: number, extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'server', ...at(20, sy), label: name, sub: 'customer endpoint', load: 0.3, ...extra,
})
const shops = (a: Partial<SceneEntity> = {}, b: Partial<SceneEntity> = {}, c: Partial<SceneEntity> = {}) => ({
  a: shop('Shop A', -20, a),
  b: shop('Shop B', 0, b),
  c: shop('Shop C', 20, c),
})
const q = (name: string, sy: number, extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'queue', ...at(6, sy), label: name, sub: 'per-endpoint queue', count: 1, capacity: 8, ...extra,
})
const queues = (a: Partial<SceneEntity> = {}, b: Partial<SceneEntity> = {}, c: Partial<SceneEntity> = {}) => ({
  qa: q('Queue A', -20, a),
  qb: q('Queue B', 0, b),
  qc: q('Queue C', 20, { count: 6, ...c }),
})
const core = (d: Partial<SceneEntity> = {}) => ({ api: api(), db: db(), disp: disp(d) })

const fanLinks = (extra: Record<string, Partial<SceneLink>> = {}): Record<string, SceneLink> => ({
  adb: { from: 'api', to: 'db', label: 'one transaction', via: [[-16, -7]] },
  dbd: { from: 'db', to: 'disp' },
  dqa: { from: 'disp', to: 'qa', ...extra.dqa },
  dqb: { from: 'disp', to: 'qb', ...extra.dqb },
  dqc: { from: 'disp', to: 'qc', ...extra.dqc },
  qaa: { from: 'qa', to: 'a', ...extra.qaa },
  qbb: { from: 'qb', to: 'b', ...extra.qbb },
  qcc: { from: 'qc', to: 'c', ...extra.qcc },
})
const fanFlows = (cKind: SceneFlow['kind'] = 'slow', cRate = 0.6): SceneFlow[] => [
  { route: ['adb'], kind: 'write', rate: 1.2 },
  { route: ['dbd', ['dqa', 'dqb', 'dqc']], pick: 'rr', kind: 'msg', rate: 1.8 },
  { route: ['qaa'], kind: 'msg', rate: 0.9, back: true },
  { route: ['qbb'], kind: 'msg', rate: 0.9, back: true },
  { route: ['qcc'], kind: cKind, rate: cRate, speed: cKind === 'slow' ? 0.4 : 1 },
]
const fanned = (c: Partial<SceneEntity> = {}, qcx: Partial<SceneEntity> = {}): Scene => ({
  entities: { ...core(), ...queues({}, {}, qcx), ...shops({}, {}, c) },
  links: fanLinks(),
  flows: fanFlows(),
})

export const story: Story = {
  id: 'webhooks',
  part: 'communication',
  title: 'Running a Webhook Platform',
  summary: 'Calling customers back reliably: per-endpoint queues, signatures, retries with backoff, disabling dead endpoints and replay.',
  minutes: 10,
  level: 'intermediate',
  metrics: [
    { id: 'apiP95', label: 'Billing API p95', unit: 'ms', good: 'low' },
    { id: 'success', label: 'Delivered (eventually)', unit: 'pct', good: 'high' },
    { id: 'lag', label: 'Delivery lag p95', unit: 'ms', good: 'low' },
    { id: 'backlog', label: 'Pending deliveries', unit: 'count', good: 'low' },
  ],
  legend: [
    { kind: 'write', label: 'outbox row' },
    { kind: 'msg', label: 'webhook delivery' },
    'res',
    { kind: 'slow', label: 'slow delivery' },
    { kind: 'mine', label: 'signed delivery' },
    'retry',
    'fail',
  ],
  goals: [
    { text: 'Why webhooks never go out from the request handler', step: 0 },
    { text: 'Recording events with a transactional outbox', step: 1 },
    { text: 'Per-endpoint queues stop one slow customer blocking all', step: 3 },
    { text: 'HMAC signatures with timestamps against forgery and replay', step: 4 },
    { text: 'Retries with backoff, and idempotent receivers', step: 7 },
    { text: 'Auto-disable, dead letters and replay', step: 9 },
    { text: 'Blocking SSRF through customer-supplied URLs', step: 10 },
  ],
  steps: [
    {
      short: 'Inline call',
      chapter: 'problem',
      title: 'Calling customers from the request handler',
      body: [
        'Our Go billing API lets online shops charge their buyers. Shops want to hear about it at once, so each one registers a URL and we `POST` an `invoice.paid` event to it. A **webhook** is just that: an HTTP request we make to a server we do not run.',
        'The first version sends the webhooks inside the payment handler. Shop C answers in 8 seconds, so every payment for Shop C takes 8 seconds. When Shop C is down, our handler either fails the payment or forgets the event. Our latency and our correctness now depend on strangers\' servers.',
      ],
      callout: { kind: 'warn', text: 'Never make a request you do not control part of a request you must answer. Their outage becomes yours.' },
      metrics: { apiP95: 8200, success: 91, lag: 300, backlog: 0 },
      scene: {
        entities: {
          api: api({ load: 0.92, state: 'hot', tags: [{ text: 'waiting on Shop C', tone: 'red', icon: 'hourglass' }] }),
          db: db({ sub: 'invoices' }),
          ...shops({}, {}, { state: 'slow', tags: [{ text: '8 s to answer', tone: 'amber', icon: 'clock' }] }),
        },
        links: {
          adb: { from: 'api', to: 'db', via: [[-16, -7]] },
          aa: { from: 'api', to: 'a' },
          ab: { from: 'api', to: 'b' },
          ac: { from: 'api', to: 'c', fail: 0.3 },
        },
        flows: [
          { route: ['adb'], kind: 'write', rate: 1 },
          { route: ['aa'], kind: 'msg', rate: 0.8, back: true },
          { route: ['ab'], kind: 'msg', rate: 0.8, back: true },
          { route: ['ac'], kind: 'slow', rate: 0.8, speed: 0.4 },
        ],
      },
    },
    {
      short: 'Outbox',
      chapter: 'solution',
      title: 'Record the event, send it later',
      body: [
        'Now the payment handler writes the invoice change **and** an outbox row (`event_id`, `type`, `payload`) in the same database transaction. If the transaction rolls back, there is no event; if it commits, the event cannot be lost. This is the **transactional outbox**.',
        'A separate dispatcher goroutine reads new outbox rows and does the sending. The API answers in 80 ms again, whatever the shops are doing.',
      ],
      callout: { kind: 'insight', text: 'The event gets its id here, once. Every retry and replay later carries the same `event_id`, which is what lets receivers spot duplicates.' },
      changes: ['+ Outbox table, same transaction as the invoice', '+ Dispatcher goroutine', '~ API p95 8.2 s → 80 ms'],
      metrics: { apiP95: 80, success: 91, lag: 900, backlog: 40 },
      scene: {
        entities: {
          ...core({ tags: [{ text: 'polls new rows', icon: 'list' }] }),
          q: { kind: 'queue', ...at(6, 0), label: 'Deliveries', sub: 'one shared queue', count: 2, capacity: 8 },
          ...shops(),
        },
        links: {
          adb: { from: 'api', to: 'db', label: 'one transaction', via: [[-16, -7]] },
          dbd: { from: 'db', to: 'disp' },
          dq: { from: 'disp', to: 'q' },
          qa: { from: 'q', to: 'a' },
          qb: { from: 'q', to: 'b' },
          qc: { from: 'q', to: 'c' },
        },
        flows: [
          { route: ['adb'], kind: 'write', rate: 1.2 },
          { route: ['dbd', 'dq', ['qa', 'qb', 'qc']], pick: 'rr', kind: 'msg', rate: 1.5 },
        ],
      },
    },
    {
      short: 'One queue',
      chapter: 'problem',
      title: 'One slow customer blocks everyone',
      predict: {
        question: 'We have 32 delivery workers on one shared queue. Shop C starts taking 30 seconds to answer every request. What happens to deliveries for Shops A and B?',
        hint: 'How long does each worker spend on a Shop C delivery, and how many Shop C deliveries are in the queue?',
      },
      body: [
        'Shop C\'s server is struggling. Each delivery to it now hangs until our 30-second timeout. Within a minute all 32 workers are holding Shop C requests, and deliveries for A and B sit in the queue behind them.',
        'This is **head-of-line blocking**: a shared queue moves at the speed of its slowest consumer. Shops A and B are healthy, yet their webhooks arrive three minutes late. Their support teams open tickets with us, not with Shop C.',
      ],
      callout: { kind: 'warn', text: 'In a multi-tenant system, any shared queue or worker pool lets one tenant spend everyone\'s capacity.' },
      changes: ['~ Shop C: 30 s per request', '~ All 32 workers stuck on Shop C', '~ Lag for A and B: 1 s → 3 min'],
      metrics: { apiP95: 80, success: 62, lag: 180000, backlog: 12000 },
      scene: {
        entities: {
          ...core(),
          q: { kind: 'queue', ...at(6, 0), label: 'Deliveries', sub: 'one shared queue', count: 8, capacity: 8, state: 'hot', tags: [{ text: '32/32 workers on C', tone: 'red', icon: 'alert' }] },
          ...shops(
            { load: 0.05, tags: [{ text: 'idle, waiting', tone: 'gray', icon: 'hourglass' }] },
            { load: 0.05, tags: [{ text: 'idle, waiting', tone: 'gray', icon: 'hourglass' }] },
            { load: 1, state: 'hot', tags: [{ text: '30 s timeouts', tone: 'red', icon: 'clock' }] },
          ),
        },
        links: {
          adb: { from: 'api', to: 'db', label: 'one transaction', via: [[-16, -7]] },
          dbd: { from: 'db', to: 'disp' },
          dq: { from: 'disp', to: 'q' },
          qa: { from: 'q', to: 'a', style: 'dashed' },
          qb: { from: 'q', to: 'b', style: 'dashed' },
          qc: { from: 'q', to: 'c', fail: 0.4 },
        },
        flows: [
          { route: ['adb'], kind: 'write', rate: 1.2 },
          { route: ['dbd', 'dq'], kind: 'msg', rate: 1.5 },
          { route: ['qc'], kind: 'slow', rate: 1.2, speed: 0.4 },
          { route: ['qa'], kind: 'msg', rate: 0.2 },
        ],
      },
    },
    {
      short: 'Per endpoint',
      chapter: 'solution',
      title: 'A queue per endpoint, a cap per endpoint',
      body: [
        'Give each endpoint its own logical queue and its own concurrency cap, say 4 in-flight requests (illustrative). The dispatcher picks due work from endpoints in turn, so a slow endpoint can use at most its 4 slots. Shop C\'s backlog grows; A and B do not notice.',
        'With a million endpoints you do not run a million brokers. The "queue" is usually rows in a deliveries table keyed by endpoint, plus a scheduler that hands out work fairly. Each attempt gets a hard timeout (10 s here, illustrative), and customers are told to answer `2xx` fast and do slow work afterwards.',
      ],
      callout: { kind: 'tip', text: 'This is a **bulkhead**: split shared capacity into compartments so a flood in one stays there.' },
      changes: ['+ One logical queue per endpoint', '+ Max 4 in-flight per endpoint', '~ Timeout per attempt 30 s → 10 s', '~ Lag for A and B: 3 min → 1.2 s'],
      metrics: { apiP95: 80, success: 97, lag: 1200, backlog: 3100 },
      scene: fanned(
        { load: 1, state: 'slow', tags: [{ text: 'slow', tone: 'amber', icon: 'clock' }] },
        { count: 8, state: 'hot', tags: [{ text: '4 in flight max', tone: 'amber', icon: 'gauge' }] },
      ),
    },
    {
      short: 'Sign it',
      chapter: 'technique',
      title: 'Sign every delivery, with a timestamp',
      predict: {
        question: 'An attacker records one genuine, correctly signed webhook to Shop A and sends the exact same bytes again an hour later. What lets Shop A reject it?',
        hint: 'The signature is valid. What else does the signature cover?',
      },
      body: [
        'Shop A\'s URL is public, so anyone can `POST` a fake `invoice.paid` to it. Each endpoint gets its own random secret. We compute **HMAC-SHA256** over `timestamp + "." + body` and send the timestamp and signature in headers. The receiver recomputes it and compares in constant time.',
        'Because the timestamp is inside the signature, an attacker cannot change it. The receiver rejects anything older than a tolerance window, here 5 minutes. A recorded request replayed an hour later fails, and dedupe by event id (step 7) catches a replay inside the window.',
      ],
      callout: { kind: 'warn', text: 'Verify against the **raw body bytes**, before any JSON decoding. Re-encoding changes spacing and key order, and the signature no longer matches.' },
      changes: ['+ Secret per endpoint', '+ Signature over timestamp + body', '+ Receivers reject stale timestamps'],
      metrics: { apiP95: 80, success: 97, lag: 1200, backlog: 3100 },
      scene: {
        entities: {
          ...core(),
          vault: { kind: 'vault', ...at(-12, -20), label: 'Signing secrets', sub: 'one per endpoint' },
          ...queues(),
          ...shops({ tags: [{ text: 'verifies HMAC', tone: 'green', icon: 'shield' }] }),
          evil: { kind: 'user', ...at(32, -30), label: 'Attacker', sub: 'replays a capture', tags: [{ text: 'stale timestamp', tone: 'red', icon: 'ban' }] },
        },
        links: { ...fanLinks(), vd: { from: 'vault', to: 'disp', style: 'dashed' }, ea: { from: 'evil', to: 'a', fail: 1 } },
        flows: [
          ...fanFlows().filter((f) => f.route[0] !== 'qaa'),
          { route: ['qaa'], kind: 'mine', rate: 0.9, back: true },
          { route: ['ea'], kind: 'fail', rate: 0.5 },
        ],
      },
      go: {
        code: `func verify(secret []byte, h http.Header, body []byte, now time.Time) error {
	ts, err := strconv.ParseInt(h.Get("Webhook-Timestamp"), 10, 64)
	if err != nil {
		return errors.New("bad timestamp")
	}
	age := now.Sub(time.Unix(ts, 0))
	if age > 5*time.Minute || age < -5*time.Minute {
		return errors.New("timestamp outside tolerance")
	}
	mac := hmac.New(sha256.New, secret)
	fmt.Fprintf(mac, "%d.", ts)
	mac.Write(body)
	got, err := hex.DecodeString(h.Get("Webhook-Signature"))
	if err != nil || !hmac.Equal(got, mac.Sum(nil)) {
		return errors.New("bad signature")
	}
	return nil
}`,
        caption: 'The receiver side (header names are our own platform\'s). `hmac.Equal` compares in constant time, so response timing does not leak how many bytes matched. Allow a little negative age for clock skew.',
        lesson: 'l7-security-crypto',
      },
    },
    {
      short: 'Rotate',
      chapter: 'technique',
      title: 'Rotating a secret without breaking anyone',
      body: [
        'Secrets leak: a log line, a screenshot, a departing contractor. Customers must be able to rotate one without dropping a single webhook. During rotation the endpoint has **two** valid secrets, and we send two signatures in the header, one per secret.',
        'The receiver accepts a delivery if any signature matches a secret it knows. The customer deploys the new secret, then tells us to retire the old one; after a deadline (24 h here, illustrative) we drop it anyway.',
      ],
      callout: { kind: 'tip', text: 'Store secrets encrypted, show a new one once at creation, and log which secret version signed each delivery. That turns "is the new secret live?" into a query.' },
      changes: ['+ Two active secrets per endpoint', '+ One signature per active secret', '~ Old secret expires after 24 h'],
      metrics: { apiP95: 80, success: 97, lag: 1200, backlog: 3100 },
      scene: {
        entities: {
          ...core({ tags: [{ text: 'signs with v1 and v2', icon: 'key' }] }),
          vault: { kind: 'vault', ...at(-12, -20), label: 'Signing secrets', sub: 'Shop A: v1 + v2', tags: [{ text: 'v1 expires 24 h', tone: 'amber', icon: 'timer' }, { text: 'v2 new', tone: 'green', icon: 'key' }] },
          ...queues(),
          ...shops({ tags: [{ text: 'accepts v1 or v2', tone: 'green', icon: 'shield' }] }),
        },
        links: { ...fanLinks(), vd: { from: 'vault', to: 'disp', style: 'dashed' } },
        flows: [...fanFlows().filter((f) => f.route[0] !== 'qaa'), { route: ['qaa'], kind: 'mine', rate: 0.9, back: true }],
      },
    },
    {
      short: 'Retries',
      chapter: 'technique',
      title: 'Retry for days, with backoff and jitter',
      body: [
        'Shop C now returns `503` for a while. Any non-`2xx` or timeout counts as a failed attempt, and we try again on a growing schedule: 1 min, 5 min, 30 min, 2 h, 6 h, then every 12 h for up to 3 days (illustrative). Each delay gets random **jitter** so thousands of deliveries that failed together do not all retry in the same second.',
        'The schedule lives in the database as `next_attempt_at`, not in a `time.Sleep` inside a goroutine, so a deploy or crash loses nothing. When an endpoint keeps failing, back off the **endpoint** as a whole and probe it with one delivery, instead of letting 3,000 queued deliveries each knock on its door.',
      ],
      callout: { kind: 'tip', text: 'If the receiver sends `429` with `Retry-After`, honour it. Retrying faster than a struggling server asks only keeps it down longer.' },
      changes: ['~ Shop C returns 503', '+ Retry schedule: minutes → hours → days', '+ Jitter on every delay', '+ Endpoint-level backoff and probing'],
      metrics: { apiP95: 80, success: 99.6, lag: 1200, backlog: 3100 },
      scene: {
        entities: {
          ...core(),
          ...queues({}, {}, { count: 8, tags: [{ text: 'in 30 min', tone: 'amber', icon: 'timer' }, { text: 'attempt 3/12', icon: 'replay' }] }),
          ...shops({}, {}, { state: 'down', load: 0, tags: [{ text: '503', tone: 'red', icon: 'alert' }] }),
        },
        links: fanLinks({ qcc: { fail: 0.8 } }),
        flows: fanFlows('retry', 0.4),
      },
    },
    {
      short: 'Duplicates',
      chapter: 'case',
      title: 'Case: Shop C ships the order twice',
      predict: {
        question: 'Shop C\'s handler marks the order paid and starts shipping, but takes 12 s to answer. Our timeout is 10 s. What does our platform do next, and what happens at Shop C?',
      },
      body: [
        'We gave up at 10 s and scheduled a retry, but Shop C had done the work. The retry arrives, and Shop C ships a second parcel. Delivery is **at least once**: a lost or late `200` always looks like a failure to the sender, so duplicates are certain, not rare.',
        'The fix is on the receiving side, and our docs must say so loudly. Store the `event_id` with a unique constraint before doing the work, and treat a repeat as success. Order is not guaranteed either: a retried `invoice.created` can land after `invoice.paid`. Include a version or `occurred_at` in each event, or send **thin events** ("invoice 81 changed") and let receivers fetch the current state from our API.',
      ],
      callout: { kind: 'insight', text: 'Strict per-endpoint ordering would mean one stuck event blocks every later one: head-of-line blocking again. Most platforms choose speed over order and say so.' },
      changes: ['+ Receiver inbox with unique event_id', '+ Events carry a version', '~ Duplicate delivery → ignored'],
      metrics: { apiP95: 80, success: 99.6, lag: 1200, backlog: 900 },
      scene: {
        entities: {
          ...core(),
          ...queues({}, {}, { count: 3 }),
          ...shops({}, {}, { tags: [{ text: 'dup ignored', tone: 'green', icon: 'check' }] }),
          inbox: { kind: 'db', ...at(32, 28), label: 'Shop C inbox', sub: 'event_id UNIQUE', state: 'new' },
        },
        links: { ...fanLinks(), ci: { from: 'c', to: 'inbox' } },
        flows: [
          ...fanFlows('msg', 0.5).filter((f) => f.route[0] !== 'qcc'),
          { route: ['qcc', 'ci'], kind: 'msg', pattern: ['msg', 'retry'], rate: 0.7 },
        ],
      },
      go: {
        code: `func handleWebhook(w http.ResponseWriter, r *http.Request) {
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 1<<20))
	if err != nil || verify(secret, r.Header, body, time.Now()) != nil {
		http.Error(w, "unauthorized", http.StatusUnauthorized)
		return
	}
	res, err := db.ExecContext(r.Context(),
		\`INSERT INTO inbox (event_id, body) VALUES ($1, $2)
		 ON CONFLICT (event_id) DO NOTHING\`,
		r.Header.Get("Webhook-Id"), body)
	if err != nil {
		http.Error(w, "try again", http.StatusServiceUnavailable)
		return
	}
	if n, _ := res.RowsAffected(); n == 0 {
		slog.Info("duplicate webhook", "id", r.Header.Get("Webhook-Id"))
	}
	w.WriteHeader(http.StatusOK) // a worker processes the inbox later
}`,
        caption: 'A receiver done right: cap the body, verify, then one `INSERT` that is both the dedupe check and the job record. It answers in milliseconds, and a repeat is a harmless no-op.',
        lesson: 'b2-api-pagination-idempotency',
      },
    },
    {
      short: 'Dead endpoint',
      chapter: 'case',
      title: 'Case: an endpoint that never comes back',
      body: [
        'A month later Shop C moves to a new server and forgets to update its webhook URL. Every attempt fails, every day. It still costs us workers, connection slots and log volume, and its backlog only grows.',
        'Rule: if every attempt to an endpoint has failed for 5 days (illustrative), **disable** it. Email the account owner, show a banner in their dashboard, and stop sending. Events that ran out of retries move to a **dead-letter** state, kept for 30 days, rather than vanishing.',
      ],
      callout: { kind: 'warn', text: 'Disable on sustained failure over time, never on a short burst. A shop that was down for one bad hour should not wake up to a disabled integration.' },
      changes: ['~ Shop C down for 5 days', '+ Endpoint auto-disabled', '+ Owner emailed', '+ Exhausted events kept as dead letters'],
      metrics: { apiP95: 80, success: 99.8, lag: 1100, backlog: 0 },
      scene: {
        entities: {
          ...core(),
          ...queues({}, {}, { count: 0, state: 'off', tags: [{ text: 'disabled', tone: 'gray', icon: 'ban' }] }),
          ...shops({}, {}, { label: 'Shop C', state: 'down', load: 0, tags: [{ text: 'failing 5 days', tone: 'red', icon: 'alert' }, { text: 'emailed', icon: 'mail' }] }),
          dlq: { kind: 'queue', ...at(-6, 32), label: 'Dead letters', sub: 'kept 30 days', count: 6, capacity: 8, state: 'new' },
        },
        links: fanLinks({ qcc: { style: 'off' }, dqc: { style: 'off' } }),
        flows: [
          ...fanFlows().filter((f) => f.route[0] !== 'qcc' && f.route[0] !== 'dbd'),
          { route: ['dbd', ['dqa', 'dqb']], pick: 'rr', kind: 'msg', rate: 1.2 },
        ],
      },
    },
    {
      short: 'Replay',
      chapter: 'technique',
      title: 'Dead letters and a replay button',
      body: [
        'Shop C fixes its server and re-enables the endpoint. Now it needs the events it missed. The dashboard shows a delivery log per endpoint (status code, latency, a trimmed response body) and a **replay** action: one event, or everything that failed since a given time.',
        'A replay is a fresh attempt: a new timestamp and new signature, but the **same `event_id`**, so an idempotent receiver ignores anything it already handled. Replays go through the same per-endpoint queue and cap, so a 50,000-event replay cannot flood the shop or starve other customers.',
      ],
      callout: { kind: 'tip', text: 'Expose replay as an API too, and let customers list events by time. A receiver that can catch up by itself raises far fewer support tickets.' },
      changes: ['~ Shop C re-enabled', '+ Replay failed events since a time', '~ Dead letters drain through Queue C'],
      metrics: { apiP95: 80, success: 99.8, lag: 1100, backlog: 6000 },
      scene: {
        entities: {
          ...core(),
          ...queues({}, {}, { count: 7, tags: [{ text: 'replaying, capped', tone: 'blue', icon: 'replay' }] }),
          ...shops({}, {}, { tags: [{ text: 'catching up', tone: 'blue', icon: 'refresh' }] }),
          dlq: { kind: 'queue', ...at(-6, 32), label: 'Dead letters', sub: 'kept 30 days', count: 3, capacity: 8 },
        },
        links: { ...fanLinks(), lq: { from: 'dlq', to: 'qc', label: 'replay' } },
        flows: [...fanFlows('msg', 0.9), { route: ['lq'], kind: 'retry', rate: 0.8 }],
      },
    },
    {
      short: 'SSRF',
      chapter: 'problem',
      title: 'The customer chooses where we connect',
      body: [
        'A new account registers the URL `http://169.254.169.254/latest/meta-data/`. That is the cloud metadata address, reachable only from inside our network. If our workers call it and show the response in the delivery log, we have handed over our own credentials. This is **server-side request forgery** (SSRF).',
        'Validating the URL when it is saved is not enough: DNS can resolve to a public IP at save time and to `10.0.0.5` at send time. Check the IP **at connect time**, for every connection and every redirect. Require HTTPS, block loopback, private and link-local ranges, and run delivery workers in a network segment that can reach only the internet.',
      ],
      callout: { kind: 'warn', text: 'Never show a customer the full response body of an arbitrary URL you fetched for them. Trim it and keep it to their own endpoint\'s replies.' },
      changes: ['+ Egress guard checks every dialled IP', '+ HTTPS only', '~ Workers isolated from internal network'],
      metrics: { apiP95: 80, success: 99.8, lag: 1100, backlog: 0 },
      scene: {
        entities: {
          ...core(),
          ...queues({}, {}, { label: 'Queue D', count: 1, tags: [{ text: '169.254.169.254', tone: 'red', icon: 'alert' }] }),
          fw: { kind: 'firewall', ...at(20, 0), label: 'Egress guard', sub: 'checks dialled IP', state: 'new' },
          a: shop('Shop A', -14, at(32, -14)),
          b: shop('Shop B', 2, at(32, 2)),
          meta: { kind: 'kv', ...at(32, 22), label: 'Cloud metadata', sub: 'internal only', tags: [{ text: 'blocked', tone: 'green', icon: 'lock' }] },
        },
        links: {
          adb: { from: 'api', to: 'db', label: 'one transaction', via: [[-16, -7]] },
          dbd: { from: 'db', to: 'disp' },
          dqa: { from: 'disp', to: 'qa' },
          dqb: { from: 'disp', to: 'qb' },
          dqc: { from: 'disp', to: 'qc' },
          qaf: { from: 'qa', to: 'fw' },
          qbf: { from: 'qb', to: 'fw' },
          qcf: { from: 'qc', to: 'fw' },
          fa: { from: 'fw', to: 'a' },
          fb: { from: 'fw', to: 'b' },
          fm: { from: 'fw', to: 'meta', style: 'cut' },
        },
        flows: [
          { route: ['dbd', ['dqa', 'dqb']], pick: 'rr', kind: 'msg', rate: 1.2 },
          { route: ['qaf', 'fa'], kind: 'msg', rate: 0.8, back: true },
          { route: ['qbf', 'fb'], kind: 'msg', rate: 0.8, back: true },
          { route: ['qcf', 'fm'], kind: 'fail', rate: 0.5 },
        ],
      },
      go: {
        code: `func dialGuard(network, address string, _ syscall.RawConn) error {
	host, _, err := net.SplitHostPort(address)
	if err != nil {
		return err
	}
	ip, err := netip.ParseAddr(host)
	if err != nil {
		return err
	}
	ip = ip.Unmap()
	if ip.IsLoopback() || ip.IsPrivate() || ip.IsLinkLocalUnicast() || ip.IsUnspecified() {
		return fmt.Errorf("blocked destination %s", ip)
	}
	return nil
}

var deliveryClient = &http.Client{
	Timeout: 10 * time.Second,
	Transport: &http.Transport{
		DialContext: (&net.Dialer{Control: dialGuard}).DialContext,
	},
}`,
        caption: '`net.Dialer.Control` runs after DNS resolution, with the real IP about to be dialled, so DNS tricks and redirects to internal hosts fail too. A production list also blocks other reserved ranges such as multicast and CGNAT.',
        lesson: 'l3-http-client-production',
      },
    },
    {
      short: 'Operate it',
      chapter: 'case',
      title: 'Run it: is it us, or is it them?',
      body: [
        'Measure per endpoint: success rate, attempt latency p95, pending count and the **age of the oldest pending delivery**. Customers see these on their dashboard; we alert on them only in aggregate.',
        'The key on-call question is "is it us or them?". One endpoint at 0% success is a customer problem and goes to them by email. Success dropping across many unrelated endpoints at once is our problem (DNS, egress, a bad deploy, an expired certificate) and pages us. Also alert on outbox lag: if the dispatcher stops reading, every customer goes quiet and no single endpoint looks broken.',
      ],
      callout: { kind: 'tip', text: 'Deploy delivery workers like any queue consumer: drain in-flight attempts on SIGTERM, and canary new workers on a slice of endpoints while watching platform-wide success.' },
      changes: ['+ Per-endpoint success, p95, backlog, oldest age', '+ Platform-wide success alert', '+ Outbox lag alert'],
      metrics: { apiP95: 80, success: 99.8, lag: 1100, backlog: 120 },
      scene: {
        entities: {
          ...core({ tags: [{ text: 'outbox lag 0.4 s', tone: 'green', icon: 'gauge' }] }),
          ...queues({}, {}, { count: 1 }),
          ...shops(
            { tags: [{ text: '99.9% · p95 180 ms', tone: 'green', icon: 'check' }] },
            { tags: [{ text: '99.7% · p95 420 ms', tone: 'green', icon: 'check' }] },
            { tags: [{ text: '98.1% · oldest 2 min', tone: 'amber', icon: 'clock' }] },
          ),
          mon: { kind: 'monitor', ...at(-12, -20), label: 'Delivery metrics', sub: 'per endpoint + platform', state: 'new' },
        },
        links: { ...fanLinks(), md: { from: 'mon', to: 'disp', style: 'dashed' } },
        flows: fanFlows('msg', 0.8),
      },
    },
    {
      short: 'Recap',
      chapter: 'recap',
      title: 'Recap',
      body: [
        'Record each event in an outbox in the same transaction as the change. Fan out to per-endpoint queues with a concurrency cap and a hard timeout, so one slow customer cannot block the rest. Sign every delivery with HMAC over timestamp and body, support two secrets during rotation, and retry for days with backoff and jitter. Disable endpoints that fail for days, keep dead letters, and offer replay. Receivers dedupe by event id because delivery is at least once and unordered, and every dial is checked against SSRF.',
        'Every webhook is a promise about a payload shape that customers code against for years. How to change that shape safely is the subject of **Event Schemas & Data Contracts**.',
      ],
      metrics: { apiP95: 80, success: 99.8, lag: 1100, backlog: 120 },
      scene: fanned({}, { count: 1 }),
    },
  ],
  lessons: ['l5-outbox', 'b4-dtx-outbox-cdc', 'b7-rel-resilience-patterns', 'l7-security-crypto', 'b2-api-pagination-idempotency', 'l3-http-client-production'],
  goTakeaway:
    'In Go the sender is a few small parts: a transaction that writes the outbox row with `database/sql`, a dispatcher goroutine that claims due rows (`FOR UPDATE SKIP LOCKED` in Postgres), a per-endpoint semaphore (a buffered `chan struct{}`) to cap in-flight requests, and one shared `http.Client` with a `Timeout` and a `net.Dialer` whose `Control` hook blocks internal addresses. Signing is `hmac.New(sha256.New, secret)`. On the receiving side, read the raw body with `http.MaxBytesReader`, check it with `hmac.Equal`, and dedupe with a unique `event_id` before doing any work.',
  thinking: {
    model: 'A webhook platform is a mailroom sending letters to addresses you do not control. Write each letter down before you send it, give every address its own tray, sign the envelope, and expect some letters to arrive twice, late or never.',
    questions: [
      'What happens to our own API when a customer endpoint is slow or down?',
      'Where is the event recorded, and can it be lost or sent for a change that rolled back?',
      'Which capacity is shared between customers, and can one customer use all of it?',
      'How does a receiver know a request came from us, and that it is not an old one replayed?',
      'What does the receiver do when the same event arrives twice, or out of order?',
      'Where can a customer make our workers connect, and what can they reach from there?',
    ],
    approach: [
      'Take sending out of the request path: outbox row in the same transaction, a dispatcher sends later.',
      'Isolate tenants: per-endpoint queues, concurrency caps and timeouts.',
      'Authenticate deliveries with per-endpoint secrets, HMAC over timestamp and body, and a rotation path.',
      'Plan for failure over days: durable retry schedule with backoff and jitter, auto-disable, dead letters, replay.',
      'Write the receiver contract: at least once, unordered, dedupe by event id, answer 2xx fast.',
      'Lock down egress against SSRF, then add per-endpoint and platform-wide metrics.',
    ],
    rulesOfThumb: [
      'If a shared pool serves many tenants, give each tenant a cap; the slowest one will otherwise set everyone\'s speed.',
      'Assume every delivery may happen twice; design the event id and docs around that from day one.',
      'Retry schedules for webhooks span hours to days, not seconds; customers fix outages on business time.',
      'Alert on many endpoints failing together, not on any single endpoint failing.',
    ],
    misconceptions: [
      { myth: 'HTTPS is enough to prove a webhook came from us.', reality: 'HTTPS protects the connection, but anyone can open an HTTPS connection to a public URL. Only the signature proves the sender, and only the timestamp stops replays.' },
      { myth: 'A 200 response means the event was delivered exactly once.', reality: 'A receiver can process the event and still time out or lose the response, so the sender retries. Delivery is at least once; exactly-once effects come from receiver dedupe.' },
    ],
    models: ['assume-it-happens-twice', 'blast-radius', 'think-like-an-attacker'],
  },
  modelNote: 'A conceptual model: timeouts, retry schedules, caps and metrics are illustrative, not any provider\'s defaults; header names are this example platform\'s own. Packet rates are slowed down, and many endpoints are drawn as three.',
}
