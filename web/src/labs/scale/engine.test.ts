/// <reference types="node" />
/**
 * Tests for the scalability simulator and concept algorithms.
 * Run: `node web/src/labs/scale/engine.test.ts` (Node 22+ strips the types).
 */
import assert from 'node:assert/strict'
import { DEFAULT_CONFIG, Simulation, analyze, erlangC, mmc, withInitial, type SimConfig } from './engine.ts'
import { SCENARIOS } from './scenarios.ts'
import { simulateMQ, type MqParams } from './mq.ts'
import { HashRing, fnv32a, hash32, maxInWindow, modOwner, runLFU, runLRU, runLimiter, simulateLB, traffic, type LbOptions } from './concepts.ts'

let passed = 0
function test(name: string, fn: () => void) {
  try {
    fn()
    passed++
    console.log('ok  ', name)
  } catch (e) {
    console.log('FAIL', name)
    throw e
  }
}
const near = (got: number, want: number, rel: number, what: string) =>
  assert.ok(Math.abs(got - want) <= rel * Math.abs(want), `${what}: got ${got.toFixed(5)}, want ${want.toFixed(5)} ±${rel * 100}%`)

/** Pure queue: no network, DB, memory limit, timeouts or bounded queue. */
const pure = (over: Partial<SimConfig>): SimConfig => ({
  ...DEFAULT_CONFIG, netMs: 0, timeoutMs: 0, memPerReqMB: 0, queueBounded: false, db: false, lb: false, servers: 1, ...over,
})

test('Erlang C sanity', () => {
  near(erlangC(1, 0.7), 0.7, 1e-9, 'M/M/1 P(wait)=rho')
  // known value: c=2, a=1 → C = 1/3
  near(erlangC(2, 1), 1 / 3, 1e-9, 'M/M/2 a=1')
  const q = mmc(7, 10, 1)
  near(q.wq, 0.7 / 3, 1e-9, 'M/M/1 Wq = rho/(mu-lambda)')
})

for (const seed of [1, 7, 2024]) {
  test(`M/M/1 mean wait matches analytic (rho=0.7, seed ${seed})`, () => {
    // μ = 100/s (10 ms), λ = 70/s → Wq = 0.7/(100-70) = 23.33 ms
    const sim = new Simulation(pure({ seed, rps: 70, cores: 1, cpuMs: 10, durationS: 3000 })).runAll()
    const s = sim.summary()
    const a = mmc(70, 100, 1)
    near(s.tiers[0].meanWaitMs, a.wq * 1000, 0.08, 'Wq')
    near(s.tiers[0].util, 0.7, 0.03, 'utilization')
    near(s.lat!.mean, a.w * 1000, 0.07, 'response time')
  })
}

for (const seed of [3, 99]) {
  test(`M/M/4 mean wait matches Erlang C (rho=0.8, seed ${seed})`, () => {
    // c = 4 cores, μ = 50/s each (20 ms), λ = 160/s
    const sim = new Simulation(pure({ seed, rps: 160, cores: 4, cpuMs: 20, durationS: 1500 })).runAll()
    const s = sim.summary()
    const a = mmc(160, 50, 4)
    near(s.tiers[0].meanWaitMs, a.wq * 1000, 0.1, 'Wq')
    near(s.tiers[0].util, 0.8, 0.03, 'utilization')
  })
}

test('M/D/1 mean wait matches Pollaczek–Khinchine', () => {
  const sim = new Simulation(pure({ seed: 5, rps: 70, cores: 1, cpuMs: 10, service: 'det', durationS: 2000 })).runAll()
  near(sim.summary().tiers[0].meanWaitMs, mmc(70, 100, 1, 'det').wq * 1000, 0.08, 'Wq')
})

