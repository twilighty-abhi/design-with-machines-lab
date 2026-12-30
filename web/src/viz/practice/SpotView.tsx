/**
 * Spot it: click the parts of the scene that answer the question. Each click shows what
 * that part does to the system (scene, gauges, why) and marks it right or wrong. The same
 * targets are listed as buttons for keyboard and screen reader users.
 */
import { useMemo, useRef, useState } from 'react'
import type { Spot } from '../../types/practice.ts'
import type { EntityMark } from '../scene/engine.ts'
import { useProgress } from '../../store/progress.ts'
import { Markdown, Inline } from '../../components/Markdown.tsx'
import { Icon } from '../../components/icons.tsx'
import { Button, Callout, Kbd, cx } from '../../components/ui.tsx'
import { PracticeStage, revealAfterPick } from './Stage.tsx'
import { GoExcerpt, LessonLinks, StoryLink, ThinkingList, useNumberKeys, useToggle } from './common.tsx'

export function SpotView({ item, reduced }: { item: Spot; reduced: boolean }) {
  const ids = useMemo(() => Object.keys(item.targets).filter((k) => item.start.scene.entities[k]), [item])
  const total = ids.filter((k) => item.targets[k].right).length
  const [shown, setShown] = useState<string | null>(null)
  const [picked, setPicked] = useState<string[]>([])
  const [focus, setFocus] = useState<string | null>(null)
  const [thinkOpen, toggleThink, setThink] = useToggle(true)
  const complete = useProgress((s) => s.completePractice)
  const outcomeRef = useRef<HTMLDivElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)

  const found = picked.filter((k) => item.targets[k].right).length
  const done = found >= total
  // the score is fixed when the last right part is found; parts clicked after that are exploring
  const lastRight = picked.reduce((at, k, i) => (item.targets[k].right ? i : at), -1)
  const scoredMisses = done ? picked.slice(0, lastRight + 1).filter((k) => !item.targets[k].right).length : picked.filter((k) => !item.targets[k].right).length

  const pick = (id: string) => {
    if (!item.targets[id]) return
    setShown(id)
    if (!picked.includes(id)) {
      const next = [...picked, id]
      setPicked(next)
      setThink(false)
      const f = next.filter((k) => item.targets[k].right).length
      const m = next.length - f
      if (f >= total && !done) complete(item.id, { score: total / (total + m), best: m === 0 })
    }
    revealAfterPick(stageRef.current, outcomeRef.current, reduced)
  }
  useNumberKeys((i) => { if (ids[i]) pick(ids[i]) })

  const out = shown ? item.targets[shown] : null
  const scene = out ? out.scene : item.start.scene
  const values = out ? out.values : item.start.values
  const hits = ids.filter((k) => scene.entities[k])
  const reserve = useMemo(() => [item.start.values, ...Object.values(item.targets).map((t) => t.values)], [item])
  const marks = useMemo(() => {
    const m: Record<string, EntityMark> = {}
    for (const k of picked) m[k] = item.targets[k].right ? 'right' : 'wrong'
    if (focus && !m[focus]) m[focus] = 'focus'
    return m
  }, [picked, focus, item])

  return (
    <PracticeStage
      item={item}
      gauges={item.gauges}
      values={values}
      reserve={reserve}
      scene={scene}
      reduced={reduced}
      label={out ? `After clicking ${out.name}` : 'The system'}
      hits={hits}
      onHit={pick}
      marks={marks}
      stageRef={stageRef}
      under={out && (
        <a href="#pr-outcome" onClick={(e) => { e.preventDefault(); document.getElementById('pr-outcome')?.scrollIntoView({ block: 'start', behavior: reduced ? 'auto' : 'smooth' }) }} className={cx('flex items-center gap-2 rounded-xl border px-3 py-2 text-sm', out.right ? 'border-ok/45 bg-ok/5' : 'border-err/45 bg-err/5')}>
          <Icon name={out.right ? 'check' : 'x'} size={15} className={cx('[stroke-width:2.6]', out.right ? 'text-ok' : 'text-err')} />
          <span className={cx('font-semibold', out.right ? 'text-ok' : 'text-err')}>{out.right ? 'Yes' : 'No'}:</span>
          <span className="min-w-0 flex-1 truncate text-ink">{out.name}</span>
          <span className="shrink-0 text-accent-ink">Why ↓</span>
        </a>
      )}
      overlay={
        <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface/90 px-2.5 py-1 text-xs font-medium text-ink-2 shadow-card backdrop-blur">
          <Icon name="target" size={13} className="text-accent-ink" />
          <span><span className="tabular-nums">{found}</span> of <span className="tabular-nums">{total}</span> found{scoredMisses ? ` · ${scoredMisses} miss${scoredMisses === 1 ? '' : 'es'}` : ''}</span>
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
        <p className="mt-1 text-sm text-ink-3">Click a part in the picture, or pick it from the list.</p>

        <div className="mt-3 flex items-center gap-3 text-sm" aria-live="polite">
          <span className="font-medium text-ink"><span className="tabular-nums">{found}</span> of <span className="tabular-nums">{total}</span> found</span>
          <span className="flex gap-1" aria-hidden>
            {Array.from({ length: total }, (_, i) => <span key={i} className={cx('h-2 w-5 rounded-full', i < found ? 'bg-ok' : 'bg-surface-2 ring-1 ring-line')} />)}
          </span>
          {scoredMisses > 0 && <span className="text-ink-3">{scoredMisses} miss{scoredMisses === 1 ? '' : 'es'}</span>}
        </div>

        <ul aria-label="Parts you can pick" className="mt-3 grid gap-1.5 sm:grid-cols-2">
          {ids.map((k, i) => {
            const t = item.targets[k]
            const was = picked.includes(k)
            return (
              <li key={k}>
                <button
                  type="button"
                  onClick={() => pick(k)}
                  onMouseEnter={() => setFocus(k)}
                  onMouseLeave={() => setFocus(null)}
                  onFocus={() => setFocus(k)}
                  onBlur={() => setFocus(null)}
                  aria-pressed={shown === k}
                  className={cx(
                    'flex w-full items-center gap-2 rounded-lg border px-2.5 py-2 text-left text-sm transition-colors',
                    shown === k ? 'border-accent bg-accent-soft/50 ring-1 ring-accent' : 'border-line bg-surface hover:border-ink-3/50',
                  )}
                >
                  <span aria-hidden className="flex h-5 w-5 shrink-0 items-center justify-center rounded border border-line bg-surface-2 text-[0.6875rem] font-semibold tabular-nums text-ink-2">{i + 1}</span>
                  <span className="min-w-0 flex-1 truncate text-ink">{t.name}</span>
                  {was && (
                    <span className={cx('inline-flex shrink-0 items-center gap-0.5 text-[0.6875rem] font-semibold', t.right ? 'text-ok' : 'text-err')}>
                      <Icon name={t.right ? 'check' : 'x'} size={12} className="[stroke-width:2.8]" />{t.right ? 'yes' : 'no'}
                    </span>
                  )}
                </button>
              </li>
            )
          })}
        </ul>
        {ids.length <= 9 && <p className="mt-2 hidden text-xs text-ink-3 sm:block">Keys: <Kbd>1</Kbd>–<Kbd>{ids.length}</Kbd> pick from the list</p>}

        <div ref={outcomeRef} id="pr-outcome" className="scroll-mt-4">
          {out && (
            <div key={shown} className={cx('pr-enter mt-5 rounded-xl border p-4', out.right ? 'border-ok/45 bg-ok/5' : 'border-err/45 bg-err/5')} role="status">
              <p className={cx('flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.06em]', out.right ? 'text-ok' : 'text-err')}>
                <Icon name={out.right ? 'check' : 'x'} size={15} className="[stroke-width:2.6]" />{out.right ? 'Yes, that is one' : 'Not this one'} · {out.name}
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

        {shown && (
          <div className="mt-4">
            <Button variant="ghost" size="sm" onClick={() => setShown(null)}><Icon name="arrowLeft" size={14} />Back to the whole system</Button>
          </div>
        )}

        {done && (
          <Callout tone="key" title={scoredMisses ? `All ${total} found · ${scoredMisses} miss${scoredMisses === 1 ? '' : 'es'}` : `All ${total} found, no misses`} className="pr-enter mt-5 text-[0.95rem] leading-relaxed">
            <Markdown text={item.takeaway} className="text-[0.9375rem] leading-relaxed" />
          </Callout>
        )}
        {done && <LessonLinks ids={item.lessons} />}
      </div>
    </PracticeStage>
  )
}
