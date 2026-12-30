/**
 * Distributed systems lab: one guided experiment on top of the deterministic
 * simulator in engine.ts. A run is replayed from (config, seed, injected
 * actions); injecting a failure appends an action at the current tick, so the
 * past stays identical and the future reacts.
 */
import { useEffect, useMemo, useState } from 'react'
import type { DistExperiment, DistVizProps } from '../../types/viz.ts'
import { CodeBlock } from '../../components/CodeBlock.tsx'
import { Legend, StepControls, VizFrame, useReducedMotion, useStepper } from '../../viz/kit.tsx'
import { AnimatedNumber, DUR, useReplayClass } from '../../viz/motion.tsx'
import { run, type Action, type OptVal, type RunCfg } from './engine.ts'
import { EXPERIMENTS, META, SNIPPETS, defaultOpts, type OptDef } from './content.ts'
import { Banner, Btn, Chart, DataTable, EventLog, NetworkView, NodeCard, OpsTable, Panel, Prose, cx } from './ui.tsx'

const FIDELITY_NOTE =
  'Simulation: simplified protocols in abstract time units with seeded randomness. It shows mechanisms and failure modes, not real-world timings or performance.'
const TICK_MS = 320
const HORIZON_STEP = 300
const HORIZON_MAX = 3000

type Injectable = Action extends infer A ? (A extends { t: number } ? Omit<A, 't'> : never) : never

export default function DistViz(props: DistVizProps) {
  if (!(props.experiment in META)) return <p className="text-err">Unknown distributed-systems experiment: {String(props.experiment)}</p>
  return <DistLab key={`${props.experiment}|${props.seed ?? 1}`} experiment={props.experiment} nodes={props.nodes} seed={props.seed} />
}

