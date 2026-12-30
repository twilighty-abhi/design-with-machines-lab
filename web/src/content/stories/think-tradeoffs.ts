import type { Scene, SceneEntity, SceneFlow, SceneLink, SceneTag, Story } from '../../types/story.ts'

// --- scene helpers (local to this story) -----------------------------------
// Positions are chosen in screen terms: column = x + y, row = y − x (smaller row = higher).
const at = (col: number, row: number) => ({ x: (col - row) / 2, y: (col + row) / 2 })
const SLOT_LEFT = at(-24, 12) // Redis, later the dashboard
const SLOT_RIGHT = at(24, 12) // replica, later the ghost datastore
// One Go product API (three instances) in front of one Postgres primary. Each option we
// weigh adds or changes something around this core, so ids stay stable across steps.
const shoppers = (): SceneEntity => ({ kind: 'users', ...at(0, -24), count: 8, label: 'Shoppers', sub: 'product pages' })
const buyer = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'user', ...at(24, -20), label: 'Checkout', sub: 'charges real money', ...extra,
})
const server = (col: number, name: string, load: number, extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'server', ...at(col, -4), label: name, sub: 'Go product API', go: 'http.Server', load, ...extra,
})
const fleet = (load: number, a: Partial<SceneEntity> = {}, b: Partial<SceneEntity> = {}, c: Partial<SceneEntity> = {}) => ({
  a: server(-13, 'API 1', load, a),
  b: server(0, 'API 2', load, b),
  c: server(13, 'API 3', load, c),
})
const db = (load: number, tags?: SceneTag[], extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'db', ...at(0, 16), label: 'Postgres primary', sub: 'products', load, tags, ...extra,
})
// The requirement card: the yardstick every option is held against.
const spec = (verdict?: SceneTag): SceneEntity => ({
  kind: 'note', ...at(-22, -24), label: 'Need: p99 ≤ 150 ms', sub: 'page may be 30 s stale',
  tags: verdict ? [verdict] : undefined,
})
const meets: SceneTag = { text: 'meets need', tone: 'green', icon: 'check' }
const misses: SceneTag = { text: 'misses need', tone: 'red', icon: 'alert' }

const baseLinks = (extra: Record<string, SceneLink> = {}): Record<string, SceneLink> => ({
  sa: { from: 'shoppers', to: 'a' },
  sb: { from: 'shoppers', to: 'b' },
  sc: { from: 'shoppers', to: 'c' },
  ad: { from: 'a', to: 'db' },
  bd: { from: 'b', to: 'db' },
  cd: { from: 'c', to: 'db' },
  kc: { from: 'buyer', to: 'c' },
  ...extra,
})
/** Before the checkout path is introduced (steps 0–1) there is no buyer entity. */
const shopperLinks = (): Record<string, SceneLink> => {
  const { kc: _kc, ...rest } = baseLinks()
  return rest
}
const ids = ['a', 'b', 'c'] as const
/** Product-page reads that go all the way to the primary. */
const dbReads = (rate: number, extra: Partial<SceneFlow> = {}): SceneFlow[] =>
  ids.map((s) => ({ route: [`s${s}`, `${s}d`], rate, back: true, ...extra }))
/** Product-page reads answered by the instance itself (a cache hit). */
const hits = (rate: number): SceneFlow[] => ids.map((s) => ({ route: [`s${s}`], rate, back: true, speed: 1.6 }))
const checkout = (rate = 0.6): SceneFlow => ({ route: ['kc', 'cd'], kind: 'mine', rate, back: true })

const slowPage = (): Scene => ({
  entities: { shoppers: shoppers(), ...fleet(0.3), db: db(0.88, [{ text: '88% CPU', tone: 'red', icon: 'gauge' }], { state: 'hot' }) },
  links: shopperLinks(),
  flows: dbReads(1.1, { pattern: ['req', 'heavy'] }),
})

