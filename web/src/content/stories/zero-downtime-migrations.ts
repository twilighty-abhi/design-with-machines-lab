import type { Scene, SceneEntity, SceneFlow, SceneLink, SceneTag, Story } from '../../types/story.ts'

// --- scene helpers (local to this story) -----------------------------------
type PodId = 'a' | 'b' | 'c'
const customers = (): SceneEntity => ({ kind: 'users', x: -14, y: 2, count: 7, label: 'customers', sub: '11k req/s' })
const pod = (y: number, n: number, version: string, extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'service', x: -5, y, label: `order-svc ${n}`, sub: version, go: 'database/sql', load: 0.4, ...extra,
})
const pods = (versions: [string, string, string] = ['v1', 'v1', 'v1'], ex: Partial<Record<PodId, Partial<SceneEntity>>> = {}) => ({
  a: pod(-7, 1, versions[0], ex.a),
  b: pod(0, 2, versions[1], ex.b),
  c: pod(7, 3, versions[2], ex.c),
})
const db = (tags: SceneTag[] = [], extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'db', x: 4, y: 0, label: 'orders db', sub: 'PostgreSQL, 400M rows', load: 0.45, tags, ...extra,
})
const replica = (lag: string, extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'replica', x: 15, y: -5, label: 'read replica', sub: `lag ${lag}`, ...extra,
})
const migrate = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'ci', x: 4, y: -8, label: 'migrate step', sub: 'runs before deploy', ...extra,
})

const coreLinks = (extra: Record<string, Partial<SceneLink>> = {}): Record<string, SceneLink> => ({
  ua: { from: 'users', to: 'a' },
  ub: { from: 'users', to: 'b' },
  uc: { from: 'users', to: 'c' },
  ad: { from: 'a', to: 'db', ...extra.ad },
  bd: { from: 'b', to: 'db', ...extra.bd },
  cd: { from: 'c', to: 'db', ...extra.cd },
  dr: { from: 'db', to: 'replica', style: 'dashed', ...extra.dr },
})
const traffic = (rate = 3.6): SceneFlow[] => [
  { route: [['ua', 'ub', 'uc']], pick: 'rr', rate, back: true },
  { route: [['ad', 'bd', 'cd']], pick: 'rr', rate: rate * 0.7, pattern: ['req', 'write', 'req'], back: true },
  { route: ['dr'], kind: 'write', rate: 1 },
]

const steady = (versions: [string, string, string], dbTags: SceneTag[], extras: { mig?: Partial<SceneEntity>; ex?: Partial<Record<PodId, Partial<SceneEntity>>> } = {}): Scene => ({
  entities: {
    users: customers(),
    ...pods(versions, extras.ex),
    db: db(dbTags),
    replica: replica('0.2 s'),
    ...(extras.mig ? { mig: migrate(extras.mig) } : {}),
  },
  links: { ...coreLinks(), ...(extras.mig ? { md: { from: 'mig', to: 'db' } } : {}) },
  flows: [...traffic(), ...(extras.mig ? [{ route: ['md'], kind: 'write' as const, rate: 0.5 }] : [])],
})

