/**
 * ExprViz — parse a Go expression (int/bool literals), draw its precedence
 * tree, then evaluate it bottom-up step by step, including && / || short-circuit.
 */
import { useId, useMemo, useState } from 'react'
import type { ExprVizProps } from '../types/viz.ts'
import { Legend, StepControls, VizFrame, entityColor, useReducedMotion, useStepper } from './kit.tsx'
import { InlineMd, NoteBox, chipCls, stepperKeys } from './a/common.tsx'
import { ExprError, evalSteps, fmtVal, fullParen, inInt64, parse, typecheck, walk, type ENode, type EvalStep, type Val } from './a/expr.ts'

const DEFAULT_PRESETS = [
  '1 + 2 * 3',
  '(1 + 2) * 3',
  '1 << 3 + 1',
  '-7 / 2',
  '-7 % 3',
  '5 &^ 3 | 8',
  '1 < 2 && 3 > 4 || true',
  'false && 10 / 2 == 5',
  '!(2 > 1) || 10 % 4 == 2',
  '1 + true',
  '5 / (3 - 3)',
]

const SLOT = 64
const LEVEL = 70
const R = 19

interface Laid {
  n: ENode
  x: number
  y: number
  parent?: number
}

function layout(root: ENode): { nodes: Laid[]; w: number; h: number } {
  const nodes: Laid[] = []
  let slot = 0
  let maxDepth = 0
  const go = (n: ENode, depth: number, parent?: number): number => {
    maxDepth = Math.max(maxDepth, depth)
    let x: number
    const idx = nodes.length
    nodes.push({ n, x: 0, y: depth * LEVEL + 30, parent })
    if (n.kids.length === 0) x = slot++ * SLOT + SLOT / 2
    else {
      const xs = n.kids.map((k) => go(k, depth + 1, n.id))
      x = (xs[0] + xs[xs.length - 1]) / 2
    }
    nodes[idx].x = x
    return x
  }
  go(root, 0)
  return { nodes, w: Math.max(slot, 1) * SLOT, h: maxDepth * LEVEL + 78 }
}

function Tree({ root, vals, step, errNode }: { root: ENode; vals: Map<number, Val> | null; step?: EvalStep; errNode?: number }) {
  const reduced = useReducedMotion()
  const { nodes, w, h } = useMemo(() => layout(root), [root])
  const pos = new Map(nodes.map((l) => [l.n.id, l]))
  const tr = reduced ? undefined : 'opacity 250ms, stroke-width 200ms'
  return (
    <div className="overflow-x-auto">
      <svg
        role="img"
        aria-label={`Expression tree for ${fullParen(root)}`}
        viewBox={`0 0 ${w} ${h}`}
        width={w}
        height={h}
        className="mx-auto block max-w-none"
      >
        {nodes.map((l) =>
          l.parent === undefined ? null : (
            <line
              key={'e' + l.n.id}
              x1={pos.get(l.parent)!.x}
              y1={pos.get(l.parent)!.y}
              x2={l.x}
              y2={l.y}
              stroke="var(--line)"
              strokeWidth={2}
              strokeDasharray={step?.skipped.has(l.n.id) ? '4 4' : undefined}
            />
          ),
        )}
        {nodes.map((l) => {
          const n = l.n
          const done = step?.done.has(n.id)
          const skipped = step?.skipped.has(n.id)
          const cur = step?.node === n.id
          const err = errNode === n.id
          const v = vals?.get(n.id)
          const isOp = n.kind !== 'lit'
          const label = isOp ? n.op! : n.text!
          const stroke = err ? 'var(--err)' : cur ? 'var(--accent)' : isOp ? entityColor.func : entityColor.var
          const lw = Math.max(34, label.length * 8 + 16)
          return (
            <g key={n.id} style={{ opacity: skipped ? 0.4 : 1, transition: tr }}>
              {isOp ? (
                <circle className="motion-paint" cx={l.x} cy={l.y} r={R} fill="var(--surface)" stroke={stroke} strokeWidth={cur || err ? 3 : 2} strokeDasharray={skipped ? '4 3' : undefined} />
              ) : (
                <rect className="motion-paint" x={l.x - lw / 2} y={l.y - 15} width={lw} height={30} rx={8} fill="var(--surface)" stroke={stroke} strokeWidth={cur || err ? 3 : 2} strokeDasharray={skipped ? '4 3' : undefined} />
              )}
              <text x={l.x} y={l.y + 4.5} textAnchor="middle" className="fill-ink font-mono text-[13px] font-semibold">
                {label}
              </text>
              {done && !skipped && v && (
                <g className="motion-pop">
                  <rect
                    x={l.x - Math.max(22, String(v.v).length * 7.4 + 10) / 2}
                    y={l.y + 21}
                    width={Math.max(22, String(v.v).length * 7.4 + 10)}
                    height={18}
                    rx={9}
                    fill={cur ? 'var(--accent)' : 'var(--accent-soft)'}
                  />
                  <text x={l.x} y={l.y + 34} textAnchor="middle" className={'font-mono text-[11.5px] ' + (cur ? 'fill-surface' : 'fill-ink')}>
                    {fmtVal(v)}
                    {!inInt64(v) ? ' ⚠' : ''}
                  </text>
                </g>
              )}
              {skipped && !(l.parent !== undefined && step!.skipped.has(l.parent)) && (
                <text x={l.x + (isOp ? R : lw / 2) + 5} y={l.y + 4} textAnchor="start" className="fill-ink-2 text-[10.5px] italic">
                  not evaluated
                </text>
              )}
            </g>
          )
        })}
      </svg>
    </div>
  )
}

