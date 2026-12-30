import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md.ts'

export const lesson: Lesson = {
  id: 'l2-internal-packages',
  moduleId: 'l2-m15-exported-identifiers',
  title: 'internal packages and API surface',
  minutes: 10,
  glossary: ['internal-package', 'exported-identifier', 'module-path', 'import-path', 'sd-breaking-change'],
  objectives: [
    'State the internal/ import rule and predict which packages may import an internal package',
    'Use internal/ to share code between your own packages without making it public API',
    'See a package\'s exported API the way its users see it, and spot accidental exports',
    'Keep a package\'s exported surface small and deliberate',
  ],
  skills: ['fundamentals'],
  intro: md(
    "Capitalization gives you two levels of visibility: inside the package, or the whole world. That's not enough once a project has several packages. Your `auth` and `billing` packages may both need a hashing helper; to share it, it must be exported, and then **anyone** who imports your module can depend on it too, and you can never change it freely again.",
    "The go command adds a third level with **internal directories**. A package whose import path contains an element named `internal` can be imported only by code in the tree rooted at the **parent** of that `internal` directory. `example.com/app/internal/db` is importable from anywhere inside `example.com/app/...`, and nowhere else. It's how the standard library hides `internal/abi` and how large modules keep most of their code private.",
  ),
  analogy: md(
    "`internal/` is a staff-only corridor between departments of the same company building. Employees of any department in the building (packages under the parent directory) can use it to share supplies; visitors from other buildings (other modules, or other subtrees) can't, even if the doors inside are labelled \"public\".",
  ),
  visual: {
    spec: { kind: 'visibility', props: { preset: 'internal' } },
    caption: md(
      "The `internal/` rule is about import paths: a package under `.../X/internal/` may be imported only by packages inside `X`. So `cmd/shop` can import `example.com/shop/internal/db` but not `cart/internal/pricing`, and another module can import neither. Pick a package to stand in and see which imports the go command allows; the error text is the real one.",
    ),
  },
  internals: md(
    "### The rule (enforced by the go command)",
    "- An import of a path containing the element `internal` is allowed only if the importing package's path is inside the tree rooted at the parent of that `internal` element.\n- `example.com/app/auth/internal/hash` → parent `example.com/app/auth` → importable by `example.com/app/auth` and `example.com/app/auth/...`, but **not** by `example.com/app/billing` or `example.com/app` itself.\n- Matching is by whole path **elements**: `example.com/app/authx` is not inside `example.com/app/auth`, and a directory named `internalize` is not special.\n- If a path has several `internal` elements, the **last** one applies (it's the most restrictive).\n- Violations are build errors:",
    fence(`package example.com/app/billing
	billing/billing.go:3:8: use of internal package example.com/app/auth/internal/hash not allowed`, 'text'),
    "This is a **go command** rule (introduced in Go 1.4 for the Go core repository, and enforced for all repositories since Go 1.5), not part of the language spec. The compiler itself knows nothing about it.",
    "### What it is and isn't",
    "It's an **API boundary**, not a security mechanism: anyone can copy the code. What it guarantees is that no other module can *import* it, so you can rename, restructure or delete internal packages without a major version bump.",
    "### API surface",
    "A package's API is everything exported, **including** exported methods of unexported types and exported variables whose type is unexported, because callers can reach them. The example below strips a package down to its exported declarations with `go/ast`, so you can spot accidental exports. (It is stricter than `go doc` and pkg.go.dev, which hide methods of unexported types even though callers can still call them.)",
  ),
  deepDive: md(
    "### A typical module layout (static)",
    fence(`example.com/app/
├── go.mod
├── cmd/
│   └── server/main.go        package main; imports app/internal/...
├── internal/
│   ├── db/db.go              only app/... can import
│   └── auth/
│       ├── auth.go
│       └── internal/hash/    only app/internal/auth/... can import
└── client/client.go          public API other modules may import`, 'text'),
    "Start with most code under `internal/` and promote a package out of it only when another module genuinely needs it. Promoting is easy; taking a public package back is a breaking change. The official [module layout guide](https://go.dev/doc/modules/layout) recommends exactly this.",
    "### Shrinking the surface",
    "- Return `error` from functions instead of exported concrete error types, unless callers need to inspect them.\n- Export a sentinel created with `errors.New` rather than an exported variable of an unexported type.\n- Prefer one constructor plus methods over exported fields.\n- Put test helpers in `_test.go` files or an `internal/testutil` package, not in the public API.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"go/ast"
	"go/parser"
	"go/printer"
	"go/token"
	"os"
)

const src = \`package ratelimit

type Limiter struct {
	rate   int
	tokens int
}

func New(rate int) *Limiter { return &Limiter{rate: rate, tokens: rate} }

func (l *Limiter) Allow() bool {
	if l.tokens == 0 {
		return false
	}
	l.tokens--
	return true
}

func (l *Limiter) refill() { l.tokens = l.rate }

const defaultRate = 10

var ErrClosed = errorString("closed")

type errorString string

func (e errorString) Error() string { return string(e) }
\`

func main() {
	fset := token.NewFileSet()
	f, err := parser.ParseFile(fset, "ratelimit.go", src, 0)
	if err != nil {
		fmt.Println(err)
		return
	}
	ast.FileExports(f)
	for _, d := range f.Decls {
		if fn, ok := d.(*ast.FuncDecl); ok {
			fn.Body = nil
		}
	}
	printer.Fprint(os.Stdout, fset, f)
}`,
    expectedOutput: `package ratelimit

type Limiter struct {
	// contains filtered or unexported fields
}

func New(rate int) *Limiter

func (l *Limiter) Allow() bool

var ErrClosed = errorString("closed")

func (e errorString) Error() string`,
  },
  walkthrough: [
    { lines: [12, 38], text: "The source of a small `ratelimit` package, held in a string so this single-file program can analyse it. It mixes exported and unexported names." },
    { lines: [41, 46], text: "`go/parser` parses the source into a syntax tree, the same first step the compiler and `go doc` take." },
    { lines: [47, 47], text: "`ast.FileExports` deletes every unexported declaration and field from the tree, leaving exactly what another package could use." },
    { lines: [48, 53], text: "We drop function bodies and print the result: the package's **API surface**. `Limiter`'s fields, `refill` and `defaultRate` are gone." },
    { lines: [12, 38], text: "Look at what survived: `ErrClosed` is exported even though its type `errorString` isn't, and so is the `Error` method of that unexported type. Callers can use both, so both are API. `var ErrClosed = errors.New(\"closed\")` would expose less." },
  ],
  mistakes: [
    {
      title: 'Importing another subtree\'s internal package',
      wrong: `// example.com/app/billing/billing.go
package billing

import "example.com/app/auth/internal/hash"`,
      right: `// move it up so both can share it:
// example.com/app/internal/hash
package billing

import "example.com/app/internal/hash"`,
      explanation: md(
        "`auth/internal/hash` belongs to the `auth` tree only:",
        fence(`billing/billing.go:3:8: use of internal package example.com/app/auth/internal/hash not allowed`, 'text'),
        "Move the package to the lowest common ancestor of everything that needs it (`app/internal/hash`).",
      ),
    },
    {
      title: 'Exporting helpers just so your own packages can share them',
      wrong: `// example.com/app/strutil — public, importable by the world
package strutil

func NormalizeEmail(s string) string { ... }`,
      right: `// example.com/app/internal/strutil — private to app/...
package strutil

func NormalizeEmail(s string) string { ... }`,
      explanation: "Once a package outside `internal/` is published, other modules can import it and you're bound by compatibility. Shared plumbing belongs under `internal/`.",
    },
    {
      title: 'Leaking unexported types through exported names',
      wrong: `var ErrClosed = errorString("closed")

type errorString string

func (e errorString) Error() string { return string(e) }`,
      right: `var ErrClosed = errors.New("closed")`,
      explanation: "Exported variables, functions and methods are API even when their types are unexported: callers can hold the values and call `Error()`. Here a hand-rolled error type adds surface for no benefit.",
    },
  ],
  bestPractices: [
    "Put code that only your module uses under `internal/`; export from outside `internal/` only what other modules need.",
    "Place an internal package at the lowest directory that covers all of its importers.",
    "Review your API the way users see it: `go doc -all ./yourpkg` or pkg.go.dev. Every exported name is a long-term commitment.",
    "Prefer `error` return types and `errors.New` sentinels over exported custom types unless callers need the extra information.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'Which package may import `example.com/app/auth/internal/token`?',
      options: [
        '`example.com/app`',
        '`example.com/app/billing`',
        '`example.com/app/auth/session`',
        '`example.com/app/authz`',
      ],
      answer: 2,
      explanation: "The parent of `internal` is `example.com/app/auth`, so only `auth` and packages below it qualify. `authz` merely shares a string prefix; paths are compared element by element.",
    },
    {
      kind: 'mcq',
      prompt: 'Who enforces the `internal/` rule?',
      options: [
        'The Go language spec, at compile time for every compiler',
        'The go command, when it resolves imports during a build',
        'The runtime, when a package is loaded',
        'pkg.go.dev, by hiding the package',
      ],
      answer: 1,
      explanation: "It's a go command rule, not a spec rule. It's checked when the go command loads packages for a build, so the build fails with `use of internal package ... not allowed`.",
    },
    {
      kind: 'findbug',
      prompt: 'This file is in module `example.com/shop`, directory `api/`. The build fails. Click the line that causes it.',
      code: `package api

import (
	"net/http"

	"example.com/shop/internal/store"
	"example.com/shop/payments/internal/stripe"
)

func Register(mux *http.ServeMux, s *store.Store) {
	mux.HandleFunc("POST /pay", stripe.Handler(s))
}`,
      bugLines: [7],
      explanation: "`payments/internal/stripe` can only be imported from `example.com/shop/payments/...`. `shop/internal/store` is fine: its parent is the module root, which contains `api/`.",
    },
    {
      kind: 'mcq',
      prompt: 'An exported function `func New() *client` returns a pointer to an unexported type with exported methods. Which is true?',
      options: [
        'It doesn\'t compile: exported functions can\'t return unexported types',
        'Callers can call `New()` and the exported methods on the result, but can\'t write the type name `client` themselves',
        'Callers can\'t call any methods on the result',
        'The methods become unexported automatically',
      ],
      answer: 1,
      explanation: "It compiles, and the value plus its exported methods are part of the API. Callers just can't name the type (e.g. in a field or parameter declaration), which is why most guides prefer exporting the type.",
    },
  ],
  exercises: [
    {
      id: 'l2-internal-packages-ex1',
      title: 'Implement the internal/ rule',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "Implement `CanImport(importer, imported string) bool`, which reports whether the package at path `importer` may import the package at path `imported` according to the go command's `internal` rule:",
        "1. Find the **last** path element named exactly `internal` in `imported`. If there is none, the import is allowed.\n2. The **parent** is the path before that element (for `a/b/internal/c` it is `a/b`).\n3. The import is allowed if `importer` equals the parent or lies below it (`parent + \"/...\"`).",
        "`imported` may also end in `/internal`. All paths start with a module path like `example.com/app`, never with `internal` itself.",
      ),
      starter: `package main

import (
	"fmt"
	"strings"
)

// CanImport reports whether the package at path importer may import
// the package at path imported, according to the internal/ rule.
func CanImport(importer, imported string) bool {
	// TODO
	_ = strings.LastIndex
	return true
}

func main() {
	fmt.Println(CanImport("example.com/app/auth", "example.com/app/auth/internal/hash"))
	fmt.Println(CanImport("example.com/app/billing", "example.com/app/auth/internal/hash"))
}`,
      solution: `package main

import (
	"fmt"
	"strings"
)

// CanImport reports whether the package at path importer may import
// the package at path imported, according to the internal/ rule.
func CanImport(importer, imported string) bool {
	var parent string
	if strings.HasSuffix(imported, "/internal") {
		parent = strings.TrimSuffix(imported, "/internal")
	} else if i := strings.LastIndex(imported, "/internal/"); i >= 0 {
		parent = imported[:i]
	} else {
		return true
	}
	return importer == parent || strings.HasPrefix(importer, parent+"/")
}

func main() {
	fmt.Println(CanImport("example.com/app/auth", "example.com/app/auth/internal/hash"))
	fmt.Println(CanImport("example.com/app/billing", "example.com/app/auth/internal/hash"))
}`,
      hints: [
        "Search for the whole element `\"/internal/\"` (with both slashes) so that names like `internalize` don't match; handle a path that ends in `\"/internal\"` separately.",
        "`strings.LastIndex` finds the last occurrence, which is the one that counts when there are several.",
        "Compare by elements: `importer == parent || strings.HasPrefix(importer, parent+\"/\")`. Without the `/`, `app/authx` would wrongly match `app/auth`.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import "testing"

func TestCanImport(t *testing.T) {
	cases := []struct {
		importer, imported string
		want               bool
	}{
		{"example.com/other", "example.com/app/strutil", true},
		{"example.com/app/auth", "example.com/app/auth/internal/hash", true},
		{"example.com/app/auth/login", "example.com/app/auth/internal/hash", true},
		{"example.com/app/auth/internal/hash", "example.com/app/auth/internal/hash/sha", true},
		{"example.com/app/billing", "example.com/app/auth/internal/hash", false},
		{"example.com/app", "example.com/app/auth/internal/hash", false},
		{"example.com/app/authx", "example.com/app/auth/internal/hash", false},
		{"example.com/app/cmd/server", "example.com/app/internal/db", true},
		{"example.com/tool", "example.com/app/internal/db", false},
		{"example.com/app/b", "example.com/app/internal", true},
		{"example.com/zzz", "example.com/app/internal", false},
		{"example.com/other", "example.com/app/internalize", true},
		{"example.com/app/a", "example.com/app/internal/x/internal/y", false},
		{"example.com/app/internal/x/z", "example.com/app/internal/x/internal/y", true},
	}
	for _, c := range cases {
		if got := CanImport(c.importer, c.imported); got != c.want {
			t.Errorf("CanImport(%q, %q) = %v, want %v", c.importer, c.imported, got, c.want)
		}
	}
}`,
      },
      expectedOutputDescription: '`TestCanImport` passes for all 14 cases.',
    },
  ],
  summary: [
    'A package under an internal/ directory can be imported only from the tree rooted at internal\'s parent.',
    'The rule is enforced by the go command and compares whole path elements; the last internal element wins.',
    'Use internal/ to share code among your own packages without making it public API.',
    'A package\'s API is everything exported, including exported methods and variables involving unexported types.',
    'Start private, review your API as users see it, and export deliberately.',
  ],
  furtherReading: [
    { title: 'Go 1.4 release notes: Internal packages', url: 'https://go.dev/doc/go1.4#internalpackages', kind: 'official' },
    { title: 'Organizing a Go module', url: 'https://go.dev/doc/modules/layout', kind: 'official' },
    { title: 'Package go/ast: FileExports', url: 'https://pkg.go.dev/go/ast#FileExports', kind: 'package' },
  ],
  thinking: {
    model:
      'Think of a module as having three rings of visibility: inside a package (lower-case), inside a subtree (`internal/`), and the whole world (exported from a non-internal package). Put every piece of code in the smallest ring that still lets its real users reach it.',
    questions: [
      'Who needs this code: one package, several of my own packages, or outside users?',
      'If an outside user started depending on it, could I still change it freely?',
      'Which directory is the parent of `internal`, and is the importer inside that tree?',
      'Does my exported API mention unexported types or internal packages in ways callers will trip over?',
    ],
    approach: [
      'Default shared helpers to `internal/` under the highest directory whose packages need them.',
      'Check the import rule: allowed only from the tree rooted at the parent of the `internal` element.',
      'Review the public API the way a user sees it (`go doc`), looking for accidental exports.',
      'Promote code out of `internal/` only when an external user has a real need, and treat it as a versioned API from then on.',
    ],
    rulesOfThumb: [
      'In an application module, most packages can live under `internal/`; only libraries need a large public surface.',
      'Placing `internal` deeper narrows who may import it; place it at the lowest common parent of its users.',
      'Exporting a helper only so a sibling package can use it is the cue to move it into `internal/`.',
    ],
    misconceptions: [
      {
        myth: '`internal` is just a naming convention, like a leading underscore.',
        reality: 'The go command enforces it: importing an internal package from outside its parent tree fails the build.',
      },
    ],
    models: ['boundaries-and-contracts', 'blast-radius', 'reversible-decisions'],
  },
}
