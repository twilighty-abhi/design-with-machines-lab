/**
 * Replicated single-register experiments: CAP, eventual consistency, strong
 * consistency, leader-follower replication, quorums. Every experiment stores
 * one register `x`; versions make staleness checkable.
 */
import { idsOf, majority, ring, type Experiment, type Msg, type NodeDef, type Op, type Sim, type SimNode, type Table } from './engine.ts'
import { handleReply, reply, request, short, toggleWorkload, workloadOn } from './common.ts'

const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G']

function workloadAction(sim: Sim, a: { id: string; arg?: string }) {
  if (a.id === 'workload') {
    toggleWorkload(sim, a.arg === 'on')
    return true
  }
  return false
}
const workloadButtons = [
  { id: 'workload', arg: 'off', label: 'Pause client workload', help: 'Stop automatic client requests (a quiet period)' },
  { id: 'workload', arg: 'on', label: 'Resume client workload' },
]

/** Schedule a client's next automatic op (keeps ticking while the workload is paused). */
function loop(sim: Sim, client: string, lo: number, hi: number, fn: () => void) {
  sim.setTimer(client, 'loop', sim.int(lo, hi), () => {
    const c = sim.node(client)
    if (workloadOn(sim) && !c.d.busy) fn()
    loop(sim, client, lo, hi, fn)
  })
}

// ===========================================================================
// CAP — 3+ replicas, two clients on opposite sides; CP (majority quorum) vs AP
// (accept locally, replicate asynchronously, reconcile with LWW or siblings).
// ===========================================================================

type VV = Record<string, number>
interface Sib {
  val: string
  vv: VV
  ts: number
  node: string
}
const vvStr = (vv: VV) =>
  Object.keys(vv)
    .sort()
    .map((k) => `${k}${vv[k]}`)
    .join(',')
function dominates(a: VV, b: VV) {
  let strict = false
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const x = a[k] ?? 0
    const y = b[k] ?? 0
    if (x < y) return false
    if (x > y) strict = true
  }
  return strict
}

interface CapNode {
  // AP
  sibs: Sib[]
  // CP: register with (ver, by) ordering
  reg: { val: string; ver: number; by: string }
  pend: Record<number, { kind: 'w' | 'r'; phase: 'q' | 'w'; acks: Set<string>; best: { val: string; ver: number; by: string }; val?: string; req: any }>
  // client
  busy: boolean
  n: number
  home: string
  ok: number
  fail: number
}
const regGt = (a: { ver: number; by: string }, b: { ver: number; by: string }) => a.ver > b.ver || (a.ver === b.ver && a.by > b.by)

function capMerge(sim: Sim, me: SimNode<CapNode>, incoming: Sib[]) {
  const all = [...me.d.sibs]
  for (const s of incoming) if (!all.some((x) => vvStr(x.vv) === vvStr(s.vv))) all.push(s)
  let keep = all.filter((s) => !all.some((o) => o !== s && dominates(o.vv, s.vv)))
  if (keep.length > 1 && sim.opt('resolve') === 'lww') {
    keep.sort((a, b) => b.ts - a.ts || (b.node > a.node ? 1 : -1))
    const lost: Set<string> = (sim.g.lwwLost ??= new Set())
    for (const s of keep.slice(1)) {
      if (!lost.has(s.val)) {
        lost.add(s.val)
        sim.emit(`LWW at ${me.name}: kept "${keep[0].val}" (ts ${keep[0].ts}), silently discarded concurrent write "${s.val}" (ts ${s.ts}) that was already acknowledged`, 'err', me.id)
      }
    }
    keep = [keep[0]]
  } else if (keep.length > 1 && me.d.sibs.length < 2) {
    sim.emit(`${me.name} detected a conflict: concurrent writes ${keep.map((s) => `"${s.val}"`).join(' and ')} kept as siblings`, 'warn', me.id)
  }
  me.d.sibs = keep
}

function capPeers(sim: Sim, me: string) {
  return idsOf(sim, 'replica').filter((x) => x !== me)
}

function capFinish(sim: Sim, me: SimNode<CapNode>, pid: number, ok: boolean, text: string) {
  const p = me.d.pend[pid]
  if (!p) return
  delete me.d.pend[pid]
  sim.clearTimer(me.id, 'cp' + pid)
  reply(sim, me.id, p.req, { ok, text }, ok ? 'OK' : 'ERR')
}

