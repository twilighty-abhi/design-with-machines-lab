import type { Scene, SceneEntity, SceneFlow, SceneLink, Story } from '../../types/story.ts'

// --- scene helpers (local to this story) -----------------------------------
// A Go checkout service calls a shipping-quote service (and a tax service) on every checkout.
const shoppers = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'users', x: -1, y: -12, count: 8, label: 'Shoppers', ...extra,
})
const checkout = (load: number, extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'service', x: 0, y: -4, label: 'checkout', sub: 'Go service', go: 'http.Client', load, ...extra,
})
const shipping = (load: number, extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'service', x: 7, y: 3, label: 'shipping', sub: 'quotes + labels', load, ...extra,
})
const tax = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'service', x: -7, y: 3, label: 'tax', sub: 'rates by region', load: 0.3, ...extra,
})
const keys = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'db', x: 7, y: 9, label: 'shipments db', sub: 'unique idem_key', ...extra,
})

const links = (extra: Record<string, Partial<SceneLink>> = {}, withKeys = true): Record<string, SceneLink> => ({
  uc: { from: 'shoppers', to: 'checkout', ...extra.uc },
  cs: { from: 'checkout', to: 'shipping', ...extra.cs },
  ct: { from: 'checkout', to: 'tax', ...extra.ct },
  ...(withKeys ? { sk: { from: 'shipping', to: 'keys', ...extra.sk } } : {}),
})
// Before the shipments db appears (steps 0–6).
const early = (extra: Record<string, Partial<SceneLink>> = {}) => links(extra, false)
const base = (): SceneFlow[] => [
  { route: ['uc'], rate: 2.4, back: true },
  { route: ['ct'], rate: 1, back: true },
]
const healthy = (o: { ship?: Partial<SceneEntity>; co?: Partial<SceneEntity>; withKeys?: boolean } = {}): Scene => ({
  entities: {
    shoppers: shoppers(),
    checkout: checkout(0.35, o.co),
    shipping: shipping(0.45, o.ship),
    tax: tax(),
    ...(o.withKeys ? { keys: keys() } : {}),
  },
  links: links({}, !!o.withKeys),
  flows: [...base(), { route: ['cs'], rate: 1.6, back: true }, ...(o.withKeys ? [{ route: ['sk'], rate: 0.6, kind: 'write' as const }] : [])],
})

