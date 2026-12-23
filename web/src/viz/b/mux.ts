/**
 * A faithful model of Go 1.22+ net/http.ServeMux pattern matching
 * (method + path patterns, {name} / {name...} / {$} wildcards, trailing-slash
 * subtrees, most-specific-wins precedence, conflict detection, 404 / 405 /
 * redirect). Host patterns are not modeled. Behaviors were checked against
 * go1.27.5 with httptest (redirects are 307 there).
 */
export type Seg = { kind: 'lit'; s: string } | { kind: 'wild'; name: string } | { kind: 'multi'; name: string | null }
export interface Pattern {
  raw: string
  method: string // '' = any method
  path: string
  segs: Seg[]
}
export type Rel = 'equiv' | 'more' | 'less' | 'disjoint' | 'overlap'

export function parsePattern(raw: string): Pattern | { error: string } {
  const t = raw.trim()
  const m = /^([A-Z]+)\s+(\S+)$/.exec(t)
  const method = m ? m[1] : ''
  const path = m ? m[2] : t
  if (!path.startsWith('/')) return { error: `"${raw}": host patterns are not modeled; path must start with "/"` }
  const raws = path.slice(1).split('/')
  const segs: Seg[] = []
  for (let i = 0; i < raws.length; i++) {
    const r = raws[i]
    const last = i === raws.length - 1
    if (r === '' && last) {
      segs.push({ kind: 'multi', name: null })
      continue
    }
    if (r === '{$}') {
      if (!last) return { error: `"${raw}": {$} must be at the end` }
      segs.push({ kind: 'lit', s: '' })
      continue
    }
    const w = /^\{([A-Za-z_][A-Za-z0-9_]*)(\.\.\.)?\}$/.exec(r)
    if (w) {
      if (w[2]) {
        if (!last) return { error: `"${raw}": {${w[1]}...} must be at the end` }
        segs.push({ kind: 'multi', name: w[1] })
      } else segs.push({ kind: 'wild', name: w[1] })
      continue
    }
    if (r.includes('{') || r.includes('}')) return { error: `"${raw}": bad wildcard segment "${r}"` }
    if (r === '' && !last) return { error: `"${raw}": empty segment` }
    segs.push({ kind: 'lit', s: r })
  }
  return { raw: t, method, path, segs }
}

export function methodMatches(pm: string, rm: string) {
  return pm === '' || pm === rm || (pm === 'GET' && rm === 'HEAD')
}

/** Returns wildcard values if the path matches, else null. */
export function matchPath(p: Pattern, path: string): Record<string, string> | null {
  const segs = path.slice(1).split('/')
  const vals: Record<string, string> = {}
  for (let i = 0; i < p.segs.length; i++) {
    const s = p.segs[i]
    if (s.kind === 'multi') {
      const rest = segs.slice(i)
      if (rest.length === 0) return null
      if (s.name) vals[s.name] = rest.join('/')
      return vals
    }
    if (i >= segs.length) return null
    if (s.kind === 'lit') {
      if (segs[i] !== s.s) return null
    } else {
      if (segs[i] === '') return null
      vals[s.name] = segs[i]
    }
  }
  return segs.length === p.segs.length ? vals : null
}

