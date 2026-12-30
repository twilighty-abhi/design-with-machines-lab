import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md.ts'

const traceCode = `package main

import "fmt"

type ValidationError struct {
	Field string
}

func (e *ValidationError) Error() string {
	return "invalid " + e.Field
}

func validate(name string) error {
	var verr *ValidationError
	if name == "" {
		verr = &ValidationError{Field: "name"}
	}
	return verr
}

func main() {
	err := validate("ana")
	fmt.Println(err == nil)
	fmt.Printf("%T\\n", err)
}`

const nameArg = { name: 'name', type: 'string', value: '"ana"' }

export const lesson: Lesson = {
  id: 'l2-error-types',
  moduleId: 'l2-m24-custom-errors',
  title: 'Custom error types',
  minutes: 14,
  glossary: ['custom-error-type', 'errors-as', 'nil-interface', 'pointer-receiver', 'error'],
  objectives: [
    'Define struct types that implement error and carry structured fields',
    'Implement Unwrap so a custom error participates in error chains',
    'Choose a receiver kind for Error() and return the matching type consistently',
    'Avoid the typed-nil trap when returning custom errors as error',
    'Check for behavior with an interface target in errors.As',
  ],
  skills: ['errors', 'interfaces'],
  intro: md(
    "Any type with an `Error() string` method is an `error`. When callers need more than \"which condition\" (the status code, the field that failed, the query that timed out) you define your own **error type**: usually a struct whose fields hold that data, with an `Error` method that renders them as text.",
    "Callers get the data back with `errors.As` (or `errors.AsType` since Go 1.26), which finds the first error of your type anywhere in the chain. Standard-library examples: `*fs.PathError` (Op, Path, Err), `*strconv.NumError` (Func, Num, Err), `*net.OpError`, `*json.SyntaxError` (Offset).",
    "A custom error often wraps a lower-level cause, like `PathError` wraps a system error. Giving the type an `Unwrap() error` method makes that cause visible to `errors.Is` and `errors.As`, so one value can carry both your structured context and the original reason.",
  ),
  analogy: md(
    "A sentinel is a coloured warning light: it tells you *which* problem. An error type is the printed diagnostic ticket from the mechanic: a category, plus the part number, the reading and the original fault code stapled behind it. You can read the summary line (`Error()`), pull out specific fields (`errors.As`), or look at the stapled original (`Unwrap`).",
  ),
  visual: {
    spec: {
      kind: 'exec',
      props: {
        title: 'The typed-nil trap with custom error types',
        code: traceCode,
        steps: [
          {
            line: 22,
            note: '`main` calls `validate("ana")`, a valid name.',
            frames: [{ func: 'main', vars: [] }, { func: 'validate', vars: [nameArg] }],
          },
          {
            line: 14,
            note: '`verr` is a `*ValidationError` pointer, zero value `nil`.',
            frames: [{ func: 'main', vars: [] }, { func: 'validate', vars: [nameArg, { name: 'verr', type: '*ValidationError', value: 'nil', changed: true }] }],
          },
          {
            line: 15,
            note: 'The name is not empty, so `verr` stays `nil`.',
            frames: [{ func: 'main', vars: [] }, { func: 'validate', vars: [nameArg, { name: 'verr', type: '*ValidationError', value: 'nil' }] }],
          },
          {
            line: 18,
            note: '`return verr` converts the pointer to the result type `error`. The interface gets dynamic type **`*ValidationError`** and dynamic value `nil`.',
            frames: [{ func: 'main', vars: [] }, { func: 'validate', vars: [nameArg, { name: 'verr', type: '*ValidationError', value: 'nil' }] }],
          },
          {
            line: 22,
            note: '`err` is an `error` holding (type `*ValidationError`, value nil). It has a dynamic type, so it is **not** a nil interface.',
            frames: [{ func: 'main', vars: [{ name: 'err', type: 'error', value: '(*ValidationError) nil', changed: true }] }],
          },
          {
            line: 23,
            note: '`err == nil` compares against an interface with **no** type: `false`. Callers will treat success as failure, and calling `err.Error()` directly would dereference the nil pointer and panic.',
            frames: [{ func: 'main', vars: [{ name: 'err', type: 'error', value: '(*ValidationError) nil' }] }],
            output: 'false\n',
          },
          {
            line: 24,
            note: '`%T` shows the dynamic type that is hiding inside. The fix: return a literal `nil` on success, never a nil pointer variable.',
            frames: [{ func: 'main', vars: [{ name: 'err', type: 'error', value: '(*ValidationError) nil' }] }],
            output: 'false\n*main.ValidationError\n',
          },
        ],
      },
    },
    caption: md(
      "An interface is nil only when both its type and its value are unset. Returning a typed pointer variable sets the type even when the pointer is nil. This bites most often with custom error types, because they're usually pointers.",
    ),
  },
  internals: md(
    "### Spec / standard library guarantees",
    "- A type implements `error` if its method set contains `Error() string`. With a pointer receiver only `*T` implements it; with a value receiver both `T` and `*T` do.\n- An interface value equals `nil` only if it has no dynamic type. Converting a nil `*T` to `error` yields a non-nil interface.\n- `errors.Is` and `errors.As` follow an `Unwrap() error` (or `Unwrap() []error`) method if your type has one. Without it, the chain stops at your error.\n- `errors.As(err, &target)` matches if the error is **assignable** to `target`'s type. If `target` is a pointer to an **interface** type, any error that implements that interface matches.\n- A type may also define `Is(error) bool` or `As(any) bool` to customize matching (covered in the next lesson).",
    "### Implementation detail",
    "Returning `&QueryError{...}` as an `error` usually heap-allocates the struct (it escapes through the interface), which is fine on the failure path. Value-receiver error types stored in an interface are copied into it, which may also allocate. The `Error()` string is built on every call; keep it cheap and side-effect free.",
  ),
  deepDive: md(
    "### Pointer or value receiver?",
    "Most error types use a **pointer receiver** and are returned as `&T{...}`, like `*fs.PathError`. Callers then use `var e *T; errors.As(err, &e)`. Value receivers suit small immutable types (`StatusError{Code}`), and callers use `var e T`. Either works; what breaks things is mixing: returning `&T{}` when `Error` is on `T` means `errors.As(err, &valueOfT)` no longer matches. Go 1.27's vet now reports `fmt.Errorf(\"%w\", p)` where `p` is `*E` but `E` implements `error`, for exactly this reason.",
    "### Behavior, not identity",
    "Instead of exporting your type, you can let callers check for a behavior through an interface target:",
    fence(`var temp interface{ Temporary() bool }
if errors.As(err, &temp) && temp.Temporary() {
	// retry
}`),
    "This decouples callers from your concrete type. The example uses it.",
    "### A struct for the whole family",
    "Rather than one type per failure, many packages use one type with a kind field, like `*fs.PathError{Op, Path, Err}` or `*strconv.NumError{Func, Num, Err}` whose `Err` is one of the sentinels `ErrRange` / `ErrSyntax`. The type carries the context; the wrapped sentinel says which condition.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"errors"
	"fmt"
)

var ErrTimeout = errors.New("timeout")

type QueryError struct {
	Query string
	Err   error
}

func (e *QueryError) Error() string {
	return fmt.Sprintf("query %q: %v", e.Query, e.Err)
}

func (e *QueryError) Unwrap() error { return e.Err }

type StatusError struct {
	Code int
}

func (e StatusError) Error() string   { return fmt.Sprintf("status %d", e.Code) }
func (e StatusError) Temporary() bool { return e.Code >= 500 }

func run(q string) error {
	return &QueryError{Query: q, Err: ErrTimeout}
}

func main() {
	err := run("SELECT 1")
	fmt.Println(err)

	var qe *QueryError
	if errors.As(err, &qe) {
		fmt.Println("query was", qe.Query)
	}
	fmt.Println(errors.Is(err, ErrTimeout))

	err = fmt.Errorf("fetch: %w", StatusError{Code: 503})
	var se StatusError
	if errors.As(err, &se) {
		fmt.Println(se.Code)
	}

	var temp interface{ Temporary() bool }
	if errors.As(err, &temp) {
		fmt.Println("temporary:", temp.Temporary())
	}
}`,
    expectedOutput: `query "SELECT 1": timeout
query was SELECT 1
true
503
temporary: true`,
  },
  walkthrough: [
    { lines: [10, 19], text: "`QueryError` carries the query and the underlying cause. `Error` renders both; `Unwrap` exposes the cause. Both methods use a pointer receiver, so `*QueryError` is the error type." },
    { lines: [21, 26], text: "`StatusError` is small and immutable, so it uses value receivers: `StatusError` itself is the error type. It also offers a `Temporary` behavior." },
    { lines: [28, 30], text: "Return the pointer, `&QueryError{...}`, matching the receiver kind." },
    { lines: [32, 39], text: "`errors.As` with a `*QueryError` target finds the error and fills `qe`, giving typed access to `Query`." },
    { lines: [40, 40], text: "Because of `Unwrap`, the sentinel inside is reachable: `errors.Is` reports `true`." },
    { lines: [42, 46], text: "A value-receiver type is wrapped as a value and extracted into a `StatusError` variable." },
    { lines: [48, 51], text: "An **interface** target: `errors.As` finds the first error in the chain that has a `Temporary() bool` method. The caller never names `StatusError`." },
  ],
  mistakes: [
    {
      title: 'Returning a nil pointer as an error (typed nil)',
      wrong: `func validate(name string) error {
	var verr *ValidationError
	if name == "" {
		verr = &ValidationError{Field: "name"}
	}
	return verr
}`,
      right: `func validate(name string) error {
	if name == "" {
		return &ValidationError{Field: "name"}
	}
	return nil
}`,
      explanation: "As the trace shows, `validate(\"ana\") == nil` is `false`. Declare result variables as `error`, not as your concrete type, and return a literal `nil` for success. This is the [Go FAQ's nil-error entry](https://go.dev/doc/faq#nil_error).",
    },
    {
      title: 'Returning a value when Error has a pointer receiver',
      wrong: `type MyErr struct{ Code int }

func (e *MyErr) Error() string { return fmt.Sprint("code ", e.Code) }

func f() error { return MyErr{Code: 1} }`,
      right: `func f() error { return &MyErr{Code: 1} }`,
      explanation: md(
        "Only `*MyErr` has `Error` in its method set:",
        fence(`./main.go:9:25: cannot use MyErr{…} (value of struct type MyErr) as error value in return statement: MyErr does not implement error (method Error has pointer receiver)`, 'text'),
        "The opposite mix (value receiver, but you return `&MyErr{}`) compiles, and then `errors.As(err, &myErrValue)` silently fails. Pick one receiver kind per type and always return that form.",
      ),
    },
    {
      title: 'Formatting the receiver inside its own Error method',
      wrong: `func (e *MyErr) Error() string {
	return fmt.Sprintf("myerr: %v", e)
}`,
      right: `func (e *MyErr) Error() string {
	return fmt.Sprintf("myerr: code %d", e.Code)
}`,
      explanation: md(
        "`%v` on an error calls `Error()`, which calls `Sprintf`, which calls `Error()`... `go vet` catches it:",
        fence(`main.go:7:61: fmt.Sprintf format %v with arg e causes recursive (*command-line-arguments.MyErr).Error method call`, 'text'),
        "and at run time the program dies with `fatal error: stack overflow`. Format the fields, not the receiver.",
      ),
    },
    {
      title: 'Storing a cause without an Unwrap method',
      wrong: `type QueryError struct {
	Query string
	Err   error
}

func (e *QueryError) Error() string { return e.Query + ": " + e.Err.Error() }

errors.Is(&QueryError{"q", ErrTimeout}, ErrTimeout) // false`,
      right: `func (e *QueryError) Unwrap() error { return e.Err }`,
      explanation: "The cause is in a field, but `errors.Is` and `errors.As` only know to look inside through `Unwrap`. Add it whenever your type wraps another error and callers should see the cause.",
    },
  ],
  bestPractices: [
    "Use an error type when callers need data from the failure; otherwise prefer a sentinel or an opaque wrapped error.",
    "Name error types `XxxError` (`PathError`, `NumError`) and put the cause in an `Err error` field with an `Unwrap` method.",
    "Use pointer receivers and return `&XxxError{...}` unless the type is tiny and immutable; never mix the two.",
    "Return a literal `nil` on success and declare error variables as `error`, never as `*XxxError`.",
    "Consider exposing behavior through small interfaces (`Temporary() bool`, `Timeout() bool`) instead of making callers depend on your type.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'What does this print?',
      code: `package main

import (
	"errors"
	"fmt"
)

type NotFoundError struct{ Key string }

func (e *NotFoundError) Error() string { return "not found: " + e.Key }

func lookup(k string) error {
	var nf *NotFoundError
	if k == "" {
		nf = &NotFoundError{Key: "<empty>"}
	}
	return nf
}

func main() {
	err := lookup("x")
	fmt.Println(err == nil)
	var target *NotFoundError
	fmt.Println(errors.As(err, &target), target == nil)
}`,
      answer: `false
true true`,
      explanation: "The typed nil: `err` holds (`*NotFoundError`, nil), so it's not nil. `errors.As` happily matches that dynamic type and assigns the nil pointer to `target`. Return a literal `nil` to avoid this.",
    },
    {
      kind: 'mcq',
      prompt: '`func (e StatusError) Error() string` uses a value receiver. Which errors.As call matches `fmt.Errorf("x: %w", StatusError{404})`?',
      options: [
        'var t *StatusError; errors.As(err, &t)',
        'var t StatusError; errors.As(err, &t)',
        'var t StatusError; errors.As(err, t)',
        'None: value-receiver types cannot be used with errors.As',
      ],
      answer: 1,
      explanation: "The chain contains a `StatusError` value, so the target variable must be a `StatusError` and you pass its address. A `*StatusError` target doesn't match a value, and passing `t` itself (not a pointer) panics.",
    },
    {
      kind: 'findbug',
      prompt: 'errors.Is(err, io.ErrUnexpectedEOF) is always false for errors from this package. Click the declaration that is incomplete.',
      code: `type ParseError struct {
	Line int
	Err  error
}

func (e *ParseError) Error() string {
	return fmt.Sprintf("line %d: %v", e.Line, e.Err)
}

func parse(r io.Reader) error {
	// ...
	return &ParseError{Line: 3, Err: io.ErrUnexpectedEOF}
}`,
      bugLines: [1, 2, 3, 4, 6, 7, 8],
      explanation: "`ParseError` stores a cause but has no `Unwrap() error` method, so the chain ends at it. Add `func (e *ParseError) Unwrap() error { return e.Err }` after `Error`.",
    },
  ],
  exercises: [
    {
      id: 'l2-error-types-ex1',
      title: 'An HTTP error type',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Complete `*HTTPError`:",
        "- `Error()` returns `GET <URL>: status <Code>`, e.g. `GET /users: status 404`\n- `Unwrap()` returns `Err`",
        "Then implement `Check(url string, code int) error`: for codes below 400 return `nil`; for 404 return an `*HTTPError` whose `Err` is `ErrNotFound`; for any other code ≥ 400 one whose `Err` is `ErrServer`.",
      ),
      starter: `package main

import (
	"errors"
	"fmt"
)

var (
	ErrNotFound = errors.New("not found")
	ErrServer   = errors.New("server error")
)

type HTTPError struct {
	URL  string
	Code int
	Err  error
}

func (e *HTTPError) Error() string {
	// TODO
	return ""
}

// TODO: Unwrap

// Check turns a status code into an error.
func Check(url string, code int) error {
	// TODO
	return nil
}

func main() {
	err := Check("/users", 404)
	fmt.Println(err, errors.Is(err, ErrNotFound))
	fmt.Println(Check("/", 200))
}`,
      solution: `package main

import (
	"errors"
	"fmt"
)

var (
	ErrNotFound = errors.New("not found")
	ErrServer   = errors.New("server error")
)

type HTTPError struct {
	URL  string
	Code int
	Err  error
}

func (e *HTTPError) Error() string {
	return fmt.Sprintf("GET %s: status %d", e.URL, e.Code)
}

func (e *HTTPError) Unwrap() error { return e.Err }

// Check turns a status code into an error.
func Check(url string, code int) error {
	switch {
	case code < 400:
		return nil
	case code == 404:
		return &HTTPError{URL: url, Code: code, Err: ErrNotFound}
	default:
		return &HTTPError{URL: url, Code: code, Err: ErrServer}
	}
}

func main() {
	err := Check("/users", 404)
	fmt.Println(err, errors.Is(err, ErrNotFound))
	fmt.Println(Check("/", 200))
}`,
      hints: [
        "`fmt.Sprintf(\"GET %s: status %d\", e.URL, e.Code)` builds the message from the fields (don't format `e` itself).",
        "`func (e *HTTPError) Unwrap() error { return e.Err }` lets `errors.Is` reach the sentinel.",
        "Return `&HTTPError{...}` for failures and a literal `nil` for success.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"errors"
	"testing"
)

func TestCheck(t *testing.T) {
	if err := Check("/", 200); err != nil {
		t.Fatalf("Check(200) = %v (%T), want nil", err, err)
	}
	if err := Check("/", 399); err != nil {
		t.Fatalf("Check(399) = %v, want nil", err)
	}
	err := Check("/users", 404)
	if err == nil || err.Error() != "GET /users: status 404" {
		t.Fatalf("Check(404) = %v", err)
	}
	var he *HTTPError
	if !errors.As(err, &he) || he.Code != 404 || he.URL != "/users" {
		t.Errorf("errors.As(*HTTPError) failed or wrong fields: %+v", he)
	}
	if !errors.Is(err, ErrNotFound) || errors.Is(err, ErrServer) {
		t.Errorf("404 should wrap ErrNotFound only")
	}
	err = Check("/pay", 503)
	if !errors.Is(err, ErrServer) || err.Error() != "GET /pay: status 503" {
		t.Errorf("Check(503) = %v; want GET /pay: status 503 wrapping ErrServer", err)
	}
}`,
      },
      expectedOutputDescription: '`TestCheck` passes.',
    },
    {
      id: 'l2-error-types-ex2',
      title: 'The error that is never nil',
      kind: 'debug',
      difficulty: 'easy',
      prompt: md(
        "`checkAge` is supposed to return `nil` for valid ages, but the program reports every age as invalid. Fix `checkAge` without changing `AgeError` or `main`.",
        "Expected output:",
        fence(`30 ok
-1 age -1 out of range`, 'text'),
      ),
      starter: `package main

import "fmt"

type AgeError struct {
	Age int
}

func (e *AgeError) Error() string {
	return fmt.Sprintf("age %d out of range", e.Age)
}

func checkAge(age int) error {
	var aerr *AgeError
	if age < 0 || age > 150 {
		aerr = &AgeError{Age: age}
	}
	return aerr
}

func main() {
	for _, a := range []int{30, -1} {
		if err := checkAge(a); err != nil {
			fmt.Println(a, err)
		} else {
			fmt.Println(a, "ok")
		}
	}
}`,
      solution: `package main

import "fmt"

type AgeError struct {
	Age int
}

func (e *AgeError) Error() string {
	return fmt.Sprintf("age %d out of range", e.Age)
}

func checkAge(age int) error {
	if age < 0 || age > 150 {
		return &AgeError{Age: age}
	}
	return nil
}

func main() {
	for _, a := range []int{30, -1} {
		if err := checkAge(a); err != nil {
			fmt.Println(a, err)
		} else {
			fmt.Println(a, "ok")
		}
	}
}`,
      hints: [
        "What is the dynamic type of the `error` returned for age 30?",
        "A nil `*AgeError` converted to `error` is a non-nil interface. `fmt` notices the nil pointer receiver and prints `<nil>`, which makes the bug easy to miss.",
        "Return `&AgeError{...}` directly in the failure branch and a literal `nil` otherwise.",
      ],
      check: { type: 'output', expected: `30 ok
-1 age -1 out of range` },
    },
  ],
  summary: [
    'Any type with Error() string is an error; use a struct type when callers need data about the failure.',
    'Give error types that wrap a cause an Err field and an Unwrap() error method so errors.Is/As see through them.',
    'Pick one receiver kind (usually pointer) and always return that form; callers mirror it in their errors.As target.',
    'Never return a nil *XxxError as error: return a literal nil, or callers see a non-nil error.',
    'errors.As with an interface target lets callers check for behavior without depending on your concrete type.',
  ],
  furtherReading: [
    { title: 'Working with Errors in Go 1.13', url: 'https://go.dev/blog/go1.13-errors', kind: 'blog' },
    { title: 'Go FAQ: Why is my nil error value not equal to nil?', url: 'https://go.dev/doc/faq#nil_error', kind: 'official' },
    { title: 'Package io/fs: PathError', url: 'https://pkg.go.dev/io/fs#PathError', kind: 'package' },
    { title: 'Package strconv: NumError', url: 'https://pkg.go.dev/strconv#NumError', kind: 'package' },
  ],
  thinking: {
    model:
      'Reach for an error type when the caller needs to read something off the failure: a field name, a status code, a path, a "temporary?" flag. The type is a small, documented record of what went wrong, and `Unwrap` keeps the original cause attached underneath it.',
    questions: [
      'What will the caller do with this error, and which fields does that require?',
      'Does it wrap a lower-level cause that callers might still want to match?',
      'Pointer or value receiver for `Error()`, and do I always return that same form?',
      'Could I return a nil pointer of this type through an `error` result by accident?',
      'Would a behaviour interface (`Timeout() bool`) be a better thing for callers to depend on than my concrete type?',
    ],
    approach: [
      'Define a struct with the fields callers need, plus `Err error` if it wraps a cause.',
      'Implement `Error()` from those fields (without calling `fmt` on the receiver itself) and `Unwrap() error` returning `Err`.',
      'Pick a pointer receiver and always return `&XxxError{...}`; return a literal `nil` on success.',
      'Tell callers to extract it with `errors.As` (or `errors.AsType`), using the matching pointer type as the target.',
      'If callers only care about a behaviour, document an interface they can target instead.',
    ],
    rulesOfThumb: [
      'Sentinel for "which condition"; error type for "which condition, plus details".',
      'Name types `XxxError` and use pointer receivers unless the type is tiny and comparable.',
      'Without `Unwrap`, the wrapped cause is invisible to `errors.Is` and `errors.As`.',
      'Keep secrets and huge payloads out of error fields; errors end up in logs.',
    ],
    misconceptions: [
      {
        myth: 'A function returning `*MyError` and a function returning `error` are interchangeable.',
        reality: 'Returning a nil `*MyError` through an `error` creates a non-nil error. Declare the result as `error` and return a literal `nil`.',
      },
    ],
    models: ['errors-are-values', 'boundaries-and-contracts'],
  },
}
