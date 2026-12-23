/**
 * A teaching relational engine modeled on PostgreSQL behavior — NOT PostgreSQL.
 *
 * Implements: heap tables with MVCC row versions (xmin/xmax/ctid chains), B-tree
 * indexes (./btree.ts), snapshots and visibility rules, READ COMMITTED /
 * REPEATABLE READ / SERIALIZABLE (SSI approximated), row locks (UPDATE, DELETE,
 * SELECT ... FOR UPDATE) with lock waits and deadlock detection, VACUUM, and a
 * small cost-based planner (Seq Scan / Index Scan / Index Only Scan / Sort /
 * Limit / Nested Loop) with a TOY cost model counted in pages.
 *
 * Modeled on https://www.postgresql.org/docs/current/mvcc.html and
 * https://www.postgresql.org/docs/current/transaction-iso.html.
 */
import { BTree } from './btree.ts'
import { SqlError, exprSql, parseScript, type ColType, type Expr, type IsoLevel, type SelectStmt, type Stmt, type Value } from './sql.ts'

export { SqlError }
export type { Value, IsoLevel }

/** xmin of rows loaded in bulk: always visible (like PostgreSQL's FrozenTransactionId = 2). */
export const FROZEN_XID = 2
export const FIRST_XID = 731
/** Toy cost model: a random page read costs 4× a sequential one (PostgreSQL defaults: seq_page_cost=1, random_page_cost=4). */
export const RANDOM_PAGE_COST = 4

export type Iso = 'read committed' | 'repeatable read' | 'serializable'
export type XidStatus = 'in progress' | 'committed' | 'aborted'

export interface Column {
  name: string
  type: ColType
}
export interface Tuple {
  tid: number
  page: number
  /** 1-based line pointer inside the page, as in ctid (page,slot). */
  slot: number
  xmin: number
  xmax: number
  /** xmax only marks a row lock (SELECT ... FOR UPDATE), not a delete. */
  lockOnly: boolean
  values: Value[]
  /** tid of the newer version created by UPDATE (the ctid chain). */
  next: number | null
  /** Removed by VACUUM (the line pointer is free again). */
  removed: boolean
}
export interface Page {
  used: number
  allVisible: boolean
  /** next never-used line pointer, and line pointers freed by VACUUM */
  nextSlot: number
  free: number[]
}
type KeyPart = Value | { s: -1 | 1 }
export type IKey = KeyPart[]
export interface Index {
  name: string
  table: string
  cols: number[]
  unique: boolean
  primary: boolean
  tree: BTree<IKey>
}
export interface Table {
  name: string
  cols: Column[]
  pk: number[]
  tuples: Tuple[]
  pages: Page[]
  /** VACUUM freed space somewhere (inserts must search for it, like the free space map) */
  holes?: boolean
}
export interface Snapshot {
  xmin: number
  xmax: number
  xip: number[]
}
interface ReadPred {
  table: string
  col?: number
  lo?: Value
  hi?: Value
}
interface WriteRec {
  table: string
  values: Value[]
}
export interface Tx {
  id: number
  xid: number
  iso: Iso
  isoLabel: IsoLevel
  explicit: boolean
  snapshot: Snapshot | null
  snapSeq: number
  startSeq: number
  endSeq?: number
  failed: boolean
  ranQuery: boolean
  reads: ReadPred[]
  writes: WriteRec[]
  session: string
  outcome?: 'committed' | 'aborted'
}
interface Pending {
  stmt: Stmt
  sql: string
  snapshot: Snapshot
  waitingFor: number
  what: string
  since: number
}
export interface Session {
  name: string
  pid: number
  defaultIso: IsoLevel
  tx: Tx | null
  pending: Pending | null
}

export interface ErrInfo {
  severity: 'ERROR' | 'FATAL'
  code: string
  message: string
  detail?: string
  hint?: string
  context?: string
}
export interface PlanNode {
  op: string
  target?: string
  details: string[]
  estRows: number
  estCost: number
  estPages: number
  actRows?: number
  actPages?: number
  loops?: number
  children: PlanNode[]
}
export interface Result {
  tag?: string
  cols?: string[]
  rows?: Value[][]
  error?: ErrInfo
  notices?: string[]
  plan?: PlanNode
  analyze?: boolean
  waiting?: { xid: number; blocker?: string; what: string }
  pagesRead?: number
}
export interface Entry {
  session: string
  sql: string
  res: Result
  /** true when this output belongs to a statement that was blocked and has now finished. */
  resumed?: boolean
}

// ---------------------------------------------------------------------------
// value helpers
// ---------------------------------------------------------------------------
export function cmpValue(a: Value, b: Value): number {
  if (a === b) return 0
  if (a === null) return 1 // NULLS LAST, like a default ascending B-tree
  if (b === null) return -1
  if (typeof a === 'number' && typeof b === 'number') return a - b
  if (typeof a === 'boolean' && typeof b === 'boolean') return a ? 1 : -1
  return String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0
}
function cmpPart(a: KeyPart, b: KeyPart): number {
  const as = a !== null && typeof a === 'object' ? a.s : 0
  const bs = b !== null && typeof b === 'object' ? b.s : 0
  if (as || bs) return as - bs
  return cmpValue(a as Value, b as Value)
}
export function cmpKey(a: IKey, b: IKey): number {
  const n = Math.min(a.length, b.length)
  for (let i = 0; i < n; i++) {
    const c = cmpPart(a[i], b[i])
    if (c !== 0) return c
  }
  return a.length - b.length
}
const LO: KeyPart = { s: -1 }
const HI: KeyPart = { s: 1 }

export function fmtValue(v: Value): string {
  if (v === null) return 'NULL'
  if (typeof v === 'boolean') return v ? 't' : 'f'
  return String(v)
}
function typeName(t: ColType) {
  return t === 'int' ? 'integer' : t === 'bool' ? 'boolean' : 'text'
}
function sqlType(v: Value): string {
  return v === null ? 'unknown' : typeof v === 'number' ? 'integer' : typeof v === 'boolean' ? 'boolean' : 'text'
}
function coerce(v: Value, t: ColType, col: string): Value {
  if (v === null) return null
  if (t === 'int') {
    if (typeof v === 'number') return v
    if (typeof v === 'string' && /^\s*-?\d+\s*$/.test(v)) return Number(v)
    if (typeof v === 'string') throw new SqlError(`invalid input syntax for type integer: "${v}"`, '22P02')
  }
  if (t === 'text') {
    if (typeof v === 'string') return v
  }
  if (t === 'bool') {
    if (typeof v === 'boolean') return v
    if (typeof v === 'string' && /^(t|true|f|false|yes|no|on|off|1|0)$/i.test(v)) return /^(t|true|yes|on|1)$/i.test(v)
    if (typeof v === 'string') throw new SqlError(`invalid input syntax for type boolean: "${v}"`, '22P02')
  }
  throw new SqlError(`column "${col}" is of type ${typeName(t)} but expression is of type ${sqlType(v)}`, '42804', {
    hint: 'You will need to rewrite or cast the expression.',
  })
}
function normIso(l: IsoLevel): Iso {
  return l === 'read uncommitted' ? 'read committed' : l
}

// ---------------------------------------------------------------------------
// expression compilation
// ---------------------------------------------------------------------------
interface Scope {
  alias: string
  table: Table
}
type Row = Record<string, Value[]>
type Fn = (r: Row) => Value

/** PostgreSQL system columns exposed by the engine: xmin, xmax, ctid. */
export const SYS = '\u0000sys'
const SYS_COLS = ['xmin', 'xmax', 'ctid']
function rowOf(alias: string, tup: Tuple): Row {
  return { [alias]: tup.values, [alias + SYS]: [tup.xmin, tup.xmax, `(${tup.page},${tup.slot})`] }
}

function resolveCol(e: { table?: string; name: string }, scopes: Scope[]): { alias: string; idx: number } {
  const hits: { alias: string; idx: number }[] = []
  for (const s of scopes) {
    if (e.table && e.table !== s.alias) continue
    const idx = s.table.cols.findIndex((c) => c.name === e.name)
    if (idx >= 0) hits.push({ alias: s.alias, idx })
    else if (SYS_COLS.includes(e.name)) hits.push({ alias: s.alias + SYS, idx: SYS_COLS.indexOf(e.name) })
  }
  if (e.table && !scopes.some((s) => s.alias === e.table)) throw new SqlError(`missing FROM-clause entry for table "${e.table}"`, '42P01')
  if (hits.length === 0) throw new SqlError(e.table ? `column ${e.table}.${e.name} does not exist` : `column "${e.name}" does not exist`, '42703')
  if (hits.length > 1) throw new SqlError(`column reference "${e.name}" is ambiguous`, '42702')
  return hits[0]
}

function numericCmp(a: Value, b: Value): number {
  // unknown-typed literal coercion: '5' compared with an integer becomes 5
  if (typeof a === 'number' && typeof b === 'string' && /^-?\d+$/.test(b)) b = Number(b)
  if (typeof b === 'number' && typeof a === 'string' && /^-?\d+$/.test(a)) a = Number(a)
  if (typeof a !== typeof b) throw new SqlError(`operator does not exist: ${sqlType(a)} = ${sqlType(b)}`, '42883', { hint: 'No operator matches the given name and argument types. You might need to add explicit type casts.' })
  return cmpValue(a, b)
}

