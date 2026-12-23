/** Replication, sharding, connection pooling and caching labs (deterministic models). */
import { useMemo, useState } from 'react'
import { StepControls, useStepper } from '../../viz/kit.tsx'
import { Button, Segmented, Status, cx, noLig } from '../../viz/b/ui.tsx'
import {
  SHARD_KEYS,
  herd,
  newReplication,
  queryFanout,
  repFailover,
  repPrimary,
  repRead,
  repTick,
  repTogglePartition,
  repWrite,
  reshardMoved,
  shardLatency,
  shardLoad,
  shardOf,
  simulateCache,
  simulatePool,
  type Invalidation,
  type RepState,
  type ShardQuery,
  type ShardStrategy,
  type ShardWorkload,
  type SyncMode,
} from './sims.ts'
import { Card, ChartLegend, Cylinder, GuidePanel, LineChart, Md, Stat, type GuideStep } from './ui.tsx'

function Slider({ label, value, min, max, step = 1, onChange, fmt }: { label: string; value: number; min: number; max: number; step?: number; onChange: (n: number) => void; fmt?: (n: number) => string }) {
  return (
    <label className="flex min-w-[9rem] flex-1 flex-col gap-1 text-xs text-ink-3">
      <span className="flex justify-between gap-2">
        <span className="font-medium">{label}</span>
        <span className="font-mono text-ink">{fmt ? fmt(value) : value}</span>
      </span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className="accent-[var(--accent)]" />
    </label>
  )
}

// ===========================================================================
// replication
// ===========================================================================
const KEY = 'user:1:name'

function repGuide(mode: SyncMode): GuideStep<RepState>[] {
  const ticks = (s: RepState, n: number) => {
    for (let i = 0; i < n; i++) repTick(s)
  }
  return [
    { label: 'Write: the user renames themselves (value 1).', note: mode === 'async' ? 'The commit returns at once; WAL is in flight to the replicas.' : `The commit waits for replica1 (${mode === 'on' ? 'flush' : 'apply'}).`, run: (s) => repWrite(s, KEY, 1) },
    { label: 'Immediately read it back from replica1.', note: mode === 'async' ? 'Stale: replica1 has not received the WAL yet — a read-after-write anomaly.' : 'The commit has not returned yet; a well-behaved client would not read before it does.', run: (s) => repRead(s, 'replica1', KEY) },
    { label: 'Let 2 ticks pass, then read replica1 again.', note: mode === 'on' ? 'With synchronous_commit = on the COMMIT returned once replica1 flushed the WAL — but it may not have replayed it yet, so this read can still be stale.' : mode === 'async' ? 'Still stale: replica1 needs 2 ticks of network delay plus 1 tick of replay. Lag is time, not just distance.' : 'With remote_apply the COMMIT only returned once replica1 had replayed the change, so a read after the commit sees it.', run: (s) => (ticks(s, 2), repRead(s, 'replica1', KEY)) },
    { label: 'Let 3 more ticks pass and read replica2.', note: 'replica2 is farther away (more network delay): it catches up last. Lag is per replica.', run: (s) => (ticks(s, 3), repRead(s, 'replica2', KEY)) },
    { label: 'Partition replica2, then write value 2 and wait 6 ticks.', note: 'replica2 stops receiving WAL; its lag grows. Reads there return old data.', run: (s) => (repTogglePartition(s, 'replica2'), repWrite(s, KEY, 2), ticks(s, 6), repRead(s, 'replica2', KEY)) },
    { label: 'Heal the partition and wait 6 ticks.', note: 'replica2 catches up from the WAL the primary retained.', run: (s) => (repTogglePartition(s, 'replica2'), ticks(s, 6), repRead(s, 'replica2', KEY)) },
    { label: 'Write value 3, then crash the primary right away and fail over.', note: mode === 'async' ? 'The client was told “committed”, but no replica had received it: the promoted replica does not have it. Acknowledged data was lost.' : 'The client is still waiting for its COMMIT (it never got an acknowledgment), so nothing acknowledged is lost.', run: (s) => (repWrite(s, KEY, 3), repFailover(s)) },
  ]
}

