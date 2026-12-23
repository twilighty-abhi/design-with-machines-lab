/**
 * GcViz — roots, heap objects and references; tri-color mark then sweep.
 * Conceptual model of Go's concurrent mark-sweep collector (labeled).
 */
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { GcVizProps } from '../types/viz.ts'
import { Legend, StepControls, VizFrame, useStepper } from './kit.tsx'
import { Button, GoCode, ModelNote, PanelTitle, Status, cx, noLig } from './b/ui.tsx'

type Color = 'white' | 'grey' | 'black'
interface Node {
  id: string
  label: string
  /** bytes */
  size: number
  root?: 'global' | 'stack'
}
interface Edge {
  from: string
  to: string
  label?: string
}
interface World {
  nodes: Node[]
  edges: Edge[]
}
interface GcStep {
  colors: Record<string, Color>
  scanning?: string
  roots?: boolean
  freed?: string[]
  note: string
}

const PRESETS: Record<NonNullable<GcVizProps['preset']>, { world: World; code: string; intro: string }> = {
  basic: {
    world: {
      nodes: [
        { id: 'g', label: 'global cfg', size: 0, root: 'global' },
        { id: 's', label: 'main stack', size: 0, root: 'stack' },
        { id: 'A', label: 'Config', size: 64 },
        { id: 'B', label: 'Node', size: 32 },
        { id: 'C', label: 'Node', size: 32 },
        { id: 'D', label: 'Node', size: 32 },
        { id: 'E', label: '[]byte', size: 256 },
      ],
      edges: [
        { from: 'g', to: 'A' },
        { from: 's', to: 'B', label: 'head' },
        { from: 'B', to: 'C', label: 'next' },
        { from: 'D', to: 'E', label: 'buf' },
      ],
    },
    code: `var cfg = &Config{}       // global root → A\n\nfunc main() {\n\thead := &Node{}          // stack root → B\n\thead.next = &Node{}     // B → C\n\td := &Node{buf: make([]byte, 256)} // D → E\n\td = nil                 // D, E now unreachable\n\truntime.GC()\n}`,
    intro: 'D and E are still on the heap but nothing reachable points to them.',
  },
  cycle: {
    world: {
      nodes: [
        { id: 's', label: 'main stack', size: 0, root: 'stack' },
        { id: 'A', label: 'Node', size: 32 },
        { id: 'X', label: 'Node', size: 32 },
        { id: 'Y', label: 'Node', size: 32 },
      ],
      edges: [
        { from: 's', to: 'A', label: 'a' },
        { from: 'X', to: 'Y', label: 'next' },
        { from: 'Y', to: 'X', label: 'next' },
      ],
    },
    code: `type Node struct{ next *Node }\n\nfunc main() {\n\ta := &Node{}\n\tx, y := &Node{}, &Node{}\n\tx.next, y.next = y, x  // a cycle\n\tx, y = nil, nil        // cycle unreachable\n\truntime.GC()           // X and Y are freed\n\t_ = a\n}`,
    intro: 'X and Y point to each other (each has 1 incoming reference), but no root reaches them. Reference counting would leak them; a tracing GC frees them.',
  },
  'slice-leak': {
    world: {
      nodes: [
        { id: 'g', label: 'global keep', size: 0, root: 'global' },
        { id: 's', label: 'load() stack', size: 0, root: 'stack' },
        { id: 'A', label: '[1<<20]byte', size: 1 << 20 },
      ],
      edges: [
        { from: 's', to: 'A', label: 'data' },
        { from: 'g', to: 'A', label: 'keep = data[:3]' },
      ],
    },
    code: `var keep []byte\n\nfunc load() {\n\tdata := readFile() // 1 MiB\n\tkeep = data[:3]    // ✕ shares the 1 MiB array\n}\n\n// fix: copy the bytes you need\nfunc loadFixed() {\n\tdata := readFile()\n\tkeep = make([]byte, 3)\n\tcopy(keep, data[:3]) // ✓ only 3 bytes stay live\n}`,
    intro: 'keep is a 3-byte slice, but a slice is a pointer into its backing array, so the whole 1 MiB array stays reachable.',
  },
}

