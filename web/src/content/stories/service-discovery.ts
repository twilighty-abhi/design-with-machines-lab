import type { Scene, SceneEntity, SceneFlow, SceneLink, Story } from '../../types/story.ts'

// --- scene helpers (local to this story) -----------------------------------
const checkout = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'service', x: -12, y: 0, label: 'checkout', sub: 'Go service', go: 'http.Client', load: 0.35, ...extra,
})
const pricing = (x: number, y: number, ip: string, extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'service', x, y, label: 'pricing', sub: ip, go: 'http.Server', load: 0.35, ...extra,
})
type Pods = Partial<Record<'p1' | 'p2' | 'p3', Partial<SceneEntity>>>
const pods = (o: Pods = {}) => ({
  p1: pricing(5, -6, '10.0.3.8', o.p1),
  p2: pricing(7, -2, '10.0.5.21', o.p2),
  p3: pricing(5, 6, '10.0.6.4', o.p3),
})
const registry = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'registry', x: -2, y: -9, label: 'service registry', sub: 'pricing → 3 addresses', ...extra,
})
const P = ['p1', 'p2', 'p3'] as const

/** Client-side discovery: checkout calls instances directly, instances heartbeat to the registry. */
const direct = (o: { pods?: Pods; reg?: Partial<SceneEntity>; check?: Partial<SceneEntity>; use?: string[]; beat?: boolean } = {}): Scene => {
  const use = o.use ?? [...P]
  return {
    entities: { checkout: checkout(o.check), reg: registry(o.reg), ...pods(o.pods) },
    links: {
      cr: { from: 'checkout', to: 'reg', style: 'dashed', label: 'where is pricing?' },
      ...Object.fromEntries(P.map((p) => [`c-${p}`, { from: 'checkout', to: p, style: use.includes(p) ? 'solid' as const : 'off' as const }])),
      ...Object.fromEntries(P.map((p) => [`${p}-r`, { from: p, to: 'reg', style: o.beat === false ? 'dashed' as const : 'beat' as const }])),
    },
    flows: [
      { route: ['cr'], rate: 0.3, back: true },
      { route: [use.map((p) => `c-${p}`)], pick: 'rr', rate: 2.4, back: true },
      ...(o.beat === false ? [] : use.map((p): SceneFlow => ({ route: [`${p}-r`], rate: 0.4, kind: 'ping', bounce: true }))),
    ],
  }
}

/** Server-side discovery: one stable address in front, fed by the registry. */
const behindLb = (o: { pods?: Pods; lb?: Partial<SceneEntity>; reg?: Partial<SceneEntity>; use?: string[]; extra?: Partial<Scene> } = {}): Scene => {
  const use = o.use ?? [...P]
  const links: Record<string, SceneLink> = {
    cl: { from: 'checkout', to: 'lb' },
    rl: { from: 'reg', to: 'lb', style: 'dashed', label: 'endpoints' },
    ...Object.fromEntries(P.map((p) => [`l-${p}`, { from: 'lb', to: p, style: use.includes(p) ? 'solid' as const : 'off' as const }])),
  }
  return {
    entities: {
      checkout: checkout(),
      lb: { kind: 'lb', x: -2, y: 2, label: 'pricing.internal', sub: 'one stable address', ...o.lb },
      reg: registry(o.reg),
      ...pods(o.pods),
      ...o.extra?.entities,
    },
    links: { ...links, ...o.extra?.links },
    flows: [
      { route: ['cl', use.map((p) => `l-${p}`)], pick: 'rr', rate: 2.4, back: true },
      { route: ['rl'], rate: 0.3, kind: 'msg' },
      ...(o.extra?.flows ?? []),
    ],
  }
}

