import { lazy, Suspense, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { challenges } from '../content/challenges.ts'
import type { ChallengeStep, DesignChallenge } from '../types/content.ts'
import type { ArchDesign } from '../types/viz.ts'
import { useProgress } from '../store/progress.ts'
import { flatById } from '../lib/course.ts'
import { Card, Empty, Eyebrow, ProgressBar, ButtonLink } from '../components/ui.tsx'
import { Markdown } from '../components/Markdown.tsx'
import { Viz } from '../viz/index.tsx'

const ArchDesigner = lazy(() => import('../labs/arch/ArchDesigner.tsx'))

const TIERS: DesignChallenge['tier'][] = ['beginner', 'intermediate', 'advanced']
type StepKey = 'estimation' | 'api' | 'schema' | 'highLevel' | 'lowLevel' | 'scalability' | 'reliability' | 'security' | 'cost'
const STEPS: { key: StepKey; n: number; title: string }[] = [
  { key: 'estimation', n: 5, title: 'Traffic and storage estimation' },
  { key: 'api', n: 6, title: 'API design' },
  { key: 'schema', n: 7, title: 'Database schema' },
  { key: 'highLevel', n: 8, title: 'High-level architecture' },
  { key: 'lowLevel', n: 9, title: 'Low-level design' },
  { key: 'scalability', n: 10, title: 'Scalability' },
  { key: 'reliability', n: 11, title: 'Reliability and failure handling' },
  { key: 'security', n: 12, title: 'Security' },
  { key: 'cost', n: 13, title: 'Cost trade-offs' },
]

export function ChallengeList() {
  const prog = useProgress((s) => s.challenges)
  if (!challenges.length) return <div className="mx-auto max-w-3xl"><Empty title="Challenges are being written" /></div>
  return (
    <div className="mx-auto max-w-5xl space-y-8">
      <div>
        <Eyebrow>System design challenges</Eyebrow>
        <h1 className="text-3xl font-semibold tracking-tight text-ink">Design it yourself, then compare</h1>
        <p className="mt-1 max-w-2xl text-ink-2">Interview-style and practical problems. For each step you write your own answer first; the reference design and its trade-offs unlock only after you've committed to yours.</p>
      </div>
      {TIERS.map((tier) => {
        const cs = challenges.filter((c) => c.tier === tier)
        if (!cs.length) return null
        return (
          <section key={tier}>
            <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-ink-3">{tier}</h2>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {cs.map((c) => {
                const p = prog?.[c.id]
                const answered = STEPS.filter((st) => p?.answers[st.key]?.trim()).length
                return (
                  <Link key={c.id} to={`/challenges/${c.id}`} className="group rounded-xl border border-line bg-surface p-4 hover:border-accent">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="font-semibold text-ink group-hover:text-accent">{c.title}</h3>
                      {p?.completedAt && <span className="shrink-0 text-xs text-ok">✓ done</span>}
                    </div>
                    <p className="mt-1 text-sm text-ink-2">{c.summary}</p>
                    <ProgressBar className="mt-3" value={answered / STEPS.length} label={`${c.title} progress`} tone="ok" />
                    <p className="mt-1 text-[11px] text-ink-3">{answered}/{STEPS.length} design steps answered</p>
                  </Link>
                )
              })}
            </div>
          </section>
        )
      })}
    </div>
  )
}

function StepCard({ c, k, n, title, step }: { c: DesignChallenge; k: StepKey; n: number; title: string; step: ChallengeStep }) {
  const p = useProgress((s) => s.challenges?.[c.id])
  const { saveChallengeAnswer, revealChallengeStep } = useProgress.getState()
  const [text, setText] = useState(p?.answers[k] ?? '')
  const t = useRef<number | undefined>(undefined)
  const revealed = !!p?.revealed[k]
  return (
    <section id={k} className="scroll-mt-20">
      <Card>
        <h3 className="flex items-baseline gap-3 text-lg font-semibold text-ink"><span className="font-mono text-xs text-ink-3">{String(n).padStart(2, '0')}</span>{title}</h3>
        <Markdown text={step.prompt} className="text-[0.95rem]" />
        <label className="mt-2 block text-xs font-medium text-ink-3">Your answer
          <textarea
            value={text}
            onChange={(e) => { setText(e.target.value); window.clearTimeout(t.current); const v = e.target.value; t.current = window.setTimeout(() => saveChallengeAnswer(c.id, k, v), 400) }}
            onBlur={() => saveChallengeAnswer(c.id, k, text)}
            rows={6}
            placeholder="Write your reasoning: numbers, endpoints, tables, components, trade-offs…"
            className="mt-1 w-full rounded-lg border border-line bg-surface-2/50 p-3 font-mono text-[13px] text-ink"
          />
        </label>
        <div className="mt-2 flex items-center gap-3">
          <button type="button" disabled={!text.trim() || revealed} onClick={() => { saveChallengeAnswer(c.id, k, text); revealChallengeStep(c.id, k) }} className="rounded-lg bg-ink px-3 py-1.5 text-xs font-semibold text-bg disabled:opacity-40">
            {revealed ? 'Reference shown' : 'Compare with reference'}
          </button>
          {!text.trim() && <span className="text-xs text-ink-3">Write your answer to unlock the reference.</span>}
        </div>
        {revealed && (
          <div className="mt-4 rounded-lg border border-accent/30 bg-accent-soft/30 px-4 py-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-accent">Reference — one reasonable answer, not the only one</p>
            <Markdown text={step.reference} className="text-[0.95rem]" />
          </div>
        )}
      </Card>
    </section>
  )
}

