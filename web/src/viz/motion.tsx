/**
 * Shared motion primitives for visualizations (docs/DESIGN.md → Motion).
 *
 * Rules every primitive here follows:
 * - Animate only to show change: a value counting to its new number, a node gliding to its
 *   new place, a packet travelling a wire. Nothing loops for decoration.
 * - Reduced motion (OS setting or the in-app `.reduce-motion` class) → the final state at once.
 *   Continuous flows (PacketLayer) stop; the static diagram still says everything.
 * - No React re-render per frame: tweens write DOM attributes / text from one rAF callback.
 * - Off-screen or hidden-tab visuals pause (useActive).
 */
import {
  createElement,
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type Ref,
  type RefObject,
  type SVGProps,
} from 'react'
import { useReducedMotion } from './kit.tsx'

export { useReducedMotion }

// ---------------------------------------------------------------- easing

export type Easing = (t: number) => number
export const ease = {
  linear: (t: number) => t,
  inOutCubic: (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  outCubic: (t: number) => 1 - Math.pow(1 - t, 3),
  inOutQuad: (t: number) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2),
  /** Slight overshoot, for things that appear. */
  outBack: (t: number) => {
    const c1 = 1.4, c3 = c1 + 1
    return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2)
  },
} satisfies Record<string, Easing>

/** Standard durations (ms). Keep motion short: it explains a change, it is not the change. */
export const DUR = { fast: 180, base: 380, slow: 650 } as const

const lerp = (a: number, b: number, k: number) => a + (b - a) * k

/** Non-hook reduced-motion check, for code outside React. */
export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined') return true
  return !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || document.documentElement.classList.contains('reduce-motion')
}

// ---------------------------------------------------------------- shared frame loop

type FrameFn = (now: number) => boolean | void // return false to unsubscribe
const subs = new Set<FrameFn>()
let rafId = 0
function loop(now: number) {
  rafId = 0
  for (const fn of [...subs]) {
    let more: boolean | void
    try {
      more = fn(now)
    } catch (err) {
      // One broken callback must not stop every other animation on the page: drop it, report it.
      more = false
      queueMicrotask(() => { throw err })
    }
    if (more === false) subs.delete(fn)
  }
  if (subs.size && !rafId) rafId = requestAnimationFrame(loop)
}
/** Run `fn` every frame (one shared rAF for the whole app) until it returns false or you call the returned stop(). */
export function onFrame(fn: FrameFn): () => void {
  subs.add(fn)
  if (!rafId) rafId = requestAnimationFrame(loop)
  return () => { subs.delete(fn) }
}

/** Tween a number from `from` to `to`, calling `apply` each frame. Returns cancel(). */
export function tween(from: number, to: number, apply: (v: number, k: number) => void, opts: { duration?: number; easing?: Easing; onDone?: () => void } = {}): () => void {
  const dur = opts.duration ?? DUR.base
  const e = opts.easing ?? ease.inOutCubic
  if (dur <= 0 || from === to || prefersReducedMotion()) {
    apply(to, 1)
    opts.onDone?.()
    return () => {}
  }
  const t0 = performance.now()
  return onFrame((now) => {
    // The first frame's timestamp can precede t0: clamp so nothing starts below 0.
    const k = Math.max(0, Math.min(1, (now - t0) / dur))
    apply(lerp(from, to, e(k)), k)
    if (k >= 1) { opts.onDone?.(); return false }
  })
}

// ---------------------------------------------------------------- visibility

/** True while the tab is visible. */
export function usePageVisible(): boolean {
  const [v, setV] = useState(() => typeof document === 'undefined' || document.visibilityState !== 'hidden')
  useEffect(() => {
    const on = () => setV(document.visibilityState !== 'hidden')
    document.addEventListener('visibilitychange', on)
    return () => document.removeEventListener('visibilitychange', on)
  }, [])
  return v
}

/** True while the element is (nearly) on screen. Defaults to true until measured. */
export function useInView(ref: RefObject<Element | null>, margin = '120px'): boolean {
  const [v, setV] = useState(true)
  useEffect(() => {
    let el = ref.current
    if (!el || typeof IntersectionObserver === 'undefined') return
    // An empty SVG group has no box to intersect: watch its <svg> instead.
    if (el instanceof SVGElement && !(el instanceof SVGSVGElement) && el.ownerSVGElement) el = el.ownerSVGElement
    const io = new IntersectionObserver((es) => setV(es.some((e) => e.isIntersecting)), { rootMargin: margin })
    io.observe(el)
    return () => io.disconnect()
  }, [ref, margin])
  return v
}

