/**
 * Engine tests. Run: node web/src/labs/dblab/engine.test.ts
 * (Node strips TypeScript types natively; no test framework needed.)
 */
import { BTree, numCmp } from './btree.ts'
import { Database, resultText, type Entry, type PlanNode, type Result } from './engine.ts'
import { parse, parseScript } from './sql.ts'
import { SCENARIOS, startIndex } from './scenarios.ts'

interface AssertLike {
  equal(a: unknown, b: unknown, msg?: string): void
  deepEqual(a: unknown, b: unknown, msg?: string): void
  ok(v: unknown, msg?: string): void
  throws(fn: () => unknown, re?: RegExp, msg?: string): void
  match(s: string, re: RegExp, msg?: string): void
}
// loaded dynamically so the browser type-check (no @types/node) stays clean
const assert = ((await import('node:' + 'assert')) as { strict: AssertLike }).strict

let passed = 0
let failed = 0
function test(name: string, fn: () => void) {
  try {
    fn()
    passed++
    console.log('  ok   ' + name)
  } catch (e) {
    failed++
    console.log('  FAIL ' + name + '\n       ' + String((e as Error).message ?? e).split('\n').join('\n       '))
  }
}

// helpers ------------------------------------------------------------------
function last(es: Entry[], session?: string): Result {
  const xs = session ? es.filter((e) => e.session === session) : es
  return xs[xs.length - 1].res
}
function rows(db: Database, s: string, sql: string) {
  const r = last(db.run(s, sql), s)
  if (r.error) throw new Error(resultText(r))
  return r.rows!
}
function ok(db: Database, s: string, sql: string) {
  const es = db.run(s, sql)
  for (const e of es) if (e.session === s && e.res.error) throw new Error(`${sql}: ${resultText(e.res)}`)
  return es
}
function ops(p: PlanNode): string[] {
  return [p.op, ...p.children.flatMap(ops)]
}
function accounts(level?: string) {
  const db = new Database()
  ok(db, 'setup', "CREATE TABLE accounts (id int PRIMARY KEY, owner text, balance int); INSERT INTO accounts VALUES (1,'ann',100),(2,'bob',100),(3,'cy',100)")
  if (level) for (const s of ['A', 'B', 'C']) db.session(s).defaultIso = level as never
  return db
}