export function compile(e: Expr, scopes: Scope[]): Fn {
  switch (e.k) {
    case 'lit': {
      const v = e.v
      return () => v
    }
    case 'col': {
      const { alias, idx } = resolveCol(e, scopes)
      return (r) => r[alias][idx]
    }
    case 'neg': {
      const f = compile(e.e, scopes)
      return (r) => {
        const v = f(r)
        return v === null ? null : -(v as number)
      }
    }
    case 'not': {
      const f = compile(e.e, scopes)
      return (r) => {
        const v = f(r)
        return v === null ? null : !v
      }
    }
    case 'isnull': {
      const f = compile(e.e, scopes)
      return (r) => (f(r) === null) !== e.not
    }
    case 'between': {
      const f = compile(e.e, scopes)
      const lo = compile(e.lo, scopes)
      const hi = compile(e.hi, scopes)
      return (r) => {
        const v = f(r)
        const a = lo(r)
        const b = hi(r)
        if (v === null || a === null || b === null) return null
        const res = numericCmp(v, a) >= 0 && numericCmp(v, b) <= 0
        return e.not ? !res : res
      }
    }
    case 'bin': {
      const l = compile(e.l, scopes)
      const r = compile(e.r, scopes)
      switch (e.op) {
        case 'AND':
          return (x) => {
            const a = l(x)
            if (a === false) return false
            const b = r(x)
            if (b === false) return false
            return a === null || b === null ? null : true
          }
        case 'OR':
          return (x) => {
            const a = l(x)
            if (a === true) return true
            const b = r(x)
            if (b === true) return true
            return a === null || b === null ? null : false
          }
        case '+':
        case '-':
        case '*':
          return (x) => {
            const a = l(x)
            const b = r(x)
            if (a === null || b === null) return null
            if (typeof a !== 'number' || typeof b !== 'number') throw new SqlError(`operator does not exist: ${sqlType(a)} ${e.op} ${sqlType(b)}`, '42883')
            return e.op === '+' ? a + b : e.op === '-' ? a - b : a * b
          }
        default:
          return (x) => {
            const a = l(x)
            const b = r(x)
            if (a === null || b === null) return null
            const c = numericCmp(a, b)
            switch (e.op) {
              case '=':
                return c === 0
              case '<>':
                return c !== 0
              case '<':
                return c < 0
              case '<=':
                return c <= 0
              case '>':
                return c > 0
              default:
                return c >= 0
            }
          }
      }
    }
  }
}

function conjuncts(e: Expr | undefined): Expr[] {
  if (!e) return []
  if (e.k === 'bin' && e.op === 'AND') return [...conjuncts(e.l), ...conjuncts(e.r)]
  return [e]
}
function andAll(es: Expr[]): Expr | undefined {
  return es.reduce<Expr | undefined>((acc, e) => (acc ? { k: 'bin', op: 'AND', l: acc, r: e } : e), undefined)
}
function colsIn(e: Expr, out: { table?: string; name: string }[] = []) {
  switch (e.k) {
    case 'col':
      out.push(e)
      break
    case 'bin':
      colsIn(e.l, out)
      colsIn(e.r, out)
      break
    case 'not':
    case 'neg':
    case 'isnull':
      colsIn(e.e, out)
      break
    case 'between':
      colsIn(e.e, out)
      colsIn(e.lo, out)
      colsIn(e.hi, out)
      break
  }
  return out
}
function aliasesOf(e: Expr, scopes: Scope[]): Set<string> {
  return new Set(colsIn(e).map((c) => resolveCol(c, scopes).alias))
}

/** A sargable condition: column op constant. */
interface Sarg {
  col: number
  op: '=' | '<' | '<=' | '>' | '>=' | 'between'
  v: Value
  v2?: Value
  param?: boolean
}
function asSarg(e: Expr, scope: Scope): Sarg | null {
  const colIdx = (x: Expr) => (x.k === 'col' && (!x.table || x.table === scope.alias) ? scope.table.cols.findIndex((c) => c.name === x.name) : -1)
  const litVal = (x: Expr): Value | undefined => (x.k === 'lit' ? x.v : x.k === 'neg' && x.e.k === 'lit' && typeof x.e.v === 'number' ? -x.e.v : undefined)
  const conv = (ci: number, v: Value): Value => (scope.table.cols[ci].type === 'int' && typeof v === 'string' && /^-?\d+$/.test(v) ? Number(v) : v)
  if (e.k === 'between' && !e.not) {
    const ci = colIdx(e.e)
    const a = litVal(e.lo)
    const b = litVal(e.hi)
    if (ci >= 0 && a !== undefined && b !== undefined && a !== null && b !== null) return { col: ci, op: 'between', v: conv(ci, a), v2: conv(ci, b) }
  }
  if (e.k === 'bin' && ['=', '<', '<=', '>', '>='].includes(e.op)) {
    const flip: Record<string, Sarg['op']> = { '=': '=', '<': '>', '<=': '>=', '>': '<', '>=': '<=' }
    let ci = colIdx(e.l)
    let v = litVal(e.r)
    let op = e.op as Sarg['op']
    if (ci < 0 || v === undefined) {
      ci = colIdx(e.r)
      v = litVal(e.l)
      op = flip[e.op]
    }
    if (ci >= 0 && v !== undefined && v !== null) return { col: ci, op, v: conv(ci, v) }
  }
  return null
}

// ---------------------------------------------------------------------------
// execution plumbing
// ---------------------------------------------------------------------------
interface ExecCtx {
  tx: Tx
  snap: Snapshot
  /** Pages read during this execution (actual). */
  pages: number
}
interface ExecNode {
  plan: PlanNode
  run: (ctx: ExecCtx, param?: Value, stopAfter?: number) => Row[]
  /** tids per alias for each produced row (needed by FOR UPDATE / UPDATE / DELETE). */
  tids?: WeakMap<Row, Record<string, number>>
}

interface Path {
  node: ExecNode
  estRows: number
  cost: number
  ordered?: { col: number; desc: boolean }
}

function round(n: number) {
  return Math.max(0, Math.round(n * 10) / 10)
}

// ---------------------------------------------------------------------------
// the database
// ---------------------------------------------------------------------------
export interface DbOptions {
  rowsPerPage?: number
  indexOrder?: number
}

export class Database {
  rowsPerPage: number
  indexOrder: number
  tables = new Map<string, Table>()
  indexes = new Map<string, Index>()
  sessions = new Map<string, Session>()
  clog = new Map<number, XidStatus>()
  nextXid = FIRST_XID
  private seq = 1
  private txSeq = 1
  private nextPid = 4101
  /** All transactions that ever ran (kept for the SSI approximation and the UI). */
  txs: Tx[] = []
  private wakeQueue: string[] = []
  /** Cumulative physical writes (heap pages / index pages), for write amplification. */
  io = { heapWrites: 0, indexWrites: 0, splits: 0 }

  constructor(opts: DbOptions = {}) {
    this.rowsPerPage = opts.rowsPerPage ?? 10
    this.indexOrder = opts.indexOrder ?? 32
  }

  session(name: string): Session {
    let s = this.sessions.get(name)
    if (!s) {
      s = { name, pid: name === 'setup' ? 4100 : this.nextPid++, defaultIso: 'read committed', tx: null, pending: null }
      this.sessions.set(name, s)
    }
    return s
  }

  status(xid: number): XidStatus {
    if (xid === FROZEN_XID) return 'committed'
    return this.clog.get(xid) ?? 'aborted'
  }

  // ----------------------------------------------------------- snapshots / visibility
  private takeSnapshot(exclude: number): Snapshot {
    const xip: number[] = []
    for (const [x, st] of this.clog) if (st === 'in progress' && x !== exclude) xip.push(x)
    xip.sort((a, b) => a - b)
    return { xmin: xip.length ? xip[0] : this.nextXid, xmax: this.nextXid, xip }
  }

  /** Is `xid`'s work visible to `snap`? (committed before the snapshot was taken) */
  xidVisible(xid: number, snap: Snapshot): boolean {
    if (xid === FROZEN_XID) return true
    if (this.status(xid) !== 'committed') return false
    if (xid >= snap.xmax) return false
    return !snap.xip.includes(xid)
  }

  /** PostgreSQL-style visibility check of one row version. */
  visible(t: Tuple, snap: Snapshot, myXid: number): boolean {
    if (t.removed) return false
    if (myXid && t.xmin === myXid) {
      if (t.xmax === myXid && !t.lockOnly) return false
      return true
    }
    if (!this.xidVisible(t.xmin, snap)) return false
    if (t.xmax === 0 || t.lockOnly) return true
    if (myXid && t.xmax === myXid) return false
    if (this.status(t.xmax) === 'aborted') return true
    return !this.xidVisible(t.xmax, snap)
  }

  /** The snapshot a new statement in this session would use right now (no side effects). */
  viewSnapshot(name: string): Snapshot {
    const s = this.session(name)
    if (s.tx && s.tx.iso !== 'read committed' && s.tx.snapshot) return s.tx.snapshot
    return this.takeSnapshot(s.tx?.xid ?? 0)
  }

