/**
 * Full lab at /labs/scalability: scenario picker + simulator with every knob,
 * A/B comparison and load sweep, then the concept visualizations.
 * The lead wraps this in the app layout.
 */
import { useState } from 'react'
import type { ScaleScenario, SdConcept } from '../../types/viz.ts'
import ConceptViz from './ConceptViz.tsx'
import { CONCEPT_TITLES } from './titles.ts'
import { SCENARIO_ORDER, SCENARIOS } from './scenarios.ts'
import { Simulator } from './Simulator.tsx'

const CONCEPTS = Object.keys(CONCEPT_TITLES) as SdConcept[]

function Tabs<T extends string>({ label, items, value, onChange, title }: { label: string; items: T[]; value: T; onChange: (v: T) => void; title: (v: T) => string }) {
  const onKey = (e: React.KeyboardEvent, i: number) => {
    const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
    if (!d) return
    e.preventDefault()
    const next = items[(i + d + items.length) % items.length]
    onChange(next)
    document.getElementById(`${label}-${next}`)?.focus()
  }
  return (
    <div role="tablist" aria-label={label} className="flex flex-wrap gap-1.5">
      {items.map((it, i) => (
        <button
          key={it}
          id={`${label}-${it}`}
          type="button"
          role="tab"
          aria-selected={value === it}
          tabIndex={value === it ? 0 : -1}
          onClick={() => onChange(it)}
          onKeyDown={(e) => onKey(e, i)}
          className={'rounded-lg border px-3 py-1.5 text-left text-xs ' + (value === it ? 'border-accent bg-accent-soft font-semibold text-ink' : 'border-line bg-surface text-ink-2 hover:bg-surface-2')}
        >
          {title(it)}
        </button>
      ))}
    </div>
  )
}

export default function Page() {
  const [scenario, setScenario] = useState<ScaleScenario>('single-server')
  const [concept, setConcept] = useState<SdConcept>('load-balancing')
  const def = SCENARIOS[scenario]
  return (
    <div className="space-y-8">
      <header className="space-y-2">
        <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-3">Lab · Scalability & performance</p>
        <h1 className="text-2xl font-semibold text-ink">Scalability simulator</h1>
        <p className="max-w-3xl text-sm text-ink-2">
          Build an architecture, push load through it, and watch where the queue forms. The simulator is a seeded discrete-event model of
          queues (Poisson arrivals, CPU cores, memory-limited concurrency, DB connection pools, caches, timeouts), checked against queueing
          formulas. <b>All numbers are synthetic</b>: they show mechanisms and trends, not how fast any real server is.
        </p>
      </header>

      <section className="space-y-3" aria-labelledby="scale-scen">
        <h2 id="scale-scen" className="text-sm font-semibold text-ink">Guided scenarios</h2>
        <Tabs label="scenario" items={SCENARIO_ORDER} value={scenario} onChange={setScenario} title={(s) => SCENARIOS[s].title} />
        <p className="text-sm text-ink-2">{def.blurb}</p>
        <Simulator key={scenario} scenario={scenario} full />
      </section>

      <section className="space-y-3" aria-labelledby="scale-concepts">
        <h2 id="scale-concepts" className="text-sm font-semibold text-ink">Building blocks</h2>
        <p className="max-w-3xl text-sm text-ink-2">The pieces you add in the simulator, up close: how each one works, what it costs, and its core algorithm in Go.</p>
        <Tabs label="concept" items={CONCEPTS} value={concept} onChange={setConcept} title={(c) => CONCEPT_TITLES[c]} />
        <ConceptViz key={concept} concept={concept} />
      </section>
    </div>
  )
}
