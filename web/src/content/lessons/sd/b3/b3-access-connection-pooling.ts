import type { Lesson } from '../../../../types/content.ts'
import { fence, md } from './md.ts'

export const lesson: Lesson = {
  id: 'b3-access-connection-pooling',
  moduleId: 'b3-m8-data-access',
  title: 'Connection pooling',
  minutes: 30,
  objectives: [
    'Explain what a database connection costs in PostgreSQL (a process per connection) and MySQL (a thread per connection)',
    'Size a pool with Little\'s law and fit every instance\'s pool inside the server\'s max_connections',
    'Configure database/sql\'s pool (SetMaxOpenConns, SetMaxIdleConns, SetConnMaxLifetime, SetConnMaxIdleTime) and read DB.Stats',
    'Choose between app-side pooling and PgBouncer, and know what PgBouncer\'s transaction mode breaks',
    'Implement a bounded pool on a buffered channel with context-aware acquire',
  ],
  skills: ['databases', 'performance', 'concurrency', 'backend'],
  glossary: ['sd-connection-pool', 'sd-littles-law', 'sd-backpressure', 'sd-timeout', 'sd-read-replica'],
  intro: md(
    "Opening a database connection is not like opening a file. The client does a TCP handshake, usually a TLS handshake, then authenticates; in PostgreSQL the server then **forks a whole backend process** for the session. Doing that for every HTTP request adds latency to every request and puts process-creation load on the database exactly when traffic is highest.",
    "A **connection pool** keeps a small set of open connections and lends them out: a request borrows one, runs its queries, and gives it back. The pool also does a second, less obvious job: it is a **limit**. It caps how many queries a service can push at the database at once, and makes excess requests wait in the application instead of piling up inside the database.",
    "The hard part is the number. Too small and requests queue in your service while the database idles. Too large and hundreds of connections fight for the same CPU cores and locks, so every query gets slower, or the fleet simply runs out of `max_connections`. This lesson sizes pools from first principles and shows where the pool should live.",
  ),
  analogy: md(
    "A restaurant has 10 tables (connections) and one kitchen (the database's CPUs and disks). A host at the door (the pool) seats guests when a table frees up and keeps the rest waiting in the lobby.",
    "Adding 100 tables does not cook food faster: the kitchen is the bottleneck, and now 100 orders compete for the same stoves, so *every* meal is late. Seating guests without a host means the dining room overflows and the fire marshal (`max_connections`) starts turning people away at the door with an error.",
  ),
  visual: {
    spec: { kind: 'dblab', props: { scenario: 'connection-pool' } },
    caption: md(
      "Raise the number of clients past `max_connections`: without a pool, the extra clients fail with `FATAL: sorry, too many clients already`. Turn the pool on: excess requests wait in a queue instead, latency rises, and the database stays in its efficient range. Then push active connections past the number of cores and watch throughput flatten while latency climbs. This is a **simulation** with a deterministic tick model; the numbers are illustrative, not benchmarks.",
    ),
  },
  moreVisuals: [
    {
      spec: { kind: 'db', props: { scenario: 'pool', maxOpen: 3 } },
      caption: md(
        "How Go's `database/sql` pool behaves inside one process: queries borrow a connection, idle connections are reused, and once `MaxOpenConns` are in use further queries block until one is released (or their context ends). A **conceptual simulation** of the pool, not a trace of the real implementation.",
      ),
    },
    {
      spec: { kind: 'scale', props: { scenario: 'db-bottleneck' } },
      caption: md(
        "The system-level view: plenty of app capacity, but only 5 database connections at 20 ms per query, which is about 250 queries/s, for 300 requests/s. Watch the pool-wait line climb and requests time out while app CPU is idle, then try more connections or read replicas. A **model** with documented queueing assumptions.",
      ),
    },
  ],
  internals: md(
    "### What a connection costs",
    "- **PostgreSQL** uses a *process per connection*: the postmaster listens, and for each accepted connection starts a separate backend process that serves only that session ([How connections are established](https://www.postgresql.org/docs/current/connect-estab.html)). Each backend has its own memory (catalog caches, plus `work_mem` per sort or hash while a query runs), and the server limits them with `max_connections`, which is *typically 100* by default and can only change at restart. A few slots are held back for superusers (`superuser_reserved_connections`, default 3). Clients beyond the limit get `FATAL: sorry, too many clients already`.\n- **MySQL (InnoDB)** uses a *thread per connection* by default, which is cheaper to create than a process, and its `max_connections` defaults to 151. The principle is the same: every connection costs server memory, and every *active* one competes for CPU and locks.",
    "### Little's law: how many connections are busy",
    "For any stable queueing system, **L = λ × W**: the average number of items in the system equals arrival rate times time each spends there. Applied to a pool: *busy connections = queries per second × seconds each query holds a connection*. A service doing 400 queries/s at 15 ms each keeps on average 400 × 0.015 = **6** connections busy. Add headroom for bursts (say 1.5×) and a pool of 9 is enough. If the same queries take 150 ms, you need 60 busy connections on average, and the right fix is usually the slow query, not a pool of 90.",
    "Note what this means: pool size is driven by **concurrency (rate × duration)**, not by request rate alone, and anything that holds a connection longer (a slow query, a transaction left open while calling another service, rows not closed) inflates it.",
    "### More connections do not mean more throughput",
    "A database server can only run as many queries truly in parallel as it has CPU cores (and disk queues). Beyond that, extra active connections add context switching, lock contention and cache thrashing. Throughput stays flat or *falls* while latency rises. A common starting point, popularized by the HikariCP pool's sizing notes, is *connections ≈ cores × 2 + effective spindles* for the **whole database**, then measure. It is a starting point, not a law.",
    "### database/sql: the pool you already have",
    "In Go, `*sql.DB` **is** a pool, safe for concurrent use; create one per database at startup and share it. Its knobs:",
    "- `SetMaxOpenConns(n)`: hard cap on open connections (in use + idle). **Default 0 means unlimited**, so a traffic spike opens connections until the database refuses.\n- `SetMaxIdleConns(n)`: how many idle connections to keep. **Default 2**. If it is far below MaxOpenConns, bursts open connections that are closed again right after (watch `MaxIdleClosed`).\n- `SetConnMaxLifetime(d)` / `SetConnMaxIdleTime(d)`: retire connections after a total age or idle period, so load balancers, failovers and credential rotation are picked up, and idle connections do not pin server memory.\n- `DB.Stats()` returns `OpenConnections`, `InUse`, `Idle`, **`WaitCount`** and **`WaitDuration`** (how often and how long callers waited for a connection) and the `MaxIdleClosed` / `MaxIdleTimeClosed` / `MaxLifetimeClosed` counters.",
    "A connection is held from the moment a query starts until `Rows.Close()` (or until `Next` returns false), or for a transaction, until `Commit`/`Rollback`. When the pool is at its cap, `QueryContext` and `BeginTx` **wait** for a free connection, and give up when the context is done.",
    "### Simplifications in the Go example",
    "The example models the pool as a buffered channel of connections: receive to acquire, send to release. Real pools also open connections lazily, health-check and expire them, and track statistics with atomics. The model keeps exactly the two properties that matter: a hard upper bound and waiting that respects a deadline.",
  ),
  deepDive: md(
    "### App-side pools vs an external pooler",
    "Each Go process has its own `database/sql` pool. With 40 instances × 20 connections you are asking PostgreSQL for 800 processes, mostly idle. An **external pooler** such as [PgBouncer](https://www.pgbouncer.org/features.html) sits between the apps and PostgreSQL, accepts thousands of cheap client connections, and maps them onto a small number of real server connections (`default_pool_size` defaults to 20 per user/database pair). Its `pool_mode` decides when a server connection is returned to its pool:",
    "- **session** (the default): a client keeps one server connection until it disconnects. Safe for everything, but it only saves connection setup, not server connections.\n- **transaction**: a server connection is lent only for the duration of one transaction. This is where the big multiplexing win comes from.\n- **statement**: lent per statement; multi-statement transactions are disallowed.",
    "Transaction mode **breaks session state**, because the next transaction may run on a different server connection. Per PgBouncer's feature table, session-level `SET`/`RESET`, `LISTEN`, session-level advisory locks, `WITH HOLD` cursors, SQL-level `PREPARE`/`DEALLOCATE` and temp tables that outlive a transaction do not work. Protocol-level prepared statements (what drivers such as pgx use) are supported in transaction mode when `max_prepared_statements` is non-zero (PgBouncer 1.21 and later; its default changed from 0 to 200 in 1.24, so older installs must set it).",
    fence(`[databases]
app = host=10.0.0.5 dbname=app

[pgbouncer]
pool_mode = transaction
default_pool_size = 20        ; real server connections per user/db pair
max_client_conn = 2000        ; cheap client-side connections
max_prepared_statements = 200 ; protocol-level prepared statements in transaction mode`, 'ini'),
    "### pgx and pgxpool",
    "If you use pgx directly instead of `database/sql`, [`pgxpool`](https://pkg.go.dev/github.com/jackc/pgx/v5/pgxpool) is the pool. Its `MaxConns` defaults to the greater of 4 and `runtime.NumCPU()`, which is often too small for an I/O-bound web service and too large for a fleet of hundreds of instances: set it explicitly, from the same arithmetic.",
    "### Setting it from Go",
    fence(`db, err := sql.Open("pgx", dsn) // does not connect yet; *sql.DB is the pool
if err != nil {
	return err
}
db.SetMaxOpenConns(10)                 // from Little's law + headroom, within the fleet budget
db.SetMaxIdleConns(10)                 // keep them: avoids reconnect churn in bursts
db.SetConnMaxLifetime(30 * time.Minute) // pick up failovers and DNS changes
db.SetConnMaxIdleTime(5 * time.Minute)  // release server memory when traffic drops

ctx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
defer cancel()
row := db.QueryRowContext(ctx, "SELECT name FROM users WHERE id = $1", id) // waits for a conn, at most 2s`),
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Two layers of pooling in front of PostgreSQL',
        design: {
          nodes: [
            { id: 'client', kind: 'client', label: 'Clients', x: 80, y: 300 },
            { id: 'lb', kind: 'load-balancer', label: 'Load balancer', x: 230, y: 300, replicas: 2 },
            { id: 'api', kind: 'go-service', label: 'API (Go)', x: 420, y: 220, replicas: 12, config: { pool: 'database/sql MaxOpenConns 10', perInstance: '10 conns' } },
            { id: 'worker', kind: 'worker', label: 'Batch workers (Go)', x: 420, y: 440, replicas: 4, config: { pool: 'MaxOpenConns 4' } },
            { id: 'q', kind: 'kafka', label: 'Jobs', x: 230, y: 470, replicas: 3 },
            { id: 'pgb', kind: 'reverse-proxy', label: 'PgBouncer (transaction mode)', x: 640, y: 300, replicas: 2, config: { pool_mode: 'transaction', default_pool_size: 20, max_client_conn: 2000 } },
            { id: 'db', kind: 'postgres', label: 'PostgreSQL primary', x: 860, y: 300, replicas: 2, config: { max_connections: 100, cores: 16 } },
            { id: 'mon', kind: 'monitoring', label: 'Monitoring', x: 640, y: 90 },
          ],
          edges: [
            { id: 'e1', from: 'client', to: 'lb', protocol: 'https' },
            { id: 'e2', from: 'lb', to: 'api', protocol: 'http' },
            { id: 'e3', from: 'api', to: 'pgb', protocol: 'tcp', label: '120 client conns' },
            { id: 'e4', from: 'pgb', to: 'db', protocol: 'sql', label: '≤ 40 server conns' },
            { id: 'e5', from: 'q', to: 'worker', protocol: 'kafka', async: true },
            { id: 'e6', from: 'worker', to: 'pgb', protocol: 'tcp', label: '16 client conns' },
            { id: 'e7', from: 'api', to: 'mon', protocol: 'otlp', async: true, label: 'DB.Stats: WaitCount, InUse' },
          ],
          flows: [
            {
              id: 'f1', name: 'Request when the pool has a free connection',
              steps: [
                { edge: 'e1', note: 'A request arrives.' },
                { edge: 'e2', note: 'One API instance takes it.' },
                { edge: 'e3', note: 'database/sql hands out an idle connection immediately (no TCP/TLS/auth). The transaction starts on PgBouncer.' },
                { edge: 'e4', note: 'PgBouncer lends a server connection for this one transaction only.' },
                { edge: 'e4', reverse: true, note: 'COMMIT: the server connection goes back to PgBouncer\'s pool, ready for another client.' },
                { edge: 'e3', reverse: true, note: 'Rows closed: the app connection goes back to the database/sql pool.' },
                { edge: 'e2', reverse: true },
                { edge: 'e1', reverse: true },
              ],
            },
            {
              id: 'f2', name: 'Traffic spike',
              steps: [
                { edge: 'e2', note: 'Requests arrive faster than queries finish.' },
                { edge: 'e3', note: 'Each instance has at most 10 connections; the 11th concurrent query waits in database/sql (WaitCount rises) until its context deadline.' },
                { edge: 'e4', note: 'PostgreSQL never sees more than PgBouncer\'s pool size, so it keeps running near its efficient concurrency instead of thrashing.' },
                { edge: 'e7', note: 'Alert on WaitDuration and p99 latency, not on the database falling over.' },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "Pools stack. Each Go process keeps its own small `database/sql` pool (no reconnect per request, a cap per instance). PgBouncer in transaction mode multiplexes all of them onto a few dozen server connections, so adding API instances no longer multiplies PostgreSQL backends. The cost is a network hop, one more component to run, and the session features transaction mode breaks.",
    ),
  },
  tradeoffs: md(
    "Where the pool lives, and how big it is, depends on your fleet and your queries. There is no single right number.",
    "- **App-side pool only** (`database/sql`, `pgxpool`): simplest, no extra hop, full session features. Fits a handful of instances whose pools add up to well under `max_connections`. Breaks down with many instances, autoscaling or serverless functions, because total connections = instances × pool size.\n- **PgBouncer in transaction mode**: lets thousands of clients share tens of server connections, so the database stays at its efficient concurrency even as the fleet grows. Costs a hop, an extra service to operate (and make highly available), and session state (`SET`, `LISTEN`, advisory locks, temp tables across transactions).\n- **PgBouncer in session mode**: only saves connect cost; useful for short-lived clients (scripts, PHP-style per-request processes) but not for limiting server connections.\n- **Small pool vs large pool**: a small pool makes requests wait in your service (visible, cheap, bounded by a context deadline). A large pool moves the waiting into the database, where it shows up as lock and CPU contention that slows *everyone*, including other services sharing the database.\n- **Long-lived vs recycled connections**: long-lived connections avoid reconnect cost; `ConnMaxLifetime` costs a reconnect now and then but lets you rebalance after failover, rotate credentials and avoid hitting idle timeouts in NATs and proxies.\n- **Raising `max_connections`** is the tempting fix and rarely the right one: every PostgreSQL connection is a process with memory, and more concurrent queries than cores do not add throughput.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"context"
	"errors"
	"fmt"
	"math"
	"time"
)

// Conn stands in for one database connection (a server process in PostgreSQL).
type Conn struct{ ID int }

// Pool hands out at most cap(free) connections. The buffered channel is the
// whole data structure: a receive takes a connection, a send returns it.
type Pool struct {
	free  chan *Conn
	waits int // acquisitions that had to wait (demo only: not goroutine-safe)
}

func NewPool(size int) *Pool {
	p := &Pool{free: make(chan *Conn, size)}
	for i := 1; i <= size; i++ {
		p.free <- &Conn{ID: i}
	}
	return p
}

// Acquire returns an idle connection, or waits until one is released or ctx ends.
func (p *Pool) Acquire(ctx context.Context) (*Conn, error) {
	select {
	case c := <-p.free:
		return c, nil
	default:
	}
	p.waits++
	select {
	case c := <-p.free:
		return c, nil
	case <-ctx.Done():
		return nil, fmt.Errorf("acquire: %w", ctx.Err())
	}
}

// Release puts the connection back so the next waiter can use it.
func (p *Pool) Release(c *Conn) { p.free <- c }

// size uses Little's law: connections busy = arrival rate x time held.
func size(reqPerSec, queryMillis, headroom float64) int {
	busy := reqPerSec * queryMillis / 1000
	return int(math.Ceil(busy * headroom))
}

func main() {
	fmt.Println("pool for 400 req/s x 15 ms:", size(400, 15, 1.5), "conns")
	fmt.Println("pool for 400 req/s x 150 ms:", size(400, 150, 1.5), "conns")

	p := NewPool(2)
	a, _ := p.Acquire(context.Background())
	b, _ := p.Acquire(context.Background())
	fmt.Println("in use:", a.ID, b.ID, "idle:", len(p.free))

	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Millisecond)
	_, err := p.Acquire(ctx)
	cancel()
	fmt.Println("third acquire:", err, "| deadline?", errors.Is(err, context.DeadlineExceeded))

	p.Release(a)
	c, err := p.Acquire(context.Background())
	fmt.Println("after release got conn", c.ID, "err", err)
	p.Release(b)
	p.Release(c)
	fmt.Println("idle:", len(p.free), "waits:", p.waits)
}`,
    expectedOutput: `pool for 400 req/s x 15 ms: 9 conns
pool for 400 req/s x 150 ms: 90 conns
in use: 1 2 idle: 0
third acquire: acquire: context deadline exceeded | deadline? true
after release got conn 1 err <nil>
idle: 2 waits: 1`,
  },
  walkthrough: [
    { lines: [11, 27], text: "A `Conn` stands in for a real connection. The pool is a buffered channel pre-filled with `size` connections: the channel's capacity *is* the upper bound, and `len(p.free)` is the number of idle connections. (database/sql opens connections lazily instead of up front; the bound works the same way.)" },
    { lines: [29, 43], text: "`Acquire` first tries a non-blocking receive (the `default` case), so the common case of an idle connection costs nothing. Otherwise it counts a wait and blocks in a `select` on two things: a connection being released, or the context ending. This is exactly what `db.QueryContext(ctx, ...)` does when `MaxOpenConns` are all in use." },
    { lines: [45, 46], text: "`Release` sends the connection back. If a goroutine is blocked in `Acquire`, the channel hands the connection straight to it. Forgetting to release is a leak: after `size` leaks, every `Acquire` waits forever (or until its deadline)." },
    { lines: [48, 52], text: "Little's law: average busy connections = rate × hold time. 400 queries/s × 15 ms = 6 busy, × 1.5 headroom = 9. The same traffic with 150 ms queries needs 90, which is a signal to fix the query, not to grow the pool." },
    { lines: [58, 66], text: "With a pool of 2, two acquisitions succeed and leave no idle connection. The third waits, and after 20 ms its context deadline fires. The error wraps `context.DeadlineExceeded`, so callers can tell \"pool exhausted\" from a SQL error with `errors.Is` and return 503 rather than 500." },
    { lines: [68, 73], text: "Releasing connection 1 makes it available again; the next `Acquire` gets it without waiting. At the end both are idle and exactly one acquisition had to wait: the same story `DB.Stats().WaitCount` tells you in production." },
  ],
  failureExperiment: {
    spec: { kind: 'dblab', props: { scenario: 'connection-pool' } },
    instructions: md(
      "Break the database by being generous, then fix it by being strict.",
      "1. Turn the pool **off** and raise the client count past `max_connections`. **Expect:** the extra clients fail immediately with `FATAL: sorry, too many clients already`: an outage caused by load, not by a bug.\n2. Turn the pool **on** with a size well above the number of database cores. **Expect:** no errors, but throughput stops growing once active connections exceed the cores, and latency rises for every query.\n3. Shrink the pool to roughly the core count. **Expect:** throughput about the same as step 2 (the cores were the limit all along), lower query latency inside the database, and the extra demand visible as queueing in the pool instead.\n4. In the `db-bottleneck` scale scenario, compare raising DB connections from 5 to 10 with adding read replicas. **Expect:** more connections help only while the database has spare capacity; replicas take reads off the primary.",
      "Takeaway: the pool is a valve. Put the queue where it is cheap and observable (your service, with a deadline), not inside the database. In production, `DB.Stats().WaitCount` and `WaitDuration` tell you when the valve is the bottleneck; `pg_stat_activity` tells you how many backends are actually active.",
    ),
  },
  production: md(
    "- **Budget the fleet.** Sum of (instances × MaxOpenConns) across *every* service, cron job, migration tool and admin console must fit under `max_connections` minus reserved slots, including during deploys when old and new instances overlap, and at the autoscaler's maximum. If it cannot, add PgBouncer.\n- **Always set `SetMaxOpenConns`.** The default is unlimited. Set `SetMaxIdleConns` to the same value (or close) unless you want connections closed between bursts.\n- **Export `DB.Stats()`** as metrics: `InUse`, `Idle`, `WaitCount` and `WaitDuration` (as rates). Rising waits with low database CPU means the pool is too small or connections are held too long; rising waits with high database CPU means the database is the bottleneck and a bigger pool will make it worse.\n- **Put deadlines on every query** (`QueryContext`, `BeginTx` with a request-scoped context) so a pool-exhaustion event degrades into fast 503s instead of a pile of stuck goroutines.\n- **Hold connections briefly.** Close `Rows` (`defer rows.Close()`), never call other services inside an open transaction, and check `rows.Err()`. A leak shows up as `InUse` stuck at the maximum.\n- **On the server**, watch `pg_stat_activity` grouped by `state`: many `idle in transaction` sessions mean application code is holding transactions open; `idle_in_transaction_session_timeout` can kill them.\n- **Recycle connections** with `SetConnMaxLifetime` (minutes, not seconds) so failover, DNS changes and credential rotation take effect.\n- **PgBouncer in transaction mode**: grep the codebase for session features (`SET` without `LOCAL`, `LISTEN`, `pg_advisory_lock`, temp tables) before switching, and make sure `max_prepared_statements` is non-zero (it is 0 by default before PgBouncer 1.24) if your driver uses protocol-level prepared statements.",
  ),
  mistakes: [
    {
      title: 'Leaving MaxOpenConns at its default (unlimited)',
      wrong: `db, _ := sql.Open("pgx", dsn)
// no pool limits: every concurrent request may open a new connection`,
      right: `db, _ := sql.Open("pgx", dsn)
db.SetMaxOpenConns(10)
db.SetMaxIdleConns(10)
db.SetConnMaxLifetime(30 * time.Minute)`,
      explanation: md(
        "With no limit, a traffic spike makes each instance open as many connections as it has concurrent requests. The database spends its CPU on hundreds of competing backends, then hits `max_connections` and refuses everyone, including other services and your own on-call engineer trying to connect:",
        fence(`FATAL: sorry, too many clients already`, 'text'),
      ),
    },
    {
      title: 'Opening a new *sql.DB per request',
      wrong: `func handler(w http.ResponseWriter, r *http.Request) {
	db, _ := sql.Open("pgx", dsn) // a brand-new pool every request
	defer db.Close()
	// ... query ...
}`,
      right: `// create once at startup and inject it
type Server struct{ db *sql.DB }

func (s *Server) handler(w http.ResponseWriter, r *http.Request) {
	// ... s.db.QueryContext(r.Context(), ...) ...
}`,
      explanation: "`*sql.DB` is a pool, designed to be long-lived and shared. A pool per request means a full connection setup (TCP, TLS, auth, a forked PostgreSQL backend) on every request and no limit at all on concurrent connections, the exact problem pooling solves.",
    },
    {
      title: 'Holding a connection across slow, non-database work',
      wrong: `tx, _ := db.BeginTx(ctx, nil)
tx.ExecContext(ctx, "UPDATE orders SET status = 'paying' WHERE id = $1", id)
resp, err := paymentClient.Charge(ctx, order) // 2 s network call, connection held
tx.ExecContext(ctx, "UPDATE orders SET status = 'paid' WHERE id = $1", id)
tx.Commit()`,
      right: `// short transaction, then the call, then another short transaction
// (or an outbox / state machine), so no connection or row lock is held while waiting`,
      explanation: "Little's law punishes hold time directly: a transaction that waits 2 s on another service holds a pooled connection (and its row locks) for 2 s. At 50 requests/s that alone needs 100 connections. Keep transactions short and do remote calls outside them.",
    },
    {
      title: 'Using session features through PgBouncer in transaction mode',
      wrong: `db.ExecContext(ctx, "SET search_path = tenant_42")
db.QueryContext(ctx, "SELECT * FROM invoices") // may run on another server connection`,
      right: `tx, _ := db.BeginTx(ctx, nil)
tx.ExecContext(ctx, "SET LOCAL search_path = tenant_42") // scoped to this transaction
tx.QueryContext(ctx, "SELECT * FROM invoices")
tx.Commit()`,
      explanation: "In transaction mode, each transaction may get a different server connection, so a session-level `SET` leaks to whichever client gets that connection next and is missing for you. `SET LOCAL` inside an explicit transaction stays on one server connection and is reset at commit.",
    },
  ],
  bestPractices: [
    "Create one `*sql.DB` (or `pgxpool.Pool`) per database at startup, share it, and set `SetMaxOpenConns`, `SetMaxIdleConns`, `SetConnMaxLifetime` and `SetConnMaxIdleTime` explicitly.",
    "Size pools from Little's law (rate × hold time, plus headroom), then check the fleet total against `max_connections` minus reserved slots, including deploys and autoscaling peaks.",
    "Keep the number of *active* database connections near what the server's cores can run; queue the rest in the application with a context deadline.",
    "Hold connections briefly: `defer rows.Close()`, short transactions, no remote calls inside a transaction.",
    "Export `DB.Stats()` and alert on wait time; use PgBouncer (transaction mode) when the number of client processes outgrows what the server should run, after auditing for session features.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: "PostgreSQL has `max_connections = 100` (3 reserved for superusers). You run 6 API instances with `SetMaxOpenConns(25)` and a deploy briefly runs 12 instances. What happens at peak load?",
      options: [
        "Nothing: database/sql shares connections between instances",
        "Up to 300 connections are requested; once 97 are open, new connections fail with \"too many clients\"",
        "PostgreSQL queues the extra connections until one frees up",
        "database/sql automatically lowers each pool to fit max_connections",
      ],
      answer: 1,
      explanation: "Each process has its own pool, so the limits add up: 12 × 25 = 300. PostgreSQL does not queue connection attempts; it rejects them with `FATAL: sorry, too many clients already`. Budget pools for the peak instance count, or put PgBouncer in front.",
    },
    {
      kind: 'predict',
      prompt: "A buffered channel used as a pool of connection ids. What does this print?",
      code: `package main

import "fmt"

func main() {
	pool := make(chan int, 3)
	for id := 1; id <= 3; id++ {
		pool <- id
	}
	a := <-pool
	b := <-pool
	pool <- a
	c := <-pool
	fmt.Println(a, b, c, len(pool), cap(pool))
}`,
      answer: `1 2 3 1 3`,
      explanation: "Channels are FIFO. `a` gets 1 and `b` gets 2, leaving `[3]`. Releasing `a` makes it `[3 1]`, so `c` gets 3, the connection idle the longest. One connection (1) is left idle; the capacity, the pool's upper bound, is still 3.",
    },
    {
      kind: 'mcq',
      prompt: "A service runs 400 queries/s; each holds a connection for 20 ms on average. By Little's law, how many connections are busy on average?",
      options: ["2", "8", "20", "400"],
      answer: 1,
      explanation: "L = λ × W = 400/s × 0.020 s = 8. Add headroom for bursts (for example 1.5× → 12). If the hold time doubles because of a slow query or a remote call inside a transaction, so does the requirement.",
    },
    {
      kind: 'mcq',
      prompt: "You put PgBouncer in **transaction** mode in front of PostgreSQL. Which code is now likely to misbehave?",
      options: [
        "`SELECT ... FOR UPDATE` inside a transaction",
        "A plain `INSERT` outside an explicit transaction",
        "`SET statement_timeout = '5s'` run once after connecting, expected to apply to later queries",
        "`SET LOCAL lock_timeout = '1s'` inside a transaction",
      ],
      answer: 2,
      explanation: "Session-level `SET` changes one server connection, and in transaction mode your next transaction may run on another one, while a different client inherits your setting. `SET LOCAL`, row locks and single statements all live inside one transaction, which PgBouncer keeps on one server connection.",
    },
    {
      kind: 'findbug',
      prompt: "After a few hundred calls, every request that uses this function hangs until its deadline. `db` has `SetMaxOpenConns(10)`. Click the line that causes it.",
      code: `func countActive(ctx context.Context, db *sql.DB, ids []int) (int, error) {
	n := 0
	for _, id := range ids {
		rows, err := db.QueryContext(ctx, "SELECT 1 FROM users WHERE id = $1 AND active", id)
		if err != nil {
			return 0, err
		}
		if rows.Next() {
			n++
		}
	}
	return n, nil
}`,
      bugLines: [4, 8],
      explanation: "The `Rows` is never closed. When the user exists, `rows.Next()` returns true and the result set is left open, so its connection stays checked out. Each found user leaks one connection; after 10, every query waits for a connection that never comes back. (When `Next` returns false, `Rows` closes itself, which is why the bug is intermittent.) Use `QueryRowContext(...).Scan`, or `defer rows.Close()` in a helper, and check `rows.Err()`.",
    },
  ],
  exercises: [
    {
      id: 'b3-pool-bounded',
      title: 'A bounded pool with context-aware acquire',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement `Acquire` and `Release` for a pool built on a buffered channel, the core of every connection pool.",
        "- `Acquire(ctx)` returns an idle connection. If none is idle, it **waits** until one is released, or returns `nil` and an error that wraps `ctx.Err()` (use `%w`) when the context ends first.\n- `Release(c)` returns the connection so a waiting `Acquire` can take it.\n- Never more than `size` connections may be in use at once.",
        "The tests check the upper bound under 30 concurrent goroutines, the timeout, and that a release wakes a waiter.",
      ),
      starter: `package main

import (
	"context"
	"fmt"
	"time"
)

// Conn stands in for one database connection.
type Conn struct{ ID int }

// Pool lends out at most \`size\` connections at a time.
type Pool struct {
	free chan *Conn
}

// NewPool creates a pool holding \`size\` connections, all idle.
func NewPool(size int) *Pool {
	p := &Pool{free: make(chan *Conn, size)}
	for i := 1; i <= size; i++ {
		p.free <- &Conn{ID: i}
	}
	return p
}

// Acquire returns an idle connection. If none is idle it waits until one is
// released, or returns an error wrapping ctx.Err() when ctx is done first.
func (p *Pool) Acquire(ctx context.Context) (*Conn, error) {
	// TODO: take a connection from p.free, or give up when ctx is done.
	return &Conn{}, nil
}

// Release returns a connection to the pool.
func (p *Pool) Release(c *Conn) {
	// TODO: hand the connection back.
}

func main() {
	p := NewPool(1)
	c, _ := p.Acquire(context.Background())
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Millisecond)
	defer cancel()
	_, err := p.Acquire(ctx)
	fmt.Println(c.ID, err)
	p.Release(c)
}`,
      solution: `package main

import (
	"context"
	"fmt"
	"time"
)

// Conn stands in for one database connection.
type Conn struct{ ID int }

// Pool lends out at most \`size\` connections at a time.
type Pool struct {
	free chan *Conn
}

// NewPool creates a pool holding \`size\` connections, all idle.
func NewPool(size int) *Pool {
	p := &Pool{free: make(chan *Conn, size)}
	for i := 1; i <= size; i++ {
		p.free <- &Conn{ID: i}
	}
	return p
}

// Acquire returns an idle connection. If none is idle it waits until one is
// released, or returns an error wrapping ctx.Err() when ctx is done first.
func (p *Pool) Acquire(ctx context.Context) (*Conn, error) {
	select {
	case c := <-p.free:
		return c, nil
	case <-ctx.Done():
		return nil, fmt.Errorf("pool: acquire: %w", ctx.Err())
	}
}

// Release returns a connection to the pool.
func (p *Pool) Release(c *Conn) {
	p.free <- c
}

func main() {
	p := NewPool(1)
	c, _ := p.Acquire(context.Background())
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Millisecond)
	defer cancel()
	_, err := p.Acquire(ctx)
	fmt.Println(c.ID, err)
	p.Release(c)
}`,
      hints: [
        "The channel already holds the idle connections. Receiving from it is acquiring; sending to it is releasing.",
        "Use `select` with two cases: `case c := <-p.free:` and `case <-ctx.Done():`.",
        "Wrap the context error: `fmt.Errorf(\"pool: acquire: %w\", ctx.Err())`, so `errors.Is(err, context.DeadlineExceeded)` works for callers.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"context"
	"errors"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

func TestAcquireUpToSize(t *testing.T) {
	p := NewPool(3)
	seen := map[*Conn]bool{}
	for i := 0; i < 3; i++ {
		ctx, cancel := context.WithTimeout(context.Background(), time.Second)
		c, err := p.Acquire(ctx)
		cancel()
		if err != nil || c == nil {
			t.Fatalf("Acquire #%d = %v, %v; want a connection", i+1, c, err)
		}
		if seen[c] {
			t.Fatalf("Acquire #%d returned a connection that is already in use", i+1)
		}
		seen[c] = true
	}
}

func TestAcquireTimesOutWhenExhausted(t *testing.T) {
	p := NewPool(2)
	for i := 0; i < 2; i++ {
		if _, err := p.Acquire(context.Background()); err != nil {
			t.Fatalf("Acquire: %v", err)
		}
	}
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Millisecond)
	defer cancel()
	start := time.Now()
	c, err := p.Acquire(ctx)
	if err == nil || c != nil {
		t.Fatalf("Acquire on an exhausted pool = %v, %v; want nil and an error", c, err)
	}
	if !errors.Is(err, context.DeadlineExceeded) {
		t.Errorf("error %v does not wrap context.DeadlineExceeded", err)
	}
	if d := time.Since(start); d > 2*time.Second {
		t.Errorf("Acquire took %v; it should give up when ctx ends", d)
	}
}

func TestReleaseWakesWaiter(t *testing.T) {
	p := NewPool(1)
	c, err := p.Acquire(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	got := make(chan *Conn, 1)
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
		defer cancel()
		w, err := p.Acquire(ctx)
		if err != nil {
			got <- nil
			return
		}
		got <- w
	}()
	time.Sleep(20 * time.Millisecond)
	p.Release(c)
	select {
	case w := <-got:
		if w != c {
			t.Fatalf("waiter got %v, want the released connection %v", w, c)
		}
	case <-time.After(3 * time.Second):
		t.Fatal("waiter was never woken by Release")
	}
}

func TestNeverMoreThanSizeInUse(t *testing.T) {
	const size = 3
	p := NewPool(size)
	var active, peak atomic.Int64
	var wg sync.WaitGroup
	for i := 0; i < 30; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
			defer cancel()
			c, err := p.Acquire(ctx)
			if err != nil {
				t.Errorf("Acquire: %v", err)
				return
			}
			n := active.Add(1)
			for {
				old := peak.Load()
				if n <= old || peak.CompareAndSwap(old, n) {
					break
				}
			}
			time.Sleep(2 * time.Millisecond)
			active.Add(-1)
			p.Release(c)
		}()
	}
	wg.Wait()
	if peak.Load() > size {
		t.Errorf("%d connections were in use at once; the pool size is %d", peak.Load(), size)
	}
}` },
      expectedOutputDescription: "All four tests pass: distinct connections up to the size, a deadline error when exhausted, a waiter woken by `Release`, and never more than `size` in use.",
    },
    {
      id: 'b3-pool-size',
      title: 'Size a pool for a fleet',
      kind: 'challenge',
      difficulty: 'easy',
      prompt: md(
        "Implement `PoolSize`, which returns the `MaxOpenConns` for **one** instance of a service:",
        "- **need** = ceil(rps × holdMillis / 1000 × headroom), and at least 1 (Little's law plus burst headroom).\n- **budget** = (serverMax − reserved) / instances, using integer division: the instance's fair share of the server's connection slots.\n- Return the smaller of need and budget. If the budget is below 1, return 0: the fleet is too large for direct connections and needs a pooler such as PgBouncer.",
      ),
      starter: `package main

