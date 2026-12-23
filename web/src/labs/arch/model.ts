/**
 * Architecture model helpers shared by the designer, ArchViz, the validator and
 * the export code. Pure functions only (no React, no DOM) so they can be tested
 * with `node`.
 *
 * Conventions (also explained in the lab guide):
 *  - A node's (x, y) is its CENTER in logical canvas units (canvas ≈ 1000×600).
 *  - An edge points the way a request (sync) or a message (async) travels:
 *    caller → callee, producer → broker → consumer. A consumer that pulls may
 *    also be drawn consumer → broker with `role: 'consume'` (older designs: an
 *    edge label that says "consume"/"poll"/"subscribe" is read the same way).
 */
import type { ArchComponentKind, ArchDesign, ArchEdge, ArchFlow, ArchNode, ArchProtocol } from '../../types/viz.ts'

export type KindCategory = 'client' | 'edge' | 'compute' | 'data' | 'messaging' | 'ops' | 'external' | 'control'

export interface KindMeta {
  label: string
  short: string
  desc: string
  category: KindCategory
}

export const KIND_META: Record<ArchComponentKind, KindMeta> = {
  client: { label: 'Client', short: 'client', desc: 'Browser or mobile app where requests start.', category: 'client' },
  dns: { label: 'DNS', short: 'DNS', desc: 'Turns a hostname into IP addresses; can route by region or health.', category: 'edge' },
  cdn: { label: 'CDN', short: 'CDN', desc: 'Edge caches near users for static files and cacheable responses.', category: 'edge' },
  'load-balancer': { label: 'Load balancer', short: 'LB', desc: 'Spreads requests over healthy replicas; health checks drop dead ones.', category: 'edge' },
  'api-gateway': { label: 'API gateway', short: 'gateway', desc: 'One entry point for many services: routing, auth, rate limits.', category: 'edge' },
  'reverse-proxy': { label: 'Reverse proxy', short: 'proxy', desc: 'Terminates TLS and forwards to backends (nginx, Caddy, Envoy).', category: 'edge' },
  'go-service': { label: 'Go service', short: 'Go svc', desc: 'Your Go HTTP or gRPC application server.', category: 'compute' },
  microservice: { label: 'Microservice', short: 'service', desc: 'A separately deployed service that owns one capability and its data.', category: 'compute' },
  worker: { label: 'Worker', short: 'worker', desc: 'Background process that takes jobs from a queue or log.', category: 'compute' },
  postgres: { label: 'PostgreSQL', short: 'Postgres', desc: 'Relational database; usually the source of truth (transactions).', category: 'data' },
  redis: { label: 'Redis', short: 'Redis', desc: 'In-memory key-value store: cache, sessions, counters, rate limits.', category: 'data' },
  search: { label: 'Search', short: 'search', desc: 'Full-text index (e.g. OpenSearch) fed from the source of truth.', category: 'data' },
  'object-storage': { label: 'Object storage', short: 'S3', desc: 'S3-style blob store for images, uploads, backups.', category: 'data' },
  kafka: { label: 'Kafka', short: 'Kafka', desc: 'Durable partitioned log; each consumer group reads at its own pace.', category: 'messaging' },
  rabbitmq: { label: 'RabbitMQ', short: 'RabbitMQ', desc: 'Message broker: queues, routing keys, acknowledgements.', category: 'messaging' },
  monitoring: { label: 'Monitoring', short: 'monitoring', desc: 'Metrics, logs and traces (Prometheus, OpenTelemetry collector).', category: 'ops' },
  'external-api': { label: 'External API', short: 'external', desc: 'Third-party service (payments, email). Its uptime is not yours.', category: 'external' },
  etcd: { label: 'etcd', short: 'etcd', desc: 'Strongly consistent key-value store replicated with Raft: Kubernetes state, leases, locks, leader election.', category: 'data' },
  'kube-apiserver': { label: 'Kubernetes API server', short: 'API server', desc: 'Front door of a Kubernetes control plane: authenticates, authorizes and validates requests, and is the only component that reads and writes etcd.', category: 'control' },
  'secret-manager': { label: 'Secret manager', short: 'secrets', desc: 'Stores secrets and keys (Vault, a cloud secrets manager or KMS): access control, audit log, rotation, encryption keys that never leave it.', category: 'control' },
}

export const KINDS = Object.keys(KIND_META) as ArchComponentKind[]

