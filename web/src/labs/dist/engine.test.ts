/**
 * Engine tests: `node web/src/labs/dist/engine.test.ts` (Node 22+, type stripping).
 * Each property is checked over many seeds.
 */
import assert from 'node:assert/strict'
import { run, type Action, type RunCfg } from './engine.ts'
import { EXPERIMENTS, META, ORDER, defaultOpts } from './content.ts'
import type { DistExperiment } from '../../types/viz.ts'
import { SAGA_STEPS } from './txn.ts'
import { distGallery } from './gallery.ts'
import { assign, RING_KEYS } from './membership.ts'

function cfg(id: DistExperiment, seed: number, opts: Record<string, string | number | boolean> = {}, nodes?: number): RunCfg {
  const m = META[id]
  return { seed, nodes: nodes ?? m.nodes?.def ?? 3, net: { ...m.net }, opts: { ...defaultOpts(m), ...opts } }
}
let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log('ok -', name)
}

test('every experiment runs and is deterministic for a seed', () => {
  for (const id of ORDER) {
    const a = run(EXPERIMENTS[id], cfg(id, 7), [], 200)
    const b = run(EXPERIMENTS[id], cfg(id, 7), [], 200)
    assert.equal(a.frames.length, 201)
    assert.deepEqual(a.log, b.log, id)
    assert.deepEqual(a.frames[200].metrics, b.frames[200].metrics, id)
  }
})

test('injecting at tick t leaves frames before t unchanged', () => {
  const id = 'leader-election'
  const base = run(EXPERIMENTS[id], cfg(id, 3), [], 150)
  const inj = run(EXPERIMENTS[id], cfg(id, 3), [{ t: 80, kind: 'crash', node: 'S2' }], 150)
  assert.deepEqual(base.frames[79], inj.frames[79])
  assert.notDeepEqual(base.frames[100].nodes, inj.frames[100].nodes)
})

test('quorum: W+R>N never returns a stale value (crashes, loss, jitter)', () => {
  for (let seed = 1; seed <= 60; seed++) {
    for (const [N, W, R] of [[3, 2, 2], [5, 3, 3], [5, 4, 2], [5, 1, 5]]) {
      const actions: Action[] = [
        { t: 40, kind: 'crash', node: 'R1' },
        { t: 70, kind: 'net', net: { loss: 0.1, jitter: 4 } },
        { t: 110, kind: 'restart', node: 'R1', durable: true },
        { t: 150, kind: 'partition', groups: { R2: 1 } },
        { t: 190, kind: 'heal' },
      ]
      const r = run(EXPERIMENTS.quorum, cfg('quorum', seed, { W, R }, N), actions, 260)
      assert.equal(r.ops.filter((o) => o.status === 'stale').length, 0, `seed ${seed} N=${N} W=${W} R=${R}`)
      if (R < N) assert.ok(r.ops.filter((o) => o.kind === 'read' && o.status === 'ok').length > 2, `few reads seed ${seed}`)
    }
  }
})

test('quorum: W+R<=N does produce stale reads for some seeds', () => {
  let stale = 0
  for (let seed = 1; seed <= 20; seed++) {
    const r = run(EXPERIMENTS.quorum, cfg('quorum', seed, { W: 1, R: 1 }, 5), [], 300)
    stale += r.ops.filter((o) => o.status === 'stale').length
  }
  assert.ok(stale > 0)
})

