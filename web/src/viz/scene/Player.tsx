/**
 * Building blocks of the story player: step rail, metric strip, playback controls, legend
 * and the keyboard hook. Used by the story page and by the embeddable `scene` viz.
 */
import { useEffect, useLayoutEffect, useRef } from 'react'
import type { PacketKind, Story, StoryChapter, StoryMetric, StoryStep } from '../../types/story.ts'
import { chapterMeta } from './chapters.ts'
import { Icon } from '../../components/icons.tsx'
import { cx } from '../../components/ui.tsx'
import { easeOut } from './iso.ts'
import { formatMetric } from './format.ts'
import { packetIcon, packetLabel } from './packets.ts'


/** Clickable steps grouped into chapter runs; the chapter is named in text above each run. */
export function StepRail({ steps, index, onPick, compact = false }: { steps: StoryStep[]; index: number; onPick: (i: number) => void; compact?: boolean }) {
  const runs: { chapter: StoryChapter; items: number[] }[] = []
  steps.forEach((s, i) => {
    const last = runs[runs.length - 1]
    if (last && last.chapter === s.chapter) last.items.push(i)
    else runs.push({ chapter: s.chapter, items: [i] })
  })
  const current = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const el = current.current
    const rail = el?.closest('.sc-rail')
    if (!el || !rail) return
    const r = el.getBoundingClientRect()
    const rr = rail.getBoundingClientRect()
    if (r.left < rr.left + 24 || r.right > rr.right - 24) rail.scrollBy({ left: r.left - rr.left - rr.width / 2 + r.width / 2, behavior: 'smooth' })
  }, [index])
  return (
    <nav aria-label="Story steps" className="sc-rail -mx-1 overflow-x-auto px-1 pb-1">
      <ol className="flex min-w-max items-start gap-3">
        {runs.map((run, ri) => {
          const m = chapterMeta[run.chapter]
          return (
            <li key={ri} className="flex flex-col gap-1">
              <span className="pl-1 text-[0.625rem] font-semibold uppercase tracking-[0.08em]" style={{ color: m.color }}>{m.label}</span>
              <ol className="flex gap-1">
                {run.items.map((i) => {
                  const s = steps[i]
                  const on = i === index
                  const seen = i < index
                  return (
                    <li key={i}>
                      <button
                        ref={on ? current : undefined}
                        type="button"
                        onClick={() => onPick(i)}
                        aria-current={on ? 'step' : undefined}
                        aria-label={`Step ${i + 1}: ${s.short} (${m.label})`}
                        title={s.title}
                        className={cx(
                          'group flex flex-col items-center gap-1 rounded-lg px-1.5 py-1 text-center transition-colors',
                          compact ? 'w-[3.6rem]' : 'w-[4.6rem]',
                          on ? 'bg-surface shadow-card ring-1 ring-line' : 'hover:bg-surface-2',
                        )}
                      >
                        <span
                          className={cx('flex h-6 w-6 items-center justify-center rounded-full border-2 text-[0.6875rem] font-semibold tabular-nums transition-all', on && 'scale-110')}
                          style={{
                            borderColor: m.color,
                            background: on ? m.color : seen ? `color-mix(in oklab, ${m.color} 22%, var(--surface))` : 'var(--surface)',
                            color: on ? 'var(--surface)' : 'var(--ink-2)',
                          }}
                        >
                          {seen ? <Icon name="check" size={11} className="[stroke-width:3]" /> : i + 1}
                        </span>
                        <span className={cx('line-clamp-2 text-[0.6875rem] leading-tight', on ? 'font-semibold text-ink' : 'text-ink-3 group-hover:text-ink-2')}>{s.short}</span>
                      </button>
                    </li>
                  )
                })}
              </ol>
            </li>
          )
        })}
      </ol>
    </nav>
  )
}

function MetricValue({ value, unit, reduced }: { value: number | string | undefined; unit: StoryMetric['unit']; reduced: boolean }) {
  const ref = useRef<HTMLSpanElement>(null)
  const cur = useRef<number | undefined>(undefined)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    if (typeof value !== 'number') { el.textContent = formatMetric(value, unit); cur.current = undefined; return }
    const from = cur.current
    if (reduced || from === undefined || from === value) { el.textContent = formatMetric(value, unit); cur.current = value; return }
    const ints = Number.isInteger(value) && Number.isInteger(from)
    const t0 = performance.now()
    let raf = 0
    const step = (now: number) => {
      const k = easeOut(Math.min(1, (now - t0) / 750))
      let v = from + (value - from) * k
      if (ints) v = Math.round(v)
      cur.current = v
      el.textContent = formatMetric(k >= 1 ? value : v, unit)
      if (k < 1) raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [value, unit, reduced])
  return <span ref={ref} aria-hidden />
}

const colsAt: Record<number, string> = { 1: '', 2: '', 3: 'sm:grid-cols-3', 4: 'sm:grid-cols-4', 5: 'sm:grid-cols-5' }