export function ReplicationLab() {
  const [mode, setMode] = useState<SyncMode>('async')
  const [s, setS] = useState<RepState>(() => newReplication('async'))
  const [done, setDone] = useState(0)
  const [val, setVal] = useState(10)
  const steps = useMemo(() => repGuide(mode), [mode])
  const act = (f: (s: RepState) => void) => {
    const c = structuredClone(s)
    f(c)
    setS(c)
  }
  const reset = (m: SyncMode) => {
    setMode(m)
    setS(newReplication(m))
    setDone(0)
  }
  const p = repPrimary(s)
  const head = s.wal[s.wal.length - 1]?.lsn ?? 0
  const pending = s.commits.filter((c) => c.done === undefined)
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-3 rounded-lg border border-line bg-surface-2/40 p-3">
        <div className="flex flex-col gap-1">
          <span className="text-xs font-medium text-ink-3">synchronous_commit</span>
          <Segmented<SyncMode>
            label="Replication mode"
            value={mode}
            onChange={reset}
            options={[
              { value: 'async', label: 'local (async)', title: 'COMMIT waits only for the primary’s own WAL flush' },
              { value: 'on', label: 'on (sync flush)', title: 'COMMIT waits until the synchronous standby has flushed the WAL' },
              { value: 'remote_apply', label: 'remote_apply', title: 'COMMIT waits until the standby has replayed it' },
            ]}
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          <Button variant="primary" onClick={() => act((x) => { repWrite(x, KEY, val); setVal(val + 1) })}>Write {KEY} = {val}</Button>
          <Button onClick={() => act((x) => repTick(x))}>+1 tick</Button>
          <Button onClick={() => act((x) => { for (let i = 0; i < 5; i++) repTick(x) })}>+5 ticks</Button>
          {s.nodes.map((n) => (
            <Button key={n.name} disabled={n.down} onClick={() => act((x) => repRead(x, n.name, KEY))}>Read on {n.name}</Button>
          ))}
          <Button onClick={() => act((x) => repTogglePartition(x, 'replica2'))} disabled={s.nodes[2].down || s.nodes[2].primary} pressed={s.nodes[2].partitioned}>
            {s.nodes[2].partitioned ? 'Heal replica2' : 'Partition replica2'}
          </Button>
          <Button variant="danger" disabled={!p || s.nodes.filter((n) => !n.down).length < 2} onClick={() => act(repFailover)}>Crash primary & fail over</Button>
        </div>
      </div>

      <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0 space-y-3">
          <Card title={`Cluster · t = ${s.t}`} right={<span className="font-mono text-xs text-ink-3">WAL head LSN {head}</span>}>
            <div className="flex flex-wrap items-start justify-around gap-4">
              {s.nodes.map((n) => {
                const lag = (p?.applied ?? head) - n.applied
                return (
                  <Cylinder key={n.name} label={n.name} tone={n.down ? 'down' : n.primary ? 'primary' : n.partitioned ? 'warn' : 'normal'} sub={n.down ? 'DOWN' : n.primary ? 'PRIMARY (read/write)' : n.partitioned ? 'PARTITIONED' : 'replica (read-only)'}>
                    <dl className="mt-1 grid grid-cols-[auto_auto] gap-x-2 text-left font-mono text-[11px] text-ink-2">
                      <dt className="text-ink-3">received</dt>
                      <dd>LSN {n.received}</dd>
                      <dt className="text-ink-3">replayed</dt>
                      <dd>LSN {n.applied}</dd>
                      {!n.primary && !n.down && (
                        <>
                          <dt className="text-ink-3">lag</dt>
                          <dd className={lag > 0 ? 'text-warn' : 'text-ok'}>{lag > 0 ? `${lag} rec behind` : '0 (caught up)'}</dd>
                          <dt className="text-ink-3">delay</dt>
                          <dd>{n.delay}+{n.applyDelay} ticks</dd>
                        </>
                      )}
                      <dt className="text-ink-3">{KEY.split(':')[2]}</dt>
                      <dd className="font-semibold text-ink">{n.data[KEY]}</dd>
                    </dl>
                  </Cylinder>
                )
              })}
            </div>
            <div className="mt-3">
              <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-ink-3">Write-ahead log on the primary</div>
              <div className="flex flex-wrap gap-1">
                {s.wal.length === 0 && <span className="text-xs text-ink-3">empty — write something</span>}
                {s.wal.map((w) => {
                  const at = s.nodes.filter((n) => !n.down && n.applied >= w.lsn).map((n) => n.name.replace('replica', 'r').replace('primary', 'P'))
                  return (
                    <span key={w.lsn} className="rounded border border-e-db/50 px-1.5 py-0.5 font-mono text-[11px] text-ink" title={`LSN ${w.lsn}: ${w.key} = ${w.value}; replayed on ${at.join(', ') || 'none'}`}>
                      #{w.lsn} ={w.value} <span className="text-ink-3">[{at.join(' ')}]</span>
                    </span>
                  )
                })}
              </div>
              {s.inflight.length > 0 && (
                <p className="mt-1 font-mono text-[11px] text-ink-3">in flight: {s.inflight.map((m) => `#${m.lsn}→${m.to} @t${m.at}`).join(' · ')}</p>
              )}
              {pending.length > 0 && <p className="mt-1 text-xs text-warn">⏳ {pending.length} COMMIT(s) waiting for the synchronous standby (client blocked).</p>}
              {s.lost.length > 0 && <p className="mt-1 text-xs text-err">✕ Lost on failover: {s.lost.map((w) => `#${w.lsn} (=${w.value})`).join(', ')}</p>}
            </div>
          </Card>
          <Card title="Event log">
            <ol className="max-h-56 space-y-0.5 overflow-y-auto font-mono text-[11px]" style={noLig} aria-live="polite">
              {[...s.log].reverse().map((l, i) => (
                <li key={s.log.length - i} className={cx(l.kind === 'ok' && 'text-ok', l.kind === 'warn' && 'text-warn', l.kind === 'err' && 'text-err', l.kind === 'info' && 'text-ink-2')}>
                  <span className="text-ink-3">t{l.t}</span> {l.kind === 'ok' ? '✓' : l.kind === 'warn' ? '!' : l.kind === 'err' ? '✕' : '·'} {l.text}
                </li>
              ))}
            </ol>
          </Card>
        </div>
        <GuidePanel
          steps={steps}
          done={done}
          onRun={() => {
            const st = steps[done]
            if (st) act(st.run)
            setDone(done + 1)
          }}
          onReset={() => reset(mode)}
        />
      </div>
    </div>
  )
}

