import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l7a.ts'

export const lesson: Lesson = {
  id: 'l7-hexagonal-ports-adapters',
  moduleId: 'l7-m03-hexagonal',
  title: 'Ports and adapters',
  minutes: 16,
  glossary: ['sd-hexagonal-architecture', 'sd-port', 'sd-adapter', 'consumer-side-interface', 'test-double', 'sd-contract-test'],
  objectives: [
    'Tell driving (primary) ports and adapters from driven (secondary) ones',
    'Define driven ports as small interfaces inside the application core',
    'Write driving adapters (CLI, HTTP) that translate input and call the core without containing business logic',
    'Swap infrastructure by writing a new adapter, and verify adapters with a shared contract test',
  ],
  skills: ['production', 'interfaces', 'testing'],
  intro: md(
    "Alistair Cockburn's **hexagonal architecture**, also called **ports and adapters**, describes the same idea as clean architecture from a different angle. There is an application core, and everything else (users, HTTP, databases, email, clocks) is *outside*. The core talks to the outside only through **ports**; **adapters** connect a specific technology to a port.",
    "There are two kinds of ports. **Driving** (primary) ports are how the world uses the application: the core's own API, called by an HTTP handler, a CLI or a test. **Driven** (secondary) ports are what the application needs from the world: \"find loans due soon\", \"notify a member\". In Go, a driving port is usually just the exported methods of the core's service type; a driven port is an interface declared in the core.",
    "The payoff is symmetry: a test is just another driving adapter, and an in-memory fake is just another driven adapter. You can run the whole application without a network, database or mail server. The architecture-level comparison with layered designs is in [Layered and hexagonal architecture](/lesson/b2-arch-layered-hexagonal); this lesson is the Go mechanics.",
  ),
  analogy: md(
    "A laptop is a hexagon. Its ports are USB-C, HDMI and the headphone jack: shapes the laptop defines. Some ports are *driven* by the laptop (it pushes video out of HDMI to whatever display is attached). Some let the world *drive* it (a keyboard plugged into USB). Adapters (a USB-C to Ethernet dongle, an HDMI to VGA cable) let any device fit a port, and the laptop's motherboard never changes for a new monitor.",
  ),
  visual: {
    spec: {
      kind: 'interface',
      props: {
        interfaces: [
          { name: 'LoanFinder (driven port)', methods: [{ sig: 'DueBefore(t time.Time) ([]Loan, error)' }] },
          { name: 'Notifier (driven port)', methods: [{ sig: 'Notify(member, message string) error' }] },
        ],
        types: [
          { name: 'memLoans', methods: [{ sig: 'DueBefore(t time.Time) ([]Loan, error)', receiver: 'value' }] },
          { name: 'pgLoans', methods: [{ sig: 'DueBefore(t time.Time) ([]Loan, error)', receiver: 'pointer' }, { sig: 'Close() error', receiver: 'pointer' }] },
          { name: 'consoleNotifier', methods: [{ sig: 'Notify(member, message string) error', receiver: 'value' }] },
          { name: 'smtpNotifier', methods: [{ sig: 'Notify(member, message string) error', receiver: 'pointer' }] },
          { name: 'recordingNotifier', methods: [{ sig: 'Notify(member, message string) error', receiver: 'pointer' }] },
        ],
      },
    },
    caption: md(
      "The core declares two driven ports. Connect adapters to them: an in-memory and a Postgres loan store both fit `LoanFinder`; console, SMTP and a test recorder all fit `Notifier`. The core is compiled once against the interfaces and never learns which adapter it got. Note the receivers: `pgLoans` and `smtpNotifier` hold connections, so only their pointer types satisfy the ports.",
    ),
  },
  internals: md(
    "### Mapping the vocabulary to Go",
    "- **Driving port** → the exported methods of the core type (`(*Reminders).SendDue`). You rarely need an interface for it; driving adapters call the concrete type. Add one only if a driving adapter must be tested against a fake core.\n- **Driven port** → an interface declared in the core package, sized to what the core calls (`LoanFinder`, `Notifier`).\n- **Driving adapter** → code that turns an external event into a core call: an `http.Handler`, a CLI `run` function, a queue consumer, a `_test.go` file.\n- **Driven adapter** → a type in its own package (`postgres`, `smtp`, `memory`) whose methods satisfy a driven port.",
    "### Package layout",
    fence(`internal/
  reminders/          // the core: Reminders, Loan, LoanFinder, Notifier
  memory/             // driven adapter: LoanFinder in memory (dev, tests)
  postgres/           // driven adapter: LoanFinder over database/sql
  email/              // driven adapter: Notifier over net/smtp
  cli/                // driving adapter: parses args, calls reminders
  httpapi/            // driving adapter: POST /reminders/run
cmd/remindd/main.go   // wires one choice of each`, 'text'),
    "Adapters import the core (for `Loan`). The core imports only the standard library. Adapters never import each other.",
    "### Contract tests",
    "Implicit interfaces check method *signatures* at compile time, not *behavior*. If the core relies on \"`DueBefore` returns loans sorted by due date\", that is part of the port's contract, and every adapter must honor it. Write the contract once as a test helper taking a constructor, and run it against every adapter: the in-memory one in unit tests, the Postgres one in integration tests. Then the fake you test the core with is known to behave like production.",
  ),
  deepDive: md(
    "### Error handling across ports",
    "Driven adapters translate technology errors into something the core understands (wrap them, or map to core sentinel errors). Driving adapters translate core errors into their protocol: exit codes for a CLI, status codes for HTTP, `codes.*` for gRPC. The example uses `errors.Join` (Go 1.20) so one failed notification doesn't hide the others.",
    "### Time is a driven port too",
    "`time.Now()` inside the core is a hidden dependency on the outside world. The example passes `now` in from the driving adapter; for deeper call chains, inject a `Clock` interface or a `func() time.Time`. That's what makes the exercise tests deterministic.",
    "### Where hexagonal and clean architecture differ",
    "In practice they lead to the same Go code. Clean architecture adds named rings inside the core (entities vs use cases); hexagonal only cares about inside versus outside, and about the symmetry between driving and driven sides.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"errors"
	"fmt"
	"io"
	"os"
	"sort"
	"time"
)

// ======== core ========

type Loan struct {
	ID, Member, Title string
	Due               time.Time
}

// Driven ports: what the core needs from the outside world.
type LoanFinder interface {
	DueBefore(t time.Time) ([]Loan, error)
}

type Notifier interface {
	Notify(member, message string) error
}

// Reminders is the core; its exported methods are the driving port.
type Reminders struct {
	loans  LoanFinder
	notify Notifier
}

func NewReminders(l LoanFinder, n Notifier) *Reminders {
	return &Reminders{loans: l, notify: n}
}

// SendDue reminds members whose loans are due within 48h of now.
func (r *Reminders) SendDue(now time.Time) (int, error) {
	loans, err := r.loans.DueBefore(now.Add(48 * time.Hour))
	if err != nil {
		return 0, fmt.Errorf("find loans: %w", err)
	}
	sent := 0
	var errs []error
	for _, l := range loans {
		msg := fmt.Sprintf("%q is due %s", l.Title, l.Due.Format("Mon 2 Jan"))
		if err := r.notify.Notify(l.Member, msg); err != nil {
			errs = append(errs, fmt.Errorf("notify %s: %w", l.ID, err))
			continue
		}
		sent++
	}
	return sent, errors.Join(errs...)
}

// ======== driven adapters ========

type memLoans []Loan

func (m memLoans) DueBefore(t time.Time) ([]Loan, error) {
	var out []Loan
	for _, l := range m {
		if l.Due.Before(t) {
			out = append(out, l)
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Due.Before(out[j].Due) })
	return out, nil
}

type consoleNotifier struct{ w io.Writer }

func (c consoleNotifier) Notify(member, msg string) error {
	if member == "" {
		return errors.New("no recipient")
	}
	_, err := fmt.Fprintf(c.w, "to %s: %s\\n", member, msg)
	return err
}

// ======== driving adapter: a tiny CLI ========

func runCLI(args []string, r *Reminders, out io.Writer) int {
	if len(args) != 2 || args[0] != "remind" {
		fmt.Fprintln(out, "usage: remind YYYY-MM-DD")
		return 2
	}
	now, err := time.Parse(time.DateOnly, args[1])
	if err != nil {
		fmt.Fprintln(out, "bad date:", err)
		return 2
	}
	n, err := r.SendDue(now)
	fmt.Fprintf(out, "sent %d reminder(s)\\n", n)
	if err != nil {
		fmt.Fprintln(out, "errors:", err)
		return 1
	}
	return 0
}

func main() {
	day := func(d int) time.Time { return time.Date(2026, 3, d, 12, 0, 0, 0, time.UTC) }
	loans := memLoans{
		{ID: "L1", Member: "ada", Title: "Go in Action", Due: day(11)},
		{ID: "L2", Member: "bob", Title: "SICP", Due: day(20)},
		{ID: "L3", Member: "", Title: "TAOCP", Due: day(10)},
	}
	app := NewReminders(loans, consoleNotifier{w: os.Stdout})
	fmt.Println("exit", runCLI([]string{"remind", "2026-03-10"}, app, os.Stdout))
}`,
    expectedOutput: `to ada: "Go in Action" is due Wed 11 Mar
sent 1 reminder(s)
errors: notify L3: no recipient
exit 1`,
  },
  walkthrough: [
    { lines: [12, 26], text: "The core's model and its two **driven ports**. They are declared here, in the core, in the core's vocabulary." },
    { lines: [28, 55], text: "`Reminders` is the core service; `SendDue` is the **driving port**. It takes `now` as an argument instead of calling `time.Now()`, keeps going if one notification fails, and joins the errors." },
    { lines: [57, 80], text: "Two **driven adapters**. `memLoans` is a named slice type that satisfies `LoanFinder`, sorting by due date as the port's contract promises. `consoleNotifier` writes to any `io.Writer`; an SMTP adapter would have the same method." },
    { lines: [82, 101], text: "A **driving adapter**: it parses CLI arguments, calls the core, and maps the result to an exit code. No business rule lives here; an HTTP handler would do the same job with status codes." },
    { lines: [103, 112], text: "`main` wires one adapter per port. With now = 10 March, the window ends 12 March: L3 (due the 10th) and L1 (the 11th) qualify, L2 doesn't. L3 has no member, so the notifier fails for it, the run continues, and the CLI exits 1." },
  ],
  mistakes: [
    {
      title: 'Business logic in the driving adapter',
      wrong: `func (h *Handler) runReminders(w http.ResponseWriter, r *http.Request) {
	loans, _ := h.db.Query("SELECT ... WHERE due < now() + interval '2 days'")
	for loans.Next() { /* format message, send email */ }
}`,
      right: `func (h *Handler) runReminders(w http.ResponseWriter, r *http.Request) {
	n, err := h.reminders.SendDue(time.Now())
	if err != nil {
		http.Error(w, err.Error(), http.StatusBadGateway)
		return
	}
	fmt.Fprintf(w, "sent %d\\n", n)
}`,
      explanation: "If the 48-hour rule lives in the HTTP handler, the CLI and the cron job each need their own copy. A driving adapter should only translate input, call the core, and translate output.",
    },
    {
      title: 'A fake that breaks the port\'s contract',
      wrong: `type fakeLoans []Loan

func (f fakeLoans) DueBefore(t time.Time) ([]Loan, error) {
	return f, nil // ignores t, unsorted
}`,
      right: `// run the same contract test against fakes and real adapters
func testLoanFinder(t *testing.T, newFinder func([]Loan) LoanFinder) { /* ... */ }`,
      explanation: "Tests pass against the fake while production (which filters and sorts) behaves differently. Document behavioral expectations on the port and enforce them with a contract test shared by all adapters.",
    },
    {
      title: 'The core reaches for the outside world directly',
      wrong: `func (r *Reminders) SendDue() (int, error) {
	now := time.Now()
	cfg, _ := os.ReadFile("/etc/reminders.json")
	// ...
}`,
      right: `func (r *Reminders) SendDue(now time.Time) (int, error) {
	// window comes from a field set by the composition root
}`,
      explanation: "Clocks, files and environment variables are outside the hexagon. Reading them inside the core makes tests depend on the real date and filesystem. Pass them in through ports or constructor arguments.",
    },
  ],
  bestPractices: [
    "Declare driven ports as small interfaces in the core; expose the driving port as the core type's exported methods.",
    "Keep adapters thin: translate, call, translate back. No business rules.",
    "Put each adapter in its own package named for its technology, importing the core but never another adapter.",
    "Treat time, randomness and configuration as inputs from outside the hexagon.",
    "Write one contract test per driven port and run it against every adapter, fakes included.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'Which of these is a **driving** adapter?',
      options: [
        'A Postgres implementation of `LoanFinder`',
        'An SMTP implementation of `Notifier`',
        'An HTTP handler that calls `reminders.SendDue`',
        'An in-memory cache in front of the database',
      ],
      answer: 2,
      explanation: "Driving adapters *call into* the core in response to an outside event. The others are driven adapters: the core calls them through its ports.",
    },
    {
      kind: 'mcq',
      prompt: 'Where should the `Notifier` interface be declared?',
      options: [
        'In the `email` adapter package',
        'In the core package that calls `Notify`',
        'In `main`',
        'In a shared `ports` module used by all services',
      ],
      answer: 1,
      explanation: "The core owns its driven ports. Adapters satisfy them implicitly, so the arrow goes from adapter to core.",
    },
    {
      kind: 'predict',
      prompt: 'One notifier fails. What does the core return?',
      code: `package main

import (
	"errors"
	"fmt"
)

type Notifier interface{ Notify(to string) error }

type flaky struct{}

func (flaky) Notify(to string) error {
	if to == "bob" {
		return errors.New("mailbox full")
	}
	return nil
}

func sendAll(n Notifier, to []string) (int, error) {
	sent := 0
	var errs []error
	for _, m := range to {
		if err := n.Notify(m); err != nil {
			errs = append(errs, fmt.Errorf("%s: %w", m, err))
			continue
		}
		sent++
	}
	return sent, errors.Join(errs...)
}

func main() {
	fmt.Println(sendAll(flaky{}, []string{"ada", "bob", "cy"}))
	fmt.Println(sendAll(flaky{}, []string{"ada"}))
}`,
      answer: `2 bob: mailbox full
1 <nil>`,
      explanation: "`errors.Join` returns nil when every argument is nil, and otherwise an error whose message is the joined messages. Here only bob failed, so two were sent.",
    },
    {
      kind: 'findbug',
      prompt: 'This is the `postgres` adapter package. Click the line that breaks the hexagon\'s dependency direction.',
      code: `package postgres

import (
	"database/sql"
	"time"

	"example.com/library/internal/email"
	"example.com/library/internal/reminders"
)

type Loans struct{ db *sql.DB }

func (s *Loans) DueBefore(t time.Time) ([]reminders.Loan, error) {
	// query, scan, sort by due
	return nil, nil
}`,
      bugLines: [7],
      explanation: "Importing `reminders` for the `Loan` type is fine: adapters depend on the core. Importing another *adapter* (`email`) couples two pieces of infrastructure; any coordination between them belongs in the core or in `main`.",
    },
  ],
  exercises: [
    {
      id: 'l7-hexagonal-ports-adapters-ex1',
      title: 'An adapter that passes the contract',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "The core's `LoanFinder` port has a documented contract:",
        "- `DueBefore(t)` returns only loans whose `Due` is strictly before `t`.\n- Results are sorted by `Due`, oldest first; ties are broken by `ID`.\n- The returned slice is a copy: mutating it must not affect the store.",
        "Implement the in-memory adapter `MemoryLoans` (`NewMemoryLoans`, `Add`, `DueBefore`) so it passes the shared contract test, which a Postgres adapter would also run.",
      ),
      starter: `package main

import (
	"fmt"
	"time"
)

type Loan struct {
	ID  string
	Due time.Time
}

type LoanFinder interface {
	DueBefore(t time.Time) ([]Loan, error)
}

type MemoryLoans struct {
	loans []Loan
}

func NewMemoryLoans() *MemoryLoans { return &MemoryLoans{} }

func (m *MemoryLoans) Add(l Loan) { m.loans = append(m.loans, l) }

func (m *MemoryLoans) DueBefore(t time.Time) ([]Loan, error) {
	// TODO: filter strictly before t, sort by Due then ID, return a copy
	return m.loans, nil
}

var _ LoanFinder = (*MemoryLoans)(nil)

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
	ID  string
	Due time.Time
}

