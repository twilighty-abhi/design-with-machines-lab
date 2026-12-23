/**
 * CONCEPTUAL model of the Go scheduler (G-M-P), after the design described in
 * runtime/proc.go ("Goroutine scheduler", design doc golang.org/s/go11sched).
 *
 * What it keeps from the real design:
 *  - a P is needed to run Go code; GOMAXPROCS = number of P's
 *  - each P has a local run queue plus a `runnext` slot; there is one global queue
 *  - `go f()` puts the new G in the creating P's runnext (the previous runnext is
 *    kicked to the tail of the local queue) and may wake an idle P (wakep)
 *  - findRunnable order: every 61st schedule tick check the global queue first
 *    (fairness), then runnext / local queue, then global queue, then steal half
 *    of another P's local queue
 *  - a G that is preempted for running too long goes to the global queue
 *  - a G in a blocking syscall keeps its M; sysmon retakes the P and hands it to
 *    another M (handoffp). On return the G grabs an idle P if it can, otherwise
 *    it goes to the global queue and its M goes idle.
 * What it simplifies: time is discrete ticks; one tick = one unit of work for
 * every running G; the "time slice" and "syscall too long" thresholds are tick
 * counts, not the runtime's real durations; no network poller, GC, timers,
 * spinning-M limits, or batch sizes of global-queue grabs.
 */
import { rng } from './sim.ts'

export const SLICE = 4 // ticks a G may run before sysmon preempts it (stands in for ~10ms)

export interface SchedG {
  id: number
  status: 'runnable' | 'running' | 'syscall' | 'waiting' | 'done'
  work: number
  total: number
  /** remaining work at which the G makes a blocking syscall */
  syscallAt?: number
  syscallLen?: number
  kind: string
}
export interface SchedP {
  id: number
  m: number | null
  running: number | null
  runnext: number | null
  runq: number[]
  /** attached M is in a syscall (P in _Psyscall) */
  insyscall: boolean
  schedtick: number
  slice: number
}
export interface SchedM {
  id: number
  p: number | null
  state: 'running' | 'syscall' | 'idle' | 'spinning'
  syscallG: number | null
  syscallLeft: number
  syscallTicks: number
}
export interface SchedSnap {
  t: number
  ps: SchedP[]
  ms: SchedM[]
  global: number[]
  gs: SchedG[]
  events: string[]
  done: number
  total: number
}

const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x))

