import { lazy, Suspense } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Empty, Eyebrow } from '../components/ui.tsx'

export const LABS = [
  { id: 'architecture', title: 'Architecture designer', blurb: 'Drag components onto a canvas, wire protocols, animate request flows, and run heuristic checks for single points of failure and risky patterns.', page: lazy(() => import('../labs/arch/Page.tsx')) },
  { id: 'distributed', title: 'Distributed systems lab', blurb: 'Nodes, latency, partitions and crashes. Guided experiments: CAP, quorums, leader election, 2PC, sagas, idempotency, backpressure.', page: lazy(() => import('../labs/dist/Page.tsx')) },
  { id: 'database', title: 'Database internals lab', blurb: 'A teaching SQL engine: B-tree indexes, EXPLAIN, MVCC, isolation anomalies, row locks and deadlocks, replication, sharding.', page: lazy(() => import('../labs/dblab/Page.tsx')) },
  { id: 'scalability', title: 'Scalability simulator', blurb: 'Dial up users and requests per second; add servers, caches and queues; watch throughput, tail latency and errors under a documented queueing model.', page: lazy(() => import('../labs/scale/Page.tsx')) },
  { id: 'cloud', title: 'Cloud & networking lab', blurb: 'Processes, containers, Kubernetes, rollouts, ingress, CI/CD and IaC — plus TCP, DNS, TLS and HTTP from the wire up.', page: lazy(() => import('../labs/cloud/Page.tsx')) },
] as const

export function LabsHub() {
  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div>
        <Eyebrow>Labs</Eyebrow>
        <h1 className="text-3xl font-semibold tracking-tight text-ink">Experiment, break things, see why</h1>
        <p className="mt-1 max-w-2xl text-ink-2">Every lab is a simulation with its assumptions written down. They teach behavior and trade-offs; they are not benchmarks of real systems.</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {LABS.map((l) => (
          <Link key={l.id} to={`/labs/${l.id}`} className="group rounded-xl border border-line bg-surface p-5 hover:border-accent">
            <h2 className="font-semibold text-ink group-hover:text-accent">{l.title}</h2>
            <p className="mt-1 text-sm text-ink-2">{l.blurb}</p>
          </Link>
        ))}
        <Link to="/lab" className="group rounded-xl border border-line bg-surface p-5 hover:border-accent">
          <h2 className="font-semibold text-ink group-hover:text-accent">Go visual lab</h2>
          <p className="mt-1 text-sm text-ink-2">All Go visualizers in one place: execution traces, slices, maps, interfaces, goroutines, GC and more.</p>
        </Link>
      </div>
    </div>
  )
}

export function LabPage() {
  const { id = '' } = useParams()
  const lab = LABS.find((l) => l.id === id)
  if (!lab) return <div className="mx-auto max-w-xl"><Empty title="Lab not found"><Link to="/labs" className="text-accent hover:underline">All labs</Link></Empty></div>
  const P = lab.page
  return (
    <div className="mx-auto max-w-[1300px] space-y-3">
      <p className="text-sm text-ink-3"><Link to="/labs" className="hover:underline">Labs</Link> / {lab.title}</p>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-surface-2" aria-label="Loading lab" />}><P /></Suspense>
    </div>
  )
}
