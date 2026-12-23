/**
 * Heuristic architecture checks. Pure and deterministic: same design → same findings.
 *
 * These are rules of thumb that point at common problems; they cannot prove a
 * design works (they know nothing about load, data size, team or budget).
 * Every finding explains WHY it matters and one way to FIX it.
 */
import type { ArchComponentKind, ArchDesign, ArchEdge } from '../../types/viz.ts'
import { BROKERS, DATASTORES, ENTRY, KIND_META, PROTOCOL_LABEL, SERVICES, STATEFUL, isPullEdge, isTelemetry, nodeById, replicasOf } from './model.ts'

export type Severity = 'error' | 'warning' | 'info'
export interface Finding {
  severity: Severity
  rule: RuleId
  message: string
  nodeIds: string[]
  edgeIds: string[]
  why: string
  fix: string
}

export type RuleId =
  | 'dangling-edge'
  | 'client-to-datastore'
  | 'protocol-mismatch'
  | 'sync-cycle'
  | 'deep-sync-chain'
  | 'spof-on-path'
  | 'single-entry-point'
  | 'single-stateful-store'
  | 'missing-load-balancer'
  | 'replicas-local-state'
  | 'broker-no-consumer'
  | 'broker-no-producer'
  | 'worker-no-queue'
  | 'cache-no-source'
  | 'storage-without-cdn'
  | 'no-monitoring'
  | 'plaintext-public'
  | 'datastore-initiates'
  | 'external-on-request-path'
  | 'disconnected'
  | 'flow-gap'
  | 'etcd-quorum'
  | 'etcd-bypass'
  | 'secret-plaintext'
  | 'consume-role'

export const RULES: Record<RuleId, string> = {
  'dangling-edge': 'Edges must connect two existing, different components',
  'client-to-datastore': 'Clients should not talk to databases, caches or brokers directly',
  'protocol-mismatch': 'Protocol fits the components it connects',
  'sync-cycle': 'No cycles of synchronous calls',
  'deep-sync-chain': 'Synchronous call chains stay short (≤ 4 hops)',
  'spof-on-path': 'Services on the request path have more than one replica',
  'single-entry-point': 'Load balancer / gateway / proxy is not a single instance',
  'single-stateful-store': 'Databases and brokers have a replica',
  'missing-load-balancer': 'Replicated services sit behind something that spreads traffic',
  'replicas-local-state': 'Replicated services keep state in a shared store',
  'broker-no-consumer': 'Every broker has a consumer',
  'broker-no-producer': 'Every broker has a producer',
  'worker-no-queue': 'Workers get work from a queue (or are marked as scheduled)',
  'cache-no-source': 'A cache has a source of truth behind it',
  'storage-without-cdn': 'Public objects are served through a CDN',
  'no-monitoring': 'Something is monitored',
  'plaintext-public': 'Traffic from clients is encrypted',
  'datastore-initiates': 'Datastores answer calls; they do not make them',
  'external-on-request-path': 'Synchronous third-party calls have a timeout',
  disconnected: 'Every component is connected',
  'flow-gap': 'Flows follow existing, connected edges',
  'etcd-quorum': 'etcd runs an odd number of members, at least 3',
  'etcd-bypass': 'Only the Kubernetes API server talks to the cluster\'s etcd',
  'secret-plaintext': 'Secrets are fetched over TLS',
  'consume-role': 'A consume edge points at a broker',
}

/** Max synchronous hops (edges) in one call chain before we warn. */
export const MAX_SYNC_DEPTH = 4

const SEV_ORDER: Record<Severity, number> = { error: 0, warning: 1, info: 2 }

