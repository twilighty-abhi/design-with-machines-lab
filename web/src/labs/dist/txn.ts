/**
 * Distributed transactions: two-phase commit (presumed abort) and an
 * orchestrated saga with compensations.
 */
import { idsOf, type Experiment, type NodeDef, type Sim, type SimNode } from './engine.ts'
import { handleReply, reply, request, toggleWorkload, workloadOn } from './common.ts'

// ===========================================================================
// Two-phase commit
// ===========================================================================
type Decision = 'commit' | 'abort'
interface CoTx {
  votes: Record<string, 'yes' | 'no'>
  acks: string[]
  decision?: Decision
  req?: any
  done?: boolean
}
export interface TpcNode {
  // coordinator
  txs: Record<string, CoTx>
  decisions: Record<string, Decision>
  begun: string[]
  next: number
  // participant
  st: Record<string, 'prepared' | 'committed' | 'aborted'>
  lock: string | null
  since: Record<string, number>
  // client
  busy: boolean
}

function parts(sim: Sim) {
  return idsOf(sim, 'service')
}

function coDecide(sim: Sim, co: SimNode<TpcNode>, id: string, d: Decision, why: string) {
  const tx = co.d.txs[id]
  if (!tx || tx.decision) return
  tx.decision = d
  co.d.decisions[id] = d
  sim.clearTimer(co.id, 'vote' + id)
  sim.emit(`Coordinator decides ${d.toUpperCase()} for ${id} (${why}) and logs the decision`, d === 'commit' ? 'ok' : 'warn', co.id)
  coSendDecision(sim, co, id)
}
function coSendDecision(sim: Sim, co: SimNode<TpcNode>, id: string) {
  const tx = co.d.txs[id]
  if (!tx || !tx.decision || tx.done) return
  for (const p of parts(sim)) if (!tx.acks.includes(p)) sim.send(co.id, p, tx.decision === 'commit' ? 'Commit' : 'Abort', { id }, { label: `${tx.decision.toUpperCase()} ${id}` })
  sim.setTimer(co.id, 'resend' + id, 15, () => coSendDecision(sim, co, id))
}

function pDoubt(sim: Sim, me: SimNode<TpcNode>, id: string) {
  sim.setTimer(me.id, 'doubt' + id, 15, () => {
    if (me.d.st[id] !== 'prepared') return
    const held = sim.t - (me.d.since[id] ?? sim.t)
    sim.emit(`${me.name} is IN DOUBT about ${id}: voted YES, cannot commit or abort on its own; lock held ${held} ticks`, 'warn', me.id)
    sim.send(me.id, 'Co', 'Status', { id }, { label: `${id}?` })
    if (sim.opt('termination') === 'cooperative')
      for (const p of parts(sim)) if (p !== me.id) sim.send(me.id, p, 'Status', { id }, { label: `${id}?` })
    pDoubt(sim, me, id)
  })
}
function pApply(sim: Sim, me: SimNode<TpcNode>, id: string, d: Decision, via: string) {
  const cur = me.d.st[id]
  if (cur === 'committed' || cur === 'aborted') {
    if ((cur === 'committed') !== (d === 'commit')) sim.emit(`ATOMICITY VIOLATION at ${me.name}: already ${cur} ${id}, now told ${d}`, 'err', me.id)
    return
  }
  me.d.st[id] = d === 'commit' ? 'committed' : 'aborted'
  if (me.d.lock === id) me.d.lock = null
  sim.clearTimer(me.id, 'doubt' + id)
  sim.emit(`${me.name} ${me.d.st[id]} ${id}${via ? ` (${via})` : ''}, lock released`, d === 'commit' ? 'ok' : 'info', me.id)
}

function tpcBegin(sim: Sim) {
  const c = sim.node<TpcNode>('C')
  c.d.busy = true
  const op = sim.op('C', 'txn', 'transfer (multi-participant transaction)')
  request(sim, 'C', 'Co', 'Begin', {}, op, 90, (m) => {
    c.d.busy = false
    sim.finish(op, m.body.decision === 'commit' ? 'ok' : 'fail', `${m.body.id}: ${m.body.decision === 'commit' ? 'committed' : 'aborted'}`)
  }, 'BEGIN')
}

