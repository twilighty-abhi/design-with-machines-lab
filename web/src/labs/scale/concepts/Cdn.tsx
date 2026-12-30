import { useMemo, useState } from 'react'
import { expo, rng } from '../engine.ts'
import { GO_SNIPPETS } from '../snippets.ts'
import { fmtNum } from '../helpers.ts'
import { Assumptions, GoPanel, LineChart, Slider, Toggle } from '../ui.tsx'

// Illustrative round-trip times to an origin in Europe (ms). Not measurements.
const REGIONS = [
  { id: 'eu', name: 'Europe', share: 0.3, originRtt: 20 },
  { id: 'na', name: 'North America', share: 0.3, originRtt: 90 },
  { id: 'as', name: 'Asia', share: 0.22, originRtt: 230 },
  { id: 'sa', name: 'South America', share: 0.08, originRtt: 190 },
  { id: 'af', name: 'Africa', share: 0.05, originRtt: 170 },
  { id: 'oc', name: 'Oceania', share: 0.05, originRtt: 280 },
]
const EDGE_RTT = 15 // client ↔ nearby PoP
const ORIGIN_MS = 30 // origin processing
const DUR = 60
const RPS = 60
const OBJECTS = 40

/** Same rules as CacheKey in the Go snippet: lower-case host, keep listed params, sorted. */
function cacheKey(raw: string, ignoreTracking: boolean): string {
  try {
    const u = new URL(raw)
    const parts: string[] = []
    const keys = ignoreTracking ? ['id'] : [...new Set(u.searchParams.keys())]
    for (const k of keys) {
      const v = u.searchParams.getAll(k)
      if (v.length) parts.push(k + '=' + v.join(','))
    }
    parts.sort()
    return u.host.toLowerCase() + u.pathname + '?' + parts.join('&')
  } catch {
    return '(not a valid URL)'
  }
}

interface RegionStat { req: number; hits: number; latSum: number; noCdnLat: number }
function simulate(cdn: boolean, ttl: number, ignoreTracking: boolean, purge: boolean) {
  const r = rng(21)
  // Zipf(1) popularity over objects
  const w = Array.from({ length: OBJECTS }, (_, i) => 1 / (i + 1))
  const tot = w.reduce((a, b) => a + b, 0)
  const cum: number[] = []
  w.reduce((a, b, i) => ((cum[i] = (a + b) / tot), a + b), 0)
  const pick = () => { const u = r(); return cum.findIndex((c) => c >= u) }
  const caches = new Map<string, Map<string, number>>(REGIONS.map((g) => [g.id, new Map()]))
  const stats = new Map<string, RegionStat>(REGIONS.map((g) => [g.id, { req: 0, hits: 0, latSum: 0, noCdnLat: 0 }]))
  const originPerSec = Array(DUR).fill(0)
  let purged = false
  for (let t = 0; ; ) {
    t += expo(r, 1 / RPS)
    if (t >= DUR) break
    if (purge && !purged && t >= DUR / 2) { for (const c of caches.values()) c.clear(); purged = true }
    let u = r()
    const g = REGIONS.find((x) => (u -= x.share) <= 0) ?? REGIONS[0]
    const id = pick() + 1
    const url = `https://Shop.example/product?id=${id}` + (r() < 0.5 ? `&utm_source=${Math.floor(r() * 1000)}` : '')
    const st = stats.get(g.id)!
    st.req++
    st.noCdnLat += EDGE_RTT + g.originRtt + ORIGIN_MS
    if (!cdn) { st.latSum += EDGE_RTT + g.originRtt + ORIGIN_MS; originPerSec[Math.floor(t)]++; continue }
    const key = cacheKey(url, ignoreTracking)
    const c = caches.get(g.id)!
    const exp = c.get(key)
    if (exp !== undefined && t < exp) { st.hits++; st.latSum += EDGE_RTT; continue }
    st.latSum += EDGE_RTT + g.originRtt + ORIGIN_MS
    originPerSec[Math.floor(t)]++
    if (ttl > 0) c.set(key, t + ttl)
  }
  return { stats, originPerSec }
}

