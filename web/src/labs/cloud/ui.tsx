/**
 * Shared building blocks for the cloud + networking lab (CloudViz, NetViz, Page).
 * Builds on viz/kit.tsx and the tokens in index.css. Every scenario is a
 * conceptual model: badge 'model', an assumptions note, a guided
 * "try this / observe / why" list and a list of official docs.
 *
 * Visual language for cloud entities (reuses the fixed entity palette, always
 * paired with a glyph + text so color is never the only signal):
 *   workload (process / container / pod)   --e-gor   ● circle head
 *   network (service / proxy / bridge)     --e-chan  ⇄
 *   control (control plane / controller)   --e-func  ▤ header bar
 *   state   (etcd / state file / DB)       --e-db    ⛁ cylinder
 *   artifact (image / layer / commit)      --e-heap  ▦ dashed outline
 *   request / packet                       --e-req   ✉ pill
 *   config / label / selector              --e-iface ⌗
 *   lock / gate / approval                 --e-lock  ⚿
 */
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { VizFrame } from '../../viz/kit.tsx'

export const noLig = { fontVariantLigatures: 'none' } as const

export function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(' ')
}

// ---------------------------------------------------------------------------
// Entity kinds
// ---------------------------------------------------------------------------
export type Kind = 'workload' | 'network' | 'control' | 'state' | 'artifact' | 'req' | 'config' | 'gate' | 'var'
export const kindColor: Record<Kind, string> = {
  workload: 'var(--e-gor)',
  network: 'var(--e-chan)',
  control: 'var(--e-func)',
  state: 'var(--e-db)',
  artifact: 'var(--e-heap)',
  req: 'var(--e-req)',
  config: 'var(--e-iface)',
  gate: 'var(--e-lock)',
  var: 'var(--e-var)',
}
export const kindGlyph: Record<Kind, string> = {
  workload: '●',
  network: '⇄',
  control: '▤',
  state: '⛁',
  artifact: '▦',
  req: '✉',
  config: '⌗',
  gate: '⚿',
  var: '▭',
}

export function KindLegend({ kinds }: { kinds: { kind: Kind; label: string }[] }) {
  return (
    <ul className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-ink-2" aria-label="Legend">
      {kinds.map((k) => (
        <li key={k.label} className="flex items-center gap-1">
          <span aria-hidden style={{ color: kindColor[k.kind] }}>{kindGlyph[k.kind]}</span>
          {k.label}
        </li>
      ))}
    </ul>
  )
}

// ---------------------------------------------------------------------------
// Status tags — icon + text, never color only
// ---------------------------------------------------------------------------
export type Tone = 'ok' | 'err' | 'warn' | 'info' | 'muted'
const toneCls: Record<Tone, string> = {
  ok: 'border-ok/40 text-ok bg-ok/5',
  err: 'border-err/40 text-err bg-err/5',
  warn: 'border-warn/40 text-warn bg-warn/5',
  info: 'border-accent/40 text-accent bg-accent/5',
  muted: 'border-line text-ink-3 bg-surface-2/60',
}
const toneIcon: Record<Tone, string> = { ok: '✓', err: '✕', warn: '!', info: 'i', muted: '○' }

export function Tag({ tone = 'muted', icon, children, className }: { tone?: Tone; icon?: string; children: ReactNode; className?: string }) {
  return (
    <span className={cx('inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-1.5 py-px text-[11px] font-medium leading-4', toneCls[tone], className)}>
      <span aria-hidden>{icon ?? toneIcon[tone]}</span>
      {children}
    </span>
  )
}

// ---------------------------------------------------------------------------
// Controls
// ---------------------------------------------------------------------------
type BtnVariant = 'default' | 'primary' | 'danger' | 'ghost'
export function Btn({
  children, onClick, variant = 'default', disabled, pressed, title, className, ...rest
}: {
  children: ReactNode
  onClick?: () => void
  variant?: BtnVariant
  disabled?: boolean
  pressed?: boolean
  title?: string
  className?: string
  'aria-label'?: string
}) {
  const v: Record<BtnVariant, string> = {
    default: 'border-line bg-surface text-ink-2 hover:bg-surface-2 hover:text-ink',
    primary: 'border-accent bg-accent text-white hover:opacity-90 dark:text-bg',
    danger: 'border-err/50 bg-surface text-err hover:bg-err/10',
    ghost: 'border-transparent bg-transparent text-ink-2 hover:bg-surface-2 hover:text-ink',
  }
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-pressed={pressed}
      title={title}
      aria-label={rest['aria-label']}
      className={cx(
        'inline-flex min-h-8 items-center justify-center gap-1.5 rounded-md border px-2.5 py-1 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40',
        pressed ? 'border-accent bg-accent-soft text-ink' : v[variant],
        className,
      )}
    >
      {children}
    </button>
  )
}