/** Token used to tint each category (never the only signal: icon + kind text are always shown). */
export const CATEGORY_COLOR: Record<KindCategory, string> = {
  client: 'var(--e-var)',
  edge: 'var(--accent)',
  compute: 'var(--e-gor)',
  data: 'var(--e-db)',
  messaging: 'var(--e-chan)',
  ops: 'var(--e-heap)',
  external: 'var(--e-iface)',
  control: 'var(--e-func)',
}

export const PROTOCOLS: ArchProtocol[] = ['https', 'http', 'grpc', 'websocket', 'tcp', 'udp', 'sql', 'redis', 'amqp', 'kafka', 's3', 'otlp']
export const PROTOCOL_LABEL: Record<ArchProtocol, string> = {
  http: 'HTTP', https: 'HTTPS', grpc: 'gRPC', websocket: 'WebSocket', tcp: 'TCP', udp: 'UDP', sql: 'SQL', redis: 'Redis', amqp: 'AMQP', kafka: 'Kafka', s3: 'S3 API', otlp: 'OTLP',
}
export const PROTOCOL_DESC: Record<ArchProtocol, string> = {
  http: 'Plain HTTP (no TLS); fine inside a private network.',
  https: 'HTTP over TLS; what clients on the internet should use.',
  grpc: 'gRPC over HTTP/2 with protobuf; common between services.',
  websocket: 'Long-lived two-way connection (chat, live updates).',
  udp: 'Connectionless datagrams (DNS queries on port 53, QUIC/HTTP/3, metrics like StatsD).',
  tcp: 'Raw TCP connection (generic).',
  sql: 'PostgreSQL wire protocol (queries over a pooled connection).',
  redis: 'Redis protocol (RESP).',
  amqp: 'AMQP 0-9-1, RabbitMQ\'s protocol.',
  kafka: 'Kafka\'s binary protocol (produce / fetch).',
  s3: 'S3-compatible object API (over HTTPS).',
  otlp: 'OpenTelemetry protocol for metrics, logs and traces.',
}

export const STATEFUL: ArchComponentKind[] = ['postgres', 'redis', 'search', 'object-storage', 'kafka', 'rabbitmq', 'etcd']
export const BROKERS: ArchComponentKind[] = ['kafka', 'rabbitmq']
export const DATASTORES: ArchComponentKind[] = ['postgres', 'redis', 'search', 'object-storage', 'etcd']
export const ENTRY: ArchComponentKind[] = ['load-balancer', 'api-gateway', 'reverse-proxy']
export const SERVICES: ArchComponentKind[] = ['go-service', 'microservice']

/** Logical node box size (centered on x, y). */
export const NODE_W = 136
export const NODE_H = 58
export const GRID = 20

// ---------------------------------------------------------------------------
// Small utilities
// ---------------------------------------------------------------------------
export function uid(prefix: string, taken: Iterable<string>): string {
  const set = new Set(taken)
  let i = 1
  while (set.has(`${prefix}${i}`)) i++
  return `${prefix}${i}`
}

export const nodeById = (d: ArchDesign) => new Map(d.nodes.map((n) => [n.id, n]))
export const replicasOf = (n: ArchNode) => Math.max(1, Math.floor(n.replicas ?? 1))

/** Edge carries real traffic (not telemetry). Telemetry edges never break a request. */
export function isTelemetry(e: ArchEdge, nodes: Map<string, ArchNode>) {
  return e.protocol === 'otlp' || nodes.get(e.to)?.kind === 'monitoring'
}

/**
 * A consumer → broker edge: the consumer pulls messages (Kafka fetch, queue poll).
 * Declared with `role: 'consume'`; for older designs a consume/poll/subscribe
 * label on an edge into a broker means the same.
 */
export function isPullEdge(e: ArchEdge, nodes: Map<string, ArchNode>) {
  const to = nodes.get(e.to)
  return !!to && BROKERS.includes(to.kind) && (e.role === 'consume' || /consum|poll|subscrib|pull|fetch/i.test(e.label ?? ''))
}

/** Sensible default protocol + async flag for a new edge between two kinds. */
export function defaultProtocol(from: ArchComponentKind, to: ArchComponentKind): { protocol: ArchProtocol; async: boolean } {
  switch (to) {
    case 'postgres': return { protocol: 'sql', async: false }
    case 'redis': return { protocol: 'redis', async: false }
    case 'kafka': return { protocol: 'kafka', async: true }
    case 'rabbitmq': return { protocol: 'amqp', async: true }
    case 'object-storage': return { protocol: 's3', async: false }
    case 'monitoring': return { protocol: 'otlp', async: true }
    case 'dns': return { protocol: 'udp', async: false }
    case 'etcd': return { protocol: 'grpc', async: false }
    case 'kube-apiserver': return { protocol: 'https', async: false }
    case 'secret-manager': return { protocol: 'https', async: false }
  }
  if (from === 'kafka') return { protocol: 'kafka', async: true }
  if (from === 'rabbitmq') return { protocol: 'amqp', async: true }
  if (from === 'client' || from === 'cdn' || to === 'external-api' || to === 'search' || to === 'cdn') return { protocol: 'https', async: false }
  if (to === 'microservice') return { protocol: 'grpc', async: false }
  return { protocol: 'http', async: false }
}

