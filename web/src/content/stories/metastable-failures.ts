import type { Scene, SceneEntity, SceneLink, SceneTag, Story } from '../../types/story.ts'

// --- scene helpers (local to this story) -----------------------------------
// A food-delivery menu API: phones ask for restaurant menus. Three Go servers behind a load
// balancer read through a cache; misses go to Postgres. Later the fleet is split into cells.
const users = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'users', x: -1, y: -15, count: 8, label: 'Mobile apps', sub: 'retry on timeout', ...extra,
})
const lb = (extra: Partial<SceneEntity> = {}): SceneEntity => ({ kind: 'lb', x: 0, y: -9, label: 'Load balancer', ...extra })
const api = (x: number, name: string, load: number, extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'server', x, y: -3, label: name, sub: 'menu API', go: 'http.Server', load, ...extra,
})
const cache = (extra: Partial<SceneEntity> = {}): SceneEntity => ({ kind: 'cache', x: -1, y: 5, label: 'Menu cache', sub: 'hit rate 95%', load: 0.3, ...extra })
const db = (extra: Partial<SceneEntity> = {}): SceneEntity => ({ kind: 'db', x: -1, y: 12, label: 'Postgres', sub: 'menus · cap ~1.5k qps', load: 0.2, ...extra })

type PoolOpts = { users?: Partial<SceneEntity>; lb?: Partial<SceneEntity>; api?: Partial<SceneEntity>; load?: number; cache?: Partial<SceneEntity>; db?: Partial<SceneEntity> }
const pool = (o: PoolOpts = {}): Record<string, SceneEntity> => ({
  users: users(o.users),
  lb: lb(o.lb),
  a: api(-8, 'API 1', o.load ?? 0.5, o.api),
  b: api(0, 'API 2', o.load ?? 0.5, o.api),
  c: api(8, 'API 3', o.load ?? 0.5, o.api),
  cache: cache(o.cache),
  db: db(o.db),
})
const poolLinks = (extra: Record<string, Partial<SceneLink>> = {}): Record<string, SceneLink> => ({
  ul: { from: 'users', to: 'lb', ...extra.ul },
  la: { from: 'lb', to: 'a' },
  lb2: { from: 'lb', to: 'b' },
  lc: { from: 'lb', to: 'c' },
  ac: { from: 'a', to: 'cache' },
  bc: { from: 'b', to: 'cache' },
  cc: { from: 'c', to: 'cache' },
  cd: { from: 'cache', to: 'db', label: 'misses', ...extra.cd },
})
const reads = (rate = 3) => [
  { route: ['ul', ['la', 'lb2', 'lc']], pick: 'rr' as const, rate, back: true },
  { route: [['ac', 'bc', 'cc']], pick: 'rr' as const, rate: rate * 0.6, back: true },
]

// Cells: the same fleet split into three independent stacks behind a thin router.
const CX = [-9, 0, 9]
const router = (tags: SceneTag[] = [], extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'gateway', x: 3, y: -9, label: 'Cell router', sub: 'customer → cell', tags, ...extra,
})
const cellZone = (i: number, extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'zone', x: CX[i], y: 0.5, w: 7, h: 15, label: `cell ${i + 1}`, ...extra,
})
const cellApi = (i: number, extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'server', x: CX[i], y: -1, label: `Cell ${i + 1} API`, sub: 'menu API', go: 'http.Server', load: 0.45, ...extra,
})
const cellDb = (i: number, extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'db', x: CX[i], y: 5, label: `Cell ${i + 1} DB`, sub: '1/3 of restaurants', load: 0.25, ...extra,
})
type CellOpts = { api?: Partial<SceneEntity>; db?: Partial<SceneEntity>; zone?: Partial<SceneEntity> }
const cells = (o: { router?: SceneTag[]; routerX?: Partial<SceneEntity>; cell?: CellOpts[] } = {}): Record<string, SceneEntity> => {
  const c = o.cell ?? []
  return {
    users: users({ sub: 'each pinned to a cell' }),
    router: router(o.router, o.routerX),
    z1: cellZone(0, c[0]?.zone),
    z2: cellZone(1, c[1]?.zone),
    z3: cellZone(2, c[2]?.zone),
    a: cellApi(0, c[0]?.api),
    b: cellApi(1, c[1]?.api),
    c: cellApi(2, c[2]?.api),
    d1: cellDb(0, c[0]?.db),
    db: cellDb(1, c[1]?.db),
    d3: cellDb(2, c[2]?.db),
  }
}
const cellLinks = (extra: Record<string, Partial<SceneLink>> = {}): Record<string, SceneLink> => ({
  ur: { from: 'users', to: 'router' },
  ra: { from: 'router', to: 'a', ...extra.ra },
  rb: { from: 'router', to: 'b', ...extra.rb },
  rc: { from: 'router', to: 'c', ...extra.rc },
  a1: { from: 'a', to: 'd1' },
  b2: { from: 'b', to: 'db' },
  c3: { from: 'c', to: 'd3', ...extra.c3 },
})
const cellFlows = (rate = 3) => [
  { route: ['ur', ['ra', 'rb', 'rc']], pick: 'rr' as const, rate, back: true },
  { route: ['a1'], rate: 0.5, back: true },
  { route: ['b2'], rate: 0.5, back: true },
]
const cellScene = (o: Parameters<typeof cells>[0] = {}, links: Record<string, Partial<SceneLink>> = {}): Scene => ({
  entities: cells(o),
  links: cellLinks(links),
  flows: [...cellFlows(), { route: ['c3'], rate: 0.5, back: true }],
})