export const cap: Experiment<CapNode> = {
  layout(cfg) {
    const n = Math.min(5, Math.max(3, cfg.nodes))
    const pos = ring(n, 50, 50, 26)
    const reps: NodeDef[] = pos.map((p, i) => ({ id: LETTERS[i], name: LETTERS[i], kind: 'replica', ...p }))
    return [
      ...reps,
      { id: 'P1', name: 'Client 1', kind: 'client', x: 8, y: 18, fixed: true, home: 'A' },
      { id: 'P2', name: 'Client 2', kind: 'client', x: 92, y: 88, fixed: true, home: LETTERS[n - 1] },
    ]
  },
  init(node, cfg) {
    const n = Math.min(5, Math.max(3, cfg.nodes))
    return {
      sibs: [{ val: 'init', vv: {}, ts: 0, node: '-' }],
      reg: { val: 'init', ver: 0, by: '-' },
      pend: {},
      busy: false,
      n: 0,
      home: node.id === 'P1' ? 'A' : LETTERS[n - 1],
      ok: 0,
      fail: 0,
    }
  },
  persist: (d) => ({ sibs: d.sibs, reg: d.reg }),
  start(sim) {
    sim.g.workload = sim.opt('auto') !== false
    sim.g.__onTimeout = (_s: Sim, cl: string) => {
      const d = sim.node(cl).d
      d.busy = false
      d.fail++
    }
    for (const c of ['P1', 'P2']) loop(sim, c, 9, 15, () => capClientOp(sim, c, sim.node(c).d.n % 2 === 0 ? 'w' : 'r'))
    if (sim.opt('mode') === 'AP') {
      for (const r of idsOf(sim, 'replica')) capGossip(sim, r)
    }
  },
  onAction(sim, a) {
    if (workloadAction(sim, a)) return
    const [c, k] = (a.arg ?? '').split(':')
    if (a.id === 'op' && (c === 'P1' || c === 'P2')) capClientOp(sim, c, k === 'w' ? 'w' : 'r', true)
  },
  onMsg(sim, me, m) {
    if (me.kind === 'client') {
      handleReply(sim, m)
      return
    }
    const ap = sim.opt('mode') === 'AP'
    const b = m.body
    if (ap) {
      if (m.type === 'Write') {
        const vv: VV = {}
        for (const s of me.d.sibs) for (const k in s.vv) vv[k] = Math.max(vv[k] ?? 0, s.vv[k])
        vv[me.id] = (vv[me.id] ?? 0) + 1
        const sib: Sib = { val: b.val, vv, ts: sim.now(me.id), node: me.id }
        me.d.sibs = [sib]
        reply(sim, me.id, b, { ok: true, text: `stored "${b.val}" locally` }, 'OK')
        for (const p of capPeers(sim, me.id)) sim.send(me.id, p, 'Repl', { sibs: [sib] }, { label: 'repl' })
      } else if (m.type === 'Read') {
        const vals = me.d.sibs.map((s) => s.val)
        reply(sim, me.id, b, { ok: true, text: vals.length > 1 ? `conflict: {${vals.join(' | ')}}` : vals[0] }, 'value')
      } else if (m.type === 'Repl' || m.type === 'Sync') {
        capMerge(sim, me, b.sibs)
      }
      return
    }
    // CP: two-phase majority quorum (ABD-style).
    switch (m.type) {
      case 'Write':
      case 'Read': {
        const pid = (sim.g.pid = (sim.g.pid ?? 0) + 1)
        me.d.pend[pid] = { kind: m.type === 'Write' ? 'w' : 'r', phase: 'q', acks: new Set([me.id]), best: { ...me.d.reg }, val: b.val, req: b }
        for (const p of capPeers(sim, me.id)) sim.send(me.id, p, 'Query', { pid }, { label: 'query' })
        sim.setTimer(me.id, 'cp' + pid, 18, () => {
          sim.emit(`${me.name}: no majority reachable, refusing ${m.type === 'Write' ? 'write' : 'read'} (unavailable)`, 'warn', me.id)
          capFinish(sim, me, pid, false, 'unavailable: no majority')
        })
        break
      }
      case 'Query':
        sim.send(me.id, m.from, 'QueryAck', { pid: b.pid, reg: me.d.reg }, { label: 'ver' })
        break
      case 'Store':
        if (regGt(b.reg, me.d.reg)) me.d.reg = b.reg
        sim.send(me.id, m.from, 'StoreAck', { pid: b.pid }, { label: 'ack' })
        break
      case 'QueryAck':
      case 'StoreAck': {
        const p = me.d.pend[b.pid]
        if (!p) return
        if (m.type === 'QueryAck' && p.phase === 'q') {
          p.acks.add(m.from)
          if (regGt(b.reg, p.best)) p.best = b.reg
        } else if (m.type === 'StoreAck' && p.phase === 'w') p.acks.add(m.from)
        else return
        const total = idsOf(sim, 'replica').length
        if (p.acks.size < majority(total)) return
        if (p.phase === 'q' && p.kind === 'r') return capFinish(sim, me, b.pid, true, p.best.val)
        if (p.phase === 'q') {
          const reg = { val: p.val!, ver: p.best.ver + 1, by: me.id }
          if (regGt(reg, me.d.reg)) me.d.reg = reg
          p.phase = 'w'
          p.acks = new Set([me.id])
          p.best = reg
          for (const q of capPeers(sim, me.id)) sim.send(me.id, q, 'Store', { pid: b.pid, reg }, { label: `store v${reg.ver}` })
          return
        }
        capFinish(sim, me, b.pid, true, `stored "${p.val}" on a majority (v${p.best.ver})`)
      }
    }
  },
  view(sim, n) {
    if (n.kind === 'client') return { role: 'Client', badge: `→ ${n.d.home}`, lines: [`ok ${n.d.ok} · failed ${n.d.fail}`] }
    if (sim.opt('mode') === 'AP') {
      const s = n.d.sibs
      return {
        role: 'Replica',
        badge: s.length > 1 ? `${s.length} siblings` : undefined,
        lines: s.map((x) => `x = ${short(x.val, 14)}`).concat(s.length === 1 && s[0].ts ? [`ts ${s[0].ts}`] : []),
        tone: s.length > 1 ? 'warn' : undefined,
      }
    }
    return { role: 'Replica', badge: `v${n.d.reg.ver}`, lines: [`x = ${short(n.d.reg.val, 14)}`] }
  },
  metrics(sim) {
    const c = ['P1', 'P2'].map((id) => sim.node(id).d)
    return { ok: c[0].ok + c[1].ok, fail: c[0].fail + c[1].fail, lwwLost: sim.g.lwwLost?.size ?? 0 }
  },
  banner(sim) {
    const reps = sim.nodes.filter((n) => n.kind === 'replica' && n.up)
    const vals = new Set(reps.map((r) => (sim.opt('mode') === 'AP' ? r.d.sibs.map((s: Sib) => s.val).join('|') : r.d.reg.val)))
    const ap = sim.opt('mode') === 'AP'
    if (sim.groups) {
      return ap
        ? { tone: 'warn', text: vals.size > 1 ? 'AP during a partition: both sides keep accepting writes — the replicas have DIVERGED.' : 'AP during a partition: every side stays available; values will diverge on the next write.' }
        : { tone: 'warn', text: 'CP during a partition: only a side with a majority can read or write; clients on the minority side get errors (unavailable).' }
    }
    if (vals.size > 1)
      return ap
        ? { tone: 'info', text: 'Replicas currently disagree; replication / anti-entropy is converging them.' }
        : { tone: 'info', text: 'A replica outside the last write quorum lags behind — harmless in CP: every read consults a majority, which always includes the latest value.' }
    return { tone: 'ok', text: 'All live replicas agree.' }
  },
  buttons() {
    return [
      { id: 'op', arg: 'P1:w', label: 'Client 1: write' },
      { id: 'op', arg: 'P1:r', label: 'Client 1: read' },
      { id: 'op', arg: 'P2:w', label: 'Client 2: write' },
      { id: 'op', arg: 'P2:r', label: 'Client 2: read' },
      ...workloadButtons,
    ]
  },
}

