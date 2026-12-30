/**
 * Architecture designer: build a system from components, connect them with
 * protocols, define and animate request flows, inspect dependencies, fail
 * components, run heuristic checks, save named designs and export.
 *
 * Contract (used by challenge pages):
 *   default export ArchDesigner({ initial?, storageKey?, compact?, onChange? })
 *   storageKey → autosaves the design JSON to localStorage `go-academy:arch:${storageKey}`.
 *
 * Every pointer interaction has a keyboard/click alternative:
 *   palette: select an item → "Add"; canvas nodes: Tab to focus, arrows move (Shift = ×5),
 *   Delete removes, C starts a connection, Enter completes it; inspector "Connect to…";
 *   flows: "Add hop" select; canvas: arrows pan, + / − zoom, 0 fits.
 */
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import type { ArchComponentKind, ArchDesign, ArchEdge, ArchFlow, ArchNode, ArchProtocol } from '../../types/viz.ts'
import { Button, Field, Segmented, Status, cx, inputCls } from '../../viz/b/ui.tsx'
import { Diagram, type Sel, type View } from './Diagram.tsx'
import { KindIcon } from './icons.tsx'
import {
  BROKERS, CATEGORY_COLOR, GRID, KINDS, KIND_META, NODE_H, NODE_W, PROTOCOLS, PROTOCOL_DESC, PROTOCOL_LABEL,
  blastRadius, bounds, defaultProtocol, dependencies, describeEdge, freeSpot, nodeById, parseDesign, snap, suggestFlow, uid, type Pt,
} from './model.ts'
import { validate, type Finding } from './validate.ts'
import { FindingsPanel, ImpactPanel } from './panels.tsx'
import { FlowPlayerBar, useFlowPlayer } from './player.tsx'
import { archTemplates } from './templates.ts'
import { exportJson, exportPng, exportSvg, loadLibrary, loadStored, saveLibrary, saveStored, storageKeyFor, type LibItem } from './io.tsx'

type Tab = 'inspect' | 'flows' | 'checks' | 'impact' | 'file'
type Drag =
  | { type: 'node'; id: string; start: ArchDesign; off: Pt; moved: boolean }
  | { type: 'pan'; client: Pt; center: Pt; scale: number; moved: boolean; pointerType: string }
  | { type: 'connect'; from: string }

const MIN_CANVAS_W = 640
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v))

/** Zoom 1 = one logical unit per CSS pixel; fit the design into a W×H px canvas. */
function fitView(d: ArchDesign, W: number, H: number): { center: Pt; zoom: number } {
  if (!d.nodes.length) return { center: { x: 500, y: 300 }, zoom: 1 }
  const b = bounds(d, 40)
  const zoom = clamp(Math.min(W / b.w, H / b.h), 0.35, 1.25)
  return { center: { x: b.x + b.w / 2, y: b.y + b.h / 2 }, zoom }
}

function parseValue(s: string): string | number | boolean {
  if (s === 'true') return true
  if (s === 'false') return false
  if (/^-?\d+(\.\d+)?$/.test(s.trim()) && s.trim().length < 16) return Number(s)
  return s
}

