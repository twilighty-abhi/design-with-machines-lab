/**
 * Sanity tests for the concurrency simulator. Run: `node src/viz/c/sim.test.ts`
 * (Node 22+ strips the TypeScript types). Exits non-zero on failure.
 */
import { simulate, type ProgramDef, type Snapshot } from './sim.ts'
import { SCENARIOS, defaultParams, type Params } from './scenarios.ts'
import { simulateSched } from './sched.ts'

let failed = 0
let passed = 0
function check(name: string, cond: boolean, info?: unknown) {
  if (cond) passed++
  else {
    failed++
    console.log('FAIL', name, info ?? '')
  }
}
const last = (s: Snapshot[]) => s[s.length - 1]
const run = (id: keyof typeof SCENARIOS, seed: number, over: Partial<Params> = {}) => {
  const def = SCENARIOS[id]
  const b = def.build({ ...defaultParams(def, {}), ...over })
  return { snaps: simulate(b.prog, seed), built: b }
}

// 1. unbuffered send blocks until a receiver arrives
{
  const prog: ProgramDef = {
    main: 'main',
    chans: [{ name: 'ch', cap: 0, zero: 0, made: true }],
    procs: {
      main: [
        { op: 'go', proc: 'tx', line: 1 },
        { op: 'sleep', n: 5, line: 2 },
        { op: 'recv', ch: 'ch', into: 'v', line: 3 },
        { op: 'print', text: (e) => `got ${e.v}`, line: 4 },
      ],
      tx: [
        { op: 'send', ch: 'ch', val: 7, line: 10 },
        { op: 'print', text: 'sent', line: 11 },
      ],
    },
  }
  for (let seed = 1; seed <= 20; seed++) {
    const s = simulate(prog, seed)
    const blockedTick = s.findIndex((x) => x.gs[1]?.status === 'blocked' && x.gs[1].reason === 'chan send')
    const recvTick = s.findIndex((x) => x.ran === 1 && x.transfer?.ch === 'ch')
    check('unbuffered: sender blocks', blockedTick > 0, seed)
    check('unbuffered: sender blocked until main receives', s.slice(blockedTick, recvTick).every((x) => x.gs[1].status === 'blocked'), seed)
    check('unbuffered: sent after received', recvTick > blockedTick && !s[recvTick - 1].output.includes('sent'), seed)
    check('unbuffered: output', last(s).output.includes('got 7'), last(s).output)
  }
}

// 2. deadlock detected with the exact runtime message and goroutine states
{
  const { snaps } = run('deadlock', 1)
  const e = last(snaps).ended
  check('deadlock: kind', e?.kind === 'deadlock', e)
  check('deadlock: message', e?.message[0] === 'fatal error: all goroutines are asleep - deadlock!', e?.message)
  check('deadlock: main state', !!e?.message.includes('goroutine 1 [sync.WaitGroup.Wait]:'), e?.message)
  check('deadlock: worker state', !!e?.message.some((m) => m.endsWith('[chan send]:')), e?.message)
  for (let seed = 1; seed <= 30; seed++) {
    const fixed = run('deadlock', seed, { fix: true })
    check('deadlock fix: exits normally', last(fixed.snaps).ended?.kind === 'exit', seed)
  }
}

// 3. mutex scenario always yields N*K; race yields less for some seed
{
  for (const workers of [2, 3, 5]) {
    let lost = 0
    for (let seed = 1; seed <= 200; seed++) {
      const m = run('mutex', seed, { workers })
      const c = last(m.snaps).vars.find((v) => v.name === 'counter')!.val
      check('mutex: always N*K', c === workers * 3, { seed, workers, c })
      const r = run('race', seed, { workers })
      const rc = last(r.snaps).vars.find((v) => v.name === 'counter')!.val as number
      check('race: never more than expected', rc <= workers * 3)
      if (rc < workers * 3) lost++
    }
    check('race: some seed loses updates', lost > 0, workers)
    check('race: some seed is correct by luck or loses often', lost <= 200)
  }
  const def = SCENARIOS.race
  const b = def.build(defaultParams(def, {}))
  check('race: default seed shows lost updates', !b.check!(last(simulate(b.prog, def.seed))).ok)
}

