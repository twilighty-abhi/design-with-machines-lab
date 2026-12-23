/**
 * StructJsonViz — how encoding/json maps struct fields to JSON keys through
 * `json` struct tags: renaming, `-`, `omitempty`, `omitzero`, `string`, and
 * the reverse direction (Unmarshal key matching). One step per field / key.
 */
import { useEffect, useMemo, useState } from 'react'
import type { StructJsonVizProps } from '../types/viz.ts'
import { Legend, StepControls, VizFrame, entityColor, useReducedMotion, useStepper } from './kit.tsx'
import { InlineMd, NoteBox, Panel, Segmented, stepperKeys } from './a/common.tsx'
import { JSON_PRESETS, fieldInfo, kindOf, marshal, unmarshal, type FieldInfo, type MarshalStep, type UnmarshalStep } from './go/jsonmap.ts'

type Mode = 'marshal' | 'unmarshal'

function marshalNote(st: MarshalStep): string {
  const { info } = st
  const f = info.field
  switch (st.outcome) {
    case 'skip-unexported':
      return `\`${f.name}\` starts with a lower-case letter, so it is **unexported**. encoding/json works through reflection and only sees exported fields: it is never encoded or decoded, tag or not.`
    case 'skip-dash':
      return '`json:"-"` means **always skip** this field, in both directions. Good for secrets such as passwords.'
    case 'omit-empty':
      return `\`omitempty\` and the value \`${f.value}\` is **empty** (false, 0, "", a nil pointer or interface, or a slice, map or string of length 0), so the field is **left out**.`
    case 'omit-zero':
      return `\`omitzero\` and the value is the **zero value** of \`${f.type}\`${f.type === 'time.Time' ? ' (time.Time has an `IsZero` method, which is used)' : ''}, so the field is **left out**.`
    case 'emit': {
      const parts: string[] = []
      if (info.key === '-' && info.renamed) parts.push('`json:"-,"` is the escape hatch: the key is literally `"-"`.')
      else if (info.renamed) parts.push(`The tag renames the key to \`"${info.key}"\`.`)
      else if (info.invalidName !== undefined)
        parts.push(`\`${info.invalidName}\` is not a valid JSON name for a tag (quotes and backslashes are reserved), so the field name \`${f.name}\` is used. Don't rely on this.`)
      else parts.push(`No name in the tag, so the key is the **field name** \`"${f.name}"\`, case and all.`)
      if (info.omitEmpty && kindOf(f.type) === 'struct')
        parts.push('`omitempty` **never** omits a struct value, even a zero one. That is what `omitzero` (Go 1.24+) is for.')
      else if (info.omitEmpty) parts.push('`omitempty` is set, but the value is not empty, so it is written.')
      if (info.omitZero) parts.push(`\`omitzero\` is set, but \`${f.value}\` is not the zero value${kindOf(f.type) === 'slice' || kindOf(f.type) === 'map' ? ': an empty but non-nil slice or map is not zero' : ''}, so it is written.`)
      if (info.quoted) parts.push('The `string` option writes the value **inside a JSON string**.')
      return parts.join(' ')
    }
  }
}

