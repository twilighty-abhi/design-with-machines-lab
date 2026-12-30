/**
 * Isometric projection for scenes.
 *
 * Board coordinates (story.ts): x grows to the right, y grows down the page. The board is drawn
 * as a 2:1 isometric floor, turned so both axes run to the right: +x goes up-right, +y goes
 * down-right. A flow written top-to-bottom (y increasing) reads left-to-right, top-to-bottom.
 * Height z is in grid units and goes straight up the screen.
 */
export const A = 17 // screen px for one grid unit along the screen x axis

export type Pt = [number, number]

/** Board (x, y, z) -> screen px. */
export function iso(x: number, y: number, z = 0): Pt {
  return [(x + y) * A, ((y - x) * A) / 2 - z * A]
}

/** Painter's order: larger is nearer the viewer. */
export const depthOf = (x: number, y: number) => (y - x) * 1000 + (x + y)

export const f1 = (n: number) => (Math.round(n * 10) / 10).toString()

/** Orthogonal route on the board from a to b through optional waypoints. */
export function orthoRoute(a: Pt, b: Pt, via?: Pt[]): Pt[] {
  const pts: Pt[] = [a, ...(via ?? []), b]
  const out: Pt[] = [a]
  for (let i = 1; i < pts.length; i++) {
    const p = out[out.length - 1]
    const q = pts[i]
    const dx = q[0] - p[0]
    const dy = q[1] - p[1]
    if (Math.abs(dx) < 1e-6 || Math.abs(dy) < 1e-6) { out.push(q); continue }
    if (via?.length) {
      // with waypoints the author controls the shape: one corner per leg, leaving along y
      out.push([p[0], q[1]], q)
    } else if (Math.abs(dy) >= Math.abs(dx)) {
      const m = p[1] + dy / 2
      out.push([p[0], m], [q[0], m], q)
    } else {
      const m = p[0] + dx / 2
      out.push([m, p[1]], [m, q[1]], q)
    }
  }
  return out
}

const segLen = (a: Pt, b: Pt) => Math.hypot(b[0] - a[0], b[1] - a[1])

/** Cut `from` units off the start and `to` units off the end of a polyline. */
export function trim(pts: Pt[], from: number, to: number): Pt[] {
  const total = pts.slice(1).reduce((s, p, i) => s + segLen(pts[i], p), 0)
  if (total <= from + to + 0.2) {
    // too short to trim fully: keep the middle
    const mid = Math.max(0, (total - 0.2) / 2)
    return sub(pts, Math.min(from, mid), Math.max(Math.min(total - to, total - mid), Math.min(from, mid) + 0.01))
  }
  return sub(pts, from, total - to)
}

function sub(pts: Pt[], s: number, e: number): Pt[] {
  const out: Pt[] = []
  let acc = 0
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]
    const b = pts[i]
    const L = segLen(a, b)
    const lerp = (d: number): Pt => [a[0] + ((b[0] - a[0]) * d) / (L || 1), a[1] + ((b[1] - a[1]) * d) / (L || 1)]
    if (!out.length && acc + L >= s) out.push(lerp(s - acc))
    if (out.length) {
      if (acc + L >= e) { out.push(lerp(e - acc)); break }
      out.push(b)
    }
    acc += L
  }
  if (out.length === 1) out.push(out[0])
  return out
}

/** SVG path through screen points with softly rounded corners. */
export function roundedPath(pts: Pt[], r = 7): string {
  if (pts.length < 2) return ''
  let d = `M${f1(pts[0][0])} ${f1(pts[0][1])}`
  for (let i = 1; i < pts.length - 1; i++) {
    const [px, py] = pts[i - 1]
    const [x, y] = pts[i]
    const [nx, ny] = pts[i + 1]
    const l1 = Math.hypot(x - px, y - py)
    const l2 = Math.hypot(nx - x, ny - y)
    const rr = Math.min(r, l1 / 2, l2 / 2)
    if (rr < 0.5) { d += `L${f1(x)} ${f1(y)}`; continue }
    const ax = x - ((x - px) / l1) * rr
    const ay = y - ((y - py) / l1) * rr
    const bx = x + ((nx - x) / l2) * rr
    const by = y + ((ny - y) / l2) * rr
    d += `L${f1(ax)} ${f1(ay)}Q${f1(x)} ${f1(y)} ${f1(bx)} ${f1(by)}`
  }
  const last = pts[pts.length - 1]
  return d + `L${f1(last[0])} ${f1(last[1])}`
}

/** Precomputed polyline for fast point-at-distance lookups. */
export interface Poly { pts: Pt[]; cum: number[]; len: number }
export function poly(pts: Pt[]): Poly {
  const cum = [0]
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + segLen(pts[i - 1], pts[i]))
  return { pts, cum, len: cum[cum.length - 1] }
}
export function pointAt(pl: Poly, t: number): Pt {
  const d = Math.max(0, Math.min(1, t)) * pl.len
  const { pts, cum } = pl
  for (let i = 1; i < pts.length; i++) {
    if (d <= cum[i] || i === pts.length - 1) {
      const L = cum[i] - cum[i - 1] || 1
      const k = (d - cum[i - 1]) / L
      return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * k, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * k]
    }
  }
  return pts[0]
}

/** pointAt without allocating: writes the point into `out` (per-frame packet motion). */
export function pointInto(pl: Poly, t: number, out: Pt): Pt {
  const d = (t < 0 ? 0 : t > 1 ? 1 : t) * pl.len
  const { pts, cum } = pl
  const n = pts.length
  for (let i = 1; i < n; i++) {
    if (d <= cum[i] || i === n - 1) {
      const L = cum[i] - cum[i - 1] || 1
      const k = (d - cum[i - 1]) / L
      const a = pts[i - 1], b = pts[i]
      out[0] = a[0] + (b[0] - a[0]) * k
      out[1] = a[1] + (b[1] - a[1]) * k
      return out
    }
  }
  out[0] = pts[0][0]; out[1] = pts[0][1]
  return out
}

export const clamp01 = (t: number) => (t < 0 ? 0 : t > 1 ? 1 : t)
export const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2)
/** d/dt of easeInOut. */
export const easeInOutD = (t: number) => (t < 0.5 ? 12 * t * t : 3 * (2 - 2 * t) * (2 - 2 * t))

/**
 * Interruptible glide from p0 to p1 over `dur` ms that starts with velocity v0 (units per ms) and
 * ends at rest. With v0 = 0 it is easeInOut; a step that lands mid-glide starts the next glide
 * from the current value and speed, so motion never snaps or stalls.
 */
export function glideAt(p0: number, p1: number, v0: number, el: number, dur: number): number {
  if (el <= 0) return p0
  if (el >= dur) return p1
  const u = el / dur
  const m = 1 - u
  return p0 + (p1 - p0) * easeInOut(u) + v0 * dur * u * m * m
}
/** Velocity (units per ms) of glideAt at time el. */
export function glideVel(p0: number, p1: number, v0: number, el: number, dur: number): number {
  if (el <= 0 || el >= dur) return el <= 0 ? v0 : 0
  const u = el / dur
  return ((p1 - p0) * easeInOutD(u)) / dur + v0 * (1 - u) * (1 - 3 * u)
}
export const easeOut = (t: number) => 1 - Math.pow(1 - t, 3)
export const easeOutBack = (t: number) => {
  const c1 = 1.5
  const c3 = c1 + 1
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2)
}
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t
