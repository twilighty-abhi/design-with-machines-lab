import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l3c.ts'

const traceCode = `package main

import (
	"cmp"
	"fmt"
)

func Max[T cmp.Ordered](a, b T) T {
	if a > b {
		return a
	}
	return b
}

func main() {
	x := Max(3, 7)
	y := Max("go", "c")
	z := Max[float64](2, 2.5)
	fmt.Println(x, y, z)
}`

export const lesson: Lesson = {
  id: 'l3-generics-first',
  moduleId: 'l3-m19-generics',
  title: 'Your first generic function',
  minutes: 12,
  objectives: [
    'Read and write a type parameter list: names, constraints and the shorthand `[T, U any]`',
    'Explain instantiation: supplying type arguments produces an ordinary, non-generic function',
    'Predict what function argument type inference infers, including for untyped constants',
    'Write generic Max and Map functions and know when explicit type arguments are required',
  ],
  skills: ['fundamentals', 'data-structures'],
  intro: md(
    "A generic function has a **type parameter list** in square brackets between its name and its ordinary parameters: `func Max[T cmp.Ordered](a, b T) T`. `T` is a type parameter: a placeholder for a type the caller chooses. `cmp.Ordered` is its **constraint**: the set of types `T` may be, here every type that supports `<` and `>`.",
    "Calling a generic function happens in two steps. First it is **instantiated**: each type parameter is replaced by a type argument, `Max[int]`, which yields a normal function `func(a, b int) int`. Then that function is called. You can write the type arguments yourself, `Max[int](3, 7)`, but usually the compiler **infers** them from the ordinary arguments, so `Max(3, 7)` is enough.",
    "This lesson builds two of the most common generic functions, `Max` and `Map`, and shows exactly what the compiler infers and when it needs your help.",
  ),
  analogy: md(
    "A generic function is a form with a blank: \"Maximum of two ____\". Instantiation fills in the blank (\"integers\"), giving a concrete form you can submit. Type inference is the clerk who looks at what you handed over, two integers, and fills in the blank for you. If you hand over nothing to look at, as in `Zero()`, the clerk cannot guess and you must fill it in yourself.",
  ),
  visual: {
    spec: {
      kind: 'exec',
      props: {
        title: 'Instantiation and inference, call by call',
        code: traceCode,
        steps: [
          {
            line: 16,
            note: "`Max(3, 7)`: both arguments are **untyped constants**. Inference gives them their default type, `int`, so `T = int` and the compiler instantiates `Max[int]`, an ordinary `func(a, b int) int`.",
            frames: [{ func: 'main', vars: [] }],
          },
          {
            line: 9,
            note: "Inside `Max[int]`, `a > b` is allowed because every type in `cmp.Ordered` supports `>`. 3 > 7 is false.",
            frames: [
              { func: 'main', vars: [] },
              { func: 'Max[int]', vars: [
                { name: 'a', type: 'int', value: '3', changed: true },
                { name: 'b', type: 'int', value: '7', changed: true },
              ] },
            ],
          },
          {
            line: 12,
            note: 'Returns `b`, 7. The result type is `T`, which is `int` in this instantiation.',
            frames: [
              { func: 'main', vars: [] },
              { func: 'Max[int]', vars: [
                { name: 'a', type: 'int', value: '3' },
                { name: 'b', type: 'int', value: '7' },
              ] },
            ],
          },
          {
            line: 17,
            note: "`x` is an `int`, not `any`. Next call: two untyped string constants, so `T = string` and the compiler instantiates `Max[string]`, a separate instantiation of the same source.",
            frames: [{ func: 'main', vars: [{ name: 'x', type: 'int', value: '7', changed: true }] }],
          },
          {
            line: 10,
            note: 'Strings compare byte-wise (lexically): "go" > "c" is true, so `a` is returned.',
            frames: [
              { func: 'main', vars: [{ name: 'x', type: 'int', value: '7' }] },
              { func: 'Max[string]', vars: [
                { name: 'a', type: 'string', value: '"go"', changed: true },
                { name: 'b', type: 'string', value: '"c"', changed: true },
              ] },
            ],
          },
          {
            line: 18,
            note: "`Max[float64](2, 2.5)` supplies the type argument **explicitly**, so no inference is needed; the untyped constant 2 is converted to `float64`. (Here inference would also pick `float64`, because untyped 2 and 2.5 together default to the \"larger\" kind.)",
            frames: [{ func: 'main', vars: [
              { name: 'x', type: 'int', value: '7' },
              { name: 'y', type: 'string', value: '"go"', changed: true },
            ] }],
          },
          {
            line: 12,
            note: '2 > 2.5 is false, so `b` (2.5) is returned.',
            frames: [
              { func: 'main', vars: [
                { name: 'x', type: 'int', value: '7' },
                { name: 'y', type: 'string', value: '"go"' },
              ] },
              { func: 'Max[float64]', vars: [
                { name: 'a', type: 'float64', value: '2', changed: true },
                { name: 'b', type: 'float64', value: '2.5', changed: true },
              ] },
            ],
          },
          {
            line: 19,
            note: 'Three instantiations, three result types. Prints `7 go 2.5`.',
            frames: [{ func: 'main', vars: [
              { name: 'x', type: 'int', value: '7' },
              { name: 'y', type: 'string', value: '"go"' },
              { name: 'z', type: 'float64', value: '2.5', changed: true },
            ] }],
            output: '7 go 2.5\n',
          },
        ],
      },
    },
    caption: md(
      "Each call instantiates `Max` with a type argument, shown in the frame name (`Max[int]`, `Max[string]`, `Max[float64]`). Two calls are inferred, one is explicit. Frame names are illustrative: the real compiled symbol names differ, and gc may share one machine-code body between instantiations with the same GC shape.",
    ),
  },
  internals: md(
    "### Spec: type parameter lists",
    "- Syntax: `[P1 C1, P2 C2]`. Parameters that share a constraint can be grouped: `[T, U any]` means both are `any`.\n- Type parameters are in scope in the signature and the body. They can appear in parameter types, the result type and local declarations (`var zero T`).\n- A constraint is any interface type. `any` allows every type. Inline forms such as `[T ~int | ~string]` are shorthand for `[T interface{ ~int | ~string }]`.",
    "### Spec: instantiation",
    "Instantiating `F[A1, A2]` substitutes each type argument for its type parameter and checks that every argument **satisfies** its constraint. The result is a non-generic function value. You can instantiate without calling: `maxInt := Max[int]` has type `func(int, int) int`.",
    "Type arguments can be given partially, from the left: `Map[int](xs, f)` fixes `T` and lets `U` be inferred. A generic function **must** be instantiated before it is used as a value: `f := Max` alone does not compile, because there is nothing to infer from.",
    "### Spec: function argument type inference",
    "The compiler unifies parameter types with argument types: `[]T` against `[]int` gives `T = int`. Untyped constants are considered last; if a type parameter only receives untyped constants, it gets their **default type**, using the largest kind among them (int < rune < float < complex). So `Max(2, 2.5)` infers `float64`. If a type parameter appears only in the result (as in `func Zero[T any]() T`), it cannot be inferred from a call. Inference also works when a generic function is assigned to a variable of a known function type: `var f func(int, int) int = Max`.",
    "### gc implementation detail",
    "The compiler instantiates generic code at compile time; there is no run-time lookup of types by name. gc groups instantiations by GC shape and passes a dictionary, so `Max[int]` and `Max[string]` get separate code (different shapes), while instantiations with pointer types share one body. Performance of simple generic functions is usually equivalent to hand-written code.",
  ),
  deepDive: md(
    "### Why square brackets?",
    "The design considered angle brackets (`Max<int>`) and parentheses. Angle brackets make `a, b = w < x, y > (z)` ambiguous without unbounded lookahead, and parentheses were confusing next to ordinary parameters. Square brackets parse unambiguously in nearly every position. See the [type parameters proposal](https://go.googlesource.com/proposal/+/refs/heads/master/design/43651-type-parameters.md) for the full discussion.",
    "### Passing generic functions as arguments",
    "Since Go 1.21, a generic function can be passed where a function type is expected and its type arguments are inferred from that type:",
    fence(`nums := []int{3, 1, 2}
slices.SortFunc(nums, cmp.Compare) // cmp.Compare[int] inferred`),
    "### Generic types are not inferred from constructors' results",
    "Inference only looks at arguments (and, for assignments, the target function type). `var s []int = Make()` will not infer `Make`'s type parameter from `[]int`; write `Make[int]()`.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"cmp"
	"fmt"
	"strconv"
)

func Max[T cmp.Ordered](a, b T) T {
	if a > b {
		return a
	}
	return b
}

func Map[T, U any](xs []T, f func(T) U) []U {
	out := make([]U, 0, len(xs))
	for _, x := range xs {
		out = append(out, f(x))
	}
	return out
}

func main() {
	fmt.Println(Max(3, 7))
	fmt.Println(Max("apple", "banana"))
	fmt.Println(Max(2, 2.5))

	words := Map([]int{1, 2, 3}, strconv.Itoa)
	fmt.Printf("%q\\n", words)

	lengths := Map([]string{"go", "gopher"}, func(s string) int { return len(s) })
	fmt.Println(lengths)

	halves := Map[int, float64]([]int{1, 3}, func(n int) float64 { return float64(n) / 2 })
	fmt.Println(halves)

	maxInt := Max[int]
	fmt.Printf("%T %d\\n", maxInt, maxInt(-1, -5))
}`,
    expectedOutput: `7
banana
2.5
["1" "2" "3"]
[2 6]
[0.5 1.5]
func(int, int) int -1`,
  },
  walkthrough: [
    { lines: [9, 14], text: "`Max` has one type parameter `T` constrained by `cmp.Ordered` (Go 1.21), which lists every integer, float and string type, including types defined on them. That constraint is what makes `a > b` legal." },
    { lines: [16, 22], text: "`Map` has two type parameters sharing the constraint `any`: the input element type `T` and the output element type `U`. `make([]U, 0, len(xs))` uses a type parameter like any other type." },
    { lines: [25, 27], text: "Inferred calls. `3, 7` infer `T = int`; two strings infer `string`; `2, 2.5` mixes untyped int and float constants, so `T` becomes `float64` and the result prints as `2.5`." },
    { lines: [29, 30], text: "`Map([]int{...}, strconv.Itoa)`: `[]T` unifies with `[]int` (T = int) and `func(T) U` with `func(int) string` (U = string). The result is a `[]string`, printed with `%q`." },
    { lines: [32, 33], text: "A function literal works the same way: `U` is inferred as `int` from its result type." },
    { lines: [35, 36], text: "Explicit type arguments `Map[int, float64]`. Not needed here, but this is the syntax you use when inference has nothing to go on." },
    { lines: [38, 39], text: "Instantiating without calling: `Max[int]` is an ordinary function value of type `func(int, int) int`." },
  ],
  mistakes: [
    {
      title: 'Using an operator the constraint does not allow',
      wrong: `func Max[T any](a, b T) T {
	if a > b {
		return a
	}
	return b
}`,
      right: `func Max[T cmp.Ordered](a, b T) T {
	if a > b {
		return a
	}
	return b
}`,
      explanation: md(
        "`any` includes types like slices and structs that have no `>`, so the body may not use it:",
        fence(`./main.go:6:5: invalid operation: a > b (type parameter T cannot use operator >)`, 'text'),
        "The constraint is a contract both ways: callers may only pass types in the set, and the body may only use operations every type in the set supports.",
      ),
    },
    {
      title: 'Expecting inference from the result type alone',
      wrong: `func Zero[T any]() T {
	var z T
	return z
}

fmt.Println(Zero())`,
      right: `fmt.Println(Zero[int]())`,
      explanation: md(
        "There are no arguments to unify with, so `T` cannot be inferred:",
        fence(`./main.go:11:18: in call to Zero, cannot infer T (declared at ./main.go:5:11)`, 'text'),
        "Supply the type argument explicitly.",
      ),
    },
    {
      title: 'Passing two different types for the same type parameter',
      wrong: `var x int = 1
var y int64 = 2
fmt.Println(Max(x, y))`,
      right: `fmt.Println(Max(int64(x), y))`,
      explanation: md(
        "`a` and `b` both have type `T`, and one instantiation has exactly one `T`. Go never converts between named numeric types implicitly, generics included:",
        fence(`./main.go:18:21: in call to Max, type int64 of y does not match inferred type int for T`, 'text'),
      ),
    },
    {
      title: 'Using a type argument outside the constraint',
      wrong: `Max[[]int](nil, nil)`,
      right: `slices.Compare(a, b) // compare slices element by element`,
      explanation: md(
        "The compiler checks each type argument against the constraint and tells you which terms it tried:",
        fence(`./main.go:19:18: []int does not satisfy cmp.Ordered ([]int missing in ~int | ~int8 | ~int16 | ~int32 | ~int64 | ~uint | ~uint8 | ~uint16 | ~uint32 | ~uint64 | ~uintptr | ~float32 | ~float64 | ~string)`, 'text'),
      ),
    },
  ],
  bestPractices: [
    "Name type parameters with a single capital letter (`T`, `K`, `V`, `E`) unless a longer name really helps; the standard library uses `S ~[]E, E any` for slices.",
    "Let inference do its job: write `Max(a, b)`, not `Max[int](a, b)`. Add explicit type arguments only when the compiler cannot infer them or when it clarifies an untyped constant.",
    "Order type parameters so that the ones callers may need to specify come first; partial instantiation fills them from the left.",
    "Use the standard constraints (`any`, `comparable`, `cmp.Ordered`) before defining your own.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'Which types are inferred? Predict the output.',
      code: `package main

import (
	"cmp"
	"fmt"
)

func Max[T cmp.Ordered](a, b T) T {
	if a > b {
		return a
	}
	return b
}

func main() {
	a := Max(4, 2)
	b := Max(4, 2.5)
	c := Max('a', 'b')
	fmt.Printf("%T %v\\n", a, a)
	fmt.Printf("%T %v\\n", b, b)
	fmt.Printf("%T %v\\n", c, c)
}`,
      answer: `int 4
float64 4
int32 98`,
      explanation: "Untyped constants get their default type, using the largest kind present: `4, 2` → `int`; `4, 2.5` → `float64` (4 prints as `4`); two rune constants → `rune`, which is an alias of `int32`, so `%T` prints `int32` and the value is 98 ('b').",
    },
    {
      kind: 'mcq',
      prompt: 'Given `func Map[T, U any](xs []T, f func(T) U) []U`, which line does **not** compile?',
      options: [
        '`Map([]int{1}, strconv.Itoa)`',
        '`Map[int]([]int{1}, strconv.Itoa)`',
        '`Map[int, string]([]int{1}, strconv.Itoa)`',
        '`f := Map` followed by `f([]int{1}, strconv.Itoa)`',
      ],
      answer: 3,
      explanation: "A generic function must be instantiated before it is used as a value, and `f := Map` gives the compiler nothing to infer from. The other three are a fully inferred call, a partial instantiation (U inferred) and a fully explicit one.",
    },
    {
      kind: 'findbug',
      prompt: 'One line fails to compile. Click it.',
      code: `package main

import "fmt"

func Last[T any](xs []T) T {
	var zero T
	if len(xs) == 0 {
		return zero
	}
	return xs[len(xs)-1]
}

func New[T any]() []T {
	return make([]T, 0)
}

func main() {
	fmt.Println(Last([]string{"a", "b"}))
	s := New()
	fmt.Println(len(s))
}`,
      bugLines: [19],
      explanation: "`New` has a type parameter that appears only in its result, so `New()` fails with `cannot infer T`. Write `New[int]()`. `Last` is fine: `T` is inferred from `[]string`.",
    },
    {
      kind: 'mcq',
      prompt: 'What is the type of `maxInt` after `maxInt := Max[int]` (with `Max[T cmp.Ordered](a, b T) T`)?',
      options: ['`func[T cmp.Ordered](T, T) T`', '`func(int, int) int`', '`any`', 'It does not compile'],
      answer: 1,
      explanation: "Instantiation produces an ordinary, non-generic function. Go has no generic function values: every function value has a concrete type.",
    },
  ],
  exercises: [
    {
      id: 'l3-generics-first-ex1',
      title: 'Map, Filter and Reduce',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "Implement three classic generic helpers:",
        fence(`// Map returns a new slice with f applied to each element.
func Map[T, U any](xs []T, f func(T) U) []U

// Filter returns the elements for which keep returns true, in order.
func Filter[T any](xs []T, keep func(T) bool) []T

// Reduce folds xs into an accumulator, starting from init.
func Reduce[T, A any](xs []T, init A, f func(A, T) A) A`),
        "Rules: never modify the input slice; `Map` must return a slice of the same length as `xs` (a non-nil empty slice for empty input is fine); `Reduce` on an empty slice returns `init`. The tests use them with ints, strings and a struct type, and chain them (sum of squares of even numbers).",
      ),
      starter: `package main

import "fmt"

func Map[T, U any](xs []T, f func(T) U) []U {
	// TODO
	return nil
}

func Filter[T any](xs []T, keep func(T) bool) []T {
	// TODO
	return nil
}

func Reduce[T, A any](xs []T, init A, f func(A, T) A) A {
	// TODO
	return init
}

func main() {
	nums := []int{1, 2, 3, 4, 5, 6}
	even := Filter(nums, func(n int) bool { return n%2 == 0 })
	squares := Map(even, func(n int) int { return n * n })
	sum := Reduce(squares, 0, func(acc, n int) int { return acc + n })
	fmt.Println(even, squares, sum)
}`,
      solution: `package main

import "fmt"

func Map[T, U any](xs []T, f func(T) U) []U {
	out := make([]U, 0, len(xs))
	for _, x := range xs {
		out = append(out, f(x))
	}
	return out
}

func Filter[T any](xs []T, keep func(T) bool) []T {
	var out []T
	for _, x := range xs {
		if keep(x) {
			out = append(out, x)
		}
	}
	return out
}

func Reduce[T, A any](xs []T, init A, f func(A, T) A) A {
	acc := init
	for _, x := range xs {
		acc = f(acc, x)
	}
	return acc
}

func main() {
	nums := []int{1, 2, 3, 4, 5, 6}
	even := Filter(nums, func(n int) bool { return n%2 == 0 })
	squares := Map(even, func(n int) int { return n * n })
	sum := Reduce(squares, 0, func(acc, n int) int { return acc + n })
	fmt.Println(even, squares, sum)
}`,
      hints: [
        "Each function is a plain `for _, x := range xs` loop; the type parameters only change the signature.",
        "In `Map`, preallocate with `make([]U, 0, len(xs))` and append. In `Filter`, append only when `keep(x)` is true.",
        "In `Reduce`, start with `acc := init` and replace it with `f(acc, x)` for each element. The accumulator type `A` can differ from `T` (for example counting string lengths into an int).",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"reflect"
	"strings"
	"testing"
)

type item struct {
	Name  string
	Price int
}

func TestMap(t *testing.T) {
	got := Map([]int{1, 2, 3}, func(n int) string { return strings.Repeat("x", n) })
	want := []string{"x", "xx", "xxx"}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("Map = %q, want %q", got, want)
	}
	if n := len(Map([]int{}, func(n int) int { return n })); n != 0 {
		t.Fatalf("Map on empty input has len %d, want 0", n)
	}
}