export const story: Story = {
  id: 'timeouts-retries',
  part: 'reliability',
  title: 'Timeouts & Retries',
  summary: 'Give up in time, retry with backoff and jitter, and break the circuit before failures cascade.',
  minutes: 12,
  level: 'intermediate',
  metrics: [
    { id: 'success', label: 'Checkouts completed', unit: 'pct', good: 'high' },
    { id: 'p99', label: 'Checkout p99', unit: 'ms', good: 'low' },
    { id: 'load', label: 'Load on shipping', unit: 'none', good: 'low' },
    { id: 'gor', label: 'Goroutines in checkout', unit: 'count', good: 'low' },
  ],
  legend: ['req', 'res', { kind: 'slow', label: 'slow call' }, 'retry', 'fail', { kind: 'ping', label: 'trial call' }, { kind: 'write', label: 'shipment row' }],
  goals: [
    { text: 'How a call with no timeout spreads an outage upstream', step: 0 },
    { text: 'Choosing timeouts and a fallback', step: 1 },
    { text: 'Why naive retries cause retry storms', step: 3 },
    { text: 'Exponential backoff with jitter, and retry budgets', step: 4 },
    { text: 'Circuit breakers: closed, open, half-open', step: 6 },
    { text: 'Half-open trial calls and a gradual ramp back', step: 7 },
    { text: 'Idempotency keys, deadlines, hedging and bulkheads', step: 8 },
  ],
  steps: [
    {
      short: 'No timeout',
      chapter: 'problem',
      title: 'Waiting forever',
      predict: { question: 'Shipping now takes 25 s per quote and checkout never gives up on a call. What happens to checkouts whose carts ship free and never need a quote?', hint: 'Think about what each waiting goroutine holds while it waits.' },
      body: [
        'Every checkout asks the shipping service for a quote. Today shipping\'s database is struggling and quotes take 25 seconds instead of 60 ms.',
        'Our checkout uses Go\'s default `http.Client`, which has **no timeout at all**. Each request\'s goroutine waits, holding its connection, its memory and the shopper. In minutes there are 12,000 of them, and checkout is too busy waiting to serve anything, even carts that ship for free.',
      ],
      callout: { kind: 'warn', text: 'A slow dependency is worse than a dead one: a dead one fails fast, a slow one quietly ties up everything that waits for it. This is how failures **cascade** upstream.' },
      metrics: { success: 31, p99: 25000, load: '1×', gor: 12000 },
      scene: {
        entities: {
          shoppers: shoppers({ tags: [{ text: 'spinners', tone: 'amber', icon: 'hourglass' }] }),
          checkout: checkout(0.97, { state: 'hot', tags: [{ text: '12k goroutines waiting', tone: 'red', icon: 'hourglass' }] }),
          shipping: shipping(0.9, { state: 'slow', tags: [{ text: '25 s per quote', tone: 'amber', icon: 'clock' }] }),
          tax: tax(),
        },
        links: early({ uc: { fail: 0.5 } }),
        flows: [
          { route: ['uc'], rate: 2, back: true },
          { route: ['cs'], rate: 1.5, kind: 'slow', back: true, speed: 0.3 },
          { route: ['ct'], rate: 0.6, back: true },
        ],
      },
    },
    {
      short: 'Timeout',
      chapter: 'solution',
      title: 'Give up on time, and have a plan B',
      body: [
        'Give every outgoing call a **timeout**. Shipping\'s normal p99 is about 400 ms, so we stop waiting at 600 ms and free the goroutine.',
        'Then degrade gracefully: if there is no quote, show a flat-rate estimate and settle the difference later. Checkout keeps working for everything else.',
        'Take the number from measurement, not a guess: read shipping\'s p99 off its latency histogram and revisit it when that changes. And count every timeout and fallback as a metric. A fallback that works silently can hide a broken dependency for days.',
      ],
      callout: { kind: 'tip', text: 'Set a timeout a little above the dependency\'s p99, and always below your own caller\'s timeout. Otherwise you keep working on answers nobody is waiting for.' },
      changes: ['+ 600 ms timeout on shipping calls', '+ Fallback: flat-rate estimate', '~ Goroutines 12,000 → 800'],
      metrics: { success: 98, p99: 650, load: '1×', gor: 800 },
      scene: {
        entities: {
          shoppers: shoppers(),
          checkout: checkout(0.4, { tags: [{ text: 'timeout 600 ms', icon: 'timer' }, { text: 'fallback: flat rate', tone: 'green' }] }),
          shipping: shipping(0.9, { state: 'slow', tags: [{ text: '25 s per quote', tone: 'amber', icon: 'clock' }] }),
          tax: tax(),
        },
        links: early({ cs: { fail: 0.6, label: '600 ms' } }),
        flows: [...base(), { route: ['cs'], rate: 1.5 }],
      },
      go: {
        code: `var shipping = &http.Client{Timeout: 2 * time.Second} // hard ceiling

func quote(ctx context.Context, cart Cart) (Quote, error) {
	ctx, cancel := context.WithTimeout(ctx, 600*time.Millisecond)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, quoteURL, cart.Body())
	if err != nil {
		return Quote{}, err
	}
	resp, err := shipping.Do(req)
	if err != nil {
		return flatRate(cart), nil // degrade: an estimate beats an error page
	}
	defer resp.Body.Close()
	var q Quote
	err = json.NewDecoder(resp.Body).Decode(&q)
	return q, err
}`,
        caption: '`http.Client.Timeout` is a ceiling for the whole exchange; `context.WithTimeout` sets this call\'s budget and also cancels when the shopper\'s own request is cancelled.',
        lesson: 'l3-http-client-production',
      },
    },
    {
      short: 'Retry once',
      chapter: 'technique',
      title: 'Retry the blips',
      body: [
        'Shipping is healthy again, but about 3% of calls still fail: a pod restarting, a connection reset, a brief `503`. Asking again a moment later almost always works, so one retry turns most of those failures into successes.',
        'Retry only what might succeed next time: timeouts, connection errors, `502`, `503`, `504`, and `429` after its `Retry-After`. A `400` or `404` will fail the same way forever.',
        'Before adding a retry loop, check what already retries. Many cloud SDKs, database drivers and service-mesh sidecars retry on their own, and two layers that each retry quietly multiply each other.',
      ],
      callout: { kind: 'warn', text: 'A retry repeats the request. If the request changes something, like buying a label, it must be safe to repeat. We will come back to that.' },
      changes: ['+ One retry on transient errors', '~ Completed checkouts 98% → 99.9%'],
      metrics: { success: 99.9, p99: 700, load: '1.03×', gor: 650 },
      scene: {
        ...healthy(),
        links: early({ cs: { fail: 0.05 } }),
        flows: [...base(), { route: ['cs'], rate: 1.6, back: true, pattern: ['req', 'req', 'req', 'req', 'retry'] }],
      },
    },
    {
      short: 'Retry storm',
      chapter: 'problem',
      title: 'When retries become the attack',
      predict: { question: 'Shipping is 20% over capacity, so some calls fail, and checkout retries every failure three times with no pause. Does shipping recover on its own?', hint: 'Count how many calls one failing checkout now sends.' },
      body: [
        'A flash sale pushes shipping past its capacity, and some calls fail. Someone had raised the retry count to three, with no pause. Each failing call now becomes four, so a service that was 20% over capacity now sees up to 4× its normal load. It can never catch up: the retries keep it down.',
        'It gets worse with layers. If the browser, the gateway and checkout each make up to 4 attempts, one click can become 4 × 4 × 4 = **64** calls at the bottom.',
      ],
      callout: { kind: 'warn', text: 'Retry at one layer only, usually the one closest to the failure, and let the others pass errors up.' },
      changes: ['~ 3 immediate retries per failure', '~ Load on shipping 1× → 4×', '− Completed checkouts 99.9% → 40%'],
      metrics: { success: 40, p99: 2400, load: '4×', gor: 5000 },
      scene: {
        entities: {
          shoppers: shoppers({ count: 12, sub: 'flash sale' }),
          checkout: checkout(0.9, { state: 'hot', tags: [{ text: 'retry ×3, no wait', tone: 'red', icon: 'replay' }] }),
          shipping: shipping(1, { state: 'hot', tags: [{ text: '4× normal load', tone: 'red', icon: 'alert' }] }),
          tax: tax(),
        },
        links: early({ cs: { fail: 0.7 } }),
        flows: [
          { route: ['uc'], rate: 3, back: true },
          { route: ['ct'], rate: 1, back: true },
          { route: ['cs'], rate: 6, pattern: ['req', 'retry', 'retry', 'retry'] },
        ],
      },
    },
    {
      short: 'Backoff',
      chapter: 'technique',
      title: 'Back off, and add jitter',
      body: [
        'Wait before retrying, and wait longer each time: about 100 ms, then 200, then 400, capped at 2 s. That is **exponential backoff**. It gives the struggling service room to recover.',
        'Backoff alone is not enough. If 5,000 checkouts failed at the same instant, they would all retry at the same instant too, in synchronised waves. **Jitter** spreads them out: sleep a random time between zero and the backoff.',
      ],
      callout: { kind: 'insight', text: 'With "full jitter" retries arrive as a thin, steady trickle instead of spikes. Cap the attempts too: three is plenty for most calls.' },
      changes: ['~ Retries wait 0–100, 0–200, 0–400 ms', '~ At most 3 attempts', '~ Load on shipping 4× → 1.4×'],
      metrics: { success: 93, p99: 1600, load: '1.4×', gor: 1500 },
      scene: {
        entities: {
          shoppers: shoppers({ count: 12, sub: 'flash sale' }),
          checkout: checkout(0.5, { tags: [{ text: 'backoff + jitter', icon: 'timer' }] }),
          shipping: shipping(0.8, { tags: [{ text: 'recovering', tone: 'amber', icon: 'trend' }] }),
          tax: tax(),
        },
        links: early({ cs: { fail: 0.15 } }),
        flows: [
          { route: ['uc'], rate: 3, back: true },
          { route: ['ct'], rate: 1, back: true },
          { route: ['cs'], rate: 2.2, back: true, pattern: ['req', 'req', 'req', 'retry'] },
        ],
      },
      go: {
        code: `func retry(ctx context.Context, attempts int, call func(context.Context) error) error {
	backoff := 100 * time.Millisecond
	var err error
	for i := range attempts {
		if err = call(ctx); err == nil || !retryable(err) {
			return err
		}
		if i == attempts-1 {
			break
		}
		sleep := rand.N(backoff) // full jitter: anywhere in [0, backoff)
		select {
		case <-time.After(sleep):
		case <-ctx.Done():
			return errors.Join(err, ctx.Err())
		}
		backoff = min(2*backoff, 2*time.Second)
	}
	return err
}`,
        caption: 'Capped exponential backoff with full jitter (`rand` is `math/rand/v2`). The `select` stops waiting as soon as the caller gives up, so a retry never outlives its request.',
        lesson: 'b7-rel-resilience-patterns',
      },
    },
    {
      short: 'Budget',
      chapter: 'technique',
      title: 'A budget for retries',
      body: [
        'Attempt caps limit retries per request, but in a big outage *every* request is retrying. A **retry budget** caps retries as a share of all traffic, say 10%.',
        'One simple version: every successful call adds 0.1 to a token pool, every retry spends 1. When the pool is empty, failures go straight back to the caller. When things are healthy you have plenty of retries; when everything fails, retries stop on their own.',
      ],
      callout: { kind: 'tip', text: 'A budget turns "retry three times" from a 4× load multiplier into at most about 1.1×.' },
      changes: ['+ Retry budget: ≤ 10% of calls', '~ Load on shipping 1.4× → 1.1×'],
      metrics: { success: 94, p99: 1300, load: '1.1×', gor: 1200 },
      scene: {
        entities: {
          shoppers: shoppers({ count: 12, sub: 'flash sale' }),
          checkout: checkout(0.45, { tags: [{ text: 'backoff + jitter', icon: 'timer' }, { text: 'retry budget 10%', icon: 'gauge' }] }),
          shipping: shipping(0.7, { tags: [{ text: 'recovering', tone: 'amber', icon: 'trend' }] }),
          tax: tax(),
        },
        links: early({ cs: { fail: 0.1 } }),
        flows: [
          { route: ['uc'], rate: 3, back: true },
          { route: ['ct'], rate: 1, back: true },
          { route: ['cs'], rate: 2, back: true, pattern: ['req', 'req', 'req', 'req', 'req', 'req', 'req', 'req', 'req', 'retry'] },
        ],
      },
    },
    {
      short: 'Breaker',
      chapter: 'solution',
      title: 'Circuit breaker: stop calling for a while',
      body: [
        'Then shipping goes fully down for a deploy gone wrong. Even with timeouts, every call wastes 600 ms learning what we already know. A **circuit breaker** watches the results: when more than half of the last 20 calls fail, it **opens** and fails calls instantly, without sending them.',
        'Keep one breaker per dependency, and export its state as a metric. Then the dashboard says *shipping breaker open* instead of showing a vague spike of errors. You can write a breaker yourself, take a small library, or let a service-mesh sidecar enforce it; what matters is that the thresholds come from real traffic.',
      ],
      callout: { kind: 'insight', text: 'Timeouts limit how long one call can hurt you. A breaker stops you hurting a service that is already down, and turns 600 ms failures into 1 ms fallbacks.' },
      changes: ['− Shipping down', '+ Breaker: open after 50% of 20 calls fail', '~ Failed calls take 1 ms, fallback shown'],
      metrics: { success: 98, p99: 90, load: '≈ 0×', gor: 600 },
      scene: {
        entities: {
          shoppers: shoppers(),
          checkout: checkout(0.25, { tags: [{ text: 'breaker OPEN', tone: 'red', icon: 'ban' }, { text: 'fallback: flat rate', tone: 'green' }] }),
          shipping: shipping(0, { state: 'down', tags: [{ text: 'down', tone: 'red', icon: 'alert' }] }),
          tax: tax(),
        },
        links: early({ cs: { style: 'cut', fail: 1 } }),
        flows: [...base()],
      },
    },
    {
      short: 'Half-open',
      chapter: 'technique',
      title: 'Half-open: test the water, then ramp',
      predict: { question: 'The breaker has been open for 10 seconds and shipping may be healthy again. What should the breaker do with the next calls?', hint: 'Sending everything at once is one option. What could go wrong with it?' },
      body: [
        'Ten seconds after opening, the breaker goes **half-open**. It lets a few trial calls through while every other caller still gets the fallback. If the trials fail, it opens again for another cool-down, often a longer one. If they succeed, it **closes**.',
        'Closing all at once is risky. Shipping has just restarted with cold caches and empty connection pools, and a full wave of traffic can knock it straight back over. So ramp: 10% of calls, then 25, 50 and 100 over a minute, watching the error rate at each stage.',
      ],
      callout: { kind: 'insight', text: 'A breaker is a tiny state machine: **closed** → **open** on too many failures, open → **half-open** after a cool-down, half-open → closed on success or back to open on failure. Log every transition and count it as a metric.' },
      changes: ['~ Breaker OPEN → HALF-OPEN after 10 s', '+ Trial calls probe shipping', '~ Traffic ramps 10% → 100%'],
      metrics: { success: 99.5, p99: 300, load: '0.1× → 1×', gor: 600 },
      scene: {
        entities: {
          shoppers: shoppers(),
          checkout: checkout(0.3, { tags: [{ text: 'breaker HALF-OPEN', tone: 'amber', icon: 'unlock' }, { text: 'ramp 10% → 100%', icon: 'trend' }] }),
          shipping: shipping(0.25, { state: 'new', tags: [{ text: 'restarted, cold caches', tone: 'amber', icon: 'refresh' }] }),
          tax: tax(),
        },
        links: early({ cs: { style: 'dashed' } }),
        flows: [
          ...base(),
          { route: ['cs'], rate: 0.5, kind: 'ping', bounce: true, speed: 0.6 },
          { route: ['cs'], rate: 0.5, back: true },
        ],
      },
    },
    {
      short: 'Twice?',
      chapter: 'case',
      title: 'Case: the label bought twice',
      predict: { question: 'Shipping buys the label, but its response is lost on the way back. Checkout times out and retries. How many labels does the merchant pay for?', hint: 'Shipping cannot tell a retry from a brand-new request unless something marks it.' },
      body: [
        'Shipping is back. A checkout asks it to create a shipment, which buys a paid label from the carrier. Shipping does it, but the response is lost on the way back. Checkout times out, retries, and the merchant pays for **two** labels.',
        'The fix is an **idempotency key**: checkout sends an `Idempotency-Key` header, set to the order id, on every attempt of the same operation. Shipping stores the key with the result under a unique constraint; a second attempt with the same key gets the first result back instead of a second label.',
      ],
      callout: { kind: 'tip', text: 'Doing an idempotent operation twice has the same effect as doing it once. Any call you may retry must either be naturally idempotent (GET, PUT, DELETE by id) or carry a key like this.' },
      changes: ['+ Idempotency-Key on create-shipment', '+ Unique key column in shipments db', '~ Duplicate attempts return the first result'],
      metrics: { success: 99.9, p99: 380, load: '1×', gor: 600 },
      scene: {
        ...healthy({ withKeys: true, ship: { tags: [{ text: 'key seen: replay', tone: 'green', icon: 'key' }] } }),
        flows: [
          ...base(),
          { route: ['cs'], rate: 1.4, back: true, pattern: ['req', 'req', 'retry'] },
          { route: ['sk'], rate: 0.6, kind: 'write' },
        ],
      },
      go: {
        code: `func (s *Store) CreateShipment(ctx context.Context, key string, sh Shipment) (int64, error) {
	var id int64
	err := s.db.QueryRowContext(ctx, \`
		INSERT INTO shipments (idem_key, order_id, address)
		VALUES ($1, $2, $3)
		ON CONFLICT (idem_key) DO NOTHING
		RETURNING id\`, key, sh.OrderID, sh.Address).Scan(&id)
	if errors.Is(err, sql.ErrNoRows) {
		// A retry of a request we already handled: return the first result.
		err = s.db.QueryRowContext(ctx,
			\`SELECT id FROM shipments WHERE idem_key = $1\`, key).Scan(&id)
	}
	return id, err
}`,
        caption: 'The database\'s unique constraint does the deduplication, so two concurrent retries cannot both win. In PostgreSQL, `ON CONFLICT DO NOTHING ... RETURNING` returns no row for a duplicate.',
        lesson: 'b2-api-pagination-idempotency',
      },
    },
    {
      short: 'Deadlines',
      chapter: 'technique',
      title: 'Deadlines travel with the request',
      body: [
        'The shopper\'s browser gives up after 3 seconds. If checkout has already spent 2.8 s on tax and stock checks, there is no point starting a fresh 600 ms shipping call: nobody will see the answer.',
        'So the request carries a **deadline**, and every hop spends from the same budget. Inside a Go process this is free: pass `ctx` everywhere and `context.WithTimeout` never extends a parent\'s deadline. Across the network you must send it: gRPC does this automatically, over HTTP you pass the remaining time in a header.',
        'A related trick fights the slow tail: a **hedged request**. If a read-only call has not answered by its p95, send a second copy to another replica and use whichever answers first. Hedge only idempotent reads, and cap it at a few percent extra traffic, or it becomes a retry storm of its own.',
      ],
      callout: { kind: 'insight', text: 'Before expensive work, check `ctx.Err()`. Work that cannot finish in time only adds load to a system that is already slow.' },
      changes: ['+ Remaining budget sent with each call', '~ No work started that cannot finish in time'],
      metrics: { success: 99.9, p99: 360, load: '1×', gor: 600 },
      scene: healthy({ withKeys: true, co: { tags: [{ text: 'deadline: 3 s total', icon: 'timer' }] }, ship: { tags: [{ text: 'budget left: 200 ms', tone: 'amber', icon: 'hourglass' }] } }),
    },
    {
      short: 'Bulkheads',
      chapter: 'technique',
      title: 'Bulkheads keep a leak in one compartment',
      body: [
        'Remember the first step, when slow shipping tied up every goroutine? Checkout can also cap how much of itself any one dependency may use: at most 50 calls in flight to shipping, 50 to tax. Ships use watertight compartments the same way, called **bulkheads**.',
        'When shipping slows down again, only its 50 slots fill up. Callers beyond that get the fallback at once, and tax, cart and browsing keep all their capacity.',
        'Shipping can protect itself from the other side by **shedding load**: once its own queue is full, it answers `503` with a `Retry-After` straight away instead of accepting work it would finish too late.',
      ],
      callout: { kind: 'tip', text: 'In Go a bulkhead is a buffered channel per dependency used as a semaphore, or a separate `http.Transport` with `MaxConnsPerHost` for each one.' },
      changes: ['+ 50 in-flight slots per dependency', '~ Slow shipping fills only its own slots', '~ Tax and browsing unaffected'],
      metrics: { success: 99, p99: 640, load: '1×', gor: 700 },
      scene: {
        entities: {
          shoppers: shoppers(),
          checkout: checkout(0.4, { tags: [{ text: 'shipping 50 / 50', tone: 'amber', icon: 'layers' }, { text: 'tax 4 / 50', tone: 'green', icon: 'layers' }] }),
          shipping: shipping(0.85, { state: 'slow', tags: [{ text: 'slow again', tone: 'amber', icon: 'clock' }] }),
          tax: tax(),
          keys: keys(),
        },
        links: links({ cs: { fail: 0.3 } }),
        flows: [
          { route: ['uc'], rate: 2.4, back: true },
          { route: ['ct'], rate: 1.4, back: true },
          { route: ['cs'], rate: 1, kind: 'slow', back: true, speed: 0.5 },
        ],
      },
    },
    {
      short: 'Recap',
      chapter: 'recap',
      title: 'Recap',
      body: [
        'Every remote call needs a timeout, set from measured latency, and a fallback you can see on a dashboard. Retry only transient errors, at one layer, with capped exponential backoff, jitter and a retry budget. A circuit breaker stops calls to a service that is down, probes it half-open and ramps traffic back. Idempotency keys make retries safe, deadlines stop work nobody will see, hedging trims the tail of reads, and bulkheads and load shedding keep one slow dependency from using all your capacity.',
        'All of this assumes you can *see* that shipping is slow. The next story, **Observability**, is about how you find out.',
      ],
      metrics: { success: 99.9, p99: 350, load: '1×', gor: 600 },
      scene: healthy({ withKeys: true }),
    },
  ],
  lessons: ['b7-rel-resilience-patterns', 'l4-timeouts', 'l3-http-client-production', 'l7-communication-resilience', 'b7-res-bulkheads-degradation', 'b2-api-pagination-idempotency'],
  goTakeaway:
    'In Go resilience starts with `context`: accept a `ctx` in every function that does I/O, derive per-call budgets with `context.WithTimeout`, and pass it to `http.NewRequestWithContext` and `QueryRowContext` so cancellation reaches the socket. Never use the zero-value `http.Client` for service calls; set `Timeout` and tune the `Transport`. Retries are a small loop with `math/rand/v2` jitter and a `select` on `ctx.Done()`, bulkheads are buffered channels, and a circuit breaker is a mutex-guarded state machine you can write in an afternoon or take from a small library.',
  thinking: {
    model: 'Every remote call is a bet that the other side answers in time. Decide up front how long you will wait, what you will show instead, and how much extra load you are willing to add when it does not answer.',
    questions: [
      'What does a caller hold (goroutine, connection, memory, a user) while it waits, and how many can wait at once?',
      'How long can we afford to wait, given the deadline of whoever is waiting on us?',
      'If this call fails, is a retry likely to succeed, and is it safe to repeat?',
      'Which layers already retry, and what is the worst-case multiplication end to end?',
      'When the dependency is fully down, what do users see, and how fast?',
      'How will we know a timeout, retry or fallback is firing in production?',
    ],
    approach: [
      'Draw the call chain and write each hop\'s measured p99 next to it.',
      'Set timeouts inside out: each hop below its caller\'s budget, a little above its own p99, and pass the deadline down.',
      'Choose a fallback per call: cached value, estimate, partial page or a clear error.',
      'Add retries at one layer only, for transient errors, with backoff, jitter and a budget; make writes idempotent first.',
      'Add a breaker and a bulkhead per dependency, then load test with the dependency slowed down and switched off.',
    ],
    rulesOfThumb: [
      'A slow dependency is more dangerous than a dead one; test with latency injected, not only with errors.',
      'Three attempts is plenty for most calls; a retry budget around 10% of traffic keeps outages from growing.',
      'Never retry a non-idempotent write without an idempotency key.',
      'Timeouts shrink as you go deeper: the outermost caller has the longest budget.',
    ],
    misconceptions: [
      { myth: 'More retries make a system more reliable.', reality: 'Retries help with rare blips. During overload they multiply load and keep the struggling service down; budgets and backoff are what make them safe.' },
      { myth: 'A generous timeout is the safe choice.', reality: 'Long timeouts let waiting work pile up until the caller runs out of goroutines or connections. Short, measured timeouts with a fallback fail fast and protect the caller.' },
    ],
    models: ['what-if-it-fails', 'assume-it-happens-twice', 'blast-radius'],
  },
  modelNote: 'A conceptual model: latencies, failure rates and goroutine counts are illustrative, retries and backoff are drawn slowed down, and the breaker thresholds are example values, not recommendations.',
}