function capGossip(sim: Sim, r: string) {
  sim.setTimer(r, 'gossip', 15, () => {
    const me = sim.node(r)
    for (const p of capPeers(sim, r)) sim.send(r, p, 'Sync', { sibs: me.d.sibs }, { label: 'sync' })
    capGossip(sim, r)
  })
}

function capClientOp(sim: Sim, c: string, kind: 'w' | 'r', manual = false) {
  const me = sim.node<CapNode>(c)
  if (me.d.busy && !manual) return
  me.d.n++
  const val = `${c === 'P1' ? 'c1' : 'c2'}-${Math.ceil(me.d.n / 2)}${manual ? 'm' : ''}`
  const op = sim.op(c, kind === 'w' ? 'write' : 'read', kind === 'w' ? `write x="${val}" → ${me.d.home}` : `read x ← ${me.d.home}`)
  me.d.busy = true
  request(sim, c, me.d.home, kind === 'w' ? 'Write' : 'Read', { val }, op, 30, (m) => {
    me.d.busy = false
    if (m.body.ok) me.d.ok++
    else me.d.fail++
    sim.finish(op, m.body.ok ? 'ok' : 'fail', m.body.text)
  }, kind === 'w' ? `write ${val}` : 'read')
}


// ===========================================================================
// Eventual consistency — leader + async followers with replication lag.
// ===========================================================================
interface EvNode {
  ver: number
  val: string
  busy: boolean
  lastW: number
  lastR: number
  n: number
  phase: number
}

function evRoute(sim: Sim): string {
  const p = sim.opt<string>('read')
  const reps = idsOf(sim, 'replica')
  if (p === 'leader') return 'L'
  if (p === 'sticky') return 'F1'
  return reps[sim.int(0, reps.length - 1)]
}

function evClient(sim: Sim, kind: 'w' | 'r', manualTarget?: string) {
  const c = sim.node<EvNode>('C')
  c.d.busy = true
  if (kind === 'w') {
    c.d.n++
    const val = `x${c.d.n}`
    const op = sim.op('C', 'write', `write ${val} → L`)
    request(sim, 'C', 'L', 'Write', { val }, op, 30, (m) => {
      c.d.busy = false
      c.d.lastW = Math.max(c.d.lastW, m.body.ver)
      sim.finish(op, 'ok', `acked as v${m.body.ver}`)
      c.d.phase = 1
    }, `write ${val}`)
  } else {
    const target = manualTarget ?? evRoute(sim)
    const minV = sim.opt('read') === 'token' ? c.d.lastW : 0
    const op = sim.op('C', 'read', `read x ← ${target}${minV ? ` (needs ≥ v${minV})` : ''}`)
    const lastW = c.d.lastW
    request(sim, 'C', target, 'Read', { minV }, op, 30, (m) => {
      c.d.busy = false
      const v = m.body.ver as number
      const from = m.from
      if (v < lastW) {
        sim.finish(op, 'stale', `v${v} from ${from}: read-your-writes VIOLATED (you wrote v${lastW})`)
        sim.g.ryw = (sim.g.ryw ?? 0) + 1
      } else if (v < c.d.lastR) {
        sim.finish(op, 'stale', `v${v} from ${from}: monotonic reads VIOLATED (saw v${c.d.lastR} before)`)
        sim.g.mono = (sim.g.mono ?? 0) + 1
      } else sim.finish(op, 'ok', `v${v} (${m.body.val}) from ${from}`)
      c.d.lastR = Math.max(c.d.lastR, v)
      c.d.phase = c.d.phase === 1 ? 2 : 0
    }, 'read')
  }
}

function evRepl(sim: Sim, to: string) {
  const L = sim.node<EvNode>('L')
  const lag = sim.opt<number>('lag')
  sim.send('L', to, 'Repl', { ver: L.d.ver, val: L.d.val }, { label: `v${L.d.ver}`, extra: lag + sim.int(0, Math.ceil(lag / 2)) })
}

