/**
 * DbViz — database/sql connection pool and transactions.
 * Conceptual, deterministic (seeded) simulation, labeled as such.
 */
import { useMemo, useState } from 'react'
import type { DbVizProps } from '../types/viz.ts'
import { Legend, StepControls, VizFrame, useStepper } from './kit.tsx'
import { AnimatedNumber, MotionSvg } from './motion.tsx'
import { Button, GoCode, ModelNote, PanelTitle, Segmented, Status, cx, inputCls, rng, noLig } from './b/ui.tsx'

// ---------------------------------------------------------------------------
// Pool simulation
// ---------------------------------------------------------------------------
type GState = 'think' | 'wait' | 'query'
interface G { id: number; state: GState; left: number; waited: number; conn: number | null }
interface Conn { id: number; owner: number | null }
interface Snap {
  t: number
  gs: G[]
  conns: Conn[]
  queue: number[]
  stats: { open: number; inUse: number; idle: number; waitCount: number; waitTicks: number; maxIdleClosed: number; queries: number }
  events: string[]
}
interface Params { G: number; maxOpen: number; maxIdle: number; dur: number; seed: number }
const TICKS = 60
const MS_PER_TICK = 10

function simulate(p: Params): Snap[] {
  const r = rng(p.seed)
  // SetMaxOpenConns lowers maxIdle if it would exceed maxOpen (real behavior).
  const maxIdle = p.maxOpen > 0 ? Math.min(p.maxIdle, p.maxOpen) : p.maxIdle
  const gs: G[] = Array.from({ length: p.G }, (_, i) => ({ id: i + 1, state: 'think', left: 1 + Math.floor(r() * 4), waited: 0, conn: null }))
  let conns: Conn[] = []
  let nextConn = 1
  const queue: number[] = []
  const st = { waitCount: 0, waitTicks: 0, maxIdleClosed: 0, queries: 0 }
  const snaps: Snap[] = []
  const snap = (t: number, events: string[]) => {
    const inUse = conns.filter((c) => c.owner !== null).length
    snaps.push({
      t,
      gs: gs.map((g) => ({ ...g })),
      conns: conns.map((c) => ({ ...c })),
      queue: [...queue],
      stats: { open: conns.length, inUse, idle: conns.length - inUse, ...st },
      events,
    })
  }
  const qdur = () => p.dur + Math.floor(r() * 2)
  snap(0, ['Program starts; the pool has no connections yet (sql.Open does not dial).'])
  for (let t = 1; t <= TICKS; t++) {
    const ev: string[] = []
    // 1. queries progress and release connections
    for (const g of gs) {
      if (g.state !== 'query') continue
      g.left--
      if (g.left > 0) continue
      const c = conns.find((x) => x.id === g.conn)!
      st.queries++
      g.state = 'think'
      g.left = 2 + Math.floor(r() * 5)
      g.conn = null
      if (queue.length) {
        const wid = queue.shift()
        const w = gs.find((x) => x.id === wid)!
        c.owner = w.id
        w.state = 'query'
        w.conn = c.id
        w.left = qdur()
        st.waitTicks += w.waited
        ev.push(`g${g.id} done; c${c.id} handed straight to waiting g${w.id} (waited ${w.waited * MS_PER_TICK} ms)`)
        w.waited = 0
      } else if (conns.filter((x) => x.owner === null).length < maxIdle) {
        c.owner = null
        ev.push(`g${g.id} done; c${c.id} returned to the idle pool`)
      } else {
        conns = conns.filter((x) => x !== c)
        st.maxIdleClosed++
        ev.push(`g${g.id} done; c${c.id} closed (idle pool already holds ${maxIdle})`)
      }
    }
    // 2. thinking goroutines issue a query
    for (const g of gs) {
      if (g.state !== 'think') continue
      g.left--
      if (g.left > 0) continue
      const idle = conns.find((x) => x.owner === null)
      if (idle) {
        idle.owner = g.id
        g.state = 'query'
        g.conn = idle.id
        g.left = qdur()
        ev.push(`g${g.id} reuses idle c${idle.id}`)
      } else if (p.maxOpen === 0 || conns.length < p.maxOpen) {
        const c = { id: nextConn++, owner: g.id }
        conns.push(c)
        g.state = 'query'
        g.conn = c.id
        g.left = qdur() + 1 // dialing costs a little
        ev.push(`g${g.id} opens new c${c.id} (dial)`)
      } else {
        g.state = 'wait'
        g.waited = 0
        queue.push(g.id)
        st.waitCount++
        ev.push(`g${g.id} blocks: all ${p.maxOpen} connections busy`)
      }
    }
    for (const g of gs) if (g.state === 'wait') g.waited++
    snap(t, ev)
  }
  return snaps
}

