import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md.ts'

const traceCode = `package main

import "fmt"

type Counter struct {
	n int
}

func (c Counter) BrokenInc() {
	c.n++
}

func (c *Counter) Inc() {
	c.n++
}

func main() {
	c := &Counter{}
	c.BrokenInc()
	c.Inc()
	c.Inc()
	fmt.Println(c.n)
}`

const H = 'counter'
const P = '0xc000012080'

export const lesson: Lesson = {
  id: 'l2-methods-receivers',
  moduleId: 'l2-m11-pointer-receivers',
  title: 'Methods and receivers',
  minutes: 25,
  glossary: ['method', 'receiver', 'pointer-receiver', 'value-receiver', 'method-set', 'defined-type'],
  objectives: [
    'Declare methods with value receivers and pointer receivers',
    'Predict which receiver kind sees and keeps modifications',
    'Explain the automatic & and * Go inserts for method calls on addressable values',
    'State the method sets of T and *T and why they matter for interfaces',
    'Apply the receiver consistency rule',
  ],
  skills: ['interfaces', 'fundamentals'],
  intro: md(
    "A method is a function with a **receiver**: `func (c *Counter) Inc()`. Go has no classes; you can attach methods to any named type you define in your package (structs, but also `type Celsius float64` or `type Handlers []Handler`).",
    "The receiver is just a parameter, and like every parameter it is passed **by value**. A value receiver `(c Counter)` gets a copy; a pointer receiver `(c *Counter)` gets the address and can modify the original. That single choice decides whether a method can mutate state, how expensive calls are, and (via method sets) which interfaces the type satisfies.",
  ),
  analogy: md(
    "A value receiver is a consultant who receives a **photocopy** of your file: they can read it and scribble on it, but your file is unchanged. A pointer receiver is a consultant given **the key to your filing cabinet**: their edits are real. Go is polite enough to hand over the key automatically when you call a key-requiring consultant on a file you own (an addressable variable).",
  ),
  visual: {
    spec: {
      kind: 'exec',
      props: {
        title: 'Value receiver copies, pointer receiver shares',
        code: traceCode,
        steps: [
          {
            line: 18,
            note: '`&Counter{}` creates a Counter and `c` points to it. In this model it is drawn on the heap; see the caption for what the compiler actually decides.',
            frames: [{ func: 'main', vars: [{ name: 'c', type: '*Counter', value: P, pointsTo: H, changed: true }] }],
            heap: [{ id: H, label: 'Counter', fields: [{ name: 'n', type: 'int', value: '0' }] }],
          },
          {
            line: 9,
            note: '`c.BrokenInc()` needs a `Counter` value, so Go dereferences automatically: `(*c).BrokenInc()`. The receiver is a **copy** of the struct.',
            frames: [
              { func: 'main', vars: [{ name: 'c', type: '*Counter', value: P, pointsTo: H }] },
              { func: 'Counter.BrokenInc', vars: [{ name: 'c', type: 'Counter', value: '{0}', addr: '0xc00001e0b8', changed: true }] },
            ],
            heap: [{ id: H, label: 'Counter', fields: [{ name: 'n', type: 'int', value: '0' }] }],
          },
          {
            line: 10,
            note: 'The copy is incremented. The original is untouched.',
            frames: [
              { func: 'main', vars: [{ name: 'c', type: '*Counter', value: P, pointsTo: H }] },
              { func: 'Counter.BrokenInc', vars: [{ name: 'c', type: 'Counter', value: '{1}', addr: '0xc00001e0b8', changed: true }] },
            ],
            heap: [{ id: H, label: 'Counter', fields: [{ name: 'n', type: 'int', value: '0' }] }],
          },
          {
            line: 13,
            note: 'Back in `main`, the copy is gone and `n` is still 0. Now `c.Inc()`: the receiver is the pointer itself, so the method sees the original.',
            frames: [
              { func: 'main', vars: [{ name: 'c', type: '*Counter', value: P, pointsTo: H }] },
              { func: '(*Counter).Inc', vars: [{ name: 'c', type: '*Counter', value: P, pointsTo: H, changed: true }] },
            ],
            heap: [{ id: H, label: 'Counter', fields: [{ name: 'n', type: 'int', value: '0' }] }],
          },
          {
            line: 14,
            note: '`c.n++` writes through the pointer: the shared Counter becomes 1.',
            frames: [
              { func: 'main', vars: [{ name: 'c', type: '*Counter', value: P, pointsTo: H }] },
              { func: '(*Counter).Inc', vars: [{ name: 'c', type: '*Counter', value: P, pointsTo: H }] },
            ],
            heap: [{ id: H, label: 'Counter', fields: [{ name: 'n', type: 'int', value: '1', changed: true }] }],
          },
          {
            line: 14,
            note: 'The second `c.Inc()` (line 21) does the same: 2.',
            frames: [
              { func: 'main', vars: [{ name: 'c', type: '*Counter', value: P, pointsTo: H }] },
              { func: '(*Counter).Inc', vars: [{ name: 'c', type: '*Counter', value: P, pointsTo: H }] },
            ],
            heap: [{ id: H, label: 'Counter', fields: [{ name: 'n', type: 'int', value: '2', changed: true }] }],
          },
          {
            line: 22,
            note: 'Two effective increments, one lost: prints `2`.',
            frames: [{ func: 'main', vars: [{ name: 'c', type: '*Counter', value: P, pointsTo: H }] }],
            heap: [{ id: H, label: 'Counter', fields: [{ name: 'n', type: 'int', value: '2' }] }],
            output: '2\n',
          },
        ],
      },
    },
    caption: md(
      "A value receiver gets its own copy of the struct (even when called through a pointer); a pointer receiver works on the shared original. Addresses are illustrative, and the heap box is the conceptual model. For this exact program `go build -gcflags=-m` reports `&Counter{} does not escape`, so the gc compiler actually keeps the Counter on `main`'s stack; the behavior is the same.",
    ),
  },
  internals: md(
    "### Spec guarantees",
    "- A method's receiver base type must be a defined type declared **in the same package**, and not a pointer or interface type itself. You cannot add methods to `int` or to types from other packages (define your own type instead).\n- **Method sets:** the method set of `T` contains the methods declared with receiver `T`. The method set of `*T` contains methods with receiver `*T` **and** `T`.\n- **Call shorthand:** if `x` is **addressable** and `&x`'s method set contains `m`, then `x.m()` means `(&x).m()`. Calling a value-receiver method on a pointer `p.m()` means `(*p).m()`.\n- Interface satisfaction uses method sets: a `T` value only satisfies interfaces whose methods all have value receivers; a `*T` satisfies interfaces using either kind.\n- A method value `f := x.M` binds the receiver at that moment; with a value receiver, `x` is copied then.",
    "### gc implementation detail",
    "A method compiles to an ordinary function whose first argument is the receiver (method expressions make this visible: `Counter.Value(c)` or `(*Counter).Inc(&c)`). There is no vtable on struct values; dynamic dispatch only happens through interfaces. The compiler also generates a `(*T).M` wrapper for every value method so `*T` values in interfaces can call it.",
    "Why can't `T` values have `*T` methods in their method set? A value stored in an interface or a map isn't addressable; calling a pointer method there would modify a hidden copy, and the change would silently vanish. The rule turns that into a compile error.",
  ),
  deepDive: md(
    "### Choosing a receiver",
    "Use a **pointer receiver** when the method mutates the receiver, when the struct is large, or when it contains something that must not be copied (`sync.Mutex`, `bytes.Buffer`). Use a **value receiver** for small immutable values (`time.Time`, a `Point`, `type Celsius float64`) where copies are cheap and safe.",
    "**Consistency rule:** if any method needs a pointer receiver, give *all* methods of that type pointer receivers. Mixed receivers make method sets confusing and can copy a lock by accident; `go vet` catches the lock case:",
    fence(`type SafeCounter struct {
	mu sync.Mutex
	n  int
}

func (c SafeCounter) Value() int { // vet: Value passes lock by value
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.n
}`),
    fence(`main.go:19:9: Value passes lock by value: play.SafeCounter contains sync.Mutex`, 'text'),
    "### Methods on non-struct types",
    fence(`type Celsius float64

func (c Celsius) Fahrenheit() float64 { return float64(c)*9/5 + 32 }`),
    "### Go 1.27: generic methods",
    "Go 1.27 lets a method declare its own type parameters (for example `(*Rand) N[Int intType](Int) Int` in `math/rand/v2`). Interface methods cannot be generic, and generic methods cannot implement interface methods. Generics are covered in a later level.",
  ),
  example: {
    runnable: true,
    code: `package main

import "fmt"

type Counter struct {
	n int
}

func (c Counter) Value() int {
	return c.n
}

func (c *Counter) Inc() {
	c.n++
}

func (c Counter) BrokenInc() {
	c.n++
}

type Valuer interface {
	Value() int
}

func main() {
	var c Counter
	c.Inc()
	c.Inc()
	c.BrokenInc()
	fmt.Println(c.Value())

	p := &c
	p.Inc()
	fmt.Println(p.Value(), c.n)

	var v Valuer = c
	c.Inc()
	fmt.Println(v.Value(), c.Value())

	var vp Valuer = &c
	c.Inc()
	fmt.Println(vp.Value())

	f := c.Value
	c.Inc()
	fmt.Println(f(), c.Value())
}`,
    expectedOutput: `2
3 3
3 4
5
5 6`,
  },
  walkthrough: [
    { lines: [9, 19], text: "`Value` and `BrokenInc` have value receivers (get a copy); `Inc` has a pointer receiver. `BrokenInc` compiles fine, which is exactly what makes it a bug." },
    { lines: [26, 30], text: "`c` is an addressable variable, so `c.Inc()` is rewritten to `(&c).Inc()` and really increments. `BrokenInc` increments a copy. Result: 2." },
    { lines: [32, 34], text: "Through the pointer `p`, `p.Inc()` is direct and `p.Value()` becomes `(*p).Value()`. Both views agree: 3 3." },
    { lines: [36, 38], text: "Storing `c` (a value) in an interface **copies** it. Later increments of `c` don't affect the copy inside `v`: 3 vs 4." },
    { lines: [40, 42], text: "Storing `&c` stores a pointer, so the interface sees later changes: 5. `*Counter`'s method set includes the value method `Value`." },
    { lines: [44, 46], text: "A method value with a value receiver binds a copy of `c` at the time `c.Value` is evaluated (5); `c` moves on to 6." },
  ],
  mistakes: [
    {
      title: 'Mutating through a value receiver',
      wrong: `type Stack struct{ items []int }

func (s Stack) Push(v int) {
	s.items = append(s.items, v) // updates the copy's header
}`,
      right: `func (s *Stack) Push(v int) {
	s.items = append(s.items, v)
}`,
      explanation: "No compiler error and no vet warning: the method appends to a copy and the caller's `Stack` stays empty. If a method changes its receiver, the receiver must be a pointer.",
    },
    {
      title: 'Calling a pointer method on a non-addressable value',
      wrong: `Counter{}.Inc()

m := map[string]Counter{"a": {}}
m["a"].Inc()`,
      right: `c := Counter{}
c.Inc() // c is addressable

m := map[string]*Counter{"a": {}}
m["a"].Inc()`,
      explanation: md(
        "The automatic `&` only works on addressable operands (variables, slice elements, fields of addressable structs). Composite literals used directly and map elements are not:",
        fence(`./main.go:8:12: cannot call pointer method Inc on Counter`, 'text'),
      ),
    },
    {
      title: 'Expecting a value to satisfy an interface with pointer methods',
      wrong: `type Incer interface{ Inc() }

var c Counter
var i Incer = c`,
      right: `var i Incer = &c`,
      explanation: md(
        "`Inc` is in the method set of `*Counter` but not `Counter`. The compiler explains precisely:",
        fence(`./main.go:13:16: cannot use c (variable of struct type Counter) as Incer value in variable declaration: Counter does not implement Incer (method Inc has pointer receiver)`, 'text'),
      ),
    },
  ],
  bestPractices: [
    "Use a pointer receiver if the method mutates the receiver or the type contains a mutex or other non-copyable state.",
    "Keep receivers consistent per type: if one method needs `*T`, make them all `*T`.",
    "Use value receivers for small, immutable value types (like `time.Time`), where copying is the point.",
    "Name receivers with a short, consistent abbreviation of the type (`c` for `Counter`), never `this` or `self`.",
    "Run `go vet`; its `copylocks` check catches value receivers that copy a `sync.Mutex`.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'Method values and addressable slice elements. What is printed?',
      code: `package main

import "fmt"

type T struct{ n int }

func (t T) Get() int { return t.n }

func (t *T) Set(v int) { t.n = v }

func main() {
	var t T
	t.Set(5)
	g := t.Get
	t.Set(9)
	ts := []T{{1}, {2}}
	ts[0].Set(7)
	fmt.Println(g(), t.Get(), ts[0].n)
}`,
      answer: '5 9 7',
      explanation: "`g := t.Get` copies `t` (n=5) into the method value, so later `Set(9)` doesn't affect `g()`. Slice elements are addressable, so `ts[0].Set(7)` becomes `(&ts[0]).Set(7)` and modifies the element.",
    },
    {
      kind: 'mcq',
      prompt: '`Counter` has `func (c Counter) Value() int` and `func (c *Counter) Inc()`. What is the method set of the type `Counter` (not `*Counter`)?',
      options: ['{Value}', '{Inc}', '{Value, Inc}', 'Empty: methods belong to *Counter only'],
      answer: 0,
      explanation: "`T`'s method set has only value-receiver methods. `*T`'s has both. That's why `Counter` doesn't satisfy an interface requiring `Inc`, even though `c.Inc()` works on an addressable variable.",
    },
    {
      kind: 'findbug',
      prompt: 'After `s.Push(1)`, `len(s.items)` is still 0. Click the buggy line.',
      code: `type Stack struct{ items []int }

func (s Stack) Push(v int) {
	s.items = append(s.items, v)
}

func main() {
	var s Stack
	s.Push(1)
	fmt.Println(len(s.items))
}`,
      bugLines: [3],
      explanation: "The value receiver `(s Stack)` means `Push` modifies a copy. Declare it `func (s *Stack) Push(v int)`; the call `s.Push(1)` then becomes `(&s).Push(1)` automatically.",
    },
    {
      kind: 'mcq',
      prompt: 'A type has five methods; one of them must modify the receiver. What does idiomatic Go recommend?',
      options: [
        'Make all five methods pointer receivers',
        'Make only that one a pointer receiver; keep the rest as values for speed',
        'Make all five value receivers and return the modified copy from the mutating one',
        'Receiver kind doesn\'t matter; the compiler picks the best one',
      ],
      answer: 0,
      explanation: "Consistency: if some methods need `*T`, use `*T` for all. It keeps the method set simple (a `*T` has everything) and avoids accidental copies.",
    },
  ],
  exercises: [
    {
      id: 'l2-methods-receivers-ex1',
      title: 'Fix the bank account',
      kind: 'debug',
      difficulty: 'easy',
      prompt: md(
        "`Account` compiles but deposits and withdrawals never stick. Fix the receivers so that:",
        "- `Deposit(amount)` adds to the balance\n- `Withdraw(amount)` subtracts and returns `true` only if the balance is sufficient (otherwise returns `false` and changes nothing)\n- `Balance()` reports the current balance",
        "The tests use the account through the `Wallet` interface as `&Account{}`. Follow the consistency rule.",
      ),
      starter: `package main

import "fmt"

type Wallet interface {
	Deposit(amount int)
	Withdraw(amount int) bool
	Balance() int
}

type Account struct {
	balance int
}

func (a Account) Deposit(amount int) {
	a.balance += amount
}

func (a Account) Withdraw(amount int) bool {
	if amount > a.balance {
		return false
	}
	a.balance -= amount
	return true
}

func (a Account) Balance() int {
	return a.balance
}

func main() {
	var w Wallet = &Account{}
	w.Deposit(100)
	fmt.Println(w.Withdraw(30), w.Balance())
}`,
      solution: `package main

import "fmt"

type Wallet interface {
	Deposit(amount int)
	Withdraw(amount int) bool
	Balance() int
}

type Account struct {
	balance int
}

func (a *Account) Deposit(amount int) {
	a.balance += amount
}

func (a *Account) Withdraw(amount int) bool {
	if amount > a.balance {
		return false
	}
	a.balance -= amount
	return true
}

func (a *Account) Balance() int {
	return a.balance
}

func main() {
	var w Wallet = &Account{}
	w.Deposit(100)
	fmt.Println(w.Withdraw(30), w.Balance())
}`,
      hints: [
        "Run it: `Withdraw(30)` returns false and the balance prints 0. Each method is working on a copy.",
        "`Deposit` and `Withdraw` must modify the receiver, so they need `*Account` receivers.",
        "By the consistency rule, make `Balance` a pointer receiver too.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import "testing"

func TestAccount(t *testing.T) {
	var w Wallet = &Account{}
	w.Deposit(100)
	if got := w.Balance(); got != 100 {
		t.Fatalf("after Deposit(100), Balance() = %d, want 100", got)
	}
	if !w.Withdraw(30) {
		t.Fatal("Withdraw(30) with balance 100 should succeed")
	}
	if w.Withdraw(500) {
		t.Fatal("Withdraw(500) with balance 70 should fail")
	}
	if got := w.Balance(); got != 70 {
		t.Fatalf("Balance() = %d, want 70", got)
	}
	var a Account
	a.Deposit(5) // addressable variable: Go takes &a automatically
	if a.Balance() != 5 {
		t.Fatalf("a.Balance() = %d, want 5", a.Balance())
	}
}`,
      },
      expectedOutputDescription: '`TestAccount` passes.',
    },
  ],
  summary: [
    'A method is a function with a receiver; the receiver is passed by value like any parameter.',
    'Value receivers get a copy; pointer receivers can modify the original.',
    'Go inserts & for addressable values and * for pointers automatically when calling methods.',
    'Method set of T: value-receiver methods only. Method set of *T: both. Interfaces are satisfied via method sets.',
    'If any method needs a pointer receiver, use pointer receivers for all methods of the type.',
  ],
  furtherReading: [
    { title: 'Language spec: Method declarations', url: 'https://go.dev/ref/spec#Method_declarations', kind: 'spec' },
    { title: 'Language spec: Method sets', url: 'https://go.dev/ref/spec#Method_sets', kind: 'spec' },
    { title: 'Go FAQ: Should I define methods on values or pointers?', url: 'https://go.dev/doc/faq#methods_on_values_or_pointers', kind: 'official' },
    { title: 'Go Code Review Comments: Receiver Type', url: 'https://go.dev/wiki/CodeReviewComments#receiver-type', kind: 'official' },
    { title: 'Effective Go: Pointers vs. Values', url: 'https://go.dev/doc/effective_go#pointers_vs_values', kind: 'official' },
  ],
  thinking: {
    model: 'A method is an ordinary function whose first parameter, the receiver, is written before the name. A value receiver gets a copy, a pointer receiver gets the address. Pick one kind per type based on whether the type is "a value you pass around" or "a thing with identity that changes".',
    questions: [
      'Does any method need to modify the receiver or avoid copying it?',
      'Does the type contain something that must not be copied (a mutex, a buffer)?',
      'Will values of this type be stored in interfaces, and is the value or the pointer stored?',
      'Is the receiver addressable at this call site (a variable, not a map element or return value)?',
    ],
    approach: [
      'Decide the type\'s semantics: value-like (time.Time) or identity-like (a bank account, a server).',
      'Use pointer receivers for all methods if any method needs one.',
      'Check interface satisfaction against the method set: `T` has value methods, `*T` has both.',
      'At a failing call, check addressability: store the value in a variable first.',
    ],
    rulesOfThumb: [
      'Mixed receiver kinds on one type confuse readers and interface checks; be consistent.',
      'If the struct holds a `sync.Mutex`, use pointer receivers.',
      'Small immutable types can use value receivers safely, and so can be used concurrently without locks.',
    ],
    misconceptions: [
      {
        myth: 'A value of type `T` satisfies an interface if `*T` has the methods.',
        reality: 'Only `*T`\'s method set includes pointer-receiver methods; store `&v` in the interface.',
      },
    ],
    models: ['where-is-the-state', 'small-interfaces'],
  },
}
