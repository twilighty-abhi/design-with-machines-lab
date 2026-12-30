/**
 * Visualization registry: VizSpec.kind -> lazily loaded component.
 * Each component file default-exports a component taking the props for its kind
 * (see src/types/viz.ts).
 */
import { lazy, Suspense, type ComponentType } from 'react'
import type { VizKind, VizSpec } from '../types/viz.ts'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const registry: Record<VizKind, ComponentType<any>> = {
  exec: lazy(() => import('./ExecViz.tsx')),
  slice: lazy(() => import('./SliceViz.tsx')),
  bits: lazy(() => import('./BitsViz.tsx')),
  utf8: lazy(() => import('./Utf8Viz.tsx')),
  toolchain: lazy(() => import('./ToolchainViz.tsx')),
  expr: lazy(() => import('./ExprViz.tsx')),
  flow: lazy(() => import('./FlowViz.tsx')),
  map: lazy(() => import('./MapViz.tsx')),
  interface: lazy(() => import('./InterfaceViz.tsx')),
  concurrency: lazy(() => import('./ConcurrencyViz.tsx')),
  http: lazy(() => import('./HttpViz.tsx')),
  gc: lazy(() => import('./GcViz.tsx')),
  db: lazy(() => import('./DbViz.tsx')),
  arch: lazy(() => import('../labs/arch/ArchViz.tsx')),
  dist: lazy(() => import('../labs/dist/DistViz.tsx')),
  dblab: lazy(() => import('../labs/dblab/DbLabViz.tsx')),
  scale: lazy(() => import('../labs/scale/ScaleViz.tsx')),
  concept: lazy(() => import('../labs/scale/ConceptViz.tsx')),
  net: lazy(() => import('../labs/cloud/NetViz.tsx')),
  cloud: lazy(() => import('../labs/cloud/CloudViz.tsx')),
  'circuit-breaker': lazy(() => import('./sd/BreakerViz.tsx')),
  'trace-waterfall': lazy(() => import('./sd/TraceViz.tsx')),
  'stream-windows': lazy(() => import('./sd/WindowsViz.tsx')),
  'latency-histogram': lazy(() => import('./sd/HistogramViz.tsx')),
  modgraph: lazy(() => import('./ModGraphViz.tsx')),
  visibility: lazy(() => import('./VisibilityViz.tsx')),
  structjson: lazy(() => import('./StructJsonViz.tsx')),
  ifacelayout: lazy(() => import('./IfaceLayoutViz.tsx')),
  scene: lazy(() => import('./scene/SceneViz.tsx')),
}

export function Viz({ spec }: { spec: VizSpec }) {
  const C = registry[spec.kind]
  if (!C) return <p className="text-err">Unknown visualization: {String((spec as { kind: string }).kind)}</p>
  return (
    <Suspense fallback={<div className="h-48 animate-pulse rounded-xl border border-line bg-surface-2" aria-label="Loading visualization" />}>
      <C {...spec.props} />
    </Suspense>
  )
}
