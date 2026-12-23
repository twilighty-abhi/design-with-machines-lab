import type { Lesson } from '../../../types/content.ts'
import { lesson as whyDistributed } from './b4/b4-fund-why-distributed.ts'
import { lesson as failureModels } from './b4/b4-fund-failure-models.ts'

// Level B4 remaining lessons (issue #9).
// Import each lesson file (with the .ts extension) and list it here in curriculum order.
export const lessons: Lesson[] = [whyDistributed, failureModels]
