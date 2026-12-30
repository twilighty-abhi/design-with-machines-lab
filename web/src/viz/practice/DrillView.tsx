/**
 * Drill: a round of freshly generated numeric questions. Answers are judged with each
 * question's tolerance (a factor, or exact after rounding); the worked solution follows.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import type { Drill, DrillQuestion } from '../../types/practice.ts'
import { useProgress } from '../../store/progress.ts'
import { Markdown } from '../../components/Markdown.tsx'
import { Icon } from '../../components/icons.tsx'
import { buttonClass, cx } from '../../components/ui.tsx'
import { LessonLinks, StoryLink, ThinkingList, newSeed, seeded, useToggle } from './common.tsx'

/**
 * Reads "12,000", "1.2e4", "12k", "3.5M", "2 billion", "~250" and the like. A trailing copy of the
 * question's unit ("450 ms", "40 req/s", "×5") is allowed and ignored.
 */
export function parseAnswer(raw: string, unit?: string): number | null {
  let s = raw.trim().toLowerCase()
  const u = unit?.trim().toLowerCase()
  if (u) {
    if (s.endsWith(u)) s = s.slice(0, -u.length)
    else if (u === '×' || u === 'x') s = s.replace(/^[×x]\s*|\s*[×x]$/g, '')
  }
  s = s.replace(/^[~≈≃$]+/, '').replace(/[,_\s]/g, '').replace(/×10\^/g, 'e').replace(/x10\^/g, 'e')
  if (!s) return null
  const m = /^(-?\d*\.?\d+(?:e[+-]?\d+)?)(k|thousand|m|mn|million|b|bn|billion|g|t|trillion)?%?$/.exec(s)
  if (!m) return null
  const mult: Record<string, number> = { k: 1e3, thousand: 1e3, m: 1e6, mn: 1e6, million: 1e6, b: 1e9, bn: 1e9, billion: 1e9, g: 1e9, t: 1e12, trillion: 1e12 }
  const n = Number(m[1]) * (m[2] ? mult[m[2]] : 1)
  return Number.isFinite(n) ? n : null
}

const round = (n: number, d: number) => Math.round(n * 10 ** d) / 10 ** d

export function judge(q: DrillQuestion, v: number | null): boolean {
  if (v === null || !Number.isFinite(v)) return false
  if (q.tolerance <= 1) { const d = q.decimals ?? 0; return round(v, d) === round(q.answer, d) }
  if (q.answer === 0) return Math.abs(v) < 1e-9
  if (Math.sign(v) !== Math.sign(q.answer)) return false
  const r = v / q.answer
  return r <= q.tolerance && r >= 1 / q.tolerance
}

export function show(n: number, decimals?: number): string {
  if (decimals !== undefined) return n.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })
  const a = Math.abs(n)
  if (a >= 100) return Math.round(n).toLocaleString('en-US')
  if (a >= 1) return n.toLocaleString('en-US', { maximumFractionDigits: 2 })
  return n.toLocaleString('en-US', { maximumSignificantDigits: 3 })
}