// ===========================================================================
// sharding
// ===========================================================================
export function ShardingLab() {
  const [strategy, setStrategy] = useState<ShardStrategy>('range')
  const [n, setN] = useState(4)
  const [workload, setWorkload] = useState<ShardWorkload>('sequential')
  const [query, setQuery] = useState<ShardQuery>('point')
  const [probe, setProbe] = useState(4242)
  const load = useMemo(() => shardLoad(strategy, n, workload), [strategy, n, workload])
  const touched = queryFanout(strategy, n, query)
  const lat = touched.map((i) => shardLatency(load.writes, i))
  const qLatency = Math.max(...lat)
  const mv = useMemo(() => reshardMoved(strategy, n, n + 1), [strategy, n])
  const maxW = Math.max(...load.writes, 1)
  const maxR = Math.max(...load.rows, 1)
  const hot = load.hotRatio > 1.5
  const qText: Record<ShardQuery, string> = {
    point: 'SELECT * FROM events WHERE user_id = 4242',
    range: 'SELECT * FROM events WHERE user_id BETWEEN 2000 AND 2600',
    'non-key': "SELECT * FROM events WHERE email = 'x@example.com'",
  }
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-3 rounded-lg border border-line bg-surface-2/40 p-3">
        <div className="flex flex-col gap-1">
          <span className="text-xs font-medium text-ink-3">Partitioning</span>
          <Segmented<ShardStrategy> label="Sharding strategy" value={strategy} onChange={setStrategy} options={[{ value: 'range', label: 'range' }, { value: 'hash', label: 'hash' }]} />
        </div>
        <Slider label="shards" value={n} min={2} max={8} onChange={setN} />
        <div className="flex flex-col gap-1">
          <span className="text-xs font-medium text-ink-3">New writes</span>
          <Segmented<ShardWorkload>
            label="Write workload"
            value={workload}
            onChange={setWorkload}
            options={[
              { value: 'sequential', label: 'increasing ids', title: 'new rows get ids larger than all existing ones (serial / timestamps)' },
              { value: 'uniform', label: 'uniform', title: 'writes spread evenly over existing users' },
              { value: 'celebrity', label: 'celebrity', title: '40% of writes hit one very popular user (4242)' },
            ]}
          />
        </div>
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        <Card title={`Data and write load per shard (shard key: user_id)`}>
          <div className="space-y-2">
            {load.rows.map((r, i) => {
              const isHot = load.writes[i] / (4000 / n) > 1.5
              const inQ = touched.includes(i)
              return (
                <div key={i} className="grid grid-cols-[4.5rem_1fr] items-center gap-2">
                  <div className={cx('flex items-center gap-1 font-mono text-xs', inQ ? 'font-semibold text-accent' : 'text-ink-2')}>
                    <svg width="14" height="16" viewBox="0 0 44 50" aria-hidden>
                      <path d="M3 9v32c0 4.4 8.5 7 19 7s19-2.6 19-7V9" fill="var(--surface)" stroke="var(--e-db)" strokeWidth="4" />
                      <ellipse cx="22" cy="9" rx="19" ry="7" fill="var(--surface)" stroke="var(--e-db)" strokeWidth="4" />
                    </svg>
                    s{i}
                    {inQ && <span className="sr-only">(queried)</span>}
                  </div>
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-1">
                      <span className="h-2 rounded-sm bg-e-db/70" style={{ width: `${(r / maxR) * 70}%` }} aria-hidden />
                      <span className="font-mono text-[11px] text-ink-3">{r.toLocaleString()} rows</span>
                    </div>
                    <div className="flex items-center gap-1">
                      <span className={cx('h-2 rounded-sm', isHot ? 'bg-err' : 'bg-e-req/70')} style={{ width: `${Math.max(1, (load.writes[i] / maxW) * 70)}%`, backgroundImage: isHot ? 'repeating-linear-gradient(45deg, transparent 0 3px, rgba(255,255,255,.5) 3px 5px)' : undefined }} aria-hidden />
                      <span className={cx('font-mono text-[11px]', isHot ? 'font-semibold text-err' : 'text-ink-3')}>
                        {load.writes[i].toLocaleString()} writes{isHot ? ' · HOT' : ''}
                      </span>
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
          <p className="mt-2 text-[11px] text-ink-3">
            ▮ rows stored · ▮ writes in the last 4,000 (striped red + “HOT” = over 1.5× the average). {strategy === 'range' ? `Ranges: ${load.bounds.map((b, i) => `s${i} ≥ ${b}`).join(', ')}; the last shard also takes ids above ${SHARD_KEYS}.` : 'Shard = FNV-1a(user_id) mod N.'}
          </p>
          {hot ? (
            <Status kind="warn">Hot shard: the busiest shard takes {load.hotRatio.toFixed(1)}× its fair share of writes. {workload === 'celebrity' ? 'One key cannot be split by any partitioning scheme: cache it, or split that user’s data (e.g. key = user_id + bucket).' : 'Increasing keys always land in the last range. Hash the key, or prefix it.'}</Status>
          ) : (
            <Status kind="ok">Writes are spread evenly ({load.hotRatio.toFixed(2)}× the average on the busiest shard).</Status>
          )}
        </Card>
        <div className="space-y-3">
          <Card title="Query routing">
            <Segmented<ShardQuery>
              label="Query"
              value={query}
              onChange={setQuery}
              options={[
                { value: 'point', label: 'by user_id' },
                { value: 'range', label: 'user_id range' },
                { value: 'non-key', label: 'by email (not the key)' },
              ]}
            />
            <code className="mt-2 block break-words font-mono text-xs text-ink" style={noLig}>{qText[query]}</code>
            <div className="mt-2 grid grid-cols-3 gap-2">
              <Stat label="shards touched" value={`${touched.length}/${n}`} tone={touched.length > 1 ? 'warn' : 'ok'} />
              <Stat label="latency" value={`${qLatency} ms`} sub={touched.length > 1 ? 'slowest shard wins' : 'one shard'} />
              <Stat label="fan-out" value={touched.length > 1 ? 'scatter-gather' : 'single'} />
            </div>
            <p className="mt-2 text-xs text-ink-2">Touched: {touched.map((i) => `s${i} (${lat[touched.indexOf(i)]} ms)`).join(', ')}</p>
          </Card>
          <Card title={`Resharding ${n} → ${n + 1} shards`}>
            <div className="grid grid-cols-2 gap-2">
              <Stat label="existing rows that move" value={`${mv.moved.toLocaleString()}`} sub={`${Math.round((mv.moved / mv.total) * 100)}% of ${mv.total.toLocaleString()}`} tone={mv.moved / mv.total > 0.3 ? 'err' : 'ok'} />
              <Stat label="how" value={strategy === 'hash' ? 'mod N changes' : 'split one range'} />
            </div>
            <p className="mt-2 text-xs text-ink-2">
              {strategy === 'hash'
                ? 'With hash mod N, changing N re-maps most keys: almost the whole dataset is copied between servers. Consistent hashing or a fixed number of virtual buckets mapped to servers limits moves to ~1/N.'
                : 'With ranges, you split one range (usually the hottest or largest) and move only its upper half.'}
            </p>
          </Card>
          <Card title="Where does a key live?">
            <label className="flex items-center gap-2 text-xs text-ink-3">
              user_id
              <input type="number" value={probe} onChange={(e) => setProbe(Math.max(1, Number(e.target.value) || 1))} className="w-24 rounded-md border border-line bg-surface px-2 py-1 font-mono text-sm text-ink" />
            </label>
            <p className="mt-1 font-mono text-xs text-ink-2">
              range → s{shardOf('range', n, probe)} · hash → s{shardOf('hash', n, probe)}
            </p>
          </Card>
        </div>
      </div>
    </div>
  )
}

// ===========================================================================
// connection pooling
// ===========================================================================
const CLIENTS = [10, 20, 50, 100, 200, 500, 1000]
export function PoolLab() {
  const [ci, setCi] = useState(4)
  const [maxConn, setMaxConn] = useState(100)
  const [pool, setPool] = useState(false)
  const [poolSize, setPoolSize] = useState(20)
  const [cores, setCores] = useState(8)
  const clients = CLIENTS[ci]
  const res = useMemo(() => simulatePool({ clients, maxConnections: maxConn, pool, poolSize, cores }), [clients, maxConn, pool, poolSize, cores])
  const sweep = useMemo(
    () => ({
      direct: CLIENTS.map((c) => simulatePool({ clients: c, maxConnections: maxConn, pool: false, poolSize, cores }, 400)),
      pooled: CLIENTS.map((c) => simulatePool({ clients: c, maxConnections: maxConn, pool: true, poolSize, cores }, 400)),
    }),
    [maxConn, poolSize, cores],
  )
  const maxSeries = Math.max(1, ...res.series.map((x) => x.active + x.queue))
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-4 rounded-lg border border-line bg-surface-2/40 p-3">
        <Slider label="concurrent clients" value={ci} min={0} max={CLIENTS.length - 1} onChange={setCi} fmt={(i) => String(CLIENTS[i])} />
        <Slider label="max_connections" value={maxConn} min={20} max={500} step={10} onChange={setMaxConn} />
        <Slider label="DB CPU cores" value={cores} min={2} max={32} onChange={setCores} />
        <div className="flex flex-col gap-1">
          <span className="text-xs font-medium text-ink-3">Clients connect</span>
          <Segmented<string> label="Pooling" value={pool ? 'pool' : 'direct'} onChange={(v) => setPool(v === 'pool')} options={[{ value: 'direct', label: 'directly' }, { value: 'pool', label: 'through a pool' }]} />
        </div>
        {pool && <Slider label="pool size" value={poolSize} min={2} max={100} onChange={setPoolSize} />}
      </div>
      <div className="grid gap-3 lg:grid-cols-2">
        <Card title={`${clients} clients, ${pool ? `pool of ${Math.min(poolSize, maxConn)}` : 'one connection each'}`}>
          <div className="mb-3 flex flex-wrap items-end gap-3">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap gap-0.5" aria-hidden>
                {Array.from({ length: Math.min(clients, 200) }, (_, i) => {
                  const refused = !pool && i >= maxConn
                  return <span key={i} className={cx('inline-block h-2 w-2 rounded-full border', refused ? 'border-err bg-transparent' : 'border-e-gor bg-e-gor/60')} />
                })}
              </div>
              <p className="mt-1 text-[11px] text-ink-2">
                {clients} clients{clients > 200 ? ' (200 drawn)' : ''}: {pool ? `all share ${res.connections} pooled connections` : `● ${Math.min(clients, maxConn)} connected${clients > maxConn ? `, ○ ${clients - maxConn} refused` : ''}`}
              </p>
            </div>
            <span aria-hidden className="text-ink-3">→</span>
            {pool ? <span className="rounded border border-e-chan/60 px-1.5 py-0.5 text-[11px] text-e-chan">pool · avg queue {res.avgQueue}</span> : <span className="text-[11px] text-ink-3">no pool</span>}
            <span aria-hidden className="text-ink-3">→</span>
            <Cylinder label="postgres" sub={`${res.connections}/${maxConn} conns`} size={34} />
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            <Stat label="throughput" value={`${res.throughput.toLocaleString()} q/s`} />
            <Stat label="mean latency" value={`${res.meanLatency} ms`} />
            <Stat label="p95 latency" value={`${res.p95Latency} ms`} tone={res.p95Latency > 50 ? 'warn' : undefined} />
            <Stat label="refused connections" value={`${res.errors.toLocaleString()}/s`} tone={res.errors ? 'err' : 'ok'} />
            <Stat label="active queries (avg)" value={res.avgActive} sub={`${cores} cores`} tone={res.avgActive > cores * 2 ? 'warn' : undefined} />
            <Stat label="waiting in pool (avg)" value={pool ? res.avgQueue : '—'} />
          </div>
          {res.errors > 0 && (
            <pre className="mt-2 overflow-x-auto rounded-md border border-err/40 bg-err/5 px-2 py-1 font-mono text-xs text-err">FATAL:  sorry, too many clients already</pre>
          )}
          <div className="mt-2">
            <div className="text-[11px] text-ink-3">Over time: ▮ active queries in the database, ▨ requests waiting for a pooled connection</div>
            <svg viewBox={`0 0 ${res.series.length * 4} 40`} preserveAspectRatio="none" className="h-12 w-full" role="img" aria-label="Active queries and pool queue over time">
              {res.series.map((x, i) => {
                const a = (x.active / maxSeries) * 38
                const q = (x.queue / maxSeries) * 38
                return (
                  <g key={i}>
                    <rect x={i * 4} y={40 - a} width="3" height={a} fill="var(--e-db)" />
                    <rect x={i * 4} y={40 - a - q} width="3" height={q} fill="var(--warn)" fillOpacity="0.5" />
                  </g>
                )
              })}
            </svg>
          </div>
        </Card>
        <Card title="Throughput vs number of clients">
          <LineChart
            label="Throughput as clients grow: direct connections plateau then fall and get refused beyond max_connections; a pool keeps throughput at its peak"
            xs={CLIENTS}
            logX
            xFmt={(x) => String(x)}
            marker={clients}
            yLabel="queries/s"
            series={[
              { name: 'direct', color: 'var(--err)', points: sweep.direct.map((r) => r.throughput) },
              { name: 'pooled', color: 'var(--ok)', dash: '5 3', points: sweep.pooled.map((r) => r.throughput) },
            ]}
          />
          <ChartLegend items={[{ name: 'direct connections', color: 'var(--err)' }, { name: `pool of ${poolSize}`, color: 'var(--ok)', dash: true }]} />
          <p className="mt-2 text-xs text-ink-2">
            Past ~{cores * 2} active queries, more connections add contention, not throughput. Beyond max_connections, direct clients are refused. A pool sized near the hardware’s parallelism keeps the database efficient; the excess waits in the pool instead.
          </p>
        </Card>
      </div>
    </div>
  )
}

// ===========================================================================
// caching
// ===========================================================================
const RACE = [
  { r: 'GET product:7 → miss', w: '', cache: '(empty)', db: 'v1', note: 'Reader R misses the cache.' },
  { r: 'SELECT … → v1', w: '', cache: '(empty)', db: 'v1', note: 'R reads v1 from the database… and is then delayed (GC pause, slow network).' },
  { r: '(paused)', w: 'UPDATE … → v2', cache: '(empty)', db: 'v2', note: 'Writer W updates the database to v2.' },
  { r: '(paused)', w: 'DEL product:7', cache: '(empty)', db: 'v2', note: 'W invalidates the cache entry (there was none).' },
  { r: 'SET product:7 = v1', w: '', cache: 'v1 (stale!)', db: 'v2', note: 'R resumes and caches the OLD value it read.' },
  { r: '', w: '', cache: 'v1 (stale until TTL)', db: 'v2', note: 'Every reader now gets v1 until the TTL expires. Mitigations: short TTL as a safety net, versioned values (only overwrite with a newer version), delete again after a delay, or write-through from the writer.' },
]

export function CachingLab() {
  const [capacity, setCapacity] = useState(100)
  const [ttl, setTtl] = useState(200)
  const [strategy, setStrategy] = useState<Invalidation>('ttl')
  const [writePct, setWritePct] = useState(5)
  const res = useMemo(() => simulateCache({ capacity, ttl, strategy, writePct }), [capacity, ttl, strategy, writePct])
  const [herdN, setHerdN] = useState(50)
  const [dbLat, setDbLat] = useState(20)
  const [coalesce, setCoalesce] = useState(false)
  const h = useMemo(() => herd(herdN, dbLat, coalesce), [herdN, dbLat, coalesce])
  const race = useStepper(RACE.length, 1600)
  const rs = RACE[race.index]
  const endT = Math.max(...h.served.map((x) => x.t), 40) + 4
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-4 rounded-lg border border-line bg-surface-2/40 p-3">
        <Slider label="cache capacity (keys of 1,000)" value={capacity} min={10} max={1000} step={10} onChange={setCapacity} />
        <Slider label="TTL (ticks)" value={ttl} min={10} max={1000} step={10} onChange={setTtl} />
        <Slider label="writes" value={writePct} min={0} max={30} onChange={setWritePct} fmt={(v) => `${v}%`} />
        <div className="flex flex-col gap-1">
          <span className="text-xs font-medium text-ink-3">On write</span>
          <Segmented<Invalidation>
            label="Invalidation strategy"
            value={strategy}
            onChange={setStrategy}
            options={[
              { value: 'ttl', label: 'TTL only' },
              { value: 'delete', label: 'delete key' },
              { value: 'write-through', label: 'update cache' },
            ]}
          />
        </div>
      </div>
      <div className="grid gap-3 lg:grid-cols-2">
        <Card title="Cache-aside over 20,000 requests (Zipf-popular keys)">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Stat label="hit ratio" value={`${Math.round(res.hitRatio * 100)}%`} tone={res.hitRatio > 0.8 ? 'ok' : undefined} />
            <Stat label="DB reads" value={res.dbReads.toLocaleString()} sub={`of ${res.reads.toLocaleString()} reads`} />
            <Stat label="stale reads" value={`${((res.staleReads / Math.max(1, res.reads)) * 100).toFixed(1)}%`} tone={res.staleReads ? 'err' : 'ok'} />
            <Stat label="DB load saved" value={`${Math.round((1 - res.dbReads / Math.max(1, res.reads)) * 100)}%`} />
          </div>
          <LineChart
            label="Hit ratio and stale-read ratio over time"
            xs={res.series.map((_, i) => i + 1)}
            xFmt={(x) => (x % 10 === 0 ? `${x * 400}` : '')}
            yLabel="% of reads"
            height={130}
            series={[
              { name: 'hit', color: 'var(--ok)', points: res.series.map((x) => Math.round(x.hit * 100)) },
              { name: 'stale', color: 'var(--err)', dash: '4 3', points: res.series.map((x) => Math.round(x.stale * 100)) },
            ]}
          />
          <ChartLegend items={[{ name: 'hit ratio', color: 'var(--ok)' }, { name: 'stale reads', color: 'var(--err)', dash: true }]} />
          <p className="mt-2 text-xs text-ink-2">
            {strategy === 'ttl'
              ? 'TTL only: after an update, cached copies stay wrong until they expire. Longer TTL = more hits and more staleness.'
              : strategy === 'delete'
                ? 'Delete on write: the next read misses and loads the new value. (This sequential model has no races; see the race below.)'
                : 'Update on write: the writer puts the new value in the cache. Fresh and hot — but concurrent writers can still interleave.'}
          </p>
        </Card>
        <Card title="Thundering herd: a hot key expires">
          <div className="flex flex-wrap items-end gap-3">
            <Slider label="concurrent requests" value={herdN} min={5} max={200} step={5} onChange={setHerdN} />
            <Slider label="DB query time (ms)" value={dbLat} min={5} max={100} step={5} onChange={setDbLat} />
            <Button pressed={coalesce} onClick={() => setCoalesce(!coalesce)}>Request coalescing {coalesce ? 'ON' : 'OFF'}</Button>
          </div>
          <div className="mt-2 grid grid-cols-3 gap-2">
            <Stat label="DB queries" value={h.queries.length} tone={h.queries.length > 3 ? 'err' : 'ok'} />
            <Stat label="served from cache" value={h.served.filter((x) => x.via === 'cache').length} />
            <Stat label="waited for one query" value={h.served.filter((x) => x.via === 'wait').length} />
          </div>
          <svg viewBox={`0 0 ${endT * 5} 60`} className="mt-2 h-20 w-full" preserveAspectRatio="none" role="img" aria-label={`${h.queries.length} database queries for ${herdN} requests`}>
            {h.arrivals.map((t, i) => (
              <line key={'a' + i} x1={t * 5} x2={t * 5} y1={0} y2={8} stroke="var(--e-req)" strokeWidth="1.5" />
            ))}
            {h.queries.slice(0, 60).map((q, i) => (
              <rect key={'q' + i} x={q.start * 5} y={12 + (i % 12) * 4} width={(q.end - q.start) * 5} height={3} fill="var(--e-db)" />
            ))}
          </svg>
          <p className="text-[11px] text-ink-3">Top ticks: request arrivals over 40 ms. Bars: database queries in flight (each bar one query).</p>
          <p className="mt-1 text-xs text-ink-2">{coalesce ? 'One request loads the value; the others wait for its result (Go: a singleflight-style group). The database sees one query.' : 'Every request that arrives before the first query finishes also misses and queries the database: load spikes exactly when the key is hottest.'}</p>
        </Card>
      </div>
      <Card title="Race: delete-on-write can still cache stale data">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <StepControls s={race} label="Cache race steps" />
        </div>
        <div className="mt-2 grid gap-2 sm:grid-cols-4">
          {[
            { h: 'Reader R', v: rs.r },
            { h: 'Writer W', v: rs.w },
            { h: 'Cache', v: rs.cache },
            { h: 'Database', v: rs.db },
          ].map((c) => (
            <div key={c.h} className={cx('rounded-md border p-2', c.h === 'Cache' && rs.cache.includes('stale') ? 'border-err/60 bg-err/5' : 'border-line')}>
              <div className="text-[11px] font-semibold uppercase tracking-wide text-ink-3">{c.h}</div>
              <div className="font-mono text-xs text-ink" style={noLig}>{c.v || '—'}</div>
            </div>
          ))}
        </div>
        <p className="mt-2 text-sm text-ink-2" aria-live="polite">
          <Md text={rs.note} />
        </p>
      </Card>
    </div>
  )
}
