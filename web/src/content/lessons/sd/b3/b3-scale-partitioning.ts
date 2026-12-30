import type { Lesson } from '../../../../types/content.ts'
import { fence, md } from './md.ts'

export const lesson: Lesson = {
  id: 'b3-scale-partitioning',
  moduleId: 'b3-m6-scaling-databases',
  title: 'Table partitioning',
  minutes: 30,
  objectives: [
    'Explain what declarative partitioning is, and how it differs from sharding across servers',
    'Choose between RANGE, LIST and HASH partitioning in PostgreSQL for a given access pattern',
    'Predict when partition pruning removes partitions at plan time, at execution time, or not at all',
    'Run retention and maintenance with ATTACH/DETACH/DROP instead of bulk DELETE, and know the locks each takes',
    'Implement partition routing, pruning and a retention planner in Go',
  ],
  skills: ['databases', 'scalability', 'performance'],
  glossary: ['sd-table-partitioning', 'sd-partition-key', 'sd-sharding', 'sd-hot-spot', 'sd-query-planner', 'sd-explain', 'sd-b-tree'],
  intro: md(
    "An `events` table that grows by 50 million rows a month eventually hurts in ways indexes cannot fix. Deleting last year's rows means a `DELETE` that touches hundreds of millions of tuples, bloats the table and floods the WAL. Indexes grow until their hot parts no longer fit in memory. `VACUUM` has to walk the whole table even though only this month's pages change.",
    "**Table partitioning** splits one logical table into several physical tables, the **partitions**, by the value of a **partition key**. Queries still say `SELECT ... FROM events`; the database routes each inserted row to the right partition and, for each query, skips partitions that cannot contain matching rows (**partition pruning**). Dropping a month becomes `DROP TABLE events_2025_01`: a metadata change instead of a mass delete.",
    "Partitioning happens **inside one server**. It does not add CPU, memory or disks, and it does not scale writes beyond one machine; that is sharding, covered in the previous lesson. Partitioning is about *manageability* and about letting queries and maintenance touch less data.",
  ),
  analogy: md(
    "A company keeps invoices in one filing cabinet per month instead of one giant cabinet. Looking for an invoice from March? Open only March's cabinet (pruning). Shredding everything older than seven years? Wheel out the old cabinets whole, instead of pulling folders one by one (dropping a partition). A new month gets a new cabinet before the first invoice arrives (creating partitions ahead of time).",
    "All the cabinets still stand in the same office, though. If the office is too small or the clerks are overloaded, more cabinets do not help: you need a second office (a shard). And asking \"all invoices for customer 42\" still means opening every cabinet, because they are organised by month, not by customer: the partition key decides which questions are cheap.",
  ),
  visual: {
    spec: { kind: 'dblab', props: { scenario: 'sharding' } },
    caption: md(
      "This **simulation** splits a table across shards by hash or by range. Partitioning uses exactly the same routing decision, just with all partitions on one server: range partitioning on an increasing key sends every new row to the last partition, a query that filters on the key touches one partition, and a query that does not fan out to all of them. Watch which shards (partitions) each query touches; for partitioning, the hot last range is usually what you *want*, because it keeps the active data small and cached.",
    ),
  },
  moreVisuals: [
    {
      spec: { kind: 'dblab', props: { scenario: 'data-growth' } },
      caption: md(
        "Grow the table and compare a sequential scan with an index lookup. A pruned query over one monthly partition behaves like a scan of a table one-twelfth the size, while an index lookup barely changes: B-tree height grows with the logarithm of the row count. That is why partitioning mostly helps **scans, bulk deletes and maintenance**, and rarely speeds up a well-indexed point lookup. Costs are **modelled** page counts, not measurements.",
      ),
    },
  ],
  internals: md(
    "### Declarative partitioning in PostgreSQL (documented behavior)",
    "You declare the strategy on the parent, then create partitions with bounds:",
    fence(`CREATE TABLE events (
  id         bigint GENERATED ALWAYS AS IDENTITY,
  tenant_id  bigint      NOT NULL,
  created_at timestamptz NOT NULL,
  payload    jsonb,
  PRIMARY KEY (id, created_at)          -- must include the partition key
) PARTITION BY RANGE (created_at);

CREATE TABLE events_2026_01 PARTITION OF events
  FOR VALUES FROM ('2026-01-01') TO ('2026-02-01');   -- lower bound inclusive, upper exclusive
CREATE TABLE events_2026_02 PARTITION OF events
  FOR VALUES FROM ('2026-02-01') TO ('2026-03-01');
CREATE TABLE events_default PARTITION OF events DEFAULT;`, 'sql'),
    "- **RANGE**: contiguous, non-overlapping ranges, typically by time. Bounds are `FROM` inclusive, `TO` exclusive, so `2026-02-01 00:00` lands in February.\n- **LIST**: explicit values per partition: `FOR VALUES IN ('eu', 'uk')`. Good for a small, stable set such as region or tier.\n- **HASH**: `FOR VALUES WITH (MODULUS 8, REMAINDER 3)`. Spreads keys evenly when there is no natural range; the parent cannot have a `DEFAULT` partition.\n- **DEFAULT** (range and list only) catches rows that fit no other partition. Without one, such an insert fails: `ERROR: no partition of relation \"events\" found for row`.\n- The parent stores no rows. Each partition is an ordinary table with its own heap, indexes, statistics and `VACUUM`. Partitions can themselves be partitioned (sub-partitioning).\n- An `UPDATE` that changes the partition key moves the row to the right partition (internally a delete plus an insert).",
    "### Indexes and constraints",
    "- `CREATE INDEX` on the parent creates a matching index on every partition, and on partitions created or attached later. The parent index is \"virtual\": the data lives in the per-partition indexes. There is **no global index** spanning partitions.\n- Therefore a `PRIMARY KEY` or `UNIQUE` constraint on a partitioned table **must include all partition key columns**: each partition's index can only enforce uniqueness within that partition, and the partitioning must guarantee the same key cannot appear in two partitions. You cannot have `UNIQUE (email)` on a table partitioned by `created_at`.\n- `CREATE INDEX CONCURRENTLY` is not supported on the partitioned parent. The documented workaround: `CREATE INDEX ... ON ONLY events` (created invalid), then `CREATE INDEX CONCURRENTLY` on each partition, then `ALTER INDEX ... ATTACH PARTITION` each one; the parent index becomes valid when all are attached.",
    "### Partition pruning",
    "The planner compares the `WHERE` clause with each partition's bounds and removes partitions that cannot match. It can also prune **during execution** for values unknown at plan time: parameters of a prepared statement (pruned at executor start; EXPLAIN shows `Subplans Removed: N`), values from a subquery, or the inner side of a parameterized nested loop (pruned per loop; pruned subplans show `(never executed)`). Pruning only works when the predicate is on the partition key in a form the planner can compare with the bounds; `enable_partition_pruning` (on by default) controls it.",
    "### Maintenance and locks",
    "- `DROP TABLE events_2025_01` or `ALTER TABLE events DETACH PARTITION events_2025_01` removes a month at once and avoids the `VACUUM` work of a bulk `DELETE`. Both take an `ACCESS EXCLUSIVE` lock on the parent. `DETACH PARTITION ... CONCURRENTLY` (PostgreSQL 14+) needs only `SHARE UPDATE EXCLUSIVE` on the parent, with restrictions (not in a transaction block, not with a default partition).\n- `CREATE TABLE ... PARTITION OF` takes `ACCESS EXCLUSIVE` on the parent; `ATTACH PARTITION` takes only `SHARE UPDATE EXCLUSIVE` on the parent but scans the new table to validate the bound while holding `ACCESS EXCLUSIVE` on it. A `CHECK` constraint matching the bound, added beforehand, lets PostgreSQL skip that scan. With a `DEFAULT` partition, it must also scan the default for rows that belong in the new partition.\n- The autovacuum daemon processes the partitions but **not the partitioned parent**, so the parent's statistics (used for queries spanning partitions) need a periodic manual `ANALYZE events`.",
    "### MySQL/InnoDB differs",
    "MySQL supports `RANGE`, `LIST`, `HASH` and `KEY` partitioning (plus `RANGE COLUMNS`/`LIST COLUMNS`), managed with `ALTER TABLE ... ADD / DROP / REORGANIZE / EXCHANGE PARTITION`. It has the same rule that every unique key, including the primary key, must use all columns of the partitioning expression, and InnoDB does not support foreign keys on partitioned tables. In PostgreSQL, partitions are separate tables you can query directly; in MySQL they are internal to one table.",
    "### Simplifications in the Go example",
    "Keys are integer day numbers instead of timestamps, partitions are kept in a sorted slice, and pruning only handles a single `lo <= key < hi` range. PostgreSQL also prunes for `=`, `IN`, `<`, `>`, multi-column keys and LIST/HASH bounds, and uses binary search over the bounds rather than a loop.",
  ),
  deepDive: md(
    "### Seeing pruning in EXPLAIN",
    fence(`EXPLAIN SELECT count(*) FROM events
 WHERE created_at >= '2026-02-10' AND created_at < '2026-02-20';
 Aggregate
   ->  Seq Scan on events_2026_02 events
         Filter: ((created_at >= '2026-02-10 ...') AND (created_at < '2026-02-20 ...'))

PREPARE q(timestamptz) AS SELECT * FROM events WHERE created_at = $1;
EXPLAIN EXECUTE q('2026-02-15');   -- with a generic plan
 Append
   Subplans Removed: 2
   ->  Seq Scan on events_2026_02 events_1
         Filter: (created_at = $1)`, 'text'),
    "The first plan lists only February: January and the default partition were pruned at plan time (the default can be skipped because the query range is fully covered by February's bounds). The second shows execution-time pruning: the plan was built for any value of `$1`, and the executor removed two subplans when it learned the value. Plans are illustrative and abbreviated.",
    "### Growing a hash-partitioned table without rewriting it",
    "Hash partitions do not all need the same modulus, as long as each modulus divides the next larger one. To go from 8 to 16 partitions you can detach one `MODULUS 8, REMAINDER 3` partition, create `MODULUS 16, REMAINDER 3` and `MODULUS 16, REMAINDER 11` in its place, and reload its rows; then repeat for the other seven at your own pace. Still data movement, but one-eighth at a time.",
    "### Partitionwise join and aggregate",
    "If two tables are partitioned identically (same key, same bounds), `enable_partitionwise_join` lets PostgreSQL join partition by partition, and `enable_partitionwise_aggregate` aggregates per partition. Both are off by default because they raise planning time and memory.",
    "### How many partitions?",
    "The PostgreSQL docs warn against both extremes: too few and indexes stay large with poor locality; too many and planning time and per-session memory grow, because each partition's metadata is loaded by every session that touches it. The planner handles up to a few thousand partitions fairly well **if** typical queries prune to a few. Monthly or daily partitions for time-series data, or a hash modulus in the tens, are common starting points; measure before going further.",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'A time-partitioned events table with automated retention',
        design: {
          nodes: [
            { id: 'client', kind: 'client', label: 'Clients', x: 80, y: 300 },
            { id: 'lb', kind: 'load-balancer', label: 'Load balancer', x: 220, y: 300, replicas: 2 },
            { id: 'api', kind: 'go-service', label: 'Events API (Go)', x: 380, y: 300, replicas: 3, config: { writes: 'INSERT INTO events (parent)' } },
            { id: 'db', kind: 'postgres', label: 'Postgres: events (RANGE by month)', x: 600, y: 300, replicas: 2, config: { partitions: 'events_2025_12 .. events_2026_04 + default', pk: '(id, created_at)' } },
            { id: 'cron', kind: 'worker', label: 'Partition maintenance job', x: 600, y: 110, config: { schedule: 'daily', creates: '3 months ahead', retention: '13 months' } },
            { id: 'archive', kind: 'object-storage', label: 'Archive bucket', x: 880, y: 110, config: { format: 'compressed COPY output' } },
            { id: 'mon', kind: 'monitoring', label: 'Monitoring', x: 880, y: 470 },
          ],
          edges: [
            { id: 'e1', from: 'client', to: 'lb', protocol: 'https' },
            { id: 'e0', from: 'lb', to: 'api', protocol: 'http' },
            { id: 'e2', from: 'api', to: 'db', protocol: 'sql', label: 'insert / range queries' },
            { id: 'e3', from: 'cron', to: 'db', protocol: 'sql', label: 'CREATE / DETACH partitions' },
            { id: 'e4', from: 'cron', to: 'archive', protocol: 's3', label: 'upload detached month' },
            { id: 'e5', from: 'db', to: 'mon', protocol: 'otlp', async: true, label: 'rows in default, partition sizes' },
          ],
          flows: [
            {
              id: 'f1', name: 'Dashboard: last 7 days for one tenant',
              steps: [
                { edge: 'e1', note: 'GET /tenants/42/events?since=7d' },
                { edge: 'e0' },
                { edge: 'e2', note: 'WHERE tenant_id = $1 AND created_at >= $2: pruning keeps only the current (and maybe previous) month; inside it, an index on (tenant_id, created_at) does the rest.' },
                { edge: 'e2', reverse: true, note: 'Rows from one or two small partitions whose indexes are hot in cache.' },
                { edge: 'e0', reverse: true },
                { edge: 'e1', reverse: true },
              ],
            },
            {
              id: 'f2', name: 'Nightly retention',
              steps: [
                { edge: 'e3', note: 'Create next months\' partitions before any row needs them, so inserts never fall into the default.' },
                { edge: 'e3', reverse: true },
                { edge: 'e3', note: 'DETACH PARTITION events_2024_12 CONCURRENTLY: the parent keeps serving reads and writes.' },
                { edge: 'e3', reverse: true, note: 'The detached month is now a standalone table.' },
                { edge: 'e4', note: 'Export the detached table to the archive, then DROP it: no DELETE, no VACUUM, no bloat.' },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "The application only ever talks to the parent table `events`; routing and pruning are the database's job. A small scheduled job owns the partition lifecycle: create ahead, detach and archive behind. Monitoring watches for rows landing in the default partition, which means the job fell behind. Everything runs on one PostgreSQL primary (plus a standby for availability): partitioning did not add capacity, it made the data manageable.",
    ),
  },
  tradeoffs: md(
    "Partitioning is not a default; it is a tool for specific problems, and it adds rules you must live with.",
    "- **When it pays off:** very large tables with a natural key most queries filter on (time, tenant, region); retention that deletes whole ranges; maintenance (`VACUUM`, `REINDEX`, backups of old data) that you want to do piece by piece; hot recent data with a cold tail.\n- **When it does not:** tables that fit comfortably in memory, workloads dominated by indexed point lookups that do not filter on the partition key, or queries that mostly span all partitions. Those queries get *slower*: an `Append` over N partitions and N index probes instead of one.\n- **RANGE vs LIST vs HASH.** RANGE fits time and retention, and concentrates writes in the newest partition (good for caching, but one partition takes all inserts). LIST fits small, stable categories, but skew is your problem (one big customer). HASH spreads evenly and fits no-natural-range keys like `tenant_id`, but gives up range pruning and easy retention.\n- **Uniqueness.** Unique constraints must include the partition key. A globally unique `email` on a table partitioned by date needs a separate lookup table or application logic.\n- **Partitioning vs sharding.** Partitioning keeps transactions, joins and constraints local and costs almost no application change; it does not scale writes or storage beyond one server. Sharding does, at the cost of cross-shard queries and transactions. Many teams partition first and shard (often by the same key) only when one machine is truly not enough.\n- **Partitioning vs a better index.** Before partitioning for speed, check whether a composite, partial or BRIN index on the time column already solves it. Partitioning is most clearly worth it for retention and maintenance.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"hash/fnv"
)

// Partition is one child table of a RANGE-partitioned parent.
// Like PostgreSQL, the lower bound is inclusive and the upper bound exclusive.
type Partition struct {
	Name     string
	From, To int // days since 2026-01-01, [From, To)
	Rows     int
}

type RangeTable struct {
	Parts   []*Partition
	Default *Partition // catches rows no partition accepts (nil = reject them)
}

// Route returns the partition a row with this key belongs to.
func (t *RangeTable) Route(key int) (*Partition, error) {
	for _, p := range t.Parts {
		if key >= p.From && key < p.To {
			return p, nil
		}
	}
	if t.Default != nil {
		return t.Default, nil
	}
	return nil, fmt.Errorf("no partition of relation \\"events\\" found for row (day=%d)", key)
}

// Prune returns the partitions a query WHERE day >= lo AND day < hi must scan.
func (t *RangeTable) Prune(lo, hi int) []string {
	var out []string
	for _, p := range t.Parts {
		if p.From < hi && lo < p.To { // the two half-open ranges overlap
			out = append(out, p.Name)
		}
	}
	// The default holds keys no other partition accepts, so it can be
	// skipped only when the explicit partitions cover all of [lo, hi).
	if t.Default != nil && !t.covers(lo, hi) {
		out = append(out, t.Default.Name)
	}
	return out
}

// covers reports whether the (sorted, adjacent) partitions span [lo, hi).
func (t *RangeTable) covers(lo, hi int) bool {
	cur := lo
	for _, p := range t.Parts {
		if p.From <= cur && cur < p.To {
			cur = p.To
		}
	}
	return cur >= hi
}

// hashPartition models PARTITION BY HASH ... (MODULUS n, REMAINDER r).
// PostgreSQL uses its own hash functions; FNV-1a here is only a stand-in.
func hashPartition(key string, modulus int) int {
	h := fnv.New32a()
	h.Write([]byte(key))
	return int(h.Sum32() % uint32(modulus))
}

func main() {
	t := &RangeTable{Parts: []*Partition{
		{Name: "events_2026_01", From: 0, To: 31},
		{Name: "events_2026_02", From: 31, To: 59},
		{Name: "events_2026_03", From: 59, To: 90},
	}}
	for day := 0; day < 90; day++ {
		for range 100 { // 100 events per day
			p, _ := t.Route(day)
			p.Rows++
		}
	}
	for _, p := range t.Parts {
		fmt.Printf("%s rows=%d\\n", p.Name, p.Rows)
	}
	if _, err := t.Route(95); err != nil {
		fmt.Println("ERROR:", err)
	}
	fmt.Println("Feb 10..Feb 20 scans", t.Prune(40, 51))
	fmt.Println("Jan 25..Feb 5  scans", t.Prune(24, 36))

	t.Default = &Partition{Name: "events_default"}
	p, _ := t.Route(95)
	fmt.Println("day 95 ->", p.Name)
	fmt.Println("Feb 10..Feb 20 scans", t.Prune(40, 51))
	fmt.Println("Mar 25..Apr 5  scans", t.Prune(83, 95))

	// Retention: dropping a partition is a metadata operation, not millions of DELETEs.
	dropped := t.Parts[0]
	t.Parts = t.Parts[1:]
	fmt.Printf("DROP %s removed %d rows at once\\n", dropped.Name, dropped.Rows)

	counts := make([]int, 4)
	for i := range 10000 {
		counts[hashPartition(fmt.Sprintf("user-%d", i), 4)]++
	}
	fmt.Println("hash MODULUS 4:", counts)
}`,
    expectedOutput: `events_2026_01 rows=3100
events_2026_02 rows=2800
events_2026_03 rows=3100
ERROR: no partition of relation "events" found for row (day=95)
Feb 10..Feb 20 scans [events_2026_02]
Jan 25..Feb 5  scans [events_2026_01 events_2026_02]
day 95 -> events_default
Feb 10..Feb 20 scans [events_2026_02]
Mar 25..Apr 5  scans [events_2026_03 events_default]
DROP events_2026_01 removed 3100 rows at once
hash MODULUS 4: [2501 2499 2499 2501]`,
  },
  walkthrough: [
    { lines: [8, 19], text: "A `Partition` is one child table with PostgreSQL's bound semantics: `From` inclusive, `To` exclusive. The table optionally has a `Default` partition, as with `CREATE TABLE ... PARTITION OF events DEFAULT`." },
    { lines: [21, 32], text: "`Route` is what happens on `INSERT`: find the partition whose range contains the key, else the default, else fail with PostgreSQL's wording. Every row lives in exactly one partition." },
    { lines: [34, 48], text: "`Prune` keeps a partition only if its half-open range overlaps the query's `[lo, hi)`. The default partition holds the keys no other partition accepts, so it can be skipped when the explicit partitions cover the whole query range." },
    { lines: [50, 59], text: "`covers` walks the sorted partitions, advancing `cur` while they are contiguous from `lo`. If it reaches `hi`, the query range has no gap that the default could hold." },
    { lines: [61, 67], text: "A stand-in for `PARTITION BY HASH ... (MODULUS n, REMAINDER r)`: hash the key and take the remainder. PostgreSQL uses its own type-specific hash functions, not FNV." },
    { lines: [69, 86], text: "Three monthly partitions receive 100 events per day; February has fewer rows because it has fewer days. An insert for day 95 fails: no partition accepts it and there is no default yet." },
    { lines: [87, 88], text: "A query for 10 to 20 February touches one partition; one spanning the month boundary touches two. This is plan-time pruning." },
    { lines: [90, 94], text: "After adding a default partition, day 95 is accepted. The February query still skips the default (fully covered), but a query reaching into April must scan it: once rows pile up in a default partition, every query near the edge pays for it." },
    { lines: [96, 99], text: "Retention by dropping a partition removes 3,100 rows in one metadata operation. The equivalent `DELETE` would stamp `xmax` on every row's tuple header, write WAL for each, and leave dead tuples for `VACUUM`." },
    { lines: [101, 105], text: "Hash partitioning spreads 10,000 keys almost exactly evenly across four partitions, but a range query on the key would now have to visit all four." },
  ],
  failureExperiment: {
    spec: { kind: 'dblab', props: { scenario: 'sharding' } },
    instructions: md(
      "The lab simulates shards, but the routing mistakes are the same ones you can make with partitions on one server.",
      "1. Choose **range** placement and run the write workload with increasing keys. **Expect:** all new rows go to the last range. For time partitions that is normal; the failure mode is when that last range does not exist yet (in PostgreSQL: inserts fail, or pile into the default partition).\n2. Run a query that filters on the key. **Expect:** it touches one shard: the equivalent of pruning to one partition.\n3. Run a query that does **not** filter on the key. **Expect:** it fans out to every shard. With partitions this is an `Append` over all of them, slower than the same query on an unpartitioned table with one index.\n4. Switch to **hash** placement and repeat step 2 with a range of keys instead of a single key. **Expect:** even spread of writes, but the range query now touches every shard.",
      "Takeaway: the partition key decides which queries prune. Before partitioning in PostgreSQL, run `EXPLAIN` on your top queries against a partitioned copy and check that each plan lists only the partitions you expect.",
    ),
  },
  production: md(
    "- **Create partitions ahead.** Run a scheduled job (cron, `pg_cron`, or the `pg_partman` extension) that creates partitions several periods ahead. Alert if any row lands in the default partition: `SELECT count(*) FROM events_default`.\n- **Keep the default partition empty or absent.** Rows in it slow down every `ATTACH`/`CREATE ... PARTITION OF` (it must be scanned) and defeat pruning near the edges. For time partitions, many teams prefer no default and loud insert failures.\n- **Retention:** `DETACH PARTITION ... CONCURRENTLY`, archive, then `DROP TABLE`. Plain `DROP` takes `ACCESS EXCLUSIVE` on the parent; keep it out of peak hours and set a `lock_timeout` so it fails fast instead of queueing every query behind it.\n- **Migrating an existing big table:** you cannot turn a table into a partitioned one in place. Common approach: create the partitioned table, attach the old table as one (historical) partition with a matching `CHECK` constraint to skip validation, and let new partitions take new data.\n- **Indexes:** create them on the parent for convenience, or with `ON ONLY` + per-partition `CONCURRENTLY` on live systems. Old, read-only partitions can be `CLUSTER`ed or given extra indexes cheaply.\n- **Statistics:** schedule `ANALYZE` on the parent; autovacuum handles the partitions but not the parent.\n- **From Go:** queries go to the parent, so application code rarely changes. Always pass the partition key in queries that should prune, as a typed parameter (`time.Time`, not a string), and keep it in the primary key you use for updates: `WHERE id = $1 AND created_at = $2`.",
  ),
  mistakes: [
    {
      title: 'Expecting a unique constraint that does not include the partition key',
      wrong: `CREATE TABLE users (
  id bigint, email text, created_at timestamptz,
  UNIQUE (email)
) PARTITION BY RANGE (created_at);`,
      right: `-- partition by something every unique key contains, or
-- enforce uniqueness in a separate unpartitioned table:
CREATE TABLE user_emails (email text PRIMARY KEY, user_id bigint NOT NULL);`,
      explanation: md(
        "PostgreSQL rejects it with an error explaining that the unique constraint must include all partitioning columns. There is no global index: each partition's index only sees its own rows, so the same email in two monthly partitions could not be detected. Either include the partition key (which changes the meaning of the constraint) or keep the uniqueness check in a small unpartitioned table.",
      ),
    },
    {
      title: 'Queries that cannot prune',
      wrong: `SELECT * FROM events WHERE date_trunc('day', created_at) = $1;
SELECT * FROM events WHERE id = $1;   -- partitioned by created_at`,
      right: `SELECT * FROM events WHERE created_at >= $1 AND created_at < $1 + interval '1 day';
SELECT * FROM events WHERE id = $1 AND created_at = $2;`,
      explanation: "Pruning compares the predicate on the **raw** partition key with the bounds. Wrapping the column in a function, or not mentioning it at all, makes the planner keep every partition: the query becomes an `Append` with one index probe per partition, slower than before partitioning. Rewrite as a range on the key, and carry the key along with ids.",
    },
    {
      title: 'Forgetting to create next month\'s partition',
      explanation: md(
        "On the first second of the new month every insert fails with:",
        fence(`ERROR:  no partition of relation "events" found for row
DETAIL:  Partition key of the failing row contains (created_at) = (2026-05-01 00:00:00+00).`, 'text'),
        "Or, with a default partition, rows silently pile up there and later block `CREATE TABLE ... PARTITION OF` because the default must be scanned and must not contain rows for the new range. Create partitions well ahead and alert on it.",
      ),
    },
    {
      title: 'Overlapping or off-by-one bounds in hand-written routing',
      wrong: `if day >= p.From && day <= p.To { // inclusive upper bound
	return p
}`,
      right: `if day >= p.From && day < p.To { // FROM inclusive, TO exclusive
	return p
}`,
      explanation: "PostgreSQL range bounds are half-open, which is why adjacent partitions can share a boundary value (`TO ('2026-02-01')` and `FROM ('2026-02-01')`) without overlapping. Code that mirrors the scheme (application-side routing, archive jobs, the pruning exercise below) must use the same convention, or midnight on the first of the month goes to the wrong partition.",
    },
  ],
  bestPractices: [
    "Partition for a reason you can name: retention, maintenance windows, or queries that prune. Measure first; a better index is often enough.",
    "Pick the partition key that your hottest queries and your retention policy both filter on; for event and log data that is almost always time.",
    "Automate partition creation ahead of time and alert on rows in the default partition.",
    "Retire data with DETACH (CONCURRENTLY) and DROP, never with large DELETEs, and set lock_timeout on maintenance DDL.",
    "Check pruning with EXPLAIN for your top queries, including prepared statements (look for Subplans Removed).",
    "Keep the partition count moderate (planning cost grows with partitions that survive pruning) and ANALYZE the parent periodically.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: "`events` is partitioned `BY RANGE (created_at)` with monthly partitions. Which query is most likely to scan **every** partition?",
      options: [
        "`SELECT * FROM events WHERE created_at >= '2026-03-01' AND created_at < '2026-03-08'`",
        "`SELECT * FROM events WHERE id = 123456`",
        "`SELECT count(*) FROM events WHERE created_at = $1` as a prepared statement",
        "`DELETE FROM events WHERE created_at < '2026-01-01'` with one partition per month before that date",
      ],
      answer: 1,
      explanation: "Without a predicate on the partition key, nothing can be pruned: the plan appends a probe of every partition. Option A prunes at plan time, option C at execution time (Subplans Removed), and option D only touches partitions whose range lies below the date (though dropping them would be far better than deleting).",
    },
    {
      kind: 'predict',
      prompt: "Partitions are `FROM (bounds[i]) TO (bounds[i+1])`, PostgreSQL-style. Which partition index does each key land in (-1 = none)?",
      code: `package main

import "fmt"

func main() {
	bounds := []int{0, 100, 200, 300} // partition i: FROM (bounds[i]) TO (bounds[i+1])
	for _, k := range []int{0, 99, 100, 299, 300} {
		p := -1
		for i := 0; i+1 < len(bounds); i++ {
			if k >= bounds[i] && k < bounds[i+1] {
				p = i
			}
		}
		fmt.Print(p, " ")
	}
	fmt.Println()
}`,
      answer: `0 0 1 2 -1`,
      explanation: "Lower bounds are inclusive and upper bounds exclusive: 99 is still in partition 0, 100 starts partition 1, and 300 is beyond the last partition's `TO`. In PostgreSQL that last insert would fail unless a `DEFAULT` partition exists.",
    },
    {
      kind: 'mcq',
      prompt: "Why must a `PRIMARY KEY` on a partitioned PostgreSQL table include the partition key columns?",
      options: [
        "Because primary keys are always hash-partitioned",
        "Because there is no global index: each partition's index only enforces uniqueness within that partition, so the partitioning itself must guarantee a key cannot appear in two partitions",
        "Because the planner cannot prune without a primary key",
        "It does not; that rule only applies to MySQL",
      ],
      answer: 1,
      explanation: "Indexes on a partitioned table are a set of per-partition indexes. Including the partition key makes duplicates across partitions impossible by construction. MySQL has the same rule for every unique key.",
    },
    {
      kind: 'mcq',
      prompt: "You must remove 400 million rows older than 13 months from a monthly-partitioned table on a live system. What is the best approach?",
      options: [
        "`DELETE FROM events WHERE created_at < now() - interval '13 months'` in one statement",
        "`DELETE` in batches of 10,000 rows with a sleep between batches",
        "`ALTER TABLE events DETACH PARTITION events_2025_10 CONCURRENTLY`, then archive and `DROP TABLE` the detached table",
        "`TRUNCATE events`",
      ],
      answer: 2,
      explanation: "Detaching and dropping is a metadata operation: no per-row WAL, no dead tuples, no VACUUM. `CONCURRENTLY` (PostgreSQL 14+) avoids the `ACCESS EXCLUSIVE` lock on the parent. Batched deletes are what you do *without* partitioning; `TRUNCATE` on the parent deletes everything.",
    },
  ],
  exercises: [
    {
      id: 'b3-part-prune-between',
      title: 'Pruning for BETWEEN with a default partition',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement `Prune(parts, def, lo, hi)`: return, in order, the names of the partitions that `WHERE key BETWEEN lo AND hi` must scan. Note that `BETWEEN` is **inclusive on both ends**, while partitions are half-open (`From <= key < To`), exactly like PostgreSQL range partitions.",
        "If `def` is not empty, it names a `DEFAULT` partition. Append it last, but **only** when the listed partitions leave some key in `[lo, hi]` uncovered (partitions are sorted and never overlap, but there may be gaps). Otherwise the default can be pruned too.",
      ),
      starter: `package main

import "fmt"

// Part is a RANGE partition with PostgreSQL bound semantics:
// FROM (From) TO (To) accepts From <= key < To.
type Part struct {
	Name     string
	From, To int
}

// Prune returns, in order, the names of the partitions that
// WHERE key BETWEEN lo AND hi (both ends inclusive) must scan.
// If def is not "", it names a DEFAULT partition: include it last, but only
// when the listed partitions do not cover every key in [lo, hi].
// parts is sorted by From and partitions do not overlap (gaps are allowed).
func Prune(parts []Part, def string, lo, hi int) []string {
	// TODO: keep partitions that overlap [lo, hi] (inclusive),
	// then add def only if some key in [lo, hi] is not covered.
	return nil
}

func main() {
	parts := []Part{{"p0", 0, 10}, {"p1", 10, 20}, {"p3", 30, 40}}
	fmt.Println(Prune(parts, "", 5, 10))
	fmt.Println(Prune(parts, "pdef", 12, 19))
	fmt.Println(Prune(parts, "pdef", 15, 35))
}`,
      solution: `package main

import "fmt"

// Part is a RANGE partition with PostgreSQL bound semantics:
// FROM (From) TO (To) accepts From <= key < To.
type Part struct {
	Name     string
	From, To int
}

// Prune returns, in order, the names of the partitions that
// WHERE key BETWEEN lo AND hi (both ends inclusive) must scan.
// If def is not "", it names a DEFAULT partition: include it last, but only
// when the listed partitions do not cover every key in [lo, hi].
// parts is sorted by From and partitions do not overlap (gaps are allowed).
func Prune(parts []Part, def string, lo, hi int) []string {
	var out []string
	for _, p := range parts {
		if p.From <= hi && lo < p.To {
			out = append(out, p.Name)
		}
	}
	cur := lo
	for _, p := range parts {
		if p.From <= cur && cur < p.To {
			cur = p.To
		}
	}
	if def != "" && cur <= hi {
		out = append(out, def)
	}
	return out
}

func main() {
	parts := []Part{{"p0", 0, 10}, {"p1", 10, 20}, {"p3", 30, 40}}
	fmt.Println(Prune(parts, "", 5, 10))
	fmt.Println(Prune(parts, "pdef", 12, 19))
	fmt.Println(Prune(parts, "pdef", 15, 35))
}`,
      hints: [
        "A half-open partition [From, To) overlaps the closed range [lo, hi] when From <= hi and lo < To. Check the case lo=5, hi=10 with partitions [0,10) and [10,20): both must be scanned.",
        "For the default: walk the sorted partitions with a cursor cur = lo; whenever a partition contains cur (From <= cur < To), jump cur to To.",
        "After the walk, the range is fully covered if cur > hi (every key up to and including hi was covered). Otherwise append the default.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"slices"
	"testing"
)

func TestPrune(t *testing.T) {
	parts := []Part{{"p0", 0, 10}, {"p1", 10, 20}, {"p3", 30, 40}}
	cases := []struct {
		def    string
		lo, hi int
		want   []string
	}{
		{"", 0, 9, []string{"p0"}},
		{"", 5, 10, []string{"p0", "p1"}}, // 10 is in p1: BETWEEN includes hi
		{"", 10, 19, []string{"p1"}},      // p0 holds keys < 10 only
		{"", 9, 9, []string{"p0"}},
		{"", 20, 29, nil}, // a gap with no default: nothing to scan
		{"", 15, 35, []string{"p1", "p3"}},
		{"pdef", 12, 19, []string{"p1"}},               // fully covered: default pruned
		{"pdef", 15, 35, []string{"p1", "p3", "pdef"}}, // the gap 20..29 may be in the default
		{"pdef", 39, 39, []string{"p3"}},
		{"pdef", 39, 40, []string{"p3", "pdef"}}, // 40 is above every bound
		{"pdef", -5, 0, []string{"p0", "pdef"}},
		{"pdef", 0, 19, []string{"p0", "p1"}},
	}
	for _, c := range cases {
		got := Prune(parts, c.def, c.lo, c.hi)
		if !slices.Equal(got, c.want) {
			t.Errorf("Prune(def=%q, BETWEEN %d AND %d) = %v, want %v", c.def, c.lo, c.hi, got, c.want)
		}
	}
}` },
      expectedOutputDescription: "`TestPrune` passes: boundary keys go to the right partition and the default is scanned only when a gap exists.",
    },
    {
      id: 'b3-part-retention',
      title: 'A partition maintenance planner',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "Write the planning half of a nightly partition job. `Maintain(parts, today, keepDays, aheadDays, width)` returns:",
        "- `drop`: names of partitions whose rows are **all** older than the retention window, i.e. `To <= today-keepDays`. A partition that still holds one day inside the window must stay.\n- `create`: new partitions of `width` days continuing after the last existing one, until the last partition's `To` is **greater than** `today+aheadDays`, so that inserts for every day up to `today+aheadDays` succeed.",
        "If `parts` is empty, start at the aligned window containing `today` (`today - today%width`). Days are integers; partition bounds are half-open.",
      ),
      starter: `package main

import "fmt"

// Part is a daily-numbered RANGE partition holding days From <= d < To.
type Part struct {
	From, To int
}

func (p Part) Name() string { return fmt.Sprintf("events_d%d", p.From) }

// Maintain plans one run of a partition-maintenance job.
//   - parts: existing partitions, sorted by From, contiguous, each \`width\` days
//     wide and aligned (From is a multiple of width).
//   - drop: every partition whose newest possible day is older than the
//     retention window, i.e. To <= today-keepDays. Never drop a partition that
//     still holds a day inside the window.
//   - create: new partitions, continuing after the last one, until the last
//     partition's To is greater than today+aheadDays (so inserts for
//     today..today+aheadDays never fail).
func Maintain(parts []Part, today, keepDays, aheadDays, width int) (drop []string, create []Part) {
	// TODO: collect partitions to drop (To <= today-keepDays), then
	// append partitions after the last one until To > today+aheadDays.
	return nil, nil
}

func main() {
	parts := []Part{{0, 7}, {7, 14}, {14, 21}, {21, 28}}
	drop, create := Maintain(parts, 26, 10, 7, 7)
	fmt.Println("drop:", drop)
	for _, p := range create {
		fmt.Println("create:", p.Name(), p.From, p.To)
	}
}`,
      solution: `package main

import "fmt"

// Part is a daily-numbered RANGE partition holding days From <= d < To.
type Part struct {
	From, To int
}

func (p Part) Name() string { return fmt.Sprintf("events_d%d", p.From) }

// Maintain plans one run of a partition-maintenance job.
//   - parts: existing partitions, sorted by From, contiguous, each \`width\` days
//     wide and aligned (From is a multiple of width).
//   - drop: every partition whose newest possible day is older than the
//     retention window, i.e. To <= today-keepDays. Never drop a partition that
//     still holds a day inside the window.
//   - create: new partitions, continuing after the last one, until the last
//     partition's To is greater than today+aheadDays (so inserts for
//     today..today+aheadDays never fail).
func Maintain(parts []Part, today, keepDays, aheadDays, width int) (drop []string, create []Part) {
	cutoff := today - keepDays
	for _, p := range parts {
		if p.To <= cutoff {
			drop = append(drop, p.Name())
		}
	}
	next := 0
	if len(parts) > 0 {
		next = parts[len(parts)-1].To
	} else {
		next = today - today%width
	}
	for next <= today+aheadDays {
		create = append(create, Part{next, next + width})
		next += width
	}
	return drop, create
}

func main() {
	parts := []Part{{0, 7}, {7, 14}, {14, 21}, {21, 28}}
	drop, create := Maintain(parts, 26, 10, 7, 7)
	fmt.Println("drop:", drop)
	for _, p := range create {
		fmt.Println("create:", p.Name(), p.From, p.To)
	}
}`,
      hints: [
        "Compute cutoff := today - keepDays once. A partition's newest day is To-1, so it is entirely old when To <= cutoff.",
        "Start next at the last partition's To (or the aligned start for an empty table) and append Part{next, next+width} while next <= today+aheadDays.",
        "Return nil slices when there is nothing to do: the tests compare with slices.Equal, which treats nil and empty the same.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"slices"
	"testing"
)

func names(ps []Part) []string {
	var out []string
	for _, p := range ps {
		out = append(out, p.Name())
	}
	return out
}

func TestMaintain(t *testing.T) {
	parts := []Part{{0, 7}, {7, 14}, {14, 21}, {21, 28}}
	cases := []struct {
		today, keep, ahead int
		wantDrop           []string
		wantCreate         []string
	}{
		// cutoff 16: p0 and p7 are entirely older; p14 still holds days 16..20. today+ahead = 33 -> p28 (to 35).
		{26, 10, 7, []string{"events_d0", "events_d7"}, []string{"events_d28"}},
		// cutoff 14: p7 holds days up to 13, all older than 14: drop. today+ahead = 30 -> need To > 30.
		{24, 10, 6, []string{"events_d0", "events_d7"}, []string{"events_d28"}},
		// cutoff 13: p7 still holds day 13, which is inside the window, so it stays.
		{23, 10, 4, []string{"events_d0"}, nil},
		// nothing old enough; last To 28 > 27 already, so nothing to create.
		{20, 30, 7, nil, nil},
		// exactly on the boundary: today+ahead = 28 must be insertable, so p28 is needed.
		{21, 30, 7, nil, []string{"events_d28"}},
	}
	for _, c := range cases {
		drop, create := Maintain(parts, c.today, c.keep, c.ahead, 7)
		if !slices.Equal(drop, c.wantDrop) {
			t.Errorf("today=%d keep=%d: drop = %v, want %v", c.today, c.keep, drop, c.wantDrop)
		}
		if got := names(create); !slices.Equal(got, c.wantCreate) {
			t.Errorf("today=%d ahead=%d: create = %v, want %v", c.today, c.ahead, got, c.wantCreate)
		}
		for _, p := range create {
			if p.To-p.From != 7 {
				t.Errorf("created %v with width %d, want 7", p, p.To-p.From)
			}
		}
	}
	// starting from an empty table: align to the window containing today.
	drop, create := Maintain(nil, 10, 5, 3, 7)
	if drop != nil || !slices.Equal(names(create), []string{"events_d7"}) {
		t.Errorf("empty table: drop=%v create=%v, want [] and [events_d7]", drop, names(create))
	}
}` },
      expectedOutputDescription: "`TestMaintain` passes, including the boundary days for retention and creation.",
    },
  ],
  realWorld: md(
    "- The **PostgreSQL documentation** (chapter 5, Table Partitioning) recommends partitioning when a table is so large that it exceeds the server's memory, and describes dropping or detaching partitions as far faster than bulk deletes and free of the `VACUUM` overhead they cause. Its best-practices section also warns that too many partitions raise planning time and memory.\n- The **[pg_partman](https://github.com/pgpartman/pg_partman)** extension automates exactly this lesson's maintenance job for PostgreSQL: creating time- or id-based partitions ahead and applying retention by detaching or dropping old ones.\n- **MySQL** documents `RANGE`, `LIST`, `HASH` and `KEY` partitioning and the rule that every unique key must include every column of the partitioning expression ([partitioning keys and unique keys](https://dev.mysql.com/doc/refman/8.4/en/partitioning-limitations-partitioning-keys-unique-keys.html)).\n- A common pattern in multi-tenant SaaS on PostgreSQL is **partition by time, index by tenant**: queries always include a time window, and tenant isolation is handled by `(tenant_id, created_at)` indexes inside each partition. When a single server is no longer enough, the same table is then sharded by tenant (for example with the Citus extension), and each shard keeps its time partitions.",
  ),
  goConnection: {
    lessons: ['l2-slices-package', 'l2-structs', 'l2-methods-receivers', 'l3-table-tests', 'l3-time-basics', 'l5-postgresql', 'l5-migrations'],
    note: md(
      "Partition routing and pruning are interval arithmetic over a sorted slice of structs. The half-open convention (`From <= k < To`) is the same one Go uses for slice expressions `s[lo:hi]`, and for the same reason: adjacent ranges share boundaries without overlapping, and lengths are just `To - From`.",
      "In a real service the database does the routing; your Go code passes the partition key as a typed parameter (`time.Time`) so pruning works, and your maintenance job runs DDL from a migration tool or a scheduled command (`l5-migrations`). Table tests (`l3-table-tests`) are the natural way to pin down boundary cases like midnight on the first of the month.",
    ),
  },
  summary: [
    "Partitioning splits one logical table into per-key physical tables on the same server; it improves manageability and pruned scans, not raw capacity.",
    "PostgreSQL supports RANGE, LIST and HASH partitioning; range bounds are FROM inclusive, TO exclusive; DEFAULT exists for range and list only.",
    "Pruning removes partitions at plan time or at execution time, but only for predicates on the raw partition key.",
    "There is no global index: unique constraints must include the partition key, in PostgreSQL and in MySQL.",
    "Retention by DETACH (CONCURRENTLY) and DROP replaces mass DELETEs; create future partitions ahead and keep the default partition empty.",
  ],
  furtherReading: [
    { title: 'PostgreSQL: Table partitioning', url: 'https://www.postgresql.org/docs/current/ddl-partitioning.html', kind: 'official' },
    { title: 'PostgreSQL: Partition pruning', url: 'https://www.postgresql.org/docs/current/ddl-partitioning.html#DDL-PARTITION-PRUNING', kind: 'official' },
    { title: 'PostgreSQL: Partition maintenance', url: 'https://www.postgresql.org/docs/current/ddl-partitioning.html#DDL-PARTITIONING-DECLARATIVE-MAINTENANCE', kind: 'official' },
    { title: 'PostgreSQL: Best practices for declarative partitioning', url: 'https://www.postgresql.org/docs/current/ddl-partitioning.html#DDL-PARTITIONING-DECLARATIVE-BEST-PRACTICES', kind: 'official' },
    { title: 'PostgreSQL: CREATE TABLE (PARTITION OF, hash modulus)', url: 'https://www.postgresql.org/docs/current/sql-createtable.html', kind: 'official' },
    { title: 'MySQL 8.4: Partitioning', url: 'https://dev.mysql.com/doc/refman/8.4/en/partitioning.html', kind: 'official' },
    { title: 'pg_partman: partition management extension', url: 'https://github.com/pgpartman/pg_partman', kind: 'repo' },
  ],
  thinking: {
    model: 'Partitioning cuts one big table into labelled drawers on the same server, sorted by a key. It pays off when queries name the drawer (pruning) and when you can throw a whole drawer away (retention); a query that does not mention the key opens every drawer.',
    questions: [
      'What do almost all queries filter on, and is that the partition key?',
      'Is the goal faster pruned scans, cheap retention, or smaller indexes, rather than raw capacity?',
      'Do I need a unique constraint that does not include the partition key?',
      'Who creates future partitions, and what happens to a row that has no partition to land in?',
      'What locks do ATTACH, DETACH and DROP take on a busy table?',
    ],
    approach: [
      'List the hot queries and the retention policy; the key appears in nearly every WHERE clause, and retention follows it.',
      'Choose RANGE for time or ordered ids, LIST for a small known set, HASH to spread evenly with no natural range.',
      'Pick a partition size that keeps the count manageable, often per day, week or month for time data.',
      'Check with EXPLAIN that hot queries prune, and that predicates use the raw key, not a function of it.',
      'Automate creating partitions ahead of time, alert if the default partition gains rows, and retire old data with DETACH then DROP.',
    ],
    rulesOfThumb: [
      'Partition for manageability and pruning, not because a table feels big; a well-indexed large table is often fine.',
      'Thousands of partitions slow planning; keep the count sensible.',
      'Unique constraints must include the partition key; plan identity around that.',
      'Dropping a partition is near-instant; deleting millions of rows is not.',
    ],
    misconceptions: [
      { myth: 'Partitioning a table is the same as sharding it.', reality: 'Partitions live on one server; it helps manageability and scans but not CPU, memory or write capacity beyond that server.' },
    ],
    models: ['read-write-ratio', 'data-outlives-code', 'simplest-thing-then-evolve'],
  },
}