/** Segmented single choice (radio semantics via aria-pressed buttons). */
export function Seg<T extends string>({
  label, value, options, onChange, hideLabel,
}: {
  label: string
  value: T
  options: { value: T; label: ReactNode; title?: string }[]
  onChange: (v: T) => void
  hideLabel?: boolean
}) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap items-center gap-1.5">
      {!hideLabel && <span className="mr-0.5 text-xs font-medium text-ink-3">{label}</span>}
      {options.map((o) => (
        <Btn key={o.value} pressed={o.value === value} onClick={() => onChange(o.value)} title={o.title} className="min-h-7 px-2 py-0.5 text-xs">
          {o.label}
        </Btn>
      ))}
    </div>
  )
}

export function Slider({
  label, min, max, step = 1, value, onChange, format,
}: {
  label: string
  min: number
  max: number
  step?: number
  value: number
  onChange: (v: number) => void
  format?: (v: number) => string
}) {
  const id = useId()
  return (
    <div className="flex min-w-40 flex-col gap-0.5">
      <label htmlFor={id} className="flex justify-between gap-2 text-xs text-ink-3">
        <span>{label}</span>
        <span className="font-mono text-ink" style={noLig}>{format ? format(value) : value}</span>
      </label>
      <input id={id} type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className="accent-[var(--accent)]" />
    </div>
  )
}

export function Toggle({ label, checked, onChange, hint }: { label: ReactNode; checked: boolean; onChange: (v: boolean) => void; hint?: string }) {
  return (
    <label className="inline-flex cursor-pointer items-center gap-1.5 text-sm text-ink-2" title={hint}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="h-4 w-4 accent-[var(--accent)]" />
      {label}
    </label>
  )
}

export function ControlBar({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx('flex flex-wrap items-center gap-x-4 gap-y-2', className)}>{children}</div>
}

// ---------------------------------------------------------------------------
// Diagram node — a labeled box with a kind glyph, optional status tag.
// ---------------------------------------------------------------------------
export function NodeBox({
  kind, title, sub, status, active, dim, dashed, children, className, onClick, ariaLabel,
}: {
  kind: Kind
  title: ReactNode
  sub?: ReactNode
  status?: ReactNode
  active?: boolean
  dim?: boolean
  dashed?: boolean
  children?: ReactNode
  className?: string
  onClick?: () => void
  ariaLabel?: string
}) {
  const style = { borderColor: active ? kindColor[kind] : undefined, boxShadow: active ? `0 0 0 2px color-mix(in oklab, ${kindColor[kind]} 35%, transparent)` : undefined }
  const inner = (
    <>
      <div className="flex items-start gap-1.5">
        <span aria-hidden className="mt-px text-sm leading-4" style={{ color: kindColor[kind] }}>{kindGlyph[kind]}</span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[13px] font-semibold leading-4 text-ink" style={noLig}>{title}</div>
          {sub && <div className="mt-0.5 text-[11px] leading-4 text-ink-3" style={noLig}>{sub}</div>}
        </div>
        {status}
      </div>
      {children && <div className="mt-1.5">{children}</div>}
      {active && <span className="sr-only"> (highlighted)</span>}
    </>
  )
  const cls = cx(
    'relative rounded-lg border bg-surface px-2 py-1.5 text-left transition-[opacity,border-color,box-shadow] duration-300',
    dashed ? 'border-dashed' : '',
    active ? '' : 'border-line',
    dim ? 'opacity-45' : '',
    onClick ? 'cursor-pointer hover:bg-surface-2' : '',
    className,
  )
  return onClick ? (
    <button type="button" onClick={onClick} className={cx(cls, 'w-full')} style={style} aria-label={ariaLabel}>{inner}</button>
  ) : (
    <div className={cls} style={style} aria-label={ariaLabel}>{inner}</div>
  )
}

