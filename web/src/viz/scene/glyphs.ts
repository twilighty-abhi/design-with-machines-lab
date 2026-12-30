/**
 * Entity glyphs: each entity kind is a small isometric block with a fixed shape and colour
 * family (docs/DESIGN.md), drawn as SVG markup around its own centre on the floor.
 * Faces carry classes (t = top, l = left, r = right) and scene.css colours them from the
 * family colour, so light and dark themes come for free.
 */
import type { EntityKind, SceneEntity, SceneIcon, SceneTag } from '../../types/story.ts'
import { A, f1, type Pt } from './iso.ts'

const f2 = (n: number) => (Math.round(n * 100) / 100).toString()
import { iconAt, sceneIcons } from './icons.ts'

export type Family = 'people' | 'edge' | 'compute' | 'gor' | 'chan' | 'func' | 'lock' | 'db' | 'cache' | 'heap' | 'plain'

export const familyOf: Record<EntityKind, Family> = {
  users: 'people', user: 'people', phone: 'people', browser: 'people',
  dns: 'edge', cdn: 'edge', lb: 'edge', gateway: 'edge', firewall: 'lock',
  server: 'compute', service: 'compute', worker: 'compute', function: 'compute', job: 'compute',
  goroutine: 'gor', channel: 'chan', scheduler: 'func', mutex: 'lock',
  db: 'db', replica: 'db', cache: 'cache', shard: 'db', index: 'db', log: 'db', storage: 'heap', search: 'db', kv: 'db',
  queue: 'chan', topic: 'chan', stream: 'chan',
  monitor: 'func', auth: 'lock', vault: 'lock', ci: 'func', registry: 'func',
  region: 'plain', zone: 'plain', note: 'plain',
}

/** Kinds drawn on the floor layer under links (never depth-sorted with blocks). */
export const floorKinds = new Set<EntityKind>(['region', 'zone'])

export interface Glyph {
  body: string
  /** Local screen-space bounds of the drawing. */
  x0: number; y0: number; x1: number; y1: number
  /** Footprint radius on the board (grid units): links stop here. */
  r: number
  /** Max width of the load meter fill, if the glyph has one. */
  meter?: number
}