export default function ArchDesigner({
  initial,
  storageKey,
  compact,
  onChange,
}: {
  initial?: ArchDesign
  storageKey?: string
  compact?: boolean
  onChange?: (d: ArchDesign) => void
}) {
  const key = storageKey ? storageKeyFor(storageKey) : null
  const prefix = 'arch' + useId().replace(/[^a-zA-Z0-9]/g, '')
  const [design, setDesignState] = useState<ArchDesign>(() => loadStored(key) ?? initial ?? archTemplates[0].design)
  const dRef = useRef(design)
  const past = useRef<ArchDesign[]>([])
  const future = useRef<ArchDesign[]>([])
  const lastCoalesce = useRef<{ key: string; t: number } | null>(null)
  const [hist, setHist] = useState({ u: 0, r: 0 })
  const syncHist = () => setHist({ u: past.current.length, r: future.current.length })
  const [msg, setMsg] = useState('')
  const announce = (m: string) => setMsg(m)

  const setLive = (next: ArchDesign) => { dRef.current = next; setDesignState(next) }
  const commit = useCallback((fn: (d: ArchDesign) => ArchDesign, opts?: { msg?: string; coalesce?: string }) => {
    const cur = dRef.current
    const next = fn(cur)
    if (next === cur) return
    const now = Date.now()
    const lc = lastCoalesce.current
    const merge = opts?.coalesce && lc && lc.key === opts.coalesce && now - lc.t < 1500
    if (!merge) {
      past.current.push(cur)
      if (past.current.length > 150) past.current.shift()
    }
    lastCoalesce.current = opts?.coalesce ? { key: opts.coalesce, t: now } : null
    future.current = []
    dRef.current = next
    setDesignState(next)
    syncHist()
    if (opts?.msg) setMsg(opts.msg)
  }, [])
  const undo = () => {
    const prev = past.current.pop()
    if (!prev) return
    future.current.push(dRef.current)
    lastCoalesce.current = null
    setLive(prev)
    syncHist()
    announce('Undone')
  }
  const redo = () => {
    const nx = future.current.pop()
    if (!nx) return
    past.current.push(dRef.current)
    setLive(nx)
    syncHist()
    announce('Redone')
  }

  // Autosave + onChange (skip the initial mount).
  const mounted = useRef(false)
  useEffect(() => {
    if (!mounted.current) { mounted.current = true; return }
    onChange?.(design)
    if (!key) return
    const t = setTimeout(() => saveStored(key, design), 250)
    return () => clearTimeout(t)
  }, [design, key]) // eslint-disable-line react-hooks/exhaustive-deps

  // ----- view -----------------------------------------------------------------
  const wrapRef = useRef<HTMLDivElement>(null)
  const [cw, setCw] = useState(0)
  useLayoutEffect(() => {
    const el = wrapRef.current
    if (!el) return
    const ro = new ResizeObserver(() => setCw(el.clientWidth))
    ro.observe(el)
    setCw(el.clientWidth)
    return () => ro.disconnect()
  }, [])
  const W = Math.max(MIN_CANVAS_W, cw || 900)
  const H = compact ? 420 : cw && cw < 700 ? 440 : 560
  const [vp, setVp] = useState(() => fitView(design, 900, H))
  const fitted = useRef(false)
  useLayoutEffect(() => {
    if (!cw || fitted.current) return
    fitted.current = true
    setVp(fitView(dRef.current, W, H))
  }, [cw, W, H])
  const view: View = { x: vp.center.x - W / 2 / vp.zoom, y: vp.center.y - H / 2 / vp.zoom, w: W / vp.zoom, h: H / vp.zoom }
  const zoomBy = (f: number) => setVp((v) => ({ ...v, zoom: clamp(v.zoom * f, 0.3, 3) }))
  const fit = () => setVp(fitView(dRef.current, W, H))
  const [snapOn, setSnapOn] = useState(true)
  const [gridOn, setGridOn] = useState(true)
  const [trafficOn, setTrafficOn] = useState(true)

  // ----- selection & modes ------------------------------------------------------
  const [sel, setSel] = useState<Sel>(null)
  const [tab, setTab] = useState<Tab>('inspect')
  const [connectFrom, setConnectFrom] = useState<string | null>(null)
  const [recording, setRecording] = useState(false)
  const [failed, setFailed] = useState<Set<string>>(new Set())
  const [focusFinding, setFocusFinding] = useState<Finding | null>(null)
  const [paletteKind, setPaletteKind] = useState<ArchComponentKind>('go-service')
  const [drawer, setDrawer] = useState(false)
  const [preview, setPreview] = useState<{ from: Pt; to: Pt } | null>(null)
  const [ghost, setGhost] = useState<{ kind: ArchComponentKind; x: number; y: number } | null>(null)
  const pendingFocus = useRef<string | null>(null)
  const svgRef = useRef<SVGSVGElement>(null)
  const drag = useRef<Drag | null>(null)

  const nodes = useMemo(() => nodeById(design), [design])
  const selNode = sel?.t === 'node' ? nodes.get(sel.id) : undefined
  const selEdge = sel?.t === 'edge' ? design.edges.find((e) => e.id === sel.id) : undefined

  useEffect(() => {
    if (sel && ((sel.t === 'node' && !nodes.has(sel.id)) || (sel.t === 'edge' && !design.edges.some((e) => e.id === sel.id)))) setSel(null)
    if (connectFrom && !nodes.has(connectFrom)) setConnectFrom(null)
    if ([...failed].some((id) => !nodes.has(id))) setFailed(new Set([...failed].filter((id) => nodes.has(id))))
  }, [design]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const id = pendingFocus.current
    if (!id) return
    pendingFocus.current = null
    const el = svgRef.current?.querySelector<SVGGElement>(`[data-node="${CSS.escape(id)}"], [data-edge="${CSS.escape(id)}"]`)
    el?.focus()
  })

  // ----- flows ------------------------------------------------------------------
  const flows = useMemo(() => design.flows ?? [], [design.flows])
  const [activeFlow, setActiveFlow] = useState<string | null>(flows[0]?.id ?? null)
  useEffect(() => {
    if (activeFlow && !flows.some((f) => f.id === activeFlow)) setActiveFlow(flows[0]?.id ?? null)
    else if (!activeFlow && flows.length) setActiveFlow(flows[0].id)
  }, [flows, activeFlow])
  const flow = flows.find((f) => f.id === activeFlow)
  const fp = useFlowPlayer(design, flow)
  const hopNumbers = useMemo(() => {
    if (!flow || tab !== 'flows') return undefined
    const m = new Map<string, number[]>()
    flow.steps.forEach((s, i) => m.set(s.edge, [...(m.get(s.edge) ?? []), i + 1]))
    return m
  }, [flow, tab])
  const setFlow = (id: string, fn: (f: ArchFlow) => ArchFlow, opts?: { msg?: string; coalesce?: string }) =>
    commit((d) => ({ ...d, flows: (d.flows ?? []).map((f) => (f.id === id ? fn(f) : f)) }), opts)

  // ----- derived ----------------------------------------------------------------
  const findings = useMemo(() => validate(design), [design])
  const health = useMemo(() => (failed.size ? blastRadius(design, failed) : undefined), [design, failed])
  const highlight = useMemo(() => {
    const n = new Set<string>()
    const e = new Set<string>()
    if (focusFinding && tab === 'checks') { focusFinding.nodeIds.forEach((x) => n.add(x)); focusFinding.edgeIds.forEach((x) => e.add(x)) }
    if (tab === 'impact' && selNode && !failed.size) {
      const dp = dependencies(design, selNode.id)
      ;[...dp.upstream, ...dp.downstream].forEach((x) => n.add(x))
      design.edges.forEach((x) => { if (x.from === selNode.id || x.to === selNode.id) e.add(x.id) })
    }
    return { n, e }
  }, [focusFinding, tab, selNode, failed, design])

  // ----- mutations --------------------------------------------------------------
  const toWorld = (cx: number, cy: number): Pt => {
    const svg = svgRef.current
    const m = svg?.getScreenCTM()
    if (!svg || !m) return { x: 0, y: 0 }
    const p = new DOMPoint(cx, cy).matrixTransform(m.inverse())
    return { x: p.x, y: p.y }
  }

  const addNode = (kind: ArchComponentKind, at?: Pt) => {
    const d = dRef.current
    const id = uid(kind + '-', d.nodes.map((n) => n.id))
    const same = d.nodes.filter((n) => n.kind === kind).length
    const p = at ? { x: snap(at.x, snapOn), y: snap(at.y, snapOn) } : freeSpot(d, vp.center, snapOn)
    const node: ArchNode = { id, kind, label: KIND_META[kind].label + (same ? ` ${same + 1}` : ''), x: p.x, y: p.y }
    commit((x) => ({ ...x, nodes: [...x.nodes, node] }), { msg: `Added ${node.label}. Arrow keys move it; press C to connect it.` })
    setSel({ t: 'node', id })
    setTab('inspect')
    pendingFocus.current = id
  }

  const addEdge = (from: string, to: string) => {
    const d = dRef.current
    if (from === to) return
    const dup = d.edges.find((e) => e.from === from && e.to === to)
    const A = nodeById(d).get(from)
    const B = nodeById(d).get(to)
    if (!A || !B) return
    if (dup) {
      setSel({ t: 'edge', id: dup.id })
      announce(`${A.label} is already connected to ${B.label}.`)
      return
    }
    const id = uid('e', d.edges.map((e) => e.id))
    const { protocol, async } = defaultProtocol(A.kind, B.kind)
    const edge: ArchEdge = { id, from, to, protocol, ...(async ? { async } : {}) }
    commit((x) => ({ ...x, edges: [...x.edges, edge] }), { msg: `Connected ${A.label} → ${B.label} over ${PROTOCOL_LABEL[protocol]}${async ? ', async' : ''}. Change the protocol in the inspector.` })
    setSel({ t: 'edge', id })
    setTab('inspect')
  }

  const deleteSel = () => {
    if (!sel) return
    if (sel.t === 'node') {
      const n = nodes.get(sel.id)
      commit((d) => {
        const gone = new Set(d.edges.filter((e) => e.from === sel.id || e.to === sel.id).map((e) => e.id))
        return {
          ...d,
          nodes: d.nodes.filter((x) => x.id !== sel.id),
          edges: d.edges.filter((e) => !gone.has(e.id)),
          flows: (d.flows ?? []).map((f) => ({ ...f, steps: f.steps.filter((s) => !gone.has(s.edge)) })),
        }
      }, { msg: `Deleted ${n?.label ?? 'component'} and its connections.` })
    } else {
      commit((d) => ({ ...d, edges: d.edges.filter((e) => e.id !== sel.id), flows: (d.flows ?? []).map((f) => ({ ...f, steps: f.steps.filter((s) => s.edge !== sel.id) })) }), { msg: 'Deleted connection.' })
    }
    setSel(null)
    svgRef.current?.focus()
  }

  const updateNode = (id: string, patch: Partial<ArchNode>, coalesce?: string) =>
    commit((d) => ({ ...d, nodes: d.nodes.map((n) => (n.id === id ? { ...n, ...patch } : n)) }), { coalesce })
  const updateEdge = (id: string, patch: Partial<ArchEdge>, coalesce?: string) =>
    commit((d) => ({ ...d, edges: d.edges.map((e) => (e.id === id ? { ...e, ...patch } : e)) }), { coalesce })

  const moveNode = (id: string, dx: number, dy: number) => {
    const n = dRef.current.nodes.find((x) => x.id === id)
    if (!n) return
    updateNode(id, { x: n.x + dx, y: n.y + dy }, 'move:' + id)
  }

  const appendHop = (edgeId: string, forceReverse?: boolean) => {
    const d = dRef.current
    let f = (d.flows ?? []).find((x) => x.id === activeFlow)
    if (!f) {
      f = { id: uid('f', (d.flows ?? []).map((x) => x.id)), name: `Flow ${(d.flows ?? []).length + 1}`, steps: [] }
      const nf = f
      commit((x) => ({ ...x, flows: [...(x.flows ?? []), nf] }))
      setActiveFlow(nf.id)
    }
    const e = d.edges.find((x) => x.id === edgeId)
    if (!e) return
    // Where is the request now? Follow the existing hops (async hops leave the sender in place).
    const em = new Map(d.edges.map((x) => [x.id, x]))
    let at: string | null = null
    for (const s of f.steps) {
      const se = em.get(s.edge)
      if (!se) continue
      at = se.async && !s.reverse ? se.from : s.reverse ? se.from : se.to
    }
    const reverse = forceReverse ?? (at !== null && e.to === at && e.from !== at)
    const fid = f.id
    const A = nodes.get(reverse ? e.to : e.from)?.label
    const B = nodes.get(reverse ? e.from : e.to)?.label
    commit((x) => ({ ...x, flows: (x.flows ?? []).map((ff) => (ff.id === fid ? { ...ff, steps: [...ff.steps, { edge: edgeId, ...(reverse ? { reverse: true } : {}) }] } : ff)) }), {
      msg: `Hop ${f.steps.length + 1} added: ${A} → ${B}${reverse ? ' (response)' : ''}.`,
    })
  }

  // ----- pointer handling ---------------------------------------------------------
  const onNodePointerDown = (e: PointerEvent, id: string) => {
    if (e.button !== 0) return
    if (connectFrom) {
      if (id !== connectFrom) addEdge(connectFrom, id)
      setConnectFrom(null)
      return
    }
    setSel({ t: 'node', id })
    const n = dRef.current.nodes.find((x) => x.id === id)!
    const w = toWorld(e.clientX, e.clientY)
    drag.current = { type: 'node', id, start: dRef.current, off: { x: w.x - n.x, y: w.y - n.y }, moved: false }
    svgRef.current?.setPointerCapture(e.pointerId)
  }
  const onEdgePointerDown = (e: PointerEvent, id: string) => {
    if (e.button !== 0) return
    if (recording) { appendHop(id); return }
    setSel({ t: 'edge', id })
  }
  const onPortPointerDown = (e: PointerEvent, id: string) => {
    if (e.button !== 0) return
    const n = dRef.current.nodes.find((x) => x.id === id)!
    drag.current = { type: 'connect', from: id }
    setPreview({ from: { x: n.x + NODE_W / 2, y: n.y }, to: toWorld(e.clientX, e.clientY) })
    svgRef.current?.setPointerCapture(e.pointerId)
  }
  const onBgPointerDown = (e: PointerEvent) => {
    if (e.button !== 0) return
    const svg = svgRef.current
    const m = svg?.getScreenCTM()
    drag.current = { type: 'pan', client: { x: e.clientX, y: e.clientY }, center: vp.center, scale: m ? 1 / m.a : 1, moved: false, pointerType: e.pointerType }
    if (e.pointerType !== 'touch') svg?.setPointerCapture(e.pointerId)
  }
  const onPointerMove = (e: PointerEvent) => {
    const g = drag.current
    if (!g) return
    if (g.type === 'node') {
      const w = toWorld(e.clientX, e.clientY)
      const n = dRef.current.nodes.find((x) => x.id === g.id)
      if (!n) return
      const x = snap(w.x - g.off.x, snapOn)
      const y = snap(w.y - g.off.y, snapOn)
      if (x === n.x && y === n.y) return
      g.moved = true
      setLive({ ...dRef.current, nodes: dRef.current.nodes.map((m) => (m.id === g.id ? { ...m, x, y } : m)) })
    } else if (g.type === 'connect') {
      const w = toWorld(e.clientX, e.clientY)
      setPreview((p) => (p ? { ...p, to: w } : p))
    } else if (g.type === 'pan' && g.pointerType !== 'touch') {
      const dx = e.clientX - g.client.x
      const dy = e.clientY - g.client.y
      if (Math.abs(dx) + Math.abs(dy) > 3) g.moved = true
      if (g.moved) setVp((v) => ({ ...v, center: { x: g.center.x - dx * g.scale, y: g.center.y - dy * g.scale } }))
    }
  }
  const onPointerUp = (e: PointerEvent) => {
    const g = drag.current
    drag.current = null
    if (!g) return
    if (g.type === 'node' && g.moved) {
      past.current.push(g.start)
      future.current = []
      lastCoalesce.current = null
      syncHist()
      const n = dRef.current.nodes.find((x) => x.id === g.id)
      if (n) announce(`Moved ${n.label}.`)
    } else if (g.type === 'connect') {
      setPreview(null)
      const w = toWorld(e.clientX, e.clientY)
      const target = dRef.current.nodes.find((n) => Math.abs(n.x - w.x) <= NODE_W / 2 + 6 && Math.abs(n.y - w.y) <= NODE_H / 2 + 6 && n.id !== g.from)
      if (target) addEdge(g.from, target.id)
    } else if (g.type === 'pan' && !g.moved) {
      setSel(null)
      setConnectFrom(null)
    }
  }

  // ctrl/⌘ + wheel zooms (native listener: React's wheel listener is passive).
  useEffect(() => {
    const svg = svgRef.current
    if (!svg) return
    const on = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return
      e.preventDefault()
      setVp((v) => ({ ...v, zoom: clamp(v.zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1), 0.3, 3) }))
    }
    svg.addEventListener('wheel', on, { passive: false })
    return () => svg.removeEventListener('wheel', on)
  }, [])

  // ----- keyboard -------------------------------------------------------------------
  const onNodeKeyDown = (e: KeyboardEvent, id: string) => {
    const step = (snapOn ? GRID : 10) * (e.shiftKey ? 5 : 1)
    const k = e.key
    if (k === 'ArrowLeft' || k === 'ArrowRight' || k === 'ArrowUp' || k === 'ArrowDown') {
      e.preventDefault()
      e.stopPropagation()
      moveNode(id, k === 'ArrowLeft' ? -step : k === 'ArrowRight' ? step : 0, k === 'ArrowUp' ? -step : k === 'ArrowDown' ? step : 0)
    } else if (k === 'Delete' || k === 'Backspace') {
      e.preventDefault()
      deleteSel()
    } else if (k === 'c' || k === 'C') {
      e.preventDefault()
      setConnectFrom(id)
      announce(`Connecting from ${nodes.get(id)?.label}. Tab to the target component and press Enter. Escape cancels.`)
    } else if (k === 'Enter' || k === ' ') {
      e.preventDefault()
      if (connectFrom && connectFrom !== id) { addEdge(connectFrom, id); setConnectFrom(null) }
      else { setSel({ t: 'node', id }); setTab('inspect') }
    }
  }
  const onEdgeKeyDown = (e: KeyboardEvent, id: string) => {
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); deleteSel() }
    else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      if (recording) appendHop(id)
      else { setSel({ t: 'edge', id }); setTab('inspect') }
    }
  }
  const onSvgKeyDown = (e: KeyboardEvent) => {
    if (e.target !== e.currentTarget) return
    const s = 60 / vp.zoom
    const pan = (dx: number, dy: number) => setVp((v) => ({ ...v, center: { x: v.center.x + dx, y: v.center.y + dy } }))
    switch (e.key) {
      case 'ArrowLeft': e.preventDefault(); pan(-s, 0); break
      case 'ArrowRight': e.preventDefault(); pan(s, 0); break
      case 'ArrowUp': e.preventDefault(); pan(0, -s); break
      case 'ArrowDown': e.preventDefault(); pan(0, s); break
      case '+': case '=': e.preventDefault(); zoomBy(1.2); break
      case '-': e.preventDefault(); zoomBy(1 / 1.2); break
      case '0': e.preventDefault(); fit(); break
    }
  }
  const onRootKeyDown = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement
    const typing = t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT'
    if (e.key === 'Escape') {
      if (connectFrom || recording || preview) { setConnectFrom(null); setRecording(false); setPreview(null); drag.current = null; announce('Cancelled.') }
      return
    }
    if (typing) return
    const mod = e.ctrlKey || e.metaKey
    if (mod && (e.key === 'z' || e.key === 'Z')) { e.preventDefault(); if (e.shiftKey) redo(); else undo() }
    else if (mod && (e.key === 'y' || e.key === 'Y')) { e.preventDefault(); redo() }
  }

  // ----- palette drag ---------------------------------------------------------------
  const pdrag = useRef<{ kind: ArchComponentKind; x0: number; y0: number; started: boolean } | null>(null)
  const paletteHandlers = {
    onPointerDown: (e: PointerEvent<HTMLButtonElement>, kind: ArchComponentKind) => {
      if (e.button !== 0 || e.pointerType === 'touch') return
      pdrag.current = { kind, x0: e.clientX, y0: e.clientY, started: false }
      e.currentTarget.setPointerCapture(e.pointerId)
    },
    onPointerMove: (e: PointerEvent<HTMLButtonElement>) => {
      const p = pdrag.current
      if (!p) return
      if (!p.started && Math.hypot(e.clientX - p.x0, e.clientY - p.y0) > 6) p.started = true
      if (p.started) setGhost({ kind: p.kind, x: e.clientX, y: e.clientY })
    },
    onPointerUp: (e: PointerEvent<HTMLButtonElement>) => {
      const p = pdrag.current
      pdrag.current = null
      setGhost(null)
      if (!p?.started) return
      const r = svgRef.current?.getBoundingClientRect()
      if (r && e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) {
        addNode(p.kind, toWorld(e.clientX, e.clientY))
        setDrawer(false)
      }
    },
  }

  // ----- render -------------------------------------------------------------------
  const modeBanner = connectFrom
    ? `Connecting from ${nodes.get(connectFrom)?.label}: click the target component (or focus it and press Enter). Esc cancels.`
    : recording
      ? `Recording “${flow?.name ?? 'new flow'}”: click connections in the order the request travels. Hops into the current position are recorded as responses. Esc stops.`
      : null

  const palette = (
    <Palette
      value={paletteKind}
      onPick={setPaletteKind}
      onAdd={(k) => { addNode(k); setDrawer(false) }}
      handlers={paletteHandlers}
    />
  )

  const tabs: { id: Tab; label: string; badge?: string }[] = [
    { id: 'inspect', label: 'Inspect' },
    { id: 'flows', label: 'Flows', badge: flows.length ? String(flows.length) : undefined },
    { id: 'checks', label: 'Checks', badge: findings.length ? String(findings.length) : '✓' },
    { id: 'impact', label: 'Impact', badge: failed.size ? `${failed.size} ✕` : undefined },
    { id: 'file', label: 'File' },
  ]

  const side = (
    <div className="min-w-0 rounded-lg border border-line bg-surface">
      <div role="tablist" aria-label="Designer panels" className="flex overflow-x-auto border-b border-line">
        {tabs.map((t) => (
          <button
            key={t.id}
            role="tab"
            type="button"
            id={`${prefix}-tab-${t.id}`}
            aria-selected={tab === t.id}
            aria-controls={`${prefix}-panel`}
            tabIndex={tab === t.id ? 0 : -1}
            onClick={() => setTab(t.id)}
            onKeyDown={(e) => {
              const i = tabs.findIndex((x) => x.id === tab)
              if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
                e.preventDefault()
                const n = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length]
                setTab(n.id)
                document.getElementById(`${prefix}-tab-${n.id}`)?.focus()
              }
            }}
            className={cx('flex shrink-0 items-center gap-1 border-b-2 px-2.5 py-2 text-sm', tab === t.id ? 'border-accent font-medium text-ink' : 'border-transparent text-ink-3 hover:text-ink')}
          >
            {t.label}
            {t.badge && <span className="rounded-full bg-surface-2 px-1.5 text-[10px] text-ink-2">{t.badge}</span>}
          </button>
        ))}
      </div>
      <div id={`${prefix}-panel`} role="tabpanel" aria-labelledby={`${prefix}-tab-${tab}`} className={cx('overflow-y-auto p-3', !compact && '2xl:max-h-[44rem]')}>
        {tab === 'inspect' && (
          selNode ? (
            <NodeInspector
              key={selNode.id}
              n={selNode}
              design={design}
              update={updateNode}
              onConnect={(to) => addEdge(selNode.id, to)}
              onStartConnect={() => { setConnectFrom(selNode.id); announce(`Connecting from ${selNode.label}: click the target.`) }}
              onSelectEdge={(id) => { setSel({ t: 'edge', id }); pendingFocus.current = id }}
              onDelete={deleteSel}
              onDuplicate={() => {
                const d = dRef.current
                const id = uid(selNode.kind + '-', d.nodes.map((n) => n.id))
                const p = freeSpot(d, { x: selNode.x + 40, y: selNode.y + 80 }, snapOn)
                commit((x) => ({ ...x, nodes: [...x.nodes, { ...selNode, id, label: selNode.label + ' copy', x: p.x, y: p.y }] }), { msg: `Duplicated ${selNode.label}.` })
                setSel({ t: 'node', id })
              }}
            />
          ) : selEdge ? (
            <EdgeInspector key={selEdge.id} e={selEdge} design={design} update={updateEdge} onDelete={deleteSel} />
          ) : (
            <div className="space-y-2 text-sm text-ink-2">
              <p>Nothing selected. {design.nodes.length} components, {design.edges.length} connections.</p>
              <ul className="list-disc space-y-1 pl-5 text-ink-3">
                <li>Drag a component from the palette, or pick it and press <b>Add</b>.</li>
                <li>Connect: drag from the <b>+</b> port on a component's right edge, or select it and use <b>Connect from selected</b> (key <kbd>C</kbd>).</li>
                <li>Click a component or connection to edit it here. Arrow keys move the focused component.</li>
                <li>Drag empty canvas to pan; Ctrl + wheel or the toolbar zooms.</li>
              </ul>
            </div>
          )
        )}
        {tab === 'flows' && (
          <FlowsPanel
            design={design}
            flows={flows}
            active={activeFlow}
            setActive={setActiveFlow}
            recording={recording}
            setRecording={(v) => { setRecording(v); setConnectFrom(null); if (v) announce('Recording: click connections on the canvas in order.') }}
            setFlow={setFlow}
            appendHop={appendHop}
            commit={commit}
            selectedNode={selNode?.id}
            announce={announce}
          />
        )}
        {tab === 'checks' && (
          <FindingsPanel
            findings={findings}
            focused={focusFinding}
            onFocus={(f) => { setFocusFinding(f) }}
          />
        )}
        {tab === 'impact' && (
          <ImpactPanel design={design} selectedId={selNode?.id ?? null} failed={failed} setFailed={setFailed} onSelectNode={(id) => { setSel({ t: 'node', id }); pendingFocus.current = id }} />
        )}
        {tab === 'file' && (
          <FilePanel
            design={design}
            load={(d, m) => {
              commit(() => d, { msg: m })
              setSel(null)
              setFailed(new Set())
              setActiveFlow(d.flows?.[0]?.id ?? null)
              setVp(fitView(d, W, H))
            }}
          />
        )}
      </div>
    </div>
  )

  const canUndo = hist.u > 0
  const canRedo = hist.r > 0

  return (
    <div className="not-prose space-y-3" onKeyDown={onRootKeyDown}>
      <div className={cx('grid gap-3', compact ? 'grid-cols-1' : 'md:grid-cols-[13rem_minmax(0,1fr)] 2xl:grid-cols-[13rem_minmax(0,1fr)_22rem]')}>
        {!compact && (
          <aside className="hidden min-w-0 md:row-span-2 md:block 2xl:row-span-1" aria-label="Component palette">
            <div className="sticky top-2 max-h-[calc(100vh-1rem)] overflow-y-auto rounded-lg border border-line bg-surface p-2">{palette}</div>
          </aside>
        )}

        <div className="min-w-0 space-y-2">
          {/* Toolbar */}
          <div role="toolbar" aria-label="Designer tools" className="flex flex-wrap items-center gap-1.5">
            <Button className={compact ? '' : 'md:hidden'} onClick={() => setDrawer(true)} aria-label="Open component palette">＋ Components</Button>
            <Button onClick={undo} disabled={!canUndo} title="Undo (Ctrl+Z)" aria-label="Undo">↶</Button>
            <Button onClick={redo} disabled={!canRedo} title="Redo (Ctrl+Shift+Z)" aria-label="Redo">↷</Button>
            <span className="mx-1 h-5 w-px bg-line" aria-hidden />
            <Button
              onClick={() => { if (connectFrom) setConnectFrom(null); else if (selNode) { setConnectFrom(selNode.id); setRecording(false) } }}
              disabled={!selNode && !connectFrom}
              pressed={!!connectFrom}
              title="Connect the selected component to another (key C)"
            >
              ⟶ {connectFrom ? 'Cancel connect' : 'Connect from selected'}
            </Button>
            <Button variant="danger" onClick={deleteSel} disabled={!sel} title="Delete selected (Delete key)" aria-label="Delete selected">✕ Delete</Button>
            <span className="mx-1 h-5 w-px bg-line" aria-hidden />
            <Button onClick={() => zoomBy(1 / 1.2)} aria-label="Zoom out" title="Zoom out (−)">−</Button>
            <span className="w-11 text-center font-mono text-xs text-ink-3" aria-live="polite">{Math.round(vp.zoom * 100)}%</span>
            <Button onClick={() => zoomBy(1.2)} aria-label="Zoom in" title="Zoom in (+)">+</Button>
            <Button onClick={fit} title="Fit design to view (0)">Fit</Button>
            <label className="ml-1 flex items-center gap-1 text-xs text-ink-2">
              <input type="checkbox" checked={snapOn} onChange={(e) => setSnapOn(e.target.checked)} className="accent-[var(--accent)]" /> snap
            </label>
            <label className="flex items-center gap-1 text-xs text-ink-2">
              <input type="checkbox" checked={gridOn} onChange={(e) => setGridOn(e.target.checked)} className="accent-[var(--accent)]" /> grid
            </label>
            <label className="flex items-center gap-1 text-xs text-ink-2" title="Illustrative traffic (paused under reduced motion): ● request, ○ response, ■ async message, burst = call fails">
              <input type="checkbox" checked={trafficOn} onChange={(e) => setTrafficOn(e.target.checked)} className="accent-[var(--accent)]" /> live traffic
            </label>
          </div>

          {modeBanner && (
            <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-accent/50 bg-accent-soft px-3 py-1.5 text-sm text-ink">
              <span>{modeBanner}</span>
              <Button variant="ghost" onClick={() => { setConnectFrom(null); setRecording(false) }}>{recording ? 'Stop recording' : 'Cancel'}</Button>
            </div>
          )}

          <div ref={wrapRef} className="overflow-auto rounded-lg border border-line bg-surface">
            <Diagram
              design={design}
              view={view}
              prefix={prefix}
              svgRef={svgRef}
              className="block select-none"
              style={{ width: W, height: H, touchAction: 'pan-x pan-y' }}
              ariaLabel={`Design canvas with ${design.nodes.length} components and ${design.edges.length} connections. Arrow keys pan, plus and minus zoom, 0 fits. Tab moves through components and connections.`}
              selected={sel}
              highlightNodes={highlight.n}
              highlightEdges={highlight.e}
              health={health}
              hop={flow && fp.started ? fp.hop : null}
              trail={fp.started ? fp.trail : undefined}
              hopNumbers={hopNumbers}
              showGrid={gridOn}
              traffic={trafficOn && !(flow && fp.started && (fp.s.playing || fp.s.index > 0))}
              preview={preview}
              connectSource={connectFrom}
              onNodePointerDown={onNodePointerDown}
              onNodeKeyDown={onNodeKeyDown}
              onNodeFocus={(id) => { if (!connectFrom) setSel({ t: 'node', id }) }}
              onEdgePointerDown={onEdgePointerDown}
              onEdgeKeyDown={onEdgeKeyDown}
              onEdgeFocus={(id) => setSel({ t: 'edge', id })}
              onPortPointerDown={onPortPointerDown}
              onBgPointerDown={onBgPointerDown}
              onSvgKeyDown={onSvgKeyDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
            />
          </div>
          <CanvasLegend />
          <FlowPlayerBar design={design} flows={flows} activeId={activeFlow} onSelect={setActiveFlow} fp={fp} failed={failed} compact={compact} />
          {!flows.length && (
            <p className="text-xs text-ink-3">No request flows yet — open <b>Flows</b> to suggest one from the client or record your own.</p>
          )}
        </div>

        <div className={cx('min-w-0', !compact && 'md:col-start-2 2xl:col-start-3 2xl:row-start-1')}>{side}</div>
      </div>

      <p className="sr-only" aria-live="polite">{msg}</p>

      {drawer && (
        <Drawer onClose={() => setDrawer(false)}>{palette}</Drawer>
      )}
      {ghost && (
        <div className="pointer-events-none fixed z-50 flex items-center gap-1.5 rounded-md border border-accent bg-surface px-2 py-1 text-sm text-ink shadow-lg" style={{ left: ghost.x + 8, top: ghost.y + 8 }} aria-hidden>
          <KindIcon kind={ghost.kind} size={16} /> {KIND_META[ghost.kind].label}
        </div>
      )}
    </div>
  )
}

