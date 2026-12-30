import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l6b.ts'

const exMain = `
type Server struct {
	Host    string \`default:"localhost"\`
	Port    int    \`default:"8080"\`
	Verbose bool   \`default:"true"\`
}

func main() {
	s := Server{Port: 9000}
	fmt.Println(SetDefaults(&s), s)
	fmt.Println(SetDefaults(s))
}`

const exStarter = `package main

import (
	"errors"
	"fmt"
	"reflect"
	"strconv"
)

var _ = errors.New
var _ = strconv.ParseInt

// SetDefaults fills zero-valued exported fields of the struct that ptr
// points to from their \`default:"..."\` tags. Supported field kinds:
// string, bool and all signed int kinds.
func SetDefaults(ptr any) error {
	v := reflect.ValueOf(ptr)
	_ = v
	// TODO: check ptr is a non-nil pointer to a struct, then walk its
	// fields with v.Elem() and set the zero, tagged, exported ones.
	return nil
}
` + exMain

const exSolution = `package main

import (
	"errors"
	"fmt"
	"reflect"
	"strconv"
)

// SetDefaults fills zero-valued exported fields of the struct that ptr
// points to from their \`default:"..."\` tags. Supported field kinds:
// string, bool and all signed int kinds.
func SetDefaults(ptr any) error {
	v := reflect.ValueOf(ptr)
	if v.Kind() != reflect.Pointer || v.IsNil() || v.Elem().Kind() != reflect.Struct {
		return errors.New("SetDefaults: want a non-nil pointer to a struct")
	}
	v = v.Elem()
	t := v.Type()
	for i := range t.NumField() {
		sf := t.Field(i)
		def, ok := sf.Tag.Lookup("default")
		if !ok || !sf.IsExported() {
			continue
		}
		fv := v.Field(i)
		if !fv.IsZero() {
			continue
		}
		switch fv.Kind() {
		case reflect.String:
			fv.SetString(def)
		case reflect.Bool:
			b, err := strconv.ParseBool(def)
			if err != nil {
				return fmt.Errorf("field %s: %w", sf.Name, err)
			}
			fv.SetBool(b)
		case reflect.Int, reflect.Int8, reflect.Int16, reflect.Int32, reflect.Int64:
			n, err := strconv.ParseInt(def, 10, fv.Type().Bits())
			if err != nil {
				return fmt.Errorf("field %s: %w", sf.Name, err)
			}
			fv.SetInt(n)
		default:
			return fmt.Errorf("field %s: unsupported kind %s", sf.Name, fv.Kind())
		}
	}
	return nil
}
` + exMain