export const eventual: Experiment<EvNode> = {
  layout(cfg) {
    const n = Math.min(5, Math.max(3, cfg.nodes))
    const nodes: NodeDef[] = [{ id: 'L', name: 'Leader', kind: 'replica', x: 50, y: 18 }]
    for (let i = 1; i < n; i++) nodes.push({ id: 'F' + i, name: 'F' + i, kind: 'replica', x: Math.round(18 + (64 * (i - 1)) / Math.max(1, n - 2)), y: 78 })
    nodes.push({ id: 'C', name: 'Client', kind: 'client', x: 8, y: 30, fixed: true, home: 'L' })
    return nodes
  },
  init: () => ({ ver: 0, val: '∅', busy: false, lastW: 0, lastR: 0, n: 0, phase: 0 }),
  persist: (d) => ({ ver: d.ver, val: d.val }),
  start(sim) {
    sim.g.workload = sim.opt('auto') !== false
    sim.g.__onTimeout = () => {
      sim.node('C').d.busy = false
    }
    loop(sim, 'C', 4, 6, () => evClient(sim, sim.node<EvNode>('C').d.phase === 0 ? 'w' : 'r'))
    const ae = () =>
      sim.setTimer('L', 'ae', 20, () => {
        for (const f of idsOf(sim, 'replica')) if (f !== 'L') evRepl(sim, f)
        ae()
      })
    ae()
  },
  onRestart(sim, n) {
    if (n.id === 'L') {
      const ae = () =>
        sim.setTimer('L', 'ae', 20, () => {
          for (const f of idsOf(sim, 'replica')) if (f !== 'L') evRepl(sim, f)
          ae()
        })
      ae()
    }
  },
  onAction(sim, a) {
    if (workloadAction(sim, a)) return
    if (a.id === 'write') evClient(sim, 'w')
    if (a.id === 'read') evClient(sim, 'r', a.arg)
  },
  onMsg(sim, me, m) {
    if (me.kind === 'client') return void handleReply(sim, m)
    const b = m.body
    if (m.type === 'Write' && me.id === 'L') {
      me.d.ver++
      me.d.val = b.val
      reply(sim, 'L', b, { ver: me.d.ver }, `ack v${me.d.ver}`)
      for (const f of idsOf(sim, 'replica')) if (f !== 'L') evRepl(sim, f)
    } else if (m.type === 'Repl') {
      if (b.ver > me.d.ver) {
        me.d.ver = b.ver
        me.d.val = b.val
      }
    } else if (m.type === 'Read') {
      if (b.minV > me.d.ver) {
        sim.emit(`${me.name} is behind (v${me.d.ver} < v${b.minV}): forwarding the read to the leader`, 'info', me.id)
        sim.send(me.id, 'L', 'Read', b, { label: 'fwd read' })
      } else reply(sim, me.id, b, { ver: me.d.ver, val: me.d.val }, `v${me.d.ver}`)
    }
  },
  view(sim, n) {
    if (n.kind === 'client') return { role: 'Client', lines: [`wrote ≤ v${n.d.lastW}`, `seen ≤ v${n.d.lastR}`] }
    const L = sim.node<EvNode>('L').d.ver
    const behind = L - n.d.ver
    return {
      role: n.id === 'L' ? 'Leader' : 'Follower',
      badge: `v${n.d.ver}`,
      lines: [`x = ${n.d.val}`, n.id === 'L' ? 'accepts writes' : behind > 0 ? `${behind} behind` : 'up to date'],
      tone: n.id !== 'L' && behind > 0 ? 'warn' : undefined,
    }
  },
  metrics(sim) {
    const L = sim.node<EvNode>('L').d.ver
    const out: Record<string, number> = { ryw: sim.g.ryw ?? 0, mono: sim.g.mono ?? 0 }
    for (const f of sim.nodes) if (f.kind === 'replica' && f.id !== 'L') out['lag' + f.id] = L - f.d.ver
    return out
  },
  banner(sim) {
    const reps = sim.nodes.filter((n) => n.kind === 'replica')
    const vs = new Set(reps.map((r) => r.d.ver))
    if (vs.size === 1) return { tone: 'ok', text: `Converged: every replica holds v${reps[0].d.ver}.` }
    return { tone: 'info', text: `Not converged yet: ${reps.map((r) => `${r.name} v${r.d.ver}`).join(', ')}. Pause the workload and watch them converge.` }
  },
  buttons(cfg) {
    const n = Math.min(5, Math.max(3, cfg.nodes))
    return [
      { id: 'write', label: 'Client: write' },
      { id: 'read', label: 'Client: read (policy)' },
      { id: 'read', arg: 'L', label: 'Read from leader' },
      ...Array.from({ length: n - 1 }, (_, i) => ({ id: 'read', arg: 'F' + (i + 1), label: `Read from F${i + 1}` })),
      ...workloadButtons,
    ]
  },
}

// ===========================================================================
// Strong consistency — fixed leader, majority-acknowledged log, ReadIndex reads.
// ===========================================================================
interface StNode {
  log: string[]
  commit: number
  match: Record<string, number>
  pendW: { idx: number; req: any; t: number }[]
  reads: Record<number, { acks: Set<string>; req: any; idx: number }>
  // client
  busy: boolean
  n: number
  lastW: number
  next: 'w' | 'r'
}

function stSend(sim: Sim, f: string) {
  const L = sim.node<StNode>('L')
  const from = (L.d.match[f] ?? 0) + 1
  sim.send('L', f, 'Append', { start: from, entries: L.d.log.slice(from - 1), commit: L.d.commit }, { label: L.d.log.length >= from ? `append ${from}..${L.d.log.length}` : 'heartbeat' })
}
function stAdvance(sim: Sim) {
  const L = sim.node<StNode>('L')
  const reps = idsOf(sim, 'replica')
  const need = majority(reps.length)
  for (let i = L.d.log.length; i > L.d.commit; i--) {
    const have = 1 + reps.filter((r) => r !== 'L' && (L.d.match[r] ?? 0) >= i).length
    if (have >= need) {
      L.d.commit = i
      break
    }
  }
  const fast = sim.opt('mode') === 'fast'
  L.d.pendW = L.d.pendW.filter((p) => {
    if (p.idx > L.d.commit) return true
    if (!fast) reply(sim, 'L', p.req, { ver: p.idx, text: `committed v${p.idx} on a majority` }, `ack v${p.idx}`)
    return false
  })
}
function stHeartbeat(sim: Sim) {
  sim.setTimer('L', 'hb', 6, () => {
    for (const f of idsOf(sim, 'replica')) if (f !== 'L') stSend(sim, f)
    stHeartbeat(sim)
  })
}
function stClient(sim: Sim, kind: 'w' | 'r') {
  const c = sim.node<StNode>('C')
  const fast = sim.opt('mode') === 'fast'
  c.d.busy = true
  if (kind === 'w') {
    c.d.n++
    const val = `x${c.d.n}`
    const op = sim.op('C', 'write', `write ${val}`)
    request(sim, 'C', 'L', 'Write', { val }, op, 45, (m) => {
      c.d.busy = false
      c.d.lastW = Math.max(c.d.lastW, m.body.ver)
      sim.finish(op, 'ok', m.body.text)
      sim.g.wlat = sim.t - op.start
    }, `write ${val}`)
  } else {
    const reps = idsOf(sim, 'replica')
    const target = fast ? reps[sim.int(0, reps.length - 1)] : 'L'
    const lastW = c.d.lastW
    const op = sim.op('C', 'read', `read ← ${target}`)
    request(sim, 'C', target, 'Read', {}, op, 45, (m) => {
      c.d.busy = false
      sim.g.rlat = sim.t - op.start
      if (m.body.ver < lastW) {
        sim.finish(op, 'stale', `v${m.body.ver} from ${m.from}: NOT linearizable (v${lastW} was already acknowledged)`)
        sim.g.stale = (sim.g.stale ?? 0) + 1
      } else sim.finish(op, 'ok', `v${m.body.ver} from ${m.from}`)
    }, 'read')
  }
}

