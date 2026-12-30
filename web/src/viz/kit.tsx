/**
 * Shared building blocks for every visualization. Use these so all visuals
 * look and behave the same: a framed panel, a fidelity badge, and stepper
 * controls (play / pause / back / next / reset / speed) with keyboard support.
 */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'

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

// One shared subscription for the whole app: every animated element asks this, and a page can
// hold hundreds of them (a MutationObserver + media listener each used to add up).
const reducedListeners = new Set<() => void>()
let reducedCleanup: (() => void) | null = null
function readReduced(): boolean {
  return (
    (typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) ||
    (typeof document !== 'undefined' && document.documentElement.classList.contains('reduce-motion'))
  )
}
let reducedNow = readReduced()
function subscribeReduced(fn: () => void) {
  reducedListeners.add(fn)
  if (!reducedCleanup && typeof window !== 'undefined') {
    const on = () => {
      const v = readReduced()
      if (v === reducedNow) return
      reducedNow = v
      reducedListeners.forEach((l) => l())
    }
    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)')
    mq?.addEventListener('change', on)
    const obs = new MutationObserver(on)
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
    reducedNow = readReduced()
    reducedCleanup = () => { mq?.removeEventListener('change', on); obs.disconnect() }
  }
  return () => {
    reducedListeners.delete(fn)
    if (!reducedListeners.size && reducedCleanup) { reducedCleanup(); reducedCleanup = null }
  }
}
const getReduced = () => (reducedCleanup ? reducedNow : readReduced())

/** True when the OS or the in-app setting asks for reduced motion. */
export function useReducedMotion(): boolean {
  return useSyncExternalStore(subscribeReduced, getReduced, () => true)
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
  /** Play / pause. Play at the last step starts over from the first (instead of doing nothing). */
  const toggle = useCallback(() => {
    if (playing) { setPlaying(false); return }
    if (index >= count - 1) setIndex(0)
    setPlaying(true)
  }, [playing, index, count])

  // Ticks keep a steady cadence: each is due one period after the previous one was due, not one
  // period after the last render finished (that drifted by the render time every step, so motion
  // timed to one period, e.g. a message gliding for exactly one tick, stopped short and stuttered).
  const due = useRef({ at: 0, index: -1 })
  useEffect(() => {
    if (!playing) { due.current = { at: 0, index: -1 }; return }
    if (index >= count - 1) {
      setPlaying(false)
      return
    }
    const period = baseMs / speed
    const now = performance.now()
    const d = due.current
    // Same step re-scheduled (speed or count changed): keep its slot. Next step: one period on,
    // unless we fell more than a period behind (tab was hidden), then restart the cadence from now.
    if (d.index !== index) due.current = { index, at: d.at && d.at > now - period ? d.at + period : now + period }
    timer.current = window.setTimeout(next, Math.max(0, due.current.at - now))
    return () => window.clearTimeout(timer.current)
  }, [playing, index, count, next, baseMs, speed])

  useEffect(() => {
    if (index > count - 1) setIndex(Math.max(0, count - 1))
  }, [count, index])

  return { index, setIndex, playing, setPlaying, speed, setSpeed, next, prev, reset, toggle, count }
}

export type Stepper = ReturnType<typeof useStepper>

/**
 * A disabled control stays focusable (aria-disabled, click ignored): a native `disabled` button
 * drops keyboard focus to <body> the moment it disables, e.g. pressing Next onto the last step.
 */
function Btn({ onClick, label, children, disabled }: { onClick: () => void; label: string; children: ReactNode; disabled?: boolean }) {
  return (
    <button
      type="button"
      onClick={disabled ? undefined : onClick}
      aria-label={label}
      title={label}
      aria-disabled={disabled || undefined}
      className="inline-flex h-8 min-w-8 items-center justify-center rounded-md border border-line bg-surface px-2 text-sm text-ink-2 hover:bg-surface-2 hover:text-ink aria-disabled:cursor-default aria-disabled:opacity-40 aria-disabled:hover:bg-surface aria-disabled:hover:text-ink-2"
    >
      {children}
    </button>
  )
}

/**
 * Standard controls. Keyboard: when the controls (or the frame) have focus,
 * ← / → step, Space toggles play, Home resets. (Not while the speed menu has focus:
 * there the arrow keys pick a speed.)
 */
export function StepControls({ s, label }: { s: Stepper; label?: string }) {
  const onKey = (e: React.KeyboardEvent) => {
    if ((e.target as HTMLElement).tagName === 'SELECT') return
    if (e.key === 'ArrowRight') { e.preventDefault(); s.next() }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); s.prev() }
    else if (e.key === ' ') { e.preventDefault(); s.toggle() }
    else if (e.key === 'Home') { e.preventDefault(); s.reset() }
  }
  const digits = String(Math.max(1, s.count)).length
  return (
    <div role="group" aria-label={label ?? 'Step controls'} onKeyDown={onKey} className="flex flex-wrap items-center gap-1.5">
      <Btn onClick={s.reset} label="Reset">⟲</Btn>
      <Btn onClick={s.prev} label="Previous step" disabled={s.index === 0}>◀</Btn>
      <Btn onClick={s.toggle} label={s.playing ? 'Pause' : s.count > 1 && s.index >= s.count - 1 ? 'Play from the start' : 'Play'}>
        {s.playing ? '❚❚' : '▶'}
      </Btn>
      <Btn onClick={s.next} label="Next step" disabled={s.index >= s.count - 1}>▶|</Btn>
      {/* Fixed width (tabular digits) so "step 9/12" → "step 10/12" does not shift the controls. */}
      <span className="ml-1 inline-block whitespace-nowrap font-mono text-xs tabular-nums text-ink-3" style={{ minWidth: `${5 + digits * 2 + 1}ch` }} aria-live="polite">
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
