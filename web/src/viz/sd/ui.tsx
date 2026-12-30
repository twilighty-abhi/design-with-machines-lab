/** Small shared pieces for the system design visualizations. */
import type { ReactNode } from 'react'
import { textKey } from '../a/common.tsx'
import { AnimatedNumber, useReplayClass } from '../motion.tsx'

export const cx = (...xs: (string | false | null | undefined)[]) => xs.filter(Boolean).join(' ')

/** The "this is a simulation" assumptions box every SD viz shows. */
export function Assumptions({ items, open }: { items: ReactNode[]; open?: boolean }) {
  return (
    <details className="rounded-lg border border-warn/40 bg-warn/5 text-xs text-ink-2" open={open}>
      <summary className="cursor-pointer select-none px-3 py-1.5 font-semibold text-warn">
        <span aria-hidden>◐ </span>Assumptions (simulation)
      </summary>
      <ul className="ml-7 list-disc space-y-0.5 pb-2 pr-3">
        {items.map((a, i) => (
          <li key={i}>{a}</li>
        ))}
      </ul>
    </details>
  )
}

export function Seg<T extends string | number>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap items-center gap-1 text-xs text-ink-2">
      <span className="mr-1">{label}</span>
      {options.map((o) => (
        <button
          key={String(o.value)}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          onClick={() => onChange(o.value)}
          className={cx(
            'rounded-md border px-2 py-0.5',
            o.value === value ? 'border-accent bg-accent-soft font-medium text-ink' : 'border-line bg-surface hover:bg-surface-2',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function Range({ label, value, min, max, step = 1, onChange, unit }: { label: string; value: number; min: number; max: number; step?: number; onChange: (v: number) => void; unit?: string }) {
  return (
    <label className="flex items-center gap-1.5 text-xs text-ink-2">
      {label}
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className="w-24 accent-[var(--accent)]" />
      <span className="min-w-8 font-mono text-ink">
        {value}
        {unit}
      </span>
    </label>
  )
}

export function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex items-center gap-1.5 text-xs text-ink-2">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="accent-[var(--accent)]" />
      {label}
    </label>
  )
}

export function Stat({ label, value, tone, hint }: { label: string; value: ReactNode; tone?: 'ok' | 'warn' | 'err'; hint?: string }) {
  // A value that changes flashes once, so the eye finds what moved.
  const ref = useReplayClass<HTMLDivElement>(textKey(value), 'motion-flash')
  return (
    <div ref={ref} className="rounded-lg border border-line bg-surface-2/50 px-2.5 py-1.5" title={hint}>
      <div className="text-[11px] text-ink-3">{label}</div>
      <div className={cx('font-mono text-sm motion-paint', tone === 'ok' ? 'text-ok' : tone === 'warn' ? 'text-warn' : tone === 'err' ? 'text-err' : 'text-ink')}>
        {typeof value === 'number' ? <AnimatedNumber value={value} /> : value}
      </div>
    </div>
  )
}

/** The step's explanation, announced to screen readers. */
export function Note({ children }: { children: ReactNode }) {
  const ref = useReplayClass<HTMLParagraphElement>(textKey(children))
  return (
    <p ref={ref} className="min-h-10 rounded-lg border border-line bg-surface-2/50 px-3 py-2 text-sm text-ink-2" aria-live="polite">
      {children}
    </p>
  )
}
