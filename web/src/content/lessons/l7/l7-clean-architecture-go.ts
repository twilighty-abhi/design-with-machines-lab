import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l7a.ts'

export const lesson: Lesson = {
  id: 'l7-clean-architecture-go',
  moduleId: 'l7-m01-clean-architecture',
  title: 'Clean architecture the Go way',
  minutes: 14,
  glossary: ['sd-clean-architecture', 'sd-dependency-rule', 'consumer-side-interface', 'accept-interfaces', 'internal-package', 'test-double'],
  objectives: [
    'Declare small interfaces in the consuming package, sized to what that consumer calls',
    'Let one concrete adapter satisfy several consumer interfaces without knowing about them',
    'Choose between package-per-layer and package-per-feature layouts',
    'Recognize over-abstraction: interfaces with one implementation and no test seam, DTO copies, pass-through layers',
    'Decide when clean architecture is overkill for a Go program',
  ],
  skills: ['production', 'interfaces'],
  intro: md(
    "Clean architecture books are mostly written with Java or C# in mind: an `IBookRepository` next to `BookRepositoryImpl`, a `usecases` project, mappers between four model classes. Transplanted into Go, that produces code reviewers push back on: interfaces nobody substitutes, packages named `interfaces` and `models`, and a handler that needs six files to change a field.",
    "Go keeps the *idea*, dependencies pointing at business rules, and drops most of the ceremony. Three language features do the work. **Implicit interfaces** let the consumer declare exactly the methods it needs, after the fact. **Packages** are the unit of encapsulation, so a feature package can hide its internals with lower-case names. And **`internal/`** directories let the toolchain enforce who may import what.",
    "The result is usually fewer layers: a feature package holding entities, use cases and the ports they own; adapter packages at the edges; and `main` wiring them together.",
  ),
  analogy: md(
    "A Java-style interface is a job description written by the employee: \"I can do these twelve things\", posted before anyone needs them. A Go consumer-defined interface is a job ad written by the employer: \"we need someone who can drive a forklift\". Any applicant with a forklift licence qualifies, whatever else they can do, and nobody had to predict the ad when they got the licence.",
  ),
  visual: {
    spec: {
      kind: 'interface',
      props: {
        interfaces: [
          { name: 'loan.BookStore', methods: [{ sig: 'Get(id string) (Book, error)' }, { sig: 'Save(b Book) error' }] },
          { name: 'report.BookLister', methods: [{ sig: 'List() ([]Book, error)' }] },
          { name: 'admin.BookDeleter', methods: [{ sig: 'Delete(id string) error' }] },
        ],
        types: [
          {
            name: 'postgres.Store',
            methods: [
              { sig: 'Get(id string) (Book, error)', receiver: 'pointer' },
              { sig: 'Save(b Book) error', receiver: 'pointer' },
              { sig: 'List() ([]Book, error)', receiver: 'pointer' },
              { sig: 'Delete(id string) error', receiver: 'pointer' },
            ],
          },
          {
            name: 'reportFake',
            methods: [{ sig: 'List() ([]Book, error)', receiver: 'value' }],
          },
        ],
      },
    },
    caption: md(
      "Three consumer packages each declare the interface they need, one to two methods. The single concrete `*postgres.Store` satisfies all three without importing or naming any of them. The test fake for the report package only needs `List`, so it is three lines long instead of a stub of every repository method. Try connecting `postgres.Store` (the value, not the pointer): its methods have pointer receivers, so only `*postgres.Store` qualifies.",
    ),
  },
  internals: md(
    "### Why consumer-defined interfaces work in Go",
    "- **Spec guarantee:** interface satisfaction is structural. `*postgres.Store` implements `report.BookLister` because its method set contains `List() ([]Book, error)`; neither package mentions the other.\n- **Spec guarantee:** a value can be asserted to *another* interface at run time (`v.(io.Closer)`), so a consumer can ask for optional capabilities without widening its main interface.\n- **Toolchain rule:** a package under `.../internal/...` may only be imported by code rooted at the parent of `internal`. The `go` command enforces it with `use of internal package ... not allowed`.",
    "### Package-per-layer vs package-per-feature",
    fence(`by layer (avoid)                 by feature (prefer)
  handlers/  loans.go books.go    loan/      book.go service.go (ports here)
  services/  loans.go books.go    catalog/   ...
  repos/     loans.go books.go    postgres/  loans.go books.go
  models/    loan.go book.go      httpapi/   loans.go books.go`, 'text'),
    "Layer packages force every type to be exported (handlers must see services, services must see models), they change together for every feature, and a `models` package becomes a magnet for unrelated types. Feature packages keep the rule and its data together, export only the use-case API, and let adapters be grouped by technology at the edges.",
    "### Keep the number of layers honest",
    "A layer earns its place when it hides a decision that could change independently. A handler that only calls `service.Get`, which only calls `repo.Get`, which only calls the database, is three pass-through layers hiding nothing. Start with handler → feature package → adapter, and add a layer when a real reason appears.",
  ),
  deepDive: md(
    "### When it is overkill",
    "- A CLI or a small internal tool with one entry point and no stored state: plain functions in `package main` are fine.\n- A CRUD service where the \"business logic\" is validation: a handler plus a store type is usually enough. Add a port when you need a test seam or a second store.\n- A prototype you may throw away: structure for speed, then refactor once the domain is understood. Extracting a port later is a small, mechanical change in Go precisely because interfaces are implicit.",
    "### Signs you over-abstracted",
    "- An interface with exactly one implementation and no fake, declared next to that implementation.\n- `FooService` + `FooServiceImpl` + `NewFooService() FooService` that returns the interface, hiding concrete methods from callers.\n- Mappers copying identical structs between `dto`, `model` and `entity` packages.\n- Packages named `interfaces`, `types`, `common` or `utils`.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"errors"
	"fmt"
	"sort"
)

type Book struct {
	ID, Title string
}

// ---- adapter: one concrete store with everything storage can do ----

type Store struct{ books map[string]Book }

func NewStore() *Store { return &Store{books: map[string]Book{}} }

func (s *Store) Get(id string) (Book, error) {
	b, ok := s.books[id]
	if !ok {
		return Book{}, errors.New("not found")
	}
	return b, nil
}
func (s *Store) Save(b Book) error { s.books[b.ID] = b; return nil }
func (s *Store) Delete(id string) error {
	delete(s.books, id)
	return nil
}
func (s *Store) List() ([]Book, error) {
	out := make([]Book, 0, len(s.books))
	for _, b := range s.books {
		out = append(out, b)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].ID < out[j].ID })
	return out, nil
}

