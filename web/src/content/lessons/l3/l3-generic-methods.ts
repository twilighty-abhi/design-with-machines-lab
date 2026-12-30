import type { Lesson } from '../../../types/content.ts'
import type { ExecHeapObject } from '../../../types/viz.ts'
import { fence, md } from './md-l3c.ts'

const traceCode = `package main

import "fmt"

type List[T any] struct {
	items []T
}

func (l *List[T]) Map[U any](f func(T) U) *List[U] {
	out := &List[U]{}
	for _, v := range l.items {
		out.items = append(out.items, f(v))
	}
	return out
}

func main() {
	nums := &List[int]{items: []int{3, 12}}
	strs := nums.Map(func(n int) string { return fmt.Sprint(n) })
	fmt.Println(strs.items, len(strs.items[1]))
}`

const numsObj: ExecHeapObject = { id: 'nums', label: 'List[int]', fields: [{ name: 'items', type: '[]int', value: '[3 12]' }] }
const outObj = (items: string, changed = true): ExecHeapObject => ({ id: 'out', label: 'List[string]', fields: [{ name: 'items', type: '[]string', value: items, changed }] })
const numsVar = { name: 'nums', type: '*List[int]', value: '0xc000010018', pointsTo: 'nums' }

export const lesson: Lesson = {
  id: 'l3-generic-methods',
  moduleId: 'l3-m20-generic-functions-types',
  title: 'Generic methods (Go 1.27)',
  minutes: 12,
  objectives: [
    'Declare a method with its own type parameter list, on a generic or a non-generic type (Go 1.27)',
    'Call generic methods with inferred and explicit type arguments, and use them as method values and expressions',
    'Explain why interface methods cannot have type parameters and why generic methods never satisfy interface methods',
    'Decide between a generic method and a package-level generic function',
  ],
  skills: ['data-structures', 'interfaces'],
  intro: md(
    "From Go 1.18 to Go 1.26, a method could use its receiver type's parameters but could not declare **new** ones. If you wanted `Map` on a `List[T]` that produced a `List[U]`, you had to write a package-level function, `func MapList[T, U any](l *List[T], f func(T) U) *List[U]`, and callers could not chain it.",
    "**Go 1.27 adds generic methods**: a method declaration may have its own type parameter list after the method name.",
    fence(`func (l *List[T]) Map[U any](f func(T) U) *List[U]`),
    "`T` comes from the receiver; `U` belongs to the method. Calls look like any method call, `nums.Map(strconv.Itoa)`, with `U` inferred, or `nums.Map[string](...)` when you need to say it. The standard library already uses this: `math/rand/v2` now has the generic method `(*Rand).N[Int intType](n Int) Int` next to its older top-level `rand.N` function.",
    "There is one firm limit, stated in the release notes: **interface methods may not declare type parameters, and generic methods cannot implement interface methods.** This lesson shows what that means and why.",
  ),
  analogy: md(
    "A generic type is a workshop set up for one material (`List[int]` works in wood). Before Go 1.27, every tool in the workshop had to be fixed in advance: \"cut wood\". A generic method is an adjustable tool that the workshop owns: \"turn this wood into ___\", where you fill in the blank at each use. It still lives in the workshop's toolbox, so you call it as `workshop.Turn(...)`. But a job advert (an interface) can only list fixed tools; it cannot say \"a tool that turns wood into anything you name later\".",
  ),
  visual: {
    spec: {
      kind: 'exec',
      props: {
        title: 'Calling a generic method: T from the receiver, U from the call',
        code: traceCode,
        steps: [
          {
            line: 18,
            note: '`nums` points to a `List[int]`. For every method call on it, the receiver type parameter `T` is `int`.',
            frames: [{ func: 'main', vars: [{ ...numsVar, changed: true }] }],
            heap: [numsObj],
          },
          {
            line: 19,
            note: "`nums.Map(...)`: `T = int` comes from the receiver. The method's own parameter `U` is **inferred** from the argument `func(int) string`, so `U = string`. The compiler instantiates `(*List[int]).Map[string]`.",
            frames: [{ func: 'main', vars: [numsVar] }],
            heap: [numsObj],
          },
          {
            line: 10,
            note: "Inside the method, `out := &List[U]{}` creates a `List[string]`: the method's type parameter can build new instantiations of the receiver's generic type.",
            frames: [
              { func: 'main', vars: [numsVar] },
              { func: '(*List[int]).Map[string]', vars: [
                { name: 'l', type: '*List[int]', value: '0xc000010018', pointsTo: 'nums' },
                { name: 'f', type: 'func(int) string', value: 'func literal' },
                { name: 'out', type: '*List[string]', value: '0xc000010030', pointsTo: 'out', changed: true },
              ] },
            ],
            heap: [numsObj, outObj('[]')],
          },
          {
            line: 12,
            note: 'First iteration: `v` is 3 (an `int`), `f(v)` returns `"3"` (a `string`).',
            frames: [
              { func: 'main', vars: [numsVar] },
              { func: '(*List[int]).Map[string]', vars: [
                { name: 'l', type: '*List[int]', value: '0xc000010018', pointsTo: 'nums' },
                { name: 'f', type: 'func(int) string', value: 'func literal' },
                { name: 'out', type: '*List[string]', value: '0xc000010030', pointsTo: 'out' },
                { name: 'v', type: 'int', value: '3', changed: true },
              ] },
            ],
            heap: [numsObj, outObj('["3"]')],
          },
          {
            line: 12,
            note: 'Second iteration: `v` is 12, appended as `"12"`.',
            frames: [
              { func: 'main', vars: [numsVar] },
              { func: '(*List[int]).Map[string]', vars: [
                { name: 'l', type: '*List[int]', value: '0xc000010018', pointsTo: 'nums' },
                { name: 'f', type: 'func(int) string', value: 'func literal' },
                { name: 'out', type: '*List[string]', value: '0xc000010030', pointsTo: 'out' },
                { name: 'v', type: 'int', value: '12', changed: true },
              ] },
            ],
            heap: [numsObj, outObj('["3" "12"]')],
          },
          {
            line: 14,
            note: 'Returns the `*List[string]`. The receiver `nums` was not modified.',
            frames: [
              { func: 'main', vars: [numsVar] },
              { func: '(*List[int]).Map[string]', vars: [
                { name: 'l', type: '*List[int]', value: '0xc000010018', pointsTo: 'nums' },
                { name: 'out', type: '*List[string]', value: '0xc000010030', pointsTo: 'out' },
              ] },
            ],
            heap: [numsObj, outObj('["3" "12"]', false)],
          },
          {
            line: 20,
            note: '`strs.items` is a `[]string`, so `len(strs.items[1])` is the length of `"12"`. Prints `[3 12] 2`.',
            frames: [{ func: 'main', vars: [numsVar, { name: 'strs', type: '*List[string]', value: '0xc000010030', pointsTo: 'out', changed: true }] }],
            heap: [numsObj, outObj('["3" "12"]', false)],
            output: '[3 12] 2\n',
          },
        ],
      },
    },
    caption: md(
      "Two sets of type parameters meet in one call: `T` is fixed by the receiver's type (`List[int]`), and `U` is chosen per call (here inferred as `string`). The frame name `(*List[int]).Map[string]` is illustrative. Addresses are illustrative too, and heap placement is decided by escape analysis.",
    ),
  },
  internals: md(
    "### Spec (Go 1.27)",
    "- A method declaration may have a type parameter list after the method name: `func (r R) M[P C](...)`. This works for receivers of generic types (`*List[T]`) and of ordinary types (`Celsius`).\n- The receiver's type parameters and the method's type parameters share one scope, so their names must differ: `func (l *List[T]) Map[T any]` fails with `T redeclared in this block`.\n- Calls work like generic function calls: explicit `x.M[int](...)`, partially explicit, or fully inferred from arguments.\n- A generic method can be instantiated without calling it, as a method value (`f := nums.Map[bool]`) or method expression (`(*List[int]).Map[string]`).\n- **Interface methods may not declare type parameters**, and a generic method does not implement an interface method, even one whose signature would match after instantiation.\n- Using a generic method requires the `go` line in `go.mod` to be 1.27 or later.",
    "### Why interfaces are excluded",
    "Interface satisfaction is decided at run time too: a type assertion `x.(interface{ Map[U any](...) })` or a call through an interface would have to produce `Map[U]` for a `U` chosen at the call site, for a concrete type the compiler may never have seen together with that `U`. Go compiles generic code ahead of time and has no JIT, so it cannot create that instantiation on demand. Excluding generic methods from interfaces keeps method dispatch the simple table lookup it has always been. This is the same reason the original generics design (Go 1.18) left methods non-generic; Go 1.27 lifted the restriction only for the part that compiles statically.",
    "### gc implementation detail",
    "Each instantiation of a generic method is compiled like a generic function whose first parameter is the receiver, using GC-shape stenciling and dictionaries. Generic methods are not part of the type's run-time method set: on Go 1.27.5, `reflect.TypeOf(&List[int]{}).NumMethod()` counts `Push` but not `Map`. That is consistent with the rule that they never satisfy interfaces.",
  ),
  deepDive: md(
    "### Generic method or generic function?",
    "A generic method reads better when the operation clearly belongs to the type and callers chain it: `list.Map(f).Filter(g)`. A package-level generic function is still the right choice when the operation involves several types equally (`Union(a, b)`), when it should work on any type meeting a constraint rather than one specific type (`slices.Index`-style helpers over `~[]E`), or when the code must build with Go versions before 1.27.",
    "### rand.N, before and after",
    fence(`r := rand.New(rand.NewPCG(1, 2))
d := r.N(10 * time.Second) // Go 1.27: generic method, Int = time.Duration
n := rand.N(int64(100))      // Go 1.22+: package-level generic function`),
    "### What still isn't allowed",
    fence(`type Mapper interface {
	Map[U any](f func(int) U) []U // interface method must have no type parameters
}`, 'go'),
    "If you need polymorphism over a family of generic operations, make the interface itself generic (`type Mapper[U any] interface { Map(func(int) U) []U }`) so that each instantiation has ordinary methods.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"strconv"
)

type List[T any] struct {
	items []T
}

func (l *List[T]) Push(v T) { l.items = append(l.items, v) }

// Map is a generic method: it declares its own type parameter U.
func (l *List[T]) Map[U any](f func(T) U) *List[U] {
	out := &List[U]{}
	for _, v := range l.items {
		out.Push(f(v))
	}
	return out
}

type Celsius float64

// Methods of non-generic types can be generic too.
func (c Celsius) To[F ~float64](conv func(Celsius) F) F {
	return conv(c)
}

type Fahrenheit float64

func main() {
	nums := &List[int]{}
	nums.Push(7)
	nums.Push(120)

	strs := nums.Map(strconv.Itoa)
	fmt.Printf("%q\\n", strs.items)

	halves := nums.Map[float64](func(n int) float64 { return float64(n) / 2 })
	fmt.Println(halves.items)

	digits := nums.Map(strconv.Itoa).Map(func(s string) int { return len(s) })
	fmt.Println(digits.items)

	f := Celsius(100).To(func(c Celsius) Fahrenheit { return Fahrenheit(c*9/5 + 32) })
	fmt.Printf("%T %v\\n", f, f)

	isBig := nums.Map[bool]
	fmt.Println(isBig(func(n int) bool { return n > 100 }).items)
}`,
    expectedOutput: `["7" "120"]
[3.5 60]
[1 3]
main.Fahrenheit 212
[false true]`,
  },
  walkthrough: [
    { lines: [8, 12], text: "An ordinary generic type with an ordinary method: `Push` only uses the receiver's `T`." },
    { lines: [14, 21], text: "`Map[U any]` is a **generic method**: `U` is declared by the method. The result type `*List[U]` is another instantiation of the same generic type." },
    { lines: [23, 30], text: "Generic methods are not limited to generic types. `Celsius.To[F ~float64]` returns whatever float-based type the converter produces." },
    { lines: [37, 38], text: "`U` is inferred from `strconv.Itoa`'s type `func(int) string`, so `strs` is a `*List[string]`." },
    { lines: [40, 41], text: "Explicit type argument: `nums.Map[float64](...)`. The syntax mirrors generic function calls." },
    { lines: [43, 44], text: "Chaining: the first `Map` returns `*List[string]`, whose `Map` is instantiated with `U = int`. With only package-level functions this would read inside out: `MapList(MapList(nums, strconv.Itoa), ...)`." },
    { lines: [46, 47], text: "`F` is inferred as `Fahrenheit` from the function literal's result. 100 °C is 212 °F, and `%T` confirms the result kept its named type." },
    { lines: [49, 50], text: "`nums.Map[bool]` instantiates the generic method without calling it: a method value of type `func(func(int) bool) *List[bool]`, bound to `nums`." },
  ],
  mistakes: [
    {
      title: 'Expecting a generic method to satisfy an interface',
      wrong: `type Getter interface {
	Get() int
}

type Box struct{ v any }

func (b Box) Get[T any]() T { return b.v.(T) }

var g Getter = Box{v: 1}`,
      right: `func (b Box) Get() int { return b.v.(int) }

var g Getter = Box{v: 1}`,
      explanation: md(
        "Even though `Get[int]` would have the right shape, generic methods never implement interface methods:",
        fence(`./main.go:14:17: cannot use Box{…} (value of struct type Box) as Getter value in variable declaration: Box does not implement Getter (wrong type for method Get)
		have Get[T any]() T
		want Get() int`, 'text'),
        "Provide a non-generic method for the interface, or make the interface generic so each instantiation has ordinary methods.",
      ),
    },
    {
      title: 'Declaring type parameters on an interface method',
      wrong: `type Mapper interface {
	Map[U any](f func(int) U) []U
}`,
      right: `type Mapper[U any] interface {
	Map(f func(int) U) []U
}`,
      explanation: md(
        "Go 1.27 allows generic methods on concrete types only:",
        fence(`./main.go:4:5: interface method must have no type parameters
./main.go:4:25: undefined: U`, 'text'),
        "Move the type parameter to the interface type itself.",
      ),
    },
    {
      title: 'Reusing the receiver\'s type parameter name',
      wrong: `func (l *List[T]) Map[T any](f func(T) T) *List[T]`,
      right: `func (l *List[T]) Map[U any](f func(T) U) *List[U]`,
      explanation: md(
        "The receiver's and the method's type parameters live in the same scope:",
        fence(`./main.go:7:23: T redeclared in this block
	./main.go:7:15: other declaration of T`, 'text'),
      ),
    },
    {
      title: 'Building with a go.mod older than 1.27',
      wrong: `// go.mod
module example.com/app

go 1.26`,
      right: `// go.mod
module example.com/app

go 1.27`,
      explanation: md(
        "The language version comes from the `go` line, not from the toolchain you run. With Go 1.27.5 and `go 1.26` in go.mod:",
        fence(`./main.go:9:24: generic method requires go1.27 or later (-lang was set to go1.26; check go.mod)`, 'text'),
        "Raise the `go` line only if all your users build with Go 1.27 or later; libraries often keep a package-level generic function for older users.",
      ),
    },
  ],
  bestPractices: [
    "Use a generic method when the operation belongs to the type and benefits from chaining (`list.Map(f)`); keep package-level generic functions for operations over several types or over a constraint like `~[]E`.",
    "Name the method's type parameters differently from the receiver's (`T` for the element, `U`/`R` for the result).",
    "Don't design APIs that need interface methods with type parameters; make the interface generic instead.",
    "Remember the `go 1.27` requirement in go.mod before adding generic methods to a published library.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'Predict the output.',
      code: `package main

import "fmt"

type Pair[A any] struct {
	X, Y A
}

func (p Pair[A]) Apply[B any](f func(A) B) Pair[B] {
	return Pair[B]{f(p.X), f(p.Y)}
}

func main() {
	p := Pair[int]{2, 5}
	q := p.Apply(func(n int) string { return fmt.Sprint(n * n) })
	r := q.Apply[int](func(s string) int { return len(s) })
	fmt.Printf("%q %v\\n", q.X+q.Y, r)
}`,
      answer: `"425" {1 2}`,
      explanation: "`q` is a `Pair[string]` with `\"4\"` and `\"25\"`; concatenated that is `\"425\"`. `r` maps each string to its length: `{1 2}`.",
    },
    {
      kind: 'mcq',
      prompt: 'Which of these is **not** allowed in Go 1.27?',
      options: [
        '`func (l *List[T]) Map[U any](f func(T) U) *List[U]`',
        '`func (c Celsius) To[F ~float64](f func(Celsius) F) F`',
        '`type Conv interface { To[T any]() T }`',
        '`f := nums.Map[string]` (a method value)',
      ],
      answer: 2,
      explanation: "Interface methods must have no type parameters. Generic methods on generic and non-generic concrete types, and instantiated method values, are all allowed.",
    },
    {
      kind: 'findbug',
      prompt: 'This does not compile. Click the line the compiler rejects.',
      code: `package main

import "fmt"

type Box struct{ v any }

func (b Box) Get[T any]() T { return b.v.(T) }

func main() {
	b := Box{v: 42}
	fmt.Println(b.Get[int]())
	fmt.Println(b.Get())
}`,
      bugLines: [12],
      explanation: "`T` appears only in the result, so the call `b.Get()` gives inference nothing to work with: `in call to b.Get, cannot infer T`. Line 11 is fine because it supplies `[int]`.",
    },
    {
      kind: 'mcq',
      prompt: 'Why can\'t a generic method implement an interface method?',
      options: [
        'Because generic methods are always slower',
        'Because a call through an interface could need an instantiation chosen at run time, which ahead-of-time compilation cannot produce',
        'Because the gc compiler has a bug that will be fixed in Go 1.28',
        'Because interfaces cannot be used in generic code',
      ],
      answer: 1,
      explanation: "Dynamic dispatch would have to create `M[U]` for a type argument known only at the call site, for whatever concrete type is in the interface. Go has no run-time code generation, so the language excludes the case.",
    },
  ],
  exercises: [
    {
      id: 'l3-generic-methods-ex1',
      title: 'An Option type with generic Map and FlatMap',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "`Opt[T]` holds either a value (`Some`) or nothing (`None`). Add two **generic methods** (Go 1.27):",
        fence(`// Map applies f to the value if present; None stays None.
func (o Opt[T]) Map[U any](f func(T) U) Opt[U]

// FlatMap applies f, which may itself fail, if a value is present.
func (o Opt[T]) FlatMap[U any](f func(T) Opt[U]) Opt[U]`),
        "With them, callers can chain: `Some(\"42\").FlatMap(parse).Map(double).OrElse(-1)` gives `84`, and any `None` along the way makes the result `-1`. `Some`, `None` and `OrElse` are already written.",
      ),
      starter: `package main

import (
	"fmt"
	"strconv"
)

type Opt[T any] struct {
	v  T
	ok bool
}

func Some[T any](v T) Opt[T] { return Opt[T]{v: v, ok: true} }

func None[T any]() Opt[T] { return Opt[T]{} }

func (o Opt[T]) OrElse(def T) T {
	if o.ok {
		return o.v
	}
	return def
}

// TODO: Map[U any](f func(T) U) Opt[U]
func (o Opt[T]) Map[U any](f func(T) U) Opt[U] {
	return None[U]()
}

// TODO: FlatMap[U any](f func(T) Opt[U]) Opt[U]
func (o Opt[T]) FlatMap[U any](f func(T) Opt[U]) Opt[U] {
	return None[U]()
}

func parse(s string) Opt[int] {
	n, err := strconv.Atoi(s)
	if err != nil {
		return None[int]()
	}
	return Some(n)
}

func main() {
	double := func(n int) int { return n * 2 }
	fmt.Println(Some("42").FlatMap(parse).Map(double).OrElse(-1))
	fmt.Println(Some("x").FlatMap(parse).Map(double).OrElse(-1))
}`,
      solution: `package main

import (
	"fmt"
	"strconv"
)

type Opt[T any] struct {
	v  T
	ok bool
}

func Some[T any](v T) Opt[T] { return Opt[T]{v: v, ok: true} }

func None[T any]() Opt[T] { return Opt[T]{} }

func (o Opt[T]) OrElse(def T) T {
	if o.ok {
		return o.v
	}
	return def
}

func (o Opt[T]) Map[U any](f func(T) U) Opt[U] {
	if !o.ok {
		return None[U]()
	}
	return Some(f(o.v))
}

func (o Opt[T]) FlatMap[U any](f func(T) Opt[U]) Opt[U] {
	if !o.ok {
		return None[U]()
	}
	return f(o.v)
}

func parse(s string) Opt[int] {
	n, err := strconv.Atoi(s)
	if err != nil {
		return None[int]()
	}
	return Some(n)
}

func main() {
	double := func(n int) int { return n * 2 }
	fmt.Println(Some("42").FlatMap(parse).Map(double).OrElse(-1))
	fmt.Println(Some("x").FlatMap(parse).Map(double).OrElse(-1))
}`,
      hints: [
        "Both methods start the same way: if `!o.ok`, return `None[U]()`. The explicit `[U]` is needed because `None` has no arguments to infer from.",
        "`Map` wraps the result: `return Some(f(o.v))`. `Some`'s type argument is inferred from `f(o.v)`, which has type `U`.",
        "`FlatMap` does not wrap: `f` already returns an `Opt[U]`, so `return f(o.v)`.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"strings"
	"testing"
)

func TestMap(t *testing.T) {
	got := Some(3).Map(func(n int) string { return strings.Repeat("*", n) })
	if got.OrElse("none") != "***" {
		t.Fatalf("Some(3).Map = %q, want ***", got.OrElse("none"))
	}
	called := false
	n := None[int]().Map(func(int) string { called = true; return "x" })
	if n.OrElse("none") != "none" || called {
		t.Fatal("None.Map must not call f and must stay None")
	}
}

func TestFlatMap(t *testing.T) {
	double := func(n int) int { return n * 2 }
	if v := Some("42").FlatMap(parse).Map(double).OrElse(-1); v != 84 {
		t.Fatalf("chain = %d, want 84", v)
	}
	if v := Some("x").FlatMap(parse).Map(double).OrElse(-1); v != -1 {
		t.Fatalf("chain with bad input = %d, want -1", v)
	}
	if v := None[string]().FlatMap(parse).OrElse(-1); v != -1 {
		t.Fatalf("None.FlatMap = %d, want -1", v)
	}
}

func TestZeroIsNotNone(t *testing.T) {
	if v := Some(0).Map(func(n int) int { return n + 1 }).OrElse(-1); v != 1 {
		t.Fatalf("Some(0).Map(+1) = %d, want 1", v)
	}
}`,
      },
      expectedOutputDescription: 'All tests pass; `main` prints `84` and `-1`.',
    },
  ],
  summary: [
    'Go 1.27 lets a method declare its own type parameters: func (l *List[T]) Map[U any](f func(T) U) *List[U].',
    'Generic methods work on generic and non-generic types, with inferred or explicit type arguments, and as method values.',
    'Interface methods cannot have type parameters, and generic methods never implement interface methods.',
    'The restriction exists because dynamic dispatch would need instantiations that ahead-of-time compilation cannot create.',
    'The go line in go.mod must be 1.27 or later to use them.',
  ],
  furtherReading: [
    { title: 'Go 1.27 release notes: Changes to the language', url: 'https://go.dev/doc/go1.27#language', kind: 'official' },
    { title: 'Language spec: Method declarations', url: 'https://go.dev/ref/spec#Method_declarations', kind: 'spec' },
    { title: 'Package math/rand/v2 (Rand.N)', url: 'https://pkg.go.dev/math/rand/v2#Rand.N', kind: 'package' },
    { title: 'Type Parameters Proposal (original design; why methods were excluded in 2022)', url: 'https://go.googlesource.com/proposal/+/refs/heads/master/design/43651-type-parameters.md', kind: 'official' },
  ],
  glossary: ['generic-method', 'type-parameter', 'method-value', 'interface', 'type-inference-generics', 'go-mod', 'instantiation'],
  thinking: {
    model:
      'A generic method is a method that is also a template: it takes its own type parameters on top of the receiver\'s. It is called statically, through a known receiver type, which is exactly why it can never fill an interface slot: an interface call is resolved at run time, when it is too late to create a new instantiation.',
    questions: [
      'Does this operation read naturally as `x.Map(f)` on the receiver, or as `Map(x, f)`?',
      'Must it be reachable through an interface? If so, it cannot be generic.',
      'Which type parameters come from the receiver, and which are new to this method?',
      'Does the module\'s `go` line allow the feature?',
    ],
    approach: [
      'Write it first as a package-level generic function; that version always works.',
      'Turn it into a method when chaining on the receiver makes call sites clearer.',
      'Give the method\'s own type parameters fresh names distinct from the receiver\'s.',
      'If an interface must expose the behaviour, keep a non-generic method for the interface and a generic helper for typed callers.',
    ],
    rulesOfThumb: [
      'Interfaces never contain generic methods, and generic methods never satisfy interface methods.',
      'Prefer a package function when the operation could apply to many types, not just this receiver.',
      'Bump the `go` line in go.mod deliberately; it changes which toolchains can build your module.',
    ],
    misconceptions: [
      {
        myth: 'Adding a type parameter to a method keeps it in the type\'s method set for interfaces.',
        reality: 'Generic methods are callable directly but do not count toward implementing any interface.',
      },
    ],
    models: ['boundaries-and-contracts', 'name-the-tradeoff', 'small-interfaces'],
  },
}
