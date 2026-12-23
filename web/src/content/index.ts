/**
 * Course entry point. Pure data, loadable by Node (scripts/) and the app.
 * A lesson's status is derived: 'ready' iff full content is registered.
 */
import type { Lesson, Level, Project } from '../types/content.ts'
import { level1 } from './levels/l1.ts'
import { level2 } from './levels/l2.ts'
import { level3 } from './levels/l3.ts'
import { level4 } from './levels/l4.ts'
import { level5 } from './levels/l5.ts'
import { level6 } from './levels/l6.ts'
import { level7 } from './levels/l7.ts'
import { levelB1 } from './levels/b1.ts'
import { levelB2 } from './levels/b2.ts'
import { levelB3 } from './levels/b3.ts'
import { levelB4 } from './levels/b4.ts'
import { levelB5 } from './levels/b5.ts'
import { levelB6 } from './levels/b6.ts'
import { levelB7 } from './levels/b7.ts'
import { levelB8 } from './levels/b8.ts'
import { lessons as sdB1 } from './lessons/sd/part-b1.ts'
import { lessons as sdB34 } from './lessons/sd/part-b34.ts'
import { lessons as sdB258 } from './lessons/sd/part-b258.ts'
import { lessons as sdB67 } from './lessons/sd/part-b67.ts'
import { projects as goProjects } from './projects.ts'
import { prodProjects } from './projects-prod.ts'
import { glossary as goGlossary } from './glossary.ts'
import { glossarySd } from './glossary-sd.ts'
import { lessons as l1a } from './lessons/l1/part-a.ts'
import { lessons as l1b } from './lessons/l1/part-b.ts'
import { lessons as l1c } from './lessons/l1/part-c.ts'
import { lessons as extra } from './lessons/extra.ts'
export { reference } from './reference.ts'
export { tracks, prodStages } from './tracks.ts'
export { challenges } from './challenges.ts'
export const projects: Project[] = [...goProjects.map((p) => ({ ...p, track: p.track ?? ('go' as const) })), ...prodProjects]
export const glossary = [...goGlossary, ...glossarySd]

export const lessonList: Lesson[] = [...l1a, ...l1b, ...l1c, ...extra, ...sdB1, ...sdB34, ...sdB258, ...sdB67]
export const lessonsById: Record<string, Lesson> = Object.fromEntries(lessonList.map((l) => [l.id, l]))

export const levels: Level[] = [level1, level2, level3, level4, level5, level6, level7, levelB1, levelB2, levelB3, levelB4, levelB5, levelB6, levelB7, levelB8].map((lv) => ({
  ...lv,
  track: lv.track ?? ('go' as const),
  modules: lv.modules.map((m) => ({
    ...m,
    lessons: m.lessons.map((l) => { const full = lessonsById[l.id]; return { ...l, minutes: full?.minutes ?? l.minutes, status: full ? ('ready' as const) : ('planned' as const) } }),
  })),
}))
