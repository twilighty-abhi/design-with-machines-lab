/**
 * Membership experiments: gossip-style heartbeats with a failure detector, and
 * a consistent-hash ring whose membership changes. The ring is an aggregate
 * model (many cache lookups per tick, one sampled request drawn as a message).
 */
import type { Experiment, NodeDef, Sim, SimNode, Table } from './engine.ts'
import { ring } from './engine.ts'

// ===========================================================================
// Gossip heartbeats + failure detection (van Renesse et al. 1998 style)
// ===========================================================================
export interface GossipNode {
  /** Own heartbeat counter. */
  hb: number
  /** Highest counter seen per member. */
  table: Record<string, number>
  /** Tick at which the member's counter last increased (local view). */
  updated: Record<string, number>
  /** Recent inter-arrival times of counter increases per member (phi detector). */
  gaps: Record<string, number[]>
  /** Members this node currently suspects, with the tick it started. */
  suspects: Record<string, number>
}

const LN10 = Math.log(10)

/** Suspicion level φ with the exponential approximation (Cassandra): t / (mean × ln 10). */
export function phi(sinceLast: number, meanGap: number): number {
  return sinceLast / (Math.max(1, meanGap) * LN10)
}

function gossipRound(sim: Sim, me: SimNode<GossipNode>) {
  me.d.hb++
  me.d.table[me.id] = me.d.hb
  me.d.updated[me.id] = sim.t
  const peers = sim.nodes.filter((n) => n.id !== me.id).map((n) => n.id)
  const fanout = Math.min(peers.length, sim.opt<number>('fanout'))
  // pick `fanout` distinct random peers (from this node's member list: it cannot know who is down)
  for (let k = 0; k < fanout; k++) {
    const i = sim.int(0, peers.length - 1)
    const to = peers.splice(i, 1)[0]
    sim.send(me.id, to, 'Gossip', { table: { ...me.d.table } }, { label: `hb ${me.d.hb}` })
  }
}

function meanGap(g: number[] | undefined, def: number) {
  if (!g || !g.length) return def
  return g.reduce((a, b) => a + b, 0) / g.length
}

/** Detector verdict for member m at node `me`. */
function suspicious(sim: Sim, me: SimNode<GossipNode>, m: string): boolean {
  const since = sim.t - (me.d.updated[m] ?? 0)
  if (sim.opt('detector') === 'phi') {
    return phi(since, meanGap(me.d.gaps[m], sim.opt<number>('interval'))) > sim.opt<number>('phiMax')
  }
  return since > sim.opt<number>('tfail')
}

function scheduleRound(sim: Sim, id: string, first = false) {
  const h = sim.opt<number>('interval')
  sim.setTimer(id, 'round', first ? sim.int(1, h) : h, () => {
    gossipRound(sim, sim.node(id))
    scheduleRound(sim, id)
  })
}

interface Detect {
  node: string
  at: number
  first?: number
  all?: number
}

function gossipStats(sim: Sim) {
  const live = sim.nodes.filter((n) => n.up)
  let correct = 0
  let wrong = 0
  for (const n of live) {
    for (const m of Object.keys((n.d as GossipNode).suspects)) {
      if (sim.node(m).up) wrong++
      else correct++
    }
  }
  return { correct, wrong }
}

