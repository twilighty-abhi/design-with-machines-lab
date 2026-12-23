import type { Lesson } from '../../../types/content.ts'
import { lesson as rangeChannels } from './l4-range-channels.ts'
import { lesson as selectBasics } from './l4-select-basics.ts'
import { lesson as selectTimeouts } from './l4-select-timeouts.ts'

// Level 4 modules 11–20 (issue #5).
// Import each lesson file (with the .ts extension) and list it here in curriculum order.
export const lessons: Lesson[] = [
  rangeChannels,
  selectBasics,
  selectTimeouts,
]
