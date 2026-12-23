import type { Lesson } from '../../../types/content.ts'
import { lesson as lesson1 } from './l4-processes-threads.ts'
import { lesson as lesson2 } from './l4-concurrency-vs-parallelism.ts'

// Level 4 modules 1–10 (issue #4).
// Import each lesson file (with the .ts extension) and list it here in curriculum order.
export const lessons: Lesson[] = [
  lesson1, // l4-processes-threads
  lesson2, // l4-concurrency-vs-parallelism
]
