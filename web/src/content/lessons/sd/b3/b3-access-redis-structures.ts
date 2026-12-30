import type { Lesson } from '../../../../types/content.ts'
import { fence, md } from './md.ts'

export const lesson: Lesson = {
  id: 'b3-access-redis-structures',
  moduleId: 'b3-m8-data-access',
  title: 'Redis data structures and persistence',
  minutes: 28,
  objectives: [
    'Pick the Redis data type (string, hash, list, set, sorted set, stream, bitmap, HyperLogLog) that turns a feature into one or two O(log N) commands',
    'Explain why Redis runs commands one at a time on a main thread, what that makes atomic, and what it makes dangerous',
    'Compare RDB snapshots and the AOF with appendfsync always, everysec and no, by how much acknowledged data each can lose',
    'State what asynchronous replication, WAIT and failover do and do not guarantee',
    'Implement sorted-set ordering and a sliding-window rate limiter in Go',
  ],
  skills: ['databases', 'data-structures', 'scalability', 'reliability'],
  glossary: ['sd-key-value-store', 'sd-redis-persistence', 'sd-wal', 'sd-eviction-policy', 'sd-ttl', 'sd-sliding-window', 'sd-rate-limiting', 'sd-consumer-group', 'sd-leader-follower', 'sd-replication-lag', 'sd-failover', 'sd-hot-key'],
  intro: md(
    "The previous lesson used Redis as a dumb key-value cache: `GET`, `SET`, `DEL`. That undersells it. Redis is a **data structure server**: a value can be a hash, a list, a set, a sorted set, a stream, a bitmap or a HyperLogLog, and the server runs operations *on* the structure. A leaderboard is one `ZINCRBY` per score and one `ZREVRANGE` for the top ten; a rate limiter is a few sorted-set commands; a work queue is a stream with consumer groups.",
    "Because everything lives in memory and each command runs to completion before the next starts, these operations are fast and atomic without locks. The price is that data lives in RAM, and whether it survives a crash depends on **persistence** settings you choose: point-in-time snapshots (RDB), an append-only log of writes (AOF), both, or neither.",
    "This lesson is about using those structures well and knowing exactly what Redis promises about your data, so you can tell when it can be a source of truth and when it must stay a cache.",
  ),
  analogy: md(
    "A good workshop has more than one kind of storage: a pegboard where every tool has its place (a hash), a queue of jobs clipped to a line (a list or stream), a scoreboard that always shows the ranking (a sorted set). Choosing the right one makes the common task a single motion.",
    "Persistence is the workshop's notebook. One worker photographs the whole board every few minutes (RDB snapshot: cheap, but you lose whatever changed since the last photo). Another writes down every change as it happens (AOF: you lose at most what was not yet written down, which depends on how often the notebook is put in the safe, the fsync policy).",
  ),
  visual: {
    spec: { kind: 'concept', props: { concept: 'cache-patterns' } },
    caption: md(
      "Run the LRU and LFU eviction views to see which keys a full cache drops under each policy; these are the families behind Redis's `allkeys-lru` and `allkeys-lfu`. This is a **conceptual model**: Redis approximates both by sampling a few keys rather than keeping an exact order.",
    ),
  },
  moreVisuals: [
    {
      spec: { kind: 'dblab', props: { scenario: 'replication' } },
      caption: md(
        "A **simulation** of a primary streaming its log to replicas, modelled on PostgreSQL. Redis replication is conceptually similar and asynchronous by default: switch the lab to async, commit, fail the primary, and watch acknowledged writes that never reached the replica disappear at failover. That is the risk the `WAIT` command narrows but does not remove.",
      ),
    },
  ],
  internals: md(
    "### General theory: one thread, many structures",
    "Redis executes commands on a **single main thread**: each command reads and modifies its data structure, then the next command runs. Since Redis 6 optional I/O threads can parse requests and write replies in parallel, but command execution itself stays serial. Consequences:",
    "- Every single command is **atomic**: `INCR`, `ZINCRBY` or `HINCRBY` cannot lose updates the way a read-modify-write in your application can.\n- A slow command blocks **everyone**: `KEYS *` on millions of keys, `HGETALL` of a huge hash, `ZRANGE 0 -1` on a giant sorted set or deleting a huge key stalls all other clients. Use `SCAN` instead of `KEYS`, paginate ranges, and `UNLINK` big keys.\n- Several commands together are not atomic by default. `MULTI`/`EXEC` runs a queued batch without interleaving (but does **not** roll back if one command fails), `WATCH` adds an optimistic check-and-set, and Lua scripts (`EVAL`) or functions run a whole script atomically.",
    "### The data types (documented behavior)",
    "- **Strings**: bytes up to 512 MB; counters (`INCR`), flags, serialized JSON, `SET NX` locks.\n- **Hashes**: field-value maps for objects (`HSET user:7 name Ann plan pro`); update one field without rewriting the object.\n- **Lists**: ordered by insertion; `LPUSH`/`RPOP` queues and capped recent-items lists (`LPUSH` + `LTRIM`). Operations at the ends are O(1); access by index is O(N).\n- **Sets**: unique members; membership, intersections, unions (`SINTER` for \"friends in common\").\n- **Sorted sets**: unique members with a floating-point score, kept ordered by score and then lexicographically by member. `ZADD`, `ZINCRBY`, `ZRANK` are O(log N); `ZRANGE` is O(log N + M) for M returned members. Leaderboards, priority queues, time-indexed data, rate limiters.\n- **Streams**: an append-only log of entries with IDs (`XADD`), read by **consumer groups** (`XREADGROUP`) that track a pending-entries list until each entry is acknowledged (`XACK`). Unlike Pub/Sub, which drops messages for disconnected subscribers, stream entries stay until trimmed.\n- **Bitmaps** (bit operations on strings) for dense per-id flags such as daily active users, and **HyperLogLog** for approximate distinct counts: at most 12 KB per key with a standard error of 0.81%.",
    "### Persistence (documented behavior)",
    "- **RDB**: a point-in-time snapshot. `BGSAVE` (or a `save` rule) forks the process; the child writes the dataset while the parent keeps serving, sharing memory copy-on-write. Compact and fast to restart from, but you lose every write since the last snapshot, and the fork can need a lot of extra memory if the dataset is written heavily during the snapshot.\n- **AOF**: every write command is appended to a log and replayed on restart. `appendfsync always` fsyncs on every write (safest, slowest); `everysec` (the default) fsyncs once a second in a background thread, so a power loss or kernel crash can lose about a second of acknowledged writes; `no` leaves flushing to the operating system. The AOF is periodically **rewritten** (compacted) in the background; since Redis 7 it is stored as a base file plus incremental files.\n- **Both** can be enabled; on restart Redis loads the AOF, which is the more complete record. **Neither** is valid for a pure cache.",
    "### Replication",
    "Replicas copy the primary **asynchronously**: the primary acknowledges a write to the client before replicas have it. `WAIT numreplicas timeout` blocks the client until that many replicas acknowledge its earlier writes, but the docs are explicit that this does not make Redis strongly consistent: after a failover (Sentinel or Cluster), a replica that did not have a write can still be promoted. Redis Cluster also shards keys across 16,384 hash slots, so multi-key commands work only on keys in the same slot (force it with a hash tag such as `{user:7}:cart`).",
    "### Simplifications in this lesson",
    "The Go example models a sorted set with a map plus sorting (Redis uses a skip list plus a hash table, or a compact listpack for small sets) and models the AOF as a slice of commands with an explicit `Fsync`. A \"second\" is simulated by choosing when the fsync happens.",
  ),
  deepDive: md(
    "### Patterns as commands",
    fence(`# leaderboard
ZINCRBY board 25 ann                  # add points
ZREVRANGE board 0 9 WITHSCORES        # top 10
ZREVRANK board ann                    # ann's position (0 = first)

# sliding-window rate limit: at most 100 requests per 60 s per user
MULTI
ZREMRANGEBYSCORE rl:user:7 -inf 1767225540000   # drop entries older than now - 60 s
ZADD rl:user:7 1767225600000 1767225600000-8f3a  # member must be unique per request
ZCARD rl:user:7
PEXPIRE rl:user:7 60000
EXEC

# durable work queue with a consumer group
XGROUP CREATE jobs mailers $ MKSTREAM   # create the group first: $ = only entries added after this
XADD jobs * type email to 7
XREADGROUP GROUP mailers worker-1 COUNT 10 BLOCK 5000 STREAMS jobs >
XACK jobs mailers 1767225600000-0`, 'text'),
    "The rate-limit transaction above records the request before counting, so a rejected request still occupies a slot until it ages out; the exercise implements the stricter variant (count first, record only allowed requests), which in Redis needs a Lua script so the check and the add are atomic.",
    "### What \"durable\" means for each setting",
    fence(`setting                      survives process crash   survives power loss / kernel crash
no persistence               no                       no
RDB every 5 min              last snapshot            last snapshot (up to ~5 min lost)
AOF appendfsync no           yes (OS page cache)      whatever the OS had flushed
AOF appendfsync everysec     yes                      all but about the last second
AOF appendfsync always       yes                      yes (each write fsynced before reply)`, 'text'),
    "A Redis **process** crash keeps everything already written to the AOF file, because the data sits in the operating system's page cache; only losing the machine (power, kernel panic, a cloud VM disappearing) loses unsynced data. And none of these settings protects against failover to an asynchronous replica that never received the write.",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Redis as more than a cache',
        design: {
          nodes: [
            { id: 'client', kind: 'client', label: 'Players', x: 90, y: 300 },
            { id: 'lb', kind: 'load-balancer', label: 'Load balancer', x: 250, y: 300, replicas: 2 },
            { id: 'api', kind: 'go-service', label: 'Game API (Go)', x: 450, y: 300, replicas: 3, config: { limiter: 'sorted-set sliding window' } },
            { id: 'redis', kind: 'redis', label: 'Redis primary + replica', x: 700, y: 180, replicas: 2, config: { appendonly: 'yes', appendfsync: 'everysec', 'maxmemory-policy': 'noeviction' } },
            { id: 'worker', kind: 'worker', label: 'Score writer', x: 700, y: 420, replicas: 2, config: { group: 'XREADGROUP scores' } },
            { id: 'db', kind: 'postgres', label: 'PostgreSQL', x: 900, y: 420, replicas: 2, config: { role: 'source of truth for match results' } },
          ],
          edges: [
            { id: 'e1', from: 'client', to: 'lb', protocol: 'https' },
            { id: 'e2', from: 'lb', to: 'api', protocol: 'http' },
            { id: 'e3', from: 'api', to: 'redis', protocol: 'redis', label: 'ZINCRBY, ZREVRANGE, XADD' },
            { id: 'e4', from: 'redis', to: 'worker', protocol: 'redis', async: true, label: 'stream: scores' },
            { id: 'e5', from: 'worker', to: 'db', protocol: 'sql', label: 'INSERT match results' },
          ],
          flows: [
            {
              id: 'score', name: 'POST /matches/91/result',
              steps: [
                { edge: 'e1' },
                { edge: 'e2' },
                { edge: 'e3', note: 'Rate limit check on rl:user:7, then ZINCRBY board 25 ann and XADD scores * match 91 user 7 points 25 (in one MULTI/EXEC).' },
                { edge: 'e3', reverse: true, note: 'Acknowledged after the AOF write; fsynced within about a second (everysec).' },
                { edge: 'e2', reverse: true },
                { edge: 'e1', reverse: true },
                { edge: 'e4', note: 'A worker in consumer group "writers" reads the entry with XREADGROUP.' },
                { edge: 'e5', note: 'It inserts the result into PostgreSQL, then XACKs. A crash before XACK leaves the entry pending, so it is retried: the insert must be idempotent.' },
              ],
            },
            {
              id: 'top', name: 'GET /leaderboard',
              steps: [
                { edge: 'e1' },
                { edge: 'e2' },
                { edge: 'e3', note: 'ZREVRANGE board 0 9 WITHSCORES: O(log N + 10).' },
                { edge: 'e3', reverse: true },
                { edge: 'e2', reverse: true },
                { edge: 'e1', reverse: true },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "Here Redis holds state that is not just a copy: the live leaderboard and the stream of results. So it runs with the AOF on and `noeviction` (evicting a leaderboard would be data loss), while PostgreSQL remains the durable record that the leaderboard could be rebuilt from. Deciding which data may live **only** in Redis is the key design choice in this diagram.",
    ),
  },
  tradeoffs: md(
    "- **Redis structure vs SQL table.** A sorted set answers \"top 10\" and \"my rank\" in O(log N) with no index tuning, but offers no ad-hoc queries, no joins and no constraints. A PostgreSQL table with an index on `score` can do both, slower at very high write rates. Many systems keep the record in PostgreSQL and the ranking in Redis.\n- **Durability vs latency.** `appendfsync always` makes every write wait for the disk; `everysec` risks about a second on machine loss; RDB only risks minutes but restarts fastest. Pure caches turn persistence off entirely.\n- **Snapshots vs memory.** RDB and AOF rewrites fork the process; under heavy writes copy-on-write can need much more memory than the dataset, so leave headroom.\n- **Replication vs consistency.** Replicas add read capacity and fast failover but are asynchronous: failover can lose acknowledged writes, and replica reads can be stale. If losing an acknowledged write is unacceptable, the data belongs in a database with synchronous replication or consensus.\n- **Streams vs a broker.** Redis Streams give consumer groups and acknowledgements with no new infrastructure, but retention is bounded by memory; Kafka keeps a long, disk-based log with partitions for very high throughput.\n- **Memory cost.** Everything is in RAM. Compact encodings help small hashes and sets, but at hundreds of gigabytes the cost and the restart time of an in-memory store matter.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"slices"
	"strconv"
	"strings"
)

// ZSet models a Redis sorted set: unique members, each with a score,
// ordered by score and then by member (lexicographically) for ties.
type ZSet map[string]float64

func (z ZSet) ascending() []string {
	members := make([]string, 0, len(z))
	for m := range z {
		members = append(members, m)
	}
	slices.SortFunc(members, func(a, b string) int {
		if z[a] != z[b] {
			if z[a] < z[b] {
				return -1
			}
			return 1
		}
		return strings.Compare(a, b)
	})
	return members
}

// Server applies commands and appends each write to an append-only file (AOF).
type Server struct {
	zsets   map[string]ZSet
	aofBuf  []string // written to the OS, not yet fsynced
	aofDisk []string // fsynced: survives a power loss
}

func NewServer() *Server { return &Server{zsets: map[string]ZSet{}} }

func (s *Server) Exec(cmd string) string {
	f := strings.Fields(cmd)
	switch strings.ToUpper(f[0]) {
	case "ZINCRBY": // ZINCRBY key increment member
		inc, _ := strconv.ParseFloat(f[2], 64)
		if s.zsets[f[1]] == nil {
			s.zsets[f[1]] = ZSet{}
		}
		s.zsets[f[1]][f[3]] += inc
		s.aofBuf = append(s.aofBuf, cmd)
		return strconv.FormatFloat(s.zsets[f[1]][f[3]], 'f', -1, 64)
	case "ZREVRANGE": // ZREVRANGE key start stop (inclusive, highest score first)
		start, _ := strconv.Atoi(f[2])
		stop, _ := strconv.Atoi(f[3])
		desc := s.zsets[f[1]].ascending()
		slices.Reverse(desc)
		stop = min(stop, len(desc)-1)
		return strings.Join(desc[start:stop+1], " ")
	case "ZREVRANK": // 0-based rank, highest score = 0
		asc := s.zsets[f[1]].ascending()
		i := slices.Index(asc, f[2])
		return strconv.Itoa(len(asc) - 1 - i)
	}
	return "ERR unknown command"
}

// Fsync makes buffered AOF writes durable (appendfsync decides how often).
func (s *Server) Fsync() {
	s.aofDisk = append(s.aofDisk, s.aofBuf...)
	s.aofBuf = nil
}

// PowerLoss loses memory and every write not yet fsynced; restart replays the AOF.
// (If only the Redis process crashes, the OS still holds aofBuf and flushes it.)
func (s *Server) PowerLossAndRestart() *Server {
	r := NewServer()
	for _, cmd := range s.aofDisk {
		r.Exec(cmd)
	}
	r.Fsync() // replayed commands are already on disk
	return r
}

func main() {
	games := []string{"ann 50", "bob 30", "cy 80", "bob 40", "dee 70", "ann 25"}
	for _, policy := range []string{"always", "everysec", "no"} {
		s := NewServer()
		for i, g := range games {
			p := strings.Fields(g)
			s.Exec("ZINCRBY board " + p[1] + " " + p[0])
			switch {
			case policy == "always":
				s.Fsync() // fsync after every write
			case policy == "everysec" && i == 3:
				s.Fsync() // the once-per-second fsync happened after write 4
			} // "no": the kernel flushes when it likes; here it has not yet
		}
		if policy == "always" {
			fmt.Println("top3:", s.Exec("ZREVRANGE board 0 2"))
			fmt.Println("bob rank:", s.Exec("ZREVRANK board bob"))
		}
		r := s.PowerLossAndRestart()
		top := r.Exec("ZREVRANGE board 0 2")
		if top == "" {
			top = "(empty)"
		}
		fmt.Printf("%-8s recovered %d/%d writes, top3: %s\\n", policy, len(r.aofDisk), len(games), top)
	}
}`,
    expectedOutput: `top3: cy ann dee
bob rank: 3
always   recovered 6/6 writes, top3: cy ann dee
everysec recovered 4/6 writes, top3: cy bob ann
no       recovered 0/6 writes, top3: (empty)`,
  },
  walkthrough: [
    { lines: [10, 29], text: "A sorted set as a map from member to score. `ascending` sorts by score and breaks ties by member name, the order Redis documents for sorted sets. Redis keeps this order incrementally in a skip list instead of sorting on every read." },
    { lines: [31, 38], text: "The server keeps two copies of the AOF: `aofBuf` (written to the OS but not yet fsynced) and `aofDisk` (fsynced, survives losing the machine)." },
    { lines: [40, 64], text: "`ZINCRBY` updates the score and appends the command to the AOF buffer; reads (`ZREVRANGE`, `ZREVRANK`) are not logged. `ZREVRANGE` reverses the ascending order, so tied members come out in **reverse** lexicographic order: with bob and dee tied at 70, dee is listed first." },
    { lines: [66, 81], text: "`Fsync` moves buffered commands to disk. `PowerLossAndRestart` builds a new server from only the fsynced commands, exactly how Redis rebuilds its dataset by replaying the AOF at startup." },
    { lines: [83, 108], text: "The same six score updates under three policies. `always` fsyncs every write and recovers all six; `everysec` last fsynced after write 4, so the last two are lost and the leaderboard is rolled back; `no` never fsynced in this short run, so a power loss loses everything. Note that all six writes were acknowledged in every case." },
  ],
  failureExperiment: {
    spec: { kind: 'dist', props: { experiment: 'leader-follower' } },
    instructions: md(
      "Lose an acknowledged write, on purpose (a simulation of leader-follower replication, which is how Redis primaries and replicas work).",
      "1. With asynchronous replication, write `x = 1` to the leader and get the acknowledgement.\n2. Partition or crash the leader **before** the follower receives the write, then promote the follower. **Expect:** the new leader does not have `x = 1`, although the client was told it succeeded.\n3. Repeat, but have the client wait for the follower's acknowledgement before reporting success (the analogue of `WAIT 1 100`). **Expect:** this write survives the failover, but a write that timed out in `WAIT` is still in an unknown state, and a partitioned old leader can keep accepting writes from clients that still reach it.",
      "Then apply it to Redis: which of your keys would be wrong after this failover (a lost rate-limit entry: harmless; a lost balance update: not), and does that data need to live in PostgreSQL instead?",
    ),
  },
  production: md(
    "- **Decide cache or store per keyspace.** A pure cache: persistence off, `allkeys-lru`/`allkeys-lfu`. Data that must survive: AOF `everysec` (or `always`), `noeviction`, replicas, backups of RDB files, and alerts on memory, because with `noeviction` a full Redis rejects writes.\n- **Find slow and big commands.** `SLOWLOG GET` lists slow commands; `redis-cli --bigkeys` and `MEMORY USAGE key` find oversized keys. Ban `KEYS` in application code and page through large collections with `SCAN`, `HSCAN`, `ZSCAN` or bounded ranges.\n- **Memory headroom for forks.** Snapshotting and AOF rewrites fork; keep spare memory and watch `latest_fork_usec` and the copy-on-write sizes in `INFO`.\n- **Expire what grows.** Rate-limit sets, session hashes and per-user keys need TTLs; streams need trimming (`XADD ... MAXLEN ~ 100000` or `XTRIM`).\n- **Cluster key design.** Keys that must be used together in one command, transaction or script must hash to the same slot: use hash tags like `{user:7}:cart` and `{user:7}:wishlist`, and avoid one tag holding everything (a hot slot).\n- **Failover.** Sentinel or Redis Cluster promote a replica automatically; clients must reconnect and tolerate a short window of errors. Test it, and know that acknowledged writes can be lost.\n- **Licensing and forks.** Redis changed its license in 2024; Valkey, a Linux Foundation fork of Redis 7.2, and several managed services implement the same protocol. Check which one your platform runs before relying on version-specific features.",
  ),
  mistakes: [
    {
      title: 'Read-modify-write instead of an atomic command',
      wrong: `n, _ := rdb.Get(ctx, "views:42").Int()
rdb.Set(ctx, "views:42", n+1, 0) // two clients can both read 10 and write 11`,
      right: `rdb.Incr(ctx, "views:42") // one atomic command on the server`,
      explanation: "Each Redis command is atomic, but two commands from your program are not: another client can run between them, causing a lost update. Use the structure's own operation (`INCR`, `HINCRBY`, `ZINCRBY`, `SADD`), a `MULTI`/`EXEC` with `WATCH`, or a Lua script for multi-step logic.",
    },
    {
      title: 'Using KEYS in production code',
      wrong: `keys, _ := rdb.Keys(ctx, "session:*").Result() // scans every key, blocking the server`,
      right: `iter := rdb.Scan(ctx, 0, "session:*", 100).Iterator()
for iter.Next(ctx) {
	// process iter.Val() in small batches
}
if err := iter.Err(); err != nil { /* handle */ }`,
      explanation: "`KEYS` walks the whole keyspace in one command; on a large instance it blocks every other client for as long as that takes, because commands run one at a time. `SCAN` returns a cursor and a small batch per call, so other commands interleave.",
    },
    {
      title: 'Assuming AOF everysec means no data loss',
      explanation: "With `appendfsync everysec` a write is acknowledged once it is in the AOF buffer and written to the OS, and fsynced within about a second. Losing the machine in that window loses acknowledged writes. Failover to an asynchronous replica can lose more. If a write must never be lost after the client sees success, keep it in PostgreSQL (with its WAL and synchronous replication) and use Redis for derived or reconstructible state.",
    },
    {
      title: 'Non-unique members in a sorted-set rate limiter',
      wrong: `rdb.ZAdd(ctx, key, redis.Z{Score: float64(nowMs), Member: nowMs}) // member = timestamp`,
      right: `rdb.ZAdd(ctx, key, redis.Z{Score: float64(nowMs), Member: fmt.Sprintf("%d-%s", nowMs, requestID)})`,
      explanation: "Sorted-set members are unique. Two requests in the same millisecond with the same member collapse into one entry, so the limiter undercounts exactly when traffic is bursty. Score by time, but make the member unique per request.",
    },
  ],
  bestPractices: [
    "Model each feature as the data structure whose native commands answer its queries: counters as INCR, objects as hashes, rankings as sorted sets, queues as streams.",
    "Keep every command bounded: no KEYS, no unbounded ranges or HGETALL on huge keys; use SCAN and pagination, and UNLINK big keys.",
    "Use one atomic command, MULTI/EXEC with WATCH, or a Lua script for multi-step updates; never read-modify-write from the client.",
    "Choose persistence per use: none for pure caches; AOF everysec plus RDB backups for state you need, and remember replication is asynchronous.",
    "Put a TTL or a trim policy on everything that grows, and keep keys used together in the same Cluster hash slot with hash tags.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: "Redis runs with `appendfsync everysec`. The background fsync last completed at t = 4.0 s, and the machine loses power at t = 4.7 s. Every write below was acknowledged to its client. How many survive the restart?",
      code: `package main

import "fmt"

func main() {
	// An AOF with appendfsync everysec: the fsync thread last ran at t=4.0s.
	// Writes (time in seconds) acknowledged to clients before a power loss at t=4.7s:
	writes := []float64{3.1, 3.6, 3.9, 4.2, 4.5, 4.6}
	lastFsync := 4.0
	durable, lost := 0, 0
	for _, t := range writes {
		if t <= lastFsync {
			durable++
		} else {
			lost++
		}
	}
	fmt.Println("durable:", durable, "lost:", lost)
}`,
      answer: `durable: 3 lost: 3`,
      explanation: "Only writes fsynced before the power loss are on disk; the three after the last fsync were acknowledged but lived only in buffers. That is the \"about one second\" `everysec` can lose. A plain Redis **process** crash would lose none of them, because the OS page cache still holds the written AOF data.",
    },
    {
      kind: 'mcq',
      prompt: "You need \"top 10 players\" and \"what is my rank?\" for 5 million players, with scores changing constantly. Which Redis type fits best?",
      options: [
        "A hash of player to score, sorted in the application on each request",
        "A sorted set: ZINCRBY to update, ZREVRANGE 0 9 for the top 10, ZREVRANK for a rank",
        "A list, re-sorted with SORT after every update",
        "One string key per player, read with KEYS player:*",
      ],
      answer: 1,
      explanation: "A sorted set keeps members ordered by score, so updates, rank lookups and top-N reads are all O(log N) (plus the M returned members). The other options sort millions of entries per request, and `KEYS` blocks the server.",
    },
    {
      kind: 'mcq',
      prompt: "A client writes a key, then calls `WAIT 1 100` and gets 1 (one replica acknowledged). The primary then fails and Sentinel promotes a replica. What does Redis guarantee?",
      options: [
        "The write is guaranteed to be on the new primary: WAIT makes Redis strongly consistent",
        "Nothing: WAIT only delays the client and has no effect on replicas",
        "The acknowledged replica has the write, which makes loss much less likely, but Redis does not guarantee strong consistency: a different replica could be promoted",
        "The write is rolled back because the primary failed",
      ],
      answer: 2,
      explanation: "`WAIT` blocks until the given number of replicas acknowledge the client's earlier writes. The documentation states that this does not make Redis a strongly consistent store: failover may promote a replica that did not receive the write. It reduces the loss window; it is not consensus.",
    },
    {
      kind: 'findbug',
      prompt: "This handler adds 10 credits to a user's balance stored as a field in a Redis hash. Under concurrent requests some credits vanish. Which line is the bug?",
      code: `func addCredits(ctx context.Context, rdb *redis.Client, user string) error {
	key := "user:" + user
	bal, err := rdb.HGet(ctx, key, "credits").Int()
	if err != nil && !errors.Is(err, redis.Nil) {
		return err
	}
	return rdb.HSet(ctx, key, "credits", bal+10).Err()
}`,
      bugLines: [7],
      explanation: "Reading on line 3 and writing back on line 7 is a read-modify-write across two commands: two requests can read the same balance and both write `bal+10`, losing one increment. Replace both with a single atomic `rdb.HIncrBy(ctx, key, \"credits\", 10)`.",
    },
  ],
  exercises: [
    {
      id: 'b3-redis-zset-order',
      title: 'Sorted set ranks and ranges',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Implement `Rank` (like `ZRANK`) and `Range` (like `ZRANGE start stop`) for the sorted-set model in the starter. `Add` is done.",
        "- Order: ascending score; members with **equal scores in lexicographic order**.\n- `Rank` returns the 0-based position and `true`, or `false` if the member is absent.\n- `Range` is inclusive on both ends. Negative indexes count from the end (`-1` is the last member, `-2` the one before). Clamp out-of-range indexes; if the range is empty return an empty or nil slice.",
      ),
      starter: `package main

import "fmt"

// SortedSet models a Redis sorted set: each member appears once with a score.
// Order: ascending score; members with equal scores in lexicographic order.
type SortedSet struct {
	scores map[string]float64
}

// Add sets member's score (ZADD): inserts a new member or updates an existing one.
// It returns true if the member was new.
func (z *SortedSet) Add(member string, score float64) bool {
	if z.scores == nil {
		z.scores = map[string]float64{}
	}
	_, existed := z.scores[member]
	z.scores[member] = score
	return !existed
}

// Rank returns member's 0-based position in ascending order (ZRANK).
func (z *SortedSet) Rank(member string) (int, bool) {
	// TODO: order members by (score, member) and find member's position.
	return 0, false
}

// Range returns members from start to stop inclusive in ascending order (ZRANGE).
// Negative indexes count from the end (-1 is the last member). Out-of-range
// indexes are clamped; an empty range returns an empty (or nil) slice.
func (z *SortedSet) Range(start, stop int) []string {
	// TODO
	return nil
}

func main() {
	var z SortedSet
	z.Add("cy", 80)
	z.Add("ann", 75)
	z.Add("bob", 70)
	z.Add("dee", 70)
	z.Add("ann", 90) // update, not a duplicate
	fmt.Println(z.Range(0, -1))
	fmt.Println(z.Rank("dee"))
	fmt.Println(z.Range(-2, -1))
}`,
      solution: `package main

import (
	"fmt"
	"slices"
	"strings"
)

// SortedSet models a Redis sorted set: each member appears once with a score.
// Order: ascending score; members with equal scores in lexicographic order.
type SortedSet struct {
	scores map[string]float64
}

// Add sets member's score (ZADD): inserts a new member or updates an existing one.
// It returns true if the member was new.
func (z *SortedSet) Add(member string, score float64) bool {
	if z.scores == nil {
		z.scores = map[string]float64{}
	}
	_, existed := z.scores[member]
	z.scores[member] = score
	return !existed
}

func (z *SortedSet) ordered() []string {
	ms := make([]string, 0, len(z.scores))
	for m := range z.scores {
		ms = append(ms, m)
	}
	slices.SortFunc(ms, func(a, b string) int {
		sa, sb := z.scores[a], z.scores[b]
		switch {
		case sa < sb:
			return -1
		case sa > sb:
			return 1
		}
		return strings.Compare(a, b)
	})
	return ms
}

// Rank returns member's 0-based position in ascending order (ZRANK).
func (z *SortedSet) Rank(member string) (int, bool) {
	if _, ok := z.scores[member]; !ok {
		return 0, false
	}
	return slices.Index(z.ordered(), member), true
}

// Range returns members from start to stop inclusive in ascending order (ZRANGE).
// Negative indexes count from the end (-1 is the last member). Out-of-range
// indexes are clamped; an empty range returns an empty (or nil) slice.
func (z *SortedSet) Range(start, stop int) []string {
	ms := z.ordered()
	n := len(ms)
	if start < 0 {
		start = max(n+start, 0)
	}
	if stop < 0 {
		stop = n + stop
	}
	stop = min(stop, n-1)
	if start > stop {
		return nil
	}
	return ms[start : stop+1]
}

func main() {
	var z SortedSet
	z.Add("cy", 80)
	z.Add("ann", 75)
	z.Add("bob", 70)
	z.Add("dee", 70)
	z.Add("ann", 90) // update, not a duplicate
	fmt.Println(z.Range(0, -1))
	fmt.Println(z.Rank("dee"))
	fmt.Println(z.Range(-2, -1))
}`,
      hints: [
        "Write a helper that collects the members into a slice and sorts it with `slices.SortFunc`, comparing scores first and `strings.Compare` on ties.",
        "`Rank` is the index of the member in that slice (`slices.Index`).",
        "In `Range`, convert negative indexes with `n + i`, clamp `start` at 0 and `stop` at `n-1`, and return nil if `start > stop`.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"slices"
	"testing"
)

func TestSortedSet(t *testing.T) {
	var z SortedSet
	if !z.Add("cy", 80) || !z.Add("ann", 75) || !z.Add("bob", 70) || !z.Add("dee", 70) {
		t.Fatal("Add of a new member must return true")
	}
	if z.Add("ann", 90) {
		t.Fatal("Add of an existing member must return false (it updates the score)")
	}
	all := z.Range(0, -1)
	if want := []string{"bob", "dee", "cy", "ann"}; !slices.Equal(all, want) {
		t.Fatalf("Range(0, -1) = %v, want %v (ascending score, ties in lexicographic order)", all, want)
	}
	ranks := map[string]int{"bob": 0, "dee": 1, "cy": 2, "ann": 3}
	for m, want := range ranks {
		if got, ok := z.Rank(m); !ok || got != want {
			t.Errorf("Rank(%q) = %d, %v; want %d, true", m, got, ok, want)
		}
	}
	if _, ok := z.Rank("zed"); ok {
		t.Error("Rank of a missing member must return ok = false")
	}
	cases := []struct {
		start, stop int
		want        []string
	}{
		{0, 0, []string{"bob"}},
		{1, 2, []string{"dee", "cy"}},
		{-2, -1, []string{"cy", "ann"}},
		{2, 100, []string{"cy", "ann"}},
		{-100, 0, []string{"bob"}},
		{3, 1, nil},
		{10, 20, nil},
	}
	for _, c := range cases {
		got := z.Range(c.start, c.stop)
		if len(got) != len(c.want) || (len(got) > 0 && !slices.Equal(got, c.want)) {
			t.Errorf("Range(%d, %d) = %v, want %v", c.start, c.stop, got, c.want)
		}
	}
	var empty SortedSet
	if got := empty.Range(0, -1); len(got) != 0 {
		t.Errorf("Range on an empty set = %v, want empty", got)
	}
}` },
      expectedOutputDescription: "`TestSortedSet` passes: ties ordered by name, ranks correct, negative and out-of-range indexes handled like ZRANGE.",
    },
    {
      id: 'b3-redis-sliding-window',
      title: 'Sliding-window rate limiter',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "Implement `Allow(key, now)` for a sliding-window log limiter, the in-memory equivalent of the sorted-set recipe (`ZREMRANGEBYSCORE`, `ZCARD`, `ZADD`).",
        "- A request is allowed if fewer than `Limit` **allowed** requests for that key happened in the window `(now − Window, now]`: an entry exactly `Window` old has left the window.\n- Allowed requests are recorded; **rejected requests are not** (otherwise a client that keeps retrying would never get through).\n- Keys are independent. Times arrive in non-decreasing order per key, so the log stays sorted and old entries are at the front.",
      ),
      starter: `package main

import (
	"fmt"
	"time"
)

// Limiter is a sliding-window log rate limiter, the way it is often built on a
// Redis sorted set: one set per key, scored by request time.
//   ZREMRANGEBYSCORE key -inf (now - window)   drop old entries
//   ZCARD key                                  count the rest
//   ZADD key now <unique member>               record this request if allowed
type Limiter struct {
	Window time.Duration
	Limit  int
	log    map[string][]time.Time // per key, ascending request times
}

// Allow reports whether a request for key at time now is allowed: it is allowed
// if fewer than Limit allowed requests happened in the window (now-Window, now].
// Allowed requests are recorded; rejected ones are not.
func (l *Limiter) Allow(key string, now time.Time) bool {
	// TODO: drop this key's entries at or before now-Window, then allow and
	// record now only if fewer than Limit entries remain.
	return true
}

func main() {
	l := &Limiter{Window: time.Minute, Limit: 3}
	t0 := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	for _, sec := range []int{0, 10, 20, 30, 60, 61} {
		fmt.Println(sec, l.Allow("user:7", t0.Add(time.Duration(sec)*time.Second)))
	}
}`,
      solution: `package main

import (
	"fmt"
	"time"
)

// Limiter is a sliding-window log rate limiter, the way it is often built on a
// Redis sorted set: one set per key, scored by request time.
//   ZREMRANGEBYSCORE key -inf (now - window)   drop old entries
//   ZCARD key                                  count the rest
//   ZADD key now <unique member>               record this request if allowed
type Limiter struct {
	Window time.Duration
	Limit  int
	log    map[string][]time.Time // per key, ascending request times
}

// Allow reports whether a request for key at time now is allowed: it is allowed
// if fewer than Limit allowed requests happened in the window (now-Window, now].
// Allowed requests are recorded; rejected ones are not.
func (l *Limiter) Allow(key string, now time.Time) bool {
	if l.log == nil {
		l.log = map[string][]time.Time{}
	}
	cutoff := now.Add(-l.Window)
	times := l.log[key]
	i := 0
	for i < len(times) && !times[i].After(cutoff) {
		i++ // ZREMRANGEBYSCORE: drop entries at or before the cutoff
	}
	times = times[i:]
	if len(times) >= l.Limit { // ZCARD
		l.log[key] = times
		return false
	}
	l.log[key] = append(times, now) // ZADD
	return true
}

func main() {
	l := &Limiter{Window: time.Minute, Limit: 3}
	t0 := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	for _, sec := range []int{0, 10, 20, 30, 60, 61} {
		fmt.Println(sec, l.Allow("user:7", t0.Add(time.Duration(sec)*time.Second)))
	}
}`,
      hints: [
        "Compute `cutoff := now.Add(-l.Window)` and skip entries with `!t.After(cutoff)` (that is, t <= cutoff) from the front of the key's slice.",
        "If the remaining count is already `>= l.Limit`, save the trimmed slice and return false.",
        "Otherwise append `now`, save it back into the map (create the map if nil) and return true.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"testing"
	"time"
)

func TestSlidingWindow(t *testing.T) {
	l := &Limiter{Window: time.Minute, Limit: 3}
	t0 := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	at := func(sec int) time.Time { return t0.Add(time.Duration(sec) * time.Second) }
	steps := []struct {
		key  string
		sec  int
		want bool
	}{
		{"a", 0, true}, {"a", 10, true}, {"a", 20, true},
		{"a", 30, false}, // 3 requests in (−30s, 30s]
		{"b", 30, true},  // keys are independent
		{"a", 59, false},
		{"a", 60, true},  // the request at 0 is now exactly one window old: dropped
		{"a", 61, false}, // 10, 20, 60 are still inside (1s, 61s]
		{"a", 70, true},  // 10 has left the window
		{"a", 200, true}, // everything old is gone
		{"a", 201, true},
		{"a", 202, true},
		{"a", 203, false},
	}
	for i, s := range steps {
		if got := l.Allow(s.key, at(s.sec)); got != s.want {
			t.Fatalf("step %d: Allow(%q, t=%ds) = %v, want %v", i, s.key, s.sec, got, s.want)
		}
	}
	// rejected requests must not count: hammering while limited must not extend the block
	l2 := &Limiter{Window: 10 * time.Second, Limit: 1}
	if !l2.Allow("k", at(0)) {
		t.Fatal("first request must be allowed")
	}
	for s := 1; s < 10; s++ {
		if l2.Allow("k", at(s)) {
			t.Fatalf("request at %ds allowed; limit is 1 per 10s", s)
		}
	}
	if !l2.Allow("k", at(10)) {
		t.Fatal("request at 10s must be allowed: rejected requests are not recorded")
	}
}` },
      expectedOutputDescription: "`TestSlidingWindow` passes, including the window boundary and the rule that rejected requests are not recorded.",
    },
  ],
  realWorld: md(
    "- **Redis's documentation** describes sorted sets as the standard leaderboard structure ([sorted sets](https://redis.io/docs/latest/develop/data-types/sorted-sets/)) and streams with consumer groups as a log with per-group acknowledgement ([streams](https://redis.io/docs/latest/develop/data-types/streams/)).\n- The [persistence guide](https://redis.io/docs/latest/operate/oss_and_stack/management/persistence/) recommends using both RDB and AOF when you want a degree of data safety comparable to PostgreSQL, and states that with the default `everysec` policy you can lose about one second of writes.\n- The [`WAIT` command reference](https://redis.io/docs/latest/commands/wait/) is explicit that synchronous acknowledgement from replicas does not make Redis strongly consistent across failovers.\n- **Valkey** ([valkey.io](https://valkey.io/)) is a Linux Foundation fork of Redis started in 2024 after Redis's license change; it speaks the same protocol, and several cloud providers offer it as a managed service.",
  ),
  goConnection: {
    lessons: ['l5-redis', 'l2-maps', 'l2-slices-package', 'l3-time-basics', 'l4-mutex', 'l5-rate-limiting'],
    note: md(
      "The exercises are plain Go data structures: a map plus `slices.SortFunc` with a two-level comparison (`l2-maps`, `l2-slices-package`), and a per-key slice of `time.Time` with an injected `now` (`l3-time-basics`) so tests control time. Add a `sync.Mutex` (`l4-mutex`) and you have an in-process limiter like the middleware in `l5-rate-limiting`.",
      "With go-redis (`l5-redis`) the same ideas map onto commands: `rdb.ZIncrBy`, `rdb.ZRevRangeWithScores`, `rdb.ZRevRank`, `rdb.XAdd`, `rdb.XReadGroup`, `rdb.XAck`. Group multi-step updates in `rdb.TxPipelined` (MULTI/EXEC) or a `redis.NewScript(...)` Lua script, and remember that each call is a network round trip unless pipelined.",
    ),
  },
  summary: [
    "Redis is a data structure server: pick the type (hash, list, set, sorted set, stream, bitmap, HyperLogLog) whose commands answer your query directly.",
    "Commands run one at a time on a main thread: each is atomic, and any slow or unbounded command blocks every client.",
    "RDB snapshots lose writes since the last snapshot; AOF everysec loses about a second on machine loss; always fsyncs each write; a pure cache can use neither.",
    "Replication is asynchronous: failover can lose acknowledged writes, and WAIT narrows but does not close that window.",
    "Keep data that must never be lost in PostgreSQL and use Redis for derived, reconstructible or loss-tolerant state, with TTLs or trimming on everything that grows.",
  ],
  furtherReading: [
    { title: 'Redis: Data types overview', url: 'https://redis.io/docs/latest/develop/data-types/', kind: 'official' },
    { title: 'Redis: Sorted sets', url: 'https://redis.io/docs/latest/develop/data-types/sorted-sets/', kind: 'official' },
    { title: 'Redis: Streams', url: 'https://redis.io/docs/latest/develop/data-types/streams/', kind: 'official' },
    { title: 'Redis: Persistence (RDB and AOF)', url: 'https://redis.io/docs/latest/operate/oss_and_stack/management/persistence/', kind: 'official' },
    { title: 'Redis: Replication', url: 'https://redis.io/docs/latest/operate/oss_and_stack/management/replication/', kind: 'official' },
    { title: 'Redis: Transactions (MULTI, EXEC, WATCH)', url: 'https://redis.io/docs/latest/develop/interact/transactions/', kind: 'official' },
    { title: 'Redis: WAIT command', url: 'https://redis.io/docs/latest/commands/wait/', kind: 'official' },
    { title: 'Redis Cluster specification (hash slots, hash tags)', url: 'https://redis.io/docs/latest/operate/oss_and_stack/reference/cluster-spec/', kind: 'spec' },
  ],
  thinking: {
    model: 'Redis is one fast worker with a shelf of specialised containers. Pick the container whose built-in operation already answers your question, so each feature is one atomic command; and remember the worker serves one customer at a time, so a slow command stalls everyone.',
    questions: [
      'Which data type turns this feature into one or two commands (sorted set for rankings, stream for logs, HyperLogLog for counts)?',
      'Is this read-modify-write, and could an atomic command or a Lua script do it in one step?',
      'Is any command here unbounded in time (`KEYS`, a huge `SMEMBERS`, deleting a giant key)?',
      'How much acknowledged data can I lose on a crash or failover, and is that acceptable for this data?',
      'What grows forever unless I trim or expire it?',
    ],
    approach: [
      'Write the feature as the queries it needs, then find the data type whose commands match them.',
      'Make each update a single atomic command, a `MULTI` block, or a script.',
      'Check the complexity of every command on the largest expected key, and use `SCAN`-style iteration instead of full listings.',
      'Choose persistence (none, RDB, AOF everysec, AOF always) from the loss tolerance, and remember failover can still lose writes.',
      'Add TTLs, `XTRIM` or caps to every structure that grows.',
    ],
    rulesOfThumb: [
      'Never run `KEYS` in production code; use `SCAN`.',
      'Keep data that must never be lost in a database; Redis holds derived, rebuildable or loss-tolerant state.',
      'AOF everysec can lose about a second of writes, and asynchronous replication can lose more on failover.',
      'Sorted-set members must be unique; add a unique suffix when recording events with the same timestamp.',
    ],
    misconceptions: [
      { myth: '`WAIT` makes Redis writes strongly consistent.', reality: 'It only waits for replicas to acknowledge; a failover can still lose those writes, and it does not make Redis a consensus system.' },
    ],
    models: ['run-it-in-your-head', 'name-the-tradeoff', 'what-if-it-fails'],
  },
}
