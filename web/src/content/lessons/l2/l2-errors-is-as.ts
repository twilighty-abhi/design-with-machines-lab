import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md.ts'

const traceCode = `package main

import (
	"errors"
	"fmt"
)

type StatusError struct{ Code int }

func (e *StatusError) Error() string { return fmt.Sprint("status ", e.Code) }

func main() {
	inner := &StatusError{Code: 503}
	err := fmt.Errorf("fetch: %w", inner)
	err = fmt.Errorf("sync: %w", err)
	fmt.Println(err == inner)
	se, ok := errors.AsType[*StatusError](err)
	fmt.Println(ok, se == inner, se.Code)
}`

type V = { name: string; type: string; value: string; pointsTo?: string; changed?: boolean }
const SE = 'se'
const W1 = 'w1'
const W2 = 'w2'
const seObj = { id: SE, label: '*StatusError', fields: [{ name: 'Code', type: 'int', value: '503' }] }
const w1 = (c = false) => ({ id: W1, label: '*fmt.wrapError', fields: [
  { name: 'msg', type: 'string', value: '"fetch: status 503"', changed: c },
  { name: 'err', type: 'error', value: '0xc000012080', pointsTo: SE, changed: c },
] })
const w2 = (c = false) => ({ id: W2, label: '*fmt.wrapError', fields: [
  { name: 'msg', type: 'string', value: '"sync: fetch: status 503"', changed: c },
  { name: 'err', type: 'error', value: '0xc000014090', pointsTo: W1, changed: c },
] })
const innerV: V = { name: 'inner', type: '*StatusError', value: '0xc000012080', pointsTo: SE }
const errV = (to: string, addr: string, changed = false): V => ({ name: 'err', type: 'error', value: addr, pointsTo: to, changed })
const walk = (to: string, addr: string, note: string) => ({ func: 'errors.AsType[*StatusError] (simplified)', vars: [{ name: 'current', type: 'error', value: addr, pointsTo: to, changed: true }, { name: 'check', type: 'string', value: note }] })

