import { useMemo, useState } from 'react'
import { StepControls, useStepper } from '../../../viz/kit.tsx'
import { StepTransition, useStepDirection } from '../../../viz/motion.tsx'
import { runLFU, runLRU } from '../concepts.ts'
import { GO_SNIPPETS } from '../snippets.ts'
import { useWidth } from '../helpers.ts'
import { Assumptions, GoPanel, Segmented, Slider, Toggle } from '../ui.tsx'

// =========================================================================== read/write strategies
type Actor = 'App' | 'Reader' | 'Writer' | 'Cache' | 'DB'
interface Msg { from: Actor; to: Actor; label: string }
type Flag = 'ok' | 'stale' | 'behind' | 'lost'
interface Step { title: string; msgs: Msg[]; cache: string | null; db: string; note: string; flag: Flag }
type Pattern = 'cache-aside' | 'read-through' | 'write-through' | 'write-behind'

const SCRIPTS: Record<Pattern, { actors: Actor[]; summary: string; steps: Step[] }> = {
  'cache-aside': {
    actors: ['Reader', 'Writer', 'Cache', 'DB'],
    summary: 'The application owns the logic: read the cache; on a miss read the DB and fill the cache. On a write, update the DB and delete the cached key.',
    steps: [
      { title: 'read x (miss)', msgs: [{ from: 'Reader', to: 'Cache', label: 'GET x → miss' }, { from: 'Reader', to: 'DB', label: 'SELECT x → v1' }, { from: 'Reader', to: 'Cache', label: 'SET x=v1 TTL 60s' }], cache: 'v1', db: 'v1', note: 'First read pays the DB round trip and fills the cache.', flag: 'ok' },
      { title: 'read x (hit)', msgs: [{ from: 'Reader', to: 'Cache', label: 'GET x → v1 (hit)' }], cache: 'v1', db: 'v1', note: 'Hits never touch the database.', flag: 'ok' },
      { title: 'write x=v2', msgs: [{ from: 'Writer', to: 'DB', label: 'UPDATE x=v2' }, { from: 'Writer', to: 'Cache', label: 'DEL x (invalidate)' }], cache: null, db: 'v2', note: 'Delete rather than update the cached value: the next read refills it from the source of truth.', flag: 'ok' },
      { title: 'race: slow reader misses', msgs: [{ from: 'Reader', to: 'Cache', label: 'GET x → miss' }, { from: 'Reader', to: 'DB', label: 'SELECT x → v2' }], cache: null, db: 'v2', note: 'A reader loads v2 but is paused (GC, slow network) before writing it to the cache…', flag: 'ok' },
      { title: 'race: writer updates', msgs: [{ from: 'Writer', to: 'DB', label: 'UPDATE x=v3' }, { from: 'Writer', to: 'Cache', label: 'DEL x (nothing there)' }], cache: null, db: 'v3', note: '…meanwhile a writer commits v3 and invalidates — but there is nothing to delete yet.', flag: 'ok' },
      { title: 'race: stale fill', msgs: [{ from: 'Reader', to: 'Cache', label: 'SET x=v2 TTL 60s' }], cache: 'v2', db: 'v3', note: 'The slow reader now caches the OLD value. Cache and DB disagree.', flag: 'stale' },
      { title: 'stale reads', msgs: [{ from: 'Reader', to: 'Cache', label: 'GET x → v2 (stale hit)' }], cache: 'v2', db: 'v3', note: 'Every reader sees v2 until something removes it. This is why cached entries need a TTL as a safety net.', flag: 'stale' },
      { title: '60 s later: TTL expires', msgs: [{ from: 'Reader', to: 'Cache', label: 'GET x → miss (expired)' }, { from: 'Reader', to: 'DB', label: 'SELECT x → v3' }, { from: 'Reader', to: 'Cache', label: 'SET x=v3' }], cache: 'v3', db: 'v3', note: 'Consistent again. Shorter TTLs bound staleness at the cost of more misses; versioned values or a delayed second delete narrow the race.', flag: 'ok' },
    ],
  },
  'read-through': {
    actors: ['App', 'Cache', 'DB'],
    summary: 'The cache sits in the read path and knows how to load missing keys (a loader function or a caching proxy). The app only asks the cache.',
    steps: [
      { title: 'read x (miss)', msgs: [{ from: 'App', to: 'Cache', label: 'GET x' }, { from: 'Cache', to: 'DB', label: 'load x → v1' }, { from: 'Cache', to: 'App', label: 'v1 (now cached)' }], cache: 'v1', db: 'v1', note: 'The miss is handled inside the cache layer, so the loading code lives in one place.', flag: 'ok' },
      { title: 'read x (hit)', msgs: [{ from: 'App', to: 'Cache', label: 'GET x → v1' }], cache: 'v1', db: 'v1', note: 'Same hit path as cache-aside.', flag: 'ok' },
      { title: 'write x=v2', msgs: [{ from: 'App', to: 'DB', label: 'UPDATE x=v2' }, { from: 'App', to: 'Cache', label: 'invalidate x' }], cache: null, db: 'v2', note: 'Read-through says nothing about writes; usually combined with invalidation or write-through.', flag: 'ok' },
      { title: 'read x (miss, reload)', msgs: [{ from: 'App', to: 'Cache', label: 'GET x' }, { from: 'Cache', to: 'DB', label: 'load x → v2' }, { from: 'Cache', to: 'App', label: 'v2' }], cache: 'v2', db: 'v2', note: 'Concurrent misses for one key can be coalesced inside the cache (see “Thundering herd”).', flag: 'ok' },
    ],
  },
  'write-through': {
    actors: ['App', 'Cache', 'DB'],
    summary: 'Writes go to the cache, which synchronously writes the DB before acknowledging. Reads after a write are always hits and fresh.',
    steps: [
      { title: 'write x=v1', msgs: [{ from: 'App', to: 'Cache', label: 'SET x=v1' }, { from: 'Cache', to: 'DB', label: 'UPDATE x=v1 (sync)' }, { from: 'Cache', to: 'App', label: 'OK' }], cache: 'v1', db: 'v1', note: 'The write is acknowledged only after both stores have it: slower writes, no stale window.', flag: 'ok' },
      { title: 'read x (hit)', msgs: [{ from: 'App', to: 'Cache', label: 'GET x → v1' }], cache: 'v1', db: 'v1', note: 'Freshly written data is already cached.', flag: 'ok' },
      { title: 'write x=v2', msgs: [{ from: 'App', to: 'Cache', label: 'SET x=v2' }, { from: 'Cache', to: 'DB', label: 'UPDATE x=v2 (sync)' }, { from: 'Cache', to: 'App', label: 'OK' }], cache: 'v2', db: 'v2', note: 'Downside: every write pays two hops, and the cache fills with data that may never be read (pair it with a TTL).', flag: 'ok' },
      { title: 'read x (hit)', msgs: [{ from: 'App', to: 'Cache', label: 'GET x → v2' }], cache: 'v2', db: 'v2', note: 'Consistent, as long as nothing writes to the DB around the cache.', flag: 'ok' },
    ],
  },
  'write-behind': {
    actors: ['App', 'Cache', 'DB'],
    summary: 'Writes go to the cache and are acknowledged immediately; the cache flushes to the DB later, in batches. Fast writes, but the DB lags and unflushed writes can be lost.',
    steps: [
      { title: 'write x=v1', msgs: [{ from: 'App', to: 'Cache', label: 'SET x=v1' }, { from: 'Cache', to: 'App', label: 'OK (immediately)' }], cache: 'v1', db: 'v0', note: 'Acknowledged before the DB has it. The DB is behind.', flag: 'behind' },
      { title: 'write x=v2', msgs: [{ from: 'App', to: 'Cache', label: 'SET x=v2' }, { from: 'Cache', to: 'App', label: 'OK' }], cache: 'v2', db: 'v0', note: 'Two writes, still zero DB writes. Anyone reading the DB directly (reports, other services) sees v0.', flag: 'behind' },
      { title: 'read x (hit)', msgs: [{ from: 'App', to: 'Cache', label: 'GET x → v2' }], cache: 'v2', db: 'v0', note: 'Reads through the cache see the latest value.', flag: 'behind' },
      { title: 'flush', msgs: [{ from: 'Cache', to: 'DB', label: 'UPDATE x=v2 (batched)' }], cache: 'v2', db: 'v2', note: 'Two writes coalesced into one DB write: this is the throughput win.', flag: 'ok' },
      { title: 'write x=v3', msgs: [{ from: 'App', to: 'Cache', label: 'SET x=v3' }, { from: 'Cache', to: 'App', label: 'OK' }], cache: 'v3', db: 'v2', note: 'The client believes v3 is saved…', flag: 'behind' },
      { title: 'cache node crashes', msgs: [], cache: null, db: 'v2', note: '…the cache dies before flushing. v3 was acknowledged and is gone. Use write-behind only with a durable queue/log or for data you can afford to lose (counters, analytics).', flag: 'lost' },
    ],
  },
}

