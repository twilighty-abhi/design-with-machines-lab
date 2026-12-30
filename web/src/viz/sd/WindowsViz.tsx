/**
 * VizSpec 'stream-windows': event time vs processing time. Events arrive one
 * per step (in processing-time order); the watermark trails the largest event
 * time seen; windows fire when the watermark passes their end; late events
 * update a fired window within the allowed lateness or are dropped.
 */
import { useMemo, useState } from 'react'
import type { StreamWindowsVizProps } from '../../types/viz.ts'
import { StepControls, VizFrame, useReducedMotion, useStepper } from '../kit.tsx'
import { MotionSvg } from '../motion.tsx'
import { DEFAULT_EVENTS, simulateWindows, winLabel, type EventFate, type WinState } from './windows.ts'
import { Assumptions, Note, Range, Seg, cx } from './ui.tsx'

const NOTE = 'Simulation: a hand-made event set and a simplified windowing engine (Flink/Beam-style event-time rules). Not a real stream processor.'
const FATE_GLYPH: Record<EventFate, string> = { 'on-time': '●', 'late-accepted': '◆', dropped: '✕' }
const FATE_TEXT: Record<EventFate, string> = { 'on-time': 'on time', 'late-accepted': 'late, accepted', dropped: 'late, dropped' }
const FATE_COLOR: Record<EventFate, string> = { 'on-time': 'var(--e-chan)', 'late-accepted': 'var(--warn)', dropped: 'var(--err)' }

export default function WindowsViz(props: StreamWindowsVizProps) {
  const reduced = useReducedMotion()
  const events = props.events?.length ? props.events : DEFAULT_EVENTS
  const [win, setWin] = useState<'tumbling' | 'sliding'>(props.window ?? 'tumbling')
  const [size, setSize] = useState(props.size ?? 10)
  const [slide, setSlide] = useState(props.slide ?? Math.max(1, Math.round((props.size ?? 10) / 2)))
  const [delay, setDelay] = useState(props.watermarkDelay ?? 4)
  const [lateness, setLateness] = useState(props.allowedLateness ?? 0)
  const cfg = useMemo(() => ({ window: win, size, slide: Math.min(slide, size), delay, lateness }), [win, size, slide, delay, lateness])
  const steps = useMemo(() => simulateWindows(cfg, events), [cfg, events])
  const s = useStepper(steps.length, 1300)
  const cur = steps[Math.min(s.index, steps.length - 1)]
  const order = useMemo(() => events.map((e, i) => ({ ...e, i })).sort((a, b) => a.arrival - b.arrival || a.i - b.i), [events])
  const maxT = Math.max(...events.map((e) => e.eventTime)) + 1
  const span = Math.ceil((maxT + size) / 5) * 5
  const fin = steps.at(-1)!
  const dropped = [...fin.arrived.values()].filter((f) => f === 'dropped').length

  return (
    <VizFrame title="Event-time windows and watermarks" fidelity="model" fidelityNote={NOTE} footer={<span className="text-xs">{NOTE}</span>}>
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <Seg label="Windows" value={win} onChange={setWin} options={[{ value: 'tumbling', label: 'Tumbling' }, { value: 'sliding', label: 'Sliding' }]} />
          <Range label="Size" value={size} min={4} max={15} onChange={setSize} unit=" s" />
          {win === 'sliding' && <Range label="Slide" value={Math.min(slide, size)} min={1} max={size} onChange={setSlide} unit=" s" />}
          <Range label="Watermark delay" value={delay} min={0} max={12} onChange={setDelay} unit=" s" />
          <Range label="Allowed lateness" value={lateness} min={0} max={15} onChange={setLateness} unit=" s" />
        </div>
        <p className="text-xs text-ink-3">
          Whole run with these settings: {dropped} of {events.length} events dropped as too late; {fin.windows.filter((w) => w.emits > 1).length} window(s) emitted an updated result.
        </p>

        <Axis cur={cur} order={order} span={span} size={size} reduced={reduced} />

        <div>
          <p className="mb-1 text-[11px] font-semibold text-ink-3">Arrival (processing-time) order</p>
          <ol className="flex flex-wrap gap-1" aria-label="Events in arrival order">
            {order.map((e, k) => {
              const fate = cur.arrived.get(e.id)
              const now = cur.ev === e.i
              return (
                <li key={e.id}>
                  <button
                    type="button"
                    onClick={() => s.setIndex(k)}
                    aria-current={now ? 'step' : undefined}
                    aria-label={`${e.id}: event time ${e.eventTime} s, arrives ${e.arrival} s${fate ? `, ${FATE_TEXT[fate]}` : ', not arrived yet'}`}
                    className={cx('rounded-md border px-1.5 py-0.5 font-mono text-[11px]', now ? 'border-accent bg-accent-soft text-ink' : fate ? 'border-line text-ink-2 hover:bg-surface-2' : 'border-dashed border-line text-ink-3 hover:bg-surface-2')}
                  >
                    <span aria-hidden style={{ color: fate ? FATE_COLOR[fate] : undefined }}>{fate ? FATE_GLYPH[fate] : '○'}</span> {e.id} <span className="text-ink-3">et {e.eventTime} · pt {e.arrival}</span>
                  </button>
                </li>
              )
            })}
          </ol>
        </div>

        <Note>{cur.note}</Note>
        <StepControls s={s} label="Stream steps (one arriving event per step)" />

        <Results windows={cur.windows} fired={cur.fired} updated={cur.updated} />

        <p className="text-[11px] text-ink-3">
          ● on time · ◆ late but accepted (window re-emits) · ✕ too late, dropped · ○ not arrived yet. et = event time, pt = processing (arrival) time, in seconds. The dashed line is the watermark: the processor's guess that no events older than it will still arrive.
        </p>
        <Assumptions
          items={[
            'Watermark = largest event time seen so far − a fixed delay (a bounded-out-of-orderness heuristic). It is a guess: an event older than the watermark can still arrive, and is then late.',
            'A window [start, end) fires once when the watermark reaches its end. A late event for a fired window is added and the window emits an updated result until the watermark passes end + allowed lateness; after that it is dropped (real systems can route it to a side output).',
            'One partition, one key space, events counted per window; no parallelism, no per-partition watermarks (a real job takes the minimum across inputs).',
            'The processing-time column counts events by arrival time over the same intervals, to show how processing-time windows mis-assign delayed events.',
            'The final step sends a +∞ watermark, as a bounded (finite) source does at end of input.',
          ]}
        />
      </div>
    </VizFrame>
  )
}

