/**
 * SVG renderer for an architecture design. Used by the designer (interactive),
 * ArchViz (read-only) and the SVG/PNG export (exportMode: no focus targets,
 * colors still as CSS variables that the exporter resolves).
 *
 * Shapes (never color-only — icon and kind text are always shown too):
 *   client: rounded card · edge/proxy kinds: chamfered card · services/workers: card with a
 *   side bar · Postgres/Redis/search: cylinder · Kafka/RabbitMQ: pipe with slots ·
 *   object storage: bucket · external API: dotted outline · monitoring: plain card.
 *   Replicas > 1 are drawn as a stack. Async edges are dashed; every edge carries a text label.
 */
import { useLayoutEffect, useMemo, useRef, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode, type Ref } from 'react'
import type { ArchComponentKind, ArchDesign, ArchEdge, ArchNode } from '../../types/viz.ts'
import { CATEGORY_COLOR, KIND_META, NODE_H, NODE_W, edgeGeom, edgeText, isPullEdge, nodeById, replicasOf, type Health, type Pt } from './model.ts'
import { KindGlyph } from './icons.tsx'
import { PacketLayer, ease, tween, type PacketRoute } from '../../viz/motion.tsx'

export type Sel = { t: 'node'; id: string } | { t: 'edge'; id: string } | null
export interface View { x: number; y: number; w: number; h: number }
/**
 * The request pill on the current hop. `t` 0 = at the source, 1 = arrived. With `anim`, the pill
 * glides from source to target over `dur` ms whenever `key` changes (frame loop, no re-render).
 */
export interface Hop { edge: ArchEdge; reverse: boolean; t: number; anim?: { dur: number; key: string } }

export const FONT = "'Inter Variable', Inter, ui-sans-serif, system-ui, sans-serif"

export interface DiagramProps {
  design: ArchDesign
  view: View
  prefix: string
  svgRef?: Ref<SVGSVGElement>
  className?: string
  style?: CSSProperties
  ariaLabel?: string
  selected?: Sel
  highlightNodes?: Set<string>
  highlightEdges?: Set<string>
  health?: Map<string, Health>
  hop?: Hop | null
  trail?: Set<string>
  hopNumbers?: Map<string, number[]>
  /** Continuous illustrative traffic along every edge (requests out, responses back, failures burst). */
  traffic?: boolean
  /** Speed multiplier for traffic. */
  trafficSpeed?: number
  showGrid?: boolean
  exportMode?: boolean
  preview?: { from: Pt; to: Pt } | null
  connectSource?: string | null
  interactive?: boolean
  onNodePointerDown?: (e: PointerEvent, id: string) => void
  onNodeKeyDown?: (e: KeyboardEvent, id: string) => void
  onNodeFocus?: (id: string) => void
  onEdgePointerDown?: (e: PointerEvent, id: string) => void
  onEdgeKeyDown?: (e: KeyboardEvent, id: string) => void
  onEdgeFocus?: (id: string) => void
  onPortPointerDown?: (e: PointerEvent, id: string) => void
  onBgPointerDown?: (e: PointerEvent) => void
  onSvgKeyDown?: (e: KeyboardEvent) => void
  onPointerMove?: (e: PointerEvent) => void
  onPointerUp?: (e: PointerEvent) => void
  onWheel?: (e: React.WheelEvent) => void
  children?: ReactNode
}

const truncate = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + '…' : s)

/**
 * Truncate to a pixel width (not a character count: "Images bucket" fits 13 characters but not
 * the card). Measured with a canvas in the diagram's font; falls back to the character limit.
 */
let measureCtx: CanvasRenderingContext2D | null | undefined
function fit(s: string, maxPx: number, size: number, weight: number, fallbackChars: number): string {
  if (measureCtx === undefined) measureCtx = typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d')
  const ctx = measureCtx
  if (!ctx) return truncate(s, fallbackChars)
  ctx.font = `${weight} ${size}px ${FONT}`
  if (ctx.measureText(s).width <= maxPx) return s
  let lo = 0, hi = s.length
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (ctx.measureText(s.slice(0, mid).trimEnd() + '…').width <= maxPx) lo = mid
    else hi = mid - 1
  }
  return s.slice(0, lo).trimEnd() + '…'
}