function Cylinder({ label, sub, state }: { label: string; sub: string; state: 'busy' | 'idle' | 'closed' | 'pinned' }) {
  const stroke = state === 'closed' ? 'var(--line)' : 'var(--e-db)'
  const fill = state === 'busy' || state === 'pinned' ? 'var(--e-db)' : 'var(--surface)'
  return (
    <div className="flex w-[68px] flex-col items-center text-center" aria-label={`${label}: ${sub}`}>
      <svg width="44" height="50" viewBox="0 0 44 50" aria-hidden>
        <path className="motion-paint" d="M3 9v32c0 4.4 8.5 7 19 7s19-2.6 19-7V9" fill={fill} fillOpacity={state === 'busy' || state === 'pinned' ? 0.25 : 1} stroke={stroke} strokeWidth="2" strokeDasharray={state === 'closed' ? '4 3' : undefined} />
        <ellipse cx="22" cy="9" rx="19" ry="7" fill="var(--surface)" stroke={stroke} strokeWidth="2" strokeDasharray={state === 'closed' ? '4 3' : undefined} />
        {state === 'pinned' && <path d="M15 26h14v12H15z M18 26v-4a4 4 0 0 1 8 0v4" fill="none" stroke="var(--e-lock)" strokeWidth="2" />}
      </svg>
      <span className="font-mono text-xs font-semibold text-ink">{label}</span>
      <span className={cx('text-[10px] leading-tight', state === 'busy' || state === 'pinned' ? 'text-e-db' : 'text-ink-3')}>{sub}</span>
    </div>
  )
}

function Slider({ label, value, min, max, onChange, fmt }: { label: string; value: number; min: number; max: number; onChange: (n: number) => void; fmt?: (n: number) => string }) {
  return (
    <label className="flex min-w-[9rem] flex-1 flex-col gap-1 text-xs text-ink-3">
      <span className="flex justify-between gap-2">
        <span className="font-medium">{label}</span>
        <span className="font-mono text-ink">{fmt ? fmt(value) : value}</span>
      </span>
      <input type="range" min={min} max={max} value={value} onChange={(e) => onChange(Number(e.target.value))} className="accent-[var(--accent)]" />
    </label>
  )
}