test('raft: at most one leader per term over many seeds (crashes, partitions, loss)', () => {
  let elected = 0
  for (let seed = 1; seed <= 80; seed++) {
    const actions: Action[] = [
      { t: 60, kind: 'custom', id: 'crash-leader' },
      { t: 90, kind: 'net', net: { loss: 0.15 } },
      { t: 130, kind: 'custom', id: 'isolate-leader' },
      { t: 200, kind: 'heal' },
      { t: 210, kind: 'restart', node: 'S1', durable: true },
      { t: 210, kind: 'restart', node: 'S2', durable: true },
      { t: 210, kind: 'restart', node: 'S3', durable: true },
      { t: 210, kind: 'restart', node: 'S4', durable: true },
      { t: 210, kind: 'restart', node: 'S5', durable: true },
      { t: 240, kind: 'crash', node: 'S3' },
      { t: 260, kind: 'restart', node: 'S3', durable: true },
    ]
    const randomized = seed % 4 !== 0
    const r = run(EXPERIMENTS['leader-election'], cfg('leader-election', seed, { randomized }), actions, 400)
    const L: Record<number, string[]> = r.sim.g.leaders ?? {}
    for (const [term, ls] of Object.entries(L)) assert.equal(ls.length, 1, `seed ${seed} term ${term}: ${ls}`)
    elected += Object.keys(L).length
    // committed entries are never lost: every live node's committed prefix agrees
    const nodes = r.sim.nodes.filter((n) => n.kind === 'replica')
    for (const a of nodes)
      for (const b of nodes) {
        const k = Math.min(a.d.commit, b.d.commit)
        assert.deepEqual(a.d.log.slice(0, k), b.d.log.slice(0, k), `seed ${seed}: committed logs diverge`)
      }
  }
  assert.ok(elected > 80)
})

test('raft: a partitioned old leader steps down after healing', () => {
  const r = run(EXPERIMENTS['leader-election'], cfg('leader-election', 5), [{ t: 80, kind: 'custom', id: 'isolate-leader' }, { t: 200, kind: 'heal' }], 300)
  const f = r.frames[300]
  assert.equal(f.nodes.filter((n) => n.role === 'Leader').length, 1)
  assert.ok(r.log.some((e) => e.text.includes('steps down')))
})

test('2PC: coordinator crash after PREPARE blocks YES voters until recovery', () => {
  for (let seed = 1; seed <= 20; seed++) {
    const r = run(EXPERIMENTS['two-phase-commit'], cfg('two-phase-commit', seed), [{ t: 30, kind: 'custom', id: 'arm-crash' }], 160)
    const blocked = r.frames[160].metrics.blocked
    assert.equal(blocked, 3, `seed ${seed}: all participants in doubt`)
    const rec = run(EXPERIMENTS['two-phase-commit'], cfg('two-phase-commit', seed), [{ t: 30, kind: 'custom', id: 'arm-crash' }, { t: 160, kind: 'restart', node: 'Co', durable: true }], 260)
    assert.equal(rec.frames[260].metrics.blocked, 0, `seed ${seed}: recovery unblocks`)
    // atomic: no transaction committed on one participant and aborted on another
    const ps = rec.sim.nodes.filter((n) => n.kind === 'service')
    const ids = new Set(ps.flatMap((p) => Object.keys(p.d.st)))
    for (const id of ids) {
      const st = ps.map((p) => p.d.st[id])
      assert.ok(!(st.includes('committed') && st.includes('aborted')), `seed ${seed} ${id}`)
    }
  }
})

test('saga: compensates exactly the completed steps', () => {
  for (let k = 0; k < SAGA_STEPS.length; k++) {
    for (let seed = 1; seed <= 10; seed++) {
      const svc = SAGA_STEPS[k].svc
      const r = run(EXPERIMENTS.saga, cfg('saga', seed, { auto: false }), [{ t: 1, kind: 'custom', id: 'fail', arg: svc }], 150)
      const o = r.sim.node('O').d.sagas.S1
      assert.equal(o.phase, 'compensated')
      assert.deepEqual(o.done, Array.from({ length: k }, (_, i) => i))
      assert.deepEqual([...o.comped].sort(), o.done.filter((i: number) => SAGA_STEPS[i].comp))
      SAGA_STEPS.forEach((s, i) => {
        const st = r.sim.node(s.svc).d.st.S1
        assert.equal(st, i < k ? 'undone' : undefined, `fail at ${svc}: ${s.svc}`)
      })
    }
  }
})

test('idempotency: lost responses → duplicates without key, exactly one charge per payment with key', () => {
  for (let seed = 1; seed <= 30; seed++) {
    const actions: Action[] = [{ t: 0, kind: 'net', net: { loss: 0.2 } }, { t: 60, kind: 'custom', id: 'slow' }]
    const withKey = run(EXPERIMENTS.idempotency, cfg('idempotency', seed, { key: true }), actions, 300)
    assert.equal(withKey.frames[300].metrics.dup, 0, `seed ${seed}`)
    const L = withKey.sim.node('API').d.ledger
    assert.equal(new Set(L.map((c: { pay: number }) => c.pay)).size, L.length)
  }
  const noKey = run(EXPERIMENTS.idempotency, cfg('idempotency', 1, { key: false }), [], 100)
  assert.ok(noKey.frames[100].metrics.dup >= 1)
})