// 1. parser ----------------------------------------------------------------
console.log('parser')
test('parses CREATE TABLE with column and table PRIMARY KEY', () => {
  const s = parse('CREATE TABLE t (a int, b text, c bool, PRIMARY KEY (a, b))')
  assert.equal(s.type, 'create_table')
  if (s.type === 'create_table') {
    assert.deepEqual(s.pk, ['a', 'b'])
    assert.deepEqual(s.cols.map((c) => c.type), ['int', 'text', 'bool'])
  }
})
test('parses SELECT with JOIN, WHERE, ORDER BY, LIMIT, FOR UPDATE', () => {
  const s = parse('SELECT a.id, b.x FROM t a JOIN u b ON a.id = b.tid WHERE a.v BETWEEN 1 AND 5 AND (b.x > 2 OR b.y = \'q\') ORDER BY a.id DESC LIMIT 3')
  assert.equal(s.type, 'select')
  if (s.type === 'select') {
    assert.equal(s.join?.alias, 'b')
    assert.equal(s.limit, 3)
    assert.equal(s.orderBy[0].desc, true)
  }
  const f = parse('SELECT * FROM t WHERE id = 1 FOR UPDATE')
  assert.ok(f.type === 'select' && f.forUpdate)
})
test('parses transaction control and isolation levels', () => {
  assert.deepEqual(parse('BEGIN ISOLATION LEVEL REPEATABLE READ'), { type: 'begin', level: 'repeatable read' })
  assert.deepEqual(parse('SET TRANSACTION ISOLATION LEVEL READ UNCOMMITTED'), { type: 'set_iso', level: 'read uncommitted' })
  assert.equal(parse('ROLLBACK').type, 'rollback')
  assert.equal(parse('EXPLAIN ANALYZE SELECT COUNT(*) FROM t').type, 'explain')
})
test('splits scripts on semicolons outside quotes', () => {
  assert.equal(parseScript("INSERT INTO t VALUES ('a;b'); SELECT * FROM t;").length, 2)
})
test('syntax errors use PostgreSQL wording', () => {
  assert.throws(() => parse('SELEC * FROM t'), /syntax error at or near "SELEC"/)
  assert.throws(() => parse('SELECT * FROM'), /syntax error at end of input/)
})
test('multi-row INSERT, COUNT(*), ORDER BY, LIMIT execute', () => {
  const db = accounts()
  assert.deepEqual(rows(db, 'A', 'SELECT COUNT(*) FROM accounts'), [[3]])
  assert.deepEqual(rows(db, 'A', 'SELECT owner FROM accounts ORDER BY owner DESC LIMIT 2'), [['cy'], ['bob']])
  assert.deepEqual(rows(db, 'A', 'SELECT id FROM accounts WHERE id BETWEEN 2 AND 3 OR owner = \'ann\' ORDER BY id'), [[1], [2], [3]])
})
test('errors: unknown relation/column, duplicate key, type mismatch', () => {
  const db = accounts()
  assert.match(resultText(last(db.run('A', 'SELECT * FROM nope'))), /relation "nope" does not exist/)
  assert.match(resultText(last(db.run('A', 'SELECT nope FROM accounts'))), /column "nope" does not exist/)
  const dup = resultText(last(db.run('A', "INSERT INTO accounts VALUES (1,'x',1)")))
  assert.match(dup, /duplicate key value violates unique constraint "accounts_pkey"/)
  assert.match(dup, /Key \(id\)=\(1\) already exists\./)
  assert.match(resultText(last(db.run('A', "INSERT INTO accounts VALUES ('x','y',1)"))), /invalid input syntax for type integer/)
})