export function simulateSched(gomaxprocs: number, seed: number, spawnCount = 10): SchedSnap[] {
  const rand = rng(seed)
  const ri = (a: number, b: number) => a + Math.floor(rand() * (b - a + 1))
  const gs: SchedG[] = [{ id: 1, status: 'running', work: spawnCount, total: spawnCount, kind: 'main: go f() ×' + spawnCount }]
  const ps: SchedP[] = Array.from({ length: gomaxprocs }, (_, i) => ({
    id: i,
    m: i === 0 ? 0 : null,
    running: i === 0 ? 1 : null,
    runnext: null,
    runq: [],
    insyscall: false,
    schedtick: 0,
    slice: 0,
  }))
  const ms: SchedM[] = [{ id: 0, p: 0, state: 'running', syscallG: null, syscallLeft: 0, syscallTicks: 0 }]
  const global: number[] = []
  const snaps: SchedSnap[] = []
  let events: string[] = []
  let t = 0
  const log = (s: string) => events.push(`t=${t} ${s}`)
  const G = (id: number) => gs[id - 1]
  const spawnPlan: { work: number; syscall?: [number, number]; kind: string }[] = []
  const longOne = ri(0, spawnCount - 1)
  for (let i = 0; i < spawnCount; i++) {
    if (i === longOne) spawnPlan.push({ work: 3 * SLICE, kind: 'CPU-heavy loop' })
    else if (rand() < 0.3) {
      const w = ri(3, 6)
      spawnPlan.push({ work: w, syscall: [ri(1, w - 1), ri(2, 4)], kind: 'blocking syscall (e.g. file read)' })
    } else spawnPlan.push({ work: ri(2, 5), kind: 'short task' })
  }

  const idleM = () => ms.find((m) => m.state === 'idle')
  const startM = (p: SchedP, why: string) => {
    let m = idleM()
    if (m) {
      log(`${why}: idle M${m.id} takes P${p.id}`)
    } else {
      m = { id: ms.length, p: null, state: 'idle', syscallG: null, syscallLeft: 0, syscallTicks: 0 }
      ms.push(m)
      log(`${why}: new thread M${m.id} started for P${p.id}`)
    }
    m.p = p.id
    m.state = 'spinning'
    p.m = m.id
  }
  const wakep = (why: string) => {
    if (ms.some((m) => m.state === 'spinning')) return
    const p = ps.find((x) => x.m === null)
    if (p) startM(p, why)
  }
  const hasWork = () => global.length > 0 || ps.some((p) => p.runq.length > 0 || p.runnext !== null)

  const findRunnable = (p: SchedP): number | null => {
    p.schedtick++
    if (p.schedtick % 61 === 0 && global.length) {
      const g = global.shift()!
      log(`P${p.id} schedtick%61==0: checks global queue first for fairness, takes G${g}`)
      return g
    }
    if (p.runnext !== null) {
      const g = p.runnext
      p.runnext = null
      return g
    }
    if (p.runq.length) return p.runq.shift()!
    if (global.length) {
      const g = global.shift()!
      log(`P${p.id} local queue empty: takes G${g} from the global queue`)
      return g
    }
    const victims = ps.filter((v) => v !== p && v.runq.length > 0)
    if (victims.length) {
      const v = victims[Math.floor(rand() * victims.length)]
      const n = Math.ceil(v.runq.length / 2)
      const stolen = v.runq.splice(v.runq.length - n, n)
      const g = stolen.shift()!
      p.runq.push(...stolen)
      log(`P${p.id} has no work: steals half of P${v.id}'s queue (${[g, ...stolen].map((x) => 'G' + x).join(', ')})`)
      return g
    }
    return null
  }

  const snap = () => {
    snaps.push({
      t,
      ps: clone(ps),
      ms: clone(ms),
      global: [...global],
      gs: clone(gs),
      events,
      done: gs.filter((g) => g.status === 'done').length,
      total: gs.length,
    })
    events = []
  }

  log('program starts: G1 (main) runs on P0 with thread M0')
  snap()
  let spawned = 0
  let exited = false
  for (t = 1; t < 400; t++) {
    // --- syscalls in progress (sysmon retake + return from syscall)
    for (const m of ms) {
      if (m.state !== 'syscall') continue
      m.syscallTicks++
      m.syscallLeft--
      const g = G(m.syscallG!)
      if (m.syscallLeft <= 0) {
        // exitsyscall
        let p: SchedP | undefined = m.p !== null ? ps[m.p] : undefined
        if (p && p.insyscall) {
          p.insyscall = false
          log(`G${g.id} returns from syscall quickly; M${m.id} still owns P${p.id}, keeps running G${g.id}`)
        } else {
          p = ps.find((x) => x.m === null)
          if (p) log(`G${g.id} returns from syscall; M${m.id} grabs idle P${p.id}`)
        }
        m.syscallG = null
        if (p) {
          p.m = m.id
          m.p = p.id
          m.state = 'running'
          p.running = g.id
          p.slice = 0
          g.status = 'running'
        } else {
          g.status = 'runnable'
          global.push(g.id)
          m.p = null
          m.state = 'idle'
          log(`G${g.id} returns from syscall but no P is free: G${g.id} → global queue, M${m.id} goes idle`)
        }
      } else if (m.p !== null && ps[m.p].insyscall && m.syscallTicks >= 1) {
        const p = ps[m.p]
        p.insyscall = false
        p.m = null
        m.p = null
        log(`sysmon: G${g.id} is still in its syscall, so P${p.id} is taken from M${m.id} (handoffp)`)
        if (p.runq.length || p.runnext !== null || global.length) startM(p, `handoffp P${p.id}`)
        else log(`P${p.id} has no work: it stays idle`)
      }
    }

    // --- each P with an M runs one tick
    for (const p of ps) {
      if (p.m === null || p.insyscall) continue
      const m = ms[p.m]
      if (p.running === null) {
        const g = findRunnable(p)
        if (g === null) {
          log(`P${p.id} finds no work anywhere: M${m.id} parks, P${p.id} idle`)
          m.state = 'idle'
          m.p = null
          p.m = null
          continue
        }
        p.running = g
        p.slice = 0
        G(g).status = 'running'
        if (m.state === 'spinning') m.state = 'running'
        log(`P${p.id} (M${m.id}) runs G${g}`)
        continue // switching costs this tick
      }
      const g = G(p.running)
      m.state = 'running'
      if (g.id === 1) {
        // main spawns goroutines, then waits for them
        if (spawned < spawnCount) {
          const plan = spawnPlan[spawned++]
          const ng: SchedG = {
            id: gs.length + 1,
            status: 'runnable',
            work: plan.work,
            total: plan.work,
            kind: plan.kind,
            syscallAt: plan.syscall ? plan.work - plan.syscall[0] : undefined,
            syscallLen: plan.syscall?.[1],
          }
          gs.push(ng)
          const kicked = p.runnext
          p.runnext = ng.id
          if (kicked !== null) p.runq.push(kicked)
          g.work--
          log(`G1: go f() → new G${ng.id} in P${p.id}.runnext${kicked !== null ? ` (G${kicked} kicked to the local queue)` : ''}`)
          wakep('wakep (new work, idle P)')
          continue
        }
        if (gs.every((x) => x.id === 1 || x.status === 'done')) {
          g.status = 'done'
          p.running = null
          log('G1 (main) returns: program exits')
          exited = true
          break
        }
        g.status = 'waiting'
        p.running = null
        log(`G1 blocks in wg.Wait(): not on any run queue until woken`)
        continue
      }
      g.work--
      p.slice++
      if (g.work <= 0) {
        g.status = 'done'
        p.running = null
        log(`G${g.id} finished on P${p.id}`)
        continue
      }
      if (g.syscallAt !== undefined && g.work === g.syscallAt) {
        g.syscallAt = undefined
        g.status = 'syscall'
        p.running = null
        p.insyscall = true
        m.state = 'syscall'
        m.syscallG = g.id
        m.syscallLeft = g.syscallLen!
        m.syscallTicks = 0
        log(`G${g.id} enters a blocking syscall: M${m.id} blocks with it`)
        continue
      }
      if (p.slice >= SLICE) {
        g.status = 'runnable'
        p.running = null
        global.push(g.id)
        log(`sysmon preempts G${g.id} (ran a full time slice) → global queue`)
      }
    }

    // --- wake main when all others are done
    const main = G(1)
    if (main.status === 'waiting' && gs.every((g) => g.id === 1 || g.status === 'done')) {
      main.status = 'runnable'
      const p = ps.find((x) => x.m !== null && !x.insyscall) ?? ps[0]
      p.runnext = 1
      if (p.m === null) startM(p, 'G1 woken')
      log(`all workers done: wg.Wait() returns, G1 runnable on P${p.id}.runnext`)
    }
    if (exited) {
      snap()
      break
    }
    if (hasWork()) wakep('wakep (queued work, idle P)')
    snap()
  }
  return snaps
}
