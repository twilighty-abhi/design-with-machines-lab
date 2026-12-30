import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md.ts'

export const lesson: Lesson = {
  id: 'l2-structs',
  moduleId: 'l2-m07-structs',
  title: 'Structs',
  minutes: 25,
  glossary: ['struct', 'composite-literal', 'selector', 'comparable', 'zero-value', 'struct-padding'],
  objectives: [
    'Declare struct types and build values with keyed composite literals',
    'Rely on the zero value of a struct and design types whose zero value is useful',
    'Explain that assigning or passing a struct copies all its fields (and what "shallow" means)',
    'Compare structs with == and know when that is not allowed',
    'Use anonymous structs for one-off groupings',
  ],
  skills: ['data-structures', 'fundamentals'],
  intro: md(
    "A struct is a typed collection of named fields: Go's only way to define a record. There are no classes: behavior is attached later with methods (a later lesson), and reuse comes from composition (embedding), not inheritance.",
    "Structs are plain **values**. A `Point{X: 1, Y: 2}` is exactly two ints laid out next to each other, with no hidden header or object identity. Assigning it copies the fields. This makes data flow explicit and cheap for small types, and it is why you will soon see pointers (`*Point`) whenever a function needs to *share* a struct rather than receive its own copy.",
  ),
  analogy: md(
    "A struct value is a filled-in paper form. Handing someone `q := p` is giving them a **photocopy**: they can scribble on it without changing your original. Handing them `&p` is telling them **where your original form lives**, so their edits are your edits.",
  ),
  visual: {
    spec: {
      kind: 'exec',
      props: {
        title: 'Copying a struct vs sharing it through a pointer',
        code: `package main

import "fmt"

type Point struct {
	X, Y int
}

func main() {
	p := Point{X: 1, Y: 2}
	q := p
	q.X = 100
	r := &p
	r.Y = 50
	fmt.Println(p, q, *r)
}`,
        steps: [
          { line: 9, note: '`main` starts. No variables declared yet.', frames: [{ func: 'main', vars: [] }] },
          {
            line: 10,
            note: 'A keyed composite literal builds a `Point`: two ints stored inline in `p` (16 bytes on 64-bit).',
            frames: [{ func: 'main', vars: [{ name: 'p', type: 'Point', value: '{1 2}', addr: '0xc000012080', changed: true }] }],
          },
          {
            line: 11,
            note: '`q := p` **copies both fields** into a separate 16-byte variable at a different address.',
            frames: [{ func: 'main', vars: [
              { name: 'p', type: 'Point', value: '{1 2}', addr: '0xc000012080' },
              { name: 'q', type: 'Point', value: '{1 2}', addr: '0xc000012090', changed: true },
            ] }],
          },
          {
            line: 12,
            note: 'Changing the copy leaves the original alone: `p.X` is still 1.',
            frames: [{ func: 'main', vars: [
              { name: 'p', type: 'Point', value: '{1 2}', addr: '0xc000012080' },
              { name: 'q', type: 'Point', value: '{100 2}', addr: '0xc000012090', changed: true },
            ] }],
          },
          {
            line: 13,
            note: '`r := &p` stores the **address** of `p`. No fields are copied; `r` points at the original.',
            frames: [{ func: 'main', vars: [
              { name: 'p', type: 'Point', value: '{1 2}', addr: '0xc000012080' },
              { name: 'q', type: 'Point', value: '{100 2}', addr: '0xc000012090' },
              { name: 'r', type: '*Point', value: '0xc000012080', addr: '0xc0000120a0', pointsTo: '0xc000012080', changed: true },
            ] }],
          },
          {
            line: 14,
            note: '`r.Y = 50` is shorthand for `(*r).Y = 50`: Go dereferences struct pointers automatically for field access. It writes into `p`.',
            frames: [{ func: 'main', vars: [
              { name: 'p', type: 'Point', value: '{1 50}', addr: '0xc000012080', changed: true },
              { name: 'q', type: 'Point', value: '{100 2}', addr: '0xc000012090' },
              { name: 'r', type: '*Point', value: '0xc000012080', addr: '0xc0000120a0', pointsTo: '0xc000012080' },
            ] }],
          },
          {
            line: 15,
            note: '`p` and `*r` are the same memory, so they print the same. `q` kept its own copy.',
            frames: [{ func: 'main', vars: [
              { name: 'p', type: 'Point', value: '{1 50}', addr: '0xc000012080' },
              { name: 'q', type: 'Point', value: '{100 2}', addr: '0xc000012090' },
              { name: 'r', type: '*Point', value: '0xc000012080', addr: '0xc0000120a0', pointsTo: '0xc000012080' },
            ] }],
            output: '{1 50} {100 2} {1 50}\n',
          },
        ],
      },
    },
    caption: md(
      "Step through: `q := p` duplicates the fields, while `r := &p` only records where `p` lives, so writes through `r` land in `p`. Addresses are illustrative. All three variables stay in `main`'s stack frame here: `go build -gcflags=-m` reports no `moved to heap` for this program (escape analysis decides; it is not visible in the source).",
    ),
  },
  internals: md(
    "### Spec guarantees",
    "- A struct is a sequence of named fields, each with a type. Field names must be unique; a field name starting with an upper-case letter is **exported** (visible outside the package).\n- The zero value of a struct has every field set to its own zero value, recursively. `var u User` is ready to use.\n- Assignment and argument passing copy the struct value, i.e. every field. Fields that are themselves references (slices, maps, pointers) copy the reference, not what it points to: it is a **shallow** copy.\n- Structs are **comparable** with `==` if all their field types are comparable; two values are equal when all corresponding fields are equal. Comparable structs can be map keys.\n- In a composite literal you either key the fields (`Point{X: 1}`, omitted fields get zero values) or list *all* values in declaration order (`Point{1, 2}`), never a mixture.",
    "### gc implementation detail",
    "Fields are laid out in declaration order with padding for alignment (`unsafe.Sizeof` and `unsafe.Offsetof` show it). The compiler does not reorder fields, so ordering fields from largest to smallest can shrink a struct. Whether a struct variable lives on the stack or the heap is decided by escape analysis, independent of whether you write `Point{}` or `&Point{}`.",
  ),
  deepDive: md(
    "### Go 1.27: field selectors as literal keys",
    "Before Go 1.27 a key in a struct literal had to be a top-level field name. Go 1.27 allows any valid **field selector** for the struct type. In practice this matters with embedded structs (covered in the composition lesson): a promoted field can now be set directly.",
    fence(`type Base struct{ ID int }
type User struct {
	Base
	Name string
}

u := User{ID: 7, Name: "ann"} // Go 1.27+; earlier: User{Base: Base{ID: 7}, Name: "ann"}
fmt.Println(u.ID, u.Base.ID, u) // 7 7 {{7} ann}`),
    "This snippet was compiled and run with Go 1.27.5. With `go 1.26` in `go.mod` the same toolchain rejects it:",
    fence(`./main.go:12:12: use of promoted field Base.ID in struct literal of type User requires go1.27 or later (-lang was set to go1.26; check go.mod)`, 'text'),
    "### Empty structs",
    "`struct{}` has size zero. It shows up as the value type of sets (`map[string]struct{}`) and as a pure signal on channels (`chan struct{}`).",
    "### Why keyed literals",
    "`Point{1, 2}` breaks silently the day someone inserts or reorders a field of the same type; `go vet` even warns about unkeyed literals for struct types from *other* packages (the `composites` check). Keyed literals also let you omit zero-valued fields.",
  ),
  example: {
    runnable: true,
    code: `package main

import "fmt"

type Point struct {
	X, Y int
}

type User struct {
	Name  string
	Email string
	Admin bool
}

func main() {
	var zero User
	fmt.Printf("%+v\\n", zero)

	p := Point{X: 1, Y: 2}
	q := p
	q.X = 100
	fmt.Println(p, q)

	r := &p
	r.Y = 50
	fmt.Println(p, p == Point{X: 1, Y: 50})

	u := User{Name: "ann", Admin: true}
	fmt.Printf("%+v\\n", u)

	pair := struct {
		Key   string
		Count int
	}{"go", 3}
	fmt.Println(pair.Key, pair.Count)
}`,
    expectedOutput: `{Name: Email: Admin:false}
{1 2} {100 2}
{1 50} true
{Name:ann Email: Admin:true}
go 3`,
  },
  walkthrough: [
    { lines: [5, 13], text: "Two struct types. `X, Y int` declares two fields of the same type. Capitalized field names are exported." },
    { lines: [16, 17], text: "`var zero User` needs no constructor: every field holds its zero value (`\"\"`, `\"\"`, `false`). `%+v` prints field names." },
    { lines: [19, 22], text: "`q := p` copies the whole struct. Changing `q.X` does not affect `p`." },
    { lines: [24, 26], text: "`r := &p` shares instead of copying; `r.Y` auto-dereferences. Structs with comparable fields support `==`, which compares field by field." },
    { lines: [28, 29], text: "Keyed literal: only the fields you name are set; `Email` gets its zero value. Order of keys doesn't matter." },
    { lines: [31, 35], text: "An anonymous struct type declared inline. Handy for one-off groupings, table-driven tests and JSON shapes. Its literal here is unkeyed, which is acceptable when the type is right next to it." },
  ],
  mistakes: [
    {
      title: 'Comparing structs that contain slices or maps',
      wrong: `type User struct {
	Name string
	Tags []string
}

fmt.Println(a == b)`,
      right: `fmt.Println(a.Name == b.Name && slices.Equal(a.Tags, b.Tags))`,
      explanation: md(
        "A struct is only comparable if every field is. The compiler names the offending field type:",
        fence(`./main.go:13:14: invalid operation: a == b (struct containing []string cannot be compared)`, 'text'),
        "Write an explicit `Equal` function (or method) for such types.",
      ),
    },
    {
      title: 'Mixing keyed and positional fields, or giving too few',
      wrong: `p := Point{X: 1, 2}
q := Point{1}`,
      right: `p := Point{X: 1, Y: 2}
q := Point{X: 1} // Y is 0`,
      explanation: md(
        "Positional literals must list every field; keyed literals can list any subset; you can't combine them. The errors:",
        fence(`./main.go:8:19: mixture of field:value and value elements in struct literal
./main.go:8:14: too few values in struct literal of type Point`, 'text'),
      ),
    },
    {
      title: 'Modifying the range variable instead of the element',
      wrong: `items := []Item{{1}, {2}}
for _, it := range items {
	it.Qty *= 10 // modifies a copy
}
fmt.Println(items) // [{1} {2}]`,
      right: `for i := range items {
	items[i].Qty *= 10
}
fmt.Println(items) // [{10} {20}]`,
      explanation: "The range value `it` is a **copy** of each element, because structs are values. The program compiles and runs, it just silently changes nothing. Index into the slice (or store pointers) when you need to mutate elements.",
    },
    {
      title: 'Assuming a struct copy is a deep copy',
      wrong: `b2 := b1      // Box{Arr [2]int; Sl []int}
b2.Sl[0] = 9  // also changes b1.Sl[0]!`,
      right: `b2 := b1
b2.Sl = slices.Clone(b1.Sl) // give b2 its own backing array
b2.Sl[0] = 9`,
      explanation: "Copying a struct copies each field. An array field is copied element by element, but a slice field copies only its header, so both structs still share one backing array. The same holds for maps and pointers inside structs.",
    },
  ],
  bestPractices: [
    "Use keyed literals (`Point{X: 1, Y: 2}`) for any struct with more than a couple of fields, and always for types from other packages.",
    "Design types so the zero value is useful (`var b bytes.Buffer`, `var mu sync.Mutex` work without initialization).",
    "Pass small structs by value; pass a pointer when the function must modify the struct or the struct is large (see the pointers lesson).",
    "Write a constructor (`NewServer(...)`) only when fields need non-zero setup, such as maps, channels or validated invariants.",
    "Use anonymous structs for local, one-off data such as test tables; give anything shared a named type.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'Struct assignment copies fields. What does this print?',
      code: `package main

import "fmt"

type Box struct {
	Arr [2]int
	Sl  []int
}

func main() {
	b1 := Box{Arr: [2]int{1, 2}, Sl: []int{1, 2}}
	b2 := b1
	b2.Arr[0] = 9
	b2.Sl[0] = 9
	fmt.Println(b1.Arr, b1.Sl)
}`,
      answer: '[1 2] [9 2]',
      explanation: "The array field is part of the struct value, so `b2` gets its own copy. The slice field copies only the header; `b1.Sl` and `b2.Sl` share a backing array, so the write shows up in `b1`.",
    },
    {
      kind: 'predict',
      prompt: 'Two loops over a slice of structs. What is printed?',
      code: `package main

import "fmt"

type Item struct{ Qty int }

func main() {
	items := []Item{{1}, {2}}
	for _, it := range items {
		it.Qty *= 10
	}
	fmt.Println(items)
	for i := range items {
		items[i].Qty *= 10
	}
	fmt.Println(items)
}`,
      answer: `[{1} {2}]
[{10} {20}]`,
      explanation: "In the first loop `it` is a copy of each element, so the slice is unchanged. The second loop indexes into the slice and modifies the elements in place.",
    },
    {
      kind: 'mcq',
      prompt: 'Which of these struct types can be compared with `==` (and used as a map key)?',
      options: [
        'struct{ ID int; Name string; Pos [2]float64 }',
        'struct{ ID int; Tags []string }',
        'struct{ ID int; Meta map[string]string }',
        'struct{ ID int; OnSave func() }',
      ],
      answer: 0,
      explanation: "Ints, strings and arrays of comparable elements are comparable. Slices, maps and functions are not, so any struct containing them can't use `==`.",
    },
    {
      kind: 'mcq',
      prompt: 'Given `type User struct { Name string; Tags []string; Age int }`, what is true of `var u User`?',
      options: [
        'u is nil until you call new(User)',
        'u.Name is "", u.Tags is nil (len 0), u.Age is 0, and u is ready to use',
        'u.Tags is an empty non-nil slice',
        'Using u before assigning all fields is a compile error',
      ],
      answer: 1,
      explanation: "A struct variable is never nil; it holds every field's zero value. A slice field's zero value is nil, which still has length 0 and can be appended to.",
    },
  ],
  exercises: [
    {
      id: 'l2-structs-ex1',
      title: 'Bump a semantic version',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "`Version` holds a semantic version. Implement `Bump(v Version, part string) Version`:",
        "- `\"major\"` → major+1, minor and patch reset to 0\n- `\"minor\"` → minor+1, patch reset to 0\n- `\"patch\"` → patch+1\n- anything else → `v` unchanged",
        "Because `v` is passed by value, you can modify it freely and return it; the caller's original is untouched. The test compares results with `==`.",
      ),
      starter: `package main

import "fmt"

type Version struct {
	Major, Minor, Patch int
}

// Bump returns v with the named part incremented.
func Bump(v Version, part string) Version {
	// TODO: switch on part
	return v
}

func main() {
	v := Version{Major: 1, Minor: 4, Patch: 2}
	fmt.Println(Bump(v, "minor"), v)
}`,
      solution: `package main

import "fmt"

type Version struct {
	Major, Minor, Patch int
}

// Bump returns v with the named part incremented.
func Bump(v Version, part string) Version {
	switch part {
	case "major":
		return Version{Major: v.Major + 1}
	case "minor":
		return Version{Major: v.Major, Minor: v.Minor + 1}
	case "patch":
		v.Patch++
	}
	return v
}

func main() {
	v := Version{Major: 1, Minor: 4, Patch: 2}
	fmt.Println(Bump(v, "minor"), v)
}`,
      hints: [
        "A `switch part { case \"major\": ... }` keeps this readable.",
        "A keyed literal resets fields for free: `Version{Major: v.Major + 1}` has Minor and Patch equal to 0.",
        "For `\"patch\"` you can do `v.Patch++` and return `v`; it's your own copy.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import "testing"

func TestBump(t *testing.T) {
	v := Version{Major: 1, Minor: 4, Patch: 2}
	cases := []struct {
		part string
		want Version
	}{
		{"major", Version{2, 0, 0}},
		{"minor", Version{1, 5, 0}},
		{"patch", Version{1, 4, 3}},
		{"build", Version{1, 4, 2}},
	}
	for _, c := range cases {
		if got := Bump(v, c.part); got != c.want {
			t.Errorf("Bump(%v, %q) = %v, want %v", v, c.part, got, c.want)
		}
	}
	if v != (Version{1, 4, 2}) {
		t.Errorf("original was modified: %v", v)
	}
}`,
      },
      expectedOutputDescription: '`TestBump` passes.',
    },
  ],
  summary: [
    'A struct groups named, typed fields; it is a plain value with no hidden header.',
    'The zero value of a struct is all fields zeroed, and is usable immediately.',
    'Assignment and passing copy all fields: a shallow copy (slices, maps and pointers inside are shared).',
    'Structs are comparable with == when all fields are comparable.',
    'Prefer keyed literals; Go 1.27 also allows promoted-field selectors as keys.',
  ],
  furtherReading: [
    { title: 'Language spec: Struct types', url: 'https://go.dev/ref/spec#Struct_types', kind: 'spec' },
    { title: 'Language spec: Composite literals', url: 'https://go.dev/ref/spec#Composite_literals', kind: 'spec' },
    { title: 'Language spec: Comparison operators', url: 'https://go.dev/ref/spec#Comparison_operators', kind: 'spec' },
    { title: 'Go by Example: Structs', url: 'https://gobyexample.com/structs', kind: 'tutorial' },
    { title: 'Go 1.27 release notes (struct literal keys)', url: 'https://go.dev/doc/go1.27', kind: 'official' },
  ],
  thinking: {
    model: 'A struct is a box of named fields laid out together, and assigning it copies the whole box. But a copy is shallow: any slice, map or pointer inside is a handle, so the two boxes still share whatever those handles point to.',
    questions: [
      'Should callers share one instance (pointer) or each hold their own copy (value)?',
      'Which fields are handles (slice, map, pointer, channel) that a copy would share?',
      'Is the zero value of this struct a valid, usable state?',
      'Is the struct comparable, given its field types?',
    ],
    approach: [
      'List the fields and mark which ones are handles.',
      'Decide value or pointer semantics for the type as a whole.',
      'Use keyed literals so adding a field later does not break callers.',
      'If copies must be independent, write a clone method that copies the handle fields too.',
    ],
    rulesOfThumb: [
      'Prefer keyed composite literals; positional literals break when fields change.',
      'Make the zero value usable, and add a constructor only when an invariant needs one.',
      'A struct containing a `sync.Mutex` must not be copied after first use; pass it by pointer.',
    ],
    misconceptions: [
      {
        myth: 'Copying a struct copies everything it contains.',
        reality: 'It copies field values; a slice or map field is a handle, so both copies share its data.',
      },
    ],
    models: ['where-is-the-state', 'zero-value-useful'],
  },
}
