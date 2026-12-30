/**
 * SceneEngine: renders a story Scene into an <svg> and animates it imperatively.
 *
 * React owns the <svg> element only. Everything inside is created and updated here, so a
 * frame never re-renders React: entities and links are kept by id and tweened between
 * scenes (position, load, opacity, scale), packets are pooled DOM nodes moved along
 * pre-computed polylines in one requestAnimationFrame loop, and the camera (the viewBox)
 * eases to fit whatever is on the board. The loop sleeps when nothing moves, when the
 * stage is off-screen and when the tab is hidden.
 */
import type { PacketKind, Scene, SceneEntity, SceneFlow, SceneLink } from '../../types/story.ts'
import { clamp01, depthOf, easeInOut, easeOut, easeOutBack, f1, iso, lerp, orthoRoute, pointAt, poly, roundedPath, trim, type Poly, type Pt } from './iso.ts'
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
const CAM_MS = 900
const BASE_SPEED = 105 // screen px per second for a speed-1 packet

interface Ent {
  id: string
  spec: SceneEntity
  x: number; y: number; w: number; h: number; load: number; op: number; sc: number
  from: { x: number; y: number; w: number; h: number; load: number; op: number; sc: number }
  to: { x: number; y: number; w: number; h: number; load: number; op: number; sc: number }
  delay: number
  enter: boolean
  g: SVGGElement
  body: SVGGElement
  over: SVGGElement
  overInner: SVGGElement
  glyph: Glyph
  meterEl: SVGRectElement | null
  meterLv: string
  sig: string
  osig: string
  removing: boolean
  floor: boolean
  labelH: number
  labelW: number
  tagH: number
  tagW: number
  /** Transparent box behind the glyph that catches pointer events when the entity is a hit target. */
  hitbox: SVGRectElement
  /** Right / wrong / focus marker drawn above the glyph (practice "spot" items). */
  markEl: SVGGElement | null
}

interface Lnk {
  key: string
  id: string
  spec: SceneLink
  g: SVGGElement
  path: SVGPathElement
  extra: SVGGElement
  poly: Poly
  op: number; fop: number; top: number
  delay: number
  removing: boolean
  styleSig: string
}

interface FlowRt {
  spec: SceneFlow
  acc: number
  n: number
  rr: number[]
  wrr: number[][]
}

interface Pkt {
  el: SVGGElement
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

/** How a clickable entity is marked (practice "spot" items). Shown with an icon, not colour alone. */
export type EntityMark = 'right' | 'wrong' | 'focus'

export interface EngineOptions {
  /** Static thumbnail: no grid fade, no packets, no loop. */
  thumb?: boolean
  reduced?: boolean
}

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
  private pool = new Map<string, SVGGElement[]>()
  private bursts: Burst[] = []
  private burstPool: SVGGElement[] = []
  private tweenStart = 0
  private tweenDur = 0
  private tweening = false
  private cam = { x: -200, y: -120, w: 400, h: 240 }
  private camFrom = { ...this.cam }
  private camTo = { ...this.cam }
  private camStart = 0
  private camAnim = false
  private size = { w: 800, h: 450 }
  private ts = 1
  private raf = 0
  private last = 0
  private visible = true
  private paused = false
  private speed = 1
  private reduced: boolean
  private thumb: boolean
  private first = true
  private linkSeq = 0
  private destroyed = false
  // hit testing (additive; stories never call these)
  private hitIds = new Set<string>()
  private onPick: ((id: string) => void) | null = null
  private marks: Record<string, EntityMark> = {}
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
    const now = performance.now()
    const anim = animate && !this.reduced && !this.first && !this.thumb
    this.tweenStart = now
    this.tweenDur = anim ? MOVE_MS + ENTER_DELAY : 0
    this.tweening = anim

