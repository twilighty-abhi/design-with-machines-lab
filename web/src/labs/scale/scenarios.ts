import type { ScaleScenario } from '../../types/viz.ts'
import { DEFAULT_CONFIG, type SimConfig } from './engine.ts'

export type ControlGroup = 'load' | 'app' | 'db' | 'cache' | 'queue' | 'client' | 'dep'

export interface ScenarioDef {
  id: ScaleScenario
  title: string
  blurb: string
  cfg: SimConfig
  /** Control groups shown open by default. */
  focus: ControlGroup[]
  sweep?: boolean
  guide: { try: string[]; observe: string[]; why: string }
}

const base = (over: Partial<SimConfig>): SimConfig => ({ ...DEFAULT_CONFIG, ...over })

export const SCENARIOS: Record<ScaleScenario, ScenarioDef> = {
  'single-server': {
    id: 'single-server',
    title: 'One server: find the knee',
    blurb: 'One app server with 2 cores; each request needs 20 ms of CPU, so it can finish at most 100 requests/s.',
    cfg: base({ rps: 70 }),
    focus: ['load', 'app'],
    sweep: true,
    guide: {
      try: ['Move requests/s through 50 → 80 → 90 → 95 → 110.', 'Turn on “ramp” to grow the load during one run.', 'Run the load sweep below.'],
      observe: ['Latency barely moves until about 70–80 % CPU, then shoots up.', 'Past 100 req/s the queue grows without limit and requests time out.', 'CPU utilization tracks ρ = λ/(c·μ).'],
      why: 'Waiting time in a queue grows like ρ/(1−ρ): at 50 % load a request waits about one service time, at 90 % about nine, at 99 % about ninety-nine (M/M/1). Random arrivals bunch up, so a server near 100 % busy always has a backlog. Keep headroom.',
    },
  },
  'horizontal-scaling': {
    id: 'horizontal-scaling',
    title: 'Scale out behind a load balancer',
    blurb: 'Two app servers behind a load balancer, one database. 300 req/s is more than two servers can do.',
    cfg: base({ lb: true, servers: 2, rps: 300, db: true, dbConns: 10, dbMs: 25, writeFrac: 0.2 }),
    focus: ['load', 'app', 'db'],
    guide: {
      try: ['Add app servers: 2 → 3 → 4.', 'Then raise load to 450 req/s and keep adding servers (6, 8…).', 'Switch the LB policy between round robin, random and least connections.'],
      observe: ['With 4 servers latency recovers: the app tier has headroom.', 'At 450 req/s extra servers stop helping: DB utilization hits 100 % and DB pool waits explode.', 'The analytic table names the bottleneck tier.'],
      why: 'Stateless app servers scale out almost linearly because each one adds CPU. The database is shared, so every server adds load to it. Throughput is capped by the most-utilized tier (the bottleneck). Adding capacity anywhere else only moves the queue.',
    },
  },
  'add-cache': {
    id: 'add-cache',
    title: 'Put a cache in front of the database',
    blurb: 'Eight app servers, one database that can run ~400 queries/s, offered 450 req/s. The DB is overloaded.',
    cfg: base({ lb: true, servers: 8, rps: 450, db: true, dbConns: 10, dbMs: 25, writeFrac: 0.1, cache: false, hitRate: 0.8 }),
    focus: ['load', 'cache', 'db'],
    guide: {
      try: ['Turn the cache on (80 % hit rate).', 'Lower the hit rate to 50 %, then raise it to 95 %.', 'Compare p50 and p99 with an A/B snapshot.'],
      observe: ['DB load falls to writes + (1 − hit rate) × reads.', 'p50 drops to about the cache latency + CPU; p99 is still set by the misses.', 'Below ~25 % hit rate the DB is overloaded again.'],
      why: 'A cache does not make the DB faster; it removes work from it. Every hit is a query the DB never sees, which lowers its utilization and so the queueing delay of the remaining misses. Tail latency is dominated by misses, so it improves less than the median.',
    },
  },
  'queue-backpressure': {
    id: 'queue-backpressure',
    title: 'Overload: unbounded queue vs load shedding',
    blurb: 'One server that can do 100 req/s receives 120 req/s. Clients time out after 1 s.',
    cfg: base({ cores: 4, cpuMs: 40, rps: 120, timeoutMs: 1000, queueBounded: false, queueCap: 20 }),
    focus: ['load', 'queue', 'client'],
    guide: {
      try: ['Run with the unbounded queue and watch “errors” and goodput.', 'Bound the queue at 20, then try 5 and 200.', 'Take an A/B snapshot of unbounded vs bounded.'],
      observe: ['Unbounded: the queue fills until waits reach the timeout; most work finishes after the client gave up (wasted), and goodput falls.', 'Bounded: ~17 % are rejected immediately, the rest are served quickly; p99 stays low.', 'A huge bound behaves like no bound.'],
      why: 'When arrivals exceed capacity some requests must fail. An unbounded queue just delays the failure until the timeout, after spending CPU on answers nobody reads. A small bounded queue fails the excess fast and cheap (load shedding) so the rest meet their deadline. That signal to callers is backpressure.',
    },
  },
  'db-bottleneck': {
    id: 'db-bottleneck',
    title: 'Database bottleneck: pool exhaustion and read replicas',
    blurb: 'Plenty of app capacity, but the DB has 5 connections at 20 ms per query (≈250 queries/s) for 300 req/s.',
    cfg: base({ lb: true, servers: 4, cores: 4, rps: 300, timeoutMs: 1500, db: true, dbConns: 5, dbMs: 20, writeFrac: 0.2, replicas: 0 }),
    focus: ['load', 'db', 'queue'],
    guide: {
      try: ['Add 2 read replicas.', 'Or raise DB connections 5 → 10.', 'Or turn on the async queue so writes are done by background workers.'],
      observe: ['Before: connections are all in use, the pool-wait line climbs, requests time out while app CPU is mostly idle.', 'Replicas take reads off the primary; writes still all go to the primary.', 'Async writes make responses fast but build a backlog the workers drain later.'],
      why: 'A connection pool is a queue in front of the DB. When queries arrive faster than the DB completes them, requests hold memory and wait. Read replicas split read traffic (at the cost of replication lag), more connections help only while the DB has spare CPU (optimistic here), and queues move work out of the request path without removing it.',
    },
  },
  bulkhead: {
    id: 'bulkhead',
    title: 'Bulkheads: a slow dependency vs everything else',
    blurb: 'Two app servers, each able to hold 48 requests in flight (memory). 30 % of requests also call a recommendations API that has just become slow (2 s). Clients time out after 1 s.',
    cfg: base({ lb: true, servers: 2, cores: 4, rps: 200, memMB: 1024, memPerReqMB: 16, timeoutMs: 1000, db: true, dbConns: 20, dbMs: 10, writeFrac: 0.2, dep: true, depFrac: 0.3, depMs: 2000, bulkhead: false, bulkheadCap: 10 }),
    focus: ['load', 'dep', 'app'],
    guide: {
      try: ['Run as is: no bulkhead, the dependency answers in 2 s.', 'Turn on the bulkhead (10 concurrent calls per server) and run again.', 'Lower the dependency time to 40 ms (healthy), then raise it again; try bulkhead sizes 2, 10 and 40.'],
      observe: ['Without a bulkhead the slow calls hold most in-flight slots, the other requests queue behind them and time out: about half of the requests that never touch the dependency fail.', 'With the bulkhead only 10 slots per server can wait on the dependency; extra calls get the fallback at once, and the other 70 % of requests are served normally.', 'A bulkhead as large as the whole server (40+) protects nothing.'],
      why: 'Every request in flight holds a slot (a goroutine, memory, a connection). By Little’s law a dependency that becomes 50× slower needs 50× more of them, and a shared pool hands them all to it. A bulkhead gives each dependency its own bounded pool, sized for its healthy concurrency, so a slow one fails fast into a fallback instead of starving everything else.',
    },
  },
  custom: {
    id: 'custom',
    title: 'Custom architecture: every knob',
    blurb: 'All components and parameters are available. Build two architectures and compare them with A/B snapshots.',
    cfg: base({ lb: true, servers: 3, rps: 200, db: true, cache: true, hitRate: 0.7, replicas: 1 }),
    focus: ['load', 'app', 'db', 'cache', 'queue', 'client'],
    sweep: true,
    guide: {
      try: ['Pick a target (e.g. 500 req/s with p99 < 300 ms and < 1 % errors).', 'Snapshot A, change one thing, compare.', 'Switch to closed-loop users to see how real clients slow down when the system does.'],
      observe: ['The analytic table predicts each tier’s utilization before you run.', 'Little’s law L = λW holds for every run, even overloaded ones.', 'Closed-loop load never “explodes”: users wait instead.'],
      why: 'Capacity planning is mostly finding the bottleneck: utilization per tier = arrival rate × work per request ÷ capacity. The simulation adds what the formulas leave out: timeouts, bounded queues, memory limits and closed-loop users.',
    },
  },
}

export const SCENARIO_ORDER: ScaleScenario[] = ['single-server', 'horizontal-scaling', 'add-cache', 'queue-backpressure', 'db-bottleneck', 'bulkhead', 'custom']
