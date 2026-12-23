import { levels, lessonsById } from '../content/index.ts'
import type { Lesson, LessonMeta, Level, Module } from '../types/content.ts'

export interface FlatLesson {
  meta: LessonMeta
  module: Module
  level: Level
  /** Position in the full course order. */
  index: number
  lesson?: Lesson
}

export const flatLessons: FlatLesson[] = (() => {
  const out: FlatLesson[] = []
  for (const level of levels)
    for (const module of level.modules)
      for (const meta of module.lessons) out.push({ meta, module, level, index: out.length, lesson: lessonsById[meta.id] })
  return out
})()

export const flatById: Record<string, FlatLesson> = Object.fromEntries(flatLessons.map((f) => [f.meta.id, f]))
export const readyLessons = flatLessons.filter((f) => f.lesson)
export const moduleById: Record<string, { module: Module; level: Level }> = Object.fromEntries(
  levels.flatMap((level) => level.modules.map((module) => [module.id, { module, level }])),
)

export function neighbors(id: string) {
  const f = flatById[id]
  if (!f) return { prev: undefined, next: undefined }
  return { prev: flatLessons[f.index - 1], next: flatLessons[f.index + 1] }
}

export const lessonPath = (id: string) => `/lesson/${id}`
