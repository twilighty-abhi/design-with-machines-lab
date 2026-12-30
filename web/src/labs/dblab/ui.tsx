/** Shared presentation pieces for the database lab. */
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, type ReactNode, type RefObject, type SVGProps } from 'react'
import { GoCode, ModelNote, PanelTitle, cx } from '../../viz/b/ui.tsx'
import { AnimatedNumber, Glide, MotionSvg, ease, tween, useReducedMotion, useReplayClass } from '../../viz/motion.tsx'
import type { SnapNode } from './btree.ts'
import type { Scenario } from './scenarios.ts'

export const FIDELITY_NOTE = 'A teaching engine modeled on PostgreSQL behavior; not PostgreSQL. Results follow PostgreSQL’s documented rules where modeled; sizes, costs and timings are illustrative.'

/** Inline `code` spans in plain text. */
export function Md({ text }: { text: string }) {
  const parts = text.split(/(`[^`]+`)/g)
  return (
    <>
      {parts.map((p, i) =>
        p.startsWith('`') && p.endsWith('`') ? (
          <code key={i} className="rounded bg-surface-2 px-1 font-mono text-[0.85em] text-ink" style={{ fontVariantLigatures: 'none' }}>
            {p.slice(1, -1)}
          </code>
        ) : (
          <Fragment key={i}>{p}</Fragment>
        ),
      )}
    </>
  )
}

export function Card({ title, right, children, className }: { title?: ReactNode; right?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cx('min-w-0 rounded-lg border border-line bg-surface p-3', className)}>
      {title && <PanelTitle right={right}>{title}</PanelTitle>}
      {children}
    </section>
  )
}

/**
 * A value that counts to its new number when it changes. Numbers animate directly; strings
 * animate their first number and keep the surrounding text ("1,234 q/s", "≥ 4", "12%").
 * Anything else renders as is.
 */
export function AnimatedValue({ value }: { value: ReactNode }) {
  if (typeof value === 'number') return Number.isInteger(value) ? <AnimatedNumber value={value} /> : <AnimatedNumber value={value} format={(n) => n.toFixed(decimalsOf(String(value)))} />
  if (typeof value !== 'string') return <>{value}</>
  const m = /^(.*?)(-?\d[\d,]*(?:\.\d+)?)(.*)$/s.exec(value)
  if (!m) return <>{value}</>
  const [, pre, num, post] = m
  const n = Number(num.replace(/,/g, ''))
  if (!Number.isFinite(n)) return <>{value}</>
  const dec = decimalsOf(num)
  const grouped = num.includes(',')
  const fmt = (x: number) => (grouped ? x.toLocaleString(undefined, { minimumFractionDigits: dec, maximumFractionDigits: dec }) : x.toFixed(dec))
  return (
    <>
      {pre}
      <AnimatedNumber value={n} format={fmt} />
      {post}
    </>
  )
}
const decimalsOf = (s: string) => (s.includes('.') ? s.split('.')[1].replace(/\D.*$/, '').length : 0)

/** Briefly highlights its content whenever `dep` changes (CSS motion-flash; instant under reduced motion). */
export function Flash({ dep, children, className }: { dep: unknown; children: ReactNode; className?: string }) {
  const ref = useReplayClass<HTMLSpanElement>(dep, 'motion-flash')
  return <span ref={ref} className={cx('rounded', className)}>{children}</span>
}

export function Stat({ label, value, sub, tone }: { label: string; value: ReactNode; sub?: ReactNode; tone?: 'ok' | 'warn' | 'err' }) {
  const ref = useReplayClass<HTMLDivElement>(typeof value === 'string' || typeof value === 'number' ? value : null, 'motion-flash')
  return (
    <div ref={ref} className="min-w-0 rounded-md border border-line bg-surface-2/40 px-2.5 py-1.5">
      <div className="text-[11px] leading-tight text-ink-3">{label}</div>
      <div className={cx('font-mono text-base font-semibold transition-colors duration-300', tone === 'ok' && 'text-ok', tone === 'warn' && 'text-warn', tone === 'err' && 'text-err', !tone && 'text-ink')}>
        <AnimatedValue value={value} />
      </div>
      {sub && <div className="text-[11px] text-ink-3">{sub}</div>}
    </div>
  )
}

/** Database cylinder (the fixed DB entity shape). */
export function Cylinder({ label, sub, tone = 'normal', size = 44, children }: { label: string; sub?: ReactNode; tone?: 'normal' | 'primary' | 'down' | 'warn'; size?: number; children?: ReactNode }) {
  const stroke = tone === 'down' ? 'var(--ink-3)' : tone === 'warn' ? 'var(--warn)' : 'var(--e-db)'
  const h = Math.round(size * 1.14)
  return (
    <div className="flex min-w-[5.5rem] flex-col items-center text-center">
      <svg width={size} height={h} viewBox="0 0 44 50" aria-hidden>
        <path className="motion-paint" d="M3 9v32c0 4.4 8.5 7 19 7s19-2.6 19-7V9" fill={tone === 'primary' ? 'var(--e-db)' : 'var(--surface)'} fillOpacity={tone === 'primary' ? 0.22 : 1} stroke={stroke} strokeWidth={tone === 'primary' ? 3 : 2} strokeDasharray={tone === 'down' ? '4 3' : undefined} />
        <ellipse className="motion-paint" cx="22" cy="9" rx="19" ry="7" fill="var(--surface)" stroke={stroke} strokeWidth={tone === 'primary' ? 3 : 2} strokeDasharray={tone === 'down' ? '4 3' : undefined} />
        {tone === 'down' && <path className="motion-pop" d="M12 20l20 20M32 20L12 40" stroke="var(--err)" strokeWidth="2.5" />}
      </svg>
      <span className="font-mono text-xs font-semibold text-ink">{label}</span>
      {sub && <span className="text-[11px] leading-tight text-ink-3">{sub}</span>}
      {children}
    </div>
  )
}

/** Scenario text: what to observe, explanation, assumptions, Go snippet, docs. */
export function ScenarioInfo({ sc }: { sc: Scenario }) {
  return (
    <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <div className="min-w-0 space-y-3">
        <Card title="What to observe">
          <ul className="list-disc space-y-1 pl-5 text-sm text-ink-2">
            {sc.observe.map((o, i) => (
              <li key={i}>
                <Md text={o} />
              </li>
            ))}
          </ul>
        </Card>
        <Card title="Why it works this way">
          <div className="space-y-2 text-sm leading-relaxed text-ink-2">
            {sc.explain.map((p, i) => (
              <p key={i}>
                <Md text={p} />
              </p>
            ))}
          </div>
        </Card>
        <ModelNote>
          <p>
            <strong className="text-ink">Simulation.</strong> {FIDELITY_NOTE}
          </p>
          <ul className="list-disc space-y-1 pl-5">
            {sc.assumptions.map((a, i) => (
              <li key={i}>
                <Md text={a} />
              </li>
            ))}
          </ul>
        </ModelNote>
        <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-ink-3">
          <span>PostgreSQL docs:</span>
          {sc.docs.map((d) => (
            <a key={d.url} href={d.url} target="_blank" rel="noreferrer" className="text-accent underline-offset-2 hover:underline">
              {d.label} ↗
            </a>
          ))}
        </div>
      </div>
      <div className="min-w-0">
        <GoCode code={sc.go.code} label={`Go · database/sql — ${sc.go.title} (compiles with the stdlib; not executed here)`} />
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// B-tree drawing
// ---------------------------------------------------------------------------
interface Placed<K> {
  n: SnapNode<K>
  x: number
  y: number
  w: number
  depth: number
}
const CELL = 30
const NODE_H = 24
const GAP_X = 10
const GAP_Y = 46

export function BTreeSvg<K>({ tree, hl = [], fmt, label, cell = CELL }: { tree: SnapNode<K>; hl?: number[]; fmt: (k: K) => string; label: string; cell?: number }) {
  const layout = useMemo(() => {
    const placed: Placed<K>[] = []
    let cursor = 0
    const widthOf = (n: SnapNode<K>) => Math.max(1, n.keys.length) * cell + 6
    const place = (n: SnapNode<K>, depth: number): Placed<K> => {
      const w = widthOf(n)
      if (n.leaf || !n.children?.length) {
        const p = { n, x: cursor, y: depth * (NODE_H + GAP_Y), w, depth }
        cursor += w + GAP_X
        placed.push(p)
        return p
      }
      const kids = n.children.map((c) => place(c, depth + 1))
      const mid = (kids[0].x + kids[kids.length - 1].x + kids[kids.length - 1].w) / 2
      const p = { n, x: mid - w / 2, y: depth * (NODE_H + GAP_Y), w, depth }
      placed.push(p)
      return p
    }
    place(tree, 0)
    const minX = Math.min(...placed.map((p) => p.x))
    for (const p of placed) p.x -= minX - 4
    const width = Math.max(...placed.map((p) => p.x + p.w)) + 4
    const height = Math.max(...placed.map((p) => p.y)) + NODE_H + 4
    return { placed, width, height }
  }, [tree, cell])
  const byId = new Map(layout.placed.map((p) => [p.n.id, p]))
  const leaves = layout.placed.filter((p) => p.n.leaf).sort((a, b) => a.x - b.x)
  const hlSet = new Set(hl)
  // Nodes keep their ids across operations, so on a split they glide to their new place and
  // the new node pops in. Nothing pops on the first render.
  const ready = useRef(false)
  useEffect(() => { ready.current = true }, [])
  const svgRef = useRef<SVGSVGElement>(null)
  useSizeTween(svgRef, layout.width, layout.height)
  return (
    <div className="overflow-x-auto">
      <svg ref={svgRef} role="img" aria-label={label} viewBox={`0 0 ${layout.width} ${layout.height}`} width={layout.width} height={layout.height} className="mx-auto block max-w-none font-mono" style={{ fontVariantLigatures: 'none' }}>
        {layout.placed.map((p) =>
          p.n.children?.map((c, i) => {
            const cp = byId.get(c.id)!
            const x1 = p.x + 3 + i * cell
            const on = hlSet.has(p.n.id) && hlSet.has(c.id)
            return <MotionSvg as="line" className="motion-paint" key={`${p.n.id}-${c.id}`} x1={x1} y1={p.y + NODE_H} x2={cp.x + cp.w / 2} y2={cp.y} stroke={on ? 'var(--accent)' : 'var(--line)'} strokeWidth={on ? 2.5 : 1.2} />
          }),
        )}
        {leaves.slice(0, -1).map((a, i) => {
          const b = leaves[i + 1]
          return <MotionSvg as="line" key={'lk' + a.n.id} x1={a.x + a.w} y1={a.y + NODE_H / 2} x2={b.x} y2={a.y + NODE_H / 2} stroke="var(--e-ptr)" strokeWidth="1" strokeDasharray="3 2" markerEnd="url(#bt-arrow)" fill="none" />
        })}
        <defs>
          <marker id="bt-arrow" viewBox="0 0 6 6" refX="5" refY="3" markerWidth="5" markerHeight="5" orient="auto">
            <path d="M0 0L6 3L0 6z" fill="var(--e-ptr)" />
          </marker>
        </defs>
        {layout.placed.map((p) => {
          const on = hlSet.has(p.n.id)
          return (
            <Glide key={p.n.id} x={p.x} y={p.y} enterFrom={ready.current ? 0.6 : undefined}>
              <MotionSvg as="rect" className="motion-paint" width={p.w} height={NODE_H} rx={p.n.leaf ? 4 : 2} fill={on ? 'var(--accent-soft)' : 'var(--surface)'} stroke={on ? 'var(--accent)' : p.n.leaf ? 'var(--e-var)' : 'var(--ink-3)'} strokeWidth={on ? 2.5 : 1.2} />
              {p.n.keys.map((k, i) => (
                <g key={i}>
                  {i > 0 && <line x1={3 + i * cell} x2={3 + i * cell} y1={3} y2={NODE_H - 3} stroke="var(--line)" />}
                  <text x={3 + i * cell + cell / 2} y={NODE_H / 2 + 4} textAnchor="middle" fontSize={fmt(k).length > 4 ? 9 : 11} fill="var(--ink)">
                    {fmt(k)}
                  </text>
                </g>
              ))}
              {p.n.keys.length === 0 && (
                <text x={p.w / 2} y={NODE_H / 2 + 4} textAnchor="middle" fontSize="10" fill="var(--ink-3)">
                  empty
                </text>
              )}
              {on && (
                <text className="motion-pop" x={p.w / 2} y={-4} textAnchor="middle" fontSize="9" fill="var(--accent)">
                  ▼
                </text>
              )}
            </Glide>
          )
        })}
      </svg>
    </div>
  )
}

/** Ease an svg's width/height/viewBox when the drawing grows or shrinks (e.g. the tree gains a level). */
function useSizeTween(ref: RefObject<SVGSVGElement | null>, w: number, h: number) {
  const reduced = useReducedMotion()
  const cur = useRef<{ w: number; h: number } | null>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const from = cur.current
    if (!from || reduced || (from.w === w && from.h === h)) { cur.current = { w, h }; return }
    const apply = (k: number) => {
      const c = { w: from.w + (w - from.w) * k, h: from.h + (h - from.h) * k }
      cur.current = c
      el.setAttribute('viewBox', `0 0 ${c.w} ${c.h}`)
      el.setAttribute('width', String(c.w))
      el.setAttribute('height', String(c.h))
    }
    apply(0)
    return tween(0, 1, apply, { duration: 380, easing: ease.inOutCubic })
  }, [w, h, reduced]) // eslint-disable-line react-hooks/exhaustive-deps
}

/** A polyline whose points morph to new values (same point count) instead of jumping. */
function MorphPolyline({ pts, ...rest }: { pts: number[] } & Omit<SVGProps<SVGPolylineElement>, 'points' | 'ref'>) {
  const ref = useRef<SVGPolylineElement>(null)
  const reduced = useReducedMotion()
  const cur = useRef<number[] | null>(null)
  const key = pts.join(',')
  const str = (a: number[]) => a.reduce((acc, v, i) => acc + (i % 2 ? ',' : i ? ' ' : '') + v, '')
  useLayoutEffect(() => {
    const el = ref.current
    const from = cur.current
    if (!el || !from || reduced || from.length !== pts.length) { cur.current = pts; return }
    const apply = (k: number) => {
      const c = from.map((v, i) => v + (pts[i] - v) * k)
      cur.current = c
      el.setAttribute('points', str(c))
    }
    apply(0)
    return tween(0, 1, apply, { duration: 420, easing: ease.inOutCubic })
  }, [key, reduced]) // eslint-disable-line react-hooks/exhaustive-deps
  return <polyline ref={ref} points={str(pts)} {...rest} />
}

/** Tiny log-scale line chart. */
export function LineChart({
  series,
  xs,
  logX,
  logY,
  label,
  marker,
  yLabel,
  xFmt,
  height = 160,
}: {
  series: { name: string; color: string; dash?: string; points: number[] }[]
  xs: number[]
  logX?: boolean
  logY?: boolean
  label: string
  marker?: number
  yLabel?: string
  xFmt?: (x: number) => string
  height?: number
}) {
  const W = 420
  const H = height
  const P = { l: 44, r: 10, t: yLabel ? 20 : 10, b: 26 }
  const fx = (x: number) => (logX ? Math.log10(x) : x)
  const fy = (y: number) => (logY ? Math.log10(Math.max(1, y)) : y)
  const all = series.flatMap((s) => s.points)
  const x0 = fx(xs[0])
  const x1 = fx(xs[xs.length - 1])
  const y0 = logY ? 0 : 0
  const y1 = Math.max(fy(Math.max(...all, 1)), logY ? 1 : 1)
  const X = (x: number) => P.l + ((fx(x) - x0) / (x1 - x0 || 1)) * (W - P.l - P.r)
  const Y = (y: number) => H - P.b - ((fy(y) - y0) / (y1 - y0 || 1)) * (H - P.t - P.b)
  const yTicks = logY ? Array.from({ length: Math.floor(y1) + 1 }, (_, i) => 10 ** i) : [0, Math.max(...all) / 2, Math.max(...all)].map(Math.round)
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={label}>
      {yTicks.map((t) => (
        <g key={t}>
          <line x1={P.l} x2={W - P.r} y1={Y(t)} y2={Y(t)} stroke="var(--line)" strokeWidth="0.8" />
          <text x={P.l - 4} y={Y(t) + 3} textAnchor="end" fontSize="9" fill="var(--ink-3)">
            {t >= 1000 ? `${Math.round(t / 100) / 10}k` : t}
          </text>
        </g>
      ))}
      {xs.map((x, i) => (
        // The last label sits on the right edge: end-anchor it so it is not cut off by the viewBox.
        <text key={x} x={X(x)} y={H - 8} textAnchor={i === xs.length - 1 ? 'end' : 'middle'} fontSize="9" fill="var(--ink-3)">
          {xFmt ? xFmt(x) : x}
        </text>
      ))}
      {yLabel && (
        <text x={4} y={2} fontSize="9" fill="var(--ink-3)" dominantBaseline="hanging">
          {yLabel}
        </text>
      )}
      {marker !== undefined && <MotionSvg as="line" x1={X(marker)} x2={X(marker)} y1={P.t} y2={H - P.b} stroke="var(--accent)" strokeDasharray="3 2" />}
      {series.map((s) => (
        <g key={s.name}>
          <MorphPolyline fill="none" stroke={s.color} strokeWidth="2" strokeDasharray={s.dash} pts={s.points.flatMap((p, i) => [X(xs[i]), Y(p)])} />
          {s.points.map((p, i) => (
            <MotionSvg as="circle" key={i} cx={X(xs[i])} cy={Y(p)} r="2.5" fill={s.color} />
          ))}
        </g>
      ))}
    </svg>
  )
}

export function ChartLegend({ items }: { items: { name: string; color: string; dash?: boolean }[] }) {
  return (
    <ul className="flex flex-wrap gap-3 text-xs text-ink-2">
      {items.map((i) => (
        <li key={i.name} className="flex items-center gap-1.5">
          <svg width="22" height="8" aria-hidden>
            <line x1="0" x2="22" y1="4" y2="4" stroke={i.color} strokeWidth="2" strokeDasharray={i.dash ? '4 3' : undefined} />
          </svg>
          {i.name}
        </li>
      ))}
    </ul>
  )
}

/** Guided checklist for the non-SQL labs. */
export interface GuideStep<S> {
  label: string
  note: string
  run: (s: S) => void
}
export function GuidePanel<S>({ steps, done, onRun, onReset }: { steps: GuideStep<S>[]; done: number; onRun: () => void; onReset: () => void }) {
  return (
    <Card title={`Guided experiment · ${Math.min(done, steps.length)}/${steps.length}`}>
      <ol className="space-y-1.5 text-sm">
        {steps.map((s, i) => (
          <li key={i} className={cx('flex gap-2 rounded px-1.5 py-1 transition-colors duration-300', i === done && 'bg-accent-soft', i < done ? 'text-ink-2' : 'text-ink-3')} aria-current={i === done ? 'step' : undefined}>
            <span aria-hidden className="w-4 shrink-0 font-mono text-xs leading-5">{i < done ? '✓' : i === done ? '▶' : i + 1}</span>
            <span>
              <span className={cx('font-medium', i <= done ? 'text-ink' : 'text-ink-3')}>{s.label}</span>
              {i < done && s.note && (
                <span className="motion-step-in block text-xs text-ink-2">
                  <Md text={s.note} />
                </span>
              )}
            </span>
          </li>
        ))}
      </ol>
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" onClick={onRun} disabled={done >= steps.length} className="inline-flex min-h-8 items-center rounded-md border border-accent bg-accent px-2.5 text-sm font-medium text-white hover:opacity-90 disabled:opacity-40 dark:text-bg">
          {done >= steps.length ? 'All steps done' : `Do step ${done + 1}`}
        </button>
        <button type="button" onClick={onReset} className="inline-flex min-h-8 items-center rounded-md border border-line px-2.5 text-sm text-ink-2 hover:bg-surface-2">
          Reset
        </button>
      </div>
    </Card>
  )
}