test('distributed lock: GC pause corrupts without fencing, fencing rejects the stale write', () => {
  const act: Action[] = [{ t: 1, kind: 'custom', id: 'gc', arg: 'C1' }]
  const off = run(EXPERIMENTS['distributed-lock'], cfg('distributed-lock', 2, { fencing: false }), act, 200)
  assert.ok(off.frames[200].metrics.corrupt >= 1)
  const on = run(EXPERIMENTS['distributed-lock'], cfg('distributed-lock', 2, { fencing: true }), act, 200)
  assert.equal(on.frames[200].metrics.corrupt, 0)
  assert.ok(on.frames[200].metrics.rejected >= 1)
})

test('CAP: CP minority is unavailable, AP diverges then converges after heal', () => {
  const part: Action[] = [{ t: 20, kind: 'partition', groups: { C: 1, P2: 1 } }, { t: 140, kind: 'heal' }]
  const cp = run(EXPERIMENTS.cap, cfg('cap', 4, { mode: 'CP' }), part, 220)
  const p2fail = cp.ops.filter((o) => o.client === 'P2' && o.start > 25 && o.start < 120 && o.status === 'fail').length
  const p1ok = cp.ops.filter((o) => o.client === 'P1' && o.start > 25 && o.start < 120 && o.status === 'ok').length
  assert.ok(p2fail > 2 && p1ok > 2)
  const ap = run(EXPERIMENTS.cap, cfg('cap', 4, { mode: 'AP' }), part, 220)
  assert.equal(ap.ops.filter((o) => o.start > 25 && o.start < 120 && o.status === 'fail').length, 0)
  assert.ok(ap.frames.slice(30, 140).some((f) => new Set(f.nodes.filter((n) => n.kind === 'replica').map((n) => n.lines[0])).size > 1), 'diverged')
  const quiet = run(EXPERIMENTS.cap, cfg('cap', 4, { mode: 'AP', auto: false }), [{ t: 0, kind: 'custom', id: 'op', arg: 'P1:w' }, { t: 0, kind: 'custom', id: 'op', arg: 'P2:w' }, ...part], 220)
  const reps = quiet.frames[220].nodes.filter((n) => n.kind === 'replica')
  assert.equal(new Set(reps.map((n) => n.lines.join())).size, 1, 'converged')
})

test('leader-follower: async failover can lose acked writes, sync never does', () => {
  let asyncLost = 0
  for (let seed = 1; seed <= 15; seed++) {
    const act: Action[] = [{ t: 50, kind: 'crash', node: 'R1' }]
    asyncLost += run(EXPERIMENTS['leader-follower'], cfg('leader-follower', seed, { repl: 'async' }), act, 150).frames[150].metrics.lost
    const sync = run(EXPERIMENTS['leader-follower'], cfg('leader-follower', seed, { repl: 'sync' }), act, 150)
    assert.equal(sync.frames[150].metrics.lost, 0, `seed ${seed}`)
  }
  assert.ok(asyncLost > 0)
})

test('strong consistency: linearizable mode never serves stale reads; fast mode can', () => {
  let fastStale = 0
  for (let seed = 1; seed <= 20; seed++) {
    const act: Action[] = [{ t: 60, kind: 'partition', groups: { F1: 1 } }, { t: 120, kind: 'heal' }, { t: 130, kind: 'net', net: { loss: 0.1 } }]
    const lin = run(EXPERIMENTS['strong-consistency'], cfg('strong-consistency', seed), act, 250)
    assert.equal(lin.frames[250].metrics.stale, 0, `seed ${seed}`)
    fastStale += run(EXPERIMENTS['strong-consistency'], cfg('strong-consistency', seed, { mode: 'fast' }), act, 250).frames[250].metrics.stale
  }
  assert.ok(fastStale > 0)
})

