import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l7a.ts'

export const lesson: Lesson = {
  id: 'l7-clean-architecture-principles',
  moduleId: 'l7-m01-clean-architecture',
  title: 'The dependency rule',
  minutes: 16,
  glossary: ['sd-dependency-rule', 'sd-clean-architecture', 'sd-dependency-inversion', 'sd-port', 'sd-adapter', 'sd-composition-root'],
  objectives: [
    'State the dependency rule: source-code dependencies point inward, toward business rules',
    'Place entities, use cases, adapters and delivery code in the right ring of a Go service',
    'Use a Go interface owned by the use case to reverse the arrow between business logic and storage',
    'Map domain errors to transport responses at the edge, not inside the domain',
    'Test a use case with an in-memory fake instead of a database',
  ],
  skills: ['production', 'interfaces', 'testing'],
  intro: md(
    "Most services start as handlers that parse JSON, run SQL and apply business rules in one function. That works until you want to test a rule without a database, add a second entry point (a CLI, a queue consumer, gRPC), or swap the storage. Then every change touches everything.",
    "**Clean architecture** (Robert C. Martin's name for an idea shared with hexagonal and onion architecture) organizes code in rings. The center holds **entities**: the business rules that would exist even without software. Around them sit **use cases**: what the application does (\"lend a book\"). The outer rings hold **adapters** (SQL, HTTP, message queues) and frameworks.",
    "The one rule that makes it work is the **dependency rule**: *source-code dependencies point only inward*. Inner code never names anything in an outer ring: no `database/sql`, no `net/http`, no JSON tags required by an API. Outer code depends on inner code, never the reverse. In Go the tool that makes this possible is the interface, which the inner ring declares and the outer ring satisfies implicitly.",
    "This lesson is the Go-specific half of the story. The architecture-level comparison of layered, hexagonal and clean styles lives in the system design track: [Clean architecture and the dependency rule](/lesson/b2-arch-clean-dependency-rule) and [Layered and hexagonal architecture](/lesson/b2-arch-layered-hexagonal).",
  ),
  analogy: md(
    "Think of a country's constitution and its government agencies. The constitution (entities) doesn't mention any agency, office building or software system. Laws (use cases) refer to the constitution and say *what* must happen, like \"a citizen may renew a passport\", but not which printer is used. Agencies and their tools (adapters) are built to satisfy the laws. You can replace the printer, move the office or add an online form without amending the constitution. If the constitution named a specific printer model, every printer upgrade would require a constitutional amendment.",
  ),
  visual: {
    spec: {
      kind: 'http',
      props: {
        routes: ['POST /loans', 'POST /returns'],
        middleware: ['logging'],
        withDB: true,
      },
    },
    caption: md(
      "Send a request through the server and watch it travel **outward → inward → outward**. The handler (delivery ring) decodes the request and calls a use case; the use case loads an entity through a port and asks it to apply a rule; the repository adapter (infrastructure ring) is the only code that talks to the database. Call direction goes in and back out, but **source-code dependencies only point inward**: the handler imports the use case, the adapter imports the domain types, and the domain imports neither.",
    ),
  },
  internals: md(
    "### What Go itself guarantees",
    "- **Spec guarantee:** a package may not import itself, directly or indirectly. The import graph is a DAG, so `go build` rejects a cycle such as `domain → postgres → domain` with `import cycle not allowed`. The dependency rule is a stricter, *chosen* direction for that DAG.\n- **Spec guarantee:** a type implements an interface if its method set contains the interface's methods. There is no `implements` clause, so the adapter does not need to import the package that declares the interface. Only the code that *assigns* the adapter to the interface (usually `main`) sees both.\n- **Spec guarantee:** identifiers starting with a lower-case letter are not visible outside their package, which lets the domain hide fields that must only change through methods.",
    "### How the arrow gets reversed",
    "Without inversion the use case would call the database code directly, so it would import it: `app → postgres`. Clean architecture flips this: the use case declares the small interface it needs (`BookStore`), and the Postgres package provides a type with matching methods. Now the arrows are `postgres → domain` (for the `Book` type) and `main → app, postgres` (for wiring). Control still flows from the use case into the database at run time; only the *compile-time* dependency changed direction. That is what \"dependency inversion\" means.",
    "### A typical Go layout",
    fence(`library/
  cmd/libraryd/main.go        // composition root: builds adapters, injects them
  internal/
    loan/                     // entities + use cases + the ports they own
      book.go                 // Book, Lend, Return, ErrAlreadyLoaned
      service.go              // LendBook, ReturnBook, type BookStore interface
    postgres/                 // driven adapter: implements loan.BookStore
    httpapi/                  // driving adapter: HTTP handlers calling loan.*`, 'text'),
    "Notice there are no `entities/`, `usecases/`, `interfaces/` folders. Go packages are named for what they *provide*, and the rings are expressed through import direction, not folder names. The next lesson covers that in detail.",
  ),
  deepDive: md(
    "### Errors are part of the domain's API",
    "Domain errors like `ErrAlreadyLoaned` are declared in the inner ring and wrapped with `%w` as they travel outward. The delivery adapter uses `errors.Is` to map them to `409 Conflict` or a gRPC `codes.FailedPrecondition`. The reverse is a leak: if the domain returned `sql.ErrNoRows`, every caller would have to know which database you use. Adapters translate infrastructure errors into domain errors (`ErrNotFound`) at the boundary.",
    "### What the rule does *not* demand",
    "- It doesn't require an interface for every type. Entities and value objects are concrete structs; only the *boundaries* to infrastructure need interfaces.\n- It doesn't require separate DTOs at every ring. Copying a struct across four layers just to rename fields is cost without benefit in most Go services.\n- It doesn't forbid the standard library in the domain. `time`, `errors`, `strings` and `fmt` are stable and side-effect free; `net/http` and `database/sql` are the ones to keep out.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"errors"
	"fmt"
	"strings"
)

// ---- domain: entities and their rules (imports nothing from outer rings) ----

var (
	ErrNotFound      = errors.New("book not found")
	ErrAlreadyLoaned = errors.New("book already on loan")
)

type Book struct {
	ID       string
	Title    string
	OnLoanTo string
}

func (b *Book) Lend(member string) error {
	if b.OnLoanTo != "" {
		return ErrAlreadyLoaned
	}
	b.OnLoanTo = member
	return nil
}

// ---- use case: declares the port it needs ----

type BookStore interface {
	Get(id string) (Book, error)
	Save(b Book) error
}

type LendBook struct {
	Books BookStore
}

func (uc LendBook) Execute(bookID, member string) error {
	b, err := uc.Books.Get(bookID)
	if err != nil {
		return fmt.Errorf("lend %s: %w", bookID, err)
	}
	if err := b.Lend(member); err != nil {
		return fmt.Errorf("lend %s: %w", bookID, err)
	}
	return uc.Books.Save(b)
}

// ---- infrastructure: an adapter that satisfies the port ----

type memStore struct{ books map[string]Book }

func (s *memStore) Get(id string) (Book, error) {
	b, ok := s.books[id]
	if !ok {
		return Book{}, ErrNotFound
	}
	return b, nil
}

func (s *memStore) Save(b Book) error {
	s.books[b.ID] = b
	return nil
}

// ---- delivery: translates text commands to use-case calls ----

func handle(uc LendBook, cmd string) string {
	f := strings.Fields(cmd)
	if len(f) != 3 || f[0] != "lend" {
		return "400 bad command"
	}
	err := uc.Execute(f[1], f[2])
	switch {
	case err == nil:
		return "200 ok"
	case errors.Is(err, ErrNotFound):
		return "404 " + err.Error()
	case errors.Is(err, ErrAlreadyLoaned):
		return "409 " + err.Error()
	default:
		return "500 internal error"
	}
}

// ---- composition root: the only place that knows every ring ----

func main() {
	store := &memStore{books: map[string]Book{
		"b1": {ID: "b1", Title: "The Go Programming Language"},
	}}
	uc := LendBook{Books: store}

	for _, cmd := range []string{"lend b1 ada", "lend b1 bob", "lend b9 ada", "renew b1"} {
		fmt.Printf("%-12s -> %s\\n", cmd, handle(uc, cmd))
	}
	fmt.Println("b1 on loan to:", store.books["b1"].OnLoanTo)
}`,
    expectedOutput: `lend b1 ada  -> 200 ok
lend b1 bob  -> 409 lend b1: book already on loan
lend b9 ada  -> 404 lend b9: book not found
renew b1     -> 400 bad command
b1 on loan to: ada`,
  },
  walkthrough: [
    { lines: [9, 28], text: "The **domain** ring. `Book.Lend` holds the business rule (a book can't be lent twice) and reports violations with domain errors. Nothing here mentions storage or transport." },
    { lines: [30, 50], text: "The **use case** ring. `LendBook` orchestrates: load, apply the rule, save. It declares `BookStore`, the port it needs, so it depends on an abstraction it owns rather than on a database package. Errors are wrapped with `%w` so callers can still match them." },
    { lines: [52, 67], text: "The **infrastructure** ring. `memStore` never mentions `BookStore`; it just has `Get` and `Save` with the right signatures, so `*memStore` satisfies the interface implicitly. A Postgres adapter would look the same, translating `sql.ErrNoRows` into `ErrNotFound`." },
    { lines: [69, 87], text: "The **delivery** ring. `handle` parses input, calls the use case and maps domain errors to status codes with `errors.Is`. It doesn't know a map, or a database, is behind the port." },
    { lines: [89, 99], text: "`main` is the **composition root**: the only function that sees every ring. It builds the adapter, injects it into the use case and drives four commands. The second `lend` hits the domain rule (409), the third hits the adapter's not-found (404), and the fourth never reaches the use case (400)." },
  ],
  mistakes: [
    {
      title: 'The domain imports infrastructure',
      wrong: `package loan

import "database/sql"

func (b *Book) Lend(db *sql.DB, member string) error {
	_, err := db.Exec("UPDATE books SET on_loan_to=$1 WHERE id=$2", member, b.ID)
	return err
}`,
      right: `package loan

func (b *Book) Lend(member string) error {
	if b.OnLoanTo != "" {
		return ErrAlreadyLoaned
	}
	b.OnLoanTo = member
	return nil
}`,
      explanation: "The rule \"a book can't be lent twice\" is now untestable without a database, and every caller of `Lend` drags in `database/sql`. Keep the rule pure and let a use case persist the result through a port.",
    },
    {
      title: 'Returning infrastructure errors from the core',
      wrong: `func (s *pgStore) Get(id string) (Book, error) {
	var b Book
	err := s.db.QueryRow(q, id).Scan(&b.ID, &b.Title, &b.OnLoanTo)
	return b, err // sql.ErrNoRows escapes to the use case and the handler
}`,
      right: `func (s *pgStore) Get(id string) (Book, error) {
	var b Book
	err := s.db.QueryRow(q, id).Scan(&b.ID, &b.Title, &b.OnLoanTo)
	if errors.Is(err, sql.ErrNoRows) {
		return Book{}, loan.ErrNotFound
	}
	return b, err
}`,
      explanation: "If the handler has to check `sql.ErrNoRows` to return 404, the transport layer now depends on the database layer and the dependency rule is broken in a way the compiler can't see. Translate at the adapter boundary.",
    },
    {
      title: 'Declaring the port in the adapter package',
      wrong: `package postgres

type BookStore interface { Get(id string) (loan.Book, error); Save(loan.Book) error }

type Store struct{ db *sql.DB }`,
      right: `package loan

// BookStore is what the lending use cases need from storage.
type BookStore interface {
	Get(id string) (Book, error)
	Save(b Book) error
}`,
      explanation: "If `loan` uses `postgres.BookStore`, then `loan` imports `postgres`, and since `postgres` imports `loan` for the `Book` type, the build fails with `import cycle not allowed`. Even without a cycle, the arrow would point outward. The consumer owns the interface.",
    },
  ],
  bestPractices: [
    "Put business rules in plain structs and methods that import only stable standard library packages.",
    "Let the use case declare the narrow interface it needs; adapters satisfy it implicitly.",
    "Translate errors at each boundary: infrastructure errors become domain errors in adapters, domain errors become status codes in delivery code.",
    "Wire everything in `main` (or a `run` function it calls); it is the one place allowed to know every package.",
    "Apply the rule where it pays: services with real business logic and more than one entry point or store. A 200-line CRUD tool doesn't need four rings.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'Which statement best describes the dependency rule?',
      options: [
        'Inner rings call outer rings only through goroutines',
        'Source-code dependencies point inward: inner code never names outer-ring packages',
        'Every package must depend on an interface instead of a struct',
        'Run-time calls may only flow from the outside in',
      ],
      answer: 1,
      explanation: "The rule is about *compile-time* dependencies (imports and names). Run-time calls still flow from the use case out to the database; the interface lets that happen without the use case importing the database package.",
    },
    {
      kind: 'findbug',
      prompt: 'This file is in the `loan` package (the domain). Click the line that breaks the dependency rule.',
      code: `package loan

import (
	"errors"
	"net/http"
)

var ErrAlreadyLoaned = errors.New("book already on loan")

func (b *Book) Lend(member string) (int, error) {
	if b.OnLoanTo != "" {
		return http.StatusConflict, ErrAlreadyLoaned
	}
	b.OnLoanTo = member
	return http.StatusOK, nil
}`,
      bugLines: [5, 12],
      explanation: "The domain now knows about HTTP status codes, so a gRPC or CLI entry point would have to translate HTTP codes too. Return only the error; the HTTP adapter maps `ErrAlreadyLoaned` to 409 with `errors.Is`.",
    },
    {
      kind: 'predict',
      prompt: 'The use case wraps errors as they move outward. What does this print?',
      code: `package main

import (
	"errors"
	"fmt"
)

var ErrNotFound = errors.New("not found")

type store struct{}

func (store) Get(id string) error { return ErrNotFound }

func lend(s store, id string) error {
	if err := s.Get(id); err != nil {
		return fmt.Errorf("lend %s: %w", id, err)
	}
	return nil
}

func main() {
	err := lend(store{}, "b7")
	fmt.Println(err)
	fmt.Println(errors.Is(err, ErrNotFound), err == ErrNotFound)
}`,
      answer: `lend b7: not found
true false`,
      explanation: "`%w` keeps the domain error in the chain, so `errors.Is` finds it while `==` compares against the wrapper and fails. This is why delivery code should match with `errors.Is`.",
    },
    {
      kind: 'mcq',
      prompt: 'The `loan` package declares `type BookStore interface`. Which package should import which?',
      options: [
        '`loan` imports `postgres`, `postgres` imports nothing',
        '`postgres` imports `loan` (for `Book`), `main` imports both; `loan` imports neither',
        '`postgres` imports `loan`, and `loan` imports `postgres` to construct it',
        'Both import a shared `interfaces` package',
      ],
      answer: 1,
      explanation: "The adapter depends on the domain types it stores, and `main` wires them together. If `loan` imported `postgres` too, the compiler would reject the import cycle.",
    },
  ],
  exercises: [
    {
      id: 'l7-clean-architecture-principles-ex1',
      title: 'The ReturnBook use case',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "Add returning to the library core, without touching any storage code.",
        "1. Implement `(*Book).Return(member string) error`: if the book is not on loan, return `ErrNotOnLoan`; if it is on loan to someone else, return `ErrNotBorrower`; otherwise clear `OnLoanTo`.\n2. Implement `ReturnBook.Execute(bookID, member string) error`: load the book through the `BookStore` port, apply `Return`, and save it. Wrap errors with `fmt.Errorf(\"return %s: %w\", bookID, err)` so callers can still use `errors.Is`. Don't save when the rule fails.",
        "The tests use an in-memory fake that counts saves.",
      ),
      starter: `package main

import (
	"errors"
	"fmt"
)

var (
	ErrNotFound    = errors.New("book not found")
	ErrNotOnLoan   = errors.New("book is not on loan")
	ErrNotBorrower = errors.New("book is on loan to someone else")
)

type Book struct {
	ID       string
	OnLoanTo string
}

// Return ends the loan if member is the current borrower.
func (b *Book) Return(member string) error {
	// TODO: enforce the two rules, then clear OnLoanTo
	return nil
}

type BookStore interface {
	Get(id string) (Book, error)
	Save(b Book) error
}

type ReturnBook struct {
	Books BookStore
}

func (uc ReturnBook) Execute(bookID, member string) error {
	// TODO: Get, Return, Save; wrap errors with "return <id>: %w"
	return nil
}

func main() {
	fmt.Println("run the tests")
}`,
      solution: `package main

import (
	"errors"
	"fmt"
)

var (
	ErrNotFound    = errors.New("book not found")
	ErrNotOnLoan   = errors.New("book is not on loan")
	ErrNotBorrower = errors.New("book is on loan to someone else")
)

type Book struct {
	ID       string
	OnLoanTo string
}

// Return ends the loan if member is the current borrower.
func (b *Book) Return(member string) error {
	switch b.OnLoanTo {
	case "":
		return ErrNotOnLoan
	case member:
		b.OnLoanTo = ""
		return nil
	default:
		return ErrNotBorrower
	}
}

type BookStore interface {
	Get(id string) (Book, error)
	Save(b Book) error
}

type ReturnBook struct {
	Books BookStore
}

func (uc ReturnBook) Execute(bookID, member string) error {
	b, err := uc.Books.Get(bookID)
	if err != nil {
		return fmt.Errorf("return %s: %w", bookID, err)
	}
	if err := b.Return(member); err != nil {
		return fmt.Errorf("return %s: %w", bookID, err)
	}
	return uc.Books.Save(b)
}

func main() {
	fmt.Println("run the tests")
}`,
      hints: [
        "`Return` is pure domain logic: a `switch b.OnLoanTo` with cases `\"\"`, `member` and `default` covers all three outcomes.",
        "`Execute` mirrors `LendBook.Execute` from the example: Get, apply the rule, Save.",
        "Return early on every error so that `Save` is only called after the rule succeeded.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"errors"
	"strings"
	"testing"
)

type fakeStore struct {
	books map[string]Book
	saves int
}

func (f *fakeStore) Get(id string) (Book, error) {
	b, ok := f.books[id]
	if !ok {
		return Book{}, ErrNotFound
	}
	return b, nil
}

func (f *fakeStore) Save(b Book) error {
	f.saves++
	f.books[b.ID] = b
	return nil
}

func newFake() *fakeStore {
	return &fakeStore{books: map[string]Book{
		"b1": {ID: "b1", OnLoanTo: "ada"},
		"b2": {ID: "b2"},
	}}
}

func TestBookReturn(t *testing.T) {
	b := Book{ID: "x", OnLoanTo: "ada"}
	if err := b.Return("bob"); !errors.Is(err, ErrNotBorrower) {
		t.Fatalf("Return by non-borrower: got %v, want ErrNotBorrower", err)
	}
	if b.OnLoanTo != "ada" {
		t.Fatalf("failed Return changed OnLoanTo to %q", b.OnLoanTo)
	}
	if err := b.Return("ada"); err != nil {
		t.Fatalf("Return by borrower: %v", err)
	}
	if b.OnLoanTo != "" {
		t.Fatalf("OnLoanTo = %q after return, want empty", b.OnLoanTo)
	}
	if err := b.Return("ada"); !errors.Is(err, ErrNotOnLoan) {
		t.Fatalf("second Return: got %v, want ErrNotOnLoan", err)
	}
}

func TestReturnBookUseCase(t *testing.T) {
	f := newFake()
	uc := ReturnBook{Books: f}
	if err := uc.Execute("b1", "ada"); err != nil {
		t.Fatalf("Execute: %v", err)
	}
	if f.books["b1"].OnLoanTo != "" || f.saves != 1 {
		t.Fatalf("after return: OnLoanTo=%q saves=%d, want empty and 1", f.books["b1"].OnLoanTo, f.saves)
	}
}

func TestReturnBookErrors(t *testing.T) {
	cases := []struct {
		id, member string
		want       error
	}{
		{"b9", "ada", ErrNotFound},
		{"b2", "ada", ErrNotOnLoan},
		{"b1", "bob", ErrNotBorrower},
	}
	for _, c := range cases {
		f := newFake()
		err := ReturnBook{Books: f}.Execute(c.id, c.member)
		if !errors.Is(err, c.want) {
			t.Errorf("Execute(%s, %s) = %v, want %v", c.id, c.member, err, c.want)
			continue
		}
		if !strings.HasPrefix(err.Error(), "return "+c.id+": ") {
			t.Errorf("error %q is not wrapped with %q", err, "return "+c.id+": ")
		}
		if f.saves != 0 {
			t.Errorf("Execute(%s, %s) saved %d times after an error, want 0", c.id, c.member, f.saves)
		}
	}
}`,
      },
      expectedOutputDescription: 'All three tests pass.',
    },
  ],
  summary: [
    'Clean architecture arranges code in rings: entities, use cases, adapters, delivery.',
    'The dependency rule: source-code dependencies point inward only; run-time calls may still go outward.',
    'In Go the inner ring declares a small interface and outer adapters satisfy it implicitly, so no import points outward.',
    'Translate errors at every boundary: infrastructure to domain in adapters, domain to status codes in delivery.',
    'main is the composition root, the only code that knows every ring.',
  ],
  furtherReading: [
    { title: 'Robert C. Martin: The Clean Architecture', url: 'https://blog.cleancoder.com/uncle-bob/2012/08/13/the-clean-architecture.html', kind: 'blog', note: 'The original 2012 article with the concentric-rings diagram.' },
    { title: 'Language spec: Import declarations', url: 'https://go.dev/ref/spec#Import_declarations', kind: 'spec', note: 'Why import cycles are illegal.' },
    { title: 'Organizing a Go module', url: 'https://go.dev/doc/modules/layout', kind: 'official' },
    { title: 'Go blog: Working with Errors in Go 1.13', url: 'https://go.dev/blog/go1.13-errors', kind: 'blog', note: 'Wrapping with %w and matching with errors.Is.' },
  ],
  thinking: {
    model:
      'Draw the arrows of imports, not of calls. Calls may flow outward (a use case reaches the database through an interface), but every import arrow must point toward the business rules, so those rules can be read, tested and kept while the database, framework and queue around them come and go.',
    questions: [
      'If I deleted the database driver and the HTTP packages, would the business rules still compile?',
      'Which package declares the interface between this use case and its storage?',
      'Which errors cross this boundary: domain errors, or driver errors leaking through?',
      'Where is the one place that knows every concrete type?',
      'Is this rule a business rule, or a delivery detail such as a status code or a JSON field name?',
    ],
    approach: [
      'List the imports of the core packages; every infrastructure import is a violation to fix.',
      'For each outward call, declare a small interface in the use case package and let the adapter satisfy it.',
      'Translate errors at each edge: driver errors to domain errors in the adapter, domain errors to status codes in the handler.',
      'Construct everything in main and pass it in.',
      'Test the use case with an in-memory fake to prove the core stands on its own.',
    ],
    rulesOfThumb: [
      'Core packages never import database/sql, net/http or a framework.',
      'Interfaces live with the code that calls them, not the code that implements them.',
      'An ErrNotFound belongs to the domain; sql.ErrNoRows never leaves the adapter.',
      'For a small CRUD service the rings may cost more than they save; apply the rule where real business rules live.',
    ],
    misconceptions: [
      {
        myth: 'The dependency rule means inner code can never call outer code.',
        reality: 'Calls go outward all the time; the rule is about source imports, and interfaces let those point inward.',
      },
      {
        myth: 'Clean architecture requires four layers of packages.',
        reality: 'It requires only that imports point inward; one feature package plus adapters can satisfy it.',
      },
    ],
    models: ['boundaries-and-contracts', 'small-interfaces', 'invariants-first'],
  },
}
