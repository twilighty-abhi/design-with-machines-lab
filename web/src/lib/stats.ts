/**
 * Derived learning statistics. Pure functions of the persisted progress state,
 * so nothing here can drift from the underlying facts.
 */
import { STATIC_SITE } from './site.ts'
import { challengeIds, levels, projectIndex } from '../content/catalog.ts'
import type { LessonSummary, SkillId, TrackId } from '../types/content.ts'
import { dayKey, type LessonProgress, useProgress } from '../store/progress.ts'
import { flatLessons, readyLessons, type FlatLesson } from './course.ts'

type P = ReturnType<typeof useProgress.getState>

export const XP = { lesson: 50, quizFirstTry: 10, exercise: 30, projectTask: 15, project: 150, challenge: 120 }

export function quizScore(lesson: Pick<LessonSummary, 'quizCount'>, lp?: LessonProgress) {
  const n = lesson.quizCount
  if (!n || !lp) return { answered: 0, firstTry: 0, total: n, score: 0 }
  const recs = Object.values(lp.quiz)
  const firstTry = recs.filter((r) => r.firstTry).length
  return { answered: recs.length, firstTry, total: n, score: firstTry / n }
}

/** Completion rule: every quiz question answered and at least one exercise passed (quiz only on the website, which cannot grade code). */
export function completionState(lesson: Pick<LessonSummary, 'quizCount' | 'exerciseIds'>, lp?: LessonProgress) {
  const q = quizScore(lesson, lp)
  const quizDone = q.answered >= q.total
  const exercisePassed = lesson.exerciseIds.some((e) => lp?.exercises[e]?.passed)
  return { quizDone, exercisePassed, eligible: quizDone && (STATIC_SITE || exercisePassed), quiz: q }
}

export function xpOf(s: P) {
  let xp = 0
  for (const f of readyLessons) {
    const lp = s.lessons[f.meta.id]
    if (!lp) continue
    if (lp.completedAt && !lp.skipped) xp += XP.lesson
    xp += Object.values(lp.quiz).filter((r) => r.firstTry).length * XP.quizFirstTry
    xp += Object.entries(lp.exercises).filter(([, r]) => r.passed && !r.solutionRevealed).length * XP.exercise
  }
  for (const c of Object.values(s.challenges ?? {})) if (c.completedAt) xp += XP.challenge
  for (const p of Object.values(s.projects)) {
    xp += Object.values(p.tasks).filter(Boolean).length * XP.projectTask
    if (p.completedAt) xp += XP.project
  }
  return xp
}

const RANKS = [
  { xp: 0, name: 'Gopher in training' },
  { xp: 300, name: 'Apprentice' },
  { xp: 900, name: 'Practitioner' },
  { xp: 2000, name: 'Engineer' },
  { xp: 4000, name: 'Senior Gopher' },
  { xp: 8000, name: 'Go Expert' },
]
export function rankOf(xp: number) {
  let i = 0
  while (i + 1 < RANKS.length && xp >= RANKS[i + 1].xp) i++
  const next = RANKS[i + 1]
  return { level: i + 1, name: RANKS[i].name, xp, floor: RANKS[i].xp, next: next?.xp, nextName: next?.name }
}

export function streakOf(s: P) {
  const days = s.activeDays
  let streak = 0
  const d = new Date()
  // today counts if active; otherwise streak continues from yesterday
  if (!days[dayKey(d.getTime())]) d.setDate(d.getDate() - 1)
  while (days[dayKey(d.getTime())]) {
    streak++
    d.setDate(d.getDate() - 1)
  }
  let best = 0, run = 0, prev: number | undefined
  for (const k of Object.keys(days).sort()) {
    const t = new Date(k + 'T00:00:00').getTime()
    run = prev !== undefined && Math.round((t - prev) / 86_400_000) === 1 ? run + 1 : 1
    best = Math.max(best, run)
    prev = t
  }
  return { streak, best, activeToday: !!days[dayKey()] }
}

export const inTrack = (track?: TrackId) => (f: FlatLesson) => !track || (f.level.track ?? 'go') === track