test('M/M/c DB tier (cache miss path) matches analytic', () => {
  // app is fast; DB: 10 conns × (1/25ms) = 400/s, λ_db = 300 × (1-0.5) = 150 → but writes skip cache
  const cfg = pure({ seed: 11, rps: 300, cores: 64, cpuMs: 1, db: true, dbConns: 4, dbMs: 20, writeFrac: 0, cache: true, hitRate: 0.5, cacheMs: 1, durationS: 1000 })
  const s = new Simulation(cfg).runAll().summary()
  const a = analyze(cfg)
  const dbModel = a.tiers.find((t) => t.name === 'DB')!.q
  near(dbModel.rho, 0.75, 1e-9, 'analytic rho')
  near(s.tiers[1].util, 0.75, 0.04, 'DB utilization')
  near(s.tiers[1].meanWaitMs, dbModel.wq * 1000, 0.12, 'DB pool wait')
  near(s.lat!.mean, a.meanMs, 0.08, 'end-to-end mean')
})

test("Little's law L = λW holds (with timeouts, bounded queue, DB, closed loop)", () => {
  const cases: Partial<SimConfig>[] = [
    { rps: 90, cores: 1, cpuMs: 10 },
    { rps: 130, cores: 1, cpuMs: 10, timeoutMs: 300, queueBounded: true, queueCap: 20 },
    { rps: 400, lb: true, servers: 3, cores: 2, cpuMs: 10, db: true, dbConns: 5, dbMs: 15, replicas: 1, cache: true, hitRate: 0.6, timeoutMs: 800, memPerReqMB: 50 },
    { arrival: 'closed', users: 80, thinkMs: 200, cores: 2, cpuMs: 8, db: true, async: true, workers: 2 },
  ]
  for (const [i, c] of cases.entries()) {
    const s = new Simulation(pure({ seed: 100 + i, durationS: 600, ...c })).runAll().summary()
    near(s.little.L, s.little.lambda * s.little.W, 0.03, `case ${i}: L vs λW`)
  }
})

test('overload: bounded queue rejects, unbounded queue times out', () => {
  const base = { rps: 130, cores: 1, cpuMs: 10, timeoutMs: 1000, durationS: 200 }
  const unb = new Simulation(pure({ ...base, seed: 1 })).runAll().summary()
  const bnd = new Simulation(pure({ ...base, seed: 1, queueBounded: true, queueCap: 10 })).runAll().summary()
  assert.ok(unb.timeouts > unb.ok * 0.2, 'unbounded: many timeouts')
  assert.equal(bnd.timeouts, 0, 'bounded: no timeouts')
  assert.ok(bnd.rejects > 0, 'bounded: rejects')
  assert.ok(bnd.throughput > unb.throughput, 'bounded queue has better goodput')
  assert.ok(bnd.lat!.p99 < 200, 'bounded p99 stays low')
})

test('determinism: same seed → same result', () => {
  const c = pure({ seed: 9, rps: 80, cores: 1, cpuMs: 10, durationS: 100 })
  assert.deepEqual(new Simulation(c).runAll().summary(), new Simulation(c).runAll().summary())
})

test('fnv32a matches Go hash/fnv New32a', () => {
  // Go: fnv.New32a().Write([]byte("hello")).Sum32() == 0x4f9f2cab ; "" == 0x811c9dc5
  assert.equal(fnv32a(''), 0x811c9dc5)
  assert.equal(fnv32a('hello'), 0x4f9f2cab)
  // Go snippet: hash32("user:1") printed by the scratch program
  assert.equal(hash32('user:1'), 1763983599)
})

test('consistent hashing moves ≈ K/N keys; mod N moves most', () => {
  const K = 20000
  const keys = Array.from({ length: K }, (_, i) => 'key-' + i)
  for (const N of [3, 5, 8]) {
    const nodes = Array.from({ length: N }, (_, i) => 'node-' + i)
    const ring = new HashRing(150, nodes)
    const before = keys.map((k) => ring.owner(k))
    ring.add('node-new')
    let moved = 0
    keys.forEach((k, i) => {
      const o = ring.owner(k)
      if (o !== before[i]) { moved++; assert.equal(o, 'node-new', 'keys only move to the new node') }
    })
    const ideal = 1 / (N + 1)
    near(moved / K, ideal, 0.3, `N=${N} moved fraction`)
    const after = [...nodes, 'node-new']
    const modMoved = keys.filter((k) => modOwner(k, nodes) !== modOwner(k, after)).length / K
    assert.ok(modMoved > 0.6, `mod N moved ${modMoved}`)
    ring.remove('node-new')
    assert.ok(keys.every((k, i) => ring.owner(k) === before[i]), 'removing restores owners')
  }
})

