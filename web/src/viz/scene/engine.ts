/**
 * SceneEngine: renders a story Scene into an <svg> and animates it imperatively.
 *
 * React owns the <svg> element only. Everything inside is created and updated here, so a
 * frame never re-renders React: entities and links are kept by id and tweened between
 * scenes (position, load, opacity, scale), packets are pooled DOM nodes moved along
 * pre-computed polylines in one requestAnimationFrame loop, and the camera (the viewBox)
 * eases to fit whatever is on the board. The loop sleeps when nothing moves, when the
 * stage is off-screen and when the tab is hidden.
 *
 * Motion rules (see docs/DESIGN.md, "Motion"):
 * - Everything is time based (ms / seconds), never frame based, so speed is the same at 60
 *   and 120 Hz; a frame after a long gap (tab back from background) advances at most 50 ms.
 * - Every tween has its own clock. A step that lands mid-tween restarts each tween from its
 *   current value and speed (glideAt), so nothing snaps, stalls or replays.
 * - DOM writes are skipped when the value did not change; per-frame work allocates as
 *   little as possible (packets reuse their nodes, points and transforms).
 * - Labels and tag pills are nudged apart when their boxes would overlap another entity's
 *   label, tags or drawing (decollide), so crowded scenes stay readable.
 */
import type { PacketKind, Scene, SceneEntity, SceneFlow, SceneLink } from '../../types/story.ts'
import { A, clamp01, depthOf, easeInOut, easeOut, easeOutBack, f1, glideAt, glideVel, iso, lerp, orthoRoute, pointAt, pointInto, poly, roundedPath, trim, type Poly, type Pt } from './iso.ts'
import { esc, familyOf, floorKinds, glyphFor, tagRow, textWidth, type Glyph } from './glyphs.ts'
import { iconAt } from './icons.ts'
import { packetSpeed, packetSvg } from './packets.ts'

const NS = 'http://www.w3.org/2000/svg'
function mk<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}, parent?: Element): SVGElementTagNameMap[K] {
  const e = document.createElementNS(NS, tag)
  for (const k in attrs) e.setAttribute(k, String(attrs[k]))
  parent?.appendChild(e)
  return e
}

let uidSeq = 0

const MOVE_MS = 780
const ENTER_DELAY = 260
const REMOVE_MS = 560
const LINK_MS = MOVE_MS * 0.6
const LINK_DIE_MS = MOVE_MS * 0.5
const CAM_MS = 900
const BASE_SPEED = 105 // screen px per second for a speed-1 packet
const MAX_DT = 0.05 // s: the most one frame may advance (tab back from background, long task)

const r1 = (n: number) => Math.round(n * 10) / 10
const r3 = (n: number) => Math.round(n * 1000) / 1000

interface Vals { x: number; y: number; w: number; h: number; load: number; op: number; sc: number; r: number }
/**
 * Where the overlay parts sit, relative to the entity's floor point. ly0/ty0/bx/by follow the
 * glyph (label under it, tags above, badge on its corner); the d* fields are de-collision
 * nudges in label units (multiplied by the text scale when drawn).
 */
interface Off { ly0: number; ty0: number; bx: number; by: number; ldx: number; ldy: number; tdx: number; tdy: number }
const OFF_KEYS = ['ly0', 'ty0', 'bx', 'by', 'ldx', 'ldy', 'tdx', 'tdy'] as const

interface Ent {
  id: string
  spec: SceneEntity
  x: number; y: number; w: number; h: number; load: number; op: number; sc: number; r: number
  from: Vals
  to: Vals
  /** Start velocity of the x / y glide (board units per ms). */
  vx: number; vy: number
  t0: number
  delay: number
  dur: number
  active: boolean
  enter: boolean
  g: SVGGElement
  body: SVGGElement
  over: SVGGElement
  overInner: SVGGElement
  glyph: Glyph
  /** Glyph at the target size (floor areas tween their size; the camera fits the target). */
  tglyph: Glyph
  meterEl: SVGRectElement | null
  meterLv: string
  sig: string
  osig: string
  removing: boolean
  floor: boolean
  labelH: number
  labelW: number
  /** Label size with only the first line (compact mode hides sub lines and code chips). */
  labelH1: number
  labelW1: number
  tagH: number
  tagW: number
  noteH: number
  lblEl: SVGGElement | null
  tagsEl: SVGGElement | null
  badgeEl: SVGGElement | null
  noteEl: SVGGElement | null
  off: Off; offFrom: Off; offTo: Off
  offMove: boolean
  /** The overlay offsets have their own clock: a re-layout mid-step (marks, resize) glides them from where they are. */
  ot0: number; odur: number
  /** Transparent box behind the glyph that catches pointer events when the entity is a hit target. */
  hitbox: SVGRectElement
  /** Right / wrong / focus marker drawn above the glyph (practice "spot" items). */
  markEl: SVGGElement | null
  // last values written to the DOM (skip unchanged writes)
  wx: number; wy: number; wsc: number; wop: number; wox: number; woy: number; wmeter: number
  wLbl: string; wTags: string; wBadge: string; wNote: string; wMark: string; wHit: string
}

interface Lnk {
  key: string
  id: string
  spec: SceneLink
  g: SVGGElement
  path: SVGPathElement
  extra: SVGGElement
  cutEl: SVGGElement | null
  beatEl: SVGGElement | null
  lblEl: SVGGElement | null
  poly: Poly
  op: number; fop: number; top: number
  t0: number
  delay: number
  fading: boolean
  removing: boolean
  styleSig: string
  /** Position of the label along the wire (0..1), tweened when de-collision moves it. */
  lt: number; ltFrom: number; ltTo: number; lt0: number
  /** Geometry inputs of the last drawn path; unchanged inputs skip the rebuild. */
  gk: number[]
  wOp: number
  wLbl: string
}

interface FlowRt {
  key: string
  spec: SceneFlow
  acc: number
  n: number
  rr: number[]
  wrr: number[][]
}

interface PEl { el: SVGGElement; tr: SVGTransform | null; op: string; look: PacketKind | 'back' }

interface Pkt {
  pe: PEl
  look: PacketKind | 'back'
  kind: PacketKind
  links: Lnk[]
  dirs: number[]
  seg: number
  t: number
  back: boolean
  resBack: boolean
  bounce: boolean
  speed: number
  dwell: number
  dying: number
  age: number
  x: number; y: number
}

interface Burst { el: SVGGElement; life: number; x: number; y: number }
interface Box { l: number; t: number; r: number; b: number }
interface Cam { x: number; y: number; w: number; h: number }

/** How a clickable entity is marked (practice "spot" items). Shown with an icon, not colour alone. */
export type EntityMark = 'right' | 'wrong' | 'focus'

export interface EngineOptions {
  /** Static thumbnail: no grid fade, no packets, no loop. */
  thumb?: boolean
  reduced?: boolean
}

const PT: Pt = [0, 0] // scratch point for per-frame lookups

export class SceneEngine {
  private svg: SVGSVGElement
  private uid = `sc${++uidSeq}`
  private L: { floor: SVGGElement; grid: SVGGElement; links: SVGGElement; flows: SVGGElement; ents: SVGGElement; packets: SVGGElement; bursts: SVGGElement; over: SVGGElement }
  private gradEl: SVGRadialGradientElement | null = null
  private ents = new Map<string, Ent>()
  private links = new Map<string, Lnk>()
  private dyingLinks: Lnk[] = []
  private flows: FlowRt[] = []
  private packets: Pkt[] = []
  private pool = new Map<string, PEl[]>()
  private bursts: Burst[] = []
  private burstPool: SVGGElement[] = []
  private tweening = false
  private cam: Cam = { x: -200, y: -120, w: 400, h: 240 }
  private camFrom: Cam = { ...this.cam }
  private camTo: Cam = { ...this.cam }
  private camV: Cam = { x: 0, y: 0, w: 0, h: 0 }
  private camStart = 0
  private camDur = CAM_MS
  private camAnim = false
  private size = { w: 800, h: 450 }
  /** Stage edges (CSS px) the camera keeps clear, e.g. under an overlay. */
  private fitPad = { top: 0, right: 0, bottom: 0, left: 0 }
  private ts = 1
  private raf = 0
  private last = 0
  /** Timestamp of the last frame drawn while the loop runs (0 when it sleeps). */
  private frameT = 0
  private visible = true
  private paused = false
  private speed = 1
  private reduced: boolean
  private thumb: boolean
  private first = true
  private linkSeq = 0
  private destroyed = false
  private depthDirty = true
  private depthBuf: Ent[] = []
  private wView = ''
  // hit testing (additive; stories never call these)
  private hitIds = new Set<string>()
  private onPick: ((id: string) => void) | null = null
  private marks: Record<string, EntityMark> = {}
  private markKey = ''
  /** Compact labels: one line each, for big scenes on small stages. */
  private lod = false
  /** Text scale correction from the last fit (applyCam draws text at tsFor(cam) * tsK). */
  private tsK = 1
  private hoverId: string | null = null
  private hitListeners: (() => void) | null = null

  constructor(svg: SVGSVGElement, opts: EngineOptions = {}) {
    this.svg = svg
    this.reduced = !!opts.reduced
    this.thumb = !!opts.thumb
    svg.innerHTML = ''
    svg.setAttribute('preserveAspectRatio', 'xMidYMid meet')
    const defs = mk('defs', {}, svg)
    defs.innerHTML =
      `<radialGradient id="${this.uid}-fade" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="400"><stop offset="0" stop-color="#fff" stop-opacity="1"/><stop offset="0.55" stop-color="#fff" stop-opacity="0.75"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>` +
      `<mask id="${this.uid}-mask" maskUnits="userSpaceOnUse" x="-4000" y="-4000" width="8000" height="8000"><rect x="-4000" y="-4000" width="8000" height="8000" fill="url(#${this.uid}-fade)"/></mask>` +
      `<marker id="${this.uid}-arrow" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path class="sc-arrowhead" d="M1 1.5 8.5 5 1 8.5Z"/></marker>`
    this.gradEl = defs.querySelector('radialGradient')
    const root = mk('g', { class: 'sc-root' }, svg)
    this.L = {
      grid: mk('g', { class: 'sc-grid', mask: `url(#${this.uid}-mask)` }, root),
      floor: mk('g', { class: 'sc-floor' }, root),
      links: mk('g', { class: 'sc-links' }, root),
      flows: mk('g', { class: 'sc-flows' }, root),
      ents: mk('g', { class: 'sc-ents' }, root),
      packets: mk('g', { class: 'sc-packets' }, root),
      bursts: mk('g', { class: 'sc-bursts' }, root),
      over: mk('g', { class: 'sc-over' }, root),
    }
    this.drawGrid()
    this.applyCam()
  }

