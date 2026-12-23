/**
 * NetViz — VizSpec 'net'. Networking & web foundations; one lazily loaded
 * module per scenario.
 */
import { lazy, Suspense, type ComponentType, type LazyExoticComponent } from 'react'
import type { NetScenario, NetVizProps } from '../../types/viz.ts'
import { VizFrame } from '../../viz/kit.tsx'
import { Loading } from './CloudViz.tsx'

const scenarios: Record<NetScenario, LazyExoticComponent<ComponentType>> = {
  'latency-numbers': lazy(() => import('./scenarios/LatencyNumbers.tsx')),
  'osi-layers': lazy(() => import('./scenarios/OsiLayers.tsx')),
  'tcp-handshake': lazy(() => import('./scenarios/TcpHandshake.tsx')),
  'dns-resolution': lazy(() => import('./scenarios/DnsResolution.tsx')),
  'tls-handshake': lazy(() => import('./scenarios/TlsHandshake.tsx')),
  'http-evolution': lazy(() => import('./scenarios/HttpEvolution.tsx')),
  'url-to-page': lazy(() => import('./scenarios/UrlToPage.tsx')),
}

export default function NetViz({ scenario }: NetVizProps) {
  const C = scenarios[scenario]
  if (!C) {
    return (
      <VizFrame title="Networking lab" fidelity="model">
        <p className="text-sm text-err">Unknown networking scenario: {String(scenario)}</p>
      </VizFrame>
    )
  }
  return (
    <Suspense fallback={<Loading title="Networking lab" />}>
      <C />
    </Suspense>
  )
}
