/**
 * Scalability simulator: a seeded discrete-event simulation of a request path
 *
 *   clients → [load balancer] → app servers (admission queue → in-flight slots
 *   limited by memory → CPU cores) → [cache] → database primary / read replicas
 *   (connection slots, FIFO pool wait)          [async queue → workers → DB]
 *
 * plus the textbook M/M/c formulas used to cross-check it. Pure TypeScript,
 * no DOM: runs in the browser (in chunks) and under `node` for the tests.
 *
 * Everything here is a MODEL with synthetic numbers. See ASSUMPTIONS.
 */

import type { ScaleInitial } from '../../types/viz.ts'

// --------------------------------------------------------------------------- RNG
/** mulberry32: small, fast, seedable PRNG. Same seed → same run. */
export function rng(seed: number) {
  let a = seed >>> 0 || 0x9e3779b9
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
export type Rand = () => number
/** Exponential sample with the given mean. */
export const expo = (r: Rand, mean: number) => -Math.log(1 - r()) * mean

// --------------------------------------------------------------------------- config
export type ServiceDist = 'exp' | 'det'
export type LbPolicy = 'round-robin' | 'least-conn' | 'random'

export interface SimConfig {
  seed: number
  /** Simulated seconds. */
  durationS: number
  /** open = Poisson arrivals at `rps`; closed = `users` who wait for a reply then think. */
  arrival: 'open' | 'closed'
  rps: number
  /** Open load only: arrival rate ramps linearly from 10% to 100% of rps. */
  ramp: boolean
  users: number
  thinkMs: number
  /** Client ↔ service round-trip network latency, added to every response (ms). */
  netMs: number
  /** Client timeout (ms). 0 = none. */
  timeoutMs: number

  lb: boolean
  lbPolicy: LbPolicy
  servers: number
  cores: number
  /** Mean CPU time per request (ms). */
  cpuMs: number
  service: ServiceDist
  memMB: number
  baseMemMB: number
  /** Memory held by one in-flight request (MB). 0 = memory never limits concurrency. */
  memPerReqMB: number
  /** Bounded admission queue per server; unbounded when false. */
  queueBounded: boolean
  queueCap: number

  db: boolean
  /** Concurrent query slots (connections) per DB node. */
  dbConns: number
  dbMs: number
  writeFrac: number
  replicas: number

  cache: boolean
  hitRate: number
  cacheMs: number

  /** Writes are handed to a queue and done by background workers. */
  async: boolean
  asyncBounded: boolean
  asyncCap: number
  workers: number

  /** A second downstream dependency (e.g. a recommendations API), called after CPU by a fraction of requests. */
  dep: boolean
  /** Share of requests (0..1) that call the dependency. */
  depFrac: number
  /** Mean dependency response time (ms). Unlimited capacity: it is slow, not saturated. */
  depMs: number
  /** Per-dependency bulkhead: at most `bulkheadCap` concurrent dependency calls per server; extra calls fail fast to a fallback. */
  bulkhead: boolean
  bulkheadCap: number
}

/** Compile-time check: every knob a lesson may preset (ScaleInitial) is a simulator config key. */
type AssertKeys<T extends true> = T
export type _ScaleInitialKeysCheck = AssertKeys<Exclude<keyof ScaleInitial, keyof SimConfig> extends never ? true : false>

export const DEFAULT_CONFIG: SimConfig = {
  seed: 42, durationS: 60,
  arrival: 'open', rps: 60, ramp: false, users: 100, thinkMs: 1000,
  netMs: 20, timeoutMs: 2000,
  lb: false, lbPolicy: 'round-robin', servers: 1, cores: 2, cpuMs: 20, service: 'exp',
  memMB: 2048, baseMemMB: 256, memPerReqMB: 8, queueBounded: false, queueCap: 50,
  db: false, dbConns: 10, dbMs: 25, writeFrac: 0.2, replicas: 0,
  cache: false, hitRate: 0.8, cacheMs: 1,
  async: false, asyncBounded: true, asyncCap: 1000, workers: 4,
  dep: false, depFrac: 0.3, depMs: 40, bulkhead: false, bulkheadCap: 10,
}

/** Merge lesson-provided overrides over a scenario config (only known keys with the right type). */
export function withInitial(cfg: SimConfig, initial?: ScaleInitial): SimConfig {
  if (!initial) return cfg
  const out: SimConfig = { ...cfg }
  for (const [k, v] of Object.entries(initial)) {
    if (k in cfg && typeof v === typeof (cfg as unknown as Record<string, unknown>)[k]) (out as unknown as Record<string, unknown>)[k] = v
  }
  return out
}

/** Without a load balancer clients only know one address, so only one server is used. */
export const effectiveServers = (c: SimConfig) => (c.lb ? Math.max(1, c.servers) : 1)
export const maxInflight = (c: SimConfig) =>
  c.memPerReqMB > 0 ? Math.max(1, Math.floor((c.memMB - c.baseMemMB) / c.memPerReqMB)) : Infinity

/** Hard cap on simulated requests per run (keeps the browser responsive). */
export const MAX_REQUESTS = 400_000

// --------------------------------------------------------------------------- event heap
interface Ev { t: number; seq: number; type: number; a: number }
class Heap {
  private h: Ev[] = []
  private seq = 0
  get size() { return this.h.length }
  push(t: number, type: number, a: number) {
    const e = { t, seq: this.seq++, type, a }
    const h = this.h
    h.push(e)
    let i = h.length - 1
    while (i > 0) {
      const p = (i - 1) >> 1
      if (less(h[p], e)) break
      h[i] = h[p]; i = p
    }
    h[i] = e
  }
  peek() { return this.h[0] }
  pop(): Ev {
    const h = this.h
    const top = h[0]
    const last = h.pop()!
    if (h.length) {
      let i = 0
      const n = h.length
      for (;;) {
        const l = 2 * i + 1
        if (l >= n) break
        const r = l + 1
        const c = r < n && less(h[r], h[l]) ? r : l
        if (less(last, h[c])) break
        h[i] = h[c]; i = c
      }
      h[i] = last
    }
    return top
  }
}
const less = (x: Ev, y: Ev) => x.t < y.t || (x.t === y.t && x.seq < y.seq)

/** FIFO of request ids with lazy removal (abandoned entries are skipped). */
class Fifo {
  q: number[] = []
  head = 0
  live = 0
  push(id: number) { this.q.push(id); this.live++ }
  /** Pop the next id for which ok(id) is true. */
  pop(ok: (id: number) => boolean): number {
    while (this.head < this.q.length) {
      const id = this.q[this.head++]
      if (this.head > 4096 && this.head * 2 > this.q.length) { this.q = this.q.slice(this.head); this.head = 0 }
      if (ok(id)) { this.live--; return id }
    }
    return -1
  }
}

// --------------------------------------------------------------------------- metrics
export interface Bucket {
  t0: number
  t1: number
  arrivals: number
  ok: number
  rejects: number
  timeouts: number
  /** Successful responses served by the fallback because the bulkhead was full (included in ok). */
  fallbacks: number
  lat: { mean: number; p50: number; p95: number; p99: number } | null
  /** Time-weighted averages over the bucket. */
  cpuUtil: number // 0..1 across all cores of all servers
  memMB: number // average per server
  dbInUse: number // all DB nodes
  dbWait: number // waiting for a connection
  queue: number // admission queues, all servers
  asyncBacklog: number
  inSystem: number
  /** Dependency calls in flight, all servers. */
  depInFlight: number
}

export interface TierStat { name: string; util: number; meanWaitMs: number; samples: number }

export interface Summary {
  windowS: number
  arrivals: number
  ok: number
  rejects: number
  timeouts: number
  /** Successes served by a fallback (bulkhead full); included in ok. */
  fallbacks: number
  /** Only when the dependency is on: outcomes split by whether a request needs the dependency. */
  byClass: { dep: { arrivals: number; ok: number }; other: { arrivals: number; ok: number } } | null
  throughput: number // successful responses / s
  offered: number // arrivals / s
  errorRate: number
  lat: { mean: number; p50: number; p95: number; p99: number; max: number } | null
  tiers: TierStat[]
  /** Little's law, server side: L (time-average in system) vs λ·W. */
  little: { L: number; lambda: number; W: number }
  asyncLagMs: number | null
  truncated: boolean
  peakQueue: number
  peakMemMB: number
}

// Time-weighted gauge: integrates value×dt per bucket and over the measurement window.
class Gauge {
  v = 0
  last = 0
  acc = 0 // current bucket
  win = 0 // measurement window
  set(now: number, v: number, warm: number) {
    this.flush(now, warm)
    this.v = v
  }
  add(now: number, d: number, warm: number) { this.set(now, this.v + d, warm) }
  flush(now: number, warm: number) {
    const dt = now - this.last
    if (dt > 0) {
      this.acc += this.v * dt
      if (now > warm) this.win += this.v * (now - Math.max(this.last, warm))
      this.last = now
    }
  }
  takeBucket() { const a = this.acc; this.acc = 0; return a }
}

export function percentile(sorted: ArrayLike<number>, p: number) {
  if (!sorted.length) return NaN
  const i = Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1))
  return sorted[i]
}
function latStats(xs: number[]) {
  if (!xs.length) return null
  const s = Float64Array.from(xs).sort()
  let sum = 0
  for (const x of s) sum += x
  return { mean: sum / s.length, p50: percentile(s, 0.5), p95: percentile(s, 0.95), p99: percentile(s, 0.99), max: s[s.length - 1] }
}

