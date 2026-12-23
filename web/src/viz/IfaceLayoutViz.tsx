/**
 * IfaceLayoutViz — the two-word interface value in the gc runtime:
 * eface {_type, data} for `any`, iface {tab, data} for non-empty interfaces,
 * the itab (inter, _type, hash, fun[]), and why an interface holding a nil
 * pointer is not nil. Layout per runtime/runtime2.go and internal/abi (go1.27).
 */
import { useMemo } from 'react'
import type { IfaceLayoutVizProps } from '../types/viz.ts'
import { Legend, StepControls, VizFrame, entityColor, useReducedMotion, useStepper } from './kit.tsx'
import { CodePanel, InlineMd, NoteBox, OutputConsole, Panel, stepperKeys } from './a/common.tsx'

interface Word {
  label: string
  /** id of the object this word points to */
  to?: string
}
interface IVar {
  name: string
  type: string
  /** two-word interface value, or a plain value */
  kind: 'eface' | 'iface' | 'value'
  words?: [Word, Word]
  value?: string
  changed?: boolean
}
interface Obj {
  id: string
  area: 'rodata' | 'heap'
  title: string
  rows: [string, string][]
}
interface Step {
  line: number
  note: string
  vars: IVar[]
  objs: string[]
  output?: string
}
interface Program {
  title: string
  code: string
  objs: Record<string, Obj>
  steps: Step[]
}

const NIL: [Word, Word] = [{ label: 'nil' }, { label: 'nil' }]

const A_CODE = `package main

import "fmt"

type Celsius float64

func (c Celsius) String() string { return fmt.Sprintf("%.1f°C", float64(c)) }

func main() {
	var e any
	n := 42
	e = n
	t := Celsius(21.5)
	var s fmt.Stringer
	s = t
	e = s
	var p *Celsius
	s = p
	fmt.Println(e, s != nil)
}`

const typeInt: Obj = { id: 'tInt', area: 'rodata', title: 'type descriptor: int', rows: [['Size_', '8'], ['Kind_', 'Int'], ['Hash', '(type hash)'], ['Str', '"int"']] }
const typeC: Obj = { id: 'tC', area: 'rodata', title: 'type descriptor: main.Celsius', rows: [['Size_', '8'], ['Kind_', 'Float64'], ['methods', 'String'], ['Str', '"main.Celsius"']] }
const typePC: Obj = { id: 'tPC', area: 'rodata', title: 'type descriptor: *main.Celsius', rows: [['Size_', '8'], ['Kind_', 'Pointer'], ['Elem', '→ main.Celsius'], ['methods', 'String (promoted from value receiver)']] }