function unmarshalNote(st: UnmarshalStep): string {
  if (!st.info) {
    if (st.excluded)
      return `Key \`"${st.key}"\` would match \`${st.excluded.field.name}\`, but that field is ${st.excluded.skip === 'dash' ? 'tagged `json:"-"`' : 'unexported'}, so it is **ignored**.`
    return `No field has the key \`"${st.key}"\`, even ignoring case: the member is **silently ignored** (use \`Decoder.DisallowUnknownFields\` to make it an error).`
  }
  const how =
    st.match === 'exact'
      ? `Key \`"${st.key}"\` matches field \`${st.info.field.name}\` exactly.`
      : `Key \`"${st.key}"\` has no exact match, but encoding/json also accepts a **case-insensitive** match: \`${st.info.field.name}\` (key \`"${st.info.key}"\`).`
  if (!st.ok) return `${how} But the JSON value \`${st.raw}\` does not fit \`${st.info.field.type}\`: Unmarshal records an error, **keeps decoding** the rest, and returns the first error at the end.`
  if (st.raw === 'null' && !/^(\*|\[\]|map\[)/.test(st.info.field.type)) return `${how} \`null\` into a non-pointer field is a no-op: the field keeps its value.`
  return `${how} ${st.info.quoted && st.raw.startsWith('"') && kindOf(st.info.field.type) !== 'string' ? 'The `string` option unwraps the quoted value first. ' : ''}It is set to \`${st.raw}\`.`
}

function TagBreakdown({ info }: { info: FieldInfo }) {
  if (!info.field.tag) return <span className="text-ink-3">no tag</span>
  if (!info.hasTag) return <span className="text-warn">⚠ no valid json key in the tag (reflect.StructTag.Get returns "")</span>
  const [name] = (info.tagValue ?? '').split(',')
  return (
    <span className="flex flex-wrap items-center gap-1">
      <span className="text-ink-3">name</span>
      <code className="rounded border border-line bg-surface px-1">{JSON.stringify(name)}</code>
      {info.opts.filter((o) => o !== '').map((o) => (
        <code key={o} className="rounded border border-e-iface/60 px-1 text-e-iface">
          ,{o}
        </code>
      ))}
    </span>
  )
}

export default function StructJsonViz({ preset = 'tags', typeName, fields, input, mode }: StructJsonVizProps) {
  const def = JSON_PRESETS[preset] ?? JSON_PRESETS.tags
  const fs = fields ?? def.fields
  const tn = typeName ?? (fields ? 'T' : def.typeName)
  const m = useMemo(() => marshal(fs), [fs])
  const src = input ?? (fields ? undefined : def.input) ?? m.output
  const [dir, setDir] = useState<Mode>(mode ?? (fields ? 'marshal' : def.mode))
  const u = useMemo(() => {
    try {
      return unmarshal(tn, fs, src)
    } catch (e) {
      return { error: (e as Error).message }
    }
  }, [tn, fs, src])
  const infos = useMemo(() => fs.map(fieldInfo), [fs])
  const count = dir === 'marshal' ? m.steps.length + 2 : 'error' in u ? 1 : u.steps.length + 2
  const s = useStepper(count, 1700)
  const { reset } = s
  useEffect(() => reset(), [dir, reset])
  const reduced = useReducedMotion()
  const idx = Math.min(s.index, count - 1)
  const final = idx === count - 1
  const mi = dir === 'marshal' && idx > 0 && !final ? m.steps[idx - 1] : undefined
  const ui = dir === 'unmarshal' && !('error' in u) && idx > 0 && !final ? u.steps[idx - 1] : undefined
  const ustate = dir === 'unmarshal' && !('error' in u) ? (final ? u.steps.at(-1)?.state ?? {} : idx > 0 ? u.steps[idx - 1].state : {}) : {}
  const curField = mi?.info.field.name ?? ui?.info?.field.name
  const trans = reduced ? '' : ' transition-colors duration-300'

  let note: string
  let tone: 'info' | 'ok' | 'err' = 'info'
  if (dir === 'marshal') {
    if (idx === 0) note = `\`json.Marshal\` walks the fields of \`${tn}\` in declaration order. For each one it reads the \`json\` key of the struct tag (via \`reflect.StructTag\`) to decide the JSON key and whether to skip it.`
    else if (final) {
      tone = 'ok'
      note = `Done: \`json.Marshal\` returns the compact JSON below. Fields that were skipped or omitted are simply absent.`
    } else note = marshalNote(mi!)
  } else if ('error' in u) {
    tone = 'err'
    note = `Invalid input JSON: ${u.error}`
  } else if (idx === 0) note = `\`json.Unmarshal\` reads the object member by member and looks for a field for each key: an exact key match first, then a case-insensitive one. ${input || def.input ? '' : 'The input here is the output of Marshal, so you can see what survives a round trip.'}`
  else if (final) {
    tone = u.firstError ? 'err' : 'ok'
    note = u.firstError
      ? `Done, with an error: \`${u.firstError}\`. The fields that did fit were still set.`
      : `Done. Fields no key matched (${u.untouched.map((n) => `\`${n}\``).join(', ') || 'none'}) keep the value they had before Unmarshal (here the zero value).`
  } else {
    note = unmarshalNote(ui!)
    if (!ui!.ok) tone = 'err'
  }

  const structSrc = `type ${tn} struct {\n${fs.map((f) => `\t${f.name} ${f.type}${f.tag ? ' `' + f.tag + '`' : ''}`).join('\n')}\n}`

  return (
    <VizFrame
      title={fields ? 'Struct fields ⇄ JSON keys' : def.title}
      fidelity="exact"
      fidelityNote="Follows the encoding/json rules (tag parsing as reflect.StructTag, omitempty, omitzero, string, case-insensitive key matching). The preset outputs and the error text were checked against go1.27.5."
      footer={
        <Legend
          items={[
            { entity: 'var', label: 'Go struct field', shape: '▭' },
            { entity: 'iface', label: 'tag option', shape: ',opt' },
            { entity: 'req', label: 'JSON member', shape: '"k":v' },
          ]}
        />
      }
    >
      <div tabIndex={0} onKeyDown={stepperKeys(s)} aria-label="Struct to JSON mapping. Use left and right arrow keys to step." className="space-y-3 rounded-lg outline-offset-4 [font-variant-ligatures:none]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <StepControls s={s} label="Mapping steps" />
          <Segmented
            label="Direction"
            value={dir}
            onChange={setDir}
            options={[
              { value: 'marshal', label: 'json.Marshal  struct → JSON' },
              { value: 'unmarshal', label: 'json.Unmarshal  JSON → struct' },
            ]}
          />
        </div>
        <NoteBox tone={tone}>
          <span className="mr-1.5 font-mono text-[11px] text-ink-3">
            {idx + 1}/{count}
          </span>
          <InlineMd text={note} />
        </NoteBox>

        <Panel title={`type ${tn} struct`} icon="▭">
          <div role="table" aria-label="Fields and their JSON mapping" className="grid gap-1 font-mono text-[12px]">
            {infos.map((info, i) => {
              const f = info.field
              const ms = m.steps[i]
              const done = dir === 'marshal' ? final || (idx > 0 && i < idx) : false
              const cur = f.name === curField
              const out =
                dir === 'marshal'
                  ? done
                    ? ms.outcome === 'emit'
                      ? { ok: true, text: `"${info.key}": ${ms.encoded}` }
                      : { ok: false, text: { 'skip-unexported': 'skipped: unexported', 'skip-dash': 'skipped: json:"-"', 'omit-empty': 'omitted: empty', 'omit-zero': 'omitted: zero value' }[ms.outcome as Exclude<MarshalStep['outcome'], 'emit'>] }
                    : null
                  : f.name in ustate
                    ? { ok: true, text: `= ${ustate[f.name]}` }
                    : final || info.skip
                      ? { ok: false, text: info.skip ? (info.skip === 'dash' ? 'never decoded: json:"-"' : 'never decoded: unexported') : 'unchanged' }
                      : null
              return (
                <div
                  role="row"
                  key={f.name}
                  aria-current={cur ? 'step' : undefined}
                  className={'grid items-center gap-x-3 gap-y-0.5 rounded-md border px-2 py-1 sm:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1fr)]' + trans + (cur ? ' border-accent bg-accent-soft' : ' border-line bg-surface')}
                  style={{ borderLeft: `4px solid ${entityColor.var}` }}
                >
                  <span role="cell" className="min-w-0 break-all">
                    <span className={info.skip === 'unexported' ? 'text-ink-3' : 'font-semibold text-ink'}>{f.name}</span>{' '}
                    <span className="text-ink-3">{f.type}</span>
                    {dir === 'marshal' && <span className="text-ink-2"> = {f.value}</span>}
                  </span>
                  <span role="cell" className="min-w-0 text-[11px]">
                    <TagBreakdown info={info} />
                  </span>
                  <span role="cell" className={'min-w-0 break-all ' + (out ? (out.ok ? 'text-ink' : 'text-ink-3') : 'text-ink-3')}>
                    {out ? (
                      <>
                        <span aria-hidden className={out.ok ? 'text-ok' : 'text-ink-3'}>{out.ok ? '→ ' : '✕ '}</span>
                        <span style={out.ok ? { color: entityColor.req } : undefined}>{out.text}</span>
                      </>
                    ) : (
                      '…'
                    )}
                  </span>
                </div>
              )
            })}
          </div>
        </Panel>

        <div className="grid gap-3 md:grid-cols-2">
          <Panel title={dir === 'marshal' ? 'json.Marshal output' : 'input JSON (member by member)'} icon="{}">
            {dir === 'marshal' ? (
              <pre aria-live="polite" className="overflow-x-auto whitespace-pre-wrap break-all rounded-lg border border-line bg-surface-2/70 px-3 py-2 font-mono text-[12.5px] text-ink">
                {idx === 0 ? <span className="text-ink-3 italic">(nothing written yet)</span> : final ? m.output : (mi?.sofar ?? '{') + ' …'}
              </pre>
            ) : 'error' in u ? (
              <p className="text-sm text-err">{u.error}</p>
            ) : (
              <ul className="grid gap-1 font-mono text-[12px]">
                {u.steps.map((x, i) => {
                  const cur = ui === x
                  const seen = final || i < idx
                  return (
                    <li key={i} className={'flex flex-wrap items-center gap-2 rounded border px-2 py-0.5' + trans + (cur ? ' border-accent bg-accent-soft' : ' border-line')}>
                      <span style={{ color: entityColor.req }}>"{x.key}"</span>
                      <span className="text-ink-2">: {x.raw}</span>
                      {seen && (
                        <span className={'ml-auto font-sans text-[11px] ' + (!x.info ? 'text-ink-3' : x.ok ? 'text-ok' : 'text-err')}>
                          {!x.info ? '✕ ignored' : !x.ok ? `✗ type error → ${x.info.field.name}` : `✓ → ${x.info.field.name}${x.match === 'fold' ? ' (case-insensitive)' : ''}`}
                        </span>
                      )}
                    </li>
                  )
                })}
              </ul>
            )}
          </Panel>
          <Panel title="Go source" icon="▤">
            <pre className="overflow-x-auto rounded-lg border border-line bg-surface-2/70 px-3 py-2 font-mono text-[12px] leading-relaxed text-ink">
              {dir === 'marshal' ? `${structSrc}\n\nb, err := json.Marshal(v)` : `${structSrc}\n\nvar v ${tn}\nerr := json.Unmarshal(data, &v)`}
            </pre>
          </Panel>
        </div>
      </div>
    </VizFrame>
  )
}
