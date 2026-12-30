import type { SceneEntity, SceneLink, Story } from '../../types/story.ts'

// --- scene helpers (local to this story) -----------------------------------
// Every entity the design ever uses, at a fixed place, so ids animate between steps.
const base: Record<string, SceneEntity> = {
  users: { kind: 'users', x: -12, y: -2, count: 9, label: 'people', sub: 'clicking ads' },
  bot: { kind: 'user', x: -9, y: 9, label: 'click bot', sub: 'one device, many clicks' },
  site: { kind: 'server', x: -7, y: -8, label: 'advertiser site', sub: 'landing page' },
  clicksvc: { kind: 'server', x: -7, y: 0, label: 'click-svc', sub: 'Go, stateless', go: 'http.Server', load: 0.4 },
  db: { kind: 'db', x: 0, y: 0, label: 'clicks table', sub: 'one row per click' },
  log: { kind: 'topic', x: 1, y: 0, label: 'click log', sub: 'partitioned by ad id', load: 0.4 },
  raw: { kind: 'storage', x: 1, y: 9, label: 'raw click archive', sub: 'hourly files' },
  agg: { kind: 'worker', x: 9, y: 0, label: 'aggregator', sub: 'windows + dedupe state', load: 0.5 },
  topk: { kind: 'kv', x: 14, y: -10, label: 'top ads', sub: 'per minute' },
  olap: { kind: 'db', x: 16, y: 0, label: 'minute rollups', sub: 'OLAP, (ad, minute)', load: 0.3 },
  advertisers: { kind: 'users', x: 24, y: 0, count: 4, label: 'advertisers', sub: 'dashboards' },
  batch: { kind: 'job', x: 9, y: 9, label: 'nightly recount', sub: 'reads raw files' },
  recon: { kind: 'job', x: 16, y: 9, label: 'reconciler', sub: 'stream vs batch' },
  billing: { kind: 'service', x: 23, y: 9, label: 'billing', sub: 'monthly invoices' },
}

const allLinks: Record<string, SceneLink> = {
  uc: { from: 'users', to: 'clicksvc' },
  bc: { from: 'bot', to: 'clicksvc' },
  us: { from: 'users', to: 'site', via: [[-12, -8]], style: 'dashed', label: '302 redirect' },
  qc: { from: 'advertisers', to: 'clicksvc', style: 'dashed' },
  cd: { from: 'clicksvc', to: 'db' },
  qd: { from: 'advertisers', to: 'db' },
  cl: { from: 'clicksvc', to: 'log' },
  lr: { from: 'log', to: 'raw', style: 'dashed', label: 'archiver' },
  la: { from: 'log', to: 'agg' },
  ao: { from: 'agg', to: 'olap' },
  at: { from: 'agg', to: 'topk' },
  qo: { from: 'advertisers', to: 'olap' },
  qt: { from: 'advertisers', to: 'topk', via: [[24, -10]], style: 'dashed' },
  rb: { from: 'raw', to: 'batch' },
  br: { from: 'batch', to: 'recon' },
  or: { from: 'olap', to: 'recon', style: 'dashed' },
  rk: { from: 'recon', to: 'billing' },
}

type Over = Partial<Record<string, Partial<SceneEntity>>>

/** Entities by id, with per-step overrides. */
const ents = (ids: string[], o: Over = {}): Record<string, SceneEntity> =>
  Object.fromEntries(ids.map((id) => [id, { ...base[id], ...o[id] }]))

/** Links by id, with per-step overrides. Only links whose ends are present should be listed. */
const links = (ids: string[], o: Record<string, Partial<SceneLink>> = {}): Record<string, SceneLink> =>
  Object.fromEntries(ids.map((id) => [id, { ...allLinks[id], ...o[id] }]))

const pipe = ['users', 'clicksvc', 'site', 'log', 'raw', 'agg', 'olap', 'advertisers']
const pipeLinks = ['uc', 'us', 'cl', 'lr', 'la', 'ao', 'qo']
const clickFlow = (rate = 3) => ({ route: ['uc', 'cl', 'la'], kind: 'msg' as const, rate })
const redirect = { route: ['us'], rate: 1.2 }
const rollups = (rate = 0.8) => ({ route: ['ao'], kind: 'write' as const, rate })
const query = { route: ['qo'], rate: 0.6, back: true }