// 2. planner ---------------------------------------------------------------
console.log('planner')
function bigTable(n: number) {
  const db = new Database({ rowsPerPage: 10, indexOrder: 32 })
  ok(db, 's', 'CREATE TABLE ev (id int PRIMARY KEY, user_id int, kind text)')
  db.bulkLoad('ev', Array.from({ length: n }, (_, i) => [i + 1, (i * 7919) % 500, i % 3 === 0 ? 'click' : 'view']))
  return db
}
test('tiny table: seq scan beats index scan even on the primary key', () => {
  const db = accounts()
  const p = last(db.run('A', 'EXPLAIN SELECT * FROM accounts WHERE id = 2')).plan!
  assert.equal(p.op, 'Seq Scan')
})
test('large table: equality on the primary key uses Index Scan', () => {
  const db = bigTable(5000)
  const p = last(db.run('A', 'EXPLAIN SELECT * FROM ev WHERE id = 4242')).plan!
  assert.equal(p.op, 'Index Scan')
})
test('no index on the column → Seq Scan; after CREATE INDEX → Index Scan; fewer pages read', () => {
  const db = bigTable(5000)
  const before = last(db.run('A', 'EXPLAIN ANALYZE SELECT * FROM ev WHERE user_id = 42'))
  assert.equal(before.plan!.op, 'Seq Scan')
  ok(db, 'A', 'CREATE INDEX ev_user ON ev (user_id)')
  const after = last(db.run('A', 'EXPLAIN ANALYZE SELECT * FROM ev WHERE user_id = 42'))
  assert.equal(after.plan!.op, 'Index Scan')
  assert.equal(after.plan!.actRows, before.plan!.actRows)
  assert.ok(after.pagesRead! < before.pagesRead! / 5, `index ${after.pagesRead} vs seq ${before.pagesRead}`)
})
test('low-selectivity predicate stays a Seq Scan even with an index', () => {
  const db = bigTable(5000)
  ok(db, 'A', 'CREATE INDEX ev_user ON ev (user_id)')
  assert.equal(last(db.run('A', 'EXPLAIN SELECT * FROM ev WHERE user_id > 10')).plan!.op, 'Seq Scan')
})
test('covering compound index → Index Only Scan with zero heap fetches when all-visible', () => {
  const db = bigTable(5000)
  ok(db, 'A', 'CREATE INDEX ev_user_kind ON ev (user_id, kind)')
  const r = last(db.run('A', "EXPLAIN ANALYZE SELECT kind FROM ev WHERE user_id = 7 AND kind = 'view'"))
  assert.equal(r.plan!.op, 'Index Only Scan')
  assert.ok(r.plan!.details.includes('Heap Fetches: 0'), r.plan!.details.join(';'))
})
test('ORDER BY indexed column + LIMIT uses the index and skips Sort', () => {
  const db = bigTable(5000)
  const p = last(db.run('A', 'EXPLAIN SELECT * FROM ev ORDER BY id LIMIT 5')).plan!
  assert.deepEqual(ops(p), ['Limit', 'Index Scan'])
  const r = rows(db, 'A', 'SELECT id FROM ev ORDER BY id DESC LIMIT 2')
  assert.deepEqual(r, [[5000], [4999]])
  const s = last(db.run('A', 'EXPLAIN SELECT * FROM ev ORDER BY kind LIMIT 5')).plan!
  assert.deepEqual(ops(s), ['Limit', 'Sort', 'Seq Scan'])
})
test('join: index nested loop when the inner join key is indexed, plain nested loop otherwise', () => {
  const db = bigTable(3000)
  ok(db, 'A', 'CREATE TABLE users (uid int PRIMARY KEY, name text)')
  db.bulkLoad('users', Array.from({ length: 500 }, (_, i) => [i, 'u' + i]))
  const q = 'SELECT e.id, u.name FROM ev e JOIN users u ON e.user_id = u.uid WHERE e.id < 20'
  const p = last(db.run('A', 'EXPLAIN ANALYZE ' + q)).plan!
  assert.equal(p.op, 'Nested Loop')
  assert.ok(ops(p).includes('Index Scan') && p.children[1].details[0].startsWith('Index Cond'), ops(p).join(','))
  const res = rows(db, 'A', q)
  assert.equal(res.length, 19)
  // drop the useful index: the toy planner falls back to a nested loop over a seq scan
  const db2 = new Database()
  ok(db2, 'A', 'CREATE TABLE a (x int, y int); CREATE TABLE b (y int, z text)')
  ok(db2, 'A', "INSERT INTO a VALUES (1,1),(2,2); INSERT INTO b VALUES (1,'one'),(2,'two'),(3,'three')")
  const p2 = last(db2.run('A', 'EXPLAIN SELECT * FROM a JOIN b ON a.y = b.y')).plan!
  assert.deepEqual(ops(p2), ['Nested Loop', 'Seq Scan', 'Seq Scan'])
  assert.equal(rows(db2, 'A', 'SELECT z FROM a JOIN b ON a.y = b.y ORDER BY z').length, 2)
})

// 3. B-tree -----------------------------------------------------------------
console.log('b-tree')
function lcg(seed: number) {
  let s = seed
  return () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648
}
for (const order of [3, 4, 5, 8]) {
  test(`order ${order}: invariants hold after random inserts and deletes`, () => {
    const r = lcg(order * 17)
    const t = new BTree<number>(order, numCmp)
    const ref = new Set<number>()
    for (let i = 0; i < 600; i++) {
      const k = Math.floor(r() * 400)
      if (r() < 0.65) {
        assert.equal(t.insert(k), !ref.has(k))
        ref.add(k)
      } else {
        assert.equal(t.delete(k), ref.has(k))
        ref.delete(k)
      }
      if (i % 50 === 0) assert.deepEqual(t.check(), [])
    }
    assert.deepEqual(t.check(), [])
    assert.deepEqual(t.keys(), [...ref].sort((a, b) => a - b))
    for (const k of [...ref].slice(0, 30)) assert.ok(t.search(k).found)
    // delete everything: tree must shrink back to a single empty leaf
    for (const k of [...ref]) t.delete(k)
    assert.deepEqual(t.check(), [])
    assert.equal(t.height(), 1)
  })
}
test('height grows ~log n: 10 000 sequential keys in an order-64 tree have height 3', () => {
  const t = new BTree<number>(64, numCmp)
  for (let i = 0; i < 10000; i++) t.insert(i)
  assert.equal(t.height(), 3)
  assert.deepEqual(t.check(), [])
})
test('range scan walks the leaf chain', () => {
  const t = new BTree<number>(4, numCmp)
  for (let i = 0; i < 50; i++) t.insert(i * 2)
  const got: number[] = []
  const r = t.scan(11, (k) => (k <= 30 ? (got.push(k), true) : false))
  assert.deepEqual(got, [12, 14, 16, 18, 20, 22, 24, 26, 28, 30])
  assert.ok(r.leavesRead >= 3)
})