type LoanFinder interface {
	DueBefore(t time.Time) ([]Loan, error)
}

type MemoryLoans struct {
	loans []Loan
}

func NewMemoryLoans() *MemoryLoans { return &MemoryLoans{} }

func (m *MemoryLoans) Add(l Loan) { m.loans = append(m.loans, l) }

func (m *MemoryLoans) DueBefore(t time.Time) ([]Loan, error) {
	var out []Loan
	for _, l := range m.loans {
		if l.Due.Before(t) {
			out = append(out, l)
		}
	}
	sort.Slice(out, func(i, j int) bool {
		if !out[i].Due.Equal(out[j].Due) {
			return out[i].Due.Before(out[j].Due)
		}
		return out[i].ID < out[j].ID
	})
	return out, nil
}

var _ LoanFinder = (*MemoryLoans)(nil)

func main() {
	fmt.Println("run the tests")
}`,
      hints: [
        "Build a new slice with `append` while filtering; that copy also satisfies the third rule.",
        "Use `l.Due.Before(t)` for \"strictly before\": a loan due exactly at `t` is excluded.",
        "`sort.Slice` with a two-key comparison: compare `Due` first, and only when equal compare `ID`.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"testing"
	"time"
)

// testLoanFinderContract is shared by every LoanFinder adapter.
func testLoanFinderContract(t *testing.T, newFinder func(loans []Loan) LoanFinder) {
	base := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	at := func(h int) time.Time { return base.Add(time.Duration(h) * time.Hour) }
	f := newFinder([]Loan{
		{"c", at(5)}, {"a", at(1)}, {"z", at(9)}, {"b", at(5)}, {"edge", at(8)},
	})

	got, err := f.DueBefore(at(8))
	if err != nil {
		t.Fatal(err)
	}
	want := []string{"a", "b", "c"}
	if len(got) != len(want) {
		t.Fatalf("DueBefore returned %d loans (%v), want %v", len(got), got, want)
	}
	for i, id := range want {
		if got[i].ID != id {
			t.Fatalf("order: got[%d] = %q, want %q (sorted by Due, then ID)", i, got[i].ID, id)
		}
	}

	got[0].ID = "mutated"
	again, _ := f.DueBefore(at(8))
	if again[0].ID != "a" {
		t.Fatal("mutating the result changed the store; return a copy")
	}

	none, err := f.DueBefore(at(0))
	if err != nil || len(none) != 0 {
		t.Fatalf("DueBefore(earliest) = %v, %v; want no loans", none, err)
	}
}

func TestMemoryLoansContract(t *testing.T) {
	testLoanFinderContract(t, func(loans []Loan) LoanFinder {
		m := NewMemoryLoans()
		for _, l := range loans {
			m.Add(l)
		}
		return m
	})
}`,
      },
      expectedOutputDescription: '`TestMemoryLoansContract` passes.',
    },
  ],
  summary: [
    'Hexagonal architecture: a core that talks to the outside only through ports, with adapters per technology.',
    'Driving ports are the core\'s API (exported methods); driven ports are small interfaces the core declares.',
    'Driving adapters translate input and call the core; driven adapters implement ports. Neither holds business rules.',
    'Tests are just another driving adapter, and fakes just another driven adapter.',
    'Compile-time checks cover signatures only; contract tests make every adapter behave the same.',
  ],
  furtherReading: [
    { title: 'Alistair Cockburn: Hexagonal architecture', url: 'https://alistair.cockburn.us/hexagonal-architecture/', kind: 'blog', note: 'The original description of ports and adapters.' },
    { title: 'Go Code Review Comments: Interfaces', url: 'https://go.dev/wiki/CodeReviewComments#interfaces', kind: 'official' },
    { title: 'Package errors: Join', url: 'https://pkg.go.dev/errors#Join', kind: 'package' },
    { title: 'Go blog: Using Subtests and Sub-benchmarks', url: 'https://go.dev/blog/subtests', kind: 'blog', note: 'Useful for running one contract test against many adapters.' },
  ],
  thinking: {
    model:
      'Picture the core as a sealed box with sockets of its own design. Things that drive the app (HTTP, CLI, tests) plug into the front; things the app drives (database, mailer, clock) plug into the back. Any adapter that fits a socket and behaves as promised can be swapped in without opening the box.',
    questions: [
      'Is this the driving side (someone calls the app) or the driven side (the app calls something)?',
      "Who declares the port, and is it shaped by the core's needs or by the technology?",
      'Does this adapter make any business decision, or does it only translate?',
      'Do all adapters for this port behave the same on edge cases: not found, duplicates, ordering?',
      'Can the whole application run in a test with no network, database or mail server?',
    ],
    approach: [
      'List what the application needs from the outside world; each need becomes a driven port in the core.',
      "Expose the core's use cases as methods on a service type; that is the driving port.",
      'Write thin driving adapters that parse input, call the core and format output.',
      'Write a driven adapter per technology plus an in-memory fake.',
      'Write one contract test suite and run it against every adapter, the fake included.',
    ],
    rulesOfThumb: [
      'An if statement in a handler that encodes a business rule belongs in the core.',
      'Ports speak domain types, never sql.Rows or http.Request.',
      'A fake that passes the contract tests is trustworthy; one that does not makes your tests lie.',
      'The clock and the ID generator are outside world too; give them driven ports.',
    ],
    misconceptions: [
      {
        myth: 'Hexagonal architecture is about six sides or six layers.',
        reality: 'The hexagon is only a picture; the idea is an inside and an outside joined by ports.',
      },
      {
        myth: 'If adapters compile against the interface, they are interchangeable.',
        reality: 'The compiler checks method signatures only; behaviour on errors and edge cases needs contract tests.',
      },
    ],
    models: ['boundaries-and-contracts', 'small-interfaces', 'follow-one-request'],
  },
}
