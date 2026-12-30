import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l3c.ts'

export const lesson: Lesson = {
  id: 'l3-constraints-custom',
  moduleId: 'l3-m21-constraints',
  title: 'Writing custom constraints',
  minutes: 12,
  objectives: [
    'Write method constraints and know that they follow the normal method-set rules, including pointer receivers',
    'Combine type terms and methods in one constraint, and convert a type parameter to its underlying type',
    'Write constraints that refer to the type parameter (`T Lesser[T]`) and recognize self-referential generic types (allowed since Go 1.26)',
    'Use the pointer-method pattern `[T any, PT interface{ *T; M() }]` when methods have pointer receivers',
    'Read constraint error messages and map them to a fix',
  ],
  skills: ['interfaces', 'data-structures'],
  intro: md(
    "The standard constraints cover \"anything\", \"has `==`\" and \"has `<`\". Real code often needs more: \"something with an `Area` method\", \"a float-based unit that knows its symbol\", \"a type that can compare itself with another value of the same type\". You express those with **custom constraints**, which are just interfaces you declare.",
    "A constraint may contain **methods**, **type terms**, or both. The type set is the intersection: `interface{ ~float64; Symbol() string }` means \"underlying type `float64` **and** has a `Symbol() string` method\". The body may then use both float arithmetic and `Symbol()`.",
    "Two patterns come up constantly: constraints that mention the type parameter itself (`func Min[T Lesser[T]]`), and the **pointer-method** pattern for types whose methods have pointer receivers. This lesson covers both, and how to read the errors when a type argument doesn't fit.",
  ),
  analogy: md(
    "A custom constraint is a job description with two kinds of requirements. Type terms are the credentials: \"must be a float64 by training\". Methods are the skills: \"must be able to state your unit\". A candidate has to meet both. A self-referential constraint is the requirement \"must be able to compare yourself with another candidate of your own kind\": you can't compare a junior accountant with a pilot.",
  ),
  visual: {
    spec: {
      kind: 'interface',
      props: {
        interfaces: [
          { name: 'Shape', methods: [{ sig: 'Area() float64' }] },
          { name: 'fmt.Stringer', methods: [{ sig: 'String() string' }] },
        ],
        types: [
          { name: 'Square', methods: [
            { sig: 'Area() float64', receiver: 'value' },
            { sig: 'String() string', receiver: 'value' },
          ] },
          { name: 'Circle', methods: [
            { sig: 'Area() float64', receiver: 'pointer' },
          ] },
        ],
      },
    },
    caption: md(
      "A method-only constraint such as `Shape` has the same type set as the interface: every type whose **method set** includes `Area() float64`. Connect the types to see it. `Square` and `*Square` are in the set; `Circle` is not, because `Area` has a pointer receiver, so only `*Circle` is. That is exactly the check the compiler performs for `TotalArea[S Shape]`: `TotalArea([]Circle{...})` fails with \"method Area has pointer receiver\", and `TotalArea([]*Circle{...})` compiles.",
    ),
  },
  internals: md(
    "### Spec: method elements in constraints",
    "- A type argument satisfies a method element exactly as a type implements an interface method: the method must be in the type's **method set**. For a value type `T`, pointer-receiver methods are not in that set.\n- Inside the generic body, `x.M()` calls the method of whatever type `T` is. There is no boxing into an interface value.\n- Constraint methods may use the type parameter in their signatures: `interface{ Less(T) bool }`.",
    "### Spec: combining terms and methods",
    "- `interface{ ~float64; Symbol() string }` lists elements on separate lines (or separated by `;`). The type set is the intersection.\n- Conversions to and from a type parameter are allowed when they are valid for every type in its set: `float64(v)` works for `~float64 | ~int`.\n- Such interfaces contain type terms, so they are constraint-only.",
    "### Spec: constraints that refer to type parameters",
    "- In `func Min[T Lesser[T]](...)`, the constraint is the instantiation `Lesser[T]`, where `type Lesser[T any] interface{ Less(T) bool }`. That has worked since Go 1.18.\n- **Go 1.26** lifted a further restriction: a generic type may now refer to itself in its own type parameter list, e.g. `type Adder[A Adder[A]] interface { Add(A) A }`. Before 1.26 that was a compile error.",
    "### The pointer-method pattern",
    "If methods have pointer receivers (typical for `Set`, `UnmarshalJSON`, `Scan`), a constraint like `interface{ Set(string) error }` is only satisfied by `*Port`, and then `var v T` is a nil pointer. The fix is a second type parameter that is constrained to be a pointer to the first:",
    fence(`type Setter[T any] interface {
	*T
	Set(string) error
}

func ParseAll[T any, PT Setter[T]](in []string) ([]T, error)

ParseAll[Port](...) // PT is inferred as *Port`),
    "`PT(&out[i])` converts a `*T` to `PT`, which is allowed because `PT`'s type set is exactly `{*T}` (with the methods). Inference fills in `PT` from the constraint, so callers only write `ParseAll[Port]`.",
    "### gc implementation detail",
    "Method calls on type-parameter values are compiled per GC shape; for shared shapes (all pointer types share one), the method is found through the dictionary, which is an indirect call similar to an interface call. If a hot loop calls constraint methods on pointer types, a benchmark may show a difference from hand-written code.",
  ),
  deepDive: md(
    "### Constraint or plain interface?",
    "`func TotalArea[S Shape](shapes []S)` and `func TotalArea(shapes []Shape)` look similar but differ. The generic one accepts a `[]Square` directly (one element type per call, no interface boxing). The interface one needs a `[]Shape`, which can mix squares and circles but forces callers to build that slice. Choose by what callers have and whether mixing types is needed.",
    "### A self-referential generic type (Go 1.26)",
    fence(`type Adder[A Adder[A]] interface {
	Add(A) A
}

func SumAll[A Adder[A]](zero A, xs ...A) A {
	acc := zero
	for _, x := range xs {
		acc = acc.Add(x)
	}
	return acc
}

type Vec struct{ X, Y int }

func (v Vec) Add(o Vec) Vec { return Vec{v.X + o.X, v.Y + o.Y} }

// SumAll(Vec{}, Vec{1, 2}, Vec{3, 4}) == Vec{4, 6}`),
    "### Keep constraints small",
    "Like interfaces, constraints are best when they ask for exactly what the body uses. A constraint with five methods excludes types that would have worked with the two the function actually calls.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"strconv"
)

// A method-only constraint: any type with Area.
type Shape interface {
	Area() float64
}

func TotalArea[S Shape](shapes []S) float64 {
	total := 0.0
	for _, s := range shapes {
		total += s.Area()
	}
	return total
}

type Square struct{ Side float64 }

func (q Square) Area() float64 { return q.Side * q.Side }

// Type terms and a method: float64-based types that know their symbol.
type Unit interface {
	~float64
	Symbol() string
}

func Format[U Unit](v U) string {
	return strconv.FormatFloat(float64(v), 'f', 1, 64) + v.Symbol()
}

type Celsius float64

func (Celsius) Symbol() string { return "°C" }

// A constraint that mentions the type parameter.
type Lesser[T any] interface {
	Less(T) bool
}

func Min[T Lesser[T]](xs ...T) T {
	m := xs[0]
	for _, x := range xs[1:] {
		if x.Less(m) {
			m = x
		}
	}
	return m
}

type Version struct{ Major, Minor int }

func (v Version) Less(o Version) bool {
	if v.Major != o.Major {
		return v.Major < o.Major
	}
	return v.Minor < o.Minor
}

// The pointer-method pattern.
type Setter[T any] interface {
	*T
	Set(string) error
}

func ParseAll[T any, PT Setter[T]](inputs []string) ([]T, error) {
	out := make([]T, len(inputs))
	for i, s := range inputs {
		if err := PT(&out[i]).Set(s); err != nil {
			return nil, err
		}
	}
	return out, nil
}

type Port int

func (p *Port) Set(s string) error {
	n, err := strconv.Atoi(s)
	if err != nil {
		return err
	}
	*p = Port(n)
	return nil
}

func main() {
	fmt.Println(TotalArea([]Square{{2}, {3}}))
	fmt.Println(Format(Celsius(21.46)))
	fmt.Println(Min(Version{1, 22}, Version{1, 9}, Version{2, 0}))

	ports, err := ParseAll[Port]([]string{"80", "443"})
	fmt.Println(ports, err)
	_, err = ParseAll[Port]([]string{"x"})
	fmt.Println(err)
}`,
    expectedOutput: `13
21.5°C
{1 9}
[80 443] <nil>
strconv.Atoi: parsing "x": invalid syntax`,
  },
  walkthrough: [
    { lines: [8, 23], text: "`Shape` is an ordinary interface used as a constraint. `TotalArea` receives a `[]Square` (not a `[]Shape`) and calls `Area` on each element directly: 4 + 9 = 13." },
    { lines: [25, 33], text: "`Unit` intersects a type term with a method. The body uses both: `float64(v)` is a valid conversion for every type in `~float64`, and `v.Symbol()` is guaranteed by the method element." },
    { lines: [35, 37], text: "`Celsius` is in `Unit`'s type set: underlying type `float64`, and it has `Symbol`. `21.46` formats as `21.5°C`." },
    { lines: [39, 52], text: "`Lesser[T]` is a generic interface; `Min[T Lesser[T]]` requires `T` to have a `Less` method that takes another `T`. This expresses \"comparable with itself\" without operators." },
    { lines: [54, 61], text: "`Version.Less` compares major then minor, so `{1 9}` is the minimum: 1.9 < 1.22 < 2.0, which a string comparison would get wrong." },
    { lines: [63, 77], text: "The pointer-method pattern. `PT` must be exactly `*T` and have `Set`. `PT(&out[i])` turns the address of a slice element into a `PT`, so `Set` writes into the slice." },
    { lines: [79, 88], text: "`Set` has a pointer receiver, as it must to modify the `Port`. A plain `interface{ Set(string) error }` constraint would therefore reject `Port`." },
    { lines: [91, 98], text: "The first three lines print 13, `21.5°C` and `{1 9}`. Then callers write only `ParseAll[Port]`: `PT = *Port` is inferred from the constraint. The second call shows the error from `strconv.Atoi` passed through." },
  ],
  mistakes: [
    {
      title: 'A method constraint with pointer-receiver methods',
      wrong: `type Shape interface{ Area() float64 }

type Circle struct{ R float64 }

func (c *Circle) Area() float64 { return 3 * c.R * c.R }

TotalArea([]Circle{{1}})`,
      right: `TotalArea([]*Circle{{R: 1}})`,
      explanation: md(
        "Constraint satisfaction uses method sets, so the same pointer-receiver rule as for interfaces applies:",
        fence(`./main.go:47:23: in call to TotalArea, S (type Circle) does not satisfy Shape (method Area has pointer receiver)`, 'text'),
      ),
    },
    {
      title: 'Instantiating with the pointer type, then using the zero value',
      wrong: `type Setter interface{ Set(string) error }

func Parse[T Setter](s string) (T, error) {
	var v T
	err := v.Set(s) // v is a nil *Port
	return v, err
}

p, err := Parse[*Port]("80")`,
      right: `type Setter[T any] interface {
	*T
	Set(string) error
}

func Parse[T any, PT Setter[T]](s string) (T, error) {
	var v T
	err := PT(&v).Set(s)
	return v, err
}

p, err := Parse[Port]("80")`,
      explanation: md(
        "`Parse[Port]` is rejected (`Port does not satisfy Setter (method Set has pointer receiver)`), and `Parse[*Port]` compiles but `var v T` is a nil pointer, so `Set` crashes:",
        fence(`panic: runtime error: invalid memory address or nil pointer dereference`, 'text'),
        "The pointer-method pattern lets you allocate a `T` and call methods through its `*T`.",
      ),
    },
    {
      title: 'A type that has the terms but not the methods',
      wrong: `type Kelvin float64

Format(Kelvin(3))
Format(2.5)`,
      right: `func (Kelvin) Symbol() string { return "K" }

Format(Kelvin(3))`,
      explanation: md(
        "Both parts of the intersection must hold. The compiler says which element failed:",
        fence(`./main.go:15:20: in call to Format, U (type Kelvin) does not satisfy Unit (missing method Symbol)
./main.go:16:20: float64 does not satisfy Unit (missing method Symbol)`, 'text'),
      ),
    },
  ],
  bestPractices: [
    "Ask only for what the body uses: one or two methods, plus type terms only if you need operators or conversions.",
    "Use `T Lesser[T]`-style constraints when a method must take or return the same type; prefer `cmp.Ordered` when operators suffice.",
    "Reach for the pointer-method pattern (`PT interface{ *T; M() }`) when the methods you need have pointer receivers and you must create values of `T`.",
    "Read constraint errors as type-set statements: \"missing method X\", \"has pointer receiver\", \"possibly missing ~\" each point to one element of the constraint.",
    "If a constraint has only methods and you never need the concrete type back, consider a plain interface parameter instead.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'Predict the output.',
      code: `package main

import "fmt"

type Labeled interface {
	~int | ~string
	Label() string
}

func Show[L Labeled](xs ...L) {
	for _, x := range xs {
		fmt.Printf("%v:%s ", x, x.Label())
	}
	fmt.Println()
}

type Level int

func (l Level) Label() string {
	if l > 2 {
		return "high"
	}
	return "low"
}

func main() {
	Show(Level(1), Level(3))
}`,
      answer: `1:low 3:high`,
      explanation: "`Level` has underlying type `int` and a `Label` method, so it satisfies `Labeled`. `%v` prints the int value, and `Label` is called directly on each `Level`.",
    },
    {
      kind: 'mcq',
      prompt: '`Set(string) error` has a pointer receiver on `*Port`. Which constraint lets you call `ParseOne[Port](\"80\")` and get a `Port` back?',
      options: [
        '`[T interface{ Set(string) error }]`',
        '`[T any, PT interface{ *T; Set(string) error }]`',
        '`[T ~int]`',
        '`[T comparable]`',
      ],
      answer: 1,
      explanation: "The second parameter `PT` is constrained to `*T` with the method, so the function can declare a `T`, take its address, convert to `PT` and call `Set`. `PT` is inferred from the constraint.",
    },
    {
      kind: 'findbug',
      prompt: 'Which call fails to compile?',
      code: `package main

import "fmt"

type Lesser[T any] interface {
	Less(T) bool
}

func Min[T Lesser[T]](a, b T) T {
	if b.Less(a) {
		return b
	}
	return a
}

type Age int

func (a Age) Less(b Age) bool { return a < b }

func main() {
	fmt.Println(Min(Age(30), Age(20)))
	fmt.Println(Min(30, 20))
}`,
      bugLines: [22],
      explanation: "The untyped constants infer `T = int`, and `int` has no `Less` method, so `int does not satisfy Lesser[int] (missing method Less)`. Line 21 is fine.",
    },
    {
      kind: 'mcq',
      prompt: 'What did Go 1.26 change about constraints?',
      options: [
        'It added the comparable constraint',
        'A generic type may now refer to itself in its own type parameter list, e.g. `type Adder[A Adder[A]] interface{ Add(A) A }`',
        'Interfaces with type terms can now be used as ordinary variable types',
        'Methods may declare type parameters',
      ],
      answer: 1,
      explanation: "Go 1.26 lifted the self-reference restriction. `comparable` dates from 1.18, type-term interfaces are still constraint-only, and generic methods arrived in Go 1.27.",
    },
  ],
  exercises: [
    {
      id: 'l3-constraints-custom-ex1',
      title: 'A Quantity constraint with ~ terms and a method',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Declare a constraint and use it:",
        fence(`// Quantity: any type whose underlying type is int or float64,
// and which has a method Unit() string.
type Quantity interface { ... }

// Total sums xs and formats it as "<sum> <unit>", using %v for the sum.
// For an empty slice it uses the zero value: e.g. "0 km".
func Total[Q Quantity](xs []Q) string`),
        "With `type Km float64` (unit `\"km\"`) and `type Steps int` (unit `\"steps\"`), `Total([]Km{1.5, 2})` is `\"3.5 km\"` and `Total([]Steps{100, 250})` is `\"350 steps\"`. The tests use their own defined types, so the constraint must use `~` terms.",
      ),
      starter: `package main

import "fmt"

// TODO: add the type terms ~int | ~float64 to this constraint.
type Quantity interface {
	Unit() string
}

// Total sums xs and formats the result as "<sum> <unit>".
func Total[Q Quantity](xs []Q) string {
	// TODO
	return ""
}

type Km float64

func (Km) Unit() string { return "km" }

type Steps int

func (Steps) Unit() string { return "steps" }

func main() {
	fmt.Println(Total([]Km{1.5, 2}))
	fmt.Println(Total([]Steps{100, 250}))
}`,
      solution: `package main

import "fmt"

// Quantity is any int- or float64-based type with a unit.
type Quantity interface {
	~int | ~float64
	Unit() string
}

// Total sums xs and formats the result as "<sum> <unit>".
func Total[Q Quantity](xs []Q) string {
	var sum Q
	for _, x := range xs {
		sum += x
	}
	return fmt.Sprintf("%v %s", sum, sum.Unit())
}

type Km float64

func (Km) Unit() string { return "km" }

type Steps int

func (Steps) Unit() string { return "steps" }

func main() {
	fmt.Println(Total([]Km{1.5, 2}))
	fmt.Println(Total([]Steps{100, 250}))
}`,
      hints: [
        "Put the union on its own line inside the interface, above the method: `~int | ~float64`.",
        "With the type terms in place, `sum += x` compiles. Start from `var sum Q`.",
        "Call `Unit()` on `sum` itself, so it also works for an empty slice: `fmt.Sprintf(\"%v %s\", sum, sum.Unit())`.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import "testing"

type Litres float64

func (Litres) Unit() string { return "L" }

type Pages int

func (Pages) Unit() string { return "pages" }

func TestTotal(t *testing.T) {
	cases := []struct {
		got, want string
	}{
		{Total([]Km{1.5, 2}), "3.5 km"},
		{Total([]Steps{100, 250}), "350 steps"},
		{Total([]Litres{0.25, 0.5, 1}), "1.75 L"},
		{Total([]Pages{12}), "12 pages"},
		{Total([]Pages{}), "0 pages"},
		{Total[Km](nil), "0 km"},
	}
	for i, c := range cases {
		if c.got != c.want {
			t.Errorf("case %d: got %q, want %q", i, c.got, c.want)
		}
	}
}`,
      },
      expectedOutputDescription: '`TestTotal` passes; `main` prints `3.5 km` and `350 steps`.',
    },
  ],
  summary: [
    'Custom constraints are interfaces you declare; they can list methods, type terms, or both (intersection).',
    'Method elements follow method-set rules: pointer-receiver methods are satisfied only by pointer types.',
    'Constraints can mention the type parameter, as in Min[T Lesser[T]]; since Go 1.26 a generic type may also refer to itself in its type parameter list.',
    'The pointer-method pattern [T any, PT interface{ *T; M() }] lets you create a T and call pointer methods on it.',
    'Constraint errors name the failing element: missing method, pointer receiver, or missing ~.',
  ],
  furtherReading: [
    { title: 'Language spec: Interface types', url: 'https://go.dev/ref/spec#Interface_types', kind: 'spec' },
    { title: 'Go 1.26 release notes (self-referential type parameter lists)', url: 'https://go.dev/doc/go1.26', kind: 'official' },
    { title: 'Type Parameters Proposal (see the "Pointer method example" section)', url: 'https://go.googlesource.com/proposal/+/refs/heads/master/design/43651-type-parameters.md', kind: 'official' },
    { title: 'Go blog: An Introduction To Generics', url: 'https://go.dev/blog/intro-generics', kind: 'blog' },
  ],
  glossary: ['type-constraint', 'method-set', 'pointer-receiver', 'underlying-type', 'type-parameter', 'interface', 'pointer-method-pattern', 'tilde-term'],
  thinking: {
    model:
      'A custom constraint is an **intersection**: a type argument must satisfy every line, so methods and type terms together narrow the set to "types with this shape *and* this behaviour". Method elements follow ordinary method-set rules, so pointer receivers decide whether `T` or `*T` qualifies.',
    questions: [
      'What must a type argument be able to do (methods) and what must it look like (type terms)?',
      'Are the methods I need declared on `T` or on `*T`?',
      'Does the constraint need to mention `T` itself, as in `Lesser[T]`?',
      'Will the function create new `T` values and then call pointer methods on them?',
      'When a call fails to compile, which element of the constraint rejected it?',
    ],
    approach: [
      'Write down the operations the body uses, then group them into methods and type terms.',
      'Declare a named constraint interface for anything reused; keep one-off constraints inline.',
      'If methods have pointer receivers and the function makes its own `T`, use the pattern `[T any, PT interface{ *T; M() }]`.',
      'Instantiate it in a test with both a value type and a defined type to check the method set and `~` terms.',
      'Read constraint errors literally: missing method, pointer receiver, or missing `~`.',
    ],
    rulesOfThumb: [
      'Pointer-receiver methods are in the method set of `*T` only; a value type will not satisfy that constraint.',
      'If you pass `*T` as the type argument, `var zero T` is a nil pointer; that is a common source of panics.',
      'Prefer an ordinary interface parameter when the body only calls methods and never needs to return `T`.',
    ],
    misconceptions: [
      {
        myth: 'A constraint with methods is just a normal interface, so a value type with pointer methods satisfies it.',
        reality: 'Normal method-set rules apply: only `*T` has pointer-receiver methods, so `T` itself does not satisfy the constraint.',
      },
    ],
    models: ['invariants-first', 'small-interfaces', 'run-it-in-your-head'],
  },
}