// --------------------------------------------------------------------------- simulation
const E = { Arrive: 0, CpuDone: 1, CacheDone: 2, DbDone: 3, Timeout: 4, Think: 5, JobDbDone: 6, JobDone: 7, DepDone: 8 } as const
const St = { AdmQ: 0, CpuQ: 1, Cpu: 2, Cache: 3, DbWait: 4, Db: 5, Done: 6, Dep: 7 } as const

interface Req {
  arr: number // server arrival time (s)
  server: number
  user: number // closed loop user id, -1 for open
  st: number
  write: boolean
  db: number // DB node index while in DB phase
  timedOut: boolean
  /** Time entered current wait queue. */
  qt: number
  /** Needs the slow dependency. */
  usesDep: boolean
  /** Served by the fallback (bulkhead full). */
  fallback: boolean
}

interface Job { t: number; db: number; st: number }

export class Simulation {
  readonly cfg: SimConfig
  readonly buckets: Bucket[] = []
  readonly bucketS: number
  readonly warmS: number
  now = 0
  done = false
  truncated = false

  private r: Rand
  private ev = new Heap()
  private reqs: Req[] = []
  private n: number
  private maxIn: number
  private rtt: number
  // per server
  private inflight: number[]
  private busy: number[]
  private admQ: Fifo[]
  private cpuQ: Fifo[]
  private rr = 0
  // DB nodes: 0 = primary
  private dbBusy: number[]
  private dbQ: Fifo[]
  private dbRR = 0
  // dependency calls in flight per server
  private depIn: number[]
  // async
  private jobs: Job[] = []
  private jobQ = new Fifo()
  private workersBusy = 0
  // gauges
  private gCpu = new Gauge()
  private gIn = new Gauge()
  private gDb = new Gauge()
  private gDbWait = new Gauge()
  private gQ = new Gauge()
  private gAsync = new Gauge()
  private gSys = new Gauge()
  private gDbPrim = new Gauge()
  private gWorkers = new Gauge()
  private gDep = new Gauge()
  // bucket counters
  private b = { arrivals: 0, ok: 0, rejects: 0, timeouts: 0, fallbacks: 0, lat: [] as number[] }
  private bucketEnd: number
  // window totals
  private w = { arrivals: 0, ok: 0, rejects: 0, timeouts: 0, fallbacks: 0, lat: [] as number[], sojournSum: 0, departures: 0, cpuWait: 0, cpuWaitN: 0, dbWait: 0, dbWaitN: 0, jobLag: 0, jobN: 0, depArr: 0, depOk: 0, otherArr: 0, otherOk: 0, depTime: 0, depN: 0 }
  private peakQ = 0
  private peakIn = 0

