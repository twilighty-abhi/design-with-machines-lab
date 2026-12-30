/**
 * VizSpec 'latency-histogram': synthetic latency samples arriving in batches;
 * the true shape on a log axis with mean and percentiles, the Prometheus-style
 * `le` buckets, and how histogram_quantile() estimates percentiles from them.
 */
import { useMemo, useState } from 'react'
import type { LatencyHistogramVizProps, LatencyPreset } from '../../types/viz.ts'
import { StepControls, VizFrame, useStepper } from '../kit.tsx'
import { AnimatedNumber, MotionSvg } from '../motion.tsx'
import { DEFAULT_BUCKETS, PRESET_TEXT, samplesFor, stats } from './histogram.ts'
import { Assumptions, Note, Range, Seg, Stat, cx } from './ui.tsx'

const NOTE = 'Synthetic latency samples from a seeded random model, not measurements. Percentile and bucket maths are exact for these samples.'
const BATCHES = 10
const LAYOUTS: Record<string, number[]> = {
  coarse: [50, 100, 500, 1000],
}

const f = (x: number) => (!Number.isFinite(x) ? '—' : x >= 100 ? Math.round(x).toString() : x.toFixed(1))

export default function HistogramViz(props: LatencyHistogramVizProps) {
  const [preset, setPreset] = useState<LatencyPreset>(props.preset ?? 'long-tail')
  const [layout, setLayout] = useState<'given' | 'coarse'>('given')
  const [slo, setSlo] = useState(props.sloMs ?? 300)
  const n = Math.max(100, Math.min(20000, props.samples ?? 2000))
  const all = useMemo(() => samplesFor(preset, n), [preset, n])
  const bounds = layout === 'coarse' ? LAYOUTS.coarse : props.buckets?.length ? [...props.buckets].sort((a, b) => a - b) : DEFAULT_BUCKETS
  const s = useStepper(BATCHES, 1000)
  const count = Math.round((n * (s.index + 1)) / BATCHES)
  const samples = useMemo(() => all.slice(0, count), [all, count])
  const st = useMemo(() => stats(samples, bounds, slo), [samples, bounds, slo])
  const err = (q: 'p50' | 'p90' | 'p99') => (st.est[q] - st[q]) / st[q]

  const step = s.index + 1
  const note =
    step === 1
      ? `First batch: ${count} requests. With this few samples the p99 is set by about ${Math.max(1, Math.round(count / 100))} request(s), so it jumps around between batches.`
      : step < BATCHES
        ? `${count} requests so far. Mean ${f(st.mean)} ms vs median ${f(st.p50)} ms: ${st.mean > st.p50 * 1.3 ? 'the tail drags the mean far above what a typical request sees.' : 'close together, because the distribution has no heavy tail.'} p99 ${f(st.p99)} ms.`
        : `All ${count} requests. ${st.p99 > 3 * st.p50 ? `p99 is ${f(st.p99 / st.p50)}× the median: averages hide this.` : 'The tail is short here.'} histogram_quantile() estimates p99 as ${f(st.est.p99)} ms (true ${f(st.p99)} ms): it only knows which bucket the rank falls in.`

  return (
    <VizFrame title="Latency histogram: mean, percentiles and buckets" fidelity="model" fidelityNote={NOTE} footer={<span className="text-xs">{NOTE}</span>}>
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <Seg
            label="Workload"
            value={preset}
            onChange={(v) => { setPreset(v); s.reset() }}
            options={[
              { value: 'healthy', label: 'Healthy' },
              { value: 'long-tail', label: 'Long tail' },
              { value: 'bimodal', label: 'Bimodal' },
              { value: 'saturated', label: 'Saturated' },
            ]}
          />
          <Seg label="Buckets" value={layout} onChange={setLayout} options={[{ value: 'given', label: props.buckets?.length ? 'lesson buckets' : 'default (5 ms … 2.5 s)' }, { value: 'coarse', label: 'coarse (4 buckets)' }]} />
          <Range label="SLO threshold" value={slo} min={20} max={1000} step={10} onChange={setSlo} unit=" ms" />
        </div>
        <p className="text-xs text-ink-3">{PRESET_TEXT[preset]}</p>

        <Density samples={samples} st={st} slo={slo} />

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
          <Stat label="requests" value={st.n} />
          <Stat label="mean" value={<><AnimatedNumber value={st.mean} format={f} /> ms</>} tone={st.mean > 1.3 * st.p50 ? 'warn' : undefined} hint="Arithmetic mean: sensitive to the tail, describes no real request in a bimodal workload" />
          <Stat label="p50 (median)" value={<><AnimatedNumber value={st.p50} format={f} /> ms</>} />
          <Stat label="p90" value={<><AnimatedNumber value={st.p90} format={f} /> ms</>} />
          <Stat label="p99" value={<><AnimatedNumber value={st.p99} format={f} /> ms</>} tone={st.p99 > slo ? 'err' : 'ok'} />
          <Stat label="max" value={<><AnimatedNumber value={st.max} format={f} /> ms</>} />
        </div>

        <Note>{note}</Note>
        <StepControls s={s} label="Sample batches" />

        <div className="grid items-start gap-3 lg:grid-cols-2">
          <BucketTable st={st} slo={slo} />
          <div className="space-y-2 text-xs">
            <table className="w-full text-left">
              <caption className="mb-1 text-left text-[11px] font-semibold text-ink-3">Exact (nearest rank over raw samples) vs estimated from buckets</caption>
              <thead className="text-ink-3">
                <tr>
                  <th className="px-2 py-1 font-medium">quantile</th>
                  <th className="px-2 py-1 font-medium">exact</th>
                  <th className="px-2 py-1 font-medium">histogram_quantile</th>
                  <th className="px-2 py-1 font-medium">error</th>
                </tr>
              </thead>
              <tbody className="font-mono">
                {(['p50', 'p90', 'p99'] as const).map((q) => (
                  <tr key={q} className="border-t border-line">
                    <td className="px-2 py-0.5">{q}</td>
                    <td className="px-2 py-0.5">{f(st[q])} ms</td>
                    <td className="px-2 py-0.5">{f(st.est[q])} ms</td>
                    <td className={cx('px-2 py-0.5', Math.abs(err(q)) > 0.2 && 'text-warn')}>
                      {err(q) >= 0 ? '+' : ''}
                      {Math.round(err(q) * 100)} %
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="text-ink-2">
              SLO “requests ≤ {slo} ms”: exactly <b className="font-mono">{(st.sloExact * 100).toFixed(2)} %</b>.{' '}
              {st.sloFromBuckets.exact
                ? `${slo} ms is a bucket bound, so the buckets give the same answer.`
                : `${slo} ms is not a bucket bound: counting good requests from buckets can only use le="${st.sloFromBuckets.bound || '—'}", giving ${(st.sloFromBuckets.value * 100).toFixed(2)} %. Put a bucket boundary exactly at your SLO threshold.`}
            </p>
          </div>
        </div>

        <Assumptions
          items={[
            'Samples are synthetic, drawn from seeded log-normal mixtures (healthy, long tail, bimodal) or a fixed service time plus an exponential queue wait (saturated). Same settings → same samples.',
            'Exact percentiles use the nearest-rank method on all samples so far. Monitoring systems rarely keep raw samples; they keep bucket counts like the table.',
            'The estimate follows Prometheus histogram_quantile() for classic buckets: find the bucket containing rank q·N and interpolate linearly inside it (from 0 for the first bucket). A rank in the +Inf bucket returns the highest finite bound.',
            'One process and one time window: real dashboards sum bucket rates across instances first (sum by (le)), then take the quantile. Averaging per-instance percentiles is not valid.',
            'Measurement artefacts such as coordinated omission (a load generator that waits for slow responses sends fewer requests during a stall) are not modelled; they hide the tail rather than create it.',
          ]}
        />
      </div>
    </VizFrame>
  )
}

function Density({ samples, st, slo }: { samples: number[]; st: ReturnType<typeof stats>; slo: number }) {
  const W = 640
  const H = 150
  const L = 30
  const R = 12
  const lo = Math.log10(1)
  const hi = Math.log10(5000)
  const x = (v: number) => L + ((Math.log10(Math.max(1, Math.min(5000, v))) - lo) / (hi - lo)) * (W - L - R)
  const bins = 64
  const counts = new Array(bins).fill(0)
  for (const v of samples) {
    const b = Math.min(bins - 1, Math.max(0, Math.floor(((Math.log10(Math.max(1, v)) - lo) / (hi - lo)) * bins)))
    counts[b]++
  }
  const max = Math.max(1, ...counts)
  const bw = (W - L - R) / bins
  const marks: { v: number; label: string; color: string; dash?: string }[] = [
    { v: st.p50, label: 'p50', color: 'var(--e-var)' },
    { v: st.mean, label: 'mean', color: 'var(--e-func)', dash: '2 2' },
    { v: st.p90, label: 'p90', color: 'var(--e-ptr)' },
    { v: st.p99, label: 'p99', color: 'var(--err)' },
    { v: slo, label: 'SLO', color: 'var(--ok)', dash: '6 3' },
  ]
  return (
    <svg viewBox={`0 0 ${W} ${H + 46}`} className="w-full" role="img" aria-label={`Latency distribution of ${samples.length} requests on a log scale. p50 ${f(st.p50)} ms, mean ${f(st.mean)} ms, p99 ${f(st.p99)} ms, SLO ${slo} ms.`}>
      {counts.map((c, i) => (
        <MotionSvg as="rect" key={i} x={L + i * bw + 0.5} y={H - (c / max) * (H - 24)} width={Math.max(0.5, bw - 1)} height={(c / max) * (H - 24)} fill="var(--e-req)" opacity="0.55" />
      ))}
      <line x1={L} x2={W - R} y1={H} y2={H} stroke="var(--ink-3)" />
      {[1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000].map((t) => (
        <g key={t}>
          <line x1={x(t)} x2={x(t)} y1={H} y2={H + 4} stroke="var(--ink-3)" />
          <text x={x(t)} y={H + 15} fontSize="9" textAnchor="middle" fill="var(--ink-3)" fontFamily="var(--font-mono)">
            {t >= 1000 ? `${t / 1000}s` : t}
          </text>
        </g>
      ))}
      <text x={W - R} y={H + 28} fontSize="9" textAnchor="end" fill="var(--ink-3)">
        latency (ms, log scale) →
      </text>
      {marks.map((m, i) =>
        Number.isFinite(m.v) ? (
          <g key={m.label}>
            <MotionSvg as="line" x1={x(m.v)} x2={x(m.v)} y1={10} y2={H} stroke={m.color} strokeWidth="1.8" strokeDasharray={m.dash} />
            <MotionSvg as="text" x={x(m.v)} y={H + 28 + (i % 2) * 11} fontSize="10" textAnchor="middle" fontWeight="600" fill={m.color}>
              {m.label}
            </MotionSvg>
          </g>
        ) : null,
      )}
      <text x={L} y={9} fontSize="10" fill="var(--ink-3)">
        requests per latency band (true shape)
      </text>
    </svg>
  )
}

function BucketTable({ st, slo }: { st: ReturnType<typeof stats>; slo: number }) {
  const max = Math.max(1, ...st.buckets.map((b) => b.count))
  return (
    <table className="w-full text-left text-xs">
      <caption className="mb-1 text-left text-[11px] font-semibold text-ink-3">What the histogram metric stores: cumulative counts per upper bound (le)</caption>
      <thead className="text-ink-3">
        <tr>
          <th className="px-2 py-1 font-medium">le (ms)</th>
          <th className="px-2 py-1 font-medium">in bucket</th>
          <th className="px-2 py-1 font-medium">cumulative</th>
          <th className="w-1/2 px-2 py-1 font-medium" aria-hidden />
        </tr>
      </thead>
      <tbody className="font-mono">
        {st.buckets.map((b, i) => {
          const lo = i === 0 ? 0 : st.buckets[i - 1].le
          const hasP99 = st.p99 > lo && st.p99 <= b.le
          return (
            <tr key={String(b.le)} className={cx('border-t border-line transition-colors duration-300', hasP99 && 'bg-accent-soft')}>
              <td className="px-2 py-0.5">
                {b.le === Infinity ? '+Inf' : b.le}
                {b.le === slo && <span className="text-ok"> ← SLO</span>}
              </td>
              <td className="px-2 py-0.5"><AnimatedNumber value={b.count} /></td>
              <td className="px-2 py-0.5"><AnimatedNumber value={b.cum} /></td>
              <td className="px-2 py-0.5">
                <span className="motion-bar block h-2.5 rounded-sm bg-e-db/70" style={{ width: `${(b.count / max) * 100}%` }} aria-hidden />
                {hasP99 && <span className="text-[10px] text-ink-2"> p99 is in here</span>}
              </td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}
