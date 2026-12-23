/**
 * Deterministic discrete-event simulator for small Go concurrency programs.
 *
 * Goroutines are state machines over a tiny instruction set. Each tick the
 * scheduler picks ONE runnable goroutine (seeded PRNG) and executes one
 * instruction, so a run is one possible interleaving. Channel, mutex and
 * WaitGroup semantics follow the Go spec / runtime behavior that a learner can
 * observe (rendezvous, buffering, close, panics, deadlock detection).
 *
 * Pure TS (no JSX, no DOM) so it runs under `node file.ts` for tests.
 */

export type Val = number | string | boolean | null
export type Env = Record<string, Val>
export type Ex<T> = T | ((env: Env) => T)

export function ev<T>(x: Ex<T>, env: Env): T {
  return typeof x === 'function' ? (x as (e: Env) => T)(env) : x
}

export type SelCase =
  | { kind: 'recv'; ch: Ex<string>; into?: string; okInto?: string; to?: string }
  | { kind: 'send'; ch: Ex<string>; val: Ex<Val>; to?: string }
  | { kind: 'after'; n: number; to?: string }

export type Instr =
  | { op: 'make'; ch: Ex<string>; line: number }
  | { op: 'send'; ch: Ex<string>; val: Ex<Val>; line: number }
  | { op: 'recv'; ch: Ex<string>; into?: string; okInto?: string; line: number }
  | { op: 'close'; ch: Ex<string>; line: number }
  | { op: 'lock'; m: string; line: number }
  | { op: 'unlock'; m: string; line: number }
  /** sync.RWMutex: RLock / RUnlock / Lock / Unlock on a named RW mutex */
  | { op: 'rlock'; rw: string; line: number }
  | { op: 'runlock'; rw: string; line: number }
  | { op: 'wlock'; rw: string; line: number }
  | { op: 'wunlock'; rw: string; line: number }
  | { op: 'wgAdd'; wg: string; n: Ex<number>; line: number }
  | { op: 'wgDone'; wg: string; line: number }
  | { op: 'wgWait'; wg: string; line: number }
  | { op: 'sleep'; n: Ex<number>; line: number }
  | { op: 'work'; n: Ex<number>; line: number; what?: string }
  | { op: 'print'; text: Ex<string>; line: number }
  | { op: 'select'; cases: SelCase[]; dflt?: string | true; line: number }
  | { op: 'load'; v: string; into: string; line: number }
  | { op: 'store'; v: string; val: Ex<Val>; line: number }
  | { op: 'go'; proc: string; args?: Ex<Env>; name?: Ex<string>; line: number }
  | { op: 'return'; line: number }
  // free (no tick) control ops
  | { op: 'label'; name: string }
  | { op: 'jmp'; to: string }
  | { op: 'if'; cond: (env: Env) => boolean; to: string }
  | { op: 'set'; local: string; val: Ex<Val> }

export interface ChanDecl {
  name: string
  cap: number
  zero: Val
  /** Visible from the start (otherwise appears at its `make`). */
  made?: boolean
}

export interface ProgramDef {
  procs: Record<string, Instr[]>
  main: string
  chans?: ChanDecl[]
  mutexes?: string[]
  /** sync.RWMutex names */
  rwmutexes?: string[]
  wgs?: string[]
  vars?: { name: string; val: Val }[]
  maxTicks?: number
  /** Probability the scheduler keeps running the goroutine that ran last tick (models time slices). */
  sticky?: number
}

export type GStatus = 'runnable' | 'blocked' | 'sleeping' | 'done' | 'killed' | 'panicked'

interface Pending {
  kind: 'send' | 'recv' | 'select' | 'lock' | 'wait'
  ch?: string
  val?: Val
  into?: string
  okInto?: string
  cases?: { c: SelCase; ch?: string; val?: Val }[]
  deadline?: number
  afterTo?: string | undefined
}

interface G {
  id: number
  name: string
  proc: string
  pc: number
  env: Env
  status: GStatus
  reason?: string
  detail?: string
  wake?: number
  pending?: Pending
  workLeft?: number
  /** tick of the current block (for FIFO tie-breaks / display) */
  since?: number
}

