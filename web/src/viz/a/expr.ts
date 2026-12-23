/**
 * Parser + evaluator for Go constant expressions over int and bool literals.
 * Precedence (Go spec): 5: * / % << >> & &^   4: + - | ^   3: == != < <= > >=   2: &&   1: ||
 * Unary: + - ! ^. Untyped integer constants are exact (BigInt), limited to
 * 512 bits like the gc compiler. Error messages mirror the Go 1.27 compiler.
 */

export type Val = { t: 'int'; v: bigint } | { t: 'bool'; v: boolean }

export interface ENode {
  id: number
  kind: 'lit' | 'unary' | 'binary'
  op?: string
  text?: string
  lit?: Val
  kids: ENode[]
  /** Number of parentheses wrapped around this node in the source. */
  paren: number
}

export class ExprError extends Error {
  nodeId?: number
  kind: 'syntax' | 'compile'
  constructor(kind: 'syntax' | 'compile', msg: string, nodeId?: number) {
    super(msg)
    this.kind = kind
    this.nodeId = nodeId
  }
}

const PREC: Record<string, number> = {
  '*': 5, '/': 5, '%': 5, '<<': 5, '>>': 5, '&': 5, '&^': 5,
  '+': 4, '-': 4, '|': 4, '^': 4,
  '==': 3, '!=': 3, '<': 3, '<=': 3, '>': 3, '>=': 3,
  '&&': 2,
  '||': 1,
}
const OPS = ['&^', '&&', '||', '<<', '>>', '<=', '>=', '==', '!=', '+', '-', '*', '/', '%', '&', '|', '^', '<', '>', '!', '(', ')']

type Tok = { k: 'num' | 'bool' | 'op' | 'eof'; s: string; pos: number }

function lex(src: string): Tok[] {
  const out: Tok[] = []
  let i = 0
  while (i < src.length) {
    const c = src[i]
    if (/\s/.test(c)) { i++; continue }
    const num = /^(0[xX][0-9a-fA-F_]+|0[bB][01_]+|0[oO][0-7_]+|[0-9][0-9_]*)/.exec(src.slice(i))
    if (num) {
      const after = src[i + num[0].length]
      if (after && /[A-Za-z0-9_.]/.test(after)) throw new ExprError('syntax', `syntax error: unsupported number ${src.slice(i).match(/^[\w.]+/)![0]} (only integer literals)`)
      out.push({ k: 'num', s: num[0], pos: i }); i += num[0].length; continue
    }
    const id = /^[A-Za-z_]\w*/.exec(src.slice(i))
    if (id) {
      if (id[0] === 'true' || id[0] === 'false') { out.push({ k: 'bool', s: id[0], pos: i }); i += id[0].length; continue }
      throw new ExprError('syntax', `undefined: ${id[0]} (this tool only supports int and bool literals)`)
    }
    const op = OPS.find((o) => src.startsWith(o, i))
    if (!op) throw new ExprError('syntax', `syntax error: unexpected ${c}`)
    out.push({ k: 'op', s: op, pos: i }); i += op.length
  }
  out.push({ k: 'eof', s: '', pos: src.length })
  return out
}

function parseLit(s: string): bigint {
  const body = s.replace(/_/g, '')
  const ok = /^(0[xX]_?[0-9a-fA-F]+(_[0-9a-fA-F]+)*|0[bB]_?[01]+(_[01]+)*|0[oO]_?[0-7]+(_[0-7]+)*|0_?[0-9]+(_[0-9]+)*|[1-9][0-9]*(_[0-9]+)*|0)$/.test(s)
  if (!ok) throw new ExprError('syntax', `syntax error: '_' must separate successive digits in ${s}`)
  if (/^0[0-7]+$/.test(body)) return BigInt('0o' + body.slice(1))
  if (/^0[0-9]+$/.test(body)) throw new ExprError('syntax', `syntax error: invalid digit in octal literal ${s}`)
  return BigInt(body)
}

