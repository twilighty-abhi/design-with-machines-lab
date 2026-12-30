/**
 * Building blocks of the story player: step rail, metric strip, playback controls, legend
 * and the keyboard hook. Used by the story page and by the embeddable `scene` viz.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { PacketKind, Story, StoryChapter, StoryMetric, StoryStep } from '../../types/story.ts'
import { chapterMeta } from './chapters.ts'
import { Icon } from '../../components/icons.tsx'
import { cx } from '../../components/ui.tsx'
import { easeOut } from './iso.ts'
import { formatMetric } from './format.ts'
import { packetIcon, packetLabel } from './packets.ts'


const prefersReduced = () =>
  typeof window !== 'undefined' &&
  (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || document.documentElement.classList.contains('reduce-motion'))

/**
 * Clickable steps grouped into chapter runs; the chapter is named in text above each run and that
 * name stays pinned to the left edge while its run is scrolled. The rail scrolls sideways when
 * the steps do not fit, fades its edges to show there is more, and keeps the current step in view
 * (instantly on first paint, smoothly after).
 */
export function StepRail({ steps, index, onPick, compact = false }: { steps: StoryStep[]; index: number; onPick: (i: number) => void; compact?: boolean }) {
  const runs: { chapter: StoryChapter; items: number[] }[] = []
  steps.forEach((s, i) => {
    const last = runs[runs.length - 1]
    if (last && last.chapter === s.chapter) last.items.push(i)
    else runs.push({ chapter: s.chapter, items: [i] })
  })
  const railRef = useRef<HTMLElement>(null)
  const current = useRef<HTMLButtonElement>(null)
  const first = useRef(true)
  const [edges, setEdges] = useState({ l: false, r: false })

  // which edges hide steps: drives the fade mask
  useEffect(() => {
    const rail = railRef.current
    if (!rail) return
    let raf = 0
    const measure = () => {
      raf = 0
      const l = rail.scrollLeft > 2
      const r = rail.scrollLeft + rail.clientWidth < rail.scrollWidth - 2
      setEdges((e) => (e.l === l && e.r === r ? e : { l, r }))
    }
    const queue = () => { if (!raf) raf = requestAnimationFrame(measure) }
    measure()
    rail.addEventListener('scroll', queue, { passive: true })
    const ro = new ResizeObserver(queue)
    ro.observe(rail)
    if (rail.firstElementChild) ro.observe(rail.firstElementChild)
    return () => { rail.removeEventListener('scroll', queue); ro.disconnect(); cancelAnimationFrame(raf) }
  }, [])

  // keep the current step comfortably inside the rail
  useLayoutEffect(() => {
    const el = current.current
    const rail = railRef.current
    if (!el || !rail || rail.scrollWidth <= rail.clientWidth) { first.current = false; return }
    const r = el.getBoundingClientRect()
    const rr = rail.getBoundingClientRect()
    const pad = 48
    if (first.current || r.left < rr.left + pad || r.right > rr.right - pad) {
      const left = Math.max(0, Math.min(rail.scrollWidth - rail.clientWidth, rail.scrollLeft + r.left - rr.left - rr.width / 2 + r.width / 2))
      rail.scrollTo({ left, behavior: first.current || prefersReduced() ? 'instant' : 'smooth' })
    }
    first.current = false
  }, [index, steps.length])

  const fade = '1.75rem'
  const mask = edges.l || edges.r
    ? `linear-gradient(to right, ${edges.l ? 'transparent' : '#000'}, #000 ${edges.l ? fade : '0px'}, #000 calc(100% - ${edges.r ? fade : '0px'}), ${edges.r ? 'transparent' : '#000'})`
    : undefined
  return (
    <nav ref={railRef} aria-label="Story steps" className="sc-rail -mx-1 overflow-x-auto overscroll-x-contain px-1 pb-1" style={{ maskImage: mask, WebkitMaskImage: mask }}>
      <ol className="flex w-max min-w-full items-start gap-3">
        {runs.map((run) => {
          const m = chapterMeta[run.chapter]
          return (
            <li key={run.items[0]} className="flex flex-col gap-1">
              <span className="sticky self-start whitespace-nowrap pl-1 pr-2 text-[0.625rem] font-semibold uppercase leading-4 tracking-[0.08em]" style={{ color: m.color, left: edges.l ? fade : 0 }}>{m.label}</span>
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
                        aria-label={`Step ${i + 1}: ${s.short} (${m.label}${seen ? ', seen' : ''})`}
                        title={s.title}
                        className={cx(
                          'group flex flex-col items-center gap-1 rounded-lg px-1.5 py-1 text-center transition-[background-color,box-shadow] duration-200',
                          compact ? 'w-[3.6rem]' : 'w-[4.6rem]',
                          on ? 'bg-surface shadow-card ring-1 ring-line' : 'hover:bg-surface-2',
                        )}
                      >
                        <span
                          className={cx('flex h-6 w-6 items-center justify-center rounded-full border-2 text-[0.6875rem] font-semibold tabular-nums transition-[transform,background-color,color] duration-200 motion-reduce:transition-none', on && 'scale-110')}
                          style={{
                            borderColor: m.color,
                            background: on ? m.color : seen ? `color-mix(in oklab, ${m.color} 22%, var(--surface))` : 'var(--surface)',
                            color: on ? 'var(--surface)' : 'var(--ink-2)',
                          }}
                        >
                          {seen ? <Icon name="check" size={11} className="[stroke-width:3]" /> : i + 1}
                        </span>
                        <span className={cx('line-clamp-2 min-h-[2lh] text-[0.6875rem] leading-tight', on ? 'font-semibold text-ink' : 'text-ink-3 group-hover:text-ink-2')}>{s.short}</span>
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
      const text = formatMetric(k >= 1 ? value : v, unit)
      if (el.textContent !== text) el.textContent = text
      if (k < 1) raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [value, unit, reduced])
  return <span ref={ref} aria-hidden />
}

const colsAt: Record<number, string> = { 1: '', 2: '', 3: 'sm:grid-cols-3', 4: 'sm:grid-cols-4', 5: 'sm:grid-cols-5' }

/**
 * Live numbers for the current step; numbers count to their new value, ▲/▼ shows the change from
 * the step before (`since` is that step's number, for the tooltip). Every cell keeps the same
 * three lines (label, value, change) whatever the values, so the strip never changes height and
 * the scene under it never moves while stepping.
 */
export function MetricStrip({ metrics, values, prev, reduced, since }: { metrics: StoryMetric[]; values: Record<string, number | string> | undefined; prev: Record<string, number | string> | undefined; reduced: boolean; since?: number }) {
  if (!metrics.length) return null
  return (
    <dl className={cx('grid shrink-0 gap-px overflow-hidden rounded-xl border border-line bg-line', metrics.length === 1 ? 'grid-cols-1' : 'grid-cols-2', colsAt[Math.min(metrics.length, 5)])}>
      {metrics.map((m) => {
        const v = values?.[m.id]
        const p = prev?.[m.id]
        const diff = typeof v === 'number' && typeof p === 'number' ? v - p : 0
        const shown = diff !== 0 && formatMetric(Math.abs(diff), m.unit)
        const good = !shown || !m.good ? null : m.good === 'low' ? diff < 0 : diff > 0
        const tone = good === null ? 'text-ink-3' : good ? 'text-ok' : 'text-err'
        return (
          <div key={m.id} className="min-w-0 bg-surface px-3 py-2">
            <dt className="truncate text-[0.6875rem] font-medium leading-4 text-ink-3" title={m.label}>{m.label}</dt>
            <dd className="mt-0.5 min-w-0">
              <span className="block truncate font-mono text-[1.05rem] font-semibold leading-6 tabular-nums tracking-tight text-ink">
                <MetricValue value={v} unit={m.unit} reduced={reduced} />
                <span className="sr-only">{formatMetric(v, m.unit)}</span>
              </span>
              <span className={cx('block h-4 truncate text-[0.6875rem] font-semibold leading-4 tabular-nums', tone)} title={shown && since ? `Change from step ${since}` : undefined}>
                {shown ? (
                  <>
                    <span aria-hidden>{diff > 0 ? '▲' : '▼'}</span>
                    <span className="sr-only">{diff > 0 ? 'up' : 'down'} by</span> {shown}
                    {good !== null && <span className="sr-only">{good ? ', better' : ', worse'}</span>}
                  </>
                ) : null}
              </span>
            </dd>
          </div>
        )
      })}
    </dl>
  )
}

const SPEEDS = [0.5, 1, 2]

export function PlayerControls({ index, count, onPrev, onNext, paused, onTogglePause, speed, onSpeed, reduced, label }: {
  index: number; count: number; onPrev: () => void; onNext: () => void
  paused: boolean; onTogglePause: () => void; speed: number; onSpeed: (s: number) => void; reduced: boolean
  /** The current step's title, read out with the step count. */
  label?: string
}) {
  const base = 'inline-flex h-8 items-center justify-center gap-1 rounded-lg border px-2.5 text-[0.8125rem] font-medium transition-colors aria-disabled:cursor-not-allowed aria-disabled:opacity-40'
  const btn = base + ' border-line bg-surface text-ink-2 hover:border-ink-3/50 hover:text-ink aria-disabled:hover:border-line aria-disabled:hover:text-ink-2'
  const primary = base + ' border-accent bg-accent text-on-accent hover:bg-accent/90 aria-disabled:hover:bg-accent'
  // aria-disabled rather than disabled: a disabled button drops keyboard focus to <body>
  const atStart = index === 0
  const atEnd = index >= count - 1
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" className={btn} onClick={() => { if (!atStart) onPrev() }} aria-disabled={atStart || undefined} aria-label="Previous step" title="Previous step (← or k)"><Icon name="arrowLeft" size={15} /><span className="hidden sm:inline">Back</span></button>
      <button type="button" className={primary} onClick={() => { if (!atEnd) onNext() }} aria-disabled={atEnd || undefined} aria-label="Next step" title="Next step (→ or j)"><span>Next</span><Icon name="arrowRight" size={15} /></button>
      <span className="min-w-[4.5rem] px-1 font-mono text-xs tabular-nums text-ink-3" aria-live="polite" aria-atomic="true">
        <span className="sr-only">Step </span>{index + 1} / {count}{label && <span className="sr-only">: {label}</span>}
      </span>
      <span className="ml-auto flex items-center gap-2">
        {reduced ? (
          <span className="text-xs text-ink-3" title="Reduce motion is on: flows are drawn as arrows">Motion reduced · flows as arrows</span>
        ) : (
          <>
            <button type="button" className={cx(btn, 'w-[6.25rem]')} onClick={onTogglePause} aria-pressed={paused} title={paused ? 'Resume packets (Space)' : 'Pause packets (Space)'}>
              <Icon name={paused ? 'play' : 'pause'} size={14} />{paused ? 'Resume' : 'Pause'}
            </button>
            <span role="group" aria-label="Packet speed" className="inline-flex overflow-hidden rounded-lg border border-line">
              {SPEEDS.map((s) => (
                <button key={s} type="button" onClick={() => onSpeed(s)} aria-pressed={speed === s} className={cx('h-8 px-2 font-mono text-xs tabular-nums transition-colors', speed === s ? 'bg-ink text-bg' : 'bg-surface text-ink-3 hover:text-ink')}>{s}×</button>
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
          <li key={kind + label} className="flex items-center gap-1.5 whitespace-nowrap">
            <span className="sc-legend-ico inline-flex shrink-0" aria-hidden dangerouslySetInnerHTML={{ __html: packetIcon(kind) }} />
            {label}
          </li>
        )
      })}
    </ul>
  )
}
