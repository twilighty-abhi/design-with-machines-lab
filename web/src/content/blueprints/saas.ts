import type { Blueprint } from '../../types/blueprint.ts'
import type { EntityKind, SceneEntity } from '../../types/story.ts'

// Positions, one per part, so a part keeps its place (and glides) from stage to stage. Written in
// screen space (sx to the right, sy down the screen) and turned into board coordinates below,
// with sx squeezed a little so the widest stages still fit.
// Requests run left to right: users, the front door, app servers, routing, then data.
const S = {
  users: [-24, 0],
  cdn: [-12, -16],
  files: [0, -25],
  lb: [-12, 1],
  app: [0, -8],
  app2: [0, 10],
  cache: [12, -21],
  router: [12, 1],
  queue: [12, 22],
  workers: [12, 38],
  db: [24, -8],
  shard2: [24, 8],
  shard3: [24, 24],
  standby: [24, -24],
  replica: [36, -2],
  stream: [36, 14],
  search: [36, 30],
  warehouse: [48, 14],
} satisfies Record<string, [number, number]>
const P = Object.fromEntries(Object.entries(S).map(([k, [sx, sy]]) => [k, [(0.9 * sx - sy) / 2, (0.9 * sx + sy) / 2]])) as Record<keyof typeof S, [number, number]>

const at = (id: keyof typeof S, kind: EntityKind, label: string, extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind,
  x: P[id][0],
  y: P[id][1],
  label,
  ...extra,
})

