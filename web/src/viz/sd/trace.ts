/**
 * Trace waterfall model: span tree, self time, critical path and preset
 * traces. Preset timings are illustrative, not recorded. Pure TS.
 */
import type { TracePreset, TraceSpan } from '../../types/viz.ts'

export interface SpanInfo extends TraceSpan {
  end: number
  depth: number
  children: string[]
  /** Time inside the span not covered by any child (ms). */
  self: number
}

export interface TraceModel {
  spans: SpanInfo[] // depth-first order (parents before children, children by start)
  byId: Map<string, SpanInfo>
  root: SpanInfo
  start: number
  end: number
  critical: Set<string>
  /** Span with the largest self time. */
  slowest: SpanInfo
  errors: string[]
}

/** Length of the union of [s, e) intervals clipped to [lo, hi). */
function covered(iv: [number, number][], lo: number, hi: number): number {
  const xs = iv.map(([s, e]) => [Math.max(s, lo), Math.min(e, hi)] as [number, number]).filter(([s, e]) => e > s).sort((a, b) => a[0] - b[0])
  let tot = 0
  let cs = -Infinity
  let ce = -Infinity
  for (const [s, e] of xs) {
    if (s > ce) {
      if (ce > cs) tot += ce - cs
      cs = s
      ce = e
    } else ce = Math.max(ce, e)
  }
  if (ce > cs) tot += ce - cs
  return tot
}

export function buildTrace(input: TraceSpan[]): TraceModel {
  if (!input.length) throw new Error('trace has no spans')
  const byId = new Map<string, SpanInfo>()
  for (const s of input) byId.set(s.id, { ...s, end: s.start + s.duration, depth: 0, children: [], self: s.duration })
  const roots: SpanInfo[] = []
  for (const s of byId.values()) {
    const p = s.parent ? byId.get(s.parent) : undefined
    if (p) p.children.push(s.id)
    else roots.push(s)
  }
  roots.sort((a, b) => a.start - b.start)
  const root = roots[0]
  const order: SpanInfo[] = []
  const visit = (s: SpanInfo, d: number) => {
    s.depth = d
    order.push(s)
    s.children.sort((a, b) => byId.get(a)!.start - byId.get(b)!.start)
    for (const c of s.children) visit(byId.get(c)!, d + 1)
  }
  for (const r of roots) visit(r, 0)
  for (const s of order) {
    s.self = s.duration - covered(s.children.map((c) => [byId.get(c)!.start, byId.get(c)!.end]), s.start, s.end)
  }
  const critical = new Set<string>()
  // Critical path: walk back from the end of a span; the child that finished
  // last (and not after the cursor) is what the span was waiting for; repeat
  // from that child's start. Children that end after their parent (async
  // consumers) are not on the request's critical path.
  const crit = (s: SpanInfo) => {
    critical.add(s.id)
    let cursor = s.end
    const kids = s.children.map((c) => byId.get(c)!).filter((c) => c.end <= s.end)
    for (;;) {
      let best: SpanInfo | undefined
      for (const c of kids) if (c.end <= cursor && c.end > s.start && !critical.has(c.id) && (!best || c.end > best.end)) best = c
      if (!best) break
      crit(best)
      cursor = best.start
    }
  }
  crit(root)
  let slowest = order[0]
  for (const s of order) if (s.self > slowest.self) slowest = s
  return {
    spans: order,
    byId,
    root,
    start: Math.min(...order.map((s) => s.start)),
    end: Math.max(...order.map((s) => s.end)),
    critical,
    slowest,
    errors: order.filter((s) => s.status === 'error').map((s) => s.id),
  }
}

const sp = (id: string, parent: string | undefined, service: string, name: string, start: number, duration: number, extra: Partial<TraceSpan> = {}): TraceSpan => ({
  id, ...(parent ? { parent } : {}), service, name, start, duration, ...extra,
})

export const PRESET_TEXT: Record<TracePreset, string> = {
  checkout: 'A checkout request through a gateway, orders, inventory and payments. One external call dominates.',
  'n-plus-one': 'A handler that loads a list and then queries each item separately: many small sequential spans.',
  'fan-out': 'A handler calls three backends in parallel (80, 250 and 120 ms) and waits for all of them.',
  'async-queue': 'A request publishes an event and returns; a consumer processes it later in the same trace.',
}

