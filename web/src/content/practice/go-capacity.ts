import type { Drill, DrillQuestion } from '../../types/practice.ts'

// Go capacity math: goroutines in flight, stack memory, connection pools, worker pools
// and queue drain times. Every answer is exact arithmetic on the numbers given.
type Rng = () => number
const pick = <T,>(rng: Rng, xs: readonly T[]): T => xs[Math.floor(rng() * xs.length)]
const fmt = (n: number, d = 0) => n.toLocaleString('en-US', { maximumFractionDigits: d })

function goroutines(rng: Rng): DrillQuestion {
  const rate = pick(rng, [500, 1000, 2000, 4000, 8000])
  const ms = pick(rng, [20, 50, 100, 250, 400])
  const extra = pick(rng, [0, 1, 2, 3])
  const perReq = (rate * ms) / 1000
  const ans = perReq * (1 + extra)
  return {
    prompt: `A Go HTTP service handles **${fmt(rate)} req/s**, and each request takes **${ms} ms**. ${extra === 0 ? 'Each request runs in its one handler goroutine.' : `Each handler also starts **${extra}** goroutine${extra > 1 ? 's' : ''} that live${extra > 1 ? '' : 's'} as long as the request (a fan-out).`} On average, how many request goroutines are alive at once?`,
    answer: ans,
    unit: 'goroutines',
    tolerance: 1,
    decimals: 0,
    working: [
      `Little's law: requests in flight = rate × time = ${fmt(rate)} × ${fmt(ms / 1000, 3)} s = **${fmt(perReq)}**.`,
      extra === 0 ? `One goroutine each: **${fmt(ans)}**.` : `${1 + extra} goroutines per request: ${fmt(perReq)} × ${1 + extra} = **${fmt(ans)}**.`,
      'Now the useful question: if a dependency slows to 2 s, the same formula gives the pile-up you will see in `runtime.NumGoroutine()`.',
    ],
  }
}

function stacks(rng: Rng): DrillQuestion {
  const n = pick(rng, [10_000, 50_000, 100_000, 250_000, 1_000_000])
  const kb = pick(rng, [2, 4, 8, 16])
  const mb = (n * kb) / 1000
  const big = mb >= 1000
  return {
    prompt: `Goroutine stacks start small (a few KB) and grow by copying when needed. Under load, your service has **${fmt(n)} goroutines** with stacks averaging **${kb} KB**. How much memory do the stacks use, in **${big ? 'GB' : 'MB'}**? (Use 1 MB = 1,000 KB.)`,
    answer: big ? mb / 1000 : mb,
    unit: big ? 'GB' : 'MB',
    tolerance: 1,
    decimals: big ? 1 : 0,
    working: [
      `${fmt(n)} × ${kb} KB = **${fmt(n * kb)} KB**.`,
      big ? `÷ 1,000 = ${fmt(mb)} MB, ÷ 1,000 again = **${fmt(mb / 1000, 1)} GB**.` : `÷ 1,000 = **${fmt(mb)} MB**.`,
      'Stacks are only part of it: each goroutine usually also holds buffers, a request, maybe a connection. Count goroutines in production and treat a number that only ever grows as a leak.',
    ],
  }
}

function pool(rng: Rng): DrillQuestion {
  // Re-draw (deterministically) until each instance has at least two busy connections.
  let qps = 0, ms = 0, inst = 0, total = 0
  for (let i = 0; i < 20 && total / Math.max(inst, 1) < 2; i++) {
    qps = pick(rng, [1000, 2000, 3000, 6000, 12000])
    ms = pick(rng, [2, 4, 5, 10, 20])
    inst = pick(rng, [2, 3, 4, 6])
    total = (qps * ms) / 1000
  }
  const ans = Math.ceil(total / inst)
  return {
    prompt: `Your Go service sends **${fmt(qps)} queries/s** to Postgres in total, spread evenly over **${inst} instances**. Each query holds a connection for **${ms} ms**. On average, how many connections does **one instance** have busy? (Round up.)`,
    answer: ans,
    unit: 'connections',
    tolerance: 1,
    decimals: 0,
    working: [
      `Little's law across the fleet: ${fmt(qps)} × ${fmt(ms / 1000, 3)} s = **${fmt(total, 1)}** connections busy on average.`,
      `Per instance: ${fmt(total, 1)} ÷ ${inst} = ${fmt(total / inst, 2)} → **${ans}**.`,
      `Set \`SetMaxOpenConns\` above that for bursts (say ${ans * 2}–${ans * 3}), and check instances × limit stays under Postgres' \`max_connections\`. If queries slow to 10× their time, you need 10× the connections, which is why a pool limit plus a context deadline beats an unlimited pool.`,
    ],
  }
}

