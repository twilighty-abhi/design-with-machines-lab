import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l3c.ts'

export const lesson: Lesson = {
  id: 'l3-reflect-setting',
  moduleId: 'l3-m18-reflection',
  title: 'Setting values and the laws of reflection',
  minutes: 12,
  objectives: [
    'State the three laws of reflection',
    'Explain addressability and settability, and why ValueOf(x) can never set x',
    'Modify variables and struct fields through a pointer with Elem and the Set methods',
    'Create values with reflect.New and convert back with Interface',
    'Judge when generics, interfaces or code generation beat reflection',
  ],
  skills: ['interfaces'],
  intro: md(
    "Reading through reflection is half the story. Decoders such as `json.Unmarshal` must also **write**: they create values and fill struct fields whose types they discover at run time. `reflect.Value` has setters for that (`SetInt`, `SetString`, `Set`...), but they only work on values that are **settable**.",
    "The rule follows from Go's value semantics. `reflect.ValueOf(x)` receives a **copy** of `x` inside an interface. Changing that copy would be useless and confusing, so reflect forbids it and panics instead. To modify `x`, you pass `&x`, then follow the pointer with `Elem()`; the result refers to the real variable and can be set.",
    "Rob Pike's \"Laws of Reflection\" sums up the model in three rules, and this lesson works through all of them. It ends with the most useful one in practice: **don't reach for reflection if something else will do**.",
  ),
  analogy: md(
    "`reflect.ValueOf(x)` is a photocopy of a form. You can read every field on it, but writing on the photocopy doesn't change the original in the filing cabinet, so the clerk (reflect) refuses to let you try. `reflect.ValueOf(&x).Elem()` is the cabinet drawer itself: now your edits land on the real form.",
  ),
  visual: {
    spec: {
      kind: 'exec',
      props: {
        title: 'Settability: a copy versus the variable itself',
        code: `package main

import (
	"fmt"
	"reflect"
)

func main() {
	x := 3.4
	v := reflect.ValueOf(x)
	p := reflect.ValueOf(&x)
	e := p.Elem()
	e.SetFloat(7.1)
	fmt.Println(x, v.Float(), v.CanSet(), e.CanSet())
}`,
        steps: [
          {
            line: 9,
            note: "A plain `float64` variable.",
            frames: [{ func: 'main', vars: [{ name: 'x', type: 'float64', value: '3.4', addr: '0xc000012080', changed: true }] }],
          },
          {
            line: 10,
            note: "`ValueOf(x)` gets `x` through an `any` parameter, i.e. a **copy** of 3.4. The `Value` refers to that copy, not to `x`, so it is not addressable and `CanSet()` is false.",
            frames: [{ func: 'main', vars: [
              { name: 'x', type: 'float64', value: '3.4', addr: '0xc000012080' },
              { name: 'v', type: 'reflect.Value', value: 'float64 3.4 (copy, CanSet=false)', pointsTo: 'copy', changed: true },
            ] }],
            heap: [{ id: 'copy', label: 'float64 (copy made for the interface)', fields: [{ name: 'value', type: 'float64', value: '3.4' }] }],
          },
          {
            line: 11,
            note: "`ValueOf(&x)` copies the **pointer**. The pointer value itself still isn't settable, but it leads to `x`.",
            frames: [{ func: 'main', vars: [
              { name: 'x', type: 'float64', value: '3.4', addr: '0xc000012080' },
              { name: 'v', type: 'reflect.Value', value: 'float64 3.4 (copy, CanSet=false)', pointsTo: 'copy' },
              { name: 'p', type: 'reflect.Value', value: '*float64 0xc000012080', pointsTo: '0xc000012080', changed: true },
            ] }],
            heap: [{ id: 'copy', label: 'float64 (copy made for the interface)', fields: [{ name: 'value', type: 'float64', value: '3.4' }] }],
          },
          {
            line: 12,
            note: "`Elem()` follows the pointer. The resulting `Value` **is** the variable `x`: addressable and settable.",
            frames: [{ func: 'main', vars: [
              { name: 'x', type: 'float64', value: '3.4', addr: '0xc000012080' },
              { name: 'v', type: 'reflect.Value', value: 'float64 3.4 (copy, CanSet=false)', pointsTo: 'copy' },
              { name: 'p', type: 'reflect.Value', value: '*float64 0xc000012080', pointsTo: '0xc000012080' },
              { name: 'e', type: 'reflect.Value', value: 'float64 at 0xc000012080 (CanSet=true)', pointsTo: '0xc000012080', changed: true },
            ] }],
            heap: [{ id: 'copy', label: 'float64 (copy made for the interface)', fields: [{ name: 'value', type: 'float64', value: '3.4' }] }],
          },
          {
            line: 13,
            note: "`SetFloat` writes through `e` into `x`. The copy behind `v` is untouched.",
            frames: [{ func: 'main', vars: [
              { name: 'x', type: 'float64', value: '7.1', addr: '0xc000012080', changed: true },
              { name: 'v', type: 'reflect.Value', value: 'float64 3.4 (copy, CanSet=false)', pointsTo: 'copy' },
              { name: 'p', type: 'reflect.Value', value: '*float64 0xc000012080', pointsTo: '0xc000012080' },
              { name: 'e', type: 'reflect.Value', value: 'float64 at 0xc000012080 (CanSet=true)', pointsTo: '0xc000012080' },
            ] }],
            heap: [{ id: 'copy', label: 'float64 (copy made for the interface)', fields: [{ name: 'value', type: 'float64', value: '3.4' }] }],
          },
          {
            line: 14,
            note: "`x` is now 7.1; `v` still reads its copy, 3.4.",
            frames: [{ func: 'main', vars: [
              { name: 'x', type: 'float64', value: '7.1', addr: '0xc000012080' },
              { name: 'v', type: 'reflect.Value', value: 'float64 3.4 (copy, CanSet=false)', pointsTo: 'copy' },
              { name: 'e', type: 'reflect.Value', value: 'float64 at 0xc000012080 (CanSet=true)', pointsTo: '0xc000012080' },
            ] }],
            heap: [{ id: 'copy', label: 'float64 (copy made for the interface)', fields: [{ name: 'value', type: 'float64', value: '3.4' }] }],
            output: '7.1 3.4 false true\n',
          },
        ],
      },
    },
    caption: md(
      "Compare the two routes. `ValueOf(x)` wraps a copy and can only read. `ValueOf(&x).Elem()` wraps the variable itself, so writes are visible in `x`. Addresses are illustrative; where the copy lives (heap or stack) is up to escape analysis.",
    ),
  },
  internals: md(
    "### The three laws (from the Go blog)",
    "1. **Reflection goes from interface value to reflection object.** `TypeOf` and `ValueOf` take an `any`.\n2. **Reflection goes from reflection object to interface value.** `v.Interface()` returns an `any`; a type assertion recovers the concrete type.\n3. **To modify a reflection object, the value must be settable.**",
    "### Addressable and settable",
    "- A `Value` is **addressable** if it refers to a location in memory: the result of `Elem()` on a pointer, an element of an addressable array or of any slice, or a field of an addressable struct. `CanAddr()` reports it.\n- A `Value` is **settable** if it is addressable **and** wasn't obtained through an unexported struct field. `CanSet()` reports it.\n- `Set*` on a non-settable value panics: `reflect: reflect.Value.SetFloat using unaddressable value`, or `... using value obtained using unexported field`.\n- Setters are kind-checked: `SetInt` works for any signed integer kind, `SetString` for strings. `v.Set(x)` requires `x`'s type to be assignable to `v`'s type.",
    "### Creating values",
    "`reflect.New(t)` allocates a zero value of type `t` and returns a `Value` holding a **pointer** to it, the reflective equivalent of `new(T)`. `reflect.Zero(t)` returns a non-settable zero value. `reflect.MakeSlice`, `MakeMap` and `MakeChan` mirror `make`. Decoders use exactly these to build results.",
    "### Costs (gc implementation)",
    "Reflection works through type descriptors at run time, so the compiler can't inline, constant-fold or bounds-check-eliminate it. Recorded with Go 1.27.5 on an AMD Ryzen 7 7735HS (`go test -bench . -benchmem`):",
    fence(`BenchmarkDirect-16                	1000000000	         0.6715 ns/op	       0 B/op	       0 allocs/op
BenchmarkReflectField-16          	208196820	         7.555 ns/op	       0 B/op	       0 allocs/op
BenchmarkReflectFieldByName-16    	17641228	        69.62 ns/op	       0 B/op	       0 allocs/op`, 'text'),
    "Setting a field by index through reflect was about 10× slower than direct assignment here, and looking it up by name about 100×. Absolute numbers vary by machine; the lesson is to look up fields once (cache the index or `StructField`) and reuse it, as `encoding/json` does.",
  ),
  deepDive: md(
    "### Reflection, interfaces or generics?",
    "- **Interfaces** when behavior varies by type and each type can implement a method: `fmt.Stringer`, `io.Reader`, `json.Marshaler`.\n- **Generics** when the algorithm is the same for many types and the types are known at compile time: `slices.Sort`, `maps.Keys`, a `Set[T]`. You keep type safety and get compiled code.\n- **Reflection** when the code must handle *arbitrary* types whose structure it discovers at run time: serializers, ORMs, dependency injection, `fmt`, test helpers like `reflect.DeepEqual`.\n- **Code generation** (`go generate`, `stringer`, protobuf) when you need reflection-like flexibility without the run-time cost.",
    "Many libraries combine them: a generic front end (`func Get[T any](key string) (T, error)`) over a reflective core. Since Go 1.18, much code that used to need reflection (generic containers, `Max`, `Map`) shouldn't use it any more.",
    "### Calling methods",
    fence(`m := reflect.ValueOf(obj).MethodByName("Validate")
if m.IsValid() {
	out := m.Call(nil) // []reflect.Value of results
	fmt.Println(out[0].Interface())
}`),
    "`Call` checks argument counts and types at run time and panics on mismatch. Prefer an interface (`type Validator interface{ Validate() error }`) and a type assertion: same flexibility, checked by the compiler.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"reflect"
)

type Config struct {
	Host    string
	Port    int
	Debug   bool
	retries int
}

func main() {
	x := 3.4
	v := reflect.ValueOf(x)
	fmt.Println(v.CanSet())

	p := reflect.ValueOf(&x)
	e := p.Elem()
	fmt.Println(p.CanSet(), e.CanSet())
	e.SetFloat(7.1)
	fmt.Println(x)

	cfg := Config{Host: "localhost"}
	cv := reflect.ValueOf(&cfg).Elem()
	cv.FieldByName("Port").SetInt(8080)
	cv.FieldByName("Debug").SetBool(true)
	fmt.Println(cv.FieldByName("retries").CanSet())
	fmt.Printf("%+v\\n", cfg)

	np := reflect.New(reflect.TypeFor[Config]())
	np.Elem().Field(0).SetString("example.com")
	c2 := np.Interface().(*Config)
	fmt.Println(c2.Host, c2.Port)

	var y any = x
	fmt.Println(reflect.ValueOf(y).Interface().(float64) * 2)
}`,
    expectedOutput: `false
false true
7.1
false
{Host:localhost Port:8080 Debug:true retries:0}
example.com 0
14.2`,
  },
  walkthrough: [
    { lines: [16, 18], text: "`ValueOf(x)` holds a copy of `x`, so it is not settable. Calling `v.SetFloat` here would panic." },
    { lines: [20, 24], text: "The pointer `p` itself isn't settable either (it's a copy of `&x`), but `p.Elem()` is the variable `x`. `SetFloat` writes through it, and `x` becomes 7.1." },
    { lines: [26, 31], text: "The same pattern for structs: `ValueOf(&cfg).Elem()` is the addressable struct, so its exported fields are settable. The unexported `retries` field is addressable but **not** settable." },
    { lines: [33, 36], text: "`reflect.New(t)` returns a `Value` holding a `*Config` to a fresh zero value. After setting field 0, `Interface()` plus a type assertion gives back an ordinary `*Config` (second law)." },
    { lines: [38, 39], text: "A round trip: interface → `reflect.Value` (first law) → interface (second law) → `float64`." },
  ],
  mistakes: [
    {
      title: 'Setting through ValueOf(x) instead of ValueOf(&x).Elem()',
      wrong: `x := 3.4
v := reflect.ValueOf(x)
v.SetFloat(7.1)`,
      right: `x := 3.4
v := reflect.ValueOf(&x).Elem()
v.SetFloat(7.1)`,
      explanation: md(
        "`v` refers to a copy, and reflect refuses to modify copies:",
        fence(`panic: reflect: reflect.Value.SetFloat using unaddressable value`, 'text'),
        "This is why `json.Unmarshal(data, &v)` needs a pointer: it returns an `*InvalidUnmarshalError` if you pass a non-pointer.",
      ),
    },
    {
      title: 'Setting an unexported field',
      wrong: `type C struct{ port int }

reflect.ValueOf(&c).Elem().Field(0).SetInt(1)`,
      right: `type C struct{ Port int }

reflect.ValueOf(&c).Elem().Field(0).SetInt(1)`,
      explanation: md(
        "Unexported fields are readable but never settable through reflection:",
        fence(`panic: reflect: reflect.Value.SetInt using value obtained using unexported field`, 'text'),
        "That's why `encoding/json` ignores lowercase fields. Export the field, or give the type a method that sets it.",
      ),
    },
    {
      title: 'Using a setter of the wrong kind',
      wrong: `cv.FieldByName("Port").SetString("8080") // Port is an int`,
      right: `n, err := strconv.Atoi("8080")
if err != nil {
	return err
}
cv.FieldByName("Port").SetInt(int64(n))`,
      explanation: md(
        "Setters are checked against the field's kind at run time:",
        fence(`panic: reflect: call of reflect.Value.SetString on int Value`, 'text'),
        "Switch on `Kind()` and convert the input before setting.",
      ),
    },
    {
      title: 'Using reflection where generics or an interface would do',
      wrong: `func Max(xs any) any {
	v := reflect.ValueOf(xs)
	best := v.Index(0)
	for i := 1; i < v.Len(); i++ {
		if v.Index(i).Int() > best.Int() { // only works for ints, panics otherwise
			best = v.Index(i)
		}
	}
	return best.Interface()
}`,
      right: `func Max[T cmp.Ordered](xs []T) T {
	best := xs[0]
	for _, x := range xs[1:] {
		best = max(best, x)
	}
	return best
}`,
      explanation: "The reflective version accepts anything, checks nothing at compile time, returns `any` that callers must assert, and is slow. The generic version is type-safe and compiled. Before writing reflection, ask whether a type parameter or a small interface expresses the same thing.",
    },
  ],
  bestPractices: [
    "To modify something, pass a pointer and use `Elem()`; check `CanSet()` when the input isn't under your control.",
    "Switch on `Kind()` and convert inputs (with `strconv`) before calling `SetInt`, `SetString` and friends.",
    "Look up fields once and cache their indexes when reflection runs in a hot path.",
    "Hide reflection behind a small, typed API (often generic) so callers never handle `reflect.Value`.",
    "Prefer interfaces and generics; use reflection only for genuinely arbitrary types.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'Settability. What does this print?',
      code: `package main

import (
	"fmt"
	"reflect"
)

type T struct {
	A int
	b int
}

func main() {
	t := T{A: 1, b: 2}
	v := reflect.ValueOf(t)
	pv := reflect.ValueOf(&t).Elem()
	fmt.Println(v.Field(0).CanSet(), pv.Field(0).CanSet(), pv.Field(1).CanSet())
	fmt.Println(pv.Field(1).CanAddr(), pv.Field(1).Int())
	pv.Field(0).SetInt(10)
	fmt.Println(t.A, v.Field(0).Int())
}`,
      answer: `false true false
true 2
10 1`,
      explanation: "`v` wraps a copy of `t`: nothing in it is settable. Through the pointer, field `A` is settable; field `b` is addressable and readable but not settable (unexported). Setting `A` changes `t`, while `v` still sees its copy with `A == 1`.",
    },
    {
      kind: 'mcq',
      prompt: 'Why must you call `json.Unmarshal(data, &cfg)` rather than `json.Unmarshal(data, cfg)`?',
      options: [
        'Because json only accepts pointers for performance',
        'Because the decoder receives an interface holding a copy; only through a pointer can it reach and set the caller\'s variable',
        'Because cfg might be nil',
        'It doesn\'t matter; both work',
      ],
      answer: 1,
      explanation: "This is the third law. A copy inside an interface isn't settable; `Elem()` of a pointer is. `Unmarshal` returns an `*InvalidUnmarshalError` for non-pointers.",
    },
    {
      kind: 'mcq',
      prompt: 'Which task is the best fit for reflection rather than generics or interfaces?',
      options: [
        'A function returning the larger of two numbers of any ordered type',
        'A Stack that holds any element type',
        'Encoding arbitrary user-defined structs into a new text format based on their field tags',
        'Calling Close on anything that has a Close method',
      ],
      answer: 2,
      explanation: "Only the encoder must discover field names and tags of types it has never seen; that requires reflection. The others are generics (`cmp.Ordered`, `Stack[T]`) or an interface (`io.Closer`).",
    },
    {
      kind: 'findbug',
      prompt: '`reset(cfg)` should zero every field of the caller\'s struct, but it panics. Click the buggy line.',
      code: `func reset(x any) {
	v := reflect.ValueOf(x)
	for i := range v.NumField() {
		f := v.Field(i)
		f.Set(reflect.Zero(f.Type()))
	}
}

func main() {
	cfg := Config{Host: "a", Port: 1}
	reset(cfg)
}`,
      bugLines: [11],
      explanation: "`reset(cfg)` passes a copy, so the fields aren't settable and `Set` panics with `using unaddressable value`. Call `reset(&cfg)` and use `v := reflect.ValueOf(x).Elem()` inside.",
    },
  ],
  exercises: [
    {
      id: 'l3-reflect-setting-ex1',
      title: 'Load config from environment-style keys',
      kind: 'challenge',
      difficulty: 'hard',
      prompt: md(
        "Implement `Load(dst any, env map[string]string) error`, a tiny version of what config libraries do with environment variables:",
        "- `dst` must be a **non-nil pointer to a struct**; otherwise return an error.\n- For each field with an `env:\"KEY\"` tag whose key exists in `env`, parse the string and set the field. Support `string`, `int` (via `strconv.Atoi`) and `bool` (via `strconv.ParseBool`).\n- Return an error mentioning the field name if parsing fails, and an error for a tagged field of any other kind when its key is present.\n- Leave fields without a tag, or whose key is missing, unchanged.",
      ),
      starter: `package main

import (
	"errors"
	"fmt"
	"reflect"
	"strconv"
)

type Config struct {
	Host    string \`env:"APP_HOST"\`
	Port    int    \`env:"APP_PORT"\`
	Debug   bool   \`env:"APP_DEBUG"\`
	Verbose bool
}

// Load sets fields of the struct pointed to by dst from env, using each
// field's env tag as the key. Fields without a tag or a matching key are left alone.
func Load(dst any, env map[string]string) error {
	// TODO
	_, _, _ = errors.New, reflect.ValueOf, strconv.Atoi
	return nil
}

func main() {
	cfg := Config{Host: "localhost", Port: 80}
	err := Load(&cfg, map[string]string{"APP_PORT": "8080", "APP_DEBUG": "true"})
	fmt.Printf("%+v %v\\n", cfg, err)
}`,
      solution: `package main

import (
	"errors"
	"fmt"
	"reflect"
	"strconv"
)

type Config struct {
	Host    string \`env:"APP_HOST"\`
	Port    int    \`env:"APP_PORT"\`
	Debug   bool   \`env:"APP_DEBUG"\`
	Verbose bool
}

// Load sets fields of the struct pointed to by dst from env, using each
// field's env tag as the key. Fields without a tag or a matching key are left alone.
func Load(dst any, env map[string]string) error {
	v := reflect.ValueOf(dst)
	if v.Kind() != reflect.Pointer || v.IsNil() || v.Elem().Kind() != reflect.Struct {
		return errors.New("dst must be a non-nil pointer to a struct")
	}
	v = v.Elem()
	for f, fv := range v.Fields() {
		key, ok := f.Tag.Lookup("env")
		if !ok {
			continue
		}
		raw, ok := env[key]
		if !ok {
			continue
		}
		if !fv.CanSet() {
			return fmt.Errorf("%s: cannot set", f.Name)
		}
		switch fv.Kind() {
		case reflect.String:
			fv.SetString(raw)
		case reflect.Int:
			n, err := strconv.Atoi(raw)
			if err != nil {
				return fmt.Errorf("%s: %w", f.Name, err)
			}
			fv.SetInt(int64(n))
		case reflect.Bool:
			b, err := strconv.ParseBool(raw)
			if err != nil {
				return fmt.Errorf("%s: %w", f.Name, err)
			}
			fv.SetBool(b)
		default:
			return fmt.Errorf("%s: unsupported kind %v", f.Name, fv.Kind())
		}
	}
	return nil
}

func main() {
	cfg := Config{Host: "localhost", Port: 80}
	err := Load(&cfg, map[string]string{"APP_PORT": "8080", "APP_DEBUG": "true"})
	fmt.Printf("%+v %v\\n", cfg, err)
}`,
      hints: [
        "Validate first: `v := reflect.ValueOf(dst)`; require `v.Kind() == reflect.Pointer`, `!v.IsNil()` and `v.Elem().Kind() == reflect.Struct`. Then `v = v.Elem()`.",
        "`for f, fv := range v.Fields()`: read the key with `f.Tag.Lookup(\"env\")` and the raw text with `env[key]`.",
        "Switch on `fv.Kind()`: `SetString(raw)`, `SetInt(int64(n))` after `strconv.Atoi`, `SetBool(b)` after `strconv.ParseBool`; wrap parse errors with the field name.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"strings"
	"testing"
)

func TestLoad(t *testing.T) {
	cfg := Config{Host: "localhost", Port: 80}
	err := Load(&cfg, map[string]string{"APP_PORT": "8080", "APP_DEBUG": "true", "Verbose": "true"})
	if err != nil {
		t.Fatalf("Load: %v", err)
	}
	want := Config{Host: "localhost", Port: 8080, Debug: true}
	if cfg != want {
		t.Fatalf("got %+v, want %+v", cfg, want)
	}

	if err := Load(&cfg, map[string]string{"APP_HOST": "db.internal", "APP_PORT": "eighty"}); err == nil || !strings.Contains(err.Error(), "Port") {
		t.Fatalf("bad int: want an error mentioning Port, got %v", err)
	}

	if err := Load(cfg, map[string]string{"APP_HOST": "x"}); err == nil {
		t.Fatal("Load(struct value): want an error, got nil")
	}
	var nilCfg *Config
	if err := Load(nilCfg, nil); err == nil {
		t.Fatal("Load(nil pointer): want an error, got nil")
	}
	n := 3
	if err := Load(&n, nil); err == nil {
		t.Fatal("Load(*int): want an error, got nil")
	}

	type Other struct {
		Name  string  \`env:"NAME"\`
		Ratio float64 \`env:"RATIO"\`
	}
	var o Other
	if err := Load(&o, map[string]string{"NAME": "gopher"}); err != nil || o.Name != "gopher" {
		t.Fatalf("Other: got %+v, %v", o, err)
	}
	if err := Load(&o, map[string]string{"RATIO": "0.5"}); err == nil {
		t.Fatal("float64 field: want an unsupported-kind error, got nil")
	}
}`,
      },
      expectedOutputDescription: '`TestLoad` passes: fields are set from tagged keys, bad input and non-pointer destinations return errors.',
    },
  ],
  summary: [
    'Law 1: interface value → reflection object; law 2: reflection object → interface value via Interface().',
    'Law 3: only settable values can be modified: addressable and not reached through an unexported field.',
    'ValueOf(x) wraps a copy; ValueOf(&x).Elem() is the variable itself.',
    'reflect.New, Zero, MakeSlice and MakeMap build values; setters are checked against the kind at run time.',
    'Reflection is slower and unchecked: cache lookups, hide it behind typed APIs, and prefer generics or interfaces.',
  ],
  furtherReading: [
    { title: 'Go blog: The Laws of Reflection', url: 'https://go.dev/blog/laws-of-reflection', kind: 'blog' },
    { title: 'Package reflect: Value.CanSet', url: 'https://pkg.go.dev/reflect#Value.CanSet', kind: 'package' },
    { title: 'Package reflect: New', url: 'https://pkg.go.dev/reflect#New', kind: 'package' },
    { title: 'Go blog: When To Use Generics', url: 'https://go.dev/blog/when-generics', kind: 'blog' },
  ],
  glossary: ['reflection', 'pointer', 'value-semantics', 'any', 'type-parameter', 'settability', 'interface-value'],
  thinking: {
    model:
      '`reflect.ValueOf(x)` wraps a **copy** of x, like a photograph; changing a photo changes nothing. To modify x you must hand reflection its address, `ValueOf(&x)`, and step through it with `Elem()`. Settable means "this Value is the real storage, and you are allowed to touch it".',
    questions: [
      'Did I start from a pointer, so the target is addressable?',
      'Is the field exported, so it is not read-only through reflection?',
      'Does the setter match the Kind (`SetInt` for ints, `SetString` for strings)?',
      'Would generics, an interface or generated code do this with compile-time checks?',
      'Is this on a hot path, so the reflection cost matters?',
    ],
    approach: [
      'Require a non-nil pointer at the API boundary and return an error otherwise.',
      'Call `Elem()` and confirm `CanSet()` before every write.',
      'Convert input strings with `strconv` according to the field\'s Kind, then call the matching setter.',
      'Build new values with `reflect.New`, `MakeSlice` or `MakeMap` and convert back with `Interface()`.',
      'Cache per-type plans and benchmark against a hand-written version if speed matters.',
    ],
    rulesOfThumb: [
      'If you did not pass a pointer, nothing can be set; that is law three, not a bug in your code.',
      'Use reflection for frameworks that must handle unknown types (decoders, config loaders), not for ordinary business code.',
      'Turn every potential panic (wrong kind, unexported field, nil pointer) into a returned error at your API edge.',
    ],
    misconceptions: [
      {
        myth: '`reflect.ValueOf(cfg).Field(0).SetString("x")` updates `cfg`.',
        reality: 'It panics: the Value wraps a copy and is not addressable. Use `reflect.ValueOf(&cfg).Elem()`.',
      },
    ],
    models: ['run-it-in-your-head', 'name-the-tradeoff', 'errors-are-values'],
  },
}
