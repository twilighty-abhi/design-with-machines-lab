import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l3d.ts'

const greeter = (body: string) => `package main

import (
	"fmt"
	"time"
)

// Greeter greets people according to the time of day.
type Greeter struct {
	now func() time.Time
}

// NewGreeter returns a Greeter that reads the time from now.
func NewGreeter(now func() time.Time) *Greeter {
	return &Greeter{now: now}
}

// Greet returns "Good morning, <name>" before 12:00, "Good afternoon, <name>"
// from 12:00 to 17:59, and "Good evening, <name>" from 18:00.
func (g *Greeter) Greet(name string) string {
${body}
}

func main() {
	g := NewGreeter(time.Now)
	fmt.Println(g.Greet("Ana"))
}`

export const lesson: Lesson = {
  id: 'l3-di-constructor',
  moduleId: 'l3-m27-mocking-di',
  title: 'Dependency injection without a framework',
  minutes: 12,
  objectives: [
    'Pass dependencies into constructors instead of creating them inside',
    'Define small consumer-side interfaces for the dependencies a type needs',
    'Use function-typed dependencies (such as now func() time.Time) for single operations',
    'Recognise hidden dependencies (time.Now, globals, os.Getenv, http.DefaultClient) that make code hard to test',
    'Wire the real dependencies once, in main',
  ],
  skills: ['testing', 'interfaces'],
  intro: md(
    "Code that calls `time.Now()`, reads a global database handle or sends email directly is hard to test: the test can't control the clock, needs a real database, and actually sends email. **Dependency injection** (DI) means a type *receives* the things it depends on, usually as constructor parameters, instead of reaching out for them.",
    "In Go this needs no framework, no container and no annotations. A constructor such as `NewReminders(clock Clock, notify Notifier)` takes interfaces (or functions), stores them in struct fields, and uses them. Production code passes the real clock and the real email sender; tests pass a fixed clock and a fake that records messages. All the wiring happens explicitly in `main`, where you can read it.",
  ),
  analogy: md(
    "A restaurant kitchen doesn't grow its own vegetables; suppliers deliver them to the back door. Because the chef only depends on \"something that delivers tomatoes\", the restaurant can switch suppliers, and a cooking school can train chefs with plastic tomatoes. Dependency injection is the back door: the type says what it needs, and whoever builds it decides who supplies it.",
  ),
  visual: {
    spec: {
      kind: 'interface',
      props: {
        interfaces: [
          { name: 'Clock', methods: [{ sig: 'Now() time.Time' }] },
          { name: 'Notifier', methods: [{ sig: 'Notify(to, msg string) error' }] },
        ],
        types: [
          { name: 'realClock', methods: [{ sig: 'Now() time.Time', receiver: 'value' }] },
          { name: 'fixedClock', methods: [{ sig: 'Now() time.Time', receiver: 'value' }] },
          { name: 'emailNotifier', methods: [{ sig: 'Notify(to, msg string) error', receiver: 'pointer' }] },
          { name: 'printNotifier', methods: [{ sig: 'Notify(to, msg string) error', receiver: 'value' }] },
        ],
      },
    },
    caption: md(
      "`Reminders` depends only on the two interfaces. Connect the types: production code plugs in `realClock` and `*emailNotifier`; tests and the example plug in `fixedClock` and `printNotifier`. `emailNotifier` has a pointer receiver, so only `*emailNotifier` satisfies `Notifier`. None of these types mentions the interfaces; satisfaction is implicit.",
    ),
  },
  internals: md(
    "### Why this works so well in Go",
    "- **Implicit interfaces.** The consumer (`Reminders`) defines `Clock` and `Notifier` with exactly the methods it uses. Real implementations in other packages satisfy them without importing or naming them, so the interfaces can be tiny and private.\n- **Functions are values.** A single operation can be injected as a function: `now func() time.Time`. Production passes `time.Now` (a function value, no parentheses); a test passes `func() time.Time { return fixed }`.\n- **Explicit wiring.** Constructors are ordinary functions, so the dependency graph is visible in `main`. There is no reflection and no runtime lookup to debug.",
    "### Hidden dependencies to look for",
    "`time.Now`, `rand` functions, `os.Getenv`, `os.Stdout`, package-level variables (a global `db *sql.DB`), `http.DefaultClient` and `log` calls are all dependencies, even though no parameter mentions them. Each makes a test depend on the environment. Lift the ones that matter into fields set by the constructor.",
    "### Cost",
    "An interface method call is an indirect call, which the compiler usually cannot inline. For dependencies that cross I/O boundaries (clocks, databases, networks) that cost is noise. Don't inject pure computation such as `strings.ToUpper`: there's nothing to fake.",
  ),
  deepDive: md(
    "### Wiring in main",
    fence(`func main() {
	cfg := loadConfig()
	db, err := sql.Open("postgres", cfg.DSN)
	if err != nil {
		log.Fatal(err)
	}
	mailer := &emailNotifier{host: cfg.SMTPHost}
	reminders := NewReminders(realClock{}, mailer)
	srv := NewServer(reminders, NewTaskStore(db))
	log.Fatal(http.ListenAndServe(cfg.Addr, srv))
}`),
    "This is the only place that knows about concrete types. As the graph grows, some teams use code generators such as Wire (github.com/google/wire), which generate exactly this kind of code. Runtime DI containers that resolve dependencies by reflection are rare in Go.",
    "### Defaults without losing testability",
    "If most callers want the real dependency, give the constructor a sensible default and let tests override it: `NewClient(opts ...Option)` with `WithHTTPClient(c)`, or an exported field like `http.Client.Transport` that is used when non-nil. The rule stays the same: the code never reaches out for a dependency it could not be given.",
    "### testing/synctest (Go 1.25)",
    "For code that sleeps or uses timers, `testing/synctest` (Go 1.25) runs a test in a bubble with a fake clock, so `time.Sleep` returns instantly and deterministically. It complements clock injection; injecting `now` is still the simplest fix for code that only reads the time.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"time"
)

// Clock and Notifier are the two things Reminders needs from the outside world.
type Clock interface {
	Now() time.Time
}

type Notifier interface {
	Notify(to, msg string) error
}

type Task struct {
	Owner string
	Title string
	Due   time.Time
}

type Reminders struct {
	clock  Clock
	notify Notifier
}

// NewReminders receives its dependencies instead of creating them.
func NewReminders(clock Clock, notify Notifier) *Reminders {
	return &Reminders{clock: clock, notify: notify}
}

// SendDue notifies the owner of every task due today and returns how many were sent.
func (r *Reminders) SendDue(tasks []Task) (int, error) {
	y, m, d := r.clock.Now().Date()
	sent := 0
	for _, t := range tasks {
		ty, tm, td := t.Due.Date()
		if ty != y || tm != m || td != d {
			continue
		}
		if err := r.notify.Notify(t.Owner, "due today: "+t.Title); err != nil {
			return sent, fmt.Errorf("notify %s: %w", t.Owner, err)
		}
		sent++
	}
	return sent, nil
}

// fixedClock always returns the same instant: deterministic "now".
type fixedClock struct{ t time.Time }

func (c fixedClock) Now() time.Time { return c.t }

// printNotifier writes notifications to stdout instead of sending email.
type printNotifier struct{}

func (printNotifier) Notify(to, msg string) error {
	fmt.Printf("to %s: %s\\n", to, msg)
	return nil
}

func main() {
	day := func(d int) time.Time { return time.Date(2026, time.March, d, 9, 0, 0, 0, time.UTC) }
	tasks := []Task{
		{"ana", "file taxes", day(14)},
		{"bo", "renew passport", day(20)},
		{"cy", "water plants", day(14)},
	}

	// In production: NewReminders(realClock{}, &emailNotifier{...}).
	r := NewReminders(fixedClock{day(14)}, printNotifier{})
	n, err := r.SendDue(tasks)
	fmt.Println("sent:", n, "err:", err)
}`,
    expectedOutput: `to ana: due today: file taxes
to cy: due today: water plants
sent: 2 err: <nil>`,
  },
  walkthrough: [
    { lines: [8, 15], text: "Two small interfaces, defined by the consumer, with only the methods `Reminders` calls." },
    { lines: [23, 31], text: "`Reminders` stores its dependencies in unexported fields. `NewReminders` receives them; it never calls `time.Now` or opens an SMTP connection itself." },
    { lines: [33, 48], text: "`SendDue` asks the injected clock for \"today\" and the injected notifier to send. Errors from the dependency are wrapped with context and returned, not logged here." },
    { lines: [50, 61], text: "Stand-ins: a clock frozen at one instant and a notifier that prints. They are a few lines each; no mocking library needed." },
    { lines: [63, 75], text: "`main` wires the program. Because \"today\" is fixed to 14 March, the output is the same on every run: two tasks due, two notifications." },
  ],
  mistakes: [
    {
      title: 'Calling time.Now (or any global) deep inside the logic',
      wrong: `func (r *Reminders) SendDue(tasks []Task) int {
	today := time.Now() // untestable: depends on when the test runs
	// ...
}`,
      right: `func (r *Reminders) SendDue(tasks []Task) int {
	today := r.clock.Now()
	// ...
}`,
      explanation: "A test of the first version passes or fails depending on the date it runs. Inject the clock (an interface or a `func() time.Time`) and pass `time.Now` in production.",
    },
    {
      title: 'Constructing dependencies inside the constructor',
      wrong: `func NewReminders() *Reminders {
	return &Reminders{
		clock:  realClock{},
		notify: &emailNotifier{host: "smtp.example.com"},
	}
}`,
      right: `func NewReminders(clock Clock, notify Notifier) *Reminders {
	return &Reminders{clock: clock, notify: notify}
}`,
      explanation: "Hard-wired dependencies can't be replaced, so every test sends real email. Accept them as parameters and decide in `main`.",
    },
    {
      title: 'Writing time.Now() instead of time.Now when injecting',
      wrong: `g := NewGreeter(time.Now())`,
      right: `g := NewGreeter(time.Now)`,
      explanation: md(
        "`time.Now()` calls the function and passes a `time.Time`, which doesn't match `func() time.Time`:",
        fence(`cannot use time.Now() (value of struct type time.Time) as func() time.Time value in argument to NewGreeter`, 'text'),
      ),
    },
    {
      title: 'One giant interface for every dependency',
      wrong: `type Services interface {
	Now() time.Time
	Notify(to, msg string) error
	GetUser(id int) (User, error)
	SaveTask(Task) error
	// 20 more methods
}`,
      right: `type Clock interface{ Now() time.Time }
type Notifier interface{ Notify(to, msg string) error }`,
      explanation: "A big interface forces every fake to implement methods the code under test never calls, and hides what each type really needs. Keep one small interface per role, defined where it is used.",
    },
  ],
  bestPractices: [
    "Pass dependencies into constructors; store them in unexported fields.",
    "Define the interface in the consuming package, with only the methods it calls.",
    "Inject single operations as function values (`now func() time.Time`).",
    "Wire concrete types in `main` (or one composition function), nowhere else.",
    "Don't inject pure, deterministic code; inject things that touch time, randomness, I/O or other services.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'Which constructor makes `Report` easiest to test?',
      options: [
        '`func NewReport() *Report` that calls `sql.Open` inside',
        '`func NewReport(db *sql.DB) *Report`',
        '`func NewReport(rows RowLister) *Report` where `RowLister` has the one method Report uses',
        '`func NewReport(deps map[string]any) *Report`',
      ],
      answer: 2,
      explanation: "A small consumer-side interface lets a test pass an in-memory fake. Accepting `*sql.DB` still needs a database, and a `map[string]any` throws away type checking.",
    },
    {
      kind: 'predict',
      prompt: 'A function-typed dependency. What does this program print?',
      code: `package main

import (
	"fmt"
	"time"
)

type Stamp struct {
	now func() time.Time
}

func (s Stamp) Label(msg string) string {
	return s.now().Format("15:04") + " " + msg
}

func main() {
	fixed := time.Date(2026, 1, 2, 8, 5, 0, 0, time.UTC)
	s := Stamp{now: func() time.Time { return fixed }}
	fmt.Println(s.Label("backup done"))
	fixed = fixed.Add(90 * time.Minute)
	fmt.Println(s.Label("upload done"))
}`,
      answer: `08:05 backup done
09:35 upload done`,
      explanation: "The closure captures the variable `fixed`, not its value at the time, so moving `fixed` forward moves the fake clock: a handy way to simulate time passing in tests.",
    },
    {
      kind: 'findbug',
      prompt: 'This type was refactored for testability, but one hidden dependency remains. Click it.',
      code: `type Cleaner struct {
	now  func() time.Time
	list func() ([]File, error)
	del  func(name string) error
}

func (c *Cleaner) Run(maxAge time.Duration) error {
	files, err := c.list()
	if err != nil {
		return err
	}
	for _, f := range files {
		if time.Since(f.Modified) > maxAge {
			if err := c.del(f.Name); err != nil {
				return err
			}
		}
	}
	return nil
}`,
      bugLines: [13],
      explanation: "`time.Since(t)` is `time.Now().Sub(t)`: it reads the real clock. Use `c.now().Sub(f.Modified)`.",
    },
  ],
  exercises: [
    {
      id: 'l3-di-constructor-ex1',
      title: 'Use the injected clock',
      kind: 'debug',
      difficulty: 'easy',
      prompt: md(
        "`Greeter` already receives a clock in `NewGreeter`, but `Greet` ignores it and calls `time.Now()` directly, so tests can't control the greeting. Fix `Greet` so it uses the injected `now` and returns:",
        "- `\"Good morning, <name>\"` before 12:00,\n- `\"Good afternoon, <name>\"` from 12:00 to 17:59,\n- `\"Good evening, <name>\"` from 18:00.",
        "The grader builds Greeters with fixed clocks at several times of day.",
      ),
      starter: greeter(`	h := time.Now().Hour()
	switch {
	case h < 12:
		return "Good morning, " + name
	case h < 18:
		return "Good afternoon, " + name
	default:
		return "Good evening, " + name
	}`),
      solution: greeter(`	h := g.now().Hour()
	switch {
	case h < 12:
		return "Good morning, " + name
	case h < 18:
		return "Good afternoon, " + name
	default:
		return "Good evening, " + name
	}`),
      hints: [
        "The clock is stored in `g.now`. How do you call a function stored in a field?",
        "Replace `time.Now()` with `g.now()`.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"testing"
	"time"
)

