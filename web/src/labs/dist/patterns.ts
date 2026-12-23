/**
 * Reliability patterns: idempotency keys, lease-based locks with fencing
 * tokens, backpressure, retries with backoff. Backpressure and retries are
 * aggregate (fluid-ish) models: many requests per tick, no per-message drawing.
 */
import type { Experiment, Sim, SimNode, Table } from './engine.ts'
import { toggleWorkload, workloadOn } from './common.ts'

// ===========================================================================
// Idempotency
// ===========================================================================
interface Charge {
  pay: number
  key: string
  attempt: number
  t: number
}
export interface IdemNode {
  ledger: Charge[]
  keys: Record<string, { state: 'processing' | 'done'; resp?: string }>
  // client
  n: number
  attempt: number
  busy: boolean
  op?: number
}

function idemSend(sim: Sim) {
  const c = sim.node<IdemNode>('C')
  const key = `pay-${c.d.n}`
  const useKey = !!sim.opt('key')
  sim.send('C', 'API', 'Charge', { pay: c.d.n, attempt: c.d.attempt, key: useKey ? key : undefined }, { label: `charge $10${useKey ? ` key=${key}` : ''} #${c.d.attempt}` })
  sim.setTimer('C', 'timeout', sim.opt<number>('timeout'), () => {
    const op = sim.ops[c.d.op! - 1]
    if (c.d.attempt >= 4) {
      sim.finish(op, 'fail', 'gave up after 4 attempts')
      c.d.busy = false
      return
    }
    c.d.attempt++
    sim.emit(`Client: no response for payment ${c.d.n} within ${sim.opt('timeout')} ticks — did it go through? Retrying (attempt ${c.d.attempt})`, 'warn', 'C')
    idemSend(sim)
  })
}
function idemStart(sim: Sim) {
  const c = sim.node<IdemNode>('C')
  c.d.n++
  c.d.attempt = 1
  c.d.busy = true
  c.d.op = sim.op('C', 'pay', `pay $10 (payment ${c.d.n})`).id
  idemSend(sim)
}
function idemReply(sim: Sim, me: SimNode<IdemNode>, b: any, text: string, code: number) {
  const lose = !!sim.g.dropNext && code === 200
  if (lose) {
    sim.g.dropNext = false
    sim.emit(`The response for payment ${b.pay} is lost on the way back (connection reset)`, 'fault', me.id)
  }
  sim.send(me.id, 'C', 'ChargeRes', { pay: b.pay, code, text }, { label: code === 200 ? '200 OK' : '409 in progress', lose })
}

