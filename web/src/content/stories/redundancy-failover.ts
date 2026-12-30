import type { Scene, SceneEntity, SceneLink, Story } from '../../types/story.ts'

// --- scene helpers (local to this story) -----------------------------------
// A parcel-tracking API: couriers' scanners and customers ask "where is my parcel?".
const users = (): SceneEntity => ({ kind: 'users', x: -1, y: -15, count: 8, label: 'Customers + scanners' })
const lb = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'lb', x: 3, y: -10, label: 'Load balancer', sub: 'one VM', ...extra,
})
const api = (x: number, name: string, load: number, extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'server', x, y: 0, label: name, sub: 'tracking API', go: 'http.Server', load, ...extra,
})
const primary = (x: number, extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'db', x, y: 7, label: 'Postgres primary', sub: 'parcels, scans', ...extra,
})
const standby = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'replica', x: 7, y: 7, label: 'Postgres standby', sub: 'streaming replica', state: 'off',
  tags: [{ text: 'standby', tone: 'gray' }], ...extra,
})
const spof: SceneEntity['tags'] = [{ text: 'SPOF', tone: 'red', icon: 'alert' }]

const zone = (x: number, label: string, extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'zone', x, y: 3, w: 9, h: 13, label, ...extra,
})

// Two app servers, a primary and a standby: the fully redundant layout.
const pair = (o: { a?: Partial<SceneEntity>; b?: Partial<SceneEntity>; db?: Partial<SceneEntity>; rep?: Partial<SceneEntity> } = {}) => ({
  a: api(-6, 'API A', 0.36, o.a),
  b: api(6, 'API B', 0.35, o.b),
  db: primary(-6, o.db),
  rep: standby(o.rep),
})
const pairLinks = (extra: Record<string, Partial<SceneLink>> = {}): Record<string, SceneLink> => ({
  ul: { from: 'users', to: 'lb', ...extra.ul },
  la: { from: 'lb', to: 'a', ...extra.la },
  lb2: { from: 'lb', to: 'b', ...extra.lb2 },
  adb: { from: 'a', to: 'db', ...extra.adb },
  bdb: { from: 'b', to: 'db', via: [[6, 3], [-3, 3]], ...extra.bdb },
  rep: { from: 'db', to: 'rep', style: 'dashed', label: 'WAL stream', ...extra.rep },
})
const pairFlows = (rate = 4) => [
  { route: ['ul', ['la', 'lb2']], pick: 'rr' as const, rate, back: true },
  { route: ['adb'], rate: rate / 3, back: true },
  { route: ['bdb'], rate: rate / 3, back: true },
  { route: ['rep'], kind: 'write' as const, rate: 0.8 },
]
const redundant = (o: Parameters<typeof pair>[0] = {}, lbExtra: Partial<SceneEntity> = {}): Scene => ({
  entities: { users: users(), lb: lb(lbExtra), ...pair(o) },
  links: pairLinks(),
  flows: pairFlows(),
})

