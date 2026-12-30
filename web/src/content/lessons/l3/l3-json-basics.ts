import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l3a.ts'

const traceCode = `package main

import (
	"encoding/json"
	"fmt"
)

type User struct {
	ID    int    \`json:"id"\`
	Name  string \`json:"name"\`
	Admin bool   \`json:"is_admin"\`
}

func main() {
	data := []byte(\`{"id":7,"name":"Ada","is_admin":true,"email":"ada@example.com"}\`)
	var u User
	err := json.Unmarshal(data, &u)
	fmt.Println(err)
	fmt.Printf("%+v\\n", u)
}`

const uZero = (changed = false) => [
  { name: 'u.ID', type: 'int', value: '0', changed },
  { name: 'u.Name', type: 'string', value: '""', changed },
  { name: 'u.Admin', type: 'bool', value: 'false', changed },
]

export const lesson: Lesson = {
  id: 'l3-json-basics',
  moduleId: 'l3-m07-json',
  title: 'Encoding and decoding JSON',
  minutes: 16,
  glossary: ['json-marshal', 'struct-tag', 'omitzero', 'reflection', 'exported-identifier'],
  objectives: [
    'Encode Go values with json.Marshal and decode with json.Unmarshal',
    'Control field names and omission with struct tags (name, omitempty, omitzero, "-")',
    'Predict what happens to unknown, missing and differently-cased fields',
    'Choose between decoding into a struct and into map[string]any',
  ],
  skills: ['backend', 'data-structures'],
  intro: md(
    "`encoding/json` converts between Go values and JSON text. `json.Marshal(v)` walks a Go value and returns `[]byte` of JSON; `json.Unmarshal(data, &v)` parses JSON and stores the result in the value a pointer points to. Both use **reflection**: they inspect the type at run time, so one pair of functions handles every struct you will ever write.",
    "The bridge between Go names and JSON names is the **struct tag**. Go fields must be exported (capitalized) to be visible to the package, but JSON APIs usually use `snake_case` or `camelCase`. A tag like `` `json:\"user_id\"` `` says \"this field is called `user_id` on the wire\". Tags also decide whether empty fields are left out (`omitempty`, `omitzero`) or never serialized at all (`\"-\"`).",
    "Decoding is deliberately lenient by default: unknown JSON members are ignored, missing members leave the Go field untouched, and names are matched case-insensitively. That leniency makes clients robust to API growth, but it also hides typos, which you will learn to catch in the next lesson.",
  ),
  analogy: md(
    "Think of a customs form. The struct is the printed form with labelled boxes; the tags are the labels in the destination country's language. `Unmarshal` is a clerk who reads an incoming letter, finds each label on the form and copies the value into the matching box. Anything in the letter without a matching box is ignored, and boxes the letter doesn't mention keep whatever was already written in them.",
  ),
  visual: {
    spec: {
      kind: 'exec',
      props: {
        title: 'json.Unmarshal filling a struct, member by member',
        code: traceCode,
        steps: [
          { line: 15, note: '`data` holds the raw JSON bytes. Nothing is parsed yet.', frames: [{ func: 'main', vars: [{ name: 'data', type: '[]byte', value: '`{"id":7,"name":"Ada",...}`', changed: true }] }] },
          { line: 16, note: '`var u User` creates a zero-valued struct. Unmarshal needs a **pointer** to it so it can write into it.', frames: [{ func: 'main', vars: [{ name: 'data', type: '[]byte', value: '`{"id":7,...}`' }, ...uZero(true)] }] },
          { line: 17, note: 'Unmarshal receives `&u` (an `any` holding `*User`). It uses reflection to build, once per type, a table of fields keyed by JSON name: `id`, `name`, `is_admin` (from the tags).', frames: [{ func: 'main', vars: [{ name: 'data', type: '[]byte', value: '`{"id":7,...}`' }, ...uZero()] }, { func: 'json.Unmarshal (conceptual)', vars: [{ name: 'v', type: 'any', value: '*main.User' }, { name: 'fields', type: 'table', value: 'id→ID, name→Name, is_admin→Admin', changed: true }] }] },
          { line: 17, note: 'Member `"id": 7` matches the tag `json:"id"`. The JSON number is stored into the `int` field.', frames: [{ func: 'main', vars: [{ name: 'u.ID', type: 'int', value: '7', changed: true }, { name: 'u.Name', type: 'string', value: '""' }, { name: 'u.Admin', type: 'bool', value: 'false' }] }, { func: 'json.Unmarshal (conceptual)', vars: [{ name: 'member', type: 'string', value: '"id"', changed: true }] }] },
          { line: 17, note: 'Member `"name": "Ada"` matches `json:"name"`.', frames: [{ func: 'main', vars: [{ name: 'u.ID', type: 'int', value: '7' }, { name: 'u.Name', type: 'string', value: '"Ada"', changed: true }, { name: 'u.Admin', type: 'bool', value: 'false' }] }, { func: 'json.Unmarshal (conceptual)', vars: [{ name: 'member', type: 'string', value: '"name"', changed: true }] }] },
          { line: 17, note: 'Member `"is_admin": true` matches the tag on `Admin`. Without the tag the field would be named `Admin` in JSON and this member would not match.', frames: [{ func: 'main', vars: [{ name: 'u.ID', type: 'int', value: '7' }, { name: 'u.Name', type: 'string', value: '"Ada"' }, { name: 'u.Admin', type: 'bool', value: 'true', changed: true }] }, { func: 'json.Unmarshal (conceptual)', vars: [{ name: 'member', type: 'string', value: '"is_admin"', changed: true }] }] },
          { line: 17, note: 'Member `"email"` has no matching field. By default it is **skipped silently**: no error.', frames: [{ func: 'main', vars: [{ name: 'u.ID', type: 'int', value: '7' }, { name: 'u.Name', type: 'string', value: '"Ada"' }, { name: 'u.Admin', type: 'bool', value: 'true' }] }, { func: 'json.Unmarshal (conceptual)', vars: [{ name: 'member', type: 'string', value: '"email" (ignored)', changed: true }] }] },
          { line: 18, note: 'Unmarshal returned `nil`.', frames: [{ func: 'main', vars: [{ name: 'u.ID', type: 'int', value: '7' }, { name: 'u.Name', type: 'string', value: '"Ada"' }, { name: 'u.Admin', type: 'bool', value: 'true' }, { name: 'err', type: 'error', value: '<nil>', changed: true }] }], output: '<nil>\n' },
          { line: 19, note: '`%+v` prints field names with values.', frames: [{ func: 'main', vars: [{ name: 'u.ID', type: 'int', value: '7' }, { name: 'u.Name', type: 'string', value: '"Ada"' }, { name: 'u.Admin', type: 'bool', value: 'true' }, { name: 'err', type: 'error', value: '<nil>' }] }], output: '<nil>\n{ID:7 Name:Ada Admin:true}\n' },
        ],
      },
    },
    caption: md(
      "Step through how `json.Unmarshal` maps each JSON member onto a struct field by its tag name. The `json.Unmarshal` frame is a **conceptual** view of the decoder's work, not its real internal variables; the values written into `u` and the output are exactly what the program does.",
    ),
  },
  moreVisuals: [
    {
      spec: { kind: 'structjson', props: { preset: 'decode' } },
      caption: md(
        "Key matching in `Unmarshal`: an exact match first, then a **case-insensitive** one (`\"ID\"` fills the field tagged `id`, `\"NAME\"` fills `Name`). Keys with no field, `-` fields and unexported fields are ignored, and fields no key mentions keep their old value. This is the `encoding/json` (v1 API) behaviour; `encoding/json/v2` matches case-sensitively by default.",
      ),
    },
    {
      spec: { kind: 'structjson', props: { preset: 'omit' } },
      caption: md(
        "`omitempty` vs `omitzero` on the way out: an empty non-nil slice is omitted by `omitempty` but kept by `omitzero`, and a zero `time.Time` is only omitted by `omitzero`. The output is exactly what go1.27.5 prints.",
      ),
    },
  ],
  internals: md(
    "### Documented behavior (package contract)",
    "- `Marshal` encodes exported fields only. The JSON name is the tag name if present, otherwise the Go field name.\n- `Unmarshal` requires a non-nil pointer; otherwise it returns an `*InvalidUnmarshalError` such as `json: Unmarshal(non-pointer main.User)`.\n- Matching JSON names to fields prefers an exact match but **also accepts a case-insensitive match** (`\"NAME\"` fills `Name`).\n- Unknown members are ignored. Members absent from the JSON leave the field as it was, so decoding into a pre-filled struct *merges*.\n- Into `any`, JSON values become `bool`, `float64` (all numbers!), `string`, `[]any`, `map[string]any` or `nil`.\n- Map keys are sorted when marshaling, so `Marshal` of a map is deterministic.\n- A nil slice marshals as `null`; an empty slice as `[]`.\n- `[]byte` is encoded as a base64 string.",
    "### Tag options",
    "- `json:\"name\"` renames. `json:\"-\"` ignores the field in both directions.\n- `omitempty` omits `false`, `0`, `\"\"`, nil pointers/interfaces and empty slices, maps and arrays. It does **not** omit a zero struct.\n- `omitzero` (Go 1.24) omits a field whose value is the Go zero value, or whose `IsZero() bool` method returns true. It does omit zero structs such as `time.Time{}`.\n- `string` encodes a number or bool inside a JSON string (`\"42\"`).",
    "### Implementation detail",
    "Reflection walks the type once and caches a per-type encoder/decoder (field list, names, options), so later calls on the same type are much cheaper than the first. In Go 1.27 the v1 package is implemented on top of `encoding/json/v2` with options that reproduce v1 behavior; results are the same, but the exact wording of some error messages may differ from older Go releases.",
  ),
  deepDive: md(
    "### Struct or map?",
    "Decode into a **struct** when you know the shape: you get type checking, autocomplete and no type assertions. Decode into `map[string]any` only for truly dynamic documents, and remember every number becomes `float64`, which silently loses precision above 2^53:",
    fence(`var m map[string]any
json.Unmarshal([]byte(\`{"id":12345678901234567890}\`), &m)
fmt.Println(m["id"]) // 1.2345678901234567e+19`),
    "If you must keep exact numbers in dynamic data, use a `json.Decoder` with `UseNumber()` (next lesson), which yields `json.Number` strings instead of `float64`.",
    "### Embedded structs",
    "Fields of an embedded struct without a tag are **promoted** into the parent object, just like Go field promotion. Give the embedded field a tag (`` `json:\"meta\"` ``) to nest it instead.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"encoding/json"
	"fmt"
)

type Address struct {
	City string \`json:"city"\`
}

type User struct {
	ID       int      \`json:"id"\`
	Name     string   \`json:"name"\`
	Email    string   \`json:"email,omitempty"\`
	Roles    []string \`json:"roles"\`
	Address  *Address \`json:"address,omitempty"\`
	Password string   \`json:"-"\`
	note     string
}

func main() {
	u := User{ID: 1, Name: "Ada", Password: "s3cret", note: "x"}
	b, err := json.Marshal(u)
	if err != nil {
		panic(err)
	}
	fmt.Println(string(b))

	in := []byte(\`{"id":2,"NAME":"Grace","roles":["admin"],"address":{"city":"Arlington"},"team":"navy"}\`)
	got := User{Email: "old@example.com"}
	if err := json.Unmarshal(in, &got); err != nil {
		panic(err)
	}
	fmt.Printf("%d %s %s %v %s\\n", got.ID, got.Name, got.Email, got.Roles, got.Address.City)

	var m map[string]any
	if err := json.Unmarshal(in, &m); err != nil {
		panic(err)
	}
	fmt.Printf("%T %v\\n", m["id"], m["id"])
	fmt.Println(len(m), m["team"])

	pretty, _ := json.MarshalIndent(map[string]int{"b": 2, "a": 1}, "", "  ")
	fmt.Println(string(pretty))
}`,
    expectedOutput: `{"id":1,"name":"Ada","roles":null}
2 Grace old@example.com [admin] Arlington
float64 2
5 navy
{
  "a": 1,
  "b": 2
}`,
  },
  walkthrough: [
    { lines: [8, 20], text: "Tags give each exported field its wire name. `Email` and `Address` are omitted when empty/nil, `Password` is never serialized (`\"-\"`), and the unexported `note` is invisible to the package." },
    { lines: [23, 28], text: "`Marshal` prints `id`, `name` and `roles`. `roles` is `null` because the slice is nil; `email` and `address` are dropped by `omitempty`; `Password` and `note` never appear." },
    { lines: [30, 34], text: "Decoding into a struct that already has `Email` set. `\"NAME\"` still fills `Name` (case-insensitive match), the nested object allocates a new `*Address`, and the unknown `team` member is ignored." },
    { lines: [35, 35], text: "`Email` is still `old@example.com`: absent members leave fields untouched, so Unmarshal merges into existing values." },
    { lines: [37, 42], text: "Into `map[string]any` every member is kept, including `team` (5 keys). The number `2` arrives as `float64`." },
    { lines: [44, 45], text: "`MarshalIndent` pretty-prints. Map keys are sorted, so the output is deterministic." },
  ],
  mistakes: [
    {
      title: 'Tagging an unexported field',
      wrong: `type User struct {
	name string \`json:"name"\`
}`,
      right: `type User struct {
	Name string \`json:"name"\`
}`,
      explanation: md(
        "The json package can only see exported fields, so the tag is ignored and `name` is never encoded or decoded. `go vet` catches it:",
        fence(`main.go:9:2: struct field name has json tag but is not exported`, 'text'),
      ),
    },
    {
      title: 'Passing a value instead of a pointer to Unmarshal',
      wrong: `var u User
err := json.Unmarshal(data, u)`,
      right: `var u User
err := json.Unmarshal(data, &u)`,
      explanation: md(
        "Unmarshal must write into your variable, so it needs its address. With a value it returns an error (and `go vet` warns `call of Unmarshal passes non-pointer as second argument`):",
        fence(`json: Unmarshal(non-pointer main.User)`, 'text'),
      ),
    },
    {
      title: 'Ignoring the error from Unmarshal',
      wrong: `json.Unmarshal([]byte(\`{"age":"36"}\`), &u)
fmt.Println(u.Age) // 0, silently`,
      right: `if err := json.Unmarshal(data, &u); err != nil {
	return fmt.Errorf("decode user: %w", err)
}`,
      explanation: md(
        "A type mismatch is an error, but the other fields are still filled in, so ignoring it hands you a half-decoded value:",
        fence(`json: cannot unmarshal string into Go struct field User.age of type int`, 'text'),
      ),
    },
    {
      title: 'Expecting omitempty to drop a zero struct',
      wrong: `type Event struct {
	At time.Time \`json:"at,omitempty"\` // still encoded as "0001-01-01T00:00:00Z"
}`,
      right: `type Event struct {
	At time.Time \`json:"at,omitzero"\` // omitted when At.IsZero()
}`,
      explanation: "`omitempty` only knows about empty strings, numbers, bools, pointers, slices and maps. Structs are never \"empty\" to it. Use `omitzero` (Go 1.24+), which uses the zero value or an `IsZero` method.",
    },
  ],
  bestPractices: [
    "Decode into structs with explicit tags for every field you care about; reserve `map[string]any` for genuinely dynamic data.",
    "Always check the error from `Marshal` and `Unmarshal`.",
    "Use `json:\"-\"` for secrets, and don't rely on unexported fields to hide data in types that might later be exported.",
    "Prefer `omitzero` for structs, times and numbers where zero means \"unset\"; use a pointer (`*int`) when you must distinguish \"absent\" from \"zero\".",
    "Initialize slices (`[]string{}`) when clients expect `[]` rather than `null`.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'What does this print?',
      code: `package main

import (
	"encoding/json"
	"fmt"
)

type Config struct {
	Host  string \`json:"host"\`
	Port  int    \`json:"port,omitempty"\`
	Debug bool   \`json:"-"\`
}

func main() {
	c := Config{Host: "localhost", Debug: true}
	b, _ := json.Marshal(c)
	fmt.Println(string(b))

	c2 := Config{Port: 8080}
	json.Unmarshal([]byte(\`{"HOST":"example.com","debug":true}\`), &c2)
	fmt.Println(c2.Host, c2.Port, c2.Debug)
}`,
      answer: `{"host":"localhost"}
example.com 8080 false`,
      explanation: "`Port` is 0 so `omitempty` drops it; `Debug` is tagged `\"-\"`. On decode, `HOST` matches `host` case-insensitively, `Port` keeps its previous value because the JSON doesn't mention it, and `debug` is ignored because the field is excluded.",
    },
    {
      kind: 'mcq',
      prompt: 'You unmarshal `{"count": 3}` into a `map[string]any`. What is the dynamic type of `m["count"]`?',
      options: ['int', 'int64', 'float64', 'json.Number'],
      answer: 2,
      explanation: "Into an interface, every JSON number becomes `float64` unless you use a `Decoder` with `UseNumber`, which produces `json.Number`.",
    },
    {
      kind: 'findbug',
      prompt: 'The decoded `Order` always has an empty `ID`. Click the buggy line.',
      code: `type Order struct {
	id    string  \`json:"id"\`
	Total float64 \`json:"total"\`
}

func parse(data []byte) (Order, error) {
	var o Order
	err := json.Unmarshal(data, &o)
	return o, err
}`,
      bugLines: [2],
      explanation: "`id` is unexported, so `encoding/json` cannot set it and silently skips the member. Rename it to `ID`; the tag keeps the wire name `id`.",
    },
    {
      kind: 'mcq',
      prompt: 'What happens by default when the JSON contains a member that matches no struct field?',
      options: ['Unmarshal returns an error', 'The member is ignored', 'Unmarshal panics', 'It is stored in a hidden map on the struct'],
      answer: 1,
      explanation: "Unknown members are ignored. To reject them, use a `json.Decoder` with `DisallowUnknownFields()` (or v2's `RejectUnknownMembers`).",
    },
  ],
  exercises: [
    {
      id: 'l3-json-basics-ex1',
      title: 'Tag a product catalog',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "An inventory API sends and expects products in this exact shape:",
        fence(`{"sku":"A-1","name":"Pen","unit_price":1.5,"in_stock":10,"tags":["office"]}`, 'json'),
        "Add struct tags to `Product` so that it round-trips with this format. `Tags` must be omitted when empty, and `CostPrice` must never appear in JSON. Then implement `ParseProducts(data []byte) ([]Product, error)`, which decodes a JSON array of products and returns any error.",
      ),
      starter: `package main

import (
	"encoding/json"
	"fmt"
)

// TODO: add json tags.
type Product struct {
	SKU       string
	Name      string
	UnitPrice float64
	InStock   int
	Tags      []string
	CostPrice float64
}

// ParseProducts decodes a JSON array of products.
func ParseProducts(data []byte) ([]Product, error) {
	// TODO
	return nil, nil
}

func main() {
	ps, err := ParseProducts([]byte(\`[{"sku":"A-1","name":"Pen","unit_price":1.5,"in_stock":10}]\`))
	fmt.Println(ps, err)
	b, _ := json.Marshal(ps)
	fmt.Println(string(b))
}`,
      solution: `package main

import (
	"encoding/json"
	"fmt"
)

type Product struct {
	SKU       string   \`json:"sku"\`
	Name      string   \`json:"name"\`
	UnitPrice float64  \`json:"unit_price"\`
	InStock   int      \`json:"in_stock"\`
	Tags      []string \`json:"tags,omitempty"\`
	CostPrice float64  \`json:"-"\`
}

// ParseProducts decodes a JSON array of products.
func ParseProducts(data []byte) ([]Product, error) {
	var ps []Product
	if err := json.Unmarshal(data, &ps); err != nil {
		return nil, err
	}
	return ps, nil
}

func main() {
	ps, err := ParseProducts([]byte(\`[{"sku":"A-1","name":"Pen","unit_price":1.5,"in_stock":10}]\`))
	fmt.Println(ps, err)
	b, _ := json.Marshal(ps)
	fmt.Println(string(b))
}`,
      hints: [
        "`unit_price` and `in_stock` contain underscores, so case-insensitive matching against `UnitPrice` won't find them: they need explicit tags.",
        "Use `json:\"tags,omitempty\"` and `json:\"-\"`.",
        "Declare `var ps []Product` and pass `&ps` to `json.Unmarshal`.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"encoding/json"
	"testing"
)

func TestParseAndRoundTrip(t *testing.T) {
	in := \`[{"sku":"A-1","name":"Pen","unit_price":1.5,"in_stock":10,"tags":["office"]},{"sku":"B-2","name":"Pad","unit_price":3,"in_stock":0}]\`
	ps, err := ParseProducts([]byte(in))
	if err != nil {
		t.Fatalf("ParseProducts error: %v", err)
	}
	if len(ps) != 2 || ps[0].UnitPrice != 1.5 || ps[0].InStock != 10 || len(ps[0].Tags) != 1 {
		t.Fatalf("decoded %+v", ps)
	}
	ps[1].CostPrice = 0.9
	b, err := json.Marshal(ps)
	if err != nil {
		t.Fatal(err)
	}
	if string(b) != in {
		t.Fatalf("round trip:\\n got %s\\nwant %s", b, in)
	}
	if _, err := ParseProducts([]byte(\`[{"sku":1}]\`)); err == nil {
		t.Fatal("want an error for a numeric sku")
	}
}`,
      },
      expectedOutputDescription: '`TestParseAndRoundTrip` passes: the products decode and re-encode to exactly the input JSON.',
    },
  ],
  summary: [
    'json.Marshal encodes exported fields; json.Unmarshal needs a pointer and fills fields by name.',
    'Struct tags set the wire name and options: omitempty, omitzero (Go 1.24), string, and "-" to skip.',
    'By default unknown members are ignored, missing members leave fields unchanged, and names match case-insensitively.',
    'Into any, numbers become float64; prefer structs when you know the shape.',
    'Map keys are sorted when marshaling; nil slices encode as null.',
  ],
  furtherReading: [
    { title: 'Package encoding/json', url: 'https://pkg.go.dev/encoding/json', kind: 'package' },
    { title: 'The Go Blog: JSON and Go', url: 'https://go.dev/blog/json', kind: 'blog' },
    { title: 'Go by Example: JSON', url: 'https://gobyexample.com/json', kind: 'tutorial' },
  ],
  thinking: {
    model: md(
      '`encoding/json` is a lenient matchmaker between JSON member names and exported struct fields: what matches is copied, what does not is silently dropped or left alone. Most JSON surprises are a field that did not match, and nothing told you.',
    ),
    questions: [
      'Is every field I want on the wire exported, with the right tag name?',
      'What happens to a member the sender includes that my struct does not have?',
      'What happens to a field the JSON leaves out: zero, or whatever was there before?',
      'Should an empty value be sent as zero, omitted, or null?',
      'Do I know the shape? If so, why am I decoding into `map[string]any`?',
    ],
    approach: [
      'Write the JSON you expect first, then a struct with tags that mirror it.',
      'Decide per field: always present, optional (`omitempty` or `omitzero`), or never serialized (`"-"`).',
      'Round-trip it in a test: Marshal and compare to the expected text, Unmarshal back and compare values.',
      'Feed it bad input in tests (wrong types, missing members, extra members) and check how the errors read.',
    ],
    rulesOfThumb: [
      'Decode into a struct when you know the shape; keep `map[string]any` for genuinely dynamic data.',
      'Use a pointer field when you must tell "absent" from "zero"; a plain `int` cannot.',
      'Unmarshal into a fresh value: reusing one keeps old field values for members the new JSON omits.',
    ],
    misconceptions: [
      {
        myth: 'JSON member names must match the Go field names exactly.',
        reality: 'Tags rename fields and v1 matching is case-insensitive. That leniency is also why a typo like "usrname" is silently ignored instead of failing.',
      },
      {
        myth: 'Numbers decoded into `any` stay integers.',
        reality: 'Into `any`, every JSON number becomes `float64`, so integer IDs above 2^53 can lose precision.',
      },
    ],
    models: ['boundaries-and-contracts', 'predict-then-check'],
  },
}
