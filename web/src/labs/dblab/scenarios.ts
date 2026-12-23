/**
 * Guided scenarios for the database lab. Pure data (no JSX) so node tests can replay them.
 * Markdown-lite in text: `code` spans only.
 */
import type { DbLabScenario } from '../../types/viz.ts'
import type { Database, DbOptions } from './engine.ts'
import { GO } from './snippets.ts'

export interface Step {
  session: string
  sql: string
  /** What to notice at this step. */
  note: string
  /** Regex the step's output must match (checked by the tests). */
  expect?: string
}
export type ScenarioKind = 'sessions' | 'btree' | 'growth' | 'replication' | 'sharding' | 'pool' | 'caching'
export interface Scenario {
  id: DbLabScenario
  title: string
  group: 'Query engine' | 'Transactions & concurrency' | 'Scaling out'
  kind: ScenarioKind
  summary: string
  db?: DbOptions
  setup?: string
  seed?: (db: Database) => void
  sessions?: string[]
  steps?: Step[]
  /** Table whose row versions the heap view shows. */
  heap?: string
  observe: string[]
  explain: string[]
  assumptions: string[]
  go: { title: string; code: string }
  docs: { label: string; url: string }[]
}

const PG = 'https://www.postgresql.org/docs/current/'

const ACCOUNTS = "CREATE TABLE accounts (id int PRIMARY KEY, owner text, balance int);\nINSERT INTO accounts VALUES (1, 'ann', 500), (2, 'bob', 300);"

const CITIES = ['Lisbon', 'Oslo', 'Lima', 'Pune', 'Accra', 'Quito', 'Hanoi', 'Perth']
function seedShop(db: Database) {
  db.run('setup', 'CREATE TABLE users (id int PRIMARY KEY, name text, city text, age int); CREATE TABLE orders (id int PRIMARY KEY, user_id int, amount int)')
  db.bulkLoad(
    'users',
    Array.from({ length: 2000 }, (_, i) => [i + 1, `user${i + 1}`, CITIES[(i * 5) % 8], 18 + ((i * 37) % 50)]),
  )
  db.bulkLoad(
    'orders',
    Array.from({ length: 3000 }, (_, i) => [i + 1, 1 + ((i * 7919) % 2000), 5 + ((i * 131) % 200)]),
  )
}