  constructor(cfg: SimConfig) {
    this.cfg = cfg
    this.r = rng(cfg.seed)
    this.n = effectiveServers(cfg)
    this.maxIn = maxInflight(cfg)
    this.rtt = cfg.netMs / 1000
    const nb = 60
    this.bucketS = cfg.durationS / nb
    this.bucketEnd = this.bucketS
    this.warmS = cfg.durationS * 0.1
    this.inflight = Array(this.n).fill(0)
    this.busy = Array(this.n).fill(0)
    this.depIn = Array(this.n).fill(0)
    this.admQ = Array.from({ length: this.n }, () => new Fifo())
    this.cpuQ = Array.from({ length: this.n }, () => new Fifo())
    const dbn = cfg.db ? 1 + Math.max(0, cfg.replicas) : 0
    this.dbBusy = Array(dbn).fill(0)
    this.dbQ = Array.from({ length: dbn }, () => new Fifo())
    if (cfg.arrival === 'open') {
      this.scheduleOpen(0)
    } else {
      for (let u = 0; u < cfg.users; u++) this.ev.push(this.rtt / 2 + expo(this.r, cfg.thinkMs / 1000), E.Think, u)
    }
  }

  get progress() { return Math.min(1, this.now / this.cfg.durationS) }

  // ---- arrivals
  private scheduleOpen(from: number) {
    const c = this.cfg
    if (c.rps <= 0) return
    let t = from
    // thinning for the ramp: candidate at max rate, accept with rate(t)/max
    for (;;) {
      t += expo(this.r, 1 / c.rps)
      if (t >= c.durationS) return
      if (!c.ramp || this.r() < 0.1 + 0.9 * (t / c.durationS)) break
    }
    this.ev.push(t, E.Arrive, -1)
  }

