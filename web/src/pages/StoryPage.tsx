/**
 * One story: a step player with an animated isometric scene. The step lives in the URL
 * (?step=3, 1-based) so any step can be linked. Text on the left, scene on the right on wide
 * screens; scene first, text below on narrow ones.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import type { Story, StoryStep } from '../types/story.ts'
import { storyEntries, storyParts } from '../content/stories/catalog.ts'
import { availableStories, loadStory } from '../content/stories/load.ts'
import { lessonIndex } from '../content/catalog.ts'
import { useProgress } from '../store/progress.ts'
import { Markdown, Inline } from '../components/Markdown.tsx'
import { CodeBlock } from '../components/CodeBlock.tsx'
import { Callout, Empty, Pill, cx } from '../components/ui.tsx'
import { Icon } from '../components/icons.tsx'
import { FidelityBadge, useReducedMotion } from '../viz/kit.tsx'
import { SceneStage } from '../viz/scene/SceneStage.tsx'
import { MetricStrip, PacketLegend, PlayerControls, StepRail } from '../viz/scene/Player.tsx'
import { chapterMeta, useStoryKeys } from '../viz/scene/chapters.ts'
import { ThinkingGuide } from '../components/ThinkingGuide.tsx'

const levelLabel = { beginner: 'Beginner', intermediate: 'Intermediate', advanced: 'Advanced' } as const

export default function StoryPage() {
  const { id = '' } = useParams()
  const [loaded, setLoaded] = useState<{ id: string; story: Story | null } | undefined>(undefined)
  useEffect(() => {
    let live = true
    loadStory(id).then((s) => { if (live) setLoaded({ id, story: s ?? null }) }, () => { if (live) setLoaded({ id, story: null }) })
    return () => { live = false }
  }, [id])
  const story = loaded?.id === id ? loaded.story : undefined
  useEffect(() => {
    const e = storyEntries.find((x) => x.id === id)
    if (e) document.title = `${e.title} · Stories`
  }, [id])

  if (story === undefined) {
    // the same frame as the loaded page (width, header, rail, two columns), so nothing jumps when it arrives
    return (
      <div className="mx-auto max-w-[88rem] space-y-5" aria-busy="true" aria-label="Loading story">
        <div className="h-[6.5rem] animate-pulse rounded-xl bg-surface-2" />
        <div className="h-[3.75rem] animate-pulse rounded-xl bg-surface-2" />
        <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,38fr)_minmax(0,62fr)]">
          <div className="order-1 aspect-[4/3] min-h-[260px] animate-pulse rounded-2xl bg-surface-2 sm:aspect-[16/10] lg:order-2" />
          <div className="order-2 h-64 animate-pulse rounded-xl bg-surface-2 lg:order-1" />
        </div>
      </div>
    )
  }
  if (story === null) {
    return (
      <div className="mx-auto max-w-3xl">
        <Empty title="This story is not written yet">
          <Link to="/stories" className="text-accent-ink hover:underline">Back to all stories</Link>
        </Empty>
      </div>
    )
  }
  return <StoryView key={story.id} story={story} />
}

const prefersReduced = () =>
  window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || document.documentElement.classList.contains('reduce-motion')

/** Space the sticky app header takes at the top of the window (the stage sticks at top-20 = 5rem). */
const headerSpace = () => parseFloat(getComputedStyle(document.documentElement).fontSize || '16') * 5

