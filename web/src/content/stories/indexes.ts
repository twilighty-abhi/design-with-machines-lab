import type { Scene, SceneEntity, SceneFlow, SceneLink, Story } from '../../types/story.ts'

// --- scene helpers (local to this story) -----------------------------------
// A parcel-tracking service: 80 million shipments, looked up by tracking code.
const users = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'users', x: 0, y: -12, count: 8, label: 'Customers', sub: 'track a parcel', ...extra,
})
const api = (load = 0.3, extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'server', x: 0, y: -6, label: 'Tracking API', sub: 'Go service', go: 'http.Server', load, ...extra,
})
const table = (load: number, extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'db', x: 7, y: 3, label: 'shipments', sub: '80 M rows · heap', load, ...extra,
})
const idxCode = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'index', x: -7, y: -1, label: 'idx tracking_code', sub: 'B-tree', ...extra,
})
const idxCarrier = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'index', x: -7, y: 6, label: 'idx carrier, status', sub: '+ created_at', ...extra,
})
const support = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'user', x: -9, y: -10, label: 'Support team', sub: 'ad-hoc queries', ...extra,
})

const L: Record<string, SceneLink> = {
  ua: { from: 'users', to: 'api' },
  at: { from: 'api', to: 'table' },
  ai: { from: 'api', to: 'idxCode' },
  it: { from: 'idxCode', to: 'table' },
  a2: { from: 'api', to: 'idxCarrier', via: [[-3, -6], [-3, 6]] },
  i2t: { from: 'idxCarrier', to: 'table' },
  sa: { from: 'support', to: 'api' },
  a3: { from: 'api', to: 'idx3', via: [[0, 10]] },
  i3t: { from: 'idx3', to: 'table' },
  am: { from: 'api', to: 'mon', style: 'dashed' },
}
const pick = (...ids: string[]) => Object.fromEntries(ids.map((id) => [id, L[id]]))

const scan = (rate = 2): SceneFlow => ({ route: ['ua', 'at'], rate, kind: 'slow', back: true, speed: 0.4 })
const seek = (rate = 3): SceneFlow => ({ route: ['ua', 'ai', 'it'], rate, back: true })

const indexed = (code: Partial<SceneEntity> = {}, flows: SceneFlow[] = [seek()]): Scene => ({
  entities: { users: users(), api: api(), idxCode: idxCode(code), table: table(0.15) },
  links: pick('ua', 'ai', 'it'),
  flows,
})

