/**
 * CloudViz — VizSpec 'cloud'. Each scenario is its own lazily loaded module so
 * a lesson only downloads the model it shows.
 */
import { lazy, Suspense, type ComponentType, type LazyExoticComponent } from 'react'
import type { CloudScenario, CloudVizProps } from '../../types/viz.ts'
import { VizFrame } from '../../viz/kit.tsx'

const scenarios: Record<CloudScenario, LazyExoticComponent<ComponentType>> = {
  'linux-processes': lazy(() => import('./scenarios/LinuxProcesses.tsx')),
  containers: lazy(() => import('./scenarios/Containers.tsx')),
  'container-networking': lazy(() => import('./scenarios/ContainerNetworking.tsx')),
  'k8s-architecture': lazy(() => import('./scenarios/K8sArchitecture.tsx')),
  pods: lazy(() => import('./scenarios/Pods.tsx')),
  'deployment-rollout': lazy(() => import('./scenarios/DeploymentRollout.tsx')),
  services: lazy(() => import('./scenarios/Services.tsx')),
  ingress: lazy(() => import('./scenarios/Ingress.tsx')),
  'service-discovery': lazy(() => import('./scenarios/ServiceDiscovery.tsx')),
  cicd: lazy(() => import('./scenarios/Cicd.tsx')),
  'reverse-proxy': lazy(() => import('./scenarios/ReverseProxy.tsx')),
  iac: lazy(() => import('./scenarios/Iac.tsx')),
}

export function Loading({ title }: { title: string }) {
  return (
    <VizFrame title={title} fidelity="model">
      <p className="text-sm text-ink-3" role="status">Loading model…</p>
    </VizFrame>
  )
}

export default function CloudViz({ scenario }: CloudVizProps) {
  const C = scenarios[scenario]
  if (!C) {
    return (
      <VizFrame title="Cloud lab" fidelity="model">
        <p className="text-sm text-err">Unknown cloud scenario: {String(scenario)}</p>
      </VizFrame>
    )
  }
  return (
    <Suspense fallback={<Loading title="Cloud lab" />}>
      <C />
    </Suspense>
  )
}