export const lesson: Lesson = {
  id: 'l6-reflection-internals',
  moduleId: 'l6-m16-reflection-internals',
  title: 'How reflection sees your types',
  minutes: 16,
  glossary: ['reflection', 'settability', 'interface-value', 'eface-iface'],
  objectives: [
    'Explain how reflect.TypeOf and reflect.ValueOf read the interface\'s type and data words',
    'Relate reflect.Type to the runtime type descriptor and Kind to the underlying representation',
    'Apply the settability rules: addressable and not obtained through an unexported field',
    'Write reflective code that validates its input instead of panicking',
  ],
  skills: ['interfaces', 'fundamentals'],
  intro: md(
    "Reflection lets a program inspect and modify values whose types it doesn't know at compile time: `encoding/json`, `fmt`, `text/template` and ORMs are built on it. The Level 3 reflection lesson covered the API. This lesson explains **where the information comes from** and why the rules are what they are.",
    "The key insight is that reflection starts from an interface value. `reflect.TypeOf(x)` and `reflect.ValueOf(x)` take `any`, so the compiler has already packed your value into the two words from the interface lessons: a type descriptor and a data pointer. Reflection simply reads those words. Everything else, including the famous \"reflect: reflect.Value.SetInt using unaddressable value\" panic, follows from that.",
  ),
  analogy: md(
    "Reflection is like receiving a parcel with a detailed packing list taped on. The packing list (the type descriptor, compiled into your binary) tells you every field, its type and where it sits in the box. You can read everything inside. But if the sender shipped you a **copy** of their furniture, rearranging it doesn't change their living room; to change the original you need their **address** (a pointer). And some drawers are sealed (unexported fields): you can look, not touch.",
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
          { name: 'Config', methods: [{ sig: 'String() string', receiver: 'value' }] },
          { name: 'Counter', methods: [{ sig: 'String() string', receiver: 'pointer' }] },
        ],
      },
    },
    caption: md(
      "Every call to `reflect.ValueOf(x)` first converts `x` to `any`. Inspect the resulting interface value: the type word is what `reflect.TypeOf` returns; the data word is what `reflect.Value` wraps. Storing a `Config` value puts a **copy** behind the data word, which is why a `Value` made from it can't be set. Storing a `*Counter` keeps the pointer, so `Elem()` reaches the original, addressable variable.",
    ),
  },
  internals: md(
    "### From interface to reflect (gc implementation)",
    "`reflect.TypeOf(i any)` reads the `eface`'s type word and returns it as a `reflect.Type`: concretely an `*rtype`, which is the compiler-generated type descriptor (`internal/abi.Type`) in the binary's read-only data. There is exactly one descriptor per type, so `reflect.Type` values can be compared with `==`, and `reflect.TypeFor[T]()` (Go 1.22) returns the same pointer without needing a value.",
    "`reflect.ValueOf(i any)` returns a three-word struct (from `reflect/value.go`):",
    fence(`type Value struct {
	typ_ *abi.Type      // the type descriptor
	ptr  unsafe.Pointer // the data, or a pointer to it (flagIndir)
	flag                // Kind in the low bits, plus flagAddr, flagStickyRO, flagEmbedRO, flagIndir, flagMethod
}`),
    "The type descriptor carries everything reflection reports: size, alignment, `Kind`, a hash, equality, the GC pointer mask, the name, and for structs a field table (name, type, offset, tag, exported). `Field(i)` is pointer arithmetic: `ptr + field.Offset`, with the field's descriptor and inherited flags.",
    "### Kind vs Type",
    "`Type` is the exact type (`main.Config`, `time.Duration`). `Kind` is its underlying representation (`struct`, `int64`). Code that handles \"any integer\" switches on `Kind`; code that handles one specific type compares `Type`.",
    "### Settability (spec of package reflect)",
    "`CanSet` is true only if the value is **addressable** and was **not obtained through an unexported field**:",
    "- `reflect.ValueOf(cfg)` wraps a copy made for the interface conversion. Setting it would change the copy and silently do nothing useful, so it isn't addressable and `Set*` panics.\n- `reflect.ValueOf(&cfg).Elem()` follows the pointer to the original variable: `flagAddr` is set, and `Field(i)` of it is addressable too.\n- A field reached through an unexported name gets `flagStickyRO`: readable (`s.String()` works), not settable, matching the language's visibility rules.",
    "The checks are run-time flag tests, so mistakes are panics, not compile errors. Recorded messages (from the example):",
    fence(`reflect: reflect.Value.SetInt using unaddressable value
reflect: reflect.Value.SetString using value obtained using unexported field`, 'text'),
  ),
  deepDive: md(
    "### Methods and Call",
    "`v.Method(i)` returns a `Value` of kind `Func` with `flagMethod` and the method index stored in the flag's high bits: a method value created lazily. `Call` then builds an argument frame according to the function's ABI and invokes it through an assembly trampoline, which is why reflective calls are much slower than direct ones (next lesson).",
    "### Creating types at run time",
    "`reflect.StructOf`, `SliceOf`, `MapOf`, `FuncOf` build new type descriptors at run time and cache them. They can't add methods, which is one reason reflection can't create new types that satisfy interfaces.",
    "### What reflection cannot see",
    "Local variable names, comments, package-level variables and functions (there is no lookup by name, exported or not), and generic type parameters as such (a `reflect.Type` is always a concrete instantiated type, e.g. `main.List[int]`).",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"reflect"
)

type Config struct {
	Port    int
	Debug   bool
	secret  string
	Retries []int
}

func try(name string, f func()) {
	defer func() {
		if r := recover(); r != nil {
			fmt.Println(name, "panics:", r)
		}
	}()
	f()
}

