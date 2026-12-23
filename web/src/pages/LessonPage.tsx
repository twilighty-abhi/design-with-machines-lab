import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useParams } from 'react-router-dom'
import type { Lesson } from '../types/content.ts'
import { useProgress } from '../store/progress.ts'
import { flatById, neighbors, type FlatLesson } from '../lib/course.ts'
import { completionState } from '../lib/stats.ts'
import { useLessonState } from '../lib/useLesson.ts'
import { Markdown } from '../components/Markdown.tsx'
import { CodeBlock } from '../components/CodeBlock.tsx'
import { Playground } from '../components/Playground.tsx'
import { Quiz } from '../components/Quiz.tsx'
import { ExerciseCard } from '../components/ExerciseCard.tsx'
import { Viz } from '../viz/index.tsx'
import { Eyebrow, Empty, ButtonLink } from '../components/ui.tsx'
import { useGlossary } from '../lib/glossary.ts'

type SectionDef = [id: string, label: string]

/** Sections present for a lesson, in teaching order (Go lessons follow spec 01 §7, SD lessons spec 02 §10). */
function sectionsFor(l: Lesson, sd: boolean): SectionDef[] {
  const out: SectionDef[] = [
    ['intro', sd ? 'Intuition' : 'The concept'],
    ['analogy', 'An analogy'],
    ['visual', 'See it'],
    ['internals', sd ? 'Technical fundamentals' : 'How Go implements it'],
  ]
  if (l.architecture) out.push(['architecture', 'Architecture'])
  if (l.tradeoffs) out.push(['tradeoffs', 'Trade-offs'])
  out.push(['example', sd ? 'Implement it in Go' : 'Code example & playground'], ['walkthrough', 'Step by step'])
  if (l.failureExperiment) out.push(['failure', 'Failure experiment'])
  if (l.production) out.push(['production', 'In production'])
  out.push(['mistakes', 'Common mistakes'], ['practices', 'Best practices'], ['quiz', 'Knowledge check'], ['exercise', l.exercises.length > 1 ? 'Exercises' : 'Exercise'])
  if (l.realWorld) out.push(['realworld', 'Real-world examples'])
  if (l.goConnection) out.push(['goconnection', 'Connect to Go'])
  out.push(['summary', 'Summary'], ['reading', 'Further reading'])
  return out
}

/** Counts focused time: tab visible and input within the last 2 minutes. */
function useActiveTime(id: string) {
  const addTime = useProgress((s) => s.addTime)
  useEffect(() => {
    let last = Date.now()
    let lastInput = Date.now()
    const bump = () => { lastInput = Date.now() }
    const evs = ['keydown', 'mousemove', 'mousedown', 'scroll', 'touchstart'] as const
    evs.forEach((e) => window.addEventListener(e, bump, { passive: true }))
    const iv = window.setInterval(() => {
      const now = Date.now()
      if (document.visibilityState === 'visible' && now - lastInput < 120_000) addTime(id, now - last)
      last = now
    }, 15_000)
    return () => { window.clearInterval(iv); evs.forEach((e) => window.removeEventListener(e, bump)) }
  }, [id, addTime])
}

function Section({ id, n, title, children }: { id: string; n: number; title?: string; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={id + '-h'} className="scroll-mt-20">
      <h2 id={id + '-h'} className="mb-3 flex items-baseline gap-3 text-xl font-semibold tracking-tight text-ink">
        <span className="font-mono text-xs font-medium text-ink-3">{String(n).padStart(2, '0')}</span>{title}
      </h2>
      {children}
    </section>
  )
}