class Builder {
  s: string[] = []
  x0 = Infinity; y0 = Infinity; x1 = -Infinity; y1 = -Infinity
  P(u: number, v: number, z = 0): Pt {
    const x = (u + v) * A
    const y = ((v - u) * A) / 2 - z * A
    this.track(x, y)
    return [x, y]
  }
  track(x: number, y: number) {
    if (x < this.x0) this.x0 = x
    if (x > this.x1) this.x1 = x
    if (y < this.y0) this.y0 = y
    if (y > this.y1) this.y1 = y
  }
  add(s: string) { this.s.push(s) }
  face(pts: [number, number, number][], cls: string) {
    const d = pts.map(([u, v, z], i) => { const [x, y] = this.P(u, v, z); return `${i ? 'L' : 'M'}${f1(x)} ${f1(y)}` }).join('') + 'Z'
    this.s.push(`<path class="${cls}" d="${d}"/>`)
  }
  /** An axis-aligned block. Visible faces: -u (left), +v (right), top. */
  box(u0: number, u1: number, v0: number, v1: number, z0: number, z1: number, cls = { t: 't', l: 'l', r: 'r' }) {
    this.face([[u0, v0, z0], [u0, v1, z0], [u0, v1, z1], [u0, v0, z1]], cls.l)
    this.face([[u0, v1, z0], [u1, v1, z0], [u1, v1, z1], [u0, v1, z1]], cls.r)
    this.face([[u0, v0, z1], [u1, v0, z1], [u1, v1, z1], [u0, v1, z1]], cls.t)
  }
  /** Upright cylinder centred on the entity. */
  cyl(r: number, z0: number, z1: number, topCls = 't', bands: number[] = [], bandCls = 'ln') {
    const rx = Math.SQRT2 * r * A
    const ry = rx / 2
    const yb = -z0 * A
    const yt = -z1 * A
    this.track(-rx, yt - ry); this.track(rx, yb + ry)
    const R = f1(rx), Y = f1(ry)
    this.add(`<path class="l nostroke" d="M${f1(-rx)} ${f1(yt)}L${f1(-rx)} ${f1(yb)}A${R} ${Y} 0 0 0 0 ${f1(yb + ry)}L0 ${f1(yt + ry)}A${R} ${Y} 0 0 1 ${f1(-rx)} ${f1(yt)}Z"/>`)
    this.add(`<path class="r nostroke" d="M0 ${f1(yb + ry)}A${R} ${Y} 0 0 0 ${R} ${f1(yb)}L${R} ${f1(yt)}A${R} ${Y} 0 0 1 0 ${f1(yt + ry)}Z"/>`)
    this.add(`<path class="ol" d="M${f1(-rx)} ${f1(yt)}L${f1(-rx)} ${f1(yb)}A${R} ${Y} 0 0 0 ${R} ${f1(yb)}L${R} ${f1(yt)}"/>`)
    for (const z of bands) {
      const y = -z * A
      this.add(`<path class="${bandCls}" d="M${f1(-rx)} ${f1(y)}A${R} ${Y} 0 0 0 ${R} ${f1(y)}"/>`)
    }
    this.add(`<ellipse class="${topCls}" cx="0" cy="${f1(yt)}" rx="${R}" ry="${Y}"/>`)
  }
  /** A floor ellipse (halo, shadow) of board radius r. */
  halo(r: number, cls: string) {
    const rx = Math.SQRT2 * r * A
    this.s.unshift(`<ellipse class="${cls}" cx="0" cy="0" rx="${f1(rx)}" ry="${f1(rx / 2)}"/>`)
  }
  /** Draw a 24-grid icon lying on a horizontal face at height z, centred at (cu, cv). */
  topIcon(name: SceneIcon, cu: number, cv: number, size: number, z: number, cls = 'decal') {
    const k = size / 24
    const [ex, ey] = this.P(cu - size / 2, cv - size / 2, z)
    this.add(`<g class="${cls}" transform="matrix(${f2(k * A)} ${f2(-(k * A) / 2)} ${f2(k * A)} ${f2((k * A) / 2)} ${f1(ex)} ${f1(ey)})">${sceneIcons[name]}</g>`)
  }
  /** Content drawn on the +v face (local coords: u along, z up). */
  vFace(v1: number, inner: string) {
    this.add(`<g transform="matrix(${A} ${-A / 2} 0 ${-A} ${f1(v1 * A)} ${f1((v1 * A) / 2)})">${inner}</g>`)
  }
  /** Content drawn on the -u face (local coords: v along, z up). */
  uFace(u0: number, inner: string) {
    this.add(`<g transform="matrix(${A} ${A / 2} 0 ${-A} ${f1(u0 * A)} ${f1((-u0 * A) / 2)})">${inner}</g>`)
  }
  /** Upright little person at board (u, v). */
  figure(u: number, v: number, s = 1, cls = 'fig') {
    const [x, y] = this.P(u, v, 0)
    const w = 7 * s, h = 9.5 * s, hr = 3.3 * s
    this.track(x - w / 2, y - h - hr * 2 - 1)
    this.add(
      `<g class="${cls}"><path class="l" d="M${f1(x - w / 2)} ${f1(y)}v${f1(-h + w / 2)}a${f1(w / 2)} ${f1(w / 2)} 0 0 1 ${f1(w)} 0V${f1(y)}Z"/>` +
      `<circle class="t" cx="${f1(x)}" cy="${f1(y - h - hr + 0.6)}" r="${f1(hr)}"/></g>`,
    )
  }
  out(r: number, meter?: number): Glyph {
    return { body: this.s.join(''), x0: this.x0, y0: this.y0, x1: this.x1, y1: this.y1, r, meter }
  }
}

const rect = (x: number, y: number, w: number, h: number, cls: string, extra = '') =>
  `<rect class="${cls}" x="${f2(x)}" y="${f2(y)}" width="${f2(w)}" height="${f2(h)}" vector-effect="non-scaling-stroke"${extra}/>`