  private snapshotFor(tx: Tx): Snapshot {
    tx.ranQuery = true
    if (tx.iso === 'read committed') {
      tx.snapSeq = ++this.seq
      return this.takeSnapshot(tx.xid)
    }
    if (!tx.snapshot) {
      tx.snapshot = this.takeSnapshot(tx.xid)
      tx.snapSeq = ++this.seq
    }
    return tx.snapshot
  }

  private assignXid(tx: Tx): number {
    if (!tx.xid) {
      tx.xid = this.nextXid++
      this.clog.set(tx.xid, 'in progress')
    }
    return tx.xid
  }

  // ----------------------------------------------------------- transactions
  private newTx(s: Session, explicit: boolean, level?: IsoLevel): Tx {
    const label = level ?? s.defaultIso
    const tx: Tx = {
      id: this.txSeq++,
      xid: 0,
      iso: normIso(label),
      isoLabel: label,
      explicit,
      snapshot: null,
      snapSeq: 0,
      startSeq: ++this.seq,
      failed: false,
      ranQuery: false,
      reads: [],
      writes: [],
      session: s.name,
    }
    this.txs.push(tx)
    return tx
  }

  private finish(tx: Tx, outcome: 'committed' | 'aborted') {
    tx.endSeq = ++this.seq
    tx.outcome = outcome
    if (tx.xid) {
      this.clog.set(tx.xid, outcome)
      for (const s of [...this.sessions.values()].sort((a, b) => (a.pending?.since ?? 0) - (b.pending?.since ?? 0))) {
        if (s.pending && s.pending.waitingFor === tx.xid && !this.wakeQueue.includes(s.name)) this.wakeQueue.push(s.name)
      }
    }
  }

  /** SSI approximation: rw-antidependency Ta → Tb (Ta read something concurrent Tb wrote). */
  private rwEdge(a: Tx, b: Tx): boolean {
    if (a === b || a.iso !== 'serializable' || b.iso !== 'serializable') return false
    if (b.outcome === 'aborted' || a.outcome === 'aborted') return false
    // concurrent: b had not committed when a took its snapshot, and a had not finished before b started
    if (b.endSeq !== undefined && b.endSeq < a.snapSeq) return false
    if (a.endSeq !== undefined && a.endSeq < b.startSeq) return false
    if (!a.snapSeq) return false
    return a.reads.some((r) =>
      b.writes.some((w) => {
        if (w.table !== r.table) return false
        if (r.col === undefined) return true
        const v = w.values[r.col]
        if (v === null) return false
        if (r.lo !== undefined && r.lo !== null && cmpValue(v, r.lo) < 0) return false
        if (r.hi !== undefined && r.hi !== null && cmpValue(v, r.hi) > 0) return false
        return true
      }),
    )
  }

  private commit(tx: Tx) {
    if (tx.iso === 'serializable') {
      const others = this.txs.filter((t) => t !== tx && t.iso === 'serializable')
      const hasIn = others.some((t) => this.rwEdge(t, tx))
      const outCommitted = others.some((t) => t.outcome === 'committed' && this.rwEdge(tx, t))
      if (hasIn && outCommitted) {
        this.finish(tx, 'aborted')
        throw new SqlError('could not serialize access due to read/write dependencies among transactions', '40001', {
          detail: 'Reason code: Canceled on identification as a pivot, during commit attempt.',
          hint: 'The transaction might succeed if retried.',
        })
      }
    }
    this.finish(tx, 'committed')
  }

  // ----------------------------------------------------------- public API
  /** Run SQL text in a session. Returns this session's outputs plus outputs of sessions woken up by it. */
  run(name: string, sqlText: string): Entry[] {
    const s = this.session(name)
    const out: Entry[] = []
    if (s.pending) {
      out.push({ session: name, sql: sqlText, res: { error: { severity: 'ERROR', code: '-', message: 'this session is still waiting for its previous statement to finish (a lock wait). Finish or roll back the blocking transaction in another session.' } } })
      return out
    }
    let stmts: { stmt: Stmt; sql: string }[]
    try {
      stmts = parseScript(sqlText)
    } catch (e) {
      const err = this.toErr(e)
      if (s.tx && s.tx.explicit && !s.tx.failed) this.failTx(s)
      out.push({ session: name, sql: sqlText.trim(), res: { error: err } })
      out.push(...this.drain())
      return out
    }
    for (const { stmt, sql } of stmts) {
      if (s.pending) break
      out.push({ session: name, sql, res: this.execTop(s, stmt, sql) })
      out.push(...this.drain())
    }
    return out
  }

  private drain(): Entry[] {
    const out: Entry[] = []
    while (this.wakeQueue.length) {
      const name = this.wakeQueue.shift()!
      const s = this.session(name)
      const p = s.pending
      if (!p || this.status(p.waitingFor) === 'in progress') continue
      s.pending = null
      out.push({ session: name, sql: p.sql, res: this.execTop(s, p.stmt, p.sql, p.snapshot), resumed: true })
    }
    return out
  }

  private toErr(e: unknown): ErrInfo {
    if (e instanceof SqlError) return { severity: 'ERROR', code: e.code, message: e.message, detail: e.detail, hint: e.hint, context: e.context }
    return { severity: 'ERROR', code: 'XX000', message: String((e as Error)?.message ?? e) }
  }

  private failTx(s: Session) {
    const tx = s.tx!
    if (!tx.outcome) this.finish(tx, 'aborted')
    if (tx.explicit) tx.failed = true
    else s.tx = null
  }

  private execTop(s: Session, stmt: Stmt, sql: string, resumeSnap?: Snapshot): Result {
    const tx0 = s.tx
    if (tx0 && tx0.failed && stmt.type !== 'commit' && stmt.type !== 'rollback') {
      return { error: { severity: 'ERROR', code: '25P02', message: 'current transaction is aborted, commands ignored until end of transaction block' } }
    }
    switch (stmt.type) {
      case 'begin': {
        if (s.tx) return { tag: 'BEGIN', notices: ['WARNING:  there is already a transaction in progress'] }
        s.tx = this.newTx(s, true, stmt.level)
        return { tag: 'BEGIN' }
      }
      case 'commit': {
        if (!s.tx) return { tag: 'COMMIT', notices: ['WARNING:  there is no transaction in progress'] }
        const tx = s.tx
        s.tx = null
        if (tx.failed) return { tag: 'ROLLBACK' }
        try {
          this.commit(tx)
          return { tag: 'COMMIT' }
        } catch (e) {
          return { error: this.toErr(e) }
        }
      }
      case 'rollback': {
        if (!s.tx) return { tag: 'ROLLBACK', notices: ['WARNING:  there is no transaction in progress'] }
        const tx = s.tx
        s.tx = null
        if (!tx.outcome) this.finish(tx, 'aborted')
        return { tag: 'ROLLBACK' }
      }
      case 'set_iso': {
        if (!s.tx) return { tag: 'SET', notices: ['WARNING:  SET TRANSACTION can only be used in transaction blocks'] }
        if (s.tx.ranQuery) {
          this.failTx(s)
          return { error: { severity: 'ERROR', code: '25001', message: 'SET TRANSACTION ISOLATION LEVEL must be called before any query' } }
        }
        s.tx.isoLabel = stmt.level
        s.tx.iso = normIso(stmt.level)
        return { tag: 'SET' }
      }
      case 'show': {
        if (stmt.name !== 'transaction_isolation') return { error: { severity: 'ERROR', code: '42704', message: `unrecognized configuration parameter "${stmt.name}"` } }
        return { tag: 'SHOW', cols: ['transaction_isolation'], rows: [[s.tx ? s.tx.isoLabel : s.defaultIso]] }
      }
      case 'vacuum': {
        if (s.tx) {
          this.failTx(s)
          return { error: { severity: 'ERROR', code: '25001', message: 'VACUUM cannot run inside a transaction block' } }
        }
        try {
          return this.vacuum(stmt.table)
        } catch (e) {
          return { error: this.toErr(e) }
        }
      }
    }
    if (!s.tx) s.tx = this.newTx(s, false)
    const implicit = !s.tx.explicit
    const tx = s.tx
    try {
      const snap = resumeSnap ?? (stmt.type === 'create_table' || stmt.type === 'create_index' || stmt.type === 'drop_index' || stmt.type === 'drop_table' ? this.takeSnapshot(tx.xid) : this.snapshotFor(tx))
      const res = this.execStmt(tx, stmt, snap)
      if (res.waiting) {
        s.pending = { stmt, sql, snapshot: snap, waitingFor: res.waiting.xid, what: res.waiting.what, since: ++this.seq }
        const holder = this.holderOf(res.waiting.xid)
        res.waiting.blocker = holder?.name
        const cycle = this.findCycle(s)
        if (cycle) {
          s.pending = null
          const detail = cycle.map((c) => `Process ${c.from.pid} waits for ShareLock on transaction ${c.xid}; blocked by process ${c.to.pid}.`).join('\n')
          throw new SqlError('deadlock detected', '40P01', { detail, hint: 'See server log for query details.', context: res.waiting.what })
        }
        return res
      }
      if (implicit) {
        s.tx = null
        this.commit(tx)
      }
      return res
    } catch (e) {
      const err = this.toErr(e)
      if (s.tx === tx) this.failTx(s)
      else if (!tx.outcome) this.finish(tx, 'aborted')
      return { error: err }
    }
  }

  holderOf(xid: number): Session | undefined {
    for (const s of this.sessions.values()) if (s.tx && s.tx.xid === xid) return s
    return undefined
  }