/** Should continuous motion run here? On screen, tab visible and motion not reduced. */
export function useActive(ref: RefObject<Element | null>): boolean {
  const inView = useInView(ref)
  const visible = usePageVisible()
  const reduced = useReducedMotion()
  return inView && visible && !reduced
}

// ---------------------------------------------------------------- numbers

/**
 * Animated number as React state (re-renders while the tween runs — fine for a handful of
 * values; prefer <AnimatedNumber> for text).
 */
export function useAnimatedNumber(target: number, duration: number = DUR.base): number {
  const reduced = useReducedMotion()
  const [v, setV] = useState(target)
  const cur = useRef(target)
  useEffect(() => {
    if (reduced || !Number.isFinite(target) || !Number.isFinite(cur.current)) { cur.current = target; setV(target); return }
    return tween(cur.current, target, (x) => { cur.current = x; setV(x) }, { duration, easing: ease.outCubic })
  }, [target, duration, reduced])
  return v
}

/** Alias kept short for call sites that tween positions etc. */
export const useTween = useAnimatedNumber

const defaultFormat = (n: number) => String(Math.round(n))

/**
 * A number that counts to its new value (writes textContent directly; no re-render per frame).
 * Screen readers get the final value (aria-label is set to it).
 */
export function AnimatedNumber({
  value, format = defaultFormat, duration = DUR.base, className, svg,
}: { value: number; format?: (n: number) => string; duration?: number; className?: string; svg?: boolean }) {
  const ref = useRef<HTMLSpanElement & SVGTSpanElement>(null)
  const cur = useRef(value)
  const fmt = useRef(format)
  fmt.current = format
  const reduced = useReducedMotion()
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    if (reduced || !Number.isFinite(value) || !Number.isFinite(cur.current)) {
      cur.current = value
      el.textContent = fmt.current(value)
      return
    }
    el.textContent = fmt.current(cur.current)
    return tween(cur.current, value, (x) => { cur.current = x; el.textContent = fmt.current(x) }, { duration, easing: ease.outCubic })
  }, [value, duration, reduced])
  const text = format(value)
  return svg
    ? <tspan ref={ref} className={className}>{text}</tspan>
    : <span ref={ref} className={className} style={{ fontVariantNumeric: 'tabular-nums' }}>{text}</span>
}

// ---------------------------------------------------------------- SVG attribute tweens

const ANIMATABLE = ['x', 'y', 'width', 'height', 'cx', 'cy', 'r', 'rx', 'x1', 'y1', 'x2', 'y2', 'opacity', 'fillOpacity', 'strokeOpacity'] as const
type AnimKey = (typeof ANIMATABLE)[number]
const ATTR: Record<AnimKey, string> = {
  x: 'x', y: 'y', width: 'width', height: 'height', cx: 'cx', cy: 'cy', r: 'r', rx: 'rx',
  x1: 'x1', y1: 'y1', x2: 'x2', y2: 'y2', opacity: 'opacity', fillOpacity: 'fill-opacity', strokeOpacity: 'stroke-opacity',
}

type MotionProps<T extends keyof SVGElementTagNameMap> = Omit<SVGProps<SVGElementTagNameMap[T]>, 'ref'> & {
  /** Tween duration in ms. */
  duration?: number
  easing?: Easing
}

/**
 * Drop-in SVG element whose numeric geometry (x, y, width, height, cx, cy, r, x1..y2,
 * opacity…) glides when props change. `<MotionSvg as="rect" x={..} width={..} />`
 */
export function MotionSvg<T extends 'rect' | 'circle' | 'line' | 'ellipse' | 'text'>({ as, duration = DUR.base, easing = ease.inOutCubic, ...rest }: MotionProps<T> & { as: T }) {
  const ref = useRef<SVGElement>(null)
  const vals: Partial<Record<AnimKey, number>> = {}
  for (const k of ANIMATABLE) {
    const v = (rest as Record<string, unknown>)[k]
    if (typeof v === 'number') vals[k] = v
    else if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) vals[k] = Number(v)
  }
  useGlideAttrs(ref, vals, duration, easing)
  return createElement(as, { ...rest, ref })
}