  // ---- public API ---------------------------------------------------------
  setScene(scene: Scene, animate = true) {
    if (this.destroyed) return
    const now = this.clock()
    const anim = animate && !this.reduced && !this.first && !this.thumb

    // entities
    const seen = new Set<string>()
    const created = new Set<Ent>()
    for (const [id, spec] of Object.entries(scene.entities ?? {})) {
      seen.add(id)
      let e = this.ents.get(id)
      if (!e) {
        e = this.createEnt(id, spec)
        created.add(e)
        const target = this.targetOf(e)
        e.to = target
        e.from = { ...target, op: anim ? 0 : 1, sc: anim ? 0.55 : 1, load: anim ? 0 : target.load }
        e.vx = 0; e.vy = 0
        e.t0 = now
        e.delay = anim ? ENTER_DELAY : 0
        e.dur = MOVE_MS
        e.enter = anim
        e.active = anim
        Object.assign(e, anim ? e.from : target)
        this.setOffTarget(e, false)
      } else {
        const wasRemoving = e.removing
        // carry the current speed into the next glide so a mid-tween step does not stall
        if (anim && e.active) {
          const el = now - e.t0 - e.delay
          e.vx = glideVel(e.from.x, e.to.x, e.vx, el, e.dur)
          e.vy = glideVel(e.from.y, e.to.y, e.vy, el, e.dur)
        } else { e.vx = 0; e.vy = 0 }
        const stillEntering = e.enter && e.active
        e.removing = false
        e.from = { x: e.x, y: e.y, w: e.w, h: e.h, load: e.load, op: e.op, sc: e.sc, r: e.r }
        this.updateEnt(e, spec, anim)
        e.to = this.targetOf(e)
        e.t0 = now
        e.delay = 0
        e.dur = MOVE_MS
        e.enter = wasRemoving || stillEntering
        e.active = anim
        if (!anim) Object.assign(e, e.to)
        this.setOffTarget(e, anim)
      }
    }
    for (const e of this.ents.values()) {
      if (seen.has(e.id)) continue
      if (e.removing) { if (!anim) this.removeEnt(e); continue } // an entity already leaving keeps its own clock
      e.removing = true
      e.from = { x: e.x, y: e.y, w: e.w, h: e.h, load: e.load, op: e.op, sc: e.sc, r: e.r }
      e.to = { ...e.from, op: 0, sc: 0.8 }
      e.vx = 0; e.vy = 0
      e.t0 = now
      e.delay = 0
      e.dur = REMOVE_MS
      e.enter = false
      e.active = true
      if (!anim) this.removeEnt(e)
    }
    this.depthDirty = true

    // links
    const lseen = new Set<string>()
    for (const [id, spec] of Object.entries(scene.links ?? {})) {
      if (!this.ents.has(spec.from) || !this.ents.has(spec.to)) continue
      lseen.add(id)
      let l = this.links.get(id)
      if (l && (l.spec.from !== spec.from || l.spec.to !== spec.to || JSON.stringify(l.spec.via ?? null) !== JSON.stringify(spec.via ?? null))) {
        this.killLink(l, anim, now)
        this.links.delete(id)
        l = undefined
      }
      if (!l) {
        l = this.createLink(id, spec)
        l.fop = anim ? 0 : 1
        l.top = 1
        l.op = l.fop
        l.t0 = now
        l.delay = anim ? ENTER_DELAY : 0
        l.fading = anim
        this.links.set(id, l)
      } else {
        l.removing = false
        l.spec = spec
        if (l.op !== 1) { l.fop = l.op; l.top = 1; l.t0 = now; l.delay = 0; l.fading = anim }
        this.styleLink(l)
      }
    }
    for (const [id, l] of [...this.links]) {
      if (lseen.has(id)) continue
      this.links.delete(id)
      this.killLink(l, anim, now)
    }
    if (!anim) for (const l of this.links.values()) { l.op = 1; l.fading = false }

    // packets: those whose links are gone fade out
    for (const p of this.packets) {
      if (p.dying) continue
      if (p.links.some((l) => l.removing || this.links.get(l.id) !== l)) p.dying = 0.3
    }
    // flows: a flow that is still there keeps its clock and round-robin position, so packets
    // neither bunch up nor restart from the first backend on every step
    const prev = new Map<string, FlowRt>()
    for (const f of this.flows) if (!prev.has(f.key)) prev.set(f.key, f)
    let fresh = 0
    this.flows = (scene.flows ?? []).map((spec) => {
      const key = flowKey(spec)
      const old = prev.get(key)
      if (old) { prev.delete(key); old.spec = spec; return old }
      // new flows start soon, staggered so they do not all leave at once
      return { key, spec, acc: Math.max(0, 0.6 - 0.22 * fresh++), n: 0, rr: [], wrr: [] }
    })

    // labels, then the camera that fits them
    const target = this.refit()
    for (const e of this.ents.values()) if (!anim || !e.active || created.has(e)) this.snapOff(e)
    for (const l of this.links.values()) {
      if (!anim || l.fop === 0) l.lt = l.ltFrom = l.ltTo
      else if (l.lt !== l.ltTo) { l.ltFrom = l.lt; l.lt0 = now }
    }
    if (anim) this.startCam(target, now, CAM_MS)
    else { this.setCam(target); this.camAnim = false }

    this.tweening = anim
    this.layout()
    if (this.reduced || this.thumb) this.drawStaticFlows()
    else this.clearFlows()
    if (this.first && !this.reduced && !this.thumb) this.prewarm(3.2)
    this.first = false
    this.applyCam()
    this.kick()
  }

  /** Keep these stage edges (CSS px) free of content, e.g. where an overlay sits. */
  setFitPad(p: { top?: number; right?: number; bottom?: number; left?: number }) {
    const n = { top: p.top ?? 0, right: p.right ?? 0, bottom: p.bottom ?? 0, left: p.left ?? 0 }
    const o = this.fitPad
    if (n.top === o.top && n.right === o.right && n.bottom === o.bottom && n.left === o.left) return
    this.fitPad = n
    if (this.first) return
    const now = this.clock()
    const target = this.refit()
    if (this.camAnim) this.startCam(target, now, Math.max(260, this.camDur - (now - this.camStart)))
    else this.setCam(target)
    this.afterRefit(now, 300)
    this.applyCam(true)
    for (const e of this.ents.values()) this.placeEnt(e)
    this.kick()
  }

  setPaused(p: boolean) { this.paused = p; this.kick() }
  setSpeed(s: number) { this.speed = s }
  setVisible(v: boolean) { this.visible = v; this.kick() }
  setReduced(r: boolean) {
    if (r === this.reduced) return
    this.reduced = r
    if (r) {
      for (const p of this.packets) this.release(p)
      this.packets = []
      this.settle()
    }
    // still packets (reduced) are obstacles for labels: lay the labels out again
    this.setCam(this.refit())
    for (const e of this.ents.values()) if (!e.removing) this.snapOff(e)
    for (const l of this.links.values()) { l.lt = l.ltFrom = l.ltTo; l.wLbl = ''; this.placeLinkParts(l) }
    this.applyCam(true)
    for (const e of this.ents.values()) this.placeEnt(e)
    if (r) this.drawStaticFlows()
    else this.clearFlows()
    this.kick()
  }
  resize(w: number, h: number) {
    if (w < 10 || h < 10) return
    if (Math.abs(w - this.size.w) < 0.5 && Math.abs(h - this.size.h) < 0.5) return
    this.size = { w, h }
    const target = this.refit()
    if (this.camAnim) {
      // keep gliding from where the camera is, towards the new fit
      const now = this.clock()
      this.startCam(target, now, Math.max(260, this.camDur - (now - this.camStart)))
    } else this.setCam(target)
    // labels: snap while nothing moves (a resize drag), glide if a step is mid-tween
    if (this.tweening || this.camAnim) this.afterRefit(this.clock(), 300)
    else {
      for (const e of this.ents.values()) if (!e.removing) this.snapOff(e)
      for (const l of this.links.values()) { l.lt = l.ltFrom = l.ltTo; l.wLbl = '' }
    }
    this.applyCam(true)
    for (const e of this.ents.values()) this.placeEnt(e)
    this.kick()
  }
  destroy() {
    this.destroyed = true
    cancelAnimationFrame(this.raf)
    this.raf = 0
    this.hitListeners?.()
    this.hitListeners = null
    for (const a of this.svg.getAnimations?.({ subtree: true }) ?? []) a.cancel()
    this.svg.innerHTML = ''
    this.ents.clear()
    this.links.clear()
    this.packets = []
    this.pool.clear()
  }

  /**
   * Make some entities clickable. `onPick` gets the entity id. Pass an empty list to turn it off.
   * Pointer only: callers must offer the same choices as buttons for keyboard users.
   */
  setHits(ids: string[], onPick: ((id: string) => void) | null) {
    this.hitIds = new Set(ids)
    this.onPick = onPick
    if (ids.length && !this.hitListeners) {
      const entOf = (ev: Event) => {
        const el = (ev.target as Element | null)?.closest?.('[data-ent]')
        const id = el?.getAttribute('data-ent') ?? null
        return id && this.hitIds.has(id) && this.ents.get(id) && !this.ents.get(id)!.removing ? id : null
      }
      const click = (ev: MouseEvent) => { const id = entOf(ev); if (id) this.onPick?.(id) }
      const over = (ev: PointerEvent) => this.setHover(entOf(ev))
      const leave = () => this.setHover(null)
      this.svg.addEventListener('click', click)
      this.svg.addEventListener('pointerover', over)
      this.svg.addEventListener('pointerleave', leave)
      this.hitListeners = () => {
        this.svg.removeEventListener('click', click)
        this.svg.removeEventListener('pointerover', over)
        this.svg.removeEventListener('pointerleave', leave)
      }
    }
    this.svg.classList.toggle('sc-hitmode', ids.length > 0)
    for (const e of this.ents.values()) this.styleHit(e)
    if (this.hoverId && !this.hitIds.has(this.hoverId)) this.setHover(null)
  }