    // entities
    const seen = new Set<string>()
    for (const [id, spec] of Object.entries(scene.entities ?? {})) {
      seen.add(id)
      const target = { x: spec.x, y: spec.y, w: spec.w ?? 0, h: spec.h ?? 0, load: spec.load ?? 0, op: 1, sc: 1 }
      let e = this.ents.get(id)
      if (!e) {
        e = this.createEnt(id, spec)
        e.from = { ...target, op: anim ? 0 : 1, sc: anim ? 0.55 : 1, load: anim ? 0 : target.load }
        e.to = target
        e.delay = anim ? ENTER_DELAY : 0
        e.enter = anim
        Object.assign(e, e.from)
        if (!anim) Object.assign(e, target)
      } else {
        const wasRemoving = e.removing
        e.removing = false
        e.from = { x: e.x, y: e.y, w: e.w, h: e.h, load: e.load, op: e.op, sc: e.sc }
        e.to = target
        e.delay = 0
        e.enter = wasRemoving
        this.updateEnt(e, spec, anim)
        if (!anim) Object.assign(e, target)
      }
    }
    for (const e of this.ents.values()) {
      if (seen.has(e.id) || e.removing) continue
      e.removing = true
      e.from = { x: e.x, y: e.y, w: e.w, h: e.h, load: e.load, op: e.op, sc: e.sc }
      e.to = { ...e.from, op: 0, sc: 0.8 }
      e.delay = 0
      if (!anim) this.removeEnt(e)
    }

    // links
    const lseen = new Set<string>()
    for (const [id, spec] of Object.entries(scene.links ?? {})) {
      if (!this.ents.has(spec.from) || !this.ents.has(spec.to)) continue
      lseen.add(id)
      let l = this.links.get(id)
      if (l && (l.spec.from !== spec.from || l.spec.to !== spec.to || JSON.stringify(l.spec.via ?? null) !== JSON.stringify(spec.via ?? null))) {
        this.killLink(l, anim)
        this.links.delete(id)
        l = undefined
      }
      if (!l) {
        l = this.createLink(id, spec)
        l.fop = anim ? 0 : 1
        l.top = 1
        l.op = l.fop
        l.delay = anim ? ENTER_DELAY : 0
        this.links.set(id, l)
      } else {
        l.removing = false
        l.fop = l.op
        l.top = 1
        l.delay = 0
        l.spec = spec
        this.styleLink(l)
      }
    }
    for (const [id, l] of [...this.links]) {
      if (lseen.has(id)) continue
      this.links.delete(id)
      this.killLink(l, anim)
    }
    if (!anim) for (const l of this.links.values()) l.op = 1

    // packets: those whose links are gone fade out
    for (const p of this.packets) {
      if (p.dying) continue
      if (p.links.some((l) => l.removing || this.links.get(l.id) !== l)) p.dying = 0.3
    }
    // flows
    this.flows = (scene.flows ?? []).map((spec) => ({ spec, acc: 0.55, n: 0, rr: [], wrr: [] }))

    // camera
    const target = this.fitBounds()
    if (anim) {
      this.camFrom = { ...this.cam }
      this.camTo = target
      this.camStart = now
      this.camAnim = true
    } else {
      this.cam = target
      this.camAnim = false
    }

