/**
 * Deterministic models for the "scaling out" scenarios: replication, sharding,
 * connection pooling, caching, and the analytic part of data growth.
 * They are teaching models with stated assumptions, not benchmarks.
 */
import { BTree, numCmp } from './btree.ts'

// ---------------------------------------------------------------------------
// seeded RNG
// ---------------------------------------------------------------------------
export function rng(seed: number) {
  let s = seed >>> 0 || 1
  return () => {
    s ^= s << 13
    s >>>= 0
    s ^= s >>> 17
    s ^= s << 5
    s >>>= 0
    return s / 4294967296
  }
}

// ---------------------------------------------------------------------------
// replication
// ---------------------------------------------------------------------------
export type SyncMode = 'async' | 'on' | 'remote_apply'
export interface WalRec {
  lsn: number
  key: string
  value: number
  t: number
}
export interface Replica {
  name: string
  /** network delay (ticks) for WAL to reach it */
  delay: number
  /** replay delay (ticks) after it is received */
  applyDelay: number
  received: number
  applied: number
  data: Record<string, number>
  partitioned: boolean
  /** promoted to primary */
  primary: boolean
  down: boolean
}
export interface Commit {
  lsn: number
  start: number
  done?: number
}
export interface RepState {
  t: number
  mode: SyncMode
  nodes: Replica[]
  wal: WalRec[]
  inflight: { lsn: number; to: string; at: number }[]
  applying: { lsn: number; node: string; at: number }[]
  commits: Commit[]
  log: { t: number; kind: 'ok' | 'warn' | 'err' | 'info'; text: string }[]
  lost: WalRec[]
}

export function newReplication(mode: SyncMode): RepState {
  const mk = (name: string, delay: number, applyDelay: number, primary = false): Replica => ({ name, delay, applyDelay, received: 0, applied: 0, data: { 'user:1:name': 0 }, partitioned: false, primary, down: false })
  return {
    t: 0,
    mode,
    nodes: [mk('primary', 0, 0, true), mk('replica1', 2, 1), mk('replica2', 4, 2)],
    wal: [],
    inflight: [],
    applying: [],
    commits: [],
    log: [{ t: 0, kind: 'info', text: `Cluster up. synchronous_commit = ${mode === 'async' ? 'local (asynchronous replication)' : mode}; synchronous standby: replica1.` }],
    lost: [],
  }
}

export const repPrimary = (s: RepState) => s.nodes.find((n) => n.primary && !n.down)

/** The synchronous standby: the first live, non-primary replica (like synchronous_standby_names = 'replica1'). */
const syncStandby = (s: RepState) => s.nodes.find((n) => !n.primary && !n.down && n.name === 'replica1') ?? null

export function repWrite(s: RepState, key: string, value: number) {
  const p = repPrimary(s)
  if (!p) {
    s.log.push({ t: s.t, kind: 'err', text: 'Write failed: no primary (promote a replica first).' })
    return
  }
  const lsn = (s.wal[s.wal.length - 1]?.lsn ?? 0) + 1
  s.wal.push({ lsn, key, value, t: s.t })
  p.received = p.applied = lsn
  p.data[key] = value
  for (const n of s.nodes) if (!n.primary && !n.down && !n.partitioned) s.inflight.push({ lsn, to: n.name, at: s.t + n.delay })
  const c: Commit = { lsn, start: s.t }
  s.commits.push(c)
  if (s.mode === 'async' || !syncStandby(s)) {
    c.done = s.t
    s.log.push({ t: s.t, kind: 'ok', text: `COMMIT ${key} = ${value} (LSN ${lsn}) returned immediately${s.mode !== 'async' ? ' — no synchronous standby available!' : ''}.` })
  } else s.log.push({ t: s.t, kind: 'info', text: `COMMIT ${key} = ${value} (LSN ${lsn}) waits for replica1 to ${s.mode === 'on' ? 'flush' : 'apply'} it…` })
}

