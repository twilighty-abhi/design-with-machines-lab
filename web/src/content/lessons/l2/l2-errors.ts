import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md.ts'

const traceCode = `package main

import (
	"errors"
	"fmt"
)

var ErrNotFound = errors.New("not found")

func find(id int) error {
	return fmt.Errorf("find %d: %w", id, ErrNotFound)
}

func load(id int) error {
	if err := find(id); err != nil {
		return fmt.Errorf("load: %w", err)
	}
	return nil
}

func main() {
	err := load(42)
	fmt.Println(err)
	fmt.Println(errors.Is(err, ErrNotFound))
}`

const E0 = 'errNotFound'
const W1 = 'wrapFind'
const W2 = 'wrapLoad'
const sentinel = { id: E0, label: '*errors.errorString (ErrNotFound)', fields: [{ name: 's', type: 'string', value: '"not found"' }] }
const w1 = (changed = false) => ({
  id: W1,
  label: '*fmt.wrapError',
  fields: [
    { name: 'msg', type: 'string', value: '"find 42: not found"', changed },
    { name: 'err', type: 'error', value: '0xc000014070', pointsTo: E0, changed },
  ],
})
const w2 = (changed = false) => ({
  id: W2,
  label: '*fmt.wrapError',
  fields: [
    { name: 'msg', type: 'string', value: '"load: find 42: not found"', changed },
    { name: 'err', type: 'error', value: '0xc0000160a0', pointsTo: W1, changed },
  ],
})
const globals = { func: 'package vars', vars: [{ name: 'ErrNotFound', type: 'error', value: '0xc000014070', pointsTo: E0 }] }

