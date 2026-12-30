import type { Lesson } from '../../../../types/content.ts'
import { fence, md } from './md.ts'

export const lesson: Lesson = {
  id: 'b3-rel-joins-aggregation',
  moduleId: 'b3-m1-relational-model',
  title: 'Joins, grouping and window functions',
  minutes: 30,
  objectives: [
    'Predict the rows produced by inner, left, right, full and cross joins, including NULL-extended rows',
    'Use GROUP BY, aggregates and HAVING, and know the logical order in which a query is evaluated',
    'Avoid the classic mistakes: COUNT(*) on outer joins, filters that turn a LEFT JOIN into an inner join, and fan-out double counting',
    'Use window functions (ROW_NUMBER, RANK, running SUM) and explain ROWS versus the default RANGE frame',
    'Implement LEFT JOIN + GROUP BY and top-N-per-group in Go',
  ],
  skills: ['databases', 'data-structures'],
  glossary: ['sd-query-planner', 'sd-explain', 'sd-denormalization', 'sd-read-replica'],
  intro: md(
    "Real questions span tables: *orders with their customer's name*, *revenue per country*, *each customer's three largest orders*. SQL answers them with three tools. **Joins** combine rows from several tables. **Grouping** collapses many rows into one per group with aggregates (`COUNT`, `SUM`, `AVG`). **Window functions** compute a value over a group of related rows *without* collapsing them: a rank, a running total, the previous row's value.",
    "Each tool has one or two traps that produce plausible but wrong numbers with no error: a LEFT JOIN that quietly became an inner join, a count of 1 for customers with no orders, revenue counted three times because two one-to-many joins multiplied the rows. This lesson builds the mental model that makes those traps visible.",
  ),
  analogy: md(
    "Picture two stacks of index cards: customers and orders. An **inner join** pairs every order card with its customer card and throws away cards that have no partner. A **left join** keeps every customer card, stapling a blank order card to customers who never ordered.",
    "**GROUP BY** is sorting the stapled pairs into one pile per customer and writing a single summary card per pile (count, sum); the individual cards are gone. A **window function** writes the summary *on every card in the pile* instead (\"you are this customer's 2nd largest order; running total so far: 140\"), so you keep all the cards.",
  ),
  visual: {
    spec: { kind: 'dblab', props: { scenario: 'sql-execution' } },
    caption: md(
      "Run the guided steps through to the joins at the end: an index nested loop joins 5 orders to their users through `users_pkey` (inner side runs `loops=5`), then a join whose inner side has no index scans all of `orders`, until `orders_user` is created. This is a **simulation**: the teaching engine supports one inner equality `JOIN`, `WHERE`, `ORDER BY`, `LIMIT` and `COUNT(*)`, and only nested-loop joins. Outer joins, `GROUP BY` and window functions are not in the lab; the Go example models them.",
    ),
  },
  internals: md(
    "### Join kinds (general SQL)",
    "- `A CROSS JOIN B`: every pair, |A| × |B| rows. Every other join is conceptually a cross join followed by a filter.\n- `A [INNER] JOIN B ON cond`: pairs where `cond` is TRUE. Rows without a partner disappear.\n- `A LEFT [OUTER] JOIN B ON cond`: the inner join, **plus** every A row with no partner, padded with NULLs for B's columns. `RIGHT JOIN` is the mirror; `FULL JOIN` keeps unmatched rows from both sides.\n- A join multiplies: if a customer has 3 orders, the customer row appears 3 times. Joining two independent one-to-many relationships (orders *and* payments) produces orders × payments rows per customer, which is the **fan-out** trap.\n- `ON` vs `WHERE`: for inner joins they are interchangeable. For outer joins they are not: a condition in `ON` decides which B rows match (unmatched A rows survive), while a condition on B's columns in `WHERE` runs after the join and removes the NULL-padded rows, turning the LEFT JOIN back into an inner join.",
    "### Logical evaluation order",
    "A `SELECT` is evaluated *as if* in this order (the planner may physically reorder anything that keeps the result):",
    "1. `FROM` and `JOIN ... ON`\n2. `WHERE` (filters rows; no aggregates allowed)\n3. `GROUP BY` (one row per group)\n4. `HAVING` (filters groups; aggregates allowed)\n5. window functions (`... OVER (...)`)\n6. `SELECT` list (expressions, aliases)\n7. `DISTINCT`\n8. `ORDER BY` (can use select-list aliases)\n9. `LIMIT` / `OFFSET` (PostgreSQL also spells it `FETCH FIRST n ROWS ONLY`)",
    "That order explains several errors: you cannot use a select alias in `WHERE`, you cannot filter on a window function in `WHERE` (wrap it in a subquery or CTE), and `HAVING` exists because `WHERE` runs before groups exist.",
    "### Grouping rules",
    "With `GROUP BY`, every select-list column must be grouped, aggregated, or **functionally dependent** on the grouped columns. PostgreSQL accepts `SELECT c.id, c.name, COUNT(*) ... GROUP BY c.id` when `c.id` is the primary key of `c`. MySQL with `ONLY_FULL_GROUP_BY` (enabled by default since 5.7.5) applies the same rule; with it disabled, MySQL returns an arbitrary value for ungrouped columns. Aggregates skip NULLs (`COUNT(col)`, `SUM`, `AVG`); `COUNT(*)` counts rows; `SUM` of no values is NULL, so wrap it as `COALESCE(SUM(x), 0)` when you want 0.",
    "PostgreSQL also supports `count(*) FILTER (WHERE status = 'paid')` (conditional aggregates; in MySQL use `SUM(status = 'paid')` or `SUM(CASE ... END)`), and `GROUPING SETS`, `ROLLUP` and `CUBE` for subtotals.",
    "### Window functions",
    "`f(...) OVER (PARTITION BY p ORDER BY o frame)` computes `f` over the rows of the current row's partition. Ranking functions: `ROW_NUMBER()` (1, 2, 3, ties broken arbitrarily unless `ORDER BY` is unique), `RANK()` (1, 1, 3), `DENSE_RANK()` (1, 1, 2). Offset functions: `LAG`, `LEAD`, `FIRST_VALUE`. Any aggregate becomes a window function with `OVER`.",
    "The **frame** matters for aggregates. PostgreSQL documents that with `ORDER BY` the default frame is `RANGE UNBOUNDED PRECEDING`, i.e. from the partition start to the current row **and its peers** (rows with equal `ORDER BY` values). So a \"running total\" over tied values jumps by both rows at once. Write `ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW` when you mean physical rows. MySQL supports window functions since 8.0 with the same default frame.",
    "### How joins are executed",
    "The planner chooses among **nested loop** (for each outer row, look up matches; great with an index on the inner side and few outer rows), **hash join** (build a hash table on the smaller input, probe with the other; good for large unsorted equi-joins), and **merge join** (walk two sorted inputs). `GROUP BY` runs as **HashAggregate** or as sort-then-group (**GroupAggregate**). Module 2 covers how it chooses.",
  ),
  deepDive: md(
    "### Top-N per group from Go",
    "\"Each customer's three largest orders\" is the canonical window-function query. Doing it in Go would mean fetching every order; in SQL the database ranks and filters, and an index on `(customer_id, total_cents DESC)` can make it cheap.",
    fence(`// Not runnable here: needs a PostgreSQL server.
// Top 3 orders per customer, computed in the database with a window function.
const topOrders = \`
SELECT customer_id, id, total_cents
FROM (
  SELECT o.customer_id, o.id, o.total_cents,
         ROW_NUMBER() OVER (PARTITION BY o.customer_id
                            ORDER BY o.total_cents DESC, o.id) AS rn
  FROM orders o
  WHERE o.created_at >= $1
) ranked
WHERE rn <= 3
ORDER BY customer_id, rn\`

type TopOrder struct {
	CustomerID, OrderID, TotalCents int64
}

func TopOrders(ctx context.Context, db *sql.DB, since time.Time) ([]TopOrder, error) {
	rows, err := db.QueryContext(ctx, topOrders, since)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []TopOrder
	for rows.Next() {
		var t TopOrder
		if err := rows.Scan(&t.CustomerID, &t.OrderID, &t.TotalCents); err != nil {
			return nil, err
		}
		out = append(out, t)
	}
	return out, rows.Err()
}`),
    "PostgreSQL also has `SELECT DISTINCT ON (customer_id) ... ORDER BY customer_id, total_cents DESC` for top-1 per group (a PostgreSQL extension), and `LATERAL` joins (`JOIN LATERAL (SELECT ... LIMIT 3) ON true`), which run a small indexed subquery per outer row and are often fastest when there are few groups and an index matches.",
    "### Semi-joins and anti-joins",
    "`WHERE EXISTS (SELECT 1 FROM orders o WHERE o.customer_id = c.id)` is a **semi-join**: it returns each customer once, however many orders match, so it never fans out. `NOT EXISTS` is an **anti-join**. Prefer them to `JOIN ... DISTINCT` when you only need to know whether a match exists.",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Keeping heavy aggregation away from the OLTP primary',
        design: {
          nodes: [
            { id: 'client', kind: 'client', label: 'Shop clients', x: 90, y: 200 },
            { id: 'api', kind: 'go-service', label: 'Orders API (Go)', x: 330, y: 200, replicas: 3 },
            { id: 'primary', kind: 'postgres', label: 'PostgreSQL primary', x: 640, y: 200, config: { workload: 'short indexed joins' } },
            { id: 'replica', kind: 'postgres', label: 'Reporting replica', x: 640, y: 450, config: { workload: 'GROUP BY, window functions' } },
            { id: 'bi', kind: 'go-service', label: 'Reports service (Go)', x: 330, y: 450 },
            { id: 'analyst', kind: 'client', label: 'Analysts', x: 90, y: 450 },
          ],
          edges: [
            { id: 'e1', from: 'client', to: 'api', protocol: 'https' },
            { id: 'e2', from: 'api', to: 'primary', protocol: 'sql', label: 'JOIN by key, LIMIT 20' },
            { id: 'e3', from: 'primary', to: 'replica', protocol: 'tcp', async: true, label: 'WAL streaming' },
            { id: 'e4', from: 'analyst', to: 'bi', protocol: 'https' },
            { id: 'e5', from: 'bi', to: 'replica', protocol: 'sql', label: 'revenue per day, top-N per customer' },
          ],
          flows: [
            {
              id: 'f1', name: 'Order page: one customer, recent orders',
              steps: [
                { edge: 'e1', note: 'GET /customers/7/orders' },
                { edge: 'e2', note: 'customers JOIN orders WHERE c.id = $1 ORDER BY created_at DESC LIMIT 20: an index nested loop touching a few pages.' },
                { edge: 'e2', reverse: true },
                { edge: 'e1', reverse: true },
              ],
            },
            {
              id: 'f2', name: 'Monthly revenue report',
              steps: [
                { edge: 'e4', note: 'An analyst opens the dashboard.' },
                { edge: 'e5', note: 'GROUP BY month with SUM, plus RANK() OVER (PARTITION BY month ...): scans millions of rows, hash-aggregates and sorts.' },
                { edge: 'e5', reverse: true, note: 'Results may lag the primary by the replication delay, which is acceptable for a report.' },
                { edge: 'e4', reverse: true },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "OLTP queries join a few rows by key; reports aggregate millions. Running both on one server lets a report's sorts and hash tables evict the OLTP working set from memory. A read replica (or a separate analytics store) isolates them, at the cost of slightly stale numbers. The replication lessons in module 6 cover the trade-offs.",
    ),
  },
  tradeoffs: md(
    "- **Aggregate in SQL vs in Go.** The database aggregates next to the data and sends one row per group; Go aggregation ships every row over the network and holds it in memory. Do it in SQL unless the logic cannot be expressed there or the data is already in memory.\n- **One big join vs several queries.** A single query lets the planner pick join order and algorithms and makes one round trip. Several queries (fetch customers, then `WHERE customer_id = ANY($1)` for orders) avoid fan-out duplication and huge result rows, and are easier to cache. The anti-pattern is N+1: one query per parent row in a loop.\n- **Window functions vs self-joins or correlated subqueries.** Windows compute ranks and running totals in one pass over sorted data; the alternatives often re-scan. Windows still sort each partition, which needs memory (`work_mem` in PostgreSQL) or spills to disk.\n- **Precomputed aggregates (denormalization) vs computing on read.** A `customer_stats` table or materialized view makes dashboards instant but must be kept in sync and can be stale. Compute on read until it is measurably too slow.\n- **Exact vs approximate.** `COUNT(DISTINCT user_id)` over billions of rows is expensive; analytics systems often accept approximate counts (HyperLogLog) for speed.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"slices"
)

type Customer struct {
	ID   int
	Name string
}

type Order struct {
	ID, CustomerID, Total int
}

func main() {
	customers := []Customer{{1, "ann"}, {2, "bob"}, {3, "cy"}}
	orders := []Order{{10, 1, 30}, {11, 1, 70}, {12, 2, 20}, {13, 1, 70}}

	// INNER JOIN: only pairs that satisfy ON. cy has no orders, so cy vanishes.
	fmt.Println("-- inner join")
	for _, c := range customers {
		for _, o := range orders {
			if o.CustomerID == c.ID {
				fmt.Println(c.Name, o.ID, o.Total)
			}
		}
	}

	// LEFT JOIN + GROUP BY: every customer survives; unmatched rows get NULLs.
	// COUNT(*) counts the NULL-extended row; COUNT(o.id) skips NULLs.
	fmt.Println("-- left join, group by customer")
	for _, c := range customers {
		countStar, countID, sum := 0, 0, 0
		matched := false
		for _, o := range orders {
			if o.CustomerID == c.ID {
				matched = true
				countStar++
				countID++
				sum += o.Total
			}
		}
		if !matched {
			countStar = 1 // one row: (cy, NULL, NULL)
		}
		total := "NULL" // SUM over no non-NULL values is NULL, not 0
		if countID > 0 {
			total = fmt.Sprint(sum)
		}
		fmt.Printf("%-4s count(*)=%d count(o.id)=%d sum=%s\\n", c.Name, countStar, countID, total)
	}

	// HAVING filters groups after aggregation: customers with sum(total) > 50.
	fmt.Println("-- having sum(total) > 50")
	sums := map[int]int{}
	for _, o := range orders {
		sums[o.CustomerID] += o.Total
	}
	for _, c := range customers {
		if sums[c.ID] > 50 {
			fmt.Println(c.Name, sums[c.ID])
		}
	}

	// Window functions keep every row and add a value computed over a partition:
	// ROW_NUMBER(), RANK() and SUM(total) with a ROWS frame and with the default RANGE frame.
	fmt.Println("-- window over (partition by customer order by total desc)")
	byCust := slices.Clone(orders)
	slices.SortStableFunc(byCust, func(a, b Order) int {
		if a.CustomerID != b.CustomerID {
			return a.CustomerID - b.CustomerID
		}
		return b.Total - a.Total
	})
	rowNum, rank, rows := 0, 0, 0
	for i, o := range byCust {
		if i == 0 || o.CustomerID != byCust[i-1].CustomerID {
			rowNum, rank, rows = 0, 0, 0 // new partition
		}
		rowNum++
		if rowNum == 1 || o.Total != byCust[i-1].Total {
			rank = rowNum // ties share a rank; the next distinct value skips ahead
		}
		rows += o.Total // ROWS frame: everything up to this physical row
		rng := 0        // RANGE frame (the default): up to this row AND its peers (equal totals)
		for _, p := range byCust {
			if p.CustomerID == o.CustomerID && p.Total >= o.Total {
				rng += p.Total
			}
		}
		fmt.Printf("cust=%d order=%d total=%d row_number=%d rank=%d rows_sum=%d range_sum=%d\\n",
			o.CustomerID, o.ID, o.Total, rowNum, rank, rows, rng)
	}
}`,
    expectedOutput: `-- inner join
ann 10 30
ann 11 70
ann 13 70
bob 12 20
-- left join, group by customer
ann  count(*)=3 count(o.id)=3 sum=170
bob  count(*)=1 count(o.id)=1 sum=20
cy   count(*)=1 count(o.id)=0 sum=NULL
-- having sum(total) > 50
ann 170
-- window over (partition by customer order by total desc)
cust=1 order=11 total=70 row_number=1 rank=1 rows_sum=70 range_sum=140
cust=1 order=13 total=70 row_number=2 rank=1 rows_sum=140 range_sum=140
cust=1 order=10 total=30 row_number=3 rank=3 rows_sum=170 range_sum=170
cust=2 order=12 total=20 row_number=1 rank=1 rows_sum=20 range_sum=20`,
  },
  walkthrough: [
    { lines: [8, 19], text: "Two tiny tables. Customer cy (id 3) has no orders, and ann has two orders with the same total (70), which matters for ranking." },
    { lines: [21, 29], text: "An inner join as a nested loop: for each customer, for each order, emit the pair when `ON` holds. cy never appears. This is literally the nested-loop join algorithm, minus the index that makes the inner loop fast." },
    { lines: [31, 53], text: "LEFT JOIN plus GROUP BY. For cy, the join emits one NULL-padded row, so `COUNT(*)` is 1 while `COUNT(o.id)` is 0, and `SUM(o.total)` is NULL (not 0), because aggregates skip NULLs and SUM of nothing is NULL." },
    { lines: [55, 65], text: "HAVING runs after aggregation, so it can test `SUM(total) > 50`. A WHERE clause could not: it runs before groups exist." },
    { lines: [67, 76], text: "Window functions need each partition in `ORDER BY` order, so sort by customer, then total descending. The sort is stable, so the two 70s keep input order (11 before 13); in SQL their relative order is **not** defined unless you add a tiebreaker such as `id`." },
    { lines: [77, 95], text: "One pass computes `ROW_NUMBER` (always increments), `RANK` (ties share a rank, then it skips to 3), a `ROWS`-frame running sum (70, 140, 170), and the default `RANGE`-frame sum, which includes peers: both 70s see 140. Every input row is still in the output: windows do not collapse rows." },
  ],
  failureExperiment: {
    spec: { kind: 'dblab', props: { scenario: 'sql-execution' } },
    instructions: md(
      "Produce the fan-out trap and a vanishing row in the lab (it supports one inner equality join and `COUNT(*)`).",
      "1. Run the guided steps once so the `users` and `orders` tables exist. `SELECT COUNT(*) FROM orders WHERE user_id = 7` **returns 2.**\n2. `CREATE TABLE payments (id int PRIMARY KEY, user_id int, amount int)` and `INSERT INTO payments VALUES (1, 7, 40), (2, 7, 40), (3, 7, 70)`.\n3. `SELECT o.id, o.amount, p.id, p.amount FROM orders o JOIN payments p ON p.user_id = o.user_id WHERE o.user_id = 7`. **Expect:** 6 rows, each order repeated once per payment. Any `SUM(o.amount)` over this result would count each order 3 times, and `SUM(p.amount)` each payment twice. Fix: aggregate each child table separately (subqueries or CTEs), then join the per-customer totals.\n4. `INSERT INTO users VALUES (2001, 'newbie', 'Oslo', 30)` then `SELECT COUNT(*) FROM users u JOIN orders o ON o.user_id = u.id WHERE u.id = 2001`. **Expect:** 0: an inner join drops users without orders. In PostgreSQL a `LEFT JOIN` keeps them (the lab has no outer joins), and `COUNT(*)` would then return 1 while `COUNT(o.id)` returns 0.\n5. Re-run the join from step 3 with `EXPLAIN ANALYZE`. **Expect:** a Nested Loop whose inner side (the scan of `payments`) shows `loops=2`: it runs once per outer order row and returns 3 rows each time, 6 in total. The multiplication happens in the executor, not just on paper.",
    ),
  },
  production: md(
    "- **Index join keys.** The columns on the inner side of frequent joins (usually foreign keys) need indexes, or every join is a scan. Check `EXPLAIN (ANALYZE, BUFFERS)` for Seq Scans inside loops.\n- **Bound your result sets.** Aggregation queries scan a lot; give them a time range (`WHERE created_at >= $1`) that an index can use, and set a `statement_timeout` for report endpoints so one slow report cannot hold connections forever.\n- **Watch memory and spills.** Hash joins, hash aggregates, sorts and window functions use `work_mem` per operation (several per query, times concurrent queries) in PostgreSQL; when they exceed it they spill to temporary files. `EXPLAIN ANALYZE` shows `Sort Method: external merge  Disk: ...` and `log_temp_files` logs spills.\n- **Deterministic ordering.** Add a unique tiebreaker to every `ORDER BY` used for pagination or `ROW_NUMBER`, or results change between runs.\n- **Move heavy analytics off the primary**: a read replica, a materialized view refreshed on a schedule, or a columnar analytics store when aggregation dominates.",
  ),
  mistakes: [
    {
      title: 'A WHERE on the right table turns a LEFT JOIN into an inner join',
      wrong: `SELECT c.name, COUNT(o.id)
FROM customers c
LEFT JOIN orders o ON o.customer_id = c.id
WHERE o.status = 'paid'
GROUP BY c.id, c.name;`,
      right: `SELECT c.name, COUNT(o.id)
FROM customers c
LEFT JOIN orders o ON o.customer_id = c.id AND o.status = 'paid'
GROUP BY c.id, c.name;`,
      explanation: "For customers without paid orders, the join produces a NULL-padded row; `WHERE o.status = 'paid'` is UNKNOWN for it, so the row is dropped and those customers vanish from the report. Conditions on the optional side belong in `ON`.",
    },
    {
      title: 'COUNT(*) after a LEFT JOIN',
      wrong: `SELECT c.name, COUNT(*) AS orders
FROM customers c LEFT JOIN orders o ON o.customer_id = c.id
GROUP BY c.id, c.name;   -- customers with no orders show 1`,
      right: `SELECT c.name, COUNT(o.id) AS orders, COALESCE(SUM(o.total), 0) AS total
FROM customers c LEFT JOIN orders o ON o.customer_id = c.id
GROUP BY c.id, c.name;`,
      explanation: "`COUNT(*)` counts the NULL-padded row. Count a non-nullable column from the optional side (its primary key) instead, and `COALESCE` sums if the API should return 0 rather than null.",
    },
    {
      title: 'Summing across two one-to-many joins (fan-out)',
      wrong: `SELECT c.id, SUM(o.total) AS ordered, SUM(p.amount) AS paid
FROM customers c
JOIN orders o   ON o.customer_id = c.id
JOIN payments p ON p.customer_id = c.id
GROUP BY c.id;`,
      right: `WITH o AS (SELECT customer_id, SUM(total) AS ordered FROM orders GROUP BY customer_id),
     p AS (SELECT customer_id, SUM(amount) AS paid FROM payments GROUP BY customer_id)
SELECT c.id, COALESCE(o.ordered, 0), COALESCE(p.paid, 0)
FROM customers c
LEFT JOIN o ON o.customer_id = c.id
LEFT JOIN p ON p.customer_id = c.id;`,
      explanation: "With 2 orders and 3 payments, the join yields 6 rows per customer: each order total is summed 3 times and each payment twice. Aggregate each child table to one row per customer first, then join. `DISTINCT` inside `SUM` is not a fix: it would merge two different payments of the same amount.",
    },
    {
      title: 'Filtering on a window function in WHERE',
      wrong: `SELECT id, ROW_NUMBER() OVER (PARTITION BY customer_id ORDER BY total DESC) AS rn
FROM orders
WHERE rn <= 3;   -- ERROR: column "rn" does not exist`,
      right: `SELECT * FROM (
  SELECT id, customer_id,
         ROW_NUMBER() OVER (PARTITION BY customer_id ORDER BY total DESC, id) AS rn
  FROM orders
) t
WHERE rn <= 3;`,
      explanation: "Window functions are evaluated after `WHERE`, `GROUP BY` and `HAVING`, so neither the alias nor the function can be used there. Compute it in a subquery or CTE and filter outside. Add `id` to the window's `ORDER BY` so ties rank deterministically.",
    },
  ],
  bestPractices: [
    "Put conditions on the optional side of an outer join in `ON`; put conditions on the preserved side in `WHERE`.",
    "Count with `COUNT(child.pk)` after outer joins and wrap sums in `COALESCE` when callers expect zero.",
    "Aggregate each one-to-many child to one row per parent before joining several of them.",
    "Make window `ORDER BY` clauses unique (add the primary key) and state the frame (`ROWS BETWEEN ...`) for running totals.",
    "Use `EXISTS` / `NOT EXISTS` when you only need to know whether a match exists.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: "`customers` has 10 rows; 7 have at least one order and `orders` has 25 rows, all with a valid customer. How many rows does `SELECT * FROM customers c LEFT JOIN orders o ON o.customer_id = c.id` return?",
      options: ["10", "25", "28", "250"],
      answer: 2,
      explanation: "The inner part produces one row per order (25); the 3 customers without orders each add one NULL-padded row: 28. A cross join would give 250.",
    },
    {
      kind: 'predict',
      prompt: "This program mimics `SELECT COUNT(*), SUM(o.total), SUM(p.amount)` for one customer joined to both its orders and its payments. What does it print?",
      code: `package main

import "fmt"

func main() {
	// One customer with 2 orders and 3 payments.
	orders := []int{100, 50}      // order totals
	payments := []int{40, 40, 70} // payment amounts

	// SELECT SUM(o.total), SUM(p.amount)
	// FROM customers c JOIN orders o ON ... JOIN payments p ON ...
	sumOrders, sumPayments, rows := 0, 0, 0
	for _, o := range orders {
		for _, p := range payments {
			rows++
			sumOrders += o
			sumPayments += p
		}
	}
	fmt.Println(rows, sumOrders, sumPayments)
}`,
      answer: `6 450 300`,
      explanation: "2 orders × 3 payments = 6 joined rows. Each order total appears 3 times (150 × 3 = 450 instead of 150) and each payment twice (150 × 2 = 300 instead of 150). That is the fan-out trap: aggregate per child table before joining.",
    },
    {
      kind: 'mcq',
      prompt: "In PostgreSQL, `SUM(amount) OVER (ORDER BY day)` is computed over rows where two rows share the same `day`. What does each of those two rows show?",
      options: [
        "Different values: the first includes only itself, the second includes both",
        "The same value, including both rows, because the default frame is RANGE and includes peers",
        "NULL, because the ORDER BY is not unique",
        "An error: window ORDER BY must be unique",
      ],
      answer: 1,
      explanation: "With `ORDER BY` and no frame clause, the frame is `RANGE BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW`, which includes the current row's peers. Use `ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW` (and a unique order) for a per-row running total.",
    },
    {
      kind: 'findbug',
      prompt: "This report should list **every** customer with their number of orders in 2026 (0 if none), but customers without 2026 orders are missing. Click the buggy line.",
      code: `SELECT c.id, c.name, COUNT(o.id) AS orders_2026
FROM customers c
LEFT JOIN orders o ON o.customer_id = c.id
WHERE o.created_at >= DATE '2026-01-01'
GROUP BY c.id, c.name
ORDER BY c.id;`,
      bugLines: [4],
      explanation: "The date filter on `o` in `WHERE` removes the NULL-padded rows of customers without 2026 orders. Move it into the join: `LEFT JOIN orders o ON o.customer_id = c.id AND o.created_at >= DATE '2026-01-01'`. `COUNT(o.id)` is already correct.",
    },
  ],
  exercises: [
    {
      id: 'b3-rel-left-join-group',
      title: 'LEFT JOIN + GROUP BY, NULLs included',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Implement `OrdersPerCustomer`, the Go equivalent of:",
        fence(`SELECT c.name, COUNT(o.id), SUM(o.total)
FROM customers c LEFT JOIN orders o ON o.customer_id = c.id
GROUP BY c.id, c.name`, 'sql'),
        "Return one `Summary` per customer, in the order of `customers`. Customers without orders must appear with `Orders: 0` and `Total: nil` (SQL's NULL). A real total of 0 must be a non-nil pointer to 0. Orders whose customer does not exist are ignored. The starter behaves like an inner join.",
      ),
      starter: `package main

import "fmt"

type Customer struct {
	ID   int
	Name string
}

type Order struct {
	ID, CustomerID, Total int
}

// Summary is one output row of:
//
//	SELECT c.name, COUNT(o.id), SUM(o.total)
//	FROM customers c LEFT JOIN orders o ON o.customer_id = c.id
//	GROUP BY c.id, c.name
//
// Total is nil when SUM has no non-NULL input (SQL returns NULL, not 0).
type Summary struct {
	Name   string
	Orders int
	Total  *int
}

// OrdersPerCustomer returns one Summary per customer, in the order of customers.
func OrdersPerCustomer(customers []Customer, orders []Order) []Summary {
	// This behaves like an INNER JOIN: customers without orders vanish,
	// and the total starts at 0 instead of NULL.
	// TODO: keep every customer (LEFT JOIN) and leave Total nil when there are no orders.
	var out []Summary
	for _, c := range customers {
		s := Summary{Name: c.Name, Total: new(int)}
		for _, o := range orders {
			if o.CustomerID == c.ID {
				s.Orders++
				*s.Total += o.Total
			}
		}
		if s.Orders > 0 {
			out = append(out, s)
		}
	}
	return out
}

func main() {
	cs := []Customer{{1, "ann"}, {2, "bob"}, {3, "cy"}}
	os := []Order{{10, 1, 30}, {11, 1, 70}, {12, 2, 20}}
	for _, s := range OrdersPerCustomer(cs, os) {
		if s.Total == nil {
			fmt.Println(s.Name, s.Orders, "NULL")
		} else {
			fmt.Println(s.Name, s.Orders, *s.Total)
		}
	}
}`,
      solution: `package main

import "fmt"

type Customer struct {
	ID   int
	Name string
}

type Order struct {
	ID, CustomerID, Total int
}

// Summary is one output row of:
//
//	SELECT c.name, COUNT(o.id), SUM(o.total)
//	FROM customers c LEFT JOIN orders o ON o.customer_id = c.id
//	GROUP BY c.id, c.name
//
// Total is nil when SUM has no non-NULL input (SQL returns NULL, not 0).
type Summary struct {
	Name   string
	Orders int
	Total  *int
}

// OrdersPerCustomer returns one Summary per customer, in the order of customers.
func OrdersPerCustomer(customers []Customer, orders []Order) []Summary {
	out := make([]Summary, 0, len(customers))
	for _, c := range customers {
		s := Summary{Name: c.Name}
		for _, o := range orders {
			if o.CustomerID == c.ID {
				s.Orders++
				if s.Total == nil {
					s.Total = new(int)
				}
				*s.Total += o.Total
			}
		}
		out = append(out, s)
	}
	return out
}

func main() {
	cs := []Customer{{1, "ann"}, {2, "bob"}, {3, "cy"}}
	os := []Order{{10, 1, 30}, {11, 1, 70}, {12, 2, 20}}
	for _, s := range OrdersPerCustomer(cs, os) {
		if s.Total == nil {
			fmt.Println(s.Name, s.Orders, "NULL")
		} else {
			fmt.Println(s.Name, s.Orders, *s.Total)
		}
	}
}`,
      hints: [
        "Append a Summary for every customer, not only those with orders.",
        "Leave Total nil until you see the first matching order; then allocate it with `new(int)` and add to it.",
        "Orders whose CustomerID matches no customer are never visited by the outer loop over customers, so they drop out naturally.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"fmt"
	"testing"
)

func show(s []Summary) string {
	out := ""
	for _, r := range s {
		t := "NULL"
		if r.Total != nil {
			t = fmt.Sprint(*r.Total)
		}
		out += fmt.Sprintf("(%s %d %s)", r.Name, r.Orders, t)
	}
	return out
}

func TestOrdersPerCustomer(t *testing.T) {
	cs := []Customer{{1, "ann"}, {2, "bob"}, {3, "cy"}, {4, "dee"}}
	os := []Order{{10, 1, 30}, {11, 1, 70}, {12, 2, 20}, {13, 4, 0}, {14, 99, 5}}
	got := show(OrdersPerCustomer(cs, os))
	want := "(ann 2 100)(bob 1 20)(cy 0 NULL)(dee 1 0)"
	if got != want {
		t.Errorf("got  %s\\nwant %s\\n(LEFT JOIN keeps cy; COUNT(o.id) is 0; SUM is NULL with no orders but 0 for a real 0 total; order 14 has no customer and is dropped)", got, want)
	}
	if got := show(OrdersPerCustomer(nil, os)); got != "" {
		t.Errorf("no customers: got %s, want no rows", got)
	}
}` },
      expectedOutputDescription: "`TestOrdersPerCustomer` passes, including the customer with no orders (`0 NULL`) and the one with a real total of 0.",
    },
    {
      id: 'b3-rel-top-n-per-group',
      title: 'Top-N per group with ROW_NUMBER',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "Implement `TopNPerGroup(orders, n)`: for each customer, the `n` orders with the largest `Total`, i.e. `ROW_NUMBER() OVER (PARTITION BY customer_id ORDER BY total DESC, id) <= n`. Break ties on total by the smaller id.",
        "Return the rows ordered by customer id, then by row number. Do not modify the input slice (the database never reorders your table to answer a query).",
      ),
      starter: `package main

import "fmt"

type Order struct {
	ID, CustomerID, Total int
}

// TopNPerGroup is the Go version of:
//
//	SELECT * FROM (
//	  SELECT o.*, ROW_NUMBER() OVER (PARTITION BY customer_id ORDER BY total DESC, id) AS rn
//	  FROM orders o
//	) t WHERE rn <= n
//	ORDER BY customer_id, rn
//
// Ties on total are broken by the smaller id, so the result is deterministic.
// The input slice must not be modified.
func TopNPerGroup(orders []Order, n int) []Order {
	// TODO: sort a copy by (customer, total DESC, id), number rows per customer,
	// keep rows with row number <= n
	return nil
}

func main() {
	orders := []Order{{10, 1, 30}, {11, 1, 70}, {12, 2, 20}, {13, 1, 70}, {14, 2, 90}}
	fmt.Println(TopNPerGroup(orders, 1))
	fmt.Println(TopNPerGroup(orders, 2))
}`,
      solution: `package main

import (
	"cmp"
	"fmt"
	"slices"
)

type Order struct {
	ID, CustomerID, Total int
}

// TopNPerGroup is the Go version of:
//
//	SELECT * FROM (
//	  SELECT o.*, ROW_NUMBER() OVER (PARTITION BY customer_id ORDER BY total DESC, id) AS rn
//	  FROM orders o
//	) t WHERE rn <= n
//	ORDER BY customer_id, rn
//
// Ties on total are broken by the smaller id, so the result is deterministic.
// The input slice must not be modified.
func TopNPerGroup(orders []Order, n int) []Order {
	sorted := slices.Clone(orders)
	slices.SortFunc(sorted, func(a, b Order) int {
		return cmp.Or(
			cmp.Compare(a.CustomerID, b.CustomerID),
			cmp.Compare(b.Total, a.Total),
			cmp.Compare(a.ID, b.ID),
		)
	})
	var out []Order
	rn := 0
	for i, o := range sorted {
		if i == 0 || o.CustomerID != sorted[i-1].CustomerID {
			rn = 0
		}
		rn++
		if rn <= n {
			out = append(out, o)
		}
	}
	return out
}

func main() {
	orders := []Order{{10, 1, 30}, {11, 1, 70}, {12, 2, 20}, {13, 1, 70}, {14, 2, 90}}
	fmt.Println(TopNPerGroup(orders, 1))
	fmt.Println(TopNPerGroup(orders, 2))
}`,
      hints: [
        "Clone the slice (`slices.Clone`) and sort the copy with `slices.SortFunc`.",
        "`cmp.Or(cmp.Compare(a.CustomerID, b.CustomerID), cmp.Compare(b.Total, a.Total), cmp.Compare(a.ID, b.ID))` gives the full ordering in one expression.",
        "Walk the sorted rows, resetting a counter whenever CustomerID changes, and keep rows while the counter is <= n.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"fmt"
	"testing"
)

func TestTopNPerGroup(t *testing.T) {
	orders := []Order{{10, 1, 30}, {11, 1, 70}, {12, 2, 20}, {13, 1, 70}, {14, 2, 90}, {15, 3, 5}}
	before := fmt.Sprint(orders)
	cases := []struct {
		n    int
		want string
	}{
		{0, "[]"},
		{1, "[{11 1 70} {14 2 90} {15 3 5}]"},
		{2, "[{11 1 70} {13 1 70} {14 2 90} {12 2 20} {15 3 5}]"},
		{9, "[{11 1 70} {13 1 70} {10 1 30} {14 2 90} {12 2 20} {15 3 5}]"},
	}
	for _, c := range cases {
		if got := fmt.Sprint(TopNPerGroup(orders, c.n)); got != c.want {
			t.Errorf("TopNPerGroup(n=%d) = %s, want %s", c.n, got, c.want)
		}
	}
	if fmt.Sprint(orders) != before {
		t.Errorf("TopNPerGroup modified its input: %v", orders)
	}
}` },
      expectedOutputDescription: "`TestTopNPerGroup` passes for n = 0, 1, 2 and larger than any group, and the input is unchanged.",
    },
  ],
  realWorld: md(
    "- **PostgreSQL** documents join types and `LATERAL` in [Table expressions](https://www.postgresql.org/docs/current/queries-table-expressions.html), and window functions in a [tutorial](https://www.postgresql.org/docs/current/tutorial-window.html) and the [function reference](https://www.postgresql.org/docs/current/functions-window.html); the default `RANGE` frame is specified under [window function calls](https://www.postgresql.org/docs/current/sql-expressions.html#SYNTAX-WINDOW-FUNCTIONS).\n- **MySQL** added window functions in 8.0 ([docs](https://dev.mysql.com/doc/refman/8.4/en/window-functions.html)) and documents its `ONLY_FULL_GROUP_BY` behavior and functional-dependence detection in [MySQL handling of GROUP BY](https://dev.mysql.com/doc/refman/8.4/en/group-by-handling.html).\n- **Common production pattern**: leaderboards, \"latest N per user\" feeds and sessionization (grouping events by gaps with `LAG`) are window-function workloads. Teams typically serve them from a replica or precompute them when the base table grows large, rather than running them on the primary per request.",
  ),
  goConnection: {
    lessons: ['l5-sql-queries', 'l5-database-sql-basics', 'l2-slices-package', 'l2-maps', 'l3-generics-first'],
    note: md(
      "The Go side is nested loops (`for` over `for`: a nested-loop join), maps (a hash join or hash aggregate is a `map[key]...` built from one side and probed with the other), and `slices.SortFunc` with `cmp.Or` for multi-key ordering, which is exactly what a window's `PARTITION BY ... ORDER BY` needs.",
      "In services, scan aggregated rows with `database/sql` (`l5-database-sql-basics`): nullable aggregates such as `SUM` need `sql.Null[int64]` or `*int64`, or a `COALESCE` in SQL. Avoid the N+1 pattern of querying inside a loop over parent rows (`l5-sql-queries`): one join or one `= ANY($1)` query is usually far cheaper.",
    ),
  },
  summary: [
    "Joins pair rows by a condition; inner joins drop unmatched rows, outer joins keep them padded with NULLs, and every join multiplies rows by the number of matches.",
    "A query is evaluated logically as FROM/JOIN, WHERE, GROUP BY, HAVING, windows, SELECT, DISTINCT, ORDER BY, LIMIT.",
    "Conditions on the optional side of a LEFT JOIN belong in ON; COUNT(child.pk) rather than COUNT(*) after outer joins; SUM of nothing is NULL.",
    "Aggregate each one-to-many child separately before joining, or sums are multiplied by fan-out.",
    "Window functions keep every row; the default frame with ORDER BY is RANGE (peers included), so state ROWS when you mean per-row running totals.",
  ],
  furtherReading: [
    { title: 'PostgreSQL: Table expressions (joins, LATERAL, GROUP BY, HAVING)', url: 'https://www.postgresql.org/docs/current/queries-table-expressions.html', kind: 'official' },
    { title: 'PostgreSQL tutorial: Window functions', url: 'https://www.postgresql.org/docs/current/tutorial-window.html', kind: 'official' },
    { title: 'PostgreSQL: Window functions reference', url: 'https://www.postgresql.org/docs/current/functions-window.html', kind: 'official' },
    { title: 'PostgreSQL: Aggregate functions (FILTER, NULL handling)', url: 'https://www.postgresql.org/docs/current/functions-aggregate.html', kind: 'official' },
    { title: 'MySQL: Window functions', url: 'https://dev.mysql.com/doc/refman/8.4/en/window-functions.html', kind: 'official' },
    { title: 'MySQL: Handling of GROUP BY', url: 'https://dev.mysql.com/doc/refman/8.4/en/group-by-handling.html', kind: 'official' },
  ],
  thinking: {
    model: 'A join multiplies: each row on the left meets every matching row on the right, and an outer join pads the missing side with NULLs. Most wrong reports come from a count or sum taken after rows were multiplied, or from a filter that quietly undid the padding.',
    questions: [
      'For each join, how many matches can one left row have: zero, one or many?',
      'Which side is optional, and is my condition on it in `ON` or in `WHERE`?',
      'What is the grain of the result: one row per what?',
      'Am I aggregating after joining two one-to-many children?',
      'Do I need to keep every row (window function) or collapse them (GROUP BY)?',
    ],
    approach: [
      'State the grain you want in words, such as "one row per customer per month".',
      'Write the logical order out (FROM, WHERE, GROUP BY, HAVING, windows, SELECT, ORDER BY, LIMIT) and place each clause where it runs.',
      'For every one-to-many join, aggregate that child in a subquery or CTE first, then join the totals.',
      'Check the result on a tiny hand-built dataset that includes a customer with no orders and one with many.',
    ],
    rulesOfThumb: [
      'After a LEFT JOIN, count a non-null column from the right side, not `*`.',
      'Conditions about the optional table go in `ON`; conditions about the whole result go in `WHERE`.',
      'Two one-to-many joins in the same query with a SUM is almost always a fan-out bug.',
      'Say `ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW` when you mean a per-row running total.',
    ],
    misconceptions: [
      { myth: 'A LEFT JOIN always keeps every left row.', reality: 'A WHERE condition on the right table discards the NULL-padded rows, turning it into an inner join.' },
    ],
    models: ['run-it-in-your-head', 'predict-then-check'],
  },
}
