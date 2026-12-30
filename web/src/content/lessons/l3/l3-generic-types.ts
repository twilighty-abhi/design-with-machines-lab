import type { Lesson } from '../../../types/content.ts'
import type { ExecHeapObject, ExecVar } from '../../../types/viz.ts'
import { fence, md } from './md-l3c.ts'

const traceCode = `package main

import "fmt"

type Stack[T any] struct {
	items []T
}

func (s *Stack[T]) Push(v T) {
	s.items = append(s.items, v)
}

func (s *Stack[T]) Pop() (T, bool) {
	var zero T
	if len(s.items) == 0 {
		return zero, false
	}
	v := s.items[len(s.items)-1]
	s.items = s.items[:len(s.items)-1]
	return v, true
}

func main() {
	var s Stack[string]
	s.Push("a")
	s.Push("b")
	top, ok := s.Pop()
	fmt.Println(top, ok, len(s.items))
	_, ok = (&Stack[int]{}).Pop()
	fmt.Println(ok)
}`

const sVar = (items: string, changed = false): ExecVar => ({ name: 's', type: 'Stack[string]', value: `{items:${items}}`, addr: '0xc000010018', changed, ...(items === '[]' ? {} : { pointsTo: 'arr' }) })
const arr = (fields: [string, string][]): ExecHeapObject => ({ id: 'arr', label: 'backing array of s.items', fields: fields.map(([n, v]) => ({ name: n, type: 'string', value: v })) })
const recv: ExecVar = { name: 's', type: '*Stack[string]', value: '0xc000010018', pointsTo: '0xc000010018' }

