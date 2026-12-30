/**
 * The gauges strip of a blueprint stage: each gauge shows its value (numbers count to the new
 * value), a tone icon and a tone word, so the reading never depends on colour alone.
 */
import { useLayoutEffect, useRef } from 'react'
import type { Gauge, GaugeTone, GaugeValues } from '../../types/practice.ts'
import { Icon, type IconName } from '../../components/icons.tsx'
import { cx } from '../../components/ui.tsx'
import { easeOut } from '../scene/iso.ts'

export const toneMeta: Record<GaugeTone, { icon: IconName | null; word: string; cls: string }> = {
  good: { icon: 'check', word: 'Comfortable', cls: 'text-ok' },
  warn: { icon: 'warn', word: 'Watch it', cls: 'text-warn' },
  bad: { icon: 'flame', word: 'Strained', cls: 'text-err' },
  none: { icon: null, word: '', cls: 'text-ink-3' },
}

const NUM = /^([^\d-]*?)(-?\d[\d,]*(?:\.\d+)?)(.*)$/s
interface Parsed { pre: string; n: number; post: string; dec: number; comma: boolean }
function parse(s: string): Parsed | null {
  const m = NUM.exec(s)
  if (!m) return null
  const raw = m[2]
  const dot = raw.indexOf('.')
  return { pre: m[1], n: parseFloat(raw.replace(/,/g, '')), post: m[3], dec: dot < 0 ? 0 : raw.length - dot - 1, comma: raw.includes(',') }
}
const fmt = (p: Parsed, v: number) => p.pre + (p.comma ? v.toLocaleString('en-US', { minimumFractionDigits: p.dec, maximumFractionDigits: p.dec }) : v.toFixed(p.dec)) + p.post

/**
 * Text that counts from the number on screen to the new one when only the number changed
 * ("120 req/s" → "1,400 req/s"); other changes swap at once. Instant with reduced motion.
 * A change that lands mid-count carries on from the number shown, so it never jumps back.
 */
export function CountText({ text, reduced }: { text: string; reduced: boolean }) {
  const ref = useRef<HTMLSpanElement>(null)
  // what is on screen now: its parsed shape and the number currently drawn
  const shown = useRef<{ p: Parsed | null; n: number } | null>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const b = parse(text)
    const a = shown.current
    if (reduced || !a?.p || !b || a.p.pre !== b.pre || a.p.post.trim() !== b.post.trim() || a.n === b.n) {
      el.textContent = text
      shown.current = { p: b, n: b?.n ?? 0 }
      return
    }
    const from = a.n
    const t0 = performance.now()
    let raf = 0
    const step = (now: number) => {
      const k = easeOut(Math.min(1, (now - t0) / 700))
      const v = from + (b.n - from) * k
      el.textContent = k >= 1 ? text : fmt(b, v)
      shown.current = { p: b, n: k >= 1 ? b.n : v }
      if (k < 1) raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [text, reduced])
  // the text is written by the effect above (before paint), never by React, so the two never fight
  return <span ref={ref} aria-hidden />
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

/** One gauge reading: the value and its tone line. `ghost` copies only take up room. */
function Reading({ text, tone, reduced, ghost = false }: { text: string; tone: GaugeTone; reduced: boolean; ghost?: boolean }) {
  const t = toneMeta[tone]
  return (
    <span aria-hidden={ghost || undefined} className={cx('col-start-1 row-start-1 block min-w-0', ghost && 'invisible')}>
      <span className={cx('block break-words font-mono font-semibold leading-tight tabular-nums tracking-tight text-ink', text.length > 11 ? 'text-[0.875rem]' : 'text-[1.05rem]')}>
        {ghost ? text : <CountText text={text} reduced={reduced} />}
        {!ghost && <span className="sr-only">{text}{t.word ? `, ${t.word.toLowerCase()}` : ''}</span>}
      </span>
      {t.icon && (
        <span aria-hidden className={cx('mt-0.5 flex items-center gap-1 text-[0.6875rem] font-semibold', t.cls)}>
          <Icon name={t.icon} size={12} />{t.word}
        </span>
      )}
    </span>
  )
}

/**
 * `reserve` lists every stage's values: each cell stacks invisible copies of them in one grid
 * area, so the strip keeps one height across stages and the scene and slider under it never
 * move (not even while the slider is being dragged).
 */
export function GaugeStrip({ gauges, values, reduced, reserve = [] }: { gauges: Gauge[]; values: GaugeValues; reduced: boolean; reserve?: GaugeValues[] }) {
  if (!gauges.length) return null
  return (
    <div className="overflow-hidden rounded-xl border border-line bg-surface @container">
    <dl className={cx('-mb-px -mr-px grid', cols[Math.min(gauges.length, 6)])} aria-label="Gauges for this stage">
      {gauges.map((g) => {
        const [text, tone] = values[g.key] ?? ['—', 'none' as GaugeTone]
        const seen = new Map<string, [string, GaugeTone]>()
        for (const r of reserve) { const x = r[g.key]; if (x) seen.set(x[0] + '|' + x[1], x) }
        return (
          <div key={g.key} className={cell}>
            <dt className="truncate text-[0.6875rem] font-medium text-ink-3" title={g.label}>{g.label}</dt>
            <dd className="mt-0.5 grid">
              {[...seen.values()].map(([gt, gtone]) => <Reading key={gt + '|' + gtone} text={gt} tone={gtone} reduced={reduced} ghost />)}
              <Reading text={text} tone={tone} reduced={reduced} />
            </dd>
          </div>
        )
      })}
    </dl>
    </div>
  )
}
