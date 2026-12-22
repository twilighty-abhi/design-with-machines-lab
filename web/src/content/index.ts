/**
 * Course entry point. Pure data, loadable by Node (scripts/) and the app.
 * A lesson's status is derived: 'ready' iff full content is registered.
 */
import type { Lesson, Level } from '../types/content.ts'
import { level1 } from './levels/l1.ts'
import { level2 } from './levels/l2.ts'
import { level3 } from './levels/l3.ts'
import { level4 } from './levels/l4.ts'
import { level5 } from './levels/l5.ts'
import { level6 } from './levels/l6.ts'
import { level7 } from './levels/l7.ts'
import { lessons as l1a } from './lessons/l1/part-a.ts'
import { lessons as l1b } from './lessons/l1/part-b.ts'
import { lessons as l1c } from './lessons/l1/part-c.ts'
import { lessons as extra } from './lessons/extra.ts'
export { projects } from './projects.ts'
export { glossary } from './glossary.ts'
export { reference } from './reference.ts'

export const lessonList: Lesson[] = [...l1a, ...l1b, ...l1c, ...extra]
export const lessonsById: Record<string, Lesson> = Object.fromEntries(lessonList.map((l) => [l.id, l]))

export const levels: Level[] = [level1, level2, level3, level4, level5, level6, level7].map((lv) => ({
  ...lv,
  modules: lv.modules.map((m) => ({
    ...m,
    lessons: m.lessons.map((l) => ({ ...l, status: lessonsById[l.id] ? ('ready' as const) : ('planned' as const) })),
  })),
}))
