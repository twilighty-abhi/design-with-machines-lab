import type { Lesson } from '../../../types/content.ts'
import { lesson as unsafePointerRules } from './l6-unsafe-pointer-rules.ts'
import { lesson as unsafeSliceString } from './l6-unsafe-slice-string.ts'

// Level l6 modules 17–24 (issue #24).
// Import each lesson file (with the .ts extension) and list it here in curriculum order.
export const lessons: Lesson[] = [
  unsafePointerRules,
  unsafeSliceString,
]
