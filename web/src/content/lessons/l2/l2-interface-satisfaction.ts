import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md.ts'

const shapesHead = `package main

import (
	"fmt"
	"math"
)

type Shape interface {
	Area() float64
	Perimeter() float64
}

type Rect struct{ W, H float64 }

func (r Rect) Area() float64 { return r.W * r.H }
`

const shapesTail = `
// Compile-time checks: each line fails the build if the type
// does not satisfy Shape.
var (
	_ Shape = Rect{}
	_ Shape = Circle{}
	_ Shape = Square{}
)

// Total returns the sum of the perimeters.
func Total(shapes ...Shape) float64 {
	sum := 0.0
	for _, s := range shapes {
		sum += s.Perimeter()
	}
	return sum
}

func main() {
	fmt.Printf("%.2f\\n", Total(Rect{W: 2, H: 3}, Circle{R: 1}, Square{S: 2}))
}`

export const lesson: Lesson = {
  id: 'l2-interface-satisfaction',
  moduleId: 'l2-m18-implicit-implementation',
  title: 'Method sets and interface satisfaction',
  minutes: 12,
  glossary: ['implicit-implementation', 'method-set', 'pointer-receiver', 'interface', 'blank-identifier'],
  objectives: [
    'Explain exactly when the compiler checks that a type satisfies an interface',
    'Read the three common "does not implement" errors: missing method, wrong type, pointer receiver',
    'Write compile-time satisfaction checks with var _ I = (*T)(nil)',
    'Distinguish static checks (assignment) from dynamic checks (type assertion to an interface)',
  ],
  skills: ['interfaces'],
  intro: md(
    "Go never asks you to declare that a type implements an interface. Instead, wherever a value is **assigned** to an interface type (a variable, a function argument, a return value, a field or element of a composite literal), the compiler checks that the value's type has every method in the interface, with **identical signatures**, in its **method set**.",
    "Implicit satisfaction keeps packages decoupled, but it moves the check to the place where a value is used. If nothing in your package assigns a `*Upper` to an `io.Writer`, nothing verifies that it is one, and a refactor that changes a signature can go unnoticed until a caller somewhere else breaks. The idiom `var _ io.Writer = (*Upper)(nil)` puts the check right next to the type, at zero run-time cost.",
  ),
  analogy: md(
    "Interface satisfaction is like a **plug fitting a socket**: no registry of approved plugs exists, the shape is checked when you push it in. The compile-time assertion is a **test socket** mounted on the factory wall: every plug coming off the line is pushed into it once, so a plug that no longer fits is caught at the factory, not in a customer's house.",
  ),
  visual: {
    spec: {
      kind: 'interface',
      props: {
        interfaces: [
          { name: 'Shape', methods: [{ sig: 'Area() float64' }, { sig: 'Perimeter() float64' }] },
          { name: 'io.Writer', methods: [{ sig: 'Write(p []byte) (int, error)' }] },
          { name: 'fmt.Stringer', methods: [{ sig: 'String() string' }] },
        ],
        types: [
          { name: 'Rect', methods: [{ sig: 'Area() float64', receiver: 'value' }, { sig: 'Perimeter() float64', receiver: 'value' }] },
          { name: 'Circle', methods: [{ sig: 'Area() float64', receiver: 'pointer' }, { sig: 'Perimeter() float64', receiver: 'pointer' }] },
          { name: 'Square', methods: [{ sig: 'Area() float64', receiver: 'value' }] },
          { name: 'Upper', methods: [{ sig: 'Write(p []byte) (int, error)', receiver: 'pointer' }, { sig: 'String() string', receiver: 'pointer' }] },
        ],
      },
    },
    caption: md(
      "Try each type as a value and as a pointer. `Rect` and `*Rect` satisfy `Shape`. Only `*Circle` does, because its methods have pointer receivers. `Square` is missing `Perimeter`, so neither form satisfies `Shape`. `*Upper` satisfies both `io.Writer` and `fmt.Stringer`; a plain `Upper` satisfies neither.",
    ),
  },
  internals: md(
    "### Spec guarantees",
    "- A type `T` implements a (basic) interface `I` if `T`'s method set contains every method of `I` with an **identical** name and signature. Parameter names don't matter; types, their order, variadic-ness and results do.\n- A value `x` of type `V` is **assignable** to interface type `I` if `V` implements `I`. Every implicit conversion point (assignment, call argument, return, composite literal element, channel send, map index) uses this rule, so the compiler checks it there.\n- An interface type `J` implements `I` if `J`'s method set is a superset of `I`'s. Assigning a wider interface value to a narrower one always compiles; the reverse needs a type assertion.\n- `x.(I)` with an interface type `I` is checked **at run time** against the dynamic type stored in `x`. It's how code discovers *optional* capabilities, such as `io.WriterTo` in `io.Copy`.\n- An unexported method name belongs to its package, so only methods declared in the interface's package can match it. A type in another package can satisfy such an interface only by embedding a type from that package that already has the method.",
    "### The compiler's three complaints",
    fence(`Rect does not implement Shape (wrong type for method Perimeter)
		have Perimeter() int
		want Perimeter() float64
Circle does not implement Shape (method Area has pointer receiver)
Square does not implement Shape (missing method Perimeter)
		have perimeter() float64
		want Perimeter() float64`, 'text'),
    "### gc implementation detail",
    "Static satisfaction is decided entirely at compile time; when a concrete value is converted to an interface, the compiler emits a reference to a precomputed itab (method table) for that (interface, type) pair. A run-time assertion to an interface (`w.(fmt.Stringer)`) must look up or build that itab, which the runtime caches in a hash table, so repeated assertions are cheap.",
  ),
  deepDive: md(
    "### Why `(*T)(nil)`?",
    "`var _ io.Writer = (*Upper)(nil)` converts a nil pointer to `*Upper` and assigns it to the blank identifier. Nothing is allocated or stored; the line exists only for the compiler. Use `var _ I = T{}` instead when it's the **value** type that must satisfy `I` (that also catches an accidental pointer receiver). Many standard library packages use this idiom.",
    "### Generic methods can't satisfy interfaces (Go 1.27)",
    "Go 1.27 added methods with their own type parameters, but the release notes are explicit: interface methods can't declare type parameters, and **generic methods cannot implement interface methods**. A type whose `Write` were generic would not be an `io.Writer`.",
    "### Accidental satisfaction",
    "Because satisfaction is structural, a type can satisfy an interface by coincidence (any type with `String() string` is a `fmt.Stringer`). That's almost always harmless, and it's a feature: it lets you define interfaces for types you don't own. When an interface must only be implemented deliberately, the standard library sometimes adds an unexported marker method.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"io"
	"strings"
)

type Upper struct {
	s string
}

func (u *Upper) Write(p []byte) (int, error) {
	u.s += strings.ToUpper(string(p))
	return len(p), nil
}

func (u *Upper) String() string { return u.s }

// Compile-time checks: no run-time cost, and the build fails
// if *Upper ever stops satisfying these interfaces.
var (
	_ io.Writer    = (*Upper)(nil)
	_ fmt.Stringer = (*Upper)(nil)
)

type WriteStringer interface {
	io.Writer
	fmt.Stringer
}

func main() {
	u := &Upper{}
	var ws WriteStringer = u
	var w io.Writer = ws
	fmt.Fprint(w, "hi")
	fmt.Fprint(w, "!")
	fmt.Println(ws)

	_, isStringer := w.(fmt.Stringer)
	_, isReader := w.(io.Reader)
	fmt.Println(isStringer, isReader)

	var v any = Upper{}
	_, ok := v.(io.Writer)
	fmt.Println(ok)
}`,
    expectedOutput: `HI!
true false
false`,
  },
  walkthrough: [
    { lines: [9, 18], text: "`*Upper` has `Write` and `String`, both with pointer receivers. Nothing mentions `io.Writer` or `fmt.Stringer`." },
    { lines: [20, 25], text: "The compile-time checks. If someone changes `Write` to return only `int`, the build fails **here**, with a precise message, rather than in some distant caller." },
    { lines: [27, 30], text: "`WriteStringer` embeds both interfaces: its method set is `{Write, String}`." },
    { lines: [33, 38], text: "Static checks: `*Upper` → `WriteStringer` needs both methods; `WriteStringer` → `io.Writer` is a superset-to-subset assignment, always allowed. `Println(ws)` uses `String()`." },
    { lines: [40, 42], text: "Dynamic checks: `w`'s static type is only `io.Writer`, but its dynamic type `*Upper` also has `String`, so the assertion to `fmt.Stringer` succeeds. It has no `Read`, so `io.Reader` fails." },
    { lines: [44, 46], text: "An `Upper` **value** inside `any`: its method set is empty (both methods need a pointer), so it isn't an `io.Writer`." },
  ],
  mistakes: [
    {
      title: 'A method with almost the right signature',
      wrong: `func (r Rect) Perimeter() int { ... }`,
      right: `func (r Rect) Perimeter() float64 { ... }`,
      explanation: md(
        "Signatures must be identical; Go never converts result or parameter types to make a method fit:",
        fence(`Rect does not implement Shape (wrong type for method Perimeter)
		have Perimeter() int
		want Perimeter() float64`, 'text'),
      ),
    },
    {
      title: 'A method with the wrong capitalization',
      wrong: `func (s Square) perimeter() float64 { ... }`,
      right: `func (s Square) Perimeter() float64 { ... }`,
      explanation: md(
        "`perimeter` and `Perimeter` are different names. The compiler helpfully shows what it found:",
        fence(`Square does not implement Shape (missing method Perimeter)
		have perimeter() float64
		want Perimeter() float64`, 'text'),
      ),
    },
    {
      title: 'Assigning a narrower interface to a wider one',
      wrong: `var w io.Writer = os.Stdout
var ws WriteStringer = w`,
      right: `var w io.Writer = os.Stdout
if ws, ok := w.(WriteStringer); ok {
	fmt.Println(ws.String())
}`,
      explanation: md(
        "The compiler only knows `w`'s static type, `io.Writer`, which lacks `String`:",
        fence(`cannot use w (variable of interface type io.Writer) as WriteStringer value in variable declaration: io.Writer does not implement WriteStringer (missing method String)`, 'text'),
        "Whether the dynamic value has `String` can only be checked at run time, with a type assertion.",
      ),
    },
  ],
  bestPractices: [
    "Add `var _ I = (*T)(nil)` (or `var _ I = T{}`) next to a type that is meant to satisfy an interface it is never assigned to in its own package.",
    "When the compiler says \"method has pointer receiver\", use a pointer (`&T{}`); don't switch a mutating method to a value receiver.",
    "Use comma-ok assertions to interface types to detect optional capabilities, and fall back gracefully.",
    "Don't add a check for every interface a type happens to satisfy; reserve it for contracts you promise.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'Static types, dynamic types and method sets. What is printed?',
      code: `package main

import "fmt"

type Namer interface{ Name() string }

type Greeter interface {
	Namer
	Greet() string
}

type Bot struct{}

func (Bot) Name() string { return "bot" }

func (*Bot) Greet() string { return "beep" }

func main() {
	var n Namer = &Bot{}
	_, a := n.(Greeter)
	n = Bot{}
	_, b := n.(Greeter)
	fmt.Println(a, b, n.Name())
}`,
      answer: 'true false bot',
      explanation: "`*Bot` has both methods, so the first assertion succeeds. `Bot` (value) only has `Name`, so it's a `Namer` but not a `Greeter`.",
    },
    {
      kind: 'mcq',
      prompt: 'What does `var _ io.Writer = (*Buf)(nil)` do at run time?',
      options: [
        'Allocates a Buf and discards it',
        'Nothing: it only makes the compiler check that *Buf implements io.Writer',
        'Registers *Buf as an io.Writer implementation',
        'Panics, because the pointer is nil',
      ],
      answer: 1,
      explanation: "The blank identifier discards the value and a nil pointer needs no allocation. The line exists so that the build fails if `*Buf` stops satisfying `io.Writer`.",
    },
    {
      kind: 'findbug',
      prompt: 'This file fails to compile with "does not implement Stringer". Click the line to fix.',
      code: `type Temp float64

func (t Temp) String() (s string, err error) {
	return fmt.Sprintf("%.1f°", float64(t)), nil
}

var _ fmt.Stringer = Temp(0)`,
      bugLines: [3],
      explanation: "`fmt.Stringer` requires exactly `String() string`. An extra `error` result is a different signature (`wrong type for method String`).",
    },
    {
      kind: 'mcq',
      prompt: '`w` has static type `io.Writer`. Which statement compiles without a type assertion?',
      options: [
        '`var rw io.ReadWriter = w`',
        '`var s fmt.Stringer = w`',
        '`var a any = w`',
        '`var f *os.File = w`',
      ],
      answer: 2,
      explanation: "`any` has no methods, so every type (including `io.Writer`) implements it. The others need methods `io.Writer` doesn't promise, or a concrete type, so they require `w.(T)`.",
    },
  ],
  exercises: [
    {
      id: 'l2-interface-satisfaction-ex1',
      title: 'Make every shape a Shape',
      kind: 'debug',
      difficulty: 'easy',
      prompt: md(
        "The compile-time checks report that none of `Rect`, `Circle` and `Square` satisfies `Shape`. Fix the **method declarations** (not the checks) so that all three **values** satisfy `Shape` and `Total` sums their perimeters.",
        "Perimeters: rectangle `2(W+H)`, circle `2πR`, square `4S`. Don't round.",
      ),
      starter: shapesHead + `
func (r Rect) Perimeter() int { return int(2 * (r.W + r.H)) }

type Circle struct{ R float64 }

func (c *Circle) Area() float64 { return math.Pi * c.R * c.R }

func (c *Circle) Perimeter() float64 { return 2 * math.Pi * c.R }

type Square struct{ S float64 }

func (s Square) Area() float64 { return s.S * s.S }

func (s Square) perimeter() float64 { return 4 * s.S }
` + shapesTail,
      solution: shapesHead + `
func (r Rect) Perimeter() float64 { return 2 * (r.W + r.H) }

type Circle struct{ R float64 }

func (c Circle) Area() float64 { return math.Pi * c.R * c.R }

func (c Circle) Perimeter() float64 { return 2 * math.Pi * c.R }

type Square struct{ S float64 }

func (s Square) Area() float64 { return s.S * s.S }

func (s Square) Perimeter() float64 { return 4 * s.S }
` + shapesTail,
      hints: [
        "Read each error: one says `wrong type for method`, one says `method has pointer receiver`, one says `missing method` and shows `have perimeter()`.",
        "`Rect.Perimeter` must return `float64` (and must not round). `Square` needs `Perimeter` with a capital P.",
        "The checks use `Circle{}`, a value. Circle's methods don't modify the receiver, so value receivers are the right fix.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"math"
	"testing"
)

func TestShapes(t *testing.T) {
	shapes := []Shape{Rect{W: 2, H: 3}, Circle{R: 1}, Square{S: 2}}
	want := []float64{10, 2 * math.Pi, 8}
	for i, s := range shapes {
		if got := s.Perimeter(); math.Abs(got-want[i]) > 1e-9 {
			t.Errorf("%T.Perimeter() = %v, want %v", s, got, want[i])
		}
	}
	if got := Total(shapes...); math.Abs(got-(18+2*math.Pi)) > 1e-9 {
		t.Errorf("Total = %v, want %v", got, 18+2*math.Pi)
	}
	if got := (Rect{W: 1.5, H: 1}).Perimeter(); got != 5 {
		t.Errorf("Rect{1.5, 1}.Perimeter() = %v, want 5 (no rounding)", got)
	}
}`,
      },
      expectedOutputDescription: '`TestShapes` passes; the program prints `24.28`.',
    },
  ],
  summary: [
    'A type satisfies an interface when its method set has every method with an identical signature.',
    'The check happens wherever a value is assigned to an interface type: variables, arguments, returns, literals.',
    'The three errors to recognise: missing method, wrong type for method, method has pointer receiver.',
    'var _ I = (*T)(nil) is a free compile-time satisfaction check placed next to the type.',
    'Wider-to-narrower interface assignment is static; narrower-to-wider needs a run-time type assertion.',
  ],
  furtherReading: [
    { title: 'Language spec: Implementing an interface', url: 'https://go.dev/ref/spec#Implementing_an_interface', kind: 'spec' },
    { title: 'Language spec: Assignability', url: 'https://go.dev/ref/spec#Assignability', kind: 'spec' },
    { title: 'Go FAQ: How can I guarantee my type satisfies an interface?', url: 'https://go.dev/doc/faq#guarantee_satisfies_interface', kind: 'official' },
    { title: 'Effective Go: Interface checks', url: 'https://go.dev/doc/effective_go#blank_implements', kind: 'official' },
  ],
  thinking: {
    model:
      'Satisfaction is checked at the moment a value is converted to an interface, not where the type is declared. If your package never performs that conversion, nothing checks it, so a one-line `var _ I = (*T)(nil)` turns an implicit promise into a compile-time test.',
    questions: [
      'Where, in this package, is the type actually assigned to the interface?',
      'Does every method match exactly: name, parameter types, result types?',
      'Is the method in the method set of the type I am assigning (`T` or `*T`)?',
      'Am I going from a wider interface to a narrower one (static) or narrower to wider (needs an assertion)?',
    ],
    approach: [
      'Read the compiler error and classify it: missing method, wrong type for method, or pointer receiver.',
      'For a missing method, check spelling and capitalization; for wrong type, compare the signature character by character.',
      'For a pointer receiver error, assign `&v` instead of `v`.',
      'Add `var _ I = (*T)(nil)` next to the type for every interface it must satisfy.',
    ],
    rulesOfThumb: [
      'Put a compile-time assertion next to any type whose whole purpose is to implement an interface, especially if no code in the same package uses it that way.',
      'A method that is almost right (wrong case, `[]byte` versus `string`) satisfies nothing; the compiler sees a different method.',
      'If a run-time type assertion to an interface fails unexpectedly, suspect a method set or signature mismatch first.',
    ],
    misconceptions: [
      {
        myth: 'Go checks that a type implements an interface when the type is declared.',
        reality: 'There is no declaration to check. The compiler checks only where a value of the type is assigned to the interface.',
      },
    ],
    models: ['short-feedback-loops', 'small-interfaces'],
  },
}
