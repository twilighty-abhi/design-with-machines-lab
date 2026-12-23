/**
 * Lexer + recursive-descent parser for the teaching engine's SQL subset.
 * Error messages follow PostgreSQL's wording where the same situation exists.
 */

export type Value = number | string | boolean | null
export type ColType = 'int' | 'text' | 'bool'
export type IsoLevel = 'read uncommitted' | 'read committed' | 'repeatable read' | 'serializable'

export type BinOp = '=' | '<>' | '<' | '<=' | '>' | '>=' | '+' | '-' | '*' | 'AND' | 'OR'
export type Expr =
  | { k: 'lit'; v: Value }
  | { k: 'col'; table?: string; name: string }
  | { k: 'bin'; op: BinOp; l: Expr; r: Expr }
  | { k: 'not'; e: Expr }
  | { k: 'neg'; e: Expr }
  | { k: 'between'; e: Expr; lo: Expr; hi: Expr; not: boolean }
  | { k: 'isnull'; e: Expr; not: boolean }

export type SelectItem = { k: 'star' } | { k: 'count' } | { k: 'expr'; e: Expr; alias?: string }
export interface FromItem {
  table: string
  alias: string
}
export interface SelectStmt {
  type: 'select'
  items: SelectItem[]
  from: FromItem
  join?: FromItem & { on: Expr }
  where?: Expr
  orderBy: { e: Expr; desc: boolean }[]
  limit?: number
  forUpdate: boolean
}
export type Stmt =
  | { type: 'create_table'; name: string; cols: { name: string; type: ColType }[]; pk: string[] }
  | { type: 'create_index'; name: string; table: string; cols: string[]; unique: boolean }
  | { type: 'drop_index'; name: string }
  | { type: 'drop_table'; name: string }
  | { type: 'insert'; table: string; cols?: string[]; rows: Expr[][] }
  | SelectStmt
  | { type: 'update'; table: string; sets: { col: string; e: Expr }[]; where?: Expr }
  | { type: 'delete'; table: string; where?: Expr }
  | { type: 'begin'; level?: IsoLevel }
  | { type: 'commit' }
  | { type: 'rollback' }
  | { type: 'set_iso'; level: IsoLevel }
  | { type: 'explain'; analyze: boolean; stmt: SelectStmt }
  | { type: 'vacuum'; table?: string }
  | { type: 'show'; name: string }

export class SqlError extends Error {
  code: string
  detail?: string
  hint?: string
  context?: string
  constructor(message: string, code = '42601', extra?: { detail?: string; hint?: string; context?: string }) {
    super(message)
    this.code = code
    this.detail = extra?.detail
    this.hint = extra?.hint
    this.context = extra?.context
  }
}

type TokKind = 'id' | 'num' | 'str' | 'sym' | 'eof'
interface Tok {
  t: TokKind
  v: string
  /** upper-cased identifier, for keyword matching */
  u: string
  /** source text, for error messages */
  raw?: string
}