// The decision we land on: index + per-instance TTL cache + singleflight; checkout on the primary.
const decided = (extraEnts: Record<string, SceneEntity> = {}, b: Partial<SceneEntity> = {}): Scene => ({
  entities: {
    shoppers: shoppers(),
    buyer: buyer(),
    ...fleet(0.22, { tags: [{ text: 'TTL 30 s', icon: 'timer' }] }, { tags: [{ text: 'TTL 30 s', icon: 'timer' }], ...b }, { tags: [{ text: 'TTL 30 s', icon: 'timer' }] }),
    db: db(0.15, [{ text: 'source of truth', icon: 'lock' }]),
    ...extraEnts,
  },
  links: baseLinks(),
  flows: [...hits(1.4), ...dbReads(0.25), checkout()],
})

export const story: Story = {
  id: 'think-tradeoffs',
  part: 'thinking',
  title: 'Naming the Trade-off',
  summary: 'Every design choice buys something and pays with something else: say both out loud, then decide and write it down.',
  minutes: 10,
  level: 'beginner',
  metrics: [
    { id: 'p99', label: 'p99 page latency', unit: 'ms', good: 'low' },
    { id: 'dbCpu', label: 'Primary CPU', unit: 'pct', good: 'low' },
    { id: 'stale', label: 'Worst staleness', unit: 'none', good: 'low' },
    { id: 'cost', label: 'Extra cost / month', unit: 'usd', good: 'low' },
  ],
  legend: [
    'req',
    'res',
    { kind: 'heavy', label: 'slow query' },
    { kind: 'mine', label: 'checkout price read' },
    { kind: 'write', label: 'replication' },
    'fail',
  ],
  goals: [
    { text: 'State the requirement as numbers before looking at options', step: 1 },
    { text: 'Name the invariant no option may break', step: 2 },
    { text: 'Write what each option buys and what it costs', step: 3 },
    { text: 'See why per-instance caches disagree and shared caches can fail', step: 5 },
    { text: 'Pick the simplest option that meets the need, sized by one-way vs two-way doors', step: 8 },
    { text: 'Record the decision as a short ADR with a revisit trigger', step: 9 },
  ],
  steps: [
    {
      short: 'Slow page',
      chapter: 'problem',
      title: 'The product page is slow',
      body: [
        'Our shop runs three copies of a Go product API behind a load balancer (not drawn). Every product page runs one query against the Postgres primary, and at the evening peak the page takes 420 ms at p99 while the database sits at 88% CPU.',
        'Someone on the team says "just add Redis". Someone else says "read replicas". Both may be right, and both are guessing. This story is about the method that replaces the guess.',
      ],
      callout: { kind: 'warn', text: 'A fix chosen before the problem is measured is a preference, not a decision.' },
      metrics: { p99: 420, dbCpu: 88, stale: '0 s', cost: 0 },
      scene: slowPage(),
    },
    {
      short: 'Numbers first',
      chapter: 'technique',
      title: 'State the requirement in numbers',
      body: [
        'Before listing a single option, write down what "good enough" means. We measured: about **3,000 product reads/s** and **5 writes/s** (price edits and stock changes), so reads outnumber writes 600 to 1. The top 2% of products get roughly 60% of the views.',
        'Then ask the business, not the code. Product wants **p99 ≤ 150 ms**, and traffic should double by the holiday sale. They accept that the product page shows a price up to **30 s** old, as long as nobody is charged the wrong price.',
      ],
      callout: { kind: 'tip', text: 'Read/write ratio, latency target, acceptable staleness and growth: four numbers that rule out half the options before you argue about any of them.' },
      changes: ['+ Requirement card', '~ Measured: 3,000 reads/s, 5 writes/s', '~ Agreed: p99 ≤ 150 ms, 30 s stale OK'],
      metrics: { p99: 420, dbCpu: 88, stale: '0 s', cost: 0 },
      scene: {
        entities: {
          ...slowPage().entities,
          db: db(0.88, [{ text: '3,000 reads/s', icon: 'activity' }, { text: '5 writes/s' }, { text: '88% CPU', tone: 'red', icon: 'gauge' }], { state: 'hot' }),
          spec: spec(misses),
        },
        links: shopperLinks(),
        flows: dbReads(1.1, { pattern: ['req', 'heavy'] }),
      },
    },
    {
      short: 'Invariant',
      chapter: 'technique',
      title: 'Name what must never break',
      body: [
        'Some properties are not up for trade. Here it is: **the price charged at checkout is the current price**. A stale product page is an annoyance; a stale checkout price is a billing bug.',
        'So we decide this first, before any option: checkout reads the price from the primary, every time, and no cache or replica sits on that path. Now every later option only has to speed up the product page, and none of them can break billing.',
      ],
      callout: { kind: 'insight', text: 'Naming the invariant shrinks the problem. The staleness we trade later is staleness on a path where it is allowed.' },
      changes: ['+ Checkout path, always to the primary', '~ Staleness allowed only on product pages'],
      metrics: { p99: 420, dbCpu: 88, stale: '0 s', cost: 0 },
      scene: {
        entities: {
          shoppers: shoppers(),
          buyer: buyer({ state: 'new' }),
          ...fleet(0.3, {}, {}, { tags: [{ text: 'checkout → primary', icon: 'lock' }] }),
          db: db(0.88, [{ text: 'source of truth', icon: 'lock' }, { text: '88% CPU', tone: 'red', icon: 'gauge' }], { state: 'hot' }),
          spec: spec(misses),
        },
        links: baseLinks(),
        flows: [...dbReads(1, { pattern: ['req', 'heavy'] }), checkout(0.8)],
      },
      go: {
        code: `// Invariant: checkout charges the current price, so it never reads a cache.
func (s *Store) CheckoutPrice(ctx context.Context, id int64) (int64, error) {
	var cents int64
	err := s.primary.QueryRowContext(ctx,
		"SELECT price_cents FROM products WHERE id = $1", id).Scan(&cents)
	if err != nil {
		return 0, fmt.Errorf("checkout price %d: %w", id, err)
	}
	return cents, nil
}`,
        caption: 'Give the invariant its own function on its own `*sql.DB` handle. A reviewer can see at a glance that no cache can sneak onto this path.',
        lesson: 'l5-database-sql-basics',
      },
    },
    {
      short: 'Options',
      chapter: 'tradeoff',
      title: 'Lay out the options: buys and costs',
      body: [
        'Now list real options, each with what it **buys** and what it **costs**. **A:** fix the query with an index. **B:** cache pages inside each Go process. **C:** a shared Redis cache. **D:** Postgres read replicas.',
        'Costs come in more currencies than money: added latency, staleness and disagreement, new ways to fail, operational work, and whether the team already knows how to run the thing. Write a line per currency per option, even when the line is "none".',
      ],
      callout: { kind: 'tip', text: 'If you cannot name what an option costs, you do not understand it yet. Keep looking before you choose.' },
      changes: ['+ A: index the query', '+ B: in-process cache', '+ C: shared Redis', '+ D: read replica'],
      metrics: { p99: 420, dbCpu: 88, stale: '0 s', cost: 0 },
      scene: {
        entities: {
          shoppers: shoppers(),
          buyer: buyer(),
          ...fleet(0.3, {}, { tags: [{ text: 'B: cache here', tone: 'violet' }] }),
          db: db(0.88, [{ text: 'A: index', tone: 'violet' }], { state: 'hot' }),
          redis: { kind: 'cache', ...SLOT_LEFT, label: 'C: Redis', sub: 'shared cache', state: 'ghost' },
          replica: { kind: 'replica', ...SLOT_RIGHT, label: 'D: replica', sub: 'async copy', state: 'ghost' },
          spec: spec(),
        },
        links: baseLinks(),
        flows: [...dbReads(1, { pattern: ['req', 'heavy'] }), checkout()],
      },
      predict: {
        question: 'Which option would you pick right now, before seeing what each one costs?',
        hint: 'Remember your answer. The next four steps price each option against the requirement card.',
      },
    },
    {
      short: 'A: index',
      chapter: 'tradeoff',
      title: 'Option A: fix the query first',
      body: [
        '`EXPLAIN ANALYZE` shows the page query scanning the whole variants table. One composite index turns that into an index lookup. **Buys:** CPU 88% → 52%, p99 420 → 190 ms. **Costs:** a little extra work on each of the 5 writes/s, some disk, nothing new to run.',
        'It is nearly free, so we keep it whatever else we choose. But it misses the 150 ms target, and when traffic doubles the primary is back near 100%. Necessary, not sufficient.',
      ],
      callout: { kind: 'insight', text: 'The cheapest option is often "make the existing thing do less work". Try it before adding a box to the diagram.' },
      changes: ['+ Index on the variants query', '~ Primary CPU 88% → 52%', '~ p99 420 → 190 ms'],
      metrics: { p99: 190, dbCpu: 52, stale: '0 s', cost: 0 },
      scene: {
        entities: {
          shoppers: shoppers(),
          buyer: buyer(),
          ...fleet(0.3),
          db: db(0.52, [{ text: 'index scan', tone: 'green', icon: 'search' }, { text: '52% CPU', icon: 'gauge' }]),
          spec: spec(misses),
        },
        links: baseLinks(),
        flows: [...dbReads(1.1), checkout()],
      },
    },
    {
      short: 'B: local',
      chapter: 'tradeoff',
      title: 'Option B: a cache inside each process',
      body: [
        'Each Go instance keeps product pages in a map for 30 s. A hit costs microseconds and no network. **Buys:** p99 45 ms, primary CPU 18%, no new infrastructure, nothing new that can go down.',
        '**Costs:** three caches mean three copies. After a flash-sale price edit, API 1 has the new price, API 2 one from 20 s ago and API 3 an older one. A shopper who refreshes can land on another instance and watch the price jump *back*. Each instance also misses separately, starts empty after every deploy, and spends its own memory.',
      ],
      callout: { kind: 'warn', text: 'Within the 30 s the business allowed, this is fine. The cost grows with the fleet: 20 instances mean 20 copies, 20 cold starts and 20× the misses.' },
      changes: ['+ Map with 30 s TTL in each instance', '~ p99 190 → 45 ms', '~ Primary CPU 52% → 18%', '~ Instances disagree for up to 30 s'],
      metrics: { p99: 45, dbCpu: 18, stale: '30 s', cost: 0 },
      scene: {
        entities: {
          shoppers: shoppers(),
          buyer: buyer(),
          ...fleet(
            0.24,
            { tags: [{ text: 'price v42', tone: 'green', icon: 'check' }] },
            { tags: [{ text: 'v41 · 20 s old', tone: 'amber', icon: 'clock' }] },
            { tags: [{ text: 'v40 · 28 s old', tone: 'amber', icon: 'clock' }] },
          ),
          db: db(0.18, [{ text: 'price v42', icon: 'lock' }]),
          spec: spec(meets),
        },
        links: baseLinks(),
        flows: [...hits(1.4), ...dbReads(0.25), checkout()],
      },
      go: {
        code: `type entry struct {
	p       Product
	expires time.Time
}

type TTLCache struct {
	mu  sync.RWMutex
	m   map[int64]entry
	ttl time.Duration
}

func (c *TTLCache) Get(id int64) (Product, bool) {
	c.mu.RLock()
	e, ok := c.m[id]
	c.mu.RUnlock()
	return e.p, ok && time.Now().Before(e.expires)
}

func (c *TTLCache) Set(id int64, p Product) {
	c.mu.Lock()
	c.m[id] = entry{p: p, expires: time.Now().Add(c.ttl)}
	c.mu.Unlock()
}`,
        caption: 'Many readers share an `RWMutex`; writers take the full lock. A production cache also caps its size (for example LRU eviction) so a long tail of products cannot eat the heap.',
        lesson: 'l5-in-memory-cache',
      },
      predict: {
        question: 'An admin changes a price. What do the three API instances show for the next 30 seconds?',
        hint: 'Each instance filled its own cache at a different moment.',
      },
    },
    {
      short: 'C: Redis',
      chapter: 'tradeoff',
      title: 'Option C: a shared Redis cache',
      body: [
        'All instances read one Redis. **Buys:** one copy, so instances agree; a write can delete the key and every instance sees the change at once; deploys start warm. Healthy, it gives p99 about 50 ms and primary CPU about 12%.',
        '**Costs:** a network hop and serialisation on every read, about $250 a month, one more system to run, upgrade and watch, and a new failure mode. Here Redis has just gone down: every read falls through to the primary at once, CPU jumps to 98% and the page is slower than before we had a cache.',
      ],
      callout: { kind: 'warn', text: 'If the system cannot survive without its cache, the cache has become a database you never designed as one. Plan the fallback: short timeouts on cache calls, load shedding, or a small local cache in front.' },
      changes: ['+ Redis shared by all instances', '~ Healthy: p99 50 ms, CPU 12%', '− Redis down: primary 98% CPU', '~ +$250 / month, one more system'],
      metrics: { p99: 1100, dbCpu: 98, stale: '30 s', cost: 250 },
      scene: {
        entities: {
          shoppers: shoppers(),
          buyer: buyer(),
          ...fleet(0.4),
          db: db(0.98, [{ text: 'every miss at once', tone: 'red', icon: 'alert' }], { state: 'hot' }),
          redis: { kind: 'cache', ...SLOT_LEFT, label: 'Redis', sub: 'shared cache', state: 'down', tags: [{ text: 'down', tone: 'red', icon: 'alert' }] },
          spec: spec(misses),
        },
        links: baseLinks({
          ar: { from: 'a', to: 'redis', fail: 1 },
          br: { from: 'b', to: 'redis', fail: 1 },
          cr: { from: 'c', to: 'redis', fail: 1 },
        }),
        flows: [
          ...ids.map((s) => ({ route: [`s${s}`, `${s}r`], kind: 'fail' as const, rate: 0.5 })),
          ...dbReads(1.2, { pattern: ['req', 'heavy'] }),
          checkout(),
        ],
      },
      predict: {
        question: 'Redis is down. What happens to the product page and to the primary?',
        hint: 'Where does a request go when the cache does not answer?',
      },
    },
    {
      short: 'D: replicas',
      chapter: 'tradeoff',
      title: 'Option D: read replicas',
      body: [
        'Send product reads to a replica that copies the primary asynchronously. **Buys:** the primary drops to 30% CPU and we can add more replicas as traffic grows. The data is at most about a second old, far fresher than 30 s.',
        '**Costs:** about $700 a month, replication lag to monitor, and an admin who edits a price may reload and see the old one (no read-your-writes). It also does not make one query faster: p99 is still about 170 ms, which misses the target. It buys capacity, and our problem is latency.',
      ],
      callout: { kind: 'insight', text: 'Match the option to the problem. Spreading load fixes "not enough capacity"; only avoiding work fixes "each request does too much".' },
      changes: ['+ Read replica', '~ Primary CPU 52% → 30%', '~ p99 still 170 ms', '~ +$700 / month, lag to watch'],
      metrics: { p99: 170, dbCpu: 30, stale: '~1 s', cost: 700 },
      scene: {
        entities: {
          shoppers: shoppers(),
          buyer: buyer(),
          ...fleet(0.3),
          db: db(0.3, [{ text: 'writes + checkout', icon: 'lock' }]),
          replica: { kind: 'replica', ...SLOT_RIGHT, label: 'Read replica', sub: 'async copy', load: 0.5, state: 'new', tags: [{ text: 'lag 0.8 s', tone: 'amber', icon: 'clock' }] },
          spec: spec(misses),
        },
        links: baseLinks({
          ap: { from: 'a', to: 'replica' },
          bp: { from: 'b', to: 'replica' },
          cp: { from: 'c', to: 'replica' },
          rep: { from: 'db', to: 'replica', style: 'dashed' },
        }),
        flows: [
          ...ids.map((s) => ({ route: [`s${s}`, `${s}p`], rate: 1, back: true })),
          { route: ['rep'], kind: 'write', rate: 0.8, speed: 0.6 },
          checkout(),
        ],
      },
    },
    {
      short: 'Decide',
      chapter: 'solution',
      title: 'Simplest thing that meets the need',
      body: [
        'Cross out what misses the card: A alone and D miss the latency target. B and C both meet it. C adds a system, a bill and a failure mode; B adds a map. So we ship **A + B**: the index, a 30 s cache in each instance, `singleflight` so a miss on a hot product makes one query, and checkout on the primary.',
        'How long should we argue about it? Jeff Bezos split decisions into **two-way doors** (easy to walk back) and **one-way doors** (hard to undo). A cache behind a flag is a two-way door: turn it off in a minute. Moving the catalogue to a new datastore is a one-way door that deserves weeks of design. Spend effort in proportion.',
      ],
      callout: { kind: 'insight', text: 'With a 90% hit rate the p99 request is a miss, so the miss path still sets the tail. That is why the index stays even with the cache.' },
      changes: ['~ Chosen: index + local cache', '+ singleflight on misses', '~ p99 45 → 40 ms', '~ Redis kept as the next step'],
      metrics: { p99: 40, dbCpu: 15, stale: '30 s', cost: 0 },
      scene: decided(
        {
          redis: { kind: 'cache', ...SLOT_LEFT, label: 'Redis', sub: 'not yet', state: 'ghost', tags: [{ text: 'on a signal', tone: 'gray', icon: 'flag' }] },
          newstore: { kind: 'kv', ...SLOT_RIGHT, label: 'New datastore', sub: 'not this problem', state: 'ghost', tags: [{ text: 'one-way door', tone: 'red', icon: 'ban' }] },
          spec: spec(meets),
        },
        { tags: [{ text: 'TTL 30 s', icon: 'timer' }, { text: 'two-way door', tone: 'green', icon: 'undo' }] },
      ),
      go: {
        code: `func (s *Store) ProductPage(ctx context.Context, id int64) (Product, error) {
	if p, ok := s.cache.Get(id); ok {
		return p, nil
	}
	// 50 concurrent misses on one hot product share a single query.
	v, err, _ := s.group.Do(strconv.FormatInt(id, 10), func() (any, error) {
		p, err := s.loadProduct(ctx, id)
		if err == nil {
			s.cache.Set(id, p)
		}
		return p, err
	})
	if err != nil {
		return Product{}, err
	}
	return v.(Product), nil
}`,
        caption: '`s.group` is a `singleflight.Group` from `golang.org/x/sync/singleflight`. Callers that arrive while a load is running wait for its result instead of querying again; note the shared load runs with the first caller\'s context.',
        lesson: 'b5-cache-invalidation-stampede',
      },
      predict: {
        question: 'Options B and C both meet the requirement. Which has fewer new moving parts?',
      },
    },
    {
      short: 'Write ADR',
      chapter: 'case',
      title: 'Write it down, with a revisit trigger',
      body: [
        'Last, record the choice as a short **architecture decision record** (the format Michael Nygard proposed), committed next to the code, say `docs/adr/0012-cache-product-pages.md`. **Context:** 3,000 reads/s, 5 writes/s, p99 420 ms against 150 ms, 30 s staleness accepted on pages, checkout must charge the current price.',
        '**Decision:** index the variants query; cache pages in each instance for 30 s with `singleflight`; checkout always reads the primary. **Consequences:** instances may disagree for up to 30 s, new instances start cold, nothing new to operate. Rejected: Redis (new dependency, $250/month) and replicas (miss p99, $700/month).',
        '**Revisit when:** hit rate drops below 80%, the fleet passes 20 instances, or the business needs price changes visible within 5 s. Each trigger is a number on a dashboard we already have.',
      ],
      callout: { kind: 'tip', text: 'A decision without a revisit trigger never expires; one without its context gets undone by the next person who does not know why it was made.' },
      changes: ['+ ADR-0012 in the repo', '+ Revisit triggers on the dashboard'],
      metrics: { p99: 40, dbCpu: 15, stale: '30 s', cost: 0 },
      scene: decided({
        adr: {
          kind: 'note', ...at(28, 12), label: 'ADR-0012: cache pages', sub: 'revisit: hit rate < 80%',
          tags: [{ text: 'or > 20 instances', icon: 'flag' }, { text: 'two-way door', tone: 'green', icon: 'undo' }],
        },
        mon: { kind: 'monitor', ...at(-30, 14), label: 'Dashboard', sub: 'revisit triggers', tags: [{ text: 'hit rate 91%', tone: 'green', icon: 'gauge' }, { text: '3 instances', icon: 'server' }] },
      }),
    },
    {
      short: 'Recap',
      chapter: 'recap',
      title: 'Recap',
      body: [
        'The method: put the requirement in numbers, name the invariant and protect its path, list options with what each buys and costs in every currency, cross out what misses, pick the simplest survivor, let one-way or two-way decide how long you deliberate, and write an ADR with a trigger to revisit.',
        'The same steps work for queue or direct call, SQL or NoSQL, monolith or services. To go deeper on the option we chose, continue with **Caching**.',
      ],
      metrics: { p99: 40, dbCpu: 15, stale: '30 s', cost: 0 },
      scene: decided({ spec: spec(meets) }),
    },
  ],
  lessons: ['b2-found-quality-attributes', 'b2-doc-adrs', 'b8-sd-method', 'l5-in-memory-cache', 'b5-cache-invalidation-stampede', 'b3-scale-read-replicas'],
  goTakeaway:
    'In Go, trade-offs show up as small, visible choices in code: a separate function on the primary `*sql.DB` for the path that carries the invariant, a `sync.RWMutex`-guarded map with a TTL when a per-instance cache is enough, `singleflight.Group` to collapse misses, and an interface such as `ProductReader` so swapping the local cache for Redis later is a change in `main`, not a rewrite. Keeping the reversible option reversible is a design goal you can write code for.',
  modelNote: 'A conceptual model: all numbers (latency, CPU, prices, hit rates) are illustrative, the load balancer in front of the API is not drawn, and packet rates are slowed down so individual requests can be followed.',
  thinking: {
    model: 'Every option buys something and pays in another currency: latency, freshness, money, operational work or new ways to fail. Hold each one against the numbers and the invariant, pick the simplest option that meets the requirement, and write down what would make you change your mind.',
    questions: [
      'What is the requirement in numbers: load, read/write ratio, latency target, acceptable staleness, growth?',
      'Which invariant must hold whatever we choose, and which path carries it?',
      'For each option, what does it buy, and what does it cost in latency, consistency, money, operations and failure modes?',
      'Which options meet the requirement, and which of those adds the fewest new moving parts?',
      'Is this a one-way or a two-way door: how hard is it to undo?',
      'What measurable signal should make us revisit the decision?',
    ],
    approach: [
      'Write the requirement as numbers before naming any option.',
      'Name the invariant and keep its path away from every shortcut you are about to consider.',
      'List three or four real options, including the cheap "do less work" one, with a buys / costs line for each.',
      'Cross out options that miss the requirement or touch the invariant; of the rest, choose the one with the fewest new moving parts.',
      'Size the effort by reversibility: decide two-way doors quickly behind a flag, design one-way doors carefully.',
      'Record context, decision, consequences and a revisit trigger in a short ADR, and wire the trigger to a metric.',
    ],
    rulesOfThumb: [
      'If you cannot name what an option costs, you have not understood it yet.',
      'Make the existing system do less work (an index, a smaller query) before adding a new box. Not when the work is already minimal and you simply need more capacity.',
      'A cache inside the process beats a shared one until disagreement between instances, cold starts or memory per instance become the problem.',
      'Spreading load (replicas, more servers) fixes capacity, not the latency of a single request.',
    ],
    misconceptions: [
      {
        myth: 'There is a best practice that is right for every system.',
        reality: 'Options are only better or worse against a specific requirement. The cache that rescues a product page would break a checkout.',
      },
      {
        myth: 'A shared Redis cache is always better than an in-process one.',
        reality: 'It gives every instance the same view, but adds a network hop, a bill and a dependency that can fail. For a small fleet that tolerates some staleness, a local cache is often enough.',
      },
      {
        myth: 'Writing decisions down is bureaucracy.',
        reality: 'A half-page ADR with a revisit trigger stops the team re-arguing the choice and tells the next engineer when it is safe to change it.',
      },
    ],
    models: ['name-the-tradeoff', 'simplest-thing-then-evolve', 'reversible-decisions'],
  },
}
