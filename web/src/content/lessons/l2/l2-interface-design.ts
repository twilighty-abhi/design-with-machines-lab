import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md.ts'

export const lesson: Lesson = {
  id: 'l2-interface-design',
  moduleId: 'l2-m18-implicit-implementation',
  title: 'Designing interfaces from the consumer side',
  minutes: 12,
  glossary: ['consumer-side-interface', 'accept-interfaces', 'interface', 'test-double', 'io-reader'],
  objectives: [
    'Define interfaces in the package that uses them, containing only the methods it calls',
    'Apply "accept interfaces, return concrete types" to constructors and functions',
    'Use small consumer-side interfaces to substitute test doubles without mocking frameworks',
    'Recognise interface pollution: producer-side interfaces with a single implementation',
  ],
  skills: ['interfaces', 'testing'],
  intro: md(
    "In Java or C#, the author of a class usually declares the interfaces it implements, so interfaces live next to their implementations. In Go, satisfaction is implicit, so the **consumer** can declare the interface instead: a package that needs to send mail declares `type Sender interface { Send(to, body string) error }` and accepts any value with that method, including types written years earlier by people who never heard of `Sender`.",
    "This flips the usual design. Producers return **concrete types** (`*mail.Client`) with their full API. Consumers declare **small interfaces** that list exactly what they use. The result is loose coupling (the consumer doesn't import a big abstraction), tiny interfaces that are easy to fake in tests, and no premature abstraction. The usual Go guideline: *accept interfaces, return structs*.",
  ),
  analogy: md(
    "A restaurant doesn't publish \"the interface of a supplier\" with 40 clauses. Its order form says what it needs: \"delivers 20 kg of flour on Mondays\". Any mill, wholesaler or neighbour who can do that qualifies, including one that also sells cars. The mill, meanwhile, just describes itself fully (its catalogue). Requirements are written by the one who has them.",
  ),
  visual: {
    spec: {
      kind: 'interface',
      props: {
        interfaces: [
          { name: 'signup.Sender', methods: [{ sig: 'Send(to, body string) error' }] },
          { name: 'report.Counter', methods: [{ sig: 'Sent() int' }] },
        ],
        types: [
          { name: 'mail.Client', methods: [
            { sig: 'Send(to, body string) error', receiver: 'pointer' },
            { sig: 'Sent() int', receiver: 'pointer' },
            { sig: 'Close() error', receiver: 'pointer' },
          ] },
          { name: 'recorder', methods: [{ sig: 'Send(to, body string) error', receiver: 'pointer' }] },
        ],
      },
    },
    caption: md(
      "Two consumers, two tiny interfaces, one concrete producer. `*mail.Client` satisfies both `signup.Sender` and `report.Counter` without knowing either exists. The test double `*recorder` only needs `Send`, so it satisfies `signup.Sender` and nothing else, which is all the signup tests require.",
    ),
  },
  internals: md(
    "### Why the consumer side works in Go",
    "- Satisfaction is structural and checked at the point of use, so an interface can be declared **after** and **independently of** the types that satisfy it, in a different package, without either package importing the other.\n- A consumer's interface describes a *requirement*, so it contains only the methods the consumer calls. Fewer methods means more types satisfy it and fakes are trivial to write.\n- Producers that return concrete types keep the freedom to add methods later; adding a method to a concrete type never breaks callers, while adding a method to an exported interface breaks every implementation.",
    "### Accept interfaces, return structs",
    "- **Parameters:** accept the smallest interface that covers what the function does (`io.Reader`, not `*os.File`; `Sender`, not `*mail.Client`).\n- **Results:** return the concrete type (`*Client`). Returning an interface hides the rest of the API from callers and turns every method call into an indirect call that usually can't be inlined.\n- **Exceptions:** return an interface when the concrete type is genuinely an implementation detail that varies (`errors.New` returns `error`; `sha256.New` returns `hash.Hash`), or when several implementations are chosen at run time.",
    "### gc implementation detail",
    "A call through an interface is an indirect call that usually can't be inlined; the compiler may devirtualize it when it can prove the dynamic type (and profile-guided optimization can devirtualize hot calls). For most code the cost is negligible next to I/O, so design for clarity first.",
  ),
  deepDive: md(
    "### Interface pollution (what not to do)",
    fence(`// package users: producer-side interface with one implementation
type UserService interface {
	Get(id int) (*User, error)
	Create(u *User) error
	Update(u *User) error
	Delete(id int) error
	List(page int) ([]*User, error)
	// ... 10 more
}

type userService struct{ db *sql.DB }

func New(db *sql.DB) UserService { return &userService{db: db} }`),
    "Every consumer now depends on all 15 methods, every fake must implement all of them, and adding a method is a breaking change. Instead export `type Service struct` with methods, return `*Service` from `New`, and let each consumer declare the two or three methods it uses.",
    "### Where shared interfaces do belong",
    "When many packages need the **same** small contract and it represents a real abstraction (`io.Reader`, `http.Handler`, `sort.Interface`), it belongs in a common package. Discover those from real usage; don't design them up front.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"errors"
	"fmt"
	"strings"
)

// ---- producer side (think: package mail) ----

type Client struct {
	host string
	sent int
}

func NewClient(host string) *Client { return &Client{host: host} }

func (c *Client) Send(to, body string) error {
	if !strings.Contains(to, "@") {
		return errors.New("bad address " + to)
	}
	c.sent++
	fmt.Printf("[%s] %s <- %q\\n", c.host, to, body)
	return nil
}

func (c *Client) Sent() int { return c.sent }

// ---- consumer side (think: package signup) ----

// Sender is the one thing signup needs from a mail system.
type Sender interface {
	Send(to, body string) error
}

type Service struct {
	mail Sender
}

func NewService(m Sender) *Service { return &Service{mail: m} }

func (s *Service) Register(email string) error {
	if err := s.mail.Send(email, "welcome!"); err != nil {
		return fmt.Errorf("register: %w", err)
	}
	return nil
}

// ---- a test double ----

type recorder struct {
	to []string
}

func (r *recorder) Send(to, body string) error {
	r.to = append(r.to, to)
	return nil
}

func main() {
	c := NewClient("smtp.example.com")
	svc := NewService(c)
	fmt.Println(svc.Register("ana@example.com"))
	fmt.Println(svc.Register("nobody"))
	fmt.Println("sent:", c.Sent())

	rec := &recorder{}
	_ = NewService(rec).Register("bo@example.com")
	fmt.Println("recorded:", rec.to)
}`,
    expectedOutput: `[smtp.example.com] ana@example.com <- "welcome!"
<nil>
register: bad address nobody
sent: 1
recorded: [bo@example.com]`,
  },
  walkthrough: [
    { lines: [9, 27], text: "The producer: a concrete `*Client` with its full API (`Send`, `Sent`). `NewClient` returns the concrete type." },
    { lines: [29, 40], text: "The consumer declares `Sender` with the **one** method it calls, and `NewService` accepts it. Nothing here refers to `Client`." },
    { lines: [42, 47], text: "`Register` depends only on `Sender`, so it works with any implementation." },
    { lines: [49, 58], text: "A test double is five lines: no mocking library, no code generation." },
    { lines: [60, 65], text: "Wiring happens in `main`: the concrete `*Client` is passed as a `Sender`. Because `NewClient` returned `*Client`, `main` can still call `c.Sent()`." },
    { lines: [67, 69], text: "The same `Service` with the recorder: exactly how a unit test would exercise it." },
  ],
  mistakes: [
    {
      title: 'Returning an interface from a constructor',
      wrong: `func NewClient() Sender { return &Client{} }

c := NewClient()
fmt.Println(c.Sent())`,
      right: `func NewClient() *Client { return &Client{} }

c := NewClient()
fmt.Println(c.Sent())`,
      explanation: md(
        "The interface hides everything except `Send`:",
        fence(`./main.go:16:16: c.Sent undefined (type Sender has no field or method Sent)`, 'text'),
        "Return the concrete type and let callers choose which interface, if any, to view it through.",
      ),
    },
    {
      title: 'Accepting a concrete type you only call one method on',
      wrong: `func Summarize(db *DB, ids []int) string {
	// only ever calls db.User(id)
}`,
      right: `type UserStore interface {
	User(id int) (string, error)
}

func Summarize(db UserStore, ids []int) string { ... }`,
      explanation: "With `*DB` in the signature, every test needs a real database. A one-method interface declared next to `Summarize` lets tests pass a map-backed fake, and documents exactly what the function depends on.",
    },
    {
      title: 'Copying the producer\'s whole interface into the consumer',
      wrong: `type Store interface {
	User(id int) (string, error)
	SaveUser(id int, name string) error
	DeleteUser(id int) error
	Close() error
}`,
      right: `type Store interface {
	User(id int) (string, error)
}`,
      explanation: "A consumer interface should list what **this** consumer calls, nothing more. Extra methods make fakes longer and couple the consumer to operations it never uses.",
    },
  ],
  bestPractices: [
    "Declare interfaces in the package that consumes them, unexported if only that package uses them.",
    "Keep interfaces to the methods actually called; one or two methods is normal.",
    "Return concrete types from constructors; accept interfaces in functions that only need behaviour.",
    "Don't create an interface until you have a second implementation or a test that needs a fake.",
    "Use the standard library's interfaces (`io.Reader`, `io.Writer`, `fmt.Stringer`) when they fit instead of inventing new ones.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'Package `billing` needs to call `Charge(amount int) error` on the payment client from package `stripeclient`. Where should the `Charger` interface be declared?',
      options: [
        'In `stripeclient`, next to the client type',
        'In `billing`, the package that calls `Charge`',
        'In a new shared package `interfaces`',
        'Nowhere: Go requires using the concrete type',
      ],
      answer: 1,
      explanation: "The consumer declares what it needs. `stripeclient` doesn't need to know `billing` exists, and its `*Client` satisfies `billing.Charger` implicitly.",
    },
    {
      kind: 'mcq',
      prompt: 'Which constructor signature follows "accept interfaces, return structs"?',
      options: [
        '`func NewCache(store *redis.Client) CacheInterface`',
        '`func NewCache(store Store) *Cache`',
        '`func NewCache(store *redis.Client) *Cache`',
        '`func NewCache(store Store) CacheInterface`',
      ],
      answer: 1,
      explanation: "Accept the small interface for the dependency (so tests can fake it) and return the concrete `*Cache` (so callers get its full API).",
    },
    {
      kind: 'findbug',
      prompt: 'This function can\'t be unit-tested without creating a real file, although it only writes bytes. Click the line to change.',
      code: `func SaveReport(f *os.File, r Report) error {
	data, err := json.Marshal(r)
	if err != nil {
		return err
	}
	_, err = f.Write(data)
	return err
}`,
      bugLines: [1],
      explanation: "Accept an `io.Writer` instead of `*os.File`. Production code still passes a file; tests pass a `*bytes.Buffer` and inspect the result.",
    },
    {
      kind: 'predict',
      prompt: 'A consumer-side interface and a fake. What is printed?',
      code: `package main

import "fmt"

type Clock interface {
	Now() int
}

type fakeClock struct{ t int }

func (f *fakeClock) Now() int {
	f.t += 10
	return f.t
}

func elapsed(c Clock, work func()) int {
	start := c.Now()
	work()
	return c.Now() - start
}

func main() {
	c := &fakeClock{t: 100}
	fmt.Println(elapsed(c, func() {}), c.t)
}`,
      answer: '10 120',
      explanation: "`elapsed` only knows `Clock`. The fake returns 110, then 120, so elapsed is 10 and the fake's state ends at 120. A real implementation would wrap `time.Now`.",
    },
  ],
  exercises: [
    {
      id: 'l2-interface-design-ex1',
      title: 'Make Summarize testable',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "`Summarize` takes a `*DB`, which can only be created with a network connection, so it can't be tested. The test wants to call it with a map-backed fake:",
        fence(`type fakeStore map[int]string

func (f fakeStore) User(id int) (string, error) { ... }

Summarize(fakeStore{1: "ana", 2: "bo"}, []int{1, 2, 3}) // "ana, bo, ?"`),
        "Declare a consumer-side interface with **only** the method `Summarize` needs, and change `Summarize` to accept it. Don't change its body or `DB`.",
      ),
      starter: `package main

import (
	"errors"
	"fmt"
	"strings"
)

// DB is a client for the production database. Connecting needs a
// network, so tests can't create a real one.
type DB struct {
	dsn string
}

func Open(dsn string) (*DB, error) { return nil, errors.New("no network in this sandbox") }

func (db *DB) User(id int) (string, error)       { return "", errors.New("not connected") }
func (db *DB) SaveUser(id int, name string) error { return errors.New("not connected") }
func (db *DB) DeleteUser(id int) error            { return errors.New("not connected") }
func (db *DB) Close() error                       { return nil }

// Summarize returns the names of the given users, separated by ", ".
// Users that can't be loaded are shown as "?".
func Summarize(db *DB, ids []int) string {
	names := make([]string, 0, len(ids))
	for _, id := range ids {
		name, err := db.User(id)
		if err != nil {
			name = "?"
		}
		names = append(names, name)
	}
	return strings.Join(names, ", ")
}

func main() {
	if _, err := Open("postgres://prod"); err != nil {
		fmt.Println("open:", err)
	}
}`,
      solution: `package main

import (
	"errors"
	"fmt"
	"strings"
)

// DB is a client for the production database. Connecting needs a
// network, so tests can't create a real one.
type DB struct {
	dsn string
}

func Open(dsn string) (*DB, error) { return nil, errors.New("no network in this sandbox") }

func (db *DB) User(id int) (string, error)       { return "", errors.New("not connected") }
func (db *DB) SaveUser(id int, name string) error { return errors.New("not connected") }
func (db *DB) DeleteUser(id int) error            { return errors.New("not connected") }
func (db *DB) Close() error                       { return nil }

// UserStore is what Summarize needs: just looking up a user by id.
type UserStore interface {
	User(id int) (string, error)
}

// Summarize returns the names of the given users, separated by ", ".
// Users that can't be loaded are shown as "?".
func Summarize(db UserStore, ids []int) string {
	names := make([]string, 0, len(ids))
	for _, id := range ids {
		name, err := db.User(id)
		if err != nil {
			name = "?"
		}
		names = append(names, name)
	}
	return strings.Join(names, ", ")
}

func main() {
	if _, err := Open("postgres://prod"); err != nil {
		fmt.Println("open:", err)
	}
}`,
      hints: [
        "Which methods of `db` does `Summarize` actually call?",
        "Declare `type UserStore interface { User(id int) (string, error) }` near `Summarize`.",
        "Change the parameter to `db UserStore`. `*DB` still satisfies it, so production callers are unaffected.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"errors"
	"testing"
)