func main() {
	cfg := Config{Port: 80, secret: "s3"}

	// Type: read from the interface's type word.
	var x any = cfg
	t := reflect.TypeOf(x)
	fmt.Println(t, t.Kind(), t.NumField(), t == reflect.TypeFor[Config]())

	// A Value made from a copy is not addressable, so not settable.
	v := reflect.ValueOf(cfg)
	fmt.Println("copy:", v.CanAddr(), v.Field(0).CanSet())
	try("SetInt on copy", func() { v.Field(0).SetInt(8080) })

	// Through a pointer, Elem() is addressable and settable.
	pv := reflect.ValueOf(&cfg).Elem()
	fmt.Println("via pointer:", pv.CanAddr(), pv.Field(0).CanSet())
	pv.FieldByName("Port").SetInt(8080)
	pv.FieldByName("Debug").SetBool(true)
	fmt.Println(cfg.Port, cfg.Debug)

	// Unexported fields are addressable but read-only.
	s := pv.FieldByName("secret")
	fmt.Println("secret:", s.CanAddr(), s.CanSet(), s.String())
	try("SetString on unexported", func() { s.SetString("x") })

	// Kind vs Type.
	for i := range t.NumField() {
		f := t.Field(i)
		fmt.Printf("%-8s %-6s kind=%-6s offset=%d exported=%v\\n", f.Name, f.Type, f.Type.Kind(), f.Offset, f.IsExported())
	}
}`,
    expectedOutput: `main.Config struct 4 true
copy: false false
SetInt on copy panics: reflect: reflect.Value.SetInt using unaddressable value
via pointer: true true
8080 true
secret: true false s3
SetString on unexported panics: reflect: reflect.Value.SetString using value obtained using unexported field
Port     int    kind=int    offset=0 exported=true
Debug    bool   kind=bool   offset=8 exported=true
secret   string kind=string offset=16 exported=false
Retries  []int  kind=slice  offset=32 exported=true`,
  },
  walkthrough: [
    { lines: [28, 30], text: "`TypeOf` returns the type descriptor from the interface's type word. It is the same descriptor `TypeFor[Config]()` returns, so `==` is true." },
    { lines: [33, 35], text: "`ValueOf(cfg)` wraps the copy made when `cfg` was converted to `any`. Not addressable, so `SetInt` panics with the message shown." },
    { lines: [38, 42], text: "`ValueOf(&cfg)` wraps the pointer; `Elem()` follows it to the original variable, which is addressable. Setting fields through it changes `cfg`: `8080 true`." },
    { lines: [45, 47], text: "The unexported field `secret` is addressable (it lives inside `cfg`) and readable, but read-only: `SetString` panics." },
    { lines: [50, 53], text: "The `StructField` table comes straight from the type descriptor: name, type, kind, byte offset and export status. The offsets are amd64 values (`bool` padded to 8, `string` is 16 bytes)." },
  ],
  mistakes: [
    {
      title: 'Passing a value instead of a pointer',
      wrong: `func setPort(cfg Config) {
	reflect.ValueOf(cfg).FieldByName("Port").SetInt(8080)
}`,
      right: `func setPort(cfg *Config) {
	reflect.ValueOf(cfg).Elem().FieldByName("Port").SetInt(8080)
}`,
      explanation: md(
        "A value is a copy and is not addressable:",
        fence(`panic: reflect: reflect.Value.SetInt using unaddressable value`, 'text'),
        "Pass a pointer and call `Elem()`. This is why `json.Unmarshal` requires a pointer argument.",
      ),
    },
    {
      title: 'Calling Elem or IsNil on the wrong Kind',
      wrong: `v := reflect.ValueOf(input)
