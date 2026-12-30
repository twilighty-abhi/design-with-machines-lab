import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md.ts'

const traceCode = `package main

import "fmt"

type MyErr struct{ msg string }

func (e *MyErr) Error() string { return e.msg }

func check(fail bool) error {
	var p *MyErr
	if fail {
		p = &MyErr{msg: "boom"}
	}
	return p
}

func main() {
	var err error
	fmt.Println(err == nil)
	err = check(false)
	fmt.Println(err == nil)
	fmt.Printf("%T %v\\n", err, err)
}`

const NIL_IFACE = '(type: nil, value: nil)'
const TYPED_NIL = '(type: *MyErr, value: nil)'

export const lesson: Lesson = {
  id: 'l2-interface-nil',
  moduleId: 'l2-m18-implicit-implementation',
  title: 'The nil interface trap',
  minutes: 10,
  glossary: ['nil-interface', 'interface-value', 'nil', 'itab'],
  objectives: [
    'Describe an interface value as a (dynamic type, dynamic value) pair and say exactly when it equals nil',
    'Explain why returning a nil pointer as an error produces a non-nil error',
    'Write functions that return a true nil interface',
    'Recognise the trap in error returns, interface fields and optional dependencies',
  ],
  skills: ['interfaces', 'errors'],
  intro: md(
    "An interface value has two parts: the **dynamic type** of what it holds, and the **dynamic value**. It is `nil` only when **both** are absent: no type and no value. Put a nil `*MyErr` into an `error` and the type part is set to `*MyErr`, so the interface is **not nil**, even though the pointer inside is.",
    "This is the most famous gotcha in Go, the subject of a Go FAQ entry, and almost always shows up in error handling: a function declared to return `error` returns a variable of a concrete pointer type that happens to be nil, and every caller's `if err != nil` fires for a non-existent error. Once you picture the pair, the behaviour is obvious and easy to avoid.",
  ),
  analogy: md(
    "An interface value is a **labelled envelope**. A nil interface is no envelope at all. Putting a nil pointer inside is handing over an envelope labelled \"*MyErr\" that happens to be empty. The question \"did you hand me anything?\" (`err != nil`) is answered *yes*: there's an envelope. Only when you open it do you discover nothing is inside.",
  ),
  visual: {
    spec: {
      kind: 'exec',
      props: {
        title: 'How a nil pointer becomes a non-nil error',
        code: traceCode,
        steps: [
          {
            line: 18,
            note: '`var err error`: the zero value of an interface has **no type and no value**. That, and only that, is a nil interface.',
            frames: [{ func: 'main', vars: [{ name: 'err', type: 'error', value: NIL_IFACE, changed: true }] }],
          },
          {
            line: 19,
            note: '`err == nil` compares the whole pair: both parts are empty, so `true`.',
            frames: [{ func: 'main', vars: [{ name: 'err', type: 'error', value: NIL_IFACE }] }],
            output: 'true\n',
          },
          {
            line: 10,
            note: 'Inside `check(false)`, `p` is a nil `*MyErr`: a plain pointer, and it is nil.',
            frames: [
              { func: 'main', vars: [{ name: 'err', type: 'error', value: NIL_IFACE }] },
              { func: 'check', vars: [{ name: 'fail', type: 'bool', value: 'false' }, { name: 'p', type: '*MyErr', value: 'nil', changed: true }] },
            ],
            output: 'true\n',
          },
          {
            line: 14,
            note: '`return p` converts `p` to the result type `error`. The conversion records the **static type of p** in the type slot: the result is `(*MyErr, nil)`.',
            frames: [
              { func: 'main', vars: [{ name: 'err', type: 'error', value: NIL_IFACE }] },
              { func: 'check', vars: [
                { name: 'fail', type: 'bool', value: 'false' },
                { name: 'p', type: '*MyErr', value: 'nil' },
                { name: '(result)', type: 'error', value: TYPED_NIL, changed: true },
              ] },
            ],
            output: 'true\n',
          },
          {
            line: 20,
            note: '`err` now holds a type but no value.',
            frames: [{ func: 'main', vars: [{ name: 'err', type: 'error', value: TYPED_NIL, changed: true }] }],
            output: 'true\n',
          },
          {
            line: 21,
            note: '`err == nil` is now `false`: the type slot is occupied.',
            frames: [{ func: 'main', vars: [{ name: 'err', type: 'error', value: TYPED_NIL }] }],
            output: 'true\nfalse\n',
          },
          {
            line: 22,
            note: '`%T` reveals the dynamic type. For `%v`, fmt calls `Error()`, which dereferences the nil pointer and panics; fmt recovers and prints `<nil>`, which makes the bug even more confusing in logs.',
            frames: [{ func: 'main', vars: [{ name: 'err', type: 'error', value: TYPED_NIL }] }],
            output: 'true\nfalse\n*main.MyErr <nil>\n',
          },
        ],
      },
    },
    caption: md(
      "Interface values are shown as their (type, value) pair. This is a model of the two words the gc compiler uses; the spec only guarantees the behaviour, which you can confirm by running the program.",
    ),
  },
  internals: md(
    "### Spec guarantees",
    "- An interface variable has a **dynamic type** and a **dynamic value**, set by whatever was last assigned. The zero value is `nil`, which has no dynamic type.\n- Assigning a value `x` of non-interface type `T` to an interface sets the dynamic type to `T` and the dynamic value to `x`, **even when `x` is a nil pointer, nil slice, nil map or nil func**.\n- `i == nil` is true only for an interface with no dynamic type.\n- Two interface values are equal if they have identical dynamic types and equal dynamic values (or are both nil). So `i == (*T)(nil)` is true when `i` holds a nil `*T`.\n- Calling a method on an interface holding a nil pointer is legal: the method runs with a nil receiver. It only panics if the method dereferences it.",
    "### gc implementation detail",
    "An `error` (a non-empty interface) is two words: an **itab pointer** (identifying interface + dynamic type) and a **data pointer**. A nil interface has both words zero. `(*MyErr)(nil)` stored in an `error` has a non-zero itab pointer and a zero data word. `err == nil` compiles to a check of the first word only.",
    "### Why Go works this way",
    "The interface must remember the type so that method calls can be dispatched: a nil `*MyErr` *does* have a method set, and its methods may legitimately handle a nil receiver. Making such an interface compare equal to nil would lose that information.",
  ),
  deepDive: md(
    "### Where else it bites",
    "- **Struct fields of interface type:** `cfg.Logger = myLogger` where `myLogger` is a nil `*FileLogger` makes `if cfg.Logger != nil` pass, then the first log call panics.\n- **Optional dependencies:** passing a nil `*bytes.Buffer` as an `io.Writer` and guarding with `if w != nil`.\n- **Generic code returning `T` where `T` is an interface:** the same rules apply to the type argument.",
    "### Detecting a nil inside (and why you rarely should)",
    "`reflect.ValueOf(x).IsNil()` (after checking the kind) can tell whether the dynamic value is a nil pointer, but needing it is a design smell. Fix the producer instead: return the literal `nil`, or declare helper results as `error` rather than a concrete pointer type.",
    fence(`// fragile: concrete result type invites typed-nil bugs
func checkAge(age int) *ValidationError

// robust: the interface type is decided once, at the source
func checkAge(age int) error`),
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"bytes"
	"fmt"
	"io"
)

type NotFound struct {
	Key string
}

func (e *NotFound) Error() string { return "not found: " + e.Key }

func lookupBad(key string) error {
	var nf *NotFound
	if key != "gopher" {
		nf = &NotFound{Key: key}
	}
	return nf
}

func lookup(key string) error {
	if key != "gopher" {
		return &NotFound{Key: key}
	}
	return nil
}

func main() {
	fmt.Println(lookupBad("gopher") == nil, lookup("gopher") == nil)
	fmt.Println(lookup("x"))

	var buf *bytes.Buffer
	var w io.Writer = buf
	fmt.Println(buf == nil, w == nil)
	fmt.Printf("%T\\n", w)

	var none io.Writer
	fmt.Printf("%T %v\\n", none, none == nil)

	var e error = (*NotFound)(nil)
	fmt.Println(e == (*NotFound)(nil))
}`,
    expectedOutput: `false true
not found: x
true false
*bytes.Buffer
<nil> true
true`,
  },
  walkthrough: [
    { lines: [15, 21], text: "`lookupBad` keeps its result in a `*NotFound` variable and returns it. On success that variable is a nil pointer, converted to a **non-nil** `error`." },
    { lines: [23, 28], text: "`lookup` returns `&NotFound{...}` on failure and the literal `nil` on success. The literal `nil` in a `return` of type `error` is a nil interface." },
    { lines: [31, 32], text: "So `lookupBad(\"gopher\") == nil` is `false` (the bug) while `lookup(\"gopher\") == nil` is `true`." },
    { lines: [34, 37], text: "The same trap outside errors: a nil `*bytes.Buffer` stored in an `io.Writer`. The pointer is nil, the interface is not; `%T` shows the dynamic type." },
    { lines: [39, 40], text: "A genuinely nil interface: no dynamic type, so `%T` prints `<nil>`." },
    { lines: [42, 43], text: "Comparing with a typed nil works because both the type and the value match. Useful in a test; in normal code, fix the producer instead." },
  ],
  mistakes: [
    {
      title: 'Returning a concrete nil pointer through an error result',
      wrong: `func Validate(name string, age int) error {
	if err := checkName(name); err != nil {
		return err
	}
	return checkAge(age) // *ValidationError, possibly nil
}`,
      right: `func Validate(name string, age int) error {
	if err := checkName(name); err != nil {
		return err
	}
	if err := checkAge(age); err != nil {
		return err
	}
	return nil
}`,
      explanation: "When `checkAge` returns a nil `*ValidationError`, `Validate` returns `(*ValidationError, nil)`, which is not a nil `error`. A caller printing it sees `invalid: <nil>`. Return the literal `nil` on the success path (or make helpers return `error`).",
    },
    {
      title: 'Guarding an interface with != nil when it may hold a nil pointer',
      wrong: `var buf *bytes.Buffer // never initialised
var w io.Writer = buf
if w != nil {
	w.Write([]byte("hi"))
}`,
      right: `var w io.Writer // leave it a nil interface...
if buf != nil {
	w = buf // ...and only assign real values
}
if w != nil {
	w.Write([]byte("hi"))
}`,
      explanation: md(
        "The guard passes and `(*bytes.Buffer).Write` dereferences the nil receiver:",
        fence(`panic: runtime error: invalid memory address or nil pointer dereference`, 'text'),
        "Only assign to an interface when you have a real value; then `!= nil` means what it says.",
      ),
    },
    {
      title: 'Trusting the printed <nil>',
      wrong: `if err != nil {
	log.Printf("failed: %v", err) // logs "failed: <nil>"
}`,
      right: `if err != nil {
	log.Printf("failed: %v (%T)", err, err) // shows the dynamic type
}`,
      explanation: "When `Error()` panics on a nil pointer receiver, fmt recovers and prints `<nil>`, so the log line looks like a nil error was reported. Adding `%T` exposes the typed nil immediately.",
    },
  ],
  bestPractices: [
    "Return the literal `nil` for \"no error\"; never return a concrete pointer variable through an `error` result.",
    "Have helper functions return `error`, not `*MyError`, so the interface conversion happens once, with a real value.",
    "Assign to interface variables and fields only when you have a non-nil value.",
    "When an error looks like `<nil>` but `err != nil`, print it with `%T` or `%#v`.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'Three interface values. What is printed?',
      code: `package main

import (
	"fmt"
	"io"
	"strings"
)

func main() {
	var r *strings.Reader
	var a io.Reader
	var b io.Reader = r
	var c io.Reader = nil
	fmt.Println(a == nil, b == nil, c == nil, r == nil)
}`,
      answer: 'true false true true',
      explanation: "`a` and `c` are nil interfaces. `b` holds `(*strings.Reader, nil)`, so it isn't nil, although `r` itself is a nil pointer.",
    },
    {
      kind: 'mcq',
      prompt: 'When is an interface value equal to `nil`?',
      options: [
        'When its dynamic value is a nil pointer',
        'When it has no dynamic type (and therefore no value)',
        'When calling its methods would panic',
        'When its dynamic value is the zero value of its type',
      ],
      answer: 1,
      explanation: "Only the zero interface, with no dynamic type, is nil. A nil pointer, an empty slice or a zero struct inside still sets the type.",
    },
    {
      kind: 'findbug',
      prompt: '`Open("ok")` should succeed, but callers always see an error. Click the line that causes it.',
      code: `func Open(name string) (*Conn, error) {
	var perr *PathError
	if name == "" {
		perr = &PathError{Op: "open"}
	}
	c := &Conn{name: name}
	return c, perr
}`,
      bugLines: [7],
      explanation: "`perr` is a nil `*PathError` on success; returning it as `error` produces a non-nil interface. Return `c, nil` on success and `nil, perr` only inside the `if`.",
    },
    {
      kind: 'mcq',
      prompt: '`var e error = (*MyErr)(nil)`. Which expression is `true`?',
      options: ['`e == nil`', '`e == (*MyErr)(nil)`', '`e.(*MyErr) != nil`', 'None: comparing panics'],
      answer: 1,
      explanation: "Interface equality compares dynamic type and value: `(*MyErr, nil)` equals the converted `(*MyErr)(nil)`. `e == nil` is false; `e.(*MyErr)` yields the nil pointer, so `!= nil` is false.",
    },
  ],
  exercises: [
    {
      id: 'l2-interface-nil-ex1',
      title: 'Fix the phantom validation error',
      kind: 'debug',
      difficulty: 'easy',
      prompt: md(
        "`Validate(\"ana\", 30)` should return a nil error, but the program prints `invalid: <nil>`. Fix `Validate` so that valid input returns a true nil interface and invalid input still returns the first problem (`name: empty` or `age: negative`).",
      ),
      starter: `package main

import "fmt"

type ValidationError struct {
	Field, Problem string
}

func (e *ValidationError) Error() string { return e.Field + ": " + e.Problem }

func checkName(name string) *ValidationError {
	if name == "" {
		return &ValidationError{Field: "name", Problem: "empty"}
	}
	return nil
}

func checkAge(age int) *ValidationError {
	if age < 0 {
		return &ValidationError{Field: "age", Problem: "negative"}
	}
	return nil
}

// Validate returns the first problem found, or nil if the input is valid.
func Validate(name string, age int) error {
	if err := checkName(name); err != nil {
		return err
	}
	return checkAge(age)
}

func main() {
	if err := Validate("ana", 30); err != nil {
		fmt.Println("invalid:", err)
		return
	}
	fmt.Println("ok")
}`,
      solution: `package main

import "fmt"

type ValidationError struct {
	Field, Problem string
}

func (e *ValidationError) Error() string { return e.Field + ": " + e.Problem }

func checkName(name string) *ValidationError {
	if name == "" {
		return &ValidationError{Field: "name", Problem: "empty"}
	}
	return nil
}

func checkAge(age int) *ValidationError {
	if age < 0 {
		return &ValidationError{Field: "age", Problem: "negative"}
	}
	return nil
}

// Validate returns the first problem found, or nil if the input is valid.
func Validate(name string, age int) error {
	if err := checkName(name); err != nil {
		return err
	}
	if err := checkAge(age); err != nil {
		return err
	}
	return nil
}

func main() {
	if err := Validate("ana", 30); err != nil {
		fmt.Println("invalid:", err)
		return
	}
	fmt.Println("ok")
}`,
      hints: [
        "Print the error with `%T`: it is a `*main.ValidationError`, even though the pointer is nil.",
        "Look at the last line of `Validate`: what is its static type, and what happens when it is converted to `error`?",
        "Check `checkAge`'s result like `checkName`'s and end with `return nil`. (Changing both helpers to return `error` also works.)",
      ],
      check: {
        type: 'test',
        testCode: `package main

import "testing"

func TestValidate(t *testing.T) {
	if err := Validate("ana", 30); err != nil {
		t.Fatalf("Validate(\\"ana\\", 30) = %#v (dynamic type %T), want a nil error", err, err)
	}
	cases := []struct {
		name string
		age  int
		want string
	}{
		{"", 30, "name: empty"},
		{"ana", -1, "age: negative"},
		{"", -1, "name: empty"},
	}
	for _, c := range cases {
		err := Validate(c.name, c.age)
		if err == nil {
			t.Errorf("Validate(%q, %d) = nil, want %q", c.name, c.age, c.want)
			continue
		}
		if err.Error() != c.want {
			t.Errorf("Validate(%q, %d) = %q, want %q", c.name, c.age, err.Error(), c.want)
		}
	}
}`,
      },
      expectedOutputDescription: '`TestValidate` passes; the program prints `ok`.',
    },
  ],
  summary: [
    'An interface value is a (dynamic type, dynamic value) pair; it equals nil only when it has no type.',
    'Storing a nil pointer in an interface gives a non-nil interface whose methods run with a nil receiver.',
    'Returning a concrete nil pointer through an error result creates a phantom error; return the literal nil.',
    'Make helpers return error rather than *MyError so the conversion happens with real values only.',
    'fmt prints <nil> for a nil-pointer error; use %T to see what is really there.',
  ],
  furtherReading: [
    { title: 'Go FAQ: Why is my nil error value not equal to nil?', url: 'https://go.dev/doc/faq#nil_error', kind: 'official' },
    { title: 'Language spec: Interface types', url: 'https://go.dev/ref/spec#Interface_types', kind: 'spec' },
    { title: 'Language spec: Comparison operators', url: 'https://go.dev/ref/spec#Comparison_operators', kind: 'spec' },
    { title: 'Go blog: The Laws of Reflection', url: 'https://go.dev/blog/laws-of-reflection', kind: 'blog', note: 'Explains the (value, type) pair stored in interface variables.' },
  ],
  thinking: {
    model:
      'An interface value is a pair (type, value), and `== nil` asks "is the type slot empty?". A nil pointer fills the type slot, so the interface is not nil, even though there is nothing inside.',
    questions: [
      'What concrete type, if any, is stored in this interface right now?',
      'Did I return a variable of a concrete pointer type through an `error` or other interface result?',
      'Is there any path where a typed nil gets converted to the interface?',
      'Do methods on this type cope with a nil receiver, if one does slip through?',
    ],
    approach: [
      'At every return of an interface type, look at the static type of the expression returned.',
      'If it is a concrete pointer type that can be nil, return the literal `nil` on the success path instead.',
      'Make helpers return `error` (the interface), not `*MyError`, so no conversion happens on a nil value.',
      'When debugging a phantom error, print it with `%T` and `%v` to see the type slot.',
    ],
    rulesOfThumb: [
      'Functions that return `error` should say `return nil` on success, never `return err` where `err` is a concrete pointer type.',
      'Do not declare `var err *MyError` in a function that returns `error`.',
      'When storing an optional dependency in an interface field, assign it only when the concrete value is non-nil.',
    ],
    misconceptions: [
      {
        myth: 'An interface holding a nil pointer equals nil.',
        reality: 'It does not: the dynamic type is set. Only an interface with no type and no value is nil.',
      },
      {
        myth: 'If it prints `<nil>`, it is nil.',
        reality: '`fmt` prints `<nil>` for the nil pointer inside a non-nil interface too. `%T` shows the type that makes it non-nil.',
      },
    ],
    models: ['run-it-in-your-head', 'errors-are-values'],
  },
}
