import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md.ts'

export const lesson: Lesson = {
  id: 'l2-receivers-choosing',
  moduleId: 'l2-m11-pointer-receivers',
  title: 'Choosing a receiver type',
  minutes: 10,
  glossary: ['pointer-receiver', 'value-receiver', 'receiver', 'copylocks', 'method-set'],
  objectives: [
    'Apply a checklist to choose value or pointer receivers: mutation, no-copy fields, size, reference kinds',
    'Keep receivers consistent per type, and predict the effect on method sets and interfaces',
    'Recognize when `fmt` will or won\'t call a pointer-receiver `String` method',
    'Spot copied locks with `go vet`\'s copylocks check',
  ],
  skills: ['fundamentals', 'interfaces'],
  intro: md(
    "Every method you write forces a choice: `func (t T) M()` or `func (t *T) M()`. The previous lesson showed what each does. This one is about deciding, quickly and consistently, so that your types behave predictably for their users.",
    "The choice is not a micro-optimization. It decides whether methods can change the value, whether the value may be copied, which interfaces the type satisfies (`T` vs `*T` method sets), and what `fmt.Println(x)` prints. Getting it wrong produces silent bugs (lost updates, copied mutexes) rather than compile errors.",
  ),
  analogy: md(
    "A value receiver is a photocopy handed to a clerk: they can read it and hand back a new document, but they can't change your original. A pointer receiver is handing over the original file. Things like a signed contract (a mutex, a live connection) must never be photocopied, only passed around as the original.",
  ),
  visual: {
    spec: {
      kind: 'interface',
      props: {
        interfaces: [
          { name: 'fmt.Stringer', methods: [{ sig: 'String() string' }] },
          { name: 'Pusher', methods: [{ sig: 'Push(v int)' }] },
        ],
        types: [
          { name: 'Point', methods: [{ sig: 'String() string', receiver: 'value' }, { sig: 'Add(q Point) Point', receiver: 'value' }] },
          { name: 'Stack', methods: [{ sig: 'Push(v int)', receiver: 'pointer' }, { sig: 'String() string', receiver: 'pointer' }] },
        ],
      },
    },
    caption: md(
      "`Point` uses value receivers, so both `Point` and `*Point` satisfy `fmt.Stringer`. `Stack` uses pointer receivers (it mutates), so only `*Stack` satisfies `Pusher` and `fmt.Stringer`; a plain `Stack` value does not. Connect each type (and its pointer) to the interfaces to see the method-set rule your receiver choice creates.",
    ),
  },
  internals: md(
    "### The checklist (from the Go Code Review Comments)",
    "Go down the list; the first \"yes\" decides.",
    "1. **Is the type a map, func or chan?** Use a value; it already refers to shared data, so methods that add map entries still work. For a slice type, use a value unless the method reslices or appends (then a pointer).\n2. **Does the method modify the receiver?** Use a pointer.\n3. **Does the type contain something that must not be copied?** (`sync.Mutex`, `sync.WaitGroup`, `atomic.Int64`, `strings.Builder`, a `noCopy` guard) Use a pointer.\n4. **Is the type large?** A struct or array that is expensive to copy (think: \"would I pass all these fields as arguments?\") gets a pointer.\n5. **Is it a small, value-like type?** (`time.Time`-style structs, `type Celsius float64`, a `Point` with no pointer fields) Use a value.\n6. **Still unsure?** Use a pointer.",
    "Then the **consistency rule**: once one method needs a pointer receiver, make them all pointer receivers.",
    "### Spec facts behind the checklist",
    "- The method set of `T` contains only value-receiver methods; `*T` contains both. So pointer receivers mean only `*T` satisfies interfaces requiring those methods.\n- Calling a method copies the receiver argument, exactly like any parameter: a value receiver gets a copy of the entire struct, including any mutex inside it.\n- `x.M()` with a pointer-receiver `M` is allowed on addressable `x` (Go inserts `&x`), so call sites look the same either way.",
    "### Tooling",
    "`go vet`'s `copylocks` analyzer reports value receivers (and parameters, assignments, range variables) that copy a type containing a `sync.Locker`. Recorded with Go 1.27.5 for `func (h Hits) Count(page string) int` where `Hits` has a `sync.Mutex` field:",
    fence(`main.go:17:9: Count passes lock by value: play.Hits contains sync.Mutex`, 'text'),
  ),
  deepDive: md(
    "### What fmt prints",
    "`fmt` calls `String()` only if the value it receives has that method in its method set. With a pointer-receiver `String`, `fmt.Println(c)` gets a `Counter` value (whose method set lacks `String`) and prints the raw fields; `fmt.Println(&c)` uses your method:",
    fence(`func (c *Counter) String() string { return fmt.Sprintf("count=%d", c.n) }

c := Counter{3}
fmt.Println(c, &c) // {3} count=3`),
    "A read-only method like `String` on a value-semantic type is a good fit for a value receiver precisely so it works for both.",
    "### Value receivers and concurrency",
    "A value receiver works on a snapshot, which can be a feature: a method can't race with itself on fields it only reads from its copy. But copying a struct while another goroutine writes it is itself a race. If a type is shared between goroutines, it should have pointer receivers and internal locking.",
    "### Large structs: how large?",
    "There is no fixed threshold, and copying a few dozen bytes is very cheap (often cheaper than the pointer indirection and a possible heap escape). Treat size as a tie-breaker, not the main criterion, and measure when it matters.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"sync"
)

type Point struct{ X, Y float64 }

func (p Point) Add(q Point) Point {
	return Point{p.X + q.X, p.Y + q.Y}
}

func (p Point) String() string {
	return fmt.Sprintf("(%g, %g)", p.X, p.Y)
}

type Set map[string]struct{}

func (s Set) Add(v string) { s[v] = struct{}{} }

func (s Set) Has(v string) bool {
	_, ok := s[v]
	return ok
}

type Stack struct{ items []int }

func (s *Stack) Push(v int) { s.items = append(s.items, v) }

func (s *Stack) Pop() int {
	v := s.items[len(s.items)-1]
	s.items = s.items[:len(s.items)-1]
	return v
}

func (s *Stack) Len() int { return len(s.items) }

type Hits struct {
	mu sync.Mutex
	n  map[string]int
}

func (h *Hits) Record(page string) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.n == nil {
		h.n = make(map[string]int)
	}
	h.n[page]++
}

