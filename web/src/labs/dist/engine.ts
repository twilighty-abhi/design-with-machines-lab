/**
 * Deterministic discrete-event simulator for the distributed systems lab.
 *
 * A run is a pure function of (experiment, config, seed, injected actions,
 * horizon): `run()` replays from t=0 and returns one Frame per tick. Time is an
 * abstract integer "tick". Randomness (latency jitter, message loss, election
 * timeouts, workload) comes from one seeded PRNG, so a run is reproducible and
 * "reshuffle seed" shows another possible execution. Injecting a failure means
 * appending an action at the current tick and replaying: everything before that
 * tick is identical, everything after reacts to the failure.
 *
 * The network: every message gets latency = link base latency ± jitter (min 1
 * tick). It is lost with probability `loss`, dropped if the endpoints are on
 * different sides of a partition (checked at send and at delivery), and
 * dropped if the receiver is down when it arrives. A crashed node loses its
 * timers and in-flight work; a restart either keeps its durable state (what
 * the experiment's `persist` returns) or comes back empty. A paused node (GC
 * pause, VM freeze) handles nothing until the pause ends, then catches up.
 *
 * Pure TS (no DOM, no JSX) so the tests run with `node engine.test.ts`.
 */

/** mulberry32: tiny seeded PRNG (same algorithm as viz/c/sim.ts). */
export function rng(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export type NodeKind =
  | 'replica' | 'client' | 'coordinator' | 'service' | 'queue' | 'lock' | 'storage' | 'producer' | 'consumer' | 'server'

export interface NodeDef {
  id: string
  name: string
  kind: NodeKind
  /** Layout position, 0..100 on both axes. */
  x: number
  y: number
  /** Clients and producers are not partitioned or crashed through the generic controls. */
  fixed?: boolean
  /** For fixed nodes: by default they stay on the same partition side as this node. */
  home?: string
}

export interface SimNode<D = any> extends NodeDef {
  up: boolean
  /** Bumped on crash and restart; timers and in-flight local work from an old epoch are ignored. */
  epoch: number
  pausedUntil: number
  /** Local clock offset in ticks: local time = t + skew. */
  skew: number
  downSince: number | null
  d: D
  timers: Record<string, number>
}

export interface Msg {
  id: number
  from: string
  to: string
  type: string
  label: string
  body: any
  sentAt: number
  /** Delivery tick, or the tick at which the message is dropped. */
  arriveAt: number
  fate: 'ok' | 'lost' | 'partition'
}

export type LogLevel = 'info' | 'ok' | 'warn' | 'err' | 'net' | 'fault'
export interface LogEntry {
  t: number
  text: string
  level: LogLevel
  node?: string
}

export type OpStatus = 'pending' | 'ok' | 'fail' | 'stale'
export interface Op {
  id: number
  client: string
  kind: string
  label: string
  start: number
  end?: number
  status: OpStatus
  result?: string
  /** Later annotations (e.g. an acknowledged write lost in a failover). */
  notes?: { t: number; text: string }[]
}

export interface NetCfg {
  latency: number
  jitter: number
  loss: number
}

export type Action =
  | { t: number; kind: 'crash'; node: string }
  | { t: number; kind: 'restart'; node: string; durable: boolean }
  | { t: number; kind: 'pause'; node: string; ticks: number }
  | { t: number; kind: 'skew'; node: string; skew: number }
  | { t: number; kind: 'partition'; groups: Record<string, number> }
  | { t: number; kind: 'heal' }
  | { t: number; kind: 'net'; net: Partial<NetCfg> }
  | { t: number; kind: 'link'; a: string; b: string; latency: number | null }
  | { t: number; kind: 'custom'; id: string; arg?: string }

export type OptVal = string | number | boolean
export interface RunCfg {
  seed: number
  nodes: number
  net: NetCfg
  opts: Record<string, OptVal>
}

export interface NodeView {
  id: string
  name: string
  kind: NodeKind
  x: number
  y: number
  up: boolean
  paused: boolean
  skew: number
  group: number
  fixed: boolean
  home?: string
  /** Role text, e.g. "Leader", "Follower", "Candidate", "Coordinator". Always shown as text. */
  role?: string
  /** Short status chip, e.g. "term 3", "v7". */
  badge?: string
  lines: string[]
  tone?: 'ok' | 'warn' | 'err'
}
export interface MsgView {
  id: number
  from: string
  to: string
  type: string
  label: string
  /** Progress along the link 0..1 at this tick. */
  p: number
  doomed: boolean
}
export interface DropView {
  from: string
  to: string
  type: string
  p: number
  why: string
}
export interface Table {
  title: string
  head: string[]
  rows: string[][]
  /** Optional row tones for emphasis (also expressed in the row text). */
  tones?: ('ok' | 'warn' | 'err' | undefined)[]
}
export interface EdgeView {
  from: string
  to: string
  label?: string
}
export interface Frame {
  t: number
  nodes: NodeView[]
  msgs: MsgView[]
  drops: DropView[]
  edges: EdgeView[]
  metrics: Record<string, number>
  tables: Table[]
  banner?: { tone: 'ok' | 'warn' | 'err' | 'info'; text: string }
  logLen: number
  opsLen: number
  net: NetCfg
  partitioned: boolean
}

export interface ButtonDef {
  id: string
  label: string
  arg?: string
  help?: string
}

/** The protocol half of an experiment (guided text lives in content.ts). */
export interface Experiment<D = any> {
  layout(cfg: RunCfg): NodeDef[]
  /** Fresh (empty) state of a node. */
  init(node: NodeDef, cfg: RunCfg): D
  /** The part of the state that survives a durable restart. Default: nothing. */
  persist?(d: D, node: SimNode<D>): Partial<D>
  start(sim: Sim): void
  onMsg(sim: Sim, node: SimNode<D>, msg: Msg): void
  onAction?(sim: Sim, a: Extract<Action, { kind: 'custom' }>): void
  onCrash?(sim: Sim, node: SimNode<D>): void
  onRestart?(sim: Sim, node: SimNode<D>, durable: boolean): void
  /** Called once per tick after events (aggregate models). */
  tick?(sim: Sim): void
  view(sim: Sim, node: SimNode<D>): Omit<NodeView, 'id' | 'name' | 'kind' | 'x' | 'y' | 'up' | 'paused' | 'skew' | 'group' | 'fixed' | 'home'>
  metrics?(sim: Sim): Record<string, number>
  tables?(sim: Sim): Table[]
  edges?(sim: Sim): EdgeView[]
  banner?(sim: Sim): Frame['banner']
  buttons?(cfg: RunCfg): ButtonDef[]
}

interface Ev {
  t: number
  seq: number
  node?: string
  epoch?: number
  fn: () => void
}

export class Sim {
  t = 0
  rand: () => number
  cfg: RunCfg
  exp: Experiment
  nodes: SimNode[] = []
  byId = new Map<string, SimNode>()
  net: NetCfg
  links: Record<string, number> = {}
  groups: Record<string, number> | null = null
  inflight: Msg[] = []
  drops: DropView[] = []
  log: LogEntry[] = []
  ops: Op[] = []
  /** Free-form per-run state for experiments (history for checks, oracles...). */
  g: Record<string, any> = {}
  private q: Ev[] = []
  private seq = 0
  private msgSeq = 0

  constructor(exp: Experiment, cfg: RunCfg) {
    this.exp = exp
    this.cfg = cfg
    this.rand = rng(cfg.seed)
    this.net = { ...cfg.net }
    for (const def of exp.layout(cfg)) {
      const n: SimNode = { ...def, up: true, epoch: 0, pausedUntil: 0, skew: 0, downSince: null, d: exp.init(def, cfg), timers: {} }
      this.nodes.push(n)
      this.byId.set(n.id, n)
    }
  }

  node<D = any>(id: string): SimNode<D> {
    const n = this.byId.get(id)
    if (!n) throw new Error('unknown node ' + id)
    return n as SimNode<D>
  }
  opt<T extends OptVal>(key: string): T {
    return this.cfg.opts[key] as T
  }
  /** Uniform integer in [lo, hi]. */
  int(lo: number, hi: number): number {
    return lo + Math.floor(this.rand() * (hi - lo + 1))
  }
  /** Local clock reading of a node (true time + its skew). */
  now(id: string): number {
    return this.t + this.node(id).skew
  }
  emit(text: string, level: LogLevel = 'info', node?: string) {
    this.log.push({ t: this.t, text, level, node })
  }

  private push(e: Omit<Ev, 'seq'>) {
    const ev: Ev = { ...e, seq: this.seq++ }
    // insertion keeps the queue sorted by (t, seq); queues stay small.
    let i = this.q.length
    while (i > 0 && (this.q[i - 1].t > ev.t || (this.q[i - 1].t === ev.t && this.q[i - 1].seq > ev.seq))) i--
    this.q.splice(i, 0, ev)
  }

  /** Run fn after `delay` ticks (global: workloads, oracles). */
  at(delay: number, fn: () => void) {
    this.push({ t: this.t + Math.max(0, delay), fn })
  }

  /**
   * (Re)arm a named timer on a node. Re-arming replaces the previous timer of
   * the same name. Timers die with a crash; a pause delays them.
   */
  setTimer(nodeId: string, name: string, delay: number, fn: () => void) {
    const n = this.node(nodeId)
    const token = this.seq + 1
    n.timers[name] = token
    this.push({
      t: this.t + Math.max(1, delay),
      node: nodeId,
      epoch: n.epoch,
      fn: () => {
        if (n.timers[name] !== token) return
        delete n.timers[name]
        fn()
      },
    })
  }
  clearTimer(nodeId: string, name: string) {
    delete this.node(nodeId).timers[name]
  }
  hasTimer(nodeId: string, name: string) {
    return name in this.node(nodeId).timers
  }

  sameSide(a: string, b: string): boolean {
    if (!this.groups) return true
    return (this.groups[a] ?? 0) === (this.groups[b] ?? 0)
  }

  latency(a: string, b: string): number {
    const key = a < b ? `${a}|${b}` : `${b}|${a}`
    const base = this.links[key] ?? this.net.latency
    const j = this.net.jitter
    return Math.max(1, Math.round(base + (this.rand() * 2 - 1) * j))
  }

  /** Send a message. `extra` adds fixed delay (e.g. replication lag). */
  send(from: string, to: string, type: string, body: any = {}, opt: { label?: string; extra?: number; reliable?: boolean; lose?: boolean } = {}) {
    const src = this.node(from)
    if (!src.up) return
    const lat = this.latency(from, to) + (opt.extra ?? 0)
    const lost = !!opt.lose || (!opt.reliable && this.net.loss > 0 && this.rand() < this.net.loss)
    const cut = !this.sameSide(from, to)
    const fate: Msg['fate'] = cut ? 'partition' : lost ? 'lost' : 'ok'
    const m: Msg = {
      id: ++this.msgSeq,
      from,
      to,
      type,
      label: opt.label ?? type,
      body,
      sentAt: this.t,
      arriveAt: this.t + (fate === 'ok' ? lat : Math.max(1, Math.round(lat / 2))),
      fate,
    }
    this.inflight.push(m)
    this.push({ t: m.arriveAt, fn: () => this.deliver(m) })
  }

  private dropMsg(m: Msg, why: string) {
    this.drops.push({ from: m.from, to: m.to, type: m.type, p: m.fate === 'ok' ? 1 : 0.5, why })
  }

  private deliver(m: Msg) {
    this.inflight = this.inflight.filter((x) => x !== m)
    if (m.fate === 'lost') return this.dropMsg(m, 'lost')
    if (m.fate === 'partition' || !this.sameSide(m.from, m.to)) return this.dropMsg(m, 'partition')
    const dst = this.byId.get(m.to)
    if (!dst || !dst.up) return this.dropMsg(m, 'node down')
    if (dst.pausedUntil > this.t) {
      // A paused process does not read its socket; the message waits in the buffer.
      const ev = { t: dst.pausedUntil, node: dst.id, epoch: dst.epoch, fn: () => this.exp.onMsg(this, dst, m) }
      this.push(ev)
      return
    }
    this.exp.onMsg(this, dst, m)
  }

  private fire(e: Ev) {
    if (e.node !== undefined) {
      const n = this.byId.get(e.node)!
      if (!n.up || n.epoch !== e.epoch) return
      if (n.pausedUntil > this.t) {
        this.push({ ...e, t: n.pausedUntil })
        return
      }
    }
    e.fn()
  }

  crash(id: string) {
    const n = this.node(id)
    if (!n.up) return
    n.up = false
    n.epoch++
    n.timers = {}
    n.downSince = this.t
    n.pausedUntil = 0
    this.emit(`${n.name} crashed`, 'fault', id)
    this.exp.onCrash?.(this, n)
  }

  restart(id: string, durable: boolean) {
    const n = this.node(id)
    if (n.up) return
    const fresh = this.exp.init(n, this.cfg)
    const kept = durable && this.exp.persist ? this.exp.persist(n.d, n) : {}
    n.d = { ...fresh, ...kept }
    n.up = true
    n.epoch++
    n.timers = {}
    n.downSince = null
    this.emit(`${n.name} restarted ${durable ? 'with its durable state' : 'with EMPTY state (disk lost)'}`, 'fault', id)
    this.exp.onRestart?.(this, n, durable)
  }

  apply(a: Action) {
    switch (a.kind) {
      case 'crash':
        if (this.byId.has(a.node)) this.crash(a.node)
        break
      case 'restart':
        if (this.byId.has(a.node)) this.restart(a.node, a.durable)
        break
      case 'pause': {
        const n = this.byId.get(a.node)
        if (n && n.up) {
          n.pausedUntil = this.t + a.ticks
          this.emit(`${n.name} paused for ${a.ticks} ticks (stop-the-world GC / VM freeze)`, 'fault', n.id)
        }
        break
      }
      case 'skew': {
        const n = this.byId.get(a.node)
        if (n) {
          n.skew = a.skew
          this.emit(`${n.name} clock skew set to ${a.skew >= 0 ? '+' : ''}${a.skew} ticks`, 'fault', n.id)
        }
        break
      }
      case 'partition': {
        this.groups = { ...a.groups }
        const sides = new Map<number, string[]>()
        for (const n of this.nodes) {
          const g = this.groups[n.id] ?? 0
          if (!sides.has(g)) sides.set(g, [])
          sides.get(g)!.push(n.name)
        }
        this.emit(`Network partition: ${[...sides.values()].map((s) => '{' + s.join(', ') + '}').join(' | ')}`, 'fault')
        break
      }
      case 'heal':
        if (this.groups) this.emit('Partition healed: all links work again', 'fault')
        this.groups = null
        break
      case 'net':
        this.net = { ...this.net, ...a.net }
        this.emit(`Network: latency ${this.net.latency}, jitter ±${this.net.jitter}, loss ${Math.round(this.net.loss * 100)}%`, 'fault')
        break
      case 'link': {
        const key = a.a < a.b ? `${a.a}|${a.b}` : `${a.b}|${a.a}`
        if (a.latency === null) delete this.links[key]
        else this.links[key] = a.latency
        const na = this.byId.get(a.a)?.name ?? a.a
        const nb = this.byId.get(a.b)?.name ?? a.b
        this.emit(a.latency === null ? `Link ${na}–${nb} back to default latency` : `Link ${na}–${nb} latency set to ${a.latency}`, 'fault')
        break
      }
      case 'custom':
        this.exp.onAction?.(this, a)
        break
    }
  }

  /** Start a client operation for the history table. */
  op(client: string, kind: string, label: string): Op {
    const o: Op = { id: this.ops.length + 1, client, kind, label, start: this.t, status: 'pending' }
    this.ops.push(o)
    return o
  }
  note(o: Op, text: string) {
    ;(o.notes ??= []).push({ t: this.t, text })
  }
  finish(o: Op, status: Exclude<OpStatus, 'pending'>, result?: string) {
    if (o.status !== 'pending') return
    o.status = status
    o.end = this.t
    o.result = result
    const who = this.byId.get(o.client)?.name ?? o.client
    const word = status === 'ok' ? 'ok' : status === 'stale' ? 'STALE' : 'FAILED'
    this.emit(`${who}: ${o.label} → ${word}${result ? ` (${result})` : ''}`, status === 'ok' ? 'ok' : status === 'stale' ? 'err' : 'warn', o.client)
  }

  /** Process every event scheduled for the current tick. */
  step() {
    while (this.q.length && this.q[0].t <= this.t) {
      const e = this.q.shift()!
      this.fire(e)
    }
    this.exp.tick?.(this)
  }

  frame(): Frame {
    const exp = this.exp
    const nodes: NodeView[] = this.nodes.map((n) => ({
      id: n.id,
      name: n.name,
      kind: n.kind,
      x: n.x,
      y: n.y,
      up: n.up,
      paused: n.up && n.pausedUntil > this.t,
      skew: n.skew,
      group: this.groups ? (this.groups[n.id] ?? 0) : 0,
      fixed: !!n.fixed,
      home: n.home,
      ...exp.view(this, n),
    }))
    const msgs: MsgView[] = this.inflight
      .filter((m) => m.sentAt <= this.t)
      .map((m) => {
        const span = Math.max(1, m.arriveAt - m.sentAt)
        const frac = (this.t - m.sentAt) / span
        return { id: m.id, from: m.from, to: m.to, type: m.type, label: m.label, p: m.fate === 'ok' ? frac : frac * 0.5, doomed: m.fate !== 'ok' }
      })
    return {
      t: this.t,
      nodes,
      msgs,
      drops: this.drops,
      edges: exp.edges?.(this) ?? [],
      metrics: exp.metrics?.(this) ?? {},
      tables: exp.tables?.(this) ?? [],
      banner: exp.banner?.(this),
      logLen: this.log.length,
      opsLen: this.ops.length,
      net: { ...this.net },
      partitioned: !!this.groups,
    }
  }
}

export interface RunResult {
  frames: Frame[]
  log: LogEntry[]
  ops: Op[]
  sim: Sim
}

/** Replay a whole run deterministically. */
export function run(exp: Experiment, cfg: RunCfg, actions: Action[], horizon: number): RunResult {
  const sim = new Sim(exp, cfg)
  const byT = new Map<number, Action[]>()
  for (const a of actions) {
    if (!byT.has(a.t)) byT.set(a.t, [])
    byT.get(a.t)!.push(a)
  }
  const frames: Frame[] = []
  exp.start(sim)
  for (let t = 0; t <= horizon; t++) {
    sim.t = t
    sim.drops = []
    for (const a of byT.get(t) ?? []) sim.apply(a)
    sim.step()
    frames.push(sim.frame())
  }
  return { frames, log: sim.log, ops: sim.ops, sim }
}

/** Helpers shared by experiments. */
export const majority = (n: number) => Math.floor(n / 2) + 1
export function liveIds(sim: Sim, kind: NodeKind) {
  return sim.nodes.filter((n) => n.kind === kind && n.up).map((n) => n.id)
}
export function idsOf(sim: Sim, kind: NodeKind) {
  return sim.nodes.filter((n) => n.kind === kind).map((n) => n.id)
}
/** Circle layout for `n` nodes around (cx, cy). */
export function ring(n: number, cx = 50, cy = 46, r = 32, start = -90): { x: number; y: number }[] {
  return Array.from({ length: n }, (_, i) => {
    const a = ((start + (360 * i) / n) * Math.PI) / 180
    return { x: Math.round(cx + r * Math.cos(a)), y: Math.round(cy + r * Math.sin(a)) }
  })
}
