import type { Lesson } from '../../../../types/content.ts'
import { fence, md } from './md.ts'

export const lesson: Lesson = {
  id: 'b3-db-replication-sharding',
  moduleId: 'b3-m6-scaling-databases',
  title: 'Replication and sharding',
  minutes: 40,
  objectives: [
    'Distinguish replication (copies of all data) from sharding (splitting data) and what each scales',
    'Explain PostgreSQL streaming replication, hot standbys, and the synchronous_commit levels',
    'Handle replication lag in an application: read-your-writes routing and lag monitoring',
    'Compare range, hash-mod-N, consistent-hash and directory sharding, including resharding cost',
    'Implement a consistent-hash ring with virtual nodes and a lag-aware read router in Go',
  ],
  skills: ['databases', 'distributed', 'scalability'],
  glossary: ['sd-read-replica', 'sd-replication-lag', 'sd-sharding', 'sd-partition-key', 'sd-consistent-hashing', 'sd-virtual-node', 'sd-table-partitioning', 'sd-failover', 'sd-hot-key', 'sd-rebalancing', 'sd-leader-follower'],
  intro: md(
    "One database server eventually runs out of something: CPU for queries, disk I/O for writes, memory for the working set, or simply disk space. There are two different ways to add machines, and they solve different problems.",
    "**Replication** keeps a full copy of the data on several servers. It adds **read capacity** (send queries to replicas) and **availability** (promote a replica if the primary dies), but every write still goes through one primary, so it does not add write capacity.",
    "**Sharding** (horizontal partitioning) splits the data: each server owns a subset of the rows, chosen by a **shard key**. It adds write capacity and storage, but queries that span shards get harder, cross-shard transactions mostly disappear, and moving data between shards (resharding) is a project. Real systems usually do both: each shard is itself a primary with replicas.",
  ),
  analogy: md(
    "Replication is photocopying the whole phone book for every branch office: anyone can look up a number locally, but a change must be made at head office and then mailed out, so branches are briefly out of date.",
    "Sharding is splitting the phone book into volumes A–F, G–M, N–Z, each kept by a different office. Each office handles only its share of changes. Looking up one name is easy if you know which volume; \"everyone on Elm Street\" means asking every office; and when G–M grows too big, splitting it means re-filing pages while people keep calling.",
  ),
  visual: {
    spec: { kind: 'dblab', props: { scenario: 'replication' } },
    caption: md(
      "Write to the primary and watch WAL records stream to two replicas. Increase the replica delay, write, then immediately read from a replica: you get the old value (replication lag). Switch the commit mode to synchronous and see the commit wait for a replica's acknowledgement. Then crash the primary under async replication and promote a replica: writes it had not received are gone. **Simulation** modelled on PostgreSQL streaming replication.",
    ),
  },
  moreVisuals: [
    {
      spec: { kind: 'dblab', props: { scenario: 'sharding' } },
      caption: md(
        "Distribute rows across shards by range and by hash of the shard key. Run a query on the shard key (one shard answers) and one without it (every shard is asked). Add a shard and count how many rows must move under each scheme. Simulation.",
      ),
    },
    {
      spec: { kind: 'concept', props: { concept: 'consistent-hashing' } },
      caption: md(
        "The hash ring on its own: add and remove nodes, change the number of virtual nodes, and watch which key ranges move. Only keys in the arcs taken over by the new node change owner.",
      ),
    },
  ],
  internals: md(
    "### PostgreSQL replication (documented behavior)",
    "- **Streaming replication** ships the **write-ahead log** (WAL) from the primary to standbys, which replay it. A standby is a byte-for-byte physical copy of the whole cluster. With **hot standby** it accepts read-only queries while replaying.\n- Replication is **asynchronous by default**: the primary commits without waiting, so a standby lags by some amount, and if the primary dies, recently committed transactions may never have reached the standby.\n- **Synchronous replication** is enabled with `synchronous_standby_names` (e.g. `FIRST 1 (s1, s2)` or quorum-style `ANY 1 (s1, s2)`). Then `synchronous_commit` decides how long a commit waits: `remote_write` (standby received and wrote to the OS), `on` (standby flushed to durable storage: default), or `remote_apply` (standby replayed it, so it is visible to queries there). `local` and `off` don't wait for standbys at all, and `off` doesn't even wait for the local flush. It can be set per transaction.\n- Reads on a hot standby can be cancelled when replay needs to remove rows they still see (*recovery conflicts*), governed by `max_standby_streaming_delay` and `hot_standby_feedback`.\n- **Failover is not built in.** The docs state PostgreSQL does not provide the software to detect a primary failure and promote a standby; external tools do that, and must make sure the old primary cannot come back thinking it is still primary (*STONITH*), or you get split brain.\n- **Read-your-writes on a standby:** PostgreSQL 19 documents a recipe: after committing, read `pg_current_wal_insert_lsn()` on the primary, then run `WAIT FOR LSN '...'` on the standby before reading.\n- **Logical replication** (publications/subscriptions) ships row changes instead of WAL bytes: it can replicate selected tables, across major versions, into a writable database.\n- **Declarative partitioning** (`PARTITION BY RANGE | LIST | HASH`) splits one table into partitions **inside one server**. It helps maintenance and pruning, but it is not sharding; core PostgreSQL has no built-in multi-server sharding.",
    "### Sharding (general theory)",
    "- **Range sharding**: shard by key ranges (A–F, G–M...). Range scans stay on one shard and splitting a hot range is natural, but monotonic keys (timestamps, sequential ids) send all new writes to the last shard.\n- **Hash mod N**: `shard = hash(key) % N`. Even spread, but changing N reassigns most keys: going from N to N+1 moves about N/(N+1) of them.\n- **Consistent hashing**: shards own arcs of a hash ring; adding a shard moves only about 1/(N+1) of the keys, the ones in arcs it takes over. **Virtual nodes** (many points per shard) even out the arcs.\n- **Directory / logical shards**: map key to one of many fixed *logical* shards (by hash), and keep a small table mapping logical shards to physical servers. Resharding moves whole logical shards and updates the directory. This is what many production systems do.\n- The **shard key** is the most important decision: it decides which queries are single-shard, which transactions stay local, and where hot spots form.",
    "### Simplifications in the Go example",
    "The example only computes ownership; it moves no data. Real resharding copies data while serving traffic (backfill + change capture + cut-over), and the router must know which keys are mid-move.",
  ),
  deepDive: md(
    "### Measuring lag",
    "On the primary, `pg_stat_replication` has one row per standby with `sent_lsn`, `write_lsn`, `flush_lsn`, `replay_lsn` and the time-based `write_lag`, `flush_lag`, `replay_lag`. Bytes behind:",
    fence(`SELECT application_name,
       pg_wal_lsn_diff(pg_current_wal_lsn(), replay_lsn) AS replay_bytes_behind,
       replay_lag
FROM pg_stat_replication;`, 'sql'),
    "On a standby, `pg_last_wal_replay_lsn()` and `now() - pg_last_xact_replay_timestamp()` (the latter overstates lag when the primary is idle).",
    "### Why 480?",
    "Notion's sharding post explains choosing 480 logical shards because 480 divides evenly by many numbers of physical hosts (they started with 32 hosts of 15 shards each), so hosts can be added while keeping shards evenly spread. Logical shards decouple *how data is split* from *how many machines* hold it.",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Sharded PostgreSQL behind a Go router, each shard replicated',
        design: {
          nodes: [
            { id: 'client', kind: 'client', label: 'Clients', x: 80, y: 300 },
            { id: 'lb', kind: 'load-balancer', label: 'Load balancer', x: 230, y: 300, replicas: 2 },
            { id: 'api', kind: 'go-service', label: 'API (Go)', x: 400, y: 300, replicas: 4 },
            { id: 'router', kind: 'go-service', label: 'Shard router (Go)', x: 580, y: 300, replicas: 3, config: { map: 'logical shard -> host', logicalShards: 480 } },
            { id: 'dir', kind: 'redis', label: 'Shard map (cached)', x: 580, y: 110, replicas: 2, config: { sourceOfTruth: 'config DB' } },
            { id: 's1', kind: 'postgres', label: 'Shard 1 (primary + replica)', x: 830, y: 140, replicas: 2, config: { owns: 'logical 0-159' } },
            { id: 's2', kind: 'postgres', label: 'Shard 2 (primary + replica)', x: 830, y: 300, replicas: 2, config: { owns: 'logical 160-319' } },
            { id: 's3', kind: 'postgres', label: 'Shard 3 (primary + replica)', x: 830, y: 460, replicas: 2, config: { owns: 'logical 320-479' } },
            { id: 'mon', kind: 'monitoring', label: 'Monitoring', x: 400, y: 500 },
          ],
          edges: [
            { id: 'e1', from: 'client', to: 'lb', protocol: 'https' },
            { id: 'e2', from: 'lb', to: 'api', protocol: 'http' },
            { id: 'e3', from: 'api', to: 'router', protocol: 'grpc' },
            { id: 'e4', from: 'router', to: 'dir', protocol: 'redis', label: 'shard map' },
            { id: 'e5', from: 'router', to: 's1', protocol: 'sql' },
            { id: 'e6', from: 'router', to: 's2', protocol: 'sql' },
            { id: 'e7', from: 'router', to: 's3', protocol: 'sql' },
            { id: 'e8', from: 'router', to: 'mon', protocol: 'otlp', async: true, label: 'per-shard latency, lag' },
          ],
          flows: [
            {
              id: 'f1', name: 'GET /workspaces/w-91/pages (single-shard)',
              steps: [
                { edge: 'e1' }, { edge: 'e2' },
                { edge: 'e3', note: 'The API passes the shard key (workspace id) with the query.' },
                { edge: 'e4', note: 'hash(w-91) % 480 = logical shard 201; the cached map says shard 2 owns it.' },
                { edge: 'e4', reverse: true },
                { edge: 'e6', note: 'Only shard 2 is queried; reads may go to its replica if the session has no recent writes.' },
                { edge: 'e6', reverse: true },
                { edge: 'e3', reverse: true }, { edge: 'e2', reverse: true }, { edge: 'e1', reverse: true },
              ],
            },
            {
              id: 'f2', name: 'Admin report across all workspaces (scatter-gather)',
              steps: [
                { edge: 'e3', note: 'No shard key: the router must fan out.' },
                { edge: 'e5' }, { edge: 'e6' }, { edge: 'e7' },
                { edge: 'e5', reverse: true }, { edge: 'e6', reverse: true }, { edge: 'e7', reverse: true, note: 'The slowest shard sets the latency; one failed shard fails (or degrades) the whole query.' },
                { edge: 'e3', reverse: true, note: 'The router merges and sorts results.' },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "A common shape: the application talks to a routing layer that maps shard key → logical shard → physical host. Each physical shard is a normal PostgreSQL primary with a replica for failover and reads. Queries that carry the shard key touch one shard; others fan out to all. Figma's database team describes a Go service in this role (see real-world examples).",
    ),
  },
  tradeoffs: md(
    "- **Async vs sync replication.** Async: lowest commit latency, primary unaffected by slow standbys, but a failover can lose the last commits (RPO > 0) and replicas serve stale reads. Sync (`on`/`remote_apply`): no acknowledged commit is lost if the synchronous standby survives, but every commit pays a network round trip, and if the synchronous standby is down, commits **wait** until it returns or the configuration changes. `ANY 1 (s1, s2)` reduces that risk. Many teams use sync within a region and async across regions.\n- **Reading from replicas.** Cheap read scale, but you must design for staleness: route a session to the primary (or a caught-up replica) right after it writes; never use replicas for read-then-write decisions.\n- **When to shard.** Not first. Indexes, query fixes, caching, read replicas, vertical scaling and moving tables to separate databases (vertical partitioning) are all simpler. Shard when a single primary cannot take the write load or the data no longer fits operationally (vacuum, backups, restores take too long).\n- **Shard key choice.** Tenant/workspace id keeps a tenant's data and transactions local but makes huge tenants hot; user id spreads load but makes cross-user features scatter-gather; time-based keys make range queries cheap but concentrate writes.\n- **Range vs hash vs directory.** Range: efficient scans, hot-spot risk. Hash: even load, no range scans, painful N changes unless consistent or directory-based. Directory: most flexible, but the directory is one more critical, cached, consistent component.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"crypto/sha256"
	"encoding/binary"
	"fmt"
	"slices"
	"sort"
)

// hash maps a string to a well-mixed 32-bit position (first 4 bytes of SHA-256).
func hash(s string) uint32 {
	sum := sha256.Sum256([]byte(s))
	return binary.BigEndian.Uint32(sum[:4])
}

// ModRouter: shard = hash(key) % N. Simple, but N is baked into every placement.
type ModRouter struct{ shards []string }

func (r ModRouter) Owner(key string) string {
	return r.shards[hash(key)%uint32(len(r.shards))]
}

// Ring: consistent hashing with virtual nodes. Each shard owns many points
// on a 32-bit ring; a key belongs to the first point clockwise from its hash.
type Ring struct {
	points []uint32
	owner  map[uint32]string
}

func NewRing(shards []string, vnodes int) *Ring {
	r := &Ring{owner: map[uint32]string{}}
	for _, s := range shards {
		for v := range vnodes {
			p := hash(fmt.Sprintf("%s#%d", s, v))
			r.points = append(r.points, p)
			r.owner[p] = s
		}
	}
	slices.Sort(r.points)
	return r
}

func (r *Ring) Owner(key string) string {
	h := hash(key)
	i := sort.Search(len(r.points), func(i int) bool { return r.points[i] >= h })
	if i == len(r.points) {
		i = 0 // wrap around
	}
	return r.owner[r.points[i]]
}

type router interface{ Owner(string) string }

func main() {
	keys := make([]string, 10_000)
	for i := range keys {
		keys[i] = fmt.Sprintf("user:%d", i)
	}
	three := []string{"db-a", "db-b", "db-c"}
	four := append(slices.Clone(three), "db-d")

	compare := func(name string, before, after router) {
		moved := 0
		count := map[string]int{}
		for _, k := range keys {
			if before.Owner(k) != after.Owner(k) {
				moved++
			}
			count[after.Owner(k)]++
		}
		fmt.Printf("%-18s moved %5d of %d keys (%.0f%%); after: %v\\n",
			name, moved, len(keys), 100*float64(moved)/float64(len(keys)), count)
	}
	compare("hash mod N:", ModRouter{three}, ModRouter{four})
	compare("ring, 1 vnode:", NewRing(three, 1), NewRing(four, 1))
	compare("ring, 200 vnodes:", NewRing(three, 200), NewRing(four, 200))
}`,
    expectedOutput: `hash mod N:        moved  7472 of 10000 keys (75%); after: map[db-a:2558 db-b:2540 db-c:2426 db-d:2476]
ring, 1 vnode:     moved  1104 of 10000 keys (11%); after: map[db-a:5329 db-b:2491 db-c:1076 db-d:1104]
ring, 200 vnodes:  moved  2436 of 10000 keys (24%); after: map[db-a:2477 db-b:2394 db-c:2693 db-d:2436]`,
  },
  walkthrough: [
    { lines: [11, 15], text: "Keys and shard points need a well-mixed position. The first 4 bytes of SHA-256 are deterministic and evenly spread; production systems use faster non-cryptographic hashes (Murmur, xxHash), but any good mixing works for the idea." },
    { lines: [17, 22], text: "`ModRouter` is the obvious approach: hash, then modulo the number of shards. Every placement depends on N." },
    { lines: [24, 42], text: "`NewRing` puts `vnodes` points per shard on a 2^32 ring (hashing `db-a#0`, `db-a#1`, ...), then sorts the points. `owner` remembers which shard each point belongs to." },
    { lines: [44, 51], text: "`Owner` hashes the key and binary-searches for the first point clockwise (`>=` the hash). Past the last point it wraps to the first: forgetting that wrap is a classic index-out-of-range bug." },
    { lines: [53, 61], text: "Both routers satisfy a one-method interface, so the comparison code works with either. 10,000 keys, going from three shards to four." },
    { lines: [63, 77], text: "For each scheme count how many keys changed owner and how they are spread afterwards. Mod-N moved about 75% of keys (theory: 3/4). A ring with one point per shard moved only 11%, but the spread is badly skewed (one shard owns over half). With 200 virtual nodes, about 24% moved (theory: 1/4, all of it to the new shard) and the spread is close to even." },
  ],
  failureExperiment: {
    spec: { kind: 'dblab', props: { scenario: 'replication' } },
    instructions: md(
      "Lose data with async replication, then prevent it.",
      "1. Configure one primary and one replica with **asynchronous** commit and a replication delay of a few seconds.\n2. Write `x = 1`, wait for it to replicate, then write `x = 2` and immediately **crash the primary**.\n3. Promote the replica and read `x`. **Expect:** `x = 1`. The client was told `x = 2` committed, but that WAL never left the primary: an acknowledged write is lost.\n4. Repeat with **synchronous** commit (`on`). **Expect:** the second write's commit takes longer (it waits for the replica's flush), and after the crash and promotion `x = 2`.\n5. Now crash the **replica** under synchronous commit and write again. **Expect:** the write hangs: availability traded for durability. What would `ANY 1` with two replicas change?\n6. With async replication healthy but lagging, write then immediately read from the replica. **Expect:** the old value. Fix by routing that session's next read to the primary.",
    ),
  },
  production: md(
    "- **Monitor lag in bytes and time** (`pg_stat_replication.replay_lag`, `pg_wal_lsn_diff`) and alert on it; route reads away from replicas that exceed your staleness budget.\n- **Read-your-writes from Go:** after a write, remember the commit LSN (or just a timestamp) in the session or request context and send that user's reads to the primary for a short window, or to a replica whose `pg_last_wal_replay_lsn()` has passed it (PostgreSQL 19 adds `WAIT FOR LSN` for this). Use separate `*sql.DB` pools for primary and replicas so their limits are independent.\n- **Replication slots** stop the primary from removing WAL a standby still needs, but an abandoned slot makes WAL pile up until the disk fills. Monitor `pg_replication_slots` and set `max_slot_wal_keep_size`.\n- **Failover tooling** must fence the old primary, repoint clients (DNS, proxy, or a virtual IP), and you should rehearse it. Know your RPO (async: possibly seconds of writes) and RTO.\n- **Sharded systems need per-shard everything:** dashboards, backups, migrations rolled out shard by shard, and a tested resharding procedure. Keep the shard map versioned and cached with a clear invalidation path.\n- **Hot shards:** watch per-shard load; one big tenant can saturate a shard. Options: move the tenant to its own shard, split its logical shard, or add caching for its hot keys.",
  ),
  mistakes: [
    {
      title: 'Forgetting the wrap-around on the ring',
      wrong: `i := sort.Search(len(r.points), func(i int) bool { return r.points[i] >= h })
return r.owner[r.points[i]]`,
      right: `i := sort.Search(len(r.points), func(i int) bool { return r.points[i] >= h })
if i == len(r.points) {
	i = 0 // past the last point: wrap to the first
}
return r.owner[r.points[i]]`,
      explanation: md(
        "Any key hashing beyond the last point gets `i == len(points)`, and the lookup panics:",
        fence(`panic: runtime error: index out of range [600] with length 600`, 'text'),
        "It only happens for keys in the final arc, so it can pass small tests and fail in production.",
      ),
    },
    {
      title: 'Reading your own write from a lagging replica',
      wrong: `primary.ExecContext(ctx, "UPDATE profiles SET name = $1 WHERE id = $2", name, id)
row := replica.QueryRowContext(ctx, "SELECT name FROM profiles WHERE id = $1", id) // may be stale`,
      right: `primary.ExecContext(ctx, "UPDATE profiles SET name = $1 WHERE id = $2", name, id)
markRecentWrite(ctx, userID) // e.g. for a few seconds, or until a replica passes the LSN
row := pickDB(ctx, userID).QueryRowContext(ctx, "SELECT name FROM profiles WHERE id = $1", id)`,
      explanation: "With async replication the replica may not have replayed the update yet, so the user sees their old name right after saving and assumes the save failed. Route reads for that session to the primary (or a caught-up replica) after a write.",
    },
    {
      title: 'Sharding with hash(key) % N and planning to \"just add a shard\"',
      wrong: `shard := shards[hash(key)%uint32(len(shards))] // len(shards) will change`,
      right: `logical := hash(key) % 480       // fixed forever
shard := shardMap.Host(logical)  // directory: move logical shards between hosts`,
      explanation: "Adding one shard to three reassigns about 75% of keys, which means migrating most of your data. Fix the number of buckets up front (logical shards or a consistent-hash ring) so growth moves only a fraction of the data.",
    },
    {
      title: 'Choosing a shard key that does not match the queries',
      explanation: "If most requests are \"all orders for customer X\" but you shard orders by order id, every such request becomes a scatter-gather across all shards, and a transaction touching a customer's orders becomes a distributed transaction. Pick the key that the dominant queries and transactions filter on (often tenant or customer), then handle the cross-shard minority with fan-out, denormalised read models or an analytics store.",
    },
  ],
  bestPractices: [
    "Scale reads with replicas and writes with sharding, and exhaust simpler options (indexes, caching, vertical partitioning) before sharding.",
    "Decide the replication mode per durability need: synchronous (with ANY/quorum) for data you cannot lose, async for latency-sensitive or cross-region copies.",
    "Design every read path for replica lag: read-your-writes routing, staleness budgets, and lag alerts.",
    "Use many fixed logical shards mapped to fewer physical hosts so resharding moves whole buckets.",
    "Choose the shard key from your dominant queries and transactions, and test with realistic skew (big tenants).",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: "Your PostgreSQL primary is CPU-bound on **writes**. Which change adds write capacity?",
      options: [
        'Add two streaming replicas',
        'Switch synchronous_commit to remote_apply',
        'Shard the busiest tables across several primaries',
        'Enable hot_standby_feedback',
      ],
      answer: 2,
      explanation: "Every replica replays every write, so replicas add read capacity and availability but not write capacity. Sharding splits the writes across independent primaries.",
    },
    {
      kind: 'predict',
      prompt: "Twelve keys (0–11) are placed with `key % N`. How many change shards when N goes from 3 to 4?",
      code: `package main

import "fmt"

func main() {
	moved := 0
	for key := range 12 {
		if key%3 != key%4 { // shard before (3 shards) vs after (4 shards)
			moved++
		}
	}
	fmt.Println(moved, "of 12 keys moved")
}`,
      answer: `9 of 12 keys moved`,
      explanation: "Only keys 0, 1, 2 have the same remainder mod 3 and mod 4 here. In general mod-N placement moves about N/(N+1) of the keys when adding one shard (3/4 here), which is why it is a poor choice when N changes.",
    },
    {
      kind: 'mcq',
      prompt: "With `synchronous_standby_names = 'FIRST 1 (s1)'` and `synchronous_commit = on`, when does `COMMIT` return?",
      options: [
        'As soon as the primary has written WAL to its OS buffers',
        'After the primary flushed WAL locally and s1 confirmed it flushed the commit record to durable storage',
        'After s1 has replayed the transaction so it is visible to queries on s1',
        'Immediately; synchronous replication only affects replicas',
      ],
      answer: 1,
      explanation: "`on` waits for the synchronous standby to flush the commit record. `remote_apply` additionally waits for replay (visibility on the standby); `remote_write` waits only for the standby's OS write.",
    },
    {
      kind: 'mcq',
      prompt: "The primary fails. Which statement about PostgreSQL failover is correct?",
      options: [
        'PostgreSQL automatically promotes the most up-to-date standby',
        'Promotion is done by pg_promote() or pg_ctl promote, but detecting the failure, choosing the standby and fencing the old primary require external tooling',
        'Standbys elect a new leader with Raft',
        'Failover cannot lose data with asynchronous replication',
      ],
      answer: 1,
      explanation: "The docs say PostgreSQL does not provide the software to identify a primary failure and notify the standby. HA tools (or managed services) detect failure, promote, and must prevent the old primary from accepting writes again (STONITH). Under async replication, unreplicated commits are lost.",
    },
  ],
  exercises: [
    {
      id: 'b3-shard-ring',
      title: 'A consistent-hash ring with virtual nodes',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement `Add(shard, vnodes)` and `Owner(key)` on `Ring`.",
        "- `Add` places `vnodes` points at `Hash(fmt.Sprintf(\"%s#%d\", shard, i))` for `i` in `[0, vnodes)` and keeps `points` sorted (initialise `owner` if nil).\n- `Owner` returns the shard of the first point `>= Hash(key)`, wrapping to the first point past the end, and `\"\"` for an empty ring.",
        "The tests check wrap-around with a hand-built ring, an even spread with 200 vnodes per shard, and that adding a shard only moves keys **to** the new shard.",
      ),
      starter: `package main

import (
	"crypto/sha256"
	"encoding/binary"
	"fmt"
)

func Hash(s string) uint32 {
	sum := sha256.Sum256([]byte(s))
	return binary.BigEndian.Uint32(sum[:4])
}

// Ring is a consistent-hash ring. points is kept sorted; owner maps each
// point to the shard that placed it.
type Ring struct {
	points []uint32
	owner  map[uint32]string
}

// Add places vnodes points for shard at Hash(fmt.Sprintf("%s#%d", shard, i))
// for i in [0, vnodes), keeping points sorted.
func (r *Ring) Add(shard string, vnodes int) {
	// TODO: add vnodes points and keep r.points sorted
}

// Owner returns the shard owning key: the first point >= Hash(key),
// wrapping around to the first point. An empty ring returns "".
func (r *Ring) Owner(key string) string {
	// TODO: first point >= Hash(key), wrapping around
	return ""
}

func main() {
	var r Ring
	r.Add("db-a", 100)
	r.Add("db-b", 100)
	fmt.Println(r.Owner("user:1"), r.Owner("user:2"), r.Owner("user:3"))
}`,
      solution: `package main

import (
	"crypto/sha256"
	"encoding/binary"
	"fmt"
	"slices"
	"sort"
)

func Hash(s string) uint32 {
	sum := sha256.Sum256([]byte(s))
	return binary.BigEndian.Uint32(sum[:4])
}

// Ring is a consistent-hash ring. points is kept sorted; owner maps each
// point to the shard that placed it.
type Ring struct {
	points []uint32
	owner  map[uint32]string
}

// Add places vnodes points for shard at Hash(fmt.Sprintf("%s#%d", shard, i))
// for i in [0, vnodes), keeping points sorted.
func (r *Ring) Add(shard string, vnodes int) {
	if r.owner == nil {
		r.owner = map[uint32]string{}
	}
	for i := range vnodes {
		p := Hash(fmt.Sprintf("%s#%d", shard, i))
		r.points = append(r.points, p)
		r.owner[p] = shard
	}
	slices.Sort(r.points)
}

// Owner returns the shard owning key: the first point >= Hash(key),
// wrapping around to the first point. An empty ring returns "".
func (r *Ring) Owner(key string) string {
	if len(r.points) == 0 {
		return ""
	}
	h := Hash(key)
	i := sort.Search(len(r.points), func(i int) bool { return r.points[i] >= h })
	if i == len(r.points) {
		i = 0
	}
	return r.owner[r.points[i]]
}

func main() {
	var r Ring
	r.Add("db-a", 100)
	r.Add("db-b", 100)
	fmt.Println(r.Owner("user:1"), r.Owner("user:2"), r.Owner("user:3"))
}`,
      hints: [
        "`slices.Sort(r.points)` after appending; `sort.Search` returns the first index where the predicate is true.",
        "If the search returns `len(r.points)`, use index 0.",
        "You will need to add `\"slices\"` and `\"sort\"` to the imports.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"fmt"
	"slices"
	"testing"
)

func TestEmpty(t *testing.T) {
	var r Ring
	if got := r.Owner("k"); got != "" {
		t.Fatalf("empty ring Owner = %q, want \\"\\"", got)
	}
}

func TestClockwiseAndWrap(t *testing.T) {
	r := Ring{points: []uint32{100, 200, 300}, owner: map[uint32]string{100: "a", 200: "b", 300: "c"}}
	// Find keys whose hashes fall in each arc, then check the owner.
	checked := 0
	for i := 0; checked < 4000; i++ {
		k := fmt.Sprint("probe-", i)
		h := Hash(k)
		var want string
		switch {
		case h <= 100 || h > 300:
			want = "a" // includes wrap-around past the last point
		case h <= 200:
			want = "b"
		default:
			want = "c"
		}
		if got := r.Owner(k); got != want {
			t.Fatalf("Owner(%q) with hash %d = %q, want %q", k, h, got, want)
		}
		checked++
	}
}

func TestAddKeepsSortedAndBalances(t *testing.T) {
	var r Ring
	for _, s := range []string{"db-a", "db-b", "db-c"} {
		r.Add(s, 200)
	}
	if len(r.points) != 600 || !slices.IsSorted(r.points) {
		t.Fatalf("want 600 sorted points, got %d (sorted=%t)", len(r.points), slices.IsSorted(r.points))
	}
	before := map[string]string{}
	count := map[string]int{}
	for i := range 9000 {
		k := fmt.Sprint("user:", i)
		before[k] = r.Owner(k)
		count[before[k]]++
	}
	for s, n := range count {
		if n < 2000 || n > 4000 {
			t.Errorf("%s owns %d of 9000 keys; with 200 vnodes expect roughly 3000", s, n)
		}
	}
	r.Add("db-d", 200)
	for k, old := range before {
		if now := r.Owner(k); now != old && now != "db-d" {
			t.Fatalf("key %s moved from %s to %s; keys may only move to the new shard", k, old, now)
		}
	}
}` },
      expectedOutputDescription: "All ring tests pass: empty ring, clockwise ownership with wrap-around, balance and minimal movement.",
    },
    {
      id: 'b3-shard-ryw-router',
      title: 'Route reads for read-your-writes',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Implement `PickForRead(replicas, sessionLSN)`: return the name of the **first healthy replica** (in slice order) whose `ReplayLSN >= sessionLSN`; if none qualifies, return `\"primary\"`.",
        "`sessionLSN` is the WAL position of this session's last write (0 if it has not written), so a chosen replica is guaranteed to have replayed it.",
      ),
      starter: `package main

import "fmt"

// Replica describes a read replica as the router last saw it.
type Replica struct {
	Name      string
	Healthy   bool
	ReplayLSN uint64 // WAL position the replica has applied
}

// PickForRead returns the name of the first healthy replica (in slice order)
// that has replayed at least sessionLSN, the WAL position of this session's
// last write. If none qualifies, it returns "primary" so the session still
// reads its own writes. sessionLSN == 0 means "no writes yet".
func PickForRead(replicas []Replica, sessionLSN uint64) string {
	// TODO
	return "primary"
}

func main() {
	rs := []Replica{{"r1", true, 900}, {"r2", true, 1200}, {"r3", false, 5000}}
	fmt.Println(PickForRead(rs, 0), PickForRead(rs, 1000), PickForRead(rs, 1500))
}`,
      solution: `package main

import "fmt"

// Replica describes a read replica as the router last saw it.
type Replica struct {
	Name      string
	Healthy   bool
	ReplayLSN uint64 // WAL position the replica has applied
}

// PickForRead returns the name of the first healthy replica (in slice order)
// that has replayed at least sessionLSN, the WAL position of this session's
// last write. If none qualifies, it returns "primary" so the session still
// reads its own writes. sessionLSN == 0 means "no writes yet".
func PickForRead(replicas []Replica, sessionLSN uint64) string {
	for _, r := range replicas {
		if r.Healthy && r.ReplayLSN >= sessionLSN {
			return r.Name
		}
	}
	return "primary"
}

func main() {
	rs := []Replica{{"r1", true, 900}, {"r2", true, 1200}, {"r3", false, 5000}}
	fmt.Println(PickForRead(rs, 0), PickForRead(rs, 1000), PickForRead(rs, 1500))
}`,
      hints: [
        "Loop over replicas; check both `Healthy` and `ReplayLSN >= sessionLSN`.",
        "Fall back to \"primary\" after the loop, which also covers an empty slice.",
      ],
      check: { type: 'test', testCode: `package main

import "testing"

func TestPickForRead(t *testing.T) {
	rs := []Replica{{"r1", true, 900}, {"r2", true, 1200}, {"r3", false, 5000}}
	cases := []struct {
		lsn  uint64
		want string
	}{
		{0, "r1"},
		{900, "r1"},
		{901, "r2"},
		{1200, "r2"},
		{1201, "primary"}, // r3 is caught up but unhealthy
		{9999, "primary"},
	}
	for _, c := range cases {
		if got := PickForRead(rs, c.lsn); got != c.want {
			t.Errorf("PickForRead(sessionLSN=%d) = %q, want %q", c.lsn, got, c.want)
		}
	}
	if got := PickForRead(nil, 0); got != "primary" {
		t.Errorf("no replicas: got %q, want \\"primary\\"", got)
	}
}` },
      expectedOutputDescription: "`TestPickForRead` passes, including the unhealthy-but-caught-up replica case.",
    },
  ],
  realWorld: md(
    "- **Notion** sharded its PostgreSQL by workspace id into **480 logical shards** spread over **32 physical databases** (15 logical shards each), chosen so hosts could be added while keeping shards evenly divided ([Herding elephants: lessons learned from sharding Postgres at Notion](https://www.notion.com/blog/sharding-postgres-at-notion)).\n- **Figma** first split tables into separate databases (vertical partitioning), then horizontally sharded groups of related tables (\"colos\") that share a shard key, routed by **DBProxy, a Go service** that parses SQL and routes queries to the right PostgreSQL databases ([How Figma's databases team lived to tell the scale](https://www.figma.com/blog/how-figmas-databases-team-lived-to-tell-the-scale/)).\n- **Amazon's Dynamo paper** popularised consistent hashing with virtual nodes for spreading keys and load across storage nodes ([Dynamo, SOSP 2007](https://www.allthingsdistributed.com/files/amazon-dynamo-sosp2007.pdf)); Cassandra documents the same design ([Cassandra: Dynamo](https://cassandra.apache.org/doc/latest/cassandra/architecture/dynamo.html)).",
  ),
  goConnection: {
    lessons: ['l2-interfaces', 'l2-slices-package', 'l2-maps', 'l5-connection-pooling', 'l5-repository', 'l5-postgresql'],
    note: md(
      "The router is a small interface (`Owner(key) string`, `l2-interfaces`) with interchangeable implementations, built from a sorted slice plus `sort.Search` (`l2-slices-package`) and a `map` from point to shard (`l2-maps`).",
      "In a service, replication shows up as **two connection pools** (`*sql.DB` for the primary, another for replicas; `l5-connection-pooling`) behind a repository that decides where each query goes (`l5-repository`). Sharding adds a third dimension: one pool per shard, chosen by the shard key.",
    ),
  },
  summary: [
    "Replication copies all data: it scales reads and availability, not writes. Sharding splits data: it scales writes and storage at the cost of cross-shard queries and transactions.",
    "PostgreSQL streams WAL to standbys, async by default; synchronous_commit (remote_write / on / remote_apply) trades commit latency for durability and visibility on standbys.",
    "Failover is external to PostgreSQL and must fence the old primary; async failover can lose acknowledged commits.",
    "Replica lag breaks read-your-writes: route a session's reads to the primary or a caught-up replica after it writes.",
    "Hash mod N moves most keys when N changes; consistent hashing with virtual nodes or fixed logical shards moves only a fraction.",
  ],
  furtherReading: [
    { title: 'PostgreSQL: High availability, load balancing, and replication', url: 'https://www.postgresql.org/docs/current/high-availability.html', kind: 'official' },
    { title: 'PostgreSQL: Synchronous replication', url: 'https://www.postgresql.org/docs/current/warm-standby.html#SYNCHRONOUS-REPLICATION', kind: 'official' },
    { title: 'PostgreSQL: synchronous_commit', url: 'https://www.postgresql.org/docs/current/runtime-config-wal.html#GUC-SYNCHRONOUS-COMMIT', kind: 'official' },
    { title: 'PostgreSQL: pg_stat_replication', url: 'https://www.postgresql.org/docs/current/monitoring-stats.html#MONITORING-PG-STAT-REPLICATION-VIEW', kind: 'official' },
    { title: 'System Design Primer: Database (replication, federation, sharding)', url: 'https://github.com/donnemartin/system-design-primer#database', kind: 'repo' },
  ],
	thinking: {
		model: 'Replication makes photocopies of the whole book so more people can read at once; sharding tears the book into chapters so no one shelf must hold it all. Copies scale reads and survive failures but every copy lags; splitting scales writes but turns any question spanning chapters into a hard one.',
		questions: [
			'What is the actual limit: read load, write load, storage size, or availability?',
			'After a user writes, where do their next reads go, and could they miss their own write?',
			'How much replica lag is acceptable, and what alerts when it is exceeded?',
			'If the primary dies, who decides failover, how is the old primary fenced, and how many acknowledged commits might be lost?',
			'Which key do almost all queries include, and does it spread load evenly with no hot spots?',
		],
		approach: [
			'Identify the scaling limit with metrics before choosing; most systems need read replicas long before sharding.',
			'For replicas, choose sync or async per durability need, route read-your-writes traffic to the primary, and monitor lag.',
			'For sharding, pick the shard key from the dominant access pattern, then list the queries that would cross shards.',
			'Choose a placement scheme that makes adding capacity cheap (many logical shards or consistent hashing), not `hash % N`.',
			'Rehearse failover and resharding before you need them.',
		],
		rulesOfThumb: [
			'Exhaust vertical scaling, indexes, caching and read replicas before sharding; sharding is hard to undo.',
			'Asynchronous replication means a failover can lose the last few acknowledged writes; say so in the design.',
			'A good shard key appears in nearly every query and has many evenly used values; tenant or user id often fits.',
			'Start with many more logical shards than machines, so growth moves whole shards instead of rehashing keys.',
		],
		misconceptions: [
			{ myth: 'Adding replicas lets the database take more writes.', reality: 'Every replica applies every write; replicas add read capacity and availability, not write capacity.' },
		],
		models: ['read-write-ratio', 'what-if-it-fails', 'data-outlives-code'],
	},
}
