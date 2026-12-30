/**
 * Small shared UI for the scale lab: hand-drawn SVG line chart (axes, units,
 * direct labels, dash patterns, keyboard cursor), form controls, and panels.
 */
import { useId, useState, type ReactNode } from 'react'
import { fmtNum, niceTicks, SERIES, useWidth, type Series } from './helpers.ts'
import { CodeBlock } from '../../components/CodeBlock.tsx'

/**
 * Line chart over x (e.g. simulated seconds). Keyboard: focus the chart, ←/→ move
 * the cursor, Home/End jump. `xMax` lets a run in progress fill the axis gradually.
 */
export function LineChart({
  title, unit, x, series, xMax, yMax, refs = [], height = 150, xLabel = 'simulated time (s)', fmt = (v) => fmtNum(v, 1), points = false, xFmt = (v) => fmtNum(v),
}: {
  title: string
  unit: string
  x: number[]
  series: Series[]
  xMax?: number
  yMax?: number
  refs?: { y: number; label: string }[]
  height?: number
  xLabel?: string
  fmt?: (v: number) => string
  points?: boolean
  xFmt?: (v: number) => string
}) {
  const [box, w] = useWidth<HTMLDivElement>()
  const [cur, setCur] = useState<number | null>(null)
  const id = useId()
  const longest = Math.max(...series.map((s) => s.label.length), 4)
  const m = { l: 42, r: Math.min(110, 14 + longest * 6.2), t: 10, b: 30 }
  const iw = Math.max(40, w - m.l - m.r)
  const ih = height - m.t - m.b
  const x1 = xMax ?? (x.length ? x[x.length - 1] : 1)
  const x0 = x.length ? Math.min(0, x[0]) : 0
  let ymax = yMax ?? 0
  if (yMax === undefined) {
    for (const s of series) for (const v of s.values) if (v != null && Number.isFinite(v) && v > ymax) ymax = v
    for (const r of refs) if (r.y > ymax) ymax = r.y
  }
  const ticks = niceTicks(ymax || 1)
  const top = ticks[ticks.length - 1]
  const sx = (v: number) => m.l + ((v - x0) / Math.max(1e-9, x1 - x0)) * iw
  const sy = (v: number) => m.t + ih - (Math.min(v, top * 1.05) / top) * ih
  const xt = niceTicks(x1 - x0, w < 360 ? 3 : 5).filter((v) => v <= x1 - x0 + 1e-9)

  // direct labels: at each series' last value, pushed apart vertically
  const labels = series
    .map((s, i) => {
      let k = s.values.length - 1
      while (k >= 0 && (s.values[k] == null || !Number.isFinite(s.values[k]!))) k--
      return k < 0 ? null : { i, y: sy(s.values[k]!), x: sx(x[k]), label: s.label }
    })
    .filter((v): v is NonNullable<typeof v> => !!v)
    .sort((a, b) => a.y - b.y)
  for (let i = 1; i < labels.length; i++) if (labels[i].y - labels[i - 1].y < 11) labels[i].y = labels[i - 1].y + 11
  const overflow = labels.length ? labels[labels.length - 1].y - (m.t + ih + 4) : 0
  if (overflow > 0) for (const l of labels) l.y -= overflow

  const path = (vals: (number | null)[]) => {
    let d = ''
    let pen = false
    vals.forEach((v, i) => {
      if (v == null || !Number.isFinite(v) || i >= x.length) { pen = false; return }
      d += (pen ? 'L' : 'M') + sx(x[i]).toFixed(1) + ',' + sy(v).toFixed(1)
      pen = true
    })
    return d
  }
  const n = x.length
  const c = cur != null && cur < n ? cur : null
  const onKey = (e: React.KeyboardEvent) => {
    if (!n) return
    const k = e.key
    if (k === 'ArrowRight' || k === 'ArrowLeft' || k === 'Home' || k === 'End') {
      e.preventDefault()
      setCur((p) => {
        const base = p ?? n - 1
        if (k === 'Home') return 0
        if (k === 'End') return n - 1
        return Math.max(0, Math.min(n - 1, base + (k === 'ArrowRight' ? 1 : -1)))
      })
    } else if (k === 'Escape') setCur(null)
  }
  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!n) return
    const r = e.currentTarget.getBoundingClientRect()
    const px = ((e.clientX - r.left) / r.width) * w
    let best = 0
    for (let i = 1; i < n; i++) if (Math.abs(sx(x[i]) - px) < Math.abs(sx(x[best]) - px)) best = i
    setCur(best)
  }
  const last = (s: Series) => {
    for (let k = s.values.length - 1; k >= 0; k--) if (s.values[k] != null) return s.values[k]!
    return null
  }
  const summary = `${title}. ` + series.map((s) => `${s.label}: ${last(s) == null ? 'no data' : fmt(last(s)!) + ' ' + unit}`).join('; ')

  return (
    <div ref={box} className="min-w-0">
      <div className="mb-1 flex items-baseline justify-between gap-2">
        <h4 className="text-xs font-semibold text-ink" id={id}>{title}</h4>
        <span className="font-mono text-[10px] text-ink-3">{unit}</span>
      </div>
      <svg
        width={w}
        height={height}
        role="img"
        aria-labelledby={id}
        aria-describedby={id + 'd'}
        tabIndex={0}
        onKeyDown={onKey}
        onPointerMove={onMove}
        onPointerLeave={() => setCur(null)}
        onBlur={() => setCur(null)}
        className="block touch-none overflow-visible rounded"
      >
        <desc id={id + 'd'}>{summary}. Use left and right arrow keys to read values.</desc>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={m.l} x2={m.l + iw} y1={sy(t)} y2={sy(t)} stroke="var(--line)" strokeWidth={1} />
            <text x={m.l - 5} y={sy(t) + 3} textAnchor="end" fontSize={9.5} fill="var(--ink-3)" className="font-mono">{t < 10 && t !== Math.round(t) ? String(+t.toFixed(2)) : fmtNum(t)}</text>
          </g>
        ))}
        {xt.map((t) => (
          <text key={t} x={sx(x0 + t)} y={m.t + ih + 12} textAnchor="middle" fontSize={9.5} fill="var(--ink-3)" className="font-mono">{xFmt(x0 + t)}</text>
        ))}
        <text x={m.l + iw / 2} y={height - 3} textAnchor="middle" fontSize={9.5} fill="var(--ink-3)">{xLabel}</text>
        <line x1={m.l} x2={m.l} y1={m.t} y2={m.t + ih} stroke="var(--ink-3)" strokeWidth={1} />
        <line x1={m.l} x2={m.l + iw} y1={m.t + ih} y2={m.t + ih} stroke="var(--ink-3)" strokeWidth={1} />
        {refs.map((r) => (
          <g key={r.label}>
            <line x1={m.l} x2={m.l + iw} y1={sy(r.y)} y2={sy(r.y)} stroke="var(--err)" strokeDasharray="3 3" strokeWidth={1} />
            <text x={m.l + 3} y={sy(r.y) - 3} fontSize={9} fill="var(--err)">{r.label}</text>
          </g>
        ))}
        {series.map((s, i) => {
          const st = SERIES[(s.style ?? i) % SERIES.length]
          return (
            <g key={s.label}>
              <path d={path(s.values)} fill="none" stroke={st.color} strokeWidth={s.width ?? 1.75} strokeDasharray={st.dash} strokeLinejoin="round" />
              {points && s.values.map((v, k) => (v == null || !Number.isFinite(v) || k >= n ? null : <circle key={k} cx={sx(x[k])} cy={sy(v)} r={2.6} fill="var(--surface)" stroke={st.color} strokeWidth={1.5} />))}
            </g>
          )
        })}
        {labels.map((l) => {
          const st = SERIES[(series[l.i].style ?? l.i) % SERIES.length]
          return (
            <g key={l.label}>
              {l.x > m.l + iw - 12 && <line x1={l.x + 2} x2={m.l + iw + 6} y1={sy(lastVal(series[l.i]))} y2={l.y} stroke={st.color} strokeWidth={0.75} opacity={0.6} />}
              <line x1={m.l + iw + 6} x2={m.l + iw + 16} y1={l.y} y2={l.y} stroke={st.color} strokeWidth={1.75} strokeDasharray={st.dash ? '3 2' : ''} />
              <text x={m.l + iw + 19} y={l.y + 3} fontSize={9.5} fill="var(--ink-2)">{l.label}</text>
            </g>
          )
        })}
        {c != null && (
          <g pointerEvents="none">
            <line x1={sx(x[c])} x2={sx(x[c])} y1={m.t} y2={m.t + ih} stroke="var(--ink-3)" strokeDasharray="2 2" />
            {(() => {
              const rows = series.map((s) => `${s.label}: ${s.values[c] == null ? '–' : fmt(s.values[c]!)}`)
              const bw = Math.max(...rows.map((r) => r.length), 10) * 5.6 + 12
              const bx = sx(x[c]) + bw + 8 > w ? sx(x[c]) - bw - 6 : sx(x[c]) + 6
              return (
                <g>
                  <rect x={bx} y={m.t} width={bw} height={14 + rows.length * 12} rx={4} fill="var(--surface)" stroke="var(--line)" />
                  <text x={bx + 6} y={m.t + 11} fontSize={9.5} fill="var(--ink-3)" className="font-mono">{xFmt(x[c])} {xLabel.includes('(s)') ? 's' : ''}</text>
                  {rows.map((r, k) => (
                    <text key={k} x={bx + 6} y={m.t + 23 + k * 12} fontSize={9.5} fill="var(--ink)" className="font-mono">{r}</text>
                  ))}
                </g>
              )
            })()}
          </g>
        )}
      </svg>
    </div>
  )
}
function lastVal(s: Series): number {
  for (let k = s.values.length - 1; k >= 0; k--) if (s.values[k] != null && Number.isFinite(s.values[k]!)) return s.values[k]!
  return 0
}