export const lesson: Lesson = {
  id: 'l3-generic-types',
  moduleId: 'l3-m20-generic-functions-types',
  title: 'Generic types and their methods',
  minutes: 14,
  objectives: [
    'Declare generic struct, slice and map types such as Stack[T] and Set[T comparable]',
    'Write methods on generic types, repeating the receiver\'s type parameters without constraints',
    'Instantiate generic types explicitly and use their zero values',
    'Return the zero value of a type parameter correctly and choose constraints per type, not per method',
    'Recognize generic type aliases (fully supported since Go 1.24)',
  ],
  skills: ['data-structures'],
  intro: md(
    "Type parameters are not only for functions. A **generic type** declares parameters on the type itself: `type Stack[T any] struct { items []T }`. `Stack` on its own is not a type you can use; `Stack[int]` and `Stack[string]` are. Each instantiation is a distinct, ordinary type with the element type baked in, so a `Stack[int]` cannot accidentally receive a string.",
    "This is what finally gives Go typed containers outside the built-in slices, maps and channels: stacks, queues, sets, caches, trees and result types that keep their element type visible to the compiler and to the reader.",
    "Methods on a generic type use the type's parameters through the receiver: `func (s *Stack[T]) Push(v T)`. This lesson covers those methods. Methods that declare **additional** type parameters of their own are new in Go 1.27 and get the next lesson.",
  ),
  analogy: md(
    "A generic type is a mould for storage boxes with a slot for a label. `Stack[string]` is a box cast from the mould with \"strings only\" moulded in: not a sticker you can peel off later, but part of the box's shape. Every box from the mould has the same lid and hinges (the methods), and each one only fits what its label says.",
  ),
  visual: {
    spec: {
      kind: 'exec',
      props: {
        title: 'A Stack[string] and a Stack[int]',
        code: traceCode,
        steps: [
          {
            line: 24,
            note: "`Stack[string]` is an instantiated type. Its zero value is ready to use: `items` is a nil `[]string`.",
            frames: [{ func: 'main', vars: [{ name: 's', type: 'Stack[string]', value: '{items:[]}', addr: '0xc000010018', changed: true }] }],
          },
          {
            line: 10,
            note: "`s.Push(\"a\")` calls `(*Stack[string]).Push` with `&s` (Go takes the address automatically because `s` is addressable). `T` is `string` throughout the method. `append` allocates a backing array.",
            frames: [
              { func: 'main', vars: [sVar('[a]', true)] },
              { func: '(*Stack[string]).Push', vars: [recv, { name: 'v', type: 'string', value: '"a"', changed: true }] },
            ],
            heap: [arr([['[0]', '"a"']])],
          },
          {
            line: 26,
            note: "After the second push `s.items` is `[a b]`. Whether `append` reused or replaced the backing array is a runtime detail; the picture shows one array for simplicity.",
            frames: [{ func: 'main', vars: [sVar('[a b]', true)] }],
            heap: [arr([['[0]', '"a"'], ['[1]', '"b"']])],
          },
          {
            line: 18,
            note: "In `Pop`, `var zero T` declares the zero value of whatever `T` is: here `\"\"`. The stack is not empty, so we take the last element.",
            frames: [
              { func: 'main', vars: [sVar('[a b]')] },
              { func: '(*Stack[string]).Pop', vars: [recv, { name: 'zero', type: 'string', value: '""', changed: true }, { name: 'v', type: 'string', value: '"b"', changed: true }] },
            ],
            heap: [arr([['[0]', '"a"'], ['[1]', '"b"']])],
          },
          {
            line: 19,
            note: 'Reslicing shrinks `len` to 1. The backing array still holds "b" at index 1, but it is no longer part of the slice.',
            frames: [
              { func: 'main', vars: [sVar('[a]', true)] },
              { func: '(*Stack[string]).Pop', vars: [recv, { name: 'zero', type: 'string', value: '""' }, { name: 'v', type: 'string', value: '"b"' }] },
            ],
            heap: [arr([['[0]', '"a"'], ['[1]', '"b"']])],
          },
          {
            line: 28,
            note: 'Back in `main`, `top` is a `string` (no assertion needed). Prints `b true 1`.',
            frames: [{ func: 'main', vars: [sVar('[a]'), { name: 'top', type: 'string', value: '"b"', changed: true }, { name: 'ok', type: 'bool', value: 'true', changed: true }] }],
            heap: [arr([['[0]', '"a"'], ['[1]', '"b"']])],
            output: 'b true 1\n',
          },
          {
            line: 16,
            note: "`Stack[int]` is a different type built from the same declaration. For it, `var zero T` is `0`. The new stack is empty, so `Pop` returns `(0, false)`.",
            frames: [
              { func: 'main', vars: [sVar('[a]'), { name: 'top', type: 'string', value: '"b"' }, { name: 'ok', type: 'bool', value: 'true' }] },
              { func: '(*Stack[int]).Pop', vars: [{ name: 's', type: '*Stack[int]', value: '0xc000010030' }, { name: 'zero', type: 'int', value: '0', changed: true }] },
            ],
            heap: [arr([['[0]', '"a"'], ['[1]', '"b"']])],
            output: 'b true 1\n',
          },
          {
            line: 30,
            note: 'Prints `false`.',
            frames: [{ func: 'main', vars: [sVar('[a]'), { name: 'top', type: 'string', value: '"b"' }, { name: 'ok', type: 'bool', value: 'false', changed: true }] }],
            heap: [arr([['[0]', '"a"'], ['[1]', '"b"']])],
            output: 'b true 1\nfalse\n',
          },
        ],
      },
    },
    caption: md(
      "Each instantiation gets its own method set: `(*Stack[string]).Pop` and `(*Stack[int]).Pop` return different types and different zero values. Addresses are illustrative, and whether `s` and its backing array live on the stack or heap is up to escape analysis.",
    ),
  },
  internals: md(
    "### Spec: generic type declarations",
    "- `type Name[P C, ...] TypeLiteral` declares a generic type. The underlying type can be anything: a struct, `[]T`, `map[K]V`, a function type.\n- A generic type must be instantiated wherever it is used as a type: `Stack[int]`, `*Stack[string]`, `[]Pair[string, int]`. Its type arguments must satisfy the constraints.\n- Two instantiations are identical types only if their type arguments are identical: `Stack[int]` and `Stack[int64]` are unrelated types.\n- There is no inference for type arguments of a generic **type**. `Pair{\"a\", 1}` does not compile; write `Pair[string, int]{\"a\", 1}` or provide a generic constructor function, whose arguments can be inferred.",
    "### Spec: methods on generic types",
    "- The receiver repeats the type parameters by name, without constraints: `func (s *Stack[T]) Push(v T)`. The names may differ from the declaration (`func (s *Stack[E]) ...`) but the count must match. The constraint always comes from the type declaration.\n- Every method of a generic type is available on every instantiation, so a method cannot require a stricter constraint than the type has. A `Contains` method needing `==` forces `Stack[T comparable]` for the whole type, or else a separate generic function.\n- `var zero T` (or `*new(T)`) is the way to write \"the zero value of T\". `nil` is not valid for an arbitrary `T`.",
    "### Generic type aliases (Go 1.24)",
    "An alias can now have its own type parameters: `type List[T any] = []T`. Non-generic aliases of instantiated types (`type IntSet = Set[int]`) have worked since Go 1.18. Generic aliases were behind a GOEXPERIMENT in Go 1.23 and are fully supported since Go 1.24.",
    "### gc implementation detail",
    "Methods of a generic type are compiled per GC shape, like generic functions. `Stack[*A]` and `Stack[*B]` share method code; `Stack[int]` and `Stack[string]` do not. The runtime type descriptors for `Stack[int]` and `Stack[string]` are separate, which is why `%T` prints `main.Stack[int]`.",
  ),
  deepDive: md(
    "### Constructors and inference",
    "Because type arguments of types are never inferred, libraries usually pair a generic type with a generic constructor function whose arguments drive inference:",
    fence(`func NewPair[K comparable, V any](k K, v V) Pair[K, V] {
	return Pair[K, V]{Key: k, Val: v}
}

p := NewPair("age", 42) // Pair[string, int]`),
    "### Map-based types",
    "A set is commonly a map with empty-struct values. The key type needs `comparable`, so the constraint lives on the type:",
    fence(`type Set[T comparable] map[T]struct{}

func (s Set[T]) Add(v T)      { s[v] = struct{}{} }
func (s Set[T]) Has(v T) bool { _, ok := s[v]; return ok }`),
    "Because the underlying type is a map, `Set[T]` methods can use a value receiver and still mutate the contents, but the zero value is a nil map: `Add` on it panics. Provide a constructor (`make(Set[T])`) or use a struct wrapping the map and initialize lazily.",
    "### Embedding and generic types",
    "A struct may embed an instantiated generic type (`struct{ Stack[int] }`), which promotes its methods. You cannot embed a bare type parameter (`struct{ T }` inside a generic type is not allowed).",
  ),
  example: {
    runnable: true,
    code: `package main

import "fmt"

type Stack[T any] struct {
	items []T
}

func (s *Stack[T]) Push(v T) {
	s.items = append(s.items, v)
}

func (s *Stack[T]) Pop() (T, bool) {
	var zero T
	if len(s.items) == 0 {
		return zero, false
	}
	v := s.items[len(s.items)-1]
	s.items = s.items[:len(s.items)-1]
	return v, true
}

func (s *Stack[T]) Len() int { return len(s.items) }

type Pair[K comparable, V any] struct {
	Key K
	Val V
}

func (p Pair[K, V]) String() string {
	return fmt.Sprintf("%v=%v", p.Key, p.Val)
}

func main() {
	var ints Stack[int]
	ints.Push(1)
	ints.Push(2)
	v, ok := ints.Pop()
	fmt.Println(v, ok, ints.Len())

	words := &Stack[string]{}
	words.Push("go")
	w, ok := words.Pop()
	fmt.Printf("%q %v\\n", w, ok)
	w, ok = words.Pop()
	fmt.Printf("%q %v\\n", w, ok)

	p := Pair[string, int]{"age", 42}
	fmt.Println(p)
	fmt.Printf("%T %T\\n", ints, p)
}`,
    expectedOutput: `2 true 1
"go" true
"" false
age=42
main.Stack[int] main.Pair[string,int]`,
  },
  walkthrough: [
    { lines: [5, 7], text: "`Stack[T any]` is a generic struct type. The field `items []T` uses the type parameter." },
    { lines: [9, 11], text: "The receiver `*Stack[T]` names the type parameter again, **without** a constraint. Inside, `T` means the same type the stack was instantiated with." },
    { lines: [13, 21], text: "`Pop` returns `(T, bool)`. `var zero T` is the only general way to produce \"no value\" for an arbitrary `T`; `return nil, false` would not compile, because `T` may be `int`." },
    { lines: [25, 32], text: "`Pair` has two type parameters with different constraints. Its `String` method makes every instantiation a `fmt.Stringer`." },
    { lines: [35, 39], text: "The zero value of `Stack[int]` is usable at once. After two pushes and a pop: `2 true 1`." },
    { lines: [41, 46], text: "`&Stack[string]{}` is a composite literal of an instantiated type. The second `Pop` hits the empty case and returns `\"\"` and `false`." },
    { lines: [48, 50], text: "Type arguments of a type must be written: `Pair[string, int]{...}`. `%T` shows the instantiated names; note `fmt` prints `Pair[string,int]` without a space." },
  ],
  mistakes: [
    {
      title: 'Using a generic type without type arguments',
      wrong: `p := Pair{"age", 42}`,
      right: `p := Pair[string, int]{"age", 42}`,
      explanation: md(
        "Type arguments are inferred for function calls, never for composite literals of generic types:",
        fence(`./main.go:31:7: cannot use generic type Pair[K comparable, V any] without instantiation`, 'text'),
        "Write them out, or add a constructor function like `NewPair(k, v)` whose arguments can be inferred.",
      ),
    },
    {
      title: 'Repeating the constraint in the receiver',
      wrong: `func (s *Stack[T any]) Push(v T) {
	s.items = append(s.items, v)
}`,
      right: `func (s *Stack[T]) Push(v T) {
	s.items = append(s.items, v)
}`,
      explanation: md(
        "The receiver only names the type parameters; the constraint is fixed by the type declaration. Writing it again is a syntax error:",
        fence(`./main.go:9:18: syntax error: unexpected name any, expected ]`, 'text'),
      ),
    },
    {
      title: 'Returning nil for a type parameter',
      wrong: `func (s *Stack[T]) Pop() T {
	if len(s.items) == 0 {
		return nil
	}
	return s.items[0]
}`,
      right: `func (s *Stack[T]) Pop() (T, bool) {
	var zero T
	if len(s.items) == 0 {
		return zero, false
	}
	return s.items[0], true
}`,
      explanation: md(
        "`nil` is not a value of every type in `any` (it isn't an `int` or a `string`):",
        fence(`./main.go:20:10: cannot use nil as T value in return statement`, 'text'),
        "Return the zero value, and add a `bool` (or an error) so callers can tell \"empty\" from a stored zero.",
      ),
    },
    {
      title: 'A method that needs a stricter constraint than the type',
      wrong: `type Stack[T any] struct{ items []T }

func (s *Stack[T]) Contains(v T) bool {
	for _, x := range s.items {
		if x == v {
			return true
		}
	}
	return false
}`,
      right: `// Either constrain the whole type...
type Stack[T comparable] struct{ items []T }

// ...or keep Stack[T any] and write a function:
func Contains[T comparable](s *Stack[T], v T) bool { /* ... */ }`,
      explanation: md(
        "Methods cannot tighten the type's constraint, and `any` includes types without `==`:",
        fence(`./main.go:11:6: invalid operation: x == v (incomparable types in type set)`, 'text'),
        "Choose the constraint the type really needs. If only one operation needs more, a package-level generic function keeps the type flexible.",
      ),
    },
  ],
  bestPractices: [
    "Constrain a generic type as loosely as its methods allow; a `Stack` needs only `any`, a `Set` needs `comparable` for its map keys.",
    "Make the zero value useful (nil slices append fine), or provide a `New...` constructor when it cannot be (maps must be made).",
    "Return `(T, bool)` or `(T, error)` from accessors that can fail, so a stored zero value is distinguishable from \"nothing there\".",
    "Provide a generic constructor when callers would otherwise have to spell out several type arguments.",
    "Don't wrap a slice or map in a generic type just to add one method; a generic function over `[]T` (or the `slices`/`maps` packages) is often enough.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'Predict the output.',
      code: `package main

import "fmt"

type Box[T any] struct {
	v   T
	set bool
}

func (b *Box[T]) Put(v T) { b.v, b.set = v, true }

func (b Box[T]) Get() (T, bool) { return b.v, b.set }

func main() {
	var a Box[int]
	var s Box[string]
	s.Put("hi")
	x, ok1 := a.Get()
	y, ok2 := s.Get()
	fmt.Println(x, ok1, y, ok2)
	fmt.Printf("%T\\n", s)
}`,
      answer: `0 false hi true
main.Box[string]`,
      explanation: "`a` is a zero `Box[int]`, so `Get` returns `0, false`. `s` received a value through the pointer-receiver `Put` (Go takes `&s` automatically). `%T` prints the instantiated type name.",
    },
    {
      kind: 'mcq',
      prompt: 'How do you write the receiver of a method on `type Cache[K comparable, V any] struct{...}`?',
      options: [
        '`func (c *Cache[K comparable, V any]) Get(k K) V`',
        '`func (c *Cache) Get(k K) V`',
        '`func (c *Cache[K, V]) Get(k K) V`',
        '`func[K comparable, V any] (c *Cache[K, V]) Get(k K) V`',
      ],
      answer: 2,
      explanation: "The receiver lists the type parameter names only. The constraints come from the type declaration and may not be repeated.",
    },
    {
      kind: 'findbug',
      prompt: 'Which line fails to compile?',
      code: `package main

import "fmt"

type Queue[T any] struct {
	items []T
}

func (q *Queue[T]) Enqueue(v T) {
	q.items = append(q.items, v)
}

func main() {
	q := Queue[string]{}
	q.Enqueue("a")
	var r Queue
	fmt.Println(len(q.items), r)
}`,
      bugLines: [16],
      explanation: "`Queue` must be instantiated wherever it is used as a type: `var r Queue[string]`. The compiler reports `cannot use generic type Queue[T any] without instantiation`.",
    },
    {
      kind: 'mcq',
      prompt: 'Are `Stack[int]` and `Stack[int64]` assignable to each other?',
      options: [
        'Yes, both have integer elements',
        'Yes, if you use a conversion',
        'No: they are distinct types, and their underlying struct types differ (`[]int` vs `[]int64` fields), so not even a conversion works',
        'Only if Stack is declared with `~int`',
      ],
      answer: 2,
      explanation: "Each instantiation is its own named type. A conversion between two struct types requires identical underlying types (ignoring tags), and `struct{ items []int }` is not `struct{ items []int64 }`.",
    },
  ],
  exercises: [
    {
      id: 'l3-generic-types-ex1',
      title: 'A generic Set',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "Implement a set type backed by a map:",
        fence(`type Set[T comparable] struct {
	m map[T]struct{}
}

func NewSet[T comparable](items ...T) *Set[T]
func (s *Set[T]) Add(v T)
func (s *Set[T]) Has(v T) bool
func (s *Set[T]) Remove(v T)
func (s *Set[T]) Len() int
func Union[T comparable](a, b *Set[T]) *Set[T]`),
        "`NewSet` returns a set containing `items` (duplicates count once). The **zero value** `var s Set[int]` must also be usable: `Add` must create the map lazily if it is nil, and `Has`, `Remove` and `Len` must work on a nil map (reading or deleting from a nil map is fine in Go). `Union` returns a new set and must not modify `a` or `b`.",
      ),
      starter: `package main

import "fmt"

type Set[T comparable] struct {
	m map[T]struct{}
}

func NewSet[T comparable](items ...T) *Set[T] {
	// TODO
	return &Set[T]{}
}

func (s *Set[T]) Add(v T) {
	// TODO (create s.m if it is nil)
}

func (s *Set[T]) Has(v T) bool {
	// TODO
	return false
}

func (s *Set[T]) Remove(v T) {
	// TODO
}

func (s *Set[T]) Len() int {
	// TODO
	return 0
}

func Union[T comparable](a, b *Set[T]) *Set[T] {
	// TODO
	return &Set[T]{}
}

func main() {
	s := NewSet("go", "rust", "go")
	fmt.Println(s.Len(), s.Has("go"), s.Has("c"))
}`,
      solution: `package main

import "fmt"

type Set[T comparable] struct {
	m map[T]struct{}
}

func NewSet[T comparable](items ...T) *Set[T] {
	s := &Set[T]{}
	for _, v := range items {
		s.Add(v)
	}
	return s
}

func (s *Set[T]) Add(v T) {
	if s.m == nil {
		s.m = make(map[T]struct{})
	}
	s.m[v] = struct{}{}
}

func (s *Set[T]) Has(v T) bool {
	_, ok := s.m[v]
	return ok
}

func (s *Set[T]) Remove(v T) {
	delete(s.m, v)
}

func (s *Set[T]) Len() int {
	return len(s.m)
}

func Union[T comparable](a, b *Set[T]) *Set[T] {
	out := &Set[T]{}
	for v := range a.m {
		out.Add(v)
	}
	for v := range b.m {
		out.Add(v)
	}
	return out
}

func main() {
	s := NewSet("go", "rust", "go")
	fmt.Println(s.Len(), s.Has("go"), s.Has("c"))
}`,
      hints: [
        "Store members as map keys with `struct{}{}` values: `s.m[v] = struct{}{}`. `comparable` on the type is what allows `T` as a map key.",
        "Lazy initialization: in `Add`, `if s.m == nil { s.m = make(map[T]struct{}) }`. Lookups, `delete` and `len` on a nil map are all safe.",
        "`Union` is a generic function, not a method: create an empty `&Set[T]{}` and `Add` every key from `a.m` and `b.m`.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import "testing"

func TestNewSetAndHas(t *testing.T) {
	s := NewSet("go", "rust", "go")
	if s.Len() != 2 {
		t.Fatalf("Len = %d, want 2", s.Len())
	}
	if !s.Has("go") || !s.Has("rust") || s.Has("c") {
		t.Fatal("Has gives wrong answers")
	}
}

func TestZeroValue(t *testing.T) {
	var s Set[int]
	if s.Len() != 0 || s.Has(1) {
		t.Fatal("zero Set should be empty")
	}
	s.Remove(1)
	s.Add(1)
	s.Add(2)
	s.Add(1)
	if s.Len() != 2 || !s.Has(2) {
		t.Fatalf("after adds, Len = %d", s.Len())
	}
	s.Remove(1)
	if s.Has(1) || s.Len() != 1 {
		t.Fatal("Remove did not remove")
	}
}

type point struct{ X, Y int }

func TestUnion(t *testing.T) {
	a := NewSet(point{0, 0}, point{1, 1})
	b := NewSet(point{1, 1}, point{2, 2})
	u := Union(a, b)
	if u.Len() != 3 {
		t.Fatalf("Union Len = %d, want 3", u.Len())
	}
	for _, p := range []point{{0, 0}, {1, 1}, {2, 2}} {
		if !u.Has(p) {
			t.Fatalf("Union missing %v", p)
		}
	}
	if a.Len() != 2 || b.Len() != 2 {
		t.Fatal("Union modified its inputs")
	}
	u.Add(point{9, 9})
	if a.Has(point{9, 9}) {
		t.Fatal("Union result shares storage with an input")
	}
}`,
      },
      expectedOutputDescription: 'All tests pass; `main` prints `2 true false`.',
    },
  ],
  summary: [
    'type Stack[T any] struct{...} declares a generic type; only instantiations like Stack[int] are usable types.',
    'Methods repeat the type parameter names in the receiver, without constraints: func (s *Stack[T]) Push(v T).',
    'Type arguments of generic types are never inferred; write them out or add a generic constructor.',
    'Use var zero T for the zero value of a type parameter; nil is not valid for arbitrary T.',
    'A method cannot require a stricter constraint than its type; pick the type\'s constraint for all its methods.',
    'Generic type aliases (type List[T any] = []T) are fully supported since Go 1.24.',
  ],
  furtherReading: [
    { title: 'Language spec: Type definitions (generic types)', url: 'https://go.dev/ref/spec#Type_definitions', kind: 'spec' },
    { title: 'Language spec: Method declarations', url: 'https://go.dev/ref/spec#Method_declarations', kind: 'spec' },
    { title: 'Go blog: An Introduction To Generics', url: 'https://go.dev/blog/intro-generics', kind: 'blog' },
    { title: 'Go 1.24 release notes (generic type aliases)', url: 'https://go.dev/doc/go1.24', kind: 'official' },
  ],
  glossary: ['type-parameter', 'instantiation', 'zero-value', 'pointer-receiver', 'comparable', 'type-alias', 'type-set'],
  thinking: {
    model:
      'A generic type is a **type factory**: `Stack[T]` is not a type until you feed it a type argument, and `Stack[int]` and `Stack[string]` are then as different as two hand-written types. The constraint belongs to the factory, so every method lives with the same promise about `T`.',
    questions: [
      'What is the weakest constraint that every method of this type needs?',
      'Will callers write the type arguments, or should a generic constructor infer them?',
      'What does each method return when there is nothing to return: a zero `T` plus a bool or error?',
      'Is the zero value of the type usable, or does it need a constructor (for example to make a map)?',
    ],
    approach: [
      'Write the concrete type for one element type, then turn the element type into `T`.',
      'Pick the constraint from the most demanding method (`comparable` for map keys, `cmp.Ordered` for sorting).',
      'Repeat only the parameter names in receivers: `func (s *Stack[T]) Push(v T)`.',
      'Return `var zero T` with an `ok` flag for "nothing here" cases.',
      'Add a `New...` function so type arguments can be inferred, and make the zero value safe where you can.',
    ],
    rulesOfThumb: [
      'If one method needs a stricter constraint than the rest, it probably belongs in a separate generic function.',
      '`nil` is not a value of an arbitrary `T`; `var zero T` always is.',
      'Type arguments of generic types are never inferred from a composite literal; constructors fix that.',
    ],
    misconceptions: [
      {
        myth: 'A `Stack[any]` is as good as a `Stack[T]`.',
        reality: '`Stack[any]` accepts mixed types and forces assertions on the way out; `Stack[T]` keeps one element type checked by the compiler.',
      },
    ],
    models: ['zero-value-useful', 'invariants-first', 'small-interfaces'],
  },
}