function combine(a: Rel, b: Rel): Rel {
  if (a === 'disjoint' || b === 'disjoint') return 'disjoint'
  if (a === 'equiv') return b
  if (b === 'equiv') return a
  if (a === b) return a
  return 'overlap'
}
function compareMethods(a: string, b: string): Rel {
  if (a === b) return 'equiv'
  if (a === '') return 'less'
  if (b === '') return 'more'
  if (a === 'HEAD' && b === 'GET') return 'more'
  if (a === 'GET' && b === 'HEAD') return 'less'
  return 'disjoint'
}
function comparePaths(p1: Seg[], p2: Seg[]): Rel {
  let rel: Rel = 'equiv'
  for (let i = 0; ; i++) {
    const a = p1[i]
    const b = p2[i]
    if (!a && !b) return rel
    if (!a || !b) return 'disjoint'
    if (a.kind === 'multi' && b.kind === 'multi') return rel
    if (a.kind === 'multi') return combine(rel, 'less')
    if (b.kind === 'multi') return combine(rel, 'more')
    let r: Rel
    if (a.kind === 'lit' && b.kind === 'lit') r = a.s === b.s ? 'equiv' : 'disjoint'
    else if (a.kind === 'wild' && b.kind === 'wild') r = 'equiv'
    else if (a.kind === 'lit') r = a.s === '' ? 'disjoint' : 'more'
    else r = (b as { s: string }).s === '' ? 'disjoint' : 'less'
    rel = combine(rel, r)
    if (rel === 'disjoint') return rel
  }
}
/** Relation of p1 to p2: 'more' = p1 is more specific (matches a strict subset). */
export function compare(p1: Pattern, p2: Pattern): Rel {
  const m = compareMethods(p1.method, p2.method)
  if (m === 'disjoint') return 'disjoint'
  return combine(m, comparePaths(p1.segs, p2.segs))
}

export function findConflicts(ps: Pattern[]): [Pattern, Pattern][] {
  const out: [Pattern, Pattern][] = []
  for (let i = 0; i < ps.length; i++)
    for (let j = 0; j < i; j++) {
      const r = compare(ps[i], ps[j])
      if (r === 'overlap' || r === 'equiv') out.push([ps[i], ps[j]])
    }
  return out
}

export interface RowResult {
  p: Pattern
  pathOk: boolean
  methodOk: boolean
  why: string
}
export type MuxResult =
  | { kind: 'match'; p: Pattern; values: Record<string, string>; rows: RowResult[] }
  | { kind: 'redirect'; location: string; rows: RowResult[] }
  | { kind: '405'; allow: string[]; rows: RowResult[] }
  | { kind: '404'; rows: RowResult[] }

export function cleanPath(p: string): string {
  if (p === '') return '/'
  const parts = p.split('/')
  const out: string[] = []
  for (const s of parts.slice(1)) {
    if (s === '' || s === '.') continue
    if (s === '..') out.pop()
    else out.push(s)
  }
  let r = '/' + out.join('/')
  const last = parts[parts.length - 1]
  if ((p.endsWith('/') || last === '.' || last === '..') && r !== '/') r += '/'
  return r
}

export function route(ps: Pattern[], method: string, path: string): MuxResult {
  const rows: RowResult[] = ps.map((p) => {
    const pathOk = matchPath(p, path) !== null
    const methodOk = methodMatches(p.method, method)
    const why = !pathOk ? 'path does not match' : !methodOk ? `method ${method} ≠ ${p.method}` : 'matches'
    return { p, pathOk, methodOk, why }
  })
  const clean = cleanPath(path)
  if (clean !== path) return { kind: 'redirect', location: clean, rows }
  const hits = rows.filter((r) => r.pathOk && r.methodOk).map((r) => r.p)
  if (hits.length) {
    const best = hits.find((h) => hits.every((o) => o === h || compare(h, o) === 'more')) ?? hits[0]
    for (const r of rows) if (r.pathOk && r.methodOk && r.p !== best) r.why = `matches, but ${best.raw} is more specific`
    return { kind: 'match', p: best, values: matchPath(best, path)!, rows }
  }
  if (!path.endsWith('/')) {
    const withSlash = path + '/'
    const viaSlash = rows.filter((r) => methodMatches(r.p.method, method) && matchPath(r.p, withSlash))
    if (viaSlash.length) {
      for (const r of viaSlash) r.why = `matches "${withSlash}" → redirect`
      return { kind: 'redirect', location: withSlash, rows }
    }
  }
  const allowed = new Set<string>()
  for (const r of rows) if (r.pathOk && r.p.method) allowed.add(r.p.method)
  if (allowed.size) {
    if (allowed.has('GET')) allowed.add('HEAD')
    return { kind: '405', allow: [...allowed].sort(), rows }
  }
  return { kind: '404', rows }
}
