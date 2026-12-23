/**
 * Raft leader election (Ongaro & Ousterhout, "In Search of an Understandable
 * Consensus Algorithm", raft.github.io). Election follows the paper: terms,
 * randomized election timeouts, RequestVote with the log up-to-date check,
 * one vote per term (persisted), step down on any higher term. Log
 * replication is simplified: AppendEntries with the prevLogIndex/prevLogTerm
 * consistency check, nextIndex backs off one entry at a time, commit only for
 * entries of the leader's current term. No snapshots, no membership changes,
 * no pre-vote, no leader no-op entry.
 */
import { idsOf, majority, ring, type Experiment, type Sim, type SimNode, type Table } from './engine.ts'
import { handleReply, reply, request, toggleWorkload, workloadOn } from './common.ts'

export type Role = 'follower' | 'candidate' | 'leader'
interface Entry {
  term: number
  val: string
}
export interface RaftNode {
  role: Role
  term: number
  votedFor: string | null
  log: Entry[]
  commit: number
  votes: string[]
  next: Record<string, number>
  match: Record<string, number>
  leaderId: string | null
  deadline: number
  pend: { idx: number; req: any }[]
  // client
  guess: string
  busy: boolean
  n: number
}

const HB = 6

function servers(sim: Sim) {
  return idsOf(sim, 'replica')
}
function timeoutFor(sim: Sim) {
  const T = sim.opt<number>('timeout')
  return sim.opt('randomized') === false ? T : sim.int(T, 2 * T)
}
function resetElection(sim: Sim, me: SimNode<RaftNode>) {
  const d = timeoutFor(sim)
  me.d.deadline = sim.t + d
  sim.setTimer(me.id, 'elect', d, () => startElection(sim, me))
}

function lastInfo(me: SimNode<RaftNode>) {
  const n = me.d.log.length
  return { lastIdx: n, lastTerm: n ? me.d.log[n - 1].term : 0 }
}

function startElection(sim: Sim, me: SimNode<RaftNode>) {
  me.d.role = 'candidate'
  me.d.term++
  me.d.votedFor = me.id
  me.d.votes = [me.id]
  me.d.leaderId = null
  sim.g.elections = (sim.g.elections ?? 0) + 1
  sim.emit(`${me.name} election timeout → candidate for term ${me.d.term}, votes for itself`, 'info', me.id)
  const { lastIdx, lastTerm } = lastInfo(me)
  for (const p of servers(sim)) if (p !== me.id) sim.send(me.id, p, 'RequestVote', { term: me.d.term, lastIdx, lastTerm }, { label: `vote? t${me.d.term}` })
  resetElection(sim, me)
}

function stepDown(sim: Sim, me: SimNode<RaftNode>, term: number) {
  if (term > me.d.term) {
    me.d.term = term
    me.d.votedFor = null
  }
  if (me.d.role !== 'follower') {
    if (me.d.role === 'leader') sim.emit(`${me.name} steps down: it saw term ${term}, newer than its own leadership`, 'warn', me.id)
    me.d.role = 'follower'
    me.d.pend = []
    sim.clearTimer(me.id, 'hb')
    resetElection(sim, me)
  }
}

function becomeLeader(sim: Sim, me: SimNode<RaftNode>) {
  me.d.role = 'leader'
  me.d.leaderId = me.id
  sim.clearTimer(me.id, 'elect')
  for (const p of servers(sim)) {
    me.d.next[p] = me.d.log.length + 1
    me.d.match[p] = 0
  }
  const L: Record<number, string[]> = (sim.g.leaders ??= {})
  ;(L[me.d.term] ??= []).push(me.id)
  if (L[me.d.term].length > 1) sim.emit(`SAFETY VIOLATION: two leaders in term ${me.d.term}: ${L[me.d.term].join(', ')}`, 'err', me.id)
  sim.emit(`${me.name} wins term ${me.d.term} with votes from ${me.d.votes.join(', ')} → LEADER`, 'ok', me.id)
  heartbeat(sim, me)
}