export const idempotency: Experiment<IdemNode> = {
  layout: () => [
    { id: 'C', name: 'Client', kind: 'client', x: 15, y: 50, fixed: true, home: 'API' },
    { id: 'API', name: 'Payment API', kind: 'server', x: 70, y: 50 },
  ],
  init: () => ({ ledger: [], keys: {}, n: 0, attempt: 0, busy: false }),
  persist: (d) => {
    const keys: IdemNode['keys'] = {}
    for (const [k, v] of Object.entries(d.keys)) if (v.state === 'done') keys[k] = v
    return { ledger: d.ledger, keys }
  },
  start(sim) {
    sim.g.workload = sim.opt('auto') !== false
    sim.g.dropNext = true
    sim.emit('Armed: the first response will be lost (so you can see a retry immediately)', 'fault')
    sim.at(2, () => idemStart(sim))
    const loop = () =>
      sim.setTimer('C', 'loop', 10, () => {
        if (workloadOn(sim) && !sim.node('C').d.busy) idemStart(sim)
        loop()
      })
    loop()
  },
  onAction(sim, a) {
    if (a.id === 'workload') return toggleWorkload(sim, a.arg === 'on')
    if (a.id === 'pay' && !sim.node('C').d.busy) return idemStart(sim)
    if (a.id === 'drop') {
      sim.g.dropNext = true
      sim.emit('Armed: the next successful response will be lost', 'fault')
    }
    if (a.id === 'slow') {
      sim.g.slowNext = true
      sim.emit('Armed: the next charge will be slow (card network takes 30 ticks)', 'fault')
    }
  },
  onMsg(sim, me, m) {
    const b = m.body
    if (me.id === 'C') {
      if (m.type !== 'ChargeRes' || b.pay !== me.d.n || !me.d.busy) return
      if (b.code === 409) {
        sim.emit(`Client: payment ${b.pay} still processing (409) — will retry shortly`, 'info', 'C')
        sim.setTimer('C', 'timeout', 6, () => {
          me.d.attempt++
          idemSend(sim)
        })
        return
      }
      sim.clearTimer('C', 'timeout')
      me.d.busy = false
      sim.finish(sim.ops[me.d.op! - 1], 'ok', b.text)
      return
    }
    if (m.type !== 'Charge') return
    if (b.key) {
      const rec = me.d.keys[b.key]
      if (rec?.state === 'done') {
        sim.emit(`API: key ${b.key} seen before → returning the stored response, NO new charge`, 'ok', me.id)
        return idemReply(sim, me, b, rec.resp!, 200)
      }
      if (rec?.state === 'processing') {
        sim.emit(`API: key ${b.key} is being processed right now → 409, not charging twice`, 'info', me.id)
        return idemReply(sim, me, b, 'in progress', 409)
      }
      me.d.keys[b.key] = { state: 'processing' }
    }
    const slow = !!sim.g.slowNext
    sim.g.slowNext = false
    const work = slow ? 30 : sim.opt<number>('proc')
    sim.emit(`API: charging $10 for payment ${b.pay} (attempt ${b.attempt}${b.key ? `, key ${b.key}` : ', no key'}) — ${work} ticks`, 'info', me.id)
    const pid = (sim.g.pid = (sim.g.pid ?? 0) + 1)
    sim.setTimer(me.id, 'proc' + pid, work, () => {
      me.d.ledger.push({ pay: b.pay, key: b.key ?? '—', attempt: b.attempt, t: sim.t })
      const dup = me.d.ledger.filter((c) => c.pay === b.pay).length > 1
      const resp = `charged $10 (txn #${me.d.ledger.length})`
      if (b.key) me.d.keys[b.key] = { state: 'done', resp }
      sim.emit(dup ? `DOUBLE CHARGE: payment ${b.pay} charged again (attempt ${b.attempt})` : `API: payment ${b.pay} charged`, dup ? 'err' : 'ok', me.id)
      idemReply(sim, me, b, resp, 200)
    })
  },
  onCrash(_sim, n) {
    if (n.id === 'API') {
      for (const [k, v] of Object.entries(n.d.keys)) if (v.state === 'processing') delete n.d.keys[k]
    }
  },
  view(_sim, n) {
    if (n.id === 'C') return { role: 'Client', lines: [`payment ${n.d.n}`, n.d.busy ? `attempt ${n.d.attempt}` : 'idle'] }
    const distinct = new Set(n.d.ledger.map((c) => c.pay)).size
    const dup = n.d.ledger.length - distinct
    return {
      role: 'Server',
      badge: `${n.d.ledger.length} charges`,
      lines: [`keys stored ${Object.keys(n.d.keys).length}`, dup ? `${dup} DUPLICATE` : 'no duplicates'],
      tone: dup ? 'err' : undefined,
    }
  },
  metrics(sim) {
    const L = sim.node<IdemNode>('API').d.ledger
    return { payments: sim.node('C').d.n, charges: L.length, dup: L.length - new Set(L.map((c) => c.pay)).size }
  },
  tables(sim) {
    const L = sim.node<IdemNode>('API').d.ledger
    const seen = new Map<number, number>()
    const rows: string[][] = []
    const tones: ('err' | undefined)[] = []
    L.forEach((c, i) => {
      const k = (seen.get(c.pay) ?? 0) + 1
      seen.set(c.pay, k)
      rows.push([`#${i + 1}`, `payment ${c.pay}`, c.key, `attempt ${c.attempt}`, `t=${c.t}`, k > 1 ? '✗ DUPLICATE' : '✓'])
      tones.push(k > 1 ? 'err' : undefined)
    })
    return [{ title: 'Ledger (money actually taken; latest 8)', head: ['txn', 'payment', 'idempotency key', 'attempt', 'at', ''], rows: rows.slice(-8), tones: tones.slice(-8) }]
  },
  banner(sim) {
    const m = idempotency.metrics!(sim)
    if (m.dup) return { tone: 'err', text: `${m.dup} double charge(s): the client retried a request that had actually succeeded.` }
    return sim.opt('key')
      ? { tone: 'ok', text: 'Idempotency key on: retries reuse the key, the server stores the result and replays it.' }
      : { tone: 'info', text: 'No idempotency key: the server cannot tell a retry from a new payment.' }
  },
  buttons: () => [
    { id: 'pay', label: 'Client: pay $10' },
    { id: 'drop', label: 'Lose the next response' },
    { id: 'slow', label: 'Make the next charge slow' },
    { id: 'workload', arg: 'off', label: 'Pause auto payments' },
    { id: 'workload', arg: 'on', label: 'Resume auto payments' },
  ],
}

