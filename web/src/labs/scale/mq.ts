/**
 * Message queue model: partitioned log, consumer group, offsets, retries, DLQ,
 * consumer crash + rebalance, at-least-once vs at-most-once. Time is in ticks of
 * 100 ms. Pure and deterministic per seed; tested by engine.test.ts.
 */
import { fnv32a } from './concepts.ts'
import { rng } from './engine.ts'

export interface MqParams {
  partitions: number
  consumers: number
  rate: number // messages / s
  procTicks: number // processing time per message (ticks)
  keys: number
  poisonPct: number
  maxAttempts: number
  crash: boolean // consumer C1 crashes at t = 6 s
  commitEvery: number
  mode: 'at-least-once' | 'at-most-once'
  ticks: number
  seed: number
}
export interface MqMsg { id: number; key: string; seq: number; poison: boolean }
export interface MqConsumer { alive: boolean; assigned: number[]; cur: { p: number; off: number; left: number; attempt: number } | null }
export interface MqFrame {
  t: number
  lens: number[]
  committed: number[]
  pos: number[]
  consumers: MqConsumer[]
  lag: number
  dlq: number
  duplicates: number
  lost: number
  processed: number
  rebalancing: boolean
  event: string | null
}
export interface MqResult { logs: MqMsg[][]; frames: MqFrame[]; dlq: MqMsg[]; orderViolations: number; processedCount: Map<number, number> }

const CRASH_AT = 60
const SESSION_TIMEOUT = 15

export function simulateMQ(p: MqParams): MqResult {
  const r = rng(p.seed)
  const P = p.partitions
  const logs: MqMsg[][] = Array.from({ length: P }, () => [])
  const committed = Array(P).fill(0)
  const pos = Array(P).fill(0)
  const sinceCommit = Array(P).fill(0)
  const consumers: MqConsumer[] = Array.from({ length: p.consumers }, () => ({ alive: true, assigned: [], cur: null }))
  const rr = Array(p.consumers).fill(0)
  const processedCount = new Map<number, number>()
  const lastSeq = new Map<string, number>()
  const seqOf = new Map<string, number>()
  const dlq: MqMsg[] = []
  const lostSet = new Set<number>()
  let orderViolations = 0
  let nextId = 1
  let rebalanceAt = -1
  const frames: MqFrame[] = []

  const assign = () => {
    const alive = consumers.map((c, i) => (c.alive ? i : -1)).filter((i) => i >= 0)
    for (const c of consumers) c.assigned = []
    if (!alive.length) return
    for (let q = 0; q < P; q++) consumers[alive[q % alive.length]].assigned.push(q)
  }
  assign()

  let nextArrival = -Math.log(1 - r()) / (p.rate / 10)
  for (let t = 0; t < p.ticks; t++) {
    let event: string | null = null
    // produce
    while (nextArrival < t + 1) {
      const key = 'order-' + (1 + Math.floor(r() * p.keys))
      const seq = (seqOf.get(key) ?? 0) + 1
      seqOf.set(key, seq)
      const part = fnv32a(key) % P
      logs[part].push({ id: nextId++, key, seq, poison: r() < p.poisonPct / 100 })
      nextArrival += -Math.log(1 - r()) / (p.rate / 10)
    }
    // crash
    if (p.crash && t === CRASH_AT && consumers[0].alive) {
      const c = consumers[0]
      if (c.cur && p.mode === 'at-most-once') lostSet.add(logs[c.cur.p][c.cur.off].id)
      c.alive = false
      c.cur = null
      rebalanceAt = t + SESSION_TIMEOUT
      event = 'C1 crashed (no heartbeat). Its partitions stall until the session times out.'
    }
    if (t === rebalanceAt) {
      // survivors commit what they processed, then partitions are reassigned and
      // everyone resumes from the committed offsets
      for (const c of consumers) {
        if (!c.alive) continue
        for (const q of c.assigned) if (p.mode === 'at-least-once') { committed[q] = Math.max(committed[q], c.cur?.p === q ? c.cur.off : pos[q]); sinceCommit[q] = 0 }
        c.cur = null
      }
      for (let q = 0; q < P; q++) pos[q] = committed[q]
      assign()
      event = 'Rebalance: partitions reassigned; consumers resume from the last committed offsets.'
    }
    const rebalancing = rebalanceAt >= 0 && t < rebalanceAt
    // consume
    consumers.forEach((c, ci) => {
      if (!c.alive) return
      if (!c.cur) {
        // fetch next message, round robin over assigned partitions
        for (let k = 0; k < c.assigned.length; k++) {
          const q = c.assigned[(rr[ci] + k) % c.assigned.length]
          if (pos[q] < logs[q].length) {
            rr[ci] = (rr[ci] + k + 1) % c.assigned.length
            c.cur = { p: q, off: pos[q], left: p.procTicks, attempt: 1 }
            if (p.mode === 'at-most-once') { committed[q] = pos[q] + 1 }
            pos[q]++
            break
          }
        }
      }
      if (!c.cur) return
      c.cur.left--
      if (c.cur.left > 0) return
      const { p: q, off } = c.cur
      const m = logs[q][off]
      if (m.poison) {
        if (c.cur.attempt < p.maxAttempts) { c.cur.attempt++; c.cur.left = p.procTicks; return }
        dlq.push(m)
      } else {
        const n = (processedCount.get(m.id) ?? 0) + 1
        processedCount.set(m.id, n)
        if (n === 1) {
          const last = lastSeq.get(m.key) ?? 0
          if (m.seq < last) orderViolations++
          lastSeq.set(m.key, Math.max(last, m.seq))
        }
      }
      if (p.mode === 'at-least-once' && ++sinceCommit[q] >= p.commitEvery) { committed[q] = off + 1; sinceCommit[q] = 0 }
      c.cur = null
    })
    let lag = 0
    for (let q = 0; q < P; q++) lag += logs[q].length - committed[q]
    let duplicates = 0
    let processed = 0
    for (const n of processedCount.values()) { duplicates += n - 1; processed++ }
    frames.push({
      t, lens: logs.map((l) => l.length), committed: [...committed], pos: [...pos],
      consumers: consumers.map((c) => ({ alive: c.alive, assigned: [...c.assigned], cur: c.cur && { ...c.cur } })),
      lag, dlq: dlq.length, duplicates, lost: lostSet.size, processed, rebalancing, event,
    })
  }
  return { logs, frames, dlq, orderViolations, processedCount }
}
