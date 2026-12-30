/**
 * Concurrency playground: goroutines, channels, select, mutexes, WaitGroups,
 * plus a conceptual G-M-P scheduler view. Programs run in a deterministic
 * discrete-event simulator (c/sim.ts); a seed picks one interleaving.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import type { ConcurrencyVizProps } from '../types/viz.ts'
import { Legend, StepControls, VizFrame, useReducedMotion, useStepper } from './kit.tsx'
import { simulate } from './c/sim.ts'
import { SCENARIOS, defaultParams, type Params } from './c/scenarios.ts'
import SchedView from './c/SchedView.tsx'
import { useFlip } from './c/flip.ts'
import { AnimatedNumber } from './motion.tsx'
import {
  CELL_LEGEND,
  CellSwatch,
  ChannelPipe,
  CodePane,
  EventLog,
  GChip,
  KEYFRAMES,
  Lanes,
  NumberField,
  Padlock,
  Panel,
  Prose,
  SmallBtn,
  ValChip,
  cx,
  FIDELITY_NOTE,
  SeedControl,
} from './c/ui.tsx'

export default function ConcurrencyViz(props: ConcurrencyVizProps) {
  if (props.scenario === 'scheduler') return <SchedView workers={props.workers} />
  if (!(props.scenario in SCENARIOS)) return <p className="text-err">Unknown concurrency scenario: {String(props.scenario)}</p>
  return <ProgramViz key={props.scenario} {...props} />
}

function ProgramViz(props: ConcurrencyVizProps) {
  const def = SCENARIOS[props.scenario as keyof typeof SCENARIOS]
  const [params, setParams] = useState<Params>(() => defaultParams(def, props))
  const [seed, setSeed] = useState(def.seed)
  const reduced = useReducedMotion()
  const built = useMemo(() => def.build(params), [def, params])
  const snaps = useMemo(() => simulate(built.prog, seed), [built, seed])
  const s = useStepper(snaps.length, 900)
  const { reset } = s
  useEffect(() => reset(), [snaps, reset])

  const snap = snaps[Math.min(s.index, snaps.length - 1)]
  const prev = s.index > 0 ? snaps[s.index - 1] : undefined
  const atEnd = s.index >= snaps.length - 1
  const final = snaps[snaps.length - 1]
  const verdict = atEnd && built.check ? built.check(final) : undefined
  const madeChans = snap.chans.filter((c) => c.made)
  // Values taken out of each channel's buffer up to this step (stable identity for gliding values).
  const deqAt = useMemo(() => {
    const out: Record<string, number>[] = []
    const n: Record<string, number> = {}
    for (const sn of snaps) {
      if (sn.transfer && sn.transfer.from === -1) n[sn.transfer.ch] = (n[sn.transfer.ch] ?? 0) + 1
      out.push({ ...n })
    }
    return out
  }, [snaps])
  const deq = deqAt[Math.min(s.index, snaps.length - 1)] ?? {}
  // Lock owners / wait queues: a goroutine glides from the queue to the owner slot.
  const syncRef = useRef<HTMLDivElement>(null)
  useFlip(syncRef, snap)
  const set = (p: Partial<Params>) => setParams((x) => ({ ...x, ...p }))

  return (
    <VizFrame
      title={def.title}
      fidelity="model"
      fidelityNote={FIDELITY_NOTE}
      footer={<span className="text-xs">{FIDELITY_NOTE} Goroutine numbers are the simulator's (main is always goroutine 1 in real Go too); one tick is an abstract time unit.</span>}
    >
      <style>{KEYFRAMES}</style>
      <div className="space-y-3">
        {/* controls */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <StepControls s={s} label="Simulation controls" />
          <SmallBtn onClick={() => s.setIndex(snaps.length - 1)} label="Jump to the end of the run">
            <span aria-hidden>⏭</span> End
          </SmallBtn>
          <SeedControl seed={seed} setSeed={setSeed} />
          {def.workers && (
            <NumberField label={def.workers.label} value={params.workers} min={def.workers.min} max={def.workers.max} onChange={(v) => set({ workers: v })} />
          )}
          {def.buffer && (
            <NumberField label={def.buffer.label} value={params.buffer} min={def.buffer.min} max={def.buffer.max} onChange={(v) => set({ buffer: v })} />
          )}
          {def.toggle && (
            <label className="flex items-center gap-1.5 text-xs text-ink-2">
              <input type="checkbox" checked={params.fix} onChange={(e) => set({ fix: e.target.checked })} className="accent-[var(--accent)]" />
              {def.toggle.label}
            </label>
          )}
        </div>

        <details open className="rounded-lg border border-line bg-surface-2/50 text-sm text-ink-2">
          <summary className="cursor-pointer select-none px-3 py-1.5 font-medium text-ink-2 hover:text-ink">What is going on</summary>
          <div className="space-y-1.5 px-3 pb-3 leading-relaxed">
            {def.explain.map((p, i) => (
              <p key={i}>
                <Prose text={p} />
              </p>
            ))}
          </div>
        </details>

        {/* now */}
        <p className="min-h-5 rounded-md bg-surface-2 px-2 py-1 font-mono text-xs text-ink" aria-live="polite">
          {snap.events.length ? snap.events.map((e) => e.text).join('  ·  ') : `t=${snap.t} (no goroutine can run: waiting for a timer)`}
        </p>

        <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
          <Panel title="Go source (markers: where each goroutine is)">
            <CodePane source={built.source} snap={snap} prev={prev} />
          </Panel>
          <div className="space-y-3">
            {(madeChans.length > 0 || snap.mutexes.length > 0 || snap.rwmutexes.length > 0 || snap.wgs.length > 0 || snap.vars.length > 0) && (
              <Panel title="Shared state">
                <div className="space-y-3">
                  {madeChans.map((c) => (
                    <ChannelPipe key={c.name} c={c} snap={snap} reduced={reduced} deq={deq[c.name] ?? 0} />
                  ))}
                  <div ref={syncRef} className="space-y-3 empty:hidden">
                  {snap.mutexes.map((m) => (
                    <div key={m.name} className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="flex items-center gap-1 rounded-md border-2 border-e-lock px-1.5 py-0.5">
                        <Padlock locked={m.owner !== null} />
                        <span className="font-mono font-semibold text-e-lock">{m.name}</span>
                      </span>
                      <span className="text-ink-2">
                        {m.owner !== null ? (
                          <>
                            locked by <GChip id={m.owner} flip={`${m.name}:g${m.owner}`} strong />
                          </>
                        ) : (
                          'unlocked'
                        )}
                      </span>
                      <span className="text-ink-3">wait queue:</span>
                      {m.waitq.length ? m.waitq.map((id) => <GChip key={id} id={id} flip={`${m.name}:g${id}`} suffix={<span aria-hidden>⏸</span>} />) : <span className="text-ink-3">empty</span>}
                    </div>
                  ))}
                  {snap.rwmutexes.map((m) => (
                    <div key={m.name} className="space-y-1 text-xs" role="group" aria-label={`RWMutex ${m.name}`}>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="flex items-center gap-1 rounded-md border-2 border-e-lock px-1.5 py-0.5">
                          <Padlock locked={m.writer !== null || m.readers.length > 0} />
                          <span className="font-mono font-semibold text-e-lock">{m.name}</span>
                          <span className="font-mono text-ink-3">RWMutex</span>
                        </span>
                        <span className="text-ink-2">
                          {m.writer !== null ? (
                            <>
                              write-locked by <GChip id={m.writer} flip={`${m.name}:g${m.writer}`} strong /> (alone)
                            </>
                          ) : m.readers.length ? (
                            `read-locked by ${m.readers.length} reader${m.readers.length > 1 ? 's' : ''}`
                          ) : (
                            'unlocked'
                          )}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 pl-1">
                        <span className="text-ink-3">readers holding (RLock):</span>
                        {m.readers.length ? m.readers.map((id) => <GChip key={id} id={id} flip={`${m.name}:g${id}`} strong />) : <span className="text-ink-3">none</span>}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 pl-1">
                        <span className="text-ink-3">waiting in Lock (writers):</span>
                        {m.waitW.length ? (
                          m.waitW.map((id) => <GChip key={id} id={id} flip={`${m.name}:g${id}`} suffix={<span aria-hidden>⏸</span>} title={`G${id} blocked in Lock`} />)
                        ) : (
                          <span className="text-ink-3">none</span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 pl-1">
                        <span className="text-ink-3">waiting in RLock (readers):</span>
                        {m.waitR.length ? (
                          m.waitR.map((id) => <GChip key={id} id={id} flip={`${m.name}:g${id}`} suffix={<span aria-hidden>⏸</span>} title={`G${id} blocked in RLock`} />)
                        ) : (
                          <span className="text-ink-3">none</span>
                        )}
                        {m.waitR.length > 0 && m.writer === null && m.waitW.length > 0 && (
                          <span className="text-ink-2">(behind the waiting writer: writer preference)</span>
                        )}
                      </div>
                    </div>
                  ))}
                  {snap.wgs.map((w) => (
                    <div key={w.name} className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="rounded-md border-2 border-e-lock px-1.5 py-0.5 font-mono text-e-lock">
                        <span className="font-semibold">{w.name}</span> counter{' '}
                        <AnimatedNumber value={w.n} className="text-sm font-bold text-ink" />
                      </span>
                      <span className="text-ink-3">Wait()-ing:</span>
                      {w.waiters.length ? w.waiters.map((id) => <GChip key={id} id={id} flip={`${w.name}:g${id}`} suffix={<span aria-hidden>⏸</span>} />) : <span className="text-ink-3">none</span>}
                    </div>
                  ))}
                  </div>
                  {snap.vars.map((v) => (
                    <div key={v.name} className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-mono text-ink-2">var {v.name}</span>
                      <span
                        key={String(v.val)}
                        className={cx('inline-flex rounded-md', prev && prev.vars.find((x) => x.name === v.name)?.val !== v.val && 'motion-flash')}
                      >
                        <ValChip v={v.val} />
                      </span>
                      {v.lastBy && <span className="text-ink-3">last written by G{v.lastBy}</span>}
                      {snap.gs
                        .filter((g) => g.env.tmp !== undefined && g.status !== 'done')
                        .map((g) => (
                          <span key={g.id} className="text-ink-3">
                            G{g.id}.tmp={String(g.env.tmp)}
                          </span>
                        ))}
                    </div>
                  ))}
                </div>
              </Panel>
            )}
            <Panel title="Program output">
              <pre className="max-h-72 overflow-auto whitespace-pre-wrap font-mono text-xs leading-5 text-ink" aria-label="Program output">
                {snap.output.join('\n') || <span className="text-ink-3">(nothing printed yet)</span>}
                {snap.ended && snap.ended.kind !== 'exit' && (
                  <span className="mt-1 block text-err">
                    {(snap.output.length ? '\n' : '') + snap.ended.message.join('\n')}
                  </span>
                )}
                {snap.ended?.kind === 'exit' && <span className="mt-1 block text-ink-3">{'\n[program exited]'}</span>}
              </pre>
              {verdict && (
                <p className={cx('mt-2 flex gap-1.5 text-xs font-medium', verdict.ok ? 'text-ok' : 'text-err')}>
                  <span aria-hidden>{verdict.ok ? '✓' : '✗'}</span>
                  {verdict.text}
                </p>
              )}
            </Panel>
          </div>
        </div>

        <Panel title="Goroutines over time (one lane each)">
          <Lanes snaps={snaps} index={Math.min(s.index, snaps.length - 1)} />
          <ul className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-ink-2">
            {CELL_LEGEND.map((l) => (
              <li key={l.c} className="flex items-center gap-1">
                <CellSwatch c={l.c} />
                {l.label}
              </li>
            ))}
          </ul>
        </Panel>

        <Panel title="Event log">
          <EventLog snaps={snaps} index={Math.min(s.index, snaps.length - 1)} />
        </Panel>

        <Legend
          items={[
            { entity: 'gor', label: 'goroutine', shape: '●' },
            { entity: 'chan', label: 'channel', shape: '⊂⊃' },
            { entity: 'lock', label: 'mutex / RWMutex / WaitGroup', shape: '▣' },
            { entity: 'var', label: 'value', shape: '▭' },
          ]}
        />
      </div>
    </VizFrame>
  )
}
