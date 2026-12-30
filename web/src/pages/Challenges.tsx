import { lazy, Suspense, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { challenges } from '../content/challenges.ts'
import type { ChallengeStep, DesignChallenge } from '../types/content.ts'
import type { ArchDesign } from '../types/viz.ts'
import { useProgress } from '../store/progress.ts'
import { flatById } from '../lib/course.ts'
import { Callout, Card, Empty, Eyebrow, PageHeader, Pill, ProgressBar, ButtonLink, buttonClass, cx } from '../components/ui.tsx'
import { Icon } from '../components/icons.tsx'
import { Inline, Markdown } from '../components/Markdown.tsx'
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
/** A design step is finished once it is answered and compared with the reference. */
const stepDone = (p: { answers: Record<string, string>; revealed: Record<string, boolean> } | undefined, k: StepKey) => !!p?.answers[k]?.trim() && !!p.revealed[k]

export function ChallengeList() {
  const prog = useProgress((s) => s.challenges)
  if (!challenges.length) return <div className="mx-auto max-w-3xl"><Empty title="Challenges are being written" /></div>
  const open = TIERS.flatMap((t) => challenges.filter((c) => c.tier === t)).filter((c) => !prog?.[c.id]?.completedAt)
  const nextId = (open.find((c) => STEPS.some((st) => prog?.[c.id]?.answers[st.key]?.trim())) ?? open[0])?.id
  return (
    <div className="mx-auto max-w-5xl space-y-8">
      <PageHeader eyebrow="System design challenges" title="Design it yourself, then compare" lead="Pick a problem and work through it step by step. Write your own answer for each step first; the reference design and its trade-offs unlock only after you have committed to yours. Challenges are ordered from easiest to hardest." />
      {TIERS.map((tier) => {
        const cs = challenges.filter((c) => c.tier === tier)
        if (!cs.length) return null
        return (
          <section key={tier}>
            <h2 className="mb-3 flex items-baseline gap-2 text-sm font-semibold uppercase tracking-wide text-ink-3">{tier}<span className="text-xs font-normal normal-case tracking-normal">{cs.length} {cs.length === 1 ? 'challenge' : 'challenges'}</span></h2>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {cs.map((c) => {
                const p = prog?.[c.id]
                const answered = STEPS.filter((st) => p?.answers[st.key]?.trim()).length
                return (
                  <Link key={c.id} to={`/challenges/${c.id}`} className={cx('card group flex flex-col p-4 transition-colors hover:border-accent', c.id === nextId && 'border-accent/60')}>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {c.id === nextId && <Pill tone="accent"><Icon name="arrowRight" size={12} />{answered ? 'Continue here' : 'Start here'}</Pill>}
                      <Pill tone={p?.completedAt ? 'ok' : 'neutral'}>{p?.completedAt && <Icon name="check" size={12} className="[stroke-width:3]" />}{p?.completedAt ? 'Done' : answered ? 'In progress' : 'Not started'}</Pill>
                      <span className="ml-auto text-xs capitalize text-ink-3">{c.tier}</span>
                    </div>
                    <h3 className="mt-2 font-semibold text-ink group-hover:text-accent-ink">{c.title}</h3>
                    <p className="md-inline mt-1 text-sm text-ink-2"><Inline text={c.summary} /></p>
                    <div className="mt-auto pt-3">
                      <ProgressBar value={answered / STEPS.length} label={`${c.title} progress`} tone="ok" />
                      <p className="mt-1.5 text-xs text-ink-3">{answered}/{STEPS.length} design steps answered</p>
                    </div>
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

function StepHead({ n, title, revealed, current }: { n: number; title: string; revealed: boolean; current: boolean }) {
  return (
    <div className="flex items-start gap-3">
      <span aria-hidden className={cx('mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full font-mono text-xs font-semibold', revealed ? 'bg-ok text-on-accent' : current ? 'bg-accent text-on-accent' : 'bg-surface-2 text-ink-2')}>{revealed ? <Icon name="check" size={15} className="[stroke-width:3]" /> : String(n).padStart(2, '0')}</span>
      <div className="min-w-0 flex-1">
        <p className="text-xs font-medium text-ink-3">Step {n} of 14{revealed ? ' · compared with the reference' : current ? ' · you are here' : ''}</p>
        <h3 className="text-lg font-semibold leading-snug text-ink">{title}</h3>
      </div>
    </div>
  )
}

function StepCard({ c, k, n, title, step }: { c: DesignChallenge; k: StepKey; n: number; title: string; step: ChallengeStep }) {
  const p = useProgress((s) => s.challenges?.[c.id])
  const { saveChallengeAnswer, revealChallengeStep } = useProgress.getState()
  const [text, setText] = useState(p?.answers[k] ?? '')
  const t = useRef<number | undefined>(undefined)
  const revealed = !!p?.revealed[k]
  const current = STEPS.find((st) => !stepDone(p, st.key))?.key === k
  return (
    <section id={k}>
      <Card className={current ? 'border-accent/60' : ''}>
        <StepHead n={n} title={title} revealed={revealed} current={current} />
        <Markdown text={step.prompt} className="text-[0.95rem]" />
        <p className="mt-3 text-sm text-ink-2">Write your own answer first, then compare it with the reference.</p>
        <label className="mt-3 block text-sm font-semibold text-ink">Your answer
          <textarea
            value={text}
            onChange={(e) => { setText(e.target.value); window.clearTimeout(t.current); const v = e.target.value; t.current = window.setTimeout(() => saveChallengeAnswer(c.id, k, v), 400) }}
            onBlur={() => saveChallengeAnswer(c.id, k, text)}
            rows={8}
            placeholder="Write your reasoning: numbers, endpoints, tables, components, trade-offs…"
            className={cx('mt-1.5 block w-full rounded-lg border border-line bg-surface-2/50 p-3 font-normal leading-relaxed text-ink', k === 'api' || k === 'schema' ? 'font-mono text-sm' : 'text-[0.9375rem]')}
          />
        </label>
        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
          <button type="button" disabled={!text.trim() || revealed} onClick={() => { saveChallengeAnswer(c.id, k, text); revealChallengeStep(c.id, k) }} className={buttonClass('primary', 'md')}>
            {revealed ? 'Reference shown' : 'Compare with reference'}
          </button>
          {!text.trim() && <span className="text-xs text-ink-3">Write your answer to unlock the reference.</span>}
        </div>
        {revealed && (
          <Callout tone="key" title="Reference — one reasonable answer, not the only one" className="mt-4">
            <Markdown text={step.reference} className="text-[0.95rem]" />
          </Callout>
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
  const current = STEPS.find((st) => !stepDone(p, st.key))?.key === 'highLevel'
  return (
    <section id="highLevel">
      <Card className={current ? 'border-accent/60' : ''}>
        <StepHead n={8} title="High-level architecture" revealed={revealed} current={current} />
        <Markdown text={c.highLevel.prompt} className="text-[0.95rem]" />
        <p className="mt-3 text-sm text-ink-2">Sketch it in the designer below (saved automatically for this challenge), and note your key decisions.</p>
        <div className="mt-3">
          <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-surface-2" />}>
            <ArchDesigner storageKey={`challenge-${c.id}`} compact onChange={(d: ArchDesign) => setNodes(d.nodes.length)} />
          </Suspense>
        </div>
        <label className="mt-4 block text-sm font-semibold text-ink">Key decisions
          <textarea value={note} onChange={(e) => setNote(e.target.value)} onBlur={() => saveChallengeAnswer(c.id, 'highLevel', note || `(diagram with ${nodes} components)`)} rows={4} className="mt-1.5 block w-full rounded-lg border border-line bg-surface-2/50 p-3 text-[0.9375rem] font-normal leading-relaxed text-ink" />
        </label>
        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
          <button type="button" disabled={!ready || revealed} onClick={() => { saveChallengeAnswer(c.id, 'highLevel', note || `(diagram with ${nodes} components)`); revealChallengeStep(c.id, 'highLevel') }} className={buttonClass('primary', 'md')}>
            {revealed ? 'Reference shown' : 'Compare with reference'}
          </button>
          {!ready && <span className="text-xs text-ink-3">Add at least 3 components or write your decisions to unlock.</span>}
        </div>
        {revealed && (
          <div className="mt-4 space-y-3">
            <Viz spec={{ kind: 'arch', props: { design: c.highLevel.reference, title: 'Reference architecture' } }} />
            <Callout tone="key" title="Reference — why it is built this way"><Markdown text={c.highLevel.explanation} /></Callout>
          </div>
        )}
      </Card>
    </section>
  )
}

export function ChallengeDetail() {
  const { id = '' } = useParams()
  // remount per challenge: each step card keeps its draft answer in local state
  return <ChallengeView key={id} id={id} />
}

function ChallengeView({ id }: { id: string }) {
  const c = challenges.find((x) => x.id === id)
  const p = useProgress((s) => s.challenges?.[id])
  const { revealClarification, toggleChallengeRubric, completeChallenge } = useProgress.getState()
  if (!c) return <div className="mx-auto max-w-xl"><Empty title="Challenge not found"><ButtonLink to="/challenges" variant="ghost">All challenges</ButtonLink></Empty></div>
  const answered = STEPS.filter((st) => p?.answers[st.key]?.trim()).length
  const rubricMet = c.evaluation.filter((_, i) => p?.rubric[i]).length
  const compared = STEPS.filter((st) => p?.revealed[st.key]).length
  const nextStep = STEPS.find((st) => !stepDone(p, st.key))
  return (
    <div className="mx-auto flex max-w-6xl gap-8">
      <article className="min-w-0 max-w-3xl flex-1 space-y-6">
        <header>
          <p className="text-sm text-ink-3"><Link to="/challenges" className="text-accent-ink hover:underline">Challenges</Link> / {c.tier}</p>
          <h1 className="mt-2 text-[1.75rem] font-semibold leading-tight tracking-tight text-ink sm:text-[2rem]">{c.title}</h1>
          <p className="md-inline mt-1.5 text-[0.9375rem] leading-relaxed text-ink-2"><Inline text={c.summary} /></p>
          <p className="mt-2 text-sm text-ink-2">How it works: read the problem (1 to 4), write your own answer for each design step (5 to 13) and compare it with the reference, then evaluate your design (14).</p>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <Pill tone={p?.completedAt ? 'ok' : 'neutral'}>{p?.completedAt && <Icon name="check" size={12} className="[stroke-width:3]" />}{p?.completedAt ? 'Completed' : answered ? 'In progress' : 'Not started'}</Pill>
            <ProgressBar className="w-full max-w-xs" size="md" value={answered / STEPS.length} label="Steps answered" tone="ok" />
            <span className="text-sm text-ink-2">{answered}/{STEPS.length} steps answered · {compared} compared</span>
          </div>
          <ol aria-label="Design steps" className="mt-3 flex flex-wrap gap-1.5">
            {STEPS.map((st) => {
              const r = !!p?.revealed[st.key], a = !!p?.answers[st.key]?.trim()
              const state = r ? 'compared with the reference' : a ? 'answered, not compared yet' : 'not answered yet'
              return (
                <li key={st.key}><a href={`#${st.key}`} title={`${st.title}: ${state}`} className={cx('inline-flex h-8 min-w-9 items-center justify-center gap-1 rounded-lg border px-2 font-mono text-xs font-medium', r ? 'border-ok/40 bg-ok/10 text-ok' : a ? 'border-accent/40 bg-accent-soft text-accent-ink' : 'border-line bg-surface text-ink-3 hover:text-ink')}>
                  {r ? <Icon name="check" size={12} className="[stroke-width:3]" /> : a ? <Icon name="pencil" size={12} /> : null}{String(st.n).padStart(2, '0')}<span className="sr-only"> {st.title}: {state}</span>
                </a></li>
              )
            })}
          </ol>
          {answered > 0 && <a href={`#${nextStep?.key ?? 'evaluation'}`} className={buttonClass('ghost', 'sm') + ' mt-3'}>{nextStep ? `Continue at step ${nextStep.n}: ${nextStep.title}` : 'Go to step 14: evaluate your design'}<Icon name="arrowRight" size={14} /></a>}
        </header>
        <section id="problem"><Card>
          <Eyebrow>01 · Problem</Eyebrow><Markdown text={c.problem} />
          <div className="mt-4 grid gap-5 md:grid-cols-2">
            <div><Eyebrow>02 · Functional requirements</Eyebrow><ul className="md-inline list-disc space-y-1 pl-4 text-sm text-ink-2 marker:text-ink-3">{c.functional.map((x) => <li key={x}><Inline text={x} /></li>)}</ul></div>
            <div><Eyebrow>03 · Non-functional requirements</Eyebrow><ul className="md-inline list-disc space-y-1 pl-4 text-sm text-ink-2 marker:text-ink-3">{c.nonFunctional.map((x) => <li key={x}><Inline text={x} /></li>)}</ul></div>
          </div>
        </Card></section>
        <section id="clarify"><Card>
          <Eyebrow>04 · Clarifying questions</Eyebrow>
          <p className="mb-3 text-sm text-ink-2">Decide what you'd ask and what you'd assume, then reveal the interviewer's answer.</p>
          <ul className="space-y-2">
            {c.clarifyingQuestions.map((q, i) => (
              <li key={i} className="rounded-lg border border-line px-3 py-2.5">
                <p className="md-inline text-[0.9375rem] font-medium text-ink"><Inline text={q.q} /></p>
                {p?.clarified[i] ? <Callout tone="note" title="Interviewer's answer" className="mt-2"><Markdown text={q.a} className="text-sm" /></Callout> : <button type="button" onClick={() => revealClarification(c.id, i)} className={buttonClass('ghost', 'sm') + ' mt-2'}>Reveal answer</button>}
              </li>
            ))}
          </ul>
        </Card></section>
        {STEPS.map((st) => st.key === 'highLevel' ? <HighLevelCard key={st.key} c={c} /> : <StepCard key={st.key} c={c} k={st.key} n={st.n} title={st.title} step={c[st.key] as ChallengeStep} />)}
        <section id="evaluation"><Card>
          <Eyebrow>14 · Evaluate your design</Eyebrow>
          <p className="mb-3 text-sm text-ink-2">Be honest: tick what your own answers covered.</p>
          <ul className="space-y-1.5">
            {c.evaluation.map((e, i) => (
              <li key={i}><label className="flex cursor-pointer items-start gap-3 rounded-lg border border-line px-3 py-2.5 text-[0.9375rem] leading-snug text-ink-2 transition-colors hover:border-ink-3/50"><input type="checkbox" checked={!!p?.rubric[i]} onChange={() => toggleChallengeRubric(c.id, i)} className="mt-px h-[1.125rem] w-[1.125rem] shrink-0 accent-[var(--accent)]" /><span className="md-inline min-w-0 flex-1"><Inline text={e} /></span></label></li>
            ))}
          </ul>
          <p className="mt-3 text-sm text-ink-2">{rubricMet}/{c.evaluation.length} criteria met</p>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <button type="button" disabled={answered < STEPS.length && !p?.completedAt} onClick={() => completeChallenge(c.id, !p?.completedAt)} className={buttonClass(p?.completedAt ? 'ghost' : 'primary', 'md')}>
              {p?.completedAt ? 'Mark as not complete' : 'Complete challenge'}
            </button>
            {answered < STEPS.length && <span className="text-xs text-ink-3">Answer all {STEPS.length} design steps to complete.</span>}
          </div>
        </Card></section>
        {c.goImplementation && <Card><Eyebrow>Build the core in Go</Eyebrow><Markdown text={c.goImplementation} /></Card>}
        {c.relatedLessons.length > 0 && (
          <Card>
            <Eyebrow>Prepare with these lessons</Eyebrow>
            <ul className="flex flex-wrap gap-1.5">{c.relatedLessons.map((id) => { const f = flatById[id]; return f ? <li key={id}><Link to={`/lesson/${id}`} className="inline-block rounded-md bg-surface-2 px-2.5 py-1 text-xs font-medium text-accent-ink hover:underline">{f.level.id.toUpperCase()} · {f.meta.title}{f.summary ? '' : ' (planned)'}</Link></li> : null })}</ul>
          </Card>
        )}
      </article>
      <nav aria-label="Challenge steps" className="sticky top-20 hidden w-48 shrink-0 self-start xl:block">
        <ul className="space-y-0.5 border-l border-line text-xs">
          {[['problem', 'Problem'], ['clarify', 'Clarifying questions'], ...STEPS.map((s) => [s.key, s.title]), ['evaluation', 'Evaluation']].map(([id, label]) => (
            <li key={id}><a href={`#${id}`} className="-ml-px block border-l border-transparent py-1 pl-3 text-ink-3 hover:border-ink-3 hover:text-ink">{p?.revealed[id] ? '✓ ' : ''}{label}</a></li>
          ))}
        </ul>
      </nav>
    </div>
  )
}
