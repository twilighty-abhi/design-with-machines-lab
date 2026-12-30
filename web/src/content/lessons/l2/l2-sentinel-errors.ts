import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md.ts'

const traceCode = `package main

import (
	"errors"
	"fmt"
)

var ErrNotFound = errors.New("not found")

func find(k string) error {
	if k != "a" {
		return ErrNotFound
	}
	return nil
}

func main() {
	err := find("b")
	fmt.Println(err == ErrNotFound)
	other := errors.New("not found")
	fmt.Println(other == ErrNotFound, other.Error() == err.Error())
}`

const S1 = 'sentinel'
const S2 = 'other'
const s1 = { id: S1, label: '*errors.errorString (ErrNotFound)', fields: [{ name: 's', type: 'string', value: '"not found"' }] }
const s2 = (changed = false) => ({ id: S2, label: '*errors.errorString', fields: [{ name: 's', type: 'string', value: '"not found"', changed }] })
const globals = { func: 'package vars', vars: [{ name: 'ErrNotFound', type: 'error', value: '0xc000014070', pointsTo: S1 }] }
const errVar = (changed = false) => ({ name: 'err', type: 'error', value: '0xc000014070', pointsTo: S1, changed })

export const lesson: Lesson = {
  id: 'l2-sentinel-errors',
  moduleId: 'l2-m24-custom-errors',
  title: 'Sentinel errors',
  minutes: 10,
  glossary: ['sentinel-error', 'io-eof', 'errors-is', 'error'],
  objectives: [
    'Declare package-level sentinel errors with errors.New and name them ErrX',
    'Explain why sentinels compare by identity, not by message',
    'Check sentinels with errors.Is, and know when == is still correct (io.EOF from Read)',
    'Weigh the API commitment an exported sentinel creates',
  ],
  skills: ['errors'],
  intro: md(
    "A **sentinel error** is a package-level variable holding one specific error value: `io.EOF`, `sql.ErrNoRows`, `fs.ErrNotExist`, `context.Canceled`. Functions return that exact value (or wrap it), and callers test for it to branch on *which* condition happened: end of input, no rows, file missing.",
    "Sentinels work because `errors.New` returns a pointer to a fresh value each time, and interface comparison of pointers is identity. Two errors with the same text are still different errors; only the one variable matches. That makes a sentinel a cheap, unambiguous signal without needing a custom type.",
    "The flip side: once exported, a sentinel is part of your API. Callers will write `errors.Is(err, yourpkg.ErrNotFound)`, and you must keep returning it in those situations for as long as the package lives.",
  ),
  analogy: md(
    "A referee's red card. Every red card says roughly the same thing, but there is exactly one official card in the referee's pocket, and the meaning comes from *that* card being shown, not from what's printed on it. A fan waving a homemade card with identical text changes nothing. Equally, once the league has defined what a red card means, it can't quietly start using it for something else.",
  ),
  visual: {
    spec: {
      kind: 'exec',
      props: {
        title: 'Identity, not text',
        code: traceCode,
        steps: [
          {
            line: 8,
            note: 'At package initialization `errors.New` allocates one `*errors.errorString`. `ErrNotFound` holds a pointer to it.',
            frames: [globals],
            heap: [s1],
          },
          {
            line: 12,
            note: '`find("b")` returns the sentinel itself: the interface value carries the **same pointer**.',
            frames: [globals, { func: 'main', vars: [] }, { func: 'find', vars: [{ name: 'k', type: 'string', value: '"b"' }] }],
            heap: [s1],
          },
          {
            line: 19,
            note: '`err` in `main` now holds (type `*errors.errorString`, pointer `0xc000014070`).',
            frames: [globals, { func: 'main', vars: [errVar(true)] }],
            heap: [s1],
          },
          {
            line: 20,
            note: 'Same dynamic type, same pointer: `==` is `true`.',
            frames: [globals, { func: 'main', vars: [errVar()] }],
            heap: [s1],
            output: 'true\n',
          },
          {
            line: 21,
            note: 'A second `errors.New("not found")` allocates a **different** value with identical text.',
            frames: [globals, { func: 'main', vars: [errVar(), { name: 'other', type: 'error', value: '0xc0000140a0', pointsTo: S2, changed: true }] }],
            heap: [s1, s2(true)],
          },
          {
            line: 22,
            note: 'Different pointers, so `other == ErrNotFound` is `false`, even though the messages are equal. Matching on text would conflate them; identity doesn\'t.',
            frames: [globals, { func: 'main', vars: [errVar(), { name: 'other', type: 'error', value: '0xc0000140a0', pointsTo: S2 }] }],
            heap: [s1, s2()],
            output: 'true\nfalse true\n',
          },
        ],
      },
    },
    caption: md(
      "`errors.New` returns `&errorString{text}`, so every call yields a distinct pointer. A sentinel is useful precisely because there is only one of it. Addresses are illustrative.",
    ),
  },
  internals: md(
    "### Spec / standard library guarantees",
    "- `errors.New` documents that \"Each call to New returns a distinct error value even if the text is identical.\".\n- Comparing two interface values compares dynamic types and then values; for pointer types that is pointer identity. So `err == ErrNotFound` is true only for the sentinel itself.\n- `errors.Is(err, target)` is true if `err` or any error it wraps (via `Unwrap`) equals `target`, or has an `Is(error) bool` method that reports a match. This is how `errors.Is(err, fs.ErrNotExist)` recognizes the `syscall.Errno` inside an `*fs.PathError`.\n- The `io.Reader` contract says `Read` returns `io.EOF` itself at end of input (not wrapped), so `err == io.EOF` is correct directly after a `Read`. Most other APIs make no such promise.",
    "### Implementation detail",
    "Sentinels are ordinary package-level variables, initialized once before `main` runs. Returning one allocates nothing, which is why hot paths like `Read` use them. Because they are `var`, not `const`, any code in the program could technically reassign `io.EOF`; nothing prevents it, and nobody should.",
  ),
  deepDive: md(
    "### Sentinel, type or opaque?",
    "Sentinels answer \"which condition?\" and carry no data beyond their text. If callers need details (which key, which field, the HTTP status), use a custom error type instead (next lesson). If callers don't need to distinguish the failure at all, don't export anything: return a wrapped, opaque error. Fewer exported errors means fewer promises.",
    "### Naming and messages",
    "Exported sentinels are named `ErrSomething` (unexported: `errSomething`); `io.EOF` predates the convention. Messages are lower case and often prefixed with the package name, like `\"store: not found\"` or `\"sql: no rows in result set\"`, so they make sense when they surface in a log far away.",
    "### Constant sentinels",
    "Because sentinels are variables, some codebases use a string-based error type to make them constants:",
    fence(`type constError string

func (e constError) Error() string { return string(e) }

const ErrClosed = constError("closed")`),
    "This prevents reassignment, but comparison is now by **value**: any `constError(\"closed\")` matches. The standard library sticks with `errors.New` variables, and so should most code.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"strings"
)

var (
	ErrNotFound = errors.New("store: not found")
	ErrConflict = errors.New("store: conflict")
)

type Store struct {
	data map[string]string
}

func (s *Store) Get(key string) (string, error) {
	v, ok := s.data[key]
	if !ok {
		return "", fmt.Errorf("get %q: %w", key, ErrNotFound)
	}
	return v, nil
}

func (s *Store) Create(key, val string) error {
	if _, ok := s.data[key]; ok {
		return ErrConflict
	}
	s.data[key] = val
	return nil
}

func main() {
	s := &Store{data: map[string]string{}}
	fmt.Println(s.Create("lang", "go"))
	err := s.Create("lang", "rust")
	fmt.Println(err, err == ErrConflict)

	_, err = s.Get("editor")
	switch {
	case errors.Is(err, ErrNotFound):
		fmt.Println("missing:", err)
	case err != nil:
		fmt.Println("unexpected:", err)
	}

	r := strings.NewReader("hi")
	buf := make([]byte, 1)
	for {
		n, err := r.Read(buf)
		if err == io.EOF {
			fmt.Println("EOF")
			break
		}
		if err != nil {
			fmt.Println("read:", err)
			break
		}
		fmt.Print(string(buf[:n]), " ")
	}

	_, err = os.Open("/no/such/file")
	fmt.Println(errors.Is(err, fs.ErrNotExist))
}`,
    expectedOutput: `<nil>
store: conflict true
missing: get "editor": store: not found
h i EOF
true`,
  },
  walkthrough: [
    { lines: [12, 15], text: "Two sentinels in one `var` block, named `ErrX`, with package-prefixed lower-case messages." },
    { lines: [21, 35], text: "`Get` wraps `ErrNotFound` with the key for context; `Create` returns `ErrConflict` bare. Both are fine: callers use `errors.Is`, which handles either." },
    { lines: [38, 41], text: "The unwrapped sentinel can be compared with `==`, but that's fragile: if `Create` later adds context, the comparison silently breaks." },
    { lines: [43, 49], text: "A `switch` on `errors.Is` is the idiomatic way to branch on sentinels, here finding `ErrNotFound` inside the wrapped error." },
    { lines: [51, 64], text: "`io.EOF` is the classic sentinel. The `io.Reader` contract promises it is returned unwrapped, so `err == io.EOF` is correct right after `Read`. Any other error is a real failure. (A `Read` may also return data *and* `io.EOF` together; `strings.Reader` returns `0, io.EOF`.)" },
    { lines: [66, 67], text: "`os.Open` returns an `*fs.PathError` wrapping a system error. `errors.Is` unwraps it and the system error's `Is` method reports a match with `fs.ErrNotExist`. An `==` check would be false." },
  ],
  mistakes: [
    {
      title: 'Creating a new error instead of returning the sentinel',
      wrong: `var ErrNotFound = errors.New("not found")

func find(k string) error {
	return errors.New("not found") // a different value!
}

errors.Is(find("x"), ErrNotFound) // false`,
      right: `func find(k string) error {
	return ErrNotFound
}`,
      explanation: "Same text, different identity. Every `errors.New` call produces a new value that matches nothing but itself. Return (or wrap) the sentinel variable.",
    },
    {
      title: 'Matching on the error message',
      wrong: `if err != nil && err.Error() == "store: not found" {
	// ...
}`,
      right: `if errors.Is(err, store.ErrNotFound) {
	// ...
}`,
      explanation: "The string check breaks as soon as anyone adds context (`get \"editor\": store: not found`) or rewords the message, and it can match unrelated errors with the same text. Messages are for humans; identities are for code.",
    },
    {
      title: 'Wrapping io.EOF inside a Read method',
      wrong: `func (r *myReader) Read(p []byte) (int, error) {
	if r.done {
		return 0, fmt.Errorf("myReader: %w", io.EOF)
	}
	// ...
}`,
      right: `func (r *myReader) Read(p []byte) (int, error) {
	if r.done {
		return 0, io.EOF
	}
	// ...
}`,
      explanation: "The `io.Reader` contract says to return `io.EOF` itself, and many callers (including older standard-library code and third-party loops) compare with `==`. A wrapped EOF makes them treat normal end of input as a failure.",
    },
  ],
  bestPractices: [
    "Declare sentinels at package level with `errors.New`, named `ErrX`, with lower-case messages prefixed by the package name.",
    "Check them with `errors.Is`; use `==` only where an API explicitly promises the bare value (like `io.EOF` from `Read`).",
    "Export a sentinel only when callers genuinely need to branch on that condition; it's a long-term API promise.",
    "Document which functions return which sentinels.",
    "When callers need data along with the condition, use an error type instead of a growing family of sentinels.",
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

var ErrA = errors.New("boom")

func main() {
	e1 := ErrA
	e2 := errors.New("boom")
	e3 := fmt.Errorf("op: %w", ErrA)
	fmt.Println(e1 == ErrA, e2 == ErrA, e3 == ErrA)
	fmt.Println(errors.Is(e2, ErrA), errors.Is(e3, ErrA))
}`,
      answer: `true false false
false true`,
      explanation: "`e1` is the sentinel itself. `e2` has the same text but is a new value. `e3` wraps the sentinel, so `==` fails but `errors.Is` finds it.",
    },
    {
      kind: 'mcq',
      prompt: 'After `n, err := f.Read(buf)` on an `io.Reader`, which check for end of input is acceptable?',
      options: [
        'err.Error() == "EOF"',
        'err == io.EOF (Read must return io.EOF unwrapped), though errors.Is(err, io.EOF) also works',
        'Only errors.Is, because == never works for errors',
        'n == 0',
      ],
      answer: 1,
      explanation: "The `io.Reader` contract guarantees the bare `io.EOF`, so `==` is correct here. `errors.Is` is never wrong. `n == 0` is not EOF (a Read may legitimately return 0 bytes and nil), and string matching is fragile.",
    },
    {
      kind: 'findbug',
      prompt: 'Callers checking `errors.Is(err, ErrEmpty)` never see a match. Click the buggy line.',
      code: `var ErrEmpty = errors.New("queue: empty")

func (q *Queue) Pop() (int, error) {
	if len(q.items) == 0 {
		return 0, errors.New("queue: empty")
	}
	v := q.items[0]
	q.items = q.items[1:]
	return v, nil
}`,
      bugLines: [5],
      explanation: "Line 5 creates a fresh error with the same text instead of returning `ErrEmpty`. Identity is what makes a sentinel work: `return 0, ErrEmpty`.",
    },
    {
      kind: 'mcq',
      prompt: 'Your HTTP client package fails on a non-2xx response. Callers want the status code. What should you export?',
      options: [
        'One sentinel per status code: ErrStatus404, ErrStatus500, ...',
        'A single sentinel ErrBadStatus; callers parse the code from the message',
        'An error type such as *StatusError{Code int}, inspected with errors.As',
        'Nothing; callers should not care',
      ],
      answer: 2,
      explanation: "Sentinels carry no data. When the caller needs a value from the error, use a type. That's the next lesson.",
    },
  ],
  exercises: [
    {
      id: 'l2-sentinel-errors-ex1',
      title: 'A bounded stack with sentinels',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Finish the bounded `Stack`:",
        "- `Push(v int) error` returns `ErrFull` when the stack already holds `Cap` items; otherwise it pushes and returns `nil`.\n- `Pop() (int, error)` returns `0, ErrEmpty` when empty; otherwise the most recently pushed value and `nil`.",
        "Return the sentinel values themselves (unwrapped) so both `==` and `errors.Is` work. Their messages are already defined.",
      ),
      starter: `package main

import (
	"errors"
	"fmt"
)

var (
	ErrEmpty = errors.New("stack: empty")
	ErrFull  = errors.New("stack: full")
)

type Stack struct {
	Cap   int
	items []int
}

// Push adds v, or returns ErrFull.
func (s *Stack) Push(v int) error {
	// TODO
	s.items = append(s.items, v)
	return nil
}

// Pop removes and returns the top value, or returns ErrEmpty.
func (s *Stack) Pop() (int, error) {
	// TODO
	return 0, nil
}

func main() {
	s := &Stack{Cap: 1}
	fmt.Println(s.Push(1), s.Push(2))
	fmt.Println(s.Pop())
	fmt.Println(s.Pop())
}`,
      solution: `package main

import (
	"errors"
	"fmt"
)

var (
	ErrEmpty = errors.New("stack: empty")
	ErrFull  = errors.New("stack: full")
)

type Stack struct {
	Cap   int
	items []int
}

// Push adds v, or returns ErrFull.
func (s *Stack) Push(v int) error {
	if len(s.items) >= s.Cap {
		return ErrFull
	}
	s.items = append(s.items, v)
	return nil
}

// Pop removes and returns the top value, or returns ErrEmpty.
func (s *Stack) Pop() (int, error) {
	if len(s.items) == 0 {
		return 0, ErrEmpty
	}
	v := s.items[len(s.items)-1]
	s.items = s.items[:len(s.items)-1]
	return v, nil
}

func main() {
	s := &Stack{Cap: 1}
	fmt.Println(s.Push(1), s.Push(2))
	fmt.Println(s.Pop())
	fmt.Println(s.Pop())
}`,
      hints: [
        "Check the condition first and `return ErrFull` / `return 0, ErrEmpty`; don't call `errors.New` inside the methods.",
        "The top of the stack is `s.items[len(s.items)-1]`.",
        "Shrink with `s.items = s.items[:len(s.items)-1]` after reading the top value.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"errors"
	"testing"
)

func TestStack(t *testing.T) {
	s := &Stack{Cap: 2}
	if _, err := s.Pop(); err != ErrEmpty {
		t.Fatalf("Pop on empty = %v, want ErrEmpty", err)
	}
	if err := s.Push(1); err != nil {
		t.Fatalf("Push(1) = %v", err)
	}
	if err := s.Push(2); err != nil {
		t.Fatalf("Push(2) = %v", err)
	}
	if err := s.Push(3); !errors.Is(err, ErrFull) {
		t.Fatalf("Push past Cap = %v, want ErrFull", err)
	}
	if v, err := s.Pop(); v != 2 || err != nil {
		t.Errorf("Pop = %d, %v; want 2, nil", v, err)
	}
	if v, err := s.Pop(); v != 1 || err != nil {
		t.Errorf("Pop = %d, %v; want 1, nil", v, err)
	}
	if v, err := s.Pop(); v != 0 || err != ErrEmpty {
		t.Errorf("Pop on drained stack = %d, %v; want 0, ErrEmpty", v, err)
	}
}`,
      },
      expectedOutputDescription: '`TestStack` passes.',
    },
  ],
  summary: [
    'A sentinel is a package-level error value (io.EOF, sql.ErrNoRows) that signals one specific condition.',
    'errors.New returns a distinct value each call, so sentinels match by identity, never by text.',
    'Check sentinels with errors.Is; == is correct only where an API promises the bare value, like io.EOF from Read.',
    'Exported sentinels are API: name them ErrX, document them, and export them only when callers must branch on them.',
    'Sentinels carry no data; use an error type when callers need details.',
  ],
  furtherReading: [
    { title: 'Package errors: New', url: 'https://pkg.go.dev/errors#New', kind: 'package' },
    { title: 'Package io: EOF and the Reader contract', url: 'https://pkg.go.dev/io#Reader', kind: 'package' },
    { title: 'Working with Errors in Go 1.13', url: 'https://go.dev/blog/go1.13-errors', kind: 'blog' },
    { title: 'Errors are values', url: 'https://go.dev/blog/errors-are-values', kind: 'blog' },
  ],
  thinking: {
    model:
      'A sentinel is a named signal whose meaning comes from which variable it is, not from what it says. Exporting one is a promise to callers: "I will keep returning exactly this value for exactly this condition", so export only the conditions callers must branch on.',
    questions: [
      'Will callers need to react differently to this condition (retry, show 404, stop reading)?',
      'Do they need only "which condition", or also data about it (then an error type fits better)?',
      'Am I returning the sentinel itself, or wrapping it with context?',
      'Is there an API contract (like `io.EOF` from `Read`) that requires the bare, unwrapped value?',
      'Am I ready to support this sentinel for as long as the package exists?',
    ],
    approach: [
      'List the conditions callers will branch on, and nothing more.',
      'Declare each as `var ErrX = errors.New("pkg: description")` at package level, with a doc comment.',
      'Return it, or wrap it with `fmt.Errorf("...: %w", ErrX)` when you add context.',
      'Document which functions can return which sentinels.',
      'On the caller side, check with `errors.Is(err, pkg.ErrX)`.',
    ],
    rulesOfThumb: [
      'Use `errors.Is`, not `==`, unless the API promises the bare value; `io.EOF` from `Read` is the classic exception.',
      'Never match on `err.Error()` text; messages are not API and change.',
      'Prefix the message with the package name (`"store: not found"`) so it reads well when printed alone.',
      "Don't wrap `io.EOF` when implementing a Reader; callers compare it with `==`.",
    ],
    misconceptions: [
      {
        myth: 'Two errors with the same message are equal.',
        reality: 'Each `errors.New` call creates a distinct value. Only the same variable matches.',
      },
    ],
    models: ['errors-are-values', 'boundaries-and-contracts', 'reversible-decisions'],
  },
}
