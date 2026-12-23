/**
 * VizSpec 'concept': focused, interactive system-design primitives, each with a
 * verified Go snippet of the core algorithm. All are models (badge 'model').
 */
import { lazy, Suspense, type JSX, type LazyExoticComponent } from 'react'
import type { ConceptVizProps, SdConcept } from '../../types/viz.ts'
import { VizFrame } from '../../viz/kit.tsx'
import { CONCEPT_TITLES } from './titles.ts'

const VIEWS: Record<SdConcept, { C: LazyExoticComponent<() => JSX.Element> }> = {
  'load-balancing': { C: lazy(() => import('./concepts/LoadBalancing.tsx')) },
  'consistent-hashing': { C: lazy(() => import('./concepts/HashRing.tsx')) },
  'token-bucket': { C: lazy(() => import('./concepts/RateLimit.tsx')) },
  'cache-patterns': { C: lazy(() => import('./concepts/CachePatterns.tsx')) },
  cdn: { C: lazy(() => import('./concepts/Cdn.tsx')) },
  'message-queue': { C: lazy(() => import('./concepts/MessageQueue.tsx')) },
}

export default function ConceptViz({ concept }: ConceptVizProps) {
  const v = VIEWS[concept]
  if (!v) return <p className="text-err">Unknown concept: {String(concept)}</p>
  const { C } = v
  return (
    <VizFrame title={CONCEPT_TITLES[concept]} fidelity="model" fidelityNote="Simulation with synthetic numbers to show the mechanism — not a benchmark of real systems">
      <Suspense fallback={<div className="h-48 animate-pulse rounded-lg bg-surface-2" aria-label="Loading" />}>
        <C />
      </Suspense>
    </VizFrame>
  )
}
