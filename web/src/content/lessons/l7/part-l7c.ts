import type { Lesson } from '../../../types/content.ts'
import { lesson as loggingProduction } from './l7-logging-production.ts'

// Level l7 modules 15–22 (issue #28).
// Import each lesson file (with the .ts extension) and list it here in curriculum order.
export const lessons: Lesson[] = [
  loggingProduction,
]