// ---- consumer 1: the catalog only reads and writes single books ----

type BookStore interface {
	Get(id string) (Book, error)
	Save(b Book) error
}

func Rename(s BookStore, id, title string) error {
	b, err := s.Get(id)
	if err != nil {
		return err
	}
	b.Title = title
	return s.Save(b)
}

// ---- consumer 2: the report only lists ----

type BookLister interface {
	List() ([]Book, error)
}

func Titles(l BookLister) []string {
	books, _ := l.List()
	var t []string
	for _, b := range books {
		t = append(t, b.Title)
	}
	return t
}

// a fake for consumer 2 needs one method, not four
type fixedList []Book

func (f fixedList) List() ([]Book, error) { return f, nil }

// compile-time checks that the adapter fits both consumers
var (
	_ BookStore  = (*Store)(nil)
	_ BookLister = (*Store)(nil)
)

func main() {
	s := NewStore()
	s.Save(Book{"b2", "Concurrency in Go"})
	s.Save(Book{"b1", "The Go Programming Language"})

	fmt.Println(Rename(s, "b2", "Concurrency in Go, 2nd ed."))
	fmt.Println(Rename(s, "b9", "?"))
	fmt.Println(Titles(s))
	fmt.Println(Titles(fixedList{{"x", "Fake Book"}}))
}`,
    expectedOutput: `<nil>
not found
[The Go Programming Language Concurrency in Go, 2nd ed.]
[Fake Book]`,
  },
  walkthrough: [
    { lines: [13, 38], text: "One concrete adapter, `*Store`, with four methods. It returns a concrete pointer from `NewStore` (\"return structs\") and declares no interfaces. `List` sorts so the output doesn't depend on map order." },
    { lines: [40, 54], text: "The catalog consumer declares `BookStore` with only the two methods `Rename` calls. It can't accidentally `Delete`, and its fakes only need `Get` and `Save`." },
    { lines: [56, 69], text: "The report consumer declares a one-method `BookLister`. Different consumers, different interfaces, same adapter." },
    { lines: [71, 74], text: "Because the report port is one method, a fake can be a named slice type with one method. No mocking library needed." },
    { lines: [76, 80], text: "`var _ I = (*T)(nil)` asks the compiler to prove `*Store` satisfies both interfaces, without allocating anything. If someone renames `List`, the build fails here, not at a distant call site." },
    { lines: [82, 91], text: "`main` passes the same `*Store` to both consumers. Renaming an unknown id returns the store's error; `Titles` works with the real store and with the fake." },
  ],
  mistakes: [
    {
      title: 'Interface next to its only implementation, returned from the constructor',
      wrong: `package postgres

