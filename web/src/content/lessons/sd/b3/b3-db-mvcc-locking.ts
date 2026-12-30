import type { Lesson } from '../../../../types/content.ts'
import { fence, md } from './md.ts'

export const lesson: Lesson = {
  id: 'b3-db-mvcc-locking',
  moduleId: 'b3-m4-transactions',
  title: 'MVCC, row locks and deadlocks',
  minutes: 40,
  objectives: [
    'Explain how MVCC lets readers and writers proceed without blocking each other',
    'Apply the xmin/xmax visibility rule to decide which row version a snapshot sees',
    'Explain why UPDATE creates dead tuples and what VACUUM, bloat and the xmin horizon are',
    'Use row-level locks (FOR UPDATE, NOWAIT, SKIP LOCKED) and understand how deadlocks are detected',
    'Implement an MVCC visibility check and a waits-for-graph deadlock detector in Go',
  ],
  skills: ['databases', 'concurrency', 'data-structures'],
  glossary: ['sd-mvcc', 'sd-row-lock', 'sd-deadlock', 'sd-snapshot-isolation', 'sd-optimistic-locking', 'sd-skip-locked', 'sd-lost-update'],
  intro: md(
    "If a database protected every row with a plain read/write lock, a long report would block every update to the rows it reads, and every update would block readers. **Multiversion concurrency control (MVCC)** avoids that: an `UPDATE` does not overwrite a row, it writes a **new version** and marks the old one as superseded. Each transaction reads through a **snapshot** that picks the version it should see. Readers never wait for writers and writers never wait for readers.",
    "Writers still conflict with writers: two transactions updating the same row must be ordered, so the second waits on a **row lock**. And wherever transactions wait on each other, they can wait in a circle: a **deadlock**, which the database must detect and break.",
    "MVCC also leaves garbage: old versions nobody can see any more. In PostgreSQL that cleanup is **VACUUM**, and much of operating PostgreSQL well is keeping VACUUM able to do its job.",
  ),
  analogy: md(
    "A wiki keeps every revision of a page. A reader who opened the page at 10:00 keeps reading the 10:00 revision even while someone saves a new one; nobody waits. Two editors saving the *same* page at once must take turns (a lock). Old revisions nobody is reading are eventually purged by a janitor (VACUUM), but the janitor cannot purge a revision while anyone still has it open, which is why one reader who never closes the tab makes the archive grow forever.",
  ),
  visual: {
    spec: { kind: 'dblab', props: { scenario: 'mvcc' } },
    caption: md(
      "Each row is shown as its chain of versions with `xmin` (creating transaction) and `xmax` (deleting/updating transaction). Start two transactions, update a row in one, and see which version each snapshot picks. Then commit and run VACUUM to see when a dead version can actually be removed. This is a **simulation** modelled on PostgreSQL's heap tuples; real visibility checks also consult commit status (pg_xact) and hint bits.",
    ),
  },
  moreVisuals: [
    {
      spec: { kind: 'dblab', props: { scenario: 'row-locking' } },
      caption: md(
        "Run `SELECT ... FOR UPDATE` in one transaction and a plain `SELECT`, an `UPDATE`, and a `SELECT ... FOR UPDATE NOWAIT` in another. Only the writers and lockers wait (or fail immediately with NOWAIT); the plain read goes straight through. Simulation.",
      ),
    },
    {
      spec: { kind: 'dblab', props: { scenario: 'deadlock' } },
      caption: md(
        "Two transfers lock two accounts in opposite orders. Watch the waits-for graph form a cycle, the detector pick a victim, and the victim fail with SQLSTATE 40P01. Then make both lock in ascending id order and see the cycle disappear. Simulation; in PostgreSQL the check runs after a waiter has waited `deadlock_timeout`.",
      ),
    },
  ],
  internals: md(
    "### PostgreSQL (documented behavior)",
    "- Every heap tuple header carries **`t_xmin`** (the inserting transaction id) and **`t_xmax`** (the deleting or locking transaction id). An `UPDATE` is, physically, a delete of the old version plus an insert of a new one: the old version gets `xmax` set, the new version gets `xmin` set, and the old version's `t_ctid` points to the new one.\n- A snapshot records which transaction ids were already finished when it was taken. A version is visible if its inserter committed *before the snapshot* (or is the reader itself) and its deleter, if any, did *not* commit before the snapshot. READ COMMITTED takes a snapshot per statement; REPEATABLE READ and SERIALIZABLE take one per transaction.\n- **Plain `SELECT` takes no row locks.** Row-level locks block only writers and lockers of the same row. The four modes, weakest to strongest: `FOR KEY SHARE`, `FOR SHARE`, `FOR NO KEY UPDATE` (taken by ordinary UPDATEs), `FOR UPDATE` (taken by DELETE and by UPDATEs of key columns). `NOWAIT` fails immediately instead of waiting; `SKIP LOCKED` skips locked rows (useful for job queues).\n- A waiting lock request waits indefinitely unless a deadlock is detected (or `lock_timeout`/`statement_timeout` fires). After waiting **`deadlock_timeout` (default 1s)**, the backend checks for a deadlock; if one exists, one transaction is aborted with `ERROR: deadlock detected` (SQLSTATE **40P01**). Which one is not predictable. The docs' advice: acquire locks in a **consistent order**, and retry on 40P01.\n- Dead tuples are removed by **VACUUM** (normally autovacuum). It can only remove a version whose deleter committed before the oldest snapshot still in use: one long-running transaction holds back cleanup for the whole database. VACUUM also maintains the visibility map (for index-only scans) and **freezes** old tuples, because transaction ids are 32-bit and comparisons wrap around after about 2 billion; skipping freezing for too long leads to forced anti-wraparound vacuums and, in the worst case, the server refusing new transactions.",
    "### General theory",
    "MVCC is one of two classic answers to concurrency control. The other, **two-phase locking (2PL)**, makes readers take shared locks and hold them to commit, which gives serializability at the cost of readers and writers blocking each other. Many systems mix them: MVCC for reads, locks for write-write conflicts. Deadlock handling is either **prevention** (lock ordering, wait-die/wound-wait) or **detection** (find a cycle in the *waits-for graph*, abort a member), which is what PostgreSQL does.",
    "### Simplifications in the Go example",
    "The example assigns a transaction id on `Begin` (PostgreSQL assigns one lazily, only when a transaction first writes), keeps commit status in a map (PostgreSQL uses the commit log `pg_xact`), stores versions in a slice instead of pages, and uses the oldest *running* transaction as the VACUUM horizon (PostgreSQL uses the oldest snapshot `xmin`, including replicas' with `hot_standby_feedback` and replication slots).",
  ),
  deepDive: md(
    "### Seeing versions in real PostgreSQL",
    "`xmin`, `xmax` and `ctid` are hidden system columns you can select:",
    fence(`CREATE TABLE t (k text PRIMARY KEY, v int);
INSERT INTO t VALUES ('x', 10);
SELECT xmin, xmax, ctid, * FROM t;   -- e.g. xmin=741 xmax=0 ctid=(0,1)
UPDATE t SET v = 20 WHERE k = 'x';
SELECT xmin, xmax, ctid, * FROM t;   -- a new version: xmin=742 ctid=(0,2)`, 'sql'),
    "The transaction ids are illustrative; yours will differ. The old version at `(0,1)` is still on the page, invisible, until pruning or VACUUM removes it. The `pageinspect` extension shows the raw tuples on a page.",
    "### Why UPDATE-heavy tables bloat",
    "Every update leaves a dead version. If dead versions are produced faster than VACUUM removes them, or if a long transaction pins the horizon, the table and its indexes grow (bloat), scans read more pages, and caches hold less useful data. HOT updates help (pruned within the page, no index entries), which is one more reason not to index frequently updated columns.",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'A Postgres-backed job queue with SKIP LOCKED',
        design: {
          nodes: [
            { id: 'client', kind: 'client', label: 'Clients', x: 90, y: 250 },
            { id: 'lb', kind: 'load-balancer', label: 'Load balancer', x: 270, y: 250, replicas: 2 },
            { id: 'api', kind: 'go-service', label: 'API (Go)', x: 470, y: 250, replicas: 3 },
            { id: 'db', kind: 'postgres', label: 'Postgres', x: 730, y: 250, replicas: 2, config: { tables: 'orders, jobs', autovacuum: 'on', deadlock_timeout: '1s' } },
            { id: 'worker', kind: 'worker', label: 'Job workers (Go)', x: 730, y: 470, replicas: 4, config: { claim: 'FOR UPDATE SKIP LOCKED' } },
            { id: 'mon', kind: 'monitoring', label: 'Monitoring', x: 470, y: 470 },
          ],
          edges: [
            { id: 'e1', from: 'client', to: 'lb', protocol: 'https' },
            { id: 'e2', from: 'lb', to: 'api', protocol: 'http' },
            { id: 'e3', from: 'api', to: 'db', protocol: 'sql', label: 'INSERT order + job' },
            { id: 'e4', from: 'worker', to: 'db', protocol: 'sql', label: 'claim job' },
            { id: 'e5', from: 'db', to: 'mon', protocol: 'otlp', async: true, label: 'dead tuples, lock waits' },
          ],
          flows: [
            {
              id: 'f1', name: 'Enqueue and claim a job',
              steps: [
                { edge: 'e1' }, { edge: 'e2' },
                { edge: 'e3', note: 'One transaction inserts the order and a jobs row: both commit or neither does.' },
                { edge: 'e3', reverse: true },
                { edge: 'e4', note: 'Each worker runs SELECT ... FROM jobs WHERE status = \'ready\' ORDER BY id LIMIT 1 FOR UPDATE SKIP LOCKED: four workers grab four different rows, none waits.' },
                { edge: 'e4', reverse: true, note: 'The worker processes the job and marks it done in the same transaction; a crash rolls back and releases the row lock.' },
                { edge: 'e5', note: 'Every status update leaves a dead tuple: watch n_dead_tup and autovacuum on the jobs table.' },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "Row locks are not only a hazard: `FOR UPDATE SKIP LOCKED` turns a table into a work queue where competing Go workers claim different rows without blocking each other. The price is MVCC churn on a small, hot table, so autovacuum settings for that table matter.",
    ),
  },
  tradeoffs: md(
    "- **MVCC vs locking for reads.** MVCC gives non-blocking reads and consistent snapshots, but pays with extra storage, dead-tuple cleanup and transaction-id wraparound management. Lock-based reads need no cleanup but make readers and writers wait for each other.\n- **Pessimistic locks (`FOR UPDATE`) vs optimistic checks** (`UPDATE ... WHERE version = $1`, or REPEATABLE READ/SERIALIZABLE with retries). Pessimistic locking wastes no work but blocks and can deadlock; optimistic never blocks but wastes work and must retry when conflicts are common.\n- **Wait, fail fast or skip.** Waiting (default) is simplest; `NOWAIT` or a short `lock_timeout` turns contention into fast errors that a caller can handle; `SKIP LOCKED` is right for queues and wrong for anything that must see every row.\n- **Deadlock detection delay.** A lower `deadlock_timeout` reports real deadlocks sooner but runs the (relatively expensive) check more often under ordinary lock waits; the docs call the 1s default about the smallest value you would want in practice.\n- **Aggressive vs relaxed autovacuum.** More frequent vacuuming of hot tables keeps bloat down at the cost of background I/O; too relaxed and you pay later in bloat, slower scans or emergency anti-wraparound vacuums.",
  ),
  example: {
    runnable: true,
    code: `package main

import "fmt"

// Version is one physical row version, like a PostgreSQL heap tuple:
// Xmin = inserting transaction, Xmax = deleting/updating transaction (0 = none).
type Version struct {
	Key        string
	Val        int
	Xmin, Xmax int
}

// Snapshot: transactions with id >= Xmax, or listed in Active, are invisible.
type Snapshot struct {
	Xmax   int
	Active map[int]bool
}

type Store struct {
	nextID    int
	committed map[int]bool
	running   map[int]bool
	versions  []*Version
}

func NewStore() *Store {
	return &Store{nextID: 1, committed: map[int]bool{}, running: map[int]bool{}}
}

func (s *Store) Begin() int {
	id := s.nextID
	s.nextID++
	s.running[id] = true
	return id
}

func (s *Store) Commit(id int) { delete(s.running, id); s.committed[id] = true }

func (s *Store) TakeSnapshot() Snapshot {
	active := map[int]bool{}
	for id := range s.running {
		active[id] = true
	}
	return Snapshot{Xmax: s.nextID, Active: active}
}

func (s *Store) sees(snap Snapshot, self, xid int) bool {
	return xid == self || (s.committed[xid] && xid < snap.Xmax && !snap.Active[xid])
}

// visible: the inserter is visible to us and the deleter (if any) is not.
func (s *Store) visible(v *Version, snap Snapshot, self int) bool {
	return s.sees(snap, self, v.Xmin) && (v.Xmax == 0 || !s.sees(snap, self, v.Xmax))
}

func (s *Store) Get(key string, snap Snapshot, self int) int {
	for _, v := range s.versions {
		if v.Key == key && s.visible(v, snap, self) {
			return v.Val
		}
	}
	return -1
}

func (s *Store) Insert(self int, key string, val int) {
	s.versions = append(s.versions, &Version{Key: key, Val: val, Xmin: self})
}

// Update never overwrites: it stamps Xmax on the current version and appends a new one.
func (s *Store) Update(self int, key string, val int) {
	snap := s.TakeSnapshot()
	for _, v := range s.versions {
		if v.Key == key && s.visible(v, snap, self) {
			v.Xmax = self
		}
	}
	s.Insert(self, key, val)
}

// Vacuum removes versions whose deleter committed before every running transaction began.
func (s *Store) Vacuum() (removed int) {
	horizon := s.nextID
	for id := range s.running {
		horizon = min(horizon, id)
	}
	kept := s.versions[:0]
	for _, v := range s.versions {
		if v.Xmax != 0 && s.committed[v.Xmax] && v.Xmax < horizon {
			removed++
			continue
		}
		kept = append(kept, v)
	}
	s.versions = kept
	return removed
}

func (s *Store) dump() {
	for _, v := range s.versions {
		fmt.Printf("  %s=%d xmin=%d xmax=%d\\n", v.Key, v.Val, v.Xmin, v.Xmax)
	}
}

func main() {
	s := NewStore()
	t1 := s.Begin()
	s.Insert(t1, "x", 10)
	s.Commit(t1)

	rc := s.Begin() // READ COMMITTED: new snapshot per statement
	rr := s.Begin() // REPEATABLE READ: one snapshot for the whole transaction
	rrSnap := s.TakeSnapshot()
	fmt.Println("first read:  rc =", s.Get("x", s.TakeSnapshot(), rc), " rr =", s.Get("x", rrSnap, rr))

	w := s.Begin()
	s.Update(w, "x", 20)
	fmt.Println("w updated x but has not committed:")
	fmt.Println("  rc =", s.Get("x", s.TakeSnapshot(), rc), " rr =", s.Get("x", rrSnap, rr), " w =", s.Get("x", s.TakeSnapshot(), w))
	s.Commit(w)

	fmt.Println("second read: rc =", s.Get("x", s.TakeSnapshot(), rc), " rr =", s.Get("x", rrSnap, rr))
	fmt.Println("versions:")
	s.dump()

	s.Commit(rc)
	fmt.Println("vacuum while rr runs, removed:", s.Vacuum())
	s.Commit(rr)
	fmt.Println("vacuum after rr ends, removed:", s.Vacuum())
	s.dump()
}`,
    expectedOutput: `first read:  rc = 10  rr = 10
w updated x but has not committed:
  rc = 10  rr = 10  w = 20
second read: rc = 20  rr = 10
versions:
  x=10 xmin=1 xmax=4
  x=20 xmin=4 xmax=0
vacuum while rr runs, removed: 0
vacuum after rr ends, removed: 1
  x=20 xmin=4 xmax=0`,
  },
  walkthrough: [
    { lines: [5, 17], text: "A `Version` is one physical row version with `Xmin` and `Xmax`, the same idea as PostgreSQL's `t_xmin`/`t_xmax`. A `Snapshot` records the next unassigned transaction id (`Xmax`) and the ids that were still running: both groups are invisible to it." },
    { lines: [19, 45], text: "The store hands out increasing transaction ids, tracks which are running and which committed, and takes snapshots by copying the running set." },
    { lines: [47, 54], text: "The visibility rule in two lines: a transaction id \"is seen\" if it is ourselves, or it committed and is in the snapshot's past. A version is visible if its inserter is seen and its deleter (if any) is not." },
    { lines: [56, 78], text: "`Get` returns the first visible version. `Update` never overwrites: it stamps our id into the old version's `Xmax` and appends a new version with our id as `Xmin`. (It skips the write-write conflict check a real database does with row locks.)" },
    { lines: [80, 96], text: "`Vacuum` removes a version only if its deleter committed *and* is older than every running transaction, so nobody could still need the old version." },
    { lines: [104, 113], text: "Transaction 1 inserts x=10 and commits. Then two readers start: `rc` will take a fresh snapshot for each read (READ COMMITTED), `rr` keeps the snapshot it took at its first read (REPEATABLE READ). Both see 10." },
    { lines: [115, 119], text: "Writer `w` updates x to 20 but has not committed. Both readers still see 10 (no dirty reads, and no waiting either), while `w` sees its own 20." },
    { lines: [121, 123], text: "After `w` commits, `rc`'s new snapshot sees 20: a non-repeatable read. `rr` still sees 10 from its snapshot. Two physical versions exist: x=10 with xmax=4 and x=20 with xmin=4." },
    { lines: [125, 130], text: "VACUUM cannot remove the old version while `rr` (transaction 3, older than the deleter 4) is still running: it might still read it. Once `rr` ends, the dead version is removed. That is exactly how one long transaction causes bloat." },
  ],
  failureExperiment: {
    spec: { kind: 'dblab', props: { scenario: 'deadlock' } },
    instructions: md(
      "Cause a deadlock, then design it away.",
      "1. T1: `BEGIN; UPDATE accounts SET balance = balance - 10 WHERE id = 1;`\n2. T2: `BEGIN; UPDATE accounts SET balance = balance - 10 WHERE id = 2;`\n3. T1: `UPDATE accounts SET balance = balance + 10 WHERE id = 2;` **Expect:** T1 waits for T2's row lock.\n4. T2: `UPDATE accounts SET balance = balance + 10 WHERE id = 1;` **Expect:** a cycle T1 → T2 → T1 in the waits-for graph; after the deadlock timeout one transaction fails with `deadlock detected` (40P01) and the other proceeds.\n5. Re-run with both transactions updating the **lower id first**. **Expect:** T2 simply waits for T1 to commit; no cycle can form.\n6. Bonus: keep one REPEATABLE READ transaction open, update a row 100 times in another session, and run VACUUM. **Expect:** the dead versions are not removed until the old transaction ends.",
    ),
  },
  production: md(
    "- **Watch for long transactions.** `SELECT pid, now() - xact_start AS age, state, backend_xmin FROM pg_stat_activity ORDER BY xact_start` finds sessions pinning the VACUUM horizon. `idle in transaction` sessions are the usual culprits; `idle_in_transaction_session_timeout` ends them. Abandoned replication slots and replicas with `hot_standby_feedback` can pin it too.\n- **Monitor bloat and autovacuum.** `pg_stat_user_tables` (`n_dead_tup`, `last_autovacuum`, `n_tup_hot_upd`) per table; tune per-table autovacuum thresholds for small hot tables such as job queues. Track `age(datfrozenxid)` per database to stay far from wraparound.\n- **Investigate lock waits.** `pg_locks` joined with `pg_stat_activity`, or `pg_blocking_pids(pid)`, shows who blocks whom. Turn on `log_lock_waits` to log waits longer than `deadlock_timeout`. PostgreSQL logs every detected deadlock with the statements involved.\n- **Bound waiting from Go.** Set `lock_timeout` (e.g. per transaction with `SET LOCAL lock_timeout = '2s'`) and pass a `context.Context` with a deadline to `QueryContext`/`ExecContext`; a cancelled context makes the driver cancel the query.\n- **Retry 40P01** with the same whole-transaction retry loop used for 40001, and fix the lock order that caused it.",
  ),
  mistakes: [
    {
      title: 'Locking in argument order instead of a global order',
      wrong: `func transfer(from, to *Account, amt int) {
	from.mu.Lock()
	defer from.mu.Unlock()
	to.mu.Lock() // transfer(a, b) and transfer(b, a) at once: deadlock
	defer to.mu.Unlock()
	from.balance -= amt
	to.balance += amt
}`,
      right: `func transfer(from, to *Account, amt int) {
	first, second := from, to
	if second.id < first.id {
		first, second = second, first
	}
	first.mu.Lock()
	defer first.mu.Unlock()
	second.mu.Lock()
	defer second.mu.Unlock()
	from.balance -= amt
	to.balance += amt
}`,
      explanation: md(
        "Exactly the database deadlock, in Go. If every goroutine is stuck, the runtime reports:",
        fence(`fatal error: all goroutines are asleep - deadlock!`, 'text'),
        "If other goroutines are still running (an HTTP server), there is no error at all: the two requests hang forever. Go has no deadlock detector for this case, so prevention (a global lock order) is the only defence. The same rule applies to SQL: update rows in ascending primary-key order.",
      ),
    },
    {
      title: 'Holding a transaction open across slow work',
      wrong: `tx, _ := db.BeginTx(ctx, nil)
tx.ExecContext(ctx, "UPDATE orders SET status = 'paying' WHERE id = $1", id)
resp, err := paymentClient.Charge(ctx, req) // seconds, maybe minutes
tx.ExecContext(ctx, "UPDATE orders SET status = 'paid' WHERE id = $1", id)
tx.Commit()`,
      right: `// 1. short tx: mark 'paying' and commit
// 2. call the payment provider outside any transaction (with an idempotency key)
// 3. short tx: record the result`,
      explanation: "The row lock from the first UPDATE is held during the network call, so every other writer of that order waits, and the open transaction pins the VACUUM horizon for the whole database. Keep transactions to database work only; use state columns and idempotency keys to make the multi-step flow safe.",
    },
    {
      title: 'Expecting a plain SELECT to block concurrent updates',
      wrong: `SELECT stock FROM items WHERE id = $1;      -- 1 left
-- ... decide to sell it ...
UPDATE items SET stock = stock - 1 WHERE id = $1;`,
      right: `SELECT stock FROM items WHERE id = $1 FOR UPDATE;
-- or: UPDATE items SET stock = stock - 1 WHERE id = $1 AND stock > 0 RETURNING stock;`,
      explanation: "Under MVCC a plain SELECT takes no row lock, so two requests can both see `stock = 1` and both sell. Either lock the row you base the decision on (`FOR UPDATE`) or make the decision part of the UPDATE's WHERE clause and check the affected row count.",
    },
  ],
  bestPractices: [
    "Acquire row locks in a consistent order (e.g. ascending primary key) across all code paths.",
    "Keep transactions short; never wait on users or external services inside one.",
    "Set `lock_timeout` and `idle_in_transaction_session_timeout`, and pass context deadlines from Go.",
    "Use `FOR UPDATE SKIP LOCKED` for queue-like tables and `NOWAIT` where failing fast is better than waiting.",
    "Monitor `n_dead_tup`, autovacuum activity, the oldest transaction age and `age(datfrozenxid)`.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: "In PostgreSQL, transaction A runs a long `SELECT` over a table while transaction B updates rows in it. What happens?",
      options: [
        'B waits until A\'s SELECT finishes',
        'A waits until B commits',
        'Neither waits: A reads the versions visible to its snapshot, B writes new versions',
        'A fails with a serialization error',
      ],
      answer: 2,
      explanation: "That is the point of MVCC: plain SELECTs take no row locks, and writers create new versions instead of overwriting. Writers only wait for other writers (or explicit lockers) of the same row.",
    },
    {
      kind: 'predict',
      prompt: "A tiny lock manager follows the chain of waits to detect deadlocks. What does it print?",
      code: `package main

import "fmt"

func main() {
	holder := map[string]int{} // row -> transaction holding its lock
	waitsFor := map[int]int{}  // transaction -> transaction it waits for
	lock := func(tx int, row string) {
		h, held := holder[row]
		if !held || h == tx {
			holder[row] = tx
			fmt.Printf("T%d locks %s\\n", tx, row)
			return
		}
		// follow the chain of waits starting at the holder
		for cur, ok := h, true; ok; cur, ok = waitsFor[cur] {
			if cur == tx {
				fmt.Printf("T%d -> %s: deadlock, T%d aborted (40P01)\\n", tx, row, tx)
				return
			}
		}
		waitsFor[tx] = h
		fmt.Printf("T%d waits for T%d\\n", tx, h)
	}
	lock(1, "A")
	lock(2, "B")
	lock(1, "B")
	lock(2, "A")
}`,
      answer: `T1 locks A
T2 locks B
T1 waits for T2
T2 -> A: deadlock, T2 aborted (40P01)`,
      explanation: "T1 holds A, T2 holds B. T1 asks for B and waits for T2. When T2 asks for A, following the waits chain from A's holder (T1) leads back to T2: a cycle. This simulator aborts the transaction that closed the cycle; PostgreSQL aborts *one* of the participants after `deadlock_timeout`, and which one is not predictable.",
    },
    {
      kind: 'mcq',
      prompt: "A table gets 1,000 updates per second and keeps growing although the row count is constant. `pg_stat_activity` shows a session `idle in transaction` since yesterday. What is the most likely cause?",
      options: [
        'The table has too many indexes',
        'The idle transaction\'s snapshot holds back the VACUUM horizon, so dead versions cannot be removed',
        'autovacuum is disabled by default',
        'UPDATE in PostgreSQL never creates new versions',
      ],
      answer: 1,
      explanation: "VACUUM may only remove versions that no running snapshot could still see. An old open transaction (even an idle one) pins that horizon, so every update since then leaves a dead tuple that must stay. End the session and set `idle_in_transaction_session_timeout`.",
    },
    {
      kind: 'findbug',
      prompt: "Two goroutines run `transfer(a, b, 10)` and `transfer(b, a, 5)` concurrently. Which line introduces the deadlock risk?",
      code: `func transfer(from, to *Account, amt int) {
	from.mu.Lock()
	defer from.mu.Unlock()
	to.mu.Lock()
	defer to.mu.Unlock()
	from.balance -= amt
	to.balance += amt
}`,
      bugLines: [2, 4],
      explanation: "Locks are taken in argument order, so the two calls take a and b in opposite orders and can each hold one while waiting for the other. Sort by a stable key (account id) and always lock the smaller one first.",
    },
  ],
  exercises: [
    {
      id: 'b3-mvcc-visible',
      title: 'Implement the MVCC visibility rule',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement `Visible(v, snap, self, committed)` for transaction `self` reading with snapshot `snap`.",
        "A transaction id `x` is **seen** if `x == self`, or `committed(x)` and `x < snap.Xmax` and `x` is not in `snap.Active`. A version is visible when its inserter (`Xmin`) is seen and it has no deleter (`Xmax == 0`) or its deleter is **not** seen.",
        "The tests cover the tricky cases: aborted inserters and deleters, transactions committed after the snapshot, and our own inserts and deletes.",
      ),
      starter: `package main

import "fmt"

type Version struct {
	Val        int
	Xmin, Xmax int // Xmax == 0: never deleted/updated
}

// Snapshot: a transaction id is "in the past" for this snapshot when it is
// < Xmax and not listed in Active (still running when the snapshot was taken).
type Snapshot struct {
	Xmax   int
	Active map[int]bool
}

// Visible reports whether version v is visible to transaction self reading
// with snapshot snap. committed reports whether a transaction has committed
// (aborted and running transactions return false).
//
// Rules: the inserting transaction (Xmin) must be self, or committed and in
// the snapshot's past; and the version must not be deleted by a transaction
// (Xmax) that is self, or committed and in the snapshot's past.
func Visible(v Version, snap Snapshot, self int, committed func(int) bool) bool {
	// TODO: apply the inserter and deleter rules
	return false
}

func main() {
	committed := func(xid int) bool { return xid == 1 || xid == 4 }
	snap := Snapshot{Xmax: 5, Active: map[int]bool{3: true}}
	fmt.Println(Visible(Version{10, 1, 0}, snap, 2, committed)) // true
	fmt.Println(Visible(Version{20, 3, 0}, snap, 2, committed)) // false: 3 still running
}`,
      solution: `package main

import "fmt"

type Version struct {
	Val        int
	Xmin, Xmax int // Xmax == 0: never deleted/updated
}

// Snapshot: a transaction id is "in the past" for this snapshot when it is
// < Xmax and not listed in Active (still running when the snapshot was taken).
type Snapshot struct {
	Xmax   int
	Active map[int]bool
}

// Visible reports whether version v is visible to transaction self reading
// with snapshot snap. committed reports whether a transaction has committed
// (aborted and running transactions return false).
//
// Rules: the inserting transaction (Xmin) must be self, or committed and in
// the snapshot's past; and the version must not be deleted by a transaction
// (Xmax) that is self, or committed and in the snapshot's past.
func Visible(v Version, snap Snapshot, self int, committed func(int) bool) bool {
	seen := func(xid int) bool {
		return xid == self || (committed(xid) && xid < snap.Xmax && !snap.Active[xid])
	}
	return seen(v.Xmin) && (v.Xmax == 0 || !seen(v.Xmax))
}

func main() {
	committed := func(xid int) bool { return xid == 1 || xid == 4 }
	snap := Snapshot{Xmax: 5, Active: map[int]bool{3: true}}
	fmt.Println(Visible(Version{10, 1, 0}, snap, 2, committed)) // true
	fmt.Println(Visible(Version{20, 3, 0}, snap, 2, committed)) // false: 3 still running
}`,
      hints: [
        "Write a small closure `seen := func(xid int) bool { ... }` and use it for both Xmin and Xmax.",
        "An aborted transaction is never `committed`, so an aborted insert is invisible and an aborted delete \"never happened\".",
        "Committed *after* the snapshot means `xid >= snap.Xmax` or `snap.Active[xid]`: still invisible to this snapshot.",
      ],
      check: { type: 'test', testCode: `package main

import "testing"

func TestVisible(t *testing.T) {
	// xids 1, 4 and 6 committed; 3 is running; 5 aborted. We are xid 7.
	// Snapshot taken when 3 was running and the next xid was 6, so 6 is "in the future".
	committed := func(xid int) bool { return xid == 1 || xid == 4 || xid == 6 }
	snap := Snapshot{Xmax: 6, Active: map[int]bool{3: true, 7: true}}
	const self = 7
	cases := []struct {
		name string
		v    Version
		want bool
	}{
		{"committed insert, never deleted", Version{1, 1, 0}, true},
		{"insert by running tx 3", Version{2, 3, 0}, false},
		{"insert by aborted tx 5", Version{3, 5, 0}, false},
		{"insert committed after our snapshot (xid 6)", Version{4, 6, 0}, false},
		{"our own insert", Version{5, self, 0}, true},
		{"deleted by committed tx 4", Version{6, 1, 4}, false},
		{"delete by running tx 3 is not visible yet", Version{7, 1, 3}, true},
		{"delete by aborted tx 5 never happened", Version{8, 1, 5}, true},
		{"delete committed after our snapshot (xid 6)", Version{9, 1, 6}, true},
		{"deleted by ourselves", Version{10, 1, self}, false},
		{"our own insert, then our own update", Version{11, self, self}, false},
	}
	for _, c := range cases {
		if got := Visible(c.v, snap, self, committed); got != c.want {
			t.Errorf("%s: Visible(%+v) = %t, want %t", c.name, c.v, got, c.want)
		}
	}
}` },
      expectedOutputDescription: "`TestVisible` passes all 11 cases.",
    },
    {
      id: 'b3-mvcc-deadlock',
      title: 'Detect a deadlock in a waits-for graph',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "Implement `HasCycle(waitsFor)`. `waitsFor[a]` lists the transactions that `a` is waiting for (a transaction may wait for several, e.g. for share-lock holders). Return true if any cycle exists, including a cycle not reachable from the first key you visit, and a self-loop.",
        "Your answer must not depend on map iteration order: the test runs each case 20 times.",
      ),
      starter: `package main

import "fmt"

// HasCycle reports whether the waits-for graph contains a cycle (a deadlock).
// waitsFor[a] lists the transactions that a is waiting for.
func HasCycle(waitsFor map[int][]int) bool {
	// TODO: depth-first search; a back edge to a node on the current path is a cycle
	return false
}

func main() {
	fmt.Println(HasCycle(map[int][]int{1: {2}, 2: {3}}))
	fmt.Println(HasCycle(map[int][]int{1: {2}, 2: {3}, 3: {1}}))
}`,
      solution: `package main

import "fmt"

// HasCycle reports whether the waits-for graph contains a cycle (a deadlock).
// waitsFor[a] lists the transactions that a is waiting for.
func HasCycle(waitsFor map[int][]int) bool {
	const (
		unvisited = iota
		onPath
		done
	)
	state := map[int]int{}
	var visit func(n int) bool
	visit = func(n int) bool {
		state[n] = onPath
		for _, m := range waitsFor[n] {
			if state[m] == onPath {
				return true
			}
			if state[m] == unvisited && visit(m) {
				return true
			}
		}
		state[n] = done
		return false
	}
	for n := range waitsFor {
		if state[n] == unvisited && visit(n) {
			return true
		}
	}
	return false
}

func main() {
	fmt.Println(HasCycle(map[int][]int{1: {2}, 2: {3}}))
	fmt.Println(HasCycle(map[int][]int{1: {2}, 2: {3}, 3: {1}}))
}`,
      hints: [
        "Depth-first search with three states per node: unvisited, on the current path, done.",
        "Reaching a node that is *on the current path* means you found a back edge: a cycle.",
        "Start a DFS from every unvisited key, not just one, so disconnected cycles are found.",
      ],
      check: { type: 'test', testCode: `package main

import "testing"

func TestHasCycle(t *testing.T) {
	cases := []struct {
		name string
		g    map[int][]int
		want bool
	}{
		{"empty", map[int][]int{}, false},
		{"chain 1->2->3", map[int][]int{1: {2}, 2: {3}}, false},
		{"two-way deadlock", map[int][]int{1: {2}, 2: {1}}, true},
		{"three-way deadlock", map[int][]int{1: {2}, 2: {3}, 3: {1}}, true},
		{"diamond, no cycle", map[int][]int{1: {2, 3}, 2: {4}, 3: {4}}, false},
		{"cycle not reachable from 1", map[int][]int{1: {2}, 5: {6}, 6: {7}, 7: {5}}, true},
		{"self wait", map[int][]int{9: {9}}, true},
		{"many waiting on one", map[int][]int{2: {1}, 3: {1}, 4: {1}, 5: {4}}, false},
	}
	for _, c := range cases {
		for range 20 { // map order varies; the answer must not
			if got := HasCycle(c.g); got != c.want {
				t.Fatalf("%s: HasCycle = %t, want %t", c.name, got, c.want)
			}
		}
	}
}` },
      expectedOutputDescription: "`TestHasCycle` passes for chains, diamonds, self-waits and disconnected cycles.",
    },
  ],
  realWorld: md(
    "- **PostgreSQL** keeps old versions in the table heap itself and cleans up with VACUUM. The other common MVCC design updates rows in place and keeps old versions in a separate *undo log* that readers use to reconstruct older states, purging it as snapshots end. Same idea, different place for the old versions, and different operational pain: heap and index bloat in one case, long undo chains slowing old readers in the other.\n- **Transaction ID wraparound** has caused real outages: Sentry's engineering blog (2015) describes an outage where PostgreSQL's wraparound protection kicked in, leaving them to stop writes and vacuum before recovering ([Transaction ID Wraparound in Postgres](https://blog.sentry.io/transaction-id-wraparound-in-postgres/)). The PostgreSQL docs devote a section to preventing it.\n- **Queue tables with `SKIP LOCKED`** are a common pattern for background jobs in PostgreSQL-backed applications (the `SELECT` docs say skipping locked rows \"can be used to avoid lock contention with multiple consumers accessing a queue-like table\"). It trades a dedicated broker for one fewer system to run, at the cost of MVCC churn on the jobs table.",
  ),
  goConnection: {
    lessons: ['l4-mutex', 'l4-mutex-pitfalls', 'l4-rwmutex', 'l4-deadlocks', 'l2-maps', 'l5-isolation'],
    note: md(
      "The concurrency ideas are the same in Go and in the database. `sync.RWMutex` is reader/writer locking (`l4-rwmutex`); MVCC is what you get when you replace it with immutable snapshots (for example an `atomic.Pointer` to a copy-on-write map). Lock ordering is the cure for both Go and SQL deadlocks (`l4-deadlocks`, `l4-mutex-pitfalls`), but Go only detects the case where *every* goroutine is blocked.",
      "The waits-for graph is a `map[int][]int` adjacency list (`l2-maps`) walked with a recursive closure. The production SQL side (row locks, retrying serialization and deadlock errors from `database/sql`) is in `l5-isolation`.",
    ),
  },
  summary: [
    "MVCC: updates create new row versions; snapshots pick the visible one, so readers and writers do not block each other.",
    "PostgreSQL tuples carry xmin/xmax; a version is visible if its inserter is in the snapshot's past and its deleter is not.",
    "Dead versions are removed by VACUUM only once no snapshot can need them; long transactions cause bloat; freezing prevents XID wraparound.",
    "Row locks order writers; FOR UPDATE / NOWAIT / SKIP LOCKED control waiting. Plain SELECT locks nothing.",
    "Deadlocks are cycles in the waits-for graph; PostgreSQL checks after deadlock_timeout (1s) and aborts one with 40P01. Prevent with consistent lock order, handle with retries.",
  ],
  furtherReading: [
    { title: 'PostgreSQL: Concurrency control introduction (MVCC)', url: 'https://www.postgresql.org/docs/current/mvcc-intro.html', kind: 'official' },
    { title: 'PostgreSQL: Explicit locking (row locks, deadlocks)', url: 'https://www.postgresql.org/docs/current/explicit-locking.html#LOCKING-DEADLOCKS', kind: 'official' },
    { title: 'PostgreSQL: deadlock_timeout', url: 'https://www.postgresql.org/docs/current/runtime-config-locks.html#GUC-DEADLOCK-TIMEOUT', kind: 'official' },
    { title: 'PostgreSQL: Routine vacuuming (and wraparound)', url: 'https://www.postgresql.org/docs/current/routine-vacuuming.html', kind: 'official' },
    { title: 'PostgreSQL: Database page and tuple layout (t_xmin, t_xmax)', url: 'https://www.postgresql.org/docs/current/storage-page-layout.html', kind: 'official' },
  ],
	thinking: {
		model: 'MVCC never overwrites a row; it writes a new version and stamps each version with who created it and who ended it. Every transaction carries a photo of which transactions had finished when it started, and sees only the versions that photo allows. Old versions pile up until no photo still needs them.',
		questions: [
			'Which snapshot is this read using, and when was it taken?',
			'Is something holding an old snapshot open (a long transaction, an idle-in-transaction session) and blocking cleanup?',
			'Is this code expecting a plain SELECT to lock rows, when only writes and `FOR UPDATE` do?',
			'In what order do concurrent transactions take their row locks, and could two orders form a cycle?',
			'Should a waiting worker block, fail fast (`NOWAIT`) or skip the row (`SKIP LOCKED`)?',
		],
		approach: [
			'For a visibility question, list the row versions with their creating and deleting transaction ids and apply the snapshot rule to each.',
			'For a blocking question, look at `pg_locks` and `pg_stat_activity` to see who waits on whom.',
			'For bloat, find the oldest open transaction or replication slot holding back the cleanup horizon.',
			'For deadlocks, sort the resources each transaction locks into one global order (for example by primary key) and lock in that order.',
			'Keep slow work (network calls, user waits) outside the transaction.',
		],
		rulesOfThumb: [
			'Readers never block writers and writers never block readers; writers do block other writers on the same row.',
			'A transaction left open for hours causes table bloat everywhere, not only on the tables it touched.',
			'Lock rows in a fixed order (such as ascending id) and most deadlocks disappear; retry on 40P01 for the rest.',
			'`SELECT ... FOR UPDATE SKIP LOCKED` is the standard way to build a job queue on PostgreSQL.',
		],
		misconceptions: [
			{ myth: 'An UPDATE changes the row in place.', reality: 'In PostgreSQL it writes a new row version and marks the old one dead; VACUUM reclaims the space later, once no snapshot needs it.' },
		],
		models: ['run-it-in-your-head', 'where-is-the-state', 'coordination-is-expensive'],
	},
}