export function DistLab({ experiment, nodes: nodesProp, seed: seedProp, full }: { experiment: DistExperiment; nodes?: number; seed?: number; full?: boolean }) {
  const meta = META[experiment]
  const exp = EXPERIMENTS[experiment]
  const reduced = useReducedMotion()
  const clampNodes = (n: number) => (meta.nodes ? Math.min(meta.nodes.max, Math.max(meta.nodes.min, n)) : 3)
  const [seed, setSeed] = useState(() => (seedProp && seedProp >= 1 ? Math.floor(seedProp) : 1))
  const [nodes, setNodes] = useState(() => clampNodes(nodesProp ?? meta.nodes?.def ?? 3))
  const [opts, setOpts] = useState<Record<string, OptVal>>(() => defaultOpts(meta))
  const [actions, setActions] = useState<Action[]>([])
  const [horizon, setHorizon] = useState(HORIZON_STEP)
  const [selected, setSelected] = useState<string | null>(null)
  const [sides, setSides] = useState<Record<string, number>>({})
  const [link, setLink] = useState<{ a: string; b: string; lat: number }>({ a: '', b: '', lat: 15 })

  const cfg: RunCfg = useMemo(() => ({ seed, nodes, net: meta.net, opts }), [seed, nodes, meta.net, opts])
  const result = useMemo(() => run(exp, cfg, actions, horizon), [exp, cfg, actions, horizon])
  const { frames, log, ops } = result
  const s = useStepper(frames.length, TICK_MS)
  const idx = Math.min(s.index, frames.length - 1)
  const frame = frames[idx]

  useEffect(() => {
    if (idx >= horizon - 40 && horizon < HORIZON_MAX) setHorizon((h) => Math.min(HORIZON_MAX, h + HORIZON_STEP))
  }, [idx, horizon])

  // Links: every pair that ever exchanged a message in this run, plus declared edges.
  const links = useMemo(() => {
    const set = new Map<string, [string, string]>()
    const add = (a: string, b: string) => {
      const k = a < b ? a + '|' + b : b + '|' + a
      if (!set.has(k)) set.set(k, [a, b])
    }
    for (const f of frames) {
      for (const e of f.edges) add(e.from, e.to)
      for (const m of f.msgs) add(m.from, m.to)
    }
    return [...set.values()]
  }, [frames])

  const names = useMemo(() => new Map(frame.nodes.map((n) => [n.id, n.name])), [frame.nodes])
  const buttons = exp.buttons?.(cfg) ?? []
  const controllable = frame.nodes.filter((n) => !n.fixed)

  const inject = (a: Injectable) => {
    const t = idx
    setActions((prev) => {
      const kept = prev.filter((p) => p.t < t || (p.t === t && !(a.kind === 'net' && p.kind === 'net')))
      const merged = a.kind === 'net' ? { ...a, net: { ...(prev.find((p) => p.t === t && p.kind === 'net') as Extract<Action, { kind: 'net' }> | undefined)?.net, ...a.net } } : a
      return [...kept, { ...merged, t } as Action]
    })
  }
  const later = actions.filter((a) => a.t > idx).length
  const hasOps = ops.length > 0 || frame.tables.length > 0

  const setOpt = (k: string, v: OptVal) => setOpts((o) => ({ ...o, [k]: v }))

  const describe = (a: Action): string => {
    const nm = (id: string) => names.get(id) ?? id
    switch (a.kind) {
      case 'crash':
        return `crash ${nm(a.node)}`
      case 'restart':
        return `restart ${nm(a.node)} (${a.durable ? 'durable' : 'empty'})`
      case 'pause':
        return `pause ${nm(a.node)} ${a.ticks}t`
      case 'skew':
        return `clock ${nm(a.node)} ${a.skew >= 0 ? '+' : ''}${a.skew}`
      case 'partition': {
        const g = new Map<number, string[]>()
        for (const n of frame.nodes) {
          const k = a.groups[n.id] ?? 0
          g.set(k, [...(g.get(k) ?? []), n.name])
        }
        return 'partition ' + [...g.values()].map((x) => x.join(',')).join(' | ')
      }
      case 'heal':
        return 'heal partition'
      case 'net':
        return 'network ' + Object.entries(a.net).map(([k, v]) => `${k}=${k === 'loss' ? Math.round((v as number) * 100) + '%' : v}`).join(' ')
      case 'link':
        return `link ${nm(a.a)}–${nm(a.b)} ${a.latency ?? 'default'}`
      case 'custom':
        return buttons.find((b) => b.id === a.id && b.arg === a.arg)?.label ?? a.id
    }
  }

  const pendingSides = (id: string) => sides[id] ?? frame.nodes.find((n) => n.id === id)?.group ?? 0
  const maxSides = controllable.length >= 5 ? 3 : 2

  return (
    <VizFrame
      title={meta.title}
      fidelity="model"
      fidelityNote={FIDELITY_NOTE}
      footer={<span className="text-xs">{FIDELITY_NOTE} Time unit: 1 tick. Same seed + same injected failures = same run.</span>}
    >
      <div className="space-y-3">
        {/* Guided scenario */}
        <div className="grid gap-3 md:grid-cols-2">
          <div className="space-y-2 rounded-lg border border-line bg-surface-2/50 p-3 text-sm text-ink-2">
            <p>
              <span className="font-semibold text-ink">Goal: </span>
              {meta.goal}
            </p>
            <div>
              <p className="font-semibold text-ink">Try this</p>
              <ol className="ml-5 list-decimal space-y-0.5">
                {meta.steps.map((x, i) => (
                  <li key={i}>
                    <Prose text={x} />
                  </li>
                ))}
              </ol>
            </div>
            <div>
              <p className="font-semibold text-ink">What you should observe</p>
              <ul className="ml-5 list-disc space-y-0.5">
                {meta.observe.map((x, i) => (
                  <li key={i}>
                    <Prose text={x} />
                  </li>
                ))}
              </ul>
            </div>
          </div>
          <div className="space-y-2">
            <details className="rounded-lg border border-line bg-surface text-sm text-ink-2" open={full}>
              <summary className="cursor-pointer select-none px-3 py-1.5 font-medium text-ink hover:text-accent">Explanation</summary>
              <div className="space-y-2 px-3 pb-3 leading-relaxed">
                {meta.explain.map((p, i) => (
                  <p key={i}>
                    <Prose text={p} />
                  </p>
                ))}
                {meta.refs && (
                  <p className="text-xs">
                    Further reading:{' '}
                    {meta.refs.map((r, i) => (
                      <span key={r.url}>
                        {i > 0 && ' · '}
                        <a href={r.url} target="_blank" rel="noreferrer" className="text-accent underline underline-offset-2">
                          {r.label}
                        </a>
                      </span>
                    ))}
                  </p>
                )}
              </div>
            </details>
            <section className="rounded-lg border border-warn/40 bg-warn/5 px-3 py-2 text-xs text-ink-2" aria-label="Assumptions">
              <p className="mb-1 font-semibold text-warn">
                <span aria-hidden>◐ </span>Assumptions (simulation)
              </p>
              <ul className="ml-4 list-disc space-y-0.5">
                {meta.assumptions.map((a, i) => (
                  <li key={i}>{a}</li>
                ))}
              </ul>
            </section>
          </div>
        </div>

        {/* Run controls */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <StepControls s={s} label="Simulation controls" />
          <span className="font-mono text-xs text-ink">t = {frame.t}</span>
          <div className="flex items-center gap-1.5">
            <Btn onClick={() => setSeed(1 + Math.floor(Math.random() * 9999))} label="Pick a new random seed (different latencies, timeouts, workload)">
              <span aria-hidden>⤨</span> Reshuffle seed
            </Btn>
            <label className="flex items-center gap-1 text-xs text-ink-2">
              seed
              <input
                type="number"
                min={1}
                max={99999}
                value={seed}
                onChange={(e) => {
                  const v = Math.floor(Number(e.target.value))
                  if (Number.isFinite(v) && v >= 1) setSeed(v)
                }}
                className="w-16 rounded border border-line bg-surface px-1 py-0.5 font-mono text-xs text-ink"
              />
            </label>
          </div>
          <Btn
            onClick={() => {
              setActions([])
              setSides({})
            }}
            label="Remove every injected failure"
            disabled={!actions.length}
          >
            Clear injected failures
          </Btn>
        </div>

        {/* Options */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-line px-3 py-2">
          <span className="text-xs font-semibold text-ink-3">Setup (replays the run)</span>
          {meta.nodes && <OptControl d={{ key: '__nodes', label: meta.nodes.label, type: 'range', min: meta.nodes.min, max: meta.nodes.max, def: meta.nodes.def }} v={nodes} set={(_, v) => setNodes(clampNodes(Number(v)))} />}
          {meta.options.map((d) => (
            <OptControl key={d.key} d={d} v={opts[d.key]} set={setOpt} max={d.key === 'W' || d.key === 'R' ? nodes : undefined} />
          ))}
        </div>

        <Banner b={frame.banner} />

        <div className="grid items-start gap-3 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
          {/* Network */}
          <Panel title={`Cluster at t=${frame.t}`} right={<span className="text-[11px] text-ink-3"><AnimatedNumber value={frame.msgs.length} duration={DUR.fast} /> in flight</span>}>
            <NetworkView frame={frame} links={links} reduced={reduced} tickMs={TICK_MS / s.speed} selected={selected} onSelect={(id) => setSelected((x) => (x === id ? null : id))} />
            <TickNote
              text={log
                .slice(0, frame.logLen)
                .filter((e) => e.t === frame.t)
                .map((e) => e.text)
                .join('  ·  ')}
            />
            <div className="mt-2">
              <Legend
                items={[
                  { entity: 'db', label: 'replica / storage', shape: '◯' },
                  { entity: 'func', label: 'service / coordinator', shape: '◯' },
                  { entity: 'req', label: 'client · message (dashed = will be lost)', shape: '✉' },
                  { entity: 'lock', label: 'lock service', shape: '◯' },
                  { entity: 'chan', label: 'queue / spare', shape: '◯' },
                ]}
              />
              <p className="mt-1 text-[11px] text-ink-3">Hatched + ✕ DOWN = crashed · dotted ring = paused · red dashed link with “✕ cut” = partition · click a node to select it.</p>
            </div>
          </Panel>

          {/* Failure injection */}
          <Panel title="Inject failures (at the current tick)">
            <div className="space-y-3">
              {buttons.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {buttons.map((b) => (
                    <Btn key={b.id + (b.arg ?? '')} onClick={() => inject({ kind: 'custom', id: b.id, arg: b.arg })} label={b.help ?? b.label}>
                      {b.label}
                    </Btn>
                  ))}
                </div>
              )}
              {controllable.length > 0 && (
                <div className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
                  {controllable.map((n) => (
                    <NodeCard key={n.id} n={n} selected={selected === n.id}>
                      <div className="mt-1 flex flex-wrap gap-1">
                        {n.up ? (
                          <>
                            <Btn tone="danger" onClick={() => inject({ kind: 'crash', node: n.id })} label={`Crash ${n.name}`}>
                              Crash
                            </Btn>
                            <Btn onClick={() => inject({ kind: 'pause', node: n.id, ticks: 30 })} label={`Pause ${n.name} for 30 ticks (GC / VM freeze)`}>
                              Pause 30
                            </Btn>
                          </>
                        ) : (
                          <>
                            <Btn tone="ok" onClick={() => inject({ kind: 'restart', node: n.id, durable: true })} label={`Restart ${n.name} keeping ${meta.durable ?? 'durable state'}`}>
                              Restart (keep {meta.durable ?? 'disk'})
                            </Btn>
                            <Btn onClick={() => inject({ kind: 'restart', node: n.id, durable: false })} label={`Restart ${n.name} with empty state`}>
                              Restart empty
                            </Btn>
                          </>
                        )}
                        {meta.network && (
                          <Btn
                            onClick={() => setSides((x) => ({ ...x, [n.id]: (pendingSides(n.id) + 1) % maxSides }))}
                            label={`Partition side for ${n.name}: ${['A', 'B', 'C'][pendingSides(n.id)]} (click to change, then Apply)`}
                            pressed={pendingSides(n.id) !== 0}
                          >
                            side {['A', 'B', 'C'][pendingSides(n.id)]}
                          </Btn>
                        )}
                        {meta.skew && (
                          <label className="flex items-center gap-1 text-[11px] text-ink-2">
                            clock
                            <select
                              value={n.skew}
                              onChange={(e) => inject({ kind: 'skew', node: n.id, skew: Number(e.target.value) })}
                              className="rounded border border-line bg-surface px-1 py-0.5 text-[11px] text-ink"
                              aria-label={`Clock skew of ${n.name}`}
                            >
                              {[...new Set([-20, -10, 0, 10, 20, 25, 50, n.skew])].sort((a, b) => a - b).map((v) => (
                                <option key={v} value={v}>
                                  {v > 0 ? '+' : ''}
                                  {v}
                                </option>
                              ))}
                            </select>
                          </label>
                        )}
                      </div>
                    </NodeCard>
                  ))}
                </div>
              )}
              {meta.network && (
                <div className="space-y-2 border-t border-line pt-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-xs text-ink-2">Partition:</span>
                    <Btn
                      onClick={() => {
                        const groups: Record<string, number> = {}
                        for (const n of frame.nodes) groups[n.id] = pendingSides(n.id)
                        // clients stay with their home node unless moved explicitly
                        for (const n of frame.nodes) if (n.fixed && n.home && sides[n.id] === undefined) groups[n.id] = pendingSides(n.home)
                        inject({ kind: 'partition', groups })
                      }}
                      label="Apply the partition chosen with the side buttons"
                      disabled={!controllable.some((n) => pendingSides(n.id) !== 0) && !Object.keys(sides).length}
                    >
                      Apply partition
                    </Btn>
                    <Btn
                      onClick={() => {
                        inject({ kind: 'heal' })
                        setSides({})
                      }}
                      label="Heal the partition"
                      disabled={!frame.partitioned}
                    >
                      Heal
                    </Btn>
                    {frame.nodes.some((n) => n.fixed && n.kind === 'client') && (
                      <span className="text-[11px] text-ink-3">
                        Clients:{' '}
                        {frame.nodes
                          .filter((n) => n.fixed && n.kind === 'client')
                          .map((n) => (
                            <button
                              key={n.id}
                              type="button"
                              onClick={() => setSides((x) => ({ ...x, [n.id]: (pendingSides(n.id) + 1) % maxSides }))}
                              className="mr-1 rounded border border-line px-1 hover:bg-surface-2"
                              aria-label={`Partition side for ${n.name}: ${['A', 'B', 'C'][pendingSides(n.id)]}`}
                            >
                              {n.name}: {['A', 'B', 'C'][pendingSides(n.id)]}
                            </button>
                          ))}
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                    <NetSlider label="latency" min={1} max={20} value={frame.net.latency} onChange={(v) => inject({ kind: 'net', net: { latency: v } })} />
                    <NetSlider label="jitter ±" min={0} max={10} value={frame.net.jitter} onChange={(v) => inject({ kind: 'net', net: { jitter: v } })} />
                    <NetSlider label="loss %" min={0} max={50} value={Math.round(frame.net.loss * 100)} onChange={(v) => inject({ kind: 'net', net: { loss: v / 100 } })} />
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 text-xs text-ink-2">
                    <span>Link latency:</span>
                    {(['a', 'b'] as const).map((k) => (
                      <select
                        key={k}
                        value={link[k]}
                        onChange={(e) => setLink((l) => ({ ...l, [k]: e.target.value }))}
                        aria-label={k === 'a' ? 'Link endpoint 1' : 'Link endpoint 2'}
                        className="rounded border border-line bg-surface px-1 py-0.5 text-xs text-ink"
                      >
                        <option value="">—</option>
                        {frame.nodes.map((n) => (
                          <option key={n.id} value={n.id}>
                            {n.name}
                          </option>
                        ))}
                      </select>
                    ))}
                    <input
                      type="number"
                      min={1}
                      max={60}
                      value={link.lat}
                      onChange={(e) => setLink((l) => ({ ...l, lat: Math.max(1, Math.min(60, Number(e.target.value) || 1)) }))}
                      aria-label="Link latency in ticks"
                      className="w-14 rounded border border-line bg-surface px-1 py-0.5 font-mono text-xs text-ink"
                    />
                    <Btn onClick={() => inject({ kind: 'link', a: link.a, b: link.b, latency: link.lat })} disabled={!link.a || !link.b || link.a === link.b} label="Set this link's base latency">
                      Set
                    </Btn>
                    <Btn onClick={() => inject({ kind: 'link', a: link.a, b: link.b, latency: null })} disabled={!link.a || !link.b || link.a === link.b} label="Reset this link to the default latency">
                      Reset
                    </Btn>
                  </div>
                </div>
              )}
              <div className="border-t border-line pt-2 text-xs text-ink-2">
                <p className="mb-1 font-semibold text-ink-3">Injected ({actions.length})</p>
                {actions.length === 0 ? (
                  <p className="text-ink-3">None yet. Injections happen at the tick you are viewing; going back in time and injecting replaces later injections.</p>
                ) : (
                  <ul className="max-h-28 space-y-0.5 overflow-auto font-mono text-[11px]">
                    {actions.map((a, i) => (
                      <li key={i} className={cx('flex items-center gap-2', a.t > idx && 'text-ink-3')}>
                        <span className="w-12 text-right">t={a.t}</span>
                        <span className="min-w-0 flex-1 truncate">{describe(a)}</span>
                        <button type="button" className="rounded px-1 text-ink-3 hover:bg-surface-2 hover:text-err" aria-label={`Remove injection at t=${a.t}: ${describe(a)}`} onClick={() => setActions((x) => x.filter((_, j) => j !== i))}>
                          ✕
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                {later > 0 && <p className="mt-1 text-[11px] text-warn">{later} injection(s) are later than the current tick; injecting now discards them.</p>}
              </div>
            </div>
          </Panel>
        </div>

        {/* Data */}
        <div className={cx('grid gap-3', hasOps && 'lg:grid-cols-2')}>
          {hasOps && <Panel title="Client operations (latest 8)">
            <OpsTable ops={ops} frame={frame} names={names} />
            {frame.tables.map((t) => (
              <div key={t.title} className="mt-3">
                <DataTable t={t} />
              </div>
            ))}
          </Panel>}
          <Panel title="Event log">
            <EventLog log={log} frame={frame} />
          </Panel>
        </div>

        {meta.charts.length > 0 && (
          <Panel title="Over time">
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {meta.charts.map((c) => (
                <Chart key={c.title} def={c} frames={frames} index={idx} />
              ))}
            </div>
          </Panel>
        )}

        <details className="rounded-lg border border-line">
          <summary className="cursor-pointer select-none px-3 py-1.5 text-sm font-medium text-ink hover:text-accent">In Go: {meta.snippetTitle}</summary>
          <div className="p-3">
            <p className="mb-2 text-xs text-ink-3">A compact, compilable sketch of the key mechanism (checked with Go 1.27). Production code adds persistence, metrics and error handling.</p>
            <CodeBlock code={SNIPPETS[experiment]} title={`${experiment}.go`} />
          </div>
        </details>
      </div>
    </VizFrame>
  )
}

/** What happened at this tick; slides in when the text changes (not on every tick). */
function TickNote({ text }: { text: string }) {
  const ref = useReplayClass<HTMLParagraphElement>(text)
  return (
    <p ref={ref} className="mt-1 min-h-4 font-mono text-[11px] text-ink-2" aria-live="polite">
      {text || '\u00a0'}
    </p>
  )
}

function OptControl({ d, v, set, max }: { d: OptDef; v: OptVal; set: (k: string, v: OptVal) => void; max?: number }) {
  if (d.type === 'toggle')
    return (
      <label className="flex items-center gap-1.5 text-xs text-ink-2" title={d.help}>
        <input type="checkbox" checked={!!v} onChange={(e) => set(d.key, e.target.checked)} className="accent-[var(--accent)]" />
        {d.label}
      </label>
    )
  if (d.type === 'select')
    return (
      <label className="flex items-center gap-1.5 text-xs text-ink-2" title={d.help}>
        {d.label}
        <select value={String(v)} onChange={(e) => set(d.key, e.target.value)} className="rounded border border-line bg-surface px-1 py-0.5 text-xs text-ink">
          {d.choices.map((c) => (
            <option key={c.value} value={c.value}>
              {c.label}
            </option>
          ))}
        </select>
      </label>
    )
  const hi = max ?? d.max
  const val = Math.min(Number(v), hi)
  return (
    <label className="flex items-center gap-1.5 text-xs text-ink-2" title={d.help}>
      {d.label}
      <input type="range" min={d.min} max={hi} step={d.step ?? 1} value={val} onChange={(e) => set(d.key, Number(e.target.value))} className="w-24 accent-[var(--accent)]" />
      <span className="w-7 font-mono text-ink">{val}</span>
    </label>
  )
}

function NetSlider({ label, min, max, value, onChange }: { label: string; min: number; max: number; value: number; onChange: (v: number) => void }) {
  return (
    <label className="flex items-center gap-1.5 text-xs text-ink-2">
      {label}
      <input type="range" min={min} max={max} value={value} onChange={(e) => onChange(Number(e.target.value))} className="w-20 accent-[var(--accent)]" />
      <span className="w-6 font-mono text-ink">{value}</span>
    </label>
  )
}