func (h *Hits) Count(page string) int {
	h.mu.Lock()
	defer h.mu.Unlock()
	return h.n[page]
}

func main() {
	p := Point{1, 2}.Add(Point{3, 4})
	fmt.Println(p, &p)

	s := Set{}
	s.Add("go")
	fmt.Println(s.Has("go"), s.Has("rust"))

	var st Stack
	st.Push(1)
	st.Push(2)
	fmt.Println(st.Pop(), st.Len())

	h := &Hits{}
	var wg sync.WaitGroup
	for range 50 {
		wg.Go(func() { h.Record("/") })
	}
	wg.Wait()
	fmt.Println(h.Count("/"))
}`,
    expectedOutput: `(4, 6) (4, 6)
true false
2 1
50`,
  },
  walkthrough: [
    { lines: [8, 16], text: "`Point` is small and value-like: methods return new values instead of mutating. Value receivers mean both `p` and `&p` print through `String`." },
    { lines: [18, 25], text: "`Set` is a map type. A value receiver still mutates the shared table, so `*Set` would add nothing but noise." },
    { lines: [27, 37], text: "`Stack` mutates its slice field (append and reslice change the header), so all three methods use pointer receivers, including the read-only `Len`, for consistency." },
    { lines: [39, 57], text: "`Hits` contains a `sync.Mutex`, which must never be copied: pointer receivers only. The map is created lazily under the lock." },
    { lines: [67, 70], text: "Call sites look the same for both kinds: `st.Push(1)` automatically becomes `(&st).Push(1)` because `st` is addressable." },
    { lines: [72, 78], text: "50 goroutines share one `*Hits`. Every call locks the same mutex, so the count is exactly 50." },
  ],
  mistakes: [
    {
      title: 'A value receiver on a type with a mutex',
      wrong: `func (h Hits) Count(page string) int {
	h.mu.Lock() // locks a copy of the mutex
	defer h.mu.Unlock()
	return h.n[page]
}`,
      right: `func (h *Hits) Count(page string) int {
	h.mu.Lock()
	defer h.mu.Unlock()
	return h.n[page]
}`,
      explanation: md(
        "Each call copies the struct, mutex included, so the lock protects nothing (and copying it while another goroutine holds it is a race). It compiles; `go vet` reports:",
        fence(`main.go:17:9: Count passes lock by value: play.Hits contains sync.Mutex`, 'text'),
      ),
    },
    {
      title: 'Mixed receivers breaking interface satisfaction',
      wrong: `func (c *Counter) String() string { ... }

