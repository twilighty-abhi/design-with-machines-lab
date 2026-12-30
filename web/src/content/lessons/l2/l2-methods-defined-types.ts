import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md.ts'

const traceCode = `package main

import "fmt"

type IDs []int

func (ids *IDs) Add(id int) {
	*ids = append(*ids, id)
}

func (ids IDs) Len() int {
	return len(ids)
}

func main() {
	var ids IDs
	ids.Add(4)
	ids.Add(9)
	fmt.Println(ids, ids.Len())
}`

const IDS = '0xc000010018'

export const lesson: Lesson = {
  id: 'l2-methods-defined-types',
  moduleId: 'l2-m13-methods',
  title: 'Methods on any defined type',
  minutes: 12,
  glossary: ['defined-type', 'method', 'underlying-type', 'stringer', 'time-duration'],
  objectives: [
    'Declare methods on defined non-struct types such as `type Celsius float64` and `type IDs []int`',
    'Explain why methods can only be declared on types from the same package',
    'Implement `String() string` so `fmt` prints your type nicely, and avoid the recursion trap',
    'Distinguish a type definition (new type, no methods inherited) from a type alias',
  ],
  skills: ['fundamentals', 'interfaces'],
  intro: md(
    "In Go, methods are not a feature of structs. You can attach methods to **any defined type** declared in your package: `type Celsius float64`, `type IDs []int`, `type Tags map[string]bool`, even `type HandlerFunc func(...)`. The receiver is just a value of that type.",
    "This lets you give domain meaning to plain data. A `Celsius` is still a float64 underneath (same memory, same arithmetic), but it is a **different type**: you can't accidentally add a Fahrenheit reading to it, and it can carry methods like `Fahrenheit()` and `String()`. The standard library does this everywhere: `time.Duration` is an `int64` with methods, `sort.IntSlice` is a `[]int` with methods, and `http.HandlerFunc` is a function type with a `ServeHTTP` method.",
  ),
  analogy: md(
    "A defined type is a labelled container. A bottle of water and a bottle labelled \"Distilled, lab use only\" hold the same liquid, but the label changes what you're allowed to do with it and comes with its own instructions (methods). You can only put labels on bottles in **your own lab** (package): you can't walk into someone else's lab and add instructions to their bottles, but you can pour their water into a bottle you label yourself.",
  ),
  visual: {
    spec: {
      kind: 'exec',
      props: {
        title: 'Methods on a slice type: value vs pointer receiver',
        code: traceCode,
        steps: [
          {
            line: 16,
            note: '`ids` is a nil `IDs`: a slice header with no backing array. `IDs` has the same layout as `[]int`; only the type differs.',
            frames: [{ func: 'main', vars: [{ name: 'ids', type: 'IDs', value: '[] (nil)', addr: IDS, changed: true }] }],
          },
          {
            line: 7,
            note: '`ids.Add(4)`: `Add` has a pointer receiver and `ids` is addressable, so Go calls `(&ids).Add(4)`. The receiver points at `main`\'s variable.',
            frames: [
              { func: 'main', vars: [{ name: 'ids', type: 'IDs', value: '[] (nil)', addr: IDS }] },
              { func: '(*IDs).Add', vars: [{ name: 'ids', type: '*IDs', value: IDS, pointsTo: IDS, changed: true }, { name: 'id', type: 'int', value: '4', changed: true }] },
            ],
          },
          {
            line: 8,
            note: '`append` allocates a backing array (len 1, cap 1) and `*ids = ...` stores the new header **into the caller\'s variable**.',
            frames: [
              { func: 'main', vars: [{ name: 'ids', type: 'IDs', value: '[4] len=1 cap=1', addr: IDS, pointsTo: 'arr1', changed: true }] },
              { func: '(*IDs).Add', vars: [{ name: 'ids', type: '*IDs', value: IDS, pointsTo: IDS }, { name: 'id', type: 'int', value: '4' }] },
            ],
            heap: [{ id: 'arr1', label: '[1]int (backing array)', fields: [{ name: '[0]', type: 'int', value: '4', changed: true }] }],
          },
          {
            line: 8,
            note: '`ids.Add(9)` (line 18): the array is full, so `append` allocates a bigger one (cap 2), copies 4, adds 9, and again writes the header back through the pointer. The old array is now garbage.',
            frames: [
              { func: 'main', vars: [{ name: 'ids', type: 'IDs', value: '[4 9] len=2 cap=2', addr: IDS, pointsTo: 'arr2', changed: true }] },
              { func: '(*IDs).Add', vars: [{ name: 'ids', type: '*IDs', value: IDS, pointsTo: IDS }, { name: 'id', type: 'int', value: '9', changed: true }] },
            ],
            heap: [
              { id: 'arr1', label: '[1]int (old backing array)', fields: [{ name: '[0]', type: 'int', value: '4' }], reachable: false },
              { id: 'arr2', label: '[2]int (backing array)', fields: [{ name: '[0]', type: 'int', value: '4' }, { name: '[1]', type: 'int', value: '9', changed: true }] },
            ],
          },
          {
            line: 12,
            note: '`ids.Len()` has a value receiver: it gets a **copy of the slice header** (pointer, len, cap), not a copy of the elements. Reading is all it needs.',
            frames: [
              { func: 'main', vars: [{ name: 'ids', type: 'IDs', value: '[4 9] len=2 cap=2', addr: IDS, pointsTo: 'arr2' }] },
              { func: 'IDs.Len', vars: [{ name: 'ids', type: 'IDs', value: '[4 9] len=2 cap=2', pointsTo: 'arr2', changed: true }] },
            ],
            heap: [{ id: 'arr2', label: '[2]int (backing array)', fields: [{ name: '[0]', type: 'int', value: '4' }, { name: '[1]', type: 'int', value: '9' }] }],
          },
          {
            line: 19,
            note: 'Prints the slice and its length.',
            frames: [{ func: 'main', vars: [{ name: 'ids', type: 'IDs', value: '[4 9] len=2 cap=2', addr: IDS, pointsTo: 'arr2' }] }],
            heap: [{ id: 'arr2', label: '[2]int (backing array)', fields: [{ name: '[0]', type: 'int', value: '4' }, { name: '[1]', type: 'int', value: '9' }] }],
            output: '[4 9] 2\n',
          },
        ],
      },
    },
    caption: md(
      "A method on a slice type that **grows** the slice needs a pointer receiver, because `append` may return a new header that must reach the caller. A method that only reads can take a value receiver: copying a slice header is cheap and still shares the elements. Addresses are illustrative; the capacities (1, then 2) are what gc 1.27 produces for this program, but growth amounts are a runtime detail.",
    ),
  },
  internals: md(
    "### Spec guarantees",
    "- `type Celsius float64` is a **type definition**: it creates a new, distinct named type whose *underlying type* is `float64`. Values convert explicitly (`Celsius(f)`, `float64(c)`), and mixing them in arithmetic is a compile error.\n- A defined type gets **no methods** from the type it was defined from. `type Timeout time.Duration` has none of `Duration`'s methods (struct types do keep promoted methods of their embedded fields, covered later).\n- A method's receiver base type must be a defined type declared **in the same package** as the method. It can't be a pointer type or interface type itself (`*T` as a receiver is fine; `type P *int` cannot have methods).\n- `type Wait = time.Duration` is an **alias**: just another name for the same type. It has all of `Duration`'s methods, and you can't declare new methods on it from another package because it *is* `time.Duration`.",
    "### gc implementation detail",
    "A defined type has exactly the same memory layout as its underlying type: a `Celsius` is 8 bytes like a `float64`, and an `IDs` is a 3-word slice header. Conversions between them are free at run time. Methods compile to ordinary functions (`main.Celsius.String`) that take the receiver as their first argument, so a method on a `float64`-based type costs the same as a function call.",
    "### How fmt finds String()",
    "`fmt` checks at run time whether an operand implements `fmt.Stringer` (`String() string`). If it does and the verb is one that formats strings (`%v`, `%s`, `%q`, `%x`, `%X`, and plain `Println`), it calls `String()`. For `%d` or `%.2f` it formats the underlying value directly, which is why `fmt.Printf(\"%.3f\", c)` prints `21.500` rather than `21.5°C`.",
  ),
  deepDive: md(
    "### Function types with methods",
    "The classic example is `net/http`:",
    fence(`type HandlerFunc func(ResponseWriter, *Request)

// ServeHTTP calls f(w, r).
func (f HandlerFunc) ServeHTTP(w ResponseWriter, r *Request) {
	f(w, r)
}`),
    "Because `HandlerFunc` has a `ServeHTTP` method, any ordinary function with the right signature can be converted to `HandlerFunc` and used wherever an `http.Handler` interface is expected. You'll use this pattern for adapters, middleware and strategy objects.",
    "### Map and slice receivers",
    "A map type's methods can modify entries with a value receiver (the map value is a reference to the hash table). A slice type's value-receiver methods can modify **existing elements** in place, but anything that changes length or capacity (`append`, re-slicing) must use a pointer receiver or return the new slice.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"slices"
)

type Celsius float64

func (c Celsius) Fahrenheit() float64 {
	return float64(c)*9/5 + 32
}

func (c Celsius) String() string {
	return fmt.Sprintf("%.1f°C", float64(c))
}

type IDs []int

func (ids IDs) Contains(id int) bool {
	return slices.Contains(ids, id)
}

func (ids *IDs) Add(id int) {
	if !ids.Contains(id) {
		*ids = append(*ids, id)
	}
}

type Tags map[string]bool

func (t Tags) Add(tag string) {
	t[tag] = true
}

func main() {
	c := Celsius(21.5)
	fmt.Println(c.Fahrenheit())
	fmt.Println(c)
	fmt.Printf("%v | %.3f\\n", c, c)

	var ids IDs
	ids.Add(3)
	ids.Add(7)
	ids.Add(3)
	fmt.Println(ids, len(ids), ids.Contains(7))

	t := Tags{}
	t.Add("go")
	fmt.Println(len(t), t["go"])
}`,
    expectedOutput: `70.7
21.5°C
21.5°C | 21.500
[3 7] 2 true
1 true`,
  },
  walkthrough: [
    { lines: [8, 16], text: "`Celsius` is a new type with underlying type `float64`. Its methods convert back with `float64(c)` to do arithmetic and formatting. Converting inside `String()` matters: see the recursion mistake below." },
    { lines: [18, 28], text: "`IDs` is a slice type. `Contains` only reads, so a value receiver is fine. `Add` may grow the slice, so it takes `*IDs` and assigns through the pointer. Inside `Add`, `ids.Contains(id)` works on a pointer because Go dereferences automatically." },
    { lines: [30, 34], text: "`Tags` is a map type. A value receiver is enough to insert entries, because a map value refers to the same underlying hash table." },
    { lines: [37, 40], text: "`c.Fahrenheit()` gives 70.7. `Println(c)` and `%v` call `String()`, but `%.3f` formats the underlying float64 directly: `21.500`." },
    { lines: [42, 46], text: "`ids` is an addressable variable, so `ids.Add(3)` becomes `(&ids).Add(3)`. The duplicate 3 is skipped: `[3 7] 2 true`. `len` works because the underlying type is a slice." },
    { lines: [48, 50], text: "The map method inserted one key: `1 true`." },
  ],
  mistakes: [
    {
      title: 'Adding methods to a type from another package (or a built-in)',
      wrong: `func (d time.Duration) Doubled() time.Duration {
	return d * 2
}`,
      right: `type Timeout time.Duration

func (t Timeout) Doubled() Timeout {
	return t * 2
}`,
      explanation: md(
        "Methods can only be declared in the package that defines the type, so no two packages can fight over `Duration`'s method set:",
        fence(`./main.go:8:9: cannot define new methods on non-local type time.Duration`, 'text'),
        "Built-ins are the same (`cannot define new methods on non-local type int`). Define your own type instead, or write a plain function.",
      ),
    },
    {
      title: 'Calling fmt with the receiver inside String()',
      wrong: `func (c Celsius) String() string {
	return fmt.Sprintf("%v°C", c)
}`,
      right: `func (c Celsius) String() string {
	return fmt.Sprintf("%v°C", float64(c))
}`,
      explanation: md(
        "`%v` on `c` calls `c.String()`, which calls `Sprintf`, which calls `c.String()`... until the stack overflows (`fatal error: stack overflow`). `go vet` catches it:",
        fence(`main.go:8:22: fmt.Sprintf format %v with arg c causes recursive (play.Celsius).String method call`, 'text'),
        "Convert to the underlying type first so `fmt` no longer sees the method.",
      ),
    },
    {
      title: 'Expecting a defined type to keep the original\'s methods',
      wrong: `type Timeout time.Duration

t := Timeout(1500 * time.Millisecond)
fmt.Println(t)             // 1500000000
fmt.Println(t.Seconds())   // compile error`,
      right: `t := Timeout(1500 * time.Millisecond)
fmt.Println(time.Duration(t)) // 1.5s

// or, if you only want another name:
type Wait = time.Duration`,
      explanation: md(
        "A type definition copies the **representation**, not the methods. `Timeout` has no `String` (so it prints as a plain integer) and no `Seconds`:",
        fence(`t.Seconds undefined (type Timeout has no field or method Seconds)`, 'text'),
        "Convert back to `time.Duration` to use its methods, or use an alias when you don't need a distinct type.",
      ),
    },
  ],
  bestPractices: [
    "Give domain values their own types (`type UserID int64`, `type Celsius float64`) when mixing them up would be a bug; the compiler then catches it.",
    "Implement `String() string` for types that appear in logs and errors, and convert to the underlying type inside it.",
    "Use a pointer receiver for slice-type methods that `append` or re-slice; value receivers are fine for read-only methods and for map types.",
    "If you can't add a method to someone else's type, write a function or define a local type; don't reach for an alias, which can't take new methods either.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: '`Timeout` is defined from `time.Duration`; `Wait` is an alias. What is printed?',
      code: `package main

import (
	"fmt"
	"time"
)

type Timeout time.Duration

type Wait = time.Duration

func main() {
	d := 1500 * time.Millisecond
	fmt.Println(d)
	fmt.Println(Timeout(d))
	fmt.Println(Wait(d))
	fmt.Println(time.Duration(Timeout(d)))
}`,
      answer: `1.5s
1500000000
1.5s
1.5s`,
      explanation: "`Timeout` is a new type with no methods, so `fmt` prints the underlying int64 (nanoseconds). `Wait` is just another name for `time.Duration`, so its `String()` method is used. Converting back to `time.Duration` restores the method.",
    },
    {
      kind: 'mcq',
      prompt: 'Which declaration compiles in `package main`?',
      options: [
        '`func (s string) Shout() string { ... }`',
        '`func (b *bytes.Buffer) Reset2() { ... }`',
        '`type Name string` then `func (n Name) Shout() string { ... }`',
        '`type Wait = time.Duration` then `func (w Wait) Half() Wait { ... }`',
      ],
      answer: 2,
      explanation: "Only `Name` is a type defined in this package. `string`, `bytes.Buffer` and `time.Duration` (via the alias `Wait`) are all non-local, so the compiler reports `cannot define new methods on non-local type`.",
    },
    {
      kind: 'findbug',
      prompt: 'Printing a `Point` crashes with a stack overflow. Click the line responsible.',
      code: `type Point struct{ X, Y int }

func (p Point) String() string {
	return fmt.Sprintf("Point%v", p)
}

func main() {
	fmt.Println(Point{1, 2})
}`,
      bugLines: [4],
      explanation: "`%v` with `p` calls `p.String()` again, forever. Format the fields instead: `fmt.Sprintf(\"(%d, %d)\", p.X, p.Y)`. `go vet` flags this as a recursive String method call.",
    },
    {
      kind: 'mcq',
      prompt: '`type Celsius float64` has a `String()` method returning `"21.5°C"`. What does `fmt.Printf("%.2f", Celsius(21.5))` print?',
      options: ['`21.5°C`', '`21.50`', '`%!f(main.Celsius=21.5°C)`', 'It does not compile'],
      answer: 1,
      explanation: "`fmt` only calls `String()` for string-like verbs (`%v`, `%s`, `%q`, `%x`, `%X`). With `%f` it formats the underlying float64, so you get `21.50`.",
    },
  ],
  exercises: [
    {
      id: 'l2-methods-defined-types-ex1',
      title: 'A Money type that prints itself',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Money is stored as an integer number of cents to avoid floating-point rounding: `type Money int64`.",
        "Implement `func (m Money) String() string` so that:",
        "- `Money(1234)` prints `$12.34`\n- `Money(5)` prints `$0.05`\n- `Money(-250)` prints `-$2.50`",
        "Because it implements `fmt.Stringer`, `fmt.Println(m)` and `fmt.Sprint(m)` must use it too.",
      ),
      starter: `package main

import "fmt"

type Money int64

// String formats cents as dollars, e.g. Money(1234) -> "$12.34".
func (m Money) String() string {
	// TODO
	return ""
}

func main() {
	fmt.Println(Money(1234), Money(5), Money(-250))
}`,
      solution: `package main

import "fmt"

type Money int64

// String formats cents as dollars, e.g. Money(1234) -> "$12.34".
func (m Money) String() string {
	sign := ""
	if m < 0 {
		sign = "-"
		m = -m
	}
	return fmt.Sprintf("%s$%d.%02d", sign, int64(m)/100, int64(m)%100)
}

func main() {
	fmt.Println(Money(1234), Money(5), Money(-250))
}`,
      hints: [
        "Split the value into dollars (`m / 100`) and cents (`m % 100`). `%02d` pads the cents to two digits.",
        "Handle the sign first: remember whether `m` is negative, then work with `-m`.",
        "Convert to `int64` before passing it to `Sprintf` with `%d`; that keeps the formatting obvious and avoids any chance of calling `String()` recursively.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"fmt"
	"testing"
)

func TestMoneyString(t *testing.T) {
	cases := []struct {
		m    Money
		want string
	}{
		{1234, "$12.34"},
		{5, "$0.05"},
		{0, "$0.00"},
		{100, "$1.00"},
		{-250, "-$2.50"},
		{-7, "-$0.07"},
	}
	for _, c := range cases {
		if got := c.m.String(); got != c.want {
			t.Errorf("Money(%d).String() = %q, want %q", int64(c.m), got, c.want)
		}
	}
	if got := fmt.Sprint(Money(99)); got != "$0.99" {
		t.Errorf("fmt.Sprint(Money(99)) = %q, want %q", got, "$0.99")
	}
}`,
      },
      expectedOutputDescription: '`TestMoneyString` passes.',
    },
  ],
  summary: [
    'Any defined type in your package can have methods: numbers, strings, slices, maps and function types, not just structs.',
    'A type definition creates a distinct type with the same representation and no inherited methods; an alias is the same type under another name.',
    'You can only declare methods on types defined in the same package.',
    'Implement String() string to control how fmt prints a value; convert to the underlying type inside it to avoid infinite recursion.',
    'Slice-type methods that append need a pointer receiver; map-type methods can mutate entries through a value receiver.',
  ],
  furtherReading: [
    { title: 'Language spec: Method declarations', url: 'https://go.dev/ref/spec#Method_declarations', kind: 'spec' },
    { title: 'Language spec: Type definitions', url: 'https://go.dev/ref/spec#Type_definitions', kind: 'spec' },
    { title: 'Language spec: Alias declarations', url: 'https://go.dev/ref/spec#Alias_declarations', kind: 'spec' },
    { title: 'Effective Go: Methods', url: 'https://go.dev/doc/effective_go#methods', kind: 'official' },
    { title: 'Package fmt: Stringer', url: 'https://pkg.go.dev/fmt#Stringer', kind: 'package' },
  ],
  thinking: {
    model:
      'A defined type is a new name with new rules over an old representation: same bits, different type. Use it to make the compiler enforce meaning (`Celsius` is not `Fahrenheit`, `UserID` is not `OrderID`) and to hang behaviour on plain data, not to inherit behaviour, because a defined type starts with no methods at all.',
    questions: [
      'Would mixing this value up with another of the same underlying type be a bug the compiler could catch?',
      'Is the type declared in my package, so I am allowed to add methods to it?',
      'Do I want a new type (definition) or just another name for the same type (alias)?',
      'Will `String` or another method call `fmt` on its own receiver and recurse?',
      'Does a method need to change the underlying slice header, and so need a pointer receiver?',
    ],
    approach: [
      'Spot primitives carrying domain meaning (IDs, units, money, statuses) and give each a defined type.',
      'Add methods that express the domain rules (`Fahrenheit()`, `Valid()`, `String()`).',
      'Inside `String`, convert the receiver to its underlying type before formatting.',
      'To extend a foreign type, define your own type over it, convert at the boundary, and accept that its methods are not inherited.',
      'Use an alias only for migrations and compatibility, never to add meaning.',
    ],
    rulesOfThumb: [
      'If two parameters share an underlying type and swapping them would be a bug, give them distinct types.',
      'A function type with a method that calls it (like `http.HandlerFunc`) turns a plain function into an interface implementation.',
      'Methods that append to a slice-typed receiver need `*IDs`; map-typed receivers can mutate entries by value.',
      "Don't wrap every primitive; the conversion noise is worth it only where mix-ups are plausible.",
    ],
    misconceptions: [
      {
        myth: 'Methods are only for structs.',
        reality: 'Any type defined in your package can have methods: numbers, strings, slices, maps and function types too.',
      },
      {
        myth: '`type MyTime time.Time` keeps all the methods of `time.Time`.',
        reality: 'A type definition gets the representation but none of the methods. Embedding or an alias are the ways to keep them.',
      },
    ],
    models: ['invariants-first', 'boundaries-and-contracts'],
  },
}
