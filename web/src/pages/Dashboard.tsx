import { Link } from 'react-router-dom'
import { useProgress } from '../store/progress.ts'
import { levels } from '../content/index.ts'
import { badges, completion, dueReviews, exerciseStats, quizStats, rankOf, recommendNext, skillMap, streakOf, totalTime, xpOf } from '../lib/stats.ts'
import { flatById, flatLessons, readyLessons } from '../lib/course.ts'
import { ButtonLink, Card, Eyebrow, ProgressBar, StatusDot, fmtDuration } from '../components/ui.tsx'

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div>
      <p className="text-xs text-ink-3">{label}</p>
      <p className="mt-0.5 text-2xl font-semibold tabular-nums tracking-tight text-ink">{value}</p>
      {sub && <p className="text-xs text-ink-3">{sub}</p>}
    </div>
  )
}

function SkillRadar({ skills }: { skills: ReturnType<typeof skillMap> }) {
  return (
    <ul className="space-y-2.5">
      {skills.map((s) => (
        <li key={s.id}>
          <div className="flex items-baseline justify-between text-sm">
            <span className={s.available ? 'text-ink' : 'text-ink-3'}>{s.label}</span>
            <span className="text-xs tabular-nums text-ink-3">
              {s.available ? `${Math.round(s.proficiency * 100)}%` : 'not yet taught'}
              {s.confidence !== null && <span title="Self-rated confidence"> · conf {s.confidence.toFixed(1)}/5</span>}
            </span>
          </div>
          <div className="mt-1 flex h-1.5 gap-0.5" aria-hidden>
            {Array.from({ length: 10 }, (_, i) => (
              <span key={i} className={'flex-1 rounded-sm ' + (i < Math.round(s.proficiency * 10) ? 'bg-accent' : s.available ? 'bg-surface-2' : 'bg-surface-2/50')} />
            ))}
          </div>
        </li>
      ))}
    </ul>
  )
}

function Heatmap({ activeDays }: { activeDays: Record<string, true> }) {
  const days: { k: string; on: boolean; label: string }[] = []
  const d = new Date()
  d.setDate(d.getDate() - 7 * 12 + 1)
  for (let i = 0; i < 7 * 12; i++) {
    const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    days.push({ k, on: !!activeDays[k], label: d.toDateString() })
    d.setDate(d.getDate() + 1)
  }
  return (
    <div className="inline-grid auto-cols-max grid-flow-col grid-rows-7 gap-[3px]" role="img" aria-label={`Learning activity: ${days.filter((x) => x.on).length} active days in the last 12 weeks`}>
      {days.map((x) => <span key={x.k} title={`${x.label}${x.on ? ' · active' : ''}`} className={'h-2.5 w-2.5 rounded-[2px] ' + (x.on ? 'bg-accent' : 'bg-surface-2')} />)}
    </div>
  )
}

