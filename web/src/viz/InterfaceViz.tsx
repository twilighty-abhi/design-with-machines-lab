/**
 * InterfaceViz — exact Go rules for interface satisfaction, method sets,
 * interface values and type assertions. Compiler and panic messages were
 * checked against go1.27.5 (gc) output.
 */
import { useMemo, useState } from 'react'
import type { IfaceTypeMethod, InterfaceVizProps } from '../types/viz.ts'
import { Legend, VizFrame } from './kit.tsx'
import { Button, GoCode, ModelNote, PanelTitle, Segmented, Status, cx, noLig } from './b/ui.tsx'

type Iface = InterfaceVizProps['interfaces'][number]
type CType = InterfaceVizProps['types'][number]
type Recv = 'T' | '*T'

const DEFAULT: InterfaceVizProps = {
  interfaces: [
    { name: 'Shape', methods: [{ sig: 'Area() float64' }, { sig: 'Perimeter() float64' }] },
    { name: 'Stringer', methods: [{ sig: 'String() string' }] },
  ],
  types: [
    { name: 'Circle', methods: [{ sig: 'Area() float64', receiver: 'pointer' }, { sig: 'Perimeter() float64', receiver: 'value' }] },
    { name: 'Square', methods: [{ sig: 'Area() float64', receiver: 'value' }, { sig: 'Perimeter() float64', receiver: 'value' }, { sig: 'String() string', receiver: 'value' }] },
  ],
}

const norm = (s: string) => s.replace(/\s+/g, ' ').replace(/\s*\(\s*/g, '(').replace(/\s*\)\s*/g, ') ').trim()
const mname = (sig: string) => sig.slice(0, sig.indexOf('(')).trim() || sig.trim()
const varName = (t: string) => {
  const v = t.charAt(0).toLowerCase()
  // avoid clashing with the interface variable `s` used in the examples
  return v === 's' ? t.slice(0, 2).toLowerCase() : v
}
const tname = (t: string, r: Recv) => (r === '*T' ? '*' + t : t)
const qual = (t: string, r: Recv) => (r === '*T' ? '*main.' + t : 'main.' + t)

type Check =
  | { name: string; want: string; ok: true; via: 'value' | 'pointer' }
  | { name: string; want: string; ok: false; why: 'missing' | 'pointer' | 'wrong'; have?: string }

/** Per-method check in sorted method-name order (the order gc reports in). */
function checkMethods(iface: Iface, t: CType, r: Recv): Check[] {
  const ms = [...iface.methods].sort((a, b) => mname(a.sig).localeCompare(mname(b.sig)))
  return ms.map((m): Check => {
    const name = mname(m.sig)
    const tm: IfaceTypeMethod | undefined = t.methods.find((x) => mname(x.sig) === name)
    if (!tm) return { name, want: m.sig, ok: false, why: 'missing' }
    // gc reports "has pointer receiver" before checking the signature.
    if (tm.receiver === 'pointer' && r === 'T') return { name, want: m.sig, ok: false, why: 'pointer' }
    if (norm(tm.sig) !== norm(m.sig)) return { name, want: m.sig, ok: false, why: 'wrong', have: tm.sig }
    return { name, want: m.sig, ok: true, via: tm.receiver }
  })
}
function implementsIface(iface: Iface, t: CType, r: Recv) {
  return checkMethods(iface, t, r).every((c) => c.ok)
}
function reason(c: Check & { ok: false }) {
  if (c.why === 'missing') return `missing method ${c.name}`
  if (c.why === 'pointer') return `method ${c.name} has pointer receiver`
  return `wrong type for method ${c.name})\n\t\thave ${c.have}\n\t\twant ${c.want}`
}
/** Exact gc message for `var s I = x` where x is a variable of type T or *T. */
function compileError(iface: Iface, t: CType, r: Recv, checks: Check[]) {
  const bad = checks.find((c) => !c.ok) as (Check & { ok: false }) | undefined
  if (!bad) return null
  const desc = r === 'T' ? `variable of struct type ${t.name}` : `variable of type *${t.name}`
  const rs = reason(bad)
  const tail = bad.why === 'wrong' ? `(${rs}` : `(${rs})`
  return `cannot use ${varName(t.name)} (${desc}) as ${iface.name} value in variable declaration: ${tname(t.name, r)} does not implement ${iface.name} ${tail}`
}

