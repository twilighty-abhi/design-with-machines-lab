import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md.ts'

const traceCode = `package main

import "fmt"

type Counter struct {
	n int
}

func incValue(c Counter) {
	c.n++
}

func incPointer(c *Counter) {
	c.n++
}

func newCounter(start int) *Counter {
	return &Counter{n: start}
}

func main() {
	var c Counter
	incValue(c)
	incPointer(&c)
	h := newCounter(5)
	incPointer(h)
	fmt.Println(c.n, h.n)
}`

const C = '0xc000012080' // main's c
const H = 'counter1' // heap object id

export const lesson: Lesson = {
  id: 'l2-pointers',
  moduleId: 'l2-m10-pointers',
  title: 'Pointers',
  minutes: 25,
  glossary: ['pointer', 'address-operator', 'nil', 'new', 'escape-analysis', 'pass-by-value'],
  objectives: [
    'Use & to take an address and * to read or write through a pointer',
    'Pass a pointer so a function can modify the caller\'s variable',
    'Recognize nil pointers and the panic that dereferencing one causes',
    'Create values with new(T), new(expr) (Go 1.26+) and &T{...}',
    'Explain escape analysis and read `go build -gcflags=-m` output',
  ],
  skills: ['fundamentals', 'performance'],
  intro: md(
    "A pointer holds the address of a variable. `&x` takes the address, `*p` reaches the variable at that address. Go is strictly pass-by-value, so pointers are how a function gets to modify *your* variable instead of its own copy, and how large structs are shared without copying.",
    "Go keeps pointers but removes what makes them dangerous in C: there is **no pointer arithmetic**, memory is garbage-collected so a pointer can never dangle, and returning the address of a local variable is perfectly safe. The compiler, not you, decides whether a variable lives on the stack or the heap.",
  ),
  analogy: md(
    "A variable is a house; a pointer is its street address written on a card. Copying the card is cheap and every copy leads to the same house. A nil pointer is a blank card: you can hold it and compare it, but trying to walk to it gets you nowhere (a panic).",
  ),
  visual: {
    spec: {
      kind: 'exec',
      props: {
        title: 'Value parameter vs pointer parameter, and a pointer to a heap object',
        code: traceCode,
        steps: [
          {
            line: 22,
            note: '`var c Counter` gives a zero-valued struct in `main`\'s frame.',
            frames: [{ func: 'main', vars: [{ name: 'c', type: 'Counter', value: '{0}', addr: C, changed: true }] }],
          },
          {
            line: 9,
            note: '`incValue(c)` **copies** `c` into the parameter. The callee\'s `c` is a different variable at a different address.',
            frames: [
              { func: 'main', vars: [{ name: 'c', type: 'Counter', value: '{0}', addr: C }] },
              { func: 'incValue', vars: [{ name: 'c', type: 'Counter', value: '{0}', addr: '0xc00001e0b8', changed: true }] },
            ],
          },
          {
            line: 10,
            note: 'The increment changes only the copy...',
            frames: [
              { func: 'main', vars: [{ name: 'c', type: 'Counter', value: '{0}', addr: C }] },
              { func: 'incValue', vars: [{ name: 'c', type: 'Counter', value: '{1}', addr: '0xc00001e0b8', changed: true }] },
            ],
          },
          {
            line: 24,
            note: '...and is lost when `incValue` returns. Now `incPointer(&c)` passes the **address** of `main`\'s `c` (the pointer itself is still copied, but it points at the original).',
            frames: [
              { func: 'main', vars: [{ name: 'c', type: 'Counter', value: '{0}', addr: C }] },
              { func: 'incPointer', vars: [{ name: 'c', type: '*Counter', value: C, pointsTo: C, changed: true }] },
            ],
          },
          {
            line: 14,
            note: '`c.n++` through a pointer is `(*c).n++`: it modifies `main`\'s variable.',
            frames: [
              { func: 'main', vars: [{ name: 'c', type: 'Counter', value: '{1}', addr: C, changed: true }] },
              { func: 'incPointer', vars: [{ name: 'c', type: '*Counter', value: C, pointsTo: C }] },
            ],
          },
          {
            line: 18,
            note: '`newCounter` creates a `Counter` and returns its address. The value must outlive this frame, so in this model it lives on the **heap**. (Escape analysis makes the real decision; see Internals.)',
            frames: [
              { func: 'main', vars: [{ name: 'c', type: 'Counter', value: '{1}', addr: C }] },
              { func: 'newCounter', vars: [{ name: 'start', type: 'int', value: '5' }] },
            ],
            heap: [{ id: H, label: 'Counter', fields: [{ name: 'n', type: 'int', value: '5', changed: true }] }],
          },
          {
            line: 25,
            note: 'The frame of `newCounter` is gone, but the `Counter` is still reachable through `h`. No dangling pointer is possible in Go.',
            frames: [{ func: 'main', vars: [
              { name: 'c', type: 'Counter', value: '{1}', addr: C },
              { name: 'h', type: '*Counter', value: '0xc000014090', pointsTo: H, changed: true },
            ] }],
            heap: [{ id: H, label: 'Counter', fields: [{ name: 'n', type: 'int', value: '5' }] }],
          },
          {
            line: 14,
            note: '`incPointer(h)` copies the pointer `h`; both copies lead to the same heap object, which is incremented.',
            frames: [
              { func: 'main', vars: [
                { name: 'c', type: 'Counter', value: '{1}', addr: C },
                { name: 'h', type: '*Counter', value: '0xc000014090', pointsTo: H },
              ] },
              { func: 'incPointer', vars: [{ name: 'c', type: '*Counter', value: '0xc000014090', pointsTo: H }] },
            ],
            heap: [{ id: H, label: 'Counter', fields: [{ name: 'n', type: 'int', value: '6', changed: true }] }],
          },
          {
            line: 27,
            note: 'The value-parameter call had no effect, the pointer calls did: `1 6`.',
            frames: [{ func: 'main', vars: [
              { name: 'c', type: 'Counter', value: '{1}', addr: C },
              { name: 'h', type: '*Counter', value: '0xc000014090', pointsTo: H },
            ] }],
            heap: [{ id: H, label: 'Counter', fields: [{ name: 'n', type: 'int', value: '6' }] }],
            output: '1 6\n',
          },
        ],
      },
    },
    caption: md(
      "Compare the two calls: `incValue` works on a copy that disappears; `incPointer` follows an address back into the caller's memory. Addresses are illustrative. The heap box is the **conceptual model** for \"a value that outlives its function\". In this exact program, `go build -gcflags=-m` reports `&Counter{...} escapes to heap` inside `newCounter`, but after inlining into `main` it reports `does not escape`, so the real compiler keeps it on the stack. The semantics are identical either way.",
    ),
  },
  internals: md(
    "### Spec guarantees",
    "- For a variable `x` of type `T`, `&x` has type `*T`. `*p` denotes the variable `p` points to; you can read and assign through it. `&` also works on composite literals: `&Point{1, 2}`.\n- The zero value of any pointer type is `nil`. Dereferencing a nil pointer causes a **run-time panic**.\n- Field access auto-dereferences: if `p` is `*Point`, `p.X` means `(*p).X`. There is no `->`.\n- There is no pointer arithmetic (only package `unsafe` can do address math, and its rules are strict).\n- `new(T)` allocates a zeroed `T` and returns `*T`. Since **Go 1.26**, `new` also accepts an expression, `new(42)` or `new(f())`, returning a pointer to a variable initialized to that value.\n- It is safe to return the address of a local variable: it lives as long as it is reachable.",
    "### gc implementation detail: escape analysis",
    "The spec never says \"stack\" or \"heap\". The gc compiler runs **escape analysis**: if it can prove a variable is not referenced after its function returns, the variable lives on the stack (free to allocate and reclaim); otherwise it is heap-allocated and managed by the garbage collector. Inlining changes the answer, because a pointer that escapes a small function may not escape its caller. You can ask the compiler to explain itself:",
    fence(`package main

type Counter struct{ n int }

func newCounter(start int) *Counter {
	return &Counter{n: start}
}

var global *Counter

func main() {
	c := newCounter(5) // used only inside main
	c.n++
	global = newCounter(1) // stored in a package-level variable
}`),
    "Real output of `go build -gcflags=-m` with Go 1.27.5:",
    fence(`# esc
./main.go:5:6: can inline newCounter
./main.go:11:6: can inline main
./main.go:12:17: inlining call to newCounter
./main.go:14:21: inlining call to newCounter
./main.go:6:9: &Counter{...} escapes to heap
./main.go:12:17: &Counter{...} does not escape
./main.go:14:21: &Counter{...} escapes to heap`, 'text'),
    "Same expression, three verdicts: escapes in the standalone function, stays on the stack where inlined into `main` and used locally, and escapes where it is stored in a global.",
  ),
  deepDive: md(
    "### When to use a pointer",
    "- The callee must modify the caller's value.\n- The value is large and copied often (measure before deciding; copying a few words is very cheap).\n- The value must not be copied at all, e.g. a struct containing a `sync.Mutex`.\n- You need to express \"absent\" (`*int` as an optional field), where `new(expr)` from Go 1.26 helps: `Timeout: new(30)`.",
    "Slices, maps, channels and functions already refer to shared data, so `*[]T` or `*map[K]V` are rarely needed.",
    "### Pointers to loop variables",
    "Since **Go 1.22** each loop iteration has its own variable, so `ptrs = append(ptrs, &v)` inside `for _, v := range xs` collects distinct pointers. Before 1.22 all iterations shared one `v` and every pointer pointed at the last value. Old code and blog posts still warn about this.",
    "### Pointers and the GC",
    "Each pointer is something the garbage collector must trace. Data structures with fewer pointers (values in a slice rather than `[]*T`) are often faster to allocate and scan. This becomes a real tuning lever in the performance level.",
  ),
  example: {
    runnable: true,
    code: `package main

import "fmt"

type Counter struct {
	n int
}

func incValue(c Counter) {
	c.n++
}

func incPointer(c *Counter) {
	c.n++
}

func newCounter(start int) *Counter {
	return &Counter{n: start}
}

func main() {
	x := 10
	p := &x
	*p = 20
	fmt.Println(x, p == &x)

	var c Counter
	incValue(c)
	incPointer(&c)
	fmt.Println(c.n)

	h := newCounter(5)
	incPointer(h)
	fmt.Println(h.n)

	var np *Counter
	fmt.Println(np == nil)

	z := new(int)
	*z = 3
	fmt.Println(*z, *new(42))
}`,
    expectedOutput: `20 true
1
6
true
3 42`,
  },
  walkthrough: [
    { lines: [22, 25], text: "`p := &x` stores x's address (type `*int`). Assigning `*p = 20` writes to `x` itself. Pointers to the same variable compare equal." },
    { lines: [27, 30], text: "`incValue` gets a copy and its increment is lost; `incPointer(&c)` modifies `c`. Result: 1." },
    { lines: [17, 19], text: "Returning `&Counter{...}` from a function is safe and idiomatic. The value lives as long as something points to it." },
    { lines: [32, 34], text: "`h` is a `*Counter`; `incPointer(h)` passes the pointer directly (no `&` needed). 5 becomes 6." },
    { lines: [36, 37], text: "An uninitialized pointer is `nil`. Comparing to nil is fine; `np.n` would panic." },
    { lines: [39, 41], text: "`new(int)` returns a pointer to a zeroed int. `new(42)` (Go 1.26+) returns a pointer to an int initialized to 42." },
  ],
  mistakes: [
    {
      title: 'Dereferencing a nil pointer',
      wrong: `type Config struct{ Port int }

var c *Config
fmt.Println(c.Port)`,
      right: `c := &Config{Port: 8080}
fmt.Println(c.Port)
// or guard: if c != nil { ... }`,
      explanation: md(
        "It compiles, then crashes at run time (the `pc` value varies):",
        fence(`panic: runtime error: invalid memory address or nil pointer dereference
[signal SIGSEGV: segmentation violation code=0x1 addr=0x0 pc=0x499e56]`, 'text'),
        "Make sure constructors return non-nil values, and check pointers that can legitimately be nil (optional fields, lookups) before using them.",
      ),
    },
    {
      title: 'Passing a struct by value and expecting it to change',
      wrong: `func enable(c Config) {
	c.Debug = true // modifies a copy
}

enable(cfg) // cfg.Debug is still false`,
      right: `func enable(c *Config) {
	c.Debug = true
}

enable(&cfg)`,
      explanation: "No error, no warning: the function just updates its own copy. If a function's job is to modify its argument, it must take a pointer. (Or return the modified value, as in the structs lesson.)",
    },
    {
      title: 'Trying pointer arithmetic',
      wrong: `x := [3]int{1, 2, 3}
p := &x[0]
p++ // move to the next element?`,
      right: `x := [3]int{1, 2, 3}
for i := range x {
	p := &x[i]
	*p *= 2
}`,
      explanation: md(
        "Go pointers can't be incremented or offset. The compiler rejects it:",
        fence(`./main.go:8:2: invalid operation: p++ (non-numeric type *int)`, 'text'),
        "Use indexes or slices; they are bounds-checked and just as fast.",
      ),
    },
  ],
  bestPractices: [
    "Use a pointer parameter when the function must modify the argument; otherwise prefer values for small types.",
    "Return `&T{...}` from constructors freely; Go makes it safe and the compiler decides the allocation.",
    "Don't take pointers to slices, maps or interfaces just to \"avoid copying\"; they are already small headers.",
    "Document when a pointer may be nil, and check it before dereferencing.",
    "Use `go build -gcflags=-m` to understand allocations when profiling says they matter, not as a style guide.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'Two pointers, one variable. What is printed?',
      code: `package main

import "fmt"

func swap(a, b *int) {
	*a, *b = *b, *a
}

func main() {
	x, y := 1, 2
	swap(&x, &y)
	p := &x
	q := p
	*q = 10
	fmt.Println(x, y, *p == *q, p == q)
}`,
      answer: '10 1 true true',
      explanation: "`swap` exchanges the values through the pointers: x=2, y=1. `q := p` copies the pointer, so both point at `x`; writing `*q = 10` sets x to 10. Both pointers hold the same address, so `p == q`.",
    },
    {
      kind: 'mcq',
      prompt: 'What happens when a Go function returns `&local` where `local` is a variable declared inside it?',
      options: [
        'Undefined behavior: the stack frame is gone, like in C',
        'Compile error: cannot return address of local variable',
        'It is safe: the variable lives as long as it is reachable; the compiler heap-allocates it if needed',
        'It works only if the variable was created with new',
      ],
      answer: 2,
      explanation: "Go guarantees memory safety here. Escape analysis moves the variable to the heap when it outlives the frame (or keeps it on the stack when inlining proves it safe).",
    },
    {
      kind: 'findbug',
      prompt: 'This prints `false`. Click the line that must change so `enableDebug` actually updates `cfg`.',
      code: `type Config struct{ Debug bool }

func enableDebug(c Config) {
	c.Debug = true
}

func main() {
	var cfg Config
	enableDebug(cfg)
	fmt.Println(cfg.Debug)
}`,
      bugLines: [3],
      explanation: "The parameter is a `Config` value, so the function receives a copy. Change it to `c *Config` (and call `enableDebug(&cfg)`).",
    },
    {
      kind: 'mcq',
      prompt: 'Which statement about `p := new(Point)` and `q := &Point{}` is true?',
      options: [
        'Both give a *Point to a zero-valued Point; they are equivalent',
        'new always allocates on the heap, &Point{} on the stack',
        'new(Point) returns a Point, not a pointer',
        'Only q can be compared to nil',
      ],
      answer: 0,
      explanation: "Both produce a pointer to a fresh zero `Point`. Where it lives is decided by escape analysis for both forms, not by the syntax.",
    },
  ],
  exercises: [
    {
      id: 'l2-pointers-ex1',
      title: 'Pointer to the maximum',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement `MaxPtr(nums []int) *int` that returns a **pointer to the largest element inside the slice** (the first one, if there are ties), or `nil` for an empty slice.",
        "Because it points into the slice's backing array, the caller can modify the element in place: after `*MaxPtr(s) = 0`, the largest element of `s` is zero. The test checks exactly that, so returning a pointer to a copy will fail.",
      ),
      starter: `package main

import "fmt"

// MaxPtr returns a pointer to the largest element of nums, or nil if empty.
func MaxPtr(nums []int) *int {
	// TODO
	return nil
}

func main() {
	s := []int{3, 9, 4}
	if p := MaxPtr(s); p != nil {
		*p = 0
	}
	fmt.Println(s)
}`,
      solution: `package main

import "fmt"

// MaxPtr returns a pointer to the largest element of nums, or nil if empty.
func MaxPtr(nums []int) *int {
	var best *int
	for i := range nums {
		if best == nil || nums[i] > *best {
			best = &nums[i]
		}
	}
	return best
}

func main() {
	s := []int{3, 9, 4}
	if p := MaxPtr(s); p != nil {
		*p = 0
	}
	fmt.Println(s)
}`,
      hints: [
        "Keep `var best *int`, which starts as nil, and loop with `for i := range nums`.",
        "Take the address of the slice element itself, `&nums[i]`, not of a range value copy.",
        "Compare with `nums[i] > *best`, and treat `best == nil` as \"no candidate yet\".",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"slices"
	"testing"
)

func TestMaxPtr(t *testing.T) {
	if MaxPtr(nil) != nil {
		t.Fatal("MaxPtr(nil) should be nil")
	}
	s := []int{3, 9, 4, 9}
	p := MaxPtr(s)
	if p == nil || *p != 9 {
		t.Fatalf("MaxPtr(%v) should point at 9", s)
	}
	if p != &s[1] {
		t.Fatal("MaxPtr should point at the first maximum inside the slice")
	}
	*p = 0
	if !slices.Equal(s, []int{3, 0, 4, 9}) {
		t.Fatalf("writing through the pointer should modify the slice, got %v", s)
	}
	neg := []int{-5, -2, -8}
	if q := MaxPtr(neg); q == nil || q != &neg[1] {
		t.Fatal("MaxPtr should handle negative numbers")
	}
}`,
      },
      expectedOutputDescription: '`TestMaxPtr` passes.',
    },
  ],
  summary: [
    '&x takes an address, *p reads or writes the variable it points to; field access auto-dereferences.',
    'Go passes everything by value; pass a pointer when the callee must modify the caller\'s variable.',
    'A nil pointer dereference is a run-time panic. There is no pointer arithmetic.',
    'new(T) and &T{} both allocate; Go 1.26 added new(expr).',
    'Stack vs heap is an escape-analysis decision (gc implementation detail); inspect it with -gcflags=-m.',
  ],
  furtherReading: [
    { title: 'Language spec: Pointer types', url: 'https://go.dev/ref/spec#Pointer_types', kind: 'spec' },
    { title: 'Language spec: Address operators', url: 'https://go.dev/ref/spec#Address_operators', kind: 'spec' },
    { title: 'Go FAQ: How do I know whether a variable is allocated on the heap or the stack?', url: 'https://go.dev/doc/faq#stack_or_heap', kind: 'official' },
    { title: 'A Guide to the Go Garbage Collector: Escape analysis', url: 'https://go.dev/doc/gc-guide#Escape_analysis', kind: 'official' },
    { title: 'Go by Example: Pointers', url: 'https://gobyexample.com/pointers', kind: 'tutorial' },
  ],
  thinking: {
    model: 'A pointer is a note saying where a variable lives. Passing the note lets someone else change that variable; passing the value gives them a photocopy. Go handles where variables are stored for you (escape analysis), so choose pointers for sharing and mutation, not for imagined speed.',
    questions: [
      'Does the callee need to change the caller\'s variable, or only read it?',
      'Can this pointer be nil here, and who checks?',
      'Who owns the pointed-to value, and how long will it live?',
      'Is the value large enough that copying matters, and have I measured it?',
    ],
    approach: [
      'Decide what must be shared and mutated; use pointers only there.',
      'At every dereference, ask how you know the pointer is non-nil.',
      'Return values from constructors when possible; return a pointer when identity or mutation matters.',
      'Use `go build -gcflags=-m` to see escape decisions when allocation actually shows up in a profile.',
    ],
    rulesOfThumb: [
      'Small structs passed by value are often as fast as pointers or faster.',
      'Returning a pointer to a local variable is safe in Go; the compiler moves it to the heap.',
      'Make nil a documented, handled state, or make it impossible by construction.',
    ],
    misconceptions: [
      {
        myth: 'Using pointers is always faster because nothing is copied.',
        reality: 'Pointers can force heap allocation and GC work; small values copied on the stack are often cheaper.',
      },
      {
        myth: 'Returning `&local` from a function is a dangling pointer bug.',
        reality: 'Escape analysis keeps the variable alive on the heap as long as it is referenced.',
      },
    ],
    models: ['where-is-the-state', 'measure-before-optimizing'],
  },
}