/** Meter track + fill on a face (local units); returns markup and fill max width. */
function faceMeter(a0: number, a1: number, z0: number, z1: number): [string, number] {
  const w = a1 - a0
  return [rect(a0, z0, w, z1 - z0, 'mt') + rect(a0, z0, 0, z1 - z0, 'mf', ` data-meter="1"`), w]
}

/** A compute-style block with an optional load meter on its front face. */
function block(b: Builder, hu: number, hv: number, h: number, e: SceneEntity, icon?: SceneIcon, slabs = 1): number | undefined {
  const gap = 0.1
  const sh = (h - gap * (slabs - 1)) / slabs
  for (let i = 0; i < slabs; i++) b.box(-hu, hu, -hv, hv, i * (sh + gap), i * (sh + gap) + sh)
  let meter: number | undefined
  if (e.load !== undefined) {
    const [m, w] = faceMeter(-hu + 0.22, hu - 0.22, 0.16, Math.min(0.5, sh - 0.14))
    b.vFace(hv, m)
    meter = w
  }
  // rack lights on the upper slabs
  if (slabs > 1) {
    let leds = ''
    for (let i = 1; i < slabs; i++) {
      const z = i * (sh + gap) + sh / 2
      leds += rect(-hu + 0.25, z - 0.06, 0.12, 0.12, 'led') + rect(-hu + 0.5, z - 0.06, 0.12, 0.12, 'led') + `<path class="ln" vector-effect="non-scaling-stroke" d="M${f1(-hu + 0.9)} ${f1(z)}H${f1(hu - 0.25)}"/>`
    }
    b.vFace(hv, leds)
  }
  if (icon) b.topIcon(icon, 0, 0, Math.min(hu, hv) * 1.35, h)
  return meter
}

function tray(b: Builder, slots: number, filled: number, opts: { hu: number; item: 'cube' | 'dot' | 'card'; cls?: string; slotLen?: number }) {
  const sl = opts.slotLen ?? 0.7
  const half = (slots * sl) / 2 + 0.15
  const hu = opts.hu
  const h = 0.55
  // base tray along v (screen down-right): back wall, floor, front wall
  b.box(-hu, hu, -half, half, 0, 0.18)
  b.face([[hu, -half, 0.18], [hu, half, 0.18], [hu, half, h], [hu, -half, h]], 'l wall')
  b.face([[-hu, -half, 0.18], [hu, -half, 0.18], [hu, -half, h], [-hu, -half, h]], 'r wall')
  // slot dividers on the floor
  let div = ''
  for (let i = 1; i < slots; i++) {
    const v = -half + 0.15 + i * sl
    const [x0, y0] = b.P(-hu, v, 0.18)
    const [x1, y1] = b.P(hu, v, 0.18)
    div += `M${f1(x0)} ${f1(y0)}L${f1(x1)} ${f1(y1)}`
  }
  if (div) b.add(`<path class="ln faint" d="${div}"/>`)
  // items, filled from the +v (front) end, drawn back to front
  const n = Math.min(filled, slots)
  for (let i = slots - n; i < slots; i++) {
    const v = -half + 0.15 + i * sl + sl / 2
    const s = sl * 0.32
    if (opts.item === 'dot') {
      const [x, y] = b.P(0, v, 0.42)
      b.add(`<circle class="item" cx="${f1(x)}" cy="${f1(y)}" r="${f1(s * A * 0.75)}"/>`)
    } else if (opts.item === 'card') {
      b.box(-hu + 0.15, hu - 0.15, v - 0.12, v + 0.12, 0.18, 0.62, { t: 'item-t', l: 'item-l', r: 'item-r' })
    } else {
      b.box(-s, s, v - s, v + s, 0.18, 0.18 + s * 1.7, { t: 'item-t', l: 'item-l', r: 'item-r' })
    }
  }
  // front wall last so items sit inside
  b.face([[-hu, half, 0.18], [hu, half, 0.18], [hu, half, h], [-hu, half, h]], 'r wall')
  b.face([[-hu, -half, 0.18], [-hu, half, 0.18], [-hu, half, h], [-hu, -half, h]], 'l wall front')
  return half
}