export function presetSpans(p: TracePreset): TraceSpan[] {
  switch (p) {
    case 'checkout':
      return [
        sp('a', undefined, 'gateway', 'POST /checkout', 0, 430, { kind: 'server', attrs: { 'http.route': '/checkout', 'http.response.status_code': 200 } }),
        sp('b', 'a', 'gateway', 'auth: verify JWT', 3, 9, { kind: 'internal' }),
        sp('c', 'a', 'orders', 'POST /orders', 15, 410, { kind: 'server', attrs: { 'http.route': '/orders' } }),
        sp('d', 'c', 'orders', 'inventory.Reserve', 20, 70, { kind: 'client', attrs: { 'rpc.system': 'grpc' } }),
        sp('e', 'd', 'inventory', 'inventory.Reserve', 24, 62, { kind: 'server' }),
        sp('f', 'e', 'inventory', 'UPDATE stock', 30, 48, { kind: 'client', attrs: { 'db.system': 'postgresql' } }),
        sp('g', 'c', 'orders', 'payments.Charge', 95, 300, { kind: 'client', attrs: { 'rpc.system': 'grpc' } }),
        sp('h', 'g', 'payments', 'payments.Charge', 99, 292, { kind: 'server' }),
        sp('i', 'h', 'payments', 'POST psp.example/charges', 110, 270, { kind: 'client', attrs: { 'server.address': 'psp.example', 'http.response.status_code': 200 } }),
        sp('j', 'c', 'orders', 'INSERT orders', 398, 20, { kind: 'client', attrs: { 'db.system': 'postgresql' } }),
      ]
    case 'n-plus-one': {
      const out = [
        sp('root', undefined, 'catalog', 'GET /cart', 0, 172, { kind: 'server', attrs: { 'http.route': '/cart' } }),
        sp('list', 'root', 'catalog', 'SELECT cart_items', 4, 8, { kind: 'client', attrs: { 'db.system': 'postgresql', rows: 30 } }),
      ]
      for (let i = 0; i < 30; i++) out.push(sp('q' + i, 'root', 'catalog', 'SELECT items WHERE id=$1', 14 + i * 5, 4, { kind: 'client', attrs: { 'db.system': 'postgresql' } }))
      out.push(sp('render', 'root', 'catalog', 'render JSON', 166, 5, { kind: 'internal' }))
      return out
    }
    case 'fan-out':
      return [
        sp('root', undefined, 'web', 'GET /home', 0, 268, { kind: 'server' }),
        sp('user', 'root', 'web', 'GET user-svc /me', 10, 80, { kind: 'client' }),
        sp('feed', 'root', 'web', 'GET feed-svc /feed', 10, 250, { kind: 'client' }),
        sp('feed-db', 'feed', 'feed-svc', 'SELECT posts (seq scan)', 22, 220, { kind: 'client', attrs: { 'db.system': 'postgresql' } }),
        sp('ads', 'root', 'web', 'GET ads-svc /slots', 10, 120, { kind: 'client', status: 'error', attrs: { 'http.response.status_code': 503, note: 'fallback used' } }),
        sp('tmpl', 'root', 'web', 'render page', 261, 6, { kind: 'internal' }),
      ]
    case 'async-queue':
      return [
        sp('root', undefined, 'orders', 'POST /orders', 0, 48, { kind: 'server' }),
        sp('tx', 'root', 'orders', 'BEGIN … COMMIT', 4, 26, { kind: 'client', attrs: { 'db.system': 'postgresql' } }),
        sp('pub', 'root', 'orders', 'publish orders.created', 32, 12, { kind: 'producer', attrs: { 'messaging.system': 'kafka' } }),
        sp('cons', 'pub', 'emails', 'process orders.created', 140, 95, { kind: 'consumer', attrs: { 'messaging.system': 'kafka', 'queue wait': '84 ms' } }),
        sp('send', 'cons', 'emails', 'POST mail-api/send', 150, 80, { kind: 'client' }),
      ]
  }
}
