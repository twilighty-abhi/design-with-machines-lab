/**
 * Quick check: scenario questions. The first pick per question counts; the answer, the why
 * and a link into the story that teaches it appear straight away. (The lesson Quiz
 * component re-asks until correct and has no story links, so this one is separate.)
 */
import { useRef, useState } from 'react'
import type { QuickCheck } from '../../types/practice.ts'
import { useProgress } from '../../store/progress.ts'
import { Inline, Markdown } from '../../components/Markdown.tsx'
import { Icon } from '../../components/icons.tsx'
import { Button, Kbd, cx } from '../../components/ui.tsx'
import { LessonLinks, StoryLink, useNumberKeys } from './common.tsx'

export function QuizView({ item, reduced = false }: { item: QuickCheck; reduced?: boolean }) {
  const [picks, setPicks] = useState<Record<number, number>>({})
  const [attempt, setAttempt] = useState(0)
  const complete = useProgress((s) => s.completePractice)
  const refs = useRef<(HTMLLIElement | null)[]>([])
  const top = useRef<HTMLDivElement>(null)
  const doneRef = useRef<HTMLDivElement>(null)
  const qs = item.questions
  const answered = Object.keys(picks).length
  const right = qs.filter((q, i) => picks[i] === q.answer).length
  const current = qs.findIndex((_, i) => picks[i] === undefined)
  const done = current < 0

  const pick = (qi: number, oi: number) => {
    if (picks[qi] !== undefined) return
    const next = { ...picks, [qi]: oi }
    setPicks(next)
    if (Object.keys(next).length === qs.length) {
      const r = qs.filter((q, i) => next[i] === q.answer).length
      complete(item.id, { score: r / qs.length, best: r === qs.length })
      requestAnimationFrame(() => doneRef.current?.scrollIntoView({ block: 'nearest', behavior: reduced ? 'auto' : 'smooth' }))
    } else {
      const nextOpen = qs.findIndex((_, i) => next[i] === undefined && i > qi)
      const el = nextOpen >= 0 ? refs.current[nextOpen] : null
      if (el) {
        el.querySelector('button')?.focus({ preventScroll: true })
        // bring the next question up after the answer has rendered; "nearest" keeps the why just
        // read on screen where it fits, and does nothing when the question is already visible
        requestAnimationFrame(() => el.scrollIntoView({ block: 'nearest', behavior: reduced ? 'auto' : 'smooth' }))
      }
    }
  }
  const restart = () => {
    setPicks({})
    setAttempt((a) => a + 1)
    requestAnimationFrame(() => {
      top.current?.scrollIntoView({ block: 'start', behavior: reduced ? 'auto' : 'smooth' })
      refs.current[0]?.querySelector('button')?.focus({ preventScroll: true })
    })
  }
  useNumberKeys((i) => { if (current >= 0 && i < qs[current].options.length) pick(current, i) })

  return (
    <div ref={top} className="mx-auto max-w-3xl scroll-mt-4">
      {/* on phones: counts on one row, the question dots on the next, so the bar stays two rows tall */}
      <div className="sticky top-16 z-10 mb-4 flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-xl border border-line bg-surface/95 px-3 py-2 text-sm shadow-card backdrop-blur sm:px-4 sm:py-2.5">
        <span className="font-medium text-ink"><span className="tabular-nums">{answered}</span> of <span className="tabular-nums">{qs.length}</span> answered</span>
        <ol className="order-last flex w-full flex-wrap items-center gap-1 sm:order-none sm:w-auto sm:gap-1.5" aria-label="Questions">
          {qs.map((q, i) => {
            const p = picks[i]
            const st = p === undefined ? 'open' : p === q.answer ? 'right' : 'wrong'
            const label = `Question ${i + 1}: ${st === 'open' ? 'not answered yet' : st === 'right' ? 'right' : 'wrong'}`
            return (
              <li key={i}>
                <a href={`#pq${i + 1}`} title={label} aria-label={label} className={cx('flex h-5 w-5 items-center justify-center rounded-full border text-[0.625rem] sm:h-6 sm:w-6 sm:text-[0.6875rem] font-semibold tabular-nums', st === 'right' ? 'border-ok bg-ok text-on-accent' : st === 'wrong' ? 'border-err bg-err text-on-accent' : i === current ? 'border-accent text-accent-ink' : 'border-line bg-surface text-ink-3')}>
                  {st === 'right' ? <Icon name="check" size={12} className="[stroke-width:3]" /> : st === 'wrong' ? <Icon name="x" size={12} className="[stroke-width:3]" /> : i + 1}
                </a>
              </li>
            )
          })}
        </ol>
        {answered > 0 && <span className="ml-auto text-ink-2 sm:order-last"><span className="tabular-nums">{right}</span> right<span className="max-sm:hidden"> first time</span></span>}
      </div>

      <ol className="space-y-4" key={attempt}>
        {qs.map((q, i) => {
          const p = picks[i]
          const locked = p !== undefined
          const ok = p === q.answer
          return (
            <li key={i} id={`pq${i + 1}`} ref={(el) => { refs.current[i] = el }} className={cx('card scroll-mt-16 p-5 sm:scroll-mt-12', locked && (ok ? 'border-ok/45' : 'border-err/45'), i === current && 'ring-1 ring-accent/40')}>
              <p className="mb-1.5 text-xs font-semibold uppercase tracking-[0.06em] text-ink-3">Question {i + 1} of {qs.length}</p>
              <Markdown text={q.q} className="font-medium text-ink" />
              <div role="group" aria-label={`Options for question ${i + 1}`} className="mt-3 space-y-2">
                {q.options.map((o, oi) => {
                  const isAns = oi === q.answer
                  const isPick = oi === p
                  const state = !locked ? 'idle' : isAns ? 'answer' : isPick ? 'wrong' : 'other'
                  return (
                    <button
                      key={oi}
                      type="button"
                      onClick={() => pick(i, oi)}
                      aria-disabled={locked || undefined}
                      aria-pressed={locked ? isPick : undefined}
                      className={cx(
                        'flex w-full items-start gap-3 rounded-xl border px-3.5 py-2.5 text-left text-[0.9375rem] leading-normal transition-colors',
                        state === 'idle' && 'border-line bg-surface hover:border-ink-3/50 hover:bg-surface-2/50',
                        state === 'answer' && 'border-ok bg-ok/5',
                        state === 'wrong' && 'border-err bg-err/5',
                        state === 'other' && 'cursor-default border-line bg-surface opacity-70',
                      )}
                    >
                      <span aria-hidden className={cx('mt-px flex h-6 w-6 shrink-0 items-center justify-center rounded-md border text-xs font-semibold', state === 'answer' ? 'border-ok bg-ok text-on-accent' : state === 'wrong' ? 'border-err bg-err text-on-accent' : 'border-line bg-surface-2 text-ink-2')}>
                        {state === 'answer' ? <Icon name="check" size={13} className="[stroke-width:3]" /> : state === 'wrong' ? <Icon name="x" size={13} className="[stroke-width:3]" /> : oi + 1}
                      </span>
                      <span className="min-w-0 flex-1 break-words pt-px text-ink"><Inline text={o} /></span>
                      {state === 'answer' && <span className="shrink-0 pt-0.5 text-xs font-semibold text-ok">{isPick ? 'your pick · right' : 'right answer'}</span>}
                      {state === 'wrong' && <span className="shrink-0 pt-0.5 text-xs font-semibold text-err">your pick</span>}
                    </button>
                  )
                })}
              </div>
              {locked && (
                <div className={cx('pr-enter mt-3 rounded-xl border px-4 py-3', ok ? 'border-ok/40 bg-ok/5' : 'border-err/40 bg-err/5')} role="status">
                  <p className={cx('flex items-center gap-1.5 text-sm font-semibold', ok ? 'text-ok' : 'text-err')}>
                    <Icon name={ok ? 'check' : 'x'} size={15} className="[stroke-width:2.6]" />{ok ? 'Right' : 'Not quite'}
                  </p>
                  <Markdown text={q.why} className="mt-1 text-[0.9375rem]" />
                  {q.see && <StoryLink see={q.see} className="mt-2" />}
                </div>
              )}
            </li>
          )
        })}
      </ol>
      {!done && <p className="mt-3 hidden text-xs text-ink-3 sm:block">Keys: <Kbd>1</Kbd>–<Kbd>{Math.max(...qs.map((q) => q.options.length))}</Kbd> answer the current question</p>}

      {done && (
        <div ref={doneRef} className="pr-enter mt-6 scroll-mb-6 rounded-xl border border-ok/40 bg-ok/5 p-4" role="status">
          <p className="flex items-center gap-2 font-semibold text-ink"><Icon name="check" size={16} className="text-ok" />{right} of {qs.length} right first time</p>
          <p className="mt-1 text-sm text-ink-2">{right === qs.length ? 'Clean sweep.' : 'Read the why under each miss, follow its story link, then try again.'}</p>
          <Button variant="ghost" size="sm" className="mt-3" onClick={restart}><Icon name="wrap" size={14} />Try again</Button>
        </div>
      )}
      <LessonLinks ids={item.lessons} />
    </div>
  )
}