/** Build the drawing for an entity. */
export function glyphFor(e: SceneEntity): Glyph {
  const b = new Builder()
  const st = e.state ?? 'ok'
  let r = 1.3
  let meter: number | undefined
  switch (e.kind) {
    case 'server': meter = block(b, 1.05, 0.95, 2.3, e, undefined, 3); r = 1.35; break
    case 'service': meter = block(b, 1.1, 1.1, 1.5, e, 'box'); r = 1.45; break
    case 'worker': meter = block(b, 0.85, 0.85, 1.25, e, 'refresh'); r = 1.15; break
    case 'function': meter = block(b, 0.75, 0.75, 1.0, e, 'zap'); r = 1.05; break
    case 'job': meter = block(b, 0.85, 0.85, 1.0, e, 'clock'); r = 1.15; break
    case 'cache': meter = block(b, 0.9, 0.9, 1.3, e, 'zap'); r = 1.2; break
    case 'kv': meter = block(b, 0.9, 0.9, 1.25, e, 'key'); r = 1.2; break
    case 'search': meter = block(b, 0.9, 0.9, 1.25, e, 'search'); r = 1.2; break
    case 'dns': meter = block(b, 0.8, 0.8, 1.0, e, 'globe'); r = 1.1; break
    case 'auth': meter = block(b, 0.85, 0.85, 1.2, e, 'key'); r = 1.15; break
    case 'ci': meter = block(b, 0.9, 0.9, 1.0, e, 'refresh'); r = 1.2; break
    case 'registry': meter = block(b, 0.9, 0.9, 1.1, e, 'list'); r = 1.2; break
    case 'cdn': meter = block(b, 1.3, 1.3, 0.6, e, 'cloud'); r = 1.6; break
    case 'lb': {
      meter = block(b, 1.2, 1.2, 0.5, e, 'split')
      r = 1.5
      break
    }
    case 'gateway': {
      b.box(0.55, 1.05, -0.5, 0.5, 0, 1.55)
      b.box(-1.05, -0.55, -0.5, 0.5, 0, 1.55)
      b.box(-1.2, 1.2, -0.58, 0.58, 1.55, 2.0)
      b.topIcon('shield', 0, 0, 0.9, 2.0)
      r = 1.3
      break
    }
    case 'firewall': {
      b.box(-1.4, 1.4, -0.35, 0.35, 0, 1.5)
      let bricks = ''
      for (let row = 0; row < 3; row++) {
        const z = 0.5 * (row + 1)
        bricks += `M-1.4 ${z}H1.4`
        for (let k = -1.4 + (row % 2 ? 0.35 : 0.7); k < 1.4; k += 0.7) bricks += `M${f1(k)} ${z - 0.5}V${z}`
      }
      b.vFace(0.35, `<path class="ln" vector-effect="non-scaling-stroke" d="${bricks}"/>`)
      r = 1.2
      break
    }
    case 'goroutine': {
      b.cyl(0.5, 0, 0.95, 't', [])
      const [, y] = b.P(0, 0, 0.55)
      b.add(`<circle class="eye" cx="-3.2" cy="${f1(y + 7)}" r="1.9"/><circle class="eye" cx="3.2" cy="${f1(y + 7)}" r="1.9"/>`)
      r = 0.8
      break
    }
    case 'scheduler': {
      b.box(-1.5, 1.5, -1.0, 1.0, 0, 0.35)
      for (const u of [0.95, 0, -0.95]) b.box(u - 0.3, u + 0.3, -0.3, 0.3, 0.35, 0.95, { t: 'item-t', l: 'item-l', r: 'item-r' })
      r = 1.6
      break
    }
    case 'mutex': {
      const [sx, sy] = b.P(0, 0, 1.0)
      b.add(`<path class="shackle" d="M${f1(sx - 8)} ${f1(sy)}v-9a8 8 0 0 1 16 0v9"/>`)
      b.track(sx - 9, sy - 18)
      b.box(-0.7, 0.7, -0.7, 0.7, 0, 1.0)
      b.vFace(0.7, `<circle class="dk" cx="0" cy="0.55" r="0.13"/><rect class="dk" x="-0.05" y="0.22" width="0.1" height="0.3"/>`)
      r = 1.0
      break
    }
    case 'channel': {
      if (e.capacity === 0) {
        // unbuffered: no slots, a direct hand-off between sender and receiver
        b.box(-0.45, 0.45, -0.9, 0.9, 0, 0.28)
        const [ax, ay] = b.P(0, -0.6, 0.28)
        const [bx, by] = b.P(0, 0.6, 0.28)
        b.add(`<path class="handoff" d="M${f1(ax)} ${f1(ay)}L${f1(bx)} ${f1(by)}M${f1(bx - 6)} ${f1(by - 0.5)}L${f1(bx)} ${f1(by)}L${f1(bx - 2.5)} ${f1(by - 5.5)}"/>`)
        if (e.count) { const [x, y] = b.P(0, 0, 0.7); b.add(`<circle class="item" cx="${f1(x)}" cy="${f1(y)}" r="4.5"/>`) }
        r = 1
        break
      }
      const cap = Math.max(2, Math.min(10, e.capacity ?? Math.max(e.count ?? 0, 4)))
      const half = tray(b, cap, e.count ?? 0, { hu: 0.5, item: 'dot', slotLen: 0.6 })
      r = Math.max(1, half * 0.5)
      break
    }
    case 'queue': {
      const cap = Math.max(3, Math.min(10, e.capacity || Math.max(e.count ?? 0, 6)))
      const half = tray(b, cap, e.count ?? 0, { hu: 0.65, item: 'cube' })
      r = Math.max(1.1, half * 0.5)
      break
    }
    case 'log': {
      const cap = Math.max(4, Math.min(10, e.capacity ?? Math.max(e.count ?? 0, 7)))
      const half = tray(b, cap, e.count ?? cap - 1, { hu: 0.6, item: 'card', slotLen: 0.5 })
      r = Math.max(1, half * 0.5)
      break
    }
    case 'topic': {
      const cap = Math.max(3, Math.min(8, e.capacity ?? 5))
      const n = e.count ?? 3
      // three partitions side by side, drawn back (u high) to front
      for (const u of [1.05, 0, -1.05]) {
        const sub = new Builder()
        tray(sub, cap, Math.max(0, n - (u > 0 ? 1 : u < 0 ? 0 : 2)), { hu: 0.42, item: 'cube', slotLen: 0.6 })
        const [ox, oy] = b.P(u, 0, 0)
        b.add(`<g transform="translate(${f1(ox)} ${f1(oy)})">${sub.s.join('')}</g>`)
        b.track(ox + sub.x0, oy + sub.y0); b.track(ox + sub.x1, oy + sub.y1)
      }
      r = 1.6
      break
    }
    case 'stream': {
      b.box(-0.6, 0.6, -2.2, 2.2, 0, 0.3)
      for (let v = -1.6; v <= 1.7; v += 0.8) {
        const [ax, ay] = b.P(-0.35, v - 0.2, 0.3)
        const [bx, by] = b.P(0, v + 0.15, 0.3)
        const [cx, cy] = b.P(0.35, v - 0.2, 0.3)
        b.add(`<path class="chev" d="M${f1(ax)} ${f1(ay)}L${f1(bx)} ${f1(by)}L${f1(cx)} ${f1(cy)}"/>`)
      }
      r = 1.4
      break
    }
    case 'db': {
      b.cyl(1.0, 0, 1.85, 't', [0.62, 1.24])
      meter = dbMeter(b, 1.0, e)
      r = 1.35
      break
    }
    case 'replica': {
      b.cyl(0.85, 0, 1.5, 't pale', [0.5, 1.0], 'ln dashed')
      meter = dbMeter(b, 0.85, e)
      r = 1.2
      break
    }
    case 'shard': {
      b.cyl(0.9, 0, 1.15, 't', [0.58])
      const rx = Math.SQRT2 * 0.9 * A
      const yt = -1.15 * A
      b.add(`<path class="r" d="M0 ${f1(yt)}L${f1(rx)} ${f1(yt)}A${f1(rx)} ${f1(rx / 2)} 0 0 1 0 ${f1(yt + rx / 2)}Z"/>`)
      meter = dbMeter(b, 0.9, e)
      r = 1.2
      break
    }
    case 'index': {
      for (let i = 0; i < 3; i++) b.box(-0.9 + i * 0.12, 0.9 + i * 0.12, -0.75 - i * 0.12, 0.75 - i * 0.12, i * 0.3, i * 0.3 + 0.22)
      b.topIcon('hash', 0.24, -0.24, 1.1, 0.82)
      r = 1.2
      break
    }
    case 'storage': {
      b.cyl(1.15, 0, 0.95, 't', [0.45])
      const rx = Math.SQRT2 * 0.8 * A
      b.add(`<ellipse class="r" cx="0" cy="${f1(-0.95 * A)}" rx="${f1(rx)}" ry="${f1(rx / 2)}"/>`)
      r = 1.45
      break
    }
    case 'monitor': {
      b.box(-0.35, 0.35, -0.35, 0.35, 0, 0.4)
      b.box(-1.15, 1.15, -0.12, 0.12, 0.4, 1.95)
      b.vFace(0.12, rect(-1.0, 0.55, 2.0, 1.25, 'screen') + `<path class="pulse" vector-effect="non-scaling-stroke" d="M-0.9 1.1H-0.4L-0.2 1.55L0.1 0.7L0.35 1.25L0.5 1.1H0.9"/>`)
      r = 1.1
      break
    }
    case 'vault': {
      b.box(-0.95, 0.95, -0.95, 0.95, 0, 1.6)
      b.vFace(0.95, `<circle class="lt" vector-effect="non-scaling-stroke" cx="0" cy="0.85" r="0.42"/><path class="ln" vector-effect="non-scaling-stroke" d="M0 0.85L0.25 1.05M-0.6 1.45h0.25"/>`)
      r = 1.3
      break
    }
    case 'phone': {
      b.box(-0.45, 0.45, -0.1, 0.1, 0, 1.5)
      b.vFace(0.1, rect(-0.36, 0.16, 0.72, 1.2, 'screen'))
      r = 0.8
      break
    }
    case 'browser': {
      b.box(-1.1, 1.1, -0.1, 0.1, 0, 1.55)
      b.vFace(0.1, rect(-1.0, 0.1, 2.0, 1.1, 'screen') + `<circle class="dk" cx="-0.85" cy="1.36" r="0.06"/><circle class="dk" cx="-0.67" cy="1.36" r="0.06"/><circle class="dk" cx="-0.49" cy="1.36" r="0.06"/>`)
      r = 1.1
      break
    }
    case 'user': {
      b.figure(0, 0, 1.45)
      r = 0.9
      break
    }
    case 'users': {
      const n = Math.max(1, Math.min(12, e.count ?? 6))
      const cols = n <= 3 ? n : n <= 6 ? 3 : 4
      const rows = Math.ceil(n / cols)
      const sp = 0.72
      const plate = Math.max(cols, rows) * sp * 0.5 + 0.3
      b.box(-plate, plate, -plate, plate, 0, 0.12, { t: 'plate', l: 'plate-l', r: 'plate-r' })
      const spots: [number, number][] = []
      for (let i = 0; i < n; i++) {
        const row = Math.floor(i / cols)
        const col = i % cols
        const inRow = Math.min(cols, n - row * cols)
        spots.push([(col - (inRow - 1) / 2) * sp, (row - (rows - 1) / 2) * sp])
      }
      // painter's order: back (u high, v low) first
      spots.sort((p, q) => (p[1] - p[0]) - (q[1] - q[0]))
      for (const [u, v] of spots) {
        const [x, y] = b.P(u, v, 0.12)
        const s = 1.08
        b.track(x - 4, y - 20)
        b.add(`<g class="fig"><path class="l" d="M${f1(x - 3.4 * s)} ${f1(y)}v${f1(-6 * s)}a${f1(3.4 * s)} ${f1(3.4 * s)} 0 0 1 ${f1(6.8 * s)} 0V${f1(y)}Z"/><circle class="t" cx="${f1(x)}" cy="${f1(y - 11.6 * s)}" r="${f1(3.1 * s)}"/></g>`)
      }
      r = plate + 0.25
      break
    }
    case 'note': {
      r = 1
      b.track(-40, -20); b.track(40, 4)
      break
    }
    case 'region':
    case 'zone': {
      const hw = (e.w ?? 6) / 2
      const hh = (e.h ?? 4) / 2
      const cls = e.kind === 'zone' ? 'zone' : 'region'
      b.face([[-hw, -hh, 0], [hw, -hh, 0], [hw, hh, 0], [-hw, hh, 0]], cls)
      if (e.label || e.sub) {
        // painted on the floor along the far-left edge
        const [lx, ly] = b.P(-hw + 0.45, -hh + 0.55, 0)
        const txt = `<text class="floor-label" x="0" y="0">${esc(e.label ?? '')}</text>` + (e.sub ? `<text class="floor-sub" x="0" y="12">${esc(e.sub)}</text>` : '')
        b.add(`<g transform="matrix(1 -0.5 1 0.5 ${f1(lx)} ${f1(ly)})">${txt}</g>`)
      }
      r = 0
      break
    }
  }
  if (st === 'hot') b.halo(r + 0.45, 'heat')
  else if (st === 'slow') b.halo(r + 0.4, 'slowhalo')
  else if (st === 'new') b.halo(r + 0.4, 'newring')
  if (!floorKinds.has(e.kind) && e.kind !== 'note') b.halo(r * 0.92, 'shadow')
  return b.out(r, meter)
}

