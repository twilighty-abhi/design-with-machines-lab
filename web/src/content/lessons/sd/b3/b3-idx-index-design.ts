import type { Lesson } from '../../../../types/content.ts'
import { fence, md } from './md.ts'

export const lesson: Lesson = {
  id: 'b3-idx-index-design',
  moduleId: 'b3-m3-indexes',
  title: 'Designing indexes: composite, covering and partial',
  minutes: 30,
  objectives: [
    'Order composite index columns from the queries: equality columns first, then one range or ORDER BY column',
    'Predict when an index also removes a Sort, and when ASC/DESC column order matters',
    'Use covering (INCLUDE) indexes for index-only scans, and know what the visibility map has to do with it',
    'Apply partial and expression indexes, including unique partial indexes as business rules',
    'Decide when not to add an index, and spot redundant ones',
  ],
  skills: ['databases', 'performance', 'data-structures'],
  glossary: ['sd-composite-index', 'sd-covering-index', 'sd-partial-index', 'sd-b-tree', 'sd-explain', 'sd-query-planner'],
  intro: md(
    "*Indexes and B-trees* showed what one index is. Real tables need a **set** of indexes, and the hard part is designing it: which columns, in which order, with what extras, and which indexes to leave out.",
    "The rule that drives everything: an index is a sorted list. A query benefits when the rows it wants sit in **one contiguous slice** of that order (so the database seeks once and reads only what it needs), when the order itself is the order the query asked for (so no sort), and when the index entries already contain every column the query reads (so no trip to the table).",
    "Design from the queries, not from the columns. Take the hot queries from `pg_stat_statements`, write down for each one its equality columns, its range column and its `ORDER BY`, and the index almost writes itself.",
  ),
  analogy: md(
    "A phone book is a composite index on *(last name, first name)*. Finding \"Garcia, Maria\" is instant: one seek. Finding every Garcia is one contiguous run of pages. Finding everyone named Maria is hopeless: the Marias are scattered across every surname. The order of the columns decides which questions the book answers.",
    "A *partial* index is a phone book that lists only doctors: tiny, and perfect for \"which doctors live on Elm Street\", useless for anyone else. A *covering* index is a phone book that also prints the street address next to each name, so you never have to look up the person's file.",
  ),
  visual: {
    spec: { kind: 'dblab', props: { scenario: 'sql-execution' } },
    caption: md(
      "The guided steps build up from no index, to an index on `city` that is not selective enough to be used, to a composite `(city, age)` index that serves `city = ... AND age = ...`, cannot serve `age = 30` alone (leftmost prefix), and gives an **Index Only Scan** when the query needs only indexed columns. This is a **simulation** with a toy page-count cost model; PostgreSQL's planner weighs the same factors with more detail.",
    ),
  },
  moreVisuals: [
    {
      spec: { kind: 'dblab', props: { scenario: 'data-growth' } },
      caption: md(
        "The other side of the ledger: every extra index adds page writes to every `INSERT`. Switch between 2, 3 and 4 indexes on the table and compare the writes per `INSERT`. Costs are **modelled**, not measured.",
      ),
    },
  ],
  internals: md(
    "### Composite (multicolumn) indexes",
    "A B-tree on `(a, b, c)` is sorted by `a`, then by `b` within equal `a`, then by `c`. PostgreSQL's documentation states the consequence: the index is most efficient when there are constraints on the **leading** columns; equality constraints on leading columns, plus any inequality on the first column without an equality, limit the portion of the index that is scanned. Conditions on later columns are still checked in the index (cheaper than in the table) but do not shrink the scan.",
    "That gives the classic design rule: **equality columns first, then at most one range column**. For `WHERE customer_id = $1 AND status = 'paid' AND created_at >= $2`, the index `(customer_id, status, created_at)` seeks straight to the slice; `(created_at, customer_id, status)` must read every entry since `$2` and check the other two columns. Among equality columns, order matters less for that query, so pick an order that also serves your *other* queries (a leading `customer_id` also serves `WHERE customer_id = $1`).",
    "PostgreSQL 18 added **skip scan** for B-trees: when the leading column has few distinct values and is not constrained, the index can be probed once per distinct value. It widens what a composite index can serve; it does not replace putting the right column first.",
    "### Indexes that remove a Sort",
    "Because rows come out of a B-tree in key order (forwards or backwards), an index can satisfy `ORDER BY` and let `LIMIT` stop early. After fixing the equality columns, the **next** index column must be the sort column: `(customer_id, created_at)` serves `WHERE customer_id = $1 ORDER BY created_at DESC LIMIT 20` with no Sort node. For mixed directions the index must match: `(a, b)` can be scanned backward to give `a DESC, b DESC`, but `ORDER BY a ASC, b DESC` needs an index declared `(a, b DESC)`. PostgreSQL also lets you set `NULLS FIRST/LAST` per column.",
    "### Covering indexes and index-only scans",
    "If every column a query needs is in the index, PostgreSQL can use an **Index Only Scan**. Since PostgreSQL 11, `INCLUDE` adds non-key payload columns to the leaf entries: `CREATE INDEX ON orders (customer_id) INCLUDE (total)`. Included columns are not part of the search key (they cannot narrow a scan or provide order) and do not participate in uniqueness for a `UNIQUE` index. The catch is MVCC: visibility lives in the heap, so the scan can skip the heap only for pages marked all-visible in the **visibility map**, which VACUUM maintains. On a table with heavy recent updates `Heap Fetches:` stays high until VACUUM catches up.",
    "### Partial indexes",
    "A partial index indexes only rows matching a predicate: `CREATE INDEX ON jobs (run_at) WHERE status = 'pending'`. It is small, cheap to maintain (rows outside the predicate never touch it), and ideal for skewed data where queries target the rare values. The planner uses it only when it can prove the query's `WHERE` implies the index predicate; a query written `WHERE status = $1` with a parameter cannot prove that from a generic plan, so write the constant into the query text. A **unique partial index** expresses a business rule: `CREATE UNIQUE INDEX ON subscriptions (user_id) WHERE active` allows many inactive rows but one active subscription per user.",
    "### Expression indexes",
    "`CREATE INDEX ON users (lower(email))` indexes a computed value; the query must use the **same expression** (`WHERE lower(email) = lower($1)`). The expression is evaluated on every insert and update, and only immutable functions are allowed.",
    "### MySQL (InnoDB) differences",
    "- The table **is** the primary-key B-tree (clustered). Every secondary index entry stores the primary-key columns, so a secondary index on `(customer_id)` already covers `SELECT id ... WHERE customer_id = ?`, and a long primary key makes every secondary index bigger.\n- No partial indexes. Functional key parts (expression indexes) since MySQL 8.0.13; real descending indexes since 8.0; **invisible indexes** (8.0) let you hide an index from the optimizer to test a drop safely.\n- InnoDB requires an index on foreign-key columns and creates one if missing; PostgreSQL does **not** index the referencing side of a foreign key automatically.\n- MySQL also applies the leftmost-prefix rule to multi-column indexes.",
  ),
  deepDive: md(
    "### Worked design: an orders table",
    "Hot queries (from `pg_stat_statements`), and the index each wants:",
    fence(`-- Q1: a customer's recent orders, newest first, page of 20
SELECT id, total, created_at FROM orders
 WHERE customer_id = $1 ORDER BY created_at DESC LIMIT 20;
-- Q2: a customer's unpaid orders
SELECT id FROM orders WHERE customer_id = $1 AND status = 'unpaid';
-- Q3: the job that expires stale carts
SELECT id FROM orders WHERE status = 'cart' AND created_at < now() - interval '7 days';

CREATE INDEX orders_customer_created ON orders (customer_id, created_at) INCLUDE (total);
-- Q1: seek on customer_id, read backwards by created_at, stop after 20 (no Sort).
CREATE INDEX orders_unpaid ON orders (customer_id) WHERE status = 'unpaid';
-- Q2: tiny partial index; only unpaid orders are in it.
CREATE INDEX orders_carts ON orders (created_at) WHERE status = 'cart';
-- Q3: partial index ordered by age; the job scans only old carts.`, 'sql'),
    "A detail in Q1: it selects `id`, which is not in `orders_customer_created`, so PostgreSQL still visits the heap for each of the 20 rows (fine for 20 rows). Adding `id` to `INCLUDE` would allow an index-only scan. In MySQL the primary key `id` is implicitly in every secondary index, so the same index would already cover it.",
    "### Redundant and overlapping indexes",
    "An index on `(a)` is mostly redundant next to `(a, b)`: the composite serves every `WHERE a = ?` query, at the price of a somewhat larger index to read. Two indexes with the same leading columns but different tails are often mergeable. Indexes that back `PRIMARY KEY` and `UNIQUE` constraints are never redundant: they enforce rules.",
    "### Combining indexes",
    "PostgreSQL can combine several indexes for one query with a **BitmapAnd** / **BitmapOr**: build a bitmap of matching row locations from each index, intersect or union them, then visit the heap in page order. That makes several single-column indexes flexible for ad-hoc filters, but a composite index matching a hot query is usually faster.",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Different queries, different index sets',
        design: {
          nodes: [
            { id: 'client', kind: 'client', label: 'Customers', x: 90, y: 240 },
            { id: 'api', kind: 'go-service', label: 'Orders API (Go)', x: 300, y: 240, replicas: 3 },
            { id: 'db', kind: 'postgres', label: 'OLTP primary', x: 560, y: 240, replicas: 2, config: { indexes: '(customer_id, created_at) INCLUDE (total); partial WHERE status=\'unpaid\'', standby: 'physical replica: same indexes' } },
            { id: 'etl', kind: 'worker', label: 'Change consumer', x: 560, y: 460 },
            { id: 'olap', kind: 'postgres', label: 'Reporting database', x: 820, y: 460, config: { indexes: '(created_at), (region, created_at)', feed: 'logical replication / CDC' } },
            { id: 'bi', kind: 'client', label: 'Analysts', x: 880, y: 240 },
          ],
          edges: [
            { id: 'e1', from: 'client', to: 'api', protocol: 'https' },
            { id: 'e2', from: 'api', to: 'db', protocol: 'sql', label: 'point and short range queries' },
            { id: 'e3', from: 'db', to: 'etl', protocol: 'tcp', async: true, label: 'logical decoding' },
            { id: 'e4', from: 'etl', to: 'olap', protocol: 'sql', async: true },
            { id: 'e5', from: 'bi', to: 'olap', protocol: 'sql', label: 'wide scans, aggregates' },
          ],
          flows: [
            {
              id: 'f1', name: 'Customer opens "My orders"',
              steps: [
                { edge: 'e1' },
                { edge: 'e2', note: 'WHERE customer_id = $1 ORDER BY created_at DESC LIMIT 20: one seek in (customer_id, created_at), read 20 entries backwards, no Sort.' },
                { edge: 'e2', reverse: true },
                { edge: 'e1', reverse: true },
              ],
            },
            {
              id: 'f2', name: 'Monthly revenue report',
              steps: [
                { edge: 'e3', note: 'Changes stream out of the primary asynchronously.' },
                { edge: 'e4', note: 'The reporting database has its own schema and indexes tuned for date-range scans.' },
                { edge: 'e5', note: 'Heavy reports run here, so the OLTP primary keeps only the indexes its hot queries need.' },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "A physical (streaming) standby is a byte-for-byte copy of the primary, so it has exactly the primary's indexes: you cannot add a reporting-only index there. To give reports their own indexes without slowing OLTP writes, feed a separate database through logical replication or change data capture. Each store then carries the index set for its own queries.",
    ),
  },
  tradeoffs: md(
    "- **One composite vs several single-column indexes.** A composite that matches a hot query is the fastest option for that query and can remove a sort. Single-column indexes combined with bitmap scans are more flexible for unpredictable filters but slower for any one query. Many composites tailored to many queries multiply write cost.\n- **Covering (`INCLUDE`) vs lean.** Included columns enable index-only scans but enlarge the index, cost more cache, and turn updates to those columns into non-HOT updates (in PostgreSQL, a heap-only tuple update is possible only when no indexed column changes, included columns count).\n- **Partial vs full.** A partial index is small and cheap but serves only queries whose predicate implies it; a query shape change (or a parameterised predicate) silently stops using it.\n- **Expression index vs normalised data.** `lower(email)` indexes work, but storing the email already normalised (or using a case-insensitive type) keeps queries and indexes simpler.\n- **Read speed vs write amplification.** Each index adds work to every insert and to updates of its columns, adds WAL volume and replica lag, and must be vacuumed. On write-heavy tables, fewer and better indexes win.\n- **Index vs no index on small or unselective data.** A few-page table or a column with three equally common values rarely benefits; the planner will choose a sequential scan anyway.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"cmp"
	"fmt"
	"slices"
)

type Order struct {
	ID, Customer, Day int
	Open              bool
}

// Entry is one index entry: a two-column key plus the row's position (TID).
type Entry struct {
	K1, K2, Row int
}

// buildIndex sorts entries by (K1, K2), like a two-column B-tree's leaf level.
func buildIndex(orders []Order, key func(Order) (int, int), keep func(Order) bool) []Entry {
	var idx []Entry
	for i, o := range orders {
		if keep(o) {
			k1, k2 := key(o)
			idx = append(idx, Entry{k1, k2, i})
		}
	}
	slices.SortFunc(idx, func(a, b Entry) int {
		return cmp.Or(cmp.Compare(a.K1, b.K1), cmp.Compare(a.K2, b.K2))
	})
	return idx
}

// scan seeks to the first entry >= (k1, k2) and walks forward while more
// returns true, counting every entry it examines and every match.
func scan(idx []Entry, k1, k2 int, more, match func(Entry) bool) (examined, matched int) {
	i, _ := slices.BinarySearchFunc(idx, Entry{k1, k2, 0}, func(e, t Entry) int {
		return cmp.Or(cmp.Compare(e.K1, t.K1), cmp.Compare(e.K2, t.K2))
	})
	for ; i < len(idx) && more(idx[i]); i++ {
		examined++
		if match(idx[i]) {
			matched++
		}
	}
	return examined, matched
}

func main() {
	orders := make([]Order, 100_000)
	for i := range orders {
		orders[i] = Order{ID: i, Customer: i%1000 + 1, Day: i / 100, Open: i%47 == 0}
	}
	all := func(Order) bool { return true }

	// WHERE customer = 7 AND day >= 900
	custDay := buildIndex(orders, func(o Order) (int, int) { return o.Customer, o.Day }, all)
	e, m := scan(custDay, 7, 900,
		func(x Entry) bool { return x.K1 == 7 },
		func(x Entry) bool { return x.K2 >= 900 })
	fmt.Printf("(customer, day): examined %5d, matched %d\\n", e, m)

	dayCust := buildIndex(orders, func(o Order) (int, int) { return o.Day, o.Customer }, all)
	e, m = scan(dayCust, 900, 0,
		func(x Entry) bool { return true },
		func(x Entry) bool { return x.K2 == 7 })
	fmt.Printf("(day, customer): examined %5d, matched %d\\n", e, m)

	// Partial index: only open orders are indexed.
	openIdx := buildIndex(orders, func(o Order) (int, int) { return o.Customer, o.Day }, func(o Order) bool { return o.Open })
	fmt.Printf("full index: %d entries, partial (open only): %d entries\\n", len(custDay), len(openIdx))
	e, m = scan(openIdx, 1, 0,
		func(x Entry) bool { return x.K1 == 1 },
		func(Entry) bool { return true })
	fmt.Printf("open orders of customer 1 via partial index: examined %d, matched %d\\n", e, m)

	// Covering vs not: SELECT max(day) FROM orders WHERE customer = 7.
	// (customer, day) holds day in the index entry: no row visits.
	// An index on (customer) alone must visit each row to read day.
	custOnly := buildIndex(orders, func(o Order) (int, int) { return o.Customer, 0 }, all)
	maxA, maxB, visits := 0, 0, 0
	scan(custDay, 7, 0, func(x Entry) bool { return x.K1 == 7 }, func(x Entry) bool { maxA = max(maxA, x.K2); return true })
	scan(custOnly, 7, 0, func(x Entry) bool { return x.K1 == 7 }, func(x Entry) bool {
		visits++ // fetch the row from the table (heap)
		maxB = max(maxB, orders[x.Row].Day)
		return true
	})
	fmt.Printf("max(day)=%d with 0 row visits (covering) vs max(day)=%d with %d row visits\\n", maxA, maxB, visits)
}`,
    expectedOutput: `(customer, day): examined    10, matched 10
(day, customer): examined 10000, matched 10
full index: 100000 entries, partial (open only): 2128 entries
open orders of customer 1 via partial index: examined 3, matched 3
max(day)=990 with 0 row visits (covering) vs max(day)=990 with 100 row visits`,
  },
  walkthrough: [
    { lines: [9, 17], text: "An `Order` row and an index `Entry`: two key columns plus the row's position, like PostgreSQL's TID. A composite index is just entries sorted by the first key, then the second." },
    { lines: [19, 32], text: "`buildIndex` builds the leaf level of a two-column B-tree: pick the key columns, optionally keep only some rows (a **partial** index), and sort lexicographically with `cmp.Or`, which falls through to the second comparison only when the first is equal." },
    { lines: [34, 47], text: "`scan` is an index range scan: binary-search to the first entry at or after the start key (the *seek*), then walk forward while `more` holds, counting entries examined and matches. Examined entries are the work; matches are the result." },
    { lines: [49, 54], text: "100,000 orders: 1,000 customers, 1,000 days with 100 orders each, and about 2% of orders open." },
    { lines: [56, 67], text: "`WHERE customer = 7 AND day >= 900` on two indexes. With `(customer, day)` the seek lands on `(7, 900)` and the walk stops when the customer changes: 10 entries examined, 10 matched. With `(day, customer)` the range is on the leading column, so the scan covers every entry from day 900 to the end, 10,000 of them, checking `customer` on each: 1,000x the work for the same 10 rows." },
    { lines: [69, 75], text: "A partial index on open orders only holds 2,128 entries instead of 100,000. Looking up one customer's open orders reads 3 entries, and closed orders never cost index maintenance." },
    { lines: [77, 88], text: "Covering: `max(day)` for customer 7. The `(customer, day)` index has `day` in each entry, so it never touches the table. An index on `customer` alone finds the same 100 rows but must fetch each row to read `day`: 100 random row visits. That is the difference between an Index Only Scan and an Index Scan." },
  ],
  failureExperiment: {
    spec: { kind: 'dblab', props: { scenario: 'sql-execution' } },
    instructions: md(
      "Build the wrong composite index, prove it is wrong, then fix it. Run these SQL statements in the lab's session (it has 2,000 `users` with 8 cities and ages 18 to 67).",
      "1. `CREATE INDEX users_age_city ON users (age, city)` then `EXPLAIN ANALYZE SELECT * FROM users WHERE city = 'Oslo' AND age > 60`. **Expect:** `Seq Scan on users` with `Rows Removed by Filter: 1960`. The range is on the leading column, so the index would have to read every entry with age above 60 across all cities; the planner prefers the scan.\n2. `DROP INDEX users_age_city`, `CREATE INDEX users_city_age ON users (city, age)`, and rerun the query. **Expect:** `Index Scan using users_city_age` with `Index Cond: ((city = 'Oslo') AND (age > 60))`: equality first, range second.\n3. `EXPLAIN ANALYZE SELECT age FROM users WHERE city = 'Oslo' AND age > 60`. **Expect:** `Index Only Scan` with `Heap Fetches: 0` and about a tenth of the pages of step 2: every needed column is in the index.\n4. `EXPLAIN ANALYZE SELECT age FROM users WHERE city = 'Oslo' ORDER BY age LIMIT 3`. **Expect:** `Limit` over the Index Only Scan and **no Sort** node.\n5. Break the index-only scan: `UPDATE users SET age = 70 WHERE city = 'Oslo' AND age = 61`, rerun step 3. **Expect:** `Heap Fetches` above 0, because updated pages are no longer all-visible. Run `VACUUM users` and rerun: `Heap Fetches: 0` again.",
      "Takeaway: column order decides whether an index can bound the scan, and covering only pays off when VACUUM keeps the visibility map current.",
    ),
  },
  production: md(
    "- **Inventory first.** Query `pg_stat_user_indexes` (scans per index) and `pg_indexes` (definitions). Drop indexes with zero scans over a representative period that do not back a constraint, and remember to check replicas, since the same index may serve replica reads.\n- **Index foreign keys** on the referencing side in PostgreSQL when you join on them or delete parents: without one, every `DELETE` of a parent row scans the child table to check the constraint.\n- **Create online.** `CREATE INDEX CONCURRENTLY` on live tables, outside a transaction block; check for `INVALID` leftovers after a failure. In MySQL, InnoDB online DDL builds secondary indexes without blocking writes in most cases.\n- **Test a drop safely.** MySQL 8.0: make the index `INVISIBLE`, watch, then drop. PostgreSQL has no invisible indexes in core; drop on a staging copy with production-like data and compare plans first.\n- **Watch write cost and HOT.** After adding an index, compare `pg_stat_user_tables.n_tup_hot_upd` to `n_tup_upd`: indexing (or `INCLUDE`-ing) a frequently updated column can collapse HOT updates.\n- **Partial index predicates must appear literally.** Check with `EXPLAIN` that parameterised queries from your Go code actually use a partial index; if they do not, put the constant in the SQL text.",
  ),
  mistakes: [
    {
      title: 'Putting the range column first',
      wrong: `CREATE INDEX ON events (created_at, tenant_id);
SELECT * FROM events WHERE tenant_id = $1 AND created_at > now() - interval '1 day';`,
      right: `CREATE INDEX ON events (tenant_id, created_at);`,
      explanation: "With the range column leading, the scan covers every tenant's events for the last day and filters `tenant_id` entry by entry. With the equality column leading, one tenant's recent events form one contiguous slice.",
    },
    {
      title: 'A partial index the query cannot prove it may use',
      wrong: `CREATE INDEX jobs_pending ON jobs (run_at) WHERE status = 'pending';
-- Go: db.QueryContext(ctx, "SELECT id FROM jobs WHERE status = $1 ORDER BY run_at LIMIT 10", "pending")`,
      right: `db.QueryContext(ctx, "SELECT id FROM jobs WHERE status = 'pending' ORDER BY run_at LIMIT 10")`,
      explanation: "The planner uses a partial index only when the query's `WHERE` clause provably implies the index predicate. With a parameter, a generic plan cannot know `$1` is `'pending'`. Put the constant in the SQL text (it is a fixed part of the query, not user input).",
    },
    {
      title: 'Expecting an index-only scan without VACUUM',
      explanation: "An index containing every needed column still visits the heap for any page not marked all-visible in the visibility map. On a busy, frequently updated table, `Heap Fetches` can equal the row count and the \"covering\" index buys little. Tune autovacuum for that table, or accept a regular index scan.",
    },
    {
      title: 'An ORDER BY direction the index cannot provide',
      wrong: `CREATE INDEX ON posts (author_id, pinned, created_at);
SELECT * FROM posts WHERE author_id = $1 ORDER BY pinned DESC, created_at ASC LIMIT 20;`,
      right: `CREATE INDEX ON posts (author_id, pinned DESC, created_at ASC);`,
      explanation: "A B-tree can be read forwards or backwards, which gives `pinned ASC, created_at ASC` or `pinned DESC, created_at DESC`, never a mix. Declare the mixed direction in the index (PostgreSQL, and MySQL 8.0+ which has real descending indexes).",
    },
  ],
  bestPractices: [
    "List each hot query's equality columns, range column and ORDER BY; order index columns as equality, then range or sort.",
    "Prefer one composite index per hot access pattern over many single-column indexes, and drop the single-column index made redundant by a composite with the same leading column.",
    "Use partial indexes for skewed status-like columns and for unique-when-active rules; write their predicates literally in queries.",
    "Add `INCLUDE` columns only for proven hot queries, and keep autovacuum healthy so index-only scans stay index-only.",
    "Index the referencing columns of foreign keys in PostgreSQL; verify every new index with `EXPLAIN (ANALYZE, BUFFERS)` and track usage with `pg_stat_user_indexes`.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: "Index entries on `(country, city)` are kept sorted. At which positions do the `Lyon` entries end up?",
      code: `package main

import (
	"cmp"
	"fmt"
	"slices"
)

type key struct{ Country, City string }

func main() {
	// Entries of an index on (country, city), inserted in any order.
	idx := []key{{"FR", "Paris"}, {"DE", "Lyon"}, {"FR", "Lyon"}, {"BE", "Lyon"}, {"DE", "Berlin"}}
	slices.SortFunc(idx, func(a, b key) int {
		return cmp.Or(cmp.Compare(a.Country, b.Country), cmp.Compare(a.City, b.City))
	})
	for i, k := range idx {
		if k.City == "Lyon" {
			fmt.Print(i, " ")
		}
	}
	fmt.Println()
}`,
      answer: `0 2 3`,
      explanation: "Sorted order is BE/Lyon, DE/Berlin, DE/Lyon, FR/Lyon, FR/Paris. The Lyon entries are not contiguous (position 1 is Berlin), so `WHERE city = 'Lyon'` alone cannot be answered with one seek on this index: it is sorted by country first.",
    },
    {
      kind: 'mcq',
      prompt: "Which index best serves `WHERE tenant_id = $1 AND status = 'open' ORDER BY created_at DESC LIMIT 50`?",
      options: [
        '`(created_at, tenant_id, status)`',
        '`(tenant_id, status, created_at)`',
        '`(status, created_at)`',
        '`(tenant_id)` plus `(created_at)`',
      ],
      answer: 1,
      explanation: "Both equality columns lead, so one seek reaches the slice for this tenant and status; within it entries are ordered by `created_at`, so a backward read returns the newest 50 and stops, with no Sort. A partial index `(tenant_id, created_at) WHERE status = 'open'` would also work and be smaller.",
    },
    {
      kind: 'mcq',
      prompt: "`CREATE INDEX ON orders (customer_id) INCLUDE (total)`. Which statement is true in PostgreSQL?",
      options: [
        '`WHERE total > 100` can use the index to bound its scan',
        '`SELECT total FROM orders WHERE customer_id = $1` can be an index-only scan, if the pages are all-visible',
        'The index returns rows ordered by `total` within each customer',
        'Updating `total` can still be a HOT update',
      ],
      answer: 1,
      explanation: "Included columns are stored in leaf entries but are not search keys: they neither narrow a scan nor provide ordering. They make index-only scans possible (subject to the visibility map), and because they are in an index, updating them rules out HOT.",
    },
    {
      kind: 'mcq',
      prompt: "You need \"at most one active subscription per user\", while keeping any number of cancelled ones. In PostgreSQL, the simplest way to make the database enforce it is:",
      options: [
        'A UNIQUE constraint on `user_id`',
        'A unique partial index: `CREATE UNIQUE INDEX ON subscriptions (user_id) WHERE active`',
        'A check in the Go code before inserting',
        'An index on `(user_id, active)`',
      ],
      answer: 1,
      explanation: "A unique partial index enforces uniqueness only among rows matching the predicate. A plain UNIQUE on `user_id` forbids history; a check in application code races under concurrency; a non-unique index enforces nothing. MySQL has no partial indexes, so there you would need a different design (for example a nullable generated column that is unique).",
    },
  ],
  exercises: [
    {
      id: 'b3-idx-seek-columns',
      title: 'Which index columns does a query use?',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Turn the composite-index rules into code. A `Query` lists its equality columns, at most one range column, and an optional `ORDER BY` column. Implement:",
        "- `SeekColumns(index, q)`: how many **leading** index columns bound the scan: every leading column with an equality, then at most one more if it is the range column. The first index column without a usable condition ends the prefix.\n- `ProvidesOrder(index, q)`: whether reading the index in order already returns rows sorted by `q.OrderBy`. Skip leading index columns that have an equality; the next index column must be the `ORDER BY` column. No `ORDER BY`, or an `ORDER BY` on a column fixed by an equality, needs no sort.",
        "Directions (ASC/DESC) are ignored here: one-column orders can always be read forwards or backwards.",
      ),
      starter: `package main

import "fmt"

// Query describes the parts of a WHERE / ORDER BY clause that matter to a
// B-tree index: columns compared with =, at most one column compared with a
// range (<, <=, >, >=, BETWEEN; "" for none), and an ORDER BY column ("" for none).
type Query struct {
	Eq      []string
	Range   string
	OrderBy string
}

// SeekColumns returns how many leading columns of the index bound the scan
// (are used to seek to the start and stop at the end): every leading column
// that has an equality, then at most one more column if it has the range.
// The first index column with no condition ends the prefix.
func SeekColumns(index []string, q Query) int {
	// TODO: count leading equality columns, then at most one range column
	return 0
}

// ProvidesOrder reports whether reading the index in order (after seeking
// with the equality prefix) returns rows already sorted by q.OrderBy, so
// no Sort step is needed. Skip the leading columns that have an equality;
// the next index column must be the ORDER BY column. An ORDER BY on a column
// that is itself fixed by an equality is trivially satisfied. No ORDER BY
// at all also needs no sort.
func ProvidesOrder(index []string, q Query) bool {
	// TODO: skip leading equality columns; the next one must be q.OrderBy
	return false
}

func main() {
	idx := []string{"customer_id", "status", "created_at"}
	q := Query{Eq: []string{"customer_id", "status"}, Range: "created_at", OrderBy: "created_at"}
	fmt.Println(SeekColumns(idx, q), ProvidesOrder(idx, q))
	q2 := Query{Eq: []string{"customer_id"}, OrderBy: "created_at"}
	fmt.Println(SeekColumns(idx, q2), ProvidesOrder(idx, q2))
}`,
      solution: `package main

import (
	"fmt"
	"slices"
)

// Query describes the parts of a WHERE / ORDER BY clause that matter to a
// B-tree index: columns compared with =, at most one column compared with a
// range (<, <=, >, >=, BETWEEN; "" for none), and an ORDER BY column ("" for none).
type Query struct {
	Eq      []string
	Range   string
	OrderBy string
}

// SeekColumns returns how many leading columns of the index bound the scan
// (are used to seek to the start and stop at the end): every leading column
// that has an equality, then at most one more column if it has the range.
// The first index column with no condition ends the prefix.
func SeekColumns(index []string, q Query) int {
	n := 0
	for _, col := range index {
		if slices.Contains(q.Eq, col) {
			n++
			continue
		}
		if col == q.Range {
			n++
		}
		break
	}
	return n
}

// ProvidesOrder reports whether reading the index in order (after seeking
// with the equality prefix) returns rows already sorted by q.OrderBy, so
// no Sort step is needed. Skip the leading columns that have an equality;
// the next index column must be the ORDER BY column. An ORDER BY on a column
// that is itself fixed by an equality is trivially satisfied. No ORDER BY
// at all also needs no sort.
func ProvidesOrder(index []string, q Query) bool {
	if q.OrderBy == "" || slices.Contains(q.Eq, q.OrderBy) {
		return true
	}
	for _, col := range index {
		if slices.Contains(q.Eq, col) {
			continue
		}
		return col == q.OrderBy
	}
	return false
}

func main() {
	idx := []string{"customer_id", "status", "created_at"}
	q := Query{Eq: []string{"customer_id", "status"}, Range: "created_at", OrderBy: "created_at"}
	fmt.Println(SeekColumns(idx, q), ProvidesOrder(idx, q))
	q2 := Query{Eq: []string{"customer_id"}, OrderBy: "created_at"}
	fmt.Println(SeekColumns(idx, q2), ProvidesOrder(idx, q2))
}`,
      hints: [
        "Loop over index columns: if the column is in q.Eq, count it and continue; otherwise, count it if it equals q.Range, and stop either way.",
        "`slices.Contains(q.Eq, col)` tells you whether a column has an equality.",
        "For ProvidesOrder, return true early for an empty OrderBy or one in q.Eq; then return whether the first index column NOT in q.Eq equals q.OrderBy (false if there is none).",
      ],
      check: { type: 'test', testCode: `package main

import "testing"

func TestSeekColumns(t *testing.T) {
	idx := []string{"a", "b", "c"}
	cases := []struct {
		q    Query
		want int
	}{
		{Query{Eq: []string{"a"}}, 1},
		{Query{Eq: []string{"a", "b"}}, 2},
		{Query{Eq: []string{"a", "b", "c"}}, 3},
		{Query{Eq: []string{"b", "a"}}, 2},             // order in WHERE does not matter
		{Query{Eq: []string{"a"}, Range: "b"}, 2},      // range on the next column bounds the scan
		{Query{Eq: []string{"a", "c"}, Range: "b"}, 2}, // after the range, c cannot narrow it
		{Query{Eq: []string{"a", "c"}}, 1},             // gap at b: c only filters
		{Query{Eq: []string{"b", "c"}}, 0},             // no leading column
		{Query{Range: "a", Eq: []string{"b"}}, 1},      // range first: b cannot bound it
		{Query{Range: "c", Eq: []string{"a"}}, 1},      // gap at b
		{Query{}, 0},
	}
	for _, c := range cases {
		if got := SeekColumns(idx, c.q); got != c.want {
			t.Errorf("SeekColumns(%v, %+v) = %d, want %d", idx, c.q, got, c.want)
		}
	}
}

func TestProvidesOrder(t *testing.T) {
	idx := []string{"a", "b", "c"}
	cases := []struct {
		q    Query
		want bool
	}{
		{Query{OrderBy: "a"}, true},
		{Query{OrderBy: "b"}, false},
		{Query{Eq: []string{"a"}, OrderBy: "b"}, true},
		{Query{Eq: []string{"a"}, OrderBy: "c"}, false},
		{Query{Eq: []string{"a", "b"}, OrderBy: "c"}, true},
		{Query{Eq: []string{"b"}, OrderBy: "c"}, false},
		{Query{Eq: []string{"a"}, Range: "b", OrderBy: "b"}, true},
		{Query{Eq: []string{"a"}, Range: "b", OrderBy: "c"}, false},
		{Query{Eq: []string{"a"}, OrderBy: "a"}, true},
		{Query{Eq: []string{"a"}}, true},
		{Query{Eq: []string{"a", "b", "c"}, OrderBy: "d"}, false},
	}
	for _, c := range cases {
		if got := ProvidesOrder(idx, c.q); got != c.want {
			t.Errorf("ProvidesOrder(%v, %+v) = %v, want %v", idx, c.q, got, c.want)
		}
	}
}` },
      expectedOutputDescription: "`TestSeekColumns` and `TestProvidesOrder` pass for every case.",
    },
  ],
  realWorld: md(
    "- **PostgreSQL** documents each design tool in its indexes chapter: [multicolumn indexes](https://www.postgresql.org/docs/current/indexes-multicolumn.html) (the leading-column rule and skip scan), [ORDER BY and indexes](https://www.postgresql.org/docs/current/indexes-ordering.html), [combining multiple indexes](https://www.postgresql.org/docs/current/indexes-bitmap-scans.html), [partial indexes](https://www.postgresql.org/docs/current/indexes-partial.html) (including a partial unique index example) and [index-only scans and covering indexes](https://www.postgresql.org/docs/current/indexes-index-only-scans.html).\n- **MySQL** documents the leftmost-prefix rule for [multiple-column indexes](https://dev.mysql.com/doc/refman/8.4/en/multiple-column-indexes.html), the clustered layout where secondary indexes carry the primary key ([clustered and secondary indexes](https://dev.mysql.com/doc/refman/8.4/en/innodb-index-types.html)), and [invisible indexes](https://dev.mysql.com/doc/refman/8.4/en/invisible-indexes.html) for testing a drop.\n- **Common pattern**: work queues (`WHERE status = 'pending' ORDER BY run_at LIMIT n FOR UPDATE SKIP LOCKED`) are served by a partial index on `run_at`, which stays tiny however many finished jobs accumulate.",
  ),
  goConnection: {
    lessons: ['l2-slices-package', 'l2-structs', 'l1-func-values-closures', 'l5-sql-schema', 'l5-migrations', 'l5-postgresql'],
    note: md(
      "The example is a composite index in a dozen lines of Go: a slice of structs sorted with `slices.SortFunc` and `cmp.Or` for lexicographic order, searched with `slices.BinarySearchFunc` (`l2-slices-package`). Seeing that a composite index is just a lexicographically sorted slice makes the leftmost-prefix rule obvious.",
      "In a service, indexes live in migrations next to the queries that need them (`l5-sql-schema`, `l5-migrations`). Keep the SQL your repository runs in one place so you can list each query's equality, range and order columns when reviewing an index change; run `CREATE INDEX CONCURRENTLY` in its own non-transactional migration step.",
    ),
  },
  summary: [
    "A composite index is sorted lexicographically: equality columns first, then one range or ORDER BY column, so the wanted rows form one slice.",
    "An index can remove a Sort when the column after the equality prefix is the ORDER BY column (mixed directions need a matching declaration).",
    "INCLUDE columns enable index-only scans but not searching or ordering; index-only scans depend on VACUUM keeping pages all-visible.",
    "Partial indexes are small and can enforce unique-when-active rules, but only serve queries whose WHERE literally implies their predicate.",
    "Every index costs writes, WAL, cache and vacuum work: design one per hot access pattern, index FK columns in PostgreSQL, and drop what is unused.",
  ],
  furtherReading: [
    { title: 'PostgreSQL: Multicolumn indexes', url: 'https://www.postgresql.org/docs/current/indexes-multicolumn.html', kind: 'official' },
    { title: 'PostgreSQL: Indexes and ORDER BY', url: 'https://www.postgresql.org/docs/current/indexes-ordering.html', kind: 'official' },
    { title: 'PostgreSQL: Partial indexes', url: 'https://www.postgresql.org/docs/current/indexes-partial.html', kind: 'official' },
    { title: 'PostgreSQL: Indexes on expressions', url: 'https://www.postgresql.org/docs/current/indexes-expressional.html', kind: 'official' },
    { title: 'PostgreSQL: Index-only scans and covering indexes', url: 'https://www.postgresql.org/docs/current/indexes-index-only-scans.html', kind: 'official' },
    { title: 'MySQL 8.4: Multiple-column indexes', url: 'https://dev.mysql.com/doc/refman/8.4/en/multiple-column-indexes.html', kind: 'official' },
    { title: 'Use The Index, Luke: SQL indexing for developers', url: 'https://use-the-index-luke.com/', kind: 'book' },
  ],
  thinking: {
    model: 'A composite index is a phone book sorted by last name, then first name. It answers "Smith, any first name between A and F" in one contiguous slice, but not "anyone named John". Design so each hot query\'s rows sit in one slice, in the order the query wants.',
    questions: [
      'Which queries are hot, and what exactly do they filter on, sort by and return?',
      'Which predicates are equality and which are range?',
      'Can the index also hand rows back in ORDER BY order and remove a Sort?',
      'Would including the returned columns allow an index-only scan, and is the table vacuumed enough for it to pay?',
      'What does this index cost on every insert and update, and does an existing index already cover it?',
    ],
    approach: [
      'Collect the hot queries from `pg_stat_statements` rather than guessing.',
      'For each, order columns: equality columns first, then one range or ORDER BY column, then optional INCLUDE columns.',
      'Use a partial index when the query always targets a small subset, and write the query\'s WHERE to match the index predicate exactly.',
      'Verify with EXPLAIN that the plan uses the index as intended and the Sort is gone.',
      'Check for unused or redundant indexes and drop them.',
    ],
    rulesOfThumb: [
      'Equality before range; only the first range column can narrow the slice.',
      'An index on (a, b) usually makes an index on (a) alone redundant.',
      'A unique partial index is a clean way to say "only one active row per user".',
      'Every index slows writes and takes cache space; a write-heavy table deserves fewer, better indexes.',
    ],
    misconceptions: [
      { myth: 'More indexes always make a database faster.', reality: 'They speed some reads and slow every write, take memory and add vacuum work; unused ones are pure cost.' },
      { myth: 'Column order in a composite index does not matter.', reality: 'It decides which queries can use the index at all and whether they read one slice or many.' },
    ],
    models: ['read-write-ratio', 'name-the-tradeoff', 'measure-before-optimizing'],
  },
}