  private newRequest(t: number, user: number) {
    if (this.reqs.length >= MAX_REQUESTS) { this.truncated = true; return }
    const c = this.cfg
    const id = this.reqs.length
    const req: Req = { arr: t, server: 0, user, st: St.AdmQ, write: c.db && this.r() < c.writeFrac, db: 0, timedOut: false, qt: t, usesDep: false, fallback: false }
    // Only draw when the dependency is on, so runs without it keep their exact random stream.
    if (c.dep) req.usesDep = this.r() < c.depFrac
    this.reqs.push(req)
    this.count('arrivals', t)
    if (c.dep && t > this.warmS) { if (req.usesDep) this.w.depArr++; else this.w.otherArr++ }
    this.gSys.add(t, 1, this.warmS)
    // pick a server
    let s = 0
    if (this.n > 1) {
      if (c.lbPolicy === 'round-robin') s = this.rr++ % this.n
      else if (c.lbPolicy === 'random') s = Math.floor(this.r() * this.n)
      else {
        let best = Infinity
        for (let i = 0; i < this.n; i++) {
          const load = this.inflight[i] + this.admQ[i].live
          if (load < best) { best = load; s = i }
        }
      }
    }
    req.server = s
    if (c.timeoutMs > 0) this.ev.push(t + Math.max(0, c.timeoutMs / 1000 - this.rtt), E.Timeout, id)
    const coreFree = this.busy[s] < c.cores && this.cpuQ[s].live === 0
    if (this.inflight[s] < this.maxIn && coreFree) this.admit(id, t)
    else if (c.queueBounded && this.waiting(s) >= c.queueCap) this.finish(id, t, 'reject')
    else if (this.inflight[s] < this.maxIn) this.admit(id, t)
    else {
      this.admQ[s].push(id)
      this.gQ.add(t, 1, this.warmS)
      this.notePeak()
    }
  }

  /** Requests waiting at server s: for a memory slot or for a CPU core. */
  private waiting(s: number) { return this.admQ[s].live + this.cpuQ[s].live }
  private notePeak() {
    let tot = 0
    for (let i = 0; i < this.n; i++) tot += this.waiting(i)
    if (tot > this.peakQ) this.peakQ = tot
  }

  private admit(id: number, t: number) {
    const req = this.reqs[id]
    const s = req.server
    this.inflight[s]++
    this.gIn.add(t, 1, this.warmS)
    if (this.inflight[s] > this.peakIn) this.peakIn = this.inflight[s]
    req.st = St.CpuQ
    req.qt = t
    if (this.busy[s] < this.cfg.cores) this.startCpu(id, t)
    else {
      this.cpuQ[s].push(id)
      this.gQ.add(t, 1, this.warmS)
      this.notePeak()
    }
  }

  private svc(mean: number) {
    return this.cfg.service === 'det' ? mean : expo(this.r, mean)
  }

  private startCpu(id: number, t: number) {
    const req = this.reqs[id]
    this.busy[req.server]++
    this.gCpu.add(t, 1, this.warmS)
    if (t > this.warmS) { this.w.cpuWait += t - req.qt; this.w.cpuWaitN++ }
    req.st = St.Cpu
    this.ev.push(t + this.svc(this.cfg.cpuMs / 1000), E.CpuDone, id)
  }

  // ---- DB
  private dbAcquire(node: number, t: number, onStart: () => void, enqueue: () => void) {
    if (this.dbBusy[node] < this.cfg.dbConns) {
      this.dbBusy[node]++
      this.gDb.add(t, 1, this.warmS)
      if (node === 0) this.gDbPrim.add(t, 1, this.warmS)
      onStart()
    } else {
      enqueue()
      this.gDbWait.add(t, 1, this.warmS)
    }
  }
  private dbStartReq(id: number, t: number) {
    const req = this.reqs[id]
    if (t > this.warmS) { this.w.dbWait += t - req.qt; this.w.dbWaitN++ }
    req.st = St.Db
    this.ev.push(t + this.svc(this.cfg.dbMs / 1000), E.DbDone, id)
  }
  private dbRelease(node: number, t: number) {
    // hand the connection straight to the next live waiter (FIFO)
    const q = this.dbQ[node]
    for (;;) {
      const next = q.pop((x) => x < 0 || this.reqs[x].st === St.DbWait)
      if (next === -1) break
      this.gDbWait.add(t, -1, this.warmS)
      if (next >= 0) { this.dbStartReq(next, t); return }
      // negative ids are async jobs
      const j = this.jobs[-next - 1]
      j.st = 1
      this.ev.push(t + this.svc(this.cfg.dbMs / 1000), E.JobDbDone, -next - 1)
      return
    }
    this.dbBusy[node]--
    this.gDb.add(t, -1, this.warmS)
    if (node === 0) this.gDbPrim.add(t, -1, this.warmS)
  }
  private goDb(id: number, t: number) {
    const req = this.reqs[id]
    const nodes = this.dbBusy.length
    req.db = req.write ? 0 : this.dbRR++ % nodes
    req.qt = t
    req.st = St.DbWait
    this.dbAcquire(req.db, t, () => this.dbStartReq(id, t), () => this.dbQ[req.db].push(id))
  }

