/**
 * Learner progress, persisted locally (localStorage via zustand/persist).
 * Everything the dashboard shows (XP, streak, skills, completion) is DERIVED
 * from these raw facts in src/lib/stats.ts. The persistence adapter is the
 * only storage touch-point, so cloud sync can be added later.
 */
import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import { renamedKey } from '../lib/storageKeys'

export interface QuizRecord {
  correct: boolean
  attempts: number
  /** Correct on the first attempt (used for scoring). */
  firstTry: boolean
}
export interface ExerciseRecord {
  passed: boolean
  attempts: number
  code?: string
  solutionRevealed?: boolean
  passedAt?: number
}
export interface LessonProgress {
  firstVisitedAt?: number
  lastVisitedAt?: number
  completedAt?: number
  /** Completed via "I already know this" — no XP, still counts for navigation. */
  skipped?: boolean
  /** Approximate active time on the lesson page (visible tab, recent input). */
  timeMs: number
  quiz: Record<number, QuizRecord>
  exercises: Record<string, ExerciseRecord>
  needsRevision?: boolean
  bookmarked?: boolean
  /** Self-rated confidence 1–5, asked on completion. */
  confidence?: number
}
export interface SrsCard {
  due: number // epoch ms
  intervalDays: number
  ease: number
  reps: number
  lapses: number
}
export interface ProjectProgress {
  tasks: Record<string, boolean> // `${milestoneId}:${taskIndex}`
  startedAt?: number
  completedAt?: number
  notes?: string
}

export interface ChallengeProgress {
  /** Learner's own answer per step key (e.g. 'estimation', 'api'). */
  answers: Record<string, string>
  /** Steps whose reference has been revealed (only allowed after an answer). */
  revealed: Record<string, boolean>
  /** Clarifying questions whose answer was revealed (by index). */
  clarified: Record<number, boolean>
  /** Rubric items self-assessed as met (by index). */
  rubric: Record<number, boolean>
  startedAt?: number
  completedAt?: number
}

/** A story the learner has opened (Stories). Completed = reached the last step. */
export interface StoryProgress {
  visitedAt: number
  completedAt?: number
  /** Last step seen (0-based), to resume. */
  step?: number
}

/** A practice item the learner has finished (Practice). */
export interface PracticeRecord {
  /** When it was last finished. */
  at: number
  /** Best score so far, 0–1 (first choice for incidents, right answers for drills and quick checks). */
  score?: number
  /** Picked the best option first time (incidents) or found every answer without a miss (spot). */
  best?: boolean
}

export type ThemePref = 'light' | 'dark' | 'system'

interface State {
  version: 1
  lessons: Record<string, LessonProgress>
  projects: Record<string, ProjectProgress>
  challenges: Record<string, ChallengeProgress>
  storiesDone: Record<string, StoryProgress>
  practiceDone: Record<string, PracticeRecord>
  srs: Record<string, SrsCard>
  /** Active learning ms per local day, key YYYY-MM-DD. */
  activity: Record<string, number>
  /** Days with at least one learning event (answer, run, pass, complete). */
  activeDays: Record<string, true>
  lastLessonId?: string
  drafts: Record<string, string>
  theme: ThemePref
  reduceMotion: boolean
}

interface Actions {
  visitLesson(id: string): void
  addTime(id: string, ms: number): void
  recordQuiz(id: string, q: number, correct: boolean): void
  recordExercise(id: string, exId: string, passed: boolean, code: string): void
  revealSolution(id: string, exId: string): void
  completeLesson(id: string, opts?: { skipped?: boolean; confidence?: number; quizScore?: number }): void
  uncompleteLesson(id: string): void
  setConfidence(id: string, c: number): void
  toggleBookmark(id: string): void
  toggleRevision(id: string): void
  reviewLesson(id: string, score: number): void
  toggleProjectTask(projectId: string, key: string, totalTasks: number): void
  setProjectNotes(projectId: string, notes: string): void
  saveChallengeAnswer(id: string, step: string, text: string): void
  revealChallengeStep(id: string, step: string): void
  revealClarification(id: string, index: number): void
  toggleChallengeRubric(id: string, index: number): void
  completeChallenge(id: string, done: boolean): void
  visitStory(id: string, step: number): void
  completeStory(id: string): void
  /** Record a finished practice item; keeps the best score seen. */
  completePractice(id: string, rec: { score?: number; best?: boolean }): void
  saveDraft(key: string, code: string): void
  clearDraft(key: string): void
  setTheme(t: ThemePref): void
  setReduceMotion(v: boolean): void
  importData(json: string): void
  reset(): void
}

