import { useMemo, useState } from 'react'
import { maxInWindow, runLimiter, traffic, type LimiterKind, type TrafficPattern } from '../concepts.ts'
import { GO_SNIPPETS } from '../snippets.ts'
import { useWidth } from '../helpers.ts'
import { Assumptions, GoPanel, LineChart, Segmented, Slider } from '../ui.tsx'

const KINDS: { k: LimiterKind; label: string; how: string }[] = [
  { k: 'token-bucket', label: 'Token bucket', how: 'Bucket holds up to `burst` tokens, refilled at `rate`/s. A request spends one token or is denied. Allows short bursts, enforces the average.' },
  { k: 'leaky-bucket', label: 'Leaky bucket (queue)', how: 'Requests join a queue of size `burst` that drains at exactly `rate`/s. Output is perfectly smooth; bursts are delayed (◯—) rather than passed through; overflow is denied.' },
  { k: 'fixed-window', label: 'Fixed window', how: 'Count requests per calendar second; allow up to `rate`. Cheap (one counter), but a burst at the end of one window plus one at the start of the next lets 2× through.' },
  { k: 'sliding-log', label: 'Sliding window log', how: 'Keep the timestamp of every allowed request; allow if fewer than `rate` in the last 1 s. Exact, but memory grows with the limit.' },
  { k: 'sliding-counter', label: 'Sliding window counter', how: 'Estimate the last 1 s as previous-window count × overlap + current count. Two counters, close to exact; assumes requests were spread evenly in the previous window.' },
]