export function edgeText(e: ArchEdge, nodes?: Map<string, ArchNode>) {
  const pull = nodes ? isPullEdge(e, nodes) : e.role === 'consume'
  return `${PROTOCOL_LABEL[e.protocol]}${e.async ? ' · async' : ''}${pull ? ' · pull' : ''}`
}

export function describeEdge(d: ArchDesign, e: ArchEdge) {
  const m = nodeById(d)
  const a = m.get(e.from)?.label ?? e.from
  const b = m.get(e.to)?.label ?? e.to
  const pull = isPullEdge(e, m) ? `, ${a} consumes (pulls) messages from ${b}` : ''
  return `${a} → ${b}, ${PROTOCOL_LABEL[e.protocol]}, ${e.async ? 'asynchronous' : 'synchronous'}${pull}${e.label ? `, “${e.label}”` : ''}`
}

// ---------------------------------------------------------------------------
// Graph queries
// ---------------------------------------------------------------------------
function bfs(start: string[], next: (id: string) => string[]): Set<string> {
  const seen = new Set<string>()
  const q = [...start]
  while (q.length) {
    const id = q.shift()!
    for (const n of next(id)) if (!seen.has(n)) { seen.add(n); q.push(n) }
  }
  return seen
}

export interface Dependencies {
  /** Direct callers / producers (edges into the node). */
  upstream: string[]
  /** Direct callees / consumers (edges out of the node). */
  downstream: string[]
  /** Everything this node needs, transitively (excludes telemetry). */
  dependsOn: string[]
  /** Everything that needs this node, transitively (excludes telemetry). */
  neededBy: string[]
}

export function dependencies(d: ArchDesign, id: string): Dependencies {
  const nodes = nodeById(d)
  const real = d.edges.filter((e) => !isTelemetry(e, nodes))
  const upstream = [...new Set(d.edges.filter((e) => e.to === id).map((e) => e.from))]
  const downstream = [...new Set(d.edges.filter((e) => e.from === id).map((e) => e.to))]
  const out = (x: string) => real.filter((e) => e.from === x).map((e) => e.to)
  const inn = (x: string) => real.filter((e) => e.to === x).map((e) => e.from)
  const dependsOn = [...bfs([id], out)].filter((x) => x !== id)
  const neededBy = [...bfs([id], inn)].filter((x) => x !== id)
  return { upstream, downstream, dependsOn, neededBy }
}

export type Health = 'down' | 'impacted' | 'degraded'

/**
 * What breaks if the given components fail completely (all replicas).
 *  - down:     the failed components themselves
 *  - impacted: components that synchronously depend on a failed one (directly
 *              or through a chain of sync calls) — their requests that need it fail
 *  - degraded: components connected to a failed one only asynchronously
 *              (publishing backs up / consumers starve) or via telemetry
 */
export function blastRadius(d: ArchDesign, failed: Iterable<string>): Map<string, Health> {
  const nodes = nodeById(d)
  const res = new Map<string, Health>()
  const f = [...failed].filter((x) => nodes.has(x))
  for (const id of f) res.set(id, 'down')
  const syncIn = (x: string) =>
    d.edges.filter((e) => e.to === x && !e.async && !isTelemetry(e, nodes) && !isPullEdge(e, nodes)).map((e) => e.from)
  for (const id of bfs(f, syncIn)) if (!res.has(id)) res.set(id, 'impacted')
  for (const e of d.edges) {
    const fromBad = res.get(e.from) === 'down'
    const toBad = res.get(e.to) === 'down'
    if (toBad && !res.has(e.from) && (e.async || isTelemetry(e, nodes) || isPullEdge(e, nodes))) res.set(e.from, 'degraded')
    if (fromBad && !res.has(e.to) && (e.async || BROKERS.includes(nodes.get(e.from)!.kind))) res.set(e.to, 'degraded')
  }
  return res
}