export const story: Story = {
  id: 'redundancy-failover',
  part: 'reliability',
  title: 'Redundancy & Failover',
  summary: 'Find every single point of failure, add a spare, and switch to it before users notice.',
  minutes: 11,
  level: 'intermediate',
  metrics: [
    { id: 'avail', label: 'Design availability', unit: 'none', good: 'high' },
    { id: 'down', label: 'Expected downtime', unit: 'none', good: 'low' },
    { id: 'spof', label: 'Single points of failure', unit: 'count', good: 'low' },
    { id: 'errors', label: 'Errors right now', unit: 'pct', good: 'low' },
  ],
  legend: ['req', 'res', { kind: 'write', label: 'replication' }, { kind: 'ping', label: 'heartbeat' }, 'fail'],
  goals: [
    { text: 'Spot single points of failure', step: 0 },
    { text: 'Do availability math for parts in a chain and in parallel', step: 1 },
    { text: 'Active-active versus active-passive', step: 4 },
    { text: 'Why copies must fail independently: zones and regions', step: 6 },
    { text: 'RTO and RPO: how fast you recover and how much you lose', step: 7 },
    { text: 'Why bad changes are the most common correlated failure', step: 8 },
    { text: 'Rehearsing failover and measuring the real RTO', step: 10 },
  ],
  steps: [
    {
      short: 'Disk dies',
      chapter: 'problem',
      title: 'One of everything',
      body: [
        'Our parcel-tracking API runs on one load balancer, one Go server and one Postgres database. At 2 a.m. the database disk fails. Every scan from every courier and every "where is my parcel?" page now returns an error.',
        'Nothing else was wrong. One box broke, and it took the whole system with it. A part like that is a **single point of failure** (SPOF), and here every part is one.',
      ],
      callout: { kind: 'warn', text: 'Ask of every box: if this one dies right now, what do users see?' },
      metrics: { avail: '99.75%', down: '≈ 22 h / year', spof: 3, errors: 100 },
      scene: {
        entities: {
          users: users(),
          lb: lb({ tags: spof }),
          a: api(0, 'API', 0.1, { tags: spof }),
          db: primary(0, { state: 'down', tags: [{ text: 'disk failed', tone: 'red', icon: 'alert' }] }),
        },
        links: {
          ul: { from: 'users', to: 'lb' },
          la: { from: 'lb', to: 'a' },
          adb: { from: 'a', to: 'db', style: 'cut' },
        },
        flows: [
          { route: ['ul', 'la'], rate: 3, kind: 'fail' },
          { route: ['adb'], rate: 1, kind: 'fail' },
        ],
      },
    },
    {
      short: 'Count nines',
      chapter: 'technique',
      title: 'Availability multiplies along a chain',
      predict: { question: 'The balancer is up 99.95% of the time, the server and the database 99.9% each. Is the whole system more or less available than its weakest part?', hint: 'A request needs all three at once.' },
      body: [
        'Say the balancer is up 99.95% of the time and the server and database 99.9% each. A request needs **all three**, so multiply: 0.9995 × 0.999 × 0.999 ≈ 0.9975, or **99.75%**. That is about 22 hours of downtime a year, worse than any single part.',
        '| Availability | Downtime per year |\n|---|---|\n| 99% | about 3.7 days |\n| 99.9% | about 8.8 hours |\n| 99.95% | about 4.4 hours |\n| 99.99% | about 53 minutes |\n| 99.999% | about 5 minutes |',
      ],
      callout: { kind: 'insight', text: 'Every part you add in series lowers availability. Each extra nine is 10× less downtime, and usually much more than 10× the effort.' },
      changes: ['~ Disk replaced, service back', '~ Downtime budget computed: ≈ 22 h / year'],
      metrics: { avail: '99.75%', down: '≈ 22 h / year', spof: 3, errors: 0 },
      scene: {
        entities: {
          users: users(),
          lb: lb({ tags: [{ text: '99.95%', icon: 'gauge' }] }),
          a: api(0, 'API', 0.4, { tags: [{ text: '99.9%', icon: 'gauge' }] }),
          db: primary(0, { tags: [{ text: '99.9%', icon: 'gauge' }] }),
        },
        links: {
          ul: { from: 'users', to: 'lb' },
          la: { from: 'lb', to: 'a' },
          adb: { from: 'a', to: 'db' },
        },
        flows: [
          { route: ['ul', 'la', 'adb'], rate: 2.5, back: true },
        ],
      },
    },
    {
      short: 'Two servers',
      chapter: 'solution',
      title: 'Active-active: two servers, both working',
      body: [
        'Start a second copy of the Go API and let the balancer send traffic to both. This is **active-active**: every copy serves real requests all the time, so a spare is always warm and always tested.',
        'In parallel the maths flips. The tier fails only if *both* copies are down at once: 1 − (0.001 × 0.001) = **99.9999%**. The whole chain rises to about 99.85%, now limited by the parts that still have no spare.',
        'The balancer only routes around a dead copy if its **health check** notices. Make the check mean "can I serve a request?" (readiness), not just "is the process alive?". But do not fail it on every dependency hiccup: if all copies fail their check together when the database blips, the balancer removes all of them and turns a slowdown into an outage.',
      ],
      callout: { kind: 'tip', text: 'Active-active only works for stateless servers. If a session lives in one server\'s memory, losing that server still loses users\' work.' },
      changes: ['+ API B', '~ Traffic split across A and B', '~ API tier 99.9% → 99.9999% on paper'],
      metrics: { avail: '99.85%', down: '≈ 13 h / year', spof: 2, errors: 0 },
      scene: {
        entities: {
          users: users(),
          lb: lb({ tags: spof }),
          a: api(-6, 'API A', 0.36, { tags: [{ text: 'active', tone: 'green', icon: 'check' }] }),
          b: api(6, 'API B', 0.35, { state: 'new', tags: [{ text: 'active', tone: 'green', icon: 'check' }] }),
          db: primary(-6, { tags: spof }),
        },
        links: {
          ul: { from: 'users', to: 'lb' },
          la: { from: 'lb', to: 'a' },
          lb2: { from: 'lb', to: 'b' },
          adb: { from: 'a', to: 'db' },
          bdb: { from: 'b', to: 'db', via: [[6, 3], [-3, 3]] },
        },
        flows: [
          { route: ['ul', ['la', 'lb2']], pick: 'rr', rate: 4, back: true },
          { route: ['adb'], rate: 1.3, back: true },
          { route: ['bdb'], rate: 1.3, back: true },
        ],
      },
    },
    {
      short: 'Standby DB',
      chapter: 'solution',
      title: 'Active-passive: a standby that waits',
      body: [
        'A database is harder to double, because two copies taking writes on their own would disagree. So the primary streams its write-ahead log to a **standby** that stays in sync but serves no writes. This is **active-passive**.',
        'A watcher checks the primary with heartbeats. After several misses in a row, it promotes the standby to primary and points the API at it.',
      ],
      callout: { kind: 'warn', text: 'The danger is **split brain**: the old primary was only slow, not dead, and now two primaries accept writes. Real setups fence the old one off, often with a lease held in a coordination service such as etcd.' },
      changes: ['+ Streaming standby', '+ Heartbeat watcher', '~ Database tier 99.9% → 99.9999% on paper'],
      metrics: { avail: '99.95%', down: '≈ 4.4 h / year', spof: 1, errors: 0 },
      scene: {
        entities: {
          users: users(),
          lb: lb({ tags: spof }),
          ...pair({ rep: { state: 'new', tags: [{ text: 'standby', tone: 'gray' }, { text: 'lag 0.4 s', icon: 'clock' }] } }),
        },
        links: { ...pairLinks(), hb: { from: 'rep', to: 'db', style: 'beat', via: [[6, 9], [-6, 9]] } },
        flows: [...pairFlows(), { route: ['hb'], kind: 'ping', bounce: true, rate: 0.6 }],
      },
      go: {
        code: `func watch(ctx context.Context, ping func(context.Context) error, promote func()) {
	t := time.NewTicker(2 * time.Second)
	defer t.Stop()
	misses := 0
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
			pctx, cancel := context.WithTimeout(ctx, 500*time.Millisecond)
			err := ping(pctx)
			cancel()
			if err == nil {
				misses = 0
				continue
			}
			misses++
			if misses == 3 {
				promote()
				return
			}
		}
	}
}`,
        caption: 'A heartbeat loop: a `time.Ticker`, a short timeout on every ping, and a threshold of consecutive misses so one slow ping does not trigger a failover.',
        lesson: 'b4-coord-failure-detection',
      },
    },
    {
      short: 'Two styles',
      chapter: 'tradeoff',
      title: 'What each style costs',
      body: [
        '**Active-active** has no failover step: traffic just stops going to the dead copy. But each copy must have room to carry the others\' load. Two servers at 35% each can lose one; two at 70% each cannot.',
        '**Active-passive** is simpler for stateful parts like databases, but the standby is paid for and mostly idle, and failover takes time: detect, promote, reconnect. A spare that is never used is also never tested.',
        'With the balancer paired too (see the Load Balancing story), the formula promises about 99.9998%. It assumes failures are independent and failover is instant. Neither is true, so a cautious estimate is **99.99%**.',
      ],
      callout: { kind: 'insight', text: 'The parallel formula is a ceiling, not a forecast. Failover seconds and shared causes eat most of the extra nines.' },
      changes: ['+ Balancer runs as a pair', '~ SPOFs 1 → 0 on the diagram', '~ Estimate 99.99%, not 99.9998%'],
      metrics: { avail: '≈ 99.99%', down: '≈ 53 min / year', spof: 0, errors: 0 },
      scene: redundant(
        { a: { tags: [{ text: 'active', tone: 'green' }, { text: 'CPU 36%' }] }, b: { tags: [{ text: 'active', tone: 'green' }, { text: 'CPU 35%' }] } },
        { sub: 'active-passive pair', tags: [{ text: 'paired', tone: 'green', icon: 'check' }] },
      ),
    },
    {
      short: 'One building',
      chapter: 'problem',
      title: 'Spares that share a fate',
      predict: { question: 'Two API servers, a primary and a standby, all in one data center. Which single event takes every copy down at once?' },
      body: [
        'Everything sits in one data center. A cooling failure forces the operator to cut power to the hall, and both API servers, the primary and the standby go dark together.',
        'This is a **correlated failure**: one cause, many copies down. Redundancy only helps when copies fail *independently*. Shared power, network, rack, hypervisor, software version or config can all tie them together.',
      ],
      callout: { kind: 'warn', text: 'Two copies on the same power feed are one copy with extra steps.' },
      changes: ['− Data center loses power', '− Every copy down at once', '~ Errors 0% → 100%'],
      metrics: { avail: '≈ 99.99%', down: '≈ 53 min / year', spof: 1, errors: 100 },
      scene: {
        entities: {
          users: users(),
          lb: lb({ sub: 'active-passive pair', state: 'down' }),
          ...pair({ a: { state: 'down', load: 0 }, b: { state: 'down', load: 0 }, db: { state: 'down' }, rep: { state: 'down', tags: [] } }),
          dc: { kind: 'region', x: 0, y: -2, w: 20, h: 19, label: 'one data center', tags: [{ text: 'power lost', tone: 'red', icon: 'zap' }] },
        },
        links: pairLinks({ la: { style: 'off' }, lb2: { style: 'off' }, adb: { style: 'off' }, bdb: { style: 'off' }, rep: { style: 'off' } }),
        flows: [{ route: ['ul'], kind: 'fail', rate: 3 }],
      },
    },
    {
      short: 'Zones',
      chapter: 'solution',
      title: 'Spread copies across zones',
      body: [
        'Cloud regions are split into **availability zones**: separate data centers with their own power, cooling and network, close enough for fast links between them.',
        'Put API A and the primary in zone A, API B and the standby in zone B. A managed balancer spans both. Now a whole building can fail and half of everything is still running.',
      ],
      callout: { kind: 'tip', text: 'Each zone must be able to carry all the traffic alone. That is why the servers run at about 35%: after a zone loss, the survivor jumps to about 70%, not past 100%.' },
      changes: ['+ Zone A and zone B', '~ One copy of each tier per zone', '~ Balancer spans both zones'],
      metrics: { avail: '≈ 99.99%', down: '≈ 53 min / year', spof: 0, errors: 0 },
      scene: {
        ...redundant({}, { sub: 'managed, multi-zone', tags: [{ text: 'both zones', icon: 'globe' }] }),
        entities: {
          users: users(),
          lb: lb({ sub: 'managed, multi-zone', tags: [{ text: 'both zones', icon: 'globe' }] }),
          za: zone(-6, 'zone A'),
          zb: zone(6, 'zone B'),
          ...pair(),
        },
      },
    },
    {
      short: 'Zone loss',
      chapter: 'case',
      title: 'Case: zone A goes dark',
      body: [
        'Zone A loses its network. Health checks to API A fail and the balancer stops sending it traffic. The watcher misses three heartbeats from the primary, fences it and promotes the standby in zone B.',
        'Two numbers describe this moment. **RTO** (recovery time objective) is how long until service is back: here about 6 s to detect, 15 s to promote, 10 s for connection pools to reconnect, roughly half a minute. **RPO** (recovery point objective) is how much data you may lose: the standby was 0.4 s behind, so the last fraction of a second of scans may be gone.',
      ],
      callout: { kind: 'insight', text: 'Synchronous replication brings RPO to zero, but every write waits for the other zone. Agree RTO and RPO with the business first; they decide the design and the bill.' },
      changes: ['− Zone A unreachable', '~ Standby promoted to primary', '~ API B carries all traffic at 70%', '~ Errors for ≈ 30 s, then 0%'],
      metrics: { avail: '≈ 99.99%', down: '≈ 53 min / year', spof: 1, errors: 2 },
      scene: {
        entities: {
          users: users(),
          lb: lb({ sub: 'managed, multi-zone', tags: [{ text: 'A out of pool', tone: 'amber', icon: 'ban' }] }),
          za: zone(-6, 'zone A', { tags: [{ text: 'unreachable', tone: 'red', icon: 'alert' }] }),
          zb: zone(6, 'zone B'),
          a: api(-6, 'API A', 0, { state: 'down' }),
          b: api(6, 'API B', 0.7, { tags: [{ text: 'all traffic', tone: 'amber' }] }),
          db: primary(-6, { state: 'down', tags: [{ text: 'fenced', tone: 'gray', icon: 'lock' }] }),
          rep: standby({ state: 'new', label: 'Postgres primary', sub: 'promoted', tags: [{ text: 'RTO ≈ 30 s', icon: 'timer' }, { text: 'RPO ≈ 0.4 s', icon: 'clock' }] }),
        },
        links: {
          ul: { from: 'users', to: 'lb' },
          la: { from: 'lb', to: 'a', style: 'off' },
          lb2: { from: 'lb', to: 'b' },
          brep: { from: 'b', to: 'rep' },
          rep: { from: 'db', to: 'rep', style: 'cut' },
        },
        flows: [
          { route: ['ul', 'lb2', 'brep'], rate: 3.5, back: true },
          { route: ['la'], kind: 'fail', rate: 0.4 },
        ],
      },
    },
    {
      short: 'Bad release',
      chapter: 'case',
      title: 'Case: the bug in every copy',
      predict: { question: 'A release that crashes on one kind of parcel goes to every server in both zones at once. How much does all this redundancy help?', hint: 'The copies are identical.' },
      body: [
        'Release 3.2 has a bug that crashes on parcels with no postcode. It went to every server in both zones at once, so every copy crashes on the same request. Redundancy cannot help: identical copies fail identically.',
        'Changes to code, config and infrastructure cause a large share of real outages. So roll out as if you expect to be wrong: a **canary** first (one server, a few percent of traffic), compare its errors and latency with the rest, then one zone at a time. Roll back automatically when the canary looks worse.',
      ],
      callout: { kind: 'tip', text: '**Feature flags** help too: ship the code switched off, turn it on for 1% of users, and switch it off in seconds if errors rise.' },
      changes: ['~ v3.2 on API B only (canary, 5%)', '− Canary errors on postcode-less parcels', '~ Automatic rollback; A never got v3.2'],
      metrics: { avail: '≈ 99.99%', down: '≈ 53 min / year', spof: 0, errors: 1 },
      scene: {
        entities: {
          users: users(),
          lb: lb({ sub: 'managed, multi-zone', tags: [{ text: 'canary 5%', icon: 'flag' }] }),
          za: zone(-6, 'zone A'),
          zb: zone(6, 'zone B'),
          ...pair({
            a: { sub: 'v3.1', load: 0.6 },
            b: { sub: 'v3.2 canary', state: 'hot', load: 0.2, tags: [{ text: 'errors 18%', tone: 'red', icon: 'bug' }, { text: 'rolling back', tone: 'amber', icon: 'undo' }] },
          }),
        },
        links: pairLinks({ lb2: { fail: 0.2 } }),
        flows: [
          { route: ['ul', ['la', 'lb2']], pick: 'weights', weights: [0.95, 0.05], rate: 4, back: true },
          { route: ['lb2'], rate: 0.5, kind: 'fail' },
          { route: ['adb'], rate: 1.6, back: true },
          { route: ['rep'], kind: 'write', rate: 0.8 },
        ],
      },
    },
    {
      short: 'Regions',
      chapter: 'insight',
      title: 'Beyond zones, and testing it all',
      body: [
        'Zones protect against a building. A whole region can still fail, and it is far from users on other continents. Running in two regions behind a global DNS or anycast front door sends users to the nearest healthy one. The hard part is data: copies across an ocean lag by tens to hundreds of milliseconds, so you choose between async replication (possible loss) and slow global writes.',
        'Each step up costs real money and complexity: a second region roughly doubles the infrastructure bill and adds cross-region data transfer. For many systems, several zones in one region plus tested, restorable backups is the right answer. Let the RTO and RPO the business needs decide, not the wish for more nines.',
      ],
      callout: { kind: 'tip', text: 'DNS failover is only as fast as the record\'s TTL and the resolvers that honour it. Keep TTLs short (tens of seconds) on records you plan to fail over, and expect some clients to cache longer anyway.' },
      changes: ['+ Second region behind global DNS', '~ Cross-region replication is async', '~ Infrastructure cost roughly doubles'],
      metrics: { avail: '≈ 99.99%', down: '≈ 53 min / year', spof: 0, errors: 0 },
      scene: {
        entities: {
          users: users(),
          dns: { kind: 'dns', x: 1, y: -6, label: 'Global DNS', sub: 'nearest healthy region', tags: [{ text: 'health-checked', icon: 'heart' }] },
          eu: { kind: 'region', x: -7, y: 4, w: 10, h: 14, label: 'region EU' },
          us: { kind: 'region', x: 7, y: 4, w: 10, h: 14, label: 'region US' },
          lb: lb({ x: -9, y: 1, sub: 'EU' }),
          a: api(-5, 'API (EU)', 0.4, { y: 4 }),
          db: primary(-3, { y: 10 }),
          usLb: { kind: 'lb', x: 5, y: 1, label: 'Load balancer', sub: 'US' },
          usApi: { kind: 'server', x: 9, y: 4, label: 'API (US)', sub: 'tracking API', go: 'http.Server', load: 0.38 },
          usDb: { kind: 'replica', x: 11, y: 10, label: 'Postgres replica', sub: 'async, ≈ 90 ms behind' },
        },
        links: {
          ud: { from: 'users', to: 'dns' },
          de: { from: 'dns', to: 'lb' },
          du: { from: 'dns', to: 'usLb' },
          ea: { from: 'lb', to: 'a' },
          edb: { from: 'a', to: 'db' },
          ua: { from: 'usLb', to: 'usApi' },
          xr: { from: 'db', to: 'usDb', style: 'dashed', label: 'async' },
        },
        flows: [
          { route: ['ud', ['de', 'du']], pick: 'rr', rate: 3, back: true },
          { route: ['ea', 'edb'], rate: 1.2, back: true },
          { route: ['ua'], rate: 1.2, back: true },
          { route: ['xr'], kind: 'write', rate: 0.6, speed: 0.5 },
        ],
      },
      go: {
        code: `func getAny(ctx context.Context, c *http.Client, bases []string, path string) (*http.Response, error) {
	var errs []error
	for _, base := range bases {
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, base+path, nil)
		if err != nil {
			return nil, err
		}
		resp, err := c.Do(req)
		if err == nil && resp.StatusCode < 500 {
			return resp, nil
		}
		if err == nil {
			resp.Body.Close()
			err = fmt.Errorf("%s: %s", base, resp.Status)
		}
		errs = append(errs, err)
	}
	return nil, errors.Join(errs...)
}`,
        caption: 'Client-side failover for reads: try each region in order and fall through on network errors or 5xx. `errors.Join` keeps every failure for the log if all of them fail.',
        lesson: 'b7-res-redundancy-failover',
      },
    },
    {
      short: 'Game day',
      chapter: 'insight',
      title: 'Failover you have never run does not work',
      body: [
        'A standby path that never carries traffic rots quietly. Its credentials expire, its disk fills, a config change skipped it, the runbook names a server that was retired, connection pools stay pinned to the old primary\'s address, or the surviving zone was never given room for all the traffic. You find out during the outage, which is the worst time.',
        'So break it on purpose, in a planned **game day**. Agree the goal and the abort rule first ("stop if errors pass 2%"), start in staging, then do it in production at a quiet hour with everyone watching. Stop API A, fail over the database, and time each part. The RTO you **measure** is the real one; the one in the design document is a guess.',
        'Afterwards, fix what surprised you, update the runbook, and automate the steps people fumbled. Do the same for backups: a backup you have not restored is not a backup.',
      ],
      callout: { kind: 'insight', text: 'Active-active parts test themselves every minute because they always carry traffic. Passive parts need you to test them, which is one more reason to prefer active-active where state allows.' },
      changes: ['− API A stopped on purpose', '~ Database failed over in a drill', '+ Measured RTO 48 s vs 30 s planned', '+ Runbook fixed after the drill'],
      metrics: { avail: '≈ 99.99%', down: '≈ 53 min / year', spof: 0, errors: 1 },
      scene: {
        entities: {
          users: users(),
          lb: lb({ sub: 'managed, multi-zone', tags: [{ text: 'game day', icon: 'flag' }] }),
          za: zone(-6, 'zone A'),
          zb: zone(6, 'zone B'),
          ...pair({
            a: { state: 'down', load: 0, tags: [{ text: 'stopped on purpose', tone: 'gray', icon: 'flag' }] },
            b: { load: 0.7, tags: [{ text: 'all traffic', tone: 'amber' }] },
          }),
          mon: { kind: 'monitor', x: -13, y: -8, label: 'drill dashboard', sub: 'errors, latency, RTO', state: 'new', tags: [{ text: 'RTO 48 s measured', tone: 'amber', icon: 'timer' }, { text: 'abort at 2% errors', icon: 'alert' }] },
        },
        links: { ...pairLinks({ la: { style: 'off' } }), lm: { from: 'lb', to: 'mon', style: 'dashed' } },
        flows: [
          { route: ['ul', 'lb2'], rate: 3.5, back: true },
          { route: ['bdb'], rate: 1.2, back: true },
          { route: ['rep'], kind: 'write', rate: 0.8 },
          { route: ['lm'], kind: 'ping', rate: 0.5 },
        ],
      },
    },
    {
      short: 'Recap',
      chapter: 'recap',
      title: 'Recap',
      body: [
        'Parts in a chain multiply their availability, so every single point of failure drags the whole system down. Stateless servers go active-active; databases usually go active-passive with heartbeats, fencing and a promoted standby. Spread copies across zones so they fail independently, size each zone to carry everything, and know your RTO and RPO.',
        'The most common correlated failure is your own change, so ship it to a canary first. Rehearse failover in game days and trust only the RTO you measured. Spares protect you from broken parts; the next story, **Rate Limiting**, protects you from too much traffic.',
      ],
      metrics: { avail: '≈ 99.99%', down: '≈ 53 min / year', spof: 0, errors: 0 },
      scene: {
        ...redundant({}, { sub: 'managed, multi-zone' }),
        entities: {
          users: users(),
          lb: lb({ sub: 'managed, multi-zone' }),
          za: zone(-6, 'zone A'),
          zb: zone(6, 'zone B'),
          ...pair(),
        },
      },
    },
  ],
  lessons: ['b7-res-redundancy-failover', 'b4-coord-failure-detection', 'b7-ops-disaster-recovery', 'b6-delivery-strategies', 'b7-chaos-game-days', 'b3-scale-read-replicas'],
  goTakeaway:
    'Redundancy in Go is mostly about making copies interchangeable: keep handlers stateless, expose a `/healthz` that checks real dependencies, and drain with `http.Server.Shutdown` so a copy can leave the pool cleanly. Failure detection is a goroutine with a `time.Ticker`, a `context.WithTimeout` on every probe and a miss counter. On the client side, `database/sql` pools reconnect after a failover, but only if connection lifetimes (`SetConnMaxLifetime`) and dial timeouts are set so stale connections to the old primary are dropped quickly.',
  thinking: {
    model: 'Walk the request path and ask of every box: if this dies now, what do users see? A spare only counts if it fails independently, has room for the load, and has actually been switched to recently.',
    questions: [
      'What are the single points of failure on the path of one request?',
      'What RTO and RPO does the business actually need, and what will it pay for them?',
      'What could take down every copy at once: power, zone, region, a release, a config push?',
      'Can each survivor carry all the traffic after a loss?',
      'When did we last fail over for real, and how long did it take?',
    ],
    approach: [
      'Draw the chain and multiply availabilities to see which part limits you.',
      'Make stateless tiers active-active behind health-checked balancers.',
      'Give stateful tiers a replicated standby with failure detection and fencing.',
      'Spread copies across zones (and regions only if the RTO, RPO or users demand it), with headroom for a lost zone.',
      'Roll out changes gradually with canaries and automatic rollback, and rehearse failover on a schedule.',
    ],
    rulesOfThumb: [
      'Each extra nine costs far more than the last; ask what downtime really costs before buying one.',
      'Run copies below about 50% when there are two, so either can carry everything.',
      'Prefer active-active wherever state allows: it is tested by real traffic every minute.',
      'Treat your own deploys as the most likely cause of the next outage.',
    ],
    misconceptions: [
      { myth: 'Two copies means twice as reliable, and the formula proves it.', reality: 'The parallel formula assumes independent failures and instant failover. Shared causes and slow detection eat most of the promised nines.' },
      { myth: 'Having a standby means we can fail over.', reality: 'Only a standby you have recently switched to counts. Untested paths fail in ways nobody expected.' },
    ],
    models: ['what-if-it-fails', 'blast-radius', 'estimate-first'],
  },
  modelNote: 'A conceptual model: availability figures and timings are illustrative, the parallel formula assumes independent failures, failover is drawn instantly, and the region step simplifies global routing and replication.',
}
