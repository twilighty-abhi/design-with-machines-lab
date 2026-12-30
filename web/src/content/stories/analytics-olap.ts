import type { SceneEntity, SceneLink, Story } from '../../types/story.ts'

// --- scene helpers (local to this story) -----------------------------------
// A shop's Go orders API on one Postgres primary, and an analytics team that wants answers from it.
const shoppers = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'users', x: -10, y: -5, count: 6, label: 'Shoppers', ...extra,
})
const api = (load: number, extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'server', x: -7, y: -1, label: 'Orders API', sub: 'Go · net/http', go: 'http.Server', load, ...extra,
})
const primary = (load: number, extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'db', x: -1, y: 6, label: 'orders (Postgres)', sub: 'primary · row store', load, ...extra,
})
const analysts = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'users', x: 6, y: -8, count: 3, label: 'Analysts', ...extra,
})
const replica = (load: number, extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'replica', x: 6, y: 7, label: 'Read replica', sub: 'row store', load, ...extra,
})
const wh = (load: number, extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'db', x: 12, y: -2, label: 'Warehouse', sub: 'columnar', load, ...extra,
})
const loader = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'job', x: 6, y: 4, label: 'Nightly copy', sub: 'full export', ...extra,
})
const cdc = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'stream', x: 6, y: -2, label: 'Change stream', sub: 'from the WAL', ...extra,
})
const lake = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'storage', x: 13, y: 4, label: 'Data lake', sub: 'Parquet · object store', ...extra,
})
const monitor = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'monitor', x: 1, y: -9, label: 'Pipeline checks', sub: 'lag · counts · nulls', ...extra,
})

const shopLinks: Record<string, SceneLink> = {
  sa: { from: 'shoppers', to: 'api' },
  ap: { from: 'api', to: 'primary' },
}
const checkout = (rate = 2) => ({ route: ['sa', 'ap'], rate, back: true })

/** The CDC pipeline: primary → change stream → warehouse (and lake). */
const cdcScene = (
  extra: {
    wh?: Partial<SceneEntity>
    cdc?: Partial<SceneEntity>
    primary?: Partial<SceneEntity>
    lake?: Partial<SceneEntity> | false
    monitor?: Partial<SceneEntity>
  } = {},
) => {
  const withLake = extra.lake !== false && extra.lake !== undefined
  const withMon = extra.monitor !== undefined
  return {
    entities: {
      shoppers: shoppers(),
      api: api(0.4),
      primary: primary(0.4, extra.primary),
      analysts: analysts(),
      cdc: cdc(extra.cdc),
      wh: wh(0.35, extra.wh),
      ...(withLake ? { lake: lake(extra.lake || {}) } : {}),
      ...(withMon ? { mon: monitor(extra.monitor) } : {}),
    },
    links: {
      ...shopLinks,
      pc: { from: 'primary', to: 'cdc', label: 'logical decoding' },
      ...(withLake
        ? { cl: { from: 'cdc', to: 'lake' }, lw: { from: 'lake', to: 'wh', label: 'tables over files' } }
        : { cw: { from: 'cdc', to: 'wh' } }),
      aw: { from: 'analysts', to: 'wh' },
      ...(withMon ? { mc: { from: 'mon', to: 'cdc', style: 'dashed' as const } } : {}),
    },
    flows: [
      checkout(),
      { route: ['pc'], rate: 1.2, kind: 'write' as const },
      ...(withLake
        ? [{ route: ['cl'], rate: 1, kind: 'msg' as const }, { route: ['lw'], rate: 0.5, kind: 'msg' as const }]
        : [{ route: ['cw'], rate: 1, kind: 'msg' as const }]),
      { route: ['aw'], rate: 0.8, back: true },
      ...(withMon ? [{ route: ['mc'], rate: 0.5, kind: 'ping' as const, bounce: true }] : []),
    ],
  }
}

