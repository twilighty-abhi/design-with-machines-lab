import type { Lesson } from '../../../../types/content.ts'
import { fence, md } from './md.ts'

export const lesson: Lesson = {
  id: 'b3-db-indexes-btree',
  moduleId: 'b3-m3-indexes',
  title: 'Indexes and B-trees',
  minutes: 35,
  objectives: [
    'Explain why a B-tree turns a full table scan into a handful of page reads, and why it stays shallow as data grows',
    'Describe how a PostgreSQL B-tree index points into the heap, and what index-only scans and HOT updates change',
    'Choose column order for multicolumn indexes using the leading-column rule',
    'Weigh read speed against write amplification, storage and lock impact when adding an index',
    'Implement in-page binary search and a B+tree range scan in Go',
  ],
  skills: ['databases', 'data-structures', 'performance'],
  glossary: ['sd-b-tree', 'sd-composite-index', 'sd-covering-index', 'sd-partial-index', 'sd-explain', 'sd-query-planner', 'sd-lsm-tree'],
  intro: md(
    "Without an index, `SELECT * FROM users WHERE id = 42` has one option: read every row and test it. That is a **sequential scan**, and its cost grows linearly with the table: ten times the rows, ten times the pages to read.",
    "An **index** is a second data structure, kept in sync with the table, that is sorted by some key so the database can jump to matching rows. The workhorse is the **B-tree**: a balanced tree of fixed-size pages, each holding hundreds of keys. Because every page fans out hundreds of ways, even a billion-row table is only about four levels deep, so a lookup reads about four pages instead of millions.",
    "Indexes are not free. Every insert, every update that changes an indexed column, and every delete leaves work in every index on the table. Choosing indexes is choosing which reads to make fast and which writes to make slower.",
  ),
  analogy: md(
    "A library without a catalogue forces you to walk every shelf. The card catalogue is sorted by author, so you flip to the right drawer (root), the right divider (inner page), and the right card (leaf), which tells you the shelf and position of the book (the row's physical location).",
    "The catalogue costs something: every new book needs a card in **every** catalogue (author, title, subject). A library with ten catalogues shelves new books slowly. And a catalogue sorted by author is useless for \"books published in 1987\": order matters.",
  ),
  visual: {
    spec: { kind: 'dblab', props: { scenario: 'index-btree' } },
    caption: md(
      "Insert keys and watch pages fill and split, then search for a key and follow the path from root to leaf. Compare the pages touched by an index lookup with the rows touched by a full scan. This is a **simulation** of a B+tree with a small page size so splits are visible; real PostgreSQL pages are 8 kB and hold hundreds of entries.",
    ),
  },
  moreVisuals: [
    {
      spec: { kind: 'dblab', props: { scenario: 'data-growth' } },
      caption: md(
        "Grow the table by powers of ten and compare the cost of a sequential scan (linear) with an index lookup (logarithmic, with a very large base). Notice where the lines cross for queries that match a large fraction of the table: there the planner prefers the scan. Costs are **modelled**, not measured.",
      ),
    },
  ],
  internals: md(
    "### General theory: why B-trees",
    "A B-tree keeps keys sorted in pages and keeps every leaf at the same depth. Inner pages hold *separator keys* and child pointers; a search binary-searches the page, picks a child, and repeats. With fanout *f* and *n* keys the height is about log_f(n). With *f* in the hundreds, a million keys fit in 3 levels and a billion in 4. The upper levels are small and hot, so they usually stay in memory and a lookup costs one or two real disk reads.",
    "Databases use the **B+tree** variant: all row pointers live in the leaves, and leaves are linked left-to-right. That makes **range queries** cheap: descend once to the first matching key, then walk sideways until you pass the upper bound.",
    "### PostgreSQL (documented behavior)",
    "- `CREATE INDEX` builds a **B-tree** unless you write `USING hash | gist | spgist | gin | brin`. B-trees support `<`, `<=`, `=`, `>=`, `>` (and `BETWEEN`, `IN`, `IS NULL`) on sortable types.\n- Tables are **heaps**: rows live wherever there is room, in 8 kB pages (the usual compiled-in size). An index leaf entry stores the key and a **TID** (page number, item offset) pointing at the row version in the heap.\n- Visibility information (which transaction can see which row version, see the MVCC lesson) lives **only in the heap**. So an *Index Scan* normally visits the heap for every match. An **Index-Only Scan** can skip the heap when all needed columns are in the index *and* the page is marked all-visible in the visibility map, which VACUUM maintains.\n- A **multicolumn** B-tree is most efficient with constraints on the **leading (leftmost)** columns: equality on leading columns plus a range on the first column without equality bounds the scan. Since PostgreSQL 18 the planner can sometimes use **skip scan** for `WHERE b = 7` on an index on `(a, b)` when `a` has few distinct values.\n- **HOT updates**: if an update changes no indexed column and the new version fits on the same heap page, PostgreSQL adds **no** new index entries. Updating an indexed column defeats HOT, so every index on the table gets a new entry.\n- `CREATE INDEX` blocks writes to the table while it builds; `CREATE INDEX CONCURRENTLY` does not, but does two table scans, waits for running transactions, and if it fails leaves an `INVALID` index that still costs write overhead until you drop it.",
    "### Implementation detail",
    "PostgreSQL's nbtree implements Lehman and Yao's high-concurrency B-tree (right-links and *high keys* on every page let readers proceed while a page splits). Since PostgreSQL 13 it **deduplicates** equal keys into posting lists, and it performs *bottom-up deletion* of obsolete versions to avoid page splits caused by version churn. These are internals: they change performance, not query results.",
    "### Simplifications in this lesson",
    "The Go example bulk-loads a static tree from sorted keys (which is roughly how `CREATE INDEX` builds one: sort, then fill pages bottom-up) and never splits pages. It counts comparisons and pages, not milliseconds.",
  ),
  deepDive: md(
    "### Reading EXPLAIN",
    "The planner picks a plan from table statistics. Learn to recognise the node types:",
    fence(`EXPLAIN SELECT * FROM users WHERE id = 42;
 Index Scan using users_pkey on users  (cost=0.43..8.45 rows=1 width=72)
   Index Cond: (id = 42)

EXPLAIN SELECT * FROM users WHERE created_at > now() - interval '1 year';
 Seq Scan on users  (cost=0.00..21846.00 rows=812345 width=72)
   Filter: (created_at > (now() - '1 year'::interval))`, 'text'),
    "The first query matches one row, so descending the tree wins. The second matches most of the table (by the planner's estimate), so reading pages sequentially is cheaper than millions of random heap visits. *Bitmap* scans sit in between: collect TIDs from the index, sort them by page, then read each heap page once. The costs above are illustrative, not from a benchmark; run `EXPLAIN (ANALYZE, BUFFERS)` on your own data to see actual rows, time and pages.",
    "### Other index types (one line each)",
    "- **Hash**: equality only.\n- **GIN**: many keys per row (arrays, `jsonb`, full-text).\n- **GiST / SP-GiST**: geometric, range and nearest-neighbour searches.\n- **BRIN**: tiny summaries per block range; great for huge append-only tables where the column correlates with physical order (timestamps).",
    "### Partial and expression indexes",
    fence(`CREATE INDEX ON orders (customer_id) WHERE status = 'open';  -- partial: only open orders
CREATE INDEX ON users (lower(email));                          -- expression: WHERE lower(email) = $1
CREATE INDEX ON orders (customer_id) INCLUDE (total);          -- covering: enables index-only scans`, 'sql'),
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Where indexes live in a typical Go service',
        design: {
          nodes: [
            { id: 'client', kind: 'client', label: 'Clients', x: 90, y: 300 },
            { id: 'lb', kind: 'load-balancer', label: 'Load balancer', x: 270, y: 300, replicas: 2 },
            { id: 'api', kind: 'go-service', label: 'Orders API (Go)', x: 480, y: 300, replicas: 3, config: { pool: 'database/sql, MaxOpenConns 20' } },
            { id: 'db', kind: 'postgres', label: 'Postgres primary', x: 740, y: 220, replicas: 2, config: { indexes: 'orders_pkey, orders(customer_id, created_at)', mode: 'primary + standby' } },
            { id: 'search', kind: 'search', label: 'Search index', x: 740, y: 440, config: { purpose: 'full-text product search' } },
            { id: 'worker', kind: 'worker', label: 'Indexer worker', x: 480, y: 480, replicas: 2 },
            { id: 'q', kind: 'kafka', label: 'Change events', x: 300, y: 480, replicas: 3 },
            { id: 'mon', kind: 'monitoring', label: 'Monitoring', x: 480, y: 110 },
          ],
          edges: [
            { id: 'e1', from: 'client', to: 'lb', protocol: 'https' },
            { id: 'e2', from: 'lb', to: 'api', protocol: 'http' },
            { id: 'e3', from: 'api', to: 'db', protocol: 'sql', label: 'indexed lookups' },
            { id: 'e4', from: 'api', to: 'search', protocol: 'http', label: 'text search' },
            { id: 'e5', from: 'api', to: 'q', protocol: 'kafka', async: true, label: 'order changed' },
            { id: 'e6', from: 'q', to: 'worker', protocol: 'kafka', async: true },
            { id: 'e7', from: 'worker', to: 'search', protocol: 'http', label: 'update document' },
            { id: 'e8', from: 'db', to: 'mon', protocol: 'otlp', async: true, label: 'pg_stat_* metrics' },
          ],
          flows: [
            {
              id: 'f1', name: 'GET /customers/7/orders?since=2026-01-01',
              steps: [
                { edge: 'e1', note: 'Client asks for one customer\'s recent orders.' },
                { edge: 'e2', note: 'The load balancer picks an API replica.' },
                { edge: 'e3', note: 'WHERE customer_id = $1 AND created_at >= $2: equality on the leading column, range on the second. The B-tree descends once, then scans adjacent leaf entries.' },
                { edge: 'e3', reverse: true, note: 'Matching rows come back in created_at order straight from the index, so no sort step.' },
                { edge: 'e2', reverse: true, note: 'JSON response.' },
                { edge: 'e1', reverse: true },
              ],
            },
            {
              id: 'f2', name: 'Order update reaches the search index',
              steps: [
                { edge: 'e5', note: 'The API publishes a change event after commit (ideally via an outbox).' },
                { edge: 'e6', note: 'An indexer consumes it.' },
                { edge: 'e7', note: 'The search engine updates its own inverted index, asynchronously: search results lag the database slightly.' },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "B-tree indexes live inside PostgreSQL and are updated synchronously in the same transaction as the row. A separate search engine keeps a *different* kind of index (inverted, for text) and is updated asynchronously from change events, so it is eventually consistent with the database. Two indexes, two consistency stories.",
    ),
  },
  tradeoffs: md(
    "There is no \"index everything\" answer. Each index is a bet that the reads it speeds up are worth the writes it slows down.",
    "- **Read latency vs write amplification.** An insert into a table with 6 indexes modifies the heap *and* 6 index leaf pages, and writes WAL for all of them. Write-heavy tables (event logs, queues) often want one or two indexes; read-heavy lookup tables can afford many.\n- **Selectivity.** An index on a column where one value matches 40% of rows rarely helps a query for that value; the planner will scan. A *partial* index over the rare values (`WHERE status = 'failed'`) can be tiny and very effective.\n- **Multicolumn vs several single-column indexes.** `(customer_id, created_at)` serves `customer_id = ?` and `customer_id = ? AND created_at > ?` and returns rows in order, but helps `created_at > ?` alone only through skip scan (PG 18+) when `customer_id` has few values. Two single-column indexes can be combined with a bitmap AND, but less efficiently.\n- **Covering (`INCLUDE`) indexes** make index-only scans possible but grow the index and defeat HOT if the included columns are updated.\n- **Storage and memory.** Indexes compete with table pages for the buffer cache. An unused index costs RAM, disk, backup time and write latency for nothing.\n- **Build-time locking.** On a busy table, `CREATE INDEX CONCURRENTLY` is usually right despite being slower; plain `CREATE INDEX` blocks writers until it finishes.",
  ),
  example: {
    runnable: true,
    code: `package main

import "fmt"

// Row is one table row; rows sit in insertion order (a "heap").
type Row struct {
	ID    int
	Email string
}

// node is one B+tree page. Inner nodes hold separator keys and children;
// leaves hold keys and the heap position (like a TID) of each row.
type node struct {
	keys     []int
	children []*node // nil for leaves
	rowPos   []int   // leaves only
}

// build bulk-loads a B+tree bottom-up from sorted keys, \`fanout\` entries per page.
func build(keys, pos []int, fanout int) *node {
	var level []*node
	for i := 0; i < len(keys); i += fanout {
		j := min(i+fanout, len(keys))
		level = append(level, &node{keys: keys[i:j], rowPos: pos[i:j]})
	}
	for len(level) > 1 {
		var parents []*node
		for i := 0; i < len(level); i += fanout {
			p := &node{}
			for _, c := range level[i:min(i+fanout, len(level))] {
				p.keys = append(p.keys, c.keys[0]) // smallest key under child
				p.children = append(p.children, c)
			}
			parents = append(parents, p)
		}
		level = parents
	}
	return level[0]
}

// search descends from the root, binary-searching inside each page.
// It counts pages visited and key comparisons.
func search(root *node, key int) (pos, pages, cmps int) {
	n := root
	for {
		pages++
		// find the last slot i with keys[i] <= key
		lo, hi := 0, len(n.keys)
		for lo < hi {
			mid := (lo + hi) / 2
			cmps++
			if n.keys[mid] <= key {
				lo = mid + 1
			} else {
				hi = mid
			}
		}
		i := max(lo-1, 0)
		if n.children == nil {
			if n.keys[i] == key {
				return n.rowPos[i], pages, cmps
			}
			return -1, pages, cmps
		}
		n = n.children[i]
	}
}

func linearScan(rows []Row, id int) (pos, cmps int) {
	for i, r := range rows {
		cmps++
		if r.ID == id {
			return i, cmps
		}
	}
	return -1, cmps
}

func main() {
	const n = 100_000
	rows := make([]Row, n)
	for i := range rows {
		id := (i*7919)%n + 1 // a permutation of 1..n: ids arrive unordered
		rows[i] = Row{ID: id, Email: fmt.Sprintf("user%d@example.com", id)}
	}

	// CREATE INDEX: sort (key, position) pairs, then build bottom-up.
	keys := make([]int, n)
	pos := make([]int, n)
	for i, r := range rows {
		keys[r.ID-1] = r.ID // ids are 1..n, so placing by id sorts them
		pos[r.ID-1] = i
	}
	root := build(keys, pos, 64)

	for _, id := range []int{1, 50_000, 99_991, 100_001} {
		p, scanCmps := linearScan(rows, id)
		ip, pages, cmps := search(root, id)
		fmt.Printf("id=%-6d scan: pos=%-6d %6d cmps | index: pos=%-6d %d pages %3d cmps\\n",
			id, p, scanCmps, ip, pages, cmps)
	}
}`,
    expectedOutput: `id=1      scan: pos=0           1 cmps | index: pos=0      3 pages  19 cmps
id=50000  scan: pos=32321   32322 cmps | index: pos=32321  3 pages  17 cmps
id=99991  scan: pos=23210   23211 cmps | index: pos=23210  3 pages  13 cmps
id=100001 scan: pos=-1     100000 cmps | index: pos=-1     3 pages  13 cmps`,
  },
  walkthrough: [
    { lines: [5, 17], text: "Rows sit in a slice in arrival order, like a heap table. A `node` is one page: inner pages have `children`, leaf pages have `rowPos`, the heap position each key points to (PostgreSQL stores a TID: page number + item offset)." },
    { lines: [19, 39], text: "`build` bulk-loads: chop sorted keys into leaves of `fanout` entries, then build parent levels from the first key of each child until one root remains. This mirrors how `CREATE INDEX` sorts and fills pages bottom-up, and guarantees every leaf has the same depth." },
    { lines: [41, 58], text: "Inside each page, a binary search finds the last key <= the target, about log2(64) = 6 comparisons per page. `pages` counts how many pages the lookup touches: the number a database would have to read (from cache or disk)." },
    { lines: [59, 66], text: "At a leaf, either the key is there (return its heap position) or it is absent. A miss costs the same 3 pages as a hit; a full scan only knows a key is missing after reading everything." },
    { lines: [69, 77], text: "The baseline: a sequential scan compares every row until it finds a match. Its cost depends on where the row happens to sit." },
    { lines: [79, 94], text: "100,000 rows with ids in scrambled order (multiplying by 7919, which is coprime with 100,000, permutes them). Then the \"CREATE INDEX\" step: pair each key with its position, sort, and build with fanout 64." },
    { lines: [96, 101], text: "The output shows the scan doing 1 to 100,000 comparisons depending on luck, while the index always reads 3 pages and makes 13 to 19 comparisons. With PostgreSQL's real fanout (hundreds of entries per 8 kB page) the tree would be just as shallow for much larger tables." },
  ],
  failureExperiment: {
    spec: { kind: 'dblab', props: { scenario: 'index-btree' } },
    instructions: md(
      "Make the index stop helping, on purpose.",
      "1. Build a table with a column `status` where 95% of rows are `'done'` and 5% are `'failed'`, and create an index on `status`.\n2. Query `WHERE status = 'failed'`. **Expect:** an index scan touching few pages.\n3. Query `WHERE status = 'done'`. **Expect:** the lab (like PostgreSQL's planner) prefers a full scan: visiting 95% of rows through the index means a random heap visit per row, more work than reading every page once.\n4. Insert 1,000 rows and compare pages written with and without the index. **Expect:** each insert also modifies a leaf page of the index, and occasionally splits one.",
      "Takeaway: an index helps *selective* predicates and always costs writes. In PostgreSQL, confirm with `EXPLAIN (ANALYZE, BUFFERS)` and with `pg_stat_user_indexes.idx_scan` (how often each index was actually used).",
    ),
  },
  production: md(
    "- **Find unused indexes.** `pg_stat_user_indexes.idx_scan = 0` over a representative period (and not backing a constraint) means the index only costs. Check replicas too: an index unused on the primary may serve replica reads.\n- **Find missing indexes** from slow query logs (`log_min_duration_statement`) or `pg_stat_statements`, then confirm with `EXPLAIN (ANALYZE, BUFFERS)`. Look for Seq Scans on large tables with selective filters.\n- **Build online.** Use `CREATE INDEX CONCURRENTLY` on live tables; check for and drop `INVALID` leftovers after a failure. It cannot run inside a transaction block, so migration tools need a flag for it.\n- **Watch HOT ratio.** `pg_stat_user_tables.n_tup_hot_upd` vs `n_tup_upd`. Adding an index on a frequently updated column can collapse HOT updates and raise write I/O and bloat.\n- **Bloat.** Heavy update/delete churn leaves index pages sparsely filled; `REINDEX CONCURRENTLY` rebuilds without blocking writes.\n- **From Go:** keep queries parameterised (`WHERE email = $1`) so the planner sees stable query shapes; wrap a column in a function (`lower(email)`) only if there is a matching expression index.",
  ),
  mistakes: [
    {
      title: 'Indexing the wrong column order',
      wrong: `CREATE INDEX ON orders (created_at, customer_id);
-- hot query:
SELECT * FROM orders WHERE customer_id = $1 ORDER BY created_at DESC LIMIT 20;`,
      right: `CREATE INDEX ON orders (customer_id, created_at);`,
      explanation: md(
        "A B-tree is sorted by the first column, then the second. With `created_at` first, all of one customer's orders are scattered across the whole index, so the equality on `customer_id` cannot bound the scan. With `customer_id` first, the customer's orders are adjacent and already in `created_at` order, so the query reads 20 entries and stops. Rule of thumb: equality columns first, then the range/sort column.",
      ),
    },
    {
      title: 'Hiding the column inside a function or cast',
      wrong: `SELECT * FROM users WHERE lower(email) = lower($1);  -- index is on (email)`,
      right: `CREATE INDEX ON users (lower(email));
-- or store emails normalised and query WHERE email = $1`,
      explanation: "An index on `email` is sorted by `email`, not by `lower(email)`, so the planner cannot use it for that predicate and falls back to a scan. The same happens with `WHERE created_at::date = $1` or `WHERE id + 0 = $1`. Either index the expression or rewrite the predicate as a range on the raw column (`created_at >= $1 AND created_at < $1 + 1 day`).",
    },
    {
      title: 'Forgetting the wrap-around or the empty page in a hand-written search',
      wrong: `i := sort.Search(len(keys), func(i int) bool { return keys[i] >= k })
return vals[i] // assumes k is present`,
      right: `i := sort.Search(len(keys), func(i int) bool { return keys[i] >= k })
if i < len(keys) && keys[i] == k {
	return vals[i], true
}
return 0, false`,
      explanation: md(
        "`sort.Search` returns `len(keys)` when every key is smaller than `k`. Indexing with it panics:",
        fence(`panic: runtime error: index out of range [3] with length 3`, 'text'),
        "And when `i` is in range, `keys[i]` may be a *larger* key, not `k`. Always check both before trusting the slot.",
      ),
    },
    {
      title: 'Adding an index to fix one slow query without checking writes',
      explanation: "An index that makes a weekly report fast but sits on a column updated on every request turns HOT updates into non-HOT updates, adds an index write to every request, and grows WAL and replica lag. Check write frequency (`pg_stat_user_tables`) and consider a partial index, or moving the report to a logical replica or analytics store that carries its own indexes. A physical (streaming) standby cannot help here: it is a block-for-block copy of the primary, so every index it has must be built on the primary and pays the write cost there.",
    },
  ],
  bestPractices: [
    "Index for your queries, not your columns: start from the slow queries (`pg_stat_statements`) and design one index per access pattern.",
    "Put equality columns first and the range or `ORDER BY` column last in multicolumn indexes.",
    "Use partial indexes for skewed data (`WHERE deleted_at IS NULL`, `WHERE status = 'pending'`) and expression indexes for normalised lookups.",
    "Create and rebuild indexes on live tables with `CONCURRENTLY`, and verify with `EXPLAIN (ANALYZE, BUFFERS)` on production-like data.",
    "Review `pg_stat_user_indexes` regularly and drop indexes nobody uses.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: "You have an index on `(country, city, created_at)`. Which query can bound the index scan using **all three** columns?",
      options: [
        "`WHERE city = 'Lyon' AND created_at > $1`",
        "`WHERE country = 'FR' AND city = 'Lyon' AND created_at > $1`",
        "`WHERE country = 'FR' AND created_at > $1`",
        "`WHERE created_at > $1 ORDER BY country`",
      ],
      answer: 1,
      explanation: "Equality on the leading columns (`country`, `city`) plus a range on the next column (`created_at`) bounds the scan to one contiguous slice of the index. Option C bounds the scan only by `country`: without a constraint on `city`, `created_at` is checked on every entry for that country (PostgreSQL 18's skip scan can sometimes jump between `city` values, but only when there are few of them); option A lacks the leading column (only skip scan could help).",
    },
    {
      kind: 'predict',
      prompt: "How many levels does a B+tree need? `height` returns the smallest h with fanout^h >= rows.",
      code: `package main

import "fmt"

// height returns how many levels a B+tree needs so that fanout^levels >= rows.
func height(rows, fanout int) int {
	h := 1
	for reach := fanout; reach < rows; reach *= fanout {
		h++
	}
	return h
}

func main() {
	fmt.Println(height(100, 100), height(1_000_000, 100), height(1_000_000_000, 300))
}`,
      answer: `1 3 4`,
      explanation: "100 rows fit in one page with fanout 100. A million rows need 100 x 100 x 100: three levels. A **billion** rows with fanout 300 need only four, since 300^4 = 8.1 billion. That is why B-tree lookups stay fast as tables grow by orders of magnitude.",
    },
    {
      kind: 'mcq',
      prompt: "A table has 5 indexes. An `UPDATE` changes only `last_seen_at`, which is **not** indexed, and the page has free space. What does PostgreSQL do to the indexes?",
      options: [
        "Adds a new entry to all 5 indexes, because UPDATE writes a new row version",
        "Nothing: this can be a HOT update, so no new index entries are needed",
        "Rewrites the whole table",
        "Locks all 5 indexes until VACUUM runs",
      ],
      answer: 1,
      explanation: "Heap-only tuple (HOT) updates apply when no indexed column changes and the new version fits on the same page. Indexes keep pointing at the original item, which redirects to the newest version. Index `last_seen_at` and every such update must insert into all indexes.",
    },
    {
      kind: 'findbug',
      prompt: "This lookup in one sorted index page sometimes panics and sometimes returns the wrong row. Click the buggy line.",
      code: `func lookup(keys []int, rows []int, k int) int {
	i := sort.SearchInts(keys, k)
	return rows[i]
}`,
      bugLines: [3],
      explanation: "`sort.SearchInts` returns the insertion point: `len(keys)` when `k` is larger than every key (index out of range panic), or the slot of the next larger key when `k` is absent (wrong row). Check `i < len(keys) && keys[i] == k` before using it.",
    },
  ],
  exercises: [
    {
      id: 'b3-idx-lowerbound',
      title: 'Binary search inside a page',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Every B-tree page lookup is a binary search for the first key >= the target (a *lower bound*). Implement `LowerBound(keys, key, less)` for a sorted slice. Return `len(keys)` if every key is smaller.",
        "Use `less(a, b)` for every comparison: the tests count calls and require O(log n), so a linear loop will fail even if it returns the right index. Duplicates are allowed: return the **first** matching slot.",
      ),
      starter: `package main

import "fmt"

// LowerBound returns the index of the first element of the sorted slice keys
// that is >= key, or len(keys) if there is none. It must use binary search
// and must call less (not < directly) for every comparison it makes.
func LowerBound(keys []int, key int, less func(a, b int) bool) int {
	// TODO: binary search; call less(keys[mid], key) for each comparison
	return 0
}

func main() {
	cmps := 0
	less := func(a, b int) bool { cmps++; return a < b }
	page := []int{10, 20, 20, 30, 40, 50, 60, 70}
	fmt.Println(LowerBound(page, 20, less), LowerBound(page, 35, less), LowerBound(page, 99, less), cmps)
}`,
      solution: `package main

import "fmt"

// LowerBound returns the index of the first element of the sorted slice keys
// that is >= key, or len(keys) if there is none. It must use binary search
// and must call less (not < directly) for every comparison it makes.
func LowerBound(keys []int, key int, less func(a, b int) bool) int {
	lo, hi := 0, len(keys)
	for lo < hi {
		mid := lo + (hi-lo)/2
		if less(keys[mid], key) {
			lo = mid + 1
		} else {
			hi = mid
		}
	}
	return lo
}

func main() {
	cmps := 0
	less := func(a, b int) bool { cmps++; return a < b }
	page := []int{10, 20, 20, 30, 40, 50, 60, 70}
	fmt.Println(LowerBound(page, 20, less), LowerBound(page, 35, less), LowerBound(page, 99, less), cmps)
}`,
      hints: [
        "Keep a half-open window [lo, hi) that always contains the answer, starting with lo = 0, hi = len(keys).",
        "If less(keys[mid], key), the answer is to the right of mid: lo = mid + 1. Otherwise mid could be the answer: hi = mid.",
        "Stop when lo == hi and return lo. Use mid := lo + (hi-lo)/2.",
      ],
      check: { type: 'test', testCode: `package main

import "testing"

func TestLowerBound(t *testing.T) {
	page := []int{10, 20, 20, 30, 40, 50, 60, 70}
	cases := []struct{ key, want int }{
		{5, 0}, {10, 0}, {15, 1}, {20, 1}, {21, 3}, {35, 4}, {70, 7}, {71, 8},
	}
	for _, c := range cases {
		cmps := 0
		less := func(a, b int) bool { cmps++; return a < b }
		if got := LowerBound(page, c.key, less); got != c.want {
			t.Errorf("LowerBound(%v, %d) = %d, want %d", page, c.key, got, c.want)
		}
		if cmps > 4 {
			t.Errorf("LowerBound(..., %d) made %d comparisons; binary search over 8 keys needs at most 4", c.key, cmps)
		}
	}
	if got := LowerBound(nil, 1, func(a, b int) bool { return a < b }); got != 0 {
		t.Errorf("LowerBound(nil, 1) = %d, want 0", got)
	}
	big := make([]int, 1<<16)
	for i := range big {
		big[i] = 2 * i
	}
	cmps := 0
	less := func(a, b int) bool { cmps++; return a < b }
	if got := LowerBound(big, 40001, less); got != 20001 {
		t.Errorf("LowerBound(big, 40001) = %d, want 20001", got)
	}
	if cmps > 17 {
		t.Errorf("searching 65536 keys took %d comparisons; want <= 17 (log2 n + 1)", cmps)
	}
}` },
      expectedOutputDescription: "All `TestLowerBound` cases pass, including the comparison-count limits.",
    },
    {
      id: 'b3-idx-range-scan',
      title: 'Range scan over linked leaves',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "Implement `Range(root, lo, hi)` for the B+tree in the starter: return all keys in `[lo, hi]` in order, plus how many **leaf** pages you read.",
        "Do what a database does: descend from the root to the leaf that could contain `lo` (inner pages store the smallest key of each child), then follow `Next` links, stopping as soon as a key exceeds `hi`. The tests limit leaf reads, so scanning from the first leaf is not enough.",
      ),
      starter: `package main

import "fmt"

// Node is a B+tree page. Leaves have Children == nil and are chained
// left-to-right through Next, like the sibling links in a real B+tree.
type Node struct {
	Keys     []int
	Children []*Node
	Next     *Node
}

// Build bulk-loads a tree from sorted keys with \`fanout\` entries per page.
func Build(keys []int, fanout int) *Node {
	var level []*Node
	for i := 0; i < len(keys); i += fanout {
		leaf := &Node{Keys: keys[i:min(i+fanout, len(keys))]}
		if len(level) > 0 {
			level[len(level)-1].Next = leaf
		}
		level = append(level, leaf)
	}
	for len(level) > 1 {
		var parents []*Node
		for i := 0; i < len(level); i += fanout {
			p := &Node{}
			for _, c := range level[i:min(i+fanout, len(level))] {
				p.Keys = append(p.Keys, c.Keys[0])
				p.Children = append(p.Children, c)
			}
			parents = append(parents, p)
		}
		level = parents
	}
	return level[0]
}

// Range returns all keys k with lo <= k <= hi in ascending order, and the
// number of leaf pages it read. Descend once to the leaf that could contain
// lo, then follow Next links; stop as soon as a key exceeds hi.
func Range(root *Node, lo, hi int) (keys []int, leaves int) {
	// TODO: descend from root to the leaf that may hold lo,
	// then walk leaves via Next until a key exceeds hi.
	return nil, 0
}

func main() {
	var keys []int
	for k := 10; k <= 200; k += 10 {
		keys = append(keys, k)
	}
	root := Build(keys, 4)
	fmt.Println(Range(root, 35, 85))
	fmt.Println(Range(root, 190, 500))
}`,
      solution: `package main

import "fmt"

// Node is a B+tree page. Leaves have Children == nil and are chained
// left-to-right through Next, like the sibling links in a real B+tree.
type Node struct {
	Keys     []int
	Children []*Node
	Next     *Node
}

// Build bulk-loads a tree from sorted keys with \`fanout\` entries per page.
func Build(keys []int, fanout int) *Node {
	var level []*Node
	for i := 0; i < len(keys); i += fanout {
		leaf := &Node{Keys: keys[i:min(i+fanout, len(keys))]}
		if len(level) > 0 {
			level[len(level)-1].Next = leaf
		}
		level = append(level, leaf)
	}
	for len(level) > 1 {
		var parents []*Node
		for i := 0; i < len(level); i += fanout {
			p := &Node{}
			for _, c := range level[i:min(i+fanout, len(level))] {
				p.Keys = append(p.Keys, c.Keys[0])
				p.Children = append(p.Children, c)
			}
			parents = append(parents, p)
		}
		level = parents
	}
	return level[0]
}

// Range returns all keys k with lo <= k <= hi in ascending order, and the
// number of leaf pages it read. Descend once to the leaf that could contain
// lo, then follow Next links; stop as soon as a key exceeds hi.
func Range(root *Node, lo, hi int) (keys []int, leaves int) {
	n := root
	for n.Children != nil {
		i := 0
		for i+1 < len(n.Keys) && n.Keys[i+1] <= lo {
			i++
		}
		n = n.Children[i]
	}
	for ; n != nil; n = n.Next {
		leaves++
		for _, k := range n.Keys {
			if k > hi {
				return keys, leaves
			}
			if k >= lo {
				keys = append(keys, k)
			}
		}
	}
	return keys, leaves
}

func main() {
	var keys []int
	for k := 10; k <= 200; k += 10 {
		keys = append(keys, k)
	}
	root := Build(keys, 4)
	fmt.Println(Range(root, 35, 85))
	fmt.Println(Range(root, 190, 500))
}`,
      hints: [
        "In an inner page, choose the last child i whose separator Keys[i] <= lo (child 0 if lo is smaller than all).",
        "Once at a leaf, loop `for ; n != nil; n = n.Next` and count each leaf you enter.",
        "Inside a leaf, skip keys < lo, append keys in range, and return immediately on the first key > hi.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"slices"
	"testing"
)

func TestRange(t *testing.T) {
	var keys []int
	for k := 10; k <= 200; k += 10 {
		keys = append(keys, k)
	}
	root := Build(keys, 4) // 5 leaves of 4 keys
	cases := []struct {
		lo, hi    int
		want      []int
		maxLeaves int
	}{
		{35, 85, []int{40, 50, 60, 70, 80}, 3},
		{10, 10, []int{10}, 1},
		{190, 500, []int{190, 200}, 1},
		{0, 25, []int{10, 20}, 1},
		{91, 99, nil, 2},
		{1000, 2000, nil, 1},
	}
	for _, c := range cases {
		got, leaves := Range(root, c.lo, c.hi)
		if !slices.Equal(got, c.want) {
			t.Errorf("Range(%d, %d) = %v, want %v", c.lo, c.hi, got, c.want)
		}
		if leaves > c.maxLeaves {
			t.Errorf("Range(%d, %d) read %d leaves, want at most %d (descend first, then follow Next)", c.lo, c.hi, leaves, c.maxLeaves)
		}
	}
	big := make([]int, 10000)
	for i := range big {
		big[i] = i
	}
	r := Build(big, 50)
	got, leaves := Range(r, 5000, 5099)
	if len(got) != 100 || got[0] != 5000 || got[99] != 5099 {
		t.Errorf("Range(5000, 5099) returned %d keys", len(got))
	}
	if leaves > 3 {
		t.Errorf("Range(5000, 5099) read %d leaves; a full scan is not a range scan", leaves)
	}
}` },
      expectedOutputDescription: "`TestRange` passes: correct keys and no more leaf reads than a real range scan would need.",
    },
  ],
  realWorld: md(
    "- **PostgreSQL** documents its B-tree as an implementation of Lehman and Yao's concurrent B-tree (see the nbtree README in the source tree), with deduplication of duplicate keys since version 13 and skip scan for multicolumn indexes since version 18 (PostgreSQL docs, chapters 11 and 65).\n- **SQLite** stores every table itself as a B-tree keyed by rowid, and every index as a separate B-tree ([file format](https://www.sqlite.org/fileformat2.html)); its [`WITHOUT ROWID`](https://www.sqlite.org/withoutrowid.html) tables are clustered on the primary key instead. PostgreSQL chose the other layout: an unordered heap plus separate indexes holding physical TIDs. Clustered layouts make primary-key range scans cheap; heap layouts make secondary indexes independent of the primary key.\n- **Write-heavy stores** such as [Cassandra](https://cassandra.apache.org/doc/latest/cassandra/architecture/storage-engine.html) and [RocksDB](https://github.com/facebook/rocksdb/wiki/RocksDB-Overview) use LSM-trees instead: writes go to an in-memory table and a log, then are flushed and merged into sorted files in the background. They trade read work (checking several files, helped by Bloom filters) for cheaper writes: the same trade-off as this lesson, chosen the other way.",
  ),
  goConnection: {
    lessons: ['l2-slices-package', 'l2-structs', 'l2-pointers', 'l1-func-values-closures', 'l5-sql-schema', 'l5-postgresql'],
    note: md(
      "The Go side of this lesson is sorted slices and pointer-linked structs. `slices.BinarySearch` and `sort.Search` are exactly the in-page search of a B-tree; a page is a struct holding slices and child pointers. Passing `less` as a function value (closures, `l1-func-values-closures`) lets tests count comparisons without changing the algorithm.",
      "In a real service you rarely implement an index: you design the schema and indexes in migrations (`l5-sql-schema`) and check plans with `EXPLAIN` (`l5-postgresql`). For in-process indexes, a Go `map` is a hash index (equality only); when you need ordered or range access, keep a sorted slice or use a B-tree package.",
    ),
  },
  summary: [
    "A B-tree keeps keys sorted in wide pages; height grows with log base fanout, so lookups read a handful of pages even for billions of rows.",
    "PostgreSQL indexes point to heap row versions by TID; visibility lives in the heap, which is why index-only scans need an all-visible page.",
    "Multicolumn indexes work best with equality on leading columns and a range on the next one.",
    "Every index costs write amplification, storage and cache; HOT updates avoid index writes only when no indexed column changes.",
    "Decide with EXPLAIN (ANALYZE, BUFFERS) and pg_stat_user_indexes, not by intuition; build with CONCURRENTLY on live tables.",
  ],
  furtherReading: [
    { title: 'PostgreSQL: Indexes (chapter 11)', url: 'https://www.postgresql.org/docs/current/indexes.html', kind: 'official' },
    { title: 'PostgreSQL: Multicolumn indexes', url: 'https://www.postgresql.org/docs/current/indexes-multicolumn.html', kind: 'official' },
    { title: 'PostgreSQL: Index-only scans and covering indexes', url: 'https://www.postgresql.org/docs/current/indexes-index-only-scans.html', kind: 'official' },
    { title: 'PostgreSQL: B-tree implementation (deduplication, bottom-up deletion)', url: 'https://www.postgresql.org/docs/current/btree.html#BTREE-IMPLEMENTATION', kind: 'official' },
    { title: 'PostgreSQL: Heap-only tuples (HOT)', url: 'https://www.postgresql.org/docs/current/storage-hot.html', kind: 'official' },
    { title: 'Use The Index, Luke: SQL indexing for developers', url: 'https://use-the-index-luke.com/', kind: 'book' },
  ],
	thinking: {
		model: 'An index is a second, sorted copy of a few columns that the database must keep in step with every write. A B-tree index is a phone book sorted by last name, then first name: it is fast when you know the leading letters, useless for "everyone whose first name is Ana", and every new entry means rewriting a page of the book.',
		questions: [
			'What exactly does the slow query filter, join and sort on, in what order?',
			'How selective is the condition: does it pick a handful of rows or a third of the table?',
			'Can the planner use the index as written, or is the column wrapped in a function, cast or leading wildcard?',
			'How write-heavy is this table, and what will one more index cost on every insert and update?',
			'What does `EXPLAIN (ANALYZE, BUFFERS)` say actually happened, versus what I expect?',
		],
		approach: [
			'Capture the real query and its plan with `EXPLAIN (ANALYZE, BUFFERS)` on production-like data.',
			'Design the index from the query: equality columns first, then the range or sort column, then any columns needed for an index-only scan.',
			'Check that existing indexes do not already cover it (a prefix of another index often does).',
			'Weigh the write cost and size, then build with `CREATE INDEX CONCURRENTLY` on a live table.',
			'Re-run the plan, and later check `pg_stat_user_indexes` to drop indexes nobody uses.',
		],
		rulesOfThumb: [
			'Equality before range: an index on `(tenant_id, created_at)` serves "this tenant, newest first"; reversed, it mostly does not.',
			'If a query returns a large share of the table, a sequential scan is often correct and the planner is right to ignore the index.',
			'Every index slows every write to that table and takes cache memory; an unused index is pure cost.',
			'Rewrite `WHERE lower(email) = $1` against an expression index on `lower(email)`, or store the normalised value.',
		],
		misconceptions: [
			{ myth: 'Indexing every column you filter on makes queries fast.', reality: 'Separate single-column indexes rarely combine as well as one well-ordered multicolumn index, and each one adds write and storage cost.' },
			{ myth: 'If an index exists, the database will use it.', reality: 'The planner picks by estimated cost; low selectivity, stale statistics or a non-matching expression make it choose a scan.' },
		],
		models: ['read-write-ratio', 'measure-before-optimizing', 'name-the-tradeoff'],
	},
}