/**
 * Glide numeric attributes of an element to new values. React renders the target values;
 * this effect immediately rewrites them to where the element *was* and eases to the target.
 */
function useGlideAttrs(ref: RefObject<Element | null>, values: Partial<Record<AnimKey, number>>, duration: number, easing: Easing) {
  const reduced = useReducedMotion()
  const cur = useRef<Partial<Record<AnimKey, number>>>({})
  const key = ANIMATABLE.map((k) => values[k] ?? '').join('|')
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const from: Partial<Record<AnimKey, number>> = {}
    const to: Partial<Record<AnimKey, number>> = {}
    let moving = false
    for (const k of ANIMATABLE) {
      const t = values[k]
      if (t == null) continue
      const f = cur.current[k]
      to[k] = t
      from[k] = f ?? t
      if (f != null && Math.abs(f - t) > 1e-6) moving = true
    }
    if (!moving || reduced) {
      // Also write the targets: a tween cancelled half-way (e.g. reduced motion switched on)
      // would otherwise leave the DOM mid-flight, since React won't rewrite unchanged props.
      for (const k of Object.keys(to) as AnimKey[]) el.setAttribute(ATTR[k], String(to[k]))
      Object.assign(cur.current, to)
      return
    }
    const ks = Object.keys(to) as AnimKey[]
    const apply = (k01: number) => {
      for (const k of ks) {
        const v = lerp(from[k]!, to[k]!, k01)
        cur.current[k] = v
        el.setAttribute(ATTR[k], String(v))
      }
    }
    apply(0)
    return tween(0, 1, (k) => apply(k), { duration, easing })
  }, [key, reduced]) // eslint-disable-line react-hooks/exhaustive-deps
}

export interface GlideProps extends Omit<SVGProps<SVGGElement>, 'ref' | 'transform' | 'x' | 'y' | 'scale'> {
  x: number
  y: number
  /** Uniform scale (default 1). */
  scale?: number
  /** Extra transform appended after translate/scale. */
  extra?: string
  duration?: number
  easing?: Easing
  /** Scale + fade in from this scale on first mount (e.g. 0.6). */
  enterFrom?: number
  children?: ReactNode
}

/**
 * An SVG <g> that glides to its new (x, y, scale) when they change, and can pop in on mount.
 * Position is written to the transform attribute from the shared frame loop.
 */
export const Glide = forwardRef(function Glide(
  { x, y, scale = 1, extra = '', duration = DUR.base, easing = ease.inOutCubic, enterFrom, children, ...rest }: GlideProps,
  outer: Ref<SVGGElement>,
) {
  const ref = useRef<SVGGElement>(null)
  useImperativeHandle(outer, () => ref.current as SVGGElement)
  const reduced = useReducedMotion()
  const cur = useRef<{ x: number; y: number; s: number } | null>(null)
  // Still fading in? Survives an interrupted first effect (StrictMode runs it twice).
  const entering = useRef(enterFrom != null)
  const tf = (a: number, b: number, s: number) => `translate(${a},${b})${s !== 1 ? ` scale(${s})` : ''}${extra ? ' ' + extra : ''}`
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const from = cur.current ?? { x, y, s: enterFrom ?? scale }
    const to = { x, y, s: scale }
    const fade = entering.current
    const done = () => { entering.current = false; el.style.opacity = '' }
    if (reduced || (from.x === to.x && from.y === to.y && from.s === to.s)) {
      cur.current = to
      el.setAttribute('transform', tf(x, y, scale))
      done()
      return
    }
    const apply = (v: number, raw: number) => {
      const c = { x: lerp(from.x, to.x, v), y: lerp(from.y, to.y, v), s: lerp(from.s, to.s, v) }
      cur.current = c
      el.setAttribute('transform', tf(c.x, c.y, c.s))
      if (fade) el.style.opacity = String(Math.max(0, Math.min(1, raw * 1.6)))
    }
    apply(0, 0)
    return tween(0, 1, apply, { duration: fade ? Math.max(duration, DUR.base) : duration, easing: fade ? ease.outBack : easing, onDone: done })
  }, [x, y, scale, extra, reduced]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <g ref={ref} transform={tf(x, y, scale)} {...rest}>
      {children}
    </g>
  )
})

// ---------------------------------------------------------------- camera

export interface ViewBox { x: number; y: number; w: number; h: number }

