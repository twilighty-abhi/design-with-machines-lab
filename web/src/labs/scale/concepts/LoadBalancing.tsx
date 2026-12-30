import { useEffect, useMemo, useRef, useState } from 'react'
import { StepControls, useStepper } from '../../../viz/kit.tsx'
import { Glide, PacketLayer, type PacketLayerHandle } from '../../../viz/motion.tsx'
import type { LbFrame } from '../concepts.ts'
import { LB_LABEL, simulateLB, type LbOptions, type LbStrategy } from '../concepts.ts'
import { GO_SNIPPETS } from '../snippets.ts'
import { fmtNum } from '../helpers.ts'
import { Assumptions, GoPanel, LineChart, Segmented, Slider, Toggle } from '../ui.tsx'

const STRATS: LbStrategy[] = ['round-robin', 'random', 'least-conn', 'p2c', 'hash']
const WHY: Record<LbStrategy, string> = {
  'round-robin': 'Each backend gets the next request in turn. Fair by count, blind to cost: a backend stuck with slow requests keeps receiving its share.',
  random: 'Pick uniformly at random. No shared state, but random clumping means some backends get several requests in a row.',
  'least-conn': 'Send to the backend with the fewest requests in flight. Adapts to slow requests, but needs an up-to-date view of every backend (hard with many LBs).',
  p2c: 'Pick two backends at random, send to the less loaded. Almost as good as least-connections, needs only two lookups, and avoids every LB herding onto the same “least loaded” backend.',
  hash: 'Hash the client id onto a ring of backends so the same client sticks to the same backend (session affinity, local caches). Load follows the clients, not the work.',
}