export function repTick(s: RepState) {
  s.t++
  for (const m of s.inflight.filter((x) => x.at <= s.t).sort((a, b) => a.lsn - b.lsn)) {
    const n = s.nodes.find((x) => x.name === m.to)!
    if (n.down || n.partitioned) continue
    if (m.lsn === n.received + 1) {
      n.received = m.lsn
      s.applying.push({ lsn: m.lsn, node: n.name, at: s.t + n.applyDelay })
    }
  }
  s.inflight = s.inflight.filter((x) => x.at > s.t)
  for (const a of s.applying.filter((x) => x.at <= s.t).sort((a, b) => a.lsn - b.lsn)) {
    const n = s.nodes.find((x) => x.name === a.node)!
    if (n.down) continue
    const rec = s.wal.find((w) => w.lsn === a.lsn)
    if (rec && a.lsn === n.applied + 1) {
      n.applied = a.lsn
      n.data[rec.key] = rec.value
    }
  }
  s.applying = s.applying.filter((x) => x.at > s.t)
  const sb = syncStandby(s)
  for (const c of s.commits) {
    if (c.done !== undefined || !sb) continue
    const ok = s.mode === 'on' ? sb.received >= c.lsn : sb.applied >= c.lsn
    if (ok) {
      c.done = s.t
      s.log.push({ t: s.t, kind: 'ok', text: `COMMIT of LSN ${c.lsn} acknowledged after ${c.done - c.start} ticks (replica1 ${s.mode === 'on' ? 'flushed' : 'applied'} it).` })
    }
  }
}

export function repRead(s: RepState, node: string, key: string) {
  const n = s.nodes.find((x) => x.name === node)!
  const p = repPrimary(s)
  if (n.down) {
    s.log.push({ t: s.t, kind: 'err', text: `${node} is down.` })
    return
  }
  const v = n.data[key]
  const truth = p ? p.data[key] : v
  const stale = v !== truth
  s.log.push({ t: s.t, kind: stale ? 'warn' : 'ok', text: `SELECT ${key} on ${node} → ${v}${stale ? `  (STALE: primary has ${truth}; ${node} replayed LSN ${n.applied}, primary is at ${p?.applied})` : ''}` })
}

export function repTogglePartition(s: RepState, node: string) {
  const n = s.nodes.find((x) => x.name === node)!
  n.partitioned = !n.partitioned
  if (!n.partitioned) {
    // reconnect: stream everything it has not received yet (catch-up from retained WAL)
    for (const w of s.wal) if (w.lsn > n.received) s.inflight.push({ lsn: w.lsn, to: n.name, at: s.t + n.delay })
    s.log.push({ t: s.t, kind: 'info', text: `${node} reconnected; catching up from LSN ${n.received + 1}.` })
  } else s.log.push({ t: s.t, kind: 'warn', text: `${node} partitioned from the primary: it stops receiving WAL.` })
}

export function repFailover(s: RepState) {
  const p = repPrimary(s)
  if (!p) return
  p.down = true
  const cands = s.nodes.filter((n) => !n.primary && !n.down)
  if (!cands.length) {
    s.log.push({ t: s.t, kind: 'err', text: 'Primary crashed and there is no replica to promote.' })
    return
  }
  const best = cands.reduce((a, b) => (b.received > a.received ? b : a))
  // replay everything already received before promotion
  for (const w of s.wal) if (w.lsn <= best.received && w.lsn > best.applied) best.data[w.key] = w.value
  best.applied = best.received
  best.primary = true
  s.lost = s.wal.filter((w) => w.lsn > best.received)
  const lostAcked = s.lost.filter((w) => s.commits.find((c) => c.lsn === w.lsn)?.done !== undefined)
  s.wal = s.wal.filter((w) => w.lsn <= best.received)
  s.inflight = []
  s.applying = []
  for (const c of s.commits) if (c.done === undefined && c.lsn > best.received) c.done = -1
  s.log.push({ t: s.t, kind: 'err', text: `Primary crashed. ${best.name} (received up to LSN ${best.received}) promoted to primary.` })
  if (s.lost.length)
    s.log.push({ t: s.t, kind: 'err', text: `Lost ${s.lost.length} WAL record(s) the new primary never received${lostAcked.length ? ` — ${lostAcked.length} of them were already acknowledged to clients as committed!` : ' (none had been acknowledged).'}` })
  else s.log.push({ t: s.t, kind: 'ok', text: 'No committed data lost: the promoted replica had every WAL record.' })
  for (const n of s.nodes) if (!n.primary && !n.down) {
    n.received = Math.min(n.received, best.received)
    n.applied = Math.min(n.applied, best.received)
    s.log.push({ t: s.t, kind: 'info', text: `${n.name} now follows ${best.name}.` })
  }
}

