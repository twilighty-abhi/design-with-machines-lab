/** Demo specs for the system design visualizations (rendered on the /lab page). */
import type { VizSpec } from '../../types/viz.ts'

export const sdVizGallery: { title: string; spec: VizSpec }[] = [
  { title: 'Circuit breaker: outage and recovery', spec: { kind: 'circuit-breaker', props: { scenario: 'outage' } } },
  { title: 'Circuit breaker: flapping dependency, 2 probes to close', spec: { kind: 'circuit-breaker', props: { scenario: 'flapping', probes: 2 } } },
  { title: 'Circuit breaker: slow calls (timeouts count as failures)', spec: { kind: 'circuit-breaker', props: { scenario: 'slow-calls', threshold: 2 } } },
  { title: 'Trace waterfall: checkout', spec: { kind: 'trace-waterfall', props: { preset: 'checkout' } } },
  { title: 'Trace waterfall: N+1 queries', spec: { kind: 'trace-waterfall', props: { preset: 'n-plus-one' } } },
  { title: 'Trace waterfall: parallel fan-out', spec: { kind: 'trace-waterfall', props: { preset: 'fan-out' } } },
  { title: 'Trace waterfall: async publish and consume', spec: { kind: 'trace-waterfall', props: { preset: 'async-queue' } } },
  { title: 'Stream windows: tumbling, watermark, late events', spec: { kind: 'stream-windows', props: { window: 'tumbling' } } },
  { title: 'Stream windows: sliding with allowed lateness', spec: { kind: 'stream-windows', props: { window: 'sliding', size: 10, slide: 5, allowedLateness: 10 } } },
  { title: 'Latency histogram: long tail', spec: { kind: 'latency-histogram', props: { preset: 'long-tail' } } },
  { title: 'Latency histogram: bimodal (cache hits and misses)', spec: { kind: 'latency-histogram', props: { preset: 'bimodal', sloMs: 100 } } },
]
