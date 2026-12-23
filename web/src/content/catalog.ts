/**
 * The always-loaded course catalog: levels, the generated lesson/project index,
 * tracks and production stages. It deliberately carries NO lesson bodies and no
 * large reference data, so the app's entry chunk stays small:
 *   - lesson bodies     -> ./loadLesson.ts (one chunk per lesson)
 *   - projects          -> ./projects-all.ts   (Projects page, search)
 *   - challenges        -> ./challenges.ts     (Challenges page, search)
 *   - glossary          -> ./glossary-all.ts   (Glossary page, lesson terms panel, search)
 *   - reference         -> ./reference.ts      (Reference page, search)
 *   - level plans       -> ./levels/plans.ts   (roadmap, only while a level has planned lessons)
 * Pages import those modules directly; route-level code splitting keeps them out
 * of the entry chunk. Node scripts import ./index.ts, which re-exports all of it.
 *
 * A lesson's status is derived from the generated lesson index: 'ready' iff it is
 * written and registered (see scripts/gen-lesson-index.ts).
 */
import type { Level } from '../types/content.ts'
// A namespace import, not named imports: scripts/gen-lesson-index.ts loads this module (via
// index.ts) before it rewrites the generated file, so a stale file must still link.
import * as generated from './generated/lesson-index.ts'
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
export { tracks, prodStages } from './tracks.ts'

/** Summaries of the written lessons, keyed by id. */
export const lessonIndex = generated.lessonIndex ?? {}
/** The slim project index: no milestones or prose (those load with ./projects-all.ts). */
export const projectIndex = generated.projectIndex ?? []
export const challengeIds = generated.challengeIds ?? []
export type ProjectSummary = (typeof projectIndex)[number]

export const levels: Level[] = [level1, level2, level3, level4, level5, level6, level7, levelB1, levelB2, levelB3, levelB4, levelB5, levelB6, levelB7, levelB8].map((lv) => ({
  ...lv,
  track: lv.track ?? ('go' as const),
  modules: lv.modules.map((m) => ({
    ...m,
    lessons: m.lessons.map((l) => { const full = lessonIndex[l.id]; return { ...l, minutes: full?.minutes ?? l.minutes, status: full ? ('ready' as const) : ('planned' as const) } }),
  })),
}))
