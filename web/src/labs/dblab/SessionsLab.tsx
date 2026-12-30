/**
 * Side-by-side SQL session consoles over one teaching engine, with guided steps
 * and internals views (row versions, locks / waits-for graph, plans, indexes).
 */
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { StepControls, useStepper } from '../../viz/kit.tsx'
import { Button, Segmented, cx, inputCls, noLig } from '../../viz/b/ui.tsx'
import { Database, fmtValue, planText, resultText, FROZEN_XID, type Entry, type IsoLevel, type PlanNode, type Tuple } from './engine.ts'
import { startIndex, type Step } from './scenarios.ts'
import { AnimatedNumber, StepTransition, useStepDirection } from '../../viz/motion.tsx'
import { BTreeSvg, Card, Flash, Md } from './ui.tsx'

export interface LogEntry extends Entry {
  id: number
  step?: number
}
type Action = ({ kind: 'sql'; session: string; sql: string } | { kind: 'iso'; session: string; level: IsoLevel } | { kind: 'order'; order: number }) & { at: number }
type Tab = 'heap' | 'locks' | 'plan' | 'indexes'

/** Rebuild the engine state deterministically: guided steps before `index`, then the user's own actions. */
function replay(makeDb: () => Database, steps: Step[], index: number, actions: Action[]): { db: Database; log: LogEntry[] } {
  const db = makeDb()
  const log: LogEntry[] = []
  for (let i = 0; i < index && i < steps.length; i++) for (const e of db.run(steps[i].session, steps[i].sql)) log.push({ ...e, id: log.length, step: i })
  for (const a of actions) {
    if (a.kind === 'sql') for (const e of db.run(a.session, a.sql)) log.push({ ...e, id: log.length })
    else if (a.kind === 'iso') db.session(a.session).defaultIso = a.level
    else db.rebuildIndexes(a.order)
  }
  return { db, log }
}

const NO_STEPS: Step[] = []