export const strong: Experiment<StNode> = {
  layout(cfg) {
    const n = Math.min(5, Math.max(3, cfg.nodes))
    const pos = ring(n, 56, 50, 30)
    return [
      ...pos.map((p, i) => ({ id: i === 0 ? 'L' : 'F' + i, name: i === 0 ? 'Leader' : 'F' + i, kind: 'replica' as const, ...p })),
      { id: 'C', name: 'Client', kind: 'client', x: 8, y: 22, fixed: true, home: 'L' },
    ]
  },
  init: () => ({ log: [], commit: 0, match: {}, pendW: [], reads: {}, busy: false, n: 0, lastW: 0, next: 'w' }),
  persist: (d) => ({ log: d.log, commit: d.commit }),
  start(sim) {
    sim.g.workload = sim.opt('auto') !== false
    sim.g.__onTimeout = () => {
      sim.node('C').d.busy = false
    }
    loop(sim, 'C', 3, 6, () => {
      const c = sim.node<StNode>('C')
      stClient(sim, c.d.next)
      c.d.next = c.d.next === 'w' ? 'r' : 'w'
    })
    stHeartbeat(sim)
  },
  onRestart(sim, n) {
    if (n.id === 'L') stHeartbeat(sim)
  },
  onAction(sim, a) {
    if (workloadAction(sim, a)) return
    if (a.id === 'write') stClient(sim, 'w')
    if (a.id === 'read') stClient(sim, 'r')
  },
  onMsg(sim, me, m) {
    if (me.kind === 'client') return void handleReply(sim, m)
    const b = m.body
    const fast = sim.opt('mode') === 'fast'
    switch (m.type) {
      case 'Write': {
        me.d.log.push(b.val)
        const idx = me.d.log.length
        if (fast) reply(sim, 'L', b, { ver: idx, text: `acked v${idx} after the leader's local write only` }, `ack v${idx}`)
        me.d.pendW.push({ idx, req: b, t: sim.t })
        for (const f of idsOf(sim, 'replica')) if (f !== 'L') stSend(sim, f)
        stAdvance(sim)
        break
      }
      case 'Append': {
        if (b.start <= me.d.log.length + 1) {
          me.d.log = me.d.log.slice(0, b.start - 1).concat(b.entries)
        }
        me.d.commit = Math.min(b.commit, me.d.log.length)
        sim.send(me.id, 'L', 'AppendAck', { len: me.d.log.length, rid: b.rid }, { label: `ack ${me.d.log.length}` })
        break
      }
      case 'AppendAck': {
        me.d.match[m.from] = b.len
        stAdvance(sim)
        if (b.rid !== undefined) {
          const r = me.d.reads[b.rid]
          if (r) {
            r.acks.add(m.from)
            if (r.acks.size >= majority(idsOf(sim, 'replica').length)) {
              delete me.d.reads[b.rid]
              reply(sim, 'L', r.req, { ver: r.idx }, `v${r.idx}`)
            }
          }
        }
        break
      }
      case 'Read': {
        if (fast || me.id !== 'L') {
          reply(sim, me.id, b, { ver: me.d.log.length }, `v${me.d.log.length}`)
          break
        }
        // ReadIndex: remember the commit index, confirm leadership with a majority round.
        const rid = (sim.g.readId = (sim.g.readId ?? 0) + 1)
        me.d.reads[rid] = { acks: new Set(['L']), req: b, idx: me.d.commit }
        for (const f of idsOf(sim, 'replica'))
          if (f !== 'L') sim.send('L', f, 'Append', { start: (me.d.match[f] ?? 0) + 1, entries: me.d.log.slice(me.d.match[f] ?? 0), commit: me.d.commit, rid }, { label: 'confirm' })
        break
      }
    }
  },
  view(_sim, n) {
    if (n.kind === 'client') return { role: 'Client', lines: [`last ack v${n.d.lastW}`] }
    return {
      role: n.id === 'L' ? 'Leader' : 'Follower',
      badge: `log ${n.d.log.length}`,
      lines: [`committed ${n.d.commit}`, n.d.log.length ? `last ${n.d.log[n.d.log.length - 1]}` : 'empty'],
    }
  },
  metrics(sim) {
    return { wlat: sim.g.wlat ?? 0, rlat: sim.g.rlat ?? 0, stale: sim.g.stale ?? 0 }
  },
  banner(sim) {
    const fast = sim.opt('mode') === 'fast'
    if (fast) return { tone: 'warn', text: 'Fast mode: writes acknowledged before replication and reads served by any replica — low latency, but NOT linearizable.' }
    const L = sim.node('L')
    if (!L.up) return { tone: 'err', text: 'Leader is down: no failover in this experiment, so the register is unavailable.' }
    if (sim.groups) {
      const side = sim.nodes.filter((n) => n.kind === 'replica' && sim.sameSide(n.id, 'L')).length
      if (side < majority(idsOf(sim, 'replica').length)) return { tone: 'err', text: 'The leader is cut off from a majority: it cannot commit or confirm reads → requests time out (unavailable, but never wrong).' }
    }
    return { tone: 'ok', text: 'Linearizable: every acknowledged write is on a majority; reads confirm leadership with a majority first.' }
  },
  buttons: () => [{ id: 'write', label: 'Client: write' }, { id: 'read', label: 'Client: read' }, ...workloadButtons],
}

// ===========================================================================
// Leader-follower replication — sync / semi-sync / async + failover oracle.
// ===========================================================================
interface LfNode {
  log: string[]
  /** Entries already handed to the replication stream. */
  shipped: number
  match: Record<string, number>
  pend: { idx: number; req: any; id: string }[]
  // client
  busy: boolean
  n: number
}

