import type { Incident } from '../../types/practice.ts'
import type { Scene, SceneEntity, SceneFlow, SceneLink } from '../../types/story.ts'

// An orders API in Go (database/sql, 3 instances, MaxOpenConns 25 each) on one Postgres
// with max_connections = 100. A new CSV export holds connections for seconds at a time.
type E = Partial<SceneEntity>

const customers = (x: E = {}): SceneEntity => ({ kind: 'users', x: 0, y: -14, count: 8, label: 'Customers', sub: 'checking orders', ...x })
const finance = (x: E = {}): SceneEntity => ({ kind: 'user', x: 12, y: -10, label: 'Finance team', sub: 'CSV export', ...x })
const api = (load: number, x: E = {}): SceneEntity => ({ kind: 'server', x: 0, y: -5, label: 'orders API', sub: '3 instances', go: 'http.Server', load, ...x })
const pool = (inUse: number, cap: number, x: E = {}): SceneEntity => ({
  kind: 'queue', x: -6, y: 8, label: 'conn pool', sub: `MaxOpenConns ${cap}`, go: '*sql.DB', count: inUse, capacity: cap, ...x,
})
const pg = (load: number, x: E = {}): SceneEntity => ({ kind: 'db', x: 4, y: 9, label: 'Postgres', sub: 'max_connections 100', load, ...x })

interface Opts {
  api?: E
  apiLoad?: number
  inUse?: number
  cap?: number
  pool?: E
  pg?: E
  pgLoad?: number
  /** share of customer requests that fail or time out */
  fail?: number
  /** share of connection attempts Postgres refuses */
  refused?: number
  exports?: number
  extra?: { entities?: Record<string, SceneEntity>; links?: Record<string, SceneLink>; flows?: SceneFlow[] }
}

const scene = (o: Opts): Scene => ({
  entities: {
    customers: customers(),
    finance: finance(),
    api: api(o.apiLoad ?? 0.12, o.api),
    pool: pool(o.inUse ?? 25, o.cap ?? 25, o.pool),
    pg: pg(o.pgLoad ?? 0.35, o.pg),
    ...o.extra?.entities,
  },
  links: {
    ua: { from: 'customers', to: 'api', fail: o.fail ?? 0 },
    fa: { from: 'finance', to: 'api' },
    ap: { from: 'api', to: 'pool' },
    pd: { from: 'pool', to: 'pg', fail: o.refused ?? 0 },
    ...o.extra?.links,
  },
  flows: [
    { route: ['ua'], rate: 2.5, back: true },
    { route: ['ap', 'pd'], rate: 1.4, back: true },
    ...((o.exports ?? 0) > 0 ? [{ route: ['fa', 'ap', 'pd'], rate: o.exports ?? 0, kind: 'heavy' as const, speed: 0.4 }] : []),
    ...(o.extra?.flows ?? []),
  ],
})

const pinned: Opts = {
  api: { tags: [{ text: 'CPU 11%: waiting', tone: 'amber', icon: 'hourglass' }] },
  pool: { state: 'hot', tags: [{ text: '25 / 25 in use', tone: 'red', icon: 'lock' }, { text: '900 waiting', tone: 'red', icon: 'list' }] },
  pg: { tags: [{ text: 'same export query ×60', tone: 'amber', icon: 'search' }] },
  fail: 0.3,
  exports: 0.8,
}

