import type { SceneEntity, SceneLink, SceneTag, Story } from '../../types/story.ts'

// --- scene helpers (local to this story) -----------------------------------
// A Go invoicing SaaS for small businesses. Tenants are firms in Asia and in Europe.
// It starts in one region (Mumbai) and grows a second (Frankfurt). Entity ids stay stable.
type Side = 'A' | 'E'
// Positions are in screen units around each region's centre: `pos` turns them into board x/y,
// so the two regions sit side by side and nothing inside one runs into the other.
const CX: Record<Side, number> = { A: -16, E: 16 }
const at = (sx: number, sy: number) => ({ x: (sx - sy) / 2, y: (sx + sy) / 2 })
const pos = (s: Side, dsx: number, dsy: number) => at(CX[s] + dsx, dsy)
const region = (s: Side, tags: SceneTag[] = [], extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'region', ...pos(s, 0, 0), w: 16, h: 16,
  label: s === 'A' ? 'Mumbai' : 'Frankfurt', sub: s === 'A' ? 'ap-south' : 'eu-central', tags, ...extra,
})
const tenants = (s: Side, extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'users', ...pos(s, 0, -27), count: 6, label: s === 'A' ? 'Asia tenants' : 'EU tenants', ...extra,
})
const api = (s: Side, tags: SceneTag[] = [], extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'server', ...pos(s, 0, -8), label: s === 'A' ? 'API Mumbai' : 'API Frankfurt',
  sub: 'Go invoicing API', go: 'http.Server', load: 0.4, tags, ...extra,
})
const db = (s: Side, tags: SceneTag[] = [], extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'db', ...pos(s, 4, 11), label: s === 'A' ? 'Postgres Mumbai' : 'Postgres Frankfurt',
  sub: s === 'A' ? 'Asia tenants (home)' : 'EU tenants (home)', tags, ...extra,
})
const dir = (s: Side, tags: SceneTag[] = [], extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'kv', ...pos(s, -8, 10), label: 'Tenant directory', sub: 'tenant → home region', tags, ...extra,
})
const eu2 = (): Record<string, SceneEntity> => ({
  rE2: { kind: 'region', ...at(26, 30), w: 12, h: 5, label: 'EU region 2', sub: 'standby only' },
  dbE2: { kind: 'replica', ...at(26, 30), label: 'EU standby copy', sub: 'async replica', tags: [{ text: 'stays in EU', tone: 'blue', icon: 'lock' }] },
})

type SideOpts = { region?: SceneTag[]; api?: SceneTag[]; apiX?: Partial<SceneEntity>; db?: SceneTag[]; dbX?: Partial<SceneEntity>; dir?: SceneTag[] }
// Both regions live, each with its API, database and a local copy of the directory.
const world = (a: SideOpts = {}, e: SideOpts = {}): Record<string, SceneEntity> => ({
  rA: region('A', a.region),
  rE: region('E', e.region),
  uA: tenants('A'),
  uE: tenants('E'),
  apiA: api('A', a.api, { go: undefined, ...a.apiX }),
  apiE: api('E', e.api, { go: undefined, ...e.apiX }),
  dbA: db('A', a.db, a.dbX),
  dbE: db('E', e.db, e.dbX),
  dirA: dir('A', a.dir),
  dirE: dir('E', e.dir),
})
const wires = (extra: Record<string, Partial<SceneLink>> = {}): Record<string, SceneLink> => ({
  uAa: { from: 'uA', to: 'apiA', ...extra.uAa },
  uEe: { from: 'uE', to: 'apiE', ...extra.uEe },
  aA: { from: 'apiA', to: 'dbA', ...extra.aA },
  aE: { from: 'apiE', to: 'dbE', ...extra.aE },
  dA: { from: 'apiA', to: 'dirA', ...extra.dA },
  dE: { from: 'apiE', to: 'dirE', ...extra.dE },
  repl: { from: 'dbA', to: 'dbE', style: 'dashed', label: 'async replication', via: [[-11.5, 15.5]], ...extra.repl },
})
const homeFlows = (rate = 2) => [
  { route: ['uAa', 'aA'], rate, back: true },
  { route: ['uEe', 'aE'], rate, back: true },
  { route: ['repl'], kind: 'write' as const, rate: 0.6 },
]