export function parse(src: string): ENode {
  const toks = lex(src)
  let p = 0
  let id = 0
  const peek = () => toks[p]
  const next = () => toks[p++]
  function primary(): ENode {
    const t = next()
    if (t.k === 'num') return { id: id++, kind: 'lit', text: t.s, lit: { t: 'int', v: parseLit(t.s) }, kids: [], paren: 0 }
    if (t.k === 'bool') return { id: id++, kind: 'lit', text: t.s, lit: { t: 'bool', v: t.s === 'true' }, kids: [], paren: 0 }
    if (t.k === 'op' && t.s === '(') {
      const e = binary(1)
      const c = next()
      if (c.s !== ')') throw new ExprError('syntax', `syntax error: unexpected ${c.k === 'eof' ? 'end of expression' : c.s}, expected )`)
      e.paren++
      return e
    }
    if (t.k === 'op' && ['-', '+', '!', '^'].includes(t.s)) {
      const x = primary()
      return { id: id++, kind: 'unary', op: t.s, kids: [x], paren: 0 }
    }
    throw new ExprError('syntax', `syntax error: unexpected ${t.k === 'eof' ? 'end of expression' : t.s}, expected expression`)
  }
  function binary(minPrec: number): ENode {
    let left = primary()
    for (;;) {
      const t = peek()
      const pr = t.k === 'op' ? PREC[t.s] : undefined
      if (pr === undefined || pr < minPrec) return left
      next()
      const right = binary(pr + 1)
      left = { id: id++, kind: 'binary', op: t.s, kids: [left, right], paren: 0 }
    }
  }
  if (toks.length === 1) throw new ExprError('syntax', 'type an expression, e.g. 1 + 2 * 3')
  const e = binary(1)
  if (peek().k !== 'eof') throw new ExprError('syntax', `syntax error: unexpected ${peek().s} after expression`)
  return e
}

/** Source-like printing (as the Go compiler prints expressions in errors). */
export function show(n: ENode): string {
  let s: string
  if (n.kind === 'lit') s = n.text!
  else if (n.kind === 'unary') s = n.op! + show(n.kids[0])
  else s = `${show(n.kids[0])} ${n.op} ${show(n.kids[1])}`
  for (let i = 0; i < n.paren; i++) s = `(${s})`
  return s
}
/** Fully parenthesized form, to make precedence visible. */
export function fullParen(n: ENode, top = true): string {
  if (n.kind === 'lit') return n.text!
  if (n.kind === 'unary') return n.op! + fullParen(n.kids[0], false)
  const s = `${fullParen(n.kids[0], false)} ${n.op} ${fullParen(n.kids[1], false)}`
  return top ? s : `(${s})`
}

export const fmtVal = (v: Val) => String(v.v)
const INT64_MIN = -(1n << 63n)
const INT64_MAX = (1n << 63n) - 1n
export const inInt64 = (v: Val) => v.t !== 'int' || (v.v >= INT64_MIN && v.v <= INT64_MAX)
const bitLen = (x: bigint) => (x < 0n ? -x : x).toString(2).length * (x === 0n ? 0 : 1)

function desc(n: ENode, v: Val): string {
  const typ = `untyped ${v.t} constant`
  return show(n) === fmtVal(v) ? `${show(n)} (${typ})` : `${show(n)} (${typ} ${fmtVal(v)})`
}

/** Constant-fold the whole tree like the compiler does (all operands, no short-circuit). Throws ExprError. */
export function typecheck(root: ENode): Map<number, Val> {
  const vals = new Map<number, Val>()
  const go = (n: ENode): Val => {
    let r: Val
    if (n.kind === 'lit') r = n.lit!
    else if (n.kind === 'unary') {
      const x = go(n.kids[0])
      const op = n.op!
      if (op === '!') {
        if (x.t !== 'bool') throw new ExprError('compile', `invalid operation: operator ! not defined on ${desc(n.kids[0], x)}`, n.id)
        r = { t: 'bool', v: !x.v }
      } else {
        if (x.t !== 'int') throw new ExprError('compile', `invalid operation: operator ${op} not defined on ${desc(n.kids[0], x)}`, n.id)
        r = { t: 'int', v: op === '-' ? -x.v : op === '+' ? x.v : -x.v - 1n }
      }
    } else {
      const a = go(n.kids[0])
      const b = go(n.kids[1])
      const op = n.op!
      const isShift = op === '<<' || op === '>>'
      if (isShift) {
        if (a.t !== 'int') throw new ExprError('compile', `invalid operation: shifted operand ${desc(n.kids[0], a)} must be integer`, n.id)
        if (b.t !== 'int') throw new ExprError('compile', `invalid operation: shift count ${desc(n.kids[1], b)} must be integer`, n.id)
        if (b.v < 0n) throw new ExprError('compile', `invalid operation: negative shift count ${desc(n.kids[1], b)}`, n.id)
        if (b.v > 1074n) throw new ExprError('compile', `invalid operation: invalid shift count ${desc(n.kids[1], b)}`, n.id)
        const v = op === '<<' ? a.v << b.v : a.v >> b.v
        if (bitLen(v) > 512) throw new ExprError('compile', 'constant shift overflow', n.id)
        r = { t: 'int', v }
      } else {
        if (a.t !== b.t) throw new ExprError('compile', `invalid operation: ${show(n)} (mismatched types untyped ${a.t} and untyped ${b.t})`, n.id)
        if (a.t === 'bool' && b.t === 'bool') {
          if (op === '&&') r = { t: 'bool', v: a.v && b.v }
          else if (op === '||') r = { t: 'bool', v: a.v || b.v }
          else if (op === '==') r = { t: 'bool', v: a.v === b.v }
          else if (op === '!=') r = { t: 'bool', v: a.v !== b.v }
          else if (['<', '<=', '>', '>='].includes(op))
            throw new ExprError('compile', `invalid operation: ${show(n)} (operator ${op} not defined on untyped bool)`, n.id)
          else throw new ExprError('compile', `invalid operation: operator ${op} not defined on ${desc(n.kids[0], a)}`, n.id)
        } else {
          const x = a.v as bigint
          const y = b.v as bigint
          let v: bigint | boolean
          switch (op) {
            case '+': v = x + y; if (bitLen(v) > 512) throw new ExprError('compile', 'constant addition overflow', n.id); break
            case '-': v = x - y; if (bitLen(v) > 512) throw new ExprError('compile', 'constant subtraction overflow', n.id); break
            case '*': v = x * y; if (bitLen(v) > 512) throw new ExprError('compile', 'constant multiplication overflow', n.id); break
            case '/':
            case '%':
              if (y === 0n) throw new ExprError('compile', 'invalid operation: division by zero', n.id)
              v = op === '/' ? x / y : x % y
              break
            case '&': v = x & y; break
            case '|': v = x | y; break
            case '^': v = x ^ y; break
            case '&^': v = x & ~y; break
            case '==': v = x === y; break
            case '!=': v = x !== y; break
            case '<': v = x < y; break
            case '<=': v = x <= y; break
            case '>': v = x > y; break
            case '>=': v = x >= y; break
            default:
              throw new ExprError('compile', `invalid operation: operator ${op} not defined on ${desc(n.kids[0], a)}`, n.id)
          }
          r = typeof v === 'boolean' ? { t: 'bool', v } : { t: 'int', v }
        }
      }
    }
    vals.set(n.id, r)
    return r
  }
  go(root)
  return vals
}

