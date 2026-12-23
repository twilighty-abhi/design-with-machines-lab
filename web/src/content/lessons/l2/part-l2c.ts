import type { Lesson } from '../../../types/content.ts'
import { lesson as typeAssertions } from './l2-type-assertions.ts'
import { lesson as typeSwitches } from './l2-type-switches.ts'
import { lesson as structEmbedding } from './l2-struct-embedding.ts'
import { lesson as interfaceEmbedding } from './l2-interface-embedding.ts'
import { lesson as errorsWrapping } from './l2-errors-wrapping.ts'
import { lesson as sentinelErrors } from './l2-sentinel-errors.ts'
import { lesson as errorTypes } from './l2-error-types.ts'
import { lesson as errorsIsAs } from './l2-errors-is-as.ts'
import { lesson as panicLesson } from './l2-panic.ts'
import { lesson as recoverLesson } from './l2-recover.ts'

// Level 2 modules 20–26 (issue #3).
// Import each lesson file (with the .ts extension) and list it here in curriculum order.
export const lessons: Lesson[] = [
  typeAssertions,
  typeSwitches,
  structEmbedding,
  interfaceEmbedding,
  errorsWrapping,
  sentinelErrors,
  errorTypes,
  errorsIsAs,
  panicLesson,
  recoverLesson,
]