function fmtBytes(n: number) {
  if (n >= 1 << 20) return (n / (1 << 20)).toFixed(n % (1 << 20) ? 2 : 0) + ' MiB'
  if (n >= 1024) return (n / 1024).toFixed(1) + ' KiB'
  return n + ' B'
}

function computeGc(w: World): GcStep[] {
  const objs = w.nodes.filter((n) => !n.root)
  const colors: Record<string, Color> = Object.fromEntries(objs.map((o) => [o.id, 'white' as Color]))
  const steps: GcStep[] = [{ colors: { ...colors }, note: 'Cycle starts: every heap object is white (not yet known to be live). The write barrier is switched on (brief stop-the-world).' }]
  const grey: string[] = []
  for (const e of w.edges) {
    const from = w.nodes.find((n) => n.id === e.from)
    if (from?.root && colors[e.to] === 'white') {
      colors[e.to] = 'grey'
      grey.push(e.to)
    }
  }
  steps.push({ colors: { ...colors }, roots: true, note: grey.length ? `Scan roots (globals, goroutine stacks): ${grey.join(', ')} ${grey.length > 1 ? 'are' : 'is'} directly referenced → grey (found, children not scanned yet).` : 'Scan roots: no root references any heap object.' })
  while (grey.length) {
    const id = grey.shift()!
    const found: string[] = []
    for (const e of w.edges) if (e.from === id && colors[e.to] === 'white') {
      colors[e.to] = 'grey'
      grey.push(e.to)
      found.push(e.to)
    }
    colors[id] = 'black'
    steps.push({ colors: { ...colors }, scanning: id, note: `Scan ${id}: ${found.length ? `shades ${found.join(', ')} grey` : 'no white children'}; ${id} → black (live, fully scanned).` })
  }
  const white = objs.filter((o) => colors[o.id] === 'white').map((o) => o.id)
  steps.push({ colors: { ...colors }, note: `Mark done: no grey objects left. Black = live; white = unreachable (${white.length ? white.join(', ') : 'none'}).` })
  steps.push({ colors: { ...colors }, freed: white, note: white.length ? `Sweep: free ${white.join(', ')} (${fmtBytes(white.reduce((s, id) => s + (w.nodes.find((n) => n.id === id)?.size ?? 0), 0))}). Their memory can be reused for new allocations.` : 'Sweep: nothing to free.' })
  return steps
}

/** Point where a line from (fx,fy) to rect center hits the rect border. */
function clip(cx0: number, cy0: number, hw: number, hh: number, fx: number, fy: number) {
  const dx = fx - cx0
  const dy = fy - cy0
  if (!dx && !dy) return [cx0, cy0]
  const s = Math.min(Math.abs(hw / (dx || 1e-9)), Math.abs(hh / (dy || 1e-9)))
  return [cx0 + dx * s, cy0 + dy * s]
}