  /** Marks drawn on entities (right / wrong / focus). Ids missing from the scene are ignored. */
  setMarks(marks: Record<string, EntityMark>) {
    this.marks = { ...marks }
    for (const e of this.ents.values()) this.styleMark(e)
    // a mark takes room above its entity: lay the labels out again when the marked set changes
    const key = Object.keys(this.marks).filter((id) => this.ents.has(id)).sort().join('|')
    if (key !== this.markKey) { this.markKey = key; this.relabel() }
  }

  /** Re-run label layout and the camera fit for the current scene, gliding to the result. */
  private relabel() {
    if (this.destroyed || this.first) return
    const now = this.clock()
    const target = this.refit()
    if (this.reduced || this.thumb) {
      this.setCam(target)
      this.camAnim = false
      for (const e of this.ents.values()) if (!e.active) this.snapOff(e)
      for (const l of this.links.values()) if (!l.fading) l.lt = l.ltFrom = l.ltTo
      this.applyCam(true)
      for (const e of this.ents.values()) this.placeEnt(e)
      return
    }
    this.afterRefit(now, 420)
    this.startCam(target, now, 600)
    this.tweening = true
    this.kick()
  }

  private setHover(id: string | null) {
    if (id === this.hoverId) return
    const prev = this.hoverId ? this.ents.get(this.hoverId) : undefined
    if (prev) { prev.g.classList.remove('sc-hover'); prev.over.classList.remove('sc-hover') }
    this.hoverId = id
    const e = id ? this.ents.get(id) : undefined
    if (e) { e.g.classList.add('sc-hover'); e.over.classList.add('sc-hover') }
  }

  private styleHit(e: Ent) {
    const on = this.hitIds.has(e.id)
    e.g.classList.toggle('sc-hit', on)
    e.over.classList.toggle('sc-hit', on)
    if (on) this.placeHitbox(e)
  }

  private placeHitbox(e: Ent) {
    const g = e.glyph
    const pad = 6
    const lb = e.labelH ? (e.off.ly0 - g.y1) + (this.lh(e) + Math.max(0, e.off.ldy)) * this.ts : 0
    const k = `${f1(g.x0 - pad)}|${f1(g.y0 - pad)}|${f1(g.x1 - g.x0 + pad * 2)}|${f1(g.y1 - g.y0 + pad * 2 + lb)}`
    if (k === e.wHit) return
    e.wHit = k
    const [x, y, w, h] = k.split('|')
    e.hitbox.setAttribute('x', x)
    e.hitbox.setAttribute('y', y)
    e.hitbox.setAttribute('width', w)
    e.hitbox.setAttribute('height', h)
  }

  private styleMark(e: Ent) {
    const m = this.marks[e.id]
    e.g.classList.toggle('sc-marked', !!m)
    if (!m) { e.markEl?.remove(); e.markEl = null; e.wMark = ''; return }
    if (!e.markEl || e.markEl.dataset.mark !== m) {
      e.markEl?.remove()
      const el = mk('g', { class: `sc-mark m-${m}` }, e.over)
      el.dataset.mark = m
      const icon = m === 'right' ? '<path d="M-3.6 0.2 -1 2.8 3.8 -2.4"/>' : m === 'wrong' ? '<path d="M-2.8 -2.8l5.6 5.6M2.8 -2.8l-5.6 5.6"/>' : '<circle r="2.4"/>'
      el.innerHTML = `<circle class="sc-mark-bg" r="8.5"/>${icon}`
      e.markEl = el
      e.wMark = ''
    }
    this.placeMark(e)
  }

  private placeMark(e: Ent) {
    if (!e.markEl) return
    const ts = this.ts
    const o = e.off
    const x = o.tdx * ts
    const y = e.tagH ? o.ty0 + o.tdy * ts - e.tagH * ts - 12 * ts : o.ty0 + 6 + o.tdy * ts - 12 * ts
    const t = `translate(${f1(x)} ${f1(y)}) scale(${ts.toFixed(3)})`
    if (t !== e.wMark) { e.wMark = t; e.markEl.setAttribute('transform', t) }
  }

  // ---- entities -------------------------------------------------------------
  private targetOf(e: Ent): Vals {
    const s = e.spec
    return { x: s.x, y: s.y, w: s.w ?? 0, h: s.h ?? 0, load: s.load ?? 0, op: 1, sc: 1, r: e.tglyph.r }
  }

  private createEnt(id: string, spec: SceneEntity): Ent {
    const floor = floorKinds.has(spec.kind)
    const g = mk('g', { class: 'sc-ent-pos', 'data-ent': id }, floor ? this.L.floor : this.L.ents)
    const hitbox = mk('rect', { class: 'sc-hitbox', fill: 'transparent', rx: 8 }, g)
    const over = mk('g', { class: 'sc-over-pos', 'data-ent': id }, this.L.over)
    const overInner = mk('g', {}, over)
    const glyph = glyphFor(spec)
    const off: Off = { ly0: glyph.y1 + 3, ty0: glyph.y0 - 6, bx: glyph.x1 - 6, by: glyph.y0 + 8, ldx: 0, ldy: 0, tdx: 0, tdy: 0 }
    const e: Ent = {
      id, spec, x: spec.x, y: spec.y, w: spec.w ?? 0, h: spec.h ?? 0, load: spec.load ?? 0, op: 1, sc: 1, r: glyph.r,
      from: { x: 0, y: 0, w: 0, h: 0, load: 0, op: 1, sc: 1, r: glyph.r }, to: { x: 0, y: 0, w: 0, h: 0, load: 0, op: 1, sc: 1, r: glyph.r },
      vx: 0, vy: 0, t0: 0, delay: 0, dur: MOVE_MS, active: false, enter: false,
      g, body: mk('g', {}, g), over, overInner, glyph, tglyph: glyph, meterEl: null, meterLv: '',
      sig: '', osig: '', removing: false, floor, labelH: 0, labelW: 0, labelH1: 0, labelW1: 0, tagH: 0, tagW: 0, noteH: 0,
      lblEl: null, tagsEl: null, badgeEl: null, noteEl: null,
      off, offFrom: { ...off }, offTo: { ...off }, offMove: false, ot0: 0, odur: MOVE_MS,
      hitbox, markEl: null,
      wx: NaN, wy: NaN, wsc: NaN, wop: NaN, wox: NaN, woy: NaN, wmeter: NaN, wLbl: '', wTags: '', wBadge: '', wNote: '', wMark: '', wHit: '',
    }
    this.buildBody(e, false)
    this.buildOver(e, false)
    this.ents.set(id, e)
    this.styleHit(e)
    this.styleMark(e)
    return e
  }

  private updateEnt(e: Ent, spec: SceneEntity, anim: boolean) {
    e.spec = spec
    const floor = floorKinds.has(spec.kind)
    if (floor !== e.floor) {
      e.floor = floor
      ;(floor ? this.L.floor : this.L.ents).appendChild(e.g)
    }
    if (bodySig(spec) !== e.sig) this.buildBody(e, anim)
    else if (e.floor) e.tglyph = glyphFor(spec)
    if (overSig(spec) !== e.osig) this.buildOver(e, anim)
  }

  private buildBody(e: Ent, fade: boolean) {
    // floor areas tween their size: draw at the current size, fit the camera to the target size
    e.tglyph = glyphFor(e.spec)
    e.glyph = e.floor && fade ? glyphFor({ ...e.spec, w: e.w || e.spec.w, h: e.h || e.spec.h }) : e.tglyph
    e.sig = bodySig(e.spec)
    const st = e.spec.state ?? 'ok'
    const nb = mk('g', { class: `sc-ent fam-${familyOf[e.spec.kind]} k-${e.spec.kind} st-${st}` })
    nb.innerHTML = `<g class="sc-shake">${e.glyph.body}</g>`
    const old = e.body
    e.g.appendChild(nb)
    e.body = nb
    e.meterEl = nb.querySelector('[data-meter]')
    e.meterLv = ''
    e.wmeter = NaN
    if (this.hitIds?.has(e.id)) this.placeHitbox(e)
    if (fade && old.parentNode) crossfade(nb, old, 420, 360)
    else old.remove()
  }

  private buildOver(e: Ent, fade: boolean) {
    const s = e.spec
    e.osig = overSig(s)
    const ng = mk('g', { class: 'sc-over-ent' })
    let html = ''
    // label block under the glyph
    let lh = 0
    let lw = 0
    let nh = 0
    if (s.kind === 'note') {
      const t1 = s.label ?? ''
      const t2 = s.sub ?? ''
      const w = Math.max(textWidth(t1, 11, 650), textWidth(t2, 10, 500)) + 20
      const h = t2 ? 38 : 24
      html += `<g class="sc-note"><rect x="${f1(-w / 2)}" y="${f1(-h / 2)}" width="${f1(w)}" height="${h}" rx="6"/>` +
        `<text class="sc-label" x="0" y="${t2 ? -2 : 4}" text-anchor="middle">${esc(t1)}</text>` +
        (t2 ? `<text class="sc-sub" x="0" y="12" text-anchor="middle">${esc(t2)}</text>` : '') + '</g>'
      lw = w
      nh = h
    } else if (!e.floor) {
      let y = 0
      let inner = ''
      if (s.label) { y += 12; inner += `<text class="sc-label" x="0" y="${y}" text-anchor="middle">${esc(s.label)}</text>`; lw = Math.max(lw, textWidth(s.label, 11.5, 650)) }
      if (s.sub) { y += 13; inner += `<text class="sc-sub" x="0" y="${y}" text-anchor="middle">${esc(s.sub)}</text>`; lw = Math.max(lw, textWidth(s.sub, 10, 500)) }
      if (s.go) {
        const gw = textWidth(s.go, 9.5, 500, true) + 10
        y += 5
        inner += `<g class="sc-go"><rect x="${f1(-gw / 2)}" y="${y}" width="${f1(gw)}" height="14" rx="4"/><text x="0" y="${y + 10.2}" text-anchor="middle">${esc(s.go)}</text></g>`
        y += 14
        lw = Math.max(lw, gw)
      }
      lh = y ? y + 3 : 0 // + the text halo below the last baseline
      if (inner) html += `<g class="sc-lbl" data-lbl="1">${inner}</g>`
    }
    const tags = tagRow(s.tags)
    if (tags.svg) html += `<g class="sc-tags" data-tags="1">${tags.svg}</g>`
    const badge = stateBadge(s.state)
    if (badge && !e.floor) html += `<g class="sc-badge-pos" data-badge="1">${badge}</g>`
    ng.innerHTML = html
    e.labelH = lh
    e.labelW = lw
    e.labelH1 = s.label && !e.floor && s.kind !== 'note' ? 15 : lh
    e.labelW1 = s.label && !e.floor && s.kind !== 'note' ? textWidth(s.label, 11.5, 650) : lw
    e.noteH = nh
    e.tagH = tags.h
    e.tagW = tags.w
    e.lblEl = ng.querySelector('[data-lbl]')
    e.tagsEl = ng.querySelector('[data-tags]')
    e.badgeEl = ng.querySelector('[data-badge]')
    e.noteEl = ng.querySelector('.sc-note')
    e.wLbl = e.wTags = e.wBadge = e.wNote = ''
    const old = e.overInner
    e.over.appendChild(ng)
    e.overInner = ng
    this.placeOver(e)
    if (fade && old.parentNode) crossfade(ng, old, 380, 300)
    else old.remove()
  }

