import type { Lesson } from '../../../types/content.ts'
import { lesson as happensBefore } from './l6-memory-model-happens-before.ts'
import { lesson as races } from './l6-memory-model-races.ts'
import { lesson as stackHeap } from './l6-stack-heap-basics.ts'
import { lesson as stackGrowth } from './l6-stack-growth.ts'
import { lesson as escReading } from './l6-escape-analysis-reading.ts'
import { lesson as escPatterns } from './l6-escape-analysis-patterns.ts'
import { lesson as gcReach } from './l6-gc-reachability.ts'
import { lesson as gcTuning } from './l6-gc-tuning.ts'
import { lesson as gcRetention } from './l6-gc-retention.ts'
import { lesson as gcPacer } from './l6-gc-pacer-assists.ts'
import { lesson as greenTea } from './l6-gc-green-tea.ts'
import { lesson as cleanupWeak } from './l6-gc-cleanup-weak.ts'
import { lesson as allocRuntime } from './l6-allocation-runtime.ts'
import { lesson as allocReducing } from './l6-allocation-reducing.ts'
import { lesson as structLayout } from './l6-struct-layout.ts'
import { lesson as falseSharing } from './l6-false-sharing.ts'

// Level l6 modules 1–7 (issue #22).
// Import each lesson file (with the .ts extension) and list it here in curriculum order.
export const lessons: Lesson[] = [
  happensBefore,
  races,
  stackHeap,
  stackGrowth,
  escReading,
  escPatterns,
  gcReach,
  gcTuning,
  gcRetention,
  gcPacer,
  greenTea,
  cleanupWeak,
  allocRuntime,
  allocReducing,
  structLayout,
  falseSharing,
]
