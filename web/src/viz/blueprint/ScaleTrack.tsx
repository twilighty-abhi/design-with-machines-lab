/**
 * The scale slider of a blueprint: one stop per stage, labelled with the scale it is built for
 * and the stage title. Drag along it, click a stop, or focus it and use the arrow keys.
 */
import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { Icon } from '../../components/icons.tsx'
import { cx } from '../../components/ui.tsx'

export function ScaleTrack({ stages, index, onPick }: { stages: { title: string; scale: string }[]; index: number; onPick: (i: number) => void }) {
  const n = stages.length
  const track = useRef<HTMLDivElement>(null)
  const [drag, setDrag] = useState(false)
  const pct = (i: number) => (n <= 1 ? 50 : (i / (n - 1)) * 100)

  const pickAt = (clientX: number) => {
    const el = track.current
    if (!el || n < 2) return
    const r = el.getBoundingClientRect()
    const k = Math.max(0, Math.min(1, (clientX - r.left) / r.width))
    const i = Math.round(k * (n - 1))
    if (i !== index) onPick(i)
  }
  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    e.currentTarget.setPointerCapture(e.pointerId)
    setDrag(true)
    pickAt(e.clientX)
  }
  const move = (e: PointerEvent<HTMLDivElement>) => { if (drag) pickAt(e.clientX) }
  const up = (e: PointerEvent<HTMLDivElement>) => {
    setDrag(false)
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId)
  }
  const key = (e: KeyboardEvent<HTMLDivElement>) => {
    const to = { ArrowLeft: index - 1, ArrowDown: index - 1, PageDown: index - 1, ArrowRight: index + 1, ArrowUp: index + 1, PageUp: index + 1, Home: 0, End: n - 1 }[e.key]
    if (to === undefined) return
    e.preventDefault()
    onPick(Math.max(0, Math.min(n - 1, to)))
  }

  const cur = stages[index]
  const btn = 'flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-line bg-surface text-ink-2 hover:border-ink-3/50 hover:text-ink disabled:cursor-not-allowed disabled:opacity-40'
  const gap = n > 1 ? 100 / (n - 1) : 100
  return (
    <div className="rounded-xl border border-line bg-surface px-2.5 pb-2 pt-3 shadow-card sm:px-3.5">
      <div className="flex items-start gap-2 sm:gap-3">
        <button type="button" className={btn} onClick={() => onPick(index - 1)} disabled={index === 0} aria-label="Previous stage" title="Previous stage (←)"><Icon name="arrowLeft" size={16} /></button>
        <div
          ref={track}
          role="slider"
          tabIndex={0}
          aria-label="Scale"
          aria-valuemin={1}
          aria-valuemax={n}
          aria-valuenow={index + 1}
          aria-valuetext={`Stage ${index + 1} of ${n}: ${cur?.title}, ${cur?.scale}`}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={up}
          onKeyDown={key}
          className={cx('bp-track relative mx-4 h-[2.6rem] min-w-0 flex-1 touch-none select-none rounded-md sm:mx-9 sm:h-[3.4rem]', drag ? 'cursor-grabbing' : 'cursor-pointer')}
        >
          <span aria-hidden className="absolute inset-x-0 top-[0.8rem] h-1.5 rounded-full bg-line" />
          <span aria-hidden className="bp-track-fill absolute left-0 top-[0.8rem] h-1.5 rounded-full bg-accent" style={{ width: pct(index) + '%' }} />
          {stages.map((s, i) => {
            const on = i === index
            const past = i < index
            return (
              <span key={i} aria-hidden title={`${i + 1}. ${s.title} (${s.scale})`} className="absolute top-0 flex -translate-x-1/2 flex-col items-center gap-1 text-center" style={{ left: pct(i) + '%', width: `calc(${gap}% - 4px)`, minWidth: '1.5rem' }}>
                <span className={cx('bp-stop mt-[0.45rem] block h-3.5 w-3.5 rounded-full border-2', on ? 'scale-[1.45] border-accent bg-accent shadow-[0_0_0_4px_var(--accent-soft)]' : past ? 'border-accent bg-accent' : 'border-ink-3/60 bg-surface')} />
                <span className={cx('mt-0.5 whitespace-nowrap font-mono text-[0.6875rem] leading-none tabular-nums sm:hidden', on ? 'font-bold text-ink' : 'text-ink-3')}>{i + 1}</span>
                <span className={cx('hidden max-w-full truncate text-[0.6875rem] leading-tight sm:block', on ? 'font-semibold text-ink' : 'text-ink-3')}>{shortScale(s.scale)}</span>
              </span>
            )
          })}
        </div>
        <button type="button" className={btn} onClick={() => onPick(index + 1)} disabled={index >= n - 1} aria-label="Next stage" title="Next stage (→)"><Icon name="arrowRight" size={16} /></button>
      </div>
      <p aria-hidden className="mt-1 truncate text-center text-xs text-ink-3">
        <span className="font-semibold text-ink-2">Stage {index + 1}: {cur?.title}</span> · {cur?.scale}
      </p>
    </div>
  )
}

/** "up to ~1k users (~100 tenants)" → "~1k users"; "10M+ users, several regions" → "10M+ users". */
export function shortScale(s: string): string {
  return s.replace(/^up to\s+/i, '').replace(/\s*\(.*?\)/g, '').split(/;|,\s/)[0].trim() || s
}
