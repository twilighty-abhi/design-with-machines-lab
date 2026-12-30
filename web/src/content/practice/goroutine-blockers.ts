import type { GaugeValues, Spot } from '../../types/practice.ts'
import type { Scene, SceneEntity, SceneFlow, SceneLink, SceneTag } from '../../types/story.ts'

// A checkout handler in a Go shop. One request touches five things on its way:
// a token cache behind a mutex, an HTTP client for pricing, the database pool, an
// audit channel, and a fan-out to two recommendation shards.
type E = Partial<SceneEntity>
type Patch = Partial<Record<string, E>>

const tag = (text: string, tone: SceneTag['tone'], icon?: SceneTag['icon']): SceneTag => ({ text, tone, icon })
const hang = tag('accepts, never replies', 'red', 'hourglass')

const ents = (p: Patch = {}): Record<string, SceneEntity> => {
  const e = (id: string, b: SceneEntity): SceneEntity => ({ ...b, ...p[id] })
  return {
    client: e('client', { kind: 'users', x: -15, y: 0, count: 6, label: 'Shoppers', sub: '≈ 2,000 req/s' }),
    srv: e('srv', { kind: 'server', x: -9, y: 0, label: 'checkout API', go: 'http.Server', load: 0.3 }),
    h: e('h', { kind: 'goroutine', x: -3, y: 0, label: 'handler', sub: 'ctx deadline 2 s', go: 'ServeHTTP' }),
    mu: e('mu', { kind: 'mutex', x: 4, y: -10, label: 'token cache lock', sub: 'held during refresh', go: 'sync.Mutex' }),
    auth: e('auth', { kind: 'auth', x: 11, y: -11, label: 'token service' }),
    price: e('price', { kind: 'service', x: 4, y: -5, label: 'pricing client', sub: 'no Timeout, no ctx', go: '&http.Client{}' }),
    pricing: e('pricing', { kind: 'service', x: 11, y: -5, label: 'pricing API' }),
    pool: e('pool', { kind: 'queue', x: 4, y: 0, label: 'DB pool', sub: 'QueryRowContext(ctx)', go: '*sql.DB', count: 3, capacity: 10 }),
    db: e('db', { kind: 'db', x: 11, y: 0, label: 'Postgres', load: 0.3 }),
    audit: e('audit', { kind: 'channel', x: 4, y: 5, label: 'audit channel', sub: 'unbuffered, plain send', go: 'chan Event', count: 0 }),
    auditor: e('auditor', { kind: 'goroutine', x: 11, y: 5, label: 'audit writer', sub: 'one goroutine' }),
    shipper: e('shipper', { kind: 'service', x: 17, y: 6, label: 'log shipper' }),
    res: e('res', { kind: 'channel', x: 4, y: 10, label: 'recs results', sub: 'buffered, select', go: 'make(chan, 2)', count: 0, capacity: 2 }),
    fan: e('fan', { kind: 'goroutine', x: 11, y: 10, label: 'recs fan-out', sub: '2 goroutines, ctx' }),
    recs: e('recs', { kind: 'service', x: 17, y: 11, label: 'recs shards' }),
  }
}

const links = (extra: Record<string, Partial<SceneLink>> = {}): Record<string, SceneLink> => {
  const l: Record<string, SceneLink> = {
    cs: { from: 'client', to: 'srv' },
    sh: { from: 'srv', to: 'h' },
    hm: { from: 'h', to: 'mu' },
    ma: { from: 'mu', to: 'auth', style: 'dashed', label: 'refresh' },
    hp: { from: 'h', to: 'price' },
    pp: { from: 'price', to: 'pricing' },
    hd: { from: 'h', to: 'pool' },
    pd: { from: 'pool', to: 'db' },
    ha: { from: 'h', to: 'audit' },
    aa: { from: 'audit', to: 'auditor' },
    as: { from: 'auditor', to: 'shipper' },
    hr: { from: 'h', to: 'res' },
    rf: { from: 'res', to: 'fan' },
    fr: { from: 'fan', to: 'recs' },
  }
  for (const [k, x] of Object.entries(extra)) l[k] = { ...l[k], ...x } as SceneLink
  return l
}

