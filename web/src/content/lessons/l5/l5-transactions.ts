import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l5b.ts'

export const lesson: Lesson = {
  id: 'l5-transactions',
  moduleId: 'l5-m18-transactions',
  title: 'Transactions in Go',
  minutes: 14,
  objectives: [
    'Explain what atomicity buys you for multi-statement changes',
    'Use db.BeginTx, tx.Commit and the defer tx.Rollback() idiom correctly',
    'Run every statement of a transaction on the *sql.Tx, not on the *sql.DB',
    'Write a withTx helper that commits on success and rolls back on error or panic',
    'Keep transactions short and free of external calls',
  ],
  skills: ['backend', 'databases'],
  intro: md(
    "A transaction groups statements so they succeed or fail **together**. Moving money debits one account and credits another; creating an order inserts the order, its lines and a stock reservation. If the process crashes or a statement fails halfway, a transaction guarantees the database never shows the half-done state: either every change is committed, or none is.",
    "In Go, `db.BeginTx(ctx, opts)` starts a transaction and returns a `*sql.Tx`. You run statements on the `Tx`, then call `Commit` or `Rollback`. Under the hood, the `Tx` **pins one connection** from the pool for its whole life, because a transaction is a property of a database session.",
    "The idiomatic pattern, `defer tx.Rollback()` right after `BeginTx`, guarantees cleanup on every path: early returns, errors and panics. Wrapping that pattern in a small `withTx` helper removes the boilerplate from business code.",
  ),
  analogy: md(
    "A transaction is a shopping basket at the till. You can add and remove items (statements), but nothing leaves the shop until you pay (commit). If your card is declined (an error), the whole basket goes back on the shelves (rollback); you never walk out with half of it. And while you stand at the till, that till is yours: hold it for an hour and the queue behind you grows.",
  ),
  visual: {
    spec: { kind: 'db', props: { scenario: 'transaction' } },
    caption: md(
      "A conceptual simulation of a transaction in `database/sql`: `BeginTx` takes a connection out of the pool, each statement runs on that same connection, and `Commit` or `Rollback` ends the transaction and returns the connection. Step through a failing statement and see that the earlier statements' changes disappear with the rollback.",
    ),
  },
  internals: md(
    "### The API",
    fence(`tx, err := db.BeginTx(ctx, nil) // nil: driver's default isolation, read-write
if err != nil {
	return err
}
defer tx.Rollback() // returns sql.ErrTxDone after Commit: harmless

if _, err := tx.ExecContext(ctx, q1, a, b); err != nil {
	return err // deferred Rollback undoes everything so far
}
if _, err := tx.ExecContext(ctx, q2, c); err != nil {
	return err
}
return tx.Commit()`),
    "**API guarantees** (documented by `database/sql`):\n- A `Tx` is bound to one connection until `Commit` or `Rollback`. Its methods (`ExecContext`, `QueryContext`, `QueryRowContext`, `PrepareContext`, `StmtContext`) all run on that connection.\n- After `Commit` or `Rollback`, every further operation on the `Tx`, including a second `Rollback`, returns `sql.ErrTxDone`. That is what makes `defer tx.Rollback()` safe.\n- If the context passed to `BeginTx` is cancelled before `Commit`, `database/sql` rolls the transaction back, and `Commit` then returns an error.",
    "`sql.TxOptions{Isolation: sql.LevelSerializable, ReadOnly: true}` selects an isolation level and read-only mode; next lesson covers isolation.",
    "### Database side",
    "PostgreSQL makes all of a transaction's changes visible to others atomically at commit and durable once `COMMIT` returns. After any statement fails inside a transaction, PostgreSQL rejects further statements with `current transaction is aborted, commands ignored until end of transaction block`, so the only sensible next step is to roll back (or use a savepoint).",
    "### Commit can fail",
    "`Commit` is not a formality. A serialization failure, a deferred constraint, or a dropped connection can make it return an error, in which case nothing was committed (or, after a network failure, you may not know). Always return its error.",
  ),
  deepDive: md(
    "### Transactions across repositories",
    "Business operations often span several repositories (orders, inventory, outbox). A common Go pattern is a small interface both `*sql.DB` and `*sql.Tx` satisfy, so repository methods can run inside or outside a transaction:",
    fence(`type DBTX interface {
	ExecContext(ctx context.Context, query string, args ...any) (sql.Result, error)
	QueryContext(ctx context.Context, query string, args ...any) (*sql.Rows, error)
	QueryRowContext(ctx context.Context, query string, args ...any) *sql.Row
}

// sqlc generates exactly this shape: queries := db.New(tx) inside a transaction.`),
    "The service layer owns the transaction boundary (`withTx`) and passes the `Tx`, as a `DBTX`, to each repository. Lesson `l5-repository` builds on this.",
    "### Savepoints",
    "`database/sql` has no nested transactions. PostgreSQL supports savepoints (`SAVEPOINT s1`, `ROLLBACK TO SAVEPOINT s1`), which you can run with `tx.ExecContext`. pgx's native API exposes them as nested `tx.Begin(ctx)` calls on a `pgx.Tx`.",
    "### Keep them short",
    "A transaction holds a connection and, for rows it has written or locked, blocks other writers. Prepare data, validate input and call external services (payments, email, HTTP APIs) **before** or **after** the transaction. If something external must happen reliably after commit, write an outbox row inside the transaction (lesson `l5-outbox`).",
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
	"maps"
	"strings"
)

var (
	ErrInsufficientFunds = errors.New("insufficient funds")
	ErrNoAccount         = errors.New("no such account")
)

// withTx runs fn in a transaction: commit if fn succeeds, roll back otherwise.
func withTx(ctx context.Context, db *sql.DB, fn func(*sql.Tx) error) error {
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback() // no-op after a successful Commit; also runs on panic
	if err := fn(tx); err != nil {
		return err
	}
	return tx.Commit()
}

func transfer(ctx context.Context, tx *sql.Tx, from, to, amount int64) error {
	res, err := tx.ExecContext(ctx,
		\`UPDATE accounts SET balance = balance - $1 WHERE id = $2 AND balance >= $1\`, amount, from)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return ErrInsufficientFunds
	}
	res, err = tx.ExecContext(ctx,
		\`UPDATE accounts SET balance = balance + $1 WHERE id = $2\`, amount, to)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return ErrNoAccount // the debit above is rolled back too
	}
	return nil
}

func main() {
	db, err := sql.Open("fake", "")
	if err != nil {
		log.Fatal(err)
	}
	defer db.Close()
	ctx := context.Background()

	for _, t := range []struct{ from, to, amount int64 }{
		{1, 2, 30},  // fine
		{1, 2, 500}, // not enough money
		{1, 99, 10}, // debit succeeds, credit fails: all or nothing
	} {
		err := withTx(ctx, db, func(tx *sql.Tx) error {
			return transfer(ctx, tx, t.from, t.to, t.amount)
		})
		fmt.Printf("transfer %d %d->%d: %v  balances: %v\\n", t.amount, t.from, t.to, err, balances)
	}

	tx, _ := db.BeginTx(ctx, nil)
	tx.Commit()
	fmt.Println("rollback after commit:", tx.Rollback())
}

// ---------------------------------------------------------------------------
// A stand-in driver with one accounts table and real commit/rollback, so the
// program runs without PostgreSQL. It logs transaction boundaries.

var balances = map[int64]int64{1: 100, 2: 50}

func init() { sql.Register("fake", fakeDriver{}) }

type fakeDriver struct{}

func (fakeDriver) Open(string) (driver.Conn, error) { return &fakeConn{}, nil }

type fakeConn struct{ pending map[int64]int64 } // non-nil inside a transaction

func (c *fakeConn) Prepare(string) (driver.Stmt, error) { return nil, errors.New("not supported") }
func (c *fakeConn) Close() error                        { return nil }
func (c *fakeConn) Begin() (driver.Tx, error) {
	return c.BeginTx(context.Background(), driver.TxOptions{})
}

func (c *fakeConn) BeginTx(context.Context, driver.TxOptions) (driver.Tx, error) {
	fmt.Println("  BEGIN")
	c.pending = maps.Clone(balances)
	return c, nil
}

func (c *fakeConn) Commit() error {
	fmt.Println("  COMMIT")
	balances, c.pending = c.pending, nil
	return nil
}

func (c *fakeConn) Rollback() error {
	fmt.Println("  ROLLBACK")
	c.pending = nil
	return nil
}

func (c *fakeConn) ExecContext(_ context.Context, q string, args []driver.NamedValue) (driver.Result, error) {
	amount, id := args[0].Value.(int64), args[1].Value.(int64)
	bal, ok := c.pending[id]
	if !ok || (strings.Contains(q, "- $1") && bal < amount) {
		return driver.RowsAffected(0), nil
	}
	if strings.Contains(q, "- $1") {
		amount = -amount
	}
	c.pending[id] = bal + amount
	return driver.RowsAffected(1), nil
}`,
    expectedOutput: `  BEGIN
  COMMIT
transfer 30 1->2: <nil>  balances: map[1:70 2:80]
  BEGIN
  ROLLBACK
transfer 500 1->2: insufficient funds  balances: map[1:70 2:80]
  BEGIN
  ROLLBACK
transfer 10 1->99: no such account  balances: map[1:70 2:80]
  BEGIN
  COMMIT
rollback after commit: sql: transaction has already been committed or rolled back`,
  },
  walkthrough: [
    { lines: [19, 30], text: "`withTx` owns the transaction boundary. `defer tx.Rollback()` covers every exit: an error from `fn`, a panic inside it, or an early return. After a successful `Commit` the deferred `Rollback` just returns `sql.ErrTxDone`." },
    { lines: [32, 40], text: "The debit is conditional (`balance >= $1`), so an insufficient balance shows up as zero rows affected rather than a negative balance. Note that every statement uses `tx`, never `db`." },
    { lines: [41, 50], text: "The credit fails for a missing account. Because both statements are in one transaction, returning the error undoes the debit as well." },
    { lines: [60, 69], text: "Three transfers. The first commits; the second fails on its first statement; the third fails on its second statement after the debit already ran, and the balances show that nothing of it survived." },
    { lines: [71, 73], text: "Any operation after `Commit` returns `sql.ErrTxDone` (printed as `transaction has already been committed or rolled back`). That's exactly why the deferred `Rollback` is safe." },
    { lines: [76, 125], text: "A stand-in driver that keeps pending changes in a copy of the table and applies them on `COMMIT`, discarding them on `ROLLBACK`, so the program shows real all-or-nothing behavior without a database." },
  ],
  mistakes: [
    {
      title: 'Running statements on db instead of tx',
      wrong: `tx, err := db.BeginTx(ctx, nil)
// ...
_, err = db.ExecContext(ctx, debit, amount, from) // not in the transaction!
_, err = tx.ExecContext(ctx, credit, amount, to)`,
      right: `tx, err := db.BeginTx(ctx, nil)
// ...
_, err = tx.ExecContext(ctx, debit, amount, from)
_, err = tx.ExecContext(ctx, credit, amount, to)`,
      explanation: "`db.ExecContext` takes a **different** connection from the pool and autocommits immediately. A later rollback won't undo it, and with `SetMaxOpenConns(1)` it can even deadlock waiting for the connection the transaction holds.",
    },
    {
      title: 'Forgetting to roll back on error paths',
      wrong: `tx, _ := db.BeginTx(ctx, nil)
if _, err := tx.ExecContext(ctx, q1); err != nil {
	return err // transaction and its connection left open
}
return tx.Commit()`,
      right: `tx, err := db.BeginTx(ctx, nil)
if err != nil {
	return err
}
defer tx.Rollback()
if _, err := tx.ExecContext(ctx, q1); err != nil {
	return err
}
return tx.Commit()`,
      explanation: "An unfinished transaction keeps its connection checked out and its locks held until the context is cancelled. With a background context that may be never. Defer the rollback immediately after a successful `BeginTx`.",
    },
    {
      title: 'Ignoring the Commit error',
      wrong: `tx.Commit()
return nil`,
      right: `if err := tx.Commit(); err != nil {
	return fmt.Errorf("commit transfer: %w", err)
}
return nil`,
      explanation: "If `Commit` fails, the changes were not saved. Reporting success anyway tells the client the money moved when it didn't.",
    },
    {
      title: 'Doing slow external work inside the transaction',
      wrong: `return withTx(ctx, db, func(tx *sql.Tx) error {
	if err := createOrder(ctx, tx, o); err != nil {
		return err
	}
	return email.SendConfirmation(ctx, o) // network call while holding locks
})`,
      right: `if err := withTx(ctx, db, func(tx *sql.Tx) error {
	return createOrder(ctx, tx, o)
}); err != nil {
	return err
}
return email.SendConfirmation(ctx, o) // or: insert an outbox row in the tx`,
      explanation: "The transaction holds a pooled connection and row locks for the duration of the network call; a slow provider then exhausts the pool. Worse, the email may be sent and then the commit fail. Keep transactions to database work only.",
    },
  ],
  bestPractices: [
    "Start with `tx, err := db.BeginTx(ctx, opts)` and immediately `defer tx.Rollback()`.",
    "Run every statement on the `*sql.Tx`; pass it (or a `DBTX` interface) to the code that needs it.",
    "Return the error from `tx.Commit()`; a failed commit means nothing was saved.",
    "Centralize the pattern in a `withTx` helper owned by the service layer.",
    "Keep transactions short: no network calls, user input waits or sleeps inside them.",
  ],
  quiz: [
    {
      kind: 'findbug',
      prompt: 'After a failure in the second statement, the first statement\'s effect is still in the database. Click the line responsible.',
      code: `func createOrder(ctx context.Context, db *sql.DB, o Order) error {
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err := db.ExecContext(ctx, "INSERT INTO orders (id, user_id) VALUES ($1, $2)", o.ID, o.UserID); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, "UPDATE stock SET qty = qty - $1 WHERE sku = $2", o.Qty, o.SKU); err != nil {
		return err
	}
	return tx.Commit()
}`,
      bugLines: [7],
      explanation: "The INSERT runs on `db`, i.e. on another connection in autocommit mode, so it is committed immediately and the rollback can't touch it. Use `tx.ExecContext`.",
    },
    {
      kind: 'mcq',
      prompt: 'What does the deferred `tx.Rollback()` do after `tx.Commit()` has succeeded?',
      options: [
        'It undoes the committed changes',
        'It panics',
        'Nothing to the data: it returns sql.ErrTxDone, which the defer ignores',
        'It starts a new transaction and rolls that back',
      ],
      answer: 2,
      explanation: "Once a `Tx` is committed or rolled back, all further operations return `sql.ErrTxDone`. That documented behavior is what makes the idiom safe.",
    },
    {
      kind: 'mcq',
      prompt: 'Why should a transaction never wait on an HTTP call to another service?',
      options: [
        'database/sql forbids network calls inside a transaction',
        'The transaction pins a pool connection and holds its locks for the whole wait, so a slow dependency can exhaust the pool and block other writers',
        'HTTP calls automatically commit the transaction',
        'Transactions time out after one second',
      ],
      answer: 1,
      explanation: "Nothing forbids it, which is why it's a common production incident. Keep external I/O outside the transaction boundary.",
    },
  ],
  exercises: [
    {
      id: 'l5-transactions-ex1',
      title: 'A robust WithTx helper',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Finish `WithTx`, written against small interfaces so it can be tested without a database (a thin adapter makes `*sql.DB` fit `Beginner`). It must:",
        "- return the `Begin` error (wrapped is fine) without calling `fn`;\n- commit when `fn` returns nil, returning `Commit`'s error;\n- roll back when `fn` returns an error, and return that error;\n- roll back when `fn` **panics**, and let the panic continue with the same value.",
        "The fake `Tx` in the tests behaves like `*sql.Tx`: `Rollback` after `Commit` returns an error and changes nothing.",
      ),
      starter: `package main

import (
	"context"
	"errors"
	"fmt"
)

// Tx and Beginner are the parts of *sql.Tx and *sql.DB that WithTx needs,
// so it can be tested without a database.
type Tx interface {
	Commit() error
	Rollback() error
}

type Beginner interface {
	Begin(ctx context.Context) (Tx, error)
}

// WithTx begins a transaction, runs fn, and commits if fn returns nil.
// If fn returns an error or panics, the transaction is rolled back; the
// error is returned (or the panic continues) unchanged.
func WithTx(ctx context.Context, db Beginner, fn func(Tx) error) error {
	tx, err := db.Begin(ctx)
	if err != nil {
		return err
	}
	if err := fn(tx); err != nil {
		return err // TODO: the transaction is left open here
	}
	return tx.Commit()
}

// logTx is a toy Tx for trying WithTx out.
type logTx struct{ done bool }

func (t *logTx) Commit() error { t.done = true; fmt.Println("COMMIT"); return nil }
func (t *logTx) Rollback() error {
	if t.done {
		return errors.New("tx already done")
	}
	t.done = true
	fmt.Println("ROLLBACK")
	return nil
}

type logDB struct{}

func (logDB) Begin(context.Context) (Tx, error) { fmt.Println("BEGIN"); return &logTx{}, nil }

func main() {
	ctx := context.Background()
	fmt.Println(WithTx(ctx, logDB{}, func(Tx) error { return nil }))
	fmt.Println(WithTx(ctx, logDB{}, func(Tx) error { return errors.New("boom") }))
}`,
      solution: `package main

import (
	"context"
	"errors"
	"fmt"
)

// Tx and Beginner are the parts of *sql.Tx and *sql.DB that WithTx needs,
// so it can be tested without a database.
type Tx interface {
	Commit() error
	Rollback() error
}

type Beginner interface {
	Begin(ctx context.Context) (Tx, error)
}

// WithTx begins a transaction, runs fn, and commits if fn returns nil.
// If fn returns an error or panics, the transaction is rolled back; the
// error is returned (or the panic continues) unchanged.
func WithTx(ctx context.Context, db Beginner, fn func(Tx) error) error {
	tx, err := db.Begin(ctx)
	if err != nil {
		return fmt.Errorf("begin: %w", err)
	}
	defer tx.Rollback() // ignored after Commit; runs during a panic too
	if err := fn(tx); err != nil {
		return err
	}
	return tx.Commit()
}

// logTx is a toy Tx for trying WithTx out.
type logTx struct{ done bool }

func (t *logTx) Commit() error { t.done = true; fmt.Println("COMMIT"); return nil }
func (t *logTx) Rollback() error {
	if t.done {
		return errors.New("tx already done")
	}
	t.done = true
	fmt.Println("ROLLBACK")
	return nil
}

type logDB struct{}

func (logDB) Begin(context.Context) (Tx, error) { fmt.Println("BEGIN"); return &logTx{}, nil }

func main() {
	ctx := context.Background()
	fmt.Println(WithTx(ctx, logDB{}, func(Tx) error { return nil }))
	fmt.Println(WithTx(ctx, logDB{}, func(Tx) error { return errors.New("boom") }))
}`,
      hints: [
        "One line after the `Begin` error check handles errors and panics alike.",
        "A deferred call runs while a panic unwinds the stack, and the panic continues afterwards unless something calls `recover`.",
        "`defer tx.Rollback()` is enough: after a successful `Commit` it is a harmless no-op.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"context"
	"errors"
	"testing"
)

var errTxDone = errors.New("tx done")

type fakeTx struct {
	commits, rollbacks int
	done               bool
	commitErr          error
}

func (t *fakeTx) Commit() error {
	if t.done {
		return errTxDone
	}
	t.done = true
	t.commits++
	return t.commitErr
}

func (t *fakeTx) Rollback() error {
	if t.done {
		return errTxDone // like sql.ErrTxDone: harmless after Commit
	}
	t.done = true
	t.rollbacks++
	return nil
}

type fakeDB struct {
	tx       *fakeTx
	beginErr error
}

func (d *fakeDB) Begin(context.Context) (Tx, error) {
	if d.beginErr != nil {
		return nil, d.beginErr
	}
	return d.tx, nil
}

func TestCommitOnSuccess(t *testing.T) {
	db := &fakeDB{tx: &fakeTx{}}
	if err := WithTx(context.Background(), db, func(Tx) error { return nil }); err != nil {
		t.Fatalf("err = %v", err)
	}
	if db.tx.commits != 1 || db.tx.rollbacks != 0 {
		t.Fatalf("commits=%d rollbacks=%d, want 1 and 0", db.tx.commits, db.tx.rollbacks)
	}
}

func TestRollbackOnError(t *testing.T) {
	db := &fakeDB{tx: &fakeTx{}}
	boom := errors.New("boom")
	err := WithTx(context.Background(), db, func(Tx) error { return boom })
	if !errors.Is(err, boom) {
		t.Fatalf("err = %v, want fn's error", err)
	}
	if db.tx.commits != 0 || db.tx.rollbacks != 1 {
		t.Fatalf("commits=%d rollbacks=%d, want 0 and 1", db.tx.commits, db.tx.rollbacks)
	}
}

func TestRollbackOnPanic(t *testing.T) {
	db := &fakeDB{tx: &fakeTx{}}
	defer func() {
		if p := recover(); p != "kaboom" {
			t.Fatalf("recovered %v, want the original panic value", p)
		}
		if db.tx.rollbacks != 1 {
			t.Fatalf("rollbacks = %d after a panic, want 1", db.tx.rollbacks)
		}
	}()
	WithTx(context.Background(), db, func(Tx) error { panic("kaboom") })
}

func TestCommitErrorReturned(t *testing.T) {
	failed := errors.New("could not serialize access")
	db := &fakeDB{tx: &fakeTx{commitErr: failed}}
	if err := WithTx(context.Background(), db, func(Tx) error { return nil }); !errors.Is(err, failed) {
		t.Fatalf("err = %v, want the Commit error", err)
	}
}

func TestBeginError(t *testing.T) {
	down := errors.New("connection refused")
	called := false
	err := WithTx(context.Background(), &fakeDB{beginErr: down}, func(Tx) error { called = true; return nil })
	if !errors.Is(err, down) || called {
		t.Fatalf("err = %v, fn called = %v; want the Begin error and fn not called", err, called)
	}
}` },
      expectedOutputDescription: 'All five tests pass: commit, rollback on error, rollback on panic, commit error, begin error.',
    },
  ],
  summary: [
    'A transaction makes several statements all-or-nothing; in Go it is a *sql.Tx pinned to one pooled connection.',
    'Idiom: BeginTx, defer tx.Rollback(), statements on tx, return tx.Commit().',
    'Rollback after Commit returns sql.ErrTxDone, so the deferred rollback is safe.',
    'Statements run on db instead of tx are outside the transaction and autocommit.',
    'Keep transactions short and free of external calls; return the Commit error.',
  ],
  furtherReading: [
    { title: 'Go docs: Executing transactions', url: 'https://go.dev/doc/database/execute-transactions', kind: 'official' },
    { title: 'Package database/sql: Tx', url: 'https://pkg.go.dev/database/sql#Tx', kind: 'package' },
    { title: 'PostgreSQL tutorial: Transactions', url: 'https://www.postgresql.org/docs/current/tutorial-transactions.html', kind: 'official' },
  ],
  glossary: ['defer', 'panic', 'recover', 'interface', 'sql-tx', 'sd-acid', 'sd-isolation-level', 'sd-serialization-failure'],
  thinking: {
    model:
      'A transaction is a reserved connection plus a promise: everything done through it lands together or not at all. In Go that promise only covers statements sent through the *sql.Tx, and it lasts only as long as you hold that connection.',
    questions: [
      'Which statements must succeed or fail together?',
      'Is every one of them running on the tx, not the db?',
      'Does every exit path (error, panic, early return) end the transaction?',
      'Is anything slow or external (HTTP calls, emails) happening while the transaction is open?',
      'Am I checking the error from Commit?',
    ],
    approach: [
      'Write down the group of changes that must be atomic.',
      'Begin with BeginTx(ctx), defer Rollback immediately, and pass the tx to every statement.',
      'Move external calls before or after the transaction; use an outbox if they must follow the commit.',
      'Return tx.Commit() so its error reaches the caller.',
      'Wrap the pattern in a withTx helper so each call site cannot get it wrong.',
    ],
    rulesOfThumb: [
      'Transactions should be short: milliseconds, not seconds.',
      'A deferred Rollback after a successful Commit is harmless; skipping it on an error path leaks a connection.',
      'Atomicity is not isolation: concurrent transactions can still interfere, depending on the isolation level.',
    ],
    misconceptions: [
      {
        myth: 'Once I call BeginTx, every query in the function is in the transaction.',
        reality: 'Only statements run on the *sql.Tx are; a call on db uses another connection and commits on its own.',
      },
    ],
    models: ['invariants-first', 'one-owner-per-resource', 'what-if-it-fails'],
  },
}