export const lesson: Lesson = {
  id: 'l2-errors',
  moduleId: 'l2-m23-error-handling',
  title: 'Errors are values',
  minutes: 30,
  glossary: ['error', 'sentinel-error', 'errors-is', 'errors-as', 'custom-error-type', 'multiple-return-values'],
  objectives: [
    'Explain the error interface and why Go returns errors instead of throwing exceptions',
    'Create errors with errors.New and fmt.Errorf, and wrap them with %w',
    'Inspect error chains with errors.Is and errors.As (Go 1.13) instead of ==',
    'Choose between sentinel errors and typed errors',
    'Combine errors with errors.Join (Go 1.20) and handle errors idiomatically',
  ],
  skills: ['errors', 'interfaces'],
  intro: md(
    "In Go an error is an ordinary value of the built-in interface type `error`, which has one method: `Error() string`. Functions that can fail return an `error` as their last result, and callers check it with `if err != nil`. There are no exceptions for expected failures; `panic` is reserved for programming bugs and truly unrecoverable situations.",
    "Why? Exceptions make every call a hidden potential exit. Returning errors makes the failure path visible in the code, at the exact place it is handled, and because errors are values you can store them, compare them, wrap them with context and program with them like any other data.",
  ),
  analogy: md(
    "An error is a note passed back up the chain of command. Each manager who receives it can **wrap** it in an envelope with more context (\"while loading user 42: ...\") and pass it on, keeping the original note inside. At the top, `errors.Is` opens envelopes one by one looking for a specific original note, and `errors.As` looks for a note of a particular *kind* so it can read its details.",
  ),
  visual: {
    spec: {
      kind: 'exec',
      props: {
        title: 'Building and searching an error chain',
        code: traceCode,
        steps: [
          {
            line: 8,
            note: 'At package initialization, `errors.New` allocates a `*errors.errorString`. `ErrNotFound` is a **sentinel**: one well-known value callers can test for.',
            frames: [globals],
            heap: [sentinel],
          },
          {
            line: 22,
            note: '`main` calls `load(42)`.',
            frames: [globals, { func: 'main', vars: [] }, { func: 'load', vars: [{ name: 'id', type: 'int', value: '42', changed: true }] }],
            heap: [sentinel],
          },
          {
            line: 11,
            note: '`find` wraps the sentinel with `%w`. `fmt.Errorf` returns a `*fmt.wrapError` holding the formatted message **and** a reference to the wrapped error.',
            frames: [globals, { func: 'main', vars: [] }, { func: 'load', vars: [{ name: 'id', type: 'int', value: '42' }] }, { func: 'find', vars: [{ name: 'id', type: 'int', value: '42' }] }],
            heap: [sentinel, w1(true)],
          },
          {
            line: 15,
            note: 'Back in `load`, `err` is non-nil. The interface value holds (type `*fmt.wrapError`, pointer to it).',
            frames: [globals, { func: 'main', vars: [] }, { func: 'load', vars: [
              { name: 'id', type: 'int', value: '42' },
              { name: 'err', type: 'error', value: '0xc0000160a0', pointsTo: W1, changed: true },
            ] }],
            heap: [sentinel, w1()],
          },
          {
            line: 16,
            note: '`load` adds its own context and wraps again. The chain is now load → find → ErrNotFound.',
            frames: [globals, { func: 'main', vars: [] }, { func: 'load', vars: [
              { name: 'id', type: 'int', value: '42' },
              { name: 'err', type: 'error', value: '0xc0000160a0', pointsTo: W1 },
            ] }],
            heap: [sentinel, w1(), w2(true)],
          },
          {
            line: 22,
            note: '`main` receives the outermost error.',
            frames: [globals, { func: 'main', vars: [{ name: 'err', type: 'error', value: '0xc0000160c0', pointsTo: W2, changed: true }] }],
            heap: [sentinel, w1(), w2()],
          },
          {
            line: 23,
            note: 'Printing calls `err.Error()`, which returns the outer `msg`. Each layer added its prefix: `load: find 42: not found`.',
            frames: [globals, { func: 'main', vars: [{ name: 'err', type: 'error', value: '0xc0000160c0', pointsTo: W2 }] }],
            heap: [sentinel, w1(), w2()],
            output: 'load: find 42: not found\n',
          },
          {
            line: 24,
            note: '`errors.Is` compares each error in the chain with `ErrNotFound` (using `==`, or an `Is` method if present), calling `Unwrap` to step inward: wrapLoad ≠, wrapFind ≠, errorString **=** → `true`. A plain `err == ErrNotFound` would have stopped at the first layer: false.',
            frames: [globals, { func: 'main', vars: [{ name: 'err', type: 'error', value: '0xc0000160c0', pointsTo: W2 }] }],
            heap: [sentinel, w1(), w2()],
            output: 'load: find 42: not found\ntrue\n',
          },
        ],
      },
    },
    caption: md(
      "Each `fmt.Errorf(\"...: %w\", err)` adds a layer that points to the error inside it; `errors.Is` follows those pointers. `*fmt.wrapError` and `*errors.errorString` are the real (unexported) standard-library types behind these values, an implementation detail you never use directly. The \"package vars\" box stands for package-level variables, which live outside any function frame. Addresses are illustrative.",
    ),
  },
  internals: md(
    "### Spec / standard library guarantees",
    "- `error` is a predeclared interface: `type error interface { Error() string }`. Any type with that method is an error. A nil `error` means success.\n- `errors.New(text)` returns a distinct error value each call; two `errors.New(\"x\")` are **not** equal. That's what makes package-level sentinels comparable by identity.\n- `fmt.Errorf` with a `%w` verb returns an error with an `Unwrap() error` method returning the operand (Go 1.13). With several `%w` verbs (Go 1.20) it returns one with `Unwrap() []error`.\n- `errors.Is(err, target)` reports whether any error in the chain equals `target` (or has an `Is(error) bool` method that says so). `errors.As(err, &target)` finds the first error in the chain assignable to `target`'s type and stores it. Both since Go 1.13. `errors.AsType[E](err)` (Go 1.26) is a generic variant returning `(E, bool)`.\n- `errors.Join(errs...)` (Go 1.20) combines errors; nil arguments are discarded, and its `Error()` joins the messages with newlines. `Is`/`As` search every branch.",
    "### Implementation detail",
    "`errors.New` returns `&errorString{s}`; `fmt.Errorf` with one `%w` returns `*fmt.wrapError{msg, err}`, with several `*fmt.wrapErrors{msg, errs}`, and without `%w` an `errors.New`-style value. The message is formatted once, eagerly. `errors.Is`/`As` walk the tree depth-first. You only ever rely on the `Unwrap` contract, never on these types.",
  ),
  deepDive: md(
    "### Sentinel vs typed errors",
    "- **Sentinel** (`var ErrNotFound = errors.New(\"not found\")`, like `io.EOF`, `sql.ErrNoRows`): callers only need to know *which* condition happened. Check with `errors.Is`.\n- **Typed** (`type ValidationError struct{ Field string }` with an `Error` method): callers need *details*. Check with `errors.As`.\n- **Opaque** (just return `fmt.Errorf(\"...: %w\", err)` or `%v`): callers only need to know it failed. Every exported sentinel or type becomes part of your API, so export them deliberately.",
    "### `%w` or `%v`?",
    "`%w` makes the inner error part of your API: callers can now depend on it. Use `%v` when the cause is an implementation detail you may change (say, which database driver failed).",
    "### Handling style",
    fence(`data, err := os.ReadFile(path)
if err != nil {
	return fmt.Errorf("read config %s: %w", path, err)
}
// happy path continues unindented`),
    "Handle each error once: either log it or return it (wrapped), not both. Add context that the caller doesn't already have, in lower case and without trailing punctuation, since messages get chained.",
    "### Go 1.27 vet check",
    "Go 1.27's `printf` vet analyzer now reports `fmt.Errorf(\"...: %w\", p)` where `p` is a `*E` but `E` itself implements `error`; wrapping a pointer like that makes `errors.Is`/`As` on the value type fail.",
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

type ValidationError struct {
	Field string
}

func (e *ValidationError) Error() string {
	return "invalid " + e.Field
}

func findUser(id string) (string, error) {
	n, err := strconv.Atoi(id)
	if err != nil {
		return "", &ValidationError{Field: "id"}
	}
	if n != 1 {
		return "", fmt.Errorf("find user %d: %w", n, ErrNotFound)
	}
	return "gopher", nil
}

func main() {
	name, err := findUser("1")
	fmt.Println(name, err)

	_, err = findUser("42")
	fmt.Println(err)
	fmt.Println(err == ErrNotFound, errors.Is(err, ErrNotFound))
	fmt.Println(errors.Unwrap(err) == ErrNotFound)

	_, err = findUser("abc")
	var ve *ValidationError
	if errors.As(err, &ve) {
		fmt.Println("bad field:", ve.Field)
	}

	joined := errors.Join(ErrNotFound, err)
	fmt.Println(errors.Is(joined, ErrNotFound), errors.As(joined, &ve))
	fmt.Println(joined)
}`,
    expectedOutput: `gopher <nil>
find user 42: not found
false true
true
bad field: id
true true
not found
invalid id`,
  },
  walkthrough: [
    { lines: [9, 17], text: "Two error styles: a **sentinel** value `ErrNotFound`, and a **typed** error `*ValidationError` that carries a field name. The pointer receiver means `*ValidationError` is the type that implements `error`." },
    { lines: [19, 28], text: "`findUser` returns `(result, error)`. Success returns a literal `nil` error. Failures return a typed error, or wrap the sentinel with context using `%w`." },
    { lines: [31, 32], text: "On success `err` is nil; `fmt` prints a nil error as `<nil>`." },
    { lines: [34, 37], text: "The wrapped error's message includes the context. `==` fails because `err` is the wrapper, but `errors.Is` unwraps and finds the sentinel. `errors.Unwrap` peels exactly one layer." },
    { lines: [39, 43], text: "`errors.As` takes a **pointer to** a variable of the target type (`**ValidationError` here), finds a matching error in the chain and fills `ve`, giving access to its fields." },
    { lines: [45, 47], text: "`errors.Join` (Go 1.20) bundles several errors. `Is` and `As` search all of them; printing shows one message per line." },
  ],
  mistakes: [
    {
      title: 'Wrapping with %v and then testing with errors.Is',
      wrong: `err := fmt.Errorf("load user: %v", ErrNotFound)
fmt.Println(errors.Is(err, ErrNotFound)) // false`,
      right: `err := fmt.Errorf("load user: %w", ErrNotFound)
fmt.Println(errors.Is(err, ErrNotFound)) // true`,
      explanation: "`%v` only formats the message; the result has no `Unwrap` method, so the chain is broken. Nothing warns you: the message still reads `load user: not found`, but `errors.Is` returns `false`. Use `%w` when callers should be able to detect the cause.",
    },
    {
      title: 'Comparing a possibly wrapped error with ==',
      wrong: `if err == io.EOF { // misses fmt.Errorf("...: %w", io.EOF)
	break
}`,
      right: `if errors.Is(err, io.EOF) {
	break
}`,
      explanation: "`==` compares only the outermost error. As soon as anyone in the call chain adds context, the check silently stops matching. `errors.Is` works for both wrapped and unwrapped errors. (Some APIs, such as `io.Reader.Read`, promise to return `io.EOF` itself, unwrapped, but `errors.Is` is never wrong.)",
    },
    {
      title: 'Passing a nil pointer (or a non-pointer) to errors.As',
      wrong: `var target *MyErr
errors.As(err, target)`,
      right: `var target *MyErr
errors.As(err, &target)`,
      explanation: md(
        "`errors.As` needs a pointer to the variable it should fill. `go vet` reports it when `MyErr`'s `Error` method has a pointer receiver (the usual case; with a value receiver `*MyErr` is itself a valid target type, so vet stays silent), and at run time it always panics because the pointer is nil:",
        fence(`main.go:15:14: second argument to errors.As must be a non-nil pointer to either a type that implements error, or to any interface type
panic: errors: target must be a non-nil pointer`, 'text'),
      ),
    },
    {
      title: 'Wrapping a pointer to an error type with value methods (new vet check in Go 1.27)',
      wrong: `type MyErr struct{ Code int }

func (e MyErr) Error() string { return fmt.Sprint("code ", e.Code) }

err := fmt.Errorf("op: %w", &MyErr{Code: 5})
var target MyErr
errors.As(err, &target) // false`,
      right: `err := fmt.Errorf("op: %w", MyErr{Code: 5})
var target MyErr
errors.As(err, &target) // true`,
      explanation: md(
        "`MyErr` implements `error` with a value receiver, but the chain contains a `*MyErr`, so searches for `MyErr` fail. Go 1.27's vet flags it:",
        fence(`main.go:14:25: %w wants operand of error type MyErr, not pointer type *MyErr (defeats errors.Is)`, 'text'),
        "Wrap values of the type that actually implements `error`, and use one receiver kind per error type.",
      ),
    },
  ],
  bestPractices: [
    "Check errors immediately with `if err != nil { return ..., fmt.Errorf(\"context: %w\", err) }`; keep the happy path unindented.",
    "Use `errors.Is` for sentinels and `errors.As` (or `errors.AsType`, Go 1.26) for typed errors; never `==` or string matching on `err.Error()`.",
    "Add context the caller lacks (operation, key, file); write messages in lower case without trailing punctuation.",
    "Handle an error once: log it *or* return it, not both.",
    "Export sentinels and error types only when callers genuinely need to branch on them; they become API.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: '`%w` vs `%v`, and errors.Join. What is printed?',
      code: `package main

import (
	"errors"
	"fmt"
)

var ErrA = errors.New("a")

func main() {
	e1 := fmt.Errorf("x: %w", ErrA)
	e2 := fmt.Errorf("y: %v", ErrA)
	e3 := errors.Join(e2, e1)
	fmt.Println(errors.Is(e1, ErrA), errors.Is(e2, ErrA), errors.Is(e3, ErrA))
	fmt.Println(e1 == ErrA, errors.Unwrap(e1) == ErrA)
}`,
      answer: `true false true
false true`,
      explanation: "`e1` wraps `ErrA` (`%w`), `e2` only copies its text (`%v`). `e3` joins both and `Is` searches every branch, finding `ErrA` via `e1`. `e1` itself is the wrapper, so `==` is false, but one `Unwrap` reaches `ErrA`.",
    },
    {
      kind: 'mcq',
      prompt: 'Callers need to know *which field* failed validation and the offending value. What should your package expose?',
      options: [
        'A sentinel: var ErrValidation = errors.New("validation failed")',
        'A typed error, e.g. *ValidationError{Field, Value}, checked with errors.As',
        'A descriptive message, parsed by callers with strings.Contains',
        'A panic with a struct value, recovered by callers',
      ],
      answer: 1,
      explanation: "When callers need data from the error, use a type and let them extract it with `errors.As`. Sentinels answer only \"which condition\"; string matching is brittle; panics are not for expected failures.",
    },
    {
      kind: 'findbug',
      prompt: 'A read failure is silently ignored here. Click the line where an error check is missing.',
      code: `func loadConfig(path string) (*Config, error) {
	data, err := os.ReadFile(path)
	cfg, err := parse(data)
	if err != nil {
		return nil, fmt.Errorf("load config: %w", err)
	}
	return cfg, nil
}`,
      bugLines: [2, 3],
      explanation: "`err` from `os.ReadFile` is overwritten by `parse` before anyone looks at it (`:=` is legal because `cfg` is new). Check it right after line 2: `if err != nil { return nil, fmt.Errorf(\"read %s: %w\", path, err) }`.",
    },
    {
      kind: 'mcq',
      prompt: 'What is the difference between `errors.Is(err, target)` and `errors.As(err, &target)`?',
      options: [
        'Is matches a specific error value in the chain; As finds an error of a given type and assigns it',
        'Is only checks the outermost error; As checks the whole chain',
        'They are aliases kept for compatibility',
        'Is works on sentinels created by fmt.Errorf; As works on errors.New',
      ],
      answer: 0,
      explanation: "Both walk the whole chain. `Is` answers \"is this particular value (or equivalent) in there?\"; `As` answers \"is there an error of this type, and give it to me\".",
    },
  ],
  exercises: [
    {
      id: 'l2-errors-ex1',
      title: 'Parse an age with good errors',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement `ParseAge(s string) (int, error)` using the sentinel `ErrInvalidAge`:",
        "- valid integers from 0 to 150 inclusive → `(age, nil)`\n- not an integer → an error whose message is exactly `parse age \"abc\": invalid age` (use `%q` for the input)\n- an integer outside 0..150 → `age 200 out of range: invalid age`",
        "In both failure cases `errors.Is(err, ErrInvalidAge)` must be true, so wrap the sentinel with `%w`.",
      ),
      starter: `package main

import (
	"errors"
	"fmt"
	"strconv"
)

var ErrInvalidAge = errors.New("invalid age")

// ParseAge parses a human age between 0 and 150.
func ParseAge(s string) (int, error) {
	// TODO: use strconv.Atoi, then check the range.
	_ = strconv.Atoi
	return 0, nil
}

func main() {
	for _, in := range []string{"42", "abc", "200"} {
		age, err := ParseAge(in)
		fmt.Println(age, err, errors.Is(err, ErrInvalidAge))
	}
}`,
      solution: `package main

import (
	"errors"
	"fmt"
	"strconv"
)

var ErrInvalidAge = errors.New("invalid age")

// ParseAge parses a human age between 0 and 150.
func ParseAge(s string) (int, error) {
	n, err := strconv.Atoi(s)
	if err != nil {
		return 0, fmt.Errorf("parse age %q: %w", s, ErrInvalidAge)
	}
	if n < 0 || n > 150 {
		return 0, fmt.Errorf("age %d out of range: %w", n, ErrInvalidAge)
	}
	return n, nil
}

func main() {
	for _, in := range []string{"42", "abc", "200"} {
		age, err := ParseAge(in)
		fmt.Println(age, err, errors.Is(err, ErrInvalidAge))
	}
}`,
      hints: [
        "`n, err := strconv.Atoi(s)`; if `err != nil` the input wasn't an integer.",
        "`fmt.Errorf(\"parse age %q: %w\", s, ErrInvalidAge)` produces the exact message and keeps the sentinel in the chain.",
        "Check the range second, and return `n, nil` only when both checks pass.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"errors"
	"testing"
)

func TestParseAge(t *testing.T) {
	for _, ok := range []struct {
		in   string
		want int
	}{{"0", 0}, {"42", 42}, {"150", 150}} {
		got, err := ParseAge(ok.in)
		if err != nil || got != ok.want {
			t.Errorf("ParseAge(%q) = %d, %v; want %d, nil", ok.in, got, err, ok.want)
		}
	}
	for _, bad := range []struct{ in, msg string }{
		{"abc", "parse age \\"abc\\": invalid age"},
		{"", "parse age \\"\\": invalid age"},
		{"200", "age 200 out of range: invalid age"},
		{"-1", "age -1 out of range: invalid age"},
	} {
		_, err := ParseAge(bad.in)
		if err == nil {
			t.Errorf("ParseAge(%q) returned nil error", bad.in)
			continue
		}
		if err.Error() != bad.msg {
			t.Errorf("ParseAge(%q) error = %q, want %q", bad.in, err.Error(), bad.msg)
		}
		if !errors.Is(err, ErrInvalidAge) {
			t.Errorf("ParseAge(%q): errors.Is(err, ErrInvalidAge) = false", bad.in)
		}
	}
}`,
      },
      expectedOutputDescription: '`TestParseAge` passes.',
    },
  ],
  summary: [
    'error is a one-method interface; failures are returned as values and checked with if err != nil.',
    'fmt.Errorf with %w wraps an error, building a chain; %v only copies the text.',
    'errors.Is finds a specific value in the chain, errors.As finds a type (both Go 1.13); never use == on possibly wrapped errors.',
    'Sentinels say which condition happened; typed errors carry details.',
    'errors.Join (Go 1.20) combines several errors; Is/As search all of them.',
  ],
  furtherReading: [
    { title: 'Working with Errors in Go 1.13', url: 'https://go.dev/blog/go1.13-errors', kind: 'blog' },
    { title: 'Errors are values', url: 'https://go.dev/blog/errors-are-values', kind: 'blog' },
    { title: 'Package errors', url: 'https://pkg.go.dev/errors', kind: 'package' },
    { title: 'Language spec: Errors', url: 'https://go.dev/ref/spec#Errors', kind: 'spec' },
    { title: 'Go Code Review Comments: Error strings', url: 'https://go.dev/wiki/CodeReviewComments#error-strings', kind: 'official' },
  ],
  thinking: {
    model: 'An error is a value that travels back up the call stack, gaining context at each layer like labels on a parcel. The caller decides what to do by inspecting the chain (which condition? which type?) rather than by matching the message text.',
    questions: [
      'Can the caller do something different for this failure, or only report it?',
      'Does the caller need to detect this case (sentinel), get details (typed error), or just read a message?',
      'Am I adding useful context when I return it upward?',
      'Should this error be wrapped (`%w`, part of my API) or flattened (`%v`, an implementation detail)?',
      'Am I handling this error exactly once: log or return, not both?',
    ],
    approach: [
      'At the failure point, return an error that says what failed with which input.',
      'At each layer above, wrap with `fmt.Errorf("doing X: %w", err)` only if it adds context.',
      'Where behaviour branches, use `errors.Is` for conditions and `errors.As` for typed details.',
      'At the top (handler, main), handle it once: log it, map it to a status code, or exit.',
    ],
    rulesOfThumb: [
      'Never compare a possibly wrapped error with `==`; use `errors.Is`.',
      'Wrapping with `%w` makes the inner error part of your API; use `%v` when callers should not depend on it.',
      'Log or return an error, not both, or it shows up many times in the logs.',
      'Error strings are lowercase with no trailing punctuation because they get concatenated.',
    ],
    misconceptions: [
      {
        myth: 'Go error handling is just exceptions done by hand.',
        reality: 'Errors are ordinary values: you can store, wrap, join and inspect them, and every failure path is visible in the code.',
      },
    ],
    models: ['errors-are-values', 'boundaries-and-contracts'],
  },
}
