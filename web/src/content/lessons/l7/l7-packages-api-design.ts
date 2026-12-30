import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l7a.ts'

export const lesson: Lesson = {
  id: 'l7-packages-api-design',
  moduleId: 'l7-m06-maintainable-packages',
  title: 'Designing package APIs that last',
  minutes: 14,
  glossary: ['exported-identifier', 'internal-package', 'useful-zero-value', 'doc-comment', 'accept-interfaces'],
  objectives: [
    'Keep a package\'s exported surface minimal and its names readable at the call site',
    'Use internal/ to share code inside a module without making it public API',
    'Diagnose and break import cycles with consumer-defined interfaces or by moving types',
    'Replace util/common packages with packages named for what they provide',
    'Make zero values useful and document the API with doc comments and examples',
  ],
  skills: ['production', 'fundamentals'],
  intro: md(
    "Every exported identifier is a promise. Once another package (or another team, or the internet) depends on it, changing it has a cost. Packages that age well export little, name things so call sites read naturally, and keep everything else unexported or under `internal/`.",
    "Go gives you three hard boundaries the toolchain enforces: **capitalization** decides what leaves a package, **`internal/`** decides which packages may import a package, and the **acyclic import graph** decides which direction dependencies can go. Good package design uses all three deliberately instead of fighting them.",
    "This lesson is about the shape of a package's API at a point in time. The next one covers changing it safely over time.",
  ),
  analogy: md(
    "A package is a shop. The shop front (exported API) is small, well lit and labelled in the customer's language; the stockroom (unexported code) can be rearranged any time. `internal/` is the staff-only corridor between shops in the same mall: staff from any shop in the mall can use it, the public can't. And a `util` package is the junk drawer: everything ends up there, nobody knows what's inside, and every shop has a key.",
  ),
  internals: md(
    "### What the toolchain enforces",
    "- **Spec guarantee:** an identifier is exported if it begins with an upper-case letter. Everything else is visible only inside its package.\n- **Spec guarantee:** a package may not import itself directly or indirectly; the build fails on cycles.\n- **`go` command rule:** a package in `.../a/internal/...` may only be imported by code in the tree rooted at `.../a`.",
    "Recorded output from the Go 1.27.5 toolchain for both violations:",
    fence(`$ go build ./...          # loan imports notify, notify imports loan
package example.com/library/loan
	imports example.com/library/notify from loan.go
	imports example.com/library/loan from notify.go: import cycle not allowed

$ go build ./...          # b/ imports a/internal/secret
package example.com/shop/b
	b/b.go:3:8: use of internal package example.com/shop/a/internal/secret not allowed`, 'text'),
    "### Breaking a cycle",
    "1. **Ask who should own the dependency.** Usually one direction is wrong: domain code (`loan`) shouldn't import delivery code (`notify`). Let `loan` declare a small interface (`Notifier`) and have `notify` satisfy it; `main` wires them.\n2. **Move the shared type down.** If both need the same type, move it to the package that defines the concept (or a new, well-named one) that both import.\n3. **Merge.** Two packages that can't exist without each other may be one package.",
    "### Naming",
    "Package names are part of every call site: `http.Client`, not `http.HTTPClient`; `bytes.Buffer`, not `bufferutil.ByteBuffer`. Name packages for what they *provide* (`money`, `slug`, `retry`), never for what they *are* (`util`, `common`, `helpers`, `models`). A `util` package grows without bound, gets imported by everything, and becomes the hub of every cycle.",
  ),
  deepDive: md(
    "### Documentation is part of the API",
    "Doc comments are complete sentences starting with the name they document. They render on pkg.go.dev and in `go doc`. Runnable examples are `Example` functions in `_test.go` files; they are compiled, shown in the docs and, when they have an `// Output:` comment, run by `go test`:",
    fence(`// Package slug turns titles into URL-safe identifiers.
package slug

// Make returns a lower-case, hyphen-separated slug for title.
// Runs of non-alphanumeric characters become a single hyphen.
func Make(title string) string { /* ... */ }

// in slug_test.go
func ExampleMake() {
	fmt.Println(slug.Make("The Go Programming Language!"))
	// Output: the-go-programming-language
}`),
    "Since Go 1.27, `go doc -ex` lists a package's or symbol's executable examples, and `go doc slug.ExampleMake` prints the example source.",
    "### Useful zero values",
    "`bytes.Buffer`, `strings.Builder` and `sync.Mutex` work without a constructor. When your type can lazily initialize internal maps or slices, make the zero value ready to use; when it can't (it needs a dependency), make zero-value methods fail clearly rather than panic deep inside.",
    "### Where this connects",
    "Package boundaries are the module boundaries of a modular monolith; the system design track discusses them in [Modules and dependency direction](/lesson/b2-found-modularity-dependencies).",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"strings"
)

// ======== package loan ========
// loan must not import notify (notify already imports loan for its types),
// so it declares what it needs instead.

// Notifier is implemented by anything that can tell a member something.
type Notifier interface {
	Notify(member, msg string)
}

// Desk lends books and tells members about it.
type Desk struct {
	notify Notifier
}

// NewDesk returns a Desk that reports through n.
func NewDesk(n Notifier) *Desk { return &Desk{notify: n} }

// Lend records a loan and notifies the member.
func (d *Desk) Lend(member, title string) {
	d.notify.Notify(member, "you borrowed "+title)
}

// ======== package notify ========
// notify satisfies loan.Notifier without loan knowing notify exists.

// Outbox collects messages. Its zero value is ready to use.
type Outbox struct {
	sent []string
}

// Notify appends a message; append on a nil slice works, so no constructor is needed.
func (o *Outbox) Notify(member, msg string) {
	o.sent = append(o.sent, member+": "+msg)
}

// Sent returns a copy of the messages so callers can't edit the outbox.
func (o *Outbox) Sent() []string {
	return append([]string(nil), o.sent...)
}

// ======== package main: the only place that imports both ========

func main() {
	var box Outbox // zero value, no NewOutbox needed
	desk := NewDesk(&box)
	desk.Lend("ada", "The Go Programming Language")
	desk.Lend("bob", "Concurrency in Go")

	got := box.Sent()
	got[0] = "tampered"
	fmt.Println(strings.Join(box.Sent(), "\\n"))
}`,
    expectedOutput: `ada: you borrowed The Go Programming Language
bob: you borrowed Concurrency in Go`,
  },
  walkthrough: [
    { lines: [8, 15], text: "The `loan` side of a would-be cycle. Instead of importing `notify`, it declares the one-method interface it needs. Doc comments start with the identifier's name, as `go doc` and pkg.go.dev expect." },
    { lines: [17, 28], text: "`loan` exports only `Notifier`, `Desk`, its constructor `NewDesk`, and `Lend`. The `notify` field is unexported, so nobody outside can swap it after construction." },
    { lines: [30, 46], text: "The `notify` side. `*Outbox` satisfies `loan.Notifier` implicitly. Its zero value works because `append` on a nil slice allocates, and `Sent` returns a copy so callers can't reach into its state." },
    { lines: [48, 59], text: "`main` is the only package that would import both. Writing to the copy returned by `Sent` doesn't affect the outbox, which still prints both messages." },
  ],
  mistakes: [
    {
      title: 'A util package',
      wrong: `package util

func FormatMoney(c int) string    { ... }
func Slugify(s string) string      { ... }
func RetryHTTP(req *http.Request)  { ... }
func ParseLoanID(s string) LoanID  { ... } // imports loan`,
      right: `package money // money.Format
package slug  // slug.Make
package retry // retry.Do
// ParseLoanID belongs in package loan`,
      explanation: "`util.Slugify` says nothing the package name couldn't; `slug.Make` reads well. A util package that imports domain packages (for `LoanID`) while domain packages import util (for `FormatMoney`) is a cycle waiting to happen.",
    },
    {
      title: 'Exporting for convenience',
      wrong: `type Desk struct {
	Notify  Notifier          // exported so tests can swap it
	Loans   map[string]string // exported "just in case"
}`,
      right: `type Desk struct {
	notify Notifier
	loans  map[string]string
}

func NewDesk(n Notifier) *Desk { ... }`,
      explanation: "Every exported field is a permanent promise and a way around your invariants. Tests in the same package can see unexported fields; external tests should use the constructor with a fake.",
    },
    {
      title: 'Using internal/ in the wrong place',
      wrong: `example.com/shop/
  orders/internal/money/   // only orders/... can import it
  billing/                 // needs money too`,
      right: `example.com/shop/
  internal/money/          // any package in the shop module can import it
  orders/
  billing/`,
      explanation: md(
        "`internal/` is visible to the tree rooted at its parent. Placed under `orders/`, `billing` can't use it:",
        fence(`use of internal package example.com/shop/orders/internal/money not allowed`, 'text'),
        "Move it up to the lowest common parent of everything that needs it.",
      ),
    },
    {
      title: 'Stuttering names',
      wrong: `package loan

type LoanService struct{}
func NewLoanService() *LoanService

// call site: loan.NewLoanService()`,
      right: `package loan

type Service struct{}
func NewService() *Service

// call site: loan.NewService()`,
      explanation: "The package name already qualifies every identifier. Repeating it makes call sites noisy (`loan.LoanService`). Effective Go and the Go blog's package names article both recommend avoiding the stutter.",
    },
  ],
  bestPractices: [
    "Export the minimum; start unexported and export when a real caller needs it.",
    "Name packages for what they provide, short and lower-case; avoid util, common, helpers and models.",
    "Put module-private shared code under internal/ at the lowest common parent of its users.",
    "Break cycles by letting the higher-level package own an interface, or by moving a shared type down.",
    "Write doc comments for every exported identifier, add Example functions, and make zero values useful where you can.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'Which packages may import `example.com/shop/billing/internal/tax`?',
      options: [
        'Any package in any module',
        'Any package in the `example.com/shop` module',
        'Only packages in the tree rooted at `example.com/shop/billing`',
        'Only `example.com/shop/billing` itself',
      ],
      answer: 2,
      explanation: "The rule is about the parent of `internal`: `billing` and anything below it (`billing/invoice`, ...). `example.com/shop/orders` would get `use of internal package ... not allowed`.",
    },
    {
      kind: 'findbug',
      prompt: '`notify` already imports `loan` for the `Loan` type. Click the line in package loan that creates an import cycle.',
      code: `package loan

import (
	"errors"
	"time"

	"example.com/library/notify"
)

type Loan struct {
	ID  string
	Due time.Time
}

func (l *Loan) Return() error {
	if l.ID == "" {
		return errors.New("unknown loan")
	}
	notify.Send(l.ID, "returned")
	return nil
}`,
      bugLines: [7, 19],
      explanation: "`loan → notify → loan` is a cycle. Have `loan` declare `type Notifier interface{ Send(id, msg string) }`, accept it in a constructor, and let `main` pass the `notify` implementation.",
    },
    {
      kind: 'predict',
      prompt: 'A type with a useful zero value. What is printed?',
      code: `package main

import (
	"fmt"
	"strings"
)

type Tags struct{ seen map[string]bool }

func (t *Tags) Add(s string) {
	if t.seen == nil {
		t.seen = map[string]bool{}
	}
	t.seen[strings.ToLower(s)] = true
}

func (t *Tags) Len() int { return len(t.seen) }

func main() {
	var t Tags
	fmt.Println(t.Len())
	t.Add("Go")
	t.Add("go")
	t.Add("DDD")
	fmt.Println(t.Len())
}`,
      answer: `0
2`,
      explanation: "`len` of a nil map is 0, so `Len` works on the zero value, and `Add` lazily creates the map before writing (writing to a nil map would panic). \"Go\" and \"go\" collapse to one key.",
    },
    {
      kind: 'mcq',
      prompt: 'Which name is best for a package that turns titles into URL-safe identifiers?',
      options: ['`util`', '`stringhelpers`', '`slug`', '`common`'],
      answer: 2,
      explanation: "`slug.Make(title)` reads naturally and says what the package provides. The others describe nothing and attract unrelated code.",
    },
  ],
  exercises: [
    {
      id: 'l7-packages-api-design-ex1',
      title: 'Make the zero value safe and the API leak-proof',
      kind: 'debug',
      difficulty: 'easy',
      prompt: md(
        "`Tally` counts events and is meant to be used like `bytes.Buffer`: `var t Tally` and go. Two bugs make it a poor API:",
        "1. Calling `Add` on a zero `Tally` panics (`assignment to entry in nil map`).\n2. `Keys` hands out its internal slice, so a caller that sorts or edits the result corrupts the tally's insertion order.",
        "Fix both without adding a constructor. `Keys` must return keys in first-seen order.",
      ),
      starter: `package main

import "fmt"

// Tally counts occurrences of keys. Its zero value is ready to use.
type Tally struct {
	counts map[string]int
	order  []string
}

// Add counts one occurrence of key.
func (t *Tally) Add(key string) {
	if t.counts[key] == 0 {
		t.order = append(t.order, key)
	}
	t.counts[key]++
}

// Count reports how many times key was added.
func (t *Tally) Count(key string) int { return t.counts[key] }

// Keys returns the keys in the order they were first added.
func (t *Tally) Keys() []string { return t.order }

func main() {
	var t Tally
	t.Add("go")
	t.Add("ddd")
	t.Add("go")
	fmt.Println(t.Keys(), t.Count("go"))
}`,
      solution: `package main

import "fmt"

// Tally counts occurrences of keys. Its zero value is ready to use.
type Tally struct {
	counts map[string]int
	order  []string
}

// Add counts one occurrence of key.
func (t *Tally) Add(key string) {
	if t.counts == nil {
		t.counts = make(map[string]int)
	}
	if t.counts[key] == 0 {
		t.order = append(t.order, key)
	}
	t.counts[key]++
}

// Count reports how many times key was added.
func (t *Tally) Count(key string) int { return t.counts[key] }

// Keys returns the keys in the order they were first added.
func (t *Tally) Keys() []string { return append([]string(nil), t.order...) }

func main() {
	var t Tally
	t.Add("go")
	t.Add("ddd")
	t.Add("go")
	fmt.Println(t.Keys(), t.Count("go"))
}`,
      hints: [
        "Reading a nil map is fine (`Count` already works); only writing panics. Initialize the map lazily at the top of `Add`.",
        "`append([]string(nil), t.order...)` or `slices.Clone(t.order)` returns a copy.",
        "Run the program first: the panic message points straight at the map write.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"reflect"
	"sort"
	"testing"
)

func TestZeroValue(t *testing.T) {
	var tl Tally
	if tl.Count("x") != 0 {
		t.Fatal("Count on zero value should be 0")
	}
	tl.Add("go")
	tl.Add("ddd")
	tl.Add("go")
	if tl.Count("go") != 2 || tl.Count("ddd") != 1 {
		t.Fatalf("counts = go:%d ddd:%d, want 2 and 1", tl.Count("go"), tl.Count("ddd"))
	}
	if got := tl.Keys(); !reflect.DeepEqual(got, []string{"go", "ddd"}) {
		t.Fatalf("Keys = %v, want [go ddd]", got)
	}
}

func TestKeysIsACopy(t *testing.T) {
	var tl Tally
	for _, k := range []string{"zeta", "alpha", "mid"} {
		tl.Add(k)
	}
	k := tl.Keys()
	sort.Strings(k)
	k[0] = "HACKED"
	if got := tl.Keys(); !reflect.DeepEqual(got, []string{"zeta", "alpha", "mid"}) {
		t.Fatalf("after editing the returned slice, Keys = %v; want [zeta alpha mid]", got)
	}
}`,
      },
      expectedOutputDescription: 'Both tests pass.',
    },
  ],
  summary: [
    'Exported identifiers are promises; export the minimum and name things for the call site.',
    'internal/ makes code importable only from the tree rooted at its parent; place it at the lowest common parent.',
    'Import cycles are build errors; break them with consumer-owned interfaces or by moving shared types.',
    'No util/common/models packages: name packages for what they provide.',
    'Doc comments, Example functions and useful zero values are part of a good API.',
  ],
  furtherReading: [
    { title: 'Go blog: Package names', url: 'https://go.dev/blog/package-names', kind: 'blog' },
    { title: 'Go Doc Comments', url: 'https://go.dev/doc/comment', kind: 'official' },
    { title: 'Go blog: Testable Examples in Go', url: 'https://go.dev/blog/examples', kind: 'blog' },
    { title: 'Organizing a Go module', url: 'https://go.dev/doc/modules/layout', kind: 'official' },
    { title: 'cmd/go: Internal packages', url: 'https://pkg.go.dev/cmd/go#hdr-Internal_packages', kind: 'official' },
  ],
  thinking: {
    model:
      'Every exported name is a promise you keep for as long as anyone imports it. Design a package from the call site inward: a small, well-named shop front that reads naturally as `pkg.Name`, with everything else unexported or behind `internal/`.',
    questions: [
      'How does this read at the call site: `http.Client` or `http.HTTPClient`?',
      'Does anyone outside the package need this exported today?',
      'Which packages need to share this code, and what is their lowest common parent for `internal/`?',
      'Is an import cycle forming, and which type or interface should move to break it?',
      'Is the zero value of each exported type usable, or at least safe?',
    ],
    approach: [
      'Write the Example function a user would write before writing the package code.',
      'Export only what that example needs and keep helpers unexported.',
      'Put shared but private code under `internal/` at the lowest common parent of its users.',
      'When a cycle appears, let the consumer declare an interface or move the shared type to a lower package.',
      'Write doc comments for every exported identifier and read the result with go doc, as a user would.',
    ],
    rulesOfThumb: [
      'Start unexported: exporting later is compatible, unexporting is breaking.',
      'Name packages for what they provide; no util, common, helpers or models.',
      'Avoid stutter, since the package name is part of every call (`bytes.Buffer`, not `bytes.ByteBuffer`).',
      'Size packages by cohesion, not line count; one type and its constructor is a fine package.',
    ],
    misconceptions: [
      {
        myth: '`internal/` means private to a single package.',
        reality: "Any package in the tree rooted at internal's parent can import it; place it to match who should share it.",
      },
      {
        myth: 'Exporting more makes a package more flexible.',
        reality: 'Each export narrows what you can change later without breaking callers.',
      },
    ],
    models: ['boundaries-and-contracts', 'reversible-decisions', 'zero-value-useful'],
  },
}