const FLAG: Record<Flag, { text: string; cls: string; icon: string }> = {
  ok: { text: 'cache and DB agree', cls: 'text-ok border-ok/40', icon: '✓' },
  stale: { text: 'STALE: cache serves an old value', cls: 'text-err border-err/50', icon: '✕' },
  behind: { text: 'DB is behind the cache', cls: 'text-warn border-warn/50', icon: '◐' },
  lost: { text: 'acknowledged write LOST', cls: 'text-err border-err/50', icon: '✕' },
}

function Sequence({ actors, msgs }: { actors: Actor[]; msgs: Msg[] }) {
  const [box, w] = useWidth<HTMLDivElement>()
  const colX = (a: Actor) => 50 + (actors.indexOf(a) * (w - 100)) / Math.max(1, actors.length - 1)
  const h = 40 + Math.max(1, msgs.length) * 30
  return (
    <div ref={box} className="min-w-0">
      <svg width={w} height={h} role="img" aria-label={msgs.length ? msgs.map((m) => `${m.from} to ${m.to}: ${m.label}`).join('; ') : 'no messages'}>
        <defs>
          <marker id="cp-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M0,0L10,5L0,10z" fill="var(--e-req)" />
          </marker>
        </defs>
        {actors.map((a) => (
          <g key={a}>
            <text x={colX(a)} y={14} textAnchor="middle" fontSize={11} fontWeight={600} fill={a === 'DB' ? 'var(--e-db)' : 'var(--ink)'}>{a === 'DB' ? '⛁ DB' : a === 'Cache' ? '◇ Cache' : a}</text>
            <line x1={colX(a)} x2={colX(a)} y1={20} y2={h - 4} stroke="var(--line)" strokeDasharray="3 3" />
          </g>
        ))}
        {msgs.map((m, i) => {
          const y = 38 + i * 30
          const x1 = colX(m.from)
          const x2 = colX(m.to)
          return (
            <g key={i + m.label} className="motion-pop" style={{ animationDelay: i * 140 + 'ms' }}>
              <line x1={x1} x2={x2 + (x2 > x1 ? -3 : 3)} y1={y} y2={y} stroke="var(--e-req)" strokeWidth={1.5} markerEnd="url(#cp-arrow)" />
              <text x={(x1 + x2) / 2} y={y - 5} textAnchor="middle" fontSize={10.5} fill="var(--ink-2)" className="font-mono">{i + 1}. {m.label}</text>
            </g>
          )
        })}
        {!msgs.length && <text x={w / 2} y={40} textAnchor="middle" fontSize={11} fill="var(--err)">✕ cache process lost (no messages)</text>}
      </svg>
    </div>
  )
}

