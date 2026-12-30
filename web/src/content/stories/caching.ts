import type { SceneEntity, SceneFlow, SceneLink, Story } from '../../types/story.ts'

// --- scene helpers (local to this story) -----------------------------------
// A trail-guide app: hikers read trail pages, rangers update trail status.
const users = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'users', x: 0, y: -10, count: 8, label: 'Hikers', sub: 'reading trail pages', ...extra,
})
const api = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'server', x: 0, y: -3, label: 'Trails API', sub: 'Go service', go: 'http.Server', load: 0.3, ...extra,
})
const cache = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'cache', x: -6, y: 6, label: 'Redis cache', sub: 'shared, in memory', load: 0.3, ...extra,
})
const db = (load: number, extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'db', x: 6, y: 6, label: 'Postgres', sub: 'source of truth', load, ...extra,
})
const ranger = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'user', x: 10, y: -8, label: 'Ranger', sub: 'edits trail status', ...extra,
})

const links = (extra: Record<string, Partial<SceneLink>> = {}): Record<string, SceneLink> => ({
  ua: { from: 'users', to: 'api', ...extra.ua },
  ac: { from: 'api', to: 'cache', ...extra.ac },
  ad: { from: 'api', to: 'db', ...extra.ad },
})

/** hit: reads answered by the cache. miss: reads that go on to Postgres (and refill the cache). */
const traffic = (hit: number, miss: number): SceneFlow[] => [
  { route: ['ua', 'ac'], rate: hit, back: true },
  { route: ['ua', 'ad'], rate: miss, kind: 'slow', back: true },
  { route: ['ac'], rate: Math.max(0.4, miss / 2), kind: 'write' },
]

const cached = (hit: number, miss: number, dbLoad: number, c: Partial<SceneEntity> = {}) => ({
  entities: { users: users(), api: api(), cache: cache(c), db: db(dbLoad) },
  links: links(),
  flows: traffic(hit, miss),
})

