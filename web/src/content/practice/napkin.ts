import type { Drill, DrillQuestion } from '../../types/practice.ts'

// Napkin math: five estimates per round, fresh numbers each time. Every question stands
// alone, so a slip in one does not carry into the next.
type Rng = () => number
const pick = <T,>(rng: Rng, xs: readonly T[]): T => xs[Math.floor(rng() * xs.length)]
const fmt = (n: number, d = 0) => n.toLocaleString('en-US', { maximumFractionDigits: d })
/** A friendly number of significant figures for the worked answer. */
/** 40 → "40 million", 1,000 → "1 billion". */
const mil = (m: number) => (m >= 1000 ? `${fmt(m / 1000, 1)} billion` : `${fmt(m)} million`)
const sig = (n: number) => (n >= 100 ? fmt(Math.round(n)) : n >= 10 ? fmt(n, 1) : fmt(n, 2))

const apps = ['a recipe app', 'a parcel-tracking app', 'a language-learning app', 'a podcast app', 'a bike-share app', 'a school homework portal', 'a food-delivery app']

function reqPerSec(rng: Rng): DrillQuestion {
  const app = pick(rng, apps)
  const dauM = pick(rng, [1, 2, 5, 10, 20, 50, 100])
  const per = pick(rng, [4, 10, 20, 30, 50])
  const perDay = dauM * 1e6 * per
  const ans = perDay / 86_400
  return {
    prompt: `**${app}** has **${fmt(dauM)} million** daily active users. Each makes about **${per} requests** a day. What is the **average** load in requests per second?`,
    answer: ans,
    unit: 'req/s',
    tolerance: 2,
    decimals: 0,
    working: [
      `Requests per day: ${mil(dauM)} × ${per} = **${mil(perDay / 1e6)}**.`,
      `A day has 86,400 s; call it 100,000 (10⁵) for mental math: ${mil(perDay / 1e6)} ÷ 10⁵ ≈ **${fmt(perDay / 1e5)} req/s**.`,
      `Exact: ${fmt(perDay)} ÷ 86,400 ≈ **${sig(ans)} req/s**. The shortcut is about 14% low, well inside a factor of two.`,
      'This is the average. Real traffic peaks at two to five times it, which is the number you size for.',
    ],
  }
}

function servers(rng: Rng): DrillQuestion {
  const avg = pick(rng, [800, 1500, 3000, 6000, 12000])
  const peakX = pick(rng, [2, 3, 4])
  const cap = pick(rng, [400, 800, 1500, 2500])
  const peak = avg * peakX
  const usable = cap * 0.6
  const ans = Math.ceil(peak / usable)
  return {
    prompt: `An API averages **${fmt(avg)} req/s** and peaks at **${peakX}×** the average. A load test shows one Go server handles **${fmt(cap)} req/s** before latency climbs. You run servers at no more than **60%** of that at peak. How many servers?`,
    answer: ans,
    unit: 'servers',
    tolerance: 2,
    decimals: 0,
    working: [
      `Peak: ${fmt(avg)} × ${peakX} = **${fmt(peak)} req/s**.`,
      `Usable per server: 60% of ${fmt(cap)} = **${fmt(usable)} req/s**. The other 40% is headroom for bursts, a deploy taking one server out, or a server failing.`,
      `${fmt(peak)} ÷ ${fmt(usable)} = ${fmt(peak / usable, 2)} → round **up** to **${ans}**.`,
      'In production, add one more so that losing a server at peak still leaves enough (N+1), and spread them across zones.',
    ],
  }
}

function storage(rng: Rng): DrillQuestion {
  const rowsM = pick(rng, [2, 5, 10, 40, 100])
  const size = pick(rng, [200, 500, 1000, 2000, 5000])
  const copies = pick(rng, [1, 3])
  const perDay = rowsM * 1e6 * size
  const total = perDay * 365 * copies
  const useTB = total >= 1e12
  const ans = useTB ? total / 1e12 : total / 1e9
  const unit = useTB ? 'TB' : 'GB'
  const sizeTxt = size >= 1000 ? `${fmt(size / 1000)} KB` : `${size} bytes`
  return {
    prompt: `A service stores **${fmt(rowsM)} million** new records a day, about **${sizeTxt}** each (with indexes). Records are kept for a year, and the database keeps **${copies === 1 ? 'one copy' : 'three copies'}**. How much storage after one year, in **${unit}**?`,
    answer: ans,
    unit,
    tolerance: 2,
    decimals: ans < 10 ? 1 : 0,
    working: [
      `Per day: ${fmt(rowsM)} million × ${sizeTxt} = **${perDay >= 1e12 ? `${fmt(perDay / 1e12, 2)} TB` : `${fmt(perDay / 1e9, 1)} GB`}**. (Handy: 1 KB × 1 million = 1 GB.)`,
      `Per year: × 365 (≈ 400 in your head) = **${perDay * 365 >= 1e12 ? `${fmt((perDay * 365) / 1e12, 1)} TB` : `${fmt((perDay * 365) / 1e9)} GB`}**.`,
      copies === 3 ? `Three copies: × 3 = **${sig(ans)} ${unit}**.` : `One copy: **${sig(ans)} ${unit}**.`,
      'Then ask the follow-ups: does it fit one machine? What does it cost per month? What about backups (often another full copy)?',
    ],
  }
}