export default function GcViz({ preset = 'basic' }: GcVizProps) {
  const P = PRESETS[preset] ?? PRESETS.basic
  const [world, setWorld] = useState<World>(P.world)
  const [from, setFrom] = useState<string>('')
  const [to, setTo] = useState<string>('')
  const [gc, setGc] = useState<GcStep[] | null>(null)
  const [msg, setMsg] = useState<string>('')
  const [fixed, setFixed] = useState(false)
  const nextId = useRef(0)
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '')
  const arrowId = 'gc-arrow' + uid
  const hatchId = 'gc-hatch' + uid
  const wrap = useRef<HTMLDivElement>(null)
  const [narrow, setNarrow] = useState(false)

  useEffect(() => {
    const el = wrap.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setNarrow(e.contentRect.width < 560))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const s = useStepper(gc?.length ?? 0, 1100)
  const step = gc ? gc[Math.min(s.index, gc.length - 1)] : null
  const running = !!gc

  const roots = world.nodes.filter((n) => n.root)
  const objs = world.nodes.filter((n) => !n.root)

  // Layout
  const L = useMemo(() => {
    const pos: Record<string, { x: number; y: number; w: number; h: number }> = {}
    if (narrow) {
      const W = 380
      roots.forEach((r, i) => (pos[r.id] = { x: (W / (roots.length + 1)) * (i + 1), y: 44, w: 108, h: 40 }))
      const cols = 3
      objs.forEach((o, i) => (pos[o.id] = { x: 64 + (i % cols) * 126, y: 140 + Math.floor(i / cols) * 92, w: 96, h: 52 }))
      const rows = Math.ceil(objs.length / cols) || 1
      return { pos, W, H: 140 + rows * 92 - 20 }
    }
    const W = 600
    roots.forEach((r, i) => (pos[r.id] = { x: 76, y: 66 + i * 100, w: 120, h: 44 }))
    const cols = 3
    objs.forEach((o, i) => (pos[o.id] = { x: 260 + (i % cols) * 140, y: 66 + Math.floor(i / cols) * 100, w: 104, h: 54 }))
    const rows = Math.max(Math.ceil(objs.length / cols), roots.length)
    return { pos, W, H: Math.max(150, 66 + rows * 100 - 30) }
  }, [narrow, roots, objs])

  const reachable = useMemo(() => {
    const seen = new Set<string>()
    const q = roots.map((r) => r.id)
    while (q.length) {
      const id = q.pop()!
      for (const e of world.edges) if (e.from === id && !seen.has(e.to)) {
        seen.add(e.to)
        q.push(e.to)
      }
    }
    return seen
  }, [world, roots])
  const inRefs = (id: string) => world.edges.filter((e) => e.to === id).length
  const heapBytes = objs.reduce((n, o) => n + o.size, 0)
  const nameOf = (id: string) => {
    const n = world.nodes.find((x) => x.id === id)
    return n ? (n.root ? n.label : `${n.id} (${n.label})`) : id
  }

  function clickNode(id: string) {
    if (running) return
    const isRoot = !!world.nodes.find((n) => n.id === id)?.root
    if (!from || (from && to) || id === from) {
      setFrom(id)
      setTo('')
    } else if (!isRoot) setTo(id)
    else {
      setFrom(id)
      setTo('')
    }
  }
  function addRef() {
    if (!from || !to || from === to) return
    if (world.edges.some((e) => e.from === from && e.to === to)) {
      setMsg(`${nameOf(from)} already references ${to}.`)
      return
    }
    setWorld((w) => ({ ...w, edges: [...w.edges, { from, to }] }))
    setMsg(`Added reference ${nameOf(from)} → ${to}.`)
    setTo('')
  }
  function removeEdge(e: Edge) {
    setWorld((w) => ({ ...w, edges: w.edges.filter((x) => x !== e) }))
    setMsg(`Removed reference ${nameOf(e.from)} → ${e.to} (like setting the pointer to nil).`)
  }
  function allocate() {
    const letters = 'FGHIJKLMNOPQRSTUVWZ'
    let id = ''
    do id = letters[nextId.current++ % letters.length] + (nextId.current > letters.length ? String(Math.floor(nextId.current / letters.length)) : '')
    while (world.nodes.some((n) => n.id === id))
    if (objs.length >= 12) {
      setMsg('This demo holds at most 12 heap objects. Run GC or reset.')
      return
    }
    const src = from || roots.find((r) => r.root === 'stack')?.id || roots[0]?.id
    setWorld((w) => ({ nodes: [...w.nodes, { id, label: 'Node', size: 32 }], edges: src ? [...w.edges, { from: src, to: id }] : w.edges }))
    setMsg(`new(Node) → ${id}, referenced by ${src ? nameOf(src) : 'nothing'}.`)
  }
  function dropRoot(id: string) {
    setWorld((w) => ({ ...w, edges: w.edges.filter((e) => e.from !== id) }))
    const n = world.nodes.find((x) => x.id === id)
    setMsg(n?.root === 'stack' ? `${n.label}: the function returned / variables went out of scope, so its references are gone.` : `${n?.label} set to nil.`)
  }
  function applyFix() {
    setWorld((w) => ({
      nodes: [...w.nodes, { id: 'B', label: '[3]byte', size: 3 }],
      edges: [...w.edges.filter((e) => !(e.from === 'g' && e.to === 'A')), { from: 'g', to: 'B', label: 'keep (copy)' }],
    }))
    setFixed(true)
    setMsg('keep = make([]byte, 3); copy(keep, data[:3]) — keep now points at its own 3-byte array.')
  }
  function runGc() {
    setGc(computeGc(world))
    setFrom('')
    setTo('')
    setMsg('')
    s.setIndex(0)
    s.setPlaying(true)
  }
  function finishGc() {
    const freed = new Set(gc?.[gc.length - 1].freed ?? [])
    setWorld((w) => ({ nodes: w.nodes.filter((n) => !freed.has(n.id)), edges: w.edges.filter((e) => !freed.has(e.from) && !freed.has(e.to)) }))
    setGc(null)
    setMsg(freed.size ? `Freed ${[...freed].join(', ')}.` : 'Nothing was freed.')
  }
  function reset() {
    setWorld(P.world)
    setGc(null)
    setFrom('')
    setTo('')
    setFixed(false)
    setMsg('')
  }

  const atEnd = gc && s.index >= gc.length - 1
  const colorOf = (id: string): Color | null => (step ? step.colors[id] ?? null : null)

  return (
    <VizFrame
      title="Garbage collection: reachability, tri-color mark & sweep"
      fidelity="model"
      fidelityNote="Conceptual model. Reachability (what gets freed) is exact; the real collector marks concurrently with your program, in parallel, with write barriers."
      toolbar={<Button variant="ghost" onClick={reset}>⟲ <span className="sr-only sm:not-sr-only">Reset</span></Button>}
    >
      <div className="space-y-4" style={noLig}>
        <p className="text-sm text-ink-2">{P.intro}</p>

        {/* Toolbar */}
        <div className="flex flex-wrap items-end gap-2">
          <Button variant="primary" onClick={runGc} disabled={running}>Run GC ▶</Button>
          <Button onClick={allocate} disabled={running} title="Allocate a new object referenced by the selected source (or the stack)">+ allocate object</Button>
          {preset === 'slice-leak' && (
            <>
              <Button onClick={() => dropRoot('s')} disabled={running || !world.edges.some((e) => e.from === 's')}>load() returns</Button>
              <Button onClick={applyFix} disabled={running || fixed}>apply copy() fix</Button>
            </>
          )}
          <span className="ml-auto font-mono text-xs text-ink-2">heap: {objs.length} objects · {fmtBytes(heapBytes)}</span>
        </div>

        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,20rem)]">
          <div className="min-w-0 space-y-3">
            <div ref={wrap} className="rounded-lg border border-line bg-surface-2/30">
              <svg viewBox={`0 0 ${L.W} ${L.H}`} className="mx-auto block h-auto w-full max-w-[640px]" role="group" aria-label="Heap graph: roots and objects">
                <defs>
                  <marker id={arrowId} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                    <path d="M0 0L10 5L0 10z" fill="var(--e-ptr)" />
                  </marker>
                  <pattern id={hatchId} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                    <rect width="6" height="6" fill="var(--surface-2)" />
                    <line x1="0" y1="0" x2="0" y2="6" stroke="var(--ink-3)" strokeWidth="2" />
                  </pattern>
                </defs>
                {/* Edges */}
                {world.edges.map((e, i) => {
                  const a = L.pos[e.from]
                  const b = L.pos[e.to]
                  if (!a || !b) return null
                  const rev = world.edges.some((x) => x.from === e.to && x.to === e.from)
                  const dx = b.x - a.x
                  const dy = b.y - a.y
                  const len = Math.hypot(dx, dy) || 1
                  const px = -dy / len
                  const py = dx / len
                  // Bend the edge if a straight line would cross another node.
                  const hits = world.nodes.some((n) => {
                    if (n.id === e.from || n.id === e.to) return false
                    const r = L.pos[n.id]
                    if (!r) return false
                    for (let t = 0.1; t <= 0.9; t += 0.05) {
                      const sx = a.x + dx * t
                      const sy = a.y + dy * t
                      if (Math.abs(sx - r.x) < r.w / 2 + 4 && Math.abs(sy - r.y) < r.h / 2 + 4) return true
                    }
                    return false
                  })
                  const bend = (hits ? 62 : 0) + (rev ? 14 : 0)
                  const sgn = dx < 0 || (dx === 0 && dy < 0) ? 1 : -1
                  const cxp = (a.x + b.x) / 2 + px * bend * sgn
                  const cyp = (a.y + b.y) / 2 + py * bend * sgn
                  const [x1, y1] = clip(a.x, a.y, a.w / 2, a.h / 2, cxp, cyp)
                  const [x2, y2] = clip(b.x, b.y, b.w / 2 + 2, b.h / 2 + 2, cxp, cyp)
                  const mx = 0.25 * x1 + 0.5 * cxp + 0.25 * x2
                  const my = 0.25 * y1 + 0.5 * cyp + 0.25 * y2
                  const freedEdge = step?.freed?.some((f) => f === e.from || f === e.to)
                  return (
                    <g key={i} opacity={freedEdge ? 0.25 : 1}>
                      <path d={`M${x1} ${y1} Q${cxp} ${cyp} ${x2} ${y2}`} fill="none" stroke="var(--e-ptr)" strokeWidth="1.6" markerEnd={`url(#${arrowId})`} />
                      {e.label && (
                        <text x={mx} y={my - 5} textAnchor="middle" fontSize="10" fill="var(--ink-2)" className="font-mono" style={{ paintOrder: 'stroke', stroke: 'var(--surface)', strokeWidth: 3 }}>
                          {e.label}
                        </text>
                      )}
                    </g>
                  )
                })}
                {/* Nodes */}
                {world.nodes.map((n) => {
                  const p = L.pos[n.id]
                  if (!p) return null
                  const sel = n.id === from || n.id === to
                  const c = colorOf(n.id)
                  const freed = step?.freed?.includes(n.id)
                  const scanning = step?.scanning === n.id
                  const x = p.x - p.w / 2
                  const y = p.y - p.h / 2
                  const fill = n.root ? 'var(--surface)' : c === 'black' ? '#000' : c === 'grey' ? `url(#${hatchId})` : 'var(--surface)'
                  const txt = c === 'black' && !n.root ? '#fff' : 'var(--ink)'
                  const stateLabel = n.root ? (n.root === 'global' ? 'root · global' : 'root · stack') : freed ? 'freed' : c ? c : reachable.has(n.id) ? 'reachable' : 'unreachable'
                  return (
                    <g
                      key={n.id}
                      role="button"
                      tabIndex={running ? -1 : 0}
                      aria-label={`${nameOf(n.id)}, ${stateLabel}${n.size ? ', ' + fmtBytes(n.size) : ''}${sel ? (n.id === from ? ', selected as source' : ', selected as target') : ''}`}
                      aria-pressed={sel}
                      onClick={() => clickNode(n.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault()
                          clickNode(n.id)
                        }
                      }}
                      className={cx('outline-none', !running && 'cursor-pointer', '[&:focus-visible>rect.focus]:stroke-[var(--accent)]')}
                      opacity={freed ? 0.35 : 1}
                      style={{ transition: 'opacity 400ms' }}
                    >
                      <rect className="focus" x={x - 5} y={y - 5} width={p.w + 10} height={p.h + 10} rx="10" fill="none" stroke={sel ? 'var(--accent)' : 'transparent'} strokeWidth="2" strokeDasharray={n.id === to ? '4 3' : undefined} />
                      {n.root ? (
                        <>
                          <rect x={x} y={y} width={p.w} height={p.h} rx="6" fill={fill} stroke={n.root === 'stack' ? 'var(--e-gor)' : 'var(--e-var)'} strokeWidth="2" />
                          <rect x={x} y={y} width="6" height={p.h} rx="3" fill={n.root === 'stack' ? 'var(--e-gor)' : 'var(--e-var)'} />
                        </>
                      ) : (
                        <rect
                          x={x}
                          y={y}
                          width={p.w}
                          height={p.h}
                          rx="6"
                          fill={fill}
                          stroke={scanning ? 'var(--accent)' : c === 'black' ? 'var(--ink-2)' : 'var(--e-heap)'}
                          strokeWidth={scanning ? 3 : 1.6}
                          strokeDasharray={c === 'black' || c === 'grey' ? undefined : '5 3'}
                          style={{ transition: 'fill 300ms, stroke 300ms' }}
                        />
                      )}
                      <text x={p.x + (n.root ? 3 : 0)} y={p.y - (n.root ? 2 : 8)} textAnchor="middle" fontSize="12" fontWeight="600" fill={txt} className="font-mono" style={c === 'grey' ? { paintOrder: 'stroke', stroke: 'var(--surface)', strokeWidth: 3 } : undefined}>
                        {n.root ? n.label : `${n.id} ${n.label.length > 12 ? n.label.slice(0, 11) + '…' : n.label}`}
                      </text>
                      <text x={p.x + (n.root ? 3 : 0)} y={p.y + (n.root ? 12 : 6)} textAnchor="middle" fontSize="10" fill={txt} style={c === 'grey' ? { paintOrder: 'stroke', stroke: 'var(--surface)', strokeWidth: 3 } : undefined}>
                        {n.root ? (n.root === 'global' ? 'root: global' : 'root: stack') : fmtBytes(n.size)}
                      </text>
                      {!n.root && (
                        <text x={p.x} y={p.y + 19} textAnchor="middle" fontSize="10" fontWeight="600" fill={txt} style={c === 'grey' ? { paintOrder: 'stroke', stroke: 'var(--surface)', strokeWidth: 3 } : undefined}>
                          {freed ? '✕ freed' : c ? (c === 'black' ? '■ black' : c === 'grey' ? '▨ grey' : '□ white') : `${inRefs(n.id)} in-ref${inRefs(n.id) === 1 ? '' : 's'}`}
                        </text>
                      )}
                    </g>
                  )
                })}
              </svg>
            </div>

            {running ? (
              <div className="space-y-2">
                <StepControls s={s} label="GC steps" />
                {step && <Status kind={step.freed ? (step.freed.length ? 'warn' : 'ok') : 'info'}><span aria-live="polite">{step.note}</span></Status>}
                <div className="flex flex-wrap gap-2">
                  <Button variant="primary" onClick={finishGc} disabled={!atEnd}>Finish cycle (apply sweep)</Button>
                  <Button variant="ghost" onClick={() => setGc(null)}>Cancel</Button>
                </div>
              </div>
            ) : (
              msg && <Status kind="info"><span aria-live="polite">{msg}</span></Status>
            )}
          </div>

          {/* Side panel: editing + code */}
          <div className="min-w-0 space-y-3">
            {!running && (
              <div className="rounded-lg border border-line p-3">
                <PanelTitle>Edit references</PanelTitle>
                <p className="mb-2 text-xs text-ink-3">Click (or focus + Enter) a source node, then a target object. Or use the menus.</p>
                <div className="flex flex-wrap items-end gap-2">
                  <label className="flex flex-col gap-1 text-xs text-ink-3">
                    from
                    <select value={from} onChange={(e) => setFrom(e.target.value)} className="min-h-8 rounded-md border border-line bg-surface px-1.5 font-mono text-xs text-ink">
                      <option value="">—</option>
                      {world.nodes.map((n) => <option key={n.id} value={n.id}>{nameOf(n.id)}</option>)}
                    </select>
                  </label>
                  <label className="flex flex-col gap-1 text-xs text-ink-3">
                    to
                    <select value={to} onChange={(e) => setTo(e.target.value)} className="min-h-8 rounded-md border border-line bg-surface px-1.5 font-mono text-xs text-ink">
                      <option value="">—</option>
                      {objs.filter((o) => o.id !== from).map((n) => <option key={n.id} value={n.id}>{nameOf(n.id)}</option>)}
                    </select>
                  </label>
                  <Button onClick={addRef} disabled={!from || !to}>+ ref</Button>
                </div>
                {from && world.nodes.find((n) => n.id === from)?.root && (
                  <Button className="mt-2" variant="danger" onClick={() => dropRoot(from)} disabled={!world.edges.some((e) => e.from === from)}>
                    drop root refs ({nameOf(from)})
                  </Button>
                )}
                <ul className="mt-3 space-y-1" aria-label="References">
                  {world.edges.map((e, i) => (
                    <li key={i} className="flex items-center justify-between gap-2 font-mono text-xs text-ink-2">
                      <span className="truncate">{nameOf(e.from)} → {e.to}{e.label ? ` (${e.label})` : ''}</span>
                      <button type="button" onClick={() => removeEdge(e)} className="shrink-0 rounded border border-line px-1.5 text-ink-3 hover:border-err hover:text-err" aria-label={`Remove reference ${nameOf(e.from)} to ${e.to}`}>
                        ✕
                      </button>
                    </li>
                  ))}
                  {world.edges.length === 0 && <li className="text-xs text-ink-3">No references.</li>}
                </ul>
              </div>
            )}
            <GoCode code={P.code} label="Go" />
          </div>
        </div>

        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-2" aria-label="Mark colors">
          <li className="flex items-center gap-1.5"><svg width="16" height="12" aria-hidden><rect x="1" y="1" width="14" height="10" rx="2" fill="var(--surface)" stroke="var(--e-heap)" strokeDasharray="3 2" /></svg>□ white: not reached (yet)</li>
          <li className="flex items-center gap-1.5"><svg width="16" height="12" aria-hidden><rect x="1" y="1" width="14" height="10" rx="2" fill={`url(#${hatchId})`} stroke="var(--e-heap)" /></svg>▨ grey: reached, children not scanned</li>
          <li className="flex items-center gap-1.5"><svg width="16" height="12" aria-hidden><rect x="1" y="1" width="14" height="10" rx="2" fill="#000" stroke="var(--ink-2)" /></svg>■ black: reached and scanned (live)</li>
        </ul>
        <Legend items={[{ entity: 'gor', label: 'goroutine stack root', shape: '▌' }, { entity: 'var', label: 'global root', shape: '▌' }, { entity: 'heap', label: 'heap object', shape: '┄' }, { entity: 'ptr', label: 'reference', shape: '→' }]} />

        <ModelNote>
          <p><b>Exact idea:</b> an object stays alive iff it is reachable from a root (globals, goroutine stacks, registers). Everything else is garbage — including cycles, which reference counting could not free. Go’s collector is a non-moving, non-generational, tri-color mark-sweep collector.</p>
          <p><b>Implementation details (simplified here):</b> marking runs <i>concurrently</i> with your goroutines and in parallel on several CPUs, with only short stop-the-world pauses. While marking runs, a <i>write barrier</i> shades pointers that your code writes so a live object is never left white. Objects allocated during marking start black. Sweeping happens lazily/in the background.</p>
          <p><b>Pacing:</b> <code>GOGC</code> (default 100) starts the next cycle when the heap grows by that percent over the live heap after the last cycle; <code>GOMEMLIMIT</code> sets a soft memory limit that makes the GC run more often as usage approaches it. Both can also be set via <code>runtime/debug</code>.</p>
          <p>The slice-leak preset is exact: a subslice keeps its entire backing array reachable; copying the needed elements into a new slice lets the big array be collected.</p>
        </ModelNote>
      </div>
    </VizFrame>
  )
}
