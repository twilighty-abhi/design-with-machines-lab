import type { SceneEntity, SceneFlow, SceneLink, Story } from '../../types/story.ts'

// --- scene helpers (local to this story) -----------------------------------
// `api` and `db` start as the one shared pool and later become cell 2, so they stay put
// while cells 1 and 3 appear beside them.
const E: Record<string, SceneEntity> = {
  small: { kind: 'users', x: -6.5, y: -12.5, count: 7, label: 'Small tenants', sub: '1,999 of them' },
  big: { kind: 'users', x: 10, y: -17, count: 10, label: 'MegaRetail', sub: 'largest tenant' },
  gw: { kind: 'gateway', x: 1, y: -8, label: 'API gateway', sub: 'auth → tenant id' },
  api: { kind: 'server', x: 0, y: 0, label: 'api', sub: 'Go, shared', go: 'http.Server', load: 0.4 },
  db: { kind: 'db', x: 0, y: 11, label: 'shared Postgres', sub: 'tenant_id on every row', load: 0.4 },
  cache: { kind: 'cache', x: 6, y: 3, label: 'cache', sub: 'shared' },
  jobs: { kind: 'queue', x: -10, y: 4, label: 'export jobs', sub: 'fair share per tenant', count: 3, capacity: 8 },
  reg: { kind: 'registry', x: -15, y: -2.5, label: 'tenant → cell map' },
  api1: { kind: 'server', x: -7, y: 0, label: 'api', sub: 'cell 1', go: 'http.Server', load: 0.4 },
  db1: { kind: 'db', x: -7, y: 11, label: 'Postgres', sub: 'cell 1', load: 0.4 },
  api3: { kind: 'server', x: 7, y: 0, label: 'api', sub: 'cell 3', go: 'http.Server', load: 0.4 },
  db3: { kind: 'db', x: 7, y: 11, label: 'Postgres', sub: 'cell 3', load: 0.4 },
  api4: { kind: 'server', x: 14, y: 0, label: 'api', sub: 'cell 4: MegaRetail', go: 'http.Server', load: 0.5 },
  db4: { kind: 'db', x: 14, y: 11, label: 'Postgres', sub: 'cell 4: MegaRetail', load: 0.5 },
  z1: { kind: 'zone', x: -7, y: 5, w: 5, h: 16, label: 'cell 1' },
  z2: { kind: 'zone', x: 0, y: 5, w: 5, h: 16, label: 'cell 2' },
  z3: { kind: 'zone', x: 7, y: 5, w: 5, h: 16, label: 'cell 3' },
  z4: { kind: 'zone', x: 13.5, y: 5, w: 6, h: 16, label: 'cell 4', sub: 'dedicated' },
  us: { kind: 'region', x: 3.5, y: 3.5, w: 27, h: 19, label: 'US region' },
  eu: { kind: 'region', x: 1.5, y: 19, w: 12, h: 8, label: 'EU region' },
  kms: { kind: 'vault', x: 22, y: 1, label: 'KMS', sub: 'one key per tenant' },
  mon: { kind: 'monitor', x: -18.5, y: 12, label: 'Observability', sub: 'tenant-tagged' },
}
const ents = (ids: string[], over: Record<string, Partial<SceneEntity>> = {}) =>
  Object.fromEntries(ids.map((id) => [id, { ...E[id], ...over[id] }]))

const L: Record<string, SceneLink> = {
  sg: { from: 'small', to: 'gw' },
  bg: { from: 'big', to: 'gw' },
  ga: { from: 'gw', to: 'api' },
  ad: { from: 'api', to: 'db' },
  ac: { from: 'api', to: 'cache' },
  aj: { from: 'api', to: 'jobs', style: 'dashed' },
  g4: { from: 'gw', to: 'api4', style: 'off', via: [[14, -8]] },
  a4: { from: 'api4', to: 'db4' },
  gr: { from: 'gw', to: 'reg', style: 'dashed', label: 'lookup' },
  g1: { from: 'gw', to: 'api1' },
  g3: { from: 'gw', to: 'api3', via: [[7, -8]] },
  a1: { from: 'api1', to: 'db1' },
  a3: { from: 'api3', to: 'db3' },
  move: { from: 'db1', to: 'db4', style: 'dashed', label: 'copy + catch up', via: [[-7, 15.5], [14, 15.5]] },
  k3: { from: 'kms', to: 'db3', style: 'dashed', via: [[5, 4]] },
  k4: { from: 'kms', to: 'db4', style: 'dashed', label: 'wrap data keys', via: [[22, 11]] },
  m1: { from: 'api1', to: 'mon', style: 'dashed' },
}
const links = (ids: string[], over: Record<string, Partial<SceneLink>> = {}) =>
  Object.fromEntries(ids.map((id) => [id, { ...L[id], ...over[id] }]))

