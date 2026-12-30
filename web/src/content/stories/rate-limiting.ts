import type { Scene, SceneEntity, SceneLink, Story } from '../../types/story.ts'

// --- scene helpers (local to this story) -----------------------------------
// A public translation API. App users send short texts; a partner runs a batch job.
const users = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'users', x: -6, y: -11, count: 8, label: 'App users', sub: 'many keys, low rate', ...extra,
})
const partner = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'job', x: 6, y: -14, label: 'Partner batch job', sub: 'one API key', ...extra,
})
const gw = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'gateway', x: 0, y: -4, label: 'API gateway', sub: 'Go reverse proxy', ...extra,
})
const api = (load: number, extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'server', x: 0, y: 3, label: 'Translate API', sub: 'model workers', go: 'http.Server', load, ...extra,
})
const bucket = (x: number, label: string, count: number, extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'channel', x, y: -4, label, sub: '40 tokens, +20/s', count, capacity: 8, ...extra,
})
const limiterTag = { text: '20/s per key', icon: 'gauge' as const }

const oneGwLinks = (extra: Record<string, Partial<SceneLink>> = {}): Record<string, SceneLink> => ({
  ug: { from: 'users', to: 'gw', ...extra.ug },
  pg: { from: 'partner', to: 'gw', ...extra.pg },
  ga: { from: 'gw', to: 'api', ...extra.ga },
})
// Users pass; the partner's flood mostly bounces off the gateway.
const limitedFlows = (partnerRate = 5) => [
  { route: ['ug', 'ga'], rate: 2.4, back: true },
  { route: ['pg'], rate: partnerRate, kind: 'fail' as const },
  { route: ['pg', 'ga'], rate: 0.5, back: true },
]
const limited = (gwExtra: Partial<SceneEntity> = {}, partnerRate = 5): Scene => ({
  entities: {
    users: users(),
    partner: partner({ tags: [{ text: '3,000 req/s', tone: 'red', icon: 'zap' }] }),
    gw: gw({ tags: [limiterTag], ...gwExtra }),
    api: api(0.42),
  },
  links: oneGwLinks(),
  flows: limitedFlows(partnerRate),
})

// Two gateways with a shared counter store between them.
const twoGw = (o: { gw?: Partial<SceneEntity>; gw2?: Partial<SceneEntity>; redis?: Partial<SceneEntity> | null; api?: number; partnerTag?: string; partnerTone?: 'red' | 'amber' | 'green' } = {}): Scene['entities'] => {
  const e: Scene['entities'] = {
    users: users(),
    partner: partner({ tags: [{ text: o.partnerTag ?? '3,000 req/s', tone: o.partnerTone ?? 'red', icon: 'zap' }] }),
    lb: { kind: 'lb', x: 2, y: -9, label: 'Load balancer' },
    gw: gw({ x: -6, y: -2, label: 'Gateway 1', tags: [limiterTag], ...o.gw }),
    gw2: gw({ x: 6, y: -2, label: 'Gateway 2', tags: [limiterTag], ...o.gw2 }),
    api: api(o.api ?? 0.42, { y: 5 }),
  }
  if (o.redis !== null) e.redis = { kind: 'kv', x: 0, y: -1, label: 'Redis', sub: 'shared counters', ...o.redis }
  return e
}
const twoGwLinks = (withRedis: boolean): Record<string, SceneLink> => ({
  ul: { from: 'users', to: 'lb' },
  pl: { from: 'partner', to: 'lb' },
  l1: { from: 'lb', to: 'gw' },
  l2: { from: 'lb', to: 'gw2' },
  g1a: { from: 'gw', to: 'api' },
  g2a: { from: 'gw2', to: 'api' },
  ...(withRedis ? { r1: { from: 'gw', to: 'redis' }, r2: { from: 'gw2', to: 'redis' } } : {}),
})

