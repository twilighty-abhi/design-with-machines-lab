import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l3a.ts'

export const lesson: Lesson = {
  id: 'l3-json-v2',
  moduleId: 'l3-m07-json',
  title: 'encoding/json/v2',
  minutes: 10,
  glossary: ['json-v2', 'json-marshal', 'omitzero', 'struct-tag', 'utf-8'],
  objectives: [
    'Describe the split between encoding/json/v2 (semantics) and encoding/json/jsontext (syntax)',
    'List the stricter v2 defaults: case-sensitive names, duplicate-name and invalid-UTF-8 errors, nil slices as []',
    'Configure behavior with Options such as RejectUnknownMembers, Deterministic and jsontext.Multiline',
    'Decide when to stay on v1, adopt v2, or mix them with DefaultOptionsV1',
  ],
  skills: ['backend'],
  intro: md(
    "Go 1.27 ships two new packages as generally available: **`encoding/json/v2`** and **`encoding/json/jsontext`**. They first appeared as an experiment behind `GOEXPERIMENT=jsonv2` in Go 1.25; v1's quirks, such as case-insensitive matching, silently accepted duplicate keys and `null` for nil slices, couldn't be fixed without breaking existing programs, so the fixes went into a new major version of the package.",
    "The API keeps the familiar shape: `json.Marshal(v, opts...)` and `json.Unmarshal(data, &v, opts...)`, plus `MarshalWrite(w, v, ...)` and `UnmarshalRead(r, &v, ...)` for streams. The difference is the trailing **variadic `Options`**: behavior is configured per call instead of through methods on an Encoder/Decoder.",
    "You do not have to migrate. In Go 1.27 the v1 package itself is **implemented on top of v2** with options that keep v1 behavior. Unmarshaling got significantly faster for everyone, and v1 code keeps working, though the exact text of some error messages differs.",
  ),
  analogy: md(
    "v1 is a forgiving clerk who fixes typos for you, accepts a form with the same box filled in twice (keeping the last one), and writes \"none\" for an empty list. v2 is an auditor: exact spelling, one value per box, an empty list is an empty list. Both read the same forms; you choose who gets the job, and you can tell the auditor to behave like the clerk with options.",
  ),
  internals: md(
    "### Two layers",
    "- **`encoding/json/jsontext`** is syntax only: an `Encoder` and `Decoder` that read and write a stream of `Token`s and `Value`s and keep a state machine so the result is always valid JSON. `jsontext.Value` has methods such as `Indent`, `Compact` and `IsValid`.\n- **`encoding/json/v2`** is semantics: mapping Go types to JSON. `MarshalEncode` and `UnmarshalDecode` connect it to a `jsontext.Encoder`/`Decoder`.",
    "### Default differences from v1 (documented in the v1 package)",
    "- Names match **case-sensitively** (`MatchCaseInsensitiveNames(true)` or the `case:ignore` tag option to relax).\n- Duplicate member names are an **error** (`jsontext.AllowDuplicateNames(true)` to allow).\n- Invalid UTF-8 is an **error**, not silently replaced (`jsontext.AllowInvalidUTF8(true)`).\n- A nil slice/map marshals as `[]`/`{}`, not `null` (`FormatNilSliceAsNull`, `FormatNilMapAsNull`).\n- `omitempty` means \"omit if it would encode as `null`, `\"\"`, `{}` or `[]`\", so a zero `int` is **not** omitted; use `omitzero` for that.\n- No HTML escaping of `<`, `>`, `&` (`jsontext.EscapeForHTML(true)`).\n- Map keys are written in **unspecified order** unless you pass `Deterministic(true)`.\n- `time.Duration` has no default representation and is an error.\n- `UnmarshalRead` consumes the **whole** reader: trailing data after the value is an error.\n- Unknown members are still ignored by default in both; `RejectUnknownMembers(true)` rejects them.",
    "### Implementation detail",
    "Options are values, combined left to right; later options win, and struct tag options take precedence over caller options. `jsonv1.DefaultOptionsV1()` (in the v1 package) is the full set of options that reproduces v1, which is exactly what v1's `Marshal` passes to the v2 engine. Setting `GOEXPERIMENT=nojsonv2` at build time restores the old v1 implementation; the release notes say that opt-out will be removed in a future release.",
  ),
  deepDive: md(
    "### Caller-defined marshalers",
    "v2 lets the **caller**, not just the type author, override the encoding of any type, including types from other packages:",
    fence(`type Temp float64

m := json.MarshalFunc(func(t Temp) ([]byte, error) {
	return []byte(fmt.Sprintf(\`"%.1fC"\`, float64(t))), nil
})
b, _ := json.Marshal(map[string]Temp{"x": 21.5}, json.WithMarshalers(m))
// {"x":"21.5C"}`),
    "Types can also implement `MarshalerTo` / `UnmarshalerFrom` (methods `MarshalJSONTo(*jsontext.Encoder) error` and `UnmarshalJSONFrom(*jsontext.Decoder) error`), which stream through the encoder instead of allocating a `[]byte`.",
    "### Gradual migration",
    "Because the option sets compose, you can move one call site at a time: `json.Marshal(v, jsonv1.DefaultOptionsV1())` is v2's API with v1's behavior; then remove individual legacy behaviors until you are on pure v2 defaults.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	jsonv1 "encoding/json"
	"encoding/json/jsontext"
	"encoding/json/v2"
	"fmt"
	"os"
	"strings"
)

type User struct {
	Name  string   \`json:"name"\`
	Age   int      \`json:"age,omitzero"\`
	Roles []string \`json:"roles"\`
	Bio   string   \`json:"bio,omitempty"\`
}

func main() {
	u := User{Name: "Ada <admin>"}
	b1, _ := jsonv1.Marshal(u)
	b2, _ := json.Marshal(u)
	fmt.Println("v1:", string(b1))
	fmt.Println("v2:", string(b2))

	in := []byte(\`{"NAME":"Grace"}\`)
	var a, b User
	jsonv1.Unmarshal(in, &a)
	json.Unmarshal(in, &b)
	fmt.Printf("v1 %q, v2 %q\\n", a.Name, b.Name)

	dup := []byte(\`{"name":"a","name":"b"}\`)
	fmt.Println("v1:", jsonv1.Unmarshal(dup, &a))
	fmt.Println("v2:", json.Unmarshal(dup, &b))

	err := json.UnmarshalRead(strings.NewReader(\`{"name":"Ada","admin":true}\`), &b,
		json.RejectUnknownMembers(true))
	fmt.Println("strict:", err)

	scores := map[string]int{"bob": 2, "ada": 1}
	if err := json.MarshalWrite(os.Stdout, scores, json.Deterministic(true), jsontext.Multiline(true)); err != nil {
		fmt.Println(err)
	}
	fmt.Println()

	legacy, _ := json.Marshal(u, jsonv1.DefaultOptionsV1())
	fmt.Println("v2 API, v1 options:", string(legacy))
}`,
    expectedOutput: `v1: {"name":"Ada \\u003cadmin\\u003e","roles":null}
v2: {"name":"Ada <admin>","roles":[]}
v1 "Grace", v2 ""
v1: <nil>
v2: jsontext: duplicate object member name "name"
strict: json: cannot unmarshal JSON string into Go main.User: unknown object member name "admin"
{
	"ada": 1,
	"bob": 2
}
v2 API, v1 options: {"name":"Ada \\u003cadmin\\u003e","roles":null}`,
  },
  walkthrough: [
    { lines: [3, 10], text: "The v2 package is also named `json`, so in a file using both, alias the v1 import (`jsonv1`) or the v2 one (`jsonv2`)." },
    { lines: [12, 17], text: "`omitzero` behaves the same in both versions, so `Age` is omitted. `Roles` is a nil slice and `Bio` is empty." },
    { lines: [19, 24], text: "v1 escapes `<` and `>` and writes the nil slice as `null`. v2 writes the string as-is and the nil slice as `[]`." },
    { lines: [26, 30], text: "`NAME` fills `Name` in v1 (case-insensitive), but v2 matches names exactly, treats `NAME` as an unknown member and ignores it." },
    { lines: [32, 34], text: "A duplicate `name` is accepted by v1 (last one wins) and rejected by v2 with a syntax error from `jsontext`." },
    { lines: [36, 38], text: "`UnmarshalRead` decodes straight from a reader. `RejectUnknownMembers(true)` is v2's equivalent of `Decoder.DisallowUnknownFields`." },
    { lines: [40, 44], text: "v2 doesn't sort map keys by default. `Deterministic(true)` makes the output stable and `jsontext.Multiline(true)` pretty-prints." },
    { lines: [46, 47], text: "Passing `jsonv1.DefaultOptionsV1()` to the v2 `Marshal` reproduces v1 output exactly." },
  ],
  mistakes: [
    {
      title: 'Assuming v2 sorts map keys',
      wrong: `b, _ := jsonv2.Marshal(map[string]int{"b": 2, "a": 1})
// compared byte-for-byte in a test or used as a cache key`,
      right: `b, _ := jsonv2.Marshal(m, jsonv2.Deterministic(true))`,
      explanation: "v1 always sorted map keys; v2 writes them in unspecified order. Tests that compare output strings, signatures, or cache keys built from JSON become flaky. Pass `Deterministic(true)` when you need stable bytes.",
    },
    {
      title: 'Using omitempty for zero numbers under v2',
      wrong: `type T struct {
	N int \`json:"n,omitempty"\`
}
// v2: {"n":0}`,
      right: `type T struct {
	N int \`json:"n,omitzero"\`
}
// v1 and v2: {}`,
      explanation: "In v2, `omitempty` asks \"would this encode as an empty JSON value?\" and `0` is not empty JSON. `omitzero` means \"is this the Go zero value?\" and behaves identically in v1 and v2, so it's the portable choice for numbers, bools and structs.",
    },
    {
      title: 'Switching imports and expecting identical behavior',
      wrong: `// was: import "encoding/json"
import "encoding/json/v2"

json.Unmarshal(body, &req) // clients sending "UserID" for "userId" now silently lose data`,
      right: `import jsonv2 "encoding/json/v2"

jsonv2.Unmarshal(body, &req, jsonv2.MatchCaseInsensitiveNames(true))
// or tag the field: \`json:"userId,case:ignore"\``,
      explanation: "Because unknown members are still ignored by default, the stricter case matching doesn't fail; it just leaves fields empty. Audit inputs and either keep v1 semantics with options or add `RejectUnknownMembers(true)` so mismatches surface as errors.",
    },
  ],
  bestPractices: [
    "Existing v1 code needs no change; adopt v2 for new code or when you want strict input handling.",
    "Use `omitzero` instead of `omitempty` for numbers, bools and structs; it behaves the same in both versions.",
    "Pass `Deterministic(true)` whenever JSON bytes are compared, hashed or golden-tested.",
    "Migrate call sites gradually with `jsonv1.DefaultOptionsV1()` and remove legacy behaviors one at a time.",
    "Match errors with `errors.As` (e.g. `*json.SemanticError`, `*jsontext.SyntacticError`), never by message text.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'Using `encoding/json/v2`, what does this print?',
      code: `package main

import (
	"encoding/json/v2"
	"fmt"
)

type T struct {
	N    int      \`json:"n,omitempty"\`
	Z    int      \`json:"z,omitzero"\`
	List []string \`json:"list"\`
}

func main() {
	b, err := json.Marshal(T{})
	fmt.Println(string(b), err)
}`,
      answer: `{"n":0,"list":[]} <nil>`,
      explanation: "In v2, `omitempty` omits only values that encode as empty JSON (`null`, `\"\"`, `{}`, `[]`), so `0` is kept. `omitzero` drops the zero `int`. A nil slice encodes as `[]`.",
    },
    {
      kind: 'mcq',
      prompt: 'Which statement about Go 1.27\'s `encoding/json` (v1) package is true?',
      options: [
        'It is deprecated and will be removed in Go 1.28',
        'It is now implemented on top of v2, preserving v1 behavior',
        'It now rejects duplicate member names',
        'It now matches field names case-sensitively',
      ],
      answer: 1,
      explanation: "v1 is backed by the v2 implementation with options that reproduce v1 semantics. Behavior is preserved (only error message text may differ) and v1 remains supported.",
    },
    {
      kind: 'mcq',
      prompt: 'You decode `{"id":1,"id":2}` with `jsonv2.Unmarshal`. What happens by default?',
      options: ['ID is 1', 'ID is 2', 'An error about a duplicate member name', 'A panic'],
      answer: 2,
      explanation: "v2 rejects duplicate names (`jsontext: duplicate object member name \"id\"`). Pass `jsontext.AllowDuplicateNames(true)` to accept them.",
    },
    {
      kind: 'findbug',
      prompt: 'This golden test passes sometimes and fails sometimes after moving to v2. Click the cause.',
      code: `func TestEncode(t *testing.T) {
	m := map[string]int{"a": 1, "b": 2, "c": 3}
	got, err := jsonv2.Marshal(m)
	if err != nil {
		t.Fatal(err)
	}
	if string(got) != \`{"a":1,"b":2,"c":3}\` {
		t.Fatalf("got %s", got)
	}
}`,
      bugLines: [3],
      explanation: "v2 writes map members in unspecified order. Add `jsonv2.Deterministic(true)` to the `Marshal` call.",
    },
  ],
  exercises: [
    {
      id: 'l3-json-v2-ex1',
      title: 'Migrate a config loader to v2',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "The starter loads a service config with v1. Migrate `DecodeConfig` and `EncodeConfig` to `encoding/json/v2` so that:",
        "- `DecodeConfig` reads **exactly one** value from the reader and rejects unknown members, duplicate names, wrongly-cased names, trailing values and invalid UTF-8.\n- `EncodeConfig` writes compact JSON with map keys in **sorted** order and no trailing newline, and a nil `Tags` slice as `[]`.",
        "Hint: most of this is v2's default behavior. You need two options in total.",
      ),
      starter: `package main

import (
	"encoding/json"
	"fmt"
	"io"
	"os"
	"strings"
)

type Config struct {
	Name   string            \`json:"name"\`
	Port   int               \`json:"port"\`
	Labels map[string]string \`json:"labels"\`
	Tags   []string          \`json:"tags"\`
}

// DecodeConfig reads exactly one strict JSON config from r.
// TODO: migrate to encoding/json/v2 and reject unknown members.
func DecodeConfig(r io.Reader) (Config, error) {
	data, err := io.ReadAll(r)
	if err != nil {
		return Config{}, err
	}
	var c Config
	err = json.Unmarshal(data, &c)
	return c, err
}

// EncodeConfig writes c as compact JSON with map keys in sorted order.
// TODO: migrate to encoding/json/v2.
func EncodeConfig(w io.Writer, c Config) error {
	return json.NewEncoder(w).Encode(c)
}

func main() {
	c, err := DecodeConfig(strings.NewReader(\`{"name":"api","port":8080,"labels":{"team":"core","env":"prod"}}\`))
	if err != nil {
		fmt.Println("error:", err)
		return
	}
	if err := EncodeConfig(os.Stdout, c); err != nil {
		fmt.Println("error:", err)
	}
	fmt.Println()
}`,
      solution: `package main

import (
	"encoding/json/v2"
	"fmt"
	"io"
	"os"
	"strings"
)

type Config struct {
	Name   string            \`json:"name"\`
	Port   int               \`json:"port"\`
	Labels map[string]string \`json:"labels"\`
	Tags   []string          \`json:"tags"\`
}

// DecodeConfig reads exactly one strict JSON config from r.
func DecodeConfig(r io.Reader) (Config, error) {
	var c Config
	if err := json.UnmarshalRead(r, &c, json.RejectUnknownMembers(true)); err != nil {
		return Config{}, err
	}
	return c, nil
}

// EncodeConfig writes c as compact JSON with map keys in sorted order.
func EncodeConfig(w io.Writer, c Config) error {
	return json.MarshalWrite(w, c, json.Deterministic(true))
}

func main() {
	c, err := DecodeConfig(strings.NewReader(\`{"name":"api","port":8080,"labels":{"team":"core","env":"prod"}}\`))
	if err != nil {
		fmt.Println("error:", err)
		return
	}
	if err := EncodeConfig(os.Stdout, c); err != nil {
		fmt.Println("error:", err)
	}
	fmt.Println()
}`,
      hints: [
        "Replace the import with `\"encoding/json/v2\"` (its package name is still `json`).",
        "`json.UnmarshalRead(r, &c, json.RejectUnknownMembers(true))` reads the whole reader and is strict about duplicates, case, trailing data and UTF-8 by default.",
        "`json.MarshalWrite(w, c, json.Deterministic(true))` writes no newline, encodes nil slices as `[]`, and sorts map keys.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"bytes"
	"strings"
	"testing"
)

func TestDecodeStrict(t *testing.T) {
	c, err := DecodeConfig(strings.NewReader(\`{"name":"api","port":8080,"labels":{"env":"prod"}}\`))
	if err != nil || c.Name != "api" || c.Port != 8080 || c.Labels["env"] != "prod" {
		t.Fatalf("valid config: got %+v, %v", c, err)
	}
	bad := map[string]string{
		"unknown member": \`{"name":"api","prot":8080}\`,
		"duplicate name": \`{"name":"api","name":"web"}\`,
		"wrong case":     \`{"Name":"api"}\`,
		"trailing value": \`{"name":"api"} {"name":"web"}\`,
		"invalid UTF-8":  "{\\"name\\":\\"\\xff\\"}",
	}
	for what, in := range bad {
		if _, err := DecodeConfig(strings.NewReader(in)); err == nil {
			t.Errorf("%s: want an error for %q", what, in)
		}
	}
}

func TestEncode(t *testing.T) {
	var buf bytes.Buffer
	c := Config{Name: "api", Port: 80, Labels: map[string]string{"team": "core", "env": "prod", "app": "x"}}
	for i := 0; i < 20; i++ {
		buf.Reset()
		if err := EncodeConfig(&buf, c); err != nil {
			t.Fatal(err)
		}
		want := \`{"name":"api","port":80,"labels":{"app":"x","env":"prod","team":"core"},"tags":[]}\`
		if buf.String() != want {
			t.Fatalf("EncodeConfig:\\n got %q\\nwant %q", buf.String(), want)
		}
	}
}` },
      expectedOutputDescription: '`TestDecodeStrict` and `TestEncode` pass.',
    },
  ],
  summary: [
    'Go 1.27 adds encoding/json/v2 (semantics) and encoding/json/jsontext (syntax) as stable packages.',
    'v2 functions take variadic Options; MarshalWrite and UnmarshalRead work on streams.',
    'Stricter defaults: case-sensitive names, duplicate names and invalid UTF-8 are errors, nil slices/maps are [] and {}, no HTML escaping, unsorted maps.',
    'v1 now runs on v2 with legacy options; migration is optional and can be gradual with DefaultOptionsV1.',
    'Prefer omitzero (same in both versions) and Deterministic(true) when bytes must be stable.',
  ],
  furtherReading: [
    { title: 'Package encoding/json/v2', url: 'https://pkg.go.dev/encoding/json/v2', kind: 'package' },
    { title: 'Package encoding/json/jsontext', url: 'https://pkg.go.dev/encoding/json/jsontext', kind: 'package' },
    { title: 'The Go Blog: A new experimental Go API for JSON', url: 'https://go.dev/blog/jsonv2-exp', kind: 'blog', note: 'Written for the Go 1.25 experiment; the API was revised before going GA in 1.27.' },
    { title: 'Go 1.27 release notes', url: 'https://go.dev/doc/go1.27', kind: 'official' },
    { title: 'Proposal: encoding/json/v2 (golang/go#71497)', url: 'https://github.com/golang/go/issues/71497', kind: 'repo' },
  ],
  thinking: {
    model: md(
      'v1 and v2 read the same JSON grammar but differ in policy: v1 forgives (case-insensitive names, duplicate keys, `null` for nil slices), v2 refuses by default and lets you opt back in per call with Options. Choosing between them is choosing where surprises surface: quietly in production data, or loudly as errors.',
    ),
    questions: [
      'Who produces the JSON I read, and do they rely on v1 leniency (odd casing, duplicate keys)?',
      'Who consumes the JSON I write, and will they notice nil slices becoming `[]` or map keys no longer sorted?',
      'Do I need byte-stable output (hashes, signatures, golden tests)?',
      'Can I change one boundary at a time, with v1 options keeping the rest identical?',
    ],
    approach: [
      'Inventory the boundaries: every Marshal, Unmarshal, Decoder and Encoder, and who is on the other side.',
      'Add golden tests that capture the current bytes and decoded values before changing anything.',
      'Move one boundary to v2, starting from `DefaultOptionsV1` if needed, then drop legacy options one at a time while watching the golden tests.',
      'Make intent explicit: `RejectUnknownMembers` for strict inputs, `Deterministic` for stable output, `omitzero` where you meant "leave out zero".',
    ],
    rulesOfThumb: [
      'New code with no compatibility baggage: the v2 defaults catch more mistakes. Existing public APIs: migrate behind golden tests, never by a bare import swap.',
      'When bytes must be stable, ask for it explicitly rather than relying on whichever version happens to sort.',
    ],
    misconceptions: [
      {
        myth: 'Changing the import to `encoding/json/v2` is a drop-in upgrade.',
        reality: 'The defaults differ (case sensitivity, nil slices, duplicate names, HTML escaping, map order), so the same code can produce and accept different JSON.',
      },
    ],
    models: ['change-one-thing', 'reversible-decisions'],
  },
}