type ShapeKind = 'card' | 'chamfer' | 'bar' | 'cylinder' | 'pipe' | 'bucket' | 'client' | 'dotted'
function shapeOf(k: ArchComponentKind): ShapeKind {
  switch (k) {
    case 'client': return 'client'
    case 'dns': case 'cdn': case 'load-balancer': case 'api-gateway': case 'reverse-proxy': return 'chamfer'
    case 'go-service': case 'microservice': case 'worker': return 'bar'
    case 'postgres': case 'redis': case 'search': return 'cylinder'
    case 'kafka': case 'rabbitmq': return 'pipe'
    case 'object-storage': return 'bucket'
    case 'external-api': return 'dotted'
    default: return 'card'
  }
}

function Body({ shape, color, fill = 'var(--surface)', strokeWidth = 1.6, dash }: { shape: ShapeKind; color: string; fill?: string; strokeWidth?: number; dash?: string }) {
  const W = NODE_W, H = NODE_H
  const common = { fill, stroke: color, strokeWidth, strokeDasharray: dash }
  switch (shape) {
    case 'client': return <rect width={W} height={H} rx={18} {...common} />
    case 'chamfer': { const c = 11; return <path d={`M${c},0 H${W - c} L${W},${c} V${H - c} L${W - c},${H} H${c} L0,${H - c} V${c} Z`} {...common} /> }
    case 'cylinder': return (
      <>
        <path d={`M0,7 A${W / 2},7 0 0 1 ${W},7 V${H - 7} A${W / 2},7 0 0 1 0,${H - 7} Z`} {...common} />
        <path d={`M0,7 A${W / 2},7 0 0 0 ${W},7`} fill="none" stroke={color} strokeWidth={strokeWidth} />
      </>
    )
    case 'pipe': return (
      <>
        <rect width={W} height={H} rx={H / 2.6} {...common} />
        {[52, 70, 88, 106].map((x) => (
          <g key={x}>
            <line x1={x} x2={x} y1={0} y2={5} stroke={color} strokeWidth={1.4} />
            <line x1={x} x2={x} y1={H - 5} y2={H} stroke={color} strokeWidth={1.4} />
          </g>
        ))}
      </>
    )
    case 'bucket': return <path d={`M0,0 H${W} L${W - 8},${H} H8 Z`} {...common} strokeLinejoin="round" />
    case 'dotted': return <rect width={W} height={H} rx={10} {...common} strokeDasharray={dash ?? '2 3'} />
    case 'bar': return (
      <>
        <rect width={W} height={H} rx={6} {...common} />
        <rect width={6} height={H} rx={3} fill={color} />
      </>
    )
    default: return <rect width={W} height={H} rx={10} {...common} />
  }
}

const HEALTH_BADGE: Record<Health, { text: string; color: string }> = {
  down: { text: '✕ DOWN', color: 'var(--err)' },
  impacted: { text: '! IMPACTED', color: 'var(--err)' },
  degraded: { text: '~ DEGRADED', color: 'var(--warn)' },
}

