import type { Lesson } from '../../../types/content.ts'
import { lesson as unsafePointerRules } from './l6-unsafe-pointer-rules.ts'
import { lesson as unsafeSliceString } from './l6-unsafe-slice-string.ts'
import { lesson as buildConstraints } from './l6-build-constraints.ts'
import { lesson as crossCompilation } from './l6-cross-compilation.ts'
import { lesson as cgoBasics } from './l6-cgo-basics.ts'
import { lesson as cgoTradeoffs } from './l6-cgo-tradeoffs.ts'
import { lesson as assemblyReading } from './l6-assembly-reading.ts'
import { lesson as assemblyWriting } from './l6-assembly-writing.ts'
import { lesson as inlining } from './l6-inlining.ts'
import { lesson as bce } from './l6-bce.ts'
import { lesson as linkerFlags } from './l6-linker-flags.ts'
import { lesson as runtimeMaps } from './l6-runtime-maps.ts'
import { lesson as runtimeChannels } from './l6-runtime-channels.ts'
import { lesson as runtimeScheduler } from './l6-runtime-scheduler.ts'

// Level l6 modules 17–24 (issue #24).
// Import each lesson file (with the .ts extension) and list it here in curriculum order.
export const lessons: Lesson[] = [
  unsafePointerRules,
  unsafeSliceString,
  buildConstraints,
  crossCompilation,
  cgoBasics,
  cgoTradeoffs,
  assemblyReading,
  assemblyWriting,
  inlining,
  bce,
  linkerFlags,
  runtimeMaps,
  runtimeChannels,
  runtimeScheduler,
]