// =================================================================================
// Palette
// =================================================================================
function Palette({
  value, onPick, onAdd, handlers,
}: {
  value: ArchComponentKind
  onPick: (k: ArchComponentKind) => void
  onAdd: (k: ArchComponentKind) => void
  handlers: {
    onPointerDown: (e: PointerEvent<HTMLButtonElement>, k: ArchComponentKind) => void
    onPointerMove: (e: PointerEvent<HTMLButtonElement>) => void
    onPointerUp: (e: PointerEvent<HTMLButtonElement>) => void
  }
}) {
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2 px-1">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-ink-3">Components</h3>
      </div>
      <Button variant="primary" className="w-full" onClick={() => onAdd(value)}>
        ＋ Add {KIND_META[value].label}
      </Button>
      <p className="px-1 text-[11px] leading-snug text-ink-3">Drag onto the canvas, or pick one and press Add. Double-click adds.</p>
      <ul className="space-y-0.5" aria-label="Component kinds">
        {KINDS.map((k) => {
          const m = KIND_META[k]
          const on = k === value
          return (
            <li key={k}>
              <button
                type="button"
                aria-pressed={on}
                onClick={() => onPick(k)}
                onDoubleClick={() => onAdd(k)}
                onPointerDown={(e) => handlers.onPointerDown(e, k)}
                onPointerMove={handlers.onPointerMove}
                onPointerUp={handlers.onPointerUp}
                className={cx('flex w-full items-start gap-2 rounded-md border px-2 py-1.5 text-left', on ? 'border-accent bg-accent-soft' : 'border-transparent hover:bg-surface-2')}
                style={{ touchAction: 'pan-y' }}
                title={m.desc}
              >
                <span className="mt-0.5 shrink-0" style={{ color: CATEGORY_COLOR[m.category] }}><KindIcon kind={k} size={18} /></span>
                <span className="min-w-0">
                  <span className="block text-sm font-medium text-ink">{m.label}</span>
                  <span className="block text-[11px] leading-snug text-ink-3">{m.desc}</span>
                </span>
              </button>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

function Drawer({ children, onClose }: { children: ReactNode; onClose: () => void }) {
  const ref = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null
    ref.current?.focus()
    return () => prev?.focus?.()
  }, [])
  return (
    <div className="fixed inset-0 z-50 flex" role="dialog" aria-modal="true" aria-label="Component palette" onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose() } }}>
      <div className="h-full w-80 max-w-[88vw] overflow-y-auto border-r border-line bg-surface p-3 shadow-xl">
        <div className="mb-2 flex justify-end">
          <button ref={ref} type="button" onClick={onClose} className="min-h-8 rounded-md px-2 text-sm text-ink-2 hover:bg-surface-2 hover:text-ink">✕ Close</button>
        </div>
        {children}
      </div>
      <button type="button" aria-label="Close palette" tabIndex={-1} className="flex-1 bg-black/30" onClick={onClose} />
    </div>
  )
}

