/**
 * Struct ⇄ JSON mapping as encoding/json (v1 API) does it. Pure TS for tests.
 * - Tag lookup is a port of reflect.StructTag.Lookup.
 * - Field naming, `-`, `-,`, omitempty (isEmptyValue), omitzero (IsZero) and
 *   the `string` option follow the encoding/json documentation.
 * - Unmarshal: exact key match first, then case-insensitive; unknown keys are
 *   ignored; the last duplicate wins; absent keys leave the field unchanged.
 * Preset outputs were checked against go1.27.5.
 */
import type { JsonField, StructJsonPreset } from '../../types/viz.ts'

/** reflect.StructTag.Lookup. */
export function lookupTag(tag: string, key: string): { value: string; ok: boolean } {
  let t = tag
  while (t !== '') {
    let i = 0
    while (i < t.length && t[i] === ' ') i++
    t = t.slice(i)
    if (t === '') break
    i = 0
    while (i < t.length && t.charCodeAt(i) > 0x20 && t[i] !== ':' && t[i] !== '"' && t.charCodeAt(i) !== 0x7f) i++
    if (i === 0 || i + 1 >= t.length || t[i] !== ':' || t[i + 1] !== '"') break
    const name = t.slice(0, i)
    t = t.slice(i + 1)
    i = 1
    while (i < t.length && t[i] !== '"') {
      if (t[i] === '\\') i++
      i++
    }
    if (i >= t.length) break
    const q = t.slice(0, i + 1)
    t = t.slice(i + 1)
    if (name === key) {
      try {
        return { value: JSON.parse(q) as string, ok: true }
      } catch {
        break
      }
    }
  }
  return { value: '', ok: false }
}

/** encoding/json isValidTag. */
export function isValidName(s: string): boolean {
  if (s === '') return false
  for (const c of s) {
    if ('!#$%&()*+-./:;<=>?@[]^_{|}~ '.includes(c)) continue
    if (!/[\p{L}\p{Nd}]/u.test(c)) return false
  }
  return true
}

export type Kind = 'string' | 'bool' | 'number' | 'slice' | 'array' | 'map' | 'pointer' | 'interface' | 'struct'

export function kindOf(type: string): Kind {
  const t = type.trim()
  if (t.startsWith('*')) return 'pointer'
  if (t.startsWith('[]')) return 'slice'
  if (/^\[\d+\]/.test(t)) return 'array'
  if (t.startsWith('map[')) return 'map'
  if (t === 'string') return 'string'
  if (t === 'bool') return 'bool'
  if (/^(u?int(8|16|32|64)?|uintptr|byte|rune|float(32|64))$/.test(t)) return 'number'
  if (t === 'any' || t.startsWith('interface')) return 'interface'
  return 'struct'
}

const exported = (name: string) => /^\p{Lu}/u.test(name)

export interface FieldInfo {
  field: JsonField
  /** Raw json tag value, if the tag has a json key. */
  tagValue?: string
  hasTag: boolean
  /** Why the field never takes part in JSON, if so. */
  skip?: 'unexported' | 'dash'
  key: string
  /** Key came from the tag (vs the field name). */
  renamed: boolean
  opts: string[]
  invalidName?: string
  omitEmpty: boolean
  omitZero: boolean
  quoted: boolean
}

export function fieldInfo(f: JsonField): FieldInfo {
  const { value, ok } = lookupTag(f.tag ?? '', 'json')
  const base: FieldInfo = { field: f, hasTag: ok, tagValue: ok ? value : undefined, key: f.name, renamed: false, opts: [], omitEmpty: false, omitZero: false, quoted: false }
  if (!exported(f.name)) return { ...base, skip: 'unexported' }
  if (value === '-') return { ...base, skip: 'dash' }
  const [name, ...opts] = value.split(',')
  let key = f.name
  let renamed = false
  let invalidName: string | undefined
  if (name !== '') {
    if (isValidName(name)) {
      key = name
      renamed = true
    } else invalidName = name
  }
  const bk = kindOf(f.type.replace(/^\*/, ''))
  return {
    ...base,
    key,
    renamed,
    opts,
    invalidName,
    omitEmpty: opts.includes('omitempty'),
    omitZero: opts.includes('omitzero'),
    quoted: opts.includes('string') && (bk === 'string' || bk === 'bool' || bk === 'number'),
  }
}

/** encoding/json isEmptyValue, judged from the encoded value. */
export function isEmpty(f: JsonField): boolean {
  const v = f.value.trim()
  switch (kindOf(f.type)) {
    case 'string':
      return v === '""'
    case 'bool':
      return v === 'false'
    case 'number':
      return Number(v) === 0
    case 'slice':
    case 'map':
      return v === 'null' || v === '[]' || v === '{}'
    case 'array':
      return /^\[\d+\]/.test(f.type) && /^\[0\]/.test(f.type)
    case 'pointer':
    case 'interface':
      return v === 'null'
    case 'struct':
      return false
  }
}