// 4. MVCC visibility --------------------------------------------------------
console.log('mvcc')
const levels = ['read committed', 'repeatable read', 'serializable'] as const
for (const lvl of levels) {
  test(`${lvl}: visibility table (dirty read, non-repeatable read, phantom)`, () => {
    const db = accounts()
    ok(db, 'A', `BEGIN ISOLATION LEVEL ${lvl.toUpperCase()}`)
    assert.deepEqual(rows(db, 'A', 'SELECT balance FROM accounts WHERE id = 1'), [[100]])
    ok(db, 'B', 'BEGIN')
    ok(db, 'B', 'UPDATE accounts SET balance = 999 WHERE id = 1')
    // dirty read is impossible at every level
    assert.deepEqual(rows(db, 'A', 'SELECT balance FROM accounts WHERE id = 1'), [[100]], 'dirty read')
    ok(db, 'B', "INSERT INTO accounts VALUES (4,'dee',100)")
    ok(db, 'B', 'COMMIT')
    const after = rows(db, 'A', 'SELECT balance FROM accounts WHERE id = 1')[0][0]
    const count = rows(db, 'A', 'SELECT COUNT(*) FROM accounts')[0][0]
    if (lvl === 'read committed') {
      assert.equal(after, 999, 'non-repeatable read is allowed in READ COMMITTED')
      assert.equal(count, 4, 'phantom is allowed in READ COMMITTED')
    } else {
      assert.equal(after, 100, 'repeatable read')
      assert.equal(count, 3, 'no phantom (PostgreSQL RR uses one snapshot)')
    }
    ok(db, 'A', 'COMMIT')
    assert.equal(rows(db, 'A', 'SELECT COUNT(*) FROM accounts')[0][0], 4)
  })
}
test('READ UNCOMMITTED behaves as READ COMMITTED (no dirty reads)', () => {
  const db = accounts()
  ok(db, 'A', 'BEGIN; SET TRANSACTION ISOLATION LEVEL READ UNCOMMITTED')
  ok(db, 'B', 'BEGIN; UPDATE accounts SET balance = 1 WHERE id = 1')
  assert.deepEqual(rows(db, 'A', 'SELECT balance FROM accounts WHERE id = 1'), [[100]])
  assert.deepEqual(rows(db, 'A', 'SHOW transaction_isolation'), [['read uncommitted']])
})
test('UPDATE creates a new version; old one gets xmax; VACUUM removes it only when no snapshot needs it', () => {
  const db = accounts()
  ok(db, 'R', 'BEGIN ISOLATION LEVEL REPEATABLE READ')
  rows(db, 'R', 'SELECT * FROM accounts') // R's snapshot pins the old version
  ok(db, 'A', 'UPDATE accounts SET balance = 50 WHERE id = 1')
  const t = db.table('accounts')
  const versions = t.tuples.filter((x) => x.values[0] === 1)
  assert.equal(versions.length, 2)
  assert.ok(versions[0].xmax === versions[1].xmin && versions[0].next === versions[1].tid)
  assert.equal(db.tableStats('accounts').dead, 1)
  ok(db, 'A', 'VACUUM accounts')
  assert.equal(db.tableStats('accounts').dead, 1, 'still needed by R')
  assert.deepEqual(rows(db, 'R', 'SELECT balance FROM accounts WHERE id = 1'), [[100]])
  ok(db, 'R', 'COMMIT')
  ok(db, 'A', 'VACUUM accounts')
  assert.equal(db.tableStats('accounts').dead, 0)
  assert.ok(versions[0].removed)
})
test('rolled-back insert leaves an invisible, removable version', () => {
  const db = accounts()
  ok(db, 'A', "BEGIN; INSERT INTO accounts VALUES (9,'zed',1); ROLLBACK")
  assert.equal(rows(db, 'B', 'SELECT COUNT(*) FROM accounts')[0][0], 3)
  assert.equal(db.tableStats('accounts').dead, 1)
})
test('errors inside a transaction block abort it until ROLLBACK', () => {
  const db = accounts()
  ok(db, 'A', 'BEGIN')
  db.run('A', 'SELECT * FROM nope')
  assert.match(resultText(last(db.run('A', 'SELECT 1 FROM accounts'))), /current transaction is aborted/)
  assert.equal(last(db.run('A', 'COMMIT')).tag, 'ROLLBACK')
})

