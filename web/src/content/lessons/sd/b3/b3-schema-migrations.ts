import type { Lesson } from '../../../../types/content.ts'
import { fence, md } from './md.ts'

export const lesson: Lesson = {
  id: 'b3-schema-migrations',
  moduleId: 'b3-m5-schema-design',
  title: 'Zero-downtime schema migrations',
  minutes: 30,
  objectives: [
    'Explain why a schema change must be compatible with the old and the new application version at the same time',
    'Plan a breaking change (rename, type change, new NOT NULL column) as expand, migrate, contract steps across deploys',
    'Predict which PostgreSQL DDL takes an ACCESS EXCLUSIVE lock or rewrites the table, and use lock_timeout, NOT VALID and CONCURRENTLY to stay online',
    'Backfill large tables in small, resumable batches',
    'Build a migration runner that applies numbered migrations exactly once',
  ],
  skills: ['databases', 'production', 'backend'],
  glossary: ['sd-expand-contract', 'sd-rolling-update', 'sd-feature-flag', 'sd-row-lock', 'sd-replication-lag', 'sd-blue-green', 'sd-schema-migration'],
  intro: md(
    "Renaming a column takes PostgreSQL a few milliseconds. It can still take your site down: the moment the rename commits, every running copy of the old code starts failing with `column \"name\" does not exist`, and during a rolling deploy *some* copies of the old code are always running.",
    "Zero-downtime migrations rest on one rule: **at every moment, the schema must work with every application version that is running**. That turns one breaking change into a sequence of compatible ones, the **expand / migrate / contract** pattern (also called *parallel change*): add the new shape next to the old one, move code and data over, and only then remove the old shape.",
    "The second danger is locks. Some DDL takes a lock that blocks *all* reads and writes, sometimes while it rewrites the whole table, and even an instant DDL can freeze traffic if it has to wait in the lock queue. Knowing which statements are dangerous, and the safe alternative for each, is most of the craft.",
  ),
  analogy: md(
    "Replacing a bridge on a busy road. You do not close the old bridge and start building: traffic would stop. You build the new bridge alongside (expand), open it and divert lanes one at a time while both stand (migrate), and only demolish the old bridge when no car uses it any more (contract). Every intermediate state must carry traffic.",
    "The lock queue is a single-lane work zone: one truck that needs the whole lane (ACCESS EXCLUSIVE) waits for the car in front, and every car behind the truck waits too, even though they could have shared the road with the first car.",
  ),
  visual: {
    spec: { kind: 'dblab', props: { scenario: 'row-locking' } },
    caption: md(
      "Run the guided steps first: writers of the same row wait for each other until the holder commits. Then use the two sessions to see why backfills run in **batches**. In A: `BEGIN` and `UPDATE accounts SET balance = balance + 0` (a whole-table backfill in one transaction). In B: `UPDATE accounts SET balance = balance + 5 WHERE id = 2`. **B waits** until A commits: one big backfill locks every row it touches for its whole duration. Now repeat with A updating only `WHERE id = 1` and committing: B never waits on rows outside the batch. This is a **simulation** with two rows; on a real table the single-transaction version can block the application for minutes.",
    ),
  },
  internals: md(
    "### The compatibility rule (general theory)",
    "During a rolling deploy, version *N* and *N+1* of your service run side by side, and a rollback brings *N* back. So a migration applied before deploying *N+1* must work with *N*, and one applied after must work with *N+1* and, ideally, still with *N*. Expand/contract for renaming `users.name` to `full_name`:",
    "| Step | Schema | Code | Safe because |\n|---|---|---|---|\n| 1. expand | `ADD COLUMN full_name text` (nullable) | v1 unchanged | old code ignores the new column |\n| 2. dual write | both columns | v2 writes both, reads `full_name` with fallback to `name` | v1 and v2 can coexist and roll back |\n| 3. backfill | copy `name` → `full_name` in batches | v2 | runs after every v1 pod is gone, so no new rows miss it |\n| 4. switch | both columns (optionally `SET NOT NULL`) | v3 reads and writes `full_name` only | v2 and v3 both have `full_name` |\n| 5. contract | `DROP COLUMN name` | v3 | nothing reads `name` any more |",
    "Each row is its own deploy (or at least its own migration), and you can stop between any two. Type changes, splitting a table and changing a primary key follow the same shape. The same reasoning applies to *data* that other systems read: event schemas, cache entries and API payloads.",
    "### PostgreSQL DDL: locks and rewrites (documented behavior)",
    "- Most `ALTER TABLE` forms take an **ACCESS EXCLUSIVE** lock, which conflicts with every other lock, including the ACCESS SHARE lock a plain `SELECT` takes. Fast forms hold it for milliseconds; forms that **rewrite** or **scan** the table hold it for the whole rewrite or scan.\n- `ADD COLUMN` with no default, or with a non-volatile default, is a catalog-only change since PostgreSQL 11: no rewrite. A **volatile** default (`clock_timestamp()`, `gen_random_uuid()`) rewrites the table.\n- `ALTER COLUMN ... TYPE` usually rewrites the table and its indexes; binary-compatible changes (e.g. `varchar(50)` → `varchar(100)` or → `text`) do not.\n- `SET NOT NULL` scans the table under ACCESS EXCLUSIVE, unless a valid `CHECK (col IS NOT NULL)` already proves it (PostgreSQL 12+). PostgreSQL 18 also lets you add NOT NULL as `NOT VALID`.\n- `ADD CONSTRAINT ... FOREIGN KEY` / `CHECK` normally scans the whole table while holding its lock: a FOREIGN KEY takes SHARE ROW EXCLUSIVE (blocks writes on both tables), a CHECK takes ACCESS EXCLUSIVE (blocks reads too). With **`NOT VALID`** the constraint is added instantly and enforced for new rows; a later `VALIDATE CONSTRAINT` checks old rows holding only a **SHARE UPDATE EXCLUSIVE** lock, which does not block reads or writes.\n- `CREATE INDEX` blocks writes for the whole build; **`CREATE INDEX CONCURRENTLY`** does not, but cannot run inside a transaction block and leaves an `INVALID` index if it fails.\n- `DROP COLUMN` is fast (the column is only marked dropped; space is reclaimed by later rewrites). `RENAME` is fast too; its danger is the old code, not the lock.",
    "### The lock queue",
    "Lock requests queue in arrival order. If a long transaction (a report, an idle-in-transaction session) holds ACCESS SHARE, your instant `ALTER TABLE` waits for ACCESS EXCLUSIVE, and **every later query on that table queues behind the ALTER**. A metadata-only change becomes an outage. The fix is to set **`lock_timeout`** in the migration session (e.g. `SET lock_timeout = '3s'`) so the ALTER gives up quickly, and retry later.",
    "### Transactions and DDL",
    "PostgreSQL DDL is **transactional**: a migration's statements and the insert into `schema_migrations` can commit or roll back together. MySQL DDL causes an **implicit commit**, so a failed multi-statement migration can be left half-applied. Keep MySQL migrations to one DDL statement each.",
    "### MySQL / InnoDB online DDL",
    "InnoDB classifies each `ALTER TABLE` by `ALGORITHM=INSTANT` (metadata only, e.g. adding a column in MySQL 8.0+), `INPLACE` (rebuilds without copying through the server layer, often allowing concurrent DML with `LOCK=NONE`) or `COPY` (full table copy, blocks writes). Specify `ALGORITHM` and `LOCK` explicitly so the statement **fails** instead of silently falling back to a blocking mode. All forms still need a brief exclusive **metadata lock** at the start and end, so a long-running transaction causes the same queue pile-up as in PostgreSQL. Tools such as gh-ost and pt-online-schema-change copy into a shadow table and swap it in.",
  ),
  deepDive: md(
    "### Safe recipes (PostgreSQL)",
    fence(`-- every migration session
SET lock_timeout = '3s';          -- fail fast instead of blocking the queue
SET statement_timeout = '15min';  -- bound runaway statements

-- add a required column with a default: catalog-only since PostgreSQL 11
ALTER TABLE orders ADD COLUMN source text NOT NULL DEFAULT 'web';

-- add a foreign key without blocking writes for the scan
ALTER TABLE orders ADD CONSTRAINT orders_customer_fk
  FOREIGN KEY (customer_id) REFERENCES customers(id) NOT VALID;
ALTER TABLE orders VALIDATE CONSTRAINT orders_customer_fk;

-- make an existing column NOT NULL without a long ACCESS EXCLUSIVE scan
ALTER TABLE users ADD CONSTRAINT users_full_name_nn CHECK (full_name IS NOT NULL) NOT VALID;
ALTER TABLE users VALIDATE CONSTRAINT users_full_name_nn;
ALTER TABLE users ALTER COLUMN full_name SET NOT NULL;  -- uses the valid CHECK, no scan
ALTER TABLE users DROP CONSTRAINT users_full_name_nn;

-- index a live table (not inside a transaction block)
CREATE INDEX CONCURRENTLY orders_created_at_idx ON orders (created_at);`, 'sql'),
    "### Backfills",
    "Backfill in batches keyed by the primary key, each in its own short transaction, so locks are held briefly, WAL and replica lag stay smooth, and a crash resumes where it stopped:",
    fence(`UPDATE users SET full_name = name
WHERE id >= $1 AND id < $1 + 5000 AND full_name IS NULL;
-- commit, record $1 + 5000 as the checkpoint, sleep briefly, repeat`, 'sql'),
    "Throttle on replication lag and on the primary's load. Avoid `UPDATE ... WHERE full_name IS NULL LIMIT n` style loops that rescan from the start each time; walking the key range is linear.",
    "### Changing a column type",
    "Same shape as a rename: add `amount_cents bigint`, dual-write, backfill, switch reads, drop the old column. For a primary key type change (`int` → `bigint`) also plan the foreign keys and sequences that point at it; it is the longest migration most teams ever run, and the best argument for starting with `bigint`.",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Migrations in a rolling deploy',
        design: {
          nodes: [
            { id: 'client', kind: 'client', label: 'Clients', x: 90, y: 280 },
            { id: 'lb', kind: 'load-balancer', label: 'Load balancer', x: 250, y: 280, replicas: 2 },
            { id: 'v1', kind: 'go-service', label: 'API v1 (old pods)', x: 450, y: 180, replicas: 2, config: { reads: 'name' } },
            { id: 'v2', kind: 'go-service', label: 'API v2 (new pods)', x: 450, y: 380, replicas: 2, config: { writes: 'name + full_name' } },
            { id: 'mig', kind: 'worker', label: 'Migration job (CI/CD)', x: 700, y: 520, config: { lock_timeout: '3s', table: 'schema_migrations' } },
            { id: 'bf', kind: 'worker', label: 'Backfill worker', x: 900, y: 520, config: { batch: 5000, throttle: 'replica lag' } },
            { id: 'db', kind: 'postgres', label: 'PostgreSQL primary', x: 720, y: 280, replicas: 2 },
            { id: 'report', kind: 'postgres', label: 'Reporting replica', x: 900, y: 160 },
            { id: 'mon', kind: 'monitoring', label: 'Monitoring', x: 700, y: 70 },
          ],
          edges: [
            { id: 'e1', from: 'client', to: 'lb', protocol: 'https' },
            { id: 'e2', from: 'lb', to: 'v1', protocol: 'http' },
            { id: 'e3', from: 'lb', to: 'v2', protocol: 'http' },
            { id: 'e4', from: 'v1', to: 'db', protocol: 'sql' },
            { id: 'e5', from: 'v2', to: 'db', protocol: 'sql' },
            { id: 'e6', from: 'mig', to: 'db', protocol: 'sql', label: 'DDL' },
            { id: 'e7', from: 'bf', to: 'db', protocol: 'sql', label: 'batched UPDATE' },
            { id: 'e8', from: 'db', to: 'report', protocol: 'tcp', async: true, label: 'WAL (DDL + backfill)' },
            { id: 'e9', from: 'db', to: 'mon', protocol: 'otlp', async: true, label: 'locks, lag' },
          ],
          flows: [
            {
              id: 'f1', name: 'Expand: add the column before deploying v2',
              steps: [
                { edge: 'e6', note: 'Migration 0042: SET lock_timeout = \'3s\'; ALTER TABLE users ADD COLUMN full_name text. Catalog-only, milliseconds under ACCESS EXCLUSIVE.' },
                { edge: 'e6', reverse: true, note: 'Recorded in schema_migrations in the same transaction. If the lock wait times out, the job retries later.' },
                { edge: 'e4', note: 'v1 keeps working: it never mentions full_name.' },
              ],
            },
            {
              id: 'f2', name: 'Migrate: dual write and backfill',
              steps: [
                { edge: 'e2', note: 'Rolling deploy: some requests still reach v1...' },
                { edge: 'e3', note: '...others reach v2, which writes both columns.' },
                { edge: 'e7', note: 'Once no v1 pod remains, the backfill copies name into full_name in key-range batches of 5000, each its own transaction.' },
                { edge: 'e8', note: 'Every batch becomes WAL the replica must replay; the worker slows down when lag grows.' },
              ],
            },
            {
              id: 'f3', name: 'Contract: drop the old column after v3 is everywhere',
              steps: [
                { edge: 'e6', note: 'Migration 0045: ALTER TABLE users DROP COLUMN name. Only after the deploy that removed every read of name.' },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "Schema changes ship as separate steps from code changes, and each step is backward compatible with whatever code is running. The migration job runs DDL with a lock timeout; long data changes run in a separate throttled worker, not inside the migration transaction. Replicas replay both the DDL and every backfill batch.",
    ),
  },
  tradeoffs: md(
    "Zero-downtime discipline costs engineering time; the right amount depends on the table and the business.",
    "- **Expand/contract vs a maintenance window.** Five deploys instead of one, temporary dual-write code and a cleanup you must not forget. For a small internal tool, a two-minute announced window may be honest and cheaper. For a revenue-critical table, the extra deploys are the price of never going down.\n- **Transactional DDL vs long migrations.** Wrapping a migration in a transaction (PostgreSQL) makes failure clean, but a transaction that holds ACCESS EXCLUSIVE while backfilling blocks everything. Keep DDL transactions tiny; do data in separate batches.\n- **Batch size.** Large batches finish sooner but hold row locks longer and produce WAL bursts that grow replica lag; small batches are gentle but slow. Tune by watching lock waits and lag, not by guessing.\n- **NOT VALID / CONCURRENTLY vs simplicity.** The online forms take longer, need more statements, and can leave invalid objects behind on failure. They are worth it on large, busy tables and needless on a 1,000-row config table.\n- **Native online DDL vs shadow-table tools (MySQL).** `ALGORITHM=INSTANT/INPLACE` is simplest when supported; gh-ost or pt-online-schema-change handle the rest at the cost of extra disk, triggers or binlog reading, and a cut-over step.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"sort"
	"strings"
)

// Table is a toy table: a set of columns and rows keyed by id.
type Table struct {
	cols map[string]bool
	rows map[int]map[string]string
}

func (t *Table) get(id int, col string) (string, error) {
	if !t.cols[col] {
		return "", fmt.Errorf("column %q does not exist", col)
	}
	return t.rows[id][col], nil
}

func (t *Table) set(id int, vals map[string]string) error {
	for c := range vals {
		if !t.cols[c] {
			return fmt.Errorf("column %q does not exist", c)
		}
	}
	if t.rows[id] == nil {
		t.rows[id] = map[string]string{}
	}
	for c, v := range vals {
		t.rows[id][c] = v
	}
	return nil
}

// App versions that run during a rolling deploy.
type App struct {
	name  string
	write func(t *Table, id int, v string) error
	read  func(t *Table, id int) (string, error)
}

var v1 = App{"v1",
	func(t *Table, id int, v string) error { return t.set(id, map[string]string{"name": v}) },
	func(t *Table, id int) (string, error) { return t.get(id, "name") }}

var v2 = App{"v2", // writes both columns, reads new with fallback
	func(t *Table, id int, v string) error {
		return t.set(id, map[string]string{"name": v, "full_name": v})
	},
	func(t *Table, id int) (string, error) {
		if s, _ := t.get(id, "full_name"); s != "" {
			return s, nil
		}
		return t.get(id, "name")
	}}

var v3 = App{"v3", // only knows the new column
	func(t *Table, id int, v string) error { return t.set(id, map[string]string{"full_name": v}) },
	func(t *Table, id int) (string, error) { return t.get(id, "full_name") }}

// readAll reads every row through one app version.
func readAll(t *Table, a App) string {
	ids := make([]int, 0, len(t.rows))
	for id := range t.rows {
		ids = append(ids, id)
	}
	sort.Ints(ids)
	var out []string
	for _, id := range ids {
		v, err := a.read(t, id)
		if err != nil {
			return a.name + " ERROR: " + err.Error()
		}
		if v == "" {
			v = "<empty>"
		}
		out = append(out, v)
	}
	return a.name + " reads " + strings.Join(out, ", ")
}

// backfill copies name into full_name for at most batch rows that still need it.
func backfill(t *Table, batch int) int {
	n := 0
	for id := 1; id <= len(t.rows) && n < batch; id++ {
		if r := t.rows[id]; r["full_name"] == "" {
			r["full_name"] = r["name"]
			n++
		}
	}
	return n
}

func newTable() *Table {
	t := &Table{cols: map[string]bool{"id": true, "name": true}, rows: map[int]map[string]string{}}
	for i, n := range []string{"Ada", "Bo", "Cy"} {
		_ = v1.write(t, i+1, n)
	}
	return t
}

func main() {
	fmt.Println("== one-step rename while v1 is still running ==")
	t := newTable()
	t.cols["full_name"], t.cols["name"] = true, false // ALTER TABLE ... RENAME COLUMN
	for _, r := range t.rows {
		r["full_name"] = r["name"]
	}
	fmt.Println(readAll(t, v1))

	fmt.Println("== expand / migrate / contract ==")
	t = newTable()
	t.cols["full_name"] = true // migration 1: ADD COLUMN full_name text (nullable)
	_ = v1.write(t, 4, "Di")   // old pods still serve traffic
	_ = v2.write(t, 5, "Ed")   // new pods write both columns
	fmt.Println(readAll(t, v1))
	fmt.Println(readAll(t, v2))
	fmt.Println(readAll(t, v3), "(too early)")
	for b := 1; ; b++ {
		n := backfill(t, 2)
		if n == 0 {
			break
		}
		fmt.Printf("backfill batch %d: %d rows\\n", b, n)
	}
	fmt.Println(readAll(t, v3))
	t.cols["name"] = false // migration 2, after every pod runs v3: DROP COLUMN name
	_ = v3.write(t, 6, "Flo")
	fmt.Println(readAll(t, v3))
}`,
    expectedOutput: `== one-step rename while v1 is still running ==
v1 ERROR: column "name" does not exist
== expand / migrate / contract ==
v1 reads Ada, Bo, Cy, Di, Ed
v2 reads Ada, Bo, Cy, Di, Ed
v3 reads <empty>, <empty>, <empty>, <empty>, Ed (too early)
backfill batch 1: 2 rows
backfill batch 2: 2 rows
v3 reads Ada, Bo, Cy, Di, Ed
v3 reads Ada, Bo, Cy, Di, Ed, Flo`,
  },
  walkthrough: [
    { lines: [9, 35], text: "A toy table: a set of existing columns and rows. Reading or writing a column that does not exist fails, just like PostgreSQL's `column \"name\" does not exist`." },
    { lines: [37, 61], text: "Three application versions. v1 knows only `name`; v2 (the expand step) writes **both** columns and reads `full_name` with a fallback; v3 knows only `full_name`. Neighbouring versions are compatible with each other's data; v1 and v3 are not." },
    { lines: [63, 94], text: "`readAll` reads every row through one version and reports the first error. `backfill` copies `name` into `full_name` for at most `batch` rows per call: one short transaction per batch in a real system." },
    { lines: [104, 111], text: "The one-step rename. The schema changes under v1, which is still serving traffic during the deploy, and every v1 read fails." },
    { lines: [113, 120], text: "Expand: add `full_name` as a nullable column (catalog-only in PostgreSQL 11+). v1 still writes row 4 with only `name`; v2 writes row 5 with both. v1 and v2 read everything correctly. v3 would see empty names for old rows: it must not ship before the backfill." },
    { lines: [121, 128], text: "Backfill in batches of 2 until a batch finds nothing to do. It runs after the v1 pods are gone, so no new row can be written without `full_name`. Now v3 reads every row." },
    { lines: [129, 131], text: "Contract: drop `name` only once every pod runs v3. New writes work and old rows are intact." },
  ],
  failureExperiment: {
    spec: { kind: 'dblab', props: { scenario: 'row-locking' } },
    instructions: md(
      "Part 1, in the lab (simulation): the cost of a one-transaction backfill.",
      "1. Session A: `BEGIN`, then `UPDATE accounts SET balance = balance + 0` (touches every row).\n2. Session B: `UPDATE accounts SET balance = balance + 5 WHERE id = 2`. **Expect:** B is *waiting* for A's transaction.\n3. Session A: `COMMIT`. **Expect:** B resumes immediately with `UPDATE 1`.\n4. Repeat with A updating only `WHERE id = 1` inside its transaction. **Expect:** B's update of row 2 does not wait. Batches bound the set of rows (and the time) your backfill can block.",
      "Part 2, on a local PostgreSQL (real, two `psql` sessions): the lock queue.",
      "1. Session 1: `BEGIN; SELECT count(*) FROM users;` and leave the transaction open (it holds ACCESS SHARE until it ends).\n2. Session 2: `ALTER TABLE users ADD COLUMN nickname text;`. **Expect:** it hangs, waiting for ACCESS EXCLUSIVE.\n3. Session 3: `SELECT * FROM users LIMIT 1;`. **Expect:** it hangs too: it is queued **behind** the waiting ALTER. Check `SELECT pid, wait_event_type, state, query FROM pg_stat_activity;` and `pg_locks`.\n4. Cancel, then retry session 2 with `SET lock_timeout = '2s';` first. **Expect:** `ERROR: canceling statement due to lock timeout` after 2 seconds and session 3's reads flow again. Retry the ALTER when the long transaction is gone.",
    ),
  },
  production: md(
    "- **Separate migration from deploy.** Run migrations as their own pipeline step (a Kubernetes Job, a CI stage), not on application start-up where ten pods race to migrate. Use a migration tool's lock (e.g. a PostgreSQL advisory lock) so only one runner applies at a time.\n- **Lint migrations in CI.** Reject `ADD COLUMN ... DEFAULT <volatile>`, plain `CREATE INDEX` on large tables, `ADD CONSTRAINT` without `NOT VALID`, renames and drops of columns still referenced by code. Open-source linters for PostgreSQL migrations exist; a short review checklist works too.\n- **Always set `lock_timeout`** (and `statement_timeout`) for migration sessions, with automatic retry.\n- **Find blockers before migrating:** long transactions and `idle in transaction` sessions in `pg_stat_activity`. Set `idle_in_transaction_session_timeout` for application roles.\n- **Watch replicas.** A table rewrite or a fast backfill generates WAL faster than replicas replay it; throttle backfills on replica lag. On hot standbys, DDL replay can conflict with long replica queries.\n- **Clean up.** Track the contract step as a ticket; dual-write code and unused columns left behind become next year's confusion. Check for `INVALID` indexes after a failed `CREATE INDEX CONCURRENTLY`.\n- **Rehearse on a production-sized copy.** Timing a migration on 1,000 rows tells you nothing about 500 million.",
  ),
  mistakes: [
    {
      title: 'Renaming a column in one step',
      wrong: `-- migration and code change shipped together
ALTER TABLE users RENAME COLUMN name TO full_name;`,
      right: `-- 1. ALTER TABLE users ADD COLUMN full_name text;
-- 2. deploy code that writes both and reads full_name, falling back to name
-- 3. backfill full_name in batches
-- 4. deploy code that uses only full_name
-- 5. ALTER TABLE users DROP COLUMN name;`,
      explanation: "The rename commits before (or after) the new code is on every pod, so during the rolling deploy either the old or the new pods query a column that does not exist, and a rollback breaks again. Expand/contract keeps every intermediate state compatible with both versions.",
    },
    {
      title: 'Running DDL without lock_timeout',
      wrong: `ALTER TABLE orders ADD COLUMN note text;  -- "instant", so what could go wrong?`,
      right: `SET lock_timeout = '3s';
ALTER TABLE orders ADD COLUMN note text;  -- retry on lock timeout`,
      explanation: "The change itself is catalog-only, but it needs ACCESS EXCLUSIVE. If any transaction holds even ACCESS SHARE on `orders` (a slow report, an idle-in-transaction connection), the ALTER waits, and every new query on `orders` queues behind it. Without a timeout, an instant migration becomes a full outage for as long as the blocker lives.",
    },
    {
      title: 'Adding a foreign key or CHECK that scans under a blocking lock',
      wrong: `ALTER TABLE orders ADD CONSTRAINT orders_customer_fk
  FOREIGN KEY (customer_id) REFERENCES customers(id);`,
      right: `ALTER TABLE orders ADD CONSTRAINT orders_customer_fk
  FOREIGN KEY (customer_id) REFERENCES customers(id) NOT VALID;
ALTER TABLE orders VALIDATE CONSTRAINT orders_customer_fk;`,
      explanation: "Adding the constraint directly scans all of `orders` to check existing rows while blocking writes to both tables. `NOT VALID` adds it instantly (new rows are checked from then on), and `VALIDATE CONSTRAINT` checks old rows holding only SHARE UPDATE EXCLUSIVE on `orders`, which allows normal reads and writes.",
    },
    {
      title: 'Backfilling in one giant UPDATE',
      wrong: `UPDATE users SET full_name = name WHERE full_name IS NULL;  -- 200M rows, one transaction`,
      right: `-- loop in Go: one short transaction per key range
UPDATE users SET full_name = name
WHERE id >= $1 AND id < $2 AND full_name IS NULL;`,
      explanation: "One statement locks every row it updates until commit, so any application update of those rows waits; it produces one huge burst of WAL that replicas lag behind; it doubles the table with dead row versions that VACUUM cannot remove until the end; and if it fails at 90% it all rolls back. Batches are resumable and gentle.",
    },
  ],
  bestPractices: [
    "Make every migration backward compatible with the code currently running, and every code deploy compatible with the schema before and after its migration.",
    "Split breaking changes into expand, migrate and contract steps, shipped as separate deploys.",
    "Set lock_timeout and statement_timeout in migration sessions, and retry on timeout.",
    "Use CREATE INDEX CONCURRENTLY, NOT VALID plus VALIDATE CONSTRAINT, and catalog-only ADD COLUMN forms on live tables; in MySQL state ALGORITHM and LOCK explicitly.",
    "Backfill in key-range batches with short transactions, throttled on replica lag, outside the migration transaction.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: "Which PostgreSQL (11+) statement is **catalog-only** (no table rewrite) on a 100 GB table?",
      options: [
        "`ALTER TABLE t ADD COLUMN created_at timestamptz DEFAULT clock_timestamp()`",
        "`ALTER TABLE t ADD COLUMN status text NOT NULL DEFAULT 'new'`",
        "`ALTER TABLE t ALTER COLUMN amount TYPE bigint` (from `integer`)",
        "`CREATE INDEX ON t (status)`",
      ],
      answer: 1,
      explanation: "A non-volatile default is stored once in the catalog and returned for old rows, so no rewrite is needed, even with NOT NULL. `clock_timestamp()` is volatile, so every existing row needs its own value: rewrite. `integer` → `bigint` changes the storage format: rewrite. `CREATE INDEX` reads the whole table and blocks writes while it builds.",
    },
    {
      kind: 'predict',
      prompt: "A model of PostgreSQL's lock queue: a request waits if it conflicts with any holder **or any earlier waiter**. ACCESS EXCLUSIVE conflicts with everything; ACCESS SHARE only with ACCESS EXCLUSIVE. What does it print?",
      code: `package main

import "fmt"

type req struct {
	name      string
	exclusive bool // ACCESS EXCLUSIVE (ALTER TABLE) vs ACCESS SHARE (SELECT)
}

func conflicts(a, b req) bool { return a.exclusive || b.exclusive }

func main() {
	var held, waiting []req
	arrive := func(r req) {
		for _, o := range append(append([]req{}, held...), waiting...) {
			if conflicts(r, o) {
				waiting = append(waiting, r)
				fmt.Println(r.name, "waits")
				return
			}
		}
		held = append(held, r)
		fmt.Println(r.name, "runs")
	}
	arrive(req{"report SELECT", false})
	arrive(req{"ALTER TABLE", true})
	arrive(req{"api SELECT 1", false})
	arrive(req{"api SELECT 2", false})
	fmt.Println(len(held), "running,", len(waiting), "waiting")
}`,
      answer: `report SELECT runs
ALTER TABLE waits
api SELECT 1 waits
api SELECT 2 waits
1 running, 3 waiting`,
      explanation: "The ALTER waits for the long report. The API's SELECTs do not conflict with the report, but they do conflict with the **queued** ALTER, so they line up behind it. One slow query plus one instant DDL stops all traffic on the table. `lock_timeout` on the migration session makes the ALTER give up and lets the queue drain.",
    },
    {
      kind: 'mcq',
      prompt: "You are renaming `users.name` to `full_name` with expand/contract. When is it safe to run the backfill that copies `name` into `full_name` for existing rows?",
      options: [
        "Before adding the `full_name` column",
        "While some pods still run the old version that writes only `name`",
        "After every running version writes `full_name` for new and updated rows",
        "After dropping `name`",
      ],
      answer: 2,
      explanation: "If old code is still writing only `name`, rows it inserts or updates after the backfill passes them will have a missing or stale `full_name`. Backfill once all writers dual-write; then the backfill only has to fix history, and nothing can reintroduce gaps.",
    },
    {
      kind: 'findbug',
      prompt: "This PostgreSQL migration adds an index to a busy 400 GB table. Which line will block application writes for the duration of the build?",
      code: `SET lock_timeout = '3s';
SET statement_timeout = '0';
CREATE INDEX orders_status_idx ON orders (status);
ANALYZE orders;`,
      bugLines: [3],
      explanation: "Plain `CREATE INDEX` takes a SHARE lock that blocks INSERT, UPDATE and DELETE until the build finishes, which on 400 GB is a long time. Use `CREATE INDEX CONCURRENTLY` (outside a transaction block) and check for an `INVALID` index if it fails.",
    },
  ],
  exercises: [
    {
      id: 'b3-schema-migration-runner',
      title: 'A migration runner that applies each migration exactly once',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement `Migrate(s Store, migs []Migration) ([]int, error)`, the core of every migration tool. The `Store` is an injected stand-in for the `schema_migrations` table.",
        "- Apply every migration whose `Version` is not in `s.AppliedVersions()`, in **ascending** `Version` order regardless of the slice order, calling `Up()` and then `s.Record(version)`. Return the versions applied in this call.\n- Running `Migrate` again applies nothing: each migration runs **exactly once**.\n- If two migrations share a `Version`, return an error wrapping `ErrDuplicateVersion` **before running anything**.\n- If an `Up` fails, do not record it and do not run later migrations; return the versions applied so far and an error that wraps the `Up` error (`%w`). A rerun after the fix continues from there.\n- Do not reorder the caller's slice (sort a copy, e.g. with `slices.Clone`).",
      ),
      starter: `package main

import (
	"errors"
	"fmt"
	"maps"
)

// Migration is one numbered schema change, e.g. 0003_add_full_name.sql.
type Migration struct {
	Version int
	Name    string
	Up      func() error
}

// Store is the runner's view of the schema_migrations table.
// In a real database, Up and Record run in the same transaction (PostgreSQL
// supports transactional DDL), so a migration is never applied but unrecorded.
type Store interface {
	AppliedVersions() (map[int]bool, error)
	Record(version int) error
}

var ErrDuplicateVersion = errors.New("duplicate migration version")

// Migrate applies every migration that is not yet recorded in s, in ascending
// Version order, each exactly once, and returns the versions it applied.
//   - Two migrations with the same Version: return an error wrapping
//     ErrDuplicateVersion before running anything.
//   - Already-applied versions are skipped.
//   - If an Up fails: do not record it, run nothing after it, and return an
//     error that wraps the Up error, together with the versions applied so far.
//
// Do not reorder the caller's slice.
func Migrate(s Store, migs []Migration) ([]int, error) {
	// TODO: sort a copy, reject duplicates, skip applied versions,
	// run Up then Record for each pending one, stop at the first error.
	return nil, nil
}

// memStore is an in-memory schema_migrations table.
type memStore struct{ v map[int]bool }

func (m *memStore) AppliedVersions() (map[int]bool, error) { return maps.Clone(m.v), nil }
func (m *memStore) Record(v int) error                     { m.v[v] = true; return nil }

func main() {
	var log []string
	mig := func(v int, name string) Migration {
		return Migration{v, name, func() error { log = append(log, name); return nil }}
	}
	s := &memStore{v: map[int]bool{}}
	migs := []Migration{mig(2, "add_full_name"), mig(1, "create_users"), mig(3, "backfill")}
	fmt.Println(Migrate(s, migs))
	fmt.Println(Migrate(s, migs))
	fmt.Println(log)
}`,
      solution: `package main

import (
	"errors"
	"fmt"
	"maps"
	"slices"
)

// Migration is one numbered schema change, e.g. 0003_add_full_name.sql.
type Migration struct {
	Version int
	Name    string
	Up      func() error
}

// Store is the runner's view of the schema_migrations table.
// In a real database, Up and Record run in the same transaction (PostgreSQL
// supports transactional DDL), so a migration is never applied but unrecorded.
type Store interface {
	AppliedVersions() (map[int]bool, error)
	Record(version int) error
}

var ErrDuplicateVersion = errors.New("duplicate migration version")

// Migrate applies every migration that is not yet recorded in s, in ascending
// Version order, each exactly once, and returns the versions it applied.
//   - Two migrations with the same Version: return an error wrapping
//     ErrDuplicateVersion before running anything.
//   - Already-applied versions are skipped.
//   - If an Up fails: do not record it, run nothing after it, and return an
//     error that wraps the Up error, together with the versions applied so far.
//
// Do not reorder the caller's slice.
func Migrate(s Store, migs []Migration) ([]int, error) {
	sorted := slices.Clone(migs)
	slices.SortFunc(sorted, func(a, b Migration) int { return a.Version - b.Version })
	for i := 1; i < len(sorted); i++ {
		if sorted[i].Version == sorted[i-1].Version {
			return nil, fmt.Errorf("version %d: %w", sorted[i].Version, ErrDuplicateVersion)
		}
	}
	done, err := s.AppliedVersions()
	if err != nil {
		return nil, fmt.Errorf("read applied versions: %w", err)
	}
	var applied []int
	for _, m := range sorted {
		if done[m.Version] {
			continue
		}
		if err := m.Up(); err != nil {
			return applied, fmt.Errorf("migration %d %s: %w", m.Version, m.Name, err)
		}
		if err := s.Record(m.Version); err != nil {
			return applied, fmt.Errorf("record %d: %w", m.Version, err)
		}
		applied = append(applied, m.Version)
	}
	return applied, nil
}

// memStore is an in-memory schema_migrations table.
type memStore struct{ v map[int]bool }

func (m *memStore) AppliedVersions() (map[int]bool, error) { return maps.Clone(m.v), nil }
func (m *memStore) Record(v int) error                     { m.v[v] = true; return nil }

func main() {
	var log []string
	mig := func(v int, name string) Migration {
		return Migration{v, name, func() error { log = append(log, name); return nil }}
	}
	s := &memStore{v: map[int]bool{}}
	migs := []Migration{mig(2, "add_full_name"), mig(1, "create_users"), mig(3, "backfill")}
	fmt.Println(Migrate(s, migs))
	fmt.Println(Migrate(s, migs))
	fmt.Println(log)
}`,
      hints: [
        "Clone the slice with `slices.Clone`, sort it with `slices.SortFunc(sorted, func(a, b Migration) int { return a.Version - b.Version })`, then compare neighbours to detect duplicates.",
        "Read `AppliedVersions()` once, then loop over the sorted copy and `continue` for versions already present.",
        "On an `Up` error return `applied, fmt.Errorf(\"migration %d: %w\", m.Version, err)` without calling `Record`.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"errors"
	"slices"
	"testing"
)

type fakeStore struct {
	applied map[int]bool
	records []int
}

func (f *fakeStore) AppliedVersions() (map[int]bool, error) {
	out := map[int]bool{}
	for k, v := range f.applied {
		out[k] = v
	}
	return out, nil
}

func (f *fakeStore) Record(v int) error {
	f.applied[v] = true
	f.records = append(f.records, v)
	return nil
}

func newFake(done ...int) *fakeStore {
	f := &fakeStore{applied: map[int]bool{}}
	for _, v := range done {
		f.applied[v] = true
	}
	return f
}

func recorder(ran *[]int) func(v int) Migration {
	return func(v int) Migration {
		return Migration{Version: v, Name: "m", Up: func() error { *ran = append(*ran, v); return nil }}
	}
}

func TestAppliesInOrderExactlyOnce(t *testing.T) {
	var ran []int
	m := recorder(&ran)
	migs := []Migration{m(3), m(1), m(2)}
	s := newFake()
	got, err := Migrate(s, migs)
	if err != nil || !slices.Equal(got, []int{1, 2, 3}) {
		t.Fatalf("first run = %v, %v; want [1 2 3], nil", got, err)
	}
	if !slices.Equal(ran, []int{1, 2, 3}) || !slices.Equal(s.records, []int{1, 2, 3}) {
		t.Errorf("ran %v, recorded %v; want both [1 2 3] in ascending order", ran, s.records)
	}
	if migs[0].Version != 3 {
		t.Errorf("Migrate reordered the caller's slice")
	}
	got, err = Migrate(s, migs)
	if err != nil || len(got) != 0 || len(ran) != 3 {
		t.Errorf("second run applied %v (err %v), total runs %d; want nothing new", got, err, len(ran))
	}
}

func TestSkipsApplied(t *testing.T) {
	var ran []int
	m := recorder(&ran)
	s := newFake(1, 2)
	got, err := Migrate(s, []Migration{m(1), m(2), m(3), m(4)})
	if err != nil || !slices.Equal(got, []int{3, 4}) || !slices.Equal(ran, []int{3, 4}) {
		t.Errorf("got %v, ran %v, err %v; want [3 4] only", got, ran, err)
	}
}

func TestStopsOnFailure(t *testing.T) {
	var ran []int
	m := recorder(&ran)
	boom := errors.New("lock timeout")
	bad := Migration{Version: 2, Name: "bad", Up: func() error { return boom }}
	s := newFake()
	got, err := Migrate(s, []Migration{m(1), bad, m(3)})
	if !errors.Is(err, boom) {
		t.Fatalf("err = %v, want it to wrap the Up error", err)
	}
	if !slices.Equal(got, []int{1}) || !slices.Equal(ran, []int{1}) {
		t.Errorf("applied %v, ran %v; want only [1] (stop at the failure)", got, ran)
	}
	if s.applied[2] || s.applied[3] {
		t.Errorf("failed or later migrations were recorded: %v", s.applied)
	}
	// After fixing migration 2, a rerun continues where it stopped.
	fixed := m(2)
	got, err = Migrate(s, []Migration{m(1), fixed, m(3)})
	if err != nil || !slices.Equal(got, []int{2, 3}) {
		t.Errorf("rerun = %v, %v; want [2 3], nil", got, err)
	}
}

func TestDuplicateVersion(t *testing.T) {
	var ran []int
	m := recorder(&ran)
	s := newFake()
	_, err := Migrate(s, []Migration{m(1), m(2), m(2)})
	if !errors.Is(err, ErrDuplicateVersion) {
		t.Fatalf("err = %v, want ErrDuplicateVersion", err)
	}
	if len(ran) != 0 || len(s.records) != 0 {
		t.Errorf("ran %v before detecting the duplicate; validate first", ran)
	}
}` },
      expectedOutputDescription: "All four tests pass: ascending order and exactly-once, skipping applied versions, stopping and resuming after a failure, and rejecting duplicate versions up front.",
    },
  ],
  realWorld: md(
    "- **GitHub** built [gh-ost](https://github.com/github/gh-ost) for online MySQL schema changes: it creates a shadow table, copies rows in chunks, applies ongoing changes by reading the binary log (no triggers), and cuts over with a short lock. Percona's [pt-online-schema-change](https://docs.percona.com/percona-toolkit/pt-online-schema-change.html) does the same job using triggers.\n- **MySQL** documents for each `ALTER TABLE` operation whether it supports `INSTANT`, in-place rebuild and concurrent DML ([online DDL operations](https://dev.mysql.com/doc/refman/8.4/en/innodb-online-ddl-operations.html)).\n- **PostgreSQL's** `ALTER TABLE` reference lists the lock level of every subcommand and explains `NOT VALID` / `VALIDATE CONSTRAINT` ([ALTER TABLE](https://www.postgresql.org/docs/current/sql-altertable.html)); the lock conflict table is in [explicit locking](https://www.postgresql.org/docs/current/explicit-locking.html).\n- **Parallel change** (expand, migrate, contract) is described by Danilo Sato on [martinfowler.com](https://martinfowler.com/bliki/ParallelChange.html) as a general technique for backward-incompatible interface changes; database columns are its most common use.",
  ),
  goConnection: {
    lessons: ['l5-migrations', 'l5-transactions', 'l2-interfaces', 'l2-errors-wrapping', 'l3-fakes-mocks', 'l2-slices-package'],
    note: md(
      "The runner in the exercise is what tools like golang-migrate and goose do: a numbered list of migrations, a `schema_migrations` table, and \"apply what is missing, in order, once\" (`l5-migrations`). Depending on a small `Store` interface instead of `*sql.DB` lets you test the logic with a fake (`l2-interfaces`, `l3-fakes-mocks`); in production, `Up` and `Record` run inside one `*sql.Tx` so PostgreSQL commits both or neither (`l5-transactions`).",
      "A backfill is an ordinary Go loop: begin a transaction, `ExecContext` one key range, commit, persist the checkpoint, check replica lag, sleep, repeat, honouring `ctx.Done()` so a deploy can stop it cleanly.",
    ),
  },
  summary: [
    "Every schema state must work with every code version that is running, including the one you might roll back to.",
    "Breaking changes become expand, migrate (dual-write and backfill), contract, shipped as separate steps.",
    "Most ALTER TABLE forms need ACCESS EXCLUSIVE; some also rewrite or scan. Use catalog-only forms, NOT VALID plus VALIDATE, and CREATE INDEX CONCURRENTLY.",
    "A waiting DDL blocks every query queued behind it: always set lock_timeout and retry.",
    "Backfill in short, resumable key-range batches throttled on replica lag; a runner applies numbered migrations exactly once.",
  ],
  furtherReading: [
    { title: 'PostgreSQL: ALTER TABLE (lock levels, NOT VALID)', url: 'https://www.postgresql.org/docs/current/sql-altertable.html', kind: 'official' },
    { title: 'PostgreSQL: Explicit locking (table-level lock conflicts)', url: 'https://www.postgresql.org/docs/current/explicit-locking.html', kind: 'official' },
    { title: 'PostgreSQL: lock_timeout', url: 'https://www.postgresql.org/docs/current/runtime-config-client.html#GUC-LOCK-TIMEOUT', kind: 'official' },
    { title: 'PostgreSQL: CREATE INDEX CONCURRENTLY', url: 'https://www.postgresql.org/docs/current/sql-createindex.html#SQL-CREATEINDEX-CONCURRENTLY', kind: 'official' },
    { title: 'MySQL 8.4: Online DDL operations', url: 'https://dev.mysql.com/doc/refman/8.4/en/innodb-online-ddl-operations.html', kind: 'official' },
    { title: 'Martin Fowler (Danilo Sato): ParallelChange', url: 'https://martinfowler.com/bliki/ParallelChange.html', kind: 'blog' },
  ],
  thinking: {
    model: 'During a deploy, old and new code run against the same database at once, and you may roll back at any moment. So every schema state must work with every code version that might be running; a breaking change becomes a sequence of small, compatible steps.',
    questions: [
      'Will the currently deployed code still work after this migration runs?',
      'Will the new code work if the migration has not run yet, or has to be undone?',
      'What lock does this DDL take, does it rewrite or scan the table, and what queues behind it?',
      'How big is the table, and how long would a backfill hold locks or create replica lag?',
      'If this step fails halfway, can I rerun it safely?',
    ],
    approach: [
      'Split the change into expand (add, never break), migrate (dual-write and backfill), and contract (remove the old shape) steps, each in its own deploy.',
      'For each DDL statement, look up its lock level and whether it rewrites or scans; prefer catalog-only forms, `NOT VALID` then `VALIDATE`, and `CREATE INDEX CONCURRENTLY`.',
      'Set `lock_timeout` on every migration session and retry on timeout instead of waiting.',
      'Backfill in small key-range batches that commit independently, can resume, and pause when replica lag grows.',
      'Contract only after no running or rollback-target version uses the old shape.',
    ],
    rulesOfThumb: [
      'Never rename or drop in the same deploy that stops using a column.',
      'A DDL statement waiting for a lock blocks everything behind it; a short timeout plus retry beats a long wait.',
      'Large `UPDATE`s hold locks and bloat the table; thousands of small batches are kinder than one huge one.',
      'Test migrations against a copy of production-sized data, not an empty schema.',
    ],
    misconceptions: [
      { myth: 'A fast DDL statement is safe to run at peak.', reality: 'Even an instant change needs a brief exclusive lock; if a long query holds the table, the DDL waits and every new query queues behind it.' },
    ],
    models: ['reversible-decisions', 'data-outlives-code', 'blast-radius'],
  },
}