  /** The overlay offsets an entity should end at: glyph-relative anchors (nudges come from decollide). */
  private setOffTarget(e: Ent, anim: boolean) {
    const g = e.tglyph
    const t = e.offTo
    t.ly0 = g.y1 + 3; t.ty0 = g.y0 - 6; t.bx = g.x1 - 6; t.by = g.y0 + 8
    if (anim) { Object.assign(e.offFrom, e.off); e.ot0 = e.t0; e.odur = MOVE_MS }
  }

  /** Glide the overlay offsets from where they are to offTo (labels re-laid out mid-step). */
  private glideOff(e: Ent, now: number, dur: number) {
    Object.assign(e.offFrom, e.off)
    e.ot0 = now
    e.odur = dur
    e.offMove = true
    if (!e.active) {
      // a resting entity: a stationary tween that only carries the offsets
      e.from = { x: e.x, y: e.y, w: e.w, h: e.h, load: e.load, op: e.op, sc: e.sc, r: e.r }
      e.to = { ...e.from }
      e.vx = e.vy = 0
      e.t0 = now; e.delay = 0; e.dur = 1; e.enter = false; e.active = true
    }
    this.tweening = true
  }

  /** After a re-layout (refit): move labels to their new spots, gliding when motion is on. */
  private afterRefit(now: number, dur: number) {
    const glide = !this.reduced && !this.thumb && !this.first
    for (const e of this.ents.values()) {
      if (e.removing) continue
      if (glide) this.glideOff(e, now, dur)
      else this.snapOff(e)
    }
    for (const l of this.links.values()) {
      if (glide && !l.fading) { if (l.lt !== l.ltTo) { l.ltFrom = l.lt; l.lt0 = now; this.tweening = true } }
      else { l.lt = l.ltFrom = l.ltTo; l.wLbl = '' }
    }
  }

  private snapOff(e: Ent) {
    Object.assign(e.off, e.offTo)
    Object.assign(e.offFrom, e.offTo)
    e.offMove = false
    this.placeOver(e)
  }

  /** Position label / tags / badge parts of the overlay relative to the glyph, at text scale ts. */
  private placeOver(e: Ent) {
    const ts = this.ts
    const o = e.off
    const tss = ts.toFixed(3)
    if (e.lblEl) {
      const t = `translate(${f1(o.ldx * ts)} ${f1(o.ly0 + o.ldy * ts)}) scale(${tss})`
      if (t !== e.wLbl) { e.wLbl = t; e.lblEl.setAttribute('transform', t) }
    }
    if (e.tagsEl) {
      const t = `translate(${f1(o.tdx * ts)} ${f1(o.ty0 + o.tdy * ts)}) scale(${tss})`
      if (t !== e.wTags) { e.wTags = t; e.tagsEl.setAttribute('transform', t) }
    }
    if (e.badgeEl) {
      // a note's box is drawn at text scale: its corner moves with ts
      const bx = e.noteEl ? (e.labelW / 2 - 4) * ts : o.bx
      const by = e.noteEl ? (-e.noteH / 2 + 2) * ts : o.by
      const t = `translate(${f1(bx)} ${f1(by)}) scale(${tss})`
      if (t !== e.wBadge) { e.wBadge = t; e.badgeEl.setAttribute('transform', t) }
    }
    if (e.noteEl) {
      const t = `scale(${tss})`
      if (t !== e.wNote) { e.wNote = t; e.noteEl.setAttribute('transform', t) }
    }
    if (e.markEl) this.placeMark(e)
    if (this.hitIds.has(e.id)) this.placeHitbox(e)
  }

  private removeEnt(e: Ent) {
    e.g.remove()
    e.over.remove()
    this.ents.delete(e.id)
    if (this.hoverId === e.id) this.hoverId = null
    this.depthDirty = true
  }

  // ---- links ----------------------------------------------------------------
  private createLink(id: string, spec: SceneLink): Lnk {
    const g = mk('g', { class: 'sc-link' }, this.L.links)
    g.dataset.id = id
    const path = mk('path', { class: 'sc-wire' }, g)
    const extra = mk('g', {}, g)
    const l: Lnk = {
      key: `${id}#${++this.linkSeq}`, id, spec, g, path, extra, cutEl: null, beatEl: null, lblEl: null,
      poly: poly([[0, 0], [0, 0]]), op: 1, fop: 1, top: 1, t0: 0, delay: 0, fading: false, removing: false, styleSig: '',
      lt: 0.5, ltFrom: 0.5, ltTo: 0.5, lt0: 0, gk: [], wOp: NaN, wLbl: '',
    }
    this.styleLink(l)
    return l
  }

  private styleLink(l: Lnk) {
    const style = l.spec.style ?? 'solid'
    const sig = `${style}|${l.spec.label ?? ''}|${l.spec.fail ?? 0}`
    if (sig === l.styleSig) return
    l.styleSig = sig
    l.g.setAttribute('class', `sc-link ls-${style}${l.spec.fail ? ' ls-failing' : ''}`)
    l.extra.replaceChildren()
    l.cutEl = l.beatEl = l.lblEl = null
    l.path.removeAttribute('stroke-dasharray')
    if (style === 'cut') {
      l.cutEl = mk('g', { class: 'sc-cut' }, l.extra)
      l.cutEl.innerHTML = '<circle r="6.5"/><path d="M-2.6 -2.6l5.2 5.2M2.6 -2.6l-5.2 5.2"/>'
    } else if (style === 'beat') {
      l.beatEl = mk('g', { class: 'sc-beat' }, l.extra)
      l.beatEl.innerHTML = iconAt('heart', -5.5, -5.5, 11, 'sc-beat-ico')
    }
    if (l.spec.label) {
      const w = textWidth(l.spec.label, 9.5, 600) + 10
      l.lblEl = mk('g', { class: 'sc-link-label' }, l.extra)
      l.lblEl.innerHTML = `<rect x="${f1(-w / 2)}" y="-8" width="${f1(w)}" height="15" rx="7.5"/><text x="0" y="3.3" text-anchor="middle">${esc(l.spec.label)}</text>`
    }
    l.gk = []
    l.wLbl = ''
  }

  private killLink(l: Lnk, anim: boolean, now: number) {
    l.removing = true
    if (!anim) { l.g.remove(); return }
    l.fop = l.op
    l.top = 0
    l.t0 = now
    l.delay = 0
    this.dyingLinks.push(l)
  }

  /** Rebuild a wire's path when its ends moved (cheap no-op otherwise). */
  private geomLink(l: Lnk) {
    const a = this.ents.get(l.spec.from)
    const b = this.ents.get(l.spec.to)
    if (!a || !b) return
    const k = l.gk
    const ra = a.r * a.sc, rb = b.r * b.sc
    if (k.length && k[0] === a.x && k[1] === a.y && k[2] === ra && k[3] === b.x && k[4] === b.y && k[5] === rb) { this.placeLinkParts(l); return }
    k[0] = a.x; k[1] = a.y; k[2] = ra; k[3] = b.x; k[4] = b.y; k[5] = rb
    const route = orthoRoute([a.x, a.y], [b.x, b.y], l.spec.via as Pt[] | undefined)
    const board = trim(route, ra, rb)
    const pts = board.map(([x, y]) => iso(x, y))
    l.poly = poly(pts)
    l.path.setAttribute('d', roundedPath(pts, 8))
    if (l.cutEl) {
      const len = l.poly.len
      const gap = Math.min(18, len * 0.3)
      l.path.setAttribute('stroke-dasharray', `${f1(len / 2 - gap / 2)} ${f1(gap)} ${f1(len)}`)
    }
    l.wLbl = ''
    this.placeLinkParts(l)
  }

  private placeLinkParts(l: Lnk) {
    if (!l.cutEl && !l.beatEl && !l.lblEl) return
    const mid = pointInto(l.poly, 0.5, PT)
    const mx = mid[0], my = mid[1]
    let key = `${f1(mx)} ${f1(my)}`
    if (l.lblEl) { const p = pointInto(l.poly, l.lt, PT); key += `|${f1(p[0])} ${f1(p[1])}|${this.ts.toFixed(3)}` }
    if (key === l.wLbl) return
    l.wLbl = key
    l.cutEl?.setAttribute('transform', `translate(${f1(mx)} ${f1(my)})`)
    l.beatEl?.setAttribute('transform', `translate(${f1(mx)} ${f1(my - 9)})`)
    if (l.lblEl) {
      const p = pointInto(l.poly, l.lt, PT)
      l.lblEl.setAttribute('transform', `translate(${f1(p[0])} ${f1(p[1])}) scale(${this.ts.toFixed(3)})`)
    }
  }