  /** Lock waits as a waits-for graph: session → session holding the xid it waits on. */
  waits(): { from: string; to: string; xid: number; what: string }[] {
    const out: { from: string; to: string; xid: number; what: string }[] = []
    for (const s of this.sessions.values()) {
      if (!s.pending) continue
      const h = this.holderOf(s.pending.waitingFor)
      if (h) out.push({ from: s.name, to: h.name, xid: s.pending.waitingFor, what: s.pending.what })
    }
    return out
  }

  private findCycle(start: Session): { from: Session; to: Session; xid: number }[] | null {
    const path: { from: Session; to: Session; xid: number }[] = []
    let cur: Session = start
    const seen = new Set<string>()
    while (cur.pending) {
      const h = this.holderOf(cur.pending.waitingFor)
      if (!h) return null
      path.push({ from: cur, to: h, xid: cur.pending.waitingFor })
      if (h === start) return path
      if (seen.has(h.name)) return null
      seen.add(h.name)
      cur = h
    }
    return null
  }

  // ----------------------------------------------------------- storage
  table(name: string): Table {
    const t = this.tables.get(name)
    if (!t) throw new SqlError(`relation "${name}" does not exist`, '42P01')
    return t
  }
  tableIndexes(t: Table): Index[] {
    return [...this.indexes.values()].filter((i) => i.table === t.name)
  }

  private place(t: Table): { page: number; slot: number } {
    // like the free space map: first page with room (fast path: the last page)
    const lastP = t.pages.length - 1
    let p = lastP >= 0 && t.pages[lastP].used < this.rowsPerPage && !t.holes ? lastP : t.pages.findIndex((pg) => pg.used < this.rowsPerPage)
    if (p < 0) {
      t.pages.push({ used: 0, allVisible: false, nextSlot: 1, free: [] })
      p = t.pages.length - 1
    }
    const pg = t.pages[p]
    pg.used++
    pg.allVisible = false
    pg.free.sort((a, b) => a - b)
    const slot = pg.free.length ? pg.free.shift()! : pg.nextSlot++
    return { page: p, slot }
  }

  private addTuple(t: Table, values: Value[], xmin: number): Tuple {
    const { page, slot } = this.place(t)
    const tup: Tuple = { tid: t.tuples.length, page, slot, xmin, xmax: 0, lockOnly: false, values, next: null, removed: false }
    t.tuples.push(tup)
    this.io.heapWrites++
    for (const ix of this.tableIndexes(t)) this.indexInsert(ix, tup)
    return tup
  }

  private keyOf(ix: Index, tup: Tuple): IKey {
    return [...ix.cols.map((c) => tup.values[c]), tup.tid]
  }
  private indexInsert(ix: Index, tup: Tuple) {
    const before = ix.tree.splits
    ix.tree.insert(this.keyOf(ix, tup))
    const sp = ix.tree.splits - before
    this.io.indexWrites += 1 + sp * 2
    this.io.splits += sp
  }

  /** Load rows that are visible to everyone (frozen), bypassing MVCC. For the data-growth view. */
  bulkLoad(table: string, rows: Value[][]) {
    const t = this.table(table)
    for (const r of rows) this.addTuple(t, r, FROZEN_XID)
    for (const p of t.pages) p.allVisible = true
  }

  rebuildIndexes(order: number) {
    this.indexOrder = order
    for (const ix of this.indexes.values()) {
      const t = this.table(ix.table)
      ix.tree = new BTree<IKey>(order, cmpKey)
      for (const tup of t.tuples) if (!tup.removed) ix.tree.insert(this.keyOf(ix, tup))
    }
  }

  private markDirty(t: Table, tup: Tuple) {
    t.pages[tup.page].allVisible = false
  }

  // ----------------------------------------------------------- statistics (exact, computed on demand)
  private liveTuples(t: Table): Tuple[] {
    return t.tuples.filter((x) => !x.removed && this.status(x.xmin) !== 'aborted' && !(x.xmax && !x.lockOnly && this.status(x.xmax) === 'committed'))
  }
  private statCache = new Map<string, { n: number; nd: number[]; min: Value[]; max: Value[] }>()
  private stats(t: Table) {
    const hit = this.statCache.get(t.name)
    if (hit) return hit
    const live = this.liveTuples(t)
    const n = live.length
    const nd = t.cols.map((_, i) => new Set(live.map((x) => x.values[i])).size || 1)
    const min = t.cols.map((_, i) => live.reduce<Value>((m, x) => (x.values[i] !== null && (m === null || cmpValue(x.values[i], m) < 0) ? x.values[i] : m), null))
    const max = t.cols.map((_, i) => live.reduce<Value>((m, x) => (x.values[i] !== null && (m === null || cmpValue(x.values[i], m) > 0) ? x.values[i] : m), null))
    const st = { n, nd, min, max }
    this.statCache.set(t.name, st)
    return st
  }
  tableStats(name: string) {
    const t = this.table(name)
    let dead = 0
    let live = 0
    for (const x of t.tuples) {
      if (x.removed) continue
      const deadNow = this.status(x.xmin) === 'aborted' || (x.xmax && !x.lockOnly && this.status(x.xmax) === 'committed')
      if (deadNow) dead++
      else live++
    }
    return { live, dead, pages: t.pages.length, allVisible: t.pages.filter((p) => p.allVisible).length, versions: t.tuples.filter((x) => !x.removed).length }
  }

  private selectivity(t: Table, s: Sarg): number {
    const st = this.stats(t)
    if (s.param) return 1 / st.nd[s.col]
    if (s.op === '=') return 1 / st.nd[s.col]
    const lo = st.min[s.col]
    const hi = st.max[s.col]
    if (typeof lo === 'number' && typeof hi === 'number' && typeof s.v === 'number') {
      const span = hi - lo + 1
      let a = lo
      let b = hi
      if (s.op === 'between') {
        a = Math.max(lo, s.v)
        b = Math.min(hi, s.v2 as number)
      } else if (s.op === '<') b = Math.min(hi, s.v - 1)
      else if (s.op === '<=') b = Math.min(hi, s.v)
      else if (s.op === '>') a = Math.max(lo, s.v + 1)
      else if (s.op === '>=') a = Math.max(lo, s.v)
      return Math.max(0, Math.min(1, (b - a + 1) / span))
    }
    return s.op === 'between' ? 0.005 * 50 : 1 / 3
  }

  // ----------------------------------------------------------- planner
  private seqScanPath(sc: Scope, conds: Expr[], scopes: Scope[]): Path {
    const t = sc.table
    const filter = andAll(conds)
    const f = filter ? compile(filter, scopes) : null
    const sargs = conds.map((c) => asSarg(c, sc))
    const sel = sargs.reduce((p, s) => p * (s ? this.selectivity(t, s) : 1 / 3), 1)
    const n = this.stats(t).n
    const estRows = Math.max(conds.length ? 1 : 0, Math.round(n * sel))
    const pages = t.pages.length
    const plan: PlanNode = {
      op: 'Seq Scan',
      target: `on ${t.name}${sc.alias !== t.name ? ' ' + sc.alias : ''}`,
      details: filter ? [`Filter: ${exprSql(filter)}`] : [],
      estRows,
      estCost: pages,
      estPages: pages,
      children: [],
    }
    const tids = new WeakMap<Row, Record<string, number>>()
    const node: ExecNode = {
      plan,
      tids,
      run: (ctx) => {
        if (ctx.tx.iso === 'serializable') ctx.tx.reads.push({ table: t.name })
        ctx.pages += t.pages.length
        plan.actPages = (plan.actPages ?? 0) + t.pages.length
        plan.loops = (plan.loops ?? 0) + 1
        const out: Row[] = []
        let removed = 0
        for (const tup of t.tuples) {
          if (!this.visible(tup, ctx.snap, ctx.tx.xid)) continue
          const r = rowOf(sc.alias, tup)
          if (f && f(r) !== true) {
            removed++
            continue
          }
          tids.set(r, { [sc.alias]: tup.tid })
          out.push(r)
        }
        plan.actRows = (plan.actRows ?? 0) + out.length
        if (filter) {
          const prev = plan.details.find((d) => d.startsWith('Rows Removed by Filter'))
          const tot = (prev ? Number(prev.split(': ')[1]) : 0) + removed
          plan.details = plan.details.filter((d) => !d.startsWith('Rows Removed')).concat(`Rows Removed by Filter: ${tot}`)
        }
        return out
      },
    }
    return { node, estRows, cost: pages }
  }

