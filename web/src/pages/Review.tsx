import { useMemo, useState } from 'react'
import { useProgress } from '../store/progress.ts'
import { dueReviews, recommendNext } from '../lib/stats.ts'
import { flatById } from '../lib/course.ts'
import { useLesson } from '../lib/useLesson.ts'
import { Button, ButtonLink, Card, Empty, Eyebrow, PageHeader, Pill, ProgressBar } from '../components/ui.tsx'
import { Icon } from '../components/icons.tsx'
import { QuestionCard } from '../components/Quiz.tsx'

export default function Review() {
  const s = useProgress()
  const due = dueReviews(s)
  const flagged = Object.entries(s.lessons).filter(([id, l]) => l.needsRevision && !due.includes(id) && flatById[id]?.summary).map(([id]) => id)
  const [active, setActive] = useState<string>()
  const [answers, setAnswers] = useState<Record<number, boolean>>({})
  const lesson = useLesson(active ? flatById[active]?.summary?.id : undefined)
  // review set: up to 4 questions from that lesson, rotating by review count
  const qs = useMemo(() => {
    if (!lesson) return []
    const reps = s.srs[lesson.id]?.reps ?? 0
    const all = lesson.quiz.map((q, i) => ({ q, i }))
    return [...all.slice(reps % all.length), ...all.slice(0, reps % all.length)].slice(0, 4)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lesson?.id])
  const finished = qs.length > 0 && qs.every(({ i }) => answers[i] !== undefined)
  const firstTry = qs.filter(({ i }) => answers[i]).length
  const answered = qs.filter(({ i }) => answers[i] !== undefined).length

  if (lesson)
    return (
      <div className="mx-auto max-w-3xl space-y-4">
        <button type="button" onClick={() => { setActive(undefined); setAnswers({}) }} className="inline-flex items-center gap-1.5 text-sm font-medium text-ink-2 hover:text-ink"><Icon name="arrowLeft" size={16} />Back to reviews</button>
        <PageHeader eyebrow="Review" title={lesson.title} lead="Answer each question from memory, without looking at the lesson. Only your first answer to each question counts." />
        <div className="sticky top-16 z-10 -mt-3 rounded-xl border border-line bg-surface px-4 py-2.5 shadow-card">
          <p className="mb-1.5 flex items-center justify-between gap-3 text-sm text-ink-2"><span><span className="font-semibold text-ink">{answered} of {qs.length}</span> answered</span><span className="text-ink-3">{finished ? 'Done. Save your review below.' : `${qs.length - answered} to go`}</span></p>
          <ProgressBar value={qs.length ? answered / qs.length : 0} label="Questions answered" />
        </div>
        {qs.map(({ q, i }, k) => (
          <QuestionCard key={i} q={q} index={k} status={answers[i] !== undefined ? { correct: answers[i], attempts: 1 } : undefined} onAnswer={(c) => setAnswers((a) => (a[i] === undefined ? { ...a, [i]: c } : a))} />
        ))}
        {finished && (
          <Card>
            <Eyebrow>Result</Eyebrow>
            <p className="text-lg font-semibold text-ink">{firstTry} of {qs.length} correct on the first try</p>
            <p className="mt-1 text-sm leading-relaxed text-ink-2">{firstTry / qs.length >= 0.8 ? 'Solid. The next review will be further out.' : 'This one needs another pass. It will come back tomorrow. Re-read the lesson sections you missed.'}</p>
            <div className="mt-4 flex flex-wrap gap-2">
              <Button onClick={() => { s.reviewLesson(lesson.id, firstTry / qs.length); setActive(undefined); setAnswers({}) }}><Icon name="check" size={16} />Save review</Button>
              <ButtonLink to={`/lesson/${lesson.id}`} variant="ghost">Open lesson</ButtonLink>
            </div>
          </Card>
        )}
      </div>
    )

  const Row = ({ id, tag, primary }: { id: string; tag: string; primary?: boolean }) => {
    const f = flatById[id]
    const c = s.srs[id]
    return (
      <li className="card flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
        <span className="min-w-0 flex-1 basis-56"><span className="block font-medium text-ink">{f.meta.title}</span><span className="block text-sm text-ink-3">{f.module.title}{c && ` · interval ${c.intervalDays} d · ${c.reps} successful reviews`}</span></span>
        <Pill tone={tag === 'due' ? 'accent' : 'warn'}>{tag === 'due' ? 'Due now' : 'Marked for revision'}</Pill>
        <Button variant={primary ? 'primary' : 'ghost'} size="sm" onClick={() => setActive(id)}>{primary ? 'Start review' : 'Review'}<Icon name="arrowRight" size={15} /></Button>
      </li>
    )
  }
  const upcoming = Object.entries(s.srs).filter(([id, c]) => c.due > Date.now() && flatById[id]?.summary).sort((a, b) => a[1].due - b[1].due)
  const next = recommendNext(s)
  return (
    <div className="mx-auto max-w-3xl space-y-7">
      <PageHeader eyebrow="Spaced repetition" title="Review" lead="Finished lessons come back here as a short quiz of up to 4 questions: sooner if you struggled, later if you answered well. Start with whatever is due now." />
      <Card className={due.length ? 'border-accent/40 bg-accent-soft/40' : ''}>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="text-lg font-semibold text-ink">{due.length ? `${due.length} lesson${due.length === 1 ? '' : 's'} due for review` : 'Nothing is due right now'}</p>
            <p className="mt-0.5 text-sm text-ink-2">{due.length ? 'Each review takes about two minutes. Answer from memory.' : upcoming.length ? `Next review: ${flatById[upcoming[0][0]].meta.title}, on ${new Date(upcoming[0][1].due).toLocaleDateString()}.` : 'Reviews appear here the day after you complete a lesson.'}</p>
          </div>
          {due.length > 0 && <Button size="lg" onClick={() => setActive(due[0])}>Start reviewing<Icon name="arrowRight" size={17} /></Button>}
        </div>
      </Card>
      <section>
        <h2 className="mb-2.5 text-sm font-semibold uppercase tracking-[0.07em] text-ink-3">Due now ({due.length})</h2>
        {due.length ? <ul className="space-y-2">{due.map((id, k) => <Row key={id} id={id} tag="due" primary={k === 0} />)}</ul> : (
          <Empty title="You are caught up">
            <p className="mx-auto max-w-md">When you complete a lesson it is scheduled for review, first after a day and then at longer intervals. Until then, keep learning.</p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              {next && <ButtonLink to={`/lesson/${next.meta.id}`}>Next lesson: {next.meta.title}</ButtonLink>}
              <ButtonLink to="/roadmap" variant="ghost">Open the roadmap</ButtonLink>
            </div>
          </Empty>
        )}
      </section>
      {flagged.length > 0 && <section><h2 className="mb-2.5 text-sm font-semibold uppercase tracking-[0.07em] text-ink-3">Marked for revision ({flagged.length})</h2><ul className="space-y-2">{flagged.map((id) => <Row key={id} id={id} tag="flagged" />)}</ul></section>}
      {upcoming.length > 0 && (
        <section>
          <h2 className="mb-2.5 text-sm font-semibold uppercase tracking-[0.07em] text-ink-3">Coming up</h2>
          <ul className="card divide-y divide-line text-sm">{upcoming.slice(0, 10).map(([id, c]) => <li key={id} className="flex justify-between gap-4 px-4 py-2.5 text-ink-2"><span className="min-w-0">{flatById[id].meta.title}</span><span className="shrink-0 text-ink-3">{new Date(c.due).toLocaleDateString()}</span></li>)}</ul>
        </section>
      )}
    </div>
  )
}
