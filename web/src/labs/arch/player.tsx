/**
 * Request-flow playback shared by the designer and ArchViz: a stepper over the
 * flow's hops, an animated request/response pill that glides along the wire (instant
 * under reduced motion; no React re-render per frame),
 * and a text description of each hop (protocol, direction, note).
 */
import { useEffect, useMemo, useState } from 'react'
import type { ArchDesign, ArchFlow } from '../../types/viz.ts'
import { StepControls, useReducedMotion, useStepper } from '../../viz/kit.tsx'
import { cx } from '../../viz/b/ui.tsx'
import { StepTransition, useStepDirection } from '../../viz/motion.tsx'
import { PROTOCOL_LABEL, flowImpact, nodeById } from './model.ts'
import type { Hop } from './Diagram.tsx'

export function useFlowPlayer(design: ArchDesign, flow: ArchFlow | undefined) {
  const reduced = useReducedMotion()
  const edges = useMemo(() => new Map(design.edges.map((e) => [e.id, e])), [design.edges])
  const steps = useMemo(() => (flow?.steps ?? []).filter((s) => edges.has(s.edge)), [flow, edges])
  const s = useStepper(steps.length, 1500)
  const [t, setT] = useState(0)
  const [started, setStarted] = useState(false)
  const flowId = flow?.id

  // New flow → back to the start, pill waits at the first hop's source.
  useEffect(() => { s.reset(); setStarted(false); setT(0) }, [flowId]) // eslint-disable-line react-hooks/exhaustive-deps

  // One render when a hop starts (t = 0) and one when it lands (t = 1); the pill itself
  // glides in between from the shared frame loop (Diagram → HopPill), not via React state.
  const dur = Math.min(900, 1100 / s.speed)
  useEffect(() => {
    if (!started) return
    if (reduced) { setT(1); return }
    setT(0)
    const id = window.setTimeout(() => setT(1), dur)
    return () => window.clearTimeout(id)
  }, [s.index, started, reduced, dur, flowId])

  // Any stepper interaction "starts" playback visuals.
  useEffect(() => { if (s.playing || s.index > 0) setStarted(true) }, [s.playing, s.index])

  const cur = steps[Math.min(s.index, steps.length - 1)]
  const hop: Hop | null = cur
    ? { edge: edges.get(cur.edge)!, reverse: !!cur.reverse, t: started ? t : 0, anim: started && !reduced ? { dur, key: `${flowId}:${s.index}` } : undefined }
    : null
  const trail = useMemo(() => new Set(steps.slice(0, s.index).map((x) => x.edge)), [steps, s.index])
  const begin = () => setStarted(true)
  return { s, steps, cur, hop, trail, started, begin, reduced }
}
export type FlowPlayer = ReturnType<typeof useFlowPlayer>

export function FlowPlayerBar({
  design, flows, activeId, onSelect, fp, failed, compact,
}: {
  design: ArchDesign
  flows: ArchFlow[]
  activeId: string | null
  onSelect: (id: string) => void
  fp: FlowPlayer
  failed?: Set<string>
  compact?: boolean
}) {
  const nodes = nodeById(design)
  const flow = flows.find((f) => f.id === activeId)
  const e = fp.cur ? design.edges.find((x) => x.id === fp.cur!.edge) : undefined
  const impact = flow && failed?.size ? flowImpact(design, flow, failed) : null
  const dir = useStepDirection(fp.s.index)
  if (!flows.length) return null
  const src = e ? nodes.get(fp.cur!.reverse ? e.to : e.from)?.label : ''
  const dst = e ? nodes.get(fp.cur!.reverse ? e.from : e.to)?.label : ''
  const kind = !e ? '' : fp.cur!.reverse ? 'response' : e.async ? 'async message (sender does not wait)' : 'request (caller waits)'
  const brokenHere = impact && impact.hop != null && fp.s.index >= impact.hop
  return (
    <div className={cx('space-y-2 rounded-lg border border-line bg-surface-2/40 p-3', compact && 'p-2')}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <label className="flex items-center gap-1.5 text-xs font-medium text-ink-3">
          Flow
          <select
            value={activeId ?? ''}
            onChange={(ev) => onSelect(ev.target.value)}
            className="min-h-8 max-w-[14rem] rounded-md border border-line bg-surface px-2 text-sm text-ink"
          >
            {flows.map((f) => <option key={f.id} value={f.id}>{f.name} ({f.steps.length} hops)</option>)}
          </select>
        </label>
        {fp.steps.length > 0 ? (
          <div onClickCapture={fp.begin} onKeyDownCapture={fp.begin}>
            <StepControls s={fp.s} label="Request flow playback" />
          </div>
        ) : (
          <span className="text-sm text-ink-3">This flow has no hops yet.</span>
        )}
      </div>
      {e && (
        <StepTransition stepKey={`${activeId}:${fp.s.index}`} direction={dir} className="text-sm">
        <div aria-live="polite">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-ink">
            <span className={cx('rounded px-1.5 py-0.5 font-mono text-[11px] font-semibold', fp.cur!.reverse ? 'border border-e-req text-e-req' : 'bg-e-req text-white dark:text-bg')}>
              ✉ {fp.cur!.reverse ? 'RES' : 'REQ'}
            </span>
            <span className="font-medium">Hop {fp.s.index + 1}/{fp.steps.length}:</span>
            <span>{src} → {dst}</span>
            <span className="rounded border border-line px-1.5 font-mono text-[11px] text-ink-2">{PROTOCOL_LABEL[e.protocol]}</span>
            <span className="text-xs text-ink-3">{kind}</span>
          </div>
          {fp.cur!.note && <p className="mt-1 text-ink-2">{fp.cur!.note}</p>}
          {!fp.started && <p className="mt-1 text-xs text-ink-3">Press ▶ to play the request hop by hop, or step with ◀ ▶|.</p>}
        </div>
        </StepTransition>
      )}
      {impact && impact.status !== 'ok' && (
        <p className={cx('text-sm', impact.status === 'broken' ? 'text-err' : 'text-warn')} role="status">
          <span aria-hidden>{impact.status === 'broken' ? '✕ ' : '~ '}</span>
          <b>{impact.status === 'broken' ? 'Flow breaks' : 'Flow degraded'} at hop {impact.hop! + 1}.</b> {impact.reason}
          {brokenHere ? '' : ' (Step forward to reach it.)'}
        </p>
      )}
    </div>
  )
}