function lfLeader(sim: Sim): string {
  return sim.g.leader ?? 'R1'
}
function lfAckRule(sim: Sim, L: SimNode<LfNode>) {
  const mode = sim.opt<string>('repl')
  const followers = idsOf(sim, 'replica').filter((r) => r !== L.id)
  L.d.pend = L.d.pend.filter((p) => {
    const have = followers.filter((f) => (L.d.match[f] ?? 0) >= p.idx).length
    const ok = mode === 'async' || (mode === 'semi-sync' ? have >= 1 : have === followers.length)
    if (!ok) return true
    lfAck(sim, L.id, p.req, p.id)
    return false
  })
}
function lfAck(sim: Sim, leader: string, req: any, id: string) {
  const op = sim.ops.find((o) => o.id === req.opId)
  if (op && op.status === 'pending') (sim.g.acked ??= []).push({ id, t: sim.t, op: req.opId })
  reply(sim, leader, req, { id }, `ack ${id}`)
}
function lfHeartbeat(sim: Sim, id: string) {
  sim.setTimer(id, 'hb', 6, () => {
    if (lfLeader(sim) === id) {
      const L = sim.node<LfNode>(id)
      for (const f of idsOf(sim, 'replica')) if (f !== id) sim.send(id, f, 'Sync', { log: L.d.log.slice(0, L.d.shipped) }, { label: 'sync' })
    }
    lfHeartbeat(sim, id)
  })
}

export const leaderFollower: Experiment<LfNode> = {
  layout(cfg) {
    const n = Math.min(5, Math.max(3, cfg.nodes))
    const pos = ring(n, 56, 50, 30)
    return [
      ...pos.map((p, i) => ({ id: 'R' + (i + 1), name: 'R' + (i + 1), kind: 'replica' as const, ...p })),
      { id: 'C', name: 'Client', kind: 'client', x: 8, y: 22, fixed: true, home: 'R1' },
    ]
  },
  init: () => ({ log: [], shipped: 0, match: {}, pend: [], busy: false, n: 0 }),
  persist: (d) => ({ log: d.log, shipped: d.log.length }),
  start(sim) {
    sim.g.workload = sim.opt('auto') !== false
    sim.g.leader = 'R1'
    sim.g.epoch = 1
    sim.g.__onTimeout = () => {
      sim.node('C').d.busy = false
    }
    for (const r of idsOf(sim, 'replica')) lfHeartbeat(sim, r)
    loop(sim, 'C', 4, 8, () => lfWrite(sim))
  },
  onRestart(sim, n) {
    if (n.kind === 'replica') {
      lfHeartbeat(sim, n.id)
      if (lfLeader(sim) !== n.id) sim.emit(`${n.name} rejoins as a follower of ${lfLeader(sim)}`, 'info', n.id)
    }
  },
  onAction(sim, a) {
    if (workloadAction(sim, a)) return
    if (a.id === 'write') lfWrite(sim)
  },
  tick(sim) {
    const L = sim.node(lfLeader(sim))
    const detect = 15
    if (L.up || L.downSince === null || sim.t - L.downSince < detect || sim.opt('failover') === false) return
    const live = sim.nodes.filter((n) => n.kind === 'replica' && n.up && sim.sameSide(n.id, 'C'))
    if (!live.length) return
    live.sort((a, b) => b.d.log.length - a.d.log.length || (a.id < b.id ? -1 : 1))
    const nl = live[0]
    sim.g.leader = nl.id
    sim.g.epoch = (sim.g.epoch ?? 1) + 1
    nl.d.match = {}
    nl.d.pend = []
    nl.d.shipped = nl.d.log.length
    sim.emit(`Failover: ${nl.name} promoted to leader (it has ${nl.d.log.length} writes)`, 'warn', nl.id)
    const have = new Set(nl.d.log)
    const lost = (sim.g.acked ?? []).filter((a: { id: string }) => !have.has(a.id))
    const lostSet: Set<string> = (sim.g.lost ??= new Set())
    const fresh = lost.filter((a: { id: string }) => !lostSet.has(a.id))
    if (fresh.length) {
      sim.emit(`DATA LOSS: acknowledged writes ${fresh.map((a: { id: string }) => a.id).join(', ')} never reached ${nl.name} and are gone`, 'err', nl.id)
      for (const a of fresh) {
        lostSet.add(a.id)
        const op = sim.ops.find((o) => o.id === a.op)
        if (op) sim.note(op, 'LOST in failover (was acknowledged)')
      }
    }
  },
  onMsg(sim, me, m) {
    if (me.kind === 'client') return void handleReply(sim, m)
    const b = m.body
    const leader = lfLeader(sim)
    switch (m.type) {
      case 'Write': {
        if (me.id !== leader) return reply(sim, me.id, b, { err: `not leader (try ${leader})` }, 'not leader')
        me.d.log.push(b.id)
        const idx = me.d.log.length
        me.d.pend.push({ idx, req: b, id: b.id })
        // Replication lag lives at the source: the write sits in the leader's
        // outgoing replication stream for `lag` ticks. A crash loses that backlog.
        sim.setTimer(me.id, 'ship' + idx, Math.max(1, sim.opt<number>('lag')), () => {
          me.d.shipped = Math.max(me.d.shipped, idx)
          for (const f of idsOf(sim, 'replica')) if (f !== me.id) sim.send(me.id, f, 'Repl', { idx, id: b.id }, { label: b.id })
        })
        lfAckRule(sim, me)
        break
      }
      case 'Repl':
        if (m.from !== leader) return
        if (b.idx === me.d.log.length + 1) me.d.log.push(b.id)
        sim.send(me.id, m.from, 'ReplAck', { len: me.d.log.length }, { label: `ack ${me.d.log.length}` })
        break
      case 'Sync': {
        if (m.from !== leader || me.id === leader) return
        const ll: string[] = b.log
        let i = 0
        while (i < me.d.log.length && i < ll.length && me.d.log[i] === ll[i]) i++
        const dropped = me.d.log.slice(i).filter((x) => !ll.includes(x))
        if (dropped.length) sim.emit(`${me.name} discards ${dropped.join(', ')}: not in the new leader's history`, 'warn', me.id)
        if (ll.length >= me.d.log.length || dropped.length) me.d.log = [...ll]
        sim.send(me.id, m.from, 'ReplAck', { len: me.d.log.length }, { label: `ack ${me.d.log.length}` })
        break
      }
      case 'ReplAck':
        if (me.id !== leader) return
        me.d.match[m.from] = Math.max(me.d.match[m.from] ?? 0, b.len)
        lfAckRule(sim, me)
        break
    }
  },
  view(sim, n) {
    if (n.kind === 'client') return { role: 'Client', lines: [`writes to ${lfLeader(sim)}`] }
    const lead = lfLeader(sim) === n.id
    return {
      role: lead ? 'Leader' : 'Follower',
      badge: `${n.d.log.length} writes`,
      lines: [n.d.log.length ? `… ${n.d.log.slice(-3).join(' ')}` : 'empty'],
    }
  },
  metrics(sim) {
    return { acked: (sim.g.acked ?? []).length, lost: sim.g.lost?.size ?? 0 }
  },
  tables(sim) {
    const L = sim.node<LfNode>(lfLeader(sim))
    const have = new Set(L.d.log)
    const acked = (sim.g.acked ?? []).slice(-8)
    const t: Table = {
      title: 'Acknowledged writes (latest 8)',
      head: ['write', 'acked at', `on leader ${L.name}?`],
      rows: acked.map((a: { id: string; t: number }) => [a.id, `t=${a.t}`, have.has(a.id) ? '✓ present' : '✗ LOST']),
      tones: acked.map((a: { id: string }) => (have.has(a.id) ? undefined : 'err')),
    }
    return [t]
  },
  banner(sim) {
    const mode = sim.opt<string>('repl')
    const L = sim.node(lfLeader(sim))
    if (!L.up) return { tone: 'err', text: `Leader ${L.name} is down. ${sim.opt('failover') === false ? 'Automatic failover is off: writes are unavailable.' : 'The failover monitor promotes a follower after 15 ticks.'}` }
    if (sim.g.lost?.size) return { tone: 'err', text: `${sim.g.lost.size} acknowledged write(s) were lost in failover — the price of ${mode} replication.` }
    return {
      tone: 'info',
      text:
        mode === 'async'
          ? 'Async: the leader acknowledges before followers have the write. Fast, but a crash can lose acknowledged writes.'
          : mode === 'sync'
            ? 'Sync: acknowledged only when every follower has it. No loss on failover, but one slow or dead follower blocks writes.'
            : 'Semi-sync: acknowledged once at least one follower has it.',
    }
  },
  buttons: () => [
    { id: 'write', label: 'Client: write' },
    ...workloadButtons,
  ],
}