function Axis({ cur, order, span, size }: { cur: ReturnType<typeof simulateWindows>[number]; order: { id: string; eventTime: number; arrival: number; i: number }[]; span: number; size: number; reduced: boolean }) {
  const W = 640
  const L = 20
  const x = (t: number) => L + (t / span) * (W - 2 * L)
  const wins = cur.windows
  const sliding = wins.length > 1 && wins[1].start - wins[0].start < wins[0].end - wins[0].start
  const lanes = sliding ? Math.ceil(size / (wins[1].start - wins[0].start)) : 1
  const laneOf = (i: number) => (sliding ? i % lanes : 0)
  const bandTop = 18
  const bandH = 22
  const evY = bandTop + lanes * (bandH + 4) + 18
  const H = evY + 40
  const wm = cur.watermark
  const wmX = wm === Infinity ? W - L : wm === -Infinity ? null : x(Math.max(0, Math.min(span, wm)))
  const stacks = new Map<number, number>()
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={`Event-time axis. Watermark ${wm === Infinity ? '+∞' : wm === -Infinity ? 'not set' : wm}. ${wins.filter((w) => w.status !== 'open').length} windows fired.`}>
      <text x={L} y={11} fontSize="10" fill="var(--ink-3)">
        event time (s) →
      </text>
      {wins.map((w, i) => {
        const y = bandTop + laneOf(i) * (bandH + 4)
        const isFired = cur.fired.includes(w.start)
        const isUpd = cur.updated.includes(w.start)
        const tone = w.status === 'open' ? 'var(--ink-3)' : w.status === 'fired' ? 'var(--ok)' : 'var(--e-db)'
        return (
          <g key={w.start}>
            <rect
              className="motion-paint"
              x={x(w.start) + 1}
              y={y}
              width={Math.max(2, x(w.end) - x(w.start) - 2)}
              height={bandH}
              rx="4"
              fill={w.status === 'open' ? 'var(--surface-2)' : tone}
              fillOpacity={w.status === 'open' ? 1 : 0.16}
              stroke={isFired || isUpd ? 'var(--accent)' : tone}
              strokeWidth={isFired || isUpd ? 2.5 : 1}
              strokeDasharray={w.status === 'open' ? '4 3' : undefined}
            />
            <text x={(x(w.start) + x(w.end)) / 2} y={y + 15} textAnchor="middle" fontSize="10" fill="var(--ink)" fontFamily="var(--font-mono)">
              {winLabel(w)} {w.status === 'open' ? `open: ${w.count}` : `${w.status === 'fired' ? 'fired' : 'final'}: ${w.emitted}${w.emits > 1 ? ` (×${w.emits})` : ''}`}
            </text>
          </g>
        )
      })}
      <line x1={L} x2={W - L} y1={evY} y2={evY} stroke="var(--line)" />
      {Array.from({ length: Math.floor(span / 5) + 1 }, (_, k) => k * 5).map((t) => (
        <g key={t}>
          <line x1={x(t)} x2={x(t)} y1={evY - 3} y2={evY + 3} stroke="var(--ink-3)" />
          <text x={x(t)} y={evY + 30} fontSize="9" textAnchor="middle" fill="var(--ink-3)" fontFamily="var(--font-mono)">
            {t}
          </text>
        </g>
      ))}
      {order.map((e) => {
        const fate = cur.arrived.get(e.id)
        const k = stacks.get(e.eventTime) ?? 0
        stacks.set(e.eventTime, k + 1)
        const cy = evY - 8 - k * 11
        const now = cur.ev === e.i
        return (
          <g key={e.id}>
            <MotionSvg as="circle" className={now ? 'motion-paint motion-pop' : 'motion-paint'} duration={220} cx={x(e.eventTime)} cy={cy} r={now ? 6 : 4.5} fill={fate ? FATE_COLOR[fate] : 'none'} stroke={fate ? 'var(--surface)' : 'var(--ink-3)'} strokeDasharray={fate ? undefined : '2 2'} strokeWidth={now ? 2 : 1} />
            {fate === 'dropped' && (
              <text x={x(e.eventTime)} y={cy + 3.5} textAnchor="middle" fontSize="9" fill="var(--surface)" fontWeight="700">
                ✕
              </text>
            )}
            {now && (
              <text x={x(e.eventTime)} y={evY + 16} textAnchor="middle" fontSize="10" fontWeight="600" fill="var(--ink)">
                {e.id}
              </text>
            )}
          </g>
        )
      })}
      {wmX !== null && (
        <g>
          {/* The watermark glides forward as event time advances (instant under reduced motion). */}
          <MotionSvg as="line" x1={wmX} x2={wmX} y1={bandTop - 6} y2={evY + 6} stroke="var(--accent)" strokeWidth="2" strokeDasharray="5 3" />
          <MotionSvg as="text" x={Math.min(wmX + 4, W - 90)} y={evY + 18} fontSize="10" fill="var(--accent)" fontWeight="600">
            watermark {wm === Infinity ? '+∞' : wm}
          </MotionSvg>
        </g>
      )}
    </svg>
  )
}