export const item: Incident = {
  id: 'pool-exhaustion',
  kind: 'incident',
  title: 'Slow, but nothing is busy',
  blurb: 'p99 jumped from 80 ms to four and a half seconds. CPU on the API and on Postgres is low. Where is the time going?',
  part: 'go-service',
  level: 'advanced',
  minutes: 5,
  legend: ['req', 'res', { kind: 'heavy', label: 'CSV export query' }, { kind: 'fail', label: 'timed out or refused' }],
  gauges: [
    { key: 'p99', label: 'Orders p99' },
    { key: 'cpu', label: 'API CPU' },
    { key: 'pool', label: 'Pool: in use · waiting' },
    { key: 'pg', label: 'Postgres' },
  ],
  brief: [
    'The orders API is three Go instances using `database/sql` with `SetMaxOpenConns(25)` each, so up to 75 connections to a Postgres that allows 100. Since Tuesday\'s release, p99 for customer requests has gone from 80 ms to **4.6 s**, yet the API is at **11% CPU** and Postgres at **35%**.',
    '`db.Stats()` shows `InUse` at 25 of 25 on every instance and `WaitCount` rising by about 3,000 a second. In `pg_stat_activity`, about 60 connections are running the same query: the new CSV export, which opens a transaction with `BeginTx(context.Background(), nil)` and runs an unindexed aggregate over all orders for about 6 seconds. When the finance team\'s browser gives up and they click again, the old query keeps running. None of the handlers set a deadline.',
  ],
  ask: 'Which change fixes this properly?',
  start: {
    scene: scene(pinned),
    values: { p99: ['4.6 s', 'bad'], cpu: ['11%', 'none'], pool: ['25/25 · 900 waiting', 'bad'], pg: ['CPU 35% · 75 conns', 'none'] },
  },
  options: [
    {
      text: 'Raise MaxOpenConns from 25 to 200',
      verdict: 'bad',
      title: 'Now the database is the one suffering',
      why: [
        'Three instances × 200 = 600 possible connections against a limit of 100. Postgres starts refusing new ones (`sorry, too many clients already`), so some requests now fail outright instead of waiting.',
        'The connections it does accept go to more exports running at once. Each Postgres connection is a backend process with its own memory, and many concurrent scans fight over CPU and I/O: Postgres goes from 35% to 96% and every query slows down, including the quick ones.',
      ],
      scene: scene({
        ...pinned,
        cap: 200,
        inUse: 100,
        pool: { tags: [{ text: 'MaxOpenConns 200', tone: 'amber', icon: 'network' }, { text: 'connect errors', tone: 'red', icon: 'ban' }] },
        pg: { state: 'hot', tags: [{ text: 'too many clients', tone: 'red', icon: 'ban' }, { text: 'CPU 96%', tone: 'red', icon: 'gauge' }] },
        pgLoad: 0.96,
        refused: 0.35,
        fail: 0.4,
        exports: 1.4,
      }),
      values: { p99: ['6.2 s + errors', 'bad'], cpu: ['14%', 'none'], pool: ['100/200 · connect errors', 'bad'], pg: ['CPU 96% · 100/100 conns', 'bad'] },
      see: { story: 'go-goroutines-under-load', step: 4 },
    },
    {
      text: 'Scale the API from 3 to 7 instances',
      verdict: 'bad',
      title: 'More pools, the same stuck connections',
      why: [
        'The API was idle; it was waiting, not working. Seven instances × 25 connections = 175, well past Postgres\'s 100, so the new instances cannot all connect and their requests fail.',
        'The exports are still running on every instance that took one, still holding connections for seconds. You paid for more servers that wait in line for the same scarce thing.',
      ],
      scene: scene({
        ...pinned,
        api: { sub: '7 instances', tags: [{ text: 'CPU 6%', tone: 'amber', icon: 'hourglass' }, { text: 'new pods: no conns', tone: 'red', icon: 'ban' }] },
        apiLoad: 0.06,
        pg: { tags: [{ text: '100 / 100 conns', tone: 'red', icon: 'ban' }] },
        refused: 0.3,
        fail: 0.28,
      }),
      values: { p99: ['4.1 s + errors', 'bad'], cpu: ['6%', 'none'], pool: ['25/25 · new pods erroring', 'bad'], pg: ['CPU 40% · 100/100 conns', 'bad'] },
      see: { story: 'scale-up-out', step: 10 },
    },
    {
      text: 'Cache order lookups in Redis',
      verdict: 'bad',
      title: 'Fewer reads, the same blocked pool',
      why: [
        'Cache hits skip the pool, so some lookups get fast. But placing and updating orders are writes, every cache miss still needs a connection, and the exports still hold most of the pool for 6 seconds at a time.',
        'The pool is not full because there are too many quick queries; it is full because a few slow ones never let go. Removing quick queries does not free those connections.',
      ],
      scene: scene({
        ...pinned,
        pool: { state: 'hot', tags: [{ text: '25 / 25 in use', tone: 'red', icon: 'lock' }, { text: '500 waiting', tone: 'red', icon: 'list' }] },
        pgLoad: 0.28,
        fail: 0.22,
        extra: {
          entities: { cache: { kind: 'cache', x: -9, y: -5, label: 'Redis', sub: 'order lookups', state: 'new', load: 0.3 } },
          links: { ac: { from: 'api', to: 'cache' } },
        },
      }),
      values: { p99: ['3.2 s', 'bad'], cpu: ['11%', 'none'], pool: ['25/25 · 500 waiting', 'bad'], pg: ['CPU 28% · 75 conns', 'none'] },
      see: { story: 'latency-throughput', step: 7 },
    },
    {
      text: 'Turn the CSV export off with its feature flag',
      verdict: 'ok',
      title: 'The right first move, not the whole fix',
      why: [
        'Within a minute the running exports finish, the pool drains and p99 is back to normal. In the middle of an incident, switching off the new thing is exactly what to do first.',
        'But finance has lost a feature they need, and nothing stops the next slow query from doing the same: handlers still have no deadlines, and abandoned requests still hold connections until their query ends. Mitigate with the flag, then ship the real fix.',
      ],
      scene: scene({
        api: { tags: [{ text: 'export: flag off', tone: 'gray', icon: 'flag' }] },
        inUse: 7,
        pool: { tags: [{ text: '7 / 25 in use', tone: 'green', icon: 'check' }] },
        pgLoad: 0.2,
        extra: { links: { fa: { from: 'finance', to: 'api', style: 'off' } } },
      }),
      values: { p99: ['90 ms', 'good'], cpu: ['12%', 'none'], pool: ['7/25 · 0 waiting', 'good'], pg: ['CPU 20% · 21 conns', 'good'] },
      see: { story: 'cicd-deployments', step: 8 },
    },
    {
      text: 'Put a deadline on every database call (from r.Context()), move the export to a small separate pool on a replica, and add the missing index',
      verdict: 'best',
      title: 'That is the fix: nothing can hold a connection forever',
      why: [
        'With `QueryRowContext(ctx, …)` and an 800 ms timeout, a request waits at most that long for a connection *and* for its query; when the client leaves, `r.Context()` is cancelled and the driver cancels the query, so the connection comes back. Postgres\'s `statement_timeout` and `idle_in_transaction_session_timeout` act as a second safety net.',
        'The export now runs on a replica through its own pool capped at 3 connections, so it can never starve customer traffic, and the new index takes it from 6 s to about 40 ms. The pool settles at a handful of connections in use and nobody waits.',
        'Graph `db.Stats()` (`InUse`, `WaitCount`, `WaitDuration`) per instance and alert when waiting starts, not when p99 explodes.',
      ],
      scene: scene({
        api: { tags: [{ text: 'deadline 800 ms', tone: 'green', icon: 'timer' }] },
        inUse: 6,
        pool: { tags: [{ text: '6 / 25 in use', tone: 'green', icon: 'check' }] },
        pg: { tags: [{ text: 'index added', tone: 'green', icon: 'check' }] },
        pgLoad: 0.22,
        extra: {
          entities: {
            rpool: { kind: 'queue', x: 12, y: 0, label: 'reports pool', sub: 'MaxOpenConns 3', go: '*sql.DB', count: 1, capacity: 3, state: 'new' },
            rep: { kind: 'replica', x: 13, y: 8, label: 'replica', sub: 'exports read here', load: 0.25, state: 'new' },
          },
          links: {
            fa: { from: 'finance', to: 'rpool' },
            rr: { from: 'rpool', to: 'rep' },
          },
          flows: [{ route: ['fa', 'rr'], rate: 0.4, back: true }],
        },
      }),
      values: { p99: ['85 ms', 'good'], cpu: ['14%', 'none'], pool: ['6/25 · 0 waiting', 'good'], pg: ['CPU 22% · 18 conns', 'good'] },
      see: { story: 'go-context-deadlines', step: 3 },
      go: {
        code: `func (s *Server) order(w http.ResponseWriter, r *http.Request) {
	// r.Context() ends if the client leaves; the timeout caps the wait for a
	// pool connection and the query itself.
	ctx, cancel := context.WithTimeout(r.Context(), 800*time.Millisecond)
	defer cancel()

	var o Order
	err := s.orders.QueryRowContext(ctx,
		"SELECT id, status, total FROM orders WHERE id = $1", r.PathValue("id"),
	).Scan(&o.ID, &o.Status, &o.Total)
	if err != nil {
		s.fail(w, err) // 503 on a deadline, 404 on sql.ErrNoRows, 500 otherwise
		return
	}
	writeJSON(w, o)
}`,
        caption: 'Every call takes a context with a deadline, so a stuck query or an abandoned request gives its connection back. The export uses a separate `*sql.DB` with `SetMaxOpenConns(3)` pointed at a replica.',
        lesson: 'l5-connection-pooling',
      },
    },
  ],
  thinking: [
    'If CPU is low everywhere, what are requests waiting for? Look for a queue: a pool, a lock, a semaphore.',
    'Who is holding the connections, and for how long? Little\'s law: connections in use = queries per second × time each one holds a connection.',
    'What happens to a query when the client that asked for it gives up?',
    'If I raise a limit, what is the next limit behind it (here, Postgres\'s max_connections)?',
    'Can one slow, low-priority workload take capacity from the critical path, and how do I wall it off?',
  ],
  takeaway: 'Low CPU with high latency means requests are waiting in a queue. A connection pool is only as good as how quickly connections come back: give every query a deadline tied to the request, and isolate slow workloads in their own small pool instead of raising the limit.',
  lessons: ['l5-connection-pooling', 'b3-access-connection-pooling', 'l5-database-sql-pitfalls', 'l3-context-http'],
}
