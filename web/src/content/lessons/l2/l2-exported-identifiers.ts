import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md.ts'

export const lesson: Lesson = {
  id: 'l2-exported-identifiers',
  moduleId: 'l2-m15-exported-identifiers',
  title: 'Exported and unexported identifiers',
  minutes: 10,
  glossary: ['exported-identifier', 'package', 'struct-tag', 'json-marshal', 'doc-comment'],
  objectives: [
    'Apply the capitalization rule to types, functions, variables, constants, struct fields and methods',
    'Explain that visibility is per package, not per type or per file',
    'Predict how unexported struct fields behave with reflection-based packages like encoding/json',
    'Use unexported types with exported constructors, and write doc comments for exported names',
  ],
  skills: ['fundamentals'],
  intro: md(
    "Go has no `public`, `private` or `protected` keywords. Visibility is decided by **the first character of the name**: if it is an upper-case letter, the identifier is **exported** and other packages can use it (`strings.Builder`, `http.Get`); otherwise it is **unexported** and only code in the same package can see it (`strings.indexFunc`).",
    "The rule applies uniformly to everything declared at package level (types, functions, variables, constants) and also to **struct fields** and **methods**. The boundary is the **package**: all files in a package can see each other's unexported names, and there is nothing like \"private to this type\". The payoff is that you can tell at a glance, at every use site, whether a name is part of a package's public API.",
  ),
  analogy: md(
    "A package is a shop. Capitalized names are the goods on the shelves in the front room: any customer (importing package) can pick them up. Lower-case names are the stock room: all staff (files in the package) walk in freely, customers never do. There's no lock on individual drawers inside the stock room, and staff from a different shop count as customers, however friendly.",
  ),
  visual: {
    spec: { kind: 'visibility', props: { preset: 'exported' } },
    caption: md(
      "Step through references from `cmd/shop` into package `cart`. The first letter decides: `New`, `Items` and `Total` are exported; `discount`, `applyDiscount` and `maxItems` are not, and the compiler errors shown are the real go1.27.5 messages. The last step shows that inside `cart` itself every name is visible. Switch the \"you are writing code in\" package to explore freely.",
    ),
  },
  internals: md(
    "### Spec guarantees",
    "- An identifier is **exported** if its first character is a Unicode upper-case letter (category Lu) **and** it is declared in the package block, or it is a field name or method name. All other identifiers are unexported.\n- Unexported identifiers can be used only inside the package that declares them; referring to one from another package is a compile error.\n- Letters without case (Chinese, Japanese, …) are not upper case, so `日本` is unexported; prefix such names with an upper-case Latin letter to export them. A leading `_` is also unexported.\n- Local variables, parameters and labels are never exported, whatever their case.",
    "### What \"unexported\" does *not* prevent",
    "- An exported function may return a value of an **unexported type**. Callers can use the value, call its exported methods and pass it on; they just can't name the type (so they can't declare a variable of it with `var` or write a composite literal of it).\n- Unexported fields still take up space and are still **copied** when the struct is copied. `fmt` prints them (`%+v`), because it uses reflection to read them.\n- Reflection can *read* unexported fields but can't *set* them, and `encoding/json`, `encoding/xml` and similar packages **ignore** unexported fields entirely: they are not marshalled and not filled when decoding.",
    "### gc implementation detail",
    "Export status is recorded in a package's export data, and the type checker enforces it when compiling the importing package; there's no run-time check. Unexported names of different packages never clash, because the compiler qualifies every symbol with its package path internally.",
  ),
  deepDive: md(
    "### Unexported type, exported constructor",
    fence(`package counter

type counter struct{ n int } // callers can't build one directly

// New returns a counter starting at zero.
func New() *counter { return &counter{} }

// Inc increments the counter.
func (c *counter) Inc() { c.n++ }`),
    "`c := counter.New(); c.Inc()` works from other packages. This guarantees every value went through `New`. Most style guides prefer the other variant, though: **export the type, unexport its fields**, so callers can name it in their own declarations and docs show it. Reach for an unexported type only when an exported type would invite misuse.",
    "### Doc comments",
    "Every exported name should have a **doc comment**: a `//` comment directly above the declaration that starts with the name, as a full sentence. `go doc` and pkg.go.dev render these, and linters flag missing ones.",
    fence(`// Parse parses a raw URL into a URL structure.
//
// The url may be relative (a path, without a host) or absolute.
func Parse(rawURL string) (*URL, error)`),
    "A comment directly before the `package` clause is the package's doc (`// Package url parses URLs ...`).",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"encoding/json"
	"fmt"
	"go/token"
)

type User struct {
	Name     string
	Email    string
	password string
}

func main() {
	u := User{Name: "Ana", Email: "ana@example.com", password: "s3cret"}

	b, err := json.Marshal(u)
	fmt.Println(string(b), err)

	var back User
	err = json.Unmarshal([]byte(\`{"Name":"Bo","password":"x"}\`), &back)
	fmt.Printf("%+v %v\\n", back, err)

	for _, name := range []string{"Name", "password", "Ärger", "日本", "_Hidden"} {
		fmt.Println(name, token.IsExported(name))
	}
}`,
    expectedOutput: `{"Name":"Ana","Email":"ana@example.com"} <nil>
{Name:Bo Email: password:} <nil>
Name true
password false
Ärger true
日本 false
_Hidden false`,
  },
  walkthrough: [
    { lines: [9, 13], text: "`Name` and `Email` are exported fields; `password` is unexported. Inside package `main` all three are usable, since visibility is per package." },
    { lines: [16, 19], text: "`encoding/json` is **another package**, so it only sees the exported fields. `password` silently disappears from the output. That's usually what you want for secrets, and a frequent surprise for everything else." },
    { lines: [21, 23], text: "Decoding ignores unexported fields too: the `\"password\"` key is dropped even though it matches the field name. JSON key matching is case-insensitive, but only exported fields are candidates." },
    { lines: [25, 27], text: "`go/token.IsExported` applies the spec rule. `Ärger` starts with an upper-case Unicode letter and is exported; `日本` has no case and `_Hidden` starts with an underscore, so neither is." },
  ],
  mistakes: [
    {
      title: 'Lower-case struct fields in a type meant for JSON',
      wrong: `type User struct {
	Name     string \`json:"name"\`
	password string \`json:"password"\`
}`,
      right: `type User struct {
	Name     string \`json:"name"\`
	Password string \`json:"password"\`
}`,
      explanation: md(
        "The program compiles and `password` is just missing from the output. `go vet` spots the contradiction between the tag and the field name:",
        fence(`main.go:10:2: struct field password has json tag but is not exported`, 'text'),
        "Export the field (keep the JSON key lower-case with the tag), or remove the tag if leaving it out is intentional.",
      ),
    },
    {
      title: 'Reaching into another package\'s unexported names',
      wrong: `var b strings.Builder
b.addr = nil

p := fmt.newPrinter()`,
      right: `var b strings.Builder
b.Reset() // use the exported API`,
      explanation: md(
        "The compiler enforces the boundary for fields, methods and package-level names alike:",
        fence(`./main.go:7:4: b.addr undefined (cannot refer to unexported field addr)
./main.go:9:11: undefined: fmt.newPrinter`, 'text'),
        "If you need something a package doesn't export, look for an exported function that does the job, or ask whether the package should export it.",
      ),
    },
    {
      title: 'Exporting everything "just in case"',
      wrong: `type Cache struct {
	Items map[string]Entry
	Mu    sync.Mutex
}`,
      right: `type Cache struct {
	mu    sync.Mutex
	items map[string]Entry
}

func (c *Cache) Get(key string) (Entry, bool) { ... }`,
      explanation: "Every exported name is a promise to callers: they can depend on it, so you can't change it without breaking them. Exported `Items` and `Mu` let callers bypass the locking entirely. Start unexported and export only what callers need.",
    },
  ],
  bestPractices: [
    "Default to unexported; export a name only when another package needs it.",
    "Export types and keep their fields unexported when invariants must hold; offer a constructor (`NewX`) and methods.",
    "For data-transfer structs (JSON, database rows), export the fields and use tags for the wire names.",
    "Write a doc comment, starting with the name, for every exported identifier.",
    "Don't use a leading underscore or non-Latin first letter to fake privacy; just use a lower-case name.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'Which of these, declared in package `shop`, can be used from package `main` as `shop.X`?',
      options: ['`func newCart() *Cart`', '`var DefaultTax = 0.2`', '`const _Max = 10`', '`type item struct{}`'],
      answer: 1,
      explanation: "Only names starting with an upper-case letter are exported. `DefaultTax` qualifies; `newCart`, `_Max` and `item` don't.",
    },
    {
      kind: 'predict',
      prompt: 'One exported field, one unexported field. What does this print?',
      code: `package main

import (
	"encoding/json"
	"fmt"
)

type Point struct {
	X int
	y int
}

func main() {
	b, _ := json.Marshal(Point{X: 1, y: 2})
	fmt.Println(string(b))
	fmt.Printf("%+v\\n", Point{X: 1, y: 2})
}`,
      answer: `{"X":1}
{X:1 y:2}`,
      explanation: "`encoding/json` only sees exported fields, so `y` is dropped. `fmt` uses reflection to *read* every field, including unexported ones, so `%+v` shows both.",
    },
    {
      kind: 'mcq',
      prompt: 'Package `a` has files `x.go` and `y.go`. `x.go` declares `func helper()`. Can code in `y.go` call `helper()`?',
      options: [
        'No, unexported names are private to their file',
        'Yes, unexported names are visible throughout the package',
        'Only if `y.go` imports `x.go`',
        'Only from methods of types declared in `x.go`',
      ],
      answer: 1,
      explanation: "The visibility boundary is the package, not the file or the type.",
    },
    {
      kind: 'findbug',
      prompt: 'The API returns `{"id":1}` and never includes the email. Click the line responsible.',
      code: `type Account struct {
	ID    int    \`json:"id"\`
	email string \`json:"email"\`
}

func handler(a Account) []byte {
	b, _ := json.Marshal(a)
	return b
}`,
      bugLines: [3],
      explanation: "`email` is unexported, so `encoding/json` can't see it, tag or no tag. Rename it `Email` and keep the tag for the lower-case key.",
    },
  ],
  exercises: [
    {
      id: 'l2-exported-identifiers-ex1',
      title: 'Expose the right fields to JSON',
      kind: 'debug',
      difficulty: 'easy',
      prompt: md(
        "`json.Marshal(NewProduct(7, \"Lamp\", 1999, 800))` currently produces `{}`. Make it produce exactly:",
        fence(`{"id":7,"name":"Lamp","price_cents":1999}`, 'json'),
        "`cost` is internal and must **not** appear in the JSON. Keep `NewProduct`'s signature; the test uses it.",
      ),
      starter: `package main

import (
	"encoding/json"
	"fmt"
)

// Product is sent to API clients as JSON.
type Product struct {
	id         int
	name       string
	priceCents int
	cost       int // internal: must never appear in JSON
}

// NewProduct returns a Product.
func NewProduct(id int, name string, priceCents, cost int) Product {
	return Product{id: id, name: name, priceCents: priceCents, cost: cost}
}

func main() {
	b, err := json.Marshal(NewProduct(7, "Lamp", 1999, 800))
	fmt.Println(string(b), err)
}`,
      solution: `package main

import (
	"encoding/json"
	"fmt"
)

// Product is sent to API clients as JSON.
type Product struct {
	ID         int    \`json:"id"\`
	Name       string \`json:"name"\`
	PriceCents int    \`json:"price_cents"\`
	cost       int    // internal: must never appear in JSON
}

// NewProduct returns a Product.
func NewProduct(id int, name string, priceCents, cost int) Product {
	return Product{ID: id, Name: name, PriceCents: priceCents, cost: cost}
}

func main() {
	b, err := json.Marshal(NewProduct(7, "Lamp", 1999, 800))
	fmt.Println(string(b), err)
}`,
      hints: [
        "`encoding/json` is a different package: it can only see exported (capitalized) fields.",
        "Export `ID`, `Name` and `PriceCents`, and leave `cost` lower-case.",
        "Exported fields would appear under their Go names (`\"ID\"`, `\"PriceCents\"`). Add a struct tag after each field type, such as `json:\"price_cents\"` in backquotes, to choose the JSON key.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestProductJSON(t *testing.T) {
	b, err := json.Marshal(NewProduct(7, "Lamp", 1999, 800))
	if err != nil {
		t.Fatal(err)
	}
	want := \`{"id":7,"name":"Lamp","price_cents":1999}\`
	if string(b) != want {
		t.Fatalf("json.Marshal = %s, want %s", b, want)
	}
	if strings.Contains(string(b), "800") {
		t.Fatal("the internal cost leaked into the JSON")
	}
	var back Product
	if err := json.Unmarshal(b, &back); err != nil {
		t.Fatal(err)
	}
	again, _ := json.Marshal(back)
	if string(again) != want {
		t.Fatalf("round trip gave %s, want %s", again, want)
	}
}`,
      },
      expectedOutputDescription: '`TestProductJSON` passes.',
    },
  ],
  summary: [
    'An identifier is exported if it starts with an upper-case letter; that is Go\'s only access control.',
    'The rule covers package-level names, struct fields and methods alike.',
    'The visibility boundary is the package: every file in a package sees all its unexported names.',
    'Reflection-based packages such as encoding/json ignore unexported fields.',
    'Keep the exported surface small, and document every exported name with a comment that starts with its name.',
  ],
  furtherReading: [
    { title: 'Language spec: Exported identifiers', url: 'https://go.dev/ref/spec#Exported_identifiers', kind: 'spec' },
    { title: 'Effective Go: Names', url: 'https://go.dev/doc/effective_go#names', kind: 'official' },
    { title: 'Go Doc Comments', url: 'https://go.dev/doc/comment', kind: 'official' },
    { title: 'Package encoding/json: Marshal', url: 'https://pkg.go.dev/encoding/json#Marshal', kind: 'package' },
  ],
  thinking: {
    model:
      'In Go, visibility is a property of the name, decided by the package boundary: capital letter means part of your public promise, lower-case means free to change. Every exported identifier is a commitment you will have to keep, so export on purpose.',
    questions: [
      'Does code outside this package actually need this name today?',
      'If I export it, am I ready to keep it stable for every caller?',
      'Does a reflection-based package (like `encoding/json`) need to see these fields?',
      'Does an exported function return or accept an unexported type that callers cannot name?',
      'Does each exported name have a doc comment that starts with its name?',
    ],
    approach: [
      'Start every new identifier lower-case.',
      'Export only when a caller in another package needs it, and write its doc comment at the same time.',
      'For types with invariants, keep fields unexported and expose a constructor plus methods.',
      'For types that cross a wire (JSON, config), export the fields that must be serialized and tag them.',
      'Read your package from the outside (`go doc`) and unexport anything that should not be there.',
    ],
    rulesOfThumb: [
      'It is easy to export something later and very hard to unexport it.',
      'Unexported fields with an exported constructor protect invariants; exported fields invite callers to bypass them.',
      'A field missing from JSON output is usually lower-case.',
      "Do not reach for `unsafe` or reflection to read another package's unexported names; ask for an API instead.",
    ],
    misconceptions: [
      {
        myth: 'Lower-case fields are private to the struct, like `private` in Java.',
        reality: 'They are private to the package. Any file in the same package can read and write them.',
      },
    ],
    models: ['boundaries-and-contracts', 'reversible-decisions'],
  },
}
