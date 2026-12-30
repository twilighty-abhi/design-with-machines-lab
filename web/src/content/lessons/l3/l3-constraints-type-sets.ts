import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l3c.ts'

const traceCode = `package main

import "fmt"

type Number interface {
	~int | ~float64
}

func Double[T Number](x T) T {
	return x * 2
}

type Celsius float64

func main() {
	c := Celsius(21.5)
	d := Double(c)
	n := Double(4)
	fmt.Printf("%T %v | %T %v\\n", d, d, n, n)
}`

const debugStarter = `package main

import "fmt"

type Celsius float64

// Max returns the largest element of a non-empty slice.
func Max[T any](xs []T) T {
	m := xs[0]
	for _, x := range xs[1:] {
		if x > m {
			m = x
		}
	}
	return m
}

// Dedup returns xs without duplicates, keeping first occurrences in order.
func Dedup[T any](xs []T) []T {
	seen := map[T]bool{}
	var out []T
	for _, x := range xs {
		if !seen[x] {
			seen[x] = true
			out = append(out, x)
		}
	}
	return out
}

type Number interface {
	int | float64
}

// Sum adds up xs.
func Sum[T Number](xs []T) T {
	var total T
	for _, x := range xs {
		total += x
	}
	return total
}

func main() {
	temps := []Celsius{21.5, 25, 19}
	fmt.Println(Max(temps), Sum(temps))
	fmt.Println(Dedup([]string{"a", "b", "a"}))
}`

