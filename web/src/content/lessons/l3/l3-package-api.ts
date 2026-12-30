import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l3a.ts'

export const lesson: Lesson = {
  id: 'l3-package-api',
  moduleId: 'l3-m02-package-design',
  title: 'Designing a package API',
  minutes: 14,
  glossary: ['package', 'exported-identifier', 'doc-comment', 'accept-interfaces', 'consumer-side-interface'],
  objectives: [
    'Export the smallest API that does the job, and keep invariants behind unexported fields',
    'Recognise an import cycle error and break it with a consumer-defined interface',
    'Accept interfaces and return concrete types',
    'Write doc comments that go doc and pkg.go.dev render well',
    'Use testable Example functions as documentation that is checked by go test',
  ],
  skills: ['interfaces', 'production'],
  intro: md(
    "A package's **API** is everything it exports: types, functions, methods, fields, constants, variables. Once another package uses an exported name, changing it is a breaking change. Unexported names, by contrast, can change any time. So the cheapest API to maintain is the smallest one that does the job.",
    "Three tools shape a good API in Go. **Unexported fields** let a type protect its invariants: callers go through methods. **Small interfaces defined by the consumer** let packages depend on behaviour instead of on each other, which is also how you break import cycles, which Go forbids outright. And **doc comments plus Example functions** document the API in a form that `go doc`, pkg.go.dev and `go test` all understand.",
  ),
  analogy: md(
    "A package API is the counter of a shop. Customers see the menu (exported names) and order through the counter (methods). The kitchen (unexported fields and helpers) can be rearranged any night without telling customers. If you let customers walk into the kitchen and grab ingredients (export fields), you can never rearrange it again.",
  ),
  visual: {
    spec: {
      kind: 'interface',
      props: {
        interfaces: [{ name: 'order.Mailer', methods: [{ sig: 'Send(to, subject string) error' }] }],
        types: [
          { name: 'email.Client', methods: [{ sig: 'Send(to, subject string) error', receiver: 'pointer' }] },
          { name: 'fakeMailer', methods: [{ sig: 'Send(to, subject string) error', receiver: 'pointer' }] },
        ],
      },
    },
    caption: md(
      "The `order` package declares the one-method `Mailer` interface it needs. `*email.Client` satisfies it without importing `order`, and so does a test fake. The dependency arrow now points only from `main` (which wires them together) to both packages, so there is no cycle.",
    ),
  },
  internals: md(
    "### Spec guarantees",
    "- An identifier is **exported** if its first character is an upper-case letter (Unicode class Lu) and it is declared in the package block, or it is a field or method name. Everything else is visible only inside the package.\n- The import graph must be acyclic: a package may not import itself, directly or indirectly. The go command reports the cycle path.\n- Interface satisfaction is implicit, so a package can declare an interface that another package's type satisfies without either importing the other.",
    "Here is the cycle error the go command reports when `order` imports `email` for sending and `email` imports `order` for the `Order` type (recorded output, Go 1.27.5):",
    fence(`$ go build ./...
package example.com/shop/email
	imports example.com/shop/order from email.go
	imports example.com/shop/email from order.go: import cycle not allowed`, 'text'),
    "### Breaking a cycle",
    "Look at what each side actually needs. Usually one side needs only a *behaviour* from the other. Declare that behaviour as a small interface in the package that **uses** it, and let the other package's type satisfy it. If both sides need the same *data* type, move that type to a third, lower-level package both can import, or merge the two packages if they always change together.",
    "### Doc comments",
    "A doc comment is a comment immediately before a top-level declaration, with no blank line between. By convention it is a full sentence that starts with the name it describes. Since Go 1.19, `gofmt` reformats doc comments and the syntax supports headings (`# Heading`), lists, links (`[pkg.Name]`) and indented code blocks; the rules are in [Go Doc Comments](https://go.dev/doc/comment). The package comment goes before the `package` clause in one file, often `doc.go` for long ones.",
  ),
  deepDive: md(
    "### What go doc shows",
    "For a package `slug` with a package comment and a documented `Make` function, the local toolchain prints (recorded output, Go 1.27.5):",
    fence(`$ go doc
package slug // import "example.com/slug"

Package slug turns titles into URL path segments.

A slug contains only lower-case ASCII letters, digits and single hyphens:

    slug.Make("Hello, World!") == "hello-world"

func Make(title string) string

$ go doc Make
package slug // import "example.com/slug"

func Make(title string) string
    Make returns the slug for title. Runs of characters other than letters and
    digits become a single hyphen, and leading and trailing hyphens are removed.
    Make returns "" if title has no letters or digits.`, 'text'),
    "### Examples are documentation that runs",
    "A function named `ExampleMake` in a `_test.go` file is shown under `Make` on pkg.go.dev. If it ends with an `// Output:` comment, `go test` runs it and fails when the printed output differs, so the documentation can't go stale:",
    fence(`package slug_test

import (
	"fmt"

	"example.com/slug"
)

func ExampleMake() {
	fmt.Println(slug.Make("Hello, World!"))
	fmt.Println(slug.Make("  Go 1.27 -- released  "))
	// Output:
	// hello-world
	// go-1-27-released
}`),
    fence(`$ go test -v .
=== RUN   ExampleMake
--- PASS: ExampleMake (0.00s)
PASS`, 'text'),
    "Writing the example in the external `slug_test` package forces it to use only the exported API, exactly as a user would. Naming: `Example` (package), `ExampleF` (function), `ExampleT` and `ExampleT_M` (type and method), with an optional `_suffix` for several examples of one name. Go 1.27's `go doc -ex` lists a package's examples (see the next module).",
    "### Return concrete types, but not unexported ones",
    "Returning an unexported type from an exported constructor compiles, but callers can't name it in their own declarations, and linters flag it. Return an exported concrete type (`*Service`), or an interface only when there are genuinely several implementations to hide behind it (as `errors.New` returns `error`).",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"errors"
	"fmt"
	"strings"
)

// ---- package order: the consumer --------------------------------

// Mailer is all that order needs from an email service. The consumer
// defines it, so order never imports the email package.
type Mailer interface {
	Send(to, subject string) error
}

// Order is a customer order.
type Order struct {
	ID       string
	Customer string
}

// Service places orders and sends confirmations.
type Service struct {
	mail   Mailer
	placed int // unexported: only Place may change it
}

// NewService returns a Service that sends confirmations through m.
func NewService(m Mailer) *Service { return &Service{mail: m} }

// Place records o and emails the customer a confirmation.
func (s *Service) Place(o Order) error {
	if o.Customer == "" {
		return errors.New("order: missing customer")
	}
	s.placed++
	return s.mail.Send(o.Customer, "Order "+o.ID+" confirmed")
}

// Placed reports how many orders have been placed.
func (s *Service) Placed() int { return s.placed }

// ---- package email: an implementation ---------------------------

// Client sends mail. It never mentions order.Mailer.
type Client struct{ From string }

// Send sends one message.
func (c *Client) Send(to, subject string) error {
	fmt.Printf("SMTP %s -> %s: %s\\n", c.From, to, subject)
	return nil
}

// ---- a test fake ------------------------------------------------

type fakeMailer struct{ sent []string }

func (f *fakeMailer) Send(to, subject string) error {
	f.sent = append(f.sent, to+": "+subject)
	return nil
}

func main() {
	svc := NewService(&Client{From: "shop@example.com"})
	fmt.Println(svc.Place(Order{ID: "A1", Customer: "ana@example.com"}))
	fmt.Println(svc.Place(Order{ID: "A2"}))

	fake := &fakeMailer{}
	test := NewService(fake)
	err := test.Place(Order{ID: "T1", Customer: "t@example.com"})
	fmt.Println(err, test.Placed(), strings.Join(fake.sent, "; "))
}`,
    expectedOutput: `SMTP shop@example.com -> ana@example.com: Order A1 confirmed
<nil>
order: missing customer
<nil> 1 t@example.com: Order T1 confirmed`,
  },
  walkthrough: [
    { lines: [9, 15], text: "Imagine the file split into packages at the banner comments. `order` declares the one method it needs from a mail service as `Mailer`. This is the consumer-defined interface that keeps `order` from importing `email`." },
    { lines: [17, 30], text: "The exported surface is `Order`, `Service`, `NewService`, `Place` and `Placed`. `Service`'s fields are unexported, so nobody outside can set `placed` or swap `mail` behind its back; `NewService` is the one way to build a valid value. It returns the concrete `*Service`." },
    { lines: [32, 42], text: "`Place` validates, updates state and calls through the interface. The error message is prefixed with the package name, a common convention, so the source is clear in logs." },
    { lines: [44, 53], text: "`email.Client` has a `Send` method with the right signature and never mentions `order`. Satisfaction is implicit, so the dependency only exists in `main`, which wires them." },
    { lines: [55, 62], text: "A fake that records calls also satisfies `Mailer`. Tests of `order` need no SMTP server." },
    { lines: [64, 73], text: "Real client: prints the SMTP line, then `<nil>`. Missing customer: the validation error. Fake: no SMTP output, one order counted, and the recorded message." },
  ],
  mistakes: [
    {
      title: 'Exporting fields that carry an invariant',
      wrong: `type Account struct {
	Balance int64 // anyone can set this
}

acct.Balance -= 500 // bypasses overdraft checks`,
      right: `type Account struct {
	balance int64
}

func (a *Account) Withdraw(n int64) error {
	if n > a.balance {
		return ErrInsufficientFunds
	}
	a.balance -= n
	return nil
}

func (a *Account) Balance() int64 { return a.balance }`,
      explanation: "Once a field is exported, every caller can put the value into a state your methods assume is impossible, and you can never change its representation without breaking them. Export plain data structs (configs, DTOs) freely; keep fields of types with rules unexported.",
    },
    {
      title: 'Breaking a cycle by defining the interface on the producer side',
      wrong: `package email

// Sender is defined next to its only implementation.
type Sender interface {
	Send(to, subject string) error
}

package order

import "example.com/shop/email"

func NewService(s email.Sender) *Service`,
      right: `package order

// Mailer is what order needs.
type Mailer interface {
	Send(to, subject string) error
}

func NewService(m Mailer) *Service`,
      explanation: "If the interface lives in `email`, `order` still imports `email`, and any cycle through `order` remains. Define the interface where it is consumed; Go's implicit satisfaction means the producer doesn't need to know about it.",
    },
    {
      title: 'Doc comments that don\'t attach or don\'t describe',
      wrong: `// Make slugs.

func Make(title string) string { /* ... */ }

// this function parses slugs
func Parse(s string) (Slug, error) { /* ... */ }`,
      right: `// Make returns the slug for title. Runs of characters other than
// letters and digits become a single hyphen.
func Make(title string) string { /* ... */ }

// Parse reports whether s is a valid slug and returns it.
func Parse(s string) (Slug, error) { /* ... */ }`,
      explanation: "A comment followed by a blank line is not a doc comment, so `Make` shows no documentation in `go doc`. Start each doc comment with the declared name and say what it does and returns, including edge cases; linters such as `revive`/`golint`'s exported rule check the first word.",
    },
  ],
  bestPractices: [
    "Export as little as possible; unexported names can change freely, exported ones are a promise.",
    "Keep fields unexported on types with invariants, and provide a constructor and methods.",
    "Accept small interfaces declared by the consumer; return concrete types.",
    "Break import cycles by inverting a dependency through an interface, or by moving shared data types to a lower package.",
    "Document every exported name with a sentence that starts with its name, and add Example functions with `// Output:` for key APIs.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'Package `report` calls `store.Load()`, and `store` imports `report` to use `report.Format`. The build fails with `import cycle not allowed`. Which change removes the cycle while keeping both behaviours?',
      options: [
        'Rename one of the packages so the names differ',
        'In `report`, declare `type Loader interface { Load() ([]Row, error) }` and accept a `Loader`; move `Format` (or what store needs from it) out of `report` if store still needs it',
        'Add a `replace` directive to go.mod',
        'Use a dot import (`import . "example.com/app/report"`) in store',
      ],
      answer: 1,
      explanation: "Cycles are about the import graph, not names or module settings. Make the consumer depend on a behaviour via its own interface, and make sure the other direction no longer needs an import (move or duplicate the small shared piece).",
    },
    {
      kind: 'findbug',
      prompt: 'The author wants callers to create a `Pool` only through `NewPool`, which validates `size`. Which line lets callers skip the check and break the invariant?',
      code: `package pool

type Pool struct {
	Size  int
	slots chan struct{}
}

func NewPool(size int) (*Pool, error) {
	if size <= 0 {
		return nil, errors.New("pool: size must be positive")
	}
	return &Pool{Size: size, slots: make(chan struct{}, size)}, nil
}`,
      bugLines: [4],
      explanation: "`Size` is exported, so callers can write `p.Size = -1` or build `pool.Pool{Size: 3}` with a nil `slots` channel. Make it unexported (`size`) and offer a `Size()` method if callers need to read it.",
    },
    {
      kind: 'mcq',
      prompt: 'Which comment is a doc comment for `Parse` that `go doc` will show?',
      options: [
        '`// Parse parses s.` on the line directly above `func Parse`, separated by a blank line',
        '`// Parse reports whether s is a valid slug and returns it.` on the line directly above `func Parse`, no blank line',
        '`/* parse */` placed after the closing brace of `Parse`',
        'Any comment inside the function body',
      ],
      answer: 1,
      explanation: "A doc comment must immediately precede the declaration with no blank line. By convention it is a complete sentence beginning with the identifier's name.",
    },
    {
      kind: 'mcq',
      prompt: 'What does `go test` do with this function in `slug_test.go`?',
      code: `func ExampleMake() {
	fmt.Println(slug.Make("Hi There"))
	// Output: hi-there
}`,
      options: [
        'Nothing; examples are only rendered on pkg.go.dev',
        'Compiles it but never runs it',
        'Runs it and fails the test if the printed output is not `hi-there`',
        'Runs it and prints its output as a benchmark result',
      ],
      answer: 2,
      explanation: "Examples with an `// Output:` comment are executed by `go test` and compared with the comment (trailing spaces trimmed). Without the comment they are compiled but not run.",
    },
  ],
  exercises: [
    {
      id: 'l3-package-api-ex1',
      title: 'Accept an interface, not a database',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "`Summary` currently takes a concrete `*Database`, so it can't be tested without one and would force a `report` package to import the database package.",
        "1. Declare a consumer-side interface `UserSource` with the single method `Users() ([]User, error)`.\n2. Change `Summary` to accept a `UserSource`.\n3. `Summary` returns `\"N users, M active\"`. If `Users` fails, return `\"\"` and the error wrapped as `summary: <err>` (use `%w` so `errors.Is` still works).",
        "The tests call `Summary` with both the real `*Database` and their own fake.",
      ),
      starter: `package main

import "fmt"

type User struct {
	Name   string
	Active bool
}

// Database stands in for a real database client.
type Database struct{ rows []User }

func (db *Database) Users() ([]User, error) { return db.rows, nil }

// TODO: declare UserSource and accept it instead of *Database.

// Summary describes the users in db.
func Summary(db *Database) (string, error) {
	users, err := db.Users()
	if err != nil {
		return "", err
	}
	active := 0
	for _, u := range users {
		if u.Active {
			active++
		}
	}
	return fmt.Sprintf("%d users, %d active", len(users), active), nil
}

func main() {
	db := &Database{rows: []User{{"ana", true}, {"bo", false}}}
	fmt.Println(Summary(db))
}`,
      solution: `package main

import "fmt"

type User struct {
	Name   string
	Active bool
}

// Database stands in for a real database client.
type Database struct{ rows []User }

func (db *Database) Users() ([]User, error) { return db.rows, nil }

// UserSource is what Summary needs: anything that can list users.
type UserSource interface {
	Users() ([]User, error)
}

// Summary describes the users in src.
func Summary(src UserSource) (string, error) {
	users, err := src.Users()
	if err != nil {
		return "", fmt.Errorf("summary: %w", err)
	}
	active := 0
	for _, u := range users {
		if u.Active {
			active++
		}
	}
	return fmt.Sprintf("%d users, %d active", len(users), active), nil
}

func main() {
	db := &Database{rows: []User{{"ana", true}, {"bo", false}}}
	fmt.Println(Summary(db))
}`,
      hints: [
        "`type UserSource interface { Users() ([]User, error) }` is all the interface needs. `*Database` already satisfies it.",
        "Change the parameter type of `Summary` from `*Database` to `UserSource`; the body barely changes.",
        "Wrap the error with `fmt.Errorf(\"summary: %w\", err)`.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"errors"
	"testing"
)

type fakeSource struct {
	users []User
	err   error
}

func (f fakeSource) Users() ([]User, error) { return f.users, f.err }

func TestSummaryWithFake(t *testing.T) {
	var src UserSource = fakeSource{users: []User{{"a", true}, {"b", true}, {"c", false}}}
	got, err := Summary(src)
	if err != nil || got != "3 users, 2 active" {
		t.Fatalf("Summary = %q, %v; want \\"3 users, 2 active\\", nil", got, err)
	}
}

func TestSummaryWithDatabase(t *testing.T) {
	got, err := Summary(&Database{})
	if err != nil || got != "0 users, 0 active" {
		t.Fatalf("Summary(empty db) = %q, %v", got, err)
	}
}

func TestSummaryError(t *testing.T) {
	boom := errors.New("connection refused")
	got, err := Summary(fakeSource{err: boom})
	if got != "" || !errors.Is(err, boom) {
		t.Fatalf("Summary = %q, %v; want \\"\\" and an error wrapping boom", got, err)
	}
	if err.Error() != "summary: connection refused" {
		t.Fatalf("error text = %q, want %q", err, "summary: connection refused")
	}
}`,
      },
      expectedOutputDescription: 'All three tests pass: a fake source, the real database type, and error wrapping.',
    },
  ],
  summary: [
    'Everything exported is a promise; export the minimum and keep invariant-carrying fields unexported.',
    'Go forbids import cycles; break them with a consumer-defined interface or by moving shared types down.',
    'Accept small interfaces, return concrete exported types.',
    'Doc comments sit directly above declarations, start with the name, and render in go doc and pkg.go.dev.',
    'Example functions with // Output: are documentation that go test checks.',
  ],
  furtherReading: [
    { title: 'Go Doc Comments', url: 'https://go.dev/doc/comment', kind: 'official' },
    { title: 'Go blog: Testable Examples in Go', url: 'https://go.dev/blog/examples', kind: 'blog' },
    { title: 'Package testing: Examples', url: 'https://pkg.go.dev/testing#hdr-Examples', kind: 'package' },
    { title: 'Go Code Review Comments: Interfaces', url: 'https://go.dev/wiki/CodeReviewComments#interfaces', kind: 'official' },
    { title: 'Language spec: Exported identifiers', url: 'https://go.dev/ref/spec#Exported_identifiers', kind: 'spec' },
  ],
  thinking: {
    model: md(
      "Every exported name is a promise you cannot take back without breaking someone, and every import is an arrow that must never close a loop. Design the package from the caller's chair: what is the smallest promise that lets them do their job?",
    ),
    questions: [
      'Who calls this package, and what is the one job they need from it?',
      'Which fields carry an invariant that a caller could break if they could touch them?',
      'If I export this name, am I ready to support it unchanged for years?',
      'Which package needs this behaviour, and should that package own the interface?',
      'Can a reader learn how to use this from `go doc` and one Example alone?',
    ],
    approach: [
      'Write the call site first: the three or four lines a caller would type, before the package itself.',
      'Export only what that call site touches; start everything else unexported.',
      'Put invariant-carrying state behind a constructor and methods, and make the zero value either useful or hard to misuse.',
      'When two packages need each other, declare a small interface in the consumer, or move the shared types into a lower package both can import.',
      'Write the doc comment and a runnable Example; if they are hard to write, the API is probably too big or too clever.',
    ],
    rulesOfThumb: [
      'Accept interfaces, return concrete types. Exceptions: returning `error`, or a constructor that deliberately hides several implementations behind one behaviour.',
      'Exporting later is free; unexporting later is a breaking change. When unsure, leave it unexported.',
      'A one- or two-method interface declared next to its only user is usually the right size; an interface declared next to its implementation "for mocking" usually is not.',
      'An import cycle is a design signal: two packages that need each other are often one package, or share a concept that wants its own home.',
    ],
    misconceptions: [
      {
        myth: 'Exporting struct fields is friendlier because callers get more flexibility.',
        reality: 'It freezes your representation and lets callers break invariants. Methods give callers what they need while the guarantees stay with you.',
      },
      {
        myth: 'A package should ship an interface for each of its types so others can mock them.',
        reality: 'Go interfaces are satisfied implicitly, so the consumer can declare exactly the methods it uses. Producer-side interfaces tend to grow and to cause import cycles.',
      },
    ],
    models: ['boundaries-and-contracts', 'small-interfaces', 'reversible-decisions'],
  },
}