// Shuffle sharding: eight workers, each customer gets its own pair.
const WX = [-14, -10, -6, -2, 2, 6, 10, 14]
const worker = (i: number, extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'worker', x: WX[i], y: 0, label: `w${i + 1}`, load: 0.4, ...extra,
})

export const story: Story = {
  id: 'metastable-failures',
  part: 'reliability',
  title: 'Metastable Failures & Cells',
  summary: 'Outages that outlive their trigger: retry feedback loops, and the cells and shuffle sharding that keep one failure small.',
  minutes: 11,
  level: 'advanced',
  metrics: [
    { id: 'offered', label: 'Offered load', unit: 'rps' },
    { id: 'goodput', label: 'Goodput', unit: 'rps', good: 'high' },
    { id: 'p99', label: 'p99 latency', unit: 'ms', good: 'low' },
    { id: 'hit', label: 'Cache hit rate', unit: 'pct', good: 'high' },
    { id: 'affected', label: 'Customers hurt', unit: 'pct', good: 'low' },
  ],
  legend: [
    'req',
    'res',
    { kind: 'retry', label: 'retry' },
    { kind: 'heavy', label: 'cache miss → database' },
    { kind: 'slow', label: 'slow query' },
    'fail',
    { kind: 'poison', label: 'poison request' },
    { kind: 'ping', label: 'control plane' },
  ],
  goals: [
    { text: 'Trigger versus sustaining effect', step: 2 },
    { text: 'Why lowering load to its old level is not enough', step: 3 },
    { text: 'The cold-cache feedback loop', step: 4 },
    { text: 'Breaking the loop: retry budgets, backoff, shedding expired work', step: 5 },
    { text: 'Cell-based architecture', step: 8 },
    { text: 'Shuffle sharding', step: 9 },
    { text: 'Static stability', step: 10 },
  ],
  steps: [
    {
      short: 'Healthy',
      chapter: 'setup',
      title: 'A healthy, efficient menu API',
      body: [
        'Phones fetch restaurant menus from three Go servers. The servers read through a cache that answers 95% of requests; only misses reach Postgres. So the database sees about 300 queries a second and was sized for about 1,500.',
        'The system looks comfortable: servers at half load, p99 at 80 ms. But notice what the comfort rests on. If the cache stopped working, the database would get 20 times its usual traffic, far past what it can serve.',
      ],
      callout: { kind: 'insight', text: 'Efficiency and fragility often come together. Every optimisation that lets you run with less capacity is one more thing that must keep working.' },
      metrics: { offered: 6000, goodput: 6000, p99: 80, hit: 95, affected: 0 },
      scene: {
        entities: pool(),
        links: poolLinks(),
        flows: [...reads(), { route: ['cd'], kind: 'heavy', rate: 0.4, back: true }],
      },
    },
    {
      short: 'Trigger',
      chapter: 'problem',
      title: 'The trigger: a 40-second database failover',
      body: [
        'At 19:02 the Postgres primary fails over to its standby. For about 40 seconds, queries hang. Menu requests that miss the cache now take seconds instead of milliseconds.',
        'The phones give up after 1 second and try again, up to three times. Each server, waiting on the database, also retries its query up to three times. Nothing is broken in the code; every retry rule looks reasonable on its own.',
      ],
      callout: { kind: 'tip', text: 'Triggers are ordinary: a failover, a deploy, a traffic spike, a slow dependency, a garbage-collection pause. You cannot prevent all of them, so the question is what happens *after*.' },
      changes: ['~ Database failing over (40 s)', '~ Misses take seconds', '+ Phones and servers start retrying'],
      metrics: { offered: 9000, goodput: 4200, p99: 2400, hit: 95, affected: 40 },
      scene: {
        entities: pool({ db: { state: 'slow', load: 0.9, tags: [{ text: 'failing over', tone: 'amber', icon: 'hourglass' }] }, load: 0.7 }),
        links: poolLinks({ cd: { fail: 0.5 } }),
        flows: [
          ...reads(),
          { route: ['ul', ['la', 'lb2', 'lc']], pick: 'rr', kind: 'retry', rate: 1.2 },
          { route: ['cd'], kind: 'slow', rate: 0.6, speed: 0.4 },
          { route: ['cd'], kind: 'retry', rate: 0.6 },
        ],
      },
    },
    {
      short: 'Sustained',
      chapter: 'problem',
      title: 'The failover ends. The outage does not.',
      body: [
        'By 19:03 the new primary is healthy. Yet the API stays down. Two layers of three attempts mean one user tap can become nine database queries. Servers now handle 15,000 requests a second where users only sent 6,000, and most of that work is for requests whose caller has already given up. Throughput is high; **goodput**, the useful work, has collapsed.',
        'This is a **metastable failure**: a system that stays broken after the **trigger** is gone, because the failure itself feeds a **sustaining effect**. Here the sustaining effect is retry amplification: slow responses cause retries, and retries keep responses slow.',
      ],
      predict: {
        question: 'The database is healthy again and users send the same 6,000 requests a second as before. Why is the API still failing?',
        hint: 'Count how many requests reach the database for one user tap, and ask who is still waiting for the answers.',
      },
      callout: { kind: 'insight', text: 'Researchers named the pattern in a 2021 paper: a system has a *stable* state, a *vulnerable* state where it works but a trigger can tip it, and a *metastable* state it cannot leave on its own.' },
      changes: ['~ Database healthy again', '~ Retries: 1 tap → up to 9 queries', '~ Throughput high, goodput low'],
      metrics: { offered: 15000, goodput: 1200, p99: 3000, hit: 95, affected: 85 },
      scene: {
        entities: pool({
          load: 1,
          api: { state: 'hot', tags: [{ text: 'mostly wasted work', tone: 'red', icon: 'alert' }] },
          db: { state: 'hot', load: 1, tags: [{ text: 'healthy, overloaded', tone: 'red', icon: 'gauge' }] },
        }),
        links: poolLinks({ cd: { fail: 0.4 } }),
        flows: [
          ...reads(2),
          { route: ['ul', ['la', 'lb2', 'lc']], pick: 'rr', kind: 'retry', rate: 3 },
          { route: ['cd'], kind: 'retry', rate: 1.5 },
          { route: ['cd'], kind: 'heavy', rate: 1 },
        ],
      },
    },
    {
      short: 'Below trigger',
      chapter: 'insight',
      title: 'Turning traffic down to normal is not enough',
      body: [
        'On-call rate-limits the edge to 4,000 requests a second, a third less than a normal evening. The API still fails. Phones keep retrying the requests that are let through, servers keep queueing work for callers who left, and the queues never drain.',
        'Leaving a metastable state needs load far *below* the level that tipped it, or a change that breaks the loop: switch off retries, drop queued work, shed most traffic for a minute so the system can catch up. Recovery has a lower threshold than failure. Engineers call that gap **hysteresis**.',
      ],
      predict: {
        question: 'Normal traffic was 6,000 requests a second. On-call limits it to 4,000. Will the API recover?',
        hint: 'What happens to each of those 4,000 requests if it times out?',
      },
      callout: { kind: 'warn', text: 'Adding servers often fails too: new instances start with cold caches and connection pools, and their health checks fail under the same overload.' },
      changes: ['~ Edge limited to 4k rps', '~ Retries still multiply it', '~ Still failing'],
      metrics: { offered: 11000, goodput: 1000, p99: 3000, hit: 95, affected: 80 },
      scene: {
        entities: pool({
          load: 0.95,
          users: { tags: [{ text: 'limited to 4k/s', tone: 'amber', icon: 'filter' }] },
          api: { state: 'hot' },
          db: { state: 'hot', load: 0.95 },
        }),
        links: poolLinks({ cd: { fail: 0.35 } }),
        flows: [
          ...reads(1.6),
          { route: ['ul', ['la', 'lb2', 'lc']], pick: 'rr', kind: 'retry', rate: 2.4 },
          { route: ['cd'], kind: 'retry', rate: 1.2 },
        ],
      },
    },
    {
      short: 'Cold cache',
      chapter: 'problem',
      title: 'A second loop: the cache that cannot refill',
      body: [
        'A different night, a different trigger: a deploy restarts the cache nodes and they come back empty. The hit rate falls from 95% to 20%, so the database gets 4,800 queries a second against a capacity of about 1,500.',
        'The database slows, so cache fills time out, so the cache stays cold, so the database stays overloaded. Five hundred phones asking for the same popular menu cause five hundred identical queries at once, a **cache stampede**. The cache could protect the database, but it cannot get warm while the database is drowning.',
      ],
      callout: { kind: 'warn', text: 'If a cache is load-bearing, the system needs a plan for running with it cold: a warm-up path, request coalescing, or a database sized for it.' },
      changes: ['~ Cache restarted empty', '~ Hit rate 95% → 20%', '~ Fills time out, cache stays cold'],
      metrics: { offered: 7500, goodput: 2000, p99: 2800, hit: 20, affected: 70 },
      scene: {
        entities: pool({
          load: 0.85,
          cache: { state: 'slow', sub: 'hit rate 20%', tags: [{ text: 'cold', tone: 'blue', icon: 'refresh' }] },
          db: { state: 'hot', load: 1, tags: [{ text: '4.8k qps / 1.5k cap', tone: 'red', icon: 'gauge' }] },
        }),
        links: poolLinks({ cd: { fail: 0.4 } }),
        flows: [...reads(), { route: ['cd'], kind: 'heavy', rate: 2.5 }],
      },
    },
    {
      short: 'Break the loop',
      chapter: 'solution',
      title: 'Break the retry loop',
      body: [
        '**Retry in one layer only**, usually the one closest to the user, and give retries a **budget**: at most about 10% extra on top of first attempts, measured over the last few seconds. When the budget is spent, fail fast. Add exponential backoff with jitter so retries do not arrive in waves.',
        'Then stop doing work nobody will use. Pass deadlines down with `context.Context`, and drop a request from the queue if its deadline has already passed instead of serving it late. When overloaded, **shed** early and cheaply (a fast 503) rather than accepting work you will finish too late.',
      ],
      callout: { kind: 'tip', text: 'A circuit breaker in front of the database helps too: after enough failures it stops calling for a moment, which gives the dependency room to recover.' },
      changes: ['+ Retry budget: ≤ 10% extra', '− Server-side query retries', '+ Drop requests past their deadline', '+ Shed with fast 503s'],
      metrics: { offered: 6600, goodput: 5600, p99: 220, hit: 95, affected: 8 },
      scene: {
        entities: pool({
          load: 0.65,
          users: { tags: [{ text: 'backoff + jitter', tone: 'green', icon: 'timer' }] },
          lb: { tags: [{ text: 'retry budget 10%', tone: 'green', icon: 'gauge' }] },
          api: { tags: [{ text: 'drops expired work', tone: 'green', icon: 'filter' }] },
        }),
        links: poolLinks(),
        flows: [
          ...reads(),
          { route: ['ul', 'lb2'], kind: 'retry', rate: 0.3 },
          { route: ['ul', 'lc'], kind: 'fail', rate: 0.3 },
          { route: ['cd'], kind: 'heavy', rate: 0.4, back: true },
        ],
      },
      go: {
        code: `// Budget lets retries add at most 10% on top of first attempts.
// A ticker calls Reset every few seconds so the budget follows recent traffic.
type Budget struct {
	attempts atomic.Int64
	retries  atomic.Int64
}

func (b *Budget) Attempt() { b.attempts.Add(1) }

func (b *Budget) AllowRetry() bool {
	if b.retries.Load() >= b.attempts.Load()/10 {
		return false // over budget: fail fast, do not pile on
	}
	b.retries.Add(1)
	return true
}

func (b *Budget) Reset() {
	b.attempts.Store(0)
	b.retries.Store(0)
}`,
        caption: 'One shared budget per client, checked before every retry. When the dependency is healthy, almost no retries happen and the budget never binds; when it is drowning, retries stop adding load.',
        lesson: 'b7-rel-resilience-patterns',
      },
    },
    {
      short: 'Warm safely',
      chapter: 'technique',
      title: 'Survive a cold cache',
      body: [
        '**Coalesce** misses: when 500 requests miss on the same menu, one goroutine queries the database and the other 499 wait for its answer. **Serve stale** data when the refill fails; a menu that is ten minutes old beats an error. Cap concurrent database queries with a semaphore so a stampede queues in the API instead of crushing Postgres.',
        'And warm deliberately: restart cache nodes one at a time, or pre-load the hottest keys before taking traffic. Load test with an empty cache, so you know whether the database survives it before a deploy finds out for you.',
      ],
      predict: {
        question: '500 requests miss on the same menu in the same millisecond. With coalescing, how many database queries run?',
      },
      changes: ['+ Coalesce misses per key', '+ Serve stale on refill failure', '+ Cap DB concurrency at 64', '~ Hit rate climbs back to 95%'],
      metrics: { offered: 6200, goodput: 6000, p99: 140, hit: 92, affected: 2 },
      scene: {
        entities: pool({
          load: 0.55,
          cache: { state: 'new', sub: 'warming', tags: [{ text: '1 fill per key', tone: 'green', icon: 'merge' }, { text: 'stale ok', tone: 'blue', icon: 'clock' }] },
          db: { tags: [{ text: '≤ 64 in flight', tone: 'green', icon: 'gauge' }] },
        }),
        links: poolLinks(),
        flows: [...reads(), { route: ['cd'], kind: 'heavy', rate: 0.6, back: true }],
      },
      go: {
        code: `var fills singleflight.Group

func (s *Server) menu(ctx context.Context, id string) (Menu, error) {
	if m, ok := s.cache.Get(id); ok {
		return m, nil
	}
	v, err, _ := fills.Do(id, func() (any, error) {
		// Detach from one caller's cancellation; keep our own deadline.
		ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 2*time.Second)
		defer cancel()
		m, err := s.store.LoadMenu(ctx, id)
		if err == nil {
			s.cache.Set(id, m, 10*time.Minute)
		}
		return m, err
	})
	if err != nil {
		if m, ok := s.cache.GetStale(id); ok {
			return m, nil // stale beats down
		}
		return Menu{}, err
	}
	return v.(Menu), nil
}`,
        caption: '`golang.org/x/sync/singleflight` turns concurrent misses on one key into one load. The fill gets its own timeout, so one impatient caller cannot cancel it for everyone waiting.',
        lesson: 'b5-cache-invalidation-stampede',
      },
    },
    {
      short: 'One pool',
      chapter: 'problem',
      title: 'One big pool fails all at once',
      body: [
        'Defences reduce the chance of a meltdown; they do not make it zero. And when the fleet is one shared pool, any meltdown hits every customer. One restaurant chain uploads a 40 MB menu that makes the parser spin, and the phones retry it everywhere. A bad deploy reaches every server. A database overload is everyone\'s overload.',
        'The question changes from "how do we stop failures?" to "how many customers does one failure reach?"',
      ],
      callout: { kind: 'insight', text: 'Blast radius is a design choice. A system where everything shares everything has a blast radius of 100%.' },
      changes: ['+ One customer\'s bad menu', '~ Every server parses it', '~ All customers hurt'],
      metrics: { offered: 7000, goodput: 900, p99: 3000, hit: 95, affected: 100 },
      scene: {
        entities: pool({
          load: 1,
          api: { state: 'hot', tags: [{ text: 'stuck parsing', tone: 'red', icon: 'bug' }] },
          users: { tags: [{ text: 'everyone affected', tone: 'red', icon: 'users' }] },
        }),
        links: poolLinks(),
        flows: [
          { route: ['ul', ['la', 'lb2', 'lc']], pick: 'rr', kind: 'poison', rate: 1.5 },
          { route: ['ul', ['la', 'lb2', 'lc']], pick: 'rr', kind: 'fail', rate: 1.5 },
        ],
      },
    },
    {
      short: 'Cells',
      chapter: 'solution',
      title: 'Cells: many small copies of the whole system',
      body: [
        'Split the fleet into **cells**: complete, independent copies of the stack, each with its own servers, cache and database, each serving a fixed slice of customers. A thin **cell router** maps each customer to a cell and does nothing else, so it rarely changes and rarely breaks.',
        'Now the poison menu takes down cell 3 only: a third of customers here, and a much smaller share in a real system with dozens of cells. Cells also give you safe deploys (one cell first, then the rest), a fixed maximum size you can load test exactly, and growth by adding cells instead of growing one giant system.',
      ],
      callout: { kind: 'tip', text: 'Keep cells small enough to test at full size and large enough that your biggest customer fits in one. Very large customers sometimes get a cell of their own.' },
      changes: ['+ Cell router: customer → cell', '+ Three self-contained cells', '~ Poison menu stays in cell 3', '~ Customers hurt 100% → 33%'],
      metrics: { offered: 6200, goodput: 4100, p99: 90, hit: 95, affected: 33 },
      scene: cellScene(
        {
          router: [{ text: 'map: customer → cell', tone: 'violet', icon: 'split' }],
          routerX: { state: 'new' },
          cell: [{}, {}, { api: { state: 'hot', load: 1, tags: [{ text: 'poison menu', tone: 'red', icon: 'bug' }] }, zone: { tags: [{ text: 'contained', tone: 'amber' }] } }],
        },
        { rc: { fail: 0.8 } },
      ),
    },
    {
      short: 'Shuffle shard',
      chapter: 'technique',
      title: 'Shuffle sharding: everyone gets a different pair',
      body: [
        'Inside a cell, give each customer its own random **pair** of workers out of eight, chosen by hashing the customer id. The poison customer P is pinned to w2 and w5, so it can only ever wreck those two.',
        'Customer Q happens to share w5, but its other worker is w7, which is fine; Q\'s client retries on w7 and carries on. With 8 workers there are 28 possible pairs, so only about 1 in 28 customers shares *both* of P\'s workers. Plain sharding into four pairs would have hurt a quarter of customers.',
      ],
      predict: {
        question: 'Customer P breaks both of its workers, w2 and w5. Customer Q is on w5 and w7. Is Q affected?',
        hint: 'A customer is only down if every one of its workers is down.',
      },
      callout: { kind: 'insight', text: 'Shuffle sharding is described in the AWS Builders\' Library. The trick is combinatorics: the number of possible pairs grows much faster than the number of workers.' },
      changes: ['+ 8 workers in the cell', '+ Each customer: 2 workers by hash', '~ P breaks w2 and w5 only', '~ Q survives on w7'],
      metrics: { offered: 6100, goodput: 5900, p99: 95, hit: 95, affected: 4 },
      scene: {
        entities: {
          p: { kind: 'user', x: -6, y: -9, label: 'Customer P', tags: [{ text: 'poison', tone: 'red', icon: 'bug' }] },
          q: { kind: 'user', x: 6, y: -9, label: 'Customer Q', tags: [{ text: 'w5 + w7', tone: 'blue', icon: 'hash' }] },
          w1: worker(0),
          w2: worker(1, { state: 'down', load: 1 }),
          w3: worker(2),
          w4: worker(3),
          w5: worker(4, { state: 'down', load: 1 }),
          w6: worker(5),
          w7: worker(6, { load: 0.5, tags: [{ text: 'serves Q', tone: 'green', icon: 'check' }] }),
          w8: worker(7),
        },
        links: {
          p2: { from: 'p', to: 'w2' },
          p5: { from: 'p', to: 'w5' },
          q5: { from: 'q', to: 'w5', fail: 1 },
          q7: { from: 'q', to: 'w7' },
        },
        flows: [
          { route: [['p2', 'p5']], pick: 'rr', kind: 'poison', rate: 1 },
          { route: ['q5'], kind: 'fail', rate: 0.5 },
          { route: ['q7'], rate: 1.2, back: true },
        ],
      },
      go: {
        code: `// shard picks k of n workers for a customer: always the same
// k for that customer, and rarely the same k as anyone else.
func shard(customer string, n, k int) []int {
	h := fnv.New64a()
	h.Write([]byte(customer))
	r := rand.New(rand.NewPCG(h.Sum64(), 0)) // math/rand/v2
	return r.Perm(n)[:k]
}`,
        caption: 'Seed a deterministic generator with the customer\'s hash and take the first k of a permutation. Real systems usually store the assignment, so adding a worker does not reshuffle everyone.',
        lesson: 'b7-res-bulkheads-degradation',
      },
    },
    {
      short: 'Static stability',
      chapter: 'technique',
      title: 'Static stability: keep working without help',
      body: [
        'The cell router reads its customer → cell map from a small **control plane** service. One day that service is down. A fragile router would stop routing. A **statically stable** one keeps serving with the last map it loaded, because the **data plane** (the path that serves requests) never needs the control plane to keep doing what it already does.',
        'The same rule applies to capacity. If each cell must survive losing a third of its servers, run it with that headroom already there, rather than counting on an autoscaler to launch machines during an outage, when the APIs that launch them may be overloaded too.',
      ],
      callout: { kind: 'tip', text: 'Ask of every dependency: if it vanished right now, would requests keep flowing on yesterday\'s state? Config, service discovery, auth keys and DNS are the usual suspects.' },
      changes: ['~ Control plane down', '+ Router serves its cached map', '+ Cells run with spare headroom', '~ No customer notices'],
      metrics: { offered: 6000, goodput: 6000, p99: 85, hit: 95, affected: 0 },
      scene: {
        entities: {
          ...cells({ router: [{ text: 'cached map v42', tone: 'green', icon: 'layers' }], cell: [{ api: { load: 0.6 } }, { api: { load: 0.6 } }, { api: { load: 0.6 } }] }),
          ctrl: { kind: 'registry', x: 10, y: -18, label: 'Cell map service', sub: 'control plane', state: 'down', tags: [{ text: 'down', tone: 'red', icon: 'alert' }] },
        },
        links: { ...cellLinks(), cr: { from: 'ctrl', to: 'router', style: 'cut' } },
        flows: [...cellFlows(), { route: ['c3'], rate: 0.5, back: true }, { route: ['cr'], kind: 'ping', rate: 0.4 }],
      },
    },
    {
      short: 'Incident',
      chapter: 'case',
      title: 'Case: the same failover, one year later',
      body: [
        'Cell 3\'s database fails over during the evening peak. Latency spikes for 40 seconds. The retry budget caps extra load at 10%, servers drop requests whose deadline has passed, and the circuit breaker gives the new primary room. Cell 3 recovers about a minute after the trigger ends, and cells 1 and 2 never notice.',
        'On-call saw it because the dashboards show, per cell: **goodput next to throughput**, the retry ratio, queue age, cache hit rate and p99. A rising gap between throughput and goodput is the signature of a sustaining loop. The team also keeps a runbook step for when a loop does form: shed hard, switch retries off, then let traffic back in gradually.',
      ],
      callout: { kind: 'tip', text: 'Find your tipping point before production does: in a load test or game day, push a cell past capacity, remove the overload, and check that it comes back by itself.' },
      changes: ['~ Cell 3 database failover', '~ Retries capped, expired work dropped', '~ Cell 3 recovers on its own', '+ Per-cell goodput vs throughput'],
      metrics: { offered: 6300, goodput: 5700, p99: 300, hit: 95, affected: 6 },
      scene: {
        entities: {
          ...cells({
            cell: [{}, {}, {
              api: { state: 'slow', load: 0.8, tags: [{ text: 'retry budget hit', tone: 'amber', icon: 'gauge' }] },
              db: { state: 'slow', tags: [{ text: 'failing over', tone: 'amber', icon: 'hourglass' }] },
            }],
          }),
          mon: { kind: 'monitor', x: 10, y: -12, label: 'Per-cell dashboards', sub: 'goodput vs throughput', tags: [{ text: 'cell 3 gap', tone: 'amber', icon: 'activity' }] },
        },
        links: { ...cellLinks({ c3: { fail: 0.3 } }), mc: { from: 'c', to: 'mon', style: 'dashed' } },
        flows: [...cellFlows(), { route: ['c3'], kind: 'retry', rate: 0.4 }, { route: ['mc'], kind: 'ping', rate: 0.4 }],
      },
    },
    {
      short: 'Recap',
      chapter: 'recap',
      title: 'Recap',
      body: [
        'A metastable failure outlives its trigger because the failure feeds itself: retries multiply load, queues fill with work nobody wants, a cold cache cannot refill. Lowering load to its old level is not enough; you must break the loop. Retry in one layer with a budget and jittered backoff, drop expired work, shed early, coalesce cache misses and serve stale. Then limit the blast radius: cells give each failure a fixed slice of customers, shuffle sharding makes it rare for two customers to share fate, and static stability keeps the data plane running when the control plane is gone.',
        'Cells are often the unit you move between regions too. To see how a whole region fails over, read **Going Multi-region**.',
      ],
      metrics: { offered: 6000, goodput: 6000, p99: 85, hit: 95, affected: 0 },
      scene: cellScene({ router: [{ text: 'customer → cell', tone: 'violet', icon: 'split' }] }),
    },
  ],
  lessons: ['b7-rel-resilience-patterns', 'b5-traffic-load-shedding', 'l7-reliability-overload', 'b5-cache-invalidation-stampede', 'b7-res-bulkheads-degradation', 'b7-chaos-engineering'],
  goTakeaway:
    'In Go the defences are small and local. A retry budget is two `atomic.Int64` counters reset by a ticker. Deadlines travel in `context.Context`, and a handler checks `ctx.Err()` before starting expensive work so it never serves a caller who left. A buffered channel or `golang.org/x/sync/semaphore` caps concurrent database queries, and `singleflight` collapses cache misses. Cells and shuffle sharding live in routing code: hash the customer id with `hash/fnv`, look up a stored assignment, and keep the last good routing table in memory so the service keeps working when the control plane does not.',
  thinking: {
    model: 'Every overload has two parts: what pushed the system over, and what keeps it there. Fix the second part, because the first will happen again. And assume some failure will get through anyway, so decide in advance how many customers it is allowed to reach.',
    questions: [
      'If the trigger vanished right now, would the system recover by itself, or is something feeding the failure?',
      'How many attempts can one user action turn into across all layers?',
      'Which optimisation, such as a cache, is the system secretly depending on, and what happens if it goes cold?',
      'Are we spending capacity on requests whose caller has already given up?',
      'When one component fails, what fraction of customers is hurt, and what decides that fraction?',
      'Which dependencies does the request path need to keep working, and which are only needed to change things?',
    ],
    approach: [
      'Draw the feedback loops: for each slow-down, ask what extra load it causes and where that load lands.',
      'Multiply retries across layers, then cut them to one layer with a budget and jittered backoff.',
      'Make overload cheap: propagate deadlines, drop expired work, shed with fast errors, cap concurrency to fragile dependencies.',
      'Plan for cold starts: coalescing, stale reads, staged warm-up, and a load test with an empty cache.',
      'Bound the blast radius with cells and, where customers share workers, shuffle sharding.',
      'Make the data plane statically stable and pre-provision headroom instead of scaling during an incident.',
    ],
    rulesOfThumb: [
      'Retry at one layer only, and cap retries at roughly 10% of traffic.',
      'Graph goodput next to throughput; a growing gap means wasted work is feeding the failure.',
      'To recover from a metastable state, drop load well below normal or break the loop, then ramp back up slowly.',
      'A cache that cuts database load by 20 times is part of your capacity plan, not just a speed-up.',
      'A cell should be small enough to load test at full size; if you cannot test it, you do not know its limit.',
    ],
    misconceptions: [
      { myth: 'Once the root cause is fixed, the outage ends.', reality: 'In a metastable failure the root cause can be gone for an hour while retries, queues and cold caches keep the system down.' },
      { myth: 'More retries make a system more reliable.', reality: 'Retries help with rare, independent failures. During overload they multiply load and turn a short blip into a long outage.' },
      { myth: 'Adding capacity always gets you out of overload.', reality: 'New instances start cold and get flattened by the same retry storm; breaking the loop usually works faster.' },
    ],
    models: ['everything-is-a-queue', 'blast-radius', 'what-if-it-fails'],
  },
  modelNote: 'A conceptual model: request rates, capacities, the 10% budget and recovery times are illustrative, three cells stand in for the dozens a real system runs, and events that take minutes are compressed into a few seconds of animation.',
}