export interface EvalStep {
  /** Node evaluated (or skipped) in this step. */
  node: number
  /** Values known after this step. */
  done: Set<number>
  /** Nodes skipped because of short-circuit. */
  skipped: Set<number>
  note: string
}

function subtree(n: ENode, acc: Set<number>) {
  acc.add(n.id)
  n.kids.forEach((k) => subtree(k, acc))
}

/** Left-to-right, bottom-up evaluation order with && / || short-circuit. */
export function evalSteps(root: ENode, vals: Map<number, Val>): EvalStep[] {
  const steps: EvalStep[] = []
  const done = new Set<number>()
  const skipped = new Set<number>()
  const push = (node: number, note: string) => steps.push({ node, done: new Set(done), skipped: new Set(skipped), note })
  const go = (n: ENode) => {
    const v = vals.get(n.id)!
    if (n.kind === 'lit') {
      done.add(n.id)
      push(n.id, `Literal \`${n.text}\` is the ${v.t} value **${fmtVal(v)}**.`)
      return
    }
    if (n.kind === 'unary') {
      go(n.kids[0])
      done.add(n.id)
      const x = vals.get(n.kids[0].id)!
      const what = n.op === '!' ? 'logical not' : n.op === '^' ? 'bitwise complement (−x − 1)' : n.op === '-' ? 'negation' : 'unary plus'
      push(n.id, `\`${n.op}${fmtVal(x)}\` (${what}) = **${fmtVal(v)}**`)
      return
    }
    const [l, r] = n.kids
    go(l)
    const lv = vals.get(l.id)!
    if ((n.op === '&&' && lv.v === false) || (n.op === '||' && lv.v === true)) {
      subtree(r, skipped)
      done.add(n.id)
      push(
        n.id,
        `Short-circuit: the left side of \`${n.op}\` is **${lv.v}**, so the result is **${lv.v}** without looking at the right side — it is **not evaluated**.`,
      )
      return
    }
    go(r)
    done.add(n.id)
    const rv = vals.get(r.id)!
    let extra = ''
    if (n.op === '/') extra = ' (integer division truncates toward zero)'
    if (n.op === '%') extra = ' (the sign of the result follows the dividend)'
    if (n.op === '&&' || n.op === '||') extra = ` (left was ${lv.v}, so the right side decides)`
    if (n.op === '>>') extra = ' (arithmetic shift: rounds toward negative infinity)'
    if (n.op === '&^') extra = ' (AND NOT: clear the bits that are set on the right)'
    push(n.id, `\`${fmtVal(lv)} ${n.op} ${fmtVal(rv)}\` = **${fmtVal(v)}**${extra}`)
  }
  go(root)
  return steps
}

export function walk(n: ENode, f: (n: ENode, depth: number) => void, d = 0) {
  f(n, d)
  n.kids.forEach((k) => walk(k, f, d + 1))
}
