/**
 * FlowViz — Go control flow (if/else, switch, fallthrough, for loops, break,
 * continue) as a flowchart next to the code. Pick an input and step through
 * the exact path the real program takes.
 */
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { FlowVizProps } from '../types/viz.ts'
import { Legend, StepControls, VizFrame, useReducedMotion, useStepper } from './kit.tsx'
import { PacketLayer, type PacketLayerHandle } from './motion.tsx'
import { CodePanel, InlineMd, NoteBox, OutputConsole, Panel, btnCls, stepperKeys } from './a/common.tsx'
import { PROGRAMS, type FEdge, type FNode } from './a/flowPrograms.ts'

function size(n: FNode): { hw: number; hh: number } {
  if (n.kind === 'start' || n.kind === 'end') return { hw: 38, hh: 15 }
  if (n.kind === 'dec') return { hw: Math.max(64, n.label.length * 4.3 + 30), hh: 28 }
  return { hw: Math.max(46, n.label.length * 3.9 + 18), hh: 16 }
}

function anchor(n: FNode, toward: [number, number]): [number, number] {
  const { hw, hh } = size(n)
  const dx = toward[0] - n.x
  const dy = toward[1] - n.y
  if (Math.abs(dy) * hw >= Math.abs(dx) * hh) return [n.x, n.y + Math.sign(dy || 1) * hh]
  return [n.x + Math.sign(dx) * hw, n.y]
}

function edgePoints(e: FEdge, nodes: Map<string, FNode>): [number, number][] {
  const a = nodes.get(e.from)!
  const b = nodes.get(e.to)!
  const via = e.via ?? []
  const first = via[0] ?? [b.x, b.y]
  const last = via[via.length - 1] ?? [a.x, a.y]
  return [anchor(a, first), ...via, anchor(b, last)]
}

function NodeShape({ n, state }: { n: FNode; state: 'cur' | 'seen' | 'idle' }) {
  const { hw, hh } = size(n)
  const stroke = state === 'cur' ? 'var(--accent)' : state === 'seen' ? 'var(--ink-2)' : 'var(--ink-3)'
  const sw = state === 'cur' ? 3 : state === 'seen' ? 1.75 : 1.25
  const fill = state === 'cur' ? 'var(--accent-soft)' : n.kind === 'dec' ? 'var(--surface-2)' : 'var(--surface)'
  const common = { fill, stroke, strokeWidth: sw, className: 'motion-paint' }
  let shape
  if (n.kind === 'dec')
    shape = <polygon points={`${n.x},${n.y - hh} ${n.x + hw},${n.y} ${n.x},${n.y + hh} ${n.x - hw},${n.y}`} {...common} />
  else if (n.kind === 'io')
    shape = <polygon points={`${n.x - hw + 8},${n.y - hh} ${n.x + hw + 4},${n.y - hh} ${n.x + hw - 8},${n.y + hh} ${n.x - hw - 4},${n.y + hh}`} {...common} />
  else if (n.kind === 'start' || n.kind === 'end') shape = <rect x={n.x - hw} y={n.y - hh} width={hw * 2} height={hh * 2} rx={hh} {...common} />
  else shape = <rect x={n.x - hw} y={n.y - hh} width={hw * 2} height={hh * 2} rx={4} {...common} />
  return (
    <g>
      {shape}
      <text
        x={n.x}
        y={n.y + 4}
        textAnchor="middle"
        className={(n.kind === 'start' || n.kind === 'end' ? 'font-sans' : 'font-mono') + ' text-[11.5px] ' + (state === 'idle' ? 'fill-ink-2' : 'fill-ink')}
        fontWeight={state === 'cur' ? 700 : 500}
      >
        {n.label}
      </text>
      {state === 'cur' && (
        <text x={n.x - hw - 14} y={n.y + 4} textAnchor="middle" className="fill-accent text-[12px]" aria-hidden>
          ▶
        </text>
      )}
      {state === 'seen' && (
        <text x={n.x + hw + 9} y={n.y - hh + 6} textAnchor="middle" className="fill-ink-3 text-[10px]" aria-hidden>
          ✓
        </text>
      )}
    </g>
  )
}

