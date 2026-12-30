/**
 * The scalability simulator UI: knobs, live topology, time-series charts,
 * analytic cross-check, A/B comparison, load sweep and the assumptions.
 * Used by ScaleViz (lesson embed) and Page (/labs/scalability).
 */
import { memo, useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react'
import { flushSync } from 'react-dom'
import type { ScaleInitial, ScaleScenario } from '../../types/viz.ts'
import { useReducedMotion, VizFrame } from '../../viz/kit.tsx'
import { AnimatedNumber, useInView, usePageVisible } from '../../viz/motion.tsx'
import { FlowStrip } from './FlowStrip.tsx'
import { analyze, effectiveServers, maxInflight, MAX_REQUESTS, Simulation, withInitial, type Bucket, type SimConfig, type Summary } from './engine.ts'
import { SCENARIOS, type ControlGroup } from './scenarios.ts'
import { GO_SNIPPETS } from './snippets.ts'
import { fmtNum } from './helpers.ts'
import { Assumptions, Btn, GoPanel, Guide, LineChart, Segmented, Slider, Stat, Toggle, UtilBar } from './ui.tsx'

const MODEL_NOTE = 'Synthetic numbers from a queueing model — not a benchmark of real hardware'

const ASSUMPTIONS: ReactNode[] = [
  <><b>Synthetic, not measured.</b> Every number comes from a queueing model with the parameters you set. Real systems add GC pauses, lock contention, TCP effects, noisy neighbours, retries and cold caches.</>,
  <><b>Arrivals.</b> Open load: Poisson arrivals at the chosen rate (with “ramp”, the rate grows linearly from 10 % to 100 %). Closed load: each user sends a request, waits for the answer (or a timeout or rejection), thinks for an exponentially distributed time, repeats.</>,
  <><b>Service times.</b> Exponential (memoryless, high variance) or deterministic, chosen by you; the same choice applies to CPU and DB query time. Each core runs one request at a time, FIFO; no time slicing or context-switch cost.</>,
  <><b>Server concurrency is limited by memory.</b> A server admits at most (memory − base) ÷ memory-per-request requests at once; the rest wait in its queue. Real servers may instead swap or be OOM-killed.</>,
  <><b>Queue bound</b> counts requests waiting at a server (for memory or a core). When it is full, new arrivals are rejected at once (HTTP 503). Rejections are errors.</>,
  <><b>Timeouts.</b> The client gives up after the timeout (including network time). A request still waiting in a queue is then dropped (as if its context was cancelled); one already on a CPU or in the DB runs to completion and the work is wasted. Timeouts are errors. No client retries.</>,
  <><b>Network.</b> A fixed round-trip latency is added to every response; the load balancer adds no delay and spreads load by round robin, random choice or least connections (in-flight + queued). Without an LB only one server is reachable.</>,
  <><b>Database.</b> Each DB node runs up to “connections” queries at once, each taking the query time regardless of concurrency (optimistic: real DBs slow down past their core count). Waiting for a connection is FIFO. Writes go to the primary; reads round-robin over primary and replicas; replication lag and its stale reads are not modeled.</>,
  <><b>Cache.</b> Read requests check the cache first (fixed latency, infinite capacity); a hit skips the DB with the given probability, independently per request. Writes do not touch the cache. Hot keys and stampedes are not modeled here (see the cache-patterns concept).</>,
  <><b>Slow dependency and bulkhead.</b> When on, a share of requests (chosen at random) calls a second downstream service after its CPU work. The call takes the dependency time (same distribution as other service times), uses no CPU and has unlimited capacity, but the request keeps its in-flight slot (memory) while it waits. The server does not cancel the call when the client times out (no deadline propagation), so a late answer is wasted work. With the bulkhead, at most N calls per server wait on the dependency at once; any extra call fails immediately and the request is answered from a fallback (counted as a success and shown as “fallbacks”).</>,
  <><b>Async queue.</b> When on, writes are acknowledged after enqueueing; background workers perform the DB write later, holding a primary connection. A full bounded queue rejects the request.</>,
  <><b>Measurement.</b> The first 10 % of simulated time is warm-up and excluded from the summary. Charts use 60 time buckets. A run stops early after {MAX_REQUESTS.toLocaleString()} requests. Same seed + same settings → identical results.</>,
  <><b>Analytic cross-check</b> treats each tier as an independent M/M/c queue (an open Jackson network): ρ = λ/(c·μ), Erlang C for the wait, Little’s law L = λW. It assumes Poisson arrivals, exponential service, infinite queues, no timeouts or memory limits, and steady state; the caveats list says when the simulation departs from that.</>,
]

// --------------------------------------------------------------------------- run hook
interface RunState { buckets: Bucket[]; summary: Summary | null; snap: ReturnType<Simulation['snapshot']> | null; progress: number; running: boolean; t: number }

/**
 * Runs the simulation in animation frames (~2.5 s of playback). The playback pauses while the
 * simulator is off-screen or the tab is hidden and resumes where it stopped (the simulation is
 * deterministic, so pausing changes nothing but timing). Reduced motion: computed in chunks,
 * only the final result is shown.
 */
function useRun(cfg: SimConfig, reduced: boolean, active: boolean) {
  const [st, setSt] = useState<RunState>({ buckets: [], summary: null, snap: null, progress: 0, running: false, t: 0 })
  const raf = useRef(0)
  const [nonce, setNonce] = useState(0)
  const activeRef = useRef(active)
  activeRef.current = active
  const resume = useRef<(() => void) | null>(null)
  useEffect(() => {
    const sim = new Simulation(cfg)
    // Buckets are appended only when complete (one every ~2.5 frames): hand React the same array
    // until one is added, so the charts (memoised on it) re-render only when they really change.
    // The live snapshot (per-server CPU, queues, connections) is taken at the same moments: an
    // instant reading every frame just flickers (1–2 busy cores read 0 / 50 / 100 % frame to frame).
    let published: Bucket[] = []
    let snap: ReturnType<Simulation['snapshot']> | null = null
    const bucketsNow = () => {
      if (published.length !== sim.buckets.length || !snap) { published = sim.buckets.slice(); snap = sim.snapshot() }
      return published
    }
    let cancelled = false
    let parked = false
    const timer = window.setTimeout(() => {
      // normal: ~2.5 s of animation; reduced motion: compute in chunks, show only the result
      const frames = reduced ? 1 : 150
      const dt = cfg.durationS / frames
      const tick = () => {
        if (cancelled) return
        if (!activeRef.current) { parked = true; return } // resumed by the effect below
        const start = performance.now()
        if (reduced) {
          while (!sim.done && performance.now() - start < 30) sim.advance(cfg.durationS, 20000)
        } else {
          sim.advance(sim.now + dt, 60000)
        }
        const done = sim.done
        if (!reduced || done) {
          const buckets = done ? sim.buckets.slice() : bucketsNow()
          const next = { buckets, summary: done ? sim.summary() : null, snap: done ? sim.snapshot() : snap, progress: sim.progress, running: !done, t: sim.now }
          // Commit inside this animation frame, before it paints (a plain setState from rAF renders
          // in a later task, so every frame painted the previous step and laid out twice).
          flushSync(() => setSt(next))
        }
        if (!done) raf.current = requestAnimationFrame(tick)
      }
      resume.current = () => {
        if (!parked || cancelled) return
        parked = false
        raf.current = requestAnimationFrame(tick)
      }
      setSt((s) => ({ ...s, running: true, progress: 0 }))
      raf.current = requestAnimationFrame(tick)
    }, 250)
    return () => {
      cancelled = true
      resume.current = null
      window.clearTimeout(timer)
      cancelAnimationFrame(raf.current)
    }
  }, [cfg, reduced, nonce])
  useEffect(() => { if (active) resume.current?.() }, [active])
  const replay = useCallback(() => setNonce((n) => n + 1), [])
  return { ...st, replay }
}

// --------------------------------------------------------------------------- series from buckets
function seriesOf(buckets: Bucket[], cfg: SimConfig) {
  const x = buckets.map((b) => b.t1)
  const dt = buckets.length ? buckets[0].t1 - buckets[0].t0 : 1
  const dbNodes = cfg.db ? 1 + cfg.replicas : 0
  return {
    x,
    offered: buckets.map((b) => b.arrivals / dt),
    ok: buckets.map((b) => b.ok / dt),
    errs: buckets.map((b) => (b.rejects + b.timeouts) / dt),
    mean: buckets.map((b) => b.lat?.mean ?? null),
    p50: buckets.map((b) => b.lat?.p50 ?? null),
    p95: buckets.map((b) => b.lat?.p95 ?? null),
    p99: buckets.map((b) => b.lat?.p99 ?? null),
    rejPct: buckets.map((b) => (b.arrivals ? (b.rejects / b.arrivals) * 100 : 0)),
    toPct: buckets.map((b) => (b.arrivals ? (b.timeouts / b.arrivals) * 100 : 0)),
    cpu: buckets.map((b) => b.cpuUtil * 100),
    dbUtil: buckets.map((b) => (dbNodes ? (b.dbInUse / (dbNodes * cfg.dbConns)) * 100 : null)),
    mem: buckets.map((b) => b.memMB),
    dbIn: buckets.map((b) => b.dbInUse),
    dbWait: buckets.map((b) => b.dbWait),
    queue: buckets.map((b) => b.queue),
    backlog: buckets.map((b) => b.asyncBacklog),
    fbPct: buckets.map((b) => (b.arrivals ? (b.fallbacks / b.arrivals) * 100 : 0)),
    depIn: buckets.map((b) => b.depInFlight),
  }
}

// --------------------------------------------------------------------------- labels for config diff
const CFG_LABEL: Partial<Record<keyof SimConfig, string>> = {
  arrival: 'load model', rps: 'requests/s', ramp: 'ramp', users: 'users', thinkMs: 'think time ms', netMs: 'network RTT ms', timeoutMs: 'timeout ms',
  lb: 'load balancer', lbPolicy: 'LB policy', servers: 'app servers', cores: 'cores/server', cpuMs: 'CPU ms/request', service: 'service times',
  memMB: 'memory MB', baseMemMB: 'base memory MB', memPerReqMB: 'MB/request', queueBounded: 'bounded queue', queueCap: 'queue cap',
  db: 'database', dbConns: 'DB connections', dbMs: 'query ms', writeFrac: 'write fraction', replicas: 'read replicas',
  cache: 'cache', hitRate: 'hit rate', cacheMs: 'cache ms', async: 'async queue', asyncBounded: 'async bounded', asyncCap: 'async cap', workers: 'workers',
  seed: 'seed', durationS: 'duration s',
  dep: 'slow dependency', depFrac: 'dependency share', depMs: 'dependency ms', bulkhead: 'bulkhead', bulkheadCap: 'bulkhead slots',
}
const show = (v: unknown) => (typeof v === 'boolean' ? (v ? 'on' : 'off') : String(v))

interface Snap { cfg: SimConfig; summary: Summary; buckets: Bucket[] }

// --------------------------------------------------------------------------- main
export function Simulator({ scenario, full = false, initial }: { scenario: ScaleScenario; full?: boolean; initial?: ScaleInitial }) {
  const def = SCENARIOS[scenario] ?? SCENARIOS.custom
  const start = useMemo(() => withInitial(def.cfg, initial), [def.cfg, initial])
  const [cfg, setCfg] = useState<SimConfig>(start)
  const [showAll, setShowAll] = useState(full || scenario === 'custom')
  const reduced = useReducedMotion()
  const host = useRef<HTMLDivElement>(null)
  const inView = useInView(host)
  const pageVisible = usePageVisible()
  const run = useRun(cfg, reduced, inView && pageVisible)
  const [snapA, setSnapA] = useState<Snap | null>(null)
  const set: SetCfg = useCallback((k, v) => setCfg((c) => ({ ...c, [k]: v })), [])
  const s = useMemo(() => seriesOf(run.buckets, cfg), [run.buckets, cfg])
  const lambda = cfg.arrival === 'open' ? cfg.rps : run.summary?.offered ?? 0
  const an = useMemo(() => analyze(cfg, lambda), [cfg, lambda])
  const sum = run.summary
  // Static panels (the Go snippet is syntax-highlighted): built once per setting, not per frame.
  // The charts depend only on the completed buckets and the settings (see useRun).
  const charts = useMemo(() => (
    <div className="grid gap-x-5 gap-y-4 sm:grid-cols-2">
      <LineChart title="Throughput" unit="requests / s" x={s.x} xMax={cfg.durationS} series={[{ label: 'offered', values: s.offered }, { label: 'succeeded', values: s.ok }, { label: 'errors', values: s.errs, style: 3 }]} />
      <LineChart title="Response time (successful requests)" unit="ms" x={s.x} xMax={cfg.durationS} series={[{ label: 'mean', values: s.mean }, { label: 'p50', values: s.p50 }, { label: 'p95', values: s.p95 }, { label: 'p99', values: s.p99, style: 3 }]} refs={cfg.timeoutMs ? [{ y: cfg.timeoutMs, label: 'timeout' }] : []} fmt={(v) => fmtNum(v)} />
      <LineChart title="Error rate" unit="% of arrivals" x={s.x} xMax={cfg.durationS} series={[{ label: 'rejected', values: s.rejPct }, { label: 'timed out', values: s.toPct, style: 3 }]} yMax={undefined} />
      <LineChart title="Utilization" unit="% busy" x={s.x} xMax={cfg.durationS} series={[{ label: 'CPU', values: s.cpu }, ...(cfg.db ? [{ label: 'DB conns', values: s.dbUtil, style: 2 }] : [])]} yMax={100} />
      <LineChart title="Memory per server (average)" unit="MB" x={s.x} xMax={cfg.durationS} series={[{ label: 'used', values: s.mem }]} refs={[{ y: cfg.memMB, label: 'limit' }]} fmt={(v) => fmtNum(v)} />
      {cfg.db && (
        <LineChart title="Database connections" unit="connections (avg)" x={s.x} xMax={cfg.durationS} series={[{ label: 'in use', values: s.dbIn, style: 2 }, { label: 'waiting', values: s.dbWait, style: 3 }]} refs={[{ y: cfg.dbConns * (1 + cfg.replicas), label: 'max' }]} />
      )}
      {cfg.dep && (
        <LineChart title="Dependency" unit="calls in flight (avg) · fallbacks %" x={s.x} xMax={cfg.durationS} series={[{ label: 'calls in flight', values: s.depIn, style: 2 }, ...(cfg.bulkhead ? [{ label: 'fallbacks % of arrivals', values: s.fbPct, style: 3 }] : [])]} refs={cfg.bulkhead ? [{ y: cfg.bulkheadCap * effectiveServers(cfg), label: 'bulkhead slots' }] : []} />
      )}
      <LineChart title="Queue length" unit="requests (avg)" x={s.x} xMax={cfg.durationS} series={[{ label: 'server queues', values: s.queue }, ...(cfg.async && cfg.db ? [{ label: 'async backlog', values: s.backlog, style: 1 }] : [])]} refs={cfg.queueBounded ? [{ y: cfg.queueCap * effectiveServers(cfg), label: 'total cap' }] : []} />
    </div>
  ), [s, cfg])
  const guide = useMemo(() => <Guide guide={def.guide} />, [def.guide])
  const staticTail = useMemo(() => (
    <>
      <Assumptions items={ASSUMPTIONS} open={full} />
      {cfg.dep ? (
        <GoPanel title="In Go: a per-dependency bulkhead with a fallback" code={GO_SNIPPETS.bulkhead} note="The bulkhead of this simulator in Go: a buffered channel of N slots per dependency; a non-blocking acquire rejects at once, and the caller serves a fallback." />
      ) : (
        <GoPanel title="In Go: a load-shedding middleware (bounded queue → fast 503)" code={GO_SNIPPETS.loadShedding} note="The bounded-queue behavior of this simulator, as real net/http middleware: a semaphore for running requests, a second one for running + queued, reject when both are full." />
      )}
    </>
  ), [cfg.dep, full])

  return (
    <VizFrame
      title={full ? 'Scalability simulator' : `Scalability simulator · ${def.title}`}
      fidelity="model"
      fidelityNote={MODEL_NOTE}
      toolbar={<span className="hidden text-[11px] text-ink-3 sm:inline">simulation · synthetic numbers</span>}
    >
      <div ref={host} className="space-y-4">
        {!full && <p className="text-sm text-ink-2">{def.blurb}</p>}
        {guide}

        <div className="grid gap-4 md:grid-cols-[minmax(0,17rem)_minmax(0,1fr)]">
          {/* ---------------------------------------------------------------- controls */}
          <div className="min-w-0 space-y-2" aria-label="Simulation settings">
            <div className="flex flex-wrap items-center gap-2">
              <Btn primary onClick={run.replay} label="Run the simulation again">{run.running ? 'Running…' : '↻ Run again'}</Btn>
              <Btn onClick={() => setCfg(start)}>Reset</Btn>
              <Toggle label="all knobs" checked={showAll} onChange={setShowAll} />
            </div>
            <ProgressLine p={run.progress} running={run.running} t={run.t} dur={cfg.durationS} />

            <Knobs cfg={cfg} set={set} setCfg={setCfg} showAll={showAll} focus={def.focus} />
          </div>

          {/* ---------------------------------------------------------------- results */}
          <div className="min-w-0 space-y-4">
            <section aria-label="Request flow" className="rounded-lg border border-line p-3">
              <div className="mb-1 flex items-baseline justify-between gap-2">
                <h4 className="text-xs font-semibold text-ink">Request flow</h4>
                <span className="text-[10px] text-ink-3">simulation · synthetic</span>
              </div>
              <FlowStrip cfg={cfg} snap={run.snap} buckets={run.buckets} running={run.running} offered={lambda} />
            </section>
            <Topology cfg={cfg} snap={run.snap} t={run.t} />
            <Kpis sum={sum} an={an} cfg={cfg} />
            {charts}
            <CrossCheck cfg={cfg} sum={sum} an={an} lambda={lambda} />
          </div>
        </div>

        <Compare cfg={cfg} sum={sum} buckets={run.buckets} snapA={snapA} setSnapA={setSnapA} />
        {(def.sweep || full) && <Sweep cfg={cfg} />}
        {staticTail}
      </div>
    </VizFrame>
  )
}

type SetCfg = <K extends keyof SimConfig>(k: K, v: SimConfig[K]) => void

/**
 * The settings column. Memoised: while a run plays, the simulator re-renders every frame, and
 * these ~30 controls depend only on the settings, so they are skipped.
 */
const Knobs = memo(function Knobs({ cfg, set, setCfg, showAll, focus }: { cfg: SimConfig; set: SetCfg; setCfg: Dispatch<SetStateAction<SimConfig>>; showAll: boolean; focus: readonly ControlGroup[] }) {
  const open = (g: ControlGroup) => showAll || focus.includes(g)
  return (
    <>
      <Group title="Load" open={open('load')}>
        <Segmented label="Load model" value={cfg.arrival} onChange={(v) => set('arrival', v)} options={[{ value: 'open', label: 'requests/s' }, { value: 'closed', label: 'users × think' }]} />
        {cfg.arrival === 'open' ? (
          <>
            <Slider label="Requests / s" value={cfg.rps} min={5} max={1500} step={5} onChange={(v) => set('rps', v)} />
            <Toggle label="Ramp load from 10 % to 100 % over the run" checked={cfg.ramp} onChange={(v) => set('ramp', v)} />
          </>
        ) : (
          <>
            <Slider label="Users" value={cfg.users} min={10} max={3000} step={10} onChange={(v) => set('users', v)} />
            <Slider label="Think time" value={cfg.thinkMs} min={0} max={5000} step={50} onChange={(v) => set('thinkMs', v)} fmt={(v) => v + ' ms'} />
            <p className="text-[11px] text-ink-3">Max offered ≈ users ÷ (think + response) = {fmtNum(cfg.users / ((cfg.thinkMs + cfg.netMs) / 1000 || 1))} req/s at best.</p>
          </>
        )}
        <Segmented label="Service time distribution" value={cfg.service} onChange={(v) => set('service', v)} options={[{ value: 'exp', label: 'exponential' }, { value: 'det', label: 'fixed' }]} />
        {showAll && (
          <div className="flex flex-wrap items-end gap-2">
            <label className="text-xs text-ink-3">
              seed{' '}
              <input type="number" value={cfg.seed} onChange={(e) => set('seed', Number(e.target.value) || 0)} className="w-20 rounded border border-line bg-surface px-1 py-0.5 font-mono text-xs text-ink" />
            </label>
            <Btn onClick={() => set('seed', Math.floor(Math.random() * 1e6))} label="New random seed">🎲 new seed</Btn>
            <label className="text-xs text-ink-3">
              duration{' '}
              <select value={cfg.durationS} onChange={(e) => set('durationS', Number(e.target.value))} className="rounded border border-line bg-surface px-1 py-0.5 text-xs text-ink">
                {[30, 60, 120, 300].map((d) => <option key={d} value={d}>{d} s</option>)}
              </select>
            </label>
          </div>
        )}
      </Group>

      <Group title="App servers" open={open('app')}>
        <Toggle label={<><b>Load balancer</b> in front</>} checked={cfg.lb} onChange={(v) => set('lb', v)} />
        <Slider label="App servers" value={cfg.servers} min={1} max={16} onChange={(v) => set('servers', v)} disabled={!cfg.lb} hint={cfg.lb ? undefined : 'Turn on the load balancer to use more than one server'} />
        {!cfg.lb && cfg.servers > 1 && <p className="text-[11px] text-warn">Without a load balancer clients reach only server 1.</p>}
        {cfg.lb && (
          <Segmented label="LB policy" value={cfg.lbPolicy} onChange={(v) => set('lbPolicy', v)} options={[{ value: 'round-robin', label: 'round robin' }, { value: 'random', label: 'random' }, { value: 'least-conn', label: 'least conn' }]} />
        )}
        <Slider label="CPU cores / server" value={cfg.cores} min={1} max={16} onChange={(v) => set('cores', v)} />
        <Slider label="CPU per request" value={cfg.cpuMs} min={1} max={200} onChange={(v) => set('cpuMs', v)} fmt={(v) => v + ' ms'} />
        <Slider label="Memory / server" value={cfg.memMB} min={512} max={16384} step={256} onChange={(v) => set('memMB', v)} fmt={(v) => fmtNum(v) + ' MB'} />
        <Slider label="Memory / in-flight request" value={cfg.memPerReqMB} min={0} max={256} onChange={(v) => set('memPerReqMB', v)} fmt={(v) => (v ? v + ' MB' : 'ignore')} />
        {showAll && <Slider label="Base memory (runtime, code)" value={cfg.baseMemMB} min={0} max={Math.max(0, cfg.memMB - 64)} step={32} onChange={(v) => set('baseMemMB', v)} fmt={(v) => v + ' MB'} />}
        <p className="text-[11px] text-ink-3">→ at most {Number.isFinite(maxInflight(cfg)) ? maxInflight(cfg) : '∞'} requests in flight per server; capacity ≈ {fmtNum((effectiveServers(cfg) * cfg.cores * 1000) / cfg.cpuMs)} req/s of CPU.</p>
      </Group>

      <Group title="Queues & backpressure" open={open('queue')}>
        <Toggle label="Bound each server’s queue (reject when full)" checked={cfg.queueBounded} onChange={(v) => set('queueBounded', v)} />
        {cfg.queueBounded && <Slider label="Queue capacity / server" value={cfg.queueCap} min={1} max={500} onChange={(v) => set('queueCap', v)} />}
        <Toggle label={<><b>Async queue + workers</b> for writes</>} checked={cfg.async} onChange={(v) => set('async', v)} disabled={!cfg.db} hint={cfg.db ? undefined : 'Needs the database (async jobs perform the DB writes)'} />
        {cfg.async && cfg.db && (
          <>
            <Slider label="Workers" value={cfg.workers} min={1} max={32} onChange={(v) => set('workers', v)} />
            <Toggle label="Bound the async queue" checked={cfg.asyncBounded} onChange={(v) => set('asyncBounded', v)} />
            {cfg.asyncBounded && <Slider label="Async queue capacity" value={cfg.asyncCap} min={10} max={10000} step={10} onChange={(v) => set('asyncCap', v)} />}
          </>
        )}
      </Group>

      <Group title="Database" open={open('db')}>
        <Toggle label={<><b>Database</b> behind the app</>} checked={cfg.db} onChange={(v) => setCfg((c) => ({ ...c, db: v, async: v && c.async, cache: v && c.cache }))} />
        {cfg.db && (
          <>
            <Slider label="Connections / DB node" value={cfg.dbConns} min={1} max={100} onChange={(v) => set('dbConns', v)} />
            <Slider label="Query time" value={cfg.dbMs} min={1} max={200} onChange={(v) => set('dbMs', v)} fmt={(v) => v + ' ms'} />
            <Slider label="Writes (share of requests)" value={cfg.writeFrac} min={0} max={1} step={0.05} onChange={(v) => set('writeFrac', v)} fmt={(v) => Math.round(v * 100) + ' %'} />
            <Slider label="Read replicas" value={cfg.replicas} min={0} max={4} onChange={(v) => set('replicas', v)} />
          </>
        )}
      </Group>

      <Group title="Slow dependency & bulkhead" open={open('dep')}>
        <Toggle label={<><b>Dependency</b> called after CPU (e.g. recommendations)</>} checked={cfg.dep} onChange={(v) => set('dep', v)} />
        {cfg.dep && (
          <>
            <Slider label="Requests that call it" value={cfg.depFrac} min={0.05} max={1} step={0.05} onChange={(v) => set('depFrac', v)} fmt={(v) => Math.round(v * 100) + ' %'} />
            <Slider label="Dependency time" value={cfg.depMs} min={5} max={5000} step={5} onChange={(v) => set('depMs', v)} fmt={(v) => fmtNum(v) + ' ms'} />
            <Toggle label={<><b>Bulkhead</b>: cap calls per server, fall back when full</>} checked={cfg.bulkhead} onChange={(v) => set('bulkhead', v)} />
            {cfg.bulkhead && <Slider label="Bulkhead slots / server" value={cfg.bulkheadCap} min={1} max={100} onChange={(v) => set('bulkheadCap', v)} />}
            <p className="text-[11px] text-ink-3">Healthy concurrency (Little’s law) ≈ {fmtNum(((cfg.arrival === 'open' ? cfg.rps : 0) * cfg.depFrac * cfg.depMs) / 1000 / effectiveServers(cfg), 1)} calls per server{cfg.arrival === 'open' ? '' : ' (open load only)'}.</p>
          </>
        )}
      </Group>

      <Group title="Cache" open={open('cache')}>
        <Toggle label={<><b>Cache</b> in front of the DB (reads)</>} checked={cfg.cache} onChange={(v) => set('cache', v)} disabled={!cfg.db} hint={cfg.db ? undefined : 'Needs the database'} />
        {cfg.cache && cfg.db && (
          <>
            <Slider label="Hit rate" value={cfg.hitRate} min={0} max={1} step={0.05} onChange={(v) => set('hitRate', v)} fmt={(v) => Math.round(v * 100) + ' %'} />
            <Slider label="Cache latency" value={cfg.cacheMs} min={0.5} max={20} step={0.5} onChange={(v) => set('cacheMs', v)} fmt={(v) => v + ' ms'} />
          </>
        )}
      </Group>

      <Group title="Client & network" open={open('client')}>
        <Slider label="Network round trip" value={cfg.netMs} min={0} max={300} step={5} onChange={(v) => set('netMs', v)} fmt={(v) => v + ' ms'} />
        <Slider label="Client timeout" value={cfg.timeoutMs} min={0} max={10000} step={100} onChange={(v) => set('timeoutMs', v)} fmt={(v) => (v ? fmtNum(v) + ' ms' : 'none')} />
      </Group>
    </>
  )
})

function ProgressLine({ p, running, t, dur }: { p: number; running: boolean; t: number; dur: number }) {
  return (
    <div className="flex items-center gap-2 text-[11px] text-ink-3">
      {/* Updated every frame while running: no CSS transition (it would restart each frame and lag behind). */}
      <span className="h-1 flex-1 overflow-hidden rounded-full bg-surface-2"><span className={'block h-full bg-accent' + (running ? '' : ' motion-progress-fill')} style={{ width: p * 100 + '%' }} /></span>
      <span className="font-mono tabular-nums" aria-hidden>{running ? `simulating t=${t.toFixed(0)}/${dur} s` : p >= 1 ? `done · ${dur} s simulated` : 'waiting'}</span>
      {/* Announce the state, not every simulated second. */}
      <span className="sr-only" aria-live="polite">{running ? 'Simulation running' : p >= 1 ? `Simulation done, ${dur} seconds simulated` : ''}</span>
    </div>
  )
}

function Group({ title, open, children }: { title: string; open: boolean; children: ReactNode }) {
  return (
    <details open={open} className="rounded-lg border border-line bg-surface-2/30 px-3 py-2">
      <summary className="cursor-pointer text-xs font-semibold text-ink">{title}</summary>
      <div className="mt-2 space-y-2.5">{children}</div>
    </details>
  )
}

// --------------------------------------------------------------------------- topology
function Node({ shape, title, sub, children, dim, pop }: { shape: string; title: string; sub?: string; children?: ReactNode; dim?: boolean; pop?: boolean }) {
  return (
    <div className={'min-w-0 rounded-lg border border-line bg-surface px-2 py-1.5 transition-opacity duration-300 ' + (dim ? 'opacity-50 ' : '') + (pop ? 'motion-pop' : '')}>
      <div className="flex items-center gap-1.5 text-xs font-semibold text-ink">
        <span aria-hidden className="text-ink-3">{shape}</span>
        {title}
      </div>
      {sub && <div className="text-[10px] text-ink-3">{sub}</div>}
      {children && <div className="mt-1 space-y-0.5">{children}</div>}
    </div>
  )
}
const Arrow = () => (
  <div aria-hidden className="flex items-center justify-center text-ink-3">
    <span className="hidden md:inline">→</span>
    <span className="md:hidden">↓</span>
  </div>
)

function Topology({ cfg, snap, t }: { cfg: SimConfig; snap: RunState['snap']; t: number }) {
  const n = effectiveServers(cfg)
  const servers = snap?.servers ?? []
  const shown = servers.slice(0, 6)
  return (
    <section aria-label="Live topology" className="rounded-lg border border-line p-3">
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <h4 className="text-xs font-semibold text-ink">Topology (live, at t = {t.toFixed(0)} s)</h4>
        <span className="text-[10px] text-ink-3">bars: in use / capacity · ▲ = above 85 %</span>
      </div>
      <div className="grid items-stretch gap-2 md:grid-cols-[auto_auto_auto_auto_minmax(0,1.6fr)_auto_minmax(0,1.2fr)]">
        <Node shape="◯" title="Clients" sub={cfg.arrival === 'open' ? `${cfg.rps} req/s${cfg.ramp ? ' (ramp)' : ''}` : `${cfg.users} users`} />
        <Arrow />
        <Node shape="⇶" title="Load balancer" sub={cfg.lb ? cfg.lbPolicy : 'none'} dim={!cfg.lb} />
        <Arrow />
        <div className="grid min-w-0 gap-1.5 sm:grid-cols-2">
          {shown.map((sv, i) => (
            <Node key={i} shape="▭" title={`App ${i + 1}`} sub={`${cfg.cores} cores`} pop>
              <UtilBar label="CPU" value={sv.busy} max={sv.cores} width={56} />
              <UtilBar label="mem" value={sv.memMB} max={sv.memMax} unit="MB" width={56} />
              <UtilBar label="queue" value={sv.queue} max={sv.queueCap} width={56} />
            </Node>
          ))}
          {n > shown.length && <p className="self-center text-[11px] text-ink-3">+ {n - shown.length} more servers (same settings)</p>}
          {!snap && <p className="text-[11px] text-ink-3">starting…</p>}
        </div>
        <Arrow />
        <div className="grid min-w-0 gap-1.5">
          {cfg.cache && cfg.db && <Node shape="◇" title="Cache" sub={`${Math.round(cfg.hitRate * 100)} % hits · ${cfg.cacheMs} ms`} />}
          {cfg.db ? (
            (snap?.db ?? []).map((d, i) => (
              <Node key={i} shape="⛁" title={i === 0 ? 'DB primary' : `Replica ${i}`} sub={i === 0 ? 'reads + writes' : 'reads'}>
                <UtilBar label="conns" value={d.busy} max={d.conns} width={56} />
                <UtilBar label="wait" value={d.wait} max={Infinity} width={56} />
              </Node>
            ))
          ) : (
            <Node shape="⛁" title="No database" sub="requests only use CPU" dim />
          )}
          {cfg.dep && (
            <Node shape="⇢" title="Dependency" sub={`${Math.round(cfg.depFrac * 100)} % of requests · ${fmtNum(cfg.depMs)} ms${cfg.bulkhead ? ` · bulkhead ${cfg.bulkheadCap}/server` : ' · no bulkhead'}`}>
              {snap?.dep && <UtilBar label="calls" value={snap.dep.inflight} max={cfg.bulkhead ? snap.dep.cap * n : Infinity} width={56} />}
            </Node>
          )}
          {cfg.async && cfg.db && snap && (
            <Node shape="☰" title="Async queue → workers" sub="writes, done later">
              <UtilBar label="queue" value={snap.async.backlog} max={snap.async.cap} width={56} />
              <UtilBar label="busy" value={snap.async.busy} max={snap.async.workers} width={56} />
            </Node>
          )}
        </div>
      </div>
    </section>
  )
}

// --------------------------------------------------------------------------- KPIs & cross-check
const ms = (v: number | undefined) => (v == null || !Number.isFinite(v) ? '–' : fmtNum(v) + ' ms')
const pct = (v: number) => (v * 100 < 10 ? (v * 100).toFixed(1) : (v * 100).toFixed(0)) + ' %'

/** Numbers that count from the previous run's result to the new one (instant under reduced motion). */
/** The counting text is aria-hidden so the live region announces only the final value. */
function Counting({ v, f }: { v: number; f: (x: number) => string }) {
  return (
    <>
      <span aria-hidden><AnimatedNumber value={v} format={f} /></span>
      <span className="sr-only">{f(v)}</span>
    </>
  )
}
const Num = ({ v }: { v: number }) => <Counting v={v} f={(x) => fmtNum(x)} />
const Ms = ({ v }: { v: number | undefined }) => (v == null || !Number.isFinite(v) ? <>–</> : <Counting v={v} f={(x) => fmtNum(x) + ' ms'} />)

const Kpis = memo(function Kpis({ sum, an, cfg }: { sum: Summary | null; an: ReturnType<typeof analyze>; cfg: SimConfig }) {
  // Sized by its own column (container query), not the viewport: in the two-column layout the
  // results column is ~500 px wide even on a wide screen, and six tiles there truncated every
  // caption and wrapped the numbers.
  return (
    <div className="@container">
    <div className="grid grid-cols-2 gap-2 @sm:grid-cols-3 @3xl:grid-cols-6" aria-live="polite">
      <Stat label="Goodput" value={sum ? <Num v={sum.throughput} /> : '…'} sub={sum ? `of ${fmtNum(sum.offered)} req/s offered` : 'req/s'} />
      <Stat label="Mean" value={<Ms v={sum?.lat?.mean} />} sub={`analytic ${ms(an.meanMs)}`} />
      <Stat label="p50 / p95" value={sum?.lat ? <><Num v={sum.lat.p50} /> / <Num v={sum.lat.p95} /></> : '–'} sub="ms" />
      <Stat label="p99" value={<Ms v={sum?.lat?.p99} />} sub={cfg.timeoutMs ? `timeout ${fmtNum(cfg.timeoutMs)} ms` : 'no timeout'} tone={sum?.lat && cfg.timeoutMs && sum.lat.p99 > cfg.timeoutMs * 0.5 ? 'warn' : undefined} />
      <Stat label="Errors" value={sum ? <Counting v={sum.errorRate} f={pct} /> : '…'} sub={sum ? `${sum.rejects} rej. · ${sum.timeouts} timeouts` : ''} tone={sum && sum.errorRate > 0.01 ? 'err' : sum ? 'ok' : undefined} />
      {cfg.dep && sum?.byClass && (
        <Stat
          label="Success: no-dep / dep"
          value={`${pct(sum.byClass.other.arrivals ? sum.byClass.other.ok / sum.byClass.other.arrivals : 0)} / ${pct(sum.byClass.dep.arrivals ? sum.byClass.dep.ok / sum.byClass.dep.arrivals : 0)}`}
          sub={cfg.bulkhead ? `${sum.fallbacks} fallbacks` : 'requests without / with the dependency'}
          tone={sum.byClass.other.arrivals && sum.byClass.other.ok / sum.byClass.other.arrivals < 0.99 ? 'err' : 'ok'}
        />
      )}
      <Stat label="Bottleneck" value={<span className="text-sm">{an.bottleneck}</span>} sub={`max ≈ ${fmtNum(an.capacity)} req/s`} />
      {sum?.truncated && <p className="col-span-full text-xs text-warn">Run stopped early at {MAX_REQUESTS.toLocaleString()} requests (event cap). Shorten the duration or lower the load.</p>}
    </div>
    </div>
  )
})

const CrossCheck = memo(function CrossCheck({ cfg, sum, an, lambda }: { cfg: SimConfig; sum: Summary | null; an: ReturnType<typeof analyze>; lambda: number }) {
  const simFor = (name: string) => {
    if (!sum) return null
    if (name.startsWith('App')) return sum.tiers.find((t) => t.name === 'App CPU') ?? null
    if (name === 'DB') return sum.tiers.find((t) => t.name === 'DB (all nodes)') ?? null
    if (name === 'DB primary') { const p = sum.tiers.find((t) => t.name === 'DB primary'); return p ? { ...p, meanWaitMs: NaN } : null }
    return null
  }
  const L = sum?.little
  return (
    <section aria-label="Analytic cross-check" className="rounded-lg border border-line p-3">
      <h4 className="mb-1 text-xs font-semibold text-ink">Analytic cross-check (M/M/c per tier) vs simulation</h4>
      <p className="mb-2 text-[11px] text-ink-3">λ = {fmtNum(lambda, 1)} req/s{cfg.arrival === 'closed' ? ' (measured)' : ''}. ρ = λ/(c·μ); Wq from Erlang C. “–” = not comparable or not yet run.</p>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[30rem] text-left font-mono text-[11px]">
          <thead className="text-ink-3">
            <tr>
              <th className="py-1 pr-2 font-medium">tier</th>
              <th className="pr-2 font-medium">λ /s</th>
              <th className="pr-2 font-medium">c</th>
              <th className="pr-2 font-medium">μ /s</th>
              <th className="pr-2 font-medium">ρ model</th>
              <th className="pr-2 font-medium">ρ sim</th>
              <th className="pr-2 font-medium">Wq model</th>
              <th className="font-medium">Wq sim</th>
            </tr>
          </thead>
          <tbody className="text-ink">
            {an.tiers.map((t) => {
              const sim = simFor(t.name)
              const over = t.q.rho >= 1
              return (
                <tr key={t.name} className="border-t border-line">
                  <td className="py-1 pr-2 font-sans">{t.name}</td>
                  <td className="pr-2">{fmtNum(t.q.lambda, 1)}</td>
                  <td className="pr-2">{t.q.c}</td>
                  <td className="pr-2">{fmtNum(t.q.mu, 1)}</td>
                  <td className={'pr-2 ' + (over ? 'font-semibold text-err' : t.q.rho > 0.85 ? 'text-warn' : '')}>{t.q.rho.toFixed(2)}{over ? ' ✕ overloaded' : t.q.rho > 0.85 ? ' ▲ knee' : ''}</td>
                  <td className="pr-2">{sim ? sim.util.toFixed(2) : '–'}</td>
                  <td className="pr-2">{ms(t.q.wq * 1000)}</td>
                  <td>{sim && Number.isFinite(sim.meanWaitMs) ? ms(sim.meanWaitMs) : '–'}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {L && (
        <p className="mt-2 text-xs text-ink-2">
          <b>Little’s law</b> (server side, after warm-up): L = {L.L.toFixed(2)} requests in the system on average; λ·W = {L.lambda.toFixed(1)}/s × {(L.W * 1000).toFixed(1)} ms = {(L.lambda * L.W).toFixed(2)}
          {' '}<span className="font-mono text-ink-3">({L.L > 0 ? (((L.lambda * L.W) / L.L - 1) * 100).toFixed(1) : '0'} % apart)</span>. It holds for any stable-ish system, overloaded or not, because it is just counting.
        </p>
      )}
      {sum?.asyncLagMs != null && <p className="mt-1 text-xs text-ink-2">Async jobs waited on average {ms(sum.asyncLagMs)} before a worker picked them up.</p>}
      {an.caveats.length > 0 && (
        <ul className="mt-2 list-disc space-y-0.5 pl-4 text-[11px] text-ink-3">
          {an.caveats.map((c) => <li key={c}>{c}</li>)}
        </ul>
      )}
    </section>
  )
})

// --------------------------------------------------------------------------- A/B comparison
function Compare({ cfg, sum, buckets, snapA, setSnapA }: { cfg: SimConfig; sum: Summary | null; buckets: Bucket[]; snapA: Snap | null; setSnapA: (s: Snap | null) => void }) {
  const diffs = snapA ? (Object.keys(CFG_LABEL) as (keyof SimConfig)[]).filter((k) => snapA.cfg[k] !== cfg[k]) : []
  const rows: { label: string; get: (s: Summary) => number; f: (v: number) => string; better: 'low' | 'high' }[] = [
    { label: 'offered req/s', get: (s) => s.offered, f: (v) => fmtNum(v), better: 'high' },
    { label: 'goodput req/s', get: (s) => s.throughput, f: (v) => fmtNum(v), better: 'high' },
    { label: 'mean ms', get: (s) => s.lat?.mean ?? NaN, f: (v) => fmtNum(v), better: 'low' },
    { label: 'p50 ms', get: (s) => s.lat?.p50 ?? NaN, f: (v) => fmtNum(v), better: 'low' },
    { label: 'p95 ms', get: (s) => s.lat?.p95 ?? NaN, f: (v) => fmtNum(v), better: 'low' },
    { label: 'p99 ms', get: (s) => s.lat?.p99 ?? NaN, f: (v) => fmtNum(v), better: 'low' },
    { label: 'error rate', get: (s) => s.errorRate, f: pct, better: 'low' },
    { label: 'CPU utilization', get: (s) => s.tiers[0]?.util ?? NaN, f: pct, better: 'low' },
    { label: 'DB utilization', get: (s) => s.tiers.find((t) => t.name.startsWith('DB'))?.util ?? NaN, f: (v) => (Number.isFinite(v) ? pct(v) : '–'), better: 'low' },
  ]
  const sa = snapA && seriesOf(snapA.buckets, snapA.cfg)
  const sb = seriesOf(buckets, cfg)
  return (
    <section aria-label="A/B comparison" className="rounded-lg border border-line p-3">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-xs font-semibold text-ink">Compare architectures (A/B)</h4>
        <div className="flex gap-2">
          <Btn onClick={() => sum && setSnapA({ cfg, summary: sum, buckets })} disabled={!sum}>📌 Snapshot current as A</Btn>
          {snapA && <Btn onClick={() => setSnapA(null)}>Clear A</Btn>}
        </div>
      </div>
      {!snapA ? (
        <p className="text-xs text-ink-3">Take a snapshot, change the architecture (add servers, a cache, replicas, a bounded queue…), and the current run becomes B.</p>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="min-w-0 space-y-2">
            <p className="text-xs text-ink-2">
              <b>Changed:</b> {diffs.length ? diffs.map((k) => `${CFG_LABEL[k]} ${show(snapA.cfg[k])} → ${show(cfg[k])}`).join(' · ') : 'nothing yet: change a setting to build B'}
            </p>
            <table className="w-full text-left font-mono text-[11px]">
              <thead className="text-ink-3"><tr><th className="py-1 font-medium">metric</th><th className="font-medium">A (snapshot)</th><th className="font-medium">B (current)</th><th className="font-medium">B vs A</th></tr></thead>
              <tbody>
                {rows.map((r) => {
                  const a = r.get(snapA.summary)
                  const b = sum ? r.get(sum) : NaN
                  const d = Number.isFinite(a) && Number.isFinite(b) && a !== 0 ? (b - a) / Math.abs(a) : NaN
                  const good = Number.isFinite(d) && Math.abs(d) > 0.02 && (r.better === 'low' ? d < 0 : d > 0)
                  const bad = Number.isFinite(d) && Math.abs(d) > 0.02 && !good
                  return (
                    <tr key={r.label} className="border-t border-line">
                      <td className="py-1 font-sans text-ink-2">{r.label}</td>
                      <td>{Number.isFinite(a) ? r.f(a) : '–'}</td>
                      <td>{Number.isFinite(b) ? r.f(b) : '–'}</td>
                      <td className={good ? 'text-ok' : bad ? 'text-err' : 'text-ink-3'}>{Number.isFinite(d) ? `${good ? '✓ ' : bad ? '✕ ' : ''}${d > 0 ? '+' : ''}${(d * 100).toFixed(0)} %` : '–'}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <div className="grid min-w-0 gap-3">
            <LineChart title="p99 response time: A vs B" unit="ms" x={sb.x.length >= sa!.x.length ? sb.x : sa!.x} series={[{ label: 'A p99', values: sa!.p99, style: 3 }, { label: 'B p99', values: sb.p99, style: 0 }]} xMax={Math.max(snapA.cfg.durationS, cfg.durationS)} fmt={(v) => fmtNum(v)} />
            <LineChart title="Goodput: A vs B" unit="requests / s" x={sb.x.length >= sa!.x.length ? sb.x : sa!.x} series={[{ label: 'A ok/s', values: sa!.ok, style: 3 }, { label: 'B ok/s', values: sb.ok, style: 0 }]} xMax={Math.max(snapA.cfg.durationS, cfg.durationS)} />
            {snapA.cfg.durationS !== cfg.durationS && <p className="text-[11px] text-warn">A and B have different durations; time axes differ.</p>}
          </div>
        </div>
      )}
    </section>
  )
}

// --------------------------------------------------------------------------- load sweep (the knee)
interface SweepPoint { lambda: number; rho: number; mean: number | null; p99: number | null; model: number | null; err: number }
const Sweep = memo(function Sweep({ cfg }: { cfg: SimConfig }) {
  const [res, setRes] = useState<{ cfg: SimConfig; pts: SweepPoint[] } | null>(null)
  const pts = res && res.cfg === cfg ? res.pts : []
  const [busy, setBusy] = useState(false)
  const cancel = useRef(false)
  useEffect(() => () => { cancel.current = true }, [])
  const cap = analyze(cfg).capacity
  const runSweep = () => {
    cancel.current = false
    setBusy(true)
    setRes({ cfg, pts: [] })
    const fracs = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.75, 0.8, 0.85, 0.9, 0.95, 1.0, 1.1]
    const out: SweepPoint[] = []
    let i = 0
    const step = () => {
      if (cancel.current) return
      const f = fracs[i]
      const lam = Math.max(1, cap * f)
      const c: SimConfig = { ...cfg, arrival: 'open', ramp: false, rps: lam, durationS: Math.min(cfg.durationS, 120) }
      const sm = new Simulation(c).runAll().summary()
      const a = analyze(c, lam)
      out.push({ lambda: lam, rho: f, mean: sm.lat?.mean ?? null, p99: sm.lat?.p99 ?? null, model: Number.isFinite(a.meanMs) ? a.meanMs : null, err: sm.errorRate })
      setRes({ cfg, pts: out.slice() })
      i++
      if (i < fracs.length) window.setTimeout(step, 0)
      else setBusy(false)
    }
    window.setTimeout(step, 0)
  }
  const x = pts.map((p) => p.rho * 100)
  const yCap = pts.length ? Math.min(Math.max(...pts.map((p) => p.p99 ?? 0)), (cfg.timeoutMs || 5000) * 1.05) : undefined
  return (
    <section aria-label="Load sweep" className="rounded-lg border border-line p-3">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="text-xs font-semibold text-ink">Find the knee: response time vs load</h4>
          <p className="text-[11px] text-ink-3">Runs 14 short simulations at 10 %–110 % of the bottleneck’s capacity ({fmtNum(cap)} req/s), same settings, Poisson load.</p>
        </div>
        <Btn primary onClick={runSweep} disabled={busy}>{busy ? `Running ${pts.length}/14…` : pts.length ? '↻ Run sweep again' : '▶ Run load sweep'}</Btn>
      </div>
      {pts.length > 0 && (
        <>
          <LineChart
            title="Latency vs utilization of the bottleneck"
            unit="ms"
            x={x}
            xMax={110}
            xLabel="offered load (% of bottleneck capacity)"
            xFmt={(v) => fmtNum(v) + '%'}
            series={[{ label: 'model mean', values: pts.map((p) => p.model), style: 2 }, { label: 'sim mean', values: pts.map((p) => p.mean), style: 0 }, { label: 'sim p99', values: pts.map((p) => p.p99), style: 3 }]}
            yMax={yCap}
            points
            height={190}
            fmt={(v) => fmtNum(v)}
          />
          <p className="mt-1 text-[11px] text-ink-3">Errors per point: {pts.map((p) => `${Math.round(p.rho * 100)}%→${(p.err * 100).toFixed(0)}%`).join(' · ')}. The model curve stops at 100 %: beyond it no steady state exists.</p>
        </>
      )}
    </section>
  )
})