test('eventual consistency: random reads violate RYW; leader and token reads never do', () => {
  let ryw = 0
  for (let seed = 1; seed <= 15; seed++) {
    ryw += run(EXPERIMENTS['eventual-consistency'], cfg('eventual-consistency', seed), [], 200).frames[200].metrics.ryw
    for (const read of ['leader', 'token']) assert.equal(run(EXPERIMENTS['eventual-consistency'], cfg('eventual-consistency', seed, { read }), [], 200).frames[200].metrics.ryw, 0)
  }
  assert.ok(ryw > 0)
  const q = run(EXPERIMENTS['eventual-consistency'], cfg('eventual-consistency', 1), [{ t: 60, kind: 'custom', id: 'workload', arg: 'off' }], 160)
  assert.equal(q.frames[160].banner?.tone, 'ok', 'converged after quiet period')
})

test('retries: immediate retries stay overloaded after a brownout; a retry budget recovers', () => {
  const act: Action[] = [{ t: 30, kind: 'custom', id: 'brownout' }]
  const storm = run(EXPERIMENTS.retries, cfg('retries', 1, { policy: 'immediate' }), act, 200)
  const budget = run(EXPERIMENTS.retries, cfg('retries', 1, { policy: 'budget' }), act, 200)
  const none = run(EXPERIMENTS.retries, cfg('retries', 1, { policy: 'none' }), act, 200)
  console.log('   queue@200 immediate/backoff/budget/none:', storm.frames[200].metrics.queue, run(EXPERIMENTS.retries, cfg('retries', 1, { policy: 'backoff' }), act, 200).frames[200].metrics.queue, budget.frames[200].metrics.queue, none.frames[200].metrics.queue)
  assert.ok(storm.frames[200].metrics.queue > 100)
  assert.ok(budget.frames[200].metrics.queue < 20)
  assert.ok(none.frames[200].metrics.queue < 20)
})

test('backpressure: unbounded grows, bounded policies stay bounded', () => {
  const u = run(EXPERIMENTS.backpressure, cfg('backpressure', 1), [], 200)
  assert.ok(u.frames[200].metrics.queue > 60)
  for (const policy of ['block', 'drop', 'shed']) {
    const r = run(EXPERIMENTS.backpressure, cfg('backpressure', 1, { policy }), [], 200)
    assert.ok(r.frames[200].metrics.queue <= 80, policy)
    assert.ok(r.frames[200].metrics.latency < u.frames[200].metrics.latency, policy)
  }
})

test('gossip: every live member detects a crash within a bound; no false suspicions with a safe timeout', () => {
  for (let seed = 1; seed <= 20; seed++) {
    const r = run(EXPERIMENTS.gossip, cfg('gossip', seed, { tfail: 40 }), [{ t: 100, kind: 'crash', node: 'N3' }], 300)
    const d = r.sim.g.detects[0]
    assert.ok(d.all !== undefined && d.all - d.at <= 90, `seed ${seed}: detected after ${d.all - d.at}`)
    assert.equal(r.frames[300].metrics.falseTotal, 0, `seed ${seed}`)
    // a crashed member never refutes: the suspicion is permanent
    for (const n of r.sim.nodes) if (n.up) assert.ok(n.d.suspects.N3 !== undefined)
  }
})

test('gossip: a short timeout or a long pause produces false suspicions that are later refuted', () => {
  let short = 0
  let paused = 0
  for (let seed = 1; seed <= 10; seed++) {
    short += run(EXPERIMENTS.gossip, cfg('gossip', seed, { tfail: 15 }), [], 300).frames[300].metrics.falseTotal
    const p = run(EXPERIMENTS.gossip, cfg('gossip', seed, { tfail: 25 }), [{ t: 60, kind: 'pause', node: 'N2', ticks: 30 }], 200)
    if (p.frames[200].metrics.falseTotal > 0) paused++
    assert.equal(p.frames[200].metrics.wrong, 0, `seed ${seed}: suspicion of the paused member must be refuted`)
  }
  assert.ok(short > 0)
  assert.ok(paused >= 8)
})

