import { useMemo, useState } from 'react'
import { hash32, HashRing as Ring, modOwner } from '../concepts.ts'
import { GO_SNIPPETS } from '../snippets.ts'
import { SERIES, useWidth } from '../helpers.ts'
import { Assumptions, Btn, GoPanel, Slider } from '../ui.tsx'

const NAMES = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H']
const SHAPES = ['●', '■', '▲', '◆', '★', '⬢', '✚', '⬟']
const K = 3000
const KEYS = Array.from({ length: K }, (_, i) => 'user:' + i)
const DRAWN = 160

function marker(i: number, x: number, y: number, r: number, color: string) {
  const s = i % 8
  if (s === 0) return <circle cx={x} cy={y} r={r} fill={color} />
  if (s === 1) return <rect x={x - r} y={y - r} width={2 * r} height={2 * r} fill={color} />
  if (s === 2) return <path d={`M${x},${y - r * 1.2}L${x + r * 1.1},${y + r * 0.8}L${x - r * 1.1},${y + r * 0.8}Z`} fill={color} />
  if (s === 3) return <path d={`M${x},${y - r * 1.3}L${x + r * 1.1},${y}L${x},${y + r * 1.3}L${x - r * 1.1},${y}Z`} fill={color} />
  return <circle cx={x} cy={y} r={r} fill="none" stroke={color} strokeWidth={2} />
}

