/**
 * Database internals lab (/labs/database): guided scenarios + a free SQL console
 * over the teaching engine (modeled on PostgreSQL behavior; not PostgreSQL).
 */
import { useCallback, useEffect, useState } from 'react'
import type { DbLabScenario } from '../../types/viz.ts'
import { FidelityBadge } from '../../viz/kit.tsx'
import { Button, Segmented, cx, noLig } from '../../viz/b/ui.tsx'
import { ScenarioBody } from './DbLabViz.tsx'
import { Database } from './engine.ts'
import { SCENARIOS, SCENARIO_BY_ID, type Scenario } from './scenarios.ts'
import { SessionsLab } from './SessionsLab.tsx'
import { FIDELITY_NOTE, ScenarioInfo } from './ui.tsx'

type Mode = 'guided' | 'console'
type Dataset = 'accounts' | 'shop' | 'empty'

const DATASETS: Record<Dataset, { label: string; setup: string; describe: string }> = {
  accounts: {
    label: 'accounts (3 rows)',
    setup: "CREATE TABLE accounts (id int PRIMARY KEY, owner text, balance int); INSERT INTO accounts VALUES (1, 'ann', 500), (2, 'bob', 300), (3, 'cy', 100)",
    describe: 'accounts(id PK, owner, balance)',
  },
  shop: {
    label: 'shop (2k users, 3k orders)',
    setup: '',
    describe: 'users(id PK, name, city, age), orders(id PK, user_id, amount)',
  },
  empty: { label: 'empty database', setup: '', describe: 'no tables' },
}

const CHEATSHEET = [
  'CREATE TABLE t (id int PRIMARY KEY, name text, ok bool)',
  'CREATE INDEX t_name ON t (name)   -- also compound: (a, b)',
  "INSERT INTO t VALUES (1, 'a', true), (2, 'b', false)",
  'SELECT * FROM t WHERE id BETWEEN 1 AND 5 OR name = \'a\' ORDER BY name DESC LIMIT 10',
  'SELECT COUNT(*) FROM t',
  'SELECT a.x, b.y FROM a JOIN b ON a.id = b.a_id',
  'EXPLAIN ANALYZE SELECT ...',
  'SELECT ctid, xmin, xmax, * FROM t',
  'BEGIN [ISOLATION LEVEL REPEATABLE READ] / COMMIT / ROLLBACK',
  'SET TRANSACTION ISOLATION LEVEL SERIALIZABLE',
  'SELECT * FROM t WHERE id = 1 FOR UPDATE',
  'UPDATE t SET name = name WHERE id = 1 / DELETE FROM t WHERE ...',
  'VACUUM [t]   ·   DROP INDEX name   ·   SHOW transaction_isolation',
]