function Question({ q, i, value, onChange, checked }: { q: DrillQuestion; i: number; value: string; onChange: (v: string) => void; checked: boolean }) {
  const parsed = parseAnswer(value, q.unit)
  const ok = checked && judge(q, parsed)
  const id = `drill-q${i}`
  return (
    <li className={cx('card p-4', checked && (ok ? 'border-ok/45' : 'border-err/45'))}>
      <div className="flex items-start gap-3">
        <span aria-hidden className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-surface-2 text-xs font-semibold tabular-nums text-ink-2">{i + 1}</span>
        <div className="min-w-0 flex-1">
          <div id={`${id}-p`} className="text-[0.95rem] leading-relaxed text-ink"><Markdown text={q.prompt} className="text-[0.9375rem] leading-relaxed" /></div>
          <div className="mt-2.5 flex flex-wrap items-center gap-2">
            <input
              id={id}
              aria-labelledby={`${id}-p`}
              type="text"
              inputMode="decimal"
              autoComplete="off"
              spellCheck={false}
              value={value}
              onChange={(e) => onChange(e.target.value)}
              disabled={checked}
              aria-invalid={checked && !ok ? true : undefined}
              aria-describedby={checked ? `${id}-r` : undefined}
              placeholder="your estimate"
              className="w-40 rounded-lg border border-line bg-surface-2/50 px-3 py-1.5 font-mono text-sm tabular-nums text-ink placeholder:text-ink-3/70 focus:border-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/35 disabled:opacity-80"
            />
            <span className="text-sm text-ink-3">{q.unit}</span>
            {value.trim() && parsed === null && !checked && <span className="text-xs text-warn">Not a number yet (try 12000, 1.2e4 or 12k)</span>}
          </div>
          {checked && (
            <div id={`${id}-r`} className="pr-enter mt-3">
              <p className={cx('flex flex-wrap items-center gap-x-1.5 text-sm font-semibold', ok ? 'text-ok' : 'text-err')}>
                <Icon name={ok ? 'check' : 'x'} size={15} className="[stroke-width:2.6]" />
                {ok ? 'Counts' : !value.trim() ? 'No answer' : parsed === null ? 'Not a number' : 'Too far off'}
                <span className="font-normal text-ink-2">
                  · answer {q.tolerance > 1 ? '≈ ' : ''}<span className="font-mono tabular-nums">{show(q.answer, q.decimals)}</span> {q.unit}
                  {q.tolerance > 1 && <span className="text-ink-3"> (anything from {show(q.answer / q.tolerance)} to {show(q.answer * q.tolerance)} counts)</span>}
                </span>
              </p>
              <div className="mt-2 rounded-lg border border-line bg-surface-2/50 px-3 py-2 text-sm leading-relaxed text-ink-2">
                <p className="mb-1 text-xs font-semibold uppercase tracking-[0.06em] text-ink-3">Worked solution</p>
                <ol className="list-decimal space-y-1 pl-5">
                  {q.working.map((w, j) => <li key={j}><Markdown text={w} className="text-sm leading-relaxed" /></li>)}
                </ol>
              </div>
            </div>
          )}
        </div>
      </div>
    </li>
  )
}