interface Ch {
  name: string
  cap: number
  zero: Val
  made: boolean
  closed: boolean
  buf: Val[]
  sendq: number[]
  recvq: number[]
}

export interface GView {
  id: number
  name: string
  status: GStatus
  reason?: string
  detail?: string
  line?: number
  env: Env
}
export interface ChanView {
  name: string
  cap: number
  made: boolean
  closed: boolean
  buf: Val[]
  sendq: { g: number; val?: Val }[]
  recvq: number[]
}
export interface RWMutexView {
  name: string
  writer: number | null
  readers: number[]
  waitR: number[]
  waitW: number[]
  peakReaders: number
}
export interface Transfer {
  ch: string
  val: Val
  from: number
  /** goroutine id that received directly, or 'buffer' */
  to: number | 'buffer'
}
export interface Ended {
  kind: 'exit' | 'panic' | 'deadlock' | 'fatal' | 'limit'
  /** Lines exactly as the real program prints them on stderr (first lines). */
  message: string[]
}
export interface Snapshot {
  t: number
  /** goroutine that executed an instruction this tick (null = idle tick) */
  ran: number | null
  gs: GView[]
  chans: ChanView[]
  mutexes: { name: string; owner: number | null; waitq: number[] }[]
  /**
   * sync.RWMutex state: the writer holding it, the readers holding it, the
   * goroutines blocked in RLock (waitR) and in Lock (waitW), and the largest
   * number of readers that held it at the same time so far.
   */
  rwmutexes: RWMutexView[]
  wgs: { name: string; n: number; waiters: number[] }[]
  vars: { name: string; val: Val; lastBy?: number }[]
  output: string[]
  events: { g: number | null; text: string; kind?: 'block' | 'wake' | 'end' | 'info' }[]
  transfer?: Transfer
  ended?: Ended
}

/** mulberry32: tiny seeded PRNG. */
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

const FREE = new Set(['label', 'jmp', 'if', 'set'])

/** The value of an empty struct (for `chan struct{}`), shown as Go writes it. */
export const STRUCT0 = 'struct{}{}'

export function fmtVal(v: Val): string {
  if (v === null) return 'nil'
  if (v === STRUCT0) return STRUCT0
  if (typeof v === 'string') return JSON.stringify(v)
  return String(v)
}

/** Go's fmt.Println formatting for a value. */
export function goStr(v: Val): string {
  if (v === null) return '<nil>'
  return String(v)
}

