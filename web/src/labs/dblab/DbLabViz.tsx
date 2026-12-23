/**
 * DbLabViz — database internals lab, one scenario per VizSpec { kind: 'dblab' }.
 * A teaching engine modeled on PostgreSQL behavior; not PostgreSQL.
 */
import { useCallback } from 'react'
import type { DbLabVizProps } from '../../types/viz.ts'
import { VizFrame } from '../../viz/kit.tsx'
import { Status } from '../../viz/b/ui.tsx'
import { BTreeLab } from './BTreeLab.tsx'
import { Database } from './engine.ts'
import { GrowthLab } from './GrowthLab.tsx'
import { CachingLab, PoolLab, ReplicationLab, ShardingLab } from './ScaleLabs.tsx'
import { SCENARIO_BY_ID, type Scenario } from './scenarios.ts'
import { SessionsLab } from './SessionsLab.tsx'
import { FIDELITY_NOTE, ScenarioInfo } from './ui.tsx'

export function ScenarioBody({ sc, initialStep }: { sc: Scenario; initialStep?: number }) {
  const makeDb = useCallback(() => {
    const db = new Database(sc.db)
    sc.seed?.(db)
    if (sc.setup) db.run('setup', sc.setup)
    return db
  }, [sc])
  switch (sc.kind) {
    case 'sessions':
      return <SessionsLab key={sc.id} steps={sc.steps} sessions={sc.sessions ?? ['A']} makeDb={makeDb} heap={sc.heap} defaultTab={sc.id === 'sql-execution' ? 'plan' : 'heap'} initialStep={initialStep} />
    case 'btree':
      return <BTreeLab />
    case 'growth':
      return <GrowthLab />
    case 'replication':
      return <ReplicationLab />
    case 'sharding':
      return <ShardingLab />
    case 'pool':
      return <PoolLab />
    case 'caching':
      return <CachingLab />
  }
}

export default function DbLabViz({ scenario, initialStep }: DbLabVizProps) {
  const sc = SCENARIO_BY_ID[scenario]
  if (!sc) {
    return (
      <VizFrame title="Database lab" fidelity="model">
        <Status kind="err">Unknown database lab scenario “{String(scenario)}”.</Status>
      </VizFrame>
    )
  }
  return (
    <VizFrame title={`Database lab · ${sc.title}`} fidelity="model" fidelityNote={FIDELITY_NOTE}>
      <p className="mb-3 text-sm text-ink-2">
        {sc.summary} <span className="text-ink-3">Simulated: a teaching engine modeled on PostgreSQL behavior; not PostgreSQL.</span>
      </p>
      <ScenarioBody key={initialStep ?? 0} sc={sc} initialStep={initialStep} />
      <ScenarioInfo sc={sc} />
    </VizFrame>
  )
}