function fromHash(): { mode: Mode; id: DbLabScenario } {
  const h = typeof window !== 'undefined' ? window.location.hash.replace(/^#/, '') : ''
  if (h === 'console') return { mode: 'console', id: 'sql-execution' }
  if (h in SCENARIO_BY_ID) return { mode: 'guided', id: h as DbLabScenario }
  return { mode: 'guided', id: 'sql-execution' }
}

export default function Page() {
  const [{ mode, id }, setState] = useState(fromHash)
  useEffect(() => {
    const on = () => setState(fromHash())
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])
  const go = (m: Mode, sid: DbLabScenario = id) => {
    setState({ mode: m, id: sid })
    const h = m === 'console' ? '#console' : `#${sid}`
    if (window.location.hash !== h) window.history.replaceState(null, '', h)
  }
  const sc = SCENARIO_BY_ID[id]
  const groups = [...new Set(SCENARIOS.map((s) => s.group))]

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <header className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-2xl font-semibold text-ink">Database internals lab</h1>
          <FidelityBadge fidelity="model" note={FIDELITY_NOTE} />
        </div>
        <p className="max-w-3xl text-sm text-ink-2">
          Run SQL in several sessions at once against an in-browser engine and watch what happens inside: query plans, B-tree indexes, row versions (MVCC), locks and deadlocks — then scale out with replication, sharding, pooling and caching.{' '}
          <strong className="font-medium text-ink">Simulated:</strong> a teaching engine modeled on PostgreSQL behavior; not PostgreSQL.
        </p>
        <Segmented<Mode>
          label="Lab mode"
          value={mode}
          onChange={(m) => go(m)}
          options={[
            { value: 'guided', label: 'Guided scenarios' },
            { value: 'console', label: 'SQL console' },
          ]}
        />
      </header>

      {mode === 'guided' ? (
        <div className="grid gap-5 lg:grid-cols-[15rem_minmax(0,1fr)]">
          <nav aria-label="Database lab scenarios" className="space-y-3 lg:sticky lg:top-4 lg:self-start">
            {groups.map((g) => (
              <div key={g}>
                <h2 className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-ink-3">{g}</h2>
                <ul className="flex flex-wrap gap-1 lg:flex-col">
                  {SCENARIOS.filter((s) => s.group === g).map((s) => (
                    <li key={s.id}>
                      <button
                        type="button"
                        onClick={() => go('guided', s.id)}
                        aria-current={s.id === id ? 'page' : undefined}
                        className={cx(
                          'w-full rounded-md border px-2.5 py-1.5 text-left text-sm transition-colors',
                          s.id === id ? 'border-accent bg-accent-soft font-medium text-ink' : 'border-transparent text-ink-2 hover:border-line hover:bg-surface-2',
                        )}
                      >
                        {s.id === id && <span className="sr-only">Current: </span>}
                        {s.title}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </nav>
          <ScenarioView key={sc.id} sc={sc} />
        </div>
      ) : (
        <ConsoleMode />
      )}
    </div>
  )
}

function ScenarioView({ sc }: { sc: Scenario }) {
  return (
    <section aria-labelledby="dblab-scenario-title" className="min-w-0 space-y-3">
      <div>
        <h2 id="dblab-scenario-title" className="text-lg font-semibold text-ink">
          {sc.title}
        </h2>
        <p className="text-sm text-ink-2">{sc.summary}</p>
      </div>
      <ScenarioBody sc={sc} />
      <ScenarioInfo sc={sc} />
    </section>
  )
}

function ConsoleMode() {
  const [dataset, setDataset] = useState<Dataset>('accounts')
  const [three, setThree] = useState(false)
  const [reset, setReset] = useState(0)
  const makeDb = useCallback(() => {
    const db = new Database({ indexOrder: dataset === 'shop' ? 32 : 4 })
    if (dataset === 'shop') SCENARIO_BY_ID['sql-execution'].seed!(db)
    else if (DATASETS[dataset].setup) db.run('setup', DATASETS[dataset].setup)
    return db
  }, [dataset])
  return (
    <section aria-label="SQL console" className="space-y-3">
      <div className="flex flex-wrap items-end gap-3 rounded-lg border border-line bg-surface-2/40 p-3">
        <label className="flex flex-col gap-1 text-xs font-medium text-ink-3">
          Start from
          <select value={dataset} onChange={(e) => setDataset(e.target.value as Dataset)} className="min-h-8 rounded-md border border-line bg-surface px-2 text-sm text-ink">
            {(Object.keys(DATASETS) as Dataset[]).map((d) => (
              <option key={d} value={d}>
                {DATASETS[d].label}
              </option>
            ))}
          </select>
        </label>
        <Button pressed={three} onClick={() => setThree(!three)}>
          {three ? 'Remove session C' : 'Add session C'}
        </Button>
        <Button variant="danger" onClick={() => setReset((r) => r + 1)}>
          Reset database
        </Button>
        <p className="min-w-[16rem] flex-1 text-xs text-ink-3">
          Tables: <code className="font-mono">{DATASETS[dataset].describe}</code>. Each session is a separate connection with its own transaction. Change a session’s default isolation level while it is idle.
        </p>
      </div>
      <SessionsLab key={`${dataset}-${reset}`} sessions={three ? ['A', 'B', 'C'] : ['A', 'B']} makeDb={makeDb} heap={dataset === 'shop' ? 'users' : 'accounts'} consoleMode defaultTab={dataset === 'shop' ? 'plan' : 'heap'} />
      <details className="rounded-lg border border-line bg-surface-2/40 text-sm">
        <summary className="cursor-pointer px-3 py-2 font-medium text-ink-2">Supported SQL (a subset)</summary>
        <ul className="space-y-0.5 px-3 pb-3 font-mono text-xs text-ink-2" style={noLig}>
          {CHEATSHEET.map((c) => (
            <li key={c}>{c}</li>
          ))}
        </ul>
        <p className="px-3 pb-3 text-xs text-ink-3">Types: int, text, bool. No GROUP BY, outer joins, subqueries, CHECK/foreign keys, or functions. DDL is not transactional here.</p>
      </details>
    </section>
  )
}