  // ---- layout per frame -------------------------------------------------------
  private layout() {
    for (const e of this.ents.values()) this.placeEnt(e)
    for (const l of this.links.values()) { this.geomLink(l); this.opLink(l) }
    for (const l of this.dyingLinks) { this.geomLink(l); this.opLink(l) }
    this.sortDepth()
  }

  private opLink(l: Lnk) {
    const op = r3(l.op)
    if (op !== l.wOp) { l.wOp = op; l.g.style.opacity = op >= 1 ? '' : String(op) }
  }

  private placeEnt(e: Ent) {
    const sx = (e.x + e.y) * A
    const sy = ((e.y - e.x) * A) / 2
    const lift = e.enter ? (1 - e.sc) * 18 : 0
    const x = r1(sx), y = r1(sy - lift), sc = r3(e.sc)
    if (x !== e.wx || y !== e.wy || sc !== e.wsc) {
      e.wx = x; e.wy = y; e.wsc = sc
      e.g.setAttribute('transform', `translate(${x} ${y})` + (Math.abs(sc - 1) > 0.001 ? ` scale(${sc})` : ''))
    }
    // overlay text: at rest, land on the device-pixel grid so labels stay crisp
    let ox = x, oy = y
    if (!e.active && !this.camAnim) {
      const step = this.cam.w / this.size.w / (globalThis.devicePixelRatio || 1)
      ox = this.cam.x + Math.round((sx - this.cam.x) / step) * step
      oy = this.cam.y + Math.round((sy - this.cam.y) / step) * step
      ox = Math.round(ox * 100) / 100
      oy = Math.round(oy * 100) / 100
    }
    if (ox !== e.wox || oy !== e.woy) {
      e.wox = ox; e.woy = oy
      e.over.setAttribute('transform', `translate(${ox} ${oy})`)
    }
    const op = r3(e.op)
    if (op !== e.wop) {
      e.wop = op
      const s = op >= 1 ? '' : String(op)
      e.g.style.opacity = s
      e.over.style.opacity = s
    }
    if (e.meterEl && e.glyph.meter) {
      const w = r3(e.glyph.meter * clamp01(e.load))
      if (w !== e.wmeter) { e.wmeter = w; e.meterEl.setAttribute('width', String(w)) }
      const lv = e.load >= 0.85 ? 'hot' : e.load >= 0.6 ? 'warn' : 'ok'
      if (lv !== e.meterLv) { e.meterLv = lv; e.meterEl.setAttribute('class', `mf lv-${lv}`) }
    }
  }

  private sortDepth() {
    if (!this.depthDirty) return
    this.depthDirty = false
    const all = this.depthBuf
    all.length = 0
    for (const e of this.ents.values()) all.push(e)
    all.sort((a, b) => depthOf(a.x, a.y) - depthOf(b.x, b.y))
    const kids = this.L.ents.children
    let i = 0, same = true
    for (const e of all) { if (e.floor) continue; if (kids[i++] !== e.g) { same = false; break } }
    if (!same) for (const e of all) if (!e.floor) this.L.ents.appendChild(e.g)
    const okids = this.L.over.children
    same = true
    for (let j = 0; j < all.length; j++) if (okids[j] !== all[j].over) { same = false; break }
    if (!same) for (const e of all) this.L.over.appendChild(e.over)
    all.length = 0
  }

  // ---- labels: de-collision -------------------------------------------------
  /**
   * Nudge labels (down / sideways) and tag pills (up / sideways) whose boxes would overlap
   * another entity's label, tags or drawing, or a wire label, at the scene's target layout.
   * Wire labels slide along their wire. Greedy with a few relaxation passes: each item takes
   * the nearest candidate spot that is free, or the least-covered one.
   */
  private decollide(ts: number) {
    // obstacles; `own` = the entity they belong to (its own label / tags may touch them)
    const fixed: (Box & { own?: Ent })[] = []
    type Item = { box: Box; n: number; at: (c: number) => Box; set: (c: number) => void; ent?: Ent }
    const items: Item[] = []
    const ents: Ent[] = []
    for (const e of this.ents.values()) if (!e.removing) ents.push(e)
    ents.sort((a, b) => (a.to.y - a.to.x) - (b.to.y - b.to.x) || (a.to.x + a.to.y) - (b.to.x + b.to.y))
    for (const e of ents) {
      const sx = (e.to.x + e.to.y) * A
      const sy = ((e.to.y - e.to.x) * A) / 2
      const g = e.tglyph
      if (e.spec.kind === 'note') {
        const w = e.labelW * ts, h = e.noteH * ts
        fixed.push({ l: sx - w / 2, t: sy - h / 2, r: sx + w / 2, b: sy + h / 2 })
        continue
      }
      if (e.floor) continue
      // iso blocks leave their corners empty: use the middle of the drawing as the obstacle
      const gw = g.x1 - g.x0, gh = g.y1 - g.y0
      fixed.push({ l: sx + g.x0 + gw * 0.16, t: sy + g.y0 + gh * 0.08, r: sx + g.x1 - gw * 0.16, b: sy + g.y1 - gh * 0.12 })
      // the state badge on the drawing's corner
      if (e.badgeEl) { const bx = sx + g.x1 - 6, by = sy + g.y0 + 8, br = 8 * ts; fixed.push({ l: bx - br, t: by - br, r: bx + br, b: by + br, own: e }) }
      if (e.labelH) {
        const w = this.lw(e) * ts + 4, h = this.lh(e) * ts
        const top = sy + g.y1 + 3
        const q = Math.min(this.lw(e) * 0.32, 34)
        // last resort: beside the drawing, vertically centred on it
        const sideY = ((g.y0 + g.y1) / 2 - top + sy - h / 2) / ts
        const right = (g.x1 + w / 2 + 3) / ts, left = (g.x0 - w / 2 - 3) / ts
        const cands = [[0, 0], [0, 6], [-q, 0], [q, 0], [0, 12], [-q, 6], [q, 6], [0, 18], [-2 * q, 0], [2 * q, 0], [-q, 12], [q, 12], [0, 26], [-2 * q, 8], [2 * q, 8], [right, sideY], [left, sideY], [right, sideY + 10], [left, sideY + 10]]
        const at = (c: number): Box => { const dx = cands[c][0] * ts, dy = cands[c][1] * ts; return { l: sx - w / 2 + dx, t: top + dy, r: sx + w / 2 + dx, b: top + h + dy } }
        items.push({ box: at(0), n: cands.length, at, ent: e, set: (c) => { e.offTo.ldx = cands[c][0]; e.offTo.ldy = cands[c][1] } })
      } else { e.offTo.ldx = 0; e.offTo.ldy = 0 }
      // tag pills and the practice mark above them move as one block
      const marked = !!this.marks[e.id]
      if (e.tagH || marked) {
        const w = Math.max(e.tagH ? e.tagW * ts + 2 : 0, marked ? 17 * ts : 0)
        const h = (e.tagH ? e.tagH * ts : 0) + (marked ? (e.tagH ? 20.5 * ts : 17 * ts) : 0)
        const bot = e.tagH ? sy + g.y0 - 6 : sy + g.y0 - 3.5 * ts
        const q = Math.min((e.tagH ? e.tagW : 17) * 0.3, 30)
        const sideY = ((g.y0 + g.y1) / 2 + h / 2 - bot + sy) / ts
        const right = (g.x1 + w / 2 + 3) / ts, left = (g.x0 - w / 2 - 3) / ts
        const cands = [[0, 0], [0, -6], [-q, 0], [q, 0], [0, -12], [-q, -6], [q, -6], [0, -18], [-2 * q, 0], [2 * q, 0], [-q, -12], [q, -12], [0, -26], [-2.5 * q, -8], [2.5 * q, -8], [right, sideY], [left, sideY], [right, sideY - 10], [left, sideY - 10]]
        const at = (c: number): Box => { const dx = cands[c][0] * ts, dy = cands[c][1] * ts; return { l: sx - w / 2 + dx, t: bot - h + dy, r: sx + w / 2 + dx, b: bot + dy } }
        items.push({ box: at(0), n: cands.length, at, ent: e, set: (c) => { e.offTo.tdx = cands[c][0]; e.offTo.tdy = cands[c][1] } })
      } else { e.offTo.tdx = 0; e.offTo.tdy = 0 }
    }
    // reduced motion draws one still packet per flow on its first hop (drawStaticFlows)
    if (this.reduced) {
      for (const f of this.flows) {
        const hops = resolveAll(f.spec, this.links)
        for (const { l, dir } of hops?.[0] ?? []) {
          const a = this.ents.get(l.spec.from), b = this.ents.get(l.spec.to)
          if (!a || !b) continue
          const pl = poly(trim(orthoRoute([a.to.x, a.to.y], [b.to.x, b.to.y], l.spec.via as Pt[] | undefined), a.to.r, b.to.r).map(([x, y]) => iso(x, y)))
          const p = pointAt(pl, dir > 0 ? 0.42 : 0.58)
          fixed.push({ l: p[0] - 9, t: p[1] - 14, r: p[0] + 9, b: p[1] + 4 })
        }
      }
    }
    for (const l of this.links.values()) {
      if (!l.lblEl || !l.spec.label) continue
      const a = this.ents.get(l.spec.from), b = this.ents.get(l.spec.to)
      if (!a || !b) continue
      const route = orthoRoute([a.to.x, a.to.y], [b.to.x, b.to.y], l.spec.via as Pt[] | undefined)
      const pl = poly(trim(route, a.to.r, b.to.r).map(([x, y]) => iso(x, y)))
      const w = (textWidth(l.spec.label, 9.5, 600) + 10) * ts
      const slide = [0.5, 0.4, 0.6, 0.32, 0.68, 0.25, 0.75]
      const at = (c: number): Box => { const p = pointAt(pl, slide[c]); return { l: p[0] - w / 2, t: p[1] - 8 * ts, r: p[0] + w / 2, b: p[1] + 7 * ts } }
      items.push({ box: at(0), n: slide.length, at, set: (c) => { l.ltTo = slide[c] } })
    }
    const area = (a: Box, b: Box) => {
      const w = Math.min(a.r, b.r) - Math.max(a.l, b.l)
      if (w <= 0) return 0
      const h = Math.min(a.b, b.b) - Math.max(a.t, b.t)
      return h <= 0 ? 0 : w * h
    }
    const chosen = items.map(() => 0)
    for (let pass = 0; pass < 3; pass++) {
      let changed = false
      for (let i = 0; i < items.length; i++) {
        const it = items[i]
        let best = 0, bestScore = Infinity
        for (let c = 0; c < it.n; c++) {
          const bx = it.at(c)
          let s = 0
          for (const f of fixed) if (!f.own || f.own !== it.ent) s += area(bx, f)
          for (let j = 0; j < items.length; j++) {
            if (j === i || (it.ent && items[j].ent === it.ent)) continue
            s += area(bx, items[j].box)
          }
          // a small cost per step away from the natural spot, so free spots near home win
          const score = s + (s > 0 ? 1e6 : 0) + c * 0.5
          if (score < bestScore) { bestScore = score; best = c }
          if (s === 0) break
        }
        if (best !== chosen[i]) changed = true
        chosen[i] = best
        it.box = it.at(best)
      }
      if (!changed && pass > 0) break
    }
    items.forEach((it, i) => it.set(chosen[i]))
  }

