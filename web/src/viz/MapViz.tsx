/**
 * MapViz — map[string]int as a toy hash table: hash → bucket → slots.
 * Conceptual model (labeled). Go 1.24+ uses a Swiss-table layout; this is the
 * simpler bucket picture that builds the right intuition (hashing, comma-ok,
 * delete, growth/rehash, randomized iteration, nil map behavior).
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import type { MapVizProps } from '../types/viz.ts'
import { Legend, VizFrame, useReducedMotion } from './kit.tsx'
import { Button, Field, GoCode, ModelNote, PanelTitle, Status, cx, inputCls, noLig } from './b/ui.tsx'

const SLOTS = 4 // slots per bucket in this model
const MAX_LOAD = 3 // grow when average entries per bucket would exceed this
const MAX_BUCKETS = 64

type Slot = { k: string; v: number } | null
/** Each bucket is a chain: main bucket + overflow buckets, SLOTS each. */
type Buckets = Slot[][]

/** FNV-1a 32-bit over UTF-8 bytes — the toy hash shown in the UI. */
function toyHash(s: string): number {
  let h = 0x811c9dc5
  for (const b of new TextEncoder().encode(s)) {
    h ^= b
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h >>> 0
}
const hex = (n: number) => '0x' + n.toString(16).padStart(8, '0')
const bitsOf = (n: number, nb: number) => (nb <= 1 ? '' : (n & (nb - 1)).toString(2).padStart(Math.log2(nb), '0'))

function emptyBuckets(nb: number): Buckets {
  return Array.from({ length: nb }, () => Array<Slot>(SLOTS).fill(null))
}
function count(b: Buckets) {
  return b.reduce((n, ch) => n + ch.filter(Boolean).length, 0)
}
function place(b: Buckets, k: string, v: number) {
  const ch = b[toyHash(k) & (b.length - 1)]
  const i = ch.findIndex((s) => s === null)
  if (i >= 0) ch[i] = { k, v }
  else ch.push({ k, v }, ...Array<Slot>(SLOTS - 1).fill(null))
}
function rebuild(old: Buckets, nb: number): Buckets {
  const b = emptyBuckets(nb)
  for (const ch of old) for (const s of ch) if (s) place(b, s.k, s.v)
  return b
}
function fromInitial(init: Record<string, number>): Buckets {
  let b = emptyBuckets(2)
  for (const [k, v] of Object.entries(init)) {
    if (count(b) + 1 > MAX_LOAD * b.length && b.length < MAX_BUCKETS) b = rebuild(b, b.length * 2)
    place(b, k, v)
  }
  return b
}

interface Trace {
  op: 'set' | 'get' | 'delete'
  key: string
  hash: number
  bucket: number
  /** Slots compared, as [chainSlotIndex], in order. */
  probed: number[]
  found: number | null
  stmt: string
  result: string
  kind: 'ok' | 'err' | 'warn' | 'info'
  explain: string
}
interface Growth {
  from: number
  to: number
  old: Buckets
  moved: Record<string, [number, number]>
}

const SAMPLE_KEYS = ['dave', 'erin', 'frank', 'grace', 'heidi', 'ivan', 'judy', 'mallory', 'niaj', 'olivia', 'peggy', 'rupert', 'sybil', 'trent', 'victor', 'walter']

export default function MapViz({ initial = { alice: 31, bob: 27, carol: 45 } }: MapVizProps) {
  const reduced = useReducedMotion()
  const [isNil, setIsNil] = useState(false)
  const [buckets, setBuckets] = useState<Buckets>(() => fromInitial(initial))
  const [key, setKey] = useState('bob')
  const [val, setVal] = useState('42')
  const [trace, setTrace] = useState<Trace | null>(null)
  const [probeShown, setProbeShown] = useState(0)
  const [growth, setGrowth] = useState<Growth | null>(null)
  const [growPhase, setGrowPhase] = useState<'old' | 'new'>('new')
  const [iterOrder, setIterOrder] = useState<{ k: string; v: number }[] | null>(null)
  const [iterRuns, setIterRuns] = useState<string[]>([])
  const [log, setLog] = useState<string[]>([])
  const timer = useRef<number | undefined>(undefined)

  const nb = buckets.length
  const len = isNil ? 0 : count(buckets)

  // Animate the probe path one slot at a time (instant with reduced motion).
  useEffect(() => {
    if (!trace) return
    if (reduced) {
      setProbeShown(trace.probed.length)
      return
    }
    setProbeShown(0)
    let i = 0
    const tick = () => {
      i++
      setProbeShown(i)
      if (i < trace.probed.length) timer.current = window.setTimeout(tick, 380)
    }
    timer.current = window.setTimeout(tick, 450)
    return () => window.clearTimeout(timer.current)
  }, [trace, reduced])

  // Growth: show old layout with destinations first, then the new layout.
  useEffect(() => {
    if (!growth) return
    if (reduced) {
      setGrowPhase('new')
      return
    }
    setGrowPhase('old')
    const t = window.setTimeout(() => setGrowPhase('new'), 1800)
    return () => window.clearTimeout(t)
  }, [growth, reduced])

  const push = (s: string) => setLog((l) => [s, ...l].slice(0, 6))

  function probe(b: Buckets, k: string) {
    const hash = toyHash(k)
    const bucket = hash & (b.length - 1)
    const ch = b[bucket]
    const probed: number[] = []
    let found: number | null = null
    for (let i = 0; i < ch.length; i++) {
      if (!ch[i]) continue
      probed.push(i)
      if (ch[i]!.k === k) {
        found = i
        break
      }
    }
    return { hash, bucket, probed, found }
  }

  const q = (k: string) => JSON.stringify(k)
  const parsedVal = Number.parseInt(val, 10)
  const valOk = Number.isFinite(parsedVal) && /^-?\d+$/.test(val.trim())

  function doSet() {
    const k = key
    const v = parsedVal
    setIterOrder(null)
    const stmt = `m[${q(k)}] = ${v}`
    if (isNil) {
      setGrowth(null)
      setTrace({ op: 'set', key: k, hash: toyHash(k), bucket: -1, probed: [], found: null, stmt, result: 'panic: assignment to entry in nil map', kind: 'err', explain: 'Writing to a nil map panics at run time. Create it first with make(map[string]int) or a map literal.' })
      push(`${stmt}  // panic: assignment to entry in nil map`)
      return
    }
    let b = buckets.map((ch) => [...ch])
    let p = probe(b, k)
    if (p.found !== null) {
      b[p.bucket][p.found] = { k, v }
      setGrowth(null)
      setBuckets(b)
      setTrace({ op: 'set', key: k, ...p, stmt, result: `updated: m[${q(k)}] is now ${v}; len stays ${count(b)}`, kind: 'ok', explain: 'The key already exists, so its value slot is overwritten in place.' })
      push(stmt + '  // update')
      return
    }
    let grew: Growth | null = null
    if (count(b) + 1 > MAX_LOAD * b.length && b.length < MAX_BUCKETS) {
      const old = b
      b = rebuild(old, old.length * 2)
      const moved: Growth['moved'] = {}
      for (const ch of old) for (const s of ch) if (s) moved[s.k] = [toyHash(s.k) & (old.length - 1), toyHash(s.k) & (b.length - 1)]
      grew = { from: old.length, to: b.length, old, moved }
    }
    place(b, k, v)
    p = probe(b, k)
    setGrowth(grew)
    setBuckets(b)
    setTrace({
      op: 'set',
      key: k,
      ...p,
      stmt,
      result: `inserted; len(m) = ${count(b)}`,
      kind: 'ok',
      explain: grew
        ? `Adding a key would push the average past ${MAX_LOAD} entries per bucket, so the table grew from ${grew.from} to ${grew.to} buckets and every key was re-hashed (one more hash bit picks the bucket). Then the new key was placed.`
        : 'New key: it goes into the first free slot of its bucket (an overflow bucket is chained if the bucket is full).',
    })
    push(stmt + (grew ? `  // insert (grew ${grew.from}→${grew.to} buckets)` : '  // insert'))
  }

  function doGet() {
    const k = key
    setIterOrder(null)
    setGrowth(null)
    const stmt = `v, ok := m[${q(k)}]`
    if (isNil) {
      setTrace({ op: 'get', key: k, hash: toyHash(k), bucket: -1, probed: [], found: null, stmt, result: 'v == 0, ok == false', kind: 'info', explain: 'Reading from a nil map is fine: it behaves like an empty map and returns the zero value.' })
      push(`${stmt}  // 0 false (nil map)`)
      return
    }
    const p = probe(buckets, k)
    const hit = p.found !== null ? buckets[p.bucket][p.found]! : null
    setTrace({
      op: 'get',
      key: k,
      ...p,
      stmt,
      result: hit ? `v == ${hit.v}, ok == true` : 'v == 0, ok == false',
      kind: hit ? 'ok' : 'warn',
      explain: hit
        ? 'Found: the comma-ok form returns the value and true.'
        : 'Missing key: Go returns the zero value for int (0) and ok == false. Without ", ok" you could not tell a missing key from a stored 0.',
    })
    push(`${stmt}  // ${hit ? `${hit.v} true` : '0 false'}`)
  }

  function doDelete() {
    const k = key
    setIterOrder(null)
    setGrowth(null)
    const stmt = `delete(m, ${q(k)})`
    if (isNil) {
      setTrace({ op: 'delete', key: k, hash: toyHash(k), bucket: -1, probed: [], found: null, stmt, result: 'no-op', kind: 'info', explain: 'delete on a nil map is a no-op (it does not panic).' })
      push(`${stmt}  // no-op (nil map)`)
      return
    }
    const b = buckets.map((ch) => [...ch])
    const p = probe(b, k)
    if (p.found !== null) b[p.bucket][p.found] = null
    setBuckets(b)
    setTrace({
      op: 'delete',
      key: k,
      ...p,
      stmt,
      result: p.found !== null ? `deleted; len(m) = ${count(b)}` : 'key not present: no-op',
      kind: p.found !== null ? 'ok' : 'info',
      explain: p.found !== null ? 'The slot is emptied; a later insert can reuse it. Maps never shrink their buckets on delete.' : 'Deleting a missing key does nothing and does not panic.',
    })
    push(`${stmt}${p.found !== null ? '' : '  // no-op'}`)
  }

  function doIterate() {
    setTrace(null)
    setGrowth(null)
    if (isNil) {
      setIterOrder([])
      setIterRuns((r) => ['(no iterations — nil map)', ...r].slice(0, 4))
      return
    }
    // Like the classic runtime: random start bucket and random start offset.
    const start = Math.floor(Math.random() * nb)
    const off = Math.floor(Math.random() * SLOTS)
    const order: { k: string; v: number }[] = []
    for (let i = 0; i < nb; i++) {
      const ch = buckets[(start + i) % nb]
      for (let j = 0; j < ch.length; j++) {
        const s = ch[(off + j) % ch.length]
        if (s) order.push(s)
      }
    }
    setIterOrder(order)
    setIterRuns((r) => [order.map((o) => o.k).join(', ') || '(empty)', ...r].slice(0, 4))
    push('for k, v := range m { … }')
  }

  function fill() {
    const free = SAMPLE_KEYS.filter((k) => !buckets.some((ch) => ch.some((s) => s?.k === k)))
    if (!free.length || isNil) return
    setKey(free[0])
    setVal(String(20 + ((toyHash(free[0]) >>> 3) % 50)))
  }

  function reset() {
    setBuckets(fromInitial(initial))
    setTrace(null)
    setGrowth(null)
    setIterOrder(null)
    setIterRuns([])
    setLog([])
  }

  const iterIndex = useMemo(() => {
    const m: Record<string, number> = {}
    iterOrder?.forEach((o, i) => (m[o.k] = i + 1))
    return m
  }, [iterOrder])

  const showOld = growth && growPhase === 'old'
  const shown: Buckets = showOld ? growth.old : buckets
  const traceHash = trace ? trace.hash : null

  const code = isNil
    ? `var m map[string]int // nil map\n\nv, ok := m["x"] // ok: 0 false\nfor k := range m {} // ok: no iterations\ndelete(m, "x")   // ok: no-op\nm["x"] = 1       // panic: assignment to entry in nil map`
    : `m := make(map[string]int)\nm["alice"] = 31    // insert/update\nv, ok := m["zoe"]  // 0, false on miss\ndelete(m, "alice") // no-op if missing\nn := len(m)        // number of keys\nfor k, v := range m {} // random order`

  return (
    <VizFrame
      title="Inside a map[string]int"
      fidelity="model"
      fidelityNote="Simplified bucket model with a toy hash. Go 1.24+ maps are Swiss tables; the observable behavior shown (comma-ok, delete, nil map rules, randomized iteration) is exact."
      toolbar={
        <Button variant="ghost" onClick={reset} title="Reset the map to its initial contents">
          ⟲ <span className="sr-only sm:not-sr-only">Reset</span>
        </Button>
      }
    >
      <div className="space-y-4" style={noLig}>
        {/* Controls */}
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex flex-col gap-1">
            <span className="text-xs font-medium text-ink-3">Map state</span>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Map state">
              <Button pressed={!isNil} onClick={() => { if (isNil) { setBuckets(emptyBuckets(2)); push('m = make(map[string]int) // empty, non-nil') } setIsNil(false); setTrace(null) }}>make(map[string]int)</Button>
              <Button pressed={isNil} onClick={() => { setIsNil(true); setTrace(null); setGrowth(null); setIterOrder(null) }}>var m map[string]int (nil)</Button>
            </div>
          </div>
        </div>

        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            if (key && valOk) doSet()
          }}
        >
          <Field label="key (string)">
            {(id) => <input id={id} className={cx(inputCls, 'w-32')} value={key} maxLength={12} onChange={(e) => setKey(e.target.value)} />}
          </Field>
          <Field label="value (int)">
            {(id) => <input id={id} className={cx(inputCls, 'w-20')} value={val} inputMode="numeric" onChange={(e) => setVal(e.target.value)} aria-invalid={!valOk} />}
          </Field>
          <div className="flex flex-wrap gap-1.5">
            <Button type="submit" variant="primary" disabled={!key || !valOk}>m[k] = v</Button>
            <Button onClick={doGet} disabled={!key}>v, ok := m[k]</Button>
            <Button onClick={doDelete} disabled={!key}>delete(m, k)</Button>
            <Button onClick={doIterate}>for range m</Button>
            <Button variant="ghost" onClick={fill} disabled={isNil} title="Put an unused sample key in the inputs">next sample key</Button>
          </div>
        </form>

        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,21rem)]">
          {/* Table */}
          <div className="min-w-0 space-y-3">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-xs text-ink-2">
              <span>len(m) = <b className="text-ink">{len}</b></span>
              <span>buckets = <b className="text-ink">{isNil ? 0 : nb}</b></span>
              <span>avg load = <b className="text-ink">{isNil ? '—' : (len / nb).toFixed(2)}</b> / max {MAX_LOAD}</span>
            </div>

            {trace && trace.op && (
              <div className="rounded-lg border border-line bg-surface-2/50 p-3 font-mono text-xs leading-relaxed text-ink-2" aria-live="polite">
                <div className="text-ink">{trace.stmt}</div>
                {trace.bucket >= 0 && (
                  <ol className="mt-1 space-y-0.5">
                    <li>
                      1. toyHash({q(trace.key)}) = {hex(trace.hash)}
                      <span className="text-ink-3"> (bits …{(trace.hash & 0xff).toString(2).padStart(8, '0')})</span>
                    </li>
                    <li>
                      2. low {Math.log2(nb)} bit{nb > 2 ? 's' : ''} → <b className="text-ink">{bitsOf(trace.hash, nb)}</b> → bucket {trace.bucket}
                    </li>
                    <li>
                      3. compare keys in bucket {trace.bucket}:{' '}
                      {trace.probed.length === 0 ? 'bucket empty' : trace.probed.slice(0, probeShown).map((i) => {
                        const s = buckets[trace.bucket][i]
                        const hit = i === trace.found
                        return (
                          <span key={i} className={cx('mr-1.5', hit ? 'text-ok' : 'text-ink-3')}>
                            {s ? q(s.k) : '·'} {hit ? '= ✓' : '≠'}
                          </span>
                        )
                      })}
                      {probeShown >= trace.probed.length && trace.found === null && trace.op !== 'set' && <span className="text-warn">→ not found</span>}
                    </li>
                  </ol>
                )}
              </div>
            )}

            {growth && (
              <Status kind="warn">
                <b>Growth:</b> {growth.from} → {growth.to} buckets.{' '}
                {growPhase === 'old'
                  ? 'Old layout — each key is labeled with the bucket it will move to after re-hashing…'
                  : `Re-hashed: ${Object.values(growth.moved).filter(([a, b]) => a !== b).length} of ${Object.keys(growth.moved).length} keys moved to bucket i + ${growth.from}; the rest stayed at i.`}
              </Status>
            )}

            {isNil ? (
              <div className="flex min-h-32 items-center justify-center rounded-lg border border-dashed border-line p-6 text-center text-sm text-ink-3">
                m == nil — no hash table allocated yet. Reads return zero values; writes panic.
              </div>
            ) : (
              <ul className={cx('grid gap-2', shown.length <= 2 ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1 sm:grid-cols-2 xl:grid-cols-4')} aria-label="Buckets">
                {shown.map((ch, bi) => {
                  const active = !showOld && trace && trace.bucket === bi
                  const chains = Math.ceil(ch.length / SLOTS)
                  return (
                    <li
                      key={bi}
                      className={cx(
                        'rounded-lg border bg-surface p-2 transition-colors duration-300',
                        active ? 'border-accent shadow-[0_0_0_1px_var(--accent)]' : 'border-line',
                      )}
                      aria-label={`bucket ${bi}${active ? ' (selected by hash)' : ''}`}
                    >
                      <div className="mb-1.5 flex items-center justify-between font-mono text-[11px] text-ink-3">
                        <span>bucket {bi}</span>
                        <span>{bitsOf(bi, shown.length)}</span>
                      </div>
                      {Array.from({ length: chains }, (_, c) => (
                        <div key={c}>
                          {c > 0 && <div className="my-1 text-center font-mono text-[10px] text-ink-3">↓ overflow bucket</div>}
                          <ol className="space-y-1">
                            {ch.slice(c * SLOTS, c * SLOTS + SLOTS).map((s, si0) => {
                              const si = c * SLOTS + si0
                              const pIdx = active ? trace!.probed.indexOf(si) : -1
                              const probedNow = pIdx >= 0 && pIdx < probeShown
                              const hit = probedNow && trace!.found === si
                              const dest = showOld && s ? growth!.moved[s.k]?.[1] : undefined
                              return (
                                <li
                                  key={s ? 'k:' + s.k : 'e:' + si}
                                  className={cx(
                                    'flex min-h-7 items-center justify-between gap-2 rounded-md border px-2 font-mono text-xs transition-[background-color,border-color,color] duration-300',
                                    s && 'motion-pop',
                                    hit && 'motion-pulse',
                                    s ? 'border-e-var/40 bg-e-var/5 text-ink' : 'border-dashed border-line text-ink-3',
                                    probedNow && !hit && 'border-ink-3 bg-surface-2',
                                    hit && (trace!.op === 'delete' ? 'border-err bg-err/10' : 'border-ok bg-ok/10'),
                                  )}
                                >
                                  {s ? (
                                    <>
                                      <span className="truncate">
                                        {iterIndex[s.k] && <span className="mr-1 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-accent px-1 text-[10px] font-bold text-white dark:text-bg" aria-label={`iteration #${iterIndex[s.k]}`}>{iterIndex[s.k]}</span>}
                                        {q(s.k)}
                                      </span>
                                      <span className="flex items-center gap-1.5">
                                        <span className="text-ink-2">{s.v}</span>
                                        {probedNow && <span aria-label={hit ? 'match' : 'no match'}>{hit ? '✓' : '≠'}</span>}
                                        {dest !== undefined && (
                                          <span className={cx('rounded px-1 text-[10px]', dest !== bi ? 'bg-warn/15 text-warn' : 'text-ink-3')}>→ b{dest}</span>
                                        )}
                                      </span>
                                    </>
                                  ) : (
                                    <span className="text-[10px]">empty</span>
                                  )}
                                </li>
                              )
                            })}
                          </ol>
                        </div>
                      ))}
                    </li>
                  )
                })}
              </ul>
            )}

            {trace && <Status kind={trace.kind}><b className="font-mono">{trace.result}</b><div className="mt-0.5 text-ink-2">{trace.explain}</div></Status>}

            {iterOrder && (
              <div className="rounded-lg border border-line p-3 text-sm" aria-live="polite">
                <PanelTitle>Iteration order (this run)</PanelTitle>
                <ol className="flex flex-wrap gap-1.5 font-mono text-xs">
                  {iterOrder.length === 0 && <li className="text-ink-3">no iterations</li>}
                  {iterOrder.map((o, i) => (
                    <li key={o.k} className="rounded-md border border-line bg-surface-2 px-2 py-0.5">
                      {i + 1}. {q(o.k)}: {o.v}
                    </li>
                  ))}
                </ol>
                {iterRuns.length > 1 && (
                  <div className="mt-2 text-xs text-ink-3">
                    Previous runs:
                    <ul className="font-mono">
                      {iterRuns.slice(1).map((r, i) => <li key={i}>{r}</li>)}
                    </ul>
                  </div>
                )}
                <p className="mt-2 text-xs text-ink-2">
                  Go deliberately randomizes map iteration order so programs cannot depend on it. Need a stable order? Collect the keys, sort them (<code className="font-mono">slices.Sorted(maps.Keys(m))</code>), then loop.
                </p>
              </div>
            )}
          </div>

          {/* Side: code + log */}
          <div className="min-w-0 space-y-3">
            <GoCode code={code} label={isNil ? 'nil map rules' : 'map operations'} hl={isNil ? (trace?.op === 'set' ? [6] : trace?.op === 'get' ? [3] : trace?.op === 'delete' ? [5] : []) : trace?.op === 'set' ? [2] : trace?.op === 'get' ? [3] : trace?.op === 'delete' ? [4] : iterOrder ? [6] : []} />
            {log.length > 0 && (
              <div>
                <PanelTitle>History</PanelTitle>
                <ol className="space-y-0.5 font-mono text-[11px] text-ink-2">
                  {log.map((l, i) => <li key={i} className={cx(i === 0 && 'text-ink')}>{l}</li>)}
                </ol>
              </div>
            )}
            {traceHash !== null && <p className="text-[11px] text-ink-3">Hash values come from a toy FNV-1a hash so they are stable here. Real Go seeds its hash randomly per map, so bucket placement differs every run.</p>}
          </div>
        </div>

        <Legend items={[{ entity: 'var', label: 'key/value slot', shape: '▭' }, { entity: 'heap', label: 'bucket (dashed = empty slot)', shape: '▤' }]} />

        <ModelNote>
          <p>
            A Go map stores key/value pairs in a hash table. The key is hashed; some bits of the hash pick where to look; then keys there are compared with <code>==</code>. Here each bucket has {SLOTS} slots, the table doubles when the average load would exceed {MAX_LOAD} per bucket, and the low bits of a toy FNV-1a hash pick the bucket.
          </p>
          <p>
            <b>Simplified:</b> since Go 1.24 the runtime uses a Swiss-table design (groups of 8 slots with a control word of 7-bit hash fragments, probing across groups, and growth split per table so it stays incremental). Before 1.24, maps used 8-slot buckets with overflow chains and incremental evacuation. Layout, hash function and growth thresholds are implementation details.
          </p>
          <p>
            <b>Exact language rules shown:</b> <code>v, ok := m[k]</code> gives the zero value and <code>false</code> on a miss; <code>delete</code> of a missing key is a no-op; reading, ranging over, or deleting from a nil map is fine, but assigning panics with <code>assignment to entry in nil map</code>; iteration order is unspecified and deliberately randomized.
          </p>
        </ModelNote>
      </div>
    </VizFrame>
  )
}
