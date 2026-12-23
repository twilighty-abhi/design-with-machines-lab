import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useProgress } from '../store/progress.ts'
import { dueReviews } from '../lib/stats.ts'
import { flatById } from '../lib/course.ts'
import { useLesson } from '../lib/useLesson.ts'
import { Card, Empty, Eyebrow } from '../components/ui.tsx'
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

  if (lesson)
    return (
      <div className="mx-auto max-w-3xl space-y-4">
        <button type="button" onClick={() => { setActive(undefined); setAnswers({}) }} className="text-sm text-ink-3 hover:underline">← Back to reviews</button>
        <h1 className="text-2xl font-semibold text-ink">Review: {lesson.title}</h1>
        <p className="text-sm text-ink-2">Answer from memory. Your first answer to each question is what counts.</p>
        {qs.map(({ q, i }, k) => (
          <QuestionCard key={i} q={q} index={k} status={answers[i] !== undefined ? { correct: answers[i], attempts: 1 } : undefined} onAnswer={(c) => setAnswers((a) => (a[i] === undefined ? { ...a, [i]: c } : a))} />
        ))}
        {finished && (
          <Card>
            <p className="font-semibold text-ink">{firstTry}/{qs.length} correct on first try</p>
            <p className="mt-1 text-sm text-ink-2">{firstTry / qs.length >= 0.8 ? 'Solid. The next review will be further out.' : 'This one needs another pass — it will come back tomorrow. Re-read the lesson sections you missed.'}</p>
            <div className="mt-3 flex gap-2">
              <button type="button" onClick={() => { s.reviewLesson(lesson.id, firstTry / qs.length); setActive(undefined); setAnswers({}) }} className="rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-white dark:text-bg">Save review</button>
              <Link to={`/lesson/${lesson.id}`} className="rounded-lg border border-line px-4 py-2 text-sm text-ink-2">Open lesson</Link>
            </div>
          </Card>
        )}
      </div>
    )

  const Row = ({ id, tag }: { id: string; tag: string }) => {
    const f = flatById[id]
    const c = s.srs[id]
    return (
      <li className="flex flex-wrap items-center gap-3 rounded-lg border border-line bg-surface px-4 py-3">
        <span className="min-w-0 flex-1"><span className="block text-sm font-medium text-ink">{f.meta.title}</span><span className="text-xs text-ink-3">{f.module.title}{c && ` · interval ${c.intervalDays} d · ${c.reps} successful reviews`}</span></span>
        <span className="text-xs text-ink-3">{tag}</span>
        <button type="button" onClick={() => setActive(id)} className="rounded-md bg-ink px-3 py-1 text-xs font-semibold text-bg">Review</button>
      </li>
    )
  }
  const upcoming = Object.entries(s.srs).filter(([id, c]) => c.due > Date.now() && flatById[id]?.summary).sort((a, b) => a[1].due - b[1].due)
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <Eyebrow>Spaced repetition</Eyebrow>
        <h1 className="text-3xl font-semibold tracking-tight text-ink">Review</h1>
        <p className="mt-1 text-ink-2">Completed lessons come back on a schedule: sooner when you struggled, later when you answered well (an SM-2-style interval).</p>
      </div>
      <section>
        <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-ink-3">Due now ({due.length})</h2>
        {due.length ? <ul className="space-y-2">{due.map((id) => <Row key={id} id={id} tag="due" />)}</ul> : <Empty title="Nothing due">Complete lessons and they'll be scheduled here.</Empty>}
      </section>
      {flagged.length > 0 && <section><h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-ink-3">Marked for revision</h2><ul className="space-y-2">{flagged.map((id) => <Row key={id} id={id} tag="flagged" />)}</ul></section>}
      {upcoming.length > 0 && (
        <section>
          <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-ink-3">Coming up</h2>
          <ul className="space-y-1 text-sm">{upcoming.slice(0, 10).map(([id, c]) => <li key={id} className="flex justify-between text-ink-2"><span>{flatById[id].meta.title}</span><span className="text-ink-3">{new Date(c.due).toLocaleDateString()}</span></li>)}</ul>
        </section>
      )}
    </div>
  )
}