/** A dashed region (node, namespace, network, cluster…). */
export function Region({ label, children, className, tone }: { label: ReactNode; children: ReactNode; className?: string; tone?: Kind }) {
  return (
    <div className={cx('rounded-xl border border-dashed border-line bg-surface-2/40 p-2', className)}>
      <div className="mb-1.5 flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-ink-3">
        {tone && <span aria-hidden style={{ color: kindColor[tone] }}>{kindGlyph[tone]}</span>}
        {label}
      </div>
      {children}
    </div>
  )
}

/** Narration for the current step (announced to screen readers). */
export function Narration({ title, children, tone }: { title?: ReactNode; children: ReactNode; tone?: Tone }) {
  return (
    <div aria-live="polite" className={cx('rounded-lg border px-3 py-2 text-sm leading-relaxed text-ink-2', tone ? toneCls[tone] : 'border-line bg-surface-2/40')}>
      {title && <div className="mb-0.5 font-semibold text-ink">{title}</div>}
      <div className="[&_code]:rounded [&_code]:bg-surface-2 [&_code]:px-1 [&_code]:font-mono [&_code]:text-[0.85em] [&_code]:text-ink">{children}</div>
    </div>
  )
}

/** Event log, newest last. */
export function EventLog({ events, label = 'Events', max = 8 }: { events: { t?: string; text: ReactNode; tone?: Tone }[]; label?: string; max?: number }) {
  const shown = events.slice(-max)
  const ref = useRef<HTMLOListElement>(null)
  // Newest entry last: keep the list scrolled to the bottom (scrolls the list only).
  useEffect(() => {
    if (ref.current) ref.current.scrollTop = ref.current.scrollHeight
  }, [events.length])
  return (
    <div className="rounded-lg border border-line bg-surface-2/40">
      <div className="border-b border-line px-3 py-1 text-[11px] font-semibold uppercase tracking-wide text-ink-3">{label}</div>
      <ol ref={ref} className="max-h-56 space-y-0.5 overflow-y-auto px-3 py-1.5 font-mono text-[12px] leading-5" style={noLig} aria-live="polite">
        {shown.length === 0 && <li className="text-ink-3">(nothing yet)</li>}
        {shown.map((e, i) => (
          <li key={events.length - shown.length + i} className={cx('flex gap-2', e.tone === 'err' ? 'text-err' : e.tone === 'ok' ? 'text-ok' : e.tone === 'warn' ? 'text-warn' : 'text-ink-2')}>
            {e.t && <span className="shrink-0 text-ink-3">{e.t}</span>}
            <span className="min-w-0 break-words">{e.text}</span>
          </li>
        ))}
      </ol>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Config / terminal panel with tabs and marked lines.
// ---------------------------------------------------------------------------
export interface ConfigFile {
  name: string
  /** Shown in the header, e.g. 'yaml', 'Dockerfile', 'hcl', 'shell'. */
  lang: string
  code: string
  /** 1-based lines to mark (▸ in the gutter + tint). */
  mark?: number[]
  note?: ReactNode
}

export function ConfigPanel({ files, active, onActive, label = 'Config' }: { files: ConfigFile[]; active?: number; onActive?: (i: number) => void; label?: string }) {
  const [own, setOwn] = useState(0)
  const idx = Math.min(active ?? own, files.length - 1)
  const set = onActive ?? setOwn
  const f = files[idx]
  const tabsId = useId()
  const [copied, setCopied] = useState(false)
  const preRef = useRef<HTMLPreElement>(null)
  const firstMark = f?.mark?.length ? Math.min(...f.mark) : 0
  // Keep the first highlighted line visible inside the panel (scrolls the panel only, never the page).
  useEffect(() => {
    const pre = preRef.current
    if (!pre || !firstMark) return
    const el = pre.querySelector<HTMLElement>('[data-mark]')
    if (!el) return
    const top = el.offsetTop - pre.offsetTop
    if (top < pre.scrollTop || top > pre.scrollTop + pre.clientHeight - 40) pre.scrollTop = Math.max(0, top - pre.clientHeight / 3)
  }, [firstMark, idx, f?.code])
  if (!f) return null
  const marks = new Set(f.mark ?? [])
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowRight') { e.preventDefault(); set((idx + 1) % files.length) }
    if (e.key === 'ArrowLeft') { e.preventDefault(); set((idx - 1 + files.length) % files.length) }
  }
  return (
    <div className="overflow-hidden rounded-lg border border-line bg-surface-2/50">
      <div className="flex flex-wrap items-center justify-between gap-1 border-b border-line/70 px-2 py-1">
        <div role="tablist" aria-label={label} className="flex flex-wrap gap-0.5" onKeyDown={onKey}>
          {files.map((file, i) => (
            <button
              key={file.name}
              role="tab"
              id={`${tabsId}-t${i}`}
              aria-selected={i === idx}
              aria-controls={`${tabsId}-p`}
              tabIndex={i === idx ? 0 : -1}
              onClick={() => set(i)}
              className={cx('rounded px-1.5 py-0.5 font-mono text-[11px]', i === idx ? 'bg-surface text-ink shadow-sm ring-1 ring-line' : 'text-ink-3 hover:text-ink')}
            >
              {file.name}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <span className="font-mono text-[10px] uppercase text-ink-3">{f.lang}</span>
          <button
            type="button"
            className="rounded px-1.5 py-0.5 text-[11px] text-ink-3 hover:bg-surface-2 hover:text-ink"
            aria-label={`Copy ${f.name}`}
            onClick={() => navigator.clipboard?.writeText(f.code).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1200) })}
          >
            {copied ? 'Copied' : 'Copy'}
          </button>
        </div>
      </div>
      <pre ref={preRef} id={`${tabsId}-p`} role="tabpanel" aria-labelledby={`${tabsId}-t${idx}`} tabIndex={0} className="max-h-[26rem] overflow-auto py-1.5 font-mono text-[12px] leading-5" style={noLig}>
        {f.code.replace(/\n$/, '').split('\n').map((l, i) => {
          const m = marks.has(i + 1)
          return (
            <div key={i} data-mark={m || undefined} className={cx('flex pr-3', m && 'bg-accent-soft/80')}>
              <span aria-hidden className={cx('inline-block w-4 shrink-0 select-none text-center', m ? 'text-accent' : 'text-transparent')}>▸</span>
              <span aria-hidden className="inline-block w-7 shrink-0 select-none pr-2 text-right text-ink-3/70">{i + 1}</span>
              <span className={cx('whitespace-pre', m ? 'text-ink' : 'text-ink-2')}>{l || ' '}</span>
              {m && <span className="sr-only"> (highlighted line)</span>}
            </div>
          )
        })}
      </pre>
      {f.note && <div className="border-t border-line/70 px-3 py-1.5 text-xs text-ink-2">{f.note}</div>}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Guided exploration, assumptions, docs
// ---------------------------------------------------------------------------
export interface GuideItem {
  try: ReactNode
  observe: ReactNode
  why: ReactNode
}

export function Guide({ items }: { items: GuideItem[] }) {
  return (
    <section aria-label="Guided exploration" className="rounded-lg border border-line">
      <h3 className="border-b border-line bg-surface-2/50 px-3 py-1.5 text-xs font-semibold uppercase tracking-wide text-ink-3">Guided exploration</h3>
      <ol className="divide-y divide-line">
        {items.map((it, i) => (
          <li key={i} className="grid gap-1 px-3 py-2 text-sm leading-relaxed text-ink-2 [&_code]:rounded [&_code]:bg-surface-2 [&_code]:px-1 [&_code]:font-mono [&_code]:text-[0.85em] [&_code]:text-ink">
            <p><span className="mr-1 font-semibold text-accent">{i + 1}. Try this:</span>{it.try}</p>
            <p><span className="mr-1 font-semibold text-ink">Observe:</span>{it.observe}</p>
            <p><span className="mr-1 font-semibold text-ink">Why:</span>{it.why}</p>
          </li>
        ))}
      </ol>
    </section>
  )
}

export function Assumptions({ children }: { children: ReactNode }) {
  return (
    <details className="group rounded-lg border border-line bg-surface-2/50 text-sm text-ink-2">
      <summary className="cursor-pointer select-none list-none px-3 py-2 font-medium text-ink-2 hover:text-ink [&::-webkit-details-marker]:hidden">
        <span aria-hidden className="mr-1.5 inline-block transition-transform group-open:rotate-90">▸</span>
        What this models / assumptions
      </summary>
      <div className="space-y-1.5 px-3 pb-3 leading-relaxed [&_code]:rounded [&_code]:bg-surface-2 [&_code]:px-1 [&_code]:font-mono [&_code]:text-[0.85em] [&_li]:ml-4 [&_li]:list-disc">
        {children}
      </div>
    </details>
  )
}

export interface DocLink {
  label: string
  url: string
}

export function Docs({ links }: { links: DocLink[] }) {
  return (
    <section aria-label="Official documentation" className="text-sm">
      <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-ink-3">Docs</h3>
      <ul className="flex flex-col gap-0.5">
        {links.map((l) => (
          <li key={l.url}>
            <a href={l.url} target="_blank" rel="noreferrer noopener" className="text-accent underline decoration-accent/30 underline-offset-2 hover:decoration-accent">
              {l.label}
            </a>
            <span className="ml-1.5 text-[11px] text-ink-3">{new URL(l.url).hostname}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}

// ---------------------------------------------------------------------------
// Scenario frame: viz on the left, config + narration on the right (stacks in
// narrow containers), then guide, assumptions and docs.
// ---------------------------------------------------------------------------
export function Scenario({
  title, intro, toolbar, controls, main, side, guide, assumptions, docs, legend,
}: {
  title: string
  intro?: ReactNode
  toolbar?: ReactNode
  controls?: ReactNode
  main: ReactNode
  side?: ReactNode
  guide: GuideItem[]
  assumptions: ReactNode
  docs: DocLink[]
  legend?: ReactNode
}) {
  return (
    <VizFrame
      title={title}
      fidelity="model"
      fidelityNote="A simplified, deterministic model of real infrastructure behavior. Timings and sizes are illustrative; see the assumptions note."
      toolbar={toolbar}
    >
      <div className="@container space-y-3">
        {intro && <p className="text-sm leading-relaxed text-ink-2 [&_code]:rounded [&_code]:bg-surface-2 [&_code]:px-1 [&_code]:font-mono [&_code]:text-[0.85em]">{intro}</p>}
        {controls && <div className="rounded-lg border border-line bg-surface-2/30 px-3 py-2">{controls}</div>}
        <div className={cx('grid min-w-0 gap-3', !!side && '@3xl:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]')}>
          <div className="@container min-w-0 space-y-3">{main}</div>
          {side && <div className="@container min-w-0 space-y-3">{side}</div>}
        </div>
        {legend}
        <Guide items={guide} />
        <Assumptions>{assumptions}</Assumptions>
        <Docs links={docs} />
      </div>
    </VizFrame>
  )
}

// ---------------------------------------------------------------------------
// Sequence diagram (SVG) for protocol exchanges. Messages after `upto` are
// hidden; message `upto` is highlighted. Lost messages end in ✕.
// ---------------------------------------------------------------------------
export interface SeqMsg {
  from: number
  to: number
  label: string
  /** Second line under the arrow (e.g. seq/ack numbers). */
  detail?: string
  lost?: boolean
  kind?: Kind
  /** Draw as a self-note on the `from` lifeline instead of an arrow. */
  note?: boolean
}

export function SeqDiagram({ actors, msgs, upto, ariaLabel, rowH = 40 }: { actors: string[]; msgs: SeqMsg[]; upto: number; ariaLabel: string; rowH?: number }) {
  const colW = 170
  const W = Math.max(340, actors.length * colW)
  const x = (i: number) => (W / actors.length) * (i + 0.5)
  const top = 34
  const H = top + msgs.length * rowH + 12
  const markerId = useId().replace(/:/g, '')
  return (
    <div className="overflow-x-auto rounded-lg border border-line bg-surface">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={ariaLabel} style={{ minWidth: Math.round(W * 0.9), width: '100%' }} className="block font-sans">
        <defs>
          {(['req', 'network', 'control', 'state', 'workload', 'config', 'gate', 'artifact', 'var'] as Kind[]).map((k) => (
            <marker key={k} id={`${markerId}-${k}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M0,0 L10,5 L0,10 z" fill={kindColor[k]} />
            </marker>
          ))}
        </defs>
        {actors.map((a, i) => (
          <g key={a}>
            <rect x={x(i) - 70} y={4} width={140} height={22} rx={6} fill="var(--surface-2)" stroke="var(--line)" />
            <text x={x(i)} y={19} textAnchor="middle" fontSize={12} fontWeight={600} fill="var(--ink)">{a}</text>
            <line x1={x(i)} x2={x(i)} y1={26} y2={H - 4} stroke="var(--line)" strokeDasharray="4 4" />
          </g>
        ))}
        {msgs.map((m, i) => {
          if (i > upto) return null
          const y = top + i * rowH + 16
          const cur = i === upto
          const k = m.kind ?? 'req'
          const col = kindColor[k]
          const op = cur ? 1 : 0.55
          if (m.note) {
            return (
              <g key={i} opacity={op}>
                <rect x={x(m.from) - 78} y={y - 12} width={156} height={m.detail ? 30 : 20} rx={4} fill="var(--surface)" stroke={col} strokeDasharray="3 2" />
                <text x={x(m.from)} y={y + 2} textAnchor="middle" fontSize={11} fill="var(--ink)">{m.label}</text>
                {m.detail && <text x={x(m.from)} y={y + 14} textAnchor="middle" fontSize={10} fill="var(--ink-3)" fontFamily="var(--font-mono)">{m.detail}</text>}
              </g>
            )
          }
          const x1 = x(m.from)
          const x2full = x(m.to)
          const x2 = m.lost ? x1 + (x2full - x1) * 0.55 : x2full
          const mid = (x1 + x2full) / 2
          return (
            <g key={i} opacity={op}>
              <line x1={x1} x2={x2} y1={y} y2={y} stroke={col} strokeWidth={cur ? 2.5 : 1.5} strokeDasharray={m.lost ? '5 3' : undefined} markerEnd={m.lost ? undefined : `url(#${markerId}-${k})`} />
              {m.lost && <text x={x2} y={y + 4} textAnchor="middle" fontSize={14} fontWeight={700} fill="var(--err)">✕</text>}
              <text x={mid} y={y - 5} textAnchor="middle" fontSize={11.5} fontWeight={cur ? 700 : 500} fill="var(--ink)" fontFamily="var(--font-mono)" style={noLig}>
                {m.label}{m.lost ? ' (lost)' : ''}
              </text>
              {m.detail && <text x={mid} y={y + 13} textAnchor="middle" fontSize={10} fill="var(--ink-3)" fontFamily="var(--font-mono)" style={noLig}>{m.detail}</text>}
            </g>
          )
        })}
      </svg>
    </div>
  )
}

/** A simple horizontal bar row (used for budgets / waterfalls). */
export function Bar({ start, width, total, label, kind = 'req', active, valueLabel }: { start: number; width: number; total: number; label: string; kind?: Kind; active?: boolean; valueLabel?: string }) {
  const l = (start / total) * 100
  const w = Math.max((width / total) * 100, 0.6)
  return (
    <div className="grid grid-cols-[7.5rem_minmax(0,1fr)] items-center gap-2 text-xs @xl:grid-cols-[10rem_minmax(0,1fr)]">
      <span className={cx('truncate', active ? 'font-semibold text-ink' : 'text-ink-2')}>{label}</span>
      <div className="relative h-5 rounded bg-surface-2">
        <div
          className="absolute inset-y-0.5 rounded-sm transition-all duration-300"
          style={{ left: `${l}%`, width: `${w}%`, background: kindColor[kind], opacity: active ? 1 : 0.55 }}
        />
        {valueLabel && (
          <span className="absolute inset-y-0 my-auto flex h-4 items-center rounded bg-surface/85 px-0.5 font-mono text-[10px] text-ink" style={{ left: `min(calc(${l + w}% + 4px), calc(100% - 4.5rem))` }}>{valueLabel}</span>
        )}
      </div>
    </div>
  )
}