type BookRepository interface {
	Get(id string) (loan.Book, error)
	Save(b loan.Book) error
	List() ([]loan.Book, error)
	Delete(id string) error
	Count() (int, error)
}

func NewBookRepository(db *sql.DB) BookRepository { return &bookRepo{db} }`,
      right: `package postgres

type Store struct{ db *sql.DB }

func NewStore(db *sql.DB) *Store { return &Store{db} }

// consumers (loan, report, admin) declare the subsets they need`,
      explanation: "Returning the interface hides any method not on it, forces every fake to implement five methods, and couples every consumer to the full surface. Return the concrete type and let consumers define small interfaces.",
    },
    {
      title: 'A port that leaks the adapter\'s types',
      wrong: `type BookStore interface {
	Query(sql string, args ...any) (*sql.Rows, error)
}`,
      right: `type BookStore interface {
	Get(id string) (Book, error)
	Save(b Book) error
}`,
      explanation: "An interface that speaks SQL is not an abstraction over storage; the use case still writes SQL and imports `database/sql`. Name ports in the domain's language and return domain types.",
    },
    {
      title: 'Layer packages that import each other',
      wrong: `// models imports services for a helper, services imports models for types
package models

import "example.com/library/services"`,
      right: `// one feature package owns its types and logic
package loan`,
      explanation: md(
        "Splitting by layer makes cycles likely, and Go refuses them at build time:",
        fence(`package example.com/library/models
	imports example.com/library/services from models.go
	imports example.com/library/models from services.go: import cycle not allowed`, 'text'),
        "Grouping by feature keeps the types and the code that uses them in one package.",
      ),
    },
  ],
  bestPractices: [
    "Declare interfaces in the package that calls them, with only the methods that package uses.",
    "Return concrete types from constructors; consumers can always narrow them to an interface.",
    "Organize by feature (`loan`, `catalog`) with adapters grouped by technology (`postgres`, `httpapi`) at the edges.",
    "Put packages that only your module should use under `internal/` so the toolchain enforces the boundary.",
    "Add a layer or an interface when there is a second implementation or a test seam to justify it, not in advance.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'Where should `type BookLister interface { List() ([]Book, error) }` be declared?',
      options: [
        'In the `postgres` package next to the type that implements it',
        'In a shared `interfaces` package imported by everyone',
        'In the package that calls `List`, such as `report`',
        'In `main`, since it does the wiring',
      ],
      answer: 2,
      explanation: "The consumer knows which methods it needs. Declaring the interface there keeps it small and keeps the dependency arrow pointing from the adapter toward the core.",
    },
    {
      kind: 'predict',
      prompt: 'Consumers can probe for optional capabilities. What is printed?',
      code: `package main

import "fmt"

type Lister interface{ List() []string }
type Deleter interface{ Delete(id string) }

type Store struct{}

func (*Store) List() []string   { return nil }
func (*Store) Delete(id string) {}

type fake struct{}

func (fake) List() []string { return nil }

func main() {
	var a Lister = &Store{}
	var b Lister = fake{}
	_, okA := a.(Deleter)
	_, okB := b.(Deleter)
	fmt.Println(okA, okB)
}`,
      answer: 'true false',
      explanation: "A type assertion to another interface checks the *dynamic* type's method set. `*Store` also has `Delete`; `fake` does not. This is how `io.Copy` checks for `WriterTo` without widening `io.Reader`.",
    },
    {
      kind: 'findbug',
      prompt: 'This port is meant to keep the use case independent of storage. Click the line that defeats it.',
      code: `package loan

type BookStore interface {
	Get(id string) (Book, error)
	Save(b Book) error
	Tx() *sql.Tx
}

func (uc LendBook) Execute(id, member string) error {
	b, err := uc.Books.Get(id)
	if err != nil {
		return err
	}
	return uc.Books.Save(b)
}`,
      bugLines: [6],
      explanation: "`Tx() *sql.Tx` makes the domain package import `database/sql` and lets use cases bypass the port. If a use case needs atomicity, express it in domain terms, for example `WithinTx(func(BookStore) error) error`, implemented by the adapter.",
    },
    {
      kind: 'mcq',
      prompt: 'A 300-line internal CLI reads a CSV and prints a summary. What structure fits?',
      options: [
        'Entities, use cases, ports and adapters in separate packages',
        'A single package main with plain functions; extract a package if it grows a second use',
        'A DI container to wire the CSV reader',
        'A repository interface for the CSV file with a mock implementation',
      ],
      answer: 1,
      explanation: "With one entry point, no persistent state and no alternative implementations, the rings add files without isolating any decision. Go makes extracting an interface later cheap.",
    },
  ],
  exercises: [
    {
      id: 'l7-clean-architecture-go-ex1',
      title: 'Shrink the port, then implement the report',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "`OverdueReport` depends on the fat `LoanRepository` interface, but it only ever lists loans. The test's fake implements just `ListLoans`, so right now the test doesn't even compile (`*fakeLoans does not implement LoanRepository`).",
        "1. Declare a consumer-sized interface `LoanLister` with only `ListLoans() ([]Loan, error)` and change the `Loans` field to that type. You may delete `LoanRepository`.\n2. Implement `Overdue(now time.Time) ([]string, error)`: return one line per loan that is not returned and whose `Due` is before `now`, formatted `\"<ID> <Member> <N>d\"` where N is whole days overdue (`int(now.Sub(due).Hours() / 24)`). Sort by days overdue, most overdue first, then by ID. Propagate a `ListLoans` error.",
      ),
      starter: `package main

import (
	"fmt"
	"time"
)

type Loan struct {
	ID, Member string
	Due        time.Time
	Returned   bool
}

// LoanRepository is far bigger than OverdueReport needs.
type LoanRepository interface {
	ListLoans() ([]Loan, error)
	GetLoan(id string) (Loan, error)
	SaveLoan(l Loan) error
	DeleteLoan(id string) error
}

type OverdueReport struct {
	Loans LoanRepository // TODO: depend on a one-method LoanLister instead
}

func (r OverdueReport) Overdue(now time.Time) ([]string, error) {
	// TODO: filter, format and sort
	return nil, nil
}

func main() {
	fmt.Println("run the tests")
}`,
      solution: `package main

import (
	"fmt"
	"sort"
	"time"
)

type Loan struct {
	ID, Member string
	Due        time.Time
	Returned   bool
}

// LoanLister is all OverdueReport needs from storage.
type LoanLister interface {
	ListLoans() ([]Loan, error)
}

type OverdueReport struct {
	Loans LoanLister
}

func (r OverdueReport) Overdue(now time.Time) ([]string, error) {
	loans, err := r.Loans.ListLoans()
	if err != nil {
		return nil, fmt.Errorf("overdue report: %w", err)
	}
	type row struct {
		id, member string
		days       int
	}
	var rows []row
	for _, l := range loans {
		if l.Returned || !l.Due.Before(now) {
			continue
		}
		rows = append(rows, row{l.ID, l.Member, int(now.Sub(l.Due).Hours() / 24)})
	}
	sort.Slice(rows, func(i, j int) bool {
		if rows[i].days != rows[j].days {
			return rows[i].days > rows[j].days
		}
		return rows[i].id < rows[j].id
	})
	out := make([]string, 0, len(rows))
	for _, r := range rows {
		out = append(out, fmt.Sprintf("%s %s %dd", r.id, r.member, r.days))
	}
	return out, nil
}

func main() {
	fmt.Println("run the tests")
}`,
      hints: [
        "The fix for the compile error is one small interface: `type LoanLister interface { ListLoans() ([]Loan, error) }`, used as the field type.",
        "Skip loans with `Returned` set or with `!l.Due.Before(now)`; collect the rest with their day count.",
        "`sort.Slice` with a two-key comparison: days descending, then ID ascending. Then format each row with `fmt.Sprintf(\"%s %s %dd\", ...)`.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"errors"
	"reflect"
	"testing"
	"time"
)

type fakeLoans struct {
	loans []Loan
	err   error
}

func (f *fakeLoans) ListLoans() ([]Loan, error) { return f.loans, f.err }

func TestOverdue(t *testing.T) {
	now := time.Date(2026, 3, 10, 12, 0, 0, 0, time.UTC)
	day := 24 * time.Hour
	f := &fakeLoans{loans: []Loan{
		{ID: "L3", Member: "ada", Due: now.Add(-2 * day)},
		{ID: "L1", Member: "bob", Due: now.Add(-5*day - time.Hour)},
		{ID: "L2", Member: "cy", Due: now.Add(-2*day - 3*time.Hour)},
		{ID: "L4", Member: "dee", Due: now.Add(day)},
		{ID: "L5", Member: "eve", Due: now.Add(-9 * day), Returned: true},
		{ID: "L6", Member: "fay", Due: now},
	}}
	got, err := OverdueReport{Loans: f}.Overdue(now)
	if err != nil {
		t.Fatal(err)
	}
	want := []string{"L1 bob 5d", "L2 cy 2d", "L3 ada 2d"}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("Overdue = %q, want %q", got, want)
	}
}

