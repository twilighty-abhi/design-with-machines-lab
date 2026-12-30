import type { Lesson } from '../../../types/content.ts'

const code = `package main

import "fmt"

type user struct {
	name  string
	age   int
	admin bool
	tags  []string
}

func main() {
	var n int
	var f float64
	var s string
	var ok bool
	var p *int
	var nums []int
	var ages map[string]int
	var u user

	fmt.Println(n, f, ok, p)
	fmt.Printf("%q %+v\\n", s, u)
	fmt.Println(nums == nil, len(nums), ages == nil, ages["bo"])

	nums = append(nums, 7) // append works on a nil slice
	fmt.Println(nums, len(nums))
}
`

type V = { name: string; type: string; value: string; changed?: boolean; pointsTo?: string }
const all: V[] = [
  { name: 'n', type: 'int', value: '0' },
  { name: 'f', type: 'float64', value: '0' },
  { name: 's', type: 'string', value: '""' },
  { name: 'ok', type: 'bool', value: 'false' },
  { name: 'p', type: '*int', value: 'nil' },
  { name: 'nums', type: '[]int', value: 'nil (len 0, cap 0)' },
  { name: 'ages', type: 'map[string]int', value: 'nil' },
  { name: 'u', type: 'user', value: '{name:"" age:0 admin:false tags:nil}' },
]
/** First k vars, with the last one (or the named ones) marked changed. */
const upto = (k: number, changed: string[] = []) => all.slice(0, k).map((x) => ({ ...x, changed: changed.includes(x.name) }))
const o1 = '0 0 false <nil>\n'
const o2 = o1 + '"" {name: age:0 admin:false tags:[]}\n'
const o3 = o2 + 'true 0 true 0\n'
const o4 = o3 + '[7] 1\n'

