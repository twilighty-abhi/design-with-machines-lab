import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l7a.ts'

export const lesson: Lesson = {
  id: 'l7-solid-in-go',
  moduleId: 'l7-m04-solid',
  title: 'SOLID, translated to Go',
  minutes: 18,
  glossary: ['sd-dependency-inversion', 'interface', 'embedding', 'accept-interfaces', 'consumer-side-interface'],
  objectives: [
    'Restate each SOLID principle in terms of packages, implicit interfaces and composition',
    'Extend behavior by adding types (open/closed) instead of growing switches',
    'Treat an interface\'s documented behavior as a contract every implementation must honor (Liskov)',
    'Keep interfaces small and consumer-owned (interface segregation, dependency inversion)',
    'Use function types and decorators, Go\'s lightweight tools for extension',
  ],
  skills: ['production', 'interfaces'],
  intro: md(
    "SOLID is five object-oriented design principles collected by Robert C. Martin: **S**ingle responsibility, **O**pen/closed, **L**iskov substitution, **I**nterface segregation and **D**ependency inversion. They were phrased for class hierarchies, and Go has no classes or inheritance, so a literal translation produces odd code.",
    "The *goals* still apply: code that changes for one reason, that can be extended without editing working code, whose abstractions can be trusted, and whose dependencies point at stable things. Go reaches those goals with different tools: packages instead of classes as the unit of responsibility, implicit interfaces and function types instead of abstract base classes, and embedding and wrapping instead of subclassing.",
    "Several principles come almost for free. The standard library's `io.Reader` and `io.Writer` are the textbook example of interface segregation, and consumer-defined interfaces are dependency inversion by default.",
  ),
  analogy: md(
    "Think of a professional kitchen. Each station has one job (single responsibility). A new dish is added by writing a new recipe card, not by rebuilding the stove (open/closed). Any qualified cook can take any shift at a station and the plates come out the same (Liskov). The pastry chef is trained on ovens and mixers, not on the deep fryer (interface segregation). And the head chef writes the menu in terms of \"a cook at the grill\", not \"Sam\" (dependency inversion).",
  ),
  visual: {
    spec: {
      kind: 'interface',
      props: {
        interfaces: [
          { name: 'io.Reader', methods: [{ sig: 'Read(p []byte) (n int, err error)' }] },
          { name: 'io.Writer', methods: [{ sig: 'Write(p []byte) (n int, err error)' }] },
          { name: 'io.ReadWriter', methods: [{ sig: 'Read(p []byte) (n int, err error)' }, { sig: 'Write(p []byte) (n int, err error)' }] },
          { name: 'io.Closer', methods: [{ sig: 'Close() error' }] },
        ],
        types: [
          { name: 'os.File', methods: [{ sig: 'Read(p []byte) (n int, err error)', receiver: 'pointer' }, { sig: 'Write(p []byte) (n int, err error)', receiver: 'pointer' }, { sig: 'Close() error', receiver: 'pointer' }] },
          { name: 'bytes.Buffer', methods: [{ sig: 'Read(p []byte) (n int, err error)', receiver: 'pointer' }, { sig: 'Write(p []byte) (n int, err error)', receiver: 'pointer' }] },
          { name: 'strings.Reader', methods: [{ sig: 'Read(p []byte) (n int, err error)', receiver: 'pointer' }] },
        ],
      },
    },
    caption: md(
      "Interface segregation in the standard library. Functions ask for the smallest interface they use: `io.Copy(dst io.Writer, src io.Reader)` accepts a `*strings.Reader`, which can't write or close, as its source. Larger interfaces like `io.ReadWriter` are composed by embedding the small ones, never the other way round. Connect the types and see which interfaces each pointer type satisfies.",
    ),
  },
  internals: md(
    "### The five principles in Go terms",
    "- **Single responsibility.** A package (and a type) should have one reason to change. Go's unit is the package: `net/http` serves and requests HTTP; `encoding/json` encodes; neither formats log lines. Split when two groups of people would change the code for unrelated reasons.\n- **Open/closed.** Extend by adding a type that satisfies an interface, or a function wrapped in a function type (`http.HandlerFunc`), instead of editing a `switch` over concrete types. Middleware and decorators wrap behavior without touching it.\n- **Liskov substitution.** Any implementation must be usable wherever the interface is expected without surprising the caller. In Go the compiler checks method *signatures*; the *behavior* is a contract written in doc comments. `io.Reader`'s documentation, for example, says how `n` and `err` relate; every reader must follow it.\n- **Interface segregation.** Clients shouldn't depend on methods they don't use. Small interfaces (one to three methods), composed by embedding, declared by consumers.\n- **Dependency inversion.** High-level policy and low-level detail both depend on an abstraction, and the abstraction is owned by the high-level side. In Go: the consumer declares the interface, the producer satisfies it implicitly (next module).",
    "### What Go removes",
    "- No inheritance means no fragile base classes and no Liskov violations through overridden methods. Embedding *promotes* methods but there's no virtual dispatch back into the outer type: an embedded type's method calling another of its own methods always calls its own version.\n- No `implements` keyword means segregating an interface later doesn't require editing implementations.",
    fence(`// Open/closed with a function type: any func with the right signature is a Rule.
type RuleFunc func(o Order) int

func (f RuleFunc) Discount(o Order) int { return f(o) }`),
  ),
  deepDive: md(
    "### Contracts the compiler can't check",
    "Signatures are the easy part of Liskov. Examples of behavioral contracts in the standard library: `io.Reader` may return `n > 0` together with `io.EOF`; `sort.Interface.Less` must be a strict weak ordering; `http.Handler` must not use the `ResponseWriter` after `ServeHTTP` returns; `context`-aware methods should return promptly once the context is done. Write your own interface's contract in its doc comment, and test implementations against it (a contract test, as in the ports and adapters lesson).",
    "### SRP is about change, not size",
    "\"One responsibility\" doesn't mean \"one method\" or \"one file\". `strings` has dozens of functions and one reason to change: string manipulation. A 40-line handler that parses, validates, applies a pricing rule, writes SQL and formats an email has five.",
    "### Don't chase SOLID for its own sake",
    "Each principle adds indirection. A `switch` over three cases that never grows is clearer than three types and an interface. Apply open/closed where variation actually happens, usually where new cases arrive from outside the team (plugins, new payment providers, new rules from the business).",
  ),
  example: {
    runnable: true,
    code: `package main

import "fmt"

type Order struct {
	Items    int
	Subtotal int // cents
	Member   bool
}

// Rule returns a discount in cents.
// Contract: 0 <= Discount(o) <= o.Subtotal, and it has no side effects.
type Rule interface {
	Discount(o Order) int
}

// RuleFunc lets an ordinary function satisfy Rule, like http.HandlerFunc.
type RuleFunc func(o Order) int

func (f RuleFunc) Discount(o Order) int { return f(o) }

type Percent struct{ Pct int }

func (p Percent) Discount(o Order) int { return o.Subtotal * p.Pct / 100 }

type Bulk struct{ MinItems, Off int }

func (b Bulk) Discount(o Order) int {
	if o.Items < b.MinItems {
		return 0
	}
	return min(b.Off, o.Subtotal)
}

// Pricer depends only on the Rule abstraction. New rules never edit it.
type Pricer struct{ rules []Rule }

func (p Pricer) Total(o Order) int {
	best := 0
	for _, r := range p.rules {
		best = max(best, r.Discount(o))
	}
	return o.Subtotal - best
}

// Presentation is a separate responsibility from pricing.
func receipt(o Order, total int) string {
	return fmt.Sprintf("items=%d subtotal=%s total=%s", o.Items, money(o.Subtotal), money(total))
}

func money(c int) string { return fmt.Sprintf("%d.%02d", c/100, c%100) }

func main() {
	member := RuleFunc(func(o Order) int {
		if !o.Member {
			return 0
		}
		return min(500, o.Subtotal)
	})
	p := Pricer{rules: []Rule{Percent{Pct: 10}, Bulk{MinItems: 5, Off: 1500}, member}}

	orders := []Order{
		{Items: 1, Subtotal: 2000},
		{Items: 6, Subtotal: 9000},
		{Items: 2, Subtotal: 3000, Member: true},
		{Items: 1, Subtotal: 300, Member: true},
	}
	for _, o := range orders {
		fmt.Println(receipt(o, p.Total(o)))
	}
}`,
    expectedOutput: `items=1 subtotal=20.00 total=18.00
items=6 subtotal=90.00 total=75.00
items=2 subtotal=30.00 total=25.00
items=1 subtotal=3.00 total=0.00`,
  },
  walkthrough: [
    { lines: [11, 15], text: "**Interface segregation and Liskov.** `Rule` has one method, and its doc comment states the behavioral contract every implementation must keep. The compiler checks the signature; tests and reviewers check the contract." },
    { lines: [17, 20], text: "**Open/closed, Go style.** `RuleFunc` is a function type with a method, so any function `func(Order) int` becomes a `Rule` with a conversion. This is exactly how `http.HandlerFunc` works." },
    { lines: [22, 33], text: "Two rules as small value types. `Bulk` clamps with the built-in `min` (Go 1.21) so it honors the contract even for tiny orders." },
    { lines: [35, 44], text: "**Dependency inversion.** `Pricer` is high-level policy (\"apply the best discount\") and depends only on `Rule`. Adding a rule means adding a value to the slice, never editing `Total`." },
    { lines: [46, 51], text: "**Single responsibility.** Formatting money for a receipt changes for different reasons (locale, layout) than pricing does, so it's a separate function. In a real service it would live in the delivery adapter." },
    { lines: [53, 71], text: "The member discount is a closure converted to `RuleFunc`. The last order shows why the contract matters: without `min(500, o.Subtotal)` the member rule would return 500 on a 300-cent order and the total would go negative." },
  ],
  mistakes: [
    {
      title: 'Open/closed: a type switch that grows with every new case',
      wrong: `func discount(r any, o Order) int {
	switch r := r.(type) {
	case Percent:
		return o.Subtotal * r.Pct / 100
	case Bulk:
		// ...
	case Coupon: // every new rule edits this function
		// ...
	}
	return 0
}`,
      right: `type Rule interface{ Discount(o Order) int }

func (c Coupon) Discount(o Order) int { /* ... */ }`,
      explanation: "Each new rule modifies shared, tested code and every author must touch the same function. With an interface, a new rule is a new type in its own file; `Pricer` is untouched. (A switch is fine when the set of cases is closed and small.)",
    },
    {
      title: 'Liskov: an implementation that breaks the documented contract',
      wrong: `type Flat struct{ Off int }

func (f Flat) Discount(o Order) int { return f.Off } // may exceed Subtotal`,
      right: `func (f Flat) Discount(o Order) int { return min(f.Off, o.Subtotal) }`,
      explanation: "The code compiles because the signature matches, but `Pricer` now produces negative totals. Callers can only rely on an abstraction if every implementation keeps its promises; enforce them with a contract test over all rules.",
    },
    {
      title: 'Interface segregation: a fat interface every consumer must satisfy',
      wrong: `type Storage interface {
	Get(id string) (Book, error)
	Save(b Book) error
	Delete(id string) error
	List() ([]Book, error)
	Migrate() error
	Backup(w io.Writer) error
}

func Titles(s Storage) []string { /* only calls List */ }`,
      right: `type BookLister interface{ List() ([]Book, error) }

func Titles(s BookLister) []string { /* ... */ }`,
      explanation: "`Titles` only lists, but every fake passed to it must implement six methods, and a change to `Backup`'s signature breaks all of those fakes even though `Titles` never backs anything up. Ask for the one method you use.",
    },
    {
      title: 'Embedding as inheritance: expecting "virtual" dispatch',
      wrong: `type Base struct{}

func (Base) Name() string     { return "base" }
func (b Base) Greet() string  { return "hi " + b.Name() }

type Child struct{ Base }

func (Child) Name() string { return "child" }

// Child{}.Greet() returns "hi base", not "hi child"`,
      right: `type Namer interface{ Name() string }

func Greet(n Namer) string { return "hi " + n.Name() }

// Greet(Child{}) returns "hi child"`,
      explanation: "Embedding promotes methods, but `Base.Greet` always calls `Base.Name`; there is no override. If behavior must vary, take an interface parameter (composition) instead of simulating a template-method base class.",
    },
  ],
  bestPractices: [
    "Draw responsibilities around reasons to change, and express them as packages.",
    "Extend with new types or function values that satisfy a small interface; use function types (`XxxFunc`) for single-method interfaces.",
    "Write each interface's behavioral contract in its doc comment and test every implementation against it.",
    "Ask for the smallest interface you use; compose larger ones by embedding small ones.",
    "Apply a principle where variation really happens; a small closed switch beats speculative abstraction.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'Embedding is not inheritance. What does this print?',
      code: `package main

import "fmt"

type Base struct{}

func (Base) Name() string    { return "base" }
func (b Base) Greet() string { return "hi " + b.Name() }

type Child struct{ Base }

func (Child) Name() string { return "child" }

type Namer interface{ Name() string }

func greet(n Namer) string { return "hi " + n.Name() }

func main() {
	c := Child{}
	fmt.Println(c.Greet())
	fmt.Println(greet(c))
}`,
      answer: `hi base
hi child`,
      explanation: "`c.Greet()` is promoted from `Base`, and inside it `b` is a `Base`, so it calls `Base.Name`. Passing `c` as a `Namer` dispatches to `Child.Name`. Vary behavior through interfaces, not embedding.",
    },
    {
      kind: 'mcq',
      prompt: 'Which standard library design is the clearest example of interface segregation?',
      options: [
        '`fmt.Println` accepting `...any`',
        '`io.Reader` and `io.Writer` as one-method interfaces, composed into `io.ReadWriter`',
        '`sync.Mutex` having `Lock` and `Unlock`',
        '`errors.New` returning a pointer',
      ],
      answer: 1,
      explanation: "Functions ask for exactly the capability they use (`io.Copy` wants a Writer and a Reader), and larger interfaces are built by embedding small ones.",
    },
    {
      kind: 'findbug',
      prompt: 'Every `Rule` must return a discount between 0 and the subtotal. Click the line that violates the contract.',
      code: `type Coupon struct {
	Code string
	Off  int
}

func (c Coupon) Discount(o Order) int {
	if c.Code == "" {
		return 0
	}
	return c.Off
}`,
      bugLines: [10],
      explanation: "A coupon worth more than the order produces a negative total. Return `min(c.Off, o.Subtotal)`. The compiler can't catch this; a contract test can.",
    },
    {
      kind: 'mcq',
      prompt: 'Single responsibility in Go is best applied at which level?',
      options: [
        'One method per type',
        'One exported function per file',
        'A package (and its types) should have one reason to change',
        'One goroutine per responsibility',
      ],
      answer: 2,
      explanation: "The package is Go's unit of encapsulation and naming. `strings` has many functions but one reason to change.",
    },
  ],
  exercises: [
    {
      id: 'l7-solid-in-go-ex1',
      title: 'Extend pricing without editing Pricer',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "`Pricer` and the `Rule` contract (`0 <= Discount(o) <= o.Subtotal`) are fixed. Add behavior **only by writing new types**:",
        "1. `Capped{Rule Rule, Max int}`: a decorator that returns the wrapped rule's discount, but never more than `Max`.\n2. `Stack{Rules []Rule}`: returns the **sum** of its rules' discounts, clamped to the order's subtotal so it keeps the contract.\n3. `Coupon{Off int}`: a flat discount that must also keep the contract.",
        "The tests check specific values and run a contract test over every rule on many orders.",
      ),
      starter: `package main

import "fmt"

type Order struct {
	Items    int
	Subtotal int
}

// Rule contract: 0 <= Discount(o) <= o.Subtotal.
type Rule interface {
	Discount(o Order) int
}

type Percent struct{ Pct int }

func (p Percent) Discount(o Order) int { return o.Subtotal * p.Pct / 100 }

// Pricer must not be edited.
type Pricer struct{ Rule Rule }

func (p Pricer) Total(o Order) int { return o.Subtotal - p.Rule.Discount(o) }

type Capped struct {
	Rule Rule
	Max  int
}

func (c Capped) Discount(o Order) int {
	// TODO
	return 0
}

type Stack struct{ Rules []Rule }

func (s Stack) Discount(o Order) int {
	// TODO
	return 0
}

type Coupon struct{ Off int }

func (c Coupon) Discount(o Order) int {
	// TODO
	return 0
}

func main() {
	p := Pricer{Rule: Stack{Rules: []Rule{Capped{Rule: Percent{Pct: 50}, Max: 1000}, Coupon{Off: 300}}}}
	fmt.Println(p.Total(Order{Items: 1, Subtotal: 5000}))
}`,
      solution: `package main

import "fmt"

type Order struct {
	Items    int
	Subtotal int
}

// Rule contract: 0 <= Discount(o) <= o.Subtotal.
type Rule interface {
	Discount(o Order) int
}

type Percent struct{ Pct int }

func (p Percent) Discount(o Order) int { return o.Subtotal * p.Pct / 100 }

// Pricer must not be edited.
type Pricer struct{ Rule Rule }

func (p Pricer) Total(o Order) int { return o.Subtotal - p.Rule.Discount(o) }

type Capped struct {
	Rule Rule
	Max  int
}

func (c Capped) Discount(o Order) int {
	return min(c.Rule.Discount(o), c.Max)
}

type Stack struct{ Rules []Rule }

func (s Stack) Discount(o Order) int {
	sum := 0
	for _, r := range s.Rules {
		sum += r.Discount(o)
	}
	return min(sum, o.Subtotal)
}

type Coupon struct{ Off int }

func (c Coupon) Discount(o Order) int {
	return min(c.Off, o.Subtotal)
}

func main() {
	p := Pricer{Rule: Stack{Rules: []Rule{Capped{Rule: Percent{Pct: 50}, Max: 1000}, Coupon{Off: 300}}}}
	fmt.Println(p.Total(Order{Items: 1, Subtotal: 5000}))
}`,
      hints: [
        "Each method is one or two lines with the built-in `min` (Go 1.21).",
        "`Capped` calls the wrapped rule and limits the result: that is the decorator pattern, done by composition.",
        "`Stack` sums its rules, then clamps the sum to `o.Subtotal`; `Coupon` clamps its flat amount the same way.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import "testing"

func TestValues(t *testing.T) {
	o := Order{Items: 1, Subtotal: 5000}
	cases := []struct {
		name string
		r    Rule
		want int
	}{
		{"capped below", Capped{Rule: Percent{Pct: 10}, Max: 1000}, 500},
		{"capped above", Capped{Rule: Percent{Pct: 50}, Max: 1000}, 1000},
		{"coupon", Coupon{Off: 300}, 300},
		{"stack", Stack{Rules: []Rule{Percent{Pct: 10}, Coupon{Off: 300}}}, 800},
		{"nested", Stack{Rules: []Rule{Capped{Rule: Percent{Pct: 50}, Max: 1000}, Coupon{Off: 300}}}, 1300},
		{"empty stack", Stack{}, 0},
	}
	for _, c := range cases {
		if got := c.r.Discount(o); got != c.want {
			t.Errorf("%s: Discount = %d, want %d", c.name, got, c.want)
		}
	}
	if got := (Pricer{Rule: Coupon{Off: 300}}).Total(o); got != 4700 {
		t.Errorf("Pricer total = %d, want 4700", got)
	}
}

func TestRuleContract(t *testing.T) {
	rules := map[string]Rule{
		"coupon":       Coupon{Off: 700},
		"capped":       Capped{Rule: Coupon{Off: 700}, Max: 400},
		"stack":        Stack{Rules: []Rule{Percent{Pct: 60}, Coupon{Off: 700}}},
		"stack-capped": Stack{Rules: []Rule{Capped{Rule: Percent{Pct: 90}, Max: 5000}, Coupon{Off: 700}}},
	}
	for name, r := range rules {
		for _, sub := range []int{0, 1, 99, 500, 700, 1000, 10000} {
			d := r.Discount(Order{Items: 1, Subtotal: sub})
			if d < 0 || d > sub {
				t.Errorf("%s on subtotal %d: discount %d breaks 0 <= d <= subtotal", name, sub, d)
			}
		}
	}
	if (Coupon{Off: 700}).Discount(Order{Subtotal: 10000}) != 700 {
		t.Error("coupon should give its full amount on a large order")
	}
}`,
      },
      expectedOutputDescription: 'Both tests pass.',
    },
  ],
  summary: [
    'SOLID\'s goals carry over to Go; its class-based mechanics do not.',
    'Single responsibility is about reasons to change, usually expressed per package.',
    'Open/closed: extend with new types, function types (XxxFunc) and decorators, not growing switches.',
    'Liskov: the compiler checks signatures; doc-comment contracts and contract tests check behavior.',
    'Interface segregation and dependency inversion: small, consumer-owned interfaces, as in io.Reader and io.Writer.',
  ],
  furtherReading: [
    { title: 'Dave Cheney: SOLID Go Design', url: 'https://dave.cheney.net/2016/08/20/solid-go-design', kind: 'blog', note: 'The GolangUK 2016 talk as an article.' },
    { title: 'Package io: Reader contract', url: 'https://pkg.go.dev/io#Reader', kind: 'package', note: 'A behavioral contract written in a doc comment.' },
    { title: 'Effective Go: Embedding', url: 'https://go.dev/doc/effective_go#embedding', kind: 'official' },
    { title: 'Package net/http: HandlerFunc', url: 'https://pkg.go.dev/net/http#HandlerFunc', kind: 'package' },
  ],
  thinking: {
    model:
      "SOLID's goals survive the move to Go; its class mechanics do not. Turn each principle into a question about packages, small interfaces and composition: one reason to change per package, extension by adding types, contracts that hold for every implementation, and interfaces owned by whoever calls them.",
    questions: [
      'How many unrelated reasons would make this package change?',
      'Does adding a new case mean editing a switch, or adding a type?',
      "Does every implementation honour the interface's documented behaviour, not just its signatures?",
      'Does this consumer depend on methods it never calls?',
      'Does high-level code name a concrete low-level type it could take as an interface?',
    ],
    approach: [
      'Name the reasons each package changes, and split it when two unrelated reasons keep colliding.',
      'Replace a growing type switch with an interface or function type that new cases implement.',
      'Write the behavioural contract in the doc comment and back it with a shared contract test.',
      'Shrink interfaces to what each consumer calls, composing larger ones from small ones if needed.',
      'Add cross-cutting behaviour (logging, retries) with decorators that wrap an interface in the same interface.',
    ],
    rulesOfThumb: [
      'One to three methods is the default size for an interface; io.Reader is the model.',
      'Embedding is composition, not inheritance; the embedded type never calls back into the outer type.',
      'A switch over a closed set you own is fine; open/closed matters when other people add cases.',
      'Apply a principle to remove a real pain, not as a checklist.',
    ],
    misconceptions: [
      {
        myth: 'SOLID does not apply to Go because Go has no classes.',
        reality: 'The goals apply fully; Go reaches them with packages, implicit interfaces and composition.',
      },
      {
        myth: 'Embedding a struct gives you overridable methods, like subclassing.',
        reality: 'Methods of the embedded type call its own methods; there is no virtual dispatch back to the outer type.',
      },
    ],
    models: ['small-interfaces', 'boundaries-and-contracts', 'name-the-tradeoff'],
  },
}