var s fmt.Stringer = Counter{}`,
      right: `var s fmt.Stringer = &Counter{}
// or give String a value receiver if Counter is value-like`,
      explanation: md(
        "A `Counter` value's method set doesn't include pointer-receiver methods:",
        fence(`./main.go:26:23: cannot use Counter{} (value of struct type Counter) as fmt.Stringer value in variable declaration: Counter does not implement fmt.Stringer (method String has pointer receiver)`, 'text'),
      ),
    },
    {
      title: 'Pointer receivers on map, func or chan types',
      wrong: `type Registry map[string]Handler

func (r *Registry) Add(name string, h Handler) {
	(*r)[name] = h
}`,
      right: `func (r Registry) Add(name string, h Handler) {
	r[name] = h
}`,
      explanation: "Maps already refer to shared data, so a pointer adds an extra dereference and awkward syntax for no benefit. (A pointer is only needed if the method must replace the whole map, e.g. lazily create it.)",
    },
  ],
  bestPractices: [
    "Default to pointer receivers for types with mutable state; value receivers for small immutable value types.",
    "Never use value receivers on structs containing mutexes, wait groups, atomics or builders.",
    "Be consistent: one receiver kind per type.",
    "Use value receivers on map, func and chan types; slice types need pointers only when methods change the slice header.",
    "Run `go vet` regularly; copylocks catches the most dangerous mistake.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: '`String` has a pointer receiver. What does this print?',
      code: `package main

import "fmt"

type Counter struct{ n int }

func (c *Counter) Inc() { c.n++ }

func (c *Counter) String() string { return fmt.Sprintf("count=%d", c.n) }

func main() {
	var c Counter
	c.Inc()
	c.Inc()
	fmt.Println(c, &c)
	fmt.Printf("%v %s\\n", c.n, &c)
}`,
      answer: `{2} count=2
2 count=2`,
      explanation: "`c.Inc()` works on the addressable `c`. `fmt.Println(c)` receives a `Counter` value, whose method set lacks the pointer-receiver `String`, so it prints the fields `{2}`. `&c` is a `*Counter` and uses `String`.",
    },
    {
      kind: 'mcq',
      prompt: 'Which type should use value receivers?',
      options: [
        'A `Cache` struct with a `sync.RWMutex` and a map',
        'A `Money` struct `{Cents int64; Currency string}` whose methods return new values',
        'A `Parser` that advances a position field as it reads',
        'A `Buffer` struct wrapping a `strings.Builder`',
      ],
      answer: 1,
      explanation: "`Money` is small, immutable and value-like. The others mutate state or contain types that must not be copied.",
    },
    {
      kind: 'findbug',
      prompt: 'Under concurrent use, `Total` sometimes returns stale or racy results and `go vet` complains. Click the line to fix.',
      code: `type Ledger struct {
	mu    sync.Mutex
	total int
}

func (l *Ledger) Add(n int) {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.total += n
}

func (l Ledger) Total() int {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.total
}`,
      bugLines: [12],
      explanation: "`Total` has a value receiver, so each call copies the whole `Ledger` (mutex included) without holding the real lock. Use `func (l *Ledger) Total() int`, consistent with `Add`.",
    },
  ],
  exercises: [
    {
      id: 'l2-receivers-choosing-ex1',
      title: 'Fix the thermostat',
      kind: 'debug',
      difficulty: 'easy',
      prompt: md(
        "`Thermostat` is shared between goroutines. `Set` records the new target and its history; `Target` and `History` read them. The test sets temperatures from 20 goroutines and then checks the target and the history length, but nothing seems to stick. Fix the receivers.",
      ),
      starter: `package main

import (
	"fmt"
	"slices"
	"sync"
)

type Thermostat struct {
	mu      sync.Mutex
	target  float64
	history []float64
}

func (t Thermostat) Set(v float64) {
	t.mu.Lock()
	defer t.mu.Unlock()
	t.target = v
	t.history = append(t.history, v)
}

func (t Thermostat) Target() float64 {
	t.mu.Lock()
	defer t.mu.Unlock()
	return t.target
}

func (t Thermostat) History() []float64 {
	t.mu.Lock()
	defer t.mu.Unlock()
	return slices.Clone(t.history)
}

func main() {
	var t Thermostat
	t.Set(21.5)
	fmt.Println(t.Target(), len(t.History()))
}`,
      solution: `package main

import (
	"fmt"
	"slices"
	"sync"
)

type Thermostat struct {
	mu      sync.Mutex
	target  float64
	history []float64
}

func (t *Thermostat) Set(v float64) {
	t.mu.Lock()
	defer t.mu.Unlock()
	t.target = v
	t.history = append(t.history, v)
}

func (t *Thermostat) Target() float64 {
	t.mu.Lock()
	defer t.mu.Unlock()
	return t.target
}

func (t *Thermostat) History() []float64 {
	t.mu.Lock()
	defer t.mu.Unlock()
	return slices.Clone(t.history)
}

func main() {
	var t Thermostat
	t.Set(21.5)
	fmt.Println(t.Target(), len(t.History()))
}`,
      hints: [
        "`Set` modifies the receiver; with a value receiver it modifies a copy.",
        "The type contains a `sync.Mutex`, so no method may copy it.",
        "Change all three receivers to `*Thermostat` (consistency rule).",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"sync"
	"testing"
)

func TestThermostat(t *testing.T) {
	th := &Thermostat{}
	var wg sync.WaitGroup
	for i := range 20 {
		wg.Go(func() { th.Set(float64(i)) })
	}
	wg.Wait()
	if got := len(th.History()); got != 20 {
		t.Fatalf("history has %d entries, want 20", got)
	}
	th.Set(21.5)
	if got := th.Target(); got != 21.5 {
		t.Fatalf("Target() = %v, want 21.5", got)
	}
	h := th.History()
	h[0] = -100
	if th.History()[0] == -100 {
		t.Fatal("History must return a copy")
	}
}`,
      },
      expectedOutputDescription: '`TestThermostat` passes.',
    },
  ],
  summary: [
    'Pointer receiver if the method mutates, the type must not be copied, or it is large; when unsure, pointer.',
    'Value receiver for small value-like types and for map, func and chan types.',
    'Keep one receiver kind per type; it determines whether T or only *T satisfies interfaces.',
    'fmt only uses a pointer-receiver String when given a pointer.',
    'go vet copylocks flags value receivers that copy a mutex.',
  ],
  furtherReading: [
    { title: 'Go Code Review Comments: Receiver Type', url: 'https://go.dev/wiki/CodeReviewComments#receiver-type', kind: 'official' },
    { title: 'Go FAQ: Should I define methods on values or pointers?', url: 'https://go.dev/doc/faq#methods_on_values_or_pointers', kind: 'official' },
    { title: 'Language spec: Method sets', url: 'https://go.dev/ref/spec#Method_sets', kind: 'spec' },
    { title: 'copylocks analyzer', url: 'https://pkg.go.dev/golang.org/x/tools/go/analysis/passes/copylock', kind: 'package' },
  ],
  thinking: {
    model:
      'Choose the receiver per type, not per method. Ask once "is this type a value you can photocopy freely, or a thing with identity and state?"; the answer fixes every receiver, and the method set and interface behaviour follow from it.',
    questions: [
      'Does any method need to change the receiver?',
      'Does the type contain a lock, an atomic, a `strings.Builder` or anything else that must not be copied?',
      'Is the struct large enough that copying it on every call is a cost worth noticing?',
      'Is the type itself a map, func or chan, which already shares its data through a value?',
      'Which interfaces should this type satisfy, and will callers store `T` or `*T` in them?',
    ],
    approach: [
      'Run the checklist in order: mutation, no-copy fields, size. Any yes means pointer receivers.',
      'Otherwise, for a small immutable value type (like `time.Time`), use value receivers.',
      'Apply the one choice to every method on the type, including `String` and `Error`.',
      'Check the consequences: with pointer receivers, only `*T` satisfies interfaces and `fmt` needs a pointer to use your `String`.',
      'Run `go vet` so copylocks catches any value receiver that copies a mutex.',
    ],
    rulesOfThumb: [
      'When unsure, use a pointer receiver; it is the safer default for structs with state.',
      'Mixing receiver kinds on one type is a smell; the only common exception is a type whose methods are all reads on a small value.',
      'Map, func and chan types get value receivers; a pointer to them adds nothing.',
      'Size alone rarely decides it: a struct of a few words is fine by value; copying hundreds of bytes in a hot loop is not.',
    ],
    misconceptions: [
      {
        myth: 'Pointer receivers are an optimization you add for speed.',
        reality: 'They are mainly about semantics: whether methods can mutate, whether copying is safe, and which interfaces the type satisfies.',
      },
    ],
    models: ['one-owner-per-resource', 'small-interfaces', 'name-the-tradeoff'],
  },
}