export function lex(src: string): Tok[] {
  const out: Tok[] = []
  let i = 0
  while (i < src.length) {
    const c = src[i]
    if (/\s/.test(c)) {
      i++
      continue
    }
    if (c === '-' && src[i + 1] === '-') {
      while (i < src.length && src[i] !== '\n') i++
      continue
    }
    if (/[A-Za-z_]/.test(c)) {
      let j = i
      while (j < src.length && /[A-Za-z0-9_]/.test(src[j])) j++
      const v = src.slice(i, j)
      out.push({ t: 'id', v: v.toLowerCase(), u: v.toUpperCase(), raw: v })
      i = j
      continue
    }
    if (c === '"') {
      const j = src.indexOf('"', i + 1)
      if (j < 0) throw new SqlError('unterminated quoted identifier at or near "' + src.slice(i) + '"')
      const v = src.slice(i + 1, j)
      out.push({ t: 'id', v, u: '\u0000' + v })
      i = j + 1
      continue
    }
    if (/[0-9]/.test(c)) {
      let j = i
      while (j < src.length && /[0-9]/.test(src[j])) j++
      out.push({ t: 'num', v: src.slice(i, j), u: '' })
      i = j
      continue
    }
    if (c === "'") {
      let j = i + 1
      let s = ''
      for (;;) {
        if (j >= src.length) throw new SqlError(`unterminated quoted string at or near "${src.slice(i)}"`)
        if (src[j] === "'") {
          if (src[j + 1] === "'") {
            s += "'"
            j += 2
            continue
          }
          break
        }
        s += src[j++]
      }
      out.push({ t: 'str', v: s, u: '' })
      i = j + 1
      continue
    }
    const two = src.slice(i, i + 2)
    if (['<=', '>=', '<>', '!='].includes(two)) {
      out.push({ t: 'sym', v: two === '!=' ? '<>' : two, u: '' })
      i += 2
      continue
    }
    if ('(),;*=<>+-.'.includes(c)) {
      out.push({ t: 'sym', v: c, u: '' })
      i++
      continue
    }
    throw new SqlError(`syntax error at or near "${c}"`)
  }
  out.push({ t: 'eof', v: '', u: '' })
  return out
}

const RESERVED = new Set(
  'SELECT FROM WHERE AND OR NOT ORDER BY LIMIT JOIN INNER ON AS GROUP INSERT INTO VALUES UPDATE SET DELETE CREATE TABLE INDEX DROP BEGIN COMMIT ROLLBACK FOR BETWEEN IS NULL TRUE FALSE ASC DESC EXPLAIN PRIMARY KEY UNIQUE'.split(
    ' ',
  ),
)

class Parser {
  toks: Tok[]
  i = 0
  constructor(toks: Tok[]) {
    this.toks = toks
  }
  get cur() {
    return this.toks[this.i]
  }
  err(): never {
    const c = this.cur
    if (c.t === 'eof') throw new SqlError('syntax error at end of input')
    throw new SqlError(`syntax error at or near "${c.t === 'str' ? "'" + c.v + "'" : (c.raw ?? c.v)}"`)
  }
  isKw(...ks: string[]) {
    return this.cur.t === 'id' && ks.includes(this.cur.u)
  }
  kw(...ks: string[]) {
    if (this.isKw(...ks)) {
      this.i++
      return true
    }
    return false
  }
  expectKw(k: string) {
    if (!this.kw(k)) this.err()
  }
  sym(s: string) {
    if (this.cur.t === 'sym' && this.cur.v === s) {
      this.i++
      return true
    }
    return false
  }
  expectSym(s: string) {
    if (!this.sym(s)) this.err()
  }
  ident(): string {
    const c = this.cur
    if (c.t !== 'id' || RESERVED.has(c.u)) this.err()
    this.i++
    return c.v
  }
  int(): number {
    const c = this.cur
    if (c.t !== 'num') this.err()
    this.i++
    return Number(c.v)
  }

