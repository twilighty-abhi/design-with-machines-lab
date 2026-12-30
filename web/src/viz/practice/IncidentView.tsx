/**
 * Incident: read the brief, think it through, pick a fix and watch what it does. The first
 * pick is scored; the learner can then try the other options and compare.
 */
import { useMemo, useRef, useState } from 'react'
import type { Incident } from '../../types/practice.ts'
import { useProgress } from '../../store/progress.ts'
import { Markdown, Inline } from '../../components/Markdown.tsx'
import { Icon } from '../../components/icons.tsx'
import { Button, Callout, Kbd, cx } from '../../components/ui.tsx'
import { PracticeStage, revealAfterPick } from './Stage.tsx'
import { GoExcerpt, LessonLinks, StoryLink, ThinkingList, useNumberKeys, useToggle, verdictMeta } from './common.tsx'

const SCORE = { best: 1, ok: 0.5, bad: 0 } as const

export function IncidentView({ item, reduced }: { item: Incident; reduced: boolean }) {
  const [shown, setShown] = useState<number | null>(null)
  const [first, setFirst] = useState<number | null>(null)
  const [tried, setTried] = useState<number[]>([])
  const [thinkOpen, toggleThink, setThink] = useToggle(true)
  const complete = useProgress((s) => s.completePractice)
  const outcomeRef = useRef<HTMLDivElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)

  const choose = (i: number) => {
    const o = item.options[i]
    if (!o) return
    setShown(i)
    if (!tried.includes(i)) setTried((t) => [...t, i])
    if (first === null) {
      setFirst(i)
      setThink(false)
      complete(item.id, { score: SCORE[o.verdict], best: o.verdict === 'best' })
    }
    revealAfterPick(stageRef.current, outcomeRef.current, reduced)
  }
  useNumberKeys((i) => { if (i < item.options.length) choose(i) })

  const out = shown !== null ? item.options[shown] : null
  const scene = out ? out.scene : item.start.scene
  const values = out ? out.values : item.start.values
  const foundBest = tried.some((i) => item.options[i].verdict === 'best')
  const v = out ? verdictMeta[out.verdict] : null
  const reserve = useMemo(() => [item.start.values, ...item.options.map((o) => o.values)], [item])

  return (
    <PracticeStage
      item={item}
      gauges={item.gauges}
      values={values}
      reserve={reserve}
      scene={scene}
      reduced={reduced}
      label={out ? `After: ${out.text}` : 'The situation'}
      stageRef={stageRef}
      under={out && v && (
        <a href="#pr-outcome" onClick={(e) => { e.preventDefault(); document.getElementById('pr-outcome')?.scrollIntoView({ block: 'start', behavior: reduced ? 'auto' : 'smooth' }) }} className={cx('flex items-center gap-2 rounded-xl border px-3 py-2 text-sm', v.box)}>
          <Icon name={v.icon} size={15} className={cx('[stroke-width:2.6]', v.text)} />
          <span className={cx('font-semibold', v.text)}>{v.label}:</span>
          <span className="min-w-0 flex-1 truncate text-ink"><Inline text={out.title} /></span>
          <span className="shrink-0 text-accent-ink">Why ↓</span>
        </a>
      )}
      overlay={
        <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface/90 px-2.5 py-1 text-xs font-medium text-ink-2 shadow-card backdrop-blur">
          {out && v ? <><Icon name={v.icon} size={13} className={v.text} />After option {shown! + 1}</> : <><span aria-hidden className="h-1.5 w-1.5 rounded-full bg-err" />Live: the situation now</>}
        </span>
      }
    >
      <div className="card p-5">
        <div className="space-y-2.5 text-[0.95rem] leading-relaxed text-ink-2">
          {item.brief.map((p, i) => <Markdown key={i} text={p} className="text-[0.9375rem] leading-relaxed" />)}
        </div>
        <div className="mt-4">
          <ThinkingList items={item.thinking} open={thinkOpen} onToggle={toggleThink} />
        </div>
        <h2 className="mt-5 text-[1.05rem] font-semibold leading-snug text-ink"><Inline text={item.ask} /></h2>
        <div role="group" aria-label="Options" className="mt-3 space-y-2">
          {item.options.map((o, i) => {
            const was = tried.includes(i)
            const vm = verdictMeta[o.verdict]
            const on = shown === i
            return (
              <button
                key={i}
                type="button"
                onClick={() => choose(i)}
                aria-pressed={on}
                className={cx(
                  'flex w-full items-start gap-3 rounded-xl border px-3.5 py-3 text-left text-[0.9375rem] leading-snug transition-colors',
                  on ? 'border-accent bg-accent-soft/50 ring-1 ring-accent' : 'border-line bg-surface hover:border-ink-3/50 hover:bg-surface-2/50',
                )}
              >
                <span aria-hidden className={cx('mt-px flex h-6 w-6 shrink-0 items-center justify-center rounded-md border text-xs font-semibold tabular-nums', on ? 'border-accent bg-accent text-on-accent' : 'border-line bg-surface-2 text-ink-2')}>{i + 1}</span>
                <span className="min-w-0 flex-1 break-words text-ink"><Inline text={o.text} /></span>
                {was && (
                  <span className={cx('ml-1 inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[0.6875rem] font-semibold', vm.chip)}>
                    <Icon name={vm.icon} size={11} className="[stroke-width:2.8]" />{vm.label}
                  </span>
                )}
              </button>
            )
          })}
        </div>
        <p className="mt-2 hidden text-xs text-ink-3 sm:block">Keys: <Kbd>1</Kbd>–<Kbd>{item.options.length}</Kbd> pick an option</p>

        <div ref={outcomeRef} id="pr-outcome" className="scroll-mt-4">
          {out && v && (
            <div key={shown} className={cx('pr-enter mt-5 rounded-xl border p-4', v.box)} role="status">
              <p className={cx('flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.06em]', v.text)}>
                <Icon name={v.icon} size={15} className="[stroke-width:2.6]" />{v.label}
                {shown === first && <span className="ml-auto font-medium normal-case tracking-normal text-ink-3">your first pick</span>}
              </p>
              <h3 className="mt-1 text-[1.05rem] font-semibold leading-snug text-ink"><Inline text={out.title} /></h3>
              <div className="mt-2 space-y-2 text-[0.9375rem] leading-relaxed text-ink-2">
                {out.why.map((p, i) => <Markdown key={i} text={p} className="text-[0.9375rem] leading-relaxed" />)}
              </div>
              {out.see && <StoryLink see={out.see} className="mt-3" />}
              {out.go && <GoExcerpt go={out.go} />}
            </div>
          )}
        </div>

        {first !== null && (
          <div className="mt-4 flex flex-wrap items-center gap-2">
            {shown !== null && <Button variant="ghost" size="sm" onClick={() => setShown(null)}><Icon name="arrowLeft" size={14} />Back to the situation</Button>}
            <span className="text-sm text-ink-3">
              {foundBest ? `Tried ${tried.length} of ${item.options.length}. Compare the others too.` : 'Try another option: one of them is the best move.'}
            </span>
          </div>
        )}

        {first !== null && (
          <Callout tone="key" title="Takeaway" className="pr-enter mt-5 text-[0.95rem] leading-relaxed">
            <Markdown text={item.takeaway} className="text-[0.9375rem] leading-relaxed" />
          </Callout>
        )}
        {first !== null && <LessonLinks ids={item.lessons} />}
      </div>
    </PracticeStage>
  )
}
