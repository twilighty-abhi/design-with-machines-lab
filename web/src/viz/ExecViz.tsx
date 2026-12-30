/**
 * ExecViz — step through a hand-authored trace of a Go program: code with the
 * current line, call stack (frames + variables), heap objects, pointer arrows,
 * deferred calls, cumulative output and a note per step.
 */
import { useCallback, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ExecFrame, ExecHeapObject, ExecScopeBlock, ExecVar, ExecVizProps } from '../types/viz.ts'
import { Legend, StepControls, VizFrame, entityColor, useReducedMotion, useStepper } from './kit.tsx'
import { CodePanel, InlineMd, NoteBox, OutputConsole, Panel, stepperKeys } from './a/common.tsx'
import { ease, tween } from './motion.tsx'

type Badge = 'changed' | 'new' | null

/** Key identifying a variable across steps: frame depth + func + name. */
const varKey = (depth: number, f: ExecFrame, v: ExecVar) => `${depth}|${f.func}|${v.name}`

function prevValues(frames: ExecFrame[] | undefined, heap: ExecHeapObject[] | undefined) {
  const m = new Map<string, string>()
  frames?.forEach((f, d) => f.vars.forEach((v) => m.set(varKey(d, f, v), v.value)))
  heap?.forEach((h) => h.fields.forEach((v) => m.set(`heap|${h.id}|${v.name}`, v.value)))
  return m
}

function badgeFor(v: ExecVar, key: string, prev: Map<string, string> | null): Badge {
  if (v.changed === false) return null
  if (v.changed) return 'changed'
  if (!prev) return null
  if (!prev.has(key)) return 'new'
  return prev.get(key) !== v.value ? 'changed' : null
}