// ---------------------------------------------------------------------------
// sharding
// ---------------------------------------------------------------------------
export type ShardStrategy = 'hash' | 'range'
export type ShardWorkload = 'uniform' | 'sequential' | 'celebrity'
export function fnv1a(n: number): number {
  const s = String(n)
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h >>> 0
}
export interface ShardResult {
  rows: number[]
  writes: number[]
  bounds: number[]
  hotRatio: number
}
export const SHARD_KEYS = 10000
export function shardOf(strategy: ShardStrategy, n: number, key: number, maxKey = SHARD_KEYS): number {
  if (strategy === 'hash') return fnv1a(key) % n
  const width = Math.ceil(maxKey / n)
  return Math.min(n - 1, Math.floor((key - 1) / width))
}
/** Existing users 1..10000; then 4000 writes drawn from the workload. */
export function shardLoad(strategy: ShardStrategy, n: number, workload: ShardWorkload, seed = 7): ShardResult {
  const rows = Array(n).fill(0)
  const writes = Array(n).fill(0)
  for (let k = 1; k <= SHARD_KEYS; k++) rows[shardOf(strategy, n, k)]++
  const r = rng(seed)
  for (let i = 0; i < 4000; i++) {
    let key: number
    if (workload === 'sequential') key = SHARD_KEYS + 1 + i // new rows with increasing ids
    else if (workload === 'celebrity') key = r() < 0.4 ? 4242 : 1 + Math.floor(r() * SHARD_KEYS)
    else key = 1 + Math.floor(r() * SHARD_KEYS)
    const sh = shardOf(strategy, n, key)
    writes[sh]++
    if (workload === 'sequential') rows[sh]++
  }
  const avg = 4000 / n
  const bounds = Array.from({ length: n }, (_, i) => i * Math.ceil(SHARD_KEYS / n) + 1)
  return { rows, writes, bounds, hotRatio: Math.max(...writes) / avg }
}
/** Fraction of the existing keys that change shard when going from n to m shards. */
export function reshardMoved(strategy: ShardStrategy, n: number, m: number): { moved: number; total: number } {
  let moved = 0
  if (strategy === 'hash') {
    for (let k = 1; k <= SHARD_KEYS; k++) if (shardOf('hash', n, k) !== shardOf('hash', m, k)) moved++
  } else {
    // range: split the last (largest/hottest) range in two → only half of one shard moves
    moved = Math.floor(SHARD_KEYS / n / 2)
  }
  return { moved, total: SHARD_KEYS }
}
export type ShardQuery = 'point' | 'range' | 'non-key'
export function queryFanout(strategy: ShardStrategy, n: number, q: ShardQuery): number[] {
  if (q === 'point') return [shardOf(strategy, n, 4242)]
  if (q === 'range') {
    if (strategy === 'hash') return Array.from({ length: n }, (_, i) => i)
    const a = shardOf('range', n, 2000)
    const b = shardOf('range', n, 2600)
    return Array.from({ length: b - a + 1 }, (_, i) => a + i)
  }
  return Array.from({ length: n }, (_, i) => i)
}
/** Latency model per shard: base 5 ms + queueing penalty that grows with its share of writes. */
export function shardLatency(writes: number[], i: number): number {
  const total = writes.reduce((a, b) => a + b, 0) || 1
  const util = Math.min(0.95, (writes[i] / total) * 1.6)
  return Math.round(5 / (1 - util))
}

