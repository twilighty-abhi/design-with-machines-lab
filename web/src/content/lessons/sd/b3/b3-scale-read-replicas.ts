import type { Lesson } from '../../../../types/content.ts'
import { fence, md } from './md.ts'

export const lesson: Lesson = {
  id: 'b3-scale-read-replicas',
  moduleId: 'b3-m6-scaling-databases',
  title: 'Read replicas in practice',
  minutes: 30,
  objectives: [
    'Decide which reads may go to a replica and which must go to the primary',
    'Implement read-your-writes and monotonic reads with a sticky window, session pinning or LSN/GTID tracking',
    'Measure replication lag correctly in PostgreSQL and MySQL, and know where each metric lies',
    'Handle hot standby query cancellations and the hot_standby_feedback bloat trade-off',
    'Explain why replicas scale reads but never writes, and size them accordingly',
  ],
  skills: ['databases', 'scalability', 'distributed'],
  glossary: ['sd-read-replica', 'sd-replication-lag', 'sd-read-your-writes', 'sd-monotonic-reads', 'sd-leader-follower', 'sd-failover', 'sd-eventual-consistency', 'sd-connection-pool'],
  intro: md(
    "The replication lesson showed *how* a primary streams its log to replicas. This one is about living with them: your Go service now has two kinds of database connection, and every query must pick one.",
    "Send a read to a replica and you get capacity for free, plus a promise you did not ask for: **the answer may be old**. Usually by milliseconds, sometimes by minutes. A user who just changed their name reloads the page and sees the old one; a list sorted by \"newest\" is missing the post they just made; paging through results on two different replicas skips or repeats rows.",
    "Using replicas well means classifying reads by how stale they may be, routing each session so it never sees its own writes disappear or time run backwards, and watching lag as a first-class production metric.",
  ),
  analogy: md(
    "A newspaper and its regional print shops. The newsroom (primary) writes every story; print shops (replicas) receive the pages over a wire and print copies for their readers. Readers far from the newsroom get their paper faster from a local shop, and the newsroom is no longer swamped.",
    "But the wire has delays. A reporter who files a correction and then buys a paper at the local shop may hold an edition from before the correction (*read-your-writes* violated). A reader who buys the 10:00 edition at one shop and then the 9:30 edition at a slower shop sees the news go backwards (*monotonic reads* violated). And no matter how many shops you open, every story is still written by the one newsroom.",
  ),
  visual: {
    spec: { kind: 'dblab', props: { scenario: 'replication' } },
    caption: md(
      "Set commit mode to **async**, write, and read from a replica immediately: you get the old value until the replica replays the WAL. Then try `synchronous_commit = on` (the standby has *flushed* the WAL, but may not have *applied* it, so the read can still be stale) and `remote_apply` (the standby has applied it: read-your-writes on that replica, paid for in commit latency). This is a **simulation** in ticks; delays are configurable constants, not measurements.",
    ),
  },
  moreVisuals: [
    {
      spec: { kind: 'dist', props: { experiment: 'leader-follower' } },
      caption: md(
        "The same topology seen as a distributed system. Crash the leader under async replication and watch acknowledged writes that never reached the promoted follower get lost. For read replicas this matters twice: after a failover, one of your replicas *becomes* the primary, and the others must follow it. Simulation.",
      ),
    },
  ],
  internals: md(
    "### What a read replica is (PostgreSQL, documented behavior)",
    "- A **hot standby** replays the primary's WAL and accepts **read-only** queries. Any statement that would write (including `SELECT ... FOR UPDATE`, temporary tables, `nextval()`) fails. The replica has the same data, users and indexes as the primary, because it is a block-for-block copy, so it cannot have an extra index just for reporting (a logical replica can). Its server settings (`work_mem`, timeouts) can differ, though a few, such as `max_connections`, must be at least the primary's.\n- Replication is **asynchronous by default**, so every read on a replica is a read of the past. The gap has several stages, all visible on the primary in **`pg_stat_replication`**: `sent_lsn` → `write_lsn` → `flush_lsn` → `replay_lsn`, plus `write_lag`, `flush_lag` and `replay_lag` as times. Only **replay** makes data visible to queries.\n- On the replica, `pg_last_wal_receive_lsn()` and `pg_last_wal_replay_lsn()` report positions and `pg_last_xact_replay_timestamp()` the commit time of the last replayed transaction. `now() - pg_last_xact_replay_timestamp()` is a popular lag metric with a trap: when the primary is idle it grows forever even though the replica is fully caught up.\n- **Recovery conflicts.** Replay must sometimes remove row versions a replica query still needs (because VACUUM on the primary cleaned them) or take a lock a query conflicts with. Replay then waits up to **`max_standby_streaming_delay`** (default 30 s) and then cancels the query: `ERROR: canceling statement due to conflict with recovery`. While it waits, *all* replay on that replica stops, so lag grows for everyone.\n- **`hot_standby_feedback = on`** makes the standby report its oldest snapshot to the primary, so VACUUM does not remove rows replica queries still need. Fewer cancellations, but a long replica query now holds back cleanup **on the primary**, causing bloat there, just as if it had run on the primary.\n- **Read-your-writes primitive (PostgreSQL 19):** after committing on the primary, read the commit position (e.g. `pg_current_wal_insert_lsn()`), then on the replica run `WAIT FOR LSN '<lsn>' WITH (TIMEOUT '100ms', NO_THROW)` before reading. It must run as a top-level statement before the read transaction takes its snapshot, and with `NO_THROW` it returns a status (`success`, `timeout` or `not in recovery`) instead of raising an error, so on anything but `success` send the read to the primary. On older versions, poll `pg_last_wal_replay_lsn()`.",
    "### MySQL differences",
    "- Replicas apply the binary log (row-based by default). With **GTIDs** each transaction has a global id; a client can capture the GTID set after its write and call `WAIT_FOR_EXECUTED_GTID_SET(gtid_set, timeout)` on a replica before reading, the MySQL equivalent of waiting for an LSN.\n- `SHOW REPLICA STATUS` reports **`Seconds_Behind_Source`** (formerly `Seconds_Behind_Master`). The manual warns it is computed from the applier's progress and can show 0 while the receiver thread is behind, and it is `NULL` when replication is stopped. Treat it as a hint and prefer a heartbeat table (write a timestamp on the primary every second, read it on the replica) for alerting.\n- MySQL replicas are writable unless you set `read_only` / `super_read_only`; set them, or a stray write silently diverges the replica.",
    "### Consistency choices per read (general theory)",
    "| Read | Staleness OK? | Route |\n|---|---|---|\n| Product catalog, public profile, search page | seconds | any healthy replica |\n| The user's own data right after they changed it | no (read-your-writes) | primary for a short window, or a replica that has replayed their write |\n| Paging or polling through a feed | must not go backwards (monotonic reads) | pin the session to one replica |\n| Check before a write (balance, stock, uniqueness) | no | primary, inside the write transaction |\n| Reports, exports, analytics | minutes | a dedicated reporting replica |",
    "### Why replicas never scale writes",
    "Every replica replays **every** write. Adding replicas multiplies read capacity, but write capacity stays that of one primary, and each replica adds WAL sending work and replication slots on it. If writes are the bottleneck, you need batching, a cache absorbing write bursts, partitioning, or sharding, not more replicas.",
  ),
  deepDive: md(
    "### Measuring lag in bytes and time",
    fence(`-- on the primary: per standby, in bytes and time
SELECT application_name, state,
       pg_wal_lsn_diff(pg_current_wal_lsn(), replay_lsn) AS replay_lag_bytes,
       write_lag, flush_lag, replay_lag
FROM pg_stat_replication;

-- on a replica: how far replay is behind what was received
SELECT pg_wal_lsn_diff(pg_last_wal_receive_lsn(), pg_last_wal_replay_lsn()) AS apply_backlog_bytes,
       now() - pg_last_xact_replay_timestamp() AS since_last_replayed_commit;  -- grows when the primary is idle!`, 'sql'),
    "Byte lag tells you how much work is pending; time lag tells you how stale reads are. A replica can be 0 bytes behind and \"5 minutes\" behind by the timestamp metric when nothing was written for 5 minutes, which is why a heartbeat table (updated every second on the primary) gives the most honest staleness number.",
    "### Session consistency strategies, compared",
    "- **Sticky to primary after a write** (e.g. 5 s, longer than normal lag): trivial, needs only a timestamp in the session or a cookie; breaks when lag exceeds the window and sends all active writers' reads to the primary.\n- **Pin a session to one replica** (hash of the user id): gives monotonic reads for free as long as that replica is healthy; on failover to another replica, re-check positions.\n- **Position tracking (LSN / GTID):** the session carries its last commit position; route to a replica that has replayed it or wait briefly. Exact, but you must plumb the token through your API (cookie, header) and across services.\n- **Synchronous apply (`synchronous_commit = remote_apply`)**: makes the listed synchronous standbys read-your-writes for every client, at the cost of every commit waiting for replay there, and of writes stalling if that standby is slow.",
    "### Replicas as a reporting tier",
    "Long analytical queries on the primary compete with OLTP for CPU, I/O and buffer cache. A dedicated replica for reports isolates them: tune it with `hot_standby_feedback = off` and a large `max_standby_streaming_delay` (reports may lag, OLTP replicas stay fresh), or use **logical replication** into a separate database where you can add report-only indexes.",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'A Go service with primary and replica pools',
        design: {
          nodes: [
            { id: 'client', kind: 'client', label: 'Clients', x: 80, y: 300 },
            { id: 'lb', kind: 'load-balancer', label: 'Load balancer', x: 230, y: 300, replicas: 2 },
            { id: 'api', kind: 'go-service', label: 'API (Go)', x: 420, y: 300, replicas: 4, config: { pools: 'primaryDB, replicaDB', session: 'last write LSN in cookie' } },
            { id: 'primary', kind: 'postgres', label: 'Primary', x: 680, y: 140, config: { synchronous_commit: 'on', synchronous_standby_names: 'ANY 1 (r1, r2)' } },
            { id: 'r1', kind: 'postgres', label: 'Replica r1', x: 860, y: 260, config: { hot_standby_feedback: 'on' } },
            { id: 'r2', kind: 'postgres', label: 'Replica r2', x: 860, y: 400, config: { hot_standby_feedback: 'on' } },
            { id: 'rep', kind: 'postgres', label: 'Reporting replica', x: 680, y: 520, config: { max_standby_streaming_delay: '15min', hot_standby_feedback: 'off' } },
            { id: 'bi', kind: 'worker', label: 'Nightly reports', x: 420, y: 520 },
            { id: 'mon', kind: 'monitoring', label: 'Monitoring', x: 420, y: 90 },
          ],
          edges: [
            { id: 'e1', from: 'client', to: 'lb', protocol: 'https' },
            { id: 'e2', from: 'lb', to: 'api', protocol: 'http' },
            { id: 'e3', from: 'api', to: 'primary', protocol: 'sql', label: 'writes + fresh reads' },
            { id: 'e4', from: 'api', to: 'r1', protocol: 'sql', label: 'stale-OK reads' },
            { id: 'e5', from: 'api', to: 'r2', protocol: 'sql', label: 'stale-OK reads' },
            { id: 'e6', from: 'primary', to: 'r1', protocol: 'tcp', async: true, label: 'WAL' },
            { id: 'e7', from: 'primary', to: 'r2', protocol: 'tcp', async: true, label: 'WAL' },
            { id: 'e8', from: 'primary', to: 'rep', protocol: 'tcp', async: true, label: 'WAL' },
            { id: 'e9', from: 'bi', to: 'rep', protocol: 'sql', label: 'long queries' },
            { id: 'e10', from: 'primary', to: 'mon', protocol: 'otlp', async: true, label: 'pg_stat_replication' },
          ],
          flows: [
            {
              id: 'f1', name: 'Update profile, then reload it',
              steps: [
                { edge: 'e1', note: 'PATCH /me {name: "Ann Lee"}' },
                { edge: 'e2' },
                { edge: 'e3', note: 'UPDATE on the primary; after COMMIT the API reads the commit LSN and stores it in the session cookie.' },
                { edge: 'e6', note: 'WAL streams to r1 asynchronously (replay a few ms later).' },
                { edge: 'e1', note: 'GET /me 50 ms later, carrying the LSN.' },
                { edge: 'e2' },
                { edge: 'e4', note: 'The router checks r1\'s replay position: it has passed the session\'s LSN, so r1 serves the read. If not, the read would go to the primary.' },
                { edge: 'e4', reverse: true, note: '"Ann Lee": read-your-writes holds without loading the primary.' },
              ],
            },
            {
              id: 'f2', name: 'Anonymous catalog browsing',
              steps: [
                { edge: 'e5', note: 'No session write position: any replica within the staleness budget (e.g. lag < 1 s) can answer.' },
              ],
            },
            {
              id: 'f3', name: 'Nightly report',
              steps: [
                { edge: 'e8', note: 'The reporting replica may fall minutes behind while a report runs: replay pauses for conflicting queries instead of cancelling them.' },
                { edge: 'e9', note: 'A 20-minute query runs without touching the OLTP replicas or causing bloat on the primary (feedback is off).' },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "Two `*sql.DB` pools in the Go service, one per role, so replica load cannot exhaust primary connections. OLTP replicas run with `hot_standby_feedback` to avoid cancelling short queries; the reporting replica is tuned the other way and allowed to lag. One synchronous standby (`ANY 1`) protects durability without making any single replica a write bottleneck.",
    ),
  },
  tradeoffs: md(
    "Replicas buy read capacity and availability with consistency and operational complexity.",
    "- **Freshness vs offload.** Every rule that sends reads to the primary (sticky windows, LSN fallback) reduces the offload you bought replicas for. Measure what fraction of reads really need freshness; it is often small.\n- **Sticky window vs LSN tracking.** A time window is easy but guesses at lag; LSN/GTID tracking is exact but requires plumbing a token through sessions and services. Many teams start with the window plus a lag-based circuit breaker.\n- **Synchronous apply vs commit latency.** `remote_apply` gives read-your-writes everywhere but adds a replica round trip and replay time to every commit; a slow replica slows all writes.\n- **`hot_standby_feedback` on vs off.** On: replica queries are rarely cancelled, but long ones bloat the primary. Off: the primary stays clean, but replica queries can be cancelled or replay paused. Choose per replica role.\n- **Replicas vs cache.** A cache (Redis) absorbs hot reads more cheaply than a full replica and can be invalidated on write; a replica answers arbitrary SQL. Often you want both: a cache for hot keys, replicas for the long tail of queries.\n- **More replicas vs cost.** Each replica is a full copy of the data (storage, memory, backups of nothing new) and more load on the primary's WAL senders. Size by read throughput and failure headroom (N+1), not by habit.",
  ),
  example: {
    runnable: true,
    code: `package main

import "fmt"

// write is one committed change to the profile row, at a time in ms
// and a log position (like a PostgreSQL LSN or a MySQL GTID set).
type write struct {
	at, lsn int
	value   string
}

var log = []write{{0, 1, "Ann"}, {100, 2, "Ann Lee"}}

// server answers reads as of a delay behind the primary (0 = primary).
type server struct {
	name string
	lag  int // ms behind the primary
}

// read returns the newest value the server has applied at time now, and its LSN.
func (s server) read(now int) (string, int) {
	val, lsn := "", 0
	for _, w := range log {
		if w.at <= now-s.lag {
			val, lsn = w.value, w.lsn
		}
	}
	return val, lsn
}

var (
	primary  = server{"primary", 0}
	replicas = []server{{"replica-a", 50}, {"replica-b", 400}}
)

// A router picks a server for one read by session at time now.
type router interface {
	pick(session string, now int) server
}

// roundRobin ignores sessions and lag.
type roundRobin struct{ n int }

func (r *roundRobin) pick(string, int) server {
	s := replicas[r.n%len(replicas)]
	r.n++
	return s
}

// lsnAware remembers each session's last write position and picks the first
// replica that has applied it; otherwise the primary.
type lsnAware struct{ lastLSN map[string]int }

func (r *lsnAware) pick(session string, now int) server {
	for _, s := range replicas {
		if _, applied := s.read(now); applied >= r.lastLSN[session] {
			return s
		}
	}
	return primary
}

func main() {
	reads := []int{110, 120, 200, 210, 600}
	routers := []struct {
		name string
		r    router
	}{
		{"round-robin", &roundRobin{}},
		{"lsn-aware", &lsnAware{lastLSN: map[string]int{"ann": 2}}}, // ann committed LSN 2 at t=100
	}
	for _, rt := range routers {
		fmt.Println(rt.name)
		prev := 0
		for _, t := range reads {
			s := rt.r.pick("ann", t)
			v, lsn := s.read(t)
			if v == "" {
				v = "(no row)"
			}
			note := ""
			if lsn < 2 {
				note = "  <- stale: misses her own write"
			}
			if lsn < prev {
				note += " (went back in time)"
			}
			prev = lsn
			fmt.Printf("  t=%-3d %-9s -> %s%s\\n", t, s.name, v, note)
		}
	}
}`,
    expectedOutput: `round-robin
  t=110 replica-a -> Ann  <- stale: misses her own write
  t=120 replica-b -> (no row)  <- stale: misses her own write (went back in time)
  t=200 replica-a -> Ann Lee
  t=210 replica-b -> (no row)  <- stale: misses her own write (went back in time)
  t=600 replica-a -> Ann Lee
lsn-aware
  t=110 primary   -> Ann Lee
  t=120 primary   -> Ann Lee
  t=200 replica-a -> Ann Lee
  t=210 replica-a -> Ann Lee
  t=600 replica-a -> Ann Lee`,
  },
  walkthrough: [
    { lines: [5, 12], text: "The primary's log: Ann's row is created at t=0 (position 1) and renamed at t=100 ms (position 2). Positions play the role of PostgreSQL LSNs or MySQL GTIDs: they only grow." },
    { lines: [14, 34], text: "A server answers \"as of\" `now - lag`. The primary has no lag; replica-a is 50 ms behind, replica-b 400 ms. `read` also returns the position it has applied, which is what `pg_last_wal_replay_lsn()` tells you on a real replica." },
    { lines: [36, 49], text: "Routers implement one method. `roundRobin` is the naive pool: alternate replicas, ignore who is asking." },
    { lines: [51, 61], text: "`lsnAware` remembers each session's last commit position and picks the first replica that has applied at least that much; if none has, it uses the primary." },
    { lines: [63, 92], text: "Ann reads five times after her rename. Round-robin shows her the old name, then **no row at all** (replica-b has not even replayed her account creation), then the new name, then nothing again: her own write is missing and time goes backwards. The LSN-aware router sends her first two reads to the primary and switches to replica-a once it has caught up: every read is fresh and monotonic, and most still avoid the primary." },
  ],
  failureExperiment: {
    spec: { kind: 'dblab', props: { scenario: 'replication' } },
    instructions: md(
      "Break read-your-writes and monotonic reads, then restore them (simulation).",
      "1. Async commit, two replicas with **different** delays (one short, one long). Write `x = 1` and let it replicate everywhere.\n2. Write `x = 2`, then immediately read from the slow replica. **Expect:** `x = 1`: your own write is missing.\n3. Read from the fast replica (after it has caught up), then from the slow one. **Expect:** `2`, then `1`: time went backwards for this reader (monotonic reads violated).\n4. Switch to `synchronous_commit = on` and repeat step 2. **Expect:** the commit waits for the standby's flush, yet the replica read can **still** return `1`: flushed is not applied.\n5. Switch to `remote_apply` and repeat. **Expect:** slower commits, and the synchronous replica now returns `2` immediately.\n6. Now fail over: crash the primary in async mode with lag. **Expect:** the promoted replica lacks the last writes; any session token (LSN) that points past the new primary's history is now unreachable, so a router must reset sessions after failover.",
      "On a real PostgreSQL pair, watch `pg_stat_replication.replay_lag` on the primary while running `pg_wal_lsn_diff` queries, and trigger a recovery conflict by running a long `SELECT` on the replica while you `UPDATE` and `VACUUM` the same table on the primary.",
    ),
  },
  production: md(
    "- **Two pools in Go.** Open separate `*sql.DB` handles for the primary and for replicas (or a replica load balancer), each with its own `SetMaxOpenConns`. Make the choice explicit in the repository API (`ReadStale`, `ReadFresh`, `Write`) rather than parsing SQL to guess.\n- **Alert on lag in bytes and seconds,** per replica, from `pg_stat_replication` on the primary and from a heartbeat table on replicas. Remove a replica from rotation when it exceeds your staleness budget and return it when it recovers.\n- **Watch cancellations:** `pg_stat_database_conflicts` on each replica counts queries cancelled by recovery conflicts; a rise usually means long queries plus aggressive VACUUM, or a lock-taking DDL on the primary.\n- **Watch primary bloat** if `hot_standby_feedback` is on: the oldest replica query shows up as an old `backend_xmin` in `pg_stat_replication`. Set `statement_timeout` for replica application roles.\n- **Replication slots** keep WAL until a replica consumes it; a dead replica with a slot fills the primary's disk unless `max_slot_wal_keep_size` caps it.\n- **Failover changes the topology:** after promotion, remaining replicas must follow the new primary, and your router's notion of positions resets. Use a proxy or DNS name per role (`db-primary`, `db-replicas`) so the Go service does not hardcode hosts.\n- **MySQL:** set `super_read_only` on replicas, monitor a heartbeat rather than trusting `Seconds_Behind_Source` alone, and use GTID-based waits for read-your-writes.",
  ),
  mistakes: [
    {
      title: 'Reading your own write from the replica pool',
      wrong: `if _, err := primary.ExecContext(ctx, "UPDATE users SET name = $1 WHERE id = $2", name, id); err != nil {
	return err
}
return replica.QueryRowContext(ctx, "SELECT name FROM users WHERE id = $1", id).Scan(&u.Name)`,
      right: `if _, err := primary.ExecContext(ctx, "UPDATE users SET name = $1 WHERE id = $2", name, id); err != nil {
	return err
}
// read back from the primary (or RETURNING), and remember the write for this session
sess.LastWrite = now
return primary.QueryRowContext(ctx, "SELECT name FROM users WHERE id = $1", id).Scan(&u.Name)`,
      explanation: "With asynchronous replication the replica has probably not replayed the UPDATE yet, so the API returns the old name right after saving the new one. Read back from the primary (better: `UPDATE ... RETURNING`), and route the session's next reads to the primary or to a replica that has caught up.",
    },
    {
      title: 'Checking a condition on a replica, then writing on the primary',
      wrong: `var stock int
replica.QueryRowContext(ctx, "SELECT stock FROM items WHERE id = $1", id).Scan(&stock)
if stock > 0 {
	primary.ExecContext(ctx, "UPDATE items SET stock = stock - 1 WHERE id = $1", id)
}`,
      right: `res, err := primary.ExecContext(ctx,
	"UPDATE items SET stock = stock - 1 WHERE id = $1 AND stock > 0", id)
// RowsAffected() == 0 means sold out`,
      explanation: "The replica's stock is from the past, so you can sell an item that sold out a second ago. Decisions that guard a write must read current data on the primary, ideally in the same statement or transaction as the write.",
    },
    {
      title: 'Measuring lag with the last replay timestamp alone',
      wrong: `SELECT now() - pg_last_xact_replay_timestamp() AS lag;  -- alert if > 30s`,
      right: `-- primary: SELECT pg_wal_lsn_diff(pg_current_wal_lsn(), replay_lsn), replay_lag FROM pg_stat_replication;
-- or a heartbeat table updated every second on the primary, read on the replica`,
      explanation: "The timestamp is the commit time of the last *replayed* transaction. When the primary is quiet (nights, low-traffic tenants) nothing new is replayed and the metric grows without bound, paging on-call for a perfectly healthy replica. It also compares two clocks (the replica's `now()` with the primary's commit time), so clock skew between the hosts shifts it. Combine byte lag with a heartbeat.",
    },
    {
      title: 'Adding replicas to fix a write bottleneck',
      explanation: "If the primary is saturated by INSERT/UPDATE load, each new replica replays all of those writes too and adds WAL sender work on the primary; nothing gets faster. Write bottlenecks need fewer or cheaper writes (batching, removing unused indexes, HOT-friendly updates), partitioning, or sharding.",
    },
  ],
  bestPractices: [
    "Classify every read: stale-OK, read-your-writes, monotonic, or must-be-current; route by class, explicitly, in the repository layer.",
    "Use separate connection pools for primary and replicas, sized independently.",
    "Give each session read-your-writes with a sticky-to-primary window or an LSN/GTID token, and pin sessions to one replica for monotonic reads.",
    "Monitor lag in bytes and with a heartbeat, take lagging replicas out of rotation, and track recovery-conflict cancellations.",
    "Keep long analytical queries on a dedicated reporting replica tuned to lag rather than cancel or bloat.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: "With PostgreSQL `synchronous_commit = on` and one synchronous standby, a client commits an UPDATE and immediately reads the row **from that standby**. What is guaranteed?",
      options: [
        "The read returns the new value",
        "The WAL is flushed on the standby, but it may not be replayed yet, so the read can return the old value",
        "Nothing; `on` does not wait for the standby",
        "The read blocks until replay finishes",
      ],
      answer: 1,
      explanation: "`on` waits for the standby to **flush** the commit record to durable storage: the write survives a primary crash. Visibility to queries requires **replay**; only `remote_apply` waits for that. Durability and read-your-writes are different guarantees.",
    },
    {
      kind: 'predict',
      prompt: "A session is pinned to replicas by hashing its user id, so the same user always hits the same replica (until it fails). The two replicas have applied up to positions 90 and 70. Reads with a position below the previous read's are \"backwards\". What does this print?",
      code: `package main

import "fmt"

func main() {
	applied := []int{90, 70} // replay position of replica 0 and 1
	users := []int{3, 3, 4, 3}
	last := map[int]int{}
	backwards := 0
	for i, u := range users {
		r := u % len(applied) // pinned
		if i == 2 {
			applied[0] = 100 // replica 0 replays more
		}
		pos := applied[r]
		if pos < last[u] {
			backwards++
		}
		last[u] = pos
		fmt.Print(r, ":", pos, " ")
	}
	fmt.Println("backwards:", backwards)
}`,
      answer: `1:70 1:70 0:100 1:70 backwards: 0`,
      explanation: "User 3 always goes to replica 1 (3 % 2) and sees position 70 each time: maybe stale, but never going backwards. User 4 goes to replica 0. Pinning gives **monotonic reads**; it does not give read-your-writes, which needs a position check or the primary.",
    },
    {
      kind: 'mcq',
      prompt: "OLTP replicas keep cancelling 2-second queries with `canceling statement due to conflict with recovery`. You enable `hot_standby_feedback`. What is the main new risk?",
      options: [
        "Replica queries can now modify data",
        "Long replica queries hold back VACUUM on the primary, causing table bloat there",
        "Replication becomes synchronous",
        "The primary stops sending WAL to the replica",
      ],
      answer: 1,
      explanation: "Feedback reports the replica's oldest snapshot to the primary so VACUUM keeps rows those queries may need. That prevents cleanup-related cancellations, but a forgotten long query on a replica now has the same bloat effect as running it on the primary. Pair it with `statement_timeout` for replica roles.",
    },
    {
      kind: 'findbug',
      prompt: "This handler places an order and shows the order list. Users report their new order is sometimes missing. Click the line responsible.",
      code: `func (h *Handler) PlaceOrder(ctx context.Context, userID int64, o Order) ([]Order, error) {
	if err := h.repo.InsertOrder(ctx, h.primary, userID, o); err != nil {
		return nil, err
	}
	h.metrics.OrdersPlaced.Inc()
	return h.repo.ListOrders(ctx, h.replica, userID)
}`,
      bugLines: [6],
      explanation: "The list is read from a replica right after the insert on the primary. Under async replication the replica usually has not replayed the INSERT yet. Read the list from the primary here (or append the new order to the result, or wait for the replica to reach the commit position).",
    },
  ],
  exercises: [
    {
      id: 'b3-replica-read-router',
      title: 'A lag-aware read router with read-your-writes',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement the two methods of `Router`, which decides where each read goes. Time is injected (`now`) so the tests are deterministic.",
        "- `RecordWrite(session, now)` remembers when the session last committed a write (initialise the map if nil).\n- `Route(session, now)` returns `\"leader\"` if the session wrote **less than** `Window` ago (`now.Sub(last) < Window`).\n- Otherwise return the name of the next **eligible** replica in round-robin order: eligible means `Healthy` and `Lag <= MaxLag`. Keep a cursor (`next`, starting at 0): scan from `next`, wrapping around, return the first eligible replica, and set `next` to just after it.\n- If no replica is eligible (or there are none), return `\"leader\"`.",
        "Choose `Window` larger than the lag you tolerate (`MaxLag`): then by the time a session leaves the leader, any replica it may be routed to has replayed its write.",
      ),
      starter: `package main

import (
	"fmt"
	"time"
)

// Replica is a read replica as the router's health checker last saw it.
type Replica struct {
	Name    string
	Healthy bool
	Lag     time.Duration // replay lag reported by monitoring
}

// Router sends each read to "leader" or to a replica name.
type Router struct {
	Window   time.Duration // after a write, the session reads from the leader this long
	MaxLag   time.Duration // replicas lagging more than this get no reads
	Replicas []Replica

	lastWrite map[string]time.Time
	next      int // round-robin cursor into Replicas
}

// RecordWrite notes that session committed a write at time now.
func (r *Router) RecordWrite(session string, now time.Time) {
	// TODO
}

// Route returns where session's read at time now should go:
//   - "leader" if the session wrote less than Window ago (now - lastWrite < Window);
//   - otherwise the next eligible replica in round-robin order, where eligible
//     means Healthy and Lag <= MaxLag. The cursor starts at index 0 and moves
//     past the replica it returns, so successive reads rotate;
//   - "leader" if no replica is eligible.
func (r *Router) Route(session string, now time.Time) string {
	// TODO
	return "leader"
}

func main() {
	t0 := time.Date(2026, 1, 1, 12, 0, 0, 0, time.UTC)
	r := &Router{Window: 2 * time.Second, MaxLag: time.Second, Replicas: []Replica{
		{"r1", true, 100 * time.Millisecond},
		{"r2", true, 5 * time.Second},
		{"r3", true, 0},
	}}
	r.RecordWrite("ann", t0)
	fmt.Println(r.Route("ann", t0.Add(time.Second)), r.Route("bob", t0), r.Route("bob", t0), r.Route("bob", t0))
	fmt.Println(r.Route("ann", t0.Add(3*time.Second)))
}`,
      solution: `package main

import (
	"fmt"
	"time"
)

// Replica is a read replica as the router's health checker last saw it.
type Replica struct {
	Name    string
	Healthy bool
	Lag     time.Duration // replay lag reported by monitoring
}

// Router sends each read to "leader" or to a replica name.
type Router struct {
	Window   time.Duration // after a write, the session reads from the leader this long
	MaxLag   time.Duration // replicas lagging more than this get no reads
	Replicas []Replica

	lastWrite map[string]time.Time
	next      int // round-robin cursor into Replicas
}

// RecordWrite notes that session committed a write at time now.
func (r *Router) RecordWrite(session string, now time.Time) {
	if r.lastWrite == nil {
		r.lastWrite = map[string]time.Time{}
	}
	r.lastWrite[session] = now
}

// Route returns where session's read at time now should go:
//   - "leader" if the session wrote less than Window ago (now - lastWrite < Window);
//   - otherwise the next eligible replica in round-robin order, where eligible
//     means Healthy and Lag <= MaxLag. The cursor starts at index 0 and moves
//     past the replica it returns, so successive reads rotate;
//   - "leader" if no replica is eligible.
func (r *Router) Route(session string, now time.Time) string {
	if t, ok := r.lastWrite[session]; ok && now.Sub(t) < r.Window {
		return "leader"
	}
	n := len(r.Replicas)
	for i := 0; i < n; i++ {
		idx := (r.next + i) % n
		rep := r.Replicas[idx]
		if rep.Healthy && rep.Lag <= r.MaxLag {
			r.next = idx + 1
			return rep.Name
		}
	}
	return "leader"
}

func main() {
	t0 := time.Date(2026, 1, 1, 12, 0, 0, 0, time.UTC)
	r := &Router{Window: 2 * time.Second, MaxLag: time.Second, Replicas: []Replica{
		{"r1", true, 100 * time.Millisecond},
		{"r2", true, 5 * time.Second},
		{"r3", true, 0},
	}}
	r.RecordWrite("ann", t0)
	fmt.Println(r.Route("ann", t0.Add(time.Second)), r.Route("bob", t0), r.Route("bob", t0), r.Route("bob", t0))
	fmt.Println(r.Route("ann", t0.Add(3*time.Second)))
}`,
      hints: [
        "`t, ok := r.lastWrite[session]` works on a nil map (it returns ok == false), so Route needs no nil check.",
        "Loop `for i := 0; i < n; i++ { idx := (r.next + i) % n ... }` to scan every replica once starting at the cursor.",
        "When you return replica `idx`, set `r.next = idx + 1` so the next read starts after it.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"testing"
	"time"
)

var t0 = time.Date(2026, 1, 1, 12, 0, 0, 0, time.UTC)

func newRouter() *Router {
	return &Router{Window: 2 * time.Second, MaxLag: time.Second, Replicas: []Replica{
		{"r1", true, 100 * time.Millisecond},
		{"r2", true, 5 * time.Second}, // too far behind
		{"r3", true, 0},
		{"r4", false, 0}, // down
	}}
}

func TestReadYourWrites(t *testing.T) {
	r := newRouter()
	r.RecordWrite("ann", t0)
	for _, d := range []time.Duration{0, time.Second, 1999 * time.Millisecond} {
		if got := r.Route("ann", t0.Add(d)); got != "leader" {
			t.Errorf("Route(ann, write+%v) = %q, want leader (inside the window)", d, got)
		}
	}
	if got := r.Route("ann", t0.Add(2*time.Second)); got == "leader" {
		t.Errorf("Route(ann, write+2s) = leader, want a replica once the window has passed")
	}
	if got := r.Route("bob", t0); got == "leader" {
		t.Errorf("Route(bob) = leader; bob never wrote, so a replica should serve him")
	}
}

func TestRotatesOverEligibleReplicas(t *testing.T) {
	r := newRouter()
	var got []string
	for range 5 {
		got = append(got, r.Route("bob", t0))
	}
	want := []string{"r1", "r3", "r1", "r3", "r1"}
	for i := range want {
		if got[i] != want[i] {
			t.Fatalf("reads went to %v, want %v (skip lagging r2 and unhealthy r4, rotate the rest)", got, want)
		}
	}
}

func TestFallsBackToLeader(t *testing.T) {
	r := newRouter()
	for i := range r.Replicas {
		r.Replicas[i].Lag = time.Minute
	}
	if got := r.Route("bob", t0); got != "leader" {
		t.Errorf("all replicas lag 1m: Route = %q, want leader", got)
	}
	r.Replicas = nil
	if got := r.Route("bob", t0); got != "leader" {
		t.Errorf("no replicas: Route = %q, want leader", got)
	}
}

func TestSessionsAreIndependent(t *testing.T) {
	r := newRouter()
	r.RecordWrite("ann", t0)
	r.RecordWrite("cy", t0.Add(-time.Hour))
	if got := r.Route("cy", t0); got == "leader" {
		t.Errorf("cy wrote an hour ago: Route = leader, want a replica")
	}
	if got := r.Route("ann", t0.Add(time.Second)); got != "leader" {
		t.Errorf("ann wrote 1s ago: Route = %q, want leader", got)
	}
}` },
      expectedOutputDescription: "All four tests pass: the leader serves a session inside its window, lagging and unhealthy replicas are skipped, eligible ones rotate, and the leader is the fallback.",
    },
  ],
  realWorld: md(
    "- **PostgreSQL** documents hot standby query conflicts, `hot_standby_feedback` and its bloat trade-off in [Hot Standby](https://www.postgresql.org/docs/current/hot-standby.html#HOT-STANDBY-CONFLICT), and PostgreSQL 19 adds the [`WAIT FOR LSN`](https://www.postgresql.org/docs/current/sql-wait.html) command for read-your-writes on standbys.\n- **MySQL** offers [`WAIT_FOR_EXECUTED_GTID_SET`](https://dev.mysql.com/doc/refman/8.4/en/gtid-functions.html) for the same purpose, and its [`SHOW REPLICA STATUS`](https://dev.mysql.com/doc/refman/8.4/en/show-replica-status.html) reference explains the limits of `Seconds_Behind_Source`.\n- **Read/write splitting proxies** (for example ProxySQL for MySQL, Pgpool-II for PostgreSQL) route by statement type and can exclude lagging replicas. They cannot know which reads need freshness, so the application still has to say so for read-your-writes paths.\n- A common pattern in web frameworks is a short \"stick to the primary after a write\" window stored in the session or a cookie, the same mechanism as this lesson's exercise.",
  ),
  goConnection: {
    lessons: ['l5-database-sql-basics', 'l5-connection-pooling', 'l5-repository', 'l2-interfaces', 'l3-time-basics', 'l4-mutex'],
    note: md(
      "In Go a replica setup is two `*sql.DB` values (`l5-database-sql-basics`), each with its own pool limits (`l5-connection-pooling`), hidden behind a repository whose methods say which consistency they need (`l5-repository`). The router in the exercise is a small struct with injected time (`l3-time-basics`): in a real service it is shared by many goroutines, so guard `lastWrite` and `next` with a `sync.Mutex` (`l4-mutex`) or keep the last-write time in the user's session instead of process memory, so it survives across API replicas.",
      "The `router` interface in the example (`l2-interfaces`) is the seam where you can swap a time window for LSN tracking without touching handlers.",
    ),
  },
  summary: [
    "A replica answers from the past; decide per read whether that is acceptable.",
    "Read-your-writes needs a sticky window, a position token (LSN/GTID) or synchronous apply; monotonic reads need session pinning.",
    "Measure lag in bytes and with a heartbeat; the last-replay timestamp lies when the primary is idle, and Seconds_Behind_Source is only a hint.",
    "Recovery conflicts cancel replica queries; hot_standby_feedback trades that for bloat on the primary.",
    "Every replica replays every write: replicas scale reads and availability, never writes.",
  ],
  furtherReading: [
    { title: 'PostgreSQL: Hot Standby (including query conflicts)', url: 'https://www.postgresql.org/docs/current/hot-standby.html', kind: 'official' },
    { title: 'PostgreSQL: pg_stat_replication', url: 'https://www.postgresql.org/docs/current/monitoring-stats.html#MONITORING-PG-STAT-REPLICATION-VIEW', kind: 'official' },
    { title: 'PostgreSQL: Recovery information functions', url: 'https://www.postgresql.org/docs/current/functions-admin.html#FUNCTIONS-RECOVERY-INFO-TABLE', kind: 'official' },
    { title: 'PostgreSQL: hot_standby_feedback and standby delay settings', url: 'https://www.postgresql.org/docs/current/runtime-config-replication.html#GUC-HOT-STANDBY-FEEDBACK', kind: 'official' },
    { title: 'PostgreSQL: WAIT FOR LSN', url: 'https://www.postgresql.org/docs/current/sql-wait.html', kind: 'official' },
    { title: 'MySQL 8.4: Replication with global transaction identifiers', url: 'https://dev.mysql.com/doc/refman/8.4/en/replication-gtids.html', kind: 'official' },
    { title: 'MySQL 8.4: SHOW REPLICA STATUS', url: 'https://dev.mysql.com/doc/refman/8.4/en/show-replica-status.html', kind: 'official' },
  ],
  thinking: {
    model: 'A replica is a photocopy of the primary taken a moment ago, and the moment keeps changing length. For every read, ask "would a slightly old answer be wrong here?"; if yes, the read goes to the primary or waits until the copy has caught up.',
    questions: [
      'Could this read follow a write by the same user, so they expect to see it?',
      'Is this read used to decide a write (check then act)? If so, it must not come from a replica.',
      'How stale can the answer be before it is wrong, and how is lag measured?',
      'Will a user bouncing between replicas see time go backwards?',
      'Is the bottleneck really reads, or are we hoping replicas will fix writes?',
    ],
    approach: [
      'Classify each query: must be fresh, fresh for its own writer, or can be stale by some bound.',
      'Route stale-tolerant reads to replicas; send decision reads and their writes to the primary.',
      'For read-your-writes, pick a mechanism: a short sticky window after a write, a position token (LSN or GTID) checked on the replica, or the primary.',
      'Monitor lag in bytes and with a heartbeat row, alert on it, and pull a replica out of rotation when it falls too far behind.',
    ],
    rulesOfThumb: [
      'Replicas scale reads and availability, never writes: every replica replays every write.',
      'A sticky-to-primary window of a few seconds after a write is simple and covers most read-your-writes needs.',
      'An idle primary makes timestamp-based lag look huge or zero; a heartbeat table gives an honest number.',
      'Long analytics queries on a hot standby either get cancelled or cause bloat on the primary; give them their own replica.',
    ],
    misconceptions: [
      { myth: 'Replication lag is usually milliseconds, so it can be ignored.', reality: 'It is usually small but spikes during bulk writes, vacuum or network trouble, exactly when users notice.' },
    ],
    models: ['read-write-ratio', 'where-is-the-state', 'name-the-tradeoff'],
  },
}