export const lesson: Lesson = {
  id: 'l3-constraints-type-sets',
  moduleId: 'l3-m21-constraints',
  title: 'Constraints as type sets',
  minutes: 14,
  objectives: [
    'Read any constraint as a type set: the set of types that may be used as type arguments',
    'Use the predeclared constraints any and comparable, and cmp.Ordered, and know which operations each permits',
    'Write union terms (A | B) and underlying-type terms (~T), and explain why ~ matters for defined types',
    'Recognize the rules: type-term interfaces are constraint-only, unions cannot contain method interfaces, comparable can still panic for interface type arguments',
  ],
  skills: ['interfaces', 'data-structures'],
  intro: md(
    "Every constraint in Go is an interface, and since Go 1.18 every interface describes a **type set**. For a classic interface such as `fmt.Stringer`, the type set is \"every type with a `String() string` method\". Constraints can also list types directly:",
    fence(`type Number interface {
	~int | ~int64 | ~float64
}`),
    "That interface's type set is \"every type whose underlying type is `int`, `int64` or `float64`\": `int`, `time.Duration` (underlying `int64`), your own `type Celsius float64`, and so on. A type argument is allowed if it is **in** the type set, and inside the generic body you may use an operation only if **every** type in the set supports it. `+` is fine for `Number`; `<` is fine for `cmp.Ordered`; `==` needs `comparable`; nothing beyond assignment and conversion to `any` is allowed for `any`.",
    "Thinking in type sets makes constraint errors easy to read: the compiler is always telling you either \"this type isn't in the set\" or \"not every type in the set supports this operation\".",
  ),
  analogy: md(
    "A constraint is a guest list. `any` is \"everyone\". `comparable` is \"anyone who can show ID\" (supports `==`). `~float64` is \"anyone from the float64 family, whatever their surname\": `Celsius`, `Fahrenheit` and plain `float64` all get in. `float64` without the tilde lists exactly one person by name, so `Celsius` is turned away at the door even though they are related. Inside the party, the host may only plan activities every guest can do.",
  ),
  visual: {
    spec: {
      kind: 'exec',
      props: {
        title: 'A ~ term admits a defined type, and the result keeps that type',
        code: traceCode,
        steps: [
          {
            line: 16,
            note: '`Celsius` is a defined type whose **underlying type** is `float64`.',
            frames: [{ func: 'main', vars: [{ name: 'c', type: 'Celsius', value: '21.5', changed: true }] }],
          },
          {
            line: 17,
            note: "Inference picks `T = Celsius`. Is `Celsius` in `Number`'s type set? Its underlying type is `float64` and the set contains `~float64`, so yes. Without the `~`, this call would not compile.",
            frames: [{ func: 'main', vars: [{ name: 'c', type: 'Celsius', value: '21.5' }] }],
          },
          {
            line: 10,
            note: "In `Double[Celsius]`, `x * 2` is allowed because every type in the set (all int- and float64-based types) supports `*`. The untyped constant 2 becomes a `Celsius`.",
            frames: [
              { func: 'main', vars: [{ name: 'c', type: 'Celsius', value: '21.5' }] },
              { func: 'Double[Celsius]', vars: [{ name: 'x', type: 'Celsius', value: '21.5', changed: true }] },
            ],
          },
          {
            line: 18,
            note: "The result type is `T`, so `d` is a `Celsius` (43), not a `float64`. Next, `Double(4)` infers `T = int` (default type of the constant), which is in the set via `~int`.",
            frames: [{ func: 'main', vars: [
              { name: 'c', type: 'Celsius', value: '21.5' },
              { name: 'd', type: 'Celsius', value: '43', changed: true },
            ] }],
          },
          {
            line: 10,
            note: '`Double[int]`: `4 * 2` with integer multiplication.',
            frames: [
              { func: 'main', vars: [
                { name: 'c', type: 'Celsius', value: '21.5' },
                { name: 'd', type: 'Celsius', value: '43' },
              ] },
              { func: 'Double[int]', vars: [{ name: 'x', type: 'int', value: '4', changed: true }] },
            ],
          },
          {
            line: 19,
            note: 'Both results kept their own types. Prints `main.Celsius 43 | int 8`.',
            frames: [{ func: 'main', vars: [
              { name: 'c', type: 'Celsius', value: '21.5' },
              { name: 'd', type: 'Celsius', value: '43' },
              { name: 'n', type: 'int', value: '8', changed: true },
            ] }],
            output: 'main.Celsius 43 | int 8\n',
          },
        ],
      },
    },
    caption: md(
      "The constraint check happens at compile time, once per instantiation: is the type argument in the type set? The body was already checked against the whole set when `Double` was declared, so `x * 2` is known to be valid for every possible `T`.",
    ),
  },
  internals: md(
    "### Spec: type sets",
    "- An interface's elements are **methods** and **type terms**. Its type set is the intersection of the sets of all its elements.\n- A term `T` is the set `{T}`. A term `~T` is the set of all types whose underlying type is `T`; `T` must itself be an underlying type (`~int` is fine, `~Celsius` is an error).\n- A union `A | B | C` is the union of its terms' sets. A union may not contain interfaces with methods, nor `comparable`.\n- Interfaces that are not \"basic\" (they contain type terms, or are/embed `comparable`) may be used **only as constraints**, not as the type of a variable, field or parameter.",
    "### The standard constraints",
    "- `any` = `interface{}`: all types. Allows assignment, declaration, passing around, and conversion to an interface; no operators.\n- `comparable` (predeclared): types that support `==` and `!=`. Strictly comparable types (numbers, strings, pointers, channels, arrays and structs of those) always work. Since **Go 1.20**, interface types such as `any` also *satisfy* `comparable`, so `Set[any]` compiles, but comparing two interface values holding, say, slices **panics at run time**.\n- `cmp.Ordered` (Go 1.21): `~int | ~int8 | ~int16 | ~int32 | ~int64 | ~uint | ~uint8 | ~uint16 | ~uint32 | ~uint64 | ~uintptr | ~float32 | ~float64 | ~string`. Allows `<`, `<=`, `>`, `>=` and works with the built-in `min` and `max`.",
    "### Spec: which operations are allowed",
    "An operation on a value of type parameter type is allowed if it is valid for **every** type in the type set, with the same meaning. For example, with `~string | ~[]byte` you can use `len(s)` and `s[i]` (a `byte` either way), but not `append` (strings don't have it) or `s + s` (slices don't). `range` and indexing additionally require the types to share a compatible structure.",
    "### gc implementation detail",
    "Constraints are purely a compile-time concept: they produce no run-time checks. `comparable` and `==` on interface-typed arguments compile to the ordinary interface comparison, which is where the run-time panic comes from. Instantiations whose type arguments have the same underlying type and GC shape (`int` and `UserID`) typically share one compiled body.",
  ),
  deepDive: md(
    "### Satisfying vs implementing",
    "The spec separates two ideas. A type **implements** an interface if it is in the interface's type set. A type argument **satisfies** a constraint if it implements it, *or* if the constraint is (or embeds) `comparable` and the type argument is merely comparable (possibly panicking), like `any`. That loophole was added in Go 1.20 so that `map[K]V`-like generic code could be used with interface keys, as ordinary maps always could.",
    "### Empty type sets",
    "Nothing stops you writing a constraint no type satisfies:",
    fence(`type Impossible interface {
	int
	string
}

func F[T Impossible](x T) {}

F(1) // cannot satisfy Impossible (empty type set)`),
    "The declaration compiles; only instantiation fails. Linters can flag such constraints.",
    "### Inline constraints",
    "Short constraints can be written in place, and `interface{ ... }` may be omitted for a single term or union: `func Abs[T ~int | ~float64](x T) T`.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"cmp"
	"fmt"
)

type Number interface {
	~int | ~int64 | ~float64
}

func Sum[T Number](xs ...T) T {
	var total T
	for _, x := range xs {
		total += x
	}
	return total
}

func Clamp[T cmp.Ordered](v, lo, hi T) T {
	return min(max(v, lo), hi)
}

func Index[T comparable](xs []T, v T) int {
	for i, x := range xs {
		if x == v {
			return i
		}
	}
	return -1
}

type Text interface {
	~string | ~[]byte
}

func CountByte[S Text](s S, b byte) int {
	n := 0
	for i := 0; i < len(s); i++ {
		if s[i] == b {
			n++
		}
	}
	return n
}

type Celsius float64

type UserID int

func main() {
	fmt.Println(Sum(1, 2, 3))
	fmt.Println(Sum[Celsius](20.5, 1.5))
	fmt.Println(Clamp(150, 0, 100), Clamp("m", "a", "k"))
	fmt.Println(Index([]UserID{7, 9}, 9))
	fmt.Println(CountByte("banana", 'a'), CountByte([]byte("aab"), 'a'))
}`,
    expectedOutput: `6
22
100 k
1
3 2`,
  },
  walkthrough: [
    { lines: [8, 10], text: "A union of `~` terms. The type set is every type whose underlying type is `int`, `int64` or `float64`." },
    { lines: [12, 18], text: "`total += x` is legal because every type in the set has `+`. `var total T` starts at that type's zero." },
    { lines: [20, 22], text: "`cmp.Ordered` permits ordering, and the built-in `min`/`max` (Go 1.21) accept any ordered type." },
    { lines: [24, 31], text: "`comparable` permits `==`. That is all `Index` needs, so it works for numbers, strings, pointers and comparable structs." },
    { lines: [33, 45], text: "`Text` mixes a string and a slice type. Only operations both share are allowed: `len(s)` and `s[i]` (a `byte` in both cases). `append` or `+` would be rejected." },
    { lines: [47, 49], text: "Two defined types. `Celsius` is in `Number` via `~float64`; `UserID` is comparable." },
    { lines: [52, 53], text: "`Sum(1, 2, 3)` infers `int`. `Sum[Celsius](20.5, 1.5)` instantiates explicitly; the untyped constants become `Celsius` values, and the result 22 is a `Celsius`." },
    { lines: [54, 56], text: "`Clamp(150, 0, 100)` is 100; on strings, \"m\" is clamped to the upper bound \"k\". `Index` finds `UserID(9)` at 1. `CountByte` works on a `string` and on a `[]byte`." },
  ],
  mistakes: [
    {
      title: 'Forgetting ~ for defined types',
      wrong: `type Number interface{ int | float64 }

type Celsius float64

func Double[T Number](x T) T { return x * 2 }

Double(Celsius(2))`,
      right: `type Number interface{ ~int | ~float64 }`,
      explanation: md(
        "Without `~`, the set contains exactly `int` and `float64`, not types defined on them. The compiler even suggests the fix:",
        fence(`./main.go:22:20: Celsius does not satisfy Number (possibly missing ~ for float64 in Number)`, 'text'),
      ),
    },
    {
      title: 'Using a constraint interface as an ordinary type',
      wrong: `type Number interface{ ~int | ~float64 }

var n Number = 3`,
      right: `func Show[T Number](n T) { fmt.Println(n) }

Show(3)`,
      explanation: md(
        "Interfaces with type terms describe sets of types for type parameters; there are no values of type `Number`:",
        fence(`./main.go:6:8: cannot use type Number outside a type constraint: interface contains type constraints`, 'text'),
        "If you need a variable that holds \"some number\", use a type parameter or `any` plus a type switch.",
      ),
    },
    {
      title: 'Putting a method interface, or ~ on a defined type, into a union',
      wrong: `type MyInt int

type A interface{ int | fmt.Stringer }
type B interface{ ~MyInt }`,
      right: `type A interface{ ~int | ~string }
type B interface{ ~int } // MyInt's underlying type`,
      explanation: md(
        "Unions may contain only non-interface types (and interfaces without methods), and `~` needs an underlying type:",
        fence(`./main.go:7:25: cannot use fmt.Stringer in union (fmt.Stringer contains methods)
./main.go:9:19: invalid use of ~ (underlying type of MyInt is int)`, 'text'),
      ),
    },
    {
      title: 'Assuming comparable means "never panics"',
      wrong: `func Index[T comparable](xs []T, v T) int { /* uses == */ }

xs := []any{1, "a", []int{2}}
Index(xs, any([]int{2}))`,
      right: `// Use concrete, strictly comparable element types where you can,
// or compare with a function: slices.IndexFunc(xs, eq)`,
      explanation: md(
        "Since Go 1.20, `any` satisfies `comparable`, so this compiles. Comparing two interface values that hold slices panics:",
        fence(`panic: runtime error: comparing uncomparable type []int`, 'text'),
        "This is the same rule as using `any` as a map key; the constraint does not make it safer.",
      ),
    },
  ],
  bestPractices: [
    "Pick the loosest standard constraint that allows what the body does: `any` → `comparable` → `cmp.Ordered`.",
    "Write `~T` terms rather than bare `T` in numeric and string constraints, so users' defined types (`Celsius`, `UserID`, `time.Duration`) work.",
    "Keep type-term interfaces for constraints only, and name them for what they permit (`Number`, `Text`, `Ordered`).",
    "Prefer `cmp.Ordered`, `cmp.Compare` and `cmp.Less` over defining your own ordered constraint.",
    "Remember that `comparable` with interface type arguments can panic; document it or prefer concrete key types.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'Which types are in the type set of `interface{ ~string | int }`?',
      options: [
        '`string` and `int` only',
        '`string`, every type whose underlying type is `string`, and `int`',
        '`string`, `int`, and every type whose underlying type is `int`',
        'Every type with a `String() string` method',
      ],
      answer: 1,
      explanation: "`~string` covers `string` and all types defined on it (`type Name string`). The plain `int` term covers exactly `int`; `type UserID int` is not included.",
    },
    {
      kind: 'predict',
      prompt: 'Predict the output.',
      code: `package main

import (
	"cmp"
	"fmt"
	"time"
)

func Largest[T cmp.Ordered](xs ...T) T {
	m := xs[0]
	for _, x := range xs[1:] {
		m = max(m, x)
	}
	return m
}

type Grade string

func main() {
	fmt.Println(Largest(3, 9, 4))
	fmt.Println(Largest(2*time.Second, 1500*time.Millisecond))
	fmt.Println(Largest[Grade]("B", "A", "C"))
}`,
      answer: `9
2s
C`,
      explanation: "`time.Duration` is defined as `int64`, so it is in `cmp.Ordered` via `~int64`, and the result keeps its type, so `fmt` prints it with `Duration.String` as `2s`. `Grade` is in the set via `~string`; \"C\" sorts last.",
    },
    {
      kind: 'findbug',
      prompt: 'One line is rejected by the compiler. Click it.',
      code: `package main

import "fmt"

type Text interface {
	~string | ~[]byte
}

func FirstByte[S Text](s S) byte {
	return s[0]
}

func Double[S Text](s S) S {
	return s + s
}

func main() {
	fmt.Println(FirstByte("go"), Double("ab"))
}`,
      bugLines: [14],
      explanation: "Indexing works for both `~string` and `~[]byte` (it yields a `byte` either way), but `+` is not defined for slices, so it is not allowed for every type in the set.",
    },
    {
      kind: 'mcq',
      prompt: 'Since Go 1.20, does `Set[any]` (with `type Set[T comparable] map[T]struct{}`) compile?',
      options: [
        'No: any is not comparable',
        'Yes, and it can never panic',
        'Yes, but inserting an interface value holding an uncomparable type (like a slice) panics at run time',
        'Only with a GOEXPERIMENT flag',
      ],
      answer: 2,
      explanation: "Go 1.20 let interface types satisfy `comparable`, matching how ordinary maps accept interface keys. Hashing or comparing a slice held in an interface panics at run time.",
    },
  ],
  exercises: [
    {
      id: 'l3-constraints-type-sets-ex1',
      title: 'Fix three constraint errors',
      kind: 'debug',
      difficulty: 'medium',
      prompt: md(
        "This program does not compile. The compiler reports three errors:",
        fence(`./main.go:11:6: invalid operation: x > m (type parameter T cannot use operator >)
./main.go:20:14: invalid map key type T (missing comparable constraint)
./main.go:46:29: Celsius does not satisfy Number (possibly missing ~ for float64 in Number)`, 'text'),
        "Fix each by changing a **constraint**, not the function bodies: `Max` must work for any ordered type, `Dedup` for any comparable type, and `Sum` for `int`, `float64` and types defined on them, such as `Celsius`. Tests call all three with defined types.",
      ),
      starter: debugStarter,
      solution: `package main

import (
	"cmp"
	"fmt"
)

type Celsius float64

// Max returns the largest element of a non-empty slice.
func Max[T cmp.Ordered](xs []T) T {
	m := xs[0]
	for _, x := range xs[1:] {
		if x > m {
			m = x
		}
	}
	return m
}

// Dedup returns xs without duplicates, keeping first occurrences in order.
func Dedup[T comparable](xs []T) []T {
	seen := map[T]bool{}
	var out []T
	for _, x := range xs {
		if !seen[x] {
			seen[x] = true
			out = append(out, x)
		}
	}
	return out
}

type Number interface {
	~int | ~float64
}

// Sum adds up xs.
func Sum[T Number](xs []T) T {
	var total T
	for _, x := range xs {
		total += x
	}
	return total
}

func main() {
	temps := []Celsius{21.5, 25, 19}
	fmt.Println(Max(temps), Sum(temps))
	fmt.Println(Dedup([]string{"a", "b", "a"}))
}`,
      hints: [
        "`>` needs an ordered constraint: import `cmp` and use `cmp.Ordered`.",
        "Map keys need `==`: the constraint for `Dedup` is the predeclared `comparable`.",
        "`Celsius` has underlying type `float64`. Add `~` to the terms in `Number`: `~int | ~float64`.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"slices"
	"testing"
)

type Grade string
type Count int

func TestMax(t *testing.T) {
	if got := Max([]Celsius{21.5, 25, 19}); got != 25 {
		t.Fatalf("Max(Celsius) = %v, want 25", got)
	}
	if got := Max([]Grade{"B", "C", "A"}); got != "C" {
		t.Fatalf("Max(Grade) = %v, want C", got)
	}
}

func TestDedup(t *testing.T) {
	got := Dedup([]Grade{"a", "b", "a", "c", "b"})
	if !slices.Equal(got, []Grade{"a", "b", "c"}) {
		t.Fatalf("Dedup = %v, want [a b c]", got)
	}
	type pt struct{ X, Y int }
	if n := len(Dedup([]pt{{1, 2}, {1, 2}, {2, 1}})); n != 2 {
		t.Fatalf("Dedup(structs) has %d elements, want 2", n)
	}
}

func TestSum(t *testing.T) {
	if got := Sum([]Celsius{21.5, 25, 19}); got != 65.5 {
		t.Fatalf("Sum(Celsius) = %v, want 65.5", got)
	}
	if got := Sum([]Count{1, 2, 3}); got != 6 {
		t.Fatalf("Sum(Count) = %v, want 6", got)
	}
	if got := Sum([]float64{0.5, 0.25}); got != 0.75 {
		t.Fatalf("Sum(float64) = %v, want 0.75", got)
	}
}`,
      },
      expectedOutputDescription: 'The program compiles and all tests pass; `main` prints `25 65.5` and `[a b]`.',
    },
  ],
  summary: [
    'Every constraint is an interface, and every interface describes a type set.',
    'A type argument must be in the set; the body may only use operations every type in the set supports.',
    '~T means every type whose underlying type is T; without ~, defined types like Celsius are excluded.',
    'any allows everything but operators; comparable allows ==; cmp.Ordered allows < and min/max.',
    'Interfaces with type terms are constraint-only; unions cannot contain method interfaces.',
    'Since Go 1.20 interface types satisfy comparable, so == on them can still panic at run time.',
  ],
  furtherReading: [
    { title: 'Language spec: Interface types (type sets)', url: 'https://go.dev/ref/spec#Interface_types', kind: 'spec' },
    { title: 'Language spec: Satisfying a type constraint', url: 'https://go.dev/ref/spec#Satisfying_a_type_constraint', kind: 'spec' },
    { title: 'Go blog: All your comparable types', url: 'https://go.dev/blog/comparable', kind: 'blog' },
    { title: 'Package cmp (Ordered)', url: 'https://pkg.go.dev/cmp#Ordered', kind: 'package' },
  ],
  glossary: ['type-constraint', 'comparable', 'underlying-type', 'defined-type', 'any', 'type-parameter', 'type-set', 'tilde-term'],
  thinking: {
    model:
      'Read every constraint as a **set of types**. A type argument must be a member of the set, and the function body may use only the operations that **every** member supports. Making the set bigger lets more callers in; making it smaller lets the body do more.',
    questions: [
      'What is the exact set of types this constraint allows?',
      'Which operations does the body need, and does every member support them?',
      'Should defined types like `type Celsius float64` be included (`~float64`) or not (`float64`)?',
      'Is this interface meant as a constraint only, or also as an ordinary type?',
      'If I use `comparable`, could an interface type argument make `==` panic at run time?',
    ],
    approach: [
      'List the types callers will really pass, including defined types.',
      'Write the set: a predeclared constraint if one fits (`any`, `comparable`, `cmp.Ordered`), otherwise a union of `~T` terms.',
      'Check every operation in the body against the set; when the compiler objects, decide whether to shrink the set or change the body.',
      'Try a defined type as a type argument in a test to catch a missing `~`.',
    ],
    rulesOfThumb: [
      'Write `~int`, not `int`, unless you really mean to reject defined types.',
      'Reuse `cmp.Ordered` rather than writing your own numeric-plus-string union.',
      'Interfaces with type terms are constraint-only; you cannot declare a variable of that type.',
    ],
    misconceptions: [
      {
        myth: '`comparable` guarantees `==` never panics.',
        reality: 'Since Go 1.20 interface types satisfy `comparable`; comparing two interface values that hold uncomparable dynamic types (such as slices) still panics.',
      },
      {
        myth: 'A union like `int | float64` lets the body use any operation either type has.',
        reality: 'The body may only use operations common to every term in the union.',
      },
    ],
    models: ['invariants-first', 'run-it-in-your-head', 'name-the-tradeoff'],
  },
}
