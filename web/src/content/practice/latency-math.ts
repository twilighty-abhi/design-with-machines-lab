import type { Drill, DrillQuestion } from '../../types/practice.ts'

// Latency math: Little's law, utilisation, fan-out tails, cache hit rates and the speed
// of light. Exact sums are judged exactly; physics estimates within a factor of two.
type Rng = () => number
const pick = <T,>(rng: Rng, xs: readonly T[]): T => xs[Math.floor(rng() * xs.length)]
const fmt = (n: number, d = 0) => n.toLocaleString('en-US', { maximumFractionDigits: d })
const r1 = (n: number) => Math.round(n * 10) / 10

function little(rng: Rng): DrillQuestion {
  if (rng() < 0.5) {
    const rate = pick(rng, [200, 400, 800, 1500, 3000, 5000])
    const ms = pick(rng, [20, 50, 80, 120, 250, 400])
    const ans = (rate * ms) / 1000
    return {
      prompt: `A service receives **${fmt(rate)} req/s** and each request takes **${ms} ms** from arrival to response. On average, how many requests are **in flight** at once?`,
      answer: ans,
      unit: 'requests',
      tolerance: 1,
      decimals: 0,
      working: [
        "Little's law: **in flight = arrival rate × time in the system** (L = λ × W).",
        `Put the time in seconds: ${ms} ms = ${fmt(ms / 1000, 3)} s.`,
        `${fmt(rate)} × ${fmt(ms / 1000, 3)} = **${fmt(ans)}**.`,
        'It holds for any stable system, whatever the arrival pattern. In Go, each of these is a goroutine holding memory and maybe a connection.',
      ],
    }
  }
  const cap = pick(rng, [50, 100, 200, 400])
  const ms = pick(rng, [20, 50, 100, 200, 250])
  const ans = (cap * 1000) / ms
  return {
    prompt: `A server allows at most **${cap} requests in flight** (a concurrency limit). Each request takes **${ms} ms**. What is the most it can handle, in **req/s**?`,
    answer: ans,
    unit: 'req/s',
    tolerance: 1,
    decimals: 0,
    working: [
      "Little's law turned around: **rate = in flight ÷ time** (λ = L ÷ W).",
      `${cap} ÷ ${fmt(ms / 1000, 3)} s = **${fmt(ans)} req/s**.`,
      'If latency doubles (a slow dependency), the same limit allows only half the throughput. That is why slow downstreams eat capacity.',
    ],
  }
}

function utilisation(rng: Rng): DrillQuestion {
  if (rng() < 0.5) {
    const svc = pick(rng, [2, 5, 10])
    const mu = 1000 / svc
    const rho = pick(rng, [0.5, 0.75, 0.8, 0.9, 0.95])
    const lam = Math.round(rho * mu)
    const ans = Math.round(svc / (1 - rho))
    return {
      prompt: `A single worker takes **${svc} ms** per request, so it can do at most **${fmt(mu)} req/s**. Requests arrive at random at **${fmt(lam)} req/s**. Using the simple queue model **time ≈ service time ÷ (1 − utilisation)**, what is the average time per request?`,
      answer: ans,
      unit: 'ms',
      tolerance: 1,
      decimals: 0,
      working: [
        `Utilisation: ${fmt(lam)} ÷ ${fmt(mu)} = **${fmt(rho * 100)}%**.`,
        `Time ≈ ${svc} ÷ (1 − ${rho}) = ${svc} ÷ ${fmt(1 - rho, 2)} = **${ans} ms**.`,
        `The work itself is still ${svc} ms; the rest is waiting in line. Going from 50% to 90% busy multiplies the time by five, which is why you keep headroom.`,
        'The model (one queue, random arrivals) is a rough guide, not a promise; real systems with bursts do worse.',
      ],
    }
  }
  const max = pick(rng, [800, 1200, 2000, 5000])
  const now = pick(rng, [0.3, 0.4, 0.5, 0.6])
  const lam = Math.round(max * now)
  const ans = Math.round(max * 0.7 - lam)
  return {
    prompt: `A load test shows a service tops out at **${fmt(max)} req/s**. Today's peak is **${fmt(lam)} req/s**. You keep peak utilisation **under 70%**. How many more req/s of peak traffic can it take before you must add capacity?`,
    answer: ans,
    unit: 'req/s',
    tolerance: 1,
    decimals: 0,
    working: [
      `Today: ${fmt(lam)} ÷ ${fmt(max)} = **${fmt(now * 100)}%** busy at peak.`,
      `The 70% line: 0.7 × ${fmt(max)} = **${fmt(max * 0.7)} req/s**.`,
      `Headroom: ${fmt(max * 0.7)} − ${fmt(lam)} = **${fmt(ans)} req/s** (${fmt((0.7 / now - 1) * 100)}% growth).`,
      'Divide by your monthly growth to get a date, and order capacity before it, not on it.',
    ],
  }
}

function tail(rng: Rng): DrillQuestion {
  const n = pick(rng, [5, 10, 20, 50, 100])
  const q = pick(rng, [0.01, 0.001])
  const exact = (1 - Math.pow(1 - q, n)) * 100
  const ans = r1(exact)
  const pctQ = q === 0.01 ? '1%' : '0.1%'
  return {
    prompt: `One page calls **${n} backend servers in parallel** and waits for all of them. Each call is slow (beyond its p99) **${pctQ}** of the time, independently. What percentage of page loads hit **at least one** slow call?`,
    answer: ans,
    unit: '%',
    tolerance: 1.1,
    decimals: 1,
    working: [
      `Chance one call is fine: 1 − ${q} = ${1 - q}. Chance all ${n} are fine: ${1 - q}^${n} = **${Math.pow(1 - q, n).toPrecision(4)}**.`,
      `At least one slow: 1 − ${Math.pow(1 - q, n).toPrecision(4)} = **${fmt(ans, 1)}%**.`,
      n * q < 0.2
        ? `Shortcut when n × p is small: ${n} × ${pctQ} ≈ ${fmt(n * q * 100, 1)}%, close enough.`
        : `The shortcut n × p (${fmt(n * q * 100)}%) overshoots once it gets big; use 1 − (1 − p)^n, or 1 − e^(−n·p).`,
      'So a backend\'s rare p99 becomes the page\'s common case. Fixes: fewer calls per page, hedged requests, tighter backend tails.',
    ],
  }
}

