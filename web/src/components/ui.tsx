import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Icon, type IconName } from './icons.tsx'

export const cx = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(' ')

export function ProgressBar({ value, label, className = '', tone = 'accent', size = 'sm' }: { value: number; label?: string; className?: string; tone?: 'accent' | 'ok' | 'ink'; size?: 'sm' | 'md' }) {
  const pct = Math.round(Math.max(0, Math.min(1, value)) * 100)
  const bg = tone === 'ok' ? 'bg-ok' : tone === 'ink' ? 'bg-ink' : 'bg-accent'
  return (
    <div className={className}>
      <div role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={label} className={cx('w-full overflow-hidden rounded-full bg-surface-2', size === 'md' ? 'h-2.5' : 'h-1.5')}>
        <div className={'h-full rounded-full transition-[width] duration-500 ' + bg} style={{ width: pct + '%' }} />
      </div>
    </div>
  )
}

export function Card({ children, className = '', as: As = 'section' }: { children: ReactNode; className?: string; as?: 'section' | 'div' | 'article' }) {
  return <As className={'card p-5 ' + className}>{children}</As>
}

export function Eyebrow({ children }: { children: ReactNode }) {
  return <p className="mb-1.5 text-xs font-semibold uppercase tracking-[0.07em] text-ink-3">{children}</p>
}

export function StatusDot({ status }: { status: 'done' | 'ready' | 'planned' | 'current' }) {
  const map = {
    done: { c: 'bg-ok border-ok text-on-accent', t: 'Completed' },
    current: { c: 'bg-accent border-accent text-on-accent', t: 'In progress' },
    ready: { c: 'bg-surface border-ink-3/70', t: 'Not started' },
    planned: { c: 'bg-surface border-dashed border-ink-3/60', t: 'Planned (content not written yet)' },
  }[status]
  return (
    <span title={map.t} className={'inline-flex h-[1.125rem] w-[1.125rem] shrink-0 items-center justify-center rounded-full border-[1.5px] ' + map.c}>
      {status === 'done' && <Icon name="check" size={11} className="[stroke-width:3]" />}
      {status === 'current' && <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-current" />}
      <span className="sr-only">{map.t}</span>
    </span>
  )
}

const btnBase = 'inline-flex items-center justify-center gap-1.5 rounded-lg font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-40'
const btnVariant = {
  primary: 'bg-accent text-on-accent hover:bg-accent/90',
  solid: 'bg-ink text-bg hover:bg-ink/85',
  ghost: 'border border-line bg-surface text-ink-2 hover:border-ink-3/50 hover:text-ink',
  quiet: 'text-ink-2 hover:bg-surface-2 hover:text-ink',
} as const
const btnSize = { sm: 'px-3 py-1.5 text-[0.8125rem]', md: 'px-4 py-2 text-sm', lg: 'px-5 py-2.5 text-[0.9375rem]' } as const
export type ButtonVariant = keyof typeof btnVariant
export const buttonClass = (variant: ButtonVariant = 'primary', size: keyof typeof btnSize = 'md') => cx(btnBase, btnVariant[variant], btnSize[size])

export function Button({ variant = 'primary', size = 'md', className = '', ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant; size?: keyof typeof btnSize }) {
  return <button type="button" {...rest} className={cx(buttonClass(variant, size), className)} />
}

export function ButtonLink({ to, children, variant = 'primary', size = 'md' }: { to: string; children: ReactNode; variant?: 'primary' | 'ghost'; size?: keyof typeof btnSize }) {
  return <Link to={to} className={buttonClass(variant, size)}>{children}</Link>
}

/** Small label. Tone carries meaning together with the text, never alone. */
export function Pill({ children, tone = 'neutral', className = '' }: { children: ReactNode; tone?: 'neutral' | 'accent' | 'ok' | 'warn' | 'err'; className?: string }) {
  const t = {
    neutral: 'bg-surface-2 text-ink-2',
    accent: 'bg-accent-soft text-accent-ink',
    ok: 'bg-ok/10 text-ok',
    warn: 'bg-warn/15 text-warn',
    err: 'bg-err/10 text-err',
  }[tone]
  return <span className={cx('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium', t, className)}>{children}</span>
}

const calloutTone = {
  key: { icon: 'bulb', label: 'Key idea', c: 'border-accent/40 bg-accent-soft/50', h: 'text-accent-ink' },
  note: { icon: 'info', label: 'Note', c: 'border-line bg-surface-2/60', h: 'text-ink-2' },
  tip: { icon: 'check', label: 'Tip', c: 'border-ok/35 bg-ok/5', h: 'text-ok' },
  warn: { icon: 'warn', label: 'Watch out', c: 'border-warn/45 bg-warn/10', h: 'text-warn' },
  danger: { icon: 'x', label: 'Danger', c: 'border-err/40 bg-err/5', h: 'text-err' },
} as const satisfies Record<string, { icon: IconName; label: string; c: string; h: string }>
export type CalloutTone = keyof typeof calloutTone

/** A boxed aside. The icon and label state the kind; colour only reinforces it. */
export function Callout({ tone = 'note', title, children, className = '' }: { tone?: CalloutTone; title?: string; children: ReactNode; className?: string }) {
  const t = calloutTone[tone]
  return (
    <aside className={cx('rounded-xl border px-4 py-3', t.c, className)}>
      <p className={cx('mb-1 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.06em]', t.h)}>
        <Icon name={t.icon} size={15} />{title ?? t.label}
      </p>
      <div className="text-ink-2">{children}</div>
    </aside>
  )
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="inline-flex min-w-[1.5em] items-center justify-center rounded-md border border-line bg-surface px-1.5 py-px text-[0.6875rem] font-medium text-ink-2 shadow-[0_1px_0_var(--line)]">{children}</kbd>
}

/** Page title block: what this page is and what to do on it. */
export function PageHeader({ eyebrow, title, lead, actions }: { eyebrow?: ReactNode; title: ReactNode; lead?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="mb-7 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        {eyebrow && <Eyebrow>{eyebrow}</Eyebrow>}
        <h1 className="text-[1.75rem] font-semibold leading-tight tracking-tight text-ink sm:text-[2rem]">{title}</h1>
        {lead && <p className="mt-1.5 max-w-2xl text-[0.9375rem] leading-relaxed text-ink-2">{lead}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </header>
  )
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="rounded-xl border border-dashed border-line px-6 py-10 text-center">
      <p className="font-semibold text-ink">{title}</p>
      {children && <div className="mt-1 text-sm text-ink-3">{children}</div>}
    </div>
  )
}

export const fmtDuration = (ms: number) => {
  const m = Math.round(ms / 60000)
  if (m < 60) return `${m} min`
  return `${Math.floor(m / 60)} h ${m % 60} min`
}