export const twoPhase: Experiment<TpcNode> = {
  layout(cfg) {
    const n = Math.min(5, Math.max(2, cfg.nodes))
    const nodes: NodeDef[] = [{ id: 'Co', name: 'Coordinator', kind: 'coordinator', x: 50, y: 18 }]
    for (let i = 0; i < n; i++) nodes.push({ id: 'P' + (i + 1), name: 'P' + (i + 1), kind: 'service', x: Math.round(16 + (68 * i) / Math.max(1, n - 1)), y: 78 })
    nodes.push({ id: 'C', name: 'Client', kind: 'client', x: 8, y: 18, fixed: true, home: 'Co' })
    return nodes
  },
  init: () => ({ txs: {}, decisions: {}, begun: [], next: 0, st: {}, lock: null, since: {}, busy: false }),
  persist: (d, n) => (n.kind === 'coordinator' ? { decisions: d.decisions, begun: d.begun, next: d.next } : { st: d.st, lock: d.lock, since: d.since }),
  start(sim) {
    sim.g.workload = sim.opt('auto') !== false
    sim.g.__onTimeout = () => {
      sim.node('C').d.busy = false
    }
    sim.at(2, () => tpcBegin(sim))
    const loop = () =>
      sim.setTimer('C', 'loop', 10, () => {
        if (workloadOn(sim) && !sim.node('C').d.busy) tpcBegin(sim)
        loop()
      })
    loop()
  },
  onRestart(sim, n, durable) {
    if (n.kind === 'coordinator') {
      if (!durable) {
        sim.emit('Coordinator lost its log: it will answer "unknown transaction → abort" (presumed abort) to every question', 'err', n.id)
        return
      }
      for (const id of n.d.begun) {
        const d = n.d.decisions[id]
        n.d.txs[id] = { votes: {}, acks: [], decision: d }
        if (d) {
          sim.emit(`Coordinator recovers ${id} from its log: decision ${d.toUpperCase()}, re-sending it`, 'info', n.id)
          coSendDecision(sim, n, id)
        } else {
          sim.emit(`Coordinator recovers ${id}: no decision logged → presumed ABORT`, 'info', n.id)
          coDecide(sim, n, id, 'abort', 'recovered without a decision')
        }
      }
    } else if (n.kind === 'service') {
      for (const [id, s] of Object.entries(n.d.st)) if (s === 'prepared') pDoubt(sim, n, id)
      if (!durable && n.d.lock === null) sim.emit(`${n.name} forgot its prepare records — it can no longer honour its YES votes`, 'err', n.id)
    }
  },
  onAction(sim, a) {
    if (a.id === 'workload') return toggleWorkload(sim, a.arg === 'on')
    if (a.id === 'begin') return tpcBegin(sim)
    if (a.id === 'arm-crash') {
      sim.g.armCrash = true
      sim.emit('Armed: the coordinator will crash right after sending the next PREPAREs', 'fault')
    }
    if (a.id === 'vote-no' && a.arg) {
      ;(sim.g.voteNo ??= {})[a.arg] = true
      sim.emit(`Armed: ${a.arg} will vote NO on the next transaction`, 'fault')
    }
  },
  onMsg(sim, me, m) {
    if (me.kind === 'client') return void handleReply(sim, m)
    const b = m.body
    if (me.kind === 'coordinator') {
      switch (m.type) {
        case 'Begin': {
          const id = `T${++me.d.next}`
          me.d.txs[id] = { votes: {}, acks: [], req: b }
          me.d.begun.push(id)
          sim.emit(`Coordinator starts ${id}: PREPARE → ${parts(sim).join(', ')}`, 'info', me.id)
          for (const p of parts(sim)) sim.send(me.id, p, 'Prepare', { id }, { label: `PREPARE ${id}` })
          sim.setTimer(me.id, 'vote' + id, 30, () => coDecide(sim, me, id, 'abort', 'not every vote arrived in time'))
          if (sim.g.armCrash) {
            sim.g.armCrash = false
            sim.crash(me.id)
          }
          break
        }
        case 'Vote': {
          const tx = me.d.txs[b.id]
          if (!tx || tx.decision) return
          tx.votes[m.from] = b.vote
          if (b.vote === 'no') coDecide(sim, me, b.id, 'abort', `${m.from} voted NO`)
          else if (parts(sim).every((p) => tx.votes[p] === 'yes')) coDecide(sim, me, b.id, 'commit', 'every participant voted YES')
          break
        }
        case 'Ack': {
          const tx = me.d.txs[b.id]
          if (!tx || tx.done) return
          if (!tx.acks.includes(m.from)) tx.acks.push(m.from)
          if (parts(sim).every((p) => tx.acks.includes(p))) {
            tx.done = true
            me.d.begun = me.d.begun.filter((x) => x !== b.id)
            sim.clearTimer(me.id, 'resend' + b.id)
            if (tx.req) reply(sim, me.id, tx.req, { id: b.id, decision: tx.decision }, `${b.id} ${tx.decision}`)
          }
          break
        }
        case 'Status': {
          const d = me.d.decisions[b.id]
          if (d) sim.send(me.id, m.from, 'Decision', { id: b.id, d }, { label: `${b.id}: ${d}` })
          else if (!me.d.txs[b.id]) sim.send(me.id, m.from, 'Decision', { id: b.id, d: 'abort' }, { label: `${b.id}: abort (no record)` })
          break
        }
      }
      return
    }
    // participant
    switch (m.type) {
      case 'Prepare': {
        const no = sim.g.voteNo?.[me.id]
        if (me.d.st[b.id] === 'aborted' || no || (me.d.lock && me.d.lock !== b.id)) {
          if (no) sim.g.voteNo[me.id] = false
          me.d.st[b.id] = 'aborted'
          sim.emit(`${me.name} votes NO on ${b.id}${no ? ' (constraint violated)' : me.d.lock ? ` (row locked by ${me.d.lock})` : ''}`, 'warn', me.id)
          sim.send(me.id, m.from, 'Vote', { id: b.id, vote: 'no' }, { label: `NO ${b.id}` })
          return
        }
        if (me.d.st[b.id] !== 'prepared') {
          me.d.st[b.id] = 'prepared'
          me.d.lock = b.id
          me.d.since[b.id] = sim.t
          sim.emit(`${me.name} prepared ${b.id}: forced a prepare record to disk, holds its locks, votes YES`, 'info', me.id)
          pDoubt(sim, me, b.id)
        }
        sim.send(me.id, m.from, 'Vote', { id: b.id, vote: 'yes' }, { label: `YES ${b.id}` })
        break
      }
      case 'Commit':
      case 'Abort':
        pApply(sim, me, b.id, m.type === 'Commit' ? 'commit' : 'abort', '')
        sim.send(me.id, m.from, 'Ack', { id: b.id }, { label: `ack ${b.id}` })
        break
      case 'Decision':
        if (me.d.st[b.id] === 'prepared') pApply(sim, me, b.id, b.d, `learned from ${m.from}`)
        break
      case 'Status': {
        const s = me.d.st[b.id]
        if (s === 'committed' || s === 'aborted') sim.send(me.id, m.from, 'Decision', { id: b.id, d: s === 'committed' ? 'commit' : 'abort' }, { label: `${b.id}: ${s}` })
        else if (!s) {
          // never voted: it may abort unilaterally and promise to vote NO.
          me.d.st[b.id] = 'aborted'
          sim.emit(`${me.name} never saw PREPARE for ${b.id}: aborts it unilaterally and tells ${m.from}`, 'info', me.id)
          sim.send(me.id, m.from, 'Decision', { id: b.id, d: 'abort' }, { label: `${b.id}: abort` })
        }
        break
      }
    }
  },
  view(sim, n) {
    if (n.kind === 'client') return { role: 'Client', lines: [] }
    if (n.kind === 'coordinator') {
      const open = Object.entries(n.d.txs).filter(([, t]) => !t.done)
      return {
        role: 'Coordinator',
        badge: `${Object.keys(n.d.decisions).length} decided`,
        lines: open.slice(-2).map(([id, t]) => `${id}: ${t.decision ? t.decision + ', awaiting acks' : `votes ${Object.keys(t.votes).length}/${parts(sim).length}`}`),
      }
    }
    const doubt = Object.entries(n.d.st).filter(([, s]) => s === 'prepared')
    return {
      role: 'Participant',
      badge: n.d.lock ? `lock: ${n.d.lock}` : 'no locks',
      lines: doubt.length ? doubt.map(([id]) => (sim.t - n.d.since[id] > 20 ? `${id}: BLOCKED in doubt ${sim.t - n.d.since[id]}t` : `${id}: PREPARED, waiting ${sim.t - n.d.since[id]}t`)) : ['idle'],
      tone: doubt.some(([id]) => sim.t - n.d.since[id] > 20) ? 'err' : undefined,
    }
  },
  metrics(sim) {
    const blocked = sim.nodes.filter((n) => n.kind === 'service' && Object.entries(n.d.st).some(([id, s]) => s === 'prepared' && sim.t - n.d.since[id] > 20)).length
    return { blocked }
  },
  tables(sim) {
    const co = sim.node<TpcNode>('Co')
    const ps = parts(sim).map((p) => sim.node<TpcNode>(p))
    const ids = new Set<string>()
    for (const p of ps) for (const id of Object.keys(p.d.st)) ids.add(id)
    for (const id of co.d.begun) ids.add(id)
    const list = [...ids].sort((a, b) => Number(b.slice(1)) - Number(a.slice(1))).slice(0, 6)
    const rows: string[][] = []
    const tones: ('ok' | 'warn' | 'err' | undefined)[] = []
    for (const id of list) {
      const st = ps.map((p) => p.d.st[id] ?? '—')
      const mixed = st.includes('committed') && st.includes('aborted')
      const doubt = ps.some((p) => p.d.st[id] === 'prepared' && sim.t - p.d.since[id] > 20)
      const open = st.includes('prepared')
      rows.push([id, co.d.decisions[id] ?? (co.up ? 'pending' : 'unknown (coordinator down)'), ...st, mixed ? '✗ NOT atomic' : doubt ? '⏸ BLOCKED' : open ? '… in progress' : '✓'])
      tones.push(mixed ? 'err' : doubt ? 'warn' : undefined)
    }
    return [{ title: 'Transactions (latest 6)', head: ['tx', 'decision', ...ps.map((p) => p.name), 'atomic?'], rows, tones }]
  },
  banner(sim) {
    const m = twoPhase.metrics!(sim)
    if (m.blocked) return { tone: 'err', text: `${m.blocked} participant(s) BLOCKED in doubt: they voted YES, so they must wait for the coordinator's decision while holding locks.` }
    return { tone: 'info', text: '2PC: all participants commit or all abort — but a participant that voted YES cannot decide alone.' }
  },
  buttons(cfg) {
    const n = Math.min(5, Math.max(2, cfg.nodes))
    return [
      { id: 'begin', label: 'Client: begin transaction' },
      { id: 'arm-crash', label: 'Crash coordinator right after next PREPARE' },
      ...Array.from({ length: n }, (_, i) => ({ id: 'vote-no', arg: 'P' + (i + 1), label: `P${i + 1} votes NO next` })),
      { id: 'workload', arg: 'off', label: 'Pause auto transactions' },
      { id: 'workload', arg: 'on', label: 'Resume auto transactions' },
    ]
  },
}

