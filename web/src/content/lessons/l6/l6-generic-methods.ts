import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l6d.ts'

export const lesson: Lesson = {
  id: 'l6-generic-methods',
  moduleId: 'l6-m25-advanced-generics',
  title: 'Generic methods',
  minutes: 16,
  glossary: ['generic-method', 'type-parameter', 'instantiation', 'method-value'],
  objectives: [
    'Declare a method with its own type parameters (Go 1.27) on generic and non-generic types',
    'Call generic methods with inferred and explicit type arguments, and take instantiated method values',
    'Explain why interface methods cannot have type parameters and why generic methods never satisfy interface methods',
    'Choose between a generic method, a generic function and an interface',
  ],
  skills: ['interfaces', 'fundamentals'],
  intro: md(
    "Until Go 1.26, only functions and types could have type parameters. A method could use its receiver's type parameters (`func (s Seq[T]) Len() int`) but could not declare new ones. So an operation like \"map a `Seq[T]` to a `Seq[U]`\" had to be a package-level function: `Map(s, f)`. Chains then read inside out: `Fold(Map(s, f), 0, g)`.",
    "**Go 1.27 adds generic methods**: a method declaration may declare its own type parameter list after the method name. `func (s Seq[T]) Map[U any](f func(T) U) Seq[U]` uses the receiver's `T` and introduces `U`. Generic operations can now live in the type's namespace, and calls chain left to right: `s.Map(f).Fold(0, g)`. The standard library uses this too: `math/rand/v2` gained `(*Rand).N[Int intType](n Int) Int`, the method version of the top-level `rand.N`.",
    "One rule shapes everything else. **Interface methods cannot declare type parameters, and a generic method never implements an interface method.** Generic methods are for static, compile-time dispatch. They are not a new kind of dynamic polymorphism.",
  ),
  analogy: md(
    "Think of a kitchen appliance with interchangeable attachments. Before 1.27 the attachments (`Map`, `Fold`) sat in a drawer across the room: package functions you had to carry the appliance to. Now they clip onto the appliance itself. But the universal socket standard (an interface) still only describes fixed plugs. An attachment that reshapes itself for every job can't be described by a fixed plug, so it can't fill an interface slot.",
  ),
  visual: {
    spec: {
      kind: 'exec',
      props: {
        title: 'Calling a generic method: T comes from the receiver, U is inferred',
        code: `package main

import "fmt"

type Box[T any] struct{ v T }

func (b Box[T]) Map[U any](f func(T) U) Box[U] {
	return Box[U]{v: f(b.v)}
}

func main() {
	b := Box[int]{v: 21}
	s := b.Map(func(n int) string { return fmt.Sprint(n * 2) })
	fmt.Println(s.v, len(s.v))
}`,
        steps: [
          {
            line: 12,
            note: '`b` is a `Box[int]`. For this value the receiver type parameter `T` is fixed to `int`.',
            frames: [{ func: 'main', vars: [{ name: 'b', type: 'Box[int]', value: '{21}', changed: true }] }],
          },
          {
            line: 13,
            note: 'The compiler infers `U = string` from the argument: the function literal has type `func(int) string`, which unifies with `func(T) U` where `T = int`. The call is fully typed at compile time.',
            frames: [{ func: 'main', vars: [{ name: 'b', type: 'Box[int]', value: '{21}' }] }],
          },
          {
            line: 8,
            note: 'Inside `Box[int].Map[string]`, `b` is a copy of the receiver (value receiver) and `f` is the function literal.',
            frames: [
              { func: 'main', vars: [{ name: 'b', type: 'Box[int]', value: '{21}' }] },
              { func: 'Box[int].Map[string]', vars: [
                { name: 'b', type: 'Box[int]', value: '{21}', changed: true },
                { name: 'f', type: 'func(int) string', value: 'main.func1', changed: true },
              ] },
            ],
          },
          {
            line: 13,
            note: '`f(b.v)` runs the literal with `n = 21`. It returns `fmt.Sprint(42)`, the string `"42"`.',
            frames: [
              { func: 'main', vars: [{ name: 'b', type: 'Box[int]', value: '{21}' }] },
              { func: 'Box[int].Map[string]', vars: [
                { name: 'b', type: 'Box[int]', value: '{21}' },
                { name: 'f', type: 'func(int) string', value: 'main.func1' },
              ] },
              { func: 'main.func1', vars: [{ name: 'n', type: 'int', value: '21', changed: true }] },
            ],
          },
          {
            line: 8,
            note: '`Map` builds and returns a `Box[string]`: a different type from the receiver\'s `Box[int]`, which is exactly what a non-generic method could not express.',
            frames: [
              { func: 'main', vars: [{ name: 'b', type: 'Box[int]', value: '{21}' }] },
              { func: 'Box[int].Map[string]', vars: [
                { name: 'b', type: 'Box[int]', value: '{21}' },
                { name: 'f', type: 'func(int) string', value: 'main.func1' },
              ] },
            ],
          },
          {
            line: 13,
            note: 'Back in `main`, `s` has static type `Box[string]`.',
            frames: [{ func: 'main', vars: [
              { name: 'b', type: 'Box[int]', value: '{21}' },
              { name: 's', type: 'Box[string]', value: '{"42"}', changed: true },
            ] }],
          },
          {
            line: 14,
            note: '`s.v` is a `string`, so `len(s.v)` is 2.',
            frames: [{ func: 'main', vars: [
              { name: 'b', type: 'Box[int]', value: '{21}' },
              { name: 's', type: 'Box[string]', value: '{"42"}' },
            ] }],
            output: '42 2\n',
          },
        ],
      },
    },
    caption: md(
      "Step through a generic method call. The frame name `Box[int].Map[string]` shows both levels of type arguments: `T` from the receiver's type, `U` from the method's own list. How the compiler actually shares code between instantiations is the topic of *How generics are compiled*.",
    ),
  },
  internals: md(
    "### Spec guarantees (Go 1.27)",
    "- A method declaration may have a type parameter list after the method name: `func (r R) M[P C](…)`. If the receiver type is generic, the receiver's type parameters are in scope too.\n- Like a generic function, a generic method **must be instantiated** before it is called or used as a value. Instantiation can be explicit (`s.Map[float64]`) or done by **type inference** from the arguments.\n- **Interface methods cannot declare type parameters.** An interface may still use the interface's *own* type parameters (`type Mapper[T any] interface { Map(T) T }`).\n- **Generic methods cannot implement interface methods.** A type's method set includes its generic methods for calls, but no interface method can match them.\n- Generic methods require the `go` line in `go.mod` to say `go 1.27` or later; with an older language version the compiler reports `generic method requires go1.27 or later`.",
    "### Why interfaces are excluded",
    "An interface call is resolved at **run time**: the dynamic type is only known when the program runs. A generic method needs a concrete instantiation (`Map[string]`, `Map[float64]`, …) per type argument, chosen at **compile time**. If `Stringer` could have `Map[U any]`, a call through the interface with a brand-new `U` would need code for a combination the compiler never saw. This is the reason the Go FAQ gave for years for not supporting generic methods at all. Go 1.27 adds them by keeping that combination impossible: generic methods are resolved statically, always.",
    "### gc implementation detail",
    "The compiler treats a generic method much like a generic function whose first parameter is the receiver. Both the receiver's and the method's type arguments are known at each call site, and the code is compiled with the same GC-shape stenciling and dictionaries as other generic code. With Go 1.27.5, `reflect` does not list generic methods: `reflect.TypeOf(Box[int]{}).NumMethod()` counts only the non-generic ones, because a generic method has no single function to point to.",
  ),
  deepDive: md(
    "### Generic methods on non-generic types",
    "The receiver doesn't have to be generic. A decoder, a store or a random source can offer typed accessors:",
    fence(`type Store struct{ data map[string]any }

func (s Store) Get[T any](key string) (T, bool) {
	v, ok := s.data[key].(T)
	return v, ok
}

port, ok := s.Get[int]("port") // T appears only in the results: write it explicitly`),
    "### Choosing between the three tools",
    "- **Generic method**: an operation that is naturally \"on\" a type and needs extra type parameters (`Map`, `Fold`, typed getters). Gives method syntax and chaining.\n- **Generic function**: an operation over *several* types with no natural owner (`slices.Index`, `maps.Keys`), or one that must work for any type meeting a constraint.\n- **Interface method**: behavior chosen at **run time** among unrelated types (an `io.Reader` that may be a file or a socket). If you need dynamic dispatch, you can't make the method generic.",
    "### Pre-1.27 code still works",
    "Generic methods don't make package-level generic functions obsolete; the standard library keeps `rand.N` next to `(*Rand).N`. Don't churn stable APIs just to switch syntax.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"strconv"
	"strings"
)

// Seq is a small immutable sequence.
type Seq[T any] struct {
	items []T
}

func Of[T any](items ...T) Seq[T] { return Seq[T]{items: items} }

// Map has its own type parameter U, in addition to the receiver's T.
func (s Seq[T]) Map[U any](f func(T) U) Seq[U] {
	out := make([]U, 0, len(s.items))
	for _, v := range s.items {
		out = append(out, f(v))
	}
	return Seq[U]{items: out}
}

// Fold reduces the sequence to a value of any type A.
func (s Seq[T]) Fold[A any](init A, f func(A, T) A) A {
	acc := init
	for _, v := range s.items {
		acc = f(acc, v)
	}
	return acc
}

func main() {
	nums := Of(3, 1, 4, 1, 5)

	strs := nums.Map(strconv.Itoa)
	fmt.Printf("%T %q\\n", strs, strs.items)

	sum := nums.Fold(0, func(acc, n int) int { return acc + n })
	fmt.Println(sum)

	n := Of("go", "is", "fun").
		Map(strings.ToUpper).
		Fold(0, func(acc int, s string) int { return acc + len(s) })
	fmt.Println(n)

	half := nums.Map[float64]
	fmt.Println(half(func(n int) float64 { return float64(n) / 2 }).items)
}`,
    expectedOutput: `main.Seq[string] ["3" "1" "4" "1" "5"]
14
7
[1.5 0.5 2 0.5 2.5]`,
  },
  walkthrough: [
    { lines: [10, 14], text: "`Seq[T]` is an ordinary generic type, and `Of` is an ordinary generic constructor. Nothing here is new in 1.27." },
    { lines: [16, 23], text: "`Map` is a **generic method**: `[U any]` comes after the method name. The body can use both `T` (from the receiver `Seq[T]`) and `U` (its own), and it returns a `Seq[U]`." },
    { lines: [25, 32], text: "`Fold` has its own type parameter `A` for the accumulator, so a sequence of ints can fold into an int, a string or a struct." },
    { lines: [35, 38], text: "`nums.Map(strconv.Itoa)` infers `U = string` from `strconv.Itoa`'s type `func(int) string`. `%T` shows the result type `main.Seq[string]`." },
    { lines: [40, 41], text: "`Fold(0, …)` infers `A = int` from both the `0` and the function literal. 3+1+4+1+5 = 14." },
    { lines: [43, 46], text: "Method chaining, the main ergonomic win: map to upper case (`Seq[string]` to `Seq[string]`), then fold the lengths: 2+2+3 = 7. Before 1.27 this was `Fold(Map(Of(…), strings.ToUpper), 0, …)`." },
    { lines: [48, 49], text: "Explicit instantiation `nums.Map[float64]` yields a method value of type `func(func(int) float64) Seq[float64]`. Without the `[float64]` the compiler would reject it, because a generic method can't be used uninstantiated." },
  ],
  mistakes: [
    {
      title: 'Declaring type parameters on an interface method',
      wrong: `type Formatter interface {
	Format[F any](f func(int) F) F
}`,
      right: `// Put the type parameter on the interface, not the method:
type Formatter[F any] interface {
	Format(f func(int) F) F
}`,
      explanation: md(
        "Interface methods are dispatched at run time, so they can't have their own type parameters:",
        fence(`./main.go:17:8: interface method must have no type parameters`, 'text'),
        "If every implementation works with one type `F` chosen by the user of the interface, parameterize the interface itself.",
      ),
    },
    {
      title: 'Expecting a generic method to satisfy an interface',
      wrong: `type Box[T any] struct{ v T }

func (b Box[T]) Get[F any]() F { var z F; return z }

type Getter interface{ Get() int }

var g Getter = Box[int]{1}`,
      right: `func (b Box[T]) Get() T { return b.v } // non-generic method

var g Getter = Box[int]{1} // Box[int].Get() int matches`,
      explanation: md(
        "The compiler reports the mismatch exactly like any other wrong signature:",
        fence(`./main.go:12:17: cannot use Box[int]{…} (value of struct type Box[int]) as Getter value in variable declaration: Box[int] does not implement Getter (wrong type for method Get)
		have Get[F any]() F
		want Get() int`, 'text'),
        "No choice of `F` makes it match: a generic method is never an implementation of an interface method. Keep interface-facing methods non-generic.",
      ),
    },
    {
      title: 'Relying on inference when the type parameter only appears in the result',
      wrong: `port, ok := s.Get("port") // func (s Store) Get[T any](key string) (T, bool)`,
      right: `port, ok := s.Get[int]("port")`,
      explanation: md(
        "Inference only looks at arguments (and, for assignments of generic functions, the target function type), not at how results are used:",
        fence(`./main.go:14:16: in call to s.Get, cannot infer T (declared at ./main.go:7:20)`, 'text'),
      ),
    },
    {
      title: 'Using generic methods in a module that targets an older Go',
      wrong: `// go.mod
module example.com/app

go 1.26`,
      right: `// go.mod
module example.com/app

go 1.27`,
      explanation: md(
        "The language version comes from the `go` line, not from the toolchain you happen to run. Even with Go 1.27.5 installed, a `go 1.26` module gets:",
        fence(`./main.go:10:21: generic method requires go1.27 or later (-lang was set to go1.26; check go.mod)`, 'text'),
        "Raising the `go` line also raises the minimum Go version for everyone who depends on your module, so do it deliberately in libraries.",
      ),
    },
  ],
  bestPractices: [
    "Use a generic method when the operation clearly belongs to the type and needs an extra type parameter (`Map`, `Fold`, typed accessors).",
    "Keep methods that should satisfy interfaces non-generic; generic methods are for static calls only.",
    "Let inference work from arguments; write explicit type arguments when a type parameter only appears in results.",
    "Prefer a generic function when the operation spans several unrelated types or has no natural owner.",
    "Remember that generic methods need `go 1.27` in `go.mod`; for libraries, weigh that against your users' Go versions.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'A generic method that changes one of the receiver\'s type arguments. What is printed?',
      code: `package main

import "fmt"

type Pair[K comparable, V any] struct {
	Key K
	Val V
}

func (p Pair[K, V]) WithVal[W any](w W) Pair[K, W] {
	return Pair[K, W]{Key: p.Key, Val: w}
}

func main() {
	p := Pair[string, int]{"port", 8080}
	q := p.WithVal(true)
	r := q.WithVal[float64](1)
	fmt.Printf("%T\\n%v %v\\n%v\\n", q, q.Key, q.Val, r.Val)
}`,
      answer: `main.Pair[string,bool]
port true
1`,
      explanation: "`p.WithVal(true)` infers `W = bool`, so `q` is a `Pair[string, bool]` (`%T` prints type arguments without a space after the comma). `q.WithVal[float64](1)` instantiates `W = float64` explicitly; the untyped constant `1` becomes `float64(1)`, which prints as `1`.",
    },
    {
      kind: 'mcq',
      prompt: 'Why can\'t an interface method declare its own type parameters?',
      options: [
        'Because interfaces are compiled before methods',
        'Because interface calls are resolved at run time, while each instantiation of a generic method must be known at compile time',
        'Because type parameters are only allowed on functions, never on methods',
        'Because the garbage collector can\'t scan generic interface values',
      ],
      answer: 1,
      explanation: "A call through an interface picks the implementation at run time. A generic method needs a specific instantiation per type argument, chosen at compile time. Allowing both would require generating code for combinations the compiler never saw, so Go 1.27 keeps them separate.",
    },
    {
      kind: 'findbug',
      prompt: 'This code doesn\'t compile with Go 1.27. Click the line the compiler rejects.',
      code: `type Cache[K comparable, V any] struct {
	m map[K]V
}

func (c *Cache[K, V]) Load[D any](k K, decode func(V) D) (D, bool) {
	v, ok := c.m[k]
	if !ok {
		var zero D
		return zero, false
	}
	return decode(v), true
}

type Loader interface {
	Load[D any](k string, decode func([]byte) D) (D, bool)
}`,
      bugLines: [15],
      explanation: "The generic method on line 5 is fine in Go 1.27. Line 15 declares a type parameter on an *interface* method, which is not allowed: `interface method must have no type parameters`. And even without that error, `*Cache` could not satisfy it, because generic methods never implement interface methods.",
    },
    {
      kind: 'mcq',
      prompt: 'Given `func (s Seq[T]) Map[U any](f func(T) U) Seq[U]` and `nums := Of(1, 2)`, which statement compiles?',
      options: [
        '`f := nums.Map`',
        '`f := nums.Map[string]`',
        '`var m interface{ Map(func(int) string) Seq[string] } = nums`',
        '`f := Seq.Map[string]`',
      ],
      answer: 1,
      explanation: "A generic method must be instantiated before use, so `nums.Map` alone is rejected (`cannot use generic function nums.Map without instantiation`). `nums.Map[string]` is an instantiated method value. The interface assignment fails because generic methods don't implement interface methods. `Seq.Map[string]` needs the receiver type instantiated too: `Seq[int].Map[string]`.",
    },
  ],
  exercises: [
    {
      id: 'l6-generic-methods-ex1',
      title: 'A stack with generic methods',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "`Stack[T]` already has `Push` and `Pop`. Add two generic methods:",
        "- `MapTo[U any](f func(T) U) *Stack[U]` returns a **new** stack with `f` applied to every element, in the same bottom-to-top order. The original stack must not change. An empty stack maps to an empty (non-nil) stack.\n- `GroupBy[K comparable](key func(T) K) map[K][]T` groups elements by `key(v)`, keeping bottom-to-top order inside each group.",
        "The tests pop from the mapped stack and inspect the groups.",
      ),
      starter: `package main

import (
	"fmt"
	"strconv"
)

// Stack is a LIFO container.
type Stack[T any] struct {
	items []T
}

func (s *Stack[T]) Push(v T) { s.items = append(s.items, v) }

func (s *Stack[T]) Pop() (T, bool) {
	var zero T
	if len(s.items) == 0 {
		return zero, false
	}
	v := s.items[len(s.items)-1]
	s.items = s.items[:len(s.items)-1]
	return v, true
}

// MapTo returns a new stack holding f applied to every element,
// in the same order (bottom to top). s is not modified.
func (s *Stack[T]) MapTo[U any](f func(T) U) *Stack[U] {
	// TODO: build a new *Stack[U] by applying f to each element in order.
	return &Stack[U]{}
}

// GroupBy groups the elements by key, keeping bottom-to-top order inside each group.
func (s *Stack[T]) GroupBy[K comparable](key func(T) K) map[K][]T {
	// TODO: put each element into groups[key(v)], keeping order.
	return nil
}

func main() {
	var s Stack[int]
	for _, n := range []int{1, 2, 3, 4} {
		s.Push(n)
	}
	strs := s.MapTo(strconv.Itoa)
	top, _ := strs.Pop()
	fmt.Printf("%q\\n", top)
	fmt.Println(s.GroupBy(func(n int) bool { return n%2 == 0 })[true])
}`,
      solution: `package main

import (
	"fmt"
	"strconv"
)

// Stack is a LIFO container.
type Stack[T any] struct {
	items []T
}

func (s *Stack[T]) Push(v T) { s.items = append(s.items, v) }

func (s *Stack[T]) Pop() (T, bool) {
	var zero T
	if len(s.items) == 0 {
		return zero, false
	}
	v := s.items[len(s.items)-1]
	s.items = s.items[:len(s.items)-1]
	return v, true
}

// MapTo returns a new stack holding f applied to every element,
// in the same order (bottom to top). s is not modified.
func (s *Stack[T]) MapTo[U any](f func(T) U) *Stack[U] {
	out := &Stack[U]{items: make([]U, 0, len(s.items))}
	for _, v := range s.items {
		out.items = append(out.items, f(v))
	}
	return out
}

// GroupBy groups the elements by key, keeping bottom-to-top order inside each group.
func (s *Stack[T]) GroupBy[K comparable](key func(T) K) map[K][]T {
	groups := make(map[K][]T)
	for _, v := range s.items {
		k := key(v)
		groups[k] = append(groups[k], v)
	}
	return groups
}

func main() {
	var s Stack[int]
	for _, n := range []int{1, 2, 3, 4} {
		s.Push(n)
	}
	strs := s.MapTo(strconv.Itoa)
	top, _ := strs.Pop()
	fmt.Printf("%q\\n", top)
	fmt.Println(s.GroupBy(func(n int) bool { return n%2 == 0 })[true])
}`,
      hints: [
        "Both methods only read `s.items`; loop over it from index 0 (the bottom) upward.",
        "For `MapTo`, create `out := &Stack[U]{}` and append `f(v)` to `out.items` for each element.",
        "For `GroupBy`, `make(map[K][]T)` and do `groups[k] = append(groups[k], v)`; appending to a nil slice is fine.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"slices"
	"strconv"
	"testing"
)

func TestMapTo(t *testing.T) {
	var s Stack[int]
	for _, n := range []int{1, 2, 3} {
		s.Push(n)
	}
	strs := s.MapTo(func(n int) string { return strconv.Itoa(n * 10) })
	var got []string
	for {
		v, ok := strs.Pop()
		if !ok {
			break
		}
		got = append(got, v)
	}
	if want := []string{"30", "20", "10"}; !slices.Equal(got, want) {
		t.Fatalf("popping MapTo result gave %q, want %q", got, want)
	}
	if v, ok := s.Pop(); !ok || v != 3 {
		t.Fatalf("MapTo modified the original stack: Pop() = %v, %v; want 3, true", v, ok)
	}
	var empty Stack[int]
	if e := empty.MapTo(strconv.Itoa); e == nil {
		t.Fatal("MapTo on an empty stack returned nil, want an empty *Stack")
	}
}

func TestGroupBy(t *testing.T) {
	var s Stack[string]
	for _, w := range []string{"go", "gopher", "is", "fun", "gc"} {
		s.Push(w)
	}
	g := s.GroupBy(func(w string) int { return len(w) })
	if len(g) != 3 {
		t.Fatalf("got %d groups, want 3: %v", len(g), g)
	}
	if want := []string{"go", "is", "gc"}; !slices.Equal(g[2], want) {
		t.Fatalf("g[2] = %q, want %q", g[2], want)
	}
	if want := []string{"gopher"}; !slices.Equal(g[6], want) {
		t.Fatalf("g[6] = %q, want %q", g[6], want)
	}
	if want := []string{"fun"}; !slices.Equal(g[3], want) {
		t.Fatalf("g[3] = %q, want %q", g[3], want)
	}
}` },
      expectedOutputDescription: '`TestMapTo` and `TestGroupBy` pass.',
    },
  ],
  summary: [
    'Go 1.27 lets a method declare its own type parameters: func (s Seq[T]) Map[U any](f func(T) U) Seq[U].',
    'Generic methods must be instantiated, explicitly or by inference from arguments, before they are called or used as values.',
    'Interface methods cannot have type parameters, and generic methods never implement interface methods.',
    'Use generic methods for operations that belong to a type and chain well; use interfaces for run-time dispatch.',
    'Generic methods need go 1.27 or later in go.mod.',
  ],
  furtherReading: [
    { title: 'Go 1.27 release notes: Changes to the language', url: 'https://go.dev/doc/go1.27#language', kind: 'official' },
    { title: 'Language spec: Method declarations', url: 'https://go.dev/ref/spec#Method_declarations', kind: 'spec' },
    { title: 'Language spec: Type inference', url: 'https://go.dev/ref/spec#Type_inference', kind: 'spec' },
    { title: 'Package math/rand/v2: Rand.N', url: 'https://pkg.go.dev/math/rand/v2#Rand.N', kind: 'package' },
  ],
  thinking: {
    model:
      "A generic method is a generic function moved into a type's namespace so calls chain left to right. It is resolved at compile time and never takes part in interface dispatch, so the deciding question is: do I want nicer call sites, or a contract callers can swap at run time?",
    questions: [
      'Does this operation belong to the type, and will callers chain it with others?',
      'Do I need run-time polymorphism (an interface) or only compile-time reuse?',
      'Can the new type parameter be inferred from the arguments, or will every caller have to write it?',
      'Which Go version do the modules importing this package target?',
    ],
    approach: [
      'Write the call site you want first (`s.Map(f).Filter(g)`) and check that it reads better than package functions.',
      'Check whether any interface needs this method; a generic method cannot satisfy one, so keep a fixed signature or a function there.',
      'Place the new type parameter where an argument can infer it; if it appears only in the result, plan for explicit instantiation.',
      'Confirm go.mod says go 1.27 or later before publishing.',
    ],
    rulesOfThumb: [
      'Use a method when the operation reads naturally on one value; keep a package function when two values have equal rank, as in `Zip(a, b)`.',
      'Wanting a generic method inside an interface usually means you want a concrete method on the interface or a generic function beside it.',
      'Libraries that support older Go should keep package-level generic functions, since the method form forces a toolchain upgrade on users.',
    ],
    misconceptions: [
      {
        myth: 'Generic methods add a new kind of dynamic polymorphism.',
        reality: 'They are instantiated statically; they cannot appear in interfaces or implement interface methods.',
      },
      {
        myth: 'Type arguments are always inferred.',
        reality: 'Inference works from arguments, not results; a type parameter used only in the result must be written out.',
      },
    ],
    models: ['small-interfaces', 'name-the-tradeoff', 'boundaries-and-contracts'],
  },
}