export const lesson: Lesson = {
  id: 'l2-errors-is-as',
  moduleId: 'l2-m25-errors-is-as',
  title: 'errors.Is, errors.As and errors.AsType',
  minutes: 14,
  glossary: ['errors-is', 'errors-as', 'error-wrapping', 'type-assertion', 'sentinel-error', 'custom-error-type'],
  objectives: [
    'Explain why == and type assertions miss wrapped errors',
    'Use errors.Is to find a specific error value anywhere in an error tree',
    'Use errors.As and the generic errors.AsType (Go 1.26) to extract an error of a given type',
    'Customize matching with Is and As methods, and know when errors.Unwrap is enough',
  ],
  skills: ['errors'],
  intro: md(
    "Once errors are wrapped, the value you hold is the **outermost** wrapper. `err == ErrNotFound` compares only that wrapper, and `err.(*StatusError)` asserts only on it. Both silently fail as soon as anyone adds context. The `errors` package provides the chain-aware versions.",
    "`errors.Is(err, target)` asks \"is this particular **value** anywhere in the tree?\" It's the replacement for `==` with sentinels. `errors.As(err, &target)` asks \"is there an error of this **type** in the tree? If so, put it in `target`.\" It's the replacement for type assertions. Both arrived in Go 1.13.",
    "Go 1.26 added `errors.AsType[E](err) (E, bool)`, a generic form of `As` that returns the match instead of filling a variable you declared beforehand. It's shorter, type-checked at compile time, and fits neatly in an `if` statement.",
  ),
  analogy: md(
    "A set of nested envelopes. `==` only reads the label on the outermost envelope. `errors.Is` opens each envelope in turn looking for one specific original letter (\"is the eviction notice in here?\"). `errors.As` opens them looking for any letter of a certain *kind* (\"find me whatever invoice is in here\") and hands it to you so you can read the amount.",
  ),
  visual: {
    spec: {
      kind: 'exec',
      props: {
        title: 'How errors.AsType walks the chain',
        code: traceCode,
        steps: [
          {
            line: 13,
            note: 'Create the typed error. `inner` points to a `StatusError`.',
            frames: [{ func: 'main', vars: [{ ...innerV, changed: true }] }],
            heap: [seObj],
          },
          {
            line: 14,
            note: 'Wrap it once with `%w`.',
            frames: [{ func: 'main', vars: [innerV, errV(W1, '0xc000014090', true)] }],
            heap: [seObj, w1(true)],
          },
          {
            line: 15,
            note: 'Wrap again. `err` now points to the outermost layer.',
            frames: [{ func: 'main', vars: [innerV, errV(W2, '0xc0000140c0', true)] }],
            heap: [seObj, w1(), w2(true)],
          },
          {
            line: 16,
            note: '`==` compares the outer `*fmt.wrapError` with `inner`: different types, `false`. A type assertion `err.(*StatusError)` would fail for the same reason.',
            frames: [{ func: 'main', vars: [innerV, errV(W2, '0xc0000140c0')] }],
            heap: [seObj, w1(), w2()],
            output: 'false\n',
          },
          {
            line: 17,
            note: '`AsType` starts at `err`: the dynamic type is `*fmt.wrapError`, not `*StatusError`, and it has no `As` method. Call `Unwrap()` and continue.',
            frames: [{ func: 'main', vars: [innerV, errV(W2, '0xc0000140c0')] }, walk(W2, '0xc0000140c0', '"*fmt.wrapError: no match"')],
            heap: [seObj, w1(), w2()],
            output: 'false\n',
          },
          {
            line: 17,
            note: 'Next layer: still a `*fmt.wrapError`. Unwrap again.',
            frames: [{ func: 'main', vars: [innerV, errV(W2, '0xc0000140c0')] }, walk(W1, '0xc000014090', '"*fmt.wrapError: no match"')],
            heap: [seObj, w1(), w2()],
            output: 'false\n',
          },
          {
            line: 17,
            note: 'The type assertion `current.(*StatusError)` holds: match found. `AsType` returns it with `true`.',
            frames: [{ func: 'main', vars: [innerV, errV(W2, '0xc0000140c0')] }, walk(SE, '0xc000012080', '"*StatusError: match"')],
            heap: [seObj, w1(), w2()],
            output: 'false\n',
          },
          {
            line: 18,
            note: '`se` is the very same pointer as `inner`, fully typed: `se.Code` needs no further assertion.',
            frames: [{ func: 'main', vars: [innerV, errV(W2, '0xc0000140c0'), { name: 'se', type: '*StatusError', value: '0xc000012080', pointsTo: SE, changed: true }, { name: 'ok', type: 'bool', value: 'true', changed: true }] }],
            heap: [seObj, w1(), w2()],
            output: 'false\ntrue true 503\n',
          },
        ],
      },
    },
    caption: md(
      "The `errors.AsType` frame is a **simplified model** of the search loop (the real code is recursive and also handles `Unwrap() []error` and `As` methods), shown so you can see each layer being tested. `errors.Is` walks the same way, comparing values instead of types. Addresses are illustrative.",
    ),
  },
  internals: md(
    "### Standard library guarantees",
    "- The **tree** is `err` itself, then the errors obtained by repeatedly calling `Unwrap() error` or `Unwrap() []error`. Multi-errors are searched depth-first, in order.\n- `errors.Is(err, target)`: an error matches if it is `==` to `target` (when comparable) or if it has a method `Is(error) bool` that returns true for `target`.\n- `errors.As(err, target)`: `target` must be a non-nil pointer to a type that implements `error` or to any interface type, otherwise `As` panics. An error matches if it is assignable to `*target`'s type, or if it has a method `As(any) bool` that returns true (that method is responsible for setting the target).\n- `errors.AsType[E error](err) (E, bool)` (Go 1.26): the same search, with `E` checked at compile time to implement `error`; returns the zero `E` and `false` if nothing matches.\n- `errors.Unwrap(err)` calls `Unwrap() error` once; it returns `nil` for errors without that method, including multi-errors.\n- `Is` and `As` methods should only examine the error they're defined on, not unwrap: the `errors` functions do the walking.",
    "### Implementation detail",
    "`errors.As` uses reflection to check assignability and set the target, which is why misuse is a run-time panic (and a `go vet` check). `errors.AsType` uses an ordinary type assertion on each node, so mistakes are compile errors and no reflection is involved. Both stop at the first match.",
  ),
  deepDive: md(
    "### Custom `Is`: equivalence classes",
    "An `Is` method lets one error stand in for a sentinel. The example's `*StatusError` says it *is* `ErrNotFound` when its code is 404. The standard library does this too: `syscall.Errno` implements `Is` so that `errors.Is(err, fs.ErrNotExist)` matches `ENOENT`.",
    fence(`func (e *StatusError) Is(target error) bool {
	return target == ErrNotFound && e.Code == 404
}`),
    "### Custom `As`",
    "An `As(any) bool` method lets an error convert itself to another type. It's rare; you'll mostly see it where one package wraps another's error types.",
    "### When `==` and assertions are still fine",
    "When an API promises the bare value (`io.EOF` from `Read`) or you just created the error yourself. Everywhere else, `errors.Is` / `errors.As` cost little and don't break when someone adds context later.",
    "### Choosing between As and AsType",
    "`AsType` is preferable in new code (Go 1.26+): no pre-declared variable, the match is scoped to the `if`, and passing a non-error type fails at compile time. `errors.As` remains necessary for code that supports Go versions before 1.26, and for interface targets that don't include `Error()`, such as `interface{ Timeout() bool }`: `AsType`'s type parameter must implement `error`, while `As` accepts a pointer to any interface type.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"errors"
	"fmt"
	"strconv"
)

var ErrNotFound = errors.New("not found")

type StatusError struct {
	Code int
}

func (e *StatusError) Error() string {
	return "status " + strconv.Itoa(e.Code)
}

// Is reports a 404 as equivalent to ErrNotFound.
func (e *StatusError) Is(target error) bool {
	return target == ErrNotFound && e.Code == 404
}

func main() {
	err := fmt.Errorf("get /users/7: %w", &StatusError{Code: 404})
	fmt.Println(err == ErrNotFound, errors.Is(err, ErrNotFound))

	_, ok := err.(*StatusError)
	fmt.Println("assertion:", ok)

	var se *StatusError
	if errors.As(err, &se) {
		fmt.Println("As:", se.Code)
	}

	if se, ok := errors.AsType[*StatusError](err); ok {
		fmt.Println("AsType:", se.Code)
	}

	_, err = strconv.Atoi("12a")
	if ne, ok := errors.AsType[*strconv.NumError](err); ok {
		fmt.Println(ne.Func, ne.Num, errors.Is(err, strconv.ErrSyntax))
	}

	inner := errors.Unwrap(fmt.Errorf("wrap: %w", err))
	fmt.Println(inner == err, errors.Unwrap(inner) == strconv.ErrSyntax)
}`,
    expectedOutput: `false true
assertion: false
As: 404
AsType: 404
Atoi 12a true
true true`,
  },
  walkthrough: [
    { lines: [11, 22], text: "`*StatusError` carries a code and defines `Is`, declaring that a 404 counts as `ErrNotFound`." },
    { lines: [25, 26], text: "`==` sees only the wrapper. `errors.Is` walks inward; at the `*StatusError` the `==` check fails but its `Is` method says yes." },
    { lines: [28, 29], text: "A type assertion also sees only the outer `*fmt.wrapError`, so it fails." },
    { lines: [31, 34], text: "`errors.As` needs a pointer to a variable of the wanted type (`**StatusError` here). It walks the chain and stores the match in `se`." },
    { lines: [36, 38], text: "`errors.AsType` (Go 1.26) does the same in one expression; `se` and `ok` are scoped to the `if`." },
    { lines: [40, 43], text: "Standard-library errors work the same way: `strconv.Atoi` returns a `*strconv.NumError` whose `Err` is the sentinel `strconv.ErrSyntax`. One check pulls out the fields, another finds the sentinel through `NumError.Unwrap`." },
    { lines: [45, 46], text: "`errors.Unwrap` peels exactly one layer: first back to the `*NumError`, then to `ErrSyntax`. You rarely need it directly; `Is`/`As` do the walking." },
  ],
  mistakes: [
    {
      title: 'Type-asserting or comparing a wrapped error',
      wrong: `if se, ok := err.(*StatusError); ok { ... }
if err == ErrNotFound { ... }`,
      right: `if se, ok := errors.AsType[*StatusError](err); ok { ... }
if errors.Is(err, ErrNotFound) { ... }`,
      explanation: "Both forms only examine the outermost error, so they break the day any caller adds `fmt.Errorf(\"...: %w\", err)`. Nothing warns you; the branch just stops running.",
    },
    {
      title: 'Giving errors.As a target that is not an error type',
      wrong: `var code int
errors.As(err, &code)`,
      right: `if se, ok := errors.AsType[*StatusError](err); ok {
	code := se.Code
	// ...
}`,
      explanation: md(
        "`go vet` reports it, and at run time `As` panics:",
        fence(`main.go:11:14: second argument to errors.As must be a non-nil pointer to either a type that implements error, or to any interface type
panic: errors: *target must be interface or implement error`, 'text'),
        "With `errors.AsType` the same mistake is a compile error: `int does not satisfy error (missing method Error)`.",
      ),
    },
    {
      title: 'Using the wrong pointer level in the target',
      wrong: `// the chain contains a *StatusError
var se StatusError
errors.As(err, &se) // panics: StatusError doesn't implement error`,
      right: `var se *StatusError
errors.As(err, &se) // true`,
      explanation: "The target variable's type must be the type that is *in the chain*. For pointer-receiver error types that is the pointer type, so the argument becomes a pointer to a pointer. Here `StatusError` (the value) doesn't implement `error`, so vet reports it and `As` panics with the messages above. The reverse mix is worse: for a value-receiver type `T`, a `*T` target compiles and simply never matches.",
    },
    {
      title: 'An Is method that matches too much',
      wrong: `func (e *StatusError) Is(target error) bool {
	return true
}`,
      right: `func (e *StatusError) Is(target error) bool {
	return target == ErrNotFound && e.Code == 404
}`,
      explanation: "`errors.Is(err, anything)` would now be true for every target, including unrelated sentinels like `io.EOF`. An `Is` method should compare against specific targets and examine only its own error (no unwrapping).",
    },
  ],
  bestPractices: [
    "Use `errors.Is` for sentinel values and `errors.AsType` (Go 1.26+) or `errors.As` for error types; never `==` or type assertions on errors you didn't just create.",
    "Prefer `errors.AsType` in new code: compile-time checked and scoped to the `if`.",
    "Use an interface type as the target to check for behavior (`interface{ Timeout() bool }`) rather than a concrete type.",
    "Implement `Is` only to declare equivalence with specific sentinels; keep it shallow.",
    "Order checks from specific to general when several could match.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'What does this print?',
      code: `package main

import (
	"errors"
	"fmt"
	"io/fs"
)

func main() {
	pe := &fs.PathError{Op: "open", Path: "a.txt", Err: fs.ErrNotExist}
	err := fmt.Errorf("load: %w", pe)
	_, asserted := err.(*fs.PathError)
	got, ok := errors.AsType[*fs.PathError](err)
	fmt.Println(asserted, ok, got.Path)
	fmt.Println(errors.Is(err, fs.ErrNotExist), errors.Is(err, fs.ErrExist))
}`,
      answer: `false true a.txt
true false`,
      explanation: "The assertion sees only the `fmt` wrapper. `AsType` walks to the `*fs.PathError`. `PathError.Unwrap` returns `fs.ErrNotExist`, so `Is` finds it; `fs.ErrExist` is a different sentinel.",
    },
    {
      kind: 'mcq',
      prompt: 'Which statement about `errors.Is(err, target)` is true?',
      options: [
        'It compares err.Error() with target.Error()',
        'It checks every error in the tree with == and with any Is method',
        'It only looks at err and errors.Unwrap(err)',
        'It panics if target is not a sentinel',
      ],
      answer: 1,
      explanation: "It walks the whole tree (single and multi unwrapping), testing each node with `==` and, if present, its `Is(error) bool` method. Messages are never compared.",
    },
    {
      kind: 'findbug',
      prompt: 'Timeouts are never retried. Click the line with the bug.',
      code: `func shouldRetry(err error) bool {
	var te interface{ Timeout() bool }
	if errors.As(err, te) {
		return te.Timeout()
	}
	return false
}`,
      bugLines: [3],
      explanation: "`errors.As` needs a **pointer** to the target: `errors.As(err, &te)`. Passing the nil interface itself makes `As` panic (and vet reports it).",
    },
    {
      kind: 'mcq',
      prompt: 'What does `errors.AsType[*MyErr](err)` return when no `*MyErr` is in the chain?',
      options: ['(nil, false)', 'It panics', '(err, false)', 'A compile error'],
      answer: 0,
      explanation: "It returns the zero value of `E` (here a nil `*MyErr`) and `false`.",
    },
  ],
  exercises: [
    {
      id: 'l2-errors-is-as-ex1',
      title: 'Classify an error',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement `Classify(err error) string`. Errors may be wrapped any number of times. Check in this order:",
        "1. `nil` → `\"ok\"`\n2. anything matching `fs.ErrNotExist` → `\"missing\"`\n3. a `*strconv.NumError` in the chain → `\"bad number: \"` followed by its `Num` field\n4. any error with a `Timeout() bool` method that returns true → `\"timeout\"`\n5. otherwise → `\"other\"`",
      ),
      starter: `package main

import (
	"errors"
	"fmt"
	"io/fs"
	"strconv"
)

// Classify describes err for a log line.
func Classify(err error) string {
	// TODO: use errors.Is, errors.AsType and errors.As.
	_, _ = errors.Is, fs.ErrNotExist
	if err == nil {
		return "ok"
	}
	return "other"
}

func main() {
	_, err := strconv.Atoi("x1")
	fmt.Println(Classify(fmt.Errorf("parse port: %w", err)))
	fmt.Println(Classify(nil))
}`,
      solution: `package main

import (
	"errors"
	"fmt"
	"io/fs"
	"strconv"
)

// Classify describes err for a log line.
func Classify(err error) string {
	if err == nil {
		return "ok"
	}
	if errors.Is(err, fs.ErrNotExist) {
		return "missing"
	}
	if ne, ok := errors.AsType[*strconv.NumError](err); ok {
		return "bad number: " + ne.Num
	}
	var te interface{ Timeout() bool }
	if errors.As(err, &te) && te.Timeout() {
		return "timeout"
	}
	return "other"
}

func main() {
	_, err := strconv.Atoi("x1")
	fmt.Println(Classify(fmt.Errorf("parse port: %w", err)))
	fmt.Println(Classify(nil))
}`,
      hints: [
        "`errors.Is(err, fs.ErrNotExist)` covers both a bare sentinel and one inside a wrapped `*fs.PathError`.",
        "`if ne, ok := errors.AsType[*strconv.NumError](err); ok { ... ne.Num ... }`",
        "For the behavior check, declare `var te interface{ Timeout() bool }` and call `errors.As(err, &te)`, then check `te.Timeout()`.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"errors"
	"fmt"
	"io/fs"
	"strconv"
	"testing"
)

type timeoutErr struct{ t bool }

func (e timeoutErr) Error() string { return "deadline" }
func (e timeoutErr) Timeout() bool { return e.t }

func TestClassify(t *testing.T) {
	_, numErr := strconv.Atoi("12a")
	cases := []struct {
		err  error
		want string
	}{
		{nil, "ok"},
		{fs.ErrNotExist, "missing"},
		{fmt.Errorf("read config: %w", &fs.PathError{Op: "open", Path: "c", Err: fs.ErrNotExist}), "missing"},
		{fmt.Errorf("a: %w", fmt.Errorf("b: %w", numErr)), "bad number: 12a"},
		{fmt.Errorf("call: %w", timeoutErr{t: true}), "timeout"},
		{timeoutErr{t: false}, "other"},
		{errors.Join(errors.New("x"), timeoutErr{t: true}), "timeout"},
		{errors.New("boom"), "other"},
	}
	for _, c := range cases {
		if got := Classify(c.err); got != c.want {
			t.Errorf("Classify(%v) = %q, want %q", c.err, got, c.want)
		}
	}
}`,
      },
      expectedOutputDescription: '`TestClassify` passes.',
    },
    {
      id: 'l2-errors-is-as-ex2',
      title: 'Make 5xx errors count as ErrTemporary',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "Callers retry when `errors.Is(err, ErrTemporary)`. Give `*StatusError` an `Is(target error) bool` method so that a `*StatusError` with a code from 500 to 599 matches `ErrTemporary`, and nothing else matches.",
        "Don't change `ErrTemporary` or what `Fetch` returns.",
      ),
      starter: `package main

import (
	"errors"
	"fmt"
)

var ErrTemporary = errors.New("temporary failure")

type StatusError struct {
	Code int
}

func (e *StatusError) Error() string { return fmt.Sprintf("status %d", e.Code) }

// TODO: add an Is method.

func Fetch(code int) error {
	return fmt.Errorf("fetch: %w", &StatusError{Code: code})
}

func main() {
	fmt.Println(errors.Is(Fetch(503), ErrTemporary), errors.Is(Fetch(404), ErrTemporary))
}`,
      solution: `package main

import (
	"errors"
	"fmt"
)

var ErrTemporary = errors.New("temporary failure")

type StatusError struct {
	Code int
}

func (e *StatusError) Error() string { return fmt.Sprintf("status %d", e.Code) }

// Is reports 5xx statuses as ErrTemporary.
func (e *StatusError) Is(target error) bool {
	return target == ErrTemporary && e.Code >= 500 && e.Code <= 599
}

func Fetch(code int) error {
	return fmt.Errorf("fetch: %w", &StatusError{Code: code})
}

func main() {
	fmt.Println(errors.Is(Fetch(503), ErrTemporary), errors.Is(Fetch(404), ErrTemporary))
}`,
      hints: [
        "The signature is `func (e *StatusError) Is(target error) bool`.",
        "Compare the target with the sentinel by identity: `target == ErrTemporary`.",
        "Don't call `errors.Is` or unwrap inside the method; `errors.Is` already walks the chain and calls your method on the right node.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"errors"
	"io"
	"testing"
)

func TestIsTemporary(t *testing.T) {
	for _, c := range []struct {
		code int
		want bool
	}{{500, true}, {503, true}, {599, true}, {404, false}, {600, false}, {200, false}} {
		if got := errors.Is(Fetch(c.code), ErrTemporary); got != c.want {
			t.Errorf("errors.Is(Fetch(%d), ErrTemporary) = %v, want %v", c.code, got, c.want)
		}
	}
	if errors.Is(Fetch(503), io.EOF) {
		t.Errorf("a 503 must not match io.EOF")
	}
}`,
      },
      expectedOutputDescription: '`TestIsTemporary` passes.',
    },
  ],
  summary: [
    '== and type assertions only see the outermost error; they miss anything wrapped.',
    'errors.Is finds a value in the error tree (via == or an Is method); errors.As finds a type and stores it in a target pointer.',
    'errors.AsType[E] (Go 1.26) returns (E, bool), is checked at compile time and needs no pre-declared variable.',
    'Targets can be interface types, to check for behavior such as Timeout() bool.',
    'Is/As methods customize matching; they should be shallow. errors.Unwrap peels exactly one layer.',
  ],
  furtherReading: [
    { title: 'Package errors', url: 'https://pkg.go.dev/errors', kind: 'package' },
    { title: 'Package errors: AsType', url: 'https://pkg.go.dev/errors#AsType', kind: 'package' },
    { title: 'Working with Errors in Go 1.13', url: 'https://go.dev/blog/go1.13-errors', kind: 'blog' },
    { title: 'Go 1.26 release notes', url: 'https://go.dev/doc/go1.26', kind: 'official' },
  ],
  thinking: {
    model:
      'An error you receive is the outside of a nested parcel (or, with joins, a tree of them). `errors.Is` searches the whole tree for one specific value; `errors.As` searches it for the first error of a given type and hands it to you. `==` and type assertions look only at the outer wrapping.',
    questions: [
      'Am I looking for one specific value (a sentinel) or for any error of a type (to read its fields)?',
      'Could this error have been wrapped by any layer between me and where it was created?',
      'Is my `errors.As` target a pointer to the exact form returned (usually `*T`, so `**T` is passed)?',
      'Do I need behaviour (`Timeout() bool`) rather than a specific type? Then target an interface.',
    ],
    approach: [
      'Replace `err == ErrX` with `errors.Is(err, ErrX)`.',
      'Replace `err.(*T)` with `errors.As(err, &target)` where `target` is `*T`, or `t, ok := errors.AsType[*T](err)`.',
      'Order checks from most specific to most general, since one tree can match several of them.',
      'Write a custom `Is` or `As` method only when a type must match something other than itself, and keep it shallow.',
    ],
    rulesOfThumb: [
      'Use `errors.Is` and `errors.As` for every check on an error you did not create yourself in the same function.',
      'If `errors.As` never matches, check the pointer level of the target first.',
      '`errors.Unwrap` peels one layer and ignores joined errors; you rarely need it directly.',
      'An `Is` method that returns true too broadly will make unrelated checks succeed.',
    ],
    misconceptions: [
      {
        myth: '`errors.Is` compares error messages.',
        reality: 'It compares values with `==` (or a custom `Is` method) at each node of the chain. Text plays no part.',
      },
    ],
    models: ['errors-are-values', 'run-it-in-your-head'],
  },
}