export const gossip: Experiment<GossipNode> = {
  layout(cfg) {
    const pos = ring(cfg.nodes, 50, 50, 34)
    return pos.map((p, i) => ({ id: `N${i + 1}`, name: `N${i + 1}`, kind: 'replica' as const, x: p.x, y: p.y }))
  },
  init: (n) => ({ hb: 0, table: { [n.id]: 0 }, updated: {}, gaps: {}, suspects: {} }),
  start(sim) {
    sim.g.falseTotal = 0
    sim.g.detects = [] as Detect[]
    for (const n of sim.nodes) {
      for (const m of sim.nodes) {
        n.d.table[m.id] = 0
        n.d.updated[m.id] = 0
      }
      scheduleRound(sim, n.id, true)
    }
  },
  onCrash(sim, n) {
    ;(sim.g.detects as Detect[]).push({ node: n.id, at: sim.t })
  },
  onRestart(sim, n) {
    // a restarted member starts a new counter generation; peers see it as alive once its counter passes theirs
    n.d.hb = Math.max(n.d.hb, ...Object.values(n.d.table), 0)
    for (const m of sim.nodes) {
      if (n.d.table[m.id] === undefined) n.d.table[m.id] = 0
      n.d.updated[m.id] = sim.t
    }
    n.d.suspects = {}
    const d = (sim.g.detects as Detect[]).filter((x) => x.node === n.id && x.all === undefined)
    for (const x of d) x.all = -1 // restarted before everyone noticed
    scheduleRound(sim, n.id, true)
  },
  onMsg(sim, me, m) {
    if (m.type !== 'Gossip') return
    const table = m.body.table as Record<string, number>
    for (const [id, c] of Object.entries(table)) {
      if (id === me.id) continue
      if (c > (me.d.table[id] ?? -1)) {
        const gap = sim.t - (me.d.updated[id] ?? 0)
        const g = (me.d.gaps[id] ??= [])
        g.push(gap)
        if (g.length > 8) g.shift()
        me.d.table[id] = c
        me.d.updated[id] = sim.t
        if (me.d.suspects[id] !== undefined) {
          delete me.d.suspects[id]
          sim.emit(`${me.name}: ${sim.node(id).name} is alive after all (counter ${c}) → suspicion refuted`, 'ok', me.id)
        }
      }
    }
  },
  tick(sim) {
    for (const n of sim.nodes) {
      if (!n.up || n.pausedUntil > sim.t) continue
      const me = n as SimNode<GossipNode>
      for (const m of sim.nodes) {
        if (m.id === me.id || me.d.suspects[m.id] !== undefined) continue
        if (suspicious(sim, me, m.id)) {
          me.d.suspects[m.id] = sim.t
          const correct = !m.up
          if (!correct) sim.g.falseTotal++
          sim.emit(`${me.name} suspects ${m.name}${correct ? '' : ' — FALSE suspicion: it is alive'}`, correct ? 'warn' : 'err', me.id)
        }
      }
    }
    // detection bookkeeping for crashed members
    for (const d of sim.g.detects as Detect[]) {
      if (d.all !== undefined) continue
      const live = sim.nodes.filter((n) => n.up && n.id !== d.node)
      const k = live.filter((n) => (n.d as GossipNode).suspects[d.node] !== undefined).length
      if (k > 0 && d.first === undefined) d.first = sim.t
      if (live.length && k === live.length) {
        d.all = sim.t
        sim.emit(`All ${live.length} live members now suspect ${sim.node(d.node).name}: detected ${sim.t - d.at} ticks after the crash`, 'ok')
      }
    }
  },
  view(sim, n) {
    const s = Object.keys(n.d.suspects).map((id) => sim.node(id).name)
    const by = sim.nodes.filter((o) => o.up && o.id !== n.id && (o.d as GossipNode).suspects[n.id] !== undefined).length
    const lines = [s.length ? `suspects ${s.join(', ')}` : 'suspects nobody']
    if (sim.opt('detector') === 'phi') {
      let worst = 0
      for (const m of sim.nodes) if (m.id !== n.id) worst = Math.max(worst, phi(sim.t - (n.d.updated[m.id] ?? 0), meanGap(n.d.gaps[m.id], sim.opt<number>('interval'))))
      lines.push(`max φ ${worst.toFixed(1)}`)
    }
    if (by) lines.push(`suspected by ${by}`)
    return { role: 'Member', badge: `hb ${n.d.hb}`, lines, tone: n.up && by ? 'err' : s.length ? 'warn' : undefined }
  },
  metrics(sim) {
    const { correct, wrong } = gossipStats(sim)
    return { correct, wrong, falseTotal: sim.g.falseTotal }
  },
  tables(sim): Table[] {
    const ds = sim.g.detects as Detect[]
    const rows = ds.map((d) => [
      sim.node(d.node).name,
      `t=${d.at}`,
      d.first === undefined ? '—' : `+${d.first - d.at}`,
      d.all === undefined ? 'not yet' : d.all < 0 ? 'restarted first' : `+${d.all - d.at}`,
    ])
    const tables: Table[] = []
    if (rows.length) tables.push({ title: 'Crashes and detection time (ticks after the crash)', head: ['member', 'crashed', 'first suspicion', 'all live members'], rows: rows.slice(-8) })
    const viewer = sim.nodes.find((n) => n.up)
    if (viewer) {
      const v = viewer as SimNode<GossipNode>
      tables.push({
        title: `${v.name}'s heartbeat table`,
        head: ['member', 'counter', 'last increase', 'verdict'],
        rows: sim.nodes.map((m) => [
          m.name,
          String(v.d.table[m.id] ?? 0),
          m.id === v.id ? 'self' : `${sim.t - (v.d.updated[m.id] ?? 0)} ticks ago`,
          m.id === v.id ? '' : v.d.suspects[m.id] !== undefined ? (m.up ? 'SUSPECT (wrong)' : 'SUSPECT') : 'alive',
        ]),
        tones: sim.nodes.map((m) => (v.d.suspects[m.id] !== undefined ? (m.up ? 'err' : 'warn') : undefined)),
      })
    }
    return tables
  },
  banner(sim) {
    const { correct, wrong } = gossipStats(sim)
    if (wrong) return { tone: 'err', text: `${wrong} false suspicion(s) right now: live members are believed dead (pause, loss or a timeout that is too short).` }
    const pending = (sim.g.detects as Detect[]).filter((d) => d.all === undefined)
    if (pending.length) return { tone: 'warn', text: `Crash not yet detected everywhere: ${correct} member(s) suspect the crashed node so far. News spreads by gossip, a few rounds at a time.` }
    return { tone: 'info', text: `Every member gossips its heartbeat table to ${sim.opt('fanout')} random peer(s) every ${sim.opt('interval')} ticks. Crash or pause a member.` }
  },
}