  private indexPaths(sc: Scope, conds: Expr[], scopes: Scope[], needed: Set<number> | 'all', param?: { col: number; label: string }): Path[] {
    const t = sc.table
    const out: Path[] = []
    const sargs: (Sarg | null)[] = conds.map((c) => asSarg(c, sc))
    if (param) sargs.push({ col: param.col, op: '=', v: null, param: true })
    const st = this.stats(t)
    const leafCap = this.indexOrder - 1
    const visFrac = t.pages.length ? t.pages.filter((p) => p.allVisible).length / t.pages.length : 0
    for (const ix of this.tableIndexes(t)) {
      const eq: Sarg[] = []
      let range: Sarg[] = []
      for (const c of ix.cols) {
        const e = sargs.find((s) => s && s.col === c && s.op === '=')
        if (e) {
          eq.push(e)
          continue
        }
        range = sargs.filter((s): s is Sarg => !!s && s.col === c && s.op !== '=')
        break
      }
      const usable = eq.length > 0 || range.length > 0
      const orderOnly = !usable
      const idxSel = [...eq, ...range].reduce((p, s) => p * this.selectivity(t, s), 1)
      const allSel = sargs.reduce((p, s) => p * (s ? this.selectivity(t, s) : 1 / 3), 1)
      const idxRows = Math.max(1, st.n * idxSel)
      const estRows = Math.max(conds.length || param ? 1 : 0, Math.round(st.n * allSel))
      const height = ix.tree.height()
      const leafPages = Math.max(1, Math.ceil(idxRows / leafCap))
      const covering = needed !== 'all' && [...needed].every((c) => ix.cols.includes(c))
      const heapFetch = covering ? idxRows * (1 - visFrac) : idxRows
      const cost = height * RANDOM_PAGE_COST + (leafPages - 1) + heapFetch * RANDOM_PAGE_COST
      const pagesEst = height + leafPages - 1 + heapFetch
      const used = new Set<Sarg>([...eq, ...range])
      const residual = conds.filter((_, i) => !sargs[i] || !used.has(sargs[i]!))
      const cond = [...eq, ...range].map((s) => {
        const cn = t.cols[s.col].name
        if (s.param) return `(${cn} = ${param!.label})`
        if (s.op === 'between') return `((${cn} >= ${fmtLit(s.v)}) AND (${cn} <= ${fmtLit(s.v2!)}))`
        return `(${cn} ${s.op} ${fmtLit(s.v)})`
      })
      for (const desc of orderOnly ? [false, true] : [false]) {
        const plan: PlanNode = {
          op: covering ? 'Index Only Scan' : 'Index Scan',
          target: `${desc ? 'Backward ' : ''}using ${ix.name} on ${t.name}${sc.alias !== t.name ? ' ' + sc.alias : ''}`,
          details: [...(cond.length ? [`Index Cond: ${cond.length > 1 ? '(' + cond.join(' AND ') + ')' : cond[0]}`] : []), ...(residual.length ? [`Filter: ${exprSql(andAll(residual)!)}`] : [])],
          estRows,
          estCost: round(orderOnly ? st.n / leafCap + height * RANDOM_PAGE_COST + st.n * RANDOM_PAGE_COST * (covering ? 1 - visFrac : 1) : cost),
          estPages: round(orderOnly ? height + st.n / leafCap + st.n : pagesEst),
          children: [],
        }
        const resF = residual.length ? compile(andAll(residual)!, scopes) : null
        const tids = new WeakMap<Row, Record<string, number>>()
        const node: ExecNode = {
          plan,
          tids,
          run: (ctx, pval, stopAfter) => {
            plan.loops = (plan.loops ?? 0) + 1
            const eqVals = eq.map((s) => (s.param ? pval ?? null : s.v))
            let lo: Value | undefined
            let loInc = true
            let hi: Value | undefined
            let hiInc = true
            for (const r of range) {
              if (r.op === 'between') {
                lo = r.v
                hi = r.v2
              } else if (r.op === '>' || r.op === '>=') {
                lo = r.v
                loInc = r.op === '>='
              } else {
                hi = r.v
                hiInc = r.op === '<='
              }
            }
            if (ctx.tx.iso === 'serializable') {
              const first = ix.cols[0]
              if (eqVals.length) ctx.tx.reads.push({ table: t.name, col: first, lo: eqVals[0], hi: eqVals[0] })
              else if (range.length) ctx.tx.reads.push({ table: t.name, col: first, lo: lo ?? null, hi: hi ?? null })
              else ctx.tx.reads.push({ table: t.name })
            }
            const width = ix.cols.length + 1
            const pad = (parts: KeyPart[], fill: KeyPart) => [...parts, ...Array(width - parts.length).fill(fill)]
            const rp = eq.length
            let start: IKey | null = null
            if (!desc) {
              if (lo !== undefined) start = pad([...eqVals, lo], loInc ? LO : HI)
              else if (eqVals.length) start = pad([...eqVals], LO)
            }
            const keys: IKey[] = []
            const res = ix.tree.scan(start, (k) => {
              for (let i = 0; i < eqVals.length; i++) if (cmpValue(k[i] as Value, eqVals[i]) !== 0) return false
              if (hi !== undefined) {
                const c = cmpValue(k[rp] as Value, hi)
                if (c > 0 || (c === 0 && !hiInc)) return false
              }
              if (lo !== undefined && !loInc && cmpValue(k[rp] as Value, lo) === 0) return true
              keys.push(k)
              return desc || stopAfter === undefined || keys.length < stopAfter * 4 + 8
            })
            let pages = res.nodesRead
            if (desc) keys.reverse()
            const out: Row[] = []
            let lastPage = -1
            let fetches = 0
            for (const k of keys) {
              const tup = t.tuples[k[k.length - 1] as number]
              const pg = t.pages[tup.page]
              if (!(covering && pg.allVisible)) {
                if (tup.page !== lastPage) {
                  pages++
                  lastPage = tup.page
                }
                fetches++
              }
              if (!this.visible(tup, ctx.snap, ctx.tx.xid)) continue
              const r = rowOf(sc.alias, tup)
              if (resF && resF(r) !== true) continue
              tids.set(r, { [sc.alias]: tup.tid })
              out.push(r)
              if (stopAfter !== undefined && out.length >= stopAfter) break
            }
            ctx.pages += pages
            plan.actPages = (plan.actPages ?? 0) + pages
            plan.actRows = (plan.actRows ?? 0) + out.length
            if (covering) {
              const prev = plan.details.find((d) => d.startsWith('Heap Fetches'))
              const tot = (prev ? Number(prev.split(': ')[1]) : 0) + fetches
              plan.details = plan.details.filter((d) => !d.startsWith('Heap Fetches')).concat(`Heap Fetches: ${tot}`)
            }
            return out
          },
        }
        out.push({ node, estRows, cost: plan.estCost, ordered: { col: ix.cols[0], desc } })
        if (!orderOnly) out[out.length - 1].ordered = eq.length === 0 ? { col: ix.cols[0], desc: false } : ix.cols.length > eq.length ? { col: ix.cols[eq.length], desc: false } : undefined
      }
    }
    return out
  }

  private bestScan(sc: Scope, conds: Expr[], scopes: Scope[], needed: Set<number> | 'all', order?: { col: number; desc: boolean }, limit?: number): Path {
    const cands: Path[] = [this.seqScanPath(sc, conds, scopes)]
    for (const p of this.indexPaths(sc, conds, scopes, needed)) {
      const fullOrderOnly = !p.node.plan.details.some((d) => d.startsWith('Index Cond'))
      if (fullOrderOnly && !(order && p.ordered && p.ordered.col === order.col && p.ordered.desc === order.desc)) continue
      cands.push(p)
    }
    let best: Path | null = null
    let bestCost = Infinity
    for (const p of cands) {
      let cost = p.cost
      const providesOrder = order && p.ordered && p.ordered.col === order.col && p.ordered.desc === order.desc
      if (order && !providesOrder) cost += p.estRows * 0.01 // toy sort cost (CPU only)
      // an ordered index scan under LIMIT stops early: pay only for the fraction of rows needed (plus the descent)
      if (providesOrder && limit !== undefined && p.estRows > 0) cost = cost * Math.min(1, limit / p.estRows) + RANDOM_PAGE_COST
      if (cost < bestCost) {
        bestCost = cost
        best = p
      }
    }
    return best!
  }