  stmt(): Stmt {
    if (this.kw('SELECT')) return this.select()
    if (this.kw('EXPLAIN')) {
      const analyze = this.kw('ANALYZE') || this.kw('ANALYSE')
      if (this.sym('(')) {
        // EXPLAIN (ANALYZE) form
        const a = this.kw('ANALYZE')
        this.expectSym(')')
        this.expectKw('SELECT')
        return { type: 'explain', analyze: a, stmt: this.select() }
      }
      this.expectKw('SELECT')
      return { type: 'explain', analyze, stmt: this.select() }
    }
    if (this.kw('CREATE')) {
      if (this.kw('TABLE')) return this.createTable()
      const unique = this.kw('UNIQUE')
      this.expectKw('INDEX')
      let name = ''
      if (!this.isKw('ON')) name = this.ident()
      this.expectKw('ON')
      const table = this.ident()
      if (this.kw('USING')) {
        if (!this.kw('BTREE')) throw new SqlError('this teaching engine only implements B-tree indexes', '0A000')
      }
      this.expectSym('(')
      const cols = [this.ident()]
      while (this.sym(',')) cols.push(this.ident())
      this.expectSym(')')
      return { type: 'create_index', name: name || `${table}_${cols.join('_')}_idx`, table, cols, unique }
    }
    if (this.kw('DROP')) {
      if (this.kw('INDEX')) return { type: 'drop_index', name: this.ident() }
      if (this.kw('TABLE')) return { type: 'drop_table', name: this.ident() }
      this.err()
    }
    if (this.kw('INSERT')) {
      this.expectKw('INTO')
      const table = this.ident()
      let cols: string[] | undefined
      if (this.sym('(')) {
        cols = [this.ident()]
        while (this.sym(',')) cols.push(this.ident())
        this.expectSym(')')
      }
      this.expectKw('VALUES')
      const rows: Expr[][] = []
      do {
        this.expectSym('(')
        const r = [this.expr()]
        while (this.sym(',')) r.push(this.expr())
        this.expectSym(')')
        rows.push(r)
      } while (this.sym(','))
      return { type: 'insert', table, cols, rows }
    }
    if (this.kw('UPDATE')) {
      const table = this.ident()
      this.expectKw('SET')
      const sets: { col: string; e: Expr }[] = []
      do {
        const col = this.ident()
        this.expectSym('=')
        sets.push({ col, e: this.expr() })
      } while (this.sym(','))
      const where = this.kw('WHERE') ? this.expr() : undefined
      return { type: 'update', table, sets, where }
    }
    if (this.kw('DELETE')) {
      this.expectKw('FROM')
      const table = this.ident()
      const where = this.kw('WHERE') ? this.expr() : undefined
      return { type: 'delete', table, where }
    }
    if (this.kw('BEGIN') || this.kw('START')) {
      if (!this.kw('TRANSACTION')) this.kw('WORK')
      let level: IsoLevel | undefined
      if (this.kw('ISOLATION')) {
        this.expectKw('LEVEL')
        level = this.iso()
      }
      return { type: 'begin', level }
    }
    if (this.kw('COMMIT') || this.kw('END')) {
      if (!this.kw('TRANSACTION')) this.kw('WORK')
      return { type: 'commit' }
    }
    if (this.kw('ROLLBACK') || this.kw('ABORT')) {
      if (!this.kw('TRANSACTION')) this.kw('WORK')
      return { type: 'rollback' }
    }
    if (this.kw('SET')) {
      this.expectKw('TRANSACTION')
      this.expectKw('ISOLATION')
      this.expectKw('LEVEL')
      return { type: 'set_iso', level: this.iso() }
    }
    if (this.kw('VACUUM')) {
      const table = this.cur.t === 'id' ? this.ident() : undefined
      return { type: 'vacuum', table }
    }
    if (this.kw('SHOW')) return { type: 'show', name: this.ident() }
    this.err()
  }

  iso(): IsoLevel {
    if (this.kw('READ')) {
      if (this.kw('COMMITTED')) return 'read committed'
      if (this.kw('UNCOMMITTED')) return 'read uncommitted'
      this.err()
    }
    if (this.kw('REPEATABLE')) {
      this.expectKw('READ')
      return 'repeatable read'
    }
    if (this.kw('SERIALIZABLE')) return 'serializable'
    this.err()
  }