func TestFilter(t *testing.T) {
	in := []int{5, 2, 8, 1, 9}
	got := Filter(in, func(n int) bool { return n > 4 })
	want := []int{5, 8, 9}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("Filter = %v, want %v", got, want)
	}
	if !reflect.DeepEqual(in, []int{5, 2, 8, 1, 9}) {
		t.Fatalf("Filter modified its input: %v", in)
	}
	if got := Filter([]string{"a", "b"}, func(string) bool { return false }); len(got) != 0 {
		t.Fatalf("Filter keeping nothing = %v, want empty", got)
	}
}

func TestReduce(t *testing.T) {
	total := Reduce([]item{{"pen", 3}, {"book", 12}}, 0, func(acc int, it item) int { return acc + it.Price })
	if total != 15 {
		t.Fatalf("Reduce total = %d, want 15", total)
	}
	joined := Reduce([]string{"a", "b", "c"}, ">", func(acc string, s string) string { return acc + s })
	if joined != ">abc" {
		t.Fatalf("Reduce join = %q, want %q", joined, ">abc")
	}
	if got := Reduce([]int(nil), 42, func(acc, n int) int { return acc + n }); got != 42 {
		t.Fatalf("Reduce on empty = %d, want init 42", got)
	}
}

func TestChain(t *testing.T) {
	nums := []int{1, 2, 3, 4, 5, 6}
	even := Filter(nums, func(n int) bool { return n%2 == 0 })
	squares := Map(even, func(n int) int { return n * n })
	sum := Reduce(squares, 0, func(acc, n int) int { return acc + n })
	if sum != 56 {
		t.Fatalf("sum of squares of evens = %d, want 56", sum)
	}
}`,
      },
      expectedOutputDescription: 'All four tests pass; `main` prints `[2 4 6] [4 16 36] 56`.',
    },
  ],
  summary: [
    'A type parameter list `[T C]` goes between the function name and its parameters; each parameter has a constraint.',
    'Instantiation replaces type parameters with type arguments and yields an ordinary function, e.g. Max[int] is func(int, int) int.',
    'The compiler infers type arguments from ordinary arguments; untyped constants fall back to their default type.',
    'A type parameter that appears only in the result must be given explicitly: Zero[int]().',
    'The body may only use operations that every type in the constraint supports.',
  ],
  furtherReading: [
    { title: 'Tutorial: Getting started with generics', url: 'https://go.dev/doc/tutorial/generics', kind: 'tutorial' },
    { title: 'Language spec: Instantiations', url: 'https://go.dev/ref/spec#Instantiations', kind: 'spec' },
    { title: 'Language spec: Type inference', url: 'https://go.dev/ref/spec#Type_inference', kind: 'spec' },
    { title: 'Go blog: Everything You Always Wanted to Know About Type Inference', url: 'https://go.dev/blog/type-inference', kind: 'blog' },
    { title: 'Package cmp', url: 'https://pkg.go.dev/cmp', kind: 'package' },
  ],
  glossary: ['type-parameter', 'instantiation', 'type-inference-generics', 'type-constraint', 'untyped-constant', 'comparable'],
  thinking: {
    model:
      'A generic function is a function **template**: the type parameter list is a second set of inputs, filled with types instead of values. Instantiation fills them in and yields an ordinary function, so `Max[int]` is just `func(int, int) int`. The constraint is the contract: the body may use only what every allowed type can do.',
    questions: [
      'Which types should this work for, and what operations does the body need from them (`<`, `==`, methods)?',
      'Which constraint is the narrowest one that still allows those operations?',
      'Can the compiler infer every type argument from the ordinary arguments, or does one appear only in the result?',
      'Do all arguments for the same `T` really have one type, including untyped constants?',
    ],
    approach: [
      'Write the function for one concrete type and note the operations it uses.',
      'Replace that type with `T` and choose a constraint that permits exactly those operations (`any`, `comparable`, `cmp.Ordered`).',
      'Call it without type arguments and let inference work; add explicit `[int]` only where inference cannot see the type.',
      'Read each compile error as "this operation is not allowed for every type in the constraint" and widen the constraint or change the body.',
    ],
    rulesOfThumb: [
      'Start with the narrowest constraint the body needs; widening later is easy, narrowing breaks callers.',
      'A type parameter used only in the result must be written explicitly at the call: `Zero[int]()`.',
      'Untyped constants take their default type (`int`, `float64`) when nothing else fixes `T`.',
    ],
    misconceptions: [
      {
        myth: '`func Max[T any](a, b T) T` can compare with `>`.',
        reality: '`any` permits no ordering operators. The body compiles only with a constraint such as `cmp.Ordered`.',
      },
      {
        myth: 'A generic function chooses its behaviour by type at run time.',
        reality: 'There is one body for all type arguments and no specialisation by type; behaviour that should differ per type belongs in methods or function parameters.',
      },
    ],
    models: ['run-it-in-your-head', 'invariants-first', 'predict-then-check'],
  },
}