export interface FlowImpact {
  status: 'ok' | 'broken' | 'degraded'
  /** 0-based hop index where the flow first touches a failed component. */
  hop?: number
  reason?: string
}

export function flowImpact(d: ArchDesign, flow: ArchFlow, failed: Set<string>): FlowImpact {
  const nodes = nodeById(d)
  const edges = new Map(d.edges.map((e) => [e.id, e]))
  for (let i = 0; i < flow.steps.length; i++) {
    const e = edges.get(flow.steps[i].edge)
    if (!e) continue
    const bad = [e.from, e.to].find((x) => failed.has(x))
    if (!bad) continue
    const label = nodes.get(bad)?.label ?? bad
    if (e.async || isTelemetry(e, nodes)) {
      return { status: 'degraded', hop: i, reason: `${label} is down: async hop ${i + 1} cannot be delivered now (messages queue up or are lost, depending on the producer).` }
    }
    return { status: 'broken', hop: i, reason: `${label} is down: hop ${i + 1} (${PROTOCOL_LABEL[e.protocol]}) fails, so the caller gets an error or a timeout.` }
  }
  return { status: 'ok' }
}

/**
 * Suggest a request flow starting at a client: depth-first walk of the sync call
 * tree (request hop down, response hop back up). Async hops are included as
 * one-way messages and not followed further (the caller does not wait).
 * Telemetry edges are skipped.
 */
export function suggestFlow(d: ArchDesign, startId?: string): ArchFlow | null {
  const nodes = nodeById(d)
  const start = startId ? nodes.get(startId) : d.nodes.find((n) => n.kind === 'client')
  if (!start) return null
  const steps: ArchFlow['steps'] = []
  const visited = new Set<string>([start.id])
  const walk = (id: string, depth: number) => {
    if (depth > 12 || steps.length > 60) return
    const outs = d.edges.filter((e) => e.from === id && !isTelemetry(e, nodes) && !isPullEdge(e, nodes))
    // DNS first (lookup before connecting), then sync calls, then async publishes.
    outs.sort((a, b) => rank(a) - rank(b))
    for (const e of outs) {
      if (visited.has(e.to)) continue
      const from = nodes.get(e.from)!
      const to = nodes.get(e.to)
      if (!to) continue
      visited.add(e.to)
      if (e.async) {
        steps.push({ edge: e.id, note: `${from.label} hands a message to ${to.label} over ${PROTOCOL_LABEL[e.protocol]} and does not wait for it to be processed.` })
        continue
      }
      steps.push({ edge: e.id, note: `${from.label} calls ${to.label} over ${PROTOCOL_LABEL[e.protocol]} and waits for the reply.` })
      if (to.kind !== 'dns') walk(e.to, depth + 1)
      steps.push({ edge: e.id, reverse: true, note: `${to.label} responds to ${from.label}.` })
    }
    function rank(e: ArchEdge) {
      const k = nodes.get(e.to)?.kind
      return k === 'dns' ? 0 : e.async ? 2 : 1
    }
  }
  walk(start.id, 0)
  if (!steps.length) return null
  return { id: 'suggested', name: `Request from ${start.label}`, steps }
}

/** Where the "request" is after a hop: the edge target for requests, the source for responses. */
export function hopEnds(e: ArchEdge, reverse?: boolean) {
  return reverse ? { from: e.to, to: e.from } : { from: e.from, to: e.to }
}

// ---------------------------------------------------------------------------
// Geometry
// ---------------------------------------------------------------------------
export interface Pt { x: number; y: number }

/** Point where the ray from the box center toward `toward` leaves the (inflated) box. */
export function boxExit(c: Pt, toward: Pt, pad = 4): Pt {
  const dx = toward.x - c.x
  const dy = toward.y - c.y
  if (!dx && !dy) return c
  const hw = NODE_W / 2 + pad
  const hh = NODE_H / 2 + pad
  const t = Math.min(dx ? hw / Math.abs(dx) : Infinity, dy ? hh / Math.abs(dy) : Infinity)
  return { x: c.x + dx * t, y: c.y + dy * t }
}

export interface EdgeGeom { a: Pt; b: Pt; mid: Pt; angle: number }