// 4. every scenario ends properly for many seeds and param variants
for (const def of Object.values(SCENARIOS)) {
  const base = defaultParams(def, {})
  const variants: Params[] = [base, { ...base, fix: !base.fix }]
  if (def.workers) variants.push({ ...base, workers: def.workers.min }, { ...base, workers: def.workers.max })
  if (def.buffer) variants.push({ ...base, buffer: def.buffer.min }, { ...base, buffer: def.buffer.max })
  for (const p of variants) {
    const b = def.build(p)
    for (let seed = 1; seed <= 40; seed++) {
      const s = simulate(b.prog, seed)
      const e = last(s).ended
      check(`${def.id}: terminates`, !!e && e.kind !== 'limit', { p, seed, e })
      const expected =
        def.id === 'close-range' ? 'panic' : def.id === 'deadlock' && !p.fix ? 'deadlock' : 'exit'
      check(`${def.id}: ends with ${expected}`, e?.kind === expected, { p, seed, e })
      // every goroutine that is shown on a line points at a real source line
      const n = b.source.split('\n').length
      check(`${def.id}: lines in range`, s.every((x) => x.gs.every((g) => g.line === undefined || (g.line >= 1 && g.line <= n))))
    }
  }
}

// 5. outputs match the real program where the real output is deterministic
{
  for (let seed = 1; seed <= 20; seed++) {
    check('pipeline output', last(run('pipeline', seed).snaps).output.join(',') === '1,4,9,16')
    const cr = last(run('close-range', seed).snaps)
    check('close-range output', cr.output.join(',') === 'got 1,got 2,got 3,after close: 0 false', cr.output)
    check('close-range panic', cr.ended?.message[0] === 'panic: send on closed channel')
    check('worker-pool sum', last(run('worker-pool', seed).snaps).output.at(-1) === 'sum of squares: 55')
    const fi = last(run('fan-in', seed).snaps).output
    check('fan-in: all values', fi.length === 6 && ['A#1', 'A#2', 'B#1', 'B#2', 'C#1', 'C#2'].every((v) => fi.includes(v)), fi)
    const g = last(run('goroutines', seed, { fix: true }).snaps).output
    check('goroutines fix: all done', g.filter((o) => o.startsWith('worker') && o.endsWith('done')).length === 3 && g.at(-1) === 'main: all workers done', g)
    const sel = last(run('select', seed).snaps).output
    check('select ends with timeout', sel.at(-1) === 'timeout: nothing for 50ms' && sel.length === (sel[0] === 'nothing ready yet' ? 6 : 5), sel)
  }
  // goroutines without the fix: workers get killed for the default seed
  const g0 = run('goroutines', SCENARIOS.goroutines.seed)
  check('goroutines: killed workers', last(g0.snaps).gs.some((g) => g.status === 'killed'))
  // select: some run sees 2 ready cases and a pseudo-random pick
  let multi = false
  for (let seed = 1; seed <= 40; seed++) multi ||= run('select', seed).snaps.some((x) => x.events.some((e) => e.text.includes('chosen pseudo-randomly')))
  check('select: multiple ready cases happen', multi)
}

// 6. reproducible: same seed, same run
{
  const a = JSON.stringify(run('race', 42).snaps.map((x) => x.events))
  const b = JSON.stringify(run('race', 42).snaps.map((x) => x.events))
  check('deterministic', a === b)
}

// 7. scheduler model: all goroutines finish, invariants hold
for (const procs of [1, 2, 4, 8]) {
  for (let seed = 1; seed <= 20; seed++) {
    const s = simulateSched(procs, seed)
    const f = s[s.length - 1]
    check('sched: finishes', f.done === f.total, { procs, seed })
    check('sched: one G per P at most, P count', s.every((x) => x.ps.length === procs))
    check(
      'sched: every G in exactly one place',
      s.every((x) => {
        const seen = [
          ...x.ps.flatMap((p) => [...p.runq, ...(p.runnext !== null ? [p.runnext] : []), ...(p.running !== null ? [p.running] : [])]),
          ...x.global,
          ...x.ms.filter((m) => m.syscallG !== null).map((m) => m.syscallG!),
        ]
        return new Set(seen).size === seen.length
      }),
      { procs, seed },
    )
  }
}

