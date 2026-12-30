import type { Lesson } from '../../../../types/content.ts'
import { fence, md } from './md.ts'

export const lesson: Lesson = {
  id: 'b3-exec-planner',
  moduleId: 'b3-m2-query-execution',
  title: 'Parse, plan, execute',
  minutes: 30,
  objectives: [
    'Trace a SQL statement through PostgreSQL\'s parser, rewriter, planner and executor',
    'Name the scan methods (sequential, index, index-only, bitmap) and join methods (nested loop, hash, merge) and when each wins',
    'Explain how the cost-based planner estimates row counts from statistics, and why correlated columns fool it',
    'Describe the iterator (pull) execution model and why LIMIT can stop a plan early',
    'Implement a pipelined Scan → Filter → Project executor in Go',
  ],
  skills: ['databases', 'performance', 'data-structures'],
  glossary: ['sd-query-planner', 'sd-explain', 'sd-b-tree', 'sd-buffer-pool'],
  intro: md(
    "SQL is **declarative**: `SELECT name FROM users WHERE city = 'Oslo' ORDER BY name` says *what* rows you want, not *how* to find them. Something has to choose the how: read the whole table or use an index? Sort afterwards, or read an index that is already in order? If two tables are joined, which goes first, and with which algorithm?",
    "That something is the **query planner** (also called the optimizer). It enumerates candidate plans, estimates the cost of each from **statistics** about your data, and hands the cheapest to the **executor**, which runs it as a tree of small operators that pass rows to each other.",
    "Almost every \"the database is slow\" story is a planner story: a missing index, a stale statistic, a misestimated row count that made a nested loop run a million times. This lesson shows the machinery so the next lesson's `EXPLAIN` output reads like a description of decisions, not noise.",
  ),
  analogy: md(
    "Asking a database a question is like asking a taxi driver to take you to an address. You name the destination (the query); the driver picks the route (the plan) from what they know about traffic (statistics). Usually they are right. But if their information is stale (a road closed last week, statistics not refreshed since a bulk load) they confidently choose a terrible route, and the destination is the same either way: only the time differs.",
    "A good driver also changes strategy with distance: walking is best for 100 metres (a sequential scan of a tiny table), a taxi for a few kilometres (an index lookup), a train for the long haul (a hash join over large inputs).",
  ),
  visual: {
    spec: { kind: 'dblab', props: { scenario: 'sql-execution' } },
    caption: md(
      "Step through the guided queries and watch the plan change: an Index Scan for a primary-key lookup, a Seq Scan when no useful index exists (or the predicate is not selective enough), an Index Only Scan when the index holds every needed column, a Sort node when no index provides the order, and a Nested Loop join. This is a **simulation** with a toy cost model counted in pages (sequential page = 1, random page = 4, mirroring PostgreSQL's default `seq_page_cost` and `random_page_cost`) and only nested-loop joins.",
    ),
  },
  moreVisuals: [
    {
      spec: { kind: 'dblab', props: { scenario: 'data-growth' } },
      caption: md(
        "The same query against tables from 10^3 to 10^6 rows. The planner's choice depends on table size as well as selectivity: on a tiny table a sequential scan of a few pages beats any index. Page counts are **modelled**, not measured.",
      ),
    },
  ],
  internals: md(
    "### The pipeline (PostgreSQL, documented)",
    "PostgreSQL's documentation describes four stages for every query:",
    "1. **Parser**: checks syntax and builds a parse tree, then the *analyzer* resolves table and column names against the system catalogs and produces a *query tree*.\n2. **Rewriter**: applies rules, most visibly expanding **views** into their defining queries.\n3. **Planner/optimizer**: generates possible plans and picks the one with the lowest estimated cost.\n4. **Executor**: walks the plan tree and produces the result rows.",
    "### Access paths: how to read one table",
    "- **Seq Scan**: read every page of the heap in order and test each row. Cost grows with table size, but sequential I/O is cheap per page and it needs no index.\n- **Index Scan**: descend a B-tree (see *Indexes and B-trees*) to the matching entries, then fetch each row from the heap: potentially one random page read per row. Returns rows in index order.\n- **Index Only Scan**: like an index scan, but skips the heap when the index holds all needed columns and the visibility map says the page is all-visible.\n- **Bitmap Index Scan + Bitmap Heap Scan**: collect matching row locations from one or more indexes into a bitmap, sort it by page, then read each needed heap page once. A middle ground for \"a few percent of the table\", and the way PostgreSQL combines two indexes with `AND`/`OR`.",
    "### Join methods",
    "- **Nested loop**: for each outer row, scan the inner side. Terrible with a scanned inner side, excellent when the outer side is small and the inner side is an index lookup (an *index nested loop*). The only method that works for any join condition, such as `a.x < b.y`.\n- **Hash join**: build an in-memory hash table on the smaller input's join key, then probe it with each row of the other. Linear in both inputs; needs an equality condition and memory (`work_mem`, spilling to disk in batches if exceeded).\n- **Merge join**: sort both inputs by the join key (or read them from indexes already in order) and walk them together. Good for large inputs that are already sorted.",
    "### Costs and estimates",
    "PostgreSQL's planner is **cost-based**. Costs are in arbitrary units anchored to one sequential page read, with defaults `seq_page_cost = 1.0`, `random_page_cost = 4.0`, `cpu_tuple_cost = 0.01`, `cpu_index_tuple_cost = 0.005` and `cpu_operator_cost = 0.0025`. The dominant input is the **estimated number of rows** at each node, derived from statistics that `ANALYZE` (run automatically by autovacuum) stores per column in `pg_statistic` and shows in the `pg_stats` view: the fraction of NULLs, the number of distinct values, a list of most common values with their frequencies, a histogram of the rest, and the physical-order correlation.",
    "For `WHERE col = const` the planner uses the most-common-values list if the constant is in it, otherwise roughly the remaining frequency divided by the remaining distinct values. For ranges it interpolates in the histogram. For `AND` of two conditions it **multiplies** their selectivities, assuming the columns are independent. That last assumption is the classic source of bad plans: `city = 'Lyon' AND country = 'FR'` is estimated as P(Lyon) × P(FR), far too few rows, though every Lyon row is in France and the true selectivity is just P(Lyon). `CREATE STATISTICS ... (dependencies)` tells the planner about such correlations.",
    "### Join order",
    "With *n* tables there are many possible join orders. PostgreSQL searches them exhaustively with dynamic programming for small queries and switches to the **genetic query optimizer (GEQO)** when the number of `FROM` items reaches `geqo_threshold` (default 12). `join_collapse_limit` and `from_collapse_limit` (default 8) bound how far it reorders explicit joins and subqueries.",
    "### The executor: a tree of iterators",
    "The plan is a tree; each node is an operator with an interface like *give me the next row*. The root asks its child for a row, which asks its child, down to the scans. Rows flow up one at a time (the *iterator* or *Volcano* model). Most nodes **stream**: Filter, Project, Nested Loop and Limit pass a row up as soon as they have one. Some are **blocking**: Sort and the build side of a Hash Join must consume their whole input before producing anything. That is why `ORDER BY x LIMIT 10` is fast with an index on `x` (stream 10 rows, stop) and slow without (sort everything, then keep 10).",
    "### MySQL (InnoDB) differences",
    "MySQL's optimizer is also cost-based but differs in detail: tables are **clustered** on the primary key (the row lives in the primary-key B-tree), so a secondary-index lookup goes index → primary key → clustered index rather than to a heap TID. MySQL has no merge join; it uses nested loops and, since **8.0.18**, hash joins for equi-joins. Unlike PostgreSQL it supports **optimizer hints** in comments (`/*+ ... */`) and index hints (`FORCE INDEX`); PostgreSQL has no hints in core (the `pg_hint_plan` extension adds them).",
  ),
  deepDive: md(
    "### Prepared statements and generic plans (PostgreSQL)",
    "When Go's `database/sql` sends a parameterised query, drivers typically use the extended protocol: the statement is parsed once and executed with parameters. PostgreSQL can plan it two ways: a **custom plan** for the actual parameter values, or a **generic plan** that ignores them. With the default `plan_cache_mode = auto`, a prepared statement uses custom plans for its first five executions, then switches to the generic plan if its estimated cost is not much worse than the average custom plan. For skewed data (one customer with 40% of the orders) a generic plan can be wrong for some values; `plan_cache_mode = force_custom_plan` trades planning time for value-specific plans.",
    "### Hash join memory",
    "A hash join's build side must fit in `work_mem` times `hash_mem_multiplier` (default 2.0 since PostgreSQL 15) or it splits into batches written to temporary files. A sort that exceeds `work_mem` becomes an external merge sort on disk. `EXPLAIN ANALYZE` shows both (`Batches:`, `Sort Method: external merge`). `work_mem` is per operation, per connection, so raising it globally multiplies across concurrent queries.",
    "### A tiny cost comparison",
    fence(`Seq Scan:   pages * seq_page_cost + rows * (cpu_tuple_cost + cpu_operator_cost)
Index Scan: ~(tree height + matching heap pages) * random_page_cost + matches * cpu_tuple_cost
           (simplified: the real model also discounts heap pages that will be cached
            or read in physical order, using the column's correlation)`, 'text'),
    "On SSDs random reads are much closer in price to sequential ones than on spinning disks; many teams lower `random_page_cost` (1.1 to 2 is common advice) so the planner favours indexes more. Measure before and after: it changes every plan.",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Where planning happens',
        design: {
          nodes: [
            { id: 'client', kind: 'client', label: 'Clients', x: 90, y: 300 },
            { id: 'api', kind: 'go-service', label: 'Orders API (Go)', x: 320, y: 300, replicas: 3, config: { driver: 'pgx via database/sql', statements: 'parameterised ($1, $2)' } },
            { id: 'db', kind: 'postgres', label: 'PostgreSQL', x: 620, y: 300, replicas: 2, config: { stages: 'parse → rewrite → plan → execute', statistics: 'pg_statistic (ANALYZE / autovacuum)' } },
            { id: 'mon', kind: 'monitoring', label: 'Query monitoring', x: 880, y: 300, config: { sources: 'pg_stat_statements, auto_explain' } },
          ],
          edges: [
            { id: 'e1', from: 'client', to: 'api', protocol: 'https' },
            { id: 'e2', from: 'api', to: 'db', protocol: 'sql', label: 'Parse / Bind / Execute' },
            { id: 'e3', from: 'db', to: 'mon', protocol: 'otlp', async: true, label: 'per-query stats, slow plans' },
          ],
          flows: [
            {
              id: 'f1', name: 'One parameterised query',
              steps: [
                { edge: 'e1', note: 'GET /customers/42/orders' },
                { edge: 'e2', note: 'The driver sends SELECT ... WHERE customer_id = $1 with 42 bound as a parameter. PostgreSQL parses and analyzes it against the catalogs.' },
                { edge: 'e2', note: 'The planner estimates rows for customer_id = 42 from pg_statistic, costs a Seq Scan, an Index Scan and a Bitmap scan, and keeps the cheapest.' },
                { edge: 'e2', reverse: true, note: 'The executor pulls rows through the plan tree and streams them back as they are produced.' },
                { edge: 'e1', reverse: true, note: 'JSON response.' },
              ],
            },
            {
              id: 'f2', name: 'Finding a bad plan',
              steps: [
                { edge: 'e3', note: 'pg_stat_statements aggregates time per normalised query; auto_explain logs the plan of any statement slower than a threshold, so the plan that was actually used is captured.' },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "The planner runs inside the database on every query (or once per prepared statement, with plan caching). Your Go code influences it only indirectly: through the query text, the indexes and statistics you create, and session settings. Plans are invisible unless you capture them, which is why production setups add `pg_stat_statements` and `auto_explain`.",
    ),
  },
  tradeoffs: md(
    "The planner makes trade-offs on every query; knowing them tells you which lever to pull.",
    "- **Planning time vs plan quality.** Exhaustive join search is exponential; GEQO and the collapse limits keep planning fast for big queries at the risk of a worse plan. Prepared statements and generic plans skip planning entirely, at the risk of a plan that ignores the parameter values.\n- **Sequential vs random I/O.** An index scan wins when few rows match; a seq scan wins when many do, because it reads each page once in order. The crossover depends on `random_page_cost`, caching and physical ordering, not on a fixed percentage.\n- **Nested loop vs hash vs merge.** Nested loop: best for small outer sides with indexed inner lookups; catastrophic when the outer estimate is wrong by 1000x. Hash join: robust for large unsorted inputs but needs memory and an equality condition. Merge join: great when both sides are already sorted, otherwise pays for two sorts.\n- **Statistics detail vs cost.** A higher `default_statistics_target` (default 100) or per-column `ALTER TABLE ... SET STATISTICS` gives better histograms for skewed columns but makes `ANALYZE` slower and planning slightly more expensive. Extended statistics fix correlated columns but must be created deliberately.\n- **Hints vs trusting the optimizer.** MySQL's hints (and `pg_hint_plan`) pin a plan, which helps today and can hurt later when data changes. Fixing the cause (statistics, an index, a rewritten predicate) usually ages better.",
  ),
  example: {
    runnable: true,
    code: `package main

import "fmt"

// Stats is what ANALYZE leaves behind for one table (simplified).
type Stats struct {
	Rows     float64 // reltuples
	Pages    float64 // relpages
	Distinct float64 // n_distinct of the filtered column
}

// Cost constants: PostgreSQL's defaults for these settings.
const (
	seqPageCost    = 1.0
	randomPageCost = 4.0
	cpuTupleCost   = 0.01
	cpuOperCost    = 0.0025
)

// seqScan: read every page in order, test every row.
func seqScan(s Stats) float64 {
	return s.Pages*seqPageCost + s.Rows*(cpuTupleCost+cpuOperCost)
}

// indexScan: descend the tree (~3 pages), then one random heap fetch per match
// (worst case: no two matches share a page).
func indexScan(s Stats, matches float64) float64 {
	heapPages := min(matches, s.Pages)
	return 3*randomPageCost + heapPages*randomPageCost + matches*cpuTupleCost
}

func plan(name string, s Stats, selectivity float64) {
	est := s.Rows * selectivity
	seq, idx := seqScan(s), indexScan(s, est)
	choice := "Seq Scan"
	if idx < seq {
		choice = "Index Scan"
	}
	fmt.Printf("%-22s est rows=%-7.0f seq=%-8.1f index=%-9.1f -> %s\\n", name, est, seq, idx, choice)
}

func main() {
	orders := Stats{Rows: 1_000_000, Pages: 10_000, Distinct: 50_000}

	// Equality on a column with 50,000 distinct values: selectivity = 1/n_distinct.
	plan("customer_id = 42", orders, 1/orders.Distinct)
	// A range covering 0.1%, 1% and 30% of the table (from the histogram).
	plan("created_at in 0.1%", orders, 0.001)
	plan("created_at in 1%", orders, 0.01)
	plan("created_at in 30%", orders, 0.30)
	// The same 1% predicate on a tiny 10-page table.
	small := Stats{Rows: 1_000, Pages: 10, Distinct: 50}
	plan("small table, 1%", small, 0.01)

	// Join algorithms: comparisons for 1,000 orders x 10,000 customers.
	outer, inner := 1_000.0, 10_000.0
	fmt.Printf("nested loop (no index): %.0f comparisons\\n", outer*inner)
	fmt.Printf("hash join: build %.0f + probe %.0f = %.0f operations\\n", inner, outer, inner+outer)
}`,
    expectedOutput: `customer_id = 42       est rows=20      seq=22500.0  index=92.2      -> Index Scan
created_at in 0.1%     est rows=1000    seq=22500.0  index=4022.0    -> Index Scan
created_at in 1%       est rows=10000   seq=22500.0  index=40112.0   -> Seq Scan
created_at in 30%      est rows=300000  seq=22500.0  index=43012.0   -> Seq Scan
small table, 1%        est rows=10      seq=22.5     index=52.1      -> Seq Scan
nested loop (no index): 10000000 comparisons
hash join: build 10000 + probe 1000 = 11000 operations`,
  },
  walkthrough: [
    { lines: [5, 18], text: "`Stats` is the slice of `pg_statistic` this toy planner needs: row count, page count and the number of distinct values of the filtered column. The cost constants are PostgreSQL's defaults for `seq_page_cost`, `random_page_cost`, `cpu_tuple_cost` and `cpu_operator_cost`." },
    { lines: [20, 23], text: "A sequential scan pays one cheap page read per page plus a little CPU per row to check the predicate. Its cost does not depend on how many rows match." },
    { lines: [25, 30], text: "An index scan pays about three random reads to descend the tree, then (pessimistically) one random heap read per matching row, capped at the table's page count. Its cost grows with the number of matches. Real PostgreSQL also uses the column's physical correlation to discount heap reads." },
    { lines: [32, 40], text: "`plan` turns a selectivity into an estimated row count, costs both paths and keeps the cheaper one. This is the core of cost-based planning: the choice depends entirely on the **estimate**." },
    { lines: [42, 50], text: "Equality on a column with 50,000 distinct values is estimated at 1/50,000 of a million rows = 20 rows: the index wins by a factor of about 240. Range predicates use histogram fractions: at 0.1% the index still wins, at 1% the sequential scan wins, because 10,000 random reads cost more than 10,000 sequential pages." },
    { lines: [51, 53], text: "A 10-page table: reading all of it costs 22.5 units, less than one index descent plus heap fetches. This is why you often see Seq Scans on small tables in development even when an index exists: the planner is right." },
    { lines: [55, 58], text: "Joining 1,000 rows to 10,000 rows: a nested loop that scans the inner side for every outer row does 10 million comparisons; a hash join builds a table on one side and probes it once per row of the other, about 11,000 operations. A nested loop with an *index* on the inner side would do about 1,000 index lookups instead, which is why the planner considers all three." },
  ],
  failureExperiment: {
    spec: { kind: 'dblab', props: { scenario: 'sql-execution' } },
    instructions: md(
      "Find the point where the planner changes its mind. The lab's `users` table has 2,000 rows on 200 pages with a primary-key index.",
      "1. Run `EXPLAIN ANALYZE SELECT * FROM users WHERE id < 20`. **Expect:** `Index Scan using users_pkey`, a handful of pages.\n2. Run `EXPLAIN ANALYZE SELECT * FROM users WHERE id < 1500`. **Expect:** `Seq Scan on users` reading all 200 pages, with `Rows Removed by Filter: 501`. Fetching 1,499 rows through the index would cost a random read each; reading the table once is cheaper.\n3. Narrow the range step by step (`id < 200`, `id < 100`, `id < 50`, `id < 40`) and find where the plan flips. **Expect:** the lab switches to the Index Scan between 49 and 39 matching rows, about 2% of the table, not at 50%. In the toy model each matching row costs one random page (4 units) against 200 units for the whole scan.\n4. Run `EXPLAIN ANALYZE SELECT COUNT(*) FROM users WHERE id < 20`. **Expect:** an `Aggregate` over an `Index Only Scan`, because `COUNT(*)` needs no column from the heap.\n5. Run the guided join steps and note `loops=` on the inner Index Scan: the inner side runs once per outer row.",
      "Takeaway: the same query text gets different plans for different constants, because selectivity changes the costs. In PostgreSQL, compare `EXPLAIN` for a common and a rare value of a skewed column to see the same effect.",
    ),
  },
  production: md(
    "- **Keep statistics fresh.** Autovacuum runs `ANALYZE` after enough rows change (`autovacuum_analyze_scale_factor`, default 10% of the table). After a bulk load or a big delete, run `ANALYZE table` yourself before the planner is surprised. In MySQL, InnoDB persistent statistics are recalculated automatically after about 10% of rows change; `ANALYZE TABLE` forces it.\n- **Capture the plans that ran.** `pg_stat_statements` finds the queries that use the most total time; `auto_explain` (with `auto_explain.log_min_duration`) logs their actual plans. A plan reproduced later on a different dataset may not be the one that was slow.\n- **Watch for plan flips.** A query that is fast for months and suddenly slow often changed plans after statistics moved past a crossover. Alert on p99 latency per query, not just on CPU.\n- **Correlated columns.** If estimates are off by orders of magnitude on multi-column filters, try `CREATE STATISTICS s (dependencies) ON city, country FROM addresses; ANALYZE addresses;`.\n- **`work_mem` budget.** Size it for the number of concurrent sorts and hashes, not for one query; a reporting role can get a higher value with `ALTER ROLE ... SET work_mem`.\n- **From Go:** pass values as parameters (`$1`), never by string concatenation. Besides preventing injection, it gives the database one query shape to plan and cache, and gives `pg_stat_statements` one row to aggregate.",
  ),
  mistakes: [
    {
      title: 'Assuming an index will be used because it exists',
      wrong: `CREATE INDEX ON events (type);
SELECT * FROM events WHERE type = 'page_view';  -- 70% of rows`,
      right: `-- Index the rare values the query actually targets, or accept the Seq Scan:
CREATE INDEX ON events (type) WHERE type IN ('error', 'refund');`,
      explanation: "An index helps only when it lets the database skip most of the table. For a value that matches 70% of rows the planner correctly chooses a sequential scan, and the index only costs writes. Check `pg_stats.most_common_vals` / `most_common_freqs` to see what the planner believes about the distribution.",
    },
    {
      title: 'Forgetting ANALYZE after a bulk load',
      wrong: `COPY orders FROM '/data/orders.csv';  -- 50 million rows into an empty table
SELECT ... FROM orders JOIN customers ...;   -- planned as if orders were tiny`,
      right: `COPY orders FROM '/data/orders.csv';
ANALYZE orders;`,
      explanation: "Until autovacuum gets to it, the planner's statistics describe the old (empty) table, so it may pick a nested loop expecting a handful of rows and run it 50 million times. Load jobs and migrations that move a lot of data should end with `ANALYZE`.",
    },
    {
      title: 'Expecting AND of correlated columns to be estimated correctly',
      wrong: `SELECT * FROM addresses WHERE city = 'Lyon' AND country = 'FR';
-- estimated: rows * P(city) * P(country)  (far too low)`,
      right: `CREATE STATISTICS addr_city_country (dependencies) ON city, country FROM addresses;
ANALYZE addresses;`,
      explanation: "The planner multiplies selectivities as if columns were independent. When one determines the other, the estimate is too low, which favours nested loops and index scans that fall apart at the real row count. Extended statistics record the functional dependency.",
    },
    {
      title: 'Building the whole result before applying LIMIT (in your own executor)',
      wrong: `func (l *Limit) Rows() []Row {
	all := l.Input.Rows() // materialises every row first
	return all[:min(l.N, len(all))]
}`,
      right: `func (l *Limit) Next() (Row, bool) {
	if l.seen >= l.N {
		return nil, false // stop pulling: the input is never read further
	}
	l.seen++
	return l.Input.Next()
}`,
      explanation: "The pull model exists so a consumer that needs ten rows causes only ten rows of work below it (unless a blocking operator such as Sort is in the way). A slice-returning interface forces every operator to materialise its full output.",
    },
  ],
  bestPractices: [
    "Read the plan before adding an index or rewriting a query: decide from `EXPLAIN (ANALYZE, BUFFERS)`, not from guesses.",
    "Run `ANALYZE` after bulk loads, large deletes and big migrations; check `pg_stat_user_tables.last_autoanalyze` for busy tables.",
    "Use extended statistics for correlated filter columns before reaching for hints.",
    "Keep queries parameterised so they share one normalised entry in `pg_stat_statements`, and know when `plan_cache_mode` matters for skewed data.",
    "Change cost settings such as `random_page_cost` deliberately, measured, and for the whole workload, not to fix one query.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: "Which PostgreSQL stage expands a **view** referenced in a query into the view's definition?",
      options: ['The parser', 'The rewriter', 'The planner', 'The executor'],
      answer: 1,
      explanation: "The rewrite system applies rules; views are implemented as rules, so the rewriter replaces the view reference with its query before the planner sees it. The planner then optimises the combined query as a whole.",
    },
    {
      kind: 'predict',
      prompt: "The planner estimates `WHERE city = 'Lyon' AND country = 'FR'` on a million-row table, where `city` has 100 distinct values and `country` has 20, assuming independence. What does this print?",
      code: `package main

import "fmt"

func main() {
	rows := 1_000_000.0
	city := 1.0 / 100   // n_distinct(city) = 100
	country := 1.0 / 20 // n_distinct(country) = 20
	// WHERE city = 'Lyon' AND country = 'FR'
	fmt.Println(rows*city, rows*city*country)
}`,
      answer: `10000 500`,
      explanation: "Equality on `city` alone is estimated at 1/100 of the rows: 10,000. Multiplying by 1/20 for `country` gives 500. If every Lyon row is in France the real answer is 10,000: a 20x underestimate, enough to make a nested loop look cheap when it is not.",
    },
    {
      kind: 'mcq',
      prompt: "A query joins 50 rows from `orders` (outer) to `customers` by primary key. Which join method is most likely cheapest?",
      options: [
        'Hash join, building a hash table on all of customers',
        'Merge join, after sorting both tables',
        'Nested loop with an index scan on customers_pkey for each order',
        'Nested loop with a sequential scan of customers for each order',
      ],
      answer: 2,
      explanation: "Fifty index lookups of a few pages each beat reading the whole customers table to build a hash table or sorting both sides. The same nested loop with a *sequential* inner scan would read customers 50 times: the worst option.",
    },
    {
      kind: 'mcq',
      prompt: "Why can `SELECT * FROM posts ORDER BY created_at DESC LIMIT 10` return in milliseconds with an index on `created_at` but take seconds without one?",
      options: [
        'Without the index, the LIMIT is ignored',
        'With the index, rows stream in order and the Limit node stops after 10; without it, a Sort must consume every row before emitting the first',
        'Indexes cache query results',
        'Without the index PostgreSQL uses a hash join',
      ],
      answer: 1,
      explanation: "Sort is a blocking operator: it cannot know the top 10 until it has seen all rows (PostgreSQL uses a bounded top-N heapsort here, but still reads everything). Reading the B-tree backwards yields rows already in order, so the pull model stops after ten.",
    },
  ],
  exercises: [
    {
      id: 'b3-exec-iterator',
      title: 'A pipelined Scan → Filter → Project executor',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement the iterator model that executors such as PostgreSQL's use. `Scan` is given: each `Next()` returns the next row of an in-memory table. Implement:",
        "- `Filter.Next()`: pull rows from `Input` until one satisfies `Pred`, return it; return `nil, false` when the input is exhausted.\n- `Project.Next()`: pull one row and return a **new** `Row` containing only `Cols` (do not modify the input row).",
        "The tests check results, that `Project` does not change the input, and that the pipeline is **lazy**: when the consumer asks for only 2 rows, `Scan` must have handed out exactly as many rows as needed, like a `LIMIT 2` above the plan.",
      ),
      starter: `package main

import "fmt"

// Row is one tuple: column name -> value.
type Row map[string]any

// Operator is the iterator (Volcano) interface: each call to Next returns
// the next row, or ok=false when the input is exhausted.
type Operator interface {
	Next() (row Row, ok bool)
}

// Scan reads rows from an in-memory table, one per Next call.
type Scan struct {
	Rows  []Row
	pos   int
	Reads int // rows handed out so far
}

func (s *Scan) Next() (Row, bool) {
	if s.pos >= len(s.Rows) {
		return nil, false
	}
	r := s.Rows[s.pos]
	s.pos++
	s.Reads++
	return r, true
}

// Filter passes through only the rows of Input for which Pred is true.
type Filter struct {
	Input Operator
	Pred  func(Row) bool
}

func (f *Filter) Next() (Row, bool) {
	// TODO: pull rows from f.Input until one satisfies f.Pred, then return it.
	// Return nil, false when the input is exhausted.
	return nil, false
}

// Project keeps only the listed columns of each input row (a new Row).
type Project struct {
	Input Operator
	Cols  []string
}

func (p *Project) Next() (Row, bool) {
	// TODO: pull one row from p.Input and return a NEW Row holding only p.Cols.
	return nil, false
}

func main() {
	users := &Scan{Rows: []Row{
		{"id": 1, "name": "ann", "city": "Oslo"},
		{"id": 2, "name": "bob", "city": "Lima"},
		{"id": 3, "name": "cy", "city": "Oslo"},
	}}
	// SELECT name FROM users WHERE city = 'Oslo'
	var plan Operator = &Project{
		Input: &Filter{Input: users, Pred: func(r Row) bool { return r["city"] == "Oslo" }},
		Cols:  []string{"name"},
	}
	for r, ok := plan.Next(); ok; r, ok = plan.Next() {
		fmt.Println(r["name"])
	}
}`,
      solution: `package main

import "fmt"

// Row is one tuple: column name -> value.
type Row map[string]any

// Operator is the iterator (Volcano) interface: each call to Next returns
// the next row, or ok=false when the input is exhausted.
type Operator interface {
	Next() (row Row, ok bool)
}

// Scan reads rows from an in-memory table, one per Next call.
type Scan struct {
	Rows  []Row
	pos   int
	Reads int // rows handed out so far
}

func (s *Scan) Next() (Row, bool) {
	if s.pos >= len(s.Rows) {
		return nil, false
	}
	r := s.Rows[s.pos]
	s.pos++
	s.Reads++
	return r, true
}

// Filter passes through only the rows of Input for which Pred is true.
type Filter struct {
	Input Operator
	Pred  func(Row) bool
}

func (f *Filter) Next() (Row, bool) {
	for {
		r, ok := f.Input.Next()
		if !ok {
			return nil, false
		}
		if f.Pred(r) {
			return r, true
		}
	}
}

// Project keeps only the listed columns of each input row (a new Row).
type Project struct {
	Input Operator
	Cols  []string
}

func (p *Project) Next() (Row, bool) {
	r, ok := p.Input.Next()
	if !ok {
		return nil, false
	}
	out := make(Row, len(p.Cols))
	for _, c := range p.Cols {
		out[c] = r[c]
	}
	return out, true
}

func main() {
	users := &Scan{Rows: []Row{
		{"id": 1, "name": "ann", "city": "Oslo"},
		{"id": 2, "name": "bob", "city": "Lima"},
		{"id": 3, "name": "cy", "city": "Oslo"},
	}}
	// SELECT name FROM users WHERE city = 'Oslo'
	var plan Operator = &Project{
		Input: &Filter{Input: users, Pred: func(r Row) bool { return r["city"] == "Oslo" }},
		Cols:  []string{"name"},
	}
	for r, ok := plan.Next(); ok; r, ok = plan.Next() {
		fmt.Println(r["name"])
	}
}`,
      hints: [
        "Filter needs a loop: `for { r, ok := f.Input.Next(); if !ok { return nil, false }; if f.Pred(r) { return r, true } }`.",
        "Project: `out := make(Row, len(p.Cols))`, then copy each listed column from the input row.",
        "Never read ahead or collect rows into a slice: each Next call does only the work needed for one output row.",
      ],
      check: { type: 'test', testCode: `package main

import "testing"

func table(n int) *Scan {
	rows := make([]Row, n)
	for i := range rows {
		rows[i] = Row{"id": i + 1, "even": (i+1)%2 == 0, "pad": "x"}
	}
	return &Scan{Rows: rows}
}

func TestFilterProject(t *testing.T) {
	scan := table(10)
	var plan Operator = &Project{
		Input: &Filter{Input: scan, Pred: func(r Row) bool { return r["even"] == true }},
		Cols:  []string{"id"},
	}
	var got []int
	for r, ok := plan.Next(); ok; r, ok = plan.Next() {
		if len(r) != 1 {
			t.Fatalf("Project returned %d columns %v, want only [id]", len(r), r)
		}
		got = append(got, r["id"].(int))
	}
	want := []int{2, 4, 6, 8, 10}
	if len(got) != len(want) {
		t.Fatalf("got ids %v, want %v", got, want)
	}
	for i := range want {
		if got[i] != want[i] {
			t.Fatalf("got ids %v, want %v", got, want)
		}
	}
	if _, ok := plan.Next(); ok {
		t.Errorf("Next after exhaustion returned ok=true")
	}
}

func TestProjectDoesNotModifyInput(t *testing.T) {
	scan := table(1)
	p := &Project{Input: scan, Cols: []string{"id"}}
	if _, ok := p.Next(); !ok {
		t.Fatal("Project.Next returned ok=false on a one-row input")
	}
	if len(scan.Rows[0]) != 3 {
		t.Errorf("Project changed the input row to %v; build a new Row", scan.Rows[0])
	}
}

func TestPipelined(t *testing.T) {
	// A consumer that wants only the first 2 matches (like LIMIT 2)
	// must not force the whole table to be read.
	scan := table(1000)
	plan := &Project{
		Input: &Filter{Input: scan, Pred: func(r Row) bool { return r["even"] == true }},
		Cols:  []string{"id"},
	}
	for range 2 {
		if _, ok := plan.Next(); !ok {
			t.Fatal("expected at least 2 rows")
		}
	}
	if scan.Reads != 4 {
		t.Errorf("Scan handed out %d rows to produce 2 results; a pipelined Filter reads exactly 4", scan.Reads)
	}
}

func TestFilterNoMatch(t *testing.T) {
	f := &Filter{Input: table(5), Pred: func(Row) bool { return false }}
	if r, ok := f.Next(); ok {
		t.Errorf("Filter with no matching rows returned %v", r)
	}
}` },
      expectedOutputDescription: "All four tests pass: correct rows, a new projected row, no extra reads, and correct exhaustion.",
    },
  ],
  realWorld: md(
    "- **PostgreSQL** documents its pipeline (parser, rewriter, planner, executor) in the [\"Overview of PostgreSQL Internals\"](https://www.postgresql.org/docs/current/query-path.html) chapter and exactly how it derives row estimates in [\"How the Planner Uses Statistics\"](https://www.postgresql.org/docs/current/planner-stats-details.html), including the worked examples for most-common values and histograms.\n- **MySQL** documents its join algorithms and the 8.0.18 addition of hash joins in the reference manual; InnoDB's clustered primary key means a secondary-index lookup also traverses the primary-key B-tree ([InnoDB clustered and secondary indexes](https://dev.mysql.com/doc/refman/8.4/en/innodb-index-types.html)).\n- **The iterator model** comes from Goetz Graefe's Volcano work and is used, with variations, by most row-oriented engines. Analytical engines often execute in *batches* of rows (vectorised) or compile plans to code to cut per-row overhead; the plan-tree idea is the same.",
  ),
  goConnection: {
    lessons: ['l2-interfaces', 'l1-func-values-closures', 'l2-maps', 'l5-sql-queries', 'l5-postgresql', 'l5-database-sql-basics'],
    note: md(
      "The executor is a textbook use of Go interfaces (`l2-interfaces`): every operator satisfies `Next() (Row, bool)`, so a `Filter` can sit on top of a `Scan`, a `Join` or another `Filter` without knowing which. Predicates are function values (`l1-func-values-closures`). `database/sql`'s `rows.Next()` / `rows.Scan()` loop is the same pull model at the client: rows stream from the server as you iterate, so always `defer rows.Close()` and check `rows.Err()`.",
      "To see real plans from Go, run `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)` through `db.QueryRowContext` and log the JSON for slow queries in development (`l5-postgresql`).",
    ),
  },
  summary: [
    "PostgreSQL runs every query through parser, rewriter, planner and executor; the planner chooses how, the SQL only says what.",
    "Access paths (seq, index, index-only, bitmap) and join methods (nested loop, hash, merge) each win in different regions of row count and ordering.",
    "Costs are dominated by estimated row counts from ANALYZE statistics; independence assumptions and stale stats are the usual causes of bad plans.",
    "The executor is a tree of iterators: streaming nodes let LIMIT stop early, blocking nodes (Sort, hash build) must consume their input first.",
    "Fix plans by fixing their inputs (statistics, indexes, predicates) before reaching for hints.",
  ],
  furtherReading: [
    { title: 'PostgreSQL: The path of a query', url: 'https://www.postgresql.org/docs/current/query-path.html', kind: 'official' },
    { title: 'PostgreSQL: Planner/optimizer', url: 'https://www.postgresql.org/docs/current/planner-optimizer.html', kind: 'official' },
    { title: 'PostgreSQL: Statistics used by the planner', url: 'https://www.postgresql.org/docs/current/planner-stats.html', kind: 'official' },
    { title: 'PostgreSQL: How the planner uses statistics', url: 'https://www.postgresql.org/docs/current/planner-stats-details.html', kind: 'official' },
    { title: 'PostgreSQL: Query planning configuration (cost constants, GEQO, plan_cache_mode)', url: 'https://www.postgresql.org/docs/current/runtime-config-query.html', kind: 'official' },
    { title: 'PostgreSQL: CREATE STATISTICS', url: 'https://www.postgresql.org/docs/current/sql-createstatistics.html', kind: 'official' },
    { title: 'MySQL 8.4: Optimizing queries with EXPLAIN', url: 'https://dev.mysql.com/doc/refman/8.4/en/using-explain.html', kind: 'official' },
  ],
  thinking: {
    model: 'The planner is a guesser with a price list: it estimates how many rows each step will produce, prices every plan it can think of, and picks the cheapest. Almost every bad plan is a bad row estimate, not a bad algorithm.',
    questions: [
      'How many rows does the planner think each step returns, and how many does it actually return?',
      'Are the statistics fresh, especially after a bulk load or a big delete?',
      'Are my predicates on correlated columns, which the planner assumes are independent?',
      'Can the predicate use an index at all as written (type, function, leading column)?',
      'Is there a LIMIT that lets a streaming plan stop early, or a Sort that must read everything first?',
    ],
    approach: [
      'Find the node where the estimated row count first diverges badly from the actual one.',
      'Ask why: stale stats, correlated columns, an expression the planner cannot see through, or a parameter value very different from typical.',
      'Fix the input: run `ANALYZE`, add extended statistics, rewrite the predicate to be indexable, or add the right index.',
      'Re-run and confirm the estimate is now close; reach for hints or planner settings only as a last, documented resort.',
    ],
    rulesOfThumb: [
      'A sequential scan is often right when a query reads a large fraction of a table.',
      'Nested loop wins for few outer rows with an indexed inner side; hash join wins for large unsorted inputs; merge join wins when both sides arrive sorted.',
      'Run `ANALYZE` after any bulk change; autovacuum will get there, but maybe not before the next query.',
      'Estimates within a few times of actual are usually fine; errors of 100x or more drive plan flips.',
    ],
    misconceptions: [
      { myth: 'If an index exists, the database will use it.', reality: 'The planner uses it only when it estimates the index path is cheaper; for many matching rows, a scan wins.' },
    ],
    models: ['run-it-in-your-head', 'measure-before-optimizing', 'find-the-bottleneck'],
  },
}
