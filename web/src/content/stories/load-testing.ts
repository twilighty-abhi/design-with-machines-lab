import type { Scene, SceneEntity, SceneFlow, SceneLink, SceneTag, Story } from '../../types/story.ts'

// --- scene helpers (local to this story) -----------------------------------
const gen = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'job', x: -13, y: 0, label: 'Load generator', sub: 'Go, open loop', go: 'time.Until', ...extra,
})
const lb = (extra: Partial<SceneEntity> = {}): SceneEntity => ({ kind: 'lb', x: -6, y: 0, label: 'Load balancer', ...extra })
const api = (x: number, y: number, n: number, load: number, extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'server', x, y, label: `orders-api ${n}`, sub: 'Go service', go: 'http.Server', load, ...extra,
})
const db = (load: number, extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'db', x: 12, y: 0, label: 'orders db', sub: 'PostgreSQL', load, ...extra,
})
const mon = (tags: SceneTag[]): SceneEntity => ({ kind: 'monitor', x: -10, y: -10, label: 'Dashboards', sub: 'p99 · CPU · pool', tags })

/** Three servers in one column. */
const three = (la = 0.3, lb2 = 0.3, lc = 0.3, ex: Partial<Record<'a' | 'b' | 'c', Partial<SceneEntity>>> = {}) => ({
  a: api(2, -5, 1, la, ex.a),
  b: api(2, 0, 2, lb2, ex.b),
  c: api(2, 5, 3, lc, ex.c),
})
/** Six servers, two per availability zone. */
const six = (load = 0.45, ex: Partial<Record<'a' | 'b' | 'c' | 'd' | 'e' | 'f', Partial<SceneEntity>>> = {}) => ({
  za: { kind: 'zone', x: 3, y: -8, w: 12, h: 5, label: 'zone A' } as SceneEntity,
  zb: { kind: 'zone', x: 3, y: 0, w: 12, h: 5, label: 'zone B' } as SceneEntity,
  zc: { kind: 'zone', x: 3, y: 8, w: 12, h: 5, label: 'zone C' } as SceneEntity,
  // six servers: no Go chip, so the rows stay readable
  a: api(0, -8, 1, load, { go: undefined, ...ex.a }),
  d: api(6, -8, 4, load, { go: undefined, ...ex.d }),
  b: api(0, 0, 2, load, { go: undefined, ...ex.b }),
  e: api(6, 0, 5, load, { go: undefined, ...ex.e }),
  c: api(0, 8, 3, load, { go: undefined, ...ex.c }),
  f: api(6, 8, 6, load, { go: undefined, ...ex.f }),
})
const sixDb = (load: number, extra: Partial<SceneEntity> = {}) => db(load, { x: 14, ...extra })

const links3 = (src = 'gen', extra: Record<string, Partial<SceneLink>> = {}): Record<string, SceneLink> => ({
  gl: { from: src, to: 'lb' },
  la: { from: 'lb', to: 'a' },
  lb2: { from: 'lb', to: 'b' },
  lc: { from: 'lb', to: 'c' },
  ad: { from: 'a', to: 'db', ...extra.ad },
  bd: { from: 'b', to: 'db', ...extra.bd },
  cd: { from: 'c', to: 'db', ...extra.cd },
})
// the far column is reached along the lanes between the zones, never through a server
const links6 = (src = 'gen'): Record<string, SceneLink> => ({
  gl: { from: src, to: 'lb' },
  la: { from: 'lb', to: 'a' },
  ld: { from: 'lb', to: 'd', via: [[6, -4]] },
  lb2: { from: 'lb', to: 'b' },
  le: { from: 'lb', to: 'e', via: [[6, -4]] },
  lc: { from: 'lb', to: 'c' },
  lf: { from: 'lb', to: 'f', via: [[6, 4]] },
  ad: { from: 'a', to: 'db', via: [[10, -5]] },
  ed: { from: 'e', to: 'db' },
  fd: { from: 'f', to: 'db' },
})
const spread3 = (rate: number, extra: Partial<SceneFlow> = {}): SceneFlow[] => [
  { route: ['gl', ['la', 'lb2', 'lc']], pick: 'rr', rate, back: true, ...extra },
]
const dbTraffic3 = (rate: number, kind: SceneFlow['kind'] = 'req'): SceneFlow[] => [
  { route: [['ad', 'bd', 'cd']], pick: 'rr', rate, kind, back: true },
]
const spread6 = (rate: number, extra: Partial<SceneFlow> = {}): SceneFlow[] => [
  { route: ['gl', ['la', 'ld', 'lb2', 'le', 'lc', 'lf']], pick: 'rr', rate, back: true, ...extra },
  { route: [['ad', 'ed', 'fd']], pick: 'rr', rate: rate / 3, back: true },
]