function bandwidth(rng: Rng): DrillQuestion {
  const rps = pick(rng, [2000, 5000, 10000, 40000])
  const kb = pick(rng, [20, 50, 100, 300])
  const bytesPerSec = rps * kb * 1000
  const ans = (bytesPerSec * 8) / 1e9
  return {
    prompt: `At peak, a service answers **${fmt(rps)} req/s** and each response is about **${kb} KB**. How much outbound bandwidth is that, in **gigabits per second**?`,
    answer: ans,
    unit: 'Gbit/s',
    tolerance: 2,
    decimals: ans < 10 ? 2 : 1,
    working: [
      `Bytes per second: ${fmt(rps)} × ${kb} KB = **${bytesPerSec >= 1e9 ? `${fmt(bytesPerSec / 1e9, 2)} GB/s` : `${fmt(bytesPerSec / 1e6)} MB/s`}**.`,
      `Network links are sold in **bits**: × 8 = **${sig(ans)} Gbit/s**.`,
      ans >= 10
        ? 'That is more than a typical 10 Gbit/s server link: serve it from a CDN, compress it, or spread it over many machines.'
        : 'Compare with a server\'s link (often 10–25 Gbit/s) and your cloud egress price; static parts belong on a CDN.',
    ],
  }
}

function cacheMemory(rng: Rng): DrillQuestion {
  const itemsM = pick(rng, [10, 50, 200, 1000])
  const hotPct = pick(rng, [10, 20])
  const size = pick(rng, [500, 1000, 2000, 4000])
  const raw = itemsM * 1e6 * (hotPct / 100) * size
  const ans = (raw * 1.5) / 1e9
  const sizeTxt = size >= 1000 ? `${fmt(size / 1000)} KB` : `${size} bytes`
  return {
    prompt: `There are **${mil(itemsM)}** product pages, about **${sizeTxt}** each when cached. The hottest **${hotPct}%** get almost all the reads. Add **50%** for keys and memory overhead. How much cache memory holds the hot set, in **GB**?`,
    answer: ans,
    unit: 'GB',
    tolerance: 2,
    decimals: ans < 10 ? 1 : 0,
    working: [
      `Hot items: ${hotPct}% of ${mil(itemsM)} = **${mil((itemsM * hotPct) / 100)}**.`,
      `Raw size: ${mil((itemsM * hotPct) / 100)} × ${sizeTxt} = **${fmt(raw / 1e9, 1)} GB**.`,
      `With 50% overhead: × 1.5 = **${sig(ans)} GB**.`,
      ans > 64
        ? `More than one 64 GB cache node: about ${Math.ceil(ans / 48)} nodes if you keep each under 75% full, with the keys spread by hash.`
        : 'It fits on one cache node. Plan a replica anyway, or the database must survive a cold cache.',
    ],
  }
}

export const item: Drill = {
  id: 'napkin',
  kind: 'drill',
  title: 'Napkin math: five estimates',
  blurb: 'Requests per second, servers, storage, bandwidth and cache memory, with new numbers every round.',
  part: 'foundations',
  level: 'beginner',
  minutes: 5,
  lessons: ['b1-est-back-of-envelope', 'b8-method-estimation-drills', 'b5-perf-capacity-planning', 'b1-cs-memory-latency'],
  rule: 'Within a factor of two counts. These are estimates: the size of the number matters, not the last digit.',
  handy: [
    '1 day = 86,400 s ≈ 10⁵ s',
    '1 million per day ≈ 12 per second',
    '1 year ≈ 400 days for mental math (365 really)',
    '1 KB × 1 million = 1 GB · 1 MB × 1 million = 1 TB',
    'Peak ≈ 2–5× the average',
    '1 byte = 8 bits · links are sold in bits per second',
    'Run servers at ≤ 60–70% of tested capacity at peak',
  ],
  round: (rng) => [reqPerSec(rng), servers(rng), storage(rng), bandwidth(rng), cacheMemory(rng)],
  thinking: [
    'Write the formula in words first ("users × actions ÷ seconds in a day"), then plug in numbers.',
    'Round every number to one significant figure and work in powers of ten: 86,400 becomes 10⁵.',
    'Carry the units through every step. If the units do not come out as req/s or GB, the formula is wrong.',
    'Sanity-check the size: is it one server or a thousand? Megabytes or terabytes? Compare with a number you know.',
    'Size for the peak, not the average, then ask what happens when one machine is missing.',
  ],
  see: { story: 'napkin-math', step: 1 },
}