const PRESET_A: Program = {
  title: 'Interface values are two words: eface and iface',
  code: A_CODE,
  objs: {
    tInt: typeInt,
    tC: typeC,
    tPC: typePC,
    s42: { id: 's42', area: 'rodata', title: 'runtime.staticuint64s[42]', rows: [['value', '42'], ['note', 'static table of 0…255: no allocation']] },
    box: { id: 'box', area: 'heap', title: 'heap copy of t (8 bytes)', rows: [['value', 'Celsius(21.5)']] },
    itab1: { id: 'itab1', area: 'rodata', title: 'itab: (fmt.Stringer, main.Celsius)', rows: [['Inter', '→ fmt.Stringer'], ['Type', '→ main.Celsius'], ['Hash', 'copy of Type.Hash (for type switches)'], ['Fun[0]', '→ main.Celsius.String']] },
    itab2: { id: 'itab2', area: 'rodata', title: 'itab: (fmt.Stringer, *main.Celsius)', rows: [['Inter', '→ fmt.Stringer'], ['Type', '→ *main.Celsius'], ['Hash', 'copy of Type.Hash'], ['Fun[0]', '→ (*main.Celsius).String (wrapper)']] },
  },
  steps: [
    { line: 10, note: '`var e any`: an empty interface is an **eface**, two machine words: `_type` (pointer to a type descriptor) and `data`. Both nil: this is a **nil interface**.', vars: [{ name: 'e', type: 'any', kind: 'eface', words: NIL, changed: true }], objs: [] },
    { line: 11, note: '`n` is a plain `int` on the stack: one word, the number itself.', vars: [{ name: 'e', type: 'any', kind: 'eface', words: NIL }, { name: 'n', type: 'int', kind: 'value', value: '42', changed: true }], objs: [] },
    {
      line: 12,
      note: '`e = n` copies the value into the interface. `_type` now points at the descriptor for `int`. `42` is not pointer-shaped, so `data` must point at a copy: `runtime.convT64` sees a value below 256 and points into the **static table** `runtime.staticuint64s` instead of allocating.',
      vars: [{ name: 'e', type: 'any', kind: 'eface', words: [{ label: '→ int', to: 'tInt' }, { label: '→ 42', to: 's42' }], changed: true }, { name: 'n', type: 'int', kind: 'value', value: '42' }],
      objs: ['tInt', 's42'],
    },
    {
      line: 13,
      note: '`t` is a `Celsius`, a named `float64`, again a plain one-word value.',
      vars: [{ name: 'e', type: 'any', kind: 'eface', words: [{ label: '→ int', to: 'tInt' }, { label: '→ 42', to: 's42' }] }, { name: 'n', type: 'int', kind: 'value', value: '42' }, { name: 't', type: 'Celsius', kind: 'value', value: '21.5', changed: true }],
      objs: ['tInt', 's42'],
    },
    {
      line: 14,
      note: '`fmt.Stringer` has a method, so `s` is an **iface**: the first word is `tab`, a pointer to an **itab**, not to a type. Nil tab and nil data: a nil interface.',
      vars: [{ name: 'e', type: 'any', kind: 'eface', words: [{ label: '→ int', to: 'tInt' }, { label: '→ 42', to: 's42' }] }, { name: 't', type: 'Celsius', kind: 'value', value: '21.5' }, { name: 's', type: 'fmt.Stringer', kind: 'iface', words: NIL, changed: true }],
      objs: ['tInt', 's42'],
    },
    {
      line: 15,
      note: '`s = t`: `tab` points at the itab for **(fmt.Stringer, main.Celsius)**: the interface type, the concrete type, its hash, and `Fun`, the method table a call `s.String()` jumps through. Both types are known at compile time, so the compiler emits this itab as static data; conversions discovered at run time (e.g. interface-to-interface) find or build it in the runtime\'s itab cache. The bits of 21.5 are not a small integer, so `data` points at a fresh **heap copy** (escape analysis: "Celsius(21.5) escapes to heap").',
      vars: [{ name: 'e', type: 'any', kind: 'eface', words: [{ label: '→ int', to: 'tInt' }, { label: '→ 42', to: 's42' }] }, { name: 't', type: 'Celsius', kind: 'value', value: '21.5' }, { name: 's', type: 'fmt.Stringer', kind: 'iface', words: [{ label: '→ itab', to: 'itab1' }, { label: '→ copy', to: 'box' }], changed: true }],
      objs: ['tInt', 's42', 'itab1', 'tC', 'box'],
    },
    {
      line: 16,
      note: '`e = s` converts iface → eface: the runtime takes `tab.Type` (main.Celsius) as the new `_type` and **reuses the same data pointer**. Values inside interfaces are never modified, so sharing the copy is safe.',
      vars: [{ name: 'e', type: 'any', kind: 'eface', words: [{ label: '→ main.Celsius', to: 'tC' }, { label: '→ copy', to: 'box' }], changed: true }, { name: 't', type: 'Celsius', kind: 'value', value: '21.5' }, { name: 's', type: 'fmt.Stringer', kind: 'iface', words: [{ label: '→ itab', to: 'itab1' }, { label: '→ copy', to: 'box' }] }],
      objs: ['itab1', 'tC', 'box'],
    },
    {
      line: 17,
      note: '`p` is a nil `*Celsius`: one word, zero.',
      vars: [{ name: 'e', type: 'any', kind: 'eface', words: [{ label: '→ main.Celsius', to: 'tC' }, { label: '→ copy', to: 'box' }] }, { name: 's', type: 'fmt.Stringer', kind: 'iface', words: [{ label: '→ itab', to: 'itab1' }, { label: '→ copy', to: 'box' }] }, { name: 'p', type: '*Celsius', kind: 'value', value: 'nil', changed: true }],
      objs: ['itab1', 'tC', 'box'],
    },
    {
      line: 18,
      note: '`s = p`: pointers are **pointer-shaped**, so the pointer itself goes in the `data` word (nil here) with no copy. But `tab` now points at the itab for `*main.Celsius`, so `s` is **not nil**: an interface is nil only when its type word is nil too.',
      vars: [{ name: 'e', type: 'any', kind: 'eface', words: [{ label: '→ main.Celsius', to: 'tC' }, { label: '→ copy', to: 'box' }] }, { name: 's', type: 'fmt.Stringer', kind: 'iface', words: [{ label: '→ itab', to: 'itab2' }, { label: 'nil (the pointer)' }], changed: true }, { name: 'p', type: '*Celsius', kind: 'value', value: 'nil' }],
      objs: ['tC', 'box', 'itab2', 'tPC'],
    },
    {
      line: 19,
      note: '`fmt.Println(e, …)` finds `String` through `e`\'s type and prints `21.5°C`; `s != nil` is `true` because `s.tab` is set.',
      vars: [{ name: 'e', type: 'any', kind: 'eface', words: [{ label: '→ main.Celsius', to: 'tC' }, { label: '→ copy', to: 'box' }] }, { name: 's', type: 'fmt.Stringer', kind: 'iface', words: [{ label: '→ itab', to: 'itab2' }, { label: 'nil (the pointer)' }] }, { name: 'p', type: '*Celsius', kind: 'value', value: 'nil' }],
      objs: ['tC', 'box', 'itab2', 'tPC'],
      output: '21.5°C true\n',
    },
  ],
}