function Results({ windows, fired, updated }: { windows: WinState[]; fired: number[]; updated: number[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-xs">
        <caption className="mb-1 text-left text-[11px] font-semibold text-ink-3">Window results</caption>
        <thead className="text-ink-3">
          <tr>
            <th className="px-2 py-1 font-medium">window</th>
            <th className="px-2 py-1 font-medium">status</th>
            <th className="px-2 py-1 font-medium">count (event time)</th>
            <th className="px-2 py-1 font-medium">last emitted</th>
            <th className="px-2 py-1 font-medium">results emitted</th>
            <th className="px-2 py-1 font-medium" title="Counting by arrival time over the same interval">count if windowed by processing time</th>
          </tr>
        </thead>
        <tbody className="font-mono">
          {windows.map((w) => {
            const hot = fired.includes(w.start) || updated.includes(w.start)
            return (
              <tr key={w.start} className={cx('border-t border-line transition-colors duration-300', hot && 'bg-accent-soft')}>
                <td className="px-2 py-0.5">{winLabel(w)}</td>
                <td className="px-2 py-0.5">{w.status === 'open' ? '○ open' : w.status === 'fired' ? '✓ fired (accepting late)' : '■ final'}{hot ? (updated.includes(w.start) ? ' · updated now' : ' · fired now') : ''}</td>
                <td className="px-2 py-0.5">{w.count}</td>
                <td className="px-2 py-0.5">{w.emitted ?? '—'}</td>
                <td className="px-2 py-0.5">{w.emits}</td>
                <td className={cx('px-2 py-0.5', w.procCount !== w.count && w.status !== 'open' && 'text-warn')}>{w.procCount}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
