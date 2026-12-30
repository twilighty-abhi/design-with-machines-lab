/**
 * UI pieces for the concurrency playground. Entity colors come from the shared
 * tokens (goroutine = e-gor lane with circle head, channel = e-chan pipe with
 * slots, mutex = e-lock padlock, values = e-var). Every state also has a text
 * label and a pattern so nothing relies on color alone.
 */
import { useEffect, useRef, type ReactNode } from 'react'
import { useFlip } from './flip.ts'
import type { ChanView, GStatus, Snapshot, Val } from './sim.ts'
import { fmtVal } from './sim.ts'

export function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(' ')
}

/** Keyframes for the (motion-optional) value hand-off highlight. */
export const KEYFRAMES = `@keyframes vizc-in{from{transform:translateX(-10px);opacity:.2}to{transform:none;opacity:1}}`

/** Render `code` spans inside plain text. */
export function Prose({ text }: { text: string }) {
  const parts = text.split('`')
  return (
    <>
      {parts.map((p, i) =>
        i % 2 ? (
          <code key={i} className="rounded bg-surface-2 px-1 font-mono text-[0.85em] text-ink">
            {p}
          </code>
        ) : (
          <span key={i}>{p}</span>
        ),
      )}
    </>
  )
}

export function Panel({ title, children, className }: { title: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cx('min-w-0 rounded-lg border border-line bg-surface', className)}>
      <h4 className="border-b border-line px-3 py-1.5 text-xs font-semibold uppercase tracking-wide text-ink-3">{title}</h4>
      <div className="p-3">{children}</div>
    </section>
  )
}

/**
 * Goroutine chip: circle head + id. `flip` = a stable key so the chip glides when it moves
 * (see flip.ts); `flipFrom="start"` makes a new chip slide in from the left.
 */
export function GChip({ id, suffix, title, strong, flip, flipFrom }: { id: number; suffix?: ReactNode; title?: string; strong?: boolean; flip?: string; flipFrom?: 'start' }) {
  return (
    <span
      title={title}
      data-flip={flip}
      data-flip-from={flipFrom}
      className={cx(
        'inline-flex items-center gap-1 rounded-full border px-1.5 py-px font-mono text-[11px] transition-colors duration-300',
        strong ? 'border-e-gor bg-e-gor/15 text-ink' : 'border-e-gor/50 text-ink-2',
      )}
    >
      <span aria-hidden className="inline-block h-2 w-2 rounded-full bg-e-gor" />
      G{id}
      {suffix}
    </span>
  )
}

/** A value: rounded rectangle in the var color. */
export function ValChip({ v, animate, title, flip, flipFrom }: { v: Val; animate?: boolean; title?: string; flip?: string; flipFrom?: 'start' }) {
  return (
    <span
      title={title}
      data-flip={flip}
      data-flip-from={flipFrom}
      style={animate ? { animation: 'vizc-in 380ms ease-out' } : undefined}
      className="inline-flex min-w-7 items-center justify-center rounded-md border border-e-var/60 bg-e-var/10 px-1.5 py-0.5 font-mono text-xs text-ink"
    >
      {fmtVal(v)}
    </span>
  )
}

// ---------------------------------------------------------------------------
// Source code with goroutine markers