function CanvasLegend() {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-ink-3" aria-label="Legend">
      <li className="flex items-center gap-1.5"><svg width="28" height="8" aria-hidden><line x1="0" y1="4" x2="28" y2="4" stroke="var(--ink-3)" strokeWidth="1.5" /></svg> sync (caller waits)</li>
      <li className="flex items-center gap-1.5"><svg width="28" height="8" aria-hidden><line x1="0" y1="4" x2="28" y2="4" stroke="var(--ink-3)" strokeWidth="1.5" strokeDasharray="7 5" /></svg> async (message)</li>
      <li className="flex items-center gap-1.5"><span className="rounded-full bg-e-req px-1.5 font-mono text-[9px] font-bold text-white dark:text-bg">REQ</span><span className="rounded-full border border-e-req px-1.5 font-mono text-[9px] font-bold text-e-req">RES</span> request / response</li>
      <li className="flex items-center gap-1.5"><svg width="28" height="10" aria-hidden><line x1="5" y1="5" x2="28" y2="5" stroke="var(--ink-3)" strokeWidth="1.5" strokeDasharray="7 5" /><circle cx="4" cy="5" r="3" fill="var(--surface)" stroke="var(--ink-3)" strokeWidth="1.5" /></svg> pull (consumer fetches from a broker)</li>
      <li>stacked card = replicas</li>
      <li>✕ down · ! impacted · ~ degraded</li>
    </ul>
  )
}