export function SessionsLab({
  steps = NO_STEPS,
  sessions,
  makeDb,
  heap,
  defaultTab = 'heap',
  consoleMode = false,
  initialStep,
}: {
  initialStep?: number
  steps?: Step[]
  sessions: string[]
  makeDb: () => Database
  heap?: string
  defaultTab?: Tab
  consoleMode?: boolean
}) {
  const s = useStepper(steps.length + 1, 2200)
  // DbLabVizProps.initialStep: open with the first N guided steps already run (once, on mount).
  const start = startIndex(initialStep, steps.length)
  const [started, setStarted] = useState(false)
  useEffect(() => {
    if (started) return
    setStarted(true)
    if (start > 0) s.setIndex(start)
  }, [started, start, s])
  const [allActions, setActions] = useState<Action[]>([])
  const [tabPick, setTab] = useState<Tab | null>(null)
  const tab = tabPick ?? defaultTab
  // the user's own statements belong to the current guided position; moving the stepper sets them aside
  const actions = useMemo(() => allActions.filter((a) => a.at === s.index), [allActions, s.index])
  const { db, log } = useMemo(() => replay(makeDb, steps, s.index, actions), [makeDb, steps, s.index, actions])
  const lastStep = s.index - 1
  const next = steps[s.index]
  const prev = steps[lastStep]
  const latestPlan = [...log].reverse().find((e) => e.res.plan)
  const add = (a: Action) => setActions((xs) => [...xs.filter((x) => x.at === a.at), a])
  const runSql = (session: string, sql: string) => add({ kind: 'sql', session, sql, at: s.index })

  const dir = useStepDirection(s.index)
  const cols = sessions.length >= 3 ? 'md:grid-cols-2 xl:grid-cols-3' : sessions.length === 2 ? 'md:grid-cols-2' : ''

  return (
    <div className="space-y-4">
      {steps.length > 0 && (
        <div className="rounded-lg border border-line bg-surface-2/40 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <StepControls s={s} label="Guided steps" />
            <span className="text-xs text-ink-3">Steps run in the session named on each step. Your own statements are kept until you move the stepper.</span>
          </div>
          <div className="mt-2 grid gap-2 md:grid-cols-2">
            <StepTransition stepKey={s.index} direction={dir} className="min-w-0 rounded-md border border-line bg-surface p-2">
              <div aria-live="polite">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-ink-3">Just ran {prev ? `(statement ${lastStep + 1})` : ''}</div>
              {prev ? (
                <>
                  <code className="block truncate font-mono text-xs text-ink" style={noLig} title={prev.sql}>
                    <span className="mr-1 rounded bg-e-db/15 px-1 font-semibold text-e-db">{prev.session}</span>
                    {prev.sql}
                  </code>
                  {prev.note && (
                    <p className="mt-1 text-sm text-ink-2">
                      <Md text={prev.note} />
                    </p>
                  )}
                </>
              ) : (
                <p className="text-sm text-ink-3">Nothing yet. Press ▶| (or → with the controls focused) to run statement 1.</p>
              )}
              </div>
            </StepTransition>
            <StepTransition stepKey={s.index} direction={dir} className="min-w-0 rounded-md border border-dashed border-line p-2">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-ink-3">Next {next ? `(statement ${s.index + 1} of ${steps.length})` : ''}</div>
              {next ? (
                <code className="block break-words font-mono text-xs text-ink-2" style={noLig}>
                  <span className="mr-1 rounded bg-e-db/15 px-1 font-semibold text-e-db">{next.session}</span>
                  {next.sql}
                </code>
              ) : (
                <p className="text-sm text-ink-3">Scenario complete. Keep experimenting in the consoles, or reset (⟲).</p>
              )}
            </StepTransition>
          </div>
        </div>
      )}

      <div className={cx('grid gap-3', cols)}>
        {sessions.map((name) => (
          <SessionConsole
            key={name}
            name={name}
            db={db}
            entries={log.filter((e) => e.session === name)}
            highlightStep={lastStep}
            nextHere={next?.session === name ? next.sql : undefined}
            onRun={(sql) => runSql(name, sql)}
            onIso={consoleMode ? (level) => add({ kind: 'iso', session: name, level, at: s.index }) : undefined}
          />
        ))}
      </div>

      <div className="rounded-lg border border-line">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-surface-2/40 px-3 py-2">
          <span className="text-xs font-semibold uppercase tracking-wide text-ink-3">Inside the engine</span>
          <Segmented<Tab>
            label="Internals view"
            value={tab}
            onChange={setTab}
            options={[
              { value: 'heap', label: 'Row versions' },
              { value: 'locks', label: 'Locks & waits' },
              { value: 'plan', label: 'Plan' },
              { value: 'indexes', label: 'Indexes' },
            ]}
          />
        </div>
        <div className="p-3">
          {tab === 'heap' && <HeapView db={db} sessions={sessions} initial={heap} />}
          {tab === 'locks' && <LocksView db={db} sessions={sessions} log={log} />}
          {tab === 'plan' && (latestPlan ? <PlanView entry={latestPlan} /> : <p className="text-sm text-ink-3">Run an <code className="font-mono">EXPLAIN</code> or <code className="font-mono">EXPLAIN ANALYZE SELECT …</code> to see its plan tree here.</p>)}
          {tab === 'indexes' && <IndexesView db={db} onOrder={consoleMode ? (o) => add({ kind: 'order', order: o, at: s.index }) : undefined} />}
        </div>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// console
// ---------------------------------------------------------------------------
function stateBadge(st: ReturnType<Database['sessionState']>) {
  switch (st.state) {
    case 'idle':
      return { icon: '○', text: 'idle', cls: 'border-line text-ink-3' }
    case 'active':
      return { icon: '●', text: 'in transaction', cls: 'border-e-db/50 text-e-db' }
    case 'failed':
      return { icon: '✕', text: 'transaction aborted', cls: 'border-err/50 text-err' }
    case 'waiting':
      return { icon: '⏳', text: `waiting for xid ${st.waitingFor}`, cls: 'border-warn/60 text-warn' }
  }
}

function SessionConsole({ name, db, entries, highlightStep, nextHere, onRun, onIso }: { name: string; db: Database; entries: LogEntry[]; highlightStep: number; nextHere?: string; onRun: (sql: string) => void; onIso?: (l: IsoLevel) => void }) {
  const [text, setText] = useState('')
  const st = db.sessionState(name)
  const sess = db.session(name)
  const badge = stateBadge(st)
  const scroller = useRef<HTMLDivElement>(null)
  const inputId = useId()
  useEffect(() => {
    const el = scroller.current
    if (el) el.scrollTop = el.scrollHeight
  }, [entries.length])
  const prompt = `postgres=${st.state === 'failed' ? '!' : st.state === 'active' || (st.state === 'waiting' && sess.tx?.explicit) ? '*' : ''}#`
  const submit = () => {
    if (!text.trim() || st.state === 'waiting') return
    onRun(text)
    setText('')
  }
  return (
    <section className="flex min-w-0 flex-col rounded-lg border border-line bg-surface" aria-label={`Session ${name}`}>
      <header className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-line px-3 py-2">
        <span className="flex h-6 w-6 items-center justify-center rounded-md bg-e-db/15 font-mono text-sm font-bold text-e-db">{name}</span>
        <span className="font-mono text-[11px] text-ink-3">pid {sess.pid}</span>
        <span className={cx('inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium transition-colors duration-300', badge.cls, st.state === 'waiting' && 'motion-pulse')}>
          <span aria-hidden>{badge.icon}</span>
          {badge.text}
        </span>
        {st.state !== 'idle' && (
          <span className="font-mono text-[11px] text-ink-2">
            {st.xid ? `xid ${st.xid}` : 'no xid yet'} · {st.iso}
          </span>
        )}
        {onIso && st.state === 'idle' && (
          <label className="ml-auto flex items-center gap-1 text-[11px] text-ink-3">
            default level
            <select value={sess.defaultIso} onChange={(e) => onIso(e.target.value as IsoLevel)} className="rounded border border-line bg-surface px-1 py-0.5 text-[11px] text-ink">
              {(['read committed', 'repeatable read', 'serializable', 'read uncommitted'] as IsoLevel[]).map((l) => (
                <option key={l} value={l}>
                  {l}
                </option>
              ))}
            </select>
          </label>
        )}
      </header>
      {st.snapshot && (
        <div className="border-b border-line px-3 py-1 font-mono text-[11px] text-ink-2" style={noLig}>
          snapshot: xmin {st.snapshot.xmin} · xmax {st.snapshot.xmax} · in-progress [{st.snapshot.xip.join(', ')}]
        </div>
      )}
      <div ref={scroller} className="max-h-72 min-h-28 flex-1 overflow-y-auto px-3 py-2 font-mono text-xs" style={noLig} tabIndex={0} aria-label={`Session ${name} output`}>
        {entries.length === 0 && <p className="font-sans text-ink-3">No statements yet.</p>}
        {entries.map((e) => {
          const hot = e.step !== undefined && e.step === highlightStep
          return (
            <div key={e.id} className={cx('motion-step-in mb-2 rounded px-1 transition-[background-color,box-shadow] duration-300', hot && 'bg-accent-soft/70 shadow-[inset_3px_0_0_var(--accent)]')}>
              {e.resumed ? (
                <div className="text-ink-3">↳ resumed: <span className="text-ink-2">{e.sql}</span></div>
              ) : (
                <div className="whitespace-pre-wrap break-words text-ink">
                  <span className="text-ink-3">{name}&gt; </span>
                  {e.sql}
                </div>
              )}
              <pre className={cx('overflow-x-auto', e.res.rows || e.res.plan ? 'whitespace-pre' : 'whitespace-pre-wrap break-words', e.res.error ? 'text-err' : e.res.waiting ? 'text-warn' : 'text-ink-2')}>{resultText(e.res)}</pre>
            </div>
          )
        })}
        {st.state === 'waiting' && <div className="text-warn">⏳ blocked {st.what ? `(${st.what})` : ''} — finish the other transaction to release it.</div>}
      </div>
      <div className="border-t border-line p-2">
        {nextHere && (
          <p className="mb-1 truncate text-[11px] text-ink-3" title={nextHere}>
            Next guided step runs here: <code className="font-mono">{nextHere}</code>
          </p>
        )}
        <label htmlFor={inputId} className="sr-only">
          SQL for session {name}
        </label>
        <div className="flex gap-1.5">
          <span aria-hidden className="hidden pt-1.5 font-mono text-[11px] text-ink-3 sm:inline">{prompt}</span>
          <textarea
            id={inputId}
            rows={1}
            value={text}
            disabled={st.state === 'waiting'}
            placeholder={st.state === 'waiting' ? 'waiting for a lock…' : 'SQL — Enter runs'}
            title="Enter runs the SQL; Shift+Enter inserts a newline"
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                submit()
              }
            }}
            className={cx(inputCls, 'min-w-0 flex-1 resize-y text-xs')}
            style={noLig}
          />
          <Button onClick={submit} disabled={st.state === 'waiting' || !text.trim()} aria-label={`Run SQL in session ${name}`}>
            Run
          </Button>
        </div>
      </div>
    </section>
  )
}