function VarBox({ v, badge, srcId }: { v: ExecVar; badge: Badge; srcId?: string }) {
  const isPtr = v.pointsTo !== undefined && v.pointsTo !== ''
  return (
    <div
      data-addr={v.addr}
      className={
        'relative flex min-w-0 items-center gap-2 rounded-lg border bg-surface px-2.5 py-1.5 transition-[box-shadow,background-color] duration-300 ' +
        (badge ? 'shadow-[0_0_0_2px_var(--accent)]' : '') +
        (badge === 'new' ? ' motion-pop' : '')
      }
      style={{ borderColor: `color-mix(in srgb, ${entityColor.var} 55%, transparent)`, borderLeft: `4px solid ${entityColor.var}` }}
    >
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline gap-x-1.5 font-mono text-[12.5px]">
          <span className="font-semibold text-ink">{v.name}</span>
          <span className="text-[11px] text-ink-3">{v.type}</span>
          {badge && (
            <span className="rounded bg-accent-soft px-1 font-sans text-[10px] font-semibold uppercase tracking-wide text-accent">
              {badge === 'new' ? '+ new' : '✎ changed'}
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-baseline gap-x-2 font-mono text-[13px]">
          {/* Re-keyed by value so a change replays the flash. */}
          <span key={v.value} className={'break-all rounded-sm ' + (isPtr ? 'text-e-ptr' : 'text-ink') + (badge === 'changed' ? ' motion-flash' : '')}>{v.value}</span>
          {v.addr && <span className="text-[10.5px] text-ink-3" title="illustrative address">@{v.addr}</span>}
        </div>
      </div>
      {isPtr && (
        <span
          data-ptr-src={srcId}
          aria-label={`points to ${v.pointsTo}`}
          title={`points to ${v.pointsTo}`}
          className="inline-block h-3 w-3 shrink-0 rounded-full border-2 bg-surface"
          style={{ borderColor: entityColor.ptr }}
        />
      )}
    </div>
  )
}

function FrameBox({ f, depth, top, prev, pushed }: { f: ExecFrame; depth: number; top: boolean; prev: Map<string, string> | null; pushed?: boolean }) {
  return (
    <div
      className={'overflow-hidden rounded-md border-2 bg-surface transition-[border-color] duration-300' + (pushed ? ' motion-pop' : '')}
      style={{ borderColor: `color-mix(in srgb, ${entityColor.func} ${top ? 85 : 40}%, transparent)` }}
    >
      <div
        className="flex items-center gap-2 px-2.5 py-1 font-mono text-[12px] font-semibold text-ink transition-[background-color] duration-300"
        style={{ background: `color-mix(in srgb, ${entityColor.func} ${top ? 22 : 10}%, transparent)` }}
      >
        <span aria-hidden className="text-e-func">▤</span>
        <span>{f.func}</span>
        {top && <span className="ml-auto font-sans text-[10px] font-medium uppercase tracking-wide text-ink-2">running · top</span>}
      </div>
      <div className="grid gap-1.5 p-2">
        {f.vars.length === 0 && <p className="text-xs text-ink-3 italic">no local variables yet</p>}
        {f.vars.map((v, i) => {
          const k = varKey(depth, f, v)
          return <VarBox key={v.name + i} v={v} badge={badgeFor(v, k, prev)} srcId={`f${depth}-${i}`} />
        })}
        {f.deferred && f.deferred.length > 0 && (
          <div className="mt-0.5 rounded-md border border-dashed border-line px-2 py-1.5">
            <div className="text-[10px] font-semibold uppercase tracking-wide text-ink-3">
              deferred (run last-in, first-out on return)
            </div>
            <ol className="mt-0.5 space-y-0.5 font-mono text-[12px] text-ink-2">
              {f.deferred.map((d, i) => (
                <li key={i} className="flex gap-1.5">
                  <span aria-hidden className="text-ink-3">⏱</span>
                  <span>defer {d}</span>
                  {i === f.deferred!.length - 1 && <span className="font-sans text-[10px] text-ink-3">(runs first)</span>}
                </li>
              ))}
            </ol>
          </div>
        )}
      </div>
    </div>
  )
}

function HeapBox({ h, prev, fresh }: { h: ExecHeapObject; prev: Map<string, string> | null; fresh?: boolean }) {
  const dead = h.reachable === false
  return (
    <div
      data-heap={h.id}
      className={'rounded-md border-2 border-dashed bg-surface p-2 transition-opacity duration-300 ' + (dead ? 'opacity-50' : '') + (fresh ? ' motion-pop' : '')}
      style={{ borderColor: entityColor.heap }}
    >
      <div className="mb-1 flex flex-wrap items-center gap-2 font-mono text-[12px] text-ink-2">
        <span aria-hidden className="text-e-heap">⬚</span>
        <span className="font-semibold text-ink">{h.label}</span>
        <span className="text-[10.5px] text-ink-3">id {h.id}</span>
        {dead && (
          <span className="rounded border border-line px-1 font-sans text-[10px] font-semibold uppercase tracking-wide text-ink-3">
            ✕ unreachable — garbage
          </span>
        )}
      </div>
      <div className="grid gap-1.5">
        {h.fields.map((v, i) => (
          <VarBox key={v.name + i} v={v} badge={badgeFor(v, `heap|${h.id}|${v.name}`, prev)} srcId={`h${h.id}-${i}`} />
        ))}
      </div>
    </div>
  )
}

/** Key identifying a block across steps: the labels of it and every enclosing block. */
const blockKeys = (scope: ExecScopeBlock[]) => scope.map((_, i) => scope.slice(0, i + 1).map((b) => b.block).join(' › '))

/**
 * Lexical scopes at this step as nested boxes (outermost outside). A name that
 * an inner block redeclares is struck through and labelled "shadowed" in the
 * outer block; the inner one is labelled "shadows outer".
 */
function ScopePanel({ scope, prevScope }: { scope: ExecScopeBlock[]; prevScope: ExecScopeBlock[] | undefined }) {
  const keys = blockKeys(scope)
  const prevNames = new Map<string, Set<string>>()
  if (prevScope) blockKeys(prevScope).forEach((k, i) => prevNames.set(k, new Set(prevScope[i].names)))
  const left = prevScope ? blockKeys(prevScope).filter((k) => !keys.includes(k)).map((k) => k.split(' › ').pop()!) : []
  const render = (i: number): React.ReactNode => {
    if (i >= scope.length) return null
    const b = scope[i]
    const inner = new Set(scope.slice(i + 1).flatMap((x) => x.names))
    const outer = new Set(scope.slice(0, i).flatMap((x) => x.names))
    const prevSet = prevScope ? prevNames.get(keys[i]) : undefined
    const innermost = i === scope.length - 1
    return (
      <div
        className={'min-w-0 rounded-md border bg-surface px-2 pb-2 pt-1 ' + (innermost ? 'border-accent/70' : 'border-line')}
        aria-label={`${b.block}${innermost ? ' (innermost)' : ''}`}
        role="group"
      >
        <div className="mb-1 flex flex-wrap items-center gap-1.5 font-mono text-[11.5px] font-semibold text-ink-2">
          <span aria-hidden className="text-ink-3">{'{ }'}</span>
          <span>{b.block}</span>
          {innermost && <span className="ml-auto font-sans text-[10px] font-medium uppercase tracking-wide text-ink-3">innermost · current line</span>}
        </div>
        <ul className="mb-1 flex flex-wrap gap-1.5 font-mono text-[12px]">
          {b.names.length === 0 && <li className="font-sans text-[11px] text-ink-3 italic">no names declared yet</li>}
          {b.names.map((n) => {
            const shadowed = inner.has(n)
            const shadows = outer.has(n)
            const isNew = prevScope !== undefined && !(prevSet?.has(n) ?? false)
            return (
              <li
                key={n}
                className={
                  'flex items-baseline gap-1 rounded border px-1.5 py-0.5 ' +
                  (shadowed ? 'border-dashed border-line text-ink-3' : 'border-line bg-surface-2/60 text-ink') +
                  (isNew ? ' shadow-[0_0_0_2px_var(--accent)]' : '')
                }
              >
                <span className={shadowed ? 'line-through' : 'font-semibold'}>{n}</span>
                {shadowed && <span className="font-sans text-[10px] uppercase tracking-wide">shadowed</span>}
                {shadows && <span className={'font-sans text-[10px] uppercase tracking-wide' + (shadowed ? '' : ' text-ink-2')}>shadows outer</span>}
                {isNew && (
                  <span className="rounded bg-accent-soft px-1 font-sans text-[10px] font-semibold uppercase tracking-wide text-accent">+ new</span>
                )}
              </li>
            )
          })}
        </ul>
        {render(i + 1)}
      </div>
    )
  }
  return (
    <div className="grid gap-1.5">
      {render(0)}
      {left.length > 0 && <p className="text-[11px] text-ink-3">no longer visible here: {left.join(', ')}</p>}
    </div>
  )
}

interface Arrow {
  sx: number
  sy: number
  ex: number
  ey: number
  /** Pointer source id: stable while the pointer re-targets, so the arrow glides. */
  key: string
}

const arrowD = (a: { sx: number; sy: number; ex: number; ey: number }) => {
  const bulge = Math.max(a.sx, a.ex - 6) + 26 + Math.min(40, Math.abs(a.ey - a.sy) / 6)
  return `M ${a.sx} ${a.sy} C ${bulge} ${a.sy}, ${bulge} ${a.ey}, ${a.ex} ${a.ey}`
}

/** One pointer arrow: draws itself on when it appears and eases to a new target when it re-points. */
function ArrowPath({ a, markerId, reduced }: { a: Arrow; markerId: string; reduced: boolean }) {
  const ref = useRef<SVGPathElement>(null)
  const cur = useRef<{ sx: number; sy: number; ex: number; ey: number } | null>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const from = cur.current
    const to = { sx: a.sx, sy: a.sy, ex: a.ex, ey: a.ey }
    if (!from) {
      cur.current = to
      if (!reduced && typeof el.animate === 'function') {
        el.animate([{ strokeDasharray: '1 1', strokeDashoffset: 1 }, { strokeDasharray: '1 1', strokeDashoffset: 0 }], { duration: 420, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' })
      }
      return
    }
    if (reduced || (from.sx === to.sx && from.sy === to.sy && from.ex === to.ex && from.ey === to.ey)) {
      cur.current = to
      el.setAttribute('d', arrowD(to))
      return
    }
    const l = (p: number, q: number, k: number) => p + (q - p) * k
    const apply = (k: number) => {
      const c = { sx: l(from.sx, to.sx, k), sy: l(from.sy, to.sy, k), ex: l(from.ex, to.ex, k), ey: l(from.ey, to.ey, k) }
      cur.current = c
      el.setAttribute('d', arrowD(c))
    }
    apply(0)
    return tween(0, 1, (k) => apply(k), { duration: 420, easing: ease.inOutCubic })
  }, [a.sx, a.sy, a.ex, a.ey, reduced])
  return <path ref={ref} d={arrowD(a)} pathLength={1} fill="none" stroke={entityColor.ptr} strokeWidth={1.75} markerEnd={`url(#${markerId})`} />
}

/** Compute SVG paths from every pointer dot to its target (var by addr, heap object by id). */
function useArrows(container: React.RefObject<HTMLDivElement | null>, dep: unknown) {
  const [arrows, setArrows] = useState<Arrow[]>([])
  const [size, setSize] = useState({ w: 0, h: 0 })
  const compute = useCallback(() => {
    const root = container.current
    if (!root) return
    const rb = root.getBoundingClientRect()
    const out: Arrow[] = []
    root.querySelectorAll<HTMLElement>('[data-ptr-src]').forEach((src) => {
      const target = (src.getAttribute('aria-label') ?? '').replace(/^points to /, '')
      if (!target) return
      const esc = CSS.escape(target)
      const tgt =
        root.querySelector<HTMLElement>(`[data-heap="${esc}"]`) ?? root.querySelector<HTMLElement>(`[data-addr="${esc}"]`)
      if (!tgt) return
      const s = src.getBoundingClientRect()
      const t = tgt.getBoundingClientRect()
      const sx = s.right - rb.left
      const sy = s.top + s.height / 2 - rb.top
      const ex = t.right - rb.left + 2
      const ey = t.top + Math.min(18, t.height / 2) - rb.top
      out.push({ sx, sy, ex: ex + 6, ey, key: src.getAttribute('data-ptr-src') ?? target })
    })
    setArrows(out)
    setSize({ w: rb.width, h: rb.height })
  }, [container])
  useLayoutEffect(() => {
    compute()
  }, [compute, dep])
  useLayoutEffect(() => {
    const root = container.current
    if (!root) return
    const ro = new ResizeObserver(() => compute())
    ro.observe(root)
    window.addEventListener('resize', compute)
    // Boxes that pop in are briefly scaled: re-measure once their animation ends.
    root.addEventListener('animationend', compute)
    return () => {
      root.removeEventListener('animationend', compute)
      ro.disconnect()
      window.removeEventListener('resize', compute)
    }
  }, [compute, container])
  return { arrows, size }
}

export default function ExecViz({ code, steps, title }: ExecVizProps) {
  const s = useStepper(steps.length, 1600)
  const reduced = useReducedMotion()
  const step = steps[Math.min(s.index, steps.length - 1)]
  const prevStep = s.index > 0 ? steps[s.index - 1] : undefined
  const prev = useMemo(() => (prevStep ? prevValues(prevStep.frames, prevStep.heap) : null), [prevStep])
  const visited = useMemo(() => new Set(steps.slice(0, s.index).map((x) => x.line)), [steps, s.index])
  const stateRef = useRef<HTMLDivElement>(null)
  const { arrows, size } = useArrows(stateRef, s.index)
  const markerId = 'exec-arrow-' + useId().replace(/:/g, '')

  if (!step) {
    return (
      <VizFrame title={title ?? 'Step through the program'} fidelity="exact">
        <p className="text-sm text-ink-3">This trace has no steps.</p>
      </VizFrame>
    )
  }
  const frames = [...step.frames].map((f, d) => ({ f, d })).reverse()
  const prevFrameKeys = prevStep ? new Set(prevStep.frames.map((f, d) => d + f.func)) : null
  const prevHeapIds = prevStep ? new Set((prevStep.heap ?? []).map((h) => h.id)) : null
  const heap = step.heap ?? []
  const hasPtr = steps.some((x) => x.frames.some((f) => f.vars.some((v) => v.pointsTo)) || x.heap?.some((h) => h.fields.some((v) => v.pointsTo)))
  const hasHeap = steps.some((x) => (x.heap?.length ?? 0) > 0)
  const hasScope = steps.some((x) => x.scope !== undefined)

  return (
    <VizFrame
      title={title ?? 'Step through the program'}
      fidelity="exact"
      fidelityNote="Values and output match the real program. Memory addresses are illustrative, not real."
      footer={
        <Legend
          items={[
            { entity: 'func', label: 'stack frame', shape: '▤' },
            { entity: 'var', label: 'variable', shape: '▭' },
            ...(hasPtr ? [{ entity: 'ptr' as const, label: 'pointer', shape: '○→' }] : []),
            ...(hasHeap ? [{ entity: 'heap' as const, label: 'heap object', shape: '⬚' }] : []),
          ]}
        />
      }
    >
      <div
        tabIndex={0}
        onKeyDown={stepperKeys(s)}
        aria-label="Execution visualizer. Use left and right arrow keys to step."
        className="@container [font-variant-ligatures:none] rounded-lg outline-offset-4"
      >
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <StepControls s={s} label="Execution steps" />
          <span className="font-mono text-xs text-ink-3">line {step.line}</span>
        </div>
        <div className="grid gap-4 @2xl:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
          <div className="flex min-w-0 flex-col gap-3">
            <CodePanel code={code} current={step.line} visited={visited} />
            <NoteBox>
              <span className="mr-1.5 font-mono text-[11px] text-ink-3">
                {s.index + 1}/{steps.length}
              </span>
              <InlineMd text={step.note} />
            </NoteBox>
            <OutputConsole output={step.output ?? ''} prev={prevStep ? prevStep.output ?? '' : undefined} />
          </div>
          <div ref={stateRef} className="relative flex min-w-0 flex-col gap-3 pr-10">
            {hasScope && (
              <Panel title="Scope" icon="{ }" aside={<span className="text-[10.5px] text-ink-3">outermost block outside</span>}>
                {step.scope ? (
                  <ScopePanel scope={step.scope} prevScope={prevStep?.scope} />
                ) : (
                  <p className="text-xs text-ink-3 italic">scope not traced for this step</p>
                )}
              </Panel>
            )}
            <Panel title="Call stack" icon="▤" aside={<span className="text-[10.5px] text-ink-3">top of stack first</span>}>
              <div className="grid gap-2">
                {frames.map(({ f, d }) => (
                  <FrameBox key={d + f.func} f={f} depth={d} top={d === step.frames.length - 1} prev={prev} pushed={!!prevFrameKeys && !prevFrameKeys.has(d + f.func)} />
                ))}
                {frames.length === 0 && <p className="text-xs text-ink-3 italic">empty — the program has finished</p>}
              </div>
            </Panel>
            {(heap.length > 0 || hasHeap) && (
              <Panel title="Heap" icon="⬚">
                <div className="grid gap-2">
                  {heap.map((h) => (
                    <HeapBox key={h.id} h={h} prev={prev} fresh={!!prevHeapIds && !prevHeapIds.has(h.id)} />
                  ))}
                  {heap.length === 0 && <p className="text-xs text-ink-3 italic">no heap objects in this step</p>}
                </div>
              </Panel>
            )}
            <svg
              aria-hidden
              className="pointer-events-none absolute left-0 top-0 overflow-visible"
              width={size.w}
              height={size.h}
              style={{ transition: reduced ? 'none' : 'opacity 200ms' }}
            >
              <defs>
                <marker id={markerId} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                  <path d="M 0 0 L 10 5 L 0 10 z" fill={entityColor.ptr} />
                </marker>
              </defs>
              {arrows.map((a) => (
                <ArrowPath key={a.key} a={a} markerId={markerId} reduced={reduced} />
              ))}
            </svg>
          </div>
        </div>
      </div>
    </VizFrame>
  )
}