    this.layout()
    if (this.reduced || this.thumb) this.drawStaticFlows()
    else this.L.flows.innerHTML = ''
    if (this.first && !this.reduced && !this.thumb) this.prewarm(3.2)
    this.first = false
    this.applyCam()
    this.kick()
  }

  setPaused(p: boolean) { this.paused = p; this.kick() }
  setSpeed(s: number) { this.speed = s }
  setVisible(v: boolean) { this.visible = v; this.kick() }
  setReduced(r: boolean) {
    if (r === this.reduced) return
    this.reduced = r
    if (r) {
      for (const p of [...this.packets]) this.release(p)
      this.packets = []
      this.drawStaticFlows()
    } else {
      this.L.flows.innerHTML = ''
    }
    this.kick()
  }
  resize(w: number, h: number) {
    if (w < 10 || h < 10) return
    this.size = { w, h }
    const target = this.fitBounds()
    if (this.camAnim) this.camTo = target
    else this.cam = target
    this.applyCam()
    this.kick()
  }
  destroy() {
    this.destroyed = true
    cancelAnimationFrame(this.raf)
    this.hitListeners?.()
    this.svg.innerHTML = ''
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
    e.hitbox.setAttribute('x', f1(g.x0 - pad))
    e.hitbox.setAttribute('y', f1(g.y0 - pad))
    e.hitbox.setAttribute('width', f1(g.x1 - g.x0 + pad * 2))
    e.hitbox.setAttribute('height', f1(g.y1 - g.y0 + pad * 2 + (e.labelH ? e.labelH * this.ts : 0)))
  }

  private styleMark(e: Ent) {
    const m = this.marks[e.id]
    e.g.classList.toggle('sc-marked', !!m)
    if (!m) { e.markEl?.remove(); e.markEl = null; return }
    if (!e.markEl || e.markEl.dataset.mark !== m) {
      e.markEl?.remove()
      const el = mk('g', { class: `sc-mark m-${m}` }, e.over)
      el.dataset.mark = m
      const icon = m === 'right' ? '<path d="M-3.6 0.2 -1 2.8 3.8 -2.4"/>' : m === 'wrong' ? '<path d="M-2.8 -2.8l5.6 5.6M2.8 -2.8l-5.6 5.6"/>' : '<circle r="2.4"/>'
      el.innerHTML = `<circle class="sc-mark-bg" r="8.5"/>${icon}`
      e.markEl = el
    }
    this.placeMark(e)
  }

  private placeMark(e: Ent) {
    if (!e.markEl) return
    const g = e.glyph
    const ty = e.tagH ? g.y0 - 6 - e.tagH * this.ts - 12 * this.ts : g.y0 - 12 * this.ts
    e.markEl.setAttribute('transform', `translate(0 ${f1(ty)}) scale(${this.ts.toFixed(3)})`)
  }

  // ---- entities -------------------------------------------------------------
  private createEnt(id: string, spec: SceneEntity): Ent {
    const floor = floorKinds.has(spec.kind)
    const g = mk('g', { class: 'sc-ent-pos', 'data-ent': id }, floor ? this.L.floor : this.L.ents)
    const hitbox = mk('rect', { class: 'sc-hitbox', fill: 'transparent', rx: 8 }, g)
    const over = mk('g', { class: 'sc-over-pos', 'data-ent': id }, this.L.over)
    const overInner = mk('g', {}, over)
    const e: Ent = {
      id, spec, x: spec.x, y: spec.y, w: spec.w ?? 0, h: spec.h ?? 0, load: spec.load ?? 0, op: 1, sc: 1,
      from: { x: 0, y: 0, w: 0, h: 0, load: 0, op: 1, sc: 1 }, to: { x: 0, y: 0, w: 0, h: 0, load: 0, op: 1, sc: 1 },
      delay: 0, enter: false, g, body: mk('g', {}, g), over, overInner, glyph: glyphFor(spec), meterEl: null, meterLv: '',
      sig: '', osig: '', removing: false, floor, labelH: 0, labelW: 0, tagH: 0, tagW: 0, hitbox, markEl: null,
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
    if (overSig(spec) !== e.osig) this.buildOver(e, anim)
  }

  private buildBody(e: Ent, fade: boolean) {
    const spec = e.floor ? { ...e.spec, w: e.w || e.spec.w, h: e.h || e.spec.h } : e.spec
    e.glyph = glyphFor(spec)
    e.sig = bodySig(e.spec)
    const st = e.spec.state ?? 'ok'
    const nb = mk('g', { class: `sc-ent fam-${familyOf[e.spec.kind]} k-${e.spec.kind} st-${st}` })
    nb.innerHTML = `<g class="sc-shake">${e.glyph.body}</g>`
    const old = e.body
    e.g.appendChild(nb)
    e.body = nb
    e.meterEl = nb.querySelector('[data-meter]')
    e.meterLv = ''
    if (this.hitIds?.has(e.id)) this.placeHitbox(e)
    if (fade && old.parentNode) {
      fadeIn(nb, 420)
      fadeOut(old, 360)
    } else old.remove()
  }

  private buildOver(e: Ent, fade: boolean) {
    const s = e.spec
    e.osig = overSig(s)
    const ng = mk('g', { class: 'sc-over-ent' })
    let html = ''
    // label block under the glyph
    let lh = 0
    let lw = 0
    if (s.kind === 'note') {
      const t1 = s.label ?? ''
      const t2 = s.sub ?? ''
      const w = Math.max(textWidth(t1, 11, 650), textWidth(t2, 10, 500)) + 20
      const h = t2 ? 38 : 24
      html += `<g class="sc-note"><rect x="${f1(-w / 2)}" y="${f1(-h / 2)}" width="${f1(w)}" height="${h}" rx="6"/>` +
        `<text class="sc-label" x="0" y="${t2 ? -2 : 4}" text-anchor="middle">${esc(t1)}</text>` +
        (t2 ? `<text class="sc-sub" x="0" y="12" text-anchor="middle">${esc(t2)}</text>` : '') + '</g>'
      lw = w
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
      lh = y
      if (inner) html += `<g class="sc-lbl" data-lbl="1">${inner}</g>`
    }
    const tags = tagRow(s.tags)
    if (tags.svg) html += `<g class="sc-tags" data-tags="1">${tags.svg}</g>`
    const badge = stateBadge(s.state)
    if (badge && !e.floor) html += `<g class="sc-badge-pos" data-badge="1">${badge}</g>`
    ng.innerHTML = html
    e.labelH = lh
    e.labelW = lw
    e.tagH = tags.h
    e.tagW = tags.w
    const old = e.overInner
    e.over.appendChild(ng)
    e.overInner = ng
    this.placeOver(e)
    if (fade && old.parentNode) {
      fadeIn(ng, 380)
      fadeOut(old, 300)
    } else old.remove()
  }

  /** Position label / tags / badge parts of the overlay relative to the glyph, at text scale ts. */
  private placeOver(e: Ent) {
    const g = e.glyph
    const ts = this.ts
    const lbl = e.overInner.querySelector<SVGGElement>('[data-lbl]')
    if (lbl) lbl.setAttribute('transform', `translate(0 ${f1(g.y1 + 3)}) scale(${ts.toFixed(3)})`)
    const tags = e.overInner.querySelector<SVGGElement>('[data-tags]')
    if (tags) tags.setAttribute('transform', `translate(0 ${f1(g.y0 - 6)}) scale(${ts.toFixed(3)})`)
    const badge = e.overInner.querySelector<SVGGElement>('[data-badge]')
    if (badge) badge.setAttribute('transform', `translate(${f1(g.x1 - 6)} ${f1(g.y0 + 8)}) scale(${ts.toFixed(3)})`)
    const note = e.overInner.querySelector<SVGGElement>('.sc-note')
    if (note) note.setAttribute('transform', `scale(${ts.toFixed(3)})`)
    if (e.markEl) this.placeMark(e)
    if (this.hitIds?.has(e.id)) this.placeHitbox(e)
  }

  private removeEnt(e: Ent) {
    e.g.remove()
    e.over.remove()
    this.ents.delete(e.id)
  }

  // ---- links ----------------------------------------------------------------
  private createLink(id: string, spec: SceneLink): Lnk {
    const g = mk('g', { class: 'sc-link' }, this.L.links)
    const path = mk('path', { class: 'sc-wire' }, g)
    const extra = mk('g', {}, g)
    const l: Lnk = { key: `${id}#${++this.linkSeq}`, id, spec, g, path, extra, poly: poly([[0, 0], [0, 0]]), op: 1, fop: 1, top: 1, delay: 0, removing: false, styleSig: '' }
    this.styleLink(l)
    return l
  }

  private styleLink(l: Lnk) {
    const sig = `${l.spec.style ?? 'solid'}|${l.spec.label ?? ''}|${l.spec.fail ?? 0}`
    if (sig === l.styleSig) return
    l.styleSig = sig
    l.g.setAttribute('class', `sc-link ls-${l.spec.style ?? 'solid'}${l.spec.fail ? ' ls-failing' : ''}`)
    l.extra.innerHTML = ''
    l.path.removeAttribute('stroke-dasharray')
  }

  private killLink(l: Lnk, anim: boolean) {
    l.removing = true
    if (!anim) { l.g.remove(); return }
    l.fop = l.op
    l.top = 0
    l.delay = 0
    this.dyingLinks.push(l)
  }

  private geomLink(l: Lnk) {
    const a = this.ents.get(l.spec.from)
    const b = this.ents.get(l.spec.to)
    if (!a || !b) return
    const route = orthoRoute([a.x, a.y], [b.x, b.y], l.spec.via as Pt[] | undefined)
    const board = trim(route, a.glyph.r * a.sc, b.glyph.r * b.sc)
    const pts = board.map(([x, y]) => iso(x, y))
    l.poly = poly(pts)
    l.path.setAttribute('d', roundedPath(pts, 8))
    const style = l.spec.style ?? 'solid'
    const mid = pointAt(l.poly, 0.5)
    let extra = ''
    if (style === 'cut') {
      const len = l.poly.len
      const gap = Math.min(18, len * 0.3)
      l.path.setAttribute('stroke-dasharray', `${f1(len / 2 - gap / 2)} ${f1(gap)} ${f1(len)}`)
      extra += `<g class="sc-cut" transform="translate(${f1(mid[0])} ${f1(mid[1])})"><circle r="6.5"/><path d="M-2.6 -2.6l5.2 5.2M2.6 -2.6l-5.2 5.2"/></g>`
    } else if (style === 'beat') {
      extra += `<g class="sc-beat" transform="translate(${f1(mid[0])} ${f1(mid[1] - 9)})">${iconAt('heart', -5.5, -5.5, 11, 'sc-beat-ico')}</g>`
    }
    if (l.spec.label) {
      const w = textWidth(l.spec.label, 9.5, 600) + 10
      const ts = this.ts
      extra += `<g class="sc-link-label" transform="translate(${f1(mid[0])} ${f1(mid[1])}) scale(${ts.toFixed(3)})"><rect x="${f1(-w / 2)}" y="-8" width="${f1(w)}" height="15" rx="7.5"/><text x="0" y="3.3" text-anchor="middle">${esc(l.spec.label)}</text></g>`
    }
    if (extra !== l.extra.dataset.html) {
      l.extra.innerHTML = extra
      l.extra.dataset.html = extra
    }
  }

  // ---- layout per frame -------------------------------------------------------
  private layout() {
    for (const e of this.ents.values()) this.placeEnt(e)
    for (const l of this.links.values()) { this.geomLink(l); l.g.style.opacity = String(l.op) }
    for (const l of this.dyingLinks) { this.geomLink(l); l.g.style.opacity = String(l.op) }
    this.sortDepth()
  }

  private placeEnt(e: Ent) {
    const [sx, sy] = iso(e.x, e.y)
    const lift = e.enter ? (1 - e.sc) * 18 : 0
    const t = `translate(${f1(sx)} ${f1(sy - lift)})` + (Math.abs(e.sc - 1) > 0.001 ? ` scale(${e.sc.toFixed(3)})` : '')
    e.g.setAttribute('transform', t)
    e.over.setAttribute('transform', `translate(${f1(sx)} ${f1(sy - lift)})`)
    const op = String(Math.round(e.op * 1000) / 1000)
    e.g.style.opacity = op
    e.over.style.opacity = op
    if (e.meterEl && e.glyph.meter) {
      e.meterEl.setAttribute('width', (e.glyph.meter * clamp01(e.load)).toFixed(3))
      const lv = e.load >= 0.85 ? 'hot' : e.load >= 0.6 ? 'warn' : 'ok'
      if (lv !== e.meterLv) { e.meterLv = lv; e.meterEl.setAttribute('class', `mf lv-${lv}`) }
    }
  }

  private sortDepth() {
    const list = [...this.ents.values()].filter((e) => !e.floor).sort((a, b) => depthOf(a.x, a.y) - depthOf(b.x, b.y))
    const kids = this.L.ents.children
    if (list.some((e, i) => kids[i] !== e.g)) for (const e of list) this.L.ents.appendChild(e.g)
    const okids = this.L.over.children
    const all = [...this.ents.values()].sort((a, b) => depthOf(a.x, a.y) - depthOf(b.x, b.y))
    if (all.some((e, i) => okids[i] !== e.over)) for (const e of all) this.L.over.appendChild(e.over)
  }

  // ---- camera ---------------------------------------------------------------
  private fitBounds() {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
    const ts = this.ts
    for (const e of this.ents.values()) {
      if (e.removing) continue
      const [sx, sy] = iso(e.to.x, e.to.y)
      const g = e.floor ? glyphFor({ ...e.spec }) : e.glyph
      const half = Math.max((g.x1 - g.x0) / 2, (e.labelW * ts) / 2, (e.tagW * ts) / 2)
      const cx = sx + (g.x0 + g.x1) / 2
      x0 = Math.min(x0, cx - half - 4)
      x1 = Math.max(x1, cx + half + 4)
      y0 = Math.min(y0, sy + g.y0 - (e.tagH ? e.tagH * ts + 10 : 4))
      y1 = Math.max(y1, sy + g.y1 + (e.labelH ? e.labelH * ts + 6 : 4))
      if (e.spec.kind === 'note') { y0 = Math.min(y0, sy - 26 * ts); y1 = Math.max(y1, sy + 26 * ts) }
    }
    // wires routed through waypoints can reach past the entities
    for (const l of this.links.values()) {
      if (!l.spec.via?.length) continue
      const a = this.ents.get(l.spec.from)
      const b = this.ents.get(l.spec.to)
      if (!a || !b) continue
      for (const [bx, by] of orthoRoute([a.to.x, a.to.y], [b.to.x, b.to.y], l.spec.via as Pt[])) {
        const [px, py] = iso(bx, by)
        x0 = Math.min(x0, px - 8); x1 = Math.max(x1, px + 8)
        y0 = Math.min(y0, py - 8); y1 = Math.max(y1, py + 8)
      }
    }
    if (!isFinite(x0)) { x0 = -200; x1 = 200; y0 = -120; y1 = 120 }
    const pad = this.thumb ? 10 : 26
    x0 -= pad; x1 += pad; y0 -= pad; y1 += pad
    let w = Math.max(x1 - x0, this.thumb ? 120 : 340)
    let h = Math.max(y1 - y0, this.thumb ? 70 : 200)
    const cx = (x0 + x1) / 2
    const cy = (y0 + y1) / 2
    const ar = this.size.w / this.size.h
    if (w / h < ar) w = h * ar
    else h = w / ar
    return { x: cx - w / 2, y: cy - h / 2, w, h }
  }

  private applyCam() {
    const c = this.cam
    this.svg.setAttribute('viewBox', `${f1(c.x)} ${f1(c.y)} ${f1(c.w)} ${f1(c.h)}`)
    if (this.gradEl) {
      this.gradEl.setAttribute('cx', f1(c.x + c.w / 2))
      this.gradEl.setAttribute('cy', f1(c.y + c.h / 2))
      this.gradEl.setAttribute('r', f1(Math.max(c.w, c.h) * 0.62))
    }
    // keep text readable when the stage is small: scale labels up (not the drawing)
    const pxPerUnit = this.size.w / c.w
    const ts = Math.max(1, Math.min(1.6, 0.9 / pxPerUnit))
    if (Math.abs(ts - this.ts) > 0.01) {
      this.ts = ts
      for (const e of this.ents.values()) this.placeOver(e)
      for (const l of this.links.values()) if (l.spec.label) { l.extra.dataset.html = ''; this.geomLink(l) }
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
  private drawStaticFlows() {
    const layer = this.L.flows
    layer.innerHTML = ''
    if (this.thumb) return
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
    layer.innerHTML = html
  }

  // ---- packets ----------------------------------------------------------------
  private acquire(look: PacketKind | 'back'): SVGGElement {
    const free = this.pool.get(look)
    const el = free?.pop()
    if (el) { el.style.display = ''; el.style.opacity = '0'; return el }
    const g = mk('g', { class: `pk pk-${look === 'back' ? 'res' : look}` }, this.L.packets)
    g.innerHTML = packetSvg[look]
    g.style.opacity = '0'
    return g
  }
  private release(p: Pkt) {
    p.el.style.display = 'none'
    const arr = this.pool.get(p.look) ?? []
    arr.push(p.el)
    this.pool.set(p.look, arr)
  }
  private setLook(p: Pkt, look: PacketKind) {
    if (p.look === look) return
    const prevOp = p.el.style.opacity
    this.release(p)
    p.look = look
    p.el = this.acquire(look)
    p.el.style.opacity = prevOp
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
        const cur = (f.wrr[i] ??= hop.map(() => 0))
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
      el: this.acquire(kind), look: kind, kind, links, dirs, seg: 0, t: 0, back: false, resBack: !!s.back, bounce: !!s.bounce,
      speed: (s.speed ?? 1) * (packetSpeed[kind] ?? 1), dwell: 0, dying: 0, age: 0, x: 0, y: 0,
    }
    this.packets.push(p)
  }

  private stepPackets(dt: number, render: boolean) {
    for (const f of this.flows) {
      f.acc += dt * Math.min(12, Math.max(0, f.spec.rate))
      let guard = 0
      while (f.acc >= 1 && guard++ < 6) { f.acc -= 1; this.spawn(f) }
      if (f.acc > 1) f.acc = 1
    }
    const keep: Pkt[] = []
    for (const p of this.packets) {
      p.age += dt
      if (p.dying > 0) {
        p.dying -= dt
        if (p.dying <= 0) { this.release(p); continue }
        if (render) p.el.style.opacity = String(Math.max(0, Math.min(1, p.dying / 0.25)))
        keep.push(p)
        continue
      }
      if (p.dwell > 0) { p.dwell -= dt; keep.push(p); continue }
      const l = p.links[p.seg]
      if (!l || l.removing) { p.dying = 0.25; keep.push(p); continue }
      const dir = p.back ? -p.dirs[p.seg] : p.dirs[p.seg]
      const prevT = p.t
      p.t += (BASE_SPEED * p.speed * dt) / Math.max(24, l.poly.len)
      // a cut link: the packet is lost in the gap
      if ((l.spec.style ?? 'solid') === 'cut' && prevT < 0.5 && p.t >= 0.5) {
        const [x, y] = pointAt(l.poly, 0.5)
        if (render) this.burst(x, y, 'fail')
        this.release(p)
        continue
      }
      if (p.t >= 1) {
        p.t = 1
        const [ex, ey] = pointAt(l.poly, dir > 0 ? 1 : 0)
        p.x = ex; p.y = ey
        if (!p.back) {
          if (l.spec.fail && Math.random() < l.spec.fail) { if (render) this.burst(ex, ey, 'fail'); this.release(p); continue }
          if (p.seg < p.links.length - 1) { p.seg++; p.t = 0; p.dwell = 0.05 }
          else if (p.kind === 'fail' || p.kind === 'poison') { if (render) this.burst(ex, ey, 'fail'); this.release(p); continue }
          else if (p.resBack) { p.back = true; p.t = 0; p.dwell = 0.14; if (p.kind !== 'mine') this.setLook(p, 'res') }
          else if (p.bounce) { p.back = true; p.t = 0; p.dwell = 0.1 }
          else { p.dying = 0.18 }
        } else {
          if (p.seg > 0) { p.seg--; p.t = 0; p.dwell = 0.05 }
          else p.dying = 0.18
        }
        if (render) this.placePkt(p)
        keep.push(p)
        continue
      }
      const [x, y] = pointAt(l.poly, dir > 0 ? p.t : 1 - p.t)
      p.x = x; p.y = y
      if (render) this.placePkt(p)
      keep.push(p)
    }
    this.packets = keep
  }

  private placePkt(p: Pkt) {
    p.el.setAttribute('transform', `translate(${f1(p.x)} ${f1(p.y)}) scale(1.2)`)
    const op = p.dying > 0 ? Math.max(0, p.dying / 0.25) : Math.min(1, p.age / 0.15)
    const s = op >= 1 ? '1' : op.toFixed(2)
    if (p.el.style.opacity !== s) p.el.style.opacity = s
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
    const keep: Burst[] = []
    for (const b of this.bursts) {
      b.life += dt / 0.5
      if (b.life >= 1) { b.el.style.display = 'none'; this.burstPool.push(b.el); continue }
      const k = easeOut(b.life)
      b.el.setAttribute('transform', `translate(${f1(b.x)} ${f1(b.y)}) scale(${(0.5 + k * 1.1).toFixed(3)})`)
      b.el.style.opacity = (1 - b.life).toFixed(2)
      keep.push(b)
    }
    this.bursts = keep
  }

  // ---- loop -----------------------------------------------------------------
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
    const dt = Math.min(0.05, Math.max(0, (now - this.last) / 1000))
    this.last = now
    if (this.tweening || this.dyingLinks.length) this.stepTween(now)
    if (this.camAnim) {
      const k = easeInOut(clamp01((now - this.camStart) / CAM_MS))
      const a = this.camFrom, b = this.camTo
      this.cam = { x: lerp(a.x, b.x, k), y: lerp(a.y, b.y, k), w: lerp(a.w, b.w, k), h: lerp(a.h, b.h, k) }
      if (k >= 1) this.camAnim = false
      this.applyCam()
    }
    if (!this.reduced && !this.thumb && !this.paused) this.stepPackets(dt * this.speed, true)
    if (this.bursts.length) this.stepBursts(dt)
    if (this.visible && this.needsLoop()) this.raf = requestAnimationFrame(this.tick)
  }

  private stepTween(now: number) {
    const el = now - this.tweenStart
    let moving = false
    for (const e of [...this.ents.values()]) {
      const raw = clamp01((el - e.delay) / MOVE_MS)
      const k = easeInOut(raw)
      const ko = e.enter ? easeOut(raw) : k
      e.x = lerp(e.from.x, e.to.x, k)
      e.y = lerp(e.from.y, e.to.y, k)
      const pw = e.w, ph = e.h
      e.w = lerp(e.from.w, e.to.w, k)
      e.h = lerp(e.from.h, e.to.h, k)
      e.load = lerp(e.from.load, e.to.load, easeOut(raw))
      e.op = lerp(e.from.op, e.to.op, ko)
      e.sc = lerp(e.from.sc, e.to.sc, e.enter ? easeOutBack(raw) : k)
      if (e.floor && (Math.abs(pw - e.w) > 0.001 || Math.abs(ph - e.h) > 0.001)) this.rebuildFloor(e)
      if (raw >= 1 && e.removing) { this.removeEnt(e); continue }
      if (raw >= 1) e.enter = false
      this.placeEnt(e)
      if (raw < 1) moving = true
    }
    for (const l of this.links.values()) {
      const k = easeOut(clamp01((el - l.delay) / (MOVE_MS * 0.6)))
      l.op = lerp(l.fop, l.top, k)
      this.geomLink(l)
      l.g.style.opacity = String(Math.round(l.op * 1000) / 1000)
    }
    const keepDying: Lnk[] = []
    for (const l of this.dyingLinks) {
      const k = clamp01(el / (MOVE_MS * 0.5))
      l.op = lerp(l.fop, 0, k)
      if (k >= 1) { l.g.remove(); continue }
      l.g.style.opacity = String(l.op)
      keepDying.push(l)
    }
    this.dyingLinks = keepDying
    this.sortDepth()
    if (!moving && el >= this.tweenDur) {
      this.tweening = false
      if (this.reduced) this.drawStaticFlows()
    }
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
  return [s.kind, s.state ?? 'ok', s.count ?? '', s.capacity ?? '', s.w ?? '', s.h ?? '', s.load === undefined ? 'n' : 'm', s.kind === 'region' || s.kind === 'zone' ? `${s.label}|${s.sub}` : ''].join('|')
}
function overSig(s: SceneEntity): string {
  return JSON.stringify([s.label, s.sub, s.go, s.tags, s.state])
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

function fadeIn(el: Element, ms: number) {
  el.animate?.([{ opacity: 0 }, { opacity: 1 }], { duration: ms, easing: 'ease-out' })
}
function fadeOut(el: Element, ms: number) {
  const a = el.animate?.([{ opacity: 1 }, { opacity: 0 }], { duration: ms, easing: 'ease-in', fill: 'forwards' })
  if (a) a.onfinish = () => el.remove()
  else el.remove()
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

