/**
 * ArchViz — VizSpec kind 'arch'. A read-only architecture diagram with request
 * flow playback, a dependency / failure view and the heuristic validator.
 * With `editable`, the compact designer is embedded instead (edits are not saved).
 */
import { useId, useMemo, useState } from 'react'
import type { ArchVizProps } from '../../types/viz.ts'
import { VizFrame } from '../../viz/kit.tsx'
import { ModelNote, PanelTitle, Segmented } from '../../viz/b/ui.tsx'
import { Diagram, type Sel } from './Diagram.tsx'
import { blastRadius, bounds } from './model.ts'
import { validate } from './validate.ts'
import { FindingsPanel, ImpactPanel } from './panels.tsx'
import { FlowPlayerBar, useFlowPlayer } from './player.tsx'
import ArchDesigner from './ArchDesigner.tsx'

const NOTE = 'Diagram + heuristic checks; request animation is illustrative, not a performance measurement'

export default function ArchViz({ design, title, showValidation = true, editable = false }: ArchVizProps) {
  const t = title ?? 'Architecture'
  if (editable) {
    return (
      <VizFrame title={t} fidelity="model" fidelityNote={NOTE}>
        <p className="mb-2 text-xs text-ink-3">Editable copy: try changes here — they are not saved. Use the Architecture designer lab to keep designs.</p>
        <ArchDesigner initial={design} compact />
        <Assumptions />
      </VizFrame>
    )
  }
  return <ReadOnly design={design} title={t} showValidation={showValidation} />
}

function ReadOnly({ design, title, showValidation }: { design: ArchVizProps['design']; title: string; showValidation: boolean }) {
  const prefix = 'av' + useId().replace(/[^a-zA-Z0-9]/g, '')
  const flows = design.flows ?? []
  const [active, setActive] = useState<string | null>(flows[0]?.id ?? null)
  const flow = flows.find((f) => f.id === active)
  const fp = useFlowPlayer(design, flow)
  const [sel, setSel] = useState<Sel>(null)
  const [failed, setFailed] = useState<Set<string>>(new Set())
  const [panel, setPanel] = useState<'checks' | 'impact'>(showValidation ? 'checks' : 'impact')
  const findings = useMemo(() => (showValidation ? validate(design) : []), [design, showValidation])
  const health = useMemo(() => (failed.size ? blastRadius(design, failed) : undefined), [design, failed])
  const view = useMemo(() => bounds(design, 40), [design])
  const selectNode = (id: string) => { setSel({ t: 'node', id }); setPanel('impact') }
  const minW = Math.min(720, Math.max(480, view.w * 0.75))

  return (
    <VizFrame title={title} fidelity="model" fidelityNote={NOTE}>
      <div className="space-y-3">
        <div className="overflow-x-auto rounded-lg border border-line bg-surface">
          <Diagram
            design={design}
            view={view}
            prefix={prefix}
            className="block w-full"
            style={{ minWidth: minW, aspectRatio: `${view.w} / ${view.h}`, maxHeight: 520 }}
            ariaLabel={`${title}: ${design.nodes.length} components, ${design.edges.length} connections. Tab to a component to inspect its dependencies.`}
            selected={sel}
            health={health}
            hop={flow && fp.started ? fp.hop : null}
            trail={fp.started ? fp.trail : undefined}
            onNodePointerDown={(_e, id) => selectNode(id)}
            onNodeFocus={(id) => setSel({ t: 'node', id })}
            onNodeKeyDown={(e, id) => {
              if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); selectNode(id) }
              else if (e.key === 'f' || e.key === 'F') {
                const s = new Set(failed)
                if (s.has(id)) s.delete(id)
                else s.add(id)
                setFailed(s)
              }
            }}
            onEdgeFocus={(id) => setSel({ t: 'edge', id })}
            onEdgePointerDown={(_e, id) => setSel({ t: 'edge', id })}
            onBgPointerDown={() => setSel(null)}
          />
        </div>
        <FlowPlayerBar design={design} flows={flows} activeId={active} onSelect={setActive} fp={fp} failed={failed} />
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <PanelTitle>{panel === 'checks' ? 'Design checks' : 'Dependencies & failure'}</PanelTitle>
            {showValidation && (
              <Segmented
                label="Panel"
                value={panel}
                onChange={setPanel}
                options={[{ value: 'checks', label: `Checks (${findings.length})` }, { value: 'impact', label: failed.size ? `Impact (${failed.size} ✕)` : 'Impact' }]}
              />
            )}
          </div>
          {panel === 'checks' && showValidation ? (
            <FindingsPanel findings={findings} />
          ) : (
            <ImpactPanel
              design={design}
              selectedId={sel?.t === 'node' ? sel.id : null}
              failed={failed}
              setFailed={setFailed}
              onSelectNode={(id) => setSel({ t: 'node', id })}
            />
          )}
        </div>
        <Assumptions />
      </div>
    </VizFrame>
  )
}

function Assumptions() {
  return (
    <ModelNote>
      <p><b>What this models:</b> components and the calls/messages between them. Solid arrows are synchronous (the caller waits); dashed arrows are asynchronous messages. Stacked cards mean several replicas. The moving envelope shows the order of hops in a request, not its speed.</p>
      <p><b>Failure view:</b> a failed component is treated as fully down. Anything that calls it synchronously (directly or through a chain) is marked impacted; async producers/consumers and telemetry senders are marked degraded. Real systems may soften this with timeouts, retries, fallbacks and caches.</p>
      <p><b>Checks:</b> heuristic rules of thumb (single points of failure, risky protocols, long sync chains…). They cannot prove a design works: they know nothing about load, data size or cost.</p>
    </ModelNote>
  )
}
