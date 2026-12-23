/**
 * Model tests for the system design visualizations:
 *   node web/src/viz/sd/models.test.ts   (Node 22+, type stripping)
 */
import assert from 'node:assert/strict'
import { simulate, type BreakerCfg } from './breaker.ts'
import { buildTrace, presetSpans } from './trace.ts'
import { DEFAULT_EVENTS, simulateWindows, windowsFor, type WinCfg } from './windows.ts'
import { bucketize, histogramQuantile, nearestRank, samplesFor, stats, DEFAULT_BUCKETS } from './histogram.ts'
import { sdVizGallery } from './gallery.ts'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log('ok -', name)
}

const bcfg = (o: Partial<BreakerCfg> = {}): BreakerCfg => ({ scenario: 'outage', threshold: 3, cooldown: 4, probes: 1, disabled: false, ticks: 40, ...o })

test('breaker: opens after exactly `threshold` consecutive failures', () => {
  const s = simulate(bcfg())
  const firstOpen = s.findIndex((x) => x.after === 'open')
  assert.equal(firstOpen, 8) // failures at t=6,7,8
  assert.equal(s[7].fails, 2)
  assert.equal(s[9].action, 'reject')
})

test('breaker: open rejects until cooldown, then a single probe per tick', () => {
  const s = simulate(bcfg())
  for (let t = 9; t < 12; t++) assert.equal(s[t].action, 'reject', `t=${t}`)
  assert.equal(s[12].state, 'half-open')
  assert.equal(s[12].action, 'probe')
  assert.equal(s[12].after, 'open') // still down → re-open
})

test('breaker: closes after a successful probe once the dependency recovers', () => {
  const s = simulate(bcfg())
  const closeAt = s.findIndex((x, i) => i > 21 && x.state === 'half-open' && x.after === 'closed')
  assert.ok(closeAt > 21 && closeAt <= 21 + 4 + 1, `closed at ${closeAt}`)
  assert.ok(s.slice(closeAt + 1).every((x) => x.state === 'closed' && x.outcome === 'ok'))
})

test('breaker: needs `probes` successes in half-open', () => {
  const s = simulate(bcfg({ probes: 2 }))
  const i = s.findIndex((x, k) => k > 21 && x.action === 'probe' && x.outcome === 'ok')
  assert.equal(s[i].after, 'half-open')
  assert.equal(s[i + 1].after, 'closed')
})

test('breaker: sends far less to an unhealthy dependency than no breaker', () => {
  for (const scenario of ['outage', 'flapping', 'slow-calls'] as const) {
    const on = simulate(bcfg({ scenario })).at(-1)!.totals
    const off = simulate(bcfg({ scenario, disabled: true })).at(-1)!.totals
    assert.ok(on.sentWhileUnhealthy * 2 < off.sentWhileUnhealthy, scenario)
    assert.ok(on.waitedMs < off.waitedMs || scenario !== 'slow-calls', scenario)
    assert.equal(off.fastFail, 0)
  }
})

test('breaker: a success between failures resets the count; overrides apply from their tick', () => {
  const s = simulate(bcfg({ scenario: 'outage', threshold: 3 }), [{ t: 7, health: 'up' }, { t: 8, health: 'down' }])
  assert.equal(s[7].outcome, 'ok')
  assert.equal(s[7].fails, 0)
  assert.equal(s[9].fails, 2)
  assert.equal(s[30].health, 'down') // override persists
})

test('trace: self time, critical path and slowest span (checkout)', () => {
  const m = buildTrace(presetSpans('checkout'))
  assert.equal(m.root.id, 'a')
  assert.equal(m.byId.get('c')!.self, 410 - 70 - 300 - 20)
  assert.equal(m.slowest.id, 'i')
  for (const id of ['a', 'c', 'g', 'h', 'i', 'j', 'd', 'e', 'f']) assert.ok(m.critical.has(id), id)
})

test('trace: fan-out critical path follows the slowest parallel child only', () => {
  const m = buildTrace(presetSpans('fan-out'))
  assert.ok(m.critical.has('feed') && m.critical.has('feed-db') && m.critical.has('tmpl'))
  assert.ok(!m.critical.has('user') && !m.critical.has('ads'))
  assert.deepEqual(m.errors, ['ads'])
})

test('trace: async consumer is not on the request critical path; n+1 has 30 sequential queries on it', () => {
  const a = buildTrace(presetSpans('async-queue'))
  assert.ok(!a.critical.has('cons') && a.critical.has('pub'))
  const n = buildTrace(presetSpans('n-plus-one'))
  assert.equal([...n.critical].filter((id) => id.startsWith('q')).length, 30)
  // spans list is parent-before-child
  const seen = new Set<string>()
  for (const s of n.spans) { if (s.parent) assert.ok(seen.has(s.parent)); seen.add(s.id) }
})

const wcfg = (o: Partial<WinCfg> = {}): WinCfg => ({ window: 'tumbling', size: 10, slide: 5, delay: 4, lateness: 0, ...o })