export const story: Story = {
  id: 'rate-limiting',
  part: 'reliability',
  title: 'Rate Limiting',
  summary: 'Token buckets and windows that keep one noisy client from taking everyone down.',
  minutes: 11,
  level: 'intermediate',
  metrics: [
    { id: 'noisy', label: 'Noisiest client sends', unit: 'rps' },
    { id: 'rejected', label: 'Rejected (429 / 503)', unit: 'rps' },
    { id: 'p95', label: 'p95 for everyone else', unit: 'ms', good: 'low' },
    { id: 'cpu', label: 'API CPU', unit: 'pct', good: 'low' },
  ],
  legend: ['req', 'res', { kind: 'slow', label: 'slow answer' }, { kind: 'fail', label: 'rejected (429)' }, { kind: 'write', label: 'counter update' }, { kind: 'heavy', label: 'batch document' }],
  goals: [
    { text: 'Why shared capacity needs a fairness rule', step: 0 },
    { text: 'How a token bucket allows bursts but caps the average', step: 2 },
    { text: 'Fixed windows, sliding windows and leaky buckets', step: 3 },
    { text: 'Keeping one budget across many gateways', step: 5 },
    { text: '429 and Retry-After: telling clients how to behave', step: 6 },
    { text: 'Layered limits per user, tenant and endpoint, weighted by cost', step: 7 },
    { text: 'Shedding low-priority work when everyone spikes', step: 8 },
    { text: 'Rolling limits out in shadow mode, and where they stop helping', step: 9 },
  ],
  steps: [
    {
      short: 'One loop',
      chapter: 'problem',
      title: 'One loop, everyone waits',
      body: [
        'A partner\'s nightly batch job has a bug: when a translation fails, it retries at once, forever. It now sends 3,000 requests a second with one API key.',
        'Our Go translate API has no idea who is asking. It works through requests in arrival order, so app users wait behind the flood. Their p95 goes from 120 ms to over 4 seconds, and many simply time out.',
      ],
      callout: { kind: 'warn', text: 'Nobody attacked us. One client just took more than its share, and nothing stopped it.' },
      metrics: { noisy: 3000, rejected: 0, p95: 4200, cpu: 98 },
      scene: {
        entities: {
          users: users({ tags: [{ text: 'timing out', tone: 'amber', icon: 'hourglass' }] }),
          partner: partner({ tags: [{ text: '3,000 req/s', tone: 'red', icon: 'zap' }] }),
          api: api(0.98, { state: 'hot', tags: [{ text: '91% one client', tone: 'red', icon: 'alert' }] }),
        },
        links: {
          ua: { from: 'users', to: 'api', via: [[-6, -4], [-2, -4]], fail: 0.3 },
          pa: { from: 'partner', to: 'api', via: [[6, -4], [2, -4]] },
        },
        flows: [
          { route: ['ua'], rate: 1.2, kind: 'slow', back: true },
          { route: ['pa'], rate: 6, back: true },
        ],
      },
    },
    {
      short: 'Budgets',
      chapter: 'solution',
      title: 'A budget per client, enforced at the door',
      body: [
        'Put a **rate limiter** in the gateway in front of the API. Each client gets a budget, here 20 requests a second. The gateway needs a key to count against: the API key when there is one, the user id after login, and the client IP for anonymous traffic.',
        'Requests within budget pass. The rest get `429 Too Many Requests` straight from the gateway, before they cost the API any CPU.',
      ],
      callout: { kind: 'tip', text: 'IP addresses are a weak key: thousands of mobile users can share one carrier IP, and one attacker can rotate through many. Prefer authenticated identities when you have them.' },
      changes: ['+ Gateway with per-key limiter', '~ Partner capped at 20 req/s', '~ API CPU 98% → 42%'],
      metrics: { noisy: 3000, rejected: 2980, p95: 140, cpu: 42 },
      scene: limited(),
    },
    {
      short: 'Token bucket',
      chapter: 'technique',
      title: 'How it counts: the token bucket',
      predict: { question: 'A bucket holds 40 tokens and refills at 20 per second. A client that has been idle sends 100 requests in the same instant. How many pass?', hint: 'An idle bucket is full.' },
      body: [
        'Each key gets a bucket that holds up to 40 tokens and refills at 20 per second. A request takes one token; an empty bucket means 429.',
        'App users barely dent their buckets. The partner empties its bucket in a few milliseconds and from then on gets exactly the refill rate. Two numbers, easy to explain: the **size** allows short bursts, the **refill rate** caps the long-run average.',
      ],
      callout: { kind: 'insight', text: 'A bucket does not need a timer. Store the token count and the last time you looked; on each request, add the tokens earned since then.' },
      changes: ['+ One bucket per API key', '~ App bucket 7 / 8 full, partner 0 / 8'],
      metrics: { noisy: 3000, rejected: 2980, p95: 140, cpu: 42 },
      scene: {
        ...limited({}, 3),
        entities: {
          ...limited().entities,
          bu: bucket(-10, 'bucket: app key', 7),
          bp: bucket(8, 'bucket: partner', 0, { state: 'hot', tags: [{ text: 'empty', tone: 'red' }] }),
        },
      },
      go: {
        code: `type Bucket struct {
	mu     sync.Mutex
	tokens float64
	max    float64
	rate   float64 // tokens added per second
	last   time.Time
}

func (b *Bucket) Allow(now time.Time) bool {
	b.mu.Lock()
	defer b.mu.Unlock()
	earned := now.Sub(b.last).Seconds() * b.rate
	b.tokens = min(b.max, b.tokens+earned)
	b.last = now
	if b.tokens < 1 {
		return false
	}
	b.tokens--
	return true
}`,
        caption: 'A token bucket from scratch. Passing `now` in, rather than calling `time.Now()` inside, makes it easy to test with a fake clock.',
        lesson: 'b5-scale-rate-limiting',
      },
    },
    {
      short: 'Windows',
      chapter: 'technique',
      title: 'Other ways to count',
      predict: { question: 'The limit is 100 requests per calendar minute, reset at :00. What is the most a client can get through inside one real second?', hint: 'Look at the moments either side of :00.' },
      body: [
        'A **fixed window** counts requests per calendar minute and resets at :00. It is one counter per key, but edges leak: 100 requests at 11:59:59.5 and 100 more at 12:00:00.5 is 200 in one second against a limit of 100 a minute.',
        'A **sliding window log** stores every request time and counts the last 60 s exactly, at the cost of memory per request. A **sliding window counter** estimates it from two fixed windows: at 12:00:15 with 80 last minute and 30 so far, it counts 30 + 80 × 0.75 = 90.',
        'A **leaky bucket** queues requests and lets them out at a steady pace. It smooths bursts instead of rejecting them, which suits a fragile downstream such as a partner\'s API.',
      ],
      callout: { kind: 'tip', text: 'Most gateways use a token bucket or a sliding window counter: both are cheap and neither has the double-burst edge.' },
      changes: ['~ Comparing fixed window, sliding window and leaky bucket'],
      metrics: { noisy: 3000, rejected: 2980, p95: 140, cpu: 42 },
      scene: {
        entities: {
          ...limited().entities,
          edge: { kind: 'note', x: 9, y: -4, label: 'fixed window edge', sub: '100 at :59 + 100 at :00' },
        },
        links: oneGwLinks(),
        flows: limitedFlows(3),
      },
    },
    {
      short: 'Many gateways',
      chapter: 'problem',
      title: 'Two gateways, two budgets',
      predict: { question: 'Two gateways each keep their own 20-per-second bucket in memory, and the balancer spreads the partner\'s requests evenly. How many requests per second get through?' },
      body: [
        'Traffic grows, so we run the gateway as several copies behind a load balancer. Each copy keeps its buckets in its own memory.',
        'The partner\'s requests are spread across both copies, and each one happily allows 20 a second. With N gateways, a client gets up to N times its limit, and the number changes every time we scale.',
      ],
      callout: { kind: 'warn', text: 'A limit that depends on how many copies you run is not a limit.' },
      changes: ['+ Second gateway behind a load balancer', '− Each gateway counts alone', '~ Partner gets 40 req/s, not 20'],
      metrics: { noisy: 3000, rejected: 2960, p95: 150, cpu: 44 },
      scene: {
        entities: twoGw({
          redis: null,
          gw: { tags: [{ text: 'partner: 20/s ok', tone: 'amber' }] },
          gw2: { tags: [{ text: 'partner: 20/s ok', tone: 'amber' }] },
          api: 0.44,
        }),
        links: twoGwLinks(false),
        flows: [
          { route: ['ul', ['l1', 'l2']], pick: 'rr', rate: 2.4, back: true },
          { route: ['pl', ['l1', 'l2']], pick: 'rr', rate: 4, kind: 'fail' },
          { route: ['g1a'], rate: 1.2, back: true },
          { route: ['g2a'], rate: 1.2, back: true },
        ],
      },
    },
    {
      short: 'Shared store',
      chapter: 'solution',
      title: 'One budget in a shared store',
      body: [
        'Move the counters into a fast shared store, usually Redis. For each request the gateway runs one atomic operation: increment the key\'s counter for this window and read the total, or run a small Lua script that updates a token bucket. Atomic matters: two gateways must never both read 19 and both allow the 20th.',
        'The cost is one network round trip per request, typically well under a millisecond inside a region. Some systems trade accuracy for speed by counting locally and syncing to the store every second.',
      ],
      callout: { kind: 'warn', text: 'Decide what happens when the store is down. **Fail open** (allow everything) keeps the API up but unprotected; **fail closed** protects it but rejects everyone. Many teams fail open with a generous local limit as a backstop.' },
      changes: ['+ Redis holds every bucket', '~ Gateways do one atomic update per request', '~ Partner back to 20 req/s total'],
      metrics: { noisy: 3000, rejected: 2980, p95: 141, cpu: 42 },
      scene: {
        entities: twoGw({ redis: { state: 'new', tags: [{ text: 'atomic INCR', icon: 'hash' }] } }),
        links: twoGwLinks(true),
        flows: [
          { route: ['ul', ['l1', 'l2']], pick: 'rr', rate: 2.4, back: true },
          { route: ['pl', ['l1', 'l2']], pick: 'rr', rate: 4, kind: 'fail' },
          { route: ['r1'], kind: 'write', rate: 1.5, bounce: true },
          { route: ['r2'], kind: 'write', rate: 1.5, bounce: true },
          { route: ['g1a'], rate: 1.2, back: true },
          { route: ['g2a'], rate: 1.2, back: true },
        ],
      },
    },
    {
      short: 'Retry-After',
      chapter: 'technique',
      title: 'Tell clients when to come back',
      body: [
        'A useful 429 says what to do next. `Retry-After: 1` tells the client how many seconds to wait. Many APIs also send the limit and what is left, often as `X-RateLimit-Limit` and `X-RateLimit-Remaining`; an IETF draft defines standard `RateLimit` fields for the same idea.',
        'The partner\'s engineers read the headers, fix their loop to honour `Retry-After` and back off. Their job now runs at 20 a second and finishes overnight as before, without hurting anyone.',
      ],
      callout: { kind: 'tip', text: 'Publish your limits in the API docs and offer higher tiers for clients that really need more. A limit nobody can see feels like an outage.' },
      changes: ['+ Retry-After and limit headers', '~ Partner honours them: 3,000 → 20 req/s', '~ Rejections near zero'],
      metrics: { noisy: 20, rejected: 0, p95: 130, cpu: 40 },
      scene: {
        entities: twoGw({ partnerTag: '20 req/s', partnerTone: 'green', api: 0.4 }),
        links: twoGwLinks(true),
        flows: [
          { route: ['ul', ['l1', 'l2']], pick: 'rr', rate: 2.4, back: true },
          { route: ['pl', ['l1', 'l2']], pick: 'rr', rate: 0.8, back: true },
          { route: ['r1'], kind: 'write', rate: 1, bounce: true },
          { route: ['r2'], kind: 'write', rate: 1, bounce: true },
          { route: ['g1a'], rate: 1.4, back: true },
          { route: ['g2a'], rate: 1.4, back: true },
        ],
      },
      go: {
        code: `type limiters struct {
	mu sync.Mutex
	m  map[string]*rate.Limiter
}

func (l *limiters) get(key string) *rate.Limiter {
	l.mu.Lock()
	defer l.mu.Unlock()
	if _, ok := l.m[key]; !ok {
		l.m[key] = rate.NewLimiter(20, 40) // 20 per second, bursts of 40
	}
	return l.m[key]
}

func (l *limiters) wrap(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !l.get(r.Header.Get("X-API-Key")).Allow() {
			w.Header().Set("Retry-After", "1")
			http.Error(w, "rate limit exceeded", http.StatusTooManyRequests)
			return
		}
		next.ServeHTTP(w, r)
	})
}`,
        caption: 'Per-key middleware with `golang.org/x/time/rate`, which is a token bucket. In production, evict idle keys so the map does not grow forever, and fall back to the client IP when there is no key.',
        lesson: 'l5-rate-limiting',
      },
    },
    {
      short: 'Tenants',
      chapter: 'case',
      title: 'Case: one customer, five thousand users',
      body: [
        'A business customer rolls our API out to 5,000 employees. Each one stays well under the per-user limit, but together they use 65% of our capacity every morning, and other customers slow down.',
        'Per-user limits cannot see this. So we **layer** limits: per user, per **tenant** (customer account, sized by their plan), per endpoint, and one global ceiling. A request must pass every layer.',
      ],
      callout: { kind: 'insight', text: 'Not every request costs the same. Charge tokens by cost: a 10-page document might take 50 tokens where a sentence takes 1. With `x/time/rate` that is `AllowN(now, n)`.' },
      changes: ['+ Per-tenant quota by plan', '+ Cost-weighted tokens for documents', '~ Big tenant capped at its plan'],
      metrics: { noisy: 1800, rejected: 600, p95: 150, cpu: 58 },
      scene: {
        entities: {
          ...twoGw({ api: 0.58, gw: { tags: [{ text: 'per user', icon: 'user' }, { text: 'per tenant', icon: 'users' }] }, gw2: { tags: [{ text: 'per user', icon: 'user' }, { text: 'per tenant', icon: 'users' }] } }),
          partner: { kind: 'users', x: 7, y: -16, count: 12, label: 'Tenant: Inkwell', sub: '5,000 employees', tags: [{ text: 'plan: 1,200/s', tone: 'amber', icon: 'gauge' }] },
        },
        links: twoGwLinks(true),
        flows: [
          { route: ['ul', ['l1', 'l2']], pick: 'rr', rate: 2, back: true },
          { route: ['pl', ['l1', 'l2']], pick: 'rr', rate: 3.5, pattern: ['req', 'req', 'heavy'], back: true },
          { route: ['pl', ['l1', 'l2']], pick: 'rr', rate: 1.2, kind: 'fail' },
          { route: ['r1'], kind: 'write', rate: 1.5, bounce: true },
          { route: ['r2'], kind: 'write', rate: 1.5, bounce: true },
          { route: ['g1a'], rate: 1.6, back: true },
          { route: ['g2a'], rate: 1.6, back: true },
        ],
      },
    },
    {
      short: 'Shed load',
      chapter: 'case',
      title: 'Case: everyone at once',
      body: [
        'A big news event breaks in five languages. Every client is within its limits, but the total is still more than the API can serve. Rate limits are about fairness between clients; they do not help when *everyone* is busy.',
        'Now **load shedding** decides what to drop. Batch document jobs get `503` with `Retry-After` first, so short interactive translations keep working. Failing some requests on purpose beats failing all of them by accident.',
      ],
      callout: { kind: 'tip', text: 'Shed by priority, and shed early: rejecting at the gateway costs microseconds, while a request that times out deep inside has already used everything.' },
      changes: ['+ Concurrency cap per priority class', '− Batch documents shed with 503', '~ Interactive traffic keeps its p95'],
      metrics: { noisy: 1200, rejected: 4000, p95: 380, cpu: 85 },
      scene: {
        entities: {
          ...twoGw({
            api: 0.85,
            partnerTag: 'batch docs',
            partnerTone: 'amber',
            gw: { tags: [{ text: 'shedding batch', tone: 'amber', icon: 'filter' }] },
            gw2: { tags: [{ text: 'shedding batch', tone: 'amber', icon: 'filter' }] },
          }),
          users: users({ count: 12, sub: 'news spike', tags: [{ text: 'interactive first', tone: 'green' }] }),
        },
        links: twoGwLinks(true),
        flows: [
          { route: ['ul', ['l1', 'l2']], pick: 'rr', rate: 4.5, back: true },
          { route: ['pl', ['l1', 'l2']], pick: 'rr', rate: 3, kind: 'heavy' },
          { route: ['l1'], rate: 1, kind: 'fail' },
          { route: ['l2'], rate: 1, kind: 'fail' },
          { route: ['g1a'], rate: 2.2, back: true },
          { route: ['g2a'], rate: 2.2, back: true },
        ],
      },
      go: {
        code: `func shed(limit int, next http.Handler) http.Handler {
	slots := make(chan struct{}, limit)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		select {
		case slots <- struct{}{}:
			defer func() { <-slots }()
			next.ServeHTTP(w, r)
		default:
			w.Header().Set("Retry-After", "5")
			http.Error(w, "busy, try again soon", http.StatusServiceUnavailable)
		}
	})
}

// Batch routes get far fewer slots than interactive ones.
// mux.Handle("POST /v1/documents", shed(20, docs))
// mux.Handle("POST /v1/translate", shed(400, translate))`,
        caption: 'A buffered channel as a semaphore: a full channel means "no slot free", and `select` with `default` rejects at once instead of queueing.',
        lesson: 'b5-traffic-load-shedding',
      },
    },
    {
      short: 'Roll out',
      chapter: 'technique',
      title: 'Ship a limit in shadow mode first',
      body: [
        'Turning on a new limit is a change that can break paying customers, so roll it out like code. Start in **shadow mode**: the gateway computes the decision and logs "would have rejected" with the key, tenant and endpoint, but lets the request through. A week of that data shows who would be hit, and whether the limit is wrong or the client is.',
        'Then warn the affected customers, enforce for a small share of keys, and watch the dashboards: 429s per key and per tenant, rejected share of total traffic, p95 for everyone else, and the limiter store\'s latency. Keep limits in config you can change at runtime, so a mistake is a one-minute fix, not a deploy.',
        'Know where a limiter stops helping. Strict per-account and per-IP limits on login and password reset slow down credential stuffing. But a flood large enough to fill your network link never reaches the gateway in a usable state; that needs filtering at the edge, from a CDN or the cloud provider, before the traffic reaches you.',
      ],
      callout: { kind: 'tip', text: 'Alert on a sudden rise in 429s for one big tenant. It is often a bug on their side, and a quick email saves a support escalation.' },
      changes: ['+ Shadow mode: log, do not reject', '+ 429 dashboards per key and tenant', '+ Strict limits on login endpoints', '~ Limits in runtime config'],
      metrics: { noisy: 20, rejected: 0, p95: 130, cpu: 40 },
      scene: {
        entities: {
          ...twoGw({
            partnerTag: '20 req/s',
            partnerTone: 'green',
            api: 0.4,
            gw: { tags: [{ text: 'shadow: log only', tone: 'violet', icon: 'eye' }] },
            gw2: { tags: [{ text: 'login: 5/min/acct', icon: 'lock' }] },
          }),
          mon: { kind: 'monitor', x: 11, y: 6, label: 'limit dashboard', sub: '429s by key, tenant', state: 'new', tags: [{ text: 'would reject: 3 keys', icon: 'eye' }] },
        },
        links: { ...twoGwLinks(true), gm: { from: 'gw2', to: 'mon', style: 'dashed' } },
        flows: [
          { route: ['ul', ['l1', 'l2']], pick: 'rr', rate: 2.4, back: true },
          { route: ['pl', ['l1', 'l2']], pick: 'rr', rate: 0.8, back: true },
          { route: ['r1'], kind: 'write', rate: 1, bounce: true },
          { route: ['r2'], kind: 'write', rate: 1, bounce: true },
          { route: ['g1a'], rate: 1.4, back: true },
          { route: ['g2a'], rate: 1.4, back: true },
          { route: ['gm'], kind: 'req', rate: 0.5 },
        ],
      },
    },
    {
      short: 'Recap',
      chapter: 'recap',
      title: 'Recap',
      body: [
        'Give every client a budget keyed by who they are, and reject the excess early with 429 and `Retry-After`. Token buckets allow bursts and cap the average; sliding windows avoid the fixed window\'s edge; leaky buckets smooth output. Across many gateways, keep one budget in a shared store with atomic updates, and layer limits per user, tenant, endpoint and globally. When everyone spikes, shed low-priority work first. Roll new limits out in shadow mode, watch 429s per key and tenant, and stop volumetric floods at the edge, not in the gateway.',
        'A limiter protects you from callers. The next story, **Timeouts & Retries**, is about being a good caller when the service you depend on is in trouble.',
      ],
      metrics: { noisy: 20, rejected: 0, p95: 130, cpu: 40 },
      scene: {
        entities: twoGw({ partnerTag: '20 req/s', partnerTone: 'green', api: 0.4 }),
        links: twoGwLinks(true),
        flows: [
          { route: ['ul', ['l1', 'l2']], pick: 'rr', rate: 2.4, back: true },
          { route: ['pl', ['l1', 'l2']], pick: 'rr', rate: 0.8, back: true },
          { route: ['r1'], kind: 'write', rate: 1, bounce: true },
          { route: ['r2'], kind: 'write', rate: 1, bounce: true },
          { route: ['g1a'], rate: 1.4, back: true },
          { route: ['g2a'], rate: 1.4, back: true },
        ],
      },
    },
  ],
  lessons: ['b5-scale-rate-limiting', 'l5-rate-limiting', 'b8-design-rate-limiter', 'b5-traffic-load-shedding', 'b3-access-redis-caching'],
  goTakeaway:
    'In Go a rate limiter is usually `golang.org/x/time/rate`: one `*rate.Limiter` per key in a mutex-guarded map, `Allow()` in a middleware for reject-now, `Wait(ctx)` in clients that should slow themselves down instead, and `AllowN` for cost-weighted requests. The middleware writes `429` with a `Retry-After` header and never touches the handler. For a shared limit across replicas the same logic moves into an atomic Redis operation, and load shedding is a buffered channel used as a semaphore with a non-blocking `select`.',
  thinking: {
    model: 'Capacity is shared, so someone must decide who gets it. A rate limit is a fairness rule keyed by identity; load shedding is a priority rule for when the total is too much. Reject early, cheaply, and with instructions.',
    questions: [
      'What is the scarce resource, and what does one request of each kind cost?',
      'Who is the "client": an API key, a user, a tenant, an IP? Which key cannot be faked or shared?',
      'Should excess be rejected now, queued and smoothed, or slowed down by the client itself?',
      'Where is the count kept, and what happens when that store is slow or down?',
      'How will a client know it was limited and when to come back?',
    ],
    approach: [
      'Estimate capacity, then divide it into per-key and per-tenant budgets with headroom.',
      'Pick the algorithm: token bucket for bursts with a capped average, sliding window counter for simple per-period quotas, leaky bucket to protect a fragile downstream.',
      'Put the limiter at the earliest point that knows the identity, and share counters if there are many copies.',
      'Return 429 with Retry-After for fairness and 503 for overload, and decide fail-open or fail-closed.',
      'Roll out in shadow mode, measure who would be hit, then enforce gradually.',
    ],
    rulesOfThumb: [
      'Prefer authenticated identities over IP addresses as the limit key.',
      'Weight requests by cost when costs differ by orders of magnitude.',
      'Fail open with a local backstop limit unless the protected thing is fragile or security-sensitive.',
      'A limiter gives fairness, not capacity: if everyone is within limits and you are still overloaded, shed by priority.',
    ],
    misconceptions: [
      { myth: 'Rate limiting protects you from DDoS attacks.', reality: 'It handles abusive or buggy clients. Floods that saturate the network must be filtered upstream, at the edge.' },
      { myth: 'A limit of 20 per second per gateway is a limit of 20 per second.', reality: 'With N gateways counting alone, a client can get N times the limit. Shared or coordinated counters are needed for a real budget.' },
    ],
    models: ['everything-is-a-queue', 'blast-radius', 'think-like-an-attacker'],
  },
  modelNote: 'A conceptual model: request rates, limits and latencies are illustrative, the scene is slowed down so packets can be followed, and two gateways stand in for any number.',
}