export const SCENARIOS: Scenario[] = [
  {
    id: 'sql-execution',
    title: 'SQL execution & query plans',
    group: 'Query engine',
    kind: 'sessions',
    summary: 'How the planner turns SQL into a plan tree, and why it picks a sequential scan or an index.',
    seed: seedShop,
    sessions: ['A'],
    steps: [
      { session: 'A', sql: 'SELECT * FROM users WHERE id = 42', note: 'A point lookup by primary key. The answer is one row — but how did the engine find it?' },
      { session: 'A', sql: 'EXPLAIN ANALYZE SELECT * FROM users WHERE id = 42', note: 'The plan: an Index Scan on `users_pkey` (created automatically for the PRIMARY KEY). A few index pages + one heap page instead of all 200 table pages.', expect: 'Index Scan using users_pkey' },
      { session: 'A', sql: "EXPLAIN ANALYZE SELECT * FROM users WHERE city = 'Lisbon' AND age = 30", note: 'No index on city/age: the only option is a Seq Scan that reads every page and filters. Note “Rows Removed by Filter”.', expect: 'Seq Scan on users' },
      { session: 'A', sql: 'CREATE INDEX users_city ON users (city)', note: 'Add an index on city alone.' },
      { session: 'A', sql: "EXPLAIN ANALYZE SELECT * FROM users WHERE city = 'Lisbon' AND age = 30", note: 'Still a Seq Scan! One city in eight is ~250 rows; fetching each through the index is a random page read (cost 4 each), more than reading all 200 pages in order. Indexes only help selective predicates.', expect: 'Seq Scan on users' },
      { session: 'A', sql: 'CREATE INDEX users_city_age ON users (city, age)', note: 'A compound index: sorted by city, then by age within each city.' },
      { session: 'A', sql: "EXPLAIN ANALYZE SELECT * FROM users WHERE city = 'Lisbon' AND age = 30", note: 'Now both columns narrow the search inside the B-tree: a handful of rows, an Index Scan wins.', expect: 'Index Scan using users_city_age' },
      { session: 'A', sql: 'EXPLAIN ANALYZE SELECT * FROM users WHERE age = 30', note: 'The compound index is sorted by city first, so a predicate on age alone cannot use it (leftmost-prefix rule): back to a Seq Scan.', expect: 'Seq Scan' },
      { session: 'A', sql: "EXPLAIN ANALYZE SELECT age FROM users WHERE city = 'Oslo' AND age < 25", note: 'Every column the query needs is in the index → Index Only Scan. Heap Fetches is 0 because all pages are marked all-visible (the visibility map).', expect: 'Index Only Scan' },
      { session: 'A', sql: 'EXPLAIN ANALYZE SELECT name FROM users ORDER BY id LIMIT 5', note: 'The B-tree is already sorted by id: walk the first leaf and stop after 5 rows. No Sort node.', expect: 'Limit' },
      { session: 'A', sql: 'EXPLAIN ANALYZE SELECT name FROM users ORDER BY age DESC LIMIT 5', note: 'No index starts with age, so the engine must read everything and Sort it before LIMIT can stop.', expect: 'Sort' },
      { session: 'A', sql: 'EXPLAIN ANALYZE SELECT o.id, u.name, o.amount FROM orders o JOIN users u ON o.user_id = u.id WHERE o.id < 6', note: 'A join: for each of the 5 orders (outer), look up its user through `users_pkey` (inner Index Scan, loops=5). That is an index nested loop.', expect: 'Nested Loop' },
      { session: 'A', sql: 'EXPLAIN ANALYZE SELECT u.name, o.amount FROM users u JOIN orders o ON o.user_id = u.id WHERE u.id = 7', note: 'Here the outer side is one user; orders has no index on user_id, so the inner side is a Seq Scan over orders.', expect: 'Nested Loop' },
      { session: 'A', sql: 'CREATE INDEX orders_user ON orders (user_id)', note: 'Index the foreign key column (PostgreSQL does not do this automatically).' },
      { session: 'A', sql: 'EXPLAIN ANALYZE SELECT u.name, o.amount FROM users u JOIN orders o ON o.user_id = u.id WHERE u.id = 7', note: 'Now the inner side is an Index Scan on orders_user: pages read drop from hundreds to a handful.', expect: 'orders_user' },
    ],
    observe: [
      'Estimated rows (from statistics) vs actual rows (from running it): estimates assume uniform data.',
      'pages≈ is the toy cost model’s estimate; actual pages is what the executor really touched.',
      'Creating an index does not guarantee it is used: the planner compares costs.',
    ],
    explain: [
      'A SQL statement is parsed, planned and executed. The planner enumerates access paths (Seq Scan, Index Scan, Index Only Scan) and join strategies, estimates the cost of each from table statistics, and picks the cheapest.',
      'A Seq Scan reads every page sequentially. An Index Scan descends the B-tree (a few pages), then fetches matching rows from the heap — each fetch may be a random read. With few matching rows the index wins; with many, the sequential scan wins.',
      'Plans are trees: Limit over Sort over Seq Scan means “scan, sort all of it, then keep the first N”. Nested Loop runs its inner child once per outer row (loops=N).',
    ],
    assumptions: [
      'Toy cost model: cost = sequential pages × 1 + random pages × 4 (mirrors PostgreSQL’s seq_page_cost/random_page_cost defaults, but ignores CPU costs, caching and effective_cache_size).',
      '10 rows per heap page; B-tree order 32 (≤ 31 keys per node). Real 8 KB pages hold far more.',
      'Statistics are exact counts of distinct values, min and max (PostgreSQL samples with ANALYZE and also keeps most-common values and histograms).',
      'Only nested-loop joins are implemented; PostgreSQL would often choose a Hash Join or Merge Join for large inputs.',
    ],
    go: GO.sqlExecution,
    docs: [
      { label: 'Using EXPLAIN', url: PG + 'using-explain.html' },
      { label: 'Indexes', url: PG + 'indexes.html' },
      { label: 'Index-only scans', url: PG + 'indexes-index-only-scans.html' },
    ],
  },
  {
    id: 'index-btree',
    title: 'B-tree indexes',
    group: 'Query engine',
    kind: 'btree',
    summary: 'A real B+tree: search paths, inserts with node splits, deletes, and range scans along the leaves.',
    observe: [
      'Search reads one node per level: the cost is the tree height, not the number of keys.',
      'Inserting into a full node splits it and pushes a separator up; when the root splits, the tree grows one level.',
      'A range scan descends once, then follows right-links between leaves.',
    ],
    explain: [
      'A B-tree keeps keys sorted in fixed-size nodes (pages). Internal nodes hold separator keys that route a search; leaves hold the keys and (in a database) pointers to heap rows (ctids).',
      'Because each node has many children (high fan-out), height grows with log(n): a few levels cover millions of rows.',
      'Splits keep every leaf at the same depth, so every lookup costs the same number of node reads.',
    ],
    assumptions: [
      'Order = maximum children per internal node (max keys per node = order − 1). Real PostgreSQL pages hold hundreds of keys.',
      'Deletes use textbook borrow/merge. PostgreSQL’s nbtree never merges half-empty pages; VACUUM only removes pages that become completely empty.',
      'Keys are unique integers. PostgreSQL also deduplicates equal keys and uses Lehman–Yao right-links for concurrency.',
    ],
    go: GO.indexBtree,
    docs: [
      { label: 'B-Tree indexes', url: PG + 'btree.html' },
      { label: 'Index types', url: PG + 'indexes-types.html' },
    ],
  },
  {
    id: 'transactions-acid',
    title: 'Transactions & ACID',
    group: 'Transactions & concurrency',
    kind: 'sessions',
    summary: 'A money transfer: atomic commit, rollback, isolation from other sessions, and aborted transaction blocks.',
    setup: ACCOUNTS,
    sessions: ['A', 'B'],
    heap: 'accounts',
    steps: [
      { session: 'A', sql: 'BEGIN', note: 'Session A starts a transaction to move 100 from ann to bob.' },
      { session: 'A', sql: 'UPDATE accounts SET balance = balance - 100 WHERE id = 1', note: 'The debit is done inside A’s transaction. Look at the heap: a new row version exists, created by A’s xid (in progress).' },
      { session: 'B', sql: 'SELECT id, owner, balance FROM accounts ORDER BY id', note: 'Isolation: B does not see A’s uncommitted change — no dirty reads.', expect: '500' },
      { session: 'A', sql: 'UPDATE accounts SET balance = balance + 100 WHERE id = 2', note: 'The credit.' },
      { session: 'A', sql: 'COMMIT', note: 'Atomicity: both updates become visible at the same instant, when A’s xid is marked committed.' },
      { session: 'B', sql: 'SELECT id, owner, balance FROM accounts ORDER BY id', note: 'B now sees 400 / 400. The total (consistency) is unchanged.', expect: '400' },
      { session: 'A', sql: 'BEGIN', note: 'A second transfer that goes wrong.' },
      { session: 'A', sql: 'UPDATE accounts SET balance = balance - 1000 WHERE id = 1', note: 'This would overdraw ann. (A CHECK (balance >= 0) constraint would reject it; this engine has no CHECK constraints, so the application checks.)' },
      { session: 'A', sql: 'SELECT balance FROM accounts WHERE id = 1', note: 'A sees its own change: −600. The application decides to abort.', expect: '-600' },
      { session: 'A', sql: 'ROLLBACK', note: 'Rollback marks the xid aborted. Its row versions are simply never visible to anyone — nothing has to be undone in place.' },
      { session: 'B', sql: 'SELECT id, owner, balance FROM accounts ORDER BY id', note: 'Nothing changed.', expect: '400' },
      { session: 'A', sql: 'BEGIN', note: 'Errors inside a transaction block.' },
      { session: 'A', sql: "INSERT INTO accounts VALUES (2, 'eve', 0)", note: 'Duplicate primary key → error.', expect: 'duplicate key value violates unique constraint' },
      { session: 'A', sql: 'SELECT * FROM accounts', note: 'After any error, PostgreSQL refuses further statements in that transaction block.', expect: 'current transaction is aborted' },
      { session: 'A', sql: 'COMMIT', note: 'COMMIT of a failed transaction actually rolls back (note the tag).', expect: 'ROLLBACK' },
    ],
    observe: [
      'Uncommitted row versions are in the heap, but no other session can see them.',
      'COMMIT and ROLLBACK just flip the transaction’s status (commit log); visibility follows from that.',
      'An error poisons the whole transaction block until ROLLBACK.',
    ],
    explain: [
      'Atomicity: all of a transaction’s changes become visible together or never. PostgreSQL achieves this with MVCC: changes are written as new row versions tagged with the transaction id; one status bit decides whether all of them count.',
      'Consistency: constraints (PRIMARY KEY, UNIQUE, CHECK, foreign keys) are enforced so a transaction cannot leave invalid data.',
      'Isolation: concurrent transactions do not see each other’s uncommitted work (see the isolation scenario for the details).',
      'Durability: on COMMIT, PostgreSQL flushes the write-ahead log (WAL) to disk before acknowledging, so a crash cannot lose a committed transaction. Not simulated here.',
    ],
    assumptions: [
      'DDL (CREATE TABLE/INDEX) applies immediately and is not rolled back; in PostgreSQL DDL is transactional.',
      'Durability/WAL flushing and crash recovery are not simulated in this scenario (see Replication for WAL shipping).',
    ],
    go: GO.transactions,
    docs: [
      { label: 'Transactions tutorial', url: PG + 'tutorial-transactions.html' },
      { label: 'MVCC introduction', url: PG + 'mvcc-intro.html' },
    ],
  },
  {
    id: 'isolation-levels',
    title: 'Isolation levels & anomalies',
    group: 'Transactions & concurrency',
    kind: 'sessions',
    summary: 'Dirty reads (never), non-repeatable reads and phantoms (READ COMMITTED), concurrent-update errors (REPEATABLE READ), write skew (SERIALIZABLE).',
    setup: ACCOUNTS + "\nCREATE TABLE doctors (name text PRIMARY KEY, on_call bool);\nINSERT INTO doctors VALUES ('alice', true), ('bob', true);",
    sessions: ['A', 'B'],
    heap: 'accounts',
    steps: [
      { session: 'B', sql: 'BEGIN', note: '1 · Dirty read. B changes a row but does not commit.' },
      { session: 'B', sql: 'UPDATE accounts SET balance = 0 WHERE id = 2', note: 'bob’s balance is 0 inside B only.' },
      { session: 'A', sql: 'BEGIN ISOLATION LEVEL READ UNCOMMITTED', note: 'Even the weakest level…' },
      { session: 'A', sql: 'SELECT balance FROM accounts WHERE id = 2', note: '…does not show uncommitted data: PostgreSQL treats READ UNCOMMITTED as READ COMMITTED.', expect: '300' },
      { session: 'B', sql: 'ROLLBACK', note: 'B’s change never existed for anyone.' },
      { session: 'A', sql: 'COMMIT', note: '' },
      { session: 'A', sql: 'BEGIN ISOLATION LEVEL READ COMMITTED', note: '2 · READ COMMITTED (the default): every statement takes a new snapshot.' },
      { session: 'A', sql: 'SELECT balance FROM accounts WHERE id = 1', note: 'A reads 500.', expect: '500' },
      { session: 'B', sql: 'UPDATE accounts SET balance = 600 WHERE id = 1', note: 'B updates and commits (autocommit).' },
      { session: 'A', sql: 'SELECT balance FROM accounts WHERE id = 1', note: 'Non-repeatable read: same query, same transaction, different answer (600).', expect: '600' },
      { session: 'A', sql: 'SELECT COUNT(*) FROM accounts WHERE balance >= 300', note: 'Two matching rows.', expect: ' 2' },
      { session: 'B', sql: "INSERT INTO accounts VALUES (3, 'cy', 700)", note: 'B inserts a new matching row and commits.' },
      { session: 'A', sql: 'SELECT COUNT(*) FROM accounts WHERE balance >= 300', note: 'Phantom: a row appeared inside A’s transaction.', expect: ' 3' },
      { session: 'A', sql: 'COMMIT', note: '' },
      { session: 'A', sql: 'BEGIN ISOLATION LEVEL REPEATABLE READ', note: '3 · REPEATABLE READ: one snapshot, taken at the first query, for the whole transaction.' },
      { session: 'A', sql: 'SELECT balance FROM accounts WHERE id = 1', note: 'A reads 600; the snapshot is now fixed.', expect: '600' },
      { session: 'B', sql: 'UPDATE accounts SET balance = 900 WHERE id = 1', note: 'B commits a change.' },
      { session: 'B', sql: "INSERT INTO accounts VALUES (4, 'dee', 800)", note: 'And a new row.' },
      { session: 'A', sql: 'SELECT balance FROM accounts WHERE id = 1', note: 'Still 600: no non-repeatable read.', expect: '600' },
      { session: 'A', sql: 'SELECT COUNT(*) FROM accounts WHERE balance >= 300', note: 'Still 3: PostgreSQL’s REPEATABLE READ also prevents phantoms (stronger than the SQL standard requires).', expect: ' 3' },
      { session: 'A', sql: 'UPDATE accounts SET balance = balance + 1 WHERE id = 1', note: 'But A cannot update a row that changed after its snapshot: it would overwrite a change it never saw.', expect: 'could not serialize access due to concurrent update' },
      { session: 'A', sql: 'ROLLBACK', note: 'The application must retry the whole transaction (SQLSTATE 40001).' },
      { session: 'A', sql: 'BEGIN ISOLATION LEVEL SERIALIZABLE', note: '4 · Write skew. Rule: at least one doctor must stay on call. Both try to go off call.' },
      { session: 'B', sql: 'BEGIN ISOLATION LEVEL SERIALIZABLE', note: '' },
      { session: 'A', sql: 'SELECT COUNT(*) FROM doctors WHERE on_call = true', note: 'A sees 2 on call, so alice may leave.', expect: ' 2' },
      { session: 'B', sql: 'SELECT COUNT(*) FROM doctors WHERE on_call = true', note: 'B also sees 2, so bob may leave.', expect: ' 2' },
      { session: 'A', sql: "UPDATE doctors SET on_call = false WHERE name = 'alice'", note: 'Different rows: no lock conflict.' },
      { session: 'B', sql: "UPDATE doctors SET on_call = false WHERE name = 'bob'", note: 'No lock conflict either.' },
      { session: 'A', sql: 'COMMIT', note: 'A commits first.' },
      { session: 'B', sql: 'COMMIT', note: 'SERIALIZABLE detects the read/write dependency cycle and aborts B. Under REPEATABLE READ both would commit and nobody would be on call.', expect: 'could not serialize access due to read/write dependencies' },
    ],
    observe: [
      'The session header shows each transaction’s level and whether it holds a fixed snapshot.',
      'In the heap view, “visible to A/B” changes as snapshots are taken.',
      'Every anomaly that a level prevents shows up as either an unchanged answer or an error you must retry.',
    ],
    explain: [
      'READ COMMITTED takes a new snapshot for every statement, so a transaction can see other transactions’ commits between its statements (non-repeatable reads, phantoms).',
      'REPEATABLE READ takes one snapshot at the first statement. Reads are stable; but if it tries to UPDATE/DELETE/lock a row changed by a transaction that committed after its snapshot, it fails with SQLSTATE 40001 instead of silently overwriting (preventing lost updates).',
      'SERIALIZABLE adds Serializable Snapshot Isolation (SSI): it tracks read/write dependencies between concurrent transactions and aborts one when they could form a cycle, preventing write skew. Applications must retry on 40001.',
    ],
    assumptions: [
      'SSI is approximated: Seq Scan reads take a table-level “predicate lock”, index scans record the key range on the index’s first column; a transaction is aborted at COMMIT if it has an incoming and an outgoing read/write dependency and the outgoing one already committed. PostgreSQL tracks this more precisely (page/tuple SIREAD locks, read-only optimizations, earlier detection).',
      'SET TRANSACTION must come before the first query, as in PostgreSQL.',
    ],
    go: GO.isolation,
    docs: [
      { label: 'Transaction isolation', url: PG + 'transaction-iso.html' },
      { label: 'Error codes (40001, 40P01)', url: PG + 'errcodes-appendix.html' },
    ],
  },
  {
    id: 'mvcc',
    title: 'MVCC: row versions, snapshots, VACUUM',
    group: 'Transactions & concurrency',
    kind: 'sessions',
    summary: 'Every UPDATE writes a new row version (xmin/xmax). Snapshots decide which version you see; VACUUM removes versions nobody can see.',
    setup: ACCOUNTS,
    sessions: ['A', 'B'],
    heap: 'accounts',
    steps: [
      { session: 'A', sql: 'SELECT ctid, xmin, xmax, * FROM accounts', note: 'System columns: ctid = (page, slot) location, xmin = the transaction that created this version, xmax = the one that deleted/locked it (0 = none).' },
      { session: 'A', sql: 'BEGIN', note: '' },
      { session: 'A', sql: 'UPDATE accounts SET balance = 450 WHERE id = 1', note: 'UPDATE never overwrites: the old version gets xmax = A’s xid, and a new version with xmin = A’s xid is appended (see the heap view: two versions of id 1).' },
      { session: 'A', sql: 'SELECT ctid, xmin, xmax, balance FROM accounts WHERE id = 1', note: 'A sees its own new version.', expect: '450' },
      { session: 'B', sql: 'SELECT ctid, xmin, xmax, balance FROM accounts WHERE id = 1', note: 'B sees the OLD version: its xmax is set, but that xid is still in progress, so the delete does not count yet. Readers never wait for writers.', expect: '500' },
      { session: 'A', sql: 'COMMIT', note: 'A commits.' },
      { session: 'B', sql: 'SELECT ctid, xmin, xmax, balance FROM accounts WHERE id = 1', note: 'B’s next statement takes a new snapshot and sees the new version. The old version is now dead.', expect: '450' },
      { session: 'B', sql: 'BEGIN ISOLATION LEVEL REPEATABLE READ', note: 'B opens a long-running snapshot…' },
      { session: 'B', sql: 'SELECT balance FROM accounts WHERE id = 1', note: '…taken now (450).', expect: '450' },
      { session: 'A', sql: 'UPDATE accounts SET balance = 400 WHERE id = 1', note: 'A updates again (autocommit): a third version.' },
      { session: 'A', sql: 'VACUUM accounts', note: 'VACUUM removes the first version (dead to everyone) but must keep the second: B’s snapshot can still see it.', expect: 'removed 1 dead row versions; 1 dead but not yet removable' },
      { session: 'B', sql: 'SELECT balance FROM accounts WHERE id = 1', note: 'B still reads 450 from the version VACUUM kept.', expect: '450' },
      { session: 'B', sql: 'COMMIT', note: 'B’s snapshot is released.' },
      { session: 'A', sql: 'VACUUM accounts', note: 'Now the old version is removable too. Its slot is free for reuse; the table file does not shrink (that needs VACUUM FULL).', expect: 'removed 1 dead' },
      { session: 'A', sql: 'DELETE FROM accounts WHERE id = 2', note: 'DELETE only sets xmax. The row is dead after commit but still occupies space until VACUUM.' },
      { session: 'A', sql: 'VACUUM accounts', note: 'Reclaimed.', expect: 'removed 1 dead' },
    ],
    observe: [
      'Heap view: each row version with its xmin/xmax and their status (✓ committed, … in progress, ✕ aborted), and whether each session can see it.',
      'Long-running snapshots (B’s REPEATABLE READ transaction) hold back VACUUM — in production, “idle in transaction” sessions cause table bloat.',
    ],
    explain: [
      'PostgreSQL stores every version of a row in the table (the heap). A version is visible to a snapshot if its creating transaction (xmin) committed before the snapshot and its deleting transaction (xmax) did not.',
      'A snapshot is {xmin, xmax, list of in-progress xids}: “everything that committed before this moment”. Readers use it to pick versions without taking locks, so readers and writers do not block each other.',
      'Old versions pile up as dead tuples. VACUUM removes those that no running transaction can see (older than the oldest snapshot’s xmin) and marks pages all-visible so index-only scans can skip the heap.',
    ],
    assumptions: [
      'No HOT (heap-only tuple) updates: every new version gets new index entries. PostgreSQL skips index updates when no indexed column changed and the page has room.',
      'Transaction ids start at 731 for readability; no wraparound or freezing (bulk-loaded rows are shown as frozen).',
      'The visibility rules here follow the documented MVCC behavior; hint bits, command ids within a transaction and subtransactions are not modeled.',
    ],
    go: GO.mvcc,
    docs: [
      { label: 'Concurrency control (MVCC)', url: PG + 'mvcc.html' },
      { label: 'System columns', url: PG + 'ddl-system-columns.html' },
      { label: 'Routine vacuuming', url: PG + 'routine-vacuuming.html' },
    ],
  },
  {
    id: 'row-locking',
    title: 'Row locking & lost updates',
    group: 'Transactions & concurrency',
    kind: 'sessions',
    summary: 'Two read-modify-write transactions lose an update; SELECT … FOR UPDATE and atomic UPDATEs fix it.',
    setup: ACCOUNTS,
    sessions: ['A', 'B'],
    heap: 'accounts',
    steps: [
      { session: 'A', sql: 'BEGIN', note: '1 · The bug: read, compute in the app, write back.' },
      { session: 'B', sql: 'BEGIN', note: '' },
      { session: 'A', sql: 'SELECT balance FROM accounts WHERE id = 1', note: 'A’s app reads 500 and plans to add 100.', expect: '500' },
      { session: 'B', sql: 'SELECT balance FROM accounts WHERE id = 1', note: 'B’s app also reads 500 and plans to add 50.', expect: '500' },
      { session: 'A', sql: 'UPDATE accounts SET balance = 600 WHERE id = 1', note: 'A writes 500 + 100. A now holds the row lock (xmax = A’s xid).' },
      { session: 'B', sql: 'UPDATE accounts SET balance = 550 WHERE id = 1', note: 'B must wait for A’s row lock (see the waits-for graph).', expect: 'waiting' },
      { session: 'A', sql: 'COMMIT', note: 'A commits; B’s UPDATE resumes and overwrites with 550 (computed from a stale read).', expect: 'UPDATE 1' },
      { session: 'B', sql: 'COMMIT', note: '' },
      { session: 'A', sql: 'SELECT balance FROM accounts WHERE id = 1', note: 'Lost update: 550, not 650. A’s +100 vanished, with no error.', expect: '550' },
      { session: 'A', sql: 'BEGIN', note: '2 · Fix: lock the row when you read it.' },
      { session: 'A', sql: 'SELECT balance FROM accounts WHERE id = 1 FOR UPDATE', note: 'FOR UPDATE marks the row locked by A (xmax = A’s xid, lock only).', expect: '550' },
      { session: 'B', sql: 'BEGIN', note: '' },
      { session: 'B', sql: 'SELECT balance FROM accounts WHERE id = 1 FOR UPDATE', note: 'B’s locking read waits — it cannot read a value A is about to change.', expect: 'waiting' },
      { session: 'A', sql: 'UPDATE accounts SET balance = 650 WHERE id = 1', note: 'A writes 550 + 100.' },
      { session: 'A', sql: 'COMMIT', note: 'B’s SELECT … FOR UPDATE resumes and returns the NEW value 650 (READ COMMITTED re-reads the latest version).', expect: '650' },
      { session: 'B', sql: 'UPDATE accounts SET balance = 700 WHERE id = 1', note: 'B writes 650 + 50.' },
      { session: 'B', sql: 'COMMIT', note: '' },
      { session: 'A', sql: 'SELECT balance FROM accounts WHERE id = 1', note: 'Both increments applied: 700.', expect: '700' },
      { session: 'A', sql: 'BEGIN', note: '3 · Simpler fix: let the database do the arithmetic.' },
      { session: 'A', sql: 'UPDATE accounts SET balance = balance + 10 WHERE id = 1', note: '' },
      { session: 'B', sql: 'UPDATE accounts SET balance = balance + 20 WHERE id = 1', note: 'B waits for A’s lock…', expect: 'waiting' },
      { session: 'A', sql: 'COMMIT', note: '…then re-evaluates balance + 20 on A’s committed version (PostgreSQL’s EvalPlanQual re-check).', expect: 'UPDATE 1' },
      { session: 'A', sql: 'SELECT balance FROM accounts WHERE id = 1', note: '730: nothing lost.', expect: '730' },
    ],
    observe: [
      'A waiting session shows “waiting for ShareLock on transaction N” — in PostgreSQL row-lock waits are waits on the holder’s transaction id.',
      'Plain SELECTs never wait for row locks; only writers and locking reads (FOR UPDATE) do.',
    ],
    explain: [
      'UPDATE, DELETE and SELECT … FOR UPDATE lock the rows they touch until the transaction ends. A second writer of the same row waits.',
      'Under READ COMMITTED, when the waiter resumes, PostgreSQL re-reads the newest committed version of the row and re-checks the WHERE clause before applying its change. That is why `balance = balance + 20` is safe but `balance = 550` (computed from an earlier read) loses an update.',
      'Fixes: atomic UPDATE expressions, SELECT … FOR UPDATE before read-modify-write, REPEATABLE READ with retry, or optimistic concurrency (a version column checked in the WHERE clause).',
    ],
    assumptions: [
      'Only FOR UPDATE is modeled (not FOR SHARE / FOR NO KEY UPDATE / SKIP LOCKED / NOWAIT).',
      'A statement checks all its target rows before locking any of them; PostgreSQL locks row by row and can hold some locks while waiting for another.',
      'Lock waits are resolved in FIFO order when the holder’s transaction ends.',
    ],
    go: GO.rowLocking,
    docs: [
      { label: 'Explicit locking (row-level locks)', url: PG + 'explicit-locking.html' },
      { label: 'SELECT … FOR UPDATE', url: PG + 'sql-select.html' },
    ],
  },
  {
    id: 'deadlock',
    title: 'Deadlocks',
    group: 'Transactions & concurrency',
    kind: 'sessions',
    summary: 'Two (then three) transactions each wait for the other’s row lock. The engine detects the cycle and aborts one.',
    setup: ACCOUNTS + "\nINSERT INTO accounts VALUES (3, 'cy', 100);",
    sessions: ['A', 'B', 'C'],
    heap: 'accounts',
    steps: [
      { session: 'A', sql: 'BEGIN', note: 'A transfers ann → bob, B transfers bob → ann, at the same time.' },
      { session: 'B', sql: 'BEGIN', note: '' },
      { session: 'A', sql: 'UPDATE accounts SET balance = balance - 10 WHERE id = 1', note: 'A locks row 1.' },
      { session: 'B', sql: 'UPDATE accounts SET balance = balance - 10 WHERE id = 2', note: 'B locks row 2.' },
      { session: 'A', sql: 'UPDATE accounts SET balance = balance + 10 WHERE id = 2', note: 'A needs row 2 → waits for B. Waits-for graph: A → B.', expect: 'waiting' },
      { session: 'B', sql: 'UPDATE accounts SET balance = balance + 10 WHERE id = 1', note: 'B needs row 1 → would wait for A: a cycle A → B → A. Nobody could ever proceed, so PostgreSQL aborts one transaction (here B, which closed the cycle).', expect: 'deadlock detected' },
      { session: 'B', sql: 'ROLLBACK', note: 'B’s locks were released by the error; A already resumed. B’s application should retry.' },
      { session: 'A', sql: 'COMMIT', note: '' },
      { session: 'A', sql: 'BEGIN', note: 'Prevention: always lock rows in the same order (e.g. by id).' },
      { session: 'A', sql: 'SELECT id FROM accounts WHERE id BETWEEN 1 AND 2 ORDER BY id FOR UPDATE', note: 'A locks rows 1 and 2 in id order.' },
      { session: 'B', sql: 'BEGIN', note: '' },
      { session: 'B', sql: 'SELECT id FROM accounts WHERE id BETWEEN 1 AND 2 ORDER BY id FOR UPDATE', note: 'B asks in the same order and simply waits — a queue, not a cycle.', expect: 'waiting' },
      { session: 'A', sql: 'UPDATE accounts SET balance = balance - 10 WHERE id = 1', note: '' },
      { session: 'A', sql: 'UPDATE accounts SET balance = balance + 10 WHERE id = 2', note: '' },
      { session: 'A', sql: 'COMMIT', note: 'B gets both locks.', expect: '\\(2 rows\\)' },
      { session: 'B', sql: 'ROLLBACK', note: '' },
      { session: 'A', sql: 'BEGIN', note: 'A three-way cycle: A holds 1, B holds 2, C holds 3.' },
      { session: 'B', sql: 'BEGIN', note: '' },
      { session: 'C', sql: 'BEGIN', note: '' },
      { session: 'A', sql: 'UPDATE accounts SET balance = 0 WHERE id = 1', note: '' },
      { session: 'B', sql: 'UPDATE accounts SET balance = 0 WHERE id = 2', note: '' },
      { session: 'C', sql: 'UPDATE accounts SET balance = 0 WHERE id = 3', note: '' },
      { session: 'A', sql: 'UPDATE accounts SET balance = 1 WHERE id = 2', note: 'A → B', expect: 'waiting' },
      { session: 'B', sql: 'UPDATE accounts SET balance = 1 WHERE id = 3', note: 'B → C', expect: 'waiting' },
      { session: 'C', sql: 'UPDATE accounts SET balance = 1 WHERE id = 1', note: 'C → A closes the cycle A → B → C → A. The DETAIL lists every edge.', expect: 'deadlock detected' },
      { session: 'C', sql: 'ROLLBACK', note: 'B proceeds; A still waits for B.' },
      { session: 'B', sql: 'COMMIT', note: 'Then A proceeds.' },
      { session: 'A', sql: 'COMMIT', note: '' },
    ],
    observe: [
      'The waits-for graph (session → session it waits on) turns red with a ✕ when it contains a cycle.',
      'The error’s DETAIL lists every process and the transaction it waits for, like PostgreSQL.',
    ],
    explain: [
      'A deadlock is a cycle in the waits-for graph. PostgreSQL does not prevent them; a waiting backend runs the deadlock detector after deadlock_timeout (1 s by default) and, if it finds a cycle, cancels its own transaction with SQLSTATE 40P01.',
      'Applications should (1) acquire locks in a consistent order and keep transactions short, and (2) retry transactions that fail with 40P01 (or 40001).',
    ],
    assumptions: [
      'Detection runs immediately when a wait begins (no deadlock_timeout delay), and the session that closes the cycle is the victim. In PostgreSQL the victim is whichever waiter’s detector runs first.',
      'Only row-lock waits are modeled (no table-level lock modes).',
    ],
    go: GO.deadlock,
    docs: [
      { label: 'Deadlocks', url: PG + 'explicit-locking.html#LOCKING-DEADLOCKS' },
      { label: 'deadlock_timeout', url: PG + 'runtime-config-locks.html' },
    ],
  },
  {
    id: 'data-growth',
    title: 'Data growth: seq scan vs index',
    group: 'Query engine',
    kind: 'growth',
    summary: 'Grow a table from 1k to 1M rows: sequential scans grow linearly, B-tree lookups grow with tree height (log n); every index makes writes more expensive.',
    observe: [
      'Seq scan pages grow 10× each time the table grows 10×; index lookup pages grow by about one page each time the tree gains a level.',
      'Each extra index adds at least one page write per INSERT (write amplification).',
    ],
    explain: [
      'Without an index, a query must read the whole table: cost proportional to n. A B-tree lookup reads one node per level, and the number of levels grows like log_fanout(n): with hundreds of keys per page, three or four levels cover millions of rows.',
      'Indexes are not free: every INSERT (and every UPDATE that creates a new version without HOT) writes into every index, and indexes take space. Index what your queries filter, join and sort on.',
    ],
    assumptions: [
      'Up to 20 000 rows the engine actually builds the table and B-trees and runs EXPLAIN ANALYZE. Above that, page counts are computed analytically with the same page size and fan-out (marked “analytic”).',
      'Toy sizes: 10 rows per heap page, B-tree order 64. PostgreSQL 8 KB pages hold ~100+ rows and ~300+ index keys, so real trees are shallower.',
      'Pages read is not time: caching, sequential prefetching and CPU costs matter in reality.',
    ],
    go: GO.growth,
    docs: [
      { label: 'Indexes', url: PG + 'indexes.html' },
      { label: 'Using EXPLAIN', url: PG + 'using-explain.html' },
    ],
  },
  {
    id: 'replication',
    title: 'Replication: WAL streaming, lag, failover',
    group: 'Scaling out',
    kind: 'replication',
    summary: 'A primary streams WAL to replicas. Async vs synchronous commit, replica lag, read-after-write anomalies, and what a failover loses.',
    observe: [
      'Async: commits return immediately; replicas apply later. Reading your own write from a replica can return old data.',
      'synchronous_commit = on waits for the standby to flush WAL (durable) — but it may not have applied it yet, so a replica read can still be stale.',
      'remote_apply waits until the standby has applied it: read-your-writes on that replica, at the cost of commit latency.',
      'Failing over to an async replica loses commits it had not received.',
    ],
    explain: [
      'PostgreSQL streaming replication ships the write-ahead log (WAL) from the primary to standbys, which replay it. Positions in the log are LSNs; lag is how far a replica’s replay LSN is behind the primary’s.',
      'synchronous_commit controls what COMMIT waits for: local (only the primary’s disk), remote_write, on (standby flushed to disk), remote_apply (standby replayed it).',
      'Read replicas scale reads but are eventually consistent. Route reads that must see a user’s own writes to the primary, or wait until the replica has replayed the commit LSN.',
    ],
    assumptions: [
      'Time is in ticks; network delay and replay time per replica are configurable constants, not measured values.',
      'One WAL record per write. Failover promotes the replica with the highest received LSN; there is no fencing or split-brain handling.',
    ],
    go: GO.replication,
    docs: [
      { label: 'High availability & replication', url: PG + 'high-availability.html' },
      { label: 'Log-shipping standby servers', url: PG + 'warm-standby.html' },
      { label: 'synchronous_commit', url: PG + 'runtime-config-wal.html' },
    ],
  },
  {
    id: 'sharding',
    title: 'Sharding: hash vs range',
    group: 'Scaling out',
    kind: 'sharding',
    summary: 'Split one table across shards by a key. Compare hash and range partitioning, hot shards, scatter-gather queries and resharding cost.',
    observe: [
      'Range sharding on an increasing key (ids, timestamps) sends every new write to the last shard: a hot shard.',
      'Hash sharding spreads writes evenly but range queries must fan out to every shard.',
      'A query that does not filter on the shard key always fans out; its latency is the slowest shard’s.',
      'Changing the shard count with hash-mod-N moves most keys; splitting one range moves only that range.',
    ],
    explain: [
      'Sharding (horizontal partitioning across servers) scales writes and storage beyond one machine. Each row lives on exactly one shard chosen from its shard key.',
      'The shard key decides everything: pick one that spreads load evenly and that most queries filter on, so they touch a single shard.',
      'Cross-shard work — joins, transactions, unique constraints, aggregates — becomes the application’s (or a coordinator’s) problem.',
    ],
    assumptions: [
      'Keys are user ids; the workload is synthetic and deterministic (seeded).',
      'Per-shard latency is a fixed base plus a queueing penalty proportional to load; fan-out latency = slowest shard.',
      'Hash = FNV-1a(key) mod N. Consistent hashing (which moves ~1/N of keys) is covered in the consistent-hashing visualization.',
    ],
    go: GO.sharding,
    docs: [
      { label: 'Table partitioning (single-node analogue)', url: PG + 'ddl-partitioning.html' },
    ],
  },
  {
    id: 'connection-pool',
    title: 'Connection pooling',
    group: 'Scaling out',
    kind: 'pool',
    summary: 'Many clients, limited max_connections. Direct connections fail with “too many clients”; a pool queues requests and keeps the database in its efficient range.',
    observe: [
      'Without a pool, clients beyond max_connections get FATAL: sorry, too many clients already.',
      'More active connections than CPU cores does not add throughput; it adds contention and latency.',
      'With a pool, excess requests wait in a queue instead of failing; latency rises, but the database stays healthy.',
    ],
    explain: [
      'Each PostgreSQL connection is a separate server process with its own memory. max_connections (default 100) caps them.',
      'A pool (database/sql’s built-in pool per process, or PgBouncer in front of many processes) reuses a small number of connections for many clients.',
      'Throughput peaks when active queries roughly match the hardware’s parallelism; beyond that, queries just wait for each other inside the database.',
    ],
    assumptions: [
      'Deterministic tick model: each client sends one query, thinks, repeats. A query needs a fixed amount of CPU work; the database has a fixed number of cores; with more active queries than cores, each gets a fraction (processor sharing) plus a contention penalty.',
      'Numbers are illustrative, not benchmarks.',
    ],
    go: GO.pool,
    docs: [
      { label: 'max_connections', url: PG + 'runtime-config-connection.html' },
    ],
  },
  {
    id: 'caching',
    title: 'Caching in front of the database',
    group: 'Scaling out',
    kind: 'caching',
    summary: 'Cache-aside: hit ratio, stale data after updates, invalidation strategies, and the thundering herd when a hot key expires.',
    observe: [
      'Hit ratio rises with cache size and TTL; database load falls.',
      'With TTL-only invalidation, reads after an update return stale data until the entry expires.',
      'Delete-on-write shrinks the stale window but has a race: a slow reader can put an old value back.',
      'When a hot key expires, every concurrent request misses at once (thundering herd); request coalescing sends one query.',
    ],
    explain: [
      'Cache-aside: on read, try the cache; on a miss, read the database and store the result with a TTL. On write, update the database and then invalidate (delete) or update the cache entry.',
      'Caches trade freshness for load. Decide per data type how stale is acceptable, and invalidate on write when it matters.',
      'Protect the database from stampedes with request coalescing (singleflight), early/probabilistic refresh, or serving stale while one request refreshes.',
    ],
    assumptions: [
      'Deterministic, seeded workload with Zipf-like key popularity; LRU eviction; one tick = one batch of requests.',
      'Cache and database latencies are fixed illustrative constants.',
    ],
    go: GO.caching,
    docs: [
      { label: 'Redis docs', url: 'https://redis.io/docs/latest/' },
    ],
  },
]

export const SCENARIO_BY_ID = Object.fromEntries(SCENARIOS.map((s) => [s.id, s])) as Record<DbLabScenario, Scenario>

/**
 * Stepper position for DbLabVizProps.initialStep: the number of guided steps
 * already run when the lab opens, clamped to 0..steps (non-integers floored).
 */
export function startIndex(initialStep: number | undefined, steps: number): number {
  if (initialStep === undefined || !Number.isFinite(initialStep)) return 0
  return Math.max(0, Math.min(steps, Math.floor(initialStep)))
}