const withGateway = (): Scene => {
  const base = direct()
  return {
    entities: {
      ...base.entities,
      checkout: checkout({ tags: [{ text: 'sidecar', icon: 'shield' }] }),
      reg: registry({ label: 'mesh control plane', sub: 'pushes routes + certs' }),
      users: { kind: 'users', x: -8, y: 11, count: 6, label: 'Shoppers', sub: 'web + mobile' },
      gw: { kind: 'gateway', x: -8, y: 5, label: 'API gateway', sub: 'the public front door', tags: [{ text: 'auth', icon: 'lock' }, { text: 'rate limits', icon: 'gauge' }] },
    },
    links: {
      ...base.links,
      ...Object.fromEntries(P.map((p) => [`${p}-r`, { from: p, to: 'reg', style: 'dashed' as const }])),
      ug: { from: 'users', to: 'gw' },
      gc: { from: 'gw', to: 'checkout', label: '/checkout' },
    },
    flows: [
      { route: ['ug', 'gc'], rate: 1.2, back: true },
      { route: [P.map((p) => `c-${p}`)], pick: 'rr', rate: 2.4, back: true },
      { route: ['cr'], rate: 0.3, kind: 'msg' },
    ],
  }
}

export const story: Story = {
  id: 'service-discovery',
  part: 'architecture',
  title: 'Service Discovery',
  summary: 'Instances come and go: a registry and health checks tell callers where to send requests.',
  minutes: 9,
  level: 'intermediate',
  metrics: [
    { id: 'errors', label: 'Checkout errors', unit: 'pct', good: 'low' },
    { id: 'used', label: 'Instances in use', unit: 'none', good: 'high' },
    { id: 'p95', label: 'p95 latency', unit: 'ms', good: 'low' },
  ],
  legend: [
    'req',
    'res',
    { kind: 'ping', label: 'heartbeat' },
    { kind: 'msg', label: 'address update' },
    'fail',
  ],
  goals: [
    { text: 'Why addresses in config go stale', step: 0 },
    { text: 'A registry kept fresh by heartbeats', step: 2 },
    { text: 'Client-side versus server-side discovery', step: 3 },
    { text: 'DNS-based discovery and Kubernetes Services', step: 4 },
    { text: 'Readiness, warm-up and draining', step: 5 },
    { text: 'Health checks that fail safely', step: 7 },
    { text: 'Service meshes and API gateways', step: 8 },
  ],
  steps: [
    {
      short: 'Stale config',
      chapter: 'problem',
      title: 'Addresses in a config file',
      body: [
        'Our Go checkout service calls the pricing service. Its config lists two addresses, `10.0.3.7` and `10.0.3.8`. Overnight the autoscaler replaced the first machine and added a third. Checkout still sends half its calls to an address where nothing listens, and the new instance sits idle because nobody knows it exists.',
        'In a monolith this question never comes up: calling pricing is a function call. With separate services, and machines that come and go many times a day, any hand-written address goes stale.',
      ],
      callout: { kind: 'warn', text: 'In an autoscaled system, the list of instances is data that changes all day, not configuration.' },
      metrics: { errors: 33, used: '1 of 3', p95: 900 },
      scene: {
        entities: {
          checkout: checkout({ tags: [{ text: 'config: .3.7, .3.8', tone: 'amber', icon: 'file' }] }),
          old: { kind: 'service', x: 3, y: -9, label: 'pricing (old)', sub: '10.0.3.7', state: 'ghost', tags: [{ text: 'replaced', tone: 'gray' }] },
          ...pods({
            p1: { load: 0.9, state: 'hot', tags: [{ text: 'all the traffic', tone: 'red', icon: 'alert' }] },
            p2: { load: 0, state: 'off', tags: [{ text: 'idle · unknown', tone: 'gray' }] },
            p3: { load: 0, state: 'off', tags: [{ text: 'idle · unknown', tone: 'gray' }] },
          }),
        },
        links: {
          co: { from: 'checkout', to: 'old', fail: 1 },
          'c-p1': { from: 'checkout', to: 'p1' },
        },
        flows: [
          { route: ['co'], rate: 1.2, kind: 'fail' },
          { route: ['c-p1'], rate: 1.2, back: true },
        ],
      },
    },
    {
      short: 'Registry',
      chapter: 'solution',
      title: 'A registry: the phone book of services',
      body: [
        'A **service registry** keeps the live list. When a pricing instance starts, it **registers**: "pricing, 10.0.5.21, port 8080". When checkout needs pricing, it asks the registry and gets every current address.',
        'Checkout caches the list for a few seconds instead of asking before every call. The registry must not become a bottleneck or a new hop on every request.',
      ],
      callout: { kind: 'tip', text: 'Popular registries: Consul, etcd, ZooKeeper, and the one built into Kubernetes.' },
      changes: ['+ Service registry', '~ Instances register on start', '~ Checkout uses all three'],
      metrics: { errors: 0, used: '3 of 3', p95: 120 },
      scene: direct({ reg: { state: 'new' }, check: { tags: [{ text: 'cached list · 10 s', icon: 'list' }] }, beat: false }),
    },
    {
      short: 'Heartbeats',
      chapter: 'technique',
      title: 'Heartbeats keep the list honest',
      body: [
        'Registering once is not enough: an instance that crashes cannot unregister. So each instance renews its entry every 5 seconds, and the entry expires after 15. Miss three heartbeats and you are off the list.',
        'Pricing instance 2 just crashed. For up to 15 seconds the registry still lists it, and checkout\'s 10-second cache can add another 10, so in the worst case checkout tries it for about 25 seconds (retries on another instance cover that). On a clean shutdown an instance deregisters at once instead of waiting to expire.',
        'Who does the registering? Either the instance itself (*self-registration*, as in the code below), or the platform does it on the instance\'s behalf (*third-party registration*): Kubernetes, Nomad or a host agent watches processes start and stop. The second keeps discovery code out of every service.',
      ],
      predict: {
        question: 'Pricing 2 crashes without deregistering. Heartbeats run every 5 s, entries expire after 15 s, and checkout caches the list for 10 s. How long might checkout keep calling it?',
        hint: 'Add up the worst case of each delay in the chain.',
      },
      callout: { kind: 'insight', text: 'Heartbeats turn "is it alive?" into data the registry can act on, the same idea as a load balancer\'s health checks.' },
      changes: ['+ Heartbeat every 5 s, expiry 15 s', '− Pricing 2 crashed', '~ Removed after 3 missed beats'],
      metrics: { errors: 0, used: '2 of 2', p95: 140 },
      scene: direct({
        pods: { p2: { state: 'down', load: 0, tags: [{ text: 'missed 3 beats', tone: 'red', icon: 'heart' }] } },
        reg: { sub: 'pricing → 2 addresses' },
        use: ['p1', 'p3'],
      }),
      go: {
        code: `func heartbeat(ctx context.Context, reg Registry, self Instance) {
	t := time.NewTicker(5 * time.Second)
	defer t.Stop()
	for {
		select {
		case <-t.C:
			if err := reg.Renew(ctx, self.ID, 15*time.Second); err != nil {
				slog.Warn("heartbeat failed", "err", err)
			}
		case <-ctx.Done():
			// shutting down: leave on purpose instead of expiring
			reg.Deregister(context.Background(), self.ID)
			return
		}
	}
}`,
        caption: '`Registry` is a small interface of our own over whichever client we use (Consul, etcd...). One goroutine with a `time.Ticker` keeps the lease alive, and cancelling the context deregisters.',
        lesson: 'b6-traffic-service-discovery',
      },
    },
    {
      short: 'Who looks up',
      chapter: 'technique',
      title: 'Client-side or server-side discovery?',
      body: [
        'So far checkout looked up addresses and chose an instance itself: **client-side discovery**. It saves a hop and lets the client balance cleverly, but every service, in every language, needs a discovery library.',
        'With **server-side discovery** checkout calls one stable address, and a load balancer behind it reads the registry and picks an instance. Clients stay simple; the balancer is one more hop and one more thing to keep running.',
      ],
      callout: { kind: 'tip', text: 'gRPC clients often do client-side discovery through name resolvers and balancing policies; most HTTP setups lean server-side.' },
      changes: ['+ Load balancer at pricing.internal', '~ Registry feeds the balancer', '~ Checkout knows one address'],
      metrics: { errors: 0, used: '3 of 3', p95: 125 },
      scene: behindLb({ lb: { state: 'new' } }),
    },
    {
      short: 'DNS',
      chapter: 'technique',
      title: 'Discovery through DNS: Kubernetes Services',
      body: [
        'Every program already knows how to look up a name, so DNS is a natural discovery interface. In **Kubernetes**, a Service called `pricing` in namespace `shop` gets the name `pricing.shop.svc.cluster.local` and a stable virtual IP. The control plane tracks which pods are ready (in *EndpointSlices*), and each node forwards traffic for the virtual IP to one of them.',
        'Checkout just calls `http://pricing.shop.svc.cluster.local`. Most teams on Kubernetes never touch a registry directly; it is built in.',
        'Plain DNS (outside Kubernetes\' virtual IPs) has a catch: answers are cached for their TTL by resolvers, runtimes and libraries, and some cache longer than told. Removed instances keep receiving traffic until every cache expires. Keep internal TTLs to seconds, and never rely on DNS alone to take a dead instance out fast.',
      ],
      predict: {
        question: 'Checkout keeps one long-lived HTTP/2 connection to the Service\'s virtual IP. A fourth pricing pod becomes ready. Does it get any of checkout\'s requests?',
        hint: 'Ask when the node picks a pod: per request, or per connection?',
      },
      callout: { kind: 'warn', text: 'The virtual IP balances per *connection*, not per request. A long-lived keep-alive or HTTP/2 connection from checkout keeps hitting the same pod; gRPC services often use a headless Service and client-side balancing.' },
      changes: ['+ Cluster DNS', '~ Registry → Kubernetes API', '~ pricing.internal → Service virtual IP'],
      metrics: { errors: 0, used: '3 of 3', p95: 120 },
      scene: behindLb({
        lb: { label: 'Service: pricing', sub: 'virtual IP 10.96.0.12' },
        reg: { label: 'Kubernetes API', sub: 'EndpointSlices' },
        pods: { p1: { label: 'pricing pod' }, p2: { label: 'pricing pod' }, p3: { label: 'pricing pod' } },
        extra: {
          entities: { dns: { kind: 'dns', x: -8, y: -6, label: 'cluster DNS', sub: 'pricing.shop.svc…', state: 'new' } },
          links: { cd: { from: 'checkout', to: 'dns' } },
          flows: [{ route: ['cd'], rate: 0.4, back: true }],
        },
      }),
      go: {
        code: `// The Service name resolves to one stable virtual IP.
resp, err := client.Get("http://pricing.shop.svc.cluster.local/quote?sku=42")

// A headless Service returns one address per ready pod instead.
addrs, err := net.DefaultResolver.LookupHost(ctx,
	"pricing-headless.shop.svc.cluster.local")`,
        caption: 'From Go, DNS discovery is just a hostname. Remember the connection pool: `http.Client` reuses kept-alive connections, so new pods only get traffic as new connections open.',
        lesson: 'b6-cloud-kubernetes',
      },
    },
    {
      short: 'Readiness',
      chapter: 'case',
      title: 'Case: traffic before the instance is ready',
      body: [
        'A new pricing pod starts and is listed immediately. But it loads price tables for 8 seconds first, so its first requests are slow or fail. This bites hardest right after deploys and scale-ups, when traffic is already moving.',
        'The fix is to separate **alive** from **ready**. A *readiness* check says "send me traffic"; only ready instances are listed. A *liveness* check says "I am not stuck"; failing it gets the process restarted. On shutdown the reverse happens: become unready, get removed, finish in-flight requests (*draining*), then exit.',
        'Ready is still not warm: connection pools are empty and caches are cold. Many balancers (Envoy, HAProxy, cloud load balancers) can **slow start** a new instance, ramping its share of traffic from a trickle to full over 30–60 seconds instead of handing it a full share at once.',
      ],
      callout: { kind: 'tip', text: 'Kubernetes has these built in: `readinessProbe`, `livenessProbe`, and a `preStop` hook plus termination grace period for draining.' },
      changes: ['+ New pod, not ready yet', '+ Readiness probe gates traffic', '+ Slow start ramps its share', '~ Old pod draining'],
      metrics: { errors: 0, used: '2 of 4', p95: 125 },
      scene: behindLb({
        lb: { label: 'Service: pricing', sub: 'virtual IP 10.96.0.12' },
        reg: { label: 'Kubernetes API', sub: 'EndpointSlices' },
        pods: {
          p1: { label: 'pricing pod', state: 'off', tags: [{ text: 'draining', tone: 'amber', icon: 'hourglass' }] },
          p2: { label: 'pricing pod' },
          p3: { label: 'pricing pod' },
        },
        use: ['p2', 'p3'],
        extra: {
          entities: { p4: { kind: 'service', x: 11, y: 0, label: 'pricing pod', sub: 'just started', state: 'new', load: 0.6, tags: [{ text: 'not ready · warming', tone: 'amber', icon: 'clock' }] } },
          links: { 'l-p4': { from: 'lb', to: 'p4', style: 'off', via: [[-2, 8], [11, 8]] } },
          flows: [{ route: ['l-p4'], rate: 0.4, kind: 'ping', bounce: true }],
        },
      }),
      go: {
        code: `var ready atomic.Bool

mux.HandleFunc("GET /readyz", func(w http.ResponseWriter, r *http.Request) {
	if !ready.Load() {
		http.Error(w, "warming up", http.StatusServiceUnavailable)
		return
	}
	w.WriteHeader(http.StatusOK)
})

go func() {
	loadPriceTables(ctx) // seconds of warm-up
	ready.Store(true)
}()`,
        caption: 'Readiness is a flag the service flips when it can really serve. On SIGTERM, flip it back to false before calling `Shutdown` so the instance is removed while it drains.',
        lesson: 'l7-k8s-probes-shutdown',
      },
    },
    {
      short: 'Registry down',
      chapter: 'problem',
      title: 'What if the registry goes down?',
      body: [
        'Every call now depends on the registry, so it must not be a single point of failure. Registries such as etcd, Consul and ZooKeeper run as a small **consensus** cluster: they keep working as long as a majority of nodes is up. Three nodes survive one failure, five survive two.',
        'Clients add a second layer of safety: if the registry cannot be reached, keep using the last list you had. A slightly old list is far better than no list.',
      ],
      predict: {
        question: 'One of the three registry nodes dies, and checkout\'s connection to it breaks. Do checkout\'s calls to pricing start failing?',
        hint: 'Think about the majority, and about what checkout already holds in memory.',
      },
      callout: { kind: 'insight', text: 'Fail static: when the source of truth is unreachable, keep serving with the last known good data.' },
      changes: ['− Registry node 1 down', '~ Majority still up: 2 of 3', '~ Checkout keeps its cached list'],
      metrics: { errors: 0, used: '3 of 3', p95: 125 },
      scene: {
        entities: {
          ...direct().entities,
          checkout: checkout({ tags: [{ text: 'cached list still works', tone: 'green', icon: 'check' }] }),
          reg: registry({ state: 'down', label: 'registry node 1', tags: [{ text: 'down', tone: 'red', icon: 'alert' }] }),
          r2: { kind: 'registry', x: -4, y: -13, label: 'registry node 2', tags: [{ text: 'leader', tone: 'green', icon: 'flag' }] },
          r3: { kind: 'registry', x: 5, y: -11, label: 'registry node 3' },
        },
        links: {
          ...direct({ beat: false }).links,
          cr: { from: 'checkout', to: 'reg', style: 'cut' },
          r23: { from: 'r2', to: 'r3', style: 'beat' },
        },
        flows: [
          { route: [P.map((p) => `c-${p}`)], pick: 'rr', rate: 2.4, back: true },
          { route: ['cr'], rate: 0.3, kind: 'fail' },
          { route: ['r23'], rate: 0.5, kind: 'ping', bounce: true },
        ],
      },
    },
    {
      short: 'Bad checks',
      chapter: 'case',
      title: 'Case: the health check that removes everyone',
      body: [
        'Someone made pricing\'s `/readyz` also query the shared prices database, "to be thorough". The database stalls for 10 seconds, all three pods fail readiness at the same moment, and the registry lists none of them. Checkout now has zero instances, so even requests that never needed the database fail. One slow dependency became a total outage.',
        'Readiness should check what is local to the instance: warmed up, not overloaded, not shutting down. A shared dependency\'s trouble should surface as errors that trip timeouts and circuit breakers. Balancers add two more guards: a **panic threshold** (if most endpoints look unhealthy at once, distrust the checks and spread traffic across all of them) and **passive health checks**, or *outlier detection*, which eject one instance that keeps returning errors without waiting for a probe.',
      ],
      callout: { kind: 'warn', text: 'When every instance fails its health check at the same moment, suspect the check, not the instances.' },
      predict: {
        question: 'Pricing\'s readiness check also queries the shared prices database. The database stalls for 10 seconds. What happens to the list of pricing instances?',
        hint: 'All three pods run the same check against the same database.',
      },
      changes: ['~ /readyz also queries the shared db', '− All 3 pods unready at once', '+ Fix: local-only readiness', '+ Panic threshold, outlier detection'],
      metrics: { errors: 100, used: '0 of 3', p95: 'n/a' },
      scene: {
        entities: {
          checkout: checkout({ tags: [{ text: '0 instances listed', tone: 'red', icon: 'alert' }] }),
          reg: registry({ sub: 'pricing → 0 addresses' }),
          ...pods({
            p1: { state: 'off', load: 0, tags: [{ text: 'unready: db slow', tone: 'red' }] },
            p2: { state: 'off', load: 0, tags: [{ text: 'unready: db slow', tone: 'red' }] },
            p3: { state: 'off', load: 0, tags: [{ text: 'unready: db slow', tone: 'red' }] },
          }),
          pdb: { kind: 'db', x: 16, y: 1, label: 'prices db', sub: 'shared by every pod', state: 'slow', tags: [{ text: 'stalled 10 s', tone: 'amber', icon: 'clock' }] },
        },
        links: {
          cr: { from: 'checkout', to: 'reg', style: 'dashed', label: 'where is pricing?' },
          'c-p2': { from: 'checkout', to: 'p2', fail: 1 },
          'p1-d': { from: 'p1', to: 'pdb', style: 'dashed' },
          'p2-d': { from: 'p2', to: 'pdb', style: 'dashed', label: 'readiness query' },
          'p3-d': { from: 'p3', to: 'pdb', style: 'dashed' },
        },
        flows: [
          { route: ['cr'], rate: 0.3, back: true },
          { route: ['c-p2'], kind: 'fail', rate: 1.2 },
          ...P.map((p): SceneFlow => ({ route: [`${p}-d`], rate: 0.4, speed: 0.4, back: true })),
        ],
      },
    },
    {
      short: 'Mesh',
      chapter: 'technique',
      title: 'Every team rebuilds the same plumbing',
      body: [
        'Discovery is only the start. Every caller also wants retries, timeouts, circuit breakers, TLS between services and metrics, and our teams write them in Go, Java and Python, each slightly differently. During an outage, three implementations behave three ways.',
        'A **service mesh** moves this into a proxy that runs beside every instance (a *sidecar*), such as Envoy in Istio or Linkerd\'s own proxy. The app talks to its local proxy; a control plane pushes routes, certificates and policies to all proxies. The cost is two extra local hops per call and a real system to operate.',
      ],
      callout: { kind: 'tip', text: 'A mesh pays off with many services and many teams. For a handful of Go services, a good shared client library is usually enough.' },
      changes: ['+ Sidecar proxy per instance', '~ Registry → mesh control plane', '~ Retries, mTLS, metrics in the proxy'],
      metrics: { errors: 0, used: '3 of 3', p95: 128 },
      scene: {
        entities: {
          ...direct().entities,
          checkout: checkout({ tags: [{ text: 'app only', icon: 'go' }] }),
          side: { kind: 'lb', x: -3, y: 4, label: 'sidecar proxy', sub: 'retries · mTLS · metrics', state: 'new' },
          reg: registry({ label: 'mesh control plane', sub: 'pushes routes + certs' }),
          ...pods({ p1: { tags: [{ text: 'sidecar', icon: 'shield' }] }, p2: { tags: [{ text: 'sidecar', icon: 'shield' }] }, p3: { tags: [{ text: 'sidecar', icon: 'shield' }] } }),
        },
        links: {
          cs: { from: 'checkout', to: 'side' },
          ...Object.fromEntries(P.map((p) => [`s-${p}`, { from: 'side', to: p }])),
          rs: { from: 'reg', to: 'side', style: 'dashed', label: 'config pushed', via: [[-2, -3], [-3, -3]] },
        },
        flows: [
          { route: ['cs', P.map((p) => `s-${p}`)], pick: 'rr', rate: 2.4, back: true },
          { route: ['rs'], rate: 0.4, kind: 'msg' },
        ],
      },
    },
    {
      short: 'Gateway',
      chapter: 'technique',
      title: 'At the edge: an API gateway',
      body: [
        'Discovery inside the system does not help outside callers. Phones and browsers should not know our internal services at all. An **API gateway** is the single public entry: it checks authentication, applies rate limits, terminates TLS and routes `/checkout` to checkout, `/prices` to pricing, looking them up like any other caller.',
        'Different clients often get their own gateway, a **backend for frontend**, that shapes responses for mobile or web.',
      ],
      callout: { kind: 'warn', text: 'Keep business logic out of the gateway. When it starts knowing about discounts and stock levels, it has become a monolith in front of your services.' },
      changes: ['+ API gateway for outside traffic', '+ Auth and rate limits at the edge', '~ Internal services stay private'],
      metrics: { errors: 0, used: '3 of 3', p95: 130 },
      scene: withGateway(),
    },
    {
      short: 'Recap',
      chapter: 'recap',
      title: 'Recap',
      body: [
        'Hand-written addresses go stale when instances come and go. A registry keeps the live list, heartbeats remove dead instances, and readiness keeps out ones that are not warmed up. Callers look up instances themselves (client-side) or go through a balancer (server-side); Kubernetes does it all behind a DNS name. The registry is a consensus cluster and clients keep a cached list; health checks test only the instance itself, with a panic threshold as a backstop. A mesh moves the plumbing into sidecars, and a gateway guards the edge.',
        'Once requests can find services, a single business action often spans several of them. That is the next story: **Sagas & Distributed Transactions**.',
      ],
      metrics: { errors: 0, used: '3 of 3', p95: 130 },
      scene: withGateway(),
    },
  ],
  lessons: ['b6-traffic-service-discovery', 'b6-cloud-kubernetes', 'l7-k8s-probes-shutdown', 'b4-coord-failure-detection', 'b6-traffic-ingress-gateways', 'b4-consensus-coordination'],
  goTakeaway:
    'A Go service takes part in discovery in three small ways: it registers or is registered on start (often just by running in Kubernetes), it exposes fast `/readyz` and `/healthz` handlers backed by an `atomic.Bool` and real dependency checks, and on SIGTERM it turns unready, waits briefly, then calls `http.Server.Shutdown` to drain. As a caller, prefer a stable DNS name, set timeouts on your `http.Client`, and remember that kept-alive connections pin you to old instances, so cap connection lifetimes or use client-side balancing for gRPC.',
  thinking: {
    model: 'Treat "where are the instances?" as live data with an owner, a freshness and a failure mode. Every answer a caller holds (a cached list, a DNS reply, an open connection) is a copy that may be stale; the design question is how stale it can get and what happens when it is wrong.',
    questions: [
      'Who writes the instance list, and who reads it on the hot path?',
      'How long can a dead instance keep getting traffic: expiry plus every cache and connection along the way?',
      'What does a caller do when the registry is unreachable?',
      'Is this health check testing the instance, or something every instance shares?',
      'Where does balancing happen: per request, or once per connection?',
    ],
    approach: [
      'Follow one call: name → address list → chosen instance → connection.',
      'Add up the staleness: heartbeat expiry, propagation, client cache or DNS TTL, connection lifetime.',
      'Separate liveness, readiness and warm-up, and decide exactly what each one checks.',
      'Ask what happens when the registry, a check or a whole pool fails; aim for "keep serving with the last good list".',
      'Only then pick tooling: platform DNS first, client-side balancing for long-lived connections, a mesh when many teams need the same policies.',
    ],
    rulesOfThumb: [
      'On Kubernetes, use Service DNS names before adding a separate registry.',
      'Readiness checks local state only; shared dependencies belong behind timeouts and circuit breakers.',
      'With long-lived connections, cap their lifetime or balance client-side, or new instances get no traffic.',
      'Fail static: a stale list beats an empty one, unless most of it is genuinely dead.',
    ],
    misconceptions: [
      { myth: 'Once an instance is deregistered, callers stop using it at once.', reality: 'Callers hold cached lists, DNS answers and open connections; removal takes as long as the slowest of them.' },
      { myth: 'A deeper health check is a safer health check.', reality: 'Checking a shared dependency can mark every instance unhealthy together and turn one slow database into a total outage.' },
    ],
    models: ['where-is-the-state', 'what-if-it-fails', 'blast-radius'],
  },
  modelNote: 'A conceptual model: addresses, timings and latencies are illustrative, heartbeats and lookups are slowed down so you can follow them, and real registries and Kubernetes have many more knobs than shown.',
}