export const story: Story = {
  id: 'design-ad-click-aggregation',
  part: 'whole-systems',
  title: 'Design Ad Click Aggregation',
  summary: 'Count billions of clicks per minute exactly enough to bill on: streaming, windows, dedupe, top-K and reconciliation.',
  minutes: 14,
  level: 'advanced',
  metrics: [
    { id: 'clicks', label: 'Peak clicks', unit: 'rps' },
    { id: 'fresh', label: 'Dashboard delay', unit: 'ms', good: 'low' },
    { id: 'dupes', label: 'Double-counted', unit: 'pct', good: 'low' },
    { id: 'drift', label: 'Stream vs batch drift', good: 'low' },
  ],
  legend: [
    'req',
    'res',
    { kind: 'msg', label: 'click event' },
    { kind: 'write', label: 'rollup upsert' },
    { kind: 'retry', label: 'duplicate copy' },
    { kind: 'slow', label: 'late event' },
    { kind: 'heavy', label: 'scan / recount' },
    'fail',
  ],
  goals: [
    { text: 'Turn a billing brief into requirements and numbers', step: 1 },
    { text: 'Separate the click record (a log) from the counts (views)', step: 3 },
    { text: 'Window by event time, and decide when a minute is done with watermarks', step: 5 },
    { text: 'Get "exactly enough" from at-least-once delivery: dedupe, checkpoints, upserts', step: 8 },
    { text: 'Handle a hot ad and invalid clicks', step: 9 },
    { text: 'Exact top-K from partitioned counts, and when a sketch is fine', step: 10 },
    { text: 'Lambda versus kappa, and reconciling against the raw log', step: 12 },
  ],
  steps: [
    {
      short: 'The brief',
      chapter: 'setup',
      title: 'The brief: count clicks we can bill on',
      body: [
        'An ad network charges advertisers per click. When someone clicks an ad, we record the click and send them on to the advertiser\'s page. Advertisers watch per-ad click counts on a dashboard, and at month end we send them an invoice.',
        '**Must do:** record every click, redirect fast, show per-ad counts by minute, and show the top ads right now. **Must be:** billing totals that never charge a click twice and do not quietly lose clicks; a redirect that never waits on counting. **May lag:** dashboards can be a minute or two behind; invoices can wait for an overnight check.',
      ],
      callout: { kind: 'tip', text: 'Two consumers with different needs: dashboards want *fresh*, billing wants *right*. Expect two paths.' },
      scene: {
        entities: ents(['users', 'clicksvc', 'advertisers'], { clicksvc: { label: 'click counter', sub: 'not designed yet', state: 'ghost', go: undefined, load: undefined } }),
        links: links(['uc', 'qc']),
        flows: [{ route: ['uc'], rate: 2 }, { route: ['qc'], rate: 0.5, back: true }],
      },
    },
    {
      short: 'Numbers',
      chapter: 'setup',
      title: 'Put numbers on it',
      body: [
        'Assume a global peak of **20 million clicks a second**, about 1.2 billion a minute, and roughly 6 million a second on average: around **500 billion clicks a day**. At ~200 bytes per event that is 4 GB/s into the system at peak and on the order of 100 TB of raw events a day before compression.',
        'Counts are much smaller. Say 10 million active ads, of which about 3 million get a click in a given minute: one `(ad, minute)` row each, a few billion rows a day, over 100 times fewer than the raw clicks. If one consumer handles about 20,000 events a second, peak needs on the order of **1,000 partitions** working in parallel.',
      ],
      callout: { kind: 'insight', text: 'Raw clicks are a firehose; the answers people query are tiny. Aggregate early, but keep the raw events: they are the evidence behind every invoice.' },
      changes: ['+ ~20M clicks/s peak, ~500B a day', '+ ~100 TB raw events a day', '+ ~3M (ad, minute) rows a minute', '+ ~1,000 parallel partitions'],
      metrics: { clicks: 20_000_000 },
      scene: {
        entities: ents(['users', 'clicksvc', 'advertisers'], {
          users: { tags: [{ text: '20M clicks/s', icon: 'trend' }] },
          clicksvc: { label: 'click counter', sub: 'not designed yet', state: 'ghost', go: undefined, load: undefined, tags: [{ text: '~100 TB/day raw', icon: 'database' }] },
          advertisers: { tags: [{ text: '3M rows/min', icon: 'list' }] },
        }),
        links: links(['uc', 'qc']),
        flows: [{ route: ['uc'], rate: 5 }, { route: ['qc'], rate: 0.5, back: true }],
      },
    },
    {
      short: 'Row per click',
      chapter: 'problem',
      title: 'First draft: a row per click',
      body: [
        'The obvious design: click-svc inserts a row per click into a clicks table, then redirects. Dashboards run `SELECT ad_id, minute, COUNT(*) ... GROUP BY` over it.',
        'It breaks three ways. No single database takes 20 million inserts a second. The redirect now waits on the insert, so a slow database means people stare at a blank tab and advertisers lose visitors. And every dashboard refresh scans billions of rows to count what could have been counted once.',
      ],
      callout: { kind: 'warn', text: 'Counting at read time is fine for thousands of rows. At billions, count once as the data arrives and store the answer.' },
      changes: ['+ click-svc inserts, then redirects', '+ COUNT(*) on every dashboard load', '~ Redirect waits on the database'],
      metrics: { clicks: 20_000_000 },
      scene: {
        entities: ents(['users', 'clicksvc', 'site', 'db', 'advertisers'], {
          clicksvc: { state: 'new', load: 0.8, tags: [{ text: 'waits on insert', tone: 'amber', icon: 'clock' }] },
          db: { state: 'hot', load: 1, tags: [{ text: '20M inserts/s', tone: 'red', icon: 'alert' }] },
          advertisers: { tags: [{ text: 'COUNT(*) scans', tone: 'red', icon: 'search' }] },
        }),
        links: links(['uc', 'us', 'cd', 'qd'], { cd: { fail: 0.3 } }),
        flows: [
          { route: ['uc', 'cd'], kind: 'write', rate: 3 },
          { route: ['us'], kind: 'slow', rate: 0.8 },
          { route: ['qd'], kind: 'heavy', rate: 0.5, back: true },
        ],
      },
    },
    {
      short: 'Log it',
      chapter: 'solution',
      title: 'Log the click, redirect at once',
      body: [
        'The ad link carries a **signed click token** issued when the ad was shown: ad id, impression id, a unique click id and a signature, so nobody can forge clicks for an ad they never saw. click-svc checks the signature, stamps the event with **its own clock** (phone clocks are often wrong), hands it to an in-process batcher and answers `302` to the landing page.',
        'The batcher appends events to a **partitioned log**, keyed by ad id, so all clicks for one ad land in one partition, in order. It retries failed sends and spills to local disk if the log is unreachable. A separate archiver copies the log into hourly files in object storage: the **raw click archive**, kept for as long as billing disputes can run.',
      ],
      callout: { kind: 'insight', text: 'If a click-svc crashes, the last few milliseconds of batched clicks can be lost. That under-charges; it never over-charges. Pick the failure direction that is safe for money.' },
      changes: ['− Insert per click', '+ Signed click token with a click id', '+ Click log, partitioned by ad id', '+ Raw archive in object storage', '~ Redirect no longer waits on counting'],
      metrics: { clicks: 20_000_000 },
      scene: {
        entities: ents(['users', 'clicksvc', 'site', 'log', 'raw'], {
          clicksvc: { tags: [{ text: 'verify, stamp, 302', icon: 'check' }] },
          log: { state: 'new', tags: [{ text: '~1,000 partitions', icon: 'layers' }] },
          raw: { state: 'new', tags: [{ text: 'source of truth', icon: 'file' }] },
        }),
        links: links(['uc', 'us', 'cl', 'lr']),
        flows: [{ route: ['uc', 'cl'], kind: 'msg', rate: 3.5 }, redirect, { route: ['lr'], kind: 'msg', rate: 1.2 }],
      },
    },
    {
      short: 'Event time',
      chapter: 'technique',
      title: 'Count in windows of event time',
      body: [
        'An aggregator reads each partition and keeps a running count per `(ad, minute)`: **tumbling windows**, fixed one-minute buckets that never overlap. (A "last five minutes" view would use sliding or hopping windows; billing uses tumbling ones because each click must belong to exactly one bucket.)',
        'Which minute? The one in which the click **happened** (event time), not the one in which the aggregator read it (processing time). After a ten-minute outage the backlog arrives all at once; bucketing by arrival would invent a spike now and a hole before. Replaying last week\'s log would put old clicks into today. Event time gives the same answer however late or how often we process.',
      ],
      callout: { kind: 'tip', text: 'Ask of every timestamp: whose clock, and when was it taken? Bucket by the moment the business cares about.' },
      changes: ['+ Aggregator per partition', '+ Tumbling 1-minute windows', '~ Bucket by event time, not arrival'],
      metrics: { clicks: 20_000_000, fresh: 90_000 },
      scene: {
        entities: ents(['users', 'clicksvc', 'log', 'raw', 'agg', 'olap', 'advertisers'], {
          agg: { state: 'new', tags: [{ text: 'count (ad, minute)', icon: 'timer' }] },
          olap: { state: 'new' },
          advertisers: { state: 'new' },
        }),
        links: links(['uc', 'cl', 'lr', 'la', 'ao', 'qo']),
        flows: [clickFlow(), { route: ['lr'], kind: 'msg', rate: 1 }, rollups(), query],
      },
      go: {
        code: `const window = time.Minute

type WindowKey struct {
	AdID   string
	Minute int64 // Unix minutes: the minute the click happened in
}

// KeyFor buckets a click by event time, never by arrival time.
func KeyFor(c Click) WindowKey {
	return WindowKey{AdID: c.AdID, Minute: c.EventTime.Unix() / 60}
}

// TooLate reports whether the click's window closed before it arrived:
// the watermark has passed the window's end plus the allowed lateness.
func TooLate(c Click, watermark time.Time, allowed time.Duration) bool {
	end := c.EventTime.Truncate(window).Add(window)
	return end.Add(allowed).Before(watermark)
}`,
        caption: 'The window key is plain data, so it works as a map key for the running counts. Nothing here reads `time.Now()`: the watermark is passed in, which keeps the logic testable and replay-safe.',
        lesson: 'b5-async-stream-processing',
      },
    },
    {
      short: 'Watermarks',
      chapter: 'technique',
      title: 'When is a minute finished?',
      predict: {
        question: 'A click-svc in one region lost its link to the log and spilled clicks to disk for six minutes. Those 9:00 clicks finally arrive at 9:07. What should happen to them?',
        hint: 'Has the 9:00 count already been shown? Already billed? Is it better to correct a number or lose a click?',
      },
      body: [
        'Events arrive out of order, so the aggregator can never be sure a minute is complete. A **watermark** is its working estimate: "events older than W have almost all arrived". Each partition tracks the largest event time seen minus a bound (say 30 s); the job\'s watermark is the minimum across partitions. When it passes 9:01, the 9:00 window is emitted, so dashboards run about 90 seconds behind.',
        '**Allowed lateness** keeps a window\'s state for a while longer, here 5 minutes. A late click updates the count and the aggregator re-emits a corrected row. Anything later still goes to a **late output** that is counted and stored, never silently dropped; the nightly recount picks it up from the raw archive anyway.',
      ],
      callout: { kind: 'warn', text: 'The minimum over partitions means one stalled partition holds every dashboard back. Watch watermark delay per partition, and treat idle partitions so they do not freeze it.' },
      changes: ['+ Watermark = max event time − 30 s', '+ Emit a minute when the watermark passes it', '+ Allowed lateness: 5 min of corrections', '+ Later events → late output, counted'],
      metrics: { clicks: 20_000_000, fresh: 90_000 },
      scene: {
        entities: ents(['users', 'clicksvc', 'log', 'raw', 'agg', 'olap', 'advertisers'], {
          clicksvc: { tags: [{ text: 'spilled 6 min', tone: 'amber', icon: 'hourglass' }] },
          agg: { tags: [{ text: 'watermark 9:01:30', icon: 'clock' }, { text: 'lateness 5 min', icon: 'timer' }] },
        }),
        links: links(['uc', 'cl', 'lr', 'la', 'ao', 'qo']),
        flows: [clickFlow(2.5), { route: ['cl', 'la'], kind: 'slow', rate: 0.6, speed: 0.5 }, rollups(), query],
      },
    },
    {
      short: 'Duplicates',
      chapter: 'problem',
      title: 'Every hop can deliver twice',
      predict: {
        question: 'The aggregator crashes after adding up 30 seconds of clicks but before recording how far it had read. When it restarts, what happens to those clicks?',
        hint: 'It resumes from the last position it saved. What does it read again?',
      },
      body: [
        'Copies sneak in everywhere. A person double-clicks: same token, same click id. The batcher\'s send succeeds but the acknowledgement is lost, so it retries and the log holds two copies. The aggregator restarts from its last saved position and reads 30 seconds of clicks a second time.',
        'Each copy we count is an advertiser charged for a click that happened once. At 20 million a second, even 0.4% duplicates is 80,000 wrong charges every second. Retries are what make the pipeline lossless, so we keep them and remove their copies instead.',
      ],
      callout: { kind: 'insight', text: 'Lossless and duplicate-free fight each other. Retries buy the first; ids and idempotent writes buy back the second.' },
      changes: ['+ Double-clicks: same click id', '+ Producer retries after lost acks', '+ Replays after a crash', '~ ~0.4% of clicks counted twice'],
      metrics: { clicks: 20_000_000, fresh: 90_000, dupes: 0.4 },
      scene: {
        entities: ents(pipe, {
          agg: { state: 'hot', tags: [{ text: 'restarted: re-reading', tone: 'amber', icon: 'replay' }] },
          olap: { tags: [{ text: 'counts too high', tone: 'red', icon: 'alert' }] },
        }),
        links: links(pipeLinks),
        flows: [{ route: ['uc', 'cl', 'la'], pattern: ['msg', 'msg', 'retry'], rate: 3 }, redirect, rollups(), query],
      },
    },
    {
      short: 'Dedupe',
      chapter: 'technique',
      title: 'Dedupe by click id, right where it counts',
      body: [
        'Every copy of a click carries the same click id. Because the log is keyed by ad id, every copy also lands in the **same partition** and reaches the **same aggregator**. So deduplication is local state: a set of click ids seen recently, checked before counting. No global lookup on the hot path.',
        'Keep ids only as long as their window can still change: allowed lateness plus a margin, about 10 minutes. At peak that is roughly 12 billion ids, around 240 GB spread over 1,000 partitions, a few hundred MB each (illustrative). Copies older than that are caught by the nightly recount, which dedupes the whole day.',
      ],
      callout: { kind: 'tip', text: 'A Bloom filter would use far less memory, but its false positives drop real clicks. Fine for a dashboard estimate; for billing, use an exact set or say how much you are willing to under-charge.' },
      changes: ['+ Seen-ids set per partition', '+ Ids kept ~10 min of event time', '~ Double-counted 0.4% → under 0.01%'],
      metrics: { clicks: 20_000_000, fresh: 90_000, dupes: '< 0.01%' },
      scene: {
        entities: ents(pipe, {
          agg: { tags: [{ text: 'seen ids: 10 min', tone: 'green', icon: 'filter' }] },
        }),
        links: links(pipeLinks),
        flows: [{ route: ['uc', 'cl', 'la'], pattern: ['msg', 'msg', 'retry'], rate: 3 }, redirect, rollups(), query],
      },
      go: {
        code: `// Seen holds click ids per event-time minute; one goroutine owns it.
type Seen struct {
	byMinute map[int64]map[string]struct{}
}

// FirstTime reports whether this click id is new, and records it.
func (s *Seen) FirstTime(clickID string, minute int64) bool {
	if _, dup := s.byMinute[minute][clickID]; dup {
		return false
	}
	if s.byMinute[minute] == nil {
		s.byMinute[minute] = make(map[string]struct{})
	}
	s.byMinute[minute][clickID] = struct{}{}
	return true
}

// Expire drops whole minutes at once when the watermark moves on.
func (s *Seen) Expire(oldestOpen int64) {
	for m := range s.byMinute {
		if m < oldestOpen {
			delete(s.byMinute, m)
		}
	}
}`,
        caption: 'Bucketing ids by minute makes expiry cheap: drop a whole map instead of checking every id. A copy of a click has the same event time, so it always meets its twin in the same bucket.',
        lesson: 'b4-msg-delivery-semantics',
      },
    },
    {
      short: 'Exactly enough',
      chapter: 'technique',
      title: 'Exactly once, the honest version',
      body: [
        'No network delivers a message exactly once. We get **at-least-once delivery** and make the *effect* happen once, with two rules. First, **checkpoint state with position**: the window counts, the seen-ids sets and the partition offsets are saved together, atomically. After a crash all three rewind to the same moment, so replayed clicks meet the ids that already counted them.',
        'Second, **write idempotently**: each emit is an upsert of the full count, `(ad_id, minute) → 1,284`, never `count = count + 12`. Re-emitting after a replay or a late correction writes the same row again with the right number. Stream engines such as Apache Flink and Kafka Streams package this pattern as checkpoints plus transactional or idempotent sinks; the two rules are what you are buying.',
      ],
      callout: { kind: 'insight', text: '"Exactly once" really means at-least-once delivery + deduplication + idempotent writes. Say that in a design review and you will be believed.' },
      changes: ['+ Checkpoint: counts + seen ids + offsets', '~ Output = upsert of full count', '− Increment-style writes'],
      metrics: { clicks: 20_000_000, fresh: 90_000, dupes: '< 0.01%' },
      scene: {
        entities: ents(pipe, {
          agg: { tags: [{ text: 'checkpoint 30 s', icon: 'refresh' }, { text: 'state + offsets', icon: 'lock' }] },
          olap: { tags: [{ text: 'UPSERT (ad, minute)', icon: 'key' }] },
        }),
        links: links(pipeLinks),
        flows: [clickFlow(), redirect, { route: ['ao'], pattern: ['write', 'write', 'retry'], rate: 1.2 }, query],
      },
    },
    {
      short: 'Hot ad',
      chapter: 'case',
      title: 'Case: one ad goes hot. Viral, or bots?',
      body: [
        'During a big televised final, one ad jumps to 1.5 million clicks a second. Keyed by ad id, all of it lands on **one partition**, whose consumer handles about 20,000 a second. Its lag grows, its watermark stops, and because the job watermark is the minimum, **every** advertiser\'s dashboard freezes.',
        'Fix the skew by **salting** known-hot keys: the key becomes `ad_id#n`, with `n = hash(click_id) % 64`, spreading that ad over 64 partitions. Copies of a click still collide, because the salt comes from the click id. A small second stage sums the 64 partial counts per minute; counts add, so splitting them is safe. click-svc tracks per-ad rates and the salted list updates automatically.',
        'Part of the spike is a script: one device hash, data-center IP ranges, clicks at inhuman intervals. An **invalid-click filter** marks such clicks `valid=false` rather than deleting them. Billing counts only valid clicks; the raw archive keeps everything, so better rules later can re-score old traffic and credit advertisers.',
      ],
      callout: { kind: 'tip', text: 'Partition keys spread load only if no single key is huge. Plan for the hot key before the final, not during it.' },
      changes: ['+ Salted keys for hot ads (×64)', '+ Second stage sums partial counts', '+ Invalid-click filter: mark, keep, do not bill', '~ Watermark moving again'],
      metrics: { clicks: 21_500_000, fresh: 90_000, dupes: '< 0.01%' },
      scene: {
        entities: ents(['users', 'bot', 'clicksvc', 'log', 'agg', 'olap', 'topk', 'advertisers'], {
          users: { tags: [{ text: 'ad 42: 1.5M/s', tone: 'amber', icon: 'trend' }] },
          bot: { state: 'hot', tags: [{ text: 'marked invalid', tone: 'red', icon: 'bot' }] },
          clicksvc: { tags: [{ text: 'salt ad 42 ×64', icon: 'split' }] },
          log: { load: 0.7 },
          agg: { load: 0.7, tags: [{ text: 'sum 64 partials', icon: 'merge' }] },
        }),
        links: links(['uc', 'bc', 'cl', 'la', 'ao', 'at', 'qo']),
        flows: [clickFlow(4), { route: ['bc', 'cl', 'la'], kind: 'fail', rate: 1.2 }, rollups(), { route: ['at'], kind: 'write', rate: 0.5 }, query],
      },
    },
    {
      short: 'Top-K',
      chapter: 'technique',
      title: 'Top ads this minute',
      predict: {
        question: 'Each of the 1,000 aggregator partitions sends its own top 100 ads for the minute, and we merge them. Is the merged list exactly the global top 100?',
        hint: 'How many partitions hold a piece of any one ad\'s count?',
      },
      body: [
        'Each partition finds its top 100 for the closed minute with a small heap, and a merger combines 1,000 short lists. Here that is **exact**: every ad\'s full count lives on one partition (hot ads are summed first), so an ad that is globally in the top 100 must be in its own partition\'s top 100. If one ad\'s count were split across partitions, local lists could all miss it.',
        'For questions over many keys and long ranges, such as "trending ads by country over the last day", a **count-min sketch** with a heap keeps fixed memory and only ever over-estimates. That suits a trending widget. It never goes near an invoice.',
      ],
      callout: { kind: 'warn', text: 'Approximate is a product decision, not a technical shortcut. Write down which numbers may be approximate and which must be exact.' },
      changes: ['+ Per-partition top 100 with a heap', '+ Merger of 1,000 short lists', '+ Sketch for long-range trending only'],
      metrics: { clicks: 20_000_000, fresh: 90_000, dupes: '< 0.01%' },
      scene: {
        entities: ents(['users', 'clicksvc', 'log', 'agg', 'olap', 'topk', 'advertisers'], {
          topk: { state: 'new', tags: [{ text: 'exact top 100', tone: 'green', icon: 'list' }] },
        }),
        links: links(['uc', 'cl', 'la', 'ao', 'at', 'qo', 'qt']),
        flows: [clickFlow(), rollups(0.6), { route: ['at'], kind: 'write', rate: 0.6 }, query, { route: ['qt'], rate: 0.5, back: true }],
      },
      go: {
        code: `// minHeap keeps the smallest of the current top k at index 0.
type minHeap []AdCount

func (h minHeap) Len() int           { return len(h) }
func (h minHeap) Less(i, j int) bool { return h[i].Count < h[j].Count }
func (h minHeap) Swap(i, j int)      { h[i], h[j] = h[j], h[i] }
func (h *minHeap) Push(x any)        { *h = append(*h, x.(AdCount)) }
func (h *minHeap) Pop() any {
	x := (*h)[len(*h)-1]
	*h = (*h)[:len(*h)-1]
	return x
}

// TopK scans one window's counts once: O(n log k) time, O(k) memory.
func TopK(counts map[string]int64, k int) []AdCount {
	h := make(minHeap, 0, k+1)
	for ad, n := range counts {
		heap.Push(&h, AdCount{AdID: ad, Count: n})
		if h.Len() > k {
			heap.Pop(&h) // drop the smallest
		}
	}
	slices.SortFunc(h, func(a, b AdCount) int { return cmp.Compare(b.Count, a.Count) })
	return h
}`,
        caption: '`container/heap` needs five methods; `AdCount` is a struct of `AdID string` and `Count int64`. A min-heap of size k makes "is this bigger than my smallest winner?" a constant-time check.',
        lesson: 'l2-maps-idioms',
      },
    },
    {
      short: 'Batch truth',
      chapter: 'tradeoff',
      title: 'Lambda or kappa: who has the final word?',
      body: [
        '**Lambda** runs two paths: a stream for fresh numbers and a batch job that recomputes from raw data for the truth. The cost is two codebases that must agree. **Kappa** keeps one streaming job: to fix a bug or recompute, deploy version two reading the log from an old offset into a new table, then switch readers over. Its limits are log retention (you can only replay what the log still holds) and the cost of replaying days of traffic at 20 million a second.',
        'We pick a pragmatic lambda. The stream feeds dashboards and provisional totals. A **nightly recount** reads the raw archive, dedupes the whole day by click id, applies the same invalid-click rules and produces the billing numbers. Both sides import the same Go package for parsing, dedupe and rules, with a rules version on every result, so they count the same way.',
      ],
      callout: { kind: 'tip', text: 'Keep raw events longer than the log keeps them. Object storage is cheap, and it is the only thing that lets you answer "prove this invoice" a year later.' },
      changes: ['+ Nightly recount from the raw archive', '+ Reconciler: stream vs batch', '+ Billing reads batch totals', '~ Shared Go package for rules'],
      metrics: { clicks: 20_000_000, fresh: 90_000, dupes: '< 0.01%', drift: '0.02%' },
      scene: {
        entities: ents(['clicksvc', 'log', 'raw', 'agg', 'olap', 'advertisers', 'batch', 'recon', 'billing'], {
          batch: { state: 'new' },
          recon: { state: 'new', tags: [{ text: 'drift 0.02%', tone: 'green', icon: 'check' }] },
          billing: { state: 'new', tags: [{ text: 'invoices from batch', icon: 'file' }] },
        }),
        links: links(['cl', 'lr', 'la', 'ao', 'qo', 'rb', 'br', 'or', 'rk']),
        flows: [
          { route: ['cl', 'la'], kind: 'msg', rate: 2.5 },
          { route: ['cl', 'lr'], kind: 'msg', rate: 1.2 },
          rollups(0.6),
          { route: ['rb', 'br', 'rk'], kind: 'heavy', rate: 0.5 },
          { route: ['or'], kind: 'write', rate: 0.4 },
        ],
      },
    },
    {
      short: 'Day two',
      chapter: 'case',
      title: 'Case: the reconciler raises its hand',
      body: [
        'The reconciler compares stream and batch totals per `(ad, hour)` and alerts when they differ by more than 0.1% for any large advertiser (an illustrative threshold). One morning a region shows **0.9% drift**: the stream counted fewer clicks. A network cut had kept that region\'s click-svc buffers on disk for 12 minutes, past the 5-minute allowed lateness, and a recent change had sent the late output nowhere. The clicks were safe in the raw archive, so invoices, built from batch, were right; the dashboards had been low.',
        'The fix: route too-late events to a counted late topic, alert on that count, and add a test that replays a 12-minute gap. What we watch every day: **consumer lag per partition** in seconds, **watermark delay** (now minus watermark), **dedupe hit rate** (a jump means a retry storm or a bug), **invalid-click rate**, **archive completeness** per hour, and **drift**.',
      ],
      callout: { kind: 'insight', text: 'Reconciliation turns silent data loss into an alert. Without it, this bug would have shown up as an advertiser complaint months later.' },
      changes: ['+ Drift alert per (ad, hour)', '+ Late events → counted late topic', '+ Alerts: lag, watermark, dedupe, invalid rate', '~ Invoices unaffected: batch was right'],
      metrics: { clicks: 20_000_000, fresh: 90_000, dupes: '< 0.01%', drift: '0.9%' },
      scene: {
        entities: ents(['clicksvc', 'log', 'raw', 'agg', 'olap', 'batch', 'recon', 'billing'], {
          clicksvc: { state: 'slow', tags: [{ text: 'spilled 12 min', tone: 'amber', icon: 'hourglass' }] },
          agg: { tags: [{ text: 'late events dropped', tone: 'red', icon: 'alert' }] },
          recon: { state: 'hot', tags: [{ text: 'drift 0.9%', tone: 'red', icon: 'alert' }] },
          billing: { tags: [{ text: 'batch totals: correct', tone: 'green', icon: 'check' }] },
        }),
        links: links(['cl', 'lr', 'la', 'ao', 'rb', 'br', 'or', 'rk'], { la: { fail: 0.25 } }),
        flows: [
          { route: ['cl', 'la'], pattern: ['msg', 'msg', 'slow'], rate: 2.5 },
          { route: ['cl', 'lr'], kind: 'msg', rate: 1.2 },
          rollups(0.6),
          { route: ['rb', 'br', 'rk'], kind: 'heavy', rate: 0.5 },
          { route: ['or'], kind: 'write', rate: 0.4 },
        ],
      },
    },
    {
      short: 'Recap',
      chapter: 'recap',
      title: 'The finished design',
      body: [
        'click-svc verifies a signed token, stamps the click and redirects without waiting on counting. Events go to a log partitioned by ad id and are archived raw. Aggregators count tumbling one-minute windows by event time, close them with watermarks, accept late corrections for 5 minutes, dedupe by click id, checkpoint state with offsets and upsert full counts. Hot ads are salted and summed, invalid clicks are marked and not billed, and the top 100 is exact because each ad lives on one partition. A nightly recount from raw files is the billing truth, and a reconciler turns any gap between the two paths into an alert.',
        'To see the two processing styles side by side in a smaller setting, step through **Batch & Stream Processing**.',
      ],
      metrics: { clicks: 20_000_000, fresh: 90_000, dupes: '< 0.01%', drift: '0.02%' },
      scene: {
        entities: ents(['users', 'clicksvc', 'log', 'raw', 'agg', 'olap', 'topk', 'batch', 'recon', 'billing']),
        links: links(['uc', 'cl', 'lr', 'la', 'ao', 'at', 'rb', 'br', 'or', 'rk']),
        flows: [
          clickFlow(),
          { route: ['lr'], kind: 'msg', rate: 1 },
          rollups(0.6),
          { route: ['at'], kind: 'write', rate: 0.4 },
          { route: ['rb', 'br', 'rk'], kind: 'heavy', rate: 0.4 },
        ],
      },
    },
  ],
  lessons: ['b5-async-stream-processing', 'b4-msg-delivery-semantics', 'b5-async-kafka-rabbitmq', 'b4-fund-time-clocks', 'b3-rel-joins-aggregation', 'b5-cache-invalidation-stampede'],
  goTakeaway:
    'In Go, an aggregator is one goroutine per partition that owns its state outright: a `map[WindowKey]int64` of counts and a per-minute set of seen click ids, with no mutex because nothing else touches them. Window keys come from the event\'s own timestamp (`EventTime.Unix() / 60`), and the watermark is passed in rather than read from `time.Now()`, so the same code gives the same answer live, in a replay and in a test. Output is a `database/sql` upsert of the full count keyed by `(ad_id, minute)`, safe to repeat. `container/heap` gives top-K in a dozen lines. Put parsing, dedupe and invalid-click rules in one package that the streaming job and the nightly batch both import, so the two paths cannot drift apart by accident.',
  thinking: {
    model: 'Every click is a fact in an append-only log; every number on a screen or an invoice is a view computed from those facts. Make the view correct under duplicates, lateness and replay, and keep the raw facts so any number can be recomputed and proven.',
    questions: [
      'Which numbers must be fresh, which must be exact, and are they the same numbers?',
      'What is the unique identity of one event, and does every copy carry it?',
      'Whose clock stamps the event, and which minute does the business mean?',
      'How late can an event arrive, and what happens to it then?',
      'If any step runs twice, does the final number change?',
      'How would we prove an invoice total to an advertiser a year from now?',
    ],
    approach: [
      'Estimate peak events, raw bytes per day and the size of the aggregated answer; the gap between them shapes the design.',
      'Make the click path tiny: verify, stamp, append to a partitioned log, redirect.',
      'Pick the partition key so that everything needing to meet (copies of a click, one ad\'s counts) lands together, then plan for the hot key.',
      'Window by event time, close windows with a watermark, and decide allowed lateness and what happens after it.',
      'Get exactly-enough from at-least-once: dedupe by id, checkpoint state with offsets, upsert full values.',
      'Keep the raw log, recount it independently, and alert on drift between the two answers.',
    ],
    rulesOfThumb: [
      'Retries make a pipeline lossless; ids and idempotent writes make it duplicate-free. You need both.',
      'Write full values (`count = 1284`), not deltas (`count += 12`), whenever a write might be repeated.',
      'Bucket by event time for anything billed or compared over time; processing time only for operational metrics about the pipeline itself.',
      'Approximate structures (sketches, Bloom filters) for dashboards and trends, exact counts for money. Decide which is which in writing.',
      'If two systems compute the same number, compare them automatically. Unreconciled numbers drift.',
    ],
    misconceptions: [
      { myth: 'Turn on the exactly-once setting and duplicates are gone.', reality: 'Engine guarantees cover their own state and sinks they control. Duplicates created before the log (double-clicks, producer retries) and writes to outside systems still need ids and idempotent upserts.' },
      { myth: 'A minute is finished when the clock passes the end of it.', reality: 'Events keep arriving late. A watermark is an estimate, allowed lateness is a budget, and something must catch what comes after both.' },
    ],
    models: ['assume-it-happens-twice', 'clocks-lie', 'data-outlives-code'],
  },
  modelNote: 'A conceptual model: click rates, sizes, partition counts, memory, thresholds and drift figures are illustrative round numbers, not measurements of any real ad network. Packet rates are slowed down so they can be followed, and many partitions are drawn as one log and one aggregator.',
}