type Held = { kind: 'nil-iface' } | { kind: 'value'; t: CType; r: Recv } | { kind: 'nil-ptr'; t: CType }
type Target = { kind: 'type'; t: CType; r: Recv } | { kind: 'iface'; i: Iface }

export default function InterfaceViz(props: Partial<InterfaceVizProps>) {
  const interfaces = props.interfaces?.length ? props.interfaces : DEFAULT.interfaces
  const types = props.types?.length ? props.types : DEFAULT.types

  const [ii, setIi] = useState(0)
  const [ti, setTi] = useState(0)
  const [recv, setRecv] = useState<Recv>('T')
  const [dragOver, setDragOver] = useState<number | null>(null)

  const iface = interfaces[Math.min(ii, interfaces.length - 1)]
  const ctype = types[Math.min(ti, types.length - 1)]
  const checks = useMemo(() => checkMethods(iface, ctype, recv), [iface, ctype, recv])
  const ok = checks.every((c) => c.ok)
  const err = compileError(iface, ctype, recv, checks)
  const v = varName(ctype.name)

  // ----- Interface value + assertions ------------------------------------
  const candidates: Held[] = useMemo(() => {
    const out: Held[] = [{ kind: 'nil-iface' }]
    for (const t of types) {
      if (implementsIface(iface, t, 'T')) out.push({ kind: 'value', t, r: 'T' })
      if (implementsIface(iface, t, '*T')) out.push({ kind: 'value', t, r: '*T' }, { kind: 'nil-ptr', t })
    }
    return out
  }, [types, iface])
  const heldKey = (h: Held) => (h.kind === 'nil-iface' ? 'nil' : h.kind === 'nil-ptr' ? 'nilptr:' + h.t.name : `${h.r}:${h.t.name}`)
  const [heldSel, setHeldSel] = useState<string>('')
  const held = candidates.find((c) => heldKey(c) === heldSel) ?? candidates.find((c) => c.kind === 'value') ?? candidates[0]

  const targets: Target[] = useMemo(
    () => [
      ...types.flatMap((t) => [{ kind: 'type' as const, t, r: 'T' as Recv }, { kind: 'type' as const, t, r: '*T' as Recv }]),
      ...interfaces.filter((x) => x !== iface).map((i) => ({ kind: 'iface' as const, i })),
    ],
    [types, interfaces, iface],
  )
  const targetKey = (t: Target) => (t.kind === 'iface' ? 'i:' + t.i.name : `${t.r}:${t.t.name}`)
  const targetLabel = (t: Target) => (t.kind === 'iface' ? t.i.name : tname(t.t.name, t.r))
  const [tgtSel, setTgtSel] = useState('')
  const target =
    targets.find((t) => targetKey(t) === tgtSel) ??
    targets.find((t) => t.kind === 'iface' || implementsIface(iface, t.t, t.r)) ??
    targets[0]
  const [checked, setChecked] = useState(true)
  const [ran, setRan] = useState(false)

  const heldDecl = (h: Held) =>
    h.kind === 'nil-iface'
      ? `var s ${iface.name}            // nil interface`
      : h.kind === 'nil-ptr'
        ? `var p *${h.t.name}             // nil pointer\nvar s ${iface.name} = p       // s holds (*${h.t.name}, nil)`
        : `var s ${iface.name} = ${h.r === '*T' ? '&' : ''}${h.t.name}{}`
  const dynType = held.kind === 'nil-iface' ? null : held.kind === 'nil-ptr' ? '*main.' + held.t.name : qual(held.t.name, held.r)

  const assertion = useMemo(() => {
    if (!target) return null
    const expr = `s.(${targetLabel(target)})`
    // Compile-time: asserting to a concrete type that cannot implement the static interface type.
    if (target.kind === 'type' && !implementsIface(iface, target.t, target.r)) {
      const c = checkMethods(iface, target.t, target.r).find((x) => !x.ok) as Check & { ok: false }
      const rs = reason(c)
      return {
        kind: 'compile' as const,
        text: `impossible type assertion: ${expr}\n\t${tname(target.t.name, target.r)} does not implement ${iface.name} (${c.why === 'wrong' ? rs : rs + ')'}`,
      }
    }
    let success: boolean
    let failMsg = ''
    if (held.kind === 'nil-iface') {
      success = false
      failMsg = target.kind === 'type' ? `interface conversion: main.${iface.name} is nil, not ${qual(target.t.name, target.r)}` : `interface conversion: interface is nil, not main.${target.i.name}`
    } else {
      const ht = held.t
      const hr: Recv = held.kind === 'nil-ptr' ? '*T' : held.r
      if (target.kind === 'type') {
        success = target.t.name === ht.name && target.r === hr
        if (!success) failMsg = `interface conversion: main.${iface.name} is ${qual(ht.name, hr)}, not ${qual(target.t.name, target.r)}`
      } else {
        const cs = checkMethods(target.i, ht, hr)
        success = cs.every((c) => c.ok)
        const first = cs.find((c) => !c.ok)
        if (!success && first) failMsg = `interface conversion: ${qual(ht.name, hr)} is not main.${target.i.name}: missing method ${first.name}`
      }
    }
    const zero = target.kind === 'type' ? (target.r === '*T' ? 'nil' : `${target.t.name}{}`) : 'nil'
    const val =
      held.kind === 'nil-ptr'
        ? target.kind === 'type'
          ? `(*${held.t.name})(nil)`
          : `(*${held.t.name}, nil)`
        : held.kind === 'value'
          ? target.kind === 'type'
            ? held.r === '*T' ? `&${held.t.name}{}` : `${held.t.name}{}`
            : `(${qual(held.t.name, held.r)}, ${held.r === '*T' ? `&${held.t.name}{}` : `${held.t.name}{}`})`
          : 'nil'
    return { kind: 'run' as const, success, failMsg, zero, val, expr }
  }, [target, held, iface])

  const assertCode =
    assertion && target
      ? checked
        ? `v, ok := s.(${targetLabel(target)})`
        : `v := s.(${targetLabel(target)}) // panics if it fails`
      : ''

  const ifaceIcon = (
    <svg width="18" height="22" viewBox="0 0 18 22" aria-hidden className="shrink-0 text-e-iface">
      <path d="M2 1h14v6a4 4 0 0 0 0 8v6H2z" fill="currentColor" fillOpacity="0.15" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  )
  const plugIcon = (
    <svg width="18" height="22" viewBox="0 0 18 22" aria-hidden className="shrink-0 text-e-var">
      <path d="M8 1h8v20H8v-6H6a4 4 0 0 1 0-8h2z" fill="currentColor" fillOpacity="0.15" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  )

  return (
    <VizFrame
      title="Interfaces, method sets & type assertions"
      fidelity="exact"
      fidelityNote="Satisfaction rules, compiler errors and panic messages match go1.27.5 (gc). Addresses and the itab picture are illustrative."
    >
      <div className="space-y-5" style={noLig}>
        <p className="text-sm text-ink-2">
          Pick an interface and a concrete type (or drag a type onto an interface). Toggle <b>T</b> / <b>*T</b> to see how pointer receivers change the method set.
        </p>
        <div className="grid gap-4 md:grid-cols-2">
          {/* Interfaces */}
          <div className="min-w-0">
            <PanelTitle>Interfaces</PanelTitle>
            <div role="radiogroup" aria-label="Interface" className="space-y-2">
              {interfaces.map((x, i) => {
                const on = i === ii
                const fits = implementsIface(x, ctype, recv)
                return (
                  <button
                    key={x.name}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    onClick={() => { setIi(i); setRan(false) }}
                    onDragOver={(e) => { e.preventDefault(); setDragOver(i) }}
                    onDragLeave={() => setDragOver(null)}
                    onDrop={(e) => {
                      e.preventDefault()
                      setDragOver(null)
                      const [n, r] = e.dataTransfer.getData('text/plain').split('|')
                      const k = types.findIndex((t) => t.name === n)
                      if (k >= 0) { setTi(k); setRecv(r === '*T' ? '*T' : 'T') }
                      setIi(i)
                      setRan(false)
                    }}
                    className={cx(
                      'relative flex w-full items-start gap-2 rounded-lg border bg-surface p-3 text-left transition-colors',
                      on ? 'border-e-iface shadow-[0_0_0_1px_var(--e-iface)]' : 'border-line hover:border-e-iface/60',
                      dragOver === i && 'bg-e-iface/10',
                    )}
                  >
                    {ifaceIcon}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-sm font-semibold text-ink">type {x.name} interface</span>
                        <span className={cx('text-xs', fits ? 'text-ok' : 'text-ink-3')}>{fits ? `✓ ${tname(ctype.name, recv)} fits` : `✕ ${tname(ctype.name, recv)}`}</span>
                      </div>
                      <ul className="mt-1 font-mono text-xs text-ink-2">
                        {x.methods.map((m) => <li key={m.sig}>{m.sig}</li>)}
                      </ul>
                    </div>
                  </button>
                )
              })}
            </div>
          </div>
          {/* Types */}
          <div className="min-w-0">
            <PanelTitle right={<Segmented label="Use value or pointer" value={recv} onChange={(r) => { setRecv(r); setRan(false) }} options={[{ value: 'T', label: <span className="font-mono">T</span>, title: 'a value of the type' }, { value: '*T', label: <span className="font-mono">*T</span>, title: 'a pointer to the type' }]} />}>
              Concrete types
            </PanelTitle>
            <div role="radiogroup" aria-label="Concrete type" className="space-y-2">
              {types.map((t, i) => {
                const on = i === ti
                return (
                  <button
                    key={t.name}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    draggable
                    onDragStart={(e) => { e.dataTransfer.setData('text/plain', `${t.name}|${recv}`); e.dataTransfer.effectAllowed = 'link' }}
                    onClick={() => { setTi(i); setRan(false) }}
                    className={cx(
                      'flex w-full cursor-grab items-start gap-2 rounded-lg border bg-surface p-3 text-left transition-colors active:cursor-grabbing',
                      on ? 'border-e-var shadow-[0_0_0_1px_var(--e-var)]' : 'border-line hover:border-e-var/60',
                    )}
                  >
                    {plugIcon}
                    <div className="min-w-0 flex-1">
                      <span className="font-mono text-sm font-semibold text-ink">type {t.name} struct{'{…}'}</span>
                      <ul className="mt-1 space-y-0.5 font-mono text-xs text-ink-2">
                        {t.methods.map((m) => (
                          <li key={m.sig} className="flex flex-wrap items-center gap-1.5">
                            <span className={cx('rounded border px-1 text-[10px]', m.receiver === 'pointer' ? 'border-e-ptr/50 text-e-ptr' : 'border-e-var/50 text-e-var')}>
                              {m.receiver === 'pointer' ? `(${varName(t.name)} *${t.name})` : `(${varName(t.name)} ${t.name})`}
                            </span>
                            {m.sig}
                          </li>
                        ))}
                      </ul>
                    </div>
                  </button>
                )
              })}
            </div>
          </div>
        </div>

        {/* Method sets */}
        <div className="grid gap-2 rounded-lg border border-line bg-surface-2/40 p-3 font-mono text-xs text-ink-2 sm:grid-cols-2">
          <div className={cx(recv === 'T' && 'text-ink')}>
            <span className="font-sans font-semibold">Method set of {ctype.name}</span> (value receivers):{' '}
            {`{ ${ctype.methods.filter((m) => m.receiver === 'value').map((m) => mname(m.sig)).join(', ') || '∅'} }`}
            {recv === 'T' && <span className="ml-1 font-sans text-accent">← in use</span>}
          </div>
          <div className={cx(recv === '*T' && 'text-ink')}>
            <span className="font-sans font-semibold">Method set of *{ctype.name}</span> (value + pointer):{' '}
            {`{ ${ctype.methods.map((m) => mname(m.sig)).join(', ') || '∅'} }`}
            {recv === '*T' && <span className="ml-1 font-sans text-accent">← in use</span>}
          </div>
        </div>

        {/* Result */}
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="min-w-0 space-y-2" aria-live="polite">
            <PanelTitle>Does {tname(ctype.name, recv)} implement {iface.name}?</PanelTitle>
            <ul className="space-y-1">
              {checks.map((c) => (
                <li key={c.name} className={cx('flex items-start gap-2 rounded-md border px-2.5 py-1.5 text-sm', c.ok ? 'border-ok/40' : 'border-err/40')}>
                  <span aria-hidden className={cx('font-bold', c.ok ? 'text-ok' : 'text-err')}>{c.ok ? '✓' : '✕'}</span>
                  <div className="min-w-0">
                    <span className="font-mono text-ink">{c.want}</span>
                    <div className="text-xs text-ink-2">
                      {c.ok
                        ? c.via === 'value'
                          ? 'value receiver — in the method set of both T and *T'
                          : 'pointer receiver — in the method set of *T'
                        : c.why === 'missing'
                          ? `missing: ${ctype.name} has no ${c.name} method`
                          : c.why === 'pointer'
                            ? `${c.name} has a pointer receiver, so it is only in *${ctype.name}'s method set. Use &${v} instead.`
                            : `wrong signature: has ${c.have}`}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
            {ok ? (
              <Status kind="ok">
                <span className="font-mono">var s {iface.name} = {recv === '*T' ? '&' : ''}{v}</span> compiles: {tname(ctype.name, recv)} implements {iface.name} (implicitly — no <code className="font-mono">implements</code> keyword).
              </Status>
            ) : (
              <div className="rounded-md border border-err/40 bg-err/5 p-3">
                <div className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-err"><span aria-hidden>✕</span> Compile error (go build)</div>
                <pre className="whitespace-pre-wrap break-words font-mono text-xs leading-relaxed text-ink">{err}</pre>
              </div>
            )}
          </div>
          <GoCode
            label="Go"
            code={`${v} := ${recv === '*T' ? '&' : ''}${ctype.name}{}\nvar s ${iface.name} = ${v}${ok ? '' : ' // ✕ compile error'}\n\n// ${ok ? `s holds (type ${tname(ctype.name, recv)}, value ${v})` : 'fix: ' + (checks.some((c) => !c.ok && c.why === 'pointer') ? `use &${ctype.name}{} (a *${ctype.name})` : 'add the missing/mistyped method(s)')}`}
            hl={[2]}
          />
        </div>

        {/* Interface value + assertions */}
        <div className="rounded-lg border border-line p-3">
          <PanelTitle>Interface value playground — static type {iface.name}</PanelTitle>
          <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="What s holds">
            {candidates.map((c) => {
              const k = heldKey(c)
              const on = heldKey(held) === k
              const label = c.kind === 'nil-iface' ? 'nil interface' : c.kind === 'nil-ptr' ? `nil *${c.t.name}` : `${c.r === '*T' ? '&' : ''}${c.t.name}{}`
              return (
                <button key={k} type="button" role="radio" aria-checked={on} onClick={() => { setHeldSel(k); setRan(false) }} className={cx('rounded-md border px-2.5 py-1 font-mono text-xs', on ? 'border-accent bg-accent-soft text-ink' : 'border-line text-ink-2 hover:bg-surface-2')}>
                  {label}
                </button>
              )
            })}
          </div>
          {candidates.length === 1 && <p className="mt-2 text-xs text-ink-3">No listed type implements {iface.name}, so s can only be nil.</p>}

          <div className="mt-3 grid gap-4 lg:grid-cols-2">
            <div className="min-w-0 space-y-3">
              {/* The (type, value) pair */}
              <div className="flex items-stretch gap-0 overflow-hidden rounded-lg border-2 border-e-iface/60 font-mono text-xs" aria-label="interface value s">
                <div className="flex items-center bg-e-iface/10 px-2 text-e-iface">s</div>
                <div className="flex-1 border-l border-line p-2">
                  <div className="text-[10px] uppercase tracking-wide text-ink-3">type</div>
                  <div className="text-ink">{dynType ?? 'nil'}</div>
                </div>
                <div className="flex-1 border-l border-line p-2">
                  <div className="text-[10px] uppercase tracking-wide text-ink-3">value</div>
                  <div className="text-ink">
                    {held.kind === 'nil-iface' ? 'nil' : held.kind === 'nil-ptr' ? 'nil (pointer)' : held.r === '*T' ? <span><span className="text-e-ptr">0xc000012080</span> → {held.t.name}{'{}'}</span> : `${held.t.name}{} (copy)`}
                  </div>
                </div>
              </div>
              {held.kind === 'nil-iface' && <Status kind="info"><span className="font-mono">s == nil</span> is <b>true</b>: both the type and value words are empty.</Status>}
              {held.kind === 'nil-ptr' && (
                <Status kind="warn">
                  <span className="font-mono">s != nil</span> is <b>true</b>! The interface holds a type (*{held.t.name}) even though the pointer inside is nil. Classic bug: returning a nil <span className="font-mono">*MyErr</span> as an <span className="font-mono">error</span>. Return a literal <span className="font-mono">nil</span> instead.
                </Status>
              )}
              {held.kind === 'value' && <Status kind="ok"><span className="font-mono">s != nil</span> is true; calling s.{mname(iface.methods[0]?.sig ?? 'M()')}() dispatches to {tname(held.t.name, held.r)}'s method.</Status>}
              <GoCode code={heldDecl(held) + `\nfmt.Printf("%T", s) // ${dynType ?? '<nil>'}`} />
            </div>

            <div className="min-w-0 space-y-2">
              <div className="flex flex-wrap items-end gap-2">
                <label className="flex flex-col gap-1 text-xs font-medium text-ink-3">
                  assert to
                  <select value={targetKey(target)} onChange={(e) => { setTgtSel(e.target.value); setRan(false) }} className="min-h-8 rounded-md border border-line bg-surface px-2 font-mono text-sm text-ink">
                    {targets.map((t) => <option key={targetKey(t)} value={targetKey(t)}>{targetLabel(t)}{t.kind === 'iface' ? ' (interface)' : ''}</option>)}
                  </select>
                </label>
                <Segmented label="Assertion form" value={checked ? 'ok' : 'bare'} onChange={(x) => { setChecked(x === 'ok'); setRan(false) }} options={[{ value: 'ok', label: 'v, ok :=' }, { value: 'bare', label: 'v := (unchecked)' }]} />
                <Button variant="primary" onClick={() => setRan(true)}>Run</Button>
              </div>
              <GoCode code={assertCode} hl={ran ? [1] : []} />
              {ran && assertion && (
                <div aria-live="polite">
                  {assertion.kind === 'compile' ? (
                    <div className="rounded-md border border-err/40 bg-err/5 p-3">
                      <div className="mb-1 text-xs font-semibold text-err">✕ Compile error — this can never succeed</div>
                      <pre className="whitespace-pre-wrap break-words font-mono text-xs text-ink">{assertion.text}</pre>
                    </div>
                  ) : assertion.success ? (
                    <Status kind="ok">
                      <span className="font-mono">v = {assertion.val}{checked ? ', ok = true' : ''}</span>
                      {target.kind === 'iface' && <div className="text-ink-2">v is a new {target.i.name} interface value holding the same dynamic type and value.</div>}
                    </Status>
                  ) : checked ? (
                    <Status kind="warn">
                      <span className="font-mono">v = {assertion.zero}, ok = false</span>
                      <div className="text-ink-2">No panic: the comma-ok form gives the zero value of the target type and false.</div>
                    </Status>
                  ) : (
                    <div className="rounded-md border border-err/40 bg-err/5 p-3">
                      <div className="mb-1 text-xs font-semibold text-err">✕ Run-time panic</div>
                      <pre className="whitespace-pre-wrap break-words font-mono text-xs text-ink">{`panic: ${assertion.failMsg}\n\ngoroutine 1 [running]:\n…`}</pre>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>

        <Legend items={[{ entity: 'iface', label: 'interface (socket)', shape: '⊐' }, { entity: 'var', label: 'concrete type / value receiver', shape: '▭' }, { entity: 'ptr', label: 'pointer receiver', shape: '*' }]} />

        <ModelNote>
          <p>
            <b>Exact rules:</b> a type implements an interface if its method set contains every interface method with an identical signature. The method set of <code>T</code> is its value-receiver methods; the method set of <code>*T</code> is value <i>and</i> pointer-receiver methods. gc reports the first failing method in alphabetical order.
          </p>
          <p>
            Compiler messages are shown for <code>{'x := T{}'}</code> / <code>{'x := &T{}'}</code> followed by <code>var s I = x</code>, assuming the concrete types are structs (a non-struct type changes the &quot;variable of struct type&quot; wording). Panic texts assume package <code>main</code>.
          </p>
          <p>
            An interface value is a pair (dynamic type, value). In the runtime a non-empty interface stores a pointer to an <i>itab</i> (type + method table) plus a data pointer — that layout is an implementation detail. Addresses shown are illustrative.
          </p>
        </ModelNote>
      </div>
    </VizFrame>
  )
}
