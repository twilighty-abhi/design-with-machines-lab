/**
 * Small shared UI pieces for the viz-B components (Map, Interface, Http, Gc, Db).
 * Everything here builds on the tokens in index.css and complements viz/kit.tsx.
 */
import { useId, type ReactNode } from 'react'

/** Code fonts with ligatures would render `!=` as ≠ and `:=` oddly; Go code must read literally. */
export const noLig = { fontVariantLigatures: 'none' } as const

export function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(' ')
}

/** Collapsible "What this models / assumptions" note. Every viz shows one. */
export function ModelNote({ children, title = 'What this models / assumptions' }: { children: ReactNode; title?: string }) {
  return (
    <details className="group rounded-lg border border-line bg-surface-2/50 text-sm text-ink-2">
      <summary className="cursor-pointer select-none list-none px-3 py-2 font-medium text-ink-2 hover:text-ink [&::-webkit-details-marker]:hidden">
        <span aria-hidden className="mr-1.5 inline-block transition-transform group-open:rotate-90">▸</span>
        {title}
      </summary>
      <div className="space-y-1.5 px-3 pb-3 leading-relaxed [&_code]:rounded [&_code]:bg-surface-2 [&_code]:px-1 [&_code]:font-mono [&_code]:text-[0.85em]">
        {children}
      </div>
    </details>
  )
}

type BtnVariant = 'default' | 'primary' | 'danger' | 'ghost'
export function Button({
  children,
  onClick,
  variant = 'default',
  disabled,
  pressed,
  title,
  className,
  type = 'button',
  ...rest
}: {
  children: ReactNode
  onClick?: () => void
  variant?: BtnVariant
  disabled?: boolean
  pressed?: boolean
  title?: string
  className?: string
  type?: 'button' | 'submit'
  'aria-label'?: string
  'aria-describedby'?: string
}) {
  const base =
    'inline-flex min-h-8 items-center justify-center gap-1.5 rounded-md border px-2.5 py-1 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40'
  const v: Record<BtnVariant, string> = {
    default: 'border-line bg-surface text-ink-2 hover:bg-surface-2 hover:text-ink',
    primary: 'border-accent bg-accent text-white hover:opacity-90 dark:text-bg',
    danger: 'border-err/50 bg-surface text-err hover:bg-err/10',
    ghost: 'border-transparent bg-transparent text-ink-2 hover:bg-surface-2 hover:text-ink',
  }
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      title={title}
      aria-pressed={pressed}
      className={cx(base, pressed ? 'border-accent bg-accent-soft text-ink shadow-[inset_0_0_0_1px_var(--accent)]' : v[variant], className)}
      {...rest}
    >
      {children}
    </button>
  )
}

export const inputCls =
  'min-h-8 rounded-md border border-line bg-surface px-2 py-1 font-mono text-sm text-ink placeholder:text-ink-3 focus:border-accent focus:outline-none'

export function Field({ label, children, hint }: { label: string; children: (id: string) => ReactNode; hint?: string }) {
  const id = useId()
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <label htmlFor={id} className="text-xs font-medium text-ink-3">
        {label}
      </label>
      {children(id)}
      {hint && <span className="text-[11px] text-ink-3">{hint}</span>}
    </div>
  )
}

/** Segmented control (radio-group semantics, arrow keys move). */
export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T
  options: { value: T; label: ReactNode; title?: string }[]
  onChange: (v: T) => void
  label: string
}) {
  const idx = options.findIndex((o) => o.value === value)
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      e.preventDefault()
      onChange(options[(idx + 1) % options.length].value)
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      e.preventDefault()
      onChange(options[(idx - 1 + options.length) % options.length].value)
    }
  }
  return (
    <div role="radiogroup" aria-label={label} onKeyDown={onKey} className="inline-flex flex-wrap rounded-md border border-line bg-surface-2 p-0.5">
      {options.map((o) => {
        const on = o.value === value
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            tabIndex={on ? 0 : -1}
            title={o.title}
            onClick={() => onChange(o.value)}
            className={cx(
              'min-h-7 rounded px-2.5 py-0.5 text-sm transition-colors',
              on ? 'bg-surface font-medium text-ink shadow-sm' : 'text-ink-3 hover:text-ink',
            )}
          >
            {o.label}
          </button>
        )
      })}
    </div>
  )
}