/**
 * Ease an <svg>'s viewBox to a new rectangle (a "camera" that refits as the scene grows).
 * Render the svg with the target viewBox as usual and pass its ref here.
 */
export function useCameraViewBox(svgRef: RefObject<SVGSVGElement | null>, view: ViewBox, duration: number = DUR.slow) {
  const reduced = useReducedMotion()
  const cur = useRef<ViewBox | null>(null)
  useLayoutEffect(() => {
    const el = svgRef.current
    if (!el) return
    const from = cur.current
    if (!from || reduced) {
      cur.current = view
      el.setAttribute('viewBox', `${view.x} ${view.y} ${view.w} ${view.h}`)
      return
    }
    if (from.x === view.x && from.y === view.y && from.w === view.w && from.h === view.h) return
    const apply = (k: number) => {
      const c = { x: lerp(from.x, view.x, k), y: lerp(from.y, view.y, k), w: lerp(from.w, view.w, k), h: lerp(from.h, view.h, k) }
      cur.current = c
      el.setAttribute('viewBox', `${c.x} ${c.y} ${c.w} ${c.h}`)
    }
    apply(0)
    return tween(0, 1, apply, { duration, easing: ease.inOutCubic })
  }, [view.x, view.y, view.w, view.h, reduced]) // eslint-disable-line react-hooks/exhaustive-deps
}

// ---------------------------------------------------------------- HTML helpers

/**
 * Restart a short CSS "changed" animation on an element whenever `dep` changes
 * (class `motion-step-in`, `motion-pulse`, … from index.css). CSS animations already
 * collapse to instant under reduced motion via the global rule.
 */
export function useReplayClass<T extends HTMLElement | SVGElement>(dep: unknown, className = 'motion-step-in'): RefObject<T | null> {
  const ref = useRef<T>(null)
  const first = useRef(true)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    if (first.current) { first.current = false; return }
    el.classList.remove(className)
    void (el as HTMLElement).getBoundingClientRect() // reflow so the animation restarts
    el.classList.add(className)
  }, [dep, className])
  return ref
}

/** A div that replays a fade/slide-in whenever `stepKey` changes (no remount, state kept). */
export function StepTransition({ stepKey, children, className, direction }: { stepKey: unknown; children: ReactNode; className?: string; direction?: 'fwd' | 'back' }) {
  const ref = useReplayClass<HTMLDivElement>(stepKey, direction === 'back' ? 'motion-step-back' : 'motion-step-in')
  return <div ref={ref} className={className}>{children}</div>
}

/** Thin progress bar (role=progressbar) whose fill glides via a CSS transition. */
export function ProgressBar({ value, max, label, className }: { value: number; max: number; label?: string; className?: string }) {
  const pct = max > 0 ? Math.max(0, Math.min(1, value / max)) * 100 : 0
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={value}
      className={'motion-progress h-1 overflow-hidden rounded-full bg-surface-2 ' + (className ?? '')}
    >
      <div className="motion-progress-fill h-full rounded-full bg-accent" style={{ width: pct + '%' }} />
    </div>
  )
}

// ---------------------------------------------------------------- packets

export interface PacketRoute {
  id: string
  /** Polyline points in SVG user units… */
  points?: { x: number; y: number }[]
  /** …or an SVG path `d` (sampled with getPointAtLength). */
  d?: string
  /** Packets per second (0 = none). */
  rate: number
  /** Travel time for one packet, ms. Default from length (~ 220 units/s, clamped). */
  duration?: number
  /** Colour (CSS value). Default var(--e-req). */
  color?: string
  /** 'req' filled dot · 'res' hollow dot travelling backwards · 'msg' small square (async). */
  kind?: 'req' | 'res' | 'msg'
  /** When a request arrives, send a response back along the same route. */
  roundTrip?: boolean
  /** Fraction (0..1) of packets that fail at the destination: they burst instead of arriving. */
  failRate?: number
  /** Packet radius (default 4). */
  size?: number
  /** Phase offset 0..1 so routes don't all fire in lockstep. */
  phase?: number
}

export interface PacketLayerHandle {
  /** Send one packet now along a route (by id) or ad-hoc points. */
  send: (route: string | Omit<PacketRoute, 'id' | 'rate'>, opts?: { kind?: PacketRoute['kind']; color?: string; fail?: boolean; onArrive?: () => void }) => void
  /** A short failure burst (expanding ring) at a point. */
  burst: (x: number, y: number, color?: string) => void
}