const pool = ['small', 'big', 'gw', 'api', 'db']
const poolLinks = ['sg', 'bg', 'ga', 'ad']
const pooled = (smallRate = 2.2, bigRate = 1): SceneFlow[] => [
  { route: ['sg', 'ga', 'ad'], rate: smallRate, back: true },
  { route: ['bg', 'ga', 'ad'], rate: bigRate, back: true },
]

// Cells: three shared cells behind the gateway; MegaRetail later gets cell 4.
const cells = ['small', 'big', 'gw', 'reg', 'api1', 'db1', 'api', 'db', 'api3', 'db3', 'z1', 'z2', 'z3']
const cellLinks = ['sg', 'bg', 'gr', 'g1', 'ga', 'g3', 'a1', 'ad', 'a3']
// in the busy cell steps the servers drop their Go chip so labels have room
const cellNames = { api: { sub: 'cell 2', go: undefined }, db: { label: 'Postgres', sub: 'cell 2' }, api1: { go: undefined }, api3: { go: undefined }, api4: { go: undefined } }
const cellFlows = (bigVia: 'g1' | 'g4' = 'g1'): SceneFlow[] => [
  { route: ['sg', ['g1', 'ga', 'g3']], pick: 'rr', rate: 2.4, back: true },
  { route: ['bg', bigVia], kind: 'heavy', rate: 0.8 },
  { route: ['gr'], kind: 'ping', bounce: true, rate: 0.4 },
  { route: ['a1'], rate: 0.8, back: true },
  { route: ['ad'], rate: 0.8, back: true },
  { route: ['a3'], rate: 0.8, back: true },
]
const withCell4 = ['small', 'big', 'gw', 'reg', 'api1', 'db1', 'api', 'db', 'api3', 'db3', 'api4', 'db4']
const cell4Links = ['sg', 'bg', 'gr', 'g1', 'ga', 'g3', 'g4', 'a1', 'ad', 'a3', 'a4']

