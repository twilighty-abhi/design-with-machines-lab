/**
 * The gauge strip above a practice scene. Values are display strings ("450 ms", "99.9%");
 * when the leading number changes it counts to the new value. Tone is shown with an icon and
 * a word, never colour alone.
 *
 * Every value the item can show is passed as `reserve`: each cell stacks invisible copies of
 * them in one grid area, so the strip keeps one height whichever option is shown and the scene
 * under it never jumps.
 */
import { useLayoutEffect, useRef } from 'react'
import type { Gauge, GaugeTone, GaugeValues } from '../../types/practice.ts'
import { Icon, type IconName } from '../../components/icons.tsx'
import { cx } from '../../components/ui.tsx'
import { CountText } from '../blueprint/Gauges.tsx'

const toneMeta: Record<Exclude<GaugeTone, 'none'>, { icon: IconName; word: string; cls: string }> = {
  good: { icon: 'check', word: 'healthy', cls: 'text-ok' },
  warn: { icon: 'warn', word: 'strained', cls: 'text-warn' },
  bad: { icon: 'x', word: 'bad', cls: 'text-err' },
}

/** One value line: the number and its tone word. `ghost` copies only take up room. */
function Line({ v, reduced, ghost = false }: { v: [string, GaugeTone] | undefined; reduced: boolean; ghost?: boolean }) {
  const tone = v && v[1] !== 'none' ? toneMeta[v[1]] : null
  return (
    <span aria-hidden={ghost || undefined} className={cx('col-start-1 row-start-1 flex flex-wrap items-baseline gap-x-1.5', ghost && 'invisible')}>
      <span className="font-mono text-[1.05rem] font-semibold tabular-nums tracking-tight text-ink">
        {ghost ? (v?.[0] ?? '–') : v ? <CountText text={v[0]} reduced={reduced} /> : '–'}
        {!ghost && <span className="sr-only">{v?.[0] ?? 'no value'}</span>}
      </span>
      {tone && (
        <span className={cx('inline-flex items-center gap-0.5 text-[0.6875rem] font-semibold', tone.cls)}>
          <Icon name={tone.icon} size={12} className="[stroke-width:2.6]" />{tone.word}
        </span>
      )}
    </span>
  )
}

function Cell({ g, v, ghosts, reduced }: { g: Gauge; v: [string, GaugeTone] | undefined; ghosts: [string, GaugeTone][]; reduced: boolean }) {
  const box = useRef<HTMLDivElement>(null)
  const last = useRef(v?.[0])
  useLayoutEffect(() => {
    if (last.current === v?.[0]) return
    last.current = v?.[0]
    const el = box.current
    if (!el || reduced) return
    el.classList.remove('pr-gauge-flash')
    void el.offsetWidth
    el.classList.add('pr-gauge-flash')
  }, [v, reduced])
  return (
    <div ref={box} className={cell}>
      <dt className="truncate text-[0.6875rem] font-medium text-ink-3" title={g.label}>{g.label}</dt>
      <dd className="mt-0.5 grid">
        {ghosts.map((x) => <Line key={x[0] + '|' + x[1]} v={x} reduced={reduced} ghost />)}
        <Line v={v} reduced={reduced} />
      </dd>
    </div>
  )
}

/*
 * Columns follow the strip's own width (a container query), not the window: the strip sits in a
 * narrow column beside the text on wide screens. Cells draw their own hairlines (inset, right and
 * bottom); the grid is 1px wider and taller than the clipping frame, so the outer ones are hidden
 * and an odd last row leaves no grey hole.
 */
const cols: Record<number, string> = {
  1: 'grid-cols-1',
  2: 'grid-cols-2',
  3: 'grid-cols-2 @xs:grid-cols-3',
  4: 'grid-cols-2 @md:grid-cols-4',
  5: 'grid-cols-2 @sm:grid-cols-3 @xl:grid-cols-5',
  6: 'grid-cols-2 @sm:grid-cols-3 @2xl:grid-cols-6',
}
const cell = 'min-w-0 bg-surface px-3 py-2 shadow-[inset_-1px_-1px_0_var(--line)]'

export function GaugeStrip({ gauges, values, reduced, reserve = [] }: { gauges: Gauge[]; values: GaugeValues; reduced: boolean; reserve?: GaugeValues[] }) {
  if (!gauges.length) return null
  return (
    <div className="overflow-hidden rounded-xl border border-line bg-surface @container">
    <dl aria-live="polite" className={cx('-mb-px -mr-px grid', cols[Math.min(6, gauges.length)])}>
      {gauges.map((g) => {
        const seen = new Map<string, [string, GaugeTone]>()
        for (const r of reserve) { const x = r[g.key]; if (x) seen.set(x[0] + '|' + x[1], x) }
        return <Cell key={g.key} g={g} v={values[g.key]} ghosts={[...seen.values()]} reduced={reduced} />
      })}
    </dl>
    </div>
  )
}