interface Sampler { len: number; at: (dist: number) => { x: number; y: number } }

function polySampler(pts: { x: number; y: number }[]): Sampler {
  const seg: number[] = []
  let len = 0
  for (let i = 1; i < pts.length; i++) {
    const l = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y)
    seg.push(l)
    len += l
  }
  return {
    len,
    at(dist) {
      if (pts.length < 2) return pts[0] ?? { x: 0, y: 0 }
      let d = Math.max(0, Math.min(len, dist))
      for (let i = 0; i < seg.length; i++) {
        if (d <= seg[i] || i === seg.length - 1) {
          const k = seg[i] ? d / seg[i] : 0
          return { x: lerp(pts[i].x, pts[i + 1].x, k), y: lerp(pts[i].y, pts[i + 1].y, k) }
        }
        d -= seg[i]
      }
      return pts[pts.length - 1]
    },
  }
}

const NS = 'http://www.w3.org/2000/svg'
let measurer: SVGPathElement | null = null
function pathSampler(d: string): Sampler {
  if (!measurer) {
    const svg = document.createElementNS(NS, 'svg')
    svg.setAttribute('width', '0')
    svg.setAttribute('height', '0')
    svg.style.position = 'absolute'
    svg.style.visibility = 'hidden'
    svg.setAttribute('aria-hidden', 'true')
    measurer = document.createElementNS(NS, 'path')
    svg.appendChild(measurer)
    document.body.appendChild(svg)
  }
  measurer.setAttribute('d', d)
  const len = measurer.getTotalLength()
  // Pre-sample so the per-frame cost is a lookup, not a DOM call.
  const n = Math.max(2, Math.ceil(len / 6))
  const pts: { x: number; y: number }[] = []
  for (let i = 0; i <= n; i++) {
    const p = measurer.getPointAtLength((len * i) / n)
    pts.push({ x: p.x, y: p.y })
  }
  return polySampler(pts)
}

interface Live {
  el: SVGElement
  s: Sampler
  t0: number
  dur: number
  reverse: boolean
  fail: boolean
  color: string
  route?: PacketRoute
  onArrive?: () => void
  kind: 'req' | 'res' | 'msg' | 'burst'
  x?: number
  y?: number
}

function makeMarker(kind: Live['kind'], color: string, size: number): SVGElement {
  if (kind === 'msg') {
    const r = document.createElementNS(NS, 'rect')
    r.setAttribute('width', String(size * 2))
    r.setAttribute('height', String(size * 1.5))
    r.setAttribute('x', String(-size))
    r.setAttribute('y', String(-size * 0.75))
    r.setAttribute('rx', '1.5')
    r.setAttribute('fill', color)
    r.setAttribute('stroke', 'var(--surface)')
    r.setAttribute('stroke-width', '1')
    return r
  }
  const c = document.createElementNS(NS, 'circle')
  c.setAttribute('r', String(kind === 'burst' ? size : size))
  if (kind === 'res') {
    c.setAttribute('fill', 'var(--surface)')
    c.setAttribute('stroke', color)
    c.setAttribute('stroke-width', '2')
  } else if (kind === 'burst') {
    c.setAttribute('fill', 'none')
    c.setAttribute('stroke', color)
    c.setAttribute('stroke-width', '2.5')
  } else {
    c.setAttribute('fill', color)
    c.setAttribute('stroke', 'var(--surface)')
    c.setAttribute('stroke-width', '1.2')
  }
  return c
}

/** Deterministic 0..1 sequence so "failRate" patterns are stable between runs. */
function seq(i: number) {
  const x = Math.sin(i * 12.9898 + 78.233) * 43758.5453
  return x - Math.floor(x)
}

/**
 * Continuous packets along SVG routes, driven by one requestAnimationFrame loop that moves
 * DOM nodes directly (React renders only the empty <g>). Place it inside an <svg>.
 * Pauses when `paused`, off-screen, tab hidden, or motion is reduced (then renders nothing).
 * Decorative: aria-hidden; the diagram/text must carry the meaning.
 */
