/**
 * Presentation pieces for the distributed systems lab. Entity colors follow
 * docs/DESIGN.md (replicas/storage = db, clients/producers = req, services =
 * func, locks = lock, queues = chan); every state is also spelled out in text.
 */
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import type { Frame, LogEntry, NodeKind, NodeView, Op, Table } from './engine.ts'
import type { ChartDef } from './content.ts'
import { AnimatedNumber, DUR, Glide, PacketLayer, ease, tween, useReplayClass, type PacketLayerHandle } from '../../viz/motion.tsx'

export function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(' ')
}

export const KIND_COLOR: Record<NodeKind, string> = {
  replica: 'var(--e-db)',
  storage: 'var(--e-db)',
  client: 'var(--e-req)',
  producer: 'var(--e-req)',
  coordinator: 'var(--e-func)',
  service: 'var(--e-func)',
  server: 'var(--e-func)',
  consumer: 'var(--e-func)',
  lock: 'var(--e-lock)',
  queue: 'var(--e-chan)',
}

export function Panel({ title, children, className, right }: { title: ReactNode; children: ReactNode; className?: string; right?: ReactNode }) {
  return (
    <section className={cx('min-w-0 rounded-lg border border-line bg-surface', className)}>
      <div className="flex items-center justify-between gap-2 border-b border-line px-3 py-1.5">
        <h4 className="text-xs font-semibold uppercase tracking-wide text-ink-3">{title}</h4>
        {right}
      </div>
      <div className="p-3">{children}</div>
    </section>
  )
}

export function Btn({
  onClick,
  children,
  label,
  pressed,
  tone,
  disabled,
}: {
  onClick: () => void
  children: ReactNode
  label?: string
  pressed?: boolean
  tone?: 'danger' | 'ok'
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={label}
      aria-label={label}
      aria-pressed={pressed}
      disabled={disabled}
      className={cx(
        'inline-flex min-h-8 items-center gap-1 rounded-md border px-2 py-1 text-left text-xs disabled:opacity-40',
        pressed
          ? 'border-accent bg-accent-soft text-ink'
          : tone === 'danger'
            ? 'border-err/40 bg-surface text-err hover:bg-err/10'
            : tone === 'ok'
              ? 'border-ok/40 bg-surface text-ok hover:bg-ok/10'
              : 'border-line bg-surface text-ink-2 hover:bg-surface-2 hover:text-ink',
      )}
    >
      {children}
    </button>
  )
}

const TONE_TEXT = { ok: 'text-ok', warn: 'text-warn', err: 'text-err', info: 'text-ink-2' } as const
const TONE_ICON = { ok: '✓', warn: '!', err: '✗', info: 'i' } as const

export function Banner({ b }: { b: Frame['banner'] }) {
  const ref = useReplayClass<HTMLParagraphElement>(b ? b.tone + b.text : '')
  if (!b) return null
  return (
    <p
      ref={ref}
      className={cx(
        'flex items-start gap-2 rounded-md border px-3 py-2 text-sm',
        b.tone === 'err' ? 'border-err/40 bg-err/5' : b.tone === 'warn' ? 'border-warn/40 bg-warn/5' : b.tone === 'ok' ? 'border-ok/40 bg-ok/5' : 'border-line bg-surface-2/60',
      )}
      aria-live="polite"
    >
      <span aria-hidden className={cx('mt-px inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full border text-[10px] font-bold', TONE_TEXT[b.tone])}>
        {TONE_ICON[b.tone]}
      </span>
      <span className="text-ink">{b.text}</span>
    </p>
  )
}

