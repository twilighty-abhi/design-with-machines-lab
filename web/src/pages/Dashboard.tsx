import { Link } from 'react-router-dom'
import { useProgress } from '../store/progress.ts'
import { prodStages, projectIndex as projects, tracks } from '../content/catalog.ts'
import type { TrackId } from '../types/content.ts'
import {
  badges, challengeStats, completion, dueReviews, exerciseStats, quizStats, rankOf, recommendNext, skillMap, streakOf, totalTime, weakSkills, xpOf,
} from '../lib/stats.ts'
import { flatById, flatLessons } from '../lib/course.ts'
import { useLessonState } from '../lib/useLesson.ts'
import { ButtonLink, Card, Eyebrow, ProgressBar, StatusDot, fmtDuration } from '../components/ui.tsx'
import { Icon } from '../components/icons.tsx'
import { storyEntries, storyParts } from '../content/stories/catalog.ts'
import { availableStories } from '../content/stories/load.ts'
import { StoryThumb } from '../viz/scene/Thumb.tsx'
import { Mascot } from '../components/brand/Mascot.tsx'

/** The first objectives of a lesson. They live in the lesson body, so this loads that lesson's chunk (the one the learner opens next). */
function LessonObjectives({ id }: { id: string }) {
  const { lesson, error } = useLessonState(id)
  if (error) return null
  if (!lesson) return <div className="mt-1 h-10 animate-pulse rounded bg-surface-2" aria-label="Loading objectives" />
  return <ul className="mt-1 space-y-0.5 text-xs text-ink-2">{lesson.objectives.slice(0, 3).map((o) => <li key={o} className="flex gap-1.5"><span aria-hidden className="text-accent">→</span>{o}</li>)}</ul>
}

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div>
      <p className="text-xs text-ink-3">{label}</p>
      <p className="mt-0.5 text-2xl font-semibold tabular-nums tracking-tight text-ink">{value}</p>
      {sub && <p className="text-xs text-ink-3">{sub}</p>}
    </div>
  )
}

