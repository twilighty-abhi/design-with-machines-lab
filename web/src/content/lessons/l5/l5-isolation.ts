import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l5b.ts'

export const lesson: Lesson = {
  id: 'l5-isolation',
  moduleId: 'l5-m18-transactions',
  title: 'Isolation levels and concurrency',
  minutes: 14,
  objectives: [
    'Name the anomalies concurrent transactions can cause: lost updates, non-repeatable reads, phantoms, write skew',
    'Describe what PostgreSQL\'s Read Committed, Repeatable Read and Serializable levels allow',
    'Prevent lost updates with atomic updates, SELECT ... FOR UPDATE or version columns',
    'Select an isolation level from Go with sql.TxOptions',
    'Retry transactions that fail with serialization failures (40001) or deadlocks (40P01)',
  ],
  skills: ['backend', 'databases', 'concurrency'],
  intro: md(
    "Transactions are atomic, but they are not automatically **isolated** from each other. Two requests that each read a balance, subtract, and write it back can both succeed and lose one of the updates, inside perfectly valid transactions. How much one transaction can see of another's work is set by its **isolation level**.",
    "Stronger levels prevent more anomalies but make the database abort transactions it can't order safely, so your code must be ready to **retry**. Weaker levels never abort for that reason, but leave some races for you to handle with locks or carefully written statements. This is the database version of the data races you met with goroutines: concurrent access to shared state, needing either locks or conflict detection.",
  ),
  analogy: md(
    "Two clerks update the same paper ledger. At **Read Committed**, each glance at the ledger shows the latest finished entries, but between your reading and your writing someone may have changed the line. At **Repeatable Read**, each clerk works from a photocopy taken when they started, and the head clerk refuses to file a copy whose lines were changed meanwhile. At **Serializable**, the head clerk also checks that the final result matches doing the clerks' work one after another, and sends anyone back who would break that.",
  ),
  visual: {
    spec: { kind: 'dblab', props: { scenario: 'isolation-levels' } },
    caption: md(
      "Two sessions run interleaved statements against a simulated database. Switch the isolation level and replay: watch which reads change mid-transaction, and where the engine raises a serialization error instead of letting an anomaly through. This is a model of PostgreSQL's MVCC behavior, not the real server.",
    ),
  },
  moreVisuals: [
    {
      spec: { kind: 'dblab', props: { scenario: 'row-locking' } },
      caption: md(
        "Row locks in action: `SELECT ... FOR UPDATE` makes the second session wait until the first commits, turning a read-modify-write race into a queue. Try `SKIP LOCKED` and `NOWAIT` to see the alternatives used by job queues and latency-sensitive paths.",
      ),
    },
  ],
  internals: md(
    "### The anomalies",
    "- **Dirty read**: seeing another transaction's uncommitted changes. PostgreSQL never allows it.\n- **Non-repeatable read**: reading the same row twice in a transaction and getting different values, because someone committed in between.\n- **Phantom**: re-running a query and getting a different **set** of rows.\n- **Lost update**: two read-modify-write cycles interleave and one overwrites the other.\n- **Write skew**: two transactions read overlapping data, each writes a different row, and together they break an invariant (\"at least one doctor on call\").",
    "### PostgreSQL's levels",
    "- **Read Committed** (the default): each **statement** sees data committed before it started. Non-repeatable reads, phantoms, lost updates (with read-then-write in application code) and write skew are possible. Single statements like `UPDATE accounts SET balance = balance - 10` are still safe: a concurrent update to the same row makes the second one wait and then re-check its `WHERE` against the new row version.\n- **Repeatable Read**: the whole **transaction** sees one snapshot, taken at its first statement. If it tries to update a row that someone else changed and committed after the snapshot, it fails with `40001 could not serialize access due to concurrent update`. PostgreSQL's implementation also prevents phantoms, but write skew remains possible.\n- **Serializable**: Serializable Snapshot Isolation (SSI). The result is guaranteed to equal *some* serial order of the committed transactions; when PostgreSQL detects a dangerous pattern it aborts one transaction with `40001`, at any statement or at commit.\n- `READ UNCOMMITTED` is accepted but behaves like Read Committed.",
    "### From Go",
    fence(`tx, err := db.BeginTx(ctx, &sql.TxOptions{Isolation: sql.LevelSerializable})
// or a read-only snapshot for a consistent report:
tx, err := db.BeginTx(ctx, &sql.TxOptions{Isolation: sql.LevelRepeatableRead, ReadOnly: true})`),
    "`database/sql` defines levels from `LevelDefault` to `LevelLinearizable`; the driver translates them, and returns an error for a level the database doesn't support.",
    "### Fixing lost updates at Read Committed",
    fence(`-- 1. Let the database do the arithmetic (best when it fits):
UPDATE accounts SET balance = balance - $1 WHERE id = $2 AND balance >= $1;

-- 2. Pessimistic: lock the row, then read-modify-write in Go
SELECT balance FROM accounts WHERE id = $1 FOR UPDATE;
UPDATE accounts SET balance = $1 WHERE id = $2;

-- 3. Optimistic: a version column; 0 rows affected means someone else won
UPDATE documents SET body = $1, version = version + 1 WHERE id = $2 AND version = $3;`, 'sql'),
    "`FOR UPDATE` blocks other writers and other `FOR UPDATE` readers of that row until commit. `FOR UPDATE NOWAIT` fails immediately instead of waiting, and `SKIP LOCKED` skips locked rows (the basis of database job queues). Optimistic versioning holds no locks and suits low-contention edits, such as two people editing the same document.",
  ),
  deepDive: md(
    "### Retrying correctly",
    "A transaction that fails with `40001` (serialization_failure) or `40P01` (deadlock_detected) did nothing; running the **whole** transaction again, from `BEGIN`, is safe and usually succeeds. Retry the unit of work, not the failed statement, because earlier reads in the transaction may be stale. Put the retry outside `withTx`:",
    fence(`err := withRetry(ctx, 5, func(ctx context.Context) error {
	return withTx(ctx, db, func(tx *sql.Tx) error {
		return transfer(ctx, tx, from, to, amount)
	})
})`),
    "Everything inside must be safe to repeat: no emails sent, no external charges, no in-memory side effects that survive a failed attempt. Use exponential backoff with jitter so contending transactions don't collide again in lockstep, and cap the attempts.",
    "### Deadlocks",
    "Two transactions locking the same rows in opposite orders (A locks 1 then 2, B locks 2 then 1) wait on each other forever. PostgreSQL detects this after `deadlock_timeout` (1 s by default) and aborts one with `40P01`. Prevent most deadlocks by locking rows in a consistent order, e.g. always by ascending id when transferring between two accounts.",
    "### Choosing a level",
    "Read Committed plus atomic statements, row locks and constraints covers most web workloads. Use Serializable when invariants span multiple rows and are hard to express as constraints or locks (scheduling, quotas, double-booking), and make retries part of the design. Use Repeatable Read, read-only, for consistent multi-query reports.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"context"
	"errors"
	"fmt"
	"time"
)

// pgError stands in for *pgconn.PgError, which also has a SQLState method.
type pgError struct{ code, msg string }

func (e *pgError) Error() string    { return e.msg + " (SQLSTATE " + e.code + ")" }
func (e *pgError) SQLState() string { return e.code }

// retryable reports whether the whole transaction should be run again.
func retryable(err error) bool {
	var s interface{ SQLState() string }
	if !errors.As(err, &s) {
		return false
	}
	switch s.SQLState() {
	case "40001", // serialization_failure
		"40P01": // deadlock_detected
		return true
	}
	return false
}

// withRetry runs fn (typically: a complete withTx call) until it succeeds,
// fails with a non-retryable error, or runs out of attempts.
func withRetry(ctx context.Context, attempts int, fn func(context.Context) error) error {
	backoff := 10 * time.Millisecond
	for i := 1; ; i++ {
		err := fn(ctx)
		if err == nil || !retryable(err) || i == attempts {
			return err
		}
		fmt.Printf("  attempt %d failed (%v), retrying in %v\\n", i, err, backoff)
		select {
		case <-time.After(backoff):
		case <-ctx.Done():
			return ctx.Err()
		}
		backoff *= 2 // add random jitter in production
	}
}

func main() {
	ctx := context.Background()
	conflict := &pgError{"40001", "could not serialize access due to concurrent update"}

	// Fails twice under contention, then commits.
	calls := 0
	err := withRetry(ctx, 5, func(ctx context.Context) error {
		calls++
		if calls < 3 {
			return fmt.Errorf("transfer: %w", conflict)
		}
		return nil
	})
	fmt.Println("result:", err, "after", calls, "attempts")

	// A unique violation will fail the same way every time: no retry.
	calls = 0
	err = withRetry(ctx, 5, func(ctx context.Context) error {
		calls++
		return &pgError{"23505", \`duplicate key value violates unique constraint "users_email_key"\`}
	})
	fmt.Println("result:", err, "after", calls, "attempt")

	// Deadlocks every time: give up after the attempt budget.
	calls = 0
	err = withRetry(ctx, 3, func(ctx context.Context) error {
		calls++
		return &pgError{"40P01", "deadlock detected"}
	})
	fmt.Println("result:", err, "after", calls, "attempts")
}`,
    expectedOutput: `  attempt 1 failed (transfer: could not serialize access due to concurrent update (SQLSTATE 40001)), retrying in 10ms
  attempt 2 failed (transfer: could not serialize access due to concurrent update (SQLSTATE 40001)), retrying in 20ms
result: <nil> after 3 attempts
result: duplicate key value violates unique constraint "users_email_key" (SQLSTATE 23505) after 1 attempt
  attempt 1 failed (deadlock detected (SQLSTATE 40P01)), retrying in 10ms
  attempt 2 failed (deadlock detected (SQLSTATE 40P01)), retrying in 20ms
result: deadlock detected (SQLSTATE 40P01) after 3 attempts`,
  },
  walkthrough: [
    { lines: [10, 14], text: "A stand-in for `*pgconn.PgError`. The method that matters is `SQLState() string`; pgx's error type has it, so code can detect it without importing pgx." },
    { lines: [16, 28], text: "`errors.As` with a pointer to an **interface** type finds any error in the chain that has a `SQLState` method, even through `fmt.Errorf(\"...: %w\")` wrapping. Only serialization failures and deadlocks are retryable." },
    { lines: [30, 46], text: "The retry loop calls `fn` (in real code: a complete `withTx`), returns on success, on a non-retryable error or when attempts run out, and otherwise waits with doubling backoff. The `select` lets a cancelled request stop the waiting." },
    { lines: [49, 62], text: "Simulated contention: the first two attempts hit `40001`, the third commits. Each attempt would be a fresh transaction." },
    { lines: [64, 70], text: "A unique violation is deterministic: retrying would fail identically, so it is returned after one attempt." },
    { lines: [72, 79], text: "A transaction that deadlocks every time gives up after the attempt budget and returns the last error for the caller to log and map to a 503 or 409." },
  ],
  mistakes: [
    {
      title: 'Read-modify-write in Go at Read Committed',
      wrong: `var stock int
tx.QueryRowContext(ctx, "SELECT qty FROM stock WHERE sku = $1", sku).Scan(&stock)
if stock < n {
	return ErrOutOfStock
}
tx.ExecContext(ctx, "UPDATE stock SET qty = $1 WHERE sku = $2", stock-n, sku)`,
      right: `res, err := tx.ExecContext(ctx,
	"UPDATE stock SET qty = qty - $1 WHERE sku = $2 AND qty >= $1", n, sku)
if err != nil {
	return err
}
if rows, _ := res.RowsAffected(); rows == 0 {
	return ErrOutOfStock
}`,
      explanation: "Two concurrent orders both read `qty = 1`, both pass the check, and both write `0`: two items sold, one in stock. Do the check and the change in one atomic statement, or lock the row with `SELECT ... FOR UPDATE` first.",
    },
    {
      title: 'Using Serializable without retries',
      wrong: `err := withTx(ctx, db, func(tx *sql.Tx) error { ... }) // LevelSerializable
if err != nil {
	return err // 40001 under load becomes a 500 for the user
}`,
      right: `err := withRetry(ctx, 5, func(ctx context.Context) error {
	return withTx(ctx, db, func(tx *sql.Tx) error { ... })
})`,
      explanation: "Serializable (and Repeatable Read) **expect** the application to retry `40001`. Without a retry loop, ordinary contention shows up as user-facing errors.",
    },
    {
      title: 'Retrying only the failed statement',
      wrong: `if _, err := tx.ExecContext(ctx, q, args...); isSerializationFailure(err) {
	_, err = tx.ExecContext(ctx, q, args...) // same aborted transaction
}`,
      right: `// roll back, then run the whole unit of work again in a new transaction
err := withRetry(ctx, 5, func(ctx context.Context) error {
	return withTx(ctx, db, doWork)
})`,
      explanation: "After an error PostgreSQL marks the transaction aborted and rejects every further statement (`current transaction is aborted, commands ignored until end of transaction block`). Earlier reads may also be stale. Retry from `BEGIN`.",
    },
    {
      title: 'Locking rows in inconsistent order',
      wrong: `// transfer(a, b) locks a then b; transfer(b, a) locks b then a
tx.QueryRowContext(ctx, "SELECT balance FROM accounts WHERE id = $1 FOR UPDATE", from)
tx.QueryRowContext(ctx, "SELECT balance FROM accounts WHERE id = $1 FOR UPDATE", to)`,
      right: `first, second := min(from, to), max(from, to)
tx.QueryRowContext(ctx, "SELECT balance FROM accounts WHERE id = $1 FOR UPDATE", first)
tx.QueryRowContext(ctx, "SELECT balance FROM accounts WHERE id = $1 FOR UPDATE", second)`,
      explanation: "Opposite transfers between the same two accounts each hold one lock and wait for the other: a deadlock, which PostgreSQL resolves after about a second by aborting one with `40P01`. Lock in a global order (e.g. ascending id). The `min` and `max` built-ins exist since Go 1.21.",
    },
  ],
  bestPractices: [
    "Prefer single atomic statements (`SET x = x - $1 WHERE x >= $1`) and constraints over read-modify-write in Go.",
    "Use `SELECT ... FOR UPDATE` (in a consistent order) when you must read, decide in Go, then write.",
    "Use Serializable for multi-row invariants, always together with a bounded retry loop with backoff and jitter.",
    "Retry whole transactions on `40001` and `40P01` only; keep the work inside free of external side effects.",
    "Detect SQLSTATE codes with `errors.As` and the `SQLState() string` method rather than by matching message text.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'Two Read Committed transactions run `UPDATE counters SET n = n + 1 WHERE id = 1` at the same time, starting from n = 5. What is n after both commit?',
      options: ['6: one update is lost', '7', 'One of them fails with 40001', 'It depends on which commits first'],
      answer: 1,
      explanation: "The second UPDATE waits for the first's row lock, then re-reads the committed row (n = 6) and applies `+1`. Atomic updates don't lose increments even at Read Committed; the lost-update problem comes from reading into Go and writing back a computed value.",
    },
    {
      kind: 'mcq',
      prompt: 'Which statement about PostgreSQL\'s Repeatable Read is correct?',
      options: [
        'It allows dirty reads',
        'Each statement sees a fresh snapshot',
        'The whole transaction sees one snapshot; updating a row changed concurrently since then fails with 40001',
        'It prevents write skew',
      ],
      answer: 2,
      explanation: "Repeatable Read in PostgreSQL is snapshot isolation. It prevents non-repeatable reads and phantoms but not write skew; conflicting writes abort with a serialization failure.",
    },
    {
      kind: 'findbug',
      prompt: 'This booking code sometimes double-books a room under concurrent requests (Read Committed). Click the line where the race begins.',
      code: `func book(ctx context.Context, tx *sql.Tx, room int64, day string) error {
	var taken bool
	err := tx.QueryRowContext(ctx,
		"SELECT EXISTS (SELECT 1 FROM bookings WHERE room_id = $1 AND day = $2)", room, day).Scan(&taken)
	if err != nil {
		return err
	}
	if taken {
		return ErrTaken
	}
	_, err = tx.ExecContext(ctx, "INSERT INTO bookings (room_id, day) VALUES ($1, $2)", room, day)
	return err
}`,
      bugLines: [3, 4],
      explanation: "Both transactions can run the EXISTS check before either inserts, see `false`, and insert. Add `UNIQUE (room_id, day)` and treat `23505` as `ErrTaken` (or run at Serializable with retries).",
    },
    {
      kind: 'mcq',
      prompt: 'Which errors should a transaction retry loop retry?',
      options: [
        'Any error',
        'SQLSTATE 40001 (serialization_failure) and 40P01 (deadlock_detected)',
        'SQLSTATE 23505 (unique_violation)',
        'context.DeadlineExceeded',
      ],
      answer: 1,
      explanation: "Those two mean \"the transaction lost a race and was rolled back; trying again may succeed\". Constraint violations fail the same way on every attempt, and a deadline means the caller has stopped waiting.",
    },
  ],
  exercises: [
    {
      id: 'l5-isolation-ex1',
      title: 'Retry serialization failures',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement `Retry` (and a `retryable` helper) for running a whole transaction again after a serialization failure:",
        "- Retry only when the error, or any error it wraps, has a `SQLState() string` method returning `\"40001\"` or `\"40P01\"`; return all other errors immediately.\n- Make at most `attempts` calls to `fn`; when they are used up, return the last error.\n- Between attempts call `sleep(ctx, d)` with `d` = `base`, `2*base`, `4*base`, ...; if `sleep` returns an error, return it.",
        "`sleep` is injected so the tests can record the backoffs without waiting.",
      ),
      starter: `package main

import (
	"context"
	"fmt"
	"time"
)

// SleepFunc waits for d or until ctx is done (returning ctx.Err()).
// Tests replace it so they don't really sleep.
type SleepFunc func(ctx context.Context, d time.Duration) error

func realSleep(ctx context.Context, d time.Duration) error {
	select {
	case <-time.After(d):
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}

// Retry runs fn up to attempts times. It retries only when the error (or any
// error it wraps) has a SQLState() method returning "40001" or "40P01".
// Between attempts it sleeps base, 2*base, 4*base, ... and stops early if
// the sleep returns an error. It returns nil on success, otherwise the last
// error from fn (or the sleep error).
func Retry(ctx context.Context, attempts int, base time.Duration, sleep SleepFunc, fn func(context.Context) error) error {
	// TODO: loop; stop on success, on a non-retryable error, or when attempts
	// are used up; sleep with doubling backoff between attempts.
	return fn(ctx)
}

type pgError struct{ code string }

func (e *pgError) Error() string    { return "SQLSTATE " + e.code }
func (e *pgError) SQLState() string { return e.code }

func main() {
	n := 0
	err := Retry(context.Background(), 5, 10*time.Millisecond, realSleep, func(context.Context) error {
		n++
		if n < 3 {
			return fmt.Errorf("tx: %w", &pgError{"40001"})
		}
		return nil
	})
	fmt.Println(err, n)
}`,
      solution: `package main

import (
	"context"
	"errors"
	"fmt"
	"time"
)

// SleepFunc waits for d or until ctx is done (returning ctx.Err()).
// Tests replace it so they don't really sleep.
type SleepFunc func(ctx context.Context, d time.Duration) error

func realSleep(ctx context.Context, d time.Duration) error {
	select {
	case <-time.After(d):
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}

// Retry runs fn up to attempts times. It retries only when the error (or any
// error it wraps) has a SQLState() method returning "40001" or "40P01".
// Between attempts it sleeps base, 2*base, 4*base, ... and stops early if
// the sleep returns an error. It returns nil on success, otherwise the last
// error from fn (or the sleep error).
func Retry(ctx context.Context, attempts int, base time.Duration, sleep SleepFunc, fn func(context.Context) error) error {
	backoff := base
	for i := 1; ; i++ {
		err := fn(ctx)
		if err == nil || !retryable(err) || i >= attempts {
			return err
		}
		if err := sleep(ctx, backoff); err != nil {
			return err
		}
		backoff *= 2
	}
}

func retryable(err error) bool {
	var s interface{ SQLState() string }
	if !errors.As(err, &s) {
		return false
	}
	code := s.SQLState()
	return code == "40001" || code == "40P01"
}

type pgError struct{ code string }

func (e *pgError) Error() string    { return "SQLSTATE " + e.code }
func (e *pgError) SQLState() string { return e.code }

func main() {
	n := 0
	err := Retry(context.Background(), 5, 10*time.Millisecond, realSleep, func(context.Context) error {
		n++
		if n < 3 {
			return fmt.Errorf("tx: %w", &pgError{"40001"})
		}
		return nil
	})
	fmt.Println(err, n)
}`,
      hints: [
        "`var s interface{ SQLState() string }` and `errors.As(err, &s)` find a matching error anywhere in the chain (add the `errors` import).",
        "Loop with a counter `i` from 1: return when `err == nil`, when the error isn't retryable, or when `i >= attempts`.",
        "Keep `backoff := base`, pass it to `sleep`, then `backoff *= 2`.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"context"
	"errors"
	"fmt"
	"reflect"
	"testing"
	"time"
)

type sqlErr struct{ code string }

func (e *sqlErr) Error() string    { return "SQLSTATE " + e.code }
func (e *sqlErr) SQLState() string { return e.code }

type recorder struct{ slept []time.Duration }

func (r *recorder) sleep(_ context.Context, d time.Duration) error {
	r.slept = append(r.slept, d)
	return nil
}

func failing(times int, err error) (func(context.Context) error, *int) {
	calls := 0
	return func(context.Context) error {
		calls++
		if calls <= times {
			return err
		}
		return nil
	}, &calls
}

func TestRetriesSerializationFailures(t *testing.T) {
	r := &recorder{}
	fn, calls := failing(3, fmt.Errorf("transfer: %w", &sqlErr{"40001"}))
	if err := Retry(context.Background(), 5, 10*time.Millisecond, r.sleep, fn); err != nil {
		t.Fatalf("err = %v, want nil after retries", err)
	}
	if *calls != 4 {
		t.Fatalf("fn called %d times, want 4", *calls)
	}
	want := []time.Duration{10 * time.Millisecond, 20 * time.Millisecond, 40 * time.Millisecond}
	if !reflect.DeepEqual(r.slept, want) {
		t.Fatalf("backoffs = %v, want %v", r.slept, want)
	}
}

func TestRetriesDeadlocks(t *testing.T) {
	r := &recorder{}
	fn, calls := failing(1, &sqlErr{"40P01"})
	if err := Retry(context.Background(), 3, time.Millisecond, r.sleep, fn); err != nil || *calls != 2 {
		t.Fatalf("got (%v, %d calls), want (nil, 2)", err, *calls)
	}
}

func TestDoesNotRetryOtherErrors(t *testing.T) {
	for _, e := range []error{&sqlErr{"23505"}, errors.New("connection refused")} {
		r := &recorder{}
		fn, calls := failing(10, e)
		err := Retry(context.Background(), 5, time.Millisecond, r.sleep, fn)
		if !errors.Is(err, e) || *calls != 1 || len(r.slept) != 0 {
			t.Fatalf("%v: got (%v, %d calls, %d sleeps), want the error after 1 call and no sleep", e, err, *calls, len(r.slept))
		}
	}
}

func TestGivesUpAfterAttempts(t *testing.T) {
	r := &recorder{}
	conflict := &sqlErr{"40001"}
	fn, calls := failing(100, conflict)
	err := Retry(context.Background(), 3, time.Millisecond, r.sleep, fn)
	if !errors.Is(err, conflict) || *calls != 3 || len(r.slept) != 2 {
		t.Fatalf("got (%v, %d calls, %d sleeps), want (last error, 3, 2)", err, *calls, len(r.slept))
	}
}

func TestStopsWhenSleepFails(t *testing.T) {
	fn, calls := failing(100, &sqlErr{"40001"})
	cancelled := func(context.Context, time.Duration) error { return context.Canceled }
	err := Retry(context.Background(), 5, time.Millisecond, cancelled, fn)
	if !errors.Is(err, context.Canceled) || *calls != 1 {
		t.Fatalf("got (%v, %d calls), want (context.Canceled, 1)", err, *calls)
	}
}` },
      expectedOutputDescription: 'All five retry tests pass.',
    },
  ],
  summary: [
    'Isolation levels decide which concurrency anomalies are possible; PostgreSQL defaults to Read Committed and never allows dirty reads.',
    'Repeatable Read gives a transaction-wide snapshot; Serializable guarantees a serial-equivalent result; both abort with 40001 on conflicts.',
    'Lost updates come from read-modify-write in application code: use atomic updates, FOR UPDATE, or version columns.',
    'Choose levels in Go with sql.TxOptions{Isolation: ...}.',
    'Retry whole transactions on 40001 and 40P01 with bounded, jittered backoff; lock rows in a consistent order to avoid deadlocks.',
  ],
  furtherReading: [
    { title: 'PostgreSQL docs: Transaction isolation', url: 'https://www.postgresql.org/docs/current/transaction-iso.html', kind: 'official' },
    { title: 'PostgreSQL docs: Explicit locking (row-level locks)', url: 'https://www.postgresql.org/docs/current/explicit-locking.html', kind: 'official' },
    { title: 'Package database/sql: IsolationLevel', url: 'https://pkg.go.dev/database/sql#IsolationLevel', kind: 'package' },
    { title: 'A Critique of ANSI SQL Isolation Levels (Berenson et al., 1995)', url: 'https://arxiv.org/abs/cs/0701157', kind: 'book', note: 'The paper that defined snapshot isolation and write skew.' },
  ],
  glossary: ['errors-as', 'data-race', 'deadlock', 'context', 'sd-isolation-level', 'sd-snapshot-isolation', 'sd-write-skew', 'sd-serialization-failure'],
  thinking: {
    model:
      'Picture two transactions running side by side, each reading and writing the same rows. An isolation level is a promise about which interleavings you can see. Most real bugs are a read in Go followed by a write based on it, while someone else changed the row in between.',
    questions: [
      'Does this code read a value, decide in Go, and then write based on it?',
      'What would happen if another request did the same thing at the same moment?',
      'Is the invariant about one row (lost update) or across rows (write skew)?',
      'Which level does the database default to, and what does it allow?',
      'If the database aborts my transaction, does my code retry the whole thing?',
    ],
    approach: [
      'Find each read-modify-write and play two copies of it interleaved, step by step.',
      'Prefer making it one atomic statement (UPDATE ... SET n = n - 1 WHERE n > 0).',
      'If you must read first, lock the row (FOR UPDATE) or use a version column and check it on write.',
      'For invariants across rows, use Serializable or an explicit lock, and retry on 40001 and 40P01.',
      'Retry the whole transaction with bounded, jittered backoff, and lock rows in a consistent order.',
    ],
    rulesOfThumb: [
      'An atomic UPDATE beats any locking scheme when it can express the rule.',
      'Higher isolation is not free: it means more aborts to retry.',
      'Every place you use Serializable or Repeatable Read needs a retry loop.',
    ],
    misconceptions: [
      {
        myth: 'Wrapping it in a transaction makes read-then-write safe.',
        reality: 'At Read Committed, two transactions can read the same value and both write, losing one update.',
      },
      {
        myth: 'Serializable means transactions run one at a time.',
        reality: 'They run concurrently; the database aborts some so the result equals some serial order.',
      },
    ],
    models: ['run-it-in-your-head', 'invariants-first', 'coordination-is-expensive'],
  },
}
