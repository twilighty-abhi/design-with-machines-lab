/**
 * VizSpec 'trace-waterfall': one distributed trace as a waterfall. Step through
 * the spans in start order; the critical path and the span with the largest
 * self time are highlighted. Preset timings are illustrative.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import type { TracePreset, TraceWaterfallVizProps } from '../../types/viz.ts'
import { StepControls, VizFrame, useReducedMotion, useStepper } from '../kit.tsx'
import { DUR, prefersReducedMotion } from '../motion.tsx'
import { PRESET_TEXT, buildTrace, presetSpans, type SpanInfo } from './trace.ts'
import { Assumptions, Note, Seg, Toggle, cx } from './ui.tsx'

const NOTE = 'Illustrative trace: span timings are made up to show a pattern, not recorded from a real system.'
const PALETTE = ['var(--e-req)', 'var(--e-func)', 'var(--e-db)', 'var(--e-gor)', 'var(--e-iface)', 'var(--e-chan)', 'var(--e-ptr)']
const KIND_GLYPH: Record<string, string> = { server: '⇤', client: '⇥', internal: '◦', producer: '✉→', consumer: '→✉' }

const ms = (x: number) => `${Math.round(x * 10) / 10} ms`

export default function TraceViz(props: TraceWaterfallVizProps) {
  const reduced = useReducedMotion()
  const [preset, setPreset] = useState<TracePreset>(props.preset ?? 'checkout')
  const [showCrit, setShowCrit] = useState(true)
  const [showSlow, setShowSlow] = useState(true)
  const model = useMemo(() => {
    try {
      return buildTrace(props.spans?.length ? props.spans : presetSpans(preset))
    } catch {
      return null
    }
  }, [props.spans, preset])
  const byStart = useMemo(() => (model ? [...model.spans].sort((a, b) => a.start - b.start) : []), [model])
  const s = useStepper(byStart.length, 1100)
  const list = useRef<HTMLUListElement>(null)
  const selId = byStart[Math.min(s.index, byStart.length - 1)]?.id
  // The span reached by this step grows from its start time to its end, like a timer running.
  useEffect(() => {
    if (!selId || prefersReducedMotion()) return
    const bar = list.current?.querySelector<HTMLElement>(`[data-span-bar="${CSS.escape(selId)}"]`)
    const a = bar?.animate([{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], { duration: DUR.slow, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' })
    if (bar) bar.style.transformOrigin = 'left center'
    return () => a?.cancel()
  }, [selId])
  if (!model) return <p className="text-err">Trace waterfall: the trace has no spans.</p>
  const sel = byStart[Math.min(s.index, byStart.length - 1)]
  const revealed = new Set(byStart.slice(0, s.index + 1).map((x) => x.id))
  const total = model.end - model.start
  const services = [...new Set(model.spans.map((x) => x.service))]
  const color = (svc: string) => PALETTE[services.indexOf(svc) % PALETTE.length]
  const pct = (x: number) => ((x - model.start) / total) * 100
  const ticks = niceTicks(total)
  const critSelf = model.spans.filter((x) => model.critical.has(x.id)).reduce((a, x) => a + x.self, 0)

  return (
    <VizFrame title={props.title ?? 'Trace waterfall'} fidelity="model" fidelityNote={NOTE} footer={<span className="text-xs">{NOTE}</span>}>
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          {!props.spans?.length && (
            <Seg
              label="Trace"
              value={preset}
              onChange={(v) => { setPreset(v); s.reset() }}
              options={[
                { value: 'checkout', label: 'Checkout' },
                { value: 'n-plus-one', label: 'N+1 queries' },
                { value: 'fan-out', label: 'Fan-out' },
                { value: 'async-queue', label: 'Async queue' },
              ]}
            />
          )}
          <Toggle label="◆ critical path" checked={showCrit} onChange={setShowCrit} />
          <Toggle label="▨ largest self time" checked={showSlow} onChange={setShowSlow} />
        </div>
        {!props.spans?.length && <p className="text-xs text-ink-3">{PRESET_TEXT[preset]}</p>}
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-2">
          <span>
            trace duration <b className="font-mono text-ink">{ms(total)}</b>
          </span>
          <span>
            {model.spans.length} span{model.spans.length === 1 ? '' : 's'} · {services.length} service{services.length === 1 ? '' : 's'}
          </span>
          <span>
            critical path: {model.critical.size} spans, {ms(critSelf)} of self time
          </span>
          {model.errors.length > 0 && <span className="text-err">✕ {model.errors.length} error span(s)</span>}
        </div>

        <div className="overflow-x-auto rounded-lg border border-line">
          <div className="min-w-[640px]">
            <div className="grid grid-cols-[minmax(12rem,0.9fr)_2fr] border-b border-line bg-surface-2/60 text-[10px] text-ink-3">
              <span className="px-2 py-1">service · operation</span>
              <div className="relative h-5">
                {ticks.map((t) => (
                  <span key={t} className="absolute top-1 -translate-x-1/2 font-mono" style={{ left: `${(t / total) * 100}%` }}>
                    {t}
                  </span>
                ))}
              </div>
            </div>
            <ul ref={list} className="max-h-[26rem] overflow-y-auto" aria-label="Spans">
              {model.spans.map((sp) => {
                const i = byStart.indexOf(sp)
                const on = sel.id === sp.id
                const crit = showCrit && model.critical.has(sp.id)
                const slow = showSlow && model.slowest.id === sp.id
                const shown = revealed.has(sp.id)
                return (
                  <li key={sp.id}>
                    <button
                      type="button"
                      onClick={() => s.setIndex(i)}
                      aria-current={on ? 'true' : undefined}
                      aria-label={`${sp.service} ${sp.name}, starts at ${ms(sp.start)}, lasts ${ms(sp.duration)}, self ${ms(sp.self)}${crit ? ', on the critical path' : ''}${slow ? ', largest self time' : ''}${sp.status === 'error' ? ', error' : ''}`}
                      className={cx('grid w-full grid-cols-[minmax(12rem,0.9fr)_2fr] items-center text-left text-xs transition-[opacity,background-color] duration-300', on ? 'bg-accent-soft' : 'hover:bg-surface-2', !shown && 'opacity-35')}
                    >
                      <span className="flex min-w-0 items-center gap-1 px-2 py-1" style={{ paddingLeft: `${0.5 + sp.depth * 0.8}rem` }}>
                        <span aria-hidden className="inline-block h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: color(sp.service) }} />
                        <span className="shrink-0 text-ink-3">{sp.service}</span>
                        <span className={cx('truncate', crit ? 'font-semibold text-ink' : 'text-ink-2')}>{sp.name}</span>
                        {crit && <span aria-hidden className="text-accent">◆</span>}
                        {sp.status === 'error' && <span className="text-err">✕</span>}
                      </span>
                      <span className="relative block h-6">
                        {ticks.map((t) => (
                          <span key={t} aria-hidden className="absolute top-0 h-full border-l border-line/60" style={{ left: `${(t / total) * 100}%` }} />
                        ))}
                        <span
                          aria-hidden
                          data-span-bar={sp.id}
                          className="absolute top-1 h-4 rounded-sm"
                          style={{
                            left: `${pct(sp.start)}%`,
                            width: `max(2px, ${(sp.duration / total) * 100}%)`,
                            background: color(sp.service),
                            opacity: crit || !showCrit ? 0.9 : 0.4,
                            outline: slow ? '2px solid var(--err)' : sp.status === 'error' ? '2px dashed var(--err)' : crit ? '1.5px solid var(--ink)' : undefined,
                            backgroundImage: slow ? 'repeating-linear-gradient(45deg, transparent 0 4px, rgba(255,255,255,.45) 4px 7px)' : undefined,
                            transition: reduced ? undefined : 'opacity 200ms',
                          }}
                        />
                        <span className="absolute top-1 whitespace-nowrap pl-1 font-mono text-[10px] leading-4 text-ink-2" style={{ left: `min(calc(${pct(sp.end)}% + 2px), calc(100% - 4.5rem))` }}>
                          {ms(sp.duration)}
                          {slow && ' ▨'}
                        </span>
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
          </div>
        </div>

        <SpanDetail sp={sel} model={model} total={total} />
        <StepControls s={s} label="Trace steps (one span per step, in start order)" />
        <p className="text-[11px] text-ink-3">
          ◆ critical path = the chain of spans the request was actually waiting on (the last-finishing child at each level). ▨ = span with the largest self time (time not covered by its children). ✕ / dashed = error status. ⇤ server, ⇥ client, ✉ messaging. Click a span or use the step controls.
        </p>
        <Assumptions
          items={[
            'Span timings are illustrative. Real traces come from instrumented services (for example the OpenTelemetry Go SDK) exported to a trace backend.',
            'Critical path: walk back from the end of each span to the child that finished last before that point, then repeat from that child\'s start. Children that end after their parent (async consumers) are left out of the request\'s critical path.',
            'Self time = span duration minus the union of its children\'s time. It includes work the span did itself and any gaps it spent waiting on something not instrumented.',
            'Clocks are assumed to be synchronised; in real traces, skew between hosts can make a child appear to start before its parent.',
          ]}
        />
      </div>
    </VizFrame>
  )
}

function SpanDetail({ sp, model, total }: { sp: SpanInfo; model: ReturnType<typeof buildTrace>; total: number }) {
  const crit = model.critical.has(sp.id)
  const parent = sp.parent ? model.byId.get(sp.parent) : undefined
  const text =
    `${sp.service} · ${sp.name}${sp.kind ? ` (${KIND_GLYPH[sp.kind] ?? ''} ${sp.kind} span)` : ''}: starts at ${ms(sp.start)}, lasts ${ms(sp.duration)} (${Math.round((sp.duration / total) * 100)} % of the trace), self time ${ms(sp.self)}. ` +
    (parent ? `Child of “${parent.name}”. ` : 'Root span. ') +
    (crit ? 'On the critical path: making it faster shortens the request. ' : 'Not on the critical path: something else finished later, so speeding this up alone would not shorten the request. ') +
    (model.slowest.id === sp.id ? 'It has the largest self time in the trace: look here first. ' : '') +
    (sp.status === 'error' ? 'Status: error. ' : '')
  return (
    <div className="space-y-1">
      <Note>{text}</Note>
      {sp.attrs && Object.keys(sp.attrs).length > 0 && (
        <dl className="flex flex-wrap gap-x-3 gap-y-0.5 font-mono text-[11px] text-ink-2">
          {Object.entries(sp.attrs).map(([k, v]) => (
            <div key={k}>
              <dt className="inline text-ink-3">{k}=</dt>
              <dd className="inline">{String(v)}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  )
}

function niceTicks(total: number): number[] {
  const raw = total / 5
  const mag = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 5, 10].map((m) => m * mag).find((x) => x >= raw) ?? raw
  const out: number[] = []
  for (let t = 0; t <= total + 1e-9; t += step) out.push(Math.round(t))
  return out
}