export const dayKey = (t = Date.now()) => {
  const d = new Date(t)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
const DAY = 86_400_000

const initial: State = {
  version: 1,
  lessons: {},
  projects: {},
  challenges: {},
  storiesDone: {},
  practiceDone: {},
  srs: {},
  activity: {},
  activeDays: {},
  drafts: {},
  theme: 'system',
  reduceMotion: false,
}

/** The persisted (and exported) part of the store: data only, never the actions. */
export const DATA_KEYS = ['version', 'lessons', 'projects', 'challenges', 'storiesDone', 'practiceDone', 'srs', 'activity', 'activeDays', 'lastLessonId', 'drafts', 'theme', 'reduceMotion'] as const
export type ProgressData = Pick<State, (typeof DATA_KEYS)[number]>
export const pickData = (s: State): ProgressData => Object.fromEntries(DATA_KEYS.map((k) => [k, s[k]])) as unknown as ProgressData

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
/**
 * Validates an export before it replaces progress. Only known data fields are taken (so a file
 * can never overwrite the store's actions), each must have the right shape, and fields missing
 * from older exports (stories, practice) fall back to empty.
 */
export function parseProgressExport(json: string): ProgressData {
  let data: unknown
  try { data = JSON.parse(json) } catch { throw new Error('The file is not valid JSON.') }
  if (!isRecord(data) || data.version !== 1 || !isRecord(data.lessons)) throw new Error('Not a Design with Machines Lab progress export (version 1).')
  const out: Record<string, unknown> = { ...initial }
  for (const k of DATA_KEYS) {
    const v = data[k]
    if (v === undefined) continue
    if (k === 'version') continue
    if (k === 'lastLessonId') { if (typeof v === 'string') out[k] = v; continue }
    if (k === 'theme') { if (v === 'light' || v === 'dark' || v === 'system') out[k] = v; continue }
    if (k === 'reduceMotion') { out[k] = v === true; continue }
    if (!isRecord(v)) throw new Error(`The export's "${k}" field is not an object.`)
    out[k] = v
  }
  return out as unknown as ProgressData
}

const blankChallenge = (): ChallengeProgress => ({ answers: {}, revealed: {}, clarified: {}, rubric: {} })
const blank = (): LessonProgress => ({ timeMs: 0, quiz: {}, exercises: {} })

export const useProgress = create<State & Actions>()(
  persist(
    (set) => {
      const patchLesson = (id: string, f: (l: LessonProgress) => LessonProgress, event = false) =>
        set((s) => ({
          lessons: { ...s.lessons, [id]: f(s.lessons[id] ?? blank()) },
          ...(event ? { activeDays: { ...s.activeDays, [dayKey()]: true as const } } : {}),
        }))

      return {
        ...initial,
        visitLesson: (id) =>
          set((s) => {
            const l = s.lessons[id] ?? blank()
            const now = Date.now()
            return { lastLessonId: id, lessons: { ...s.lessons, [id]: { ...l, firstVisitedAt: l.firstVisitedAt ?? now, lastVisitedAt: now } } }
          }),
        addTime: (id, ms) =>
          set((s) => {
            const l = s.lessons[id] ?? blank()
            const k = dayKey()
            return {
              lessons: { ...s.lessons, [id]: { ...l, timeMs: l.timeMs + ms } },
              activity: { ...s.activity, [k]: (s.activity[k] ?? 0) + ms },
            }
          }),
        recordQuiz: (id, q, correct) =>
          patchLesson(id, (l) => {
            const prev = l.quiz[q]
            const rec: QuizRecord = prev
              ? { correct: prev.correct || correct, attempts: prev.attempts + 1, firstTry: prev.firstTry }
              : { correct, attempts: 1, firstTry: correct }
            return { ...l, quiz: { ...l.quiz, [q]: rec } }
          }, true),
        recordExercise: (id, exId, passed, code) =>
          patchLesson(id, (l) => {
            const prev = l.exercises[exId]
            return {
              ...l,
              exercises: {
                ...l.exercises,
                [exId]: {
                  ...prev,
                  passed: (prev?.passed ?? false) || passed,
                  attempts: (prev?.attempts ?? 0) + 1,
                  code,
                  passedAt: prev?.passedAt ?? (passed ? Date.now() : undefined),
                },
              },
            }
          }, true),
        revealSolution: (id, exId) =>
          patchLesson(id, (l) => ({
            ...l,
            exercises: { ...l.exercises, [exId]: { ...(l.exercises[exId] ?? { passed: false, attempts: 0 }), solutionRevealed: true } },
          })),
        completeLesson: (id, opts) =>
          set((s) => {
            const l = s.lessons[id] ?? blank()
            const weak = (opts?.quizScore ?? 1) < 0.7 || (opts?.confidence ?? 5) <= 2
            const card: SrsCard = s.srs[id] ?? { due: Date.now() + (weak ? 1 : 3) * DAY, intervalDays: weak ? 1 : 3, ease: 2.5, reps: 0, lapses: 0 }
            return {
              lessons: {
                ...s.lessons,
                [id]: { ...l, completedAt: l.completedAt ?? Date.now(), skipped: opts?.skipped ?? l.skipped, confidence: opts?.confidence ?? l.confidence, needsRevision: weak ? true : l.needsRevision },
              },
              srs: opts?.skipped ? s.srs : { ...s.srs, [id]: card },
              activeDays: { ...s.activeDays, [dayKey()]: true },
            }
          }),
        uncompleteLesson: (id) =>
          set((s) => {
            const { [id]: _drop, ...srs } = s.srs
            void _drop
            const l = s.lessons[id] ?? blank()
            return { srs, lessons: { ...s.lessons, [id]: { ...l, completedAt: undefined, skipped: undefined } } }
          }),
        setConfidence: (id, c) => patchLesson(id, (l) => ({ ...l, confidence: c })),
        toggleBookmark: (id) => patchLesson(id, (l) => ({ ...l, bookmarked: !l.bookmarked })),
        toggleRevision: (id) =>
          set((s) => {
            const l = s.lessons[id] ?? blank()
            const on = !l.needsRevision
            const srs = { ...s.srs }
            if (on) srs[id] = { ...(srs[id] ?? { intervalDays: 1, ease: 2.5, reps: 0, lapses: 0 }), due: Date.now(), intervalDays: 1 }
            return { srs, lessons: { ...s.lessons, [id]: { ...l, needsRevision: on } } }
          }),
        /** SM-2-style update. score in [0,1] = fraction of review questions correct. */
        reviewLesson: (id, score) =>
          set((s) => {
            const c = s.srs[id] ?? { due: Date.now(), intervalDays: 1, ease: 2.5, reps: 0, lapses: 0 }
            const good = score >= 0.8
            const ease = Math.max(1.3, c.ease + (good ? 0.1 : -0.2))
            const intervalDays = good ? (c.reps === 0 ? 3 : Math.round(c.intervalDays * ease)) : 1
            const l = s.lessons[id] ?? blank()
            return {
              srs: { ...s.srs, [id]: { due: Date.now() + intervalDays * DAY, intervalDays, ease, reps: good ? c.reps + 1 : 0, lapses: c.lapses + (good ? 0 : 1) } },
              lessons: { ...s.lessons, [id]: { ...l, needsRevision: good ? false : true } },
              activeDays: { ...s.activeDays, [dayKey()]: true },
            }
          }),
        toggleProjectTask: (pid, key, total) =>
          set((s) => {
            const p = s.projects[pid] ?? { tasks: {} }
            const tasks = { ...p.tasks, [key]: !p.tasks[key] }
            const done = Object.values(tasks).filter(Boolean).length
            return {
              projects: {
                ...s.projects,
                [pid]: { ...p, tasks, startedAt: p.startedAt ?? Date.now(), completedAt: done >= total ? (p.completedAt ?? Date.now()) : undefined },
              },
              activeDays: { ...s.activeDays, [dayKey()]: true },
            }
          }),
        setProjectNotes: (pid, notes) => set((s) => ({ projects: { ...s.projects, [pid]: { ...(s.projects[pid] ?? { tasks: {} }), notes } } })),
        saveChallengeAnswer: (id, step, text) =>
          set((s) => {
            const c = s.challenges[id] ?? blankChallenge()
            return { challenges: { ...s.challenges, [id]: { ...c, startedAt: c.startedAt ?? Date.now(), answers: { ...c.answers, [step]: text } } } }
          }),
        revealChallengeStep: (id, step) =>
          set((s) => {
            const c = s.challenges[id] ?? blankChallenge()
            if (!c.answers[step]?.trim()) return {}
            return { challenges: { ...s.challenges, [id]: { ...c, revealed: { ...c.revealed, [step]: true } } }, activeDays: { ...s.activeDays, [dayKey()]: true } }
          }),
        revealClarification: (id, i) =>
          set((s) => {
            const c = s.challenges[id] ?? blankChallenge()
            return { challenges: { ...s.challenges, [id]: { ...c, clarified: { ...c.clarified, [i]: true } } } }
          }),
        toggleChallengeRubric: (id, i) =>
          set((s) => {
            const c = s.challenges[id] ?? blankChallenge()
            return { challenges: { ...s.challenges, [id]: { ...c, rubric: { ...c.rubric, [i]: !c.rubric[i] } } } }
          }),
        completeChallenge: (id, done) =>
          set((s) => {
            const c = s.challenges[id] ?? blankChallenge()
            return { challenges: { ...s.challenges, [id]: { ...c, completedAt: done ? (c.completedAt ?? Date.now()) : undefined } }, activeDays: { ...s.activeDays, [dayKey()]: true } }
          }),
        visitStory: (id, step) =>
          set((s) => {
            const prev = s.storiesDone?.[id]
            if (prev && prev.step === step) return {}
            return { storiesDone: { ...s.storiesDone, [id]: { ...prev, visitedAt: prev?.visitedAt ?? Date.now(), step } } }
          }),
        completeStory: (id) =>
          set((s) => {
            const prev = s.storiesDone?.[id]
            if (prev?.completedAt) return {}
            return {
              storiesDone: { ...s.storiesDone, [id]: { ...prev, visitedAt: prev?.visitedAt ?? Date.now(), completedAt: Date.now() } },
              activeDays: { ...s.activeDays, [dayKey()]: true },
            }
          }),
        completePractice: (id, rec) =>
          set((s) => {
            const prev = s.practiceDone?.[id]
            const score = rec.score === undefined ? prev?.score : Math.max(prev?.score ?? 0, rec.score)
            const best = !!(prev?.best || rec.best) || undefined
            return {
              practiceDone: { ...s.practiceDone, [id]: { at: Date.now(), ...(score !== undefined ? { score } : {}), ...(best ? { best } : {}) } },
              activeDays: { ...s.activeDays, [dayKey()]: true },
            }
          }),
        saveDraft: (key, code) => set((s) => ({ drafts: { ...s.drafts, [key]: code } })),
        clearDraft: (key) =>
          set((s) => {
            const { [key]: _d, ...drafts } = s.drafts
            void _d
            return { drafts }
          }),
        setTheme: (theme) => set({ theme }),
        setReduceMotion: (reduceMotion) => set({ reduceMotion }),
        importData: (json) => set(parseProgressExport(json)),
        reset: () => set({ ...initial }),
      }
    },
    {
      name: renamedKey('go-academy:progress', 'dwm-lab:progress'),
      version: 1,
      storage: createJSONStorage(() => localStorage),
      // persist data only, not functions
      partialize: (s) => pickData(s),
    },
  ),
)
