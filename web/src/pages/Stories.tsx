/** Stories index: every written story, by part, with a small picture of its first scene. */
import { Link } from 'react-router-dom'
import { storyEntries, storyParts } from '../content/stories/catalog.ts'
import { availableStories } from '../content/stories/load.ts'
import { useProgress } from '../store/progress.ts'
import { ButtonLink, Empty, PageHeader, Pill, ProgressBar, StatusDot } from '../components/ui.tsx'
import { Icon } from '../components/icons.tsx'
import { StoryThumb } from '../viz/scene/Thumb.tsx'
import '../viz/scene/scene.css'
import { useHashScroll } from './useHashScroll.ts'

const NONE = {}
const levelLabel = { beginner: 'Beginner', intermediate: 'Intermediate', advanced: 'Advanced' } as const

export default function Stories() {
  // /stories#part (the breadcrumb on a story) lands on that part, not the top of the page
  useHashScroll()
  const done = useProgress((s) => s.storiesDone ?? NONE) as Record<string, { completedAt?: number; step?: number }>
  const list = storyEntries.filter((e) => availableStories.has(e.id))
  const finished = list.filter((e) => done[e.id]?.completedAt).length
  const next = list.find((e) => !done[e.id]?.completedAt)
  const resume = next && done[next.id]?.step ? `?step=${(done[next.id].step ?? 0) + 1}` : ''

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        eyebrow="Stories"
        title="System design, one moving picture at a time"
        lead="Each story takes one idea, breaks something, fixes it step by step and shows the Go that does it. Watch the requests flow, then run the code in the linked lessons."
        actions={next && <ButtonLink to={`/stories/${next.id}${resume}`} size="lg">{done[next.id] ? 'Continue' : finished ? 'Next story' : 'Start'}: {next.title} →</ButtonLink>}
      />
      {list.length > 0 && (
        <div className="mb-8 flex flex-wrap items-center gap-3 text-sm text-ink-3">
          <ProgressBar value={list.length ? finished / list.length : 0} label="Stories completed" tone="ok" className="w-48" />
          <span className="tabular-nums">{finished} of {list.length} stories finished</span>
        </div>
      )}
      {!list.length && <Empty title="No stories yet">Stories are being written.</Empty>}
      <div className="space-y-10">
        {storyParts.map((part, pi) => {
          const items = list.filter((e) => e.part === part.id)
          if (!items.length) return null
          return (
            <section key={part.id} id={part.id} aria-labelledby={`part-${part.id}`} className="scroll-mt-24">
              <div className="mb-3 flex flex-wrap items-baseline gap-x-3">
                <span className="font-mono text-xs text-ink-3">{String(pi + 1).padStart(2, '0')}</span>
                <h2 id={`part-${part.id}`} className="text-lg font-semibold tracking-tight text-ink">{part.title}</h2>
                <span className="text-xs text-ink-3">{items.filter((e) => done[e.id]?.completedAt).length}/{items.length} done</span>
              </div>
              <p className="-mt-1 mb-4 max-w-3xl text-sm text-ink-2">{part.blurb}</p>
              <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {items.map((e) => {
                  const p = done[e.id]
                  const status = p?.completedAt ? 'done' : p ? 'current' : 'ready'
                  return (
                    <li key={e.id}>
                      <Link to={`/stories/${e.id}`} className="card group flex h-full flex-col overflow-hidden transition-[border-color,transform] hover:-translate-y-0.5 hover:border-accent/60">
                        <StoryThumb id={e.id} className="aspect-[16/8] border-b border-line" />
                        <div className="flex flex-1 flex-col p-4">
                          <div className="flex items-start gap-2">
                            <h3 className="min-w-0 flex-1 font-semibold leading-snug text-ink group-hover:text-accent-ink">{e.title}</h3>
                            <StatusDot status={status} />
                          </div>
                          <p className="mt-1 flex-1 text-sm leading-relaxed text-ink-2">{e.summary}</p>
                          <div className="mt-3 flex flex-wrap items-center gap-1.5">
                            <Pill>{levelLabel[e.level]}</Pill>
                            <Pill><Icon name="review" size={12} />{e.minutes} min</Pill>
                            {p && !p.completedAt && p.step !== undefined && <Pill tone="accent">at step {p.step + 1}</Pill>}
                          </div>
                        </div>
                      </Link>
                    </li>
                  )
                })}
              </ul>
            </section>
          )
        })}
      </div>
    </div>
  )
}
