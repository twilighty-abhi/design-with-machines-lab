import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md.ts'

export const lesson: Lesson = {
  id: 'l2-method-sets',
  moduleId: 'l2-m13-methods',
  title: 'Method sets',
  minutes: 12,
  glossary: ['method-set', 'pointer-receiver', 'value-receiver', 'embedding', 'promoted-field', 'interface'],
  objectives: [
    'State the method set of a type T and of its pointer type *T',
    'Tell when a call like v.M() is allowed even though M is not in the method set of v\'s type',
    'Predict whether T or *T satisfies a given interface',
    'Explain why Go keeps pointer-receiver methods out of the method set of T',
  ],
  skills: ['interfaces', 'fundamentals'],
  intro: md(
    "Every type has a **method set**: the methods that belong to it. The rule is short. The method set of `T` holds the methods declared with a value receiver `(t T)`. The method set of `*T` holds those **plus** the methods declared with a pointer receiver `(t *T)`.",
    "Method sets matter in one place above all: **interfaces**. A type satisfies an interface only if the interface's methods are all in its method set. So if `Save` has a pointer receiver, a `Doc` value does not satisfy `interface{ Save() }`, but a `*Doc` does. Calls are more relaxed than interfaces: `d.Save()` compiles on an addressable variable `d` because Go quietly takes its address. That difference confuses many newcomers, and this lesson untangles it.",
  ),
  analogy: md(
    "Think of a document and a **link to** the document. Anyone with a printed copy can read it (value methods). Only someone with the link can edit the original (pointer methods), and with the link you can also read it. So the link's \"abilities\" include everything; the copy's only include reading. When you hand a copy to a stranger (store a value in an interface), they can't edit your original, so Go doesn't pretend they can.",
  ),
  visual: {
    spec: {
      kind: 'interface',
      props: {
        interfaces: [
          { name: 'Titler', methods: [{ sig: 'Title() string' }] },
          { name: 'Saver', methods: [{ sig: 'Save()' }] },
          { name: 'fmt.Stringer', methods: [{ sig: 'String() string' }] },
        ],
        types: [
          { name: 'Doc', methods: [
            { sig: 'Title() string', receiver: 'value' },
            { sig: 'String() string', receiver: 'value' },
            { sig: 'Save()', receiver: 'pointer' },
          ] },
          { name: 'Draft', methods: [
            { sig: 'Title() string', receiver: 'pointer' },
            { sig: 'Save()', receiver: 'pointer' },
          ] },
        ],
      },
    },
    caption: md(
      "Compare the value and pointer forms of each type. `Doc` (value) has `Title` and `String`, so it satisfies `Titler` and `fmt.Stringer` but not `Saver`. `*Doc` has all three methods and satisfies all three interfaces. `Draft` declares everything on the pointer, so a plain `Draft` value satisfies none of these interfaces, while `*Draft` satisfies `Titler` and `Saver`.",
    ),
  },
  internals: md(
    "### Spec guarantees",
    "- The method set of a defined type `T` is all methods declared with receiver type `T`.\n- The method set of `*T` is all methods declared with receiver `*T` **or** `T`.\n- The method set of an interface type is the interface's own methods.\n- A type implements an interface if its method set includes every method in the interface. This is the **only** rule for satisfaction.\n- A **call** `x.m()` is valid if `m` is in the method set of `x`'s type, **or** if `x` is addressable and `m` is in the method set of `&x` (then `x.m()` means `(&x).m()`). Pointers are dereferenced automatically for value methods: `p.m()` means `(*p).m()`.",
    "### Why T doesn't get *T's methods",
    "A pointer method needs an address. Variables, slice elements and fields of addressable structs have one; map elements, function return values, composite literals used directly, and the copy stored inside an interface do not. If Go put pointer methods into `T`'s method set, then calling `Save` on a `Doc` stored in an interface would have to modify a hidden temporary copy, and the change would be lost silently. Keeping them out turns that bug into a compile error.",
    "The reverse direction is always safe: given a `*T`, Go can always reach a `T` by dereferencing and copy it into a value receiver. That's why `*T` gets both.",
    "### gc implementation detail",
    "For every value-receiver method `T.M`, the compiler also emits a wrapper `(*T).M` that loads `*p` and calls `T.M`. That wrapper is what goes into the itab when a `*T` is stored in an interface. Calling a value method through a nil `*T` therefore panics with a nil pointer dereference: there is no `T` to copy.",
  ),
  deepDive: md(
    "### Method sets and embedding (preview)",
    "When a struct embeds another type, it gains promoted methods: embedding `S` adds `S`'s value methods to the outer struct `O` and both `S` and `*S` methods to `*O`; embedding `*S` adds both to `O` and `*O`. The embedding lessons cover this in detail.",
    "### Checking a method set with reflect",
    "`reflect.TypeOf(v).NumMethod()` and `Method(i)` list the **exported** methods in a type's method set, sorted by name. It's a handy way to see the rule in action, as the example below does. Don't use reflection for this in real code; let the compiler check interface satisfaction.",
    "### Generic methods (Go 1.27)",
    "Go 1.27 allows methods with their own type parameters, but interface methods cannot be generic and a generic method cannot satisfy an interface method. Method sets for interface satisfaction are therefore unaffected.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"reflect"
)

type Doc struct {
	title string
	saved bool
}

func (d Doc) Title() string { return d.title }

func (d Doc) String() string { return "Doc(" + d.title + ")" }

func (d *Doc) Save() { d.saved = true }

type Saver interface {
	Save()
}

func methodNames(v any) []string {
	t := reflect.TypeOf(v)
	var names []string
	for i := range t.NumMethod() {
		names = append(names, t.Method(i).Name)
	}
	return names
}

func main() {
	d := Doc{title: "notes"}
	fmt.Println("Doc: ", methodNames(d))
	fmt.Println("*Doc:", methodNames(&d))

	d.Save()
	fmt.Println(d.saved)

	_, valueOK := any(d).(Saver)
	_, ptrOK := any(&d).(Saver)
	fmt.Println(valueOK, ptrOK)

	var s Saver = &d
	s.Save()

	byName := map[string]*Doc{"a": {title: "a"}}
	byName["a"].Save()
	fmt.Println(byName["a"].saved, byName["a"])
}`,
    expectedOutput: `Doc:  [String Title]
*Doc: [Save String Title]
true
false true
true Doc(a)`,
  },
  walkthrough: [
    { lines: [8, 17], text: "`Doc` has two value-receiver methods (`Title`, `String`) and one pointer-receiver method (`Save`)." },
    { lines: [23, 30], text: "`methodNames` uses reflection to list a type's (exported) method set, sorted by name." },
    { lines: [33, 35], text: "`Doc`'s method set is `[String Title]`. `*Doc`'s is `[Save String Title]`: the value methods are included too." },
    { lines: [37, 38], text: "`d.Save()` compiles even though `Save` is not in `Doc`'s method set: `d` is an addressable variable, so Go rewrites it as `(&d).Save()`. This is a **call** rule, not a method set rule." },
    { lines: [40, 42], text: "Interfaces use the method set strictly: a `Doc` value is not a `Saver`, a `*Doc` is. (Comma-ok assertions on `any` let us ask at run time without a compile error.)" },
    { lines: [44, 45], text: "The idiomatic way: store a pointer in the interface. Assigning `d` itself here would fail to compile." },
    { lines: [47, 49], text: "Map elements aren't addressable, so with `map[string]Doc` the call `m[\"a\"].Save()` wouldn't compile. With `*Doc` values it works. Printing a `*Doc` uses `String()`, because `*Doc`'s method set includes it." },
  ],
  mistakes: [
    {
      title: 'Storing a value where the interface needs pointer methods',
      wrong: `var s Saver = Doc{}`,
      right: `var s Saver = &Doc{}`,
      explanation: md(
        "The compiler names the exact reason:",
        fence(`./main.go:13:16: cannot use Doc{} (value of struct type Doc) as Saver value in variable declaration: Doc does not implement Saver (method Save has pointer receiver)`, 'text'),
      ),
    },
    {
      title: 'Calling a pointer method on a map element or a literal',
      wrong: `docs := map[string]Doc{"a": {}}
docs["a"].Save()

Doc{}.Save()`,
      right: `docs := map[string]*Doc{"a": {}}
docs["a"].Save()

d := Doc{}
d.Save()`,
      explanation: md(
        "The automatic `&` only applies to addressable operands. Map elements can move when the map grows, so Go never lets you take their address:",
        fence(`./main.go:11:12: cannot call pointer method Save on Doc
./main.go:12:8: cannot call pointer method Save on Doc`, 'text'),
        "Store pointers in the map, or copy the element out, modify it, and write it back.",
      ),
    },
    {
      title: 'Assuming a value method is safe on a nil pointer',
      wrong: `var p *Doc
fmt.Println(p.Title())`,
      right: `var p *Doc
if p != nil {
	fmt.Println(p.Title())
}`,
      explanation: md(
        "`Title` is in `*Doc`'s method set, so this compiles, but the call must copy `*p` into the receiver:",
        fence(`panic: runtime error: invalid memory address or nil pointer dereference`, 'text'),
        "Pointer-receiver methods *can* handle a nil receiver (by checking `if d == nil`); value-receiver methods called through a nil pointer cannot.",
      ),
    },
  ],
  bestPractices: [
    "If a type has any pointer-receiver methods, pass and store it as `*T` everywhere; then its full method set is always available.",
    "When a compile error says \"method has pointer receiver\", the fix is almost always `&v`, not changing the receiver to a value (which would silently break mutation).",
    "Store `*T` in maps when you need to call mutating methods on the elements.",
    "Remember the split: method sets decide interface satisfaction; addressability decides whether a direct call gets an automatic `&`.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: '`IsOn` has a value receiver and `Toggle` a pointer receiver. What is printed?',
      code: `package main

import "fmt"

type Lamp struct{ on bool }

func (l Lamp) IsOn() bool { return l.on }

func (l *Lamp) Toggle() { l.on = !l.on }

type Toggler interface{ Toggle() }

type Status interface{ IsOn() bool }

func main() {
	var l Lamp
	_, a := any(l).(Toggler)
	_, b := any(l).(Status)
	_, c := any(&l).(Toggler)
	_, d := any(&l).(Status)
	fmt.Println(a, b, c, d)
}`,
      answer: 'false true true true',
      explanation: "`Lamp`'s method set is `{IsOn}`, so it satisfies `Status` only. `*Lamp`'s method set is `{IsOn, Toggle}`, so it satisfies both.",
    },
    {
      kind: 'mcq',
      prompt: '`T` has methods `A()` with receiver `T` and `B()` with receiver `*T`. What is the method set of `*T`?',
      options: ['{B}', '{A}', '{A, B}', 'Empty: pointer types have no methods'],
      answer: 2,
      explanation: "`*T` gets methods declared on both `*T` and `T`. `T` gets only `A`.",
    },
    {
      kind: 'findbug',
      prompt: 'This does not compile. Click the line with the error.',
      code: `type Item struct{ qty int }

func (i *Item) Add(n int) { i.qty += n }

func main() {
	stock := map[string]Item{"apple": {qty: 1}}
	stock["apple"].Add(2)
	fmt.Println(stock["apple"].qty)
}`,
      bugLines: [7],
      explanation: "`stock[\"apple\"]` is a map element, which is not addressable, so Go can't turn the call into `(&stock[\"apple\"]).Add(2)`: `cannot call pointer method Add on Item`. Use `map[string]*Item`, or copy, modify and store back.",
    },
    {
      kind: 'mcq',
      prompt: 'Why does Go leave pointer-receiver methods out of the method set of `T`?',
      options: [
        'For performance: pointer methods are slower to call on values',
        'A value inside an interface (or a map) is not addressable, so a pointer method would modify a hidden copy and the change would be lost',
        'Because values cannot be nil',
        'It is a historical accident kept for compatibility',
      ],
      answer: 1,
      explanation: "There is no safe address to pass for a non-addressable value. Rejecting it at compile time prevents silently lost updates.",
    },
  ],
  exercises: [
    {
      id: 'l2-method-sets-ex1',
      title: 'Make the counters satisfy the interface',
      kind: 'debug',
      difficulty: 'easy',
      prompt: md(
        "`NewCounters(n)` should return `n` independent counters as `[]Incrementer`. The program does not compile.",
        "Fix it **without** changing the receiver of `Inc`: incrementing must still modify the counter. The test increments counter `i` exactly `i+1` times and checks each `Value()`.",
      ),
      starter: `package main

import "fmt"

type Counter struct {
	n int
}

func (c *Counter) Inc() { c.n++ }

func (c Counter) Value() int { return c.n }

type Incrementer interface {
	Inc()
	Value() int
}

func NewCounters(n int) []Incrementer {
	var out []Incrementer
	for range n {
		out = append(out, Counter{})
	}
	return out
}

func main() {
	cs := NewCounters(2)
	cs[1].Inc()
	fmt.Println(cs[0].Value(), cs[1].Value())
}`,
      solution: `package main

import "fmt"

type Counter struct {
	n int
}

func (c *Counter) Inc() { c.n++ }

func (c Counter) Value() int { return c.n }

type Incrementer interface {
	Inc()
	Value() int
}

func NewCounters(n int) []Incrementer {
	var out []Incrementer
	for range n {
		out = append(out, &Counter{})
	}
	return out
}

func main() {
	cs := NewCounters(2)
	cs[1].Inc()
	fmt.Println(cs[0].Value(), cs[1].Value())
}`,
      hints: [
        "Read the compiler error: which method has a pointer receiver?",
        "`Counter`'s method set is `{Value}`; `*Counter`'s is `{Inc, Value}`. Which one satisfies `Incrementer`?",
        "Append `&Counter{}` instead of `Counter{}`. Each `&Counter{}` is a separate counter.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import "testing"

func TestCounters(t *testing.T) {
	cs := NewCounters(3)
	if len(cs) != 3 {
		t.Fatalf("len = %d, want 3", len(cs))
	}
	for i, c := range cs {
		for range i + 1 {
			c.Inc()
		}
	}
	for i, c := range cs {
		if got := c.Value(); got != i+1 {
			t.Errorf("counter %d: Value() = %d, want %d", i, got, i+1)
		}
	}
}`,
      },
      expectedOutputDescription: '`TestCounters` passes: each counter keeps its own count.',
    },
  ],
  summary: [
    'Method set of T: methods with value receivers. Method set of *T: methods with value or pointer receivers.',
    'Interface satisfaction is decided purely by method sets.',
    'A direct call v.M() also works for pointer methods when v is addressable; Go inserts the &.',
    'Map elements, literals and values inside interfaces are not addressable, so pointer methods can\'t be called on them.',
    'If a type has pointer methods, use *T in interfaces, maps and slices.',
  ],
  furtherReading: [
    { title: 'Language spec: Method sets', url: 'https://go.dev/ref/spec#Method_sets', kind: 'spec' },
    { title: 'Language spec: Calls', url: 'https://go.dev/ref/spec#Calls', kind: 'spec', note: 'The (&x).m() shorthand for addressable operands.' },
    { title: 'Go FAQ: Why do T and *T have different method sets?', url: 'https://go.dev/doc/faq#different_method_sets', kind: 'official' },
    { title: 'Effective Go: Pointers vs. Values', url: 'https://go.dev/doc/effective_go#pointers_vs_values', kind: 'official' },
  ],
  thinking: {
    model:
      'A value stored in an interface is a sealed copy that nobody can take the address of, so Go cannot call pointer methods on it. That one fact explains the rule: `*T` has every method, `T` has only the value-receiver ones, and interface satisfaction is decided by that set alone.',
    questions: [
      'Which methods have pointer receivers?',
      'Am I putting a `T` or a `*T` into this interface variable, slice or map?',
      'Is the expression I am calling a method on addressable (a variable or slice element), or is it a map element, literal or interface value?',
      'Could the pointer be nil when a value-receiver method is called through it?',
    ],
    approach: [
      'List the interface methods, then the receiver kind of each matching method on the type.',
      'If any is a pointer receiver, only `*T` satisfies the interface; pass `&v`.',
      'For a direct call on a non-addressable value, copy it to a variable first or change the storage to `*T`.',
      'Add a compile-time check such as `var _ Saver = (*Doc)(nil)` to lock the decision in.',
    ],
    rulesOfThumb: [
      'If a type has any pointer-receiver method, use `*T` everywhere it is stored or passed as an interface.',
      'The compiler error "method has pointer receiver" almost always means: pass a pointer.',
      'A call like `v.M()` compiling does not prove `v` satisfies an interface with `M`; the call auto-takes the address, assignment does not.',
    ],
    misconceptions: [
      {
        myth: 'If `d.Save()` compiles, then `d` satisfies `interface{ Save() }`.',
        reality: 'The call works because Go inserts `&d` for an addressable variable. Interface satisfaction uses method sets, where `T` lacks pointer methods.',
      },
      {
        myth: 'Calling a value-receiver method through a nil pointer is fine because the method does not use a pointer.',
        reality: 'The pointer must be dereferenced to copy the value for the call, so a nil pointer panics.',
      },
    ],
    models: ['small-interfaces', 'run-it-in-your-head'],
  },
}
