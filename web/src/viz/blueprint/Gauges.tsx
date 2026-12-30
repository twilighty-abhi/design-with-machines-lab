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

const NUM = /^(.*?)(\d[\d,]*(?:\.\d+)?)(.*)$/s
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
 * Text that counts from its previous number to the new one when only the number changed
 * ("120 req/s" → "1,400 req/s"); other changes swap at once. Instant with reduced motion.
 */
export function CountText({ text, reduced }: { text: string; reduced: boolean }) {
  const ref = useRef<HTMLSpanElement>(null)
  const prev = useRef<string | null>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const from = prev.current
    prev.current = text
    const a = from === null ? null : parse(from)
    const b = parse(text)
    if (reduced || !a || !b || a.pre !== b.pre || a.post !== b.post || a.n === b.n) { el.textContent = text; return }
    const t0 = performance.now()
    let raf = 0
    const step = (now: number) => {
      const k = easeOut(Math.min(1, (now - t0) / 700))
      el.textContent = k >= 1 ? text : fmt(b, a.n + (b.n - a.n) * k)
      if (k < 1) raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => { cancelAnimationFrame(raf); el.textContent = text }
  }, [text, reduced])
  return <span ref={ref} aria-hidden>{text}</span>
}

const cols: Record<number, string> = { 1: 'grid-cols-1', 2: 'grid-cols-2', 3: 'grid-cols-3', 4: 'grid-cols-2 sm:grid-cols-4', 5: 'grid-cols-2 sm:grid-cols-5', 6: 'grid-cols-3 sm:grid-cols-6' }

export function GaugeStrip({ gauges, values, reduced }: { gauges: Gauge[]; values: GaugeValues; reduced: boolean }) {
  if (!gauges.length) return null
  return (
    <dl className={cx('grid gap-px overflow-hidden rounded-xl border border-line bg-line', cols[Math.min(gauges.length, 6)] ?? 'grid-cols-3')} aria-label="Gauges for this stage">
      {gauges.map((g) => {
        const [text, tone] = values[g.key] ?? ['—', 'none' as GaugeTone]
        const t = toneMeta[tone]
        return (
          <div key={g.key} className="min-w-0 bg-surface px-3 py-2">
            <dt className="truncate text-[0.6875rem] font-medium text-ink-3" title={g.label}>{g.label}</dt>
            <dd className="mt-0.5">
              <span className={cx('block break-words font-mono font-semibold leading-tight tabular-nums tracking-tight text-ink', text.length > 11 ? 'text-[0.875rem]' : 'text-[1.05rem]')}>
                <CountText text={text} reduced={reduced} />
                <span className="sr-only">{text}{t.word ? `, ${t.word.toLowerCase()}` : ''}</span>
              </span>
              {t.icon && (
                <span aria-hidden className={cx('mt-0.5 flex items-center gap-1 text-[0.6875rem] font-semibold', t.cls)}>
                  <Icon name={t.icon} size={12} />{t.word}
                </span>
              )}
            </dd>
          </div>
        )
      })}
    </dl>
  )
}