  createTable(): Stmt {
    const name = this.ident()
    this.expectSym('(')
    const cols: { name: string; type: ColType }[] = []
    let pk: string[] = []
    do {
      if (this.kw('PRIMARY')) {
        this.expectKw('KEY')
        this.expectSym('(')
        pk = [this.ident()]
        while (this.sym(',')) pk.push(this.ident())
        this.expectSym(')')
        continue
      }
      const cname = this.ident()
      const tt = this.cur
      if (tt.t !== 'id') this.err()
      this.i++
      let type: ColType
      if (['INT', 'INTEGER', 'BIGINT', 'INT4', 'INT8', 'SMALLINT'].includes(tt.u)) type = 'int'
      else if (['TEXT', 'VARCHAR'].includes(tt.u)) {
        type = 'text'
        if (this.sym('(')) {
          this.int()
          this.expectSym(')')
        }
      } else if (['BOOL', 'BOOLEAN'].includes(tt.u)) type = 'bool'
      else throw new SqlError(`type "${tt.v}" is not supported by this teaching engine (use int, text or bool)`, '42704')
      if (this.kw('PRIMARY')) {
        this.expectKw('KEY')
        pk = [cname]
      }
      if (this.kw('NOT')) this.expectKw('NULL')
      cols.push({ name: cname, type })
    } while (this.sym(','))
    this.expectSym(')')
    return { type: 'create_table', name, cols, pk }
  }

  from(): FromItem {
    const table = this.ident()
    let alias = table
    if (this.kw('AS')) alias = this.ident()
    else if (this.cur.t === 'id' && !RESERVED.has(this.cur.u) && !['LEFT', 'RIGHT', 'FULL', 'CROSS'].includes(this.cur.u)) alias = this.ident()
    return { table, alias }
  }

  select(): SelectStmt {
    const items: SelectItem[] = []
    do {
      if (this.sym('*')) items.push({ k: 'star' })
      else if (this.cur.t === 'id' && this.cur.u === 'COUNT' && this.toks[this.i + 1]?.v === '(') {
        this.i += 2
        if (!this.sym('*')) throw new SqlError('only COUNT(*) is supported by this teaching engine', '0A000')
        this.expectSym(')')
        if (this.kw('AS')) this.ident()
        items.push({ k: 'count' })
      } else {
        const e = this.expr()
        const alias = this.kw('AS') ? this.ident() : undefined
        items.push({ k: 'expr', e, alias })
      }
    } while (this.sym(','))
    this.expectKw('FROM')
    const from = this.from()
    let join: SelectStmt['join']
    if (this.isKw('LEFT', 'RIGHT', 'FULL', 'CROSS')) throw new SqlError('only inner JOIN ... ON a.x = b.y is supported by this teaching engine', '0A000')
    if (this.kw('INNER') || this.isKw('JOIN')) {
      this.expectKw('JOIN')
      const f = this.from()
      this.expectKw('ON')
      join = { ...f, on: this.expr() }
    }
    if (this.sym(',')) throw new SqlError('comma joins are not supported here; write JOIN ... ON', '0A000')
    const where = this.kw('WHERE') ? this.expr() : undefined
    if (this.isKw('GROUP')) throw new SqlError('GROUP BY is not supported by this teaching engine', '0A000')
    const orderBy: SelectStmt['orderBy'] = []
    if (this.kw('ORDER')) {
      this.expectKw('BY')
      do {
        const e = this.expr()
        let desc = false
        if (this.kw('DESC')) desc = true
        else this.kw('ASC')
        orderBy.push({ e, desc })
      } while (this.sym(','))
    }
    const limit = this.kw('LIMIT') ? this.int() : undefined
    let forUpdate = false
    if (this.kw('FOR')) {
      if (this.kw('UPDATE')) forUpdate = true
      else throw new SqlError('only FOR UPDATE is supported by this teaching engine (not FOR SHARE / NO KEY UPDATE)', '0A000')
    }
    return { type: 'select', items, from, join, where, orderBy, limit, forUpdate }
  }