export const story: Story = {
  id: 'multi-region',
  part: 'reliability',
  title: 'Going Multi-region',
  summary: 'Home regions, data residency, routing writes, failing over a region, and what a second region really costs.',
  minutes: 12,
  level: 'advanced',
  metrics: [
    { id: 'euP95', label: 'EU page p95', unit: 'ms', good: 'low' },
    { id: 'blast', label: 'Tenants hit by one region loss', unit: 'pct', good: 'low' },
    { id: 'rpo', label: 'Data at risk on failover', unit: 'none', good: 'low' },
    { id: 'cost', label: 'Infra / month', unit: 'usd', good: 'low' },
  ],
  legend: ['req', 'res', { kind: 'slow', label: 'slow cross-region trip' }, { kind: 'write', label: 'write / replication' }, { kind: 'mine', label: 'forwarded to home region' }, 'ping', 'fail'],
  goals: [
    { text: 'What one region cannot give you: low latency far away, and survival of a region outage', step: 0 },
    { text: 'Active-passive standby versus active-active', step: 2 },
    { text: 'A home region per tenant, found through a directory', step: 3 },
    { text: 'Data residency is a legal constraint that shapes every copy', step: 4 },
    { text: 'Read local, write home, and read-your-writes', step: 5 },
    { text: 'Multi-leader global tables: conflicts and last-writer-wins', step: 6 },
    { text: 'Capacity headroom so survivors can absorb a lost region', step: 7 },
    { text: 'Evacuating a region: fencing, promotion, DNS and lost writes', step: 8 },
    { text: 'Static stability and no global dependencies', step: 9 },
    { text: 'What a second region costs, egress included', step: 10 },
  ],
  steps: [
    {
      short: 'One region',
      chapter: 'problem',
      title: 'Everything lives in Mumbai',
      body: [
        'The invoicing app runs in one cloud region: Go API servers and a Postgres primary in Mumbai, spread across three availability zones. For firms in India it is quick.',
        'Then the company signs customers in Germany. Every round trip from Frankfurt to Mumbai costs roughly 120 ms (illustrative; it is set by distance and the speed of light in fibre). A page that makes five sequential calls, plus a TLS handshake, lands near a second at p95. No amount of Go tuning fixes physics.',
      ],
      callout: { kind: 'insight', text: 'Zones protect you from a building failing. They do not move you closer to users, and they share a region\'s control plane and network.' },
      metrics: { euP95: 950, blast: 100, rpo: 'hours (backups)', cost: 30000 },
      scene: {
        entities: {
          rA: region('A'),
          uA: tenants('A'),
          uE: tenants('E'),
          apiA: api('A', [{ text: 'serves everyone', tone: 'gray', icon: 'globe' }], { load: 0.55 }),
          dbA: db('A', [], { sub: 'all tenants' }),
        },
        links: {
          uAa: { from: 'uA', to: 'apiA' },
          uEa: { from: 'uE', to: 'apiA', label: '~120 ms RTT' },
          aA: { from: 'apiA', to: 'dbA' },
        },
        flows: [
          { route: ['uAa', 'aA'], rate: 2, back: true },
          { route: ['uEa'], kind: 'slow', rate: 1.2, speed: 0.5 },
        ],
      },
    },
    {
      short: 'Region down',
      chapter: 'problem',
      title: 'A whole region has a bad day',
      body: [
        'Region-wide incidents are rare but real: a networking change, a failed control-plane dependency, a power or cooling event that takes out more than one zone. When Mumbai goes, every tenant on every continent is down.',
        'The only fallback today is the nightly backup copied to another region. Restoring a large database and rebuilding the fleet from it takes hours, and everything written since the backup is gone.',
      ],
      callout: { kind: 'warn', text: 'Before building anything, write down the targets: **RTO** (how long you may be down) and **RPO** (how much recent data you may lose). They decide the design.' },
      changes: ['− Mumbai region unavailable', '~ All tenants down, worldwide', '~ Recovery path: restore last night\'s backup'],
      metrics: { euP95: 'down', blast: 100, rpo: 'hours (backups)', cost: 30000 },
      scene: {
        entities: {
          rA: region('A', [{ text: 'region outage', tone: 'red', icon: 'alert' }]),
          uA: tenants('A'),
          uE: tenants('E'),
          apiA: api('A', [], { state: 'down', load: 0 }),
          dbA: db('A', [], { state: 'down', sub: 'all tenants' }),
        },
        links: {
          uAa: { from: 'uA', to: 'apiA', fail: 1 },
          uEa: { from: 'uE', to: 'apiA', label: '~120 ms RTT', fail: 1 },
          aA: { from: 'apiA', to: 'dbA', style: 'off' },
        },
        flows: [
          { route: ['uAa'], kind: 'fail', rate: 1.2 },
          { route: ['uEa'], kind: 'fail', rate: 1 },
        ],
      },
    },
    {
      short: 'Warm standby',
      chapter: 'technique',
      title: 'Active-passive: a standby region',
      body: [
        'The cheapest step up is **active-passive**. Frankfurt gets an asynchronous replica of the database and a small, scaled-down fleet that serves nothing. If Mumbai dies, you promote the replica, scale up the fleet and point traffic at it.',
        'It fixes disaster recovery, not latency: German users still cross the world on every call. The data at risk shrinks from "since last night" to the replication lag, a second or two on a good day. RTO is minutes to tens of minutes, and only if the switch has been practised.',
      ],
      callout: { kind: 'tip', text: 'Watch replication lag as a first-class metric with an alert. Your real RPO is whatever the lag is at the moment the region dies, not what it usually is.' },
      changes: ['+ Frankfurt region', '+ Async replica of the database', '+ Scaled-down standby fleet', '~ RPO: hours → seconds of lag'],
      metrics: { euP95: 950, blast: 100, rpo: '~2 s lag', cost: 48000 },
      scene: {
        entities: {
          rA: region('A'),
          rE: region('E'),
          uA: tenants('A'),
          uE: tenants('E'),
          apiA: api('A', [], { load: 0.55, go: undefined }),
          apiE: api('E', [{ text: 'passive standby', tone: 'gray' }], { state: 'off', load: 0.05, go: undefined }),
          dbA: db('A', [], { sub: 'all tenants' }),
          dbE: db('E', [{ text: 'lag 2 s', tone: 'amber', icon: 'clock' }], { kind: 'replica', label: 'Frankfurt replica', sub: 'read-only copy', state: 'new' }),
        },
        links: {
          uAa: { from: 'uA', to: 'apiA' },
          uEa: { from: 'uE', to: 'apiA', label: '~120 ms RTT' },
          aA: { from: 'apiA', to: 'dbA' },
          aE: { from: 'apiE', to: 'dbE', style: 'off' },
          repl: { from: 'dbA', to: 'dbE', style: 'dashed', label: 'async replication', via: [[-11.5, 15.5]] },
        },
        flows: [
          { route: ['uAa', 'aA'], rate: 2, back: true },
          { route: ['uEa'], kind: 'slow', rate: 1.2, speed: 0.5 },
          { route: ['repl'], kind: 'write', rate: 0.8 },
        ],
      },
    },
    {
      short: 'Home region',
      chapter: 'solution',
      title: 'Give every tenant a home region',
      body: [
        'Now go **active-active** by splitting the data, not copying it: each tenant gets one **home region** where its rows live and its writes happen. Indian firms are homed in Mumbai, German firms in Frankfurt. Geo DNS sends each user to the nearest region, and both regions serve real traffic.',
        'A small **tenant directory** maps tenant id → home region. It holds no customer data, so it can be replicated to every region and read locally. When a request lands in the wrong region (an Indian firm\'s accountant working from Berlin), the API looks the tenant up and forwards the request one hop to its home. EU pages drop to about 200 ms.',
      ],
      callout: { kind: 'insight', text: 'Partitioning by tenant keeps every write single-region, so the database never has to resolve conflicts between regions. Most large SaaS products use some form of this.' },
      changes: ['+ Home region per tenant', '+ Tenant directory, copied to each region', '+ Frankfurt serves EU tenants', '~ Wrong-region requests forwarded once'],
      metrics: { euP95: 210, blast: 55, rpo: '~2 s lag', cost: 60000 },
      scene: {
        entities: world(
          { dir: [{ text: 'acme-in → Mumbai', tone: 'blue', icon: 'list' }], dbX: { sub: 'Asia tenants (home)' } },
          { api: [{ text: 'forward if not home', tone: 'violet', icon: 'split' }], dir: [{ text: 'kraft-de → Frankfurt', tone: 'blue', icon: 'list' }], dbX: { state: 'new' } },
        ),
        links: { ...wires({ repl: { style: 'off' } }), fwd: { from: 'apiE', to: 'apiA', label: 'forward' } },
        flows: [
          { route: ['uAa', 'aA'], rate: 2, back: true },
          { route: ['uEe', 'aE'], rate: 2, back: true },
          { route: ['dE'], kind: 'req', rate: 0.6, back: true },
          { route: ['uEe', 'fwd', 'aA'], kind: 'mine', rate: 0.5 },
        ],
      },
      go: {
        code: `func homeRouter(local string, dir *Directory, peers map[string]*httputil.ReverseProxy, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		tenant := tenantFromSession(r) // from the verified session, never a raw header
		home, ok := dir.Home(tenant)
		switch {
		case !ok:
			http.Error(w, "unknown tenant", http.StatusNotFound)
		case home == local:
			next.ServeHTTP(w, r)
		case r.Header.Get("X-Forwarded-Region") != "":
			// Already forwarded once: the directories disagree. Fail loudly, do not loop.
			http.Error(w, "region mismatch", http.StatusMisdirectedRequest)
		default:
			r.Header.Set("X-Forwarded-Region", local)
			peers[home].ServeHTTP(w, r) // one hop to the tenant's home region
		}
	})
}`,
        caption: 'Home-region routing as middleware. `httputil.ReverseProxy` forwards the request; the header stops two regions bouncing a request back and forth while a directory change is still spreading.',
        lesson: 'l3-middleware-pattern',
      },
    },
    {
      short: 'Residency',
      chapter: 'insight',
      title: 'Data residency: where data may live',
      body: [
        'A large German customer\'s contract says its data must stay inside the EU. Some laws and many enterprise contracts say the same for a country or bloc. This is a **legal** constraint, not a latency one, and it applies to every copy: replicas, backups, logs, analytics exports, search indexes and the support tool that shows a customer\'s invoices.',
        'So the EU tenants\' standby copy cannot live in Mumbai. It moves to a second EU region. Asia tenants in this story have no residency clause, so their standby stays in Frankfurt. The directory itself holds only ids and region names, which is why it can be global. Tag tables and pipelines with a residency class so a new export job cannot quietly ship EU rows elsewhere.',
      ],
      predict: {
        question: 'An EU tenant\'s contract says its data stays in the EU. Where may the disaster-recovery copy of its database live, and what else has to follow the same rule?',
        hint: 'Think about every place a row, a log line or a backup of that tenant ends up.',
      },
      callout: { kind: 'warn', text: 'Residency breaks quietly: a debug log with invoice payloads shipped to a central log store in another region is already a violation.' },
      changes: ['+ EU region 2 for EU standby copies', '~ Asia standby stays in Frankfurt', '+ Residency class on tables and pipelines'],
      metrics: { euP95: 210, blast: 55, rpo: '~2 s lag', cost: 68000 },
      scene: {
        entities: {
          ...world(
            { db: [{ text: 'standby → Frankfurt', tone: 'gray' }] },
            { db: [{ text: 'EU data stays in EU', tone: 'blue', icon: 'lock' }] },
          ),
          ...eu2(),
        },
        links: {
          ...wires({ repl: { label: 'Asia standby copy' } }),
          eu: { from: 'dbE', to: 'dbE2', style: 'dashed', label: 'EU standby copy' },
        },
        flows: [...homeFlows(), { route: ['eu'], kind: 'write', rate: 0.6 }],
      },
    },
    {
      short: 'Read local',
      chapter: 'technique',
      title: 'Read local, write home',
      body: [
        'Some data is read everywhere but changes rarely: currency tables, tax rates, plan limits. Replicate it read-only into every region and read it locally. For tenant data, the rule is **read local, write home**: a region may serve reads from a local replica when slightly stale is fine, but every write goes to the tenant\'s home region.',
        'The catch is **read-your-writes**. A user saves an invoice in the home region, the next page reads the local replica, and the invoice is missing for a second. Fix it by pinning that user\'s reads to the home region for a short window after a write, or by remembering the write\'s position and only reading a replica that has caught up to it.',
      ],
      callout: { kind: 'tip', text: 'Decide staleness per screen, not per system. A dashboard total may lag a few seconds; the page right after "Save" may not.' },
      changes: ['+ Read-only reference data in every region', '~ Reads served locally', '~ Writes forwarded to the home region', '+ Short read pin after a write'],
      metrics: { euP95: 170, blast: 55, rpo: '~2 s lag', cost: 68000 },
      scene: {
        entities: world(
          { db: [{ text: 'home: takes writes', tone: 'green', icon: 'check' }] },
          { api: [{ text: 'GET local · POST home', tone: 'violet', icon: 'split' }], db: [{ text: 'local replica · lag 1 s', tone: 'amber', icon: 'clock' }] },
        ),
        links: { ...wires(), fwd: { from: 'apiE', to: 'apiA', label: 'writes go home' } },
        flows: [
          { route: ['uEe', 'aE'], rate: 2, back: true },
          { route: ['uEe', 'fwd', 'aA'], kind: 'write', rate: 0.6 },
          { route: ['uAa', 'aA'], rate: 1.5, back: true },
          { route: ['repl'], kind: 'write', rate: 0.6 },
        ],
      },
      go: {
        code: `type pinKey struct{}

// WithReadPin is set by middleware from a short-lived cookie written after a save.
func WithReadPin(ctx context.Context, until time.Time) context.Context {
	return context.WithValue(ctx, pinKey{}, until)
}

type RegionClient struct {
	Local, Home string // base URLs of the nearest region and the tenant's home
	HTTP        *http.Client
}

func (c *RegionClient) base(ctx context.Context, method string) string {
	if method != http.MethodGet && method != http.MethodHead {
		return c.Home // every write goes home
	}
	if until, ok := ctx.Value(pinKey{}).(time.Time); ok && time.Now().Before(until) {
		return c.Home // just wrote: read where the write is
	}
	return c.Local // otherwise the nearest copy, possibly a second behind
}`,
        caption: 'The routing decision in one method: writes home, recent writers read home, everyone else reads locally. The caller builds the request with `http.NewRequestWithContext` on the returned base URL.',
        lesson: 'l3-context-http',
      },
    },
    {
      short: 'Global tables',
      chapter: 'tradeoff',
      title: 'Writes anywhere: multi-leader and its conflicts',
      body: [
        'Why not let every region accept writes for every record? That is **multi-leader** replication, sold as global tables by several databases. Writes are fast everywhere, but two regions can change the same row at the same moment, and replication is asynchronous, so each region learns about the other\'s write only later.',
        'Something has to pick a winner. Many systems default to **last-writer-wins** by timestamp: one edit silently disappears, and clock skew decides which. Amazon DynamoDB global tables, in their default mode, reconcile concurrent updates this way. The alternatives are data types that merge (counters, sets, CRDTs), application-level merge rules, or synchronous consensus across regions, as Google Spanner does, which costs a cross-region round trip on every write.',
      ],
      predict: {
        question: 'An accountant in Mumbai and one in Frankfurt edit invoice #42 within the same 200 ms, and the table uses last-writer-wins. What does the customer end up with?',
        hint: 'Each region accepted its write and replied "saved".',
      },
      callout: { kind: 'warn', text: 'Both users saw "saved". Last-writer-wins does not report a conflict; it loses data quietly. Use it only where losing one of two concurrent writes is acceptable.' },
      changes: ['~ Both databases accept writes', '+ Conflict on invoice #42', '~ Last-writer-wins drops one edit'],
      metrics: { euP95: 160, blast: 55, rpo: '~1 s + conflicts', cost: 72000 },
      scene: {
        entities: world(
          { db: [{ text: 'leader', tone: 'violet', icon: 'flag' }, { text: '#42: due 10 Jan', tone: 'amber' }] },
          { db: [{ text: 'leader', tone: 'violet', icon: 'flag' }, { text: '#42: total €900', tone: 'amber' }] },
        ),
        links: wires({ repl: { label: 'both ways, async' } }),
        flows: [
          { route: ['uAa', 'aA', 'repl'], kind: 'write', rate: 0.7 },
          { route: ['uEe', 'aE', 'repl'], kind: 'write', rate: 0.7 },
        ],
      },
    },
    {
      short: 'Headroom',
      chapter: 'technique',
      title: 'Active-active needs room to absorb a region',
      body: [
        'Active-active only helps if the survivors can take the extra load. With two regions, each must be able to carry both regions\' traffic, so in normal times each runs below half of what it can handle. With three regions, losing one puts half again as much load on each survivor, so each stays under about two thirds. In general: plan for N−1.',
        'Headroom is not just CPU. Database connections, rate limits from third-party APIs, cloud quotas and autoscaling speed all need room. If the plan is "autoscale when it happens", remember that a region failure is exactly when every other customer of that cloud is also scaling up.',
      ],
      predict: {
        question: 'Two regions each run at 70% of capacity. Mumbai fails and all its traffic moves to Frankfurt. What happens?',
        hint: 'Add the two loads together.',
      },
      callout: { kind: 'insight', text: 'Pre-provisioned capacity that sits idle most days is the price of a failover that works. It is a business decision, so put the number in front of the business.' },
      changes: ['~ Each region kept under ~45% load', '+ Quotas and connection limits sized for N−1', '+ Failover capacity reserved in advance'],
      metrics: { euP95: 170, blast: 55, rpo: '~2 s lag', cost: 78000 },
      scene: {
        entities: world(
          { api: [{ text: '42% · room for both', tone: 'green', icon: 'gauge' }], apiX: { load: 0.42 } },
          { api: [{ text: '40% · room for both', tone: 'green', icon: 'gauge' }], apiX: { load: 0.4 } },
        ),
        links: wires(),
        flows: homeFlows(2.2),
      },
    },
    {
      short: 'Evacuate',
      chapter: 'case',
      title: 'Case: evacuating Mumbai',
      body: [
        'At 02:10 Mumbai starts dropping a third of its packets. On-call declares an incident and runs the evacuation runbook: **fence** Mumbai so it stops accepting writes (two primaries for one tenant would be worse than downtime), promote the Asia copy in Frankfurt, flip Asia tenants\' home in the directory, and switch geo DNS to send Asia traffic to Frankfurt.',
        'DNS records have a 60-second TTL, but some resolvers and client libraries hold answers longer, so a trickle of requests keeps hitting Mumbai for a while; Mumbai\'s edge should answer with a redirect or a clear error, not half-work. Replication lag was about 2 seconds, so writes from those last seconds may exist only in Mumbai. Record them, and reconcile once Mumbai is back, rather than pretending they never happened.',
      ],
      predict: {
        question: 'Replication lag was 2 seconds when Mumbai failed. What happens to the invoices Asia tenants saved in those last 2 seconds?',
        hint: 'Where did those writes land, and where did they not reach yet?',
      },
      callout: { kind: 'tip', text: 'Practise evacuations on a calendar, on a normal weekday, with real traffic. A failover you have never run is a hope, not a plan.' },
      changes: ['− Mumbai fenced: no writes', '+ Asia copy promoted in Frankfurt', '~ Directory: Asia tenants → Frankfurt', '~ Frankfurt load 42% → 84%'],
      metrics: { euP95: 180, blast: 55, rpo: '~2 s of Asia writes', cost: 78000 },
      scene: {
        entities: world(
          { region: [{ text: 'packet loss 30%', tone: 'red', icon: 'alert' }, { text: 'fenced', tone: 'gray', icon: 'ban' }], apiX: { state: 'down', load: 0 }, dbX: { state: 'down' } },
          { api: [{ text: 'Asia + EU traffic', tone: 'amber', icon: 'users' }], apiX: { load: 0.84 }, db: [{ text: 'Asia copy promoted', tone: 'green', icon: 'check' }], dir: [{ text: 'Asia → Frankfurt', tone: 'amber', icon: 'refresh' }] },
        ),
        links: {
          ...wires({ uAa: { fail: 1, label: 'stale DNS' }, aA: { style: 'off' }, dA: { style: 'off' }, repl: { style: 'cut' } }),
          uAE: { from: 'uA', to: 'apiE', label: 'failover' },
        },
        flows: [
          { route: ['uAE', 'aE'], rate: 1.8, back: true },
          { route: ['uEe', 'aE'], rate: 2, back: true },
          { route: ['uAa'], kind: 'fail', rate: 0.4 },
        ],
      },
    },
    {
      short: 'Static stability',
      chapter: 'case',
      title: 'Case: the failover that needed Mumbai',
      body: [
        'In an earlier drill, evacuation stalled. The deploy pipeline, the feature-flag service and the scaling scripts all ran in Mumbai, so the tool you needed to move away from Mumbai was down with it. The fix is **static stability**: each region keeps working through a failure with what it already has, without making changes or calling home.',
        'Frankfurt now keeps its own copy of the directory and refreshes it in the background; if the refresh fails it keeps serving the last good copy. Its capacity is already provisioned. Control-plane tools run in more than one region, and the data plane never waits on them to serve a request. Day to day, deploy one region at a time, watch per-region dashboards and SLOs, and alert when one region diverges from the others.',
      ],
      callout: { kind: 'insight', text: 'For every dependency ask: if this were gone, could each region keep serving for an hour? Global dependencies turn two regions into one big failure domain.' },
      changes: ['+ Directory cached per region, last good copy', '+ Control plane in more than one region', '+ Deploys go region by region', '+ Per-region SLO dashboards'],
      metrics: { euP95: 170, blast: 55, rpo: '~2 s lag', cost: 80000 },
      scene: {
        entities: {
          ...world(
            { region: [{ text: 'drill: unreachable', tone: 'amber', icon: 'flag' }], apiX: { state: 'off', load: 0 } },
            { api: [{ text: 'serves on its own', tone: 'green', icon: 'shield' }], apiX: { load: 0.8 }, dir: [{ text: 'last good copy', tone: 'green', icon: 'check' }] },
          ),
          ctl: { kind: 'ci', ...at(0, -24), label: 'Deploy + config', sub: 'old: Mumbai only', state: 'down' },
        },
        links: {
          ...wires({ uAa: { style: 'off' }, aA: { style: 'off' }, dA: { style: 'off' }, repl: { style: 'cut' } }),
          uAE: { from: 'uA', to: 'apiE' },
          ctlE: { from: 'ctl', to: 'apiE', style: 'cut', label: 'not needed to serve' },
        },
        flows: [
          { route: ['uAE', 'aE'], rate: 1.6, back: true },
          { route: ['uEe', 'aE'], rate: 2, back: true },
          { route: ['dE'], kind: 'ping', rate: 0.5, bounce: true },
        ],
      },
      go: {
        code: `type Directory struct {
	mu    sync.RWMutex
	homes map[string]string // tenant → region: the last good copy
	fetch func(ctx context.Context) (map[string]string, error)
}

func (d *Directory) Refresh(ctx context.Context) {
	ctx, cancel := context.WithTimeout(ctx, 2*time.Second)
	defer cancel()
	homes, err := d.fetch(ctx)
	if err != nil || len(homes) == 0 { // an empty map is a bad push, not a fact
		slog.Warn("directory refresh failed; keeping last good copy", "err", err)
		return
	}
	d.mu.Lock()
	d.homes = homes
	d.mu.Unlock()
}

func (d *Directory) Home(tenant string) (string, bool) {
	d.mu.RLock()
	defer d.mu.RUnlock()
	region, ok := d.homes[tenant]
	return region, ok
}`,
        caption: 'Lookups read memory under an `RWMutex`; only `Refresh`, run from a ticker, talks to the network, and when it fails the old map stays so serving never waits. Export the age of the copy as a metric so a stale directory is visible before it matters.',
        lesson: 'l4-rwmutex',
      },
    },
    {
      short: 'Cost',
      chapter: 'tradeoff',
      title: 'What the second region really costs',
      body: [
        'The bill grew from about $30k to $80k a month (illustrative). Most of it is duplicated fleets and databases plus the idle headroom from the N−1 rule. The rest is **cross-region data transfer**: major clouds bill traffic between regions per GB, and replication streams, log shipping, backups and chatty service calls that cross regions all add up.',
        'Keep traffic in-region by default: a request should finish inside one region except for the single forwarding hop. Replicate only what a region needs, compress streams, and keep metrics and logs local with only aggregates shipped centrally (residency permitting). And ask honestly whether you need this at all: many products meet their targets with several zones in one region plus tested cross-region backups.',
      ],
      callout: { kind: 'tip', text: 'Put egress on the cost dashboard per service. A cross-region call inside a loop shows up as latency and as money.' },
      changes: ['~ Infra: two fleets plus headroom', '+ Cross-region transfer billed per GB', '~ In-region by default, one hop at most'],
      metrics: { euP95: 170, blast: 55, rpo: '~2 s lag', cost: 80000 },
      scene: {
        entities: world(
          { region: [{ text: 'fleet ×1 + headroom', tone: 'amber', icon: 'trend' }] },
          { region: [{ text: 'fleet ×1 + headroom', tone: 'amber', icon: 'trend' }] },
        ),
        links: { ...wires({ repl: { label: 'billed per GB' } }), fwd: { from: 'apiE', to: 'apiA', label: 'billed per GB' } },
        flows: [...homeFlows(), { route: ['fwd'], kind: 'mine', rate: 0.4 }],
      },
    },
    {
      short: 'Recap',
      chapter: 'recap',
      title: 'Recap',
      body: [
        'One region cannot be close to everyone or survive its own outage. Active-passive buys disaster recovery; active-active by **home region** buys latency too, with a directory routing each tenant to one place for writes. Residency decides where every copy may live. Read local and write home, pin reads after a write, and treat multi-leader writes with care because last-writer-wins drops data. Keep N−1 headroom, fence before you promote, accept that async replication means RPO is never zero, make each region statically stable, and practise evacuations. Then check the bill.',
        'A second region limits the damage of losing a whole region. To see how to keep failures small inside one region, and why some outages outlive their cause, read **Metastable Failures & Cells**.',
      ],
      metrics: { euP95: 170, blast: 55, rpo: '~2 s lag', cost: 80000 },
      scene: {
        entities: {
          ...world(
            { dir: [{ text: 'home: Mumbai', tone: 'blue', icon: 'list' }] },
            { dir: [{ text: 'home: Frankfurt', tone: 'blue', icon: 'list' }] },
          ),
          ...eu2(),
        },
        links: {
          ...wires({ repl: { label: 'Asia standby copy' } }),
          eu: { from: 'dbE', to: 'dbE2', style: 'dashed', label: 'EU standby copy' },
          fwd: { from: 'apiE', to: 'apiA', label: 'writes go home' },
        },
        flows: [...homeFlows(), { route: ['eu'], kind: 'write', rate: 0.5 }, { route: ['fwd'], kind: 'mine', rate: 0.4 }],
      },
    },
  ],
  lessons: ['b7-res-redundancy-failover', 'b4-repl-multi-leader-leaderless', 'b4-dist-cap-consistency', 'b7-ops-disaster-recovery', 'b4-cons-eventual-crdts', 'b7-chaos-game-days'],
  goTakeaway:
    'In Go, multi-region mostly shows up at the edges of the service. A middleware looks up the tenant\'s home region and either serves the request or forwards it once with `httputil.ReverseProxy`. Clients pick a base URL per call: writes home, reads local, with a context value or cookie pinning recent writers to home. Anything the request path depends on, like the tenant directory or feature config, is held in memory behind a `sync.RWMutex` or `atomic.Pointer` and refreshed by a background goroutine that keeps the last good copy on failure. Every cross-region call carries a `context` deadline sized for WAN latency, and region name is a label on every metric and log line.',
  thinking: {
    model: 'Every piece of state needs one home, a known distance from its users, and a plan for when that home disappears. Going multi-region is not copying everything everywhere: it is choosing, per kind of data, where writes go, where copies may legally live, and how much delay and loss a failover may cost.',
    questions: [
      'What are we insuring against: a zone, a region, or a whole provider?',
      'What RTO and RPO does the business need, for each kind of data?',
      'Where may each kind of data legally live, including backups and logs?',
      'Where do writes for this record go, and who wins if two regions write it?',
      'If this region vanished now, could the others absorb its load without changing anything?',
      'What does the failover itself depend on, and where does that run?',
    ],
    approach: [
      'Write down RTO and RPO targets and check whether several zones plus cross-region backups already meet them.',
      'Classify data: per-tenant, global reference data, and residency-restricted; give each a home and a replication rule.',
      'Route by home region with a directory every region can read locally; forward at most once.',
      'Size every region for N−1, and remove global dependencies from the request path.',
      'Write the evacuation runbook (fence, promote, flip, drain), then run it on a schedule and measure it.',
    ],
    rulesOfThumb: [
      'Partition writes by tenant or user before reaching for multi-leader replication.',
      'Async replication means RPO is the lag at the moment of failure; monitor and alert on lag.',
      'A region that must change something to survive a failure is not statically stable.',
      'Keep requests inside one region; every cross-region hop costs latency and per-GB transfer.',
      'Fence the old primary before promoting a new one; split brain is worse than downtime.',
    ],
    misconceptions: [
      { myth: 'Active-active means no data loss when a region fails.', reality: 'With asynchronous replication, writes from the last moments before the failure may exist only in the lost region. Only synchronous cross-region writes avoid that, at a WAN round trip per write.' },
      { myth: 'A second region automatically makes us more available.', reality: 'Only if failover is practised, survivors have headroom, and nothing global (DNS changes, control plane, deploy tooling) ties the regions back together.' },
      { myth: 'Data residency is about latency.', reality: 'It is a legal or contractual rule, and it covers every copy: replicas, backups, logs, exports and support tools.' },
    ],
    models: ['where-is-the-state', 'blast-radius', 'name-the-tradeoff'],
  },
  modelNote: 'A conceptual model: latencies, loads, lag and costs are illustrative, not measurements of any cloud or region pair. Real deployments also involve DNS and anycast details, database-specific failover tooling, and compliance reviews the scene leaves out.',
}