// ===========================================================================
// Saga (orchestration)
// ===========================================================================
export const SAGA_STEPS = [
  { svc: 'Order', name: 'Order', fwd: 'create order', comp: 'cancel order' },
  { svc: 'Pay', name: 'Payment', fwd: 'charge card', comp: 'refund' },
  { svc: 'Inv', name: 'Inventory', fwd: 'reserve stock', comp: 'release stock' },
  { svc: 'Ship', name: 'Shipping', fwd: 'schedule shipment', comp: null },
] as const

export interface SagaRec {
  id: string
  step: number
  phase: 'fwd' | 'comp' | 'done' | 'compensated'
  done: number[]
  comped: number[]
  todo: number[]
  failed?: number
  attempts: number
  req?: any
}
export interface SagaNode {
  sagas: Record<string, SagaRec>
  next: number
  st: Record<string, 'done' | 'undone'>
  busy: boolean
}

function sagaSend(sim: Sim, o: SimNode<SagaNode>, s: SagaRec) {
  const comp = s.phase === 'comp'
  const idx = comp ? s.todo[0] : s.step
  const st = SAGA_STEPS[idx]
  sim.send(o.id, st.svc, 'Cmd', { saga: s.id, step: idx, kind: comp ? 'comp' : 'fwd' }, { label: `${comp ? st.comp : st.fwd}` })
  sim.setTimer(o.id, 'st' + s.id, 20, () => {
    s.attempts++
    if (comp) {
      sim.emit(`${s.id}: no reply to "${st.comp}" — retrying (compensations must eventually succeed)`, 'warn', o.id)
      return sagaSend(sim, o, s)
    }
    if (s.attempts <= sim.opt<number>('retries')) {
      sim.emit(`${s.id}: no reply from ${st.name} — retry ${s.attempts} (same saga id, so the service can dedupe)`, 'warn', o.id)
      return sagaSend(sim, o, s)
    }
    sim.emit(`${s.id}: ${st.name} unreachable after retries — outcome unknown, compensating (including this step, if it happened)`, 'err', o.id)
    s.failed = idx
    sagaCompensate(sim, o, s, true)
  })
}
function sagaCompensate(sim: Sim, o: SimNode<SagaNode>, s: SagaRec, includeCurrent: boolean) {
  s.phase = 'comp'
  s.attempts = 0
  const list = [...s.done]
  if (includeCurrent && SAGA_STEPS[s.step].comp) list.push(s.step)
  s.todo = list.filter((i) => SAGA_STEPS[i].comp).reverse()
  if (!s.todo.length) return sagaFinish(sim, o, s)
  sim.emit(`${s.id}: compensating in reverse: ${s.todo.map((i) => SAGA_STEPS[i].comp).join(' → ')}`, 'warn', o.id)
  sagaSend(sim, o, s)
}
function sagaFinish(sim: Sim, o: SimNode<SagaNode>, s: SagaRec) {
  sim.clearTimer(o.id, 'st' + s.id)
  s.phase = s.phase === 'comp' ? 'compensated' : 'done'
  sim.emit(s.phase === 'done' ? `${s.id} completed: order shipped` : `${s.id} rolled back by compensation: no money kept, no stock held`, s.phase === 'done' ? 'ok' : 'warn', o.id)
  if (s.req) reply(sim, o.id, s.req, { phase: s.phase, failed: s.failed }, s.phase)
}

