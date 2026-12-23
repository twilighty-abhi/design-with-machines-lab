/**
 * Interpreter for the tiny slice language used by SliceViz. Models []int
 * slices as {array, offset, len, cap} headers over shared backing arrays and
 * reproduces Go's compile errors / runtime panics for the supported forms.
 */
import { growSlice } from './slicegrow.ts'

export interface BackingArray {
  id: number
  /** Display label: A, B, C, ... */
  name: string
  cells: number[]
}
export interface SliceHeader {
  arr: number
  off: number
  len: number
  cap: number
}
export interface SliceState {
  arrays: BackingArray[]
  vars: Record<string, SliceHeader>
  /** Order in which variables were declared. */
  order: string[]
  nextArr: number
}
export type LogKind = 'ok' | 'info' | 'err' | 'alloc'
export interface Effect {
  /** Cells written in this statement (array id → indices). */
  written: { arr: number; idx: number }[]
  /** Variables (re)assigned. */
  assigned: string[]
  /** New array allocated. */
  allocated?: number
}
export interface ExecResult {
  state: SliceState
  kind: LogKind
  /** One-line result, e.g. Go output or a panic. */
  result: string
  /** Teaching explanation. */
  explain: string[]
  effect: Effect
}

export const MAX_CAP = 4096

const letter = (n: number) => {
  let s = ''
  n += 1
  while (n > 0) {
    const r = (n - 1) % 26
    s = String.fromCharCode(65 + r) + s
    n = Math.floor((n - 1) / 26)
  }
  return s
}

function clone(st: SliceState): SliceState {
  return {
    arrays: st.arrays.map((a) => ({ ...a, cells: [...a.cells] })),
    vars: Object.fromEntries(Object.entries(st.vars).map(([k, v]) => [k, { ...v }])),
    order: [...st.order],
    nextArr: st.nextArr,
  }
}

function newArray(st: SliceState, cells: number[]): BackingArray {
  const a = { id: st.nextArr, name: letter(st.nextArr), cells }
  st.nextArr++
  st.arrays.push(a)
  return a
}

export function initialState(initial: number[], cap?: number): SliceState {
  const c = Math.max(initial.length, cap ?? initial.length)
  const st: SliceState = { arrays: [], vars: {}, order: [], nextArr: 0 }
  const a = newArray(st, [...initial, ...Array(c - initial.length).fill(0)])
  st.vars.s = { arr: a.id, off: 0, len: initial.length, cap: c }
  st.order.push('s')
  return st
}

/** Go source equivalent of the initial state. */
export function initialSource(initial: number[], cap?: number): string {
  const c = Math.max(initial.length, cap ?? initial.length)
  const lit = `[]int{${[...initial, ...Array(c - initial.length).fill(0)].join(', ')}}`
  return c === initial.length ? `s := ${lit}` : `s := ${lit}[:${initial.length}]`
}

export function values(st: SliceState, h: SliceHeader): number[] {
  const a = st.arrays.find((x) => x.id === h.arr)!
  return a.cells.slice(h.off, h.off + h.len)
}

export const fmtSlice = (v: number[]) => `[${v.join(' ')}]`

/** Arrays referenced by at least one variable. */
export function reachable(st: SliceState): Set<number> {
  return new Set(Object.values(st.vars).map((v) => v.arr))
}

class GoError extends Error {
  kind: 'compile' | 'panic' | 'lab'
  constructor(kind: 'compile' | 'panic' | 'lab', msg: string) {
    super(msg)
    this.kind = kind
  }
}
const compileErr = (m: string) => new GoError('compile', m)
const labErr = (m: string) => new GoError('lab', m)
const panicErr = (m: string) => new GoError('panic', 'panic: runtime error: ' + m)

const IDENT = '[A-Za-z_][A-Za-z0-9_]*'
const INT = '-?\\d+'

function parseInt10(s: string): number {
  const n = Number(s)
  if (!Number.isSafeInteger(n)) throw labErr(`value ${s} is too large for this lab`)
  return n
}