// ===========================================================================
// Consistent-hash ring (vs mod N) with membership changes
// ===========================================================================
export const RING_SLOTS = 6
export const RING_KEYS = 600

/** FNV-1a 32-bit (deterministic, same in Go's hash/fnv). */
export function fnv32a(s: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h >>> 0
}
/** Final avalanche so similar strings ("C1#0", "C1#1") spread around the ring. */
function mix(h: number): number {
  h ^= h >>> 16
  h = Math.imul(h, 0x85ebca6b) >>> 0
  h ^= h >>> 13
  h = Math.imul(h, 0xc2b2ae35) >>> 0
  h ^= h >>> 16
  return h >>> 0
}
export const hashOf = (s: string) => mix(fnv32a(s))

export type Scheme = 'ring' | 'modn'

/** Owner of every key for a membership list (ids in a stable order). */
export function assign(members: string[], scheme: Scheme, vnodes: number, keys = RING_KEYS): string[] {
  if (!members.length) return Array(keys).fill('')
  if (scheme === 'modn') {
    return Array.from({ length: keys }, (_, k) => members[hashOf('key-' + k) % members.length])
  }
  const pts: { h: number; id: string }[] = []
  for (const m of members) for (let v = 0; v < vnodes; v++) pts.push({ h: hashOf(`${m}#${v}`), id: m })
  pts.sort((a, b) => a.h - b.h || (a.id < b.id ? -1 : 1))
  return Array.from({ length: keys }, (_, k) => {
    const h = hashOf('key-' + k)
    let lo = 0
    let hi = pts.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (pts[mid].h < h) lo = mid + 1
      else hi = mid
    }
    return pts[lo === pts.length ? 0 : lo].id
  })
}

export interface CacheNode {
  inRing: boolean
  /** Keys cached on this node. */
  cached: Set<number>
  hits: number
  misses: number
}

interface Change {
  t: number
  what: string
  moved: number
  from: Record<string, number>
  to: Record<string, number>
}

function members(sim: Sim): string[] {
  return sim.nodes.filter((n) => n.kind !== 'client' && n.up && (n.d as CacheNode).inRing).map((n) => n.id)
}

