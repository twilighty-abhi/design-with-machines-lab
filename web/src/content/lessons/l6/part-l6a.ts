import type { Lesson } from '../../../types/content.ts'
import { lesson as happensBefore } from './l6-memory-model-happens-before.ts'
import { lesson as races } from './l6-memory-model-races.ts'
import { lesson as stackHeap } from './l6-stack-heap-basics.ts'

// Level l6 modules 1–7 (issue #22).
// Import each lesson file (with the .ts extension) and list it here in curriculum order.
export const lessons: Lesson[] = [
  happensBefore,
  races,
  stackHeap,
]