v = v.Elem() // input might not be a pointer`,
      right: `v := reflect.ValueOf(input)
if v.Kind() != reflect.Pointer || v.IsNil() {
	return errors.New("want a non-nil pointer")
}
v = v.Elem()`,
      explanation: "`Elem` panics on non-pointer, non-interface kinds (`reflect: call of reflect.Value.Elem on struct Value`), and `IsNil` panics on kinds that can't be nil. Reflective APIs receive arbitrary input, so check `Kind()` first and return errors.",
    },
    {
      title: 'Trying to set unexported fields',
      wrong: `v.FieldByName("secret").SetString("x")`,
      explanation: "Reflection enforces the same visibility as the language: unexported fields are readable but never settable through reflect (`using value obtained using unexported field`). Export the field, add a setter method, or skip unexported fields as `encoding/json` does.",
    },
  ],
  bestPractices: [
    "Take a pointer for anything you need to modify, and validate `Kind()` before `Elem()`.",
    "Switch on `Kind` for categories of types; compare `Type` (or use `TypeFor[T]()`) for specific types.",
    "Skip unexported fields with `StructField.IsExported()` instead of letting `Set` panic.",
    "Return errors, not panics, from reflective helpers that accept `any`.",
    "Reach for reflection at boundaries (encoding, config, DI); keep core logic typed.",
  ],
  quiz: [
    {
      kind: 'findbug',
      prompt: 'This helper panics with `using unaddressable value`. Click the two lines responsible.',
      code: `func Reset(target any) {
	v := reflect.ValueOf(target)
	for i := 0; i < v.NumField(); i++ {
		f := v.Field(i)
		if f.CanSet() || f.Kind() == reflect.Int {
			f.SetInt(0)
		}
	}
}

// called as Reset(cfg)`,
      bugLines: [2, 5],
      explanation: "`target` is a struct value (a copy), so no field is settable, and the `||` lets int fields through anyway. Check `CanSet()` with `&&`, and call `Reset(&cfg)` using `reflect.ValueOf(target).Elem()`.",
    },
    {
      kind: 'predict',
      prompt: 'What is printed?',
      code: `package main

import (
	"fmt"
	"reflect"
	"time"
)

func main() {
	d := 3 * time.Second
	t := reflect.TypeOf(d)
	fmt.Println(t, t.Kind(), t == reflect.TypeFor[time.Duration](), t == reflect.TypeFor[int64]())
	v := reflect.ValueOf(&d).Elem()
	v.SetInt(int64(time.Minute))
	fmt.Println(d, v.CanSet(), reflect.ValueOf(d).CanSet())
}`,
      answer: `time.Duration int64 true false
1m0s true false`,
      explanation: "The Type is `time.Duration`; its Kind is its underlying representation, `int64`, but the Types differ. Through the pointer, `Elem()` is settable and changes `d`; `ValueOf(d)` is a copy and isn't.",
    },
    {
      kind: 'mcq',
      prompt: 'Where does `reflect.TypeOf(x)` get its answer in the gc runtime?',
      options: [
        'It parses the source code at run time',
        'From the type word of the interface value `x` was converted to: a compiler-generated type descriptor',
        'From debug information (DWARF) in the binary',
        'From a registry that each package fills in its init function',
      ],
      answer: 1,
      explanation: "Converting to `any` stores a pointer to the type descriptor; `TypeOf` returns it. Descriptors are emitted by the compiler into read-only data, one per type.",
    },
    {
      kind: 'mcq',
      prompt: 'Which value is settable?',
      options: [
        '`reflect.ValueOf(cfg).Field(0)`',
        '`reflect.ValueOf(&cfg).Field(0)`',
        '`reflect.ValueOf(&cfg).Elem().Field(0)` where field 0 is exported',
        '`reflect.ValueOf(&cfg).Elem().FieldByName("secret")` (unexported)',
      ],
      answer: 2,
      explanation: "Only the exported field reached through the pointer's `Elem()` is both addressable and not read-only. (Option 2 panics: `Field` on a pointer Value.)",
    },
  ],
  exercises: [
    {
      id: 'l6-reflection-internals-ex1',
      title: 'Apply default tags with reflection',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement `SetDefaults(ptr any) error`. For the struct that `ptr` points to, set each field that is **exported**, **zero-valued**, and has a `default:\"...\"` tag, parsing the tag for its kind: `string`, `bool` (`strconv.ParseBool`) and signed ints (`strconv.ParseInt` with the field's bit size).",
        "Return an error (don't panic) if `ptr` isn't a non-nil pointer to a struct, if a default doesn't parse or doesn't fit (e.g. `\"300\"` for an `int8`), or for an unsupported kind. Leave non-zero, untagged and unexported fields alone.",
      ),
      starter: exStarter,
      solution: exSolution,
      hints: [
        "Validate first: `v.Kind() == reflect.Pointer && !v.IsNil() && v.Elem().Kind() == reflect.Struct`.",
        "Loop over `t := v.Elem().Type()` fields: `sf.Tag.Lookup(\"default\")`, `sf.IsExported()`, and `v.Elem().Field(i).IsZero()`.",
        "`strconv.ParseInt(def, 10, fv.Type().Bits())` returns an error when the value doesn't fit the field's size; then `fv.SetInt(n)`.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import "testing"

type opts struct {
	Name    string \`default:"svc"\`
	Workers int16  \`default:"4"\`
	Retry   bool   \`default:"true"\`
	Limit   int64  \`default:"100"\`
	Keep    string \`default:"x"\`
	NoTag   int
	hidden  string \`default:"h"\`
}

func TestSetDefaults(t *testing.T) {
	o := opts{Keep: "mine"}
	if err := SetDefaults(&o); err != nil {
		t.Fatal(err)
	}
	if o.Name != "svc" || o.Workers != 4 || !o.Retry || o.Limit != 100 {
		t.Fatalf("defaults not applied: %+v", o)
	}
	if o.Keep != "mine" {
		t.Fatalf("non-zero field overwritten: Keep = %q", o.Keep)
	}
	if o.NoTag != 0 || o.hidden != "" {
		t.Fatalf("untagged or unexported fields touched: %+v", o)
	}
}

func TestSetDefaultsErrors(t *testing.T) {
	if err := SetDefaults(opts{}); err == nil {
		t.Error("passing a struct value must return an error")
	}
	var nilp *opts
	if err := SetDefaults(nilp); err == nil {
		t.Error("nil pointer must return an error")
	}
	n := 3
	if err := SetDefaults(&n); err == nil {
		t.Error("pointer to non-struct must return an error")
	}
	type bad struct {
		Small int8 \`default:"300"\`
	}
	if err := SetDefaults(&bad{}); err == nil {
		t.Error("out-of-range default must return an error")
	}
}`,
      },
      expectedOutputDescription: '`TestSetDefaults` and `TestSetDefaultsErrors` pass.',
    },
  ],
  summary: [
    'reflect.TypeOf/ValueOf start from an interface value and read its type and data words.',
    'reflect.Type is the compiler-generated type descriptor: one per type, comparable with ==.',
    'reflect.Value = (type, pointer, flags); Kind and addressability live in the flags.',
    'Settable = addressable and not via an unexported field: pass a pointer and call Elem().',
    'Reflection errors are run-time panics, so validate Kind and return errors.',
  ],
  furtherReading: [
    { title: 'Go blog: The Laws of Reflection', url: 'https://go.dev/blog/laws-of-reflection', kind: 'blog' },
    { title: 'Package reflect', url: 'https://pkg.go.dev/reflect', kind: 'package' },
    { title: 'reflect.Value.CanSet', url: 'https://pkg.go.dev/reflect#Value.CanSet', kind: 'package' },
  ],
  thinking: {
    model: 'reflect turns an interface value\'s two words into objects you can inspect: the type word becomes a reflect.Type, the data word a reflect.Value. You can only change what you reach through a pointer, because reflection works on a copy otherwise.',
    questions: [
      'What is the Kind of this value, and is it the Kind my code assumes?',
      'Did I pass a pointer, so Elem gives me something addressable and settable?',
      'Is this field exported, since unexported fields can be read but never set?',
      'What should happen when the input is not the shape I expect: an error, not a panic?',
    ],
    approach: [
      'Check the Kind before calling Kind-specific methods (Elem, Len, IsNil, Field).',
      'Require a non-nil pointer to a struct for anything that writes, and take Elem once.',
      'Walk fields with Type().Field(i) for metadata (tags) and Value.Field(i) for the data, skipping unexported ones.',
      'Return descriptive errors for unsupported kinds and fields instead of letting reflect panic.',
    ],
    rulesOfThumb: [
      'If CanSet is false, ask whether you passed a value instead of a pointer.',
      'Kind describes the underlying representation; Type is the exact named type. Switch on Kind, report Type.',
      'Reflect panics on misuse; every public reflective function should validate its input first.',
    ],
    misconceptions: [
      { myth: 'Reflection can change any field if you try hard enough.', reality: 'Values obtained through unexported fields are read-only by design; setting them needs unsafe, which breaks package boundaries.' },
    ],
    models: ['run-it-in-your-head', 'errors-are-values'],
  },
}