export function validate(d: ArchDesign): Finding[] {
  const out: Finding[] = []
  const nodes = nodeById(d)
  const L = (id: string) => nodes.get(id)?.label ?? id
  const kindOf = (id: string): ArchComponentKind | undefined => nodes.get(id)?.kind
  const is = (id: string, ...k: ArchComponentKind[]) => { const x = kindOf(id); return !!x && k.includes(x) }
  const add = (f: Finding) => out.push(f)

  // --- structural -------------------------------------------------------------
  const edges: ArchEdge[] = []
  for (const e of d.edges) {
    if (!nodes.has(e.from) || !nodes.has(e.to) || e.from === e.to) {
      add({
        severity: 'error', rule: 'dangling-edge', nodeIds: [e.from, e.to].filter((x) => nodes.has(x)), edgeIds: [e.id],
        message: e.from === e.to ? `Edge ${e.id} connects ${L(e.from)} to itself.` : `Edge ${e.id} points at a component that does not exist.`,
        why: 'An edge must describe a call or message between two components; this one cannot be drawn or reasoned about.',
        fix: 'Delete the edge, or reconnect it between two existing components.',
      })
    } else edges.push(e)
  }
  const real = edges.filter((e) => !isTelemetry(e, nodes))
  const sync = real.filter((e) => !e.async && !isPullEdge(e, nodes))

  // --- client talks to a datastore/broker directly ----------------------------
  for (const e of edges) {
    if (is(e.from, 'client') && is(e.to, 'postgres', 'redis', 'kafka', 'rabbitmq', 'search', 'etcd')) {
      add({
        severity: 'error', rule: 'client-to-datastore', nodeIds: [e.from, e.to], edgeIds: [e.id],
        message: `${L(e.from)} connects straight to ${L(e.to)}${L(e.to) === KIND_META[kindOf(e.to)!].label ? '' : ` (${KIND_META[kindOf(e.to)!].label})`}.`,
        why: 'The database would be reachable from the internet, every client would need credentials, and you could not change the schema, add caching or enforce authorization without shipping new clients.',
        fix: `Put a service (e.g. a Go service) between them: client → service over HTTPS, service → ${KIND_META[kindOf(e.to)!].label}.`,
      })
    }
  }

  // --- protocol mismatches ----------------------------------------------------
  for (const e of edges) {
    const from = kindOf(e.from)!
    const to = kindOf(e.to)!
    const p = e.protocol
    let problem: string | null = null
    let sev: Severity = 'warning'
    if (p === 'sql' && to !== 'postgres') { problem = `SQL is sent to ${KIND_META[to].label}, which is not a SQL database.`; sev = 'error' }
    else if (p === 'redis' && to !== 'redis') { problem = `The Redis protocol is used to talk to ${KIND_META[to].label}.`; sev = 'error' }
    else if (p === 'kafka' && from !== 'kafka' && to !== 'kafka') { problem = 'The Kafka protocol is used but neither end is Kafka.'; sev = 'error' }
    else if (p === 'amqp' && from !== 'rabbitmq' && to !== 'rabbitmq') { problem = 'AMQP is used but neither end is RabbitMQ.'; sev = 'error' }
    else if (p === 's3' && to !== 'object-storage' && from !== 'object-storage') { problem = 'The S3 API is used but neither end is object storage.'; sev = 'error' }
    else if (p === 'otlp' && to !== 'monitoring') { problem = `OTLP (telemetry) is sent to ${KIND_META[to].label}, not to monitoring.` }
    else if (to === 'postgres' && p !== 'sql' && p !== 'tcp') problem = `PostgreSQL is reached over ${PROTOCOL_LABEL[p]}; it speaks its own wire protocol (SQL).`
    else if (to === 'redis' && p !== 'redis' && p !== 'tcp') problem = `Redis is reached over ${PROTOCOL_LABEL[p]}; it speaks RESP.`
    else if (to === 'kafka' && p !== 'kafka' && p !== 'tcp') problem = `Kafka is reached over ${PROTOCOL_LABEL[p]}; clients use the Kafka protocol.`
    else if (to === 'rabbitmq' && p !== 'amqp' && p !== 'tcp') problem = `RabbitMQ is reached over ${PROTOCOL_LABEL[p]}; clients use AMQP.`
    else if (to === 'etcd' && p !== 'grpc' && p !== 'tcp') problem = `etcd is reached over ${PROTOCOL_LABEL[p]}; etcd v3 clients use its gRPC API.`
    else if (to === 'cdn' && from === 'worker') { problem = 'A worker sends requests to the CDN. CDNs serve users; workers usually write to the origin (object storage) instead.'; sev = 'info' }
    if (problem) {
      add({
        severity: sev, rule: 'protocol-mismatch', nodeIds: [e.from, e.to], edgeIds: [e.id], message: problem,
        why: 'The protocol on an edge says which client library, port and failure modes apply. A mismatch usually means the diagram is wrong or a component is missing in between.',
        fix: 'Pick the protocol the target actually speaks (Postgres: SQL, Redis: RESP, Kafka: Kafka, RabbitMQ: AMQP, object storage: S3 API, monitoring: OTLP), or add the missing component.',
      })
    }
  }

  // --- plaintext from clients ---------------------------------------------------
  for (const e of edges) {
    if (is(e.from, 'client') && e.protocol === 'http') {
      add({
        severity: 'warning', rule: 'plaintext-public', nodeIds: [e.from, e.to], edgeIds: [e.id],
        message: `${L(e.from)} → ${L(e.to)} uses plain HTTP.`,
        why: 'Traffic from clients crosses networks you do not control; without TLS anyone on the path can read or change it (passwords, cookies).',
        fix: 'Use HTTPS from clients; terminate TLS at the CDN, load balancer or reverse proxy.',
      })
    }
  }

  // --- datastores that initiate calls ------------------------------------------
  for (const e of sync) {
    const from = kindOf(e.from)!
    if (DATASTORES.includes(from) && kindOf(e.to) !== from && !(from === 'object-storage' && is(e.to, 'cdn'))) {
      add({
        severity: 'warning', rule: 'datastore-initiates', nodeIds: [e.from, e.to], edgeIds: [e.id],
        message: `${L(e.from)} (${KIND_META[from].label}) makes a synchronous call to ${L(e.to)}.`,
        why: 'Datastores answer queries; they do not call your services. An arrow out of a database usually means the arrow is reversed, which also breaks the dependency and failure analysis.',
        fix: `Reverse the edge so ${L(e.to)} calls ${L(e.from)}. If you mean change-data-capture or event notifications, mark the edge async. Same-kind edges (replication) are fine.`,
      })
    }
  }

  // --- sync cycles ----------------------------------------------------------------
  const syncOut = new Map<string, ArchEdge[]>()
  for (const e of sync) syncOut.set(e.from, [...(syncOut.get(e.from) ?? []), e])
  {
    const color = new Map<string, 0 | 1 | 2>()
    const stack: ArchEdge[] = []
    const seenCycles = new Set<string>()
    const dfs = (id: string) => {
      color.set(id, 1)
      for (const e of syncOut.get(id) ?? []) {
        const c = color.get(e.to) ?? 0
        stack.push(e)
        if (c === 1) {
          const startIdx = stack.findIndex((s) => s.from === e.to)
          const cyc = stack.slice(startIdx)
          const key = cyc.map((x) => x.id).sort().join(',')
          if (!seenCycles.has(key)) {
            seenCycles.add(key)
            const ids = cyc.map((x) => x.from)
            add({
              severity: 'error', rule: 'sync-cycle', nodeIds: ids, edgeIds: cyc.map((x) => x.id),
              message: `Synchronous call cycle: ${[...ids, ids[0]].map(L).join(' → ')}.`,
              why: 'Each call waits for the next, so a slow or overloaded member slows all of them, retries multiply around the loop, and with bounded thread/connection pools the loop can deadlock. Deploys also become order-dependent.',
              fix: 'Break the loop: merge the services, move the shared logic into one of them, or make one direction asynchronous (publish an event instead of calling back).',
            })
          }
        } else if (c === 0) dfs(e.to)
        stack.pop()
      }
      color.set(id, 2)
    }
    for (const n of d.nodes) if (!color.get(n.id)) dfs(n.id)
  }

  // --- deep sync chains (longest simple path, small graphs only) ---------------
  {
    let best: ArchEdge[] = []
    let budget = 50_000 // exhaustive search is exponential; stop early on huge graphs
    const walk = (id: string, path: ArchEdge[], onPath: Set<string>) => {
      if (path.length > best.length) best = [...path]
      if (path.length > 12 || --budget < 0) return
      for (const e of syncOut.get(id) ?? []) {
        if (onPath.has(e.to) || is(e.to, 'dns')) continue
        onPath.add(e.to); path.push(e)
        walk(e.to, path, onPath)
        path.pop(); onPath.delete(e.to)
      }
    }
    for (const n of d.nodes) walk(n.id, [], new Set([n.id]))
    if (best.length > MAX_SYNC_DEPTH) {
      const ids = [best[0].from, ...best.map((e) => e.to)]
      add({
        severity: 'warning', rule: 'deep-sync-chain', nodeIds: ids, edgeIds: best.map((e) => e.id),
        message: `A synchronous chain of ${best.length} hops: ${ids.map(L).join(' → ')}.`,
        why: 'Every hop adds network latency and its own tail latency, and availability multiplies: five dependencies at 99.9% each give about 99.5% for the whole chain. One slow hop holds resources in every caller above it (cascading failure).',
        fix: 'Shorten the chain: let the edge talk to fewer services, cache or denormalize data the caller needs, or move work that need not finish before the response onto a queue.',
      })
    }
  }

  // --- SPOFs on the client → stateful store path -------------------------------
  const clients = d.nodes.filter((n) => n.kind === 'client').map((n) => n.id)
  const fwd = new Set<string>()
  {
    const q = [...clients]
    while (q.length) {
      const id = q.shift()!
      for (const e of real) if (e.from === id && !fwd.has(e.to)) { fwd.add(e.to); q.push(e.to) }
    }
  }
  const fwdSync = new Set<string>()
  {
    const q = [...clients]
    while (q.length) {
      const id = q.shift()!
      for (const e of sync) if (e.from === id && !fwdSync.has(e.to)) { fwdSync.add(e.to); q.push(e.to) }
    }
  }
  const reachesStore = new Set<string>()
  {
    const q = d.nodes.filter((n) => STATEFUL.includes(n.kind)).map((n) => n.id)
    q.forEach((x) => reachesStore.add(x))
    while (q.length) {
      const id = q.shift()!
      for (const e of real) if (e.to === id && !reachesStore.has(e.from)) { reachesStore.add(e.from); q.push(e.from) }
    }
  }
  for (const n of d.nodes) {
    if (SERVICES.includes(n.kind) && replicasOf(n) <= 1 && fwd.has(n.id) && reachesStore.has(n.id)) {
      add({
        severity: 'warning', rule: 'spof-on-path', nodeIds: [n.id], edgeIds: [],
        message: `${n.label} runs as a single instance on the path from clients to stored data.`,
        why: 'If that one process crashes, is redeployed or its machine dies, every request that needs it fails until it is back: a single point of failure.',
        fix: 'Run at least 2 replicas (set replicas ≥ 2) behind a load balancer, and keep the service stateless so any replica can serve any request.',
      })
    }
  }
  for (const n of d.nodes) {
    if (ENTRY.includes(n.kind) && replicasOf(n) <= 1 && (fwd.has(n.id) || d.edges.some((e) => e.to === n.id))) {
      add({
        severity: 'warning', rule: 'single-entry-point', nodeIds: [n.id], edgeIds: [],
        message: `${n.label} (${KIND_META[n.kind].label}) is a single instance in front of everything behind it.`,
        why: 'All traffic passes through it, so when it fails the whole system is unreachable even if every backend is healthy.',
        fix: 'Use a managed load balancer (redundant by design) or run two instances (active/passive with a floating IP, or several behind DNS). If it is managed, set replicas ≥ 2 to record that.',
      })
    }
  }
  for (const n of d.nodes) {
    if (replicasOf(n) > 1) continue
    if (n.kind === 'postgres' || n.kind === 'kafka' || n.kind === 'rabbitmq' || n.kind === 'search') {
      const hasReplicaNode = d.edges.some((e) => (e.from === n.id && kindOf(e.to) === n.kind) || (e.to === n.id && kindOf(e.from) === n.kind))
      if (hasReplicaNode) continue
      const what = n.kind === 'postgres' ? 'database' : n.kind === 'search' ? 'search cluster' : 'broker'
      add({
        severity: 'warning', rule: 'single-stateful-store', nodeIds: [n.id], edgeIds: [],
        message: `${n.label} is a single ${what} with no replica.`,
        why: n.kind === 'postgres'
          ? 'If the server or its disk fails, writes stop and data since the last backup can be lost. A standby replica gives fast failover; backups alone mean hours of downtime.'
          : n.kind === 'search'
            ? 'A single node loses the index on failure; search is down until it is rebuilt from the source of truth.'
            : 'If the broker is down, producers cannot publish and messages not yet replicated to disk elsewhere can be lost.',
        fix: n.kind === 'postgres'
          ? 'Add a streaming replica (replicas ≥ 2 or a second Postgres node connected to this one) with automated failover, plus tested backups.'
          : n.kind === 'kafka'
            ? 'Run ≥ 3 brokers with replication factor 3 and min.insync.replicas 2 (set replicas ≥ 3).'
            : 'Run a cluster (replicas ≥ 2) with replicated/quorum queues or replicated shards.',
      })
    }
  }

  // --- replicated service without a load balancer --------------------------------
  for (const n of d.nodes) {
    if (!SERVICES.includes(n.kind) || replicasOf(n) <= 1) continue
    const ins = sync.filter((e) => e.to === n.id)
    const fromClient = ins.filter((e) => is(e.from, 'client', 'cdn', 'dns'))
    if (fromClient.length) {
      add({
        severity: 'warning', rule: 'missing-load-balancer', nodeIds: [n.id, ...fromClient.map((e) => e.from)], edgeIds: fromClient.map((e) => e.id),
        message: `${n.label} has ${replicasOf(n)} replicas but clients call it directly.`,
        why: 'Something must decide which replica gets each request and stop sending traffic to a dead one. Without a load balancer clients would need to know every instance address.',
        fix: 'Add a load balancer (or API gateway / reverse proxy) between the clients and the replicas.',
      })
    } else if (ins.length && !ins.some((e) => is(e.from, 'load-balancer', 'api-gateway', 'reverse-proxy'))) {
      add({
        severity: 'info', rule: 'missing-load-balancer', nodeIds: [n.id], edgeIds: ins.map((e) => e.id),
        message: `${n.label} has ${replicasOf(n)} replicas and its callers reach it without a load balancer.`,
        why: 'This works when the platform spreads calls (e.g. a Kubernetes Service, a service mesh, or gRPC client-side load balancing) — the diagram does not say which.',
        fix: 'Note it in the config (e.g. lb: "k8s service"), or add a load balancer node to make it explicit.',
      })
    }
  }

  // --- replicated services and local state -------------------------------------
  for (const n of d.nodes) {
    if (!SERVICES.includes(n.kind) || replicasOf(n) <= 1) continue
    const cfg = n.config ?? {}
    const claimsState = cfg.stateful === true || /memory|local/i.test(String(cfg.sessions ?? '')) || /memory|local|disk/i.test(String(cfg.state ?? ''))
    const usesStore = edges.some((e) => e.from === n.id && is(e.to, 'postgres', 'redis', 'object-storage', 'search'))
    if (claimsState) {
      add({
        severity: 'warning', rule: 'replicas-local-state', nodeIds: [n.id], edgeIds: [],
        message: `${n.label} has ${replicasOf(n)} replicas but its config says it keeps state locally.`,
        why: 'The load balancer can send the next request to another replica, which does not have that state: users get logged out, uploads vanish. Sticky sessions hide it until a replica restarts.',
        fix: 'Move sessions/state to a shared store (Redis for sessions, Postgres for data, object storage for files) and remove the local-state config.',
      })
    } else if (!usesStore) {
      add({
        severity: 'info', rule: 'replicas-local-state', nodeIds: [n.id], edgeIds: [],
        message: `${n.label} has ${replicasOf(n)} replicas and no shared store.`,
        why: 'That is fine if it is truly stateless. If it keeps sessions, uploads or counters in memory or on local disk, replicas will disagree.',
        fix: 'Confirm it is stateless, or connect it to a shared store (Redis, Postgres, object storage).',
      })
    }
  }

  // --- brokers ---------------------------------------------------------------------
  for (const n of d.nodes) {
    if (!BROKERS.includes(n.kind)) continue
    const producers = edges.filter((e) => e.to === n.id && !isPullEdge(e, nodes))
    const consumers = [...edges.filter((e) => e.from === n.id), ...edges.filter((e) => e.to === n.id && isPullEdge(e, nodes))]
    if (producers.length && !consumers.length) {
      add({
        severity: 'warning', rule: 'broker-no-consumer', nodeIds: [n.id], edgeIds: producers.map((e) => e.id),
        message: `${n.label} receives messages but nothing consumes them.`,
        why: 'Messages pile up until retention deletes them (Kafka) or the queue fills memory/disk (RabbitMQ); the work the producer promised never happens.',
        fix: `Add a consumer (worker or service) with an edge ${n.label} → consumer (arrows follow the message), or label a consumer → broker edge "consume".`,
      })
    }
    if (!producers.length && consumers.length) {
      add({
        severity: 'warning', rule: 'broker-no-producer', nodeIds: [n.id], edgeIds: consumers.map((e) => e.id),
        message: `${n.label} has consumers but nothing publishes to it.`,
        why: 'Consumers will wait forever; the diagram is missing whoever creates the messages.',
        fix: `Add an edge from the producing service to ${n.label} (protocol ${n.kind === 'kafka' ? 'Kafka' : 'AMQP'}, async).`,
      })
    }
  }

  // --- workers without a queue ---------------------------------------------------
  for (const n of d.nodes) {
    if (n.kind !== 'worker') continue
    const scheduled = n.config && Object.keys(n.config).some((k) => /schedule|cron/i.test(k))
    const fed = edges.some((e) => (e.to === n.id && is(e.from, 'kafka', 'rabbitmq')) || (e.from === n.id && is(e.to, 'kafka', 'rabbitmq') && isPullEdge(e, nodes)))
    if (!fed && !scheduled) {
      const publishesOnly = edges.some((e) => e.from === n.id && is(e.to, 'kafka', 'rabbitmq'))
      add({
        severity: 'warning', rule: 'worker-no-queue', nodeIds: [n.id], edgeIds: [],
        message: `${n.label} has no queue or log feeding it work${publishesOnly ? ' (it only publishes)' : ''}.`,
        why: 'A worker exists to process jobs outside the request path. Without a queue there is nothing to retry failed jobs, smooth out bursts or tell you how far behind it is.',
        fix: `Connect a broker → ${n.label} edge (or a ${n.label} → broker edge labelled "consume"). If it runs on a timer, add config "schedule" (e.g. "*/5 * * * *").`,
      })
    }
  }

  // --- cache with no source of truth -------------------------------------------
  for (const n of d.nodes) {
    if (n.kind !== 'redis') continue
    const role = String(n.config?.role ?? '')
    if (/primary|store|session|queue|rate|lock|counter/i.test(role)) continue
    const callers = edges.filter((e) => e.to === n.id).map((e) => e.from)
    if (!callers.length) continue
    const truth = callers.some((c) => edges.some((e) => e.from === c && e.to !== n.id && is(e.to, 'postgres', 'search', 'object-storage', 'external-api', 'microservice', 'go-service')))
    if (!truth) {
      add({
        severity: 'warning', rule: 'cache-no-source', nodeIds: [n.id, ...callers], edgeIds: edges.filter((e) => e.to === n.id).map((e) => e.id),
        message: `${n.label} is used as a cache, but its callers have no source of truth to fall back to.`,
        why: 'A cache can evict any key or restart empty. If it is the only copy, that data is gone; if it is a cache, a miss must be answered from somewhere.',
        fix: `Connect the callers to the system of record (e.g. Postgres) and read through the cache. If Redis is deliberately the primary store, set config role: "primary" and configure persistence (AOF) and a replica.`,
      })
    }
  }

  // --- object storage straight to clients --------------------------------------
  for (const n of d.nodes) {
    if (n.kind !== 'object-storage') continue
    const direct = edges.filter((e) => (e.to === n.id && is(e.from, 'client')) || (e.from === n.id && is(e.to, 'client')))
    const viaCdn = edges.some((e) => (e.from === n.id && is(e.to, 'cdn')) || (e.to === n.id && is(e.from, 'cdn')))
    if (direct.length && !viaCdn) {
      add({
        severity: 'info', rule: 'storage-without-cdn', nodeIds: [n.id, ...direct.map((e) => (e.from === n.id ? e.to : e.from))], edgeIds: direct.map((e) => e.id),
        message: `Clients fetch from ${n.label} directly, with no CDN in front.`,
        why: 'Fine for uploads (pre-signed URLs) and low traffic. For files many users download, every request travels to one region and you pay egress per request; a CDN serves repeats from the edge.',
        fix: 'Add a CDN with the bucket as origin (client → CDN → object storage) for public reads; keep direct pre-signed uploads.',
      })
    }
  }

  // --- external dependency on the request path ----------------------------------
  for (const e of sync) {
    if (!is(e.to, 'external-api') || (!fwdSync.has(e.from) && !is(e.from, 'client'))) continue
    const n = nodes.get(e.to)!
    const cfg = { ...(nodes.get(e.from)?.config ?? {}), ...(n.config ?? {}) }
    if (Object.keys(cfg).some((k) => /timeout/i.test(k))) continue
    add({
      severity: 'info', rule: 'external-on-request-path', nodeIds: [e.from, e.to], edgeIds: [e.id],
      message: `${L(e.from)} calls ${n.label} synchronously while a user waits, and no timeout is configured.`,
      why: 'You do not control a third party\'s latency or uptime. Without a timeout a slow provider ties up your goroutines and connections until your own service stops answering.',
      fix: 'Set a timeout (config timeout: "2s") with a context deadline, add retries with backoff only for idempotent calls, a circuit breaker, or move the call to a worker behind a queue.',
    })
  }

  // --- monitoring -----------------------------------------------------------------
  const hasCompute = d.nodes.some((n) => SERVICES.includes(n.kind) || n.kind === 'worker')
  if (hasCompute) {
    const mons = d.nodes.filter((n) => n.kind === 'monitoring')
    const connected = mons.some((m) => edges.some((e) => e.from === m.id || e.to === m.id))
    if (!connected) {
      add({
        severity: 'warning', rule: 'no-monitoring', nodeIds: mons.map((m) => m.id), edgeIds: [],
        message: mons.length ? 'Monitoring exists but nothing is connected to it.' : 'No monitoring in this design.',
        why: 'Without metrics, logs and traces you learn about outages from users, and you cannot see which hop is slow or failing.',
        fix: 'Add a Monitoring component and connect services/workers to it (OTLP, async) — or have it scrape them (monitoring → service).',
      })
    }
  }

  // --- disconnected components -------------------------------------------------
  if (d.nodes.length > 1) {
    for (const n of d.nodes) {
      if (edges.some((e) => e.from === n.id || e.to === n.id)) continue
      if (n.kind === 'monitoring' && out.some((f) => f.rule === 'no-monitoring')) continue
      add({
        severity: 'warning', rule: 'disconnected', nodeIds: [n.id], edgeIds: [],
        message: `${n.label} is not connected to anything.`,
        why: 'A component with no edges cannot receive traffic or do work in this design; it is either unfinished or not needed.',
        fix: 'Connect it to what calls it and what it calls, or delete it.',
      })
    }
  }

  // --- etcd: quorum size ----------------------------------------------------------
  for (const n of d.nodes) {
    if (n.kind !== 'etcd') continue
    const m = replicasOf(n)
    if (m < 3) {
      add({
        severity: 'warning', rule: 'etcd-quorum', nodeIds: [n.id], edgeIds: [],
        message: `${n.label} runs ${m} etcd member${m === 1 ? '' : 's'}: it cannot survive losing one.`,
        why: `etcd only accepts writes while a majority (quorum) of members is up. With ${m} member${m === 1 ? '' : 's'} the quorum is ${Math.floor(m / 2) + 1}, so one failure stops all writes${m === 2 ? ', which makes 2 members less available than 1' : ''}.`,
        fix: 'Run 3 members (tolerates 1 failure) or 5 (tolerates 2), spread over failure domains; set replicas to 3 or 5.',
      })
    } else if (m % 2 === 0) {
      add({
        severity: 'info', rule: 'etcd-quorum', nodeIds: [n.id], edgeIds: [],
        message: `${n.label} runs an even number of etcd members (${m}).`,
        why: `A quorum of ${m} members is ${m / 2 + 1}, so it tolerates ${m / 2 - 1} failure${m / 2 - 1 === 1 ? '' : 's'}: the same as ${m - 1} members, with one more member to replicate every write to.`,
        fix: `Use ${m - 1} or ${m + 1} members.`,
      })
    }
  }

  // --- etcd behind a Kubernetes API server ------------------------------------------
  for (const n of d.nodes) {
    if (n.kind !== 'etcd') continue
    if (!edges.some((e) => e.to === n.id && is(e.from, 'kube-apiserver'))) continue
    const bypass = edges.filter((e) => e.to === n.id && !is(e.from, 'kube-apiserver', 'etcd') && !isTelemetry(e, nodes))
    if (bypass.length) {
      add({
        severity: 'warning', rule: 'etcd-bypass', nodeIds: [n.id, ...bypass.map((e) => e.from)], edgeIds: bypass.map((e) => e.id),
        message: `${bypass.map((e) => L(e.from)).join(', ')} talk${bypass.length === 1 ? 's' : ''} to the cluster's etcd (${n.label}) directly instead of through the API server.`,
        why: 'The API server is what authenticates, authorizes (RBAC), validates and audits every change to cluster state, and it caches and watches etcd for all controllers. Direct etcd access skips all of that, and anyone with etcd credentials can read every Secret.',
        fix: 'Point the component at the Kubernetes API server instead, and restrict etcd to the API servers (client certificates, network policy). Give applications that need their own coordination store a separate etcd cluster.',
      })
    }
  }

  // --- secrets over plaintext ------------------------------------------------------------
  for (const e of edges) {
    if (!is(e.to, 'secret-manager') && !is(e.from, 'secret-manager')) continue
    if (e.protocol !== 'http' && e.protocol !== 'tcp' && e.protocol !== 'udp') continue
    add({
      severity: 'warning', rule: 'secret-plaintext', nodeIds: [e.from, e.to], edgeIds: [e.id],
      message: `${L(e.from)} → ${L(e.to)} carries secrets over ${PROTOCOL_LABEL[e.protocol]}, without TLS.`,
      why: 'Anyone who can observe that network path, including a compromised neighbour inside a "private" network, can read the secrets and the tokens used to fetch them.',
      fix: 'Use HTTPS (or gRPC with TLS) to the secret manager, and authenticate the caller with its workload identity rather than a static token.',
    })
  }

  // --- consume role on a non-broker ---------------------------------------------------
  for (const e of edges) {
    if (e.role !== 'consume' || is(e.to, ...BROKERS)) continue
    add({
      severity: 'info', rule: 'consume-role', nodeIds: [e.from, e.to], edgeIds: [e.id],
      message: `${L(e.from)} → ${L(e.to)} is marked as a consume edge, but ${L(e.to)} is not a broker.`,
      why: 'role "consume" means the arrow points from a consumer to the Kafka or RabbitMQ broker it pulls from; on any other edge it is ignored.',
      fix: 'Remove the role, or point the edge at the broker the consumer reads from.',
    })
  }

  // --- flows ----------------------------------------------------------------------
  const edgeMap = new Map(d.edges.map((e) => [e.id, e]))
  for (const f of d.flows ?? []) {
    let at: string | null = null
    // Async hops are fire-and-forget: the sender carries on, and the message waits at
    // the receiver, so a later hop may start from either side.
    const waiting = new Set<string>()
    for (let i = 0; i < f.steps.length; i++) {
      const s = f.steps[i]
      const e = edgeMap.get(s.edge)
      if (!e) {
        add({ severity: 'warning', rule: 'flow-gap', nodeIds: [], edgeIds: [], message: `Flow “${f.name}”, hop ${i + 1}: edge ${s.edge} no longer exists.`, why: 'The flow refers to a connection that was deleted, so it cannot be animated correctly.', fix: 'Edit the flow: remove that hop or record it again.' })
        at = null
        continue
      }
      const src = s.reverse ? e.to : e.from
      const dst = s.reverse ? e.from : e.to
      if (at !== null && src !== at && !waiting.has(src)) {
        add({
          severity: 'info', rule: 'flow-gap', nodeIds: [at, src], edgeIds: [e.id],
          message: `Flow “${f.name}”, hop ${i + 1} starts at ${L(src)} but the previous hop ended at ${L(at)}.`,
          why: 'Usually a hop is missing or a response was not marked, so the animation jumps. It can be deliberate (parallel calls) — this is only a hint.',
          fix: 'Insert the missing hop, or toggle “response” on the hop so it travels the other way.',
        })
      }
      if (e.async && !s.reverse) { waiting.add(dst); at = src } else at = dst
    }
  }

  return out.sort((a, b) => SEV_ORDER[a.severity] - SEV_ORDER[b.severity])
}

export function summarize(f: Finding[]) {
  return {
    error: f.filter((x) => x.severity === 'error').length,
    warning: f.filter((x) => x.severity === 'warning').length,
    info: f.filter((x) => x.severity === 'info').length,
  }
}

