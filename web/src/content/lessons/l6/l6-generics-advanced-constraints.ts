import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l6d.ts'

export const lesson: Lesson = {
  id: 'l6-generics-advanced-constraints',
  moduleId: 'l6-m25-advanced-generics',
  title: 'Advanced constraints and inference',
  minutes: 16,
  glossary: ['type-set', 'tilde-term', 'pointer-method-pattern', 'type-inference-generics'],
  objectives: [
    'Write self-referential constraints such as `Comparer[T Comparer[T]]` (Go 1.26)',
    'Use generic type aliases (Go 1.24) and know what they can and cannot do',
    'Preserve named types with the `S ~[]E` constraint pattern',
    'Predict where type inference succeeds, where it gives up, and how to order type parameters for partial instantiation',
  ],
  skills: ['interfaces', 'fundamentals'],
  intro: md(
    "Basic generics, `func Map[T, U any]` and `[T cmp.Ordered]`, cover most code. This lesson is about the next layer: constraints that describe a type **in terms of itself**, type aliases that take type parameters, and the inference rules that decide when you must spell out type arguments.",
    "Three recent releases changed this layer. **Go 1.24** fully supports *generic type aliases* (`type Set[K comparable] = map[K]struct{}`). **Go 1.25** changed no behavior but removed the notion of *core types* from the spec, replacing it with direct rules per operation. **Go 1.26** lifted the restriction that a generic type may not refer to itself in its own type parameter list, so `type Comparer[T Comparer[T]] interface{ Compare(T) int }` is now legal.",
  ),
  analogy: md(
    "A self-referential constraint is a tournament rule: \"every entrant must be able to play a match **against another entrant of the same kind**\". Chess players play chess players, and tennis players play tennis players. The rule doesn't say who wins, only that `Compare` takes an opponent of your own type. A generic alias is a nickname with a blank in it: \"a ___ set\" always means \"a map from ___ to nothing\", whatever fills the blank.",
  ),
  internals: md(
    "### Spec guarantees",
    "- **Constraints are interfaces.** An interface used as a constraint describes a *type set*: methods, union terms (`int | float64`) and approximation terms (`~int` means every type whose underlying type is `int`).\n- **Self-reference (1.26).** A generic type may refer to itself in its type parameter list, so a constraint can require `Compare(T) int` where `T` is the type being constrained. For a generic *function*, `[T interface{ Less(T) bool }]` was always allowed; the 1.26 change lets you name that constraint as a reusable generic type.\n- **Generic aliases (1.24).** `type A[P C] = T` declares an alias with type parameters. `A[int]` is **identical** to `T` with `P = int`, not a new type. You cannot declare methods on a generic alias.\n- **Inference.** Type arguments are inferred from function arguments, from constraints such as `S ~[]E` (once `S` is known, its underlying slice type determines `E`), and when a generic function is assigned to or converted to a variable of matching function type. Go 1.27 generalized that last rule to all such contexts. Results are **never** used to infer type parameters.\n- **Partial instantiation.** Type arguments are positional and only trailing ones can be omitted: `Convert[float64](7)` fixes the first parameter and infers the rest.\n- **Untyped constants.** When several untyped constants meet one type parameter, the most general kind wins (int < rune < float < complex), so `cmp.Compare(1, 2.5)` instantiates `float64` (rule since Go 1.21).",
    "### Core types are gone from the spec (1.25)",
    "Older material explains generic operations via *core types*: \"you can range over a type parameter only if its type set has a core type\". The Go 1.25 spec dropped that concept and states each operation's rule directly (for example, which type sets allow indexing, `make` or `range`). The behavior didn't change; only the wording did. If an article mentions core types, it predates 1.25.",
    "### gc implementation detail",
    "Inference happens entirely in the type checker (`go/types` and its compiler twin `types2`). It produces fully instantiated calls before any code is generated, so inference has no run-time cost.",
  ),
  deepDive: md(
    "### Why `S ~[]E` instead of `[]E`",
    "With `func Scale[E Number](s []E, c E) []E`, passing a `Celsius` (defined as `[]float64`) works, but the result is a plain `[]float64`: the named type and its methods are lost. Writing `[S ~[]E, E Number]` and returning `S` keeps `Celsius`. The standard library uses this everywhere: `slices.Clone[S ~[]E, E any](s S) S`.",
    "### Self-referential constraints vs `cmp.Ordered`",
    "`cmp.Ordered` covers built-in ordered types (`~int`, `~string`, …), where `<` works. Struct types like `Version` or `Money` can't use `<`, so you express ordering through a method, and the method must take the **same type**. That is what `Comparer[T Comparer[T]]` says. An alternative that needs no constraint at all is to pass a comparison function, as `slices.SortFunc` does; prefer that when callers might want several orderings.",
    "### Generic aliases in practice",
    "Generic aliases are most useful for **migrations** (moving a generic type to another package while the old name keeps working: `type List[T any] = newpkg.List[T]`) and for shortening long instantiations. Because an alias is not a new type, it has no method set of its own; if you need methods, declare a defined type instead (`type Set[K comparable] map[K]struct{}`).",
    fence(`// Moving a type without breaking callers:
package oldpkg

import (
	"cmp"

	"example.com/newpkg"
)

// Deprecated: use newpkg.Tree.
type Tree[K cmp.Ordered, V any] = newpkg.Tree[K, V]`),
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"cmp"
	"fmt"
	"slices"
)

// Comparer refers to itself in its own type parameter list (Go 1.26).
type Comparer[T Comparer[T]] interface {
	Compare(other T) int
}

type Version struct{ Major, Minor int }

func (v Version) Compare(o Version) int {
	return cmp.Or(cmp.Compare(v.Major, o.Major), cmp.Compare(v.Minor, o.Minor))
}

func SortAll[T Comparer[T]](xs []T) {
	slices.SortFunc(xs, T.Compare)
}

// Set is a generic type alias (Go 1.24): Set[string] IS map[string]struct{}.
type Set[K comparable] = map[K]struct{}

type Number interface{ ~int | ~float64 }

// Scale keeps the caller's slice type S, not just []E.
func Scale[S ~[]E, E Number](s S, c E) S {
	out := make(S, len(s))
	for i, v := range s {
		out[i] = v * c
	}
	return out
}

type Celsius []float64

func (c Celsius) Max() float64 { return slices.Max(c) }

// Convert: To can't be inferred, so it comes first.
func Convert[To, From Number](f From) To { return To(f) }

func main() {
	vs := []Version{{1, 10}, {1, 2}, {0, 9}}
	SortAll(vs)
	fmt.Println(vs)

	seen := Set[string]{"go": {}}
	var m map[string]struct{} = seen
	fmt.Println(len(m))

	hot := Scale(Celsius{20, 21.5}, 2)
	fmt.Printf("%T %v %v\\n", hot, hot, hot.Max())

	f := Convert[float64](7)
	fmt.Printf("%T %v\\n", f, f/2)

	fmt.Println(cmp.Compare(1, 2.5))
}`,
    expectedOutput: `[{0 9} {1 2} {1 10}]
1
main.Celsius [40 43] 43
float64 3.5
-1`,
  },
  walkthrough: [
    { lines: [9, 12], text: "`Comparer` mentions itself in its own type parameter list: a `T` satisfies `Comparer[T]` if it has `Compare(other T) int`. Before Go 1.26 this declaration was rejected." },
    { lines: [14, 22], text: "`Version` compares against another `Version`, so it satisfies `Comparer[Version]`. Inside `SortAll`, `T.Compare` is a **method expression** on the type parameter, giving a `func(T, T) int` that `slices.SortFunc` accepts directly." },
    { lines: [24, 25], text: "`Set` is a generic alias. `Set[string]` is not a new type; it *is* `map[string]struct{}`." },
    { lines: [27, 40], text: "`Scale` uses `S ~[]E`, so the caller's named type survives. `E` is never passed directly; it's inferred from `S`'s underlying type, `[]float64`." },
    { lines: [42, 43], text: "`To` can't be inferred (it only appears in the result), so it is declared **first**. Callers write `Convert[float64](x)` and `From` is still inferred." },
    { lines: [46, 48], text: "`SortAll(vs)` infers `T = Version` and checks that `Version` satisfies `Comparer[Version]`. Output: sorted by major, then minor." },
    { lines: [50, 52], text: "Assigning a `Set[string]` to a `map[string]struct{}` variable needs no conversion, because the types are identical." },
    { lines: [54, 55], text: "`hot` is a `main.Celsius`, so `hot.Max()` compiles. With a plain `[]E` signature it would be a `[]float64` without that method." },
    { lines: [57, 60], text: "`Convert[float64](7)` infers `From = int`. `cmp.Compare(1, 2.5)` unifies two untyped constants to `float64` and returns -1." },
  ],
  mistakes: [
    {
      title: 'Using []E and losing the named slice type',
      wrong: `func Scale[E Number](s []E, c E) []E { … }

hot := Scale(Celsius{20, 21.5}, 2)
fmt.Println(hot.Max())`,
      right: `func Scale[S ~[]E, E Number](s S, c E) S { … }

hot := Scale(Celsius{20, 21.5}, 2) // hot is Celsius`,
      explanation: md(
        "`Celsius` is assignable to `[]float64`, so the call compiles, but the result type is `[]float64`:",
        fence(`./main.go:21:18: hot.Max undefined (type []float64 has no field or method Max)`, 'text'),
      ),
    },
    {
      title: 'Declaring methods on a generic alias',
      wrong: `type Set[K comparable] = map[K]struct{}

func (s Set[K]) Add(k K) { s[k] = struct{}{} }`,
      right: `type Set[K comparable] map[K]struct{} // defined type, not an alias

func (s Set[K]) Add(k K) { s[k] = struct{}{} }`,
      explanation: md(
        "An alias is just another name for an existing type, so it can't gain methods:",
        fence(`./main.go:5:9: cannot define new methods on generic alias type Set[K comparable]`, 'text'),
      ),
    },
    {
      title: 'Pointer receivers and self-referential constraints',
      wrong: `func (v *Version) Compare(o *Version) int { … }

vs := []Version{{1, 10}, {1, 2}}
SortAll(vs) // SortAll[T Comparer[T]]`,
      right: `func (v Version) Compare(o Version) int { … }

SortAll(vs)`,
      explanation: md(
        "`T` is inferred as `Version`, but `Compare` is only in `*Version`'s method set:",
        fence(`./main.go:17:9: in call to SortAll, T (type Version) does not satisfy Comparer[T] (method Compare has pointer receiver)`, 'text'),
        "Use value receivers for small comparable types, or sort a `[]*Version` with a `Compare(*Version) int` method.",
      ),
    },
    {
      title: 'Ordering type parameters so the uninferable one is last',
      wrong: `func Convert[From, To Number](f From) To { return To(f) }

Convert[float64](7) // fixes From, not To`,
      right: `func Convert[To, From Number](f From) To { return To(f) }

Convert[float64](7) // To = float64, From inferred as int`,
      explanation: md(
        "Explicit type arguments bind left to right, and only trailing ones may be left for inference:",
        fence(`./main.go:10:30: in call to Convert[float64], cannot infer To (declared at ./main.go:7:20)`, 'text'),
        "Put type parameters that callers must spell out **first**.",
      ),
    },
  ],
  bestPractices: [
    "Accept and return `S ~[]E` (or `M ~map[K]V`) when callers may pass named slice or map types.",
    "Use a self-referential constraint when a method must take the receiver's own type; use a comparison function parameter when callers may want several orderings.",
    "Reach for generic aliases for migrations and for naming long instantiations; use a defined type when you need methods.",
    "Order type parameters so the ones callers must supply come first.",
    "When inference fails, add explicit type arguments rather than restructuring code around the inferencer.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'Two versions of `Double`: one preserves the slice type, one doesn\'t. What is printed?',
      code: `package main

import "fmt"

type IDs []int

type Number interface{ ~int | ~float64 }

func Double[S ~[]E, E Number](s S) S {
	for i := range s {
		s[i] *= 2
	}
	return s
}

func DoublePlain[E Number](s []E) []E { return Double(s) }

func main() {
	a := Double(IDs{1, 2})
	b := DoublePlain(IDs{3})
	fmt.Printf("%T %v\\n%T %v\\n", a, a, b, b)
}`,
      answer: `main.IDs [2 4]
[]int [6]`,
      explanation: "`Double(IDs{1, 2})` infers `S = IDs`, so the result keeps the named type. `DoublePlain` takes and returns `[]E`; inside it `s` is `[]int`, so `Double(s)` infers `S = []int` and that's what comes back.",
    },
    {
      kind: 'mcq',
      prompt: 'Given `type Set[K comparable] = map[K]struct{}`, which statement is true?',
      options: [
        '`Set[string]` is a new defined type that needs a conversion to become a `map[string]struct{}`',
        '`Set[string]` and `map[string]struct{}` are identical types, and you cannot declare methods on `Set`',
        'You can declare methods on `Set`, but only with value receivers',
        'Generic aliases are an experiment that needs a GOEXPERIMENT setting in Go 1.27',
      ],
      answer: 1,
      explanation: "An alias, generic or not, denotes the same type, so values move between the names freely. Methods can't be added to an alias. Generic aliases are fully supported since Go 1.24.",
    },
    {
      kind: 'mcq',
      prompt: 'Which call compiles, given `func Parse[T any](s string) (T, error)`?',
      options: [
        '`v, err := Parse("42")`',
        '`var v int; v, err := Parse("42")`',
        '`v, err := Parse[int]("42")`',
        '`v, err := Parse("42").(int)`',
      ],
      answer: 2,
      explanation: "`T` appears only in the results, and results never drive inference. The type argument must be explicit: `Parse[int](\"42\")`.",
    },
    {
      kind: 'findbug',
      prompt: '`Largest(items)` fails to compile with "does not satisfy Lesser[T]". Click the line to fix.',
      code: `type Lesser[T Lesser[T]] interface {
	Less(T) bool
}

type Item struct{ Score int }

func (i *Item) Less(o *Item) bool { return i.Score < o.Score }

func Largest[T Lesser[T]](xs []T) T {
	m := xs[0]
	for _, x := range xs[1:] {
		if m.Less(x) {
			m = x
		}
	}
	return m
}

var items = []Item{{3}, {9}}
var top = Largest(items)`,
      bugLines: [7],
      explanation: "`Largest(items)` infers `T = Item`, and `Item` must have `Less(Item) bool`. Line 7 declares `Less` on `*Item` and takes a `*Item`, which is the method `*Item` needs to satisfy `Lesser[*Item]`, not `Lesser[Item]`. Change it to `func (i Item) Less(o Item) bool`.",
    },
  ],
  exercises: [
    {
      id: 'l6-generics-advanced-constraints-ex1',
      title: 'A self-ordering Money type and a generic alias',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Complete three pieces:",
        "1. `Money.Less` orders by `Currency` first (string order), then by `Cents`.\n2. `MaxOf[T Lesser[T]](xs ...T)` returns the largest element and `true`, or the zero value and `false` when `xs` is empty.\n3. `Positions[K comparable](xs []K) Index[K]` maps each key to every index where it occurs, in increasing order. `Index[K]` is a generic alias for `map[K][]int`. Return an empty, non-nil map for empty input.",
      ),
      starter: `package main

import "fmt"

// Lesser is satisfied by types that can compare themselves with their own type.
type Lesser[T Lesser[T]] interface {
	Less(other T) bool
}

// Money is an amount in cents with a currency.
type Money struct {
	Cents    int64
	Currency string
}

// Less orders by currency first, then by cents.
func (m Money) Less(o Money) bool {
	// TODO: compare Currency first, then Cents.
	return false
}

// MaxOf returns the largest element, or ok=false if xs is empty.
func MaxOf[T Lesser[T]](xs ...T) (max T, ok bool) {
	// TODO: return the element x for which no other element y has x.Less(y).
	return max, false
}

// Index maps each key to the positions where it occurs.
type Index[K comparable] = map[K][]int

// Positions builds an Index for xs.
func Positions[K comparable](xs []K) Index[K] {
	// TODO: record the index of every occurrence of each key.
	return nil
}

func main() {
	m, ok := MaxOf(Money{500, "EUR"}, Money{900, "EUR"}, Money{100, "USD"})
	fmt.Println(m, ok)
	fmt.Println(Positions([]string{"a", "b", "a"})["a"])
}`,
      solution: `package main

import "fmt"

// Lesser is satisfied by types that can compare themselves with their own type.
type Lesser[T Lesser[T]] interface {
	Less(other T) bool
}

// Money is an amount in cents with a currency.
type Money struct {
	Cents    int64
	Currency string
}

// Less orders by currency first, then by cents.
func (m Money) Less(o Money) bool {
	if m.Currency != o.Currency {
		return m.Currency < o.Currency
	}
	return m.Cents < o.Cents
}

// MaxOf returns the largest element, or ok=false if xs is empty.
func MaxOf[T Lesser[T]](xs ...T) (max T, ok bool) {
	if len(xs) == 0 {
		return max, false
	}
	max = xs[0]
	for _, x := range xs[1:] {
		if max.Less(x) {
			max = x
		}
	}
	return max, true
}

// Index maps each key to the positions where it occurs.
type Index[K comparable] = map[K][]int

// Positions builds an Index for xs.
func Positions[K comparable](xs []K) Index[K] {
	idx := Index[K]{}
	for i, x := range xs {
		idx[x] = append(idx[x], i)
	}
	return idx
}

func main() {
	m, ok := MaxOf(Money{500, "EUR"}, Money{900, "EUR"}, Money{100, "USD"})
	fmt.Println(m, ok)
	fmt.Println(Positions([]string{"a", "b", "a"})["a"])
}`,
      hints: [
        "`Less`: if the currencies differ, compare them with `<`; otherwise compare `Cents`.",
        "`MaxOf`: start with `max = xs[0]` and replace it whenever `max.Less(x)` is true.",
        "`Positions`: `idx := Index[K]{}` then `idx[x] = append(idx[x], i)` inside a `for i, x := range xs` loop.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"slices"
	"testing"
)

func TestMaxOf(t *testing.T) {
	got, ok := MaxOf(Money{500, "EUR"}, Money{900, "EUR"}, Money{100, "USD"}, Money{700, "EUR"})
	if !ok || got != (Money{100, "USD"}) {
		t.Fatalf("MaxOf(...) = %v, %v; want {100 USD}, true", got, ok)
	}
	got, ok = MaxOf(Money{300, "EUR"}, Money{900, "EUR"}, Money{700, "EUR"})
	if !ok || got != (Money{900, "EUR"}) {
		t.Fatalf("MaxOf(EUR amounts) = %v, %v; want {900 EUR}, true", got, ok)
	}
	if _, ok := MaxOf[Money](); ok {
		t.Fatal("MaxOf() with no arguments returned ok=true")
	}
}

func TestPositions(t *testing.T) {
	idx := Positions([]string{"go", "rust", "go", "zig", "go"})
	var plain map[string][]int = idx // Index[string] is identical to map[string][]int
	if !slices.Equal(plain["go"], []int{0, 2, 4}) {
		t.Fatalf(\`idx["go"] = %v, want [0 2 4]\`, plain["go"])
	}
	if !slices.Equal(idx["zig"], []int{3}) || len(idx) != 3 {
		t.Fatalf("idx = %v, want 3 keys with zig at [3]", idx)
	}
	if n := Positions([]int{}); n == nil {
		t.Fatal("Positions of an empty slice returned nil, want an empty map")
	}
}` },
      expectedOutputDescription: '`TestMaxOf` and `TestPositions` pass.',
    },
  ],
  summary: [
    'Since Go 1.26 a generic type may refer to itself in its type parameter list, enabling constraints like Comparer[T Comparer[T]].',
    'Generic type aliases (Go 1.24) name an existing type with parameters; they are identical to it and cannot have methods.',
    'Use S ~[]E to keep callers\' named slice types and their methods.',
    'Inference uses arguments, constraints and target function types, never results; only trailing type arguments may be omitted.',
    'The spec dropped "core types" in Go 1.25 without changing behavior.',
  ],
  furtherReading: [
    { title: 'Go 1.26 release notes: Changes to the language', url: 'https://go.dev/doc/go1.26#language', kind: 'official' },
    { title: 'Go blog: Goodbye core types', url: 'https://go.dev/blog/coretypes', kind: 'blog' },
    { title: 'Go blog: Everything you always wanted to know about type inference', url: 'https://go.dev/blog/type-inference', kind: 'blog' },
    { title: 'Language spec: Type constraints', url: 'https://go.dev/ref/spec#Type_constraints', kind: 'spec' },
    { title: 'Language spec: Alias declarations', url: 'https://go.dev/ref/spec#Alias_declarations', kind: 'spec' },
  ],
  thinking: {
    model:
      'A constraint is a question the compiler asks each type argument at the call site, and advanced constraints simply ask sharper questions: "is your underlying type a slice of E?" (`S ~[]E`) or "can you compare yourself with your own kind?" (`Comparer[T Comparer[T]]`). Inference is the compiler answering from the arguments you pass, never from what you do with the result.',
    questions: [
      'What is the least this function needs from its type arguments?',
      'Should callers get their own named type back, with its methods, or a plain `[]E`?',
      'Can every type parameter be inferred, and if not, are the uninferable ones first?',
      'Does a method take an argument of its own type, and are its methods on value or pointer receivers?',
      'Am I using an alias where I need behaviour, which only a defined type can carry?',
    ],
    approach: [
      'Write the call sites first, including one with a named slice type and one with a pointer-receiver type.',
      'Pick the weakest constraint that lets the body compile: any, comparable, cmp.Ordered, `~[]E`, or a method set.',
      'Order type parameters so the ones callers must write come first and the inferable ones trail.',
      'Compile the call sites and read any inference error as the compiler naming the fact it lacks.',
      'Use a generic alias only to rename an existing type; switch to a defined type the moment you need methods.',
    ],
    rulesOfThumb: [
      'When you return a slice the caller passed in, accept `S ~[]E` and return `S`.',
      'If callers must spell out any type argument, put it first in the list.',
      'Self-referential constraints fit value-receiver methods; with pointer receivers you usually need an extra type parameter for `*T`.',
      'When a constraint gets clever, check whether a plain interface parameter would be simpler and fast enough.',
    ],
    misconceptions: [
      {
        myth: 'A generic type alias creates a new type you can add methods to.',
        reality: 'An alias is identical to the type it names; methods need a defined type.',
      },
      {
        myth: 'The compiler infers type arguments from how you use the result.',
        reality: 'Inference uses arguments, constraints and target function types, never the assignment of a result.',
      },
    ],
    models: ['small-interfaces', 'boundaries-and-contracts', 'simplest-thing-then-evolve'],
  },
}
