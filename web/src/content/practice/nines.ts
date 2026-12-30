import type { Drill, DrillQuestion } from '../../types/practice.ts'

// Nines: what an availability target allows, what a chain of parts costs, what a spare
// buys, and how fast an error budget burns. Fresh numbers every round.
type Rng = () => number
const pick = <T,>(rng: Rng, xs: readonly T[]): T => xs[Math.floor(rng() * xs.length)]
const fmt = (n: number, d = 0) => n.toLocaleString('en-US', { maximumFractionDigits: d })
const r1 = (n: number) => Math.round(n * 10) / 10

const MIN_YEAR = 525_600 // 365 days
const MIN_MONTH = 43_200 // 30 days

/** Minutes, or seconds when the minutes are tiny. */
const asTime = (minutes: number) => (minutes < 5 ? { value: r1(minutes * 60), unit: 'seconds' } : { value: r1(minutes), unit: 'minutes' })

function downtime(rng: Rng): DrillQuestion {
  const pct = pick(rng, [99, 99.5, 99.9, 99.95, 99.99, 99.999])
  const year = pct === 99.999 || rng() < 0.5
  const period = year ? MIN_YEAR : MIN_MONTH
  const down = (period * (100 - pct)) / 100
  const t = asTime(down)
  return {
    prompt: `A service promises **${pct}%** availability. How much downtime does that allow per **${year ? 'year (365 days)' : 'month (30 days)'}**, in **${t.unit}**?`,
    answer: t.value,
    unit: t.unit,
    tolerance: 1.05,
    decimals: 1,
    working: [
      `Allowed down: 100% − ${pct}% = **${fmt(100 - pct, 3)}%** of the time.`,
      `A ${year ? 'year' : '30-day month'} has ${fmt(period)} minutes. ${fmt(period)} × ${fmt((100 - pct) / 100, 5)} = **${fmt(down, 2)} minutes**${t.unit === 'seconds' ? ` = **${fmt(t.value, 1)} seconds**` : ''}.`,
      'Each extra nine divides the allowance by ten. At four nines and beyond there is barely time to page a human, let alone fix anything, so failover must be automatic.',
    ],
  }
}

function serial(rng: Rng): DrillQuestion {
  const k = pick(rng, [3, 4])
  const parts = ['load balancer', 'API servers', 'auth service', 'database']
  const avail = Array.from({ length: k }, () => pick(rng, [99.5, 99.9, 99.95, 99.99]))
  const prod = avail.reduce((p, a) => p * (a / 100), 1)
  const hours = (1 - prod) * 8760
  const sumDown = avail.reduce((s, a) => s + (100 - a), 0)
  return {
    prompt: `A request must pass through ${avail.map((a, i) => `${i === k - 1 ? 'and ' : ''}the **${parts[i]}** (${a}%)`).join(', ')}. Every part must work. Failures are independent. About how many **hours a year** is the whole chain down?`,
    answer: r1(hours),
    unit: 'hours',
    tolerance: 1.05,
    decimals: 1,
    working: [
      `In series, availabilities **multiply**: ${avail.map((a) => fmt(a / 100, 4)).join(' × ')} = **${fmt(prod * 100, 3)}%**.`,
      `Shortcut for small numbers: add the downtimes. ${avail.map((a) => fmt(100 - a, 2)).join(' + ')} = ${fmt(sumDown, 2)}% down.`,
      `A year has 8,760 hours: ${fmt((1 - prod) * 100, 3)}% × 8,760 ≈ **${fmt(hours, 1)} hours**.`,
      'The chain is always worse than its weakest link. Every part you add to the request path costs availability unless it has a fallback.',
    ],
  }
}

function parallel(rng: Rng): DrillQuestion {
  const n = pick(rng, [2, 3])
  const a = n === 2 ? pick(rng, [95, 98, 99, 99.5]) : pick(rng, [95, 98, 99])
  const downFrac = Math.pow(1 - a / 100, n)
  const t = asTime(downFrac * MIN_YEAR)
  return {
    prompt: `You run **${n} independent copies** of a service, each up **${a}%** of the time. The service is up if **any** copy is up. How much downtime is left per year, in **${t.unit}**?`,
    answer: t.value,
    unit: t.unit,
    tolerance: 1.05,
    decimals: 1,
    working: [
      `One copy is down ${fmt(100 - a, 1)}% of the time = ${fmt(1 - a / 100, 3)}.`,
      `All ${n} down at once (independent): ${fmt(1 - a / 100, 3)}^${n} = **${fmt(downFrac, 9)}**, so availability = 1 − that.`,
      `× ${fmt(MIN_YEAR)} minutes a year = **${fmt(downFrac * MIN_YEAR, 2)} minutes**${t.unit === 'seconds' ? ` = **${fmt(t.value, 1)} seconds**` : ''}.`,
      'The big assumption is *independent*. Copies in one zone, on one config, running one buggy release, fail together, and then the real number is far worse.',
    ],
  }
}