export default function HashRing() {
  const [nodes, setNodes] = useState<string[]>(['A', 'B', 'C'])
  const [vnodes, setVnodes] = useState(10)
  const [prev, setPrev] = useState<string[] | null>(null)
  const [lookup, setLookup] = useState('user:42')
  const [box, w] = useWidth<HTMLDivElement>()
  const color = (n: string) => SERIES[NAMES.indexOf(n) % SERIES.length].color

  const ring = useMemo(() => new Ring(vnodes, nodes.map((n) => 'node-' + n)), [nodes, vnodes])
  const owners = useMemo(() => KEYS.map((k) => ring.owner(k).slice(5)), [ring])
  const change = useMemo(() => {
    if (!prev) return null
    const old = new Ring(vnodes, prev.map((n) => 'node-' + n))
    let moved = 0
    let movedMod = 0
    const movedSet = new Set<number>()
    KEYS.forEach((k, i) => {
      if (old.owner(k).slice(5) !== owners[i]) { moved++; movedSet.add(i) }
      if (modOwner(k, prev) !== modOwner(k, nodes)) movedMod++
    })
    const ideal = Math.abs(nodes.length - prev.length) / Math.max(nodes.length, prev.length)
    return { moved, movedMod, ideal, movedSet }
  }, [prev, vnodes, owners, nodes])
  const counts = nodes.map((n) => owners.filter((o) => o === n).length)
  const mean = K / nodes.length
  const maxOverMean = Math.max(...counts) / mean
  const sd = Math.sqrt(counts.reduce((a, c) => a + (c - mean) ** 2, 0) / nodes.length) / mean

  const act = (next: string[]) => { setPrev(nodes); setNodes(next) }
  const add = () => { const n = NAMES.find((x) => !nodes.includes(x)); if (n) act([...nodes, n]) }
  const remove = (n: string) => nodes.length > 1 && act(nodes.filter((x) => x !== n))

  const size = Math.min(380, Math.max(240, w * 0.5))
  const cx = size / 2
  const R = size / 2 - 26
  const pos = (h: number, r = R) => {
    const a = (h / 2 ** 32) * 2 * Math.PI - Math.PI / 2
    return [cx + r * Math.cos(a), cx + r * Math.sin(a)] as const
  }
  const lh = hash32(lookup)
  const li = ring.points.length ? ring.index(lh) : -1
  const lp = li >= 0 ? ring.points[li] : null
  const arcs = ring.points.map((p, i) => {
    const prevH = i === 0 ? ring.points[ring.points.length - 1].hash - 2 ** 32 : ring.points[i - 1].hash
    const a0 = (prevH / 2 ** 32) * 2 * Math.PI - Math.PI / 2
    const a1 = (p.hash / 2 ** 32) * 2 * Math.PI - Math.PI / 2
    const large = a1 - a0 > Math.PI ? 1 : 0
    const r = R
    if (ring.points.length === 1) return { d: `M${cx},${cx - r}A${r},${r} 0 1 1 ${cx - 0.01},${cx - r}`, node: p.node.slice(5) }
    return { d: `M${cx + r * Math.cos(a0)},${cx + r * Math.sin(a0)}A${r},${r} 0 ${large} 1 ${cx + r * Math.cos(a1)},${cx + r * Math.sin(a1)}`, node: p.node.slice(5) }
  })

  return (
    <div className="space-y-4" ref={box}>
      <p className="text-sm text-ink-2">
        Each node is hashed onto a ring {vnodes === 1 ? 'once' : `${vnodes} times (virtual nodes)`}. A key belongs to the first node point clockwise from the key’s hash. Adding or removing a node only moves the keys in the arcs it gains or loses: about 1/N of them. With <span className="font-mono">hash(key) mod N</span>, changing N moves almost everything.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <Btn primary onClick={add} disabled={nodes.length >= NAMES.length}>+ Add node</Btn>
        {nodes.map((n) => (
          <Btn key={n} onClick={() => remove(n)} disabled={nodes.length <= 1} label={`Remove node ${n}`}>
            <span aria-hidden style={{ color: color(n) }}>{SHAPES[NAMES.indexOf(n)]}</span> remove {n}
          </Btn>
        ))}
        <div className="w-48"><Slider label="Virtual nodes per node" value={vnodes} min={1} max={200} onChange={(v) => { setVnodes(v); setPrev(null) }} /></div>
      </div>
      <div className="grid gap-4 md:grid-cols-[auto_minmax(0,1fr)]">
        <svg width={size} height={size} role="img" aria-label={`Hash ring with ${nodes.length} nodes and ${ring.points.length} points`} className="mx-auto">
          <circle cx={cx} cy={cx} r={R} fill="none" stroke="var(--line)" strokeWidth={10} />
          {arcs.map((a, i) => <path key={i} d={a.d} fill="none" stroke={color(a.node)} strokeWidth={8} strokeDasharray={SERIES[NAMES.indexOf(a.node) % SERIES.length].dash || undefined} opacity={0.75} />)}
          {vnodes <= 60 && ring.points.map((p) => { const [x, y] = pos(p.hash, R + 13); return <g key={p.node + p.v}>{marker(NAMES.indexOf(p.node.slice(5)), x, y, 3.6, color(p.node.slice(5)))}</g> })}
          {KEYS.slice(0, DRAWN).map((k, i) => {
            const [x, y] = pos(hash32(k), R - 16)
            const moved = change?.movedSet.has(i)
            return moved ? <circle key={k + ':moved'} className="motion-pop" cx={x} cy={y} r={3.2} fill="var(--surface)" stroke="var(--err)" strokeWidth={1.5} /> : <circle key={k} cx={x} cy={y} r={1.6} fill={color(owners[i])} />
          })}
          {lp && (() => {
            const [x, y] = pos(lh, R - 30)
            const [ox, oy] = pos(lp.hash, R)
            return (
              <g>
                <line x1={x} y1={y} x2={ox} y2={oy} stroke="var(--ink)" strokeWidth={1.2} strokeDasharray="3 2" />
                <circle cx={x} cy={y} r={4} fill="var(--ink)" />
              </g>
            )
          })()}
          <text x={cx} y={cx - 4} textAnchor="middle" fontSize={12} fill="var(--ink)" fontWeight={600}>{nodes.length} nodes</text>
          <text x={cx} y={cx + 12} textAnchor="middle" fontSize={10} fill="var(--ink-3)">{ring.points.length} points · {K} keys</text>
        </svg>
        <div className="min-w-0 space-y-3">
          <div>
            <h4 className="mb-1 text-xs font-semibold text-ink">Keys per node <span className="font-normal text-ink-3">(black tick = ideal share)</span></h4>
            <ul className="space-y-1">
              {nodes.map((n, i) => (
                <li key={n} className="motion-pop flex items-center gap-2 text-xs">
                  <span className="w-12 shrink-0 font-mono" style={{ color: color(n) }}><span aria-hidden>{SHAPES[NAMES.indexOf(n)]}</span> {n}</span>
                  <span className="relative h-3 flex-1 rounded-sm bg-surface-2"><span className="motion-bar absolute inset-y-0 left-0 rounded-sm" style={{ width: (counts[i] / Math.max(...counts)) * 100 + '%', background: color(n) }} /><span aria-hidden className="absolute inset-y-[-2px] w-px bg-ink transition-[left] duration-300" style={{ left: (mean / Math.max(...counts)) * 100 + '%' }} title="ideal share" /></span>
                  <span className="w-24 shrink-0 text-right font-mono text-ink-2">{counts[i]} ({((counts[i] / K) * 100).toFixed(1)} %)</span>
                </li>
              ))}
            </ul>
            <p className="mt-1 font-mono text-[11px] text-ink-3">ideal {(100 / nodes.length).toFixed(1)} % each · busiest node = {maxOverMean.toFixed(2)}× the mean · std dev {(sd * 100).toFixed(0)} % of mean</p>
            <p className="text-[11px] text-ink-3">Fewer virtual nodes → uneven arcs → one node owns far more than its share. Try 1 vs 100.</p>
          </div>
          <div className="rounded-lg border border-line p-2 text-xs" aria-live="polite">
            <h4 className="mb-1 font-semibold text-ink">Last change</h4>
            {change ? (
              <ul className="space-y-0.5 text-ink-2">
                <li>{prev!.length} → {nodes.length} nodes</li>
                <li><b>Ring:</b> {change.moved} of {K} keys moved (<b>{((change.moved / K) * 100).toFixed(1)} %</b>; ideal ≈ {(change.ideal * 100).toFixed(1)} %). Moved keys among the first {DRAWN} are drawn as hollow red circles.</li>
                <li><b>mod N:</b> {change.movedMod} keys moved (<b>{((change.movedMod / K) * 100).toFixed(1)} %</b>) — a cache would lose most of its hits at once.</li>
              </ul>
            ) : (
              <p className="text-ink-3">Add or remove a node to measure how many keys change owner.</p>
            )}
          </div>
          <label className="flex flex-wrap items-center gap-2 text-xs text-ink-3">
            Look up a key
            <input value={lookup} onChange={(e) => setLookup(e.target.value)} className="w-32 rounded border border-line bg-surface px-1.5 py-0.5 font-mono text-ink" />
            <span className="font-mono text-ink-2">hash = {lh.toString(16).padStart(8, '0')} → owner {lp ? <b style={{ color: color(lp.node.slice(5)) }}>{lp.node.slice(5)}</b> : '–'} (next point clockwise, dashed line)</span>
          </label>
        </div>
      </div>
      <Assumptions open={false} title="Assumptions" items={['Hash: FNV-1a 32-bit then the MurmurHash3 finalizer (exactly as in the Go snippet); positions on the ring are real hash values.', 'Keys are user:0 … user:2999; all are counted, the first 160 are drawn.', 'Replication (storing each key on the next R distinct nodes) and weighted nodes are not shown.']} />
      <GoPanel title="In Go: hash ring with virtual nodes and Owner()" code={GO_SNIPPETS.hashRing} />
    </div>
  )
}
