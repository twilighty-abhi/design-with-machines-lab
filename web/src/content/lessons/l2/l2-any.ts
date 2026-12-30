import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md.ts'

const traceCode = `package main

import "fmt"

func main() {
	n := 42
	var a any = n
	n = 7
	fmt.Println(a, n)
	a = "gopher"
	a = []int{1, 2}
	s := a.([]int)
	s[0] = 99
	fmt.Println(a)
}`

export const lesson: Lesson = {
  id: 'l2-any',
  moduleId: 'l2-m19-empty-interface-any',
  title: 'any and the empty interface',
  minutes: 10,
  glossary: ['any', 'interface', 'type-switch', 'type-assertion', 'reflection', 'boxing'],
  objectives: [
    'Explain why every type satisfies interface{} and that any is an alias for it',
    'Predict what is copied when a value is stored in an any',
    'Get values back out safely with comma-ok assertions, e.g. from decoded JSON',
    'Recognise when to prefer concrete types or generics over any',
  ],
  skills: ['interfaces'],
  intro: md(
    "`interface{}` is an interface with **no methods**. Every type has at least the empty method set, so every value satisfies it. Since Go 1.18 the predeclared identifier `any` is an **alias** for `interface{}`: same type, shorter name.",
    "`any` is how Go handles values whose type is only known at run time: `fmt.Println(a ...any)` accepts anything, `encoding/json` decodes unknown documents into `map[string]any`, and `context.WithValue` stores arbitrary values. The price is type safety: the compiler can't check what's inside, so you must check at run time, and mistakes become panics instead of compile errors. Since generics arrived (also Go 1.18), much code that once used `interface{}` should use type parameters instead.",
  ),
  analogy: md(
    "An `any` is a **courier's box** with a customs label. Anything fits, and the label (the dynamic type) records what was packed. The receiver can't use the contents until they open the box and check the label matches what they expected (`v.(int)`). If they assume \"it's a book\" and it's a vase, it breaks (panic). A well-typed function parameter is a shaped slot instead: only books fit, so nobody has to check.",
  ),
  visual: {
    spec: {
      kind: 'exec',
      props: {
        title: 'Boxing values in an any',
        code: traceCode,
        steps: [
          {
            line: 6,
            note: '`n` is an ordinary `int`.',
            frames: [{ func: 'main', vars: [{ name: 'n', type: 'int', value: '42', changed: true }] }],
          },
          {
            line: 7,
            note: 'Assigning to `any` **copies** the value into the interface: dynamic type `int`, dynamic value 42. In the gc runtime the data word points at the value; for a small integer like 42 it points into a **static table** (`runtime.staticuint64s`), so nothing is allocated.',
            frames: [{ func: 'main', vars: [
              { name: 'n', type: 'int', value: '42' },
              { name: 'a', type: 'any', value: '(type: int, value: 42)', pointsTo: 'box42', changed: true },
            ] }],
            heap: [{ id: 'box42', label: 'runtime.staticuint64s[42] (static read-only table, not a heap allocation)', fields: [{ name: 'value', type: 'uint64', value: '42' }] }],
          },
          {
            line: 9,
            note: 'Changing `n` doesn\'t touch the copy inside `a`: prints `42 7`.',
            frames: [{ func: 'main', vars: [
              { name: 'n', type: 'int', value: '7', changed: true },
              { name: 'a', type: 'any', value: '(type: int, value: 42)', pointsTo: 'box42' },
            ] }],
            heap: [{ id: 'box42', label: 'runtime.staticuint64s[42] (static read-only table, not a heap allocation)', fields: [{ name: 'value', type: 'uint64', value: '42' }] }],
            output: '42 7\n',
          },
          {
            line: 10,
            note: 'The same variable can hold a value of a different type next: now `(string, "gopher")`.',
            frames: [{ func: 'main', vars: [
              { name: 'n', type: 'int', value: '7' },
              { name: 'a', type: 'any', value: '(type: string, value: "gopher")', changed: true },
            ] }],
            output: '42 7\n',
          },
          {
            line: 11,
            note: 'Now a slice. What gets copied into the box is the **slice header** (pointer, len, cap); the backing array is shared.',
            frames: [{ func: 'main', vars: [
              { name: 'n', type: 'int', value: '7' },
              { name: 'a', type: 'any', value: '(type: []int, value: [1 2])', pointsTo: 'arr', changed: true },
            ] }],
            heap: [{ id: 'arr', label: '[2]int (backing array)', fields: [{ name: '[0]', type: 'int', value: '1' }, { name: '[1]', type: 'int', value: '2' }] }],
            output: '42 7\n',
          },
          {
            line: 12,
            note: '`a.([]int)` checks the dynamic type and copies the header out into `s`. Both point to the same array.',
            frames: [{ func: 'main', vars: [
              { name: 'n', type: 'int', value: '7' },
              { name: 'a', type: 'any', value: '(type: []int, value: [1 2])', pointsTo: 'arr' },
              { name: 's', type: '[]int', value: '[1 2]', pointsTo: 'arr', changed: true },
            ] }],
            heap: [{ id: 'arr', label: '[2]int (backing array)', fields: [{ name: '[0]', type: 'int', value: '1' }, { name: '[1]', type: 'int', value: '2' }] }],
            output: '42 7\n',
          },
          {
            line: 14,
            note: '`s[0] = 99` writes the shared array, so printing `a` shows `[99 2]`.',
            frames: [{ func: 'main', vars: [
              { name: 'n', type: 'int', value: '7' },
              { name: 'a', type: 'any', value: '(type: []int, value: [99 2])', pointsTo: 'arr' },
              { name: 's', type: '[]int', value: '[99 2]', pointsTo: 'arr' },
            ] }],
            heap: [{ id: 'arr', label: '[2]int (backing array)', fields: [{ name: '[0]', type: 'int', value: '99', changed: true }, { name: '[1]', type: 'int', value: '2' }] }],
            output: '42 7\n[99 2]\n',
          },
        ],
      },
    },
    caption: md(
      "An `any` holds a (type, value) pair and stores a **copy** of what you assign, exactly like assigning to a variable of that type: copying an int copies the number, copying a slice copies the header. The boxes on the right are the gc model, not a promise of the spec: for 42 the data word points into a static table of small integers (no allocation); for other values whether a copy is allocated depends on the value and on escape analysis. Addresses are omitted.",
    ),
  },
  internals: md(
    "### Spec guarantees",
    "- `any` is a predeclared alias for `interface{}` (Go 1.18). The two spellings are interchangeable everywhere; reflection and `%T` print `interface {}`.\n- Every type implements `interface{}`, because its method set (empty) is a subset of every type's method set.\n- Assigning to an `any` stores the value's dynamic type and a copy of the value. `nil` assigned to `any` gives a nil interface.\n- `==` on `any` values compiles for any operands but **panics at run time** if the dynamic types are identical and not comparable (slices, maps, funcs). Likewise, a `map[any]V` panics when you use such a value as a key.\n- `[]T` is **not** assignable to `[]any`: they have different memory layouts (each `any` element is a two-word pair), so converting needs a loop.",
    "### gc implementation detail",
    "An empty interface (`eface`) is two words: a pointer to the **type descriptor** and a data word. Pointer-shaped values (pointers, maps, channels, funcs) are stored directly in the data word. Other values are copied to memory the data word points to; the runtime avoids allocating for some cases (zero-sized values, small integers via a static table, values that don't escape), but in general converting a non-pointer value to `any` may allocate. That's one reason hot paths avoid `any`.",
  ),
  deepDive: md(
    "### any vs generics",
    "Use **generics** when a function works the same way for several types and the caller knows the type: the compiler keeps full type checking and no boxing is needed.",
    fence(`// any: compiles, but Max(1, "x") is accepted and fails at run time
func MaxAny(a, b any) any

// generics: Max(1, "x") is a compile error, and the result is an int
func Max[T cmp.Ordered](a, b T) T`),
    "Use **any** when the type is truly decided at run time: decoding unknown JSON, printing, storing heterogeneous values with a separate type tag, or plumbing values you never inspect. Generics are covered properly in a later level.",
    "### JSON and any",
    "Decoding into `any` produces `map[string]any` for objects, `[]any` for arrays, `string`, `bool`, `nil`, and **`float64` for every number** (use `json.Decoder.UseNumber` for exact integers). If you know the shape, decode into a struct instead.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"encoding/json"
	"fmt"
)

func describe(v any) string {
	return fmt.Sprintf("%T(%v)", v, v)
}

func sumInts(vals []any) (int, error) {
	total := 0
	for i, v := range vals {
		n, ok := v.(int)
		if !ok {
			return 0, fmt.Errorf("vals[%d] is %T, not int", i, v)
		}
		total += n
	}
	return total, nil
}

func sum[T int | float64](vals []T) T {
	var total T
	for _, v := range vals {
		total += v
	}
	return total
}

func main() {
	things := []any{42, "go", 3.5, nil, []int{1}, struct{}{}}
	for _, t := range things {
		fmt.Println(describe(t))
	}

	var doc any
	err := json.Unmarshal([]byte(\`{"name":"gopher","age":13,"tags":["a","b"]}\`), &doc)
	if err != nil {
		fmt.Println(err)
		return
	}
	m := doc.(map[string]any)
	fmt.Println(describe(m["age"]), describe(m["tags"]))

	fmt.Println(sumInts([]any{1, 2, 3}))
	fmt.Println(sumInts([]any{1, "2", 3}))
	fmt.Println(sum([]int{1, 2, 3}), sum([]float64{1.5, 2}))
}`,
    expectedOutput: `int(42)
string(go)
float64(3.5)
<nil>(<nil>)
[]int([1])
struct {}({})
float64(13) []interface {}([a b])
6 <nil>
0 vals[1] is string, not int
6 3.5`,
  },
  walkthrough: [
    { lines: [8, 10], text: "`describe` accepts anything. `%T` reads the dynamic type out of the interface, `%v` the value." },
    { lines: [33, 36], text: "A `[]any` holds values of mixed types. A `nil` element is a nil interface, so `%T` prints `<nil>`." },
    { lines: [38, 45], text: "Decoding unknown JSON into `any`: objects become `map[string]any`, numbers `float64` (even 13), arrays `[]any`, printed by reflection as `[]interface {}`." },
    { lines: [12, 22], text: "`sumInts` must check each element with a comma-ok assertion; the compiler can't help." },
    { lines: [47, 48], text: "The type error surfaces only at run time, as an error we had to write code for." },
    { lines: [24, 30], text: "The generic `sum` is checked at compile time: `sum([]int{1, 2, 3})` and `sum([]float64{1.5, 2})` work, and a `[]string` argument wouldn't compile." },
  ],
  mistakes: [
    {
      title: 'Assuming the dynamic type (JSON numbers are float64)',
      wrong: `var doc any
json.Unmarshal(data, &doc)
age := doc.(map[string]any)["age"].(int)`,
      right: `obj, ok := doc.(map[string]any)
if !ok {
	return errors.New("not a JSON object")
}
age, ok := obj["age"].(float64)
if !ok {
	return errors.New("age is not a number")
}`,
      explanation: md(
        "The single-result assertion panics on a mismatch:",
        fence(`panic: interface conversion: interface {} is float64, not int`, 'text'),
        "Use comma-ok, and remember `encoding/json` decodes numbers into `any` as `float64`. Better still, decode into a struct with an `int` field.",
      ),
    },
    {
      title: 'Passing []T where []any is expected',
      wrong: `func printAll(vals []any) { fmt.Println(vals...) }

names := []string{"a", "b"}
printAll(names)`,
      right: `vals := make([]any, len(names))
for i, n := range names {
	vals[i] = n
}
printAll(vals)

// or make printAll generic: func printAll[T any](vals []T)`,
      explanation: md(
        "A `string` converts to `any` implicitly, but a `[]string` is not a `[]any`; the element layouts differ:",
        fence(`./main.go:11:11: cannot use names (variable of type []string) as []any value in argument to printAll`, 'text'),
      ),
    },
    {
      title: 'Using uncomparable values as map[any] keys or with ==',
      wrong: `seen := map[any]bool{}
seen["a"] = true
seen[[]int{1}] = true`,
      right: `seen := map[string]bool{}
seen["a"] = true
seen[fmt.Sprint([]int{1})] = true // or design a comparable key type`,
      explanation: md(
        "It compiles, because `any` is a comparable type, but the slice inside isn't:",
        fence(`panic: runtime error: hash of unhashable type []int`, 'text'),
        "`a == b` on two `any` values holding slices panics the same way.",
      ),
    },
  ],
  bestPractices: [
    "Prefer concrete types; use generics when one function must work for several types; use `any` only when the type is truly decided at run time.",
    "Always use comma-ok assertions (or a type switch) on values from an `any` you didn't create.",
    "Decode JSON into structs when you know the shape; use `map[string]any` only for genuinely dynamic documents.",
    "Write `any` rather than `interface{}` in new code; they are identical, and `any` is easier to read.",
    "Keep `any` at the edges (decoding, logging, plumbing) and convert to real types as soon as possible.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'Copies and shared arrays through any. What is printed?',
      code: `package main

import "fmt"

type Point struct{ X, Y int }

func main() {
	p := Point{1, 2}
	var a any = p
	p.X = 10
	nums := []int{1, 2}
	var b any = nums
	nums[0] = 10
	fmt.Println(a, b)
	fmt.Printf("%T %T\\n", a, b)
}`,
      answer: `{1 2} [10 2]
main.Point []int`,
      explanation: "Storing the struct copied it, so changing `p` doesn't affect `a`. Storing the slice copied only its header; `b` shares the backing array, so it sees `nums[0] = 10`.",
    },
    {
      kind: 'mcq',
      prompt: 'What is `any`?',
      options: [
        'A new top type introduced with its own runtime representation in Go 1.18',
        'An alias for `interface{}`, satisfied by every type',
        'A generic type parameter that must be instantiated',
        'A keyword that disables type checking for one variable',
      ],
      answer: 1,
      explanation: "`any` is literally `interface{}` under another name. In type parameter lists it also serves as the constraint that allows every type.",
    },
    {
      kind: 'findbug',
      prompt: 'This program compiles but panics at run time. Click the line that panics.',
      code: `func main() {
	var doc any
	json.Unmarshal([]byte(\`{"count": 3}\`), &doc)
	obj := doc.(map[string]any)
	count := obj["count"].(int)
	fmt.Println(count + 1)
}`,
      bugLines: [5],
      explanation: "JSON numbers decoded into `any` are `float64`, so `.(int)` panics: `interface conversion: interface {} is float64, not int`. Assert to `float64` (with comma-ok) or decode into a struct.",
    },
    {
      kind: 'mcq',
      prompt: 'You need `Max(a, b)` for ints, float64s and strings. Which signature is best?',
      options: [
        '`func Max(a, b any) any`',
        '`func Max(a, b interface{}) interface{}`',
        '`func Max[T cmp.Ordered](a, b T) T`',
        'Three functions using reflection',
      ],
      answer: 2,
      explanation: "The generic version is type-checked at compile time, returns the caller's type with no assertion, and doesn't box. The `any` versions accept `Max(1, \"x\")` and need assertions on the result.",
    },
  ],
  exercises: [
    {
      id: 'l2-any-ex1',
      title: 'Walk a decoded JSON document',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement `Lookup(doc any, path ...string) (any, bool)` for documents decoded by `json.Unmarshal` into an `any`. It follows `path` through nested JSON objects (`map[string]any`) and returns the value there and `true`.",
        "Return `nil, false` if a key is missing, or if a step along the path isn't a JSON object (for example, trying to go inside a string, a number, an array or `null`). With an empty path, return `doc, true`. Never panic.",
      ),
      starter: `package main

import (
	"encoding/json"
	"fmt"
)

// Lookup follows path through nested JSON objects (map[string]any)
// and returns the value found there. It returns false if a key is
// missing or a step is not a JSON object.
func Lookup(doc any, path ...string) (any, bool) {
	// TODO: walk path one key at a time
	return nil, false
}

func main() {
	var doc any
	if err := json.Unmarshal([]byte(\`{"user":{"name":"ana","langs":["go"]}}\`), &doc); err != nil {
		fmt.Println(err)
		return
	}
	fmt.Println(Lookup(doc, "user", "name"))
	fmt.Println(Lookup(doc, "user", "email"))
}`,
      solution: `package main

import (
	"encoding/json"
	"fmt"
)

// Lookup follows path through nested JSON objects (map[string]any)
// and returns the value found there. It returns false if a key is
// missing or a step is not a JSON object.
func Lookup(doc any, path ...string) (any, bool) {
	cur := doc
	for _, key := range path {
		obj, ok := cur.(map[string]any)
		if !ok {
			return nil, false
		}
		cur, ok = obj[key]
		if !ok {
			return nil, false
		}
	}
	return cur, true
}

func main() {
	var doc any
	if err := json.Unmarshal([]byte(\`{"user":{"name":"ana","langs":["go"]}}\`), &doc); err != nil {
		fmt.Println(err)
		return
	}
	fmt.Println(Lookup(doc, "user", "name"))
	fmt.Println(Lookup(doc, "user", "email"))
}`,
      hints: [
        "Keep a `cur any`, starting at `doc`, and update it once per key.",
        "At each step, use a comma-ok assertion `obj, ok := cur.(map[string]any)`; if it fails, the path can't continue.",
        "Use the comma-ok map lookup too: `cur, ok = obj[key]` distinguishes a missing key from a present `null`.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"encoding/json"
	"reflect"
	"testing"
)

const input = \`{
	"user": {"name": "ana", "age": 31, "admin": false, "manager": null,
	         "address": {"city": "Lisbon"}, "langs": ["go", "sql"]},
	"version": 2
}\`

func TestLookup(t *testing.T) {
	var doc any
	if err := json.Unmarshal([]byte(input), &doc); err != nil {
		t.Fatal(err)
	}
	found := []struct {
		path []string
		want any
	}{
		{[]string{"user", "name"}, "ana"},
		{[]string{"user", "age"}, float64(31)},
		{[]string{"user", "admin"}, false},
		{[]string{"user", "manager"}, nil},
		{[]string{"user", "address", "city"}, "Lisbon"},
		{[]string{"user", "langs"}, []any{"go", "sql"}},
		{[]string{"version"}, float64(2)},
	}
	for _, c := range found {
		got, ok := Lookup(doc, c.path...)
		if !ok || !reflect.DeepEqual(got, c.want) {
			t.Errorf("Lookup(%v) = %#v, %v; want %#v, true", c.path, got, ok, c.want)
		}
	}
	if got, ok := Lookup(doc); !ok || !reflect.DeepEqual(got, doc) {
		t.Errorf("Lookup with an empty path should return the document itself and true")
	}
	missing := [][]string{
		{"user", "email"},
		{"nope"},
		{"user", "name", "first"},
		{"user", "langs", "0"},
		{"version", "major"},
		{"user", "manager", "name"},
	}
	for _, p := range missing {
		if got, ok := Lookup(doc, p...); ok {
			t.Errorf("Lookup(%v) = %#v, true; want false", p, got)
		}
	}
}`,
      },
      expectedOutputDescription: '`TestLookup` passes; the program prints `ana true` and `<nil> false`.',
    },
  ],
  summary: [
    'any is an alias for interface{}, the interface with no methods, so every value satisfies it.',
    'Storing a value in an any copies it and records its dynamic type.',
    'Getting a value out needs a type assertion; use comma-ok to avoid panics.',
    '[]T is not []any, and == or map keys on uncomparable dynamic types panic at run time.',
    'Prefer concrete types or generics; keep any for genuinely dynamic data at the edges.',
  ],
  furtherReading: [
    { title: 'Language spec: Interface types (basic interfaces and any)', url: 'https://go.dev/ref/spec#Interface_types', kind: 'spec' },
    { title: 'Package encoding/json: Unmarshal', url: 'https://pkg.go.dev/encoding/json#Unmarshal', kind: 'package' },
    { title: 'Go blog: An Introduction To Generics', url: 'https://go.dev/blog/intro-generics', kind: 'blog' },
  ],
  thinking: {
    model:
      '`any` moves type checking from compile time to run time. Each `any` in a signature is a place where the compiler stops helping and every reader must check by hand, so keep it at the edges where data really is dynamic.',
    questions: [
      'Is the type genuinely unknown until run time (decoded JSON, logging, `context` values), or just unnamed?',
      'Would a concrete type, a small interface or a type parameter express this instead?',
      'What dynamic types can actually arrive here, and what happens with one I did not expect?',
      'Could an uncomparable value (slice, map, func) reach `==` or a map key?',
    ],
    approach: [
      'Try a concrete type first, then an interface with the methods you need, then generics.',
      'If `any` is still right, convert to concrete types as close to the boundary as possible.',
      'Extract values with comma-ok assertions or a type switch, handling the unexpected case explicitly.',
      'For known-shape JSON, decode into a struct instead of `map[string]any`.',
    ],
    rulesOfThumb: [
      'Decoded JSON numbers in `any` are `float64` unless you use `json.Decoder.UseNumber`.',
      '`[]T` does not convert to `[]any`; copy element by element if you must.',
      'A function that takes `any` and immediately type-switches over a fixed list of types often wants generics or an interface.',
      'Keys and values in `context.WithValue` are `any`; use an unexported key type to avoid collisions.',
    ],
    misconceptions: [
      {
        myth: '`any` is a special dynamic type, like `Object` in Java.',
        reality: 'It is just an alias for `interface{}`, the interface with no methods. Storing a value copies it and records its dynamic type.',
      },
      {
        myth: 'Since any value fits in `any`, a `[]string` fits in a `[]any`.',
        reality: 'They are different types with different memory layouts, so no conversion exists between them.',
      },
    ],
    models: ['boundaries-and-contracts', 'small-interfaces'],
  },
}
