import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l5b.ts'

export const lesson: Lesson = {
  id: 'l5-connection-pooling',
  moduleId: 'l5-m17-connection-pooling',
  title: 'Sizing the connection pool',
  minutes: 14,
  objectives: [
    'Describe what SetMaxOpenConns, SetMaxIdleConns, SetConnMaxLifetime and SetConnMaxIdleTime control',
    'Explain what happens when the pool is exhausted and how contexts bound the wait',
    'Size a pool from database limits, instance count and query latency',
    'Read db.Stats() to diagnose exhaustion and connection churn',
  ],
  skills: ['backend', 'databases', 'performance'],
  intro: md(
    "Opening a database connection is expensive: a TCP handshake, usually TLS, authentication, and on PostgreSQL a new server **process** per connection, with its own memory. A pool keeps connections open and lends them out, so each query pays only for the query.",
    "`*sql.DB` is that pool, and its defaults are tuned for \"works out of the box\", not for production: **no limit** on open connections and only **2** idle connections kept. Under a traffic spike an unlimited pool opens connections until the database refuses more (`too many clients already`), and with 2 idle slots it then closes most of them again, only to reopen them on the next spike.",
    "Four setters and one stats call are all you need to fix that, plus a mental model of what the pool does when every connection is busy.",
  ),
  analogy: md(
    "A restaurant with a fixed number of tables (MaxOpenConns). Guests who arrive when every table is taken wait at the door, and leave if they run out of patience (the context deadline). Keeping a few tables set between rushes (MaxIdleConns) means the next guests sit down immediately; clearing tables that have been set for hours (ConnMaxIdleTime) and occasionally replacing the tablecloths (ConnMaxLifetime) keeps things fresh. Adding more tables than the kitchen can cook for (database capacity) only makes every meal slower.",
  ),
  visual: {
    spec: { kind: 'db', props: { scenario: 'pool', maxOpen: 2 } },
    caption: md(
      "A conceptual simulation of the `*sql.DB` pool. Raise the number of concurrent goroutines above `SetMaxOpenConns` and watch the queue form; set MaxOpenConns to 0 (unlimited) and watch connections grow with load; lower MaxIdleConns and watch connections close after each burst and reopen on the next. The example below reproduces the same events with the real `database/sql` pool and a stand-in driver.",
    ),
  },
  internals: md(
    "### The settings",
    "- `SetMaxOpenConns(n)`: maximum connections, in use plus idle. Default 0 means **unlimited**. When reached, callers wait.\n- `SetMaxIdleConns(n)`: how many released connections are kept for reuse. Default **2**. Connections released beyond this are closed (counted in `MaxIdleClosed`). It is capped at MaxOpenConns.\n- `SetConnMaxLifetime(d)`: close a connection once it is older than `d`, when it is next returned or checked by the cleaner. Spreads reconnections over time, follows DNS or failover changes, and plays well with proxies and load balancers that drop old connections. Default: no limit.\n- `SetConnMaxIdleTime(d)` (Go 1.15): close connections idle longer than `d`, so the pool shrinks after a spike. Default: no limit.",
    "### What waiting looks like",
    "When MaxOpenConns connections are in use, a new request registers itself as a **waiter** (`WaitCount` increments) and blocks until a connection is released, which is handed directly to a waiter, or until **its context is done**, in which case it gets `context.DeadlineExceeded` or `context.Canceled`. Without a deadline it can wait forever. So every query in a server should carry the request context, ideally with a timeout.",
    "### Sizing",
    "Start from the database, not the application:",
    "1. The server has a connection limit (PostgreSQL `max_connections` defaults to 100), and some connections are reserved for admins, migrations and monitoring.\n2. Every application instance has its own pool. Ten instances × MaxOpenConns 20 = 200 connections, which exceeds 100 when the service scales out.\n3. Little's law estimates how many you actually need: busy connections ≈ queries per second × average query time. 800 queries/s at 5 ms each keeps about 4 connections busy on average; a pool of 10–20 per instance leaves room for bursts.",
    "More connections are not more throughput: a database with 8 cores can only run so many queries at once, and beyond that point extra connections add contention and memory. For many instances or serverless deployments, put a connection pooler such as **PgBouncer** in front of PostgreSQL.",
    "A reasonable starting point for a web service, to be tuned with metrics:",
    fence(`db.SetMaxOpenConns(20)            // per instance; instances × 20 must fit the server limit
db.SetMaxIdleConns(20)            // = MaxOpenConns: no churn under steady load
db.SetConnMaxLifetime(30 * time.Minute)
db.SetConnMaxIdleTime(5 * time.Minute)`),
  ),
  deepDive: md(
    "### Reading db.Stats()",
    "Export `db.Stats()` as metrics (Prometheus has a ready-made `collectors.NewDBStatsCollector` in `client_golang`). What to look for:",
    "- `InUse` at `MaxOpenConnections` with rising `WaitCount` and `WaitDuration`: the pool is the bottleneck. Find out **why** connections are held (slow queries, leaked rows, long transactions, network calls made inside a transaction) before raising the limit.\n- Fast-growing `MaxIdleClosed`: MaxIdleConns is too low and connections are churned.\n- `MaxLifetimeClosed` growing steadily: expected with ConnMaxLifetime set.",
    "### Connections held by transactions and Conn",
    "A `*sql.Tx` and a `*sql.Conn` (from `db.Conn(ctx)`) each pin one connection until `Commit`/`Rollback` or `Close`. A transaction that waits on an HTTP call to another service holds a connection for that whole time, so a slow dependency can exhaust your database pool. Do external calls before or after the transaction, never inside it.",
    "### pgxpool",
    "pgx's native pool has equivalent knobs in `pgxpool.Config`: `MaxConns` (default: the larger of 4 and the number of CPUs), `MinConns`, `MaxConnLifetime`, `MaxConnIdleTime` and `HealthCheckPeriod`, and `pool.Stat()` for metrics. They can also be set in the connection URL, e.g. `?pool_max_conns=20`.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"context"
	"database/sql"
	"database/sql/driver"
	"errors"
	"fmt"
	"log"
	"sync/atomic"
	"time"
)

func show(label string, db *sql.DB) {
	s := db.Stats()
	fmt.Printf("%-16s open=%d inUse=%d idle=%d waits=%d idleClosed=%d dials=%d\\n",
		label, s.OpenConnections, s.InUse, s.Idle, s.WaitCount, s.MaxIdleClosed, dials.Load())
}

func main() {
	db, err := sql.Open("fake", "")
	if err != nil {
		log.Fatal(err)
	}
	defer db.Close()
	db.SetMaxOpenConns(2)
	db.SetMaxIdleConns(1)
	db.SetConnMaxLifetime(30 * time.Minute)
	db.SetConnMaxIdleTime(5 * time.Minute)
	ctx := context.Background()

	// Check out both connections explicitly (a query holds one the same way).
	c1, _ := db.Conn(ctx)
	c2, _ := db.Conn(ctx)
	show("two in use", db)

	// The pool is exhausted: the next caller waits until its context expires.
	short, cancel := context.WithTimeout(ctx, 50*time.Millisecond)
	defer cancel()
	_, err = db.Conn(short)
	fmt.Println("third caller:", err)
	show("after timeout", db)

	// A waiter is handed the next connection that is released.
	got := make(chan *sql.Conn)
	go func() {
		c, _ := db.Conn(ctx)
		got <- c
	}()
	for db.Stats().WaitCount < 2 { // wait until the goroutine is queued
		time.Sleep(time.Millisecond)
	}
	c1.Close()
	c3 := <-got
	show("handed over", db)

	// Releasing more connections than MaxIdleConns closes the extras.
	c2.Close()
	c3.Close()
	show("all released", db)
}

// ---------------------------------------------------------------------------
// A stand-in driver that only counts how many connections it dials.

var dials atomic.Int64

func init() { sql.Register("fake", fakeDriver{}) }

type fakeDriver struct{}

func (fakeDriver) Open(string) (driver.Conn, error) {
	dials.Add(1)
	return fakeConn{}, nil
}

type fakeConn struct{}

func (fakeConn) Prepare(string) (driver.Stmt, error) { return nil, errors.New("not supported") }
func (fakeConn) Close() error                        { return nil }
func (fakeConn) Begin() (driver.Tx, error)           { return nil, errors.New("not supported") }`,
    expectedOutput: `two in use       open=2 inUse=2 idle=0 waits=0 idleClosed=0 dials=2
third caller: context deadline exceeded
after timeout    open=2 inUse=2 idle=0 waits=1 idleClosed=0 dials=2
handed over      open=2 inUse=2 idle=0 waits=2 idleClosed=0 dials=2
all released     open=1 inUse=0 idle=1 waits=2 idleClosed=1 dials=2`,
  },
  walkthrough: [
    { lines: [14, 18], text: "`db.Stats()` returns a `sql.DBStats` snapshot. `dials` counts how often the stand-in driver's `Open` was called, i.e. real new connections." },
    { lines: [26, 29], text: "A deliberately tiny pool: two connections at most, one kept idle. The lifetime settings don't affect this short program but belong in every production setup." },
    { lines: [32, 35], text: "`db.Conn` checks out a connection and pins it, just as a running query, an open `Rows` or a transaction does. Two dials, two in use." },
    { lines: [37, 42], text: "The third caller has a 50 ms budget. The pool is exhausted, so it waits, gives up with `context deadline exceeded`, and `WaitCount` records the wait." },
    { lines: [44, 55], text: "A goroutine queues for a connection (the loop just waits until `WaitCount` shows it is queued). Releasing `c1` hands that connection **directly** to the waiter: still two connections, still two dials." },
    { lines: [57, 60], text: "Releasing both remaining connections with MaxIdleConns(1): one is kept idle, the other is closed (`idleClosed=1`). The next burst would have to dial again; that's the churn a too-small idle setting causes." },
  ],
  mistakes: [
    {
      title: 'Leaving MaxOpenConns unlimited',
      wrong: `db, err := sql.Open("pgx", dsn)
// no pool settings`,
      right: `db, err := sql.Open("pgx", dsn)
db.SetMaxOpenConns(20)
db.SetMaxIdleConns(20)
db.SetConnMaxLifetime(30 * time.Minute)
db.SetConnMaxIdleTime(5 * time.Minute)`,
      explanation: "With no limit, a traffic spike opens as many connections as there are concurrent queries, until PostgreSQL rejects new ones with `FATAL: sorry, too many clients already`, affecting every other client of that database. Set an explicit limit that fits the server across all instances.",
    },
    {
      title: 'MaxIdleConns far below MaxOpenConns',
      wrong: `db.SetMaxOpenConns(50)
// MaxIdleConns left at the default of 2`,
      right: `db.SetMaxOpenConns(50)
db.SetMaxIdleConns(50)`,
      explanation: "After every burst, all but 2 released connections are closed, and the next burst pays for 48 new connections (TCP, TLS, auth, a new server process each). Watch `MaxIdleClosed`; keep idle close to open and let `ConnMaxIdleTime` shrink the pool when traffic really drops.",
    },
    {
      title: 'Queries without a deadline',
      wrong: `rows, err := db.QueryContext(context.Background(), q)`,
      right: `ctx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
defer cancel()
rows, err := db.QueryContext(ctx, q)`,
      explanation: "When the pool is exhausted, a call with `context.Background()` waits indefinitely, piling up goroutines and memory while the client has long since given up. Use the request context plus a timeout so waits and slow queries are bounded.",
    },
    {
      title: 'Raising the limit to fix waits caused by held connections',
      wrong: `// "we see waits, so":
db.SetMaxOpenConns(500)`,
      right: `// find what holds connections: slow queries (EXPLAIN),
// unclosed rows, long transactions, HTTP calls inside transactions`,
      explanation: "If connections are held by leaks or long transactions, a bigger pool only postpones exhaustion and moves the pressure to the database. Fix the holder first; size the pool from measured throughput and latency.",
    },
  ],
  bestPractices: [
    "Always set MaxOpenConns explicitly, so that (instances × MaxOpenConns) plus admin headroom fits the database's connection limit.",
    "Set MaxIdleConns equal (or close) to MaxOpenConns, and use ConnMaxIdleTime to shrink after spikes.",
    "Set ConnMaxLifetime (e.g. 30–60 minutes) so connections rotate through failovers, DNS changes and proxies.",
    "Give every query a context with a deadline so pool waits are bounded.",
    "Export db.Stats() as metrics and alert on sustained waits; use PgBouncer when many instances share one database.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'A pool has `SetMaxOpenConns(10)` and all 10 connections are busy. A request calls `db.QueryContext(ctx, ...)` with a 200 ms deadline. What happens?',
      options: [
        'database/sql opens an 11th connection',
        'It returns an error immediately: pool exhausted',
        'It waits for a connection to be released; if none is within 200 ms it returns context.DeadlineExceeded',
        'It waits forever, ignoring the context',
      ],
      answer: 2,
      explanation: "Callers queue as waiters and are handed released connections in turn. The context bounds the wait; `WaitCount` and `WaitDuration` record it.",
    },
    {
      kind: 'mcq',
      prompt: 'PostgreSQL allows 100 connections and you reserve 10 for admin and migrations. The service runs 6 instances. What is the largest safe MaxOpenConns per instance?',
      options: ['100', '90', '15', '16'],
      answer: 2,
      explanation: "90 usable connections ÷ 6 instances = 15. Remember to redo this calculation when autoscaling adds instances, or put PgBouncer in front.",
    },
    {
      kind: 'mcq',
      prompt: '`db.Stats()` shows `MaxIdleClosed` increasing by thousands per minute while `WaitCount` stays flat. What does it suggest?',
      options: [
        'The pool is exhausted',
        'MaxIdleConns is too low, so connections are closed after each burst and reopened',
        'ConnMaxLifetime is too short',
        'Rows are being leaked',
      ],
      answer: 1,
      explanation: "`MaxIdleClosed` counts connections closed because the idle list was full. Constant churn means paying connection setup over and over; raise MaxIdleConns.",
    },
    {
      kind: 'findbug',
      prompt: 'During an outage of the payment provider, every endpoint of this service, even ones that never call payments, starts timing out on database queries. Click the line responsible.',
      code: `func (s *Service) Checkout(ctx context.Context, orderID int64) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err := tx.ExecContext(ctx, "UPDATE orders SET status = 'paying' WHERE id = $1", orderID); err != nil {
		return err
	}
	if err := s.payments.Charge(ctx, orderID); err != nil {
		return err
	}
	return tx.Commit()
}`,
      bugLines: [10],
      explanation: "The HTTP call to the payment provider runs while the transaction pins a connection (and holds row locks). When payments are slow, every checkout holds a connection for the full timeout and the shared pool runs dry. Call external services outside the transaction, e.g. with a status column or an outbox.",
    },
  ],
  exercises: [
    {
      id: 'l5-connection-pooling-ex1',
      title: 'Build a tiny bounded pool',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "Model the core of `sql.DB`'s pool with two buffered channels: `tokens` (capacity maxOpen, one token per checked-out connection) and `idle` (capacity maxIdle).",
        "- `Get(ctx)`: take a token, waiting if all are taken; if `ctx` is done first, return `ctx.Err()`. Then reuse an idle connection if one exists, otherwise call `dial`.\n- `Put(c)`: keep `c` in `idle` if there is room (otherwise discard it, as `MaxIdleConns` does), then release the token so a waiter can proceed.",
        "The tests check the limit, the context timeout, idle reuse, hand-over to a waiting caller, and that extra idle connections are discarded.",
      ),
      starter: `package main

import (
	"context"
	"fmt"
)

type Conn struct{ ID int }

// Pool is a tiny model of the sql.DB pool: at most maxOpen connections exist
// at once, up to maxIdle are kept for reuse, and callers wait (respecting
// their context) when every connection is in use.
type Pool struct {
	tokens chan struct{} // one token per open connection; capacity maxOpen
	idle   chan *Conn    // idle connections; capacity maxIdle
	dial   func() *Conn
}

func NewPool(maxOpen, maxIdle int, dial func() *Conn) *Pool {
	return &Pool{
		tokens: make(chan struct{}, maxOpen),
		idle:   make(chan *Conn, maxIdle),
		dial:   dial,
	}
}

// Get returns an idle connection if there is one, otherwise dials a new one,
// but never lets more than maxOpen connections be checked out. If the pool is
// exhausted it waits until a connection is released or ctx is done.
func (p *Pool) Get(ctx context.Context) (*Conn, error) {
	// TODO: take a token (or give up when ctx is done), then reuse an idle
	// connection if one is available, else dial.
	return p.dial(), nil
}

// Put returns c to the pool. If the idle list is full, c is discarded
// (a real pool would close it).
func (p *Pool) Put(c *Conn) {
	// TODO: keep c if there is room in p.idle, then release the token.
}

func main() {
	n := 0
	p := NewPool(2, 1, func() *Conn { n++; return &Conn{ID: n} })
	ctx := context.Background()
	a, _ := p.Get(ctx)
	b, _ := p.Get(ctx)
	p.Put(a)
	c, _ := p.Get(ctx)
	fmt.Println(a.ID, b.ID, c.ID, "dials:", n)
}`,
      solution: `package main

import (
	"context"
	"fmt"
)

type Conn struct{ ID int }

// Pool is a tiny model of the sql.DB pool: at most maxOpen connections exist
// at once, up to maxIdle are kept for reuse, and callers wait (respecting
// their context) when every connection is in use.
type Pool struct {
	tokens chan struct{} // one token per open connection; capacity maxOpen
	idle   chan *Conn    // idle connections; capacity maxIdle
	dial   func() *Conn
}

func NewPool(maxOpen, maxIdle int, dial func() *Conn) *Pool {
	return &Pool{
		tokens: make(chan struct{}, maxOpen),
		idle:   make(chan *Conn, maxIdle),
		dial:   dial,
	}
}

// Get returns an idle connection if there is one, otherwise dials a new one,
// but never lets more than maxOpen connections be checked out. If the pool is
// exhausted it waits until a connection is released or ctx is done.
func (p *Pool) Get(ctx context.Context) (*Conn, error) {
	select {
	case p.tokens <- struct{}{}:
	case <-ctx.Done():
		return nil, ctx.Err()
	}
	select {
	case c := <-p.idle:
		return c, nil
	default:
		return p.dial(), nil
	}
}

// Put returns c to the pool. If the idle list is full, c is discarded
// (a real pool would close it).
func (p *Pool) Put(c *Conn) {
	select {
	case p.idle <- c:
	default:
	}
	<-p.tokens
}

func main() {
	n := 0
	p := NewPool(2, 1, func() *Conn { n++; return &Conn{ID: n} })
	ctx := context.Background()
	a, _ := p.Get(ctx)
	b, _ := p.Get(ctx)
	p.Put(a)
	c, _ := p.Get(ctx)
	fmt.Println(a.ID, b.ID, c.ID, "dials:", n)
}`,
      hints: [
        "Sending on a full buffered channel blocks, which is exactly \"wait for a free slot\". Use `select` with `case p.tokens <- struct{}{}:` and `case <-ctx.Done():`.",
        "A `select` with a `default` branch makes a non-blocking receive (`case c := <-p.idle:`) or send (`case p.idle <- c:`).",
        "In `Put`, store the connection in `idle` **before** receiving from `tokens`, so the waiter that takes the freed token finds it idle.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"context"
	"errors"
	"sync/atomic"
	"testing"
	"time"
)

func newTestPool(maxOpen, maxIdle int) (*Pool, *atomic.Int64) {
	var dials atomic.Int64
	p := NewPool(maxOpen, maxIdle, func() *Conn { return &Conn{ID: int(dials.Add(1))} })
	return p, &dials
}

func TestLimitAndTimeout(t *testing.T) {
	p, dials := newTestPool(2, 1)
	ctx := context.Background()
	if _, err := p.Get(ctx); err != nil {
		t.Fatal(err)
	}
	if _, err := p.Get(ctx); err != nil {
		t.Fatal(err)
	}
	short, cancel := context.WithTimeout(ctx, 20*time.Millisecond)
	defer cancel()
	c, err := p.Get(short)
	if !errors.Is(err, context.DeadlineExceeded) || c != nil {
		t.Fatalf("third Get with 2 in use: got (%v, %v), want (nil, context.DeadlineExceeded)", c, err)
	}
	if dials.Load() != 2 {
		t.Fatalf("dials = %d, want 2", dials.Load())
	}
}

func TestReuseIdle(t *testing.T) {
	p, dials := newTestPool(2, 1)
	ctx := context.Background()
	a, _ := p.Get(ctx)
	p.Put(a)
	b, _ := p.Get(ctx)
	if b != a {
		t.Fatalf("Get after Put returned a new connection (%v), want the idle one (%v)", b, a)
	}
	if dials.Load() != 1 {
		t.Fatalf("dials = %d, want 1", dials.Load())
	}
}

func TestWaiterGetsReleasedConn(t *testing.T) {
	p, _ := newTestPool(1, 1)
	ctx := context.Background()
	a, _ := p.Get(ctx)
	got := make(chan *Conn, 1)
	go func() {
		c, err := p.Get(ctx)
		if err != nil {
			t.Error(err)
		}
		got <- c
	}()
	select {
	case c := <-got:
		t.Fatalf("Get returned %v while the only connection was in use", c)
	case <-time.After(30 * time.Millisecond):
	}
	p.Put(a)
	select {
	case c := <-got:
		if c != a {
			t.Fatalf("waiter got %v, want the released connection %v", c, a)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("waiter was not unblocked by Put")
	}
}

func TestMaxIdleDiscardsExtras(t *testing.T) {
	p, dials := newTestPool(3, 1)
	ctx := context.Background()
	a, _ := p.Get(ctx)
	b, _ := p.Get(ctx)
	p.Put(a)
	p.Put(b) // idle list is full: b is discarded
	x, _ := p.Get(ctx)
	y, _ := p.Get(ctx)
	if x != a {
		t.Fatalf("first Get = %v, want the idle connection %v", x, a)
	}
	if y == b {
		t.Fatal("a discarded connection was reused")
	}
	if dials.Load() != 3 {
		t.Fatalf("dials = %d, want 3", dials.Load())
	}
}` },
      expectedOutputDescription: 'All four pool tests pass.',
    },
  ],
  summary: [
    '*sql.DB is a pool whose defaults are unlimited open connections and 2 idle ones; set all four limits explicitly.',
    'When MaxOpenConns are in use, callers wait; only their context bounds the wait.',
    'Size from the database down: instances × MaxOpenConns must fit max_connections minus headroom; Little\'s law estimates need.',
    'Keep MaxIdleConns close to MaxOpenConns to avoid churn; use ConnMaxIdleTime and ConnMaxLifetime to shrink and rotate.',
    'Watch db.Stats(): waits mean held or slow connections, MaxIdleClosed growth means churn.',
  ],
  furtherReading: [
    { title: 'Go docs: Managing connections', url: 'https://go.dev/doc/database/manage-connections', kind: 'official' },
    { title: 'Package database/sql: DB.SetMaxOpenConns', url: 'https://pkg.go.dev/database/sql#DB.SetMaxOpenConns', kind: 'package' },
    { title: 'Package database/sql: DBStats', url: 'https://pkg.go.dev/database/sql#DBStats', kind: 'package' },
    { title: 'PostgreSQL docs: max_connections', url: 'https://www.postgresql.org/docs/current/runtime-config-connection.html', kind: 'official' },
    { title: 'PgBouncer', url: 'https://www.pgbouncer.org/', kind: 'official' },
  ],
  glossary: ['context', 'buffered-channel', 'select', 'semaphore', 'sd-connection-pool', 'sd-littles-law'],
  thinking: {
    model:
      'A pool is a queue in front of a scarce resource. Requests wait for a connection; a connection is busy for as long as a query or transaction holds it. Little\'s law ties them together: connections needed is about request rate times how long each one holds a connection.',
    questions: [
      'How many connections can the database accept, and how many instances share that budget?',
      'How long is a connection held per request, on average and at the tail?',
      'When the pool is full, how long will a caller wait, and what bounds that wait?',
      'Are waits caused by too few connections or by connections held too long?',
      'Are connections being closed and reopened constantly (churn)?',
    ],
    approach: [
      'Start from the database limit: max_connections minus headroom, divided by the number of instances.',
      'Estimate need with Little\'s law from peak rate and per-request hold time; check it fits the budget.',
      'Set all four limits explicitly, with MaxIdleConns close to MaxOpenConns.',
      'Put a deadline on every query context so pool waits are bounded.',
      'Watch db.Stats: WaitCount and WaitDuration for exhaustion, MaxIdleClosed for churn.',
    ],
    rulesOfThumb: [
      'Bigger is not better: past the database\'s CPU count, more connections mostly add contention.',
      'If waits rise, first look for held connections (leaked rows, long transactions) before raising the limit.',
      'Remember autoscaling: twice the instances means twice the connections.',
    ],
    misconceptions: [
      {
        myth: 'The default pool settings are safe.',
        reality: 'MaxOpenConns defaults to unlimited, so a traffic spike can open more connections than the database allows.',
      },
    ],
    models: ['everything-is-a-queue', 'estimate-first', 'find-the-bottleneck'],
  },
}