function heartbeat(sim: Sim, me: SimNode<RaftNode>) {
  if (me.d.role !== 'leader') return
  for (const p of servers(sim)) if (p !== me.id) sendAppend(sim, me, p)
  sim.setTimer(me.id, 'hb', HB, () => heartbeat(sim, me))
}

function sendAppend(sim: Sim, me: SimNode<RaftNode>, p: string) {
  const prevIdx = (me.d.next[p] ?? me.d.log.length + 1) - 1
  const prevTerm = prevIdx > 0 ? me.d.log[prevIdx - 1].term : 0
  const entries = me.d.log.slice(prevIdx, prevIdx + 4)
  sim.send(me.id, p, 'AppendEntries', { term: me.d.term, prevIdx, prevTerm, entries, commit: me.d.commit }, { label: entries.length ? `append ×${entries.length}` : 'heartbeat' })
}

function advanceCommit(sim: Sim, me: SimNode<RaftNode>) {
  const all = servers(sim)
  for (let n = me.d.log.length; n > me.d.commit; n--) {
    if (me.d.log[n - 1].term !== me.d.term) break
    const have = 1 + all.filter((p) => p !== me.id && (me.d.match[p] ?? 0) >= n).length
    if (have >= majority(all.length)) {
      me.d.commit = n
      break
    }
  }
  me.d.pend = me.d.pend.filter((p) => {
    if (p.idx > me.d.commit) return true
    reply(sim, me.id, p.req, { ok: true, idx: p.idx }, `ok #${p.idx}`)
    return false
  })
}

function upToDate(me: SimNode<RaftNode>, lastIdx: number, lastTerm: number) {
  const mine = lastInfo(me)
  return lastTerm > mine.lastTerm || (lastTerm === mine.lastTerm && lastIdx >= mine.lastIdx)
}

function clientWrite(sim: Sim) {
  const c = sim.node<RaftNode>('C')
  c.d.busy = true
  c.d.n++
  const val = `w${c.d.n}`
  const target = c.d.guess
  const op = sim.op('C', 'write', `write ${val} → ${target}`)
  request(sim, 'C', target, 'ClientWrite', { val }, op, 45, (m) => {
    c.d.busy = false
    if (m.body.ok) sim.finish(op, 'ok', `committed at index ${m.body.idx}`)
    else {
      sim.finish(op, 'fail', m.body.hint ? `not the leader → redirected to ${m.body.hint}` : 'not the leader, leader unknown')
      c.d.guess = m.body.hint ?? servers(sim)[sim.int(0, servers(sim).length - 1)]
    }
  }, val)
}