const healthy: SceneFlow[] = [
  { route: ['cs', 'sh'], rate: 2.4, back: true },
  { route: ['hm'], rate: 0.8, back: true },
  { route: ['hp', 'pp'], rate: 1, back: true },
  { route: ['hd', 'pd'], rate: 1, back: true },
  { route: ['ha', 'aa', 'as'], rate: 0.8, kind: 'msg' },
  { route: ['hr', 'rf', 'fr'], rate: 1, back: true },
]

const scene = (p: Patch = {}, l: Record<string, Partial<SceneLink>> = {}, f: SceneFlow[] = healthy): Scene => ({ entities: ents(p), links: links(l), flows: f })

/** Requests still arrive and pile up; the branch starting at `drop` is replaced by one that crawls and never returns. */
const stuck = (drop: string, slow: SceneFlow): SceneFlow[] => [
  { route: ['cs', 'sh'], rate: 2.4, kind: 'slow' },
  ...healthy.slice(1).filter((f) => f.route[0] !== drop),
  slow,
]

const v = (p99: GaugeValues[string], gor: GaugeValues[string], stuckReqs: GaugeValues[string]): GaugeValues => ({ p99, gor, stuck: stuckReqs })
const pileUp = (where: string) => v(['never returns', 'bad'], ['climbing ~2,000/s', 'bad'], [where, 'bad'])

