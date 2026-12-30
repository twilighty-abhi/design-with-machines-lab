import type { EntityState, Scene, SceneEntity, SceneFlow, SceneLink, SceneTag, Story } from '../../types/story.ts'

// --- scene helpers (local to this story) -----------------------------------
// Three availability zones, one node each, drawn as dashed floor areas. Pods sit in slots.
// Rows are 11 apart and columns 8 apart so labels and tags never run into the next pod.
// Zone B is the back row: a zone's tags float above the row behind it, and zone A's tags then
// land on B's third slot, which is empty whenever zone A carries a tag.
const SLOT = {
  a1: [-3, 0], a2: [5.5, 0], a3: [14, 0],
  b1: [-3, -11], b2: [5.5, -11], b3: [14, -11],
  c1: [-3, 11], c2: [5.5, 11], c3: [14, 11],
} as const
type Slot = keyof typeof SLOT
type ZoneId = 'za' | 'zb' | 'zc'

interface Pod { at: Slot; load?: number; state?: EntityState; tags?: SceneTag[]; sub?: string }

const pod = (n: number, p: Pod): SceneEntity => ({
  kind: 'server',
  x: SLOT[p.at][0],
  y: SLOT[p.at][1],
  label: `orders-api-${n}`,
  sub: p.sub ?? 'Go pod',
  load: p.load ?? 0.4,
  ...(p.state ? { state: p.state } : {}),
  ...(p.tags ? { tags: p.tags } : {}),
})

const zone = (name: string, n: number, y: number, extra: Partial<SceneEntity> = {}): SceneEntity => ({
  // the name is painted along the zone's left end: keep it short and leave room before the first pod
  kind: 'zone', x: 5, y, w: 27, h: 11, label: `zone ${name}`, sub: `node ${n}`, ...extra,
})

interface Opts {
  zones?: Partial<Record<ZoneId, Partial<SceneEntity>>>
  extra?: Record<string, SceneEntity>
  links?: Record<string, SceneLink>
  flows?: SceneFlow[]
  rate?: number
  db?: Partial<SceneEntity> | false
  dbRate?: number
  lb?: Partial<SceneEntity>
}

const DB_X = 21
const DB_Y = 3
/** Side panel spot (upgrade script, autoscalers, operator): left of zone A, clear of the wires. */
const SIDE = { x: -12, y: -12 }
const NOT_SERVING = new Set<EntityState>(['down', 'ghost', 'off'])

/** The cluster: shoppers → Service → pods in three zones → database. */
const cluster = (pods: Record<string, Pod>, o: Opts = {}): Scene => {
  const entities: Record<string, SceneEntity> = {
    users: { kind: 'users', x: -17, y: -2, count: 6, label: 'shoppers' },
    lb: { kind: 'lb', x: -11, y: 0, label: 'orders Service', sub: 'ready endpoints only', ...o.lb },
    za: zone('A', 1, 0, o.zones?.za),
    zb: zone('B', 2, -11, o.zones?.zb),
    zc: zone('C', 3, 11, o.zones?.zc),
  }
  const links: Record<string, SceneLink> = { ul: { from: 'users', to: 'lb' } }
  const fast: string[] = []
  const slow: string[] = []
  const toDb: string[] = []
  for (const [id, p] of Object.entries(pods)) {
    entities[id] = pod(Number(id.slice(1)), p)
    const up = !(p.state && NOT_SERVING.has(p.state))
    const [px, py] = SLOT[p.at]
    // wires run in lanes between the rows: in from the balancer below a row, out to the db above it
    const inLane: [number, number][] = [[px, py + 4]]
    links[`l${id}`] = up ? { from: 'lb', to: id, via: inLane } : { from: 'lb', to: id, style: 'off', via: inLane }
    if (!up) continue
    if (p.state === 'slow') slow.push(`l${id}`)
    else fast.push(`l${id}`)
    if (o.db !== false) {
      links[`d${id}`] = { from: id, to: 'db', via: [[DB_X, py - 4]] }
      toDb.push(`d${id}`)
    }
  }
  if (o.db !== false) {
    entities.db = { kind: 'db', x: DB_X, y: DB_Y, label: 'orders db', sub: 'managed, multi-AZ', load: 0.35, ...(o.db ?? {}) }
  }
  const flows: SceneFlow[] = []
  if (fast.length) flows.push({ route: ['ul', fast], pick: 'rr', rate: o.rate ?? 3, back: true })
  if (slow.length) flows.push({ route: ['ul', slow], pick: 'rr', rate: 0.8, kind: 'slow', speed: 0.4 })
  if (toDb.length) flows.push({ route: [toDb], pick: 'rr', rate: o.dbRate ?? 1, back: true })
  return {
    entities: { ...entities, ...o.extra },
    links: { ...links, ...o.links },
    flows: [...flows, ...(o.flows ?? [])],
  }
}

/** Where the scheduler first put six pods: packed, not spread. */
const packed = (ex: Partial<Record<string, Partial<Pod>>> = {}): Record<string, Pod> => ({
  p1: { at: 'a1', ...ex.p1 },
  p2: { at: 'a2', ...ex.p2 },
  p3: { at: 'a3', ...ex.p3 },
  p4: { at: 'b1', ...ex.p4 },
  p5: { at: 'b2', ...ex.p5 },
  p6: { at: 'c1', ...ex.p6 },
})