export const PacketLayer = forwardRef(function PacketLayer(
  { routes, paused = false, speed = 1, maxLive = 80 }: { routes: PacketRoute[]; paused?: boolean; speed?: number; maxLive?: number },
  outer: Ref<PacketLayerHandle>,
) {
  const g = useRef<SVGGElement>(null)
  const active = useActive(g as RefObject<Element | null>)
  const live = useRef<Live[]>([])
  const samplers = useRef(new Map<string, { key: string; s: Sampler }>())
  const routesRef = useRef(routes)
  routesRef.current = routes
  const speedRef = useRef(speed)
  speedRef.current = speed
  const lastSpawn = useRef(new Map<string, number>())
  const counter = useRef(0)
  const running = !paused && active
  const runningRef = useRef(running)
  runningRef.current = running
  // The frame callback, while subscribed. It unsubscribes itself when nothing is moving and no
  // route emits, and kick() resubscribes (send/burst/new routes), so an idle layer costs nothing.
  const stopLoop = useRef<(() => void) | null>(null)
  const frameRef = useRef<FrameFn>(() => false)
  /** Timestamp of the previous frame while the loop runs (0 = loop not running). */
  const lastFrame = useRef(0)
  const kick = useCallback(() => {
    if (!runningRef.current || stopLoop.current) return
    stopLoop.current = onFrame((now) => {
      const more = frameRef.current(now)
      if (more === false) { stopLoop.current = null; lastFrame.current = 0 }
      return more
    })
  }, [])

  const sampler = useCallback((r: Omit<PacketRoute, 'id' | 'rate'> & { id?: string }): Sampler | null => {
    const key = r.d ?? (r.points ? r.points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ') : '')
    if (!key) return null
    if (r.id) {
      const hit = samplers.current.get(r.id)
      if (hit && hit.key === key) return hit.s
    }
    const s = r.d ? pathSampler(r.d) : polySampler(r.points!)
    if (r.id) samplers.current.set(r.id, { key, s })
    return s
  }, [])

  const spawn = useCallback((s: Sampler, o: { kind: Live['kind']; color: string; size: number; dur?: number; reverse?: boolean; fail?: boolean; route?: PacketRoute; onArrive?: () => void }, now: number) => {
    const host = g.current
    if (!host || live.current.length >= maxLive) return
    const el = makeMarker(o.kind, o.color, o.size)
    const p = s.at(o.reverse ? s.len : 0)
    el.setAttribute('transform', `translate(${p.x},${p.y})`)
    host.appendChild(el)
    const dur = (o.dur ?? Math.max(500, Math.min(2200, (s.len / 220) * 1000))) / speedRef.current
    live.current.push({ el, s, t0: now, dur, reverse: !!o.reverse, fail: !!o.fail, color: o.color, route: o.route, onArrive: o.onArrive, kind: o.kind })
  }, [maxLive])

  const burstAt = useCallback((x: number, y: number, color: string, now: number) => {
    const host = g.current
    if (!host) return
    const el = makeMarker('burst', color, 4)
    el.setAttribute('transform', `translate(${x},${y})`)
    host.appendChild(el)
    live.current.push({ el, s: { len: 0, at: () => ({ x, y }) }, t0: now, dur: 520, reverse: false, fail: false, color, kind: 'burst', x, y })
  }, [])

  useImperativeHandle(outer, () => ({
    send(route, opts = {}) {
      if (prefersReducedMotion() || !runningRef.current) { opts.onArrive?.(); return }
      const r = typeof route === 'string' ? routesRef.current.find((x) => x.id === route) : route
      if (!r) return
      const s = sampler(r)
      if (!s) return
      spawn(s, { kind: opts.kind ?? r.kind ?? 'req', color: opts.color ?? r.color ?? 'var(--e-req)', size: r.size ?? 4, dur: r.duration, fail: opts.fail, reverse: (opts.kind ?? r.kind) === 'res', onArrive: opts.onArrive, route: typeof route === 'string' ? (r as PacketRoute) : undefined }, performance.now())
      kick()
    },
    burst(x, y, color = 'var(--err)') {
      if (prefersReducedMotion() || !runningRef.current) return
      burstAt(x, y, color, performance.now())
      kick()
    },
  }), [sampler, spawn, burstAt, kick])

  // Clear everything when motion stops being allowed.
  useEffect(() => {
    if (running) return
    for (const p of live.current) p.el.remove()
    live.current = []
    lastSpawn.current.clear()
  }, [running])

  const routeIndex = useRef<{ src: PacketRoute[]; byId: Map<string, PacketRoute> } | null>(null)
  frameRef.current = (now: number) => {
      // A long gap between frames (window occluded, main thread stalled, debugger) is treated as
      // a pause: shift every clock forward, so in-flight packets do not all land in one frame and
      // send their responses back as a bunch.
      const gap = lastFrame.current ? now - lastFrame.current : 0
      lastFrame.current = now
      if (gap > 250) {
        const shift = gap - 1000 / 60
        for (const p of live.current) p.t0 += shift
        for (const [id, t] of lastSpawn.current) lastSpawn.current.set(id, t + shift)
      }
      // Routes can move while packets are in flight (a node dragged, a column re-spaced): packets
      // that belong to a route follow its current geometry instead of finishing on the old line.
      if (routeIndex.current?.src !== routesRef.current) {
        routeIndex.current = { src: routesRef.current, byId: new Map(routesRef.current.map((r) => [r.id, r])) }
      }
      const byId = routeIndex.current.byId
      // spawn continuous packets
      let emitting = false
      for (const r of routesRef.current) {
        if (!(r.rate > 0)) continue
        emitting = true
        const every = 1000 / (r.rate * speedRef.current)
        let last = lastSpawn.current.get(r.id)
        if (last == null) { last = now - every * (r.phase ?? seq(r.id.length + r.id.charCodeAt(0))); lastSpawn.current.set(r.id, last) }
        if (now - last >= every) {
          // after a long gap (tab switch) send one packet, not a flood
          lastSpawn.current.set(r.id, now - ((now - last) % every))
          const s = sampler(r)
          if (s) {
            const n = counter.current++
            spawn(s, { kind: r.kind ?? 'req', color: r.color ?? 'var(--e-req)', size: r.size ?? 4, dur: r.duration, reverse: r.kind === 'res', fail: !!r.failRate && seq(n) < r.failRate, route: r }, now)
          }
        }
      }
      // advance (anything spawned while advancing lands in live.current directly)
      const cur = live.current
      live.current = []
      for (const p of cur) {
        if (p.route) {
          const r = byId.get(p.route.id)
          if (r && r !== p.route) {
            const s = sampler(r)
            if (s) p.s = s
            p.route = r
          }
        }
        const k = Math.max(0, Math.min(1, (now - p.t0) / p.dur))
        if (p.kind === 'burst') {
          p.el.setAttribute('r', String(4 + 14 * ease.outCubic(k)))
          p.el.setAttribute('opacity', String(1 - k))
        } else {
          const e = ease.inOutQuad(k)
          const pt = p.s.at(p.reverse ? p.s.len * (1 - e) : p.s.len * e)
          p.el.setAttribute('transform', `translate(${pt.x},${pt.y})`)
        }
        if (k < 1) { live.current.push(p); continue }
        p.el.remove()
        if (p.kind === 'burst') continue
        const end = p.s.at(p.reverse ? 0 : p.s.len)
        if (p.fail) {
          burstAt(end.x, end.y, 'var(--err)', now)
        } else {
          p.onArrive?.()
          if (p.route?.roundTrip && p.kind !== 'res') {
            spawn(p.s, { kind: 'res', color: p.color, size: p.route.size ?? 4, dur: p.route.duration, reverse: true, route: p.route }, now)
          }
        }
      }
      return emitting || live.current.length > 0
  }

  useEffect(() => {
    if (running) kick()
    else { stopLoop.current?.(); stopLoop.current = null; lastFrame.current = 0 }
  }, [running, routes, kick])
  useEffect(() => () => { stopLoop.current?.(); stopLoop.current = null }, [])

  // Remove markers on unmount.
  useEffect(() => () => { for (const p of live.current) p.el.remove(); live.current = [] }, [])

  return <g ref={g} aria-hidden pointerEvents="none" className="motion-packets" />
})

/** 'fwd' or 'back' depending on whether `index` last went up or down (for StepTransition). */
export function useStepDirection(index: number): 'fwd' | 'back' {
  const prev = useRef(index)
  const dir = useRef<'fwd' | 'back'>('fwd')
  if (index !== prev.current) {
    dir.current = index < prev.current ? 'back' : 'fwd'
    prev.current = index
  }
  return dir.current
}

/** FLIP glide for HTML visuals (elements tagged data-flip="key"); see viz/c/flip.ts. */
export { useFlip } from './c/flip.ts'
