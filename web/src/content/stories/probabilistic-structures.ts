import type { PacketKind, SceneEntity, SceneFlow, SceneLink, Story } from '../../types/story.ts'

// --- scene helpers (local to this story) -----------------------------------
// A photo app: three Go API servers, a stats aggregator and a dashboard.
// Positions are in screen units (sx right, sy down); `at` turns them into board x/y.
const at = (sx: number, sy: number) => ({ x: (sx - sy) / 2, y: (sx + sy) / 2 })
const users = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'users', ...at(-24, 0), count: 6, label: 'App users', ...extra,
})
const api = (n: number, sy: number, extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'server', ...at(-8, sy), label: `api-${n}`, sub: 'Go · net/http', load: 0.4, ...extra,
})
const agg = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'service', ...at(10, 0), label: 'Stats aggregator', sub: 'Go service', load: 0.3, ...extra,
})
const dash = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'monitor', ...at(26, -12), label: 'Dashboard', ...extra,
})

const fleetLinks = (): Record<string, SceneLink> => ({
  u1: { from: 'users', to: 'api1' },
  u2: { from: 'users', to: 'api2' },
  u3: { from: 'users', to: 'api3' },
  a1: { from: 'api1', to: 'agg' },
  a2: { from: 'api2', to: 'agg' },
  a3: { from: 'api3', to: 'agg' },
  ad: { from: 'agg', to: 'dash' },
})

/** Users hit the fleet; each server ships a summary to the aggregator, which feeds the dashboard. */
const fleetFlows = (toAgg: PacketKind, aggRate = 1.2, speed = 1): SceneFlow[] => [
  { route: [['u1', 'u2', 'u3']], pick: 'rr', rate: 2.4, back: true },
  { route: [['a1', 'a2', 'a3']], pick: 'rr', rate: aggRate, kind: toAgg, speed },
  { route: ['ad'], rate: 0.5, kind: 'msg' },
]

const fleet = (
  a: [Partial<SceneEntity>, Partial<SceneEntity>, Partial<SceneEntity>] = [{}, {}, {}],
  aggX: Partial<SceneEntity> = {},
  dashX: Partial<SceneEntity> = {},
  flows: SceneFlow[] = fleetFlows('msg'),
) => ({
  entities: { users: users(), api1: api(1, -20, a[0]), api2: api(2, 0, a[1]), api3: api(3, 20, a[2]), agg: agg(aggX), dash: dash(dashX) },
  links: fleetLinks(),
  flows,
})

// The signup check: a Bloom filter in front of the users table.
const signup = (bloomX: Partial<SceneEntity>, dbX: Partial<SceneEntity>, dbRate: number) => ({
  entities: {
    users: users({ label: 'People signing up' }),
    svc: { kind: 'server', ...at(-8, 0), label: 'signup service', sub: 'Go · net/http', go: 'http.Server', load: 0.35 } as SceneEntity,
    bloom: { kind: 'index', ...at(10, -12), label: 'Bloom filter', sub: 'bits in memory', ...bloomX } as SceneEntity,
    db: { kind: 'db', ...at(12, 12), label: 'users db', sub: 'Postgres', load: 0.3, ...dbX } as SceneEntity,
  },
  links: {
    u: { from: 'users', to: 'svc' },
    sb: { from: 'svc', to: 'bloom', label: 'maybe / no' },
    sd: { from: 'svc', to: 'db', label: 'confirm' },
  },
  flows: [
    { route: ['u'], rate: 2.4, back: true },
    { route: ['sb'], rate: 2.4, back: true, speed: 1.6 },
    { route: ['sd'], rate: dbRate, kind: 'slow', back: true },
  ] as SceneFlow[],
})