// ===========================================================================
// Distributed lock: leases, pauses, clock jumps, fencing tokens.
// (M. Kleppmann, "How to do distributed locking", 2016.)
// ===========================================================================
export interface LockNode {
  // lock service
  holder: string | null
  token: number
  expires: number
  counter: number
  // client
  state: 'idle' | 'acquiring' | 'holding' | 'writing'
  my: number
  leaseEnd: number
  sentAt: number
  n: number
  // storage
  writes: { client: string; token: number; t: number; ok: boolean; why?: string }[]
  maxToken: number
}
const LOCK_CLIENTS = ['C1', 'C2']

function lockAcquire(sim: Sim, c: SimNode<LockNode>) {
  c.d.state = 'acquiring'
  c.d.sentAt = sim.now(c.id)
  sim.send(c.id, 'Lock', 'Acquire', {}, { label: 'acquire' })
  sim.setTimer(c.id, 'acq', 25, () => lockAcquire(sim, c))
}
function lockLoop(sim: Sim, c: SimNode<LockNode>, delay: number) {
  sim.setTimer(c.id, 'loop', delay, () => {
    if (c.d.state === 'idle' && workloadOn(sim)) lockAcquire(sim, c)
    else lockLoop(sim, c, 5)
  })
}

export const distLock: Experiment<LockNode> = {
  layout: () => [
    { id: 'Lock', name: 'Lock service', kind: 'lock', x: 50, y: 14 },
    { id: 'C1', name: 'C1', kind: 'client', x: 14, y: 52 },
    { id: 'C2', name: 'C2', kind: 'client', x: 86, y: 52 },
    { id: 'Store', name: 'Storage', kind: 'storage', x: 50, y: 86 },
  ],
  init: () => ({ holder: null, token: 0, expires: 0, counter: 33, state: 'idle', my: 0, leaseEnd: 0, sentAt: 0, n: 0, writes: [], maxToken: 0 }),
  persist: (d) => ({ counter: d.counter, writes: d.writes, maxToken: d.maxToken }),
  start(sim) {
    sim.g.workload = true
    lockLoop(sim, sim.node('C1'), 2)
    lockLoop(sim, sim.node('C2'), 5)
  },
  onRestart(sim, n) {
    if (n.kind === 'client') lockLoop(sim, n, 3)
  },
  onAction(sim, a) {
    if (a.id === 'workload') return toggleWorkload(sim, a.arg === 'on')
    if (a.id === 'gc' && a.arg) {
      ;(sim.g.gc ??= {})[a.arg] = true
      sim.emit(`Armed: ${a.arg} will hit a 40-tick GC pause right after checking its lease, just before writing`, 'fault')
    }
    if (a.id === 'jump') sim.apply({ t: sim.t, kind: 'skew', node: 'Lock', skew: sim.node('Lock').skew + 25 })
  },
  tick(sim) {
    const believers = LOCK_CLIENTS.filter((c) => {
      const n = sim.node<LockNode>(c)
      return n.up && (n.d.state === 'holding' || n.d.state === 'writing')
    })
    if (believers.length > 1) {
      if (!sim.g.both) sim.emit(`Two clients believe they hold the lock: ${believers.join(' and ')}`, 'err')
      sim.g.both = true
      sim.g.bothTicks = (sim.g.bothTicks ?? 0) + 1
    } else sim.g.both = false
  },
  onMsg(sim, me, m) {
    const b = m.body
    if (me.id === 'Lock') {
      const now = sim.now('Lock')
      if (m.type === 'Acquire') {
        if (me.d.holder && me.d.holder !== m.from && now < me.d.expires) {
          sim.send('Lock', m.from, 'Busy', {}, { label: 'busy' })
          return
        }
        if (me.d.holder && me.d.holder !== m.from) sim.emit(`Lock service: ${me.d.holder}'s lease expired (by the lock service's clock) → granting to ${m.from}`, 'warn', 'Lock')
        me.d.holder = m.from
        me.d.token = ++me.d.counter
        me.d.expires = now + sim.opt<number>('ttl')
        sim.send('Lock', m.from, 'Granted', { token: me.d.token, ttl: sim.opt<number>('ttl') }, { label: `granted, token ${me.d.token}` })
      } else if (m.type === 'Release') {
        if (me.d.holder === m.from && me.d.token === b.token) me.d.holder = null
      }
      return
    }
    if (me.id === 'Store') {
      if (m.type !== 'Write') return
      const fencing = !!sim.opt('fencing')
      if (fencing && b.token < me.d.maxToken) {
        me.d.writes.push({ client: m.from, token: b.token, t: sim.t, ok: false, why: `token ${b.token} < ${me.d.maxToken}` })
        sim.emit(`Storage REJECTS ${m.from}'s write: token ${b.token} is older than ${me.d.maxToken} (fencing)`, 'ok', 'Store')
        sim.send('Store', m.from, 'WriteRes', { ok: false }, { label: 'rejected' })
        return
      }
      const stale = b.token < me.d.maxToken
      me.d.writes.push({ client: m.from, token: b.token, t: sim.t, ok: true, why: stale ? 'stale holder!' : undefined })
      me.d.maxToken = Math.max(me.d.maxToken, b.token)
      if (stale) sim.emit(`CORRUPTION: ${m.from} wrote with old token ${b.token} after token ${me.d.maxToken} — it overwrote the newer holder's data`, 'err', 'Store')
      else sim.emit(`Storage accepts ${m.from}'s write (token ${b.token})`, 'info', 'Store')
      sim.send('Store', m.from, 'WriteRes', { ok: true }, { label: 'ok' })
      return
    }
    // clients
    switch (m.type) {
      case 'Busy':
        sim.clearTimer(me.id, 'acq')
        me.d.state = 'idle'
        lockLoop(sim, me, 6)
        break
      case 'Granted': {
        if (me.d.state !== 'acquiring') return
        sim.clearTimer(me.id, 'acq')
        me.d.state = 'holding'
        me.d.my = b.token
        // Conservative: the lease is counted from when the request was SENT.
        me.d.leaseEnd = me.d.sentAt + b.ttl
        sim.emit(`${me.name} holds the lock (token ${b.token}); by its own clock the lease ends at ${me.d.leaseEnd}`, 'info', me.id)
        sim.setTimer(me.id, 'work', sim.opt<number>('work'), () => {
          if (sim.now(me.id) >= me.d.leaseEnd - 2) {
            sim.emit(`${me.name}: lease (almost) expired before writing — abandons the work`, 'warn', me.id)
            me.d.state = 'idle'
            lockLoop(sim, me, 4)
            return
          }
          sim.emit(`${me.name} checks its lease: still valid → about to write`, 'info', me.id)
          if (sim.g.gc?.[me.id]) {
            sim.g.gc[me.id] = false
            me.pausedUntil = sim.t + 40
            sim.emit(`${me.name}: stop-the-world GC pause for 40 ticks — between the lease check and the write`, 'fault', me.id)
          }
          sim.setTimer(me.id, 'write', 1, () => {
            me.d.state = 'writing'
            sim.send(me.id, 'Store', 'Write', { token: me.d.my }, { label: `write (token ${me.d.my})` })
          })
        })
        break
      }
      case 'WriteRes':
        sim.send(me.id, 'Lock', 'Release', { token: me.d.my }, { label: 'release' })
        me.d.state = 'idle'
        lockLoop(sim, me, sim.int(4, 10))
        break
    }
  },
  view(sim, n) {
    if (n.id === 'Lock') {
      const now = sim.now('Lock')
      const live = n.d.holder && now < n.d.expires
      return { role: 'Lock service', badge: `token ${n.d.counter}`, lines: [live ? `held by ${n.d.holder}` : 'free', live ? `expires in ${n.d.expires - now}` : '', `clock ${now}`].filter(Boolean) }
    }
    if (n.id === 'Store') {
      const bad = n.d.writes.filter((w: LockNode['writes'][0]) => w.ok && w.why).length
      return { role: 'Storage', badge: `max ${n.d.maxToken}`, lines: [`highest token seen ${n.d.maxToken}`, `${n.d.writes.length} writes`, bad ? `${bad} CORRUPT` : 'consistent'], tone: bad ? 'err' : undefined }
    }
    const holds = n.d.state === 'holding' || n.d.state === 'writing'
    return {
      role: holds ? 'Holder (thinks)' : 'Client',
      badge: holds ? `token ${n.d.my}` : n.d.state,
      lines: holds ? [`lease left ${Math.max(0, n.d.leaseEnd - sim.now(n.id))} (own clock)`] : [],
      tone: holds && sim.g.both ? 'err' : undefined,
    }
  },
  metrics(sim) {
    const w = sim.node<LockNode>('Store').d.writes
    return { corrupt: w.filter((x) => x.ok && x.why).length, rejected: w.filter((x) => !x.ok).length, both: sim.g.both ? 1 : 0 }
  },
  tables(sim) {
    const w = sim.node<LockNode>('Store').d.writes.slice(-8)
    const t: Table = {
      title: 'Writes seen by storage (latest 8)',
      head: ['at', 'client', 'token', 'result'],
      rows: w.map((x) => [`t=${x.t}`, x.client, String(x.token), x.ok ? (x.why ? '✗ accepted — STALE holder' : '✓ accepted') : `✓ rejected (${x.why})`]),
      tones: w.map((x) => (x.ok && x.why ? 'err' : !x.ok ? 'ok' : undefined)),
    }
    return [t]
  },
  banner(sim) {
    const m = distLock.metrics!(sim)
    if (m.both) return { tone: 'err', text: 'Right now two clients believe they hold the lock. A lease alone cannot prevent this; only the storage can refuse the stale one.' }
    if (m.corrupt) return { tone: 'err', text: `${m.corrupt} write(s) from a client whose lease had expired were accepted: data corrupted. Turn on fencing tokens.` }
    return { tone: 'info', text: sim.opt('fencing') ? 'Fencing on: the storage remembers the highest token and rejects older ones.' : 'Fencing off: the storage accepts any write from anyone who once held the lock.' }
  },
  buttons: () => [
    { id: 'gc', arg: 'C1', label: 'GC pause C1 before its next write' },
    { id: 'gc', arg: 'C2', label: 'GC pause C2 before its next write' },
    { id: 'jump', label: 'Lock service clock jumps +25' },
  ],
}

