import type { SceneEntity, SceneFlow, SceneLink, Story } from '../../types/story.ts'

// --- scene helpers (local to this story) -----------------------------------
// A fleet of Go services exposes /metrics; a scraper pulls them every 15 s into a time-series
// database (TSDB) that dashboards and alert rules query.
type Svc = 'a' | 'b' | 'c'
// Positions are in screen units (sx right, sy down); `at` turns them into board x/y.
const at = (sx: number, sy: number) => ({ x: (sx - sy) / 2, y: (sx + sy) / 2 })

const svc = (label: string, sy: number, extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'service', ...at(-16, sy), label, sub: 'Go · /metrics', go: 'http.Server', load: 0.4, ...extra,
})
const services = (extra: Partial<Record<Svc, Partial<SceneEntity>>> = {}) => ({
  a: svc('checkout', -18, extra.a),
  b: svc('search', 2, extra.b),
  c: svc('payments', 22, extra.c),
})
const scraper = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'worker', x: -2, y: 0, label: 'Scraper', sub: 'pulls every 15 s', go: 'time.Ticker', load: 0.3, ...extra,
})
const tsdb = (load: number, extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'db', x: 5, y: 0, label: 'TSDB', sub: 'head + blocks', load, ...extra,
})
const dash = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'monitor', x: 12, y: 6, label: 'Dashboards', sub: 'and alert rules', ...extra,
})
const rollup = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'job', x: 5, y: -7, label: 'Downsampler', sub: 'min · max · sum · count', load: 0.3, ...extra,
})
const cold = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'storage', x: 12, y: -7, label: 'Object storage', sub: '5 min · 1 h rollups', ...extra,
})

/** Scrape links (scraper → each service), the write link and the dashboard query link. */
const pullLinks = (extra: Record<string, Partial<SceneLink>> = {}, target = 'tsdb'): Record<string, SceneLink> => ({
  pa: { from: 'scraper', to: 'a', ...extra.pa },
  pb: { from: 'scraper', to: 'b', ...extra.pb },
  pc: { from: 'scraper', to: 'c', ...extra.pc },
  w: { from: 'scraper', to: target, ...extra.w },
  q: { from: 'dash', to: target, ...extra.q },
})

const pullFlows = (write = 2, query: SceneFlow['kind'] = 'req', queryRate = 0.6): SceneFlow[] => [
  { route: [['pa', 'pb', 'pc']], pick: 'rr', rate: 1.5, back: true },
  { route: ['w'], rate: write, kind: 'write' },
  { route: ['q'], rate: queryRate, kind: query, back: true },
]

const base = (
  dbLoad: number,
  db: Partial<SceneEntity> = {},
  svcs: Partial<Record<Svc, Partial<SceneEntity>>> = {},
  flows: SceneFlow[] = pullFlows(),
) => ({
  entities: { ...services(svcs), scraper: scraper(), tsdb: tsdb(dbLoad, db), dash: dash() },
  links: pullLinks(),
  flows,
})