function Strategies() {
  const [p, setP] = useState<Pattern>('cache-aside')
  const sc = SCRIPTS[p]
  const st = useStepper(sc.steps.length, 1800)
  const step = sc.steps[Math.min(st.index, sc.steps.length - 1)]
  const f = FLAG[step.flag]
  const dir = useStepDirection(st.index)
  return (
    <div className="space-y-3">
      <Segmented label="Pattern" value={p} onChange={(v) => { setP(v); st.reset() }} options={(Object.keys(SCRIPTS) as Pattern[]).map((k) => ({ value: k, label: k }))} />
      <p className="text-sm text-ink-2">{sc.summary}</p>
      <StepControls s={st} label="Cache pattern steps" />
      <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_14rem]">
        <div className="min-w-0 rounded-lg border border-line p-2">
          <h4 className="text-xs font-semibold text-ink">Step {st.index + 1}: {step.title}</h4>
          <Sequence actors={sc.actors} msgs={step.msgs} />
          <StepTransition stepKey={p + st.index} direction={dir}><p className="text-sm text-ink-2" aria-live="polite">{step.note}</p></StepTransition>
        </div>
        <div className="space-y-2">
          <div className="grid grid-cols-2 gap-2 font-mono text-xs">
            <div className="rounded-lg border border-line p-2"><div className="text-[10px] text-ink-3">◇ cache[x]</div><div key={step.cache ?? '—'} className="motion-pop text-base text-ink">{step.cache ?? '—'}</div></div>
            <div className="rounded-lg border border-e-db/40 p-2"><div className="text-[10px] text-ink-3">⛁ DB x</div><div key={step.db} className="motion-pop text-base text-ink">{step.db}</div></div>
          </div>
          <div className={'rounded-lg border p-2 text-xs font-semibold ' + f.cls}><span aria-hidden>{f.icon} </span>{f.text}</div>
        </div>
      </div>
    </div>
  )
}