import (
	"fmt"
	"math"
)

// PoolSize returns the MaxOpenConns setting for ONE instance of a service.
//
//	need   = ceil(rps * holdMillis / 1000 * headroom), at least 1
//	budget = (serverMax - reserved) / instances   (integer division)
//
// It returns the smaller of need and budget. A budget below 1 means the
// fleet cannot get even one connection each: return 0.
func PoolSize(rps, holdMillis, headroom float64, serverMax, reserved, instances int) int {
	// TODO: compute need (Little's law + headroom) and the per-instance budget.
	return int(math.Ceil(rps * holdMillis / 1000))
}

func main() {
	fmt.Println(PoolSize(400, 15, 1.5, 100, 3, 4))
	fmt.Println(PoolSize(400, 150, 1.5, 100, 3, 4))
}`,
      solution: `package main

import (
	"fmt"
	"math"
)

// PoolSize returns the MaxOpenConns setting for ONE instance of a service.
//
//	need   = ceil(rps * holdMillis / 1000 * headroom), at least 1
//	budget = (serverMax - reserved) / instances   (integer division)
//
// It returns the smaller of need and budget. A budget below 1 means the
// fleet cannot get even one connection each: return 0.
func PoolSize(rps, holdMillis, headroom float64, serverMax, reserved, instances int) int {
	need := max(int(math.Ceil(rps*holdMillis/1000*headroom)), 1)
	budget := (serverMax - reserved) / instances
	if budget < 1 {
		return 0
	}
	return min(need, budget)
}