function StoryView({ story }: { story: Story }) {
  const n = story.steps.length
  const [params, setParams] = useSearchParams()
  const rawStep = params.get('step')
  const raw = parseInt(rawStep ?? '1', 10)
  const index = Math.max(0, Math.min(n - 1, (Number.isFinite(raw) ? raw : 1) - 1))
  const step = story.steps[index]
  const prevStep: StoryStep | undefined = story.steps[index - 1]
  const reduced = useReducedMotion()
  const [paused, setPaused] = useState(false)
  const [speed, setSpeed] = useState(1)
  const visitStory = useProgress((s) => s.visitStory)
  const completeStory = useProgress((s) => s.completeStory)
  const done = useProgress((s) => !!s.storiesDone?.[story.id]?.completedAt)

  // the latest step, also between a key press and the re-render it causes
  const at = useRef(index)
  useLayoutEffect(() => { at.current = index }, [index])
  // set when a step change came from a control far from the scene (bottom nav, goals):
  // the new step's heading takes focus so keyboard and screen-reader users land on it
  const focusHeading = useRef(false)
  const go = useCallback((i: number, focus = false) => {
    const to = Math.max(0, Math.min(n - 1, i))
    if (to === at.current) return
    at.current = to
    focusHeading.current = focus
    setParams((p) => { const q = new URLSearchParams(p); if (to === 0) q.delete('step'); else q.set('step', String(to + 1)); return q }, { replace: true })
  }, [n, setParams])

  // a hand-typed ?step=99, ?step=0 or ?step=abc shows the nearest real step; make the URL say so
  useEffect(() => {
    if (rawStep === null) return
    const want = index === 0 ? null : String(index + 1)
    if (rawStep !== want) setParams((p) => { const q = new URLSearchParams(p); if (want) q.set('step', want); else q.delete('step'); return q }, { replace: true })
  }, [rawStep, index, setParams])

  useEffect(() => { visitStory(story.id, index) }, [story.id, index, visitStory])
  useEffect(() => { if (index === n - 1) completeStory(story.id) }, [index, n, story.id, completeStory])

  useStoryKeys({ prev: () => go(at.current - 1), next: () => go(at.current + 1), first: () => go(0), last: () => go(n - 1), togglePause: () => setPaused((p) => !p) })

  const part = storyParts.find((p) => p.id === story.part)
  const order = useMemo(() => storyEntries.filter((e) => availableStories.has(e.id)), [])
  const pos = order.findIndex((e) => e.id === story.id)
  const prevStory = pos > 0 ? order[pos - 1] : undefined
  const nextStory = pos >= 0 ? order[pos + 1] : undefined
  const ch = chapterMeta[step.chapter]
  // Predict first: the step's text stays de-emphasised until revealed. Any step change (keys,
  // rail, back button) resets it, adjusted during render rather than in an effect.
  const [revealed, setRevealed] = useState(false)
  const [revealedFor, setRevealedFor] = useState(index)
  if (revealedFor !== index) { setRevealedFor(index); setRevealed(false) }
  const predicting = !!step.predict && !revealed
  const answer = useRef<HTMLDivElement>(null)
  const focusAnswer = useRef(false)
  const reveal = useCallback(() => { focusAnswer.current = true; setRevealed(true) }, [])
  useEffect(() => {
    if (!predicting) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' || e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented || e.isComposing) return
      const t = e.target instanceof HTMLElement ? e.target : document.body
      // focused controls keep Enter for themselves
      if (/^(INPUT|TEXTAREA|SELECT|BUTTON|A|SUMMARY)$/.test(t.tagName) || t.isContentEditable || t.closest('[role="button"],[role="dialog"]')) return
      if (document.querySelector('[role="dialog"]')) return
      e.preventDefault()
      reveal()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [predicting, reveal])
  // the "Show me" button disappears on reveal; hand focus to the explanation it uncovered
  useEffect(() => {
    if (!revealed || !focusAnswer.current) return
    focusAnswer.current = false
    answer.current?.focus({ preventScroll: true })
  }, [revealed])

  // Step changes: the text box glides from the old height to the new one (content below never
  // jumps), the reader is brought back to the top of the new step if they had scrolled past it,
  // and focus moves to its heading when asked.
  const textBox = useRef<HTMLDivElement>(null)
  const textCol = useRef<HTMLDivElement>(null)
  const sceneCol = useRef<HTMLElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const picture = useRef<HTMLDivElement>(null)
  const settledH = useRef(0)
  const firstStep = useRef(true)
  useEffect(() => {
    const box = textBox.current
    if (!box) return
    const ro = new ResizeObserver(() => { if (!box.style.height) settledH.current = box.getBoundingClientRect().height })
    ro.observe(box)
    return () => ro.disconnect()
  }, [])
  useLayoutEffect(() => {
    if (firstStep.current) { firstStep.current = false; return }
    const box = textBox.current
    const motion = !prefersReduced()
    if (box) {
      const animating = !!box.style.height
      const from = animating ? box.getBoundingClientRect().height : settledH.current
      box.style.transition = 'none'
      box.style.height = ''
      box.style.overflow = ''
      const to = box.getBoundingClientRect().height
      if (motion && from > 0 && Math.abs(from - to) > 4) {
        box.style.height = `${from}px`
        box.style.overflow = 'clip'
        void box.offsetHeight // commit the start height before transitioning
        box.style.transition = 'height 280ms cubic-bezier(0.4, 0, 0.2, 1)'
        box.style.height = `${to}px`
        const end = () => { box.style.transition = ''; box.style.height = ''; box.style.overflow = ''; settledH.current = box.getBoundingClientRect().height }
        const timer = window.setTimeout(end, 340)
        box.addEventListener('transitionend', (e) => { if (e.target === box) { window.clearTimeout(timer); end() } }, { once: true })
      } else {
        settledH.current = to
      }
    }
    // On wide screens the scene is sticky, so bring back the top of the new text if the reader
    // had scrolled past it. On narrow ones the scene sits above the text: bring it back when
    // most of the picture is out of sight, so the change is seen.
    const space = headerSpace()
    const wide = window.matchMedia('(min-width: 1024px)').matches
    const target = wide ? textCol.current : sceneCol.current
    const pic = picture.current?.getBoundingClientRect()
    const hidden = wide ? (target?.getBoundingClientRect().top ?? space) < space - 8 : !!pic && pic.top + pic.height / 2 < space
    if (target && hidden) window.scrollTo({ top: Math.max(0, window.scrollY + target.getBoundingClientRect().top - space), behavior: motion ? 'smooth' : 'instant' })
    if (focusHeading.current) { focusHeading.current = false; heading.current?.focus({ preventScroll: true }) }
  }, [index])

  return (
    <div className="mx-auto max-w-[88rem] space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <p className="mb-1.5 flex flex-wrap items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.07em] text-ink-3">
            <Link to="/stories" className="hover:text-accent-ink">Stories</Link>
            <span aria-hidden>/</span>
            <Link to={`/stories#${story.part}`} className="hover:text-accent-ink">{part?.title ?? story.part}</Link>
          </p>
          <h1 className="text-[1.75rem] font-semibold leading-tight tracking-tight text-ink sm:text-[2rem]">{story.title}</h1>
          <p className="mt-1.5 max-w-3xl text-[0.9375rem] leading-relaxed text-ink-2">{story.summary}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Pill>{levelLabel[story.level]}</Pill>
          <Pill><Icon name="review" size={12} />{story.minutes} min</Pill>
          <Pill>{n} steps</Pill>
          {done && <Pill tone="ok"><Icon name="check" size={12} />Completed</Pill>}
        </div>
      </header>

      <StepRail steps={story.steps} index={index} onPick={go} />

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,38fr)_minmax(0,62fr)]">
        {/* scene: first on narrow screens, right column on wide ones, where it sticks below the
            app header and never grows past the window (the picture gives up height first) */}
        <section ref={sceneCol} aria-label="Scene" className="order-1 flex scroll-mt-20 flex-col gap-2.5 lg:sticky lg:top-20 lg:order-2 lg:max-h-[calc(100dvh-6rem)]">
          <MetricStrip metrics={story.metrics} values={step.metrics} prev={prevStep?.metrics} reduced={reduced} since={prevStep ? index : undefined} />
          <div ref={picture} className="aspect-[4/3] max-h-[70vh] min-h-[260px] w-full overflow-hidden rounded-2xl border border-line shadow-card sm:aspect-[16/10] lg:max-h-none lg:min-h-[17rem]">
            <SceneStage scene={step.scene} paused={paused} speed={speed} label={`Step ${index + 1}: ${step.title}`} className="h-full w-full" />
          </div>
          <PlayerControls index={index} count={n} onPrev={() => go(index - 1)} onNext={() => go(index + 1)} paused={paused} onTogglePause={() => setPaused((p) => !p)} speed={speed} onSpeed={setSpeed} reduced={reduced} label={step.title} />
          <PacketLegend legend={story.legend} />
        </section>

        <div ref={textCol} className="order-2 min-w-0 scroll-mt-20 lg:order-1">
          <div ref={textBox}>
            <article key={index} className="sc-text sc-step-enter" aria-labelledby="step-h">
              <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.08em]" style={{ color: ch.color }}>
                <span aria-hidden className="h-2 w-2 shrink-0 rounded-full" style={{ background: ch.color }} />
                {ch.label} · step {index + 1} of {n}
              </p>
              <h2 id="step-h" ref={heading} tabIndex={-1} className="mt-1.5 text-[1.375rem] font-semibold leading-snug tracking-tight text-ink focus:outline-none">{step.title}</h2>
              {step.predict && <PredictCard predict={step.predict} revealed={!predicting} onReveal={reveal} />}
              <div
                ref={answer}
                tabIndex={step.predict ? -1 : undefined}
                className={cx('transition-[opacity,filter] duration-300 focus:outline-none motion-reduce:transition-none', predicting && 'pointer-events-none select-none opacity-35 blur-[3px] motion-reduce:blur-[2px]')}
                aria-hidden={predicting || undefined}
                inert={predicting || undefined}
              >
                <div className="mt-2">
                  {step.body.map((p, i) => <Markdown key={i} text={p} className="[&+&]:mt-3" />)}
                </div>
                {step.callout && (
                  <Callout tone={step.callout.kind === 'insight' ? 'key' : step.callout.kind} title={step.callout.kind === 'insight' ? 'Insight' : undefined} className="mt-4 text-[0.95rem] leading-relaxed">
                    <Inline text={step.callout.text} />
                  </Callout>
                )}
                {step.changes && step.changes.length > 0 && <Changes lines={step.changes} />}
                {step.go && (
                  <figure className="mt-5 min-w-0">
                    <CodeBlock code={step.go.code} title="Go" compact />
                    <figcaption className="mt-2 text-sm leading-relaxed text-ink-2">
                      <Inline text={step.go.caption} />
                      {step.go.lesson && (
                        <Link to={`/lesson/${step.go.lesson}`} className="mt-1.5 flex items-center gap-1 font-medium text-accent-ink hover:underline">
                          <Icon name="play" size={13} />Run it for real: {lessonIndex[step.go.lesson]?.title ?? step.go.lesson}
                        </Link>
                      )}
                    </figcaption>
                  </figure>
                )}
              </div>
              {index === n - 1 && (
                <div className="mt-6 rounded-xl border border-ok/40 bg-ok/5 p-4">
                  <p className="flex items-center gap-2 font-semibold text-ink"><Icon name="check" size={16} className="text-ok" />Story complete</p>
                  <p className="mt-1 text-sm text-ink-2">Go deeper below, or carry on with the next story.</p>
                  {nextStory && <Link to={`/stories/${nextStory.id}`} className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-accent px-3.5 py-2 text-sm font-semibold text-on-accent hover:bg-accent/90">Next: {nextStory.title}<Icon name="arrowRight" size={15} /></Link>}
                </div>
              )}
            </article>
          </div>
          {/* the step buttons again where the text ends, so nobody has to scroll back up to the scene */}
          <nav aria-label="Previous and next step" className="mt-6 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-4">
            {index > 0 ? (
              <button type="button" onClick={() => go(index - 1, true)} className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line bg-surface px-3 text-sm font-medium text-ink-2 hover:border-ink-3/50 hover:text-ink">
                <Icon name="arrowLeft" size={15} />Back
              </button>
            ) : <span />}
            {index < n - 1 && (
              <button type="button" onClick={() => go(index + 1, true)} className="inline-flex h-9 min-w-0 max-w-full items-center gap-1.5 rounded-lg bg-accent px-3.5 text-sm font-semibold text-on-accent hover:bg-accent/90">
                <span className="truncate">Next: {story.steps[index + 1].short}</span><Icon name="arrowRight" size={15} className="shrink-0" />
              </button>
            )}
          </nav>
          <p className="mt-4 hidden text-xs text-ink-3 lg:block">Keys: ← → (or k j) step · Space pause · Home / End first or last step</p>
        </div>
      </div>

      <div className="grid gap-4 pt-2 lg:grid-cols-[minmax(0,38fr)_minmax(0,62fr)]">
        <section className="card p-5">
          <h2 className="text-xs font-semibold uppercase tracking-[0.07em] text-ink-3">What you will understand</h2>
          <ul className="mt-2.5 space-y-1">
            {story.goals.map((g) => {
              const reached = index >= g.step
              return (
                <li key={g.text}>
                  <button type="button" onClick={() => go(g.step, true)} className={cx('flex w-full items-start gap-2.5 rounded-lg px-2 py-1.5 text-left text-sm transition-colors hover:bg-surface-2', index === g.step && 'bg-surface-2/70')}>
                    <span className={cx('mt-0.5 flex h-[1.125rem] w-[1.125rem] shrink-0 items-center justify-center rounded-full border-[1.5px] transition-colors', reached ? 'border-ok bg-ok text-on-accent' : 'border-ink-3/60')}>
                      <Icon name="check" size={11} className={cx('[stroke-width:3] transition-opacity', !reached && 'opacity-0')} />
                    </span>
                    <span className="min-w-0 flex-1 text-ink-2">{g.text}<span className="sr-only">{reached ? ' (reached)' : ''}</span></span>
                    <span className="shrink-0 font-mono text-xs tabular-nums text-ink-3">step {g.step + 1}</span>
                  </button>
                </li>
              )
            })}
          </ul>
          <div className="mt-4 border-t border-line pt-3">
            <FidelityBadge fidelity="model" note={story.modelNote} />
            <p className="mt-1.5 text-xs leading-relaxed text-ink-3">{story.modelNote}</p>
          </div>
        </section>

        <section className={cx('card p-5 transition-shadow', index === n - 1 && 'ring-2 ring-accent/40')}>
          <h2 className="text-xs font-semibold uppercase tracking-[0.07em] text-ink-3">Go deeper</h2>
          <div className="mt-2 text-[0.95rem]"><Markdown text={story.goTakeaway} className="text-[0.95rem]" /></div>
          <ul className="mt-4 grid gap-2 sm:grid-cols-2">
            {story.lessons.map((lid) => {
              const l = lessonIndex[lid]
              return (
                <li key={lid} className="min-w-0">
                  <Link to={`/lesson/${lid}`} className="group flex h-full items-start gap-2.5 rounded-xl border border-line bg-surface p-3 transition-colors hover:border-accent/60">
                    <Icon name="book" size={16} className="mt-0.5 shrink-0 text-ink-3 group-hover:text-accent-ink" />
                    <span className="min-w-0">
                      <span className="block text-sm font-medium leading-snug text-ink [overflow-wrap:anywhere] group-hover:text-accent-ink">{l?.title ?? lid}</span>
                      {l && <span className="text-xs text-ink-3">Lesson · {l.minutes} min · runs real Go</span>}
                    </span>
                  </Link>
                </li>
              )
            })}
          </ul>
        </section>
      </div>

      {story.thinking && (
        <section aria-labelledby="think-h" className="pt-2">
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <h2 id="think-h" className="flex items-center gap-2 text-lg font-semibold tracking-tight text-ink"><Icon name="brain" size={18} className="text-accent-ink" />Think like an engineer</h2>
            <Link to="/thinking" className="text-sm text-accent-ink hover:underline">Open the Thinking toolkit →</Link>
          </div>
          <p className="-mt-1 mb-3 max-w-3xl text-sm text-ink-2">The reasoning behind this story, reusable on any system. Try the questions on a service you know.</p>
          <ThinkingGuide guide={story.thinking} />
        </section>
      )}

      <nav aria-label="More stories" className="grid grid-cols-2 items-stretch gap-3 border-t border-line pt-4 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
        {prevStory ? (
          <Link to={`/stories/${prevStory.id}`} className="group min-w-0 rounded-xl px-3 py-2 hover:bg-surface-2">
            <span className="flex items-center gap-1 text-xs text-ink-3"><Icon name="arrowLeft" size={13} />Previous story</span>
            <span className="line-clamp-2 font-medium text-ink group-hover:text-accent-ink">{prevStory.title}</span>
          </Link>
        ) : <span />}
        <Link to="/stories" className="order-last col-span-2 justify-self-center self-center rounded-lg px-2 py-1 text-sm text-ink-3 hover:text-accent-ink sm:order-none sm:col-span-1">All stories</Link>
        {nextStory ? (
          <Link to={`/stories/${nextStory.id}`} className="group min-w-0 rounded-xl px-3 py-2 text-right hover:bg-surface-2">
            <span className="flex items-center justify-end gap-1 text-xs text-ink-3">Next story<Icon name="arrowRight" size={13} /></span>
            <span className="line-clamp-2 font-medium text-ink group-hover:text-accent-ink">{nextStory.title}</span>
          </Link>
        ) : <span />}
      </nav>
    </div>
  )
}

