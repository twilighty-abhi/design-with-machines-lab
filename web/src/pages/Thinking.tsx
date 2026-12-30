/**
 * The Thinking toolkit: mental models and reasoning methods, grouped, with a general method for
 * approaching any new system or Go problem. `?model=<id>` opens one model's full page.
 * Content: src/content/thinking/models.ts.
 */
import { useEffect, useMemo, type ReactNode } from 'react'
import { Link, useNavigationType, useSearchParams } from 'react-router-dom'
import { useHashScroll } from './useHashScroll.ts'
import type { MentalModel } from '../types/thinking.ts'
import { mentalModels, thinkingGroups } from '../content/thinking/models.ts'
import { storyEntries } from '../content/stories/catalog.ts'
import { availableStories } from '../content/stories/load.ts'
import { lessonIndex } from '../content/catalog.ts'
import { Inline, Markdown } from '../components/Markdown.tsx'
import { Icon } from '../components/icons.tsx'
import { Empty, PageHeader, Pill } from '../components/ui.tsx'

const byId = new Map(mentalModels.map((m) => [m.id, m]))
const modelHref = (id: string) => `/thinking?model=${id}`

/** The general method: five moves that work on any unfamiliar system or Go problem. */
const METHOD: { title: string; text: string; models: string[] }[] = [
  {
    title: 'Pin down the goal in numbers',
    text: 'Who uses it, what must always be true, and how much: requests per second, data size, latency target. A vague goal gives a vague design.',
    models: ['estimate-first', 'invariants-first'],
  },
  {
    title: 'Follow one request and find the state',
    text: 'Walk one concrete request through every hop and back. Circle every place data lives and ask who owns it.',
    models: ['follow-one-request', 'where-is-the-state'],
  },
  {
    title: 'Find what runs out first',
    text: 'Where does work wait? Which resource fills up as traffic grows? Measure before you change anything.',
    models: ['find-the-bottleneck', 'everything-is-a-queue'],
  },
  {
    title: 'Break it on purpose',
    text: 'Take each box and each arrow in turn: what if it is down, slow, wrong or runs twice? Decide the behaviour now, and keep the damage small.',
    models: ['what-if-it-fails', 'blast-radius'],
  },
  {
    title: 'Decide, write it down, then check',
    text: 'Name what each option buys and costs, pick against the goal, note what would change your mind. Predict the result, then measure it.',
    models: ['name-the-tradeoff', 'predict-then-check'],
  },
]

export default function Thinking() {
  const [params] = useSearchParams()
  const id = params.get('model')
  const model = id ? byId.get(id) : undefined

  const navType = useNavigationType()
  useEffect(() => { document.title = model ? `${model.name} · Thinking toolkit` : 'Thinking toolkit' }, [model])
  // Opening a model (or the next one) starts at its top. Back and Forward are left alone so the
  // app's scroll restoration can return the reader to the card they opened; a #group link
  // (the breadcrumb on a model page) scrolls to that group once the overview is rendered.
  useEffect(() => {
    if (navType !== 'POP' && !window.location.hash) window.scrollTo({ top: 0, behavior: 'instant' })
  }, [model, navType])
  useHashScroll(!model)

  if (id && !model) {
    return (
      <div className="mx-auto max-w-xl">
        <Empty title="No such model">There is no mental model called “{id}”. <Link to="/thinking" className="text-accent-ink hover:underline">See all models</Link></Empty>
      </div>
    )
  }
  return model ? <ModelDetail model={model} /> : <Overview />
}

function ModelChip({ id }: { id: string }) {
  const m = byId.get(id)
  if (!m) return null
  return (
    <Link to={modelHref(id)} className="inline-flex max-w-full items-center gap-1 rounded-[0.8rem] border border-line bg-surface px-2.5 py-0.5 text-left text-xs font-medium leading-snug text-ink-2 hover:border-accent/60 hover:text-accent-ink">
      <Icon name="brain" size={12} className="shrink-0" /><span className="min-w-0">{m.name}</span>
    </Link>
  )
}