// ---------------------------------------------------------------------------
// heap view
// ---------------------------------------------------------------------------
function XidCell({ db, xid, lock }: { db: Database; xid: number; lock?: boolean }) {
  if (xid === 0) return <span className="text-ink-3">0</span>
  if (xid === FROZEN_XID) return <span title="frozen: visible to everyone">❄ frozen</span>
  const st = db.status(xid)
  const icon = st === 'committed' ? '✓' : st === 'aborted' ? '✕' : '…'
  return (
    <Flash dep={`${st}${lock ? 'L' : ''}`} className={cx('px-0.5 transition-colors duration-300', st === 'committed' && 'text-ok', st === 'aborted' && 'text-err', st === 'in progress' && 'text-warn')}>
      <span title={`transaction ${xid}: ${st}`}>
        {xid} <span aria-hidden>{icon}</span>
        <span className="sr-only">{st}</span>
        {lock && <span className="motion-pop ml-1 inline-block rounded border border-e-lock/60 px-1 text-[10px] text-e-lock">lock</span>}
      </span>
    </Flash>
  )
}

function versionState(db: Database, t: Tuple, horizon: number): { text: string; tone: 'live' | 'dead' | 'pending' | 'locked' } {
  const xs = db.status(t.xmin)
  if (t.xmin !== FROZEN_XID && xs === 'aborted') return { text: 'dead (insert rolled back) — VACUUM can remove', tone: 'dead' }
  if (t.xmin !== FROZEN_XID && xs === 'in progress') return { text: `uncommitted (by xid ${t.xmin})`, tone: 'pending' }
  if (t.xmax && t.lockOnly && db.status(t.xmax) === 'in progress') return { text: `live · row locked FOR UPDATE by xid ${t.xmax}`, tone: 'locked' }
  if (t.xmax && !t.lockOnly) {
    const ds = db.status(t.xmax)
    if (ds === 'in progress') return { text: `live · being ${t.next !== null ? 'updated' : 'deleted'} by xid ${t.xmax} (row lock)`, tone: 'locked' }
    if (ds === 'committed') return db.removable(t, horizon) ? { text: `dead (${t.next !== null ? 'old version' : 'deleted'}) — VACUUM can remove`, tone: 'dead' } : { text: `dead to new snapshots, still needed by an open snapshot`, tone: 'dead' }
  }
  return { text: 'live', tone: 'live' }
}

