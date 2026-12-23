/**
 * Tests for the struct ⇄ JSON model. Run: `node src/viz/go/jsonmap.test.ts`.
 * Expected outputs were produced by go1.27.5 (encoding/json) for the presets.
 */
import { JSON_PRESETS, fieldInfo, isEmpty, isZero, lookupTag, marshal, objectMembers, unmarshal } from './jsonmap.ts'

let failed = 0
let passed = 0
function check(name: string, cond: boolean, info?: unknown) {
  if (cond) passed++
  else {
    failed++
    console.log('FAIL', name, info ?? '')
  }
}

// reflect.StructTag.Lookup
check('lookup simple', lookupTag('json:"id"', 'json').value === 'id')
check('lookup second key', lookupTag('xml:"x" json:"name,omitempty"', 'json').value === 'name,omitempty')
check('lookup escaped quote', lookupTag('json:"a\\"b"', 'json').value === 'a"b')
check('lookup space after colon is a syntax error', !lookupTag('json: "id"', 'json').ok)
check('lookup missing', !lookupTag('xml:"x"', 'json').ok)
check('lookup stops at bad pair', !lookupTag('bad json:"id"', 'json').ok)

// field info
check('dash skips', fieldInfo({ name: 'P', type: 'string', tag: 'json:"-"', value: '""' }).skip === 'dash')
check('dash comma is key "-"', fieldInfo({ name: 'P', type: 'string', tag: 'json:"-,"', value: '""' }).key === '-')
check('unexported skipped', fieldInfo({ name: 'p', type: 'string', tag: 'json:"p"', value: '""' }).skip === 'unexported')
check('empty name keeps field name', fieldInfo({ name: 'P', type: 'int', tag: 'json:",omitempty"', value: '0' }).key === 'P')
check('string opt only for scalars', !fieldInfo({ name: 'P', type: '[]int', tag: 'json:"p,string"', value: '[]' }).quoted)

// emptiness vs zero
const f = (type: string, value: string) => ({ name: 'F', type, value })
check('empty slice is empty', isEmpty(f('[]string', '[]')))
check('empty slice is not zero', !isZero(f('[]string', '[]')))
check('nil slice is zero', isZero(f('[]string', 'null')))
check('struct never empty', !isEmpty(f('time.Time', '"0001-01-01T00:00:00Z"')))
check('zero time is zero', isZero(f('time.Time', '"0001-01-01T00:00:00Z"')))
check('0.0 empty', isEmpty(f('float64', '0')))

// presets: outputs from go1.27.5
check('tags output', marshal(JSON_PRESETS.tags.fields).output === '{"id":7,"name":"Ada","-":"d","Note":"hi","score":"42"}', marshal(JSON_PRESETS.tags.fields).output)
check('omit output', marshal(JSON_PRESETS.omit.fields).output === '{"roles":[],"born":"0001-01-01T00:00:00Z","meta":{"City":""}}', marshal(JSON_PRESETS.omit.fields).output)

{
  const d = JSON_PRESETS.decode
  const r = unmarshal(d.typeName, d.fields, d.input!)
  const last = r.steps.at(-1)!.state
  check('decode ID via case-insensitive match', last.ID === '1' && r.steps[0].match === 'fold', r.steps[0])
  check('decode NAME', last.Name === '"Linus"')
  check('decode Password ignored (-)', !('Password' in last) && !r.steps[2].info && r.steps[2].excluded?.skip === 'dash')
  check('decode extra ignored', r.steps[3].match === 'none')
  check('decode score via string opt', last.Score === '"5"' && r.steps[4].ok)
  check('decode unexported age ignored', !('age' in last))
  check('decode no error', r.firstError === undefined)
  check('decode untouched', r.untouched.join(',') === 'Email,Password,age', r.untouched)

  const bad = unmarshal('User', d.fields, '{"id":"7","name":"Ada"}')
  check('type error text (go1.27.5)', bad.firstError === 'json: cannot unmarshal string into Go struct field User.id of type int', bad.firstError)
  check('keeps going after a type error', bad.steps[1].state.Name === '"Ada"')
  const dup = unmarshal('User', d.fields, '{"id":1,"ID":2}')
  check('last duplicate wins', dup.steps.at(-1)!.state.ID === '2')
}

// objectMembers keeps source order (JS objects would reorder integer-like keys)
{
  const m = objectMembers('{"b":1, "2":[1,{"x":"}"}], "a": {"k": "v"} ,"s":"x,y"}')
  check('members order', m.map((x) => x.key).join(',') === 'b,2,a,s', m)
  check('members raw', m[1].raw === '[1,{"x":"}"}]' && m[2].raw === '{"k": "v"}' && m[3].raw === '"x,y"', m)
}

console.log(`${passed} passed, ${failed} failed`)
if (failed) throw new Error(`${failed} jsonmap test(s) failed`)