function PoolSim({ initialMaxOpen }: { initialMaxOpen: number }) {
  const [G, setG] = useState(6)
  const [maxOpen, setMaxOpen] = useState(initialMaxOpen)
  const [maxIdle, setMaxIdle] = useState(2)
  const [dur, setDur] = useState(4)
  const [seed, setSeed] = useState(7)
  const snaps = useMemo(() => simulate({ G, maxOpen, maxIdle, dur, seed }), [G, maxOpen, maxIdle, dur, seed])
  const s = useStepper(snaps.length, 450)
  const cur = snaps[Math.min(s.index, snaps.length - 1)]
  const effIdle = maxOpen > 0 ? Math.min(maxIdle, maxOpen) : maxIdle
  const reset = <T,>(f: (v: T) => void) => (v: T) => {
    f(v)
    s.reset()
  }

  const code = `db, err := sql.Open("pgx", dsn) // no connection yet
if err != nil { log.Fatal(err) }
db.SetMaxOpenConns(${maxOpen})${maxOpen === 0 ? ' // 0 = unlimited (default)' : ''}
db.SetMaxIdleConns(${maxIdle})${maxIdle === 2 ? ' // 2 is the default' : ''}

for i := 0; i < ${G}; i++ {
	go func() {
		for {
			doWork() // no connection held here
			var n int
			// blocks while all connections are busy
			err := db.QueryRowContext(ctx, "SELECT 1").Scan(&n)
			_ = err // Scan returns the conn to the pool
		}
	}()
}
s := db.Stats() // OpenConnections, InUse, Idle, WaitCount, WaitDuration, MaxIdleClosed`

  const any = (st: GState) => cur.gs.some((g) => g.state === st)
  const hl = [...(any('think') ? [9] : []), ...(any('wait') || any('query') ? [12] : [])]
  const maxBar = Math.max(1, ...snaps.map((x) => x.stats.inUse + x.queue.length))

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-4 rounded-lg border border-line bg-surface-2/40 p-3">
        <Slider label="goroutines" value={G} min={1} max={12} onChange={reset(setG)} />
        <Slider label="SetMaxOpenConns" value={maxOpen} min={0} max={8} onChange={reset(setMaxOpen)} fmt={(n) => (n === 0 ? '0 (unlimited)' : String(n))} />
        <Slider label="SetMaxIdleConns" value={maxIdle} min={0} max={8} onChange={reset(setMaxIdle)} fmt={(n) => (n !== effIdle ? `${n} → ${effIdle}` : String(n))} />
        <Slider label="query duration" value={dur} min={1} max={10} onChange={reset(setDur)} fmt={(n) => `~${n * MS_PER_TICK} ms`} />
        <label className="flex flex-col gap-1 text-xs font-medium text-ink-3">
          seed
          <span className="flex gap-1">
            <input type="number" value={seed} onChange={(e) => reset(setSeed)(Number(e.target.value) || 0)} className={cx(inputCls, 'w-20')} />
            <Button onClick={() => reset(setSeed)((seed * 7919 + 13) % 1000)} title="New deterministic seed">↻</Button>
          </span>
        </label>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <StepControls s={s} label="Pool simulation" />
        <span className="font-mono text-xs text-ink-3">t = {cur.t * MS_PER_TICK} ms</span>
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-3">
          <div>
            <PanelTitle>Goroutines</PanelTitle>
            <ul className="space-y-1">
              {cur.gs.map((g) => (
                <li key={g.id} className="flex items-center gap-2">
                  <span className="relative flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-e-gor/15 font-mono text-[10px] font-semibold text-e-gor ring-1 ring-e-gor/60">g{g.id}</span>
                  <span className="h-px w-3 bg-e-gor/50" aria-hidden />
                  <span
                    className={cx(
                      'flex min-w-0 flex-1 items-center justify-between gap-2 rounded-md border px-2 py-0.5 font-mono text-xs transition-colors duration-200',
                      g.state === 'query' && 'border-e-db/50 bg-e-db/10 text-ink',
                      g.state === 'wait' && 'border-warn/60 bg-warn/10 text-ink',
                      g.state === 'think' && 'border-line text-ink-3',
                    )}
                  >
                    <span className="truncate">
                      {g.state === 'query' ? `▶ querying on c${g.conn}` : g.state === 'wait' ? `⏳ waiting for a conn` : '… working (no conn)'}
                    </span>
                    <span className="shrink-0 text-ink-3">{g.state === 'query' ? `${g.left * MS_PER_TICK} ms left` : g.state === 'wait' ? `${g.waited * MS_PER_TICK} ms` : ''}</span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <PanelTitle>Wait queue ({cur.queue.length})</PanelTitle>
            <div className="flex min-h-8 flex-wrap gap-1.5 rounded-md border border-dashed border-line p-1.5">
              {cur.queue.length === 0 && <span className="text-xs text-ink-3">nobody waiting</span>}
              {cur.queue.map((id, i) => (
                <span key={id} className="motion-pop rounded-full border border-warn/60 bg-warn/10 px-2 font-mono text-xs text-ink">
                  {i + 1}. g{id}
                </span>
              ))}
            </div>
          </div>
        </div>

        <div className="min-w-0 space-y-3">
          <div>
            <PanelTitle>*sql.DB pool</PanelTitle>
            <div className="flex flex-wrap gap-2">
              {cur.conns.map((c) => (
                <Cylinder key={c.id} label={`c${c.id}`} sub={c.owner !== null ? `in use · g${c.owner}` : 'idle'} state={c.owner !== null ? 'busy' : 'idle'} />
              ))}
              {maxOpen > 0 && Array.from({ length: Math.max(0, maxOpen - cur.conns.length) }, (_, i) => <Cylinder key={'x' + i} label="—" sub="not open" state="closed" />)}
            </div>
          </div>
          <dl className="grid grid-cols-2 gap-x-3 gap-y-1 rounded-lg border border-line p-3 font-mono text-xs sm:grid-cols-3">
            {[
              ['OpenConnections', cur.stats.open],
              ['InUse', cur.stats.inUse],
              ['Idle', cur.stats.idle],
              ['WaitCount', cur.stats.waitCount],
              ['WaitDuration', `${cur.stats.waitTicks * MS_PER_TICK} ms`],
              ['MaxIdleClosed', cur.stats.maxIdleClosed],
            ].map(([k, v]) => (
              <div key={k as string} className="min-w-0">
                <dt className="truncate text-[10px] text-ink-3">{k}</dt>
                <dd className="text-ink">{typeof v === 'number' ? <AnimatedNumber value={v} duration={200} /> : v}</dd>
              </div>
            ))}
          </dl>
          <div>
            <PanelTitle>Over time: in use ▮ and waiting ▨</PanelTitle>
            <svg viewBox={`0 0 ${snaps.length * 5} 40`} className="h-12 w-full" preserveAspectRatio="none" role="img" aria-label={`Chart of connections in use and goroutines waiting over ${TICKS} ticks`}>
              {snaps.map((x, i) => {
                const u = (x.stats.inUse / maxBar) * 38
                const w = (x.queue.length / maxBar) * 38
                return (
                  <g key={i} opacity={i <= s.index ? 1 : 0.2} className="motion-paint">
                    <rect x={i * 5} y={40 - u} width="4" height={u} fill="var(--e-db)" />
                    <rect x={i * 5} y={40 - u - w} width="4" height={w} fill="var(--warn)" fillOpacity="0.55" />
                  </g>
                )
              })}
              <MotionSvg as="rect" duration={200} x={s.index * 5} y="0" width="4.5" height="40" fill="none" stroke="var(--accent)" strokeWidth="1" />
            </svg>
          </div>
          {cur.events.length > 0 && (
            <ul className="space-y-0.5 text-xs text-ink-2" aria-live="polite">
              {cur.events.slice(0, 4).map((e, i) => <li key={i}>• {e}</li>)}
            </ul>
          )}
        </div>
      </div>
      <GoCode code={code} hl={hl} label="Go" />
    </div>
  )
}

// ---------------------------------------------------------------------------
// Transaction scenario
// ---------------------------------------------------------------------------
type Phase = 'idle' | 'begun' | 'debited' | 'credited' | 'committed' | 'rolledback' | 'failed'
const TX_CODE = `func transfer(ctx context.Context, db *sql.DB, amt int) error {
	tx, err := db.BeginTx(ctx, nil) // pins one connection
	if err != nil {
		return err
	}
	defer tx.Rollback() // undo unless committed; no-op after Commit
	if _, err := tx.ExecContext(ctx,
		"UPDATE accounts SET balance = balance - $1 WHERE name = 'alice'", amt); err != nil {
		return err // deferred Rollback runs
	}
	if _, err := tx.ExecContext(ctx,
		"UPDATE accounts SET balance = balance + $1 WHERE name = 'bob'", amt); err != nil {
		return err // deferred Rollback runs
	}
	return tx.Commit()
}`

function TxSim() {
  const AMT = 30
  const START = { alice: 100, bob: 50 }
  const [phase, setPhase] = useState<Phase>('idle')
  const [committed, setCommitted] = useState(START)
  const [txView, setTxView] = useState(START)
  const [inject, setInject] = useState(false)
  const [otherRead, setOtherRead] = useState<{ alice: number; bob: number } | null>(null)
  const [log, setLog] = useState<string[]>([])
  const add = (s: string) => setLog((l) => [...l, s])

  const open = phase === 'begun' || phase === 'debited' || phase === 'credited'
  const hl =
    phase === 'idle' ? [] : phase === 'begun' ? [2, 6] : phase === 'debited' ? [7, 8] : phase === 'credited' ? [11, 12] : phase === 'committed' ? [15] : phase === 'failed' ? [12, 13, 6] : [6]

  function begin() {
    setTxView(committed)
    setPhase('begun')
    setOtherRead(null)
    setLog(['BEGIN — tx pinned to c1; defer tx.Rollback() registered'])
  }
  function debit() {
    setTxView((v) => ({ ...v, alice: v.alice - AMT }))
    setPhase('debited')
    add(`UPDATE alice −${AMT} (visible only inside the tx)`)
  }
  function credit() {
    if (inject) {
      setPhase('failed')
      setTxView(committed)
      add('UPDATE bob → error (injected) → return err → deferred tx.Rollback() → ROLLBACK')
      return
    }
    setTxView((v) => ({ ...v, bob: v.bob + AMT }))
    setPhase('credited')
    add(`UPDATE bob +${AMT} (visible only inside the tx)`)
  }
  function commit() {
    setCommitted(txView)
    setPhase('committed')
    add('COMMIT — changes now visible to every connection; c1 back to the pool; deferred Rollback returns sql.ErrTxDone (ignored)')
  }
  function rollback() {
    setTxView(committed)
    setPhase('rolledback')
    add('ROLLBACK — all changes in the tx discarded; c1 back to the pool')
  }
  function readOther() {
    setOtherRead(committed)
    add(`another goroutine: SELECT via c2 → alice ${committed.alice}, bob ${committed.bob} (committed data only)`)
  }
  function reset() {
    setPhase('idle')
    setCommitted(START)
    setTxView(START)
    setOtherRead(null)
    setLog([])
  }

  const Table = ({ title, v, note, hi }: { title: string; v: { alice: number; bob: number }; note: string; hi?: boolean }) => (
    <div className={cx('min-w-0 rounded-lg border p-3', hi ? 'border-e-db/60' : 'border-line')}>
      <div className="text-xs font-semibold text-ink">{title}</div>
      <div className="mb-2 text-[11px] text-ink-3">{note}</div>
      <table className="w-full font-mono text-xs">
        <thead className="text-ink-3"><tr><th className="text-left font-medium">name</th><th className="text-right font-medium">balance</th></tr></thead>
        <tbody>
          {(['alice', 'bob'] as const).map((k) => (
            <tr key={k} className="border-t border-line">
              <td className="py-0.5 text-ink">{k}</td>
              <td className={cx('py-0.5 text-right', v[k] !== committed[k] ? 'font-semibold text-warn' : 'text-ink')}>
                {v[k]}{v[k] !== committed[k] && <span className="ml-1 text-[10px]">(uncommitted)</span>}
              </td>
            </tr>
          ))}
          <tr className="border-t border-line text-ink-3"><td className="py-0.5">total</td><td className="py-0.5 text-right">{v.alice + v.bob}</td></tr>
        </tbody>
      </table>
    </div>
  )

  const done = phase === 'committed' || phase === 'rolledback' || phase === 'failed'
  return (
    <div className="space-y-4">
      <p className="text-sm text-ink-2">Transfer {AMT} from alice to bob. Drive each statement yourself, then COMMIT or ROLLBACK — or inject an error.</p>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="primary" onClick={begin} disabled={open}>1. BeginTx</Button>
        <Button onClick={debit} disabled={phase !== 'begun'}>2. debit alice</Button>
        <Button onClick={credit} disabled={phase !== 'debited'}>3. credit bob</Button>
        <Button onClick={commit} disabled={!open}>COMMIT</Button>
        <Button variant="danger" onClick={rollback} disabled={!open}>ROLLBACK</Button>
        <label className="ml-1 flex items-center gap-1.5 text-sm text-ink-2">
          <input type="checkbox" checked={inject} onChange={(e) => setInject(e.target.checked)} className="accent-[var(--accent)]" /> inject error at step 3
        </label>
        <Button variant="ghost" onClick={reset}>⟲ reset</Button>
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-3">
          <div className="flex flex-wrap items-end gap-3">
            <Cylinder label="c1" sub={open ? 'pinned to tx' : 'idle'} state={open ? 'pinned' : 'idle'} />
            <Cylinder label="c2" sub={otherRead ? 'used by other goroutine' : 'idle'} state="idle" />
            <p className="min-w-0 flex-1 text-xs text-ink-2">
              {open
                ? 'Every tx.Exec/tx.Query runs on c1 — the same connection — until Commit or Rollback. Other goroutines use other connections.'
                : 'No transaction open: connections sit idle in the pool.'}
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Table title="Seen inside the tx (c1)" v={open ? txView : committed} note={open ? 'includes its own uncommitted writes' : 'no tx open'} hi={open} />
            <Table title="Seen by other connections" v={committed} note="committed data only (typical READ COMMITTED)" />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button onClick={readOther}>SELECT from another goroutine</Button>
            {otherRead && <span className="font-mono text-xs text-ink-2">→ alice {otherRead.alice}, bob {otherRead.bob}</span>}
          </div>
          {phase === 'committed' && <Status kind="ok">Committed: both updates became visible together (atomically). The deferred <code className="font-mono">tx.Rollback()</code> now returns <code className="font-mono">sql.ErrTxDone</code>, which is ignored.</Status>}
          {phase === 'rolledback' && <Status kind="warn">Rolled back: nobody else ever saw alice’s debit. Balances are unchanged.</Status>}
          {phase === 'failed' && <Status kind="err">Step 3 failed, the function returned the error, and the deferred <code className="font-mono">tx.Rollback()</code> undid the debit. Without that defer the tx (and c1) would stay open.</Status>}
          {log.length > 0 && (
            <ol className="space-y-0.5 font-mono text-[11px] text-ink-2" aria-live="polite">
              {log.map((l, i) => <li key={i}>{i + 1}. {l}</li>)}
            </ol>
          )}
          {done && <p className="text-xs text-ink-3">Press 1. BeginTx to run it again.</p>}
        </div>
        <GoCode code={TX_CODE} hl={hl} label="Go — transfer with a transaction" className="self-start" />
      </div>
    </div>
  )
}

export default function DbViz({ maxOpen = 3, scenario = 'pool' }: DbVizProps) {
  const [sc, setSc] = useState<'pool' | 'transaction'>(scenario)
  return (
    <VizFrame
      title={sc === 'pool' ? 'database/sql connection pool' : 'database/sql transactions'}
      fidelity="model"
      fidelityNote="Deterministic simulation of database/sql behavior. Timings are illustrative; no real database is involved."
      toolbar={<Segmented label="Scenario" value={sc} onChange={setSc} options={[{ value: 'pool', label: 'pool' }, { value: 'transaction', label: 'transaction' }]} />}
    >
      <div className="space-y-4" style={noLig}>
        {sc === 'pool' ? <PoolSim initialMaxOpen={maxOpen} /> : <TxSim />}
        <Legend items={[{ entity: 'gor', label: 'goroutine', shape: '●─' }, { entity: 'db', label: 'connection (filled = in use)', shape: '⛁' }, { entity: 'lock', label: 'pinned to a tx', shape: '▣' }]} />
        <ModelNote>
          <p><b>Real behavior modeled:</b> <code>*sql.DB</code> is a pool, safe for concurrent use. <code>sql.Open</code> does not connect; connections are dialed on demand. With <code>SetMaxOpenConns(n)</code> (0 = unlimited, the default) a query blocks until a connection frees up; a released connection is handed to a waiter, kept idle (up to <code>SetMaxIdleConns</code>, default 2, never above max open) or closed. <code>db.Stats()</code> reports the counters shown. Rows/Row must be closed/scanned to release the connection.</p>
          <p><b>Transactions:</b> a <code>*sql.Tx</code> holds one connection from <code>BeginTx</code> until <code>Commit</code>/<code>Rollback</code>; <code>defer tx.Rollback()</code> is the standard safety net. What other connections see before commit depends on the database’s isolation level (READ COMMITTED shown).</p>
          <p><b>Simplified:</b> time moves in 10 ms ticks with seeded randomness; waiters are served first-come-first-served here (the real order is not guaranteed); idle-connection lifetimes and timeouts are omitted.</p>
        </ModelNote>
      </div>
    </VizFrame>
  )
}