  private lw(e: Ent) { return this.lod ? e.labelW1 : e.labelW }
  private lh(e: Ent) { return this.lod ? e.labelH1 : e.labelH }

  // ---- camera ---------------------------------------------------------------
  private tsFor(camW: number) {
    // keep text readable when the stage is small: scale labels up (not the drawing);
    // compact mode (one-line labels) has room to scale them further
    const pxPerUnit = this.size.w / camW
    return Math.max(1, Math.min(this.lod ? 2.3 : 1.6, 0.9 / pxPerUnit))
  }

  /**
   * Lay out the labels and fit the camera to the target scene. Label size depends on the
   * camera (text scale) and the camera on the labels, so settle the pair in a few rounds.
   */
  private refit(): Cam {
    let cam = this.settleFit()
    if (!this.thumb) {
      // a big scene on a small stage: if label text would end up tiny, switch to compact labels
      // (first line only, scaled up more); hysteresis keeps a resize from flapping between modes
      const ppu = this.size.w / cam.w
      const font = 11.5 * Math.max(1, Math.min(1.6, 0.9 / ppu)) * ppu // label px with full labels
      const want = this.lod ? font < 9.2 : font < 8.4
      if (want !== this.lod) {
        this.lod = want
        this.svg.classList.toggle('sc-lod', want)
        cam = this.settleFit()
      }
    }
    return cam
  }

  private settleFit(): Cam {
    let ts = this.tsFor(this.fitBounds(this.ts * this.tsK).w)
    let cam = this.fitBounds(ts)
    let fitTs = ts
    for (let i = 0; i < 4; i++) {
      if (!this.thumb) this.decollide(ts)
      cam = this.fitBounds(ts)
      fitTs = ts
      const nts = this.tsFor(cam.w)
      if (Math.abs(nts - ts) < 0.004) break
      ts = nts
    }
    // draw text at exactly the scale the camera was fitted for, so nothing outgrows the fit
    this.tsK = fitTs / this.tsFor(cam.w)
    return cam
  }

  private fitBounds(ts: number): Cam {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
    const add = (l: number, t: number, r: number, b: number) => {
      if (l < x0) x0 = l
      if (r > x1) x1 = r
      if (t < y0) y0 = t
      if (b > y1) y1 = b
    }
    for (const e of this.ents.values()) {
      if (e.removing) continue
      const sx = (e.to.x + e.to.y) * A
      const sy = ((e.to.y - e.to.x) * A) / 2
      const g = e.tglyph
      const o = e.offTo
      if (e.spec.kind === 'note') {
        const w = e.labelW * ts, h = (e.noteH || 26) * ts
        add(sx - w / 2 - 4, sy - h / 2 - 4, sx + w / 2 + 4, sy + h / 2 + 4)
        continue
      }
      add(sx + g.x0 - 4, sy + g.y0 - 4, sx + g.x1 + 4, sy + g.y1 + 4)
      if (e.labelH && !e.floor) {
        const w = this.lw(e) * ts, cx = sx + o.ldx * ts, top = sy + g.y1 + 3 + o.ldy * ts
        add(cx - w / 2 - 4, top, cx + w / 2 + 4, top + this.lh(e) * ts + 4)
      }
      if (e.tagH) {
        const w = e.tagW * ts, cx = sx + o.tdx * ts, bot = sy + g.y0 - 6 + o.tdy * ts
        add(cx - w / 2 - 4, bot - e.tagH * ts - 4, cx + w / 2 + 4, bot)
      }
      if (this.marks[e.id]) {
        const cx = sx + o.tdx * ts
        const cy = e.tagH ? sy + g.y0 - 6 + o.tdy * ts - e.tagH * ts - 12 * ts : sy + g.y0 + o.tdy * ts - 12 * ts
        add(cx - 10 * ts, cy - 10 * ts, cx + 10 * ts, cy + 10 * ts)
      }
    }
    // wire labels, where de-collision put them
    for (const l of this.links.values()) {
      if (!l.lblEl || !l.spec.label) continue
      const a = this.ents.get(l.spec.from), b = this.ents.get(l.spec.to)
      if (!a || !b || a.removing || b.removing) continue
      const pl = poly(trim(orthoRoute([a.to.x, a.to.y], [b.to.x, b.to.y], l.spec.via as Pt[] | undefined), a.to.r, b.to.r).map(([x, y]) => iso(x, y)))
      const p = pointAt(pl, l.ltTo)
      const w = (textWidth(l.spec.label, 9.5, 600) + 10) * ts
      add(p[0] - w / 2 - 3, p[1] - 9 * ts, p[0] + w / 2 + 3, p[1] + 8 * ts)
    }
    // wires routed through waypoints can reach past the entities
    for (const l of this.links.values()) {
      if (!l.spec.via?.length) continue
      const a = this.ents.get(l.spec.from)
      const b = this.ents.get(l.spec.to)
      if (!a || !b) continue
      for (const [bx, by] of orthoRoute([a.to.x, a.to.y], [b.to.x, b.to.y], l.spec.via as Pt[])) {
        const [px, py] = iso(bx, by)
        add(px - 8, py - 8, px + 8, py + 8)
      }
    }
    if (!isFinite(x0)) { x0 = -200; x1 = 200; y0 = -120; y1 = 120 }
    const pad = this.thumb ? 10 : 26
    x0 -= pad; x1 += pad; y0 -= pad; y1 += pad
    let w = Math.max(x1 - x0, this.thumb ? 120 : 340)
    let h = Math.max(y1 - y0, this.thumb ? 70 : 200)
    const cx = (x0 + x1) / 2
    const cy = (y0 + y1) / 2
    // fit into the stage minus the caller's reserved edges (e.g. an overlay pill in a corner)
    const P = this.fitPad
    const aw = Math.max(60, this.size.w - P.left - P.right), ah = Math.max(60, this.size.h - P.top - P.bottom)
    const ar = aw / ah
    if (w / h < ar) w = h * ar
    else h = w / ar
    const upp = w / aw
    return { x: cx - w / 2 - P.left * upp, y: cy - h / 2 - P.top * upp, w: w + (P.left + P.right) * upp, h: h + (P.top + P.bottom) * upp }
  }

  private setCam(c: Cam) {
    this.cam.x = c.x; this.cam.y = c.y; this.cam.w = c.w; this.cam.h = c.h
  }

  /** Glide the camera to `target`, starting from where it is now and at the speed it has now. */
  private startCam(target: Cam, now: number, dur: number) {
    const v = this.camV, f = this.camFrom, t = this.camTo
    if (this.camAnim) {
      const el = now - this.camStart
      v.x = glideVel(f.x, t.x, v.x, el, this.camDur)
      v.y = glideVel(f.y, t.y, v.y, el, this.camDur)
      v.w = glideVel(f.w, t.w, v.w, el, this.camDur)
      v.h = glideVel(f.h, t.h, v.h, el, this.camDur)
    } else { v.x = v.y = v.w = v.h = 0 }
    Object.assign(f, this.cam)
    Object.assign(t, target)
    this.camStart = now
    this.camDur = dur
    this.camAnim = true
  }

  private applyCam(force = false) {
    const c = this.cam
    const vb = `${f1(c.x)} ${f1(c.y)} ${f1(c.w)} ${f1(c.h)}`
    if (vb !== this.wView || force) {
      this.wView = vb
      this.svg.setAttribute('viewBox', vb)
      if (this.gradEl) {
        this.gradEl.setAttribute('cx', f1(c.x + c.w / 2))
        this.gradEl.setAttribute('cy', f1(c.y + c.h / 2))
        this.gradEl.setAttribute('r', f1(Math.max(c.w, c.h) * 0.62))
      }
    }
    const ts = this.tsFor(c.w) * this.tsK
    if (Math.abs(ts - this.ts) > 0.002 || force) {
      this.ts = ts
      for (const e of this.ents.values()) this.placeOver(e)
      for (const l of this.links.values()) if (l.lblEl) this.placeLinkParts(l)
    }
  }

  private drawGrid() {
    let d = ''
    const N = 36
    for (let k = -N; k <= N; k += 2) {
      const [ax, ay] = iso(k, -N)
      const [bx, by] = iso(k, N)
      const [cx, cy] = iso(-N, k)
      const [dx, dy] = iso(N, k)
      d += `M${f1(ax)} ${f1(ay)}L${f1(bx)} ${f1(by)}M${f1(cx)} ${f1(cy)}L${f1(dx)} ${f1(dy)}`
    }
    if (this.thumb) { this.L.grid.removeAttribute('mask'); this.L.grid.setAttribute('class', 'sc-grid sc-grid-thumb') }
    mk('path', { d, class: 'sc-gridline' }, this.L.grid)
  }

  // ---- static flow arrows (reduced motion / thumbnails) ---------------------
  private clearFlows() {
    this.L.flows.replaceChildren()
    delete this.L.flows.dataset.html
  }

