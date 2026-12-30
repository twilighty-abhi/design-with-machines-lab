/**
 * VizSpec 'circuit-breaker': a consecutive-failure circuit breaker in front of
 * a dependency whose health changes over time. One call per tick; step through
 * the calls, change the knobs, or break/heal the dependency at the current tick.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import type { BreakerScenario, CircuitBreakerVizProps } from '../../types/viz.ts'
import { StepControls, VizFrame, useReducedMotion, useStepper } from '../kit.tsx'
import { PacketLayer, type PacketLayerHandle } from '../motion.tsx'
import { LAT, SCENARIO_TEXT, simulate, type BState, type Health, type Outcome, type Override } from './breaker.ts'
import { Assumptions, Note, Range, Seg, Stat, Toggle, cx } from './ui.tsx'

const TICKS = 40
const NOTE = 'Simulation: one call per tick, model latencies, a deterministic dependency schedule. It shows the state machine, not real timings.'

const STATE_TEXT: Record<BState, string> = { closed: 'Closed', open: 'Open', 'half-open': 'Half-open' }
const STATE_TONE: Record<BState, string> = { closed: 'var(--ok)', open: 'var(--err)', 'half-open': 'var(--warn)' }
const HEALTH_GLYPH: Record<Health, string> = { up: '✓', down: '✕', slow: '⧗' }
const HEALTH_TEXT: Record<Health, string> = { up: 'healthy', down: 'failing', slow: 'hanging' }
const OUT_GLYPH: Record<Outcome, string> = { ok: '●', error: '✕', timeout: '⌛', 'fast-fail': '↩' }
const OUT_TEXT: Record<Outcome, string> = { ok: 'success', error: 'error', timeout: 'timeout', 'fast-fail': 'rejected fast (fallback)' }

export default function BreakerViz(props: CircuitBreakerVizProps) {
  const reduced = useReducedMotion()
  const [scenario, setScenario] = useState<BreakerScenario>(props.scenario ?? 'outage')
  const [threshold, setThreshold] = useState(props.threshold ?? 3)
  const [cooldown, setCooldown] = useState(props.cooldown ?? 4)
  const [probes, setProbes] = useState(props.probes ?? 1)
  const [disabled, setDisabled] = useState(!!props.disabled)
  const [overrides, setOverrides] = useState<Override[]>([])
  const cfg = useMemo(() => ({ scenario, threshold, cooldown, probes, disabled, ticks: TICKS }), [scenario, threshold, cooldown, probes, disabled])
  const steps = useMemo(() => simulate(cfg, overrides), [cfg, overrides])
  const base = useMemo(() => simulate({ ...cfg, disabled: !disabled }, overrides).at(-1)!.totals, [cfg, disabled, overrides])
  const s = useStepper(steps.length, 900)
  const cur = steps[Math.min(s.index, steps.length - 1)]
  const tot = cur.totals

  const inject = (health: Health) => setOverrides((o) => [...o.filter((x) => x.t < cur.t), { t: cur.t, health }])

  return (
    <VizFrame title="Circuit breaker: closed → open → half-open" fidelity="model" fidelityNote={NOTE} footer={<span className="text-xs">{NOTE}</span>}>
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <Seg
            label="Scenario"
            value={scenario}
            onChange={(v) => { setScenario(v); setOverrides([]) }}
            options={[
              { value: 'outage', label: 'Outage' },
              { value: 'flapping', label: 'Flapping' },
              { value: 'slow-calls', label: 'Slow calls' },
            ]}
          />
          <Range label="Failure threshold" value={threshold} min={1} max={8} onChange={setThreshold} />
          <Range label="Cooldown" value={cooldown} min={1} max={10} onChange={setCooldown} unit=" ticks" />
          <Range label="Probes to close" value={probes} min={1} max={3} onChange={setProbes} />
          <Toggle label="No breaker (compare)" checked={disabled} onChange={setDisabled} />
        </div>
        <p className="text-xs text-ink-3">{SCENARIO_TEXT[scenario]}{overrides.length > 0 && ` Plus your changes at t=${overrides.map((o) => o.t).join(', ')}.`}</p>

        <div className="grid items-start gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
          <StateDiagram state={disabled ? null : cur.after} from={disabled ? null : cur.state} reduced={reduced} fails={cur.fails} threshold={threshold} cooldownLeft={cur.cooldownLeft} probeOk={cur.probeOk} probes={probes} />
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="font-mono text-xs text-ink-3">t = {cur.t}</span>
              <span className="rounded-md border border-line px-2 py-0.5 text-xs">
                dependency <b>{HEALTH_GLYPH[cur.health]} {HEALTH_TEXT[cur.health]}</b>
              </span>
              <span className="rounded-md border border-line px-2 py-0.5 text-xs">
                {cur.action === 'reject' ? 'call rejected by breaker' : cur.action === 'probe' ? 'probe call' : 'call sent'} → <b>{OUT_GLYPH[cur.outcome]} {OUT_TEXT[cur.outcome]}</b>, caller waited {cur.latencyMs} ms
              </span>
            </div>
            <Note>{cur.note}</Note>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <Stat label="calls sent to dependency" value={tot.sent} />
              <Stat label="…while it was unhealthy" value={tot.sentWhileUnhealthy} tone={tot.sentWhileUnhealthy > 8 ? 'err' : undefined} hint="Load the struggling dependency had to absorb" />
              <Stat label="rejected fast (fallback)" value={tot.fastFail} />
              <Stat label="total caller wait" value={`${(tot.waitedMs / 1000).toFixed(1)} s`} hint={`ok/error ${LAT.ok} ms, timeout ${LAT.timeout} ms, rejection ${LAT.fastFail} ms`} />
            </div>
            <p className="text-[11px] text-ink-3">
              Whole run {disabled ? 'without' : 'with'} the breaker vs {disabled ? 'with' : 'without'}: {steps.at(-1)!.totals.sentWhileUnhealthy} vs {base.sentWhileUnhealthy} calls hit the unhealthy dependency; callers waited {(steps.at(-1)!.totals.waitedMs / 1000).toFixed(1)} s vs {(base.waitedMs / 1000).toFixed(1)} s.
            </p>
          </div>
        </div>

        <Timeline steps={steps} index={s.index} onPick={s.setIndex} />

        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <StepControls s={s} label="Circuit breaker steps" />
          <div className="flex flex-wrap items-center gap-1.5 text-xs text-ink-2">
            <span>From this tick on, the dependency is:</span>
            {(['up', 'down', 'slow'] as Health[]).map((h) => (
              <button key={h} type="button" onClick={() => inject(h)} className="rounded-md border border-line bg-surface px-2 py-0.5 hover:bg-surface-2">
                {HEALTH_GLYPH[h]} {HEALTH_TEXT[h]}
              </button>
            ))}
            <button type="button" disabled={!overrides.length} onClick={() => setOverrides([])} className="rounded-md border border-line bg-surface px-2 py-0.5 hover:bg-surface-2 disabled:opacity-40">
              Reset schedule
            </button>
          </div>
        </div>

        <Assumptions
          items={[
            'One client call per tick, sequential; a real breaker sees many concurrent calls and must limit half-open to a few in-flight trials.',
            'Consecutive-failure policy: errors and timeouts both count; any success in the closed state resets the count. Many libraries instead use a failure rate over a sliding window with a minimum number of calls.',
            `Model latencies: success or fast error ${LAT.ok} ms, timeout ${LAT.timeout} ms, breaker rejection ${LAT.fastFail} ms. Real numbers depend on your timeouts.`,
            'Open → half-open happens on the first call after the cooldown (lazily), as in the lessons\' Go breakers.',
            'The dependency\'s health is a fixed schedule (plus your changes); in reality, the traffic a breaker withholds is often what lets an overloaded dependency recover.',
          ]}
        />
      </div>
    </VizFrame>
  )
}

function StateDiagram(p: { state: BState | null; from: BState | null; reduced: boolean; fails: number; threshold: number; cooldownLeft: number; probeOk: number; probes: number }) {
  const pos: Record<BState, { x: number; y: number }> = { closed: { x: 70, y: 60 }, open: { x: 290, y: 60 }, 'half-open': { x: 180, y: 175 } }
  const moved = p.state && p.from && p.state !== p.from ? `${p.from}>${p.state}` : null
  const pk = useRef<PacketLayerHandle>(null)
  const edges: { k: string; d: string; label: string; lx: number; ly: number }[] = [
    { k: 'closed>open', d: 'M118 52 L242 52', label: `${p.threshold} failures in a row`, lx: 180, ly: 44 },
    { k: 'open>half-open', d: 'M282 92 L214 150', label: 'cooldown elapsed', lx: 200, ly: 112 },
    { k: 'half-open>closed', d: 'M146 150 L82 92', label: `probe ok ×${p.probes}`, lx: 72, ly: 130 },
    { k: 'half-open>open', d: 'M222 160 Q300 150 304 96', label: 'probe fails', lx: 300, ly: 170 },
  ]
  // A token runs along the transition arrow the moment the breaker changes state.
  useEffect(() => {
    const e = edges.find((x) => x.k === moved)
    if (e) pk.current?.send({ d: e.d, duration: 520, color: 'var(--accent)', size: 5 })
  }, [moved]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <svg viewBox="0 0 360 225" className="w-full max-w-md" role="img" aria-label={p.state ? `Breaker state: ${STATE_TEXT[p.state]}` : 'No breaker: every call goes to the dependency'}>
      <defs>
        <marker id="cb-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M0 0L10 5L0 10z" fill="var(--ink-3)" />
        </marker>
        <marker id="cb-arrow-on" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M0 0L10 5L0 10z" fill="var(--accent)" />
        </marker>
      </defs>
      {edges.map((e) => {
        const on = moved === e.k
        return (
          <g key={e.k}>
            <path className="motion-paint" d={e.d} fill="none" stroke={on ? 'var(--accent)' : 'var(--ink-3)'} strokeWidth={on ? 2.5 : 1.3} markerEnd={`url(#${on ? 'cb-arrow-on' : 'cb-arrow'})`} />
            <text className="motion-paint" x={e.lx} y={e.ly} textAnchor="middle" fontSize="10" fill={on ? 'var(--accent)' : 'var(--ink-2)'} fontWeight={on ? 600 : 400}>
              {e.label}
            </text>
          </g>
        )
      })}
      {(Object.keys(pos) as BState[]).map((st) => {
        const on = p.state === st
        const { x, y } = pos[st]
        const sub = st === 'closed' ? `failures ${on ? p.fails : 0}/${p.threshold}` : st === 'open' ? (on ? `probe in ${p.cooldownLeft}` : 'reject all') : on ? `probes ok ${p.probeOk}/${p.probes}` : 'trial calls'
        return (
          <g key={st} style={{ transition: p.reduced ? undefined : 'opacity 200ms' }} opacity={p.state === null ? 0.45 : 1}>
            <rect className="motion-paint" x={x - 48} y={y - 30} width="96" height="60" rx="12" fill="var(--surface)" stroke={STATE_TONE[st]} strokeWidth={on ? 3 : 1.2} strokeDasharray={st === 'half-open' ? '5 3' : undefined} />
            <rect className="motion-paint" x={x - 48} y={y - 30} width="96" height="60" rx="12" fill={STATE_TONE[st]} opacity={on ? 0.12 : 0} />
            <text x={x} y={y - 6} textAnchor="middle" fontSize="13" fontWeight="600" fill="var(--ink)">
              {st === 'closed' ? '⏺ ' : st === 'open' ? '⏹ ' : '◐ '}
              {STATE_TEXT[st]}
            </text>
            <text x={x} y={y + 12} textAnchor="middle" fontSize="10" fill="var(--ink-2)" fontFamily="var(--font-mono)">
              {sub}
            </text>
            {on && (
              <text className="motion-pop" x={x} y={y + 44} textAnchor="middle" fontSize="10" fontWeight="600" fill="var(--ink)">
                ▲ current
              </text>
            )}
          </g>
        )
      })}
      <PacketLayer ref={pk} routes={[]} />
      {p.state === null && (
        <text x="180" y="218" textAnchor="middle" fontSize="11" fill="var(--err)">
          Breaker disabled: every call reaches the dependency
        </text>
      )}
    </svg>
  )
}

function Timeline({ steps, index, onPick }: { steps: ReturnType<typeof simulate>; index: number; onPick: (i: number) => void }) {
  return (
    <div className="overflow-x-auto">
      <div className="inline-grid min-w-full gap-y-0.5 text-[11px]" style={{ gridTemplateColumns: `5.5rem repeat(${steps.length}, minmax(1.1rem, 1fr))` }}>
        <span className="pr-2 text-ink-3">dependency</span>
        {steps.map((x) => (
          <span key={'h' + x.t} className={cx('text-center', x.health === 'up' ? 'text-ok' : 'text-err')} aria-hidden>
            {HEALTH_GLYPH[x.health]}
          </span>
        ))}
        <span className="pr-2 text-ink-3">breaker</span>
        {steps.map((x) => (
          <span key={'s' + x.t} className="mx-px h-3 self-center rounded-sm" style={{ background: STATE_TONE[x.state], opacity: x.state === 'closed' ? 0.35 : 0.8 }} aria-hidden title={STATE_TEXT[x.state]} />
        ))}
        <span className="pr-2 text-ink-3">call</span>
        {steps.map((x, i) => (
          <button
            key={'c' + x.t}
            type="button"
            onClick={() => onPick(i)}
            aria-label={`t=${x.t}: dependency ${HEALTH_TEXT[x.health]}, breaker ${STATE_TEXT[x.state]}, ${OUT_TEXT[x.outcome]}`}
            aria-current={i === index ? 'step' : undefined}
            className={cx('rounded text-center leading-5', i === index ? 'bg-accent text-surface' : i > index ? 'text-ink-3 opacity-50' : 'text-ink hover:bg-surface-2')}
          >
            {OUT_GLYPH[x.outcome]}
          </button>
        ))}
      </div>
      <p className="mt-1 text-[11px] text-ink-3">
        Dependency: ✓ healthy · ✕ failing · ⧗ hanging. Breaker band: green = closed, red = open, amber = half-open. Call: ● success · ✕ error · ⌛ timeout · ↩ rejected fast. Click a call to jump to it.
      </p>
    </div>
  )
}