function dbMeter(b: Builder, r: number, e: SceneEntity): number | undefined {
  if (e.load === undefined) return undefined
  const rx = Math.SQRT2 * r * A
  const w = rx * 1.1
  const y = -0.42 * A + rx / 2 - 3
  b.add(rect(-w / 2, y, w, 5, 'mt', ' rx="2"') + rect(-w / 2, y, 0, 5, 'mf', ' rx="2" data-meter="1"'))
  return w
}

export function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

// ---- text measurement (labels, tag pills) ---------------------------------
let ctx: CanvasRenderingContext2D | null | undefined
export function textWidth(s: string, px: number, weight = 600, mono = false): number {
  if (ctx === undefined) ctx = typeof document !== 'undefined' ? document.createElement('canvas').getContext('2d') : null
  if (!ctx) return s.length * px * (mono ? 0.6 : 0.56)
  ctx.font = mono ? `${weight} ${px}px 'JetBrains Mono Variable', ui-monospace, monospace` : `${weight} ${px}px 'Inter Variable', ui-sans-serif, system-ui, sans-serif`
  return ctx.measureText(s).width
}

/** Tag pills, centred on x=0 with their bottom at y=0. Returns markup and height. */
export function tagRow(tags: SceneTag[] | undefined): { svg: string; h: number; w: number } {
  if (!tags?.length) return { svg: '', h: 0, w: 0 }
  const H = 17
  const items = tags.slice(0, 3).map((t) => {
    const tw = textWidth(t.text, 10, 600)
    const w = tw + 14 + (t.icon ? 13 : 0)
    return { t, w, tw }
  })
  const gap = 4
  const total = items.reduce((s, i) => s + i.w, 0) + gap * (items.length - 1)
  // more than ~190 px in one row: stack them
  const stack = total > 190 && items.length > 1
  let out = ''
  let x = -total / 2
  let y = -H
  items.forEach((it, i) => {
    const px = stack ? -it.w / 2 : x
    const py = stack ? -H - (items.length - 1 - i) * (H + 3) : y
    const tone = it.t.tone ?? 'none'
    out += `<g class="sc-tag tn-${tone}" transform="translate(${f1(px)} ${f1(py)})"><rect width="${f1(it.w)}" height="${H}" rx="${H / 2}"/>` +
      (it.t.icon ? iconAt(it.t.icon, 6, 3, 11, 'sc-tag-ico') : '') +
      `<text x="${f1(it.t.icon ? 20 : 7)}" y="12">${esc(it.t.text)}</text></g>`
    x += it.w + gap
  })
  const h = stack ? items.length * (H + 3) - 3 : H
  return { svg: out, h, w: stack ? Math.max(...items.map((i) => i.w)) : total }
}