function cacheEffect(rng: Rng): DrillQuestion {
  if (rng() < 0.5) {
    const hit = pick(rng, [80, 90, 95, 99])
    const c = pick(rng, [1, 2])
    const m = pick(rng, [20, 40, 60, 100])
    const exact = (hit * c + (100 - hit) * m) / 100
    const ans = r1(exact)
    return {
      prompt: `A cache hit answers in **${c} ms**. A miss (check the cache, then read the database) takes **${m} ms**. The hit rate is **${hit}%**. What is the **average** latency?`,
      answer: ans,
      unit: 'ms',
      tolerance: 1.05,
      decimals: 1,
      working: [
        '**Average = hit rate × hit time + miss rate × miss time.**',
        `${hit / 100} × ${c} + ${fmt((100 - hit) / 100, 2)} × ${m} = ${fmt((hit * c) / 100, 2)} + ${fmt(((100 - hit) * m) / 100, 2)} = **${fmt(ans, 1)} ms**.`,
        'Notice which term dominates: the rare misses. That is why the last few points of hit rate matter so much, and why the average still hides a p99 that equals the miss time.',
      ],
    }
  }
  const [h1, h2] = pick(rng, [[80, 90], [90, 99], [90, 95], [95, 99], [80, 96], [90, 98]] as const)
  const ans = (100 - h1) / (100 - h2)
  return {
    prompt: `The cache hit rate rises from **${h1}%** to **${h2}%**. By what **factor** do reads reaching the database fall?`,
    answer: ans,
    unit: '×',
    tolerance: 1,
    decimals: 0,
    working: [
      'The database sees only the misses: **miss rate = 100% − hit rate**.',
      `Before: ${100 - h1}% miss. After: ${100 - h2}% miss.`,
      `${100 - h1} ÷ ${100 - h2} = **${fmt(ans)}×** fewer database reads, from a hit-rate change of only ${h2 - h1} points.`,
    ],
  }
}

function lightspeed(rng: Rng): DrillQuestion {
  const km = pick(rng, [800, 1500, 3000, 6000, 9000, 12000, 16000])
  const trips = pick(rng, [1, 3])
  const rtt = (2 * km) / 200
  const ans = trips * rtt
  return {
    prompt:
      trips === 1
        ? `A client and a server are **${fmt(km)} km** apart along the fibre. Light in fibre covers about **200 km per millisecond**. What is the smallest possible **round trip**, in ms?`
        : `A client opens a **new** HTTPS connection to a server **${fmt(km)} km** away along the fibre and sends one request: TCP handshake, TLS 1.3 handshake, then the request, about **3 round trips**. Light in fibre covers about **200 km/ms**. What is the minimum time, in ms?`,
    answer: ans,
    unit: 'ms',
    tolerance: 2,
    decimals: 0,
    working: [
      `One way: ${fmt(km)} ÷ 200 = ${fmt(km / 200)} ms. A round trip goes there and back: **${fmt(rtt)} ms**.`,
      ...(trips === 3 ? [`Three round trips: 3 × ${fmt(rtt)} = **${fmt(ans)} ms**, before the server does any work.`] : []),
      'Real paths are longer than the straight line and pass through routers, so expect more. No hardware upgrade removes this; only moving closer (CDN, edge, a nearby region) or making fewer round trips (connection reuse, TLS resumption) does.',
    ],
  }
}

export const item: Drill = {
  id: 'latency-math',
  kind: 'drill',
  title: 'Latency math',
  blurb: "Little's law, utilisation, fan-out tails, cache hit rates and the speed of light, with new numbers every round.",
  part: 'foundations',
  level: 'intermediate',
  minutes: 6,
  lessons: ['b1-est-latency-throughput', 'b1-cs-memory-latency', 'b5-perf-capacity-planning', 'l7-load-testing-method', 'b5-scale-caching'],
  rule: 'Exact sums must match (rounding to the decimals shown is fine). Fan-out percentages count within 10%, averages within 5%, and speed-of-light estimates within a factor of two.',
  handy: [
    "Little's law: in flight = rate × time",
    'Utilisation = arrival rate ÷ max rate',
    'Simple queue: time ≈ service ÷ (1 − utilisation)',
    'P(at least one slow of n) = 1 − (1 − p)^n',
    'Average = hit% × hit time + miss% × miss time',
    'Light in fibre ≈ 200 km per ms (one way)',
    'New HTTPS connection ≈ 3 round trips (TCP, TLS 1.3, request)',
  ],
  round: (rng) => [little(rng), utilisation(rng), tail(rng), cacheEffect(rng), lightspeed(rng)],
  thinking: [
    'Name the law first: is this Little\'s law, a queue, a probability, a weighted average or physics?',
    'Convert units before multiplying: milliseconds to seconds for rates, kilometres to milliseconds for distance.',
    'Ask which term dominates. Misses dominate a cache average; the slowest call dominates a fan-out; waiting dominates a busy queue.',
    'Sanity-check direction: more load, more fan-out or more distance must make the answer bigger. If it shrinks, recheck.',
  ],
  see: { story: 'latency-throughput', step: 6 },
}