/**
 * The predict-first prompt. Revealing keeps the card's size and place (only its words and the
 * button row change), so the explanation under it does not jump up when it unblurs.
 */
function PredictCard({ predict, revealed, onReveal }: { predict: NonNullable<StoryStep['predict']>; revealed: boolean; onReveal: () => void }) {
  return (
    <div className={cx('mt-3 rounded-xl border px-4 py-3 transition-colors duration-300', revealed ? 'border-line bg-surface-2/50' : 'border-accent/40 bg-accent-soft/40')} role="group" aria-label={revealed ? 'Check your prediction' : 'Predict first'}>
      <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.07em] text-accent-ink"><Icon name="target" size={14} />{revealed ? 'Check your prediction' : 'Predict first'}</p>
      <p className={cx('mt-1 text-[0.98rem] font-medium leading-snug', revealed ? 'text-ink-2' : 'text-ink')}><Inline text={predict.question} /></p>
      {predict.hint && (
        <details className="mt-1.5 text-sm text-ink-2">
          <summary className="cursor-pointer text-ink-3 hover:text-accent-ink">Need a hint?</summary>
          <p className="mt-1"><Inline text={predict.hint} /></p>
        </details>
      )}
      {/* both rows share one grid cell, so the card is as tall before revealing as after */}
      <div className="mt-2.5 grid">
        <div className={cx('col-start-1 row-start-1 flex min-h-8 flex-wrap items-center gap-2', revealed && 'invisible')}>
          <button type="button" onClick={onReveal} tabIndex={revealed ? -1 : undefined} className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-accent px-3 text-[0.8125rem] font-semibold text-on-accent hover:bg-accent/90">
            <Icon name="eye" size={14} />Show me
          </button>
          <span className="text-xs text-ink-3">Think of your answer first, then press <kbd className="rounded border border-line bg-surface px-1 py-px text-[0.6875rem]">Enter</kbd>. The scene is already running.</span>
          <span className="sr-only">The explanation after this prompt stays hidden until you choose Show me.</span>
        </div>
        <p className={cx('col-start-1 row-start-1 flex items-center gap-1.5 text-sm text-ink-3', !revealed && 'invisible')}>
          <Icon name="eye" size={14} className="shrink-0" />The answer is below. Did it match what you expected?
        </p>
      </div>
    </div>
  )
}

function Changes({ lines }: { lines: string[] }) {
  return (
    <div className="mt-4">
      <h3 className="text-xs font-semibold uppercase tracking-[0.07em] text-ink-3">What changed</h3>
      <ul className="mt-1.5 space-y-1">
        {lines.map((c) => {
          const m = /^([+~−-])\s*(.*)$/.exec(c)
          const sign = m?.[1] ?? '~'
          const text = m ? m[2] : c
          const kind = sign === '+' ? { g: '+', cls: 'border-ok/40 bg-ok/10 text-ok', sr: 'Added' } : sign === '~' ? { g: '~', cls: 'border-warn/40 bg-warn/10 text-warn', sr: 'Changed' } : { g: '−', cls: 'border-err/40 bg-err/10 text-err', sr: 'Removed' }
          return (
            <li key={c} className="flex items-start gap-2 text-sm text-ink-2">
              <span aria-hidden className={cx('mt-px flex h-5 w-5 shrink-0 items-center justify-center rounded border font-mono text-xs font-bold', kind.cls)}>{kind.g}</span>
              <span className="sr-only">{kind.sr}:</span>
              <span className="min-w-0"><Inline text={text} /></span>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