export const story: Story = {
  id: 'time-series',
  part: 'data',
  title: 'Time-series & Metrics Storage',
  summary: 'Billions of points with timestamps: compression, downsampling, retention tiers and the label cardinality that blows it all up.',
  minutes: 10,
  level: 'intermediate',
  metrics: [
    { id: 'series', label: 'Active series', unit: 'count', good: 'low' },
    { id: 'bps', label: 'Bytes per sample', unit: 'none', good: 'low' },
    { id: 'query', label: 'Dashboard query', unit: 'ms', good: 'low' },
    { id: 'storage', label: 'Storage needed', unit: 'bytes', good: 'low' },
  ],
  legend: [
    { kind: 'req', label: 'scrape / query' },
    'res',
    { kind: 'write', label: 'samples' },
    { kind: 'heavy', label: 'huge range scan' },
    { kind: 'fail', label: 'failed scrape / query' },
  ],
  goals: [
    { text: 'Why one row per sample in a SQL table falls over', step: 0 },
    { text: 'What a series is: a metric name plus one set of label values', step: 1 },
    { text: 'How a TSDB lays data out: head block, WAL, immutable blocks, compaction', step: 2 },
    { text: 'Pull versus push, and what a failed scrape tells you', step: 3 },
    { text: 'How delta-of-delta and XOR encoding shrink a sample to about a byte', step: 4 },
    { text: 'Downsampling that keeps spikes, and retention tiers by age', step: 6 },
    { text: 'Spotting and defusing a label cardinality explosion', step: 8 },
    { text: 'Counter resets, rate() and what a histogram costs in series', step: 10 },
  ],
  steps: [
    {
      short: 'Rows',
      chapter: 'problem',
      title: 'One row per sample',
      body: [
        'We run 200 Go service instances, each exposing about 1,000 numbers: request counts, latencies, goroutines, heap size. A first attempt stores every reading as a row in Postgres: `metrics(ts, name, labels, value)` with an index on `(name, ts)`.',
        'Every 15 seconds that is 200,000 new rows, about 13,000 inserts a second and over a billion rows a day. With row headers and index entries each sample costs tens of bytes, the index never stops growing, and a seven-day graph scans millions of rows. Deleting last month is a giant `DELETE` that bloats the table further.',
      ],
      callout: { kind: 'insight', text: 'The data is not hard. Its shape is unusual: huge write rate, no updates, reads by time range, and recent data read far more than old data.' },
      metrics: { series: 200000, bps: '≈ 60 B', query: 9000, storage: 25e12 },
      scene: {
        entities: {
          ...services(),
          scraper: scraper({ sub: 'INSERT per sample' }),
          pg: { kind: 'db', x: 5, y: 0, label: 'Postgres', sub: 'one row per sample', load: 0.92, state: 'hot', tags: [{ text: 'index bloat', tone: 'red', icon: 'alert' }] },
          dash: dash({ state: 'slow', tags: [{ text: '7-day graph: 9 s', tone: 'amber', icon: 'clock' }] }),
        },
        links: pullLinks({}, 'pg'),
        flows: pullFlows(4, 'heavy', 0.5),
      },
    },
    {
      short: 'Series',
      chapter: 'insight',
      predict: {
        question: 'A metric `http_requests_total` has labels `route` (25 values) and `code` (6 values) on 200 instances. How many separate time series is that, at most?',
        hint: 'Each distinct combination of label values is its own series.',
      },
      title: 'A series is a name plus one exact set of labels',
      body: [
        'Look at one reading: `http_requests_total{route="/cart", code="200", instance="10.0.3.7"} 1847 @ 12:00:15`. The name and the full label set identify a **series**. Each series is a list of (timestamp, value) pairs that only ever grows at the end.',
        'Every distinct label combination is a new series: 25 routes × 6 codes × 200 instances is up to 30,000 series for that one metric. Points arrive in time order, are never edited, and are read as ranges ("the last hour of this series"). That is an append-only log per series, not a table of rows.',
      ],
      callout: { kind: 'tip', text: 'Before adding a label, multiply: series = product of the number of values of every label. That one estimate predicts most of the cost.' },
      metrics: { series: 200000, bps: '≈ 60 B', query: 9000, storage: 25e12 },
      scene: {
        entities: {
          ...services(),
          scraper: scraper(),
          pg: { kind: 'db', x: 5, y: 0, label: 'Postgres', sub: 'one row per sample', load: 0.92, state: 'hot' },
          dash: dash({ state: 'slow' }),
          note: { kind: 'note', x: 5, y: -7, label: 'series = name + labels', sub: 'append, read by range' },
        },
        links: pullLinks({}, 'pg'),
        flows: pullFlows(4, 'heavy', 0.5),
      },
    },
    {
      short: 'TSDB',
      chapter: 'solution',
      title: 'A database shaped like the data',
      body: [
        'A **time-series database** keeps recent samples in an in-memory **head block**, grouped by series, and appends every sample to a **write-ahead log** so a crash loses nothing. Every couple of hours (two hours by default in Prometheus) the head is cut into an immutable **block** on disk: compressed chunks per series plus an inverted index from each label value to the series that carry it.',
        'Background **compaction** merges small blocks into bigger ones, much like an LSM tree. Retention is cheap: a block covers a fixed time window, so expiring old data means deleting whole block directories, not rows.',
      ],
      callout: { kind: 'insight', text: 'Partitioning by time turns the two expensive operations, "read a time range" and "forget old data", into "open a few files" and "delete a directory".' },
      changes: ['− Postgres row per sample', '+ Head block in RAM + WAL', '+ Immutable time blocks on disk', '~ 7-day graph 9 s → 0.6 s'],
      metrics: { series: 200000, bps: '16 B', query: 600, storage: 6.7e12 },
      scene: {
        entities: {
          ...services(),
          scraper: scraper(),
          head: { kind: 'cache', x: 5, y: -4, label: 'Head block', sub: 'RAM · last ~2 h', load: 0.5, state: 'new' },
          wal: { kind: 'log', x: 5, y: 4, label: 'WAL', sub: 'replayed after crash', state: 'new' },
          blocks: { kind: 'storage', x: 12, y: 0, label: 'Blocks', sub: 'immutable · compacted', state: 'new' },
          dash: dash({ y: 7 }),
        },
        links: {
          pa: { from: 'scraper', to: 'a' },
          pb: { from: 'scraper', to: 'b' },
          pc: { from: 'scraper', to: 'c' },
          wh: { from: 'scraper', to: 'head' },
          ww: { from: 'scraper', to: 'wal' },
          hb: { from: 'head', to: 'blocks', style: 'dashed', label: 'cut every 2 h' },
          q: { from: 'dash', to: 'blocks' },
        },
        flows: [
          { route: [['pa', 'pb', 'pc']], pick: 'rr', rate: 1.5, back: true },
          { route: ['wh'], rate: 2, kind: 'write' },
          { route: ['ww'], rate: 2, kind: 'write' },
          { route: ['hb'], rate: 0.3, kind: 'write' },
          { route: ['q'], rate: 0.6, back: true },
        ],
      },
    },
    {
      short: 'Pull',
      chapter: 'technique',
      title: 'Pull, push, and the scrape that failed',
      body: [
        'Each Go service serves its current numbers at `GET /metrics`; the scraper finds targets through service discovery and pulls them on a fixed interval. A failed scrape is itself a signal: Prometheus records `up == 0` for that target, so "payments stopped answering" shows up even when payments can report nothing.',
        'Pull does not fit everything. A batch job that lives for 40 seconds may finish before the next scrape, so it pushes its final numbers instead, through a push gateway or an OpenTelemetry (OTLP) collector. Many fleets mix both: pull for long-running services, push for short-lived jobs and for devices behind NAT.',
      ],
      callout: { kind: 'tip', text: 'Alert on `up == 0` and on scrape duration. A target that silently disappears from discovery stops producing alerts too, so also alert when the number of targets drops.' },
      changes: ['+ Service discovery feeds targets', '+ Batch job pushes on exit', '~ payments down: up == 0 recorded'],
      metrics: { series: 200000, bps: '16 B', query: 600, storage: 6.7e12 },
      scene: {
        entities: {
          ...services({ c: { state: 'down', load: 0, tags: [{ text: 'up == 0', tone: 'red', icon: 'alert' }] } }),
          scraper: scraper({ tags: [{ text: 'pull', icon: 'refresh' }] }),
          tsdb: tsdb(0.35),
          dash: dash(),
          batch: { kind: 'job', x: -3, y: 8, label: 'Nightly export', sub: 'lives 40 s', tags: [{ text: 'push', icon: 'zap' }] },
        },
        links: {
          ...pullLinks({ pc: { fail: 1 } }),
          push: { from: 'batch', to: 'tsdb', style: 'dashed', label: 'push on exit' },
        },
        flows: [
          { route: [['pa', 'pb']], pick: 'rr', rate: 1.2, back: true },
          { route: ['pc'], rate: 0.4, kind: 'fail' },
          { route: ['w'], rate: 2, kind: 'write' },
          { route: ['push'], rate: 0.4, kind: 'write' },
          { route: ['q'], rate: 0.6, back: true },
        ],
      },
    },
    {
      short: 'Compress',
      chapter: 'technique',
      predict: {
        question: 'A series is scraped exactly every 15 s, and its value rarely changes. After the first two samples, roughly how many bits does each timestamp need?',
        hint: 'Store the change in the gap between timestamps, not the timestamp itself.',
      },
      title: 'From 16 bytes a sample to about one',
      body: [
        'A raw sample is a 64-bit timestamp plus a 64-bit float: 16 bytes. Gorilla-style encoding (from Facebook\'s 2015 Gorilla paper, used in one form or another by Prometheus and many other TSDBs) exploits regularity. Timestamps store the **delta of the delta**: gaps of 15, 15, 15 seconds become 0, 0, 0, which takes one bit each.',
        'Values are XORed with the previous value. An unchanged value XORs to zero (one bit); a slowly moving gauge shares its sign, exponent and top mantissa bits with the last value, so only a short run of middle bits is stored. The paper reported about 1.37 bytes per sample on Facebook\'s data. Your ratio depends on how noisy your values and how jittery your scrapes are.',
      ],
      callout: { kind: 'insight', text: 'Compression works because the data is predictable. Regular intervals and slowly changing values are free; random floats and irregular timestamps cost real bits.' },
      changes: ['+ Delta-of-delta timestamps', '+ XOR-encoded values', '~ 16 B → about 1.4 B per sample', '~ A year of raw data 6.7 TB → ~590 GB'],
      metrics: { series: 200000, bps: '≈ 1.4 B', query: 450, storage: 5.9e11 },
      scene: base(0.3, { tags: [{ text: 'Δ of Δ: 0, 0, 0', tone: 'green', icon: 'layers' }, { text: 'XOR floats', icon: 'hash' }] }),
      go: {
        code: `// appendTimes encodes timestamps as a start value, a first gap,
// and then only the change in the gap (delta-of-delta).
func appendTimes(buf []byte, ts []int64) []byte {
	var prev, prevDelta int64
	for i, t := range ts {
		if i == 0 {
			buf = binary.AppendVarint(buf, t)
		} else {
			delta := t - prev
			buf = binary.AppendVarint(buf, delta-prevDelta)
			prevDelta = delta
		}
		prev = t
	}
	return buf
}`,
        caption: 'A byte-level sketch with `encoding/binary` varints: steady 15 s scrapes encode as a run of zeros, one byte each here. Real TSDBs pack these at the bit level, so a zero costs one bit.',
        lesson: 'l1-ops-bitwise',
      },
    },
    {
      short: 'Year view',
      chapter: 'problem',
      title: 'Someone opens the one-year graph',
      body: [
        'A capacity review asks for a year of request rate across 20 services. At 15-second resolution that is about 2.1 million points per series, 42 million for the panel, to draw a chart about 1,500 pixels wide. The TSDB decompresses a year of blocks and the query takes many seconds, while slowing everyone else\'s queries.',
        'Keeping a year of raw samples also costs disk for detail nobody looks at. Nobody needs to know the request rate at 14:03:15 last March.',
      ],
      callout: { kind: 'warn', text: 'Long-range queries on raw data are a classic way to overload a metrics store, often right when people open dashboards during an incident.' },
      changes: ['+ 1-year panel at 15 s resolution', '~ Query reads ~42M points', '~ Dashboard query 0.45 s → 14 s'],
      metrics: { series: 200000, bps: '≈ 1.4 B', query: 14000, storage: 5.9e11 },
      scene: {
        entities: {
          ...services(),
          scraper: scraper(),
          tsdb: tsdb(0.88, { state: 'hot', tags: [{ text: 'decompressing a year', tone: 'red', icon: 'hourglass' }] }),
          dash: dash({ state: 'slow', tags: [{ text: '1 year · 15 s', tone: 'amber', icon: 'clock' }] }),
        },
        links: pullLinks(),
        flows: pullFlows(2, 'heavy', 0.8),
      },
    },
    {
      short: 'Downsample',
      chapter: 'solution',
      predict: {
        question: 'You downsample CPU to one value per 5 minutes and keep only the average. A 20-second spike to 100% happened at noon. What does the old graph show?',
        hint: 'Average 20 seconds of 100% with 280 seconds of 30%.',
      },
      title: 'Downsample, but keep min, max, sum and count',
      body: [
        'A **downsampler** rolls raw samples into 5-minute and 1-hour buckets. The trap is storing only the average: a 20-second spike to 100% inside a 5-minute window of 30% averages to about 35%, and the spike vanishes. Store **min, max, sum and count** per bucket instead.',
        'Those four combine correctly: twelve 5-minute buckets merge into an hour by taking the min of mins, the max of maxes and adding sums and counts. The mean is sum ÷ count at any level, whereas an average of averages is wrong when buckets hold different numbers of samples. Percentiles cannot be rebuilt from these four; keep histogram bucket counts for those.',
      ],
      callout: { kind: 'tip', text: 'Counters downsample differently: keep the counter value at bucket edges (or the increase per bucket) so `rate()` still works on old data.' },
      changes: ['+ Downsampler: 5 min and 1 h rollups', '+ Each bucket: min, max, sum, count', '~ 1-year panel reads 1 h buckets', '~ Dashboard query 14 s → 0.35 s'],
      metrics: { series: 200000, bps: '≈ 1.4 B', query: 350, storage: 5.9e11 },
      scene: {
        entities: { ...services(), scraper: scraper(), tsdb: tsdb(0.3), dash: dash(), rollup: rollup({ state: 'new' }) },
        links: { ...pullLinks(), r1: { from: 'tsdb', to: 'rollup', label: 'raw → rollups' } },
        flows: [...pullFlows(), { route: ['r1'], rate: 0.5, kind: 'write', back: true }],
      },
      go: {
        code: `// Rollup summarises one time bucket. Unlike a bare average,
// it merges correctly and keeps spikes visible.
type Rollup struct {
	Min, Max, Sum float64
	Count         int64
}

func (r *Rollup) Add(v float64) {
	r.Merge(Rollup{Min: v, Max: v, Sum: v, Count: 1})
}

// Merge folds another bucket in, e.g. twelve 5-minute buckets into an hour.
func (r *Rollup) Merge(o Rollup) {
	if o.Count == 0 {
		return
	}
	if r.Count == 0 {
		*r = o
		return
	}
	r.Min, r.Max = min(r.Min, o.Min), max(r.Max, o.Max)
	r.Sum += o.Sum
	r.Count += o.Count
}`,
        caption: 'Add is just Merge with a one-sample bucket, so the same code builds 5-minute buckets from raw samples and hours from 5-minute buckets. The mean is `Sum / float64(Count)`.',
        lesson: 'l7-metrics-types',
      },
    },
    {
      short: 'Tiers',
      chapter: 'technique',
      title: 'Retention tiers: detail fades with age',
      body: [
        'Match resolution to how people look back. An illustrative policy: raw 15-second samples for 15 days on local SSD (incidents and debugging), 5-minute rollups for 13 months (month-over-month and year-over-year), 1-hour rollups for 5 years (capacity planning), the older tiers in object storage.',
        'Long-term systems such as Thanos or Grafana Mimir upload TSDB blocks to object storage. Some of them can also downsample old blocks (Thanos keeps 5-minute and 1-hour resolutions, for example) and pick the coarsest resolution that still fills the chart; check what yours supports. With our numbers, five years of history now takes less space than one year of raw samples did.',
      ],
      callout: { kind: 'warn', text: 'Downsampling is lossy and one-way. Decide tiers with the people who run capacity reviews and SLO reports before old raw data is deleted, not after.' },
      changes: ['+ Object storage for rollups', '~ Raw kept 15 days', '~ 5 min for 13 months, 1 h for 5 years', '~ Storage ~590 GB → ~280 GB'],
      metrics: { series: 200000, bps: '≈ 1.4 B', query: 350, storage: 2.8e11 },
      scene: {
        entities: {
          ...services(),
          scraper: scraper(),
          tsdb: tsdb(0.3, { sub: 'raw · 15 days · SSD' }),
          dash: dash(),
          rollup: rollup(),
          cold: cold({ state: 'new', tags: [{ text: '13 mo · 5 y', icon: 'clock' }] }),
        },
        links: {
          ...pullLinks(),
          r1: { from: 'tsdb', to: 'rollup' },
          r2: { from: 'rollup', to: 'cold' },
          q2: { from: 'dash', to: 'cold', style: 'dashed', label: 'old ranges' },
        },
        flows: [
          ...pullFlows(),
          { route: ['r1', 'r2'], rate: 0.4, kind: 'write' },
          { route: ['q2'], rate: 0.3, back: true },
        ],
      },
    },
    {
      short: 'Label bomb',
      chapter: 'case',
      predict: {
        question: 'A metric already has 2,000 series. Someone adds a label with 50,000 possible values. How many series can that metric have now?',
        hint: 'A new label multiplies; it does not add.',
      },
      title: 'Case: someone adds user_id as a label',
      body: [
        'To debug one customer, an engineer adds `user_id` to `http_requests_total`. Every new user creates new series on every instance they touch. Within an hour active series jump from 200,000 to over 3 million. Each active series holds index entries and an open chunk in the head block (on the order of kilobytes), so TSDB memory climbs until it is killed and restarts into a long WAL replay.',
        'Raw URL paths do the same: `/orders/8812` and `/orders/8813` are different label values, and a bot scanning random URLs can mint unlimited series. The worst part is the timing: the monitoring stack goes blind, and alerts stop, during the incident it was meant to explain.',
      ],
      callout: { kind: 'warn', text: 'Any label whose values come from users, IDs, URLs, emails or error messages is unbounded, and anyone who can send a request can grow it.' },
      changes: ['+ Label user_id on a hot metric', '~ Active series 200k → 3.1M', '~ TSDB memory exhausted, restarts', '− Dashboards and alerts failing'],
      metrics: { series: 3100000, bps: '≈ 1.4 B', query: 20000, storage: 1.6e12 },
      scene: {
        entities: {
          ...services({
            a: { tags: [{ text: 'label: user_id', tone: 'red', icon: 'user' }] },
            b: { tags: [{ text: 'label: raw path', tone: 'red', icon: 'alert' }] },
          }),
          scraper: scraper({ load: 0.8, tags: [{ text: 'scrapes 10× bigger', tone: 'amber', icon: 'gauge' }] }),
          tsdb: tsdb(1, { state: 'hot', tags: [{ text: 'out of memory', tone: 'red', icon: 'alert' }] }),
          dash: dash({ state: 'down', tags: [{ text: 'alerts silent', tone: 'red', icon: 'ban' }] }),
        },
        links: pullLinks({ w: { fail: 0.4 }, q: { fail: 1 } }),
        flows: [
          { route: [['pa', 'pb', 'pc']], pick: 'rr', rate: 1.5, back: true },
          { route: ['w'], rate: 6, kind: 'write' },
          { route: ['q'], rate: 0.6, kind: 'fail' },
        ],
      },
    },
    {
      short: 'Defuse',
      chapter: 'solution',
      title: 'Find the label, bound it, move detail elsewhere',
      body: [
        '**Find it.** Watch active series per metric and per target as a capacity metric, and alert on sudden growth. Most TSDBs can report the metrics and label names with the most series (Prometheus has a TSDB status page for this). Set a per-scrape sample limit so one bad deploy fails its own scrape instead of the whole TSDB.',
        '**Fix it.** Label by route template (`GET /orders/{id}`), not raw path; bucket status codes into classes; drop or rewrite bad labels at ingest with relabelling while the code fix ships. Per-user or per-request detail belongs in logs and traces, which are built for high cardinality. **Exemplars** link a histogram sample to one trace ID, so a slow bucket points straight at an example request.',
      ],
      callout: { kind: 'tip', text: 'Ask "how many values can this label ever have?" in code review. If the answer is "it depends on users", it is a log field, not a label.' },
      changes: ['~ Labels: route template + status class', '+ Per-scrape sample limit', '+ Alert on active series growth', '+ Per-request detail → traces and logs', '~ Active series 3.1M → 210k'],
      metrics: { series: 210000, bps: '≈ 1.4 B', query: 350, storage: 2.9e11 },
      scene: {
        entities: {
          ...services({
            a: { tags: [{ text: 'route template', tone: 'green', icon: 'check' }] },
            b: { tags: [{ text: 'route template', tone: 'green', icon: 'check' }] },
          }),
          scraper: scraper({ tags: [{ text: 'sample limit', icon: 'shield' }] }),
          tsdb: tsdb(0.35, { tags: [{ text: 'series alert', icon: 'activity' }] }),
          dash: dash(),
          traces: { kind: 'search', ...at(-4, -22), label: 'Traces & logs', sub: 'per-request detail', state: 'new' },
        },
        links: { ...pullLinks(), tr: { from: 'a', to: 'traces', style: 'dashed', label: 'trace IDs' } },
        flows: [...pullFlows(), { route: ['tr'], rate: 0.8, kind: 'write' }],
      },
      go: {
        code: `// instrument wraps the ServeMux. After routing, r.Pattern holds the
// matched pattern, e.g. "GET /orders/{id}", never "/orders/8812".
func instrument(mux *http.ServeMux) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		sw := &statusWriter{ResponseWriter: w, code: http.StatusOK}
		mux.ServeHTTP(sw, r)

		route := r.Pattern
		if route == "" {
			route = "unmatched" // 404s and scanners share one series
		}
		class := fmt.Sprintf("%dxx", sw.code/100)
		requests.WithLabelValues(route, class).Inc()
	})
}`,
        caption: 'Bounded labels by construction: the route is one of the patterns you registered (`Request.Pattern`, Go 1.23+) and the code is one of five classes. `requests` is a Prometheus `CounterVec`; `statusWriter` (not shown) records the status code.',
        lesson: 'l7-metrics-prometheus',
      },
    },
    {
      short: 'Counters',
      chapter: 'insight',
      title: 'Counters reset; histograms multiply',
      body: [
        'Prefer **counters** that only go up (`requests_total`) over gauges of per-request values. When a Go process restarts its counters go back to zero; query functions such as `rate()` treat a drop as a reset and keep counting, and because the counter is cumulative, a missed scrape loses resolution, not events.',
        'A **histogram** is not one series. With 12 latency buckets it is 12 bucket series plus `_sum` and `_count`: 14 series for every label combination. Add it to a metric with 30,000 combinations and you have 420,000 series. It is still worth it, because bucket counts from many instances can be added up before computing a percentile, which pre-computed per-instance percentiles never allow.',
      ],
      callout: { kind: 'insight', text: 'Budget series like memory. A histogram is the most useful metric type and the most expensive one, so give it the fewest labels.' },
      changes: ['+ Latency histogram (12 buckets)', '~ payments restarted: counter reset handled', '~ Active series 210k → 214k'],
      metrics: { series: 214000, bps: '≈ 1.4 B', query: 350, storage: 2.9e11 },
      scene: base(
        0.35,
        { tags: [{ text: 'rate() handles resets', icon: 'refresh' }] },
        {
          b: { tags: [{ text: '12 buckets + sum + count', icon: 'list' }] },
          c: { state: 'new', tags: [{ text: 'restarted: counter 0', tone: 'amber', icon: 'undo' }] },
        },
      ),
    },
    {
      short: 'Recap',
      chapter: 'recap',
      title: 'Recap',
      body: [
        'Metrics are append-only logs, one per series, and a series is a name plus one exact label set. A TSDB keeps a head block with a WAL, cuts immutable time blocks and expires them whole; delta-of-delta and XOR encoding bring a sample to about a byte; rollups keep min, max, sum and count; retention tiers fade detail with age. Series count is the real cost, so keep labels bounded and push per-request detail into traces and logs.',
        'Percentiles across a fleet come from histograms you can merge, never from averaging p99s, and the sketches that make that cheap are the story **Probabilistic Data Structures**.',
      ],
      metrics: { series: 214000, bps: '≈ 1.4 B', query: 350, storage: 2.9e11 },
      scene: {
        entities: {
          ...services(),
          scraper: scraper(),
          tsdb: tsdb(0.35, { sub: 'raw · 15 days · SSD' }),
          dash: dash(),
          rollup: rollup(),
          cold: cold(),
          traces: { kind: 'search', ...at(-4, -22), label: 'Traces & logs', sub: 'per-request detail' },
        },
        links: {
          ...pullLinks(),
          r1: { from: 'tsdb', to: 'rollup' },
          r2: { from: 'rollup', to: 'cold' },
          q2: { from: 'dash', to: 'cold', style: 'dashed' },
          tr: { from: 'a', to: 'traces', style: 'dashed' },
        },
        flows: [
          ...pullFlows(),
          { route: ['r1', 'r2'], rate: 0.4, kind: 'write' },
          { route: ['q2'], rate: 0.3, back: true },
          { route: ['tr'], rate: 0.6, kind: 'write' },
        ],
      },
    },
  ],
  lessons: ['l7-metrics-types', 'l7-metrics-prometheus', 'b7-rel-observability-slos', 'b3-idx-lsm-trees', 'l7-perf-monitoring', 'b7-obs-alerting'],
  goTakeaway:
    'In Go, a metric is usually a package-level counter, gauge or histogram (with the Prometheus client, a `CounterVec` or `HistogramVec`) registered once and served at `GET /metrics`. The decisions that matter are the label names and where their values come from: take routes from `r.Pattern` after the `ServeMux` has matched, turn status codes into classes, and never pass user IDs, raw paths or error strings to `WithLabelValues`. Count with counters and let the query compute rates, give histograms few labels, and put per-request detail into `log/slog` fields and trace spans, which are built for high cardinality.',
  modelNote: 'A conceptual model: series counts, bytes per sample, query times and storage sizes are illustrative and order-of-magnitude (the 1.37 bytes per sample figure is what the Gorilla paper reported for Facebook\'s data). Storage shows the steady-state need for the retention in effect at each step. Three services stand in for 200 instances, and packets are slowed so they can be followed.',
  thinking: {
    model: 'A metrics store is an append-only log per series, where a series is a metric name plus one exact set of label values. Cost grows with the number of series far more than with the number of samples, so the label set is the design.',
    questions: [
      'How many series will this produce: the product of every label\'s value count, times instances?',
      'Can any label take unbounded or user-controlled values (IDs, paths, emails, error text)?',
      'What resolution do people actually need for data that is a day, a month and a year old?',
      'Which aggregates must survive downsampling: max for spikes, sum and count for means, buckets for percentiles?',
      'What happens to alerting when the metrics store itself is overloaded?',
    ],
    approach: [
      'Estimate series before shipping a metric, and give histograms the fewest labels.',
      'Build labels from bounded sources only: route templates, status classes, a fixed list of regions.',
      'Pick retention tiers by query age, and roll up into min, max, sum, count and histogram buckets.',
      'Track active series per metric as a capacity signal, with per-scrape limits as a fuse.',
      'Send per-request and per-user detail to logs and traces, linked from metrics with exemplars.',
    ],
    rulesOfThumb: [
      'If a label value comes from a URL, a user or an ID, it is a log field, not a label.',
      'Count with counters and let `rate()` do the maths; counters survive restarts and missed scrapes.',
      'Never keep only averages: a mean hides the spike you will be asked about.',
      'Alert on active series growth like any other capacity limit.',
      'Keep alerting able to work when the main TSDB struggles, for example with a small separate instance for critical alerts; small fleets can often skip this.',
    ],
    misconceptions: [
      { myth: 'Metrics cost is about how many samples we write.', reality: 'Compressed samples are cheap; each active series costs memory and index space. One unbounded label costs more than doubling the scrape rate.' },
      { myth: 'Downsampled averages keep the shape of the data.', reality: 'A 20-second outage disappears inside a 5-minute mean. Keep the max, and keep sum and count so means stay correct when merged.' },
    ],
    models: ['estimate-first', 'read-write-ratio', 'tails-not-averages'],
  },
}