const B_CODE = `package main

import "fmt"

type MyErr struct{ msg string }

func (e *MyErr) Error() string { return e.msg }

func find(fail bool) error {
	var p *MyErr
	if fail {
		p = &MyErr{"not found"}
	}
	return p // returns a non-nil error, even when p is nil
}

func main() {
	err := find(false)
	fmt.Println(err == nil)
	fmt.Printf("%T %v\\n", err, err == (*MyErr)(nil))
}`

const itabErr: Obj = { id: 'itabE', area: 'rodata', title: 'itab: (error, *main.MyErr)', rows: [['Inter', '→ error'], ['Type', '→ *main.MyErr'], ['Hash', 'copy of Type.Hash'], ['Fun[0]', '→ (*main.MyErr).Error']] }
const typePE: Obj = { id: 'tPE', area: 'rodata', title: 'type descriptor: *main.MyErr', rows: [['Kind_', 'Pointer'], ['Elem', '→ main.MyErr'], ['methods', 'Error']] }
const errWords: [Word, Word] = [{ label: '→ itab', to: 'itabE' }, { label: 'nil (the pointer)' }]

const PRESET_B: Program = {
  title: 'A nil pointer in an interface is not a nil interface',
  code: B_CODE,
  objs: { itabE: itabErr, tPE: typePE },
  steps: [
    { line: 10, note: 'Inside `find`, `p` is a nil `*MyErr`: one word, zero.', vars: [{ name: 'p', type: '*MyErr (in find)', kind: 'value', value: 'nil', changed: true }], objs: [] },
    { line: 11, note: '`fail` is false, so `p` stays nil.', vars: [{ name: 'p', type: '*MyErr (in find)', kind: 'value', value: 'nil' }], objs: [] },
    {
      line: 14,
      note: '`return p` converts `*MyErr` to the result type `error`, an iface. The **type word is set** (itab for `(error, *main.MyErr)`); the data word holds the nil pointer.',
      vars: [{ name: 'p', type: '*MyErr (in find)', kind: 'value', value: 'nil' }, { name: '(result)', type: 'error', kind: 'iface', words: errWords, changed: true }],
      objs: ['itabE', 'tPE'],
    },
    { line: 18, note: '`err` receives both words.', vars: [{ name: 'err', type: 'error', kind: 'iface', words: errWords, changed: true }], objs: ['itabE', 'tPE'] },
    {
      line: 19,
      note: '`err == nil` compares **both words** with a nil interface (nil, nil). The tab word is not nil, so the result is `false`: the classic bug. Return a literal `nil` on success instead of a typed nil pointer.',
      vars: [{ name: 'err', type: 'error', kind: 'iface', words: errWords }],
      objs: ['itabE', 'tPE'],
      output: 'false\n',
    },
    {
      line: 20,
      note: '`%T` reads the dynamic type through the tab: `*main.MyErr`. Comparing with `(*MyErr)(nil)` first converts that to an `error` with the same tab and nil data, so both words match: `true`.',
      vars: [{ name: 'err', type: 'error', kind: 'iface', words: errWords }],
      objs: ['itabE', 'tPE'],
      output: 'false\n*main.MyErr true\n',
    },
  ],
}

