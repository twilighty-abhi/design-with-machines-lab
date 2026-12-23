/**
 * Pure algorithms behind the concept visualizations (load balancing, hash ring,
 * rate limiters, cache eviction, message queue). No DOM; tested by engine.test.ts.
 */
import { expo, rng, type Rand } from './engine.ts'

// =========================================================================== hashing
/** FNV-1a 32-bit, identical to Go's hash/fnv New32a. */
export function fnv32a(s: string): number {
  let h = 0x811c9dc5
  const bytes = new TextEncoder().encode(s)
  for (const b of bytes) {
    h ^= b
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h >>> 0
}

/**
 * Ring hash: FNV-1a followed by the MurmurHash3 32-bit finalizer. FNV alone
 * spreads near-identical strings ("node#1", "node#2") poorly; the finalizer
 * mixes every input bit into every output bit. Same as hash32 in the Go snippet.
 */
export function hash32(s: string): number {
  let h = fnv32a(s)
  h ^= h >>> 16
  h = Math.imul(h, 0x85ebca6b) >>> 0
  h ^= h >>> 13
  h = Math.imul(h, 0xc2b2ae35) >>> 0
  h ^= h >>> 16
  return h >>> 0
}

export interface RingPoint { hash: number; node: string; v: number }
export class HashRing {
  points: RingPoint[] = []
  readonly vnodes: number
  constructor(vnodes: number, nodes: string[] = []) {
    this.vnodes = vnodes
    for (const n of nodes) this.add(n)
  }
  add(node: string) {
    const taken = new Set(this.points.map((p) => p.hash))
    for (let i = 0; i < this.vnodes; i++) {
      const h = hash32(node + '#' + i)
      if (taken.has(h)) continue
      taken.add(h)
      this.points.push({ hash: h, node, v: i })
    }
    this.points.sort((a, b) => a.hash - b.hash)
  }
  remove(node: string) {
    this.points = this.points.filter((p) => p.node !== node)
  }
  /** Index of the first point clockwise from hash h (wrapping). */
  index(h: number): number {
    const ps = this.points
    let lo = 0
    let hi = ps.length
    while (lo < hi) {
      const m = (lo + hi) >> 1
      if (ps[m].hash < h) lo = m + 1
      else hi = m
    }
    return lo === ps.length ? 0 : lo
  }
  owner(key: string): string {
    if (!this.points.length) return ''
    return this.points[this.index(hash32(key))].node
  }
  /** Fraction of the 2^32 ring owned by each node. */
  shares(): Map<string, number> {
    const m = new Map<string, number>()
    const ps = this.points
    for (let i = 0; i < ps.length; i++) {
      const prev = i === 0 ? ps[ps.length - 1].hash - 2 ** 32 : ps[i - 1].hash
      m.set(ps[i].node, (m.get(ps[i].node) ?? 0) + (ps[i].hash - prev) / 2 ** 32)
    }
    return m
  }
}

/** Naive placement: hash(key) mod N over the node list. */
export const modOwner = (key: string, nodes: string[]) => nodes[hash32(key) % nodes.length]

// =========================================================================== rate limiting
export type LimiterKind = 'token-bucket' | 'leaky-bucket' | 'fixed-window' | 'sliding-log' | 'sliding-counter'
export interface LimiterParams { rate: number; burst: number }
export type Decision = 'allow' | 'deny' | 'queue'
export interface LimitResult {
  /** Per request: allowed now, denied, or (leaky bucket) queued and released at `release`. */
  decisions: Decision[]
  release: (number | null)[]
  /** Token bucket level over time (only for token-bucket). */
  level?: { t: number; v: number }[]
}

/**
 * Run a limiter over sorted request times (seconds).
 * - token bucket: capacity `burst`, refill `rate`/s.
 * - leaky bucket (as a queue): up to `burst` requests wait; drained at `rate`/s; overflow denied.
 * - fixed window: at most rate×1s requests per aligned 1 s window.
 * - sliding log: at most rate requests in any trailing 1 s (stores timestamps).
 * - sliding counter: previous window count weighted by overlap + current count < rate.
 */
export function runLimiter(kind: LimiterKind, p: LimiterParams, times: number[]): LimitResult {
  const decisions: Decision[] = []
  const release: (number | null)[] = []
  if (kind === 'token-bucket') {
    let tokens = p.burst
    let last = 0
    const level: { t: number; v: number }[] = [{ t: 0, v: tokens }]
    for (const t of times) {
      tokens = Math.min(p.burst, tokens + (t - last) * p.rate)
      last = t
      level.push({ t, v: tokens })
      if (tokens >= 1) { tokens -= 1; decisions.push('allow') } else decisions.push('deny')
      release.push(null)
      level.push({ t, v: tokens })
    }
    return { decisions, release, level }
  }
  if (kind === 'leaky-bucket') {
    // queue drains one request every 1/rate s; a request waits if the queue has room
    let nextFree = 0 // time the "leak" can release the next request
    const out: number[] = [] // release times of queued requests
    for (const t of times) {
      while (out.length && out[0] <= t) out.shift()
      if (out.length >= p.burst) { decisions.push('deny'); release.push(null); continue }
      const r = Math.max(t, nextFree)
      nextFree = r + 1 / p.rate
      out.push(r)
      decisions.push(r > t + 1e-9 ? 'queue' : 'allow')
      release.push(r)
    }
    return { decisions, release }
  }
  const limit = Math.max(1, Math.round(p.rate))
  if (kind === 'fixed-window') {
    let win = -1
    let count = 0
    for (const t of times) {
      const w = Math.floor(t)
      if (w !== win) { win = w; count = 0 }
      if (count < limit) { count++; decisions.push('allow') } else decisions.push('deny')
      release.push(null)
    }
    return { decisions, release }
  }
  if (kind === 'sliding-log') {
    const log: number[] = []
    for (const t of times) {
      while (log.length && log[0] <= t - 1) log.shift()
      if (log.length < limit) { log.push(t); decisions.push('allow') } else decisions.push('deny')
      release.push(null)
    }
    return { decisions, release }
  }
  // sliding counter
  let win = 0
  let cur = 0
  let prev = 0
  for (const t of times) {
    const w = Math.floor(t)
    if (w !== win) { prev = w === win + 1 ? cur : 0; cur = 0; win = w }
    const est = prev * (1 - (t - w)) + cur
    if (est < limit) { cur++; decisions.push('allow') } else decisions.push('deny')
    release.push(null)
  }
  return { decisions, release }
}

/** Max number of allowed (or released) requests in any window of `len` seconds. */
export function maxInWindow(times: number[], len: number): number {
  const s = [...times].sort((a, b) => a - b)
  let best = 0
  let j = 0
  for (let i = 0; i < s.length; i++) {
    while (s[i] - s[j] >= len) j++
    best = Math.max(best, i - j + 1)
  }
  return best
}

export type TrafficPattern = 'steady' | 'bursty' | 'spike' | 'boundary'
/** Request arrival times in [0, dur) for a pattern; deterministic per seed. */
export function traffic(pattern: TrafficPattern, avgRps: number, dur: number, seed: number): number[] {
  const r = rng(seed)
  const out: number[] = []
  if (pattern === 'steady') {
    let t = 0
    for (;;) { t += expo(r, 1 / avgRps); if (t >= dur) break; out.push(t) }
  } else if (pattern === 'bursty') {
    // on/off: 1 s at 3× rate, then ~2 s quiet
    let t = 0
    for (;;) {
      t += expo(r, 1 / (avgRps * 3))
      if (t >= dur) break
      if (Math.floor(t) % 3 === 0) out.push(t)
    }
  } else if (pattern === 'spike') {
    let t = 0
    for (;;) { t += expo(r, 1 / (avgRps * 0.6)); if (t >= dur) break; out.push(t) }
    const at = dur * 0.4
    for (let i = 0; i < avgRps * 4; i++) out.push(at + (i / (avgRps * 4)) * 0.5)
  } else {
    // boundary: a burst at the end of each window and the start of the next
    for (let w = 1; w < dur; w += 3) {
      for (let i = 0; i < avgRps; i++) out.push(w - 0.2 + (i / avgRps) * 0.19)
      for (let i = 0; i < avgRps; i++) out.push(w + 0.01 + (i / avgRps) * 0.19)
    }
  }
  return out.sort((a, b) => a - b)
}

// =========================================================================== load balancing
export type LbStrategy = 'round-robin' | 'random' | 'least-conn' | 'p2c' | 'hash'
export const LB_LABEL: Record<LbStrategy, string> = {
  'round-robin': 'Round robin',
  random: 'Random',
  'least-conn': 'Least connections',
  p2c: 'Power of two choices',
  hash: 'Consistent hash (sticky)',
}
export interface LbOptions {
  backends: number
  /** Requests per second offered to the whole pool. */
  rps: number
  /** Mean cost (ms of work) of a normal request. Each backend processes one request at a time per worker. */
  costMs: number
  workers: number
  uneven: boolean
  /** Backend index that dies at `failAt` seconds (or -1). */
  fail: number
  failAt: number
  /** Health checks every `hcInterval` s; a backend is removed after `hcFails` consecutive failures. */
  hcInterval: number
  hcFails: number
  healthChecks: boolean
  durS: number
  seed: number
  clients: number
}
export interface LbFrame {
  t: number
  inflight: number[]
  queued: number[]
  served: number[]
  failed: number[]
  inRotation: boolean[]
  alive: boolean[]
  lastPicks: { req: number; to: number; why: string; heavy: boolean }[]
}
export interface LbResult { frames: LbFrame[]; latencies: number[]; failures: number; served: number[]; p50: number; p99: number; maxQueue: number }

/** Discrete-event model: each backend runs `workers` requests at a time FIFO; the LB sees in-flight counts instantly. */
export function simulateLB(strategy: LbStrategy, o: LbOptions, frameEvery = 0.25): LbResult {
  const r = rng(o.seed)
  const pickR = rng(o.seed ^ 0x5bd1e995)
  const B = o.backends
  const ring = new HashRing(50, Array.from({ length: B }, (_, i) => 'b' + i))
  const alive = Array(B).fill(true)
  const inRot = Array(B).fill(true)
  const failStreak = Array(B).fill(0)
  const busy = Array(B).fill(0)
  const queue: { arr: number; cost: number }[][] = Array.from({ length: B }, () => [])
  const served = Array(B).fill(0)
  const failed = Array(B).fill(0)
  const done: { t: number; b: number; arr: number }[] = [] // completion events (kept sorted)
  const latencies: number[] = []
  const frames: LbFrame[] = []
  let failures = 0
  let rrI = 0
  let maxQueue = 0
  let picks: LbFrame['lastPicks'] = []
  let reqN = 0
  const inflight = (b: number) => busy[b] + queue[b].length

  // arrivals
  const arrivals: { t: number; cost: number; client: number }[] = []
  for (let t = 0; ; ) {
    t += expo(r, 1 / o.rps)
    if (t >= o.durS) break
    const heavy = o.uneven && r() < 0.1
    const cost = (o.costMs / 1000) * (o.uneven ? (heavy ? 5.5 : 0.5) : 1) * expo(r, 1)
    arrivals.push({ t, cost, client: Math.floor(r() * o.clients) })
  }

  const insertDone = (t: number, b: number, arr: number) => {
    let i = done.length
    while (i > 0 && done[i - 1].t > t) i--
    done.splice(i, 0, { t, b, arr })
  }
  const startNext = (b: number, t: number) => {
    while (busy[b] < o.workers && queue[b].length) {
      const q = queue[b].shift()!
      busy[b]++
      insertDone(t + q.cost, b, q.arr)
    }
  }
  const pick = (client: number): { b: number; why: string } => {
    const cand = [...Array(B).keys()].filter((i) => inRot[i])
    if (!cand.length) return { b: -1, why: 'no backend in rotation' }
    switch (strategy) {
      case 'round-robin': {
        const b = cand[rrI++ % cand.length]
        return { b, why: 'next in turn' }
      }
      case 'random': {
        const b = cand[Math.floor(pickR() * cand.length)]
        return { b, why: 'random pick' }
      }
      case 'least-conn': {
        let b = cand[0]
        for (const i of cand) if (inflight(i) < inflight(b)) b = i
        return { b, why: `fewest in flight (${inflight(b)}) of ${cand.length}` }
      }
      case 'p2c': {
        if (cand.length === 1) return { b: cand[0], why: 'only one healthy' }
        const i = Math.floor(pickR() * cand.length)
        let j = Math.floor(pickR() * (cand.length - 1))
        if (j >= i) j++
        const a = cand[i]
        const c = cand[j]
        const b = inflight(c) < inflight(a) ? c : a
        return { b, why: `B${a + 1}(${inflight(a)}) vs B${c + 1}(${inflight(c)})` }
      }
      case 'hash': {
        // ring over backends still in rotation
        let owner = ring.owner('client-' + client)
        let b = Number(owner.slice(1))
        if (!inRot[b]) {
          const tmp = new HashRing(50, cand.map((i) => 'b' + i))
          owner = tmp.owner('client-' + client)
          b = Number(owner.slice(1))
          return { b, why: `client ${client} → owner was out, next on ring` }
        }
        return { b, why: `client ${client} → hash owner` }
      }
    }
  }

  let ai = 0
  let nextFrame = 0
  let nextHc = o.hcInterval
  const snapshot = (t: number) => {
    frames.push({
      t, inflight: [...Array(B).keys()].map((b) => busy[b]), queued: queue.map((q) => q.length),
      served: [...served], failed: [...failed], inRotation: [...inRot], alive: [...alive], lastPicks: picks,
    })
    picks = []
  }
  for (;;) {
    const tA = ai < arrivals.length ? arrivals[ai].t : Infinity
    const tD = done.length ? done[0].t : Infinity
    const tH = o.healthChecks ? nextHc : Infinity
    const tF = nextFrame
    const t = Math.min(tA, tD, tH, tF)
    if (t > o.durS) break
    if (t === tF) { snapshot(t); nextFrame += frameEvery; continue }
    if (o.fail >= 0 && t >= o.failAt && alive[o.fail]) {
      alive[o.fail] = false
      // everything running or queued there fails
      failures += inflight(o.fail)
      failed[o.fail] += inflight(o.fail)
      queue[o.fail] = []
      busy[o.fail] = 0
      for (let i = done.length - 1; i >= 0; i--) if (done[i].b === o.fail) done.splice(i, 1)
    }
    if (t === tD) {
      const d = done.shift()!
      busy[d.b]--
      served[d.b]++
      latencies.push(t - d.arr)
      startNext(d.b, t)
    } else if (t === tH) {
      for (let b = 0; b < B; b++) {
        if (alive[b]) { failStreak[b] = 0; inRot[b] = true }
        else if (++failStreak[b] >= o.hcFails) inRot[b] = false
      }
      nextHc += o.hcInterval
    } else {
      const a = arrivals[ai++]
      const { b, why } = pick(a.client)
      reqN++
      const heavy = o.uneven && a.cost > (o.costMs / 1000) * 1.5
      if (picks.length < 6) picks.push({ req: reqN, to: b, why, heavy })
      if (b < 0 || !alive[b]) {
        failures++
        if (b >= 0) failed[b]++
        continue
      }
      queue[b].push({ arr: a.t, cost: a.cost })
      startNext(b, t)
      maxQueue = Math.max(maxQueue, queue[b].length)
    }
  }
  const s = Float64Array.from(latencies).sort()
  const pct = (p: number) => (s.length ? s[Math.min(s.length - 1, Math.ceil(p * s.length) - 1)] * 1000 : NaN)
  return { frames, latencies, failures, served, p50: pct(0.5), p99: pct(0.99), maxQueue }
}

// =========================================================================== cache eviction
export interface EvictStep { key: string; hit: boolean; evicted: string | null; contents: { key: string; meta: number }[] }
/** LRU: contents ordered most-recent first; meta = last-use step. */
export function runLRU(cap: number, seq: string[]): EvictStep[] {
  const order: string[] = []
  const last = new Map<string, number>()
  return seq.map((key, i) => {
    const hit = order.includes(key)
    let evicted: string | null = null
    if (hit) order.splice(order.indexOf(key), 1)
    else if (order.length >= cap) evicted = order.pop()!
    order.unshift(key)
    last.set(key, i + 1)
    return { key, hit, evicted, contents: order.map((k) => ({ key: k, meta: last.get(k)! })) }
  })
}
/** LFU: evict lowest use count, ties broken by least recent; meta = use count. */
export function runLFU(cap: number, seq: string[]): EvictStep[] {
  const freq = new Map<string, number>()
  const last = new Map<string, number>()
  return seq.map((key, i) => {
    const hit = freq.has(key)
    let evicted: string | null = null
    if (!hit && freq.size >= cap) {
      let victim = ''
      for (const k of freq.keys()) {
        if (!victim || freq.get(k)! < freq.get(victim)! || (freq.get(k) === freq.get(victim) && last.get(k)! < last.get(victim)!)) victim = k
      }
      freq.delete(victim)
      evicted = victim
    }
    freq.set(key, (freq.get(key) ?? 0) + 1)
    last.set(key, i)
    const contents = [...freq.keys()].sort((a, b) => freq.get(b)! - freq.get(a)! || last.get(b)! - last.get(a)!).map((k) => ({ key: k, meta: freq.get(k)! }))
    return { key, hit, evicted, contents }
  })
}

// =========================================================================== rand helper
export type { Rand }