/** Six pods, two per zone. */
const spread = (ex: Partial<Record<string, Partial<Pod>>> = {}): Record<string, Pod> => ({
  p1: { at: 'a1', ...ex.p1 },
  p2: { at: 'a2', ...ex.p2 },
  p3: { at: 'b1', ...ex.p3 },
  p4: { at: 'b2', ...ex.p4 },
  p5: { at: 'c1', ...ex.p5 },
  p6: { at: 'c2', ...ex.p6 },
})

/** Eight pods after the autoscaler added two. */
const eight = (load: number, ex: Partial<Record<string, Partial<Pod>>> = {}): Record<string, Pod> => ({
  p1: { at: 'a1', load, ...ex.p1 },
  p2: { at: 'a2', load, ...ex.p2 },
  p7: { at: 'a3', load, ...ex.p7 },
  p3: { at: 'b1', load, ...ex.p3 },
  p4: { at: 'b2', load, ...ex.p4 },
  p8: { at: 'b3', load, ...ex.p8 },
  p5: { at: 'c1', load, ...ex.p5 },
  p6: { at: 'c2', load, ...ex.p6 },
})

const batch = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'job', x: 15, y: -11, label: 'report-builder', sub: 'nightly batch', ...extra,
})

export const story: Story = {
  id: 'kubernetes-production',
  part: 'shipping',
  title: 'Kubernetes in Production',
  summary: 'Surviving node drains and zone loss: disruption budgets, topology spread, autoscalers, network policies and stateful sets.',
  minutes: 12,
  level: 'advanced',
  metrics: [
    { id: 'ready', label: 'Ready pods', unit: 'none', good: 'high' },
    { id: 'p99', label: 'p99 latency', unit: 'ms', good: 'low' },
    { id: 'errors', label: 'Errors', unit: 'pct', good: 'low' },
    { id: 'nodes', label: 'Nodes', unit: 'count' },
  ],
  legend: [
    'req',
    'res',
    { kind: 'slow', label: 'starved or throttled request' },
    { kind: 'fail', label: 'failed request or refused call' },
    { kind: 'ping', label: 'health check' },
    { kind: 'msg', label: 'queued job' },
    { kind: 'write', label: 'replication' },
  ],
  goals: [
    { text: 'Requests, limits and the three QoS classes', step: 2 },
    { text: 'Making a Go process fit its container: GOMAXPROCS and GOMEMLIMIT', step: 3 },
    { text: 'PodDisruptionBudgets and how a node drain uses the eviction API', step: 5 },
    { text: 'Graceful termination: preStop, SIGTERM, readiness and the grace period', step: 6 },
    { text: 'Topology spread so one zone outage costs a third, not half', step: 7 },
    { text: 'HPA, VPA, node autoscalers (Cluster Autoscaler, Karpenter) and KEDA', step: 8 },
    { text: 'Default-deny NetworkPolicy', step: 10 },
    { text: 'StatefulSets, operators, and when a database belongs outside the cluster', step: 11 },
  ],
  steps: [
    {
      short: 'The cluster',
      chapter: 'setup',
      title: 'It runs on Kubernetes. Is it production-ready?',
      body: [
        'Our Go service `orders-api` runs as a **Deployment** with six replicas behind a **Service**. The cluster has three nodes, one per availability zone. It passed every test in staging, and `kubectl get pods` shows six green rows.',
        'But the manifest is the bare minimum: no resource requests, no disruption budget, no spread rule, no network policy. Kubernetes keeps six pods running. It does not know which failures you care about until you tell it.',
      ],
      callout: { kind: 'insight', text: 'Kubernetes is a set of control loops that keep moving the cluster toward what you declared. What you leave out of the spec, it is free to optimise away.' },
      metrics: { ready: '6/6', p99: 80, errors: 0.1, nodes: 3 },
      scene: cluster(packed(), { zones: { za: { tags: [{ text: '3 pods', tone: 'gray' }] } } }),
    },
    {
      short: 'Starved',
      chapter: 'problem',
      title: 'The node looked empty, so the scheduler filled it',
      body: [
        'One night a batch job, `report-builder`, lands on node 2. Neither it nor our pods declare **requests**, so the scheduler sees a node with plenty of room. The scheduler places pods by what they *request*, not by what they actually use.',
        'The batch job grabs nearly every core. Our two pods on that node get scraps of CPU, so their requests crawl and p99 jumps from 80 ms to over a second. Nothing crashed, so no alert about pods fired; only the latency graph shows it.',
      ],
      callout: { kind: 'warn', text: 'A pod with no requests is invisible to the scheduler. It can be packed onto a node that is already busy, and it is the first to go under memory pressure.' },
      changes: ['+ report-builder batch job on node 2', '~ No requests, so node 2 looked empty', '~ orders-api-4 and -5 starved of CPU', '~ p99 80 ms → 1.4 s'],
      metrics: { ready: '6/6', p99: 1400, errors: 2.5, nodes: 3 },
      scene: cluster(
        packed({
          p4: { state: 'slow', load: 0.97, tags: [{ text: 'starved', tone: 'amber', icon: 'hourglass' }] },
          p5: { state: 'slow', load: 0.97, tags: [{ text: 'starved', tone: 'amber', icon: 'hourglass' }] },
        }),
        {
          zones: { zb: { tags: [{ text: 'node CPU 100%', tone: 'red', icon: 'alert' }] } },
          extra: { batch: batch({ sub: 'no requests or limits', state: 'hot', load: 1, tags: [{ text: 'BestEffort', tone: 'gray' }] }) },
        },
      ),
    },
    {
      short: 'Requests, QoS',
      chapter: 'technique',
      title: 'Requests reserve, limits cap, QoS decides who goes first',
      body: [
        'A **request** is a reservation: the scheduler only places a pod on a node with that much unreserved CPU and memory. A **limit** is a ceiling the kernel enforces. Over its CPU limit a container is **throttled** (it waits for the next time slice); over its memory limit it is **OOMKilled** and restarted. CPU can be squeezed; memory cannot.',
        'The mix sets a pod\'s **QoS class**. *Guaranteed*: every container has CPU and memory limits equal to its requests. *Burstable*: some requests or limits, but not that. *BestEffort*: none at all. When a node runs short of memory, the kubelet evicts pods using more than they requested first (every BestEffort pod qualifies), ranked by priority and then by how far over they are.',
        'We measure under load and set `orders-api` to request 500m CPU and 256Mi memory, with the memory limit equal to the request. We give the batch job requests and limits too, so it can no longer starve its neighbours.',
      ],
      callout: { kind: 'tip', text: 'QoS is not importance. A batch job can be Guaranteed and a checkout pod BestEffort. Use a PriorityClass to say what matters; use requests and limits to say what a pod needs.' },
      changes: ['+ orders-api: request 500m CPU, 256Mi memory', '+ Memory limit = request (no surprise OOMs from neighbours)', '+ Batch job: requests = limits (Guaranteed)', '~ p99 back to 85 ms'],
      metrics: { ready: '6/6', p99: 85, errors: 0.1, nodes: 3 },
      scene: cluster(
        packed({
          p4: { tags: [{ text: 'req 500m · 256Mi', icon: 'gauge' }] },
          p5: { tags: [{ text: 'Burstable', tone: 'blue' }] },
          p1: { tags: [{ text: 'req 500m · 256Mi', icon: 'gauge' }] },
        }),
        {
          extra: { batch: batch({ load: 0.7, sub: 'req = lim 2 CPU', tags: [{ text: 'Guaranteed', tone: 'green', icon: 'check' }, { text: 'throttled at 2', tone: 'amber' }] }) },
        },
      ),
    },
    {
      short: 'Go runtime',
      chapter: 'technique',
      title: 'Teach the Go runtime about its container',
      body: [
        'A pod with a CPU limit of 2 on a 16-core node: before Go 1.25 the runtime set `GOMAXPROCS` to 16, the node\'s core count. Sixteen threads (GC workers included) burn the pod\'s CPU quota early in each 100 ms period, then the whole pod is throttled until the next one. Average CPU looks fine; p99 grows a sawtooth. Since Go 1.25, on Linux the default `GOMAXPROCS` respects the cgroup CPU limit (CPU requests are not considered); on older versions set it yourself.',
        'Memory is the other half. The garbage collector paces itself by heap growth (`GOGC`), not by the container\'s limit, so a heap can grow past 256Mi and get OOMKilled while plenty of garbage was collectable. A **soft memory limit** (`GOMEMLIMIT` or `debug.SetMemoryLimit`) makes the GC work harder as the heap nears it. Set it a little below the hard limit.',
      ],
      callout: { kind: 'warn', text: 'A soft limit is not a safety net for a real leak. If live data truly outgrows the container, the GC spends more and more CPU and the pod is still killed. Watch OOMKilled restarts and the throttling counters cAdvisor exports.' },
      changes: ['~ GOMAXPROCS follows the CPU limit (Go 1.25+)', '+ GOMEMLIMIT ≈ 90% of the memory limit', '+ Alerts on OOMKilled restarts and CPU throttling'],
      metrics: { ready: '6/6', p99: 80, errors: 0.1, nodes: 3 },
      predict: {
        question: 'A Go pod has a CPU limit of 2 and runs on a 16-core node with GOMAXPROCS=16. Its average CPU use is only 1.2 cores. Why might its p99 latency still spike?',
        hint: 'The CPU limit is enforced as a quota per short period, not as an average.',
      },
      scene: cluster(
        packed({
          p1: { tags: [{ text: 'GOMAXPROCS=2', icon: 'go' }] },
          p4: { tags: [{ text: 'GOMEMLIMIT 230MiB', icon: 'gauge' }] },
          p6: { tags: [{ text: 'throttled 0%', tone: 'green', icon: 'check' }] },
        }),
        { extra: { batch: batch({ load: 0.7, sub: 'req = lim 2 CPU' }) } },
      ),
      go: {
        code: `// tuneForContainer gives the GC a soft target below the pod's hard memory limit.
func tuneForContainer() {
	if os.Getenv("GOMEMLIMIT") != "" {
		return // set in the pod spec: respect it
	}
	b, err := os.ReadFile("/sys/fs/cgroup/memory.max") // cgroup v2
	if err != nil {
		return
	}
	limit, err := strconv.ParseInt(strings.TrimSpace(string(b)), 10, 64)
	if err != nil {
		return // "max" means no memory limit
	}
	soft := limit / 10 * 9 // ~10% left for memory the Go runtime does not manage
	debug.SetMemoryLimit(soft)
	slog.Info("container tuning",
		"mem_limit", limit, "gomemlimit", soft,
		"gomaxprocs", runtime.GOMAXPROCS(0)) // Go 1.25+: follows the CPU limit
}`,
        caption: 'Reading cgroup v2\'s `memory.max` lets the service set its own soft limit. A simpler route is an env var `GOMEMLIMIT` filled from the pod\'s memory limit with the Downward API, but that sets 100% of the limit, leaving no margin.',
        lesson: 'l7-container-runtime-tuning',
      },
    },
    {
      short: 'Drain',
      chapter: 'problem',
      title: 'Upgrade day: two nodes drained at once',
      body: [
        'The platform team upgrades the cluster. Their script **cordons** a node (no new pods land there) and **drains** it (evicts every pod), and to save time it drains nodes 1 and 2 together. Five of our six pods are evicted in the same minute. The replacements have nowhere to go: node 3 is full.',
        'Worse, the pods that were evicted dropped requests mid-flight. Load balancers kept sending traffic to them for a few seconds after they began shutting down, and our Go process exited the moment it got `SIGTERM`.',
      ],
      callout: { kind: 'warn', text: 'Drains, node upgrades and autoscaler scale-downs are routine. Without a disruption budget, Kubernetes has no reason to keep any of your pods running during them.' },
      changes: ['+ Upgrade script drains nodes 1 and 2 together', '− 5 of 6 pods evicted at once', '~ Replacements Pending: no room on node 3', '~ Requests to terminating pods fail'],
      metrics: { ready: '1/6', p99: 2100, errors: 18, nodes: 3 },
      scene: cluster(
        packed({
          p1: { state: 'down' }, p2: { state: 'down' }, p3: { state: 'down' }, p4: { state: 'down' }, p5: { state: 'down' },
          p6: { state: 'hot', load: 1, tags: [{ text: 'alone', tone: 'red', icon: 'alert' }] },
        }),
        {
          zones: {
            za: { tags: [{ text: 'cordoned · draining', tone: 'amber', icon: 'ban' }] },
            zb: { tags: [{ text: 'cordoned · draining', tone: 'amber', icon: 'ban' }] },
          },
          extra: { ctl: { kind: 'ci', ...SIDE, label: 'node upgrade', sub: 'drain 1 and 2 together', state: 'hot' } },
          links: { cp1: { from: 'ctl', to: 'p1', style: 'dashed', label: 'evict', via: [[-3, -5.5]] }, cp4: { from: 'ctl', to: 'p4', style: 'dashed', label: 'evict' } },
          flows: [{ route: ['ul', ['lp1', 'lp4']], pick: 'rr', rate: 1.2, kind: 'fail' }, { route: [['cp1', 'cp4']], pick: 'rr', rate: 0.6, kind: 'msg' }],
          rate: 1.5,
        },
      ),
    },
    {
      short: 'Budgets',
      chapter: 'technique',
      title: 'A PodDisruptionBudget says how many may go',
      body: [
        'A **PodDisruptionBudget** (PDB) for `orders-api` says `maxUnavailable: 1`. `kubectl drain` evicts pods through the **eviction API**, which checks the budget first. If one pod is already down, the API refuses the next eviction with HTTP 429 and the drain retries later. It only moves on once the replacement is running and ready elsewhere.',
        'Know its limits. A PDB covers **voluntary** disruptions that go through the eviction API: drains, node autoscaler scale-down, some upgrade tools. A node crash, a kernel panic or a zone outage ignores it. And a budget that allows zero disruptions (`maxUnavailable: 0`, or `minAvailable` equal to the replica count) blocks every drain forever, which the platform team will rightly hate.',
      ],
      callout: { kind: 'tip', text: 'Alert when a PDB has shown zero allowed disruptions for a long time (its status field `disruptionsAllowed`). It means either your pods are unhealthy or a drain is stuck behind you.' },
      changes: ['+ PDB: maxUnavailable 1', '~ Drain waits: eviction refused (429) while one pod is down', '~ orders-api-1 rescheduled to node 3 before the next eviction'],
      metrics: { ready: '5/6', p99: 95, errors: 0.1, nodes: 3 },
      scene: cluster(
        packed({
          p1: { at: 'c2', state: 'new', tags: [{ text: 'rescheduled', tone: 'blue', icon: 'refresh' }] },
          p2: { tags: [{ text: 'waits: PDB', tone: 'amber', icon: 'hourglass' }] },
          p3: { tags: [{ text: 'waits: PDB', tone: 'amber', icon: 'hourglass' }] },
        }),
        {
          zones: { za: { tags: [{ text: 'cordoned · draining', tone: 'amber', icon: 'ban' }] } },
          extra: { ctl: { kind: 'ci', ...SIDE, label: 'node upgrade', sub: 'one node at a time', tags: [{ text: '429: retry later', tone: 'amber', icon: 'shield' }] } },
          links: { cp2: { from: 'ctl', to: 'p2', style: 'dashed', label: 'evict?', via: [[5.5, -5.5]] } },
          flows: [{ route: ['cp2'], rate: 0.6, kind: 'fail' }],
        },
      ),
    },
    {
      short: 'Graceful exit',
      chapter: 'technique',
      title: 'Leave the endpoint list before you stop serving',
      body: [
        'When a pod is deleted, two things start **at the same time**: the control plane removes it from the Service\'s endpoints (and every node\'s proxy and the cloud load balancer must hear about that), and the kubelet runs the pod\'s `preStop` hook and then sends `SIGTERM`. If the process exits at once, it beats the endpoint update and drops traffic.',
        'So the Go process waits a few seconds after `SIGTERM` (or a `preStop` hook sleeps for it), then calls `http.Server.Shutdown`, which stops accepting connections and lets in-flight requests finish. Everything must fit inside `terminationGracePeriodSeconds` (30 s by default, counted from the start of `preStop`); after that the kubelet sends `SIGKILL`.',
      ],
      callout: { kind: 'insight', text: 'A terminating pod is already marked not ready in its EndpointSlice. Failing `/readyz` mainly helps load balancers that health-check pods directly. The wait is what actually closes the race.' },
      changes: ['+ Wait ~5 s after SIGTERM before shutting down', '+ /readyz returns 503 while draining', '+ Shutdown with a deadline under the grace period', '~ Errors during drains 18% → 0.02%'],
      metrics: { ready: '5/6', p99: 90, errors: 0.02, nodes: 3 },
      scene: cluster(
        packed({
          p1: { at: 'c2' },
          p2: { state: 'off', tags: [{ text: 'readyz 503', tone: 'amber', icon: 'ban' }, { text: 'finishing in-flight', icon: 'hourglass' }] },
        }),
        {
          zones: { za: { tags: [{ text: 'cordoned · draining', tone: 'amber', icon: 'ban' }] } },
          flows: [{ route: ['lp2'], rate: 0.6, kind: 'ping', bounce: true }],
        },
      ),
      go: {
        code: `func main() {
	var ready atomic.Bool
	ready.Store(true)
	mux := http.NewServeMux()
	mux.HandleFunc("GET /readyz", func(w http.ResponseWriter, r *http.Request) {
		if !ready.Load() {
			http.Error(w, "draining", http.StatusServiceUnavailable)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	})
	srv := &http.Server{Addr: ":8080", Handler: mux}
	go srv.ListenAndServe()

	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGTERM)
	defer stop()
	<-ctx.Done()                // SIGTERM arrives after any preStop hook
	ready.Store(false)          // fail readiness for LBs that probe pods
	time.Sleep(5 * time.Second) // let every proxy drop this endpoint
	sctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	srv.Shutdown(sctx) // finish in-flight work inside the grace period
}`,
        caption: '5 s of waiting plus up to 20 s of draining fits a 30 s grace period. Size the numbers to your slowest normal request, and log the error from `Shutdown` in real code.',
        lesson: 'l7-k8s-probes-shutdown',
      },
    },
    {
      short: 'Zone spread',
      chapter: 'case',
      title: 'Zone A goes dark',
      body: [
        'Remember where the scheduler first put our pods: three in zone A. When zone A has an outage, half our capacity vanishes at once and the PDB does nothing, because nobody asked to evict anything. Recent Kubernetes versions apply a soft default spread, but it is a preference, not a promise.',
        'We add **topology spread constraints**: `maxSkew: 1` over `topology.kubernetes.io/zone` with `whenUnsatisfiable: DoNotSchedule`, plus a softer one (`ScheduleAnyway`) over `kubernetes.io/hostname` so pods also spread across nodes. Now no zone holds more than one pod above any other. Losing zone A costs two pods of six, and the others have headroom to absorb the load.',
      ],
      callout: { kind: 'warn', text: 'Spread is checked only when a pod is scheduled. After scale-downs and outages the layout drifts; a rollout or a descheduler puts it right. Size each zone to carry the load of a lost one.' },
      changes: ['+ Spread: maxSkew 1 across zones (hard)', '+ Spread across nodes (soft)', '~ Placement 3/2/1 → 2/2/2', '− Zone A down: 2 pods lost, 4 serve'],
      metrics: { ready: '4/6', p99: 120, errors: 0.3, nodes: 2 },
      predict: {
        question: 'Six pods, three zones, no spread rule of your own. What does the scheduler guarantee about how many pods survive losing one zone?',
        hint: 'The scheduler optimises for fitting pods onto nodes; failure domains only count if a constraint says so.',
      },
      scene: cluster(
        spread({
          p1: { state: 'down' }, p2: { state: 'down' },
          p3: { load: 0.6 }, p4: { load: 0.6 }, p5: { load: 0.6 }, p6: { load: 0.6 },
        }),
        {
          zones: {
            za: { state: 'down', tags: [{ text: 'zone outage', tone: 'red', icon: 'alert' }] },
            zb: { tags: [{ text: 'maxSkew 1', tone: 'green', icon: 'split' }] },
          },
          rate: 3,
        },
      ),
    },
    {
      short: 'Autoscalers',
      chapter: 'technique',
      title: 'Four autoscalers, four different jobs',
      body: [
        'The **HorizontalPodAutoscaler** (HPA) changes the replica count to hold a metric near a target, for example CPU at 70% *of the request* (so it needs requests) or requests per second from a custom metric. By default it waits about five minutes before scaling down, to avoid flapping. The **VerticalPodAutoscaler** (VPA, an add-on) changes the *requests* instead, from observed usage; applying them may restart pods. Do not let both act on the same CPU or memory signal. Many teams run VPA in recommendation-only mode to right-size requests.',
        'More pods need room. The **Cluster Autoscaler** adds nodes to a node group when pods are Pending and removes underused nodes (respecting PDBs). **Karpenter**, on clouds that support it, launches nodes sized for the pending pods directly and consolidates later. **KEDA** scales on event sources such as queue depth or consumer lag, can scale a worker to zero, and does it by driving an HPA.',
      ],
      callout: { kind: 'tip', text: 'Pick the signal that leads the pain. CPU works for request-serving Go services; queue depth or age works for workers; scaling on latency alone reacts after users already feel it.' },
      changes: ['+ HPA: 6–20 pods, CPU 70% of request', '+ Node autoscaler adds node 4', '+ KEDA scales the email worker on queue depth', '~ 6 → 8 pods'],
      metrics: { ready: '8/8', p99: 85, errors: 0.1, nodes: 4 },
      scene: cluster(eight(0.55, { p7: { state: 'new' }, p8: { state: 'new' } }), {
        extra: {
          auto: { kind: 'monitor', x: -12, y: -17, label: 'autoscalers', sub: 'metrics → decisions', tags: [{ text: 'HPA: CPU 70%', icon: 'trend' }, { text: 'nodes: +1', icon: 'server' }, { text: 'KEDA: queue depth', icon: 'list' }] },
          q: { kind: 'queue', x: 2, y: -22, label: 'email jobs', count: 6, capacity: 8 },
          wk: { kind: 'worker', x: 10, y: -22, label: 'email worker', sub: 'goroutines', state: 'new', tags: [{ text: '0 → 3 replicas', tone: 'blue' }] },
        },
        links: { qw: { from: 'q', to: 'wk' } },
        flows: [{ route: ['qw'], rate: 1.2, kind: 'msg' }],
        rate: 4,
      }),
    },
    {
      short: 'Spike',
      chapter: 'case',
      title: 'The sale starts before the nodes do',
      body: [
        'At 9:00 a sale triples traffic in a minute. The HPA reacts within its sync loop and asks for 12 pods. Eight fit; four sit **Pending** because every node is full. The node autoscaler requests a node, but booting it, joining the cluster, pulling the image and passing readiness takes minutes (here about three, illustrative). Meanwhile eight pods carry the load of twelve.',
        'Autoscaling is for the traffic you did not predict. For the traffic you did, scale ahead: raise the HPA\'s minimum replicas before the event. Keep spare room with low-priority **placeholder pods** that the scheduler preempts the moment real pods need the space (the autoscaler then replaces that capacity in the background). Small images and fast startup shrink the gap for everything else.',
      ],
      callout: { kind: 'insight', text: 'Scaling is a chain: metric → HPA → Pending pod → new node → image pull → ready. Your headroom must cover the time of the whole chain, not just the first link.' },
      changes: ['~ Traffic ×3 in one minute', '+ HPA wants 12 pods; 4 Pending', '~ New node ~3 min away', '~ p99 85 ms → 450 ms until it arrives'],
      metrics: { ready: '8/12', p99: 450, errors: 1.2, nodes: 4 },
      predict: {
        question: 'The HPA asks for four more pods, but every node is full. What happens to those pods, and what decides how long until they serve traffic?',
        hint: 'Follow one pod from "created" to "ready" and list every step that takes time.',
      },
      scene: cluster(eight(0.92, { p1: { state: 'hot' }, p3: { state: 'hot' }, p5: { state: 'hot' } }), {
        extra: {
          auto: { kind: 'monitor', x: -12, y: -17, label: 'autoscalers', sub: 'metrics → decisions', tags: [{ text: 'HPA: want 12', tone: 'amber', icon: 'trend' }, { text: 'node: ~3 min', tone: 'amber', icon: 'clock' }] },
          pending: { kind: 'server', x: -15, y: 14, label: '4 pods Pending', sub: 'no node has room', state: 'ghost', tags: [{ text: 'unschedulable', tone: 'amber', icon: 'hourglass' }] },
        },
        rate: 5.5,
        dbRate: 2,
      }),
    },
    {
      short: 'Network policy',
      chapter: 'technique',
      title: 'By default, every pod can reach every pod',
      body: [
        'Kubernetes networking is flat: any pod can open a connection to any other pod in the cluster. If `report-builder` is compromised through a vulnerable dependency, it can reach the orders database directly, and so can every other workload.',
        'A **NetworkPolicy** selects pods by label and namespace and lists what may connect. Start with a **default deny** for ingress (and ideally egress) in the namespace, then allow only the arrows on your design diagram: the ingress controller to `orders-api`, `orders-api` to the database on its port, everyone to cluster DNS on port 53. Forgetting DNS in an egress deny is the classic first outage. Blocking the cloud metadata address stops a compromised pod from fetching node credentials.',
      ],
      callout: { kind: 'warn', text: 'Policies are enforced by the network plugin (CNI). On a plugin without NetworkPolicy support, they are accepted and silently do nothing. Test that a denied connection really fails.' },
      changes: ['+ Default deny ingress and egress', '+ Allow: ingress → orders-api, orders-api → db, all → DNS', '− report-builder → db blocked'],
      metrics: { ready: '6/6', p99: 80, errors: 0.1, nodes: 3 },
      scene: cluster(spread(), {
        db: { tags: [{ text: 'allow: orders-api', tone: 'green', icon: 'shield' }] },
        extra: { batch: batch({ x: 14, y: 11, state: 'hot', sub: 'compromised', tags: [{ text: 'default deny', tone: 'red', icon: 'ban' }] }) },
        links: { bx: { from: 'batch', to: 'db', style: 'cut', label: 'denied', fail: 1, via: [[21, 11]] } },
        flows: [{ route: ['bx'], rate: 0.8, kind: 'fail' }],
      }),
    },
    {
      short: 'Stateful',
      chapter: 'tradeoff',
      title: 'StatefulSets, operators, and the database question',
      body: [
        'A **StatefulSet** gives each pod a stable name (`pg-0`, `pg-1`, ...), a stable DNS name through a headless Service, its own PersistentVolumeClaim that follows it across restarts, and ordered start-up and updates. That is what a database needs from the platform. But cloud block volumes are usually zonal, so `pg-0` can only run in zone A; if zone A dies, it waits.',
        'A StatefulSet knows nothing about primaries, replication, failover, backups or major upgrades. An **operator** adds that: a controller watching a **custom resource** (CRD) that describes the database, running a reconcile loop that encodes the DBA\'s runbook. With a mature operator and people who know it, running databases on Kubernetes is reasonable. For a small team with a good managed database available, the managed service is usually the better trade: we keep `orders db` outside the cluster.',
      ],
      callout: { kind: 'warn', text: 'A StatefulSet keeps a pod\'s name and disk. It does not know what a primary is.' },
      changes: ['+ Option: Postgres as a StatefulSet, 3 members', '+ Operator reconciles a custom resource', '~ Each volume pinned to its zone', '~ Decision: keep the managed database'],
      metrics: { ready: '6/6', p99: 80, errors: 0.1, nodes: 3 },
      scene: cluster(spread(), {
        db: { state: 'ghost', label: 'managed db', sub: 'the option we keep', tags: [{ text: 'multi-AZ failover', tone: 'green', icon: 'check' }] },
        extra: {
          pg0: { kind: 'db', x: 14, y: 0, label: 'pg-0', sub: 'primary · PVC zone A', state: 'new' },
          pg1: { kind: 'replica', x: 14, y: -11, label: 'pg-1', sub: 'replica · PVC zone B', state: 'new' },
          pg2: { kind: 'replica', x: 14, y: 11, label: 'pg-2', sub: 'replica · PVC zone C', state: 'new' },
          op: { kind: 'service', ...SIDE, label: 'postgres operator', sub: 'watches a CRD', go: 'Reconcile' },
        },
        links: {
          r1: { from: 'pg0', to: 'pg1', style: 'dashed' },
          r2: { from: 'pg0', to: 'pg2', style: 'dashed' },
          opp: { from: 'op', to: 'pg0', style: 'dashed', label: 'reconcile', via: [[14, -5.5]] },
        },
        flows: [
          { route: ['r1'], rate: 0.8, kind: 'write' },
          { route: ['r2'], rate: 0.8, kind: 'write' },
          { route: ['opp'], rate: 0.5, kind: 'ping', bounce: true },
        ],
        dbRate: 0.6,
      }),
      go: {
        code: `// Reconcile compares what the custom resource asks for with what exists
// and takes one safe step toward it. It runs on every change and on a timer.
func (r *Reconciler) Reconcile(ctx context.Context, name string) error {
	want, err := r.Spec(ctx, name) // e.g. 3 members, version 17
	if err != nil {
		return err
	}
	have, err := r.Observe(ctx, name)
	if err != nil {
		return err
	}
	switch {
	case !have.PrimaryHealthy && have.InSyncReplicas > 0:
		return r.PromoteReplica(ctx, name) // the failover runbook, as code
	case have.Members < want.Members:
		return r.AddReplica(ctx, name)
	case have.Version != want.Version:
		return r.UpgradeOneReplica(ctx, name) // replicas first, primary last
	}
	return nil // converged: doing nothing is the common case
}`,
        caption: 'The shape of every Kubernetes controller, sketched with our own types: observe, compare with the spec, take one idempotent step, repeat. Real operators in Go are usually built on the controller-runtime library, but the loop is the same idea.',
        lesson: 'b6-k8s-architecture',
      },
    },
    {
      short: 'Recap',
      chapter: 'recap',
      title: 'Recap',
      body: [
        'Set **requests** from measured usage so the scheduler can place pods honestly, set memory limits equal to requests, and choose CPU limits on purpose; make Go container-aware with `GOMAXPROCS` and `GOMEMLIMIT`. Add a **PodDisruptionBudget** for drains, a shutdown path that waits, then drains within the grace period, and **topology spread** so a zone outage costs a third, not half.',
        'Scale pods with the HPA (or KEDA for queues), right-size with VPA recommendations, and leave headroom for the minutes a new node takes. Default-deny the network, and keep durable state in a managed service unless you have an operator and the people to run it. Before the service takes real traffic, walk it through **Production Readiness Reviews**.',
      ],
      metrics: { ready: '6/6', p99: 80, errors: 0.1, nodes: 3 },
      scene: cluster(
        spread({
          p1: { tags: [{ text: 'req 500m · 256Mi', icon: 'gauge' }] },
          p3: { tags: [{ text: 'PDB maxUnavailable 1', tone: 'green', icon: 'shield' }] },
          p5: { tags: [{ text: 'maxSkew 1', tone: 'green', icon: 'split' }] },
        }),
        { db: { tags: [{ text: 'allow: orders-api', tone: 'green', icon: 'shield' }] } },
      ),
    },
  ],
  lessons: ['b6-cloud-kubernetes', 'b6-k8s-architecture', 'b6-k8s-config-probes', 'l7-k8s-deploying', 'l7-k8s-probes-shutdown', 'l7-container-runtime-tuning'],
  goTakeaway:
    'A Go service on Kubernetes should know it lives in a box and that the box can be taken away. Check `runtime.GOMAXPROCS(0)` at start-up (Go 1.25+ follows the CPU limit; older versions need it set), set a soft memory limit with `GOMEMLIMIT` or `debug.SetMemoryLimit` a little under the container limit, and log both. Handle `SIGTERM` with `signal.NotifyContext`: flip readiness, wait for endpoint removal to propagate, then `http.Server.Shutdown` with a deadline shorter than the grace period. Keep liveness probes cheap and free of dependencies (a database outage should not restart every pod), and expose the metrics the autoscaler and your alerts need. Controllers and operators are themselves usually Go programs built around one idempotent reconcile loop.',
  modelNote: 'A conceptual model: one node per zone, pod counts, latencies, error rates and node start-up times are illustrative. Rescheduled pods keep their label here so you can follow them; real replacement pods get new names. Field names (maxUnavailable, maxSkew, whenUnsatisfiable, terminationGracePeriodSeconds) are real Kubernetes fields, but check your cluster version and add-ons (VPA, Karpenter, KEDA and NetworkPolicy support all depend on what is installed). Packet rates are slowed down so you can follow them.',
  thinking: {
    model: 'Kubernetes is a set of control loops that keep moving the cluster toward what you declared. It can only protect what you told it about: requests tell the scheduler what a pod needs, a disruption budget says how many may be down, spread rules say which failures to plan for. Anything you leave out, it is free to optimise away.',
    questions: [
      'What does each pod really need at peak (CPU, memory), and do its requests say so?',
      'What happens to this pod when its node is drained, and when its node or zone dies with no warning?',
      'How many replicas can be down at once while we still meet the SLO?',
      'Which signal should drive scaling, and how long does each link of the chain (pods, nodes, image pull, readiness) take?',
      'Who can connect to this pod, and whom can it connect to?',
      'Does this state belong in the cluster, or in a managed service?',
    ],
    approach: [
      'Load-test one pod, then set requests from measured usage, memory limit equal to the request, and decide on CPU limits deliberately.',
      'Make the process container-aware: check GOMAXPROCS, set GOMEMLIMIT, and give it a SIGTERM path that waits, then drains.',
      'Add a PDB and zone and node spread, then prove them with a real drain and a zone-loss game day.',
      'Pick one autoscaler per signal and size headroom for the time a new node takes to arrive.',
      'Default-deny network traffic and allow only the arrows on the design diagram; keep durable state managed unless you can operate it.',
    ],
    rulesOfThumb: [
      'For latency-sensitive services, set memory requests equal to limits: memory cannot be throttled, only killed.',
      'Requests are what you pay for. Right-size them from measured usage (VPA recommendations help) and revisit after big changes.',
      'maxUnavailable: 1 suits most stateless services; never ship a budget that allows zero disruptions.',
      'Plan for losing a zone: the remaining zones (or a node autoscaler fast enough) must absorb its pods.',
      'CPU limits on latency-critical Go services often cause more throttling than they prevent; many teams set only CPU requests. Multi-tenant clusters that need strict isolation are the exception.',
    ],
    misconceptions: [
      { myth: 'Limits are what my pod gets.', reality: 'The scheduler places pods by requests; a limit is only a ceiling. A pod with tiny requests can be packed onto a busy node and starve.' },
      { myth: 'A PodDisruptionBudget keeps my pods up.', reality: 'It only limits voluntary evictions through the eviction API, such as drains and autoscaler scale-down. A node crash or zone outage ignores it; spread and headroom cover those.' },
      { myth: 'StatefulSets make databases safe on Kubernetes.', reality: 'They give stable names and disks. Replication, failover, backups and upgrades still need an operator or a person.' },
    ],
    models: ['what-if-it-fails', 'blast-radius', 'where-is-the-state'],
  },
}
