import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l3c.ts'

export const lesson: Lesson = {
  id: 'l3-generics-why',
  moduleId: 'l3-m19-generics',
  title: 'Why generics',
  minutes: 12,
  objectives: [
    'Describe the two pre-generics workarounds, copy-per-type and any-plus-assertions, and what each costs',
    'Explain what a type parameter adds: one implementation, checked at compile time for every type argument',
    'Recall the main design choices of Go generics (Go 1.18): constraints are interfaces, no specialization, no operator overloading',
    'Choose between a generic function, an ordinary interface parameter and plain concrete code',
  ],
  skills: ['interfaces', 'data-structures'],
  intro: md(
    "Go shipped in 2012 without generics, and for ten years programmers who needed \"the same algorithm for many types\" had two options. They could **copy the code** once per type (`SumInts`, `SumFloat64s`, `ContainsString`...), or they could accept **`interface{}`** (now spelled `any`) and recover the real type at run time with type assertions. The first scales badly and drifts out of sync. The second gives up the compiler's help: a wrong type becomes a panic or an error at run time, and every value is boxed in an interface.",
    "Go 1.18 (March 2022) added **type parameters**. A function or type can declare a parameter list in square brackets, `func Sum[T Number](xs []T) T`, and the compiler checks every use against the **constraint** `Number`. You write the algorithm once; callers get a function that only accepts the types it can really handle, with no assertions and no boxing.",
    "Generics are not a replacement for interfaces. An interface parameter says \"I need a value with these methods, of any type, decided at run time\". A type parameter says \"I work for any type in this set, and the caller picks one at compile time\". This lesson is about telling those cases apart.",
  ),
  analogy: md(
    "Think of a cookie cutter. Before generics you either owned a separate cutter for every dough (copy-per-type), or one shapeless bag you stuffed any dough into and then checked what came out (`any`). A generic function is one cutter with a label on it, \"works on doughs that are rollable\": the label is the constraint, and the compiler refuses dough that doesn't match before you ever start baking.",
  ),
  visual: {
    spec: {
      kind: 'exec',
      props: {
        title: 'The any workaround: every element is an interface value',
        code: `package main

import "fmt"

func main() {
	box := []any{7, "seven"}
	n := box[0].(int)
	fmt.Println(n + 1)
	s, ok := box[0].(string)
	fmt.Printf("%q %v\\n", s, ok)
	nums := []int{7, 8}
	fmt.Println(nums[0] + 1)
}`,
        steps: [
          {
            line: 6,
            note: "`[]any` stores **interface values**: each element is a (dynamic type, value) pair. The compiler no longer knows that `box[0]` is an int.",
            frames: [{ func: 'main', vars: [{ name: 'box', type: '[]any', value: '[7 seven]', changed: true, pointsTo: 'arr' }] }],
            heap: [{ id: 'arr', label: '[2]any (backing array)', fields: [
              { name: '[0]', type: 'any', value: '(int, 7)' },
              { name: '[1]', type: 'any', value: '(string, "seven")' },
            ] }],
          },
          {
            line: 7,
            note: "To do arithmetic we must assert the type back. `box[0].(int)` checks the dynamic type **at run time**; it matches, so `n` is 7.",
            frames: [{ func: 'main', vars: [
              { name: 'box', type: '[]any', value: '[7 seven]', pointsTo: 'arr' },
              { name: 'n', type: 'int', value: '7', changed: true },
            ] }],
            heap: [{ id: 'arr', label: '[2]any (backing array)', fields: [
              { name: '[0]', type: 'any', value: '(int, 7)' },
              { name: '[1]', type: 'any', value: '(string, "seven")' },
            ] }],
          },
          {
            line: 8,
            note: 'Prints 8.',
            frames: [{ func: 'main', vars: [
              { name: 'box', type: '[]any', value: '[7 seven]', pointsTo: 'arr' },
              { name: 'n', type: 'int', value: '7' },
            ] }],
            heap: [{ id: 'arr', label: '[2]any (backing array)', fields: [
              { name: '[0]', type: 'any', value: '(int, 7)' },
              { name: '[1]', type: 'any', value: '(string, "seven")' },
            ] }],
            output: '8\n',
          },
          {
            line: 9,
            note: "A wrong guess compiles fine. The comma-ok form reports `ok == false` and gives the zero value; the single-result form `box[0].(string)` would **panic**. The compiler cannot help, because `any` admits every type.",
            frames: [{ func: 'main', vars: [
              { name: 'box', type: '[]any', value: '[7 seven]', pointsTo: 'arr' },
              { name: 'n', type: 'int', value: '7' },
              { name: 's', type: 'string', value: '""', changed: true },
              { name: 'ok', type: 'bool', value: 'false', changed: true },
            ] }],
            heap: [{ id: 'arr', label: '[2]any (backing array)', fields: [
              { name: '[0]', type: 'any', value: '(int, 7)' },
              { name: '[1]', type: 'any', value: '(string, "seven")' },
            ] }],
            output: '8\n',
          },
          {
            line: 10,
            note: 'Prints `"" false`.',
            frames: [{ func: 'main', vars: [
              { name: 'box', type: '[]any', value: '[7 seven]', pointsTo: 'arr' },
              { name: 'n', type: 'int', value: '7' },
              { name: 's', type: 'string', value: '""' },
              { name: 'ok', type: 'bool', value: 'false' },
            ] }],
            heap: [{ id: 'arr', label: '[2]any (backing array)', fields: [
              { name: '[0]', type: 'any', value: '(int, 7)' },
              { name: '[1]', type: 'any', value: '(string, "seven")' },
            ] }],
            output: '8\n"" false\n',
          },
          {
            line: 11,
            note: "A `[]int` stores plain ints: no type word per element, no assertion needed. Generics let you write code over `[]T` that keeps this representation for every `T`.",
            frames: [{ func: 'main', vars: [
              { name: 'box', type: '[]any', value: '[7 seven]', pointsTo: 'arr' },
              { name: 'n', type: 'int', value: '7' },
              { name: 's', type: 'string', value: '""' },
              { name: 'ok', type: 'bool', value: 'false' },
              { name: 'nums', type: '[]int', value: '[7 8]', changed: true, pointsTo: 'ints' },
            ] }],
            heap: [
              { id: 'arr', label: '[2]any (backing array)', fields: [
                { name: '[0]', type: 'any', value: '(int, 7)' },
                { name: '[1]', type: 'any', value: '(string, "seven")' },
              ] },
              { id: 'ints', label: '[2]int (backing array)', fields: [
                { name: '[0]', type: 'int', value: '7' },
                { name: '[1]', type: 'int', value: '8' },
              ] },
            ],
            output: '8\n"" false\n',
          },
          {
            line: 12,
            note: 'Prints 8. Same result, but the type was known at compile time.',
            frames: [{ func: 'main', vars: [
              { name: 'box', type: '[]any', value: '[7 seven]', pointsTo: 'arr' },
              { name: 'n', type: 'int', value: '7' },
              { name: 's', type: 'string', value: '""' },
              { name: 'ok', type: 'bool', value: 'false' },
              { name: 'nums', type: '[]int', value: '[7 8]', pointsTo: 'ints' },
            ] }],
            heap: [
              { id: 'arr', label: '[2]any (backing array)', fields: [
                { name: '[0]', type: 'any', value: '(int, 7)' },
                { name: '[1]', type: 'any', value: '(string, "seven")' },
              ] },
              { id: 'ints', label: '[2]int (backing array)', fields: [
                { name: '[0]', type: 'int', value: '7' },
                { name: '[1]', type: 'int', value: '8' },
              ] },
            ],
            output: '8\n"" false\n8\n',
          },
        ],
      },
    },
    caption: md(
      "Step through the `any` workaround. Each element of `[]any` is an interface value, shown here as a (type, value) pair; whether the value part needs a separate heap allocation is a gc implementation detail (small integers and many constants avoid it). The point is the **type check moved to run time**: line 9 compiles even though it can never succeed. Placement of the backing arrays is illustrative; escape analysis decides where they live.",
    ),
  },
  internals: md(
    "### What the language added (spec)",
    "- **Type parameters** on functions and on type declarations: `func F[T C](x T)`, `type List[T any] struct{...}`.\n- Every type parameter has a **constraint**, which is an interface type. The interface describes a **type set**: the types allowed as arguments. A type argument must be in that set.\n- Inside the function body you may only use operations that **every** type in the type set supports: `+` if all of them have `+`, `==` if all are comparable, methods if the constraint lists them.\n- Using a generic function with concrete type arguments is **instantiation**. The arguments are often **inferred** from ordinary arguments.",
    "### What Go deliberately left out",
    "- No specialization: you cannot write a separate body for `T = string`. (A type switch on `any(x)` is possible, but usually a sign the code should not be generic.)\n- No operator overloading: a user type gets `+` only if its underlying type has it.\n- No compile-time metaprogramming or variadic type parameters.\n- Interfaces with type terms (`int | float64`) can **only** be used as constraints, not as ordinary variable types.\n- Until Go 1.27, methods could not declare their own type parameters. Go 1.27 added generic methods (module 20), but interface methods still cannot have type parameters.",
    "### gc implementation detail: GC-shape stenciling",
    "The gc compiler does not generate one copy per type argument, and it does not box everything either. It generates one copy per **GC shape** (roughly: same size, alignment and pointer layout; all pointer types share one shape) and passes a hidden **dictionary** with the type-specific details. So `Sum[int]` and `Sum[float64]` get separate code, while `F[*A]` and `F[*B]` share code. This is why generic code is usually about as fast as hand-written code, and occasionally slower when method calls go through the dictionary. None of this is guaranteed by the spec.",
  ),
  deepDive: md(
    "### Generics, interfaces or neither?",
    "Use an **interface parameter** when the function only calls methods and does not care about the concrete type afterwards: `func Copy(dst io.Writer, src io.Reader)`. Making that generic (`func Copy[W io.Writer, R io.Reader](...)`) adds noise and gains nothing.",
    "Use a **type parameter** when the *same type* must flow in and out (`func Max[T cmp.Ordered](a, b T) T` returns a `T`, not an interface), when you need operators like `<` or `+`, or when you build containers (`Set[T]`, `Cache[K, V]`) whose element type the caller should see.",
    "Use **neither** when there is only one type today. Write concrete code first, and generalize when a second real use appears. The Go blog post [When To Use Generics](https://go.dev/blog/when-generics) puts it as: \"write code, don't design types\".",
    "### The standard library leans on generics",
    "Since Go 1.21 the `slices`, `maps` and `cmp` packages provide generic helpers (`slices.Sort`, `slices.Index`, `maps.Clone`, `cmp.Compare`) plus the built-ins `min` and `max`. Reach for these before writing your own.",
    fence(`slices.Contains([]string{"a", "b"}, "b") // true
slices.Max([]float64{1.5, 9, 3})        // 9
max(3, 7, 5)                             // 7 (built-in since Go 1.21)`),
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"slices"
)

// Option 1 before generics: one copy per type.
func SumInts(xs []int) int {
	t := 0
	for _, x := range xs {
		t += x
	}
	return t
}

// Option 2 before generics: any, with run-time type checks.
func SumAny(xs []any) (float64, error) {
	t := 0.0
	for i, x := range xs {
		switch v := x.(type) {
		case int:
			t += float64(v)
		case float64:
			t += v
		default:
			return 0, fmt.Errorf("element %d: unsupported type %T", i, x)
		}
	}
	return t, nil
}

// With generics: one function, checked at compile time.
type Number interface {
	~int | ~int64 | ~float64
}

func Sum[T Number](xs []T) T {
	var t T
	for _, x := range xs {
		t += x
	}
	return t
}

func main() {
	fmt.Println(SumInts([]int{1, 2, 3}))
	fmt.Println(SumAny([]any{1, 2.5, "3"}))
	fmt.Println(Sum([]int{1, 2, 3}))
	fmt.Println(Sum([]float64{1.5, 2.5}))
	fmt.Println(slices.Max([]string{"go", "rust", "c"}))
}`,
    expectedOutput: `6
0 element 2: unsupported type string
6
4
rust`,
  },
  walkthrough: [
    { lines: [8, 15], text: "The copy-per-type approach. It is fast and type-safe, but you need `SumInt64s`, `SumFloat64s` and so on, and a bug fix must be repeated in each copy." },
    { lines: [17, 31], text: "The `any` approach. One function accepts anything, so the type check moves to run time: a type switch, an error path for unsupported types, and a float64 result whatever the input was. Each argument is also converted to an interface value." },
    { lines: [33, 36], text: "`Number` is a **constraint**: an interface listing the types the function supports. `~int` means \"int or any type whose underlying type is int\" (covered in module 21)." },
    { lines: [38, 44], text: "`Sum[T Number]` declares a type parameter `T`. Inside the body `t += x` is allowed because every type in `Number` supports `+`. `var t T` is the zero value of whatever `T` turns out to be." },
    { lines: [47, 48], text: "The two old approaches: `SumAny` reports an error for the string element at run time, and returns `0` with it." },
    { lines: [49, 50], text: "`Sum` is called with `[]int` and `[]float64`. The compiler **infers** `T` from the argument, and the result type is `int` or `float64` respectively, not `any`. `Sum([]any{...})` would not compile." },
    { lines: [51, 51], text: "The standard library already has generic helpers: `slices.Max` works for any ordered element type, here strings (\"rust\" sorts after \"go\" and \"c\")." },
  ],
  mistakes: [
    {
      title: 'Expecting a generic function to accept a mix of types',
      wrong: `fmt.Println(Sum([]any{1, 2.5}))`,
      right: `fmt.Println(Sum([]float64{1, 2.5}))`,
      explanation: md(
        "A type parameter is instantiated with **one** type per call. `any` is not in `Number`'s type set, so the call is rejected at compile time:",
        fence(`./main.go:18:17: any does not satisfy Number`, 'text'),
        "If you genuinely need a heterogeneous collection, that is an interface (or `any`) problem, not a generics problem.",
      ),
    },
    {
      title: 'Using an any-based container and asserting the wrong type',
      wrong: `stack := []any{1, "two"}
top := stack[len(stack)-1].(int)`,
      right: `stack := []int{1, 2}
top := stack[len(stack)-1]`,
      explanation: md(
        "Nothing stops a string from entering an `[]any`, and the single-result assertion panics when it comes back out:",
        fence(`panic: interface conversion: interface {} is string, not int`, 'text'),
        "With a typed slice, or a generic `Stack[T]`, the wrong push is a compile error instead.",
      ),
    },
    {
      title: 'Making a function generic when an interface parameter is enough',
      wrong: `func Save[W io.Writer](w W, data []byte) error {
	_, err := w.Write(data)
	return err
}`,
      right: `func Save(w io.Writer, data []byte) error {
	_, err := w.Write(data)
	return err
}`,
      explanation: "Both compile and behave the same. The generic version only calls a method on `w` and never returns a `W`, so the type parameter adds syntax, longer error messages and possibly extra instantiations, with no extra safety. Prefer the plain interface.",
    },
  ],
  bestPractices: [
    "Start with concrete code. Introduce a type parameter when you are about to copy a function for a second type, or when an `any` API forces callers to assert.",
    "If a function only calls methods on its argument, take an interface, not a type parameter.",
    "Check `slices`, `maps`, `cmp` and the built-in `min`/`max` before writing your own generic helper.",
    "Keep constraints as loose as the body allows: `any` if you only move values around, `comparable` if you need `==`, `cmp.Ordered` if you need `<`.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'Which problem do type parameters solve that an `any` parameter does not?',
      options: [
        'Calling methods on values whose type is decided at run time',
        'Writing one function for many types while the compiler still checks each call and the result keeps its real type',
        'Storing values of different types in the same slice',
        'Avoiding all heap allocations',
      ],
      answer: 1,
      explanation: "With `any`, type errors surface at run time and results come back as `any`. A type parameter is fixed per call at compile time, so wrong types don't compile and `Sum([]int{...})` returns an `int`. Heterogeneous collections are still an interface job.",
    },
    {
      kind: 'predict',
      prompt: 'What does this print?',
      code: `package main

import "fmt"

type Number interface {
	~int | ~float64
}

func Sum[T Number](xs []T) T {
	var t T
	for _, x := range xs {
		t += x
	}
	return t
}

func main() {
	a := Sum([]int{7, 8})
	b := Sum([]float64{0.5, 0.25})
	fmt.Printf("%T %v\\n", a, a)
	fmt.Printf("%T %v\\n", b, b)
}`,
      answer: `int 15
float64 0.75`,
      explanation: "`T` is inferred separately for each call, and the result has that type: `int` for the first, `float64` for the second. Nothing is converted to `any`.",
    },
    {
      kind: 'mcq',
      prompt: 'Which statement about how the gc compiler implements generics is accurate?',
      options: [
        'The spec requires one full copy of the code per type argument',
        'Every type argument is boxed in an interface, like any',
        'gc generates code per GC shape and passes a dictionary; this is an implementation detail, not a spec guarantee',
        'Generic functions are interpreted at run time',
      ],
      answer: 2,
      explanation: "gc uses GC-shape stenciling with dictionaries: types with the same shape (for example all pointer types) share code. The spec says nothing about the strategy, so it may change.",
    },
    {
      kind: 'findbug',
      prompt: 'This stack compiles, but the program panics. Click the line that panics.',
      code: `package main

import "fmt"

func main() {
	var stack []any
	stack = append(stack, 1)
	stack = append(stack, "2")
	top := stack[len(stack)-1].(int)
	fmt.Println(top)
}`,
      bugLines: [9],
      explanation: "The assertion `.(int)` fails at run time because the top element is a string: `panic: interface conversion: interface {} is string, not int`. A `[]int` or a generic `Stack[int]` would have rejected `\"2\"` at compile time, on line 8.",
    },
  ],
  exercises: [
    {
      id: 'l3-generics-why-ex1',
      title: 'Replace three copies with one generic Contains',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "The starter has three nearly identical functions: `ContainsInt`, `ContainsString` and `ContainsFloat`. Replace them with **one** generic function:",
        fence(`func Contains[T comparable](xs []T, v T) bool`),
        "It reports whether `v` is in `xs`. `comparable` is the built-in constraint for types that support `==` (module 21 explains it). Delete the three old functions; `main` should call `Contains` for all three cases. The tests call `Contains` with ints, strings, floats and a struct type.",
      ),
      starter: `package main

import "fmt"

func ContainsInt(xs []int, v int) bool {
	for _, x := range xs {
		if x == v {
			return true
		}
	}
	return false
}

func ContainsString(xs []string, v string) bool {
	for _, x := range xs {
		if x == v {
			return true
		}
	}
	return false
}

func ContainsFloat(xs []float64, v float64) bool {
	for _, x := range xs {
		if x == v {
			return true
		}
	}
	return false
}

// TODO: write func Contains[T comparable](xs []T, v T) bool
// and use it below instead of the three copies.

func main() {
	fmt.Println(ContainsInt([]int{1, 2, 3}, 2))
	fmt.Println(ContainsString([]string{"a", "b"}, "c"))
	fmt.Println(ContainsFloat([]float64{0.5}, 0.5))
}`,
      solution: `package main

import "fmt"

// Contains reports whether v is present in xs.
func Contains[T comparable](xs []T, v T) bool {
	for _, x := range xs {
		if x == v {
			return true
		}
	}
	return false
}

func main() {
	fmt.Println(Contains([]int{1, 2, 3}, 2))
	fmt.Println(Contains([]string{"a", "b"}, "c"))
	fmt.Println(Contains([]float64{0.5}, 0.5))
}`,
      hints: [
        "Copy one of the existing bodies; only the signature changes. Put the type parameter list in square brackets after the name: `func Contains[T comparable](xs []T, v T) bool`.",
        "`==` is allowed on values of type `T` because the constraint is `comparable`. With `any` it would not compile.",
        "Callers don't need to write `Contains[int](...)`: the compiler infers `T` from the arguments.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import "testing"

type point struct{ X, Y int }

func TestContains(t *testing.T) {
	if !Contains([]int{1, 2, 3}, 2) {
		t.Error("Contains([1 2 3], 2) = false, want true")
	}
	if Contains([]int{1, 2, 3}, 4) {
		t.Error("Contains([1 2 3], 4) = true, want false")
	}
	if Contains([]string{"a", "b"}, "c") {
		t.Error("Contains([a b], c) = true, want false")
	}
	if !Contains([]float64{0.5, 1.5}, 1.5) {
		t.Error("Contains([0.5 1.5], 1.5) = false, want true")
	}
	if !Contains([]point{{1, 2}, {3, 4}}, point{3, 4}) {
		t.Error("Contains with structs = false, want true")
	}
	if Contains(nil, "x") {
		t.Error("Contains(nil, x) = true, want false")
	}
}`,
      },
      expectedOutputDescription: '`TestContains` passes; `Contains` works for ints, strings, floats and structs.',
    },
  ],
  summary: [
    'Before Go 1.18 you either copied code per type or used any and checked types at run time.',
    'A type parameter lets one implementation serve many types while the compiler checks every call.',
    'Constraints are interfaces that describe the set of allowed type arguments and the operations you may use.',
    'gc compiles generics by GC shape plus a dictionary; that is an implementation detail, not a spec rule.',
    'Prefer an interface parameter when you only call methods, and concrete code when there is only one type.',
  ],
  furtherReading: [
    { title: 'Go blog: An Introduction To Generics', url: 'https://go.dev/blog/intro-generics', kind: 'blog' },
    { title: 'Go blog: When To Use Generics', url: 'https://go.dev/blog/when-generics', kind: 'blog' },
    { title: 'Tutorial: Getting started with generics', url: 'https://go.dev/doc/tutorial/generics', kind: 'tutorial' },
    { title: 'Language spec: Type parameter declarations', url: 'https://go.dev/ref/spec#Type_parameter_declarations', kind: 'spec' },
  ],
  glossary: ['type-parameter', 'type-constraint', 'any', 'interface-value', 'type-assertion', 'gc-shape-stenciling', 'type-set'],
  thinking: {
    model:
      'Generics move a type check from run time to compile time: write the algorithm once with a placeholder type, and the compiler checks every call as if you had written a copy for that type. They pay off when the code is the same for many types and only the type differs.',
    questions: [
      'Would this code be identical, apart from the type name, for each type I need?',
      'Do I only call methods on the value? Then an ordinary interface parameter may be enough.',
      'Do I need operators like `<` or `+`, or to return the same type I was given?',
      'How many concrete types use this today, not hypothetically?',
    ],
    approach: [
      'Write the concrete version for one real type first.',
      'When a second or third type needs the same code, compare the copies and see what really varies.',
      'If only the type varies and you need its operations or must return that type, add a type parameter with the narrowest constraint.',
      'If only behaviour varies, accept an interface instead.',
      'Check that call sites still read naturally; type inference should make most explicit type arguments unnecessary.',
    ],
    rulesOfThumb: [
      'Containers and algorithms over elements (sets, Map/Filter, Max) are the natural home of generics.',
      'Start concrete; reach for generics on the second or third copy, not the first.',
      'A generic function over one type argument is still one type per call: it does not accept a mix like `[]any` does.',
    ],
    misconceptions: [
      {
        myth: 'Generics make code faster.',
        reality: 'The gc compiler shares code across types with the same GC shape and passes a dictionary, so a generic call can be as fast as or slower than the concrete version. Measure if it matters.',
      },
      {
        myth: '`func F[T any](x T)` is the same as `func F(x any)`.',
        reality: 'With a type parameter the type is fixed per call and checked by the compiler, and the result can be `T`; with `any` you lose the type and must assert it back at run time.',
      },
    ],
    models: ['simplest-thing-then-evolve', 'name-the-tradeoff', 'small-interfaces'],
  },
}