export const story: Story = {
  id: 'analytics-olap',
  part: 'data',
  title: 'Analytics & Columnar Stores',
  summary: 'Keep reports off the production database: columnar storage, warehouses and lakes, ETL versus ELT, fed by change data capture.',
  minutes: 11,
  level: 'intermediate',
  metrics: [
    { id: 'p99', label: 'Checkout p99', unit: 'ms', good: 'low' },
    { id: 'report', label: 'Revenue report', unit: 'ms', good: 'low' },
    { id: 'scanned', label: 'Bytes scanned', unit: 'bytes', good: 'low' },
    { id: 'fresh', label: 'Data freshness', unit: 'none' },
  ],
  legend: [
    'req',
    'res',
    { kind: 'heavy', label: 'report scan' },
    { kind: 'slow', label: 'slowed checkout' },
    { kind: 'write', label: 'replication / change' },
    { kind: 'msg', label: 'change event / file' },
    { kind: 'ping', label: 'pipeline check' },
    { kind: 'fail', label: 'rejected' },
  ],
  goals: [
    { text: 'Why analytical scans hurt a transactional database', step: 0 },
    { text: 'Why a read replica only partly helps', step: 1 },
    { text: 'Row versus columnar layout, and what a scan really reads', step: 2 },
    { text: 'How encoding and vectorised execution make columns fast', step: 4 },
    { text: 'ETL versus ELT, and change data capture from the WAL', step: 7 },
    { text: 'Warehouses, lakes, lakehouses and Parquet', step: 8 },
    { text: 'Partition pruning and paying for bytes scanned', step: 9 },
    { text: 'Freshness, PII and data quality as pipeline duties', step: 11 },
  ],
  steps: [
    {
      short: 'Slow checkout',
      chapter: 'problem',
      title: 'The month-end report that slowed checkout',
      body: [
        'Our Go orders API runs on one Postgres primary with 400 million orders. On the first of the month, finance runs "revenue by country and status for last month" against that same database.',
        'The query reads every row of `orders`: tens of gigabytes through the buffer pool, pushing out the hot pages checkout needs. CPU and disk go to the report, and checkout p99 jumps from about 120 ms to almost two seconds.',
      ],
      callout: { kind: 'insight', text: 'Two kinds of work share one machine. **OLTP** (online transaction processing) is many tiny reads and writes of whole rows. **OLAP** (online analytical processing) is a few huge reads of a few columns across many rows.' },
      metrics: { p99: 1800, report: 2_280_000, scanned: 100_000_000_000, fresh: 'live' },
      scene: {
        entities: {
          shoppers: shoppers(),
          api: api(0.7, { state: 'slow' }),
          primary: primary(0.95, { state: 'hot', tags: [{ text: 'full table scan', tone: 'red', icon: 'alert' }] }),
          analysts: analysts({ tags: [{ text: 'month-end report', icon: 'file' }] }),
        },
        links: { ...shopLinks, anp: { from: 'analysts', to: 'primary' } },
        flows: [
          { route: ['sa', 'ap'], rate: 2, pattern: ['req', 'slow'], back: true },
          { route: ['anp'], rate: 0.5, kind: 'heavy', speed: 0.5 },
        ],
      },
    },
    {
      short: 'Replica',
      chapter: 'tradeoff',
      predict: {
        question: 'We point the report at a read replica. Checkout recovers. Does the report get faster, and what new problem might the replica develop?',
        hint: 'The replica holds the same rows in the same layout, and it must keep replaying the primary\'s changes.',
      },
      title: 'A read replica isolates the pain, but keeps it',
      body: [
        'We send reports to a **read replica**. Checkout is fine again, because the scan now burns someone else\'s CPU and cache. But the report still reads every row, so it takes as long as before.',
        'Worse, long queries fight replication. When the primary vacuums away rows that a 40-minute query on the replica still needs, Postgres must either cancel the query ("conflict with recovery") or pause replay, so the replica falls minutes behind. Turning on `hot_standby_feedback` stops the cancellations by making the primary keep those dead rows, which bloats the primary instead.',
      ],
      callout: { kind: 'warn', text: 'If the app also reads from that replica, a lagging replica now serves stale order pages. Keep a separate replica for reporting, or better, a separate system.' },
      changes: ['+ Read replica for reports', '~ Checkout p99 back to ≈ 140 ms', '− Report still scans everything', '− Replica lag grows during reports'],
      metrics: { p99: 140, report: 2_700_000, scanned: 100_000_000_000, fresh: 'lag 9 min' },
      scene: {
        entities: {
          shoppers: shoppers(),
          api: api(0.4),
          primary: primary(0.45),
          analysts: analysts(),
          replica: replica(0.95, { state: 'hot', tags: [{ text: 'lag 9 min', tone: 'amber', icon: 'clock' }, { text: 'query cancelled', tone: 'red', icon: 'ban' }] }),
        },
        links: {
          ...shopLinks,
          pr: { from: 'primary', to: 'replica', label: 'WAL replay' },
          anr: { from: 'analysts', to: 'replica', via: [[10, -7], [10, 7]] },
        },
        flows: [
          checkout(),
          { route: ['pr'], rate: 1, kind: 'write', speed: 0.5 },
          { route: ['anr'], rate: 0.5, kind: 'heavy', speed: 0.5 },
        ],
      },
      go: {
        code: `func monthlyRevenue(ctx context.Context, reports *sql.DB, month time.Time) (int64, error) {
	// A hard ceiling: a runaway report must not run for an hour.
	ctx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()

	tx, err := reports.BeginTx(ctx, &sql.TxOptions{ReadOnly: true})
	if err != nil {
		return 0, err
	}
	defer tx.Rollback()

	var cents int64
	err = tx.QueryRowContext(ctx,
		\`SELECT COALESCE(SUM(total_cents), 0) FROM orders
		 WHERE created_at >= $1 AND created_at < $2 AND status = 'paid'\`,
		month, month.AddDate(0, 1, 0),
	).Scan(&cents)
	return cents, err
}`,
        caption: 'Reports get their own `*sql.DB` (pointed at the reporting replica, with its own small pool), a read-only transaction and a context deadline. Mainstream Postgres drivers cancel the running query when the context ends.',
        lesson: 'b3-scale-read-replicas',
      },
    },
    {
      short: 'Rows',
      chapter: 'insight',
      predict: {
        question: 'The report needs 3 of the 40 columns in `orders`. Roughly what share of the bytes the replica reads does the query actually use?',
        hint: 'A row store keeps each row\'s columns side by side on the same page.',
      },
      title: 'A row store reads columns it never uses',
      body: [
        'Postgres stores each order as one tuple on an 8 KB page: id, customer, address, status, total, 35 more fields, then the next order. That is perfect for "load order 812 and update it": one page read, one page write.',
        'A scan for `created_at`, `status` and `total_cents` must still pull whole pages off disk, so it drags all 40 columns through memory to use about 7% of the bytes. Indexes do not save it: the query wants most rows, not a few.',
      ],
      callout: { kind: 'insight', text: 'Storage layout decides what a query costs. Ask "which bytes must be read?" before "which machine is faster?".' },
      metrics: { p99: 140, report: 2_700_000, scanned: 100_000_000_000, fresh: 'lag 9 min' },
      scene: {
        entities: {
          analysts: analysts(),
          replica: replica(0.95, { state: 'hot', tags: [{ text: 'reads 40 of 40 cols', tone: 'red', icon: 'layers' }] }),
          primary: primary(0.45),
          rows: { kind: 'note', x: 12, y: 1, label: 'row: id·cust·addr·…', sub: 'query uses 3 of 40' },
        },
        links: {
          pr: { from: 'primary', to: 'replica' },
          anr: { from: 'analysts', to: 'replica', via: [[10, -7], [10, 7]] },
        },
        flows: [
          { route: ['pr'], rate: 1, kind: 'write', speed: 0.5 },
          { route: ['anr'], rate: 0.5, kind: 'heavy', speed: 0.5 },
        ],
      },
    },
    {
      short: 'Columns',
      chapter: 'solution',
      title: 'Store each column on its own',
      body: [
        'A **columnar store** keeps all the `status` values together, all the `total_cents` values together, and so on. A scan opens only the columns it names. Our report now reads 3 columns instead of 40.',
        'Analytical databases built this way are **warehouses**: they also split work across many cores or machines (massively parallel processing) and are tuned for big scans, not single-row writes. For now a nightly job copies `orders` across; the next steps make that copy better.',
      ],
      callout: { kind: 'tip', text: 'Analysts now query a different system. The production database only feeds it, and its p99 stops depending on what finance asks.' },
      changes: ['+ Columnar warehouse', '+ Nightly copy job', '− Reports leave the replica', '~ Bytes scanned 100 GB → 6.8 GB'],
      metrics: { p99: 120, report: 40_000, scanned: 6_800_000_000, fresh: '24 h' },
      scene: {
        entities: {
          shoppers: shoppers(),
          api: api(0.4),
          primary: primary(0.35),
          analysts: analysts(),
          etl: loader({ state: 'new' }),
          wh: wh(0.5, { state: 'new', tags: [{ text: 'reads 3 of 40 cols', tone: 'green', icon: 'filter' }] }),
        },
        links: {
          ...shopLinks,
          pe: { from: 'primary', to: 'etl' },
          ew: { from: 'etl', to: 'wh' },
          aw: { from: 'analysts', to: 'wh' },
        },
        flows: [
          checkout(),
          { route: ['pe', 'ew'], rate: 0.4, kind: 'write', speed: 0.6 },
          { route: ['aw'], rate: 0.8, back: true },
        ],
      },
    },
    {
      short: 'Encoding',
      chapter: 'technique',
      title: 'Columns compress, and loop fast',
      body: [
        'A column holds one type of value, often repeated. `status` has five possible values, so **dictionary encoding** stores a 1-byte code per row instead of a string. Sorted `created_at` values come in long runs, which **run-length encoding** stores as (value, count). Typical analytical data shrinks several times over.',
        'Execution changes too. **Vectorised** engines process a batch of a few thousand values from one column in a tight loop, which suits CPU caches and SIMD instructions far better than walking one row at a time through an interpreter.',
      ],
      callout: { kind: 'insight', text: 'Less data read, from smaller columns, in tight loops: the speedups multiply. That is how a 40-minute scan becomes seconds.' },
      changes: ['+ Dictionary + run-length encoding', '+ Vectorised execution', '~ Bytes scanned 6.8 GB → 1.2 GB', '~ Report 40 s → 4 s'],
      metrics: { p99: 120, report: 4000, scanned: 1_200_000_000, fresh: '24 h' },
      scene: {
        entities: {
          shoppers: shoppers(),
          api: api(0.4),
          primary: primary(0.35),
          analysts: analysts(),
          etl: loader(),
          wh: wh(0.3, { tags: [{ text: 'dictionary', icon: 'hash' }, { text: 'run-length', icon: 'list' }, { text: 'vectorised', tone: 'green', icon: 'zap' }] }),
        },
        links: {
          ...shopLinks,
          pe: { from: 'primary', to: 'etl' },
          ew: { from: 'etl', to: 'wh' },
          aw: { from: 'analysts', to: 'wh' },
        },
        flows: [
          checkout(),
          { route: ['pe', 'ew'], rate: 0.4, kind: 'write', speed: 0.6 },
          { route: ['aw'], rate: 1.6, back: true, speed: 1.6 },
        ],
      },
      go: {
        code: `// Row layout: one struct per order, every field together.
type Order struct {
	ID         int64
	CustomerID int64
	Status     string
	TotalCents int64
	// ... 36 more fields
}

// Column layout: one slice per field (struct of arrays).
type OrderColumns struct {
	Status     []uint8 // dictionary codes: 0=pending, 1=paid, ...
	TotalCents []int64
}

func paidRevenue(c *OrderColumns) int64 {
	var sum int64
	for i, s := range c.Status {
		if s == 1 {
			sum += c.TotalCents[i]
		}
	}
	return sum
}`,
        caption: 'The same idea inside one Go process: summing over two dense slices touches only the bytes it needs and streams through CPU cache lines, while a `[]Order` drags every field along.',
        lesson: 'l6-struct-layout',
      },
    },
    {
      short: 'Not for OLTP',
      chapter: 'tradeoff',
      title: 'Why checkout stays on the row store',
      body: [
        'Columns are bad at what checkout does. Inserting one order touches 40 separate column files; updating one status means rewriting a compressed block. Warehouses batch writes and favour appends, and many cap concurrent queries far below what an API needs.',
        'So we keep **both**: Postgres for the API, the warehouse for questions. The real design question becomes how data moves from one to the other.',
      ],
      callout: { kind: 'warn', text: 'Never point a user-facing request path at the warehouse. Its latency and concurrency are built for dozens of analysts, not thousands of shoppers.' },
      changes: ['~ OLTP: row store, point reads and writes', '~ OLAP: column store, big scans', '− No single-row updates in the hot path'],
      metrics: { p99: 120, report: 4000, scanned: 1_200_000_000, fresh: '24 h' },
      scene: {
        entities: {
          shoppers: shoppers(),
          api: api(0.4),
          primary: primary(0.35, { tags: [{ text: 'point reads/writes', tone: 'green', icon: 'check' }] }),
          analysts: analysts(),
          wh: wh(0.3, { tags: [{ text: 'big scans only', icon: 'layers' }] }),
        },
        links: {
          ...shopLinks,
          aw: { from: 'analysts', to: 'wh' },
          xw: { from: 'api', to: 'wh', style: 'cut', label: 'single-row update', via: [[-7, -11], [12, -11]] },
        },
        flows: [
          checkout(),
          { route: ['aw'], rate: 1, back: true },
          { route: ['xw'], rate: 0.4, kind: 'fail' },
        ],
      },
    },
    {
      short: 'ETL vs ELT',
      chapter: 'technique',
      title: 'Transform before loading, or after',
      body: [
        '**ETL** (extract, transform, load) cleans and reshapes data in a job before it lands in the warehouse. **ELT** loads the raw rows first and transforms them inside the warehouse with SQL, into tidy, documented tables analysts use. Cheap warehouse compute made ELT the common default: the raw copy stays, so a fixed transform can simply be re-run over history.',
        'Our nightly job is still the weak link. A full export at 02:00 hammers the primary every night, and every report is up to a day old.',
      ],
      callout: { kind: 'tip', text: 'Keep raw, staged and modelled layers separate, and version the transform SQL in git with tests, like any other code.' },
      changes: ['~ Job loads raw rows (ELT)', '+ SQL models inside the warehouse', '− Full export load on the primary', '− Freshness: up to 24 h'],
      metrics: { p99: 120, report: 4000, scanned: 1_200_000_000, fresh: '24 h' },
      scene: {
        entities: {
          shoppers: shoppers(),
          api: api(0.4),
          primary: primary(0.8, { state: 'hot', tags: [{ text: 'export 02:00', tone: 'amber', icon: 'clock' }] }),
          analysts: analysts(),
          etl: loader({ label: 'Nightly load', sub: 'ELT: raw rows', tags: [{ text: 'extract + load', icon: 'box' }] }),
          wh: wh(0.4, { tags: [{ text: 'raw → models (SQL)', icon: 'layers' }] }),
        },
        links: {
          ...shopLinks,
          pe: { from: 'primary', to: 'etl' },
          ew: { from: 'etl', to: 'wh' },
          aw: { from: 'analysts', to: 'wh' },
        },
        flows: [
          checkout(),
          { route: ['pe', 'ew'], rate: 1, kind: 'heavy', speed: 0.6 },
          { route: ['aw'], rate: 1, back: true },
        ],
      },
    },
    {
      short: 'CDC',
      chapter: 'solution',
      predict: {
        question: 'The change-stream consumer crashes and restarts, re-reading the last 10,000 changes. What must the apply step do so the warehouse copy stays correct?',
        hint: 'The same change can arrive twice; an old change must not overwrite a newer one.',
      },
      title: 'Change data capture: read the database\'s own log',
      body: [
        'Every committed change already goes to the write-ahead log. **Change data capture** (CDC) reads it: Postgres logical decoding or the MySQL binlog, often through a tool such as Debezium, emits an event per insert, update and delete, in commit order. We take one consistent snapshot to start, then follow the stream. No more nightly export, and freshness drops to minutes.',
        'Delivery is at-least-once, so the apply step must be idempotent: upsert by primary key and ignore any event older than what is already stored. Deletes become tombstones, so a replayed old insert cannot bring a row back.',
        'Watch the replication slot. If the consumer stops, Postgres keeps every WAL segment the slot has not confirmed, and the primary\'s disk fills. Alert on slot lag in bytes, not only on consumer errors.',
      ],
      changes: ['+ Change stream from the WAL', '− Nightly full export', '~ Freshness 24 h → 2 min', '+ Alert on replication slot lag'],
      metrics: { p99: 120, report: 4000, scanned: 1_200_000_000, fresh: '2 min' },
      scene: cdcScene({
        cdc: { state: 'new', tags: [{ text: 'at-least-once', icon: 'replay' }] },
        primary: { tags: [{ text: 'replication slot', icon: 'key' }] },
        wh: { tags: [{ text: 'idempotent upsert', tone: 'green', icon: 'check' }] },
      }),
      go: {
        code: `type Change struct {
	ID      int64
	LSN     uint64 // commit position in the source WAL
	Deleted bool
	Doc     json.RawMessage
}

// apply is safe to repeat: an event older than the stored row is a no-op.
func apply(ctx context.Context, tx *sql.Tx, c Change) error {
	_, err := tx.ExecContext(ctx,
		\`INSERT INTO orders_raw (id, doc, lsn, deleted)
		 VALUES ($1, $2, $3, $4)
		 ON CONFLICT (id) DO UPDATE
		 SET doc = EXCLUDED.doc, lsn = EXCLUDED.lsn, deleted = EXCLUDED.deleted
		 WHERE orders_raw.lsn < EXCLUDED.lsn\`,
		c.ID, c.Doc, c.LSN, c.Deleted)
	return err
}`,
        caption: 'Version every row with the source\'s log position and only move forward. Replays and duplicates change nothing, and a delete stays a tombstone. Real warehouses usually apply batches with a `MERGE`, but the rule is the same.',
        lesson: 'b4-dtx-outbox-cdc',
      },
    },
    {
      short: 'Lakehouse',
      chapter: 'technique',
      title: 'Warehouse, lake, lakehouse',
      body: [
        'A **data lake** is files in cheap object storage, readable by many engines. The usual file format is **Parquet**: an open columnar format with row groups, per-column encoding and compression, and min/max statistics for each column chunk. A **warehouse** owns its storage and gives you tables, SQL, transactions and access control in one product.',
        'A **lakehouse** puts warehouse features on top of lake files. Open table formats such as Apache Iceberg and Delta Lake add a transaction log and schema over Parquet files, so several engines can read and write the same tables safely.',
      ],
      callout: { kind: 'insight', text: 'The choice is mostly about who owns the bytes. Open files in your bucket avoid lock-in and serve many tools; a managed warehouse is simpler to run. Many teams land CDC in the lake and query it from both.' },
      changes: ['+ Data lake: Parquet on object storage', '+ Table format over the files', '~ Warehouse reads lake tables'],
      metrics: { p99: 120, report: 4000, scanned: 1_200_000_000, fresh: '2 min' },
      scene: cdcScene({
        lake: { state: 'new', tags: [{ text: 'Parquet', icon: 'file' }, { text: 'table format', icon: 'layers' }] },
      }),
    },
    {
      short: 'Pruning',
      chapter: 'technique',
      predict: {
        question: 'The warehouse bills by bytes scanned. An analyst runs `SELECT * FROM orders LIMIT 10` to "take a quick look". What does it cost compared with a query for 3 columns of last week?',
        hint: 'In a columnar store, `LIMIT` stops the output, not necessarily the reading, and `*` means every column.',
      },
      title: 'Read only the days you ask about',
      body: [
        'We **partition** the orders table by order date (one folder of Parquet files per day). A query for December reads only December\'s partitions; the engine also skips row groups whose min/max statistics cannot match the filter. Partition pruning plus column pruning takes our report from 1.2 GB to tens of megabytes.',
        'This is also the bill. Some warehouses (BigQuery\'s on-demand pricing, for example) charge per byte scanned; others charge for compute time, which scanning drives anyway. `SELECT *` over all history can read every column of every partition just to show ten rows, depending on the engine.',
      ],
      callout: { kind: 'tip', text: 'Filter on the partition column in every query, require it for big tables if your engine allows, and set per-user or per-query byte limits so one mistake cannot cost a month\'s budget.' },
      changes: ['+ Partitioned by order date', '+ Row-group min/max skipping', '~ Bytes scanned 1.2 GB → 40 MB', '~ Report 4 s → 0.6 s'],
      metrics: { p99: 120, report: 600, scanned: 40_000_000, fresh: '2 min' },
      scene: cdcScene({
        lake: { tags: [{ text: 'dt=2026-12-29/', icon: 'list' }, { text: '1 of 36 months read', tone: 'green', icon: 'filter' }] },
        wh: { tags: [{ text: 'bytes billed', icon: 'gauge' }] },
      }),
    },
    {
      short: 'Freshness',
      chapter: 'case',
      title: 'Case: "can the revenue dashboard be live?"',
      body: [
        'The CEO wants revenue to the second. Lower latency is possible, but it costs: writing Parquet files every few seconds creates millions of tiny files that slow every query until a **compaction** job merges them, and a streaming pipeline is more to run and page someone for.',
        'Ask what decision the number drives. Finance closes the month daily; ops watches orders per minute. We give ops a small live counter from the API\'s own metrics, keep the warehouse at a few minutes, compact hourly, and alert when CDC lag passes 15 minutes.',
      ],
      callout: { kind: 'insight', text: 'Freshness is a requirement with a price, like availability. Write it down per dataset ("orders: under 15 minutes") and monitor it as an SLO.' },
      changes: ['+ Freshness SLO: under 15 min', '+ Hourly compaction of small files', '+ Lag alert on the pipeline', '~ Live counters come from metrics'],
      metrics: { p99: 120, report: 600, scanned: 40_000_000, fresh: '90 s' },
      scene: cdcScene({
        lake: { tags: [{ text: 'compacted hourly', icon: 'merge' }] },
        cdc: { tags: [{ text: 'lag 90 s', tone: 'green', icon: 'clock' }] },
        monitor: { state: 'new', tags: [{ text: 'lag SLO 15 min', icon: 'timer' }] },
      }),
    },
    {
      short: 'PII & quality',
      chapter: 'case',
      title: 'Case: the warehouse copied everything, including emails',
      body: [
        'CDC copied every column, so customer emails and addresses now sit in a system hundreds of people can query. A warehouse is a production data store: mask or hash personal columns at ingest, grant access by role and column, and make sure deletions from the source (a customer exercising erasure) flow through as tombstones and get purged from old files too.',
        'Then a source migration renames `total_cents`, the pipeline writes nulls, and finance reports a 40% revenue drop. Add **data quality checks** on every load: row counts reconciled against the source, null and range checks on key columns, freshness alarms. A failing check blocks the publish, so a bad load never reaches a dashboard.',
      ],
      callout: { kind: 'warn', text: 'A schema change upstream is the most common way analytics breaks. Treat the source tables as a contract, and test pipelines against schema changes in CI.' },
      changes: ['+ PII masked at ingest, column-level grants', '+ Deletes propagate as tombstones', '+ Count, null and range checks', '− Bad load blocked before publish'],
      metrics: { p99: 120, report: 600, scanned: 40_000_000, fresh: '90 s' },
      scene: (() => {
        const s = cdcScene({
          lake: { tags: [{ text: 'emails hashed', icon: 'lock' }] },
          wh: { tags: [{ text: 'column grants', icon: 'shield' }] },
          monitor: { tags: [{ text: 'nulls in total!', tone: 'red', icon: 'alert' }, { text: 'publish blocked', tone: 'amber', icon: 'ban' }] },
        })
        return { ...s, flows: [...s.flows, { route: ['lw'], rate: 0.4, kind: 'fail' as const }] }
      })(),
    },
    {
      short: 'Recap',
      chapter: 'recap',
      title: 'Recap',
      body: [
        'Analytical scans and transactions want opposite layouts, so give each its own copy. Replicas isolate load but keep the slow row layout and fight replication. Columnar stores read only the columns asked for, encode them small and loop over them fast; partitions and file statistics skip the rest, which is also what you pay for. Feed them with CDC from the WAL, apply changes idempotently, land open Parquet files if you want many engines, and run the pipeline like a product: freshness SLO, slot-lag alerts, PII controls and quality checks.',
        'CDC events and nightly loads are two ends of a wider choice between processing data continuously or in chunks. That is the story **Batch & Stream Processing**.',
      ],
      metrics: { p99: 120, report: 600, scanned: 40_000_000, fresh: '90 s' },
      scene: cdcScene({ lake: {}, monitor: {} }),
    },
  ],
  lessons: ['b4-dtx-outbox-cdc', 'b3-scale-read-replicas', 'b3-nosql-families', 'b3-scale-partitioning', 'b5-async-stream-processing', 'b6-cloud-storage'],
  goTakeaway:
    'In a Go service, analytics mostly shows up as discipline at the edges. Give reports their own `*sql.DB` with a small pool, `sql.TxOptions{ReadOnly: true}` and a `context.WithTimeout`, so a runaway query is cancelled instead of hurting checkout. If you write a CDC consumer in Go, make apply idempotent (upsert keyed by primary key, guarded by the source LSN), commit the consumer offset only after the write succeeds, and export lag as a metric. And inside your own code, the row-versus-column idea is struct-of-arrays: when a hot loop reads two fields of a million records, separate slices beat a slice of big structs.',
  modelNote: 'A conceptual model: table sizes, scan bytes, timings and lag are illustrative orders of magnitude, one warehouse box stands in for a cluster of machines, and packets are slowed so they can be followed.',
  thinking: {
    model: 'OLTP and OLAP are different shapes of work: many tiny reads and writes of whole rows, versus a few huge reads of a few columns across almost all rows. Give each its own copy in the layout that suits it, and treat the pipeline between them as a product with its own freshness, correctness and access rules.',
    questions: [
      'Is this query "a few rows, all columns" or "most rows, a few columns"?',
      'How many bytes must be read to answer it, and how many does the current layout actually read?',
      'How fresh does each dataset really need to be, and what decision depends on it?',
      'How do changes get from the source to the copy, and what happens when that path stops or replays?',
      'Who can see personal data in the copy, and do deletions reach it?',
    ],
    approach: [
      'Estimate the scan: rows × columns needed × bytes per value, with and without partition pruning.',
      'Move analytical reads off the OLTP primary first, even if only to a dedicated replica, with timeouts.',
      'Pick a columnar target (warehouse or Parquet lake) and partition it by the column most queries filter on.',
      'Feed it with CDC from the WAL; make apply idempotent and alert on slot lag and pipeline lag.',
      'Add freshness SLOs, quality checks that block bad loads, PII masking and role-based access.',
    ],
    rulesOfThumb: [
      'If a query touches most rows of a big table, it belongs in a column store, not on the primary.',
      'Partition by time for event-like data; filter on the partition column in every query.',
      'Prefer ELT and keep the raw layer; you will need to re-run a fixed transform over history.',
      'Minutes of freshness are cheap, seconds are expensive; ask for the decision before building for seconds.',
    ],
    misconceptions: [
      { myth: 'A read replica is the place for analytics.', reality: 'It isolates load but keeps the row layout, so scans stay slow, and long queries cause replication lag or cancelled queries.' },
      { myth: '`LIMIT 10` makes a query cheap.', reality: 'In many columnar engines the scan happens before the limit; cost follows the columns and partitions read.' },
      { myth: 'The warehouse is just a copy, so security matters less there.', reality: 'It often holds more personal data than any single service, readable by more people. It needs the same controls, plus deletion that propagates.' },
    ],
    models: ['read-write-ratio', 'estimate-first', 'where-is-the-state'],
  },
}
