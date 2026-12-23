import type { CloudScenario, NetScenario } from '../../types/viz.ts'

export interface ScenarioMeta<T extends string> {
  id: T
  title: string
  /** One line for pickers and the gallery. */
  blurb: string
  group: string
}

export const cloudScenarios: ScenarioMeta<CloudScenario>[] = [
  { id: 'linux-processes', group: 'Linux & containers', title: 'Linux processes', blurb: 'fork/exec, PIDs, signals (SIGTERM vs SIGKILL), zombies, file descriptors, ports.' },
  { id: 'containers', group: 'Linux & containers', title: 'Containers & images', blurb: 'Namespaces, cgroups, layered images and the Docker build cache.' },
  { id: 'container-networking', group: 'Linux & containers', title: 'Container networking', blurb: 'Bridge, veth pairs, port publishing (NAT) and DNS by container name.' },
  { id: 'k8s-architecture', group: 'Kubernetes', title: 'Kubernetes architecture', blurb: 'Control plane, nodes and the reconcile loop: desired vs actual state.' },
  { id: 'pods', group: 'Kubernetes', title: 'Pods & probes', blurb: 'Multi-container pods, init containers and liveness/readiness/startup probes.' },
  { id: 'deployment-rollout', group: 'Kubernetes', title: 'Deployment rollouts', blurb: 'RollingUpdate with maxSurge/maxUnavailable, halted rollouts, rollback, blue/green, canary.' },
  { id: 'services', group: 'Kubernetes', title: 'Services', blurb: 'ClusterIP / NodePort / LoadBalancer, selectors → EndpointSlices, kube-proxy.' },
  { id: 'ingress', group: 'Kubernetes', title: 'Ingress', blurb: 'Host/path rules to Services, TLS termination, the ingress controller.' },
  { id: 'service-discovery', group: 'Kubernetes', title: 'Service discovery', blurb: 'Cluster DNS names, env vars, client-side vs server-side discovery.' },
  { id: 'cicd', group: 'Delivery', title: 'CI/CD pipeline', blurb: 'Commit → test → build → scan → push → staging → approval → production.' },
  { id: 'reverse-proxy', group: 'Delivery', title: 'Reverse proxy', blurb: 'TLS termination, routing, buffering, timeouts, health checks, X-Forwarded-For.' },
  { id: 'iac', group: 'Delivery', title: 'Infrastructure as Code', blurb: 'Desired state, plan → apply → state file, drift detection (Terraform).' },
]

export const netScenarios: ScenarioMeta<NetScenario>[] = [
  { id: 'latency-numbers', group: 'Networking', title: 'Latency numbers', blurb: 'Orders of magnitude from L1 cache to a cross-continent round trip (log scale).' },
  { id: 'osi-layers', group: 'Networking', title: 'Layers & encapsulation', blurb: 'An HTTP request wrapped in TCP, IP and Ethernet headers, then unwrapped.' },
  { id: 'tcp-handshake', group: 'Networking', title: 'TCP connection', blurb: 'Three-way handshake, sequence numbers, loss + retransmission, FIN teardown.' },
  { id: 'dns-resolution', group: 'Networking', title: 'DNS resolution', blurb: 'Stub → recursive resolver → root → TLD → authoritative, with TTL caching.' },
  { id: 'tls-handshake', group: 'Networking', title: 'TLS 1.3 handshake', blurb: '1-RTT handshake, certificate chain validation, 0-RTT and replay.' },
  { id: 'http-evolution', group: 'Networking', title: 'HTTP/1.1 → 2 → 3', blurb: 'Head-of-line blocking, multiplexing and QUIC.' },
  { id: 'url-to-page', group: 'Networking', title: 'URL to page', blurb: 'DNS → TCP → TLS → LB → Go server → DB → render, with a latency budget.' },
]
