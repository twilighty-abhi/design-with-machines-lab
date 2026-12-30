import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md.ts'

export const lesson: Lesson = {
  id: 'l2-type-assertions',
  moduleId: 'l2-m20-type-assertions',
  title: 'Type assertions',
  minutes: 12,
  glossary: ['type-assertion', 'comma-ok', 'interface-value', 'type-switch', 'nil-interface'],
  objectives: [
    'Extract the concrete value from an interface with x.(T)',
    'Use the comma-ok form to test a dynamic type without panicking',
    'Assert to another interface to check for an optional capability',
    'Recognize the compile errors and run-time panic that assertions produce',
  ],
  skills: ['interfaces'],
  intro: md(
    "An interface value hides its concrete type: through a `Shape` you can only call `Area`. A **type assertion** `x.(T)` asks the run time: \"does `x` currently hold a `T`? If so, give it to me as a `T`.\" It is the only way back from an interface to the concrete value, short of a type switch (the next lesson).",
    "There are two forms. `v := x.(T)` panics if the answer is no. `v, ok := x.(T)` never panics: `ok` reports the answer and `v` is `T`'s zero value on failure. The comma-ok form is what you use almost every time.",
    "`T` can also be an **interface type**. Then the question becomes \"does the value inside `x` *also* have these methods?\". That is how the standard library discovers optional capabilities: `io.Copy` checks whether your reader also implements `io.WriterTo` and, if so, uses the faster path.",
  ),
  analogy: md(
    "An interface value is a sealed box labelled \"something with an `Area` method\". A type assertion opens it and checks the packing slip. `box.(Rect)` is \"I'm sure this is a Rect\": if you're wrong, the shipment is rejected loudly (a panic). `r, ok := box.(Rect)` is \"is this a Rect?\": you get a yes or no and carry on. Asserting to an interface is asking \"whatever it is, can it *also* print itself?\"",
  ),
  visual: {
    spec: {
      kind: 'interface',
      props: {
        interfaces: [
          { name: 'Shape', methods: [{ sig: 'Area() float64' }] },
          { name: 'fmt.Stringer', methods: [{ sig: 'String() string' }] },
        ],
        types: [
          { name: 'Rect', methods: [
            { sig: 'Area() float64', receiver: 'value' },
            { sig: 'String() string', receiver: 'value' },
          ] },
          { name: 'Square', methods: [
            { sig: 'Area() float64', receiver: 'value' },
          ] },
        ],
      },
    },
    caption: md(
      "Both `Rect` and `Square` satisfy `Shape`, but only `Rect` also satisfies `fmt.Stringer`. Put a value into a `Shape` and try the assertions from the example: `s.(Rect)` succeeds only when the dynamic type is exactly `Rect`; `s.(fmt.Stringer)` succeeds for *any* dynamic type whose method set includes `String() string`, so it is true for `Rect` and false for `Square`.",
    ),
  },
  internals: md(
    "### Spec guarantees",
    "- `x.(T)` is only legal when `x` has an **interface type**. Asserting on a concrete-typed variable is a compile error.\n- If `T` is a concrete (non-interface) type, the assertion holds when the dynamic type of `x` is **identical** to `T`. There is no conversion: an `any` holding `int` does not assert to `int64`.\n- If `T` is an interface type, the assertion holds when the dynamic type of `x` implements `T`.\n- If `T` is concrete and cannot possibly implement `x`'s interface type, the compiler rejects it as an *impossible type assertion*.\n- A failed single-value assertion causes a run-time panic. In the comma-ok form no panic happens; `v` is the zero value of `T` and `ok` is false.\n- If `x` is a nil interface, every assertion fails (there is no dynamic type to match).",
    "### gc implementation detail",
    "Asserting to a concrete type is cheap: the runtime compares the type word in the interface (the itab's type, or the type pointer for `any`) with `T`'s type descriptor, a pointer comparison. Asserting to an interface type has to check the method set; the runtime looks up or builds the itab for (`T`, dynamic type) and caches it, so repeated assertions are fast. The panic value of a failed assertion is a `*runtime.TypeAssertionError`, which implements `runtime.Error`.",
  ),
  deepDive: md(
    "### Optional interface upgrades",
    "Standard-library functions accept a small interface and then probe for a richer one. `io.Copy(dst, src)` checks `src.(io.WriterTo)` and `dst.(io.ReaderFrom)` before falling back to a buffer loop; `fmt` checks for `fmt.Stringer` and `error`. You can use the same pattern for your own optional behavior:",
    fence(`type flusher interface{ Flush() error }

func finish(w io.Writer) error {
	if f, ok := w.(flusher); ok {
		return f.Flush()
	}
	return nil
}`),
    "The cost: an optional method is invisible in the function signature, and wrapping the value (say, in a logging writer) silently hides it. Use the pattern for performance shortcuts, not for behavior callers must rely on.",
    "### Assertions and generics",
    "Inside a generic function you can't assert on a type-parameter value directly. Convert to an interface first: `any(v).(string)`. Often a type constraint or a type switch is the better design.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"io"
	"strings"
)

type Shape interface {
	Area() float64
}

type Rect struct{ W, H float64 }

func (r Rect) Area() float64 { return r.W * r.H }

func (r Rect) String() string { return fmt.Sprintf("Rect(%gx%g)", r.W, r.H) }

type Square struct{ S float64 }

func (s Square) Area() float64 { return s.S * s.S }

func describe(s Shape) string {
	if str, ok := s.(fmt.Stringer); ok {
		return str.String()
	}
	return fmt.Sprintf("shape with area %g", s.Area())
}

func main() {
	var s Shape = Rect{W: 2, H: 3}

	r := s.(Rect)
	fmt.Println(r.W, r.H)

	sq, ok := s.(Square)
	fmt.Println(sq, ok)

	fmt.Println(describe(s))
	fmt.Println(describe(Square{S: 2}))

	var x any = 42
	n, ok := x.(int)
	fmt.Println(n+1, ok)
	str, ok := x.(string)
	fmt.Printf("%q %v\\n", str, ok)

	var w io.Writer = &strings.Builder{}
	_, isStringer := w.(fmt.Stringer)
	fmt.Println(isStringer)
}`,
    expectedOutput: `2 3
{0} false
Rect(2x3)
shape with area 4
43 true
"" false
true`,
  },
  walkthrough: [
    { lines: [9, 21], text: "`Rect` and `Square` both satisfy `Shape`. `Rect` also has a `String` method, so it satisfies `fmt.Stringer` too." },
    { lines: [31, 34], text: "`s.(Rect)` is the single-value form. `s` does hold a `Rect`, so `r` is that `Rect` and its fields are accessible again. Had it held anything else, this line would panic." },
    { lines: [36, 37], text: "Comma-ok form with a wrong guess: no panic, `ok` is false and `sq` is the zero `Square`, printed as `{0}`." },
    { lines: [23, 28], text: "`describe` asserts to an **interface**: whatever the concrete type is, does it also have `String() string`? This is the optional-capability pattern `fmt` itself uses." },
    { lines: [39, 40], text: "`Rect` has `String`, so its own text is used. `Square` doesn't, so `describe` falls back to the area." },
    { lines: [42, 46], text: "With `any`, assertions recover the concrete value: `x.(int)` succeeds and gives a real `int` to do arithmetic with. `x.(string)` fails and `str` is the zero value `\"\"`." },
    { lines: [48, 50], text: "The dynamic type here is `*strings.Builder`, which has a `String` method, so asserting the `io.Writer` to `fmt.Stringer` succeeds. Interface-to-interface assertions look at the value inside, not at the static type." },
  ],
  mistakes: [
    {
      title: 'Single-value assertion on a value you are not sure about',
      wrong: `var x any = 42
fmt.Println(x.(int64))`,
      right: `if v, ok := x.(int64); ok {
	fmt.Println(v)
} else {
	fmt.Printf("not an int64: %T\\n", x)
}`,
      explanation: md(
        "An untyped constant `42` stored in `any` becomes an `int`, and assertions never convert, so this panics:",
        fence(`panic: interface conversion: interface {} is int, not int64`, 'text'),
        "Use comma-ok unless a mismatch really is a bug you want to crash on.",
      ),
    },
    {
      title: 'Asserting on a variable that is not an interface',
      wrong: `n := 5
fmt.Println(n.(int))`,
      right: `var x any = 5
fmt.Println(x.(int))`,
      explanation: md(
        "Assertions only make sense when the dynamic type is unknown, which is never the case for a concrete type:",
        fence(`./main.go:13:14: invalid operation: n (variable of type int) is not an interface`, 'text'),
        "For a concrete value you want a **conversion**, `int64(n)`, not an assertion.",
      ),
    },
    {
      title: 'Asserting to a value type whose methods have pointer receivers',
      wrong: `type Circle struct{ R float64 }

func (c *Circle) Area() float64 { return 3 * c.R * c.R }

var s Shape = &Circle{1}
c := s.(Circle)`,
      right: `c := s.(*Circle)`,
      explanation: md(
        "`Circle` (without the pointer) does not have `Area` in its method set, so it can never be stored in a `Shape`. The compiler catches it:",
        fence(`./main.go:15:7: impossible type assertion: s.(Circle)
	Circle does not implement Shape (method Area has pointer receiver)`, 'text'),
        "Assert to exactly the type that was stored, here `*Circle`.",
      ),
    },
  ],
  bestPractices: [
    "Default to `v, ok := x.(T)`; reserve the single-value form for cases where a mismatch is a programming error.",
    "Assert to small interfaces (`fmt.Stringer`, `io.WriterTo`) to detect optional capabilities, and always keep a fallback path.",
    "If you find yourself chaining several assertions on the same value, use a type switch instead.",
    "Prefer adding a method to the interface over asserting to concrete types; frequent assertions often mean the interface is missing a behavior.",
    "For errors, use `errors.As` / `errors.AsType` rather than `err.(*MyErr)`: assertions don't see wrapped errors.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'What does this print?',
      code: `package main

import "fmt"

func main() {
	var x any = 3.5
	f, ok := x.(float64)
	fmt.Println(f, ok)
	i, ok := x.(int)
	fmt.Println(i, ok)
	_, ok = x.(fmt.Stringer)
	fmt.Println(ok)
}`,
      answer: `3.5 true
0 false
false`,
      explanation: "`3.5` is stored as `float64`, so that assertion succeeds. Asserting to `int` fails (no conversion happens) and yields the zero value. `float64` has no `String` method, so it doesn't satisfy `fmt.Stringer`.",
    },
    {
      kind: 'mcq',
      prompt: '`var s Shape` (a nil interface). What does `r, ok := s.(Rect)` do?',
      options: [
        'Panics with a nil pointer dereference',
        'Sets ok to false and r to the zero Rect',
        'Sets ok to true and r to the zero Rect',
        'Does not compile',
      ],
      answer: 1,
      explanation: "A nil interface has no dynamic type, so every assertion fails. In the comma-ok form a failure never panics.",
    },
    {
      kind: 'findbug',
      prompt: 'This handler crashes on some inputs. Click the line that can panic.',
      code: `func handle(v any) string {
	if s, ok := v.(string); ok {
		return "string: " + s
	}
	n := v.(int)
	return fmt.Sprint("number: ", n)
}`,
      bugLines: [5],
      explanation: "Line 5 is a single-value assertion. Any input that is neither `string` nor `int` (say, `int64` or `nil`) panics. Use `n, ok := v.(int)` and handle `!ok`, or a type switch with a `default` case.",
    },
    {
      kind: 'mcq',
      prompt: 'Why does `io.Copy` assert its source to `io.WriterTo`?',
      options: [
        'To convert the reader into a writer',
        'Because io.Copy only accepts types that implement io.WriterTo',
        'To use a faster, type-specific copy path when the source supports it',
        'To check that the source is not nil',
      ],
      answer: 2,
      explanation: "It's an optional capability. If the reader knows how to write itself out efficiently, `io.Copy` lets it; otherwise it falls back to a generic buffer loop.",
    },
  ],
  exercises: [
    {
      id: 'l2-type-assertions-ex1',
      title: 'Flush if you can',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Implement two functions using type assertions:",
        "- `Finish(w io.Writer) error`: if `w` also has a `Flush() error` method, call it and return its result; otherwise return `nil`. Use the provided `flusher` interface.\n- `AsInt(v any) (int, bool)`: return the `int` inside `v` and `true`, or `0, false` if `v` doesn't hold an `int`. It must never panic, including for `nil`.",
      ),
      starter: `package main

import (
	"bufio"
	"fmt"
	"io"
	"os"
)

type flusher interface {
	Flush() error
}

// Finish flushes w if it supports flushing.
func Finish(w io.Writer) error {
	// TODO: assert w to flusher with the comma-ok form.
	return nil
}

// AsInt returns the int stored in v, if any.
func AsInt(v any) (int, bool) {
	// TODO
	return 0, false
}

func main() {
	bw := bufio.NewWriter(os.Stdout)
	fmt.Fprintln(bw, "buffered line")
	fmt.Println(Finish(bw))
	fmt.Println(AsInt(7))
	fmt.Println(AsInt("7"))
}`,
      solution: `package main

import (
	"bufio"
	"fmt"
	"io"
	"os"
)

type flusher interface {
	Flush() error
}

// Finish flushes w if it supports flushing.
func Finish(w io.Writer) error {
	if f, ok := w.(flusher); ok {
		return f.Flush()
	}
	return nil
}

// AsInt returns the int stored in v, if any.
func AsInt(v any) (int, bool) {
	n, ok := v.(int)
	return n, ok
}

func main() {
	bw := bufio.NewWriter(os.Stdout)
	fmt.Fprintln(bw, "buffered line")
	fmt.Println(Finish(bw))
	fmt.Println(AsInt(7))
	fmt.Println(AsInt("7"))
}`,
      hints: [
        "`f, ok := w.(flusher)` asks whether the value inside `w` also has a `Flush() error` method.",
        "On success call `f.Flush()` and return its error; the fallback is simply `return nil`.",
        "`n, ok := v.(int)` already returns `0, false` on failure (and for a nil `v`), so `AsInt` can be two lines.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"bytes"
	"errors"
	"testing"
)

type fakeFlusher struct {
	bytes.Buffer
	flushed bool
	err     error
}

func (f *fakeFlusher) Flush() error {
	f.flushed = true
	return f.err
}

func TestFinish(t *testing.T) {
	f := &fakeFlusher{}
	if err := Finish(f); err != nil || !f.flushed {
		t.Errorf("Finish(flusher): err=%v flushed=%v; want nil, true", err, f.flushed)
	}
	boom := errors.New("boom")
	f2 := &fakeFlusher{err: boom}
	if err := Finish(f2); err != boom {
		t.Errorf("Finish should return the Flush error, got %v", err)
	}
	var b bytes.Buffer
	if err := Finish(&b); err != nil {
		t.Errorf("Finish(non-flusher) = %v, want nil", err)
	}
}

func TestAsInt(t *testing.T) {
	if n, ok := AsInt(42); n != 42 || !ok {
		t.Errorf("AsInt(42) = %d, %v", n, ok)
	}
	for _, v := range []any{"42", int64(42), 4.2, nil} {
		if n, ok := AsInt(v); n != 0 || ok {
			t.Errorf("AsInt(%#v) = %d, %v; want 0, false", v, n, ok)
		}
	}
}`,
      },
      expectedOutputDescription: '`TestFinish` and `TestAsInt` pass.',
    },
  ],
  summary: [
    'x.(T) recovers the concrete value from an interface; it requires x to have an interface type.',
    'The single-value form panics on mismatch; v, ok := x.(T) reports failure and returns the zero value.',
    'Assertions match identical types only; they never convert (an int is not an int64).',
    'Asserting to an interface type checks for extra methods: the optional-capability pattern used by io.Copy and fmt.',
    'Every assertion on a nil interface fails.',
  ],
  furtherReading: [
    { title: 'Language spec: Type assertions', url: 'https://go.dev/ref/spec#Type_assertions', kind: 'spec' },
    { title: 'A Tour of Go: Type assertions', url: 'https://go.dev/tour/methods/15', kind: 'tutorial' },
    { title: 'Effective Go: Interface conversions and type assertions', url: 'https://go.dev/doc/effective_go#interface_conversions', kind: 'official' },
    { title: 'Package io: Copy', url: 'https://pkg.go.dev/io#Copy', kind: 'package' },
  ],
  thinking: {
    model:
      'A type assertion is a run-time question with an exact answer: "is the thing in this box precisely type T?" or, for an interface T, "can it also do these methods?". Use the comma-ok form whenever "no" is possible, and the bare form only when "no" means a bug that should crash.',
    questions: [
      'Is the operand an interface value? Assertions only work on interfaces.',
      'Am I certain of the dynamic type, or should I use comma-ok?',
      'Am I asking for an exact concrete type, or for an extra capability (an interface)?',
      'If the concrete type has pointer-receiver methods, am I asserting to `*T` rather than `T`?',
    ],
    approach: [
      'Decide what the assertion is for: unwrapping a known concrete type, or probing for an optional method.',
      'Write `v, ok := x.(T)` and handle `!ok` explicitly.',
      'For optional capabilities, assert to a one-method interface and fall back to the slower general path when it fails.',
      'If you find yourself chaining several assertions, switch to a type switch.',
    ],
    rulesOfThumb: [
      'Assertions match identical types only; they never convert numbers or strings.',
      'Asserting on a nil interface always fails, so comma-ok also handles "nothing there".',
      'The optional-interface pattern (like checking for `io.WriterTo`) is the main legitimate use in library code.',
      'Frequent assertions on your own types often mean the interface is missing a method.',
    ],
    misconceptions: [
      {
        myth: '`x.(int64)` converts an `int` stored in `x` to `int64`.',
        reality: 'It fails, because the dynamic type is `int`. Assert to `int`, then convert.',
      },
    ],
    models: ['run-it-in-your-head', 'small-interfaces'],
  },
}