// --------------------------------------------------------------------------- controls
export function Slider({ label, value, min, max, step = 1, onChange, fmt, hint, disabled }: {
  label: string; value: number; min: number; max: number; step?: number; onChange: (v: number) => void; fmt?: (v: number) => string; hint?: string; disabled?: boolean
}) {
  return (
    <label className={'flex min-w-0 flex-col gap-0.5 text-xs text-ink-3 ' + (disabled ? 'opacity-50' : '')} title={hint}>
      <span className="flex justify-between gap-2">
        <span className="font-medium text-ink-2">{label}</span>
        <span className="font-mono text-ink">{fmt ? fmt(value) : value}</span>
      </span>
      <input type="range" min={min} max={max} step={step} value={value} disabled={disabled} onChange={(e) => onChange(Number(e.target.value))} className="accent-[var(--accent)]" />
    </label>
  )
}

export function Toggle({ label, checked, onChange, hint, disabled }: { label: ReactNode; checked: boolean; onChange: (v: boolean) => void; hint?: string; disabled?: boolean }) {
  return (
    <label className={'flex cursor-pointer items-center gap-2 text-xs text-ink-2 ' + (disabled ? 'opacity-50' : '')} title={hint}>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} className="h-3.5 w-3.5 accent-[var(--accent)]" />
      <span>{label}</span>
    </label>
  )
}