export function CodePane({
  source,
  snap,
  prev,
}: {
  source: string
  snap: Snapshot
  prev?: Snapshot
}) {
  const lines = source.replace(/\n$/, '').split('\n')
  const at = new Map<number, { id: number; status: GStatus }[]>()
  for (const g of snap.gs) {
    if (g.line === undefined || g.status === 'done' || g.status === 'killed') continue
    const arr = at.get(g.line) ?? []
    arr.push({ id: g.id, status: g.status })
    at.set(g.line, arr)
  }
  const executed = snap.ran !== null ? prev?.gs.find((g) => g.id === snap.ran)?.line : undefined
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = box.current
    const row = el?.querySelector<HTMLElement>(`[data-line="${executed}"]`)
    if (!el || !row) return
    const top = row.offsetTop
    if (top < el.scrollTop + 8 || top + row.offsetHeight > el.scrollTop + el.clientHeight - 8)
      el.scrollTop = Math.max(0, top - el.clientHeight / 3)
  }, [executed, snap])
  // Goroutine markers glide from line to line.
  useFlip(box, snap)
  return (
    <div ref={box} className="relative max-h-[36rem] overflow-auto rounded-lg border border-line bg-surface-2/40 py-2 font-mono text-[12px] leading-5" style={{ fontVariantLigatures: 'none' }} tabIndex={0} aria-label="Go source">
      <table className="w-full border-collapse">
        <tbody>
          {lines.map((l, i) => {
            const n = i + 1
            const gs = at.get(n)
            return (
              <tr key={n} data-line={n} className={cx(n === executed && 'bg-accent-soft')}>
                <td className="w-8 select-none pr-2 text-right align-top text-ink-3">{n}</td>
                <td className="w-1 align-top">
                  {n === executed && (
                    <span className="sr-only">
                      just executed by G{snap.ran}
                    </span>
                  )}
                  <span aria-hidden className={cx('block w-1 self-stretch', n === executed ? 'bg-accent' : '')}>&nbsp;</span>
                </td>
                <td className="whitespace-pre pl-2 pr-3 align-top text-ink">{l.replace(/\t/g, '    ') || ' '}</td>
                <td className={cx('sticky right-0 whitespace-nowrap pr-2 text-right align-top', gs && (n === executed ? 'bg-accent-soft' : 'bg-surface-2'))}>
                  {gs?.map((g) => (
                    <span key={g.id} className="ml-1">
                      <GChip
                        id={g.id}
                        flip={`g${g.id}`}
                        strong={g.id === snap.ran}
                        suffix={<span aria-hidden>{g.status === 'blocked' ? '⏸' : g.status === 'sleeping' ? '☾' : '▸'}</span>}
                        title={`G${g.id} ${g.status} at line ${n}`}
                      />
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

// ---------------------------------------------------------------------------
// Goroutine lanes + timeline

export type Cell = 'running' | 'runnable' | 'blocked' | 'sleeping' | 'done' | 'killed' | 'panicked' | 'none'

const hatch = 'repeating-linear-gradient(135deg, var(--err) 0 2px, transparent 2px 5px)'
const dots = 'radial-gradient(var(--ink-3) 1.2px, transparent 1.4px) 0 0 / 5px 5px'

export function cellStyle(c: Cell): { className: string; style?: React.CSSProperties; glyph?: string } {
  switch (c) {
    case 'running':
      return { className: 'bg-e-gor border-e-gor' }
    case 'runnable':
      return { className: 'border-e-gor/70 bg-transparent' }
    case 'blocked':
      return { className: 'border-err/60', style: { background: hatch } }
    case 'sleeping':
      return { className: 'border-ink-3/50', style: { background: dots } }
    case 'killed':
      return { className: 'border-err/60 text-err', glyph: '✕' }
    case 'panicked':
      return { className: 'border-err bg-err/30 text-err', glyph: '!' }
    case 'done':
      return { className: 'border-transparent' }
    default:
      return { className: 'border-transparent' }
  }
}

export const CELL_LEGEND: { c: Cell; label: string }[] = [
  { c: 'running', label: 'running (executed this tick)' },
  { c: 'runnable', label: 'runnable (ready, not picked)' },
  { c: 'blocked', label: 'blocked' },
  { c: 'sleeping', label: 'sleeping / timer' },
  { c: 'killed', label: 'killed when main returned' },
]

export function CellSwatch({ c }: { c: Cell }) {
  const st = cellStyle(c)
  return (
    <span
      aria-hidden
      style={st.style}
      className={cx('inline-flex h-3.5 w-3.5 items-center justify-center rounded-[3px] border text-[9px] leading-none', st.className)}
    >
      {st.glyph}
    </span>
  )
}

export function statusText(status: GStatus, ran: boolean, reason?: string): string {
  if (ran && (status === 'runnable' || status === 'blocked' || status === 'sleeping')) {
    if (status === 'blocked') return `ran, now blocked: ${reason}`
    if (status === 'sleeping') return 'ran, now sleeping'
    return 'running'
  }
  switch (status) {
    case 'runnable':
      return 'runnable'
    case 'blocked':
      return `blocked: ${reason}`
    case 'sleeping':
      return 'sleeping'
    case 'done':
      return 'finished'
    case 'killed':
      return 'killed (main returned)'
    case 'panicked':
      return 'panicked'
  }
}

export function Lanes({ snaps, index }: { snaps: Snapshot[]; index: number }) {
  const cur = snaps[index]
  const before = index > 0 ? snaps[index - 1] : undefined
  const scroller = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = scroller.current
    if (el) el.scrollLeft = el.scrollWidth
  }, [index])
  const shown = snaps.slice(0, index + 1)
  const cellFor = (s: Snapshot, id: number): Cell => {
    const g = s.gs.find((x) => x.id === id)
    if (!g) return 'none'
    if (s.ran === id) return 'running'
    return g.status
  }
  return (
    <div ref={scroller} className="overflow-x-auto rounded-lg border border-line" tabIndex={0} aria-label="Goroutine timelines (scrolls horizontally)">
      <table className="border-separate border-spacing-0 text-xs">
        <thead>
          <tr>
            <th className="sticky left-0 z-10 min-w-[9.5rem] bg-surface px-2 py-1 text-left font-medium text-ink-3 sm:min-w-[15rem]">
              goroutine · state now
            </th>
            {shown.map((s) => (
              <th key={s.t} className="w-[14px] min-w-[14px] px-0 py-1 text-center font-mono text-[9px] font-normal text-ink-3">
                {s.t % 5 === 0 ? s.t : ''}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {cur.gs.map((g) => {
            const ran = cur.ran === g.id
            const was = before?.gs.find((x) => x.id === g.id)?.status
            const justBlocked = g.status === 'blocked' && was !== undefined && was !== 'blocked'
            return (
              <tr key={g.id}>
                <th
                  scope="row"
                  className="sticky left-0 z-10 max-w-[9.5rem] border-t border-line bg-surface px-2 py-1 text-left font-normal sm:max-w-[15rem]"
                >
                  <div className="flex items-center gap-1.5">
                    <span
                      aria-hidden
                      key={justBlocked ? `b${index}` : 'dot'}
                      className={cx('inline-block h-3 w-3 shrink-0 rounded-full border-2 border-e-gor transition-colors duration-300', ran && 'bg-e-gor', justBlocked && 'motion-pulse')}
                    />
                    <span className="truncate font-mono text-ink" title={g.name}>
                      G{g.id} <span className="text-ink-3">{g.name}</span>
                    </span>
                  </div>
                  <div
                    className={cx(
                      'truncate pl-[18px] text-[11px] transition-colors duration-300',
                      g.status === 'blocked' || g.status === 'killed' || g.status === 'panicked' ? 'text-err' : ran ? 'text-ok' : 'text-ink-3',
                    )}
                    title={g.detail ?? undefined}
                  >
                    {statusText(g.status, ran, g.reason)}
                  </div>
                </th>
                {shown.map((s) => {
                  const c = cellFor(s, g.id)
                  const st = cellStyle(c)
                  return (
                    <td key={s.t} className="border-t border-line px-[1px] py-1 align-middle">
                      <span
                        title={`t=${s.t} G${g.id}: ${c}`}
                        style={st.style}
                        className={cx(
                          'flex h-5 w-3 items-center justify-center rounded-[3px] border text-[9px] leading-none',
                          st.className,
                          s === cur && c !== 'none' && c !== 'done' && 'ring-1 ring-accent',
                          s === cur && index > 0 && 'motion-pop',
                        )}
                      >
                        {st.glyph}
                      </span>
                    </td>
                  )
                })}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Channel pipe

/**
 * Channel as a pipe with buffer slots. Values glide: a send slides in from the sender side,
 * buffered values shift towards the receiver when one is taken, and the value received
 * this tick glides out of slot 0. `deq` = values taken from this channel's buffer so far
 * (gives each buffered value a stable identity across steps; optional).
 */
export function ChannelPipe({ c, snap, reduced, deq }: { c: ChanView; snap: Snapshot; reduced: boolean; deq?: number }) {
  const tr = snap.transfer?.ch === c.name ? snap.transfer : undefined
  const slots = Array.from({ length: c.cap }, (_, i) => c.buf[i])
  const root = useRef<HTMLDivElement>(null)
  const tracked = deq !== undefined
  useFlip(root, snap)
  const slotKey = (i: number) => (tracked ? `${c.name}:v${deq! + i}` : undefined)
  // The value received from the buffer this tick was slot 0 a step ago: same key → it glides out.
  const trKey = !tr ? undefined : tr.from === -1 && tracked ? `${c.name}:v${deq! - 1}` : `${c.name}:t${snap.t}`
  const isNewTail = (i: number) => tr?.to === 'buffer' && i === c.buf.length - 1
  return (
    <div ref={root} className="space-y-1">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="font-mono font-semibold text-e-chan">chan {c.name}</span>
        <span className="text-ink-3">{c.cap === 0 ? 'unbuffered' : `len ${c.buf.length} / cap ${c.cap}`}</span>
        {c.closed && <span className="rounded border border-err/50 px-1 text-[10px] font-semibold uppercase text-err">closed</span>}
        {c.cap > 0 && c.buf.length === c.cap && !c.closed && <span className="text-[11px] text-warn">full</span>}
      </div>
      <div className="flex items-center gap-1.5">
        <div className="flex min-w-[3.5rem] flex-wrap justify-end gap-1" aria-label="senders waiting">
          {c.sendq.map((x) => (
            <GChip key={x.g} id={x.g} flip={`${c.name}:s${x.g}`} suffix={<span className="text-ink-3">⇢{x.val !== undefined ? fmtVal(x.val as Val) : ''}</span>} title={`G${x.g} blocked sending`} />
          ))}
        </div>
        <div
          className={cx(
            'flex min-h-9 flex-1 items-center gap-1 rounded-full border-2 px-2 py-1 transition-colors duration-300',
            c.closed ? 'border-dashed border-e-chan/60' : 'border-e-chan',
          )}
          role="img"
          aria-label={`channel ${c.name}: ${c.cap === 0 ? 'no buffer' : `buffer ${c.buf.map(fmtVal).join(', ') || 'empty'}`}${c.closed ? ', closed' : ''}`}
        >
          {c.cap === 0 ? (
            <span className="text-[11px] text-ink-3">no slots: hand-off only</span>
          ) : (
            slots.map((v, i) => (
              <span
                key={i}
                className={cx(
                  'flex h-7 min-w-8 items-center justify-center rounded border border-dashed transition-colors duration-300',
                  v !== undefined ? 'border-e-chan/70 bg-e-chan/5' : 'border-e-chan/50',
                )}
              >
                {v !== undefined ? (
                  <ValChip
                    v={v}
                    flip={slotKey(i)}
                    flipFrom="start"
                    animate={!tracked && !reduced && isNewTail(i)}
                  />
                ) : null}
              </span>
            ))
          )}
          {tr && (
            <span className="ml-auto inline-flex items-center gap-1 text-[11px] text-ink-2">
              <ValChip v={tr.val} flip={trKey} flipFrom="start" animate={!tracked && !reduced} title="value moved this tick" />
              <span>
                {tr.to === 'buffer' ? `G${tr.from} → buffer` : tr.from === -1 ? `buffer → G${tr.to}` : `G${tr.from} → G${tr.to}`}
              </span>
            </span>
          )}
        </div>
        <div className="flex min-w-[3.5rem] flex-wrap gap-1" aria-label="receivers waiting">
          {c.recvq.map((id) => (
            <GChip key={id} id={id} flip={`${c.name}:r${id}`} suffix={<span className="text-ink-3">⇠</span>} title={`G${id} blocked receiving`} />
          ))}
        </div>
      </div>
    </div>
  )
}

export function Padlock({ locked }: { locked: boolean }) {
  return (
    <svg viewBox="0 0 20 22" className="h-6 w-6 text-e-lock" aria-hidden>
      <path
        d={locked ? 'M5 10V6a5 5 0 0 1 10 0v4' : 'M5 10V6a5 5 0 0 1 9.6-2'}
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
      />
      <rect x="2" y="10" width="16" height="11" rx="2" fill={locked ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" />
    </svg>
  )
}

export function EventLog({ snaps, index }: { snaps: Snapshot[]; index: number }) {
  const ref = useRef<HTMLOListElement>(null)
  useEffect(() => {
    const el = ref.current
    if (el) el.scrollTop = el.scrollHeight
  }, [index])
  const items = snaps.slice(0, index + 1).flatMap((s, si) => s.events.map((e, ei) => ({ ...e, key: `${si}-${ei}`, now: si === index })))
  return (
    <ol ref={ref} className="max-h-56 space-y-0.5 overflow-auto font-mono text-[11px] leading-4" aria-label="Event log">
      {items.map((e) => (
        <li key={e.key} className={cx('flex gap-1.5 rounded px-1', e.now ? 'bg-accent-soft text-ink' : 'text-ink-2')}>
          <span
            aria-hidden
            className={cx(
              'w-3 shrink-0 text-center',
              e.kind === 'block' ? 'text-err' : e.kind === 'wake' ? 'text-ok' : e.kind === 'end' ? 'text-err' : 'text-ink-3',
            )}
          >
            {e.kind === 'block' ? '⏸' : e.kind === 'wake' ? '▶' : e.kind === 'end' ? '■' : '·'}
          </span>
          <span>{e.text}</span>
        </li>
      ))}
    </ol>
  )
}

export function NumberField({
  label,
  value,
  min,
  max,
  onChange,
}: {
  label: string
  value: number
  min: number
  max: number
  onChange: (v: number) => void
}) {
  return (
    <label className="flex items-center gap-1.5 text-xs text-ink-2">
      {label}
      <input
        type="range"
        min={min}
        max={max}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-20 accent-[var(--accent)]"
      />
      <span className="w-4 font-mono text-ink">{value}</span>
    </label>
  )
}

export function SmallBtn({ onClick, children, label, pressed }: { onClick: () => void; children: ReactNode; label?: string; pressed?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={label}
      aria-pressed={pressed}
      className={cx(
        'inline-flex h-8 items-center gap-1 rounded-md border px-2 text-xs',
        pressed ? 'border-accent bg-accent-soft text-ink' : 'border-line bg-surface text-ink-2 hover:bg-surface-2 hover:text-ink',
      )}
    >
      {children}
    </button>
  )
}

export const FIDELITY_NOTE =
  'Simulated interleaving. Real scheduling is nondeterministic; this shows one possible ordering, and outcomes like deadlock detection and panics match real Go.'

export function SeedControl({ seed, setSeed }: { seed: number; setSeed: (n: number) => void }) {
  return (
    <div className="flex items-center gap-1.5">
      <SmallBtn
        onClick={() => setSeed(1 + Math.floor(Math.random() * 9999))}
        label="Pick a new random seed to see a different interleaving"
      >
        <span aria-hidden>⤨</span> Reshuffle
      </SmallBtn>
      <label className="flex items-center gap-1 text-xs text-ink-2">
        seed
        <input
          type="number"
          min={1}
          max={99999}
          value={seed}
          onChange={(e) => {
            const v = Math.floor(Number(e.target.value))
            if (Number.isFinite(v) && v >= 1) setSeed(v)
          }}
          className="w-16 rounded border border-line bg-surface px-1 py-0.5 font-mono text-xs text-ink"
        />
      </label>
    </div>
  )
}

