/**
 * BitsViz — a Go integer as bits. Toggle bits, run x++ / x-- / x *= 2 / -x / ^x
 * with Go's wrap-around, read the two's complement weights, and convert to
 * other integer types exactly like a Go conversion T(x).
 */
import { useId, useState } from 'react'
import type { BitsVizProps, IntType } from '../types/viz.ts'
import { Legend, VizFrame, entityColor } from './kit.tsx'
import { NoteBox, Panel, btnCls } from './a/common.tsx'

const TYPES: IntType[] = ['int8', 'uint8', 'int16', 'uint16', 'int32', 'uint32']

const info = (t: IntType) => {
  const bits = Number(t.replace(/\D/g, ''))
  const signed = !t.startsWith('u')
  const min = signed ? -(2 ** (bits - 1)) : 0
  const max = signed ? 2 ** (bits - 1) - 1 : 2 ** bits - 1
  return { bits, signed, min, max }
}

/** Go conversion / wrap-around: keep the low N bits, reinterpret as T. */
function wrap(v: number, t: IntType): number {
  const { bits, signed } = info(t)
  const m = 2 ** bits
  let r = ((v % m) + m) % m
  if (signed && r >= m / 2) r -= m
  return r
}
const pattern = (v: number, t: IntType) => ((v % 2 ** info(t).bits) + 2 ** info(t).bits) % 2 ** info(t).bits
const hex = (v: number, t: IntType) => '0x' + pattern(v, t).toString(16).toUpperCase().padStart(info(t).bits / 4, '0')

interface Last {
  stmt: string
  before: number
  after: number
  note: string
  tone: 'info' | 'warn' | 'err'
}

