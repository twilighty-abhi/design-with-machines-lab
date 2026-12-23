/**
 * /labs/distributed — the full distributed systems lab: pick a guided
 * experiment, inject failures, watch the protocol react. The lead wraps this
 * page in the app layout.
 */
import { useState } from 'react'
import type { DistExperiment } from '../../types/viz.ts'
import { DistLab } from './DistViz.tsx'
import { META, ORDER } from './content.ts'
import { cx } from './ui.tsx'

function initial(): DistExperiment {
  if (typeof window === 'undefined') return 'cap'
  const q = new URLSearchParams(window.location.search).get('exp')
  return q && (ORDER as string[]).includes(q) ? (q as DistExperiment) : 'cap'
}

const GROUPS: { title: string; ids: DistExperiment[] }[] = [
  { title: 'Consistency & replication', ids: ['cap', 'eventual-consistency', 'strong-consistency', 'leader-follower', 'quorum'] },
  { title: 'Partitioning & membership', ids: ['hash-ring', 'gossip'] },
  { title: 'Coordination', ids: ['leader-election', 'distributed-lock'] },
  { title: 'Transactions across services', ids: ['two-phase-commit', 'saga', 'outbox'] },
  { title: 'Reliability patterns', ids: ['idempotency', 'retries', 'backpressure'] },
]

export default function Page() {
  const [exp, setExp] = useState<DistExperiment>(initial)
  const choose = (id: DistExperiment) => {
    setExp(id)
    const url = new URL(window.location.href)
    url.searchParams.set('exp', id)
    window.history.replaceState(window.history.state, '', url)
  }
  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <header className="space-y-2">
        <p className="text-xs font-semibold uppercase tracking-wide text-accent">Lab · Track B</p>
        <h1 className="text-2xl font-semibold text-ink">Distributed systems lab</h1>
        <p className="max-w-3xl text-sm leading-relaxed text-ink-2">
          A deterministic simulator of nodes and an unreliable network. Every experiment is a guided scenario: read the goal, follow the steps, then break
          things on purpose — crash and restart nodes, split the network, add latency and loss, pause a process, skew a clock — and watch how the protocol
          reacts. Step backwards and forwards through time; the same seed and the same injected failures always replay the same run.
        </p>
        <p className="inline-flex items-center gap-1.5 rounded-md border border-warn/40 bg-warn/5 px-2 py-1 text-xs text-ink-2">
          <span aria-hidden className="text-warn">◐</span>
          Simulation: simplified protocols and abstract time units. Each experiment lists its assumptions.
        </p>
      </header>

      <nav aria-label="Experiments" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {GROUPS.map((g) => (
          <div key={g.title} className="rounded-lg border border-line bg-surface p-2">
            <p className="px-1 pb-1 text-[11px] font-semibold uppercase tracking-wide text-ink-3">{g.title}</p>
            <ul className="space-y-1">
              {g.ids.map((id) => (
                <li key={id}>
                  <button
                    type="button"
                    onClick={() => choose(id)}
                    aria-current={exp === id ? 'true' : undefined}
                    className={cx(
                      'w-full rounded-md border px-2 py-1.5 text-left',
                      exp === id ? 'border-accent bg-accent-soft' : 'border-transparent hover:border-line hover:bg-surface-2',
                    )}
                  >
                    <span className="block text-sm font-medium text-ink">{META[id].title.split(':')[0]}</span>
                    <span className="block text-xs text-ink-2">{META[id].short}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>

      <DistLab key={exp} experiment={exp} full />
    </div>
  )
}
