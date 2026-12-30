import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md.ts'

const traceCode = `package main

import "fmt"

type Counter struct{ N int }

func (c *Counter) Inc() { c.N++ }

type Logger struct{ Prefix string }

type Service struct {
	Logger
	*Counter
}

func main() {
	s := Service{Logger: Logger{Prefix: "svc"}, Counter: &Counter{}}
	s.Inc()
	t := s
	t.Inc()
	t.Prefix = "t"
	fmt.Println(s.N, t.N)
	fmt.Println(s.Prefix, t.Prefix)
}`

const CTR = 'counter'
const ctr = (n: number, changed = false) => ({ id: CTR, label: 'Counter', fields: [{ name: 'N', type: 'int', value: String(n), changed }] })
type V = { name: string; type: string; value: string; pointsTo?: string; changed?: boolean; addr?: string }
const svc = (name: string, prefix: string, changed: string[] = []): V[] => [
  { name: `${name}.Logger`, type: 'Logger', value: `{Prefix:"${prefix}"}`, changed: changed.includes('Logger') },
  { name: `${name}.Counter`, type: '*Counter', value: '0xc000012080', pointsTo: CTR, changed: changed.includes('Counter') },
]

export const lesson: Lesson = {
  id: 'l2-struct-embedding',
  moduleId: 'l2-m22-embedding',
  title: 'Struct embedding and promotion',
  minutes: 14,
  glossary: ['embedding', 'promoted-field', 'selector', 'shadowing', 'struct'],
  objectives: [
    'Embed a type in a struct and access its promoted fields and methods',
    'Explain how promoted methods affect the outer type’s method set and interface satisfaction',
    'Resolve name conflicts: shadowing by depth and ambiguous selectors at the same depth',
    'Choose between embedding a value and embedding a pointer',
    'Explain why embedding is composition, not inheritance',
  ],
  skills: ['data-structures', 'interfaces'],
  intro: md(
    "A struct field declared with a type but **no name** is an *embedded field*. Its name is the type name (`Logger`, `Counter`), and its fields and methods are **promoted**: you can write `s.Prefix` and `s.Inc()` as if they were declared on the outer struct.",
    "Go has no classes and no inheritance. Embedding is how you reuse behavior: build a type out of smaller types and expose their methods without writing forwarding boilerplate. Because promoted methods join the outer type's method set, the outer type can satisfy interfaces \"for free\".",
    "It's still composition. The embedded value is a regular field you can access as `s.Logger`; a promoted method's receiver is that inner value, not the outer struct; and a `Service` is never usable where a `Logger` is expected.",
  ),
  analogy: md(
    "A company that contracts a payroll firm. Customers can \"ask the company\" to run payroll, and the request is simply handed to the payroll firm, which does the work knowing nothing about the company. If the company decides to run payroll itself, it handles the request directly (shadowing) and can still call the firm explicitly. Two contractors offering the same service with no one deciding which is in charge? Nobody can ask \"run payroll\" without naming one: an ambiguous selector.",
  ),
  visual: {
    spec: {
      kind: 'exec',
      props: {
        title: 'Embedding a value vs embedding a pointer',
        code: traceCode,
        steps: [
          {
            line: 17,
            note: '`s` has two embedded fields. `Logger` is stored **inline** in `s`; `*Counter` is a pointer to a separately allocated `Counter`.',
            frames: [{ func: 'main', vars: svc('s', 'svc', ['Logger', 'Counter']) }],
            heap: [ctr(0, true)],
          },
          {
            line: 18,
            note: '`s.Inc()` is promoted from `*Counter`: the compiler rewrites it to `s.Counter.Inc()`. The receiver is the `Counter`, not `s`.',
            frames: [{ func: 'main', vars: svc('s', 'svc') }],
            heap: [ctr(1, true)],
          },
          {
            line: 19,
            note: '`t := s` copies the struct: a copy of the `Logger` value and a copy of the **pointer**. Both now point to the same `Counter`.',
            frames: [{ func: 'main', vars: [...svc('s', 'svc'), ...svc('t', 'svc', ['Logger', 'Counter'])] }],
            heap: [ctr(1)],
          },
          {
            line: 20,
            note: '`t.Inc()` goes through `t.Counter`, the shared pointer, so `s` sees the change too.',
            frames: [{ func: 'main', vars: [...svc('s', 'svc'), ...svc('t', 'svc')] }],
            heap: [ctr(2, true)],
          },
          {
            line: 21,
            note: '`t.Prefix` is promoted from the inline `Logger` value. Only `t`\'s copy changes.',
            frames: [{ func: 'main', vars: [...svc('s', 'svc'), ...svc('t', 't', ['Logger'])] }],
            heap: [ctr(2)],
          },
          {
            line: 22,
            note: 'Both read `N` through the same pointer: `2 2`.',
            frames: [{ func: 'main', vars: [...svc('s', 'svc'), ...svc('t', 't')] }],
            heap: [ctr(2)],
            output: '2 2\n',
          },
          {
            line: 23,
            note: 'The `Logger` values are independent: `svc t`.',
            frames: [{ func: 'main', vars: [...svc('s', 'svc'), ...svc('t', 't')] }],
            heap: [ctr(2)],
            output: '2 2\nsvc t\n',
          },
        ],
      },
    },
    caption: md(
      "An embedded value is copied with the outer struct; an embedded pointer is shared between copies. Whether `Counter` really lives on the heap is up to escape analysis; it is drawn separately here to show the pointer. Addresses are illustrative.",
    ),
  },
  internals: md(
    "### Spec guarantees",
    "- An embedded field is written as a type name `T` or as a pointer to a non-interface type name `*T`, and `T` itself may not be a pointer type. (`T` may be an interface type, embedded by value.) Its field name is the unqualified type name: `Logger`, `Counter`, or `Buffer` for `bytes.Buffer`.\n- A field or method `f` of an embedded field is **promoted** if `x.f` is a legal selector. Selectors resolve at the **shallowest depth**: a name declared on the outer struct shadows a promoted one.\n- If the same name exists at the shallowest depth in two embedded fields, `x.f` is ambiguous and using it is a compile error (declaring the struct is fine).\n- Method sets: if `S` embeds `T`, both `S` and `*S` get the methods of `T` with receiver `T`, and `*S` also gets those with receiver `*T`. If `S` embeds `*T`, both `S` and `*S` get all methods of `T` and `*T`.\n- A promoted method's receiver is the embedded field. `s.Inc()` means exactly `s.Counter.Inc()`.",
    "### gc implementation detail",
    "Embedding has no runtime representation of its own: an embedded field is laid out like any other field, and promoted access compiles to the same offset arithmetic as `s.Logger.Prefix`. To put a promoted method into the outer type's method table (for interface satisfaction), the compiler generates small **wrapper methods** that adjust the receiver and call the inner method. You may see them in stack traces as `main.(*Service).Inc` marked `<autogenerated>`.",
  ),
  deepDive: md(
    "### Not inheritance: no virtual dispatch",
    "In a class-based language, a base method calling `this.Hello()` would reach the subclass override. In Go the promoted method's receiver is the inner value, which knows nothing about the outer struct:",
    fence(`type Base struct{}

func (Base) Hello() string  { return "base" }
func (b Base) Greet() string { return "greet: " + b.Hello() }

type Derived struct{ Base }

func (Derived) Hello() string { return "derived" }

// Derived{}.Hello() == "derived"
// Derived{}.Greet() == "greet: base"  (not "greet: derived")`),
    "If the inner code needs to call back into the outer type, pass it an interface explicitly.",
    "### Embedding leaks API",
    "Embedding an exported type exposes **all** its exported methods on your type, now and in future versions of that type. Embedding `sync.Mutex` in an exported struct, for example, lets every caller `Lock` your value. When you only want some of the behavior, use a named field and write the forwarding methods you mean to offer.",
    "### Embedding in practice",
    "The standard library uses embedding for decorators: `bufio.ReadWriter` embeds `*bufio.Reader` and `*bufio.Writer`. Test fakes often embed an interface to get all its methods and override just one (calling any un-overridden method panics with a nil dereference, which is acceptable in a test).",
  ),
  example: {
    runnable: true,
    code: `package main

import "fmt"

type Logger struct {
	Prefix string
}

func (l Logger) Log(msg string) {
	fmt.Println(l.Prefix + msg)
}

type Counter struct {
	N int
}

func (c *Counter) Inc() { c.N++ }

type Service struct {
	Logger
	*Counter
	Name string
}

func (s Service) Log(msg string) {
	s.Logger.Log(s.Name + ": " + msg)
}

type Incrementer interface {
	Inc()
}

func main() {
	s := Service{
		Logger:  Logger{Prefix: "[svc] "},
		Counter: &Counter{},
		Name:    "api",
	}

	fmt.Printf("%q\\n", s.Prefix)
	s.Inc()
	s.Inc()
	fmt.Println(s.N, s.Counter.N)

	s.Log("started")
	s.Logger.Log("raw")

	var i Incrementer = s
	i.Inc()
	fmt.Println(s.N)

	copyOfS := s
	copyOfS.Inc()
	fmt.Println(s.N)
}`,
    expectedOutput: `"[svc] "
2 2
[svc] api: started
[svc] raw
3
4`,
  },
  walkthrough: [
    { lines: [19, 23], text: "`Service` embeds a `Logger` value and a `*Counter` pointer, plus a normal named field. The embedded fields are named `Logger` and `Counter`." },
    { lines: [34, 38], text: "In a keyed literal you initialize embedded fields by their type name." },
    { lines: [40, 43], text: "`s.Prefix` and `s.N` are promoted fields; `s.Counter.N` is the explicit path to the same value. `s.Inc()` is promoted from `*Counter` and runs with `s.Counter` as receiver." },
    { lines: [25, 27], text: "`Service` declares its own `Log`. At depth 0 it **shadows** the promoted `Logger.Log` (depth 1). Inside, `s.Logger.Log` calls the inner one explicitly: the usual \"wrap and delegate\" pattern." },
    { lines: [45, 46], text: "`s.Log` hits the outer method and adds the service name; `s.Logger.Log` bypasses it." },
    { lines: [48, 50], text: "Because `Service` embeds `*Counter`, even the **value** `Service` has `Inc` in its method set, so it satisfies `Incrementer`. The interface holds a copy of `s`, but that copy's `Counter` pointer is shared: `s.N` becomes 3." },
    { lines: [52, 54], text: "Same with a plain copy: the embedded pointer is shared, so incrementing through `copyOfS` changes what `s` sees. With an embedded `Counter` value it would not." },
  ],
  mistakes: [
    {
      title: 'Two embedded types with the same method (ambiguous selector)',
      wrong: `type Session struct {
	File // has Close() string
	Conn // has Close() string
}

s.Close()`,
      right: `func (s Session) Close() string {
	return s.File.Close() + "; " + s.Conn.Close()
}`,
      explanation: md(
        "Both `Close` methods are at depth 1, so neither wins. Declaring `Session` is legal; selecting the name is not:",
        fence(`./main.go:21:16: ambiguous selector s.Close`, 'text'),
        "Define the method on the outer type (depth 0 shadows both) and decide what it should do, or call `s.File.Close()` explicitly. Note that an ambiguous method is also **not** in the method set, so `Session` wouldn't satisfy `io.Closer`-style interfaces.",
      ),
    },
    {
      title: 'Treating embedding as subtyping',
      wrong: `type Animal struct{ Name string }
type Dog struct{ Animal }

func feed(a Animal) {}

d := Dog{}
feed(d)`,
      right: `feed(d.Animal) // pass the embedded value explicitly`,
      explanation: md(
        "A `Dog` contains an `Animal`; it is not one:",
        fence(`./main.go:10:7: cannot use d (variable of struct type Dog) as Animal value in argument to feed`, 'text'),
        "Pass the embedded field, or make the function accept an interface. Interfaces are Go's tool for substitutability.",
      ),
    },
    {
      title: 'Embedding a nil pointer',
      wrong: `type S struct{ *Counter }

var s S
s.Inc() // s.Counter is nil`,
      right: `s := S{Counter: &Counter{}}
s.Inc()`,
      explanation: md(
        "An embedded pointer's zero value is nil, and promoted access dereferences it:",
        fence(`panic: runtime error: invalid memory address or nil pointer dereference`, 'text'),
        "Embed a value when the zero value should work out of the box; embed a pointer when the inner value must be shared or is created elsewhere, and initialize it in a constructor.",
      ),
    },
    {
      title: 'Expecting a value to get pointer-receiver methods from an embedded value',
      wrong: `type S struct{ Counter } // Inc has a *Counter receiver

var i Incrementer = S{}`,
      right: `var i Incrementer = &S{}`,
      explanation: md(
        "When `S` embeds `Counter` (a value), only `*S` gets the `*Counter` methods:",
        fence(`./main.go:14:16: cannot use S{} (value of struct type S) as Incrementer value in variable declaration: S does not implement Incrementer (method Inc has pointer receiver)`, 'text'),
      ),
    },
  ],
  bestPractices: [
    "Embed when you want the outer type to *expose* the inner type's whole API; use a named field when the inner type is an implementation detail.",
    "Be careful embedding types in exported structs: every promoted exported method becomes part of your API.",
    "Shadow a promoted method to decorate it, and call the inner one explicitly (`s.Logger.Log`).",
    "Prefer embedding values so the zero value is usable; if you embed a pointer, initialize it in a constructor.",
    "Put embedded fields first in the struct, separated from named fields by a blank line (common Go style).",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'Shadowing and promotion. What is printed?',
      code: `package main

import "fmt"

type Base struct {
	ID int
}

func (b Base) Describe() string { return fmt.Sprint("base ", b.ID) }

type User struct {
	Base
	ID   string
	Name string
}

func main() {
	u := User{Base: Base{ID: 7}, ID: "u-1", Name: "ana"}
	fmt.Println(u.ID, u.Base.ID)
	fmt.Println(u.Describe())
}`,
      answer: `u-1 7
base 7`,
      explanation: "`User.ID` (depth 0) shadows `Base.ID` (depth 1), so `u.ID` is the string. `Describe` is promoted from `Base` and its receiver is `u.Base`, so it sees the int `ID` 7.",
    },
    {
      kind: 'predict',
      prompt: 'No virtual dispatch. What is printed?',
      code: `package main

import "fmt"

type Base struct{}

func (Base) Hello() string   { return "base" }
func (b Base) Greet() string { return "greet: " + b.Hello() }

type Derived struct{ Base }

func (Derived) Hello() string { return "derived" }

func main() {
	d := Derived{}
	fmt.Println(d.Hello())
	fmt.Println(d.Greet())
}`,
      answer: `derived
greet: base`,
      explanation: "`d.Hello()` resolves to `Derived.Hello` (depth 0). `d.Greet()` is `d.Base.Greet()`, whose receiver is a `Base`, so its `b.Hello()` calls `Base.Hello`. Embedding is not inheritance.",
    },
    {
      kind: 'mcq',
      prompt: '`type S struct{ T }` where `T` has `func (t *T) M()`. Which values satisfy `interface{ M() }`?',
      options: ['S and *S', 'Only *S', 'Only S', 'Neither: promoted methods never count toward interfaces'],
      answer: 1,
      explanation: "Embedding `T` by value gives `*S` the `*T` methods, but not `S`. Embedding `*T` instead would give them to both.",
    },
    {
      kind: 'findbug',
      prompt: 'This struct declaration compiles, but one line below does not. Click it.',
      code: `type Reader struct{}

func (Reader) Close() error { return nil }

type Writer struct{}

func (Writer) Close() error { return nil }

type RW struct {
	Reader
	Writer
}

func use(rw RW) error {
	return rw.Close()
}`,
      bugLines: [15],
      explanation: "Both embedded fields promote `Close` at the same depth, so `rw.Close` is an ambiguous selector. Define `func (rw RW) Close() error` to decide what closing means.",
    },
  ],
  exercises: [
    {
      id: 'l2-struct-embedding-ex1',
      title: 'A dog that reuses an animal',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "`Dog` already embeds `Animal`. Finish it:",
        "1. Implement `NewDog(name, breed string) Dog` that sets the embedded animal's `Name` and the dog's `Breed`.\n2. Give `Dog` its own `Sound() string` method returning `\"woof\"`, shadowing `Animal.Sound`.",
        "`Describe` and `Rename` must keep working through promotion: don't redefine them. The tests also check that `Dog` satisfies `Speaker` and that `*Dog` satisfies `Renamer`.",
      ),
      starter: `package main

import "fmt"

type Animal struct {
	Name string
}

func (a Animal) Describe() string    { return a.Name + " the animal" }
func (a Animal) Sound() string       { return "..." }
func (a *Animal) Rename(name string) { a.Name = name }

type Dog struct {
	Animal
	Breed string
}

// NewDog builds a Dog.
func NewDog(name, breed string) Dog {
	// TODO
	return Dog{}
}

// TODO: add a Sound method on Dog.

func main() {
	d := NewDog("Rex", "beagle")
	fmt.Println(d.Describe(), d.Sound(), d.Animal.Sound())
	d.Rename("Max")
	fmt.Println(d.Name, d.Breed)
}`,
      solution: `package main

import "fmt"

type Animal struct {
	Name string
}

func (a Animal) Describe() string    { return a.Name + " the animal" }
func (a Animal) Sound() string       { return "..." }
func (a *Animal) Rename(name string) { a.Name = name }

type Dog struct {
	Animal
	Breed string
}

// NewDog builds a Dog.
func NewDog(name, breed string) Dog {
	return Dog{Animal: Animal{Name: name}, Breed: breed}
}

// Sound shadows Animal.Sound.
func (d Dog) Sound() string { return "woof" }

func main() {
	d := NewDog("Rex", "beagle")
	fmt.Println(d.Describe(), d.Sound(), d.Animal.Sound())
	d.Rename("Max")
	fmt.Println(d.Name, d.Breed)
}`,
      hints: [
        "In a keyed composite literal, the embedded field's name is its type name: `Dog{Animal: Animal{Name: name}, Breed: breed}`.",
        "A method declared on `Dog` sits at depth 0 and shadows the promoted `Animal.Sound` at depth 1.",
        "`Rename` has a pointer receiver on `Animal`; since `d` is addressable, `d.Rename(\"Max\")` works and only `*Dog` satisfies `Renamer`.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import "testing"

type Speaker interface {
	Sound() string
	Describe() string
}

type Renamer interface {
	Rename(string)
}

func TestDog(t *testing.T) {
	d := NewDog("Rex", "beagle")
	if d.Name != "Rex" || d.Breed != "beagle" {
		t.Fatalf("NewDog = %+v; want Name Rex, Breed beagle", d)
	}
	var s Speaker = d
	if s.Sound() != "woof" {
		t.Errorf("Sound() = %q, want woof", s.Sound())
	}
	if s.Describe() != "Rex the animal" {
		t.Errorf("Describe() = %q, want promoted Animal.Describe", s.Describe())
	}
	if d.Animal.Sound() != "..." {
		t.Errorf("Animal.Sound should be unchanged")
	}
	var r Renamer = &d
	r.Rename("Max")
	if d.Name != "Max" {
		t.Errorf("after Rename, Name = %q, want Max", d.Name)
	}
}`,
      },
      expectedOutputDescription: '`TestDog` passes.',
    },
    {
      id: 'l2-struct-embedding-ex2',
      title: 'Fix the ambiguous Close',
      kind: 'debug',
      difficulty: 'easy',
      prompt: md(
        "This program doesn't compile: `ambiguous selector s.Close`. Without removing either embedded field, give `Session` its own `Close` that closes the file first, then the connection, joining their messages with `\"; \"`.",
        "Expected output:",
        fence(`log.txt db:5432
closed file log.txt; closed conn db:5432`, 'text'),
      ),
      starter: `package main

import "fmt"

type File struct{ Name string }

func (f File) Close() string { return "closed file " + f.Name }

type Conn struct{ Addr string }

func (c Conn) Close() string { return "closed conn " + c.Addr }

type Session struct {
	File
	Conn
}

func main() {
	s := Session{File: File{Name: "log.txt"}, Conn: Conn{Addr: "db:5432"}}
	fmt.Println(s.Name, s.Addr)
	fmt.Println(s.Close())
}`,
      solution: `package main

import "fmt"

type File struct{ Name string }

func (f File) Close() string { return "closed file " + f.Name }

type Conn struct{ Addr string }

func (c Conn) Close() string { return "closed conn " + c.Addr }

type Session struct {
	File
	Conn
}

// Close shadows both promoted Close methods.
func (s Session) Close() string {
	return s.File.Close() + "; " + s.Conn.Close()
}

func main() {
	s := Session{File: File{Name: "log.txt"}, Conn: Conn{Addr: "db:5432"}}
	fmt.Println(s.Name, s.Addr)
	fmt.Println(s.Close())
}`,
      hints: [
        "Both `Close` methods are promoted at depth 1, so the compiler can't choose.",
        "A method declared directly on `Session` is at depth 0 and wins.",
        "Inside it, reach each inner method explicitly: `s.File.Close()` and `s.Conn.Close()`.",
      ],
      check: { type: 'output', expected: `log.txt db:5432
closed file log.txt; closed conn db:5432` },
    },
  ],
  summary: [
    'An embedded field is a field named after its type; its fields and methods are promoted to the outer struct.',
    'Selectors resolve at the shallowest depth: outer names shadow promoted ones; equal-depth duplicates are ambiguous.',
    'Promoted methods join the method set (pointer-receiver ones only for *S unless you embed *T), so the outer type can satisfy interfaces.',
    'A promoted method runs on the inner value: no virtual dispatch, no subtyping.',
    'Embedded values are copied with the struct; embedded pointers are shared and must be initialized.',
  ],
  furtherReading: [
    { title: 'Effective Go: Embedding', url: 'https://go.dev/doc/effective_go#embedding', kind: 'official' },
    { title: 'Language spec: Struct types (embedded fields)', url: 'https://go.dev/ref/spec#Struct_types', kind: 'spec' },
    { title: 'Language spec: Selectors', url: 'https://go.dev/ref/spec#Selectors', kind: 'spec' },
    { title: 'Language spec: Method sets', url: 'https://go.dev/ref/spec#Method_sets', kind: 'spec' },
  ],
  thinking: {
    model:
      'Embedding is a field with automatic forwarding, nothing more. The outer struct contains the inner value, `s.M()` is shorthand for `s.Inner.M()`, and the method runs knowing only about the inner value; there is no "this" that points back to the outer type.',
    questions: [
      'Do I want every exported method of the inner type to become part of my API?',
      'Would a named field with a couple of explicit forwarding methods be clearer?',
      'Do two embedded types promote the same name at the same depth?',
      'Value or pointer embedding: should the inner part be copied with the outer struct, or shared?',
      'If I embed a pointer, who guarantees it is not nil?',
    ],
    approach: [
      'Decide whether the outer type "is usable as" the inner one (embed) or merely "uses" it (named field).',
      'List the promoted fields and methods; any you would not want callers to use argue against embedding.',
      'Resolve conflicts by declaring the method on the outer type, which shadows the promoted one.',
      'Check method sets: pointer-receiver methods of an embedded `T` reach only `*Outer`; embedding `*T` gives them to both.',
      'Initialize embedded pointers in the constructor.',
    ],
    rulesOfThumb: [
      'Embed for small, well-understood helpers (`sync.Mutex` in unexported types, a base logger); use named fields for big dependencies.',
      'Do not embed a mutex in an exported type; callers could then call `Lock` on it.',
      'Embedding an exported type adds its whole method set to your public API, including methods it gains later.',
      'Overriding a method does not change what the inner type calls internally; there is no virtual dispatch.',
    ],
    misconceptions: [
      {
        myth: 'Embedding is inheritance: an `Outer` is a kind of `Inner`.',
        reality: 'An `Outer` cannot be passed where an `Inner` is expected. Only interfaces satisfied through promoted methods give substitutability.',
      },
      {
        myth: "If the outer type defines `M`, the inner type's methods will call the outer `M`.",
        reality: 'Inner methods always call the inner `M`. Shadowing affects only selectors written on the outer value.',
      },
    ],
    models: ['small-interfaces', 'name-the-tradeoff'],
  },
}
