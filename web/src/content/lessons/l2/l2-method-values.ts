import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md.ts'

const traceCode = `package main

import "fmt"

type Counter struct{ n int }

func (c Counter) Get() int { return c.n }

func (c *Counter) Inc() { c.n++ }

func main() {
	var c Counter
	get := c.Get
	inc := c.Inc
	inc()
	inc()
	fmt.Println(get(), c.Get())
}`

const C = '0xc000012080'

export const lesson: Lesson = {
  id: 'l2-method-values',
  moduleId: 'l2-m13-methods',
  title: 'Method values and method expressions',
  minutes: 10,
  glossary: ['method-value', 'method', 'receiver', 'closure', 'function-value'],
  objectives: [
    'Create a method value `x.M` and pass it wherever a plain function is expected',
    'Predict what a method value captures for value and pointer receivers',
    'Write method expressions `T.M` and `(*T).M` and state their function types',
    'Avoid the nil-receiver and stale-copy pitfalls of method values',
  ],
  skills: ['fundamentals', 'interfaces'],
  intro: md(
    "Methods are functions, and Go lets you treat them as function values in two ways. A **method value** `l.Log` binds a method to one particular receiver and gives you a `func(string)` you can pass around, store, or call later. A **method expression** `(*Logger).Log` leaves the receiver unbound and gives you a `func(*Logger, string)` whose first argument is the receiver.",
    "This matters because Go APIs take plain functions everywhere: callbacks, `http.HandleFunc`, `sort.Slice`-style comparators, `slices.SortFunc`, retry helpers. Method values let you plug an object's behaviour into those APIs without writing a wrapper closure, and method expressions let you build tables of operations that work on any receiver.",
  ),
  analogy: md(
    "A method value is a **pre-addressed envelope**: the recipient (receiver) is already written on it; anyone holding it just adds the letter (arguments) and posts it. A method expression is a **blank form letter**: it says what to do, but whoever uses it must fill in the recipient as the first line. One subtlety: if the envelope was addressed with a *photocopy* of the recipient's details (value receiver), later changes to the original won't show up on it.",
  ),
  visual: {
    spec: {
      kind: 'exec',
      props: {
        title: 'What a method value captures',
        code: traceCode,
        steps: [
          {
            line: 12,
            note: '`c` is a zero `Counter`.',
            frames: [{ func: 'main', vars: [{ name: 'c', type: 'Counter', value: '{0}', addr: C, changed: true }] }],
          },
          {
            line: 13,
            note: '`get := c.Get`: `Get` has a **value** receiver, so the receiver is evaluated and **copied** now. `get` holds its own `Counter{0}`.',
            frames: [{ func: 'main', vars: [
              { name: 'c', type: 'Counter', value: '{0}', addr: C },
              { name: 'get', type: 'func() int', value: 'c.Get (bound)', pointsTo: 'getmv', changed: true },
            ] }],
            heap: [{ id: 'getmv', label: 'method value Counter.Get', fields: [{ name: 'receiver', type: 'Counter', value: '{0}', changed: true }] }],
          },
          {
            line: 14,
            note: '`inc := c.Inc`: `Inc` has a **pointer** receiver and `c` is addressable, so `&c` is evaluated and bound. `inc` refers to the original `c`.',
            frames: [{ func: 'main', vars: [
              { name: 'c', type: 'Counter', value: '{0}', addr: C },
              { name: 'get', type: 'func() int', value: 'c.Get (bound)', pointsTo: 'getmv' },
              { name: 'inc', type: 'func()', value: '(&c).Inc (bound)', pointsTo: 'incmv', changed: true },
            ] }],
            heap: [
              { id: 'getmv', label: 'method value Counter.Get', fields: [{ name: 'receiver', type: 'Counter', value: '{0}' }] },
              { id: 'incmv', label: 'method value (*Counter).Inc', fields: [{ name: 'receiver', type: '*Counter', value: C, pointsTo: C, changed: true }] },
            ],
          },
          {
            line: 9,
            note: '`inc()` calls `(*Counter).Inc` with the bound pointer: the original `c` becomes `{1}`.',
            frames: [
              { func: 'main', vars: [
                { name: 'c', type: 'Counter', value: '{1}', addr: C, changed: true },
                { name: 'get', type: 'func() int', value: 'c.Get (bound)', pointsTo: 'getmv' },
                { name: 'inc', type: 'func()', value: '(&c).Inc (bound)', pointsTo: 'incmv' },
              ] },
              { func: '(*Counter).Inc', vars: [{ name: 'c', type: '*Counter', value: C, pointsTo: C }] },
            ],
            heap: [
              { id: 'getmv', label: 'method value Counter.Get', fields: [{ name: 'receiver', type: 'Counter', value: '{0}' }] },
              { id: 'incmv', label: 'method value (*Counter).Inc', fields: [{ name: 'receiver', type: '*Counter', value: C, pointsTo: C }] },
            ],
          },
          {
            line: 16,
            note: 'The second `inc()`: `c` is now `{2}`. The copy inside `get` is still `{0}`.',
            frames: [{ func: 'main', vars: [
              { name: 'c', type: 'Counter', value: '{2}', addr: C, changed: true },
              { name: 'get', type: 'func() int', value: 'c.Get (bound)', pointsTo: 'getmv' },
              { name: 'inc', type: 'func()', value: '(&c).Inc (bound)', pointsTo: 'incmv' },
            ] }],
            heap: [
              { id: 'getmv', label: 'method value Counter.Get', fields: [{ name: 'receiver', type: 'Counter', value: '{0}' }] },
              { id: 'incmv', label: 'method value (*Counter).Inc', fields: [{ name: 'receiver', type: '*Counter', value: C, pointsTo: C }] },
            ],
          },
          {
            line: 17,
            note: '`get()` reads its bound copy (0); `c.Get()` reads the current `c` (2).',
            frames: [{ func: 'main', vars: [
              { name: 'c', type: 'Counter', value: '{2}', addr: C },
              { name: 'get', type: 'func() int', value: 'c.Get (bound)', pointsTo: 'getmv' },
              { name: 'inc', type: 'func()', value: '(&c).Inc (bound)', pointsTo: 'incmv' },
            ] }],
            heap: [
              { id: 'getmv', label: 'method value Counter.Get', fields: [{ name: 'receiver', type: 'Counter', value: '{0}' }] },
              { id: 'incmv', label: 'method value (*Counter).Inc', fields: [{ name: 'receiver', type: '*Counter', value: C, pointsTo: C }] },
            ],
            output: '0 2\n',
          },
        ],
      },
    },
    caption: md(
      "A method value stores the receiver **as evaluated when the method value was created**: a copy for value receivers, a pointer for pointer receivers. The boxes are a model of the closure-like object the compiler builds; whether it lives on the heap or the stack is decided by escape analysis. Addresses are illustrative.",
    ),
  },
  internals: md(
    "### Spec guarantees",
    "- **Method value:** if `x` has static type `T` and `M` is in the method set of `T`, then `x.M` is a function value with `M`'s signature minus the receiver. `x` is **evaluated and saved** when the method value is evaluated, not when it's called.\n- The usual call shorthands apply: if `x` is addressable and `M` needs `*T`, `x.M` means `(&x).M`; if `p` is a pointer and `M` has a value receiver, `p.M` means `(*p).M`, which copies `*p` right then.\n- **Method expression:** `T.M` is a function whose first parameter is the receiver: `Temp.Above` has type `func(Temp, Temp) bool`. `(*T).M` takes a `*T` and works for both pointer and value methods. `T.M` is only valid when `M` is in `T`'s method set.\n- Method values and expressions also work on interface types: `s.String` binds an interface value; `fmt.Stringer.String` has type `func(fmt.Stringer) string`.",
    "### gc implementation detail",
    "A method expression is just a reference to the compiled function (`main.Temp.Above`), with no allocation. A method value is a small closure: a function pointer plus the saved receiver. If the method value doesn't escape (you call it locally), the compiler keeps that closure on the stack; if you store it or pass it to code that keeps it, it's heap-allocated. Calling a method value is an indirect call, like calling any closure.",
  ),
  deepDive: md(
    "### Where you'll see them",
    fence(`// net/http: register a method of your server type as a handler
mux.HandleFunc("GET /users", srv.listUsers)

// defer and go evaluate the receiver (and arguments) immediately,
// the same snapshot rule as a method value; the call happens later
defer mu.Unlock()
go w.Run(ctx)

// a table of operations via method expressions
ops := map[string]func(Temp, Temp) bool{
	"above": Temp.Above,
	"below": Temp.Below,
}`),
    "### Method value vs closure",
    "`l.Log` and `func(s string) { l.Log(s) }` differ in **when `l` is read**. The method value evaluates `l` once, immediately. The closure reads the variable `l` each time it runs, so if `l` is later reassigned the closure follows it. Usually you want the method value's snapshot; occasionally the closure's late binding is what you need.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"strings"
)

type Logger struct {
	prefix string
	lines  []string
}

func (l *Logger) Log(msg string) {
	l.lines = append(l.lines, l.prefix+msg)
}

type Temp float64

func (t Temp) Above(limit Temp) bool { return t > limit }

func each(items []string, f func(string)) {
	for _, it := range items {
		f(it)
	}
}

func main() {
	l := &Logger{prefix: "> "}
	each([]string{"start", "stop"}, l.Log)
	fmt.Println(strings.Join(l.lines, " | "))

	logTo := (*Logger).Log
	other := &Logger{prefix: "# "}
	logTo(other, "hi")
	fmt.Println(other.lines)

	above := Temp.Above
	fmt.Println(above(30, 25), above(10, 25))

	fmt.Printf("%T\\n%T\\n%T\\n", l.Log, logTo, above)
}`,
    expectedOutput: `> start | > stop
[# hi]
true false
func(string)
func(*main.Logger, string)
func(main.Temp, main.Temp) bool`,
  },
  walkthrough: [
    { lines: [8, 15], text: "`Logger.Log` has a pointer receiver and appends to the logger's own slice." },
    { lines: [21, 25], text: "`each` knows nothing about loggers: it takes a plain `func(string)`." },
    { lines: [28, 30], text: "`l.Log` is a **method value**: `Log` bound to this particular `*Logger`. `each` calls it twice and both lines land in `l.lines`." },
    { lines: [32, 35], text: "`(*Logger).Log` is a **method expression**: the receiver becomes the first argument, so the same function can log to `other`." },
    { lines: [37, 38], text: "`Temp.Above` turns a value method into `func(Temp, Temp) bool`: 30 > 25 is true, 10 > 25 is false. Untyped constants convert to `Temp`." },
    { lines: [40, 40], text: "`%T` shows the three function types. The method value has lost its receiver parameter; the expressions have gained one." },
  ],
  mistakes: [
    {
      title: 'Expecting a value-receiver method value to see later changes',
      wrong: `var c Counter
get := c.Get // copies c now
c.Inc()
fmt.Println(get()) // 0, not 1`,
      right: `var c Counter
get := func() int { return c.Get() } // reads c at each call
c.Inc()
fmt.Println(get()) // 1

// or give Get a pointer receiver: then c.Get binds &c`,
      explanation: "With a value receiver, `c.Get` evaluates and copies `c` at the moment the method value is created. Even `(&c).Get` or `p.Get` doesn't help: for a value method the pointer is dereferenced (and the struct copied) at binding time too. Use a closure when you need the latest value, or a pointer receiver, whose method value saves the pointer itself.",
    },
    {
      title: 'Method expression on T for a pointer method',
      wrong: `f := Counter.Inc`,
      right: `f := (*Counter).Inc // func(*Counter)`,
      explanation: md(
        "`Inc` isn't in `Counter`'s method set, so `Counter.Inc` isn't a valid expression. The compiler suggests the fix:",
        fence(`./main.go:8:15: invalid method expression Counter.Inc (needs pointer receiver (*Counter).Inc)`, 'text'),
      ),
    },
    {
      title: 'Binding a method value on a nil pointer or nil interface',
      wrong: `var p *Counter
f := p.Get // Get has a value receiver

var s fmt.Stringer
g := s.String`,
      right: `if p != nil {
	f := p.Get
	// ...
}`,
      explanation: md(
        "Both lines panic **where the method value is created**, before anything is called, because the receiver is evaluated immediately (`*p` must be copied; a nil interface has no method to bind):",
        fence(`panic: runtime error: invalid memory address or nil pointer dereference`, 'text'),
        "A pointer-receiver method value on a nil pointer binds fine; it only fails later if the method dereferences the nil receiver.",
      ),
    },
  ],
  bestPractices: [
    "Pass method values (`srv.handleUsers`, `l.Log`) instead of writing one-line wrapper closures.",
    "Use method expressions to build tables of operations keyed by name, or to apply the same method to many receivers.",
    "Prefer pointer receivers on types whose methods you hand out as callbacks, so the callback always works on the live object.",
    "Remember that a method value captures its receiver at creation; create it after the receiver is fully set up.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'One value-receiver method value and one pointer-receiver method value. What is printed?',
      code: `package main

import "fmt"

type Box struct{ v int }

func (b Box) Show() { fmt.Println("box", b.v) }

func (b *Box) Set(v int) { b.v = v }

func main() {
	b := Box{v: 1}
	show := b.Show
	set := b.Set
	set(5)
	show()
	b.Show()
}`,
      answer: `box 1
box 5`,
      explanation: "`show` copied `b` when it was created (v=1). `set` bound `&b`, so `set(5)` changed the original. `show()` prints its stale copy; `b.Show()` prints the current value.",
    },
    {
      kind: 'mcq',
      prompt: '`func (p *Point) Scale(f float64)` is declared. What is the type of the method expression `(*Point).Scale`?',
      options: ['`func(float64)`', '`func(*Point, float64)`', '`func(Point, float64)`', '`func(*Point) func(float64)`'],
      answer: 1,
      explanation: "A method expression turns the receiver into the first ordinary parameter. The method value `p.Scale` would be `func(float64)`.",
    },
    {
      kind: 'findbug',
      prompt: 'This program does not compile. Click the line with the error.',
      code: `type Stack struct{ items []int }

func (s *Stack) Push(v int) { s.items = append(s.items, v) }

func main() {
	push := Stack.Push
	var s Stack
	push(s, 1)
}`,
      bugLines: [6],
      explanation: "`Push` has a pointer receiver, so it's not in `Stack`'s method set: `invalid method expression Stack.Push (needs pointer receiver (*Stack).Push)`. Use `(*Stack).Push` and call `push(&s, 1)`.",
    },
    {
      kind: 'mcq',
      prompt: 'When is the receiver `x` evaluated for the method value `f := x.M`?',
      options: [
        'Each time `f` is called',
        'Once, when `f := x.M` is executed',
        'At compile time',
        'Only if `M` has a pointer receiver',
      ],
      answer: 1,
      explanation: "The spec says the receiver is evaluated and saved when the method value is evaluated. That's why value-receiver method values hold a snapshot and why a nil pointer panics at binding time.",
    },
  ],
  exercises: [
    {
      id: 'l2-method-values-ex1',
      title: 'A text pipeline from method expressions',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "`Text` has three value-receiver methods: `Trim`, `Upper` and `Exclaim`, each returning a new `Text`.",
        "1. Implement `Pipeline(steps ...func(Text) Text) func(Text) Text`, which returns a function that applies the steps **in order**. With no steps it returns its input unchanged.\n2. Define `Shout` using `Pipeline` and the **method expressions** `Text.Trim`, `Text.Upper`, `Text.Exclaim`, so `Shout(\"  hello  \")` is `\"HELLO!\"`.",
      ),
      starter: `package main

import (
	"fmt"
	"strings"
)

type Text string

func (t Text) Trim() Text    { return Text(strings.TrimSpace(string(t))) }
func (t Text) Upper() Text   { return Text(strings.ToUpper(string(t))) }
func (t Text) Exclaim() Text { return t + "!" }

// Pipeline returns a function that applies steps in order.
func Pipeline(steps ...func(Text) Text) func(Text) Text {
	// TODO
	return func(t Text) Text { return t }
}

// Shout trims, upper-cases, then adds "!".
var Shout = Pipeline() // TODO: pass the method expressions

func main() {
	fmt.Println(Shout("  hello  "))
}`,
      solution: `package main

import (
	"fmt"
	"strings"
)

type Text string

func (t Text) Trim() Text    { return Text(strings.TrimSpace(string(t))) }
func (t Text) Upper() Text   { return Text(strings.ToUpper(string(t))) }
func (t Text) Exclaim() Text { return t + "!" }

// Pipeline returns a function that applies steps in order.
func Pipeline(steps ...func(Text) Text) func(Text) Text {
	return func(t Text) Text {
		for _, step := range steps {
			t = step(t)
		}
		return t
	}
}

// Shout trims, upper-cases, then adds "!".
var Shout = Pipeline(Text.Trim, Text.Upper, Text.Exclaim)

func main() {
	fmt.Println(Shout("  hello  "))
}`,
      hints: [
        "`Text.Upper` has type `func(Text) Text`: exactly the step type `Pipeline` accepts.",
        "Inside the returned function, loop over `steps` and feed each result into the next: `t = step(t)`.",
        "`var Shout = Pipeline(Text.Trim, Text.Upper, Text.Exclaim)`.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import "testing"

func TestPipeline(t *testing.T) {
	if got := Shout("  hello  "); got != "HELLO!" {
		t.Errorf("Shout(%q) = %q, want %q", "  hello  ", got, "HELLO!")
	}
	if got := Pipeline()("same"); got != "same" {
		t.Errorf("Pipeline() should return its input unchanged, got %q", got)
	}
	order := Pipeline(Text.Exclaim, Text.Trim)
	if got := order(" x "); got != "x !" {
		t.Errorf("Pipeline(Exclaim, Trim)(%q) = %q, want %q (steps must run in order)", " x ", got, "x !")
	}
	if got := Pipeline(Text.Upper, Text.Upper)("ab"); got != "AB" {
		t.Errorf("got %q, want %q", got, "AB")
	}
}`,
      },
      expectedOutputDescription: '`TestPipeline` passes.',
    },
  ],
  summary: [
    'x.M is a method value: M bound to receiver x, with the receiver parameter removed from the signature.',
    'The receiver is evaluated when the method value is created: a copy for value receivers, a pointer for pointer receivers.',
    'T.M and (*T).M are method expressions: the receiver becomes the first parameter.',
    'T.M only works for methods in T\'s method set; (*T).M works for both kinds.',
    'Method values plug objects into callback APIs without wrapper closures.',
  ],
  furtherReading: [
    { title: 'Language spec: Method values', url: 'https://go.dev/ref/spec#Method_values', kind: 'spec' },
    { title: 'Language spec: Method expressions', url: 'https://go.dev/ref/spec#Method_expressions', kind: 'spec' },
    { title: 'Package net/http: HandleFunc', url: 'https://pkg.go.dev/net/http#HandleFunc', kind: 'package' },
  ],
  thinking: {
    model:
      'A method value is a closure that captured its receiver at the moment you wrote `x.M`. What it later sees depends entirely on what was captured: a copy (value receiver) is frozen, a pointer (pointer receiver) stays live.',
    questions: [
      'Is the receiver evaluated now or later, and is it a copy or a pointer?',
      'Will the original change after I create the method value, and should the function see that?',
      'Could the receiver be a nil pointer or nil interface at the moment of binding?',
      'Do I want one bound receiver (method value) or a function that takes the receiver as an argument (method expression)?',
    ],
    approach: [
      'Write out the function type you get: `x.M` drops the receiver; `T.M` or `(*T).M` adds it as the first parameter.',
      'Check the receiver kind: value receiver means the method value holds a copy taken now.',
      'If the callback must see later state, use a pointer receiver or a closure that reads the current variable.',
      'Make sure the receiver is non-nil when binding, since binding through a nil interface panics immediately.',
      'Use method expressions for tables of operations applied to many receivers.',
    ],
    rulesOfThumb: [
      'Pass `srv.handle` instead of `func(w, r) { srv.handle(w, r) }`; it reads better and binds the same receiver.',
      'Use `(*T).M` in method expressions; `T.M` only works for value-receiver methods.',
      'A method value of a value-receiver method on a large struct copies the struct; usually harmless, occasionally surprising.',
    ],
    misconceptions: [
      {
        myth: 'A method value calls the method on whatever the variable holds when the function finally runs.',
        reality: 'The receiver is evaluated when `x.M` is written. Reassigning `x` afterwards does not change the bound receiver.',
      },
    ],
    models: ['run-it-in-your-head', 'predict-then-check'],
  },
}
