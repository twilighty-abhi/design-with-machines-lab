/** Metric formatting for story metric strips. */
import type { StoryMetric } from '../../types/story.ts'

const trimNum = (v: number) => {
  const a = Math.abs(v)
  const s = a >= 100 ? Math.round(v).toString() : (Math.round(v * 10) / 10).toString()
  return s
}

/** 6000 -> "6k", 14400 -> "14.4k", 1.2e6 -> "1.2M". */
export function compact(n: number): string {
  const a = Math.abs(n)
  if (a >= 1e12) return trimNum(n / 1e12) + 'T'
  if (a >= 1e9) return trimNum(n / 1e9) + 'B'
  if (a >= 1e6) return trimNum(n / 1e6) + 'M'
  if (a >= 1e3) return trimNum(n / 1e3) + 'k'
  return trimNum(n)
}

export function formatMetric(v: number | string | undefined, unit: StoryMetric['unit']): string {
  if (v === undefined) return '—'
  if (typeof v === 'string') return v
  switch (unit) {
    case 'ms': {
      const a = Math.abs(v)
      if (a >= 60_000) return trimNum(v / 60_000) + ' min'
      if (a >= 1000) return trimNum(v / 1000) + ' s'
      if (a > 0 && a < 1) return (Math.round(v * 100) / 100) + ' ms'
      return trimNum(v) + ' ms'
    }
    case 'pct': return (Math.abs(v) < 10 && v % 1 ? (Math.round(v * 10) / 10).toString() : Math.round(v).toString()) + '%'
    case 'rps': return compact(v) + '/s'
    case 'usd': return (v < 0 ? '−$' : '$') + compact(Math.abs(v))
    case 'bytes': {
      const units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB', 'EB']
      let x = Math.abs(v)
      let i = 0
      while (x >= 1000 && i < units.length - 1) { x /= 1000; i++ }
      return (v < 0 ? '−' : '') + trimNum(x) + ' ' + units[i]
    }
    case 'count': return compact(v)
    default: return Number.isInteger(v) ? v.toLocaleString('en-US') : trimNum(v)
  }
}