function NodeView({ n, p, state }: { n: ArchNode; p: DiagramProps; state: { selected: boolean; highlighted: boolean; health?: Health; hopEnd?: boolean; source?: boolean } }) {
  const meta = KIND_META[n.kind]
  const color = CATEGORY_COLOR[meta.category]
  const shape = shapeOf(n.kind)
  const reps = replicasOf(n)
  const W = NODE_W, H = NODE_H
  const sub = `${meta.label}${reps > 1 ? ` · ×${reps}` : ''}`
  const yShift = shape === 'cylinder' ? 4 : 0
  const ex = p.exportMode
  const aria = `${n.label}, ${meta.label}${reps > 1 ? `, ${reps} replicas` : ''}${state.health ? `, ${state.health}` : ''}${state.selected ? ', selected' : ''}`
  return (
    <g
      transform={`translate(${n.x - W / 2},${n.y - H / 2})`}
      {...(!ex && p.interactive !== false
        ? {
            tabIndex: 0,
            role: 'button',
            'data-node': n.id,
            'aria-label': aria,
            onPointerDown: p.onNodePointerDown ? (e: PointerEvent) => p.onNodePointerDown!(e, n.id) : undefined,
            onKeyDown: p.onNodeKeyDown ? (e: KeyboardEvent) => p.onNodeKeyDown!(e, n.id) : undefined,
            onFocus: p.onNodeFocus ? () => p.onNodeFocus!(n.id) : undefined,
            style: { cursor: p.onNodePointerDown ? 'grab' : 'pointer', touchAction: 'none', outline: 'none' },
            className: 'arch-node group',
          }
        : {})}
    >
      {!ex && <title>{`${n.label} — ${meta.label}${reps > 1 ? ` ×${reps}` : ''}`}</title>}
      <g className={ex ? undefined : 'motion-pop'}>
      {reps > 2 && <g transform="translate(9,-9)" opacity={0.55}><Body shape={shape} color={color} /></g>}
      {reps > 1 && <g transform="translate(4.5,-4.5)" opacity={0.8}><Body shape={shape} color={color} /></g>}
      <g className={ex ? undefined : 'motion-paint'}><Body shape={shape} color={state.health === 'down' ? 'var(--err)' : color} strokeWidth={state.selected ? 2.2 : 1.6} /></g>
      {state.health === 'down' && <rect x={2} y={2} width={W - 4} height={H - 4} rx={8} fill={`url(#${p.prefix}-hatch)`} />}
      <circle cx={23} cy={H / 2 + yShift / 2} r={14} fill={color} fillOpacity={0.13} />
      <g transform={`translate(13,${H / 2 - 10 + yShift / 2}) scale(0.84)`} fill="none" stroke={color} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
        <KindGlyph kind={n.kind} />
      </g>
      <text x={43} y={H / 2 - 2 + yShift} fontSize={13} fontWeight={600} fill="var(--ink)" fontFamily={FONT}>{fit(n.label, W - 43 - (shape === 'bucket' || shape === 'chamfer' ? 12 : 7), 13, 600, 13)}</text>
      <text x={43} y={H / 2 + 13 + yShift} fontSize={10.5} fill="var(--ink-3)" fontFamily={FONT}>{fit(sub, W - 43 - (shape === 'bucket' || shape === 'chamfer' ? 12 : 7), 10.5, 400, 20)}</text>
      </g>
      {state.health && (
        // The pop animates CSS `transform`, which would override (and, with fill-mode both, keep
        // overriding) a transform attribute on the same element: keep them on separate groups.
        <g transform={`translate(0,${-17 - (reps > 1 ? 6 : 0)})`} key={state.health}>
          <g className={ex ? undefined : 'motion-pop'}>
            <rect width={state.health === 'down' ? 52 : 74} height={15} rx={4} fill="var(--surface)" stroke={HEALTH_BADGE[state.health].color} />
            <text x={6} y={11} fontSize={9.5} fontWeight={700} fill={HEALTH_BADGE[state.health].color} fontFamily={FONT}>{HEALTH_BADGE[state.health].text}</text>
          </g>
        </g>
      )}
      {state.hopEnd && <rect className={ex ? undefined : 'motion-pop'} x={-6} y={-6} width={W + 12} height={H + 12} rx={13} fill="none" stroke="var(--e-req)" strokeWidth={2.5} />}
      {state.highlighted && !state.hopEnd && <rect x={-6} y={-6} width={W + 12} height={H + 12} rx={13} fill="none" stroke="var(--accent)" strokeWidth={2} strokeDasharray="5 4" />}
      {state.selected && <rect x={-4} y={-4} width={W + 8} height={H + 8} rx={12} fill="none" stroke="var(--accent)" strokeWidth={2.5} />}
      {state.source && <rect x={-7} y={-7} width={W + 14} height={H + 14} rx={14} fill="none" stroke="var(--accent)" strokeWidth={2} strokeDasharray="2 3" />}
      {!ex && p.onPortPointerDown && (
        <g
          className={state.selected ? '' : 'opacity-0 transition-opacity group-hover:opacity-100 group-focus:opacity-100'}
          onPointerDown={(e) => { e.stopPropagation(); p.onPortPointerDown!(e, n.id) }}
          style={{ cursor: 'crosshair', touchAction: 'none' }}
        >
          <title>Drag to connect</title>
          <circle cx={W} cy={H / 2} r={13} fill="transparent" />
          <circle cx={W} cy={H / 2} r={6} fill="var(--surface)" stroke="var(--accent)" strokeWidth={2} />
          <path d={`M${W - 2.5},${H / 2} h5 M${W},${H / 2 - 2.5} v5`} stroke="var(--accent)" strokeWidth={1.5} />
        </g>
      )}
    </g>
  )
}