export const raft: Experiment<RaftNode> = {
  layout(cfg) {
    const n = Math.min(7, Math.max(3, cfg.nodes))
    const pos = ring(n, 54, 50, 32)
    return [
      ...pos.map((p, i) => ({ id: 'S' + (i + 1), name: 'S' + (i + 1), kind: 'replica' as const, ...p })),
      ...(cfg.opts.clients !== false ? [{ id: 'C', name: 'Client', kind: 'client' as const, x: 5, y: 94, fixed: true }] : []),
    ]
  },
  init: () => ({ role: 'follower', term: 0, votedFor: null, log: [], commit: 0, votes: [], next: {}, match: {}, leaderId: null, deadline: 0, pend: [], guess: 'S1', busy: false, n: 0 }),
  persist: (d) => ({ term: d.term, votedFor: d.votedFor, log: d.log }),
  start(sim) {
    sim.g.workload = true
    for (const id of servers(sim)) resetElection(sim, sim.node(id))
    if (sim.byId.has('C')) {
      sim.g.__onTimeout = () => {
        const c = sim.node<RaftNode>('C')
        c.d.busy = false
        const s = servers(sim)
        c.d.guess = s[sim.int(0, s.length - 1)]
      }
      const loop = () =>
        sim.setTimer('C', 'loop', 14, () => {
          if (workloadOn(sim) && !sim.node('C').d.busy) clientWrite(sim)
          loop()
        })
      loop()
    }
  },
  onRestart(sim, n) {
    if (n.kind === 'replica') {
      n.d.role = 'follower'
      resetElection(sim, n)
    }
  },
  onAction(sim, a) {
    if (a.id === 'workload') return toggleWorkload(sim, a.arg === 'on')
    if (a.id === 'write' && sim.byId.has('C')) return clientWrite(sim)
    const leader = currentLeader(sim)
    if (a.id === 'crash-leader') {
      if (leader) sim.crash(leader.id)
      else sim.emit('No leader to crash right now', 'info')
    }
    if (a.id === 'isolate-leader') {
      if (!leader) return sim.emit('No leader to isolate right now', 'info')
      const s = servers(sim)
      const groups: Record<string, number> = {}
      const followers = s.filter((x) => x !== leader.id)
      const minority = [leader.id, ...followers.slice(0, majority(s.length) - 2)]
      for (const x of s) groups[x] = minority.includes(x) ? 1 : 0
      sim.apply({ t: sim.t, kind: 'partition', groups })
    }
  },
  onMsg(sim, me, m) {
    if (me.kind === 'client') return void handleReply(sim, m)
    const b = m.body
    switch (m.type) {
      case 'RequestVote': {
        if (b.term > me.d.term) stepDown(sim, me, b.term)
        const grant = b.term === me.d.term && (me.d.votedFor === null || me.d.votedFor === m.from) && upToDate(me, b.lastIdx, b.lastTerm)
        if (grant) {
          me.d.votedFor = m.from
          resetElection(sim, me)
        }
        sim.send(me.id, m.from, 'Vote', { term: me.d.term, granted: grant }, { label: grant ? `yes t${me.d.term}` : `no t${me.d.term}` })
        break
      }
      case 'Vote': {
        if (b.term > me.d.term) return stepDown(sim, me, b.term)
        if (me.d.role !== 'candidate' || b.term !== me.d.term || !b.granted) return
        if (!me.d.votes.includes(m.from)) me.d.votes.push(m.from)
        if (me.d.votes.length >= majority(servers(sim).length)) becomeLeader(sim, me)
        break
      }
      case 'AppendEntries': {
        if (b.term < me.d.term) {
          sim.send(me.id, m.from, 'AppendResp', { term: me.d.term, ok: false, hint: me.d.log.length }, { label: `reject t${me.d.term}` })
          return
        }
        if (b.term > me.d.term || me.d.role !== 'follower') stepDown(sim, me, b.term)
        me.d.leaderId = m.from
        resetElection(sim, me)
        if (b.prevIdx > me.d.log.length || (b.prevIdx > 0 && me.d.log[b.prevIdx - 1].term !== b.prevTerm)) {
          sim.send(me.id, m.from, 'AppendResp', { term: me.d.term, ok: false, hint: Math.min(me.d.log.length, b.prevIdx - 1) }, { label: 'mismatch' })
          return
        }
        b.entries.forEach((e: Entry, i: number) => {
          const idx = b.prevIdx + 1 + i
          if (me.d.log[idx - 1] && me.d.log[idx - 1].term !== e.term) {
            sim.emit(`${me.name} deletes conflicting entries from index ${idx} (uncommitted, from an old term)`, 'warn', me.id)
            me.d.log = me.d.log.slice(0, idx - 1)
          }
          if (!me.d.log[idx - 1]) me.d.log.push(e)
        })
        const matched = b.prevIdx + b.entries.length
        me.d.commit = Math.max(me.d.commit, Math.min(b.commit, matched))
        sim.send(me.id, m.from, 'AppendResp', { term: me.d.term, ok: true, match: matched }, { label: b.entries.length ? `ok ${matched}` : 'ok' })
        break
      }
      case 'AppendResp': {
        if (b.term > me.d.term) return stepDown(sim, me, b.term)
        if (me.d.role !== 'leader' || b.term !== me.d.term) return
        if (b.ok) {
          me.d.match[m.from] = Math.max(me.d.match[m.from] ?? 0, b.match)
          me.d.next[m.from] = me.d.match[m.from] + 1
          advanceCommit(sim, me)
          if (me.d.next[m.from] <= me.d.log.length) sendAppend(sim, me, m.from)
        } else {
          me.d.next[m.from] = Math.max(1, Math.min((me.d.next[m.from] ?? 1) - 1, b.hint + 1))
          sendAppend(sim, me, m.from)
        }
        break
      }
      case 'ClientWrite': {
        if (me.d.role !== 'leader') return reply(sim, me.id, b, { ok: false, hint: me.d.leaderId }, me.d.leaderId ? `try ${me.d.leaderId}` : 'no leader')
        me.d.log.push({ term: me.d.term, val: b.val })
        me.d.pend.push({ idx: me.d.log.length, req: b })
        for (const p of servers(sim)) if (p !== me.id) sendAppend(sim, me, p)
        break
      }
    }
  },
  view(sim, n) {
    if (n.kind === 'client') return { role: 'Client', lines: [`sends to ${n.d.guess}`] }
    const d = n.d
    const role = d.role === 'leader' ? 'Leader' : d.role === 'candidate' ? 'Candidate' : 'Follower'
    const lines = [
      `voted ${d.votedFor ?? '—'}`,
      `log ${d.log.length ? d.log.slice(-4).map((e, i, a) => `${d.log.length - a.length + i + 1}:t${e.term}`).join(' ') : '∅'}`,
      `commit ${d.commit}`,
    ]
    if (n.up && d.role !== 'leader') lines.push(`timeout in ${Math.max(0, d.deadline - sim.t)}`)
    if (d.role === 'candidate') lines.push(`votes ${d.votes.length}/${majority(servers(sim).length)} needed`)
    return { role, badge: `term ${d.term}`, lines, tone: d.role === 'leader' ? 'ok' : d.role === 'candidate' ? 'warn' : undefined }
  },
  metrics(sim) {
    const terms = sim.nodes.filter((n) => n.kind === 'replica').map((n) => n.d.term)
    return { term: Math.max(...terms), elections: sim.g.elections ?? 0, leaders: sim.nodes.filter((n) => n.up && n.d.role === 'leader').length }
  },
  tables(sim) {
    const L: Record<number, string[]> = sim.g.leaders ?? {}
    const terms = Object.keys(L).map(Number).sort((a, b) => b - a).slice(0, 8)
    const t: Table = {
      title: 'Leaders elected per term (latest 8)',
      head: ['term', 'leader(s)', 'safety'],
      rows: terms.map((tm) => [String(tm), L[tm].join(', '), L[tm].length > 1 ? '✗ two leaders' : '✓ one leader']),
      tones: terms.map((tm) => (L[tm].length > 1 ? 'err' : undefined)),
    }
    return [t]
  },
  banner(sim) {
    const L: Record<number, string[]> = sim.g.leaders ?? {}
    const bad = Object.keys(L).filter((k) => L[Number(k)].length > 1)
    if (bad.length) return { tone: 'err', text: `Election safety violated in term ${bad.join(', ')} — a node voted twice because it restarted without its durable votedFor.` }
    const leaders = sim.nodes.filter((n) => n.up && n.d.role === 'leader')
    if (!leaders.length) return { tone: 'warn', text: 'No leader right now: waiting for an election timeout / election in progress.' }
    if (leaders.length > 1) {
      leaders.sort((a, b) => b.d.term - a.d.term)
      return { tone: 'warn', text: `${leaders[0].name} leads term ${leaders[0].d.term}; ${leaders.slice(1).map((l) => `${l.name} (term ${l.d.term})`).join(', ')} still believes it is leader — it cannot commit and will step down when it sees the higher term.` }
    }
    return { tone: 'ok', text: `${leaders[0].name} is leader for term ${leaders[0].d.term}.` }
  },
  buttons(cfg) {
    return [
      { id: 'crash-leader', label: 'Crash the current leader' },
      { id: 'isolate-leader', label: 'Partition the leader into a minority' },
      ...(cfg.opts.clients !== false
        ? [
            { id: 'write', label: 'Client: write' },
            { id: 'workload', arg: 'off', label: 'Pause client writes' },
            { id: 'workload', arg: 'on', label: 'Resume client writes' },
          ]
        : []),
    ]
  },
}

export function currentLeader(sim: Sim) {
  const ls = sim.nodes.filter((n) => n.up && n.kind === 'replica' && n.d.role === 'leader')
  ls.sort((a, b) => b.d.term - a.d.term)
  return ls[0]
}
