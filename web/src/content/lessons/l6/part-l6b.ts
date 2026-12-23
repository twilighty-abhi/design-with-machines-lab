import type { Lesson } from '../../../types/content.ts'
import { lesson as alignmentPadding } from './l6-alignment-padding.ts'
import { lesson as cpuProfiling } from './l6-cpu-profiling.ts'
import { lesson as memoryProfiling } from './l6-memory-profiling.ts'
import { lesson as pprofTool } from './l6-pprof-tool.ts'
import { lesson as pprofLive } from './l6-pprof-live.ts'
import { lesson as traceBasics } from './l6-trace-basics.ts'
import { lesson as traceFlightRecorder } from './l6-trace-flight-recorder.ts'
import { lesson as optimizationWorkflow } from './l6-optimization-workflow.ts'
import { lesson as optimizationPgo } from './l6-optimization-pgo.ts'
import { lesson as compilerPipeline } from './l6-compiler-pipeline.ts'
import { lesson as compilerInspecting } from './l6-compiler-inspecting.ts'
import { lesson as interfaceRepresentation } from './l6-interface-representation.ts'
import { lesson as interfaceCosts } from './l6-interface-costs.ts'
import { lesson as reflectionInternals } from './l6-reflection-internals.ts'
import { lesson as reflectionPerformance } from './l6-reflection-performance.ts'

// Level l6 modules 8–16 (issue #23).
// Import each lesson file (with the .ts extension) and list it here in curriculum order.
export const lessons: Lesson[] = [
  alignmentPadding,
  cpuProfiling,
  memoryProfiling,
  pprofTool,
  pprofLive,
  traceBasics,
  traceFlightRecorder,
  optimizationWorkflow,
  optimizationPgo,
  compilerPipeline,
  compilerInspecting,
  interfaceRepresentation,
  interfaceCosts,
  reflectionInternals,
  reflectionPerformance,
]