export const blueprint: Blueprint = {
  id: 'saas',
  title: 'A multi-tenant SaaS app',
  blurb: 'Companies sign up and their teams work inside one shared app. It grows from one server to tenants spread across shards and regions.',
  example: 'Think of a project tracker, a CRM or an invoicing tool that whole companies sign up for.',
  traits: ['Every row belongs to a tenant', 'Busy in office hours', 'Mostly reads, writes must never mix tenants'],
  assumes:
    'All numbers are rough, order-of-magnitude guides, not measurements. A tenant (a customer company) has about 10 seats on average. About 30% of seats are active on a working day, and an active user makes about 200 requests a day, packed into roughly 8 office hours; the busiest hour runs about 3× the average. Data grows by tens of megabytes per tenant per year, plus files. The monthly bill is a public-cloud list-price ballpark for servers, managed databases, storage and bandwidth; it leaves out salaries and third-party tools.',
  legend: ['req', 'res', { kind: 'write', label: 'write or copy' }, { kind: 'msg', label: 'job or event' }],
  gauges: [
    { key: 'users', label: 'Users' },
    { key: 'peak', label: 'Peak traffic' },
    { key: 'data', label: 'Data' },
    { key: 'servers', label: 'App servers' },
    { key: 'bill', label: 'Monthly bill' },
  ],
  parts: {
    users: {
      name: 'Users',
      what: 'People from many customer companies, each signed in to their own **tenant**. They arrive in office hours, so traffic follows the working day of the time zones you sell to.',
      see: { story: 'request-journey', step: 0 },
    },
    app: {
      name: 'App server',
      what: 'The Go binary that serves the API and pages. Every request carries a tenant id from the session, and every query is filtered by it.',
      go: 'A `net/http` service with handlers per resource (`/projects`, `/invoices`), auth middleware that puts the tenant on the `context.Context`, and `database/sql` with pgx.',
      see: { story: 'authorization', step: 1 },
    },
    app2: {
      name: 'More app servers',
      what: 'Identical copies of the app. They only work as copies because no request depends on memory in one particular process.',
      go: 'The same container image, started N times; sessions live in a signed cookie or a shared store, never in a Go map.',
      see: { story: 'stateless-services', step: 4 },
    },
    db: {
      name: 'Main database',
      what: 'One Postgres holding every tenant, with a `tenant_id` column on every table and in every index. Later it becomes the first shard.',
      go: '`database/sql` with the pgx driver, a pool sized to the database (`SetMaxOpenConns`), and a repository layer that takes the tenant from the context.',
      see: { story: 'replication', step: 0 },
    },
    files: {
      name: 'Object storage',
      what: 'A bucket for backups, uploads and generated exports. Files stay out of the database and off the app server disk.',
      go: 'The app signs short-lived upload and download URLs with the cloud SDK; the browser moves the bytes, not the Go process.',
      see: { story: 'files-media', step: 1 },
    },
    cdn: {
      name: 'CDN',
      what: 'Serves the JavaScript, CSS and images from edges near users, and fronts public file downloads.',
      go: 'The Go build fingerprints asset names (`app.3f9c.js`) so they can be cached for a year; handlers set `Cache-Control` per route.',
      see: { story: 'content-delivery', step: 2 },
    },
    lb: {
      name: 'Load balancer',
      what: 'One public address that spreads requests over the app servers and stops sending to one that fails its health check. Later it also enforces per-tenant limits.',
      go: 'A managed cloud balancer pointed at each server\'s `/healthz` and `/readyz` handlers.',
      see: { story: 'load-balancing', step: 5 },
    },
    standby: {
      name: 'Standby database',
      what: 'A copy of the main database in another zone, kept up to date continuously. If the primary dies, it is promoted in about a minute.',
      go: 'Nothing in the code: the app connects through one DNS name that moves to the new primary, so keep pool connection lifetimes short (`SetConnMaxLifetime`).',
      see: { story: 'redundancy-failover', step: 3 },
    },
    cache: {
      name: 'Cache',
      what: 'Holds hot, shared reads (a tenant\'s settings, plan, permissions, dashboard counts) so most requests skip the database. Every key starts with the tenant id.',
      go: 'Redis via a client such as go-redis, behind a small interface; keys look like `t:42:settings`, with a TTL on every key.',
      see: { story: 'caching', step: 1 },
    },
    queue: {
      name: 'Job queue',
      what: 'Holds slow work the user should not wait for: emails, PDF invoices, imports, exports, webhooks to the customer\'s systems.',
      go: 'Often a `jobs` table in Postgres read with `FOR UPDATE SKIP LOCKED` at first; a broker (SQS, RabbitMQ, NATS) when volume grows.',
      see: { story: 'message-queues', step: 1 },
    },
    workers: {
      name: 'Workers',
      what: 'Processes that take jobs from the queue, retry them with backoff and park the ones that keep failing. One noisy tenant must not starve the rest, so jobs are rate-limited per tenant.',
      go: 'A separate `cmd/worker` binary: a fixed pool of goroutines reading jobs, each job run with a `context.WithTimeout`.',
      see: { story: 'message-queues', step: 5 },
    },
    replica: {
      name: 'Read replica',
      what: 'A read-only copy that takes heavy reads: reports, long lists, search-like filters. It can lag by a second or so, so a user who just saved something reads from the primary.',
      go: 'A second `*sql.DB` for reads; the repository chooses it only for queries that can tolerate stale data.',
      see: { story: 'replication', step: 4 },
    },
    search: {
      name: 'Search index',
      what: 'Full-text search and filters across a tenant\'s records, kept in sync from the change stream. Every document carries its tenant id and every query filters on it.',
      go: 'An OpenSearch or Elasticsearch client behind a `Searcher` interface; a consumer upserts documents as change events arrive.',
      see: { story: 'search-at-scale', step: 5 },
    },
    stream: {
      name: 'Change stream',
      what: 'An ordered log of every change (row inserted, updated, deleted). Search, the warehouse and customer webhooks read it, so the main database serves them nothing.',
      go: 'An outbox table relayed to Kafka or NATS JetStream, or change data capture reading the Postgres WAL; consumers are Go services with their own offsets.',
      see: { story: 'pubsub-events', step: 7 },
    },
    warehouse: {
      name: 'Warehouse',
      what: 'A column store for analytics and in-app reports over months of data. Heavy aggregations run here, not on the database serving clicks.',
      go: 'Loaded from the stream in batches; the app reads report results through a small Go API, never with ad-hoc queries from handlers.',
      see: { story: 'batch-stream', step: 1 },
    },
    router: {
      name: 'Tenant router',
      what: 'Knows which shard (and later which region) holds each tenant. Every request looks it up first; the answer changes only when a tenant is moved.',
      go: 'Usually a library inside the app: a `tenant_id → shard` table cached in memory with a short TTL. Some teams run a proxy layer instead, such as Vitess.',
      see: { story: 'sharding', step: 9 },
    },
    shard2: {
      name: 'More shards',
      what: 'Each shard is a full Postgres (with its own standby and replica) holding a set of whole tenants. A tenant never spans shards, so its joins and transactions stay local.',
      go: 'One `*sql.DB` pool per shard, opened at start-up from config; schema migrations run against every shard in turn.',
      see: { story: 'sharding', step: 1 },
    },
    shard3: {
      name: 'Big-tenant shard',
      what: 'The few huge customers get a shard of their own, so their imports and reports cannot slow everyone else, and their contracts can promise more.',
      go: 'The same code and schema; only the directory entry differs. Moving a tenant is a copy, a short write freeze, then a directory flip.',
      see: { story: 'multi-tenancy', step: 8 },
    },
    edge: {
      name: 'Global edge',
      what: 'Takes every request first, asks the tenant directory which region (cell) owns that tenant and forwards it there.',
      go: 'A thin Go reverse proxy (`httputil.ReverseProxy`) or the CDN\'s edge rules, routing on the tenant subdomain such as `acme.example.com`.',
      see: { story: 'redundancy-failover', step: 9 },
    },
    eulb: {
      name: 'EU cell balancer',
      what: 'The front door of the EU cell: the same stack as the home region, deployed again, for tenants whose data must stay in the EU.',
      go: 'The same infrastructure code applied with a different region variable.',
      see: { story: 'redundancy-failover', step: 9 },
    },
    euapp: {
      name: 'EU app servers',
      what: 'The same Go binary as everywhere else, configured for the EU cell. Cells share code, never data.',
      go: 'Region comes from configuration (`CELL=eu-1`); nothing in the handlers knows which cell it runs in.',
    },
    eudb: {
      name: 'EU shards',
      what: 'The databases of EU tenants. Their rows, backups and replicas never leave the region, which is often a legal promise, not just a speed choice.',
      go: 'Ordinary pools from the cell\'s own config; cross-cell queries are not possible by design.',
      see: { story: 'multi-region', step: 4 },
    },
    ci: {
      name: 'Deploy pipeline',
      what: 'Builds one image and rolls it out cell by cell: a small cell first, then the rest, stopping on errors. A bad release hurts one cell, not every customer.',
      go: 'CI runs `go test -race ./...`, builds one image per commit and promotes the same image through every cell.',
      see: { story: 'cicd-deployments', step: 6 },
    },
  },
  stages: [
    {
      title: 'Everything on one box',
      scale: 'up to ~1k users (~100 tenants)',
      body: [
        'One virtual machine runs the Go app and Postgres side by side. That is not a hack: one modest server handles a few hundred requests a second, and you need a few.',
        'Two habits matter from day one. Every table has a `tenant_id` and every query filters on it, enforced in one place (the repository), not remembered in every handler. And the database is dumped to a bucket every night, with a restore tried at least once.',
        'Not yet: microservices, Kubernetes, a cache. Each would add moving parts before any signal asks for them.',
      ],
      changes: ['+ One VM: Go app and Postgres', '+ `tenant_id` on every table and query', '+ Nightly backup to a bucket'],
      watch: ['CPU or memory above ~70% in the busiest hour', 'A deploy or reboot takes the whole product down', 'Users upload files that fill the disk'],
      values: { users: ['1k', 'none'], peak: ['10 req/s', 'none'], data: ['5 GB', 'none'], servers: ['1', 'none'], bill: ['~$50', 'good'] },
      scene: {
        entities: {
          users: at('users', 'users', 'First tenants', { count: 3, sub: '~100 companies' }),
          box: { kind: 'zone', x: 6.2, y: -2.3, w: 11, h: 12, label: 'one VM' },
          app: at('app', 'server', 'App server', { sub: 'Go: API + pages', go: 'http.Server', load: 0.25 }),
          // on the same VM for now: it moves to its own place when it becomes a managed database
          db: { ...at('db', 'db', 'Postgres', { sub: 'same machine', load: 0.2 }), x: 9.4, y: 1.4 },
          files: at('files', 'storage', 'Backup bucket', { sub: 'nightly dump' }),
        },
        links: {
          ua: { from: 'users', to: 'app' },
          ad: { from: 'app', to: 'db' },
          bk: { from: 'db', to: 'files', style: 'dashed', label: 'nightly' },
        },
        flows: [
          { route: ['ua', 'ad'], rate: 2, back: true },
          { route: ['bk'], rate: 0.3, kind: 'write', speed: 0.6 },
        ],
      },
      go: {
        code: `type ProjectRepo struct{ db *sql.DB }

// List never takes a tenant id from the caller: it comes from the session,
// which auth middleware put on the context. A forgotten filter cannot happen.
func (r *ProjectRepo) List(ctx context.Context) ([]Project, error) {
	tenant, ok := TenantFrom(ctx)
	if !ok {
		return nil, errors.New("no tenant on context")
	}
	rows, err := r.db.QueryContext(ctx,
		"SELECT id, name FROM projects WHERE tenant_id = $1 ORDER BY id LIMIT 100", tenant)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Project
	for rows.Next() {
		var p Project
		if err := rows.Scan(&p.ID, &p.Name); err != nil {
			return nil, err
		}
		out = append(out, p)
	}
	return out, rows.Err()
}`,
        caption: 'A tenant-scoped repository: handlers cannot pass the wrong tenant because they never pass one. Postgres row-level security can back this up as a second wall.',
        lesson: 'l5-repository',
      },
    },
    {
      title: 'Move the state off the box',
      scale: 'up to ~10k users (~1k tenants)',
      trigger: 'A disk filled with uploads one night, and every deploy meant a minute of downtime because the database lived on the app machine.',
      body: [
        'Move what must survive into services built to keep it: a **managed Postgres** (automatic backups, point-in-time restore, one-click standby) and an **object storage** bucket for files. Static assets go behind a **CDN**.',
        'The app server now holds nothing you would miss. You can replace it, resize it or run two of it without moving data, which is exactly what the next stage needs.',
      ],
      changes: ['~ Postgres moves to a managed service', '+ Object storage for uploads and exports', '+ CDN for assets and public files', '− Backups you script yourself'],
      watch: ['One app server is a single point of failure', 'p95 latency rises in the Monday-morning peak', 'Deploys still drop requests'],
      values: { users: ['10k', 'none'], peak: ['80 req/s', 'none'], data: ['50 GB + files', 'none'], servers: ['1', 'none'], bill: ['~$300', 'none'] },
      scene: {
        entities: {
          users: at('users', 'users', 'Users', { count: 5, sub: '~1k tenants' }),
          cdn: at('cdn', 'cdn', 'CDN', { sub: 'assets, files', state: 'new' }),
          app: at('app', 'server', 'App server', { sub: 'stateless now', go: 'http.Server', load: 0.45 }),
          db: at('db', 'db', 'Postgres', { sub: 'managed', load: 0.3, tags: [{ text: 'PITR backups', icon: 'check', tone: 'green' }] }),
          files: at('files', 'storage', 'Object storage', { sub: 'uploads + exports', state: 'new' }),
        },
        links: {
          uc: { from: 'users', to: 'cdn' },
          cf: { from: 'cdn', to: 'files' },
          ua: { from: 'users', to: 'app' },
          ad: { from: 'app', to: 'db' },
          af: { from: 'app', to: 'files', style: 'dashed', label: 'signed URLs' },
        },
        flows: [
          { route: ['uc', 'cf'], rate: 1.5, back: true },
          { route: ['ua', 'ad'], rate: 3, back: true },
          { route: ['af'], rate: 0.5, kind: 'write' },
        ],
      },
    },
    {
      title: 'Two servers and a standby',
      scale: 'up to ~50k users',
      trigger: 'The one app server crashed during a customer demo, and the bigger machine you resized to still ran hot every Monday morning.',
      body: [
        'Put a **load balancer** in front and run at least two app servers in different zones. Health checks take a sick server out; rolling deploys replace servers one at a time, so releases stop dropping requests.',
        'Turn on the managed database\'s **standby** in a second zone. The database is now the only thing that cannot simply be copied, so it is the thing to protect.',
        'Not yet: autoscaling. Two or three fixed servers with headroom are cheaper to reason about until traffic swings by more than you can predict.',
      ],
      changes: ['+ Load balancer with health checks', '+ Second app server in another zone', '+ Standby database in another zone', '~ Rolling deploys, no downtime'],
      watch: ['Database CPU above ~60% while app servers idle', 'The same few queries dominate the slow-query log', 'Users wait seconds for exports and emails'],
      values: { users: ['50k', 'none'], peak: ['400 req/s', 'none'], data: ['250 GB', 'none'], servers: ['2–3', 'good'], bill: ['~$1.5k', 'none'] },
      scene: {
        entities: {
          users: at('users', 'users', 'Users', { count: 7 }),
          cdn: at('cdn', 'cdn', 'CDN', { sub: 'assets, files' }),
          files: at('files', 'storage', 'Object storage'),
          lb: at('lb', 'lb', 'Load balancer', { sub: 'health checks', state: 'new' }),
          app: at('app', 'server', 'App server A', { sub: 'zone A', go: 'http.Server', load: 0.4 }),
          app2: at('app2', 'server', 'App server B', { sub: 'zone B', go: 'http.Server', load: 0.4, state: 'new' }),
          db: at('db', 'db', 'Postgres primary', { sub: 'zone A', load: 0.5 }),
          standby: at('standby', 'replica', 'Standby', { sub: 'zone B, sync copy', state: 'new' }),
        },
        links: {
          uc: { from: 'users', to: 'cdn' },
          cf: { from: 'cdn', to: 'files' },
          ul: { from: 'users', to: 'lb' },
          la: { from: 'lb', to: 'app' },
          lb2: { from: 'lb', to: 'app2' },
          ad: { from: 'app', to: 'db' },
          bd: { from: 'app2', to: 'db' },
          rep: { from: 'db', to: 'standby', style: 'dashed', label: 'replication' },
        },
        flows: [
          { route: ['uc', 'cf'], rate: 1.2, back: true },
          { route: ['ul', ['la', 'lb2']], pick: 'rr', rate: 4, back: true },
          { route: ['ad'], rate: 2, back: true },
          { route: ['bd'], rate: 2, back: true },
          { route: ['rep'], rate: 1, kind: 'write' },
        ],
      },
    },
    {
      title: 'Keep the load off the database',
      scale: 'up to ~250k users',
      trigger: 'The database became the bottleneck: the same settings and permission reads all day, reports scanning months of rows, and one tenant\'s bulk import slowing everyone.',
      body: [
        'Take each kind of load off the primary separately. A **cache** answers the hot shared reads. A **job queue** and **workers** take slow work out of the request. A **read replica** takes reports and long lists, accepting a second of lag.',
        'Multi-tenancy adds its own risk here: the **noisy neighbour**. Limits per tenant at the front door, per-tenant fairness in the job queue and statement timeouts in the database keep one customer from using everyone\'s capacity.',
        'Not yet: sharding. One primary with these helpers carries far more than most SaaS products ever reach.',
      ],
      changes: ['+ Cache for hot per-tenant reads', '+ Job queue and workers', '+ Read replica for reports', '+ Rate limits per tenant', '~ Statement timeouts on every query'],
      watch: ['Write volume (not reads) now drives database CPU', 'Customers ask for search across all their records', 'Report queries need days of data and still time out on the replica'],
      values: { users: ['250k', 'none'], peak: ['2k req/s', 'none'], data: ['1 TB', 'none'], servers: ['6', 'none'], bill: ['~$6k', 'none'] },
      scene: {
        entities: {
          users: at('users', 'users', 'Users', { count: 9 }),
          cdn: at('cdn', 'cdn', 'CDN'),
          files: at('files', 'storage', 'Object storage'),
          lb: at('lb', 'lb', 'Load balancer', { tags: [{ text: 'limit per tenant', icon: 'gauge', tone: 'blue' }] }),
          app: at('app', 'server', 'App servers', { sub: 'pool A', go: 'http.Server', load: 0.5 }),
          app2: at('app2', 'server', 'App servers', { sub: 'pool B', go: 'http.Server', load: 0.5 }),
          cache: at('cache', 'cache', 'Cache', { sub: 't:{id}:… keys', state: 'new', tags: [{ text: 'hit 92%', icon: 'zap', tone: 'green' }] }),
          db: at('db', 'db', 'Postgres primary', { load: 0.45 }),
          standby: at('standby', 'replica', 'Standby', { sub: 'zone B' }),
          replica: at('replica', 'replica', 'Read replica', { sub: 'reports, lists', state: 'new', tags: [{ text: 'lag ~1 s', icon: 'clock', tone: 'amber' }] }),
          queue: at('queue', 'queue', 'Job queue', { count: 4, capacity: 8, state: 'new' }),
          workers: at('workers', 'worker', 'Workers', { sub: 'emails, PDFs, imports', go: 'cmd/worker', state: 'new', load: 0.5 }),
        },
        links: {
          uc: { from: 'users', to: 'cdn' },
          cf: { from: 'cdn', to: 'files' },
          ul: { from: 'users', to: 'lb' },
          la: { from: 'lb', to: 'app' },
          lb2: { from: 'lb', to: 'app2' },
          ac: { from: 'app', to: 'cache' },
          ad: { from: 'app', to: 'db' },
          br: { from: 'app2', to: 'replica', label: 'reports' },
          aq: { from: 'app2', to: 'queue', label: 'jobs' },
          qw: { from: 'queue', to: 'workers' },
          rep: { from: 'db', to: 'standby', style: 'dashed' },
          rr: { from: 'db', to: 'replica', style: 'dashed' },
        },
        flows: [
          { route: ['uc', 'cf'], rate: 1, back: true },
          { route: ['ul', ['la', 'lb2']], pick: 'rr', rate: 5, back: true },
          { route: ['ac'], rate: 3, back: true },
          { route: ['ad'], rate: 1, kind: 'write' },
          { route: ['br'], rate: 1.2, back: true },
          { route: ['aq', 'qw'], rate: 1, kind: 'msg' },
          { route: ['rep'], rate: 0.8, kind: 'write' },
          { route: ['rr'], rate: 0.8, kind: 'write' },
        ],
      },
      go: {
        code: `type TenantLimits struct {
	mu sync.Mutex
	m  map[int64]*rate.Limiter // evict idle tenants in production
}

func (t *TenantLimits) get(tenant int64) *rate.Limiter {
	t.mu.Lock()
	defer t.mu.Unlock()
	if t.m[tenant] == nil {
		t.m[tenant] = rate.NewLimiter(50, 100) // per plan in practice: 50 req/s, bursts of 100
	}
	return t.m[tenant]
}

func (t *TenantLimits) Wrap(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		tenant, _ := TenantFrom(r.Context())
		if !t.get(tenant).Allow() {
			w.Header().Set("Retry-After", "1")
			http.Error(w, "rate limit for your workspace", http.StatusTooManyRequests)
			return
		}
		next.ServeHTTP(w, r)
	})
}`,
        caption: 'A per-tenant token bucket using `golang.org/x/time/rate`. Each server enforces its own share; when the limit must be exact across the fleet, keep the counters in a shared store instead.',
        lesson: 'b5-scale-rate-limiting',
      },
    },
    {
      title: 'A store for each kind of work',
      scale: 'up to ~1M users',
      trigger: 'Customers wanted search across everything and dashboards over a year of data. Doing both in Postgres meant `LIKE` scans and reports that timed out even on the replica.',
      body: [
        'Publish every change to a **change stream** (an outbox table relayed to a log, or change data capture from the WAL). Then let specialists read it: a **search index** for full-text queries, a **warehouse** for analytics and in-app reports, and outgoing webhooks for customers\' own systems.',
        'The main database goes back to doing one thing well: transactions for clicks. Search and reports may be seconds behind, so the UI says "updated a moment ago" instead of pretending they are instant.',
      ],
      changes: ['+ Change stream from the database', '+ Search index fed by the stream', '+ Warehouse for analytics and reports', '− Reports on the read replica', '~ Primary serves only transactions'],
      watch: ['The primary\'s write rate nears what one machine can sustain', 'Vacuum, index builds and migrations on one huge database take hours', 'A few giant tenants dominate load and support tickets'],
      values: { users: ['1M', 'none'], peak: ['8k req/s', 'none'], data: ['5 TB', 'none'], servers: ['15', 'none'], bill: ['~$25k', 'none'] },
      scene: {
        entities: {
          users: at('users', 'users', 'Users', { count: 10 }),
          cdn: at('cdn', 'cdn', 'CDN'),
          files: at('files', 'storage', 'Object storage'),
          lb: at('lb', 'lb', 'Load balancer', { tags: [{ text: 'limit per tenant', icon: 'gauge', tone: 'blue' }] }),
          app: at('app', 'server', 'App servers', { sub: 'pool A', go: 'http.Server', load: 0.5 }),
          app2: at('app2', 'server', 'App servers', { sub: 'pool B', go: 'http.Server', load: 0.5 }),
          cache: at('cache', 'cache', 'Cache'),
          db: at('db', 'db', 'Postgres primary', { load: 0.55, tags: [{ text: '+ standby', icon: 'shield', tone: 'gray' }] }),
          replica: at('replica', 'replica', 'Read replica', { sub: 'long lists' }),
          queue: at('queue', 'queue', 'Job queue', { count: 3, capacity: 8 }),
          workers: at('workers', 'worker', 'Workers', { go: 'cmd/worker', load: 0.4 }),
          search: at('search', 'search', 'Search index', { sub: 'per-tenant filter', state: 'new' }),
          stream: at('stream', 'stream', 'Change stream', { sub: 'outbox / CDC', state: 'new' }),
          warehouse: at('warehouse', 'db', 'Warehouse', { sub: 'column store', state: 'new' }),
        },
        links: {
          uc: { from: 'users', to: 'cdn' },
          cf: { from: 'cdn', to: 'files' },
          ul: { from: 'users', to: 'lb' },
          la: { from: 'lb', to: 'app' },
          lb2: { from: 'lb', to: 'app2' },
          ac: { from: 'app', to: 'cache' },
          ad: { from: 'app', to: 'db' },
          as: { from: 'app', to: 'search', label: 'find' },
          br: { from: 'app2', to: 'replica' },
          aq: { from: 'app2', to: 'queue' },
          qw: { from: 'queue', to: 'workers' },
          ch: { from: 'db', to: 'stream', label: 'changes' },
          si: { from: 'stream', to: 'search' },
          sw: { from: 'stream', to: 'warehouse' },
        },
        flows: [
          { route: ['uc', 'cf'], rate: 1, back: true },
          { route: ['ul', ['la', 'lb2']], pick: 'rr', rate: 5, back: true },
          { route: ['ac'], rate: 2.5, back: true },
          { route: ['ad'], rate: 1.2, kind: 'write' },
          { route: ['as'], rate: 1, back: true },
          { route: ['br'], rate: 1, back: true },
          { route: ['aq', 'qw'], rate: 0.8, kind: 'msg' },
          { route: ['ch', ['si', 'sw']], pick: 'rr', rate: 1.6, kind: 'msg' },
        ],
      },
    },
    {
      title: 'Split by tenant',
      scale: 'up to ~5M users',
      trigger: 'Writes outgrew the biggest database machine you could buy, and every schema migration on the multi-terabyte primary was a weekend project.',
      body: [
        'Shard by **tenant**. A tenant\'s rows all live on one shard, so every query, join and transaction for that customer stays on one database, exactly as before. A **tenant router** looks up which shard to use; the old primary simply becomes shard 1.',
        'Tenants are wildly uneven, so the directory is a table, not a hash: you can place a new tenant on the emptiest shard and give a giant customer a shard of its own. Moving a tenant is a copy, a brief write freeze and a directory flip.',
        'The cost: queries across all tenants (admin dashboards, billing) now fan out or move to the warehouse. That is fine, because customers never ask them.',
      ],
      changes: ['+ Tenant router (tenant → shard)', '~ Old primary becomes shard 1', '+ More shards, each with standby and replica', '+ Dedicated shard for the biggest tenants', '~ Migrations run shard by shard'],
      watch: ['Customers in another continent complain about latency', 'Contracts require data to stay in the EU', 'One bad deploy or config change still hits every customer at once'],
      values: { users: ['5M', 'none'], peak: ['40k req/s', 'none'], data: ['25 TB', 'warn'], servers: ['50', 'none'], bill: ['~$120k', 'none'] },
      scene: {
        entities: {
          users: at('users', 'users', 'Users', { count: 11 }),
          cdn: at('cdn', 'cdn', 'CDN'),
          lb: at('lb', 'lb', 'Load balancer', { tags: [{ text: 'limit per tenant', icon: 'gauge', tone: 'blue' }] }),
          app: at('app', 'server', 'App servers', { go: 'http.Server', load: 0.5 }),
          app2: at('app2', 'server', 'App servers', { go: 'http.Server', load: 0.5 }),
          cache: at('cache', 'cache', 'Cache'),
          router: at('router', 'service', 'Tenant router', { sub: 'tenant → shard', state: 'new', tags: [{ text: 'cached map', icon: 'split', tone: 'violet' }] }),
          db: at('db', 'shard', 'Shard 1', { sub: 'tenants A…', load: 0.5 }),
          shard2: at('shard2', 'shard', 'Shard 2', { sub: 'tenants B…', load: 0.45, state: 'new' }),
          shard3: at('shard3', 'shard', 'Shard 3', { sub: 'one big tenant', load: 0.6, state: 'new' }),
          queue: at('queue', 'queue', 'Job queue', { count: 3, capacity: 8 }),
          workers: at('workers', 'worker', 'Workers', { sub: 'fair per tenant', go: 'cmd/worker', load: 0.45 }),
          search: at('search', 'search', 'Search index'),
          stream: at('stream', 'stream', 'Change stream', { sub: 'from every shard' }),
        },
        links: {
          uc: { from: 'users', to: 'cdn' },
          ul: { from: 'users', to: 'lb' },
          la: { from: 'lb', to: 'app' },
          lb2: { from: 'lb', to: 'app2' },
          ac: { from: 'app', to: 'cache' },
          ar: { from: 'app', to: 'router' },
          br: { from: 'app2', to: 'router' },
          r1: { from: 'router', to: 'db' },
          r2: { from: 'router', to: 'shard2' },
          r3: { from: 'router', to: 'shard3' },
          aq: { from: 'app2', to: 'queue' },
          qw: { from: 'queue', to: 'workers' },
          ch: { from: 'shard2', to: 'stream', style: 'dashed', label: 'changes' },
          si: { from: 'stream', to: 'search' },
        },
        flows: [
          { route: ['uc'], rate: 1, back: true },
          { route: ['ul', ['la', 'lb2']], pick: 'rr', rate: 5, back: true },
          { route: ['ac'], rate: 2, back: true },
          { route: ['ar', ['r1', 'r2', 'r3']], pick: 'weights', weights: [2, 2, 1], rate: 2.5, back: true },
          { route: ['br', ['r1', 'r2', 'r3']], pick: 'weights', weights: [2, 2, 1], rate: 2.5, back: true },
          { route: ['aq', 'qw'], rate: 0.8, kind: 'msg' },
          { route: ['ch', 'si'], rate: 1, kind: 'msg' },
        ],
      },
      go: {
        code: `type Shards struct {
	dir   *sql.DB            // tenant directory: tenant_id -> shard name
	pools map[string]*sql.DB // one pool per shard, opened at start-up
	known sync.Map           // tenant_id -> shard name, dropped when a tenant moves
}

func (s *Shards) For(ctx context.Context, tenant int64) (*sql.DB, error) {
	if name, ok := s.known.Load(tenant); ok {
		return s.pools[name.(string)], nil
	}
	var name string
	err := s.dir.QueryRowContext(ctx,
		"SELECT shard FROM tenant_shards WHERE tenant_id = $1", tenant).Scan(&name)
	if err != nil {
		return nil, fmt.Errorf("find shard for tenant %d: %w", tenant, err)
	}
	pool, ok := s.pools[name]
	if !ok {
		return nil, fmt.Errorf("tenant %d: unknown shard %q", tenant, name)
	}
	s.known.Store(tenant, name)
	return pool, nil
}`,
        caption: 'Routing by tenant inside the app. The repository from the first stage calls `For(ctx, tenant)` and carries on unchanged; only the directory knows where a tenant lives, which is what makes moving one possible.',
        lesson: 'b5-part-partition-keys',
      },
    },
    {
      title: 'Cells across regions',
      scale: '10M+ users, several regions',
      trigger: 'A large European customer required its data to stay in the EU, Asian users saw 300 ms round trips, and a bad config push had just taken every tenant down at once.',
      body: [
        'Package the whole stack (balancer, app, shards, queue, cache) as a **cell** and run several: by region, and later several per region. A **global edge** asks the tenant directory which cell owns a tenant and forwards the request there. A tenant lives in exactly one cell.',
        'Cells bound the damage. A bad release goes to one small cell first, and an outage in one cell leaves the others untouched. Data residency becomes a placement decision, not a rewrite.',
        'What stays global is small on purpose: the tenant directory, sign-in, billing. Writing the same tenant in two regions at once is avoided; moving a tenant between cells is the same copy-and-flip used for shards.',
      ],
      changes: ['+ Global edge routing by tenant', '~ Tenant directory maps tenant → cell', '+ EU cell: same stack, own data', '+ Rollouts cell by cell', '~ Each cell keeps its own shards'],
      watch: ['Cells drift apart in config and versions', 'The global directory or sign-in becomes the new single point of failure', 'Tenants that need to share data across cells'],
      values: { users: ['10M+', 'none'], peak: ['80k req/s', 'none'], data: ['50 TB', 'none'], servers: ['120 (all cells)', 'none'], bill: ['~$300k', 'warn'] },
      scene: {
        entities: {
          users: { kind: 'users', x: 1, y: -19, count: 12, label: 'Users', sub: 'worldwide' },
          edge: { kind: 'gateway', x: 0, y: -9, label: 'Global edge', sub: 'route by tenant', state: 'new' },
          router: { kind: 'kv', x: -10, y: -12, label: 'Tenant directory', sub: 'tenant → cell', tags: [{ text: 'global', icon: 'globe', tone: 'violet' }] },
          us: { kind: 'region', x: -9, y: 6, w: 12, h: 20, label: 'US cell' },
          lb: { kind: 'lb', x: -9, y: -1, label: 'US balancer' },
          app: { kind: 'server', x: -9, y: 6, label: 'US app servers', go: 'http.Server', load: 0.5 },
          db: { kind: 'shard', x: -12, y: 14, label: 'US shard 1', load: 0.45 },
          shard2: { kind: 'shard', x: -6, y: 14, label: 'US shard 2', load: 0.45 },
          eu: { kind: 'region', x: 9, y: 6, w: 10, h: 20, label: 'EU cell' },
          eulb: { kind: 'lb', x: 9, y: -1, label: 'EU balancer', state: 'new' },
          euapp: { kind: 'server', x: 9, y: 6, label: 'EU app servers', go: 'http.Server', load: 0.4, state: 'new' },
          eudb: { kind: 'shard', x: 9, y: 14, label: 'EU shards', sub: 'data stays in EU', load: 0.4, state: 'new' },
          ci: { kind: 'ci', x: -4, y: 22, label: 'Deploy pipeline', sub: 'one cell at a time', state: 'new' },
        },
        links: {
          ue: { from: 'users', to: 'edge' },
          er: { from: 'edge', to: 'router' },
          el: { from: 'edge', to: 'lb' },
          ee: { from: 'edge', to: 'eulb' },
          la: { from: 'lb', to: 'app' },
          a1: { from: 'app', to: 'db' },
          a2: { from: 'app', to: 'shard2' },
          ea: { from: 'eulb', to: 'euapp' },
          ed: { from: 'euapp', to: 'eudb' },
          d1: { from: 'ci', to: 'app', style: 'dashed', label: 'wave 2', via: [[-4, 6]] },
          d2: { from: 'ci', to: 'euapp', style: 'dashed', label: 'wave 1', via: [[-4, 6]] },
        },
        flows: [
          { route: ['ue', ['el', 'ee']], pick: 'weights', weights: [3, 2], rate: 4, back: true },
          { route: ['er'], rate: 1, back: true },
          { route: ['la', ['a1', 'a2']], pick: 'rr', rate: 2, back: true },
          { route: ['ea', 'ed'], rate: 1.5, back: true },
        ],
      },
    },
  ],
  thinking: [
    'Make the tenant the unit of everything: of isolation (every query, cache key, job and log line carries it), of limits, of sharding and finally of placement in a cell. Decide that on day one and every later split is a move, not a rewrite.',
    'Grow when a signal says so, not when a diagram looks small. Each stage starts from a measured pain: CPU in the peak hour, a slow-query log, a disk alarm, a contract clause.',
    'Protect the one thing you cannot copy. App servers are disposable; the database is not. Backups you have restored, a standby in another zone and a careful migration process come before any clever scaling.',
    'Plan for uneven tenants. The biggest customer can be 1,000× the median, so limits, fair queues and the ability to give one tenant its own shard matter more than average numbers.',
    'Bound the blast radius as you grow: zones, then shards, then cells. The question to ask about every change is "if this goes wrong, how many customers notice?"',
  ],
  lessons: ['l5-repository', 'l5-authz', 'b5-scale-rate-limiting', 'l5-background-jobs', 'b5-part-partition-keys', 'b7-res-redundancy-failover'],
}
