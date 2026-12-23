import type { Level } from '../../types/content.ts'

/**
 * TRACK B · LEVEL 6 structure (planned). Lesson ids are the contract for lesson files in
 * lessons/sd/b6/<id>.ts; status is derived at runtime from the lesson registry.
 */
export const levelB6: Level = {
  id: 'b6',
  track: 'sd',
  number: 6,
  title: 'Cloud & Infrastructure',
  goal: 'Understand the machinery a Go service runs on — Linux, containers, Kubernetes, proxies, pipelines and cloud primitives — well enough to deploy, debug and pay for it.',
  objectives: [
    'Explain Linux processes, signals, file descriptors and resource limits as they affect a Go binary',
    'Build a container from first principles (namespaces, cgroups, layered images) and explain container networking',
    'Describe the Kubernetes control plane and run a Go service with Deployments, Services, probes, ConfigMaps and Secrets',
    'Route traffic with reverse proxies and Ingress, and explain how service discovery resolves names to pods',
    'Design a CI/CD pipeline and choose between rolling, blue-green and canary releases',
    'Manage infrastructure as code with plans, state and drift detection',
    'Choose cloud compute, storage, networking and managed services, and state the shared-responsibility boundary',
  ],
  prerequisites: ['b1', 'b2', 'l5'],
  estimatedHours: 26,
  completionCriteria: [
    'All Level B6 lessons completed',
    'Average quiz score of 70% or better',
    'Every cloud lab scenario stepped through',
    'Signal-handling and reverse-proxy exercises passed',
    'Track C project "Ship it: containers, Kubernetes and CI/CD" finished',
  ],
  projectIds: ['pc-k8s-deployment'],
  status: 'planned',
  modules: [
    {
      id: 'b6-m1-linux',
      number: 1,
      title: 'Linux for service engineers',
      summary: 'Processes, signals, file descriptors and limits — the substrate under every container.',
      concepts: ['Process lifecycle', 'fork/exec', 'PID 1', 'Signals (SIGTERM, SIGKILL)', 'File descriptors', 'ulimit', 'Sockets', 'Network interfaces and routes', 'iptables/nftables'],
      dependsOn: ['b1-m1-machines', 'b1-m2-networking', 'l4-m01-processes-threads'],
      lessons: [
        { id: 'b6-linux-processes', title: 'Linux processes, signals and file descriptors', summary: 'How a Go binary starts, what PID 1 must do, signals and graceful exit, and running out of descriptors.', minutes: 16, status: 'planned' },
        { id: 'b6-linux-networking', title: 'Linux networking for services', summary: 'Interfaces, routes, sockets and listen backlogs, and packet filtering with netfilter.', minutes: 14, status: 'planned' },
      ],
    },
    {
      id: 'b6-m2-containers',
      number: 2,
      title: 'Containers',
      summary: 'Containers as ordinary processes with namespaces, cgroups and a layered filesystem.',
      concepts: ['Namespaces', 'cgroups', 'Union/overlay filesystem', 'Image layers', 'OCI image', 'Registry', 'Container runtime', 'veth and bridges', 'Port publishing'],
      dependsOn: ['b6-m1-linux', 'l7-m16-docker'],
      lessons: [
        { id: 'b6-cloud-containers', title: 'Containers from first principles', summary: 'Namespaces isolate what a process sees, cgroups limit what it uses, layers make images cheap.', minutes: 20, status: 'planned' },
        { id: 'b6-cont-images', title: 'Images, layers and registries', summary: 'OCI images, layer caching, minimal images for Go, tags vs digests.', minutes: 14, status: 'planned' },
        { id: 'b6-cont-networking', title: 'Container networking', summary: 'Network namespaces, veth pairs, bridges, NAT and how a published port reaches a container.', minutes: 16, status: 'planned' },
      ],
    },
    {
      id: 'b6-m3-kubernetes',
      number: 3,
      title: 'Kubernetes',
      summary: 'A declarative control plane that keeps your desired state true.',
      concepts: ['Control plane', 'etcd', 'Scheduler', 'Controllers and reconciliation', 'kubelet', 'Pod', 'ReplicaSet', 'Deployment', 'Service', 'Probes', 'ConfigMap', 'Secret', 'Resource requests and limits'],
      dependsOn: ['b6-m2-containers', 'b4-m4-consensus', 'l7-m18-kubernetes'],
      lessons: [
        { id: 'b6-k8s-architecture', title: 'Kubernetes architecture', summary: 'API server, etcd, scheduler, controller manager and kubelet; reconciliation loops as the core idea.', minutes: 16, status: 'planned' },
        { id: 'b6-cloud-kubernetes', title: 'Kubernetes: pods, deployments and services', summary: 'Running a Go service: pods, rolling updates with Deployments, stable networking with Services.', minutes: 22, status: 'planned' },
        { id: 'b6-k8s-config-probes', title: 'Configuration, secrets, probes and resources', summary: 'ConfigMaps and Secrets, liveness/readiness/startup probes, requests and limits and what OOMKilled means.', minutes: 16, status: 'planned' },
      ],
    },
    {
      id: 'b6-m4-traffic',
      number: 4,
      title: 'Traffic in and between services',
      summary: 'Reverse proxies, Ingress and gateways, and finding other services.',
      concepts: ['Reverse proxy', 'TLS termination', 'Ingress', 'Gateway API', 'API gateway', 'Service discovery', 'Cluster DNS', 'Client-side vs server-side discovery', 'Service mesh'],
      dependsOn: ['b6-m3-kubernetes', 'b5-m1-load-balancing'],
      lessons: [
        { id: 'b6-traffic-reverse-proxies', title: 'Reverse proxies', summary: 'What a proxy in front of a Go service does: TLS, buffering, routing, retries, and the headers it must set.', minutes: 14, status: 'planned' },
        { id: 'b6-traffic-ingress-gateways', title: 'Ingress, Gateway API and API gateways', summary: 'Getting external traffic into a cluster, and what an API gateway adds (auth, quotas, routing).', minutes: 14, status: 'planned' },
        { id: 'b6-traffic-service-discovery', title: 'Service discovery', summary: 'DNS-based discovery in Kubernetes, registries, client-side load balancing and service meshes.', minutes: 14, status: 'planned' },
      ],
    },
    {
      id: 'b6-m5-delivery',
      number: 5,
      title: 'Continuous delivery',
      summary: 'From commit to production safely and repeatedly.',
      concepts: ['Continuous integration', 'Continuous delivery vs deployment', 'Build once, promote', 'Artifact provenance', 'Rolling update', 'Blue-green', 'Canary', 'Feature flags', 'Rollback'],
      dependsOn: ['b6-m3-kubernetes', 'b2-m6-twelve-factor', 'l7-m19-ci-cd'],
      lessons: [
        { id: 'b6-delivery-cicd', title: 'CI/CD pipelines', summary: 'Stages, gates and artifacts: build once, test, scan, promote the same image through environments.', minutes: 16, status: 'planned' },
        { id: 'b6-delivery-strategies', title: 'Rolling, blue-green and canary releases', summary: 'How each limits blast radius, what each costs, and the database changes they require.', minutes: 16, status: 'planned' },
      ],
    },
    {
      id: 'b6-m6-iac',
      number: 6,
      title: 'Infrastructure as code',
      summary: 'Declaring infrastructure in reviewed, versioned code.',
      concepts: ['Declarative vs imperative', 'Plan/apply', 'State', 'Drift', 'Modules', 'Immutable infrastructure', 'GitOps'],
      dependsOn: ['b6-m5-delivery'],
      lessons: [
        { id: 'b6-iac-principles', title: 'Infrastructure as code', summary: 'Declarative desired state, plans, state files and drift; tools such as Terraform/OpenTofu, Pulumi and CloudFormation.', minutes: 16, status: 'planned' },
        { id: 'b6-iac-gitops', title: 'GitOps and immutable infrastructure', summary: 'Git as the source of truth with in-cluster reconcilers; replacing instead of patching.', minutes: 12, status: 'planned' },
      ],
    },
    {
      id: 'b6-m7-cloud-building-blocks',
      number: 7,
      title: 'Cloud building blocks',
      summary: 'Compute, storage, networking and managed services, and the trade-offs between them.',
      concepts: ['Regions and availability zones', 'VMs', 'Managed containers', 'Serverless functions', 'Block/file/object storage', 'VPC and subnets', 'Security groups', 'Managed databases', 'Shared responsibility model', 'Cost model'],
      dependsOn: ['b6-m3-kubernetes', 'b6-m4-traffic'],
      lessons: [
        { id: 'b6-cloud-compute', title: 'Compute: VMs, containers and serverless', summary: 'Control, cold starts, scaling granularity and pricing for each compute model.', minutes: 14, status: 'planned' },
        { id: 'b6-cloud-storage', title: 'Storage: block, file and object', summary: 'Durability and access semantics of each, with object storage as the default for blobs.', minutes: 14, status: 'planned' },
        { id: 'b6-cloud-networking', title: 'Cloud networking', summary: 'Regions, zones, VPCs, subnets, security groups, NAT and cloud load balancers.', minutes: 14, status: 'planned' },
        { id: 'b6-cloud-managed-services', title: 'Managed services and shared responsibility', summary: 'What a managed database or queue takes off your plate, what it does not, and the lock-in question.', minutes: 12, status: 'planned' },
      ],
    },
  ],
}