export const lesson: Lesson = {
  id: 'l1-vars-zero-values',
  moduleId: 'l1-m4-variables',
  title: 'Zero values',
  minutes: 10,
  glossary: ['zero-value', 'nil', 'useful-zero-value', 'struct', 'composite-literal'],
  objectives: [
    'List the zero value of every kind of type',
    'Explain why Go guarantees initialized memory and what problem that removes',
    'Know which nil values are safe to use (nil slice, reading a nil map) and which are not',
    'Design types whose zero value is ready to use',
  ],
  skills: ['fundamentals'],
  intro: `In Go there is no such thing as an uninitialized variable. Any variable declared without an initializer - local, package-level, struct field, array element, or memory from \`new\` - is set to its type's **zero value**:

- \`0\` for numbers, \`false\` for \`bool\`, \`""\` for \`string\`
- \`nil\` for pointers, slices, maps, channels, functions and interfaces
- for arrays and structs: every element/field set to *its* zero value

This removes a whole class of bugs from C and C++ (reading garbage memory) and the null-checking ceremony around "not yet initialized" in many languages. It also shapes API design: idiomatic Go types are built so that the zero value is **useful** - \`var buf bytes.Buffer\` and \`var mu sync.Mutex\` are ready to use with no constructor.`,
  analogy: `Renting an apartment in Go means it is always handed over cleaned and empty: no previous tenant's junk (garbage memory), but also no furniture you didn't ask for. A \`nil\` map is an apartment with no shelves: you can look and see it's empty, but you can't put anything on a shelf until you install one (\`make\`).`,
  visual: {
    spec: {
      kind: 'exec',
      props: {
        title: 'Every variable starts at its zero value',
        code,
        steps: [
          { line: 13, note: '`var n int` - no initializer, so `n` is `0`.', frames: [{ func: 'main', vars: upto(1, ['n']) }] },
          { line: 16, note: 'Same rule for every basic type: `0`, `""`, `false`.', frames: [{ func: 'main', vars: upto(4, ['f', 's', 'ok']) }] },
          { line: 17, note: 'A pointer\'s zero value is `nil` - it points nowhere.', frames: [{ func: 'main', vars: upto(5, ['p']) }] },
          { line: 18, note: 'A nil slice: no backing array, length 0, capacity 0. It is still a valid, usable slice.', frames: [{ func: 'main', vars: upto(6, ['nums']) }] },
          { line: 19, note: 'A nil map: you can read from it (you get zero values) and `len` is 0, but writing panics.', frames: [{ func: 'main', vars: upto(7, ['ages']) }] },
          { line: 20, note: 'A struct\'s zero value is the zero value of each field, recursively.', frames: [{ func: 'main', vars: upto(8, ['u']) }] },
          { line: 22, note: '`Println` prints a nil pointer as `<nil>` and float 0 as `0`.', frames: [{ func: 'main', vars: upto(8) }], output: o1 },
          { line: 23, note: '`%q` makes the empty string visible as `""`. A nil slice field prints as `[]`.', frames: [{ func: 'main', vars: upto(8) }], output: o2 },
          { line: 24, note: 'Reading a missing key from a **nil** map is fine: it yields `0`.', frames: [{ func: 'main', vars: upto(8) }], output: o3 },
          {
            line: 26,
            note: '`append` on a nil slice allocates a backing array and returns a slice pointing to it.',
            frames: [{ func: 'main', vars: upto(8).map((x) => (x.name === 'nums' ? { ...x, value: '[7] (len 1, cap 1)', changed: true, pointsTo: 'arr1' } : x)) }],
            heap: [{ id: 'arr1', label: '[1]int (backing array)', fields: [{ name: '[0]', type: 'int', value: '7' }] }],
            output: o3,
          },
          {
            line: 27,
            note: 'Done. No variable was ever "uninitialized".',
            frames: [{ func: 'main', vars: upto(8).map((x) => (x.name === 'nums' ? { ...x, value: '[7] (len 1, cap 1)', pointsTo: 'arr1' } : x)) }],
            heap: [{ id: 'arr1', label: '[1]int (backing array)', fields: [{ name: '[0]', type: 'int', value: '7' }] }],
            output: o4,
          },
        ],
      },
    },
    caption: `All eight variables hold defined values from the moment they exist. The backing array created by \`append\` is shown on the heap for illustration; whether it actually lives on the heap or the stack is decided by escape analysis (here it is passed to \`fmt.Println\`, so it likely escapes).`,
  },
  internals: `### Spec guarantee
"When storage is allocated for a variable, either through a declaration or a call of \`new\`, or when a new value is created, either through a composite literal or a call of \`make\`, and no explicit initialization is provided, the variable or value is given a default value." That is a language rule - true on every implementation.

### How gc implements it
Zeroing is cheap because it is done in bulk:
- Package-level variables without initializers live in the binary's **BSS** segment, which the OS maps as zeroed pages - no code runs.
- Heap memory handed out by the allocator is zeroed (the runtime keeps track of spans that are already known to be zero to skip redundant work).
- Stack locals are zeroed by the compiler, which elides the zeroing when it can prove the variable is written before it's read.

### What "nil" means per type
- **slice**: header \`{ptr: nil, len: 0, cap: 0}\`. \`len\`, \`cap\`, \`range\` and \`append\` all work.
- **map**: no hash table allocated. Reads, \`len\`, \`delete\` and \`range\` work; **writes panic**: \`assignment to entry in nil map\`.
- **pointer**: dereferencing panics with a nil pointer dereference.
- **channel**: sends and receives block forever.
- **interface**: no type and no value; calling a method panics.`,
  deepDive: `### Make the zero value useful
The Go proverb "Make the zero value useful" is a design rule for your own types:
\`\`\`go
type Counter struct {
	mu sync.Mutex     // zero value: unlocked mutex
	n  map[string]int // lazily created
}

func (c *Counter) Inc(key string) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.n == nil {
		c.n = make(map[string]int)
	}
	c.n[key]++
}
\`\`\`
\`var c Counter\` is now ready to use. Standard library examples: \`bytes.Buffer\`, \`strings.Builder\`, \`sync.Mutex\`, \`sync.WaitGroup\`, \`http.Client\` (zero value uses defaults).

### Nil vs empty
A nil slice and an empty slice (\`[]int{}\`) behave the same for \`len\`, \`range\` and \`append\`, but differ in \`== nil\` and in encodings: \`encoding/json\` marshals a nil slice as \`null\` and an empty one as \`[]\`.`,
  example: {
    code,
    runnable: true,
    expectedOutput: o4.trimEnd(),
  },
  walkthrough: [
    { lines: [5, 10], text: `A struct whose fields have four different kinds of type. Its zero value combines all their zero values.` },
    { lines: [13, 20], text: `Eight declarations, no initializers. Each variable immediately holds its type's zero value.` },
    { lines: [22, 23], text: `Numbers are \`0\`, \`bool\` is \`false\`, the pointer is \`<nil>\`, the string is empty (made visible with \`%q\`), and the struct is all zeros.` },
    { lines: [24, 24], text: `A nil slice compares equal to \`nil\` and has length 0. A nil map is readable: a missing key gives the value type's zero value.` },
    { lines: [26, 27], text: `\`append\` allocates storage for a nil slice - no need to "initialize" a slice before appending.` },
  ],
  mistakes: [
    {
      title: 'Writing to a nil map',
      wrong: `var counts map[string]int
counts["go"]++   // panic`,
      right: `counts := make(map[string]int)
counts["go"]++`,
      explanation: `It compiles, then panics at run time: \`panic: assignment to entry in nil map\`. A declared map has no storage yet; create it with \`make\` or a literal (\`map[string]int{}\`).`,
    },
    {
      title: 'Using a sentinel zero that is also a valid value',
      wrong: `var timeoutSeconds int  // 0 = "not set"... or "no timeout"?`,
      right: `var timeout *time.Duration  // nil = not set
// or: timeout, ok := cfg.Timeout()`,
      explanation: `If \`0\` (or \`""\`) is a meaningful value, the zero value can't also mean "missing". Use a pointer, a separate \`ok\` bool, or a type whose zero value is clearly "unset".`,
    },
    {
      title: 'Allocating an empty slice "just in case"',
      wrong: `results := make([]string, 0)
for _, x := range xs {
	results = append(results, f(x))
}`,
      right: `var results []string
for _, x := range xs {
	results = append(results, f(x))
}`,
      explanation: `Not a bug, but unnecessary: \`append\` handles nil slices. Use \`make([]T, 0, n)\` only when you know the capacity, or when you need a non-nil empty slice (e.g. JSON \`[]\` instead of \`null\`).`,
    },
    {
      title: 'Dereferencing a nil pointer',
      wrong: `var p *int
fmt.Println(*p)`,
      explanation: `\`panic: runtime error: invalid memory address or nil pointer dereference\`. A pointer's zero value is \`nil\`; point it at something (\`p = &x\` or \`p = new(int)\`) first.`,
    },
  ],
  bestPractices: [
    `Rely on zero values: \`var total int\`, \`var sb strings.Builder\` - no explicit \`= 0\` or constructor needed.`,
    `Design your own types so the zero value is valid and useful.`,
    `Declare slices with \`var s []T\` and append; reach for \`make\` with a capacity when you know the size.`,
    `Always \`make\` (or use a literal) before writing to a map.`,
    `Use \`%q\` or \`%#v\` when debugging so empty strings and nil slices are visible.`,
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'What does this print?',
      code: `package main

import "fmt"

type point struct {
	x, y  int
	label string
}

func main() {
	var p point
	var names []string
	var scores map[string]int
	fmt.Printf("%+v\\n", p)
	fmt.Println(len(names), names == nil, scores["ann"])
	names = append(names, "ann")
	fmt.Println(names)
}
`,
      answer: `{x:0 y:0 label:}
0 true 0
[ann]`,
      explanation: `Every field of \`p\` is zero (an empty string prints as nothing). The nil slice has length 0, the nil map is readable, and \`append\` works on a nil slice.`,
    },
    {
      kind: 'mcq',
      prompt: 'Which operation on a nil map panics?',
      options: ['len(m)', 'v := m["k"]', 'm["k"] = 1', 'for k := range m {}'],
      answer: 2,
      explanation: `Reading, \`len\`, \`delete\` and ranging are all fine on a nil map. Writing panics with \`assignment to entry in nil map\`.`,
    },
    {
      kind: 'mcq',
      prompt: 'Why is `var mu sync.Mutex` ready to use without calling a constructor?',
      options: [
        'The compiler inserts a hidden constructor call',
        'Its zero value is defined to be an unlocked mutex',
        'sync.Mutex is a pointer type',
        'It is not - you must call sync.NewMutex()',
      ],
      answer: 1,
      explanation: `The standard library designs many types so the zero value is useful. Combined with Go's guaranteed zeroing, declaration is all the setup needed.`,
    },
    {
      kind: 'findbug',
      prompt: 'This compiles but panics at run time. Which line?',
      code: `package main

import "fmt"

func main() {
	var stock map[string]int
	fmt.Println(stock["apples"])
	stock["apples"] = 5
	fmt.Println(len(stock))
}
`,
      bugLines: [8],
      explanation: `Line 7 reads from a nil map (fine, prints 0). Line 8 writes to it: \`panic: assignment to entry in nil map\`. Fix: \`stock := make(map[string]int)\`.`,
    },
  ],
  exercises: [
    {
      id: 'l1-vars-zero-values-ex1',
      title: 'Fix the word counter',
      kind: 'debug',
      difficulty: 'easy',
      prompt: `\`countWords\` panics. Fix it so it returns how many times each word appears. A test checks normal input and an empty input (which must return an **empty, non-nil** map).`,
      starter: `package main

import "fmt"

func countWords(words []string) map[string]int {
	var counts map[string]int
	for _, w := range words {
		counts[w]++
	}
	return counts
}

func main() {
	fmt.Println(countWords([]string{"go", "is", "go"}))
}
`,
      solution: `package main

import "fmt"

func countWords(words []string) map[string]int {
	counts := make(map[string]int)
	for _, w := range words {
		counts[w]++
	}
	return counts
}

func main() {
	fmt.Println(countWords([]string{"go", "is", "go"}))
}
`,
      hints: [
        'What is the zero value of a map type, and what happens when you write to it?',
        'Create the map before the loop with `make(map[string]int)`.',
        '`counts[w]++` works on a missing key because reading it yields 0 first.',
      ],
      check: {
        type: 'test',
        testCode: `package main

import "testing"

func TestCountWords(t *testing.T) {
	got := countWords([]string{"go", "is", "go"})
	if len(got) != 2 || got["go"] != 2 || got["is"] != 1 {
		t.Fatalf("countWords = %v, want map[go:2 is:1]", got)
	}
	empty := countWords(nil)
	if empty == nil || len(empty) != 0 {
		t.Fatalf("countWords(nil) = %#v, want an empty non-nil map", empty)
	}
}
`,
      },
      expectedOutputDescription: 'Tests pass: correct counts, and an empty non-nil map for no words.',
    },
    {
      id: 'l1-vars-zero-values-ex2',
      title: 'Merge counts, nil-safe',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: `Write \`merge(a, b map[string]int) map[string]int\` that returns a **new** map with the sum of counts from both. Either argument may be \`nil\`; the inputs must not be modified.

Hint: think about which operations are safe on a nil map.`,
      starter: `package main

import "fmt"

func merge(a, b map[string]int) map[string]int {
	// TODO
	return nil
}

func main() {
	fmt.Println(merge(map[string]int{"go": 1}, nil))
}
`,
      solution: `package main

import "fmt"

func merge(a, b map[string]int) map[string]int {
	out := make(map[string]int, len(a)+len(b))
	for k, v := range a {
		out[k] += v
	}
	for k, v := range b {
		out[k] += v
	}
	return out
}

func main() {
	fmt.Println(merge(map[string]int{"go": 1}, nil))
}
`,
      hints: [
        'Ranging over a nil map is fine - it simply does zero iterations. So is `len` of a nil map.',
        'Create the result with `make`; `out[k] += v` works for missing keys because they read as 0.',
        'Never write into `a` or `b`; write only into the new map.',
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"maps"
	"testing"
)

func TestMerge(t *testing.T) {
	a := map[string]int{"go": 1, "rust": 2}
	b := map[string]int{"go": 3}
	got := merge(a, b)
	want := map[string]int{"go": 4, "rust": 2}
	if !maps.Equal(got, want) {
		t.Fatalf("merge = %v, want %v", got, want)
	}
	if a["go"] != 1 || b["go"] != 3 {
		t.Fatalf("inputs were modified: a=%v b=%v", a, b)
	}
	if got := merge(nil, nil); got == nil || len(got) != 0 {
		t.Fatalf("merge(nil, nil) = %#v, want empty non-nil map", got)
	}
	if got := merge(nil, b); !maps.Equal(got, b) {
		t.Fatalf("merge(nil, b) = %v, want %v", got, b)
	}
}
`,
      },
      expectedOutputDescription: 'Tests pass, including nil inputs.',
    },
  ],
  summary: [
    'Every variable without an initializer holds its type\'s zero value - there is no uninitialized memory in Go.',
    'Zero values: 0, false, "", nil (pointers, slices, maps, channels, funcs, interfaces); structs/arrays zero each element.',
    'nil slices are fully usable (len, range, append); nil maps are readable but writing panics.',
    'Design types so the zero value is useful, like sync.Mutex and bytes.Buffer.',
    'gc makes zeroing cheap (BSS for globals, pre-zeroed heap memory, elided stack zeroing).',
  ],
  furtherReading: [
    { title: 'Go spec: The zero value', url: 'https://go.dev/ref/spec#The_zero_value', kind: 'spec' },
    { title: 'Effective Go: Allocation with new', url: 'https://go.dev/doc/effective_go#allocation_new', kind: 'official', note: 'Why zero values make types easy to use.' },
    { title: 'A Tour of Go: Zero values', url: 'https://go.dev/tour/basics/12', kind: 'tutorial' },
  ],
  thinking: {
    model: 'In Go, memory is never blank or random; every variable starts at a known "nothing yet" value. Good Go types make that nothing-yet state a working state, so callers can declare and use them without a constructor.',
    questions: [
      'What is the zero value of this type, field by field?',
      'Is the zero value usable as-is, or does it need setup (a map, a channel)?',
      'Can a zero value be confused with a real value (0 seconds, empty name)?',
      'Which nil operations are safe here (read, len, range, append) and which panic (map write, pointer dereference)?',
    ],
    approach: [
      'Write the zero value of each field explicitly in your head.',
      'Walk through the first operation a caller would do on `var x T`.',
      'If it panics or misbehaves, either make the type lazy-initialise or provide a constructor.',
      'If 0 or "" is a valid real value, use a separate flag, a pointer, or an `ok` result to mean "not set".',
    ],
    rulesOfThumb: [
      'A nil slice is a fine empty slice; do not allocate `[]T{}` just in case.',
      'A nil map reads as empty but panics on write; make it before writing.',
      'Design for `var x T` working, like `sync.Mutex` and `bytes.Buffer`; reach for `NewT` only when setup is unavoidable.',
      'Encoders can tell nil from empty (`null` versus `[]` in JSON), so choose deliberately at API edges.',
    ],
    misconceptions: [
      {
        myth: 'nil means the same thing for every type.',
        reality: 'A nil slice is usable, a nil map is read-only, a nil pointer cannot be dereferenced and a nil channel blocks forever.',
      },
    ],
    models: ['zero-value-useful', 'run-it-in-your-head'],
  },
}
