/**
 * Cheatsheet: Data & storage. One section per story in the part, then numbers and symptoms.
 * Contract: src/types/cheatsheet.ts. Validate with `node scripts/check-extras.ts cheatsheets data`.
 */
import type { Cheatsheet } from '../../types/cheatsheet.ts'

export const cheatsheet: Cheatsheet = {
  part: 'data',
  title: 'Data & storage',
  blurb: 'Choosing a store, making reads fast, keeping copies in step, splitting data across machines, and changing it safely while others change it too; then the specialist stores for analytics, metrics, sketches and blobs.',
  sections: [
    {
      title: 'SQL vs NoSQL',
      story: 'sql-vs-nosql',
      cards: [
        {
          title: 'Pick by access pattern',
          blocks: [
            { kind: 'tip', text: 'Ask first: **which queries will run most, and which ones must never be wrong?** The store follows from the answers, not from fashion.' },
            {
              kind: 'table',
              head: ['You need', 'Lean towards', 'Why'],
              rows: [
                ['Joins, ad-hoc queries, constraints, multi-row transactions', 'Relational (PostgreSQL, MySQL)', 'The schema and the planner answer questions you did not plan for'],
                ['One record read and written whole, shape varies', 'Document store', 'The aggregate lives together; no join to rebuild it'],
                ['Lookup by one key, huge volume, tiny latency', 'Key-value store', 'Simplest model, spreads across machines by key'],
                ['Very high write rate, queries by partition + range', 'Wide-column store', 'Built to partition and append; you design tables per query'],
                ['Relationships many hops deep', 'Graph database', 'Traversals instead of chains of self-joins'],
                ['Not sure yet', 'PostgreSQL', 'Covers most needs, including JSON columns, until numbers say otherwise'],
              ],
            },
          ],
          see: [{ story: 'sql-vs-nosql', step: 0 }, { story: 'sql-vs-nosql', step: 3 }, { story: 'sql-vs-nosql', step: 4 }],
          lessons: ['b3-nosql-choosing', 'b3-nosql-families', 'b3-rel-model-sql'],
        },
        {
          title: 'What spreading out costs',
          blocks: [
            {
              kind: 'list',
              items: [
                '**Joins move to your code.** Data is duplicated so one read finds everything; every copy must be updated.',
                '**Transactions shrink.** Many stores promise atomicity for one key or one partition, not across them.',
                '**New questions are expensive.** A query the key design did not plan for means a scan, a new table or a secondary index.',
                '**Consistency may be eventual.** Check what a read after a write is guaranteed to see.',
              ],
            },
            { kind: 'warn', text: 'Denormalising is a write-time promise: every place a value is copied is a place it can go stale.' },
          ],
          see: [{ story: 'sql-vs-nosql', step: 5 }, { story: 'sql-vs-nosql', step: 6 }],
          lessons: ['b3-schema-modeling', 'b3-schema-normalization'],
        },
        {
          title: 'All or nothing in Go',
          blocks: [
            {
              kind: 'code',
              code: `tx, err := db.BeginTx(ctx, nil)
if err != nil {
	return err
}
defer tx.Rollback() // a no-op once Commit succeeds
if _, err := tx.ExecContext(ctx, "INSERT INTO workouts (user_id, kind) VALUES ($1, $2)", uid, kind); err != nil {
	return err
}
if _, err := tx.ExecContext(ctx, "UPDATE users SET streak = streak + 1 WHERE id = $1", uid); err != nil {
	return err
}
return tx.Commit()`,
              caption: 'Both rows change or neither does. Always pass `ctx` so a cancelled request stops the transaction.',
            },
          ],
          see: [{ story: 'sql-vs-nosql', step: 1 }],
          lessons: ['l5-transactions', 'l5-database-sql-basics'],
        },
        {
          title: 'Specialists beside the main store',
          blocks: [
            {
              kind: 'table',
              head: ['Job', 'Specialist', 'Source of truth stays in'],
              rows: [
                ['Full-text search, typo tolerance, ranking', 'Search engine (inverted index)', 'The primary database'],
                ['Hot reads, counters, sessions', 'In-memory cache (Redis)', 'The primary database'],
                ['Metrics over time', 'Time-series store', 'Often the store itself'],
                ['Analytics over billions of rows', 'Columnar warehouse', 'The primary, copied in by a pipeline'],
                ['Large files', 'Object storage', 'The bucket; the database holds the key'],
              ],
            },
            { kind: 'tip', text: 'Every extra store is another thing to sync, back up, secure and page someone about. Add one when a measured need appears.' },
          ],
          see: [{ story: 'sql-vs-nosql', step: 7 }, { story: 'sql-vs-nosql', step: 8 }, { story: 'sql-vs-nosql', step: 9 }],
          lessons: ['b3-nosql-search', 'b3-access-redis-caching'],
        },
      ],
    },
    {
      title: 'Indexes',
      story: 'indexes',
      cards: [
        {
          title: 'What an index buys and costs',
          blocks: [
            {
              kind: 'table',
              head: ['', 'Without index', 'With B-tree index'],
              rows: [
                ['Find one row in 100M', 'Read every row', '3–4 page hops'],
                ['Range `WHERE t BETWEEN ...`', 'Full scan', 'Walk the sorted leaves'],
                ['`ORDER BY` the indexed column', 'Sort in memory or on disk', 'Already sorted'],
                ['Each INSERT / UPDATE / DELETE', 'Write the row', 'Write the row + every index'],
                ['Disk and memory', 'Table only', 'Table + index pages competing for cache'],
              ],
            },
            { kind: 'tip', text: 'Index for the queries you actually run. Look at the slow-query log or `pg_stat_statements` first, then add the index that serves the top offenders.' },
          ],
          see: [{ story: 'indexes', step: 0 }, { story: 'indexes', step: 3 }, { story: 'indexes', step: 4 }],
          lessons: ['b3-db-indexes-btree', 'b3-idx-index-design'],
        },
        {
          title: 'Can it use the index?',
          blocks: [
            {
              kind: 'table',
              head: ['Index on (country, city)', 'Uses it?', 'Why'],
              rows: [
                ['`WHERE country = ?`', 'Yes', 'Leftmost column'],
                ['`WHERE country = ? AND city = ?`', 'Yes', 'Both columns, in order'],
                ['`WHERE city = ?`', 'Usually no', 'Skips the leftmost column'],
                ['`WHERE lower(country) = ?`', 'No', 'A function hides the column; index the expression instead'],
                ['`WHERE name LIKE \'%son\'`', 'No (B-tree)', 'A leading wildcard has no sorted start point'],
                ['`WHERE status = \'active\'` (95% of rows)', 'Planner may skip it', 'Low selectivity: a scan is cheaper'],
              ],
            },
            { kind: 'tip', text: 'Equality columns first, then the range or sort column. The order of columns matters; the order of conditions in your WHERE does not.' },
          ],
          see: [{ story: 'indexes', step: 5 }, { story: 'indexes', step: 6 }, { story: 'indexes', step: 7 }],
          lessons: ['b3-idx-index-design', 'b3-exec-planner'],
        },
        {
          title: 'Ask the database, do not guess',
          blocks: [
            {
              kind: 'steps',
              items: [
                'Run `EXPLAIN (ANALYZE, BUFFERS)` on the real query with realistic parameters.',
                'Look for `Seq Scan` on a large table and for estimated rows far from actual rows (stale statistics: run `ANALYZE`).',
                'Add or change one index, run it again, compare time and buffers read.',
                'In production, build it with `CREATE INDEX CONCURRENTLY` (PostgreSQL) so writes are not blocked.',
                'Drop indexes nobody uses: each one still costs every write.',
              ],
            },
            {
              kind: 'list',
              items: [
                '**Covering index:** include every column the query reads, and the table is never touched (`INCLUDE` in PostgreSQL).',
                '**Partial index:** index only the rows you query, e.g. `WHERE deleted_at IS NULL`.',
                '**Expression index:** index `lower(email)` when you query by it.',
              ],
            },
          ],
          see: [{ story: 'indexes', step: 8 }, { story: 'indexes', step: 9 }, { story: 'indexes', step: 2 }],
          lessons: ['b3-exec-explain', 'b3-exec-planner'],
        },
      ],
    },
    {
      title: 'Storage Engines',
      story: 'storage-engines',
      cards: [
        {
          title: 'The write-ahead log',
          blocks: [
            {
              kind: 'steps',
              items: [
                'Append the change to the log (sequential, fast).',
                '`fsync` the log so it survives a power cut.',
                'Acknowledge the client.',
                'Change the data pages in memory; write them to disk later.',
                'A checkpoint flushes dirty pages, so old log can be recycled and crash recovery replays less.',
              ],
            },
            {
              kind: 'code',
              code: `if _, err := wal.Write(record); err != nil {
	return err
}
// Write only reached the OS page cache. Sync forces it to the device.
if err := wal.Sync(); err != nil {
	return err
}
return ack(record.ID)`,
              caption: 'Acknowledge only after `Sync` returns. Group commit shares one sync among many waiting writes.',
            },
          ],
          see: [{ story: 'storage-engines', step: 1 }, { story: 'storage-engines', step: 2 }, { story: 'storage-engines', step: 4 }],
          lessons: ['b3-tx-wal-durability', 'b3-exec-storage-pages'],
        },
        {
          title: 'How sure is “saved”?',
          blocks: [
            {
              kind: 'table',
              head: ['Acknowledge after', 'Survives', 'Cost'],
              rows: [
                ['Write to memory only', 'Nothing: a crash loses it', 'Fastest'],
                ['Write to the OS (no fsync)', 'Process crash, not power loss', 'Fast'],
                ['fsync on this machine', 'Power loss on this machine', 'One device flush per commit (or per group)'],
                ['fsync + one replica confirms', 'Loss of the whole machine', 'Plus a network round trip'],
                ['Majority of a quorum confirms', 'Loss of a minority of nodes', 'Plus the slowest of the majority'],
              ],
            },
            { kind: 'tip', text: 'PostgreSQL lets you relax this per transaction with `synchronous_commit`: fine for a page-view counter, wrong for a payment.' },
          ],
          see: [{ story: 'storage-engines', step: 3 }],
          lessons: ['b3-tx-wal-durability'],
        },
        {
          title: 'B-tree or LSM tree',
          blocks: [
            {
              kind: 'table',
              head: ['', 'B-tree', 'LSM tree'],
              rows: [
                ['Write', 'Update the page in place', 'Append to memtable, flush sorted files'],
                ['Read one key', 'One path down the tree', 'Memtable, then newest to oldest files (Bloom filters skip most)'],
                ['Write amplification', 'Whole page per small change', 'Compaction rewrites data several times'],
                ['Read amplification', 'Low and predictable', 'Higher; depends on compaction'],
                ['Space amplification', 'Page slack and fragmentation', 'Old versions until compaction'],
                ['Good at', 'Read-heavy, mixed OLTP', 'Write floods, time series, ingest'],
                ['Examples', 'PostgreSQL, InnoDB', 'RocksDB, Cassandra'],
              ],
            },
            { kind: 'warn', text: 'LSM compaction is deferred work. If writes outpace it, files pile up and reads slow down. Watch pending compaction bytes.' },
          ],
          see: [{ story: 'storage-engines', step: 5 }, { story: 'storage-engines', step: 7 }, { story: 'storage-engines', step: 10 }],
          lessons: ['b3-idx-lsm-trees', 'b3-db-indexes-btree'],
        },
        {
          title: 'Inside an LSM tree, and rows vs columns',
          blocks: [
            {
              kind: 'steps',
              items: [
                'Write goes to the WAL and to a sorted in-memory table (memtable).',
                'A full memtable is flushed as an immutable sorted file (SSTable).',
                'Reads check the memtable, then files newest first; a Bloom filter says “definitely not here”.',
                'Compaction merges files, drops overwritten values and tombstones.',
              ],
            },
            {
              kind: 'table',
              head: ['Layout', 'Stores together', 'Best for'],
              rows: [
                ['Row store', 'All columns of one row', 'Fetch or change whole records (OLTP)'],
                ['Column store', 'One column across many rows', 'Scan a few columns of billions of rows (analytics); compresses well'],
              ],
            },
          ],
          see: [{ story: 'storage-engines', step: 7 }, { story: 'storage-engines', step: 8 }, { story: 'storage-engines', step: 9 }],
          lessons: ['b3-idx-lsm-trees', 'b3-exec-storage-pages'],
        },
      ],
    },
    {
      title: 'Replication',
      story: 'replication',
      cards: [
        {
          title: 'Primary and replicas',
          blocks: [
            {
              kind: 'list',
              items: [
                'All writes go to the **primary**; it streams changes (its log) to **replicas**.',
                'Reads can go to replicas: more read capacity, a warm spare for failover.',
                'Replication does **not** add write capacity. For that you shard.',
                'Replicas apply changes after the primary: every replica read may be a little old.',
              ],
            },
            {
              kind: 'table',
              head: ['Mode', 'Commit waits for', 'Trade'],
              rows: [
                ['Asynchronous', 'Primary only', 'Fast; a failover can lose the last writes'],
                ['Semi-sync / one sync replica', 'Primary + one replica', 'No loss if one fails; slower; stalls if that replica stalls'],
                ['Synchronous to all', 'Every replica', 'Strongest; slowest; one slow node stalls all writes'],
              ],
            },
          ],
          see: [{ story: 'replication', step: 1 }, { story: 'replication', step: 2 }, { story: 'replication', step: 5 }],
          lessons: ['b3-scale-read-replicas', 'b3-db-replication-sharding'],
        },
        {
          title: 'Copies lag: read your own writes',
          blocks: [
            {
              kind: 'code',
              code: `func (s *Store) reader(userID int64) *sql.DB {
	v, ok := s.lastWrite.Load(userID) // sync.Map of user → time.Time
	if ok && time.Since(v.(time.Time)) < 5*time.Second {
		return s.primary // this user just wrote: read from the source
	}
	return s.replica
}`,
              caption: 'A simple read-your-writes rule. The window should exceed your normal lag; alert when lag exceeds it.',
            },
            {
              kind: 'list',
              items: [
                '**Read your writes:** a user sees their own change.',
                '**Monotonic reads:** a user never sees time go backwards (pin them to one replica).',
                '**Consistent prefix:** an answer never appears before its question.',
              ],
            },
          ],
          see: [{ story: 'replication', step: 3 }, { story: 'replication', step: 4 }],
          lessons: ['b4-cons-session-guarantees', 'b3-scale-read-replicas'],
        },
        {
          title: 'When the primary dies',
          blocks: [
            {
              kind: 'steps',
              items: [
                'Detect: missed heartbeats for long enough to rule out a blip.',
                'Choose the most up-to-date replica.',
                'Promote it and **fence** the old primary (revoke its address, stop it, or reject its writes).',
                'Point clients at the new primary (DNS, proxy or service discovery).',
                'Rebuild a replica so you have a spare again.',
              ],
            },
            { kind: 'warn', text: 'Two primaries at once (split brain) accept conflicting writes. Fencing, or a consensus system deciding who leads, prevents it.' },
            { kind: 'tip', text: 'Practise failover on a schedule. A failover path that has never run will not work on the night you need it.' },
          ],
          see: [{ story: 'replication', step: 6 }, { story: 'replication', step: 7 }, { story: 'replication', step: 8 }],
          lessons: ['b7-res-redundancy-failover', 'b4-coord-failure-detection'],
        },
        {
          title: 'Replicas are not backups, and topologies',
          blocks: [
            { kind: 'warn', text: 'A bad `DELETE` or a buggy migration replicates in milliseconds. Keep point-in-time backups (base backup + archived WAL) and test restores.' },
            {
              kind: 'table',
              head: ['Topology', 'Writes go to', 'Main problem'],
              rows: [
                ['Single leader', 'One primary', 'Write limit of one machine; failover'],
                ['Multi-leader', 'A leader per region', 'Conflicting writes to merge'],
                ['Leaderless', 'Any N replicas (quorum)', 'Conflicts and repair; tune W and R'],
              ],
            },
          ],
          see: [{ story: 'replication', step: 9 }, { story: 'replication', step: 10 }],
          lessons: ['b4-repl-multi-leader-leaderless', 'b7-ops-disaster-recovery'],
        },
      ],
    },
    {
      title: 'Sharding',
      story: 'sharding',
      cards: [
        {
          title: 'Range or hash',
          blocks: [
            {
              kind: 'table',
              head: ['', 'By range', 'By hash'],
              rows: [
                ['Placement', 'Key ranges per shard (A–F, G–M...)', '`hash(key) % buckets` → shard'],
                ['Range scans', 'Cheap: one or few shards', 'Hit every shard'],
                ['Hot spots', 'Sequential keys (time, auto-increment) hit the last shard', 'Spread evenly, except a single hot key'],
                ['Rebalancing', 'Split a range', 'Move buckets'],
              ],
            },
            { kind: 'tip', text: 'Ask: **what is in the WHERE clause of the hottest query?** That column is your shard key candidate. Queries that include it hit one shard.' },
          ],
          see: [{ story: 'sharding', step: 1 }, { story: 'sharding', step: 2 }, { story: 'sharding', step: 3 }],
          lessons: ['b3-scale-partitioning', 'b5-part-partition-keys'],
        },
        {
          title: 'Picking a shard key',
          blocks: [
            {
              kind: 'list',
              items: [
                '**High cardinality:** far more values than shards.',
                '**Even load:** no value takes a big share of reads or writes.',
                '**Matches the queries:** most reads name it, so they stay on one shard.',
                '**Keeps transactions local:** things changed together share a key (e.g. a tenant).',
                '**Stable:** changing a row’s key means moving it between shards.',
              ],
            },
            { kind: 'warn', text: 'The shard key is close to a one-way door. Changing it later means rewriting and moving all the data.' },
          ],
          see: [{ story: 'sharding', step: 4 }, { story: 'sharding', step: 7 }],
          lessons: ['b5-part-partition-keys', 'b3-scale-partitioning'],
        },
        {
          title: 'Hot keys and many small buckets',
          blocks: [
            {
              kind: 'list',
              items: [
                '**Hot reads:** cache the key in front of the shard; replicate it.',
                '**Hot writes:** salt the key (`room:42#0..7`) to spread writes, then merge on read.',
                '**Scatter-gather:** queries without the key fan out to all shards; the slowest shard sets the latency.',
              ],
            },
            {
              kind: 'code',
              code: `const buckets = 1024 // fixed forever; shards own ranges of buckets

func shardFor(key string, owner *[buckets]int) int {
	h := fnv.New32a()
	h.Write([]byte(key))
	return owner[h.Sum32()%buckets]
}`,
              caption: 'Hash to a fixed number of buckets, map buckets to shards. Adding a shard moves whole buckets, not every key.',
            },
          ],
          see: [{ story: 'sharding', step: 5 }, { story: 'sharding', step: 6 }, { story: 'sharding', step: 9 }],
          lessons: ['b5-part-rebalancing', 'b5-part-partition-keys'],
        },
        {
          title: 'What sharding costs',
          blocks: [
            {
              kind: 'list',
              items: [
                'Cross-shard joins and transactions become application work (or sagas).',
                'Unique constraints and auto-increment IDs only hold within a shard.',
                '`hash % N` with a new N moves almost every key; plan the rebalancing scheme up front.',
                'More shards means more backups, migrations and failovers to run.',
              ],
            },
            { kind: 'tip', text: 'Exhaust the cheaper options first: indexes, a bigger machine, read replicas, caching, archiving old rows.' },
          ],
          see: [{ story: 'sharding', step: 0 }, { story: 'sharding', step: 8 }],
          lessons: ['b3-db-replication-sharding', 'b5-part-rebalancing'],
        },
      ],
    },
    {
      title: 'Consistent Hashing',
      story: 'consistent-hashing',
      cards: [
        {
          title: 'The ring',
          blocks: [
            {
              kind: 'steps',
              items: [
                'Hash each node onto a circle of hash values.',
                'Hash each key onto the same circle.',
                'A key belongs to the first node clockwise from it.',
                'Add a node: it takes one arc from its clockwise neighbour; every other key stays put.',
                'Remove a node: its arc goes to the next node clockwise.',
              ],
            },
            {
              kind: 'code',
              code: `type Ring struct {
	points []uint32          // sorted hashes of virtual nodes
	owner  map[uint32]string // point → node name
}

func (r *Ring) Lookup(key string) string {
	h := crc32.ChecksumIEEE([]byte(key))
	i := sort.Search(len(r.points), func(i int) bool { return r.points[i] >= h })
	if i == len(r.points) {
		i = 0 // past the last point: wrap around
	}
	return r.owner[r.points[i]]
}`,
            },
          ],
          see: [{ story: 'consistent-hashing', step: 1 }, { story: 'consistent-hashing', step: 2 }, { story: 'consistent-hashing', step: 3 }],
          lessons: ['b4-repl-consistent-hashing'],
        },
        {
          title: 'Modulo vs ring',
          blocks: [
            {
              kind: 'table',
              head: ['Change', '`hash % N`', 'Ring'],
              rows: [
                ['4 → 5 nodes', '~80% of keys move', '~20% move (to the new node only)'],
                ['A node fails', 'Almost every key moves', 'Only that node’s keys move'],
                ['Balance', 'Even', 'Uneven unless you add virtual nodes'],
              ],
            },
            { kind: 'tip', text: 'For a cache, moved keys are misses that hit the database. For a store, moved keys are data to copy. Either way, fewer moves is the point.' },
          ],
          see: [{ story: 'consistent-hashing', step: 0 }, { story: 'consistent-hashing', step: 4 }],
          lessons: ['b4-repl-consistent-hashing', 'b5-part-rebalancing'],
        },
        {
          title: 'Virtual nodes and copies',
          blocks: [
            {
              kind: 'list',
              items: [
                '**Virtual nodes:** place each node at many points (often 100+). Arcs even out, and a failed node’s load spreads over many neighbours.',
                '**Weights:** give a bigger machine more points.',
                '**Replicas:** store a key on the next R distinct physical nodes clockwise.',
              ],
            },
            { kind: 'warn', text: 'The ring does not fix a hot key: one key still lands on one node. Cache it or split it.' },
          ],
          see: [{ story: 'consistent-hashing', step: 5 }, { story: 'consistent-hashing', step: 6 }, { story: 'consistent-hashing', step: 7 }],
          lessons: ['b4-repl-consistent-hashing', 'b8-design-key-value-store'],
        },
      ],
    },
    {
      title: 'Unique IDs at Scale',
      story: 'unique-ids',
      cards: [
        {
          title: 'Which ID for which job',
          blocks: [
            {
              kind: 'table',
              head: ['Scheme', 'Coordination', 'Sorts by time', 'Watch out for'],
              rows: [
                ['Auto-increment', 'One database', 'Yes', 'Breaks across shards; leaks volume'],
                ['Ticket server / range leases', 'Ask once per block', 'Roughly', 'Allocator must be highly available; gaps on restart'],
                ['UUIDv4 (random)', 'None', 'No', 'Scatters B-tree inserts; 16 bytes'],
                ['UUIDv7 (time first)', 'None', 'Yes (ms)', '16 bytes; reveals creation time'],
                ['Snowflake-style 64-bit', 'Unique machine ID', 'Yes (ms)', 'Clock going backwards; machine ID assignment'],
              ],
            },
            { kind: 'tip', text: 'Ask: **must IDs sort by time, fit in 64 bits, or be unguessable?** Two of the three usually decide it.' },
          ],
          see: [{ story: 'unique-ids', step: 1 }, { story: 'unique-ids', step: 4 }, { story: 'unique-ids', step: 6 }],
          lessons: ['b8-design-url-shortener', 'b3-schema-modeling'],
        },
        {
          title: 'A 64-bit time-ordered ID',
          blocks: [
            {
              kind: 'code',
              code: `const (
	epoch    = 1704067200000 // custom epoch: 2024-01-01 UTC, in ms
	nodeBits = 10            // 1,024 machines
	seqBits  = 12            // 4,096 IDs per ms per machine
)

func compose(nowMs, node, seq int64) int64 {
	return (nowMs-epoch)<<(nodeBits+seqBits) | node<<seqBits | seq
}`,
              caption: '1 sign bit + 41 bits of milliseconds (~69 years) + 10 machine bits + 12 sequence bits.',
            },
            {
              kind: 'list',
              items: [
                'Sequence full in this millisecond: wait for the next one.',
                'Clock stepped backwards: refuse or wait until it catches up; never reuse a past timestamp.',
                'Machine IDs must be unique: assign from config, a lease or a coordinator.',
              ],
            },
          ],
          see: [{ story: 'unique-ids', step: 7 }, { story: 'unique-ids', step: 8 }],
          lessons: ['b4-fund-time-clocks'],
        },
        {
          title: 'Range leases, random keys, and leaks',
          blocks: [
            {
              kind: 'list',
              items: [
                '**Range lease:** an allocator hands each server a block (say 1,000 IDs); the server counts locally. One call per block, not per ID.',
                '**Random keys in a B-tree:** inserts land on random pages, so more page splits and a cache full of cold pages. Time-ordered keys append to the right edge.',
                '**What IDs leak:** sequential IDs reveal volume and invite enumeration (`/orders/5002`). Expose a random or opaque ID publicly; check authorization anyway.',
              ],
            },
          ],
          see: [{ story: 'unique-ids', step: 3 }, { story: 'unique-ids', step: 5 }, { story: 'unique-ids', step: 9 }],
          lessons: ['b3-db-indexes-btree', 'b7-sec-owasp-api'],
        },
      ],
    },
    {
      title: 'CAP & Consistency',
      story: 'cap-consistency',
      cards: [
        {
          title: 'When the network splits',
          blocks: [
            {
              kind: 'table',
              head: ['During a partition', 'Behaviour', 'Fits'],
              rows: [
                ['Stay consistent (CP)', 'The side without a majority refuses or errors', 'Balances, stock, seat booking, unique usernames'],
                ['Stay available (AP)', 'Both sides answer; reconcile later', 'Likes, presence, carts, view counts'],
              ],
            },
            { kind: 'tip', text: 'CAP only bites **during** a partition. The rest of the time the trade is latency against consistency (PACELC): waiting for other copies costs round trips.' },
            { kind: 'tip', text: 'Decide per operation, not per system: ask “what is the cost of a wrong answer here versus no answer?”' },
          ],
          see: [{ story: 'cap-consistency', step: 2 }, { story: 'cap-consistency', step: 3 }, { story: 'cap-consistency', step: 7 }],
          lessons: ['b4-dist-cap-consistency', 'l7-distributed-consistency'],
        },
        {
          title: 'Quorums',
          blocks: [
            {
              kind: 'code',
              code: `// N copies; a write waits for W acks, a read asks R copies.
func overlaps(n, w, r int) bool { return w+r > n } // every read sees the latest write

func writeFaults(n, w int) int { return n - w } // copies that can be down for writes`,
            },
            {
              kind: 'table',
              head: ['N, W, R', 'Effect'],
              rows: [
                ['3, 2, 2', 'Balanced; tolerates one slow or down copy'],
                ['3, 3, 1', 'Fast reads; any one copy down blocks writes'],
                ['3, 1, 1', 'Fast and available; reads may be stale'],
              ],
            },
            { kind: 'warn', text: 'Overlap is necessary, not sufficient: sloppy quorums, concurrent writes and clock-based conflict resolution can still return old data.' },
          ],
          see: [{ story: 'cap-consistency', step: 6 }],
          lessons: ['b4-dist-replication-quorums'],
        },
        {
          title: 'Healing after a split',
          blocks: [
            {
              kind: 'table',
              head: ['Resolve conflicts by', 'How', 'Risk'],
              rows: [
                ['Last write wins', 'Keep the newest timestamp', 'Silently drops writes; clocks drift'],
                ['Version vectors + merge', 'Detect concurrent writes, merge in code or ask the user', 'More logic'],
                ['CRDTs', 'Data types that merge by design (counters, sets)', 'Limited shapes'],
                ['Avoid conflicts', 'Route each key’s writes to one home region', 'That region’s outage blocks writes to it'],
              ],
            },
          ],
          see: [{ story: 'cap-consistency', step: 4 }, { story: 'cap-consistency', step: 5 }],
          lessons: ['b4-cons-eventual-crdts', 'b4-fund-time-clocks'],
        },
        {
          title: 'Consistency is a spectrum',
          blocks: [
            {
              kind: 'table',
              head: ['Model', 'Promise', 'Typical cost'],
              rows: [
                ['Linearizable', 'Behaves like one copy; reads see the latest completed write', 'Coordination on every op'],
                ['Sequential', 'Everyone sees the same order', 'Coordination on order'],
                ['Causal', 'Effects never appear before their causes', 'Track dependencies'],
                ['Session guarantees', 'Read your writes, monotonic reads, for one client', 'Sticky routing or versions'],
                ['Eventual', 'Copies converge if writes stop', 'Cheapest; stale reads'],
              ],
            },
          ],
          see: [{ story: 'cap-consistency', step: 8 }],
          lessons: ['b4-cons-session-guarantees', 'b4-dist-cap-consistency'],
        },
      ],
    },
    {
      title: 'Consensus & Leaders',
      story: 'consensus-leaders',
      cards: [
        {
          title: 'Majority rule',
          blocks: [
            {
              kind: 'list',
              items: [
                'Nothing counts without a **majority**: `n/2 + 1` (integer division).',
                'Two majorities of the same group always share a node, so two leaders cannot both win the same term.',
                'A minority side of a partition stops accepting writes. That is the price of never being wrong.',
              ],
            },
            {
              kind: 'table',
              head: ['Nodes', 'Majority', 'Failures tolerated'],
              rows: [
                ['3', '2', '1'],
                ['4', '3', '1 (no gain over 3)'],
                ['5', '3', '2'],
                ['7', '4', '3 (slower writes)'],
              ],
            },
          ],
          see: [{ story: 'consensus-leaders', step: 1 }, { story: 'consensus-leaders', step: 2 }, { story: 'consensus-leaders', step: 6 }],
          lessons: ['b4-dist-consensus-election', 'b4-consensus-raft-log'],
        },
        {
          title: 'Raft in five lines',
          blocks: [
            {
              kind: 'steps',
              items: [
                'Followers expect heartbeats; a randomised election timeout fires when they stop.',
                'The follower becomes a candidate, increments the **term** and asks for votes.',
                'A node votes once per term, only for a candidate whose log is at least as up to date.',
                'The leader appends entries and replicates them; an entry is **committed** once a majority stores it.',
                'A node that sees a higher term steps down to follower.',
              ],
            },
          ],
          see: [{ story: 'consensus-leaders', step: 3 }, { story: 'consensus-leaders', step: 4 }, { story: 'consensus-leaders', step: 5 }],
          lessons: ['b4-consensus-raft-log', 'b4-dist-consensus-election'],
        },
        {
          title: 'Fencing tokens',
          blocks: [
            { kind: 'warn', text: 'A leader paused by GC or a frozen VM may wake up still believing it holds the lease. Timeouts alone cannot stop its late writes.' },
            {
              kind: 'code',
              code: `func (s *Storage) Write(token int64, data []byte) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if token < s.highest {
		return ErrStaleToken // an older lease holder woke up late
	}
	s.highest = token
	return s.put(data)
}`,
              caption: 'Each new lease gets a larger token. The resource, not the client, rejects anything older than the newest it has seen.',
            },
          ],
          see: [{ story: 'consensus-leaders', step: 7 }, { story: 'consensus-leaders', step: 8 }],
          lessons: ['b4-coord-distributed-locks', 'b4-coord-failure-detection'],
        },
        {
          title: 'What it costs, and where it lives',
          blocks: [
            {
              kind: 'list',
              items: [
                'Every committed write waits for a majority round trip; spread across regions, that is tens of ms or more.',
                '**Use it, do not write it:** etcd, ZooKeeper, Consul, or a database that runs Raft or Paxos inside.',
                'Keep it for small, critical state: leader election, locks, configuration, membership.',
                '**Two-phase commit is different:** it makes several participants commit atomically and blocks if the coordinator dies mid-way. Consensus keeps one replicated log available despite failures.',
              ],
            },
          ],
          see: [{ story: 'consensus-leaders', step: 9 }, { story: 'consensus-leaders', step: 0 }],
          lessons: ['b4-consensus-coordination', 'b4-dtx-two-phase-commit'],
        },
      ],
    },
    {
      title: 'Transactions & Isolation',
      story: 'transactions-isolation',
      cards: [
        {
          title: 'Stop the lost update',
          blocks: [
            {
              kind: 'table',
              head: ['Approach', 'How', 'Use when'],
              rows: [
                ['Atomic statement', '`UPDATE ... SET x = x - $1 WHERE x >= $1`', 'The check fits in one row and one statement'],
                ['Pessimistic lock', '`SELECT ... FOR UPDATE`, decide, update, commit', 'Contention is high; logic needs several steps'],
                ['Optimistic version', '`UPDATE ... WHERE id = $1 AND version = $2`; 0 rows → retry', 'Conflicts are rare; long user think time'],
                ['Serializable isolation', 'Database detects conflicts and aborts one', 'Invariants span many rows; retries are acceptable'],
              ],
            },
            {
              kind: 'code',
              code: `res, err := db.ExecContext(ctx,
	"UPDATE wallets SET balance = balance - $1 WHERE id = $2 AND balance >= $1",
	amount, walletID)
if err != nil {
	return err
}
if n, err := res.RowsAffected(); err != nil {
	return err
} else if n == 0 {
	return ErrInsufficientFunds
}`,
              caption: 'Check and change in one statement: no window for a second request to slip in.',
            },
          ],
          see: [{ story: 'transactions-isolation', step: 1 }, { story: 'transactions-isolation', step: 3 }, { story: 'transactions-isolation', step: 5 }],
          lessons: ['b3-db-transactions-isolation', 'l5-transactions'],
        },
        {
          title: 'Lock the row while you decide',
          blocks: [
            {
              kind: 'code',
              code: `var seatsLeft int
err := tx.QueryRowContext(ctx,
	"SELECT seats_left FROM flights WHERE id = $1 FOR UPDATE", flightID).Scan(&seatsLeft)
if err != nil {
	return err
}
if seatsLeft == 0 {
	return ErrSoldOut
}
_, err = tx.ExecContext(ctx,
	"UPDATE flights SET seats_left = seats_left - 1 WHERE id = $1", flightID)
return err`,
              caption: 'Other `FOR UPDATE` readers of this row wait until your transaction ends. Keep it short.',
            },
            { kind: 'warn', text: 'A plain transaction at the default level does not stop a read-then-write race. The lock, the atomic statement or the version check does.' },
          ],
          see: [{ story: 'transactions-isolation', step: 2 }, { story: 'transactions-isolation', step: 4 }],
          lessons: ['l5-transactions', 'b3-db-mvcc-locking'],
        },
        {
          title: 'Isolation levels in PostgreSQL',
          blocks: [
            {
              kind: 'table',
              head: ['Level', 'Each statement sees', 'Still possible'],
              rows: [
                ['READ COMMITTED (default)', 'Data committed before that statement began', 'Lost updates, non-repeatable reads, write skew'],
                ['REPEATABLE READ (snapshot)', 'One snapshot for the whole transaction', 'Write skew; concurrent updates of the same row abort'],
                ['SERIALIZABLE', 'As if transactions ran one at a time', 'Nothing, but some abort with SQLSTATE `40001`: retry them'],
              ],
            },
            {
              kind: 'list',
              items: [
                '**MVCC:** writers create new row versions; readers keep reading their snapshot, so readers and writers do not block each other.',
                'Other databases name and implement levels differently; MySQL InnoDB defaults to REPEATABLE READ with different semantics. Check the docs of the one you run.',
              ],
            },
          ],
          see: [{ story: 'transactions-isolation', step: 6 }, { story: 'transactions-isolation', step: 0 }],
          lessons: ['l5-isolation', 'b3-db-mvcc-locking'],
        },
        {
          title: 'Traps',
          blocks: [
            {
              kind: 'list',
              items: [
                '**Write skew:** two transactions each read “two admins left”, each removes one. Lock the rows read (`FOR UPDATE`), add a constraint, or use SERIALIZABLE.',
                '**Deadlock:** two transfers lock A then B and B then A. Lock rows in a fixed order (e.g. by ID); the database kills one victim, so retry it.',
                '**Long transactions:** hold locks, block vacuum, bloat tables. Never wait on a network call inside one.',
              ],
            },
            {
              kind: 'steps',
              items: [
                'Reserve: insert a `pending` hold in a short transaction.',
                'Call the slow outside service (payment) with an idempotency key, outside any transaction.',
                'Confirm or release the hold in a second short transaction; a sweeper expires stale holds.',
              ],
            },
          ],
          see: [{ story: 'transactions-isolation', step: 7 }, { story: 'transactions-isolation', step: 8 }, { story: 'transactions-isolation', step: 9 }],
          lessons: ['b3-db-transactions-isolation', 'b4-dist-sagas-idempotency'],
        },
      ],
    },
    {
      title: 'Files & Media',
      story: 'files-media',
      cards: [
        {
          title: 'What lives where',
          blocks: [
            {
              kind: 'table',
              head: ['Thing', 'Store', 'Why'],
              rows: [
                ['File bytes (video, images, PDFs)', 'Object storage bucket', 'Cheap, durable, scales without you'],
                ['Facts about the file (owner, size, status, key)', 'Database row', 'Queryable, transactional'],
                ['Delivery to users', 'CDN in front of the bucket', 'Close to users, offloads the bucket'],
                ['Derived files (thumbnails, renditions)', 'Bucket, under their own keys', 'Made once in the background, served many times'],
              ],
            },
            { kind: 'warn', text: 'Large blobs in database columns bloat backups, replication and the cache. Keep the database for facts.' },
          ],
          see: [{ story: 'files-media', step: 0 }, { story: 'files-media', step: 1 }],
          lessons: ['b8-design-file-storage', 'b6-cloud-storage'],
        },
        {
          title: 'An upload, step by step',
          blocks: [
            {
              kind: 'steps',
              items: [
                'Client asks the API to upload; the API checks auth, type and size limits, inserts a row with status `pending`.',
                'API returns a **presigned URL**: a short-lived, single-object permission to PUT straight to the bucket.',
                'Client uploads directly to the bucket (multipart for big files, so a failed part retries alone).',
                'Bucket event or client callback marks the row `uploaded` and enqueues processing.',
                'Workers scan, transcode, make thumbnails, then mark the row `ready`.',
              ],
            },
            { kind: 'tip', text: 'Ask: **does this byte need to pass through my servers?** If not, hand out permission, not bandwidth.' },
          ],
          see: [{ story: 'files-media', step: 2 }, { story: 'files-media', step: 3 }, { story: 'files-media', step: 4 }],
          lessons: ['b8-design-file-storage', 'l5-background-jobs'],
        },
        {
          title: 'Serving, privacy and cost',
          blocks: [
            {
              kind: 'list',
              items: [
                '**Buckets stay private.** Serve public assets through the CDN; private ones through short-lived signed URLs after an authorization check.',
                '**Adaptive video:** transcode into several bitrates in small segments (HLS or DASH); the player picks per segment.',
                '**Lifecycle rules:** move old objects to colder, cheaper tiers, and expire temporary uploads and abandoned multipart parts.',
              ],
            },
            {
              kind: 'symptoms',
              rows: [
                { see: 'Rows pointing at missing files', likely: 'Upload failed after the row was written', act: 'Pending status + expiry; a reconciler deletes or retries' },
                { see: 'Files no row points at', likely: 'Row deleted, object kept; abandoned uploads', act: 'Periodic diff of bucket listing vs table; lifecycle expiry on a temp prefix' },
              ],
            },
          ],
          see: [{ story: 'files-media', step: 6 }, { story: 'files-media', step: 7 }, { story: 'files-media', step: 8 }],
          lessons: ['b8-design-video-streaming', 'b6-cloud-storage'],
        },
      ],
    },
    {
      title: 'Analytics & Columnar Stores',
      story: 'analytics-olap',
      cards: [
        {
          title: 'Two workloads, two layouts',
          blocks: [
            {
              kind: 'table',
              head: ['', 'OLTP (the API)', 'OLAP (reports)'],
              rows: [
                ['Query shape', 'A few rows, every column', 'Most rows, a few columns'],
                ['Writes', 'Many small, concurrent', 'Batched appends'],
                ['Concurrency', 'Thousands of requests', 'Dozens of analysts'],
                ['Layout', 'Row store (Postgres, MySQL)', 'Column store (warehouse, Parquet files)'],
                ['Latency goal', 'Milliseconds at p99', 'Seconds are fine'],
              ],
            },
            { kind: 'tip', text: 'Ask: **which bytes must this query read?** A report over 3 of 40 columns still drags all 40 through a row store, about 7% useful bytes. Layout decides the cost before hardware does.' },
            { kind: 'warn', text: 'A read replica isolates the load but keeps the row layout, and long queries fight replication: cancelled queries or minutes of lag, and `hot_standby_feedback` moves the bloat to the primary. Never let app reads share a reporting replica.' },
          ],
          see: [{ story: 'analytics-olap', step: 0 }, { story: 'analytics-olap', step: 1 }, { story: 'analytics-olap', step: 2 }],
          lessons: ['b3-exec-storage-pages', 'b3-nosql-choosing', 'b3-scale-read-replicas'],
        },
        {
          title: 'Why columns are fast, and where they are not',
          blocks: [
            {
              kind: 'list',
              items: [
                '**Read only the named columns.** The rest are separate files that stay on disk.',
                '**Encode them small.** Dictionary encoding (five statuses → a 1-byte code), run-length encoding on sorted columns. Several times smaller is typical.',
                '**Loop fast.** Vectorised engines process thousands of values from one column per batch: cache- and SIMD-friendly.',
                '**Skip what cannot match.** Partition by date, and Parquet row-group min/max statistics skip the rest. Scanned bytes are often the bill too.',
                'The gains multiply: fewer, smaller bytes in tighter loops is how a 40-minute scan becomes seconds.',
              ],
            },
            { kind: 'warn', text: 'Columns are bad at single-row writes (one insert touches every column file) and at high concurrency. Never point a user-facing request path at the warehouse.' },
          ],
          see: [{ story: 'analytics-olap', step: 3 }, { story: 'analytics-olap', step: 4 }, { story: 'analytics-olap', step: 5 }, { story: 'analytics-olap', step: 9 }],
          lessons: ['b3-exec-storage-pages', 'b3-scale-partitioning'],
        },
        {
          title: 'Feeding it: ETL, ELT and change data capture',
          blocks: [
            {
              kind: 'table',
              head: ['Approach', 'How', 'Watch out for'],
              rows: [
                ['Nightly export (ETL)', 'A job extracts, transforms, then loads', 'Hammers the primary nightly; reports up to a day old'],
                ['ELT', 'Load raw rows, transform inside the warehouse with versioned SQL', 'The raw layer holds everything, PII included'],
                ['CDC', 'Read the WAL or binlog (logical decoding, often via Debezium): a snapshot, then a stream', 'At-least-once delivery; a stalled replication slot keeps WAL until the primary disk fills'],
              ],
            },
            {
              kind: 'code',
              code: `// apply is safe to repeat: a change older than the stored row does nothing.
func apply(ctx context.Context, tx *sql.Tx, c Change) error {
	_, err := tx.ExecContext(ctx, \`
		INSERT INTO orders_copy (id, lsn, deleted, doc)
		VALUES ($1, $2, $3, $4)
		ON CONFLICT (id) DO UPDATE
		SET lsn = EXCLUDED.lsn, deleted = EXCLUDED.deleted, doc = EXCLUDED.doc
		WHERE orders_copy.lsn < EXCLUDED.lsn\`,
		c.ID, c.LSN, c.Deleted, c.Doc)
	return err
}`,
              caption: '`Change` carries the row id, its commit position in the source WAL (LSN), a delete flag and the row. Deletes stay as tombstones so a replayed insert cannot resurrect a row.',
            },
          ],
          see: [{ story: 'analytics-olap', step: 6 }, { story: 'analytics-olap', step: 7 }],
          lessons: ['b4-dtx-outbox-cdc', 'b4-msg-inbox-dedup'],
        },
        {
          title: 'Lakes, freshness and running the pipeline',
          blocks: [
            {
              kind: 'table',
              head: ['Option', 'What it is', 'Pick it when'],
              rows: [
                ['Warehouse', 'One product owns storage, SQL, transactions and access control', 'You want the simplest thing to run'],
                ['Data lake', 'Open columnar files (Parquet) in object storage', 'Many engines read the same data; avoid lock-in'],
                ['Lakehouse', 'Lake files plus a table format (Apache Iceberg, Delta Lake) with a transaction log', 'You want both: open files and safe concurrent writes'],
              ],
            },
            {
              kind: 'list',
              items: [
                '**Freshness is a requirement with a price.** Write it per dataset ("orders: under 15 minutes") and alert on CDC lag like an SLO. Seconds-fresh means tiny files and a compaction job.',
                '**It is a production data store.** Mask or hash personal columns at ingest, grant by role and column, and let source deletions flow through as tombstones.',
                '**Quality checks block the publish:** row counts reconciled with the source, null and range checks, freshness. Upstream schema changes are the most common break.',
              ],
            },
          ],
          see: [{ story: 'analytics-olap', step: 8 }, { story: 'analytics-olap', step: 10 }, { story: 'analytics-olap', step: 11 }],
          lessons: ['b6-cloud-storage', 'b5-async-stream-processing', 'b7-rel-observability-slos'],
        },
      ],
    },
    {
      title: 'Time-series & Metrics Storage',
      story: 'time-series',
      cards: [
        {
          title: 'A series, and what it costs',
          blocks: [
            {
              kind: 'list',
              items: [
                'A **series** is a metric name plus one exact label set; each is an append-only list of (timestamp, value).',
                '**Series count = product of each label’s number of values.** 25 routes × 6 codes × 200 instances = 30,000 series for one metric.',
                'A histogram with 12 buckets is 14 series (buckets + `_sum` + `_count`) per label combination: the most useful type and the most expensive.',
                'Each active series holds index entries and an open chunk in memory (order of kilobytes). Series count, not sample count, is what runs out.',
                'Prefer counters over per-request gauges: a restart resets to zero, `rate()` handles it, and a missed scrape loses resolution, not events.',
              ],
            },
            { kind: 'warn', text: 'A label whose values come from users (user id, raw URL path, email, error text) is unbounded: anyone who can send a request can grow it. Label by route pattern (`r.Pattern` in Go 1.23+ gives `GET /orders/{id}`); put per-request detail in logs and traces.' },
          ],
          see: [{ story: 'time-series', step: 1 }, { story: 'time-series', step: 8 }, { story: 'time-series', step: 9 }, { story: 'time-series', step: 10 }],
          lessons: ['l7-metrics-types', 'l7-metrics-prometheus'],
        },
        {
          title: 'Inside a time-series database',
          blocks: [
            {
              kind: 'table',
              head: ['Piece', 'Does', 'Why it fits'],
              rows: [
                ['Head block + WAL', 'Recent samples in memory, grouped by series; every sample logged', 'Fast appends; a crash loses nothing'],
                ['Immutable time blocks', 'Compressed chunks per series plus an inverted label index (2 h in Prometheus by default)', 'A time range opens a few files'],
                ['Compaction', 'Merges small blocks into bigger ones', 'Like an LSM tree'],
                ['Retention', 'Deletes whole block directories', 'No giant `DELETE`, no bloat'],
                ['Delta-of-delta timestamps', 'Regular 15 s gaps become 0, 0, 0', 'About one bit per timestamp'],
                ['XOR of values', 'Unchanged value → one bit; slow gauges → a few middle bits', '~1.37 bytes/sample in the Gorilla paper, against 16 raw'],
              ],
            },
            { kind: 'tip', text: 'Pull gives a free health signal: a failed scrape records `up == 0`. Short-lived jobs push instead (push gateway or an OTLP collector). Also alert when the number of targets drops.' },
          ],
          see: [{ story: 'time-series', step: 2 }, { story: 'time-series', step: 3 }, { story: 'time-series', step: 4 }],
          lessons: ['l7-metrics-prometheus', 'b3-idx-lsm-trees'],
        },
        {
          title: 'Downsampling and retention tiers',
          blocks: [
            {
              kind: 'code',
              code: `type Rollup struct {
	Min, Max, Sum float64
	Count         int64
}

// Merge combines two buckets exactly; an average of averages would not.
func (r *Rollup) Merge(o Rollup) {
	if r.Count == 0 || o.Min < r.Min {
		r.Min = o.Min
	}
	if r.Count == 0 || o.Max > r.Max {
		r.Max = o.Max
	}
	r.Sum, r.Count = r.Sum+o.Sum, r.Count+o.Count
}`,
              caption: 'Keep min, max, sum and count: a 20 s spike to 100% inside 5 minutes at 30% averages to ~35% and vanishes. Mean = sum ÷ count at any level.',
            },
            {
              kind: 'table',
              head: ['Tier (illustrative)', 'Kept for', 'Used for'],
              rows: [
                ['Raw 15 s samples, local SSD', '15 days', 'Incidents and debugging'],
                ['5-minute rollups', '13 months', 'Month-over-month, year-over-year'],
                ['1-hour rollups, object storage', '5 years', 'Capacity planning'],
              ],
            },
            { kind: 'warn', text: 'Downsampling is lossy and one-way. Percentiles need histogram bucket counts kept per tier; counters keep their value at bucket edges so `rate()` still works.' },
          ],
          see: [{ story: 'time-series', step: 5 }, { story: 'time-series', step: 6 }, { story: 'time-series', step: 7 }],
          lessons: ['l7-metrics-types', 'b7-rel-observability-slos'],
        },
      ],
    },
    {
      title: 'Probabilistic Data Structures',
      story: 'probabilistic-structures',
      cards: [
        {
          title: 'Which sketch answers which question',
          blocks: [
            {
              kind: 'table',
              head: ['Question', 'Structure', 'Error', 'Size (illustrative)', 'Merge'],
              rows: [
                ['Have I seen this?', 'Bloom filter', 'False positives only: ~1% at ~9.6 bits/item', '10M items ≈ 12 MB', 'OR the bits (same size and hashes)'],
                ['How many distinct?', 'HyperLogLog', '~1.04/√m: ~0.8% with 16,384 registers', '~12 KB at any count', 'Max of each register'],
                ['Who is heaviest?', 'Count-min + a top-K heap', 'Overestimates only, by at most ~e/w of the total', 'd × w counters', 'Add counters (same hashes)'],
                ['What is the p99?', 'Histogram, HDR histogram, t-digest', 'Bucket width; ~0.1% relative; accurate tails', 'KB to hundreds of KB', 'Add counts (t-digest: approximate)'],
              ],
            },
            { kind: 'tip', text: 'Ask first: **what error can the reader live with, and what does a wrong answer cost?** The sketch filters or estimates; the source of truth decides. If the answer is "no error", pay for the exact version.' },
          ],
          see: [{ story: 'probabilistic-structures', step: 1 }, { story: 'probabilistic-structures', step: 5 }, { story: 'probabilistic-structures', step: 7 }, { story: 'probabilistic-structures', step: 10 }],
          lessons: ['b3-access-redis-structures', 'b8-design-rate-limiter'],
        },
        {
          title: 'Bloom filters in practice',
          blocks: [
            {
              kind: 'code',
              code: `func (b *Bloom) MayContain(key string) bool {
	h1, h2 := maphash.String(b.s1, key), maphash.String(b.s2, key)
	for i := range b.k {
		n := (h1 + i*h2) % b.m // k indexes from two hashes
		if b.bits[n/64]&(1<<(n%64)) == 0 {
			return false // definitely never added
		}
	}
	return true // maybe: confirm with the database
}`,
              caption: '`b.k` and `b.m` are `uint64`; two seeded `maphash` hashes stand in for k independent ones (double hashing).',
            },
            {
              kind: 'list',
              items: [
                'Sized for n: 1% needs ~9.6 bits per item (k ≈ 7); 0.1% needs ~14.4. At 2× the planned items the rate is ~16%, at 3× ~40%.',
                'No deletes: clearing a bit erases other keys. Counting Bloom or cuckoo filters support deletes at extra cost.',
                'LSM engines (RocksDB, Cassandra) keep one per SSTable, so a missing key skips most files.',
              ],
            },
            { kind: 'warn', text: 'Export item count and share of bits set; alert well before capacity and make the rebuild a routine job. And check what a false positive means: a skipped page is fine for a crawler, a dropped payment is not.' },
          ],
          see: [{ story: 'probabilistic-structures', step: 2 }, { story: 'probabilistic-structures', step: 3 }, { story: 'probabilistic-structures', step: 4 }],
          lessons: ['b3-idx-lsm-trees', 'b5-cache-invalidation-stampede'],
        },
        {
          title: 'Merge distributions, never percentiles',
          blocks: [
            {
              kind: 'list',
              items: [
                'Averaging per-server p99s weighs a quiet server like a busy one: (800 + 40 + 40) ÷ 3 ≈ 293 ms when the true fleet p99 is 800 ms.',
                'Export **histograms with the same buckets** everywhere. Counts add exactly across servers and minutes; read the quantile last: `histogram_quantile(0.99, sum by (le) (rate(http_request_duration_seconds_bucket[5m])))`.',
                'Put a bucket edge at the SLO threshold (300 ms) so "what share was under 300 ms?" is exact. Prometheus summaries cannot be merged this way.',
                'Counts of distinct users do not add either (30M + 28M counts two-day visitors twice). HLLs merge (`PFMERGE` in Redis): store the sketch, not just its number.',
              ],
            },
            { kind: 'warn', text: 'Billing, contractual quotas and audit get **exact** counts from an event log, even if slower. Compare sketches to an exact count on a sample day: a buggy sketch looks just as confident as a correct one.' },
          ],
          see: [{ story: 'probabilistic-structures', step: 6 }, { story: 'probabilistic-structures', step: 8 }, { story: 'probabilistic-structures', step: 9 }, { story: 'probabilistic-structures', step: 11 }],
          lessons: ['b1-est-latency-throughput', 'l7-metrics-types', 'l7-reliability-slos'],
        },
      ],
    },
    {
      title: 'Inside Object Storage',
      story: 'object-storage-internals',
      cards: [
        {
          title: 'Replication or erasure coding',
          blocks: [
            {
              kind: 'table',
              head: ['', '3× replication', 'Erasure code 4 + 2', 'Erasure code 10 + 4'],
              rows: [
                ['Raw overhead', '3×', '1.5×', '1.4×'],
                ['Losses survived', '2', 'Any 2', 'Any 4'],
                ['A read needs', 'One healthy node', '4 fragments: the slowest of 4', '10 fragments'],
                ['Repairing one lost 20 TB disk reads', '~20 TB', '~80 TB', '~200 TB'],
                ['Best for', 'Small, hot or new data', 'Warm data', 'Cold archive tiers'],
              ],
            },
            { kind: 'list', items: ['Any **k of k + m** fragments rebuild the object (Reed–Solomon). Systematic codes keep the data fragments as plain bytes, so a healthy read just joins them.', 'Small objects are packed into large volumes before coding; hedged reads (ask for k + 1, use the first k) trim the tail.', 'Replication is erasure coding with k = 1, which is why it is so expensive.'] },
          ],
          see: [{ story: 'object-storage-internals', step: 2 }, { story: 'object-storage-internals', step: 4 }, { story: 'object-storage-internals', step: 5 }],
          lessons: ['b6-cloud-storage', 'b8-design-file-storage'],
        },
        {
          title: 'Where the nines come from',
          blocks: [
            {
              kind: 'list',
              items: [
                'Data is lost only when **more than m fragments of one stripe fail before repair finishes**. Inputs: disk failure rate (AFR), m, and the repair window.',
                'Risk shrinks roughly like p^(m+1): each extra parity fragment multiplies durability, and faster repair helps at every level.',
                'Crude model, made-up inputs (2% AFR, 12 h repair): ~10⁻¹¹ loss per year for 3×, ~10⁻¹⁰ for 4 + 2, ~10⁻¹⁷ for 10 + 4.',
                'Real losses come from **correlated** failures the model ignores: a bad disk batch, firmware, power, software bugs, people.',
                'One fragment per failure domain. If one rack holds m fragments, losing that rack spends all your margin at once.',
              ],
            },
            { kind: 'warn', text: 'Durability is not availability, and no parity fragment undoes your own `DELETE`. Versioning, object lock and backups do that.' },
          ],
          see: [{ story: 'object-storage-internals', step: 6 }, { story: 'object-storage-internals', step: 10 }],
          lessons: ['b7-ops-disaster-recovery', 'b7-res-redundancy-failover'],
        },
        {
          title: 'Bytes first, one pointer last',
          blocks: [
            {
              kind: 'steps',
              items: [
                'A `PUT` writes every fragment to data nodes. Nothing points at them yet, so nobody can read them.',
                'One metadata write ("`photos/42.jpg` is version 7, at these chunks") is the **commit point**. A strongly consistent metadata store gives read-after-write for `GET` and `LIST` (Amazon S3 has since December 2020); CDN caches in front can still be stale.',
                'A crash between the two leaves orphan fragments; a garbage collector deletes unreferenced chunks after a grace period.',
                'Multipart upload: each part is stored like a small object; *complete* commits a manifest listing the parts. No bytes are copied.',
                'Lifecycle rules abort incomplete uploads after a few days; their parts still use disk until then.',
              ],
            },
            { kind: 'tip', text: 'Two writers on one key: the last commit wins. For compare-and-swap, use conditional requests such as `If-None-Match: *` or `If-Match` on an ETag where your provider supports them. A multipart ETag is not the MD5 of the file.' },
          ],
          see: [{ story: 'object-storage-internals', step: 1 }, { story: 'object-storage-internals', step: 7 }, { story: 'object-storage-internals', step: 8 }],
          lessons: ['b6-cloud-storage', 'b8-design-file-storage'],
        },
        {
          title: 'Scrubbing and repair keep the nines',
          blocks: [
            {
              kind: 'list',
              items: [
                'A **scrubber** re-reads every fragment against its checksum; a mismatch counts as a lost fragment.',
                'Repair reads k survivors per stripe and writes the missing fragment elsewhere. Stripes with the least margin go first.',
                'Cap repair bandwidth so a repair storm does not time out user reads, but lift the cap for stripes at zero margin.',
                'After a rack goes dark, first ask whether it is back in ten minutes: rebuilding a whole rack that returns wastes days of network.',
              ],
            },
            { kind: 'tip', text: 'Page on "any stripe at m losses", not on single disk deaths. Also track repair backlog and rate, scrub coverage and checksum failures.' },
          ],
          see: [{ story: 'object-storage-internals', step: 9 }, { story: 'object-storage-internals', step: 10 }],
          lessons: ['b7-ops-disaster-recovery', 'b7-obs-alerting'],
        },
      ],
    },
    {
      title: 'Numbers to remember',
      cards: [
        {
          title: 'Storage and indexes',
          blocks: [
            {
              kind: 'numbers',
              items: [
                { value: '8 KB / 16 KB', label: 'Page size: PostgreSQL / MySQL InnoDB (defaults)' },
                { value: 'hundreds', label: 'Keys per B-tree page (order of magnitude), so fan-out is huge' },
                { value: '3–4', label: 'B-tree levels for a billion rows (order of magnitude)' },
                { value: '~0.1–1 ms', label: 'One fsync on a local NVMe SSD (order of magnitude; varies by device)' },
                { value: '~1–10 ms', label: 'One fsync on a network-attached cloud disk (order of magnitude)' },
                { value: '10–30×', label: 'Write amplification an LSM engine can reach under heavy compaction (illustrative)' },
                { value: '~100 MB', label: 'Object size above which multipart upload is usually recommended' },
              ],
            },
          ],
          see: [{ story: 'indexes', step: 3 }, { story: 'storage-engines', step: 3 }, { story: 'files-media', step: 4 }],
          lessons: ['b3-db-indexes-btree', 'b3-tx-wal-durability'],
        },
        {
          title: 'Copies, clusters and IDs',
          blocks: [
            {
              kind: 'numbers',
              items: [
                { value: 'ms – 1 s', label: 'Healthy async replica lag in one region (typical; seconds to minutes under load)' },
                { value: '50–150 ms', label: 'Cross-region round trip: the cost of every synchronous copy (order of magnitude)' },
                { value: 'n/2 + 1', label: 'Majority size; 3 nodes tolerate 1 failure, 5 tolerate 2' },
                { value: 'W + R > N', label: 'Quorum overlap; N=3, W=2, R=2 is the common default' },
                { value: '~1/(N+1)', label: 'Share of keys that move when a ring gains its (N+1)th node' },
                { value: '64 bits', label: 'Snowflake-style ID: 41 time + 10 machine + 12 sequence (+ sign)' },
                { value: '128 bits', label: 'UUID; v4 has 122 random bits, v7 starts with a 48-bit Unix ms timestamp' },
                { value: '1 s', label: 'PostgreSQL `deadlock_timeout` default before it checks for a deadlock' },
              ],
            },
          ],
          see: [{ story: 'replication', step: 3 }, { story: 'consensus-leaders', step: 6 }, { story: 'unique-ids', step: 7 }],
          lessons: ['b4-dist-replication-quorums', 'b4-consensus-raft-log'],
        },
        {
          title: 'Analytics, metrics, sketches and blobs',
          blocks: [
            {
              kind: 'numbers',
              items: [
                { value: '3 of 40', label: 'Columns a columnar store reads for a 3-column report; a row store reads all 40 (~7% useful bytes)' },
                { value: '16 → ~1.4 bytes', label: 'One metric sample raw vs Gorilla-style compressed (paper figure; depends on your data)' },
                { value: '× per label', label: 'Series for one metric = product of every label’s number of values (25 × 6 × 200 = 30,000)' },
                { value: '2 h', label: 'Prometheus head block cut into an immutable block (default)' },
                { value: '~9.6 bits', label: 'Per item for a 1% Bloom filter false-positive rate (k ≈ 7)' },
                { value: '~12 KB, ~0.8%', label: 'HyperLogLog with 16,384 registers, whatever the true count' },
                { value: '1.5× vs 3×', label: 'Raw disk per stored byte: erasure code 4 + 2 vs three copies' },
                { value: '11 nines', label: 'Amazon S3’s published durability design target (99.999999999%): a design figure, not a guarantee' },
              ],
            },
          ],
          see: [{ story: 'analytics-olap', step: 2 }, { story: 'time-series', step: 4 }, { story: 'probabilistic-structures', step: 5 }, { story: 'object-storage-internals', step: 4 }],
          lessons: ['l7-metrics-types', 'b6-cloud-storage'],
        },
      ],
    },
    {
      title: 'If you see this',
      cards: [
        {
          title: 'Data symptoms',
          blocks: [
            {
              kind: 'symptoms',
              rows: [
                { see: 'One query got slow as the table grew', likely: 'Sequential scan: no usable index', act: '`EXPLAIN ANALYZE`; add the right (composite) index concurrently' },
                { see: 'Index exists but the plan ignores it', likely: 'Low selectivity, function on the column, wrong column order, stale stats', act: 'Fix the predicate or index the expression; run `ANALYZE`' },
                { see: 'Writes slowed after adding indexes', likely: 'Every index is updated on every write', act: 'Drop unused indexes; check index usage stats' },
                { see: 'User saves, refreshes, change is gone', likely: 'Read served by a lagging replica', act: 'Read-your-writes routing; alert on replica lag' },
                { see: 'Two nodes both accepting writes', likely: 'Split brain after a failover', act: 'Fence the old primary; use consensus for leadership' },
                { see: 'One shard at 100% CPU, others idle', likely: 'Hot key or sequential shard key', act: 'Cache or salt the hot key; hash the key' },
                { see: 'Most cache keys missed after adding a node', likely: '`hash % N` placement', act: 'Consistent hashing with virtual nodes' },
                { see: 'Duplicate IDs from different servers', likely: 'Shared machine ID or clock went backwards', act: 'Unique machine IDs; refuse to issue while the clock is behind' },
                { see: 'Balance went negative / seat sold twice', likely: 'Read-then-write race (lost update)', act: 'Atomic UPDATE with a guard, `FOR UPDATE`, or a version check' },
                { see: 'Errors with SQLSTATE 40001 or deadlock detected', likely: 'Serializable conflict or opposite lock order', act: 'Retry the whole transaction; lock rows in a fixed order' },
                { see: 'LSM store reads slowing, disk filling', likely: 'Compaction falling behind writes', act: 'Throttle ingest, tune compaction, add capacity' },
                { see: 'Dropped table also gone from every replica', likely: 'Replicas copy mistakes too', act: 'Restore from point-in-time backup; test restores regularly' },
                { see: 'Checkout p99 jumps when month-end reports run', likely: 'Analytical scans on the transactional primary', act: 'Move reports to a column store fed by CDC; read-only, time-limited reporting connections meanwhile' },
                { see: 'Primary disk filling while the CDC consumer is quiet', likely: 'A replication slot is holding WAL', act: 'Alert on slot lag in bytes; fix the consumer or drop the slot' },
                { see: 'Revenue dashboard drops 40% overnight', likely: 'An upstream rename made the pipeline load nulls', act: 'Quality checks that block the publish; treat source tables as a contract' },
                { see: 'Metrics store memory explodes, then it restarts', likely: 'An unbounded label (user id, raw path) minted millions of series', act: 'Find the top series by label; drop it at ingest; label by route pattern; per-scrape sample limits' },
                { see: 'Fleet p99 looks fine while one server burns', likely: 'The dashboard averages per-instance p99s', act: 'Sum histogram buckets, then compute the quantile' },
                { see: 'Bloom filter stopped saving database lookups', likely: 'It holds far more items than it was sized for', act: 'Rebuild bigger; alert on fill ratio and item count' },
                { see: 'User reads slow down after a rack outage', likely: 'Uncapped repair traffic competing with users', act: 'Cap repair bandwidth; zero-margin stripes first; check whether the rack is coming back' },
              ],
            },
          ],
          see: [{ story: 'indexes', step: 8 }, { story: 'replication', step: 4 }, { story: 'transactions-isolation', step: 3 }, { story: 'time-series', step: 8 }],
          lessons: ['b3-exec-explain', 'b3-scale-read-replicas', 'b3-db-transactions-isolation'],
        },
      ],
    },
  ],
}