/** Status line that never relies on color: icon + word + text. */
export function Status({ kind, children }: { kind: 'ok' | 'err' | 'warn' | 'info'; children: ReactNode }) {
  const map = {
    ok: { icon: '✓', cls: 'border-ok/40 bg-ok/5 text-ok' },
    err: { icon: '✕', cls: 'border-err/40 bg-err/5 text-err' },
    warn: { icon: '!', cls: 'border-warn/40 bg-warn/5 text-warn' },
    info: { icon: 'i', cls: 'border-line bg-surface-2 text-ink-2' },
  }[kind]
  return (
    <div role="status" className={cx('flex items-start gap-2 rounded-md border px-3 py-2 text-sm', map.cls)}>
      <span aria-hidden className="mt-px inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full border border-current text-[10px] font-bold">
        {map.icon}
      </span>
      <div className="min-w-0 break-words">{children}</div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Tiny Go highlighter for short code panels (keywords, strings, comments, numbers).
// ---------------------------------------------------------------------------
const KW = new Set(
  'break case chan const continue default defer else fallthrough for func go goto if import interface map package range return select struct switch type var nil true false'.split(
    ' ',
  ),
)
const TYPES = new Set('int string bool error float64 byte rune any int64'.split(' '))

function highlight(line: string): ReactNode[] {
  const out: ReactNode[] = []
  const re = /(\/\/.*$)|("(?:[^"\\]|\\.)*"|`[^`]*`)|(\b\d+(?:\.\d+)?\b)|([A-Za-z_][A-Za-z0-9_]*)|(\s+)|(.)/g
  let m: RegExpExecArray | null
  let k = 0
  while ((m = re.exec(line))) {
    const [t, com, str, num, id] = m
    if (com) out.push(<span key={k++} className="tok-com">{t}</span>)
    else if (str) out.push(<span key={k++} className="tok-str">{t}</span>)
    else if (num) out.push(<span key={k++} className="tok-num">{t}</span>)
    else if (id && KW.has(id)) out.push(<span key={k++} className="tok-kw">{t}</span>)
    else if (id && TYPES.has(id)) out.push(<span key={k++} className="tok-type">{t}</span>)
    else out.push(t)
  }
  return out
}

/** Code panel. `hl` = 1-based lines to emphasize. */
export function GoCode({ code, hl = [], label, className }: { code: string; hl?: number[]; label?: string; className?: string }) {
  const lines = code.replace(/\n$/, '').split('\n')
  return (
    <div className={cx('min-w-0 overflow-hidden rounded-lg border border-line bg-surface-2/60', className)}>
      {label && <div className="border-b border-line px-3 py-1 text-[11px] font-medium uppercase tracking-wide text-ink-3">{label}</div>}
      <pre style={noLig} className="overflow-x-auto py-2 font-mono text-[12px] leading-[1.55] text-ink" aria-label={label ?? 'Go code'}>
        {lines.map((l, i) => {
          const on = hl.includes(i + 1)
          return (
            <div key={i} className={cx('px-3 transition-[background-color,box-shadow] duration-300', on && 'bg-accent-soft shadow-[inset_3px_0_0_var(--accent)]')}>
              {on && <span className="sr-only">(current) </span>}
              {l ? highlight(l) : ' '}
            </div>
          )
        })}
      </pre>
    </div>
  )
}

/** Deterministic PRNG (mulberry32). */
export function rng(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Small header for sub-panels. */
export function PanelTitle({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
      <h4 className="text-xs font-semibold uppercase tracking-wide text-ink-3">{children}</h4>
      {right}
    </div>
  )
}
