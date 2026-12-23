/**
 * Loads one lesson body on demand. Each lesson file becomes its own chunk, so
 * opening a lesson downloads only that lesson. Relies on the convention that a
 * lesson lives in lessons/<folder>/<lesson-id>.ts and exports `lesson`
 * (enforced by scripts/gen-lesson-index.ts).
 */
import type { Lesson } from '../types/content.ts'

const modules = import.meta.glob<{ lesson: Lesson }>([
  './lessons/**/*.ts',
  '!./lessons/**/part-*.ts',
  '!./lessons/**/md*.ts',
  '!./lessons/extra.ts',
])

const loaderById: Record<string, () => Promise<{ lesson: Lesson }>> = Object.fromEntries(
  Object.entries(modules).map(([path, load]) => [path.slice(path.lastIndexOf('/') + 1, -3), load]),
)

const cache = new Map<string, Promise<Lesson | undefined>>()

/** The full lesson, or undefined if no lesson file has that id. */
export function loadLesson(id: string): Promise<Lesson | undefined> {
  let p = cache.get(id)
  if (!p) {
    const load = loaderById[id]
    p = load ? load().then((m) => m.lesson) : Promise.resolve(undefined)
    p.catch(() => cache.delete(id)) // let a failed network fetch be retried
    cache.set(id, p)
  }
  return p
}