  private drawStaticFlows() {
    const layer = this.L.flows
    if (this.thumb) { this.clearFlows(); return }
    const drawn = new Set<string>()
    let html = ''
    for (const f of this.flows) {
      const hops = resolveAll(f.spec, this.links)
      if (!hops) continue
      const kind = f.spec.pattern?.[0] ?? f.spec.kind ?? 'req'
      const two = !!(f.spec.back || f.spec.bounce)
      hops.forEach((opts, i) => {
        for (const { l, dir } of opts) {
          const key = `${l.id}:${dir}:${two}`
          if (drawn.has(key)) continue
          drawn.add(key)
          const pts = dir > 0 ? l.poly.pts : [...l.poly.pts].reverse()
          html += `<path class="sc-flowline${kind === 'fail' || kind === 'poison' ? ' fl-fail' : ''}" d="${roundedPath(pts, 8)}" marker-end="url(#${this.uid}-arrow)"${two ? ` marker-start="url(#${this.uid}-arrow)"` : ''}/>`
          if (i === 0) {
            const [x, y] = pointAt(l.poly, dir > 0 ? 0.42 : 0.58)
            html += `<g class="pk pk-${kind}" transform="translate(${f1(x)} ${f1(y)}) scale(1.2)">${packetSvg[kind]}</g>`
          }
        }
      })
    }
    if (html !== layer.dataset.html) { layer.innerHTML = html; layer.dataset.html = html }
  }

  // ---- packets ----------------------------------------------------------------
  private acquire(look: PacketKind | 'back'): PEl {
    const free = this.pool.get(look)
    const pe = free?.pop()
    if (pe) { pe.el.style.display = ''; pe.el.style.opacity = '0'; pe.op = '0'; return pe }
    const el = mk('g', { class: `pk pk-${look === 'back' ? 'res' : look}`, transform: 'translate(0 0) scale(1.2)' }, this.L.packets)
    el.innerHTML = packetSvg[look]
    el.style.opacity = '0'
    // move packets through the transform list: no string building or parsing per frame
    let tr: SVGTransform | null = null
    try { tr = el.transform.baseVal.numberOfItems ? el.transform.baseVal.getItem(0) : null } catch { tr = null }
    return { el, tr, op: '0', look }
  }
  private release(p: Pkt) {
    p.pe.el.style.display = 'none'
    const arr = this.pool.get(p.pe.look) ?? []
    arr.push(p.pe)
    this.pool.set(p.pe.look, arr)
  }
  private setLook(p: Pkt, look: PacketKind) {
    if (p.look === look) return
    const prevOp = p.pe.op
    this.release(p)
    p.look = look
    p.pe = this.acquire(look)
    p.pe.el.style.opacity = prevOp
    p.pe.op = prevOp
  }

  private spawn(f: FlowRt) {
    const s = f.spec
    const chosen: string[] = []
    for (let i = 0; i < s.route.length; i++) {
      const hop = s.route[i]
      if (!Array.isArray(hop)) { chosen.push(hop); continue }
      if (!hop.length) return
      let k = 0
      if (s.pick === 'random') k = Math.floor(Math.random() * hop.length)
      else if (s.pick === 'weights' && s.weights?.length === hop.length) {
        // smooth weighted round robin: proportional and evenly spread
        let cur = f.wrr[i]
        if (!cur || cur.length !== hop.length) cur = f.wrr[i] = hop.map(() => 0)
        const total = s.weights.reduce((a, b) => a + Math.max(0, b), 0) || 1
        let best = 0
        for (let j = 0; j < hop.length; j++) { cur[j] += Math.max(0, s.weights[j]); if (cur[j] > cur[best]) best = j }
        cur[best] -= total
        k = best
      } else {
        k = (f.rr[i] ?? 0) % hop.length
        f.rr[i] = k + 1
      }
      chosen.push(hop[k])
    }
    const links: Lnk[] = []
    const dirs: number[] = []
    let node: string | null = null
    for (let i = 0; i < chosen.length; i++) {
      const l = this.links.get(chosen[i])
      if (!l || l.removing) return
      let dir = 1
      // the first hop always runs from -> to; later hops continue from where the packet is
      if (i === 0) dir = 1
      else if (l.spec.from === node) dir = 1
      else if (l.spec.to === node) dir = -1
      else return
      node = dir > 0 ? l.spec.to : l.spec.from
      links.push(l)
      dirs.push(dir)
    }
    if (!links.length) return
    const kind: PacketKind = s.pattern?.length ? s.pattern[f.n++ % s.pattern.length] : (s.kind ?? 'req')
    const p: Pkt = {
      pe: this.acquire(kind), look: kind, kind, links, dirs, seg: 0, t: 0, back: false, resBack: !!s.back, bounce: !!s.bounce,
      speed: (s.speed ?? 1) * (packetSpeed[kind] ?? 1), dwell: 0, dying: 0, age: 0, x: 0, y: 0,
    }
    const start = pointInto(links[0].poly, 0, PT)
    p.x = start[0]; p.y = start[1]
    this.packets.push(p)
  }

  private stepPackets(dt: number, render: boolean) {
    for (const f of this.flows) {
      f.acc += dt * Math.min(12, Math.max(0, f.spec.rate))
      let guard = 0
      while (f.acc >= 1 && guard++ < 6) { f.acc -= 1; this.spawn(f) }
      if (f.acc > 1) f.acc = 1
    }
    const list = this.packets
    let w = 0
    for (let i = 0; i < list.length; i++) {
      const p = list[i]
      if (this.stepPacket(p, dt, render)) list[w++] = p
    }
    list.length = w
  }

  /** Advance one packet; false when it is done (and released). */
  private stepPacket(p: Pkt, dt: number, render: boolean): boolean {
    p.age += dt
    if (p.dying > 0) {
      p.dying -= dt
      if (p.dying <= 0) { this.release(p); return false }
      if (render) this.placePkt(p)
      return true
    }
    if (p.dwell > 0) { p.dwell -= dt; return true }
    const l = p.links[p.seg]
    if (!l || l.removing) { p.dying = 0.25; return true }
    const dir = p.back ? -p.dirs[p.seg] : p.dirs[p.seg]
    const prevT = p.t
    p.t += (BASE_SPEED * p.speed * dt) / Math.max(24, l.poly.len)
    // a cut link: the packet is lost in the gap
    if (l.cutEl && prevT < 0.5 && p.t >= 0.5) {
      if (render) { const m = pointInto(l.poly, 0.5, PT); this.burst(m[0], m[1], 'fail') }
      this.release(p)
      return false
    }
    if (p.t >= 1) {
      p.t = 1
      const end = pointInto(l.poly, dir > 0 ? 1 : 0, PT)
      p.x = end[0]; p.y = end[1]
      if (!p.back) {
        if (l.spec.fail && Math.random() < l.spec.fail) { if (render) this.burst(p.x, p.y, 'fail'); this.release(p); return false }
        if (p.seg < p.links.length - 1) { p.seg++; p.t = 0; p.dwell = 0.05 }
        else if (p.kind === 'fail' || p.kind === 'poison') { if (render) this.burst(p.x, p.y, 'fail'); this.release(p); return false }
        else if (p.resBack) { p.back = true; p.t = 0; p.dwell = 0.14; if (p.kind !== 'mine') this.setLook(p, 'res') }
        else if (p.bounce) { p.back = true; p.t = 0; p.dwell = 0.1 }
        else { p.dying = 0.18 }
      } else {
        if (p.seg > 0) { p.seg--; p.t = 0; p.dwell = 0.05 }
        else p.dying = 0.18
      }
      if (render) this.placePkt(p)
      return true
    }
    const at = pointInto(l.poly, dir > 0 ? p.t : 1 - p.t, PT)
    p.x = at[0]; p.y = at[1]
    if (render) this.placePkt(p)
    return true
  }

  private placePkt(p: Pkt) {
    const pe = p.pe
    if (pe.tr) pe.tr.setTranslate(p.x, p.y)
    else pe.el.setAttribute('transform', `translate(${f1(p.x)} ${f1(p.y)}) scale(1.2)`)
    const op = p.dying > 0 ? Math.max(0, p.dying / 0.25) : Math.min(1, p.age / 0.15)
    const s = op >= 1 ? '1' : op.toFixed(2)
    if (pe.op !== s) { pe.op = s; pe.el.style.opacity = s }
  }

  private prewarm(seconds: number) {
    const dt = 1 / 30
    for (let t = 0; t < seconds; t += dt) this.stepPackets(dt, false)
    for (const p of this.packets) { p.age = 1; this.placePkt(p) }
  }

  private burst(x: number, y: number, kind: 'fail' | 'ok') {
    let el = this.burstPool.pop()
    if (!el) {
      el = mk('g', {}, this.L.bursts)
      el.innerHTML = '<circle r="5"/><path d="M0 -7V-11M6 -3.5 9.5 -5.5M6 3.5 9.5 5.5M0 7V11M-6 3.5-9.5 5.5M-6 -3.5-9.5 -5.5"/>'
    }
    el.setAttribute('class', `sc-burst b-${kind}`)
    el.style.display = ''
    this.bursts.push({ el, life: 0, x, y: y - 4 })
  }

  private stepBursts(dt: number) {
    const list = this.bursts
    let w = 0
    for (let i = 0; i < list.length; i++) {
      const b = list[i]
      b.life += dt / 0.5
      if (b.life >= 1) { b.el.style.display = 'none'; this.burstPool.push(b.el); continue }
      const k = easeOut(b.life)
      b.el.setAttribute('transform', `translate(${f1(b.x)} ${f1(b.y)}) scale(${(0.5 + k * 1.1).toFixed(3)})`)
      b.el.style.opacity = (1 - b.life).toFixed(2)
      list[w++] = b
    }
    list.length = w
  }

  // ---- loop -----------------------------------------------------------------
  /**
   * The time new tweens start from. While the loop runs it is the last frame's timestamp, so
   * the next frame is exactly one frame into the new tween (rAF timestamps can be earlier than
   * performance.now() in an event handler, which would otherwise stall a moving entity a frame).
   */
  private clock() {
    return this.raf && this.frameT ? this.frameT : performance.now()
  }

  private kick() {
    if (this.destroyed || this.raf || !this.visible) return
    if (!this.needsLoop()) return
    this.last = performance.now()
    this.raf = requestAnimationFrame(this.tick)
  }