function Walkthrough({ lesson }: { lesson: Lesson }) {
  const [i, setI] = useState(0)
  const steps = lesson.walkthrough
  if (!steps.length) return null
  const st = steps[i]
  const mark = Array.from({ length: st.lines[1] - st.lines[0] + 1 }, (_, k) => st.lines[0] + k)
  return (
    <div className="grid gap-3 lg:grid-cols-[1fr_minmax(0,22rem)]">
      <CodeBlock code={lesson.example.code} mark={mark} title={lesson.example.filename ?? 'main.go'} />
      <div className="flex flex-col rounded-xl border border-line bg-surface p-4">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-3">Step {i + 1} of {steps.length} · lines {st.lines[0]}{st.lines[1] !== st.lines[0] && `–${st.lines[1]}`}</p>
        <div className="flex-1" aria-live="polite"><Markdown text={st.text} className="text-[0.95rem]" /></div>
        <div className="mt-3 flex gap-2">
          <button type="button" onClick={() => setI((x) => Math.max(0, x - 1))} disabled={i === 0} className="rounded-md border border-line px-3 py-1 text-sm text-ink-2 disabled:opacity-40">← Prev</button>
          <button type="button" onClick={() => setI((x) => Math.min(steps.length - 1, x + 1))} disabled={i === steps.length - 1} className="rounded-md bg-ink px-3 py-1 text-sm font-medium text-bg disabled:opacity-40">Next →</button>
        </div>
        <div className="mt-3 flex gap-1" aria-hidden>{steps.map((_, k) => <span key={k} className={'h-1 flex-1 rounded-full ' + (k <= i ? 'bg-accent' : 'bg-surface-2')} />)}</div>
      </div>
    </div>
  )
}

function CompletionPanel({ lesson }: { lesson: Lesson }) {
  const lp = useProgress((s) => s.lessons[lesson.id])
  const { completeLesson, uncompleteLesson, setConfidence } = useProgress.getState()
  const c = completionState({ quizCount: lesson.quiz.length, exerciseIds: lesson.exercises.map((e) => e.id) }, lp)
  const [conf, setConf] = useState<number | undefined>(lp?.confidence)
  if (lp?.completedAt)
    return (
      <div className="rounded-xl border border-ok/40 bg-ok/5 p-5">
        <p className="font-semibold text-ok">✓ Lesson complete{lp.skipped && ' (marked as already known)'}</p>
        <p className="mt-1 text-sm text-ink-2">It's scheduled for spaced review. Confidence: {[1, 2, 3, 4, 5].map((n) => (
          <button key={n} type="button" onClick={() => { setConf(n); setConfidence(lesson.id, n) }} aria-pressed={lp.confidence === n} className={'mx-0.5 h-6 w-6 rounded-full border text-xs ' + (lp.confidence === n ? 'border-accent bg-accent text-white dark:text-bg' : 'border-line text-ink-2')}>{n}</button>
        ))}</p>
        <button type="button" onClick={() => uncompleteLesson(lesson.id)} className="mt-2 text-xs text-ink-3 hover:underline">Mark as not complete</button>
      </div>
    )
  return (
    <div className="rounded-xl border border-line bg-surface p-5">
      <p className="font-semibold text-ink">Finish this lesson</p>
      <ul className="mt-2 space-y-1 text-sm">
        <li className={c.quizDone ? 'text-ok' : 'text-ink-2'}>{c.quizDone ? '✓' : '○'} Answer every knowledge-check question ({c.quiz.answered}/{c.quiz.total})</li>
        <li className={c.exercisePassed ? 'text-ok' : 'text-ink-2'}>{c.exercisePassed ? '✓' : '○'} Pass at least one exercise with real Go</li>
      </ul>
      <div className="mt-3">
        <p className="text-sm text-ink-2">How confident do you feel with this topic?</p>
        <div className="mt-1 flex items-center gap-1" role="radiogroup" aria-label="Confidence from 1 (not at all) to 5 (very)">
          {[1, 2, 3, 4, 5].map((n) => (
            <button key={n} type="button" role="radio" aria-checked={conf === n} onClick={() => setConf(n)} className={'h-8 w-8 rounded-full border text-sm ' + (conf === n ? 'border-accent bg-accent text-white dark:text-bg' : 'border-line text-ink-2 hover:bg-surface-2')}>{n}</button>
          ))}
          <span className="ml-2 text-xs text-ink-3">1 = shaky · 5 = solid</span>
        </div>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button type="button" disabled={!c.eligible || !conf} onClick={() => completeLesson(lesson.id, { confidence: conf, quizScore: c.quiz.score })} className="rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-white disabled:opacity-40 dark:text-bg">
          Complete lesson
        </button>
        <button type="button" onClick={() => { if (confirm('Mark this lesson as already known? It counts as complete for navigation but earns no XP and is not scheduled for review.')) completeLesson(lesson.id, { skipped: true }) }} className="text-xs text-ink-3 hover:underline">I already know this</button>
      </div>
      {c.eligible && (c.quiz.score < 0.7 || (conf ?? 5) <= 2) && <p className="mt-2 text-xs text-warn">First-try quiz score {Math.round(c.quiz.score * 100)}%{conf && conf <= 2 ? ' and low confidence' : ''}: this lesson will be flagged for revision and reviewed tomorrow.</p>}
    </div>
  )
}