// =========================================================================== eviction
function Eviction() {
  const [cap, setCap] = useState(3)
  const [seqText, setSeqText] = useState('A B C A D A E B A C F A')
  const seq = seqText.toUpperCase().split(/[\s,]+/).filter(Boolean).slice(0, 40)
  const lru = runLRU(cap, seq)
  const lfu = runLFU(cap, seq)
  const st = useStepper(Math.max(1, seq.length), 1000)
  const i = Math.min(st.index, seq.length - 1)
  const col = (name: string, steps: typeof lru, meta: string) => {
    const s = steps[i]
    const hits = steps.slice(0, i + 1).filter((x) => x.hit).length
    return (
      <div className="min-w-0 rounded-lg border border-line p-2">
        <div className="flex items-baseline justify-between">
          <h4 className="text-xs font-semibold text-ink">{name}</h4>
          <span className="font-mono text-[11px] text-ink-2">hits {hits}/{i + 1} ({((hits / (i + 1)) * 100).toFixed(0)} %)</span>
        </div>
        {s && (
          <>
            <p className={'my-1 text-xs font-semibold ' + (s.hit ? 'text-ok' : 'text-err')}>{s.hit ? '✓ hit' : '✕ miss'} on {s.key}{s.evicted ? ` · evicted ${s.evicted}` : ''}</p>
            <ol className="space-y-1">
              {s.contents.map((c, k) => (
                <li key={c.key} className={'motion-pop flex justify-between rounded border px-2 py-0.5 font-mono text-xs ' + (c.key === s.key ? 'border-accent bg-accent-soft/60' : 'border-line')}>
                  <span>{k === 0 ? '▸ ' : '  '}{c.key}</span>
                  <span className="text-ink-3">{meta} {c.meta}</span>
                </li>
              ))}
            </ol>
          </>
        )}
      </div>
    )
  }
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-[12rem_minmax(0,1fr)]">
        <Slider label="Cache capacity" value={cap} min={2} max={6} onChange={setCap} />
        <label className="flex flex-col gap-0.5 text-xs text-ink-3">
          <span className="font-medium text-ink-2">Access sequence (keys separated by spaces)</span>
          <input value={seqText} onChange={(e) => { setSeqText(e.target.value); st.reset() }} className="rounded border border-line bg-surface px-2 py-1 font-mono text-xs text-ink" />
        </label>
      </div>
      <div className="flex flex-wrap gap-1 font-mono text-xs" aria-label="Access sequence">
        {seq.map((k, j) => (
          <span key={j} className={'rounded px-1.5 py-0.5 ' + (j === i ? 'bg-accent text-white dark:text-bg' : j < i ? 'text-ink-2' : 'text-ink-3')}>{k}</span>
        ))}
      </div>
      <StepControls s={st} label="Eviction steps" />
      <div className="grid gap-3 sm:grid-cols-2">
        {col('LRU — evict least recently used', lru, 'last used @')}
        {col('LFU — evict least frequently used', lfu, 'uses')}
      </div>
      <p className="text-xs text-ink-3">LRU adapts quickly to a changing working set but one scan of cold keys flushes it. LFU protects long-term popular keys but keeps yesterday’s favourites (real LFUs decay counts). Try “A A A B C D E F A”.</p>
    </div>
  )
}