const PROGRAMS = { 'eface-iface': PRESET_A, 'nil-pointer': PRESET_B }

function WordBox({ w, name, hl }: { w: Word; name: string; hl: boolean }) {
  const nil = !w.to && w.label.startsWith('nil')
  return (
    <div className="min-w-0 flex-1 border-l first:border-l-0 border-line px-2 py-1">
      <div className="font-sans text-[10px] uppercase tracking-wide text-ink-3">{name}</div>
      <div className={'break-all font-mono text-[12px] ' + (nil ? 'text-ink-3' : 'text-e-ptr') + (hl ? ' font-semibold' : '')}>
        {w.to && <span aria-hidden>○</span>} {w.label}
      </div>
    </div>
  )
}

export default function IfaceLayoutViz({ preset = 'eface-iface' }: IfaceLayoutVizProps) {
  const prog = PROGRAMS[preset] ?? PRESET_A
  const s = useStepper(prog.steps.length, 2200)
  const reduced = useReducedMotion()
  const step = prog.steps[Math.min(s.index, prog.steps.length - 1)]
  const prev = s.index > 0 ? prog.steps[s.index - 1] : undefined
  const visited = useMemo(() => new Set(prog.steps.slice(0, s.index).map((x) => x.line)), [prog, s.index])
  const targets = new Set(step.vars.filter((v) => v.changed).flatMap((v) => v.words?.map((w) => w.to) ?? []))
  const objs = step.objs.map((id) => prog.objs[id])

  return (
    <VizFrame
      title={prog.title}
      fidelity="model"
      fidelityNote="The two-word layout (runtime.eface / runtime.iface) and itab fields (internal/abi.ITab: Inter, Type, Hash, Fun) are how the gc toolchain implements interfaces in Go 1.27, not something the spec promises. Descriptor contents are abbreviated; the program and its output are real."
      footer={
        <Legend
          items={[
            { entity: 'iface', label: 'interface value (2 words)', shape: '▭▭' },
            { entity: 'var', label: 'plain value', shape: '▭' },
            { entity: 'ptr', label: 'pointer word', shape: '○→' },
            { entity: 'func', label: 'read-only data (types, itabs)', shape: '▤' },
            { entity: 'heap', label: 'heap object', shape: '⬚' },
          ]}
        />
      }
    >
      <div tabIndex={0} onKeyDown={stepperKeys(s)} aria-label="Interface layout. Use left and right arrow keys to step." className="@container space-y-3 rounded-lg outline-offset-4 [font-variant-ligatures:none]">
        <StepControls s={s} label="Steps" />
        <div className="grid gap-4 @2xl:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
          <div className="flex min-w-0 flex-col gap-3">
            <CodePanel code={prog.code} current={step.line} visited={visited} />
            <NoteBox>
              <span className="mr-1.5 font-mono text-[11px] text-ink-3">
                {s.index + 1}/{prog.steps.length}
              </span>
              <InlineMd text={step.note} />
            </NoteBox>
            <OutputConsole output={step.output ?? ''} prev={prev ? prev.output ?? '' : undefined} />
          </div>
          <div className="flex min-w-0 flex-col gap-3">
            <Panel title="Variables" icon="▭">
              <div className="grid gap-2">
                {step.vars.map((v) => {
                  const color = v.kind === 'value' ? entityColor.var : entityColor.iface
                  return (
                    <div
                      key={v.name}
                      className={'rounded-lg border-2 bg-surface ' + (reduced ? '' : 'transition-shadow duration-300 ') + (v.changed ? 'shadow-[0_0_0_2px_var(--accent)]' : '')}
                      style={{ borderColor: `color-mix(in srgb, ${color} 60%, transparent)` }}
                    >
                      <div className="flex flex-wrap items-baseline gap-2 px-2 pt-1 font-mono text-[12px]">
                        <span className="font-semibold text-ink">{v.name}</span>
                        <span className="text-[11px] text-ink-3">{v.type}</span>
                        {v.kind !== 'value' && (
                          <span className="font-sans text-[10px] font-semibold uppercase tracking-wide" style={{ color }}>
                            {v.kind} · {v.words![0].to ? 'non-nil' : 'nil interface'}
                          </span>
                        )}
                        {v.changed && <span className="rounded bg-accent-soft px-1 font-sans text-[10px] font-semibold uppercase text-accent">✎ changed</span>}
                      </div>
                      {v.kind === 'value' ? (
                        <div className="px-2 pb-1 font-mono text-[13px] text-ink">{v.value}</div>
                      ) : (
                        <div className="m-1.5 flex rounded border border-line bg-surface-2/50">
                          <WordBox w={v.words![0]} name={v.kind === 'eface' ? 'word 1: _type' : 'word 1: tab'} hl={!!v.changed} />
                          <WordBox w={v.words![1]} name="word 2: data" hl={!!v.changed} />
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            </Panel>
            <Panel title="What the words point to" icon="▤">
              {objs.length === 0 ? (
                <p className="text-xs italic text-ink-3">nothing yet: all words are nil or plain values</p>
              ) : (
                <div className="grid gap-2 @md:grid-cols-2">
                  {objs.map((o) => (
                    <div
                      key={o.id}
                      className={'rounded-md border-2 bg-surface p-1.5 ' + (o.area === 'heap' ? 'border-dashed' : '') + (targets.has(o.id) ? ' shadow-[0_0_0_2px_var(--accent)]' : '')}
                      style={{ borderColor: o.area === 'heap' ? entityColor.heap : `color-mix(in srgb, ${entityColor.func} 55%, transparent)` }}
                    >
                      <div className="mb-0.5 flex flex-wrap items-center gap-1.5 font-mono text-[11.5px] font-semibold text-ink">
                        <span aria-hidden className={o.area === 'heap' ? 'text-e-heap' : 'text-e-func'}>{o.area === 'heap' ? '⬚' : '▤'}</span>
                        {o.title}
                        <span className="font-sans text-[10px] font-normal uppercase tracking-wide text-ink-3">{o.area === 'heap' ? 'heap' : 'read-only data'}</span>
                      </div>
                      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-2 font-mono text-[11px]">
                        {o.rows.map(([k, val]) => (
                          <div key={k} className="contents">
                            <dt className="text-ink-3">{k}</dt>
                            <dd className="break-words text-ink-2">{val}</dd>
                          </div>
                        ))}
                      </dl>
                    </div>
                  ))}
                </div>
              )}
            </Panel>
          </div>
        </div>
      </div>
    </VizFrame>
  )
}
