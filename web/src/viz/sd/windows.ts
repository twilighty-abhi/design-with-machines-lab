/**
 * Event-time windowing model: events arrive in processing-time order; the
 * watermark is (max event time seen − delay); a window fires when the
 * watermark passes its end; a late event is merged (and the window re-fires)
 * while the watermark is below end + allowed lateness, otherwise dropped.
 * Same rules as Flink/Beam-style event-time windows, heavily simplified. Pure TS.
 */
import type { StreamEvent } from '../../types/viz.ts'

export interface WinCfg {
  window: 'tumbling' | 'sliding'
  size: number
  slide: number
  delay: number
  lateness: number
}

export type EventFate = 'on-time' | 'late-accepted' | 'dropped'
export type WinStatus = 'open' | 'fired' | 'closed'

export interface WinState {
  start: number
  end: number
  /** Count of accepted events by event time. */
  count: number
  /** What a processing-time window over the same span would count (by arrival). */
  procCount: number
  status: WinStatus
  /** Number of results emitted (1 = first firing, >1 = late updates). */
  emits: number
  /** Count in the last emitted result. */
  emitted: number | null
}

export interface WinStep {
  /** Index of the event that arrived in this step, or -1 for the end-of-input step. */
  ev: number
  procTime: number
  watermark: number
  fate?: EventFate
  /** Windows the arriving event belongs to (starts). */
  targets: number[]
  fired: number[]
  updated: number[]
  closedNow: number[]
  windows: WinState[]
  arrived: Map<string, EventFate>
  note: string
}

export const DEFAULT_EVENTS: StreamEvent[] = [
  { id: 'e1', eventTime: 1, arrival: 2, key: 'u1' },
  { id: 'e2', eventTime: 3, arrival: 4, key: 'u2' },
  { id: 'e3', eventTime: 6, arrival: 7, key: 'u1' },
  { id: 'e4', eventTime: 4, arrival: 9, key: 'u3' }, // out of order, on time
  { id: 'e5', eventTime: 11, arrival: 12, key: 'u2' },
  { id: 'e6', eventTime: 13, arrival: 14, key: 'u1' },
  { id: 'e7', eventTime: 8, arrival: 15, key: 'u3' }, // out of order, still ahead of the watermark
  { id: 'e8', eventTime: 16, arrival: 17, key: 'u2' },
  { id: 'e9', eventTime: 19, arrival: 20, key: 'u1' },
  { id: 'e10', eventTime: 22, arrival: 23, key: 'u3' },
  { id: 'e11', eventTime: 9, arrival: 24, key: 'u2' }, // very late: phone was offline
  { id: 'e12', eventTime: 25, arrival: 26, key: 'u1' },
  { id: 'e13', eventTime: 18, arrival: 27, key: 'u3' }, // late for [10,20)
  { id: 'e14', eventTime: 28, arrival: 29, key: 'u2' },
]

export function windowsFor(cfg: WinCfg, t: number): number[] {
  if (cfg.window === 'tumbling') return [Math.floor(t / cfg.size) * cfg.size]
  const out: number[] = []
  const last = Math.floor(t / cfg.slide) * cfg.slide
  for (let s = last; s > t - cfg.size; s -= cfg.slide) if (s >= 0) out.push(s)
  return out.sort((a, b) => a - b)
}

const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1))
export const winLabel = (w: { start: number; end: number }) => `[${fmt(w.start)}, ${fmt(w.end)})`