// 5. locking, deadlocks, anomalies ------------------------------------------
console.log('concurrency')
test('UPDATE waits for the row lock and resumes after COMMIT (READ COMMITTED re-checks the new version)', () => {
  const db = accounts()
  ok(db, 'A', 'BEGIN; UPDATE accounts SET balance = balance + 10 WHERE id = 1')
  const w = last(db.run('B', 'UPDATE accounts SET balance = balance + 5 WHERE id = 1'))
  assert.ok(w.waiting, 'B waits')
  assert.deepEqual(db.waits().map((x) => `${x.from}->${x.to}`), ['B->A'])
  const es = db.run('A', 'COMMIT')
  const resumed = es.find((e) => e.session === 'B' && e.resumed)
  assert.equal(resumed?.res.tag, 'UPDATE 1')
  assert.deepEqual(rows(db, 'C', 'SELECT balance FROM accounts WHERE id = 1'), [[115]])
})
test('SELECT ... FOR UPDATE blocks a concurrent FOR UPDATE until the holder ends', () => {
  const db = accounts()
  ok(db, 'A', 'BEGIN; SELECT * FROM accounts WHERE id = 2 FOR UPDATE')
  assert.ok(last(db.run('B', 'BEGIN; SELECT * FROM accounts WHERE id = 2 FOR UPDATE'), 'B').waiting)
  // plain SELECT is never blocked by row locks
  assert.equal(rows(db, 'C', 'SELECT balance FROM accounts WHERE id = 2')[0][0], 100)
  const es = db.run('A', 'ROLLBACK')
  assert.equal(es.find((e) => e.session === 'B')?.res.tag, 'SELECT 1')
})
test('deadlock detected with PostgreSQL-style message; the other session proceeds', () => {
  const db = accounts()
  ok(db, 'A', 'BEGIN; UPDATE accounts SET balance = 0 WHERE id = 1')
  ok(db, 'B', 'BEGIN; UPDATE accounts SET balance = 0 WHERE id = 2')
  assert.ok(last(db.run('A', 'UPDATE accounts SET balance = 1 WHERE id = 2')).waiting)
  const es = db.run('B', 'UPDATE accounts SET balance = 1 WHERE id = 1')
  const err = es.find((e) => e.session === 'B')!.res.error!
  assert.equal(err.message, 'deadlock detected')
  assert.equal(err.code, '40P01')
  const pa = db.session('A').pid
  const pb = db.session('B').pid
  assert.match(err.detail!, new RegExp(`Process ${pb} waits for ShareLock on transaction \\d+; blocked by process ${pa}\\.`))
  assert.match(err.detail!, new RegExp(`Process ${pa} waits for ShareLock on transaction \\d+; blocked by process ${pb}\\.`))
  assert.equal(es.find((e) => e.session === 'A' && e.resumed)?.res.tag, 'UPDATE 1')
})
test('three-way deadlock is detected', () => {
  const db = accounts()
  ok(db, 'A', 'BEGIN; UPDATE accounts SET balance = 0 WHERE id = 1')
  ok(db, 'B', 'BEGIN; UPDATE accounts SET balance = 0 WHERE id = 2')
  ok(db, 'C', 'BEGIN; UPDATE accounts SET balance = 0 WHERE id = 3')
  db.run('A', 'UPDATE accounts SET balance = 1 WHERE id = 2')
  db.run('B', 'UPDATE accounts SET balance = 1 WHERE id = 3')
  const e = last(db.run('C', 'UPDATE accounts SET balance = 1 WHERE id = 1'), 'C')
  assert.equal(e.error?.message, 'deadlock detected')
  assert.equal(e.error!.detail!.split('\n').length, 3)
})
test('lost update happens under READ COMMITTED with read-modify-write', () => {
  const db = accounts()
  ok(db, 'A', 'BEGIN')
  ok(db, 'B', 'BEGIN')
  rows(db, 'A', 'SELECT balance FROM accounts WHERE id = 1') // app reads 100
  rows(db, 'B', 'SELECT balance FROM accounts WHERE id = 1') // app reads 100
  ok(db, 'A', 'UPDATE accounts SET balance = 110 WHERE id = 1') // 100 + 10
  db.run('B', 'UPDATE accounts SET balance = 120 WHERE id = 1') // 100 + 20, waits
  db.run('A', 'COMMIT')
  ok(db, 'B', 'COMMIT')
  assert.deepEqual(rows(db, 'C', 'SELECT balance FROM accounts WHERE id = 1'), [[120]], 'A’s +10 was lost')
})
test('lost update is prevented under REPEATABLE READ (could not serialize access due to concurrent update)', () => {
  const db = accounts('repeatable read')
  ok(db, 'A', 'BEGIN')
  ok(db, 'B', 'BEGIN')
  rows(db, 'A', 'SELECT balance FROM accounts WHERE id = 1')
  rows(db, 'B', 'SELECT balance FROM accounts WHERE id = 1')
  ok(db, 'A', 'UPDATE accounts SET balance = 110 WHERE id = 1')
  assert.ok(last(db.run('B', 'UPDATE accounts SET balance = 120 WHERE id = 1')).waiting)
  const es = db.run('A', 'COMMIT')
  const b = es.find((e) => e.session === 'B')!.res
  assert.equal(b.error?.message, 'could not serialize access due to concurrent update')
  assert.equal(b.error?.code, '40001')
  assert.equal(last(db.run('B', 'COMMIT')).tag, 'ROLLBACK')
  assert.deepEqual(rows(db, 'C', 'SELECT balance FROM accounts WHERE id = 1'), [[110]])
})
test('REPEATABLE READ: if the first updater rolls back, the waiter proceeds', () => {
  const db = accounts('repeatable read')
  ok(db, 'A', 'BEGIN; UPDATE accounts SET balance = 1 WHERE id = 1')
  ok(db, 'B', 'BEGIN')
  db.run('B', 'UPDATE accounts SET balance = 2 WHERE id = 1')
  const es = db.run('A', 'ROLLBACK')
  assert.equal(es.find((e) => e.session === 'B')?.res.tag, 'UPDATE 1')
})
test('write skew: allowed under REPEATABLE READ, serialization failure under SERIALIZABLE', () => {
  for (const lvl of ['repeatable read', 'serializable']) {
    const db = new Database()
    ok(db, 's', 'CREATE TABLE doctors (name text PRIMARY KEY, on_call bool)')
    ok(db, 's', "INSERT INTO doctors VALUES ('alice', true), ('bob', true)")
    db.session('A').defaultIso = lvl as never
    db.session('B').defaultIso = lvl as never
    ok(db, 'A', 'BEGIN')
    ok(db, 'B', 'BEGIN')
    assert.deepEqual(rows(db, 'A', 'SELECT COUNT(*) FROM doctors WHERE on_call = true'), [[2]])
    assert.deepEqual(rows(db, 'B', 'SELECT COUNT(*) FROM doctors WHERE on_call = true'), [[2]])
    ok(db, 'A', "UPDATE doctors SET on_call = false WHERE name = 'alice'")
    ok(db, 'B', "UPDATE doctors SET on_call = false WHERE name = 'bob'")
    assert.equal(last(db.run('A', 'COMMIT')).tag, 'COMMIT')
    const b = last(db.run('B', 'COMMIT'))
    const onCall = rows(db, 'C', 'SELECT COUNT(*) FROM doctors WHERE on_call = true')[0][0]
    if (lvl === 'repeatable read') {
      assert.equal(b.tag, 'COMMIT')
      assert.equal(onCall, 0, 'write skew: nobody on call')
    } else {
      assert.equal(b.error?.message, 'could not serialize access due to read/write dependencies among transactions')
      assert.equal(b.error?.code, '40001')
      assert.equal(onCall, 1)
    }
  }
})
test('SERIALIZABLE: disjoint index lookups do not conflict', () => {
  const db = bigTable(2000)
  db.session('A').defaultIso = 'serializable'
  db.session('B').defaultIso = 'serializable'
  ok(db, 'A', 'BEGIN; SELECT * FROM ev WHERE id = 10; UPDATE ev SET kind = \'x\' WHERE id = 11')
  ok(db, 'B', 'BEGIN; SELECT * FROM ev WHERE id = 11000; UPDATE ev SET kind = \'y\' WHERE id = 10')
  assert.equal(last(db.run('A', 'COMMIT')).tag, 'COMMIT')
  assert.equal(last(db.run('B', 'COMMIT')).tag, 'COMMIT')
})
test('INSERT of a key being inserted by an in-progress tx waits, then fails on commit', () => {
  const db = accounts()
  ok(db, 'A', "BEGIN; INSERT INTO accounts VALUES (7,'a',1)")
  assert.ok(last(db.run('B', "INSERT INTO accounts VALUES (7,'b',1)")).waiting)
  const es = db.run('A', 'COMMIT')
  assert.match(resultText(es.find((e) => e.session === 'B')!.res), /duplicate key value/)
})

