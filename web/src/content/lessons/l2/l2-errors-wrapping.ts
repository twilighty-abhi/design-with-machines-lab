import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md.ts'

const traceCode = `package main

import (
	"errors"
	"fmt"
)

var ErrEmpty = errors.New("empty")

func check(name, email string) error {
	var errs []error
	if name == "" {
		errs = append(errs, fmt.Errorf("name: %w", ErrEmpty))
	}
	if email == "" {
		errs = append(errs, fmt.Errorf("email: %w", ErrEmpty))
	}
	return errors.Join(errs...)
}

func save(name, email string) error {
	if err := check(name, email); err != nil {
		return fmt.Errorf("save user: %w", err)
	}
	return nil
}

func main() {
	err := save("", "")
	fmt.Println(err)
	fmt.Println(errors.Is(err, ErrEmpty))
}`

type V = { name: string; type: string; value: string; pointsTo?: string; changed?: boolean }
const SENT = 'sentinel'
const sentinel = { id: SENT, label: '*errors.errorString (ErrEmpty)', fields: [{ name: 's', type: 'string', value: '"empty"' }] }
const wrap = (id: string, msg: string, inner: string, addr: string, changed = false) => ({
  id,
  label: '*fmt.wrapError',
  fields: [
    { name: 'msg', type: 'string', value: `"${msg}"`, changed },
    { name: 'err', type: 'error', value: addr, pointsTo: inner, changed },
  ],
})
const wName = (c = false) => wrap('wName', 'name: empty', SENT, '0xc000014070', c)
const wEmail = (c = false) => wrap('wEmail', 'email: empty', SENT, '0xc000014070', c)
const join = (c = false) => ({
  id: 'join',
  label: '*errors.joinError',
  fields: [
    { name: 'errs[0]', type: 'error', value: '0xc000016090', pointsTo: 'wName', changed: c },
    { name: 'errs[1]', type: 'error', value: '0xc0000160c0', pointsTo: 'wEmail', changed: c },
  ],
})
const wSave = (c = false) => wrap('wSave', 'save user: name: empty\\nemail: empty', 'join', '0xc000010048', c)
const globals = { func: 'package vars', vars: [{ name: 'ErrEmpty', type: 'error', value: '0xc000014070', pointsTo: SENT }] }
const args: V[] = [{ name: 'name', type: 'string', value: '""' }, { name: 'email', type: 'string', value: '""' }]
const mainF = (vars: V[] = []) => ({ func: 'main', vars })