func TestOverdueError(t *testing.T) {
	boom := errors.New("db down")
	_, err := OverdueReport{Loans: &fakeLoans{err: boom}}.Overdue(time.Now())
	if !errors.Is(err, boom) {
		t.Fatalf("err = %v, want it to wrap %v", err, boom)
	}
}`,
      },
      expectedOutputDescription: '`TestOverdue` and `TestOverdueError` pass.',
    },
  ],
  summary: [
    'Keep the dependency rule, drop the ceremony: few layers, few files, no Impl suffixes.',
    'Consumers declare small interfaces; one concrete adapter can satisfy many of them implicitly.',
    'Return concrete types; narrow to interfaces at the point of use.',
    'Prefer package-per-feature with adapters at the edges, and internal/ to enforce boundaries.',
    'Skip the rings for small tools and CRUD; extracting a port later is cheap in Go.',
  ],
  furtherReading: [
    { title: 'Go Code Review Comments: Interfaces', url: 'https://go.dev/wiki/CodeReviewComments#interfaces', kind: 'official', note: 'Why interfaces belong in the consuming package.' },
    { title: 'Effective Go: Interfaces and other types', url: 'https://go.dev/doc/effective_go#interfaces_and_types', kind: 'official' },
    { title: 'Organizing a Go module', url: 'https://go.dev/doc/modules/layout', kind: 'official', note: 'Official layouts, including internal/.' },
    { title: 'Go blog: Package names', url: 'https://go.dev/blog/package-names', kind: 'blog', note: 'Why util and common packages are a smell.' },
  ],
  thinking: {
    model:
      'In Go the consumer writes the job ad: each package declares the few methods it needs, and concrete types answer the ad without knowing it exists. Abstraction is therefore something you add at the point of use when a second implementation or a test seam appears, not ceremony you build up front.',
    questions: [
      'Who calls this interface, and which of its methods do they actually use?',
      'Is there a second implementation or a test that needs this seam, or is the interface speculative?',
      'Would a change to one feature touch one package, or a file in every layer package?',
      'Does the port mention adapter types (sql.Rows, http.Request) that it should not?',
      'Is this program large and long-lived enough to deserve the structure?',
    ],
    approach: [
      'Start with concrete types and a package per feature.',
      'When a consumer needs a seam, declare an interface in the consumer with only the methods it calls.',
      'Have constructors return concrete types and narrow to interfaces at parameters.',
      'Use `internal/` so adapter details stay private to the module.',
      'Every so often, delete interfaces that have one implementation and no test using them.',
    ],
    rulesOfThumb: [
      'An interface with one implementation and no fake is probably premature.',
      'Name packages for what they provide (book, postgres), never models, interfaces or utils.',
      'Package-per-feature ages better than package-per-layer once a service has more than a couple of features.',
      'Extracting an interface later is a small, local change in Go, so it is safe to defer.',
    ],
    misconceptions: [
      {
        myth: 'Clean architecture in Go needs an interface for every struct.',
        reality: 'Interfaces are satisfied implicitly, so consumers add them only when needed; most types stay concrete.',
      },
      {
        myth: 'Layer packages (handlers, services, repositories) are the clean way to organize Go.',
        reality: 'They tend to cause import tangles and wide changes; feature packages with adapters at the edges usually age better.',
      },
    ],
    models: ['small-interfaces', 'simplest-thing-then-evolve', 'boundaries-and-contracts'],
  },
}