export default function Cdn() {
  const [cdn, setCdn] = useState(true)
  const [ttl, setTtl] = useState(30)
  const [ignore, setIgnore] = useState(false)
  const [purge, setPurge] = useState(false)
  const [url, setUrl] = useState('https://Shop.example/product?utm_source=mail&id=7')
  const res = useMemo(() => simulate(cdn, ttl, ignore, purge), [cdn, ttl, ignore, purge])
  const base = useMemo(() => simulate(false, ttl, ignore, false), [ttl, ignore])
  let req = 0
  let hits = 0
  for (const s of res.stats.values()) { req += s.req; hits += s.hits }
  const maxLat = Math.max(...REGIONS.map((g) => EDGE_RTT + g.originRtt + ORIGIN_MS))
  const x = Array.from({ length: DUR }, (_, i) => i + 1)

  return (
    <div className="space-y-4">
      <p className="text-sm text-ink-2">
        Users in six regions fetch product pages from one origin in Europe. With a CDN each region talks to a nearby edge (PoP). A hit is answered at the edge; a miss or an expired copy goes to the origin and is cached for the TTL. The cache key decides which requests share a copy.
      </p>
      <div className="grid gap-3 rounded-lg border border-line bg-surface-2/30 p-3 sm:grid-cols-2 lg:grid-cols-4">
        <Toggle label={<><b>CDN</b> in front of the origin</>} checked={cdn} onChange={setCdn} />
        <Slider label="TTL (Cache-Control: max-age)" value={ttl} min={0} max={60} onChange={setTtl} fmt={(v) => (v ? v + ' s' : '0 (no caching)')} disabled={!cdn} />
        <Toggle label="Cache key ignores tracking params (keep only id)" checked={ignore} onChange={setIgnore} disabled={!cdn} />
        <Toggle label="Purge every edge at t = 30 s (e.g. after a price change)" checked={purge} onChange={setPurge} disabled={!cdn} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="min-w-0 space-y-1.5">
          <h4 className="text-xs font-semibold text-ink">Mean latency by region (illustrative)</h4>
          {REGIONS.map((g) => {
            const s = res.stats.get(g.id)!
            const lat = s.req ? s.latSum / s.req : 0
            const no = s.req ? s.noCdnLat / s.req : 0
            return (
              <div key={g.id} className="text-xs">
                <div className="flex justify-between gap-2">
                  <span className="text-ink-2">{g.name}</span>
                  <span className="font-mono text-ink-3">{cdn ? `hits ${s.req ? Math.round((s.hits / s.req) * 100) : 0} % · ` : ''}{fmtNum(lat)} ms{cdn ? ` (no CDN ${fmtNum(no)} ms)` : ''}</span>
                </div>
                <div className="relative mt-0.5 h-3 rounded-sm bg-surface-2" aria-hidden>
                  <span className="motion-bar absolute inset-y-0 left-0 rounded-sm bg-accent/80" style={{ width: (lat / maxLat) * 100 + '%' }} />
                  {cdn && <span className="absolute inset-y-[-2px] w-0.5 bg-ink transition-[left] duration-300" style={{ left: (no / maxLat) * 100 + '%' }} title="without CDN" />}
                </div>
              </div>
            )
          })}
          <p className="text-[11px] text-ink-3">Bar = mean latency; black tick = the same region without a CDN. Overall edge hit ratio: <b className="font-mono text-ink">{cdn ? ((hits / Math.max(1, req)) * 100).toFixed(0) + ' %' : '–'}</b>.</p>
        </div>
        <LineChart
          title="Requests reaching the origin"
          unit="requests / s"
          x={x}
          xMax={DUR}
          series={[{ label: 'no CDN', values: base.originPerSec, style: 3 }, ...(cdn ? [{ label: 'with CDN', values: res.originPerSec, style: 0 }] : [])]}
        />
      </div>
      <div className="rounded-lg border border-line p-3 text-xs">
        <label className="flex flex-col gap-1 text-ink-3">
          <span className="font-medium text-ink-2">Cache key for a URL</span>
          <input value={url} onChange={(e) => setUrl(e.target.value)} className="rounded border border-line bg-surface px-2 py-1 font-mono text-ink" />
        </label>
        <p className="mt-1 font-mono text-ink">→ {cacheKey(url, ignore)}</p>
        <p className="mt-1 text-ink-3">Half of all requests carry a random <span className="font-mono">utm_source</span>. If it is part of the key, each one is a different object and the hit ratio collapses (cache fragmentation). The same goes for <span className="font-mono">Vary</span> headers that differ per user.</p>
      </div>
      <Assumptions open={false} title="Assumptions" items={[
        'Latencies are illustrative round trips (client↔edge 15 ms, edge↔origin 20–280 ms by region, origin work 30 ms), one round trip per request (warm keep-alive connections). Not measurements of any CDN.',
        '60 requests/s for 60 s; 40 products with Zipf popularity; each region has its own edge cache with unlimited space. No origin shield, no stale-while-revalidate, no request collapsing at the edge.',
        'Purge removes every cached copy at once (real purges take seconds to propagate).',
      ]} />
      <GoPanel title="In Go: cache key normalization and an edge cache with TTL and purge" code={GO_SNIPPETS.cdnEdge} />
    </div>
  )
}
