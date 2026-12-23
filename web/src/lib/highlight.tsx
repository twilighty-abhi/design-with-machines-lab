/**
 * Go syntax highlighting for static code (one ReactNode per line).
 * Small, dependency-free tokenizer: comments, raw/interpreted strings, runes,
 * numbers (incl. hex/octal/binary/underscores/floats), keywords, predeclared
 * types and functions, and call names.
 */
import type { ReactNode } from 'react'

const KW = new Set('break case chan const continue default defer else fallthrough for func go goto if import interface map package range return select struct switch type var'.split(' '))
const TYPES = new Set('any bool byte comparable complex64 complex128 error float32 float64 int int8 int16 int32 int64 rune string uint uint8 uint16 uint32 uint64 uintptr'.split(' '))
const CONSTS = new Set('true false nil iota'.split(' '))
const BUILTINS = new Set('append cap clear close complex copy delete imag len make max min new panic print println real recover'.split(' '))

type Tok = { t: string; c?: string }

const NUM = /0[xX][0-9a-fA-F_]*(?:\.[0-9a-fA-F_]*)?(?:[pP][+-]?\d+)?i?|0[bB][01_]+|0[oO][0-7_]+|\d[\d_]*(?:\.[\d_]*)?(?:[eE][+-]?\d+)?i?|\.\d[\d_]*(?:[eE][+-]?\d+)?i?/y
const ID = /[A-Za-z_\u00C0-\uFFFF][A-Za-z0-9_\u00C0-\uFFFF]*/y

function tokenize(code: string): Tok[] {
  const out: Tok[] = []
  let i = 0
  const n = code.length
  const push = (t: string, c?: string) => out.push({ t, c })
  while (i < n) {
    const ch = code[i]
    if (code.startsWith('//', i)) {
      const e = code.indexOf('\n', i)
      const end = e < 0 ? n : e
      push(code.slice(i, end), 'tok-com'); i = end; continue
    }
    if (code.startsWith('/*', i)) {
      const e = code.indexOf('*/', i + 2)
      const end = e < 0 ? n : e + 2
      push(code.slice(i, end), 'tok-com'); i = end; continue
    }
    if (ch === '`') {
      const e = code.indexOf('`', i + 1)
      const end = e < 0 ? n : e + 1
      push(code.slice(i, end), 'tok-str'); i = end; continue
    }
    if (ch === '"' || ch === "'") {
      let j = i + 1
      while (j < n && code[j] !== ch && code[j] !== '\n') j += code[j] === '\\' ? 2 : 1
      push(code.slice(i, Math.min(j + 1, n)), 'tok-str'); i = Math.min(j + 1, n); continue
    }
    NUM.lastIndex = i
    const num = NUM.exec(code)
    if (num && num.index === i && !/[A-Za-z0-9_.]/.test(code[i - 1] ?? '')) { push(num[0], 'tok-num'); i += num[0].length; continue }
    ID.lastIndex = i
    const id = ID.exec(code)
    if (id) {
      const w = id[0]
      const after = code.slice(i + w.length, i + w.length + 64)
      let c: string | undefined
      if (KW.has(w)) c = 'tok-kw'
      else if (TYPES.has(w)) c = 'tok-type'
      else if (CONSTS.has(w)) c = 'tok-num'
      else if (BUILTINS.has(w) && /^\s*\(/.test(after)) c = 'tok-fn'
      else if (/^\(/.test(after)) c = 'tok-fn'
      push(w, c); i += w.length; continue
    }
    push(ch); i++
  }
  return out
}

/** Highlight Go code; returns one node per line (tokens spanning lines are split). */
export function highlightGo(code: string): ReactNode[] {
  const lines: ReactNode[][] = [[]]
  let k = 0
  for (const tok of tokenize(code)) {
    const parts = tok.t.split('\n')
    parts.forEach((p, idx) => {
      if (idx > 0) lines.push([])
      if (p) lines[lines.length - 1].push(tok.c ? <span key={k++} className={tok.c}>{p}</span> : p)
    })
  }
  return lines.map((l, i) => <span key={i}>{l}</span>)
}