export const story: Story = {
  id: 'caching',
  part: 'scaling',
  title: 'Caching',
  summary: 'Keep hot answers close: hit rates, invalidation, expiry and the thundering herd.',
  minutes: 13,
  level: 'intermediate',
  metrics: [
    { id: 'p95', label: 'p95 latency', unit: 'ms', good: 'low' },
    { id: 'hit', label: 'Hit rate', unit: 'pct', good: 'high' },
    { id: 'db', label: 'Postgres CPU', unit: 'pct', good: 'low' },
    { id: 'stale', label: 'Stale reads', unit: 'pct', good: 'low' },
  ],
  legend: [
    'req',
    'res',
    { kind: 'slow', label: 'cache miss → database' },
    { kind: 'write', label: 'write, fill or delete' },
    { kind: 'fail', label: 'failed or rejected' },
  ],
  goals: [
    { text: 'Why a few popular reads can sink a database', step: 0 },
    { text: 'The cache-aside pattern and why hit rate matters', step: 2 },
    { text: 'Invalidation, TTLs, write-through and write-behind', step: 4 },
    { text: 'Eviction with LRU and LFU', step: 6 },
    { text: 'Stampedes, single-flight and missing keys', step: 8 },
    { text: 'Caches at every layer, and how to run them', step: 10 },
  ],
  steps: [
    {
      short: 'Every read',
      chapter: 'problem',
      title: 'Postgres answers the same question all day',
      body: [
        'Our trail-guide app is a Go API in front of Postgres. Every page view runs the same few queries: trail details, conditions, photos. Postgres is at 93% CPU and p95 latency is close to half a second.',
        'Look at what is being read and the pattern jumps out. A handful of famous trails get most of the views, while thousands of quiet ones are read a few times a day.',
      ],
      callout: { kind: 'insight', text: 'Data that is read often and changes rarely is the best thing to copy somewhere faster.' },
      metrics: { p95: 480, hit: 0, db: 93, stale: 0 },
      scene: {
        entities: {
          users: users(),
          api: api({ load: 0.45 }),
          db: db(0.93, { state: 'hot', tags: [{ text: 'same queries', tone: 'red', icon: 'replay' }] }),
          skew: { kind: 'note', x: -8, y: -4, label: 'Top 2% of trails', sub: '→ about 70% of reads' },
        },
        links: { ua: { from: 'users', to: 'api' }, ad: { from: 'api', to: 'db', fail: 0.05 } },
        flows: [{ route: ['ua', 'ad'], rate: 4, kind: 'slow', back: true }],
      },
    },
    {
      short: 'Cache-aside',
      chapter: 'solution',
      title: 'Check the cache first',
      body: [
        'Add Redis next to the API. On each read the handler asks the cache first. A **hit** comes back from memory in about a millisecond.',
        'On a **miss** the handler queries Postgres, then stores the answer in the cache for the next reader. The app owns the logic, the cache is just a fast map. This is **cache-aside** (also called lazy loading).',
      ],
      callout: { kind: 'tip', text: 'A cache is a copy. If Redis is down, cache-aside code should fall back to the database, not fail the request.' },
      changes: ['+ Redis cache beside the API', '~ Reads try the cache first', '~ Misses read Postgres and refill', '~ Postgres CPU 93% → 22%'],
      metrics: { p95: 45, hit: 85, db: 22, stale: 0 },
      scene: cached(3.4, 0.6, 0.22),
      go: {
        code: `func (s *Store) Trail(ctx context.Context, id string) (Trail, error) {
	key := "trail:" + id
	if b, err := s.cache.Get(ctx, key); err == nil {
		var t Trail
		if json.Unmarshal(b, &t) == nil {
			return t, nil // hit
		}
	}
	t, err := s.db.TrailByID(ctx, id) // miss: ask the source of truth
	if err != nil {
		return Trail{}, err
	}
	if b, err := json.Marshal(t); err == nil {
		s.cache.Set(ctx, key, b, 10*time.Minute)
	}
	return t, nil
}`,
        caption: '`s.cache` is a small interface you define, backed by Redis or by memory. A cache error is treated as a miss, so the cache can fail without taking reads down.',
        lesson: 'l5-caching-strategies',
      },
    },
    {
      short: 'Hit rate',
      chapter: 'technique',
      title: 'Small gains in hit rate, big wins',
      predict: { question: 'A hit costs 1 ms and a miss costs 25 ms. At an 85% hit rate, roughly what does the average read cost?', hint: 'Weight each cost by how often it happens.' },
      body: [
        'The **hit rate** is the share of reads the cache answers. Say a hit costs 1 ms and a miss costs 25 ms. At 85% hits the average read is 0.85×1 + 0.15×25 ≈ 4.6 ms. At 97% it is about 1.7 ms.',
        'The database feels it even more: 15% of reads reaching it drops to 3%, a fifth of the work. We got there by caching the trail list pages too and giving Redis enough memory to hold the popular set.',
      ],
      callout: { kind: 'insight', text: 'Misses dominate the cost. Watch the miss rate, not the hit rate: 15% → 3% is five times less database work. Graph it per key prefix, next to evictions and cache memory, so you see which data stopped fitting.' },
      changes: ['~ Hit rate 85% → 97%', '~ Trail list pages cached too', '~ Postgres CPU 22% → 6%'],
      metrics: { p95: 20, hit: 97, db: 6, stale: 0 },
      scene: cached(5, 0.4, 0.06, { load: 0.4, tags: [{ text: '97% hits', tone: 'green', icon: 'check' }] }),
    },
    {
      short: 'Stale data',
      chapter: 'problem',
      title: 'The trail is closed. The cache says open.',
      body: [
        'A rockslide closes the Ridge Loop. A ranger marks it closed and Postgres has the new status at once. But the cached page still says *open*, and that copy is what hikers get.',
        'Every cache is a second copy of the truth. Keeping the copy in step with the original is the hard part of caching.',
      ],
      callout: { kind: 'warn', text: 'A fast wrong answer can be worse than a slow right one. Decide how stale each kind of data may be.' },
      changes: ['+ Ranger updates a trail', '~ Postgres: Ridge Loop → closed', '− Cache still serves "open"'],
      metrics: { p95: 20, hit: 97, db: 6, stale: 4 },
      scene: {
        entities: {
          users: users(),
          ranger: ranger(),
          api: api(),
          cache: cache({ load: 0.4, tags: [{ text: 'ridge-loop: open', tone: 'red', icon: 'alert' }] }),
          db: db(0.07, { tags: [{ text: 'ridge-loop: closed', tone: 'green', icon: 'check' }] }),
        },
        links: { ...links(), ra: { from: 'ranger', to: 'api', via: [[2, -8]] } },
        flows: [...traffic(5, 0.4), { route: ['ra', 'ad'], rate: 0.5, kind: 'write' }],
      },
    },
    {
      short: 'Invalidate',
      chapter: 'technique',
      title: 'Delete on write, expire with a TTL',
      predict: { question: 'A ranger saves a change. Should the code delete the cached key before or after the database commit?', hint: 'Imagine a reader arriving between the two steps.' },
      body: [
        'Now every write updates Postgres and then **deletes** the cached key. The next read misses and loads the fresh row. Deleting beats overwriting: two racing writers can leave the older value in the cache, but a delete just forces a reload.',
        'As a safety net, every entry gets a **TTL** (time to live). If an invalidation is lost, the stale copy still disappears when it expires. Choose the TTL by asking how stale is acceptable: seconds for trail status, a day for a trail description.',
      ],
      callout: { kind: 'tip', text: 'Delete after the database commit, not before. Deleting first lets a reader refill the old value before the write lands.' },
      changes: ['+ Writes delete the cached key', '+ TTL on every entry', '~ Stale reads 4% → 0%'],
      metrics: { p95: 21, hit: 96, db: 7, stale: 0 },
      scene: {
        entities: {
          users: users(),
          ranger: ranger(),
          api: api(),
          cache: cache({ load: 0.4, tags: [{ text: 'TTL 60 s', icon: 'timer' }, { text: 'delete on write', icon: 'refresh' }] }),
          db: db(0.07, { tags: [{ text: 'ridge-loop: closed', tone: 'green', icon: 'check' }] }),
        },
        links: { ...links(), ra: { from: 'ranger', to: 'api', via: [[2, -8]] } },
        flows: [...traffic(5, 0.5), { route: ['ra', 'ad'], rate: 0.5, kind: 'write' }, { route: ['ra', 'ac'], rate: 0.5, kind: 'write' }],
      },
    },
    {
      short: 'Write paths',
      chapter: 'tradeoff',
      title: 'Write-through or write-behind',
      body: [
        '**Write-through**: the request writes Postgres and the cache before it replies. Reads after a write are always fresh, and writes pay for two stores. We use it for trail status, where freshness matters.',
        '**Write-behind** (write-back): write to fast storage now, persist later in batches. Our "I hiked this" check-ins go into a buffered channel; one goroutine flushes them to Postgres every second. Writes are cheap, but a crash before the flush loses whatever was still in the buffer.',
      ],
      callout: { kind: 'warn', text: 'Only use write-behind for data you can afford to lose or rebuild, like counters and view stats. Never for payments or orders.' },
      changes: ['+ Check-ins buffered in a channel', '+ Flusher goroutine, one batch per second', '~ Trail status: write-through', '~ Postgres CPU 7% → 5%'],
      metrics: { p95: 21, hit: 96, db: 5, stale: 0 },
      scene: {
        entities: {
          users: users(),
          ranger: ranger(),
          api: api(),
          cache: cache({ load: 0.4 }),
          db: db(0.05, { tags: [{ text: 'batched inserts', icon: 'layers' }] }),
          buf: { kind: 'channel', x: 7, y: -3, label: 'Check-in buffer', go: 'chan CheckIn', count: 6, capacity: 8 },
          flush: { kind: 'goroutine', x: 13, y: -3, label: 'Flusher', sub: 'every 1 s', go: 'time.Ticker' },
        },
        links: {
          ...links(),
          ra: { from: 'ranger', to: 'api', via: [[2, -8]] },
          ab: { from: 'api', to: 'buf', style: 'dashed' },
          bf: { from: 'buf', to: 'flush', style: 'dashed' },
          fd: { from: 'flush', to: 'db' },
        },
        flows: [
          ...traffic(4.2, 0.4),
          { route: ['ra', 'ad'], rate: 0.5, kind: 'write' },
          { route: ['ab', 'bf'], rate: 2.5, kind: 'write' },
          { route: ['fd'], rate: 0.4, kind: 'write' },
        ],
      },
    },
    {
      short: 'Eviction',
      chapter: 'technique',
      title: 'When memory runs out, who leaves?',
      body: [
        'Redis has 4 GB, and the trail data is far bigger. When the cache is full, adding a key means removing another. That rule is the **eviction policy**.',
        'The usual choice is **LRU**, least recently used: drop the entry nobody has touched for longest, so the hot set stays. **LFU**, least frequently used, counts hits instead, which protects the favourites when a crawler sweeps through thousands of pages once.',
      ],
      callout: { kind: 'tip', text: 'Redis is told what to do with `maxmemory` and `maxmemory-policy` (for example `allkeys-lru` or `allkeys-lfu`).' },
      changes: ['+ Memory limit 4 GB', '+ Eviction: least recently used', '~ Hit rate 96% → 94%'],
      metrics: { p95: 24, hit: 94, db: 9, stale: 0 },
      scene: cached(4.5, 0.5, 0.09, {
        load: 0.97,
        tags: [{ text: '4 GB full', tone: 'amber', icon: 'gauge' }, { text: 'evict LRU', icon: 'undo' }],
      }),
      go: {
        code: `type LRU struct {
	max   int
	order *list.List // front = most recently used
	items map[string]*list.Element
}

func (c *LRU) Get(key string) (any, bool) {
	el, ok := c.items[key]
	if !ok {
		return nil, false
	}
	c.order.MoveToFront(el) // touched: now the newest
	return el.Value.(*entry).val, true
}

func (c *LRU) evict() {
	for c.order.Len() > c.max {
		oldest := c.order.Back()
		c.order.Remove(oldest)
		delete(c.items, oldest.Value.(*entry).key)
	}
}`,
        caption: 'An in-process LRU is a map for lookups plus a `container/list` for recency. It is not safe for concurrent use: guard it with a `sync.Mutex`.',
        lesson: 'l5-in-memory-cache',
      },
    },
    {
      short: 'Stampede',
      chapter: 'problem',
      title: 'The hottest key expires',
      predict: { question: 'A key read 3,000 times a second expires. With plain cache-aside, how many database queries for it run in the next second?' },
      body: [
        'The home page shows "trending trails", read 3,000 times a second. Its TTL runs out. In the next instant every one of those requests misses, and each one runs the same expensive query.',
        'Postgres was idling at 7%. Now it gets thousands of identical queries at once, stalls, and starts timing out. This is a **cache stampede**, also called the thundering herd.',
      ],
      callout: { kind: 'warn', text: 'The more popular a key, the more dangerous the moment it expires.' },
      changes: ['− Key "trending" expires', '+ 3,000 misses in one second', '~ Postgres CPU 7% → 100%'],
      metrics: { p95: 1600, hit: 40, db: 100, stale: 0 },
      scene: {
        entities: {
          users: users({ count: 12 }),
          api: api({ load: 0.8 }),
          cache: cache({ load: 0.5, tags: [{ text: 'trending: expired', tone: 'amber', icon: 'clock' }] }),
          db: db(1, { state: 'hot', tags: [{ text: '3,000 same queries', tone: 'red', icon: 'alert' }] }),
        },
        links: links({ ad: { fail: 0.3 } }),
        flows: [
          { route: ['ua', 'ac'], rate: 1.2, back: true },
          { route: ['ua', 'ad'], rate: 5, kind: 'slow', back: true },
        ],
      },
    },
    {
      short: 'Single flight',
      chapter: 'solution',
      title: 'One query per key, everyone shares it',
      body: [
        'Fix it with **request coalescing**: when many goroutines miss the same key, one runs the query and the rest wait for its result. In Go this is `singleflight.Group`. Across many API instances, a short Redis lock does the same job.',
        'Two more habits: add random **jitter** to TTLs so many keys do not expire in the same second, and **refresh hot keys early**, a little before they expire, so readers rarely see a miss at all.',
      ],
      callout: { kind: 'insight', text: 'Some teams serve the stale value while one request refreshes it in the background. Brief staleness is usually better than a stall.' },
      changes: ['+ singleflight per key', '+ TTL 60 s + up to 15 s jitter', '+ Early refresh for hot keys', '~ Postgres CPU 100% → 7%'],
      metrics: { p95: 22, hit: 96, db: 7, stale: 0 },
      scene: cached(5, 0.4, 0.07, { load: 0.45, tags: [{ text: 'one refill per key', tone: 'green', icon: 'merge' }] }),
      go: {
        code: `var group singleflight.Group

func (s *Store) Trending(ctx context.Context) ([]byte, error) {
	if b, err := s.cache.Get(ctx, "trending"); err == nil {
		return b, nil
	}
	// Thousands of goroutines may miss at once; only one runs the query.
	v, err, _ := group.Do("trending", func() (any, error) {
		b, err := s.db.TrendingJSON(ctx)
		if err != nil {
			return nil, err
		}
		ttl := 60*time.Second + rand.N(15*time.Second) // jitter
		s.cache.Set(ctx, "trending", b, ttl)
		return b, nil
	})
	if err != nil {
		return nil, err
	}
	return v.([]byte), nil
}`,
        caption: '`golang.org/x/sync/singleflight` runs the function once per key while other callers wait and share the result. `rand.N` is from `math/rand/v2`. Note the query runs with the first caller\'s context.',
        lesson: 'b5-cache-invalidation-stampede',
      },
    },
    {
      short: 'Ghost keys',
      chapter: 'case',
      title: 'Case: a bot asks for trails that do not exist',
      predict: { question: 'A bot requests trail IDs that do not exist. Why does cache-aside not protect Postgres from it?' },
      body: [
        'A scraper walks through IDs: `/trails/880001`, `/trails/880002`... None exist. Each one misses the cache, Postgres finds nothing, and since there was nothing to store, the next request misses again. This is **cache penetration**: the cache only remembers answers, so it never protects you from questions with no answer.',
        'Fix one: **negative caching**, store "not found" with a short TTL. Fix two, for keys that never repeat: keep a **Bloom filter** of every real ID in the API\'s memory. It answers "definitely not here" or "maybe", so impossible IDs get a 404 without touching Redis or Postgres.',
      ],
      callout: { kind: 'tip', text: 'A Bloom filter has no false negatives, only occasional false positives. At a 1% false-positive rate it needs roughly 10 bits per key.' },
      changes: ['+ Scraper requests random IDs', '+ Cache "not found" for 30 s', '+ Bloom filter of real IDs in the API', '~ Impossible IDs stop at the API'],
      metrics: { p95: 23, hit: 95, db: 8, stale: 0 },
      scene: {
        entities: {
          users: users(),
          bot: { kind: 'user', x: -8, y: -8, label: 'Scraper', tags: [{ text: 'random IDs', tone: 'red', icon: 'bot' }] },
          api: api({ tags: [{ text: 'Bloom filter', icon: 'filter' }] }),
          cache: cache({ load: 0.45, tags: [{ text: 'not found · 30 s', icon: 'ban' }] }),
          db: db(0.08),
        },
        links: { ...links(), ba: { from: 'bot', to: 'api' } },
        flows: [...traffic(4.5, 0.4), { route: ['ba'], rate: 2, kind: 'fail' }],
      },
    },
    {
      short: 'Layers',
      chapter: 'insight',
      title: 'Caches at every layer',
      body: [
        'Redis is one layer of several. The **browser** keeps responses it was told to keep (`Cache-Control: max-age`). A **CDN edge** answers public pages near the hiker. A small **in-process** cache in each Go instance holds the very hottest keys for a few seconds, which also takes load off the one Redis node that owns a hot key. Postgres keeps hot pages in its own buffer cache. Each layer that answers saves every layer behind it.',
        'More layers mean more copies to keep fresh, so give inner layers longer TTLs and outer, harder-to-purge layers shorter ones. The cache key must include everything the answer depends on, such as user, language and tenant, or one hiker sees another hiker\'s page. Never put private responses in a shared cache.',
        'Plan for a **cold cache**: after a Redis restart or a flush, every read misses at once. Warm the hottest keys before taking traffic, or bring traffic back gradually, and size Postgres to survive a few minutes without the cache.',
      ],
      callout: { kind: 'tip', text: 'Ask "what if the cache vanished right now?" If the answer is "the database falls over", the cache has become part of your capacity, and needs replicas, alerts and a warm-up plan like any other critical system.' },
      changes: ['+ Browser cache (Cache-Control)', '+ CDN edge for public pages', '+ 5 s in-process cache for hot keys', '~ p95 20 → 12 ms'],
      metrics: { p95: 12, hit: 97, db: 6, stale: 0 },
      scene: {
        entities: {
          users: users({ tags: [{ text: 'browser cache', icon: 'clock' }] }),
          edge: { kind: 'cdn', x: -8, y: -9, label: 'CDN edge', sub: 'public pages', state: 'new' },
          api: api({ tags: [{ text: 'in-process · 5 s', icon: 'layers' }] }),
          cache: cache({ load: 0.4 }),
          db: db(0.06, { tags: [{ text: 'buffer cache', icon: 'layers' }] }),
        },
        links: { ue: { from: 'users', to: 'edge' }, ea: { from: 'edge', to: 'api' }, ac: { from: 'api', to: 'cache' }, ad: { from: 'api', to: 'db' } },
        flows: [
          { route: ['ue'], rate: 2.5, back: true },
          { route: ['ue', 'ea'], rate: 1, back: true },
          { route: ['ue', 'ea', 'ac'], rate: 1.2, back: true },
          { route: ['ue', 'ea', 'ad'], rate: 0.4, kind: 'slow', back: true },
        ],
      },
    },
    {
      short: 'Recap',
      chapter: 'recap',
      title: 'Recap',
      body: [
        'Cache what is read often and changes rarely. Cache-aside fills the cache on misses; hit rate decides how much the database is spared. Delete on write and set TTLs to limit staleness, pick write-through or write-behind per kind of data, and let LRU or LFU decide what to drop. Coalesce misses, jitter expiry and remember "not found".',
        'Redis is only one layer: the browser, a CDN edge and an in-process cache can all answer earlier. The next story, **Content Delivery**, moves the cache to a city near the user.',
      ],
      metrics: { p95: 20, hit: 96, db: 7, stale: 0 },
      scene: cached(5, 0.4, 0.07, { load: 0.45 }),
    },
  ],
  lessons: ['b5-scale-caching', 'b5-cache-invalidation-stampede', 'b3-access-redis-caching', 'l5-caching-strategies', 'l5-in-memory-cache', 'l5-redis'],
  goTakeaway:
    'In Go, caching starts with a small interface (`Get`, `Set`, `Delete`) so handlers do not care whether Redis or a map sits behind it. An in-process cache is a map guarded by a `sync.Mutex` or `sync.RWMutex`, with `container/list` for LRU order. Pass the request `context.Context` to every cache call so a slow Redis cannot hang a handler, treat cache errors as misses, wrap refills in `singleflight.Group`, add jitter to TTLs, and for write-behind use a buffered channel drained by one goroutine on a `time.Ticker`, flushed again in your shutdown path.',
  thinking: {
    model: 'A cache is a second copy of the truth that is faster and possibly wrong. Every caching decision is a trade between how fast the copy is and how stale it may be, paid for in memory.',
    questions: [
      'What is the read/write ratio, and how skewed are the reads? A few hot keys cache well; uniform reads do not.',
      'How stale may this data be: never, seconds, hours?',
      'What makes a cached entry wrong, and who will delete or expire it?',
      'What does the cache key depend on (user, language, tenant), and could it leak one user\'s data to another?',
      'What happens to the database when the cache is empty, slow or down?',
    ],
    approach: [
      'Measure first: find the queries that cost the most in total (count × time), not the slowest single query.',
      'Start with cache-aside on the hottest read, with a TTL that matches its allowed staleness.',
      'Add delete-on-write after the commit for data that must update quickly.',
      'Protect the hot keys: single-flight refills, TTL jitter, early refresh; cache "not found" for missing keys.',
      'Watch miss rate, evictions and memory per key prefix, and rehearse a cold start before relying on the cache for capacity.',
    ],
    rulesOfThumb: [
      'Cache data that is read far more than it is written and can tolerate some staleness.',
      'Delete rather than overwrite on writes, and always set a TTL as a safety net.',
      'If the database cannot survive without the cache, the cache is part of your capacity plan.',
      'Do not cache per-user or private responses in a shared layer unless the key includes the user.',
    ],
    misconceptions: [
      { myth: 'A higher hit rate is a small improvement once you are past 90%.', reality: 'The miss rate is what reaches the database: going from 90% to 99% cuts database reads tenfold.' },
      { myth: 'Invalidation on write keeps the cache perfectly fresh.', reality: 'Races and lost deletes still happen; the TTL is what bounds how long a wrong value can live.' },
    ],
    models: ['read-write-ratio', 'tails-not-averages', 'what-if-it-fails'],
  },
  modelNote: 'A conceptual model: latencies, hit rates and CPU figures are illustrative, packet rates are slowed and not to scale, and cache fills are drawn as a separate packet for clarity.',
}