/** Edge endpoints on box borders; antiparallel edges (A→B and B→A) are offset so both stay visible. */
export function edgeGeom(d: ArchDesign, e: ArchEdge, nodes = nodeById(d)): EdgeGeom | null {
  const A = nodes.get(e.from)
  const B = nodes.get(e.to)
  if (!A || !B || A === B) return null
  const twin = d.edges.some((o) => o.from === e.to && o.to === e.from)
  let ax = A.x, ay = A.y, bx = B.x, by = B.y
  if (twin) {
    const len = Math.hypot(bx - ax, by - ay) || 1
    const ox = (-(by - ay) / len) * 9
    const oy = ((bx - ax) / len) * 9
    ax += ox; ay += oy; bx += ox; by += oy
  }
  const a = boxExit({ x: ax, y: ay }, { x: bx, y: by })
  const b = boxExit({ x: bx, y: by }, { x: ax, y: ay }, 7)
  return { a, b, mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, angle: Math.atan2(b.y - a.y, b.x - a.x) }
}

export function bounds(d: ArchDesign, pad = 40) {
  if (!d.nodes.length) return { x: 0, y: 0, w: 1000, h: 600 }
  const xs = d.nodes.map((n) => n.x)
  const ys = d.nodes.map((n) => n.y)
  const x0 = Math.min(...xs) - NODE_W / 2 - pad
  const y0 = Math.min(...ys) - NODE_H / 2 - pad
  const x1 = Math.max(...xs) + NODE_W / 2 + pad
  const y1 = Math.max(...ys) + NODE_H / 2 + pad + 14
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
}

export const snap = (v: number, on: boolean) => (on ? Math.round(v / GRID) * GRID : Math.round(v))

/** A free spot near `p` (avoid stacking new nodes on top of each other). */
export function freeSpot(d: ArchDesign, p: Pt, snapOn: boolean): Pt {
  const taken = (q: Pt) => d.nodes.some((n) => Math.abs(n.x - q.x) < NODE_W * 0.8 && Math.abs(n.y - q.y) < NODE_H * 0.9)
  const base = { x: snap(p.x, snapOn), y: snap(p.y, snapOn) }
  for (let r = 0; r < 12; r++) {
    for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]]) {
      const q = { x: snap(base.x + dx * r * 80, snapOn), y: snap(base.y + dy * r * 40, snapOn) }
      if (!taken(q)) return q
    }
  }
  return base
}

// ---------------------------------------------------------------------------
// JSON import (defensive: user files)
// ---------------------------------------------------------------------------
export function parseDesign(text: string): { design?: ArchDesign; error?: string } {
  let raw: unknown
  try { raw = JSON.parse(text) } catch (e) { return { error: 'Not valid JSON: ' + (e as Error).message } }
  const o = raw as Partial<ArchDesign> & { design?: ArchDesign }
  const src = o && !Array.isArray(o.nodes) && o.design ? o.design : o
  if (!src || !Array.isArray(src.nodes) || !Array.isArray(src.edges)) return { error: 'Expected an object with "nodes" and "edges" arrays.' }
  const nodes: ArchNode[] = []
  for (const n of src.nodes) {
    if (!n || typeof n.id !== 'string' || !(n.kind in KIND_META)) return { error: `Invalid node: ${JSON.stringify(n).slice(0, 80)}` }
    nodes.push({
      id: n.id, kind: n.kind, label: typeof n.label === 'string' ? n.label : KIND_META[n.kind].label,
      x: Number(n.x) || 0, y: Number(n.y) || 0,
      ...(n.replicas != null ? { replicas: Math.max(1, Math.floor(Number(n.replicas) || 1)) } : {}),
      ...(n.config && typeof n.config === 'object' ? { config: n.config } : {}),
    })
  }
  const edges: ArchEdge[] = []
  for (const e of src.edges) {
    if (!e || typeof e.id !== 'string' || typeof e.from !== 'string' || typeof e.to !== 'string' || !PROTOCOLS.includes(e.protocol))
      return { error: `Invalid edge: ${JSON.stringify(e).slice(0, 80)}` }
    edges.push({ id: e.id, from: e.from, to: e.to, protocol: e.protocol, ...(e.async ? { async: true } : {}), ...(e.label ? { label: String(e.label) } : {}), ...(e.role === 'consume' ? { role: 'consume' as const } : {}) })
  }
  const flows: ArchFlow[] = Array.isArray(src.flows)
    ? src.flows
        .filter((f) => f && typeof f.id === 'string' && Array.isArray(f.steps))
        .map((f) => ({ id: f.id, name: String(f.name ?? f.id), steps: f.steps.filter((s) => s && typeof s.edge === 'string').map((s) => ({ edge: s.edge, ...(s.reverse ? { reverse: true } : {}), ...(s.note ? { note: String(s.note) } : {}) })) }))
    : []
  return { design: { nodes, edges, flows } }
}