function LessonNav({ f }: { f: FlatLesson }) {
  const { prev, next } = neighbors(f.meta.id)
  return (
    <nav aria-label="Lesson navigation" className="mt-10 grid gap-3 border-t border-line pt-6 sm:grid-cols-2">
      {prev ? <Link to={`/lesson/${prev.meta.id}`} className="rounded-xl border border-line p-4 hover:border-accent"><span className="text-xs text-ink-3">← Previous</span><span className="block text-sm font-medium text-ink">{prev.meta.title}</span></Link> : <span />}
      {next && <Link to={`/lesson/${next.meta.id}`} className="rounded-xl border border-line p-4 text-right hover:border-accent"><span className="text-xs text-ink-3">Next →{next.meta.status === 'planned' && ' (planned)'}</span><span className="block text-sm font-medium text-ink">{next.meta.title}</span></Link>}
    </nav>
  )
}

function PlannedLesson({ f }: { f: FlatLesson }) {
  return (
    <div className="mx-auto max-w-3xl">
      <p className="text-sm text-ink-3"><Link to={`/roadmap?track=${f.level.track ?? 'go'}`} className="hover:underline">Roadmap</Link> / {f.level.id.toUpperCase()} · {f.level.title} / {f.module.title}</p>
      <h1 className="mt-2 text-3xl font-semibold tracking-tight text-ink">{f.meta.title}</h1>
      <p className="mt-2 inline-block rounded-full border border-dashed border-line px-2.5 py-0.5 text-xs text-ink-3">Planned — this lesson's content has not been written yet</p>
      <p className="mt-4 text-ink-2">{f.meta.summary}</p>
      <div className="mt-6 rounded-xl border border-line bg-surface p-5">
        <Eyebrow>Module: {f.module.title}</Eyebrow>
        <p className="text-sm text-ink-2">{f.module.summary}</p>
        <div className="mt-3 flex flex-wrap gap-1.5">{f.module.concepts.map((c) => <span key={c} className="rounded-md bg-surface-2 px-2 py-0.5 text-xs text-ink-2">{c}</span>)}</div>
        {f.level.contentPlan && <details className="mt-4"><summary className="cursor-pointer text-sm font-medium text-ink">How this level will be taught</summary><Markdown text={f.level.contentPlan} className="mt-2 text-sm" /></details>}
      </div>
      <p className="mt-6 text-sm text-ink-3">Meanwhile, the official resources cover this topic: <a className="text-accent hover:underline" href="https://go.dev/doc/" target="_blank" rel="noreferrer">go.dev/doc ↗</a> · <a className="text-accent hover:underline" href="https://go.dev/ref/spec" target="_blank" rel="noreferrer">language spec ↗</a> · <a className="text-accent hover:underline" href="https://gobyexample.com/" target="_blank" rel="noreferrer">Go by Example ↗</a></p>
      <LessonNav f={f} />
    </div>
  )
}

function Toc({ active, sections }: { active: string; sections: SectionDef[] }) {
  return (
    <nav aria-label="On this page" className="sticky top-20 hidden w-48 shrink-0 self-start xl:block">
      <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-ink-3">On this page</p>
      <ul className="space-y-0.5 border-l border-line">
        {sections.map(([id, label]) => (
          <li key={id}><a href={`#${id}`} className={'-ml-px block border-l py-0.5 pl-3 text-xs ' + (active === id ? 'border-accent text-ink' : 'border-transparent text-ink-3 hover:text-ink')}>{label}</a></li>
        ))}
      </ul>
    </nav>
  )
}

function useActiveSection(sections: SectionDef[]) {
  const [active, setActive] = useState('intro')
  const key = sections.map((x) => x[0]).join()
  useEffect(() => {
    const obs = new IntersectionObserver((es) => { for (const e of es) if (e.isIntersecting) setActive(e.target.id) }, { rootMargin: '-20% 0px -70% 0px' })
    key.split(',').forEach((id) => { const el = document.getElementById(id); if (el) obs.observe(el) })
    return () => obs.disconnect()
  }, [key])
  return active
}

