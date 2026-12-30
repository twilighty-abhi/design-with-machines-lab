import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l3c.ts'

export const lesson: Lesson = {
  id: 'l3-reflect-basics',
  moduleId: 'l3-m18-reflection',
  title: 'Types, values and kinds',
  minutes: 14,
  objectives: [
    'Get a reflect.Type and reflect.Value from an interface value with TypeOf and ValueOf',
    'Use reflect.TypeFor[T]() (Go 1.22) to get a Type without a value',
    'Distinguish Kind (the underlying category) from Type (the exact named type)',
    'Walk struct fields and read struct tags, using the Fields iterators (Go 1.26)',
    'Recognize the run-time panics reflection trades for compile-time errors',
  ],
  skills: ['interfaces'],
  intro: md(
    "Package `reflect` lets a program inspect values whose types it doesn't know at compile time. It's how `encoding/json` finds your struct's fields and their `json:\"...\"` tags, how `fmt` prints any value with `%v`, and how `text/template` calls methods by name.",
    "Reflection starts from an interface value. When you pass something as `any`, Go stores a (dynamic type, value) pair, as you saw in Level 2. `reflect.TypeOf(x)` hands you the type half as a `reflect.Type`, and `reflect.ValueOf(x)` hands you the whole thing as a `reflect.Value` you can query.",
    "The price is that the compiler can no longer check your work. A wrong method call on a `reflect.Value` is a **run-time panic**, code is harder to read, and it runs slower. Library code that must handle arbitrary user types (encoders, ORMs, validators) uses reflection; application code rarely should.",
  ),
  analogy: md(
    "An interface value is a sealed parcel with a shipping label (the type) and contents (the value). Normal Go code only uses the parcel through its interface methods. `reflect` is the customs inspector: it reads the label (`Type`), opens the box (`Value`), and lists every compartment and the notes attached to them (fields and tags). Customs is slow and thorough, and if you ask it to weigh a letter as if it were a crate, it stops everything (panics).",
  ),
  visual: {
    spec: {
      kind: 'interface',
      props: {
        interfaces: [
          { name: 'any', methods: [] },
          { name: 'fmt.Stringer', methods: [{ sig: 'String() string' }] },
        ],
        types: [
          { name: 'Celsius', methods: [{ sig: 'String() string', receiver: 'value' }] },
          { name: 'User', methods: [] },
        ],
      },
    },
    caption: md(
      "Reflection reads exactly what an interface value holds. Put a `Celsius` or a `*User` into an `any` and inspect the pair: `reflect.TypeOf` returns the **dynamic type** half (`main.Celsius`, `*main.User`) and `reflect.ValueOf` wraps the pair. A nil interface has no dynamic type, which is why `reflect.TypeOf(nil)` returns `nil` and `reflect.ValueOf(nil)` returns an invalid `Value`.",
    ),
  },
  internals: md(
    "### Type and Value",
    "- `reflect.Type` is an interface describing a Go type: `Name()`, `PkgPath()`, `Kind()`, `Elem()` (for pointers, slices, maps, channels), `NumField()`/`Field(i)` for structs, `NumMethod()`/`Method(i)`, and more. Two `Type`s for identical types are `==`.\n- `reflect.Value` is a struct holding a type, a pointer to the data and some flags. Its accessor methods are kind-specific: `Int()` works for all signed integer kinds, `String()` for strings, `Len()` for slices, maps, strings, arrays and channels. Calling one on the wrong kind panics, e.g. `reflect: call of reflect.Value.Int on string Value`.\n- `v.Interface()` converts back to `any`; a type assertion then recovers the concrete value.",
    "### Kind versus Type",
    "`Kind` is the category of the **underlying** type: `Int`, `Float64`, `String`, `Struct`, `Slice`, `Pointer`, `Map`, `Interface` and so on: 26 kinds plus `Invalid`. `Type` is the exact type. `Celsius` (defined as `float64`) has Type `main.Celsius` and Kind `float64`. Generic reflection code switches on `Kind`, because there are infinitely many types but only a few kinds.",
    "### Getting a Type without a value",
    "`reflect.TypeFor[T]()` (Go 1.22) returns the `Type` for `T` directly. It's especially useful for interface types: `reflect.TypeOf(err)` describes whatever is *inside* `err` (or returns `nil`), while `reflect.TypeFor[error]()` describes the interface type `error` itself. Before 1.22 the idiom was `reflect.TypeOf((*error)(nil)).Elem()`.",
    "### Struct fields and tags",
    "`Type.Field(i)` returns a `reflect.StructField` with `Name`, `Type`, `Tag`, `Offset`, `Index` and `Anonymous` (embedded). `f.Tag.Get(\"json\")` parses the conventional `key:\"value\"` tag format; `Tag.Lookup` also tells you whether the key was present. `f.IsExported()` reports whether the field is exported. **Go 1.26** added iterators: `Type.Fields()` yields each `StructField`, and `Value.Fields()` yields `(StructField, Value)` pairs, so you can write `for f, fv := range v.Fields()`. (`Methods()` iterators were added at the same time.)",
    "### Unexported fields",
    "Reflection can **read** unexported fields of a value (`v.Field(i).Bool()` works), but `Interface()` on them panics with `reflect.Value.Interface: cannot return value obtained from unexported field or method`, and they can never be set. This keeps reflection from breaking package encapsulation.",
    "### gc implementation detail",
    "A `reflect.Type` is backed by the same runtime type descriptor (`abi.Type`) that interface values and the garbage collector use. The compiler emits one descriptor per type; struct tags and field names live in it, which is why they're available at run time at all.",
  ),
  deepDive: md(
    "### Common entry points",
    fence(`t := reflect.TypeOf(x)        // Type of the dynamic value in x (nil if x is nil)
v := reflect.ValueOf(x)       // Value wrapping the dynamic value
if v.Kind() == reflect.Pointer {
	v = v.Elem()              // follow the pointer
}
switch v.Kind() {
case reflect.Struct:
	for f, fv := range v.Fields() { /* ... */ }
case reflect.Slice:
	for i := range v.Len() { _ = v.Index(i) }
case reflect.Map:
	for k, e := range v.Seq2() { _, _ = k, e } // Go 1.23 iterator
}`),
    "### Printing types",
    "`fmt.Printf(\"%T\", x)` uses reflection to print the dynamic type; `%v` of a `reflect.Value` prints the value it holds, not the wrapper. A `Pointer` kind prints as `ptr`.",
    "### Why tags are strings",
    "Struct tags are uninterpreted strings in the language spec. The `key:\"value\"` convention is defined by `reflect.StructTag`, and `go vet` checks that tags follow it. Each library (json, xml, db, validate) picks its own key and its own option syntax.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"reflect"
)

type Celsius float64

type User struct {
	Name  string \`json:"name" validate:"required"\`
	Email string \`json:"email,omitempty"\`
	Age   int    \`json:"age"\`
	admin bool
}

func describe(x any) {
	t := reflect.TypeOf(x)
	v := reflect.ValueOf(x)
	fmt.Printf("type=%v kind=%v value=%v\\n", t, t.Kind(), v)
}

func main() {
	describe(42)
	describe(Celsius(21.5))
	describe([]string{"a", "b"})
	describe(&User{Name: "Ann"})

	t := reflect.TypeFor[User]()
	fmt.Println(t.Name(), t.Kind(), t.NumField())
	for f := range t.Fields() {
		fmt.Printf("%-5s %-6v json=%q exported=%v\\n", f.Name, f.Type, f.Tag.Get("json"), f.IsExported())
	}

	v := reflect.ValueOf(User{Name: "Ann", Age: 36})
	for f, fv := range v.Fields() {
		if f.IsExported() {
			fmt.Println(f.Name, "=", fv.Interface())
		}
	}
	fmt.Println(v.FieldByName("Age").Int() + 1)
}`,
    expectedOutput: `type=int kind=int value=42
type=main.Celsius kind=float64 value=21.5
type=[]string kind=slice value=[a b]
type=*main.User kind=ptr value=&{Ann  0 false}
User struct 4
Name  string json="name" exported=true
Email string json="email,omitempty" exported=true
Age   int    json="age" exported=true
admin bool   json="" exported=false
Name = Ann
Email =
Age = 36
37`,
  },
  walkthrough: [
    { lines: [17, 21], text: "`describe` receives an `any`. `TypeOf` and `ValueOf` unpack the interface's dynamic type and value." },
    { lines: [24, 27], text: "Type versus kind: `Celsius` has type `main.Celsius` but kind `float64`. A `[]string` has kind `slice`. A `*User` has kind `ptr` (the `String` form of `reflect.Pointer`)." },
    { lines: [29, 30], text: "`reflect.TypeFor[User]()` (Go 1.22) gets the type without building a value. A struct type has a name, kind `struct`, and 4 fields, including the unexported one." },
    { lines: [31, 33], text: "`t.Fields()` (Go 1.26) iterates over `StructField`s. `Tag.Get(\"json\")` returns the raw option string, including `,omitempty`; parsing the options is up to the library." },
    { lines: [35, 40], text: "`v.Fields()` yields each field's descriptor **and** its `Value`. We skip unexported fields because `Interface()` on them would panic." },
    { lines: [41, 41], text: "`FieldByName` finds a field by name; `Int()` returns an `int64` for any signed integer kind." },
  ],
  mistakes: [
    {
      title: 'Calling a kind-specific method on the wrong kind',
      wrong: `v := reflect.ValueOf("hi")
fmt.Println(v.Int())`,
      right: `v := reflect.ValueOf("hi")
switch v.Kind() {
case reflect.Int, reflect.Int64:
	fmt.Println(v.Int())
case reflect.String:
	fmt.Println(v.String())
}`,
      explanation: md(
        "The compiler can't check this; it fails at run time:",
        fence(`panic: reflect: call of reflect.Value.Int on string Value`, 'text'),
        "Always switch on `Kind()` before calling kind-specific accessors.",
      ),
    },
    {
      title: 'Comparing Type to a kind, or switching on Type for categories',
      wrong: `if reflect.TypeOf(x) == reflect.TypeOf(0.0) { // misses Celsius
	...
}`,
      right: `if reflect.TypeOf(x).Kind() == reflect.Float64 {
	...
}`,
      explanation: "`Type` equality is exact: `Celsius` is not `float64`. If your code cares about the representation (\"any float\"), compare `Kind()`. Compare `Type`s only when you need one specific type.",
    },
    {
      title: 'Forgetting to dereference pointers',
      wrong: `v := reflect.ValueOf(&user)
n := v.NumField() // panics: v is a pointer`,
      right: `v := reflect.ValueOf(&user)
if v.Kind() == reflect.Pointer {
	v = v.Elem()
}
n := v.NumField()`,
      explanation: md(
        "Struct methods on a pointer `Value` panic:",
        fence(`panic: reflect: call of reflect.Value.NumField on ptr Value`, 'text'),
        "Callers often pass pointers to structs, so reflective code usually starts by following pointers with `Elem()` (or `reflect.Indirect(v)`).",
      ),
    },
    {
      title: 'Calling Interface() on an unexported field',
      wrong: `for f, fv := range v.Fields() {
	fmt.Println(f.Name, fv.Interface())
}`,
      right: `for f, fv := range v.Fields() {
	if !f.IsExported() {
		continue
	}
	fmt.Println(f.Name, fv.Interface())
}`,
      explanation: md(
        "Reflection can't be used to smuggle unexported data out of a package:",
        fence(`panic: reflect.Value.Interface: cannot return value obtained from unexported field or method`, 'text'),
        "Skip unexported fields, as `encoding/json` does.",
      ),
    },
  ],
  bestPractices: [
    "Use reflection only when the set of types is truly open (encoders, validators, test helpers); otherwise use interfaces or generics.",
    "Switch on `Kind()` before calling kind-specific `Value` methods, and follow pointers with `Elem()`.",
    "Use `reflect.TypeFor[T]()` to name a type, especially an interface type.",
    "Read tags with `Tag.Lookup`/`Tag.Get` and keep the conventional `key:\"value\"` format so `go vet` can check it.",
    "Skip unexported fields; reflection respects package boundaries.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'Types and kinds. What does this print?',
      code: `package main

import (
	"fmt"
	"reflect"
)

type ID string

type Point struct{ X, Y int }

func main() {
	vals := []any{ID("a7"), Point{1, 2}, &Point{}, map[string]int{}}
	for _, x := range vals {
		t := reflect.TypeOf(x)
		fmt.Println(t, t.Kind())
	}
	fmt.Println(reflect.TypeOf(nil) == nil)
}`,
      answer: `main.ID string
main.Point struct
*main.Point ptr
map[string]int map
true`,
      explanation: "The type is the exact (possibly named) type; the kind is its underlying category. A nil interface has no dynamic type, so `TypeOf(nil)` is `nil`.",
    },
    {
      kind: 'mcq',
      prompt: 'Why does `reflect.TypeOf(err)` not give you the `error` interface type?',
      options: [
        'Because error is a built-in type that reflect doesn\'t support',
        'Because TypeOf takes an `any`, so it sees only the dynamic type stored in err (or nil)',
        'Because interfaces have no Type',
        'It does; both forms are identical',
      ],
      answer: 1,
      explanation: "Passing `err` to `TypeOf(any)` copies its dynamic type and value into a new interface; the static type `error` is gone. `reflect.TypeFor[error]()` (Go 1.22) gives the interface type itself.",
    },
    {
      kind: 'predict',
      prompt: 'Reading struct tags. What is printed?',
      code: `package main

import (
	"fmt"
	"reflect"
)

type Item struct {
	SKU   string \`json:"sku" db:"sku_code"\`
	Price int    \`json:"-"\`
	Notes string
}

func main() {
	t := reflect.TypeFor[Item]()
	for f := range t.Fields() {
		db, ok := f.Tag.Lookup("db")
		fmt.Printf("%s %q %q %v\\n", f.Name, f.Tag.Get("json"), db, ok)
	}
}`,
      answer: `SKU "sku" "sku_code" true
Price "-" "" false
Notes "" "" false`,
      explanation: "`Get` returns the value for a key or `\"\"`. `Lookup` also reports presence. The `-` is just the string `encoding/json` interprets as \"skip this field\"; reflect itself gives it no meaning.",
    },
    {
      kind: 'findbug',
      prompt: '`countFields(&cfg)` panics. Click the line that needs a fix before it.',
      code: `func countFields(x any) int {
	v := reflect.ValueOf(x)
	n := 0
	for i := 0; i < v.NumField(); i++ {
		if v.Type().Field(i).IsExported() {
			n++
		}
	}
	return n
}`,
      bugLines: [4],
      explanation: "`x` holds a `*Config`, so `v.Kind()` is `Pointer` and `v.NumField()` panics with `call of reflect.Value.NumField on ptr Value`. Insert `if v.Kind() == reflect.Pointer { v = v.Elem() }` after line 2.",
    },
  ],
  exercises: [
    {
      id: 'l3-reflect-basics-ex1',
      title: 'A struct-tag validator',
      kind: 'challenge',
      difficulty: 'hard',
      prompt: md(
        "Validation libraries read rules from struct tags. Implement `Validate(x any) []string` for this tag format:",
        fence(`type Signup struct {
	Name  string \`validate:"required,max=20"\`
	Email string \`validate:"required"\`
	Age   int    \`validate:"max=150"\`
	Bio   string // no tag: never checked
}`),
        "- `x` may be a struct or a pointer to a struct; for anything else return `[]string{\"not a struct\"}`.\n- `required`: the field must not be its zero value. Message: `\"<Field>: required\"`.\n- `max=N`: for a `string`, its length in bytes must be ≤ N; for an `int`, its value must be ≤ N. Message: `\"<Field>: max N\"`.\n- Rules are comma-separated and checked in order; return messages in field order, or `nil` if everything is valid.",
      ),
      starter: `package main

import (
	"fmt"
	"reflect"
	"strconv"
	"strings"
)

type Signup struct {
	Name  string \`validate:"required,max=20"\`
	Email string \`validate:"required"\`
	Age   int    \`validate:"max=150"\`
	Bio   string
}

// Validate checks the validate tags on the fields of a struct (or pointer
// to struct) and returns one message per failed rule, in field order.
func Validate(x any) []string {
	// TODO: get a reflect.Value, follow a pointer, check for a struct,
	// then range over v.Fields() and apply each rule in the tag.
	_, _, _ = reflect.ValueOf, strconv.Atoi, strings.Cut
	return nil
}

func main() {
	fmt.Println(Validate(&Signup{Name: "A very long name indeed!", Age: 200}))
}`,
      solution: `package main

import (
	"fmt"
	"reflect"
	"strconv"
	"strings"
)

type Signup struct {
	Name  string \`validate:"required,max=20"\`
	Email string \`validate:"required"\`
	Age   int    \`validate:"max=150"\`
	Bio   string
}

// Validate checks the validate tags on the fields of a struct (or pointer
// to struct) and returns one message per failed rule, in field order.
func Validate(x any) []string {
	v := reflect.ValueOf(x)
	if v.Kind() == reflect.Pointer {
		v = v.Elem()
	}
	if v.Kind() != reflect.Struct {
		return []string{"not a struct"}
	}
	var problems []string
	for f, fv := range v.Fields() {
		tag, ok := f.Tag.Lookup("validate")
		if !ok {
			continue
		}
		for rule := range strings.SplitSeq(tag, ",") {
			name, arg, _ := strings.Cut(rule, "=")
			switch name {
			case "required":
				if fv.IsZero() {
					problems = append(problems, f.Name+": required")
				}
			case "max":
				limit, err := strconv.Atoi(arg)
				if err != nil {
					continue
				}
				var n int
				switch fv.Kind() {
				case reflect.String:
					n = len(fv.String())
				case reflect.Int:
					n = int(fv.Int())
				}
				if n > limit {
					problems = append(problems, fmt.Sprintf("%s: max %d", f.Name, limit))
				}
			}
		}
	}
	return problems
}

func main() {
	fmt.Println(Validate(&Signup{Name: "A very long name indeed!", Age: 200}))
}`,
      hints: [
        "Start with `v := reflect.ValueOf(x)`; if `v.Kind() == reflect.Pointer`, set `v = v.Elem()`. Then check `v.Kind() == reflect.Struct`.",
        "`for f, fv := range v.Fields()` gives the `StructField` (for `f.Name` and `f.Tag.Lookup(\"validate\")`) and the field's `Value`.",
        "Split the tag with `strings.SplitSeq(tag, \",\")` and each rule with `strings.Cut(rule, \"=\")`. `fv.IsZero()` checks `required`; switch on `fv.Kind()` to read `fv.String()` or `fv.Int()` for `max`.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"slices"
	"testing"
)

func TestValidate(t *testing.T) {
	ok := Signup{Name: "Ann", Email: "ann@example.com", Age: 36}
	if got := Validate(ok); len(got) != 0 {
		t.Errorf("valid struct: got %q, want no problems", got)
	}
	bad := &Signup{Name: "A very long name indeed!", Age: 200, Bio: "no tag, never checked"}
	want := []string{"Name: max 20", "Email: required", "Age: max 150"}
	if got := Validate(bad); !slices.Equal(got, want) {
		t.Errorf("pointer to invalid struct:\\n got %q\\nwant %q", got, want)
	}
	type Other struct {
		Code  string \`validate:"required"\`
		Count int    \`validate:"required,max=3"\`
		note  string
	}
	want = []string{"Code: required", "Count: required"}
	if got := Validate(Other{}); !slices.Equal(got, want) {
		t.Errorf("zero Other:\\n got %q\\nwant %q", got, want)
	}
	if got := Validate(Other{Code: "x", Count: 4}); !slices.Equal(got, []string{"Count: max 3"}) {
		t.Errorf("Other{Count: 4}: got %q", got)
	}
	if got := Validate(42); !slices.Equal(got, []string{"not a struct"}) {
		t.Errorf("Validate(42) = %q, want [not a struct]", got)
	}
}`,
      },
      expectedOutputDescription: '`TestValidate` passes for values, pointers, a second struct type and a non-struct.',
    },
  ],
  summary: [
    'reflect.TypeOf and reflect.ValueOf unpack the (dynamic type, value) pair inside an interface value.',
    'Kind is the underlying category (struct, slice, ptr, float64); Type is the exact named type.',
    'reflect.TypeFor[T]() (Go 1.22) names a type without a value, including interface types.',
    'Struct fields and tags are available at run time; Type.Fields and Value.Fields (Go 1.26) iterate them.',
    'Mistakes that the compiler would catch become run-time panics: check Kind, follow pointers, skip unexported fields.',
  ],
  furtherReading: [
    { title: 'Go blog: The Laws of Reflection', url: 'https://go.dev/blog/laws-of-reflection', kind: 'blog' },
    { title: 'Package reflect', url: 'https://pkg.go.dev/reflect', kind: 'package' },
    { title: 'Package reflect: StructTag', url: 'https://pkg.go.dev/reflect#StructTag', kind: 'package' },
    { title: 'Language spec: Struct types (tags)', url: 'https://go.dev/ref/spec#Struct_types', kind: 'spec' },
  ],
  glossary: ['reflection', 'interface-value', 'struct-tag', 'underlying-type', 'defined-type', 'any', 'settability'],
  thinking: {
    model:
      'Every interface value is a pair (dynamic type, value), and reflection opens that pair at run time: `TypeOf` hands you the type, `ValueOf` the value. **Kind** is the shape (struct, slice, pointer), **Type** is the name; code that works for any type switches on Kind.',
    questions: [
      'Do I need reflection at all, or would generics or an interface express this?',
      'Am I asking about the exact named type, or about its underlying shape (Kind)?',
      'Could the value be a pointer, an interface or nil, so I must follow `Elem` first?',
      'Which struct fields are exported, and which tags do I read?',
      'What happens when a caller passes a type I did not plan for: a clear error, or a panic?',
    ],
    approach: [
      'Get the `reflect.Value`, follow pointers with `Elem` (checking for nil) until you reach the real value.',
      'Switch on `Kind()` and handle each kind you support; return an error for the rest.',
      'For structs, iterate fields, skip unexported ones, and read `Tag.Get` or `Tag.Lookup`.',
      'Cache per-type work (field lists, parsed tags) in a map keyed by `reflect.Type`.',
      'Test with pointers, nil, nested structs and unexported fields, not only the happy type.',
    ],
    rulesOfThumb: [
      'Check `Kind` before calling kind-specific methods like `Len`, `Field` or `Int`; the wrong kind panics.',
      'Use `reflect.TypeFor[T]()` when you need the type of an interface or a type you have no value for.',
      'Keep reflection behind a typed API so the rest of the code never sees `reflect.Value`.',
    ],
    misconceptions: [
      {
        myth: 'Reflection lets me read any field, exported or not.',
        reality: 'You can inspect unexported fields, but calling `Interface()` on them panics and you cannot set them. Packages like `encoding/json` skip them for this reason.',
      },
    ],
    models: ['run-it-in-your-head', 'small-interfaces', 'name-the-tradeoff'],
  },
}