export const story: Story = {
  id: 'indexes',
  part: 'data',
  title: 'Indexes',
  summary: 'From scanning every row to jumping straight to it, and what each index costs on every write.',
  minutes: 10,
  level: 'beginner',
  metrics: [
    { id: 'p95', label: 'Lookup p95', unit: 'ms', good: 'low' },
    { id: 'rows', label: 'Rows read', unit: 'count', good: 'low' },
    { id: 'writes', label: 'Writes per insert', unit: 'none', good: 'low' },
  ],
  legend: [
    'req',
    'res',
    { kind: 'slow', label: 'full table scan' },
    { kind: 'mine', label: 'the lookup we follow' },
    { kind: 'write', label: 'insert' },
    { kind: 'msg', label: 'slow-query log entry' },
  ],
  goals: [
    { text: 'Why a full table scan grows with the table', step: 0 },
    { text: 'How a B-tree finds a row in a few page reads', step: 3 },
    { text: 'What every index costs on writes', step: 4 },
    { text: 'Composite, expression and partial indexes', step: 5 },
    { text: 'Keyset pagination instead of deep OFFSETs', step: 6 },
    { text: 'Reading plans with EXPLAIN, and covering indexes', step: 9 },
  ],
  steps: [
    {
      short: 'Full scan',
      chapter: 'problem',
      title: 'Where is parcel DK7741?',
      body: [
        'A customer types a tracking code. Our Go API runs `SELECT … FROM shipments WHERE tracking_code = $1`, and it takes three seconds. Every week it gets slower.',
        'With nothing to guide it, Postgres does a **sequential scan**: it reads every page of the table and checks each of the 80 million rows. Watch the amber request crawl.',
      ],
      callout: { kind: 'warn', text: 'A scan costs time in proportion to the table. Fine at ten thousand rows, painful at eighty million.' },
      metrics: { p95: 3100, rows: 80000000, writes: 1 },
      scene: {
        entities: { users: users(), api: api(0.5), table: table(0.95, { state: 'hot', tags: [{ text: 'Seq Scan', tone: 'red', icon: 'alert' }] }) },
        links: pick('ua', 'at'),
        flows: [scan()],
      },
    },
    {
      short: 'Halving',
      chapter: 'insight',
      title: 'Sorted data lets you throw half away',
      body: [
        'Think of a sorted list of tracking codes. Look at the middle one: is `DK7741` before or after it? Either way, half the list is now irrelevant. Repeat on the half that is left.',
        'Each step halves the range, so 80 million codes need only about 27 comparisons, because 2²⁷ is about 134 million. That is the whole trick of an index: keep a sorted copy of the column, with a pointer back to each row.',
      ],
      callout: { kind: 'insight', text: 'An index trades space and write work for the ability to skip almost all of the table.' },
      metrics: { p95: 3100, rows: 80000000, writes: 1 },
      scene: {
        entities: {
          users: users(),
          api: api(0.5),
          table: table(0.95, { state: 'hot' }),
          math: { kind: 'note', x: -7, y: -1, label: 'log₂ 80 M ≈ 27 steps', sub: 'not 80 M rows' },
        },
        links: pick('ua', 'at'),
        flows: [scan(1.5)],
      },
      go: {
        code: `codes := []string{"AB1002", "CX3310", "DK7741", "FR0042", "ZP9001"} // sorted
i, found := slices.BinarySearch(codes, "DK7741")
fmt.Println(i, found) // 2 true`,
        caption: '`slices.BinarySearch` halves a sorted slice at each step. A B-tree applies the same idea to pages on disk.',
        lesson: 'l2-slices-package',
      },
    },
    {
      short: 'Add index',
      chapter: 'solution',
      title: 'CREATE INDEX',
      body: [
        '`CREATE INDEX ON shipments (tracking_code)` builds a **B-tree**. Now the lookup walks the tree to the right entry, then follows its pointer to the one row in the table.',
        'A handful of page reads instead of the whole table: the lookup drops from about 3 s to about 3 ms, and the query text did not change at all.',
      ],
      callout: { kind: 'tip', text: 'Primary keys and unique constraints get an index automatically. Columns you filter, join or sort on usually need one too; foreign keys are a common one to forget. A **unique** index is also a correctness tool: it makes a duplicate tracking code impossible, even when two inserts race.' },
      changes: ['+ B-tree index on tracking_code', '~ Rows read 80 M → 1', '~ p95 3.1 s → 3 ms', '~ Writes per insert 1 → 2'],
      metrics: { p95: 3, rows: 1, writes: 2 },
      scene: indexed({ state: 'new' }),
    },
    {
      short: 'B-tree',
      chapter: 'technique',
      predict: {
        question: 'Each B-tree page holds about 300 keys. How many page reads does it take to find one parcel among 80 million?',
        hint: '300 × 300 is 90,000. Keep multiplying until you pass 80 million.',
      },
      title: 'Why three or four hops are enough',
      body: [
        'Each B-tree node is one page (8 KB in Postgres) holding a few hundred keys. The root points to a few hundred children, each of those to a few hundred more. Say 300 per page: two levels reach 90,000 entries, three reach 27 million, four reach 8 billion.',
        'So finding any of our 80 million parcels takes about four page reads, and the top levels are used so constantly that they stay in memory. Follow the highlighted lookup: root, branch, leaf, row.',
      ],
      callout: { kind: 'insight', text: 'An indexed lookup costs about the same at a million rows as at a billion. Depth grows with the logarithm, and the base is huge.' },
      changes: ['~ Following one lookup'],
      metrics: { p95: 3, rows: 1, writes: 2 },
      scene: indexed({ tags: [{ text: '4 levels', icon: 'layers' }, { text: '~300 keys / page', icon: 'list' }] }, [
        seek(2),
        { route: ['ua', 'ai', 'it'], rate: 0.5, kind: 'mine', back: true, speed: 0.5 },
      ]),
    },
    {
      short: 'Write cost',
      chapter: 'tradeoff',
      title: 'Every index is paid for on every write',
      body: [
        'Thrilled, someone indexes six more columns "just in case". Now each new shipment is written to the table *and* to seven indexes, each kept sorted. Inserts slow down, the indexes take more disk than the table, and they compete for memory.',
        'Index what you actually query. Postgres records how often each index is used (`pg_stat_user_indexes`), so unused ones are easy to find and drop.',
      ],
      callout: { kind: 'warn', text: 'An index nobody reads is pure cost: slower writes, more disk, more memory, longer backups.' },
      changes: ['+ Six speculative indexes', '~ Writes per insert 2 → 8', '− Then: unused ones dropped'],
      metrics: { p95: 3, rows: 1, writes: 8 },
      scene: {
        entities: {
          users: users(),
          api: api(0.45),
          idxCode: idxCode({ load: 0.6, tags: [{ text: '+6 more indexes', tone: 'amber', icon: 'layers' }] }),
          table: table(0.55, { tags: [{ text: '8 writes / insert', tone: 'red', icon: 'alert' }] }),
          carriers: { kind: 'users', x: 9, y: -11, count: 3, label: 'Carriers', sub: 'new shipments' },
        },
        links: { ...pick('ua', 'ai', 'it', 'at'), ca: { from: 'carriers', to: 'api' } },
        flows: [
          seek(2),
          { route: ['ca', 'at'], rate: 1.5, kind: 'write' },
          { route: ['ca', 'ai'], rate: 1.5, kind: 'write' },
        ],
      },
    },
    {
      short: 'Composite',
      chapter: 'technique',
      title: 'Composite indexes: column order matters',
      body: [
        'Carriers want a dashboard: "my parcels in status `in_transit`, newest first". An index on `(carrier_id, status, created_at)` is sorted by carrier, then status within each carrier, then time. The query finds its slice and reads it already in order, no sort needed.',
        'It also serves queries on `carrier_id` alone, or `carrier_id` and `status`. A query on `status` alone cannot use it: the index helps from the left.',
      ],
      callout: { kind: 'tip', text: 'Put equality filters first and the range or sort column last. Then one index can serve both the filter and the `ORDER BY … LIMIT`.' },
      changes: ['+ Index on (carrier_id, status, created_at)', '− Unused speculative indexes', '~ Dashboard reads only its 1,200 rows', '~ Writes per insert 8 → 3'],
      metrics: { p95: 4, rows: 1200, writes: 3 },
      scene: {
        entities: {
          users: users(),
          api: api(),
          idxCode: idxCode(),
          idxCarrier: idxCarrier({ state: 'new', tags: [{ text: 'leftmost prefix', icon: 'filter' }] }),
          table: table(0.15),
        },
        links: pick('ua', 'ai', 'it', 'a2', 'i2t'),
        flows: [seek(2.4), { route: ['ua', 'a2', 'i2t'], rate: 1.2, back: true }],
      },
      go: {
        code: `// CONCURRENTLY builds the index without blocking writes,
// but it cannot run inside a transaction block.
_, err := db.ExecContext(ctx,
	"CREATE INDEX CONCURRENTLY IF NOT EXISTS shipments_carrier_status_idx "+
		"ON shipments (carrier_id, status, created_at)")
if err != nil {
	return fmt.Errorf("create index: %w", err)
}`,
        caption: 'On a busy production table, a plain `CREATE INDEX` blocks writes while it builds. Run index migrations with `CONCURRENTLY`, outside a transaction. If the build fails it leaves an `INVALID` index behind: drop it and retry.',
        lesson: 'l5-migrations',
      },
    },
    {
      short: 'Pagination',
      chapter: 'case',
      title: 'Case: page 2,000 of the dashboard',
      predict: {
        question: 'The dashboard asks for `ORDER BY created_at DESC OFFSET 100000 LIMIT 50`. How many index entries does the database walk to return those 50 rows?',
        hint: 'OFFSET means "skip". The database cannot skip rows it has not counted.',
      },
      body: [
        'A big carrier pages through its in-transit parcels, 50 at a time. Page 1 is fast. Page 2,000 takes a second, because `OFFSET 100000` makes Postgres walk 100,050 index entries and throw away all but the last 50. Deeper pages get slower, and rows shift between pages when new parcels arrive.',
        '**Keyset pagination** fixes both. Send the last row\'s `(created_at, id)` with the next-page link and ask for `WHERE carrier_id = $1 AND status = $2 AND (created_at, id) < ($3, $4) ORDER BY created_at DESC, id DESC LIMIT 50`. The index jumps straight to that point and reads 50 entries, whatever the page. Adding `id` as the last index column breaks ties between parcels created in the same instant.',
      ],
      callout: { kind: 'tip', text: 'Keyset pages give up "jump to page 1,734". Almost nobody uses that; "next" and "previous" are what lists and APIs need.' },
      changes: ['~ Index gains a final id column', '− OFFSET pagination', '+ Cursor: last (created_at, id)', '~ Rows read per page 100k → 50'],
      metrics: { p95: 4, rows: 50, writes: 3 },
      scene: {
        entities: {
          users: users(),
          api: api(),
          idxCode: idxCode(),
          idxCarrier: idxCarrier({ sub: '+ created_at, id', tags: [{ text: 'seek to cursor', tone: 'green', icon: 'zap' }, { text: 'OFFSET walks 100k', tone: 'amber', icon: 'alert' }] }),
          table: table(0.15),
        },
        links: pick('ua', 'ai', 'it', 'a2', 'i2t'),
        flows: [seek(2), { route: ['ua', 'a2', 'i2t'], rate: 1.2, back: true }, { route: ['ua', 'a2', 'i2t'], rate: 0.5, kind: 'mine', back: true, speed: 0.5 }],
      },
    },
    {
      short: 'Not usable',
      chapter: 'case',
      predict: {
        question: 'There is a plain index on `email`. Does `WHERE lower(email) = $1` use it?',
      },
      title: 'Case: queries an index cannot help',
      body: [
        'Support looks customers up with `WHERE lower(email) = $1`. A plain index on `email` stores the original values, so a function around the column hides it and Postgres scans. The fix is an **expression index** on `lower(email)`, which stores exactly what the query compares.',
        'Then they search `WHERE email LIKE \'%@example.org\'`. A B-tree is sorted by the *start* of each value, and a leading wildcard says nothing about the start, so it scans again. Store the domain in its own indexed column, or use a trigram or full-text index built for "contains".',
      ],
      callout: { kind: 'warn', text: 'Indexes work on the values as stored. Functions on the column and leading wildcards usually turn a seek into a scan.' },
      changes: ['+ Expression index on lower(email)', '~ lower(email) = … → index seek', '− LIKE \'%@domain\' still scans'],
      metrics: { p95: 4, rows: 1, writes: 4 },
      scene: {
        entities: {
          users: users(),
          support: support(),
          api: api(0.4),
          idxCode: idxCode(),
          idx3: { kind: 'index', x: 0, y: 10, label: 'idx lower(email)', sub: 'expression index', state: 'new' },
          table: table(0.6, { tags: [{ text: 'LIKE \'%@…\' scans', tone: 'amber', icon: 'search' }] }),
        },
        links: pick('ua', 'ai', 'it', 'sa', 'a3', 'i3t', 'at'),
        flows: [
          seek(2.4),
          { route: ['sa', 'a3', 'i3t'], rate: 0.8, back: true },
          { route: ['sa', 'at'], rate: 0.6, kind: 'slow', back: true, speed: 0.4 },
        ],
      },
    },
    {
      short: 'Selectivity',
      chapter: 'case',
      predict: {
        question: '90% of parcels are delivered. With an index on `status`, will Postgres use it for `status = \'delivered\'`?',
        hint: 'Compare jumping between index and table 72 million times with reading the table once, in order.',
      },
      title: 'Case: the index the planner ignores',
      body: [
        'Support also wants parcels by status, so someone adds an index on `status` alone. Postgres ignores it for `status = \'delivered\'`: 90% of rows match, and hopping from index to table page for 72 million rows is slower than reading the table straight through.',
        'An index pays off when it is **selective**, when it rules out most rows. What support really needs is the stuck parcels, a tiny slice. A **partial index** `WHERE status = \'stuck\'` holds just those rows: small, fast and cheap to maintain.',
      ],
      callout: { kind: 'insight', text: 'The planner uses statistics about each column to estimate how many rows match, and picks the cheaper plan. Sometimes the scan is the right answer.' },
      changes: ['− Index on status alone (never used)', '+ Partial index WHERE status = \'stuck\'', '~ Stuck-parcel query reads 3,000 rows', '~ Writes per insert 4 → 5'],
      metrics: { p95: 5, rows: 3000, writes: 5 },
      scene: {
        entities: {
          users: users(),
          support: support(),
          api: api(),
          idxCode: idxCode(),
          idx3: { kind: 'index', x: 0, y: 10, label: 'idx partial: stuck', sub: '0.004% of rows', state: 'new', tags: [{ text: 'tiny', tone: 'green', icon: 'filter' }] },
          table: table(0.15),
        },
        links: pick('ua', 'ai', 'it', 'sa', 'a3', 'i3t'),
        flows: [seek(2.4), { route: ['sa', 'a3', 'i3t'], rate: 0.8, back: true }],
      },
    },
    {
      short: 'EXPLAIN',
      chapter: 'technique',
      title: 'Ask the database, do not guess',
      body: [
        'Prefix a query with `EXPLAIN` and Postgres shows its plan: which index, which join method and how many rows it expects. `EXPLAIN ANALYZE` actually runs it and adds real row counts and timings. "Index Scan" on a few rows is good news; "Seq Scan" on a big table is the red flag.',
        'Start from the queries that cost the most. Log slow ones from the app, and turn on `pg_stat_statements` to see total time per query shape across the whole database.',
        'Check plans against production-sized data. On a laptop with 2,000 rows the planner rightly scans everything, so a missing index only shows up in production. Test on a realistic copy, and watch p95 and rows read after every index change ships.',
      ],
      callout: { kind: 'tip', text: 'When the estimated and actual row counts in `EXPLAIN ANALYZE` are far apart, the planner\'s statistics are stale. `ANALYZE` the table and look again.' },
      changes: ['+ Slow-query logging in the API', '+ pg_stat_statements', '~ Plans checked with EXPLAIN ANALYZE'],
      metrics: { p95: 4, rows: 1, writes: 5 },
      scene: {
        entities: {
          users: users(),
          api: api(),
          idxCode: idxCode({ tags: [{ text: 'Index Scan', tone: 'green', icon: 'check' }] }),
          table: table(0.15),
          mon: { kind: 'monitor', x: 8, y: -6, label: 'Slow-query log', sub: '> 100 ms', state: 'new' },
        },
        links: pick('ua', 'ai', 'it', 'am'),
        flows: [seek(3), { route: ['am'], rate: 0.4, kind: 'msg' }],
      },
      go: {
        code: `func (s *Store) query(ctx context.Context, name, q string, args ...any) (*sql.Rows, error) {
	start := time.Now()
	rows, err := s.db.QueryContext(ctx, q, args...)
	if d := time.Since(start); d > 100*time.Millisecond {
		s.log.WarnContext(ctx, "slow query", "name", name, "took", d)
	}
	return rows, err
}`,
        caption: 'A thin wrapper logs slow queries by name with `log/slog`. It measures time to first rows; pair it with `EXPLAIN ANALYZE` to see why a query is slow.',
        lesson: 'l3-slog-basics',
      },
    },
    {
      short: 'Covering',
      chapter: 'technique',
      title: 'Covering indexes skip the table',
      body: [
        'The tracking page only needs `status` and `eta`. If the index carries those columns too, Postgres can often answer from the index alone, an **index-only scan**, without visiting the table at all. Watch the lookups stop at the index.',
        'In Postgres: `CREATE INDEX ON shipments (tracking_code) INCLUDE (status, eta)`. It replaces the old index, but it is bigger, so cover only your hottest queries.',
      ],
      callout: { kind: 'tip', text: 'Index-only scans work best on tables that are vacuumed regularly, because Postgres must know a page holds only visible rows before skipping it.' },
      changes: ['~ Tracking index INCLUDE (status, eta)', '− Table visits for the tracking page', '~ p95 4 → 2 ms'],
      metrics: { p95: 2, rows: 1, writes: 5 },
      scene: {
        entities: {
          users: users(),
          api: api(),
          idxCode: idxCode({ sub: 'INCLUDE status, eta', tags: [{ text: 'index-only', tone: 'green', icon: 'zap' }] }),
          table: table(0.08),
        },
        links: pick('ua', 'ai', 'it'),
        flows: [{ route: ['ua', 'ai'], rate: 3, back: true }],
      },
    },
    {
      short: 'Recap',
      chapter: 'recap',
      title: 'Recap',
      body: [
        'Without an index a query reads the whole table. A B-tree keeps a column sorted in wide pages, so any row is a few page reads away. Every index costs writes, disk and memory, so index what you query: composite indexes for multi-column filters (leftmost first), keyset pagination instead of deep offsets, expression indexes for functions, partial indexes for small slices, covering indexes for the hottest reads. Check with `EXPLAIN ANALYZE`.',
        'B-trees are one way to lay data out on disk. The story **Storage Engines** compares them with LSM trees, which are built for heavy writes.',
      ],
      metrics: { p95: 2, rows: 1, writes: 5 },
      scene: {
        entities: {
          users: users(),
          support: support(),
          api: api(),
          idxCode: idxCode({ sub: 'INCLUDE status, eta' }),
          idxCarrier: idxCarrier(),
          idx3: { kind: 'index', x: 0, y: 10, label: 'idx partial: stuck', sub: '0.004% of rows' },
          table: table(0.1),
        },
        links: pick('ua', 'ai', 'it', 'a2', 'i2t', 'sa', 'a3', 'i3t'),
        flows: [
          { route: ['ua', 'ai'], rate: 2.4, back: true },
          { route: ['ua', 'a2', 'i2t'], rate: 1, back: true },
          { route: ['sa', 'a3', 'i3t'], rate: 0.6, back: true },
        ],
      },
    },
  ],
  lessons: ['b3-db-indexes-btree', 'b3-idx-index-design', 'b3-exec-explain', 'b3-exec-storage-pages', 'l5-postgresql', 'l5-migrations'],
  goTakeaway:
    'Indexes live in your schema, not in your Go code, so the Go side is about cooperating with them. Write queries with placeholders that compare columns as stored (no functions on indexed columns unless there is an expression index), keep index changes in versioned migrations run with `CREATE INDEX CONCURRENTLY`, and log slow queries with `log/slog` so you know which ones to `EXPLAIN ANALYZE`. In tests against a real Postgres, assert on the plan of your hottest queries so a dropped index fails CI instead of production.',
  modelNote: 'A conceptual model: row counts, timings and keys per page are illustrative; the B-tree is drawn as one box, and real plans depend on the planner\'s statistics and settings.',
  thinking: {
    model: 'An index is a second, sorted copy of some columns that you keep up to date on every write, so reads can skip almost all of the table. Every index question is "which reads get faster, and which writes pay for it?"',
    questions: [
      'Which queries are slow or expensive in total, by measurement, not by guess?',
      'What does the plan actually do: scan, index scan, index-only scan, and how many rows does it read?',
      'Is the filter selective enough that skipping rows beats reading the table?',
      'Does the index match how the query compares and sorts: column order, functions, wildcards?',
      'What does this index cost on writes, disk and memory, and who still uses it?',
    ],
    approach: [
      'Find the top queries by total time (`pg_stat_statements`, slow-query logs).',
      'Run `EXPLAIN ANALYZE` on production-sized data and read rows estimated versus actual.',
      'Design the index from the query: equality columns first, range or sort last; add INCLUDE only for the hottest read.',
      'Build it with `CREATE INDEX CONCURRENTLY` in a migration, then re-check the plan and p95.',
      'Every so often, drop indexes that `pg_stat_user_indexes` shows nobody uses.',
    ],
    rulesOfThumb: [
      'Index columns you filter, join or sort on; foreign keys usually need one.',
      'Equality first, range last in composite indexes. The index helps from the left.',
      'If a query matches a large share of the table, a scan is often right; an index will not help.',
      'Deep OFFSET is a hidden full read; page with a keyset cursor.',
    ],
    misconceptions: [
      { myth: 'More indexes make the database faster.', reality: 'They make some reads faster and every write slower. Unused indexes are pure cost.' },
      { myth: 'If an index exists, the query uses it.', reality: 'The planner picks the cheapest plan it can estimate. Functions on the column, leading wildcards, low selectivity or stale statistics all lead it elsewhere.' },
    ],
    models: ['measure-before-optimizing', 'read-write-ratio', 'name-the-tradeoff'],
  },
}
