/**
 * The gauge strip above a practice scene. Values are display strings ("450 ms", "99.9%");
 * when the leading number changes it counts to the new value. Tone is shown with an icon and
 * a word, never colour alone.
 */
import { useLayoutEffect, useRef } from 'react'
import type { Gauge, GaugeTone, GaugeValues } from '../../types/practice.ts'
import { Icon, type IconName } from '../../components/icons.tsx'
import { cx } from '../../components/ui.tsx'
import { easeOut } from '../scene/iso.ts'

const toneMeta: Record<Exclude<GaugeTone, 'none'>, { icon: IconName; word: string; cls: string }> = {
  good: { icon: 'check', word: 'healthy', cls: 'text-ok' },
  warn: { icon: 'warn', word: 'strained', cls: 'text-warn' },
  bad: { icon: 'x', word: 'bad', cls: 'text-err' },
}

const NUM = /^([^\d-]*?)(-?\d[\d,]*(?:\.\d+)?)(.*)$/s
function split(v: string): { pre: string; n: number; dec: number; comma: boolean; post: string } | null {
  const m = NUM.exec(v)
  if (!m) return null
  const raw = m[2]
  const dec = raw.includes('.') ? raw.split('.')[1].length : 0
  return { pre: m[1], n: Number(raw.replace(/,/g, '')), dec, comma: raw.includes(','), post: m[3] }
}
function fmt(n: number, dec: number, comma: boolean): string {
  const s = n.toFixed(dec)
  if (!comma) return s
  const [i, d] = s.split('.')
  return i.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (d ? '.' + d : '')
}

function GaugeValue({ value, reduced }: { value: string; reduced: boolean }) {
  const ref = useRef<HTMLSpanElement>(null)
  const prev = useRef<string | undefined>(undefined)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const from = prev.current
    prev.current = value
    const a = from !== undefined ? split(from) : null
    const b = split(value)
    if (reduced || !a || !b || from === value || a.post.trim() !== b.post.trim() || a.pre !== b.pre) { el.textContent = value; return }
    const t0 = performance.now()
    let raf = 0
    const step = (now: number) => {
      const k = easeOut(Math.min(1, (now - t0) / 700))
      el.textContent = k >= 1 ? value : b.pre + fmt(a.n + (b.n - a.n) * k, b.dec, b.comma) + b.post
      if (k < 1) raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => { cancelAnimationFrame(raf); el.textContent = value }
  }, [value, reduced])
  return <span ref={ref} aria-hidden />
}

function Cell({ g, v, reduced }: { g: Gauge; v: [string, GaugeTone] | undefined; reduced: boolean }) {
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
  const tone = v && v[1] !== 'none' ? toneMeta[v[1]] : null
  return (
    <div ref={box} className="min-w-0 bg-surface px-3 py-2">
      <dt className="truncate text-[0.6875rem] font-medium text-ink-3">{g.label}</dt>
      <dd className="mt-0.5 flex flex-wrap items-baseline gap-x-1.5">
        <span className="font-mono text-[1.05rem] font-semibold tabular-nums tracking-tight text-ink">
          {v ? <GaugeValue value={v[0]} reduced={reduced} /> : '–'}
          <span className="sr-only">{v?.[0] ?? 'no value'}</span>
        </span>
        {tone && (
          <span className={cx('inline-flex items-center gap-0.5 text-[0.6875rem] font-semibold', tone.cls)}>
            <Icon name={tone.icon} size={12} className="[stroke-width:2.6]" />{tone.word}
          </span>
        )}
      </dd>
    </div>
  )
}

const cols: Record<number, string> = { 1: 'grid-cols-1', 2: 'grid-cols-2', 3: 'grid-cols-2 sm:grid-cols-3', 4: 'grid-cols-2 sm:grid-cols-4', 5: 'grid-cols-2 sm:grid-cols-5', 6: 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-6' }

export function GaugeStrip({ gauges, values, reduced }: { gauges: Gauge[]; values: GaugeValues; reduced: boolean }) {
  if (!gauges.length) return null
  return (
    <dl aria-live="polite" className={cx('grid gap-px overflow-hidden rounded-xl border border-line bg-line', cols[Math.min(6, gauges.length)])}>
      {gauges.map((g) => <Cell key={g.key} g={g} v={values[g.key]} reduced={reduced} />)}
    </dl>
  )
}
