import type { Level } from '../../types/content.ts'

/**
 * TRACK B · LEVEL 3 structure (planned). Lesson ids are the contract for lesson files in
 * lessons/sd/b3/<id>.ts; status is derived at runtime from the lesson registry.
 */
export const levelB3: Level = {
  id: 'b3',
  track: 'sd',
  number: 3,
  title: 'Database Systems',
  goal: 'Know what a database does with your query, your index and your transaction, so you can model data, predict performance and choose the right store.',
  objectives: [
    'Write correct relational queries and explain how a planner turns them into scans, joins and sorts',
    'Read an EXPLAIN plan and decide which index (B-tree, composite, covering, partial) a query needs',
    'Compare B-tree and LSM-tree storage engines by read, write and space amplification',
    'Explain ACID, the anomalies each isolation level allows, and how PostgreSQL implements them with MVCC and locks',
    'Design normalized schemas and denormalize deliberately, with constraints and safe migrations',
    'Scale a database with replicas, partitioning and sharding, and know what each breaks',
    'Choose between relational, key-value, document, wide-column, graph and search stores for a workload',
    'Size connection pools and add a Redis cache without serving stale or stampeding data',
  ],
  prerequisites: ['b1', 'b2', 'l5'],
  estimatedHours: 28,
  completionCriteria: [
    'All Level B3 lessons completed',
    'Average quiz score of 70% or better',
    'B-tree search and MVCC visibility exercises passed',
    'Every dblab guided scenario run at least once',
    'Track C project "PostgreSQL-backed service" finished',
  ],
  projectIds: ['pc-postgres-service'],
  status: 'planned',
  contentPlan: `Level B3 is driven by the database internals lab (\`dblab\`, an in-browser mini SQL engine, labeled as a simulation) and by small Go programs that implement the core data structures. Real PostgreSQL behavior is cited from postgresql.org/docs and kept separate from the simplified model.

### Visuals and labs by module
- **m1 relational model**: \`dblab\` \`sql-execution\` (parse → plan → execute on a small table; joins and GROUP BY).
- **m2 query execution**: \`dblab\` \`sql-execution\` with EXPLAIN output; \`dblab\` \`data-growth\` to watch a sequential scan degrade as rows grow from 10^3 to 10^6.
- **m3 indexes**: \`dblab\` \`index-btree\` (insert keys, watch splits, run range scans); \`dblab\` \`data-growth\` with and without an index.
- **m4 transactions**: \`dblab\` \`transactions-acid\`, \`isolation-levels\` (dirty/non-repeatable/phantom reads, write skew), \`mvcc\` (xmin/xmax visibility), \`row-locking\` and \`deadlock\`; Go \`db\` viz scenario \`transaction\`.
- **m5 schema design**: \`arch\` diagram of an OLTP database feeding a reporting replica; ER-style examples in Markdown tables.
- **m6 scaling databases**: \`dblab\` \`replication\` (lag, read-your-writes) and \`sharding\` (hash vs range, cross-shard query); \`dist\` \`leader-follower\` for failover.
- **m7 NoSQL**: \`concept\` \`consistent-hashing\` (wide-column/key-value partitioning); \`arch\` designs placing \`postgres\`, \`redis\` and \`search\` nodes by access pattern.
- **m8 data access**: \`dblab\` \`connection-pool\` and \`caching\`; Go \`db\` viz scenario \`pool\`; \`concept\` \`cache-patterns\`; \`scale\` \`db-bottleneck\` and \`add-cache\`.

### Go implementation exercises (graded by real Go, stdlib only)
- m2: a tiny iterator-model executor (Scan → Filter → Project) over in-memory rows.
- m3: B-tree search and insert-with-split (order 4) tested against a sorted-slice oracle; an LSM memtable flush + merge of two sorted runs.
- m4: an MVCC key-value store with snapshot reads (\`Begin/Get/Put/Commit\`, first-committer-wins); a deadlock detector that finds a cycle in a wait-for graph; a write-ahead log replayed after a simulated crash.
- m5: a migration runner that applies numbered migrations exactly once against an injected store.
- m6: hash vs range shard routing (\`ShardFor(key)\`) and a read router that sends reads after a write to the leader.
- m8: a bounded connection pool built on a buffered channel with context-aware acquire; a cache-aside wrapper with singleflight-style request coalescing.

### Cross-links
Go track: SQL and PostgreSQL (l5-m13, l5-m14), database/sql (l5-m15), pooling (l5-m17), transactions and isolation (l5-m18), migrations (l5-m19), repositories (l5-m20), caching and Redis (l5-m21, l5-m22).`,
  modules: [
    {
      id: 'b3-m1-relational-model',
      number: 1,
      title: 'The relational model',
      summary: 'Relations, keys and SQL as a declarative language.',
      concepts: ['Relation', 'Primary key', 'Foreign key', 'NULL semantics', 'Joins', 'Aggregation', 'Declarative queries'],
      dependsOn: ['b1-m1-machines', 'l5-m13-sql'],
      lessons: [
        { id: 'b3-rel-model-sql', title: 'The relational model and SQL', summary: 'Tables as relations, keys, constraints, three-valued logic and why SQL says what, not how.', minutes: 16, status: 'planned' },
        { id: 'b3-rel-joins-aggregation', title: 'Joins, grouping and window functions', summary: 'Inner/outer joins, GROUP BY, HAVING and window functions, with the classic mistakes.', minutes: 16, status: 'planned' },
      ],
    },
    {
      id: 'b3-m2-query-execution',
      number: 2,
      title: 'How queries execute',
      summary: 'Storage pages, the buffer pool, and the planner that picks scans and joins.',
      concepts: ['Heap pages', 'Buffer pool', 'Sequential scan', 'Index scan', 'Nested loop / hash / merge join', 'Cost-based planner', 'Statistics', 'EXPLAIN ANALYZE'],
      dependsOn: ['b3-m1-relational-model', 'b1-m1-machines'],
      lessons: [
        { id: 'b3-exec-storage-pages', title: 'Storage: pages, heaps and the buffer pool', summary: 'Why databases read in pages, and what a cache miss costs.', minutes: 14, status: 'planned' },
        { id: 'b3-exec-planner', title: 'Parse, plan, execute', summary: 'From SQL text to a plan tree; scan and join algorithms and how the planner chooses with statistics.', minutes: 18, status: 'planned' },
        { id: 'b3-exec-explain', title: 'Reading EXPLAIN plans', summary: 'Estimated vs actual rows, costs, loops and buffers in PostgreSQL EXPLAIN ANALYZE.', minutes: 14, status: 'planned' },
      ],
    },
    {
      id: 'b3-m3-indexes',
      number: 3,
      title: 'Indexes and storage engines',
      summary: 'B-trees, LSM trees and designing indexes for real queries.',
      concepts: ['B-tree', 'Fan-out', 'Page split', 'Composite index', 'Covering index', 'Partial index', 'LSM tree', 'Memtable', 'SSTable', 'Compaction', 'Write amplification'],
      dependsOn: ['b3-m2-query-execution'],
      lessons: [
        { id: 'b3-db-indexes-btree', title: 'Indexes and B-trees', summary: 'Why a B-tree finds one row among millions in a few page reads, and what every index costs on writes.', minutes: 20, status: 'planned' },
        { id: 'b3-idx-index-design', title: 'Designing indexes: composite, covering and partial', summary: 'Column order, index-only scans, partial and expression indexes, and when not to index.', minutes: 16, status: 'planned' },
        { id: 'b3-idx-lsm-trees', title: 'LSM trees and write-optimized storage', summary: 'Memtables, SSTables, compaction and Bloom filters; read/write/space amplification versus B-trees.', minutes: 16, status: 'planned' },
      ],
    },
    {
      id: 'b3-m4-transactions',
      number: 4,
      title: 'Transactions and concurrency control',
      summary: 'ACID, isolation anomalies, MVCC, locks, deadlocks and the write-ahead log.',
      concepts: ['Atomicity', 'Consistency', 'Isolation', 'Durability', 'Read committed', 'Repeatable read', 'Serializable', 'Write skew', 'MVCC', 'Row locks', 'SELECT FOR UPDATE', 'Deadlock', 'WAL'],
      dependsOn: ['b3-m2-query-execution', 'l5-m18-transactions', 'l4-m24-deadlocks'],
      lessons: [
        { id: 'b3-db-transactions-isolation', title: 'Transactions, ACID and isolation levels', summary: 'What each letter guarantees, the anomalies each isolation level permits, and PostgreSQL\'s documented behavior.', minutes: 20, status: 'planned' },
        { id: 'b3-db-mvcc-locking', title: 'MVCC, row locks and deadlocks', summary: 'Row versions and snapshots, explicit locking, lock ordering and how deadlocks are detected.', minutes: 20, status: 'planned' },
        { id: 'b3-tx-wal-durability', title: 'Write-ahead logging and durability', summary: 'Log before data, fsync, checkpoints and crash recovery; what synchronous_commit trades away.', minutes: 14, status: 'planned' },
      ],
    },
    {
      id: 'b3-m5-schema-design',
      number: 5,
      title: 'Schema design',
      summary: 'Normalization, deliberate denormalization, constraints and migrations that do not take the site down.',
      concepts: ['Functional dependency', '1NF/2NF/3NF', 'Denormalization', 'Constraints', 'Surrogate vs natural keys', 'Soft delete', 'Online migrations', 'Expand/contract'],
      dependsOn: ['b3-m1-relational-model', 'b3-m3-indexes', 'l5-m19-migrations'],
      lessons: [
        { id: 'b3-schema-normalization', title: 'Normalization and denormalization', summary: 'Removing update anomalies, then trading them back for read speed with eyes open.', minutes: 16, status: 'planned' },
        { id: 'b3-schema-modeling', title: 'Modeling relationships and constraints', summary: 'One-to-many, many-to-many, polymorphic associations, keys and letting the database enforce invariants.', minutes: 14, status: 'planned' },
        { id: 'b3-schema-migrations', title: 'Zero-downtime schema migrations', summary: 'Expand/contract, backfills in batches, lock-aware DDL and rolling deploys across schema versions.', minutes: 14, status: 'planned' },
      ],
    },
    {
      id: 'b3-m6-scaling-databases',
      number: 6,
      title: 'Scaling databases',
      summary: 'Replication for reads and availability; partitioning and sharding for size and writes.',
      concepts: ['Streaming replication', 'Synchronous vs asynchronous replicas', 'Replication lag', 'Failover', 'Table partitioning', 'Hash vs range sharding', 'Shard key', 'Cross-shard queries'],
      dependsOn: ['b3-m4-transactions', 'b3-m5-schema-design'],
      lessons: [
        { id: 'b3-db-replication-sharding', title: 'Replication and sharding', summary: 'Leader/follower replication, lag and failover; splitting data across shards and what queries that breaks.', minutes: 20, status: 'planned' },
        { id: 'b3-scale-read-replicas', title: 'Read replicas in practice', summary: 'Routing reads, read-your-writes, monitoring lag, and why replicas do not scale writes.', minutes: 14, status: 'planned' },
        { id: 'b3-scale-partitioning', title: 'Table partitioning', summary: 'PostgreSQL declarative partitioning by range, list and hash; partition pruning and retention by dropping partitions.', minutes: 14, status: 'planned' },
      ],
    },
    {
      id: 'b3-m7-nosql',
      number: 7,
      title: 'Beyond relational',
      summary: 'Key-value, document, wide-column, graph and search stores: data models, guarantees and fit.',
      concepts: ['Key-value store', 'Document store', 'Wide-column store', 'Graph database', 'Inverted index', 'Access-pattern-first modeling', 'Polyglot persistence'],
      dependsOn: ['b3-m3-indexes', 'b3-m6-scaling-databases'],
      lessons: [
        { id: 'b3-nosql-families', title: 'Key-value, document, wide-column and graph stores', summary: 'Each data model, how it partitions, what it guarantees, and the queries it makes easy or impossible.', minutes: 18, status: 'planned' },
        { id: 'b3-nosql-search', title: 'Search engines and inverted indexes', summary: 'Tokenizing, inverted indexes, relevance scoring, and keeping a search index in sync with the source of truth.', minutes: 14, status: 'planned' },
        { id: 'b3-nosql-choosing', title: 'Choosing a data store', summary: 'A decision method from access patterns, consistency needs, scale and team skills — and why PostgreSQL is often enough.', minutes: 14, status: 'planned' },
      ],
    },
    {
      id: 'b3-m8-data-access',
      number: 8,
      title: 'Data access at scale',
      summary: 'Connection pooling and caching in front of the database.',
      concepts: ['Connection pool', 'Pool sizing', 'PgBouncer modes', 'Cache-aside', 'Write-through', 'TTL', 'Cache stampede', 'Redis data structures', 'Redis persistence'],
      dependsOn: ['b3-m6-scaling-databases', 'l5-m17-connection-pooling', 'l5-m22-redis'],
      lessons: [
        { id: 'b3-access-connection-pooling', title: 'Connection pooling', summary: 'Why connections are expensive, sizing pools with Little\'s law, and app-side vs PgBouncer pooling.', minutes: 14, status: 'planned' },
        { id: 'b3-access-redis-caching', title: 'Caching with Redis', summary: 'Cache-aside in front of PostgreSQL: keys, TTLs, invalidation on write and avoiding stampedes.', minutes: 16, status: 'planned' },
        { id: 'b3-access-redis-structures', title: 'Redis data structures and persistence', summary: 'Strings, hashes, sorted sets, streams; RDB vs AOF and what Redis does and does not guarantee.', minutes: 14, status: 'planned' },
      ],
    },
  ],
}
