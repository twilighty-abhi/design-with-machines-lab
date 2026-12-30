import type { Lesson } from '../../../../types/content.ts'
import { fence, md } from './md.ts'

export const lesson: Lesson = {
  id: 'b3-tx-wal-durability',
  moduleId: 'b3-m4-transactions',
  title: 'Write-ahead logging and durability',
  minutes: 25,
  objectives: [
    'State the write-ahead rule and explain why a sequential log makes commits both durable and fast',
    'Explain what fsync, checkpoints and full-page writes (or InnoDB\'s doublewrite buffer) each protect against',
    'Trace crash recovery: find the end of the valid log, redo from the last checkpoint, discard uncommitted work',
    'Choose between synchronous_commit settings (PostgreSQL) or innodb_flush_log_at_trx_commit values (MySQL) knowing exactly what each can lose',
    'Implement WAL redo recovery with torn-record detection in Go',
  ],
  skills: ['databases', 'reliability', 'data-structures'],
  glossary: ['sd-wal', 'sd-acid', 'sd-buffer-pool', 'sd-rpo', 'sd-rto', 'sd-replication-lag', 'sd-failover', 'sd-pitr'],
  intro: md(
    "When `COMMIT` returns, you expect the data to survive a power cut one millisecond later. The obvious way, writing every changed data page to disk before returning, is slow: a transaction that touches five rows in five places would need five random page writes and five waits for the disk.",
    "Databases do something cheaper. They append a compact description of every change to a sequential file, the **write-ahead log (WAL)**, and at commit they wait only until the log, not the data pages, is safely on disk (`fsync`). The changed pages stay in memory (the buffer pool) and reach disk later, in the background. If the machine crashes, the log is replayed to bring the data files up to date.",
    "The previous lessons showed how MVCC and locks give *isolation*. This lesson is about the **A** and **D** of ACID at the storage level: the WAL is how a committed transaction becomes durable and how a half-done one disappears after a crash. It is also what replication and point-in-time recovery ship around.",
  ),
  analogy: md(
    "A shop keeps its stock levels on shelves (data pages) and a bound, numbered receipt book (the log). Every sale is written in the receipt book first, in ink, one line after another. Shelf labels are updated whenever someone has time.",
    "If the lights go out, the shelves may be out of date, but the manager takes the last stocktake (checkpoint) and re-applies every receipt written since. A receipt the cashier was halfway through writing when the lights went out (a torn record) is ignored, and so is everything after it. The rule that makes this work: **never update a shelf for a sale that is not already in the receipt book.**",
  ),
  visual: {
    spec: { kind: 'dblab', props: { scenario: 'transactions-acid' } },
    caption: md(
      "Run the transfer and watch the heap: changes are written as new row versions tagged with the transaction id, and `COMMIT` or `ROLLBACK` just flips that transaction's status. In real PostgreSQL that status flip is a **commit record in the WAL**, and `COMMIT` returns only once the record is flushed. The lab says honestly that it does **not** simulate WAL flushing or crash recovery; the Go program below does.",
    ),
  },
  moreVisuals: [
    {
      spec: { kind: 'dblab', props: { scenario: 'replication' } },
      caption: md(
        "The same WAL streamed to replicas. Switch between **local (async)**, **on** and **remote_apply** and see what `COMMIT` waits for in each mode. This is a deterministic **simulation** in ticks, not measured latencies.",
      ),
    },
  ],
  internals: md(
    "### General theory: the write-ahead rule",
    "1. Every change to a data page is first described by a log record with a growing **log sequence number (LSN)**. The page remembers the LSN of the last record that changed it.\n2. A dirty page may be written to disk only after the log has been flushed at least up to that page's LSN (**write-ahead**).\n3. A transaction is committed when its commit record is durable in the log. Data pages can be written any time later.",
    "Why this is fast: the log is **append-only and sequential**, and one `fsync` makes every record before it durable. Many concurrent commits can share one flush (**group commit**).",
    "### Crash recovery",
    "After a crash, the data files are a mix of old and new pages. Recovery reads the log forward from the **redo point** of the last **checkpoint**, finds where the valid log ends (records carry a CRC; a partially written record fails it), and **redoes** each change. Redo must be idempotent: replaying a record whose effect is already on disk changes nothing (pages carry their LSN, so the engine can skip it).",
    "What happens to transactions that never committed differs by engine:",
    "- **PostgreSQL** replays everything, including changes of transactions that never committed. That is safe because of MVCC: those row versions carry an xid that is not marked committed in the commit log (`pg_xact`), so no snapshot sees them, and VACUUM eventually removes them. There is no separate undo pass.\n- **MySQL/InnoDB** redoes from its **redo log**, then uses **undo logs** to roll back transactions that were active at the crash. The undo logs are the same structures that provide old row versions for its MVCC reads.",
    "### Checkpoints",
    "A checkpoint flushes all dirty pages and records a redo point; WAL older than that point is not needed for crash recovery (it may still be kept for replicas or archiving). In PostgreSQL a checkpoint is triggered by `checkpoint_timeout` (default 5 min) or when WAL since the last one approaches `max_wal_size` (default 1 GB), and its writes are spread out by `checkpoint_completion_target` (default 0.9). Frequent checkpoints mean faster recovery but more page writes; rare ones mean the opposite.",
    "### Torn pages",
    "An 8 kB PostgreSQL page is larger than what most storage writes atomically, so a crash mid-write can leave half old, half new: a **torn page** that redo cannot fix from a small change record. The engines guard against it differently:",
    "- **PostgreSQL `full_page_writes`** (default on): the first change to a page after each checkpoint logs the **whole page image**, so recovery can restore the page and then apply later records. This is why WAL volume spikes right after a checkpoint.\n- **InnoDB doublewrite buffer**: pages are written first to a doublewrite area, then to their real location; after a crash a torn page is restored from its doublewrite copy.",
    "### What COMMIT waits for (PostgreSQL)",
    "`synchronous_commit` (documented in the WAL settings):",
    "- `on` (default): wait for the commit record to be flushed to local disk, and, if synchronous standbys are configured in `synchronous_standby_names`, for them to flush it too.\n- `remote_apply`: also wait until the synchronous standbys have **applied** it, so it is visible to queries there.\n- `remote_write`: wait until standbys have written it to their OS (survives a standby PostgreSQL crash, not a standby OS crash).\n- `local`: wait for the local flush only, even if synchronous standbys exist.\n- `off`: do not wait for the flush. A crash can lose the last few acknowledged transactions (up to three times `wal_writer_delay`), but the docs stress that the database stays **consistent**: it is as if those transactions had aborted cleanly. It can be set per transaction (`SET LOCAL synchronous_commit TO OFF`).",
    "Never confuse that with `fsync = off`, which stops PostgreSQL from forcing writes to disk at all and can leave the database **corrupted** after an OS crash or power loss.",
    "### What COMMIT waits for (MySQL/InnoDB)",
    "`innodb_flush_log_at_trx_commit`:",
    "- `1` (default): write and flush the redo log at every commit. Full durability.\n- `2`: write to the OS at every commit, flush about once per second. A `mysqld` crash loses nothing; an OS crash or power loss can lose about a second of commits.\n- `0`: write and flush about once per second. Even a `mysqld` crash can lose about a second.",
    "MySQL also writes the **binary log** (logical changes for replication and point-in-time recovery). `sync_binlog = 1` (the default) flushes it at each commit, and InnoDB coordinates redo log and binlog with an internal two-phase commit so they agree after a crash.",
    "### Simplifications in the Go example",
    "Changes are buffered per transaction and applied to the in-memory pages at commit (so pages never hold uncommitted data), recovery redoes only committed transactions, and \"fsync\" is a variable. It shows the rules, not the I/O.",
  ),
  deepDive: md(
    "### Group commit and commit_delay",
    "With many concurrent writers, one `fsync` can cover the commit records of every transaction waiting at that moment. PostgreSQL does this naturally: a backend that flushes WAL flushes everything written so far. `commit_delay` (microseconds, default 0) makes the flushing backend wait briefly so more commits can join, and only when at least `commit_siblings` (default 5) other transactions are active. It helps only on storage where fsync is slow; measure before changing it.",
    "### The WAL is also your replication and backup stream",
    "- **Streaming replication** ships WAL records to standbys, which replay them exactly like crash recovery, continuously (see the replication lessons).\n- **Point-in-time recovery**: a base backup plus archived WAL lets you replay to any moment, for example just before someone ran `DELETE` without a `WHERE` (PostgreSQL's *continuous archiving*; MySQL uses the binary log for the same purpose).\n- **Logical decoding / CDC**: PostgreSQL can decode WAL into row changes for tools like Debezium, which is how the outbox pattern often reaches Kafka.",
    "### When fsync fails",
    "If `fsync` reports an error, the kernel may already have dropped the dirty pages, so retrying and seeing success proves nothing. Since the 2019 minor releases PostgreSQL treats a failed data-file fsync as a PANIC by default (`data_sync_retry = off`) and recovers from the WAL instead of trusting the page cache.",
    "### A WAL record, roughly",
    fence(`LSN 0/16B3F28  xid 742  heap INSERT  rel 16384 blk 12 off 7   tuple bytes ...
LSN 0/16B3F90  xid 742  btree INSERT rel 16390 blk 3  ...
LSN 0/16B3FD8  xid 742  COMMIT 2026-12-23 10:15:02 UTC`, 'text'),
    "Illustrative, in the spirit of what `pg_waldump` prints: physical changes to specific blocks, then a commit record. Every index change is logged too, which is one reason each extra index costs WAL volume.",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Where the WAL goes',
        design: {
          nodes: [
            { id: 'client', kind: 'client', label: 'Clients', x: 90, y: 300 },
            { id: 'api', kind: 'go-service', label: 'Payments API (Go)', x: 290, y: 300, replicas: 3 },
            { id: 'pg', kind: 'postgres', label: 'Primary (WAL + data files)', x: 540, y: 300, config: { synchronous_commit: 'on', full_page_writes: 'on' } },
            { id: 'standby', kind: 'postgres', label: 'Synchronous standby', x: 800, y: 170, config: { role: 'replays WAL continuously' } },
            { id: 'archive', kind: 'object-storage', label: 'WAL archive + base backups', x: 800, y: 430, config: { purpose: 'point-in-time recovery' } },
            { id: 'mon', kind: 'monitoring', label: 'Monitoring', x: 540, y: 500 },
          ],
          edges: [
            { id: 'e1', from: 'client', to: 'api', protocol: 'https' },
            { id: 'e2', from: 'api', to: 'pg', protocol: 'sql', label: 'BEGIN ... COMMIT' },
            { id: 'e3', from: 'pg', to: 'standby', protocol: 'tcp', label: 'WAL stream' },
            { id: 'e4', from: 'pg', to: 'archive', protocol: 's3', async: true, label: 'archived WAL segments' },
            { id: 'e5', from: 'pg', to: 'mon', protocol: 'otlp', async: true, label: 'WAL rate, checkpoint, lag' },
          ],
          flows: [
            {
              id: 'f1', name: 'A durable commit',
              steps: [
                { edge: 'e1', note: 'A client submits a payment.' },
                { edge: 'e2', note: 'The transaction runs; every change is a WAL record in memory. Data pages change only in the buffer pool.' },
                { edge: 'e3', note: 'COMMIT: the primary flushes WAL up to the commit record and, with a synchronous standby configured and synchronous_commit = on, waits for the standby to flush it too.' },
                { edge: 'e3', reverse: true, note: 'The standby confirms the flush.' },
                { edge: 'e2', reverse: true, note: 'Only now does COMMIT return. Dirty pages reach the data files later, at a checkpoint or via the background writer.' },
                { edge: 'e1', reverse: true },
                { edge: 'e4', note: 'Completed WAL segments are archived for point-in-time recovery, asynchronously.' },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "One log, three consumers: crash recovery on the primary, a standby that replays it continuously, and an archive for point-in-time recovery. Each answers a different failure: a process or power crash, a lost machine, and a human mistake or corruption that replicated instantly.",
    ),
  },
  tradeoffs: md(
    "Durability is a dial, and every setting is a statement about which data you can afford to lose.",
    "- **Full local durability** (`synchronous_commit = on` / `innodb_flush_log_at_trx_commit = 1`): commit latency includes an fsync. On storage with a power-loss-protected write cache that is cheap; on slow disks it caps single-connection commit rate. Right default for money, orders, user data.\n- **Asynchronous commit** (`synchronous_commit = off`, or InnoDB `2`/`0`): much lower commit latency; a crash can lose the last fraction of a second of acknowledged commits, without corruption. Reasonable per transaction for data you can regenerate or tolerate losing (analytics events, view counters). Prefer setting it per transaction over globally.\n- **Synchronous replication** (`on`/`remote_apply` with a synchronous standby): survives losing the primary machine with zero acknowledged loss (RPO 0), at the price of a network round trip per commit, and commits **block** if the synchronous standby is unreachable unless you configure several candidates.\n- **Checkpoint frequency**: frequent means shorter recovery (lower RTO) but more page writes and more full-page images; rare means the opposite.\n- **`full_page_writes` / doublewrite**: cost extra WAL or writes; turn them off only on storage that guarantees atomic page writes, and only if you are certain.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"maps"
	"slices"
)

// Record is one WAL entry. A transaction's changes are durable once its
// commit record is in the flushed part of the log.
type Record struct {
	LSN int
	Tx  int
	Op  string // "set" or "commit"
	Key string
	Val int
}

type DB struct {
	disk       map[string]int // data pages on disk (written at checkpoints)
	buffer     map[string]int // buffer pool: newest committed values, in memory
	wal        []Record       // the log: flushed prefix + in-memory tail
	flushedLSN int            // everything with LSN <= flushedLSN survived fsync
	checkpoint int            // redo starts after this LSN
	pending    map[int][]Record
}

func (db *DB) append(r Record) Record {
	r.LSN = len(db.wal) + 1
	db.wal = append(db.wal, r)
	return r
}

func (db *DB) Set(tx int, key string, val int) {
	r := db.append(Record{Tx: tx, Op: "set", Key: key, Val: val})
	db.pending[tx] = append(db.pending[tx], r)
}

// Commit logs a commit record. With syncCommit it fsyncs the log before
// returning (PostgreSQL's default); without it, the client is told "committed"
// while the record may still be only in memory (synchronous_commit = off).
func (db *DB) Commit(tx int, syncCommit bool) {
	r := db.append(Record{Tx: tx, Op: "commit"})
	if syncCommit {
		db.flushedLSN = r.LSN // fsync: the log is durable up to here
	}
	for _, s := range db.pending[tx] {
		db.buffer[s.Key] = s.Val // data pages change only in memory
	}
	delete(db.pending, tx)
}

// Checkpoint writes dirty pages to disk; older WAL is no longer needed for redo.
func (db *DB) Checkpoint() {
	db.flushedLSN = len(db.wal)
	maps.Copy(db.disk, db.buffer)
	db.checkpoint = db.flushedLSN
}

// Crash loses memory: the buffer pool and any unflushed log tail.
func (db *DB) Crash() {
	db.wal = db.wal[:db.flushedLSN]
	db.buffer, db.pending = nil, nil
}

// Recover replays the durable log from the checkpoint: changes of committed
// transactions are redone; transactions without a commit record never happened.
func (db *DB) Recover() {
	committed := map[int]bool{}
	for _, r := range db.wal {
		if r.Op == "commit" {
			committed[r.Tx] = true
		}
	}
	for _, r := range db.wal[db.checkpoint:] {
		if r.Op == "set" && committed[r.Tx] {
			db.disk[r.Key] = r.Val
		}
	}
	db.buffer = maps.Clone(db.disk)
}

func show(label string, m map[string]int) {
	fmt.Print(label)
	for _, k := range slices.Sorted(maps.Keys(m)) {
		fmt.Printf(" %s=%d", k, m[k])
	}
	fmt.Println()
}

func main() {
	db := &DB{disk: map[string]int{}, buffer: map[string]int{}, pending: map[int][]Record{}}

	db.Set(1, "a", 1)
	db.Set(1, "b", 1)
	db.Commit(1, true)
	db.Checkpoint() // a=1 b=1 now on disk

	db.Set(2, "a", 2)
	db.Set(3, "b", 3) // tx 3 never commits
	db.Commit(2, true)
	db.Set(4, "c", 4)
	db.Commit(4, false) // asynchronous commit: acknowledged, not yet flushed

	show("before crash, in memory:", db.buffer)
	fmt.Printf("WAL: %d records, flushed up to LSN %d, checkpoint at LSN %d\\n",
		len(db.wal), db.flushedLSN, db.checkpoint)

	db.Crash()
	show("after crash, on disk:   ", db.disk)
	db.Recover()
	show("after recovery:         ", db.disk)
}`,
    expectedOutput: `before crash, in memory: a=2 b=1 c=4
WAL: 8 records, flushed up to LSN 6, checkpoint at LSN 3
after crash, on disk:    a=1 b=1
after recovery:          a=2 b=1`,
  },
  walkthrough: [
    { lines: [9, 26], text: "A `Record` is a WAL entry with an LSN. The `DB` keeps data pages on disk, a buffer pool in memory, the log, and two positions: `flushedLSN` (what has survived fsync) and `checkpoint` (where redo starts)." },
    { lines: [28, 37], text: "`append` assigns the next LSN. `Set` logs the change and remembers it as pending for its transaction; nothing touches the pages yet." },
    { lines: [39, 51], text: "`Commit` appends a commit record. With `syncCommit` it moves `flushedLSN` up to the commit record: that is the fsync, and the moment the transaction becomes durable. Only then are the changes applied to the in-memory pages. Without it, the client is told \"committed\" while the record is only in memory." },
    { lines: [53, 58], text: "`Checkpoint` obeys the write-ahead rule: flush the log first, then copy dirty pages to disk, then record the redo point. Log records before it are no longer needed for crash recovery." },
    { lines: [60, 64], text: "`Crash` throws away everything volatile: the buffer pool, pending work and the unflushed tail of the log." },
    { lines: [66, 81], text: "`Recover` scans the surviving log for commit records, then redoes, from the checkpoint onward, every change of a committed transaction. Transactions without a durable commit record are simply never applied." },
    { lines: [91, 113], text: "Tx 1 commits and is checkpointed. Tx 2 commits synchronously, tx 3 never commits, and tx 4 commits **asynchronously**. After the crash the disk holds only checkpoint state (a=1 b=1). Recovery redoes tx 2 (a=2), ignores tx 3's flushed-but-uncommitted change (b stays 1), and tx 4 is gone: its commit was acknowledged but never flushed. That is exactly the window `synchronous_commit = off` accepts." },
  ],
  failureExperiment: {
    spec: { kind: 'dblab', props: { scenario: 'replication' } },
    instructions: md(
      "Lose an acknowledged commit, then make it impossible to lose. This is a **simulation**.",
      "1. Choose **local (async)** mode and follow the guided steps to the last one: *Write value 3, then crash the primary right away and fail over.* **Expect:** the client was told \"committed\", but no replica had received the WAL, so the promoted replica does not have value 3. The commit was durable on the old primary's disk, but that disk is no longer serving.\n2. Reset, choose **on (sync flush)** and repeat. **Expect:** the client is still waiting for its `COMMIT` when the primary dies, so nothing acknowledged is lost. The price is that every commit waits for a standby round trip.\n3. Still in **on** mode, use the earlier steps to read on replica1 right after a commit. **Expect:** the standby flushed the WAL but may not have replayed it yet, so reads there can be stale. Only **remote_apply** guarantees read-your-writes on that standby.\n4. Back in the Go example, change `db.Commit(4, false)` to `true` and run. **Expect:** `c=4` survives recovery. Then delete `db.Checkpoint()` and run again: recovery now starts at LSN 0 and still produces the same state, just with more log to replay.",
      "Takeaway: the WAL makes a commit durable on one machine; replication settings decide whether it survives losing that machine.",
    ),
  },
  production: md(
    "- **Know your durability settings per database**: `fsync`, `synchronous_commit`, `full_page_writes`, `synchronous_standby_names` (PostgreSQL); `innodb_flush_log_at_trx_commit`, `sync_binlog`, `innodb_doublewrite` (MySQL). Managed services set these; read what yours does.\n- **Never run `fsync = off`** on data you care about; use `synchronous_commit = off` (per transaction) when you want speed and can lose a moment of commits.\n- **Trust the hardware, after checking it.** fsync is only as good as the storage under it: write caches without power-loss protection can acknowledge writes they later lose. PostgreSQL's *WAL reliability* docs discuss this.\n- **Watch checkpoints.** Log them (`log_checkpoints`, on by default since PostgreSQL 15) and look for checkpoints triggered by WAL volume rather than time: raise `max_wal_size` if they happen too often.\n- **WAL volume drives replication lag and backup size.** Bulk updates, index builds and many indexes generate WAL; replicas and archives must keep up. Monitor WAL generation rate and replica replay lag.\n- **Back up with archived WAL** (base backup + WAL archive) and rehearse a point-in-time restore; the RPO you claim is the one you have tested.\n- **From Go:** a successful `tx.Commit()` means the database's durability setting was satisfied. If `Commit` returns an error, especially a network error, you do **not** know whether it committed: design writes to be idempotent (unique keys, idempotency keys) so a retry is safe.",
  ),
  mistakes: [
    {
      title: 'Turning off fsync to make a benchmark fast',
      wrong: `# postgresql.conf
fsync = off`,
      right: `# only for data you can lose a fraction of a second of:
synchronous_commit = off      # or per transaction: SET LOCAL synchronous_commit TO OFF`,
      explanation: "With `fsync = off` PostgreSQL never forces writes to stable storage; after an OS crash or power loss the data files and WAL can be inconsistent, and the docs warn this can mean unrecoverable corruption. `synchronous_commit = off` only risks losing the most recent commits, and the database stays consistent.",
    },
    {
      title: 'Treating a commit error as "it did not happen"',
      wrong: `if err := tx.Commit(); err != nil {
	return chargeAgain(ctx, req) // retry blindly
}`,
      right: `if err := tx.Commit(); err != nil {
	// The commit may or may not have been applied (e.g. connection lost after the flush).
	// Retry only operations made idempotent, e.g. by a unique idempotency key.
	return fmt.Errorf("commit payment %s: %w", req.IdempotencyKey, err)
}`,
      explanation: "If the connection drops after the server flushed the commit record but before the reply arrived, the transaction is committed and the client sees an error. A blind retry charges twice. Durability is decided on the server; the client needs idempotency to cope with not knowing.",
    },
    {
      title: 'Writing a data page before its log records are flushed',
      wrong: `writePage(page)          // data first
appendLog(rec); fsyncLog()`,
      right: `appendLog(rec); fsyncLog() // log first, up to page.LSN
writePage(page)`,
      explanation: "If the crash happens between the two writes in the wrong order, the disk holds a change with no log record: recovery can neither redo nor undo it, and an uncommitted change may become permanent. That ordering is the whole meaning of *write-ahead*.",
    },
    {
      title: 'Assuming a synchronous standby gives read-your-writes',
      explanation: "With `synchronous_commit = on` the commit waits for the standby to **flush** the WAL, not to replay it. A read on that standby right after the commit can still miss the row. Use `remote_apply` for that guarantee, or read from the primary.",
    },
  ],
  bestPractices: [
    "Keep full durability as the default and relax it per transaction, only for data you can afford to lose.",
    "Never disable `fsync`; leave `full_page_writes` (PostgreSQL) and the doublewrite buffer (InnoDB) on unless the storage guarantees atomic page writes.",
    "Use synchronous replication where losing the primary must not lose acknowledged commits, and configure more than one candidate standby so one failure does not block all commits.",
    "Archive WAL (or binlogs) and test point-in-time restores regularly.",
    "Make writes idempotent in Go so an ambiguous `Commit` error can be retried safely.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: "The server crashed after fsyncing the WAL up to LSN 6. Which transactions' commits are durable?",
      code: `package main

import "fmt"

type rec struct {
	lsn, tx int
	commit  bool
}

func main() {
	log := []rec{
		{1, 1, false}, {2, 2, false}, {3, 1, true}, {4, 3, false},
		{5, 2, true}, {6, 4, false}, {7, 4, true}, {8, 3, true},
	}
	flushed := 6 // the server crashed after fsyncing up to LSN 6

	var durable, lost []int
	for _, r := range log {
		if !r.commit {
			continue
		}
		if r.lsn <= flushed {
			durable = append(durable, r.tx)
		} else {
			lost = append(lost, r.tx)
		}
	}
	fmt.Println("durable:", durable, "lost:", lost)
}`,
      answer: `durable: [1 2] lost: [4 3]`,
      explanation: "Only commit records at or below the flushed LSN survive: tx 1 (LSN 3) and tx 2 (LSN 5). Tx 4 and tx 3 committed at LSNs 7 and 8, which were not flushed. With synchronous commit their clients were never told \"committed\", so nothing acknowledged is lost; with asynchronous commit they may have been, and those commits are gone. Lost transactions appear in commit-record order (4 before 3).",
    },
    {
      kind: 'mcq',
      prompt: "PostgreSQL with `synchronous_commit = off` crashes. What is the worst case?",
      options: [
        "The most recent acknowledged transactions are missing, but the database is consistent, as if they had aborted",
        "The database may be corrupted and need restoring from backup",
        "Nothing can be lost; only replicas are affected",
        "Uncommitted transactions become visible",
      ],
      answer: 0,
      explanation: "The docs describe asynchronous commit as risking the loss of recent commits (up to three times `wal_writer_delay`) without inconsistency. Corruption risk is what `fsync = off` brings.",
    },
    {
      kind: 'mcq',
      prompt: "Why does PostgreSQL write a full page image to the WAL the first time a page changes after a checkpoint?",
      options: [
        "A crash during a page write can leave a torn page, and the full image lets recovery rebuild it",
        "So replicas do not need the data files",
        "To make index-only scans possible",
        "Because WAL records cannot describe small changes",
      ],
      answer: 0,
      explanation: "`full_page_writes` protects against partial page writes. InnoDB solves the same problem with the doublewrite buffer.",
    },
    {
      kind: 'mcq',
      prompt: "MySQL with `innodb_flush_log_at_trx_commit = 2`. Which failure can lose about a second of committed transactions?",
      options: [
        "An operating-system crash or power loss, but not a mysqld crash alone",
        "A mysqld crash, but not a power loss",
        "Neither: 2 is the fully durable setting",
        "Only a disk failure",
      ],
      answer: 0,
      explanation: "With 2 the redo log is written to the OS at every commit (so it survives the mysqld process dying) but flushed to disk only about once per second (so an OS crash or power loss can lose that second). The default, 1, flushes at every commit.",
    },
  ],
  exercises: [
    {
      id: 'b3-wal-replay',
      title: 'Redo recovery with a torn log tail',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "Implement `Replay(log, from, pages)`, the redo phase of crash recovery. `pages` holds the data as of a checkpoint at LSN `from`.",
        "1. Find the end of the valid log: stop at the first record whose `Sum` differs from `Checksum(record)`. That record and **everything after it** are ignored (a crash tore it mid-write).\n2. A transaction is committed if its `\"commit\"` record is in the valid log.\n3. Apply, in LSN order, every `\"set\"` with `LSN > from` that belongs to a committed transaction. Return how many you applied.",
        "Replaying the same log twice must give the same pages: recovery can itself crash and restart.",
      ),
      starter: `package main

import (
	"fmt"
	"hash/crc32"
)

// Record is one WAL entry. Sum is a CRC-32 of the other fields, written with
// the record; a crash in the middle of a write leaves a record whose Sum does
// not match (a torn write).
type Record struct {
	LSN int
	Tx  int
	Op  string // "set" or "commit"
	Key string
	Val int
	Sum uint32
}

// Checksum computes the CRC a correctly written record carries.
func Checksum(r Record) uint32 {
	return crc32.ChecksumIEEE(fmt.Appendf(nil, "%d|%d|%s|%s|%d", r.LSN, r.Tx, r.Op, r.Key, r.Val))
}

// Replay performs redo recovery. pages holds the data as of the checkpoint at
// LSN from. Read the log up to (not including) the first record whose Sum is
// wrong: that is the end of the valid log. Then apply, in LSN order, every
// "set" with LSN > from whose transaction has a "commit" record in the valid
// log. Return the number of sets applied.
func Replay(log []Record, from int, pages map[string]int) int {
	// TODO: find the valid prefix, collect committed transactions,
	// then redo their sets with LSN > from.
	return 0
}

func rec(lsn, tx int, op, key string, val int) Record {
	r := Record{LSN: lsn, Tx: tx, Op: op, Key: key, Val: val}
	r.Sum = Checksum(r)
	return r
}

func main() {
	log := []Record{
		rec(1, 1, "set", "a", 1),
		rec(2, 1, "commit", "", 0),
		rec(3, 2, "set", "a", 2),
		rec(4, 3, "set", "b", 9), // tx 3 never commits
		rec(5, 2, "commit", "", 0),
	}
	pages := map[string]int{"a": 1} // checkpoint at LSN 2 already wrote a=1
	n := Replay(log, 2, pages)
	fmt.Println(n, pages)
}`,
      solution: `package main

import (
	"fmt"
	"hash/crc32"
)

// Record is one WAL entry. Sum is a CRC-32 of the other fields, written with
// the record; a crash in the middle of a write leaves a record whose Sum does
// not match (a torn write).
type Record struct {
	LSN int
	Tx  int
	Op  string // "set" or "commit"
	Key string
	Val int
	Sum uint32
}

// Checksum computes the CRC a correctly written record carries.
func Checksum(r Record) uint32 {
	return crc32.ChecksumIEEE(fmt.Appendf(nil, "%d|%d|%s|%s|%d", r.LSN, r.Tx, r.Op, r.Key, r.Val))
}

// Replay performs redo recovery. pages holds the data as of the checkpoint at
// LSN from. Read the log up to (not including) the first record whose Sum is
// wrong: that is the end of the valid log. Then apply, in LSN order, every
// "set" with LSN > from whose transaction has a "commit" record in the valid
// log. Return the number of sets applied.
func Replay(log []Record, from int, pages map[string]int) int {
	valid := log
	for i, r := range log {
		if r.Sum != Checksum(r) {
			valid = log[:i]
			break
		}
	}
	committed := map[int]bool{}
	for _, r := range valid {
		if r.Op == "commit" {
			committed[r.Tx] = true
		}
	}
	applied := 0
	for _, r := range valid {
		if r.LSN > from && r.Op == "set" && committed[r.Tx] {
			pages[r.Key] = r.Val
			applied++
		}
	}
	return applied
}

func rec(lsn, tx int, op, key string, val int) Record {
	r := Record{LSN: lsn, Tx: tx, Op: op, Key: key, Val: val}
	r.Sum = Checksum(r)
	return r
}

func main() {
	log := []Record{
		rec(1, 1, "set", "a", 1),
		rec(2, 1, "commit", "", 0),
		rec(3, 2, "set", "a", 2),
		rec(4, 3, "set", "b", 9), // tx 3 never commits
		rec(5, 2, "commit", "", 0),
	}
	pages := map[string]int{"a": 1} // checkpoint at LSN 2 already wrote a=1
	n := Replay(log, 2, pages)
	fmt.Println(n, pages)
}`,
      hints: [
        "First pass: loop over log, and on the first r.Sum != Checksum(r), cut the slice there (valid = log[:i]).",
        "Second pass over the valid prefix: committed[r.Tx] = true for each \"commit\" record. A commit later in the log still counts for sets that came before it.",
        "Third pass: apply r.Op == \"set\" && r.LSN > from && committed[r.Tx]. Setting a key to a value is naturally idempotent.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"maps"
	"testing"
)

func TestReplayCommittedOnly(t *testing.T) {
	log := []Record{
		rec(1, 1, "set", "a", 1),
		rec(2, 1, "commit", "", 0),
		rec(3, 2, "set", "a", 2),
		rec(4, 3, "set", "b", 9),
		rec(5, 2, "set", "c", 5),
		rec(6, 2, "commit", "", 0),
	}
	pages := map[string]int{}
	n := Replay(log, 0, pages)
	want := map[string]int{"a": 2, "c": 5}
	if !maps.Equal(pages, want) || n != 3 {
		t.Errorf("Replay from 0 = %v (applied %d), want %v (applied 3): tx 3 has no commit record", pages, n, want)
	}
}

func TestReplayFromCheckpoint(t *testing.T) {
	log := []Record{
		rec(1, 1, "set", "a", 1),
		rec(2, 1, "commit", "", 0),
		rec(3, 2, "set", "b", 2),
		rec(4, 2, "commit", "", 0),
	}
	pages := map[string]int{"a": 100} // sentinel: records with LSN <= 2 must not be redone
	n := Replay(log, 2, pages)
	if n != 1 || pages["a"] != 100 || pages["b"] != 2 {
		t.Errorf("Replay from checkpoint 2 = %v (applied %d), want a=100 untouched, b=2, applied 1", pages, n)
	}
	// Commit before the checkpoint, change after it.
	log2 := []Record{
		rec(1, 7, "set", "x", 1),
		rec(2, 8, "set", "y", 1),
		rec(3, 7, "commit", "", 0),
		rec(4, 8, "set", "y", 2),
		rec(5, 8, "commit", "", 0),
	}
	p2 := map[string]int{"x": 1}
	if n := Replay(log2, 3, p2); n != 1 || p2["y"] != 2 {
		t.Errorf("Replay(log2, 3) = %v (applied %d), want y=2 applied once", p2, n)
	}
}

func TestReplayStopsAtTornRecord(t *testing.T) {
	log := []Record{
		rec(1, 1, "set", "a", 1),
		rec(2, 1, "commit", "", 0),
		rec(3, 2, "set", "a", 2),
		rec(4, 2, "commit", "", 0),
		rec(5, 3, "set", "b", 3),
		rec(6, 3, "commit", "", 0),
	}
	log[4].Val = 33 // torn: the record no longer matches its checksum
	pages := map[string]int{}
	n := Replay(log, 0, pages)
	want := map[string]int{"a": 2}
	if !maps.Equal(pages, want) || n != 2 {
		t.Errorf("Replay with torn record at LSN 5 = %v (applied %d), want %v (applied 2): the log ends at the first bad checksum, so tx 3's commit at LSN 6 does not count", pages, n, want)
	}
}

func TestReplayIsIdempotent(t *testing.T) {
	log := []Record{
		rec(1, 1, "set", "a", 1),
		rec(2, 1, "set", "a", 4),
		rec(3, 1, "commit", "", 0),
	}
	pages := map[string]int{}
	Replay(log, 0, pages)
	Replay(log, 0, pages) // crash during recovery, recover again
	if pages["a"] != 4 || len(pages) != 1 {
		t.Errorf("replaying twice gave %v, want a=4 (last write in LSN order wins)", pages)
	}
}` },
      expectedOutputDescription: "All four tests pass: committed-only redo, start after the checkpoint, stop at a torn record, idempotent replay.",
    },
  ],
  realWorld: md(
    "- **PostgreSQL** documents the WAL in its *Reliability and the Write-Ahead Log* chapter: [WAL introduction](https://www.postgresql.org/docs/current/wal-intro.html), [asynchronous commit](https://www.postgresql.org/docs/current/wal-async-commit.html), [checkpoint configuration](https://www.postgresql.org/docs/current/wal-configuration.html) and the [settings](https://www.postgresql.org/docs/current/runtime-config-wal.html#GUC-SYNCHRONOUS-COMMIT) quoted in this lesson. Its [continuous archiving](https://www.postgresql.org/docs/current/continuous-archiving.html) chapter turns the same WAL into point-in-time recovery.\n- **MySQL/InnoDB** documents the [redo log](https://dev.mysql.com/doc/refman/8.4/en/innodb-redo-log.html), the [doublewrite buffer](https://dev.mysql.com/doc/refman/8.4/en/innodb-doublewrite-buffer.html) and [`innodb_flush_log_at_trx_commit`](https://dev.mysql.com/doc/refman/8.4/en/innodb-parameters.html#sysvar_innodb_flush_log_at_trx_commit).\n- **SQLite** offers a [WAL mode](https://www.sqlite.org/wal.html) in which readers do not block the writer; changes go to a `-wal` file and are checkpointed back into the database file, the same pattern at embedded scale.\n- **LSM stores** (RocksDB, Cassandra's commit log) use a WAL to protect their memtable: the previous module's LSM lesson is this idea applied to a different storage engine.",
  ),
  goConnection: {
    lessons: ['l3-io-safe-writes', 'l3-files-open-close', 'l5-transactions', 'l2-maps', 'l2-errors-wrapping'],
    note: md(
      "The same rule appears whenever a Go program must not lose data: write to a file, call `(*os.File).Sync` (Go's fsync), and only then report success; write a temp file, sync it, then rename for atomic replacement (`l3-io-safe-writes`). A WAL is that discipline applied to every change.",
      "Against a real database you never call fsync yourself: a nil error from `tx.Commit()` (`l5-transactions`) means the server's durability setting was satisfied. Wrap and return commit errors (`l2-errors-wrapping`) and design for the ambiguous case with idempotent writes.",
    ),
  },
  summary: [
    "Write-ahead rule: log the change, flush the log, and only later write data pages; a transaction is committed when its commit record is durable.",
    "Recovery redoes the log from the last checkpoint and stops at the first invalid record; PostgreSQL relies on MVCC to hide uncommitted changes, InnoDB rolls them back with undo logs.",
    "Full-page writes (PostgreSQL) and the doublewrite buffer (InnoDB) protect against torn pages.",
    "synchronous_commit and innodb_flush_log_at_trx_commit trade commit latency for a small, bounded window of lost commits, without corruption; fsync = off risks corruption.",
    "The same WAL feeds replication and point-in-time recovery; durability on one machine is not survival of that machine.",
  ],
  furtherReading: [
    { title: 'PostgreSQL: Write-Ahead Logging (WAL)', url: 'https://www.postgresql.org/docs/current/wal-intro.html', kind: 'official' },
    { title: 'PostgreSQL: Reliability (fsync, write caches, torn pages)', url: 'https://www.postgresql.org/docs/current/wal-reliability.html', kind: 'official' },
    { title: 'PostgreSQL: Asynchronous commit', url: 'https://www.postgresql.org/docs/current/wal-async-commit.html', kind: 'official' },
    { title: 'PostgreSQL: WAL configuration and checkpoints', url: 'https://www.postgresql.org/docs/current/wal-configuration.html', kind: 'official' },
    { title: 'MySQL: InnoDB redo log', url: 'https://dev.mysql.com/doc/refman/8.4/en/innodb-redo-log.html', kind: 'official' },
    { title: 'MySQL: Doublewrite buffer', url: 'https://dev.mysql.com/doc/refman/8.4/en/innodb-doublewrite-buffer.html', kind: 'official' },
  ],
  thinking: {
    model: 'Before touching the real data, write down what you are about to do in a notebook kept in permanent ink, and flush that note to disk. After a crash, replaying the notebook rebuilds everything; a commit is durable exactly when its note is on stable storage.',
    questions: [
      'At what moment does COMMIT return, and what has been flushed to stable storage by then?',
      'What exactly can I lose if the machine dies now: nothing, the last few milliseconds, or corrupted data?',
      'Does the storage stack really honour fsync, including disk caches and virtualised volumes?',
      'Does durability on this machine matter if the machine itself is lost, or do I need a replica or archive?',
      'If COMMIT returned an error or timed out, did the transaction happen or not?',
    ],
    approach: [
      'Write down the loss tolerance in business terms ("we can lose at most a few hundred ms of analytics events, never a payment").',
      'Map it to settings: per-transaction `synchronous_commit` in PostgreSQL, or `innodb_flush_log_at_trx_commit` in MySQL.',
      'Decide where the WAL must also go to survive the machine: synchronous standby, archive, or both.',
      'Treat an ambiguous commit as unknown: make the operation idempotent and check its outcome after reconnecting.',
      'Test recovery by killing the database during load and verifying committed data is present.',
    ],
    rulesOfThumb: [
      'Relaxing commit flushing can lose recent commits but keeps data consistent; turning fsync off can corrupt it.',
      'Group commit means many transactions share one flush, so throughput is better than one fsync per commit suggests.',
      'Durability on one disk is not disaster recovery; plan replicas and point-in-time backups from the same WAL.',
    ],
    misconceptions: [
      { myth: 'If my commit call returned an error, the transaction did not happen.', reality: 'The commit may have become durable just before the connection failed; the outcome is unknown until you check.' },
      { myth: 'A synchronous standby means reads from it see my latest write.', reality: 'Depending on settings, synchronous replication may only guarantee the WAL is flushed there, not yet replayed and visible.' },
    ],
    models: ['what-if-it-fails', 'first-principles-physics', 'name-the-tradeoff'],
  },
}