export function Segmented<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex flex-wrap gap-1 rounded-lg border border-line bg-surface-2/50 p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={'rounded-md px-2.5 py-1 text-xs ' + (value === o.value ? 'bg-surface font-semibold text-ink shadow-sm ring-1 ring-line' : 'text-ink-3 hover:text-ink')}
        >
          {value === o.value && <span aria-hidden>● </span>}
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function Btn({ children, onClick, primary, disabled, label }: { children: ReactNode; onClick: () => void; primary?: boolean; disabled?: boolean; label?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      className={
        'inline-flex h-8 items-center gap-1.5 rounded-md border px-3 text-xs font-medium disabled:opacity-40 ' +
        (primary ? 'border-accent bg-accent text-white hover:opacity-90 dark:text-bg' : 'border-line bg-surface text-ink-2 hover:bg-surface-2 hover:text-ink')
      }
    >
      {children}
    </button>
  )
}

// --------------------------------------------------------------------------- panels
export function Guide({ guide }: { guide: { try: string[]; observe: string[]; why: string } }) {
  return (
    <div className="grid gap-3 rounded-lg border border-accent/30 bg-accent-soft/40 p-3 text-sm md:grid-cols-3">
      <div>
        <p className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-accent">1 · Try this</p>
        <ul className="list-disc space-y-1 pl-4 text-ink-2">{guide.try.map((t) => <li key={t}>{t}</li>)}</ul>
      </div>
      <div>
        <p className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-accent">2 · Observe</p>
        <ul className="list-disc space-y-1 pl-4 text-ink-2">{guide.observe.map((t) => <li key={t}>{t}</li>)}</ul>
      </div>
      <div>
        <p className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-accent">3 · Why</p>
        <p className="text-ink-2">{guide.why}</p>
      </div>
    </div>
  )
}