export const lesson: Lesson = {
  id: 'l2-errors-wrapping',
  moduleId: 'l2-m23-error-handling',
  title: 'Adding context and wrapping',
  minutes: 14,
  glossary: ['error-wrapping', 'errors-is', 'errors-as', 'error'],
  objectives: [
    'Add useful context to errors with fmt.Errorf as they travel up the stack',
    'Choose between %w (wrap, part of your API) and %v (opaque)',
    'Wrap several errors at once with multiple %w verbs and errors.Join (Go 1.20)',
    'Describe an error chain as a tree that errors.Is and errors.As walk',
    'Handle each error exactly once: return it or log it, not both',
  ],
  skills: ['errors'],
  intro: md(
    "A bare error like `timeout` or `no such file or directory` tells you *what* failed but not *where* or *while doing what*. Go has no automatic stack traces on errors, so the convention is that each layer that returns an error adds a little context: `load user 7: query users: timeout`. Read left to right, it is a compact trace of the operation.",
    "`fmt.Errorf` with the `%w` verb (Go 1.13) does two things at once: it formats the message and it **wraps** the original error, keeping it reachable for `errors.Is` and `errors.As`. With `%v` you get the same text but the original error is gone; only the string survives.",
    "Since Go 1.20 an error can wrap **several** errors: `fmt.Errorf` accepts more than one `%w`, and `errors.Join` bundles a list of errors (for example, every validation failure, not just the first). The chain becomes a tree, and the inspection functions search all of it.",
  ),
  analogy: md(
    "Forwarding an email with a note on top. Each person adds a line (\"FYI, from the billing team\") and forwards it with the original attached. Anyone down the line can still open the attachments to find the original message (`%w`). Retyping the gist into a new email (`%v`) keeps the information readable but loses the attachment. `errors.Join` is forwarding several emails as one bundle.",
  ),
  visual: {
    spec: {
      kind: 'exec',
      props: {
        title: 'Joining, wrapping and searching an error tree',
        code: traceCode,
        steps: [
          {
            line: 8,
            note: 'Package initialization creates the sentinel `ErrEmpty`.',
            frames: [globals],
            heap: [sentinel],
          },
          {
            line: 22,
            note: '`main` calls `save("", "")`, which calls `check`.',
            frames: [globals, mainF(), { func: 'save', vars: args }, { func: 'check', vars: [...args, { name: 'errs', type: '[]error', value: '[]', changed: true }] }],
            heap: [sentinel],
          },
          {
            line: 13,
            note: 'The name is empty: wrap the sentinel with field context and collect it instead of returning early.',
            frames: [globals, mainF(), { func: 'save', vars: args }, { func: 'check', vars: [...args, { name: 'errs', type: '[]error', value: '[0xc000016090]', pointsTo: 'wName', changed: true }] }],
            heap: [sentinel, wName(true)],
          },
          {
            line: 16,
            note: 'The email is empty too. Both wrappers point at the **same** sentinel value.',
            frames: [globals, mainF(), { func: 'save', vars: args }, { func: 'check', vars: [...args, { name: 'errs', type: '[]error', value: '[0xc000016090 0xc0000160c0]', changed: true }] }],
            heap: [sentinel, wName(), wEmail(true)],
          },
          {
            line: 18,
            note: '`errors.Join` returns one error that holds both. (Had `errs` been empty, `Join` would return `nil`, so the success path needs no special case.)',
            frames: [globals, mainF(), { func: 'save', vars: args }, { func: 'check', vars: [...args, { name: 'errs', type: '[]error', value: '[0xc000016090 0xc0000160c0]' }] }],
            heap: [sentinel, wName(), wEmail(), join(true)],
          },
          {
            line: 23,
            note: '`save` adds its own context with `%w`. The formatted message embeds the joined text, newline included.',
            frames: [globals, mainF(), { func: 'save', vars: [...args, { name: 'err', type: 'error', value: '0xc000010048', pointsTo: 'join', changed: true }] }],
            heap: [sentinel, wName(), wEmail(), join(), wSave(true)],
          },
          {
            line: 30,
            note: 'Printing shows the whole message. Joined errors print one per line, so the outer prefix only appears on the first line.',
            frames: [globals, mainF([{ name: 'err', type: 'error', value: '0xc0000100a0', pointsTo: 'wSave' }])],
            heap: [sentinel, wName(), wEmail(), join(), wSave()],
            output: 'save user: name: empty\nemail: empty\n',
          },
          {
            line: 31,
            note: '`errors.Is` walks the tree depth-first: wSave → join → wName → **ErrEmpty**: match, `true`. It would have continued into `wEmail` if needed.',
            frames: [globals, mainF([{ name: 'err', type: 'error', value: '0xc0000100a0', pointsTo: 'wSave' }])],
            heap: [sentinel, wName(), wEmail(), join(), wSave()],
            output: 'save user: name: empty\nemail: empty\ntrue\n',
          },
        ],
      },
    },
    caption: md(
      "`*fmt.wrapError` (one `%w`) and `*errors.joinError` are the unexported standard-library types behind these values: implementation details you never name in code. What you rely on is the contract: `Unwrap() error` for one wrapped error, `Unwrap() []error` for several. Addresses are illustrative.",
    ),
  },
  internals: md(
    "### Standard library guarantees",
    "- `fmt.Errorf` with exactly one `%w` returns an error with an `Unwrap() error` method returning that operand. With several `%w` verbs (Go 1.20) the result has `Unwrap() []error` instead. Without `%w` there is no `Unwrap` at all.\n- The `%w` operand must implement `error`; otherwise `go vet` reports it and the output contains `%!w(...)`. A nil operand is formatted as `%!w(<nil>)`.\n- `errors.Join(errs...)` (Go 1.20) discards nil arguments, returns `nil` if nothing is left, and otherwise returns an error with `Unwrap() []error`. Its `Error()` joins the messages with newlines.\n- `errors.Unwrap(err)` calls only `Unwrap() error`; for a multi-error it returns `nil`. `errors.Is`, `errors.As` and `errors.AsType` handle both forms, searching depth-first.",
    "### Implementation detail",
    "The message is formatted **eagerly** when `fmt.Errorf` runs, and stored as a string next to the wrapped error(s), so wrapping costs some formatting and a couple of small allocations (the message string and the wrapper); the hot path is the success case, which costs nothing. `errors.Join` stores a copy of the non-nil errors in a slice and builds its message lazily, on each `Error()` call. Neither records a stack trace.",
  ),
  deepDive: md(
    "### `%w` or `%v`: is the cause part of your API?",
    "Wrapping exposes the inner error to callers, who may start writing `errors.Is(err, sql.ErrNoRows)`. That couples them to your implementation: switch to another database and their checks silently break. Wrap with `%w` when the cause is a documented part of your contract (or you're inside one package/application). Use `%v`, or translate to your own sentinel, at boundaries where the cause is a detail:",
    fence(`row := db.QueryRow(q, id)
if err := row.Scan(&u.Name); err != nil {
	if errors.Is(err, sql.ErrNoRows) {
		return User{}, ErrUserNotFound // our API, not database/sql's
	}
	return User{}, fmt.Errorf("get user %d: %v", id, err)
}`),
    "### What good context looks like",
    "- Say what *this* function was doing, with the identifying values (`load user 7`, `parse %q`).\n- Don't repeat what the inner error already says. Errors from `os` already include the operation and path.\n- Lower case, no trailing punctuation, no \"failed to\" or \"error:\" prefixes: the chain already implies failure.",
    "### Handle once",
    "\"Handling\" means making a decision: retry, fall back, report to the user, log and carry on. Returning the error is delegating that decision. Logging *and* returning means the same failure appears several times in the logs, each time with less context than the final one.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"errors"
	"fmt"
	"io/fs"
)

var ErrTimeout = errors.New("timeout")

func query(table string) error {
	return fmt.Errorf("query %s: %w", table, ErrTimeout)
}

func loadUser(id int) error {
	if err := query("users"); err != nil {
		return fmt.Errorf("load user %d: %w", id, err)
	}
	return nil
}

func main() {
	err := loadUser(7)
	fmt.Println(err)
	fmt.Println(errors.Is(err, ErrTimeout))

	opaque := fmt.Errorf("load user 7: %v", ErrTimeout)
	fmt.Println(errors.Is(opaque, ErrTimeout))

	both := fmt.Errorf("sync: %w and %w", ErrTimeout, fs.ErrPermission)
	fmt.Println(errors.Is(both, ErrTimeout), errors.Is(both, fs.ErrPermission))
	fmt.Println(errors.Unwrap(both) == nil)

	fmt.Println(errors.Join(nil, nil) == nil)
	joined := errors.Join(errors.New("disk full"), nil, ErrTimeout)
	fmt.Printf("%q\\n", joined.Error())
	if m, ok := joined.(interface{ Unwrap() []error }); ok {
		fmt.Println(len(m.Unwrap()))
	}
}`,
    expectedOutput: `load user 7: query users: timeout
true
false
true true
true
true
"disk full\\ntimeout"
2`,
  },
  walkthrough: [
    { lines: [11, 20], text: "Each layer wraps what it got with `%w` and adds what *it* was doing: `query` names the table, `loadUser` the id. Neither repeats the other's context." },
    { lines: [23, 25], text: "The message reads like a trace, and `errors.Is` still finds `ErrTimeout` two layers down." },
    { lines: [27, 28], text: "Same text, but `%v`: the result has no `Unwrap`, so the sentinel is unreachable and `Is` returns false. That's sometimes what you want (an opaque error), but never by accident." },
    { lines: [30, 32], text: "Two `%w` verbs (Go 1.20): both causes are findable. The result implements `Unwrap() []error`, so the single-error `errors.Unwrap` returns `nil`." },
    { lines: [34, 34], text: "`errors.Join` drops nil arguments; with nothing left it returns `nil`. Handy for \"collect errors, return them all\" code." },
    { lines: [35, 39], text: "The nil in the middle is discarded, the message is the remaining messages joined by `\\n`, and the multi-error exposes its two children through `Unwrap() []error`." },
  ],
  mistakes: [
    {
      title: 'Logging and returning the same error',
      wrong: `if err := query("users"); err != nil {
	log.Printf("query failed: %v", err)
	return fmt.Errorf("load user %d: %w", id, err)
}`,
      right: `if err := query("users"); err != nil {
	return fmt.Errorf("load user %d: %w", id, err)
}`,
      explanation: "The caller will log or report it too, so one failure produces several log lines with partial context. Handle each error once: either it's handled here (log and continue, retry, fall back) or it's returned with context. Log at the top, where the full chain is available.",
    },
    {
      title: 'Wrapping a nil error',
      wrong: `func run() error {
	err := step()
	return fmt.Errorf("run: %w", err) // even when err == nil
}`,
      right: `func run() error {
	if err := step(); err != nil {
		return fmt.Errorf("run: %w", err)
	}
	return nil
}`,
      explanation: md(
        "`fmt.Errorf` always returns a non-nil error, so success turns into failure. The wrong version prints:",
        fence(`true run: %!w(<nil>)`, 'text'),
        "Wrap only inside the `if err != nil` branch.",
      ),
    },
    {
      title: 'Repeating context the inner error already has',
      wrong: `f, err := os.Open(path)
if err != nil {
	return fmt.Errorf("open %s: %w", path, err)
}`,
      right: `f, err := os.Open(path)
if err != nil {
	return fmt.Errorf("load config: %w", err)
}`,
      explanation: md(
        "`*fs.PathError` already says `open config.json: ...`, so the wrong version prints:",
        fence(`open config.json: open config.json: no such file or directory`, 'text'),
        "Add what the *caller* knows and the callee doesn't: the purpose of the operation.",
      ),
    },
    {
      title: 'Using errors.Unwrap to inspect a multi-error',
      wrong: `err := errors.Join(errA, errB)
if errors.Unwrap(err) == errA { ... } // Unwrap returns nil`,
      right: `if errors.Is(err, errA) { ... }`,
      explanation: "`errors.Unwrap` only follows `Unwrap() error`. Joined errors and multi-`%w` errors implement `Unwrap() []error`, so `errors.Unwrap` returns `nil`. Use `errors.Is` / `errors.As`, which search every branch.",
    },
  ],
  bestPractices: [
    "Add context at each layer that knows something new: the operation and its key inputs, like `load user 7: ...`.",
    "Use `%w` when callers may need the cause; use `%v` (or your own sentinel) when the cause is an implementation detail.",
    "Write error strings in lower case without trailing punctuation or \"failed to\"; they get concatenated.",
    "Collect independent failures (validation, cleanup) with `errors.Join` instead of reporting only the first.",
    "Handle each error once: return it with context, or log it and stop propagating, never both.",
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

var ErrA = errors.New("a")
var ErrB = errors.New("b")

func main() {
	e := fmt.Errorf("op: %w", errors.Join(ErrA, nil, ErrB))
	fmt.Println(e)
	fmt.Println(errors.Is(e, ErrB), errors.Unwrap(e) == nil)
	fmt.Println(errors.Join() == nil)
}`,
      answer: `op: a
b
true false
true`,
      explanation: "The joined message is `a\\nb` (the nil is dropped), prefixed by `op: `. `e` has one `%w`, so `errors.Unwrap(e)` returns the joined error (not nil), and `Is` searches into it to find `ErrB`. `errors.Join()` with no arguments returns `nil`.",
    },
    {
      kind: 'findbug',
      prompt: 'This function reports every failure twice in the logs. Click the line that should go.',
      code: `func process(id int) error {
	order, err := fetch(id)
	if err != nil {
		log.Printf("fetch order %d: %v", id, err)
		return fmt.Errorf("fetch order %d: %w", id, err)
	}
	return ship(order)
}`,
      bugLines: [4],
      explanation: "The error is both logged and returned. The caller will handle (and probably log) it again. Return it with context and let the top level log once.",
    },
    {
      kind: 'mcq',
      prompt: 'Your package uses database/sql internally. Callers should be able to detect "user not found" but not depend on which database library you use. What do you return when a row is missing?',
      options: [
        'fmt.Errorf("get user: %w", sql.ErrNoRows)',
        'Your own exported sentinel, e.g. ErrUserNotFound (optionally wrapped with context)',
        'fmt.Errorf("get user: %v", sql.ErrNoRows) and tell callers to match on the string',
        'panic(sql.ErrNoRows)',
      ],
      answer: 1,
      explanation: "Translate the low-level cause into your own API at the boundary. `%w` with `sql.ErrNoRows` would leak the implementation; string matching is brittle; panics aren't for expected conditions.",
    },
    {
      kind: 'mcq',
      prompt: 'Which call produces an error for which `errors.Unwrap(err)` returns a non-nil value?',
      options: [
        'fmt.Errorf("x: %w", io.EOF)',
        'fmt.Errorf("x: %w %w", io.EOF, io.ErrClosedPipe)',
        'errors.Join(io.EOF)',
        'fmt.Errorf("x: %v", io.EOF)',
      ],
      answer: 0,
      explanation: "Only a single `%w` produces `Unwrap() error`. Multiple `%w` and `errors.Join` (even of one error) produce `Unwrap() []error`; `%v` produces no `Unwrap` at all.",
    },
  ],
  exercises: [
    {
      id: 'l2-errors-wrapping-ex1',
      title: 'Report every validation failure',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement two functions:",
        "- `Validate(u User) error` collects **all** problems and returns them with `errors.Join` (so it returns `nil` when there are none):\n  - empty `Name` → `name: required`; otherwise a `Name` longer than 20 bytes → `name: too long`\n  - empty `Email` → `email: required`\n  Each must wrap the matching sentinel (`ErrRequired` / `ErrTooLong`) with `%w`.\n- `Register(u User) error` calls `Validate` and, on failure, returns it wrapped as `register user: <validation error>`. On success it returns `nil`.",
        "For `User{}` the full message is `register user: name: required` + newline + `email: required`.",
      ),
      starter: `package main

import (
	"errors"
	"fmt"
)

var (
	ErrRequired = errors.New("required")
	ErrTooLong  = errors.New("too long")
)

type User struct {
	Name, Email string
}

// Validate reports every problem with u.
func Validate(u User) error {
	// TODO: collect errors in a []error and join them.
	return nil
}

// Register validates u and adds context.
func Register(u User) error {
	// TODO
	return nil
}

func main() {
	err := Register(User{})
	fmt.Println(err)
	fmt.Println(errors.Is(err, ErrRequired), errors.Is(err, ErrTooLong))
	fmt.Println(Register(User{Name: "ana", Email: "ana@example.com"}))
}`,
      solution: `package main

import (
	"errors"
	"fmt"
)

var (
	ErrRequired = errors.New("required")
	ErrTooLong  = errors.New("too long")
)

type User struct {
	Name, Email string
}

// Validate reports every problem with u.
func Validate(u User) error {
	var errs []error
	if u.Name == "" {
		errs = append(errs, fmt.Errorf("name: %w", ErrRequired))
	} else if len(u.Name) > 20 {
		errs = append(errs, fmt.Errorf("name: %w", ErrTooLong))
	}
	if u.Email == "" {
		errs = append(errs, fmt.Errorf("email: %w", ErrRequired))
	}
	return errors.Join(errs...)
}

// Register validates u and adds context.
func Register(u User) error {
	if err := Validate(u); err != nil {
		return fmt.Errorf("register user: %w", err)
	}
	return nil
}

func main() {
	err := Register(User{})
	fmt.Println(err)
	fmt.Println(errors.Is(err, ErrRequired), errors.Is(err, ErrTooLong))
	fmt.Println(Register(User{Name: "ana", Email: "ana@example.com"}))
}`,
      hints: [
        "Start with `var errs []error` and `append` a `fmt.Errorf(\"name: %w\", ErrRequired)` for each problem.",
        "`return errors.Join(errs...)` returns `nil` when the slice is empty, so you don't need a special case.",
        "In `Register`, wrap only inside `if err := Validate(u); err != nil { ... }`, otherwise you'd turn success into an error.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"errors"
	"strings"
	"testing"
)

func TestValidate(t *testing.T) {
	if err := Validate(User{Name: "ana", Email: "a@b.c"}); err != nil {
		t.Errorf("valid user: got %v, want nil", err)
	}
	err := Validate(User{Name: strings.Repeat("x", 21)})
	if err == nil || err.Error() != "name: too long\\nemail: required" {
		t.Errorf("Validate(long name, no email) = %q", err)
	}
	if !errors.Is(err, ErrTooLong) || !errors.Is(err, ErrRequired) {
		t.Errorf("both sentinels should be in the tree")
	}
	if err := Validate(User{Name: strings.Repeat("x", 20), Email: "e"}); err != nil {
		t.Errorf("20-byte name should be valid, got %v", err)
	}
}

func TestRegister(t *testing.T) {
	if err := Register(User{Name: "ana", Email: "a@b.c"}); err != nil {
		t.Errorf("Register(valid) = %v, want nil", err)
	}
	err := Register(User{})
	want := "register user: name: required\\nemail: required"
	if err == nil || err.Error() != want {
		t.Errorf("Register(User{}) = %q, want %q", err, want)
	}
	if !errors.Is(err, ErrRequired) || errors.Is(err, ErrTooLong) {
		t.Errorf("Register(User{}): wrong sentinels in chain")
	}
}`,
      },
      expectedOutputDescription: '`TestValidate` and `TestRegister` pass.',
    },
  ],
  summary: [
    'Add context at each layer with fmt.Errorf; the final message reads like a trace of the operation.',
    '%w wraps (the cause stays inspectable and becomes part of your API); %v only copies the text.',
    'Multiple %w verbs and errors.Join (Go 1.20) build an error tree with Unwrap() []error; errors.Is/As search all of it.',
    'errors.Join drops nils and returns nil for no errors; errors.Unwrap does not see multi-errors.',
    'Never wrap a nil error, and handle each error once: return it or log it.',
  ],
  furtherReading: [
    { title: 'Working with Errors in Go 1.13', url: 'https://go.dev/blog/go1.13-errors', kind: 'blog' },
    { title: 'Go 1.20 release notes: wrapping multiple errors', url: 'https://go.dev/doc/go1.20#errors', kind: 'official' },
    { title: 'Package fmt: Errorf', url: 'https://pkg.go.dev/fmt#Errorf', kind: 'package' },
    { title: 'Package errors: Join', url: 'https://pkg.go.dev/errors#Join', kind: 'package' },
  ],
  thinking: {
    model:
      'An error that travels up the stack should gain one short phrase per layer, so the final message reads like a breadcrumb trail (`load user 7: query users: timeout`). `%w` decides a separate question: may callers inspect the cause? Wrapping makes the inner error part of your API.',
    questions: [
      'What was this layer trying to do when it failed, in a few words?',
      'Does the inner error already say what I was about to add?',
      'Should callers be able to match the cause with `errors.Is` or `errors.As` (`%w`), or should it stay an implementation detail (`%v`)?',
      'Am I about to both log and return this error?',
      'Could the error be nil at this point?',
    ],
    approach: [
      'At each layer, decide: handle the error here (log, retry, fall back) or return it with context.',
      'If returning, write `fmt.Errorf("verb object: %w", err)` with the operation and its key identifier.',
      'Use `%v` when the cause is an internal detail you may change, such as which storage library you use.',
      'Combine independent failures (cleanup errors, several validations) with `errors.Join` or multiple `%w`.',
      'Log once, at the top, where you have the full trail and request context.',
    ],
    rulesOfThumb: [
      'Context should be lowercase with no trailing punctuation, since it gets prefixed onto other messages.',
      'Do not start context with "failed to" or "error"; every layer would repeat it.',
      'Wrap only inside `if err != nil`: `fmt.Errorf` with a nil `%w` argument still returns a non-nil error.',
      'Include identifiers (user ID, file name) but never secrets or full request bodies.',
    ],
    misconceptions: [
      {
        myth: '`%v` and `%w` are interchangeable because the message looks the same.',
        reality: 'Only `%w` keeps the original error reachable by `errors.Is` and `errors.As`. With `%v` only the text survives.',
      },
      {
        myth: 'Logging an error at every layer makes debugging easier.',
        reality: 'It produces duplicate log lines for one failure. Return with context, and log once where the error is handled.',
      },
    ],
    models: ['errors-are-values', 'follow-one-request'],
  },
}