export function completion(s: P, track?: TrackId) {
  const all = flatLessons.filter(inTrack(track))
  const readyL = readyLessons.filter(inTrack(track))
  const total = all.length
  const ready = readyL.length
  const done = all.filter((f) => s.lessons[f.meta.id]?.completedAt).length
  const byLevel = levels.filter((lv) => !track || (lv.track ?? 'go') === track).map((lv) => {
    const ls = flatLessons.filter((f) => f.level.id === lv.id)
    const r = ls.filter((f) => f.summary)
    return { level: lv, total: ls.length, ready: r.length, done: ls.filter((f) => s.lessons[f.meta.id]?.completedAt).length }
  })
  return { total, ready, done, pct: total ? done / total : 0, readyPct: ready ? readyL.filter((f) => s.lessons[f.meta.id]?.completedAt).length / ready : 0, byLevel }
}

export function quizStats(s: P) {
  let answered = 0, firstTry = 0
  for (const f of readyLessons) {
    const lp = s.lessons[f.meta.id]
    if (!lp) continue
    const r = Object.values(lp.quiz)
    answered += r.length
    firstTry += r.filter((x) => x.firstTry).length
  }
  return { answered, firstTry, accuracy: answered ? firstTry / answered : 0 }
}

export function exerciseStats(s: P) {
  const total = readyLessons.reduce((n, f) => n + (f.summary?.exerciseIds.length ?? 0), 0)
  let passed = 0, attempted = 0
  for (const f of readyLessons) {
    const lp = s.lessons[f.meta.id]
    for (const e of f.summary?.exerciseIds ?? []) {
      const r = lp?.exercises[e]
      if (r?.attempts) attempted++
      if (r?.passed) passed++
    }
  }
  return { total, passed, attempted }
}

export const SKILLS: { id: SkillId; label: string; track: TrackId }[] = [
  { id: 'fundamentals', label: 'Go fundamentals', track: 'go' },
  { id: 'data-structures', label: 'Data structures', track: 'go' },
  { id: 'interfaces', label: 'Interfaces', track: 'go' },
  { id: 'errors', label: 'Error handling', track: 'go' },
  { id: 'concurrency', label: 'Concurrency', track: 'go' },
  { id: 'networking', label: 'Networking', track: 'go' },
  { id: 'testing', label: 'Testing', track: 'go' },
  { id: 'backend', label: 'Backend development', track: 'go' },
  { id: 'performance', label: 'Performance', track: 'go' },
  { id: 'production', label: 'Production engineering', track: 'go' },
  { id: 'cs-foundations', label: 'CS & networking foundations', track: 'sd' },
  { id: 'architecture', label: 'Software architecture', track: 'sd' },
  { id: 'databases', label: 'Database systems', track: 'sd' },
  { id: 'distributed', label: 'Distributed systems', track: 'sd' },
  { id: 'scalability', label: 'Scalability & performance', track: 'sd' },
  { id: 'cloud', label: 'Cloud & infrastructure', track: 'sd' },
  { id: 'reliability', label: 'Reliability', track: 'sd' },
  { id: 'security', label: 'Security', track: 'sd' },
  { id: 'system-design', label: 'System design practice', track: 'sd' },
]

/**
 * Per skill:
 *  - available: ready lessons teaching it
 *  - proficiency (demonstrated): mean over those lessons of
 *      0.4·completed + 0.3·quiz first-try accuracy + 0.3·exercise pass ratio (solutions revealed don't count)
 *  - confidence (self-reported): mean of 1–5 ratings, null if none
 */
export function skillMap(s: P, track?: TrackId) {
  return SKILLS.filter((k) => !track || k.track === track).map(({ id, label, track: tr }) => {
    const ls = readyLessons.filter((f) => f.summary!.skills.includes(id))
    if (!ls.length) return { id, label, track: tr, attempted: 0, available: 0, proficiency: 0, confidence: null as number | null }
    let sum = 0
    let attempted = 0
    const conf: number[] = []
    for (const f of ls) {
      const lesson = f.summary!
      const lp = s.lessons[lesson.id]
      if (!lp) continue
      if (Object.keys(lp.quiz).length || Object.keys(lp.exercises).length || lp.completedAt) attempted++
      const q = quizScore(lesson, lp)
      const exPassed = lesson.exerciseIds.filter((e) => lp.exercises[e]?.passed && !lp.exercises[e]?.solutionRevealed).length
      sum += (lp.completedAt && !lp.skipped ? 0.4 : 0) + 0.3 * q.score + 0.3 * (lesson.exerciseIds.length ? exPassed / lesson.exerciseIds.length : 0)
      if (lp.confidence) conf.push(lp.confidence)
    }
    return { id, label, track: tr, attempted, available: ls.length, proficiency: sum / ls.length, confidence: conf.length ? conf.reduce((a, b) => a + b, 0) / conf.length : null }
  })
}