export default function BitsViz({ type: initialType, initial, allowTypeSwitch }: BitsVizProps) {
  const [t, setT] = useState<IntType>(initialType)
  const [v, setV] = useState(() => wrap(initial, initialType))
  const [last, setLast] = useState<Last | null>(
    initial !== wrap(initial, initialType)
      ? {
          stmt: `x := ${initialType}(${initial})`,
          before: initial,
          after: wrap(initial, initialType),
          note: `Note: ${initial} does not fit in ${initialType}. As a constant this is a compile error; the lab shows the wrapped runtime value.`,
          tone: 'warn',
        }
      : null,
  )
  const [input, setInput] = useState('')
  const inputId = useId()
  const { bits, signed, min, max } = info(t)
  const p = pattern(v, t)

  const apply = (stmt: string, exact: number) => {
    const after = wrap(exact, t)
    const wrapped = after !== exact
    setLast({
      stmt,
      before: v,
      after,
      tone: wrapped ? 'warn' : 'info',
      note: wrapped
        ? `The exact result ${exact} is outside ${t} (${min}…${max}), so it wraps around: only the low ${bits} bits are kept. At run time Go never panics on integer overflow.`
        : `Result fits in ${t}.`,
    })
    setV(after)
  }

  const toggle = (k: number) => {
    const isOn = (p / 2 ** k) % 2 >= 1
    const nv = wrap(isOn ? p - 2 ** k : p + 2 ** k, t)
    const w = signed && k === bits - 1 ? -(2 ** k) : 2 ** k
    setLast({
      stmt: `x ^= 1 << ${k}`,
      before: v,
      after: nv,
      tone: 'info',
      note: `Flipped bit ${k} (weight ${w > 0 ? '+' : ''}${w}${signed && k === bits - 1 ? ', the sign bit' : ''}).`,
    })
    setV(nv)
  }

  const convert = (nt: IntType) => {
    if (nt === t) return
    const nv = wrap(v, nt)
    const ni = info(nt)
    let how: string
    if (ni.bits > bits)
      how = signed
        ? `Widening from signed ${t}: the value is sign-extended (copies of bit ${bits - 1} fill the new high bits).`
        : `Widening from unsigned ${t}: the value is zero-extended (new high bits are 0).`
    else if (ni.bits < bits) how = `Narrowing: only the low ${ni.bits} bits are kept; the high bits are dropped.`
    else how = `Same size: the bits stay exactly the same, only their meaning changes (signed ↔ unsigned).`
    setLast({
      stmt: `y := ${nt}(x)   // x is ${t}(${v})`,
      before: v,
      after: nv,
      tone: nv !== v ? 'warn' : 'info',
      note: how + (nv !== v ? ` The number changes: ${v} → ${nv}.` : ' The number is unchanged.'),
    })
    setT(nt)
    setV(nv)
  }

  const setFromInput = () => {
    const s = input.trim()
    if (!/^[-+]?(\d+|0[xX][0-9a-fA-F]+|0[bB][01]+)$/.test(s)) {
      setLast({ stmt: `x = ${s}`, before: v, after: v, tone: 'err', note: 'Enter an integer literal, e.g. 42, -7, 0xFF or 0b1010.' })
      return
    }
    const neg = s.startsWith('-')
    const body = s.replace(/^[-+]/, '')
    const n = (neg ? -1 : 1) * Number(body.toLowerCase().startsWith('0b') ? parseInt(body.slice(2), 2) : Number(body))
    if (n < min || n > max) {
      setLast({
        stmt: `x = ${s}`,
        before: v,
        after: v,
        tone: 'err',
        note: `compile error: cannot use ${s} (untyped int constant) as ${t} value in assignment (overflows). Constants are checked at compile time — they never wrap.`,
      })
      return
    }
    setLast({ stmt: `x = ${s}`, before: v, after: n, tone: 'info', note: `Assigned ${n}.` })
    setV(n)
    setInput('')
  }

  // Weighted sum explanation (two's complement).
  const terms: number[] = []
  for (let k = bits - 1; k >= 0; k--) if ((p / 2 ** k) % 2 >= 1) terms.push(signed && k === bits - 1 ? -(2 ** k) : 2 ** k)

  return (
    <VizFrame
      title={`Integer bits: ${t}`}
      fidelity="exact"
      fidelityNote="Bit patterns, wrap-around and conversions match Go exactly."
      footer={
        <Legend
          items={[
            { entity: 'var', label: 'bit = 1', shape: '■' },
            { entity: 'var', label: 'bit = 0', shape: '□' },
            { entity: 'lock', label: 'sign bit (signed types)', shape: '±' },
          ]}
        />
      }
    >
      <div className="@container [font-variant-ligatures:none] flex flex-col gap-4">
        <div className="flex flex-wrap items-end gap-x-6 gap-y-2">
          <div>
            <div className="text-[11px] uppercase tracking-wide text-ink-3">var x {t}</div>
            <div className="font-mono text-3xl font-semibold text-ink" aria-live="polite">{v}</div>
          </div>
          <dl className="grid grid-cols-[auto_auto] gap-x-3 font-mono text-[12.5px]">
            <dt className="text-ink-3">hex</dt>
            <dd className="text-ink">{hex(v, t)}</dd>
            <dt className="text-ink-3">range</dt>
            <dd className="text-ink-2">
              {min} … {max}
            </dd>
          </dl>
        </div>

        <Panel title={`${bits} bits — click a bit to flip it`} icon="▦">
          <div className="overflow-x-auto pb-1">
            <div className="flex min-w-max gap-2" role="group" aria-label={`bits of x, most significant first`}>
              {Array.from({ length: bits / 4 }, (_, g) => (
                <div key={g} className="flex gap-0.5">
                  {Array.from({ length: 4 }, (_, j) => {
                    const k = bits - 1 - (g * 4 + j)
                    const on = (p / 2 ** k) % 2 >= 1
                    const sign = signed && k === bits - 1
                    const w = sign ? -(2 ** k) : 2 ** k
                    return (
                      <div key={k} className="flex flex-col items-center">
                        <span aria-hidden className="font-mono text-[9.5px] text-ink-3">{k}</span>
                        <button
                          type="button"
                          aria-pressed={on}
                          aria-label={`bit ${k}${sign ? ' (sign bit)' : ''}, weight ${w}, ${on ? 'one' : 'zero'}`}
                          onClick={() => toggle(k)}
                          className={
                            'h-9 w-7 rounded-md border-2 font-mono text-sm font-semibold transition-colors duration-150 ' +
                            (on ? 'text-surface' : 'bg-surface text-ink-3')
                          }
                          style={{
                            borderColor: sign ? entityColor.lock : entityColor.var,
                            background: on ? (sign ? entityColor.lock : entityColor.var) : undefined,
                          }}
                        >
                          {on ? 1 : 0}
                        </button>
                        <span aria-hidden className={'mt-0.5 font-mono text-[9px] ' + (sign ? 'font-semibold text-e-lock' : 'text-ink-3')}>
                          {sign ? '±' : ''}
                          {bits <= 16 || k < 12 || k === bits - 1 ? (sign ? `-${2 ** k}` : 2 ** k) : `2^${k}`}
                        </span>
                      </div>
                    )
                  })}
                </div>
              ))}
            </div>
          </div>
          <p className="mt-2 font-mono text-[12px] text-ink-2">
            {terms.length === 0 ? '0' : terms.map((x, i) => (i === 0 ? String(x) : x < 0 ? ` − ${-x}` : ` + ${x}`)).join('')} = {v}
          </p>
          {signed ? (
            <p className="mt-1 text-xs text-ink-3">
              Two's complement: the top bit has weight −{2 ** (bits - 1)} instead of +{2 ** (bits - 1)}. So all ones is −1, and −x
              = ^x + 1 (flip every bit, then add one).
            </p>
          ) : (
            <p className="mt-1 text-xs text-ink-3">Unsigned: every bit has a positive weight, so the value is never negative.</p>
          )}
        </Panel>

        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Operations">
          <button type="button" className={btnCls + ' font-mono'} onClick={() => apply('x++', v + 1)}>x++</button>
          <button type="button" className={btnCls + ' font-mono'} onClick={() => apply('x--', v - 1)}>x--</button>
          <button type="button" className={btnCls + ' font-mono'} onClick={() => apply('x *= 2', v * 2)}>x *= 2</button>
          <button type="button" className={btnCls + ' font-mono'} onClick={() => apply('x = -x', -v)}>x = -x</button>
          <button type="button" className={btnCls + ' font-mono'} onClick={() => apply('x = ^x', signed ? -v - 1 : max - v)}>x = ^x</button>
          <button type="button" className={btnCls + ' font-mono'} onClick={() => apply(`x = ${max}`, max)}>max</button>
          <button type="button" className={btnCls + ' font-mono'} onClick={() => apply(`x = ${min}`, min)}>min</button>
          <form
            className="flex gap-1"
            onSubmit={(e) => {
              e.preventDefault()
              setFromInput()
            }}
          >
            <label htmlFor={inputId} className="sr-only">Assign a constant to x</label>
            <span className="self-center font-mono text-[12.5px] text-ink-3">x =</span>
            <input
              id={inputId}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="200"
              className="w-20 rounded-md border border-line bg-surface px-2 font-mono text-[13px] text-ink placeholder:text-ink-3"
            />
            <button type="submit" className={btnCls}>Set</button>
          </form>
        </div>

        {last && (
          <NoteBox tone={last.tone}>
            <div className="font-mono text-[12.5px] text-ink">
              <span aria-hidden className="mr-1">{last.tone === 'err' ? '✕' : last.tone === 'warn' ? '⚠' : '✓'}</span>
              {last.stmt}
              {last.tone !== 'err' && (
                <span className="text-ink-3">
                  {'  // '}
                  {last.before} → {last.after}
                </span>
              )}
            </div>
            <p className="mt-0.5">{last.note}</p>
          </NoteBox>
        )}

        {allowTypeSwitch && (
          <Panel title="Convert to another type: T(x)" icon="⇄">
            <div className="grid grid-cols-2 gap-1.5 @md:grid-cols-3 @2xl:grid-cols-6">
              {TYPES.map((nt) => {
                const r = wrap(v, nt)
                const cur = nt === t
                return (
                  <button
                    key={nt}
                    type="button"
                    disabled={cur}
                    aria-current={cur ? 'true' : undefined}
                    onClick={() => convert(nt)}
                    className={
                      'rounded-lg border px-2 py-1.5 text-left font-mono text-[12px] transition-colors ' +
                      (cur ? 'border-accent bg-accent-soft' : 'border-line bg-surface hover:border-accent')
                    }
                  >
                    <div className="text-ink-2">{cur ? `x (${nt})` : `${nt}(x)`}</div>
                    <div className={'text-[13px] font-semibold ' + (r !== v ? 'text-warn' : 'text-ink')}>
                      {r}
                      {r !== v && <span className="ml-1 font-sans text-[10px] font-normal">⚠ changed</span>}
                    </div>
                  </button>
                )
              })}
            </div>
            <p className="mt-1.5 text-xs text-ink-3">
              Conversions between integer types never fail at run time: Go sign-extends (signed source) or zero-extends
              (unsigned source), then keeps the low bits of the target size. Converting an out-of-range <em>constant</em>,
              like <code className="font-mono">int8(200)</code>, is a compile error: constant 200 overflows int8.
            </p>
          </Panel>
        )}
        <p className="text-xs text-ink-3">
          Overflow of variables wraps silently at run time. Constant expressions are checked at compile time:{' '}
          <code className="font-mono">var x int8 = 127 + 1</code> fails with “cannot use 127 + 1 (untyped int constant 128) as int8
          value in variable declaration (overflows)”.
        </p>
      </div>
    </VizFrame>
  )
}
