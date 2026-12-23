import type { Lesson } from '../../../types/content.ts'
import { lesson as alignmentPadding } from './l6-alignment-padding.ts'
import { lesson as cpuProfiling } from './l6-cpu-profiling.ts'

// Level l6 modules 8–16 (issue #23).
// Import each lesson file (with the .ts extension) and list it here in curriculum order.
export const lessons: Lesson[] = [
  alignmentPadding,
  cpuProfiling,
]