// =========================================================================== thundering herd
function Herd() {
  const [n, setN] = useState(60)
  const [coalesce, setCoalesce] = useState(false)
  const Q = 100 // ms per query
  const C = 8 // DB concurrency
  const spread = 20
  const res = useMemo(() => {
    const arr = Array.from({ length: n }, (_, i) => (i * spread) / n)
    const rows: { arr: number; start: number; done: number; shared: boolean }[] = []
    if (coalesce) {
      const end = arr[0] + Q
      arr.forEach((a, i) => rows.push({ arr: a, start: a, done: end, shared: i > 0 }))
      return { rows, queries: 1, peak: 1 }
    }
    const free = Array(C).fill(0)
    let peak = 0
    for (const a of arr) {
      free.sort((x, y) => x - y)
      const start = Math.max(a, free[0])
      free[0] = start + Q
      rows.push({ arr: a, start, done: start + Q, shared: false })
    }
    for (const r of rows) peak = Math.max(peak, rows.filter((o) => o.start <= r.start && o.done > r.start).length)
    return { rows, queries: n, peak }
  }, [n, coalesce])
  const lat = res.rows.map((r) => r.done - r.arr).sort((a, b) => a - b)
  const tMax = Math.max(...res.rows.map((r) => r.done))
  const [box, w] = useWidth<HTMLDivElement>()
  const shown = res.rows.slice(0, 24)
  const sx = (t: number) => 40 + (t / tMax) * (w - 50)
  return (
    <div className="space-y-3" ref={box}>
      <p className="text-sm text-ink-2">A hot key expires. {n} requests for it arrive within {spread} ms; each miss would query the DB (100 ms, at most {C} queries at once). Without coalescing they all stampede the DB. With request coalescing (Go’s singleflight) the first caller queries and the rest wait for its result.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Slider label="Concurrent requests for the key" value={n} min={2} max={200} onChange={setN} />
        <Toggle label={<><b>Coalesce</b> concurrent misses (singleflight)</>} checked={coalesce} onChange={setCoalesce} />
      </div>
      <div className="grid grid-cols-3 gap-2 font-mono text-xs">
        <div className="rounded-lg border border-line p-2"><div className="text-[10px] text-ink-3">DB queries</div><div className={'text-base ' + (res.queries > 1 ? 'text-err' : 'text-ok')}>{res.queries}</div></div>
        <div className="rounded-lg border border-line p-2"><div className="text-[10px] text-ink-3">peak DB concurrency</div><div className="text-base text-ink">{res.peak}/{C}</div></div>
        <div className="rounded-lg border border-line p-2"><div className="text-[10px] text-ink-3">p50 / max latency</div><div className="text-base text-ink">{lat[Math.floor(lat.length / 2)].toFixed(0)} / {lat[lat.length - 1].toFixed(0)} ms</div></div>
      </div>
      <svg width={w} height={shown.length * 11 + 26} role="img" aria-label={`Timeline of the first ${shown.length} requests`}>
        {shown.map((r, i) => {
          const y = 6 + i * 11
          return (
            <g key={i}>
              <text x={34} y={y + 7} textAnchor="end" fontSize={8.5} fill="var(--ink-3)" className="font-mono">#{i + 1}</text>
              {r.start > r.arr && <rect x={sx(r.arr)} y={y} width={Math.max(1, sx(r.start) - sx(r.arr))} height={8} fill="none" stroke="var(--warn)" strokeDasharray="2 1.5" />}
              {r.shared ? (
                <line x1={sx(r.arr)} x2={sx(r.done)} y1={y + 4} y2={y + 4} stroke="var(--accent)" strokeWidth={2} strokeDasharray="1 2.5" />
              ) : (
                <rect x={sx(r.start)} y={y} width={Math.max(1, sx(r.done) - sx(r.start))} height={8} fill="var(--e-db)" opacity={0.85} />
              )}
            </g>
          )
        })}
        <text x={40} y={shown.length * 11 + 22} fontSize={9.5} fill="var(--ink-3)">0 ms</text>
        <text x={w - 10} y={shown.length * 11 + 22} textAnchor="end" fontSize={9.5} fill="var(--ink-3)">{tMax.toFixed(0)} ms</text>
      </svg>
      <p className="text-[11px] text-ink-3">
        Legend: <span className="text-e-db">■ querying the DB</span> · <span className="text-warn">⬚ waiting for a DB slot</span> · <span className="text-accent">··· waiting on the shared call</span>. First {shown.length} requests shown.
      </p>
      <p className="text-xs text-ink-3">Other defences: refresh hot keys before they expire, add random jitter to TTLs so keys don’t expire together, serve stale while revalidating.</p>
    </div>
  )
}

export default function CachePatterns() {
  const [tab, setTab] = useState<'rw' | 'evict' | 'herd'>('rw')
  return (
    <div className="space-y-4">
      <Segmented label="Topic" value={tab} onChange={setTab} options={[{ value: 'rw', label: 'Read/write patterns & staleness' }, { value: 'evict', label: 'Eviction: LRU vs LFU' }, { value: 'herd', label: 'Thundering herd' }]} />
      {tab === 'rw' && <Strategies />}
      {tab === 'evict' && <Eviction />}
      {tab === 'herd' && <Herd />}
      <Assumptions open={false} title="Assumptions" items={['One key, one cache node and one DB; message order is exactly as drawn (real networks reorder and fail).', 'Eviction runs on exact LRU/LFU; Redis and Memcached use sampled approximations.', 'Thundering herd: requests evenly spread over 20 ms, every DB query takes 100 ms, DB runs 8 at a time; no cache-side locking besides coalescing.']} />
      <GoPanel title="In Go: request coalescing (singleflight-style)" code={GO_SNIPPETS.singleflight} note="Production code can use golang.org/x/sync/singleflight, which also handles panics and offers DoChan/Forget." />
      <GoPanel title="In Go: LRU cache with container/list" code={GO_SNIPPETS.lru} />
    </div>
  )
}
