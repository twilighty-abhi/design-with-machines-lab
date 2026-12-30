/**
 * Animated request-flow strip for the scalability simulator: clients → load balancer →
 * app servers → cache / database / dependency, with packets flowing along the wires.
 *
 * Honest about what it is: the dot rate grows with the simulated load (square-root scale,
 * capped), it is NOT one dot per request; red bursts appear for the simulated share of
 * rejected / timed-out requests. Server bars glide to the simulated CPU use; servers added
 * with the slider pop in and the column re-spaces smoothly. Reduced motion: no packets,
 * no glides — the static picture and the topology cards below carry the same numbers.
 */
import { useMemo } from 'react'
import type { Bucket, SimConfig } from './engine.ts'
import { effectiveServers } from './engine.ts'
import { ease, Glide, MotionSvg, PacketLayer, type PacketRoute } from '../../viz/motion.tsx'
import { fmtNum } from './helpers.ts'

type Snap = {
  servers: { busy: number; cores: number; queue: number; queueCap: number }[]
  db: { busy: number; conns: number; wait: number }[]
  dep: { inflight: number; cap: number } | null
} | null

const W = 480
/** rAF timestamps can precede the tween's start time; clamp so bars never ease below zero. */
const barEase = (t: number) => ease.inOutCubic(Math.min(1, Math.max(0, t)))
const SW = 96 // server card width
const SH = 30
const MAX_SHOWN = 6

/** Visual packets per second for a given request rate: grows with load, stays readable. */
const visRate = (rps: number) => (rps > 0 ? Math.max(0.5, Math.min(6, Math.sqrt(rps) / 3)) : 0)

function recent(buckets: Bucket[]): Bucket | null {
  for (let i = buckets.length - 1; i >= 0; i--) if (buckets[i].arrivals > 0) return buckets[i]
  return null
}

