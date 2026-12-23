/**
 * Go snippets shown next to each scenario. Each is a complete file that compiles
 * against the standard library only (database/sql; the PostgreSQL driver is
 * registered by a blank import in a real program, e.g. github.com/jackc/pgx/v5/stdlib).
 * Verified with the pinned toolchain: see the lab's report / scripts in the scratchpad.
 */
export const GO = {
  sqlExecution: {
    title: 'Query with placeholders, scan rows, inspect the plan',
    code: `package store

import (
	"context"
	"database/sql"
	"fmt"
	"strings"
)

type User struct {
	ID   int64
	Name string
	Age  int
}

// UsersInCity uses placeholders ($1, $2): never build SQL with string concatenation.
func UsersInCity(ctx context.Context, db *sql.DB, city string, age int) ([]User, error) {
	rows, err := db.QueryContext(ctx,
		\`SELECT id, name, age FROM users WHERE city = $1 AND age = $2\`, city, age)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []User
	for rows.Next() {
		var u User
		if err := rows.Scan(&u.ID, &u.Name, &u.Age); err != nil {
			return nil, err
		}
		out = append(out, u)
	}
	return out, rows.Err() // errors during iteration surface here
}

// Explain returns PostgreSQL's plan text for a query (one row per plan line).
func Explain(ctx context.Context, db *sql.DB, query string, args ...any) (string, error) {
	rows, err := db.QueryContext(ctx, "EXPLAIN (ANALYZE, BUFFERS) "+query, args...)
	if err != nil {
		return "", err
	}
	defer rows.Close()
	var b strings.Builder
	for rows.Next() {
		var line string
		if err := rows.Scan(&line); err != nil {
			return "", err
		}
		fmt.Fprintln(&b, line)
	}
	return b.String(), rows.Err()
}
`,
  },
  indexBtree: {
    title: 'Create an index without blocking writes',
    code: `package store

import (
	"context"
	"database/sql"
)

// AddCityAgeIndex builds a compound B-tree index. CONCURRENTLY avoids blocking
// writes while it builds, but it cannot run inside a transaction block, so use
// db.ExecContext (not a *sql.Tx). If it fails it leaves an INVALID index behind
// that must be dropped before retrying.
func AddCityAgeIndex(ctx context.Context, db *sql.DB) error {
	_, err := db.ExecContext(ctx,
		\`CREATE INDEX CONCURRENTLY IF NOT EXISTS users_city_age ON users (city, age)\`)
	return err
}

// UsersByAgeRange is a range scan: the planner can walk the index leaves in order.
func UsersByAgeRange(ctx context.Context, db *sql.DB, city string, lo, hi int) (int, error) {
	var n int
	err := db.QueryRowContext(ctx,
		\`SELECT count(*) FROM users WHERE city = $1 AND age BETWEEN $2 AND $3\`,
		city, lo, hi).Scan(&n)
	return n, err
}
`,
  },
  transactions: {
    title: 'A transfer in one transaction (commit or roll back)',
    code: `package bank

import (
	"context"
	"database/sql"
	"errors"
)

var ErrInsufficientFunds = errors.New("insufficient funds")

func Transfer(ctx context.Context, db *sql.DB, from, to int64, amount int) (err error) {
	tx, err := db.BeginTx(ctx, nil) // default isolation (READ COMMITTED in PostgreSQL)
	if err != nil {
		return err
	}
	// Rollback is a no-op after a successful Commit, so always defer it.
	defer tx.Rollback()

	var balance int
	err = tx.QueryRowContext(ctx,
		\`UPDATE accounts SET balance = balance - $1 WHERE id = $2 RETURNING balance\`,
		amount, from).Scan(&balance)
	if err != nil {
		return err
	}
	if balance < 0 {
		return ErrInsufficientFunds // deferred Rollback undoes the debit
	}
	if _, err = tx.ExecContext(ctx,
		\`UPDATE accounts SET balance = balance + $1 WHERE id = $2\`, amount, to); err != nil {
		return err
	}
	return tx.Commit() // both updates become visible together
}
`,
  },
  isolation: {
    title: 'Serializable transaction with retry on SQLSTATE 40001',
    code: `package oncall

import (
	"context"
	"database/sql"
	"errors"
)

// sqlState extracts the SQLSTATE code. pgx (*pgconn.PgError) and lib/pq (*pq.Error)
// both have a SQLState() method, so no driver import is needed here.
func sqlState(err error) string {
	var e interface{ SQLState() string }
	if errors.As(err, &e) {
		return e.SQLState()
	}
	return ""
}

// retryable: serialization_failure (40001) and deadlock_detected (40P01).
func retryable(err error) bool {
	s := sqlState(err)
	return s == "40001" || s == "40P01"
}

// GoOffCall lets a doctor leave only if someone else stays on call.
// Under SERIALIZABLE, the write-skew race makes one transaction fail with 40001.
func GoOffCall(ctx context.Context, db *sql.DB, name string) error {
	for attempt := 0; ; attempt++ {
		err := func() error {
			tx, err := db.BeginTx(ctx, &sql.TxOptions{Isolation: sql.LevelSerializable})
			if err != nil {
				return err
			}
			defer tx.Rollback()
			var onCall int
			if err := tx.QueryRowContext(ctx,
				\`SELECT count(*) FROM doctors WHERE on_call\`).Scan(&onCall); err != nil {
				return err
			}
			if onCall < 2 {
				return errors.New("cannot leave: you are the last doctor on call")
			}
			if _, err := tx.ExecContext(ctx,
				\`UPDATE doctors SET on_call = false WHERE name = $1\`, name); err != nil {
				return err
			}
			return tx.Commit() // SSI may report 40001 here, at commit
		}()
		if err == nil || !retryable(err) || attempt == 4 {
			return err
		}
		// retry the WHOLE transaction: its earlier reads are no longer valid
	}
}
`,
  },
  mvcc: {
    title: 'Look at row versions and dead tuples from Go',
    code: `package inspect

import (
	"context"
	"database/sql"
	"fmt"
)

// Versions prints PostgreSQL's system columns for one row: ctid (page,slot),
// xmin (creating transaction) and xmax (deleting/locking transaction).
func Versions(ctx context.Context, db *sql.DB, id int64) error {
	var ctid, xmin, xmax string
	var balance int
	err := db.QueryRowContext(ctx,
		\`SELECT ctid::text, xmin::text, xmax::text, balance FROM accounts WHERE id = $1\`,
		id).Scan(&ctid, &xmin, &xmax, &balance)
	if err != nil {
		return err
	}
	fmt.Printf("ctid=%s xmin=%s xmax=%s balance=%d\\n", ctid, xmin, xmax, balance)
	return nil
}

// DeadTuples reads the statistics views to spot tables that need VACUUM.
func DeadTuples(ctx context.Context, db *sql.DB) (map[string]int64, error) {
	rows, err := db.QueryContext(ctx,
		\`SELECT relname, n_dead_tup FROM pg_stat_user_tables ORDER BY n_dead_tup DESC\`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string]int64{}
	for rows.Next() {
		var name string
		var dead int64
		if err := rows.Scan(&name, &dead); err != nil {
			return nil, err
		}
		out[name] = dead
	}
	return out, rows.Err()
}
`,
  },
  rowLocking: {
    title: 'Read-modify-write safely with SELECT … FOR UPDATE',
    code: `package bank

import (
	"context"
	"database/sql"
)

// AddInterest reads, computes in Go, and writes back. FOR UPDATE locks the row
// at read time so a concurrent AddInterest waits instead of losing an update.
func AddInterest(ctx context.Context, db *sql.DB, id int64, pct int) error {
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()

	var balance int
	if err := tx.QueryRowContext(ctx,
		\`SELECT balance FROM accounts WHERE id = $1 FOR UPDATE\`, id).Scan(&balance); err != nil {
		return err
	}
	balance += balance * pct / 100 // arbitrary Go logic between read and write
	if _, err := tx.ExecContext(ctx,
		\`UPDATE accounts SET balance = $1 WHERE id = $2\`, balance, id); err != nil {
		return err
	}
	return tx.Commit() // releases the row lock
}

// Deposit needs no explicit lock: the database computes balance + $1 on the
// latest committed version of the row.
func Deposit(ctx context.Context, db *sql.DB, id int64, amount int) error {
	_, err := db.ExecContext(ctx,
		\`UPDATE accounts SET balance = balance + $1 WHERE id = $2\`, amount, id)
	return err
}
`,
  },
  deadlock: {
    title: 'Lock in a consistent order and retry on 40P01',
    code: `package bank

import (
	"context"
	"database/sql"
	"errors"
)

func isDeadlock(err error) bool {
	var e interface{ SQLState() string }
	return errors.As(err, &e) && e.SQLState() == "40P01"
}

// Move locks both rows in ascending id order, whatever the transfer direction,
// so two opposite transfers queue up instead of deadlocking.
func Move(ctx context.Context, db *sql.DB, from, to int64, amount int) error {
	lo, hi := from, to
	if lo > hi {
		lo, hi = hi, lo
	}
	for attempt := 0; ; attempt++ {
		err := func() error {
			tx, err := db.BeginTx(ctx, nil)
			if err != nil {
				return err
			}
			defer tx.Rollback()
			rows, err := tx.QueryContext(ctx,
				\`SELECT id FROM accounts WHERE id IN ($1, $2) ORDER BY id FOR UPDATE\`, lo, hi)
			if err != nil {
				return err
			}
			rows.Close()
			if _, err := tx.ExecContext(ctx,
				\`UPDATE accounts SET balance = balance - $1 WHERE id = $2\`, amount, from); err != nil {
				return err
			}
			if _, err := tx.ExecContext(ctx,
				\`UPDATE accounts SET balance = balance + $1 WHERE id = $2\`, amount, to); err != nil {
				return err
			}
			return tx.Commit()
		}()
		if err == nil || !isDeadlock(err) || attempt == 2 {
			return err // ordered locking makes deadlocks rare; retry as a safety net
		}
	}
}
`,
  },
  growth: {
    title: 'Measure a query and check index usage',
    code: `package perf

import (
	"context"
	"database/sql"
	"time"
)

type IndexUse struct {
	Index string
	Scans int64
	Size  string
}

// Time runs a query and reports how long it took (end to end, including network).
func Time(ctx context.Context, db *sql.DB, query string, args ...any) (time.Duration, error) {
	start := time.Now()
	rows, err := db.QueryContext(ctx, query, args...)
	if err != nil {
		return 0, err
	}
	for rows.Next() {
	}
	rows.Close()
	return time.Since(start), rows.Err()
}

// Indexes lists how often each index was used and how big it is. Unused indexes
// still cost a write on every INSERT.
func Indexes(ctx context.Context, db *sql.DB, table string) ([]IndexUse, error) {
	rows, err := db.QueryContext(ctx, \`
		SELECT indexrelname, idx_scan, pg_size_pretty(pg_relation_size(indexrelid))
		FROM pg_stat_user_indexes WHERE relname = $1 ORDER BY idx_scan\`, table)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []IndexUse
	for rows.Next() {
		var u IndexUse
		if err := rows.Scan(&u.Index, &u.Scans, &u.Size); err != nil {
			return nil, err
		}
		out = append(out, u)
	}
	return out, rows.Err()
}
`,
  },
  replication: {
    title: 'Route reads to a replica only once it has caught up',
    code: `package router

import (
	"context"
	"database/sql"
)

type DB struct {
	Primary *sql.DB
	Replica *sql.DB
}

// Write commits on the primary and returns the WAL position (LSN) after the commit.
func (d *DB) Write(ctx context.Context, query string, args ...any) (lsn string, err error) {
	if _, err = d.Primary.ExecContext(ctx, query, args...); err != nil {
		return "", err
	}
	err = d.Primary.QueryRowContext(ctx, \`SELECT pg_current_wal_lsn()::text\`).Scan(&lsn)
	return lsn, err
}

// ReaderFor returns the replica if it has replayed at least minLSN (read-your-writes),
// otherwise the primary. Pass "" when stale reads are acceptable.
func (d *DB) ReaderFor(ctx context.Context, minLSN string) *sql.DB {
	if minLSN == "" {
		return d.Replica
	}
	var caughtUp bool
	err := d.Replica.QueryRowContext(ctx,
		\`SELECT pg_last_wal_replay_lsn() >= $1::pg_lsn\`, minLSN).Scan(&caughtUp)
	if err != nil || !caughtUp {
		return d.Primary
	}
	return d.Replica
}
`,
  },
  sharding: {
    title: 'A hash-sharded router with scatter-gather',
    code: `package shard

import (
	"context"
	"database/sql"
	"hash/fnv"
	"strconv"
	"sync"
)

type Router struct{ Shards []*sql.DB }

// For picks the shard that owns a user id (hash partitioning).
func (r *Router) For(userID int64) *sql.DB {
	h := fnv.New32a()
	h.Write([]byte(strconv.FormatInt(userID, 10)))
	return r.Shards[h.Sum32()%uint32(len(r.Shards))]
}

// CountAll is a scatter-gather query: it fans out to every shard in parallel,
// so its latency is the slowest shard's.
func (r *Router) CountAll(ctx context.Context, query string, args ...any) (int64, error) {
	var (
		wg    sync.WaitGroup
		mu    sync.Mutex
		total int64
		first error
	)
	for _, db := range r.Shards {
		wg.Add(1)
		go func(db *sql.DB) {
			defer wg.Done()
			var n int64
			err := db.QueryRowContext(ctx, query, args...).Scan(&n)
			mu.Lock()
			defer mu.Unlock()
			if err != nil && first == nil {
				first = err
			}
			total += n
		}(db)
	}
	wg.Wait()
	return total, first
}
`,
  },
  pool: {
    title: 'Size and observe database/sql’s pool',
    code: `package app

import (
	"database/sql"
	"log"
	"time"
)

// ConfigurePool keeps this process well under the server's max_connections.
// With N app instances, N × maxOpen must stay below max_connections
// (minus superuser_reserved_connections and other clients).
func ConfigurePool(db *sql.DB, maxOpen int) {
	db.SetMaxOpenConns(maxOpen)             // hard cap; extra queries wait in a queue
	db.SetMaxIdleConns(maxOpen)             // keep warm connections for reuse
	db.SetConnMaxLifetime(30 * time.Minute) // recycle (helps with failover / load balancers)
	db.SetConnMaxIdleTime(5 * time.Minute)
}

// LogPoolStats shows queueing: WaitCount and WaitDuration grow when the pool is too small
// (or queries are too slow).
func LogPoolStats(db *sql.DB) {
	s := db.Stats()
	log.Printf("open=%d inUse=%d idle=%d waitCount=%d waitDuration=%s",
		s.OpenConnections, s.InUse, s.Idle, s.WaitCount, s.WaitDuration)
}
`,
  },
  caching: {
    title: 'Cache-aside with request coalescing',
    code: `package cache

import (
	"context"
	"database/sql"
	"sync"
	"time"
)

type entry struct {
	val     string
	expires time.Time
}

type call struct {
	done chan struct{}
	val  string
	err  error
}

// Products is a cache-aside reader: cache first, database on a miss.
// Concurrent misses for the same key share ONE database query (no thundering herd).
type Products struct {
	DB  *sql.DB
	TTL time.Duration

	mu       sync.Mutex
	items    map[int64]entry
	inflight map[int64]*call
}

func (p *Products) Name(ctx context.Context, id int64) (string, error) {
	p.mu.Lock()
	if p.items == nil {
		p.items, p.inflight = map[int64]entry{}, map[int64]*call{}
	}
	if e, ok := p.items[id]; ok && time.Now().Before(e.expires) {
		p.mu.Unlock()
		return e.val, nil // hit
	}
	if c, ok := p.inflight[id]; ok { // someone is already loading it
		p.mu.Unlock()
		<-c.done
		return c.val, c.err
	}
	c := &call{done: make(chan struct{})}
	p.inflight[id] = c
	p.mu.Unlock()

	c.err = p.DB.QueryRowContext(ctx, \`SELECT name FROM products WHERE id = $1\`, id).Scan(&c.val)

	p.mu.Lock()
	if c.err == nil {
		p.items[id] = entry{c.val, time.Now().Add(p.TTL)}
	}
	delete(p.inflight, id)
	p.mu.Unlock()
	close(c.done)
	return c.val, c.err
}

// Rename writes to the database first, then invalidates the cache entry.
func (p *Products) Rename(ctx context.Context, id int64, name string) error {
	if _, err := p.DB.ExecContext(ctx, \`UPDATE products SET name = $1 WHERE id = $2\`, name, id); err != nil {
		return err
	}
	p.mu.Lock()
	delete(p.items, id)
	p.mu.Unlock()
	return nil
}
`,
  },
}