  // ---- async jobs (writes deferred to workers)
  private enqueueJob(t: number): boolean {
    const c = this.cfg
    if (c.asyncBounded && this.jobQ.live >= c.asyncCap) return false
    const jid = this.jobs.length
    this.jobs.push({ t, db: 0, st: 0 })
    if (this.workersBusy < c.workers) this.startJob(jid, t)
    else { this.jobQ.push(jid); this.gAsync.add(t, 1, this.warmS) }
    return true
  }
  private startJob(jid: number, t: number) {
    this.workersBusy++
    this.gWorkers.add(t, 1, this.warmS)
    const j = this.jobs[jid]
    if (t > this.warmS) { this.w.jobLag += t - j.t; this.w.jobN++ }
    if (this.cfg.db) this.dbAcquire(0, t, () => { j.st = 1; this.ev.push(t + this.svc(this.cfg.dbMs / 1000), E.JobDbDone, jid) }, () => this.dbQ[0].push(-jid - 1))
    else this.ev.push(t + this.svc(this.cfg.dbMs / 1000), E.JobDone, jid)
  }
  private jobFinished(t: number) {
    this.workersBusy--
    this.gWorkers.add(t, -1, this.warmS)
    const next = this.jobQ.pop(() => true)
    if (next >= 0) { this.gAsync.add(t, -1, this.warmS); this.startJob(next, t) }
  }

  // ---- after CPU: the dependency call (if any), then the DB path
  private afterCpu(id: number, t: number) {
    const c = this.cfg
    const req = this.reqs[id]
    if (c.dep && req.usesDep) {
      const s = req.server
      if (c.bulkhead && this.depIn[s] >= c.bulkheadCap) {
        // bulkhead full: fail fast to the fallback (e.g. a cached or empty list) and carry on
        req.fallback = true
      } else {
        this.depIn[s]++
        this.gDep.add(t, 1, this.warmS)
        req.st = St.Dep
        req.qt = t
        this.ev.push(t + this.svc(c.depMs / 1000), E.DepDone, id)
        return
      }
    }
    this.afterDep(id, t)
  }

  private afterDep(id: number, t: number) {
    const c = this.cfg
    const req = this.reqs[id]
    if (!c.db) return this.complete(id, t)
    if (req.write) {
      if (c.async) {
        if (this.enqueueJob(t)) return this.complete(id, t)
        return this.complete(id, t, 'reject')
      }
      return this.goDb(id, t)
    }
    if (c.cache) {
      req.st = St.Cache
      this.ev.push(t + c.cacheMs / 1000, E.CacheDone, id)
      return
    }
    this.goDb(id, t)
  }

  /** Request leaves the server holding an in-flight slot. */
  private complete(id: number, t: number, as?: 'reject') {
    const req = this.reqs[id]
    const s = req.server
    this.inflight[s]--
    this.gIn.add(t, -1, this.warmS)
    // admit the next live request waiting at this server
    const next = this.admQ[s].pop((x) => this.reqs[x].st === St.AdmQ)
    if (next >= 0) { this.gQ.add(t, -1, this.warmS); this.admit(next, t) }
    this.finish(id, t, as)
  }

  private finish(id: number, t: number, as?: 'reject' | 'abandon') {
    const req = this.reqs[id]
    const wasTimedOut = req.timedOut
    req.st = St.Done
    this.gSys.add(t, -1, this.warmS)
    if (req.arr > this.warmS) { this.w.sojournSum += t - req.arr; this.w.departures++ }
    if (as === 'abandon') return // already counted as a timeout
    if (as === 'reject') {
      if (!wasTimedOut) { this.count('rejects', t); this.reply(req, t) }
      return
    }
    if (wasTimedOut) return // finished after the client gave up: wasted work
    const rt = (t - req.arr + this.rtt) * 1000
    this.count('ok', t)
    if (req.fallback) this.count('fallbacks', t)
    if (this.cfg.dep && req.arr > this.warmS) { if (req.usesDep) this.w.depOk++; else this.w.otherOk++ }
    this.b.lat.push(rt)
    if (t > this.warmS) this.w.lat.push(rt)
    this.reply(req, t)
  }

  /** Closed loop: the user sees the reply rtt/2 later, thinks, and the next request reaches the server rtt/2 after that. */
  private reply(req: Req, t: number) {
    if (req.user >= 0) this.ev.push(t + this.rtt + expo(this.r, this.cfg.thinkMs / 1000), E.Think, req.user)
  }

  private timeout(id: number, t: number) {
    const req = this.reqs[id]
    if (req.st === St.Done) return
    req.timedOut = true
    this.count('timeouts', t)
    this.reply(req, t)
    // context cancelled: waiting requests are dropped; running work continues
    if (req.st === St.AdmQ) {
      this.admQ[req.server].live--
      this.gQ.add(t, -1, this.warmS)
      this.finish(id, t, 'abandon')
    } else if (req.st === St.CpuQ) {
      this.cpuQ[req.server].live--
      this.gQ.add(t, -1, this.warmS)
      req.st = St.Done // mark before complete() pops queues
      this.complete(id, t)
    } else if (req.st === St.DbWait) {
      this.dbQ[req.db].live--
      this.gDbWait.add(t, -1, this.warmS)
      req.st = St.Done
      this.complete(id, t)
    }
  }