  private needsLoop() {
    if (this.thumb) return this.tweening || this.camAnim
    const packetsOn = !this.reduced && !this.paused && (this.flows.length > 0 || this.packets.length > 0)
    return this.tweening || this.camAnim || packetsOn || this.bursts.length > 0 || this.dyingLinks.length > 0
  }

  private tick = (now: number) => {
    this.raf = 0
    if (this.destroyed) return
    this.frameT = now
    // rAF timestamps can be a little older than the performance.now() taken in kick()
    const dt = Math.min(MAX_DT, Math.max(0, (now - this.last) / 1000))
    this.last = Math.max(this.last, now)
    const wasCam = this.camAnim
    if (this.camAnim) {
      const el = now - this.camStart
      const a = this.camFrom, b = this.camTo, v = this.camV, d = this.camDur
      this.cam.x = glideAt(a.x, b.x, v.x, el, d)
      this.cam.y = glideAt(a.y, b.y, v.y, el, d)
      this.cam.w = glideAt(a.w, b.w, v.w, el, d)
      this.cam.h = glideAt(a.h, b.h, v.h, el, d)
      if (el >= d) this.camAnim = false
      this.applyCam()
    }
    if (this.tweening || this.dyingLinks.length) this.stepTween(now)
    // the camera came to rest: let resting labels land on whole pixels
    if (wasCam && !this.camAnim) for (const e of this.ents.values()) if (!e.active) this.placeEnt(e)
    if (!this.reduced && !this.thumb && !this.paused) this.stepPackets(dt * this.speed, true)
    if (this.bursts.length) this.stepBursts(dt)
    if (this.visible && this.needsLoop()) this.raf = requestAnimationFrame(this.tick)
    else this.frameT = 0
  }

  private stepTween(now: number) {
    let moving = false
    for (const e of this.ents.values()) {
      if (!e.active) continue
      const el = now - e.t0 - e.delay
      const raw = clamp01(el / e.dur)
      const k = easeInOut(raw)
      const ko = e.enter ? easeOut(raw) : k
      const px = e.x, py = e.y
      e.x = glideAt(e.from.x, e.to.x, e.vx, el, e.dur)
      e.y = glideAt(e.from.y, e.to.y, e.vy, el, e.dur)
      if (px !== e.x || py !== e.y) this.depthDirty = true
      const pw = e.w, ph = e.h
      e.w = lerp(e.from.w, e.to.w, k)
      e.h = lerp(e.from.h, e.to.h, k)
      e.load = lerp(e.from.load, e.to.load, easeOut(raw))
      e.op = lerp(e.from.op, e.to.op, ko)
      e.sc = lerp(e.from.sc, e.to.sc, e.enter ? easeOutBack(raw) : k)
      e.r = lerp(e.from.r, e.to.r, k)
      if (e.floor && (Math.abs(pw - e.w) > 0.001 || Math.abs(ph - e.h) > 0.001)) this.rebuildFloor(e)
      if (raw >= 1 && e.removing) { this.removeEnt(e); continue }
      const oraw = clamp01((now - e.ot0) / e.odur)
      if (e.offMove || oraw < 1) {
        const ok = easeInOut(oraw)
        let still = true
        for (const key of OFF_KEYS) {
          const v = lerp(e.offFrom[key], e.offTo[key], ok)
          if (v !== e.off[key]) { e.off[key] = v; still = false }
        }
        e.offMove = oraw < 1
        if (!still) this.placeOver(e)
      }
      if (raw >= 1) e.enter = false
      if (raw >= 1 && oraw >= 1) { e.active = false; Object.assign(e.off, e.offTo) }
      this.placeEnt(e)
      if (e.active) moving = true
    }
    for (const l of this.links.values()) {
      if (l.fading) {
        const k = easeOut(clamp01((now - l.t0 - l.delay) / LINK_MS))
        l.op = lerp(l.fop, l.top, k)
        if (k >= 1) l.fading = false
        else moving = true
      }
      if (l.lt !== l.ltTo) {
        const k = easeInOut(clamp01((now - l.lt0) / MOVE_MS))
        l.lt = k >= 1 ? l.ltTo : lerp(l.ltFrom, l.ltTo, k)
        l.wLbl = ''
        if (k < 1) moving = true
      }
      this.geomLink(l)
      this.opLink(l)
    }
    let w = 0
    for (const l of this.dyingLinks) {
      const k = clamp01((now - l.t0) / LINK_DIE_MS)
      l.op = lerp(l.fop, 0, k)
      if (k >= 1) { l.g.remove(); continue }
      this.geomLink(l)
      this.opLink(l)
      this.dyingLinks[w++] = l
    }
    this.dyingLinks.length = w
    this.sortDepth()
    if (!moving) {
      this.tweening = false
      if (this.reduced) this.drawStaticFlows()
    }
  }

  /** Jump every tween to its end (reduced motion switched on mid-step). */
  private settle() {
    for (const e of [...this.ents.values()]) {
      if (!e.active) continue
      if (e.removing) { this.removeEnt(e); continue }
      Object.assign(e, e.to)
      e.active = false; e.enter = false
      if (e.floor) this.rebuildFloor(e)
      this.snapOff(e)
    }
    for (const l of this.links.values()) { l.op = l.top; l.fading = false; l.lt = l.ltTo }
    for (const l of this.dyingLinks) l.g.remove()
    this.dyingLinks = []
    if (this.camAnim) { this.setCam(this.camTo); this.camAnim = false }
    this.tweening = false
    this.depthDirty = true
    this.layout()
    this.applyCam(true)
  }

  private rebuildFloor(e: Ent) {
    e.glyph = glyphFor({ ...e.spec, w: e.w, h: e.h })
    const st = e.spec.state ?? 'ok'
    e.body.setAttribute('class', `sc-ent fam-${familyOf[e.spec.kind]} k-${e.spec.kind} st-${st}`)
    e.body.innerHTML = `<g class="sc-shake">${e.glyph.body}</g>`
  }
}

// ---- helpers ------------------------------------------------------------------
function bodySig(s: SceneEntity): string {
  // floor areas tween their size (rebuildFloor), so their size is not part of the signature
  const floor = s.kind === 'region' || s.kind === 'zone'
  return [s.kind, s.state ?? 'ok', s.count ?? '', s.capacity ?? '', floor ? '' : s.w ?? '', floor ? '' : s.h ?? '', s.load === undefined ? 'n' : 'm', floor ? `${s.label}|${s.sub}` : ''].join('|')
}
function overSig(s: SceneEntity): string {
  return JSON.stringify([s.label, s.sub, s.go, s.tags, s.state])
}
function flowKey(s: SceneFlow): string {
  return JSON.stringify([s.route, s.pick ?? ''])
}

function stateBadge(st: SceneEntity['state']): string {
  switch (st) {
    case 'down': return `<g class="sc-badge b-down"><circle r="7.5"/><path d="M-3 -3l6 6M3 -3l-6 6"/></g>`
    case 'hot': return `<g class="sc-badge b-hot"><circle r="7.5"/><path d="M0 -3.6v4.2M0 3.2v.2"/></g>`
    case 'slow': return `<g class="sc-badge b-slow"><circle r="7.5"/><path d="M0 -3.8v3.8l2.6 1.6"/></g>`
    case 'new': return `<g class="sc-badge b-new"><circle r="7.5"/><path d="M0 -3.6v7.2M-3.6 0h7.2"/></g>`
    default: return ''
  }
}

/**
 * Crossfade a rebuilt part: the new one fades in, the old one fades out from whatever opacity
 * it has right now (it may itself be mid-fade after a quick second step), then is removed.
 */
function crossfade(next: Element, old: Element, inMs: number, outMs: number) {
  if (!next.animate) { old.remove(); return }
  next.animate([{ opacity: 0 }, { opacity: 1 }], { duration: inMs, easing: 'cubic-bezier(0.2, 0.7, 0.2, 1)' })
  // implicit start keyframe = the current (possibly animated) opacity, so no pop back to 1
  const a = old.animate({ opacity: 0 }, { duration: outMs, easing: 'ease-in', fill: 'forwards' })
  a.onfinish = () => old.remove()
  a.oncancel = () => old.remove()
}

/** Every link a flow can use, per hop, with travel direction. */
function resolveAll(s: SceneFlow, links: Map<string, Lnk>): { l: Lnk; dir: number }[][] | null {
  const out: { l: Lnk; dir: number }[][] = []
  let at: Set<string> | null = null
  for (let i = 0; i < s.route.length; i++) {
    const hop = s.route[i]
    const opts = Array.isArray(hop) ? hop : [hop]
    const next = new Set<string>()
    const row: { l: Lnk; dir: number }[] = []
    for (const id of opts) {
      const l = links.get(id)
      if (!l) continue
      let dir = 1
      if (at === null) dir = 1
      else if (at.has(l.spec.from)) dir = 1
      else if (at.has(l.spec.to)) dir = -1
      else continue
      next.add(dir > 0 ? l.spec.to : l.spec.from)
      row.push({ l, dir })
    }
    if (!row.length) return out.length ? out : null
    out.push(row)
    at = next
  }
  return out
}

/** A plain-language description of a scene for screen readers. */
export function describeScene(scene: Scene): string {
  const parts: string[] = []
  for (const e of Object.values(scene.entities ?? {})) {
    if (e.kind === 'region' || e.kind === 'zone') { if (e.label) parts.push(`area ${e.label}`); continue }
    let s = e.label ?? e.kind
    const bits: string[] = []
    if (e.label) bits.push(e.kind)
    if (e.state && e.state !== 'ok') bits.push(stateWord[e.state])
    if (e.load !== undefined) bits.push(`load ${Math.round(e.load * 100)}%`)
    if (e.count !== undefined && (e.kind === 'queue' || e.kind === 'channel')) bits.push(`${e.count} waiting`)
    for (const t of e.tags ?? []) bits.push(t.text)
    if (bits.length) s += ` (${bits.join(', ')})`
    parts.push(s)
  }
  return parts.join('; ')
}
const stateWord = { ok: 'ok', hot: 'overloaded', down: 'down', off: 'switched off', new: 'new', ghost: 'placeholder', slow: 'slow' } as const