test('token bucket never allows more than burst + rate×t', () => {
  for (const pattern of ['steady', 'bursty', 'spike', 'boundary'] as const) {
    for (const [rate, burst] of [[5, 10], [2, 1], [20, 5]]) {
      const times = traffic(pattern, 15, 20, 3)
      const res = runLimiter('token-bucket', { rate, burst }, times)
      const allowed = times.filter((_, i) => res.decisions[i] === 'allow')
      for (let i = 0; i < allowed.length; i++) {
        for (let j = i; j < allowed.length; j++) {
          assert.ok(j - i + 1 <= burst + rate * (allowed[j] - allowed[i]) + 1e-9, `${pattern} r=${rate} b=${burst}`)
        }
      }
      // and from t=0 (bucket starts full)
      allowed.forEach((t, i) => assert.ok(i + 1 <= burst + rate * t + 1e-9))
    }
  }
})

test('sliding log never exceeds limit per 1 s; fixed window can double at a boundary', () => {
  const times = traffic('boundary', 10, 12, 1)
  const ok = (k: 'sliding-log' | 'fixed-window') => times.filter((_, i) => runLimiter(k, { rate: 10, burst: 10 }, times).decisions[i] === 'allow')
  assert.ok(maxInWindow(ok('sliding-log'), 1) <= 10)
  assert.equal(maxInWindow(ok('fixed-window'), 1), 20)
})

test('leaky bucket releases at most `rate` per second (+1)', () => {
  const times = traffic('spike', 10, 10, 2)
  const res = runLimiter('leaky-bucket', { rate: 5, burst: 8 }, times)
  const rel = res.release.filter((x): x is number => x !== null)
  assert.ok(maxInWindow(rel, 1) <= 6)
})

test('LRU and LFU eviction', () => {
  const seq = 'A B C A D A E B'.split(' ')
  const lru = runLRU(3, seq)
  assert.deepEqual(lru.map((s) => s.evicted), [null, null, null, null, 'B', null, 'C', 'D'])
  const lfu = runLFU(3, seq)
  // after A B C A: D evicts B (count 1, older than C); E evicts C; B evicts D
  assert.deepEqual(lfu.map((s) => s.evicted), [null, null, null, null, 'B', null, 'C', 'D'])
  assert.deepEqual(runLFU(2, 'A A B C'.split(' ')).map((s) => s.evicted), [null, null, null, 'B'])
  assert.deepEqual(runLRU(2, 'A A B C'.split(' ')).map((s) => s.evicted), [null, null, null, 'A'])
})

test('load balancer: least-conn / p2c beat random on tail latency; failures stop after health checks', () => {
  const o: LbOptions = { backends: 5, rps: 400, costMs: 10, workers: 1, uneven: true, fail: -1, failAt: 0, hcInterval: 1, hcFails: 2, healthChecks: true, durS: 60, seed: 4, clients: 50 }
  const rand = simulateLB('random', o)
  const lc = simulateLB('least-conn', o)
  const p2 = simulateLB('p2c', o)
  assert.ok(lc.p99 < rand.p99 && p2.p99 < rand.p99, `p99 rand ${rand.p99} lc ${lc.p99} p2c ${p2.p99}`)
  const f = simulateLB('round-robin', { ...o, uneven: false, rps: 200, fail: 2, failAt: 10 })
  const last = f.frames[f.frames.length - 1]
  assert.equal(last.inRotation[2], false)
  const at15 = f.frames.find((fr) => fr.t >= 15)!
  assert.equal(last.failed[2], at15.failed[2], 'no failures after removal')
  assert.ok(f.failures > 0 && f.failures < 200 * 3.5)
})