function EdgeView({ e, d, nodes, p, state }: { e: ArchEdge; d: ArchDesign; nodes: Map<string, ArchNode>; p: DiagramProps; state: { selected: boolean; highlighted: boolean; current: boolean; trail: boolean; broken: boolean } }) {
  const g = edgeGeom(d, e, nodes)
  if (!g) return null
  const { a, b, mid } = g
  const stroke = state.current ? 'var(--e-req)' : state.selected || state.highlighted ? 'var(--accent)' : state.broken ? 'var(--err)' : state.trail ? 'var(--e-req)' : 'var(--ink-3)'
  const marker = state.current || state.trail ? 'req' : state.selected || state.highlighted ? 'acc' : state.broken ? 'err' : 'def'
  const width = state.current ? 3 : state.selected ? 2.4 : state.trail ? 2.2 : 1.5
  const text = edgeText(e, nodes)
  const pull = isPullEdge(e, nodes)
  const tw = text.length * 6.4 + 12
  const nums = p.hopNumbers?.get(e.id)
  const ex = p.exportMode
  const from = nodes.get(e.from)!.label
  const to = nodes.get(e.to)!.label
  const path = `M${a.x},${a.y} L${b.x},${b.y}`
  return (
    <g
      {...(!ex && p.interactive !== false
        ? {
            tabIndex: 0,
            role: 'button',
            'data-edge': e.id,
            'aria-label': `Connection ${from} to ${to}, ${text.replace(' · ', ', ')}${e.label ? `, ${e.label}` : ''}${state.selected ? ', selected' : ''}`,
            onPointerDown: p.onEdgePointerDown ? (ev: PointerEvent) => p.onEdgePointerDown!(ev, e.id) : undefined,
            onKeyDown: p.onEdgeKeyDown ? (ev: KeyboardEvent) => p.onEdgeKeyDown!(ev, e.id) : undefined,
            onFocus: p.onEdgeFocus ? () => p.onEdgeFocus!(e.id) : undefined,
            style: { cursor: 'pointer', outline: 'none' },
          }
        : {})}
    >
      {!ex && <path d={path} stroke="transparent" strokeWidth={16} fill="none" />}
      <path
        className={ex ? undefined : 'motion-paint'}
        d={path}
        stroke={stroke}
        strokeWidth={width}
        strokeOpacity={state.trail && !state.current ? 0.55 : 1}
        fill="none"
        strokeDasharray={e.async ? '7 5' : undefined}
        markerEnd={`url(#${p.prefix}-arrow-${marker})`}
        markerStart={pull ? `url(#${p.prefix}-pull-${marker})` : undefined}
      />
      <g transform={`translate(${mid.x},${mid.y})`}>
        <rect x={-tw / 2} y={-9} width={tw} height={18} rx={9} fill="var(--surface)" stroke={state.selected || state.current ? stroke : 'var(--line)'} strokeWidth={state.selected || state.current ? 1.6 : 1} />
        <text textAnchor="middle" y={4} fontSize={11} fontWeight={600} fill={state.current ? 'var(--e-req)' : 'var(--ink-2)'} fontFamily={FONT}>{text}</text>
        {e.label && (
          <text textAnchor="middle" y={-14} fontSize={10} fontStyle="italic" fill="var(--ink-2)" fontFamily={FONT} stroke="var(--surface)" strokeWidth={3} paintOrder="stroke">
            {truncate(e.label, 24)}
          </text>
        )}
        {nums && (
          <text textAnchor="middle" y={22} fontSize={10} fontWeight={700} fill="var(--e-req)" fontFamily={FONT} stroke="var(--surface)" strokeWidth={3} paintOrder="stroke">
            {nums.map((x) => `#${x}`).join(' ')}
          </text>
        )}
      </g>
    </g>
  )
}