// 6. scenarios replay without engine errors where none are expected ------------
console.log('scenarios')
for (const sc of SCENARIOS) {
  if (!sc.steps) continue
  test(`scenario "${sc.id}" replays with the expected outcomes`, () => {
    const db = new Database(sc.db)
    sc.seed?.(db)
    if (sc.setup) ok(db, 'setup', sc.setup)
    for (const st of sc.steps!) {
      const es = db.run(st.session, st.sql)
      const mine = es.filter((e) => e.session === st.session && !e.resumed)
      const r = mine[mine.length - 1]?.res
      if (st.expect) {
        const txt = es.map((e) => resultText(e.res)).join('\n')
        assert.ok(new RegExp(st.expect).test(txt), `step "${st.sql}" expected /${st.expect}/, got:\n${txt}`)
      } else if (r?.error) throw new Error(`step "${st.sql}": ${resultText(r)}`)
    }
  })
}

test('initialStep: clamped start index, and replaying that many steps never errors unexpectedly', () => {
  if (startIndex(undefined, 5) !== 0 || startIndex(-3, 5) !== 0 || startIndex(2.7, 5) !== 2 || startIndex(99, 5) !== 5 || startIndex(NaN, 5) !== 0) throw new Error('startIndex clamp')
  for (const sc of SCENARIOS) {
    if (sc.kind !== 'sessions' || !sc.steps) continue
    const db = new Database(sc.db)
    sc.seed?.(db)
    if (sc.setup) db.run('setup', sc.setup)
    for (const st of sc.steps.slice(0, startIndex(sc.steps.length, sc.steps.length))) db.run(st.session, st.sql)
  }
})

console.log(`\n${passed} passed, ${failed} failed`)
if (failed) (globalThis as unknown as { process: { exitCode: number } }).process.exitCode = 1