// ---------------------------------------------------------------------------
// Network view (SVG)
// ---------------------------------------------------------------------------
function useNarrow(): boolean {
  const q = '(max-width: 640px)'
  const [narrow, setNarrow] = useState(() => typeof window !== 'undefined' && !!window.matchMedia?.(q).matches)
  useEffect(() => {
    const mq = window.matchMedia(q)
    const on = () => setNarrow(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  return narrow
}
const SIDE = ['A', 'B', 'C', 'D']

export function NetworkView({
  frame,
  links,
  reduced,
  tickMs,
  selected,
  onSelect,
}: {
  frame: Frame
  links: [string, string][]
  reduced: boolean
  tickMs: number
  selected: string | null
  onSelect: (id: string) => void
}) {
  // Narrow screens get a smaller logical canvas so text stays readable.
  const narrow = useNarrow()
  const W = narrow ? 470 : 860
  const oneRow = new Set(frame.nodes.map((n) => n.y)).size === 1
  const H = oneRow ? 250 : narrow ? 500 : 520
  const px = (x: number) => 52 + (x / 100) * (W - 104)
  const py = (y: number) => (oneRow ? H / 2 - 10 : 70 + (y / 100) * (H - 150))
  const pos = new Map(frame.nodes.map((n) => [n.id, { x: px(n.x), y: py(n.y), n }]))
  const at = (from: string, to: string, p: number) => {
    const a = pos.get(from)
    const b = pos.get(to)
    if (!a || !b) return { x: 0, y: 0 }
    // offset parallel lanes so request and reply do not overlap
    const dx = b.x - a.x
    const dy = b.y - a.y
    const len = Math.hypot(dx, dy) || 1
    const off = from < to ? 7 : -7
    // travel between the circle edges, not the centres
    const r = Math.min(46, len / 2 - 4)
    const ux = dx / len
    const uy = dy / len
    const d = r + (len - 2 * r) * p
    return { x: a.x + ux * d + -uy * off, y: a.y + uy * d + ux * off }
  }
  const labelled = new Map(frame.edges.map((e) => [`${e.from}>${e.to}`, e.label]))
  // Messages glide between ticks with a linear CSS transform transition as long as one tick,
  // so a running simulation reads as continuous motion (compositor-driven, no per-frame render).
  const transition = reduced ? undefined : `transform ${Math.max(60, tickMs)}ms linear`
  const msgs = frame.msgs.slice(-40)

  // When time moves forward by one tick: a delivered message ends in a small ring at its
  // receiver, a lost one bursts red where it was dropped. (PacketLayer does nothing under
  // reduced motion, off-screen or in a hidden tab.)
  const fx = useRef<PacketLayerHandle>(null)
  const prev = useRef<{ t: number; msgs: Frame['msgs'] } | null>(null)
  const atRef = useRef(at)
  atRef.current = at
  useEffect(() => {
    const before = prev.current
    prev.current = { t: frame.t, msgs: frame.msgs }
    const layer = fx.current
    if (!before || !layer || frame.t !== before.t + 1) return
    const live = new Set(frame.msgs.map((m) => m.id))
    for (const m of before.msgs.slice(-40)) {
      if (live.has(m.id) || m.doomed) continue
      const p = atRef.current(m.from, m.to, 1)
      layer.burst(p.x, p.y, 'var(--e-req)')
    }
    for (const d of frame.drops.slice(-10)) {
      const p = atRef.current(d.from, d.to, d.p === 1 ? 0.92 : 0.5)
      layer.burst(p.x, p.y, 'var(--err)')
    }
  }, [frame])
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full select-none" role="group" aria-label={`Network at tick ${frame.t}: ${frame.nodes.length} nodes, ${frame.msgs.length} messages in flight`}>
      <defs>
        <pattern id="dist-hatch" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <line x1="0" y1="0" x2="0" y2="8" stroke="var(--ink-3)" strokeWidth="2" opacity="0.45" />
        </pattern>
        <marker id="dist-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M0,0 L10,5 L0,10 z" fill="var(--ink-3)" />
        </marker>
      </defs>
      {/* links */}
      {links.map(([a, b]) => {
        const A = pos.get(a)
        const B = pos.get(b)
        if (!A || !B) return null
        const cut = frame.partitioned && A.n.group !== B.n.group
        const mx = (A.x + B.x) / 2
        const my = (A.y + B.y) / 2
        const labA = labelled.get(`${a}>${b}`)
        const labB = labelled.get(`${b}>${a}`)
        const dirOnly = frame.edges.length > 0
        return (
          <g key={a + '|' + b}>
            <line
              x1={A.x}
              y1={A.y}
              x2={B.x}
              y2={B.y}
              stroke={cut ? 'var(--err)' : 'var(--line)'}
              strokeWidth={cut ? 2 : 2.5}
              strokeDasharray={cut ? '6 6' : undefined}
              markerEnd={dirOnly ? 'url(#dist-arrow)' : undefined}
              className="motion-paint"
            />
            {cut && (
              <g transform={`translate(${mx},${my})`}>
                <g className="motion-pop">
                <rect x={-22} y={-11} width={44} height={22} rx={4} fill="var(--surface)" stroke="var(--err)" />
                <text textAnchor="middle" dy="5" fontSize="13" fill="var(--err)" fontWeight={700}>
                  ✕ cut
                </text>
                </g>
              </g>
            )}
            {!cut &&
              [labA, labB].map(
                (l, i) =>
                  l && (
                    <text key={i} x={mx} y={oneRow ? (i ? my + 96 : my - 58) : i ? my + 30 : my - 12} textAnchor="middle" fontSize="18" fill="var(--ink-2)" className="font-mono">
                      {i ? '← ' : ''}
                      {l}
                      {i ? '' : ' →'}
                    </text>
                  ),
              )}
          </g>
        )
      })}
      {/* nodes */}
      {frame.nodes.map((n) => {
        const p = pos.get(n.id)!
        const color = KIND_COLOR[n.kind]
        const sel = selected === n.id
        const state = !n.up ? 'DOWN' : n.paused ? 'PAUSED' : ''
        return (
          <Glide
            key={n.id}
            x={p.x}
            y={p.y}
            enterFrom={0.6}
            role="button"
            tabIndex={0}
            aria-label={`${n.name}: ${n.role ?? n.kind}${n.badge ? ', ' + n.badge : ''}${state ? ', ' + state : ''}. Select to show controls.`}
            aria-pressed={sel}
            onClick={() => onSelect(n.id)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                onSelect(n.id)
              }
            }}
            className="cursor-pointer outline-none [&:focus-visible>circle:first-child]:stroke-[var(--accent)]"
          >
            <circle r={48} fill="transparent" stroke={sel ? 'var(--accent)' : 'transparent'} strokeWidth={3} strokeDasharray="5 4" className="motion-paint" />
            <circle r={40} fill={!n.up ? 'url(#dist-hatch)' : 'var(--surface)'} stroke={color} strokeWidth={n.tone ? 5 : 3.5} strokeDasharray={!n.up ? '8 5' : n.paused ? '2 5' : undefined} className="motion-paint" />
            {n.tone && <circle r={34} fill="none" stroke={n.tone === 'err' ? 'var(--err)' : n.tone === 'warn' ? 'var(--warn)' : 'var(--ok)'} strokeWidth={2} className="motion-paint" />}
            <StatePulse sig={`${n.up}|${n.paused}|${n.role ?? ''}`} color={!n.up ? 'var(--err)' : n.paused ? 'var(--warn)' : n.role === 'Leader' ? 'var(--ok)' : color} />
            <text textAnchor="middle" dy={n.badge ? -3 : 6} fontSize={n.name.length <= 3 ? 22 : n.name.length <= 6 ? 16 : n.name.length <= 8 ? 14 : 11.5} fontWeight={700} fill="var(--ink)">
              {n.name.length > 12 ? n.name.slice(0, 11) + '…' : n.name}
            </text>
            {n.badge && (
              <text textAnchor="middle" dy={17} fontSize={n.badge.length > 9 ? 10.5 : 12} fill="var(--ink-2)" className="font-mono">
                {n.badge.length > 12 ? n.badge.slice(0, 11) + '…' : n.badge}
              </text>
            )}
          </Glide>
        )
      })}
      {/* messages */}
      {msgs.map((m) => {
        const p = at(m.from, m.to, Math.min(1, Math.max(0, m.p)))
        return (
          <g key={m.id} style={{ transform: `translate(${p.x}px, ${p.y}px)`, transition }}>
            <g className="motion-pop">
            <rect x={-9} y={-6} width={18} height={12} rx={2} fill={m.doomed ? 'var(--surface)' : 'var(--e-req)'} stroke="var(--e-req)" strokeWidth={1.5} strokeDasharray={m.doomed ? '3 2' : undefined} />
            <path d="M-9,-6 L0,1 L9,-6" fill="none" stroke={m.doomed ? 'var(--e-req)' : 'var(--surface)'} strokeWidth={1.2} />
            {(msgs.length <= 6 || (m.p > 0.2 && m.p < 0.8)) && (
              <text x={12} y={4} fontSize="15" fill="var(--ink)" className="font-mono" paintOrder="stroke" stroke="var(--surface)" strokeWidth={4}>
                {m.label}
              </text>
            )}
            </g>
          </g>
        )
      })}
      {/* node labels above messages */}
      {frame.nodes.map((n) => {
        const p = pos.get(n.id)!
        const state = !n.up ? '✕ DOWN' : n.paused ? '⏸ PAUSED' : ''
        return (
          <Glide key={'lab' + n.id} x={p.x} y={p.y} pointerEvents="none" aria-hidden>
            <text
              textAnchor="middle"
              y={64}
              fontSize="16"
              fontWeight={600}
              paintOrder="stroke"
              stroke="var(--surface)"
              strokeWidth={5}
              fill={state ? 'var(--err)' : n.role === 'Leader' ? 'var(--ok)' : n.role === 'Candidate' ? 'var(--warn)' : 'var(--ink-2)'}
              className="motion-paint"
            >
              {state || (n.role ?? '')}
            </text>
            {frame.partitioned && !n.fixed && (
              <text textAnchor="middle" y={-54} fontSize="13" fontWeight={700} fill="var(--ink-3)" paintOrder="stroke" stroke="var(--surface)" strokeWidth={4} className="motion-pop">
                side {SIDE[n.group] ?? n.group}
              </text>
            )}
          </Glide>
        )
      })}
      {frame.drops.slice(-10).map((d, i) => {
        const p = at(d.from, d.to, d.p === 1 ? 0.92 : 0.5)
        return (
          <g key={`drop${frame.t}-${i}`} transform={`translate(${p.x},${p.y})`}>
            <g className="motion-pop">
            <text textAnchor="middle" dy="6" fontSize="20" fontWeight={700} fill="var(--err)">
              ✕
            </text>
            <text x={12} y={-8} fontSize="13" fill="var(--err)" paintOrder="stroke" stroke="var(--surface)" strokeWidth={4}>
              {d.type} {d.why}
            </text>
            </g>
          </g>
        )
      })}
      <PacketLayer ref={fx} routes={NO_ROUTES} />
    </svg>
  )
}

