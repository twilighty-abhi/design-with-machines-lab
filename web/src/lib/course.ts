import { levels, lessonIndex } from '../content/catalog.ts'
import type { LessonMeta, LessonSummary, Level, Module } from '../types/content.ts'

export interface FlatLesson {
  meta: LessonMeta
  module: Module
  level: Level
  /** Position in the full course order. */
  index: number
  /** Present iff the lesson is written; the full body loads via loadLesson(). */
  summary?: LessonSummary
}

export const flatLessons: FlatLesson[] = (() => {
  const out: FlatLesson[] = []
  for (const level of levels)
    for (const module of level.modules)
      for (const meta of module.lessons) out.push({ meta, module, level, index: out.length, summary: lessonIndex[meta.id] })
  return out
})()

export const flatById: Record<string, FlatLesson> = Object.fromEntries(flatLessons.map((f) => [f.meta.id, f]))
export const readyLessons = flatLessons.filter((f) => f.summary)
export const moduleById: Record<string, { module: Module; level: Level }> = Object.fromEntries(
  levels.flatMap((level) => level.modules.map((module) => [module.id, { module, level }])),
)

export function neighbors(id: string) {
  const f = flatById[id]
  if (!f) return { prev: undefined, next: undefined }
  return { prev: flatLessons[f.index - 1], next: flatLessons[f.index + 1] }
}

export const lessonPath = (id: string) => `/lesson/${id}`