// ===========================================================================
// Backpressure (aggregate model)
// ===========================================================================
interface BpState {
  q: number[]
  throttled: number
  blockedNow: boolean
  consAcc: number
  produced: number
  dropped: number
  shed: number
  done: number
  lat: number[]
  rate: number
  spikeUntil: number
  stallUntil: number
}
const bp = (sim: Sim): BpState => sim.g.bp

export const backpressure: Experiment<Record<string, never>> = {
  layout: () => [
    { id: 'Prod', name: 'Producer', kind: 'producer', x: 12, y: 50, fixed: true },
    { id: 'Q', name: 'Queue', kind: 'queue', x: 50, y: 50, fixed: true },
    { id: 'Cons', name: 'Consumer', kind: 'consumer', x: 88, y: 50 },
  ],
  init: () => ({}),
  start(sim) {
    sim.g.bp = { q: [], throttled: 0, blockedNow: false, consAcc: 0, produced: 0, dropped: 0, shed: 0, done: 0, lat: [], rate: sim.opt<number>('rate'), spikeUntil: -1, stallUntil: -1 } satisfies BpState
  },
  onMsg() {},
  onAction(sim, a) {
    const s = bp(sim)
    if (a.id === 'spike') {
      s.spikeUntil = sim.t + 40
      sim.emit('Traffic spike: producer rate ×2 for 40 ticks', 'fault')
    }
    if (a.id === 'stall') {
      s.stallUntil = sim.t + 40
      sim.emit('Consumer stalls for 40 ticks (slow dependency)', 'fault', 'Cons')
    }
  },
  tick(sim) {
    const s = bp(sim)
    const policy = sim.opt<string>('policy')
    const cap = sim.opt<number>('cap')
    const service = sim.opt<number>('service')
    const deadline = sim.opt<number>('deadline')
    const rate = s.rate * (sim.t < s.spikeUntil ? 2 : 1)
    s.blockedNow = false
    const k = Math.floor(rate) + (sim.rand() < rate - Math.floor(rate) ? 1 : 0)
    for (let i = 0; i < k; i++) {
      s.produced++
      if (policy === 'unbounded') s.q.push(sim.t)
      else if (policy === 'block') {
        // The producer's send blocks: it cannot produce more until there is room,
        // so the work is simply not produced now (the slowdown reaches its callers).
        if (s.q.length >= cap) {
          s.throttled++
          s.blockedNow = true
        } else s.q.push(sim.t)
      } else if (policy === 'drop') {
        if (s.q.length >= cap) s.dropped++
        else s.q.push(sim.t)
      } else {
        if (s.q.length / service > deadline || s.q.length >= cap * 4) s.shed++
        else s.q.push(sim.t)
      }
    }
    const cons = sim.node('Cons')
    const working = cons.up && cons.pausedUntil <= sim.t && sim.t >= s.stallUntil
    const lat: number[] = []
    if (working) {
      s.consAcc += service
      while (s.consAcc >= 1 && s.q.length) {
        lat.push(sim.t - s.q.shift()!)
        s.consAcc -= 1
        s.done++
      }
      if (!s.q.length) s.consAcc = Math.min(s.consAcc, 1)
    }
    s.lat.push(...lat)
    if (s.lat.length > 30) s.lat = s.lat.slice(-30)
    sim.g.lastLat = lat.length ? Math.max(...lat) : (sim.g.lastLat ?? 0)
  },
  view(sim, n) {
    const s = bp(sim)
    const policy = sim.opt<string>('policy')
    const cap = sim.opt<number>('cap')
    if (n.id === 'Prod') {
      const rate = s.rate * (sim.t < s.spikeUntil ? 2 : 1)
      return { role: 'Producer', badge: `${rate}/tick`, lines: policy === 'block' ? [s.blockedNow ? 'BLOCKED (queue full)' : 'not blocked', `${s.throttled} not produced`] : [], tone: s.blockedNow ? 'warn' : undefined }
    }
    if (n.id === 'Q') {
      const bounded = policy !== 'unbounded'
      return {
        role: bounded ? 'Bounded queue' : 'Unbounded queue',
        badge: `${s.q.length}${bounded && policy !== 'shed' ? '/' + cap : ''} items`,
        lines: [`memory ≈ ${s.q.length} KB`, policy === 'drop' ? `dropped ${s.dropped}` : policy === 'shed' ? `shed ${s.shed}` : ''].filter(Boolean),
        tone: !bounded && s.q.length > 100 ? 'err' : undefined,
      }
    }
    const stalled = sim.t < s.stallUntil
    return { role: 'Consumer', badge: `${sim.opt('service')}/tick`, lines: [stalled ? 'STALLED' : 'working', `done ${s.done}`], tone: stalled ? 'warn' : undefined }
  },
  edges(sim) {
    const s = bp(sim)
    const rate = s.rate * (sim.t < s.spikeUntil ? 2 : 1)
    return [
      { from: 'Prod', to: 'Q', label: `${rate}/tick` },
      { from: 'Q', to: 'Cons', label: `≤ ${sim.opt('service')}/tick` },
    ]
  },
  metrics(sim) {
    const s = bp(sim)
    const avg = s.lat.length ? s.lat.reduce((a, b) => a + b, 0) / s.lat.length : 0
    return { queue: s.q.length, throttled: s.throttled, latency: Math.round(avg), dropped: s.dropped, shed: s.shed, mem: s.q.length }
  },
  banner(sim) {
    const s = bp(sim)
    const p = sim.opt<string>('policy')
    if (p === 'unbounded' && s.q.length > 60) return { tone: 'err', text: `Unbounded queue: ${s.q.length} items and growing. Nothing is rejected, but latency and memory grow without limit until the process runs out of memory.` }
    if (p === 'block' && s.throttled) return { tone: 'warn', text: `Backpressure: whenever the queue is full the producer blocks, so it can only go as fast as the consumer (${s.throttled} items not produced on time). The slowdown propagates to whoever feeds the producer.` }
    if (p === 'drop' && s.dropped) return { tone: 'warn', text: `Bounded queue drops new items when full (${s.dropped} dropped so far). Latency stays bounded; the loss is explicit.` }
    if (p === 'shed' && s.shed) return { tone: 'warn', text: `Load shedding: ${s.shed} requests rejected fast because they could not finish within the deadline. Accepted work stays fast.` }
    return { tone: 'info', text: 'Producer rate vs consumer capacity decides everything: if input > capacity for long, something must give.' }
  },
  buttons: () => [
    { id: 'spike', label: 'Traffic spike (×2 for 40 ticks)' },
    { id: 'stall', label: 'Consumer stalls (40 ticks)' },
  ],
}

