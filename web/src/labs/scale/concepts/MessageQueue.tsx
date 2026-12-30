import { useEffect, useMemo, useState } from 'react'
import { StepControls, useStepper } from '../../../viz/kit.tsx'
import { AnimatedNumber, StepTransition } from '../../../viz/motion.tsx'
import { simulateMQ, type MqParams } from '../mq.ts'
import { GO_SNIPPETS } from '../snippets.ts'
import { Assumptions, GoPanel, LineChart, Segmented, Slider, Toggle } from '../ui.tsx'

const TICKS = 200
const WINDOW = 14

export default function MessageQueue() {
  const [partitions, setPartitions] = useState(3)
  const [consumers, setConsumers] = useState(3)
  const [rate, setRate] = useState(6)
  const [procMs, setProcMs] = useState(200)
  const [poisonPct, setPoison] = useState(5)
  const [maxAttempts, setMaxAttempts] = useState(3)
  const [crash, setCrash] = useState(true)
  const [commitEvery, setCommitEvery] = useState(5)
  const [mode, setMode] = useState<MqParams['mode']>('at-least-once')
  const params: MqParams = { partitions, consumers, rate, procTicks: procMs / 100, keys: 8, poisonPct, maxAttempts, crash, commitEvery, mode, ticks: TICKS, seed: 2 }
  const res = useMemo(() => simulateMQ(params), [partitions, consumers, rate, procMs, poisonPct, maxAttempts, crash, commitEvery, mode]) // eslint-disable-line react-hooks/exhaustive-deps
  const st = useStepper(TICKS, 160)
  // open on an interesting moment (after the first events), not an empty t = 0
  const { setIndex } = st
  useEffect(() => setIndex(95), [setIndex])
  const f = res.frames[Math.min(st.index, TICKS - 1)]
  const lastEvent = [...res.frames.slice(0, st.index + 1)].reverse().find((x) => x.event)
  const x = res.frames.map((fr) => (fr.t + 1) / 10)

  return (
    <div className="space-y-4">
      <p className="text-sm text-ink-2">
        Producers append messages to a topic split into partitions; a message’s key picks its partition (hash(key) mod N), so all events of one order stay in order. Each partition is read by exactly one consumer of the group; a consumer records progress by committing an offset.
      </p>
      <div className="grid gap-3 rounded-lg border border-line bg-surface-2/30 p-3 sm:grid-cols-2 lg:grid-cols-4">
        <Slider label="Partitions" value={partitions} min={1} max={6} onChange={setPartitions} />
        <Slider label="Consumers in the group" value={consumers} min={1} max={6} onChange={setConsumers} />
        <Slider label="Produce rate" value={rate} min={1} max={30} onChange={setRate} fmt={(v) => v + ' msg/s'} />
        <Slider label="Processing time" value={procMs} min={100} max={1000} step={100} onChange={setProcMs} fmt={(v) => v + ' ms'} />
        <Slider label="Poison messages" value={poisonPct} min={0} max={20} onChange={setPoison} fmt={(v) => v + ' %'} />
        <Slider label="Attempts before dead-letter" value={maxAttempts} min={1} max={5} onChange={setMaxAttempts} />
        <div className="space-y-1.5">
          <Segmented label="Delivery" value={mode} onChange={setMode} options={[{ value: 'at-least-once', label: 'commit after' }, { value: 'at-most-once', label: 'commit before' }]} />
          {mode === 'at-least-once' && <Slider label="Commit every N messages" value={commitEvery} min={1} max={10} onChange={setCommitEvery} />}
        </div>
        <Toggle label="Consumer C1 crashes at t = 6 s" checked={crash} onChange={setCrash} />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <StepControls s={st} label="Message queue timeline" />
        <span className="font-mono text-xs text-ink-3">t = {((f.t + 1) / 10).toFixed(1)} s of {TICKS / 10} s</span>
      </div>
      <div className="grid grid-cols-2 gap-2 font-mono text-xs sm:grid-cols-3 lg:grid-cols-6" aria-live="polite">
        {[
          ['produced', f.lens.reduce((a, b) => a + b, 0)],
          ['processed', f.processed],
          ['consumer lag', f.lag],
          ['duplicates', f.duplicates],
          ['lost', f.lost],
          ['dead letters', f.dlq],
        ].map(([k, v]) => (
          <div key={k} className="rounded-lg border border-line p-2">
            <div className="text-[10px] text-ink-3">{k}</div>
            <div className={'text-base ' + ((k === 'duplicates' || k === 'lost') && Number(v) > 0 ? 'text-err' : 'text-ink')}><span aria-hidden><AnimatedNumber value={Number(v)} duration={140} /></span><span className="sr-only">{v}</span>{(k === 'duplicates' || k === 'lost') && Number(v) > 0 ? ' ✕' : ''}</div>
          </div>
        ))}
      </div>
      {lastEvent && <StepTransition stepKey={lastEvent.t}><p className="rounded-md border border-warn/50 bg-warn/5 px-2 py-1 text-xs text-ink-2"><b>t = {((lastEvent.t + 1) / 10).toFixed(1)} s:</b> {lastEvent.event}</p></StepTransition>}

      <div className="space-y-1.5 overflow-x-auto">
        {f.lens.map((len, q) => {
          const owner = f.consumers.findIndex((c) => c.alive && c.assigned.includes(q))
          const deadOwner = owner < 0 && f.consumers.some((c) => !c.alive && c.assigned.includes(q))
          const cur = f.consumers.map((c) => c.cur).find((c) => c && c.p === q)
          const start = Math.max(0, Math.min(f.committed[q] - 4, len - WINDOW))
          const cells = res.logs[q].slice(start, Math.min(len, start + WINDOW))
          return (
            <div key={q} className="flex min-w-[36rem] items-center gap-2">
              <span className="w-28 shrink-0 text-xs text-ink-2">
                <b>P{q}</b> → {owner >= 0 ? `C${owner + 1}` : <span className="text-err">{deadOwner ? 'C1 ✕ (dead)' : 'unassigned'}</span>}
              </span>
              <div className="flex items-center gap-0.5" role="list" aria-label={`Partition ${q}: ${len} messages, committed offset ${f.committed[q]}`}>
                {start > 0 && <span className="text-[10px] text-ink-3">…{start}</span>}
                {cells.map((m, i) => {
                  const off = start + i
                  const committed = off < f.committed[q]
                  const inFlight = cur && cur.off === off
                  const fetched = off < f.pos[q]
                  const cls = inFlight ? 'border-accent bg-accent text-white dark:text-bg' : committed ? 'border-line bg-surface-2 text-ink-3' : fetched ? 'border-accent text-ink' : 'border-dashed border-ink-3/60 text-ink-2'
                  return (
                    <span key={off} role="listitem" title={`offset ${off}: ${m.key} #${m.seq}${m.poison ? ' (poison)' : ''}`} className={'motion-pop relative flex transition-colors duration-200 h-8 w-9 shrink-0 flex-col items-center justify-center rounded border font-mono text-[9px] leading-tight ' + cls}>
                      {off === f.committed[q] && <span aria-hidden className="absolute -left-[3px] top-[-4px] bottom-[-4px] w-0.5 bg-ok" />}
                      <span>{m.key.replace('order-', 'o')}·{m.seq}</span>
                      <span>{m.poison ? '☠' : inFlight ? `try ${cur!.attempt}` : committed ? '✓' : ''}</span>
                    </span>
                  )
                })}
                {len === 0 && <span className="text-[10px] text-ink-3">empty</span>}
                {len > start + WINDOW && <span className="text-[10px] text-ink-3">+{len - start - WINDOW}</span>}
              </div>
              <span className="ml-auto shrink-0 font-mono text-[10px] text-ink-3">lag {len - f.committed[q]}</span>
            </div>
          )
        })}
        <p className="text-[11px] text-ink-3">Cells: <span className="font-mono">o3·7</span> = key order-3, its 7th event · ✓ committed (grey) · solid outline = processed, not yet committed · filled = being processed · dashed = not fetched yet · ☠ poison (always fails) · <span className="text-ok">green bar</span> = committed offset.</p>
      </div>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_16rem]">
        <LineChart title="Consumer lag" unit="messages not yet committed" x={x} xMax={TICKS / 10} series={[{ label: 'total lag', values: res.frames.map((fr, i) => (i <= st.index ? fr.lag : null)) }]} />
        <div className="space-y-2 text-xs">
          <h4 className="font-semibold text-ink">Consumers</h4>
          <ul className="space-y-1">
            {f.consumers.map((c, i) => (
              <li key={i} className={'rounded border px-2 py-1 ' + (c.alive ? 'border-line' : 'border-err/50 text-err')}>
                <b>C{i + 1}</b> {!c.alive ? '✕ crashed' : c.assigned.length ? `P${c.assigned.join(', P')} · ${c.cur ? `processing P${c.cur.p}@${c.cur.off}` : 'idle'}` : 'idle: more consumers than partitions'}
              </li>
            ))}
          </ul>
          <h4 className="font-semibold text-ink">Dead-letter queue</h4>
          <p className="font-mono text-ink-2">{res.dlq.filter((m) => res.frames.findIndex((fr) => fr.dlq >= res.dlq.indexOf(m) + 1) <= st.index).map((m) => `${m.key.replace('order-', 'o')}·${m.seq}`).join(', ') || 'empty'}</p>
          <p className={res.orderViolations ? 'text-err' : 'text-ok'}>{res.orderViolations ? `✕ ${res.orderViolations} per-key order violations` : '✓ per-key order preserved (first deliveries)'}</p>
        </div>
      </div>
      <div className="rounded-lg border border-line bg-surface-2/30 p-3 text-xs text-ink-2">
        <b>What to try:</b> commit every 10 with the crash on → duplicates (at-least-once: handlers must be idempotent). Switch to “commit before” → no duplicates, but the in-flight message is lost (at-most-once). Raise poison to 15 % → a poison message blocks its partition while retrying (head-of-line blocking), then goes to the DLQ. Set consumers above partitions → idle consumers: partitions cap parallelism.
      </div>
      <Assumptions open={false} title="Assumptions" items={[
        'Time advances in 100 ms ticks; Poisson production; 8 keys (order-1…8) mapped to partitions with FNV-1a mod N, as in the Go snippet.',
        'Each consumer processes one message at a time, rotating over its partitions. A crashed consumer is detected after a 1.5 s session timeout; then all partitions are reassigned round-robin and consumption resumes from the committed offsets (an “eager” rebalance).',
        'Retries happen in place (blocking the partition). Real systems may instead use retry topics with backoff. Exactly-once processing (transactions, idempotent sinks) is not modeled.',
      ]} />
      <GoPanel title="In Go: partitioning, commit-after-process, retries and a DLQ" code={GO_SNIPPETS.partitionedQueue} />
    </div>
  )
}