test('gossip: phi accrual (threshold 3) detects crashes and stays quiet otherwise', () => {
  for (let seed = 1; seed <= 10; seed++) {
    const r = run(EXPERIMENTS.gossip, cfg('gossip', seed, { detector: 'phi', phiMax: 3 }), [{ t: 100, kind: 'crash', node: 'N5' }], 350)
    const d = r.sim.g.detects[0]
    assert.ok(d.all !== undefined, `seed ${seed}`)
    assert.equal(r.frames[350].metrics.falseTotal, 0, `seed ${seed}`)
  }
})

test('hash ring: a join moves about 1/N of keys, all to the new node; mod N moves most keys', () => {
  for (let seed = 1; seed <= 5; seed++) {
    const ring = run(EXPERIMENTS['hash-ring'], cfg('hash-ring', seed, { vnodes: 50 }), [{ t: 20, kind: 'custom', id: 'add' }], 40)
    const [c] = ring.sim.g.changes
    assert.ok(c.moved / RING_KEYS > 0.15 && c.moved / RING_KEYS < 0.4, `ring moved ${c.moved}`)
    assert.deepEqual(Object.keys(c.to), ['C4'])
    assert.ok(Object.keys(c.from).length === 3, 'keys come from every old node')
    const mod = run(EXPERIMENTS['hash-ring'], cfg('hash-ring', seed, { scheme: 'modn' }), [{ t: 20, kind: 'custom', id: 'add' }], 40)
    assert.ok(mod.sim.g.changes[0].moved / RING_KEYS > 0.6)
    // moved keys miss once: the hit rate dips right after the change
    assert.ok(ring.frames[22].metrics.hitRate < 100 && mod.frames[22].metrics.hitRate < ring.frames[22].metrics.hitRate)
  }
})

test('hash ring: a crash moves only the crashed node\'s keys', () => {
  const r = run(EXPERIMENTS['hash-ring'], cfg('hash-ring', 1, { vnodes: 50 }, 4), [{ t: 10, kind: 'crash', node: 'C2' }], 20)
  const [c] = r.sim.g.changes
  assert.deepEqual(Object.keys(c.from), ['C2'])
  assert.ok(!Object.keys(c.to).includes('C2'))
  assert.equal(assign(['C1', 'C2'], 'ring', 10).length, RING_KEYS)
})

test('outbox: never loses an event; the inbox makes relay duplicates harmless; dual write loses events', () => {
  for (let seed = 1; seed <= 15; seed++) {
    const faults: Action[] = [
      { t: 25, kind: 'custom', id: 'crash-svc' },
      { t: 45, kind: 'custom', id: 'crash-relay' },
      { t: 80, kind: 'net', net: { loss: 0.15 } },
      { t: 110, kind: 'crash', node: 'B' },
      { t: 135, kind: 'restart', node: 'B', durable: true },
      { t: 150, kind: 'custom', id: 'crash-relay' },
      { t: 200, kind: 'net', net: { loss: 0 } },
      { t: 220, kind: 'custom', id: 'workload', arg: 'off' },
    ]
    for (const dedup of [false, true]) {
      const r = run(EXPERIMENTS.outbox, cfg('outbox', seed, { mode: 'outbox', dedup }), faults, 420)
      const m = r.frames[420].metrics
      assert.equal(m.lost, 0, `seed ${seed}`)
      assert.equal(m.backlog, 0, `seed ${seed}: backlog drains`)
      assert.equal(m.published, m.committed, `seed ${seed}`)
      assert.ok(m.dupDeliveries > 0, `seed ${seed}: relay crash republishes`)
      if (dedup) assert.equal(m.dupEffects, 0, `seed ${seed}`)
      else assert.ok(m.dupEffects > 0, `seed ${seed}`)
    }
    const dual = run(EXPERIMENTS.outbox, cfg('outbox', seed, { mode: 'dual' }), faults, 420)
    assert.ok(dual.frames[420].metrics.lost > 0, `seed ${seed}`)
  }
})

test('gallery lists every experiment with its content title', () => {
  assert.deepEqual(distGallery.map((g) => (g.spec.props as { experiment: DistExperiment }).experiment), ORDER)
  for (const g of distGallery) assert.equal(g.title, META[(g.spec.props as { experiment: DistExperiment }).experiment].title)
})

console.log(`\n${passed} tests passed`)