function FullLesson({ f, lesson }: { f: FlatLesson; lesson: Lesson }) {
  const lp = useProgress((s) => s.lessons[lesson.id])
  const { visitLesson, recordQuiz, toggleBookmark, toggleRevision } = useProgress.getState()
  const sd = f.level.track === 'sd'
  const sections = sectionsFor(lesson, sd)
  const title = (id: string) => sections.find((x) => x[0] === id)?.[1] ?? id
  const active = useActiveSection(sections)
  const scrolled = useRef(false)
  useEffect(() => { visitLesson(lesson.id) }, [lesson.id, visitLesson])
  useActiveTime(lesson.id)
  useEffect(() => {
    if (scrolled.current) return
    scrolled.current = true
    const id = window.location.hash.slice(1)
    if (id) setTimeout(() => document.getElementById(id)?.scrollIntoView({ block: 'start' }), 100)
  }, [])
  const { terms: glossary } = useGlossary()
  // The lesson's own `glossary` field is the single source of its terms; definitions load lazily.
  const terms = glossary?.filter((g) => lesson.glossary?.includes(g.id)) ?? []
  let n = 0
  return (
    <div className="mx-auto flex max-w-6xl gap-10">
      <article className="min-w-0 max-w-3xl flex-1 space-y-12">
        <header>
          <p className="text-sm text-ink-3"><Link to="/roadmap" className="hover:underline">Roadmap</Link> / <Link to={`/roadmap?track=${f.level.track ?? 'go'}#${f.module.id}`} className="hover:underline">{f.level.id.toUpperCase()} · {f.module.title}</Link></p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight text-ink sm:text-4xl">{lesson.title}</h1>
          <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-ink-3">
            <span>~{lesson.minutes} min</span>
            {lesson.skills.map((s) => <span key={s} className="rounded-full bg-surface-2 px-2 py-0.5">{s}</span>)}
            {lp?.completedAt && <span className="rounded-full bg-ok/10 px-2 py-0.5 text-ok">✓ complete</span>}
            <span className="flex-1" />
            <button type="button" onClick={() => toggleBookmark(lesson.id)} aria-pressed={!!lp?.bookmarked} className={'rounded-md border px-2.5 py-1 ' + (lp?.bookmarked ? 'border-accent text-accent' : 'border-line text-ink-2 hover:bg-surface-2')}>{lp?.bookmarked ? '★ Bookmarked' : '☆ Bookmark'}</button>
            <button type="button" onClick={() => toggleRevision(lesson.id)} aria-pressed={!!lp?.needsRevision} className={'rounded-md border px-2.5 py-1 ' + (lp?.needsRevision ? 'border-warn text-warn' : 'border-line text-ink-2 hover:bg-surface-2')}>{lp?.needsRevision ? '↻ Marked for revision' : '↻ Needs revision'}</button>
          </div>
          <div className="mt-5 rounded-xl border border-line bg-surface px-5 py-4">
            <Eyebrow>You will learn to</Eyebrow>
            <ul className="list-disc space-y-0.5 pl-4 text-sm text-ink-2 marker:text-ink-3">{lesson.objectives.map((o) => <li key={o}>{o}</li>)}</ul>
          </div>
        </header>

        <Section id="intro" n={++n} title={title('intro')}><Markdown text={lesson.intro} /></Section>
        <Section id="analogy" n={++n} title="An analogy">
          <div className="rounded-xl border-l-2 border-e-func bg-surface px-5 py-3"><Markdown text={lesson.analogy} /></div>
        </Section>
        <Section id="visual" n={++n} title="See it">
          {lesson.visual ? (<><Viz spec={lesson.visual.spec} /><Markdown text={lesson.visual.caption} className="mt-2 text-sm" /></>) : <p className="text-sm text-ink-3">This concept is best seen in the code example below.</p>}
          {lesson.moreVisuals?.map((v, i) => <div key={i} className="mt-6"><Viz spec={v.spec} /><Markdown text={v.caption} className="mt-2 text-sm" /></div>)}
        </Section>
        <Section id="internals" n={++n} title={title('internals')}>
          <Markdown text={lesson.internals} />
          {lesson.deepDive && (
            <details className="mt-3 rounded-xl border border-line bg-surface px-5 py-3">
              <summary className="cursor-pointer text-sm font-medium text-ink">Go deeper</summary>
              <Markdown text={lesson.deepDive} className="mt-2" />
            </details>
          )}
        </Section>
        {lesson.architecture && (
          <Section id="architecture" n={++n} title="Architecture"><Viz spec={lesson.architecture.spec} /><Markdown text={lesson.architecture.caption} className="mt-2 text-sm" /></Section>
        )}
        {lesson.tradeoffs && (
          <Section id="tradeoffs" n={++n} title="Trade-offs"><div className="rounded-xl border border-line bg-surface px-5 py-3"><Markdown text={lesson.tradeoffs} /></div></Section>
        )}
        <Section id="example" n={++n} title={title('example')}>
          {lesson.example.runnable ? (
            <>
              <p className="mb-2 text-sm text-ink-3">Edit and run it. Your changes are saved; Reset restores the original.</p>
              <Playground initialCode={lesson.example.code} draftKey={`lesson:${lesson.id}`} expectedOutput={lesson.example.nondeterministic ? undefined : lesson.example.expectedOutput} title={lesson.example.filename} race={lesson.example.race} expectRace={lesson.example.expectRace} />
              {lesson.example.nondeterministic && <p className="mt-2 text-xs text-ink-3">This program's output can differ between runs.</p>}
              {lesson.example.race && <p className="mt-2 text-xs text-ink-3">Runs with the race detector on (<code>go run -race</code>).{lesson.example.expectRace ? ' This program races on purpose: expect a DATA RACE report and exit status 66.' : ''}</p>}
            </>
          ) : (
            <>
              <CodeBlock code={lesson.example.code} title={lesson.example.filename} />
              <p className="mt-2 rounded-lg border border-dashed border-line px-3 py-2 text-xs text-ink-3">Not runnable in the sandbox: {lesson.example.notRunnableReason}</p>
            </>
          )}
          {lesson.example.expectedOutput && (
            <details className="mt-2 text-sm"><summary className="cursor-pointer text-xs text-ink-3">Expected output</summary><pre className="mt-1 rounded-lg border border-line bg-surface-2/60 p-2 font-mono text-[13px] text-ink">{lesson.example.expectedOutput}</pre></details>
          )}
        </Section>
        <Section id="walkthrough" n={++n} title="Step by step"><Walkthrough lesson={lesson} /></Section>
        {lesson.failureExperiment && (
          <Section id="failure" n={++n} title="Failure experiment">
            <div className="mb-3 rounded-xl border border-err/30 bg-err/5 px-5 py-3"><Markdown text={lesson.failureExperiment.instructions} /></div>
            {lesson.failureExperiment.spec && <Viz spec={lesson.failureExperiment.spec} />}
          </Section>
        )}
        {lesson.production && <Section id="production" n={++n} title="In production"><Markdown text={lesson.production} /></Section>}
        <Section id="mistakes" n={++n} title="Common mistakes">
          <div className="space-y-4">
            {lesson.mistakes.map((m) => (
              <div key={m.title} className="rounded-xl border border-line bg-surface p-4">
                <h3 className="font-semibold text-ink">{m.title}</h3>
                {(m.wrong || m.right) && (
                  <div className="mt-2 grid gap-2 md:grid-cols-2">
                    {m.wrong && <div><p className="mb-1 text-xs font-medium text-err">✗ Wrong</p><CodeBlock code={m.wrong} compact /></div>}
                    {m.right && <div><p className="mb-1 text-xs font-medium text-ok">✓ Right</p><CodeBlock code={m.right} compact /></div>}
                  </div>
                )}
                <Markdown text={m.explanation} className="mt-2 text-[0.95rem]" />
              </div>
            ))}
          </div>
        </Section>
        <Section id="practices" n={++n} title="Best practices">
          <ul className="space-y-2">{lesson.bestPractices.map((b, i) => <li key={i} className="flex gap-3"><span aria-hidden className="mt-1 text-ok">✓</span><Markdown text={b} className="[&_p]:my-0" /></li>)}</ul>
        </Section>
        <Section id="quiz" n={++n} title="Knowledge check">
          <Quiz questions={lesson.quiz} statuses={lp?.quiz ?? {}} onAnswer={(i, c) => recordQuiz(lesson.id, i, c)} />
        </Section>
        <Section id="exercise" n={++n} title={title('exercise')}>
          <div className="space-y-5">{lesson.exercises.map((ex) => <ExerciseCard key={ex.id} ex={ex} lessonId={lesson.id} />)}</div>
        </Section>
        {lesson.realWorld && <Section id="realworld" n={++n} title="Real-world examples"><Markdown text={lesson.realWorld} /></Section>}
        {lesson.goConnection && (
          <Section id="goconnection" n={++n} title="Connect to Go">
            <div className="rounded-xl border-l-2 border-accent bg-surface px-5 py-3">
              <Markdown text={lesson.goConnection.note} />
              <ul className="mt-2 flex flex-wrap gap-1.5">
                {lesson.goConnection.lessons.map((id) => { const g = flatById[id]; return g ? <li key={id}><Link to={`/lesson/${id}`} className="rounded-md bg-surface-2 px-2 py-0.5 text-xs text-ink-2 hover:text-accent">{g.level.id.toUpperCase()} · {g.meta.title}</Link></li> : null })}
              </ul>
            </div>
          </Section>
        )}
        <Section id="summary" n={++n} title="Summary">
          <ul className="space-y-1.5">{lesson.summary.map((s, i) => <li key={i} className="flex gap-3 text-ink-2"><span aria-hidden className="text-accent">→</span><Markdown text={s} className="[&_p]:my-0" /></li>)}</ul>
          {terms.length > 0 && <p className="mt-4 text-sm text-ink-3">Glossary: {terms.map((t, i) => <span key={t.id}>{i > 0 && ' · '}<Link className="text-accent hover:underline" to={`/glossary#${t.id}`}>{t.term}</Link></span>)}</p>}
        </Section>
        <Section id="reading" n={++n} title="Further reading">
          <ul className="space-y-2">
            {lesson.furtherReading.map((r) => (
              <li key={r.url}>
                <a href={r.url} target="_blank" rel="noreferrer" className="group block rounded-lg border border-line bg-surface px-4 py-2.5 hover:border-accent">
                  <span className="text-sm font-medium text-ink group-hover:text-accent">{r.title} ↗</span>
                  <span className="ml-2 rounded bg-surface-2 px-1.5 text-[10px] uppercase tracking-wide text-ink-3">{r.kind}</span>
                  {r.note && <span className="block text-xs text-ink-3">{r.note}</span>}
                  <span className="block truncate font-mono text-[11px] text-ink-3">{r.url}</span>
                </a>
              </li>
            ))}
          </ul>
        </Section>
        <CompletionPanel lesson={lesson} />
        <LessonNav f={f} />
      </article>
      <Toc active={active} sections={sections} />
    </div>
  )
}

export default function LessonPage() {
  const { id = '' } = useParams()
  const f = flatById[id]
  if (!f) return <div className="mx-auto max-w-xl"><Empty title="Lesson not found">No lesson with id “{id}”. <div className="mt-3"><ButtonLink to="/roadmap" variant="ghost">Open the roadmap</ButtonLink></div></Empty></div>
  if (!f.summary) return <PlannedLesson f={f} />
  return <LoadedLesson key={id} f={f} />
}

function LoadedLesson({ f }: { f: FlatLesson }) {
  const { lesson, error, retry } = useLessonState(f.meta.id)
  if (lesson) return <FullLesson f={f} lesson={lesson} />
  if (error)
    return (
      <div className="mx-auto max-w-xl">
        <Empty title="This lesson could not be loaded">
          {error}. Check your connection and try again.
          <div className="mt-3"><button type="button" onClick={retry} className="rounded-lg border border-line px-3 py-1.5 text-sm text-ink-2 hover:text-accent">Retry</button></div>
        </Empty>
      </div>
    )
  return (
    <div className="mx-auto max-w-3xl animate-pulse space-y-4" aria-busy="true" aria-label={`Loading ${f.meta.title}`}>
      <p className="text-xs text-ink-3">{f.level.id.toUpperCase()} · {f.module.title}</p>
      <h1 className="text-3xl font-semibold tracking-tight text-ink">{f.meta.title}</h1>
      <div className="h-4 w-2/3 rounded bg-surface-2" />
      <div className="h-4 w-1/2 rounded bg-surface-2" />
      <div className="h-40 rounded-xl bg-surface-2" />
    </div>
  )
}