  /** Build an executable plan for a SELECT (also used for UPDATE/DELETE target scans). */
  planSelect(q: SelectStmt): { root: ExecNode; scopes: Scope[]; outCols: string[]; project: (r: Row) => Value[]; primary: Scope } {
    const a: Scope = { alias: q.from.alias, table: this.table(q.from.table) }
    const scopes: Scope[] = [a]
    let b: Scope | undefined
    if (q.join) {
      b = { alias: q.join.alias, table: this.table(q.join.table) }
      if (b.alias === a.alias) throw new SqlError(`table name "${b.alias}" specified more than once`, '42712')
      scopes.push(b)
    }
    // projection
    const outCols: string[] = []
    const fns: Fn[] = []
    const neededA = new Set<number>()
    let needAll = false
    for (const it of q.items) {
      if (it.k === 'star') {
        needAll = true
        for (const s of scopes)
          s.table.cols.forEach((c, i) => {
            outCols.push(c.name)
            fns.push((r) => r[s.alias][i])
          })
      } else if (it.k === 'count') {
        outCols.push('count')
      } else {
        outCols.push(it.alias ?? (it.e.k === 'col' ? it.e.name : '?column?'))
        fns.push(compile(it.e, scopes))
        for (const c of colsIn(it.e)) {
          const r = resolveCol(c, scopes)
          if (r.alias === a.alias) neededA.add(r.idx)
          else if (r.alias === a.alias + SYS) needAll = true
        }
      }
    }
    const isCount = q.items.some((i) => i.k === 'count')
    if (isCount && q.items.length > 1) throw new SqlError('column must appear in the GROUP BY clause or be used in an aggregate function', '42803', { detail: 'GROUP BY is not supported by this teaching engine.' })
    const conds = conjuncts(q.where)
    for (const c of conds) for (const x of colsIn(c)) {
      const r = resolveCol(x, scopes)
      if (r.alias === a.alias) neededA.add(r.idx)
    }
    for (const o of q.orderBy) for (const x of colsIn(o.e)) {
      const r = resolveCol(x, scopes)
      if (r.alias === a.alias) neededA.add(r.idx)
    }
    const needed: Set<number> | 'all' = needAll || q.forUpdate || q.join ? 'all' : neededA
    let root: ExecNode
    let orderedBy: { col: number; desc: boolean } | undefined
    const order1 = q.orderBy.length === 1 && q.orderBy[0].e.k === 'col' && !q.join ? { col: resolveCol(q.orderBy[0].e, scopes).idx, desc: q.orderBy[0].desc } : undefined
    if (!b) {
      const p = this.bestScan(a, conds, scopes, needed, order1, isCount ? undefined : q.limit)
      root = p.node
      if (order1 && p.ordered && p.ordered.col === order1.col && p.ordered.desc === order1.desc) orderedBy = order1
    } else {
      root = this.planJoin(q, a, b, conds, scopes)
    }
    if (q.orderBy.length && !orderedBy) {
      const keys = q.orderBy.map((o) => ({ f: compile(o.e, scopes), desc: o.desc }))
      const child = root
      const plan: PlanNode = { op: 'Sort', details: [`Sort Key: ${q.orderBy.map((o) => exprSql(o.e) + (o.desc ? ' DESC' : '')).join(', ')}`], estRows: child.plan.estRows, estCost: round(child.plan.estCost + child.plan.estRows * 0.01), estPages: child.plan.estPages, children: [child.plan] }
      root = {
        plan,
        tids: child.tids,
        run: (ctx) => {
          const rows = child.run(ctx)
          rows.sort((x, y) => {
            for (const k of keys) {
              const va = k.f(x)
              const vb = k.f(y)
              let c = cmpValue(va, vb)
              if (k.desc) c = va === null ? -1 : vb === null ? 1 : -c
              if (c) return c
            }
            return 0
          })
          plan.actRows = rows.length
          plan.loops = 1
          return rows
        },
      }
    }
    if (isCount) {
      const child = root
      const plan: PlanNode = { op: 'Aggregate', details: [], estRows: 1, estCost: child.plan.estCost, estPages: child.plan.estPages, children: [child.plan] }
      root = {
        plan,
        run: (ctx) => {
          const rows = child.run(ctx)
          plan.actRows = 1
          plan.loops = 1
          return [{ __count: [rows.length] }]
        },
      }
      fns.length = 0
      fns.push((r) => r.__count[0])
    }
    if (q.forUpdate) {
      if (q.join) throw new SqlError('FOR UPDATE on a join is not supported by this teaching engine', '0A000')
      const child = root
      const plan: PlanNode = { op: 'LockRows', details: [], estRows: child.plan.estRows, estCost: child.plan.estCost, estPages: child.plan.estPages, children: [child.plan] }
      root = { plan, tids: child.tids, run: (ctx, p, stop) => {
        const rows = child.run(ctx, p, stop)
        plan.actRows = rows.length
        plan.loops = 1
        return rows
      } }
    }
    if (q.limit !== undefined) {
      const child = root
      const lim = q.limit
      const plan: PlanNode = {
        op: 'Limit',
        details: [],
        estRows: Math.min(lim, child.plan.estRows),
        estCost: round(orderedBy && child.plan.estRows > 0 ? child.plan.estCost * Math.min(1, lim / child.plan.estRows) : child.plan.estCost),
        estPages: round(orderedBy && child.plan.estRows > 0 ? child.plan.estPages * Math.min(1, lim / child.plan.estRows) : child.plan.estPages),
        children: [child.plan],
      }
      const streaming = child.plan.op !== 'Sort' && child.plan.op !== 'Aggregate' && child.plan.op !== 'Nested Loop'
      root = {
        plan,
        tids: child.tids,
        run: (ctx) => {
          const rows = child.run(ctx, undefined, streaming ? lim : undefined).slice(0, lim)
          plan.actRows = rows.length
          plan.loops = 1
          return rows
        },
      }
    }
    return { root, scopes, outCols, project: (r) => fns.map((f) => f(r)), primary: a }
  }

  private planJoin(q: SelectStmt, a: Scope, b: Scope, conds: Expr[], scopes: Scope[]): ExecNode {
    const on = q.join!.on
    const onConj = conjuncts(on)
    const eqJoin = onConj.find((e) => {
      if (e.k !== 'bin' || e.op !== '=' || e.l.k !== 'col' || e.r.k !== 'col') return false
      const x = resolveCol(e.l, scopes)
      const y = resolveCol(e.r, scopes)
      return x.alias !== y.alias
    })
    if (!eqJoin || eqJoin.k !== 'bin') throw new SqlError('this teaching engine needs a JOIN ... ON a.col = b.col equality', '0A000')
    const all = [...conds, ...onConj.filter((e) => e !== eqJoin)]
    const only = (s: Scope) => all.filter((c) => {
      const al = aliasesOf(c, scopes)
      return al.size === 1 && al.has(s.alias)
    })
    const mixed = all.filter((c) => aliasesOf(c, scopes).size > 1)
    const L = resolveCol(eqJoin.l as { name: string; table?: string }, scopes)
    const R = resolveCol(eqJoin.r as { name: string; table?: string }, scopes)
    const side = (s: Scope) => (L.alias === s.alias ? L : R)
    let best: { node: ExecNode; cost: number } | null = null
    for (const [outer, inner] of [
      [a, b],
      [b, a],
    ] as [Scope, Scope][]) {
      const op = this.bestScan(outer, only(outer), scopes, 'all')
      const oc = side(outer)
      const ic = side(inner)
      const label = `${outer.alias}.${outer.table.cols[oc.idx].name}`
      const innerConds = only(inner)
      const idxPaths = this.indexPaths(inner, innerConds, scopes, 'all', { col: ic.idx, label }).filter((p) => p.node.plan.details.some((d) => d.includes(label)))
      const seq = this.seqScanPath(inner, [...innerConds], scopes)
      const innerCands: { p: Path; param: boolean }[] = [{ p: seq, param: false }, ...idxPaths.map((p) => ({ p, param: true }))]
      for (const { p, param } of innerCands) {
        const loops = Math.max(1, op.estRows)
        const cost = op.cost + loops * p.cost
        if (!best || cost < best.cost) {
          const joinF = compile({ k: 'bin', op: '=', l: { k: 'col', table: outer.alias, name: outer.table.cols[oc.idx].name }, r: { k: 'col', table: inner.alias, name: inner.table.cols[ic.idx].name } }, scopes)
          const mixF = mixed.length ? compile(andAll(mixed)!, scopes) : null
          const sel = 1 / Math.max(this.stats(outer.table).nd[oc.idx], this.stats(inner.table).nd[ic.idx])
          const estRows = Math.max(1, Math.round(op.estRows * p.estRows * (param ? 1 : sel)))
          const details = [...(!param ? [`Join Filter: (${label} = ${inner.alias}.${inner.table.cols[ic.idx].name})`] : []), ...(mixed.length ? [`Join Filter: ${exprSql(andAll(mixed)!)}`] : [])]
          const plan: PlanNode = { op: 'Nested Loop', details, estRows, estCost: round(cost), estPages: round(op.node.plan.estPages + loops * p.node.plan.estPages), children: [op.node.plan, p.node.plan] }
          const tids = new WeakMap<Row, Record<string, number>>()
          const outerNode = op.node
          const innerNode = p.node
          best = {
            cost,
            node: {
              plan,
              tids,
              run: (ctx) => {
                const outerRows = outerNode.run(ctx)
                const res: Row[] = []
                for (const orow of outerRows) {
                  const pv = orow[outer.alias][oc.idx]
                  const irows = param ? innerNode.run(ctx, pv) : innerNode.run(ctx)
                  for (const irow of irows) {
                    const r: Row = { ...orow, ...irow }
                    if (!param && joinF(r) !== true) continue
                    if (mixF && mixF(r) !== true) continue
                    res.push(r)
                  }
                }
                plan.actRows = res.length
                plan.loops = 1
                return res
              },
            },
          }
        }
      }
    }
    return best!.node
  }

