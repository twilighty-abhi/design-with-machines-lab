import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md.ts'

const traceCode = `package main

import (
	"errors"
	"fmt"
)

type Temp struct {
	celsius float64
}

func NewTemp(c float64) (*Temp, error) {
	if c < -273.15 {
		return nil, errors.New("below absolute zero")
	}
	return &Temp{celsius: c}, nil
}

func main() {
	t, err := NewTemp(21.5)
	fmt.Println(t.celsius, err)
	_, err = NewTemp(-300)
	fmt.Println(err)
}`

const H = 'temp1'

export const lesson: Lesson = {
  id: 'l2-structs-constructors',
  moduleId: 'l2-m07-structs',
  title: 'Constructors and useful zero values',
  minutes: 12,
  glossary: ['useful-zero-value', 'zero-value', 'composite-literal', 'functional-options', 'struct'],
  objectives: [
    'Write `NewT` constructor functions that set defaults and validate input',
    'Return `(T, error)` or `(*T, error)` from constructors that can fail',
    'Design types whose zero value is ready to use, including lazily initialized maps',
    'Decide when a type needs a constructor and when the zero value is enough',
  ],
  skills: ['fundamentals', 'data-structures'],
  intro: md(
    "Go has no constructors in the language. There is no `__init__`, no `new Foo(...)` that runs code. A struct literal just sets fields, and any field you don't mention gets its zero value.",
    "Two conventions fill the gap. First, a plain function named **`NewT`** (or `New` when the package has one main type, like `list.New()`) builds a `T` with defaults and checks its inputs. Second, and preferred where possible, design the type so its **zero value is useful**: `var mu sync.Mutex`, `var buf bytes.Buffer` and `var sb strings.Builder` all work without any setup.",
    "Constructors are just functions, so they can return errors, return pointers or values, or have several variants. Methods appear in this lesson only lightly (`func (t *Tally) Add(...)` is a function that receives `t`); module 11 covers them properly.",
  ),
  analogy: md(
    "A useful zero value is a new notebook: open it and start writing. A constructor is a car that must be assembled at the factory: you don't get one by declaring \"a car\"; you get it from the factory, which also refuses to ship one with three wheels.",
  ),
  visual: {
    spec: {
      kind: 'exec',
      props: {
        title: 'A validating constructor',
        code: traceCode,
        steps: [
          { line: 20, note: '`main` calls the constructor with a valid temperature.', frames: [{ func: 'main', vars: [] }] },
          { line: 13, note: '`NewTemp` checks the input before building anything. 21.5 is fine.', frames: [{ func: 'main', vars: [] }, { func: 'NewTemp', vars: [{ name: 'c', type: 'float64', value: '21.5', changed: true }] }] },
          { line: 16, note: 'It builds the struct and returns its address with a nil error. The `Temp` outlives the call, shown on the heap (escape analysis decides for real).', frames: [{ func: 'main', vars: [] }, { func: 'NewTemp', vars: [{ name: 'c', type: 'float64', value: '21.5' }] }], heap: [{ id: H, label: 'Temp', fields: [{ name: 'celsius', type: 'float64', value: '21.5', changed: true }] }] },
          { line: 21, note: '`t` points at the new value and `err` is nil, so it is safe to use `t`.', frames: [{ func: 'main', vars: [{ name: 't', type: '*Temp', value: '0xc000012090', pointsTo: H, changed: true }, { name: 'err', type: 'error', value: '<nil>', changed: true }] }], heap: [{ id: H, label: 'Temp', fields: [{ name: 'celsius', type: 'float64', value: '21.5' }] }], output: '21.5 <nil>\n' },
          { line: 13, note: 'Second call with -300: the check fails...', frames: [{ func: 'main', vars: [{ name: 't', type: '*Temp', value: '0xc000012090', pointsTo: H }, { name: 'err', type: 'error', value: '<nil>' }] }, { func: 'NewTemp', vars: [{ name: 'c', type: 'float64', value: '-300', changed: true }] }], heap: [{ id: H, label: 'Temp', fields: [{ name: 'celsius', type: 'float64', value: '21.5' }] }], output: '21.5 <nil>\n' },
          { line: 14, note: '...so the constructor returns `nil` and an error. No invalid `Temp` ever exists.', frames: [{ func: 'main', vars: [{ name: 't', type: '*Temp', value: '0xc000012090', pointsTo: H }, { name: 'err', type: 'error', value: '<nil>' }] }, { func: 'NewTemp', vars: [{ name: 'c', type: 'float64', value: '-300' }] }], heap: [{ id: H, label: 'Temp', fields: [{ name: 'celsius', type: 'float64', value: '21.5' }] }], output: '21.5 <nil>\n' },
          { line: 23, note: 'The caller checks `err` and reports it.', frames: [{ func: 'main', vars: [{ name: 't', type: '*Temp', value: '0xc000012090', pointsTo: H }, { name: 'err', type: 'error', value: 'below absolute zero', changed: true }] }], heap: [{ id: H, label: 'Temp', fields: [{ name: 'celsius', type: 'float64', value: '21.5' }] }], output: '21.5 <nil>\nbelow absolute zero\n' },
        ],
      },
    },
    caption: md(
      "The constructor is the single gate through which valid values are created: it validates first and only then allocates. Callers must check `err` before using the result. Addresses are illustrative.",
    ),
  },
  internals: md(
    "### Spec guarantees",
    "- Every variable is initialized: a struct's fields get their types' zero values (`0`, `\"\"`, `false`, `nil`). Nothing is ever uninitialized memory.\n- A composite literal sets only the fields you name; the rest are zero.\n- `NewT` has no special meaning to the compiler. It is an ordinary function; the name is convention.\n- Unexported fields (lower-case) cannot be set from other packages, so a type with unexported fields can only be configured through its package's functions. That is how a package forces callers through a validating constructor.",
    "### Which zero values are useful?",
    "- Ready to use: numbers, strings, bools, nil slices (`append`, `len`, `range` all work), `sync.Mutex`, `bytes.Buffer`, `strings.Builder`.\n- **Not** ready: nil maps (writes panic), nil channels (block forever), nil pointers and func fields (calling or dereferencing panics).",
    "### gc implementation detail",
    "Returning `&T{...}` from a constructor is free of any \"dangling pointer\" risk; escape analysis puts the value on the heap if it outlives the call. If the constructor is inlined into a caller that doesn't let the value escape, it may stay on the stack.",
  ),
  deepDive: md(
    "### Value or pointer from a constructor?",
    "Return `T` for small value-like types (`time.Date` returns `time.Time`). Return `*T` for types with identity or internal state that must not be copied (`bufio.NewReader` returns `*bufio.Reader`). The value vs pointer semantics lesson develops this.",
    "### Lazy initialization",
    "A type can make a nil map field harmless by creating the map on first write, so the zero value works:",
    fence(`func (t *Tally) Add(k string) {
	if t.counts == nil {
		t.counts = make(map[string]int)
	}
	t.counts[k]++
}`),
    "Reads need no check at all, because reading a nil map returns zero values.",
    "### Many optional settings",
    "When a constructor would need many optional parameters, common patterns are a config struct (`NewServer(Config{Addr: \":80\"})`, where zero fields mean \"default\") or functional options (`NewServer(addr, WithTimeout(5*time.Second))`). Start with the simplest that works.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"errors"
	"fmt"
	"strings"
	"time"
)

type Server struct {
	Addr    string
	Timeout time.Duration
	MaxConn int
}

func NewServer(addr string) *Server {
	return &Server{Addr: addr, Timeout: 30 * time.Second, MaxConn: 100}
}

type Email struct {
	user, domain string
}

func ParseEmail(s string) (Email, error) {
	user, domain, ok := strings.Cut(s, "@")
	if !ok || user == "" || domain == "" {
		return Email{}, errors.New("invalid email: " + s)
	}
	return Email{user: user, domain: strings.ToLower(domain)}, nil
}

type Tally struct {
	counts map[string]int
	total  int
}

func (t *Tally) Add(k string) {
	if t.counts == nil {
		t.counts = make(map[string]int)
	}
	t.counts[k]++
	t.total++
}

func main() {
	s := NewServer(":8080")
	fmt.Println(s.Addr, s.Timeout, s.MaxConn)

	e, err := ParseEmail("ann@Example.COM")
	fmt.Println(e.user, e.domain, err)
	_, err = ParseEmail("nobody")
	fmt.Println(err)

	var t Tally
	t.Add("x")
	t.Add("x")
	fmt.Println(t.counts["x"], t.total)

	var sb strings.Builder
	sb.WriteString("zero ")
	sb.WriteString("value")
	fmt.Println(sb.String())
}`,
    expectedOutput: `:8080 30s 100
ann example.com <nil>
invalid email: nobody
2 2
zero value`,
  },
  walkthrough: [
    { lines: [16, 18], text: "`NewServer` supplies defaults. A bare `Server{Addr: \":8080\"}` would have a zero timeout and zero connection limit, which probably isn't what anyone means." },
    { lines: [24, 30], text: "`ParseEmail` validates and normalizes, returning `(Email, error)`. On failure it returns the zero `Email` and a non-nil error." },
    { lines: [46, 47], text: "Callers get a fully configured server from one call." },
    { lines: [49, 52], text: "Always check `err`. The invalid input never produces a half-built `Email`." },
    { lines: [37, 43], text: "`Tally` creates its map on first use, so its zero value works." },
    { lines: [54, 57], text: "`var t Tally` needs no constructor at all. `t.Add` is shorthand for `(&t).Add`." },
    { lines: [59, 62], text: "`strings.Builder` is a standard library type designed the same way: declare it and start writing." },
  ],
  mistakes: [
    {
      title: 'A zero value with a nil map',
      wrong: `type Index struct {
	words map[string][]int
}

var idx Index
idx.words["go"] = []int{1} // nil map write`,
      right: `func NewIndex() *Index {
	return &Index{words: make(map[string][]int)}
}
// or initialize lazily on first write`,
      explanation: md(
        "The struct's zero value holds a nil map, and writing to it panics:",
        fence(`panic: assignment to entry in nil map`, 'text'),
        "Either provide a constructor that makes the map, or initialize it lazily so the zero value is usable. Document which one callers must use.",
      ),
    },
    {
      title: 'Bypassing the constructor and losing defaults',
      wrong: `s := &Server{Addr: ":8080"} // Timeout 0, MaxConn 0`,
      right: `s := NewServer(":8080")`,
      explanation: "Nothing fails at compile time; the server just has no timeout and refuses every connection. If a type has meaningful defaults, either make zero mean \"use the default\" inside the code that reads the field, or steer callers to `NewT`.",
    },
    {
      title: 'Returning a usable-looking value together with an error',
      wrong: `func NewTemp(c float64) (*Temp, error) {
	t := &Temp{celsius: c}
	if c < -273.15 {
		return t, errors.New("below absolute zero")
	}
	return t, nil
}`,
      right: `func NewTemp(c float64) (*Temp, error) {
	if c < -273.15 {
		return nil, errors.New("below absolute zero")
	}
	return &Temp{celsius: c}, nil
}`,
      explanation: "Callers who forget to check `err` would carry on with an invalid value. Convention: when `err != nil`, the other results are zero values (nil, empty struct) unless documented otherwise.",
    },
  ],
  bestPractices: [
    "Make the zero value useful when you can; it removes a whole class of \"forgot to initialize\" bugs.",
    "Name constructors `NewT` (or `New` for a package's main type) and put defaults and validation there.",
    "Return an error from constructors that can reject input, and zero values alongside it.",
    "Initialize maps lazily on write, or in the constructor; never leave a writable nil map in a zero value without one of these.",
    "Don't add a constructor that only copies its arguments into fields; a keyed literal says the same thing.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'Which fields keep their zero values? What does this print?',
      code: `package main

import "fmt"

type Config struct {
	Name    string
	Retries int
	Verbose bool
	Tags    []string
	Limits  map[string]int
}

func NewConfig(name string) Config {
	return Config{Name: name, Retries: 3}
}

func main() {
	c := NewConfig("api")
	c.Tags = append(c.Tags, "v1")
	fmt.Println(c.Name, c.Retries, c.Verbose, c.Tags, c.Limits == nil, len(c.Limits))
}`,
      answer: 'api 3 false [v1] true 0',
      explanation: "Unnamed fields are zero: `Verbose` false, `Tags` nil (and `append` to nil works), `Limits` nil (reading `len` of a nil map is fine; only writes panic).",
    },
    {
      kind: 'mcq',
      prompt: 'Which standard library type is NOT usable as its zero value without initialization?',
      options: ['`sync.Mutex`', '`bytes.Buffer`', '`map[string]int`', '`strings.Builder`'],
      answer: 2,
      explanation: "A nil map can be read but writing to it panics. The other three are explicitly designed so `var x T` is ready to use.",
    },
    {
      kind: 'findbug',
      prompt: 'This constructor can hand callers an invalid value. Click the line that should change.',
      code: `func NewPercent(v int) (Percent, error) {
	p := Percent{value: v}
	if v < 0 || v > 100 {
		return p, fmt.Errorf("percent out of range: %d", v)
	}
	return p, nil
}`,
      bugLines: [4],
      explanation: "On failure it returns the out-of-range `p`. Return the zero value instead: `return Percent{}, fmt.Errorf(...)`, so ignoring the error can't produce an invalid percent.",
    },
  ],
  exercises: [
    {
      id: 'l2-structs-constructors-ex1',
      title: 'A validating constructor',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Implement `NewInterval(start, end int) (Interval, error)`:",
        "- if `start > end`, return the zero `Interval` and a non-nil error\n- otherwise return `Interval{Start: start, End: end}` and `nil`",
        "Then implement `Overlaps(a, b Interval) bool`, true when the closed intervals share at least one point (`[1,3]` and `[3,5]` overlap).",
      ),
      starter: `package main

import (
	"fmt"
)

type Interval struct {
	Start, End int
}

func NewInterval(start, end int) (Interval, error) {
	// TODO: validate, then build
	return Interval{}, nil
}

func Overlaps(a, b Interval) bool {
	// TODO
	return false
}

func main() {
	a, _ := NewInterval(1, 3)
	b, _ := NewInterval(3, 5)
	fmt.Println(Overlaps(a, b))
}`,
      solution: `package main

import (
	"errors"
	"fmt"
)

type Interval struct {
	Start, End int
}

func NewInterval(start, end int) (Interval, error) {
	if start > end {
		return Interval{}, errors.New("interval start after end")
	}
	return Interval{Start: start, End: end}, nil
}

func Overlaps(a, b Interval) bool {
	return a.Start <= b.End && b.Start <= a.End
}

func main() {
	a, _ := NewInterval(1, 3)
	b, _ := NewInterval(3, 5)
	fmt.Println(Overlaps(a, b))
}`,
      hints: [
        "Check `start > end` first and return `Interval{}, errors.New(...)`.",
        "Two closed intervals overlap when each starts no later than the other ends.",
        "`a.Start <= b.End && b.Start <= a.End`.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import "testing"

func TestNewInterval(t *testing.T) {
	iv, err := NewInterval(2, 7)
	if err != nil || iv != (Interval{2, 7}) {
		t.Fatalf("NewInterval(2, 7) = %v, %v", iv, err)
	}
	if iv, err := NewInterval(4, 4); err != nil || iv != (Interval{4, 4}) {
		t.Fatalf("NewInterval(4, 4) = %v, %v", iv, err)
	}
	iv, err = NewInterval(5, 1)
	if err == nil {
		t.Fatal("NewInterval(5, 1) should fail")
	}
	if iv != (Interval{}) {
		t.Fatalf("on error, want zero Interval, got %v", iv)
	}
}

func TestOverlaps(t *testing.T) {
	cases := []struct {
		a, b Interval
		want bool
	}{
		{Interval{1, 3}, Interval{3, 5}, true},
		{Interval{1, 2}, Interval{3, 5}, false},
		{Interval{0, 10}, Interval{4, 5}, true},
		{Interval{6, 8}, Interval{1, 5}, false},
	}
	for _, c := range cases {
		if got := Overlaps(c.a, c.b); got != c.want {
			t.Errorf("Overlaps(%v, %v) = %v, want %v", c.a, c.b, got, c.want)
		}
	}
}`,
      },
      expectedOutputDescription: '`TestNewInterval` and `TestOverlaps` pass.',
    },
    {
      id: 'l2-structs-constructors-ex2',
      title: 'Make the zero value work',
      kind: 'debug',
      difficulty: 'easy',
      prompt: md(
        "`Votes` should be usable without a constructor: `var v Votes; v.Cast(\"go\")`. The starter panics on the first `Cast`. Fix `Cast` so the zero value works. `Count` must also work on a zero `Votes` (it already does; make sure it still does).",
      ),
      starter: `package main

import "fmt"

type Votes struct {
	byName map[string]int
}

func (v *Votes) Cast(name string) {
	v.byName[name]++
}

func (v *Votes) Count(name string) int {
	return v.byName[name]
}

func main() {
	var v Votes
	v.Cast("go")
	v.Cast("go")
	fmt.Println(v.Count("go"), v.Count("rust"))
}`,
      solution: `package main

import "fmt"

type Votes struct {
	byName map[string]int
}

func (v *Votes) Cast(name string) {
	if v.byName == nil {
		v.byName = make(map[string]int)
	}
	v.byName[name]++
}

func (v *Votes) Count(name string) int {
	return v.byName[name]
}

func main() {
	var v Votes
	v.Cast("go")
	v.Cast("go")
	fmt.Println(v.Count("go"), v.Count("rust"))
}`,
      hints: [
        "The zero `Votes` has a nil map; writing to it panics.",
        "Create the map the first time `Cast` needs it.",
        "`if v.byName == nil { v.byName = make(map[string]int) }`. Reads from a nil map are already safe.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import "testing"

func TestVotesZeroValue(t *testing.T) {
	var v Votes
	if got := v.Count("go"); got != 0 {
		t.Fatalf("zero Votes Count = %d, want 0", got)
	}
	v.Cast("go")
	v.Cast("go")
	v.Cast("zig")
	if v.Count("go") != 2 || v.Count("zig") != 1 || v.Count("c") != 0 {
		t.Fatalf("counts wrong: go=%d zig=%d c=%d", v.Count("go"), v.Count("zig"), v.Count("c"))
	}
}`,
      },
      expectedOutputDescription: '`TestVotesZeroValue` passes.',
    },
  ],
  summary: [
    'Go has no language constructors; `NewT` functions are a naming convention.',
    'Constructors set defaults and validate; failing ones return zero values plus an error.',
    'Prefer types whose zero value is ready to use (nil slices, mutexes, builders).',
    'Nil maps in a zero value must be initialized by a constructor or lazily on first write.',
  ],
  furtherReading: [
    { title: 'Effective Go: Constructors and composite literals', url: 'https://go.dev/doc/effective_go#composite_literals', kind: 'official' },
    { title: 'Effective Go: Allocation with new (useful zero values)', url: 'https://go.dev/doc/effective_go#allocation_new', kind: 'official' },
    { title: 'Language spec: The zero value', url: 'https://go.dev/ref/spec#The_zero_value', kind: 'spec' },
    { title: 'Uber Go Style Guide', url: 'https://github.com/uber-go/guide/blob/master/style.md', kind: 'repo' },
  ],
  thinking: {
    model:
      'Every Go type is created at least once without your code running, as a zero value (`var x T`, a new field, a missing map entry). So design starts from "what does the zero value mean?", and a constructor is only for what the zero value cannot express: required inputs, validation and defaults that are not zero.',
    questions: [
      'If someone writes `var x T` or `T{}`, does it work, fail loudly, or silently misbehave?',
      'Which fields are required, and which have defaults that are not the zero value?',
      'Can construction fail? Then the constructor returns an error.',
      'Should callers share one instance (return `*T`) or get independent copies (return `T`)?',
      'Can I lazily initialize the missing pieces, such as a map, on first use instead?',
    ],
    approach: [
      'List the fields and write down what the zero value of each means.',
      'For each field whose zero value is wrong, decide: make zero mean the default (`timeout == 0` means 30s), initialize lazily, or require a constructor.',
      'If a constructor is needed, name it `NewT` (or `New`), validate inputs, and return `(T, error)` or `(*T, error)`.',
      'On error, return the zero value or nil, never a half-built object.',
      'If zero is not usable and the type is exported, document that callers must use `NewT`, and consider unexported fields so a literal cannot bypass it.',
    ],
    rulesOfThumb: [
      'Prefer useful zero values (like `sync.Mutex`, `bytes.Buffer`); add a constructor only when you must.',
      'A nil map field is the classic zero-value trap: create it in a constructor or lazily in the first write method.',
      'Return `*T` from constructors of types with identity, locks or large state; return `T` for small value types.',
      'More than three or four optional parameters usually means an options struct, not more constructor variants.',
    ],
    misconceptions: [
      {
        myth: '`NewT` is a special constructor the language calls for you.',
        reality: 'It is an ordinary function and a naming convention. Nothing stops callers writing `T{}` and skipping it.',
      },
      {
        myth: 'A zero value is just an uninitialized object that must be filled in before use.',
        reality: 'In well-designed Go the zero value is a valid, ready state, and many standard types are built that way.',
      },
    ],
    models: ['zero-value-useful', 'invariants-first'],
  },
}
