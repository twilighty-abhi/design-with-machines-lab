import type { Incident } from '../../types/practice.ts'
import type { Scene, SceneEntity, SceneFlow, SceneLink } from '../../types/story.ts'

// A Go checkout service reserves stock in an inventory service on every order.
// The mobile app retries failed orders; checkout retries failed reservations. Both retry at once.
type E = Partial<SceneEntity>

const shoppers = (x: E = {}): SceneEntity => ({ kind: 'users', x: -1, y: -14, count: 8, label: 'Shoppers', sub: 'app retries 3× on 5xx', ...x })
const checkout = (load: number, x: E = {}): SceneEntity => ({ kind: 'service', x: 0, y: -5, label: 'checkout', sub: 'Go, http.Client', go: 'http.Client', load, ...x })
const inventory = (load: number, x: E = {}): SceneEntity => ({ kind: 'service', x: 0, y: 4.5, label: 'inventory', sub: '6 replicas', load, ...x })
const invdb = (load: number, x: E = {}): SceneEntity => ({ kind: 'db', x: 8, y: 9, label: 'inventory db', sub: 'stock counts', load, ...x })

interface Opts {
  co?: E
  inv?: E
  db?: E
  coLoad?: number
  invLoad?: number
  dbLoad?: number
  /** share of shopper requests that fail */
  userFail?: number
  /** share of calls to inventory that fail */
  invFail?: number
  /** rate of retry packets checkout → inventory */
  retries?: number
  extra?: { entities?: Record<string, SceneEntity>; links?: Record<string, SceneLink>; flows?: SceneFlow[] }
}

const scene = (o: Opts): Scene => ({
  entities: {
    shoppers: shoppers(),
    checkout: checkout(o.coLoad ?? 0.4, o.co),
    inventory: inventory(o.invLoad ?? 1, o.inv),
    invdb: invdb(o.dbLoad ?? 0.6, o.db),
    ...o.extra?.entities,
  },
  links: {
    uc: { from: 'shoppers', to: 'checkout', fail: o.userFail ?? 0 },
    ci: { from: 'checkout', to: 'inventory', fail: o.invFail ?? 0 },
    id: { from: 'inventory', to: 'invdb' },
    ...o.extra?.links,
  },
  flows: [
    { route: ['uc'], rate: 2, back: true },
    { route: ['ci'], rate: 1.2, back: true },
    ...((o.retries ?? 0) > 0 ? [{ route: ['ci'], rate: o.retries ?? 0, kind: 'retry' as const }] : []),
    { route: ['id'], rate: 1.4, kind: 'write' as const },
    ...(o.extra?.flows ?? []),
  ],
})

const storm: Opts = {
  co: { tags: [{ text: 'retries 3× at once', tone: 'red', icon: 'replay' }] },
  inv: { state: 'hot', tags: [{ text: '12× normal calls', tone: 'red', icon: 'alert' }, { text: 'CPU 100%', tone: 'red', icon: 'gauge' }] },
  invLoad: 1,
  dbLoad: 0.7,
  userFail: 0.8,
  invFail: 0.85,
  retries: 6,
}