function Overview() {
  const thinkStories = storyEntries.filter((e) => e.part === 'thinking' && availableStories.has(e.id))
  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        eyebrow="Thinking toolkit"
        title="How engineers think"
        lead="Facts go out of date; ways of thinking do not. These are the mental models experienced engineers reach for when they meet a new system, a slow service or a hard decision. Each one comes with when to use it, the steps, a worked Go example and where it misleads."
      />

      <section aria-labelledby="method-h" className="card mb-10 p-5 sm:p-6">
        <h2 id="method-h" className="flex items-center gap-2 text-lg font-semibold tracking-tight text-ink"><Icon name="target" size={18} className="text-accent-ink" />How to use this toolkit</h2>
        <p className="mt-1 max-w-3xl text-sm text-ink-2">Facing a system or a Go problem you have never seen? Run these five moves in order. Each one names the models that do the work; open a model for its full method. Lessons and stories show a “How to think about it” panel that applies the same moves to their topic.</p>
        <ol className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3 min-[1360px]:grid-cols-5">
          {METHOD.map((m, i) => (
            <li key={m.title} className="flex flex-col rounded-xl border border-line bg-surface-2/40 p-3.5">
              <span className="font-mono text-xs font-semibold text-accent-ink">{String(i + 1).padStart(2, '0')}</span>
              <h3 className="mt-1 font-semibold leading-snug text-ink">{m.title}</h3>
              <p className="mt-1 flex-1 text-sm leading-relaxed text-ink-2">{m.text}</p>
              <div className="mt-3 flex flex-wrap gap-1.5">{m.models.map((x) => <ModelChip key={x} id={x} />)}</div>
            </li>
          ))}
        </ol>
      </section>

      {thinkStories.length > 0 && (
        <section aria-labelledby="watch-h" className="mb-10">
          <h2 id="watch-h" className="mb-3 text-lg font-semibold tracking-tight text-ink">Watch the methods at work</h2>
          <ul className="grid gap-3 sm:grid-cols-3">
            {thinkStories.map((s) => (
              <li key={s.id}>
                <Link to={`/stories/${s.id}`} className="card group flex h-full items-start gap-3 p-4 hover:border-accent/60">
                  <Icon name="stories" size={20} className="mt-0.5 text-ink-3 group-hover:text-accent-ink" />
                  <span className="min-w-0">
                    <span className="block font-semibold leading-snug text-ink group-hover:text-accent-ink">{s.title}</span>
                    <span className="mt-1 block text-sm leading-relaxed text-ink-2">{s.summary}</span>
                    <span className="mt-1.5 block text-xs text-ink-3">Story · {s.minutes} min</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <nav aria-label="Groups" className="mb-6 flex flex-wrap gap-2">
        {thinkingGroups.map((g) => (
          <a key={g.id} href={`#${g.id}`} className="rounded-full border border-line bg-surface px-3 py-1 text-sm text-ink-2 hover:border-accent/60 hover:text-accent-ink">{g.title}</a>
        ))}
      </nav>

      <div className="space-y-10">
        {thinkingGroups.map((g, gi) => {
          const items = mentalModels.filter((m) => m.group === g.id)
          return (
            <section key={g.id} id={g.id} aria-labelledby={`g-${g.id}`} className="scroll-mt-24">
              <div className="mb-1 flex flex-wrap items-baseline gap-x-3">
                <span className="font-mono text-xs text-ink-3">{String(gi + 1).padStart(2, '0')}</span>
                <h2 id={`g-${g.id}`} className="text-lg font-semibold tracking-tight text-ink">{g.title}</h2>
                <span className="text-xs text-ink-3">{items.length} models</span>
              </div>
              <p className="mb-4 max-w-3xl text-sm text-ink-2">{g.blurb}</p>
              <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {items.map((m) => (
                  <li key={m.id}>
                    <Link to={modelHref(m.id)} className="card group flex h-full flex-col p-4 transition-[border-color,transform] hover:-translate-y-0.5 hover:border-accent/60">
                      <h3 className="font-semibold leading-snug text-ink group-hover:text-accent-ink">{m.name}</h3>
                      <p className="mt-1 flex-1 text-sm leading-relaxed text-ink-2"><Inline text={m.oneLine} /></p>
                      <span className="mt-3 flex items-center gap-1 text-xs font-medium text-accent-ink">Open the method<Icon name="arrowRight" size={13} /></span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )
        })}
      </div>
    </div>
  )
}

function Block({ title, children, className = '' }: { title: string; children: ReactNode; className?: string }) {
  return (
    <section className={className}>
      <h2 className="mb-2 text-xs font-semibold uppercase tracking-[0.07em] text-ink-3">{title}</h2>
      {children}
    </section>
  )
}

function ModelDetail({ model }: { model: MentalModel }) {
  const group = thinkingGroups.find((g) => g.id === model.group)
  const i = mentalModels.indexOf(model)
  const prev = mentalModels[i - 1]
  const next = mentalModels[i + 1]
  const siblings = useMemo(() => mentalModels.filter((m) => m.group === model.group && m.id !== model.id), [model])
  const titleOf = (sid: string) => storyEntries.find((e) => e.id === sid)?.title ?? sid

  return (
    <div className="mx-auto max-w-3xl">
      <p className="mb-1.5 flex flex-wrap items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.07em] text-ink-3">
        <Link to="/thinking" className="hover:text-accent-ink">Thinking toolkit</Link>
        <span aria-hidden>/</span>
        <Link to={`/thinking#${model.group}`} className="hover:text-accent-ink">{group?.title ?? model.group}</Link>
      </p>
      <h1 className="text-[1.75rem] font-semibold leading-tight tracking-tight text-ink sm:text-[2rem]">{model.name}</h1>
      <p className="mt-2 text-lg leading-relaxed text-ink-2"><Inline text={model.oneLine} /></p>

      <div className="mt-6 space-y-8">
        <Block title="The idea"><Markdown text={model.idea} /></Block>

        <div className="grid gap-6 sm:grid-cols-2">
          <Block title="When to reach for it">
            <ul className="space-y-1.5">
              {model.whenToUse.map((w, k) => <li key={k} className="flex gap-2.5 text-[0.95rem] text-ink-2"><span aria-hidden className="text-accent-ink">→</span><span className="min-w-0"><Inline text={w} /></span></li>)}
            </ul>
          </Block>
          <Block title="How to apply it">
            <ol className="space-y-2">
              {model.howTo.map((h, k) => (
                <li key={k} className="flex gap-2.5 text-[0.95rem] text-ink-2">
                  <span aria-hidden className="mt-px flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-accent-soft font-mono text-[0.7rem] font-semibold text-accent-ink">{k + 1}</span>
                  <span className="min-w-0"><Inline text={h} /></span>
                </li>
              ))}
            </ol>
          </Block>
        </div>

        <Block title="Worked example">
          <div className="card border-l-[3px] border-l-accent px-5 py-3"><Markdown text={model.example} /></div>
        </Block>

        <Block title="Where it misleads">
          <ul className="space-y-1.5">
            {model.pitfalls.map((p, k) => <li key={k} className="flex gap-2.5 text-[0.95rem] text-ink-2"><Icon name="warn" size={16} className="mt-[0.2rem] text-warn" /><span className="min-w-0"><Inline text={p} /></span></li>)}
          </ul>
        </Block>

        {(model.see.length > 0 || model.lessons.length > 0) && (
          <Block title="See it used">
            <ul className="grid gap-2 sm:grid-cols-2">
              {model.see.filter((r) => availableStories.has(r.story)).map((r) => (
                <li key={`${r.story}-${r.step ?? 'all'}`}>
                  <Link to={`/stories/${r.story}${r.step ? `?step=${r.step + 1}` : ''}`} className="group flex h-full items-start gap-2.5 rounded-xl border border-line bg-surface p-3 hover:border-accent/60">
                    <Icon name="stories" size={16} className="mt-0.5 text-ink-3 group-hover:text-accent-ink" />
                    <span className="min-w-0">
                      <span className="block text-sm font-medium leading-snug text-ink group-hover:text-accent-ink">{titleOf(r.story)}</span>
                      <span className="text-xs text-ink-3">Story{r.step !== undefined ? ` · step ${r.step + 1}` : ''}</span>
                    </span>
                  </Link>
                </li>
              ))}
              {model.lessons.map((lid) => {
                const l = lessonIndex[lid]
                return (
                  <li key={lid}>
                    <Link to={`/lesson/${lid}`} className="group flex h-full items-start gap-2.5 rounded-xl border border-line bg-surface p-3 hover:border-accent/60">
                      <Icon name="book" size={16} className="mt-0.5 text-ink-3 group-hover:text-accent-ink" />
                      <span className="min-w-0">
                        <span className="block text-sm font-medium leading-snug text-ink group-hover:text-accent-ink">{l?.title ?? lid}</span>
                        <span className="text-xs text-ink-3">Lesson{l ? ` · ${l.minutes} min` : ''}</span>
                      </span>
                    </Link>
                  </li>
                )
              })}
            </ul>
          </Block>
        )}

        {siblings.length > 0 && (
          <Block title={`More in ${group?.title ?? 'this group'}`}>
            <div className="flex flex-wrap gap-1.5">{siblings.map((s) => <ModelChip key={s.id} id={s.id} />)}</div>
          </Block>
        )}
      </div>

      <nav aria-label="Other models" className="mt-10 grid gap-3 border-t border-line pt-6 sm:grid-cols-2">
        {prev ? (
          <Link to={modelHref(prev.id)} className="card p-4 hover:border-accent">
            <span className="flex items-center gap-1 text-xs text-ink-3"><Icon name="arrowLeft" size={13} />Previous model</span>
            <span className="mt-0.5 block font-semibold text-ink">{prev.name}</span>
          </Link>
        ) : <span />}
        {next && (
          <Link to={modelHref(next.id)} className="card p-4 text-right hover:border-accent">
            <span className="flex items-center justify-end gap-1 text-xs text-ink-3">Next model<Icon name="arrowRight" size={13} /></span>
            <span className="mt-0.5 block font-semibold text-ink">{next.name}</span>
          </Link>
        )}
      </nav>
      <p className="mt-4 text-center"><Pill><Link to="/thinking" className="hover:text-accent-ink">All {mentalModels.length} models</Link></Pill></p>
    </div>
  )
}
