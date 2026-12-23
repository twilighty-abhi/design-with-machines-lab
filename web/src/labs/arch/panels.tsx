/**
 * Side panels shared by the designer and ArchViz: validator findings and the
 * dependency / failure ("blast radius") view.
 */
import type { ArchDesign, ArchNode } from '../../types/viz.ts'
import { Button, cx } from '../../viz/b/ui.tsx'
import { KIND_META, blastRadius, dependencies, flowImpact, nodeById } from './model.ts'
import { summarize, type Finding } from './validate.ts'
import { KindIcon } from './icons.tsx'

const SEV = {
  error: { icon: '✕', word: 'Error', cls: 'border-err/40 text-err' },
  warning: { icon: '!', word: 'Warning', cls: 'border-warn/40 text-warn' },
  info: { icon: 'i', word: 'Info', cls: 'border-line text-ink-3' },
} as const

export function HeuristicBanner() {
  return (
    <p className="rounded-md border border-line bg-surface-2/60 px-3 py-2 text-xs text-ink-2">
      <b className="text-ink">Heuristic checks, not a proof the design works.</b> They catch common structural mistakes; they know nothing about your load, data, budget or team.
    </p>
  )
}

export function FindingsPanel({ findings, focused, onFocus }: { findings: Finding[]; focused?: Finding | null; onFocus?: (f: Finding | null) => void }) {
  const c = summarize(findings)
  return (
    <div className="space-y-2">
      <HeuristicBanner />
      <p className="text-sm text-ink-2" aria-live="polite">
        {findings.length === 0
          ? '✓ No findings from these heuristics.'
          : `${c.error} error${c.error === 1 ? '' : 's'}, ${c.warning} warning${c.warning === 1 ? '' : 's'}, ${c.info} note${c.info === 1 ? '' : 's'}.`}
      </p>
      <ul className="space-y-1.5">
        {findings.map((f, i) => {
          const s = SEV[f.severity]
          const on = focused === f
          return (
            <li key={i} className={cx('rounded-lg border bg-surface text-sm', on ? 'border-accent' : 'border-line')}>
              <details onToggle={(e) => { if ((e.target as HTMLDetailsElement).open) onFocus?.(f); else if (on) onFocus?.(null) }}>
                <summary className="flex cursor-pointer list-none items-start gap-2 px-2.5 py-2 [&::-webkit-details-marker]:hidden">
                  <span aria-hidden className={cx('mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full border text-[10px] font-bold', s.cls)}>{s.icon}</span>
                  <span className="min-w-0">
                    <span className={cx('mr-1 text-[11px] font-semibold uppercase', s.cls.split(' ')[1])}>{s.word}</span>
                    <span className="text-ink">{f.message}</span>
                    <span className="block font-mono text-[10px] text-ink-3">{f.rule}</span>
                  </span>
                </summary>
                <div className="space-y-1 border-t border-line px-2.5 py-2 text-[13px] leading-relaxed text-ink-2">
                  <p><b className="text-ink">Why it matters: </b>{f.why}</p>
                  <p><b className="text-ink">One way to fix it: </b>{f.fix}</p>
                </div>
              </details>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

function NodeList({ ids, empty, nodes, onSelectNode }: { ids: string[]; empty: string; nodes: Map<string, ArchNode>; onSelectNode?: (id: string) => void }) {
  if (!ids.length) return <p className="text-xs text-ink-3">{empty}</p>
  return (
    <ul className="flex flex-wrap gap-1">
      {ids.map((id) => {
        const x = nodes.get(id)
        if (!x) return null
        return (
          <li key={id}>
            <button type="button" onClick={() => onSelectNode?.(id)} className="inline-flex items-center gap-1 rounded border border-line bg-surface px-1.5 py-0.5 text-xs text-ink-2 hover:text-ink">
              <KindIcon kind={x.kind} size={13} /> {x.label}
            </button>
          </li>
        )
      })}
    </ul>
  )
}

export function ImpactPanel({
  design, selectedId, failed, setFailed, onSelectNode,
}: {
  design: ArchDesign
  selectedId: string | null
  failed: Set<string>
  setFailed: (s: Set<string>) => void
  onSelectNode?: (id: string) => void
}) {
  const nodes = nodeById(design)
  const n = selectedId ? nodes.get(selectedId) : undefined
  const deps = n ? dependencies(design, n.id) : null
  const health = blastRadius(design, failed)
  const toggle = (id: string) => {
    const s = new Set(failed)
    if (s.has(id)) s.delete(id)
    else s.add(id)
    setFailed(s)
  }
  const counts = { down: 0, impacted: 0, degraded: 0 }
  health.forEach((v) => counts[v]++)
  return (
    <div className="space-y-3 text-sm">
      {n && deps ? (
        <div className="space-y-2">
          <div className="flex items-center gap-2 font-medium text-ink"><KindIcon kind={n.kind} size={16} /> {n.label} <span className="text-xs font-normal text-ink-3">{KIND_META[n.kind].label}</span></div>
          <div><h5 className="mb-1 text-xs font-semibold text-ink-3">Upstream — calls or sends to it ({deps.upstream.length})</h5><NodeList nodes={nodes} onSelectNode={onSelectNode} ids={deps.upstream} empty="Nothing calls it." /></div>
          <div><h5 className="mb-1 text-xs font-semibold text-ink-3">Downstream — it calls or sends to ({deps.downstream.length})</h5><NodeList nodes={nodes} onSelectNode={onSelectNode} ids={deps.downstream} empty="It depends on nothing." /></div>
          <div><h5 className="mb-1 text-xs font-semibold text-ink-3">Needed by, transitively</h5><NodeList nodes={nodes} onSelectNode={onSelectNode} ids={deps.neededBy} empty="Nothing depends on it." /></div>
          <Button variant={failed.has(n.id) ? 'primary' : 'danger'} onClick={() => toggle(n.id)}>
            {failed.has(n.id) ? '↺ Restore' : '✕ Fail'} {n.label}
          </Button>
        </div>
      ) : (
        <p className="text-ink-3">Select a component to see what it depends on and what depends on it, then fail it to see the blast radius.</p>
      )}
      <div className="space-y-1.5 border-t border-line pt-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h5 className="text-xs font-semibold text-ink-3">Failure simulation</h5>
          {failed.size > 0 && <Button variant="ghost" onClick={() => setFailed(new Set())}>Restore all</Button>}
        </div>
        {failed.size === 0 ? (
          <p className="text-xs text-ink-3">Nothing failed. A failed component is treated as fully down (all replicas).</p>
        ) : (
          <>
            <p className="text-xs text-ink-2" aria-live="polite">
              ✕ {counts.down} down · ! {counts.impacted} impacted (sync callers) · ~ {counts.degraded} degraded (async / telemetry)
            </p>
            <ul className="space-y-1">
              {(design.flows ?? []).map((f) => {
                const im = flowImpact(design, f, failed)
                return (
                  <li key={f.id} className={cx('text-xs', im.status === 'broken' ? 'text-err' : im.status === 'degraded' ? 'text-warn' : 'text-ok')}>
                    <span aria-hidden>{im.status === 'broken' ? '✕' : im.status === 'degraded' ? '~' : '✓'}</span>{' '}
                    <b>{f.name}</b>: {im.status === 'ok' ? 'still works' : `${im.status} at hop ${im.hop! + 1}`}
                  </li>
                )
              })}
            </ul>
            <p className="text-[11px] text-ink-3">Model: callers that wait on a failed component (sync, directly or through a chain) fail too; async producers/consumers are degraded. Real systems may soften this with retries, fallbacks, caches or timeouts.</p>
          </>
        )}
      </div>
    </div>
  )
}