  // expression grammar: or > and > not > comparison > additive > multiplicative > unary > primary
  expr(): Expr {
    let l = this.and()
    while (this.kw('OR')) l = { k: 'bin', op: 'OR', l, r: this.and() }
    return l
  }
  and(): Expr {
    let l = this.not()
    while (this.kw('AND')) l = { k: 'bin', op: 'AND', l, r: this.not() }
    return l
  }
  not(): Expr {
    if (this.kw('NOT')) return { k: 'not', e: this.not() }
    return this.cmp()
  }
  cmp(): Expr {
    const l = this.add()
    const c = this.cur
    if (c.t === 'sym' && ['=', '<>', '<', '<=', '>', '>='].includes(c.v)) {
      this.i++
      return { k: 'bin', op: c.v as BinOp, l, r: this.add() }
    }
    const neg = this.isKw('NOT') && this.toks[this.i + 1]?.u === 'BETWEEN'
    if (neg) this.i++
    if (this.kw('BETWEEN')) {
      const lo = this.add()
      this.expectKw('AND')
      const hi = this.add()
      return { k: 'between', e: l, lo, hi, not: neg }
    }
    if (this.kw('IS')) {
      const not = this.kw('NOT')
      this.expectKw('NULL')
      return { k: 'isnull', e: l, not }
    }
    return l
  }
  add(): Expr {
    let l = this.mul()
    for (;;) {
      if (this.sym('+')) l = { k: 'bin', op: '+', l, r: this.mul() }
      else if (this.sym('-')) l = { k: 'bin', op: '-', l, r: this.mul() }
      else return l
    }
  }
  mul(): Expr {
    let l = this.unary()
    while (this.sym('*')) l = { k: 'bin', op: '*', l, r: this.unary() }
    return l
  }
  unary(): Expr {
    if (this.sym('-')) return { k: 'neg', e: this.unary() }
    return this.primary()
  }
  primary(): Expr {
    const c = this.cur
    if (this.sym('(')) {
      const e = this.expr()
      this.expectSym(')')
      return e
    }
    if (c.t === 'num') {
      this.i++
      return { k: 'lit', v: Number(c.v) }
    }
    if (c.t === 'str') {
      this.i++
      return { k: 'lit', v: c.v }
    }
    if (c.t === 'id') {
      if (c.u === 'TRUE' || c.u === 'FALSE') {
        this.i++
        return { k: 'lit', v: c.u === 'TRUE' }
      }
      if (c.u === 'NULL') {
        this.i++
        return { k: 'lit', v: null }
      }
      const name = this.ident()
      if (this.sym('.')) return { k: 'col', table: name, name: this.ident() }
      return { k: 'col', name }
    }
    this.err()
  }
}

/** Parse one or more `;`-separated statements. Returns each statement with its source text. */
export function parseScript(src: string): { stmt: Stmt; sql: string }[] {
  // split on ; outside quotes
  const parts: string[] = []
  let cur = ''
  let q = false
  for (const ch of src) {
    if (ch === "'") q = !q
    if (ch === ';' && !q) {
      parts.push(cur)
      cur = ''
    } else cur += ch
  }
  parts.push(cur)
  const out: { stmt: Stmt; sql: string }[] = []
  for (const p of parts) {
    const text = p.replace(/--[^\n]*/g, '').trim()
    if (!text) continue
    out.push({ stmt: parse(text), sql: text })
  }
  return out
}

export function parse(sql: string): Stmt {
  const p = new Parser(lex(sql))
  const s = p.stmt()
  if (p.cur.t !== 'eof') p.err()
  return s
}

/** Render an expression back to SQL (used in EXPLAIN "Filter:" lines). */
export function exprSql(e: Expr): string {
  switch (e.k) {
    case 'lit':
      return e.v === null ? 'NULL' : typeof e.v === 'string' ? `'${e.v.replace(/'/g, "''")}'` : String(e.v)
    case 'col':
      return e.table ? `${e.table}.${e.name}` : e.name
    case 'bin':
      return `(${exprSql(e.l)} ${e.op} ${exprSql(e.r)})`
    case 'not':
      return `(NOT ${exprSql(e.e)})`
    case 'neg':
      return `(-${exprSql(e.e)})`
    case 'between':
      return `(${exprSql(e.e)} ${e.not ? 'NOT ' : ''}BETWEEN ${exprSql(e.lo)} AND ${exprSql(e.hi)})`
    case 'isnull':
      return `(${exprSql(e.e)} IS ${e.not ? 'NOT ' : ''}NULL)`
  }
}