  // ----------------------------------------------------------- statements
  private execStmt(tx: Tx, stmt: Stmt, snap: Snapshot): Result {
    this.statCache.clear()
    switch (stmt.type) {
      case 'create_table': {
        if (this.tables.has(stmt.name)) throw new SqlError(`relation "${stmt.name}" already exists`, '42P07')
        const names = new Set<string>()
        for (const c of stmt.cols) {
          if (names.has(c.name)) throw new SqlError(`column "${c.name}" specified more than once`, '42701')
          names.add(c.name)
        }
        const pk = stmt.pk.map((n) => {
          const i = stmt.cols.findIndex((c) => c.name === n)
          if (i < 0) throw new SqlError(`column "${n}" named in key does not exist`, '42703')
          return i
        })
        const t: Table = { name: stmt.name, cols: stmt.cols, pk, tuples: [], pages: [] }
        this.tables.set(t.name, t)
        if (pk.length) this.indexes.set(`${t.name}_pkey`, { name: `${t.name}_pkey`, table: t.name, cols: pk, unique: true, primary: true, tree: new BTree<IKey>(this.indexOrder, cmpKey) })
        return { tag: 'CREATE TABLE' }
      }
      case 'drop_table': {
        this.table(stmt.name)
        this.tables.delete(stmt.name)
        for (const ix of [...this.indexes.values()]) if (ix.table === stmt.name) this.indexes.delete(ix.name)
        return { tag: 'DROP TABLE' }
      }
      case 'create_index': {
        const t = this.table(stmt.table)
        if (this.indexes.has(stmt.name) || this.tables.has(stmt.name)) throw new SqlError(`relation "${stmt.name}" already exists`, '42P07')
        const cols = stmt.cols.map((n) => {
          const i = t.cols.findIndex((c) => c.name === n)
          if (i < 0) throw new SqlError(`column "${n}" does not exist`, '42703')
          return i
        })
        const ix: Index = { name: stmt.name, table: t.name, cols, unique: stmt.unique, primary: false, tree: new BTree<IKey>(this.indexOrder, cmpKey) }
        if (stmt.unique) {
          const live = this.liveTuples(t)
          const seen = new Set<string>()
          for (const x of live) {
            const k = JSON.stringify(cols.map((c) => x.values[c]))
            if (seen.has(k)) throw new SqlError(`could not create unique index "${stmt.name}"`, '23505', { detail: `Key (${stmt.cols.join(', ')})=(${cols.map((c) => fmtValue(x.values[c])).join(', ')}) is duplicated.` })
            seen.add(k)
          }
        }
        for (const tup of t.tuples) if (!tup.removed) ix.tree.insert(this.keyOf(ix, tup))
        this.io.indexWrites += ix.tree.stats().nodes
        this.indexes.set(ix.name, ix)
        return { tag: 'CREATE INDEX' }
      }
      case 'drop_index': {
        const ix = this.indexes.get(stmt.name)
        if (!ix) throw new SqlError(`index "${stmt.name}" does not exist`, '42704')
        if (ix.primary)
          throw new SqlError(`cannot drop index ${ix.name} because constraint ${ix.name} on table ${ix.table} requires it`, '2BP01', { hint: `You can drop constraint ${ix.name} on table ${ix.table} instead.` })
        this.indexes.delete(ix.name)
        return { tag: 'DROP INDEX' }
      }
      case 'insert':
        return this.insert(tx, stmt, snap)
      case 'select':
        return this.select(tx, stmt, snap, false, false)
      case 'explain':
        return this.select(tx, stmt.stmt, snap, true, stmt.analyze)
      case 'update':
      case 'delete':
        return this.modify(tx, stmt, snap)
      default:
        throw new SqlError('unsupported statement', '0A000')
    }
  }

  private insert(tx: Tx, stmt: Extract<Stmt, { type: 'insert' }>, _snap: Snapshot): Result {
    void _snap
    const t = this.table(stmt.table)
    const colIdx = stmt.cols ? stmt.cols.map((n) => {
      const i = t.cols.findIndex((c) => c.name === n)
      if (i < 0) throw new SqlError(`column "${n}" of relation "${t.name}" does not exist`, '42703')
      return i
    }) : t.cols.map((_, i) => i)
    const rows: Value[][] = stmt.rows.map((exprs) => {
      if (exprs.length > colIdx.length) throw new SqlError('INSERT has more expressions than target columns', '42601')
      const vals: Value[] = t.cols.map(() => null)
      exprs.forEach((e, j) => {
        const v = compile(e, [])({})
        vals[colIdx[j]] = coerce(v, t.cols[colIdx[j]].type, t.cols[colIdx[j]].name)
      })
      for (const p of t.pk) if (vals[p] === null) throw new SqlError(`null value in column "${t.cols[p].name}" of relation "${t.name}" violates not-null constraint`, '23502')
      return vals
    })
    // unique checks (may wait for an in-progress inserter/deleter, like PostgreSQL)
    for (const ix of this.tableIndexes(t).filter((i) => i.unique)) {
      const batch = new Set<string>()
      for (const vals of rows) {
        const kv = ix.cols.map((c) => vals[c])
        const ks = JSON.stringify(kv)
        const dupDetail = `Key (${ix.cols.map((c) => t.cols[c].name).join(', ')})=(${kv.map(fmtValue).join(', ')}) already exists.`
        const cname = ix.primary ? ix.name : ix.name
        if (batch.has(ks)) throw new SqlError(`duplicate key value violates unique constraint "${cname}"`, '23505', { detail: dupDetail })
        batch.add(ks)
        const start: IKey = [...kv, LO]
        let conflict: { wait?: number; dup?: boolean } | null = null
        ix.tree.scan(start, (k) => {
          for (let i = 0; i < kv.length; i++) if (cmpValue(k[i] as Value, kv[i]) !== 0) return false
          const tup = t.tuples[k[k.length - 1] as number]
          if (tup.removed) return true
          const xs = this.status(tup.xmin)
          if (xs === 'aborted') return true
          if (tup.xmax && !tup.lockOnly && tup.xmax !== tx.xid) {
            const ds = this.status(tup.xmax)
            if (ds === 'committed') return true
            if (ds === 'in progress') {
              conflict = { wait: tup.xmax }
              return false
            }
          }
          if (tup.xmax && !tup.lockOnly && tup.xmax === tx.xid) return true
          if (xs === 'in progress' && tup.xmin !== tx.xid) {
            conflict = { wait: tup.xmin }
            return false
          }
          conflict = { dup: true }
          return false
        })
        const c = conflict as { wait?: number; dup?: boolean } | null
        if (c?.wait) {
          this.assignXid(tx)
          return { waiting: { xid: c.wait, what: `while inserting index tuple in relation "${ix.name}"` } }
        }
        if (c?.dup) throw new SqlError(`duplicate key value violates unique constraint "${cname}"`, '23505', { detail: dupDetail })
      }
    }
    const xid = this.assignXid(tx)
    for (const vals of rows) {
      this.addTuple(t, vals, xid)
      tx.writes.push({ table: t.name, values: vals })
    }
    return { tag: `INSERT 0 ${rows.length}` }
  }

  /**
   * Row-lock acquisition with PostgreSQL semantics. For each target version:
   * wait if another in-progress transaction holds it; under READ COMMITTED follow
   * the update chain to the newest committed version and re-check the WHERE
   * clause (EvalPlanQual); under REPEATABLE READ / SERIALIZABLE a concurrent
   * committed update is a serialization failure.
   */
  private lockTargets(tx: Tx, t: Table, targets: Tuple[], recheck: (t: Tuple) => boolean, verb: 'updating' | 'deleting' | 'locking'): { ok: Tuple[] } | { wait: number; what: string } {
    const ok: Tuple[] = []
    for (const t0 of targets) {
      let cur = t0
      for (;;) {
        const what = `while ${verb} tuple (${cur.page},${cur.slot}) in relation "${t.name}"`
        if (cur.xmax === 0 || cur.xmax === tx.xid || this.status(cur.xmax) === 'aborted') {
          ok.push(cur)
          break
        }
        const st = this.status(cur.xmax)
        if (st === 'in progress') return { wait: cur.xmax, what }
        if (cur.lockOnly) {
          ok.push(cur)
          break
        }
        if (tx.iso !== 'read committed') {
          throw new SqlError(`could not serialize access due to concurrent ${cur.next === null ? 'delete' : 'update'}`, '40001')
        }
        if (cur.next === null) break // deleted by a committed transaction: skip
        cur = t.tuples[cur.next]
        if (!recheck(cur)) break
      }
    }
    return { ok }
  }

  private select(tx: Tx, q: SelectStmt, snap: Snapshot, explain: boolean, analyze: boolean): Result {
    const pl = this.planSelect(q)
    if (explain && !analyze) return { tag: 'EXPLAIN', plan: pl.root.plan, analyze: false }
    const ctx: ExecCtx = { tx, snap, pages: 0 }
    const rows = pl.root.run(ctx)
    rollup(pl.root.plan)
    if (q.forUpdate) {
      const t = pl.primary.table
      const where = q.where ? compile(q.where, pl.scopes) : null
      const targets = rows.map((r) => t.tuples[pl.root.tids!.get(r)![pl.primary.alias]])
      this.assignXid(tx)
      const lk = this.lockTargets(tx, t, targets, (tup) => !where || where(rowOf(pl.primary.alias, tup)) === true, 'locking')
      if ('wait' in lk) return { waiting: { xid: lk.wait, what: lk.what } }
      for (const tup of lk.ok) {
        if (tup.xmax === tx.xid && !tup.lockOnly) continue
        tup.xmax = tx.xid
        tup.lockOnly = true
        this.markDirty(t, tup)
      }
      const outRows = lk.ok.map((tup) => pl.project(rowOf(pl.primary.alias, tup)))
      return { tag: `SELECT ${outRows.length}`, cols: pl.outCols, rows: outRows, pagesRead: ctx.pages }
    }
    if (explain) return { tag: 'EXPLAIN', plan: pl.root.plan, analyze: true, pagesRead: ctx.pages }
    return { tag: `SELECT ${rows.length}`, cols: pl.outCols, rows: rows.map(pl.project), pagesRead: ctx.pages }
  }

