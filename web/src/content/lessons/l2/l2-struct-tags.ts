import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md.ts'

export const lesson: Lesson = {
  id: 'l2-struct-tags',
  moduleId: 'l2-m09-struct-tags',
  title: 'Struct tags and JSON field mapping',
  minutes: 14,
  glossary: ['struct-tag', 'json-marshal', 'reflection', 'omitzero', 'exported-identifier'],
  objectives: [
    'Write well-formed struct tags with the conventional `key:"value"` syntax',
    'Map fields to JSON with names, `omitempty`, `omitzero`, `-` and `string`',
    'Explain why unexported fields are never marshaled, tag or not',
    'Read tags with `reflect.StructTag.Get`/`Lookup` and catch tag mistakes with `go vet`',
  ],
  skills: ['data-structures', 'backend'],
  intro: md(
    "A **struct tag** is a string literal written in backquotes after a field, for example `json:\"name\"` after `Name string`. The compiler stores it as part of the struct type and otherwise ignores it. Packages read tags at run time through reflection to learn how *you* want each field treated.",
    "Why does Go need this? Go field names are capitalized to be exported (`UserID`), while JSON, SQL columns and config files use their own conventions (`user_id`). Tags let one struct carry that mapping declaratively, instead of hand-written conversion code. `encoding/json`, `encoding/xml`, and many database and validation libraries all use them.",
    "Tags are just strings, so the compiler cannot check them. A typo silently does nothing. That's why `go vet` has a `structtag` check, and why you should test your JSON output.",
  ),
  analogy: md(
    "Tags are shipping labels stuck on boxes. The warehouse (the compiler) doesn't read them; it just keeps them attached. The courier (`encoding/json`) reads the label to know which address to use, or whether to leave the box behind. A smudged label (bad syntax) isn't an error at the warehouse; the courier simply can't read it.",
  ),
  visual: {
    spec: { kind: 'structjson', props: { preset: 'tags' } },
    caption: md(
      "Step through `json.Marshal` field by field: the `json` tag renames the key, `-` skips the field, `-,` produces a key that is literally `\"-\"`, `string` quotes the number, an untagged field keeps its Go name, and the unexported `age` is invisible to encoding/json. Switch to Unmarshal to see the same tags applied in reverse on a round trip.",
    ),
  },
  moreVisuals: [
    {
      spec: { kind: 'structjson', props: { preset: 'omit' } },
      caption: md(
        "`omitempty` vs `omitzero` (Go 1.24+): an empty non-nil slice is *empty* but not *zero*; a zero `time.Time` or struct is never *empty*, only *zero*. The output line is exactly what go1.27.5 prints.",
      ),
    },
  ],
  internals: md(
    "### Spec guarantees",
    "- A field declaration may be followed by an optional string literal **tag**, which becomes an attribute of every field in that declaration. Tags are made visible through reflection and are part of the type's identity (two struct types differing only in tags are different types, though convertible).\n- The spec gives tags no further meaning.",
    "### The conventional syntax (package reflect)",
    "- By convention a tag is a space-separated list of `key:\"value\"` pairs, with no space after the colon: `json:\"id\" db:\"user_id\"`. Use a raw string literal (backquotes).\n- `reflect.StructTag.Get(key)` returns the value for a key, or `\"\"`. `Lookup(key)` also reports whether the key was present.",
    "### encoding/json rules",
    "- Only **exported** fields are encoded or decoded. An unexported field is invisible to the package, whatever its tag says.\n- `json:\"name\"` sets the key. With no tag, the key is the field name.\n- `omitempty` omits the field if it is false, 0, a nil pointer or interface, or an empty array, slice, map or string. It does **not** treat structs (such as `time.Time`) as empty.\n- `omitzero` (**Go 1.24**) omits the field if it is the zero value of its type, or if it has an `IsZero() bool` method that returns true. This works for `time.Time` and structs.\n- `json:\"-\"` always skips the field. `json:\"-,\"` uses the literal key `\"-\"`.\n- `,string` encodes a number or bool as a JSON string (`\"42\"`).\n- When decoding, keys are matched to field names or tags **case-insensitively** by default.",
    "### Go 1.27 note",
    "In Go 1.27 `encoding/json` is backed by the new `encoding/json/v2` implementation. The release notes state that marshaling and unmarshaling behavior is preserved (error message text may differ). The new `encoding/json/v2` package is available with stricter defaults; this course uses the v1 API, which remains supported.",
  ),
  deepDive: md(
    "### Reading tags yourself",
    "Libraries read tags with reflection. You rarely need to, but it demystifies them:",
    fence(`f, _ := reflect.TypeFor[User]().FieldByName("Email")
fmt.Println(f.Tag.Get("json")) // email,omitempty
v, ok := f.Tag.Lookup("xml")   // "", false`),
    "### Recorded `go vet` output",
    "The `structtag` analyzer (part of `go vet`; not in the smaller set of checks `go test` runs automatically) catches malformed tags and some misuses. This was recorded with Go 1.27.5 on a file whose `Name` field had the tag `json: \"name\"` (space after the colon) and an unexported field with a json tag:",
    fence(`main.go:9:2: struct field tag \`json: "name"\` not compatible with reflect.StructTag.Get: bad syntax for struct tag value
main.go:11:2: struct field secret has json tag but is not exported`, 'text'),
    "### Several systems, one struct?",
    "One struct with `json`, `db` and `validate` tags is common and fine for simple services. When the API shape and the storage shape diverge, separate types for each layer, converted explicitly, are easier to evolve than ever-longer tags.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"encoding/json"
	"fmt"
	"reflect"
	"time"
)

type User struct {
	ID       int       \`json:"id"\`
	Name     string    \`json:"name"\`
	Email    string    \`json:"email,omitempty"\`
	Tags     []string  \`json:"tags,omitempty"\`
	Joined   time.Time \`json:"joined,omitempty"\`
	Seen     time.Time \`json:"seen,omitzero"\`
	Password string    \`json:"-"\`
	Count    int64     \`json:"count,string"\`
	internal string
	NoTag    bool
}

func main() {
	u := User{ID: 1, Name: "Ann", Password: "secret", Count: 42, internal: "x"}
	b, err := json.Marshal(u)
	fmt.Println(string(b), err)

	var back User
	in := \`{"ID":7,"NAME":"Bob","password":"p","count":"9","notag":true}\`
	err = json.Unmarshal([]byte(in), &back)
	fmt.Println(back.ID, back.Name, back.Password == "", back.Count, back.NoTag, err)

	f, _ := reflect.TypeFor[User]().FieldByName("Email")
	fmt.Println(f.Tag.Get("json"))
}`,
    expectedOutput: `{"id":1,"name":"Ann","joined":"0001-01-01T00:00:00Z","count":"42","NoTag":false} <nil>
7 Bob true 9 true <nil>
email,omitempty`,
  },
  walkthrough: [
    { lines: [10, 21], text: "Each tag is a raw string of `key:\"value\"` pairs. Options follow the name after commas; `json:\"-\"` skips a field; `internal` is unexported and has no tag; `NoTag` uses its field name." },
    { lines: [24, 26], text: "Marshal output: empty `Email` and nil `Tags` are omitted by `omitempty`. The zero `Joined` time is **not** (structs are never \"empty\"), but `Seen` is omitted by `omitzero`. `Password` and `internal` never appear. `Count` is a quoted string." },
    { lines: [28, 31], text: "Unmarshal matches keys case-insensitively (`\"ID\"` → `id`, `\"NAME\"` → `name`, `\"notag\"` → `NoTag`), parses `\"9\"` back into an `int64` because of `,string`, and ignores `password` because of `-`." },
    { lines: [33, 34], text: "Tags are ordinary strings stored in the type; `reflect` exposes them." },
  ],
  mistakes: [
    {
      title: 'Tagging an unexported field',
      wrong: `type Session struct {
	secret string \`json:"secret"\` // never encoded
}`,
      right: `type Session struct {
	Secret string \`json:"secret"\`
}`,
      explanation: md(
        "`encoding/json` can only see exported fields, so the tag has no effect and the key is silently missing. `go vet` reports it:",
        fence(`main.go:11:2: struct field secret has json tag but is not exported`, 'text'),
      ),
    },
    {
      title: 'A space after the colon',
      wrong: `Name string \`json: "name"\``,
      right: `Name string \`json:"name"\``,
      explanation: md(
        "The tag no longer parses, so `encoding/json` falls back to the field name `Name`. It compiles and runs; only vet notices:",
        fence(`main.go:9:2: struct field tag \`json: "name"\` not compatible with reflect.StructTag.Get: bad syntax for struct tag value`, 'text'),
      ),
    },
    {
      title: 'Expecting omitempty to drop a zero time.Time',
      wrong: `Deleted time.Time \`json:"deleted,omitempty"\`
// encodes "deleted":"0001-01-01T00:00:00Z"`,
      right: `Deleted time.Time \`json:"deleted,omitzero"\` // Go 1.24+
// or: Deleted *time.Time \`json:"deleted,omitempty"\``,
      explanation: "`omitempty` only knows about false, 0, nil and empty length; a struct is never empty. `omitzero` uses the zero value (or `IsZero()`), which is what you want for times and other structs.",
    },
    {
      title: 'Leaking secrets by forgetting json:"-"',
      wrong: `type Account struct {
	Email        string
	PasswordHash string // exported for the DB layer
}`,
      right: `type Account struct {
	Email        string \`json:"email"\`
	PasswordHash string \`json:"-"\`
}`,
      explanation: "Every exported field is encoded by default. If a struct is ever returned from an HTTP handler, sensitive exported fields go out with it. Mark them `json:\"-\"` (or use a separate response type).",
    },
  ],
  bestPractices: [
    "Always use backquoted tags in the exact `key:\"value\"` form, multiple keys separated by single spaces.",
    "Tag every field of types that cross a boundary (JSON, DB) so renaming a Go field doesn't silently change the wire format.",
    "Use `omitzero` (Go 1.24+) for structs and times; `omitempty` for strings, numbers, slices and maps.",
    "Exclude secrets with `json:\"-\"`, or better, encode a dedicated response type.",
    "Run `go vet` (and test JSON output) to catch malformed or ineffective tags.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'What JSON does this produce?',
      code: `package main

import (
	"encoding/json"
	"fmt"
)

type Item struct {
	SKU   string   \`json:"sku"\`
	Qty   int      \`json:"qty,omitempty"\`
	Price float64  \`json:"price"\`
	Notes []string \`json:"notes,omitempty"\`
	cost  float64
	Hide  bool \`json:"-"\`
	Dash  int  \`json:"-,"\`
}

func main() {
	b, _ := json.Marshal(Item{SKU: "a1", Price: 2.5, Notes: []string{}, cost: 1, Hide: true, Dash: 3})
	fmt.Println(string(b))
}`,
      answer: '{"sku":"a1","price":2.5,"-":3}',
      explanation: "`Qty` is 0 and `Notes` is an empty (non-nil) slice, both omitted by `omitempty` (it checks length, not nil-ness). `cost` is unexported. `Hide` is skipped by `-`; `Dash` uses the literal key `\"-\"` because of `-,`.",
    },
    {
      kind: 'mcq',
      prompt: 'Why does `json.Marshal` ignore a field declared as `password string` with the tag `json:"password"`?',
      options: [
        'The tag syntax is wrong',
        'The field is unexported, so encoding/json cannot access it',
        'Strings named password are filtered for security',
        'Tags only apply to Unmarshal',
      ],
      answer: 1,
      explanation: "Reflection in another package cannot read unexported fields. Export it (`Password`) if it should be encoded, though for a password you probably want the opposite.",
    },
    {
      kind: 'findbug',
      prompt: 'The API expects `{"user_id":1,"name":"ann"}` but receives `{"UserID":1,"name":"ann"}`. Click the faulty line.',
      code: `type Payload struct {
	UserID int    \`json:"user_id" \`
	Name   string \`json:"name"\`
}

type Payload2 struct {
	UserID int    \`json:user_id\`
	Name   string \`json:"name"\`
}`,
      bugLines: [7],
      explanation: "In `Payload2` the value is not quoted (`json:user_id`), so the tag doesn't parse and the field name is used. (The trailing space inside the first tag is harmless.) `go vet` flags line 7.",
    },
    {
      kind: 'mcq',
      prompt: 'Which tag omits a zero `time.Time` field from the output?',
      options: ['`json:"t,omitempty"`', '`json:"t,omitzero"`', '`json:"t,string"`', '`json:"-,"`'],
      answer: 1,
      explanation: "`omitzero` (Go 1.24) omits zero values of any type and honors `IsZero()`; `time.Time` has one. `omitempty` never considers a struct empty.",
    },
  ],
  exercises: [
    {
      id: 'l2-struct-tags-ex1',
      title: 'Match the wire format',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Add struct tags to `Product` (don't change `main` or the field names) so the program prints exactly:",
        fence(`{"id":7,"name":"Pen","price_cents":150,"tags":["office"]}
{"id":8,"name":"Ink","price_cents":900,"discount_pct":10}`, 'text'),
        "Rules: `Discount` is omitted when 0, `Tags` is omitted when empty, and `Supplier` must never appear.",
      ),
      starter: `package main

import (
	"encoding/json"
	"fmt"
)

type Product struct {
	ID       int
	Name     string
	Price    int
	Discount int
	Tags     []string
	Supplier string
}

func main() {
	ps := []Product{
		{ID: 7, Name: "Pen", Price: 150, Tags: []string{"office"}, Supplier: "acme"},
		{ID: 8, Name: "Ink", Price: 900, Discount: 10, Supplier: "acme"},
	}
	for _, p := range ps {
		b, err := json.Marshal(p)
		if err != nil {
			fmt.Println(err)
			return
		}
		fmt.Println(string(b))
	}
}`,
      solution: `package main

import (
	"encoding/json"
	"fmt"
)

type Product struct {
	ID       int      \`json:"id"\`
	Name     string   \`json:"name"\`
	Price    int      \`json:"price_cents"\`
	Discount int      \`json:"discount_pct,omitempty"\`
	Tags     []string \`json:"tags,omitempty"\`
	Supplier string   \`json:"-"\`
}

func main() {
	ps := []Product{
		{ID: 7, Name: "Pen", Price: 150, Tags: []string{"office"}, Supplier: "acme"},
		{ID: 8, Name: "Ink", Price: 900, Discount: 10, Supplier: "acme"},
	}
	for _, p := range ps {
		b, err := json.Marshal(p)
		if err != nil {
			fmt.Println(err)
			return
		}
		fmt.Println(string(b))
	}
}`,
      hints: [
        "Each field gets a backquoted tag such as `json:\"id\"`.",
        "Rename `Price` to `price_cents` and `Discount` to `discount_pct`, and add `,omitempty` where a field may be absent.",
        "`Supplier` needs the tag `json:\"-\"`. Field order in the output follows declaration order.",
      ],
      check: { type: 'output', expected: `{"id":7,"name":"Pen","price_cents":150,"tags":["office"]}
{"id":8,"name":"Ink","price_cents":900,"discount_pct":10}` },
      expectedOutputDescription: 'Prints the two JSON lines exactly.',
    },
  ],
  summary: [
    'A struct tag is a string attached to a field; the compiler keeps it, packages read it via reflection.',
    'Use the `key:"value"` convention with no spaces after colons; `go vet` checks the syntax.',
    'json options: name, `omitempty`, `omitzero` (Go 1.24, works for structs/time), `-`, `-,` and `string`.',
    'Unexported fields are never marshaled; decoding matches keys case-insensitively.',
    'Go 1.27 backs encoding/json with the v2 implementation while preserving its behavior.',
  ],
  furtherReading: [
    { title: 'Language spec: Struct types (tags)', url: 'https://go.dev/ref/spec#Struct_types', kind: 'spec' },
    { title: 'encoding/json: Marshal (tag options)', url: 'https://pkg.go.dev/encoding/json#Marshal', kind: 'package' },
    { title: 'reflect.StructTag', url: 'https://pkg.go.dev/reflect#StructTag', kind: 'package' },
    { title: 'JSON and Go', url: 'https://go.dev/blog/json', kind: 'blog' },
    { title: 'go vet structtag analyzer', url: 'https://pkg.go.dev/golang.org/x/tools/go/analysis/passes/structtag', kind: 'package' },
  ],
  thinking: {
    model:
      'A struct tag is a note to a library, not to the compiler. The compiler keeps it and checks nothing, so treat tags like strings in a config file: typos fail silently, and the only safety nets are `go vet` and a test that round-trips the data.',
    questions: [
      'Which package will read this tag, and what options does it actually support?',
      'Is the field exported? If not, no tag will make it appear.',
      'What should happen to zero values: always sent, `omitempty`, or `omitzero`?',
      'Does this struct carry anything secret that must never be serialized?',
      'Is this struct the wire format itself, or an internal type that just happens to be marshaled?',
    ],
    approach: [
      'Decide the wire name and casing for each field and write `json:"name"` with no spaces.',
      'For each field, pick the zero-value policy: always, `omitempty` (empty values), or `omitzero` (zero values, including structs and `time.Time`).',
      'Mark secrets and internal-only fields `json:"-"`, or better, keep them out of the wire struct entirely.',
      'Run `go vet` to catch malformed tags.',
      'Write a test that marshals a value and compares the JSON, plus one that decodes sample input.',
    ],
    rulesOfThumb: [
      'Use a separate request or response struct for the API instead of tagging your domain or database model; it stops accidental leaks.',
      'A field that does not show up in the output is usually unexported or has a malformed tag.',
      '`omitempty` does not drop zero structs such as `time.Time`; use `omitzero` or a pointer.',
      'Decoding matches keys case-insensitively, so do not rely on casing to keep fields apart.',
    ],
    misconceptions: [
      {
        myth: 'The compiler checks struct tags.',
        reality: 'It stores them as plain strings. Bad syntax compiles fine; only `go vet` and the reading package notice.',
      },
      {
        myth: 'Adding a json tag to an unexported field makes it serialize.',
        reality: 'Reflection-based encoders skip unexported fields regardless of tags.',
      },
    ],
    models: ['boundaries-and-contracts', 'think-like-an-attacker'],
  },
}