export const item: Incident = {
  id: 'retry-storm',
  kind: 'incident',
  title: 'The retry storm',
  blurb: 'Inventory was slow for ninety seconds. Twenty minutes later it still cannot get up. Why, and what stops it?',
  part: 'reliability',
  level: 'intermediate',
  minutes: 4,
  legend: ['req', 'res', { kind: 'retry', label: 'retried call' }, { kind: 'write', label: 'stock query' }, 'fail'],
  gauges: [
    { key: 'ok', label: 'Orders succeeding' },
    { key: 'load', label: 'Calls reaching inventory' },
    { key: 'cpu', label: 'Inventory CPU' },
    { key: 'p99', label: 'Checkout p99' },
  ],
  brief: [
    'Every order goes through the Go `checkout` service, which calls `inventory` to reserve stock. Normally that is about **800 calls a second**; inventory\'s six replicas handle up to about **1,500**. At 14:02 a deploy made one inventory query slow for ninety seconds. The deploy was rolled back at 14:04.',
    'It is now 14:25 and inventory is still at 100% CPU, receiving **9,600 calls a second**. Shopper traffic is normal. Checkout uses a 2-second timeout and retries a failed call **3 times, immediately**. The mobile app also retries a failed order **3 times, immediately**.',
  ],
  ask: 'What stops the storm?',
  start: {
    scene: scene(storm),
    values: { ok: ['14%', 'bad'], load: ['9.6k/s (12×)', 'bad'], cpu: ['100%', 'bad'], p99: ['8.1 s', 'bad'] },
  },
  options: [
    {
      text: 'Double inventory to 12 replicas',
      verdict: 'bad',
      title: 'The new replicas drown too',
      why: [
        'For a minute more calls succeed. Then the retries find the new capacity: every failure still turns into up to 16 calls (4 app attempts × 4 checkout attempts), so the load grows to fill whatever you add.',
        'The new pods start cold, with empty caches and pools still warming, so they fail first. Twelve replicas also open twice the connections to the inventory database, which is now the next thing to choke.',
      ],
      scene: scene({
        ...storm,
        inv: { sub: '12 replicas', state: 'hot', tags: [{ text: 'new pods cold', tone: 'amber', icon: 'clock' }, { text: 'CPU 97%', tone: 'red', icon: 'gauge' }] },
        dbLoad: 0.95,
        db: { state: 'hot', tags: [{ text: 'connections maxed', tone: 'red', icon: 'network' }] },
        invFail: 0.75,
        userFail: 0.75,
        retries: 7,
      }),
      values: { ok: ['21%', 'bad'], load: ['11.5k/s (14×)', 'bad'], cpu: ['97%', 'bad'], p99: ['6.4 s', 'bad'] },
      see: { story: 'timeouts-retries', step: 3 },
    },
    {
      text: 'Raise checkout\'s timeout from 2 s to 10 s so slow calls can finish',
      verdict: 'bad',
      title: 'Now checkout is drowning as well',
      why: [
        'Inventory is not slow because calls are cut short; it is slow because it has twelve times too much work. Waiting longer does not make that work smaller.',
        'Little\'s law: requests in flight = arrival rate × time each one waits. At the same rate, five times the wait means five times as many requests held open in checkout, each with a goroutine, buffers and a connection. Checkout\'s memory climbs, its own p99 explodes, and the failure has spread one layer up.',
      ],
      scene: scene({
        ...storm,
        co: { state: 'hot', tags: [{ text: '60k in flight', tone: 'red', icon: 'hourglass' }, { text: 'memory 92%', tone: 'red', icon: 'alert' }] },
        coLoad: 0.95,
        userFail: 0.9,
        invFail: 0.8,
        retries: 4,
      }),
      values: { ok: ['9%', 'bad'], load: ['7.2k/s (9×)', 'bad'], cpu: ['100%', 'bad'], p99: ['31 s', 'bad'] },
      see: { story: 'latency-throughput', step: 7 },
    },
    {
      text: 'Raise inventory\'s worker limit from 200 to 1,000 concurrent requests',
      verdict: 'bad',
      title: 'More workers, the same CPU',
      why: [
        'Inventory\'s CPU and database were already full. Letting five times as many requests run at once does not add CPU; it splits the same CPU five ways, adds lock and connection waits, and every request takes longer.',
        'Throughput stays flat or drops, latency rises, and more calls cross the 2-second timeout, which makes more retries. The concurrency limit was protecting inventory; raising it under overload removes the protection.',
      ],
      scene: scene({
        ...storm,
        inv: { state: 'hot', tags: [{ text: '1,000 workers', tone: 'amber', icon: 'users' }, { text: 'lock waits', tone: 'red', icon: 'lock' }] },
        dbLoad: 0.97,
        db: { state: 'hot', tags: [{ text: 'connection waits', tone: 'red', icon: 'hourglass' }] },
        invFail: 0.88,
        userFail: 0.85,
      }),
      values: { ok: ['10%', 'bad'], load: ['10.1k/s (13×)', 'bad'], cpu: ['100%', 'bad'], p99: ['9.0 s', 'bad'] },
      see: { story: 'go-goroutines-under-load', step: 8 },
    },
    {
      text: 'In checkout: exponential backoff with full jitter, a retry budget of 10% of calls, and a circuit breaker. Stop the app retrying 5xx on top',
      verdict: 'best',
      title: 'That is the fix: the storm runs out of fuel',
      why: [
        'The extra load was our own retries. Retries now wait a random time up to 100 ms, then 200 ms, 400 ms, so they spread out instead of arriving in waves. The budget caps retries at 10% of normal calls, so a failure can no longer multiply traffic. When most calls fail, the breaker opens and checkout fails fast with "try again in a moment" instead of calling at all.',
        'Calls reaching inventory fall to about 1,000 a second, below its capacity. It drains its backlog in under a minute and the breaker\'s probe calls start succeeding, so it closes. Only one layer retries now, and reservations carry an idempotency key, so a retried reservation cannot hold stock twice.',
        'Alert on the ratio of calls sent to shopper requests: a ratio above about 1.2 is a storm forming.',
      ],
      scene: scene({
        co: { tags: [{ text: 'backoff + jitter', tone: 'green', icon: 'timer' }, { text: 'breaker closed', tone: 'green', icon: 'check' }] },
        inv: { tags: [{ text: 'recovered', tone: 'green', icon: 'check' }] },
        invLoad: 0.58,
        dbLoad: 0.45,
        userFail: 0.02,
        invFail: 0.02,
        retries: 0.3,
      }),
      values: { ok: ['97%', 'good'], load: ['1.0k/s (1.25×)', 'good'], cpu: ['58%', 'good'], p99: ['240 ms', 'good'] },
      see: { story: 'timeouts-retries', step: 5 },
      go: {
        code: `func (c *Client) Reserve(ctx context.Context, r Reservation) error {
	backoff := 100 * time.Millisecond
	var err error
	for attempt := 1; ; attempt++ {
		err = c.breaker.Do(func() error { return c.call(ctx, r) }) // r.Key is an idempotency key
		if err == nil || !retryable(err) || attempt == 3 || !c.budget.Allow() {
			return err
		}
		sleep := time.Duration(rand.Int64N(int64(backoff))) // full jitter
		select {
		case <-time.After(sleep):
		case <-ctx.Done():
			return ctx.Err()
		}
		backoff *= 2
	}
}`,
        caption: 'At most three attempts, each retry spends from a shared budget, waits a random slice of a doubling backoff, and stops when the request\'s context ends. An open breaker returns an error at once without calling.',
        lesson: 'l7-communication-resilience',
      },
    },
    {
      text: 'Shed load at inventory: answer 429 at once above 1,500 calls a second',
      verdict: 'ok',
      title: 'Inventory survives, orders still fail',
      why: [
        'Load shedding is a good habit: inventory now serves 1,500 calls a second well instead of 9,600 badly, and its CPU comes down from 100%.',
        'But the callers still retry every 429 immediately, so the flood keeps coming and most of it is rejected. Inventory is protected; shoppers are not. Shedding belongs next to client-side backoff and budgets, not instead of them.',
      ],
      scene: scene({
        ...storm,
        inv: { tags: [{ text: '429 above 1.5k/s', tone: 'amber', icon: 'ban' }, { text: 'CPU 82%', tone: 'amber', icon: 'gauge' }] },
        invLoad: 0.82,
        invFail: 0.55,
        userFail: 0.5,
        retries: 6,
      }),
      values: { ok: ['48%', 'warn'], load: ['9.4k/s sent, 1.5k served', 'warn'], cpu: ['82%', 'warn'], p99: ['1.9 s', 'warn'] },
      see: { story: 'rate-limiting', step: 8 },
    },
  ],
  thinking: [
    'Is this real demand, or our own retries? Compare calls arriving at inventory with requests from shoppers.',
    'How many layers retry, and what do their attempt counts multiply to?',
    'The original cause was rolled back. Why has the system not recovered on its own?',
    'Does this change reduce the work arriving, or only make room for more of it?',
    'When a dependency is clearly down, what should a caller do instead of calling again?',
  ],
  takeaway: 'Retries without backoff, jitter and a budget turn a short blip into a self-sustaining overload. Fix it at the callers: spread retries out, cap how many there are, retry at one layer only, and stop calling a dependency that is clearly failing.',
  lessons: ['b7-rel-resilience-patterns', 'l7-communication-resilience', 'l3-http-client-production', 'b7-res-bulkheads-degradation'],
}
