/**
 * SliceViz — interactive slice lab. Slice headers {ptr, len, cap} over shared
 * backing arrays; reslicing, append (with exact Go 1.27 growth for []int),
 * index writes, copy, len/cap, with Go's compile errors and runtime panics.
 */
import { useId, useMemo, useRef, useState } from 'react'
import type { SliceVizProps } from '../types/viz.ts'
import { Legend, StepControls, VizFrame, entityColor, useStepper } from './kit.tsx'
import { AnimatedNumber } from './motion.tsx'
import { NoteBox, Panel, btnCls, chipCls, stepperKeys } from './a/common.tsx'
import {
  execute,
  fmtSlice,
  initialSource,
  initialState,
  reachable,
  values,
  type ExecResult,
  type SliceState,
} from './a/sliceModel.ts'

const CELL = 38
const MAX_CELLS = 32

interface Ran {
  cmd: string
  r: ExecResult
  fromScript: boolean
}

function replay(initial: number[], cap: number | undefined, cmds: { cmd: string; fromScript: boolean }[]) {
  let st: SliceState = initialState(initial, cap)
  const ran: Ran[] = []
  for (const c of cmds) {
    const r = execute(st, c.cmd)
    ran.push({ cmd: c.cmd, r, fromScript: c.fromScript })
    st = r.state
  }
  return { st, ran }
}

function HeaderCard({ name, st, fresh }: { name: string; st: SliceState; fresh: boolean }) {
  const h = st.vars[name]
  const a = st.arrays.find((x) => x.id === h.arr)!
  return (
    <div
      className={
        'min-w-[9.5rem] rounded-lg border bg-surface px-2.5 py-1.5 font-mono text-[12px] transition-shadow duration-300 ' +
        (fresh ? 'motion-pulse shadow-[0_0_0_2px_var(--accent)]' : '')
      }
      style={{ borderColor: `color-mix(in srgb, ${entityColor.var} 55%, transparent)`, borderLeft: `4px solid ${entityColor.var}` }}
    >
      <div className="flex items-baseline gap-1.5">
        <span className="text-[13px] font-semibold text-ink">{name}</span>
        <span className="text-[10.5px] text-ink-3">[]int header</span>
        {fresh && <span className="ml-auto font-sans text-[10px] font-semibold uppercase text-accent">✎ set</span>}
      </div>
      <dl className="mt-0.5 grid grid-cols-[auto_1fr] gap-x-2 text-[11.5px]">
        <dt className="text-ink-3">ptr</dt>
        <dd className="text-e-ptr">
          <span aria-hidden>○→ </span>
          {a.name}[{h.off}]
        </dd>
        <dt className="text-ink-3">len</dt>
        <dd className="text-ink"><AnimatedNumber value={h.len} duration={260} /></dd>
        <dt className="text-ink-3">cap</dt>
        <dd className="text-ink"><AnimatedNumber value={h.cap} duration={260} /></dd>
      </dl>
      <div className="mt-0.5 truncate text-[12px] text-ink-2" title={fmtSlice(values(st, h))}>
        {fmtSlice(values(st, h))}
      </div>
    </div>
  )
}