func main() {
	fmt.Println(PoolSize(400, 15, 1.5, 100, 3, 4))
	fmt.Println(PoolSize(400, 150, 1.5, 100, 3, 4))
}`,
      hints: [
        "Compute need with `math.Ceil` on the float product, then convert to int and apply `max(need, 1)`.",
        "Budget is pure integer arithmetic: `(serverMax - reserved) / instances`.",
        "Check `budget < 1` first and return 0; otherwise return `min(need, budget)`.",
      ],
      check: { type: 'test', testCode: `package main

import "testing"

func TestPoolSize(t *testing.T) {
	cases := []struct {
		name                           string
		rps, hold, headroom            float64
		serverMax, reserved, instances int
		want                           int
	}{
		{"fits in budget", 400, 15, 1.5, 100, 3, 4, 9},
		{"slow queries hit the budget", 400, 150, 1.5, 100, 3, 4, 24},
		{"tiny load still gets one", 0.5, 10, 1.5, 100, 3, 2, 1},
		{"no headroom", 1000, 20, 1.0, 100, 0, 10, 10},
		{"exact fit", 200, 25, 1.2, 100, 4, 8, 6},
		{"fleet too big for the server", 100, 10, 1.5, 100, 3, 200, 0},
	}
	for _, c := range cases {
		if got := PoolSize(c.rps, c.hold, c.headroom, c.serverMax, c.reserved, c.instances); got != c.want {
			t.Errorf("%s: PoolSize(%v, %v, %v, %d, %d, %d) = %d, want %d",
				c.name, c.rps, c.hold, c.headroom, c.serverMax, c.reserved, c.instances, got, c.want)
		}
	}
}` },
      expectedOutputDescription: "`TestPoolSize` passes for all six fleet configurations.",
    },
  ],
  realWorld: md(
    "- **PostgreSQL's process model** is documented in [How connections are established](https://www.postgresql.org/docs/current/connect-estab.html): one backend process per client connection. This is why PostgreSQL deployments with many application processes commonly put a pooler in front.\n- **PgBouncer** documents its three pool modes and a table of which PostgreSQL features work in each ([features](https://www.pgbouncer.org/features.html)); the [configuration reference](https://www.pgbouncer.org/config.html) covers `pool_mode`, `default_pool_size` and `max_prepared_statements`. Managed services often bundle a pooler for the same reason.\n- **HikariCP**, a widely used Java pool, publishes [About Pool Sizing](https://github.com/brettwooldridge/HikariCP/wiki/About-Pool-Sizing), arguing from CPU cores and disk waits that small pools often outperform large ones, and giving the cores × 2 + spindles starting formula.\n- **MySQL** documents `max_connections` (default 151) in its [server system variables](https://dev.mysql.com/doc/refman/8.4/en/server-system-variables.html#sysvar_max_connections); with its thread-per-connection model the same budgeting applies, with a cheaper per-connection cost than a PostgreSQL process.",
  ),
  goConnection: {
    lessons: ['l5-connection-pooling', 'l5-database-sql-basics', 'l5-database-sql-pitfalls', 'l5-drivers', 'l4-buffered-channels', 'l4-select-timeouts', 'l4-context-cancel'],
    note: md(
      "Everything here maps onto Go primitives you already know. A buffered channel is a counting semaphore (`l4-buffered-channels`), `select` on a channel and `ctx.Done()` is a deadline-aware wait (`l4-select-timeouts`, `l4-context-cancel`), and that is the shape of `database/sql`'s pool too.",
      "In a service you do not build the pool: you configure `*sql.DB` (`l5-connection-pooling`), always pass request contexts to `QueryContext`/`BeginTx`, close `Rows` (`l5-database-sql-pitfalls`), and if you use pgx natively, size `pgxpool` the same way (`l5-drivers`).",
    ),
  },
  summary: [
    "A database connection is expensive: TCP, TLS, auth, and in PostgreSQL a whole backend process; MySQL uses a thread per connection.",
    "A pool reuses connections and, just as importantly, caps concurrent load on the database; excess requests wait in the application with a deadline.",
    "Size by Little's law (rate × hold time + headroom), keep active connections near what the server's cores can run, and fit every instance's pool under max_connections.",
    "database/sql's MaxOpenConns defaults to unlimited and MaxIdleConns to 2: set both, plus lifetimes, and export DB.Stats wait metrics.",
    "PgBouncer in transaction mode multiplexes many clients onto few server connections, at the cost of session features such as SET, LISTEN and advisory locks.",
  ],
  furtherReading: [
    { title: 'PostgreSQL: Connections and authentication (max_connections)', url: 'https://www.postgresql.org/docs/current/runtime-config-connection.html', kind: 'official' },
    { title: 'PostgreSQL: How connections are established', url: 'https://www.postgresql.org/docs/current/connect-estab.html', kind: 'official' },
    { title: 'Go: database/sql package (DB, SetMaxOpenConns, DBStats)', url: 'https://pkg.go.dev/database/sql', kind: 'package' },
    { title: 'PgBouncer: features and pool modes', url: 'https://www.pgbouncer.org/features.html', kind: 'official' },
    { title: 'PgBouncer: configuration', url: 'https://www.pgbouncer.org/config.html', kind: 'official' },
    { title: 'pgxpool package', url: 'https://pkg.go.dev/github.com/jackc/pgx/v5/pgxpool', kind: 'package' },
    { title: 'HikariCP: About Pool Sizing', url: 'https://github.com/brettwooldridge/HikariCP/wiki/About-Pool-Sizing', kind: 'blog' },
  ],
  thinking: {
    model: 'Database connections are a few checkout lanes, and the pool is the queue in front of them. More lanes than the database has cores does not ring people up faster; it just makes the cashiers fight. Size the lanes by rate times hold time, and let the rest wait in line with a deadline.',
    questions: [
      'How many queries per second, and how long does each hold a connection?',
      'How many instances run, and does the sum of their pools fit under `max_connections` with room for admin and migrations?',
      'What is each request doing while it holds a connection: only SQL, or HTTP calls too?',
      'How long do requests wait for a connection, and does the wait respect the request context?',
      'Is there a pooler (PgBouncer) in between, and which session features does it break?',
    ],
    approach: [
      'Apply Little\'s law: connections needed is roughly queries per second times average hold time, plus headroom.',
      'Cap active connections near what the database can run in parallel, and divide that budget across instances.',
      'Set `SetMaxOpenConns`, `SetMaxIdleConns`, `SetConnMaxLifetime` and `SetConnMaxIdleTime` explicitly on one shared `*sql.DB`.',
      'Export `DB.Stats()` and alert on `WaitCount` and `WaitDuration` growing.',
      'Shorten hold time first: no network calls inside transactions, always close rows.',
    ],
    rulesOfThumb: [
      'A small pool with a short wait often beats a large pool that overloads the database.',
      'Create one `*sql.DB` per database for the life of the process; it is the pool.',
      'Always pass the request context to queries so waiting for a connection respects the deadline.',
      'Behind PgBouncer in transaction mode, avoid session state such as `SET`, `LISTEN` and session advisory locks.',
    ],
    misconceptions: [
      { myth: 'If requests are waiting for connections, raise the pool size.', reality: 'If the database is the bottleneck, more connections add contention and make every query slower; shorten hold times or reduce load.' },
    ],
    models: ['everything-is-a-queue', 'estimate-first', 'one-owner-per-resource'],
  },
}