const baseline = (rate = 2.4): Scene => ({
  entities: { gen: gen(), lb: lb(), ...three(0.3, 0.31, 0.29), db: db(0.25), mon: mon([{ text: 'p99 60 ms', icon: 'activity' }]) },
  links: links3(),
  flows: [...spread3(rate), ...dbTraffic3(1)],
})

const sixScene = (tags: SceneTag[], load = 0.45, dbLoad = 0.45, rate = 3.6): Scene => ({
  entities: { gen: gen(), lb: lb(), ...six(load), db: sixDb(dbLoad), mon: mon(tags) },
  links: links6(),
  flows: spread6(rate),
})

export const story: Story = {
  id: 'load-testing',
  part: 'engineering',
  title: 'Load Testing & Capacity Planning',
  summary: 'Find the breaking point before your users do: realistic load, the knee of the curve, headroom and a capacity plan.',
  minutes: 12,
  level: 'intermediate',
  metrics: [
    { id: 'rps', label: 'Offered load', unit: 'rps' },
    { id: 'p99', label: 'p99 latency', unit: 'ms', good: 'low' },
    { id: 'errors', label: 'Errors', unit: 'pct', good: 'low' },
    { id: 'headroom', label: 'Headroom at peak', unit: 'pct', good: 'high' },
  ],
  legend: [
    'req',
    'res',
    { kind: 'heavy', label: 'expensive request' },
    { kind: 'slow', label: 'stalled request' },
    { kind: 'mine', label: 'synthetic test request' },
    'fail',
  ],
  goals: [
    { text: 'Why a test against one cached URL proves nothing', step: 1 },
    { text: 'Open versus closed load, and why it changes the answer', step: 3 },
    { text: 'Coordinated omission and honest percentiles', step: 4 },
    { text: 'The knee of the latency curve', step: 5 },
    { text: 'Turning a test result into a capacity plan with headroom', step: 7 },
    { text: 'Testing safely: staging, shadow traffic and abort rules', step: 8 },
  ],
  steps: [
    {
      short: 'The question',
      chapter: 'setup',
      title: 'Will it survive the sale?',
      body: [
        'Our Go checkout service, `orders-api`, peaks at about 1,200 requests per second today. Marketing plans a sale in three weeks and expects **five times** that: about 6,000 per second at the top of the hour.',
        'Nobody on the team can say whether three servers and one database will hold. "It feels fine" is not a capacity plan. We need a number, measured, with a margin.',
      ],
      callout: { kind: 'insight', text: 'A load test answers one question: at what load does this system stop meeting its latency and error targets, and what gives out first?' },
      metrics: { rps: 1200, p99: 60, errors: 0.1, headroom: '?' },
      scene: baseline(),
    },
    {
      short: 'Wrong test',
      chapter: 'problem',
      title: 'A fast number that means nothing',
      body: [
        'Someone points a load tool such as `hey` at the home page from a laptop: 50 workers, one URL. It reports 8,000 requests per second and a 9 ms **average**. Ship it?',
        'Look at what was really tested. The home page is served from an in-memory cache, so the database never saw a query. The laptop\'s own CPU and network hit their limit first. And the average hides the slow requests users actually complain about.',
      ],
      callout: { kind: 'warn', text: 'A load test that never reaches the real bottleneck only measures the load generator.' },
      changes: ['+ Laptop running a load tool', '~ One cached URL, 50 workers', '~ Database idle: no real work tested'],
      metrics: { rps: 8000, p99: 9, errors: 0, headroom: '?' },
      scene: {
        entities: {
          gen: { kind: 'user', x: -11, y: 0, label: 'Laptop', sub: '50 workers, 1 URL', state: 'hot', tags: [{ text: 'own CPU 100%', tone: 'red', icon: 'alert' }] },
          lb: lb(),
          ...three(0.22, 0.2, 0.21),
          cache: { kind: 'cache', x: 10, y: -7, label: 'page cache', sub: 'in memory', tags: [{ text: '100% hits', tone: 'amber' }] },
          db: db(0.02, { tags: [{ text: 'idle', tone: 'gray' }] }),
        },
        links: { ...links3('gen', { ad: { style: 'off' }, bd: { style: 'off' }, cd: { style: 'off' } }), bc: { from: 'b', to: 'cache', style: 'dashed' } },
        flows: [...spread3(4), { route: ['bc'], rate: 1.2, back: true }],
      },
    },
    {
      short: 'Real workload',
      chapter: 'technique',
      title: 'Model the traffic you really get',
      body: [
        'Build the test from production data. Access logs give the **mix**: here 70% browse, 18% cart, 8% checkout (expensive: a transaction and a payment call), 4% search. Use many distinct users and products, so caches hit about as often as they do in real life, not 100%.',
        'Script **sessions**, not single URLs: a user logs in, browses, adds to cart, pays, with **think time** between clicks. Point the generator at a test double of the payment provider, never the real one. Run the generator on machines sized for it, close to the service, and watch its own CPU.',
      ],
      callout: { kind: 'tip', text: 'Well-known tools (k6, Gatling, Locust, vegeta) all support weighted scenarios. The tool matters far less than an honest workload model.' },
      changes: ['+ Request mix from access logs', '+ Realistic data spread and think time', '~ Payment calls go to a stub', '~ Generator on dedicated machines'],
      metrics: { rps: 1200, p99: 60, errors: 0.1, headroom: '?' },
      scene: {
        entities: {
          gen: gen({ tags: [{ text: '70/18/8/4 mix', icon: 'list' }] }),
          lb: lb(),
          ...three(0.3, 0.31, 0.29),
          db: db(0.25),
          mon: mon([{ text: 'p99 60 ms', icon: 'activity' }]),
        },
        links: links3(),
        flows: [...spread3(2.4, { pattern: ['req', 'req', 'req', 'heavy', 'req', 'req'] }), ...dbTraffic3(1)],
      },
    },
    {
      short: 'Open loop',
      chapter: 'technique',
      title: 'Open load, not closed',
      body: [
        'Many tools run a **closed loop**: 200 virtual users, each sends a request, waits for the answer, then sends the next. When the service slows down, they send less. The test politely backs off at exactly the moment real traffic would not.',
        'Real users form an **open** system: they arrive at their own rate whether or not the server is struggling. So drive the test by **arrival rate**, for example 3,000 new requests per second on a fixed schedule, and let slow replies pile up the way they would in production.',
      ],
      callout: { kind: 'insight', text: 'Closed loops suit systems with a fixed number of clients, such as a pool of batch workers. Public APIs are open: model them with an arrival rate.' },
      changes: ['− Closed loop of 200 virtual users', '+ Open loop: fixed arrival rate', '~ Load 1,200 → 3,000 req/s'],
      metrics: { rps: 3000, p99: 140, errors: 0.2, headroom: '?' },
      predict: {
        question: 'A closed-loop test uses 200 virtual users. The service slows from 20 ms to 2 s per request. What happens to the request rate the test sends?',
        hint: 'Each virtual user waits for its answer before sending again.',
      },
      scene: {
        entities: {
          gen: gen({ tags: [{ text: '3,000/s on schedule', tone: 'green', icon: 'timer' }] }),
          vus: { kind: 'users', x: -11, y: -10, count: 5, label: 'closed loop', sub: '200 virtual users', state: 'ghost', tags: [{ text: 'backs off when slow', tone: 'amber' }] },
          lb: lb(),
          ...three(0.6, 0.62, 0.61),
          db: db(0.5),
        },
        links: links3(),
        flows: [...spread3(3.6), ...dbTraffic3(1.6)],
      },
      go: {
        code: `func openLoop(c *http.Client, url string, rate int, d time.Duration) []time.Duration {
	interval := time.Second / time.Duration(rate)
	lat := make([]time.Duration, int(d/interval)) // one slot per request: no lock
	start := time.Now()
	var wg sync.WaitGroup
	for i := range lat {
		intended := start.Add(time.Duration(i) * interval)
		time.Sleep(time.Until(intended)) // keep the schedule; never wait for replies
		wg.Add(1)
		go func() {
			defer wg.Done()
			resp, err := c.Get(url)
			if err != nil {
				lat[i] = -1 // count failures separately
				return
			}
			io.Copy(io.Discard, resp.Body)
			resp.Body.Close()
			lat[i] = time.Since(intended) // from the planned send time
		}()
	}
	wg.Wait()
	return lat
}`,
        caption: 'Each request runs in its own goroutine, so a slow reply never delays the next send. A `time.Ticker` also works, but it drops ticks when the loop falls behind; sleeping until each planned time keeps the schedule honest.',
        lesson: 'l7-load-generator',
      },
    },
    {
      short: 'Omission',
      chapter: 'insight',
      title: 'Coordinated omission hides the stall',
      body: [
        'Mid-test, server 2 freezes for 2 seconds (a long lock, a GC-heavy moment, a slow disk). A closed-loop tester with one connection to it records **one** slow request and then carries on. The 200 requests that should have been sent during the freeze were never sent, so they were never measured.',
        'The tool and the server *coordinated* to omit the worst moments. The report says p99 is 45 ms; users arriving during the freeze waited up to 2 seconds. The fix is in the code from the last step: measure every request from its **planned** send time, not from when it finally went out.',
      ],
      callout: { kind: 'warn', text: 'Report p50, p99, p99.9 and max, never the average alone. An average of 50 ms can hide a p99 of 2 s.' },
      changes: ['~ Server 2 stalls for 2 s', '~ Latency measured from the planned send time', '~ Reported p99 45 ms → true p99 1.9 s'],
      metrics: { rps: 3000, p99: 1900, errors: 0.2, headroom: '?' },
      scene: {
        entities: {
          gen: gen({ tags: [{ text: 'timed from plan', tone: 'green', icon: 'clock' }] }),
          lb: lb(),
          ...three(0.6, 1, 0.61, { b: { state: 'slow', tags: [{ text: 'frozen 2 s', tone: 'amber', icon: 'hourglass' }] } }),
          db: db(0.5),
          mon: mon([{ text: 'p99 45 ms (omitted)', tone: 'gray' }, { text: 'true p99 1.9 s', tone: 'red', icon: 'alert' }]),
        },
        links: links3(),
        flows: [
          { route: ['gl', ['la', 'lc']], pick: 'rr', rate: 2.4, back: true },
          { route: ['gl', 'lb2'], kind: 'slow', rate: 1.2, speed: 0.4 },
          ...dbTraffic3(1.4),
        ],
      },
      go: {
        code: `// percentile returns the p-th percentile (0..100) of sorted, by nearest rank.
func percentile(sorted []time.Duration, p float64) time.Duration {
	if len(sorted) == 0 {
		return 0
	}
	rank := int(math.Ceil(p/100*float64(len(sorted)))) - 1
	return sorted[max(rank, 0)]
}

func report(lat []time.Duration) {
	ok := slices.DeleteFunc(slices.Clone(lat), func(d time.Duration) bool { return d < 0 })
	slices.Sort(ok)
	slog.Info("load test",
		"sent", len(lat), "failed", len(lat)-len(ok),
		"p50", percentile(ok, 50), "p99", percentile(ok, 99),
		"p99.9", percentile(ok, 99.9), "max", percentile(ok, 100))
}`,
        caption: 'Sorting every sample is fine for a short test. Long runs use a bucketed histogram (the HDR histogram idea) so memory stays constant and percentiles stay accurate to a chosen precision.',
        lesson: 'b1-est-latency-throughput',
      },
    },
    {
      short: 'The knee',
      chapter: 'technique',
      title: 'Ramp up and find the knee',
      body: [
        'Now ramp in steps: 1,000, 2,000, 3,000, 4,000, 4,500 requests per second, holding each step for five minutes so caches, pools and the GC settle. Plot p99 against load.',
        'The curve is flat, then bends sharply. Up to about 3,500 req/s p99 barely moves; at 4,000 it doubles; at 4,500 it is 900 ms and errors appear. That bend is the **knee**. Past it, every request waits behind others: as a resource nears 100% busy, queueing time grows without limit, not in a straight line.',
      ],
      callout: { kind: 'insight', text: 'Capacity is the load at the knee while still meeting the latency target, not the load at which the system finally falls over.' },
      changes: ['+ Step ramp, 5 minutes per step', '~ Load 3,000 → 4,500 req/s', '~ p99 140 ms → 900 ms'],
      metrics: { rps: 4500, p99: 900, errors: 1.5, headroom: -33 },
      predict: {
        question: 'Going from 3,000 to 4,000 req/s is 33% more load. Should p99 latency grow by about 33% too?',
        hint: 'Think of a queue at a till that is already busy most of the time.',
      },
      scene: {
        entities: {
          gen: gen({ tags: [{ text: 'ramp 1k → 4.5k', icon: 'trend' }] }),
          lb: lb(),
          ...three(0.9, 0.92, 0.9, {
            a: { state: 'hot' }, b: { state: 'hot' }, c: { state: 'hot' },
          }),
          db: db(0.55),
          mon: mon([{ text: '3k: p99 140 ms' }, { text: '4k: p99 290 ms', tone: 'amber' }, { text: '4.5k: p99 900 ms', tone: 'red', icon: 'alert' }]),
        },
        links: links3('gen', { ad: { fail: 0.05 } }),
        flows: [...spread3(5, { pattern: ['req', 'req', 'req', 'heavy', 'req', 'req'] }), ...dbTraffic3(2)],
      },
    },
    {
      short: 'Bottleneck',
      chapter: 'technique',
      title: 'What gave out first?',
      body: [
        'At the knee, walk every resource with the same three questions: how busy is it (**utilisation**), is work waiting for it (**saturation**), is it failing (**errors**)? Server CPU is only 55%. Database CPU is 45%. But every server\'s connection pool shows 10 of 10 connections in use and goroutines waiting about 38 ms for one.',
        'The bottleneck is a setting, not hardware. We raise the pool to 40 per server (checking the database\'s own connection limit first: 3 × 40 = 120), change nothing else, and rerun the ramp. The knee moves from about 4,000 to about 6,500 req/s.',
      ],
      callout: { kind: 'tip', text: 'Change one thing per run. If you raise the pool and add servers at once, you will not know which one moved the knee.' },
      changes: ['~ Pool 10 → 40 connections per server', '~ Knee ~4,000 → ~6,500 req/s', '~ Pool wait 38 ms → under 1 ms'],
      metrics: { rps: 6000, p99: 120, errors: 0.1, headroom: 8 },
      scene: {
        entities: {
          gen: gen(),
          lb: lb(),
          ...three(0.62, 0.64, 0.63, {
            a: { tags: [{ text: 'pool 31/40', icon: 'database' }] },
            b: { tags: [{ text: 'pool 33/40', icon: 'database' }] },
            c: { tags: [{ text: 'pool 32/40', icon: 'database' }] },
          }),
          db: db(0.7, { tags: [{ text: 'CPU 70%', tone: 'amber' }] }),
          mon: mon([{ text: 'knee ~6,500/s', tone: 'green', icon: 'gauge' }]),
        },
        links: links3(),
        flows: [...spread3(4.8), ...dbTraffic3(3)],
      },
      go: {
        code: `db.SetMaxOpenConns(40) // was 10; stay under the server's max_connections

go func() {
	for range time.Tick(10 * time.Second) {
		s := db.Stats()
		slog.Info("db pool",
			"max_open", s.MaxOpenConnections, "open", s.OpenConnections,
			"in_use", s.InUse, "idle", s.Idle,
			"wait_count", s.WaitCount, "wait_total", s.WaitDuration)
	}
}()`,
        caption: '`sql.DBStats` shows pool saturation directly: a climbing `WaitCount` and `WaitDuration` means goroutines are queueing for a connection. Export these as metrics so every load test (and every incident) can see them.',
        lesson: 'l5-database-sql-pitfalls',
      },
    },
    {
      short: 'Headroom',
      chapter: 'tradeoff',
      title: 'From one number to a capacity plan',
      body: [
        'A knee at 6,500 req/s against a 6,000 req/s forecast is 92% of capacity: no room for a spike, a retry storm, a rolling deploy that takes one server out, or a lost availability zone. Our policy: at forecast peak, use **at most about 60% of the knee**, and still stay under the knee with one zone down.',
        'Six servers, two per zone, measured a knee of about 12,000 req/s (not 13,000: the database works harder now). Peak is 50% of that. Lose a zone and four servers give about 8,000, so the peak sits at 75%: slower, but serving. The bill for the sale week is two extra servers, which is cheap next to an outage.',
      ],
      callout: { kind: 'insight', text: 'Re-measure, do not multiply. Doubling servers rarely doubles capacity, because shared parts like the database and the balancer become the next bottleneck.' },
      changes: ['+ Three more servers, two per zone', '~ Knee ~6,500 → ~12,000 req/s (measured)', '~ Peak uses 50% of capacity', '~ One zone down: 75%'],
      metrics: { rps: 6000, p99: 95, errors: 0.1, headroom: 50 },
      scene: sixScene([{ text: 'knee ~12,000/s', tone: 'green', icon: 'gauge' }, { text: 'zone down: ~8,000/s', icon: 'shield' }], 0.45, 0.6),
    },
    {
      short: 'Test safely',
      chapter: 'case',
      title: 'Where to point the load',
      body: [
        'Staging only predicts production if it matches it: same instance types, same configuration, a database of similar size (a 2 GB staging database fits in memory; the real 900 GB one does not). If staging cannot match, test in production in a quiet hour, with a kill switch and **abort rules**: stop at once if the real users\' error rate or p99 crosses its limit.',
        'Mark synthetic requests with a header and test accounts, keep them out of analytics and billing, and tell the teams you depend on. To try a new version under real traffic without risk, **mirror** (shadow) requests to it and throw its responses away, but only for reads: mirrored writes would charge cards twice.',
      ],
      callout: { kind: 'warn', text: 'Never let a load test reach real side effects: payments, emails, SMS, partner APIs. Stub them or use the provider\'s sandbox.' },
      changes: ['+ Real users alongside the test', '+ Synthetic requests marked with a header', '+ Shadow copy of v2 gets mirrored reads', '~ Abort if user p99 or errors cross limits'],
      metrics: { rps: 1300, p99: 62, errors: 0.1, headroom: 50 },
      scene: {
        entities: {
          users: { kind: 'users', x: -12, y: -4, count: 6, label: 'real users', sub: '~1,200 req/s' },
          gen: gen({ y: 6, label: 'Synthetic load', sub: 'test accounts', tags: [{ text: 'X-Load-Test: 1', icon: 'flag' }] }),
          lb: lb({ x: -7, tags: [{ text: 'abort on SLO burn', tone: 'amber', icon: 'ban' }] }),
          ...six(0.2),
          db: sixDb(0.2),
          shadow: { kind: 'server', x: -6, y: -12, label: 'orders-api v2', sub: 'shadow, reads only', state: 'new', tags: [{ text: 'responses dropped', tone: 'gray' }] },
        },
        links: { ...links6('gen'), ul: { from: 'users', to: 'lb' }, ls: { from: 'lb', to: 'shadow', style: 'dashed', label: 'mirror' } },
        flows: [
          { route: ['ul', ['la', 'ld', 'lb2', 'le', 'lc', 'lf']], pick: 'rr', rate: 2.4, back: true },
          { route: ['gl', ['lb2', 'le', 'lc']], pick: 'rr', rate: 0.8, kind: 'mine', back: true },
          { route: ['ls'], rate: 0.8 },
          { route: [['ad', 'ed', 'fd']], pick: 'rr', rate: 0.9, back: true },
        ],
      },
    },
    {
      short: 'Soak & spike',
      chapter: 'case',
      title: 'Long tests and sudden ones',
      body: [
        'A short ramp finds the knee. Two other shapes find different bugs. A **soak test** holds peak load for hours: here memory on every server climbs slowly because a per-request cache entry is never evicted, and after four hours p99 drifts up as the GC works harder. A **spike test** jumps from 1,000 to 6,000 req/s in 30 seconds: autoscaling takes 3 minutes to add servers, cold caches send a burst to the database, and connection pools all open at once.',
        'Also push past the knee on purpose (a **stress test**) to see *how* it fails. Good: it sheds load with fast 503s and recovers when load drops. Bad: timeouts cascade and it stays broken after load falls.',
      ],
      callout: { kind: 'tip', text: 'Scale up before a known event instead of trusting the autoscaler to react in time, and keep it scaled until well after the peak.' },
      changes: ['+ 4-hour soak at peak', '+ 30-second spike test', '~ Found: slow memory growth', '~ Found: autoscaler too slow for the spike'],
      metrics: { rps: 6000, p99: 140, errors: 0.3, headroom: 50 },
      predict: {
        question: 'A 10-minute test at peak load passes cleanly. What kinds of problems can a 6-hour test at the same rate find that it cannot?',
        hint: 'Think about things that grow a little with every request.',
      },
      scene: {
        entities: {
          gen: gen({ tags: [{ text: 'soak: 4 h at peak', icon: 'clock' }] }),
          lb: lb(),
          ...six(0.5, {
            a: { tags: [{ text: 'heap +40 MB/h', tone: 'amber', icon: 'trend' }] },
            e: { tags: [{ text: 'heap +40 MB/h', tone: 'amber', icon: 'trend' }] },
            f: { tags: [{ text: 'GC 18% CPU', tone: 'amber' }] },
          }),
          db: sixDb(0.6),
          mon: mon([{ text: 'p99 drifts up', tone: 'amber', icon: 'trend' }]),
        },
        links: links6(),
        flows: spread6(3.6),
      },
    },
    {
      short: 'Recap',
      chapter: 'recap',
      title: 'Recap',
      body: [
        'Model real traffic (mix, data spread, think time) and drive it as an **open** arrival rate. Measure every request from its planned send time and read p99 and above, not the average. Ramp in steps to find the **knee**, use utilisation, saturation and errors to find what gave out, change one thing, and rerun.',
        'Turn the knee into a plan with headroom for spikes, deploys and a lost zone, test where it is safe, and add soak and spike runs before big events. When the bottleneck turns out to be the code itself, the next story shows how to find it: **Profiling a Slow Go Service**.',
      ],
      metrics: { rps: 6000, p99: 95, errors: 0.1, headroom: 50 },
      scene: sixScene([{ text: 'knee ~12,000/s', tone: 'green', icon: 'gauge' }, { text: 'peak at 50%', icon: 'check' }]),
    },
  ],
  lessons: ['l7-load-testing-method', 'l7-load-generator', 'b5-perf-load-testing', 'b5-perf-capacity-planning', 'b5-perf-bottlenecks', 'b1-est-latency-throughput'],
  goTakeaway:
    'A Go load generator is a loop that sleeps until each planned send time and starts a goroutine per request, recording latency from the planned time so stalls are not hidden. Give it its own `http.Client` with sensible timeouts and enough idle connections per host (`Transport.MaxIdleConnsPerHost`), always drain and close response bodies, and watch its CPU. On the service side, export what a load test needs to see: request latency histograms, error counts, goroutine count and `sql.DBStats` for the pool, so the bottleneck is visible on a dashboard instead of guessed.',
  modelNote: 'A conceptual model: request rates, knees, latencies and server counts are illustrative, not benchmarks. Real knees depend on the workload, hardware and configuration, and must be measured for your own system. Packet rates are slowed down so you can follow them.',
  thinking: {
    model: 'Every resource is a queue. Latency stays flat while queues are short, then explodes as one resource nears full use. A load test is an experiment to find which queue that is and at what arrival rate, under traffic that looks like the real thing.',
    questions: [
      'What target am I testing against: which p99 and error rate count as "still working"?',
      'Does my workload look like production: endpoint mix, data spread, sessions, think time?',
      'Is my load open (arrival rate) or closed (fixed clients), and which matches reality?',
      'Am I measuring from the planned send time, and reading p99 and max rather than the average?',
      'At the knee, which resource is saturated: CPU, pool, locks, database, network, or the generator itself?',
      'How much headroom do I need for spikes, deploys, retries and losing a zone?',
    ],
    approach: [
      'Write down the target (for example p99 under 300 ms, errors under 0.5%) and the forecast peak.',
      'Build the workload from production logs and run it on a load generator that is not itself the bottleneck.',
      'Ramp in steps with holds, plot p99 and errors against load, and mark the knee.',
      'At the knee, check utilisation, saturation and errors for every resource; fix the first one that gives out and rerun.',
      'Size for peak at about 60% of the knee with one failure domain lost, and confirm with a soak and a spike test.',
    ],
    rulesOfThumb: [
      'Plan to run at roughly 50–70% of measured capacity at peak; the exact number depends on how spiky your traffic is and how fast you can add capacity.',
      'Hold each ramp step for minutes, not seconds, so caches, pools and the garbage collector settle.',
      'If the generator\'s CPU is above about 70%, its numbers are suspect: add generator machines.',
      'Capacity does not scale linearly with servers; measure again after every scaling change.',
    ],
    misconceptions: [
      { myth: 'The average latency tells me how users experience the service.', reality: 'Users feel the tail. A good average can hide a p99 of seconds, and one page load makes many requests, so most users meet the tail often.' },
      { myth: 'If 200 virtual users run fine, 200 real users will too.', reality: 'Closed-loop virtual users slow down when the server slows down. Real arrivals do not, so a closed test can hide an overload completely.' },
      { myth: 'The breaking point is my capacity.', reality: 'Capacity is the load at the knee that still meets the latency target, minus headroom. The breaking point is well past where users already suffer.' },
    ],
    models: ['everything-is-a-queue', 'tails-not-averages', 'find-the-bottleneck'],
  },
}