export const story: Story = {
  id: 'zero-downtime-migrations',
  part: 'engineering',
  title: 'Zero-downtime Schema Changes',
  summary: 'Change a busy table without locking it: expand, migrate, backfill in batches, contract, with old and new code running together.',
  minutes: 11,
  level: 'intermediate',
  metrics: [
    { id: 'p99', label: 'p99 latency', unit: 'ms', good: 'low' },
    { id: 'errors', label: 'Errors', unit: 'pct', good: 'low' },
    { id: 'lag', label: 'Replica lag', unit: 'ms', good: 'low' },
    { id: 'filled', label: 'Rows backfilled', unit: 'pct', good: 'high' },
  ],
  legend: [
    'req',
    'res',
    { kind: 'write', label: 'write / WAL' },
    { kind: 'slow', label: 'query stuck in lock queue' },
    { kind: 'heavy', label: 'backfill batch' },
    'fail',
  ],
  goals: [
    { text: 'How a fast ALTER TABLE still takes a site down: the lock queue', step: 1 },
    { text: 'PostgreSQL lock levels and lock_timeout', step: 2 },
    { text: 'Expand and contract, one compatible step at a time', step: 3 },
    { text: 'Old and new code running together during a rolling deploy', step: 4 },
    { text: 'Backfilling 400 million rows in small batches', step: 6 },
    { text: 'Indexes and NOT NULL without blocking writes', step: 7 },
  ],
  steps: [
    {
      short: 'Busy table',
      chapter: 'setup',
      title: 'A table that never sleeps',
      body: [
        'Our Go `order-svc` runs as three pods against one PostgreSQL `orders` table: 400 million rows, about 2,500 writes and 9,000 reads per second, all day, in every time zone. There is no quiet hour for maintenance.',
        'A new rule arrives: every order must carry a `region` (eu, us, apac) derived from its shipping country, so EU orders can be processed in the EU. The column must be required, and reports need an index on `(region, created_at)`.',
      ],
      callout: { kind: 'insight', text: 'Code can be rolled back in a minute. Data and schema changes stay. Plan them as if you cannot undo them.' },
      metrics: { p99: 35, errors: 0, lag: 200, filled: 0 },
      scene: steady(['v1', 'v1', 'v1'], [{ text: 'no region column', tone: 'gray' }]),
    },
    {
      short: 'Lock queue',
      chapter: 'problem',
      title: 'The two-second change that took an outage',
      body: [
        'Someone runs `ALTER TABLE orders ADD COLUMN region text` straight from a laptop. Adding a nullable column is only a catalog change in PostgreSQL, so it should take milliseconds. But it needs an **ACCESS EXCLUSIVE** lock, and a 20-minute analytics query is reading the table.',
        'The ALTER waits for the analytics query. Worse, every new query on `orders`, even a plain `SELECT`, now queues **behind the waiting ALTER**. Within seconds all connection pools are full of stuck queries, requests time out, and the site is down, though the ALTER has not even started.',
      ],
      callout: { kind: 'warn', text: 'A lock request that waits blocks everyone who arrives after it. Always run DDL with a short `lock_timeout` so it gives up instead of queueing the whole application.' },
      changes: ['+ ALTER waiting for ACCESS EXCLUSIVE', '+ 20-min analytics query holds a lock', '~ Every new query queues behind the ALTER', '~ Errors 0% → 64%'],
      metrics: { p99: 30000, errors: 64, lag: 200, filled: 0 },
      predict: {
        question: 'Adding a nullable column in PostgreSQL is a metadata-only change that takes milliseconds. How can it still take the site down?',
        hint: 'Think about who the ALTER has to wait for, and who has to wait for the ALTER.',
      },
      scene: {
        entities: {
          users: customers(),
          ...pods(['v1', 'v1', 'v1'], {
            a: { state: 'hot', tags: [{ text: 'pool full', tone: 'red', icon: 'alert' }] },
            b: { state: 'hot', tags: [{ text: 'pool full', tone: 'red', icon: 'alert' }] },
            c: { state: 'hot', tags: [{ text: 'pool full', tone: 'red', icon: 'alert' }] },
          }),
          db: db([{ text: '1,900 queries queued', tone: 'red', icon: 'hourglass' }], { state: 'slow', load: 0.2 }),
          replica: replica('0.2 s'),
          eng: { kind: 'user', x: 5, y: -11, label: 'engineer', sub: 'ALTER TABLE, by hand', tags: [{ text: 'waits: ACCESS EXCLUSIVE', tone: 'amber', icon: 'lock' }] },
          olap: { kind: 'job', x: 11, y: 5, label: 'analytics query', sub: 'running 20 min', state: 'slow', tags: [{ text: 'holds ACCESS SHARE', icon: 'lock' }] },
        },
        links: { ...coreLinks({ ad: { fail: 0.6 }, bd: { fail: 0.6 }, cd: { fail: 0.6 } }), md: { from: 'eng', to: 'db' }, od: { from: 'olap', to: 'db' } },
        flows: [
          { route: [['ua', 'ub', 'uc']], pick: 'rr', rate: 3, kind: 'fail' },
          { route: [['ad', 'bd', 'cd']], pick: 'rr', rate: 2.4, kind: 'slow', speed: 0.4 },
          { route: ['md'], kind: 'slow', rate: 0.4, speed: 0.4 },
          { route: ['od'], kind: 'slow', rate: 0.3, speed: 0.4 },
        ],
      },
    },
    {
      short: 'Know locks',
      chapter: 'technique',
      title: 'Know which lock each change takes',
      body: [
        'In PostgreSQL most `ALTER TABLE` forms take **ACCESS EXCLUSIVE**, which blocks reads and writes; fine for an instant catalog change, fatal for one that rewrites the table (changing a column type, for example). Plain `CREATE INDEX` takes a **SHARE** lock: reads continue, writes stop for the whole build. `CREATE INDEX CONCURRENTLY` and `VALIDATE CONSTRAINT` take **SHARE UPDATE EXCLUSIVE**, which lets reads and writes continue.',
        'Two habits make DDL safe on a busy table. Set `lock_timeout` (a few seconds) so a change that cannot get its lock fails fast and retries later, and set `statement_timeout` so nothing runs for hours by accident. Check your version\'s docs for each statement: since PostgreSQL 11, adding a column with a constant default is also catalog-only.',
      ],
      callout: { kind: 'tip', text: 'Run migrations through the same pipeline every time, never from a laptop, so the timeouts and checks are always applied.' },
      changes: ['+ lock_timeout 3 s on every DDL session', '+ statement_timeout as a safety net', '~ Retry with backoff on lock timeout'],
      metrics: { p99: 35, errors: 0, lag: 200, filled: 0 },
      scene: steady(['v1', 'v1', 'v1'], [{ text: 'lock_timeout 3 s', icon: 'timer' }], { mig: { tags: [{ text: 'retry on timeout', icon: 'refresh' }] } }),
      go: {
        code: `func runDDL(ctx context.Context, db *sql.DB, ddl string) error {
	conn, err := db.Conn(ctx) // one session, so SET applies to the DDL below
	if err != nil {
		return err
	}
	defer conn.Close()
	if _, err := conn.ExecContext(ctx, "SET lock_timeout = '3s'"); err != nil {
		return err
	}
	for attempt := 1; attempt <= 5; attempt++ {
		_, err = conn.ExecContext(ctx, ddl)
		if err == nil || !isLockTimeout(err) {
			return err
		}
		slog.Warn("ddl hit lock_timeout, retrying", "attempt", attempt)
		time.Sleep(time.Duration(attempt) * 2 * time.Second)
	}
	return fmt.Errorf("ddl gave up after lock timeouts: %w", err)
}`,
        caption: '`*sql.DB` is a pool: a `SET` on one pooled connection does not apply to the next query. `db.Conn` pins a single session. `isLockTimeout` checks for PostgreSQL error code 55P03 (`lock_not_available`).',
        lesson: 'l5-database-sql-pitfalls',
      },
    },
    {
      short: 'Expand',
      chapter: 'technique',
      title: 'Expand first, contract last',
      body: [
        'Split the change into small steps, each safe with the code that is running when it happens. **Expand**: add what the new code needs without breaking the old code. **Migrate**: move code and data over. **Contract**: remove what nothing uses any more.',
        'For `region` that is: add a nullable column (instant); deploy code that writes it; backfill old rows; build the index concurrently; enforce NOT NULL; finally deploy code that relies on it. Six steps instead of one, each small, each with a way back.',
      ],
      callout: { kind: 'insight', text: 'A rename or a type change follows the same shape: add the new column, write both, backfill, switch reads, stop writing the old one, drop it last.' },
      changes: ['+ ADD COLUMN region text (nullable, no default)', '~ Runs in milliseconds with lock_timeout', '~ v1 code ignores the new column'],
      metrics: { p99: 35, errors: 0, lag: 200, filled: 0 },
      scene: steady(['v1', 'v1', 'v1'], [{ text: 'region: NULL allowed', tone: 'blue', icon: 'layers' }], { mig: { state: 'new', tags: [{ text: 'expand', tone: 'green', icon: 'check' }] } }),
    },
    {
      short: 'Two versions',
      chapter: 'technique',
      title: 'Old and new code run together',
      body: [
        'A rolling deploy replaces pods one at a time, so for several minutes v1 and v2 serve traffic side by side, against the **same** schema. And if v2 misbehaves, we roll back to v1, which must still work with whatever the schema has become.',
        'So every schema state must work with both the current and the next version of the code. Run migrations as a **separate pipeline step** before the deploy (expand) or well after it (contract), never inside application startup, where three pods would race to run the same migration.',
      ],
      callout: { kind: 'warn', text: 'Go detail: `SELECT *` scanned into a fixed list of fields breaks the moment a column is added (`sql: expected 5 destination arguments in Scan, not 4`). Always name the columns you read.' },
      changes: ['+ Pod 1 now runs v2', '~ v1 and v2 share one schema', '~ Migrations: a pipeline step, not app startup'],
      metrics: { p99: 36, errors: 0, lag: 200, filled: 0 },
      predict: {
        question: 'During a rolling deploy, v2 renames a column in a migration it runs at startup. What happens to the v1 pods still serving traffic?',
        hint: 'v1 still sends queries that use the old column name.',
      },
      scene: steady(['v2 (new)', 'v1', 'v1'], [{ text: 'region: NULL allowed', tone: 'blue', icon: 'layers' }], {
        ex: { a: { state: 'new', tags: [{ text: 'writes region', tone: 'green' }] } },
      }),
    },
    {
      short: 'Write new',
      chapter: 'technique',
      title: 'Write the new column, read with a fallback',
      body: [
        'v2 computes `region` in Go from the shipping country and writes it on every insert and update. Every new or changed order is now correct. Old rows still have `NULL`.',
        'Reads cannot assume the column is filled yet, so v2 reads it with a **fallback**: if `region` is NULL, compute it with the same function. Users see the right answer for every order from the moment v2 is live, long before the backfill finishes.',
      ],
      callout: { kind: 'tip', text: 'Find every writer first: other services, cron jobs, admin scripts, data imports. A writer you missed will keep inserting NULLs and break the NOT NULL step later.' },
      changes: ['~ All pods on v2', '+ Inserts and updates write region', '+ Reads fall back when region is NULL'],
      metrics: { p99: 36, errors: 0, lag: 200, filled: 3 },
      scene: steady(['v2', 'v2', 'v2'], [{ text: 'new rows: region set', tone: 'green' }, { text: 'old rows: NULL', tone: 'gray' }]),
      go: {
        code: `func (s *Store) Order(ctx context.Context, id int64) (Order, error) {
	var o Order
	var region sql.NullString // NULL until the backfill reaches this row
	err := s.db.QueryRowContext(ctx,
		"SELECT id, ship_country, total_cents, region FROM orders WHERE id = $1", id,
	).Scan(&o.ID, &o.ShipCountry, &o.TotalCents, &region)
	if err != nil {
		return Order{}, err
	}
	o.Region = region.String
	if !region.Valid {
		o.Region = regionFor(o.ShipCountry) // the same rule writers and the backfill use
	}
	return o, nil
}`,
        caption: '`sql.NullString` distinguishes NULL from an empty string. One `regionFor` function is shared by the writer, the reader and the backfill, so all three always agree.',
        lesson: 'l5-database-sql-basics',
      },
    },
    {
      short: 'Backfill',
      chapter: 'technique',
      title: 'Backfill in small batches',
      body: [
        'A Go job fills old rows 5,000 at a time, walking the primary key. Each batch is its own short transaction, so locks are held for milliseconds and autovacuum can clean up dead row versions as it goes. Between batches it pauses, and it waits whenever replica lag rises above two seconds.',
        'The `region IS NULL` condition makes every batch idempotent: if the job crashes or we stop it during a busy hour, we simply run it again. At about 50,000 rows a second, 400 million rows take a few hours, and users never notice.',
      ],
      callout: { kind: 'tip', text: 'Make the backfill pausable and observable: log progress, export rows-per-second and lag as metrics, and let an operator stop it with a signal or a flag.' },
      changes: ['+ Backfill job: 5,000-row batches', '+ Pause between batches', '+ Waits while replica lag > 2 s', '~ Backfilled 3% → 40%'],
      metrics: { p99: 38, errors: 0, lag: 900, filled: 40 },
      predict: {
        question: 'Why not fill all 400 million rows with a single UPDATE during the night?',
        hint: 'Think about how long its locks are held, how much WAL it produces, and what happens if it fails at 90%.',
      },
      scene: {
        entities: {
          users: customers(),
          ...pods(['v2', 'v2', 'v2']),
          db: db([{ text: '40% backfilled', tone: 'blue', icon: 'refresh' }], { load: 0.55 }),
          replica: replica('0.9 s', { tags: [{ text: 'pause if > 2 s', tone: 'amber', icon: 'timer' }] }),
          bf: { kind: 'job', x: 9, y: -12, label: 'backfill job', sub: 'Go, 5,000 rows/batch', go: 'context.Context', state: 'new' },
        },
        links: { ...coreLinks(), bfd: { from: 'bf', to: 'db' }, bfr: { from: 'bf', to: 'replica', style: 'dashed', label: 'lag?' } },
        flows: [...traffic(3), { route: ['bfd'], kind: 'heavy', rate: 0.8, back: true }, { route: ['bfr'], kind: 'req', rate: 0.4, back: true }],
      },
      go: {
        code: `const fill = "UPDATE orders o SET region = c.region FROM countries c " +
	"WHERE c.code = o.ship_country AND o.region IS NULL AND o.id >= $1 AND o.id < $2"

func backfill(ctx context.Context, db *sql.DB, maxID int64) error {
	const batch = 5000
	for start := int64(0); start <= maxID; start += batch {
		res, err := db.ExecContext(ctx, fill, start, start+batch)
		if err != nil {
			return fmt.Errorf("batch at id %d: %w", start, err)
		}
		n, _ := res.RowsAffected()
		slog.Info("backfill", "from", start, "rows", n)
		if err := waitForReplicaLag(ctx, db, 2*time.Second); err != nil {
			return err
		}
		select {
		case <-ctx.Done():
			return ctx.Err() // stopped by an operator: safe to rerun later
		case <-time.After(100 * time.Millisecond):
		}
	}
	return nil
}`,
        caption: 'Each `ExecContext` is a small transaction on its own. Cancelling the context stops the job between batches, and `region IS NULL` makes a rerun skip finished rows. Store `start` somewhere to resume without rescanning.',
        lesson: 'l4-context-cancel',
      },
    },
    {
      short: 'Index',
      chapter: 'technique',
      title: 'Build the index without stopping writes',
      body: [
        '`CREATE INDEX CONCURRENTLY orders_region_created_idx ON orders (region, created_at)` builds the index while reads and writes carry on. It is slower than a plain build (it scans the table twice and waits for older transactions to finish) and it cannot run inside a transaction block.',
        'If it fails halfway, it leaves an **INVALID** index behind that still costs write time but is never used. Check for it, drop it with `DROP INDEX CONCURRENTLY`, and try again.',
      ],
      callout: { kind: 'warn', text: 'Many migration tools (goose, golang-migrate, Atlas and others) wrap each migration in a transaction by default. Find your tool\'s documented way to run a migration outside one, or CONCURRENTLY will fail.' },
      changes: ['+ Index built concurrently', '~ Writes continue during the build', '~ Backfilled 40% → 100%'],
      metrics: { p99: 40, errors: 0, lag: 400, filled: 100 },
      scene: {
        entities: {
          users: customers(),
          ...pods(['v2', 'v2', 'v2']),
          db: db([{ text: 'backfill done', tone: 'green', icon: 'check' }], { load: 0.6 }),
          replica: replica('0.4 s'),
          mig: migrate({ tags: [{ text: 'no transaction wrap', tone: 'amber' }] }),
          idx: { kind: 'index', x: 4, y: 8, label: 'region, created_at', sub: 'CONCURRENTLY', state: 'new', tags: [{ text: 'building', tone: 'blue', icon: 'hourglass' }] },
        },
        links: { ...coreLinks(), md: { from: 'mig', to: 'db' }, di: { from: 'db', to: 'idx', style: 'dashed' } },
        flows: [...traffic(), { route: ['md'], kind: 'write', rate: 0.4 }, { route: ['di'], kind: 'write', rate: 0.8 }],
      },
    },
    {
      short: 'NOT NULL',
      chapter: 'technique',
      title: 'Enforce NOT NULL in two cheap steps',
      body: [
        '`ALTER TABLE orders ALTER COLUMN region SET NOT NULL` would scan 400 million rows while holding ACCESS EXCLUSIVE. Instead, add `CHECK (region IS NOT NULL) NOT VALID`: a brief lock, and only new writes are checked. Then `VALIDATE CONSTRAINT` checks the old rows under SHARE UPDATE EXCLUSIVE, so traffic keeps flowing.',
        'Since PostgreSQL 12, `SET NOT NULL` can use that validated check to skip the scan, so it becomes a quick catalog change; afterwards drop the now-redundant check. The column is now as strict as if it had been NOT NULL from the start.',
      ],
      callout: { kind: 'insight', text: 'The same two-step trick (add NOT VALID, then VALIDATE) works for foreign keys on large tables.' },
      changes: ['+ CHECK (region IS NOT NULL) NOT VALID', '+ VALIDATE CONSTRAINT (online)', '~ SET NOT NULL without a full scan', '− Redundant check dropped'],
      metrics: { p99: 36, errors: 0, lag: 200, filled: 100 },
      scene: steady(['v2', 'v2', 'v2'], [{ text: 'region NOT NULL', tone: 'green', icon: 'shield' }], { mig: { tags: [{ text: 'validate online', tone: 'green', icon: 'check' }] } }),
    },
    {
      short: 'Contract',
      chapter: 'case',
      title: 'Contract, and keep a way back',
      body: [
        'Only now does v3 ship: it reads `region` directly and the fallback code is deleted. Had we been replacing a column, this is when we would stop writing the old one, wait at least one release so a rollback to v2 still works, and then drop it. A `DROP COLUMN` is the one step with no undo, so it goes last, after a fresh backup.',
        'Every earlier step had a way back. A bad v2 rolls back to v1, which ignores the new column. A slow backfill pauses. A failed index build is dropped and retried. That is the point of expand and contract: no single step is both big and irreversible.',
      ],
      callout: { kind: 'tip', text: 'Write the plan in the pull request: each step, the lock it takes, how long it should run, how to tell it is healthy and how to back out.' },
      changes: ['~ v3: reads region directly', '− Read fallback removed', '~ Old columns dropped last, after a backup'],
      metrics: { p99: 34, errors: 0, lag: 200, filled: 100 },
      scene: steady(['v3', 'v3', 'v3'], [{ text: 'region NOT NULL', tone: 'green', icon: 'shield' }, { text: 'index ready', tone: 'green', icon: 'search' }], {
        mig: { tags: [{ text: 'contract', tone: 'violet', icon: 'merge' }] },
      }),
    },
    {
      short: 'Recap',
      chapter: 'recap',
      title: 'Recap',
      body: [
        'On a busy table, the danger is the lock, not the work: a waiting ALTER queues every query behind it, so always use `lock_timeout`. Expand first, migrate code and data, contract last. Make each schema state work with both the running and the next code version, run migrations as their own pipeline step, backfill in small idempotent batches that watch replica lag, and use CONCURRENTLY and NOT VALID plus VALIDATE to avoid long locks.',
        'Dropping data is the one step you cannot undo, which is why a tested backup comes first. That is the next story: **Backups & Disaster Recovery**.',
      ],
      metrics: { p99: 34, errors: 0, lag: 200, filled: 100 },
      scene: steady(['v3', 'v3', 'v3'], [{ text: 'region NOT NULL', tone: 'green', icon: 'shield' }]),
    },
  ],
  lessons: ['b3-schema-migrations', 'l7-deployment-migrations', 'l5-migrations', 'l5-postgresql', 'l7-deployment-strategies', 'l5-database-sql-pitfalls'],
  goTakeaway:
    'In Go, a migration is ordinary `database/sql` code run as its own command or job, not at service startup. Pin one session with `db.Conn` when you need session settings such as `lock_timeout`, name every column you read so added columns never break a `Scan`, use `sql.NullString` and friends while a column may still be NULL, and keep the rule that derives new data in one function shared by writers, readers and the backfill. Backfills are loops over primary-key ranges with `context` for cancellation, a pause between batches and progress logged with `log/slog`.',
  modelNote: 'A conceptual model: row counts, rates, latencies and lag are illustrative. Lock levels and version notes describe PostgreSQL as documented; other databases (and other PostgreSQL versions) differ, so check the docs for yours. Packet rates are slowed down so you can follow them.',
  thinking: {
    model: 'Data outlives code. During any change, at least two versions of the code share one schema, so every schema state must work with both, and every step should be small, fast to lock and possible to back out. The lock queue, not the amount of work, is what takes a busy database down.',
    questions: [
      'Which lock does this statement take, and for how long: a catalog flip or a full scan or rewrite?',
      'What is already running that could hold a conflicting lock, and what happens to traffic while I wait?',
      'Will the code that is live now, and the code I might roll back to, still work against this schema?',
      'Who else writes to this table: other services, jobs, scripts?',
      'How do I back out of this step, and which step has no way back?',
    ],
    approach: [
      'Write the target schema, then split the change into expand, migrate and contract steps.',
      'For each step, look up the lock level and whether it scans or rewrites the table; replace any long lock with an online form (CONCURRENTLY, NOT VALID then VALIDATE).',
      'Run DDL from the pipeline with lock_timeout and statement_timeout, retrying on lock timeouts.',
      'Deploy code that writes the new shape and reads with a fallback, then backfill in idempotent batches that watch replica lag.',
      'Enforce constraints, switch reads, and drop old structures last, after a backup and a full release of not using them.',
    ],
    rulesOfThumb: [
      'Every DDL on a busy table gets a lock_timeout of a few seconds; retry rather than wait.',
      'Never run a migration and the code that depends on it in the same deploy step; expand before, contract after.',
      'Keep each backfill batch to well under a second of work and make it idempotent.',
      'Rehearse big migrations on a restored copy of production data to learn the real timings first.',
    ],
    misconceptions: [
      { myth: 'A fast ALTER TABLE is always safe to run on a busy table.', reality: 'Even a millisecond change must first get its lock. While it waits, every later query on that table waits behind it.' },
      { myth: 'Run the migration at app startup so code and schema always match.', reality: 'During a rolling deploy old and new pods run at once, several pods race to migrate, and a rollback meets a schema it does not understand.' },
      { myth: 'A big UPDATE at night is simpler than a batched backfill.', reality: 'One giant transaction holds locks for hours, floods the WAL and replicas, bloats the table, and if it fails at 90% it rolls everything back.' },
    ],
    models: ['data-outlives-code', 'reversible-decisions', 'invariants-first'],
  },
}