function getVar(st: SliceState, name: string): SliceHeader {
  if (name === '_') throw compileErr('cannot use _ as value')
  const v = st.vars[name]
  if (!v) throw compileErr(`undefined: ${name}`)
  return v
}

function nonNeg(n: number, what = 'index') {
  if (n < 0) throw compileErr(`invalid argument: ${what} ${n} (constant of type int) must not be negative`)
}

/** Evaluate a slice expression `x[a:b]` / `x[a:b:c]` (indices optional per Go rules). */
function sliceExpr(st: SliceState, src: string, parts: (string | undefined)[], full: boolean): { h: SliceHeader; explain: string } {
  const h = getVar(st, src)
  const [as, bs, cs] = parts
  const a = as ? parseInt10(as) : 0
  const b = bs ? parseInt10(bs) : undefined
  const c = cs ? parseInt10(cs) : undefined
  for (const x of [a, b, c]) if (x !== undefined) nonNeg(x)
  // constant indices must be in order (compile time)
  if (full) {
    if (b === undefined) throw compileErr('middle index required in 3-index slice')
    if (c === undefined) throw compileErr('final index required in 3-index slice')
    if (b > c) throw compileErr(`invalid slice indices: ${c} < ${b}`)
    if (a > b) throw compileErr(`invalid slice indices: ${b} < ${a}`)
    if (c > h.cap) throw panicErr(`slice bounds out of range [::${c}] with capacity ${h.cap}`)
    return {
      h: { arr: h.arr, off: h.off + a, len: b - a, cap: c - a },
      explain: `${src}[${a}:${b}:${c}] → len = ${b} − ${a} = ${b - a}, cap = ${c} − ${a} = ${c - a} (the third index limits capacity).`,
    }
  }
  const hi = b ?? h.len
  if (b !== undefined && a > b) throw compileErr(`invalid slice indices: ${b} < ${a}`)
  if (b !== undefined && b > h.cap) throw panicErr(`slice bounds out of range [:${b}] with capacity ${h.cap}`)
  if (a > hi) throw panicErr(`slice bounds out of range [${a}:${hi}]`)
  return {
    h: { arr: h.arr, off: h.off + a, len: hi - a, cap: h.cap - a },
    explain: `${src}[${as ?? ''}:${bs ?? ''}] → len = ${hi} − ${a} = ${hi - a}, cap = ${h.cap} − ${a} = ${h.cap - a}. Same backing array — no copy.`,
  }
}

function assign(st: SliceState, name: string, op: ':=' | '=', h: SliceHeader) {
  if (name === '_') return
  if (op === ':=') {
    if (st.vars[name]) throw compileErr('no new variables on left side of :=')
    st.order.push(name)
  } else if (!st.vars[name]) throw compileErr(`undefined: ${name}`)
  st.vars[name] = h
}

function sharers(st: SliceState, arr: number, idx: number, except?: string): string[] {
  return st.order.filter((n) => {
    if (n === except) return false
    const v = st.vars[n]
    return v.arr === arr && idx >= v.off && idx < v.off + v.len
  })
}