export default function FlowViz({ program }: FlowVizProps) {
  const p = PROGRAMS[program]
  const [value, setValue] = useState(p.input.initial)
  const reduced = useReducedMotion()
  const inputId = useId()
  const markerId = 'flow-' + useId().replace(/:/g, '')
  const steps = useMemo(() => p.trace(value), [p, value])
  const code = useMemo(() => p.code(value), [p, value])
  const s = useStepper(steps.length, 1000)
  const step = steps[Math.min(s.index, steps.length - 1)]
  const prev = s.index > 0 ? steps[s.index - 1] : undefined
  const nodes = useMemo(() => new Map(p.nodes.map((n) => [n.id, n])), [p])
  const seenNodes = new Set(steps.slice(0, s.index + 1).map((x) => x.node))
  const taken = new Set<string>()
  for (let i = 1; i <= s.index; i++) taken.add(steps[i - 1].node + '>' + steps[i].node)
  const curEdge = prev ? prev.node + '>' + step.node : ''
  // Control moves: a token runs along the arrow just taken.
  const pk = useRef<PacketLayerHandle>(null)
  useEffect(() => {
    const e = curEdge ? p.edges.find((x) => x.from + '>' + x.to === curEdge) : undefined
    if (e) pk.current?.send({ points: edgePoints(e, nodes).map(([x, y]) => ({ x, y })), duration: 420, color: 'var(--accent)', size: 5 })
  }, [s.index, curEdge, p, nodes])
  const visitedLines = new Set(steps.slice(0, s.index).map((x) => nodes.get(x.node)?.line).filter((l): l is number => !!l))
  const curLine = nodes.get(step.node)?.line
  const prevVars = new Map(prev?.vars ?? [])

  const setInput = (v: string) => {
    setValue(v)
    s.reset()
  }

  return (
    <VizFrame
      title={`Control flow: ${p.title}`}
      fidelity="exact"
      fidelityNote="The path, variable values and output match the real Go program for every input (verified by running it)."
      footer={
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <Legend items={[{ entity: 'var', label: 'variable', shape: '▭' }]} />
          <ul className="flex flex-wrap gap-3 text-xs text-ink-2" aria-label="Flowchart shapes">
            <li><span aria-hidden className="text-ink-3">▭ </span>statement</li>
            <li><span aria-hidden className="text-ink-3">◇ </span>decision (true / false)</li>
            <li><span aria-hidden className="text-ink-3">▱ </span>output</li>
            <li><span aria-hidden className="text-accent">▶ </span>current step (thick outline)</li>
            <li><span aria-hidden className="text-ink-3">✓ </span>already executed</li>
          </ul>
        </div>
      }
    >
      <div tabIndex={0} onKeyDown={stepperKeys(s)} className="@container [font-variant-ligatures:none] flex flex-col gap-3 rounded-lg outline-offset-4" aria-label="Control flow visualizer. Arrow keys step.">
        <div className="flex flex-wrap items-center gap-3">
          <label htmlFor={inputId} className="font-mono text-[13px] text-ink-2">
            {p.input.name} :=
          </label>
          {p.input.kind === 'range' ? (
            <div className="flex items-center gap-2">
              <input
                id={inputId}
                type="range"
                min={p.input.min}
                max={p.input.max}
                value={value}
                onChange={(e) => setInput(e.target.value)}
                className="w-40 accent-[var(--accent)]"
              />
              <input
                type="number"
                aria-label={`${p.input.name} value`}
                min={p.input.min}
                max={p.input.max}
                value={value}
                onChange={(e) => {
                  const n = Math.round(Number(e.target.value))
                  if (Number.isFinite(n)) setInput(String(Math.min(p.input.max!, Math.max(p.input.min!, n))))
                }}
                className="w-16 rounded-md border border-line bg-surface px-2 py-1 font-mono text-[13px] text-ink"
              />
            </div>
          ) : (
            <select
              id={inputId}
              value={value}
              onChange={(e) => setInput(e.target.value)}
              className="rounded-md border border-line bg-surface px-2 py-1 font-mono text-[13px] text-ink"
            >
              {p.input.options!.map((o) => (
                <option key={o} value={o}>
                  "{o}"
                </option>
              ))}
            </select>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <StepControls s={s} label="Execution steps" />
          <button type="button" className={btnCls + ' text-xs'} onClick={() => s.setIndex(steps.length - 1)} disabled={s.index >= steps.length - 1}>
            ⇥ to end
          </button>
        </div>

        <div className="grid gap-4 @2xl:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
          <div className="flex min-w-0 flex-col gap-3">
            <CodePanel code={code} current={curLine} visited={visitedLines} maxHeight={420} />
            <NoteBox>
              <span className="mr-1.5 font-mono text-[11px] text-ink-3">
                {s.index + 1}/{steps.length}
              </span>
              <InlineMd text={step.note} />
            </NoteBox>
            <Panel title="Variables" icon="▭">
              <div className="flex flex-wrap gap-1.5">
                {step.vars.length === 0 && <span className="text-xs text-ink-3 italic">none yet</span>}
                {step.vars.map(([k, v]) => {
                  const changed = prev !== undefined && prevVars.get(k) !== v
                  return (
                    <span
                      key={k}
                      className={
                        'rounded-lg border border-e-var/50 bg-surface px-2 py-0.5 font-mono text-[12.5px] transition-shadow ' +
                        (changed ? 'shadow-[0_0_0_2px_var(--accent)]' : '')
                      }
                    >
                      <span className="text-ink-2">{k}</span> = <span className="font-semibold text-ink">{v}</span>
                      {changed && <span className="ml-1 font-sans text-[10px] text-accent">✎</span>}
                    </span>
                  )
                })}
              </div>
            </Panel>
            <OutputConsole output={step.out} prev={prev?.out} />
          </div>
          <div className="min-w-0 overflow-x-auto">
            <svg
              role="img"
              aria-label={`Flowchart. Current step: ${nodes.get(step.node)?.label}`}
              viewBox={`0 0 ${p.width} ${p.height}`}
              className="mx-auto block w-full"
              style={{ maxWidth: p.width, minWidth: 300 }}
            >
              <defs>
                {(['idle', 'seen', 'cur'] as const).map((k) => (
                  <marker key={k} id={`${markerId}-${k}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                    <path d="M 0 0 L 10 5 L 0 10 z" fill={k === 'cur' ? 'var(--accent)' : k === 'seen' ? 'var(--ink-2)' : 'var(--ink-3)'} />
                  </marker>
                ))}
              </defs>
              {p.edges.map((e) => {
                const key = e.from + '>' + e.to
                const st = key === curEdge ? 'cur' : taken.has(key) ? 'seen' : 'idle'
                const pts = edgePoints(e, nodes)
                const [x1, y1] = pts[0]
                const [x2, y2] = pts[1]
                const vertical = Math.abs(x2 - x1) < Math.abs(y2 - y1)
                const dir = vertical ? Math.sign(y2 - y1) || 1 : Math.sign(x2 - x1) || 1
                return (
                  <g key={key}>
                    <polyline
                      points={pts.map((q) => q.join(',')).join(' ')}
                      fill="none"
                      stroke={st === 'cur' ? 'var(--accent)' : st === 'seen' ? 'var(--ink-2)' : 'var(--ink-3)'}
                      strokeOpacity={st === 'idle' ? 0.55 : 1}
                      strokeWidth={st === 'cur' ? 3 : st === 'seen' ? 2 : 1.25}
                      strokeLinejoin="round"
                      markerEnd={`url(#${markerId}-${st})`}
                      style={{ transition: reduced ? 'none' : 'stroke 200ms, stroke-width 200ms' }}
                    />
                    {e.label && (
                      <text
                        x={vertical ? x1 + 6 : x1 + dir * 8}
                        y={vertical ? y1 + (dir > 0 ? 13 : -6) : y1 - 6}
                        textAnchor={vertical || dir > 0 ? 'start' : 'end'}
                        className={'text-[10.5px] ' + (st === 'idle' ? 'fill-ink-3' : 'fill-ink font-semibold')}
                      >
                        {e.label}
                      </text>
                    )}
                  </g>
                )
              })}
              {p.nodes.map((n) => (
                <NodeShape key={n.id} n={n} state={n.id === step.node ? 'cur' : seenNodes.has(n.id) ? 'seen' : 'idle'} />
              ))}
              <PacketLayer ref={pk} routes={[]} />
            </svg>
          </div>
        </div>
      </div>
    </VizFrame>
  )
}