func TestGreet(t *testing.T) {
	tests := []struct {
		hour, min int
		want      string
	}{
		{0, 0, "Good morning, Ana"},
		{11, 59, "Good morning, Ana"},
		{12, 0, "Good afternoon, Ana"},
		{17, 59, "Good afternoon, Ana"},
		{18, 0, "Good evening, Ana"},
		{23, 30, "Good evening, Ana"},
	}
	for _, tt := range tests {
		at := time.Date(2026, 3, 14, tt.hour, tt.min, 0, 0, time.UTC)
		g := NewGreeter(func() time.Time { return at })
		if got := g.Greet("Ana"); got != tt.want {
			t.Errorf("at %02d:%02d Greet(\\"Ana\\") = %q, want %q", tt.hour, tt.min, got, tt.want)
		}
	}
}`,
      },
      expectedOutputDescription: '`TestGreet` passes for every time of day.',
    },
  ],
  summary: [
    'Dependency injection: a type receives what it depends on, usually through its constructor.',
    'Go needs no framework: small consumer-side interfaces and function values are enough.',
    'Hidden dependencies (time.Now, globals, os.Getenv, default clients) make tests depend on the environment.',
    'Wire concrete implementations once, in main; tests wire fakes.',
    'Inject things that touch time, randomness, I/O or other services, not pure computation.',
  ],
  furtherReading: [
    { title: 'Go Code Review Comments: Interfaces', url: 'https://go.dev/wiki/CodeReviewComments#interfaces', kind: 'official' },
    { title: 'Effective Go: Interfaces and other types', url: 'https://go.dev/doc/effective_go#interfaces_and_types', kind: 'official' },
    { title: 'Testing concurrent code with testing/synctest', url: 'https://go.dev/blog/synctest', kind: 'blog' },
  ],
  glossary: ['dependency-injection', 'synctest', 'consumer-side-interface', 'test-double', 'functional-options'],
  thinking: {
    model:
      'A type should be **handed** everything it talks to, not go out and grab it. If you can list a type\'s dependencies by reading its constructor\'s parameters, you can swap any of them in a test. Every hidden `time.Now()`, global or `os.Getenv` is a wire you cannot unplug.',
    questions: [
      'What does this type talk to: clock, randomness, database, HTTP, filesystem, environment?',
      'Which of those are reached through a global or created inside the type?',
      'What is the smallest interface or function type that covers what it actually uses?',
      'Where is the one place (usually `main`) that builds the real dependencies?',
    ],
    approach: [
      'List the side effects of the type; each one becomes a constructor parameter.',
      'For a single operation, accept a function (`now func() time.Time`); for several related ones, a small interface declared by the consumer.',
      'Store the dependencies in struct fields and use only those inside methods.',
      'Wire real implementations once in `main`, and fakes in tests.',
    ],
    rulesOfThumb: [
      'Inject things with side effects (time, randomness, I/O, other services); call pure functions directly.',
      'Define the interface where it is used, with only the methods used.',
      'Pass `time.Now`, the function, not `time.Now()`, its result.',
      'If a constructor takes more than five or six dependencies, the type is probably doing too much.',
    ],
    misconceptions: [
      {
        myth: 'Dependency injection in Go needs a container or framework.',
        reality: 'Constructor parameters, small interfaces and function values cover it. Code-generation wiring tools are optional and only pay off in very large graphs.',
      },
    ],
    models: ['small-interfaces', 'boundaries-and-contracts', 'one-owner-per-resource'],
  },
}