  private modify(tx: Tx, stmt: Extract<Stmt, { type: 'update' | 'delete' }>, snap: Snapshot): Result {
    const t = this.table(stmt.table)
    const q: SelectStmt = { type: 'select', items: [{ k: 'star' }], from: { table: t.name, alias: t.name }, where: stmt.where, orderBy: [], forUpdate: false }
    const pl = this.planSelect(q)
    const scopes = pl.scopes
    const sets = stmt.type === 'update' ? stmt.sets.map((s) => {
      const idx = t.cols.findIndex((c) => c.name === s.col)
      if (idx < 0) throw new SqlError(`column "${s.col}" of relation "${t.name}" does not exist`, '42703')
      return { idx, f: compile(s.e, scopes) }
    }) : []
    const ctx: ExecCtx = { tx, snap, pages: 0 }
    const rows = pl.root.run(ctx)
    const targets = rows.map((r) => t.tuples[pl.root.tids!.get(r)![t.name]])
    const where = stmt.where ? compile(stmt.where, scopes) : null
    this.assignXid(tx)
    const lk = this.lockTargets(tx, t, targets, (tup) => !where || where(rowOf(t.name, tup)) === true, stmt.type === 'update' ? 'updating' : 'deleting')
    if ('wait' in lk) return { waiting: { xid: lk.wait, what: lk.what } }
    // compute new values first (errors must not leave partial changes)
    const news = lk.ok.map((tup) => {
      if (stmt.type === 'delete') return null
      const nv = [...tup.values]
      for (const s of sets) nv[s.idx] = coerce(s.f(rowOf(t.name, tup)), t.cols[s.idx].type, t.cols[s.idx].name)
      for (const p of t.pk) if (nv[p] === null) throw new SqlError(`null value in column "${t.cols[p].name}" of relation "${t.name}" violates not-null constraint`, '23502')
      return nv
    })
    // unique check for changed keys (simplified: no waiting here)
    if (stmt.type === 'update') {
      for (const ix of this.tableIndexes(t).filter((i) => i.unique)) {
        const changing = new Set(lk.ok.map((x) => x.tid))
        const live = this.liveTuples(t).filter((x) => !changing.has(x.tid))
        const seen = new Set(live.map((x) => JSON.stringify(ix.cols.map((c) => x.values[c]))))
        for (let i = 0; i < news.length; i++) {
          const kv = ix.cols.map((c) => news[i]![c])
          const ks = JSON.stringify(kv)
          if (seen.has(ks)) throw new SqlError(`duplicate key value violates unique constraint "${ix.name}"`, '23505', { detail: `Key (${ix.cols.map((c) => t.cols[c].name).join(', ')})=(${kv.map(fmtValue).join(', ')}) already exists.` })
          seen.add(ks)
        }
      }
    }
    lk.ok.forEach((tup, i) => {
      tup.xmax = tx.xid
      tup.lockOnly = false
      this.markDirty(t, tup)
      tx.writes.push({ table: t.name, values: tup.values })
      const nv = news[i]
      if (nv) {
        const n = this.addTuple(t, nv, tx.xid)
        tup.next = n.tid
        tx.writes.push({ table: t.name, values: nv })
      }
    })
    return { tag: `${stmt.type === 'update' ? 'UPDATE' : 'DELETE'} ${lk.ok.length}`, pagesRead: ctx.pages }
  }

  /** Oldest xid any running transaction might still consider in progress. */
  oldestXmin(): number {
    let m = this.nextXid
    for (const s of this.sessions.values()) {
      const tx = s.tx
      if (!tx || tx.outcome) continue
      if (tx.xid) m = Math.min(m, tx.xid)
      if (tx.snapshot && tx.iso !== 'read committed') m = Math.min(m, tx.snapshot.xmin)
    }
    return m
  }

  /** Can VACUUM remove this version right now? */
  removable(t: Tuple, horizon = this.oldestXmin()): boolean {
    if (t.removed) return false
    if (this.status(t.xmin) === 'aborted') return true
    return !!t.xmax && !t.lockOnly && this.status(t.xmax) === 'committed' && t.xmax < horizon
  }

  private vacuum(name?: string): Result {
    const tables = name ? [this.table(name)] : [...this.tables.values()]
    const horizon = this.oldestXmin()
    const notices: string[] = []
    for (const t of tables) {
      let removed = 0
      let keep = 0
      for (const tup of t.tuples) {
        if (tup.removed) continue
        if (this.removable(tup, horizon)) {
          for (const ix of this.tableIndexes(t)) ix.tree.delete(this.keyOf(ix, tup))
          tup.removed = true
          t.pages[tup.page].used--
          t.pages[tup.page].free.push(tup.slot)
          t.holes = true
          removed++
        } else if (tup.xmax && !tup.lockOnly && this.status(tup.xmax) === 'committed') keep++
      }
      t.pages.forEach((pg, pi) => {
        pg.allVisible = t.tuples.every(
          (x) => x.page !== pi || x.removed || ((x.xmin === FROZEN_XID || (this.status(x.xmin) === 'committed' && x.xmin < horizon)) && (x.xmax === 0 || x.lockOnly || this.status(x.xmax) === 'aborted')),
        )
      })
      notices.push(`INFO:  vacuuming "${t.name}": removed ${removed} dead row versions; ${keep} dead but not yet removable (oldest xmin ${horizon}); ${t.pages.length} pages, ${t.pages.filter((p) => p.allVisible).length} all-visible`)
    }
    return { tag: 'VACUUM', notices }
  }

  // ----------------------------------------------------------- UI helpers
  sessionState(name: string): { state: 'idle' | 'active' | 'failed' | 'waiting'; xid: number; iso: IsoLevel; snapshot: Snapshot | null; waitingFor?: number; what?: string } {
    const s = this.session(name)
    if (s.pending) return { state: 'waiting', xid: s.tx?.xid ?? 0, iso: s.tx?.isoLabel ?? s.defaultIso, snapshot: s.tx?.snapshot ?? null, waitingFor: s.pending.waitingFor, what: s.pending.what }
    if (!s.tx) return { state: 'idle', xid: 0, iso: s.defaultIso, snapshot: null }
    return { state: s.tx.failed ? 'failed' : 'active', xid: s.tx.xid, iso: s.tx.isoLabel, snapshot: s.tx.iso === 'read committed' ? null : s.tx.snapshot }
  }
}

/** Parent nodes report the pages read by their whole subtree (like EXPLAIN's BUFFERS counts). */
function rollup(p: PlanNode): number {
  const kids = p.children.reduce((a, c) => a + rollup(c), 0)
  if (p.loops !== undefined) p.actPages = (p.children.length ? kids : 0) + (p.children.length ? 0 : p.actPages ?? 0)
  return p.actPages ?? 0
}

function fmtLit(v: Value): string {
  return typeof v === 'string' ? `'${v}'` : fmtValue(v)
}

/** Format a plan tree like EXPLAIN's text output (with the toy cost model). */
export function planText(p: PlanNode, analyze: boolean, depth = 0): string {
  const pad = depth === 0 ? '' : ' '.repeat(depth * 6 - 4) + '->  '
  const dpad = ' '.repeat(depth === 0 ? 2 : depth * 6 + 2)
  let line = `${pad}${p.op}${p.target ? ' ' + p.target : ''}  (cost=${p.estCost} rows=${p.estRows} pages≈${p.estPages})`
  if (analyze) line += p.loops === undefined ? ' (never executed)' : ` (actual rows=${p.actRows ?? 0} pages=${p.actPages ?? 0} loops=${p.loops})`
  const lines = [line, ...p.details.filter((d) => analyze || !/^(Rows Removed|Heap Fetches)/.test(d)).map((d) => dpad + d)]
  for (const c of p.children) lines.push(planText(c, analyze, depth + 1))
  return lines.join('\n')
}

/** Format a result like psql would print it. */
export function resultText(r: Result): string {
  const out: string[] = []
  for (const n of r.notices ?? []) out.push(n)
  if (r.error) {
    out.push(`${r.error.severity}:  ${r.error.message}`)
    if (r.error.detail) out.push(...r.error.detail.split('\n').map((d, i) => (i === 0 ? `DETAIL:  ${d}` : `${d}`)))
    if (r.error.hint) out.push(`HINT:  ${r.error.hint}`)
    if (r.error.context) out.push(`CONTEXT:  ${r.error.context}`)
    return out.join('\n')
  }
  if (r.waiting) return `… waiting for ShareLock on transaction ${r.waiting.xid}${r.waiting.blocker ? ` (held by session ${r.waiting.blocker})` : ''}`
  if (r.plan) return planText(r.plan, !!r.analyze)
  if (r.cols && r.rows) {
    const w = r.cols.map((c, i) => Math.max(c.length, ...r.rows!.map((row) => fmtValue(row[i]).length)))
    out.push(r.cols.map((c, i) => ' ' + c.padEnd(w[i])).join(' |'))
    out.push(w.map((x) => '-'.repeat(x + 2)).join('+'))
    for (const row of r.rows) out.push(row.map((v, i) => ' ' + (typeof v === 'number' ? fmtValue(v).padStart(w[i]) : fmtValue(v).padEnd(w[i]))).join(' |'))
    out.push(`(${r.rows.length} row${r.rows.length === 1 ? '' : 's'})`)
    return out.join('\n')
  }
  if (r.tag) out.push(r.tag)
  return out.join('\n')
}