type fakeStore map[int]string

func (f fakeStore) User(id int) (string, error) {
	name, ok := f[id]
	if !ok {
		return "", errors.New("not found")
	}
	return name, nil
}

func TestSummarize(t *testing.T) {
	store := fakeStore{1: "ana", 2: "bo"}
	if got := Summarize(store, []int{1, 2, 3}); got != "ana, bo, ?" {
		t.Errorf("Summarize = %q, want %q", got, "ana, bo, ?")
	}
	if got := Summarize(store, nil); got != "" {
		t.Errorf("Summarize(nil ids) = %q, want empty", got)
	}
}`,
      },
      expectedOutputDescription: '`TestSummarize` passes using the fake store.',
    },
  ],
  summary: [
    'In Go, interfaces are usually declared by the consumer, listing only the methods it calls.',
    'Accept interfaces as parameters; return concrete types from constructors.',
    'Small consumer-side interfaces make test doubles trivial and keep packages decoupled.',
    'Producer-side interfaces with one implementation ("interface pollution") add cost without benefit.',
    'Shared interfaces like io.Reader emerge from real usage; don\'t design them up front.',
  ],
  furtherReading: [
    { title: 'Go Code Review Comments: Interfaces', url: 'https://go.dev/wiki/CodeReviewComments#interfaces', kind: 'official' },
    { title: 'Effective Go: Interfaces and other types', url: 'https://go.dev/doc/effective_go#interfaces_and_types', kind: 'official' },
    { title: 'Effective Go: Generality', url: 'https://go.dev/doc/effective_go#generality', kind: 'official' },
  ],
  thinking: {
    model:
      'An interface is a requirement written by whoever has the need, not a description written by whoever has the code. Ask "what does this function call?" and declare exactly that, next to the function; let producers just be concrete types with full APIs.',
    questions: [
      'Which methods does this consumer actually call?',
      'Is there more than one real implementation, or a test double that needs to substitute?',
      'Who owns this interface: the package that uses it, or the package that implements it?',
      'Am I returning an interface where a concrete type would give callers more?',
      'Does a standard interface (`io.Reader`, `fmt.Stringer`) already describe this need?',
    ],
    approach: [
      'Write the consumer against the concrete type first.',
      'When you need substitution (tests, a second backend), list the methods the consumer calls.',
      'Declare an interface with only those methods in the consumer package, and accept it as a parameter.',
      'Keep constructors returning concrete types so callers keep the full API.',
      'Merge or promote an interface only when several consumers truly share the same need.',
    ],
    rulesOfThumb: [
      'Accept interfaces, return structs.',
      'One or two methods is the normal size; a ten-method interface usually mirrors one implementation.',
      'A producer-side interface with a single implementation and no consumer substitution is interface pollution; delete it.',
      'Exceptions exist: a package that genuinely defines a pluggable contract (like `database/sql/driver`) declares the interface itself.',
    ],
    misconceptions: [
      {
        myth: 'Every type should have an interface so it can be mocked.',
        reality: 'In Go the consumer declares a small interface only when it needs substitution. Most concrete types never need one.',
      },
    ],
    models: ['small-interfaces', 'boundaries-and-contracts', 'simplest-thing-then-evolve'],
  },
}