const NO_ROUTES: never[] = []

/**
 * A ring that expands and fades once from a node when its state changes (crash, pause,
 * restart, new role), so the change is noticed. Nothing on first render; instant
 * (invisible) under reduced motion — the state is always also written as text.
 */
function StatePulse({ sig, color }: { sig: string; color: string }) {
  const ref = useRef<SVGCircleElement>(null)
  const first = useRef(true)
  useLayoutEffect(() => {
    if (first.current) { first.current = false; return }
    const el = ref.current
    if (!el) return
    return tween(0, 1, (_v, k) => {
      const e = ease.outCubic(k)
      el.setAttribute('r', String(40 + 22 * e))
      el.setAttribute('opacity', String(k >= 1 ? 0 : 0.8 * (1 - k)))
    }, { duration: DUR.slow, easing: ease.linear })
  }, [sig])
  return <circle ref={ref} r={40} fill="none" stroke={color} strokeWidth={3} opacity={0} pointerEvents="none" aria-hidden />
}

// ---------------------------------------------------------------------------
// Node detail cards (HTML; readable on small screens)
// ---------------------------------------------------------------------------
export function NodeCard({ n, selected, children }: { n: NodeView; selected: boolean; children?: ReactNode }) {
  return (
    <div
      className={cx(
        'min-w-0 rounded-md border-l-4 border bg-surface px-2 py-1.5 text-xs transition-[border-color,box-shadow] duration-300',
        selected ? 'border-accent ring-2 ring-accent/40' : 'border-line',
      )}
      style={{ borderLeftColor: KIND_COLOR[n.kind] }}
    >
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="font-semibold text-ink">{n.name}</span>
        {n.role && (
          <span className={cx('rounded border px-1 text-[10px] font-semibold uppercase tracking-wide', n.role === 'Leader' ? 'border-ok/50 text-ok' : n.role === 'Candidate' ? 'border-warn/50 text-warn' : 'border-line text-ink-2')}>
            {n.role}
          </span>
        )}
        {n.badge && <span className="font-mono text-ink-2">{n.badge}</span>}
        {!n.up && <span className="rounded bg-err/10 px-1 font-semibold text-err">✕ down</span>}
        {n.paused && <span className="rounded bg-warn/10 px-1 font-semibold text-warn">⏸ paused</span>}
        {n.skew !== 0 && <span className="font-mono text-warn">clock {n.skew > 0 ? '+' : ''}{n.skew}</span>}
      </div>
      {n.lines.length > 0 && (
        <ul className={cx('mt-0.5 font-mono text-[11px] leading-4', n.tone === 'err' ? 'text-err' : n.tone === 'warn' ? 'text-warn' : 'text-ink-2')}>
          {n.lines.map((l, i) => (
            <li key={i} className="truncate">
              {l}
            </li>
          ))}
        </ul>
      )}
      {children}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Line chart over ticks
// ---------------------------------------------------------------------------
const DASH = [undefined, '7 4', '2 4', '10 3 2 3']
/** Format intermediate values with the precision of the target (integers stay integers). */
export const fmtLike = (target: number) => (Number.isInteger(target) ? (v: number) => String(Math.round(v)) : (v: number) => String(Math.round(v * 10) / 10))
const SERIES_COLOR = ['var(--accent)', 'var(--e-req)', 'var(--e-db)', 'var(--e-func)']

export function Chart({ def, frames, index }: { def: ChartDef; frames: Frame[]; index: number }) {
  const series = def.series.filter((s) => frames[0] && s.key in frames[Math.min(index, frames.length - 1)].metrics)
  if (!series.length) return null
  const span = 300
  const start = Math.max(0, index - span)
  const view = frames.slice(start, index + 1)
  let max = 1
  for (const f of view) for (const s of series) max = Math.max(max, f.metrics[s.key] ?? 0)
  const w = 320
  const h = 90
  const x = (i: number) => ((i - start) / Math.max(1, Math.min(span, Math.max(index, 60)))) * w
  const y = (v: number) => h - (v / max) * (h - 6) - 2
  const now = frames[index]
  return (
    <figure className="min-w-0">
      <figcaption className="mb-1 text-[11px] font-medium text-ink-2">{def.title}</figcaption>
      <svg viewBox={`0 0 ${w} ${h + 14}`} className="h-auto w-full" role="img" aria-label={`${def.title}: ${series.map((s) => `${s.label} ${now.metrics[s.key] ?? 0}`).join(', ')} at tick ${now.t}`}>
        <line x1={0} y1={h} x2={w} y2={h} stroke="var(--line)" />
        <text x={0} y={h + 12} fontSize="9" fill="var(--ink-3)">
          t={start}
        </text>
        <text x={w} y={h + 12} fontSize="9" textAnchor="end" fill="var(--ink-3)">
          max {Math.round(max * 10) / 10}
        </text>
        {series.map((s, si) => (
          <polyline
            key={s.key}
            fill="none"
            stroke={SERIES_COLOR[si % SERIES_COLOR.length]}
            strokeWidth={1.8}
            strokeDasharray={DASH[si % DASH.length]}
            points={view.map((f, i) => `${x(start + i).toFixed(1)},${y(f.metrics[s.key] ?? 0).toFixed(1)}`).join(' ')}
          />
        ))}
      </svg>
      <ul className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-ink-2">
        {series.map((s, si) => (
          <li key={s.key} className="flex items-center gap-1">
            <svg width="22" height="8" aria-hidden>
              <line x1="0" y1="4" x2="22" y2="4" stroke={SERIES_COLOR[si % SERIES_COLOR.length]} strokeWidth="2" strokeDasharray={DASH[si % DASH.length]} />
            </svg>
            {s.label} <AnimatedNumber className="font-mono text-ink" value={now.metrics[s.key] ?? 0} duration={DUR.fast} format={fmtLike(now.metrics[s.key] ?? 0)} />
          </li>
        ))}
      </ul>
    </figure>
  )
}

// ---------------------------------------------------------------------------
// Tables, ops, log
// ---------------------------------------------------------------------------
export function DataTable({ t }: { t: Table }) {
  return (
    <div className="min-w-0">
      <p className="mb-1 text-[11px] font-medium text-ink-2">{t.title}</p>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse font-mono text-[11px]">
          <thead>
            <tr>
              {t.head.map((h, i) => (
                <th key={i} scope="col" className="border-b border-line px-1.5 py-1 text-left font-semibold text-ink-3">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {t.rows.length === 0 && (
              <tr>
                <td colSpan={t.head.length} className="px-1.5 py-1 text-ink-3">
                  (nothing yet)
                </td>
              </tr>
            )}
            {t.rows.map((r, i) => (
              <tr key={i} className={cx(t.tones?.[i] === 'err' && 'bg-err/10 text-err', t.tones?.[i] === 'warn' && 'bg-warn/10', t.tones?.[i] === 'ok' && 'text-ok')}>
                {r.map((c, j) => (
                  <td key={j} className="whitespace-nowrap border-b border-line/60 px-1.5 py-0.5">
                    {c}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

const STATUS: Record<string, { t: string; cls: string }> = {
  pending: { t: '… pending', cls: 'text-ink-3' },
  ok: { t: '✓ ok', cls: 'text-ok' },
  fail: { t: '✗ failed', cls: 'text-err' },
  stale: { t: '⚠ stale', cls: 'text-err font-semibold' },
}

export function OpsTable({ ops, frame, names }: { ops: Op[]; frame: Frame; names: Map<string, string> }) {
  const visible = ops.slice(0, frame.opsLen).slice(-8).reverse()
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-[11px]">
        <thead>
          <tr className="text-left text-ink-3">
            <th scope="col" className="border-b border-line px-1.5 py-1 font-semibold">t</th>
            <th scope="col" className="border-b border-line px-1.5 py-1 font-semibold">client</th>
            <th scope="col" className="border-b border-line px-1.5 py-1 font-semibold">operation</th>
            <th scope="col" className="border-b border-line px-1.5 py-1 font-semibold">status</th>
            <th scope="col" className="border-b border-line px-1.5 py-1 font-semibold">result</th>
          </tr>
        </thead>
        <tbody className="font-mono">
          {visible.length === 0 && (
            <tr>
              <td colSpan={5} className="px-1.5 py-1 text-ink-3">
                (no client operations yet)
              </td>
            </tr>
          )}
          {visible.map((o) => {
            const done = o.end !== undefined && o.end <= frame.t
            const st = done ? o.status : 'pending'
            const notes = (o.notes ?? []).filter((n) => n.t <= frame.t)
            const s = STATUS[notes.length ? 'stale' : st]
            return (
              <tr key={o.id} className={cx((st === 'stale' || notes.length > 0) && 'bg-err/10')}>
                <td className="whitespace-nowrap border-b border-line/60 px-1.5 py-0.5 text-ink-3">{o.start}</td>
                <td className="whitespace-nowrap border-b border-line/60 px-1.5 py-0.5">{names.get(o.client) ?? o.client}</td>
                <td className="whitespace-nowrap border-b border-line/60 px-1.5 py-0.5">{o.label}</td>
                <td className={cx('whitespace-nowrap border-b border-line/60 px-1.5 py-0.5', s.cls)}>{notes.length ? '⚠ lost' : s.t}</td>
                <td className="border-b border-line/60 px-1.5 py-0.5 text-ink-2">
                  {done ? o.result : ''}
                  {done && o.end !== undefined ? <span className="text-ink-3"> ({o.end - o.start}t)</span> : null}
                  {notes.map((n, i) => (
                    <span key={i} className="block text-err">
                      t={n.t}: {n.text}
                    </span>
                  ))}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

const LEVEL: Record<LogEntry['level'], { i: string; cls: string }> = {
  info: { i: '·', cls: 'text-ink-3' },
  ok: { i: '✓', cls: 'text-ok' },
  warn: { i: '!', cls: 'text-warn' },
  err: { i: '✗', cls: 'text-err' },
  net: { i: '~', cls: 'text-ink-3' },
  fault: { i: '⚡', cls: 'text-e-lock' },
}

export function EventLog({ log, frame }: { log: LogEntry[]; frame: Frame }) {
  const ref = useRef<HTMLOListElement>(null)
  const items = log.slice(Math.max(0, frame.logLen - 120), frame.logLen)
  useEffect(() => {
    const el = ref.current
    if (el) el.scrollTop = el.scrollHeight
  }, [frame.logLen])
  return (
    <ol ref={ref} className="max-h-64 space-y-0.5 overflow-auto font-mono text-[11px] leading-4" aria-label="Event log">
      {items.length === 0 && <li className="text-ink-3">(no events yet)</li>}
      {items.map((e, i) => (
        <li key={frame.logLen - items.length + i} className={cx('flex gap-1.5 rounded px-1 transition-colors duration-300', e.t === frame.t ? 'motion-step-in bg-accent-soft text-ink' : e.level === 'err' ? 'text-err' : 'text-ink-2')}>
          <span className="w-9 shrink-0 text-right text-ink-3">{e.t}</span>
          <span aria-hidden className={cx('w-3 shrink-0 text-center', LEVEL[e.level].cls)}>
            {LEVEL[e.level].i}
          </span>
          <span className="sr-only">{e.level === 'info' ? '' : e.level + ':'}</span>
          <span>{e.text}</span>
        </li>
      ))}
    </ol>
  )
}

export function Prose({ text }: { text: string }) {
  // *emphasis* and `code`
  const parts = text.split(/(`[^`]+`|\*[^*]+\*)/g)
  return (
    <>
      {parts.map((p, i) =>
        p.startsWith('`') ? (
          <code key={i} className="rounded bg-surface-2 px-1 font-mono text-[0.85em] text-ink">
            {p.slice(1, -1)}
          </code>
        ) : p.startsWith('*') && p.endsWith('*') && p.length > 2 ? (
          <em key={i}>{p.slice(1, -1)}</em>
        ) : (
          <span key={i}>{p}</span>
        ),
      )}
    </>
  )
}