// ---------------------------------------------------------------------------
// connection pooling
// ---------------------------------------------------------------------------
export interface PoolParams {
  clients: number
  maxConnections: number
  pool: boolean
  poolSize: number
  cores: number
}
export interface PoolResult {
  throughput: number
  meanLatency: number
  p95Latency: number
  errors: number
  avgActive: number
  avgQueue: number
  connections: number
  series: { active: number; queue: number }[]
}
const QUERY_WORK = 4 // ms of CPU per query
export function simulatePool(p: PoolParams, horizon = 600): PoolResult {
  const r = rng(11)
  type C = { state: 'think' | 'queue' | 'run'; left: number; work: number; start: number; conn: boolean }
  const conns = p.pool ? Math.min(p.poolSize, p.maxConnections) : Math.min(p.clients, p.maxConnections)
  const clients: C[] = Array.from({ length: p.clients }, (_, i) => ({ state: 'think', left: 1 + Math.floor(r() * 30), work: 0, start: 0, conn: !p.pool && i < p.maxConnections }))
  let free = p.pool ? conns : 0
  const queue: number[] = []
  const lat: number[] = []
  let errors = 0
  let done = 0
  let sumActive = 0
  let sumQueue = 0
  const series: { active: number; queue: number }[] = []
  for (let t = 0; t < horizon; t++) {
    // start requests
    clients.forEach((c, i) => {
      if (c.state !== 'think') return
      if (--c.left > 0) return
      c.start = t
      c.work = QUERY_WORK
      if (!p.pool) {
        if (!c.conn) {
          errors++ // FATAL: sorry, too many clients already
          c.left = 20 + Math.floor(r() * 20)
          return
        }
        c.state = 'run'
      } else if (free > 0) {
        free--
        c.state = 'run'
      } else {
        c.state = 'queue'
        queue.push(i)
      }
    })
    const running = clients.filter((c) => c.state === 'run')
    const A = running.length
    // processor sharing across cores, with a contention penalty above the core count
    const eff = 1 / (1 + 0.015 * Math.max(0, A - p.cores))
    const share = A ? Math.min(1, p.cores / A) * eff : 0
    for (const c of running) {
      c.work -= share
      if (c.work <= 1e-9) {
        done++
        lat.push(t + 1 - c.start)
        c.state = 'think'
        c.left = 10 + Math.floor(r() * 20)
        if (p.pool) {
          const nx = queue.shift()
          if (nx !== undefined) clients[nx].state = 'run'
          else free++
        }
      }
    }
    sumActive += A
    sumQueue += queue.length
    if (t % 6 === 0) series.push({ active: A, queue: queue.length })
  }
  lat.sort((a, b) => a - b)
  return {
    throughput: Math.round((done / horizon) * 1000),
    meanLatency: lat.length ? Math.round((lat.reduce((a, b) => a + b, 0) / lat.length) * 10) / 10 : 0,
    p95Latency: lat.length ? lat[Math.floor(lat.length * 0.95)] : 0,
    errors: Math.round((errors / horizon) * 1000),
    avgActive: Math.round(sumActive / horizon),
    avgQueue: Math.round(sumQueue / horizon),
    connections: conns,
    series,
  }
}