function HighLevelCard({ c }: { c: DesignChallenge }) {
  const p = useProgress((s) => s.challenges?.[c.id])
  const { saveChallengeAnswer, revealChallengeStep } = useProgress.getState()
  const [nodes, setNodes] = useState(0)
  const [note, setNote] = useState(p?.answers.highLevel ?? '')
  const revealed = !!p?.revealed.highLevel
  const ready = nodes >= 3 || note.trim().length > 0
  return (
    <section id="highLevel" className="scroll-mt-20">
      <Card>
        <h3 className="flex items-baseline gap-3 text-lg font-semibold text-ink"><span className="font-mono text-xs text-ink-3">08</span>High-level architecture</h3>
        <Markdown text={c.highLevel.prompt} className="text-[0.95rem]" />
        <p className="mt-2 text-xs text-ink-3">Sketch it in the designer below (saved automatically for this challenge), and note your key decisions.</p>
        <div className="mt-2">
          <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-surface-2" />}>
            <ArchDesigner storageKey={`challenge-${c.id}`} compact onChange={(d: ArchDesign) => setNodes(d.nodes.length)} />
          </Suspense>
        </div>
        <label className="mt-3 block text-xs font-medium text-ink-3">Key decisions
          <textarea value={note} onChange={(e) => setNote(e.target.value)} onBlur={() => saveChallengeAnswer(c.id, 'highLevel', note || `(diagram with ${nodes} components)`)} rows={3} className="mt-1 w-full rounded-lg border border-line bg-surface-2/50 p-3 text-sm text-ink" />
        </label>
        <button type="button" disabled={!ready || revealed} onClick={() => { saveChallengeAnswer(c.id, 'highLevel', note || `(diagram with ${nodes} components)`); revealChallengeStep(c.id, 'highLevel') }} className="mt-2 rounded-lg bg-ink px-3 py-1.5 text-xs font-semibold text-bg disabled:opacity-40">
          {revealed ? 'Reference shown' : 'Compare with reference'}
        </button>
        {!ready && <span className="ml-3 text-xs text-ink-3">Add at least 3 components or write your decisions to unlock.</span>}
        {revealed && (
          <div className="mt-4 space-y-3">
            <Viz spec={{ kind: 'arch', props: { design: c.highLevel.reference, title: 'Reference architecture' } }} />
            <div className="rounded-lg border border-accent/30 bg-accent-soft/30 px-4 py-3"><Markdown text={c.highLevel.explanation} /></div>
          </div>
        )}
      </Card>
    </section>
  )
}

