/**
 * Latency histogram model: seeded synthetic latency samples, exact
 * nearest-rank percentiles, cumulative `le` buckets and the estimate that
 * Prometheus' histogram_quantile() computes from them (linear interpolation
 * inside a bucket). Synthetic numbers, not measurements. Pure TS.
 */
import type { LatencyPreset } from '../../types/viz.ts'

/** mulberry32 (same PRNG as the labs). */
export function rng(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Standard normal via Box–Muller. */
function normal(r: () => number) {
  const u = Math.max(1e-12, r())
  const v = r()
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v)
}
/** Log-normal with the given median (ms) and log-space sigma. */
const logn = (r: () => number, median: number, sigma: number) => median * Math.exp(sigma * normal(r))

export const DEFAULT_BUCKETS = [5, 10, 25, 50, 100, 250, 500, 1000, 2500]

export const PRESET_TEXT: Record<LatencyPreset, string> = {
  healthy: 'A healthy service: most requests take 30–60 ms with a short tail.',
  'long-tail': '95 % of requests are fast; 5 % hit a slow path (lock wait, GC, a cold cache) and take ~0.5 s.',
  bimodal: 'A cache in front of a database: 70 % hits (~8 ms) and 30 % misses (~120 ms). The mean describes no real request.',
  saturated: 'A server near saturation: each request waits in a queue for an exponentially distributed time before its 40 ms of work.',
}

export function samplesFor(preset: LatencyPreset, n: number, seed = 7): number[] {
  const r = rng(seed)
  const out: number[] = []
  for (let i = 0; i < n; i++) {
    let x: number
    switch (preset) {
      case 'healthy':
        x = logn(r, 42, 0.3)
        break
      case 'long-tail':
        x = r() < 0.95 ? logn(r, 45, 0.35) : logn(r, 520, 0.45)
        break
      case 'bimodal':
        x = r() < 0.7 ? logn(r, 8, 0.3) : logn(r, 120, 0.3)
        break
      case 'saturated':
        x = 40 - Math.log(1 - r()) * 160
        break
    }
    out.push(Math.round(Math.max(0.5, x) * 10) / 10)
  }
  return out
}

/** Nearest-rank percentile (q in 0..1) of an ascending array. */
export function nearestRank(sorted: number[], q: number): number {
  if (!sorted.length) return NaN
  const k = Math.min(sorted.length, Math.max(1, Math.ceil(q * sorted.length)))
  return sorted[k - 1]
}

export interface Bucket {
  le: number // upper bound (Infinity for +Inf)
  count: number // in this bucket
  cum: number // cumulative (what Prometheus stores)
}

export function bucketize(samples: number[], bounds: number[]): Bucket[] {
  const les = [...bounds, Infinity]
  const counts = les.map(() => 0)
  for (const x of samples) {
    let i = 0
    while (x > les[i]) i++
    counts[i]++
  }
  let cum = 0
  return les.map((le, i) => ({ le, count: counts[i], cum: (cum += counts[i]) }))
}

/**
 * histogram_quantile(q, …) as Prometheus computes it for classic buckets:
 * find the bucket holding rank q·N, interpolate linearly inside it (lower
 * bound 0 for the first bucket); in the +Inf bucket, return the highest finite bound.
 */
export function histogramQuantile(q: number, buckets: Bucket[]): number {
  const total = buckets[buckets.length - 1]?.cum ?? 0
  if (!total) return NaN
  const rank = q * total
  let b = buckets.findIndex((x) => x.cum >= rank)
  if (b < 0) b = buckets.length - 1
  if (buckets[b].le === Infinity) return buckets[buckets.length - 2]?.le ?? NaN
  const lo = b === 0 ? 0 : buckets[b - 1].le
  const below = b === 0 ? 0 : buckets[b - 1].cum
  const inB = buckets[b].cum - below
  if (inB === 0) return buckets[b].le
  return lo + (buckets[b].le - lo) * ((rank - below) / inB)
}

export interface Stats {
  n: number
  mean: number
  p50: number
  p90: number
  p99: number
  p999: number
  max: number
  est: { p50: number; p90: number; p99: number }
  /** Share of samples at or below the SLO threshold (exact). */
  sloExact: number
  /** Same share as read from buckets: exact only if the threshold is a bucket bound. */
  sloFromBuckets: { value: number; exact: boolean; bound: number }
  buckets: Bucket[]
}

export function stats(samples: number[], bounds: number[], sloMs: number): Stats {
  const s = [...samples].sort((a, b) => a - b)
  const buckets = bucketize(samples, bounds)
  const n = s.length
  const mean = n ? s.reduce((a, b) => a + b, 0) / n : NaN
  const within = s.filter((x) => x <= sloMs).length
  // Largest bucket bound <= threshold: what a "good events" query can count exactly.
  let bi = -1
  for (let i = 0; i < bounds.length; i++) if (bounds[i] <= sloMs) bi = i
  const sloB = bi >= 0 ? buckets[bi].cum / Math.max(1, n) : 0
  return {
    n,
    mean,
    p50: nearestRank(s, 0.5),
    p90: nearestRank(s, 0.9),
    p99: nearestRank(s, 0.99),
    p999: nearestRank(s, 0.999),
    max: s[n - 1] ?? NaN,
    est: { p50: histogramQuantile(0.5, buckets), p90: histogramQuantile(0.9, buckets), p99: histogramQuantile(0.99, buckets) },
    sloExact: n ? within / n : NaN,
    sloFromBuckets: { value: sloB, exact: bi >= 0 && bounds[bi] === sloMs, bound: bi >= 0 ? bounds[bi] : 0 },
    buckets,
  }
}