  private count(k: 'arrivals' | 'ok' | 'rejects' | 'timeouts' | 'fallbacks', t: number) {
    this.b[k]++
    if (t > this.warmS) this.w[k]++
  }

  private flushBucket(t: number) {
    const gs = [this.gCpu, this.gIn, this.gDb, this.gDbWait, this.gQ, this.gAsync, this.gSys, this.gDbPrim, this.gWorkers, this.gDep]
    for (const g of gs) g.flush(t, this.warmS)
    const dt = this.bucketS
    const c = this.cfg
    const lat = latStats(this.b.lat)
    this.buckets.push({
      t0: t - dt, t1: t,
      arrivals: this.b.arrivals, ok: this.b.ok, rejects: this.b.rejects, timeouts: this.b.timeouts, fallbacks: this.b.fallbacks,
      lat: lat && { mean: lat.mean, p50: lat.p50, p95: lat.p95, p99: lat.p99 },
      cpuUtil: this.gCpu.takeBucket() / dt / (this.n * c.cores),
      memMB: c.baseMemMB + (this.gIn.takeBucket() / dt / this.n) * c.memPerReqMB,
      dbInUse: this.gDb.takeBucket() / dt,
      dbWait: this.gDbWait.takeBucket() / dt,
      queue: this.gQ.takeBucket() / dt,
      asyncBacklog: this.gAsync.takeBucket() / dt,
      inSystem: this.gSys.takeBucket() / dt,
      depInFlight: this.gDep.takeBucket() / dt,
    })
    this.gDbPrim.takeBucket()
    this.gWorkers.takeBucket()
    this.b = { arrivals: 0, ok: 0, rejects: 0, timeouts: 0, fallbacks: 0, lat: [] }
  }

  /** Process events up to simulated time `until` (or at most maxEvents). Returns events processed. */
  advance(until: number, maxEvents = Infinity): number {
    if (this.done) return 0
    const end = Math.min(until, this.cfg.durationS)
    let n = 0
    while (n < maxEvents) {
      const top = this.ev.peek()
      const tNext = top && top.t <= end ? top.t : end
      while (this.bucketEnd <= tNext + 1e-12 && this.buckets.length < 60) {
        this.flushBucket(this.bucketEnd)
        this.bucketEnd += this.bucketS
      }
      if (!top || top.t > end) { this.now = end; break }
      const e = this.ev.pop()
      this.now = e.t
      n++
      this.handle(e)
    }
    if (this.now >= this.cfg.durationS - 1e-12) {
      while (this.buckets.length < 60) { this.flushBucket(this.bucketEnd); this.bucketEnd += this.bucketS }
      this.now = this.cfg.durationS
      this.done = true
    }
    return n
  }

  /** Run to completion (tests, sweeps). */
  runAll() { while (!this.done) this.advance(this.cfg.durationS, 1e6); return this }

  private handle(e: Ev) {
    const t = e.t
    const c = this.cfg
    switch (e.type) {
      case E.Arrive:
        this.newRequest(t, -1)
        if (!this.truncated) this.scheduleOpen(t)
        break
      case E.Think:
        this.newRequest(t, e.a)
        break
      case E.CpuDone: {
        const req = this.reqs[e.a]
        const s = req.server
        this.busy[s]--
        this.gCpu.add(t, -1, this.warmS)
        const next = this.cpuQ[s].pop((x) => this.reqs[x].st === St.CpuQ)
        if (next >= 0) { this.gQ.add(t, -1, this.warmS); this.startCpu(next, t) }
        this.afterCpu(e.a, t)
        break
      }
      case E.CacheDone: {
        if (this.r() < c.hitRate) this.complete(e.a, t)
        else this.goDb(e.a, t)
        break
      }
      case E.DbDone: {
        const req = this.reqs[e.a]
        this.dbRelease(req.db, t)
        this.complete(e.a, t)
        break
      }
      case E.DepDone: {
        const req = this.reqs[e.a]
        this.depIn[req.server]--
        this.gDep.add(t, -1, this.warmS)
        if (t > this.warmS) { this.w.depTime += t - req.qt; this.w.depN++ }
        this.afterDep(e.a, t)
        break
      }
      case E.JobDbDone:
        this.dbRelease(0, t)
        this.jobFinished(t)
        break
      case E.JobDone:
        this.jobFinished(t)
        break
      case E.Timeout:
        this.timeout(e.a, t)
        break
    }
  }

