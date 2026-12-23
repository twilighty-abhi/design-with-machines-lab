/**
 * Full course registry for Node scripts (verify-content, gen-lesson-index,
 * check-links): the catalog plus every lesson body. The app must import
 * ./catalog.ts instead, so lesson bodies are not bundled eagerly.
 * Adding a lesson = a file lessons/<folder>/<id>.ts exporting `lesson`, listed in a part file below.
 */
import type { Lesson } from '../types/content.ts'
import { lessons as sdB1 } from './lessons/sd/part-b1.ts'
import { lessons as sdB34 } from './lessons/sd/part-b34.ts'
import { lessons as sdB258 } from './lessons/sd/part-b258.ts'
import { lessons as sdB67 } from './lessons/sd/part-b67.ts'
import { lessons as l1a } from './lessons/l1/part-a.ts'
import { lessons as l1b } from './lessons/l1/part-b.ts'
import { lessons as l1c } from './lessons/l1/part-c.ts'
import { lessons as extra } from './lessons/extra.ts'
import { lessons as l2a } from './lessons/l2/part-l2a.ts'
import { lessons as l2b } from './lessons/l2/part-l2b.ts'
import { lessons as l2c } from './lessons/l2/part-l2c.ts'
import { lessons as l4a } from './lessons/l4/part-l4a.ts'
import { lessons as l4b } from './lessons/l4/part-l4b.ts'
import { lessons as l4c } from './lessons/l4/part-l4c.ts'
import { lessons as sdB2Rest } from './lessons/sd/part-b2-rest.ts'
import { lessons as sdB3Rest } from './lessons/sd/part-b3-rest.ts'
import { lessons as sdB4Rest } from './lessons/sd/part-b4-rest.ts'
import { lessons as p_b5 } from './lessons/sd/part-b5-rest.ts'
import { lessons as p_b6 } from './lessons/sd/part-b6-rest.ts'
import { lessons as p_b7 } from './lessons/sd/part-b7-rest.ts'
import { lessons as p_b8 } from './lessons/sd/part-b8-rest.ts'
import { lessons as p_l3a } from './lessons/l3/part-l3a.ts'
import { lessons as p_l3b } from './lessons/l3/part-l3b.ts'
import { lessons as p_l3c } from './lessons/l3/part-l3c.ts'
import { lessons as p_l3d } from './lessons/l3/part-l3d.ts'
import { lessons as p_l5a } from './lessons/l5/part-l5a.ts'
import { lessons as p_l5b } from './lessons/l5/part-l5b.ts'
import { lessons as p_l5c } from './lessons/l5/part-l5c.ts'
import { lessons as p_l6a } from './lessons/l6/part-l6a.ts'
import { lessons as p_l6b } from './lessons/l6/part-l6b.ts'
import { lessons as p_l6c } from './lessons/l6/part-l6c.ts'
import { lessons as p_l6d } from './lessons/l6/part-l6d.ts'
import { lessons as p_l7a } from './lessons/l7/part-l7a.ts'
import { lessons as p_l7b } from './lessons/l7/part-l7b.ts'
import { lessons as p_l7c } from './lessons/l7/part-l7c.ts'
import { lessons as p_l7d } from './lessons/l7/part-l7d.ts'
import { levels as catalogLevels } from './catalog.ts'
import { contentPlans } from './levels/plans.ts'
export * from './catalog.ts'
export { projects } from './projects-all.ts'
export { glossary } from './glossary-all.ts'
export { challenges } from './challenges.ts'
export { reference } from './reference.ts'
/** The catalog's levels with their authoring plans re-attached (the app loads plans lazily). */
export const levels = catalogLevels.map((lv) => (contentPlans[lv.id] ? { ...lv, contentPlan: contentPlans[lv.id] } : lv))

export const lessonList: Lesson[] = [...l1a, ...l1b, ...l1c, ...extra, ...l2a, ...l2b, ...l2c, ...l4a, ...l4b, ...l4c, ...sdB1, ...sdB34, ...sdB258, ...sdB67, ...sdB2Rest, ...sdB3Rest, ...sdB4Rest, ...p_b5, ...p_b6, ...p_b7, ...p_b8, ...p_l3a, ...p_l3b, ...p_l3c, ...p_l3d, ...p_l5a, ...p_l5b, ...p_l5c, ...p_l6a, ...p_l6b, ...p_l6c, ...p_l6d, ...p_l7a, ...p_l7b, ...p_l7c, ...p_l7d]
export const lessonsById: Record<string, Lesson> = Object.fromEntries(lessonList.map((l) => [l.id, l]))
