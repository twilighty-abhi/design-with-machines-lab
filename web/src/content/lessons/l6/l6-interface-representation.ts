import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l6b.ts'

const exStarter = `package main

import "fmt"

// IsNil reports whether v is a nil interface, or an interface holding a
// nil pointer, map, slice, channel, function or interface value.
func IsNil(v any) bool {
	return v == nil // TODO: also handle typed nils
}

func main() {
	var p *int
	fmt.Println(IsNil(nil), IsNil(p), IsNil(0))
}`

const exSolution = `package main

import (
	"fmt"
	"reflect"
)

// IsNil reports whether v is a nil interface, or an interface holding a
// nil pointer, map, slice, channel, function or interface value.
func IsNil(v any) bool {
	if v == nil {
		return true
	}
	rv := reflect.ValueOf(v)
	switch rv.Kind() {
	case reflect.Pointer, reflect.Map, reflect.Slice, reflect.Chan, reflect.Func, reflect.Interface, reflect.UnsafePointer:
		return rv.IsNil()
	}
	return false
}

func main() {
	var p *int
	fmt.Println(IsNil(nil), IsNil(p), IsNil(0))
}`

export const lesson: Lesson = {
  id: 'l6-interface-representation',
  moduleId: 'l6-m15-interface-internals',
  title: 'Inside an interface value',
  minutes: 16,
  glossary: ['interface-value', 'eface-iface', 'itab', 'boxing', 'nil-interface'],
  objectives: [
    'Describe the gc runtime\'s two-word interface layouts: eface for any, iface with an itab for method sets',
    'Explain what an itab holds, when it is built, and how a method call dispatches through it',
    'Predict when the data word is the value itself versus a pointer to a copy',
    'Explain typed nil and interface equality in terms of the two words',
  ],
  skills: ['interfaces', 'performance'],
  intro: md(
    "At the language level an interface value is a pair: a **dynamic type** and a **dynamic value**. The Level 2 interfaces lesson used that model to explain implicit satisfaction and the typed-nil trap. This lesson opens the box: how the gc runtime actually lays out those two parts in memory, what an **itab** is, and what really happens when you call a method on an interface.",
    "The details matter for performance work (why interface calls aren't inlined, why converting a struct to an interface may allocate) and for debugging (why an interface holding a nil pointer isn't nil, why comparing two `any` values can panic). They are **implementation details** of the gc toolchain, so everything here is stated as such, next to the spec rules it implements.",
  ),
  analogy: md(
    "An interface value is a luggage tag with two lines. The first line says what kind of bag this is and, for a specific airline's interface, which counters handle each service (the itab: \"check-in: desk 4, oversize: desk 9\"). The second line says where the bag is. Two tags pointing at different bags of the same kind share the same first line. An empty tag has both lines blank; a tag that names a bag type but has no location is not empty.",
  ),
  visual: {
    spec: { kind: 'ifacelayout', props: { preset: 'eface-iface' } },
    caption: md(
      "Step through the two words of real interface values: `e any` is an **eface** (`_type`, `data`), `s fmt.Stringer` an **iface** (`tab` → itab, `data`). Watch 42 point into the runtime's static small-integer table, `Celsius(21.5)` get a heap copy, `e = s` reuse the same data pointer with `itab.Type`, and a nil `*Celsius` make `s` non-nil. The layout is the gc implementation (labelled as such); the program and its output are real.",
    ),
  },
  moreVisuals: [
    {
      spec: { kind: 'ifacelayout', props: { preset: 'nil-pointer' } },
      caption: md(
        "The typed-nil trap at the word level: returning a nil `*MyErr` as `error` sets the tab word, so `err == nil` compares (tab, nil) with (nil, nil) and is false.",
      ),
    },
    {
      spec: {
        kind: 'interface',
        props: {
          interfaces: [
            { name: 'Shape', methods: [{ sig: 'Area() float64' }, { sig: 'Name() string' }] },
            { name: 'fmt.Stringer', methods: [{ sig: 'String() string' }] },
            { name: 'any', methods: [] },
          ],
          types: [
            { name: 'Rect', methods: [
              { sig: 'Area() float64', receiver: 'value' },
              { sig: 'Name() string', receiver: 'value' },
            ] },
            { name: 'Square', methods: [
              { sig: 'Area() float64', receiver: 'pointer' },
              { sig: 'Name() string', receiver: 'pointer' },
              { sig: 'String() string', receiver: 'pointer' },
            ] },
          ],
        },
      },
      caption: md(
        "Connect types to interfaces, then inspect the interface value: its first word identifies the dynamic type (for `Shape`, through an itab listing `Area` and `Name` for that type), its second word locates the data. Each connection you make corresponds to one itab the runtime would build for that (interface, type) pair. Try storing a nil `*Square` in `Shape` to see a non-nil interface with a nil data word.",
      ),
    },
  ],
  internals: md(
    "### Spec guarantees",
    "- An interface value holds a dynamic type and a value of that type, or is `nil` (no type).\n- `x == nil` for an interface is true only when there is no dynamic type.\n- Two interface values are equal if their dynamic types are identical and their dynamic values are equal, or both are nil. Comparing two values whose dynamic type is not comparable **panics** at run time.\n- A method call `x.M()` calls the method of the dynamic type.",
    "### gc implementation: two layouts",
    "In `runtime/runtime2.go`:",
    fence(`type eface struct { // any / interface{}
	_type *_type         // type descriptor
	data  unsafe.Pointer
}

type iface struct { // interfaces with methods
	tab  *itab
	data unsafe.Pointer
}

// internal/abi
type ITab struct {
	Inter *InterfaceType // the interface type
	Type  *Type          // the dynamic (concrete) type
	Hash  uint32         // copy of Type.Hash, used by type switches
	Fun   [1]uintptr     // method pointers, variable sized, in interface method order
}`),
    "Both layouts are two machine words: 16 bytes on 64-bit platforms. The type descriptor (`_type`) is the same structure `reflect` reads: size, alignment, kind, hash, equality function, GC pointer map, and method tables.",
    "### Where itabs come from",
    "There is one itab per (interface type, concrete type) pair. When the compiler sees a conversion it can resolve statically (`var s Shape = Rect{}`), it emits the itab into the binary's read-only data. When it can't, for example a type assertion `x.(Shape)` on an `any`, the runtime's `getitab` looks the pair up in a global hash table and, on a miss, builds the itab by matching method names (both method lists are sorted, so it's a linear merge) and caches it. A pair that doesn't implement the interface is cached too (with `Fun[0] == 0`) so failed assertions stay cheap.",
    "### Dynamic dispatch",
    "`s.Area()` on a `Shape` compiles to roughly: load `s.tab`, load `tab.Fun[i]` where `i` is `Area`'s index in `Shape`'s sorted method list, call it with `s.data` as the receiver. That's two dependent loads and an indirect call. The cost is small, but the indirect call usually blocks **inlining** and makes escape analysis assume the worst about arguments, which is where most of the real cost comes from (next lesson).",
    "### The data word",
    "The data word is always a pointer. If the dynamic type is itself pointer-shaped (a pointer, map, channel, function, or a single-pointer struct/array), the value is stored **directly** in the word. Otherwise the runtime points at a **copy**: from read-only data for constants, from a shared table for small integers 0–255 and for zero-size and empty values, and from a fresh heap allocation in general. That copy is why later changes to the original variable don't show through the interface.",
  ),
  deepDive: md(
    "### Type switches and assertions",
    "An assertion to a concrete type, `x.(Rect)`, compares the first word against the address of `Rect`'s type descriptor (or itab), so it is a single comparison. An assertion to another interface, `x.(io.Writer)`, needs an itab lookup via `getitab`. Type switches with many concrete cases use the cached `Hash` to jump quickly.",
    "### Equality, step by step",
    "`a == b` for interfaces: compare the first words (type identity); if equal and non-nil, call the type's equality function on the two data pointers. If the type has no equality function (slices, maps, functions, or structs containing them), the runtime panics: `runtime error: comparing uncomparable type []int`. The same happens when such a value is used as a key in a `map[any]V`: `runtime error: hash of unhashable type []int`.",
    "### Why `any` has no itab",
    "`any` uses the `eface` form because there is no method table to point to; a conversion from a non-empty interface to `any` just replaces the itab pointer with `itab.Type`.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"unsafe"
)

type Shape interface {
	Area() float64
	Name() string
}

type Rect struct{ W, H float64 }

func (r Rect) Area() float64 { return r.W * r.H }
func (r Rect) Name() string  { return "rect" }

type Square struct{ S float64 }

func (s *Square) Area() float64 { return s.S * s.S }
func (s *Square) Name() string  { return "square" }

// words mirrors the gc runtime's two-word layout (implementation detail!).
type words struct {
	tab  unsafe.Pointer // *itab for non-empty interfaces, *_type for any
	data unsafe.Pointer
}

func peek(p unsafe.Pointer) words { return *(*words)(p) }

func main() {
	fmt.Println("sizes:", unsafe.Sizeof(any(nil)), unsafe.Sizeof(Shape(nil)))

	var s1, s2 Shape = Rect{2, 3}, Rect{4, 5}
	var s3 Shape = &Square{2}
	w1, w2, w3 := peek(unsafe.Pointer(&s1)), peek(unsafe.Pointer(&s2)), peek(unsafe.Pointer(&s3))
	fmt.Println("same itab for two Rects:", w1.tab == w2.tab)
	fmt.Println("different itab for *Square:", w1.tab != w3.tab)

	sq := &Square{3}
	var s4 Shape = sq
	fmt.Println("pointer stored directly:", peek(unsafe.Pointer(&s4)).data == unsafe.Pointer(sq))

	r := Rect{1, 1}
	var s5 Shape = r
	r.W = 100
	fmt.Println("value was copied:", s5.Area(), peek(unsafe.Pointer(&s5)).data != unsafe.Pointer(&r))

	var nilShape Shape
	fmt.Println("nil interface words:", peek(unsafe.Pointer(&nilShape)) == words{})
	var np *Square
	var s6 Shape = np
	w6 := peek(unsafe.Pointer(&s6))
	fmt.Println("typed nil: tab set", w6.tab != nil, "data nil", w6.data == nil, "== nil", s6 == nil)

	for _, s := range []Shape{s1, s3} {
		fmt.Printf("%s %.0f\\n", s.Name(), s.Area())
	}
}`,
    expectedOutput: `sizes: 16 16
same itab for two Rects: true
different itab for *Square: true
pointer stored directly: true
value was copied: 1 true
nil interface words: true
typed nil: tab set true data nil true == nil false
rect 6
square 4`,
  },
  walkthrough: [
    { lines: [23, 29], text: "`words` copies the runtime's layout so `peek` can read an interface's two words through `unsafe`. This is for learning only: the layout is an implementation detail and real code must never depend on it." },
    { lines: [32, 32], text: "Both `any` and `Shape` are two words, 16 bytes on amd64." },
    { lines: [34, 38], text: "Two `Rect` values in `Shape` share the same first word: one itab for the pair (`Shape`, `Rect`). `*Square` gets a different itab with different method pointers." },
    { lines: [40, 42], text: "`*Square` is pointer-shaped, so the data word **is** the pointer `sq`; nothing is copied or allocated." },
    { lines: [44, 47], text: "`Rect` is two float64s, so the interface points at a copy. Changing `r.W` afterwards doesn't affect `s5`: its area is still 1." },
    { lines: [49, 54], text: "A nil interface has both words zero. A nil `*Square` in a `Shape` has an itab (type known) and a nil data word, so it is **not** equal to nil." },
    { lines: [56, 58], text: "Dynamic dispatch: each call loads the method pointer from the value's itab and calls it with the data word as receiver." },
  ],
  mistakes: [
    {
      title: 'Comparing interfaces that may hold uncomparable values',
      wrong: `func same(a, b any) bool { return a == b }

same([]int{1}, []int{1})`,
      right: `func same(a, b any) bool { return reflect.DeepEqual(a, b) }`,
      explanation: md(
        "`==` on interfaces compiles fine for any dynamic types, then panics at run time if the dynamic type has no equality:",
        fence(`panic: runtime error: comparing uncomparable type []int`, 'text'),
        "Use a comparable constraint in generic code, `reflect.DeepEqual`, or a domain-specific comparison.",
      ),
    },
    {
      title: 'Using slices as keys in a map[any]V',
      wrong: `seen := map[any]bool{}
seen[[]int{1, 2}] = true`,
      right: `seen := map[string]bool{}
seen[fmt.Sprint([]int{1, 2})] = true`,
      explanation: "The compiler can't reject this because the key type is `any`, but hashing needs a comparable dynamic type: `panic: runtime error: hash of unhashable type []int`. Convert to a comparable key (a string or array) first.",
    },
    {
      title: 'Depending on the interface layout',
      wrong: `tab := (*[2]uintptr)(unsafe.Pointer(&err))[0] // "fast type check"`,
      right: `if _, ok := err.(*MyErr); ok { ... }`,
      explanation: "The two-word layout, the itab structure and how values are boxed are gc runtime internals that have changed before and may change again. Type assertions and switches are already a single comparison for concrete types.",
    },
  ],
  bestPractices: [
    "Reason about interfaces with the spec model (dynamic type + value); use the runtime model only to explain performance.",
    "Store pointers in interfaces when values are large or mutated through the interface; that avoids copies.",
    "Return a literal `nil` for interfaces, never a typed nil pointer.",
    "Only compare interface values whose dynamic types you know are comparable.",
    "Prefer type assertions/switches over any unsafe trick; they are already cheap.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'Interface equality compares dynamic types first. What is printed?',
      code: `package main

import (
	"errors"
	"fmt"
)

type T struct{}

func main() {
	var a any = 1
	var b any = int64(1)
	var c any = 1
	fmt.Println(a == b, a == c, a == 1)

	var p, q *T
	var e1, e2 any = p, q
	fmt.Println(e1 == e2, e1 == nil)

	var err error = errors.New("x")
	var x any = err
	fmt.Println(x == err)
}`,
      answer: `false true true
true false
true`,
      explanation: "`a` holds `int` and `b` holds `int64`: different dynamic types, so not equal even though both are 1. `e1` and `e2` both hold (`*T`, nil): equal to each other, but not nil. `x` and `err` hold the same `*errors.errorString` pointer.",
    },
    {
      kind: 'mcq',
      prompt: 'In the gc runtime, what does an itab contain?',
      options: [
        'A copy of the value stored in the interface',
        'The interface type, the concrete type, a type hash and pointers to the concrete methods in interface order',
        'Only the names of the interface\'s methods',
        'A list of every interface the concrete type implements',
      ],
      answer: 1,
      explanation: "An itab is per (interface, concrete type) pair: `Inter`, `Type`, `Hash`, and the `Fun` table of method pointers used for dispatch.",
    },
    {
      kind: 'mcq',
      prompt: 'Which conversion stores the value directly in the interface\'s data word, with no copy?',
      options: [
        '`var s fmt.Stringer = time.Duration(5)`',
        '`var x any = [4]int{1, 2, 3, 4}`',
        '`var w io.Writer = &bytes.Buffer{}`',
        '`var x any = "hello"`',
      ],
      answer: 2,
      explanation: "Pointer-shaped types (pointers, maps, channels, funcs) fit in the data word as-is. Integers, arrays and strings are pointed to (small integers and constants without a heap allocation).",
    },
    {
      kind: 'findbug',
      prompt: 'This dedup helper panics for some inputs. Click the line that can panic at run time.',
      code: `func dedup(items []any) []any {
	seen := make(map[any]bool)
	var out []any
	for _, it := range items {
		if !seen[it] {
			seen[it] = true
			out = append(out, it)
		}
	}
	return out
}`,
      bugLines: [5],
      explanation: "The first map lookup with an unhashable dynamic type (a slice, map or func) panics with `hash of unhashable type`. Line 5 is the first place that happens. Restrict the element type with a `comparable` type parameter instead.",
    },
  ],
  exercises: [
    {
      id: 'l6-interface-representation-ex1',
      title: 'Detect typed nils',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Logging and validation helpers often need to know whether an `any` is \"really\" nil. `v == nil` only checks for a nil **interface** (no type word). Make `IsNil` also return true when the interface holds a nil pointer, map, slice, channel, function or interface value, and false for everything else (including zero ints, empty strings, structs and empty-but-non-nil slices).",
        "The test includes the classic case: a function returning a nil `*myErr` as an `error`.",
      ),
      starter: exStarter,
      solution: exSolution,
      hints: [
        "Keep the `v == nil` fast path for a truly nil interface.",
        "`reflect.ValueOf(v)` gives access to the dynamic value; its `Kind()` tells you whether it can be nil.",
        "`Value.IsNil` panics for kinds that can't be nil (like `Int`), so switch on `Kind()` and only call it for Pointer, Map, Slice, Chan, Func, Interface and UnsafePointer.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"errors"
	"testing"
)

type myErr struct{}

func (*myErr) Error() string { return "boom" }

func find(ok bool) error {
	var e *myErr
	if !ok {
		e = &myErr{}
	}
	return e
}

func TestIsNil(t *testing.T) {
	var p *int
	var m map[string]int
	var s []byte
	var ch chan int
	var f func()
	x := 5
	cases := []struct {
		name string
		v    any
		want bool
	}{
		{"nil interface", nil, true},
		{"nil pointer", p, true},
		{"nil map", m, true},
		{"nil slice", s, true},
		{"nil chan", ch, true},
		{"nil func", f, true},
		{"typed nil error", find(true), true},
		{"non-nil error", find(false), false},
		{"errors.New", errors.New("x"), false},
		{"int zero", 0, false},
		{"empty string", "", false},
		{"struct", struct{}{}, false},
		{"pointer", &x, false},
		{"empty slice", []byte{}, false},
	}
	for _, c := range cases {
		if got := IsNil(c.v); got != c.want {
			t.Errorf("%s: IsNil = %v, want %v", c.name, got, c.want)
		}
	}
}`,
      },
      expectedOutputDescription: '`TestIsNil` passes for all 14 cases.',
    },
  ],
  summary: [
    'Spec: an interface value is (dynamic type, dynamic value); nil only when there is no type.',
    'gc: two words. any = (*_type, data); non-empty interfaces = (*itab, data).',
    'An itab per (interface, type) pair holds the method pointers; static ones are compiled in, others built and cached by getitab.',
    'Method calls load the function from the itab and call it indirectly, which usually blocks inlining.',
    'The data word holds pointer-shaped values directly and otherwise points to a copy.',
    'Equality compares type words, then values; uncomparable dynamic types panic.',
  ],
  furtherReading: [
    { title: 'Language spec: Interface types', url: 'https://go.dev/ref/spec#Interface_types', kind: 'spec' },
    { title: 'Language spec: Comparison operators', url: 'https://go.dev/ref/spec#Comparison_operators', kind: 'spec' },
    { title: 'Russ Cox: Go Data Structures: Interfaces', url: 'https://research.swtch.com/interfaces', kind: 'blog', note: '2009; the itab model still holds, details have evolved.' },
    { title: 'Go FAQ: Why is my nil error value not equal to nil?', url: 'https://go.dev/doc/faq#nil_error', kind: 'official' },
  ],
  thinking: {
    model: 'An interface value is two words: one that says what dynamic type is inside (a type pointer for any, an itab for interfaces with methods) and one that holds or points at the data. Typed nil, equality panics and allocation all follow from those two words.',
    questions: [
      'What are the two words in this interface value right now?',
      'Is the type word nil (a true nil interface) or set with a nil data word (a typed nil)?',
      'Is the dynamic type comparable, so == and map keys are safe?',
      'Is the value pointer-shaped and stored directly, or does it need a copy somewhere the data word points to?',
    ],
    approach: [
      'For any interface value, write down (type, data) before reasoning about it.',
      'For nil checks, remember both words must be nil for the interface to equal nil.',
      'For comparisons, check that the dynamic types are comparable, or the comparison panics at run time.',
      'For method calls, picture the itab\'s function table: the call goes through a pointer, so the compiler usually cannot inline it.',
    ],
    rulesOfThumb: [
      'Return a literal nil for a nil error, never a nil pointer of a concrete type.',
      'Do not use interface keys that might hold slices, maps or functions.',
      'The eface/iface layout is a gc runtime detail; reason with it, never depend on it with unsafe.',
    ],
    misconceptions: [
      { myth: 'An interface holding a nil pointer is nil.', reality: 'Its type word is set, so it is not equal to nil, and callers will treat it as a real error.' },
    ],
    models: ['run-it-in-your-head', 'small-interfaces'],
  },
}