export default function ExprViz({ initial, presets }: ExprVizProps) {
  const [src, setSrc] = useState(initial)
  const inputId = useId()
  const parsed = useMemo(() => {
    try {
      const root = parse(src)
      try {
        const vals = typecheck(root)
        return { root, vals, steps: evalSteps(root, vals), err: null as ExprError | null }
      } catch (e) {
        if (e instanceof ExprError) return { root, vals: null, steps: [] as EvalStep[], err: e }
        throw e
      }
    } catch (e) {
      if (e instanceof ExprError) return { root: null, vals: null, steps: [] as EvalStep[], err: e }
      throw e
    }
  }, [src])
  const s = useStepper(parsed.steps.length + 1, 1300)
  const step = s.index > 0 ? parsed.steps[s.index - 1] : undefined
  const list = presets && presets.length ? presets : DEFAULT_PRESETS
  const final = parsed.root && parsed.vals ? parsed.vals.get(parsed.root.id) : undefined
  const outOfRange = parsed.vals ? [...parsed.vals.values()].some((v) => !inInt64(v)) : false
  let firstOut: Val | undefined
  if (parsed.root && parsed.vals) walk(parsed.root, (n) => { const v = parsed.vals!.get(n.id)!; if (!inInt64(v) && !firstOut) firstOut = v })

  const choose = (e: string) => {
    setSrc(e)
    s.reset()
  }

  return (
    <VizFrame
      title="Expression tree & evaluation"
      fidelity="exact"
      fidelityNote="Precedence, results and compiler errors match Go for int and bool constant expressions."
      footer={
        <Legend
          items={[
            { entity: 'var', label: 'literal (operand)', shape: '▢' },
            { entity: 'func', label: 'operator', shape: '◯' },
          ]}
        />
      }
    >
      <div tabIndex={0} onKeyDown={stepperKeys(s)} className="@container [font-variant-ligatures:none] flex flex-col gap-3 rounded-lg outline-offset-4" aria-label="Expression evaluator. Arrow keys step.">
        <div className="flex flex-col gap-2">
          <label htmlFor={inputId} className="text-xs font-medium text-ink-2">Go expression (int and bool literals)</label>
          <input
            id={inputId}
            value={src}
            onChange={(e) => choose(e.target.value)}
            spellCheck={false}
            autoComplete="off"
            className="rounded-md border border-line bg-surface px-2.5 py-1.5 font-mono text-[14px] text-ink"
          />
          <div className="flex flex-wrap gap-1.5" aria-label="Example expressions">
            {list.map((p) => (
              <button key={p} type="button" className={chipCls} onClick={() => choose(p)} aria-pressed={p === src}>
                {p}
              </button>
            ))}
          </div>
        </div>

        {parsed.root && (
          <p className="font-mono text-[12.5px] text-ink-2">
            <span className="font-sans text-xs text-ink-3">Grouped by precedence: </span>
            {fullParen(parsed.root)}
          </p>
        )}

        {parsed.err && (
          <NoteBox tone="err">
            <div className="font-mono text-[12.5px] text-err">
              <span aria-hidden>✕ </span>
              {parsed.err.kind === 'compile' ? 'compile error: ' : ''}
              {parsed.err.message}
            </div>
            <p className="mt-0.5">
              {parsed.err.kind === 'compile'
                ? 'Constant expressions are checked and computed by the compiler, so this program never runs.'
                : 'The expression could not be parsed.'}
            </p>
          </NoteBox>
        )}

        {parsed.root && (
          <div className="rounded-lg border border-line bg-surface-2/40 py-2">
            <Tree root={parsed.root} vals={parsed.vals} step={step} errNode={parsed.err?.nodeId} />
          </div>
        )}

        {parsed.vals && (
          <>
            <StepControls s={s} label="Evaluation steps" />
            <NoteBox tone={step && step.skipped.size && step.note.startsWith('Short') ? 'warn' : 'info'}>
              {step ? (
                <InlineMd text={step.note} />
              ) : (
                <span>
                  Parsed. Operators with higher precedence sit lower in the tree and are computed first. Press ▶| to evaluate
                  bottom-up, left to right.
                </span>
              )}
              {s.index === s.count - 1 && final && (
                <div className="mt-1 font-mono text-[13px] text-ink">
                  <span aria-hidden>✓ </span>result: <strong>{fmtVal(final)}</strong> <span className="text-ink-3">(untyped {final.t} constant)</span>
                </div>
              )}
            </NoteBox>
            {outOfRange && firstOut && (
              <NoteBox tone="warn">
                ⚠ A value here ({String(firstOut.v)}) does not fit in int64. As a constant expression the compiler computes it
                exactly, but using the final value as an <code className="font-mono">int</code> (e.g. in fmt.Println) is a compile
                error if it overflows; with int variables at run time it would wrap instead.
              </NoteBox>
            )}
          </>
        )}
        <p className="text-xs text-ink-3">
          Precedence, high to low: <span className="font-mono">* / % &lt;&lt; &gt;&gt; &amp; &amp;^</span> ›{' '}
          <span className="font-mono">+ - | ^</span> › <span className="font-mono">== != &lt; &lt;= &gt; &gt;=</span> ›{' '}
          <span className="font-mono">&amp;&amp;</span> › <span className="font-mono">||</span>; unary operators bind tightest. All-constant
          expressions are evaluated at compile time with arbitrary precision; this tool keeps to values that fit in int64 for
          the step-by-step view and flags any that do not. The steps show the order Go uses for non-constant operands.
        </p>
      </div>
    </VizFrame>
  )
}