export function Assumptions({ items, open = true, title = 'Assumptions (read these before trusting any number)' }: { items: ReactNode[]; open?: boolean; title?: string }) {
  return (
    <details open={open} className="rounded-lg border-2 border-warn/40 bg-warn/5 p-3 text-sm">
      <summary className="cursor-pointer font-semibold text-ink">
        <span aria-hidden className="mr-1 text-warn">◐</span>
        {title}
      </summary>
      <ul className="mt-2 list-disc space-y-1 pl-5 text-ink-2">{items.map((t, i) => <li key={i}>{t}</li>)}</ul>
    </details>
  )
}

export function GoPanel({ code, title, note }: { code: string; title: string; note?: ReactNode }) {
  return (
    <details className="rounded-lg border border-line bg-surface-2/30 p-3 text-sm">
      <summary className="cursor-pointer font-semibold text-ink">
        <span className="mr-1 rounded bg-e-chan/15 px-1.5 py-0.5 font-mono text-[10px] text-e-chan">Go</span>
        {title}
      </summary>
      {note && <p className="mt-2 text-xs text-ink-3">{note}</p>}
      <div className="mt-2 [tab-size:4]">
        <CodeBlock code={code} title="main.go — verified with go1.27.5 (go vet, go run, unit tests)" />
      </div>
    </details>
  )
}

export function Stat({ label, value, sub, tone }: { label: string; value: ReactNode; sub?: ReactNode; tone?: 'ok' | 'err' | 'warn' }) {
  const c = tone === 'err' ? 'text-err' : tone === 'warn' ? 'text-warn' : tone === 'ok' ? 'text-ok' : 'text-ink'
  return (
    <div className="min-w-0 rounded-lg border border-line bg-surface px-3 py-2">
      <div className="truncate text-[10px] font-medium uppercase tracking-wider text-ink-3">{label}</div>
      <div className={'font-mono text-base font-semibold ' + c}>{value}</div>
      {sub && <div className="truncate text-[10px] text-ink-3">{sub}</div>}
    </div>
  )
}

/** Horizontal utilization bar: fill + hatching when over 85 %, and the number as text. */
export function UtilBar({ value, max, label, unit = '', width = 100 }: { value: number; max: number; label?: string; unit?: string; width?: number }) {
  const f = max > 0 && Number.isFinite(max) ? Math.min(1, value / max) : 0
  const hot = f >= 0.85
  return (
    <div className="flex items-center gap-1.5 text-[10px]" aria-label={`${label ?? ''} ${fmtNum(value)} of ${Number.isFinite(max) ? fmtNum(max) : 'unbounded'}${unit}`}>
      {label && <span className="w-9 shrink-0 text-ink-3">{label}</span>}
      <span className="relative h-2 overflow-hidden rounded-sm border border-line bg-surface-2" style={{ width }}>
        <span className={'motion-bar absolute inset-y-0 left-0 ' + (hot ? 'bg-err/80' : 'bg-accent/70')} style={{ width: f * 100 + '%', backgroundImage: hot ? 'repeating-linear-gradient(45deg, transparent 0 3px, rgba(255,255,255,.45) 3px 5px)' : undefined }} />
      </span>
      <span className="font-mono text-ink-2">{fmtNum(value)}{Number.isFinite(max) ? '/' + fmtNum(max) : ''}{unit}{hot ? ' ▲' : ''}</span>
    </div>
  )
}