export function DrillView({ item, reduced = false }: { item: Drill; reduced?: boolean }) {
  const [seed, setSeed] = useState(newSeed)
  const questions = useMemo(() => item.round(seeded(seed)), [item, seed])
  const [answers, setAnswers] = useState<string[]>([])
  const [checked, setChecked] = useState(false)
  const [rounds, setRounds] = useState<{ right: number; of: number }[]>([])
  const [thinkOpen, toggleThink] = useToggle(true)
  const complete = useProgress((s) => s.completePractice)
  const topRef = useRef<HTMLDivElement>(null)
  const formRef = useRef<HTMLFormElement>(null)
  const againRef = useRef<HTMLButtonElement>(null)
  // Checking disables the inputs, which would drop focus on <body>: hand it to "New numbers" so
  // Enter keeps flowing (Enter checks, Enter again deals a new round). A new round goes back up to
  // the first question.
  const flow = useRef<'checked' | 'again' | null>(null)
  useEffect(() => {
    const f = flow.current
    flow.current = null
    if (f === 'checked') againRef.current?.focus({ preventScroll: true })
    if (f === 'again') {
      formRef.current?.querySelector('input')?.focus({ preventScroll: true })
      topRef.current?.scrollIntoView({ block: 'start', behavior: reduced ? 'auto' : 'smooth' })
    }
  }, [checked, seed, reduced])

  const right = questions.filter((q, i) => judge(q, parseAnswer(answers[i] ?? '', q.unit))).length
  const answered = questions.filter((_, i) => (answers[i] ?? '').trim()).length

  const check = () => {
    flow.current = 'checked'
    setChecked(true)
    setRounds((r) => [...r, { right, of: questions.length }])
    // a round counts as done once at least half the answers land in range
    if (right / questions.length >= 0.5) complete(item.id, { score: right / questions.length })
  }
  const again = () => { flow.current = 'again'; setSeed(newSeed()); setAnswers([]); setChecked(false) }

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start">
      <div className="min-w-0">
        <div ref={topRef} className="mb-3 flex scroll-mt-4 items-start gap-2 rounded-xl bg-surface-2/60 px-4 py-2.5 text-sm">
          <Icon name="info" size={15} className="mt-0.5 shrink-0 text-ink-3" />
          <span className="min-w-0 flex-1 leading-relaxed text-ink-2">{item.rule}</span>
          <span className="mt-0.5 shrink-0 whitespace-nowrap font-mono text-xs text-ink-3">round {rounds.length + (checked ? 0 : 1)}</span>
        </div>
        <form ref={formRef} onSubmit={(e) => { e.preventDefault(); if (!checked) check() }}>
          <ol className="space-y-3">
            {questions.map((q, i) => (
              <Question key={`${seed}-${i}`} q={q} i={i} value={answers[i] ?? ''} checked={checked} onChange={(v) => setAnswers((a) => { const n = [...a]; n[i] = v; return n })} />
            ))}
          </ol>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            {!checked ? (
              <>
                <button type="submit" disabled={!answered} className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-on-accent hover:bg-accent/90 disabled:cursor-not-allowed disabled:opacity-40">
                  <Icon name="check" size={15} />Check answers
                </button>
                <span className="text-sm text-ink-3">{answered} of {questions.length} answered · Enter checks</span>
              </>
            ) : (
              <>
                <p className="text-sm font-semibold text-ink" role="status"><span className="tabular-nums">{right}</span> of <span className="tabular-nums">{questions.length}</span> within range</p>
                <button ref={againRef} type="button" className={buttonClass('primary', 'md')} onClick={again}><Icon name="wrap" size={15} />New numbers</button>
                {right / questions.length < 0.5 && <span className="text-sm text-ink-3">Half or more in range marks the drill done. Read the working, then try new numbers.</span>}
              </>
            )}
          </div>
        </form>
        {item.see && <StoryLink see={item.see} className="mt-5" />}
        <LessonLinks ids={item.lessons} />
      </div>

      <aside className="min-w-0 space-y-4 lg:sticky lg:top-20">
        <ThinkingList items={item.thinking} open={thinkOpen} onToggle={toggleThink} title="How to attack these" />
        {item.handy.length > 0 && (
          <section className="card p-4">
            <h2 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.07em] text-ink-3"><Icon name="sheet" size={14} />Handy numbers</h2>
            <ul className="mt-2 space-y-1.5 text-sm text-ink-2">
              {item.handy.map((h, i) => <li key={i} className="border-b border-line/60 pb-1.5 last:border-0 last:pb-0"><Markdown text={h} className="text-sm leading-relaxed" /></li>)}
            </ul>
          </section>
        )}
        {rounds.length > 0 && (
          <section className="card p-4">
            <h2 className="text-xs font-semibold uppercase tracking-[0.07em] text-ink-3">Your rounds</h2>
            <ol className="mt-2 space-y-1 text-sm">
              {rounds.map((r, i) => (
                <li key={i} className="flex items-center gap-2">
                  <span className="w-16 text-ink-3">Round {i + 1}</span>
                  <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-2"><span className="block h-full rounded-full bg-ok" style={{ width: `${(r.right / r.of) * 100}%` }} /></span>
                  <span className="w-10 text-right font-mono tabular-nums text-ink">{r.right}/{r.of}</span>
                </li>
              ))}
            </ol>
          </section>
        )}
      </aside>
    </div>
  )
}
