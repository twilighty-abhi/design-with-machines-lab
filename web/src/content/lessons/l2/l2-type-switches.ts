import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md.ts'

const traceCode = `package main

import "fmt"

func describe(x any) string {
	switch v := x.(type) {
	case nil:
		return "nil"
	case int:
		return fmt.Sprint("int ", v*2)
	case string, []byte:
		return fmt.Sprintf("text %T", v)
	default:
		return fmt.Sprintf("other %T", v)
	}
}

func main() {
	fmt.Println(describe(21))
	fmt.Println(describe("hi"))
	fmt.Println(describe(nil))
}`

const main = () => ({ func: 'main', vars: [] })

export const lesson: Lesson = {
  id: 'l2-type-switches',
  moduleId: 'l2-m21-type-switches',
  title: 'Type switches',
  minutes: 12,
  glossary: ['type-switch', 'type-assertion', 'interface-value', 'nil-interface', 'switch'],
  objectives: [
    'Write a type switch with switch v := x.(type)',
    'Predict the static type of the bound variable in each case',
    'Handle nil, multi-type cases and default correctly',
    'Know when a type switch beats a chain of type assertions, and when an interface method beats both',
  ],
  skills: ['interfaces'],
  intro: md(
    "A **type switch** is a `switch` whose cases are types instead of values. It tests the dynamic type of an interface value against each case in order and runs the first match. It is the clean replacement for a chain of `if v, ok := x.(T); ok { ... } else if ...` assertions.",
    "The form `switch v := x.(type)` also binds a variable. Its type depends on the case: in `case int:` it is an `int`, in `case string:` a `string`. That per-case typing is what makes type switches pleasant: no second assertion, no conversion.",
    "Typical uses: handling values from `any` (decoded JSON, `fmt`-style formatting), walking a syntax tree of node types, and classifying errors or messages. If every case would call \"the same operation, implemented differently\", that operation probably belongs as a method on an interface instead.",
  ),
  analogy: md(
    "A mail room sorting parcels by their label. The clerk reads the label once and sends the parcel down the chute for \"letters\", \"boxes\" or \"envelopes or postcards\"; anything unrecognized goes to \"other\". Down each chute, the worker already knows what they're holding and can open it the right way. An empty conveyor slot (no parcel at all) is its own case: `nil`.",
  ),
  visual: {
    spec: {
      kind: 'exec',
      props: {
        title: 'One switch, three dynamic types',
        code: traceCode,
        steps: [
          {
            line: 19,
            note: '`main` calls `describe(21)`. The untyped constant becomes an `int` and is stored in the `any` parameter.',
            frames: [main(), { func: 'describe', vars: [{ name: 'x', type: 'any', value: '(int) 21', changed: true }] }],
          },
          {
            line: 6,
            note: 'The switch reads the dynamic type of `x` **once**: `int`. Cases are tried top to bottom. `nil` does not match.',
            frames: [main(), { func: 'describe', vars: [{ name: 'x', type: 'any', value: '(int) 21' }] }],
          },
          {
            line: 10,
            note: '`case int` matches. In this clause `v` is a fresh variable of type **`int`**, so `v*2` is ordinary integer arithmetic.',
            frames: [main(), { func: 'describe', vars: [
              { name: 'x', type: 'any', value: '(int) 21' },
              { name: 'v', type: 'int', value: '21', changed: true },
            ] }],
          },
          {
            line: 19,
            note: '`describe` returns `"int 42"` and `main` prints it.',
            frames: [main()],
            output: 'int 42\n',
          },
          {
            line: 6,
            note: 'Second call: `x` holds a `string`. `nil` and `int` don\'t match.',
            frames: [main(), { func: 'describe', vars: [{ name: 'x', type: 'any', value: '(string) "hi"', changed: true }] }],
            output: 'int 42\n',
          },
          {
            line: 12,
            note: '`case string, []byte` lists **two** types. Because `v` could be either, it keeps the type of `x`: here `v` is an **`any`** holding a string, and `%T` prints its dynamic type.',
            frames: [main(), { func: 'describe', vars: [
              { name: 'x', type: 'any', value: '(string) "hi"' },
              { name: 'v', type: 'any', value: '(string) "hi"', changed: true },
            ] }],
            output: 'int 42\n',
          },
          {
            line: 20,
            note: 'Printed: `text string`.',
            frames: [main()],
            output: 'int 42\ntext string\n',
          },
          {
            line: 7,
            note: 'Third call: `x` is a nil interface (no dynamic type). Only `case nil` matches a nil interface.',
            frames: [main(), { func: 'describe', vars: [{ name: 'x', type: 'any', value: 'nil', changed: true }] }],
            output: 'int 42\ntext string\n',
          },
          {
            line: 21,
            note: 'Printed: `nil`. Values matching no case at all would have gone to `default`, where `v` also has the type of `x`.',
            frames: [main()],
            output: 'int 42\ntext string\nnil\n',
          },
        ],
      },
    },
    caption: md(
      "Watch the **type** column of `v`: it is `int` in the single-type case and `any` in the two-type case. The switch evaluates `x` once and picks the first matching case; there is no fallthrough.",
    ),
  },
  internals: md(
    "### Spec guarantees",
    "- The switch expression `x.(type)` is only allowed in a type switch, and `x` must have an interface type.\n- Cases list types (or `nil`). They are tried top to bottom; the first match wins. `default` may appear anywhere and runs only if nothing matches.\n- In a case with **exactly one** type, the bound variable has that type. In a case listing **several** types, in `default`, and in `case nil`, it has the type of `x`.\n- `case nil` matches only when `x` is a nil interface. An interface holding a nil pointer has a dynamic type, so it matches that type's case instead.\n- A case can be an **interface** type; it matches if the dynamic type implements it. Order matters, since several cases may match.\n- `fallthrough` is not permitted in a type switch. Duplicate types in cases are a compile error.\n- If the bound variable is unused in every clause, the compiler reports `declared and not used`; write `switch x.(type)` instead.",
    "### gc implementation detail",
    "The compiler lowers a type switch to comparisons on the interface's type word. For concrete case types it compares type-descriptor hashes and pointers, and with many cases it can binary-search on the hash or use a jump table, so a type switch is not slower than the equivalent chain of assertions, often faster. Interface cases go through the same (cached) itab lookup as an interface assertion.",
  ),
  deepDive: md(
    "### Type switch or interface method?",
    "Both dispatch on the dynamic type. A method on an interface is **open**: new types join by implementing the method, without touching existing code. A type switch is **closed**: every new type means editing the switch. Use a switch when the set of types is fixed or not yours (decoded JSON, AST node kinds, a handful of error types), and a method when you control the types and expect more of them.",
    "### Interface cases and ordering",
    fence(`switch v := x.(type) {
case error: // matches any type with Error() string
	fmt.Println("error:", v.Error())
case fmt.Stringer:
	fmt.Println("stringer:", v.String())
}`),
    "A type that has both methods goes to the first matching case. Put more specific cases first.",
    "### Type switches in generic code",
    "With a type parameter `T`, switch on `any(v).(type)` to branch on the dynamic type of a value. That is a run-time branch; if every type needs different code, generics may not be the right tool.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"errors"
	"fmt"
)

func describe(x any) string {
	switch v := x.(type) {
	case nil:
		return "nil"
	case int:
		return fmt.Sprintf("int %d, doubled %d", v, v*2)
	case string:
		return fmt.Sprintf("string %q of length %d", v, len(v))
	case int8, int16:
		return fmt.Sprintf("small int %v (%T)", v, v)
	case error:
		return "error: " + v.Error()
	default:
		return fmt.Sprintf("other %T", v)
	}
}

func main() {
	fmt.Println(describe(21))
	fmt.Println(describe("go"))
	fmt.Println(describe(int8(-3)))
	fmt.Println(describe(errors.New("boom")))
	fmt.Println(describe([]int{1}))
	fmt.Println(describe(nil))
}`,
    expectedOutput: `int 21, doubled 42
string "go" of length 2
small int -3 (int8)
error: boom
other []int
nil`,
  },
  walkthrough: [
    { lines: [9, 9], text: "`switch v := x.(type)` reads the dynamic type of `x` once and binds `v` in each clause." },
    { lines: [10, 11], text: "`case nil` catches a nil interface. Without it, `describe(nil)` would fall to `default`." },
    { lines: [12, 15], text: "Single-type cases: `v` is an `int` (so `v*2` works) and then a `string` (so `len(v)` works). No extra assertion needed." },
    { lines: [16, 17], text: "A multi-type case. `v` could be `int8` or `int16`, so it stays an `any`; you can print it but not do arithmetic on it." },
    { lines: [18, 19], text: "An interface case. `errors.New` returns a `*errors.errorString`, which implements `error`, so it lands here and `v` is an `error`." },
    { lines: [20, 21], text: "`default` handles everything else, such as `[]int`. Here too `v` has type `any`." },
    { lines: [25, 32], text: "Each call takes exactly one branch; there is no fallthrough between cases." },
  ],
  mistakes: [
    {
      title: 'Using the bound variable as a concrete type in a multi-type case',
      wrong: `switch v := x.(type) {
case int, int64:
	fmt.Println(v + 1)
}`,
      right: `switch v := x.(type) {
case int:
	fmt.Println(v + 1)
case int64:
	fmt.Println(v + 1)
}`,
      explanation: md(
        "With two types in one case, `v` keeps the interface type of `x`:",
        fence(`./main.go:9:15: invalid operation: v + 1 (mismatched types any and untyped int)`, 'text'),
        "Split the case, one type each, when you need the concrete type.",
      ),
    },
    {
      title: 'Binding a variable you never use',
      wrong: `switch v := x.(type) {
case int:
	fmt.Println("int")
}`,
      right: `switch x.(type) {
case int:
	fmt.Println("int")
}`,
      explanation: md(
        "If no clause uses `v`, the compiler rejects it:",
        fence(`./main.go:7:9: v declared and not used`, 'text'),
        "Drop the `v :=` when you only need to branch.",
      ),
    },
    {
      title: 'Expecting fallthrough, or listing a type twice',
      wrong: `switch x.(type) {
case int:
	fmt.Println("int")
	fallthrough
case string:
	fmt.Println("string")
}`,
      right: `switch x.(type) {
case int, string:
	fmt.Println("int or string")
}`,
      explanation: md(
        "A type switch can't fall through (the next clause's `v` would have a different type):",
        fence(`./main.go:10:3: cannot fallthrough in type switch`, 'text'),
        "Repeating a type is also an error: `duplicate case int in type switch`. Combine types in one case instead.",
      ),
    },
    {
      title: 'Expecting a nil pointer to match case nil',
      wrong: `var p *bytes.Buffer
var x any = p
switch x.(type) {
case nil:
	fmt.Println("nil") // not reached
}`,
      right: `switch v := x.(type) {
case nil:
	fmt.Println("nil interface")
case *bytes.Buffer:
	if v == nil {
		fmt.Println("nil *bytes.Buffer")
	}
}`,
      explanation: "`x` holds (type `*bytes.Buffer`, value nil), so it has a dynamic type and matches `case *bytes.Buffer`. `case nil` is only for interfaces with no dynamic type. This is the same trap as the nil-error-interface problem.",
    },
  ],
  bestPractices: [
    "Use a type switch instead of a chain of comma-ok assertions on the same value.",
    "Put one type per case when you need the concrete value; group types only when the clause just needs `any`.",
    "Always think about `nil` and `default`: decide whether an unknown type is an error, a no-op or a panic-worthy bug.",
    "Order interface cases from most specific to most general; the first match wins.",
    "If every case calls the same conceptual operation, replace the switch with a method on an interface.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'An interface holding a nil pointer, and an interface case. What is printed?',
      code: `package main

import "fmt"

type Shape interface{ Area() float64 }
type Sq struct{ S float64 }

func (s Sq) Area() float64 { return s.S * s.S }

func main() {
	var e error
	var p *Sq
	for _, x := range []any{e, p, Shape(Sq{2}), 'a'} {
		switch v := x.(type) {
		case nil:
			fmt.Println("nil")
		case Shape:
			fmt.Println("shape", v == nil)
		case int32:
			fmt.Println("rune", v)
		}
	}
}`,
      answer: `nil
shape false
shape false
rune 97`,
      explanation: "A nil `error` stored in `any` is still a nil interface → `nil`. A nil `*Sq` has dynamic type `*Sq`, whose method set includes `Area` (value methods are in the pointer's method set), so it matches `Shape`, and `v` (a `Shape` holding a typed nil) is not nil. `Shape(Sq{2})` stored in `any` has dynamic type `Sq`. The rune literal `'a'` is an `int32` (`rune` is an alias), value 97.",
    },
    {
      kind: 'mcq',
      prompt: 'In `switch v := x.(type)` with `x any`, what is the type of `v` inside `case []int, []string:`?',
      options: ['[]int', '[]string', 'any', '[]any'],
      answer: 2,
      explanation: "With more than one type in a case, `v` has the type of the switch expression `x`, here `any`.",
    },
    {
      kind: 'findbug',
      prompt: 'This compiles, but errors are never reported as errors. Click the line that causes it.',
      code: `func label(x any) string {
	switch v := x.(type) {
	case fmt.Stringer:
		return "stringer " + v.String()
	case error:
		return "error " + v.Error()
	default:
		return "other"
	}
}`,
      bugLines: [3],
      explanation: "Cases are tried in order. An error type that also has a `String()` method (common for enum-like error codes) matches `fmt.Stringer` first and is never labelled as an error. Put the more specific `case error:` before `case fmt.Stringer:`.",
    },
    {
      kind: 'mcq',
      prompt: 'You own a `Shape` interface and add new shapes regularly. Each needs its own area formula. Which design fits best?',
      options: [
        'A type switch over all shapes in an area() function',
        'An Area() method on each shape type, called through the Shape interface',
        'Reflection on the struct fields',
        'A map from type name strings to functions',
      ],
      answer: 1,
      explanation: "When you control the types and the set grows, a method keeps the code open for extension: a new shape adds a method and nothing else changes. A type switch would need editing for every new shape.",
    },
  ],
  exercises: [
    {
      id: 'l2-type-switches-ex1',
      title: 'Sum a mixed bag of numbers',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "Values decoded from loosely typed input arrive as `[]any`. Implement `Sum(values []any) (float64, error)`:",
        "- `int`, `int64` and `float64` values are added (convert to `float64`)\n- `nil` entries are skipped\n- a `string` is parsed with `strconv.ParseFloat(s, 64)`; if parsing fails, return the parse error unchanged\n- any other type makes `Sum` return `0` and an error with the exact message `unsupported type bool` (use `%T`)",
        "Use a single type switch.",
      ),
      starter: `package main

import (
	"fmt"
	"strconv"
)

// Sum adds up the numeric values in values.
func Sum(values []any) (float64, error) {
	total := 0.0
	for _, x := range values {
		// TODO: switch on the dynamic type of x.
		_ = x
	}
	_ = strconv.ParseFloat
	return total, nil
}

func main() {
	fmt.Println(Sum([]any{1, int64(2), 0.5, nil, "1.5"}))
	fmt.Println(Sum([]any{1, true}))
}`,
      solution: `package main

import (
	"fmt"
	"strconv"
)

// Sum adds up the numeric values in values.
func Sum(values []any) (float64, error) {
	total := 0.0
	for _, x := range values {
		switch v := x.(type) {
		case nil:
			// skip
		case int:
			total += float64(v)
		case int64:
			total += float64(v)
		case float64:
			total += v
		case string:
			f, err := strconv.ParseFloat(v, 64)
			if err != nil {
				return 0, err
			}
			total += f
		default:
			return 0, fmt.Errorf("unsupported type %T", v)
		}
	}
	return total, nil
}

func main() {
	fmt.Println(Sum([]any{1, int64(2), 0.5, nil, "1.5"}))
	fmt.Println(Sum([]any{1, true}))
}`,
      hints: [
        "`switch v := x.(type)` with one case per type gives you a correctly typed `v` in each clause.",
        "Keep `int` and `int64` as separate cases: in a combined `case int, int64:` the variable `v` would be `any` and `float64(v)` wouldn't compile.",
        "In `default`, `fmt.Errorf(\"unsupported type %T\", v)` prints the dynamic type, e.g. `bool`.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import "testing"

func TestSum(t *testing.T) {
	got, err := Sum([]any{1, int64(2), 0.5, nil, "1.5"})
	if err != nil || got != 5 {
		t.Errorf("Sum(mixed) = %v, %v; want 5, nil", got, err)
	}
	got, err = Sum(nil)
	if err != nil || got != 0 {
		t.Errorf("Sum(nil) = %v, %v; want 0, nil", got, err)
	}
	got, err = Sum([]any{1, true})
	if err == nil || err.Error() != "unsupported type bool" || got != 0 {
		t.Errorf("Sum(bool) = %v, %v; want 0, unsupported type bool", got, err)
	}
	_, err = Sum([]any{[]int{1}})
	if err == nil || err.Error() != "unsupported type []int" {
		t.Errorf("Sum([]int) error = %v; want unsupported type []int", err)
	}
	got, err = Sum([]any{2, "x"})
	if err == nil || got != 0 {
		t.Errorf("Sum with bad string = %v, %v; want 0 and a parse error", got, err)
	}
}`,
      },
      expectedOutputDescription: '`TestSum` passes.',
    },
  ],
  summary: [
    'switch v := x.(type) branches on the dynamic type of an interface value; the first matching case wins.',
    'In a single-type case v has that type; in multi-type cases, default and case nil it has the type of x.',
    'case nil matches only a nil interface, not an interface holding a nil pointer.',
    'No fallthrough and no duplicate cases in a type switch; interface cases match by method set, so order them carefully.',
    'Type switches suit closed sets of types; interface methods suit open, growing ones.',
  ],
  furtherReading: [
    { title: 'Language spec: Type switches', url: 'https://go.dev/ref/spec#Type_switches', kind: 'spec' },
    { title: 'A Tour of Go: Type switches', url: 'https://go.dev/tour/methods/16', kind: 'tutorial' },
    { title: 'Effective Go: Type switch', url: 'https://go.dev/doc/effective_go#type_switch', kind: 'official' },
  ],
  thinking: {
    model:
      'A type switch is a closed list of cases checked in order. That is its strength and its limit: perfect when you know every type that can arrive (JSON values, AST nodes), wrong when new types keep appearing, which is the job of an interface method.',
    questions: [
      'Is the set of possible types closed and known, or will new ones keep being added?',
      'In each case, what is the static type of the bound variable?',
      'Do interface cases come before concrete cases that would also match them?',
      'What should happen in `default`, and do I need a separate `case nil`?',
    ],
    approach: [
      'List every type that can reach the switch, plus nil.',
      'Order cases from most specific to most general, since the first match wins and interface cases match many types.',
      'Use one type per case when you need the bound variable as that type; multi-type cases give you the original interface type.',
      'Make `default` either handle the unknown safely or return an error naming the type (`%T`).',
      'If several cases do the same thing, ask whether an interface method would replace the switch.',
    ],
    rulesOfThumb: [
      'Closed set and behaviour lives outside the types: type switch. Open set and behaviour belongs to each type: interface method.',
      'Always include `default` when the input comes from outside your code.',
      '`case nil` matches only a nil interface; a typed nil pointer matches its pointer type case.',
    ],
    misconceptions: [
      {
        myth: 'In `case int, string:`, the variable is an `int` or a `string`.',
        reality: 'In multi-type cases the variable keeps the static type of the switched expression, so you must assert again.',
      },
    ],
    models: ['run-it-in-your-head', 'small-interfaces'],
  },
}