export const item: Spot = {
  id: 'goroutine-blockers',
  kind: 'spot',
  title: 'Where can this request hang forever?',
  blurb: 'A Go checkout handler with a mutex, two channels, a DB pool and an HTTP client. Which ones turn a hung dependency into a hung service?',
  part: 'go-service',
  level: 'intermediate',
  minutes: 6,
  legend: ['req', 'res', { kind: 'slow', label: 'stuck call' }, { kind: 'msg', label: 'audit event' }],
  lessons: ['l4-goroutine-leaks', 'l3-http-client-production', 'l4-mutex-pitfalls', 'l4-select-timeouts', 'l3-context-http', 'l4-unbuffered-channels'],
  gauges: [
    { key: 'p99', label: 'Checkout p99' },
    { key: 'gor', label: 'Goroutines' },
    { key: 'stuck', label: 'Requests stuck' },
  ],
  brief: [
    'Each checkout request gets a goroutine and a context with a **2 s deadline** (`context.WithTimeout(r.Context(), 2*time.Second)`). On its way it:',
    '- gets an auth token from a cache. On expiry it refreshes the token **while holding** the cache\'s `sync.Mutex`, with `http.Get` (no timeout, no context).\n- calls the pricing API with a client built as `&http.Client{}` and a request made with `http.NewRequest` (no context).\n- reads the cart with `db.QueryRowContext(ctx, ...)`.\n- sends an audit event with `auditCh <- ev` on an **unbuffered** channel; one goroutine reads it and writes to a log shipper.\n- starts two goroutines that fetch recommendations with `ctx`, each sending into `make(chan []Rec, 2)`; the handler waits in a `select` on that channel and on a 300 ms child context\'s `Done()`.',
    'Picture each dependency on the right in turn **hanging**: it accepts the connection and never replies.',
  ],
  ask: 'Click the three places where a hung dependency blocks requests forever.',
  start: { scene: scene(), values: v(['120 ms', 'good'], ['≈ 300', 'good'], ['0', 'good']) },
  targets: {
    mu: {
      name: 'Lock held across I/O',
      right: true,
      verdict: 'best',
      title: 'Yes: one hung refresh holds everyone',
      why: [
        'The goroutine that finds the token expired takes the lock and calls the token service with no timeout. The service hangs, so that call never returns and the lock is never released. Every other request then waits in `mu.Lock()`, and `Lock` cannot be cancelled: the 2 s context means nothing to it.',
        'Rule: never hold a lock across I/O. Copy what you need under the lock, unlock, do the call with a deadline, then lock again to store the result. Also refresh *before* expiry, in the background, so a slow token service costs nothing on the request path; collapse parallel refreshes into one (singleflight from golang.org/x/sync does this).',
      ],
      scene: scene(
        { auth: { state: 'slow', tags: [hang] }, mu: { state: 'hot', tags: [tag('never unlocked', 'red', 'lock')] }, h: { state: 'hot', tags: [tag('blocked in Lock()', 'red', 'lock')] } },
        { ma: { style: 'solid' } },
        stuck('hm', { route: ['hm', 'ma'], rate: 0.6, kind: 'slow', speed: 0.3 }),
      ),
      values: pileUp('every request'),
      see: { story: 'go-goroutines-under-load', step: 9 },
      go: {
        code: `func (c *tokenCache) Get(ctx context.Context) (string, error) {
	c.mu.Lock()
	tok, fresh := c.token, time.Now().Before(c.expires)
	c.mu.Unlock() // never hold the lock across I/O
	if fresh {
		return tok, nil
	}
	ctx, cancel := context.WithTimeout(ctx, 500*time.Millisecond)
	defer cancel()
	newTok, exp, err := c.fetch(ctx) // an HTTP call that honours ctx
	if err != nil {
		return "", err
	}
	c.mu.Lock()
	c.token, c.expires = newTok, exp
	c.mu.Unlock()
	return newTok, nil
}`,
        caption: 'The lock now guards two fields for nanoseconds, and the slow part has its own deadline.',
        lesson: 'l4-mutex-pitfalls',
      },
    },
    price: {
      name: 'HTTP client with no timeout',
      right: true,
      verdict: 'best',
      title: 'Yes: the zero-value client waits forever',
      why: [
        '`http.Client` with no `Timeout`, and a request with no context, has no time limit at all. The connection is open, the pricing API never answers, and `Do` waits. The handler\'s 2 s context does not help, because it was never attached to the request.',
        'At 2,000 requests a second, about 2,000 more goroutines get stuck every second, each holding its memory and a connection, until memory runs out or connection limits are hit. Fix both ways: build requests with `http.NewRequestWithContext(ctx, ...)` and give the client a `Timeout` as a hard cap. `http.Get` uses `http.DefaultClient`, which has no timeout either.',
      ],
      scene: scene(
        { pricing: { state: 'slow', tags: [hang] }, price: { state: 'hot', tags: [tag('waiting forever', 'red', 'hourglass')] }, h: { state: 'hot', tags: [tag('stuck in Do()', 'red', 'alert')] } },
        {},
        stuck('hp', { route: ['hp', 'pp'], rate: 1, kind: 'slow', speed: 0.3 }),
      ),
      values: pileUp('every checkout'),
      see: { story: 'go-context-deadlines', step: 1 },
      go: {
        code: `var pricing = &http.Client{Timeout: 3 * time.Second} // a hard cap

req, err := http.NewRequestWithContext(ctx, http.MethodGet, pricingURL, nil)
if err != nil {
	return err
}
resp, err := pricing.Do(req) // also stops when ctx's deadline passes
if err != nil {
	return err
}
defer resp.Body.Close()`,
        caption: 'The context carries the request\'s remaining budget; the client timeout catches any caller that forgot one.',
        lesson: 'l3-http-client-production',
      },
    },
    pool: {
      name: 'Context-aware DB query',
      right: false,
      verdict: 'ok',
      title: 'Safe: the deadline frees it',
      why: [
        '`QueryRowContext(ctx, ...)` honours the context twice: while waiting for a free connection from the pool, and during the query, with a driver that supports cancellation (the common Postgres drivers do). When Postgres hangs, each request gives up at its 2 s deadline and returns an error.',
        'It is not painless: by Little\'s law, 2,000 req/s × 2 s ≈ 4,000 goroutines waiting at any moment, and users get errors. But the number is *bounded* and recovers the moment Postgres does. Pair it with a pool limit (`SetMaxOpenConns`) and a shorter deadline if 2 s is longer than users will wait.',
      ],
      scene: scene(
        { db: { state: 'slow', tags: [hang] }, pool: { count: 10, tags: [tag('ctx: gives up at 2 s', 'amber', 'timer')] }, h: { tags: [tag('503 after 2 s', 'amber', 'timer')] } },
        { pd: { fail: 1 } },
        [{ route: ['cs', 'sh'], rate: 2.4, back: true }, ...healthy.slice(1)],
      ),
      values: v(['2 s (deadline)', 'warn'], ['≈ 4,000, flat', 'warn'], ['0 (fail at 2 s)', 'warn']),
      see: { story: 'go-context-deadlines', step: 3 },
      go: {
        code: `var total int64
err := db.QueryRowContext(ctx, "SELECT total FROM carts WHERE id = $1", cartID).Scan(&total)
if errors.Is(err, context.DeadlineExceeded) {
	http.Error(w, "checkout is slow, try again", http.StatusServiceUnavailable)
	return
}`,
        caption: 'The deadline that came in with the request bounds the wait for a connection and the query itself.',
        lesson: 'l5-connection-pooling',
      },
    },
    audit: {
      name: 'Unbuffered audit send',
      right: true,
      verdict: 'best',
      title: 'Yes: a send nobody receives',
      why: [
        'An unbuffered send completes only when a receiver takes the value. The one audit goroutine is stuck writing to the hung log shipper, so it never comes back to receive. Every handler then blocks on `auditCh <- ev`, and a plain send ignores the context.',
        'A bigger buffer only delays this: it fills in seconds. Decide what should happen when the consumer is slow. If audit events may be dropped, use `select` with a `default` and count the drops. If they must not be lost, do not use a channel: write the event to the database in the same transaction as the order (an outbox) and ship it later.',
      ],
      scene: scene(
        { shipper: { state: 'slow', tags: [hang] }, auditor: { state: 'hot', tags: [tag('stuck writing', 'red', 'hourglass')] }, audit: { state: 'hot', tags: [tag('no receiver', 'red', 'ban')] }, h: { state: 'hot', tags: [tag('blocked on send', 'red', 'alert')] } },
        {},
        stuck('ha', { route: ['ha'], rate: 1, kind: 'slow', speed: 0.3 }),
      ),
      values: pileUp('every checkout'),
      see: { story: 'go-goroutines-under-load', step: 10 },
      go: {
        code: `select {
case auditCh <- ev:
case <-ctx.Done():
	return ctx.Err()
default:
	auditDropped.Add(1) // the trail is best effort; never block checkout on it
}`,
        caption: 'Make the choice explicit. With `default`, the send never waits; without it, at least the context can end the wait.',
        lesson: 'l4-goroutine-leaks',
      },
    },
    res: {
      name: 'Buffered results with select',
      right: false,
      verdict: 'ok',
      title: 'Safe: the page renders without recommendations',
      why: [
        'The handler waits in a `select` on the results channel and on a 300 ms child context. When the shards hang, `Done()` fires at 300 ms and the page renders without recommendations.',
        'Nothing leaks either. The buffer has a slot for every sender, so when the late answers come they drop into the buffer and the goroutines exit. The fetches got `ctx`, so they are cancelled at 300 ms rather than waiting on the shards. Remove either the buffer or the ctx and this becomes a slow goroutine leak.',
      ],
      scene: scene(
        { recs: { state: 'slow', tags: [hang] }, res: { tags: [tag('Done() at 300 ms', 'green', 'timer')] }, h: { tags: [tag('renders without recs', 'green', 'check')] } },
        { fr: { fail: 1 } },
        [{ route: ['cs', 'sh'], rate: 2.4, back: true }, ...healthy.slice(1)],
      ),
      values: v(['≈ 420 ms', 'good'], ['≈ 300, flat', 'good'], ['0', 'good']),
      see: { story: 'go-context-deadlines', step: 6 },
      go: {
        code: `func gatherRecs(ctx context.Context, shards []string) []Rec {
	ctx, cancel := context.WithTimeout(ctx, 300*time.Millisecond)
	defer cancel()
	results := make(chan []Rec, len(shards)) // a slot per sender: no one blocks
	for _, s := range shards {
		go func() { results <- fetchRecs(ctx, s) }()
	}
	var recs []Rec
	for range shards {
		select {
		case rs := <-results:
			recs = append(recs, rs...)
		case <-ctx.Done():
			return recs // show what arrived in time
		}
	}
	return recs
}`,
        caption: 'The two things that make this safe: a slot per sender, and a context both sides respect.',
        lesson: 'l4-select-timeouts',
      },
    },
  },
  thinking: [
    'For each blocking operation on the path, ask: what has to happen for this to return? Who must answer, receive or unlock?',
    'Is there a deadline on this wait? Does the operation actually *see* the context (a request built with it, a select on Done()), or is the context only nearby?',
    'Some waits cannot be cancelled at all: `mu.Lock()`, a plain channel send or receive. What bounds them?',
    'If this blocks, what else does it hold while it waits: a lock, a connection, a pool slot that other requests need?',
    'Multiply: arrival rate × wait time = goroutines stuck. Is that number bounded or growing forever?',
  ],
  takeaway: 'A request is only as bounded as its **least bounded wait**. Every network call needs a deadline it can see, locks must never be held across I/O, and every channel send needs a receiver that is sure to come or a `select` that can give up.',
}