function lfWrite(sim: Sim) {
  const c = sim.node<LfNode>('C')
  c.d.busy = true
  c.d.n++
  const id = `w${c.d.n}`
  const target = lfLeader(sim)
  const op = sim.op('C', 'write', `write ${id} → ${target}`)
  request(sim, 'C', target, 'Write', { id, opId: op.id }, op, 35, (m) => {
    c.d.busy = false
    if (m.body.err) sim.finish(op, 'fail', m.body.err)
    else sim.finish(op, 'ok', `acknowledged`)
  }, id)
}

// ===========================================================================
// Quorum (Dynamo-style leaderless): N replicas, W, R; sloppy quorum + hints.
// ===========================================================================
interface QNode {
  v: number
  val: string
  hints: { home: string; v: number; val: string }[]
  busy: boolean
}

function qParams(sim: Sim) {
  const N = idsOf(sim, 'replica').length
  return { N, W: Math.min(N, sim.opt<number>('W')), R: Math.min(N, sim.opt<number>('R')) }
}

function qWrite(sim: Sim) {
  const c = sim.node<QNode>('Cw')
  const { W } = qParams(sim)
  c.d.busy = true
  const v = (sim.g.wv = (sim.g.wv ?? 0) + 1)
  const val = `x${v}`
  const op = sim.op('Cw', 'write', `write v${v} (W=${W})`)
  const acks = new Set<string>()
  const wid = v
  const done = () => {
    if (op.status !== 'pending') return
    sim.finish(op, 'ok', `acked by ${[...acks].join(', ')}`)
    c.d.busy = false
    sim.g.acked = Math.max(sim.g.acked ?? 0, v)
  }
  ;(sim.g.wh ??= {})[wid] = (from: string) => {
    acks.add(from)
    if (acks.size >= W) done()
  }
  for (const r of idsOf(sim, 'replica')) sim.send('Cw', r, 'Put', { v, val, wid }, { label: `put v${v}` })
  if (sim.opt('sloppy')) {
    sim.setTimer('Cw', 'sloppy' + wid, 10, () => {
      if (op.status !== 'pending') return
      const homes = idsOf(sim, 'replica').filter((r) => !acks.has(r))
      const spares = idsOf(sim, 'queue')
      homes.slice(0, spares.length).forEach((h, i) => {
        sim.emit(`Sloppy quorum: asking ${sim.node(spares[i]).name} to hold v${v} for ${h} (hinted handoff)`, 'warn', 'Cw')
        sim.send('Cw', spares[i], 'Put', { v, val, wid, hint: h }, { label: `hint v${v}` })
      })
    })
  }
  sim.setTimer('Cw', 'w' + wid, 30, () => {
    if (op.status !== 'pending') return
    sim.finish(op, 'fail', `only ${acks.size}/${W} acks: write failed (may be partially applied)`)
    c.d.busy = false
  })
}