  /** Live state for the topology view. */
  snapshot() {
    const c = this.cfg
    return {
      servers: this.inflight.map((inf, i) => ({
        busy: this.busy[i], cores: c.cores, inflight: inf, maxIn: this.maxIn,
        queue: this.waiting(i), queueCap: c.queueBounded ? c.queueCap : Infinity,
        memMB: c.baseMemMB + inf * c.memPerReqMB, memMax: c.memMB,
      })),
      db: this.dbBusy.map((b, i) => ({ busy: b, conns: c.dbConns, wait: this.dbQ[i].live })),
      async: { backlog: this.jobQ.live, cap: c.asyncBounded ? c.asyncCap : Infinity, busy: this.workersBusy, workers: c.workers },
      dep: c.dep ? { inflight: this.depIn.reduce((a, b) => a + b, 0), perServer: this.depIn.slice(), cap: c.bulkhead ? c.bulkheadCap : Infinity } : null,
    }
  }

  summary(): Summary {
    const c = this.cfg
    const W = Math.max(1e-9, this.now - this.warmS)
    const gs = [this.gCpu, this.gIn, this.gDb, this.gDbWait, this.gQ, this.gAsync, this.gSys, this.gDbPrim, this.gWorkers, this.gDep]
    for (const g of gs) g.flush(this.now, this.warmS)
    const lat = latStats(this.w.lat)
    const ended = this.w.ok + this.w.rejects + this.w.timeouts
    const tiers: TierStat[] = [
      { name: 'App CPU', util: this.gCpu.win / W / (this.n * c.cores), meanWaitMs: this.w.cpuWaitN ? (this.w.cpuWait / this.w.cpuWaitN) * 1000 : 0, samples: this.w.cpuWaitN },
    ]
    if (c.db) {
      const nodes = this.dbBusy.length
      tiers.push({ name: 'DB (all nodes)', util: this.gDb.win / W / (nodes * c.dbConns), meanWaitMs: this.w.dbWaitN ? (this.w.dbWait / this.w.dbWaitN) * 1000 : 0, samples: this.w.dbWaitN })
      if (nodes > 1) tiers.push({ name: 'DB primary', util: this.gDbPrim.win / W / c.dbConns, meanWaitMs: NaN, samples: 0 })
    }
    // Dependency: utilization = calls in flight ÷ bulkhead slots (NaN without a bulkhead: unlimited); "wait" = mean call time.
    if (c.dep) tiers.push({ name: 'Dependency calls', util: c.bulkhead ? this.gDep.win / W / (this.n * c.bulkheadCap) : NaN, meanWaitMs: this.w.depN ? (this.w.depTime / this.w.depN) * 1000 : 0, samples: this.w.depN })
    if (c.async && c.db) tiers.push({ name: 'Workers', util: this.gWorkers.win / W / Math.max(1, c.workers), meanWaitMs: this.w.jobN ? (this.w.jobLag / this.w.jobN) * 1000 : 0, samples: this.w.jobN })
    return {
      windowS: W,
      arrivals: this.w.arrivals, ok: this.w.ok, rejects: this.w.rejects, timeouts: this.w.timeouts,
      fallbacks: this.w.fallbacks,
      byClass: c.dep ? { dep: { arrivals: this.w.depArr, ok: this.w.depOk }, other: { arrivals: this.w.otherArr, ok: this.w.otherOk } } : null,
      throughput: this.w.ok / W,
      offered: this.w.arrivals / W,
      errorRate: ended ? (this.w.rejects + this.w.timeouts) / ended : 0,
      lat,
      tiers,
      little: { L: this.gSys.win / W, lambda: this.w.arrivals / W, W: this.w.departures ? this.w.sojournSum / this.w.departures : 0 },
      asyncLagMs: this.w.jobN ? (this.w.jobLag / this.w.jobN) * 1000 : null,
      truncated: this.truncated,
      peakQueue: this.peakQ,
      peakMemMB: c.baseMemMB + this.peakIn * c.memPerReqMB,
    }
  }
}

// --------------------------------------------------------------------------- analytic
/** Erlang C: probability an arrival waits in an M/M/c queue with offered load a = λ/μ. */
export function erlangC(c: number, a: number): number {
  const rho = a / c
  if (rho >= 1) return 1
  let B = 1 // Erlang B, computed iteratively (stable for large c)
  for (let k = 1; k <= c; k++) B = (a * B) / (k + a * B)
  return B / (1 - rho * (1 - B))
}

export interface MMc { lambda: number; mu: number; c: number; rho: number; pWait: number; wq: number; w: number; lq: number; l: number; stable: boolean }
/** M/M/c steady state. λ, μ in 1/s; times in s. Deterministic service: M/D/1 exact, M/D/c approximated by Wq(M/M/c)/2. */
export function mmc(lambda: number, mu: number, c: number, dist: ServiceDist = 'exp'): MMc {
  const rho = lambda / (c * mu)
  if (!(rho < 1) || lambda <= 0) return { lambda, mu, c, rho, pWait: lambda > 0 ? 1 : 0, wq: lambda > 0 ? Infinity : 0, w: lambda > 0 ? Infinity : 1 / mu, lq: lambda > 0 ? Infinity : 0, l: lambda > 0 ? Infinity : 0, stable: lambda <= 0 }
  const pWait = erlangC(c, lambda / mu)
  let wq = pWait / (c * mu - lambda)
  if (dist === 'det') wq /= 2
  const w = wq + 1 / mu
  return { lambda, mu, c, rho, pWait, wq, w, lq: lambda * wq, l: lambda * w, stable: true }
}