export const story: Story = {
  id: 'multi-tenancy',
  part: 'engineering',
  title: 'Multi-tenant Systems',
  summary: 'Many customers on one system: isolating data, noisy neighbours, per-tenant limits and when a big customer gets its own cell.',
  minutes: 12,
  level: 'advanced',
  metrics: [
    { id: 'tenants', label: 'Tenants', unit: 'count', good: 'high' },
    { id: 'p99', label: 'p99, small tenants', unit: 'ms', good: 'low' },
    { id: 'top', label: 'Top tenant, share of its db', unit: 'pct', good: 'low' },
    { id: 'blast', label: 'Tenants hit by one db failure', unit: 'pct', good: 'low' },
  ],
  legend: ['req', 'res', { kind: 'heavy', label: 'heavy tenant work' }, { kind: 'mine', label: 'one tenant\'s request' }, { kind: 'slow', label: 'slowed request' }, 'fail', { kind: 'ping', label: 'map lookup' }, { kind: 'write', label: 'data copy' }],
  goals: [
    { text: 'Pooled, siloed and bridged tenancy models', step: 1 },
    { text: 'Tenant id in every query, with row-level security as a second wall', step: 3 },
    { text: 'Noisy neighbours, per-tenant limits and quotas', step: 5 },
    { text: 'Tenant-aware cache keys', step: 6 },
    { text: 'Cells, blast radius and moving a big tenant', step: 7 },
    { text: 'Per-tenant keys, data residency and tenant-scoped observability', step: 9 },
  ],
  steps: [
    {
      short: 'Pooled',
      chapter: 'setup',
      title: 'Two thousand customers, one system',
      body: [
        'We run an invoicing product for businesses. Each customer company is a **tenant**: 2,000 of them, from a two-person bakery to MegaRetail with thousands of users. All of them share the same Go API servers and one Postgres database. Every table has a `tenant_id` column.',
        'This **pooled** model is why the product is affordable: one deploy, one schema, one fleet to watch, and capacity shared by tenants who are busy at different times. The rest of the story is about the price of sharing.',
      ],
      callout: { kind: 'insight', text: 'Multi-tenancy trades isolation for efficiency. Every design choice in it decides how much of each you get.' },
      metrics: { tenants: 2000, p99: 180, top: 8, blast: 100 },
      scene: {
        entities: ents(pool),
        links: links(poolLinks),
        flows: pooled(),
      },
    },
    {
      short: 'Models',
      chapter: 'technique',
      title: 'Pooled, siloed or bridged',
      body: [
        '**Pooled**: tenants share everything, separated only by `tenant_id`. Cheapest and simplest to run; weakest isolation. **Siloed**: each tenant gets its own stack, its own servers and database. Strongest isolation and easy per-tenant billing, but thousands of stacks mean thousands of deploys, migrations and dashboards.',
        '**Bridged** sits between: share the stateless app tier but give some tenants their own schema or database, or pool most tenants and silo a few big or regulated ones. Most real SaaS systems end up here, and the model can differ per tier of the stack.',
      ],
      callout: { kind: 'tip', text: 'Choose per layer, not once: pooled compute with a separate database for enterprise tenants is a common and sensible mix.' },
      changes: ['+ Option: silo for one tenant', '~ Today: fully pooled'],
      metrics: { tenants: 2000, p99: 180, top: 8, blast: 100 },
      scene: {
        entities: ents([...pool, 'api4', 'db4'], {
          api: { tags: [{ text: 'pooled', tone: 'blue', icon: 'users' }] },
          api4: { state: 'ghost', sub: 'silo option', tags: [{ text: 'siloed', tone: 'violet', icon: 'lock' }] },
          db4: { state: 'ghost', sub: 'silo option' },
        }),
        links: links([...poolLinks, 'g4', 'a4'], { a4: { style: 'off' } }),
        flows: pooled(),
      },
    },
    {
      short: 'Data leak',
      chapter: 'problem',
      title: 'One missing WHERE clause',
      body: [
        'A new "export all invoices" endpoint ships on Friday. Its query filters by date range but forgets `WHERE tenant_id = $1`. On Monday a bakery owner downloads a file full of another company\'s invoices.',
        'In a pooled system this is the worst bug there is: not an outage but a breach, with legal and contractual consequences. And it came from one forgotten line that passed code review, because nothing in the system *forces* the tenant filter.',
      ],
      callout: { kind: 'warn', text: 'If isolation depends on every engineer remembering one clause in every query forever, it will fail eventually.' },
      changes: ['+ New export endpoint', '− Tenant filter forgotten', '+ Cross-tenant data leak'],
      metrics: { tenants: 2000, p99: 180, top: 8, blast: 100 },
      predict: { question: 'The code review passed. How do you make sure the next forgotten filter cannot leak data?', hint: 'Look for a second layer that does not rely on the query author.' },
      scene: {
        entities: ents(pool, {
          small: { tags: [{ text: 'sees other tenants', tone: 'red', icon: 'eye' }] },
          db: { state: 'hot', tags: [{ text: 'no tenant filter', tone: 'red', icon: 'bug' }] },
        }),
        links: links(poolLinks),
        flows: [{ route: ['sg', 'ga', 'ad'], kind: 'mine', rate: 0.7, back: true }, { route: ['bg', 'ga', 'ad'], rate: 1, back: true }],
      },
    },
    {
      short: 'Tenant walls',
      chapter: 'solution',
      title: 'The tenant travels with every query',
      body: [
        'First, the tenant id comes only from the **verified token**, never from a URL or body field the client controls. Middleware puts it in the request `context`, and every repository method reads it from there and refuses to run without it. Fail closed: no tenant, no rows.',
        'Second, the database enforces it too. Postgres **row-level security** attaches a policy to each table, roughly `USING (tenant_id = current_setting(\'app.tenant_id\')::uuid)`, and the app sets that value at the start of every transaction. If a query forgets its filter, the policy still hides other tenants\' rows. Tests then try to read across tenants on purpose and must fail.',
      ],
      callout: { kind: 'warn', text: 'Row-level security does not apply to the table owner or to superusers unless forced. Run the app as a separate, unprivileged database role.' },
      changes: ['+ Tenant from verified token only', '+ Repositories require tenant in context', '+ Row-level security policies', '+ Cross-tenant tests in CI'],
      metrics: { tenants: 2000, p99: 185, top: 8, blast: 100 },
      scene: {
        entities: ents(pool, {
          gw: { tags: [{ text: 'tenant from token', tone: 'green', icon: 'key' }] },
          api: { tags: [{ text: 'ctx: tenant 12', tone: 'blue', icon: 'id' }] },
          db: { tags: [{ text: 'RLS policy on', tone: 'green', icon: 'shield' }] },
        }),
        links: links(poolLinks),
        flows: [{ route: ['sg', 'ga', 'ad'], kind: 'mine', rate: 0.7, back: true }, { route: ['bg', 'ga', 'ad'], rate: 1, back: true }],
      },
      go: {
        code: `func (r *InvoiceRepo) List(ctx context.Context, limit int) ([]Invoice, error) {
	tid, ok := TenantFrom(ctx) // set by auth middleware from the verified token
	if !ok {
		return nil, ErrNoTenant // fail closed: no tenant, no rows
	}
	tx, err := r.db.BeginTx(ctx, &sql.TxOptions{ReadOnly: true})
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	// Second wall: row-level security policies compare each row to this setting.
	if _, err := tx.ExecContext(ctx, "SELECT set_config('app.tenant_id', $1, true)", tid); err != nil {
		return nil, err
	}
	// First wall: the query names the tenant explicitly.
	rows, err := tx.QueryContext(ctx,
		"SELECT id, number, total_cents FROM invoices WHERE tenant_id = $1 ORDER BY number DESC LIMIT $2",
		tid, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	return scanInvoices(rows)
}`,
        caption: 'The repository cannot be called without a tenant, the query filters explicitly, and `set_config(..., true)` scopes the setting to this transaction so a pooled connection never carries one tenant\'s id into the next request.',
        lesson: 'l5-repository',
      },
    },
    {
      short: 'Noisy tenant',
      chapter: 'problem',
      title: 'The noisy neighbour',
      body: [
        'Monday 9:00. MegaRetail starts a bulk import of 2 million invoices and three people in their finance team each export a year of data. Together they take 61% of the database\'s CPU. Every other tenant\'s p99 jumps from 180 ms to 2.4 seconds.',
        'Nobody did anything wrong: MegaRetail is using the product as sold. But in a shared pool, one tenant\'s busy morning becomes everyone\'s slow morning, and the small tenants have no idea why.',
      ],
      callout: { kind: 'warn', text: 'Without per-tenant limits, the largest tenant decides everyone\'s latency.' },
      changes: ['+ MegaRetail bulk import + exports', '~ Top tenant share 8% → 61%', '~ Small tenants p99 180 ms → 2.4 s'],
      metrics: { tenants: 2000, p99: 2400, top: 61, blast: 100 },
      scene: {
        entities: ents(pool, {
          big: { tags: [{ text: 'bulk import', tone: 'amber', icon: 'zap' }] },
          small: { tags: [{ text: 'p99 2.4 s', tone: 'red', icon: 'clock' }] },
          api: { load: 0.9, state: 'hot' },
          db: { load: 0.97, state: 'hot', tags: [{ text: '61%: one tenant', tone: 'red', icon: 'gauge' }] },
        }),
        links: links(poolLinks),
        flows: [
          { route: ['sg', 'ga', 'ad'], kind: 'slow', rate: 1.6, back: true, speed: 0.5 },
          { route: ['bg', 'ga', 'ad'], kind: 'heavy', rate: 2.4 },
        ],
      },
    },
    {
      short: 'Limits',
      chapter: 'solution',
      title: 'Per-tenant limits, quotas and fair queues',
      body: [
        'The gateway gives each tenant its own **rate limit**, sized by plan: a token bucket per tenant, so one tenant running out of tokens gets `429 Too Many Requests` while everyone else carries on. Expensive endpoints also get a per-tenant **concurrency cap**: at most two exports running per tenant.',
        'Bulk work moves off the request path into an export queue that serves tenants **fairly**, round robin across tenants rather than first come first served. **Quotas** cover the slow-moving resources: storage, seats, API calls per month. MegaRetail\'s import takes longer; nobody else notices it.',
      ],
      callout: { kind: 'tip', text: 'Limits are also a product feature: higher plans buy higher limits, and the limits make capacity planning possible.' },
      changes: ['+ Token bucket per tenant', '+ Max 2 exports per tenant', '+ Fair-share export queue', '~ Small tenants p99 2.4 s → 210 ms'],
      metrics: { tenants: 2000, p99: 210, top: 35, blast: 100 },
      scene: {
        entities: ents([...pool, 'jobs'], {
          gw: { tags: [{ text: 'bucket per tenant', tone: 'green', icon: 'filter' }] },
          big: { tags: [{ text: '429 above plan', tone: 'amber', icon: 'ban' }] },
          api: { load: 0.55 },
          db: { load: 0.6 },
          jobs: { state: 'new' },
        }),
        links: links([...poolLinks, 'aj'], { bg: { fail: 0.3 } }),
        flows: [
          { route: ['sg', 'ga', 'ad'], rate: 2.2, back: true },
          { route: ['bg', 'ga', 'aj'], kind: 'heavy', rate: 1.2 },
        ],
      },
      go: {
        code: `type TenantLimiter struct {
	mu   sync.Mutex
	lims map[string]*rate.Limiter
	plan func(tenantID string) (rate.Limit, int) // rate and burst for the tenant's plan
}

func (t *TenantLimiter) Allow(id string) bool {
	t.mu.Lock()
	if _, ok := t.lims[id]; !ok {
		t.lims[id] = rate.NewLimiter(t.plan(id))
	}
	l := t.lims[id]
	t.mu.Unlock()
	return l.Allow()
}

func (t *TenantLimiter) Wrap(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if id, _ := TenantFrom(r.Context()); !t.Allow(id) {
			http.Error(w, "tenant rate limit exceeded", http.StatusTooManyRequests)
			return
		}
		next.ServeHTTP(w, r)
	})
}`,
        caption: 'One `rate.Limiter` per tenant, created on first use with that tenant\'s plan. In production you would also evict idle tenants and, with many gateway instances, keep the buckets in a shared store.',
        lesson: 'b5-scale-rate-limiting',
      },
    },
    {
      short: 'Cache keys',
      chapter: 'technique',
      title: 'Put the tenant in every cache key',
      body: [
        'Invoice numbers restart at 1 for every tenant, so tenant 7 and tenant 12 both have invoice 42. A cache key of `invoice:42` would happily serve one tenant\'s invoice to the other. The rule: every key starts with the tenant, `t:12:invoice:42`, built by one helper so nobody formats keys by hand.',
        'The shared cache has its own noisy-neighbour problem: one tenant scanning its whole catalogue can evict everyone else\'s hot entries. Per-tenant key limits, or a separate cache namespace for the largest tenants, keep one tenant from flushing the rest.',
      ],
      callout: { kind: 'insight', text: 'Every shared component is a place tenants can leak into or crowd out each other: databases, caches, queues, search indexes, file buckets.' },
      changes: ['+ Cache keys prefixed t:{tenant}', '+ One key-builder helper', '+ Per-tenant cache limits'],
      metrics: { tenants: 2000, p99: 190, top: 35, blast: 100 },
      predict: { question: 'Invoice numbers restart at 1 for each tenant. What goes wrong with a cache key of "invoice:42"?' },
      scene: {
        entities: ents([...pool, 'cache'], {
          cache: { state: 'new', tags: [{ text: 't:12:invoice:42', tone: 'green', icon: 'key' }, { text: 'not invoice:42', tone: 'red', icon: 'ban' }] },
          api: { load: 0.5 },
          db: { load: 0.5 },
        }),
        links: links([...poolLinks, 'ac']),
        flows: [
          { route: ['sg', 'ga', 'ac'], kind: 'mine', rate: 1, back: true },
          { route: ['bg', 'ga', 'ad'], rate: 1, back: true },
        ],
      },
    },
    {
      short: 'Cells',
      chapter: 'technique',
      title: 'Cells: split the pool into small pools',
      body: [
        'Growth brings tenants to 2,600 and a bigger risk: one bad migration on the shared database would hit all of them. So the team splits the system into **cells**. Each cell is a complete copy of the stack (API servers and database) serving a group of tenants. A thin routing layer looks up each tenant in a **tenant → cell map** and forwards the request.',
        'Now a failure or a bad deploy hits one cell, about a third of tenants, not all. Deploys roll out cell by cell, starting with a canary cell. Each cell stays a size the team has tested, so capacity grows by adding cells rather than by making one database ever bigger.',
      ],
      callout: { kind: 'insight', text: 'A cell is a bulkhead for the whole stack: the routing layer must stay tiny and boring, because it is the one part every tenant still shares.' },
      changes: ['+ 3 cells, each a full stack', '+ Tenant → cell map at the gateway', '+ Deploys go cell by cell', '~ Blast radius 100% → 33%'],
      metrics: { tenants: 2600, p99: 170, top: 58, blast: 33 },
      predict: { question: 'A bad migration breaks the database in cell 2. Which tenants notice?', hint: 'Follow the map from tenant to cell.' },
      scene: {
        entities: ents(cells, {
          ...cellNames,
          reg: { state: 'new' },
          db: { label: 'Postgres', sub: 'cell 2', state: 'down', tags: [{ text: 'bad migration', tone: 'red', icon: 'alert' }] },
          db1: { load: 0.85, tags: [{ text: 'MegaRetail: 58%', tone: 'amber', icon: 'gauge' }] },
          api1: { state: 'new', go: undefined },
          api3: { state: 'new', go: undefined },
        }),
        links: links(cellLinks, { ga: { fail: 0.6 }, ad: { fail: 1 } }),
        flows: [
          { route: ['sg', ['g1', 'ga', 'g3']], pick: 'rr', rate: 2.4, back: true },
          { route: ['bg', 'g1', 'a1'], kind: 'heavy', rate: 0.8 },
          { route: ['gr'], kind: 'ping', bounce: true, rate: 0.4 },
          { route: ['a3'], rate: 0.8, back: true },
          { route: ['ad'], kind: 'fail', rate: 0.6 },
        ],
      },
    },
    {
      short: 'Move a whale',
      chapter: 'case',
      title: 'Case: MegaRetail gets its own cell',
      body: [
        'MegaRetail alone is 58% of cell 1\'s database, and their contract now asks for dedicated capacity. The team builds **cell 4** just for them and moves them without downtime: copy a snapshot of their rows, stream changes until the copy catches up, compare counts and checksums, pause MegaRetail\'s writes for a few seconds, flip their entry in the cell map, resume.',
        'The old rows stay read-only for a week as a rollback path, then get deleted. Because tenants always went through the map, moving one is a routine operation, not a rewrite. This is bridged tenancy in practice: pooled cells for most, a silo for the one that needs it.',
      ],
      callout: { kind: 'tip', text: 'Build the tenant → location map on day one, even with one cell. It is what makes every later move, split and silo cheap.' },
      changes: ['+ Cell 4: dedicated to MegaRetail', '+ Snapshot + change stream copy', '~ Map entry flipped: cell 1 → cell 4', '~ Top tenant share of a shared db 58% → 9%'],
      metrics: { tenants: 2600, p99: 160, top: 9, blast: 25 },
      scene: {
        entities: ents([...withCell4, 'z1', 'z2', 'z3', 'z4'], {
          ...cellNames,
          api4: { state: 'new', go: undefined },
          db4: { state: 'new', tags: [{ text: 'caught up', tone: 'green', icon: 'check' }] },
          db1: { load: 0.4, tags: [{ text: 'old rows: read-only', tone: 'gray', icon: 'lock' }] },
          reg: { tags: [{ text: 'MegaRetail → cell 4', tone: 'blue', icon: 'split' }] },
        }),
        links: links([...cell4Links, 'move'], { g4: { style: 'solid' } }),
        flows: [...cellFlows('g4'), { route: ['a4'], kind: 'heavy', rate: 0.8 }, { route: ['move'], kind: 'write', rate: 0.8 }],
      },
    },
    {
      short: 'Keys, regions',
      chapter: 'technique',
      title: 'Per-tenant keys and data residency',
      body: [
        'With **envelope encryption**, each tenant\'s data is encrypted with its own data key, and that key is itself encrypted ("wrapped") by a master key in a **KMS**. Rotating a tenant\'s key or **crypto-shredding** a departed tenant (destroy the key, and every backup copy of their data becomes unreadable) touches one key, not terabytes. Enterprise tenants can even hold the master key in their own KMS account.',
        'Some tenants must keep data in one jurisdiction. The cell map records each tenant\'s **region**, and EU tenants live in a cell in the EU region. Residency covers more than the main database: backups, logs, search indexes and support tools must stay in the region too.',
      ],
      callout: { kind: 'warn', text: 'Residency leaks through side doors: a log line with customer data shipped to a vendor in another region breaks the promise as surely as the database would.' },
      changes: ['+ Data key per tenant, wrapped by KMS', '+ Crypto-shredding on offboarding', '+ Cell 3 moved to EU region', '+ Region recorded in the cell map'],
      metrics: { tenants: 2600, p99: 160, top: 9, blast: 25 },
      scene: {
        entities: ents(['small', 'big', 'gw', 'reg', 'api1', 'db1', 'api', 'db', 'api4', 'db4', 'api3', 'db3', 'us', 'eu', 'kms'], {
          ...cellNames,
          api3: { x: -2, y: 20, sub: 'cell 3 (EU)', go: undefined },
          db3: { x: 5, y: 20, sub: 'cell 3 (EU)', tags: [{ text: 'EU tenants only', tone: 'blue', icon: 'globe' }] },
          db4: { tags: [{ text: 'own key', tone: 'violet', icon: 'key' }] },
          kms: { state: 'new' },
          reg: { tags: [{ text: 'tenant → cell, region', tone: 'blue', icon: 'globe' }] },
        }),
        links: links([...cell4Links, 'k3', 'k4'], { g4: { style: 'solid' }, g3: { via: [[-2, -8]] } }),
        flows: [...cellFlows('g4'), { route: ['a4'], kind: 'heavy', rate: 0.8 }, { route: ['k4'], kind: 'ping', bounce: true, rate: 0.4 }, { route: ['k3'], kind: 'ping', bounce: true, rate: 0.4 }],
      },
    },
    {
      short: 'Per-tenant view',
      chapter: 'technique',
      title: 'See the system tenant by tenant',
      body: [
        'Support asks "is MegaRetail slow right now?" and the on-call needs an answer in seconds. So every log line and trace carries `tenant` and `cell` attributes, added once by middleware. Big accounts get their own SLO dashboards, and per-tenant usage (requests, storage, export minutes) feeds both billing and the noisy-neighbour alerts.',
        'Metrics need care: a tenant label with thousands of values multiplies time series and cost. Label metrics with the bounded things (plan, cell, route) and keep the per-tenant detail in logs, traces and a usage table.',
      ],
      callout: { kind: 'tip', text: 'Ask of every dashboard: can I filter it to one tenant? If not, the first question in every escalation will be slow to answer.' },
      changes: ['+ tenant + cell on every log and span', '+ Per-tenant SLO dashboards', '+ Usage metering per tenant', '~ Metric labels: plan, cell, route'],
      metrics: { tenants: 2600, p99: 160, top: 9, blast: 25 },
      scene: {
        entities: ents([...withCell4, 'mon'], {
          ...cellNames,
          mon: { state: 'new', tags: [{ text: 'filter: tenant', tone: 'blue', icon: 'filter' }, { text: 'labels: plan, cell', tone: 'green', icon: 'activity' }] },
        }),
        links: links([...cell4Links, 'm1'], { g4: { style: 'solid' } }),
        flows: [...cellFlows('g4'), { route: ['a4'], kind: 'heavy', rate: 0.8 }, { route: ['m1'], kind: 'write', rate: 0.8 }],
      },
      go: {
        code: `type loggerKey struct{}

func withTenantLogger(base *slog.Logger, cells CellMap, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		tid, _ := TenantFrom(r.Context())
		log := base.With("tenant", tid, "cell", cells.Of(tid))
		ctx := context.WithValue(r.Context(), loggerKey{}, log)
		next.ServeHTTP(w, r.WithContext(ctx))
	})
}

// Metrics get bounded labels: the plan and route, not the tenant id.
func observe(h *prometheus.HistogramVec, plan, route string, d time.Duration) {
	h.WithLabelValues(plan, route).Observe(d.Seconds())
}`,
        caption: 'One middleware stamps every log line in the request with tenant and cell. Metrics stay cheap by labelling only bounded values; per-tenant questions are answered from logs, traces and usage records.',
        lesson: 'l3-slog-advanced',
      },
    },
    {
      short: 'Recap',
      chapter: 'recap',
      title: 'Recap',
      body: [
        'Pool tenants for efficiency and wall them off in proportion to risk. Derive the tenant from the verified identity, carry it in the context, filter every query and back it with row-level security. Give every shared resource a per-tenant limit, put the tenant in every cache key, and split the system into cells behind a tenant → cell map so one failure hits a fraction of tenants and a big tenant can move to its own cell. Add per-tenant keys, residency by region and tenant-scoped logs and traces.',
        'Cells are sharding applied to the whole stack. To go deeper on splitting data by key, read the **Sharding** story.',
      ],
      metrics: { tenants: 2600, p99: 160, top: 9, blast: 25 },
      scene: {
        entities: ents([...withCell4, 'z1', 'z2', 'z3', 'z4'], cellNames),
        links: links(cell4Links, { g4: { style: 'solid' } }),
        flows: [...cellFlows('g4'), { route: ['a4'], kind: 'heavy', rate: 0.8 }],
      },
    },
  ],
  lessons: ['l5-repository', 'b7-sec-authz-models', 'b5-scale-rate-limiting', 'b5-part-partition-keys', 'b7-res-bulkheads-degradation', 'l7-security-crypto'],
  goTakeaway:
    'In Go, the tenant is a value that rides in `context.Context` from the authentication middleware to every repository, cache helper, limiter and log line. Make the accessor return `(id, ok)` and fail closed when it is missing, set the Postgres row-level security setting at the start of each transaction, and build cache keys and log attributes through one helper each. A `map[string]*rate.Limiter` behind a `sync.Mutex` gives per-tenant limits, and a small tenant → cell lookup in the gateway turns cells and tenant moves into configuration rather than code.',
  modelNote: 'A conceptual model: tenant counts, shares and latencies are illustrative, one server and one database stand for each cell\'s fleet, and a real tenant move involves more verification and tooling than shown.',
  thinking: {
    model:
      'Treat the tenant as a boundary that every layer must carry: identity, query, cache key, limit, log line and encryption key. Pool tenants for cost, and wall them off with limits, cells and silos in proportion to how much one tenant could hurt the others.',
    questions: [
      'Where does the tenant id come from, and can a client forge it?',
      'Which layer would leak data if it forgot the tenant, and what second layer would catch it?',
      'Which shared resource (CPU, connections, cache, queue) could one tenant use up?',
      'If this component fails or a deploy goes wrong, what fraction of tenants is hit?',
      'Which tenants have contract needs: dedicated capacity, their own keys, data in one region?',
      'How would we move one tenant somewhere else without downtime?',
    ],
    approach: [
      'Start pooled, with a tenant id on every row and a tenant → location map from day one.',
      'Enforce isolation in at least two layers: application filters and a database policy, plus tests that try to cross tenants.',
      'List every shared resource and give each a per-tenant limit or a fair queue.',
      'Split into cells when blast radius or size demands it; deploy cell by cell.',
      'Silo the few tenants that need it (size, compliance, keys) and keep everyone else pooled.',
      'Make logs, traces, usage and dashboards filterable by tenant.',
    ],
    rulesOfThumb: [
      'Derive the tenant from the authenticated identity, never from a URL or body field the client controls.',
      'Every shared resource needs a per-tenant limit, or the largest tenant eventually sets everyone\'s latency.',
      'Every key in a shared store (cache, queue, bucket, index) starts with the tenant id.',
      'Keep tenant ids out of metric labels when there are thousands of tenants; use plan or cell, and put the tenant in logs and traces.',
    ],
    misconceptions: [
      { myth: 'Giving every tenant its own stack is the safe default.', reality: 'Thousands of stacks multiply cost, deploy time and on-call load. Most SaaS systems pool most tenants and silo only the few that need it.' },
      { myth: 'With row-level security the application can skip tenant filters.', reality: 'Row-level security is a safety net. Keep explicit filters, which also let the planner use tenant-prefixed indexes, and test that both layers hold.' },
    ],
    models: ['blast-radius', 'think-like-an-attacker', 'invariants-first'],
  },
}
