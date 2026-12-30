import type { Lesson } from '../../../../types/content.ts'
import { fence, md } from './md.ts'

export const lesson: Lesson = {
  id: 'b3-exec-explain',
  moduleId: 'b3-m2-query-execution',
  title: 'Reading EXPLAIN plans',
  minutes: 25,
  objectives: [
    'Read a PostgreSQL plan tree bottom-up and say what each node does',
    'Interpret cost=startup..total, rows and width, and know that costs are planner units, not milliseconds',
    'Use EXPLAIN ANALYZE fields (actual time, rows, loops, Rows Removed by Filter, Buffers) and multiply per-loop values by loops',
    'Spot the usual culprits: large estimate errors, a nested loop with many loops, sorts or hashes spilling to disk',
    'Read MySQL EXPLAIN output well enough to translate the same ideas',
  ],
  skills: ['databases', 'performance', 'production'],
  glossary: ['sd-explain', 'sd-query-planner', 'sd-buffer-pool', 'sd-b-tree'],
  intro: md(
    "`EXPLAIN` shows the plan the planner chose; `EXPLAIN ANALYZE` also **runs** the query and reports what actually happened at every node. Together they answer the only questions that matter when a query is slow: *what did the database do, how much work was it, and where did the planner's expectations differ from reality?*",
    "The output looks dense, but it has a small vocabulary: a tree of nodes, each with an estimate (`cost`, `rows`, `width`) and, under ANALYZE, a measurement (`actual time`, `rows`, `loops`, plus optional `Buffers`). Learn to read those few fields and almost every slow query explains itself.",
    "This lesson builds on *Parse, plan, execute*: there you saw how the planner chooses; here you read its choice and check it against reality.",
  ),
  analogy: md(
    "An EXPLAIN plan is a recipe card; EXPLAIN ANALYZE is the same card with a kitchen timer and a tally of ingredients used, written next to every step. The card said \"chop 10 onions\" (estimated rows); the tally says you chopped 500 (actual rows). The step that took the most time, or where the tally differs most from the card, is where dinner went wrong.",
    "And if a step says \"repeat for each guest\" (loops), the time written next to it is for *one* guest. Multiply before you blame it.",
  ),
  visual: {
    spec: { kind: 'dblab', props: { scenario: 'sql-execution' } },
    caption: md(
      "Every guided step in this lab runs `EXPLAIN ANALYZE`. Read each plan as a tree: indented nodes (`->`) are children that feed rows to their parent. Each line shows the estimate (`cost`, `rows`, and the lab's own `pages≈`) and the measurement (`actual rows`, `pages`, `loops`). This is a **simulation**: costs are a toy page-count model, and the lab reports totals across loops where PostgreSQL reports per-loop averages (see below).",
    ),
  },
  internals: md(
    "### Reading the tree",
    "A plan is printed top-down but executes bottom-up: leaf nodes (scans) produce rows, and each parent consumes its children's rows. The top node's numbers include all the work below it. Read it in two passes: first the shape (which scans, which joins, any Sort or Hash), then the numbers.",
    "### The estimate: `(cost=0.29..8.30 rows=1 width=36)`",
    "- **cost=startup..total** in the planner's arbitrary units (one sequential page read = 1.0 by default), not milliseconds. *Startup* is the cost before the first row can be emitted (large for Sort and hash builds); *total* is the cost to emit every row. A parent's cost includes its children's.\n- **rows**: estimated rows emitted by this node *per execution* (per loop).\n- **width**: estimated average row size in bytes.",
    "### The measurement: `(actual time=0.004..0.005 rows=1.00 loops=500)`",
    "- **actual time=first..last** in **milliseconds**: time to the first row and to the last row, for one execution, including children.\n- **rows**: actual rows emitted, **averaged per loop**. Since PostgreSQL 18 these are shown with two decimals (`rows=0.25`), so small averages are no longer rounded to 0.\n- **loops**: how many times the node ran. The inner side of a nested loop runs once per outer row; parallel workers also add loops. PostgreSQL's documentation is explicit: multiply time and rows by `loops` to get totals.",
    "### Extra lines under a node",
    "- `Filter:` a condition checked on every row produced, and `Rows Removed by Filter:` how many failed it. A large number here means the scan read rows it threw away: a candidate for an index.\n- `Index Cond:` the part of the predicate used to **search** the index (good). A `Filter` under an index scan is checked after fetching.\n- `Heap Fetches:` under an Index Only Scan, how many rows still needed a heap visit because the page was not all-visible (VACUUM fixes that).\n- `Buffers: shared hit=… read=… dirtied=… written=…`: 8 kB pages found in PostgreSQL's buffer cache (*hit*), read from the OS or disk (*read*), modified, or written out. Counts are cumulative: a parent includes its children. Since PostgreSQL 18, `EXPLAIN ANALYZE` includes `BUFFERS` automatically; on older versions write `EXPLAIN (ANALYZE, BUFFERS)`.\n- `Sort Method: quicksort Memory: 74kB` vs `external merge Disk: 10240kB`; `Batches:` greater than 1 on a Hash: the operation did not fit in `work_mem` and spilled to temporary files.\n- `Planning Time` and `Execution Time` at the bottom: the whole statement. Execution time excludes sending rows to the client.",
    "### What EXPLAIN ANALYZE costs",
    "It really executes the statement. `EXPLAIN ANALYZE DELETE ...` deletes rows, so wrap data-modifying statements in `BEGIN; ... ROLLBACK;`. Timing every row adds overhead on some platforms; `EXPLAIN (ANALYZE, TIMING OFF)` keeps row counts and drops per-node timing.",
    "### MySQL (8.0 and later)",
    "Classic MySQL `EXPLAIN` prints a table with one row per table access: `type` (from best to worst roughly `const`, `eq_ref`, `ref`, `range`, `index`, `ALL` = full scan), `key` (the index chosen), `rows` (estimated rows examined), `filtered` (estimated % kept) and `Extra` (`Using index` = covering, `Using filesort`, `Using temporary`). `EXPLAIN FORMAT=TREE` (8.0.16+) prints a plan tree, and `EXPLAIN ANALYZE` (8.0.18+) runs the query and adds `(actual time=first..last rows=N loops=N)`. MySQL documents its actual time as an average per loop when a node runs several times, so multiply by `loops` there too. Because InnoDB tables are clustered on the primary key, `Using index` on a secondary index means the query was answered from the secondary index entries, which also contain the primary-key columns.",
  ),
  deepDive: md(
    "### A worked plan (illustrative)",
    "The output below is **illustrative**, written to be consistent with PostgreSQL 18's format and cost model, not captured from a benchmark. The query finds customers with refunded orders; the planner believes refunds are rare.",
    fence(`EXPLAIN (ANALYZE, BUFFERS)
SELECT c.name, o.total
FROM orders o JOIN customers c ON c.id = o.customer_id
WHERE o.status = 'refunded';

 Nested Loop  (cost=0.29..1958.00 rows=10 width=40) (actual time=0.031..17.940 rows=500.00 loops=1)
   Buffers: shared hit=2041 read=84
   ->  Seq Scan on orders o  (cost=0.00..1875.00 rows=10 width=12) (actual time=0.015..14.902 rows=500.00 loops=1)
         Filter: (status = 'refunded'::text)
         Rows Removed by Filter: 99500
         Buffers: shared hit=541 read=84
   ->  Index Scan using customers_pkey on customers c  (cost=0.29..8.30 rows=1 width=36) (actual time=0.004..0.005 rows=1.00 loops=500)
         Index Cond: (id = o.customer_id)
         Buffers: shared hit=1500
 Planning Time: 0.190 ms
 Execution Time: 18.112 ms`, 'text'),
    "How to read it:",
    "1. **Shape**: a nested loop; the outer side is a sequential scan of `orders`, the inner side an index lookup per order.\n2. **Estimate vs actual**: the Seq Scan expected 10 rows and produced 500, a 50x underestimate. Everything above it was planned for 10 rows.\n3. **Loops**: the inner Index Scan ran 500 times at about 0.005 ms each: about 2.5 ms and 1,500 buffer hits in total (3 pages per lookup).\n4. **Where the time went**: about 15 ms in the Seq Scan, which read all 625 pages of `orders` to keep 0.5% of the rows (`Rows Removed by Filter: 99500`).\n5. **Fixes in order of preference**: refresh or improve statistics so the estimate is right; add a partial or regular index on `status` so the scan reads only matching rows; only then consider rewriting the query.",
    "### Other nodes you will meet",
    fence(`Bitmap Heap Scan on orders  (...)
  Recheck Cond: (customer_id = 42)
  Heap Blocks: exact=37               <- heap pages visited, each once
  ->  Bitmap Index Scan on orders_customer_idx  (...)

Hash Join  (...)
  Hash Cond: (o.customer_id = c.id)
  ->  Seq Scan on orders o  (...)
  ->  Hash  (...)
        Buckets: 16384  Batches: 1  Memory Usage: 900kB   <- Batches > 1 means it spilled

Sort  (...)
  Sort Key: created_at DESC
  Sort Method: external merge  Disk: 10240kB             <- did not fit in work_mem

Gather  (...)
  Workers Planned: 2
  Workers Launched: 2                <- parallel query; per-node loops include workers`, 'text'),
    "Fields shown are real PostgreSQL field names; the numbers are illustrative.",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Getting real plans out of production',
        design: {
          nodes: [
            { id: 'api', kind: 'go-service', label: 'API (Go)', x: 150, y: 300, replicas: 3 },
            { id: 'db', kind: 'postgres', label: 'PostgreSQL', x: 450, y: 300, replicas: 2, config: { extensions: 'pg_stat_statements, auto_explain', 'auto_explain.log_min_duration': '500ms' } },
            { id: 'logs', kind: 'worker', label: 'Log shipper', x: 700, y: 180 },
            { id: 'mon', kind: 'monitoring', label: 'Dashboards & alerts', x: 880, y: 300 },
          ],
          edges: [
            { id: 'e1', from: 'api', to: 'db', protocol: 'sql', label: 'queries' },
            { id: 'e2', from: 'db', to: 'logs', protocol: 'tcp', async: true, label: 'slow plans in server log' },
            { id: 'e3', from: 'logs', to: 'mon', protocol: 'otlp', async: true },
            { id: 'e4', from: 'db', to: 'mon', protocol: 'sql', async: true, label: 'scrape pg_stat_statements' },
          ],
          flows: [
            {
              id: 'f1', name: 'A query becomes slow',
              steps: [
                { edge: 'e1', note: 'A query that used to take 5 ms now takes 2 s after a data change flipped its plan.' },
                { edge: 'e2', note: 'auto_explain logs its plan, with actual rows, because it crossed log_min_duration.' },
                { edge: 'e3', note: 'The plan lands next to the latency graph, so you see the plan that actually ran.' },
                { edge: 'e4', note: 'pg_stat_statements shows total and mean time for the normalised query: is it the top consumer?' },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "Running `EXPLAIN ANALYZE` by hand on a laptop copy shows *a* plan, not necessarily the one production used: data volume, statistics and settings differ. `auto_explain` logs the plan of slow statements as they run, and `pg_stat_statements` ranks queries by total time so you fix the ones that matter. Both ship with PostgreSQL as contrib modules; `auto_explain.log_analyze` adds per-node timing overhead to every statement, so enable it with care.",
    ),
  },
  tradeoffs: md(
    "- **EXPLAIN vs EXPLAIN ANALYZE.** Plain `EXPLAIN` is free and safe but only shows beliefs. `ANALYZE` shows reality but runs the query (side effects, full cost) and adds timing overhead.\n- **Lab copy vs production.** A small or freshly loaded copy can produce a completely different plan. Test on production-sized data with production statistics, or capture plans in production with `auto_explain`.\n- **Timing on vs off.** Per-node timing is the most useful field and the most expensive to collect; `TIMING OFF` keeps row counts accurate with less overhead when you only need estimates vs actuals.\n- **Fix the estimate vs force the plan.** Disabling a node type for a session (`SET enable_nestloop = off`) is a great *diagnostic* (is the alternative plan actually faster?) and a poor permanent fix. Better statistics or indexes keep working as data changes.\n- **Text vs JSON format.** Text is for humans; `FORMAT JSON` is stable to parse, which is what you want when logging plans from a service or feeding a visualiser.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"strings"
)

// Node is one instrumented plan node. Like EXPLAIN ANALYZE, it counts how
// many times it was started (loops) and how many rows it produced in total.
type Node struct {
	Label    string
	EstRows  float64 // planner's estimate, per loop
	loops    int
	rows     int
	Children []*Node
}

func (n *Node) start() { n.loops++ }
func (n *Node) emit()  { n.rows++ }

// print renders the tree the way PostgreSQL does: actual rows are the
// AVERAGE per loop, so multiply by loops to get the total.
func (n *Node) print(depth int) {
	pad := strings.Repeat("      ", depth)
	arrow := ""
	if depth > 0 {
		arrow = "->  "
	}
	perLoop := 0
	if n.loops > 0 {
		perLoop = n.rows / n.loops
	}
	fmt.Printf("%s%s%s  (rows=%.0f) (actual rows=%d loops=%d)\\n", pad, arrow, n.Label, n.EstRows, perLoop, n.loops)
	for _, c := range n.Children {
		c.print(depth + 1)
	}
}

type Order struct{ ID, CustomerID, Status int }

func main() {
	// 10,000 orders; status 3 ("refunded") is assumed rare by the planner
	// (estimate 10 rows) but after a bad deploy 500 orders have it.
	var orders []Order
	for i := 1; i <= 10_000; i++ {
		status := 1
		if i%20 == 0 {
			status = 3
		}
		orders = append(orders, Order{ID: i, CustomerID: i%1000 + 1, Status: status})
	}
	customers := map[int]string{} // stands in for an index on customers.id
	for id := 1; id <= 1000; id++ {
		customers[id] = fmt.Sprintf("cust%d", id)
	}

	scan := &Node{Label: "Seq Scan on orders  Filter: (status = 3)", EstRows: 10}
	look := &Node{Label: "Index Scan using customers_pkey on customers", EstRows: 1}
	join := &Node{Label: "Nested Loop", EstRows: 10, Children: []*Node{scan, look}}

	// Execute: SELECT ... FROM orders o JOIN customers c ON c.id = o.customer_id
	//          WHERE o.status = 3
	join.start()
	scan.start()
	removed := 0
	for _, o := range orders {
		if o.Status != 3 {
			removed++
			continue
		}
		scan.emit()
		look.start() // the inner side runs once per outer row
		if _, ok := customers[o.CustomerID]; ok {
			look.emit()
			join.emit()
		}
	}

	join.print(0)
	fmt.Printf("Rows Removed by Filter: %d\\n", removed)
	fmt.Printf("inner index lookups: %d (estimated %.0f)\\n", look.loops, scan.EstRows)
}`,
    expectedOutput: `Nested Loop  (rows=10) (actual rows=500 loops=1)
      ->  Seq Scan on orders  Filter: (status = 3)  (rows=10) (actual rows=500 loops=1)
      ->  Index Scan using customers_pkey on customers  (rows=1) (actual rows=1 loops=500)
Rows Removed by Filter: 9500
inner index lookups: 500 (estimated 10)`,
  },
  walkthrough: [
    { lines: [8, 19], text: "Each `Node` is a plan node instrumented the way `EXPLAIN ANALYZE` instruments real ones: `start` counts executions (loops), `emit` counts rows produced. `EstRows` is what the planner predicted *per loop*." },
    { lines: [21, 37], text: "`print` renders the tree like PostgreSQL: children indented with `->`, and actual rows reported as the **per-loop average** (`rows / loops`), so they are comparable with the per-loop estimate." },
    { lines: [41, 55], text: "The data: 10,000 orders of which 500 have status 3, while the planner was told (by stale statistics, say) to expect 10. A map stands in for the primary-key index on customers." },
    { lines: [57, 59], text: "The plan the planner picked for 10 rows: a nested loop, with the orders scan outside and an index lookup inside. Sensible for 10 rows." },
    { lines: [61, 77], text: "Execution: the scan reads every order, discards 9,500 (`Rows Removed by Filter`), and for each of the 500 survivors restarts the inner index lookup. That restart is a new **loop**." },
    { lines: [79, 81], text: "The output shows the classic pattern: the scan estimated 10 and produced 500 (a 50x misestimate), and the inner node shows `rows=1 loops=500`. Read naively, the inner side did one row of work; multiplied out, it did 500 lookups, 50 times more than planned." },
  ],
  failureExperiment: {
    spec: { kind: 'dblab', props: { scenario: 'sql-execution' } },
    instructions: md(
      "Diagnose a bad join from its plan, then fix it. Run these in the lab (it has 2,000 `users` and 3,000 `orders`, with no index on `orders.user_id` yet).",
      "1. `EXPLAIN ANALYZE SELECT u.name, o.amount FROM users u JOIN orders o ON o.user_id = u.id WHERE u.city = 'Oslo'`. **Expect:** a Nested Loop whose outer side is `Seq Scan on orders o` (3,000 rows) and whose inner side is `Index Scan using users_pkey` with `loops=3000` and `Filter: (u.city = 'Oslo')`. The join estimated `rows=3000` but produced 375: the lab's planner did not account for the filter on the inner side. Note the total `pages` (over 12,000).\n2. Ask: which side should be outside? Only 250 users live in Oslo, but there is no index to go from a user to their orders.\n3. `CREATE INDEX orders_user ON orders (user_id)` and rerun step 1. **Expect:** the plan flips: `Seq Scan on users u` with `Filter` and `Rows Removed by Filter: 1750` outside, `Index Scan using orders_user` inside with `loops=250`, and about a tenth of the pages.\n4. Run `EXPLAIN ANALYZE SELECT name FROM users ORDER BY age DESC LIMIT 5`. **Expect:** `Limit` over `Sort` over `Seq Scan`; the Sort consumed all 2,000 rows to return 5.",
      "**Lab vs PostgreSQL:** the lab prints *totals* across loops (`actual rows=375 ... loops=3000`); PostgreSQL prints *per-loop averages* (on PostgreSQL 18 that inner node would show a fractional average of about 0.12 rows per loop, with `loops=3000`). Same information, different arithmetic: always check which one you are reading.",
    ),
  },
  production: md(
    "- **Start from `pg_stat_statements`**, sorted by `total_exec_time`: a 2 ms query run a million times an hour matters more than a 3 s report run once a day.\n- **Capture real plans** with `auto_explain` (`auto_explain.log_min_duration`, optionally `log_analyze` and `log_buffers`); set the threshold high enough that logging overhead stays small.\n- **Never run `EXPLAIN ANALYZE` on writes outside a transaction** you will roll back, and be careful running it on a primary under load: it executes the full query.\n- **Look at buffers, not only time.** Time varies with cache warmth; `shared read` vs `shared hit` tells you whether a run was cold, and total buffers measure work independent of cache state.\n- **Compare estimate and actual per node.** A misestimate of 10x or more at a low node often explains a bad join choice above it. Fix with `ANALYZE`, a higher statistics target for the column, or extended statistics.\n- **Use `FORMAT JSON`** when collecting plans from Go services or logs; parse with `encoding/json` and alert on patterns (Seq Scan on a big table, spilled sorts).",
  ),
  mistakes: [
    {
      title: 'Reading actual rows and time without multiplying by loops',
      wrong: `->  Index Scan using customers_pkey on customers
      (actual time=0.004..0.005 rows=1.00 loops=40000)
-- "only 0.005 ms, not the problem"`,
      right: `-- 0.005 ms x 40,000 loops = 200 ms, and 40,000 rows in total:
-- this node is most of the query's time.`,
      explanation: "PostgreSQL reports actual time and rows as per-execution averages so they line up with the per-execution estimates. A cheap inner node repeated tens of thousands of times is a common hidden cost of nested loops.",
    },
    {
      title: 'Treating cost as milliseconds',
      wrong: `Seq Scan on events  (cost=0.00..458.00 rows=10000 width=244)
-- "this takes 458 ms"`,
      right: `-- cost is in planner units (seq_page_cost = 1.0 per page by default).
-- For time, run EXPLAIN ANALYZE and read actual time.`,
      explanation: "Costs only compare alternative plans for the same query under the same settings. Their relationship to wall-clock time depends on hardware, caching and configuration.",
    },
    {
      title: 'Running EXPLAIN ANALYZE on a write in production',
      wrong: `EXPLAIN ANALYZE DELETE FROM sessions WHERE expires_at < now();`,
      right: `BEGIN;
EXPLAIN ANALYZE DELETE FROM sessions WHERE expires_at < now();
ROLLBACK;`,
      explanation: "ANALYZE executes the statement for real: the rows are deleted (and triggers fire). Inside a transaction that you roll back, you get the measurement without keeping the effect, though the statement still takes its locks and does its I/O while it runs.",
    },
    {
      title: 'Judging a plan from a tiny development database',
      explanation: "With 100 rows every table fits in one or two pages, so the planner rightly picks sequential scans and nested loops everywhere. The same query on 50 million rows gets a different plan. Load realistic volumes (or copy production statistics) before concluding that an index is \"not used\".",
    },
  ],
  bestPractices: [
    "Use `EXPLAIN (ANALYZE, BUFFERS)` (BUFFERS is implicit from PostgreSQL 18) on production-like data, and read the tree bottom-up.",
    "Compare estimated and actual rows at every node; the lowest large misestimate is usually the root cause.",
    "Multiply per-loop time and rows by `loops` before deciding which node is expensive.",
    "Look for `Rows Removed by Filter` on big scans, `Sort Method: external merge`, and hash `Batches` above 1.",
    "Capture production plans with `auto_explain` and rank queries with `pg_stat_statements` rather than guessing.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: "An inner node reports `actual time=0.004..0.005 rows=1.00 loops=2000`. What total time and total rows did it account for?",
      code: `package main

import "fmt"

func main() {
	// From EXPLAIN ANALYZE (PostgreSQL), the inner side of a nested loop:
	//   ->  Index Scan using customers_pkey on customers
	//         (cost=0.29..8.30 rows=1 width=40)
	//         (actual time=0.004..0.005 rows=1.00 loops=2000)
	perLoopMs, rowsPerLoop, loops := 0.005, 1.0, 2000
	fmt.Printf("%.1f ms, %.0f rows\\n", perLoopMs*float64(loops), rowsPerLoop*float64(loops))
}`,
      answer: `10.0 ms, 2000 rows`,
      explanation: "Actual time and rows are per loop. 0.005 ms per execution times 2,000 executions is 10 ms, and one row each gives 2,000 rows. The node looks trivial until you multiply.",
    },
    {
      kind: 'mcq',
      prompt: "In `Index Scan using users_pkey on users  (cost=0.29..8.30 rows=1 width=72)`, what is `0.29`?",
      options: [
        'Milliseconds until the first row was returned',
        'The estimated startup cost in planner units, before the first row can be emitted',
        'The fraction of the table that matches',
        'The number of index pages read',
      ],
      answer: 1,
      explanation: "`cost=startup..total` is estimated in planner units. Startup is small here (descend the index); for a Sort it would be almost the whole cost because nothing can be emitted until the input is sorted. Without ANALYZE there are no timings at all.",
    },
    {
      kind: 'mcq',
      prompt: "A `Seq Scan` node shows `rows=12` estimated, `rows=48000.00` actual and `Rows Removed by Filter: 2000`. Its parent is a Nested Loop. What is the most likely root cause of a slow query?",
      options: [
        'The buffer cache is too small',
        'The planner badly underestimated the scan\'s output, so it chose a nested loop that now runs its inner side 48,000 times',
        'The filter removed too many rows',
        'The width estimate is wrong',
      ],
      answer: 1,
      explanation: "A 4,000x underestimate at a low node makes every decision above it wrong: a nested loop is ideal for 12 outer rows and expensive for 48,000. Look at the statistics for that filter (stale, correlated columns, skew) before anything else.",
    },
    {
      kind: 'mcq',
      prompt: "In MySQL's classic `EXPLAIN` output, which combination indicates a full table scan followed by an extra sorting step?",
      options: [
        '`type: const`, `Extra: Using index`',
        '`type: ref`, `Extra: NULL`',
        '`type: ALL`, `Extra: Using filesort`',
        '`type: range`, `Extra: Using index condition`',
      ],
      answer: 2,
      explanation: "`ALL` is MySQL's access type for scanning the whole table, and `Using filesort` means rows are sorted after retrieval instead of being read in index order. `const`/`ref`/`range` are index-based access types.",
    },
  ],
  exercises: [
    {
      id: 'b3-explain-worst-node',
      title: 'Find the worst estimate in a plan',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "A parsed `EXPLAIN ANALYZE` plan is a tree of `PlanNode`s whose `EstRows` and `ActRows` are **per loop**, as PostgreSQL reports them. Implement:",
        "- `TotalRows(n)`: rows produced across all loops.\n- `Misestimate(n)`: `max(est, act) / min(est, act)` after clamping both to at least 1, so 10 estimated vs 500 actual is 50, and 500 vs 10 is also 50.\n- `Worst(root)`: the node with the largest misestimate, visiting the tree in pre-order (parent, then children left to right), keeping the **first** on ties, and skipping nodes with `Loops == 0` (they never ran, so their zero rows mean nothing).",
        "This is the first thing to look for in a slow plan: the lowest node whose estimate is far from reality.",
      ),
      starter: `package main

import "fmt"

// PlanNode is one node of a parsed EXPLAIN ANALYZE plan (PostgreSQL style):
// EstRows and ActRows are both PER LOOP; Loops is how many times it ran.
type PlanNode struct {
	Op       string
	EstRows  float64
	ActRows  float64
	Loops    int
	Children []*PlanNode
}

// TotalRows returns how many rows the node produced across all its loops.
func TotalRows(n *PlanNode) float64 {
	// TODO: actual rows are per loop
	return 0
}

// Misestimate returns how far off the estimate was, as a factor >= 1:
// max(est, act) / min(est, act), where both are per loop and any value
// below 1 counts as 1 (so 0 actual rows vs 1 estimated is a factor of 1).
func Misestimate(n *PlanNode) float64 {
	// TODO: clamp both values to at least 1, then divide the larger by the smaller
	return 1
}

// Worst returns the node with the largest Misestimate in the tree
// (pre-order: parent before children, children left to right; on a tie keep
// the first one found). Nodes that never ran (Loops == 0) are skipped.
func Worst(root *PlanNode) *PlanNode {
	// TODO: walk the tree in pre-order, skipping nodes with Loops == 0,
	// and keep the node with the strictly largest Misestimate.
	return root
}

func main() {
	inner := &PlanNode{Op: "Index Scan on customers", EstRows: 1, ActRows: 1, Loops: 500}
	outer := &PlanNode{Op: "Seq Scan on orders", EstRows: 10, ActRows: 500, Loops: 1}
	root := &PlanNode{Op: "Nested Loop", EstRows: 10, ActRows: 500, Loops: 1, Children: []*PlanNode{outer, inner}}
	w := Worst(root)
	fmt.Println(TotalRows(inner), w.Op, Misestimate(w))
}`,
      solution: `package main

import "fmt"

// PlanNode is one node of a parsed EXPLAIN ANALYZE plan (PostgreSQL style):
// EstRows and ActRows are both PER LOOP; Loops is how many times it ran.
type PlanNode struct {
	Op       string
	EstRows  float64
	ActRows  float64
	Loops    int
	Children []*PlanNode
}

// TotalRows returns how many rows the node produced across all its loops.
func TotalRows(n *PlanNode) float64 {
	return n.ActRows * float64(n.Loops)
}

// Misestimate returns how far off the estimate was, as a factor >= 1:
// max(est, act) / min(est, act), where both are per loop and any value
// below 1 counts as 1 (so 0 actual rows vs 1 estimated is a factor of 1).
func Misestimate(n *PlanNode) float64 {
	est, act := max(n.EstRows, 1), max(n.ActRows, 1)
	return max(est, act) / min(est, act)
}

// Worst returns the node with the largest Misestimate in the tree
// (pre-order: parent before children, children left to right; on a tie keep
// the first one found). Nodes that never ran (Loops == 0) are skipped.
func Worst(root *PlanNode) *PlanNode {
	var best *PlanNode
	var walk func(n *PlanNode)
	walk = func(n *PlanNode) {
		if n.Loops > 0 && (best == nil || Misestimate(n) > Misestimate(best)) {
			best = n
		}
		for _, c := range n.Children {
			walk(c)
		}
	}
	walk(root)
	return best
}

func main() {
	inner := &PlanNode{Op: "Index Scan on customers", EstRows: 1, ActRows: 1, Loops: 500}
	outer := &PlanNode{Op: "Seq Scan on orders", EstRows: 10, ActRows: 500, Loops: 1}
	root := &PlanNode{Op: "Nested Loop", EstRows: 10, ActRows: 500, Loops: 1, Children: []*PlanNode{outer, inner}}
	w := Worst(root)
	fmt.Println(TotalRows(inner), w.Op, Misestimate(w))
}`,
      hints: [
        "TotalRows is ActRows times float64(Loops).",
        "Clamp with the built-in max: est, act := max(n.EstRows, 1), max(n.ActRows, 1).",
        "For Worst, use a recursive closure that updates `best` only when Misestimate is strictly greater, so earlier nodes win ties.",
      ],
      check: { type: 'test', testCode: `package main

import "testing"

func TestTotalRows(t *testing.T) {
	n := &PlanNode{Op: "Index Scan", EstRows: 1, ActRows: 3, Loops: 400}
	if got := TotalRows(n); got != 1200 {
		t.Errorf("TotalRows(rows=3 loops=400) = %v, want 1200 (actual rows are per loop)", got)
	}
}

func TestMisestimate(t *testing.T) {
	cases := []struct {
		est, act, want float64
	}{
		{10, 500, 50}, {500, 10, 50}, {7, 7, 1}, {1, 0, 1}, {0, 0, 1}, {0.4, 20, 20}, {1000, 0, 1000},
	}
	for _, c := range cases {
		if got := Misestimate(&PlanNode{EstRows: c.est, ActRows: c.act, Loops: 1}); got != c.want {
			t.Errorf("Misestimate(est=%v, act=%v) = %v, want %v", c.est, c.act, got, c.want)
		}
	}
}

func TestWorst(t *testing.T) {
	never := &PlanNode{Op: "never executed", EstRows: 1, ActRows: 0, Loops: 0}
	hashed := &PlanNode{Op: "Seq Scan on items", EstRows: 100000, ActRows: 100, Loops: 1}
	inner := &PlanNode{Op: "Index Scan on customers", EstRows: 1, ActRows: 1, Loops: 500}
	outer := &PlanNode{Op: "Seq Scan on orders", EstRows: 10, ActRows: 500, Loops: 1}
	nl := &PlanNode{Op: "Nested Loop", EstRows: 10, ActRows: 500, Loops: 1, Children: []*PlanNode{outer, inner}}
	root := &PlanNode{Op: "Hash Join", EstRows: 20, ActRows: 25, Loops: 1, Children: []*PlanNode{nl, hashed, never}}
	if w := Worst(root); w == nil || w.Op != "Seq Scan on items" {
		t.Fatalf("Worst = %v, want Seq Scan on items (factor 1000)", w)
	}
	// Tie: Nested Loop and Seq Scan on orders are both off by 50x; the
	// parent comes first in pre-order.
	if w := Worst(nl); w == nil || w.Op != "Nested Loop" {
		t.Errorf("Worst(nested loop subtree) = %v, want Nested Loop (first in pre-order on a tie)", w)
	}
	// A node with loops=0 never ran: its zero rows say nothing.
	lone := &PlanNode{Op: "Result", EstRows: 1, ActRows: 1, Loops: 1, Children: []*PlanNode{{Op: "skipped", EstRows: 5000, Loops: 0}}}
	if w := Worst(lone); w == nil || w.Op != "Result" {
		t.Errorf("Worst = %v, want Result (never-executed nodes are skipped)", w)
	}
}` },
      expectedOutputDescription: "`TestTotalRows`, `TestMisestimate` and `TestWorst` pass.",
    },
  ],
  realWorld: md(
    "- **PostgreSQL's** [\"Using EXPLAIN\"](https://www.postgresql.org/docs/current/using-explain.html) chapter walks through real plans on its regression-test tables, including the per-loop rule for `actual time` and `rows` and the meaning of `Buffers`. The [release notes for PostgreSQL 18](https://www.postgresql.org/docs/18/release-18.html) record that `EXPLAIN ANALYZE` now includes `BUFFERS` automatically and prints fractional row counts.\n- **Production capture** with [`auto_explain`](https://www.postgresql.org/docs/current/auto-explain.html) and [`pg_stat_statements`](https://www.postgresql.org/docs/current/pgstatstatements.html) is the standard pattern on self-managed PostgreSQL; managed services generally expose the same modules or an equivalent query-insights view.\n- **MySQL** documents its tabular output columns and access types in [\"EXPLAIN Output Format\"](https://dev.mysql.com/doc/refman/8.4/en/explain-output.html), and the tree format and `EXPLAIN ANALYZE` on the [EXPLAIN statement](https://dev.mysql.com/doc/refman/8.4/en/explain.html) page.",
  ),
  goConnection: {
    lessons: ['l2-structs', 'l1-func-values-closures', 'l5-postgresql', 'l5-database-sql-basics', 'l6-cpu-profiling'],
    note: md(
      "A plan tree is a recursive struct (`l2-structs`), and walking it is a recursive closure (`l1-func-values-closures`), exactly the exercise. Reading `EXPLAIN ANALYZE` is the database's version of reading a CPU profile (`l6-cpu-profiling`): find where time actually went before optimising, and distinguish per-call cost from call count.",
      "From Go, fetch a plan with `db.QueryRowContext(ctx, \"EXPLAIN (ANALYZE, FORMAT JSON) \"+query, args...)` and scan the single JSON column into a `[]byte` (`l5-database-sql-basics`). Only do this in development or behind a flag: ANALYZE runs the query.",
    ),
  },
  summary: [
    "A plan is a tree read bottom-up; each node shows an estimate (cost, rows, width) and, with ANALYZE, a measurement (actual time, rows, loops).",
    "Cost is in planner units, not milliseconds; actual time is in milliseconds, per loop.",
    "Multiply per-loop time and rows by loops; nested loops hide their cost this way.",
    "The lowest node with a large estimate-vs-actual gap usually explains a bad plan; Filter removals, external sorts and hash batches point at the expensive work.",
    "Capture real production plans with auto_explain and rank queries with pg_stat_statements; MySQL's EXPLAIN and EXPLAIN ANALYZE carry the same ideas in a different format.",
  ],
  furtherReading: [
    { title: 'PostgreSQL: Using EXPLAIN', url: 'https://www.postgresql.org/docs/current/using-explain.html', kind: 'official' },
    { title: 'PostgreSQL: EXPLAIN command reference', url: 'https://www.postgresql.org/docs/current/sql-explain.html', kind: 'official' },
    { title: 'PostgreSQL: auto_explain', url: 'https://www.postgresql.org/docs/current/auto-explain.html', kind: 'official' },
    { title: 'PostgreSQL: pg_stat_statements', url: 'https://www.postgresql.org/docs/current/pgstatstatements.html', kind: 'official' },
    { title: 'MySQL 8.4: EXPLAIN output format', url: 'https://dev.mysql.com/doc/refman/8.4/en/explain-output.html', kind: 'official' },
    { title: 'MySQL 8.4: EXPLAIN statement (FORMAT=TREE, EXPLAIN ANALYZE)', url: 'https://dev.mysql.com/doc/refman/8.4/en/explain.html', kind: 'official' },
  ],
  thinking: {
    model: 'An EXPLAIN ANALYZE plan is the planner\'s prediction and the executor\'s receipt printed side by side. Read it bottom-up and hunt for the lowest node where they disagree; that is where the plan went wrong.',
    questions: [
      'Which node is the leaf where the data enters, and how does it flow upward?',
      'Where is the first large gap between estimated rows and actual rows?',
      'What is the loop count on each node, and did I multiply per-loop time and rows by it?',
      'How many rows did a filter throw away after reading them?',
      'Did any sort or hash spill to disk, and how many buffers were read rather than hit?',
    ],
    approach: [
      'Get a real plan from production-like data, using `auto_explain` or a replica, never a tiny development database.',
      'Walk from the leaves upward, noting for each node the estimate, the actual value times loops, and the buffers.',
      'Mark the lowest node with a big estimate error, and the node with the most total time.',
      'Form one hypothesis (missing index, stale stats, spill), change one thing, and compare the new plan.',
    ],
    rulesOfThumb: [
      'Cost is planner units, not milliseconds; compare costs only between plans for the same query.',
      'A large "Rows Removed by Filter" means rows were read only to be thrown away; an index that matches the predicate could skip them.',
      'Wrap `EXPLAIN ANALYZE` of writes in a transaction you roll back; it really executes the statement.',
      'Use `pg_stat_statements` to choose which query to explain: total time matters more than the slowest single call.',
    ],
    misconceptions: [
      { myth: 'The actual time on a node inside a nested loop is its total cost.', reality: 'It is per loop; a 0.05 ms node run 100,000 times costs 5 seconds.' },
    ],
    models: ['measure-before-optimizing', 'find-the-bottleneck', 'change-one-thing'],
  },
}