type Skill = ReturnType<typeof skillMap>[number]
function SkillBars({ skills }: { skills: Skill[] }) {
  return (
    <ul className="space-y-2.5">
      {skills.map((s) => (
        <li key={s.id}>
          <div className="flex items-baseline justify-between gap-2 text-sm">
            <span className={s.available ? 'text-ink' : 'text-ink-3'}>{s.label}</span>
            <span className="shrink-0 text-xs tabular-nums text-ink-3">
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

function TrackCard({ track }: { track: TrackId }) {
  const s = useProgress()
  const meta = tracks.find((t) => t.id === track)!
  if (track === 'prod') {
    const ps = projects.filter((p) => p.track === 'prod')
    const done = ps.filter((p) => s.projects[p.id]?.completedAt).length
    const nextStage = prodStages.find((st) => st.projectIds.some((id) => !s.projects[id]?.completedAt))
    const nextProject = nextStage?.projectIds.map((id) => projects.find((p) => p.id === id)).find((p) => p && !s.projects[p.id]?.completedAt)
    return (
      <Card className="flex flex-col">
        <Eyebrow>Track C · {meta.short}</Eyebrow>
        <h3 className="font-semibold text-ink">{meta.title}</h3>
        <p className="mt-1 text-xs text-ink-3">{done}/{ps.length} combined projects complete</p>
        <ProgressBar className="mt-2" value={ps.length ? done / ps.length : 0} label={`${meta.title} progress`} tone="ok" />
        <div className="mt-3 flex-1 text-sm">
          {nextProject ? (<><p className="text-xs text-ink-3">Next: {nextStage!.title}</p><Link to={`/projects/${nextProject.id}`} className="font-medium text-ink hover:text-accent">{nextProject.title}</Link></>) : <p className="text-ink-3">Projects combine both tracks — start once you have some Go and system design basics.</p>}
        </div>
        <Link to="/roadmap?track=prod" className="mt-3 text-xs text-accent hover:underline">Open path →</Link>
      </Card>
    )
  }
  const comp = completion(s, track)
  const next = recommendNext(s, track)
  return (
    <Card className="flex flex-col">
      <Eyebrow>{track === 'go' ? 'Track A' : 'Track B'} · {meta.short}</Eyebrow>
      <h3 className="font-semibold text-ink">{meta.title}</h3>
      <p className="mt-1 text-xs text-ink-3">{comp.done}/{comp.total} lessons · {comp.ready} written so far</p>
      <ProgressBar className="mt-2" value={comp.pct} label={`${meta.title} progress`} tone="ok" />
      <div className="mt-3 flex-1 text-sm">
        {next ? (<><p className="text-xs text-ink-3">{s.lessons[next.meta.id]?.firstVisitedAt ? 'Continue' : 'Next'} · {next.level.id.toUpperCase()} · {next.module.title}</p><Link to={`/lesson/${next.meta.id}`} className="font-medium text-ink hover:text-accent">{next.meta.title}</Link></>) : <p className="text-ink-3">{comp.ready ? 'All written lessons complete.' : 'Lessons are being written.'}</p>}
      </div>
      <Link to={`/roadmap?track=${track}`} className="mt-3 text-xs text-accent hover:underline">Open roadmap →</Link>
    </Card>
  )
}

/** Stories: the next unfinished story, with a picture of its first scene. */
function StoriesCard() {
  const done = useProgress((s) => s.storiesDone)
  const list = storyEntries.filter((e) => availableStories.has(e.id))
  if (!list.length) return null
  const finished = list.filter((e) => done?.[e.id]?.completedAt).length
  const next = list.find((e) => !done?.[e.id]?.completedAt)
  const started = next && done?.[next.id]
  const part = next && storyParts.find((p) => p.id === next.part)
  return (
    <section className="card grid overflow-hidden md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
      {next && <Link to={`/stories/${next.id}${started?.step ? `?step=${started.step + 1}` : ''}`} aria-label={`Open story: ${next.title}`}><StoryThumb id={next.id} className="h-full min-h-40 border-b border-line md:border-b-0 md:border-r" /></Link>}
      <div className={'flex flex-col p-5 ' + (next ? '' : 'md:col-span-2')}>
        <Eyebrow>Stories · animated system design</Eyebrow>
        {next ? (
          <>
            <h3 className="text-lg font-semibold leading-snug text-ink">{next.title}</h3>
            <p className="mt-0.5 text-xs text-ink-3">{started ? `Continue at step ${(started.step ?? 0) + 1}` : finished ? 'Next story' : 'Start here'} · {part?.title} · {next.minutes} min</p>
            <p className="mt-2 flex-1 text-sm leading-relaxed text-ink-2">{next.summary}</p>
          </>
        ) : <p className="flex-1 text-sm text-ink-2">Every written story is finished. New ones appear here as they are added.</p>}
        <div className="mt-4 flex flex-wrap items-center gap-3">
          {next && <ButtonLink to={`/stories/${next.id}${started?.step ? `?step=${started.step + 1}` : ''}`}>{started ? 'Continue' : 'Watch'} →</ButtonLink>}
          <Link to="/stories" className="text-sm text-accent-ink hover:underline">All stories</Link>
          <span className="ml-auto flex items-center gap-2 text-xs tabular-nums text-ink-3">
            <ProgressBar value={finished / list.length} label="Stories finished" tone="ok" className="w-24" />{finished}/{list.length}
          </span>
        </div>
      </div>
    </section>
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
  const ch = challengeStats(s)
  const next = recommendNext(s)
  const due = dueReviews(s)
  const goSkills = skillMap(s, 'go')
  const sdSkills = skillMap(s, 'sd')
  const taught = [...goSkills, ...sdSkills].filter((k) => k.available)
  const combined = taught.length ? taught.reduce((a, k) => a + k.proficiency, 0) / taught.length : 0
  const weak = weakSkills(s)
  const earned = badges(s).filter((b) => b.earned)
  const completed = flatLessons.filter((f) => s.lessons[f.meta.id]?.completedAt).sort((a, b) => (s.lessons[b.meta.id].completedAt ?? 0) - (s.lessons[a.meta.id].completedAt ?? 0))
  const doneProjects = projects.filter((p) => s.projects[p.id]?.completedAt)
  const isNew = Object.keys(s.lessons).length === 0
  const objectives = (['go', 'sd'] as const).map((t) => recommendNext(s, t)).filter((f): f is NonNullable<typeof f> => !!f?.summary)

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      {/* Greeting and rank. When the rank wraps under the greeting (tablet and phone) it becomes a
          full-width row with the bar, instead of a right-aligned block floating under the mascot. */}
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <div className="flex min-w-0 flex-[1_1_32rem] items-center gap-4">
          <Mascot pose="hello" size={88} className="hidden shrink-0 sm:block" />
          <div className="min-w-0">
            <Eyebrow>{isNew ? 'Welcome' : 'Your learning'}</Eyebrow>
            <h1 className="text-[1.75rem] font-semibold leading-tight tracking-tight text-ink sm:text-3xl">{isNew ? 'Learn Go and system design by seeing them run.' : 'Pick up where you left off.'}</h1>
            <p className="mt-1.5 max-w-2xl text-ink-2">
              {isNew
                ? 'Two tracks — Go engineering and system design — joined by production projects. Go examples run on the real toolchain; simulations are always labeled as simulations.'
                : `${comp.done} of ${comp.ready} written lessons complete across both tracks.`}
            </p>
          </div>
        </div>
        <div className="flex w-full items-center gap-3 rounded-xl border border-line bg-surface px-4 py-3 shadow-card min-[52rem]:w-auto min-[52rem]:flex-col min-[52rem]:items-end min-[52rem]:gap-0 min-[52rem]:border-0 min-[52rem]:bg-transparent min-[52rem]:p-0 min-[52rem]:text-right min-[52rem]:shadow-none">
          <div className="min-w-0 shrink-0">
            <p className="text-xs text-ink-3">Rank {rank.level}</p>
            <p className="font-semibold text-ink">{rank.name}</p>
          </div>
          <div className="min-w-0 flex-1 min-[52rem]:flex-none">
            {rank.next !== undefined && <ProgressBar className="mt-1 w-full min-[52rem]:w-40" value={(xp - rank.floor) / (rank.next - rank.floor)} label="XP to next rank" />}
            <p className="mt-0.5 text-xs text-ink-3">{xp} XP{rank.next !== undefined && ` · ${rank.next - xp} to ${rank.nextName}`}</p>
          </div>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        {next && (
          <section className="rounded-2xl border border-accent/30 bg-accent-soft/40 p-6 shadow-card lg:col-span-2">
            <Eyebrow>{s.lessons[next.meta.id]?.firstVisitedAt ? 'Continue where you stopped' : 'Start here'}</Eyebrow>
            <h2 className="text-2xl font-semibold leading-snug tracking-tight text-ink">{next.meta.title}</h2>
            <p className="mt-1 text-sm text-ink-3">{next.level.track === 'sd' ? 'System design' : 'Go'} · {next.level.id.toUpperCase()} · {next.module.title} · ~{next.meta.minutes} min</p>
            <p className="mt-3 max-w-xl text-[0.9375rem] leading-relaxed text-ink-2">{next.meta.summary}</p>
            <div className="mt-5 flex flex-wrap items-center gap-2">
              <ButtonLink to={`/lesson/${next.meta.id}`} size="lg">{s.lessons[next.meta.id]?.firstVisitedAt ? 'Continue' : 'Start'} →</ButtonLink>
              <ButtonLink to="/roadmap" variant="ghost" size="lg">Roadmap</ButtonLink>
            </div>
          </section>
        )}
        <Card className={'flex flex-col ' + (next ? '' : 'lg:col-span-3')}>
          <Eyebrow>Today</Eyebrow>
          <ul className="flex-1 space-y-3 text-sm">
            <li className="flex items-start gap-3">
              <span className={'mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ' + (due.length ? 'bg-accent text-on-accent' : 'bg-surface-2 text-ink-3')}><Icon name="review" size={16} /></span>
              <span className="min-w-0">
                <span className="block font-semibold text-ink">{due.length ? `${due.length} lesson${due.length > 1 ? 's' : ''} to review` : 'No reviews due'}</span>
                <span className="block text-ink-3">{due.length ? 'A few minutes now keeps them in memory.' : 'Finished lessons come back here just before you would forget them.'}</span>
                {due.length > 0 && <Link to="/review" className="mt-1 inline-block font-medium text-accent-ink hover:underline">Review now →</Link>}
              </span>
            </li>
            <li className="flex items-start gap-3">
              <span className={'mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ' + (streak.activeToday ? 'bg-ok text-on-accent' : 'bg-surface-2 text-ink-3')}><Icon name="flame" size={16} /></span>
              <span className="min-w-0">
                <span className="block font-semibold text-ink">{streak.streak}-day streak{streak.activeToday && ' · done for today'}</span>
                <span className="block text-ink-3">{streak.activeToday ? `Best so far: ${streak.best} days.` : 'Answer one question or run one program to count today.'}</span>
              </span>
            </li>
          </ul>
        </Card>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <TrackCard track="go" />
        <TrackCard track="sd" />
        <TrackCard track="prod" />
      </div>

      <StoriesCard />

      <Card>
        <div className="grid grid-cols-2 gap-6 sm:grid-cols-3 lg:grid-cols-7">
          <Stat label="Streak" value={`${streak.streak} d`} sub={`best ${streak.best} d`} />
          <Stat label="Active time" value={fmtDuration(totalTime(s))} sub="approx., focused tab only" />
          <Stat label="Quiz accuracy" value={quiz.answered ? `${Math.round(quiz.accuracy * 100)}%` : '—'} sub={`${quiz.answered} answered, first try`} />
          <Stat label="Exercises" value={`${ex.passed}/${ex.total}`} sub="passed with real Go" />
          <Stat label="Challenges" value={`${ch.done}/${ch.total}`} sub="system design" />
          <Stat label="Reviews due" value={String(due.length)} sub="spaced repetition" />
          <Stat label="Badges" value={String(earned.length)} sub="earned" />
        </div>
        <div className="mt-5 border-t border-line pt-4">
          <p className="mb-2 text-xs text-ink-3">Last 12 weeks</p>
          <Heatmap activeDays={s.activeDays} />
        </div>
      </Card>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <Eyebrow>Engineering skill map</Eyebrow>
            <span className="text-xs text-ink-3">Combined: <span className="font-semibold tabular-nums text-ink">{Math.round(combined * 100)}%</span> across {taught.length} taught skills</span>
          </div>
          <p className="mb-4 text-xs text-ink-3">Demonstrated proficiency: completion, first-try quiz accuracy, and exercises passed without viewing the solution.</p>
          <div className="grid gap-6 md:grid-cols-2">
            <div><p className="mb-2 text-sm font-medium text-ink">Go engineering</p><SkillBars skills={goSkills} /></div>
            <div><p className="mb-2 text-sm font-medium text-ink">System design</p><SkillBars skills={sdSkills} /></div>
          </div>
        </Card>
        <div className="space-y-4">
          <Card>
            <Eyebrow>Current objectives</Eyebrow>
            {objectives.length ? objectives.map((f) => (
              <div key={f.meta.id} className="mb-3 last:mb-0">
                <Link to={`/lesson/${f.meta.id}`} className="text-sm font-medium text-ink hover:text-accent">{f.meta.title}</Link>
                <LessonObjectives id={f.meta.id} />
              </div>
            )) : <p className="text-sm text-ink-3">Start a lesson to see its objectives here.</p>}
          </Card>
          <Card>
            <Eyebrow>Skills requiring revision</Eyebrow>
            {weak.length || due.length ? (
              <ul className="space-y-1.5 text-sm">
                {weak.slice(0, 4).map((k) => <li key={k.id} className="flex justify-between gap-2"><span className="text-ink">{k.label}</span><span className="text-xs text-ink-3">{k.flagged ? `${k.flagged} flagged` : `${Math.round(k.proficiency * 100)}%`}</span></li>)}
                {due.length > 0 && <li><Link to="/review" className="text-xs text-accent hover:underline">{due.length} review{due.length > 1 ? 's' : ''} due →</Link></li>}
              </ul>
            ) : <p className="text-sm text-ink-3">Nothing weak yet. Struggled-with lessons and low-scoring skills show up here.</p>}
          </Card>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card>
          <Eyebrow>Recently completed lessons</Eyebrow>
          {completed.length ? (
            <ul className="space-y-2">{completed.slice(0, 5).map((f) => <li key={f.meta.id}><Link to={`/lesson/${f.meta.id}`} className="flex items-start gap-2.5 text-sm text-ink hover:text-accent"><StatusDot status="done" />{f.meta.title}</Link></li>)}</ul>
          ) : <p className="text-sm text-ink-3">Complete a lesson by answering its quiz and passing an exercise.</p>}
        </Card>
        <Card>
          <Eyebrow>Completed projects</Eyebrow>
          {doneProjects.length ? (
            <ul className="space-y-1.5 text-sm">{doneProjects.map((p) => <li key={p.id}><Link to={`/projects/${p.id}`} className="text-ink hover:text-accent">✓ {p.title}</Link></li>)}</ul>
          ) : <p className="text-sm text-ink-3">Tick off milestone tasks in a project to complete it.</p>}
          <Link to="/projects" className="mt-3 inline-block text-xs text-accent hover:underline">All projects →</Link>
        </Card>
        <Card>
          <Eyebrow>Milestones</Eyebrow>
          {earned.length ? (
            <ul className="flex flex-wrap gap-1.5">{earned.slice(0, 10).map((b) => <li key={b.id} title={b.description} className="rounded-full border border-line px-2.5 py-0.5 text-xs text-ink-2">★ {b.title}</li>)}</ul>
          ) : <p className="text-sm text-ink-3">Badges appear as you hit milestones.</p>}
          <Link to="/settings#badges" className="mt-3 inline-block text-xs text-accent hover:underline">All badges →</Link>
          {s.lastLessonId && flatById[s.lastLessonId] && <p className="mt-4 text-xs text-ink-3">Last visited: <Link className="text-ink-2 hover:text-accent" to={`/lesson/${s.lastLessonId}`}>{flatById[s.lastLessonId].meta.title}</Link></p>}
        </Card>
      </div>
    </div>
  )
}
