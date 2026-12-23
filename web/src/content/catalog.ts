/**
 * Course catalog for the app: levels, projects, glossary and friends, WITHOUT
 * lesson bodies. A lesson's status is derived from the generated lesson index:
 * 'ready' iff it is written and registered (see scripts/gen-lesson-index.ts).
 * Lesson bodies load on demand through ./loadLesson.ts.
 */
import type { Level, Project } from '../types/content.ts'
import { lessonIndex } from './generated/lesson-index.ts'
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
import { projects as goProjects } from './projects.ts'
import { prodProjects } from './projects-prod.ts'
import { glossary as goGlossary } from './glossary.ts'
import { glossarySd } from './glossary-sd.ts'
export { reference } from './reference.ts'
export { tracks, prodStages } from './tracks.ts'
export { challenges } from './challenges.ts'
export const projects: Project[] = [...goProjects.map((p) => ({ ...p, track: p.track ?? ('go' as const) })), ...prodProjects]
export const glossary = [...goGlossary, ...glossarySd]

export { lessonIndex }

export const levels: Level[] = [level1, level2, level3, level4, level5, level6, level7, levelB1, levelB2, levelB3, levelB4, levelB5, levelB6, levelB7, levelB8].map((lv) => ({
  ...lv,
  track: lv.track ?? ('go' as const),
  modules: lv.modules.map((m) => ({
    ...m,
    lessons: m.lessons.map((l) => { const full = lessonIndex[l.id]; return { ...l, minutes: full?.minutes ?? l.minutes, status: full ? ('ready' as const) : ('planned' as const) } }),
  })),
}))