export function simulate(prog: ProgramDef, seed: number): Snapshot[] {
  const rand = rng(seed)
  const labels: Record<string, Record<string, number>> = {}
  for (const [name, body] of Object.entries(prog.procs)) {
    labels[name] = {}
    body.forEach((ins, i) => {
      if (ins.op === 'label') labels[name][ins.name] = i
    })
  }
  const chans = new Map<string, Ch>()
  for (const c of prog.chans ?? [])
    chans.set(c.name, { name: c.name, cap: c.cap, zero: c.zero, made: !!c.made, closed: false, buf: [], sendq: [], recvq: [] })
  const mutexes = new Map<string, { owner: number | null; waitq: number[] }>()
  for (const m of prog.mutexes ?? []) mutexes.set(m, { owner: null, waitq: [] })
  const rws = new Map<string, Omit<RWMutexView, 'name'>>()
  for (const m of prog.rwmutexes ?? []) rws.set(m, { writer: null, readers: [], waitR: [], waitW: [], peakReaders: 0 })
  const wgs = new Map<string, { n: number; waiters: number[] }>()
  for (const w of prog.wgs ?? []) wgs.set(w, { n: 0, waiters: [] })
  const vars = new Map<string, { val: Val; lastBy?: number }>()
  for (const v of prog.vars ?? []) vars.set(v.name, { val: v.val })

  const gs: G[] = []
  const output: string[] = []
  const snaps: Snapshot[] = []
  let events: Snapshot['events'] = []
  let transfer: Transfer | undefined
  let ended: Ended | undefined
  let t = 0
  const maxTicks = prog.maxTicks ?? 400

  const frame = (g: G) => {
    if (g.id === 1) return 'main.main()'
    const tok = g.name.split(' ')[0]
    if (tok.startsWith('func')) return `main.main.${tok}()`
    if (tok.includes('.')) return `main.${tok}()`
    return `main.${tok.replace(/\(.*$/, '')}(…)`
  }
  const gname = (id: number) => (id === 1 ? 'G1 (main)' : `G${id}`)
  const log = (g: number | null, text: string, kind?: 'block' | 'wake' | 'end' | 'info') =>
    events.push({ g, text: `t=${t} ${g ? gname(g) + ' ' : ''}${text}`, kind })

  const body = (g: G) => prog.procs[g.proc]
  const jump = (g: G, label: string) => {
    const i = labels[g.proc][label]
    if (i === undefined) throw new Error(`unknown label ${label} in ${g.proc}`)
    g.pc = i
  }
  const normalize = (g: G) => {
    let guard = 0
    for (;;) {
      if (++guard > 1000) throw new Error('free-op loop in ' + g.proc)
      const ins = body(g)[g.pc]
      if (!ins || !FREE.has(ins.op)) return
      if (ins.op === 'label') g.pc++
      else if (ins.op === 'jmp') jump(g, ins.to)
      else if (ins.op === 'if') {
        if (ins.cond(g.env)) jump(g, ins.to)
        else g.pc++
      } else if (ins.op === 'set') {
        g.env[ins.local] = ev(ins.val, g.env)
        g.pc++
      }
    }
  }
  const advance = (g: G) => {
    g.pc++
    normalize(g)
  }
  const spawn = (proc: string, env: Env, name: string) => {
    const g: G = { id: gs.length + 1, name, proc, pc: 0, env: { ...env }, status: 'runnable' }
    gs.push(g)
    normalize(g)
    return g
  }
  const chan = (name: string) => {
    const c = chans.get(name)
    if (!c) throw new Error('unknown channel ' + name)
    return c
  }
  const dequeueEverywhere = (id: number) => {
    for (const c of chans.values()) {
      c.sendq = c.sendq.filter((x) => x !== id)
      c.recvq = c.recvq.filter((x) => x !== id)
    }
  }
  const wake = (g: G) => {
    g.status = 'runnable'
    g.reason = g.detail = undefined
    g.pending = undefined
    g.wake = undefined
  }
  const finishRecv = (g: G, into: string | undefined, okInto: string | undefined, v: Val, ok: boolean) => {
    if (into) g.env[into] = v
    if (okInto) g.env[okInto] = ok
  }
  /** Complete a blocked receiver (plain recv or select) with a value. */
  const completeRecv = (r: G, chName: string, v: Val, ok: boolean) => {
    const p = r.pending!
    dequeueEverywhere(r.id)
    if (p.kind === 'recv') {
      finishRecv(r, p.into, p.okInto, v, ok)
      wake(r)
      advance(r)
    } else {
      const k = p.cases!.find((x) => x.c.kind === 'recv' && x.ch === chName)!
      const c = k.c as Extract<SelCase, { kind: 'recv' }>
      finishRecv(r, c.into, c.okInto, v, ok)
      wake(r)
      if (c.to) {
        jump(r, c.to)
        normalize(r)
      } else advance(r)
    }
  }
  /** Complete a blocked sender (plain send or select send case). Returns the value it sent. */
  const completeSend = (s: G, chName: string): Val => {
    const p = s.pending!
    dequeueEverywhere(s.id)
    if (p.kind === 'send') {
      const v = p.val!
      wake(s)
      advance(s)
      return v
    }
    const k = p.cases!.find((x) => x.c.kind === 'send' && x.ch === chName)!
    const c = k.c as Extract<SelCase, { kind: 'send' }>
    wake(s)
    if (c.to) {
      jump(s, c.to)
      normalize(s)
    } else advance(s)
    return k.val!
  }
  const byId = (id: number) => gs[id - 1]

  const doPanic = (g: G, msg: string) => {
    g.status = 'panicked'
    ended = {
      kind: 'panic',
      message: [`panic: ${msg}`, '', `goroutine ${g.id} [running]:`, frame(g), 'exit status 2'],
    }
    log(g.id, `panics: ${msg}`, 'end')
  }
  const doFatal = (g: G, msg: string) => {
    ended = { kind: 'fatal', message: [`fatal error: ${msg}`, '', 'exit status 2'] }
    log(g.id, `fatal error: ${msg}`, 'end')
  }

  /** Attempt a send. 'ok' | 'block' | 'panic' */
  const trySend = (g: G, c: Ch, v: Val): 'ok' | 'block' | 'panic' => {
    if (c.closed) {
      doPanic(g, 'send on closed channel')
      return 'panic'
    }
    while (c.recvq.length) {
      const rid = c.recvq.shift()!
      const r = byId(rid)
      if (r.status !== 'blocked') continue
      completeRecv(r, c.name, v, true)
      transfer = { ch: c.name, val: v, from: g.id, to: rid }
      log(g.id, `sent ${fmtVal(v)} on ${c.name} directly to waiting ${gname(rid)} (wakes it)`, 'wake')
      return 'ok'
    }
    if (c.buf.length < c.cap) {
      c.buf.push(v)
      transfer = { ch: c.name, val: v, from: g.id, to: 'buffer' }
      log(g.id, `sent ${fmtVal(v)} into ${c.name} buffer (${c.buf.length}/${c.cap})`)
      return 'ok'
    }
    return 'block'
  }
  /** Attempt a receive. Returns [v, ok] or 'block'. */
  const tryRecv = (g: G, c: Ch): [Val, boolean] | 'block' => {
    if (c.buf.length) {
      const v = c.buf.shift()!
      transfer = { ch: c.name, val: v, from: -1, to: g.id }
      let extra = ''
      while (c.sendq.length) {
        const sid = c.sendq.shift()!
        const s = byId(sid)
        if (s.status !== 'blocked') continue
        const sv = completeSend(s, c.name)
        c.buf.push(sv)
        extra = `; blocked ${gname(sid)} can now put ${fmtVal(sv)} in the freed slot (wakes it)`
        break
      }
      log(g.id, `received ${fmtVal(v)} from ${c.name} buffer${extra}`, extra ? 'wake' : undefined)
      return [v, true]
    }
    while (c.sendq.length) {
      const sid = c.sendq.shift()!
      const s = byId(sid)
      if (s.status !== 'blocked') continue
      const v = completeSend(s, c.name)
      transfer = { ch: c.name, val: v, from: sid, to: g.id }
      log(g.id, `received ${fmtVal(v)} on ${c.name} directly from waiting ${gname(sid)} (wakes it)`, 'wake')
      return [v, true]
    }
    if (c.closed) {
      log(g.id, `received from closed ${c.name}: zero value ${fmtVal(c.zero)}, ok=false`)
      return [c.zero, false]
    }
    return 'block'
  }
  const recvReady = (c: Ch) => c.buf.length > 0 || c.closed || c.sendq.some((id) => byId(id).status === 'blocked')
  const sendReady = (c: Ch) => c.closed || c.buf.length < c.cap || c.recvq.some((id) => byId(id).status === 'blocked')

  const block = (g: G, reason: string, detail: string, p: Pending) => {
    g.status = 'blocked'
    g.reason = reason
    g.detail = detail
    g.pending = p
    g.since = t
    log(g.id, `blocked: ${detail}`, 'block')
  }

  const endProgramByMain = () => {
    const killed = gs.filter((x) => x.id !== 1 && (x.status === 'runnable' || x.status === 'blocked' || x.status === 'sleeping'))
    for (const k of killed) {
      k.status = 'killed'
      k.reason = undefined
    }
    ended = { kind: 'exit', message: ['exit status 0'] }
    log(
      1,
      `main returned: the program exits` +
        (killed.length ? `; ${killed.map((k) => gname(k.id)).join(', ')} killed without finishing` : ''),
      'end',
    )
  }

  /** Execute one (non-free) instruction of g. */
  const step = (g: G) => {
    const ins = body(g)[g.pc]
    if (!ins) {
      // fell off the end of the function = return
      g.status = 'done'
      if (g.id === 1) endProgramByMain()
      else log(g.id, 'finished (function returned)')
      return
    }
    const env = g.env
    switch (ins.op) {
      case 'make': {
        const c = chan(ev(ins.ch, env))
        c.made = true
        log(g.id, `made channel ${c.name} (${c.cap === 0 ? 'unbuffered' : `buffer ${c.cap}`})`, 'info')
        advance(g)
        return
      }
      case 'send': {
        const c = chan(ev(ins.ch, env))
        const v = ev(ins.val, env)
        const r = trySend(g, c, v)
        if (r === 'ok') advance(g)
        else if (r === 'block') {
          c.sendq.push(g.id)
          block(
            g,
            'chan send',
            c.cap === 0 ? `send ${fmtVal(v)} on ${c.name} (unbuffered, no receiver ready)` : `send ${fmtVal(v)} on full channel ${c.name}`,
            { kind: 'send', ch: c.name, val: v },
          )
        }
        return
      }
      case 'recv': {
        const c = chan(ev(ins.ch, env))
        const r = tryRecv(g, c)
        if (r === 'block') {
          c.recvq.push(g.id)
          block(g, 'chan receive', c.cap === 0 ? `receive on ${c.name} (no sender ready)` : `receive from empty channel ${c.name}`, {
            kind: 'recv',
            ch: c.name,
            into: ins.into,
            okInto: ins.okInto,
          })
        } else {
          finishRecv(g, ins.into, ins.okInto, r[0], r[1])
          advance(g)
        }
        return
      }
      case 'close': {
        const c = chan(ev(ins.ch, env))
        if (c.closed) {
          doPanic(g, 'close of closed channel')
          return
        }
        c.closed = true
        log(g.id, `closed ${c.name}`, 'info')
        for (const rid of [...c.recvq]) {
          const r = byId(rid)
          if (r.status === 'blocked') {
            completeRecv(r, c.name, c.zero, false)
            log(rid, `woken: ${c.name} closed (zero value, ok=false)`, 'wake')
          }
        }
        c.recvq = []
        const sender = c.sendq.map(byId).find((s) => s.status === 'blocked')
        if (sender) {
          doPanic(sender, 'send on closed channel')
          return
        }
        advance(g)
        return
      }
      case 'lock': {
        const m = mutexes.get(ins.m)!
        if (m.owner === null) {
          m.owner = g.id
          log(g.id, `locked ${ins.m}`)
          advance(g)
        } else {
          m.waitq.push(g.id)
          block(g, 'sync.Mutex.Lock', `Lock ${ins.m} (held by ${gname(m.owner)})`, { kind: 'lock' })
        }
        return
      }
      case 'unlock': {
        const m = mutexes.get(ins.m)!
        if (m.owner === null) {
          doFatal(g, 'sync: unlock of unlocked mutex')
          return
        }
        if (m.waitq.length) {
          const nid = m.waitq.shift()!
          m.owner = nid
          const n = byId(nid)
          wake(n)
          advance(n)
          log(g.id, `unlocked ${ins.m}; ${gname(nid)} acquires it (wakes)`, 'wake')
        } else {
          m.owner = null
          log(g.id, `unlocked ${ins.m}`)
        }
        advance(g)
        return
      }
      case 'rlock': {
        const m = rws.get(ins.rw)!
        if (m.writer === null && m.waitW.length === 0) {
          m.readers.push(g.id)
          m.peakReaders = Math.max(m.peakReaders, m.readers.length)
          log(g.id, `RLock ${ins.rw}: read lock acquired` + (m.readers.length > 1 ? ` (${m.readers.length} readers hold it together: ${m.readers.map(gname).join(', ')})` : ''))
          advance(g)
        } else {
          m.waitR.push(g.id)
          block(
            g,
            'sync.RWMutex.RLock',
            m.writer !== null
              ? `RLock ${ins.rw} (writer ${gname(m.writer)} holds it)`
              : `RLock ${ins.rw} (writer ${gname(m.waitW[0])} is waiting, so new readers wait too)`,
            { kind: 'lock' },
          )
        }
        return
      }
      case 'wlock': {
        const m = rws.get(ins.rw)!
        if (m.writer === null && m.readers.length === 0 && m.waitW.length === 0) {
          m.writer = g.id
          log(g.id, `Lock ${ins.rw}: write lock acquired (exclusive)`)
          advance(g)
        } else {
          m.waitW.push(g.id)
          block(
            g,
            'sync.RWMutex.Lock',
            m.writer !== null
              ? `Lock ${ins.rw} (writer ${gname(m.writer)} holds it)`
              : m.readers.length
                ? `Lock ${ins.rw} (waits for reader${m.readers.length > 1 ? 's' : ''} ${m.readers.map(gname).join(', ')} to RUnlock; new RLock calls now wait)`
                : `Lock ${ins.rw} (another writer is queued first)`,
            { kind: 'lock' },
          )
        }
        return
      }
      case 'runlock': {
        const m = rws.get(ins.rw)!
        if (m.readers.length === 0) {
          doFatal(g, 'sync: RUnlock of unlocked RWMutex')
          return
        }
        const i = m.readers.indexOf(g.id)
        m.readers.splice(i >= 0 ? i : 0, 1)
        if (m.readers.length === 0 && m.writer === null && m.waitW.length) {
          const wid = m.waitW.shift()!
          m.writer = wid
          const w = byId(wid)
          wake(w)
          advance(w)
          log(g.id, `RUnlock ${ins.rw}: last reader out; waiting writer ${gname(wid)} acquires the write lock (wakes)`, 'wake')
        } else {
          log(g.id, `RUnlock ${ins.rw}` + (m.readers.length ? ` (${m.readers.length} reader${m.readers.length > 1 ? 's' : ''} still inside)` : ''))
        }
        advance(g)
        return
      }
      case 'wunlock': {
        const m = rws.get(ins.rw)!
        if (m.writer === null) {
          doFatal(g, 'sync: Unlock of unlocked RWMutex')
          return
        }
        m.writer = null
        if (m.waitR.length) {
          const woken = m.waitR
          m.waitR = []
          for (const id of woken) {
            const r = byId(id)
            wake(r)
            advance(r)
            m.readers.push(id)
          }
          m.peakReaders = Math.max(m.peakReaders, m.readers.length)
          log(
            g.id,
            `Unlock ${ins.rw}: all ${woken.length} waiting reader${woken.length > 1 ? 's' : ''} (${woken.map(gname).join(', ')}) acquire the read lock together (wake)` +
              (m.waitW.length ? `; ${gname(m.waitW[0])} keeps waiting for them` : ''),
            'wake',
          )
        } else if (m.waitW.length) {
          const wid = m.waitW.shift()!
          m.writer = wid
          const w = byId(wid)
          wake(w)
          advance(w)
          log(g.id, `Unlock ${ins.rw}; waiting writer ${gname(wid)} acquires it (wakes)`, 'wake')
        } else log(g.id, `Unlock ${ins.rw}`)
        advance(g)
        return
      }
      case 'wgAdd':
      case 'wgDone': {
        const w = wgs.get(ins.wg)!
        const d = ins.op === 'wgDone' ? -1 : ev(ins.n, env)
        w.n += d
        if (w.n < 0) {
          doPanic(g, 'sync: negative WaitGroup counter')
          return
        }
        let woke = ''
        if (w.n === 0 && w.waiters.length) {
          for (const id of w.waiters) {
            const x = byId(id)
            wake(x)
            advance(x)
          }
          woke = `; counter is 0 so ${w.waiters.map(gname).join(', ')} wake`
          w.waiters = []
        }
        log(g.id, `${ins.op === 'wgDone' ? `${ins.wg}.Done()` : `${ins.wg}.Add(${d})`} → counter ${w.n}${woke}`, woke ? 'wake' : undefined)
        advance(g)
        return
      }
      case 'wgWait': {
        const w = wgs.get(ins.wg)!
        if (w.n === 0) {
          log(g.id, `${ins.wg}.Wait() returns immediately (counter 0)`)
          advance(g)
        } else {
          w.waiters.push(g.id)
          block(g, 'sync.WaitGroup.Wait', `${ins.wg}.Wait() (counter ${w.n})`, { kind: 'wait' })
        }
        return
      }
      case 'sleep': {
        const n = ev(ins.n, env)
        g.status = 'sleeping'
        g.reason = 'sleep'
        g.detail = `sleeping until t=${t + n}`
        g.wake = t + n
        log(g.id, `sleeps for ${n} ticks`)
        return
      }
      case 'work': {
        const n = ev(ins.n, env)
        if (g.workLeft === undefined) {
          g.workLeft = n
          log(g.id, `working: ${ins.what ?? 'computing'} (${n} ticks)`)
        }
        g.workLeft--
        if (g.workLeft <= 0) {
          g.workLeft = undefined
          advance(g)
        }
        return
      }
      case 'print': {
        const s = ev(ins.text, env)
        output.push(s)
        log(g.id, `prints "${s}"`)
        advance(g)
        return
      }
      case 'select': {
        const cs = ins.cases.map((c) => {
          if (c.kind === 'after') return { c }
          const ch = ev(c.ch, env)
          return { c, ch, val: c.kind === 'send' ? ev(c.val, env) : undefined }
        })
        const ready = cs.filter((x) => {
          if (x.c.kind === 'after') return x.c.n <= 0
          const ch = chan(x.ch!)
          return x.c.kind === 'recv' ? recvReady(ch) : sendReady(ch)
        })
        if (ready.length) {
          const pick = ready[Math.floor(rand() * ready.length)]
          const note = ready.length > 1 ? ` (${ready.length} cases ready, chosen pseudo-randomly)` : ''
          if (pick.c.kind === 'recv') {
            const r = tryRecv(g, chan(pick.ch!)) as [Val, boolean]
            finishRecv(g, pick.c.into, pick.c.okInto, r[0], r[1])
            log(g.id, `select picks case <-${pick.ch}${note}`)
          } else if (pick.c.kind === 'send') {
            const r = trySend(g, chan(pick.ch!), pick.val!)
            if (r === 'panic') return
            log(g.id, `select picks case ${pick.ch} <- ${fmtVal(pick.val!)}${note}`)
          }
          if (pick.c.to) {
            jump(g, pick.c.to)
            normalize(g)
          } else advance(g)
          return
        }
        if (ins.dflt) {
          log(g.id, 'select: no case ready, takes default (does not block)')
          if (typeof ins.dflt === 'string') {
            jump(g, ins.dflt)
            normalize(g)
          } else advance(g)
          return
        }
        const after = cs.find((x) => x.c.kind === 'after')
        for (const x of cs) {
          if (x.c.kind === 'recv') chan(x.ch!).recvq.push(g.id)
          else if (x.c.kind === 'send') chan(x.ch!).sendq.push(g.id)
        }
        const names = cs.map((x) => (x.c.kind === 'after' ? `time.After(${x.c.n})` : x.c.kind === 'recv' ? `<-${x.ch}` : `${x.ch}<-`))
        block(g, 'select', `select waiting on ${names.join(', ')}`, {
          kind: 'select',
          cases: cs,
          deadline: after && after.c.kind === 'after' ? t + after.c.n : undefined,
          afterTo: after?.c.to,
        })
        return
      }
      case 'load': {
        const v = vars.get(ins.v)!
        env[ins.into] = v.val
        log(g.id, `load ${ins.v} → reads ${fmtVal(v.val)}`)
        advance(g)
        return
      }
      case 'store': {
        const v = vars.get(ins.v)!
        const nv = ev(ins.val, env)
        const lost = typeof v.val === 'number' && typeof nv === 'number' && nv <= v.val
        v.val = nv
        v.lastBy = g.id
        log(g.id, `store ${ins.v} ← ${fmtVal(nv)}${lost ? '  (overwrote a newer value: an update is LOST)' : ''}`, lost ? 'block' : undefined)
        advance(g)
        return
      }
      case 'go': {
        const args = ins.args ? ev(ins.args, env) : {}
        const name = ins.name ? ev(ins.name, env) : ins.proc
        const ng = spawn(ins.proc, args, name)
        log(g.id, `starts ${gname(ng.id)} running ${name} (go statement returns immediately)`, 'info')
        advance(g)
        return
      }
      case 'return': {
        g.status = 'done'
        if (g.id === 1) endProgramByMain()
        else log(g.id, 'finished (function returned)')
        return
      }
      default:
        throw new Error('free op reached step: ' + ins.op)
    }
  }

  const snapshot = (ran: number | null) => {
    snaps.push({
      t,
      ran,
      gs: gs.map((g) => ({
        id: g.id,
        name: g.name,
        status: g.status,
        reason: g.reason,
        detail: g.detail,
        line: g.status === 'done' || g.status === 'killed' ? undefined : (body(g)[g.pc] as { line?: number } | undefined)?.line,
        env: { ...g.env },
      })),
      chans: [...chans.values()].map((c) => ({
        name: c.name,
        cap: c.cap,
        made: c.made,
        closed: c.closed,
        buf: [...c.buf],
        sendq: c.sendq.filter((id) => byId(id).status === 'blocked').map((id) => ({ g: id, val: byId(id).pending?.val })),
        recvq: c.recvq.filter((id) => byId(id).status === 'blocked'),
      })),
      mutexes: [...mutexes.entries()].map(([name, m]) => ({ name, owner: m.owner, waitq: [...m.waitq] })),
      rwmutexes: [...rws.entries()].map(([name, m]) => ({
        name,
        writer: m.writer,
        readers: [...m.readers],
        waitR: [...m.waitR],
        waitW: [...m.waitW],
        peakReaders: m.peakReaders,
      })),
      wgs: [...wgs.entries()].map(([name, w]) => ({ name, n: w.n, waiters: [...w.waiters] })),
      vars: [...vars.entries()].map(([name, v]) => ({ name, val: v.val, lastBy: v.lastBy })),
      output: [...output],
      events,
      transfer,
      ended,
    })
    events = []
    transfer = undefined
  }

  spawn(prog.main, {}, 'main')
  log(1, 'program starts: runtime runs main.main on goroutine 1', 'info')
  snapshot(null)

  for (t = 1; t <= maxTicks; t++) {
    // timers: sleepers and select timeouts
    for (const g of gs) {
      if (g.status === 'sleeping' && g.wake! <= t) {
        wake(g)
        advance(g)
        log(g.id, 'wakes up (sleep over), runnable again', 'wake')
      } else if (g.status === 'blocked' && g.pending?.kind === 'select' && g.pending.deadline !== undefined && g.pending.deadline <= t) {
        const to = g.pending.afterTo
        dequeueEverywhere(g.id)
        wake(g)
        if (to) {
          jump(g, to)
          normalize(g)
        } else advance(g)
        log(g.id, 'time.After fired: select takes the timeout case', 'wake')
      }
    }
    const runnable = gs.filter((g) => g.status === 'runnable')
    if (!runnable.length) {
      const timers = gs.some(
        (g) => g.status === 'sleeping' || (g.status === 'blocked' && g.pending?.kind === 'select' && g.pending.deadline !== undefined),
      )
      if (timers) {
        snapshot(null)
        continue
      }
      ended = {
        kind: 'deadlock',
        message: [
          'fatal error: all goroutines are asleep - deadlock!',
          '',
          ...gs
            .filter((g) => g.status === 'blocked')
            .flatMap((g) => [`goroutine ${g.id} [${g.reason}]:`, frame(g), '']),
          'exit status 2',
        ],
      }
      log(null, 'no goroutine can ever run again: the runtime detects deadlock', 'end')
      snapshot(null)
      return snaps
    }
    const prev = snaps[snaps.length - 1].ran
    const keep = prev !== null && prog.sticky && byId(prev).status === 'runnable' && rand() < prog.sticky
    const g = keep ? byId(prev!) : runnable[Math.floor(rand() * runnable.length)]
    step(g)
    snapshot(g.id)
    if (ended) return snaps
  }
  t = maxTicks
  ended = { kind: 'limit', message: ['(simulation stopped after ' + maxTicks + ' ticks)'] }
  snaps[snaps.length - 1].ended = ended
  return snaps
}