export interface TierModel { name: string; q: MMc; note?: string }
export interface Analytic {
  tiers: TierModel[]
  /** Max throughput the bottleneck tier can sustain (requests/s). */
  capacity: number
  bottleneck: string
  /** End-to-end mean response time (ms) if every tier is stable. */
  meanMs: number
  /** Why the analytic numbers may not match the simulation. */
  caveats: string[]
}

/** Analytic model of the same configuration as an open Jackson network (each tier M/M/c). */
export function analyze(c: SimConfig, lambdaIn?: number): Analytic {
  const n = effectiveServers(c)
  const lambda = lambdaIn ?? c.rps
  const caveats: string[] = []
  if (c.arrival === 'closed') caveats.push('Closed-loop users: the arrival rate depends on the response time, so λ here is the measured throughput.')
  if (c.ramp) caveats.push('Ramp: load changes over time; formulas describe the final (peak) rate in steady state.')
  if (c.timeoutMs > 0) caveats.push('Timeouts abandon waiting requests; the formulas assume everyone waits.')
  if (c.queueBounded) caveats.push('Bounded queue rejects arrivals when full; the formulas assume an infinite queue (M/M/c/K would apply).')
  if (Number.isFinite(maxInflight(c))) caveats.push(`Memory caps each server at ${maxInflight(c)} requests in flight; ignored by the formulas.`)
  if (n > 1 && c.lbPolicy !== 'random') caveats.push(`${c.lbPolicy === 'round-robin' ? 'Round robin' : 'Least connections'} spreads load more evenly than a random (Poisson) split, so the simulation is usually a bit better than the formula.`)
  if (c.service === 'det') caveats.push('Deterministic service: M/D/1 is exact; for c > 1 Wq ≈ Wq(M/M/c)/2 is an approximation.')
  if (c.async) caveats.push('Async workers hold a DB connection per job; the worker tier is not modeled analytically.')
  if (c.dep) caveats.push(`The slow dependency holds an in-flight slot (memory) for ${c.depMs} ms per call without using CPU; the formulas ignore it${c.bulkhead ? ' and the bulkhead fallbacks' : ''}.`)

  const tiers: TierModel[] = []
  const app = mmc(lambda / n, 1000 / c.cpuMs, c.cores, c.service)
  tiers.push({ name: n > 1 ? `App CPU (each of ${n})` : 'App CPU', q: app })
  let caps: { name: string; cap: number }[] = [{ name: 'App CPU', cap: (n * c.cores * 1000) / c.cpuMs }]
  let meanS = c.netMs / 1000 + app.w
  if (c.db) {
    const R = Math.max(0, c.replicas)
    const nodes = 1 + R
    const muDb = 1000 / c.dbMs
    const miss = c.cache ? 1 - c.hitRate : 1
    const readFrac = (1 - c.writeFrac) * miss
    const readPerNode = (lambda * readFrac) / nodes
    const writes = lambda * c.writeFrac
    const prim = mmc(writes + readPerNode, muDb, c.dbConns, c.service)
    tiers.push({ name: R ? 'DB primary' : 'DB', q: prim, note: R ? 'writes + its share of reads' : undefined })
    let rep: MMc | null = null
    if (R) {
      rep = mmc(readPerNode, muDb, c.dbConns, c.service)
      tiers.push({ name: `Read replica (each of ${R})`, q: rep })
    }
    // capacity: λ at which the primary saturates
    const primVisit = c.writeFrac + readFrac / nodes
    if (primVisit > 0) caps.push({ name: R ? 'DB primary' : 'DB', cap: (c.dbConns * muDb) / primVisit })
    if (R && readFrac > 0) caps.push({ name: 'Read replicas', cap: (c.dbConns * muDb) / (readFrac / nodes) })
    // mean path
    const readS = (c.cache ? c.cacheMs / 1000 : 0) + miss * (R ? (prim.w + R * rep!.w) / nodes : prim.w)
    const writeS = c.async ? 0 : prim.w
    meanS += (1 - c.writeFrac) * readS + c.writeFrac * writeS
  }
  if (c.dep) meanS += (c.depFrac * c.depMs) / 1000
  caps = caps.sort((a, b) => a.cap - b.cap)
  const stable = tiers.every((t) => t.q.stable)
  return { tiers, capacity: caps[0].cap, bottleneck: caps[0].name, meanMs: stable ? meanS * 1000 : Infinity, caveats }
}
