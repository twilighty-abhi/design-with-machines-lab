/**
 * Conceptual G-M-P scheduler view (see sched.ts for what is modeled and what
 * is simplified).
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { Legend, StepControls, VizFrame, useStepper } from '../kit.tsx'
import { SLICE, simulateSched, type SchedG, type SchedSnap } from './sched.ts'
import { useFlip } from './flip.ts'
import { FIDELITY_NOTE, GChip, NumberField, Panel, Prose, SeedControl, SmallBtn, cx } from './ui.tsx'

const NOTES = [
  'CONCEPTUAL model of the runtime scheduler described in `runtime/proc.go` (design doc golang.org/s/go11sched). It shows the moving parts, not real timings.',
  '**G** = goroutine, **M** = OS thread, **P** = processor: the right to run Go code. An M needs a P to run Go code, so at most GOMAXPROCS goroutines run Go code at the same moment.',
  'Each P has a local run queue plus a `runnext` slot; there is one global queue. `go f()` puts the new G in the current P\'s `runnext`, and an idle P may be woken to share the work. A P that runs out of work checks the global queue, then steals half of another P\'s local queue.',
  'Fairness: every 61st scheduling round a P checks the global queue first. Goroutines that run too long are preempted (asynchronously since Go 1.14; sysmon asks for preemption after about 10ms) and go to the global queue.',
  'Blocking syscall: the G keeps its M, and sysmon hands the P to another M (handoffp) so other goroutines keep running. On return the G takes an idle P if one exists, otherwise it goes to the global queue and its M parks.',
  `Simplified here: discrete ticks; a time slice is ${SLICE} ticks and "syscall too long" is 1 tick; no network poller, GC, timers or limits on spinning threads.`,
]

function Rich({ text }: { text: string }) {
  const parts = text.split('**')
  return (
    <>
      {parts.map((p, i) => (i % 2 ? <strong key={i} className="text-ink">{p}</strong> : <Prose key={i} text={p} />))}
    </>
  )
}

function GSlot({ g, gs, label }: { g: number | null; gs: SchedG[]; label: string }) {
  return (
    <div className="flex items-center gap-1 text-[11px] text-ink-3">
      <span className="w-14 shrink-0">{label}</span>
      {g !== null ? <GChip id={g} flip={`g${g}`} strong={label === 'running'} title={gs[g - 1]?.kind} /> : <span className="rounded border border-dashed border-line px-1.5">empty</span>}
    </div>
  )
}

export default function SchedView({ workers }: { workers?: number }) {
  const [procs, setProcs] = useState(() => Math.min(8, Math.max(1, Math.round(workers ?? 4))))
  const [seed, setSeed] = useState(1)
  const snaps = useMemo(() => simulateSched(procs, seed), [procs, seed])
  const s = useStepper(snaps.length, 900)
  const { reset } = s
  useEffect(() => reset(), [snaps, reset])
  const idx = Math.min(s.index, snaps.length - 1)
  const snap: SchedSnap = snaps[idx]
  const logRef = useRef<HTMLOListElement>(null)
  useEffect(() => {
    if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight
  }, [idx])
  // Goroutines glide between run queues, runnext and the running slot of each P.
  const boardRef = useRef<HTMLDivElement>(null)
  useFlip(boardRef, snap)
  const log = snaps.slice(0, idx + 1).flatMap((x, i) => x.events.map((e, j) => ({ e, key: `${i}-${j}`, now: i === idx })))

  return (
    <VizFrame title="Go scheduler: G-M-P (conceptual)" fidelity="model" fidelityNote={FIDELITY_NOTE} footer={<span className="text-xs">CONCEPTUAL model. {FIDELITY_NOTE}</span>}>
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <StepControls s={s} label="Scheduler controls" />
          <SmallBtn onClick={() => s.setIndex(snaps.length - 1)} label="Jump to the end">
            <span aria-hidden>⏭</span> End
          </SmallBtn>
          <SeedControl seed={seed} setSeed={setSeed} />
          <NumberField label="GOMAXPROCS" value={procs} min={1} max={8} onChange={setProcs} />
        </div>

        <details open className="rounded-lg border border-warn/40 bg-surface-2/50 text-sm text-ink-2">
          <summary className="cursor-pointer select-none px-3 py-1.5 font-medium text-ink-2 hover:text-ink">
            <span className="mr-1 rounded border border-warn/50 px-1 text-[10px] font-semibold uppercase text-warn">conceptual</span>
            How the scheduler works and what is simplified
          </summary>
          <div className="space-y-1.5 px-3 pb-3 leading-relaxed">
            {NOTES.map((n, i) => (
              <p key={i}>
                <Rich text={n} />
              </p>
            ))}
          </div>
        </details>

        <p className="min-h-5 rounded-md bg-surface-2 px-2 py-1 font-mono text-xs text-ink" aria-live="polite">
          {snap.events.join('  ·  ') || `t=${snap.t}`}
          <span className="ml-2 text-ink-3">
            ({snap.done}/{snap.total} goroutines finished)
          </span>
        </p>

        <div ref={boardRef} className="space-y-3">
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4">
          {snap.ps.map((p) => {
            const m = p.m !== null ? snap.ms[p.m] : undefined
            return (
              <section key={p.id} className={cx('rounded-lg border-2 p-2 transition-colors duration-300', m ? 'border-accent/60' : 'border-dashed border-line')} aria-label={`P${p.id}`}>
                <div className="mb-1 flex items-center justify-between gap-2 text-xs">
                  <span className="font-mono font-semibold text-ink">P{p.id}</span>
                  <span className={cx('rounded px-1 font-mono text-[11px]', m ? 'bg-surface-2 text-ink-2' : 'text-ink-3')}>
                    {m ? `M${m.id} ${p.insyscall ? '(in syscall)' : p.running === null ? 'finding work' : m.state}` : 'no M: idle'}
                  </span>
                </div>
                <div className="space-y-1">
                  <GSlot g={p.running} gs={snap.gs} label="running" />
                  <GSlot g={p.runnext} gs={snap.gs} label="runnext" />
                  <div className="flex items-start gap-1 text-[11px] text-ink-3">
                    <span className="w-14 shrink-0">local q</span>
                    <div className="flex min-h-5 flex-wrap gap-1">
                      {p.runq.length ? p.runq.map((g) => <GChip key={g} id={g} flip={`g${g}`} />) : <span className="rounded border border-dashed border-line px-1.5">empty</span>}
                    </div>
                  </div>
                </div>
              </section>
            )
          })}
        </div>

        <div className="grid gap-3 md:grid-cols-2">
          <Panel title="Global run queue">
            <div className="flex min-h-6 flex-wrap gap-1">
              {snap.global.length ? snap.global.map((g) => <GChip key={g} id={g} flip={`g${g}`} />) : <span className="text-xs text-ink-3">empty</span>}
            </div>
          </Panel>
          <Panel title="Threads (M)">
            <ul className="space-y-0.5 text-xs text-ink-2">
              {snap.ms.map((m) => (
                <li key={m.id} className="font-mono">
                  M{m.id}:{' '}
                  {m.state === 'syscall' ? (
                    <span className="text-err">
                      blocked in syscall with G{m.syscallG}
                      {m.p !== null ? ` (still holds P${m.p})` : ' (P handed off)'}
                    </span>
                  ) : m.state === 'idle' ? (
                    <span className="text-ink-3">idle (parked)</span>
                  ) : (
                    <span>
                      {m.state} on P{m.p}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </Panel>
        </div>
        </div>

        <Panel title="Goroutines">
          <ul className="grid grid-cols-1 gap-x-4 gap-y-1 text-xs sm:grid-cols-2">
            {snap.gs.map((g) => (
              <li key={g.id} className="flex min-w-0 items-center gap-2">
                <span className="w-12 shrink-0">
                  <GChip id={g.id} strong={g.status === 'running'} />
                </span>
                <span className={cx('w-20 shrink-0', g.status === 'syscall' ? 'text-err' : g.status === 'running' ? 'text-ok' : 'text-ink-3')}>
                  {g.status === 'syscall' ? 'in syscall' : g.status}
                </span>
                <span
                  className="h-2 w-16 shrink-0 overflow-hidden rounded bg-surface-2"
                  role="img"
                  aria-label={`${g.total - g.work} of ${g.total} work done`}
                >
                  <span className="motion-bar block h-full bg-e-gor" style={{ width: `${((g.total - g.work) / g.total) * 100}%` }} />
                </span>
                <span className="truncate text-ink-3">{g.kind}</span>
              </li>
            ))}
          </ul>
        </Panel>

        <Panel title="Event log">
          <ol ref={logRef} className="max-h-48 space-y-0.5 overflow-auto font-mono text-[11px] leading-4">
            {log.map((l) => (
              <li key={l.key} className={cx('rounded px-1', l.now ? 'bg-accent-soft text-ink' : 'text-ink-2')}>
                {l.e}
              </li>
            ))}
          </ol>
        </Panel>

        <div className="flex flex-wrap items-center gap-3 text-xs text-ink-2">
          <Legend items={[{ entity: 'gor', label: 'G: goroutine', shape: '●' }]} />
          <span>P box: solid border = has an M (thread), dashed = idle</span>
        </div>
      </div>
    </VizFrame>
  )
}