function reassign(sim: Sim, what: string) {
  const owners = assign(members(sim), sim.opt<Scheme>('scheme'), sim.opt<number>('vnodes'))
  const old = sim.g.owners as string[]
  const ch: Change = { t: sim.t, what, moved: 0, from: {}, to: {} }
  owners.forEach((o, k) => {
    if (o !== old[k]) {
      ch.moved++
      ch.from[old[k] || '—'] = (ch.from[old[k] || '—'] ?? 0) + 1
      ch.to[o || '—'] = (ch.to[o || '—'] ?? 0) + 1
    }
  })
  sim.g.owners = owners
  ;(sim.g.changes as Change[]).push(ch)
  sim.g.lastMoved = Math.round((100 * ch.moved) / RING_KEYS)
  const names = (r: Record<string, number>) => Object.entries(r).map(([id, c]) => `${id === '—' ? '—' : sim.node(id).name} ${c}`).join(', ')
  sim.emit(`${what}: ${ch.moved} of ${RING_KEYS} keys (${sim.g.lastMoved}%) change owner. From: ${names(ch.from) || 'none'}. To: ${names(ch.to) || 'none'}`, ch.moved / RING_KEYS > 0.5 ? 'err' : 'warn')
}

export const hashRing: Experiment<CacheNode> = {
  layout(cfg) {
    const pos = ring(RING_SLOTS, 60, 50, 34)
    const defs: NodeDef[] = [{ id: 'CL', name: 'Client', kind: 'client', x: 6, y: 50, fixed: true }]
    pos.forEach((p, i) => defs.push({ id: `C${i + 1}`, name: `C${i + 1}`, kind: i < cfg.nodes ? 'replica' : 'queue', x: p.x, y: p.y, fixed: i >= cfg.nodes }))
    return defs
  },
  init: (n, cfg) => ({ inRing: n.kind === 'replica' && Number(n.id.slice(1)) <= cfg.nodes, cached: new Set(), hits: 0, misses: 0 }),
  persist: (d) => ({ cached: d.cached, inRing: d.inRing }),
  start(sim) {
    sim.g.changes = []
    sim.g.lastMoved = 0
    sim.g.hitWin = [] as number[]
    sim.g.owners = assign(members(sim), sim.opt<Scheme>('scheme'), sim.opt<number>('vnodes'))
    // caches start warm: every node holds the keys it owns
    ;(sim.g.owners as string[]).forEach((o, k) => o && (sim.node<CacheNode>(o).d.cached.add(k)))
  },
  onAction(sim, a) {
    if (a.id === 'add') {
      const spare = sim.nodes.find((n) => n.kind !== 'client' && !(n.d as CacheNode).inRing && n.up)
      if (!spare) return sim.emit('No spare node left to add', 'info')
      ;(spare.d as CacheNode).inRing = true
      spare.d.cached = new Set()
      spare.kind = 'replica'
      spare.fixed = false
      reassign(sim, `${spare.name} joins (empty cache)`)
    }
    if (a.id === 'remove') {
      const inRing = sim.nodes.filter((n) => n.kind !== 'client' && (n.d as CacheNode).inRing && n.up)
      if (inRing.length <= 1) return sim.emit('Keep at least one node in the ring', 'info')
      const last = inRing[inRing.length - 1]
      ;(last.d as CacheNode).inRing = false
      last.kind = 'queue'
      last.fixed = true
      reassign(sim, `${last.name} leaves gracefully`)
    }
  },
  onCrash(sim, n) {
    ;(sim.g.wasIn ??= {})[n.id] = n.d.inRing
    if (n.d.inRing) reassign(sim, `${n.name} crashed and is dropped from the ring`)
  },
  onRestart(sim, n, durable) {
    n.d.inRing = !!sim.g.wasIn?.[n.id]
    if (n.d.inRing) reassign(sim, `${n.name} rejoins${durable ? ' with its old cache' : ' with an empty cache'}`)
  },
  onMsg() {},
  tick(sim) {
    const owners = sim.g.owners as string[]
    const reqs = sim.opt<number>('rps')
    let hit = 0
    let sample: { k: number; o: string; ok: boolean } | null = null
    for (let i = 0; i < reqs; i++) {
      const k = sim.int(0, RING_KEYS - 1)
      const o = owners[k]
      if (!o) continue
      const n = sim.node<CacheNode>(o)
      const ok = n.d.cached.has(k)
      if (ok) {
        hit++
        n.d.hits++
      } else {
        n.d.misses++
        n.d.cached.add(k) // miss: load from the database and fill
      }
      if (i === 0) sample = { k, o, ok }
    }
    const w = sim.g.hitWin as number[]
    w.push(reqs ? hit / reqs : 1)
    if (w.length > 5) w.shift()
    if (sample && sim.t % 3 === 0) sim.send('CL', sample.o, 'Get', {}, { label: `key-${sample.k} ${sample.ok ? 'hit' : 'miss'}`, reliable: true })
  },
  view(sim, n) {
    if (n.kind === 'client') return { role: 'Client', lines: [`${sim.opt('rps')} lookups / tick`] }
    const d = n.d
    if (!d.inRing) return { role: 'Spare', lines: ['not in the ring'] }
    const owned = (sim.g.owners as string[]).filter((o) => o === n.id).length
    const share = Math.round((100 * owned) / RING_KEYS)
    const ideal = 100 / Math.max(1, members(sim).length)
    return {
      role: 'Cache',
      badge: `${share}% keys`,
      lines: [`owns ${owned} keys`, `cached ${d.cached.size}`],
      tone: share > ideal * 1.5 ? 'warn' : undefined,
    }
  },
  metrics(sim) {
    const owners = sim.g.owners as string[]
    const ms = members(sim)
    const shares = ms.map((m) => (100 * owners.filter((o) => o === m).length) / RING_KEYS)
    const w = sim.g.hitWin as number[]
    return {
      hitRate: Math.round((100 * w.reduce((a, b) => a + b, 0)) / Math.max(1, w.length)),
      lastMoved: sim.g.lastMoved,
      maxShare: Math.round(Math.max(0, ...shares)),
      minShare: Math.round(shares.length ? Math.min(...shares) : 0),
      ideal: Math.round(100 / Math.max(1, ms.length)),
    }
  },
  tables(sim) {
    const owners = sim.g.owners as string[]
    const ms = members(sim)
    const rows = ms.map((m) => {
      const n = sim.node<CacheNode>(m)
      const owned = owners.filter((o) => o === m).length
      return [n.name, String(owned), `${Math.round((100 * owned) / RING_KEYS)}%`, String(n.d.cached.size), String(n.d.hits), String(n.d.misses)]
    })
    const ch = (sim.g.changes as Change[]).map((c) => [`t=${c.t}`, c.what, `${c.moved} (${Math.round((100 * c.moved) / RING_KEYS)}%)`])
    const t: Table[] = [{ title: `Key ownership (${RING_KEYS} keys, ${sim.opt('scheme') === 'modn' ? 'hash mod N' : `ring, ${sim.opt('vnodes')} vnode(s) each`})`, head: ['node', 'keys', 'share', 'cached', 'hits', 'misses'], rows }]
    if (ch.length) t.push({ title: 'Membership changes', head: ['at', 'change', 'keys moved'], rows: ch.slice(-6), tones: (sim.g.changes as Change[]).slice(-6).map((c) => (c.moved / RING_KEYS > 0.5 ? 'err' : undefined)) })
    return t
  },
  banner(sim) {
    const ch = sim.g.changes as Change[]
    const last = ch[ch.length - 1]
    const mod = sim.opt('scheme') === 'modn'
    if (last) {
      const pct = Math.round((100 * last.moved) / RING_KEYS)
      return { tone: pct > 50 ? 'err' : 'ok', text: `${last.what}: ${pct}% of keys moved${mod ? ' (hash mod N remaps almost everything)' : ' (only the arcs next to the changed node)'}. Moved keys miss until refilled.` }
    }
    return { tone: 'info', text: mod ? 'Hash mod N: owner = hash(key) % number of nodes. Add a node and count the moves.' : 'Consistent hashing: owner = first node point clockwise from the key. Add or remove a node.' }
  },
  buttons: () => [
    { id: 'add', label: 'Add a node', help: 'A spare node joins the ring with an empty cache' },
    { id: 'remove', label: 'Remove the last node', help: 'The most recently listed node leaves gracefully' },
  ],
}