function qRead(sim: Sim) {
  const c = sim.node<QNode>('Cr')
  const { R } = qParams(sim)
  c.d.busy = true
  const rid = (sim.g.qr = (sim.g.qr ?? 0) + 1)
  const latest = sim.g.acked ?? 0
  const op = sim.op('Cr', 'read', `read (R=${R})`)
  const got: { from: string; v: number; val: string }[] = []
  ;(sim.g.rh ??= {})[rid] = (from: string, v: number, val: string) => {
    if (op.status !== 'pending') return
    got.push({ from, v, val })
    if (got.length < R) return
    const best = got.reduce((a, b) => (b.v > a.v ? b : a))
    c.d.busy = false
    const who = got.map((g) => `${g.from}:v${g.v}`).join(' ')
    if (best.v < latest) {
      sim.finish(op, 'stale', `v${best.v} [${who}] — STALE, v${latest} was acknowledged before this read`)
      sim.g.stale = (sim.g.stale ?? 0) + 1
    } else sim.finish(op, 'ok', `v${best.v} [${who}]`)
    if (sim.opt('repair')) for (const g of got) if (g.v < best.v) sim.send('Cr', g.from, 'Put', { v: best.v, val: best.val, wid: -1 }, { label: `repair v${best.v}` })
  }
  for (const r of idsOf(sim, 'replica')) sim.send('Cr', r, 'Get', { rid }, { label: 'get' })
  sim.setTimer('Cr', 'r' + rid, 30, () => {
    if (op.status !== 'pending') return
    sim.finish(op, 'fail', `only ${got.length}/${R} replies: read failed`)
    c.d.busy = false
  })
}

export const quorum: Experiment<QNode> = {
  layout(cfg) {
    const N = Math.min(7, Math.max(3, cfg.nodes))
    const pos = ring(N, 58, 50, 30)
    const nodes: NodeDef[] = pos.map((p, i) => ({ id: 'R' + (i + 1), name: 'R' + (i + 1), kind: 'replica', ...p }))
    nodes.push({ id: 'Cw', name: 'Writer', kind: 'client', x: 7, y: 20, fixed: true }, { id: 'Cr', name: 'Reader', kind: 'client', x: 7, y: 80, fixed: true })
    if (cfg.opts.sloppy) nodes.push({ id: 'H1', name: 'Spare H1', kind: 'queue', x: 93, y: 22 }, { id: 'H2', name: 'Spare H2', kind: 'queue', x: 93, y: 78 })
    return nodes
  },
  init: () => ({ v: 0, val: '∅', hints: [], busy: false }),
  persist: (d) => ({ v: d.v, val: d.val, hints: d.hints }),
  start(sim) {
    sim.g.workload = sim.opt('auto') !== false
    loop(sim, 'Cw', 9, 13, () => qWrite(sim))
    loop(sim, 'Cr', 4, 8, () => qRead(sim))
    for (const h of idsOf(sim, 'queue')) qHandoff(sim, h)
  },
  onRestart(sim, n) {
    if (n.kind === 'queue') qHandoff(sim, n.id)
  },
  onAction(sim, a) {
    if (workloadAction(sim, a)) return
    if (a.id === 'write') qWrite(sim)
    if (a.id === 'read') qRead(sim)
  },
  onMsg(sim, me, m: Msg) {
    const b = m.body
    if (me.kind === 'client') {
      if (m.type === 'Ack') sim.g.wh?.[b.wid]?.(b.hint ?? m.from)
      if (m.type === 'Val') sim.g.rh?.[b.rid]?.(m.from, b.v, b.val)
      return
    }
    if (m.type === 'Put') {
      if (b.hint && me.kind === 'queue') {
        me.d.hints.push({ home: b.hint, v: b.v, val: b.val })
        sim.send(me.id, m.from, 'Ack', { wid: b.wid, hint: me.id }, { label: 'ack (hint)' })
        return
      }
      if (b.v > me.d.v) {
        me.d.v = b.v
        me.d.val = b.val
      }
      if (b.wid >= 0) sim.send(me.id, m.from, 'Ack', { wid: b.wid }, { label: `ack v${b.v}` })
      else if (b.handoff) sim.send(me.id, m.from, 'HintAck', { v: b.v }, { label: 'got hint' })
    } else if (m.type === 'Get') {
      sim.send(me.id, m.from, 'Val', { rid: b.rid, v: me.d.v, val: me.d.val }, { label: `v${me.d.v}` })
    } else if (m.type === 'HintAck') {
      const before = me.d.hints.length
      me.d.hints = me.d.hints.filter((h: QNode['hints'][0]) => !(h.home === m.from && h.v <= b.v))
      if (me.d.hints.length < before) sim.emit(`${me.name} handed v${b.v} back to ${m.from}`, 'ok', me.id)
    }
  },
  view(sim, n) {
    if (n.id === 'Cw') return { role: 'Client', lines: [`latest acked v${sim.g.acked ?? 0}`] }
    if (n.id === 'Cr') return { role: 'Client', lines: [`stale reads ${sim.g.stale ?? 0}`] }
    if (n.kind === 'queue') return { role: 'Spare', badge: `${n.d.hints.length} hints`, lines: n.d.hints.slice(-2).map((h: QNode['hints'][0]) => `v${h.v} for ${h.home}`) }
    const behind = (sim.g.acked ?? 0) > n.d.v
    return { role: 'Replica', badge: `v${n.d.v}`, lines: [`x = ${n.d.val}`], tone: behind ? 'warn' : undefined }
  },
  metrics(sim) {
    const failed = sim.ops.filter((o) => o.status === 'fail').length
    return { stale: sim.g.stale ?? 0, failed }
  },
  banner(sim) {
    const { N, W, R } = qParams(sim)
    const overlap = W + R > N
    const sloppy = !!sim.opt('sloppy')
    return {
      tone: overlap && !sloppy ? 'ok' : 'warn',
      text: overlap
        ? `W + R = ${W + R} > N = ${N}: every read quorum overlaps every write quorum, so a read sees the latest acknowledged write${sloppy ? ' — unless a sloppy quorum put it on spares outside the N homes' : ''}.`
        : `W + R = ${W + R} ≤ N = ${N}: a read quorum can miss every replica that acknowledged the latest write → stale reads are possible.`,
    }
  },
  buttons: () => [{ id: 'write', label: 'Writer: write' }, { id: 'read', label: 'Reader: read' }, ...workloadButtons],
}

function qHandoff(sim: Sim, h: string) {
  sim.setTimer(h, 'handoff', 12, () => {
    const me = sim.node<QNode>(h)
    for (const hint of me.d.hints) sim.send(h, hint.home, 'Put', { v: hint.v, val: hint.val, wid: -1, handoff: true }, { label: `handoff v${hint.v}` })
    qHandoff(sim, h)
  })
}

export type { Op }
