/// <reference lib="dom" />
// (glyphs.ts measures text with a canvas when it has one; under Node it falls back to an estimate)
/**
 * Layout lint for every scene: stories (every step), practice items (start + every option or
 * target) and blueprints (every stage).
 *
 * Each entity is projected to screen space with the engine's own projection (iso.ts) and
 * glyph builder (glyphs.ts); label, sub, go and tag boxes are sized the way engine.ts sizes
 * them, at the text scale the engine would pick for a typical stage (580×362 px, the story
 * stage at 1280×800). Then it reports:
 *
 *   glyph      two entity drawings overlap
 *   label      a label block runs into another entity's drawing or label
 *   tag        a tag row covers another entity's drawing, label or tags
 *   wire       a link's orthogonal route passes through a third entity's drawing
 *   wire-label a link label sits on an entity or another label
 *   overlap    two links share a stretch of wire and have no entity in common
 *   spacing    two entities closer than 3 grid units (docs/content guide rule)
 *   fit        the scene's bounds are far from the stage's shape, or so large it renders tiny
 *
 *   node scripts/check-scene-layout.ts                 # ranked list of the 40 worst scenes
 *   node scripts/check-scene-layout.ts stories/caching # one file (or every file starting with a prefix)
 *   node scripts/check-scene-layout.ts --all           # every scene with an issue, every issue
 *   node scripts/check-scene-layout.ts --stage=820x512 # another stage size
 *   node scripts/check-scene-layout.ts --json=out.json # machine-readable dump
 *   node scripts/check-scene-layout.ts --strict        # exit 1 on any error-class issue
 *
 * Errors: glyph, label, tag, wire. Warnings: the rest. Boxes are axis-aligned bounding
 * boxes, slightly inset, so a hit is a real collision, not a near miss.
 */
import { existsSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import type { Scene, SceneEntity, Story } from '../src/types/story.ts'
import type { PracticeItem } from '../src/types/practice.ts'
import type { Blueprint } from '../src/types/blueprint.ts'
import { iso, orthoRoute, pointAt, poly, trim, type Pt } from '../src/viz/scene/iso.ts'
import { floorKinds, glyphFor, tagRow, textWidth, type Glyph } from '../src/viz/scene/glyphs.ts'

const here = dirname(fileURLToPath(import.meta.url))
const content = resolve(here, '../src/content')

const args = process.argv.slice(2)
const flag = (name: string) => args.find((a) => a === `--${name}` || a.startsWith(`--${name}=`))
const flagVal = (name: string) => flag(name)?.split('=')[1]
const prefix = args.find((a) => !a.startsWith('--')) ?? ''
const showAll = !!flag('all')
const strict = !!flag('strict')
const top = Number(flagVal('top') ?? 40)
const [STAGE_W, STAGE_H] = (flagVal('stage') ?? '580x362').split('x').map(Number)

// ---- geometry ---------------------------------------------------------------------
type Box = [number, number, number, number] // x0 y0 x1 y1 (screen px)
const area = (b: Box) => Math.max(0, b[2] - b[0]) * Math.max(0, b[3] - b[1])
const inset = (b: Box, d: number): Box => [b[0] + d, b[1] + d, b[2] - d, b[3] - d]
function inter(a: Box, b: Box): number {
  const w = Math.min(a[2], b[2]) - Math.max(a[0], b[0])
  const h = Math.min(a[3], b[3]) - Math.max(a[1], b[1])
  return w > 0 && h > 0 ? w * h : 0
}
/** Does segment p→q cross box b? (Liang–Barsky clip) */
function segHitsBox(p: Pt, q: Pt, b: Box): boolean {
  let t0 = 0, t1 = 1
  const dx = q[0] - p[0], dy = q[1] - p[1]
  const tests: [number, number][] = [[-dx, p[0] - b[0]], [dx, b[2] - p[0]], [-dy, p[1] - b[1]], [dy, b[3] - p[1]]]
  for (const [pp, qq] of tests) {
    if (Math.abs(pp) < 1e-9) { if (qq < 0) return false; continue }
    const r = qq / pp
    if (pp < 0) { if (r > t1) return false; if (r > t0) t0 = r }
    else { if (r < t0) return false; if (r < t1) t1 = r }
  }
  // ignore grazes: require a real stretch inside the box
  return (t1 - t0) * Math.hypot(dx, dy) > 4
}

interface Ent {
  id: string
  spec: SceneEntity
  g: Glyph
  sx: number; sy: number
  body: Box | null
  /** Union of the label block (for bounds and label–label tests). */
  label: Box | null
  /** One box per line of the label block: name, sub, go chip. */
  lines: Box[]
  tags: Box | null
  /** State badge circle at the drawing's top-right. */
  badge: Box | null
  /** Painted floor label of a region / zone, as a polyline along the text. */
  floorText: Pt[][]
  note: boolean
  lw: number; lh: number; tw: number; th: number
}

function measure(id: string, spec: SceneEntity, ts: number): Ent {
  const g = glyphFor(spec)
  const [sx, sy] = iso(spec.x, spec.y)
  const e: Ent = { id, spec, g, sx, sy, body: null, label: null, lines: [], tags: null, badge: null, floorText: [], note: spec.kind === 'note', lw: 0, lh: 0, tw: 0, th: 0 }
  const t = tagRow(spec.tags)
  if (t.h) {
    const bot = sy + g.y0 - 6
    e.tags = [sx - (t.w * ts) / 2, bot - t.h * ts, sx + (t.w * ts) / 2, bot]
    e.tw = t.w; e.th = t.h
  }
  if (floorKinds.has(spec.kind)) {
    // text painted on the floor along the far-left edge: matrix(1 -0.5 1 0.5 lx ly)
    const hw = (spec.w ?? 6) / 2, hh = (spec.h ?? 4) / 2
    const [lx, ly] = iso(spec.x - hw + 0.45, spec.y - hh + 0.55)
    const strip = (w: number, y: number): Pt[] => [[lx + y, ly + 0.5 * y], [lx + w + y, ly - 0.5 * w + 0.5 * y]]
    if (spec.label) e.floorText.push(strip(textWidth(spec.label, 12.5, 700), -4))
    if (spec.sub) e.floorText.push(strip(textWidth(spec.sub, 10.5, 500), 8))
    return e
  }
  if (spec.kind === 'note') {
    const w = (Math.max(textWidth(spec.label ?? '', 11, 650), textWidth(spec.sub ?? '', 10, 500)) + 20) * ts
    const h = (spec.sub ? 38 : 24) * ts
    e.body = [sx - w / 2, sy - h / 2, sx + w / 2, sy + h / 2]
  } else {
    e.body = [sx + g.x0, sy + g.y0, sx + g.x1, sy + g.y1]
    // mirrors engine.buildOver: baselines at 12 (name), +13 (sub); go chip 14 px tall after a 5 px gap
    const oy = sy + g.y1 + 3
    const line = (w: number, top: number, bot: number): Box => [sx - (w * ts) / 2, oy + top * ts, sx + (w * ts) / 2, oy + bot * ts]
    let lh = 0, lw = 0
    if (spec.label) { lh += 12; const w = textWidth(spec.label, 11.5, 650); lw = Math.max(lw, w); e.lines.push(line(w, lh - 9, lh + 3)) }
    if (spec.sub) { lh += 13; const w = textWidth(spec.sub, 10, 500); lw = Math.max(lw, w); e.lines.push(line(w, lh - 8, lh + 2.5)) }
    if (spec.go) { const w = textWidth(spec.go, 9.5, 500, true) + 10; lh += 5; e.lines.push(line(w, lh, lh + 14)); lh += 14; lw = Math.max(lw, w) }
    if (lh) e.label = [sx - (lw * ts) / 2, oy + 2 * ts, sx + (lw * ts) / 2, oy + (lh + 2) * ts]
    e.lw = lw; e.lh = lh
    if (spec.state === 'down' || spec.state === 'hot' || spec.state === 'slow' || spec.state === 'new') {
      const bx = sx + g.x1 - 6, by = sy + g.y0 + 8, r = 7.5 * ts
      e.badge = [bx - r, by - r, bx + r, by + r]
    }
  }
  return e
}

/** Mirrors engine.fitBounds (content bounds before padding / aspect fit). */
function contentBounds(ents: Ent[], scene: Scene, ts: number): Box {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (const e of ents) {
    const g = e.g
    let { lw, lh } = e
    const { tw, th } = e
    if (e.note && e.body) { lw = (e.body[2] - e.body[0]) / ts; lh = 0 }
    const half = Math.max((g.x1 - g.x0) / 2, (lw * ts) / 2, (tw * ts) / 2)
    const cx = e.sx + (g.x0 + g.x1) / 2
    x0 = Math.min(x0, cx - half - 4)
    x1 = Math.max(x1, cx + half + 4)
    y0 = Math.min(y0, e.sy + g.y0 - (th ? th * ts + 10 : 4))
    y1 = Math.max(y1, e.sy + g.y1 + (lh ? lh * ts + 6 : 4))
    if (e.note) { y0 = Math.min(y0, e.sy - 26 * ts); y1 = Math.max(y1, e.sy + 26 * ts) }
  }
  const ents_ = scene.entities ?? {}
  for (const l of Object.values(scene.links ?? {})) {
    if (!l.via?.length) continue
    const a = ents_[l.from], b = ents_[l.to]
    if (!a || !b) continue
    for (const [bx, by] of orthoRoute([a.x, a.y], [b.x, b.y], l.via as Pt[])) {
      const [px, py] = iso(bx, by)
      x0 = Math.min(x0, px - 8); x1 = Math.max(x1, px + 8)
      y0 = Math.min(y0, py - 8); y1 = Math.max(y1, py + 8)
    }
  }
  return [x0, y0, x1, y1]
}

function camFor(b: Box) {
  const pad = 26
  let w = Math.max(b[2] - b[0] + 2 * pad, 340)
  let h = Math.max(b[3] - b[1] + 2 * pad, 200)
  const ar = STAGE_W / STAGE_H
  if (w / h < ar) w = h * ar
  else h = w / ar
  return { w, h }
}

// ---- issues ------------------------------------------------------------------------
type Kind = 'glyph' | 'label' | 'tag' | 'wire' | 'wire-label' | 'overlap' | 'spacing' | 'fit'
const ERROR_KINDS = new Set<Kind>(['glyph', 'label', 'tag', 'wire'])
const WEIGHT: Record<Kind, number> = { glyph: 5, label: 4, tag: 3, wire: 3, 'wire-label': 2, overlap: 1.5, spacing: 1, fit: 2 }
interface Issue { kind: Kind; msg: string; sev: number }
interface Result { name: string; issues: Issue[]; score: number; ts: number; zoom: number }

function checkLayout(scene: Scene): { issues: Issue[]; ts: number; zoom: number } {
  const specs = Object.entries(scene.entities ?? {})
  // the text scale depends on the camera, which depends on the text scale: iterate
  let ts = 1
  let ents: Ent[] = []
  let cam = { w: 0, h: 0 }
  let bounds: Box = [0, 0, 0, 0]
  for (let i = 0; i < 4; i++) {
    ents = specs.map(([id, s]) => measure(id, s, ts))
    bounds = contentBounds(ents, scene, ts)
    cam = camFor(bounds)
    ts = Math.max(1, Math.min(1.6, 0.9 / (STAGE_W / cam.w)))
  }
  const issues: Issue[] = []
  const add = (kind: Kind, msg: string, k = 1) => issues.push({ kind, msg, sev: WEIGHT[kind] * k })
  const solid = ents.filter((e) => e.body)
  const floors = ents.filter((e) => !e.body)
  const nm = (e: Ent) => e.id
  // inset so touching corners don't count; small drawings (a user, a goroutine) keep most of their box
  const core = (e: Ent) => { const b = e.body!; const d = e.note ? 2 : Math.min(4, (b[2] - b[0]) / 5, (b[3] - b[1]) / 5); return inset(b, d) }

  for (let i = 0; i < solid.length; i++) {
    const a = solid[i]
    for (let j = i + 1; j < solid.length; j++) {
      const b = solid[j]
      // glyph vs glyph
      const ov = inter(core(a), core(b))
      const r = ov / Math.max(1, Math.min(area(core(a)), area(core(b))))
      if (r > 0.08) add('glyph', `${nm(a)} and ${nm(b)} overlap (${Math.round(r * 100)}% of the smaller)`, 1 + r * 2)
      // spacing on the board
      if (!a.note && !b.note) {
        const d = Math.hypot(a.spec.x - b.spec.x, a.spec.y - b.spec.y)
        if (d < 3 - 1e-6) add('spacing', `${nm(a)} and ${nm(b)} are ${d.toFixed(1)} units apart (< 3)`)
      }
    }
  }
  // labels and tags against everything else
  for (const a of solid) {
    for (const b of solid) {
      if (a === b) continue
      if (a.lines.length) {
        let worst = 0
        for (const ln of a.lines) {
          const ov = Math.max(inter(ln, core(b)), b.badge ? inter(ln, b.badge) : 0)
          if (ov > Math.max(16, area(ln) * 0.08)) worst = Math.max(worst, ov / area(ln))
        }
        if (worst) add('label', `label of ${nm(a)} runs into ${nm(b)}`, Math.min(2, 0.5 + worst))
        if (b.lines.length && a.id < b.id) {
          let ol = 0
          for (const p of a.lines) for (const q of b.lines) ol += inter(p, q)
          if (ol > 10) add('label', `labels of ${nm(a)} and ${nm(b)} overlap`, Math.min(2, 0.7 + ol / Math.min(area(a.label!), area(b.label!))))
        }
      }
      if (a.tags) {
        const hits: string[] = []
        if (inter(a.tags, core(b)) > 25) hits.push('drawing')
        if (b.lines.some((ln) => inter(a.tags!, ln) > 10)) hits.push('label')
        if (b.tags && a.id < b.id && inter(a.tags, b.tags) > 8) hits.push('tags')
        if (hits.length) add('tag', `tags of ${nm(a)} cover ${nm(b)} (${hits.join(', ')})`)
      }
    }
  }
  // floor areas: their tags float above the area and can land on what stands behind it;
  // their painted names must not be covered by an entity
  for (const f of floors) {
    if (f.tags) {
      const hits = solid.filter((b) => inter(f.tags!, core(b)) > 25 || b.lines.some((ln) => inter(f.tags!, ln) > 10) || (b.tags && inter(f.tags!, b.tags) > 8)).map((b) => b.id)
      if (hits.length) add('tag', `tags of area ${nm(f)} cover ${hits.join(', ')}`)
    }
    for (const strip of f.floorText) {
      const hits = solid.filter((b) => (!b.note && segHitsBox(strip[0], strip[1], inset(b.body!, 3))) || [...b.lines, ...(b.tags ? [b.tags] : [])].some((x) => segHitsBox(strip[0], strip[1], inset(x, 1)))).map((b) => b.id)
      if (hits.length) add('label', `painted name of area ${nm(f)} is covered by ${hits.join(', ')}`)
    }
  }
  // links
  const byId = new Map(ents.map((e) => [e.id, e]))
  const wires: { id: string; from: string; to: string; board: Pt[] }[] = []
  const linkLabels: { id: string; box: Box }[] = []
  for (const [lid, l] of Object.entries(scene.links ?? {})) {
    const a = byId.get(l.from), b = byId.get(l.to)
    if (!a || !b) continue
    const route = orthoRoute([a.spec.x, a.spec.y], [b.spec.x, b.spec.y], l.via as Pt[] | undefined)
    const board = trim(route, a.g.r, b.g.r)
    wires.push({ id: lid, from: l.from, to: l.to, board: route })
    const pts = board.map(([x, y]) => iso(x, y))
    const through: string[] = []
    for (const c of solid) {
      if (c === a || c === b || c.note) continue
      const box = inset(c.body!, 6)
      for (let k = 1; k < pts.length; k++) if (segHitsBox(pts[k - 1], pts[k], box)) { through.push(c.id); break }
    }
    if (through.length) add('wire', `link ${lid} (${l.from}→${l.to}) passes through ${through.join(', ')}`, through.length)
    if (l.label) {
      const mid = pointAt(poly(pts), 0.5)
      const w = (textWidth(l.label, 9.5, 600) + 10) * ts
      const box: Box = [mid[0] - w / 2, mid[1] - 8 * ts, mid[0] + w / 2, mid[1] + 7 * ts]
      linkLabels.push({ id: lid, box })
      const hits = solid.filter((c) => inter(box, core(c)) > 20 || c.lines.some((ln) => inter(box, ln) > 10) || (c.tags && inter(box, c.tags) > 12)).map((c) => c.id)
      for (const f of floors) if (f.floorText.some((st) => segHitsBox(st[0], st[1], inset(box, 1)))) hits.push(`painted name of ${f.id}`)
      if (hits.length) add('wire-label', `label of link ${lid} sits on ${hits.join(', ')}`)
    }
  }
  for (let i = 0; i < linkLabels.length; i++)
    for (let j = i + 1; j < linkLabels.length; j++)
      if (inter(linkLabels[i].box, linkLabels[j].box) > 12) add('wire-label', `labels of links ${linkLabels[i].id} and ${linkLabels[j].id} overlap`)
  // collinear shared wire between unrelated links
  for (let i = 0; i < wires.length; i++) {
    for (let j = i + 1; j < wires.length; j++) {
      const A = wires[i], B = wires[j]
      if (A.from === B.from || A.from === B.to || A.to === B.from || A.to === B.to) continue
      let shared = 0
      for (let p = 1; p < A.board.length; p++) for (let q = 1; q < B.board.length; q++) shared += collinearOverlap(A.board[p - 1], A.board[p], B.board[q - 1], B.board[q])
      if (shared > 1) add('overlap', `links ${A.id} and ${B.id} share ${shared.toFixed(1)} units of wire`)
    }
  }
  // fit: shape of the content vs the stage, and how small it renders
  const cw = bounds[2] - bounds[0] + 52, ch = bounds[3] - bounds[1] + 52
  const used = (cw * ch) / (cam.w * cam.h)
  const zoom = STAGE_W / cam.w
  if (used < 0.42) add('fit', `bounds ${Math.round(cw)}×${Math.round(ch)} fill only ${Math.round(used * 100)}% of the stage`, (0.42 - used) * 6 + 0.5)
  if (zoom < 0.5) add('fit', `renders at ${Math.round(zoom * 100)}% size (scene ${Math.round(cam.w)} px wide)`, (0.5 - zoom) * 8 + 0.5)
  return { issues, ts, zoom }
}

function collinearOverlap(a: Pt, b: Pt, c: Pt, d: Pt): number {
  const eps = 0.05
  if (Math.abs(a[1] - b[1]) < eps && Math.abs(c[1] - d[1]) < eps && Math.abs(a[1] - c[1]) < eps) {
    const lo = Math.max(Math.min(a[0], b[0]), Math.min(c[0], d[0]))
    const hi = Math.min(Math.max(a[0], b[0]), Math.max(c[0], d[0]))
    return Math.max(0, hi - lo)
  }
  if (Math.abs(a[0] - b[0]) < eps && Math.abs(c[0] - d[0]) < eps && Math.abs(a[0] - c[0]) < eps) {
    const lo = Math.max(Math.min(a[1], b[1]), Math.min(c[1], d[1]))
    const hi = Math.min(Math.max(a[1], b[1]), Math.max(c[1], d[1]))
    return Math.max(0, hi - lo)
  }
  return 0
}

// ---- collect scenes -------------------------------------------------------------------
let loadErrors = 0
async function load<T>(dir: string, exp: string): Promise<[string, T][]> {
  const d = join(content, dir)
  if (!existsSync(d)) return []
  const out: [string, T][] = []
  for (const f of readdirSync(d).filter((f) => f.endsWith('.ts') && !['index.ts', 'load.ts', 'catalog.ts'].includes(f)).sort()) {
    const id = f.slice(0, -3)
    // load only what the filter can match, so one broken file does not stop the rest
    const name = `${dir}/${id}`
    if (prefix && !name.startsWith(prefix) && !prefix.startsWith(name)) continue
    try {
      const m = await import(pathToFileURL(join(d, f)).href)
      if (m[exp]) out.push([id, m[exp] as T])
    } catch (e) { loadErrors++; console.error(`✗ ${name}: failed to load: ${(e as Error).message}`) }
  }
  return out
}

const scenes: [string, Scene][] = []
for (const [id, s] of await load<Story>('stories', 'story')) s.steps.forEach((st, i) => scenes.push([`stories/${id} step ${i} (${st.short})`, st.scene]))
for (const [id, it] of await load<PracticeItem>('practice', 'item')) {
  if (it.kind === 'incident') {
    scenes.push([`practice/${id} start`, it.start.scene])
    it.options.forEach((o, i) => scenes.push([`practice/${id} option ${i}`, o.scene]))
  } else if (it.kind === 'spot') {
    scenes.push([`practice/${id} start`, it.start.scene])
    for (const [k, o] of Object.entries(it.targets)) scenes.push([`practice/${id} target ${k}`, o.scene])
  }
}
for (const [id, b] of await load<Blueprint>('blueprints', 'blueprint')) b.stages.forEach((st, i) => scenes.push([`blueprints/${id} stage ${i} (${st.title})`, st.scene]))

// "stories/testing" means that file, not also stories/testing-go-deeply; "stories/design-" is a prefix
const exact = !!prefix && scenes.some(([n]) => n.startsWith(`${prefix} `))
const results: Result[] = []
for (const [name, scene] of scenes) {
  if (!name.startsWith(exact ? `${prefix} ` : prefix)) continue
  const { issues, ts, zoom } = checkLayout(scene)
  results.push({ name, issues, ts, zoom, score: issues.reduce((s, i) => s + i.sev, 0) })
}
results.sort((a, b) => b.score - a.score)

const bad = results.filter((r) => r.issues.length)
const counts = new Map<Kind, number>()
for (const r of results) for (const i of r.issues) counts.set(i.kind, (counts.get(i.kind) ?? 0) + 1)
const errorScenes = results.filter((r) => r.issues.some((i) => ERROR_KINDS.has(i.kind)))

for (const r of showAll ? bad : bad.slice(0, top)) {
  console.log(`${r.score.toFixed(1).padStart(5)}  ${r.name}  [text ×${r.ts.toFixed(2)}, zoom ${Math.round(r.zoom * 100)}%]`)
  for (const i of showAll ? r.issues : r.issues.slice(0, 6)) console.log(`         ${ERROR_KINDS.has(i.kind) ? '✗' : '!'} ${i.kind}: ${i.msg}`)
  if (!showAll && r.issues.length > 6) console.log(`         … ${r.issues.length - 6} more`)
}
const jsonPath = flagVal('json')
if (jsonPath) writeFileSync(jsonPath, JSON.stringify(results, null, 1))
console.log(`\n${results.length} scenes · ${bad.length} with issues · ${errorScenes.length} with errors · ` + [...counts].map(([k, n]) => `${k} ${n}`).join(', '))
process.exit(loadErrors || (strict && errorScenes.length) ? 1 : 0)