test('windows: assignment for tumbling and sliding windows', () => {
  assert.deepEqual(windowsFor(wcfg(), 13), [10])
  assert.deepEqual(windowsFor(wcfg({ window: 'sliding' }), 13), [5, 10])
  assert.deepEqual(windowsFor(wcfg({ window: 'sliding' }), 3), [0])
})

test('windows: watermark fires windows; late events dropped without lateness', () => {
  const s = simulateWindows(wcfg(), DEFAULT_EVENTS)
  assert.equal(s.length, DEFAULT_EVENTS.length + 1)
  const fin = s.at(-1)!
  assert.equal(fin.arrived.get('e7'), 'on-time') // out of order but before the watermark
  assert.equal(fin.arrived.get('e11'), 'dropped')
  assert.equal(fin.arrived.get('e13'), 'dropped')
  // the watermark never goes back
  for (let i = 1; i < s.length; i++) assert.ok(s[i].watermark >= s[i - 1].watermark)
  // every window fired exactly once, and accepted counts = events minus dropped
  const total = fin.windows.reduce((a, w) => a + w.count, 0)
  assert.equal(total, DEFAULT_EVENTS.length - 2)
  assert.ok(fin.windows.every((w) => w.emits === (w.status === 'open' ? 0 : 1)))
})

test('windows: allowed lateness accepts late events and re-fires the window', () => {
  const s = simulateWindows(wcfg({ lateness: 10 }), DEFAULT_EVENTS)
  const fin = s.at(-1)!
  assert.equal(fin.arrived.get('e11'), 'late-accepted')
  assert.equal(fin.arrived.get('e13'), 'late-accepted')
  const w0 = fin.windows.find((w) => w.start === 0)!
  assert.equal(w0.count, 6)
  assert.equal(w0.emits, 2)
  assert.equal(fin.windows.reduce((a, w) => a + w.count, 0), DEFAULT_EVENTS.length)
})

test('windows: sliding windows count each event in size/slide windows', () => {
  const s = simulateWindows(wcfg({ window: 'sliding', lateness: 100 }), DEFAULT_EVENTS)
  const fin = s.at(-1)!
  const total = fin.windows.reduce((a, w) => a + w.count, 0)
  const expected = DEFAULT_EVENTS.reduce((a, e) => a + windowsFor(wcfg({ window: 'sliding' }), e.eventTime).length, 0)
  assert.equal(total, expected)
})

test('histogram: nearest rank and bucketing', () => {
  const xs = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]
  assert.equal(nearestRank(xs, 0.5), 5)
  assert.equal(nearestRank(xs, 0.9), 9)
  assert.equal(nearestRank(xs, 0.99), 10)
  const b = bucketize([1, 5, 6, 50, 3000], [5, 10, 100])
  assert.deepEqual(b.map((x) => x.cum), [2, 3, 4, 5]) // le is inclusive
})

test('histogram: histogram_quantile interpolates like Prometheus', () => {
  // 100 samples: 50 in (0,10], 50 in (10,20]
  const b = bucketize([...Array(50).fill(5), ...Array(50).fill(15)], [10, 20])
  assert.equal(histogramQuantile(0.5, b), 10)
  assert.equal(histogramQuantile(0.75, b), 15)
  assert.equal(histogramQuantile(0.25, b), 5)
  // rank in +Inf bucket → highest finite bound
  const c = bucketize([1, 1000], [10])
  assert.equal(histogramQuantile(0.99, c), 10)
})

test('histogram: presets are deterministic and show the intended shapes', () => {
  assert.deepEqual(samplesFor('healthy', 50), samplesFor('healthy', 50))
  const lt = stats(samplesFor('long-tail', 2000), DEFAULT_BUCKETS, 300)
  assert.ok(lt.p99 > 5 * lt.p50, 'long tail: p99 ≫ p50')
  assert.ok(lt.mean > lt.p50, 'mean pulled up by the tail')
  const bi = stats(samplesFor('bimodal', 2000), DEFAULT_BUCKETS, 300)
  assert.ok(bi.p50 < 20 && bi.p90 > 80, 'bimodal')
  const sat = stats(samplesFor('saturated', 2000), DEFAULT_BUCKETS, 300)
  assert.ok(sat.p99 > 500)
  // bucket estimate stays inside the right bucket
  for (const st of [lt, bi, sat]) {
    for (const q of ['p50', 'p90', 'p99'] as const) {
      const exact = st[q]
      const est = st.est[q]
      const i = st.buckets.findIndex((b) => exact <= b.le)
      const lo = i === 0 ? 0 : st.buckets[i - 1].le
      const hi = st.buckets[i].le === Infinity ? st.buckets[i - 1].le : st.buckets[i].le
      assert.ok(est >= lo - 1e-9 && est <= hi + 1e-9, `${q} est ${est} not in (${lo}, ${hi}] exact ${exact}`)
    }
  }
})

test('gallery lists every new kind', () => {
  const kinds = new Set(sdVizGallery.map((g) => g.spec.kind))
  for (const k of ['circuit-breaker', 'trace-waterfall', 'stream-windows', 'latency-histogram']) assert.ok(kinds.has(k as never), k)
})

console.log(`\n${passed} tests passed`)