export function ChallengeDetail() {
  const { id = '' } = useParams()
  const c = challenges.find((x) => x.id === id)
  const p = useProgress((s) => s.challenges?.[id])
  const { revealClarification, toggleChallengeRubric, completeChallenge } = useProgress.getState()
  if (!c) return <div className="mx-auto max-w-xl"><Empty title="Challenge not found"><ButtonLink to="/challenges" variant="ghost">All challenges</ButtonLink></Empty></div>
  const answered = STEPS.filter((st) => p?.answers[st.key]?.trim()).length
  const rubricMet = c.evaluation.filter((_, i) => p?.rubric[i]).length
  return (
    <div className="mx-auto flex max-w-6xl gap-8">
      <article className="min-w-0 max-w-3xl flex-1 space-y-6">
        <header>
          <p className="text-sm text-ink-3"><Link to="/challenges" className="hover:underline">Challenges</Link> / {c.tier}</p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight text-ink">{c.title}</h1>
          <p className="mt-1 text-ink-2">{c.summary}</p>
          <div className="mt-3 flex items-center gap-3"><ProgressBar className="w-48" value={answered / STEPS.length} label="Steps answered" tone="ok" /><span className="text-xs text-ink-3">{answered}/{STEPS.length} steps answered{p?.completedAt && ' · ✓ completed'}</span></div>
        </header>
        <section id="problem" className="scroll-mt-20"><Card>
          <Eyebrow>01 · Problem</Eyebrow><Markdown text={c.problem} />
          <div className="mt-4 grid gap-5 md:grid-cols-2">
            <div><Eyebrow>02 · Functional requirements</Eyebrow><ul className="list-disc space-y-1 pl-4 text-sm text-ink-2 marker:text-ink-3">{c.functional.map((x) => <li key={x}>{x}</li>)}</ul></div>
            <div><Eyebrow>03 · Non-functional requirements</Eyebrow><ul className="list-disc space-y-1 pl-4 text-sm text-ink-2 marker:text-ink-3">{c.nonFunctional.map((x) => <li key={x}>{x}</li>)}</ul></div>
          </div>
        </Card></section>
        <section id="clarify" className="scroll-mt-20"><Card>
          <Eyebrow>04 · Clarifying questions</Eyebrow>
          <p className="mb-2 text-sm text-ink-3">Decide what you'd ask and what you'd assume, then reveal the interviewer's answer.</p>
          <ul className="space-y-2">
            {c.clarifyingQuestions.map((q, i) => (
              <li key={i} className="rounded-lg border border-line px-3 py-2">
                <p className="text-sm font-medium text-ink">{q.q}</p>
                {p?.clarified[i] ? <Markdown text={q.a} className="text-sm" /> : <button type="button" onClick={() => revealClarification(c.id, i)} className="mt-1 text-xs text-accent hover:underline">Reveal answer</button>}
              </li>
            ))}
          </ul>
        </Card></section>
        {STEPS.map((st) => st.key === 'highLevel' ? <HighLevelCard key={st.key} c={c} /> : <StepCard key={st.key} c={c} k={st.key} n={st.n} title={st.title} step={c[st.key] as ChallengeStep} />)}
        <section id="evaluation" className="scroll-mt-20"><Card>
          <Eyebrow>14 · Evaluate your design</Eyebrow>
          <p className="mb-2 text-sm text-ink-3">Be honest: tick what your own answers covered.</p>
          <ul className="space-y-1">
            {c.evaluation.map((e, i) => (
              <li key={i}><label className="flex cursor-pointer items-start gap-2 text-sm text-ink-2"><input type="checkbox" checked={!!p?.rubric[i]} onChange={() => toggleChallengeRubric(c.id, i)} className="mt-1 accent-[var(--accent)]" />{e}</label></li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-ink-3">{rubricMet}/{c.evaluation.length} criteria met</p>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <button type="button" disabled={answered < STEPS.length && !p?.completedAt} onClick={() => completeChallenge(c.id, !p?.completedAt)} className="rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-white disabled:opacity-40 dark:text-bg">
              {p?.completedAt ? 'Mark as not complete' : 'Complete challenge'}
            </button>
            {answered < STEPS.length && <span className="text-xs text-ink-3">Answer all {STEPS.length} design steps to complete.</span>}
          </div>
        </Card></section>
        {c.goImplementation && <Card><Eyebrow>Build the core in Go</Eyebrow><Markdown text={c.goImplementation} /></Card>}
        {c.relatedLessons.length > 0 && (
          <Card>
            <Eyebrow>Prepare with these lessons</Eyebrow>
            <ul className="flex flex-wrap gap-1.5">{c.relatedLessons.map((id) => { const f = flatById[id]; return f ? <li key={id}><Link to={`/lesson/${id}`} className="rounded-md bg-surface-2 px-2 py-0.5 text-xs text-ink-2 hover:text-accent">{f.level.id.toUpperCase()} · {f.meta.title}{f.summary ? '' : ' (planned)'}</Link></li> : null })}</ul>
          </Card>
        )}
      </article>
      <nav aria-label="Challenge steps" className="sticky top-20 hidden w-48 shrink-0 self-start xl:block">
        <ul className="space-y-0.5 border-l border-line text-xs">
          {[['problem', 'Problem'], ['clarify', 'Clarifying questions'], ...STEPS.map((s) => [s.key, s.title]), ['evaluation', 'Evaluation']].map(([id, label]) => (
            <li key={id}><a href={`#${id}`} className="-ml-px block border-l border-transparent py-0.5 pl-3 text-ink-3 hover:text-ink">{p?.revealed[id] ? '✓ ' : ''}{label}</a></li>
          ))}
        </ul>
      </nav>
    </div>
  )
}
