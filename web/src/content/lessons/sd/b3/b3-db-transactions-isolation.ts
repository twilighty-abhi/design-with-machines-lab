import type { Lesson } from '../../../../types/content.ts'
import { fence, md } from './md.ts'

export const lesson: Lesson = {
  id: 'b3-db-transactions-isolation',
  moduleId: 'b3-m4-transactions',
  title: 'Transactions, ACID and isolation levels',
  minutes: 40,
  objectives: [
    'State what each ACID property guarantees and what it does not',
    'Recognise dirty reads, non-repeatable reads, phantoms, lost updates and write skew',
    'Explain exactly what PostgreSQL READ COMMITTED, REPEATABLE READ and SERIALIZABLE guarantee',
    'Fix a lost update three ways: atomic SQL, row locks, or a stronger isolation level plus retries',
    'Write a Go retry loop that retries whole transactions on SQLSTATE 40001 and 40P01',
  ],
  skills: ['databases', 'errors', 'backend'],
  glossary: ['sd-acid', 'sd-isolation-level', 'sd-lost-update', 'sd-write-skew', 'sd-phantom-read', 'sd-snapshot-isolation', 'sd-serializability', 'sd-wal', 'sd-serialization-failure'],
  intro: md(
    "A **transaction** groups statements into one unit: transfer money, then record the transfer, and either both happen or neither does. Without transactions every multi-step change has a window where a crash or a concurrent request sees half the work.",
    "**ACID** names four promises. *Atomicity*: all or nothing. *Consistency*: constraints (foreign keys, `CHECK`, `UNIQUE`) hold after every commit. *Isolation*: concurrent transactions do not see each other's partial work, to a degree you choose. *Durability*: once `COMMIT` returns, the change survives a crash.",
    "Isolation is the subtle one. Full isolation (*serializability*: the result equals some one-at-a-time order) costs throughput, so databases offer weaker **isolation levels** that allow specific anomalies. Picking a level means knowing which anomalies your code can tolerate, and most production bugs here are **lost updates** and **write skew** that pass every single-user test.",
  ),
  analogy: md(
    "Two cashiers share one notebook of account balances. Under weak isolation each cashier reads a balance, does the arithmetic on a sticky note, then writes the result back. If both read 100 and each adds 50, the notebook says 150: one deposit vanished (a *lost update*).",
    "Fixes mirror the database options: hand the arithmetic to the notebook keeper (`SET balance = balance + 50`), let one cashier hold the page until done (a row lock), or let both work freely but have the keeper reject the second write and make that cashier start over (snapshot isolation with retries).",
  ),
  visual: {
    spec: { kind: 'dblab', props: { scenario: 'transactions-acid' } },
    caption: md(
      "Run a transfer, then crash the simulated database halfway through: on restart the half-done transaction is rolled back (atomicity, from the write-ahead log), while committed work survives (durability). Add a `CHECK (balance >= 0)` and watch an overdraft abort the whole transaction (consistency). This is a **simulation**; the lab labels which parts model PostgreSQL behavior.",
    ),
  },
  moreVisuals: [
    {
      spec: { kind: 'dblab', props: { scenario: 'isolation-levels' } },
      caption: md(
        "Step two transactions side by side and switch the isolation level. Under READ COMMITTED the second `SELECT` in a transaction can see a newly committed value (non-repeatable read); under REPEATABLE READ it cannot, and a conflicting `UPDATE` fails with a serialization error instead. Try the on-call doctors scenario to see write skew slip through REPEATABLE READ and get caught by SERIALIZABLE.",
      ),
    },
  ],
  internals: md(
    "### General theory: the anomalies",
    "- **Dirty read**: reading another transaction's uncommitted data.\n- **Non-repeatable read**: reading the same row twice in one transaction and getting different committed values.\n- **Phantom read**: re-running a query and getting a different *set* of rows.\n- **Serialization anomaly**: a committed result that no one-at-a-time order could produce. Two you will meet: **lost update** (two read-modify-write cycles, one overwrites the other) and **write skew** (two transactions each check a condition over rows the other writes, and both commit, breaking the condition).",
    "### PostgreSQL (documented behavior)",
    "PostgreSQL accepts all four SQL-standard levels but implements three:",
    "- **READ COMMITTED** is the **default**. Each *statement* sees a snapshot taken when that statement starts, so two `SELECT`s in one transaction can see different data. An `UPDATE`/`DELETE`/`SELECT FOR UPDATE` that finds its target row changed by a concurrent transaction waits for it, then re-checks its `WHERE` against the **newest** version and applies to that. This is why `SET balance = balance + 50` is safe and read-then-write in the application is not.\n- **READ UNCOMMITTED** behaves exactly like READ COMMITTED: dirty reads never happen in PostgreSQL.\n- **REPEATABLE READ** takes one snapshot at the first non-transaction-control statement and uses it for the whole transaction. It is **snapshot isolation**: no non-repeatable reads and, in PostgreSQL, no phantoms either. If it tries to update or lock a row that a concurrent transaction changed and committed, it fails with `ERROR: could not serialize access due to concurrent update`. It still allows write skew.\n- **SERIALIZABLE** works like REPEATABLE READ plus **Serializable Snapshot Isolation (SSI)**: it tracks read/write dependencies with non-blocking predicate locks (`SIReadLock` in `pg_locks`) and aborts a transaction when a dangerous pattern appears: `ERROR: could not serialize access due to read/write dependencies among transactions`.",
    "Serialization failures always carry **SQLSTATE 40001**; deadlocks carry **40P01**. The docs are explicit that the application must retry the **whole** transaction, including the logic that decided what to write, and that PostgreSQL offers no automatic retry because it cannot know that logic.",
    "### How ACID is implemented (PostgreSQL, simplified)",
    "Atomicity and durability come from the **write-ahead log** (WAL): changes are logged before data pages are written, and `COMMIT` waits for the commit record to be flushed (with the default `synchronous_commit = on`). After a crash, replay redoes committed work; uncommitted row versions are simply never marked committed, so they stay invisible. Isolation comes from **MVCC** snapshots plus row locks (next lesson). One documented exception to atomicity: sequence increments (`serial`/identity values) are not rolled back.",
    "### Simplifications in the Go example",
    "The example models one key with a version counter. It runs a scripted interleaving in a single goroutine so the output is deterministic; a real database runs transactions concurrently and makes the second updater *wait* for the first to finish before deciding.",
  ),
  deepDive: md(
    "### Isolation level table (PostgreSQL docs, Table 13.1)",
    fence(`level              dirty read   non-repeatable   phantom          serialization anomaly
READ UNCOMMITTED   not in PG    possible         possible         possible
READ COMMITTED     no           possible         possible         possible
REPEATABLE READ    no           no               not in PG        possible
SERIALIZABLE       no           no               no               no`, 'text'),
    "### Write skew, concretely",
    "Two doctors are on call; the rule is \"at least one stays on call\". Under REPEATABLE READ, T1 and T2 each run `SELECT count(*) FROM doctors WHERE on_call` and see 2, then each sets *their own* row to `on_call = false`. They write different rows, so there is no write-write conflict, and both commit: nobody is on call. SERIALIZABLE detects the read/write dependency cycle and aborts one with 40001. Under READ COMMITTED or REPEATABLE READ you would need `SELECT ... FOR UPDATE` on the rows you check (or a constraint that encodes the rule).",
    "### Why not always SERIALIZABLE?",
    "SSI adds tracking overhead and, under contention, more 40001 aborts, each of which re-runs a transaction. Long transactions and sequential scans make it worse (a seq scan takes a relation-level predicate lock). The docs suggest declaring read-only transactions `READ ONLY`, keeping transactions short, and `SERIALIZABLE READ ONLY DEFERRABLE` for long reports.",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'One database, one transaction boundary',
        design: {
          nodes: [
            { id: 'client', kind: 'client', label: 'Mobile app', x: 90, y: 300 },
            { id: 'lb', kind: 'load-balancer', label: 'Load balancer', x: 280, y: 300, replicas: 2 },
            { id: 'api', kind: 'go-service', label: 'Payments API (Go)', x: 500, y: 300, replicas: 3, config: { isolation: 'SERIALIZABLE for transfers', retries: '40001/40P01 x5' } },
            { id: 'db', kind: 'postgres', label: 'Postgres', x: 760, y: 300, replicas: 2, config: { mode: 'primary + sync standby', default_isolation: 'read committed' } },
            { id: 'mon', kind: 'monitoring', label: 'Monitoring', x: 500, y: 490 },
          ],
          edges: [
            { id: 'e1', from: 'client', to: 'lb', protocol: 'https' },
            { id: 'e2', from: 'lb', to: 'api', protocol: 'http' },
            { id: 'e3', from: 'api', to: 'db', protocol: 'sql' },
            { id: 'e4', from: 'api', to: 'mon', protocol: 'otlp', async: true, label: 'retry + abort counters' },
          ],
          flows: [
            {
              id: 'f1', name: 'POST /transfers (with one retry)',
              steps: [
                { edge: 'e1', note: 'Transfer 50 from A to B.' },
                { edge: 'e2' },
                { edge: 'e3', note: 'BEGIN ISOLATION LEVEL SERIALIZABLE; SELECT balance FROM accounts WHERE id = A; UPDATE ... A; UPDATE ... B;' },
                { edge: 'e3', reverse: true, note: 'COMMIT fails: SQLSTATE 40001. A concurrent transfer touched the same rows. Nothing was applied.' },
                { edge: 'e3', note: 'The Go handler re-runs the WHOLE transaction function, re-reading balances.' },
                { edge: 'e3', reverse: true, note: 'COMMIT succeeds.' },
                { edge: 'e4', note: 'Count retries: a rising 40001 rate means contention on hot rows.' },
                { edge: 'e2', reverse: true, note: '201 Created' },
                { edge: 'e1', reverse: true },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "ACID transactions are a **single-database** tool: everything inside `BEGIN ... COMMIT` lives in one PostgreSQL instance. The retry loop belongs in the Go service, wrapped around the whole transaction function. Once a business operation spans several databases or services, you need the techniques in the B4 distributed transactions lesson (two-phase commit or sagas).",
    ),
  },
  tradeoffs: md(
    "Isolation is a dial between **anomalies you must reason about** and **throughput/aborts you must absorb**. None is universally right.",
    "- **READ COMMITTED (default).** Highest concurrency, no serialization errors to retry, but every read-modify-write in application code is a potential lost update. Works well when updates are expressed as single atomic statements (`SET x = x + 1`, `INSERT ... ON CONFLICT`, conditional `UPDATE ... WHERE version = $1`) or when you lock explicitly with `SELECT ... FOR UPDATE`.\n- **REPEATABLE READ.** A stable snapshot for reports and multi-query reads, and lost updates on the *same* row become 40001 errors. You must retry, and write skew across *different* rows is still possible.\n- **SERIALIZABLE.** Reason about each transaction as if it ran alone; the database catches the rest. Costs: tracking overhead, more aborts under contention, mandatory retry logic everywhere. Often the best choice for complex invariants with moderate contention; painful for very hot rows (a global counter), where a design change (sharded counters, queues) beats any isolation level.\n- **Explicit locks (`FOR UPDATE`) vs optimistic retries.** Locks block and can deadlock but rarely abort; optimistic approaches never block but waste work when conflicts are frequent. High contention favours locking or redesign; low contention favours optimism.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"errors"
	"fmt"
)

// PgError mimics a driver error that carries a SQLSTATE code.
type PgError struct{ Code, Msg string }

func (e *PgError) Error() string    { return fmt.Sprintf("ERROR: %s (SQLSTATE %s)", e.Msg, e.Code) }
func (e *PgError) SQLState() string { return e.Code }

// DB holds the latest committed value and a version counter per key.
type DB struct {
	val, ver map[string]int
}

type Level int

const (
	ReadCommitted Level = iota
	RepeatableRead
)

type Tx struct {
	db      *DB
	level   Level
	snapVal map[string]int // RepeatableRead: one snapshot for the whole tx
	snapVer map[string]int
	writes  map[string]int
}

func (db *DB) Begin(level Level) *Tx {
	tx := &Tx{db: db, level: level, writes: map[string]int{}}
	if level == RepeatableRead {
		tx.snapVal, tx.snapVer = map[string]int{}, map[string]int{}
		for k, v := range db.val {
			tx.snapVal[k], tx.snapVer[k] = v, db.ver[k]
		}
	}
	return tx
}

// Get: Read Committed sees the latest committed value at each statement;
// Repeatable Read always sees its snapshot.
func (tx *Tx) Get(k string) int {
	if v, ok := tx.writes[k]; ok {
		return v
	}
	if tx.level == RepeatableRead {
		return tx.snapVal[k]
	}
	return tx.db.val[k]
}

// Set models UPDATE ... SET k = v. Under Repeatable Read, updating a row that
// a concurrent transaction changed (and committed) after our snapshot fails.
func (tx *Tx) Set(k string, v int) error {
	if tx.level == RepeatableRead && tx.db.ver[k] != tx.snapVer[k] {
		return &PgError{"40001", "could not serialize access due to concurrent update"}
	}
	tx.writes[k] = v
	return nil
}

// Add models UPDATE ... SET k = k + d: the database computes the new value
// from the newest committed row version, not from what the app read earlier.
func (tx *Tx) Add(k string, d int) { tx.writes[k] = tx.db.val[k] + d }

func (tx *Tx) Commit() {
	for k, v := range tx.writes {
		tx.db.val[k] = v
		tx.db.ver[k]++
	}
}

func deposit(db *DB, level Level) { // the "other" transaction: +50, committed
	tx := db.Begin(level)
	tx.Add("acct", 50)
	tx.Commit()
}

func isRetryable(err error) bool {
	var se interface{ SQLState() string }
	return errors.As(err, &se) && (se.SQLState() == "40001" || se.SQLState() == "40P01")
}

func main() {
	// 1. Read-modify-write in the application under Read Committed.
	db := &DB{val: map[string]int{"acct": 100}, ver: map[string]int{"acct": 1}}
	t2 := db.Begin(ReadCommitted)
	bal := t2.Get("acct") // reads 100
	deposit(db, ReadCommitted)
	_ = t2.Set("acct", bal+50) // writes 150, overwriting the other deposit
	t2.Commit()
	fmt.Println("RC, read-modify-write:   ", db.val["acct"], "(lost update)")

	// 2. Let the database do the arithmetic.
	db = &DB{val: map[string]int{"acct": 100}, ver: map[string]int{"acct": 1}}
	t2 = db.Begin(ReadCommitted)
	deposit(db, ReadCommitted)
	t2.Add("acct", 50)
	t2.Commit()
	fmt.Println("RC, SET acct = acct + 50:", db.val["acct"])

	// 3. Read-modify-write under Repeatable Read, with a retry loop.
	db = &DB{val: map[string]int{"acct": 100}, ver: map[string]int{"acct": 1}}
	for attempt := 1; attempt <= 3; attempt++ {
		tx := db.Begin(RepeatableRead)
		bal := tx.Get("acct")
		if attempt == 1 {
			deposit(db, ReadCommitted) // concurrent commit after our snapshot
		}
		err := tx.Set("acct", bal+50)
		if err != nil {
			fmt.Printf("RR attempt %d: %v retryable=%t\\n", attempt, err, isRetryable(err))
			continue // a real tx would ROLLBACK here
		}
		tx.Commit()
		fmt.Printf("RR attempt %d: committed, acct = %d\\n", attempt, db.val["acct"])
		break
	}
}`,
    expectedOutput: `RC, read-modify-write:    150 (lost update)
RC, SET acct = acct + 50: 200
RR attempt 1: ERROR: could not serialize access due to concurrent update (SQLSTATE 40001) retryable=true
RR attempt 2: committed, acct = 200`,
  },
  walkthrough: [
    { lines: [8, 12], text: "`PgError` stands in for a driver error such as pgx's `*pgconn.PgError`: an error value that carries a SQLSTATE code. The retry logic will look for the code, not the message text." },
    { lines: [14, 43], text: "The toy database keeps the latest committed value and a version per key. A REPEATABLE READ transaction copies values and versions into a snapshot when it begins (PostgreSQL actually takes it at the first statement, which here is the very next line)." },
    { lines: [45, 55], text: "`Get` is where the levels differ: READ COMMITTED reads the latest committed value each time (a fresh snapshot per statement); REPEATABLE READ always answers from its snapshot. Both see their own uncommitted writes." },
    { lines: [57, 65], text: "`Set` models `UPDATE ... SET k = v` with a value the application computed. Under REPEATABLE READ, if the row's version moved since our snapshot, someone else committed a change we never saw, so we fail with SQLSTATE 40001, like PostgreSQL's \"could not serialize access due to concurrent update\"." },
    { lines: [67, 82], text: "`Add` models `SET k = k + d`: the database computes the new value from the newest committed version, which is what PostgreSQL's READ COMMITTED does when it re-checks an updated row. `deposit` is the concurrent transaction that sneaks in." },
    { lines: [84, 87], text: "`isRetryable` uses `errors.As` with an interface type, so it works for any driver error with a `SQLState()` method, even when wrapped with `fmt.Errorf(\"...: %w\", err)`." },
    { lines: [89, 97], text: "Scenario 1, the classic lost update: read 100, the deposit commits 150, we write our stale 100 + 50. Final balance 150, not 200. No error anywhere." },
    { lines: [99, 105], text: "Scenario 2: same interleaving, but the arithmetic happens in the database statement, so it builds on the deposit. Correct at READ COMMITTED with no retries." },
    { lines: [107, 124], text: "Scenario 3: the same read-modify-write at REPEATABLE READ. Attempt 1 hits 40001 and is retried from the top (new snapshot, new read); attempt 2 sees 150 and writes 200. The loop bound matters: under heavy contention retries can keep failing." },
  ],
  failureExperiment: {
    spec: { kind: 'dblab', props: { scenario: 'isolation-levels' } },
    instructions: md(
      "Reproduce each anomaly, then make it impossible.",
      "1. At **READ COMMITTED**, T1: `SELECT balance FROM accounts WHERE id = 1` (100). T2: `UPDATE accounts SET balance = 150 WHERE id = 1; COMMIT`. T1: repeat the SELECT. **Expect:** 150, a non-repeatable read.\n2. Switch to **REPEATABLE READ** and repeat. **Expect:** T1 still sees 100. Now T1 runs `UPDATE accounts SET balance = 100 + 50 WHERE id = 1`. **Expect:** a serialization failure (40001): T1 must roll back and retry.\n3. Load the on-call doctors table. At **REPEATABLE READ**, both transactions count on-call doctors (2) and each takes itself off call, then both commit. **Expect:** both commits succeed and nobody is on call (write skew).\n4. Repeat step 3 at **SERIALIZABLE**. **Expect:** one transaction fails with 40001 (read/write dependencies); retrying it sees only one doctor on call and refuses.",
      "Why: snapshot isolation only detects conflicts on rows both transactions **write**; SSI also tracks what each transaction **read**.",
    ),
  },
  production: md(
    "- **Retry loop in Go.** Wrap the whole transaction in a function and retry on 40001 and 40P01 with a bounded number of attempts and jittered backoff. With pgx (directly or through `database/sql`), match `*pgconn.PgError` and its `Code` field:",
    fence(`func inTx(ctx context.Context, db *sql.DB, fn func(*sql.Tx) error) error {
	for attempt := 1; ; attempt++ {
		err := func() error {
			tx, err := db.BeginTx(ctx, &sql.TxOptions{Isolation: sql.LevelSerializable})
			if err != nil {
				return err
			}
			defer tx.Rollback() // returns sql.ErrTxDone after Commit; harmless
			if err := fn(tx); err != nil {
				return err
			}
			return tx.Commit()
		}()
		var pgErr *pgconn.PgError
		retryable := errors.As(err, &pgErr) && (pgErr.Code == "40001" || pgErr.Code == "40P01")
		if !retryable || attempt == 5 {
			return err
		}
		// back off with jitter, and stop if ctx is done
	}
}`),
    "- **Side effects inside the function must be repeatable.** Do not send emails or call other services inside `fn`; it may run several times. Record intent in the database (outbox) and act after commit.\n- **Keep transactions short.** Long transactions hold locks, raise SSI abort rates and stop VACUUM from cleaning up. Set `idle_in_transaction_session_timeout`, `statement_timeout` and `lock_timeout` so a stuck client cannot hold rows forever.\n- **Monitor.** Count 40001/40P01 retries per endpoint in your service metrics. In PostgreSQL watch `pg_stat_database` (`xact_rollback`, `deadlocks`) and `pg_stat_activity` for `idle in transaction` sessions and old `xact_start` values.\n- **Choose per transaction, not per database.** Keep the default READ COMMITTED for simple atomic statements and opt into SERIALIZABLE (`sql.TxOptions{Isolation: ...}`) for the few transactions that enforce cross-row invariants.",
  ),
  mistakes: [
    {
      title: 'Read-modify-write in Go at READ COMMITTED',
      wrong: `var bal int
tx.QueryRowContext(ctx, "SELECT balance FROM accounts WHERE id = $1", id).Scan(&bal)
tx.ExecContext(ctx, "UPDATE accounts SET balance = $1 WHERE id = $2", bal+amt, id)`,
      right: `tx.ExecContext(ctx, "UPDATE accounts SET balance = balance + $1 WHERE id = $2", amt, id)
// or: SELECT ... FOR UPDATE before computing, or SERIALIZABLE + retry`,
      explanation: "Between the SELECT and the UPDATE another transaction can commit a change; the UPDATE then overwrites it with a value computed from stale data (lost update). No error is raised, and tests with one user never notice. Let the database do the arithmetic, lock the row first, or use a level that detects the conflict.",
    },
    {
      title: 'Retrying a statement inside an aborted transaction',
      wrong: `for i := 0; i < 3; i++ {
	_, err = tx.ExecContext(ctx, q, args...) // same tx after an error
	if err == nil {
		break
	}
}`,
      right: `// retry the WHOLE transaction: new BEGIN, re-run every read and write
err := inTx(ctx, db, func(tx *sql.Tx) error { ... })`,
      explanation: md(
        "After any error, a PostgreSQL transaction is aborted; every further statement fails until `ROLLBACK`:",
        fence(`ERROR:  current transaction is aborted, commands ignored until end of transaction block`, 'text'),
        "(SQLSTATE 25P02). And even if it did run, re-issuing one statement would reuse values decided from a snapshot that is now known to be stale.",
      ),
    },
    {
      title: 'Matching the driver error with a non-pointer target',
      wrong: `var pgErr *pgconn.PgError
if errors.As(err, pgErr) { // missing &
	...
}`,
      right: `var pgErr *pgconn.PgError
if errors.As(err, &pgErr) && pgErr.Code == "40001" {
	...
}`,
      explanation: md(
        "`errors.As` needs a pointer to the variable it should fill. `go vet` reports:",
        fence(`second argument to errors.As must be a non-nil pointer to either a type that implements error, or to any interface type`, 'text'),
        "and if you run it anyway it panics with `panic: errors: target must be a non-nil pointer`. Also avoid `err.(*pgconn.PgError)`: a type assertion misses errors wrapped with `%w`.",
      ),
    },
    {
      title: 'Assuming REPEATABLE READ prevents every anomaly',
      explanation: "In PostgreSQL, REPEATABLE READ is snapshot isolation: no non-repeatable reads and no phantoms, but **write skew** is allowed (two transactions read overlapping data and write different rows). If correctness depends on a condition across several rows (\"at least one doctor on call\", \"no overlapping bookings\"), use SERIALIZABLE, lock the rows you check with `FOR UPDATE` (this works only when those rows already exist, like the on-call doctors; it cannot lock a booking that has not been inserted yet), or encode the rule as a constraint (an exclusion constraint for overlaps).",
    },
  ],
  bestPractices: [
    "Express updates as single atomic statements (`SET x = x + $1`, `INSERT ... ON CONFLICT`, `UPDATE ... WHERE version = $1`) whenever possible.",
    "Use SERIALIZABLE for transactions that enforce invariants across rows, and pair it with a whole-transaction retry loop for 40001 and 40P01.",
    "Keep transactions short and free of network calls or user think-time; configure `idle_in_transaction_session_timeout` and `lock_timeout`.",
    "Treat data read inside a transaction as provisional until `COMMIT` succeeds.",
    "Test concurrency explicitly: run two transactions in a scripted interleaving against a real PostgreSQL in integration tests.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: "What isolation level does a PostgreSQL transaction get if you just run `BEGIN`?",
      options: ['READ UNCOMMITTED', 'READ COMMITTED', 'REPEATABLE READ', 'SERIALIZABLE'],
      answer: 1,
      explanation: "READ COMMITTED is PostgreSQL's default (configurable with `default_transaction_isolation`). Each statement sees data committed before that statement began.",
    },
    {
      kind: 'mcq',
      prompt: "You set `SET TRANSACTION ISOLATION LEVEL READ UNCOMMITTED` in PostgreSQL. Can your transaction see another transaction's uncommitted changes?",
      options: [
        'Yes, that is what READ UNCOMMITTED means',
        'Only for rows the other transaction inserted',
        'No: PostgreSQL runs READ UNCOMMITTED as READ COMMITTED',
        'Only if both use READ UNCOMMITTED',
      ],
      answer: 2,
      explanation: "The SQL standard *allows* dirty reads at READ UNCOMMITTED but does not require them. PostgreSQL maps it to READ COMMITTED, so dirty reads never occur.",
    },
    {
      kind: 'predict',
      prompt: "This simulates two transactions under snapshot isolation (PostgreSQL REPEATABLE READ). Each checks \"at least 2 doctors on call\" in its snapshot before taking itself off call. What does it print?",
      code: `package main

import "fmt"

// Two doctors are on call. Rule: at least one must stay on call.
// Each transaction checks the rule in its own snapshot, then takes itself off.
func main() {
	committed := map[string]bool{"alice": true, "bob": true}

	snapshot := func() map[string]bool {
		s := map[string]bool{}
		for k, v := range committed {
			s[k] = v
		}
		return s
	}
	onCall := func(m map[string]bool) int {
		n := 0
		for _, v := range m {
			if v {
				n++
			}
		}
		return n
	}

	s1, s2 := snapshot(), snapshot() // both transactions start
	writes := map[string]bool{}
	if onCall(s1) >= 2 {
		writes["alice"] = false // T1 updates only alice's row
	}
	if onCall(s2) >= 2 {
		writes["bob"] = false // T2 updates only bob's row
	}
	// Different rows were written, so snapshot isolation sees no write-write conflict.
	for k, v := range writes {
		committed[k] = v
	}
	fmt.Println(onCall(s1), onCall(s2), onCall(committed))
}`,
      answer: `2 2 0`,
      explanation: "Both snapshots show 2 doctors on call, so both transactions proceed. They write **different** rows, so snapshot isolation sees no write-write conflict and both commit, leaving 0 on call: **write skew**. PostgreSQL SERIALIZABLE would abort one of them with SQLSTATE 40001.",
    },
    {
      kind: 'findbug',
      prompt: "This Go function is meant to retry a serialization failure. Which line makes the retry useless?",
      code: `func debit(ctx context.Context, db *sql.DB, id int64, amt int) error {
	tx, err := db.BeginTx(ctx, &sql.TxOptions{Isolation: sql.LevelSerializable})
	if err != nil {
		return err
	}
	defer tx.Rollback()
	for attempt := 0; attempt < 3; attempt++ {
		_, err = tx.ExecContext(ctx, "UPDATE accounts SET balance = balance - $1 WHERE id = $2", amt, id)
		if err == nil {
			break
		}
	}
	if err != nil {
		return err
	}
	return tx.Commit()
}`,
      bugLines: [7],
      explanation: "The loop retries **inside** one transaction. After the first error PostgreSQL has aborted the transaction (`current transaction is aborted, commands ignored until end of transaction block`), and serialization failures under SERIALIZABLE may only surface at `COMMIT` anyway. The loop must wrap `BeginTx` through `Commit`.",
    },
    {
      kind: 'mcq',
      prompt: "Which change fixes a lost update on `UPDATE counters SET n = $1 WHERE id = $2` (where `$1` was computed in Go from a previous SELECT) **without** any retry logic?",
      options: [
        'Switch to REPEATABLE READ',
        'Switch to SERIALIZABLE',
        'Rewrite it as `UPDATE counters SET n = n + 1 WHERE id = $1`',
        'Run the SELECT twice and compare',
      ],
      answer: 2,
      explanation: "Under READ COMMITTED, an UPDATE that finds the row changed by a concurrent transaction waits, then applies to the newest committed version, so `n = n + 1` always builds on the latest value. Options A and B also prevent the lost update, but by raising 40001, which you must retry.",
    },
  ],
  exercises: [
    {
      id: 'b3-tx-retry',
      title: 'Retry whole transactions on 40001 and 40P01',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement `WithRetry(maxAttempts, fn)`. `fn` represents one complete transaction attempt (BEGIN through COMMIT).",
        "- Return `nil` as soon as `fn` succeeds.\n- Retry only when the error, possibly wrapped, has a `SQLState()` of `\"40001\"` or `\"40P01\"`. Use `errors.As` with an interface type so it works for any driver.\n- Return any other error immediately and unchanged.\n- After `maxAttempts` retryable failures return `fmt.Errorf(\"gave up after %d attempts: %w\", maxAttempts, lastErr)`.",
        "(In production you would also sleep with jittered backoff and stop on `ctx.Done()`; the tests keep it deterministic by leaving that out.)",
      ),
      starter: `package main

import "fmt"

// PgError stands in for a driver error such as *pgconn.PgError.
type PgError struct{ Code string }

func (e *PgError) Error() string    { return "SQLSTATE " + e.Code }
func (e *PgError) SQLState() string { return e.Code }

// WithRetry runs fn up to maxAttempts times. It retries only when fn's error
// (possibly wrapped) has SQLSTATE 40001 (serialization_failure) or 40P01
// (deadlock_detected). Any other error is returned immediately, unchanged.
// If every attempt fails with a retryable error, it returns
// fmt.Errorf("gave up after %d attempts: %w", maxAttempts, lastErr).
func WithRetry(maxAttempts int, fn func() error) error {
	// TODO: retry only SQLSTATE 40001 and 40P01 (use errors.As)
	return fn()
}

func main() {
	calls := 0
	err := WithRetry(5, func() error {
		calls++
		if calls < 3 {
			return fmt.Errorf("transfer: %w", &PgError{"40001"})
		}
		return nil
	})
	fmt.Println(calls, err)
}`,
      solution: `package main

import (
	"errors"
	"fmt"
)

// PgError stands in for a driver error such as *pgconn.PgError.
type PgError struct{ Code string }

func (e *PgError) Error() string    { return "SQLSTATE " + e.Code }
func (e *PgError) SQLState() string { return e.Code }

// WithRetry runs fn up to maxAttempts times. It retries only when fn's error
// (possibly wrapped) has SQLSTATE 40001 (serialization_failure) or 40P01
// (deadlock_detected). Any other error is returned immediately, unchanged.
// If every attempt fails with a retryable error, it returns
// fmt.Errorf("gave up after %d attempts: %w", maxAttempts, lastErr).
func WithRetry(maxAttempts int, fn func() error) error {
	var err error
	for range maxAttempts {
		err = fn()
		if err == nil {
			return nil
		}
		var se interface{ SQLState() string }
		if !errors.As(err, &se) || (se.SQLState() != "40001" && se.SQLState() != "40P01") {
			return err
		}
	}
	return fmt.Errorf("gave up after %d attempts: %w", maxAttempts, err)
}

func main() {
	calls := 0
	err := WithRetry(5, func() error {
		calls++
		if calls < 3 {
			return fmt.Errorf("transfer: %w", &PgError{"40001"})
		}
		return nil
	})
	fmt.Println(calls, err)
}`,
      hints: [
        "Declare `var se interface{ SQLState() string }` and call `errors.As(err, &se)`; it walks the `%w` chain for you.",
        "Loop `for range maxAttempts`, keeping the last error in a variable declared outside the loop.",
        "A non-retryable error should `return err` from inside the loop, so the caller can compare it with `==`.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"errors"
	"fmt"
	"testing"
)

func TestRetriesSerializationFailures(t *testing.T) {
	calls := 0
	err := WithRetry(5, func() error {
		calls++
		if calls < 3 {
			return fmt.Errorf("transfer: %w", &PgError{"40001"})
		}
		return nil
	})
	if err != nil || calls != 3 {
		t.Fatalf("got err=%v after %d calls; want nil after 3 calls (wrapped 40001 must be retried)", err, calls)
	}
}

func TestRetriesDeadlocks(t *testing.T) {
	calls := 0
	err := WithRetry(3, func() error {
		calls++
		if calls == 1 {
			return &PgError{"40P01"}
		}
		return nil
	})
	if err != nil || calls != 2 {
		t.Fatalf("got err=%v after %d calls; want nil after 2 calls (40P01 is retryable)", err, calls)
	}
}

func TestDoesNotRetryOtherErrors(t *testing.T) {
	unique := &PgError{"23505"}
	plain := errors.New("insufficient funds")
	for _, want := range []error{unique, plain} {
		calls := 0
		err := WithRetry(5, func() error { calls++; return want })
		if calls != 1 {
			t.Errorf("error %v was retried (%d calls); only 40001/40P01 should be", want, calls)
		}
		if err != want {
			t.Errorf("got %v, want the original error returned unchanged", err)
		}
	}
}

func TestGivesUp(t *testing.T) {
	calls := 0
	err := WithRetry(4, func() error { calls++; return &PgError{"40001"} })
	if calls != 4 {
		t.Fatalf("fn called %d times, want 4", calls)
	}
	var pe *PgError
	if err == nil || !errors.As(err, &pe) || pe.Code != "40001" {
		t.Fatalf("got %v; want a wrapped *PgError with code 40001", err)
	}
	if want := "gave up after 4 attempts: SQLSTATE 40001"; err.Error() != want {
		t.Fatalf("got %q, want %q", err.Error(), want)
	}
}` },
      expectedOutputDescription: "All four tests pass: retries on wrapped 40001 and 40P01, no retries for 23505 or plain errors, and the exact give-up message.",
    },
    {
      id: 'b3-tx-iso-table',
      title: 'Encode PostgreSQL\'s isolation table',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Implement `PossibleInPostgres(level, phenomenon)`: report whether PostgreSQL can exhibit the phenomenon at that level, per the docs (Table 13.1).",
        "Watch the two PostgreSQL-specific cells: READ UNCOMMITTED never shows dirty reads, and REPEATABLE READ never shows phantom reads.",
      ),
      starter: `package main

import "fmt"

type Level int

const (
	ReadUncommitted Level = iota
	ReadCommitted
	RepeatableRead
	Serializable
)

type Phenomenon int

const (
	DirtyRead Phenomenon = iota
	NonrepeatableRead
	PhantomRead
	SerializationAnomaly
)

// PossibleInPostgres reports whether PostgreSQL can exhibit phenomenon p at
// isolation level l (PostgreSQL docs, Table 13.1).
func PossibleInPostgres(l Level, p Phenomenon) bool {
	// TODO: encode Table 13.1 of the PostgreSQL docs
	return false
}

func main() {
	for l := ReadUncommitted; l <= Serializable; l++ {
		for p := DirtyRead; p <= SerializationAnomaly; p++ {
			fmt.Print(PossibleInPostgres(l, p), " ")
		}
		fmt.Println()
	}
}`,
      solution: `package main

import "fmt"

type Level int

const (
	ReadUncommitted Level = iota
	ReadCommitted
	RepeatableRead
	Serializable
)

type Phenomenon int

const (
	DirtyRead Phenomenon = iota
	NonrepeatableRead
	PhantomRead
	SerializationAnomaly
)

// PossibleInPostgres reports whether PostgreSQL can exhibit phenomenon p at
// isolation level l (PostgreSQL docs, Table 13.1).
func PossibleInPostgres(l Level, p Phenomenon) bool {
	if l == ReadUncommitted {
		l = ReadCommitted // PostgreSQL runs READ UNCOMMITTED as READ COMMITTED
	}
	switch l {
	case ReadCommitted:
		return p != DirtyRead
	case RepeatableRead:
		return p == SerializationAnomaly
	default:
		return false
	}
}

func main() {
	for l := ReadUncommitted; l <= Serializable; l++ {
		for p := DirtyRead; p <= SerializationAnomaly; p++ {
			fmt.Print(PossibleInPostgres(l, p), " ")
		}
		fmt.Println()
	}
}`,
      hints: [
        "Treat READ UNCOMMITTED as READ COMMITTED first.",
        "READ COMMITTED allows everything except dirty reads; REPEATABLE READ only allows serialization anomalies; SERIALIZABLE allows nothing.",
      ],
      check: { type: 'test', testCode: `package main

import "testing"

func TestTable(t *testing.T) {
	want := [4][4]bool{
		{false, true, true, true},    // READ UNCOMMITTED (behaves as READ COMMITTED)
		{false, true, true, true},    // READ COMMITTED
		{false, false, false, true},  // REPEATABLE READ (snapshot isolation: no phantoms in PG)
		{false, false, false, false}, // SERIALIZABLE (SSI)
	}
	names := []string{"READ UNCOMMITTED", "READ COMMITTED", "REPEATABLE READ", "SERIALIZABLE"}
	ph := []string{"dirty read", "nonrepeatable read", "phantom read", "serialization anomaly"}
	for l := range 4 {
		for p := range 4 {
			if got := PossibleInPostgres(Level(l), Phenomenon(p)); got != want[l][p] {
				t.Errorf("%s / %s: got %t, want %t", names[l], ph[p], got, want[l][p])
			}
		}
	}
}` },
      expectedOutputDescription: "`TestTable` passes for all 16 level/phenomenon pairs.",
    },
  ],
  realWorld: md(
    "- **PostgreSQL's SSI** comes from research by Cahill et al. and was implemented by Ports and Grittner (the docs cite it as [ports12]); it shipped in PostgreSQL 9.1 and is why its SERIALIZABLE does not block readers.\n- **Jepsen's PostgreSQL 12.3 analysis** ([jepsen.io](https://jepsen.io/analyses/postgresql-12.3)) found that SERIALIZABLE on a single node could occasionally exhibit G2-item anomalies due to a bug in conflict detection, which PostgreSQL developers then diagnosed and patched; it also confirmed that REPEATABLE READ behaves as (strong) snapshot isolation. Isolation guarantees are only as good as their implementation, and independent testing finds real bugs.\n- **CockroachDB defaults to SERIALIZABLE** and its docs walk through write skew prevented by it ([serializable transactions demo](https://www.cockroachlabs.com/docs/stable/demo-serializable)). Different defaults reflect different bets on safety vs throughput.\n- **Payments systems** commonly combine an atomic ledger update in one transaction with idempotency keys for retries across the network (see the B4 sagas lesson); the database transaction protects the money, the key protects against duplicate requests.",
  ),
  goConnection: {
    lessons: ['l2-errors', 'l2-errors-is-as', 'l2-interfaces', 'l1-func-values-closures', 'l5-transactions', 'l5-isolation'],
    note: md(
      "Retrying transactions is a Go error-handling exercise: match SQLSTATE codes with `errors.As` (`l2-errors-is-as`) against an interface (`l2-interfaces`) or pgx's `*pgconn.PgError`, and wrap the transaction as a closure `func(*sql.Tx) error` (`l1-func-values-closures`) so it can be re-run.",
      "The Level 5 lessons `l5-transactions` (BeginTx, the defer-Rollback idiom, a withTx helper) and `l5-isolation` (anomalies, row locks, retrying serialization failures) build the production version of this lesson's example on a real PostgreSQL.",
    ),
  },
  summary: [
    "ACID: atomic all-or-nothing, constraints hold, isolation to a chosen degree, committed data survives crashes (via the WAL).",
    "PostgreSQL defaults to READ COMMITTED: each statement gets a fresh snapshot; READ UNCOMMITTED behaves the same.",
    "REPEATABLE READ is snapshot isolation: stable reads, 40001 on concurrent updates of the same row, but write skew is possible.",
    "SERIALIZABLE (SSI) also detects read/write dependency cycles and aborts with 40001; non-blocking but needs retries.",
    "Retry the whole transaction on 40001/40P01, keep side effects out of it, and prefer atomic SQL for simple updates.",
  ],
  furtherReading: [
    { title: 'PostgreSQL: Transaction isolation', url: 'https://www.postgresql.org/docs/current/transaction-iso.html', kind: 'official' },
    { title: 'PostgreSQL: Serialization failure handling', url: 'https://www.postgresql.org/docs/current/mvcc-serialization-failure-handling.html', kind: 'official' },
    { title: 'PostgreSQL: Repeatable Read isolation level', url: 'https://www.postgresql.org/docs/current/transaction-iso.html#XACT-REPEATABLE-READ', kind: 'official' },
    { title: 'Jepsen: Consistency models (serializable, snapshot isolation)', url: 'https://jepsen.io/consistency', kind: 'official' },
    { title: 'Jepsen: PostgreSQL 12.3 analysis', url: 'https://jepsen.io/analyses/postgresql-12.3', kind: 'blog' },
  ],
	thinking: {
		model: 'Isolation levels are promises about which other transactions you are allowed to notice. Draw two transactions as two timelines side by side and ask: what did each one read, what did it decide from that read, and is the decision still true when it commits?',
		questions: [
			'Does this code read a value, decide in Go, then write based on that decision (read-modify-write)?',
			'Which invariant spans more than one row, such as "at least one doctor on call"?',
			'What isolation level is this transaction actually running at (PostgreSQL defaults to READ COMMITTED)?',
			'If the database aborts this transaction with a serialization error, does the code retry the whole thing?',
			'Are there side effects (emails, HTTP calls) inside the transaction that a retry would repeat?',
		],
		approach: [
			'Write the invariant in one sentence and list the rows it depends on.',
			'Interleave two concurrent runs on paper and look for a lost update or write skew.',
			'Pick the cheapest fix that holds: a single atomic SQL statement, then a row lock (`FOR UPDATE`), then SERIALIZABLE with retries.',
			'Wrap the transaction in a retry loop for SQLSTATE 40001 and 40P01, with a cap and backoff, and move side effects after commit.',
			'Prove it with a concurrent test that runs the conflicting operations at the same time.',
		],
		rulesOfThumb: [
			'If you can express the change as one `UPDATE ... SET x = x + 1 WHERE ...`, do that; the database makes it atomic.',
			'Snapshot isolation (REPEATABLE READ in PostgreSQL) stops lost updates on the same row but not write skew across rows.',
			'SERIALIZABLE is the simplest correct option when invariants span rows, as long as every caller retries.',
			'Keep transactions short; long ones hold locks and snapshots and make conflicts more likely.',
		],
		misconceptions: [
			{ myth: 'Wrapping code in a transaction makes it safe under concurrency.', reality: 'At READ COMMITTED a transaction gives atomicity, not isolation from concurrent writers; read-then-write logic can still lose updates.' },
			{ myth: 'A serialization failure is a bug to be fixed.', reality: 'It is the database doing its job; the correct response is to retry the whole transaction.' },
		],
		models: ['invariants-first', 'run-it-in-your-head', 'assume-it-happens-twice'],
	},
}