export function sagaStart(sim: Sim) {
  const c = sim.node<SagaNode>('C')
  c.d.busy = true
  const op = sim.op('C', 'order', 'place order')
  request(sim, 'C', 'O', 'PlaceOrder', {}, op, 200, (m) => {
    c.d.busy = false
    sim.finish(op, m.body.phase === 'done' ? 'ok' : 'fail', m.body.phase === 'done' ? 'order completed' : `failed at ${SAGA_STEPS[m.body.failed ?? 0].name}, compensated`)
  }, 'order')
}

export const saga: Experiment<SagaNode> = {
  layout() {
    return [
      { id: 'O', name: 'Orchestrator', kind: 'coordinator', x: 50, y: 16 },
      ...SAGA_STEPS.map((s, i) => ({ id: s.svc, name: s.name, kind: 'service' as const, x: 14 + i * 24, y: 80 })),
      { id: 'C', name: 'Client', kind: 'client', x: 8, y: 16, fixed: true, home: 'O' },
    ]
  },
  init: () => ({ sagas: {}, next: 0, st: {}, busy: false }),
  persist: (d) => ({ sagas: d.sagas, next: d.next, st: d.st }),
  start(sim) {
    sim.g.workload = sim.opt('auto') !== false
    sim.g.__onTimeout = () => {
      sim.node('C').d.busy = false
    }
    sim.at(2, () => sagaStart(sim))
    const loop = () =>
      sim.setTimer('C', 'loop', 12, () => {
        if (workloadOn(sim) && !sim.node('C').d.busy) sagaStart(sim)
        loop()
      })
    loop()
  },
  onRestart(sim, n, durable) {
    if (n.id !== 'O') return
    if (!durable) {
      sim.emit('Orchestrator restarted without its saga log: in-flight sagas are forgotten — money may stay charged, stock reserved', 'err', 'O')
      return
    }
    for (const s of Object.values(n.d.sagas)) {
      if (s.phase === 'fwd' || s.phase === 'comp') {
        sim.emit(`Orchestrator resumes ${s.id} from its saga log (${s.phase === 'fwd' ? 'step ' + SAGA_STEPS[s.step].name : 'compensating'})`, 'info', 'O')
        sagaSend(sim, n, s)
      }
    }
  },
  onAction(sim, a) {
    if (a.id === 'workload') return toggleWorkload(sim, a.arg === 'on')
    if (a.id === 'order') return sagaStart(sim)
    if (a.id === 'fail' && a.arg) {
      ;(sim.g.fail ??= {})[a.arg] = true
      sim.emit(`Armed: ${SAGA_STEPS.find((s) => s.svc === a.arg)?.name} will reject its next request (business failure)`, 'fault')
    }
  },
  onMsg(sim, me, m) {
    if (me.kind === 'client') return void handleReply(sim, m)
    const b = m.body
    if (me.id === 'O') {
      if (m.type === 'PlaceOrder') {
        const id = `S${++me.d.next}`
        const s: SagaRec = { id, step: 0, phase: 'fwd', done: [], comped: [], todo: [], attempts: 0, req: b }
        me.d.sagas[id] = s
        sim.emit(`Orchestrator starts saga ${id}`, 'info', 'O')
        sagaSend(sim, me, s)
        return
      }
      if (m.type !== 'Res') return
      const s = me.d.sagas[b.saga]
      if (!s) return
      if (s.phase === 'fwd' && b.kind === 'fwd' && b.step === s.step) {
        sim.clearTimer('O', 'st' + s.id)
        s.attempts = 0
        if (b.ok) {
          s.done.push(s.step)
          s.step++
          if (s.step >= SAGA_STEPS.length) return sagaFinish(sim, me, s)
          return sagaSend(sim, me, s)
        }
        s.failed = s.step
        sim.emit(`${s.id}: ${SAGA_STEPS[s.step].name} failed (${b.reason})`, 'err', 'O')
        return sagaCompensate(sim, me, s, false)
      }
      if (s.phase === 'comp' && b.kind === 'comp' && b.step === s.todo[0]) {
        sim.clearTimer('O', 'st' + s.id)
        s.attempts = 0
        s.comped.push(s.todo.shift()!)
        if (!s.todo.length) return sagaFinish(sim, me, s)
        sagaSend(sim, me, s)
      }
      return
    }
    // service
    if (m.type !== 'Cmd') return
    const st = SAGA_STEPS[b.step]
    if (b.kind === 'fwd') {
      if (sim.g.fail?.[me.id] && me.d.st[b.saga] !== 'done') {
        sim.g.fail[me.id] = false
        const reason = me.id === 'Pay' ? 'card declined' : me.id === 'Inv' ? 'out of stock' : me.id === 'Ship' ? 'no courier available' : 'invalid order'
        sim.emit(`${me.name}: ${st.fwd} for ${b.saga} FAILED — ${reason}`, 'err', me.id)
        sim.send(me.id, m.from, 'Res', { ...b, ok: false, reason }, { label: 'FAILED' })
        return
      }
      if (me.d.st[b.saga] === 'done') sim.emit(`${me.name}: duplicate "${st.fwd}" for ${b.saga} — already done, replying OK again (idempotent)`, 'info', me.id)
      else if (me.d.st[b.saga] === 'undone') {
        sim.send(me.id, m.from, 'Res', { ...b, ok: false, reason: 'already compensated' }, { label: 'FAILED' })
        return
      } else {
        me.d.st[b.saga] = 'done'
        sim.emit(`${me.name}: ${st.fwd} for ${b.saga} (local transaction committed)`, 'ok', me.id)
      }
      sim.send(me.id, m.from, 'Res', { ...b, ok: true }, { label: 'OK' })
    } else {
      if (me.d.st[b.saga] === 'done') {
        me.d.st[b.saga] = 'undone'
        sim.emit(`${me.name}: ${st.comp} for ${b.saga}`, 'warn', me.id)
      } else if (!me.d.st[b.saga]) {
        me.d.st[b.saga] = 'undone'
        sim.emit(`${me.name}: ${st.comp} for ${b.saga} — nothing to undo (recorded so a late "${st.fwd}" is refused)`, 'info', me.id)
      }
      sim.send(me.id, m.from, 'Res', { ...b, ok: true }, { label: 'undone' })
    }
  },
  view(_sim, n) {
    if (n.kind === 'client') return { role: 'Client', lines: [] }
    if (n.id === 'O') {
      const act = Object.values(n.d.sagas).filter((s) => s.phase === 'fwd' || s.phase === 'comp')
      return {
        role: 'Orchestrator',
        badge: `${Object.keys(n.d.sagas).length} sagas`,
        lines: act.length ? act.map((s) => `${s.id}: ${s.phase === 'fwd' ? '→ ' + SAGA_STEPS[s.step].name : '↩ compensating'}`) : ['idle'],
      }
    }
    const vals = Object.values(n.d.st)
    return { role: 'Service', lines: [`done ${vals.filter((v) => v === 'done').length}`, `compensated ${vals.filter((v) => v === 'undone').length}`] }
  },
  tables(sim) {
    const o = sim.node<SagaNode>('O')
    const svc = SAGA_STEPS.map((s) => sim.node<SagaNode>(s.svc))
    const ids = new Set<string>(Object.keys(o.d.sagas))
    for (const s of svc) for (const id of Object.keys(s.d.st)) ids.add(id)
    const list = [...ids].sort((a, b) => Number(b.slice(1)) - Number(a.slice(1))).slice(0, 6)
    const rows: string[][] = []
    const tones: ('ok' | 'warn' | 'err' | undefined)[] = []
    for (const id of list) {
      const rec = o.d.sagas[id]
      const cells = svc.map((s, i) => {
        const v = s.d.st[id]
        if (v === 'done') return '✓ done'
        if (v === 'undone') return '↩ undone'
        return rec?.failed === i ? '✗ failed' : '—'
      })
      const outcome = rec ? (rec.phase === 'done' ? '✓ completed' : rec.phase === 'compensated' ? '↩ compensated' : rec.phase === 'comp' ? 'compensating…' : 'in progress…') : '⚠ orphaned (log lost)'
      rows.push([id, ...cells, outcome])
      tones.push(!rec ? 'err' : rec.phase === 'compensated' ? 'warn' : rec.phase === 'done' ? 'ok' : undefined)
    }
    return [{ title: 'Sagas (latest 6) — state as recorded by each service', head: ['saga', ...SAGA_STEPS.map((s) => s.name), 'outcome'], rows, tones }]
  },
  banner() {
    return { tone: 'info', text: 'Each step is a local transaction. A failure runs the compensations of the completed steps in reverse order. Intermediate states are visible to others (no isolation).' }
  },
  buttons: () => [
    { id: 'order', label: 'Client: place order' },
    ...SAGA_STEPS.map((s) => ({ id: 'fail', arg: s.svc, label: `${s.name} fails next` })),
    { id: 'workload', arg: 'off', label: 'Pause auto orders' },
    { id: 'workload', arg: 'on', label: 'Resume auto orders' },
  ],
}
