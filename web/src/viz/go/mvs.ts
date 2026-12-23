/**
 * Minimal Version Selection (MVS) as described in the Go Modules Reference
 * (https://go.dev/ref/mod#minimal-version-selection): starting at the main
 * module, visit every module version reachable through `require` edges
 * (each version once) and keep, per module path, the highest version seen.
 * The build list is the main module plus that maximum for every path.
 *
 * Pure TS (no DOM) so it runs under `node mvs.test.ts`.
 * Not modeled: graph pruning (go ≥ 1.17 go.mod files), exclude, replace,
 * retract and `go` / `toolchain` lines.
 */
import type { ModGraph, ModGraphModule, ModGraphPreset } from '../../types/viz.ts'

/** Split `path@version`. */
export function splitMod(s: string): { path: string; version: string } {
  const i = s.lastIndexOf('@')
  if (i <= 0) throw new Error(`bad module version ${JSON.stringify(s)} (want path@version)`)
  return { path: s.slice(0, i), version: s.slice(i + 1) }
}

interface Parsed {
  nums: [number, number, number]
  pre: string[]
}
function parse(v: string): Parsed {
  const m = /^v(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(v)
  if (!m) throw new Error(`invalid semantic version ${JSON.stringify(v)}`)
  return { nums: [Number(m[1]), Number(m[2]), Number(m[3])], pre: m[4] ? m[4].split('.') : [] }
}

/** Semantic version precedence (semver.org §11; build metadata such as +incompatible is ignored). */
export function compareVersions(a: string, b: string): number {
  const x = parse(a)
  const y = parse(b)
  for (let i = 0; i < 3; i++) if (x.nums[i] !== y.nums[i]) return x.nums[i] < y.nums[i] ? -1 : 1
  if (!x.pre.length || !y.pre.length) return x.pre.length === y.pre.length ? 0 : x.pre.length ? -1 : 1
  for (let i = 0; i < Math.min(x.pre.length, y.pre.length); i++) {
    const p = x.pre[i]
    const q = y.pre[i]
    if (p === q) continue
    const pn = /^\d+$/.test(p)
    const qn = /^\d+$/.test(q)
    if (pn && qn) return Number(p) < Number(q) ? -1 : 1
    if (pn !== qn) return pn ? -1 : 1
    return p < q ? -1 : 1
  }
  return x.pre.length === y.pre.length ? 0 : x.pre.length < y.pre.length ? -1 : 1
}

/** Major version suffix of a module path (`/v2` → 2), or 1 / 0 when absent. */
export function majorOf(path: string): string | null {
  const m = /\/v(\d+)$/.exec(path)
  return m ? m[1] : null
}

export interface MvsStep {
  /** Node visited in this step (`path@version`), or null for the start / final step. */
  visit: string | null
  /** Requirements of the visited node (`path@version`). */
  edges: string[]
  /** Nodes visited so far, including this one. */
  visited: string[]
  /** Highest version seen so far per path (main excluded). */
  max: Record<string, string>
  /** For the visited node: did it raise the max for its path? */
  raised?: { path: string; from?: string; to: string }
  /** Edges (from>to) traversed so far. */
  traversed: string[]
}

export interface MvsResult {
  steps: MvsStep[]
  /** Final selection, path → version (main excluded). */
  selected: Record<string, string>
  /** `go list -m all` style lines: main first, then `path version` sorted by path. */
  buildList: string[]
  /** All module paths in the graph, in first-reached order then the rest (for layout). */
  paths: string[]
  /** Requirement edges per node key. */
  reqs: Map<string, string[]>
}

/** Effective main requirements: `upgrade.add` replaces any existing requirement on the same path. */
export function mainRequires(g: ModGraph, upgraded: boolean): string[] {
  if (!upgraded || !g.upgrade) return g.requires
  const add = g.upgrade.add.map(splitMod)
  const kept = g.requires.filter((r) => !add.some((a) => a.path === splitMod(r).path))
  return [...kept, ...g.upgrade.add]
}

export const mainKey = (g: ModGraph) => `${g.main}@`

export function runMvs(g: ModGraph, upgraded = false): MvsResult {
  const reqs = new Map<string, string[]>()
  for (const m of g.modules) reqs.set(`${m.path}@${m.version}`, m.requires ?? [])
  const root = mainKey(g)
  reqs.set(root, mainRequires(g, upgraded))
  for (const [k, rs] of reqs)
    for (const r of rs) {
      splitMod(r)
      if (!reqs.has(r)) throw new Error(`${k === root ? g.main : k} requires ${r}, which is not in modules`)
    }

  const steps: MvsStep[] = []
  const visited: string[] = []
  const traversed: string[] = []
  const max: Record<string, string> = {}
  const order: string[] = []
  steps.push({ visit: null, edges: [], visited: [], max: {}, traversed: [] })

  // Breadth-first walk; each node version is visited once.
  const queue = [root]
  const seen = new Set([root])
  while (queue.length) {
    const k = queue.shift()!
    visited.push(k)
    let raised: MvsStep['raised']
    if (k !== root) {
      const { path, version } = splitMod(k)
      if (!order.includes(path)) order.push(path)
      const cur = max[path]
      if (cur === undefined || compareVersions(version, cur) > 0) {
        raised = { path, from: cur, to: version }
        max[path] = version
      }
    }
    const edges = reqs.get(k)!
    for (const r of edges) {
      traversed.push(`${k}>${r}`)
      const { path } = splitMod(r)
      if (!order.includes(path)) order.push(path)
      if (!seen.has(r)) {
        seen.add(r)
        queue.push(r)
      }
    }
    steps.push({ visit: k, edges, visited: [...visited], max: { ...max }, raised, traversed: [...traversed] })
  }
  steps.push({ visit: null, edges: [], visited: [...visited], max: { ...max }, traversed: [...traversed] })

  const paths = [...order]
  for (const m of g.modules) if (!paths.includes(m.path)) paths.push(m.path)
  const buildList = [g.main, ...Object.keys(max).sort().map((p) => `${p} ${max[p]}`)]
  return { steps, selected: max, buildList, paths, reqs }
}

// ---------------------------------------------------------------------------
// Presets

const mods = (path: string, ...vs: (string | [string, string[]])[]): ModGraphModule[] =>
  vs.map((v) => (typeof v === 'string' ? { path, version: v } : { path, version: v[0], requires: v[1] }))

/** rsc.io/quote, as in the Go modules tutorials. Requirements copied from the real go.mod files on proxy.golang.org. */
const TEXT = 'golang.org/x/text@v0.0.0-20170915032832-14c0d48ead0c'
export const PRESETS: Record<ModGraphPreset, { title: string; graph: ModGraph; about: string }> = {
  quote: {
    title: 'Module graph: rsc.io/quote and its dependencies',
    about:
      'Your module requires `rsc.io/quote v1.5.2`. Its go.mod requires `rsc.io/sampler v1.3.0`, which requires a pseudo-version of `golang.org/x/text`. Newer versions exist (sampler v1.3.1 and v1.99.99) but nothing requires them, so MVS does not pick them.',
    graph: {
      main: 'example.com/hello',
      requires: ['rsc.io/quote@v1.5.2'],
      modules: [
        ...mods('rsc.io/quote', 'v1.5.1', ['v1.5.2', ['rsc.io/sampler@v1.3.0']]),
        ...mods('rsc.io/sampler', ['v1.3.0', [TEXT]], ['v1.3.1', [TEXT]], 'v1.99.99'),
        ...mods('golang.org/x/text', 'v0.0.0-20170915032832-14c0d48ead0c'),
      ],
      upgrade: { command: 'go get rsc.io/sampler@v1.3.1', add: ['rsc.io/sampler@v1.3.1'] },
    },
  },
  basic: {
    title: 'Minimal version selection: the highest required version wins',
    about:
      'The example from the Go Modules Reference: A and B both need C, at different minimum versions. MVS takes the **highest of the minimums** (C v1.4.0), not the newest release (C v1.5.0). Toggle the `go get` to raise a requirement yourself.',
    graph: {
      main: 'example.com/app',
      requires: ['example.com/a@v1.2.0', 'example.com/b@v1.2.0'],
      modules: [
        ...mods('example.com/a', ['v1.1.0', ['example.com/c@v1.1.0']], ['v1.2.0', ['example.com/c@v1.3.0']]),
        ...mods('example.com/b', ['v1.1.0', ['example.com/c@v1.1.0']], ['v1.2.0', ['example.com/c@v1.4.0']]),
        ...mods(
          'example.com/c',
          'v1.1.0',
          ['v1.3.0', ['example.com/d@v1.2.0']],
          ['v1.4.0', ['example.com/d@v1.2.0']],
          ['v1.5.0', ['example.com/d@v1.3.0']],
        ),
        ...mods('example.com/d', 'v1.1.0', 'v1.2.0', 'v1.3.0', 'v1.4.0'),
      ],
      upgrade: { command: 'go get example.com/c@v1.5.0', add: ['example.com/c@v1.5.0'] },
    },
  },
  major: {
    title: 'Major versions are different modules: c and c/v2 side by side',
    about:
      'From v2 on, the major version is part of the module path (`example.com/c/v2`). To MVS, `example.com/c` and `example.com/c/v2` are **unrelated paths**, so the build can contain both: A uses v1, B uses v2. Raising one never moves the other.',
    graph: {
      main: 'example.com/app',
      requires: ['example.com/a@v1.2.0', 'example.com/b@v1.0.0'],
      modules: [
        ...mods('example.com/a', ['v1.2.0', ['example.com/c@v1.4.0']]),
        ...mods('example.com/b', ['v1.0.0', ['example.com/c/v2@v2.1.0']]),
        ...mods('example.com/c', 'v1.4.0', 'v1.5.0'),
        ...mods('example.com/c/v2', 'v2.0.0', 'v2.1.0', 'v2.2.0'),
      ],
      upgrade: { command: 'go get example.com/c@v1.5.0', add: ['example.com/c@v1.5.0'] },
    },
  },
}