function HopPill({ hop, d, nodes }: { hop: Hop; d: ArchDesign; nodes: Map<string, ArchNode> }) {
  const g = edgeGeom(d, hop.edge, nodes)
  const pill = useRef<SVGGElement>(null)
  const wire = useRef<SVGPathElement>(null)
  const stopTween = useRef<(() => void) | null>(null)
  const s = g ? (hop.reverse ? g.b : g.a) : { x: 0, y: 0 }
  const t = g ? (hop.reverse ? g.a : g.b) : { x: 0, y: 0 }
  const at = (k: number) => ({ x: s.x + (t.x - s.x) * k, y: s.y + (t.y - s.y) * k })
  const key = hop.anim?.key
  // Glide the pill and draw the wire in behind it, written straight to the DOM each frame.
  useLayoutEffect(() => {
    if (!hop.anim || !g) return
    const apply = (k: number) => {
      const p = at(ease.inOutQuad(k))
      pill.current?.setAttribute('transform', `translate(${p.x},${p.y - 20})`)
      wire.current?.setAttribute('stroke-dashoffset', String(1 - ease.inOutQuad(k)))
    }
    apply(0)
    const stop = tween(0, 1, (_v, k) => apply(k), { duration: hop.anim.dur, easing: ease.linear })
    stopTween.current = stop
    return () => { stop(); stopTween.current = null }
  }, [key]) // eslint-disable-line react-hooks/exhaustive-deps
  // The player's "landed" render (t → 1) comes from a timer that can fire a frame before the
  // tween's last frame. React has just written the end position: stop the tween so it cannot pull
  // the pill back for a frame or two (a visible jitter at every arrival).
  useLayoutEffect(() => {
    if (hop.t >= 1) { stopTween.current?.(); stopTween.current = null }
  }, [hop.t, key])
  if (!g) return null
  const k = hop.t < 0.5 ? 2 * hop.t * hop.t : 1 - Math.pow(-2 * hop.t + 2, 2) / 2
  const { x, y } = at(k)
  const res = hop.reverse
  return (
    <g pointerEvents="none" aria-hidden>
      <path
        ref={wire}
        d={`M${s.x},${s.y} L${t.x},${t.y}`}
        pathLength={1}
        strokeDasharray="1 1"
        strokeDashoffset={1 - k}
        stroke="var(--e-req)"
        strokeOpacity={0.28}
        strokeWidth={8}
        strokeLinecap="round"
        fill="none"
      />
      <g ref={pill} transform={`translate(${x},${y - 20})`}>
        <rect x={-25} y={-10} width={50} height={20} rx={10} fill={res ? 'var(--surface)' : 'var(--e-req)'} stroke="var(--e-req)" strokeWidth={2} />
        <g transform="translate(-19,-4)" fill="none" stroke={res ? 'var(--e-req)' : '#fff'} strokeWidth={1.3}>
          <rect width={11} height={8} rx={1} />
          <path d="M0,0 L5.5,4.5 L11,0" />
        </g>
        <text x={-5} y={4} fontSize={9.5} fontWeight={700} fill={res ? 'var(--e-req)' : '#fff'} fontFamily={FONT}>{res ? 'RES' : 'REQ'}</text>
      </g>
    </g>
  )
}

/**
 * Illustrative traffic: sync calls send a request dot and get a hollow response dot back,
 * async edges carry small message squares one way. Calls into a failed (or, for sync calls,
 * impacted) component burst at the target. Shape, not colour, tells the kinds apart.
 */
function useTrafficRoutes(d: ArchDesign, nodes: Map<string, ArchNode>, health: Map<string, Health> | undefined, on: boolean): PacketRoute[] {
  return useMemo(() => {
    if (!on) return []
    const out: PacketRoute[] = []
    d.edges.forEach((e, i) => {
      const g = edgeGeom(d, e, nodes)
      if (!g) return
      const hf = health?.get(e.from)
      const ht = health?.get(e.to)
      if (hf === 'down') return
      const pull = isPullEdge(e, nodes)
      const oneWay = e.async && !pull
      const fails = ht === 'down' || (!oneWay && ht === 'impacted')
      out.push({
        id: e.id,
        points: [g.a, g.b],
        rate: oneWay ? 0.7 : 0.45,
        kind: oneWay ? 'msg' : 'req',
        roundTrip: !oneWay,
        failRate: fails ? 1 : 0,
        color: 'var(--e-req)',
        size: oneWay ? 4 : 4.5,
        phase: (i * 0.37) % 1,
      })
    })
    return out
  }, [d, nodes, health, on])
}

