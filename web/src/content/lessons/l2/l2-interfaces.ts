import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md.ts'

export const lesson: Lesson = {
  id: 'l2-interfaces',
  moduleId: 'l2-m17-interfaces',
  title: 'Interfaces and implicit implementation',
  minutes: 30,
  glossary: ['interface', 'implicit-implementation', 'interface-value', 'nil-interface', 'accept-interfaces', 'type-assertion'],
  objectives: [
    'Define interfaces and satisfy them implicitly, without an implements keyword',
    'Describe an interface value as a (dynamic type, dynamic value) pair',
    'Explain why an interface holding a nil pointer is not equal to nil',
    'Use type assertions safely with the comma-ok form',
    'Design with small interfaces such as io.Reader: accept interfaces, return structs',
  ],
  skills: ['interfaces'],
  intro: md(
    "An interface type is a set of method signatures. Any type whose **method set** contains those methods satisfies the interface automatically. There is no `implements` declaration: the compiler checks the methods at the point where you assign a value to an interface.",
    "This is Go's answer to polymorphism without inheritance. Because satisfaction is implicit, the **consumer** can define the interface it needs after the fact, even for types from packages it doesn't own. That keeps packages decoupled and interfaces tiny: `io.Reader` has a single method, yet files, network connections, gzip streams, HTTP bodies and `strings.Reader` all plug into the same code.",
  ),
  analogy: md(
    "An interface is a wall socket specification: \"two flat pins, 120 V\". Any appliance with a matching plug works, and the manufacturer never had to register with the socket maker. An interface *value* is a socket with something plugged in: it knows **what** appliance (the dynamic type) and **which one** (the dynamic value). An empty socket is nil. A socket with a plug whose cord is cut is not empty, even though nothing useful is on the other end.",
  ),
  visual: {
    spec: {
      kind: 'interface',
      props: {
        interfaces: [
          { name: 'Shape', methods: [{ sig: 'Area() float64' }] },
          { name: 'Scaler', methods: [{ sig: 'Scale(f float64)' }] },
          { name: 'fmt.Stringer', methods: [{ sig: 'String() string' }] },
        ],
        types: [
          { name: 'Rect', methods: [
            { sig: 'Area() float64', receiver: 'value' },
            { sig: 'String() string', receiver: 'value' },
          ] },
          { name: 'Circle', methods: [
            { sig: 'Area() float64', receiver: 'pointer' },
            { sig: 'Scale(f float64)', receiver: 'pointer' },
          ] },
        ],
      },
    },
    caption: md(
      "Connect each type (as a value `T` and as a pointer `*T`) to the interfaces it satisfies. `Rect` and `*Rect` both satisfy `Shape` and `fmt.Stringer`. `Circle`'s methods have pointer receivers, so only `*Circle` satisfies `Shape` and `Scaler`; a plain `Circle` value satisfies nothing here. Then inspect an interface value: a pair of (dynamic type, value), and see how an interface holding a nil `*Circle` differs from a nil interface.",
    ),
  },
  internals: md(
    "### Spec guarantees",
    "- A type `T` implements interface `I` if `T`'s method set includes every method of `I`. Assignability is checked at compile time.\n- An interface value holds a **dynamic type** and a **dynamic value**. Its zero value is `nil`: no type, no value.\n- `i == nil` is true **only** when there is no dynamic type. An interface holding a nil `*T` has dynamic type `*T`, so it is not nil.\n- A type assertion `x.(T)` panics if `x` doesn't hold a `T`; `v, ok := x.(T)` never panics. A type switch `switch v := x.(type)` branches on the dynamic type.\n- Two interface values are equal if their dynamic types are identical and the dynamic values are equal (it panics at run time if the dynamic type isn't comparable).\n- `any` is an alias for `interface{}` (Go 1.18); every type satisfies it.",
    "### gc implementation detail",
    "An interface value is two machine words. For interfaces with methods (`iface`) the first word points to an **itab**: a table holding the dynamic type descriptor and pointers to the concrete methods, computed once per (interface, type) pair and cached. For `any` (`eface`) the first word is just the type descriptor. The second word points to the data. Pointer-shaped values (pointers, maps, channels, funcs) are stored directly in that word; any other value is **copied** and the word points to the copy, which usually means a heap allocation (the runtime skips it for some cases such as zero-sized values, constants and single-byte values). That is why converting a struct to an interface can allocate and why it copies the struct.",
    "A method call on an interface is an indirect call through the itab, which usually prevents inlining. The cost is small, but it's why hot loops sometimes use concrete types.",
  ),
  deepDive: md(
    "### Accept interfaces, return structs",
    "Functions should accept the *smallest interface* they need (`io.Reader`, not `*os.File`), so callers can pass anything, including test fakes. Constructors should return *concrete types* (`*bytes.Buffer`), so callers get the full API and can define their own interfaces later. Defining an interface next to its single implementation \"just in case\" is a Java habit that Go code review usually pushes back on.",
    "### Compile-time assertion",
    "To make the compiler verify a type implements an interface, without using it anywhere yet:",
    fence(`var _ io.Writer = (*LineCounter)(nil)`),
    "### Type switches",
    fence(`switch v := x.(type) {
case nil:
	fmt.Println("nil interface")
case Rect:
	fmt.Println("rect", v.W)
case *Circle:
	fmt.Println("circle", v.R)
default:
	fmt.Printf("other %T\\n", v)
}`),
    "### Embedding interfaces",
    "Interfaces compose: `type ReadWriter interface { Reader; Writer }`. Since Go 1.14 overlapping embedded methods are allowed.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"io"
	"math"
	"strings"
)

type Shape interface {
	Area() float64
}

type Rect struct {
	W, H float64
}

func (r Rect) Area() float64 { return r.W * r.H }

type Circle struct {
	R float64
}

func (c *Circle) Area() float64 { return math.Pi * c.R * c.R }

func total(shapes []Shape) float64 {
	sum := 0.0
	for _, s := range shapes {
		sum += s.Area()
	}
	return sum
}

func countBytes(r io.Reader) (int, error) {
	b, err := io.ReadAll(r)
	return len(b), err
}

func main() {
	shapes := []Shape{Rect{W: 2, H: 3}, &Circle{R: 1}}
	fmt.Printf("%.2f\\n", total(shapes))

	for _, s := range shapes {
		fmt.Printf("%T\\n", s)
	}

	if c, ok := shapes[1].(*Circle); ok {
		fmt.Println("radius", c.R)
	}

	var s Shape
	fmt.Println(s == nil)
	var cp *Circle
	s = cp
	fmt.Println(s == nil, s != nil)

	fmt.Println(countBytes(strings.NewReader("hello, reader")))
}`,
    expectedOutput: `9.14
main.Rect
*main.Circle
radius 1
true
false true
13 <nil>`,
  },
  walkthrough: [
    { lines: [10, 24], text: "`Shape` asks for one method. `Rect` (value receiver) and `*Circle` (pointer receiver) both have `Area() float64`, so both satisfy `Shape`. Neither mentions `Shape` anywhere." },
    { lines: [26, 32], text: "`total` only knows about `Shape`. Each `s.Area()` is dispatched dynamically to the concrete method: 6 + π ≈ 9.14." },
    { lines: [34, 37], text: "`countBytes` accepts any `io.Reader`. `strings.NewReader` returns a `*strings.Reader`, which has a `Read` method; files, network connections and HTTP bodies would work too." },
    { lines: [40, 45], text: "Note `&Circle{R: 1}`: a plain `Circle{}` would not compile here because `Area` is in `*Circle`'s method set only. `%T` reveals the dynamic type stored in each interface value." },
    { lines: [47, 49], text: "Comma-ok type assertion: extracts the `*Circle` if that's what's inside, otherwise `ok` is false. No panic either way." },
    { lines: [51, 55], text: "A fresh interface is nil. After `s = cp`, `s` holds (type `*Circle`, value nil): it is **not** nil, even though the pointer inside is." },
    { lines: [57, 57], text: "`fmt.Println` of the two results prints `13 <nil>`: 13 bytes read and a nil error." },
  ],
  mistakes: [
    {
      title: 'Returning a typed nil pointer as an interface (the nil error trap)',
      wrong: `func find(name string) error {
	var err *NotFound
	if name != "gopher" {
		err = &NotFound{Name: name}
	}
	return err // returns (type *NotFound, value nil)
}

err := find("gopher")
fmt.Println(err != nil) // true!`,
      right: `func find(name string) error {
	if name != "gopher" {
		return &NotFound{Name: name}
	}
	return nil // a real nil interface
}`,
      explanation: "Converting a nil `*NotFound` to `error` produces an interface whose dynamic type is `*NotFound`, so `err != nil` is true and callers report a phantom error. Never store a concrete pointer in a variable and return it as an interface; return the literal `nil`. This is the [Go FAQ's \"nil error\" entry](https://go.dev/doc/faq#nil_error).",
    },
    {
      title: 'Unchecked type assertion',
      wrong: `var s Shape = &Circle{R: 1}
r := s.(Rect)`,
      right: `if r, ok := s.(Rect); ok {
	fmt.Println(r.W)
}`,
      explanation: md(
        "The single-result form panics when the dynamic type differs:",
        fence(`panic: interface conversion: main.Shape is *main.Circle, not main.Rect`, 'text'),
        "Use comma-ok or a type switch unless a mismatch truly is a programming error.",
      ),
    },
    {
      title: 'A type that is missing a method',
      wrong: `type Square struct{ S float64 }

var s Shape = Square{2}`,
      right: `func (q Square) Area() float64 { return q.S * q.S }

var s Shape = Square{2}`,
      explanation: md(
        "Implicit doesn't mean unchecked; the compiler verifies the method set at the assignment:",
        fence(`./main.go:9:16: cannot use Square{…} (value of struct type Square) as Shape value in variable declaration: Square does not implement Shape (missing method Area)`, 'text'),
      ),
    },
    {
      title: 'Using a pointer to an interface',
      wrong: `func describe(s *Shape) {
	fmt.Println(s.Area())
}`,
      right: `func describe(s Shape) {
	fmt.Println(s.Area())
}`,
      explanation: md(
        "An interface value already holds a pointer to its data when needed. `*Shape` is almost never what you want, and it has no methods:",
        fence(`./main.go:8:16: s.Area undefined (type *Shape is pointer to interface, not interface)`, 'text'),
      ),
    },
  ],
  bestPractices: [
    "Keep interfaces small, one to three methods; name single-method interfaces after the method plus *-er* (`Reader`, `Stringer`).",
    "Define interfaces where they are **used** (the consumer package), not next to the implementation.",
    "Accept interfaces, return concrete types.",
    "Return a literal `nil` for \"no error\", never a nil concrete pointer stored in a variable.",
    "Use comma-ok assertions or type switches, and add `var _ I = (*T)(nil)` when you want a compile-time guarantee.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'An interface holding a nil pointer. What is printed?',
      code: `package main

import "fmt"

type T struct{}

func (*T) M() {}

type I interface{ M() }

func get(b bool) I {
	var p *T
	if b {
		return p
	}
	return nil
}

func main() {
	fmt.Println(get(true) == nil, get(false) == nil)
	var i I = (*T)(nil)
	fmt.Printf("%T %v\\n", i, i == nil)
}`,
      answer: `false true
*main.T false`,
      explanation: "`return p` stores (type `*T`, value nil) in the interface, which is not a nil interface. `return nil` returns a true nil interface. The same applies to the explicit conversion `(*T)(nil)`; `%T` shows the dynamic type.",
    },
    {
      kind: 'mcq',
      prompt: 'How does a Go type come to implement an interface?',
      options: [
        'By declaring `implements I` on the type',
        'By embedding the interface in the struct',
        'Automatically, if its method set contains all of the interface\'s methods',
        'By registering it with the interface at init time',
      ],
      answer: 2,
      explanation: "Satisfaction is implicit and structural (by method set), checked by the compiler where a value is assigned to the interface type.",
    },
    {
      kind: 'findbug',
      prompt: '`validate(30)` should return no error, but callers see `err != nil`. Click the line that causes it.',
      code: `func validate(age int) error {
	var err *ValidationError
	if age < 0 {
		err = &ValidationError{Field: "age"}
	}
	return err
}`,
      bugLines: [6],
      explanation: "Returning the `*ValidationError` variable converts a nil pointer into a non-nil `error` interface. Return `&ValidationError{...}` directly inside the `if`, and `return nil` at the end.",
    },
    {
      kind: 'mcq',
      prompt: 'After `var s Shape = Rect{W: 2, H: 3}`, what does the interface value `s` contain?',
      options: [
        'Only a pointer to the original Rect variable',
        'A dynamic type (Rect) and a copy of the Rect value',
        'Just the method Area, bound to the Rect',
        'Nothing until a method is called',
      ],
      answer: 1,
      explanation: "An interface value is a (type, value) pair. Assigning a struct copies it into the interface, so later changes to the original variable are not visible through `s`.",
    },
  ],
  exercises: [
    {
      id: 'l2-interfaces-ex1',
      title: 'A line-counting io.Writer',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "`io.Writer` is the single-method interface `Write(p []byte) (n int, err error)`. Anything that implements it can be passed to `fmt.Fprintf`, `io.Copy`, loggers and encoders.",
        "Make `*LineCounter` an `io.Writer` that counts newline bytes (`'\\n'`) written to it in its `Lines` field. `Write` must report that it consumed all of `p` (return `len(p), nil`). Then `fmt.Fprintln(lc, \"a\")` and `fmt.Fprint(lc, \"b\\nc\\n\")` together give `lc.Lines == 3`.",
      ),
      starter: `package main

import (
	"fmt"
	"io"
)

type LineCounter struct {
	Lines int
}

// Write counts the newlines in p.
func (lc *LineCounter) Write(p []byte) (int, error) {
	// TODO: count '\\n' bytes in p and add them to lc.Lines
	return len(p), nil
}

var _ io.Writer = (*LineCounter)(nil)

func main() {
	lc := &LineCounter{}
	fmt.Fprintln(lc, "a")
	fmt.Fprint(lc, "b\\nc\\n")
	fmt.Println(lc.Lines)
}`,
      solution: `package main

import (
	"bytes"
	"fmt"
	"io"
)

type LineCounter struct {
	Lines int
}

// Write counts the newlines in p.
func (lc *LineCounter) Write(p []byte) (int, error) {
	lc.Lines += bytes.Count(p, []byte{'\\n'})
	return len(p), nil
}

var _ io.Writer = (*LineCounter)(nil)

func main() {
	lc := &LineCounter{}
	fmt.Fprintln(lc, "a")
	fmt.Fprint(lc, "b\\nc\\n")
	fmt.Println(lc.Lines)
}`,
      hints: [
        "The method signature is already right, and the pointer receiver lets it update `lc.Lines`.",
        "Loop over `p` and count bytes equal to `'\\n'`, or use `bytes.Count(p, []byte{'\\n'})`.",
        "Always return `len(p), nil`; returning fewer bytes makes callers treat it as a short write.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"fmt"
	"io"
	"strings"
	"testing"
)

func TestLineCounter(t *testing.T) {
	lc := &LineCounter{}
	var w io.Writer = lc
	fmt.Fprintln(w, "a")
	fmt.Fprint(w, "b\\nc\\n")
	if lc.Lines != 3 {
		t.Fatalf("Lines = %d, want 3", lc.Lines)
	}
	n, err := w.Write([]byte("no newline"))
	if n != 10 || err != nil {
		t.Fatalf("Write returned (%d, %v), want (10, nil)", n, err)
	}
	lc2 := &LineCounter{}
	if _, err := io.Copy(lc2, strings.NewReader("1\\n2\\n3\\n4\\n")); err != nil {
		t.Fatal(err)
	}
	if lc2.Lines != 4 {
		t.Fatalf("after io.Copy, Lines = %d, want 4", lc2.Lines)
	}
}`,
      },
      expectedOutputDescription: '`TestLineCounter` passes.',
    },
  ],
  summary: [
    'An interface is a method set; any type whose method set matches satisfies it implicitly.',
    'An interface value is a (dynamic type, dynamic value) pair; it is nil only when both are absent.',
    'An interface holding a nil pointer is not nil: return a literal nil for "no error".',
    'Use comma-ok assertions or type switches to recover concrete types safely.',
    'Prefer small, consumer-defined interfaces like io.Reader; accept interfaces, return structs.',
  ],
  furtherReading: [
    { title: 'Language spec: Interface types', url: 'https://go.dev/ref/spec#Interface_types', kind: 'spec' },
    { title: 'Effective Go: Interfaces', url: 'https://go.dev/doc/effective_go#interfaces', kind: 'official' },
    { title: 'Go FAQ: Why is my nil error value not equal to nil?', url: 'https://go.dev/doc/faq#nil_error', kind: 'official' },
    { title: 'Russ Cox: Go Data Structures: Interfaces', url: 'https://research.swtch.com/interfaces', kind: 'blog', note: '2009 article on itabs; details have evolved but the model holds.' },
    { title: 'Package io (Reader, Writer)', url: 'https://pkg.go.dev/io', kind: 'package' },
  ],
  thinking: {
    model: 'An interface value is a two-slot box: one slot for the concrete type, one for the value. It is nil only when both slots are empty. Interfaces describe what a consumer needs, not what a producer is, so the smallest useful method set usually wins.',
    questions: [
      'What is the smallest set of methods this consumer actually calls?',
      'Who should define the interface: the package that uses it or the one that implements it?',
      'What dynamic type and value are in this interface right now?',
      'Could a typed nil pointer be ending up in an interface that is then compared to nil?',
    ],
    approach: [
      'Write the consumer first and list the methods it calls.',
      'Declare an interface with just those methods next to the consumer.',
      'Return concrete types from constructors so callers keep full access.',
      'Recover concrete types with comma-ok assertions or a type switch, never a bare assertion on untrusted values.',
    ],
    rulesOfThumb: [
      'Accept interfaces, return structs.',
      'One or two methods is the sweet spot (`io.Reader`, `fmt.Stringer`); big interfaces are hard to fake and to satisfy.',
      'Return a literal `nil` for "no error", never a typed nil pointer.',
      'Do not create an interface until there are two implementations or a test that needs one.',
    ],
    misconceptions: [
      {
        myth: 'An interface holding a nil pointer is nil.',
        reality: 'Its type slot is filled, so `iface != nil` is true even though the pointer inside is nil.',
      },
    ],
    models: ['small-interfaces', 'boundaries-and-contracts'],
  },
}
