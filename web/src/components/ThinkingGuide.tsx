/**
 * "How to think about it" (lessons) and "Think like an engineer" (stories): the mental model,
 * the questions an expert asks in order, a short procedure, rules of thumb, myths versus
 * reality, and links to the Thinking toolkit models it uses. Contract: ThinkingGuide in
 * src/types/content.ts. Model names come from the small ids.ts so lesson pages stay light.
 */
import { Link } from 'react-router-dom'
import type { ThinkingGuide as Guide } from '../types/content.ts'
import { mentalModelIds } from '../content/thinking/ids.ts'
import { Inline, Markdown } from './Markdown.tsx'
import { Icon } from './icons.tsx'
import { cx } from './ui.tsx'

function Heading({ children }: { children: string }) {
  return <h3 className="mb-2 text-xs font-semibold uppercase tracking-[0.07em] text-ink-3">{children}</h3>
}

/** Chips linking to /thinking?model=id. Unknown ids are skipped. */
export function ModelChips({ ids, label = 'Thinking tools used here', className = '' }: { ids?: string[]; label?: string; className?: string }) {
  const known = (ids ?? []).filter((id): id is keyof typeof mentalModelIds => id in mentalModelIds)
  if (!known.length) return null
  return (
    <div className={cx('flex flex-wrap items-center gap-1.5', className)}>
      <span className="mr-1 text-xs text-ink-3">{label}:</span>
      {known.map((id) => (
        <Link key={id} to={`/thinking?model=${id}`} className="inline-flex items-center gap-1 rounded-full border border-line bg-surface px-2.5 py-0.5 text-xs font-medium text-ink-2 hover:border-accent/60 hover:text-accent-ink">
          <Icon name="brain" size={12} />{mentalModelIds[id].name}
        </Link>
      ))}
    </div>
  )
}

export function ThinkingGuide({ guide, compact = false, className = '' }: { guide: Guide; compact?: boolean; className?: string }) {
  return (
    <div className={cx('card overflow-hidden', className)}>
      <div className="flex gap-3 border-b border-line bg-accent-soft/40 px-5 py-4">
        <Icon name="bulb" size={20} className="mt-0.5 text-accent-ink" />
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-[0.07em] text-accent-ink">The mental model</p>
          <Markdown text={guide.model} className="mt-1 text-[0.98rem] text-ink [&_p]:my-1" />
        </div>
      </div>

      <div className={cx('grid gap-6 px-5 py-4', !compact && 'md:grid-cols-2')}>
        <section>
          <Heading>Questions to ask, in order</Heading>
          <ol className="space-y-2">
            {guide.questions.map((q, i) => (
              <li key={i} className="flex gap-2.5 text-[0.94rem] text-ink-2">
                <span aria-hidden className="mt-px flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-surface-2 font-mono text-[0.7rem] font-semibold text-ink-2">{i + 1}</span>
                <span className="min-w-0"><Inline text={q} /></span>
              </li>
            ))}
          </ol>
        </section>
        <section>
          <Heading>How to approach it</Heading>
          <ol className="relative space-y-2 border-l border-line pl-4">
            {guide.approach.map((s, i) => (
              <li key={i} className="relative text-[0.94rem] text-ink-2">
                <span aria-hidden className="absolute -left-[1.3rem] top-[0.45rem] h-2 w-2 rounded-full border-2 border-accent bg-surface" />
                <span className="sr-only">Step {i + 1}: </span><Inline text={s} />
              </li>
            ))}
          </ol>
        </section>
      </div>

      <div className={cx('grid gap-6 border-t border-line px-5 py-4', !compact && !!guide.misconceptions?.length && 'md:grid-cols-2')}>
        <section>
          <Heading>Rules of thumb</Heading>
          <ul className="space-y-1.5">
            {guide.rulesOfThumb.map((r, i) => (
              <li key={i} className="flex gap-2.5 text-[0.94rem] text-ink-2"><span aria-hidden className="text-accent-ink">→</span><span className="min-w-0"><Inline text={r} /></span></li>
            ))}
          </ul>
        </section>
        {guide.misconceptions && guide.misconceptions.length > 0 && (
          <section>
            <Heading>Myth → reality</Heading>
            <ul className="space-y-2.5">
              {guide.misconceptions.map((m, i) => (
                <li key={i} className="text-[0.94rem]">
                  <p className="flex gap-2 text-ink-3"><span className="shrink-0 font-semibold text-err">✗ Myth</span><span className="min-w-0"><Inline text={m.myth} /></span></p>
                  <p className="mt-0.5 flex gap-2 text-ink-2"><span className="shrink-0 font-semibold text-ok">✓ Reality</span><span className="min-w-0"><Inline text={m.reality} /></span></p>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>

      {guide.models && guide.models.length > 0 && <ModelChips ids={guide.models} className="border-t border-line px-5 py-3" />}
    </div>
  )
}