// ===========================================================================
// Retries (aggregate model)
// ===========================================================================
interface Req {
  attempt: number
  deadline: number
  done: boolean
  abandoned: boolean
}
interface RtState {
  q: Req[]
  retryAt: Map<number, number[]>
  deadlines: Map<number, Req[]>
  acc: number
  tokens: number
  brownUntil: number
  offered: number[]
  good: number[]
  wasted: number[]
  retried: number[]
  failed: number
  succeeded: number
}
const rt = (sim: Sim): RtState => sim.g.rt
const RT_MAX = 5
const avg5 = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0)

export const retries: Experiment<Record<string, never>> = {
  layout: () => [
    { id: 'Cl', name: 'Clients', kind: 'client', x: 15, y: 50, fixed: true },
    { id: 'Srv', name: 'Server', kind: 'server', x: 80, y: 50 },
  ],
  init: () => ({}),
  start(sim) {
    sim.g.rt = { q: [], retryAt: new Map(), deadlines: new Map(), acc: 0, tokens: 10, brownUntil: -1, offered: [], good: [], wasted: [], retried: [], failed: 0, succeeded: 0 } satisfies RtState
  },
  onMsg() {},
  onAction(sim, a) {
    if (a.id === 'brownout') {
      rt(sim).brownUntil = sim.t + 25
      sim.emit('Server brownout: capacity drops to 20% for 25 ticks (e.g. a slow database)', 'fault', 'Srv')
    }
  },
  tick(sim) {
    const s = rt(sim)
    const policy = sim.opt<string>('policy')
    const lambda = sim.opt<number>('load')
    const capBase = sim.opt<number>('capacity')
    const timeout = 10
    const srv = sim.node('Srv')
    const cap = !srv.up || srv.pausedUntil > sim.t ? 0 : sim.t < s.brownUntil ? capBase * 0.2 : capBase
    let offered = 0
    let retried = 0
    const enqueue = (r: Req) => {
      offered++
      s.q.push(r)
      const list = s.deadlines.get(r.deadline) ?? []
      list.push(r)
      s.deadlines.set(r.deadline, list)
    }
    // 1. new requests
    const k = Math.floor(lambda) + (sim.rand() < lambda - Math.floor(lambda) ? 1 : 0)
    for (let i = 0; i < k; i++) {
      enqueue({ attempt: 1, deadline: sim.t + timeout, done: false, abandoned: false })
      s.tokens = Math.min(20, s.tokens + 0.1)
    }
    // 2. retries due now
    for (const attempt of s.retryAt.get(sim.t) ?? []) {
      retried++
      enqueue({ attempt, deadline: sim.t + timeout, done: false, abandoned: false })
    }
    s.retryAt.delete(sim.t)
    // 3. server works through its FIFO queue (it cannot know a client gave up)
    s.acc += cap
    let good = 0
    let wasted = 0
    while (s.acc >= 1 && s.q.length) {
      const r = s.q.shift()!
      s.acc -= 1
      if (r.abandoned) wasted++
      else {
        r.done = true
        good++
        s.succeeded++
      }
    }
    if (!s.q.length) s.acc = Math.min(s.acc, 1)
    // 4. client timeouts → retry decision
    for (const r of s.deadlines.get(sim.t) ?? []) {
      if (r.done) continue
      r.abandoned = true
      let retry = policy !== 'none' && r.attempt < RT_MAX
      if (retry && policy === 'budget') {
        if (s.tokens >= 1) s.tokens -= 1
        else retry = false
      }
      if (!retry) {
        s.failed++
        continue
      }
      let delay = 1
      if (policy === 'backoff' || policy === 'budget') delay = Math.max(1, Math.floor(sim.rand() * Math.min(64, 4 * 2 ** (r.attempt - 1))))
      const at = sim.t + delay
      const list = s.retryAt.get(at) ?? []
      list.push(r.attempt + 1)
      s.retryAt.set(at, list)
    }
    s.deadlines.delete(sim.t)
    for (const [arr, v] of [
      [s.offered, offered],
      [s.good, good],
      [s.wasted, wasted],
      [s.retried, retried],
    ] as const) {
      arr.push(v)
      if (arr.length > 5) arr.shift()
    }
  },
  view(sim, n) {
    const s = rt(sim)
    if (n.id === 'Cl') return { role: 'Clients', badge: `${sim.opt('load')}/tick new`, lines: [`retrying ${Math.round(avg5(s.retried) * 10) / 10}/tick`, `failed ${s.failed}`] }
    const brown = sim.t < s.brownUntil
    return {
      role: 'Server',
      badge: `cap ${brown ? sim.opt<number>('capacity') * 0.2 : sim.opt('capacity')}/tick`,
      lines: [`queue ${s.q.length}`, brown ? 'BROWNOUT' : s.q.length > 40 ? 'OVERLOADED' : 'healthy'],
      tone: brown || s.q.length > 40 ? 'err' : undefined,
    }
  },
  edges(sim) {
    const s = rt(sim)
    return [
      { from: 'Cl', to: 'Srv', label: `offered ${avg5(s.offered).toFixed(1)}/tick` },
      { from: 'Srv', to: 'Cl', label: `useful ${avg5(s.good).toFixed(1)}/tick` },
    ]
  },
  metrics(sim) {
    const s = rt(sim)
    return {
      offered: Math.round(avg5(s.offered) * 10) / 10,
      goodput: Math.round(avg5(s.good) * 10) / 10,
      wasted: Math.round(avg5(s.wasted) * 10) / 10,
      queue: s.q.length,
      failed: s.failed,
      succeeded: s.succeeded,
    }
  },
  banner(sim) {
    const s = rt(sim)
    if (sim.t < s.brownUntil) return { tone: 'warn', text: 'Brownout in progress: requests time out and clients start retrying.' }
    if (s.brownUntil > 0 && s.q.length > 40) return { tone: 'err', text: 'The brownout is OVER, but the server is still overloaded: retries keep offered load above capacity and it mostly serves requests whose clients already gave up (a retry storm / metastable failure).' }
    if (s.brownUntil > 0) return { tone: 'ok', text: 'Recovered: the queue drained after the brownout.' }
    return { tone: 'info', text: 'Steady state: offered load is below capacity. Inject a brownout to see how each retry policy behaves.' }
  },
  buttons: () => [{ id: 'brownout', label: 'Server brownout (25 ticks at 20%)' }],
}
