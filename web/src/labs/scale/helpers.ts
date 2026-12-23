/** Non-component helpers shared by the scale lab UI. */
import { useEffect, useRef, useState } from 'react'

// --------------------------------------------------------------------------- layout helpers
export function useWidth<T extends HTMLElement>(initial = 320) {
  const ref = useRef<T>(null)
  const [w, setW] = useState(initial)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setW(Math.max(160, Math.floor(e.contentRect.width))))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return [ref, w] as const
}

/** Series styles: never color-only — each also has its own dash pattern and a direct label. */
export const SERIES = [
  { color: 'var(--accent)', dash: '' },
  { color: 'var(--e-req)', dash: '6 3' },
  { color: 'var(--e-db)', dash: '2 3' },
  { color: 'var(--ink-2)', dash: '9 3 2 3' },
  { color: 'var(--e-gor)', dash: '1 2' },
  { color: 'var(--e-ptr)', dash: '12 4' },
] as const

export interface Series {
  label: string
  values: (number | null)[]
  /** Index into SERIES (default: position). */
  style?: number
  width?: number
}

export function niceTicks(max: number, count = 4): number[] {
  if (!(max > 0)) return [0, 1]
  const raw = max / count
  const mag = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw
  const out: number[] = []
  for (let v = 0; v <= max + step * 0.001; v += step) out.push(+v.toFixed(10))
  if (out[out.length - 1] < max) out.push(+(out[out.length - 1] + step).toFixed(10))
  return out
}

export const fmtNum = (v: number, digits = 0) => {
  if (!Number.isFinite(v)) return v > 0 ? '∞' : '–'
  const a = Math.abs(v)
  if (a >= 10000) return (v / 1000).toFixed(a >= 100000 ? 0 : 1) + 'k'
  return v.toFixed(a < 10 && digits === 0 && a !== Math.round(a) ? 1 : digits)
}

