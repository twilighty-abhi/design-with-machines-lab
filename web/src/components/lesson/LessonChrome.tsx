/**
 * Structure around a lesson: its sections are grouped into four stages so a
 * long lesson reads as a short path (understand it, code it, practice it,
 * wrap up) instead of one flat list of fifteen headings.
 */
import { useEffect, useState, type ReactNode } from 'react'
import { Icon } from '../icons.tsx'

export const STAGES = [
  { id: 'understand', label: 'Understand', hint: 'The idea, a picture of it, and how it works underneath.' },
  { id: 'code', label: 'Code it', hint: 'A real program to run, change and step through.' },
  { id: 'practice', label: 'Practice', hint: 'What goes wrong, then prove you have it: quiz and exercises.' },
  { id: 'wrap', label: 'Wrap up', hint: 'The short version to remember, and where to go next.' },
] as const
export type StageId = (typeof STAGES)[number]['id']

export interface SectionDef { id: string; label: string; stage: StageId }

/** The section nearest the top of the viewport. */
export function useActiveSection(sections: SectionDef[]) {
  const [active, setActive] = useState(sections[0]?.id ?? '')
  const key = sections.map((x) => x.id).join()
  useEffect(() => {
    const obs = new IntersectionObserver((es) => { for (const e of es) if (e.isIntersecting) setActive(e.target.id) }, { rootMargin: '-22% 0px -68% 0px' })
    key.split(',').forEach((id) => { const el = document.getElementById(id); if (el) obs.observe(el) })
    return () => obs.disconnect()
  }, [key])
  return active
}

const stageOf = (sections: SectionDef[], id: string) => sections.find((s) => s.id === id)?.stage ?? 'understand'

/**
 * Sticky strip under the app header: the four stages, where you are, and what
 * is already behind you. `done` marks stages with a real completion signal
 * (Practice: quiz answered and an exercise passed).
 */
export function StageRail({ sections, active, done = {} }: { sections: SectionDef[]; active: string; done?: Partial<Record<StageId, boolean>> }) {
  const present = STAGES.filter((st) => sections.some((s) => s.stage === st.id))
  const cur = present.findIndex((st) => st.id === stageOf(sections, active))
  return (
    <nav aria-label="Lesson stages" className="sticky top-14 z-20 -mx-4 border-b border-line bg-bg/90 px-4 backdrop-blur-md sm:-mx-8 sm:px-8">
      <ol className="mx-auto flex max-w-6xl items-stretch gap-1 overflow-x-auto py-2">
        {present.map((st, i) => {
          const first = sections.find((s) => s.stage === st.id)!
          const isCur = i === cur
          const isDone = done[st.id] ?? i < cur
          return (
            <li key={st.id} className={'flex min-w-0 items-center gap-1 sm:flex-1 ' + (isCur ? 'flex-1' : '')}>
              <a
                href={`#${first.id}`}
                aria-current={isCur ? 'step' : undefined}
                title={st.hint}
                className={'flex min-w-0 flex-1 items-center gap-2 rounded-lg px-2.5 py-1.5 text-sm transition-colors ' + (isCur ? 'bg-surface font-semibold text-ink shadow-card' : 'text-ink-2 hover:bg-surface-2/70 hover:text-ink')}
              >
                <span className={'flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-xs font-semibold tabular-nums ' + (isDone ? 'border-ok bg-ok text-on-accent' : isCur ? 'border-accent bg-accent text-on-accent' : 'border-line bg-surface text-ink-3')}>
                  {isDone ? <Icon name="check" size={13} className="[stroke-width:3]" /> : i + 1}
                </span>
                <span className={'truncate ' + (isCur ? '' : 'max-sm:sr-only')}>{st.label}</span>
                <span className="sr-only">{isDone ? '(done)' : isCur ? '(current)' : ''}</span>
              </a>
              {i < present.length - 1 && <span aria-hidden className={'hidden h-px w-4 shrink-0 sm:block ' + (i < cur ? 'bg-ok' : 'bg-line')} />}
            </li>
          )
        })}
      </ol>
    </nav>
  )
}

/** Right-hand contents list, grouped by stage. `notes` adds a short status after a section (e.g. "2/5"). */
export function LessonToc({ sections, active, notes = {} }: { sections: SectionDef[]; active: string; notes?: Record<string, { text: string; done?: boolean } | undefined> }) {
  return (
    <nav aria-label="On this page" className="sticky top-32 hidden max-h-[calc(100vh-9rem)] w-52 shrink-0 self-start overflow-y-auto pb-4 xl:block">
      {STAGES.filter((st) => sections.some((s) => s.stage === st.id)).map((st, i) => (
        <div key={st.id} className="mb-3">
          <p className="mb-1 text-[0.6875rem] font-semibold uppercase tracking-[0.08em] text-ink-3">{i + 1} · {st.label}</p>
          <ul className="border-l border-line">
            {sections.filter((s) => s.stage === st.id).map((s) => {
              const note = notes[s.id]
              return (
                <li key={s.id}>
                  <a href={`#${s.id}`} aria-current={active === s.id ? 'location' : undefined} className={'-ml-px flex items-baseline justify-between gap-2 border-l-2 py-1 pl-3 text-[0.8125rem] leading-snug ' + (active === s.id ? 'border-accent font-medium text-ink' : 'border-transparent text-ink-3 hover:text-ink')}>
                    <span>{s.label}</span>
                    {note && <span className={'shrink-0 text-[0.6875rem] tabular-nums ' + (note.done ? 'font-semibold text-ok' : 'text-ink-3')}>{note.done && '✓ '}{note.text}</span>}
                  </a>
                </li>
              )
            })}
          </ul>
        </div>
      ))}
    </nav>
  )
}

/** Divider that opens a stage: number, name and one line on what it is for. */
export function StageHeading({ stage, n }: { stage: StageId; n: number }) {
  const st = STAGES.find((s) => s.id === stage)!
  return (
    <div className="flex items-center gap-3 border-t border-line pt-8" role="presentation">
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-ink text-sm font-semibold tabular-nums text-bg">{n}</span>
      <div className="min-w-0">
        <p className="text-xs font-semibold uppercase tracking-[0.08em] text-accent-ink">Stage {n} · {st.label}</p>
        <p className="text-sm text-ink-3">{st.hint}</p>
      </div>
    </div>
  )
}

/** One lesson section. `kicker` is a short line under the title saying what to do here. */
export function LessonSection({ id, title, kicker, children }: { id: string; title: string; kicker?: ReactNode; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={id + '-h'} className="scroll-mt-32">
      <h2 id={id + '-h'} className={'text-[1.375rem] font-semibold leading-snug tracking-tight text-ink ' + (kicker ? '' : 'mb-3')}>{title}</h2>
      {kicker && <p className="mb-3 mt-0.5 text-sm text-ink-3">{kicker}</p>}
      {/* children stay direct children of the section: the smoke test selects "#quiz > div > div" */}
      {children}
    </section>
  )
}