export default function LoadBalancing() {
  const [strategy, setStrategy] = useState<LbStrategy>('round-robin')
  const [backends, setBackends] = useState(4)
  const [load, setLoad] = useState(0.8)
  const [uneven, setUneven] = useState(true)
  const [fail, setFail] = useState(-1)
  const [hc, setHc] = useState(true)
  const [hcFails, setHcFails] = useState(2)
  const costMs = 20
  const o: LbOptions = useMemo(() => ({
    backends, rps: (load * backends * 1000) / costMs, costMs, workers: 1, uneven, fail, failAt: 8, hcInterval: 1, hcFails, healthChecks: hc, durS: 30, seed: 7, clients: 40,
  }), [backends, load, uneven, fail, hc, hcFails])
  const res = useMemo(() => simulateLB(strategy, o), [strategy, o])
  const all = useMemo(() => STRATS.map((s) => ({ s, r: s === strategy ? res : simulateLB(s, o) })), [o, strategy, res])
  const st = useStepper(res.frames.length, 220)
  // open on an interesting moment (after the first events), not an empty t = 0
  const { setIndex } = st
  useEffect(() => setIndex(40), [setIndex])
  const f = res.frames[Math.min(st.index, res.frames.length - 1)]
  const x = res.frames.map((fr) => fr.t)

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <Segmented label="Strategy" value={strategy} onChange={setStrategy} options={STRATS.map((s) => ({ value: s, label: LB_LABEL[s] }))} />
        <p className="text-sm text-ink-2">{WHY[strategy]}</p>
      </div>
      <div className="grid gap-3 rounded-lg border border-line bg-surface-2/30 p-3 sm:grid-cols-2 lg:grid-cols-4">
        <Slider label="Backends" value={backends} min={2} max={6} onChange={(v) => { setBackends(v); if (fail >= v) setFail(-1) }} />
        <Slider label="Load (of total capacity)" value={load} min={0.3} max={0.95} step={0.05} onChange={setLoad} fmt={(v) => Math.round(v * 100) + ' %'} />
        <Toggle label="Uneven request costs (10 % are 11× heavier)" checked={uneven} onChange={setUneven} />
        <label className="flex flex-col gap-0.5 text-xs text-ink-3">
          <span className="font-medium text-ink-2">Kill a backend at t = 8 s</span>
          <select value={fail} onChange={(e) => setFail(Number(e.target.value))} className="rounded border border-line bg-surface px-1 py-1 text-xs text-ink">
            <option value={-1}>none</option>
            {Array.from({ length: backends }, (_, i) => <option key={i} value={i}>B{i + 1}</option>)}
          </select>
        </label>
        <Toggle label="Health checks every 1 s" checked={hc} onChange={setHc} />
        {hc && <Slider label="Remove after N failed checks" value={hcFails} min={1} max={5} onChange={setHcFails} />}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <StepControls s={st} label="Load balancer timeline" />
        <span className="font-mono text-xs text-ink-3">t = {f?.t.toFixed(2)} s of 30 s</span>
      </div>

      {f && <Dispatch f={f} index={st.index} backends={backends} />}
      {f && (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,18rem)]">
          <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {f.inflight.map((busy, b) => {
              const q = f.queued[b]
              const state = !f.alive[b] ? (f.inRotation[b] ? 'dead · still receiving traffic' : 'dead · removed by health check') : 'healthy'
              return (
                <div key={b} className={'rounded-lg border p-2 ' + (!f.alive[b] ? 'border-err/60 bg-err/5' : 'border-line')}>
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-ink">▭ B{b + 1}</span>
                    <span className={!f.alive[b] ? 'text-err' : 'text-ok'}>{!f.alive[b] ? '✕ ' : '✓ '}{state}</span>
                  </div>
                  <div className="mt-1 flex min-h-5 flex-wrap items-center gap-0.5" aria-label={`${busy} running, ${q} queued`}>
                    {busy > 0 && <span className="motion-pop h-4 w-4 rounded-sm bg-e-req" title="running" />}
                    {Array.from({ length: Math.min(q, 24) }, (_, i) => <span key={i} className="motion-pop h-4 w-2.5 rounded-sm border border-e-req/70" title="queued" />)}
                    {q > 24 && <span className="text-[10px] text-ink-3">+{q - 24}</span>}
                    {busy === 0 && q === 0 && <span className="text-[10px] text-ink-3">idle</span>}
                  </div>
                  <div className="mt-1 font-mono text-[10px] text-ink-3">running {busy} · queued {q} · served {f.served[b]} · failed {f.failed[b]}</div>
                </div>
              )
            })}
          </div>
          <div className="rounded-lg border border-line p-2">
            <h4 className="mb-1 text-xs font-semibold text-ink">Last decisions</h4>
            <ul className="space-y-0.5 font-mono text-[11px] text-ink-2">
              {f.lastPicks.length === 0 && <li className="text-ink-3">no arrivals in this frame</li>}
              {f.lastPicks.map((p) => (
                <li key={p.req}>
                  #{p.req}{p.heavy ? ' (heavy)' : ''} → {p.to < 0 ? '✕ none' : 'B' + (p.to + 1)} <span className="text-ink-3">· {p.why}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
      <div className="grid gap-4 lg:grid-cols-2">
        <LineChart
          title={`Queue per backend · ${LB_LABEL[strategy]}`}
          unit="requests waiting"
          x={x}
          xMax={30}
          series={Array.from({ length: backends }, (_, b) => ({ label: 'B' + (b + 1), values: res.frames.map((fr) => fr.queued[b]) }))}
        />
        <div className="min-w-0">
          <h4 className="mb-1 text-xs font-semibold text-ink">Same traffic, every strategy (seeded)</h4>
          <div className="overflow-x-auto">
            <table className="w-full text-left font-mono text-[11px]">
              <thead className="text-ink-3"><tr><th className="py-1 font-medium">strategy</th><th className="font-medium">p50 ms</th><th className="font-medium">p99 ms</th><th className="font-medium">max queue</th><th className="font-medium">failed</th></tr></thead>
              <tbody>
                {all.map(({ s, r }) => (
                  <tr key={s} className={'border-t border-line ' + (s === strategy ? 'bg-accent-soft/60 font-semibold' : '')}>
                    <td className="py-1 font-sans">{s === strategy ? '▸ ' : ''}{LB_LABEL[s]}</td>
                    <td>{fmtNum(r.p50)}</td>
                    <td>{fmtNum(r.p99)}</td>
                    <td>{r.maxQueue}</td>
                    <td>{r.failures}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-1 text-[11px] text-ink-3">Tip: with uneven costs, compare round robin and random against least connections and power of two choices. Kill a backend and turn health checks off to see requests keep failing.</p>
        </div>
      </div>
      <Assumptions
        open={false}
        title="Assumptions"
        items={[
          'Each backend runs one request at a time (FIFO queue); a normal request costs 20 ms on average (exponential). Poisson arrivals.',
          'The load balancer sees every backend’s in-flight count instantly. Real LBs see stale or partial counts, especially with several LB instances.',
          'A dead backend fails everything it holds and every request sent to it until health checks remove it (interval × failures to remove). Passive checks, retries and connection draining are not modeled.',
          'Sticky hashing uses 40 clients on a ring with 50 virtual nodes per backend; when a backend leaves, only its clients move.',
        ]}
      />
      <GoPanel title="In Go: round robin, least connections, power of two choices" code={GO_SNIPPETS.balancer} />
    </div>
  )
}

/**
 * The load balancer's real decisions in this frame, animated: each pick sends a dot from the
 * LB to the chosen backend; a pick that lands on a dead backend (or finds none) bursts red.
 * Only plays when the timeline moves forward one frame at a time (play or ▶|), so jumping
 * around never floods the picture. Reduced motion: no dots; the decision list carries it.
 */
function Dispatch({ f, index, backends }: { f: LbFrame; index: number; backends: number }) {
  const layer = useRef<PacketLayerHandle>(null)
  const prev = useRef(index)
  const W = 480
  const rowH = 26
  const H = Math.max(80, backends * rowH + 16)
  const lb = { x: 70, y: H / 2 }
  const by = (b: number) => H / 2 + (b - (backends - 1) / 2) * rowH
  const bx = 400
  useEffect(() => {
    const stepped = index === prev.current + 1
    prev.current = index
    if (!stepped) return
    for (const p of f.lastPicks.slice(0, 8)) {
      const dead = p.to < 0 || !f.alive[p.to]
      const to = p.to < 0 ? { x: (lb.x + bx) / 2, y: lb.y } : { x: bx - 46, y: by(p.to) }
      layer.current?.send({ points: [{ x: lb.x + 40, y: lb.y }, to], duration: 200, size: p.heavy ? 5 : 3.4 }, { fail: dead })
    }
  }, [index]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full max-w-xl" role="img" aria-label={`Load balancer dispatch: ${f.lastPicks.length} requests routed in this frame`} style={{ maxHeight: 150 }}>
      <g transform={`translate(${lb.x},${lb.y})`}>
        <path d="M-32,-16 H32 L40,-8 V8 L32,16 H-32 L-40,8 V-8 Z" fill="var(--surface)" stroke="var(--ink-3)" strokeWidth={1.4} />
        <text textAnchor="middle" y={4} fontSize={11.5} fontWeight={600} fill="var(--ink)">⇶ LB</text>
      </g>
      {Array.from({ length: backends }, (_, b) => {
        const dead = !f.alive[b]
        const q = f.queued[b] + f.inflight[b]
        return (
          <g key={b}>
            <line x1={lb.x + 40} y1={lb.y} x2={bx - 46} y2={by(b)} stroke={dead ? 'var(--err)' : 'var(--line)'} strokeWidth={1.3} strokeDasharray={dead ? '3 3' : undefined} className="motion-paint" />
            <Glide x={bx} y={by(b)}>
              <g className="motion-pop">
              <rect x={-46} y={-10} width={92} height={20} rx={4} fill="var(--surface)" stroke={dead ? 'var(--err)' : 'var(--ink-3)'} strokeWidth={1.3} className="motion-paint" />
              <text x={-40} y={4} fontSize={10.5} fontWeight={600} fill={dead ? 'var(--err)' : 'var(--ink)'}>{dead ? '✕' : '▭'} B{b + 1}</text>
              <text x={40} y={4} fontSize={9.5} textAnchor="end" fill="var(--ink-3)" className="font-mono">{q} in</text>
              </g>
            </Glide>
          </g>
        )
      })}
      <PacketLayer ref={layer} routes={[]} />
    </svg>
  )
}
