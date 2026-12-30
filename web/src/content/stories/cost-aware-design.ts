import type { SceneEntity, SceneFlow, SceneLink, Story } from '../../types/story.ts'

// --- scene helpers (local to this story) -----------------------------------
const E: Record<string, SceneEntity> = {
  users: { kind: 'users', x: -9, y: -9, count: 8, label: '400k monthly users' },
  cdn: { kind: 'cdn', x: 5, y: -11, label: 'CDN', sub: 'edge cache' },
  lb: { kind: 'lb', x: -6.5, y: -2.5, label: 'Load balancer' },
  a: { kind: 'server', x: 3.5, y: -5.5, label: 'api 1', sub: '8 vCPU', go: 'http.Server', load: 0.15 },
  b: { kind: 'server', x: 2, y: 2, label: 'api 2', sub: '8 vCPU', go: 'http.Server', load: 0.16 },
  c: { kind: 'server', x: 0, y: 9, label: 'api 3', sub: '8 vCPU', go: 'http.Server', load: 0.15 },
  d: { kind: 'server', x: 3, y: -13, label: 'api (scale-out)', sub: '2 vCPU', state: 'ghost' },
  db: { kind: 'db', x: 9, y: 6, label: 'photos db', sub: 'managed Postgres', load: 0.35 },
  store: { kind: 'storage', x: 13.5, y: -4.5, label: 'photos bucket', sub: 'standard tier' },
  cold: { kind: 'storage', x: 20, y: 3, label: 'archive tier', sub: 'cheap, slow to read' },
  mon: { kind: 'monitor', x: -13.5, y: 8.5, label: 'logs + metrics', sub: 'vendor, by volume' },
  job: { kind: 'worker', x: 2.5, y: 19.5, label: 'thumbnail backfill', sub: 'batch' },
}
const ents = (ids: string[], over: Record<string, Partial<SceneEntity>> = {}) =>
  Object.fromEntries(ids.map((id) => [id, { ...E[id], ...over[id] }]))

const L: Record<string, SceneLink> = {
  ul: { from: 'users', to: 'lb' },
  la: { from: 'lb', to: 'a' },
  lb2: { from: 'lb', to: 'b' },
  lc: { from: 'lb', to: 'c' },
  ld: { from: 'lb', to: 'd', style: 'off' },
  adb: { from: 'a', to: 'db', via: [[9, -5.5]] },
  sb: { from: 'store', to: 'b' },
  cm: { from: 'c', to: 'mon', label: 'logs' },
  uc: { from: 'users', to: 'cdn' },
  sc: { from: 'store', to: 'cdn', style: 'dashed', label: 'cache miss' },
  life: { from: 'store', to: 'cold', style: 'dashed', label: 'after 30 days' },
  jdb: { from: 'job', to: 'db', style: 'dashed' },
}
const links = (ids: string[], over: Record<string, Partial<SceneLink>> = {}) =>
  Object.fromEntries(ids.map((id) => [id, { ...L[id], ...over[id] }]))

const core = ['users', 'lb', 'a', 'b', 'c', 'db', 'store', 'mon']
const coreLinks = ['ul', 'la', 'lb2', 'lc', 'adb', 'sb', 'cm']
const api = (rate = 3): SceneFlow => ({ route: ['ul', ['la', 'lb2', 'lc']], pick: 'rr', rate, back: true })
const dbCalls: SceneFlow = { route: ['adb'], rate: 1, back: true }
const originEgress = (rate = 1.4): SceneFlow => ({ route: ['sb', 'lb2', 'ul'], kind: 'heavy', rate, speed: 0.8 })
const logs = (rate = 2.5): SceneFlow => ({ route: ['cm'], kind: 'write', rate })
const small = (load: number) => ({ sub: '2 vCPU', load })
const cdnFlows: SceneFlow[] = [
  { route: ['uc'], rate: 2, back: true },
  { route: ['sc'], kind: 'heavy', rate: 0.25, speed: 0.8 },
]

