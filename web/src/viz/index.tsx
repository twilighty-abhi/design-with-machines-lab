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
