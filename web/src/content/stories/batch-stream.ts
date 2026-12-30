import type { SceneEntity, SceneLink, SceneTag, Story } from '../../types/story.ts'

// --- scene helpers (local to this story) -----------------------------------
// A ride-hailing app. The Go trips service records every ride request; analytics want
// nightly driver earnings (batch) and live demand per city zone for surge pricing (stream).
const riders = (): SceneEntity => ({ kind: 'users', x: -12, y: -6, count: 7, label: 'Riders', sub: 'ride requests' })
const trips = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'service', x: -12, y: 1, label: 'Trips service', sub: 'Go API', go: 'http.Server', load: 0.4, ...extra,
})
const tripsDb = (extra: Partial<SceneEntity> = {}): SceneEntity => ({ kind: 'db', x: -12, y: 8, label: 'trips db', sub: 'production primary', ...extra })
const events = (tags: SceneTag[] = [], extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'stream', x: -5, y: 1, label: 'trip events', sub: 'append-only log', tags, ...extra,
})
const front = (): Record<string, SceneEntity> => ({ riders: riders(), trips: trips(), events: events() })
const frontLinks = (): Record<string, SceneLink> => ({ rt: { from: 'riders', to: 'trips' }, te: { from: 'trips', to: 'events' } })
const intake = (rate = 1.6) => ({ route: ['rt', 'te'], kind: 'msg' as const, rate })

// stream side
const proc = (tags: SceneTag[] = [], extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'worker', x: 2, y: 1, label: 'Stream processor', sub: 'Go consumer', go: 'goroutine', load: 0.45, tags, ...extra,
})
const live = (tags: SceneTag[] = []): SceneEntity => ({ kind: 'kv', x: 9, y: 1, label: 'Live demand', sub: 'per zone per minute', tags })
const ckpt = (extra: Partial<SceneEntity> = {}): SceneEntity => ({ kind: 'storage', x: 2, y: 7, label: 'Checkpoints', sub: 'offsets + state', ...extra })
const streamLinks = (): Record<string, SceneLink> => ({
  ...frontLinks(),
  ep: { from: 'events', to: 'proc' },
  pk: { from: 'proc', to: 'live' },
  pc: { from: 'proc', to: 'ckpt', style: 'dashed' },
})
const streamFlows = (rate = 1.6) => [
  intake(rate),
  { route: ['ep'], kind: 'msg' as const, rate },
  { route: ['pk'], kind: 'write' as const, rate: 0.6 },
  { route: ['pc'], kind: 'write' as const, rate: 0.25 },
]

// map/reduce layout
const mapper = (y: number, n: number, tags: SceneTag[] = []): SceneEntity => ({ kind: 'worker', x: -3, y, label: `Map ${n}`, sub: 'one file each', go: 'goroutine', load: 0.5, tags })
const reducer = (y: number, n: number, sub: string, load = 0.5, tags: SceneTag[] = [], extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'worker', x: 4, y, label: `Reduce ${n}`, sub, go: 'goroutine', load, tags, ...extra,
})
const mrLinks = (): Record<string, SceneLink> => ({
  f1: { from: 'files', to: 'm1' }, f2: { from: 'files', to: 'm2' }, f3: { from: 'files', to: 'm3' },
  m1a: { from: 'm1', to: 'r1' }, m1b: { from: 'm1', to: 'r2', via: [[1, -6]] },
  m2a: { from: 'm2', to: 'r1' }, m2b: { from: 'm2', to: 'r2' },
  m3a: { from: 'm3', to: 'r1', via: [[0, 6]] }, m3b: { from: 'm3', to: 'r2' },
  r1w: { from: 'r1', to: 'wh' }, r2w: { from: 'r2', to: 'wh' },
})
const files = (x = -10, y = 0): SceneEntity => ({ kind: 'storage', x, y, label: 'Event files', sub: 'one folder per day' })
const wh = (x = 12, y = 1): SceneEntity => ({ kind: 'db', x, y, label: 'Warehouse', sub: 'reports, SQL' })