export const story: Story = {
  id: 'cost-aware-design',
  part: 'engineering',
  title: 'Cost-aware Design',
  summary: 'Where the cloud bill comes from, the unit cost of one request, and designs that scale without the bill scaling faster.',
  minutes: 10,
  level: 'intermediate',
  metrics: [
    { id: 'bill', label: 'Monthly bill', unit: 'usd', good: 'low' },
    { id: 'unit', label: 'Cost per 1k users', unit: 'usd', good: 'low' },
    { id: 'users', label: 'Monthly users', unit: 'count', good: 'high' },
    { id: 'p95', label: 'p95 latency', unit: 'ms', good: 'low' },
  ],
  legend: ['req', 'res', { kind: 'heavy', label: 'image bytes (egress)' }, { kind: 'write', label: 'log line or archive' }, { kind: 'retry', label: 'retried batch item' }],
  goals: [
    { text: 'The five places a cloud bill comes from', step: 1 },
    { text: 'Unit economics: cost per user or per request', step: 1 },
    { text: 'Right-sizing and autoscaling compute', step: 2 },
    { text: 'Cutting egress with a CDN and smaller responses', step: 4 },
    { text: 'Storage tiers, lifecycle rules and observability cost', step: 5 },
    { text: 'Committed and spot capacity, and cost as a budget', step: 7 },
  ],
  steps: [
    {
      short: 'Bill grows',
      chapter: 'problem',
      title: 'Users doubled, the bill tripled',
      body: [
        'Our photo-sharing API is a few Go servers, a managed Postgres, a bucket of photos and a logging vendor. Over a year users doubled to 400k a month. The cloud bill tripled to about $48k a month.',
        'Nobody made one bad decision. Servers were sized for a launch-day peak that never came back, every photo is served from the bucket through our servers, and debug logging was never turned off. A bill that grows faster than usage means each user is getting *more expensive* to serve.',
      ],
      callout: { kind: 'warn', text: 'Cost problems hide in averages. The question is not "is the bill big?" but "is the cost of one user going up or down?"' },
      metrics: { bill: 48000, unit: 120, users: 400000, p95: 220 },
      scene: {
        entities: ents(core, {
          b: { tags: [{ text: 'CPU 16%', tone: 'amber', icon: 'gauge' }] },
          store: { tags: [{ text: '180 TB', icon: 'database' }] },
          mon: { state: 'hot', tags: [{ text: 'debug logs on', tone: 'red', icon: 'file' }] },
        }),
        links: links(coreLinks),
        flows: [api(), dbCalls, originEgress(), logs()],
      },
    },
    {
      short: 'Read the bill',
      chapter: 'technique',
      title: 'Where the money actually goes',
      body: [
        'Split the bill by what it pays for. Here: **compute** $16k, **egress** (bytes leaving the cloud) $11k, **storage** $9k, the **managed database** $6k, **logs and metrics** $6k. Tag every resource with its service and team so each line has an owner; untagged spend is spend nobody will cut.',
        'Then turn the bill into a **unit cost**: $48k ÷ 400k users = $120 per thousand users a month. Unit cost is the number that tells you whether the design scales. If it falls as you grow, growth is good news; if it rises, every new user makes the problem worse.',
      ],
      callout: { kind: 'tip', text: 'Pick a unit the business understands: per active user, per order, per 1,000 API calls. Put it on a dashboard next to latency.' },
      changes: ['+ Cost by component', '+ Resource tags: service, team', '+ Unit cost: $120 per 1k users'],
      metrics: { bill: 48000, unit: 120, users: 400000, p95: 220 },
      scene: {
        entities: ents(core, {
          b: { tags: [{ text: 'compute $16k', tone: 'amber', icon: 'server' }] },
          store: { tags: [{ text: 'storage $9k', tone: 'amber', icon: 'database' }] },
          db: { tags: [{ text: 'db $6k', tone: 'gray', icon: 'database' }] },
          mon: { tags: [{ text: 'observability $6k', tone: 'amber', icon: 'activity' }] },
          lb: { tags: [{ text: 'egress $11k', tone: 'red', icon: 'globe' }] },
        }),
        links: links(coreLinks),
        flows: [api(), dbCalls, originEgress(), logs()],
      },
    },
    {
      short: 'Right-size',
      chapter: 'solution',
      title: 'Right-size, then autoscale',
      body: [
        'The three 8-vCPU servers average 16% CPU and peak at 35%. The team looks at two weeks of real CPU and memory, picks 2-vCPU instances, and lets an **autoscaler** run between three and eight of them based on CPU, adding servers in the evening peak and removing them at night.',
        'Three is the floor on purpose: one per availability zone, so losing a zone still leaves capacity. Right-sizing is not "run hot all the time"; it is paying for the headroom you actually need. Compute falls from $16k to $10k.',
      ],
      callout: { kind: 'warn', text: 'Size from measured peaks plus failover headroom, not from averages. A fleet sized to the average falls over at the first spike.' },
      changes: ['~ 8 vCPU → 2 vCPU instances', '+ Autoscaling: 3 to 8 servers', '~ CPU 16% → about 50%', '~ Compute $16k → $10k'],
      metrics: { bill: 42000, unit: 105, users: 400000, p95: 230 },
      predict: { question: 'The servers average 16% CPU. Why not simply run one third as many?', hint: 'Think about peaks, and what happens when a zone fails.' },
      scene: {
        entities: ents([...core, 'd'], {
          a: small(0.5),
          b: { ...small(0.52), tags: [{ text: 'autoscale 3–8', tone: 'blue', icon: 'trend' }] },
          c: small(0.5),
        }),
        links: links([...coreLinks, 'ld']),
        flows: [api(), dbCalls, originEgress(), logs()],
      },
    },
    {
      short: 'Cheaper calls',
      chapter: 'technique',
      title: 'Make each request cheaper',
      body: [
        'A CPU profile from production (`pprof`) shows 30% of CPU in JSON encoding. The feed endpoint returns 48 fields per photo, including EXIF data the app never shows, and builds the whole response in memory before writing it. That is CPU, memory and egress spent on bytes nobody reads.',
        'The handler now returns a five-field summary, allocates its slice once, and streams JSON to the client. Responses shrink from about 40 KB to 6 KB. Less CPU per request means fewer servers at peak; fewer bytes means less egress.',
      ],
      callout: { kind: 'tip', text: 'Profile before you optimise. The expensive line is rarely the one you would guess.' },
      changes: ['+ Profile from production', '~ Feed response 40 KB → 6 KB', '~ Compute $10k → $8.5k', '~ Egress $11k → $10k'],
      metrics: { bill: 39500, unit: 99, users: 400000, p95: 180 },
      scene: {
        entities: ents([...core, 'd'], {
          a: small(0.4),
          b: { ...small(0.42), tags: [{ text: 'pprof: 30% JSON', tone: 'amber', icon: 'search' }] },
          c: small(0.4),
        }),
        links: links([...coreLinks, 'ld']),
        flows: [api(), dbCalls, originEgress(1.2), logs()],
      },
      go: {
        code: `// photoSummary is what the feed shows: 5 fields, not the 48 on Photo.
type photoSummary struct {
	ID      string \`json:"id"\`
	Thumb   string \`json:"thumb"\`
	Likes   int    \`json:"likes"\`
	Owner   string \`json:"owner"\`
	TakenAt int64  \`json:"taken_at"\`
}

func writeFeed(w http.ResponseWriter, photos []Photo) error {
	out := make([]photoSummary, 0, len(photos)) // one allocation, sized up front
	for _, p := range photos {
		out = append(out, photoSummary{p.ID, p.ThumbURL, p.Likes, p.OwnerName, p.TakenAt.Unix()})
	}
	w.Header().Set("Content-Type", "application/json")
	return json.NewEncoder(w).Encode(out) // writes straight to the response
}`,
        caption: 'A response type shaped for the screen, not the database row, cuts encoding work and bytes on the wire. Sizing the slice once avoids repeated growth; the encoder writes to the `ResponseWriter` instead of building a separate byte slice first.',
        lesson: 'l6-allocation-reducing',
      },
    },
    {
      short: 'CDN',
      chapter: 'solution',
      title: 'Serve bytes from the edge',
      body: [
        'Every photo view travels from the bucket, through our servers, to the user. We pay for the server time and for origin egress on every view. Photos never change once uploaded, so they are perfect for a **CDN**: the URL contains a hash of the content, and the response says it may be cached for a year.',
        'Now most views are answered by an edge cache near the user; the bucket sees only cache misses. CDN bandwidth is usually priced lower than origin egress at volume, our servers stop shuffling image bytes, and users get photos faster. Egress falls from $10k to $4k.',
      ],
      callout: { kind: 'insight', text: 'Content-addressed URLs make caching trivial: new content gets a new URL, so you never need to purge or invalidate.' },
      changes: ['+ CDN in front of photos', '+ Immutable, content-hashed URLs', '~ Cache hit rate about 95%', '~ Egress $10k → $4k'],
      metrics: { bill: 33500, unit: 84, users: 400000, p95: 120 },
      scene: {
        entities: ents([...core, 'cdn'], {
          cdn: { state: 'new', tags: [{ text: '95% hits', tone: 'green', icon: 'check' }] },
          a: small(0.34),
          b: small(0.35),
          c: small(0.34),
        }),
        links: links([...coreLinks, 'uc', 'sc']),
        flows: [api(2.4), dbCalls, ...cdnFlows, logs()],
      },
      go: {
        code: `// GET /img/{hash}/{variant}: the hash names the bytes, so they never change.
func (h *Images) serve(w http.ResponseWriter, r *http.Request) {
	key := r.PathValue("hash") + "/" + r.PathValue("variant")
	obj, err := h.store.Get(r.Context(), key)
	if err != nil {
		http.Error(w, "not found", http.StatusNotFound)
		return
	}
	defer obj.Close()
	w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
	w.Header().Set("ETag", \`"\`+key+\`"\`)
	w.Header().Set("Content-Type", "image/webp")
	_, _ = io.Copy(w, obj)
}`,
        caption: 'One header turns every CDN and browser into a free cache for this URL. Because the path contains a content hash, an updated photo simply gets a new URL.',
        lesson: 'b5-cache-cdn-http',
      },
    },
    {
      short: 'Storage tiers',
      chapter: 'solution',
      title: 'Old bytes go to cheaper shelves',
      body: [
        'The bucket holds 180 TB, and access logs show that almost nothing older than 30 days is ever read. Object stores offer **tiers**: infrequent-access storage costs roughly half, archive tiers far less, but reading from them costs a fee and archive reads can take minutes to hours.',
        '**Lifecycle rules** move originals to infrequent access after 30 days and to archive after a year, keep the small display versions hot, delete abandoned multipart uploads after a week and expire old log exports. Storage falls from $9k to $4.5k with no code change.',
      ],
      callout: { kind: 'warn', text: 'Check the access pattern first. Moving data that is still read often to a cold tier can cost more in retrieval fees than it saves.' },
      changes: ['+ Lifecycle: infrequent after 30 days', '+ Archive after a year', '− Abandoned uploads after 7 days', '~ Storage $9k → $4.5k'],
      metrics: { bill: 29000, unit: 73, users: 400000, p95: 120 },
      scene: {
        entities: ents([...core, 'cdn', 'cold'], {
          a: small(0.34),
          b: small(0.35),
          c: small(0.34),
          store: { sub: 'hot: recent + thumbs' },
          cold: { state: 'new', tags: [{ text: 'originals > 30 d', tone: 'blue', icon: 'layers' }] },
        }),
        links: links([...coreLinks, 'uc', 'sc', 'life']),
        flows: [api(2.4), dbCalls, ...cdnFlows, logs(), { route: ['life'], kind: 'write', rate: 0.6, speed: 0.6 }],
      },
    },
    {
      short: 'Telemetry bill',
      chapter: 'solution',
      title: 'Observability has a bill too',
      body: [
        'Logs and metrics cost $6k, as much as the database. Two causes. Every successful request logs at debug level: about 9 TB a month. And someone added a `user_id` label to the request-latency metric; each distinct combination of label values is a separate time series, so 400k users times routes times status codes means millions of series.',
        'Fixes: keep every warning and error, but **sample** routine success logs (1 in 20 here, and every slow request); move `user_id` from metric labels to logs and traces, where high-cardinality values are cheap; keep detailed logs for 7 days and summaries longer. Observability falls to $2.5k and debugging is no worse.',
      ],
      callout: { kind: 'tip', text: 'Metric labels should have a small, bounded set of values: route, method, status class, region. Unbounded values (user ids, request ids, URLs) belong in logs and traces.' },
      changes: ['~ Success logs sampled 1 in 20', '− user_id metric label', '~ Series 2.1M → 40k', '~ Observability $6k → $2.5k'],
      metrics: { bill: 25500, unit: 64, users: 400000, p95: 120 },
      predict: { question: 'Which one label on a latency metric could multiply the metrics bill by a thousand?', hint: 'Count the distinct values each label can take.' },
      scene: {
        entities: ents([...core, 'cdn', 'cold'], {
          a: small(0.33),
          b: small(0.34),
          c: small(0.33),
          mon: { tags: [{ text: 'series 2.1M → 40k', tone: 'green', icon: 'activity' }, { text: 'sampled 1:20', tone: 'blue', icon: 'filter' }] },
        }),
        links: links([...coreLinks, 'uc', 'sc', 'life']),
        flows: [api(2.4), dbCalls, ...cdnFlows, logs(0.5)],
      },
      go: {
        code: `// sampler keeps every warning and error, and 1 in n lower-level records.
type sampler struct {
	next slog.Handler
	n    uint64
	seq  *atomic.Uint64 // shared with derived handlers
}

func (s sampler) Enabled(ctx context.Context, l slog.Level) bool { return s.next.Enabled(ctx, l) }

func (s sampler) Handle(ctx context.Context, r slog.Record) error {
	if r.Level < slog.LevelWarn && s.seq.Add(1)%s.n != 0 {
		return nil
	}
	return s.next.Handle(ctx, r)
}

func (s sampler) WithAttrs(as []slog.Attr) slog.Handler {
	return sampler{s.next.WithAttrs(as), s.n, s.seq}
}

func (s sampler) WithGroup(name string) slog.Handler {
	return sampler{s.next.WithGroup(name), s.n, s.seq}
}`,
        caption: 'A `slog.Handler` wrapper drops most routine records before they are formatted or shipped. Real systems often sample per request (by trace id) instead, so one request\'s lines are kept or dropped together.',
        lesson: 'l3-slog-advanced',
      },
    },
    {
      short: 'Commit & spot',
      chapter: 'tradeoff',
      title: 'Commit to the baseline, rent the spikes',
      body: [
        'Now that the fleet is the right size, its floor is predictable: three servers and the database run all year. Providers discount capacity you **commit** to for one or three years, often by a third or more. Commit only to the baseline you are sure of, and only *after* right-sizing, or you lock in waste.',
        'Batch work is different. The thumbnail backfill can run on **spot** (preemptible) capacity, which is much cheaper but can be taken back with little warning. That is fine for work that is idempotent and checkpointed: an interrupted item is simply retried. It is not fine for the API that users wait on.',
      ],
      callout: { kind: 'warn', text: 'Spot is for work that tolerates being killed mid-way. If a job cannot resume safely, the discount turns into lost or duplicated work.' },
      changes: ['+ Committed: baseline servers + db', '+ Spot workers for batch jobs', '~ Compute $8.5k → $6.5k'],
      metrics: { bill: 23500, unit: 59, users: 400000, p95: 120 },
      scene: {
        entities: ents([...core, 'cdn', 'cold', 'job'], {
          a: small(0.33),
          b: { ...small(0.34), tags: [{ text: 'committed', tone: 'blue', icon: 'lock' }] },
          c: small(0.33),
          job: { state: 'new', tags: [{ text: 'spot: may vanish', tone: 'amber', icon: 'zap' }, { text: 'checkpointed', tone: 'green', icon: 'check' }] },
        }),
        links: links([...coreLinks, 'uc', 'sc', 'life', 'jdb']),
        flows: [api(2.4), dbCalls, ...cdnFlows, logs(0.5), { route: ['jdb'], pattern: ['req', 'req', 'retry'], rate: 0.9 }],
      },
    },
    {
      short: 'Cost budget',
      chapter: 'insight',
      title: 'Treat cost like an SLO',
      body: [
        'Users grow to 520k and the bill grows only to $27k: unit cost is $52 per thousand users, less than half of where it started. To keep it there, the team treats cost like reliability: a **target** (at most $60 per thousand users), a dashboard per service, and an **anomaly alert** when daily spend jumps well above forecast, which catches the forgotten debug flag in a day instead of at month end.',
        'New features get a cost line in their design doc. Video previews, for example: about 100k uploads a month, a 2 MB preview watched around 30 times is 6 TB of egress a month, a few hundred dollars through the CDN at illustrative prices. Small enough to build; big enough to write down.',
      ],
      callout: { kind: 'insight', text: 'An estimate in the design doc costs ten minutes. Finding the same number on an invoice costs a month of spend.' },
      changes: ['+ Unit-cost target: ≤ $60 per 1k users', '+ Daily spend anomaly alert', '+ Cost section in design docs', '~ Users 400k → 520k'],
      metrics: { bill: 27000, unit: 52, users: 520000, p95: 120 },
      predict: { question: 'Before building video previews, which number do you estimate first?', hint: 'Which line of the bill grows with every view?' },
      scene: {
        entities: ents([...core, 'cdn', 'cold', 'job'], {
          users: { count: 10, label: '520k monthly users' },
          a: small(0.42),
          b: small(0.44),
          c: small(0.42),
          mon: { tags: [{ text: 'target ≤ $60 / 1k', tone: 'green', icon: 'gauge' }, { text: 'spend anomaly alert', tone: 'blue', icon: 'alert' }] },
        }),
        links: links([...coreLinks, 'uc', 'sc', 'life', 'jdb']),
        flows: [api(3), dbCalls, { route: ['uc'], rate: 2.6, back: true }, { route: ['sc'], kind: 'heavy', rate: 0.3, speed: 0.8 }, logs(0.6), { route: ['jdb'], rate: 0.6 }],
      },
    },
    {
      short: 'Recap',
      chapter: 'recap',
      title: 'Recap',
      body: [
        'Split the bill into compute, egress, storage, managed services and observability, give every line an owner, and track a unit cost. Right-size from measured peaks and autoscale above a safe floor. Make each request cheaper with profiling and smaller responses, serve immutable bytes from a CDN, tier old data with lifecycle rules, sample logs and keep metric labels bounded. Commit to the baseline, run interruptible batch work on spot, and guard the result with a cost target and an anomaly alert.',
        'Several of these savings come from the edge cache doing the heavy lifting. That is the next story: **Content Delivery**.',
      ],
      metrics: { bill: 27000, unit: 52, users: 520000, p95: 120 },
      scene: {
        entities: ents([...core, 'cdn', 'cold', 'job'], {
          users: { count: 10, label: '520k monthly users' },
          a: small(0.42),
          b: small(0.44),
          c: small(0.42),
        }),
        links: links([...coreLinks, 'uc', 'sc', 'life', 'jdb']),
        flows: [api(3), dbCalls, ...cdnFlows, logs(0.6)],
      },
    },
  ],
  lessons: ['b5-perf-capacity-planning', 'b5-strat-stateless-autoscaling', 'b5-cache-cdn-http', 'b6-cloud-storage', 'l6-allocation-reducing', 'l7-logging-production'],
  goTakeaway:
    'In Go, cost shows up as CPU, memory and bytes per request, and Go gives you the tools to measure all three: `net/http/pprof` profiles from production, benchmarks with `b.ReportAllocs`, and response sizes from middleware. Shape response structs for the client, preallocate slices, stream with `json.NewEncoder(w)`, set `Cache-Control` on immutable content so CDNs absorb the traffic, and wrap your `slog.Handler` to sample routine logs. Keep metric labels to small, fixed sets and put ids in log attributes instead.',
  modelNote: 'A conceptual model: all prices, savings and percentages are illustrative and vary widely by provider, region and contract; the scene shows one of many servers and compresses months of changes into a few steps.',
  thinking: {
    model:
      'Every design has a price per unit of work. Find which resource each request consumes (CPU, bytes out, bytes stored, log lines), multiply by volume, and design so that the cost of one user falls as you grow instead of rising.',
    questions: [
      'What is the unit (user, request, order), and what does one unit cost today?',
      'Which line of the bill grows fastest with traffic: compute, egress, storage, managed services or telemetry?',
      'Is this resource sized from measured peaks plus headroom, or from a guess?',
      'Which bytes are we moving or storing that nobody reads?',
      'Is this workload steady (commit to it), spiky (autoscale it) or interruptible (run it on spot)?',
      'What would this feature cost at ten times today\'s volume?',
    ],
    approach: [
      'Tag resources by service and team, then split the bill by component.',
      'Compute a unit cost and put it on a dashboard next to latency and errors.',
      'Attack the biggest line first, measuring before and after.',
      'Prefer design changes (caching, tiering, smaller payloads) over discounts; commit only after right-sizing.',
      'Add a cost estimate to design docs and an anomaly alert on daily spend.',
    ],
    rulesOfThumb: [
      'Unbounded label values (user ids, URLs) do not belong in metrics; put them in logs and traces.',
      'Immutable content behind content-hashed URLs should always sit behind a CDN with long cache lifetimes.',
      'Right-size before committing to reserved capacity; a discount on waste is still waste.',
      'Spot capacity suits idempotent, checkpointed batch work, never the request path users wait on.',
    ],
    misconceptions: [
      { myth: 'Cost is finance\'s problem, not an engineering concern.', reality: 'Design decisions such as payload size, caching, data retention and log volume set most of the bill. Engineers are the only ones who can change them.' },
      { myth: 'Cutting cost always means worse performance.', reality: 'Many savings make things faster too: a CDN, smaller responses and fewer allocations cut latency and the bill together.' },
    ],
    models: ['estimate-first', 'measure-before-optimizing', 'find-the-bottleneck'],
  },
}