/** Execute one statement. Never throws: errors are returned as results. */
export function execute(prev: SliceState, input: string): ExecResult {
  const src = input.trim().replace(/;$/, '')
  const st = clone(prev)
  const effect: Effect = { written: [], assigned: [] }
  try {
    let m: RegExpMatchArray | null
    // len / cap
    if ((m = src.match(new RegExp(`^(len|cap)\\(\\s*(${IDENT})\\s*\\)$`)))) {
      const h = getVar(st, m[2])
      const n = m[1] === 'len' ? h.len : h.cap
      return {
        state: prev,
        kind: 'info',
        result: `${m[1]}(${m[2]}) = ${n}`,
        explain: [m[1] === 'len' ? 'len = number of elements you can index.' : 'cap = elements from the slice start to the end of its backing array.'],
        effect,
      }
    }
    // fmt.Println(x, y...)
    if ((m = src.match(/^fmt\.Println\((.*)\)$/))) {
      const args = m[1].trim() === '' ? [] : m[1].split(',').map((x) => x.trim())
      const out = args.map((a) => {
        if (/^-?\d+$/.test(a)) return a
        const lm = a.match(new RegExp(`^(len|cap)\\(\\s*(${IDENT})\\s*\\)$`))
        if (lm) { const h = getVar(st, lm[2]); return String(lm[1] === 'len' ? h.len : h.cap) }
        return fmtSlice(values(st, getVar(st, a)))
      })
      return { state: prev, kind: 'ok', result: out.join(' '), explain: [], effect }
    }
    // x[i] = v
    if ((m = src.match(new RegExp(`^(${IDENT})\\s*\\[\\s*(${INT})\\s*\\]\\s*=\\s*(${INT})$`)))) {
      const h = getVar(st, m[1])
      const i = parseInt10(m[2])
      nonNeg(i)
      const v = parseInt10(m[3])
      if (i >= h.len) throw panicErr(`index out of range [${i}] with length ${h.len}`)
      const a = st.arrays.find((x) => x.id === h.arr)!
      a.cells[h.off + i] = v
      effect.written.push({ arr: a.id, idx: h.off + i })
      const others = sharers(st, a.id, h.off + i, m[1])
      const ex = [`Writes ${v} into array ${a.name}[${h.off + i}].`]
      if (others.length)
        ex.push(`Aliasing: ${others.map((o) => `${o}[${h.off + i - st.vars[o].off}]`).join(', ')} see${others.length === 1 ? 's' : ''} the same element — the slices share array ${a.name}.`)
      return { state: st, kind: 'ok', result: `${m[1]} = ${fmtSlice(values(st, h))}`, explain: ex, effect }
    }
    // copy(dst, src) or n := copy(dst, src)
    if ((m = src.match(new RegExp(`^(?:(${IDENT})\\s*(:=|=)\\s*)?copy\\(\\s*(${IDENT})\\s*,\\s*(${IDENT})\\s*\\)$`)))) {
      const d = getVar(st, m[3])
      const s = getVar(st, m[4])
      const n = Math.min(d.len, s.len)
      const sa = st.arrays.find((x) => x.id === s.arr)!
      const da = st.arrays.find((x) => x.id === d.arr)!
      const tmp = sa.cells.slice(s.off, s.off + n)
      for (let i = 0; i < n; i++) {
        da.cells[d.off + i] = tmp[i]
        effect.written.push({ arr: da.id, idx: d.off + i })
      }
      if (m[1]) throw labErr(`this lab only tracks []int variables; use copy(${m[3]}, ${m[4]}) on its own`)
      return {
        state: st,
        kind: 'ok',
        result: `copied ${n} element${n === 1 ? '' : 's'} → ${m[3]} = ${fmtSlice(values(st, d))}`,
        explain: [
          `copy copies min(len(${m[3]}), len(${m[4]})) = min(${d.len}, ${s.len}) = ${n} elements and returns ${n}. It never allocates or changes len.`,
          ...(d.arr === s.arr ? ['Both slices share one array: copy handles the overlap correctly (like memmove).'] : []),
        ],
        effect,
      }
    }
    const lhs = `^(${IDENT})\\s*(:=|=)\\s*`
    // x := make([]int, l[, c])
    if ((m = src.match(new RegExp(`${lhs}make\\(\\s*\\[\\]int\\s*,\\s*(${INT})\\s*(?:,\\s*(${INT})\\s*)?\\)$`)))) {
      const l = parseInt10(m[3])
      const c = m[4] !== undefined ? parseInt10(m[4]) : l
      nonNeg(l)
      nonNeg(c)
      if (l > c) throw compileErr(`invalid argument: length and capacity swapped`)
      if (c > MAX_CAP) throw labErr(`this lab limits capacity to ${MAX_CAP}`)
      const a = newArray(st, Array(c).fill(0))
      assign(st, m[1], m[2] as ':=', { arr: a.id, off: 0, len: l, cap: c })
      effect.assigned.push(m[1])
      effect.allocated = a.id
      return { state: st, kind: 'alloc', result: `${m[1]} = ${fmtSlice(Array(l).fill(0))} (len ${l}, cap ${c})`, explain: [`make allocates a new zeroed array ${a.name} of ${c} ints.`], effect }
    }
    // x := []int{...}
    if ((m = src.match(new RegExp(`${lhs}\\[\\]int\\{([^}]*)\\}$`)))) {
      const vals = m[3].trim() === '' ? [] : m[3].split(',').map((x) => x.trim()).filter((x) => x !== '').map(parseInt10)
      const a = newArray(st, vals)
      assign(st, m[1], m[2] as ':=', { arr: a.id, off: 0, len: vals.length, cap: vals.length })
      effect.assigned.push(m[1])
      effect.allocated = a.id
      return { state: st, kind: 'alloc', result: `${m[1]} = ${fmtSlice(vals)}`, explain: [`A slice literal allocates array ${a.name} with exactly ${vals.length} elements (len = cap = ${vals.length}).`], effect }
    }
    // x := y[a:b] / y[a:b:c]
    if ((m = src.match(new RegExp(`${lhs}(${IDENT})\\s*\\[\\s*(${INT})?\\s*:\\s*(${INT})?\\s*(?::\\s*(${INT})?\\s*)?\\]$`)))) {
      const full = /:[^:]*:/.test(src.slice(src.indexOf('[')))
      const { h, explain } = sliceExpr(st, m[3], [m[4], m[5], m[6]], full)
      assign(st, m[1], m[2] as ':=', h)
      effect.assigned.push(m[1])
      const a = st.arrays.find((x) => x.id === h.arr)!
      return { state: st, kind: 'ok', result: `${m[1]} = ${fmtSlice(values(st, h))} (len ${h.len}, cap ${h.cap})`, explain: [explain, `${m[1]} points at array ${a.name}[${h.off}].`], effect }
    }
    // x := y   (copy the header)
    if ((m = src.match(new RegExp(`${lhs}(${IDENT})$`)))) {
      const h = getVar(st, m[3])
      assign(st, m[1], m[2] as ':=', { ...h })
      effect.assigned.push(m[1])
      return { state: st, kind: 'ok', result: `${m[1]} = ${fmtSlice(values(st, h))}`, explain: [`Assigning a slice copies only its header (ptr, len, cap). ${m[1]} and ${m[3]} now share the same array.`], effect }
    }
    // x = append(y, v1, v2) / append(y, z...)
    if ((m = src.match(new RegExp(`${lhs}append\\(\\s*(${IDENT})\\s*((?:,\\s*[^,]+?\\s*)*)\\)$`)))) {
      const h = getVar(st, m[3])
      const argStr = m[4].replace(/^\s*,/, '').trim()
      let add: number[] = []
      const spread = argStr.match(new RegExp(`^(${IDENT})\\s*\\.\\.\\.$`))
      if (spread) {
        const o = getVar(st, spread[1])
        add = values(st, o)
      } else if (argStr !== '') {
        const toks = argStr.split(',').map((x) => x.trim())
        for (const t of toks) {
          if (!/^-?\d+$/.test(t)) throw labErr(`this lab supports integer literals or one \`x...\` argument (got ${t})`)
          add.push(parseInt10(t))
        }
      }
      const arr = st.arrays.find((x) => x.id === h.arr)!
      const newLen = h.len + add.length
      const explain: string[] = []
      let nh: SliceHeader
      if (newLen <= h.cap) {
        for (let i = 0; i < add.length; i++) {
          arr.cells[h.off + h.len + i] = add[i]
          effect.written.push({ arr: arr.id, idx: h.off + h.len + i })
        }
        nh = { arr: h.arr, off: h.off, len: newLen, cap: h.cap }
        explain.push(
          add.length === 0
            ? 'Nothing to append: the result is the same slice.'
            : `len ${h.len} + ${add.length} = ${newLen} ≤ cap ${h.cap}: fits. Writes into the existing array ${arr.name} — no allocation.`,
        )
        const touched = new Set<string>()
        for (let i = 0; i < add.length; i++) for (const o of sharers(st, arr.id, h.off + h.len + i, m[1])) touched.add(o)
        touched.delete(m[3])
        if (touched.size) explain.push(`⚠ Aliasing: ${[...touched].join(', ')} also see${touched.size === 1 ? 's' : ''} those cells — append overwrote their elements.`)
      } else {
        const g = growSlice(h.cap, newLen)
        if (g.newCap > MAX_CAP) throw labErr(`this lab limits capacity to ${MAX_CAP}`)
        const old = values(st, h)
        const cells = [...old, ...add, ...Array(g.newCap - newLen).fill(0)]
        const na = newArray(st, cells)
        effect.allocated = na.id
        for (let i = 0; i < newLen; i++) effect.written.push({ arr: na.id, idx: i })
        nh = { arr: na.id, off: 0, len: newLen, cap: g.newCap }
        const rule =
          newLen > h.cap * 2
            ? `needed ${newLen} > 2 × ${h.cap}, so use ${newLen}`
            : h.cap < 256
              ? `old cap ${h.cap} < 256, so double: ${g.rawCap}`
              : `old cap ${h.cap} ≥ 256, grow by (cap + 768)/4 until ≥ ${newLen}: ${g.rawCap}`
        explain.push(`len ${h.len} + ${add.length} = ${newLen} > cap ${h.cap}: append allocates a NEW array ${na.name} and copies ${h.len} element${h.len === 1 ? '' : 's'}.`)
        explain.push(
          `Growth: ${rule} → ${g.requestedBytes} bytes` +
            (g.allocBytes !== g.requestedBytes ? ` → rounded up to the ${g.allocBytes}-byte malloc size class` : '') +
            ` → cap ${g.newCap}.`,
        )
      }
      assign(st, m[1], m[2] as ':=', nh)
      effect.assigned.push(m[1])
      if (effect.allocated !== undefined) {
        const still = st.order.filter((n) => st.vars[n].arr === arr.id)
        explain.push(
          still.length
            ? `Old array ${arr.name} is still used by ${still.join(', ')}. ${m[1]} no longer shares memory with ${still.length === 1 ? 'it' : 'them'}.`
            : `Old array ${arr.name} is no longer referenced — garbage, the GC will free it.`,
        )
      }
      return {
        state: st,
        kind: effect.allocated !== undefined ? 'alloc' : 'ok',
        result: `${m[1]} = ${fmtSlice(values(st, nh))} (len ${nh.len}, cap ${nh.cap})`,
        explain,
        effect,
      }
    }
    if (/^(len|cap)\(/.test(src)) throw labErr('use len(x) or cap(x) with a slice variable name')
    throw labErr(
      'not understood. Try: t := s[1:3] · t := s[0:2:3] · s = append(s, 4, 5) · s[0] = 9 · copy(t, s) · len(s) · cap(s) · u := make([]int, 2, 5) · fmt.Println(s, t)',
    )
  } catch (e) {
    if (e instanceof GoError) {
      return {
        state: prev,
        kind: 'err',
        result: e.kind === 'compile' ? `compile error: ${e.message}` : e.kind === 'lab' ? `not supported here: ${e.message}` : e.message,
        explain: [
          e.kind === 'panic'
            ? 'The program would crash here. Nothing changed.'
            : e.kind === 'compile'
              ? 'The compiler rejects this statement. Nothing changed.'
              : 'This lab understands a small set of statements. Nothing changed.',
        ],
        effect: { written: [], assigned: [] },
      }
    }
    throw e
  }
}
