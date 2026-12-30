/**
 * Small helpers shared by the "A" visualizations (exec, slice, bits, utf8,
 * toolchain, expr, flow).
 */
import { isValidElement, useEffect, useMemo, useRef, type ReactNode } from 'react'
import { highlightGo } from '../../lib/highlight.tsx'
import type { Stepper } from '../kit.tsx'
import { useReplayClass } from '../motion.tsx'

/** Plain-text fingerprint of a node tree (used to replay a "changed" animation when the text changes). */
export function textKey(n: ReactNode): string {
  if (n == null || typeof n === 'boolean') return ''
  if (typeof n === 'string' || typeof n === 'number') return String(n)
  if (Array.isArray(n)) return n.map(textKey).join('')
  if (isValidElement(n)) {
    const pr = n.props as { text?: unknown; value?: unknown; children?: ReactNode }
    return (typeof pr.text === 'string' ? pr.text : '') + (typeof pr.value === 'number' ? String(pr.value) : '') + textKey(pr.children)
  }
  return ''
}

/** Minimal inline formatter for step notes: `code` and **bold**. */
export function InlineMd({ text }: { text: string }) {
  const parts = text.split(/(`[^`]+`|\*\*[^*]+\*\*)/g)
  return (
    <>
      {parts.map((p, i) => {
        if (p.startsWith('`') && p.endsWith('`') && p.length > 1)
          return (
            <code key={i} className="rounded bg-surface-2 px-1 py-px font-mono text-[0.92em] text-ink">
              {p.slice(1, -1)}
            </code>
          )
        if (p.startsWith('**') && p.endsWith('**') && p.length > 3)
          return (
            <strong key={i} className="font-semibold text-ink">
              {p.slice(2, -2)}
            </strong>
          )
        return <span key={i}>{p}</span>
      })}
    </>
  )
}

/**
 * Keyboard handler for a focusable viz region: ← / → step, Space plays,
 * Home resets. Ignores events already handled (e.g. by StepControls) and
 * events coming from form fields.
 */
export function stepperKeys(s: Stepper) {
  return (e: React.KeyboardEvent) => {
    if (e.defaultPrevented) return
    const t = e.target as HTMLElement
    if (t.closest('input, textarea, select, button')) return
    if (e.key === 'ArrowRight') { e.preventDefault(); s.next() }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); s.prev() }
    else if (e.key === ' ') { e.preventDefault(); s.setPlaying(!s.playing) }
    else if (e.key === 'Home') { e.preventDefault(); s.reset() }
  }
}

/**
 * Go code with line numbers. The current line gets a background, a left bar
 * and a ▶ marker in the gutter (never color alone). Scrolls the current line
 * into view inside its own box (never scrolls the page).
 */
export function CodePanel({
  code,
  current,
  visited,
  maxHeight = 360,
  label = 'Code',
}: {
  code: string
  current?: number
  /** Lines already executed (shown with a faint dot). */
  visited?: Set<number>
  maxHeight?: number
  label?: string
}) {
  const lines = useMemo(() => highlightGo(code.replace(/\n$/, '')), [code])
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = box.current
    if (!el || !current) return
    const row = el.querySelector<HTMLElement>(`[data-line="${current}"]`)
    if (!row) return
    const top = row.offsetTop
    const bottom = top + row.offsetHeight
    if (top < el.scrollTop + 8) el.scrollTop = Math.max(0, top - 24)
    else if (bottom > el.scrollTop + el.clientHeight - 8) el.scrollTop = bottom - el.clientHeight + 24
  }, [current])
  return (
    <div
      ref={box}
      role="region"
      aria-label={label}
      className="relative overflow-auto rounded-lg border border-line bg-surface-2/50 py-2 font-mono text-[12.5px] leading-[1.6]"
      style={{ maxHeight }}
    >
      <pre className="min-w-max">
        {lines.map((l, i) => {
          const n = i + 1
          const cur = n === current
          return (
            <div
              key={i}
              data-line={n}
              aria-current={cur ? 'step' : undefined}
              className={
                'relative flex pr-4 transition-colors duration-200 ' +
                (cur ? 'bg-accent-soft' : '')
              }
            >
              <span
                aria-hidden
                className={'absolute inset-y-0 left-0 w-[3px] ' + (cur ? 'bg-accent' : 'bg-transparent')}
              />
              <span aria-hidden className="w-5 shrink-0 select-none text-center text-[10px] leading-[2] text-accent">
                {cur ? '▶' : visited?.has(n) ? <span className="text-ink-3">·</span> : ''}
              </span>
              <span className={'w-7 shrink-0 select-none pr-3 text-right ' + (cur ? 'font-semibold text-ink' : 'text-ink-3')}>
                {n}
              </span>
              <code className="whitespace-pre text-ink">{l}</code>
            </div>
          )
        })}
      </pre>
    </div>
  )
}

/** Small panel with a title, used inside visualizations. */
export function Panel({
  title,
  icon,
  children,
  className = '',
  aside,
}: {
  title: string
  icon?: ReactNode
  children: ReactNode
  className?: string
  aside?: ReactNode
}) {
  return (
    <section className={'min-w-0 ' + className} aria-label={title}>
      <h4 className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-ink-3">
        {icon && <span aria-hidden>{icon}</span>}
        {title}
        {aside && <span className="ml-auto font-normal normal-case tracking-normal">{aside}</span>}
      </h4>
      {children}
    </section>
  )
}

/** Note/explanation box for the current step. Fades/slides in again when its text changes. */
export function NoteBox({ children, tone = 'info' }: { children: ReactNode; tone?: 'info' | 'err' | 'ok' | 'warn' }) {
  const ref = useReplayClass<HTMLDivElement>(textKey(children) + tone)
  const cls =
    tone === 'err'
      ? 'border-err/50 bg-err/5'
      : tone === 'ok'
        ? 'border-ok/40 bg-ok/5'
        : tone === 'warn'
          ? 'border-warn/50 bg-warn/5'
          : 'border-line bg-surface-2/60'
  return (
    <div ref={ref} aria-live="polite" className={'rounded-lg border px-3 py-2 text-sm leading-relaxed text-ink-2 ' + cls}>
      {children}
    </div>
  )
}

/** Program output console. `fresh` = text added in the current step (emphasized). */
export function OutputConsole({ output, prev, label = 'Output' }: { output: string; prev?: string; label?: string }) {
  const fresh = prev !== undefined && output.startsWith(prev) && output.length > prev.length
  const old = fresh ? prev : output
  const added = fresh ? output.slice(prev!.length) : ''
  return (
    <Panel title={label} icon="⌨">
      <pre
        aria-live="polite"
        className="min-h-[2.4rem] overflow-x-auto whitespace-pre-wrap rounded-lg border border-line bg-surface-2/70 px-3 py-2 font-mono text-[12.5px] leading-relaxed text-ink"
      >
        {output === '' ? (
          <span className="text-ink-3 italic">(no output yet)</span>
        ) : (
          <>
            <span className={fresh ? 'text-ink-2' : ''}>{old}</span>
            {added && (
              <span className="rounded-sm bg-accent-soft font-semibold text-ink" title="printed in this step">
                {added}
              </span>
            )}
          </>
        )}
      </pre>
    </Panel>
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
  options: { value: T; label: ReactNode }[]
  onChange: (v: T) => void
  label: string
}) {
  const onKey = (e: React.KeyboardEvent) => {
    const idx = options.findIndex((o) => o.value === value)
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      e.preventDefault()
      onChange(options[(idx + 1) % options.length].value)
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      e.preventDefault()
      onChange(options[(idx - 1 + options.length) % options.length].value)
    }
  }
  return (
    <div role="radiogroup" aria-label={label} onKeyDown={onKey} className="inline-flex flex-wrap rounded-lg border border-line bg-surface-2/60 p-0.5">
      {options.map((o) => {
        const on = o.value === value
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            tabIndex={on ? 0 : -1}
            onClick={() => onChange(o.value)}
            className={
              'rounded-md px-2.5 py-1 text-xs font-medium transition-colors ' +
              (on ? 'bg-surface text-ink shadow-sm ring-1 ring-line' : 'text-ink-3 hover:text-ink')
            }
          >
            {o.label}
          </button>
        )
      })}
    </div>
  )
}

export const chipCls =
  'inline-flex items-center rounded-md border border-line bg-surface px-2 py-1 font-mono text-[11.5px] text-ink-2 hover:border-accent hover:text-ink'
export const btnCls =
  'inline-flex h-8 items-center justify-center gap-1 rounded-md border border-line bg-surface px-2.5 text-sm text-ink-2 hover:bg-surface-2 hover:text-ink disabled:opacity-40'