/** Live numbers for the current step; numbers count to their new value, ▲/▼ shows the change. */
export function MetricStrip({ metrics, values, prev, reduced }: { metrics: StoryMetric[]; values: Record<string, number | string> | undefined; prev: Record<string, number | string> | undefined; reduced: boolean }) {
  if (!metrics.length) return null
  return (
    <dl className={cx('grid gap-px overflow-hidden rounded-xl border border-line bg-line', metrics.length === 1 ? 'grid-cols-1' : 'grid-cols-2', colsAt[Math.min(metrics.length, 5)])}>
      {metrics.map((m) => {
        const v = values?.[m.id]
        const p = prev?.[m.id]
        const diff = typeof v === 'number' && typeof p === 'number' ? v - p : 0
        const good = diff === 0 || !m.good ? null : m.good === 'low' ? diff < 0 : diff > 0
        const tone = good === null ? 'text-ink-3' : good ? 'text-ok' : 'text-err'
        return (
          <div key={m.id} className="min-w-0 bg-surface px-3 py-2">
            <dt className="truncate text-[0.6875rem] font-medium text-ink-3">{m.label}</dt>
            <dd className="mt-0.5 flex flex-wrap items-baseline gap-x-1.5">
              <span className="font-mono text-[1.05rem] font-semibold tabular-nums tracking-tight text-ink">
                <MetricValue value={v} unit={m.unit} reduced={reduced} />
                <span className="sr-only">{formatMetric(v, m.unit)}</span>
              </span>
              {diff !== 0 && (
                <span className={cx('text-[0.6875rem] font-semibold tabular-nums', tone)}>
                  <span aria-hidden>{diff > 0 ? '▲' : '▼'}</span>
                  <span className="sr-only">{diff > 0 ? 'up' : 'down'} by</span> {formatMetric(Math.abs(diff), m.unit)}
                  {good !== null && <span className="sr-only">{good ? ', better' : ', worse'}</span>}
                </span>
              )}
            </dd>
          </div>
        )
      })}
    </dl>
  )
}

const SPEEDS = [0.5, 1, 2]

export function PlayerControls({ index, count, onPrev, onNext, paused, onTogglePause, speed, onSpeed, reduced }: {
  index: number; count: number; onPrev: () => void; onNext: () => void
  paused: boolean; onTogglePause: () => void; speed: number; onSpeed: (s: number) => void; reduced: boolean
}) {
  const base = 'inline-flex h-8 items-center justify-center gap-1 rounded-lg border px-2.5 text-[0.8125rem] font-medium disabled:cursor-not-allowed disabled:opacity-40'
  const btn = base + ' border-line bg-surface text-ink-2 hover:border-ink-3/50 hover:text-ink'
  const primary = base + ' border-accent bg-accent text-on-accent hover:bg-accent/90'
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" className={btn} onClick={onPrev} disabled={index === 0} aria-label="Previous step" title="Previous step (← or k)"><Icon name="arrowLeft" size={15} /><span className="hidden sm:inline">Back</span></button>
      <button type="button" className={primary} onClick={onNext} disabled={index >= count - 1} aria-label="Next step" title="Next step (→ or j)"><span>Next</span><Icon name="arrowRight" size={15} /></button>
      <span className="px-1 font-mono text-xs tabular-nums text-ink-3" aria-live="polite">{index + 1} / {count}</span>
      <span className="ml-auto flex items-center gap-2">
        {reduced ? (
          <span className="text-xs text-ink-3" title="Reduce motion is on: flows are drawn as arrows">Motion reduced · flows as arrows</span>
        ) : (
          <>
            <button type="button" className={btn} onClick={onTogglePause} aria-pressed={paused} title={paused ? 'Resume packets (Space)' : 'Pause packets (Space)'}>
              <Icon name={paused ? 'play' : 'pause'} size={14} />{paused ? 'Resume' : 'Pause'}
            </button>
            <span role="group" aria-label="Packet speed" className="inline-flex overflow-hidden rounded-lg border border-line">
              {SPEEDS.map((s) => (
                <button key={s} type="button" onClick={() => onSpeed(s)} aria-pressed={speed === s} className={cx('h-8 px-2 font-mono text-xs tabular-nums', speed === s ? 'bg-ink text-bg' : 'bg-surface text-ink-3 hover:text-ink')}>{s}×</button>
              ))}
            </span>
          </>
        )}
      </span>
    </div>
  )
}

export function PacketLegend({ legend }: { legend: Story['legend'] }) {
  if (!legend.length) return null
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-ink-2" aria-label="Packet legend">
      {legend.map((l) => {
        const kind: PacketKind = typeof l === 'string' ? l : l.kind
        const label = typeof l === 'string' ? packetLabel[kind] : l.label
        return (
          <li key={kind + label} className="flex items-center gap-1.5">
            <span className="sc-legend-ico inline-flex" dangerouslySetInnerHTML={{ __html: packetIcon(kind) }} />
            {label}
          </li>
        )
      })}
    </ul>
  )
}