export const story: Story = {
  id: 'batch-stream',
  part: 'architecture',
  title: 'Batch & Stream Processing',
  summary: 'Crunch yesterday overnight or every event as it arrives: windows, late data and exactly-once claims.',
  minutes: 12,
  level: 'advanced',
  metrics: [
    { id: 'fresh', label: 'Data age', unit: 'none' },
    { id: 'appP95', label: 'App p95', unit: 'ms', good: 'low' },
    { id: 'jobTime', label: 'Nightly job', unit: 'none' },
    { id: 'lag', label: 'Consumer lag', unit: 'none' },
    { id: 'accuracy', label: 'Count accuracy', unit: 'pct', good: 'high' },
  ],
  legend: [
    { kind: 'msg', label: 'event' },
    { kind: 'heavy', label: 'big scan / chunk' },
    { kind: 'write', label: 'result write' },
    { kind: 'slow', label: 'late event' },
    { kind: 'retry', label: 'replayed event' },
    'req', 'res',
  ],
  goals: [
    { text: 'Keep analytics off the production database', step: 0 },
    { text: 'Batch jobs and map, shuffle, reduce', step: 2 },
    { text: 'Hot keys: combiners and salting', step: 3 },
    { text: 'Idempotent reruns, backfills and data checks', step: 4 },
    { text: 'Stream processing and windows', step: 5 },
    { text: 'Watermarks, late data and what "exactly-once" means', step: 7 },
    { text: 'Lag, partitions, approximate counts, batch plus stream', step: 9 },
  ],
  steps: [
    {
      short: 'Live DB',
      chapter: 'problem',
      title: 'Reports on the production database',
      body: [
        'Every night a script computes each driver\'s earnings with one giant `GROUP BY` over the trips table, on the same PostgreSQL primary that serves the app.',
        'The query reads hundreds of millions of rows. It evicts hot data from memory, saturates the disks, and riders booking late-night trips wait seconds for a car.',
      ],
      callout: { kind: 'warn', text: 'Production databases are tuned for many small, fast queries. One huge scan can starve all of them.' },
      metrics: { fresh: '24 h', appP95: 900, jobTime: '3 h', lag: '—', accuracy: 100 },
      scene: {
        entities: {
          riders: riders(),
          trips: trips({ state: 'slow', tags: [{ text: 'p95 900 ms', tone: 'amber', icon: 'clock' }] }),
          tripsDb: tripsDb({ state: 'hot', load: 0.97, tags: [{ text: 'full table scan', tone: 'red', icon: 'alert' }] }),
          report: { kind: 'job', x: -4, y: 8, label: 'Earnings script', sub: 'nightly cron', tags: [{ text: 'GROUP BY driver', icon: 'list' }] },
        },
        links: { rt: { from: 'riders', to: 'trips' }, td: { from: 'trips', to: 'tripsDb' }, rd: { from: 'report', to: 'tripsDb' } },
        flows: [
          { route: ['rt', 'td'], rate: 1.6, back: true, speed: 0.5 },
          { route: ['rd'], kind: 'heavy', rate: 0.8, back: true },
        ],
      },
    },
    {
      short: 'Batch',
      chapter: 'solution',
      title: 'Batch: collect now, compute later',
      body: [
        'Instead, the trips service appends an **event** for every ride to a log. Every hour those events land as files in object storage, one folder per day. At night a **batch job** reads yesterday\'s folder and writes results into a separate warehouse.',
        'The production database never notices. And batch is forgiving: if the job had a bug, fix it and rerun it over the same files.',
      ],
      callout: { kind: 'tip', text: 'Batch answers "what happened?" cheaply and repeatably. Most reporting, billing and model training is batch.' },
      changes: ['+ Event log and daily files', '+ Nightly batch job', '+ Warehouse for reports', '− Scans on the production database'],
      metrics: { fresh: '24 h', appP95: 80, jobTime: '40 min', lag: '—', accuracy: 100 },
      scene: {
        entities: {
          ...front(),
          tripsDb: tripsDb(),
          files: files(2, -5),
          job: { kind: 'job', x: 2, y: 3, label: 'Nightly job', sub: 'runs at 02:00', go: 'func main()', state: 'new' },
          wh: wh(9, -1),
        },
        links: { ...frontLinks(), td: { from: 'trips', to: 'tripsDb' }, ef: { from: 'events', to: 'files' }, fj: { from: 'files', to: 'job' }, jw: { from: 'job', to: 'wh' } },
        flows: [
          { route: ['rt', 'td'], rate: 1.2, back: true },
          { route: ['te', 'ef'], kind: 'msg', rate: 1.2 },
          { route: ['fj', 'jw'], kind: 'heavy', rate: 0.5 },
        ],
      },
    },
    {
      short: 'Map/reduce',
      chapter: 'technique',
      title: 'Map, shuffle, reduce',
      body: [
        'One machine reading a terabyte takes hours, so split the work. **Map**: many workers each read one file and emit `(driver, fare)` pairs. **Shuffle**: pairs are grouped by key, so every pair for one driver reaches the same worker. **Reduce**: each of those workers sums its drivers.',
        'Add workers and the job gets faster, because no worker needs another worker\'s data until the shuffle.',
      ],
      callout: { kind: 'insight', text: 'This is the MapReduce model. Spark, BigQuery, Snowflake and similar engines run the same idea behind a SQL interface.' },
      changes: ['+ 3 map workers, 2 reduce workers', '~ Shuffle routes each key to one reducer', '~ Job time 40 → 25 min'],
      metrics: { fresh: '24 h', appP95: 80, jobTime: '25 min', lag: '—', accuracy: 100 },
      scene: {
        entities: {
          files: files(),
          m1: mapper(-6, 1), m2: mapper(0, 2), m3: mapper(6, 3),
          r1: reducer(-3, 1, 'drivers A–M'), r2: reducer(3, 2, 'drivers N–Z'),
          wh: wh(),
        },
        links: mrLinks(),
        flows: [
          { route: ['f1', ['m1a', 'm1b']], pick: 'rr', kind: 'heavy', rate: 0.8 },
          { route: ['f2', ['m2a', 'm2b']], pick: 'rr', kind: 'heavy', rate: 0.8 },
          { route: ['f3', ['m3a', 'm3b']], pick: 'rr', kind: 'heavy', rate: 0.8 },
          { route: ['r1w'], kind: 'write', rate: 0.4 },
          { route: ['r2w'], kind: 'write', rate: 0.4 },
        ],
      },
      go: {
        code: `partials := make(chan map[string]int64)
var wg sync.WaitGroup
for _, f := range files {
	wg.Go(func() { partials <- sumByDriver(f) }) // map
}
go func() {
	wg.Wait()
	close(partials)
}()

earnings := make(map[string]int64)
for p := range partials { // reduce
	for driver, fare := range p {
		earnings[driver] += fare
	}
}`,
        caption: 'The same shape inside one Go program: a goroutine per file (`sync.WaitGroup.Go`, Go 1.25+), a channel of partial results, and one loop that merges them. Real engines spread this across machines.',
        lesson: 'l4-pipelines',
      },
    },
    {
      short: 'Hot key',
      chapter: 'case',
      title: 'Case: one key, one exhausted reducer',
      body: [
        'Next we report demand per pickup zone. The airport zone has about 40% of all trips, so one reducer gets 40% of the data. The other finishes in minutes; the job waits two hours for the airport. That is **skew**, the usual reason a big job is mysteriously slow.',
        'Two fixes. **Combine early**: each mapper sums its own airport rows first and sends one number instead of millions. **Salt** the hot key: split it into `airport#0` … `airport#7`, reduce those in parallel, then add the eight results.',
      ],
      predict: {
        question: 'Now the key is the pickup zone, and the airport zone has 40% of all trips. Would adding ten more reducers make the job much faster?',
        hint: 'Where do all the rows for one key end up?',
      },
      callout: { kind: 'tip', text: 'Look for one task that takes far longer than its siblings. Many engines combine sums automatically and can split skewed join keys for you.' },
      changes: ['~ Key: driver → pickup zone', '~ Reduce 1 gets the airport (40%)', '~ Job time 25 min → 2 h 10 min'],
      metrics: { fresh: '24 h', appP95: 80, jobTime: '2 h 10 min', lag: '—', accuracy: 100 },
      scene: {
        entities: {
          files: files(),
          m1: mapper(-6, 1), m2: mapper(0, 2), m3: mapper(6, 3),
          r1: reducer(-3, 1, 'airport zone', 1, [{ text: '40% of data', tone: 'red', icon: 'alert' }], { state: 'hot' }),
          r2: reducer(3, 2, 'all other zones', 0.1, [{ text: 'done · idle', tone: 'gray', icon: 'check' }]),
          wh: wh(),
        },
        links: mrLinks(),
        flows: [
          { route: ['f1', ['m1a', 'm1b']], pick: 'weights', weights: [0.8, 0.2], kind: 'heavy', rate: 1 },
          { route: ['f2', ['m2a', 'm2b']], pick: 'weights', weights: [0.8, 0.2], kind: 'heavy', rate: 1 },
          { route: ['f3', ['m3a', 'm3b']], pick: 'weights', weights: [0.8, 0.2], kind: 'heavy', rate: 1 },
        ],
      },
    },
    {
      short: 'Safe reruns',
      chapter: 'technique',
      title: 'Reruns, backfills and bad data',
      body: [
        'Last night\'s job crashed halfway and the scheduler retried it. The first run had already appended half its rows, so some drivers showed double earnings in the report. Batch output must be **idempotent**: each run computes a whole partition (one day) and *replaces* it, writing to a staging table first and swapping it in atomically. Run it once or five times and the result is the same.',
        'The same rule makes **backfills** safe: fix a bug, then rerun the last 30 days one partition at a time. Before swapping, check the data: row count close to the previous day\'s, no missing driver ids, totals that match the payments system within a tolerance. A job that publishes wrong numbers quietly is worse than one that fails loudly.',
      ],
      callout: { kind: 'tip', text: 'A scheduler (cron, Airflow, Dagster and similar) adds dependencies between jobs, retries and an alert when a job misses its deadline. Its retries are only safe because the job is idempotent.' },
      changes: ['− Half-finished append on retry', '+ Write to staging, then swap', '+ Data checks before publishing', '~ Reruns give the same result'],
      metrics: { fresh: '24 h', appP95: 80, jobTime: '30 min', lag: '—', accuracy: 100 },
      scene: {
        entities: {
          files: files(),
          job: { kind: 'job', x: -3, y: 0, label: 'Nightly job', sub: 'run 2 · retried', go: 'func main()', tags: [{ text: 'replaces one day', icon: 'refresh' }] },
          staging: { kind: 'storage', x: 4, y: -5, label: 'Staging table', sub: 'day 12-29', state: 'new', tags: [{ text: 'checks pass', tone: 'green', icon: 'check' }] },
          wh: { ...wh(), tags: [{ text: 'atomic swap', tone: 'green', icon: 'refresh' }] },
        },
        links: {
          fj: { from: 'files', to: 'job' },
          js: { from: 'job', to: 'staging' },
          sw: { from: 'staging', to: 'wh', label: 'swap in' },
        },
        flows: [
          { route: ['fj'], kind: 'heavy', rate: 0.6 },
          { route: ['js'], kind: 'write', rate: 0.5 },
          { route: ['sw'], kind: 'write', rate: 0.3 },
        ],
      },
    },
    {
      short: 'Stream',
      chapter: 'solution',
      title: 'Stream: compute as events arrive',
      body: [
        'Surge pricing cannot wait for tomorrow: it needs demand in each zone *right now*. A **stream processor** reads the event log continuously and updates counts as each ride request arrives, a few seconds behind reality.',
        'It keeps its counts in memory and regularly saves a **checkpoint**: its position in the log plus its state. After a crash it reloads the last checkpoint and continues from there, instead of starting over.',
      ],
      callout: { kind: 'insight', text: 'Batch answers "what happened?". Stream answers "what is happening?". Same events, different deadline.' },
      changes: ['+ Stream processor reading the log', '+ Live demand store', '+ Checkpoints', '~ Data age 24 h → 5 s'],
      metrics: { fresh: '5 s', appP95: 80, jobTime: '30 min', lag: '2 s', accuracy: 100 },
      scene: {
        entities: { ...front(), proc: proc([], { state: 'new' }), live: live([{ text: 'airport: 412/min', tone: 'amber', icon: 'trend' }]), ckpt: ckpt() },
        links: streamLinks(),
        flows: streamFlows(),
      },
    },
    {
      short: 'Windows',
      chapter: 'technique',
      title: 'Counting in windows',
      body: [
        'A stream never ends, so "count the requests" needs a boundary: a **window**. **Tumbling** windows are fixed and do not overlap: 12:00–12:01, 12:01–12:02. **Sliding** (or hopping) windows overlap: the last 5 minutes, recomputed every minute. **Session** windows close after a gap of inactivity, such as one rider\'s app session.',
        'Group by **event time**, when the ride was requested on the phone, not by *processing time*, when the event reached us. Otherwise a network hiccup moves requests into the wrong minute.',
      ],
      callout: { kind: 'tip', text: 'Surge uses a 1-minute tumbling window per zone; the dashboard\'s trend line uses a 15-minute sliding window.' },
      changes: ['+ 1-minute tumbling windows per zone', '+ 15-minute sliding window for trends', '~ Grouped by event time'],
      metrics: { fresh: '5 s', appP95: 80, jobTime: '30 min', lag: '2 s', accuracy: 100 },
      scene: {
        entities: {
          ...front(),
          proc: proc([{ text: 'tumbling 1 min', tone: 'blue', icon: 'timer' }, { text: 'sliding 15 min', tone: 'violet', icon: 'layers' }]),
          live: live([{ text: '12:04 airport 409', tone: 'blue', icon: 'clock' }]),
          ckpt: ckpt(),
        },
        links: streamLinks(),
        flows: streamFlows(),
      },
      go: {
        code: `type windowKey struct {
	zone  string
	start time.Time
}

counts := make(map[windowKey]int)
for ev := range events { // events is a chan TripRequested
	// Event time, not arrival time: a delayed event still lands in its own minute.
	k := windowKey{zone: ev.Zone, start: ev.RequestedAt.Truncate(time.Minute)}
	counts[k]++
}`,
        caption: '`time.Truncate` maps each event onto the start of its 1-minute tumbling window. A sliding window would add the event to every window that covers it.',
        lesson: 'b5-async-stream-processing',
      },
    },
    {
      short: 'Late events',
      chapter: 'case',
      title: 'Case: the phone in the tunnel',
      body: [
        'A rider requests a car in a tunnel. The phone retries and the event arrives 3 minutes late, after the 12:04 window was already reported. Another phone retried too eagerly and sent the same event twice.',
        'A **watermark** is the processor\'s running estimate of "events up to time T have arrived", for example the newest event time seen minus 30 s. A window is finalised when the watermark passes its end, plus any **allowed lateness**. Events later than that are dropped, sent to a side output or applied as a correction. Duplicates are removed by event id.',
      ],
      predict: {
        question: 'A ride requested at 12:04 reaches the processor at 12:07, after the 12:04 count was already published. Which minute should it count toward, and what should happen to the published number?',
        hint: 'Event time or arrival time? And is the window still open?',
      },
      callout: { kind: 'warn', text: 'There is no perfect watermark. Wait longer and results are later but more complete; wait less and they are fresher but miss stragglers.' },
      changes: ['+ Watermark: newest event − 30 s', '+ Allowed lateness 2 min, then side output', '+ Dedupe by event id', '~ Accuracy 96% → 99.5%'],
      metrics: { fresh: '35 s', appP95: 80, jobTime: '30 min', lag: '2 s', accuracy: 99.5 },
      scene: {
        entities: {
          ...front(),
          proc: proc([{ text: 'watermark 12:06:30', tone: 'violet', icon: 'flag' }, { text: 'dedupe on', tone: 'green', icon: 'filter' }]),
          live: live([{ text: '12:04 corrected +3', tone: 'amber', icon: 'refresh' }]),
          ckpt: ckpt(),
        },
        links: streamLinks(),
        flows: [
          ...streamFlows(1.4),
          { route: ['rt', 'te', 'ep'], kind: 'slow', rate: 0.4, speed: 0.4 },
          { route: ['rt', 'te', 'ep'], kind: 'retry', rate: 0.3 },
        ],
      },
    },
    {
      short: 'Exactly once',
      chapter: 'insight',
      title: 'What "exactly-once" really means',
      body: [
        'The processor crashes after updating counts but before its checkpoint. On restart it reloads the old checkpoint and **re-reads** the same events. Over a network, delivery is at least once; no system can promise a message crosses the wire exactly one time.',
        'What engines call **exactly-once** is an *effect*: the saved state and the output reflect each event once. It comes from storing input positions together with state in each checkpoint, plus a sink that is **idempotent** (writing the same result twice changes nothing) or transactional. Call it *effectively once*.',
      ],
      predict: {
        question: 'The processor updated its counts, then crashed before saving a checkpoint. After restarting, which events does it read again, and what stops them being counted twice?',
        hint: 'Where does it restart from, and what does the sink do with a repeated write?',
      },
      callout: { kind: 'warn', text: 'Side effects outside the processor, like sending a push notification, can still happen twice. Give them an idempotency key too.' },
      changes: ['− Processor crashed before checkpoint', '~ Replays events since last checkpoint', '+ Sink upserts by (zone, window)', '~ No double counts'],
      metrics: { fresh: '40 s', appP95: 80, jobTime: '30 min', lag: '30 s', accuracy: 100 },
      scene: {
        entities: {
          ...front(),
          proc: proc([{ text: 'restarted · replaying', tone: 'amber', icon: 'replay' }], { state: 'new' }),
          live: live([{ text: 'upsert · same row', tone: 'green', icon: 'check' }]),
          ckpt: ckpt({ tags: [{ text: 'offset 9,120,400', tone: 'blue', icon: 'hash' }] }),
        },
        links: streamLinks(),
        flows: [
          intake(1.2),
          { route: ['ep'], kind: 'retry', rate: 1.6 },
          { route: ['pk'], kind: 'write', rate: 0.8 },
          { route: ['pc'], kind: 'req', rate: 0.3, back: true },
        ],
      },
      go: {
        code: `// Write the window's full count, not an increment:
// replaying the same window rewrites the same row with the same value.
_, err := db.ExecContext(ctx, \`
	INSERT INTO demand (zone, window_start, requests)
	VALUES ($1, $2, $3)
	ON CONFLICT (zone, window_start) DO UPDATE SET requests = EXCLUDED.requests\`,
	w.Zone, w.Start, w.Count)
if err != nil {
	return err
}
return commitOffset(ctx, w.LastOffset) // progress only after the write`,
        caption: 'An idempotent sink in PostgreSQL. `requests = requests + 1` would double count on replay; `= EXCLUDED.requests` cannot.',
        lesson: 'b4-msg-delivery-semantics',
      },
    },
    {
      short: 'Partitions',
      chapter: 'case',
      title: 'Case: Friday night, four minutes behind',
      body: [
        'Friday at 23:00 demand triples. One processor cannot keep up, and **consumer lag**, the gap between the newest event and the last one processed, grows to 4 minutes. Surge prices react to traffic that has already gone.',
        'The log is split into **partitions** by zone, and each partition is read by one consumer in the group, so per-zone order holds. Adding a second processor shares the partitions and lag falls to seconds. The partition count caps parallelism: with 4 partitions, a fifth consumer sits idle.',
        'Lag is harmless only while it is shorter than the log\'s **retention**: if events are kept for 7 days and a consumer falls further behind, data is gone for good. Autoscale processors on lag, and watch for a **hot partition**: when one zone dominates, its consumer lags while the others idle, the streaming twin of the skewed reducer. Inside one Go processor, a bounded channel between reading and writing gives backpressure: a slow sink slows reading instead of growing memory.',
      ],
      predict: {
        question: 'The log has 4 partitions and lag keeps growing. You start a fifth and a sixth processor. How much does throughput improve?',
        hint: 'How many consumers in one group can read one partition?',
      },
      callout: { kind: 'tip', text: 'Alert on lag, in seconds or events: it is the key health signal of any stream. Create more partitions than you need today; adding them later moves keys to new partitions.' },
      changes: ['+ Log split into 4 partitions by zone', '+ Second processor', '+ Autoscale on lag', '~ Lag 4 min → 3 s'],
      metrics: { fresh: '6 s', appP95: 80, jobTime: '30 min', lag: '3 s', accuracy: 100 },
      scene: {
        entities: {
          riders: riders(),
          trips: trips({ load: 0.75 }),
          events: events([{ text: '4 partitions', tone: 'blue', icon: 'split' }]),
          proc: proc([{ text: 'partitions 0–1', tone: 'blue' }], { x: 3, y: -5, load: 0.6 }),
          proc2: proc([{ text: 'partitions 2–3', tone: 'blue' }], { y: 7, label: 'Stream processor 2', state: 'new', load: 0.6 }),
          live: live([{ text: 'lag 3 s (was 4 min)', tone: 'green', icon: 'gauge' }]),
        },
        links: {
          ...frontLinks(),
          ep: { from: 'events', to: 'proc' },
          ep2: { from: 'events', to: 'proc2' },
          pk: { from: 'proc', to: 'live' },
          pk2: { from: 'proc2', to: 'live' },
        },
        flows: [
          intake(3),
          { route: ['ep'], kind: 'msg', rate: 1.5 },
          { route: ['ep2'], kind: 'msg', rate: 1.5 },
          { route: ['pk'], kind: 'write', rate: 0.5 },
          { route: ['pk2'], kind: 'write', rate: 0.5 },
        ],
      },
    },
    {
      short: 'Both',
      chapter: 'tradeoff',
      title: 'Approximate counts, and running both',
      body: [
        'The dashboard wants unique riders per zone per day. An exact count needs every rider id in memory. A **HyperLogLog** sketch estimates it in a few kilobytes with an error under about 1%. Sketches also **merge**: per-partition or per-hour sketches combine into a daily one, which exact sets of ids cannot do cheaply. Count-min sketches (frequencies) and t-digests (percentiles) make the same trade.',
        'Many teams run **both**: the stream gives fast, approximate numbers; the nightly batch recomputes exact ones and corrects them (the *lambda* architecture). Others keep one streaming codebase and *replay* the log when they need to recompute (the *kappa* architecture).',
      ],
      callout: { kind: 'insight', text: 'Pick by deadline and by how exact the answer must be. Driver payouts must be exact; a demand heat map can be 1% off.' },
      changes: ['+ HyperLogLog per zone for unique riders', '+ Batch path again, beside the stream', '~ Stream fast, batch exact'],
      metrics: { fresh: '5 s', appP95: 80, jobTime: '30 min', lag: '2 s', accuracy: 99 },
      scene: {
        entities: {
          ...front(),
          proc: proc([{ text: 'HyperLogLog', tone: 'violet', icon: 'hash' }], { y: 5 }),
          live: { ...live([{ text: 'riders ≈ 18.4k', tone: 'violet', icon: 'users' }]), y: 5 },
          files: files(2, -5),
          wh: { ...wh(9, -5), tags: [{ text: 'exact, next morning', tone: 'green', icon: 'check' }] },
        },
        links: { ...frontLinks(), ep: { from: 'events', to: 'proc' }, pk: { from: 'proc', to: 'live' }, ef: { from: 'events', to: 'files' }, fw: { from: 'files', to: 'wh' } },
        flows: [
          intake(1.6),
          { route: ['ep', 'pk'], kind: 'msg', rate: 1.4 },
          { route: ['ef'], kind: 'msg', rate: 1 },
          { route: ['fw'], kind: 'heavy', rate: 0.4 },
        ],
      },
    },
    {
      short: 'Recap',
      chapter: 'recap',
      title: 'Recap',
      body: [
        'Keep analytics off the production database: write events to a log. Batch jobs split work with map, shuffle and reduce, need care with hot keys, and replace whole partitions so reruns and backfills are safe. Stream processors count in tumbling, sliding or session windows by event time, use watermarks to decide when a window is done, and reach "exactly-once" through checkpoints plus idempotent sinks. Watch consumer lag against retention, scale with partitions, and use mergeable sketches when exact counts cost too much.',
        'Every stream processor here is a consumer of a log or queue with at-least-once delivery. For the foundations, read **Message Queues**.',
      ],
      metrics: { fresh: '5 s', appP95: 80, jobTime: '30 min', lag: '2 s', accuracy: 100 },
      scene: {
        entities: { ...front(), proc: proc([{ text: 'windows · watermark', tone: 'blue', icon: 'timer' }]), live: live([{ text: 'surge live', tone: 'green', icon: 'trend' }]), ckpt: ckpt() },
        links: streamLinks(),
        flows: streamFlows(),
      },
    },
  ],
  lessons: ['b5-async-stream-processing', 'b4-msg-delivery-semantics', 'b4-msg-ordering-partitions', 'b5-async-kafka-rabbitmq', 'l4-pipelines', 'l4-worker-pool'],
  goTakeaway:
    'Go is a natural fit for both halves. A batch job is a pipeline: a goroutine per input file (or a bounded worker pool), channels carrying partial results, and one goroutine that merges them. A stream consumer is a loop over incoming events that buckets them with `time.Truncate` on the event\'s own timestamp, flushes windows when a watermark passes, writes results with an upsert so replays are harmless, and only then commits its offset. Expose consumer lag as a metric from day one; it tells you when to add consumers, up to the number of partitions.',
  thinking: {
    model: 'Same events, different deadlines. Decide how fresh and how exact each answer must be, then assume every job will run twice and every event may arrive late or twice.',
    questions: [
      'How fresh must this answer be: tomorrow, this hour, or seconds?',
      'How exact must it be, and what corrects the fast path if it is a little off?',
      'What is the grouping key, and is it skewed?',
      'What happens if this job or processor runs twice over the same input?',
      'Whose clock says when something happened, and how long do we wait for stragglers?',
      'How far behind are we right now, and how long does the log keep data?',
    ],
    approach: [
      'Start from the decision the number feeds and its deadline; choose batch unless that deadline is minutes or less.',
      'Move the data off the production database into a log or files first.',
      'Pick the grouping key and look at its distribution before scaling out.',
      'Make outputs idempotent: replace partitions in batch, upsert by key and window in stream, commit progress after the write.',
      'Choose windows on event time, a watermark and a late-data policy, and write them down.',
      'Measure lag, job duration and data checks, and alert on them.',
    ],
    rulesOfThumb: [
      'Batch is cheaper and simpler; stream only when the deadline demands it.',
      'A job that is slow "for no reason" usually has a skewed key: find the one slow task.',
      'Write totals, not increments, so replays are harmless.',
      'Create more partitions than you need today; parallelism cannot exceed them.',
    ],
    misconceptions: [
      { myth: 'Exactly-once means each message is delivered once.', reality: 'Delivery is at least once; engines make the *effect* happen once with checkpoints and idempotent or transactional sinks.' },
      { myth: 'More workers always make a job faster.', reality: 'A hot key or a log with few partitions caps parallelism, however many workers you add.' },
    ],
    models: ['find-the-bottleneck', 'assume-it-happens-twice', 'clocks-lie'],
  },
  modelNote: 'A conceptual model: data sizes, job times, lag and accuracy figures are illustrative, events are slowed down so they can be followed, and real stream engines handle checkpoints and watermarks with many more options.',
}
