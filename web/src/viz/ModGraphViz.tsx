/**
 * ModGraphViz — a module requirement graph and Minimal Version Selection.
 * Columns are module paths (versions stacked, oldest on top); the walk visits
 * every reachable module version once and keeps the highest version per path.
 */
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { ModGraphVizProps } from '../types/viz.ts'
import { Legend, StepControls, VizFrame, entityColor, useReducedMotion, useStepper } from './kit.tsx'
import { PacketLayer, type PacketLayerHandle } from './motion.tsx'
import { InlineMd, NoteBox, Panel, stepperKeys } from './a/common.tsx'
import { PRESETS, compareVersions, mainKey, mainRequires, runMvs, splitMod } from './go/mvs.ts'

const NODE_H = 30
const ROW = 42
const COL_GAP = 46
const TOP = 46
const CH = 6.9 // approx. px per mono char at 11.5px

const short = (path: string) => (path.length > 22 ? '…' + path.slice(path.length - 21) : path)

export default function ModGraphViz({ preset = 'basic', graph, title }: ModGraphVizProps) {
  const def = PRESETS[preset] ?? PRESETS.basic
  const g = graph ?? def.graph
  const [upgraded, setUpgraded] = useState(false)
  const result = useMemo(() => {
    try {
      return runMvs(g, upgraded)
    } catch (e) {
      return { error: (e as Error).message }
    }
  }, [g, upgraded])
  const steps = 'error' in result ? [] : result.steps
  const s = useStepper(steps.length, 1300)
  const { reset } = s
  useEffect(() => reset(), [result, reset])
  const reduced = useReducedMotion()
  const marker = 'mg-' + useId().replace(/:/g, '')

  const frameTitle = title ?? (graph ? 'Module graph and minimal version selection' : def.title)
  const fidelityNote =
    'The selection follows the MVS algorithm of the Go Modules Reference for the graph shown. Not modeled: module graph pruning (go ≥ 1.17), exclude, replace and retract. Example modules other than rsc.io/* and golang.org/x/text are made up.'
  if ('error' in result) {
    return (
      <VizFrame title={frameTitle} fidelity="exact" fidelityNote={fidelityNote}>
        <p className="text-sm text-err">Invalid module graph: {result.error}</p>
      </VizFrame>
    )
  }

  // ---- layout
  const curDs: string[] = [] // paths of the edges being followed this step (filled while drawing edges)
  const root = mainKey(g)
  const cols = [{ path: g.main, versions: [''] }, ...result.paths.map((p) => ({
    path: p,
    versions: [...new Set(g.modules.filter((m) => m.path === p).map((m) => m.version))].sort(compareVersions),
  }))]
  const widths = cols.map((c, i) => Math.max(112, (i === 0 ? 'main module'.length : Math.max(...c.versions.map((v) => v.length + 3))) * CH + 18, Math.min(short(c.path).length, 22) * CH * 0.92))
  const xs: number[] = []
  widths.reduce((x, w, i) => ((xs[i] = x), x + w + COL_GAP), 8)
  const pos = new Map<string, { x: number; y: number; w: number }>()
  cols.forEach((c, i) =>
    c.versions.forEach((v, r) => pos.set(i === 0 ? root : `${c.path}@${v}`, { x: xs[i], y: TOP + r * ROW, w: widths[i] })),
  )
  const W = xs[xs.length - 1] + widths[widths.length - 1] + 12
  const H = TOP + Math.max(...cols.map((c) => c.versions.length)) * ROW + 4

  const idx = Math.min(s.index, steps.length - 1)
  const step = steps[idx]
  const final = idx === steps.length - 1
  const visited = new Set(step.visited)
  const traversed = new Set(step.traversed)
  const curEdges = new Set(step.visit ? step.edges.map((e) => `${step.visit}>${e}`) : [])
  const allEdges: { key: string; from: string; to: string }[] = []
  for (const [k, rs] of result.reqs) for (const r of rs) allEdges.push({ key: `${k}>${r}`, from: k, to: r })

  const label = (k: string) => (k === root ? `${g.main} (main)` : `${splitMod(k).path} ${splitMod(k).version}`)
  const requirers = (k: string) => step.visited.filter((v) => result.reqs.get(v)?.includes(k) && v !== k)

  let note: string
  let tone: 'info' | 'ok' = 'info'
  if (idx === 0) {
    note = `MVS starts at the main module \`${g.main}\` and walks its \`require\` edges. Every module version it reaches is visited once; per module path it remembers the **highest** version seen. Press ▶ or →.`
  } else if (final) {
    tone = 'ok'
    note = `Done. Each module path gets the highest version reached anywhere in the graph: ${Object.entries(result.selected)
      .map(([p, v]) => `\`${p} ${v}\``)
      .join(', ')}. Versions nobody requires are ignored, even when newer. This is the build list that \`go list -m all\` prints.`
  } else if (step.visit === root) {
    note = `Visit the main module. Its go.mod requires ${step.edges.map((e) => `\`${e.replace('@', ' ')}\``).join(', ') || 'nothing'}.`
  } else {
    const { path, version } = splitMod(step.visit!)
    const by = requirers(step.visit!).map(label)
    const r = step.raised
    const verdict = r
      ? r.from
        ? `**${version} is higher than ${r.from}**, so the maximum for \`${path}\` rises to ${version}.`
        : `First version of \`${path}\` seen, so it is the maximum so far.`
      : `${version} is **lower** than the maximum so far (${step.max[path]}). It is still visited, because its requirements count, but it will not be selected.`
    note = `Visit \`${path} ${version}\` (required by ${by.map((b) => `\`${b}\``).join(', ')}). ${verdict} ${
      step.edges.length ? `It requires ${step.edges.map((e) => `\`${e.replace('@', ' ')}\``).join(', ')}.` : 'It requires nothing else.'
    }`
  }

  const nodeState = (k: string) => {
    if (k === root) return visited.has(k) ? 'main' : 'main-pending'
    const { path, version } = splitMod(k)
    if (k === step.visit) return 'current'
    if (!visited.has(k)) return 'unvisited'
    return step.max[path] === version ? (final ? 'selected' : 'max') : 'older'
  }

  const mainReqs = mainRequires(g, upgraded)
  return (
    <VizFrame
      title={frameTitle}
      fidelity="exact"
      fidelityNote={fidelityNote}
      footer={
        <Legend
          items={[
            { entity: 'func', label: 'main module', shape: '▤' },
            { entity: 'var', label: 'visited module version', shape: '▭' },
            { entity: 'heap', label: 'never required (dashed)', shape: '⬚' },
          ]}
        />
      }
    >
      <div tabIndex={0} onKeyDown={stepperKeys(s)} aria-label="Module graph. Use left and right arrow keys to step." className="space-y-3 rounded-lg outline-offset-4 [font-variant-ligatures:none]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <StepControls s={s} label="MVS steps" />
          {g.upgrade && (
            <label className="flex items-center gap-1.5 text-xs text-ink-2">
              <input type="checkbox" checked={upgraded} onChange={(e) => setUpgraded(e.target.checked)} className="accent-[var(--accent)]" />
              run <code className="rounded bg-surface-2 px-1 font-mono text-ink">{g.upgrade.command}</code>
            </label>
          )}
        </div>
        {!graph && (
          <p className="text-sm text-ink-2">
            <InlineMd text={def.about} />
          </p>
        )}
        <NoteBox tone={tone}>
          <span className="mr-1.5 font-mono text-[11px] text-ink-3">
            {idx + 1}/{steps.length}
          </span>
          <InlineMd text={note} />
        </NoteBox>

        <div className="overflow-x-auto rounded-lg border border-line bg-surface-2/40">
          <svg role="img" aria-label={`Requirement graph of ${g.main}. ${final ? 'Selected: ' + result.buildList.slice(1).join(', ') : ''}`} width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="block font-mono text-[11.5px]">
            <defs>
              <marker id={marker} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                <path d="M 0 0 L 10 5 L 0 10 z" fill="var(--ink-3)" />
              </marker>
            </defs>
            {cols.map((c, i) => (
              <text key={c.path} x={xs[i] + 2} y={20} className="fill-ink-3 text-[11px]">
                <title>{c.path}</title>
                {i === 0 ? 'main module' : short(c.path)}
              </text>
            ))}
            {allEdges.map((e) => {
              const a = pos.get(e.from)
              const b = pos.get(e.to)
              if (!a || !b) return null
              const cur = curEdges.has(e.key)
              const done = traversed.has(e.key)
              const sx = a.x + a.w
              const sy = a.y + NODE_H / 2
              const ex = b.x
              const ey = b.y + NODE_H / 2
              const back = ex <= sx
              const d = back
                ? `M ${sx} ${sy} C ${sx + 40} ${sy - 30}, ${ex - 40} ${ey - 30}, ${ex - 2} ${ey}`
                : `M ${sx} ${sy} C ${sx + COL_GAP * 0.6} ${sy}, ${ex - COL_GAP * 0.6} ${ey}, ${ex - 2} ${ey}`
              if (cur) curDs.push(d)
              return (
                <path
                  key={e.key}
                  d={d}
                  fill="none"
                  stroke={cur ? 'var(--accent)' : done ? 'var(--ink-3)' : 'var(--line)'}
                  strokeWidth={cur ? 2.4 : done ? 1.5 : 1.2}
                  strokeDasharray={done || cur ? undefined : '4 3'}
                  markerEnd={`url(#${marker})`}
                  style={{ transition: reduced ? 'none' : 'stroke 250ms' }}
                />
              )
            })}
            {[...pos.entries()].map(([k, p]) => {
              const st = nodeState(k)
              const isMain = k === root
              const ver = isMain ? 'main module' : splitMod(k).version
              const color = isMain ? entityColor.func : st === 'unvisited' ? entityColor.heap : entityColor.var
              const tag = st === 'selected' ? '✓' : st === 'max' || (st === 'current' && step.raised) ? '★' : st === 'older' && final ? '✕' : ''
              return (
                <g key={k} opacity={st === 'unvisited' ? 0.5 : 1} style={{ transition: reduced ? 'none' : 'opacity 250ms' }}>
                  <title>
                    {label(k)} —{' '}
                    {{ main: 'main module', 'main-pending': 'main module', current: 'being visited', unvisited: 'not reached: nobody requires this version', older: 'visited, but a higher version of this path is required elsewhere', max: 'highest version of this path so far', selected: 'selected' }[st]}
                  </title>
                  <rect
                    className="motion-paint"
                    x={p.x}
                    y={p.y}
                    width={p.w}
                    height={NODE_H}
                    rx={isMain ? 3 : 7}
                    fill={st === 'selected' || st === 'max' ? 'var(--accent-soft)' : 'var(--surface)'}
                    stroke={st === 'current' ? 'var(--accent)' : color}
                    strokeWidth={st === 'current' ? 3 : st === 'selected' ? 2.2 : 1.4}
                    strokeDasharray={st === 'unvisited' ? '4 3' : undefined}
                  />
                  {!isMain && <rect x={p.x} y={p.y + 3} width={4} height={NODE_H - 6} fill={color} />}
                  <text x={p.x + 10} y={p.y + NODE_H / 2 + 4} className={st === 'older' && final ? 'fill-ink-3' : 'fill-ink'} textDecoration={st === 'older' && final ? 'line-through' : undefined}>
                    {ver}
                  </text>
                  {tag && (
                    <text x={p.x + p.w - 8} y={p.y + NODE_H / 2 + 4} textAnchor="end" className={tag === '✕' ? 'fill-ink-3' : 'fill-accent'} fontWeight={700}>
                      {tag}
                    </text>
                  )}
                </g>
              )
            })}
            <StepTokens ds={curDs} stepKey={s.index} />
          </svg>
        </div>
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-ink-2">
          <li><span className="font-bold text-accent">★</span> highest version so far</li>
          <li><span className="font-bold text-accent">✓</span> selected</li>
          <li><span className="text-ink-3 line-through">v1.3.0</span> <span className="text-ink-3">✕</span> visited, not selected</li>
          <li><span className="rounded border-2 border-accent px-1">box</span> being visited</li>
        </ul>

        <div className="grid gap-3 sm:grid-cols-2">
          <Panel title="go.mod (main module)" icon="▤">
            <pre className="overflow-x-auto rounded-lg border border-line bg-surface-2/70 px-3 py-2 font-mono text-[12px] leading-relaxed text-ink">
              {`module ${g.main}\n\ngo 1.27\n\nrequire (\n${mainReqs.map((r) => `\t${r.replace('@', ' ')}`).join('\n')}\n)`}
            </pre>
          </Panel>
          <Panel title="$ go list -m all" icon="⌨">
            <pre aria-live="polite" className="overflow-x-auto rounded-lg border border-line bg-surface-2/70 px-3 py-2 font-mono text-[12px] leading-relaxed text-ink">
              {final ? result.buildList.join('\n') : <span className="text-ink-3 italic">(finish the walk to see the build list)</span>}
            </pre>
          </Panel>
        </div>
      </div>
    </VizFrame>
  )
}

/** Tokens run along the requirement edges followed in this step (instant/none under reduced motion). */
function StepTokens({ ds, stepKey }: { ds: string[]; stepKey: number }) {
  const pk = useRef<PacketLayerHandle>(null)
  useEffect(() => {
    for (const d of ds) pk.current?.send({ d, duration: 560, color: 'var(--accent)', size: 4.5 })
  }, [stepKey]) // eslint-disable-line react-hooks/exhaustive-deps
  return <PacketLayer ref={pk} routes={[]} />
}
