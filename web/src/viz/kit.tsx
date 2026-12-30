/**
 * Shared building blocks for every visualization. Use these so all visuals
 * look and behave the same: a framed panel, a fidelity badge, and stepper
 * controls (play / pause / back / next / reset / speed) with keyboard support.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'

/** exact: shows real Go behavior/values. model: a simplified conceptual model. */
export type Fidelity = 'exact' | 'model'

export function FidelityBadge({ fidelity, note }: { fidelity: Fidelity; note?: string }) {
  const label = fidelity === 'exact' ? 'Exact Go behavior' : 'Conceptual model'
  const title =
    note ??
    (fidelity === 'exact'
      ? 'Values and results match what real Go produces.'
      : 'A simplified picture to build intuition. The real runtime is more complex; timings and ordering here are illustrative.')
  return (
    <span
      title={title}
      className={
        'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium ' +
        (fidelity === 'exact' ? 'border-ok/40 text-ok' : 'border-warn/40 text-warn')
      }
    >
      <span aria-hidden>{fidelity === 'exact' ? '●' : '◐'}</span>
      {label}
    </span>
  )
}

export function VizFrame({
  title,
  fidelity,
  fidelityNote,
  children,
  footer,
  toolbar,
}: {
  title: string
  fidelity: Fidelity
  fidelityNote?: string
  children: ReactNode
  footer?: ReactNode
  toolbar?: ReactNode
}) {
  return (
    <figure className="not-prose my-2 overflow-hidden rounded-xl border border-line bg-surface">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-surface-2/60 px-4 py-2">
        <figcaption className="text-sm font-semibold text-ink">{title}</figcaption>
        <div className="flex items-center gap-2">
          {toolbar}
          <FidelityBadge fidelity={fidelity} note={fidelityNote} />
        </div>
      </div>
      <div className="p-4">{children}</div>
      {footer && <div className="border-t border-line px-4 py-2 text-sm text-ink-2">{footer}</div>}
    </figure>
  )
}

/** True when the OS or the in-app setting asks for reduced motion. */
export function useReducedMotion(): boolean {
  const get = () =>
    (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) ||
    (typeof document !== 'undefined' && document.documentElement.classList.contains('reduce-motion'))
  const [reduced, setReduced] = useState(get)
  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)')
    const on = () => setReduced(get())
    mq.addEventListener('change', on)
    const obs = new MutationObserver(on)
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
    return () => {
      mq.removeEventListener('change', on)
      obs.disconnect()
    }
  }, [])
  return reduced
}

/**
 * Step player state for any step-based visualization.
 * `count` = number of steps; index runs 0..count-1.
 */
export function useStepper(count: number, baseMs = 1200) {
  const [index, setIndex] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [speed, setSpeed] = useState(1)
  const timer = useRef<number | undefined>(undefined)

  const next = useCallback(() => setIndex((i) => Math.min(i + 1, count - 1)), [count])
  const prev = useCallback(() => setIndex((i) => Math.max(i - 1, 0)), [])
  const reset = useCallback(() => {
    setPlaying(false)
    setIndex(0)
  }, [])

  useEffect(() => {
    if (!playing) return
    if (index >= count - 1) {
      setPlaying(false)
      return
    }
    timer.current = window.setTimeout(next, baseMs / speed)
    return () => window.clearTimeout(timer.current)
  }, [playing, index, count, next, baseMs, speed])

  useEffect(() => {
    if (index > count - 1) setIndex(Math.max(0, count - 1))
  }, [count, index])

  return { index, setIndex, playing, setPlaying, speed, setSpeed, next, prev, reset, count }
}

export type Stepper = ReturnType<typeof useStepper>

function Btn({ onClick, label, children, disabled }: { onClick: () => void; label: string; children: ReactNode; disabled?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      disabled={disabled}
      className="inline-flex h-8 min-w-8 items-center justify-center rounded-md border border-line bg-surface px-2 text-sm text-ink-2 hover:bg-surface-2 hover:text-ink disabled:opacity-40"
    >
      {children}
    </button>
  )
}

/**
 * Standard controls. Keyboard: when the controls (or the frame) have focus,
 * ← / → step, Space toggles play, Home resets.
 */
export function StepControls({ s, label }: { s: Stepper; label?: string }) {
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowRight') { e.preventDefault(); s.next() }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); s.prev() }
    else if (e.key === ' ') { e.preventDefault(); s.setPlaying(!s.playing) }
    else if (e.key === 'Home') { e.preventDefault(); s.reset() }
  }
  return (
    <div role="group" aria-label={label ?? 'Step controls'} onKeyDown={onKey} className="flex flex-wrap items-center gap-1.5">
      <Btn onClick={s.reset} label="Reset">⟲</Btn>
      <Btn onClick={s.prev} label="Previous step" disabled={s.index === 0}>◀</Btn>
      <Btn onClick={() => s.setPlaying(!s.playing)} label={s.playing ? 'Pause' : 'Play'}>
        {s.playing ? '❚❚' : '▶'}
      </Btn>
      <Btn onClick={s.next} label="Next step" disabled={s.index >= s.count - 1}>▶|</Btn>
      <span className="ml-1 font-mono text-xs text-ink-3" aria-live="polite">
        step {s.count ? s.index + 1 : 0}/{s.count}
      </span>
      {s.count > 1 && (
        <span aria-hidden className="h-1 w-14 overflow-hidden rounded-full bg-surface-2">
          <span className="motion-progress-fill block h-full rounded-full bg-accent" style={{ width: `${(s.index / (s.count - 1)) * 100}%` }} />
        </span>
      )}
      <label className="ml-2 flex items-center gap-1 text-xs text-ink-3">
        speed
        <select
          value={s.speed}
          onChange={(e) => s.setSpeed(Number(e.target.value))}
          className="rounded border border-line bg-surface px-1 py-0.5 text-xs text-ink"
        >
          {[0.5, 1, 1.5, 2, 3].map((v) => (
            <option key={v} value={v}>{v}×</option>
          ))}
        </select>
      </label>
    </div>
  )
}

/** Small labeled pill used for entities. `entity` maps to the shared palette. */
export type Entity = 'var' | 'ptr' | 'func' | 'heap' | 'gor' | 'chan' | 'lock' | 'iface' | 'req' | 'db'
export const entityColor: Record<Entity, string> = {
  var: 'var(--e-var)',
  ptr: 'var(--e-ptr)',
  func: 'var(--e-func)',
  heap: 'var(--e-heap)',
  gor: 'var(--e-gor)',
  chan: 'var(--e-chan)',
  lock: 'var(--e-lock)',
  iface: 'var(--e-iface)',
  req: 'var(--e-req)',
  db: 'var(--e-db)',
}

/** A simple legend so diagrams never rely on color alone. */
export function Legend({ items }: { items: { entity: Entity; label: string; shape?: string }[] }) {
  return (
    <ul className="flex flex-wrap gap-3 text-xs text-ink-2">
      {items.map((it) => (
        <li key={it.label} className="flex items-center gap-1.5">
          <span aria-hidden className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: entityColor[it.entity] }} />
          {it.shape && <span aria-hidden className="text-ink-3">{it.shape}</span>}
          {it.label}
        </li>
      ))}
    </ul>
  )
}