export function Diagram(p: DiagramProps) {
  const d = p.design
  const nodes = useMemo(() => nodeById(d), [d])
  const v = p.view
  const hopEnds = p.hop ? new Set([p.hop.edge.from, p.hop.edge.to]) : undefined
  const markers: [string, string][] = [['def', 'var(--ink-3)'], ['acc', 'var(--accent)'], ['req', 'var(--e-req)'], ['err', 'var(--err)']]
  const routes = useTrafficRoutes(d, nodes, p.health, !!p.traffic && !p.exportMode)
  return (
    <svg
      ref={p.svgRef}
      xmlns="http://www.w3.org/2000/svg"
      viewBox={`${v.x} ${v.y} ${v.w} ${v.h}`}
      {...(p.exportMode ? { width: Math.round(v.w), height: Math.round(v.h) } : {})}
      className={p.className}
      style={p.style}
      fontFamily={FONT}
      role={p.exportMode ? 'img' : 'application'}
      aria-label={p.ariaLabel ?? 'Architecture diagram'}
      tabIndex={p.exportMode || !p.onSvgKeyDown ? undefined : 0}
      onKeyDown={p.onSvgKeyDown}
      onPointerMove={p.onPointerMove}
      onPointerUp={p.onPointerUp}
      onWheel={p.onWheel}
    >
      <defs>
        {markers.map(([id, c]) => (
          <marker key={id} id={`${p.prefix}-arrow-${id}`} viewBox="0 0 10 10" refX={9} refY={5} markerWidth={9} markerHeight={9} markerUnits="userSpaceOnUse" orient="auto">
            <path d="M0,0 L10,5 L0,10 z" fill={c} />
          </marker>
        ))}
        {/* Pull (consume) edges: an open ring where the consumer starts the fetch. */}
        {markers.map(([id, c]) => (
          <marker key={'pull' + id} id={`${p.prefix}-pull-${id}`} viewBox="0 0 10 10" refX={1} refY={5} markerWidth={9} markerHeight={9} markerUnits="userSpaceOnUse" orient="auto">
            <circle cx={5} cy={5} r={3.6} fill="var(--surface)" stroke={c} strokeWidth={1.6} />
          </marker>
        ))}
        <pattern id={`${p.prefix}-hatch`} width={8} height={8} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <line x1={0} y1={0} x2={0} y2={8} stroke="var(--err)" strokeWidth={2} strokeOpacity={0.35} />
        </pattern>
        <pattern id={`${p.prefix}-grid`} width={20} height={20} patternUnits="userSpaceOnUse">
          <circle cx={0.5} cy={0.5} r={0.9} fill="var(--line)" />
        </pattern>
      </defs>
      <rect
        x={v.x - v.w} y={v.y - v.h} width={v.w * 3} height={v.h * 3}
        fill={p.exportMode ? 'var(--surface)' : 'transparent'}
        onPointerDown={p.onBgPointerDown}
        style={p.onBgPointerDown ? { cursor: 'default' } : undefined}
      />
      {p.showGrid && <rect x={v.x - v.w} y={v.y - v.h} width={v.w * 3} height={v.h * 3} fill={`url(#${p.prefix}-grid)`} pointerEvents="none" />}
      {d.edges.map((e) => (
        <EdgeView
          key={e.id} e={e} d={d} nodes={nodes} p={p}
          state={{
            selected: p.selected?.t === 'edge' && p.selected.id === e.id,
            highlighted: !!p.highlightEdges?.has(e.id),
            current: p.hop?.edge.id === e.id,
            trail: !!p.trail?.has(e.id),
            broken: p.health?.get(e.to) === 'down' || p.health?.get(e.from) === 'down',
          }}
        />
      ))}
      {d.nodes.map((n) => (
        <NodeView
          key={n.id} n={n} p={p}
          state={{
            selected: p.selected?.t === 'node' && p.selected.id === n.id,
            highlighted: !!p.highlightNodes?.has(n.id),
            health: p.health?.get(n.id),
            hopEnd: hopEnds?.has(n.id) && p.hop?.t === 1 ? (p.hop.reverse ? p.hop.edge.from : p.hop.edge.to) === n.id : false,
            source: p.connectSource === n.id,
          }}
        />
      ))}
      {routes.length > 0 && <PacketLayer routes={routes} speed={p.trafficSpeed} />}
      {p.hop && <HopPill hop={p.hop} d={d} nodes={nodes} />}
      {p.preview && (
        <line x1={p.preview.from.x} y1={p.preview.from.y} x2={p.preview.to.x} y2={p.preview.to.y} stroke="var(--accent)" strokeWidth={2} strokeDasharray="5 4" markerEnd={`url(#${p.prefix}-arrow-acc)`} pointerEvents="none" />
      )}
      {p.children}
    </svg>
  )
}

/** Resolve `var(--x)` references against the current theme so the SVG stands alone. */
export function resolveCssVars(svg: string): string {
  const cs = getComputedStyle(document.documentElement)
  return svg.replace(/var\(--([a-z0-9-]+)\)/gi, (_m, name: string) => cs.getPropertyValue(`--${name}`).trim() || '#888')
}