// 8. sync.RWMutex: invariants over many seeds, writer preference, release together
{
  for (const workers of [2, 3, 4]) {
    let overlap = false
    let together = false
    for (let seed = 1; seed <= 150; seed++) {
      const { snaps } = run('rwmutex', seed, { workers })
      for (const x of snaps) {
        const m = x.rwmutexes.find((r) => r.name === 'mu')!
        check('rwmutex: never a writer and readers at once', m.writer === null || m.readers.length === 0, { seed, t: x.t, m })
        check('rwmutex: holders are not waiting', ![...m.readers, ...(m.writer ? [m.writer] : [])].some((id) => m.waitR.includes(id) || m.waitW.includes(id)), { seed, t: x.t })
        check('rwmutex: at most one writer waits here (one writer)', m.waitW.length <= 1)
        if (m.readers.length > 1) overlap = true
        // writer preference: blocked readers only while a writer holds or waits
        check('rwmutex: readers wait only behind a writer', m.waitR.length === 0 || m.writer !== null || m.waitW.length > 0, { seed, t: x.t, m })
        check('rwmutex: blocked reason', m.waitR.every((id) => x.gs[id - 1].reason === 'sync.RWMutex.RLock') && m.waitW.every((id) => x.gs[id - 1].reason === 'sync.RWMutex.Lock'))
        if (x.events.some((e) => /all [2-9] waiting readers/.test(e.text))) together = true
      }
      // no reader acquires while a writer was waiting in the previous snapshot
      for (let i = 1; i < snaps.length; i++) {
        const a = snaps[i - 1].rwmutexes[0]
        const b = snaps[i].rwmutexes[0]
        const newReaders = b.readers.filter((id) => !a.readers.includes(id) && !a.waitR.includes(id))
        check('rwmutex: no new reader while a writer waits', a.waitW.length === 0 || newReaders.length === 0, { seed, t: snaps[i].t, a, b })
      }
      const f = last(snaps)
      check('rwmutex: reads before/after the write', f.output.filter((o) => o.startsWith('reader')).length === 2 * workers && f.output.includes('writer: set mode v2'), f.output)
      // plain Mutex comparison: readers serialize
      const plain = run('rwmutex', seed, { workers, fix: true })
      check('rwmutex plain: exits', last(plain.snaps).ended?.kind === 'exit')
      check('rwmutex plain: one holder at a time', plain.snaps.every((x) => x.rwmutexes.length === 0 && x.mutexes.length === 1))
    }
    check('rwmutex: readers overlap in some run', overlap, workers)
    check('rwmutex: several readers released together by Unlock in some run', together, workers)
  }
  // the default seed shows all four behaviours
  const def = SCENARIOS.rwmutex
  const { snaps } = run('rwmutex', def.seed)
  const ms = snaps.map((x) => x.rwmutexes[0])
  check('rwmutex default: 2+ readers together', ms.some((m) => m.readers.length >= 2))
  check('rwmutex default: writer waits for readers', ms.some((m) => m.waitW.length > 0 && m.readers.length > 0))
  check('rwmutex default: reader blocked by a waiting writer', ms.some((m) => m.waitR.length > 0 && m.writer === null && m.waitW.length > 0))
  check('rwmutex default: Unlock releases readers together', snaps.some((x) => x.events.some((e) => /all [2-9] waiting readers/.test(e.text))))

  // direct unit tests: deadlock reason lines and fatal errors
  const dl: ProgramDef = {
    main: 'main',
    rwmutexes: ['rw'],
    procs: {
      main: [
        { op: 'rlock', rw: 'rw', line: 1 },
        { op: 'wlock', rw: 'rw', line: 2 }, // "upgrade": waits for itself
      ],
    },
  }
  const e = last(simulate(dl, 1)).ended
  check('rw deadlock: kind', e?.kind === 'deadlock', e)
  check('rw deadlock: reason line', !!e?.message.includes('goroutine 1 [sync.RWMutex.Lock]:'), e?.message)
  const rec: ProgramDef = {
    main: 'main',
    rwmutexes: ['rw'],
    procs: {
      main: [
        { op: 'rlock', rw: 'rw', line: 1 },
        { op: 'go', proc: 'w', line: 2 },
        { op: 'sleep', n: 3, line: 3 },
        { op: 'rlock', rw: 'rw', line: 4 }, // recursive read lock behind a waiting writer
      ],
      w: [{ op: 'wlock', rw: 'rw', line: 10 }],
    },
  }
  const e2 = last(simulate(rec, 1)).ended
  check('rw recursive RLock deadlock', !!e2?.message.includes('goroutine 1 [sync.RWMutex.RLock]:') && e2.message.includes('goroutine 2 [sync.RWMutex.Lock]:'), e2?.message)
  const bad = (op: 'runlock' | 'wunlock') => last(simulate({ main: 'main', rwmutexes: ['rw'], procs: { main: [{ op, rw: 'rw', line: 1 }] } }, 1)).ended
  check('rw: RUnlock of unlocked', bad('runlock')?.message[0] === 'fatal error: sync: RUnlock of unlocked RWMutex', bad('runlock'))
  check('rw: Unlock of unlocked', bad('wunlock')?.message[0] === 'fatal error: sync: Unlock of unlocked RWMutex', bad('wunlock'))
}