/** Recommended next lesson: first ready lesson (course order) not completed; prefer continuing the last one. */
export function recommendNext(s: P, track?: TrackId): FlatLesson | undefined {
  const pool = readyLessons.filter(inTrack(track))
  const last = s.lastLessonId ? pool.find((f) => f.meta.id === s.lastLessonId) : undefined
  if (last && !s.lessons[last.meta.id]?.completedAt) return last
  // most recently visited unfinished lesson in this track, else first unfinished in course order
  const started = pool.filter((f) => s.lessons[f.meta.id]?.firstVisitedAt && !s.lessons[f.meta.id]?.completedAt)
    .sort((a, b) => (s.lessons[b.meta.id].lastVisitedAt ?? 0) - (s.lessons[a.meta.id].lastVisitedAt ?? 0))
  return started[0] ?? pool.find((f) => !s.lessons[f.meta.id]?.completedAt)
}

/** Skills that need work: attempted lessons with weak demonstrated proficiency, or lessons flagged for revision. */
export function weakSkills(s: P) {
  const flagged = new Set(Object.entries(s.lessons).filter(([, l]) => l.needsRevision).map(([id]) => id))
  return skillMap(s)
    .filter((k) => k.attempted > 0)
    .map((k) => ({ ...k, flagged: readyLessons.filter((f) => flagged.has(f.meta.id) && f.summary!.skills.includes(k.id)).length }))
    .filter((k) => k.flagged > 0 || k.proficiency < 0.5)
    .sort((a, b) => b.flagged - a.flagged || a.proficiency - b.proficiency)
}

export function challengeStats(s: P) {
  const done = challengeIds.filter((id) => s.challenges?.[id]?.completedAt).length
  const started = challengeIds.filter((id) => s.challenges?.[id]?.startedAt).length
  return { total: challengeIds.length, done, started }
}

export function dueReviews(s: P, now = Date.now()) {
  return Object.entries(s.srs)
    .filter(([id, c]) => c.due <= now && readyLessons.some((f) => f.meta.id === id))
    .sort((a, b) => a[1].due - b[1].due)
    .map(([id]) => id)
}

export function totalTime(s: P) {
  return Object.values(s.activity).reduce((a, b) => a + b, 0)
}

export interface Badge { id: string; title: string; description: string; earned: boolean; at?: number }

export function badges(s: P): Badge[] {
  const out: Badge[] = []
  const first = Object.values(s.lessons).map((l) => l.completedAt).filter(Boolean) as number[]
  out.push({ id: 'first-lesson', title: 'Hello, Go', description: 'Complete your first lesson', earned: first.length > 0, at: first.length ? Math.min(...first) : undefined })
  for (const lv of levels)
    for (const m of lv.modules) {
      const ready = m.lessons.filter((l) => l.status === 'ready')
      if (!ready.length) continue
      const done = ready.every((l) => s.lessons[l.id]?.completedAt)
      out.push({ id: 'mod-' + m.id, title: `${m.title}`, description: `Complete every lesson in L${lv.number}·M${m.number}`, earned: done && ready.length === m.lessons.length })
    }
  const st = streakOf(s)
  out.push({ id: 'streak-3', title: '3-day streak', description: 'Learn three days in a row', earned: st.best >= 3 })
  out.push({ id: 'streak-7', title: 'Week of Go', description: 'Learn seven days in a row', earned: st.best >= 7 })
  const ex = exerciseStats(s)
  out.push({ id: 'ex-10', title: 'Ten green runs', description: 'Pass 10 exercises with real Go', earned: ex.passed >= 10 })
  const done = Object.values(s.projects).filter((p) => p.completedAt).length
  out.push({ id: 'project-1', title: 'Shipped it', description: 'Complete a project', earned: done >= 1 })
  const ch = challengeStats(s)
  out.push({ id: 'challenge-1', title: 'First design', description: 'Complete a system design challenge', earned: ch.done >= 1 })
  out.push({ id: 'challenge-3', title: 'Architect', description: 'Complete three system design challenges', earned: ch.done >= 3 })
  out.push({ id: 'projects-' + projectIndex.length, title: 'Builder', description: 'Complete five projects', earned: done >= 5 })
  return out
}