test('message queue: at-least-once duplicates but never loses; at-most-once loses but never duplicates; per-key order', () => {
  const base: MqParams = { partitions: 3, consumers: 3, rate: 6, procTicks: 2, keys: 8, poisonPct: 5, maxAttempts: 3, crash: true, commitEvery: 5, mode: 'at-least-once', ticks: 600, seed: 2 }
  const alo = simulateMQ(base)
  const fa = alo.frames[alo.frames.length - 1]
  assert.ok(fa.duplicates > 0, 'crash with batched commits → redelivery duplicates')
  assert.equal(fa.lost, 0)
  assert.equal(alo.orderViolations, 0)
  // everything committed was processed or dead-lettered
  const dl = new Set(alo.dlq.map((m) => m.id))
  alo.logs.forEach((log, q) => log.slice(0, fa.committed[q]).forEach((m) => assert.ok(alo.processedCount.has(m.id) || dl.has(m.id), 'committed but not processed')))
  assert.ok(alo.dlq.every((m) => m.poison))
  const amo = simulateMQ({ ...base, mode: 'at-most-once', procTicks: 4, seed: 6 })
  const fm = amo.frames[amo.frames.length - 1]
  assert.equal(fm.duplicates, 0)
  assert.ok(fm.lost >= 1, 'crash mid-processing loses the in-flight message')
  const one = simulateMQ({ ...base, crash: false, commitEvery: 1 })
  assert.equal(one.frames[one.frames.length - 1].duplicates, 0)
})

test('bulkhead scenario: a slow dependency starves other requests; a bulkhead isolates it', () => {
  const cfg = SCENARIOS.bulkhead.cfg
  for (const seed of [1, 42]) {
    const off = new Simulation({ ...cfg, seed }).runAll().summary()
    const on = new Simulation({ ...cfg, seed, bulkhead: true }).runAll().summary()
    const rate = (c: { arrivals: number; ok: number }) => c.ok / c.arrivals
    assert.ok(off.byClass && on.byClass)
    assert.ok(rate(off.byClass.other) < 0.7, `no bulkhead: requests without the dependency should fail a lot, got ${rate(off.byClass.other)}`)
    assert.equal(off.fallbacks, 0)
    assert.ok(rate(on.byClass.other) > 0.99, `bulkhead: requests without the dependency recover, got ${rate(on.byClass.other)}`)
    assert.ok(on.fallbacks > 0, 'bulkhead full → fallbacks')
    assert.ok(on.fallbacks <= on.ok, 'fallbacks are counted as successes')
    // healthy dependency: the bulkhead is never full
    const healthy = new Simulation({ ...cfg, seed, bulkhead: true, depMs: 40 }).runAll().summary()
    assert.equal(healthy.fallbacks, 0)
    assert.ok(rate(healthy.byClass!.other) > 0.99)
  }
})

test('dependency runs are deterministic and leave dependency-free runs untouched', () => {
  const cfg = { ...SCENARIOS.bulkhead.cfg, bulkhead: true, durationS: 20 }
  const a = new Simulation(cfg).runAll()
  const b = new Simulation(cfg).runAll()
  assert.deepEqual(a.summary(), b.summary())
  assert.deepEqual(a.buckets, b.buckets)
  // dep=false must not consume random numbers: same summary as before the feature (byClass null)
  const plain = new Simulation({ ...DEFAULT_CONFIG, depMs: 9999, bulkhead: true }).runAll().summary()
  const plain2 = new Simulation(DEFAULT_CONFIG).runAll().summary()
  assert.deepEqual(plain, plain2)
  assert.equal(plain.byClass, null)
})

test('withInitial merges only known keys with matching types', () => {
  const c = withInitial(DEFAULT_CONFIG, { rps: 123, bulkhead: true, db: true })
  assert.equal(c.rps, 123)
  assert.equal(c.bulkhead, true)
  assert.equal(c.db, true)
  const bad = withInitial(DEFAULT_CONFIG, { rps: 'x' as unknown as number, ...({ nope: 1 } as object) })
  assert.equal(bad.rps, DEFAULT_CONFIG.rps)
  assert.ok(!('nope' in bad))
  assert.equal(withInitial(DEFAULT_CONFIG, undefined), DEFAULT_CONFIG)
})

console.log(`\n${passed} passed`)