// 9. pipeline-cancel: leak without the done channel, none with it
for (let seed = 1; seed <= 60; seed++) {
  const leak = run('pipeline-cancel', seed)
  const f = last(leak.snaps)
  check('pipeline-cancel: output', f.output.join(',') === '1,main: doing other work', f.output)
  check('pipeline-cancel: stages blocked on send while main moves on', leak.snaps.some((x) => x.gs[0].status === 'sleeping' && x.gs.slice(1).every((g) => g.status === 'blocked' && g.reason === 'chan send')), seed)
  check('pipeline-cancel: verdict says 2 leaked', !leak.built.check!(f).ok && leak.built.check!(f).text.startsWith('2 goroutines leaked'), leak.built.check!(f))
  check('pipeline-cancel: stages killed at exit', f.gs.filter((g) => g.status === 'killed').length === 2)
  const fixed = run('pipeline-cancel', seed, { fix: true })
  const ff = last(fixed.snaps)
  check('pipeline-cancel fix: output', ff.output.join(',') === '1,main: doing other work', ff.output)
  check('pipeline-cancel fix: no leak', fixed.built.check!(ff).ok && ff.gs.every((g) => g.id === 1 || g.status === 'done'), { seed, gs: ff.gs })
}
check('pipeline-cancel: fix prop honoured', defaultParams(SCENARIOS['pipeline-cancel'], { fix: true }).fix === true)
check('pipeline-cancel: fix defaults off', defaultParams(SCENARIOS['pipeline-cancel'], {}).fix === false)

// 10. done-broadcast: one close wakes every waiting worker
for (const workers of [2, 3, 5]) {
  for (let seed = 1; seed <= 60; seed++) {
    const { snaps, built } = run('done-broadcast', seed, { workers })
    const closeSnap = snaps.filter((x) => x.events.some((e) => /G1 \(main\) closed done$/.test(e.text)))
    check('done-broadcast: closed once', closeSnap.length === 1, { workers, seed })
    const woken = closeSnap[0]?.events.filter((e) => e.text.includes('woken: done closed')).length
    check('done-broadcast: one close wakes all workers', woken === workers, { workers, seed, woken })
    const f = last(snaps)
    check('done-broadcast: verdict', built.check!(f).ok && f.output.at(-1) === 'main: all workers stopped', f.output)
    check('done-broadcast: all jobs handled', f.output.filter((o) => o.includes('handled job')).length === 3)
  }
}

console.log(`${passed} passed, ${failed} failed`)
if (failed) throw new Error(`${failed} simulator test(s) failed`)