function HeapView({ db, sessions, initial }: { db: Database; sessions: string[]; initial?: string }) {
  const names = [...db.tables.keys()]
  const [pick, setPick] = useState<string | undefined>(initial)
  const name = pick && db.tables.has(pick) ? pick : names[0]
  if (!name) return <p className="text-sm text-ink-3">No tables yet. Try <code className="font-mono">CREATE TABLE t (id int PRIMARY KEY, v text)</code>.</p>
  const t = db.tables.get(name)!
  const horizon = db.oldestXmin()
  const all = t.tuples.filter((x) => !x.removed)
  const shown = all.slice(0, 40)
  const st = db.tableStats(name)
  const snaps = sessions.map((s) => ({ s, snap: db.viewSnapshot(s), xid: db.session(s).tx?.xid ?? 0 }))
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2 text-xs text-ink-2">
        {names.length > 1 && (
          <label className="flex items-center gap-1">
            table
            <select value={name} onChange={(e) => setPick(e.target.value)} className="rounded border border-line bg-surface px-1 py-0.5 text-xs text-ink">
              {names.map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </label>
        )}
        <span>
          <b className="text-ink"><AnimatedNumber value={st.live} /></b> live · <b className="text-ink"><AnimatedNumber value={st.dead} /></b> dead versions · {st.pages} pages ({st.allVisible} all-visible) · oldest xmin {horizon}
        </span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[36rem] border-collapse font-mono text-xs" style={noLig}>
          <caption className="sr-only">Row versions of {name} with visibility per session</caption>
          <thead>
            <tr className="border-b border-line text-left text-[11px] text-ink-3">
              <th className="px-1.5 py-1 font-medium">ctid</th>
              <th className="px-1.5 py-1 font-medium">xmin</th>
              <th className="px-1.5 py-1 font-medium">xmax</th>
              {t.cols.map((c) => (
                <th key={c.name} className="px-1.5 py-1 font-medium">{c.name}</th>
              ))}
              {snaps.map(({ s }) => (
                <th key={s} className="px-1.5 py-1 text-center font-medium">visible to {s}?</th>
              ))}
              <th className="px-1.5 py-1 font-medium">state</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((x) => {
              const vs = versionState(db, x, horizon)
              return (
                <tr key={x.tid} className={cx('motion-step-in border-b border-line/60 transition-colors duration-300', vs.tone === 'dead' && 'text-ink-3 line-through decoration-ink-3/50', vs.tone === 'pending' && 'bg-warn/5')}>
                  <td className="px-1.5 py-1 no-underline">({x.page},{x.slot})</td>
                  <td className="px-1.5 py-1"><XidCell db={db} xid={x.xmin} /></td>
                  <td className="px-1.5 py-1"><XidCell db={db} xid={x.xmax} lock={x.lockOnly && !!x.xmax} /></td>
                  {x.values.map((v, i) => (
                    <td key={i} className="px-1.5 py-1">{fmtValue(v)}</td>
                  ))}
                  {snaps.map(({ s, snap, xid }) => {
                    const v = db.visible(x, snap, xid)
                    return (
                      <td key={s} className={cx('px-1.5 py-1 text-center transition-colors duration-300', v ? 'text-ok' : 'text-ink-3')}>
                        <Flash dep={v} className="px-1">{v ? '✓ yes' : '— no'}</Flash>
                      </td>
                    )
                  })}
                  <td className="px-1.5 py-1 font-sans text-[11px]"><Flash dep={vs.text} className="px-0.5">{vs.text}</Flash></td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {all.length > shown.length && <p className="text-xs text-ink-3">Showing the first {shown.length} of {all.length} row versions.</p>}
      <p className="text-[11px] text-ink-3">
        ✓ committed · … in progress · ✕ aborted · ❄ frozen. “Visible to X?” uses the snapshot X’s next statement would use (its transaction snapshot under REPEATABLE READ / SERIALIZABLE, a fresh one under READ COMMITTED). Struck-through rows are dead.
      </p>
    </div>
  )
}

// ---------------------------------------------------------------------------
// locks & waits-for graph
// ---------------------------------------------------------------------------
function LocksView({ db, sessions, log }: { db: Database; sessions: string[]; log: LogEntry[] }) {
  const waits = db.waits()
  const lastDeadlock = [...log].reverse().find((e) => e.res.error?.code === '40P01')
  const pidTo = new Map([...db.sessions.values()].map((s) => [s.pid, s.name]))
  const cycle = lastDeadlock
    ? (lastDeadlock.res.error!.detail ?? '')
        .split('\n')
        .map((l) => /Process (\d+) waits for ShareLock on transaction (\d+); blocked by process (\d+)/.exec(l))
        .filter((m): m is RegExpExecArray => !!m)
        .map((m) => ({ from: pidTo.get(Number(m[1])) ?? m[1], to: pidTo.get(Number(m[3])) ?? m[3], xid: Number(m[2]) }))
    : []
  const held: { s: string; what: string }[] = []
  for (const s of db.sessions.values()) {
    const xid = s.tx?.xid
    if (!xid || s.tx?.outcome) continue
    for (const t of db.tables.values())
      for (const x of t.tuples)
        if (!x.removed && x.xmax === xid) held.push({ s: s.name, what: `${t.name} ${t.cols[0].name}=${fmtValue(x.values[0])} at (${x.page},${x.slot}) — ${x.lockOnly ? 'FOR UPDATE' : x.next !== null ? 'UPDATE' : 'DELETE'}` })
  }
  return (
    <div className="grid gap-3 md:grid-cols-2">
      <Card title="Waits-for graph (now)">
        <WaitGraph nodes={sessions} edges={waits.map((w) => ({ from: w.from, to: w.to, label: `xid ${w.xid}` }))} label="Current lock waits between sessions" />
        {waits.length === 0 ? <p className="text-sm text-ink-3">No session is waiting.</p> : (
          <ul className="mt-1 space-y-1 text-xs text-ink-2">
            {waits.map((w) => (
              <li key={w.from}>
                <b className="text-ink">{w.from}</b> waits for ShareLock on transaction {w.xid} (held by <b className="text-ink">{w.to}</b>) — {w.what}
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card title={lastDeadlock ? 'Last deadlock (cycle found)' : 'Row locks held'}>
        {lastDeadlock && (
          <>
            <WaitGraph nodes={sessions} edges={cycle.map((c) => ({ from: c.from, to: c.to, label: `xid ${c.xid}` }))} cycle label="The waits-for cycle that triggered the deadlock error" />
            <p className="mb-2 text-xs text-err">✕ Session {lastDeadlock.session} was chosen as the victim: its transaction was aborted, releasing its locks.</p>
          </>
        )}
        {lastDeadlock && <h5 className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-ink-3">Row locks held now</h5>}
        {held.length === 0 ? <p className="text-sm text-ink-3">No row locks held.</p> : (
          <ul className="space-y-1 font-mono text-xs text-ink-2" style={noLig}>
            {held.map((h, i) => (
              <li key={i}>
                <span className="mr-1 rounded border border-e-lock/60 px-1 text-e-lock">lock · {h.s}</span>
                {h.what}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  )
}

function WaitGraph({ nodes, edges, cycle, label }: { nodes: string[]; edges: { from: string; to: string; label: string }[]; cycle?: boolean; label: string }) {
  const W = 260
  const H = 150
  const R = 52
  const pos = new Map(nodes.map((n, i) => {
    const a = -Math.PI / 2 + (2 * Math.PI * i) / nodes.length
    return [n, { x: W / 2 + R * 1.5 * Math.cos(a), y: H / 2 + R * Math.sin(a) }]
  }))
  const color = cycle ? 'var(--err)' : 'var(--warn)'
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="mx-auto h-auto w-full max-w-xs" role="img" aria-label={`${label}: ${edges.length ? edges.map((e) => `${e.from} waits for ${e.to}`).join(', ') : 'no edges'}`}>
      <defs>
        <marker id={cycle ? 'wf-c' : 'wf'} viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto">
          <path d="M0 0L8 4L0 8z" fill={color} />
        </marker>
      </defs>
      {edges.map((e) => {
        const a = pos.get(e.from)
        const b = pos.get(e.to)
        if (!a || !b) return null
        const dx = b.x - a.x
        const dy = b.y - a.y
        const d = Math.hypot(dx, dy) || 1
        const off = 18
        const nx = -dy / d
        const ny = dx / d
        const x1 = a.x + (dx / d) * off + nx * 7
        const y1 = a.y + (dy / d) * off + ny * 7
        const x2 = b.x - (dx / d) * off + nx * 7
        const y2 = b.y - (dy / d) * off + ny * 7
        return (
          <g key={`${e.from}-${e.to}`} className="motion-pop">
            <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={color} strokeWidth="2" strokeDasharray={cycle ? undefined : '5 3'} markerEnd={`url(#${cycle ? 'wf-c' : 'wf'})`} />
            <text x={(x1 + x2) / 2 + nx * 16} y={(y1 + y2) / 2 + ny * 16 + 3} fontSize="9" textAnchor="middle" fill="var(--ink-2)">
              {e.label}
            </text>
          </g>
        )
      })}
      {nodes.map((n) => {
        const p = pos.get(n)!
        return (
          <g key={n}>
            <circle cx={p.x} cy={p.y} r="15" fill="var(--surface)" stroke="var(--e-db)" strokeWidth="2" />
            <text x={p.x} y={p.y + 4} textAnchor="middle" fontSize="12" fontWeight="700" fill="var(--e-db)">
              {n}
            </text>
          </g>
        )
      })}
      {cycle && edges.length > 0 && (
        <text className="motion-pop" x={6} y={H - 6} fontSize="13" fontWeight="700" fill="var(--err)">
          ✕ cycle
        </text>
      )}
    </svg>
  )
}

// ---------------------------------------------------------------------------
// plan view
// ---------------------------------------------------------------------------
function PlanView({ entry }: { entry: LogEntry }) {
  const [text, setText] = useState(false)
  const p = entry.res.plan!
  const analyze = !!entry.res.analyze
  const max = useMemo(() => {
    let m = 1
    const walk = (n: PlanNode) => {
      m = Math.max(m, n.estPages, n.actPages ?? 0)
      n.children.forEach(walk)
    }
    walk(p)
    return m
  }, [p])
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <code className="min-w-0 truncate font-mono text-xs text-ink-2" style={noLig} title={entry.sql}>
          <span className="mr-1 rounded bg-e-db/15 px-1 font-semibold text-e-db">{entry.session}</span>
          {entry.sql}
        </code>
        <Button onClick={() => setText(!text)} pressed={text}>
          Text output
        </Button>
      </div>
      {text ? (
        <pre className="overflow-x-auto rounded-md border border-line bg-surface-2/50 p-2 font-mono text-xs text-ink" style={noLig}>
          {planText(p, analyze)}
        </pre>
      ) : (
        <PlanNodeView n={p} analyze={analyze} max={max} />
      )}
      <p className="text-[11px] text-ink-3">
        Toy cost model: cost = sequential pages × 1 + random pages × 4. “pages” bars: ▮ estimated{analyze ? ', ▨ actual (subtree total)' : ''}. {analyze ? 'EXPLAIN ANALYZE ran the query.' : 'Plain EXPLAIN only plans; use EXPLAIN ANALYZE to also run it and see actual rows/pages.'}
      </p>
    </div>
  )
}

function PlanNodeView({ n, analyze, max }: { n: PlanNode; analyze: boolean; max: number }): ReactNode {
  const off = analyze && n.actRows !== undefined && n.estRows > 0 && (n.actRows / Math.max(1, n.estRows) > 3 || n.estRows / Math.max(1, n.actRows) > 3)
  return (
    <div className="min-w-0">
      <div className="rounded-md border border-line bg-surface p-2">
        <div className="flex flex-wrap items-baseline gap-x-2">
          <span className={cx('font-semibold', n.op.includes('Index') ? 'text-e-var' : n.op === 'Seq Scan' ? 'text-warn' : 'text-ink')}>{n.op}</span>
          {n.target && <span className="font-mono text-xs text-ink-2" style={noLig}>{n.target}</span>}
        </div>
        <div className="mt-1 grid grid-cols-[auto_1fr] items-center gap-x-2 gap-y-0.5 text-[11px]">
          <span className="text-ink-3">rows</span>
          <span className="font-mono text-ink-2">
            est {n.estRows}
            {analyze && <> · actual {n.actRows ?? '—'}{n.loops && n.loops > 1 ? ` × ${n.loops} loops` : ''}</>}
            {off && <span className="ml-1 text-warn">! estimate off by &gt;3×</span>}
          </span>
          <span className="text-ink-3">pages</span>
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="flex items-center gap-1">
              <span className="motion-bar h-2 rounded-sm bg-e-db" style={{ width: `${Math.max(2, (n.estPages / max) * 100)}%`, maxWidth: '70%' }} aria-hidden />
              <span className="font-mono text-ink-2">≈{n.estPages} (cost {n.estCost})</span>
            </span>
            {analyze && n.actPages !== undefined && (
              <span className="flex items-center gap-1">
                <span className="motion-bar h-2 rounded-sm border border-e-db bg-[repeating-linear-gradient(45deg,var(--e-db)_0_2px,transparent_2px_5px)]" style={{ width: `${Math.max(2, (n.actPages / max) * 100)}%`, maxWidth: '70%' }} aria-hidden />
                <span className="font-mono text-ink-2">{n.actPages} read</span>
              </span>
            )}
          </span>
        </div>
        {n.details.filter((d) => analyze || !/^(Rows Removed|Heap Fetches)/.test(d)).map((d) => (
          <div key={d} className="mt-0.5 font-mono text-[11px] text-ink-2" style={noLig}>
            {d}
          </div>
        ))}
      </div>
      {n.children.length > 0 && (
        <div className="ml-3 mt-1 space-y-1 border-l-2 border-line pl-3">
          {n.children.map((c, i) => (
            <PlanNodeView key={i} n={c} analyze={analyze} max={max} />
          ))}
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// indexes
// ---------------------------------------------------------------------------
function IndexesView({ db, onOrder }: { db: Database; onOrder?: (o: number) => void }) {
  const list = [...db.indexes.values()]
  const [pick, setPick] = useState<string>('')
  const ix = list.find((i) => i.name === pick) ?? list[0]
  if (!ix) return <p className="text-sm text-ink-3">No indexes yet. A PRIMARY KEY creates one; or run <code className="font-mono">CREATE INDEX name ON table (col)</code>.</p>
  const t = db.tables.get(ix.table)!
  const st = ix.tree.stats()
  const small = st.size <= 90
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2 text-xs text-ink-2">
        <label className="flex items-center gap-1">
          index
          <select value={ix.name} onChange={(e) => setPick(e.target.value)} className="rounded border border-line bg-surface px-1 py-0.5 text-xs text-ink">
            {list.map((i) => (
              <option key={i.name}>{i.name}</option>
            ))}
          </select>
        </label>
        <span className="font-mono">
          on {ix.table} ({ix.cols.map((c) => t.cols[c].name).join(', ')}){ix.unique ? ' UNIQUE' : ''} · {st.size} entries · height {st.height} · {st.nodes} nodes ({st.leaves} leaves) · leaf fill {Math.round(st.fill * 100)}%
        </span>
        {onOrder && (
          <label className="ml-auto flex items-center gap-1">
            B-tree order
            <select value={db.indexOrder} onChange={(e) => onOrder(Number(e.target.value))} className="rounded border border-line bg-surface px-1 py-0.5 text-xs text-ink">
              {[4, 6, 8, 16, 32, 64].map((o) => (
                <option key={o} value={o}>
                  {o}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      {small ? (
        <BTreeSvg tree={ix.tree.snapshot()} fmt={(k) => k.slice(0, -1).map((v) => fmtValue(v as never)).join(',')} label={`B-tree of index ${ix.name}`} cell={ix.cols.length > 1 ? 44 : 34} />
      ) : (
        <p className="text-sm text-ink-3">Too many entries to draw ({st.size}). Lower the data size, or explore splits in the B-tree scenario.</p>
      )}
      <p className="text-[11px] text-ink-3">Every row version (including dead ones not yet vacuumed) has an index entry pointing at its ctid. Dashed arrows are leaf right-links used by range scans.</p>
    </div>
  )
}
