import { lazy, Suspense } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ButtonLink, Empty, PageHeader } from '../components/ui.tsx'
import { Icon } from '../components/icons.tsx'

export const LABS = [
  { id: 'architecture', title: 'Architecture designer', does: 'Build a system diagram and check it', blurb: 'Drag components onto a canvas, wire protocols, animate request flows, and run heuristic checks for single points of failure and risky patterns.', page: lazy(() => import('../labs/arch/Page.tsx')) },
  { id: 'distributed', title: 'Distributed systems lab', does: 'Break a cluster and watch it react', blurb: 'Nodes, latency, partitions and crashes. Guided experiments: CAP, quorums, leader election, 2PC, sagas, idempotency, backpressure.', page: lazy(() => import('../labs/dist/Page.tsx')) },
  { id: 'database', title: 'Database internals lab', does: 'Run SQL and see inside the engine', blurb: 'A teaching SQL engine: B-tree indexes, EXPLAIN, MVCC, isolation anomalies, row locks and deadlocks, replication, sharding.', page: lazy(() => import('../labs/dblab/Page.tsx')) },
  { id: 'scalability', title: 'Scalability simulator', does: 'Add load and watch latency change', blurb: 'Dial up users and requests per second; add servers, caches and queues; watch throughput, tail latency and errors under a documented queueing model.', page: lazy(() => import('../labs/scale/Page.tsx')) },
  { id: 'cloud', title: 'Cloud & networking lab', does: 'Step through deploys and network calls', blurb: 'Processes, containers, Kubernetes, rollouts, ingress, CI/CD and IaC — plus TCP, DNS, TLS and HTTP from the wire up.', page: lazy(() => import('../labs/cloud/Page.tsx')) },
] as const

export function LabsHub() {
  const labCard = 'card group flex flex-col p-5 transition-colors hover:border-accent/60'
  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader eyebrow="Labs" title="Experiment, break things, see why" lead="Pick a lab to open an interactive simulation. Each one states its assumptions; they teach behavior and trade-offs and are not benchmarks of real systems." />
      <div className="grid gap-3 sm:grid-cols-2">
        {LABS.map((l) => (
          <Link key={l.id} to={`/labs/${l.id}`} className={labCard}>
            <p className="mb-1.5 text-xs font-semibold uppercase tracking-[0.07em] text-ink-3">{l.does}</p>
            <h2 className="text-lg font-semibold text-ink group-hover:text-accent-ink">{l.title}</h2>
            <p className="mt-1 flex-1 text-sm leading-relaxed text-ink-2">{l.blurb}</p>
            <span className="mt-3 inline-flex items-center gap-1.5 text-sm font-semibold text-accent-ink">Open lab<Icon name="arrowRight" size={16} /></span>
          </Link>
        ))}
        <Link to="/lab" className={labCard}>
          <p className="mb-1.5 text-xs font-semibold uppercase tracking-[0.07em] text-ink-3">Browse every Go visualizer</p>
          <h2 className="text-lg font-semibold text-ink group-hover:text-accent-ink">Go visual lab</h2>
          <p className="mt-1 flex-1 text-sm leading-relaxed text-ink-2">All Go visualizers in one place: execution traces, slices, maps, interfaces, goroutines, GC and more.</p>
          <span className="mt-3 inline-flex items-center gap-1.5 text-sm font-semibold text-accent-ink">Open gallery<Icon name="arrowRight" size={16} /></span>
        </Link>
      </div>
    </div>
  )
}

export function LabPage() {
  const { id = '' } = useParams()
  const lab = LABS.find((l) => l.id === id)
  if (!lab) return <div className="mx-auto max-w-xl"><Empty title="Lab not found"><p>There is no lab at this address.</p><div className="mt-4 flex justify-center"><ButtonLink to="/labs">See all labs</ButtonLink></div></Empty></div>
  const P = lab.page
  return (
    <div className="mx-auto max-w-[1300px] space-y-3">
      <p className="text-sm text-ink-3"><Link to="/labs" className="font-medium text-accent-ink hover:underline">Labs</Link> / <span className="text-ink-2">{lab.title}</span></p>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-surface-2" aria-label="Loading lab" />}><P /></Suspense>
    </div>
  )
}