export function simulateWindows(cfgIn: WinCfg, events: StreamEvent[]): WinStep[] {
  const cfg = { ...cfgIn, slide: cfgIn.window === 'tumbling' ? cfgIn.size : Math.max(0.5, Math.min(cfgIn.slide, cfgIn.size)) }
  const evs = events.map((e, i) => ({ ...e, i })).sort((a, b) => a.arrival - b.arrival || a.i - b.i)
  const maxT = Math.max(...events.map((e) => e.eventTime), 0)
  const wins = new Map<number, WinState>()
  for (let s = 0; s <= maxT; s += cfg.slide) wins.set(s, { start: s, end: s + cfg.size, count: 0, procCount: 0, status: 'open', emits: 0, emitted: null })
  for (const e of events) for (const s of windowsFor(cfg, e.arrival)) { const w = wins.get(s); if (w) w.procCount++ }
  let maxSeen = -Infinity
  const arrived = new Map<string, EventFate>()
  const steps: WinStep[] = []
  const advance = (wm: number) => {
    const fired: number[] = []
    const closedNow: number[] = []
    for (const w of wins.values()) {
      if (w.status === 'open' && wm >= w.end) {
        w.status = 'fired'
        w.emits = 1
        w.emitted = w.count
        fired.push(w.start)
      }
      if (w.status === 'fired' && wm >= w.end + cfg.lateness) {
        w.status = 'closed'
        closedNow.push(w.start)
      }
    }
    return { fired, closedNow }
  }
  const snapshot = () => [...wins.values()].map((w) => ({ ...w }))
  for (const e of evs) {
    const wmBefore = maxSeen === -Infinity ? -Infinity : maxSeen - cfg.delay
    const targets = windowsFor(cfg, e.eventTime)
    const updated: number[] = []
    const parts: string[] = []
    let accepted = 0
    let missed = 0
    for (const s of targets) {
      const w = wins.get(s)!
      if (w.status === 'closed') { missed++; continue }
      accepted++
      w.count++
      if (w.status === 'fired') {
        w.emits++
        w.emitted = w.count
        updated.push(s)
        missed++
      }
    }
    const fate: EventFate = accepted === 0 ? 'dropped' : missed > 0 ? 'late-accepted' : 'on-time'
    const prevMax = maxSeen
    arrived.set(e.id, fate)
    maxSeen = Math.max(maxSeen, e.eventTime)
    const wm = maxSeen - cfg.delay
    const { fired, closedNow } = advance(wm)
    parts.push(`${e.id} (event time ${fmt(e.eventTime)}) arrives at processing time ${fmt(e.arrival)}${e.arrival - e.eventTime > cfg.delay ? `, ${fmt(e.arrival - e.eventTime)} s after it happened` : ''}.`)
    if (fate === 'on-time') parts.push(e.eventTime < prevMax ? 'Out of order but ahead of the watermark: still on time.' : 'On time.')
    else if (fate === 'late-accepted') parts.push(`Late (watermark was ${fmt(wmBefore)}), but within the allowed lateness${updated.length ? `: ${updated.map((s) => winLabel(wins.get(s)!)).join(', ')} emits an updated result` : ' for some of its windows'}.`)
    else parts.push(`Late beyond the allowed lateness (watermark ${fmt(wmBefore)}): dropped (or sent to a side output for batch correction).`)
    if (wm > wmBefore) parts.push(`Watermark → ${fmt(wm)}.`)
    if (fired.length) parts.push(`Fires ${fired.map((s) => winLabel(wins.get(s)!)).join(', ')}.`)
    steps.push({ ev: e.i, procTime: e.arrival, watermark: wm, fate, targets, fired, updated, closedNow, windows: snapshot(), arrived: new Map(arrived), note: parts.join(' ') })
  }
  const { fired, closedNow } = advance(Infinity)
  steps.push({
    ev: -1,
    procTime: evs.length ? evs[evs.length - 1].arrival + 1 : 0,
    watermark: Infinity,
    targets: [],
    fired,
    updated: [],
    closedNow,
    windows: snapshot(),
    arrived: new Map(arrived),
    note: `End of input: a bounded source emits a final watermark of +∞, firing ${fired.length ? fired.map((s) => winLabel(wins.get(s)!)).join(', ') : 'nothing new'}. An unbounded stream never gets this step: its last windows wait for more events.`,
  })
  return steps
}