// =================================================================================
// Inspectors
// =================================================================================
function NodeInspector({
  n, design, update, onConnect, onStartConnect, onSelectEdge, onDelete, onDuplicate,
}: {
  n: ArchNode
  design: ArchDesign
  update: (id: string, patch: Partial<ArchNode>, coalesce?: string) => void
  onConnect: (to: string) => void
  onStartConnect: () => void
  onSelectEdge: (id: string) => void
  onDelete: () => void
  onDuplicate: () => void
}) {
  const others = design.nodes.filter((x) => x.id !== n.id)
  const [target, setTarget] = useState(others[0]?.id ?? '')
  const tgt = others.some((x) => x.id === target) ? target : others[0]?.id ?? ''
  const cfg = Object.entries(n.config ?? {})
  const setCfg = (entries: [string, string | number | boolean][], coalesce?: string) => {
    const obj = Object.fromEntries(entries.filter(([k]) => k !== ''))
    update(n.id, { config: Object.keys(obj).length ? obj : undefined }, coalesce)
  }
  const outs = design.edges.filter((e) => e.from === n.id)
  const ins = design.edges.filter((e) => e.to === n.id)
  const byId = nodeById(design)
  return (
    <div className="space-y-3 text-sm">
      <div className="flex items-center gap-2">
        <span style={{ color: CATEGORY_COLOR[KIND_META[n.kind].category] }}><KindIcon kind={n.kind} size={20} /></span>
        <div>
          <div className="font-semibold text-ink">{n.label}</div>
          <div className="text-xs text-ink-3">{KIND_META[n.kind].desc}</div>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div className="col-span-2">
          <Field label="Label">{(id) => <input id={id} className={cx(inputCls, 'w-full font-sans')} value={n.label} maxLength={40} onChange={(e) => update(n.id, { label: e.target.value }, 'label:' + n.id)} />}</Field>
        </div>
        <Field label="Kind">
          {(id) => (
            <select id={id} className={cx(inputCls, 'w-full font-sans')} value={n.kind} onChange={(e) => update(n.id, { kind: e.target.value as ArchComponentKind })}>
              {KINDS.map((k) => <option key={k} value={k}>{KIND_META[k].label}</option>)}
            </select>
          )}
        </Field>
        <Field label="Replicas" hint={(n.replicas ?? 1) > 1 ? 'no longer a single instance' : 'single instance'}>
          {(id) => (
            <input id={id} type="number" min={1} max={99} className={cx(inputCls, 'w-full')} value={n.replicas ?? 1}
              onChange={(e) => { const v = Math.max(1, Math.min(99, Math.floor(Number(e.target.value) || 1))); update(n.id, { replicas: v > 1 ? v : undefined }, 'rep:' + n.id) }} />
          )}
        </Field>
      </div>

      <fieldset className="space-y-1.5">
        <legend className="mb-1 text-xs font-medium text-ink-3">Config (key → value; true/false and numbers are typed)</legend>
        {cfg.map(([k, v], i) => (
          <div key={i} className="flex items-center gap-1">
            <input aria-label={`Config key ${i + 1}`} className={cx(inputCls, 'w-[42%] min-w-0')} value={k}
              onChange={(e) => setCfg(cfg.map((x, j) => (j === i ? [e.target.value, x[1]] : x)), `cfgk:${n.id}:${i}`)} />
            <input aria-label={`Value for ${k}`} className={cx(inputCls, 'min-w-0 flex-1')} value={String(v)}
              onChange={(e) => setCfg(cfg.map((x, j) => (j === i ? [x[0], parseValue(e.target.value)] : x)), `cfgv:${n.id}:${i}`)} />
            <Button variant="ghost" aria-label={`Remove config ${k}`} onClick={() => setCfg(cfg.filter((_, j) => j !== i))}>✕</Button>
          </div>
        ))}
        <Button onClick={() => {
          let k = 'key'
          let i = 1
          while ((n.config ?? {})[k] !== undefined) k = `key${++i}`
          update(n.id, { config: { ...(n.config ?? {}), [k]: '' } })
        }}>＋ Add config</Button>
      </fieldset>

      <div className="space-y-1.5">
        <h5 className="text-xs font-medium text-ink-3">Connections</h5>
        {[...outs, ...ins].length === 0 && <p className="text-xs text-ink-3">None yet.</p>}
        <ul className="space-y-0.5">
          {[...outs, ...ins].map((e) => (
            <li key={e.id}>
              <button type="button" onClick={() => onSelectEdge(e.id)} className="w-full rounded px-1.5 py-0.5 text-left text-xs text-ink-2 hover:bg-surface-2 hover:text-ink">
                {e.from === n.id ? '→' : '←'} {byId.get(e.from === n.id ? e.to : e.from)?.label} · {PROTOCOL_LABEL[e.protocol]}{e.async ? ' · async' : ''}
              </button>
            </li>
          ))}
        </ul>
        {others.length > 0 && (
          <div className="flex flex-wrap items-end gap-1.5">
            <Field label="Connect to">
              {(id) => (
                <select id={id} className={cx(inputCls, 'max-w-[11rem] font-sans')} value={tgt} onChange={(e) => setTarget(e.target.value)}>
                  {others.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
                </select>
              )}
            </Field>
            <Button onClick={() => tgt && onConnect(tgt)}>Add connection</Button>
          </div>
        )}
      </div>

      <div className="flex flex-wrap gap-1.5 border-t border-line pt-2">
        <Button onClick={onStartConnect}>⟶ Connect by clicking</Button>
        <Button onClick={onDuplicate}>Duplicate</Button>
        <Button variant="danger" onClick={onDelete}>✕ Delete</Button>
      </div>
    </div>
  )
}

function EdgeInspector({ e, design, update, onDelete }: { e: ArchEdge; design: ArchDesign; update: (id: string, patch: Partial<ArchEdge>, coalesce?: string) => void; onDelete: () => void }) {
  const byId = nodeById(design)
  return (
    <div className="space-y-3 text-sm">
      <div className="font-semibold text-ink">{byId.get(e.from)?.label} → {byId.get(e.to)?.label}</div>
      <div className="grid grid-cols-2 gap-2">
        <Field label="From">
          {(id) => (
            <select id={id} className={cx(inputCls, 'w-full font-sans')} value={e.from} onChange={(ev) => ev.target.value !== e.to && update(e.id, { from: ev.target.value })}>
              {design.nodes.map((n) => <option key={n.id} value={n.id}>{n.label}</option>)}
            </select>
          )}
        </Field>
        <Field label="To">
          {(id) => (
            <select id={id} className={cx(inputCls, 'w-full font-sans')} value={e.to} onChange={(ev) => ev.target.value !== e.from && update(e.id, { to: ev.target.value })}>
              {design.nodes.map((n) => <option key={n.id} value={n.id}>{n.label}</option>)}
            </select>
          )}
        </Field>
      </div>
      <Button onClick={() => update(e.id, { from: e.to, to: e.from })}>⇄ Reverse direction</Button>
      <Field label="Protocol" hint={PROTOCOL_DESC[e.protocol]}>
        {(id) => (
          <select id={id} className={cx(inputCls, 'w-full font-sans')} value={e.protocol} onChange={(ev) => update(e.id, { protocol: ev.target.value as ArchProtocol })}>
            {PROTOCOLS.map((p) => <option key={p} value={p}>{PROTOCOL_LABEL[p]} — {PROTOCOL_DESC[p].split(';')[0].replace(/\.$/, '')}</option>)}
          </select>
        )}
      </Field>
      <div className="space-y-1">
        <div className="text-xs font-medium text-ink-3">Communication</div>
        <Segmented
          label="Synchronous or asynchronous"
          value={e.async ? 'async' : 'sync'}
          onChange={(v) => update(e.id, { async: v === 'async' ? true : undefined })}
          options={[{ value: 'sync', label: 'Sync — caller waits' }, { value: 'async', label: 'Async — message' }]}
        />
      </div>
      {byId.get(e.to) && BROKERS.includes(byId.get(e.to)!.kind) && (
        <div className="space-y-1">
          <div className="text-xs font-medium text-ink-3">Role of this edge into {byId.get(e.to)!.label}</div>
          <Segmented
            label="Publish or consume"
            value={e.role === 'consume' ? 'consume' : 'publish'}
            onChange={(v) => update(e.id, { role: v === 'consume' ? 'consume' : undefined, ...(v === 'consume' ? { async: true } : {}) })}
            options={[{ value: 'publish', label: 'Publish — sends messages' }, { value: 'consume', label: 'Consume — pulls messages' }]}
          />
        </div>
      )}
      <Field label="Label (optional, e.g. “OrderPlaced”, “consume”)">
        {(id) => <input id={id} className={cx(inputCls, 'w-full font-sans')} value={e.label ?? ''} maxLength={40} onChange={(ev) => update(e.id, { label: ev.target.value || undefined }, 'elabel:' + e.id)} />}
      </Field>
      <p className="text-xs text-ink-3">{describeEdge(design, e)}</p>
      <Button variant="danger" onClick={onDelete}>✕ Delete connection</Button>
    </div>
  )
}

// =================================================================================
// Flows
// =================================================================================
function FlowsPanel({
  design, flows, active, setActive, recording, setRecording, setFlow, appendHop, commit, selectedNode, announce,
}: {
  design: ArchDesign
  flows: ArchFlow[]
  active: string | null
  setActive: (id: string | null) => void
  recording: boolean
  setRecording: (v: boolean) => void
  setFlow: (id: string, fn: (f: ArchFlow) => ArchFlow, opts?: { msg?: string; coalesce?: string }) => void
  appendHop: (edgeId: string, reverse?: boolean) => void
  commit: (fn: (d: ArchDesign) => ArchDesign, opts?: { msg?: string; coalesce?: string }) => void
  selectedNode?: string
  announce: (m: string) => void
}) {
  const f = flows.find((x) => x.id === active)
  const byId = nodeById(design)
  const edges = new Map(design.edges.map((e) => [e.id, e]))
  const [hopEdge, setHopEdge] = useState(design.edges[0]?.id ?? '')
  const [hopRev, setHopRev] = useState(false)
  const [err, setErr] = useState('')
  const hopE = design.edges.some((e) => e.id === hopEdge) ? hopEdge : design.edges[0]?.id ?? ''
  const newFlow = (steps: ArchFlow['steps'] = [], name?: string) => {
    const id = uid('f', flows.map((x) => x.id))
    commit((d) => ({ ...d, flows: [...(d.flows ?? []), { id, name: name ?? `Flow ${flows.length + 1}`, steps }] }), { msg: `Created ${name ?? 'flow'}.` })
    setActive(id)
    return id
  }
  const suggest = () => {
    const start = selectedNode && byId.get(selectedNode)?.kind === 'client' ? selectedNode : undefined
    const s = suggestFlow(design, start)
    if (!s) { setErr('Add a client connected to something first: suggestions start at a client and follow its connections.'); return }
    setErr('')
    newFlow(s.steps, s.name)
  }
  const moveStep = (i: number, d: number) => f && setFlow(f.id, (ff) => {
    const st = [...ff.steps]
    const j = i + d
    if (j < 0 || j >= st.length) return ff
    ;[st[i], st[j]] = [st[j], st[i]]
    return { ...ff, steps: st }
  })
  return (
    <div className="space-y-3 text-sm">
      <p className="text-ink-2">A flow is the path one request takes: the hops in order, with responses travelling back. Play it with the controls under the canvas.</p>
      <div className="flex flex-wrap gap-1.5">
        <Button onClick={suggest} title="Follow connections from a client (select a client first to choose which)">✦ Suggest from client</Button>
        <Button onClick={() => { newFlow(); setRecording(true) }}>＋ New flow</Button>
      </div>
      {err && <Status kind="warn">{err}</Status>}
      {flows.length > 0 && (
        <ul className="space-y-0.5" aria-label="Flows">
          {flows.map((x) => (
            <li key={x.id}>
              <button type="button" aria-pressed={x.id === active} onClick={() => setActive(x.id)} className={cx('w-full rounded-md border px-2 py-1 text-left', x.id === active ? 'border-accent bg-accent-soft text-ink' : 'border-transparent text-ink-2 hover:bg-surface-2')}>
                {x.name} <span className="text-xs text-ink-3">· {x.steps.length} hops</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {f && (
        <div className="space-y-2 border-t border-line pt-2">
          <Field label="Flow name">{(id) => <input id={id} className={cx(inputCls, 'w-full font-sans')} value={f.name} maxLength={50} onChange={(e) => setFlow(f.id, (ff) => ({ ...ff, name: e.target.value }), { coalesce: 'fname:' + f.id })} />}</Field>
          <div className="flex flex-wrap gap-1.5">
            <Button pressed={recording} onClick={() => setRecording(!recording)}>{recording ? '■ Stop recording' : '● Record by clicking edges'}</Button>
            <Button onClick={() => { const id = newFlow(f.steps.map((s) => ({ ...s })), f.name + ' copy'); announce('Duplicated flow.'); void id }}>Duplicate</Button>
            <Button variant="danger" onClick={() => { commit((d) => ({ ...d, flows: (d.flows ?? []).filter((x) => x.id !== f.id) }), { msg: `Deleted flow ${f.name}.` }); setRecording(false) }}>✕ Delete flow</Button>
          </div>
          {design.edges.length > 0 && (
            <div className="flex flex-wrap items-end gap-1.5">
              <Field label="Add hop">
                {(id) => (
                  <select id={id} className={cx(inputCls, 'max-w-[13rem] font-sans')} value={hopE} onChange={(e) => setHopEdge(e.target.value)}>
                    {design.edges.map((e) => <option key={e.id} value={e.id}>{byId.get(e.from)?.label} → {byId.get(e.to)?.label} ({PROTOCOL_LABEL[e.protocol]})</option>)}
                  </select>
                )}
              </Field>
              <label className="flex min-h-8 items-center gap-1 text-xs text-ink-2"><input type="checkbox" checked={hopRev} onChange={(e) => setHopRev(e.target.checked)} className="accent-[var(--accent)]" /> response</label>
              <Button onClick={() => hopE && appendHop(hopE, hopRev)}>Add</Button>
            </div>
          )}
          {f.steps.length === 0 ? (
            <p className="text-xs text-ink-3">No hops yet. Turn on recording and click connections on the canvas, or use “Add hop”.</p>
          ) : (
            <ol className="space-y-1.5">
              {f.steps.map((s, i) => {
                const e = edges.get(s.edge)
                const a = e ? byId.get(s.reverse ? e.to : e.from)?.label : '?'
                const b = e ? byId.get(s.reverse ? e.from : e.to)?.label : '?'
                return (
                  <li key={i} className="rounded-md border border-line p-1.5">
                    <div className="flex flex-wrap items-center gap-1">
                      <span className="font-mono text-xs text-ink-3">{i + 1}.</span>
                      <span className={cx('rounded px-1 font-mono text-[10px] font-bold', s.reverse ? 'border border-e-req text-e-req' : 'bg-e-req text-white dark:text-bg')}>{s.reverse ? 'RES' : 'REQ'}</span>
                      <span className="min-w-[9rem] flex-1 text-xs text-ink">{e ? `${a} → ${b} · ${PROTOCOL_LABEL[e.protocol]}${e.async ? ' · async' : ''}` : `missing edge ${s.edge}`}</span>
                      <label className="flex items-center gap-1 text-[11px] text-ink-3">
                        <input type="checkbox" checked={!!s.reverse} onChange={(ev) => setFlow(f.id, (ff) => ({ ...ff, steps: ff.steps.map((x, j) => (j === i ? { ...x, reverse: ev.target.checked || undefined } : x)) }))} className="accent-[var(--accent)]" />
                        response
                      </label>
                      <Button variant="ghost" className="min-h-6 px-1" aria-label={`Move hop ${i + 1} up`} disabled={i === 0} onClick={() => moveStep(i, -1)}>↑</Button>
                      <Button variant="ghost" className="min-h-6 px-1" aria-label={`Move hop ${i + 1} down`} disabled={i === f.steps.length - 1} onClick={() => moveStep(i, 1)}>↓</Button>
                      <Button variant="ghost" className="min-h-6 px-1" aria-label={`Remove hop ${i + 1}`} onClick={() => setFlow(f.id, (ff) => ({ ...ff, steps: ff.steps.filter((_, j) => j !== i) }))}>✕</Button>
                    </div>
                    <input
                      aria-label={`Note for hop ${i + 1}`}
                      placeholder="note (optional)"
                      className={cx(inputCls, 'mt-1 min-h-7 w-full font-sans text-xs')}
                      value={s.note ?? ''}
                      onChange={(ev) => setFlow(f.id, (ff) => ({ ...ff, steps: ff.steps.map((x, j) => (j === i ? { ...x, note: ev.target.value || undefined } : x)) }), { coalesce: `note:${f.id}:${i}` })}
                    />
                  </li>
                )
              })}
            </ol>
          )}
        </div>
      )}
    </div>
  )
}

// =================================================================================
// File: library, templates, import/export
// =================================================================================
function FilePanel({ design, load }: { design: ArchDesign; load: (d: ArchDesign, msg: string) => void }) {
  const [lib, setLib] = useState<LibItem[]>(() => loadLibrary())
  const [current, setCurrent] = useState<string | null>(null)
  const [name, setName] = useState('My architecture')
  const [renaming, setRenaming] = useState<string | null>(null)
  const [renameText, setRenameText] = useState('')
  const [confirmDel, setConfirmDel] = useState<string | null>(null)
  const [paste, setPaste] = useState('')
  const [status, setStatus] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const persist = (items: LibItem[]) => {
    setLib(items)
    if (!saveLibrary(items)) setStatus({ kind: 'err', text: 'Could not write to browser storage (full or disabled).' })
  }
  const cur = lib.find((x) => x.id === current)
  const exportName = cur?.name ?? name
  const doImport = (text: string) => {
    const r = parseDesign(text)
    if (r.error || !r.design) { setStatus({ kind: 'err', text: r.error ?? 'Import failed.' }); return }
    load(r.design, `Imported ${r.design.nodes.length} components. Undo restores the previous design.`)
    setStatus({ kind: 'ok', text: `Imported ${r.design.nodes.length} components, ${r.design.edges.length} connections, ${r.design.flows?.length ?? 0} flows.` })
    setPaste('')
  }
  return (
    <div className="space-y-4 text-sm">
      {status && <Status kind={status.kind}>{status.text}</Status>}

      <section className="space-y-2">
        <h4 className="text-xs font-semibold uppercase tracking-wide text-ink-3">Saved designs (this browser)</h4>
        {cur && (
          <Button variant="primary" onClick={() => { persist(lib.map((x) => (x.id === cur.id ? { ...x, design, updated: Date.now() } : x))); setStatus({ kind: 'ok', text: `Saved “${cur.name}”.` }) }}>
            Save changes to “{cur.name}”
          </Button>
        )}
        <div className="flex flex-wrap items-end gap-1.5">
          <Field label="Name">{(id) => <input id={id} className={cx(inputCls, 'w-44 font-sans')} value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />}</Field>
          <Button onClick={() => {
            const item: LibItem = { id: 'd' + Date.now().toString(36), name: name.trim() || 'Untitled', updated: Date.now(), design }
            persist([item, ...lib])
            setCurrent(item.id)
            setStatus({ kind: 'ok', text: `Saved as “${item.name}”.` })
          }}>Save as new</Button>
        </div>
        {lib.length === 0 ? <p className="text-xs text-ink-3">No saved designs yet.</p> : (
          <ul className="space-y-1">
            {lib.map((x) => (
              <li key={x.id} className={cx('rounded-md border p-2', x.id === current ? 'border-accent' : 'border-line')}>
                {renaming === x.id ? (
                  <form className="flex gap-1" onSubmit={(e) => { e.preventDefault(); persist(lib.map((y) => (y.id === x.id ? { ...y, name: renameText.trim() || y.name } : y))); setRenaming(null) }}>
                    <input aria-label="New name" autoFocus className={cx(inputCls, 'min-w-0 flex-1 font-sans')} value={renameText} onChange={(e) => setRenameText(e.target.value)} />
                    <Button type="submit">OK</Button>
                    <Button variant="ghost" onClick={() => setRenaming(null)}>Cancel</Button>
                  </form>
                ) : (
                  <>
                    <div className="font-medium text-ink">{x.name}{x.id === current && <span className="ml-1 text-xs font-normal text-accent">(open)</span>}</div>
                    <div className="text-[11px] text-ink-3">{x.design.nodes.length} components · {new Date(x.updated).toLocaleString()}</div>
                    <div className="mt-1 flex flex-wrap gap-1">
                      <Button onClick={() => { load(x.design, `Loaded “${x.name}”. Undo restores the previous design.`); setCurrent(x.id) }}>Load</Button>
                      <Button variant="ghost" onClick={() => { setRenaming(x.id); setRenameText(x.name) }}>Rename</Button>
                      <Button variant="ghost" onClick={() => persist([{ ...x, id: 'd' + Date.now().toString(36), name: x.name + ' copy', updated: Date.now() }, ...lib])}>Duplicate</Button>
                      {confirmDel === x.id ? (
                        <>
                          <Button variant="danger" onClick={() => { persist(lib.filter((y) => y.id !== x.id)); if (current === x.id) setCurrent(null); setConfirmDel(null) }}>Confirm delete</Button>
                          <Button variant="ghost" onClick={() => setConfirmDel(null)}>Keep</Button>
                        </>
                      ) : (
                        <Button variant="ghost" onClick={() => setConfirmDel(x.id)}>Delete</Button>
                      )}
                    </div>
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-2">
        <h4 className="text-xs font-semibold uppercase tracking-wide text-ink-3">Start from a template</h4>
        <ul className="space-y-1.5">
          {archTemplates.map((t) => (
            <li key={t.id} className="rounded-md border border-line p-2">
              <div className="font-medium text-ink">{t.name}</div>
              <p className="text-xs text-ink-3">{t.description}</p>
              <Button className="mt-1" onClick={() => { load(structuredClone(t.design), `Loaded template “${t.name}”. Undo restores your previous design.`); setCurrent(null); setName(t.name) }}>Use template</Button>
            </li>
          ))}
          <li><Button variant="ghost" onClick={() => { load({ nodes: [], edges: [], flows: [] }, 'Cleared the canvas. Undo restores it.'); setCurrent(null) }}>Start empty</Button></li>
        </ul>
      </section>

      <section className="space-y-2">
        <h4 className="text-xs font-semibold uppercase tracking-wide text-ink-3">Export</h4>
        <div className="flex flex-wrap gap-1.5">
          <Button onClick={() => exportJson(design, exportName)}>JSON</Button>
          <Button onClick={() => exportSvg(design, exportName)} disabled={!design.nodes.length}>SVG</Button>
          <Button onClick={() => exportPng(design, exportName).catch((e: Error) => setStatus({ kind: 'err', text: e.message }))} disabled={!design.nodes.length}>PNG</Button>
        </div>
        <p className="text-[11px] text-ink-3">SVG/PNG use the current light/dark colors.</p>
      </section>

      <section className="space-y-2">
        <h4 className="text-xs font-semibold uppercase tracking-wide text-ink-3">Import JSON</h4>
        <input ref={fileRef} type="file" accept="application/json,.json" className="block w-full text-xs text-ink-2 file:mr-2 file:rounded-md file:border file:border-line file:bg-surface file:px-2 file:py-1 file:text-ink-2"
          aria-label="Import a design JSON file"
          onChange={async (e) => { const f = e.target.files?.[0]; if (f) doImport(await f.text()); if (fileRef.current) fileRef.current.value = '' }} />
        <Field label="…or paste JSON">{(id) => <textarea id={id} rows={3} className={cx(inputCls, 'w-full text-xs')} value={paste} onChange={(e) => setPaste(e.target.value)} spellCheck={false} />}</Field>
        <Button onClick={() => doImport(paste)} disabled={!paste.trim()}>Import pasted JSON</Button>
      </section>
    </div>
  )
}