// ---------------------------------------------------------------------------
// caching (cache-aside)
// ---------------------------------------------------------------------------
export type Invalidation = 'ttl' | 'delete' | 'write-through'
export interface CacheParams {
  capacity: number
  ttl: number
  strategy: Invalidation
  writePct: number
}
export interface CacheResult {
  hitRatio: number
  dbReads: number
  staleReads: number
  reads: number
  series: { hit: number; stale: number }[]
}
const KEYS = 1000
function zipfSampler(r: () => number) {
  const w = Array.from({ length: KEYS }, (_, i) => 1 / (i + 1))
  const cum: number[] = []
  let s = 0
  for (const x of w) cum.push((s += x))
  return () => {
    const u = r() * s
    let lo = 0
    let hi = KEYS - 1
    while (lo < hi) {
      const m = (lo + hi) >> 1
      if (cum[m] < u) lo = m + 1
      else hi = m
    }
    return lo
  }
}
export function simulateCache(p: CacheParams, requests = 20000): CacheResult {
  const r = rng(5)
  const pick = zipfSampler(r)
  const dbVer = new Int32Array(KEYS)
  const cache = new Map<number, { ver: number; exp: number }>() // Map iteration order = LRU order
  let hits = 0
  let reads = 0
  let dbReads = 0
  let stale = 0
  const series: { hit: number; stale: number }[] = []
  let wHits = 0
  let wReads = 0
  let wStale = 0
  for (let i = 0; i < requests; i++) {
    const now = i / 10 // 10 requests per tick
    const k = pick()
    if (r() * 100 < p.writePct) {
      dbVer[k]++
      if (p.strategy === 'delete') cache.delete(k)
      else if (p.strategy === 'write-through' && cache.has(k)) {
        cache.delete(k)
        cache.set(k, { ver: dbVer[k], exp: now + p.ttl })
      }
      continue
    }
    reads++
    wReads++
    const e = cache.get(k)
    if (e && e.exp > now) {
      hits++
      wHits++
      cache.delete(k)
      cache.set(k, e)
      if (e.ver !== dbVer[k]) {
        stale++
        wStale++
      }
    } else {
      dbReads++
      cache.delete(k)
      cache.set(k, { ver: dbVer[k], exp: now + p.ttl })
      while (cache.size > p.capacity) cache.delete(cache.keys().next().value!)
    }
    if (i % 400 === 399) {
      series.push({ hit: wReads ? wHits / wReads : 0, stale: wReads ? wStale / wReads : 0 })
      wHits = wReads = wStale = 0
    }
  }
  return { hitRatio: reads ? hits / reads : 0, dbReads, staleReads: stale, reads, series }
}

/** Thundering herd: `n` requests for one hot key arrive over `window` ms right after it expired. */
export function herd(n: number, dbLatency: number, coalesce: boolean, window = 40): { arrivals: number[]; queries: { start: number; end: number }[]; served: { t: number; via: 'db' | 'wait' | 'cache' }[] } {
  const r = rng(3)
  const arrivals = Array.from({ length: n }, () => Math.floor(r() * window)).sort((a, b) => a - b)
  const queries: { start: number; end: number }[] = []
  const served: { t: number; via: 'db' | 'wait' | 'cache' }[] = []
  let filledAt = Infinity
  let inflightEnd = -1
  for (const t of arrivals) {
    if (t >= filledAt) served.push({ t, via: 'cache' })
    else if (coalesce && inflightEnd > t) served.push({ t: inflightEnd, via: 'wait' })
    else {
      const q = { start: t, end: t + dbLatency }
      queries.push(q)
      inflightEnd = q.end
      filledAt = Math.min(filledAt, q.end)
      served.push({ t: q.end, via: 'db' })
    }
  }
  return { arrivals, queries, served }
}

// ---------------------------------------------------------------------------
// data growth (analytic)
// ---------------------------------------------------------------------------
export interface GrowthPoint {
  n: number
  seqPages: number
  indexPages: number
  height: number
  analytic: boolean
}
/** B-tree height from the measured fill of a real tree of the given order. */
export function btreeHeight(n: number, order: number, fill = 0.7): number {
  const leafCap = Math.max(1, Math.floor((order - 1) * fill))
  const fan = Math.max(2, Math.floor(order * fill))
  let h = 1
  let cap = leafCap
  while (cap < n) {
    cap *= fan
    h++
  }
  return h
}
export function measuredHeight(n: number, order: number, seed = 1): { height: number; fill: number } {
  const t = new BTree<number>(order, numCmp)
  const r = rng(seed)
  // random insertion order, like an index on a non-sequential column
  const keys = Array.from({ length: n }, (_, i) => i)
  for (let i = keys.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1))
    ;[keys[i], keys[j]] = [keys[j], keys[i]]
  }
  for (const k of keys) t.insert(k)
  const st = t.stats()
  return { height: st.height, fill: st.fill }
}
export function growthPoint(n: number, rowsPerPage: number, order: number, fill: number): GrowthPoint {
  const height = btreeHeight(n, order, fill)
  return { n, seqPages: Math.ceil(n / rowsPerPage), indexPages: height + 1, height, analytic: true }
}
