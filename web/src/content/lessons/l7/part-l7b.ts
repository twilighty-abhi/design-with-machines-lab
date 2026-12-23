import type { Lesson } from '../../../types/content.ts'
import { lesson as distributedFailure } from './l7-distributed-failure.ts'

// Level l7 modules 8–14 (issue #27).
// Import each lesson file (with the .ts extension) and list it here in curriculum order.
export const lessons: Lesson[] = [
  distributedFailure,
]
