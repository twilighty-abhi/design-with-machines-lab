import type { Lesson } from '../../../types/content.ts'
import { lesson as flowIf } from './l1-flow-if.ts'
import { lesson as flowSwitch } from './l1-flow-switch.ts'
import { lesson as flowFor } from './l1-flow-for.ts'
import { lesson as flowRange } from './l1-flow-range.ts'
import { lesson as flowDefer } from './l1-flow-defer.ts'
import { lesson as funcBasics } from './l1-func-basics.ts'
import { lesson as funcNamedVariadic } from './l1-func-named-variadic.ts'
import { lesson as funcValuesClosures } from './l1-func-values-closures.ts'
import { lesson as funcRecursion } from './l1-func-recursion.ts'

// Level 1, modules 7–8 (control flow, functions), in roadmap order.
export const lessons: Lesson[] = [
  flowIf,
  flowSwitch,
  flowFor,
  flowRange,
  flowDefer,
  funcBasics,
  funcNamedVariadic,
  funcValuesClosures,
  funcRecursion,
]