export function FlowStrip({ cfg, snap, buckets, running, offered }: { cfg: SimConfig; snap: Snap; buckets: Bucket[]; running: boolean; offered: number }) {
  const n = effectiveServers(cfg)
  const shown = Math.min(n, MAX_SHOWN)
  const H = Math.max(132, shown * (SH + 10) + 36)
  const midY = H / 2
  const cx = 42, lbx = 140, sx = 268, dbx = 422
  const sy = (i: number) => midY + (i - (shown - 1) / 2) * (SH + 10)
  const b = recent(buckets)
  const dt = b ? Math.max(1e-9, b.t1 - b.t0) : 1
  const rps = b ? b.arrivals / dt : offered
  const errRate = b && b.arrivals ? Math.min(1, (b.rejects + b.timeouts) / b.arrivals) : 0
  const started = !!snap

  // Downstream nodes on the right, stacked.
  const right: { id: 'cache' | 'db' | 'dep'; label: string; sub: string }[] = []
  if (cfg.cache && cfg.db) right.push({ id: 'cache', label: '◇ Cache', sub: `${Math.round(cfg.hitRate * 100)} % hits` })
  if (cfg.db) right.push({ id: 'db', label: '⛁ Database', sub: cfg.replicas ? `primary + ${cfg.replicas} replica${cfg.replicas > 1 ? 's' : ''}` : 'primary' })
  if (cfg.dep) right.push({ id: 'dep', label: '⇢ Dependency', sub: `${Math.round(cfg.depFrac * 100)} % of requests` })
  const ry = (i: number) => midY + (i - (right.length - 1) / 2) * 44

  const routes = useMemo<PacketRoute[]>(() => {
    if (!started) return []
    const total = visRate(rps)
    const perServer = total / n
    const out: PacketRoute[] = []
    const lbPt = cfg.lb ? { x: lbx + 36, y: midY } : null
    out.push({ id: 'c-lb', points: [{ x: cx + 36, y: midY }, lbPt ?? { x: sx - SW / 2 - 4, y: sy(0) }], rate: total, roundTrip: true, kind: 'req', size: 3.6 })
    for (let i = 0; i < shown; i++) {
      if (cfg.lb) out.push({ id: 'lb-s' + i, points: [{ x: lbx + 36, y: midY }, { x: sx - SW / 2 - 4, y: sy(i) }], rate: perServer, failRate: errRate, kind: 'req', size: 3.2 })
      else if (i === 0 && errRate > 0) out.push({ id: 'fail-s0', points: [{ x: sx - SW / 2 - 30, y: sy(0) }, { x: sx - SW / 2 - 4, y: sy(0) }], rate: total * errRate, failRate: 1, kind: 'req', size: 3 })
      const okShare = perServer * (1 - errRate)
      right.forEach((r, k) => {
        let share = 0
        if (r.id === 'cache') share = okShare * (1 - cfg.writeFrac)
        if (r.id === 'db') share = okShare * (cfg.writeFrac * (cfg.async ? 0.5 : 1) + (1 - cfg.writeFrac) * (cfg.cache ? 1 - cfg.hitRate : 1))
        if (r.id === 'dep') share = okShare * cfg.depFrac
        if (share > 0.02) out.push({ id: `s${i}-${r.id}`, points: [{ x: sx + SW / 2 + 4, y: sy(i) }, { x: dbx - 50, y: ry(k) }], rate: Math.max(0.15, share), kind: r.id === 'dep' && cfg.bulkhead ? 'msg' : 'req', color: r.id === 'db' ? 'var(--e-db)' : undefined, size: 3, roundTrip: true })
      })
    }
    return out
  }, [started, rps, errRate, n, shown, cfg.lb, cfg.writeFrac, cfg.async, cfg.cache, cfg.hitRate, cfg.depFrac, cfg.bulkhead, midY, right.map((r) => r.id).join()]) // eslint-disable-line react-hooks/exhaustive-deps

  const label = `Request flow (animated model): about ${fmtNum(rps)} requests per second from clients${cfg.lb ? ' through the load balancer' : ''} to ${n} app server${n > 1 ? 's' : ''}${right.length ? ', then ' + right.map((r) => r.label.slice(2)).join(', ') : ''}. ${errRate > 0 ? `${(errRate * 100).toFixed(1)} % of requests fail (rejected or timed out).` : 'No failures right now.'}`

  return (
    <figure className="m-0">
      <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full" role="img" aria-label={label} style={{ maxHeight: 320 }}>
        {/* wires */}
        <g stroke="var(--line)" strokeWidth={1.5} fill="none">
          <line x1={cx + 36} y1={midY} x2={cfg.lb ? lbx - 36 : sx - SW / 2} y2={cfg.lb ? midY : sy(0)} />
          {cfg.lb && Array.from({ length: shown }, (_, i) => <MotionSvg as="line" key={i} easing={barEase} x1={lbx + 36} y1={midY} x2={sx - SW / 2} y2={sy(i)} />)}
          {Array.from({ length: shown }, (_, i) => right.map((r, k) => <MotionSvg as="line" key={`${i}-${r.id}`} easing={barEase} x1={sx + SW / 2} y1={sy(i)} x2={dbx - 50} y2={ry(k)} strokeDasharray={r.id === 'dep' ? '4 3' : undefined} />))}
        </g>
        {/* clients */}
        <g transform={`translate(${cx},${midY})`}>
          <rect x={-36} y={-17} width={72} height={34} rx={17} fill="var(--surface)" stroke="var(--ink-3)" strokeWidth={1.4} />
          <text textAnchor="middle" y={-1} fontSize={11.5} fontWeight={600} fill="var(--ink)">◯ Clients</text>
          <text textAnchor="middle" y={11} fontSize={9.5} fill="var(--ink-3)">{fmtNum(rps)} req/s</text>
        </g>
        {/* load balancer */}
        <g transform={`translate(${lbx},${midY})`} opacity={cfg.lb ? 1 : 0.4} className="motion-paint">
          <path d="M-28,-17 H28 L36,-9 V9 L28,17 H-28 L-36,9 V-9 Z" fill="var(--surface)" stroke="var(--ink-3)" strokeWidth={1.4} strokeDasharray={cfg.lb ? undefined : '3 3'} />
          <text textAnchor="middle" y={-1} fontSize={11.5} fontWeight={600} fill="var(--ink)">⇶ LB</text>
          <text textAnchor="middle" y={11} fontSize={9.5} fill="var(--ink-3)">{cfg.lb ? cfg.lbPolicy : 'none'}</text>
        </g>
        {/* app servers: glide to new rows, pop in when added */}
        {Array.from({ length: shown }, (_, i) => {
          const s = snap?.servers[i]
          // Time-averaged over the latest chart bucket (an instant snapshot of 1–2 cores just flickers 0/50/100 %).
          const util = b ? Math.min(1, b.cpuUtil) : s ? Math.min(1, s.busy / Math.max(1, s.cores)) : 0
          const hot = util >= 0.85
          const qf = s && Number.isFinite(s.queueCap) && s.queueCap > 0 ? Math.min(1, (b ? b.queue / n : s.queue) / s.queueCap) : 0
          return (
            <Glide key={i} x={sx} y={sy(i)}>
              <g className="motion-pop">
              <rect x={-SW / 2} y={-SH / 2} width={SW} height={SH} rx={5} fill="var(--surface)" stroke={hot ? 'var(--err)' : 'var(--ink-3)'} strokeWidth={hot ? 2 : 1.4} className="motion-paint" />
              <rect x={-SW / 2} y={-SH / 2} width={5} height={SH} rx={2.5} fill="var(--e-func)" />
              <text x={-SW / 2 + 10} y={-3} fontSize={10.5} fontWeight={600} fill="var(--ink)">App {i + 1}</text>
              <text x={SW / 2 - 5} y={-3} fontSize={9} textAnchor="end" fill={hot ? 'var(--err)' : 'var(--ink-3)'} className="font-mono">{Math.round(util * 100)}%{hot ? ' ▲' : ''}</text>
              {/* CPU bar */}
              <rect x={-SW / 2 + 10} y={4} width={SW - 16} height={4} rx={2} fill="var(--surface-2)" />
              <MotionSvg as="rect" x={-SW / 2 + 10} y={4} width={(SW - 16) * util} height={4} rx={2} fill={hot ? 'var(--err)' : 'var(--accent)'} className="motion-paint" duration={260} easing={barEase} />
              {/* queue bar (only with a bounded queue) */}
              {s && Number.isFinite(s.queueCap) && (
                <>
                  <rect x={-SW / 2 + 10} y={10} width={SW - 16} height={2.5} rx={1.2} fill="var(--surface-2)" />
                  <MotionSvg as="rect" x={-SW / 2 + 10} y={10} width={(SW - 16) * qf} height={2.5} rx={1.2} fill={qf >= 0.85 ? 'var(--err)' : 'var(--e-req)'} duration={260} easing={barEase} />
                </>
              )}
              </g>
            </Glide>
          )
        })}
        {n > shown && <text x={sx} y={H - 6} textAnchor="middle" fontSize={9.5} fill="var(--ink-3)">+ {n - shown} more servers</text>}
        {/* downstream */}
        {right.map((r, k) => {
          let fill = 0
          const conns = snap?.db.reduce((a, d) => a + d.conns, 0) ?? 0
          if (r.id === 'db' && conns) fill = Math.min(1, (b ? b.dbInUse : snap!.db.reduce((a, d) => a + d.busy, 0)) / conns)
          if (r.id === 'dep' && snap?.dep && Number.isFinite(snap.dep.cap)) fill = Math.min(1, (b ? b.depInFlight : snap.dep.inflight) / Math.max(1, snap.dep.cap * n))
          const hot = fill >= 0.85
          return (
            <Glide key={r.id} x={dbx} y={ry(k)}>
              <g className="motion-pop">
              <rect x={-50} y={-18} width={100} height={36} rx={r.id === 'db' ? 10 : 6} fill="var(--surface)" stroke={hot ? 'var(--err)' : r.id === 'db' ? 'var(--e-db)' : 'var(--ink-3)'} strokeWidth={1.4} strokeDasharray={r.id === 'dep' ? '4 3' : undefined} className="motion-paint" />
              <text x={-42} y={-3} fontSize={10.5} fontWeight={600} fill="var(--ink)">{r.label}</text>
              <text x={-42} y={9} fontSize={9} fill="var(--ink-3)">{r.sub}</text>
              {r.id !== 'cache' && (
                <>
                  <rect x={-42} y={12} width={84} height={3} rx={1.5} fill="var(--surface-2)" />
                  <MotionSvg as="rect" x={-42} y={12} width={84 * fill} height={3} rx={1.5} fill={hot ? 'var(--err)' : 'var(--e-db)'} duration={260} easing={barEase} />
                </>
              )}
              </g>
            </Glide>
          )
        })}
        <PacketLayer routes={routes} />
      </svg>
      <figcaption className="mt-1 text-[10px] text-ink-3">
        Animated model: dots show the direction and relative volume of traffic (more load → more dots, not one dot per request); hollow dots are responses; <span className="text-err">red bursts</span> = the simulated share of rejected or timed-out requests. Bars: average CPU (and queue, when bounded) per server over the latest chart interval{running ? ' · updating live' : ''}.
      </figcaption>
    </figure>
  )
}