/** reflect.Value.IsZero (or an IsZero method such as time.Time's), judged from the encoded value. */
export function isZero(f: JsonField): boolean {
  if (f.zero !== undefined) return f.zero
  const v = f.value.trim()
  switch (kindOf(f.type)) {
    case 'slice':
    case 'map':
    case 'pointer':
    case 'interface':
      return v === 'null' // a non-nil empty slice/map is NOT zero
    case 'struct':
      return f.type === 'time.Time' && v === '"0001-01-01T00:00:00Z"'
    default:
      return isEmpty(f)
  }
}

export interface MarshalStep {
  info: FieldInfo
  outcome: 'skip-unexported' | 'skip-dash' | 'omit-empty' | 'omit-zero' | 'emit'
  /** Encoded value as written into the object (after the `string` option). */
  encoded?: string
  /** Compact JSON written so far (object still open unless final). */
  sofar: string
}

export function marshal(fields: JsonField[]): { steps: MarshalStep[]; output: string } {
  const parts: string[] = []
  const steps: MarshalStep[] = []
  for (const f of fields) {
    const info = fieldInfo(f)
    let outcome: MarshalStep['outcome'] = 'emit'
    let encoded: string | undefined
    if (info.skip === 'unexported') outcome = 'skip-unexported'
    else if (info.skip === 'dash') outcome = 'skip-dash'
    else if (info.omitEmpty && isEmpty(f)) outcome = 'omit-empty'
    else if (info.omitZero && isZero(f)) outcome = 'omit-zero'
    else {
      const v = f.value.trim()
      encoded = info.quoted && v !== 'null' ? JSON.stringify(v) : v
      parts.push(`${JSON.stringify(info.key)}:${encoded}`)
    }
    steps.push({ info, outcome, encoded, sofar: '{' + parts.join(',') })
  }
  return { steps, output: '{' + parts.join(',') + '}' }
}

/** Top-level members of a JSON object, in order, with raw value text. Throws on invalid JSON. */
export function objectMembers(src: string): { key: string; raw: string }[] {
  const parsed: unknown = JSON.parse(src)
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('input must be a JSON object')
  const out: { key: string; raw: string }[] = []
  let i = 0
  const ws = () => {
    while (i < src.length && ' \t\r\n'.includes(src[i])) i++
  }
  const str = () => {
    const s = i
    i++
    while (src[i] !== '"') i += src[i] === '\\' ? 2 : 1
    i++
    return src.slice(s, i)
  }
  ws()
  i++ // {
  for (;;) {
    ws()
    if (src[i] === '}') break
    const key = JSON.parse(str()) as string
    ws()
    i++ // :
    ws()
    const s = i
    let depth = 0
    while (i < src.length) {
      const c = src[i]
      if (c === '"') {
        str()
        if (depth === 0) break
        continue
      }
      if (c === '{' || c === '[') depth++
      else if (c === '}' || c === ']') {
        if (depth === 0) break
        depth--
        if (depth === 0) {
          i++
          break
        }
      } else if (c === ',' && depth === 0) break
      i++
    }
    out.push({ key, raw: src.slice(s, i).trim() })
    ws()
    if (src[i] === ',') i++
  }
  return out
}

const jsonKind = (raw: string) =>
  raw === 'null' ? 'null' : raw.startsWith('"') ? 'string' : raw.startsWith('{') ? 'object' : raw.startsWith('[') ? 'array' : raw === 'true' || raw === 'false' ? 'bool' : 'number'

function fits(info: FieldInfo, raw: string): boolean {
  const jk = jsonKind(raw)
  if (jk === 'null') return true
  let k = kindOf(info.field.type)
  if (k === 'pointer') k = kindOf(info.field.type.slice(1))
  if (info.quoted && jk === 'string' && k !== 'string') {
    const inner = JSON.parse(raw) as string
    return k === 'number' ? inner.trim() !== '' && !Number.isNaN(Number(inner)) : inner === 'true' || inner === 'false'
  }
  switch (k) {
    case 'string':
      return jk === 'string'
    case 'bool':
      return jk === 'bool'
    case 'number':
      return jk === 'number' && (/^float/.test(info.field.type.replace(/^\*/, '')) || /^-?\d+$/.test(raw))
    case 'slice':
    case 'array':
      return jk === 'array'
    case 'map':
      return jk === 'object'
    case 'interface':
      return true
    default:
      return info.field.type === 'time.Time' ? jk === 'string' : jk === 'object'
  }
}

export interface UnmarshalStep {
  key: string
  raw: string
  /** Matched field, if any. */
  info?: FieldInfo
  match: 'exact' | 'fold' | 'none'
  /** Other fields that would have matched but are excluded (`-` / unexported) with the same name. */
  excluded?: FieldInfo
  ok: boolean
  /** Error encoding/json reports for a type mismatch (Unmarshal keeps going and returns the first one). */
  error?: string
  /** Field values after this key (field name → raw JSON value assigned). */
  state: Record<string, string>
}

