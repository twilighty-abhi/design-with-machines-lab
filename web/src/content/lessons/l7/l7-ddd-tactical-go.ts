import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l7a.ts'

export const lesson: Lesson = {
  id: 'l7-ddd-tactical-go',
  moduleId: 'l7-m02-ddd',
  title: 'Entities, value objects and aggregates in Go',
  minutes: 16,
  glossary: ['sd-entity', 'sd-value-object', 'sd-aggregate', 'sd-domain-event', 'value-semantics', 'comparable'],
  objectives: [
    'Distinguish entities (identity) from value objects (compared by value, immutable)',
    'Write validating constructors and unexported fields so invalid states cannot be built from outside the package',
    'Implement an aggregate root whose methods are the only way to change it, protecting its invariants',
    'Record domain events inside an aggregate and hand them to the caller',
    'Know which guarantees Go gives at the package boundary and which it does not',
  ],
  skills: ['production', 'data-structures'],
  intro: md(
    "Inside a bounded context, DDD gives you a few building blocks. An **entity** has an identity that persists while its attributes change: order `o-1` is the same order after you add a line. A **value object** has no identity; it *is* its attributes: 2.50 EUR equals any other 2.50 EUR, and \"changing\" it means making a new one.",
    "An **aggregate** is a cluster of entities and values treated as one unit for changes, with one entity as its **root**. Outside code holds a reference only to the root and changes the aggregate only through the root's methods, so the root can enforce the **invariants**: rules that must hold after every change, like \"a submitted order can't get new lines\" or \"all lines share the order's currency\".",
    "Go has no classes, `private` keyword or `final` fields, but it has what you need: unexported fields hide state outside the package, constructors validate, value receivers and value types give copy semantics, and methods on a pointer root are the only door in. The consistency-boundary side of aggregates (one aggregate per transaction, references by id) is covered in the system design track's [Entities, value objects and aggregates](/lesson/b2-ddd-aggregates).",
  ),
  analogy: md(
    "A banknote is a value object: you don't care *which* 10-euro note you get, only its value, and you can't edit the printed number; you exchange it. Your bank account is an entity: its balance changes but it remains *your* account. A shopping order at a till is an aggregate: the cashier (the root) is the only one allowed to add or void items, and once the receipt is printed, nobody adds anything to it.",
  ),
  visual: {
    spec: {
      kind: 'exec',
      props: {
        title: 'A value object is copied, never edited',
        code: `package main

import "fmt"

type Money struct {
	cents    int64
	currency string
}

func (m Money) Add(o Money) Money {
	return Money{cents: m.cents + o.cents, currency: m.currency}
}

func main() {
	price := Money{cents: 250, currency: "EUR"}
	total := price.Add(Money{cents: 100, currency: "EUR"})
	fmt.Println(price.cents, total.cents, price == Money{cents: 250, currency: "EUR"})
}`,
        steps: [
          { line: 15, note: '`price` is a struct value on `main`\'s stack frame (address illustrative).', frames: [{ func: 'main', vars: [{ name: 'price', type: 'Money', value: '{250 EUR}', addr: '0xc000012080', changed: true }] }] },
          { line: 16, note: 'Calling `price.Add` with a **value receiver**: `m` is a copy of `price`, and `o` is a copy of the argument.', frames: [{ func: 'main', vars: [{ name: 'price', type: 'Money', value: '{250 EUR}', addr: '0xc000012080' }] }, { func: 'Money.Add', vars: [{ name: 'm', type: 'Money', value: '{250 EUR}', changed: true }, { name: 'o', type: 'Money', value: '{100 EUR}', changed: true }] }] },
          { line: 11, note: '`Add` builds and returns a **new** `Money`. Neither `m` nor `price` is modified.', frames: [{ func: 'main', vars: [{ name: 'price', type: 'Money', value: '{250 EUR}', addr: '0xc000012080' }] }, { func: 'Money.Add', vars: [{ name: 'm', type: 'Money', value: '{250 EUR}' }, { name: 'o', type: 'Money', value: '{100 EUR}' }] }] },
          { line: 16, note: 'The result is stored in `total`. `price` still holds 250.', frames: [{ func: 'main', vars: [{ name: 'price', type: 'Money', value: '{250 EUR}', addr: '0xc000012080' }, { name: 'total', type: 'Money', value: '{350 EUR}', addr: '0xc0000120a0', changed: true }] }] },
          { line: 17, note: 'Structs with comparable fields can be compared with `==`, field by field. Equal values are interchangeable: that is what makes `Money` a value object.', frames: [{ func: 'main', vars: [{ name: 'price', type: 'Money', value: '{250 EUR}', addr: '0xc000012080' }, { name: 'total', type: 'Money', value: '{350 EUR}', addr: '0xc0000120a0' }] }], output: '250 350 true\n' },
        ],
      },
    },
    caption: md(
      "Step through a value object. Because `Add` has a value receiver and returns a new `Money`, nothing anyone holds can change underneath them, which is exactly the property you want for amounts, dates, addresses and identifiers. Addresses are illustrative; escape analysis decides where values actually live.",
    ),
  },
  internals: md(
    "### What Go guarantees",
    "- **Spec guarantee:** lower-case (unexported) fields and functions can't be referenced from other packages. Code in another package cannot set `order.submitted = false` or append to `order.lines` directly.\n- **Spec guarantee:** struct values are copied on assignment and when passed by value; two struct values are equal with `==` if all their fields are comparable and equal. That gives value objects copy semantics and value equality for free, as long as their fields are comparable (no slices or maps).\n- **Spec guarantee:** a composite literal of an *exported* type with unexported fields can only set those fields inside the package. Outside, `Money{}` is the only literal possible.",
    "### What Go does not guarantee",
    "- The **zero value** is always constructible: `var o Order` works in any package. Either make the zero value invalid-but-harmless (methods return an error for it) or make it usable. You can't force callers through `NewOrder`.\n- Inside the package, anything goes. Invariants are enforced by discipline within the package and by tests, not by the compiler.\n- Returning a slice field hands out the backing array. A getter like `func (o *Order) Lines() []Line { return o.lines }` lets callers mutate the aggregate's internals; return a copy (`slices.Clone`).",
    "### Shape of an aggregate in Go",
    fence(`type Order struct {      // aggregate root, an entity
	id        OrderID          // identity
	currency  string
	lines     []line           // internal entities/values, unexported
	submitted bool
	events    []any            // domain events recorded by methods
}

func NewOrder(id OrderID, currency string) (*Order, error) // validates
func (o *Order) AddLine(sku string, qty int, price Money) error
func (o *Order) Submit() error
func (o *Order) PullEvents() []any`),
    "Methods use pointer receivers because the root is mutable and has identity; value objects use value receivers and return new values.",
  ),
  deepDive: md(
    "### Domain events",
    "A domain event records that something meaningful happened (`OrderSubmitted`). The aggregate appends events while enforcing rules; the application layer pulls them after saving and publishes them, often via a transactional outbox (covered later in [Consistency and messaging](/lesson/l7-distributed-consistency)). Keeping publishing out of the aggregate keeps it pure and testable: a test asserts on `PullEvents()` instead of mocking a broker.",
    "### Rehydrating from storage",
    "A repository adapter in another package can't set unexported fields. Common solutions: an exported constructor used only by adapters (`loan.Rehydrate(id, lines, submitted)`), keeping the adapter in the same package, or having the adapter build the aggregate through its normal methods. Pick one and document it; don't export fields just for the database.",
    "### Aggregate size",
    "Keep aggregates small: just the data needed to enforce invariants that must hold *immediately*. If an order and a customer's loyalty points don't need to be consistent in the same transaction, they belong to different aggregates that reference each other by id.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"errors"
	"fmt"
)

var (
	ErrCurrencyMismatch = errors.New("currency mismatch")
	ErrSubmitted        = errors.New("order already submitted")
	ErrEmpty            = errors.New("order has no lines")
	ErrBadQuantity      = errors.New("quantity must be positive")
)

// ---- value object: immutable, compared by value ----

type Money struct {
	cents    int64
	currency string
}

func NewMoney(cents int64, currency string) (Money, error) {
	if cents < 0 || len(currency) != 3 {
		return Money{}, fmt.Errorf("invalid money %d %q", cents, currency)
	}
	return Money{cents: cents, currency: currency}, nil
}

func (m Money) Times(n int) Money {
	return Money{cents: m.cents * int64(n), currency: m.currency}
}

func (m Money) String() string {
	return fmt.Sprintf("%d.%02d %s", m.cents/100, m.cents%100, m.currency)
}

// ---- aggregate root: the only way to change an order ----

type line struct {
	sku   string
	qty   int
	price Money
}

type OrderSubmitted struct {
	OrderID string
	Total   Money
}

type Order struct {
	id        string
	currency  string
	lines     []line
	submitted bool
	events    []any
}

func NewOrder(id, currency string) (*Order, error) {
	if id == "" {
		return nil, errors.New("order needs an id")
	}
	return &Order{id: id, currency: currency}, nil
}

func (o *Order) AddLine(sku string, qty int, price Money) error {
	switch {
	case o.submitted:
		return ErrSubmitted
	case qty <= 0:
		return ErrBadQuantity
	case price.currency != o.currency:
		return ErrCurrencyMismatch
	}
	o.lines = append(o.lines, line{sku: sku, qty: qty, price: price})
	return nil
}

func (o *Order) Total() Money {
	t := Money{currency: o.currency}
	for _, l := range o.lines {
		t.cents += l.price.Times(l.qty).cents
	}
	return t
}

func (o *Order) Submit() error {
	if o.submitted {
		return ErrSubmitted
	}
	if len(o.lines) == 0 {
		return ErrEmpty
	}
	o.submitted = true
	o.events = append(o.events, OrderSubmitted{OrderID: o.id, Total: o.Total()})
	return nil
}

// PullEvents hands recorded events to the caller and clears them.
func (o *Order) PullEvents() []any {
	ev := o.events
	o.events = nil
	return ev
}

func main() {
	pen, _ := NewMoney(250, "EUR")
	pad, _ := NewMoney(1200, "EUR")
	hat, _ := NewMoney(900, "USD")
	_, err := NewMoney(-5, "EUR")
	fmt.Println(err)

	o, _ := NewOrder("o-1", "EUR")
	fmt.Println(o.AddLine("pen", 3, pen), o.AddLine("pad", 1, pad))
	fmt.Println(o.AddLine("hat", 1, hat))
	fmt.Println(o.AddLine("pen", 0, pen))
	fmt.Println("total:", o.Total())

	fmt.Println(o.Submit(), o.Submit())
	fmt.Println(o.AddLine("pen", 1, pen))
	fmt.Printf("%+v\\n", o.PullEvents())
	fmt.Println(len(o.PullEvents()), pen == Money{cents: 250, currency: "EUR"})
}`,
    expectedOutput: `invalid money -5 "EUR"
<nil> <nil>
currency mismatch
quantity must be positive
total: 19.50 EUR
<nil> order already submitted
order already submitted
[{OrderID:o-1 Total:19.50 EUR}]
0 true`,
  },
  walkthrough: [
    { lines: [15, 35], text: "`Money` is a **value object**: unexported fields, a validating constructor, and methods with value receivers that return new values. `String` makes it print nicely." },
    { lines: [37, 55], text: "The aggregate's parts. `line` is unexported, so no other package can even name it. `Order` keeps everything unexported; its identity is `id`. `OrderSubmitted` is a domain event, exported because other code will consume it." },
    { lines: [58, 76], text: "`NewOrder` validates on the way in. `AddLine` checks every invariant before touching state: not submitted, positive quantity, same currency. Either the change is valid and applied, or nothing changes." },
    { lines: [78, 103], text: "`Total` is derived, never stored, so it can't disagree with the lines. `Submit` enforces \"no empty orders\" and \"submit once\", then records an event. `PullEvents` lets the application layer take events after saving." },
    { lines: [105, 122], text: "`main` plays the application layer. Each rejected change returns a domain error and leaves the order untouched. The second `PullEvents` returns nothing because events are handed out once, and `pen == Money{...}` is true: value objects compare by value." },
  ],
  mistakes: [
    {
      title: 'Exported fields on an aggregate',
      wrong: `type Order struct {
	ID        string
	Lines     []Line
	Submitted bool
}

// anywhere in the codebase:
order.Lines = append(order.Lines, Line{SKU: "x", Qty: -4})`,
      right: `type Order struct {
	id        string
	lines     []line
	submitted bool
}

func (o *Order) AddLine(sku string, qty int, price Money) error { /* checks */ }`,
      explanation: "With exported fields every caller can skip the rules, so invariants hold only if *every* caller remembers them. Unexported fields plus methods make the root the only door.",
    },
    {
      title: 'Returning the internal slice',
      wrong: `func (o *Order) Lines() []Line { return o.lines }

ls := o.Lines()
ls[0].Qty = 0 // edits the aggregate's backing array`,
      right: `func (o *Order) Lines() []Line { return slices.Clone(o.lines) }`,
      explanation: "A slice header shares its backing array, so the caller can mutate the aggregate's internals without going through any method. Return a copy (or an iterator) from getters.",
    },
    {
      title: 'Value objects with pointer receivers that mutate',
      wrong: `func (m *Money) Add(o Money) { m.cents += o.cents }

price := order.Price()
price.Add(discount) // did this change the order? depends on what Price returned`,
      right: `func (m Money) Add(o Money) Money {
	return Money{cents: m.cents + o.cents, currency: m.currency}
}`,
      explanation: "A mutable value object shared between two holders changes underneath one of them. Value receivers returning new values make sharing safe and reasoning local.",
    },
    {
      title: 'Validating in the handler instead of the domain',
      wrong: `if req.Qty <= 0 {
	http.Error(w, "bad qty", 400)
	return
}
order.Lines = append(order.Lines, ...)`,
      right: `err := order.AddLine(req.SKU, req.Qty, price)
switch {
case errors.Is(err, ErrBadQuantity), errors.Is(err, ErrCurrencyMismatch):
	http.Error(w, err.Error(), http.StatusBadRequest)
	return
case errors.Is(err, ErrSubmitted):
	http.Error(w, err.Error(), http.StatusConflict)
	return
case err != nil:
	http.Error(w, "internal error", http.StatusInternalServerError)
	return
}`,
      explanation: "Rules checked in one handler are missing from the next entry point (a queue consumer, an admin CLI). Put the rule in the aggregate and let adapters map its error.",
    },
  ],
  bestPractices: [
    "Make value objects small, comparable structs with unexported fields, a validating constructor and value receivers.",
    "Give aggregate roots unexported state and pointer-receiver methods named in the domain language; check all invariants before mutating.",
    "Derive values (totals, counts) instead of storing them alongside the data they summarize.",
    "Record domain events in the aggregate; let the application layer publish them after a successful save.",
    "Never return internal slices or maps from getters; clone them.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'Which of these is best modeled as a value object?',
      options: [
        'A library member, identified by a membership number',
        'An order that changes status over time',
        'A date range (start, end) used for a loan period',
        'A bank account',
      ],
      answer: 2,
      explanation: "Two date ranges with the same start and end are interchangeable, and you'd replace one rather than edit it. Members, orders and accounts keep an identity while their attributes change: entities.",
    },
    {
      kind: 'predict',
      prompt: 'The getter returns the internal slice. What does this print?',
      code: `package main

import "fmt"

type Cart struct{ items []string }

func (c *Cart) Add(s string)    { c.items = append(c.items, s) }
func (c *Cart) Items() []string { return c.items }
func (c *Cart) Count() int      { return len(c.items) }

func main() {
	c := &Cart{}
	c.Add("pen")
	c.Add("pad")
	got := c.Items()
	got[0] = "HACKED"
	fmt.Println(c.Items(), c.Count())
}`,
      answer: '[HACKED pad] 2',
      explanation: "`Items` returns a slice header pointing at the cart's own backing array, so writing `got[0]` mutates the aggregate without any method seeing it. Return `slices.Clone(c.items)`.",
    },
    {
      kind: 'findbug',
      prompt: 'The invariant is "a submitted order never changes". Click the line that can violate it.',
      code: `func (o *Order) AddLine(sku string, qty int, price Money) error {
	if qty <= 0 {
		return ErrBadQuantity
	}
	o.lines = append(o.lines, line{sku, qty, price})
	if o.submitted {
		return ErrSubmitted
	}
	return nil
}`,
      bugLines: [5],
      explanation: "The line is appended *before* the submitted check, so a rejected call still changes the order. Check every invariant first, then mutate.",
    },
    {
      kind: 'mcq',
      prompt: 'Another package writes `var o loan.Order` (zero value) and calls `o.Submit()`. What does Go guarantee?',
      options: [
        'It doesn\'t compile because Order has unexported fields',
        'It compiles; the zero value is always constructible, so Submit must handle it sensibly',
        'It panics because NewOrder was not called',
        'Go automatically calls NewOrder',
      ],
      answer: 1,
      explanation: "Unexported fields prevent setting fields from outside, not declaring a zero value. Design methods so the zero value fails safely (here `Submit` returns `ErrEmpty`).",
    },
  ],
  exercises: [
    {
      id: 'l7-ddd-tactical-go-ex1',
      title: 'Loan renewals with invariants and events',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "Implement `(*Loan).Renew(now time.Time) error` for the lending aggregate. Rules, checked in this order:",
        "1. A returned loan can't be renewed: `ErrReturned`.\n2. An overdue loan (`now` after `due`) can't be renewed: `ErrOverdue`.\n3. A loan with a pending reservation by another member can't be renewed: `ErrReserved`.\n4. At most 2 renewals: the third attempt returns `ErrRenewalLimit`.",
        "On success move `due` forward by `LoanPeriod` (14 days) **from the current due date**, increment `renewals`, and record a `LoanRenewed{LoanID, NewDue}` event. A rejected renewal must not change anything or record an event.",
      ),
      starter: `package main

import (
	"errors"
	"fmt"
	"time"
)

const LoanPeriod = 14 * 24 * time.Hour

var (
	ErrReturned     = errors.New("loan already returned")
	ErrOverdue      = errors.New("loan is overdue")
	ErrReserved     = errors.New("copy is reserved by another member")
	ErrRenewalLimit = errors.New("renewal limit reached")
)

type LoanRenewed struct {
	LoanID string
	NewDue time.Time
}

type Loan struct {
	id       string
	due      time.Time
	renewals int
	returned bool
	reserved bool
	events   []any
}

func (l *Loan) Renew(now time.Time) error {
	// TODO: check rules in order, then extend due, count, record event
	return nil
}

func (l *Loan) Due() time.Time { return l.due }

func (l *Loan) PullEvents() []any {
	ev := l.events
	l.events = nil
	return ev
}

func main() {
	fmt.Println("run the tests")
}`,
      solution: `package main

import (
	"errors"
	"fmt"
	"time"
)

const LoanPeriod = 14 * 24 * time.Hour

var (
	ErrReturned     = errors.New("loan already returned")
	ErrOverdue      = errors.New("loan is overdue")
	ErrReserved     = errors.New("copy is reserved by another member")
	ErrRenewalLimit = errors.New("renewal limit reached")
)

type LoanRenewed struct {
	LoanID string
	NewDue time.Time
}

type Loan struct {
	id       string
	due      time.Time
	renewals int
	returned bool
	reserved bool
	events   []any
}

func (l *Loan) Renew(now time.Time) error {
	switch {
	case l.returned:
		return ErrReturned
	case now.After(l.due):
		return ErrOverdue
	case l.reserved:
		return ErrReserved
	case l.renewals >= 2:
		return ErrRenewalLimit
	}
	l.due = l.due.Add(LoanPeriod)
	l.renewals++
	l.events = append(l.events, LoanRenewed{LoanID: l.id, NewDue: l.due})
	return nil
}

func (l *Loan) Due() time.Time { return l.due }

func (l *Loan) PullEvents() []any {
	ev := l.events
	l.events = nil
	return ev
}

func main() {
	fmt.Println("run the tests")
}`,
      hints: [
        "A `switch { case ...: return Err... }` with the four rules in order keeps the checks before any mutation.",
        "`now.After(l.due)` is the overdue test. A loan due exactly now is not overdue.",
        "After the checks: `l.due = l.due.Add(LoanPeriod)`, `l.renewals++`, then append `LoanRenewed{LoanID: l.id, NewDue: l.due}`.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"errors"
	"testing"
	"time"
)

var t0 = time.Date(2026, 5, 1, 0, 0, 0, 0, time.UTC)

func TestRenewTwiceThenLimit(t *testing.T) {
	l := &Loan{id: "L1", due: t0}
	if err := l.Renew(t0.Add(-time.Hour)); err != nil {
		t.Fatalf("first renew: %v", err)
	}
	if err := l.Renew(t0); err != nil {
		t.Fatalf("second renew: %v", err)
	}
	want := t0.Add(2 * LoanPeriod)
	if !l.Due().Equal(want) {
		t.Fatalf("due = %v, want %v (extend from the due date, not from now)", l.Due(), want)
	}
	ev := l.PullEvents()
	if len(ev) != 2 {
		t.Fatalf("got %d events, want 2", len(ev))
	}
	if e, ok := ev[1].(LoanRenewed); !ok || e.LoanID != "L1" || !e.NewDue.Equal(want) {
		t.Fatalf("second event = %#v, want LoanRenewed{L1, %v}", ev[1], want)
	}
	if err := l.Renew(t0); !errors.Is(err, ErrRenewalLimit) {
		t.Fatalf("third renew: got %v, want ErrRenewalLimit", err)
	}
	if !l.Due().Equal(want) || len(l.PullEvents()) != 0 {
		t.Fatal("rejected renewal changed the loan or recorded an event")
	}
}

func TestRenewRejections(t *testing.T) {
	cases := []struct {
		name string
		loan Loan
		now  time.Time
		want error
	}{
		{"returned", Loan{id: "a", due: t0, returned: true, reserved: true}, t0.Add(time.Hour), ErrReturned},
		{"overdue", Loan{id: "b", due: t0, reserved: true}, t0.Add(time.Minute), ErrOverdue},
		{"reserved", Loan{id: "c", due: t0, reserved: true}, t0, ErrReserved},
		{"limit", Loan{id: "d", due: t0, renewals: 2}, t0, ErrRenewalLimit},
	}
	for _, c := range cases {
		l := c.loan
		err := l.Renew(c.now)
		if !errors.Is(err, c.want) {
			t.Errorf("%s: got %v, want %v", c.name, err, c.want)
		}
		if !l.due.Equal(t0) || l.renewals != c.loan.renewals || len(l.events) != 0 {
			t.Errorf("%s: rejected renewal changed state", c.name)
		}
	}
}`,
      },
      expectedOutputDescription: 'Both tests pass.',
    },
  ],
  summary: [
    'Entities have identity; value objects are defined by their values and are replaced, not edited.',
    'In Go, value objects are comparable structs with unexported fields, validating constructors and value receivers.',
    'An aggregate root with unexported state and pointer-receiver methods is the only door for changes; it checks invariants before mutating.',
    'Go can\'t stop zero values or same-package access: design zero values to fail safely and test invariants.',
    'Aggregates record domain events; the application layer publishes them after saving.',
  ],
  furtherReading: [
    { title: 'Martin Fowler: DDD_Aggregate', url: 'https://martinfowler.com/bliki/DDD_Aggregate.html', kind: 'blog' },
    { title: 'Martin Fowler: ValueObject', url: 'https://martinfowler.com/bliki/ValueObject.html', kind: 'blog' },
    { title: 'Language spec: Comparison operators (struct equality)', url: 'https://go.dev/ref/spec#Comparison_operators', kind: 'spec' },
    { title: 'Language spec: Exported identifiers', url: 'https://go.dev/ref/spec#Exported_identifiers', kind: 'spec' },
  ],
  thinking: {
    model:
      "An aggregate is a small fortress around rules that must always hold: the root's methods are the only gates, and each gate checks the rules before letting a change in. Value objects are the bricks: immutable, compared by value, and impossible to build in an invalid state from outside the package.",
    questions: [
      'Which invariants must hold after every change, and which data do they touch?',
      'Does this thing keep an identity while it changes (entity), or is it just its values (value object)?',
      'Can code outside the package build or modify this type in an invalid state?',
      'What does the zero value do if someone skips the constructor?',
      'Which domain events does a change produce, and who publishes them after saving?',
    ],
    approach: [
      'Write the invariants as sentences before writing any structs.',
      'Draw the aggregate around the smallest set of data those invariants need.',
      'Unexport the fields, add a validating constructor, and give value objects value receivers.',
      'Expose behaviour as root methods named in the domain language, each checking invariants before it mutates.',
      'Return copies, never internal slices, and test each invariant through the public methods.',
    ],
    rulesOfThumb: [
      'Keep aggregates small and refer to other aggregates by ID, not by pointer.',
      'A value object is a comparable struct with value receivers; "changing" it returns a new value.',
      'Never hand out an internal slice or map; return a copy or an iterator.',
      'Design zero values to fail safely, since Go cannot forbid them.',
    ],
    misconceptions: [
      {
        myth: 'Unexported fields make an aggregate fully protected.',
        reality: 'Code in the same package can still reach in and the zero value can be made anywhere; the package is the real boundary.',
      },
      {
        myth: 'Business validation belongs in the HTTP handler.',
        reality: 'The handler checks input format; the domain enforces business rules so every entry point gets them.',
      },
    ],
    models: ['invariants-first', 'zero-value-useful', 'boundaries-and-contracts'],
  },
}
