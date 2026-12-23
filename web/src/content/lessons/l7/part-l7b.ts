import type { Lesson } from '../../../types/content.ts'
import { lesson as distributedFailure } from './l7-distributed-failure.ts'
import { lesson as distributedConsistency } from './l7-distributed-consistency.ts'
import { lesson as grpcBasics } from './l7-grpc-basics.ts'
import { lesson as grpcStreaming } from './l7-grpc-streaming.ts'
import { lesson as grpcInterceptors } from './l7-grpc-interceptors.ts'
import { lesson as protobufSchemas } from './l7-protobuf-schemas.ts'
import { lesson as protobufEvolution } from './l7-protobuf-evolution.ts'
import { lesson as communicationChoosing } from './l7-communication-choosing.ts'
import { lesson as communicationResilience } from './l7-communication-resilience.ts'
import { lesson as tracingConcepts } from './l7-tracing-concepts.ts'
import { lesson as tracingReading } from './l7-tracing-reading.ts'
import { lesson as metricsTypes } from './l7-metrics-types.ts'
import { lesson as metricsPrometheus } from './l7-metrics-prometheus.ts'
import { lesson as otelSetup } from './l7-otel-setup.ts'
import { lesson as otelInstrumentation } from './l7-otel-instrumentation.ts'

// Level l7 modules 8–14 (issue #27).
// Import each lesson file (with the .ts extension) and list it here in curriculum order.
export const lessons: Lesson[] = [
  distributedFailure,
  distributedConsistency,
  grpcBasics,
  grpcStreaming,
  grpcInterceptors,
  protobufSchemas,
  protobufEvolution,
  communicationChoosing,
  communicationResilience,
  tracingConcepts,
  tracingReading,
  metricsTypes,
  metricsPrometheus,
  otelSetup,
  otelInstrumentation,
]