export default function Dashboard() {
  const s = useProgress()
  const comp = completion(s)
  const xp = xpOf(s)
  const rank = rankOf(xp)
  const streak = streakOf(s)
  const quiz = quizStats(s)
  const ex = exerciseStats(s)
  const next = recommendNext(s)
  const due = dueReviews(s)
  const skills = skillMap(s)
  const earned = badges(s).filter((b) => b.earned)
  const current = next ?? (s.lastLessonId ? flatById[s.lastLessonId] : undefined)
  const curLevel = current?.level ?? levels[0]
  const completed = flatLessons.filter((f) => s.lessons[f.meta.id]?.completedAt).sort((a, b) => (s.lessons[b.meta.id].completedAt ?? 0) - (s.lessons[a.meta.id].completedAt ?? 0))
  const upcoming = readyLessons.filter((f) => !s.lessons[f.meta.id]?.completedAt && f !== next).slice(0, 4)
  const isNew = Object.keys(s.lessons).length === 0
  const revision = Object.entries(s.lessons).filter(([, l]) => l.needsRevision).map(([id]) => flatById[id]).filter(Boolean)

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <Eyebrow>{isNew ? 'Welcome' : 'Your learning'}</Eyebrow>
          <h1 className="text-3xl font-semibold tracking-tight text-ink">{isNew ? 'Learn Go by seeing it run.' : 'Pick up where you left off.'}</h1>
          <p className="mt-1 max-w-2xl text-ink-2">
            {isNew
              ? 'A visual, hands-on path from your first Go program to production systems. Every example runs on the real Go toolchain; every simulation is labeled as one.'
              : `Level ${curLevel.number} · ${curLevel.title}. ${comp.done} of ${comp.ready} available lessons complete.`}
          </p>
        </div>
        <div className="text-right">
          <p className="text-xs text-ink-3">Rank {rank.level}</p>
          <p className="font-semibold text-ink">{rank.name}</p>
          {rank.next !== undefined && <ProgressBar className="mt-1 w-40" value={(xp - rank.floor) / (rank.next - rank.floor)} label="XP to next rank" />}
          <p className="mt-0.5 text-[11px] text-ink-3">{xp} XP{rank.next !== undefined && ` · ${rank.next - xp} to ${rank.nextName}`}</p>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          {next ? (
            <>
              <Eyebrow>{s.lessons[next.meta.id]?.firstVisitedAt ? 'Continue' : 'Recommended next'}</Eyebrow>
              <h2 className="text-xl font-semibold text-ink">{next.meta.title}</h2>
              <p className="mt-0.5 text-sm text-ink-3">Level {next.level.number} · Module {next.module.number}: {next.module.title} · ~{next.meta.minutes} min</p>
              <p className="mt-2 text-ink-2">{next.meta.summary}</p>
              {next.lesson && (
                <ul className="mt-3 space-y-1 text-sm text-ink-2">
                  {next.lesson.objectives.slice(0, 4).map((o) => <li key={o} className="flex gap-2"><span aria-hidden className="text-accent">→</span>{o}</li>)}
                </ul>
              )}
              <div className="mt-4 flex flex-wrap gap-2">
                <ButtonLink to={`/lesson/${next.meta.id}`}>{s.lessons[next.meta.id]?.firstVisitedAt ? 'Continue lesson' : 'Start lesson'} →</ButtonLink>
                <ButtonLink to="/roadmap" variant="ghost">View roadmap</ButtonLink>
              </div>
            </>
          ) : readyLessons.length ? (
            <>
              <Eyebrow>All available lessons complete</Eyebrow>
              <h2 className="text-xl font-semibold text-ink">You've finished every lesson written so far.</h2>
              <p className="mt-2 text-ink-2">Build a project, run your reviews, or read ahead in the planned outlines.</p>
              <div className="mt-4 flex gap-2"><ButtonLink to="/projects">Projects</ButtonLink><ButtonLink to="/review" variant="ghost">Review</ButtonLink></div>
            </>
          ) : (
            <p className="text-ink-2">Lesson content is loading into the course. Check the roadmap.</p>
          )}
        </Card>
        <Card>
          <Eyebrow>Course completion</Eyebrow>
          <p className="text-3xl font-semibold tabular-nums text-ink">{Math.round(comp.pct * 100)}%</p>
          <p className="text-xs text-ink-3">{comp.done} of {comp.total} lessons in the full curriculum</p>
          <ProgressBar className="mt-2" value={comp.pct} label="Course completion" />
          <p className="mt-3 text-xs text-ink-3">{comp.ready} lessons are written so far; the rest are outlined and marked <em>planned</em>.</p>
          <ul className="mt-3 space-y-1.5">
            {comp.byLevel.map((b) => (
              <li key={b.level.id} className="flex items-center gap-2 text-xs">
                <span className="w-6 text-ink-3">L{b.level.number}</span>
                <ProgressBar className="flex-1" value={b.total ? b.done / b.total : 0} label={`Level ${b.level.number} completion`} tone="ok" />
                <span className="w-12 text-right tabular-nums text-ink-3">{b.done}/{b.total}</span>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <Card>
        <div className="grid grid-cols-2 gap-6 sm:grid-cols-3 lg:grid-cols-6">
          <Stat label="Streak" value={`${streak.streak} d`} sub={`best ${streak.best} d`} />
          <Stat label="Active time" value={fmtDuration(totalTime(s))} sub="approx., focused tab only" />
          <Stat label="Quiz accuracy" value={quiz.answered ? `${Math.round(quiz.accuracy * 100)}%` : '—'} sub={`${quiz.answered} answered, first try`} />
          <Stat label="Exercises" value={`${ex.passed}/${ex.total}`} sub="passed with real Go" />
          <Stat label="Reviews due" value={String(due.length)} sub="spaced repetition" />
          <Stat label="Badges" value={String(earned.length)} sub="earned" />
        </div>
        <div className="mt-5 border-t border-line pt-4">
          <p className="mb-2 text-xs text-ink-3">Last 12 weeks</p>
          <Heatmap activeDays={s.activeDays} />
        </div>
      </Card>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card>
          <Eyebrow>Skill map</Eyebrow>
          <p className="mb-3 text-xs text-ink-3">Demonstrated: completion, first-try quiz accuracy, exercises passed without the solution.</p>
          <SkillRadar skills={skills} />
        </Card>
        <Card>
          <Eyebrow>Up next</Eyebrow>
          {upcoming.length ? (
            <ul className="space-y-2">
              {upcoming.map((f) => (
                <li key={f.meta.id}><Link to={`/lesson/${f.meta.id}`} className="group flex items-start gap-2.5"><StatusDot status="ready" /><span><span className="block text-sm text-ink group-hover:text-accent">{f.meta.title}</span><span className="text-xs text-ink-3">{f.module.title}</span></span></Link></li>
              ))}
            </ul>
          ) : <p className="text-sm text-ink-3">Nothing queued.</p>}
          <div className="mt-5">
            <Eyebrow>Needs revision</Eyebrow>
            {revision.length || due.length ? (
              <ul className="space-y-1.5 text-sm">
                {[...new Set([...due, ...revision.map((r) => r.meta.id)])].slice(0, 5).map((id) => (
                  <li key={id}><Link to="/review" className="text-ink hover:text-accent">{flatById[id]?.meta.title}</Link>{due.includes(id) && <span className="ml-1 text-xs text-accent">due</span>}</li>
                ))}
              </ul>
            ) : <p className="text-sm text-ink-3">Nothing flagged. Lessons you struggle with show up here.</p>}
          </div>
        </Card>
        <Card>
          <Eyebrow>Recently completed</Eyebrow>
          {completed.length ? (
            <ul className="space-y-2">
              {completed.slice(0, 5).map((f) => (
                <li key={f.meta.id}><Link to={`/lesson/${f.meta.id}`} className="flex items-start gap-2.5 text-sm text-ink hover:text-accent"><StatusDot status="done" />{f.meta.title}</Link></li>
              ))}
            </ul>
          ) : <p className="text-sm text-ink-3">Complete a lesson by answering its quiz and passing an exercise.</p>}
          <div className="mt-5">
            <Eyebrow>Milestones</Eyebrow>
            {earned.length ? (
              <ul className="flex flex-wrap gap-1.5">{earned.slice(0, 8).map((b) => <li key={b.id} title={b.description} className="rounded-full border border-line px-2.5 py-0.5 text-xs text-ink-2">★ {b.title}</li>)}</ul>
            ) : <p className="text-sm text-ink-3">Badges appear as you hit milestones.</p>}
            <Link to="/settings#badges" className="mt-2 inline-block text-xs text-accent hover:underline">All badges →</Link>
          </div>
        </Card>
      </div>
    </div>
  )
}