export default function RateLimit() {
  const [rate, setRate] = useState(5)
  const [burst, setBurst] = useState(10)
  const [avg, setAvg] = useState(8)
  const [pattern, setPattern] = useState<TrafficPattern>('bursty')
  const [box, w] = useWidth<HTMLDivElement>()
  const dur = 10
  const times = useMemo(() => traffic(pattern, avg, dur, 11), [pattern, avg])
  const results = useMemo(() => KINDS.map((k) => ({ ...k, r: runLimiter(k.k, { rate, burst }, times) })), [rate, burst, times])
  const tb = results[0].r

  const m = { l: 8, r: 8 }
  const iw = Math.max(100, w - m.l - m.r)
  const sx = (t: number) => m.l + (t / dur) * iw
  const laneH = 34

  return (
    <div className="space-y-4" ref={box}>
      <div className="grid gap-3 rounded-lg border border-line bg-surface-2/30 p-3 sm:grid-cols-2 lg:grid-cols-4">
        <Slider label="Rate (allowed per second)" value={rate} min={1} max={20} onChange={setRate} fmt={(v) => v + ' /s'} />
        <Slider label="Burst (bucket / queue size)" value={burst} min={1} max={30} onChange={setBurst} />
        <Slider label="Offered load (average)" value={avg} min={2} max={30} onChange={setAvg} fmt={(v) => v + ' req/s'} />
        <div className="flex flex-col gap-1 text-xs text-ink-3">
          <span className="font-medium text-ink-2">Traffic pattern</span>
          <Segmented label="Traffic pattern" value={pattern} onChange={setPattern} options={[{ value: 'steady', label: 'steady' }, { value: 'bursty', label: 'bursty' }, { value: 'spike', label: 'spike' }, { value: 'boundary', label: 'window edge' }]} />
        </div>
      </div>
      <p className="text-[11px] text-ink-3">
        Legend: <span className="text-ok">● allowed</span> (above the line) · <span className="text-err">✕ denied</span> (below) · <span className="text-warn">◯— queued, released later</span> (leaky bucket). {times.length} requests in {dur} s; same requests for every algorithm.
      </p>
      <div className="space-y-2">
        {results.map(({ k, label, how, r }) => {
          const allowedT = times.flatMap((t, i) => (r.decisions[i] === 'deny' ? [] : [r.release[i] ?? t]))
          const denied = r.decisions.filter((d) => d === 'deny').length
          const queued = r.decisions.filter((d) => d === 'queue').length
          const peak = maxInWindow(allowedT, 1)
          return (
            <div key={k} className="rounded-lg border border-line p-2">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h4 className="text-xs font-semibold text-ink">{label}</h4>
                <span className="font-mono text-[11px] text-ink-2">
                  allowed {times.length - denied}{queued ? ` (${queued} delayed)` : ''} · denied {denied} · max in any 1 s: <b className={k !== 'token-bucket' && k !== 'leaky-bucket' && peak > rate ? 'text-err' : ''}>{peak}{k !== 'token-bucket' && k !== 'leaky-bucket' && peak > rate ? ` ✕ > ${rate}` : ''}</b>
                </span>
              </div>
              <svg width={w - 18} height={laneH} role="img" aria-label={`${label}: ${times.length - denied} allowed, ${denied} denied, at most ${peak} in any one second`} className="block">
                {Array.from({ length: dur + 1 }, (_, s) => <line key={s} x1={sx(s)} x2={sx(s)} y1={2} y2={laneH - 2} stroke="var(--line)" />)}
                <line x1={m.l} x2={m.l + iw} y1={laneH / 2} y2={laneH / 2} stroke="var(--ink-3)" strokeWidth={0.5} />
                {times.map((t, i) => {
                  const d = r.decisions[i]
                  const x = sx(t)
                  if (d === 'allow') return <circle key={i} cx={x} cy={laneH / 2 - 7} r={2.4} fill="var(--ok)" />
                  if (d === 'deny') return <path key={i} d={`M${x - 2.4},${laneH / 2 + 4.6}l4.8,4.8M${x + 2.4},${laneH / 2 + 4.6}l-4.8,4.8`} stroke="var(--err)" strokeWidth={1.3} />
                  const rx = sx(r.release[i]!)
                  return (
                    <g key={i}>
                      <line x1={x} x2={rx} y1={laneH / 2 - 7} y2={laneH / 2 - 7} stroke="var(--warn)" strokeWidth={0.8} />
                      <circle cx={rx} cy={laneH / 2 - 7} r={2.4} fill="none" stroke="var(--warn)" strokeWidth={1.3} />
                    </g>
                  )
                })}
              </svg>
              <p className="text-[11px] text-ink-3">{how.replaceAll('`', '')}</p>
            </div>
          )
        })}
        <div className="flex justify-between px-2 font-mono text-[10px] text-ink-3"><span>0 s</span><span>time →</span><span>{dur} s</span></div>
      </div>
      <LineChart
        title="Token bucket level"
        unit="tokens"
        x={tb.level!.map((p) => p.t)}
        xMax={dur}
        series={[{ label: 'tokens', values: tb.level!.map((p) => p.v) }]}
        refs={[{ y: burst, label: 'burst (capacity)' }]}
        yMax={burst}
      />
      <p className="text-xs text-ink-2">
        <b>Guarantee:</b> over any interval of length t, a token bucket allows at most <span className="font-mono">burst + rate × t</span> requests ({burst} + {rate}·t here). The fixed window gives no such guarantee at window edges — choose the “window edge” pattern and compare the “max in any 1 s” numbers.
      </p>
      <Assumptions open={false} title="Assumptions" items={['One limiter for all requests (real systems usually limit per client/API key, often in a shared store such as Redis).', 'Windows are aligned to whole seconds; the window limits use rate × 1 s. The token bucket starts full.', 'Arrival times are seeded random (Poisson) or scripted bursts; denied requests are not retried.']} />
      <GoPanel title="In Go: token bucket Allow()" code={GO_SNIPPETS.tokenBucket} note="The standard library-adjacent golang.org/x/time/rate package implements the same algorithm (rate.NewLimiter(r, b), Allow, Wait, Reserve)." />
    </div>
  )
}