function workers(rng: Rng): DrillQuestion {
  if (rng() < 0.5) {
    const w = pick(rng, [4, 8, 16, 32, 64])
    const ms = pick(rng, [10, 20, 25, 50, 100, 200])
    const ans = (w * 1000) / ms
    return {
      prompt: `A worker pool has **${w} goroutines** reading jobs from a channel. Each job takes **${ms} ms** and the workers never wait for work. How many **jobs per second** does the pool finish?`,
      answer: ans,
      unit: 'jobs/s',
      tolerance: 1,
      decimals: 0,
      working: [
        `One worker: 1,000 ms ÷ ${ms} ms = **${fmt(1000 / ms)} jobs/s**.`,
        `${w} workers: ${w} × ${fmt(1000 / ms)} = **${fmt(ans)} jobs/s**.`,
        'This holds while the jobs are not all fighting over the same thing. If they share one CPU-bound core, one lock or one database, more workers stop helping.',
      ],
    }
  }
  const rate = pick(rng, [200, 500, 1200, 3000])
  const ms = pick(rng, [10, 20, 25, 50, 100, 200])
  const ans = Math.ceil((rate * ms) / 1000)
  return {
    prompt: `Jobs arrive at **${fmt(rate)} per second**, and each takes **${ms} ms** of a worker's time. What is the **fewest workers** that keep up? (Round up.)`,
    answer: ans,
    unit: 'workers',
    tolerance: 1,
    decimals: 0,
    working: [
      `Little's law: busy workers = rate × time = ${fmt(rate)} × ${fmt(ms / 1000, 3)} s = **${fmt((rate * ms) / 1000, 1)}**.`,
      `Round up: **${ans}** workers just keep up.`,
      `"Just" means 100% busy, which means a queue that grows with every burst. Run about ${Math.ceil(ans / 0.7)} (≈ 70% busy) to leave headroom.`,
    ],
  }
}

function drain(rng: Rng): DrillQuestion {
  const combos = ([[400, 100], [400, 200], [600, 100], [600, 200], [600, 250], [1000, 200], [1000, 250], [1000, 500], [2500, 500]] as const)
  const [rate, net] = pick(rng, combos)
  const arrival = rate - net
  const mins = pick(rng, [5, 10, 15, 20, 30, 45, 60])
  const backlog = net * 60 * mins
  return {
    prompt: `After an outage, a queue holds **${fmt(backlog)} jobs**. Your workers process **${fmt(rate)} jobs/s**, and new jobs keep arriving at **${fmt(arrival)} jobs/s**. How many **minutes** until the backlog is gone?`,
    answer: mins,
    unit: 'minutes',
    tolerance: 1,
    decimals: 0,
    working: [
      `The backlog shrinks only by the **difference**: ${fmt(rate)} − ${fmt(arrival)} = **${fmt(net)} jobs/s**.`,
      `${fmt(backlog)} ÷ ${fmt(net)} = ${fmt(backlog / net)} s = **${mins} minutes**.`,
      `The trap is dividing by ${fmt(rate)}, which gives ${fmt(backlog / rate / 60, 1)} minutes. If arrivals ever reach the drain rate, the backlog never clears: add workers (if the downstream can take it) or shed work.`,
    ],
  }
}

export const item: Drill = {
  id: 'go-capacity',
  kind: 'drill',
  title: 'Go capacity math',
  blurb: 'Goroutines in flight, stack memory, connection pools, worker pools and queue drain times, with new numbers every round.',
  part: 'go-service',
  level: 'intermediate',
  minutes: 6,
  lessons: ['l4-goroutine-stacks', 'l6-stack-growth', 'l5-connection-pooling', 'l4-worker-pool', 'b5-scale-queues-backpressure', 'b3-access-connection-pooling'],
  rule: 'Exact: these are sums on the numbers given. Round up where the question says so.',
  handy: [
    "Little's law: in flight = rate × time",
    '20 ms = 0.02 s · 250 ms = 0.25 s',
    'Goroutine stacks start at a few KB and grow; use the size in the question',
    '1 MB = 1,000 KB (for these questions)',
    'Pool throughput = workers × (1 s ÷ job time)',
    'Drain time = backlog ÷ (drain rate − arrival rate)',
    'Size pools and workers for ≈ 70% busy, not 100%',
  ],
  round: (rng) => [goroutines(rng), stacks(rng), pool(rng), workers(rng), drain(rng)],
  thinking: [
    'Most of these are Little\'s law in disguise: goroutines, connections and busy workers are all "things in flight". Write L = λ × W first.',
    'Convert milliseconds to seconds before multiplying by a per-second rate.',
    'For queues, think in *net* rates: what goes out minus what keeps coming in.',
    'Sanity-check against the machine: is that many goroutines, megabytes or connections plausible for one Go process and one Postgres?',
    'Then rerun the numbers with a slow dependency (latency × 10). That is the capacity you actually need to survive.',
  ],
  see: { story: 'go-goroutines-under-load', step: 4 },
}