function ArrayView({
  st,
  id,
  written,
  allocated,
  live,
}: {
  st: SliceState
  id: number
  written: Set<number>
  allocated: boolean
  live: boolean
}) {
  const a = st.arrays.find((x) => x.id === id)!
  const users = st.order.filter((n) => st.vars[n].arr === id)
  const shown = Math.min(a.cells.length, MAX_CELLS)
  const inLen = (i: number) => users.some((n) => i >= st.vars[n].off && i < st.vars[n].off + st.vars[n].len)
  const inCap = (i: number) => users.some((n) => i >= st.vars[n].off && i < st.vars[n].off + st.vars[n].cap)
  const cols = shown + (a.cells.length > shown ? 1 : 0)
  return (
    <div className={'min-w-0 transition-opacity duration-300 ' + (live ? '' : 'opacity-45') + (allocated ? ' motion-step-in' : '')}>
      <div className="mb-1 flex flex-wrap items-center gap-2 text-xs">
        <span aria-hidden className="text-e-heap">⬚</span>
        <span className="font-mono font-semibold text-ink">array {a.name}</span>
        <span className="font-mono text-ink-3">[{a.cells.length}]int</span>
        {allocated && <span className="motion-pop rounded bg-accent-soft px-1 text-[10px] font-semibold uppercase text-accent">★ new allocation</span>}
        {!live && (
          <span className="rounded border border-line px-1 text-[10px] font-semibold uppercase text-ink-3">
            ✕ unreferenced — garbage
          </span>
        )}
        {users.length > 1 && <span className="text-[11px] text-warn">⚠ shared by {users.join(', ')}</span>}
      </div>
      <div className="overflow-x-auto pb-1">
        <div
          className="grid gap-y-1"
          style={{ gridTemplateColumns: `repeat(${cols}, ${CELL}px)` }}
          role="list"
          aria-label={`array ${a.name}: ${a.cells.join(', ')}`}
        >
          {Array.from({ length: shown }, (_, i) => (
            <div key={'i' + i} aria-hidden className="text-center font-mono text-[10px] text-ink-3" style={{ gridRow: 1, gridColumn: i + 1 }}>
              {i}
            </div>
          ))}
          {Array.from({ length: shown }, (_, i) => {
            const solid = inLen(i)
            const capOnly = !solid && inCap(i)
            const w = written.has(i)
            return (
              <div
                key={'c' + i}
                role="listitem"
                aria-label={`index ${i}: ${a.cells[i]}${solid ? '' : capOnly ? ' (capacity only)' : ' (not visible through any slice)'}${w ? ', written now' : ''}`}
                className={
                  'relative -ml-px flex h-9 items-center justify-center border font-mono text-[13px] transition-colors duration-300 ' +
                  (solid ? 'border-e-var/60 text-ink' : capOnly ? 'border-dashed border-line text-ink-3' : 'border-line text-ink-3/70') +
                  (w ? ' motion-pop z-10 shadow-[0_0_0_2px_var(--accent)]' : '')
                }
                style={{
                  gridRow: 2,
                  gridColumn: i + 1,
                  background: solid
                    ? `color-mix(in srgb, ${entityColor.var} 12%, var(--surface))`
                    : capOnly
                      ? 'transparent'
                      : 'repeating-linear-gradient(135deg, transparent 0 4px, color-mix(in srgb, var(--line) 70%, transparent) 4px 5px)',
                }}
              >
                {a.cells[i]}
                {w && <span aria-hidden className="absolute -top-1.5 -right-1 text-[9px] text-accent">✎</span>}
              </div>
            )
          })}
          {a.cells.length > shown && (
            <div className="flex h-9 items-center pl-1 font-mono text-[11px] text-ink-3" style={{ gridRow: 2, gridColumn: shown + 1 }}>
              …+{a.cells.length - shown}
            </div>
          )}
          {users.map((n, k) => {
            const h = st.vars[n]
            if (h.off >= shown) {
              return (
                <div key={n} className="font-mono text-[11px] text-ink-3" style={{ gridRow: 3 + k, gridColumn: `1 / span ${cols}` }}>
                  {n} starts at index {h.off} →
                </div>
              )
            }
            const lenEnd = Math.min(h.off + h.len, shown)
            const capEnd = Math.min(h.off + h.cap, shown)
            return (
              <div key={n} className="contents">
                <div
                  className="relative flex h-5 items-center"
                  style={{ gridRow: 3 + k, gridColumn: `${h.off + 1} / ${Math.max(lenEnd, h.off + 1) + (h.len === 0 ? 0 : 1)}` }}
                >
                  <span
                    aria-hidden
                    className="h-[7px] w-full rounded-l-sm"
                    style={{ background: h.len ? entityColor.var : 'transparent', borderLeft: `2px solid ${entityColor.ptr}` }}
                  />
                </div>
                {capEnd > lenEnd && (
                  <div
                    className="flex h-5 items-center"
                    style={{ gridRow: 3 + k, gridColumn: `${lenEnd + 1} / ${capEnd + 1}` }}
                  >
                    <span aria-hidden className="h-[7px] w-full rounded-r-sm border border-dashed" style={{ borderColor: entityColor.var }} />
                  </div>
                )}
                <div
                  className="flex h-5 items-center whitespace-nowrap pl-1 font-mono text-[11px] text-ink-2"
                  style={{ gridRow: 3 + k, gridColumn: `${Math.max(capEnd, lenEnd, h.off + 1) + 1} / span 6` }}
                >
                  <span className="font-semibold text-ink">{n}</span>
                  <span className="ml-1 text-ink-3">
                    [{h.off}:{h.off + h.len}] cap→{h.off + h.cap}
                  </span>
                </div>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}

const QUICK = ['t := s[1:3]', 't = append(t, 99)', 's = append(s, 4, 5)', 's[0] = 7', 't := s[0:2:2]', 'copy(t, s)', 'len(s)', 'cap(s)', 'fmt.Println(s, t)']

export default function SliceViz({ initial, cap, script }: SliceVizProps) {
  const hasScript = !!script && script.length > 0
  const s = useStepper(hasScript ? script!.length + 1 : 1, 1800)
  // Free-form commands typed after a given script step; discarded when the step changes.
  const [typed, setTyped] = useState<{ at: number; cmds: string[] }>({ at: 0, cmds: [] })
  const user = useMemo(() => (typed.at === s.index ? typed.cmds : []), [typed, s.index])
  const [input, setInput] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  const inputId = useId()

  const cmds = useMemo(
    () => [
      ...(hasScript ? script!.slice(0, s.index).map((cmd) => ({ cmd, fromScript: true })) : []),
      ...user.map((cmd) => ({ cmd, fromScript: false })),
    ],
    [hasScript, script, s.index, user],
  )
  const { st, ran } = useMemo(() => replay(initial, cap, cmds), [initial, cap, cmds])
  const last = ran[ran.length - 1]
  const live = reachable(st)
  const written = new Map<number, Set<number>>()
  last?.r.effect.written.forEach((w) => {
    if (!written.has(w.arr)) written.set(w.arr, new Set())
    written.get(w.arr)!.add(w.idx)
  })
  const deadShown = st.arrays.filter((a) => !live.has(a.id)).slice(-2)
  const arrays = st.arrays.filter((a) => live.has(a.id) || deadShown.includes(a))

  const run = (cmd: string) => {
    const c = cmd.trim()
    if (!c) return
    setTyped((t) => ({ at: s.index, cmds: t.at === s.index ? [...t.cmds, c] : [c] }))
    setInput('')
  }

  return (
    <VizFrame
      title="Slice lab"
      fidelity="exact"
      fidelityNote="Slicing, aliasing, panics and append growth match Go 1.27 for []int on 64-bit platforms. Growth sizes are a runtime implementation detail, not a spec guarantee."
      footer={
        <div className="space-y-1.5">
          <Legend
            items={[
              { entity: 'var', label: 'slice header / visible elements (len)', shape: '▬' },
              { entity: 'var', label: 'capacity only', shape: '┅' },
              { entity: 'ptr', label: 'ptr: where the slice starts', shape: '○→' },
              { entity: 'heap', label: 'backing array', shape: '⬚' },
            ]}
          />
          <p className="text-xs text-ink-3">
            Growth rule (runtime detail, not spec): double while cap &lt; 256, then grow ≈1.25× with a smooth transition;
            the byte size is then rounded up to a malloc size class. If the compiler proves a slice never escapes, it may
            start it in a 32-byte stack buffer, so a first append to an empty slice can give cap 4 instead of 1.
          </p>
        </div>
      }
    >
      <div tabIndex={hasScript ? 0 : -1} onKeyDown={hasScript ? stepperKeys(s) : undefined} className="@container [font-variant-ligatures:none] flex flex-col gap-4 rounded-lg outline-offset-4">
        {hasScript && (
          <div className="flex flex-col gap-2">
            <StepControls s={s} label="Script steps" />
            <ol className="flex flex-wrap gap-1.5 font-mono text-[12px]" aria-label="Script">
              <li className={'rounded-md border px-2 py-0.5 ' + (s.index === 0 ? 'border-accent bg-accent-soft text-ink' : 'border-line text-ink-3')}>
                {s.index === 0 && <span aria-hidden>▶ </span>}
                {initialSource(initial, cap)}
              </li>
              {script!.map((c, i) => (
                <li key={i}>
                  <button
                    type="button"
                    onClick={() => s.setIndex(i + 1)}
                    aria-current={s.index === i + 1 ? 'step' : undefined}
                    className={
                      'rounded-md border px-2 py-0.5 ' +
                      (s.index === i + 1
                        ? 'border-accent bg-accent-soft text-ink'
                        : i + 1 < s.index
                          ? 'border-line text-ink-2'
                          : 'border-dashed border-line text-ink-3')
                    }
                  >
                    {s.index === i + 1 && <span aria-hidden>▶ </span>}
                    {c}
                  </button>
                </li>
              ))}
            </ol>
          </div>
        )}
        {!hasScript && (
          <p className="font-mono text-[12.5px] text-ink-2">
            <span className="text-ink-3">start: </span>
            {initialSource(initial, cap)}
          </p>
        )}

        <Panel title="Slice headers" icon="▭">
          <div className="flex flex-wrap gap-2">
            {st.order.map((n) => (
              <HeaderCard key={n} name={n} st={st} fresh={!!last?.r.effect.assigned.includes(n)} />
            ))}
          </div>
        </Panel>

        <Panel title="Backing arrays" icon="⬚">
          <div className="flex flex-col gap-4">
            {arrays.map((a) => (
              <ArrayView
                key={a.id}
                st={st}
                id={a.id}
                written={written.get(a.id) ?? new Set()}
                allocated={last?.r.effect.allocated === a.id}
                live={live.has(a.id)}
              />
            ))}
          </div>
        </Panel>

        {last && (
          <NoteBox tone={last.r.kind === 'err' ? 'err' : last.r.kind === 'alloc' ? 'warn' : 'info'}>
            <div className="font-mono text-[12.5px] text-ink">
              <span aria-hidden className="mr-1">{last.r.kind === 'err' ? '✕' : last.r.kind === 'alloc' ? '★' : '✓'}</span>
              {last.r.result}
            </div>
            {last.r.explain.map((e, i) => (
              <p key={i} className="mt-0.5">{e}</p>
            ))}
          </NoteBox>
        )}

        <form
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            run(input)
          }}
        >
          <label className="text-xs font-medium text-ink-2" htmlFor={inputId}>
            Run a Go statement {hasScript && <span className="text-ink-3">(added after the current script step)</span>}
          </label>
          <div className="flex gap-2">
            <input
              id={inputId}
              ref={inputRef}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="t := s[1:3]"
              spellCheck={false}
              autoComplete="off"
              className="min-w-0 flex-1 rounded-md border border-line bg-surface px-2.5 py-1.5 font-mono text-[13px] text-ink placeholder:text-ink-3"
            />
            <button type="submit" className={btnCls}>Run</button>
            <button
              type="button"
              className={btnCls}
              onClick={() => {
                setTyped({ at: 0, cmds: [] })
                s.reset()
              }}
            >
              ⟲ Reset
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5" aria-label="Example statements">
            {QUICK.map((q) => (
              <button
                key={q}
                type="button"
                className={chipCls}
                title="Put this statement in the input"
                onClick={() => {
                  setInput(q)
                  inputRef.current?.focus()
                }}
              >
                {q}
              </button>
            ))}
          </div>
        </form>

        {ran.length > 0 && (
          <Panel title="History" icon="⌨">
            <ol className="max-h-40 overflow-auto rounded-lg border border-line bg-surface-2/60 px-3 py-2 font-mono text-[12px]">
              {ran.map((x, i) => (
                <li key={i} className="py-0.5">
                  <span className="text-ink">{x.cmd}</span>
                  <span className={'ml-2 ' + (x.r.kind === 'err' ? 'text-err' : 'text-ink-3')}>
                    {x.r.kind === 'err' ? '✕ ' : '// '}
                    {x.r.result}
                  </span>
                </li>
              ))}
            </ol>
          </Panel>
        )}
      </div>
    </VizFrame>
  )
}