export const story: Story = {
  id: 'probabilistic-structures',
  part: 'data',
  title: 'Probabilistic Data Structures',
  summary: 'Bloom filters, HyperLogLog, count-min and mergeable histograms: tiny memory, bounded error, and why you cannot average p99s.',
  minutes: 10,
  level: 'advanced',
  metrics: [
    { id: 'mem', label: 'Memory for the answer', unit: 'bytes', good: 'low' },
    { id: 'exact', label: 'Exact would need', unit: 'bytes', good: 'low' },
    { id: 'err', label: 'Answer error', unit: 'pct', good: 'low' },
  ],
  legend: [
    'req',
    'res',
    { kind: 'heavy', label: 'full raw data' },
    { kind: 'msg', label: 'sketch / summary' },
    { kind: 'slow', label: 'disk or DB read' },
    { kind: 'write', label: 'exact event' },
    { kind: 'mine', label: 'one scraper IP' },
  ],
  goals: [
    { text: 'Why exact answers cost memory in proportion to the data', step: 0 },
    { text: 'How a Bloom filter says "definitely not" or "maybe"', step: 2 },
    { text: 'Sizing a Bloom filter, and what overfilling does', step: 3 },
    { text: 'Counting distinct items in 12 KB with HyperLogLog', step: 5 },
    { text: 'Merging sketches across servers and days', step: 6 },
    { text: 'Finding heavy hitters with count-min and a top-K heap', step: 7 },
    { text: 'Why averaging p99s gives a wrong answer', step: 8 },
    { text: 'Merging histograms to get a true fleet percentile', step: 9 },
    { text: 'When an approximate answer is not acceptable', step: 11 },
  ],
  steps: [
    {
      short: 'Exact costs',
      chapter: 'problem',
      title: 'Counting unique visitors eats the aggregator',
      body: [
        'Product wants one number on the dashboard: how many different people opened the app today. The obvious Go code keeps a `map[string]struct{}` of every user ID seen and reports `len(m)`.',
        'At 200 million distinct IDs and roughly 32 bytes per entry with map overhead, that is about 6.4 GB for one metric on one day. Each API server keeps its own set, and to combine them every server ships its whole set to the aggregator. Add "per country" or "per app version" and the memory multiplies.',
      ],
      callout: { kind: 'insight', text: 'An exact answer to "how many different?" or "have I seen this?" needs memory that grows with the number of distinct items. There is no clever trick around that if you need the exact number.' },
      metrics: { mem: 6.4e9, exact: 6.4e9, err: 0 },
      scene: fleet(
        [{}, {}, {}],
        { state: 'hot', load: 0.95, tags: [{ text: 'set of 200M IDs', tone: 'red', icon: 'alert' }, { text: 'RAM 6.4 GB', tone: 'red', icon: 'gauge' }] },
        {},
        fleetFlows('heavy', 0.9, 0.6),
      ),
    },
    {
      short: 'Trade accuracy',
      chapter: 'insight',
      title: 'Give up a little accuracy, get back almost all the memory',
      body: [
        'Nobody reads the visitor count to the last digit. "About 41.3 million, give or take 1%" is just as useful on a dashboard. Once we accept a small, *known* error, a family of structures called **sketches** opens up.',
        'Sketches share three properties: their size is fixed no matter how much data flows in, their error is bounded and can be calculated up front, and most of them **merge**: combine two sketches and you get the sketch of the combined data. Merging is what makes them fit a fleet of servers.',
      ],
      callout: { kind: 'tip', text: 'Before reaching for a sketch, ask what error the reader of the number can live with. If the answer is "none", stop here and pay for the exact version.' },
      changes: ['~ Requirement: exact → within about 1%', '+ Fixed-size summaries replace raw sets'],
      metrics: { mem: 6.4e9, exact: 6.4e9, err: 0 },
      scene: fleet(
        [{}, {}, {}],
        { tags: [{ text: 'fixed size', icon: 'box' }, { text: 'bounded error', icon: 'gauge' }, { text: 'mergeable', icon: 'merge' }] },
      ),
    },
    {
      short: 'Bloom filter',
      chapter: 'technique',
      title: 'A Bloom filter: "definitely not" or "maybe"',
      body: [
        'Signup asks "is this username taken?" on every keystroke. A **Bloom filter** answers in memory: an array of *m* bits and *k* hash functions. To add a name, hash it *k* ways and set those *k* bits. To check a name, look at the same *k* bits.',
        'If any of them is 0, the name was **definitely never added**: there are no false negatives. If all are 1, the name is **maybe** there, because other names may have set those bits. So the service only queries Postgres on a "maybe", and the database still gives the final word.',
      ],
      callout: { kind: 'insight', text: 'A false positive costs one extra database lookup, never a wrong answer, because the database confirms. That is the pattern: the sketch filters, the source of truth decides.' },
      changes: ['+ Bloom filter for 10M usernames', '~ Postgres sees only the "maybe" answers'],
      metrics: { mem: 1.2e7, exact: 4e8, err: 1 },
      scene: signup(
        { state: 'new', tags: [{ text: 'm = 96M bits', icon: 'hash' }, { text: 'k = 7 hashes', icon: 'key' }] },
        {},
        0.4,
      ),
      go: {
        code: `type Bloom struct {
	bits   []uint64
	m, k   uint64
	s1, s2 maphash.Seed
}

func (b *Bloom) Add(key string) {
	h1, h2 := maphash.String(b.s1, key), maphash.String(b.s2, key)
	for i := range b.k {
		n := (h1 + i*h2) % b.m // double hashing: k indexes from 2 hashes
		b.bits[n/64] |= 1 << (n % 64)
	}
}

func (b *Bloom) MayContain(key string) bool {
	h1, h2 := maphash.String(b.s1, key), maphash.String(b.s2, key)
	for i := range b.k {
		n := (h1 + i*h2) % b.m
		if b.bits[n/64]&(1<<(n%64)) == 0 {
			return false // definitely never added
		}
	}
	return true // maybe added
}`,
        caption: 'Two `hash/maphash` hashes give all *k* bit positions (`h1 + i·h2`). `maphash` seeds are random per process, so this filter lives in one process; a filter you persist or share between machines needs a stable, agreed hash and seed.',
        lesson: 'l1-ops-bitwise',
      },
    },
    {
      short: 'Overfilled',
      chapter: 'tradeoff',
      predict: {
        question: 'The filter was sized for 10 million names at 1% false positives. Signups grow and it now holds 30 million. Roughly what happens to the false-positive rate?',
        hint: 'The bit array did not grow. What fraction of its bits are 1 now?',
      },
      title: 'Size it for n, then watch n',
      body: [
        'The standard formulas say a 1% false-positive rate needs about 9.6 bits per item with *k* ≈ 7; 0.1% needs about 14.4 bits. So 10 million names fit in roughly 12 MB, against hundreds of MB for an exact set. These are approximate textbook figures, and they hold only for the item count you sized for.',
        'Keep adding and more bits turn to 1. At twice the planned count the rate is around 16%; at three times it is around 40%, and Postgres takes most of the traffic again. You also cannot delete from a plain Bloom filter: clearing a bit might erase other names. **Counting Bloom filters** and **cuckoo filters** support deletes at extra cost per item.',
      ],
      callout: { kind: 'warn', text: 'Export the item count and the share of bits set as metrics, and alert well before the planned capacity. The fix is to rebuild a bigger filter from the database, so make that a routine job, not an emergency.' },
      changes: ['~ Items 10M → 30M, same 12 MB', '~ False positives 1% → about 40%', '~ Postgres load climbs back up'],
      metrics: { mem: 1.2e7, exact: 1.2e9, err: 43 },
      scene: signup(
        { state: 'hot', load: 0.95, tags: [{ text: '3× planned items', tone: 'red', icon: 'alert' }, { text: 'most bits set', tone: 'red', icon: 'hash' }] },
        { state: 'hot', load: 0.85 },
        1.6,
      ),
    },
    {
      short: 'Where used',
      chapter: 'case',
      title: 'Case: a storage engine skips files it cannot need',
      body: [
        'The best-known Bloom filters sit inside LSM-tree storage engines such as RocksDB and Cassandra. Data lives in many immutable sorted files (SSTables), and a read for a missing key might otherwise open every one of them. Each file carries a Bloom filter, kept in memory: a lookup checks the filters first and only reads files that answer "maybe".',
        'The same shape appears elsewhere: a web crawler asking "have I already fetched this URL?", a feed skipping posts a user has already seen, our signup check. In each case a rare false positive costs a little extra work, and a "no" is always safe to trust.',
      ],
      callout: { kind: 'tip', text: 'Notice what a false positive means in each use. For a crawler it means skipping a page it never fetched. That is fine for a crawler, and unacceptable for, say, deduplicating payments.' },
      changes: ['+ One filter per SSTable, in memory', '~ Missing keys answered with no disk read', '~ Username filter rebuilt for 30M'],
      metrics: { mem: 3.6e7, exact: 1.2e9, err: 1 },
      scene: {
        entities: {
          users: users({ label: 'Readers', count: 5 }),
          kv: { kind: 'server', ...at(-8, 0), label: 'KV service', sub: 'Go · LSM engine', go: 'http.Server', load: 0.35 },
          filt: { kind: 'cache', ...at(10, -14), label: 'Bloom filters', sub: 'one per SSTable', tags: [{ text: 'in RAM', icon: 'zap' }] },
          s1: { kind: 'log', ...at(8, 4), label: 'SSTable 1', tags: [{ text: 'no', tone: 'green', icon: 'check' }] },
          s2: { kind: 'log', ...at(16, 16), label: 'SSTable 2', tags: [{ text: 'maybe', tone: 'amber', icon: 'search' }] },
          s3: { kind: 'log', ...at(24, 28), label: 'SSTable 3', tags: [{ text: 'no', tone: 'green', icon: 'check' }] },
        },
        links: {
          u: { from: 'users', to: 'kv' },
          kf: { from: 'kv', to: 'filt' },
          k1: { from: 'kv', to: 's1', style: 'off' },
          k2: { from: 'kv', to: 's2' },
          k3: { from: 'kv', to: 's3', style: 'off' },
        },
        flows: [
          { route: ['u'], rate: 2.4, back: true },
          { route: ['kf'], rate: 2.4, back: true, speed: 1.6 },
          { route: ['k2'], rate: 0.4, kind: 'slow', back: true },
        ],
      },
    },
    {
      short: 'HyperLogLog',
      chapter: 'technique',
      title: 'HyperLogLog: count distinct in 12 KB',
      body: [
        'Back to unique visitors. **HyperLogLog** hashes each user ID and looks at the run of leading zero bits. A run of 20 zeros happens about once in a million random hashes, so the longest run seen hints at how many distinct values went by. Seeing the same ID twice changes nothing, because its hash is the same.',
        'One run is a noisy guess, so HLL splits hashes across *m* registers, keeps the longest run in each, and combines them with a harmonic mean. The standard error is about 1.04/√m. With 16,384 six-bit registers that is about 0.8% in about 12 KB, whether the true count is a thousand or a billion. Redis ships exactly this as `PFADD` and `PFCOUNT`.',
      ],
      callout: { kind: 'insight', text: '12 KB instead of 6.4 GB, for an error smaller than most people can see on a chart. Memory stays the same as the data grows; only the error bound matters.' },
      changes: ['− 200M-entry ID set', '+ One 12 KB HLL per server', '~ Error about 0.8%, by design'],
      metrics: { mem: 12288, exact: 6.4e9, err: 0.8 },
      scene: fleet(
        [{ tags: [{ text: 'HLL 12 KB', icon: 'hash' }] }, { tags: [{ text: 'HLL 12 KB', icon: 'hash' }] }, { tags: [{ text: 'HLL 12 KB', icon: 'hash' }] }],
        { load: 0.15, tags: [{ text: '≈ 41.3M uniques', icon: 'users' }] },
      ),
    },
    {
      short: 'Merge',
      chapter: 'technique',
      predict: {
        question: 'Monday had 30M unique visitors and Tuesday had 28M. Can you add them to get unique visitors for the two days?',
        hint: 'Many people open the app on both days.',
      },
      title: 'Sketches merge; counts do not',
      body: [
        'Adding 30M and 28M counts every two-day visitor twice. The exact fix is a union of the two ID sets, which is what we could not afford. HLL merges instead: take the maximum of each register across two sketches, and the result is exactly the sketch you would have built from both days of data.',
        'So each server keeps one HLL per day, the aggregator merges servers into a daily sketch (Redis: `PFMERGE`) and merges days into weeks and months on demand. Unions are cheap and accurate. Intersections ("visited Monday *and* Tuesday") are not: you can estimate them from unions, but the error grows quickly when the overlap is small.',
      ],
      callout: { kind: 'tip', text: 'Store the sketch, not just the number it produced. A stored number can never be merged later; a stored sketch can answer any union you think of next quarter.' },
      changes: ['+ One HLL per server per day', '+ Merge = max of each register', '~ Weekly uniques from 7 stored sketches'],
      metrics: { mem: 86016, exact: 1.6e10, err: 0.8 },
      scene: {
        entities: {
          ...fleet().entities,
          agg: agg({ tags: [{ text: 'max per register', icon: 'merge' }] }),
          dash: dash({ tags: [{ text: 'week ≈ 96M uniques', icon: 'users' }] }),
          store: { kind: 'kv', ...at(26, 10), label: 'Sketch store', sub: 'one HLL per day', state: 'new', tags: [{ text: 'Mon', icon: 'list' }, { text: 'Tue', icon: 'list' }] },
        },
        links: { ...fleetLinks(), as: { from: 'agg', to: 'store' } },
        flows: [...fleetFlows('msg'), { route: ['as'], rate: 0.5, kind: 'write' }],
      },
    },
    {
      short: 'Heavy hitters',
      chapter: 'technique',
      title: 'Count-min and top-K: who is sending most of the traffic?',
      body: [
        'A scraper is hammering `api-1`, and we want the top ten client IPs right now. An exact counter per IP is a map that grows with every new address. A **count-min sketch** is *d* rows of *w* counters, each row with its own hash. Adding an IP increments one counter per row; the estimate is the **minimum** across rows.',
        'Collisions can only add to a counter, so count-min **overestimates, never underestimates**. Wider rows shrink the error (it is at most about *e/w* of the total count) and more rows make a bad estimate less likely (about *e^-d*). Pair it with a small heap of the current top-K candidates and you have heavy hitters: hot cache keys, noisy tenants, abusive IPs for the rate limiter.',
      ],
      callout: { kind: 'warn', text: 'An attacker who knows your hash can craft keys that collide and inflate an innocent IP\'s count. Use seeded hashes and treat the sketch as a signal for a closer look, not as proof for an automatic ban.' },
      changes: ['+ Count-min 4 × 2,048 per server', '+ Top-10 heap of candidate IPs', '~ Scraper found in seconds'],
      metrics: { mem: 32768, exact: 2.5e9, err: 0.1 },
      scene: {
        entities: {
          ...fleet().entities,
          bots: { kind: 'users', ...at(-24, -24), count: 3, label: 'Scraper', tags: [{ text: 'one IP', tone: 'red', icon: 'bot' }] },
          api1: api(1, -20, { state: 'hot', load: 0.9 }),
          agg: agg({ tags: [{ text: 'count-min 4×2048', icon: 'hash' }, { text: 'top-10 heap', icon: 'list' }] }),
          dash: dash({ tags: [{ text: 'top IP: 31% of calls', tone: 'red', icon: 'alert' }] }),
        },
        links: { ...fleetLinks(), b1: { from: 'bots', to: 'api1' } },
        flows: [...fleetFlows('msg'), { route: ['b1'], rate: 2, kind: 'mine', back: true }],
      },
      go: {
        code: `type CountMin struct {
	rows  [][]uint32 // d rows of w counters
	seeds []maphash.Seed
}

func (c *CountMin) Add(key string) {
	for i, row := range c.rows {
		row[maphash.String(c.seeds[i], key)%uint64(len(row))]++
	}
}

// Estimate never undercounts: collisions only add.
func (c *CountMin) Estimate(key string) uint32 {
	est := uint32(math.MaxUint32)
	for i, row := range c.rows {
		est = min(est, row[maphash.String(c.seeds[i], key)%uint64(len(row))])
	}
	return est
}`,
        caption: 'Count-min in a few lines. It is not safe for concurrent use: guard it with a `sync.Mutex`, or give each goroutine its own and add them cell by cell, which works because sketches with the same shape and seeds merge by addition.',
        lesson: 'b5-cache-invalidation-stampede',
      },
    },
    {
      short: 'Average p99',
      chapter: 'problem',
      predict: {
        question: 'api-1 served 8,000 requests with a p99 of 800 ms; api-2 and api-3 served 1,000 each with a p99 of 40 ms. The dashboard averages the three p99s. What does it show, and what is the true fleet p99?',
        hint: 'The fleet p99 is the latency that 1% of all 10,000 requests exceed. Where are the 100 slowest requests?',
      },
      title: 'The dashboard averages p99s, and hides the pain',
      body: [
        'Each server reports its own p99 and the dashboard takes the mean: (800 + 40 + 40) / 3 ≈ 293 ms. Looks fine. But across all 10,000 requests, the slowest 1% is 100 requests, and api-1 alone had 400 requests at 800 ms. The true fleet p99 is 800 ms. The average is off by more than half, in the direction that hides an incident.',
        'Percentiles are not additive. An average of p99s weighs a quiet server the same as a busy one, and it can land too high or too low depending on the mix. The same mistake happens over time: averaging sixty per-minute p99s into an "hourly p99" lets quiet minutes dilute the busy ones.',
      ],
      callout: { kind: 'warn', text: 'If a chart says "avg" next to a percentile, ask how it was computed. You cannot get a correct percentile from other percentiles; you need the underlying distribution.' },
      changes: ['~ Each server exports only its p99', '~ Dashboard: mean of p99s = 293 ms', '− True p99 (800 ms) invisible'],
      metrics: { mem: 24, exact: 1.9e7, err: 63 },
      scene: fleet(
        [
          { state: 'hot', load: 0.9, tags: [{ text: 'p99 800 ms', tone: 'red', icon: 'clock' }, { text: '8,000 reqs', icon: 'activity' }] },
          { load: 0.2, tags: [{ text: 'p99 40 ms', tone: 'green', icon: 'clock' }, { text: '1,000 reqs', icon: 'activity' }] },
          { load: 0.2, tags: [{ text: 'p99 40 ms', tone: 'green', icon: 'clock' }, { text: '1,000 reqs', icon: 'activity' }] },
        ],
        { tags: [{ text: 'mean of p99s', tone: 'amber', icon: 'alert' }] },
        { tags: [{ text: 'p99 293 ms (wrong)', tone: 'red', icon: 'alert' }] },
      ),
    },
    {
      short: 'Merge buckets',
      chapter: 'solution',
      title: 'Ship histograms, add the buckets, then read the quantile',
      body: [
        'Instead of a p99, each server exports a **histogram**: counts of requests per latency bucket (≤25 ms, ≤50 ms, ≤100 ms ... ≤2.5 s), the same buckets on every server. Adding bucket counts across servers and across minutes is exact, because counts *are* additive. Only after merging do we read the quantile.',
        'Merged, 9,600 requests sit at ≤50 ms and 400 in the 500 ms–1 s bucket, so the 9,900th request is in that bucket. Reading its upper bound says "under 1 s"; interpolating inside it, as Prometheus\' `histogram_quantile` does, gives about 875 ms against a true 800 ms. In PromQL that is `histogram_quantile(0.99, sum by (le) (rate(http_request_duration_seconds_bucket[5m])))`: sum the buckets first, take the quantile last.',
      ],
      callout: { kind: 'tip', text: 'Put bucket edges around your SLO threshold. If the target is "99% under 300 ms", a bucket boundary at exactly 300 ms makes the SLO question exact even though the quantile estimate is not. Prometheus summaries compute quantiles on each client and cannot be merged this way.' },
      changes: ['~ Servers export bucket counts, not p99s', '+ Aggregator sums counts by bucket', '~ Fleet p99 ≈ 875 ms (true 800)'],
      metrics: { mem: 192, exact: 1.9e7, err: 9 },
      scene: fleet(
        [
          { state: 'hot', load: 0.9, tags: [{ text: 'histogram', icon: 'layers' }] },
          { load: 0.2, tags: [{ text: 'histogram', icon: 'layers' }] },
          { load: 0.2, tags: [{ text: 'histogram', icon: 'layers' }] },
        ],
        { tags: [{ text: 'sum by bucket', icon: 'merge' }] },
        { tags: [{ text: 'fleet p99 ≈ 875 ms', tone: 'red', icon: 'clock' }] },
      ),
      go: {
        code: `// Same bucket upper bounds (ms) on every server.
var bounds = []float64{25, 50, 100, 250, 500, 1000, 2500, math.Inf(1)}

// Merge adds bucket counts: exact, unlike averaging p99s.
func Merge(dst, src []uint64) {
	for i, n := range src {
		dst[i] += n
	}
}

// Quantile returns the upper bound of the bucket holding quantile q.
func Quantile(counts []uint64, q float64) float64 {
	var total, seen uint64
	for _, n := range counts {
		total += n
	}
	for i, n := range counts {
		seen += n
		if float64(seen) >= q*float64(total) {
			return bounds[i]
		}
	}
	return math.Inf(1)
}`,
        caption: 'Merge first, read the quantile last. These counts are per bucket; Prometheus stores cumulative `le` buckets, which add the same way. Reading the upper bound is conservative; interpolating inside the bucket gets closer.',
        lesson: 'l7-metrics-prometheus',
      },
    },
    {
      short: 'Tail sketches',
      chapter: 'technique',
      title: 'When fixed buckets are too coarse: HDR histograms and t-digest',
      body: [
        'Fixed buckets need you to guess the range and resolution in advance. Two structures avoid the guess. An **HDR histogram** uses buckets that grow exponentially with linear sub-buckets inside, so every value is recorded to a fixed number of significant digits (say three, about 0.1% relative error) across a wide range, from microseconds to minutes. Its size is fixed by those settings, typically tens to a few hundred kilobytes, not by how many values you record. Two HDR histograms with the same settings merge by adding counts.',
        'A **t-digest** keeps a list of weighted centroids, small near the tails and large in the middle, so extreme quantiles like p99.9 stay accurate in a few kilobytes. Merging t-digests is approximate but works well in practice. Load-testing tools and many metrics libraries use one or the other.',
      ],
      callout: { kind: 'insight', text: 'Every percentile structure is a choice of where to spend resolution. Fixed buckets spend it where you put the edges; HDR spends it evenly in relative terms; t-digest spends it on the tails.' },
      changes: ['+ HDR histogram per server', '+ t-digest for p99.9 in reports', '~ Relative error about 0.1%'],
      metrics: { mem: 40000, exact: 1.9e7, err: 0.1 },
      scene: fleet(
        [
          { state: 'hot', load: 0.9, tags: [{ text: 'HDR histogram', icon: 'layers' }] },
          { load: 0.2, tags: [{ text: 'HDR histogram', icon: 'layers' }] },
          { load: 0.2, tags: [{ text: 'HDR histogram', icon: 'layers' }] },
        ],
        { tags: [{ text: 'merge by adding', icon: 'merge' }, { text: 't-digest tails', icon: 'trend' }] },
        { tags: [{ text: 'p99 812 · p99.9 1.4 s', icon: 'clock' }] },
      ),
    },
    {
      short: 'Not here',
      chapter: 'case',
      title: 'Case: finance wants to bill per unique viewer',
      body: [
        'Sales sees the unique-viewer count and wants to charge customers for it. That number has a 0.8% error by design, and customers will dispute any invoice that cannot be reproduced. Billing, quotas in contracts, legal and audit records, and anything that must match across systems get **exact counts** from an event log, computed in a batch job, even if it is slower and bigger.',
        'Run the two side by side. Sketches keep driving dashboards and alerts; the ledger records every billable event exactly once. Every so often, compare the sketch to an exact count on a sample day and alert if the gap exceeds the promised bound: a sketch with a bug looks just as confident as a correct one.',
      ],
      callout: { kind: 'warn', text: 'Ask "what does a wrong answer cost, and who notices?" A dashboard off by 1% costs nothing. An invoice off by 1% costs trust, and a dedup that wrongly says "seen it" silently drops real data.' },
      changes: ['+ Exact billing ledger from events', '~ Sketches stay for dashboards and alerts', '+ Daily check: sketch vs exact sample'],
      metrics: { mem: 40000, exact: 1.9e7, err: 0.1 },
      scene: {
        entities: {
          ...fleet().entities,
          agg: agg({ tags: [{ text: 'dashboards only', icon: 'eye' }] }),
          ledger: { kind: 'db', ...at(12, 22), label: 'Billing ledger', sub: 'exact · every event', state: 'new', tags: [{ text: 'exact', tone: 'green', icon: 'check' }] },
        },
        links: {
          ...fleetLinks(),
          l1: { from: 'api1', to: 'ledger' },
          l2: { from: 'api2', to: 'ledger' },
          l3: { from: 'api3', to: 'ledger' },
        },
        flows: [...fleetFlows('msg'), { route: [['l1', 'l2', 'l3']], pick: 'rr', rate: 1.2, kind: 'write' }],
      },
    },
    {
      short: 'Recap',
      chapter: 'recap',
      title: 'Recap',
      body: [
        'Exact "how many different" and "seen it?" answers cost memory in proportion to the data. Sketches trade a known, bounded error for fixed memory and easy merging: a Bloom filter says "definitely not" or "maybe" (size it for n and watch the fill), HyperLogLog counts distinct items in 12 KB and merges by register max, count-min plus a heap finds heavy hitters and only overestimates, and histograms, HDR histograms and t-digests give percentiles you can merge. Never average percentiles; add the distributions, then read the quantile. Keep exact counts for anything billed, contracted or audited.',
        'Those histograms have to be stored, downsampled and queried for months, alongside millions of other series. That is the story **Time-series & Metrics Storage**.',
      ],
      metrics: { mem: 12288, exact: 6.4e9, err: 0.8 },
      scene: {
        entities: {
          ...fleet().entities,
          agg: agg({ tags: [{ text: 'HLL · CMS · histograms', icon: 'layers' }] }),
          store: { kind: 'kv', ...at(26, 10), label: 'Sketch store', sub: 'mergeable summaries' },
        },
        links: { ...fleetLinks(), as: { from: 'agg', to: 'store' } },
        flows: [...fleetFlows('msg'), { route: ['as'], rate: 0.4, kind: 'write' }],
      },
    },
  ],
  lessons: ['b1-est-latency-throughput', 'b3-idx-lsm-trees', 'b3-access-redis-structures', 'l7-metrics-types', 'l7-metrics-prometheus', 'b5-cache-invalidation-stampede'],
  goTakeaway:
    'In Go a sketch is usually a small struct over a slice (`[]uint64` of bits, `[][]uint32` of counters, `[]uint64` of bucket counts) plus a hash: `hash/maphash` for in-process structures (fast, randomly seeded, so attackers cannot aim collisions), or a fixed hash such as `hash/fnv` when the sketch is persisted or merged across machines and every process must agree. Sketches are not goroutine-safe by default: guard them with a `sync.Mutex`, or keep one per goroutine and merge, which is cheap because merging is what sketches are built for. For latency, record into a `prometheus.Histogram` (or an HDR histogram) rather than computing percentiles in the handler, and let the query layer sum buckets before it asks for a quantile.',
  modelNote: 'A conceptual model: memory sizes, error rates, request counts and latencies are illustrative or order-of-magnitude. The Bloom and HyperLogLog error figures are the standard approximate formulas, not guarantees for any product. Three servers stand in for a fleet, and packets are slowed so they can be followed.',
  thinking: {
    model: 'An exact answer to "how many distinct?", "seen before?" or "which are biggest?" needs memory that grows with the data. A sketch fixes the memory and lets you choose the error, and because most sketches merge, you can compute them anywhere and combine them later. Percentiles follow the same rule: keep and merge the distribution, never the summary number.',
    questions: [
      'What question is being asked: membership, distinct count, frequency, or a quantile?',
      'What error can the reader of this number live with, and in which direction (over or under)?',
      'How many items will there be at peak, and what would the exact version cost in memory?',
      'Does the result need to merge across servers, shards or time windows?',
      'What does a wrong answer cost, and does a source of truth confirm it?',
    ],
    approach: [
      'Estimate the exact cost first: distinct items × bytes per item, times every dimension you slice by.',
      'Match the question to the structure: Bloom for "seen?", HyperLogLog for distinct counts, count-min plus a heap for heavy hitters, histograms or t-digest for quantiles.',
      'Size it from the error formula for the peak item count, and export its fill or item count as a metric.',
      'Store mergeable sketches, not final numbers, and merge before you read a quantile or a count.',
      'Keep an exact path for anything billed or audited, and check the sketch against an exact sample regularly.',
    ],
    rulesOfThumb: [
      'About 10 bits per item buys a 1% Bloom false-positive rate; each extra ~4.8 bits divides it by ten.',
      'HyperLogLog with 16,384 registers: about 12 KB and about 0.8% error at any count.',
      'Never average percentiles across servers or time. Sum histogram buckets, then compute the quantile.',
      'A sketch should filter or estimate; when the answer must be right, a source of truth confirms it.',
    ],
    misconceptions: [
      { myth: 'A Bloom filter can wrongly say an item is missing.', reality: 'It never gives false negatives. It can only say "maybe" for an item that was never added, and that rate rises as it fills past its design size.' },
      { myth: 'The average of each server\'s p99 is the fleet p99.', reality: 'Percentiles do not average. A busy, slow server can make the true p99 several times the average of p99s; only merging the distributions gives the right number.' },
      { myth: 'Approximate means unreliable.', reality: 'Sketch errors are bounded and computable in advance. The danger is using them where the cost of any error is high, not the error itself.' },
    ],
    models: ['tails-not-averages', 'estimate-first', 'name-the-tradeoff'],
  },
}