function burn(rng: Rng): DrillQuestion {
  if (rng() < 0.5) {
    const rate = pick(rng, [2, 5, 6, 10, 14.4, 36])
    const ans = 720 / rate
    return {
      prompt: `Your SLO allows a 30-day error budget. Errors are now arriving at a **burn rate of ${rate}×** (${rate} times faster than the budget allows). If nothing changes, in how many **hours** is a full budget gone?`,
      answer: ans,
      unit: 'hours',
      tolerance: 1,
      decimals: 0,
      working: [
        'A burn rate of 1× uses the budget up in exactly the window: 30 days = **720 hours**.',
        `At ${rate}×: 720 ÷ ${rate} = **${fmt(ans)} hours**${ans >= 48 ? ` (${fmt(ans / 24, 1)} days)` : ''}.`,
        'A common alerting shape: page a human for a fast burn (around 14× over an hour), open a ticket for a slow one (a few × over days).',
      ],
    }
  }
  const [slo, err] = pick(rng, [[99.9, 0.2], [99.9, 0.5], [99.9, 1], [99.9, 1.44], [99.9, 3.6], [99.5, 1], [99.5, 2.5], [99.5, 5], [99, 2], [99, 5], [99, 10]] as const)
  const budget = 100 - slo
  const ans = r1(err / budget)
  return {
    prompt: `The SLO is **${slo}%** of requests succeeding. Over the last hour, **${err}%** of requests failed. What is the current **burn rate**?`,
    answer: ans,
    unit: '×',
    tolerance: 1,
    decimals: 1,
    working: [
      `The budget is the allowed failure rate: 100% − ${slo}% = **${fmt(budget, 1)}%**.`,
      `Burn rate = observed error rate ÷ allowed error rate = ${err} ÷ ${fmt(budget, 1)} = **${fmt(ans, 1)}×**.`,
      ans >= 10 ? 'That is a page: at this rate a 30-day budget lasts about three days or less.' : 'Watch it: sustained, this rate spends the month\'s budget early, but it is not an emergency.',
    ],
  }
}

function spent(rng: Rng): DrillQuestion {
  const slo = pick(rng, [99.5, 99.9, 99.95])
  const mins = pick(rng, [5, 10, 15, 20, 30, 45])
  const share = pick(rng, [100, 50, 25])
  const budget = (MIN_MONTH * (100 - slo)) / 100
  const bad = (mins * share) / 100
  const pct = (bad / budget) * 100
  return {
    prompt: `The SLO is **${slo}%** over 30 days. An incident lasted **${mins} minutes**, and during it **${share}%** of requests failed. What **percentage** of the month's error budget did it use?`,
    answer: Math.round(pct),
    unit: '% of budget',
    tolerance: 1.05,
    decimals: 0,
    working: [
      `Budget: ${fmt(100 - slo, 2)}% of 43,200 minutes = **${fmt(budget, 1)} minutes** of full outage.`,
      share === 100 ? `Everything failed for ${mins} minutes: **${mins} bad minutes**.` : `Only ${share}% failed, so ${mins} minutes count as ${mins} × ${share / 100} = **${fmt(bad, 2)} bad minutes**.`,
      `${fmt(bad, 2)} ÷ ${fmt(budget, 1)} = **${fmt(pct)}%** of the budget.`,
      pct >= 100 ? 'The budget is blown: by the usual policy, risky launches pause and reliability work comes first until it recovers.' : 'Budget left over is permission to take risks: ship, run experiments, do the migration.',
    ],
  }
}

export const item: Drill = {
  id: 'nines',
  kind: 'drill',
  title: 'Nines, chains and error budgets',
  blurb: 'What 99.9% allows, what a chain of parts costs, what a spare buys, and how fast a budget burns.',
  part: 'reliability',
  level: 'intermediate',
  minutes: 6,
  lessons: ['b7-res-redundancy-failover', 'l7-reliability-slos', 'b7-ops-error-budgets', 'b7-rel-observability-slos'],
  rule: 'Arithmetic answers count within 5%, so rounding and the "add the small downtimes" shortcut both pass. Burn rates must match to one decimal.',
  handy: [
    '1 year = 525,600 min = 8,760 h · 30 days = 43,200 min',
    '99.9% ≈ 8.8 h a year ≈ 43 min a month',
    '99.99% ≈ 53 min a year ≈ 4.3 min a month',
    'Series (all needed): multiply availabilities',
    'Parallel (any one will do): 1 − Π(1 − a)',
    'Burn rate = error rate ÷ (100% − SLO)',
    'Budget lasts window ÷ burn rate',
  ],
  round: (rng) => [downtime(rng), serial(rng), parallel(rng), burn(rng), spent(rng)],
  thinking: [
    'Work in *unavailability*, not availability: 99.95% is 0.05% down. Small numbers are easier to add, multiply and compare.',
    'Ask "all of these must work" (multiply availabilities) or "any one will do" (multiply the failure chances).',
    'Convert to minutes or hours early. "43 minutes a month" is easier to reason about than "three nines".',
    'Check the assumption behind every parallel number: are the copies really independent?',
    'For budgets, ask how fast, not just how much: the burn rate tells you whether to page now or plan for next week.',
  ],
  see: { story: 'redundancy-failover', step: 1 },
}
