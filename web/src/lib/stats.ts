/**
 * Derived learning statistics. Pure functions of the persisted progress state,
 * so nothing here can drift from the underlying facts.
 */
import { levels, projects } from '../content/index.ts'
import type { Lesson, SkillId } from '../types/content.ts'
import { dayKey, type LessonProgress, useProgress } from '../store/progress.ts'
import { flatLessons, readyLessons, type FlatLesson } from './course.ts'

type P = ReturnType<typeof useProgress.getState>

export const XP = { lesson: 50, quizFirstTry: 10, exercise: 30, projectTask: 15, project: 150 }

export function quizScore(lesson: Lesson, lp?: LessonProgress) {
  const n = lesson.quiz.length
  if (!n || !lp) return { answered: 0, firstTry: 0, total: n, score: 0 }
  const recs = Object.values(lp.quiz)
  const firstTry = recs.filter((r) => r.firstTry).length
  return { answered: recs.length, firstTry, total: n, score: firstTry / n }
}

/** Completion rule: every quiz question answered and at least one exercise passed. */
export function completionState(lesson: Lesson, lp?: LessonProgress) {
  const q = quizScore(lesson, lp)
  const quizDone = q.answered >= q.total
  const exercisePassed = lesson.exercises.some((e) => lp?.exercises[e.id]?.passed)
  return { quizDone, exercisePassed, eligible: quizDone && exercisePassed, quiz: q }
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

export function completion(s: P) {
  const total = flatLessons.length
  const ready = readyLessons.length
  const done = flatLessons.filter((f) => s.lessons[f.meta.id]?.completedAt).length
  const byLevel = levels.map((lv) => {
    const ls = flatLessons.filter((f) => f.level.id === lv.id)
    const r = ls.filter((f) => f.lesson)
    return { level: lv, total: ls.length, ready: r.length, done: ls.filter((f) => s.lessons[f.meta.id]?.completedAt).length }
  })
  return { total, ready, done, pct: total ? done / total : 0, readyPct: ready ? flatLessons.filter((f) => f.lesson && s.lessons[f.meta.id]?.completedAt).length / ready : 0, byLevel }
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
  const total = readyLessons.reduce((n, f) => n + (f.lesson?.exercises.length ?? 0), 0)
  let passed = 0, attempted = 0
  for (const f of readyLessons) {
    const lp = s.lessons[f.meta.id]
    for (const e of f.lesson?.exercises ?? []) {
      const r = lp?.exercises[e.id]
      if (r?.attempts) attempted++
      if (r?.passed) passed++
    }
  }
  return { total, passed, attempted }
}

export const SKILLS: { id: SkillId; label: string }[] = [
  { id: 'fundamentals', label: 'Go fundamentals' },
  { id: 'data-structures', label: 'Data structures' },
  { id: 'interfaces', label: 'Interfaces' },
  { id: 'errors', label: 'Error handling' },
  { id: 'concurrency', label: 'Concurrency' },
  { id: 'networking', label: 'Networking' },
  { id: 'testing', label: 'Testing' },
  { id: 'backend', label: 'Backend development' },
  { id: 'performance', label: 'Performance' },
  { id: 'production', label: 'Production engineering' },
]

/**
 * Per skill:
 *  - available: ready lessons teaching it
 *  - proficiency (demonstrated): mean over those lessons of
 *      0.4·completed + 0.3·quiz first-try accuracy + 0.3·exercise pass ratio (solutions revealed don't count)
 *  - confidence (self-reported): mean of 1–5 ratings, null if none
 */
export function skillMap(s: P) {
  return SKILLS.map(({ id, label }) => {
    const ls = readyLessons.filter((f) => f.lesson!.skills.includes(id))
    if (!ls.length) return { id, label, available: 0, proficiency: 0, confidence: null as number | null }
    let sum = 0
    const conf: number[] = []
    for (const f of ls) {
      const lesson = f.lesson!
      const lp = s.lessons[lesson.id]
      if (!lp) continue
      const q = quizScore(lesson, lp)
      const exPassed = lesson.exercises.filter((e) => lp.exercises[e.id]?.passed && !lp.exercises[e.id]?.solutionRevealed).length
      sum += (lp.completedAt && !lp.skipped ? 0.4 : 0) + 0.3 * q.score + 0.3 * (lesson.exercises.length ? exPassed / lesson.exercises.length : 0)
      if (lp.confidence) conf.push(lp.confidence)
    }
    return { id, label, available: ls.length, proficiency: sum / ls.length, confidence: conf.length ? conf.reduce((a, b) => a + b, 0) / conf.length : null }
  })
}

/** Recommended next lesson: first ready lesson (course order) not completed; prefer continuing the last one. */
export function recommendNext(s: P): FlatLesson | undefined {
  const last = s.lastLessonId ? readyLessons.find((f) => f.meta.id === s.lastLessonId) : undefined
  if (last && !s.lessons[last.meta.id]?.completedAt) return last
  return readyLessons.find((f) => !s.lessons[f.meta.id]?.completedAt)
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
  out.push({ id: 'projects-' + projects.length, title: 'Builder', description: 'Complete five projects', earned: done >= 5 })
  return out
}