export function unmarshal(typeName: string, fields: JsonField[], input: string): { steps: UnmarshalStep[]; firstError?: string; untouched: string[] } {
  const infos = fields.map(fieldInfo)
  const live = infos.filter((x) => !x.skip)
  const state: Record<string, string> = {}
  const steps: UnmarshalStep[] = []
  let firstError: string | undefined
  for (const { key, raw } of objectMembers(input)) {
    let info = live.find((x) => x.key === key)
    let match: UnmarshalStep['match'] = info ? 'exact' : 'none'
    if (!info) {
      info = live.find((x) => x.key.toLowerCase() === key.toLowerCase())
      if (info) match = 'fold'
    }
    const excluded = info ? undefined : infos.find((x) => x.skip && x.field.name.toLowerCase() === key.toLowerCase())
    let ok = true
    let error: string | undefined
    if (info) {
      if (fits(info, raw)) {
        if (raw !== 'null' || /^(\*|\[\]|map\[)/.test(info.field.type) || kindOf(info.field.type) === 'interface') state[info.field.name] = raw
      } else {
        ok = false
        const jk = jsonKind(raw)
        error = `json: cannot unmarshal ${jk} into Go struct field ${typeName}.${info.key} of type ${info.field.type}`
        firstError ??= error
      }
    }
    steps.push({ key, raw, info, match, excluded, ok, error, state: { ...state } })
  }
  const untouched = infos.filter((x) => !(x.field.name in state)).map((x) => x.field.name)
  return { steps, firstError, untouched }
}

// ---------------------------------------------------------------------------

export const JSON_PRESETS: Record<StructJsonPreset, { title: string; typeName: string; fields: JsonField[]; input?: string; mode: 'marshal' | 'unmarshal' }> = {
  tags: {
    title: 'Struct tags: how fields become JSON keys',
    typeName: 'User',
    mode: 'marshal',
    fields: [
      { name: 'ID', type: 'int', tag: 'json:"id"', value: '7' },
      { name: 'Name', type: 'string', tag: 'json:"name"', value: '"Ada"' },
      { name: 'Email', type: 'string', tag: 'json:"email,omitempty"', value: '""' },
      { name: 'Password', type: 'string', tag: 'json:"-"', value: '"hunter2"' },
      { name: 'Dash', type: 'string', tag: 'json:"-,"', value: '"d"' },
      { name: 'Note', type: 'string', value: '"hi"' },
      { name: 'Score', type: 'int', tag: 'json:"score,string"', value: '42' },
      { name: 'age', type: 'int', value: '36' },
    ],
  },
  omit: {
    title: 'omitempty vs omitzero',
    typeName: 'Profile',
    mode: 'marshal',
    fields: [
      { name: 'Nick', type: 'string', tag: 'json:"nick,omitempty"', value: '""' },
      { name: 'Tags', type: '[]string', tag: 'json:"tags,omitempty"', value: '[]' },
      { name: 'Roles', type: '[]string', tag: 'json:"roles,omitzero"', value: '[]' },
      { name: 'Perms', type: '[]string', tag: 'json:"perms,omitzero"', value: 'null' },
      { name: 'Born', type: 'time.Time', tag: 'json:"born,omitempty"', value: '"0001-01-01T00:00:00Z"' },
      { name: 'Joined', type: 'time.Time', tag: 'json:"joined,omitzero"', value: '"0001-01-01T00:00:00Z"' },
      { name: 'Count', type: 'int', tag: 'json:"count,omitzero"', value: '0' },
      { name: 'Home', type: '*Address', tag: 'json:"home,omitempty"', value: 'null' },
      { name: 'Work', type: 'Address', tag: 'json:"work,omitzero"', value: '{"City":""}', zero: true },
      { name: 'Meta', type: 'Address', tag: 'json:"meta,omitempty"', value: '{"City":""}', zero: true },
    ],
  },
  decode: {
    title: 'Unmarshal: matching JSON keys to fields',
    typeName: 'User',
    mode: 'unmarshal',
    fields: [
      { name: 'ID', type: 'int', tag: 'json:"id"', value: '0' },
      { name: 'Name', type: 'string', tag: 'json:"name"', value: '""' },
      { name: 'Email', type: 'string', tag: 'json:"email,omitempty"', value: '""' },
      { name: 'Password', type: 'string', tag: 'json:"-"', value: '""' },
      { name: 'Note', type: 'string', value: '""' },
      { name: 'Score', type: 'int', tag: 'json:"score,string"', value: '0' },
      { name: 'age', type: 'int', value: '0' },
    ],
    input: '{"ID":1,"NAME":"Linus","Password":"x","extra":true,"score":"5","note":"n","age":3}',
  },
}
