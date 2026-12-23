import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'

export function ProgressBar({ value, label, className = '', tone = 'accent' }: { value: number; label?: string; className?: string; tone?: 'accent' | 'ok' | 'ink' }) {
  const pct = Math.round(Math.max(0, Math.min(1, value)) * 100)
  const bg = tone === 'ok' ? 'bg-ok' : tone === 'ink' ? 'bg-ink' : 'bg-accent'
  return (
    <div className={className}>
      <div role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={label} className="h-1.5 w-full overflow-hidden rounded-full bg-surface-2">
        <div className={'h-full rounded-full transition-[width] duration-500 ' + bg} style={{ width: pct + '%' }} />
      </div>
    </div>
  )
}

export function Card({ children, className = '', as: As = 'section' }: { children: ReactNode; className?: string; as?: 'section' | 'div' | 'article' }) {
  return <As className={'rounded-xl border border-line bg-surface p-5 ' + className}>{children}</As>
}

export function Eyebrow({ children }: { children: ReactNode }) {
  return <p className="mb-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-3">{children}</p>
}

export function StatusDot({ status }: { status: 'done' | 'ready' | 'planned' | 'current' }) {
  const map = {
    done: { c: 'bg-ok border-ok', t: 'Completed', s: '✓' },
    current: { c: 'bg-accent border-accent', t: 'In progress', s: '•' },
    ready: { c: 'bg-surface border-ink-3', t: 'Not started', s: '' },
    planned: { c: 'bg-surface border-dashed border-ink-3/60', t: 'Planned (content not written yet)', s: '' },
  }[status]
  return (
    <span title={map.t} className={'inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full border text-[9px] font-bold text-white ' + map.c}>
      <span aria-hidden>{map.s}</span>
      <span className="sr-only">{map.t}</span>
    </span>
  )
}

export function ButtonLink({ to, children, variant = 'primary' }: { to: string; children: ReactNode; variant?: 'primary' | 'ghost' }) {
  return (
    <Link
      to={to}
      className={
        variant === 'primary'
          ? 'inline-flex items-center gap-1.5 rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-white hover:opacity-90 dark:text-bg'
          : 'inline-flex items-center gap-1.5 rounded-lg border border-line px-4 py-2 text-sm font-medium text-ink-2 hover:bg-surface-2 hover:text-ink'
      }
    >
      {children}
    </Link>
  )
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="rounded-xl border border-dashed border-line px-6 py-10 text-center">
      <p className="font-medium text-ink">{title}</p>
      {children && <div className="mt-1 text-sm text-ink-3">{children}</div>}
    </div>
  )
}

export const fmtDuration = (ms: number) => {
  const m = Math.round(ms / 60000)
  if (m < 60) return `${m} min`
  return `${Math.floor(m / 60)} h ${m % 60} min`
}
