import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md.ts'

const traceCode = `package main

import "fmt"

type Address struct {
	City string
}

type Customer struct {
	Name string
	Home Address
	Work *Address
	Tags []string
}

func main() {
	c := Customer{Name: "ann", Home: Address{"Oslo"}, Work: &Address{"Oslo"}, Tags: []string{"vip"}}
	d := c
	d.Name = "bob"
	d.Home.City = "Bergen"
	d.Work.City = "Paris"
	d.Tags[0] = "new"
	fmt.Println(c.Name, c.Home.City, c.Work.City, c.Tags)
}`

type Snap = { name: string; home: string; tag: string }
const cust = (v: string, s: Snap, changed = false) => ({
  name: v,
  type: 'Customer',
  value: `{${s.name} {${s.home}} 0xc000014070 [${s.tag}]}`,
  changed: changed || undefined,
  pointsTo: 'work',
})
const frame = (c: Snap, d: Snap | null, ch: 'c' | 'd' | 'both' | null) => {
  const vars = [cust('c', c, ch === 'c' || ch === 'both')]
  if (d) vars.push(cust('d', d, ch === 'd' || ch === 'both'))
  return [{ func: 'main', vars }]
}
const heap = (city: string, tag: string, ch: 'work' | 'tags' | null = null) => [
  { id: 'work', label: 'Address (via Work)', fields: [{ name: 'City', type: 'string', value: `"${city}"`, changed: ch === 'work' || undefined }] },
  { id: 'tags', label: '[1]string (Tags backing array)', fields: [{ name: '0', type: 'string', value: `"${tag}"`, changed: ch === 'tags' || undefined }] },
]

export const lesson: Lesson = {
  id: 'l2-nested-copying',
  moduleId: 'l2-m08-nested-structs',
  title: 'Shallow copies and deep copies',
  minutes: 12,
  glossary: ['shallow-copy', 'pass-by-value', 'slice-aliasing', 'pointer', 'copy-builtin'],
  objectives: [
    'Predict exactly what struct assignment copies: inline fields yes, pointees and backing data no',
    'Explain why `slices.Clone` and `maps.Clone` are shallow',
    'Write an explicit `Clone` function that deep-copies the parts that need it, including nil handling',
    'Decide when a shallow copy is fine and when a deep copy is required',
  ],
  skills: ['data-structures', 'fundamentals'],
  intro: md(
    "Assigning a struct copies the struct's **own memory**: every field's value, bit for bit. For strings, numbers, booleans and nested structs that is a complete, independent copy. For pointers, slices and maps, the field's value is a reference, so the copy gets the same reference and both structs **share** whatever it refers to. This is a **shallow copy**.",
    "Go never deep-copies implicitly, and the standard library has no generic deep copy. That is deliberate: deep copying is expensive, cycles are possible, and only you know which shared parts should be shared (a logger, a database handle) and which must be duplicated (a list of line items).",
    "So the rule is: when you need independence, write a `Clone` function that copies the reference fields you care about, one level at a time.",
  ),
  analogy: md(
    "Copying a struct is photocopying a form. Text written on the form (name, city) is duplicated. But if the form says \"see attached folder #17\", the photocopy says the same thing: both forms now point at one folder, and anyone who edits the folder affects both. A deep copy duplicates the folder too.",
  ),
  visual: {
    spec: {
      kind: 'exec',
      props: {
        title: 'Struct assignment is a shallow copy',
        code: traceCode,
        steps: [
          { line: 17, note: '`c` holds `Name` and `Home` inline. `Work` points at an `Address`; `Tags` refers to a backing array.', frames: frame({ name: 'ann', home: 'Oslo', tag: 'vip' }, null, 'c'), heap: heap('Oslo', 'vip') },
          { line: 18, note: '`d := c` copies all four fields. The pointer and the slice header are copied too, so they lead to the **same** objects.', frames: frame({ name: 'ann', home: 'Oslo', tag: 'vip' }, { name: 'ann', home: 'Oslo', tag: 'vip' }, 'd'), heap: heap('Oslo', 'vip') },
          { line: 19, note: '`Name` is inline: only `d` changes.', frames: frame({ name: 'ann', home: 'Oslo', tag: 'vip' }, { name: 'bob', home: 'Oslo', tag: 'vip' }, 'd'), heap: heap('Oslo', 'vip') },
          { line: 20, note: '`Home` is a nested struct, also inline: only `d` changes.', frames: frame({ name: 'ann', home: 'Oslo', tag: 'vip' }, { name: 'bob', home: 'Bergen', tag: 'vip' }, 'd'), heap: heap('Oslo', 'vip') },
          { line: 21, note: '`d.Work.City` writes through the shared pointer. `c.Work.City` is the same variable.', frames: frame({ name: 'ann', home: 'Oslo', tag: 'vip' }, { name: 'bob', home: 'Bergen', tag: 'vip' }, null), heap: heap('Paris', 'vip', 'work') },
          { line: 22, note: '`d.Tags[0]` writes into the shared backing array: `c.Tags` sees it.', frames: frame({ name: 'ann', home: 'Oslo', tag: 'new' }, { name: 'bob', home: 'Bergen', tag: 'new' }, 'both'), heap: heap('Paris', 'new', 'tags') },
          { line: 23, note: 'Inline fields stayed independent; referenced data is shared.', frames: frame({ name: 'ann', home: 'Oslo', tag: 'new' }, { name: 'bob', home: 'Bergen', tag: 'new' }, null), heap: heap('Paris', 'new'), output: 'ann Oslo Paris [new]\n' },
        ],
      },
    },
    caption: md(
      "Both `c` and `d` hold the same pointer value (illustrative address `0xc000014070`) and slice headers pointing at the same array. Edits to inline fields stay private; edits through a pointer or into a slice are shared. Heap placement is a model; escape analysis decides.",
    ),
  },
  internals: md(
    "### Spec guarantees",
    "- Assignment copies the value. For a struct, that is each field's value. A pointer's value is an address; a slice's value is its descriptor; a map's value is a reference to the map's data. None of those copy the referenced data.\n- Strings are immutable, so sharing their bytes is always safe; a copied string field behaves like an independent value.\n- Arrays inside structs are values: a `[4]int` field is copied element by element.",
    "### Library behavior",
    "- `slices.Clone(s)` allocates a new backing array and copies the elements with assignment. If the elements are pointers, slices or maps, those are shared: it is a shallow clone **of the elements**.\n- `maps.Clone(m)` is likewise shallow: \"New keys and values are set using ordinary assignment.\"\n- There is no `DeepCopy` in the standard library. `reflect.DeepEqual` compares deeply, but nothing copies deeply.",
    "### gc implementation detail",
    "Struct assignment compiles to a memory copy of `unsafe.Sizeof(T)` bytes (with write barriers for pointer fields when the destination is on the heap). That size excludes everything behind pointers, slices and maps, which is why copying a struct with a million-element slice field is as cheap as copying one with an empty slice.",
  ),
  deepDive: md(
    "### Writing a Clone function",
    "Copy the struct, then replace each reference field with a copy of what it refers to, recursing where elements themselves hold references:",
    fence(`func (d Doc) Clone() Doc {
	c := d // copies inline fields
	c.Tags = slices.Clone(d.Tags)
	c.Meta = maps.Clone(d.Meta)
	if d.Author != nil {
		a := *d.Author // copy the pointee
		c.Author = &a
	}
	c.Sections = make([]Section, len(d.Sections))
	for i, s := range d.Sections {
		s.Lines = slices.Clone(s.Lines) // one level deeper
		c.Sections[i] = s
	}
	return c
}`),
    "Note `slices.Clone(nil)` and `maps.Clone(nil)` return nil, so nil fields stay nil. If `Sections` was nil, the version above turns it into an empty non-nil slice; that is usually harmless, but check if your code or JSON output distinguishes them.",
    "### When shallow is right",
    "Sharing is often intended: a `*log.Logger`, a `*sql.DB`, a config that is never mutated after startup. Immutability is the cheapest way to avoid deep copies: if nobody writes to a slice after construction, sharing it is safe.",
    "### Round-tripping through encoding",
    "Encoding to JSON or gob and decoding back does produce a deep copy, but it is slow, drops unexported fields, and loses type information for interfaces. Prefer explicit `Clone` methods.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"maps"
	"slices"
)

type Person struct {
	Name string
}

type Section struct {
	Title string
	Lines []string
}

type Doc struct {
	Title    string
	Tags     []string
	Meta     map[string]string
	Author   *Person
	Sections []Section
}

func (d Doc) Clone() Doc {
	c := d
	c.Tags = slices.Clone(d.Tags)
	c.Meta = maps.Clone(d.Meta)
	if d.Author != nil {
		a := *d.Author
		c.Author = &a
	}
	c.Sections = make([]Section, len(d.Sections))
	for i, s := range d.Sections {
		s.Lines = slices.Clone(s.Lines)
		c.Sections[i] = s
	}
	return c
}

func main() {
	orig := Doc{
		Title:    "Guide",
		Tags:     []string{"go"},
		Meta:     map[string]string{"v": "1"},
		Author:   &Person{Name: "ann"},
		Sections: []Section{{Title: "Intro", Lines: []string{"hi"}}},
	}

	shallow := orig
	shallow.Tags[0] = "GO"
	shallow.Author.Name = "bob"
	fmt.Println(orig.Tags[0], orig.Author.Name)

	shallow2 := orig
	shallow2.Sections = slices.Clone(orig.Sections)
	shallow2.Sections[0].Title = "Start"
	shallow2.Sections[0].Lines[0] = "hello"
	fmt.Println(orig.Sections[0].Title, orig.Sections[0].Lines[0])

	deep := orig.Clone()
	deep.Tags[0] = "rust"
	deep.Meta["v"] = "2"
	deep.Author.Name = "cid"
	deep.Sections[0].Lines[0] = "bye"
	fmt.Println(orig.Tags[0], orig.Meta["v"], orig.Author.Name, orig.Sections[0].Lines[0])
	fmt.Println(deep.Tags[0], deep.Meta["v"], deep.Author.Name, deep.Sections[0].Lines[0])
}`,
    expectedOutput: `GO bob
Intro hello
GO 1 bob hello
rust 2 cid bye`,
  },
  walkthrough: [
    { lines: [26, 40], text: "`Clone` starts with `c := d` (copies `Title` and the references), then replaces each reference field with a copy. The `Author` pointee is copied only if the pointer is non-nil. Each `Section` gets its own `Lines`." },
    { lines: [51, 54], text: "Plain assignment: `Tags` and `Author` are shared, so the writes leak into `orig`." },
    { lines: [56, 60], text: "`slices.Clone` of `Sections` copies the `Section` structs (so `Title` is independent) but each copy's `Lines` header still points at the original array: \"Intro\" survived, \"hello\" leaked. Shallow clone of elements." },
    { lines: [62, 67], text: "After the deep `Clone`, every write stays in `deep`. `orig` still shows the values from before (including the earlier leaks)." },
    { lines: [68, 68], text: "The clone has its own tags, metadata, author and section lines." },
  ],
  mistakes: [
    {
      title: 'Treating struct assignment as a deep copy',
      wrong: `backup := cfg
cfg.Hosts[0] = "new" // backup.Hosts[0] changes too`,
      right: `backup := cfg
backup.Hosts = slices.Clone(cfg.Hosts)`,
      explanation: "No error: both structs simply share the slice's backing array. Any field that is a slice, map or pointer must be copied explicitly if you need a true snapshot.",
    },
    {
      title: 'Expecting slices.Clone or maps.Clone to be deep',
      wrong: `copyOfGroups := maps.Clone(groups) // map[string][]string
copyOfGroups["a"][0] = "x"         // modifies groups["a"] too`,
      right: `copyOfGroups := make(map[string][]string, len(groups))
for k, v := range groups {
	copyOfGroups[k] = slices.Clone(v)
}`,
      explanation: "Both helpers copy one level. When the elements or values are themselves references, clone them in a loop.",
    },
    {
      title: 'Dereferencing a nil pointer while deep-copying',
      wrong: `a := *d.Author // panics when Author is nil
c.Author = &a`,
      right: `if d.Author != nil {
	a := *d.Author
	c.Author = &a
}`,
      explanation: md(
        "A clone function must handle absent optional parts:",
        fence(`panic: runtime error: invalid memory address or nil pointer dereference`, 'text'),
      ),
    },
  ],
  bestPractices: [
    "Know which of your fields are references (pointers, slices, maps, channels, funcs, interfaces holding pointers); those are the ones shared by a copy.",
    "Give types that need independent copies an explicit `Clone` method, and test it by mutating the clone deeply.",
    "Preserve nil-ness in clones where it is meaningful (`slices.Clone(nil)` is nil).",
    "Prefer immutability over deep copying: data nobody writes to after construction is safe to share.",
    "Don't deep-copy handles like `*sql.DB` or loggers; sharing them is the point.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'Which writes are visible through `a`? What is printed?',
      code: `package main

import "fmt"

type Box struct {
	Label string
	Sizes [2]int
	Items []int
	Next  *Box
}

func main() {
	a := Box{Label: "a", Sizes: [2]int{1, 2}, Items: []int{1, 2}, Next: &Box{Label: "n"}}
	b := a
	b.Label = "b"
	b.Sizes[0] = 9
	b.Items[0] = 9
	b.Next.Label = "m"
	b.Items = append(b.Items, 3)
	fmt.Println(a.Label, a.Sizes, a.Items, a.Next.Label)
}`,
      answer: 'a [1 2] [9 2] m',
      explanation: "`Label` and the array `Sizes` are inline: independent. `Items[0]` writes into the shared backing array, and `Next.Label` through the shared pointer. The final `append` (no spare capacity) gives `b` a new array; `a.Items` keeps length 2.",
    },
    {
      kind: 'mcq',
      prompt: 'Given `type Team struct{ Members []Person }` and `type Person struct{ Name string; Skills []string }`, what does `t2 := Team{Members: slices.Clone(t.Members)}` share with `t`?',
      options: [
        'Nothing; it is a deep copy',
        'The Members backing array',
        'Each person\'s Skills backing array, but not the Person structs themselves',
        'Everything; slices.Clone returns the same slice',
      ],
      answer: 2,
      explanation: "`Clone` copies each `Person` value into a new array, so `Name` is independent, but each copied `Skills` header still points at the original skills array.",
    },
    {
      kind: 'findbug',
      prompt: '`Clone` is supposed to make the copy fully independent, but changing `c.Limits[\"cpu\"]` also changes the original. Click the line that needs fixing.',
      code: `type Quota struct {
	Owner  string
	Limits map[string]int
	Hosts  []string
}

func (q Quota) Clone() Quota {
	c := q
	c.Hosts = slices.Clone(q.Hosts)
	c.Limits = q.Limits
	return c
}`,
      bugLines: [10],
      explanation: "`c.Limits = q.Limits` copies the map reference, which `c := q` had already done. Use `c.Limits = maps.Clone(q.Limits)`.",
    },
  ],
  exercises: [
    {
      id: 'l2-nested-copying-ex1',
      title: 'Clone a playlist',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement `Clone(p Playlist) Playlist` returning a deep copy: no write to the clone (song titles, song tags, ratings, owner name) may affect the original. A nil `Owner` must stay nil, and a nil `Ratings` map must stay nil.",
      ),
      starter: `package main

import "fmt"

type User struct {
	Name string
}

type Song struct {
	Title string
	Tags  []string
}

type Playlist struct {
	Name    string
	Songs   []Song
	Ratings map[string]int
	Owner   *User
}

// Clone returns a deep copy of p.
func Clone(p Playlist) Playlist {
	// TODO: this is only a shallow copy
	return p
}

func main() {
	p := Playlist{Name: "mix", Songs: []Song{{"a", []string{"rock"}}}, Owner: &User{"ann"}}
	c := Clone(p)
	c.Songs[0].Tags[0] = "jazz"
	c.Owner.Name = "bob"
	fmt.Println(p.Songs[0].Tags[0], p.Owner.Name)
}`,
      solution: `package main

import (
	"fmt"
	"maps"
	"slices"
)

type User struct {
	Name string
}

type Song struct {
	Title string
	Tags  []string
}

type Playlist struct {
	Name    string
	Songs   []Song
	Ratings map[string]int
	Owner   *User
}

// Clone returns a deep copy of p.
func Clone(p Playlist) Playlist {
	c := p
	c.Ratings = maps.Clone(p.Ratings)
	if p.Owner != nil {
		u := *p.Owner
		c.Owner = &u
	}
	c.Songs = slices.Clone(p.Songs)
	for i := range c.Songs {
		c.Songs[i].Tags = slices.Clone(c.Songs[i].Tags)
	}
	return c
}

func main() {
	p := Playlist{Name: "mix", Songs: []Song{{"a", []string{"rock"}}}, Owner: &User{"ann"}}
	c := Clone(p)
	c.Songs[0].Tags[0] = "jazz"
	c.Owner.Name = "bob"
	fmt.Println(p.Songs[0].Tags[0], p.Owner.Name)
}`,
      hints: [
        "Start from `c := p`, then fix every reference field: `Songs`, each song's `Tags`, `Ratings` and `Owner`.",
        "`slices.Clone(p.Songs)` copies the `Song` structs; then loop with an index to clone each `Tags`.",
        "`maps.Clone(nil)` is nil. For `Owner`, copy the pointee only when it is non-nil.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import "testing"

func TestCloneDeep(t *testing.T) {
	p := Playlist{
		Name:    "mix",
		Songs:   []Song{{"a", []string{"rock", "live"}}, {"b", nil}},
		Ratings: map[string]int{"ann": 5},
		Owner:   &User{"ann"},
	}
	c := Clone(p)
	c.Name = "copy"
	c.Songs[0].Title = "z"
	c.Songs[0].Tags[0] = "jazz"
	c.Ratings["ann"] = 1
	c.Owner.Name = "bob"
	if p.Name != "mix" || p.Songs[0].Title != "a" || p.Songs[0].Tags[0] != "rock" {
		t.Fatalf("songs leaked into original: %+v", p.Songs)
	}
	if p.Ratings["ann"] != 5 {
		t.Fatal("ratings map is shared")
	}
	if p.Owner.Name != "ann" {
		t.Fatal("owner is shared")
	}
	if len(c.Songs) != 2 || c.Songs[1].Title != "b" || len(c.Songs[0].Tags) != 2 {
		t.Fatalf("clone lost data: %+v", c.Songs)
	}
}

func TestCloneNils(t *testing.T) {
	c := Clone(Playlist{Name: "empty"})
	if c.Owner != nil || c.Ratings != nil {
		t.Fatalf("nil fields should stay nil: %+v", c)
	}
}`,
      },
      expectedOutputDescription: '`TestCloneDeep` and `TestCloneNils` pass.',
    },
  ],
  summary: [
    'Struct assignment copies fields; pointer, slice and map fields copy references, so the data behind them is shared.',
    'Nested structs and arrays are inline and copied fully; strings are immutable and safe to share.',
    '`slices.Clone` and `maps.Clone` are shallow: they copy one level.',
    'Write explicit `Clone` methods for deep copies, copying pointees and nested slices/maps, and handling nil.',
    'Prefer immutability or intentional sharing over reflexive deep copying.',
  ],
  furtherReading: [
    { title: 'Language spec: Assignment statements', url: 'https://go.dev/ref/spec#Assignment_statements', kind: 'spec' },
    { title: 'slices.Clone', url: 'https://pkg.go.dev/slices#Clone', kind: 'package' },
    { title: 'maps.Clone', url: 'https://pkg.go.dev/maps#Clone', kind: 'package' },
    { title: 'Go FAQ: When are function parameters passed by value?', url: 'https://go.dev/doc/faq#pass_by_value', kind: 'official' },
  ],
  thinking: {
    model:
      'Copying a struct copies exactly what is inside the box: values inside are duplicated, references inside are duplicated as references. So the question "is this copy independent?" becomes "which fields, at any depth, are pointers, slices or maps, and should those be shared?"',
    questions: [
      'Which fields, at any depth, are pointers, slices or maps?',
      'For each of those, should the copy share the data (a logger, a DB handle) or own its own (line items)?',
      'Will anyone mutate the shared data after the copy is made?',
      'Can any of those fields be nil?',
      'Would making the data immutable remove the need for a deep copy at all?',
    ],
    approach: [
      'Walk the type and list every reference-typed field, recursively.',
      'Classify each as share on purpose or must duplicate.',
      'Write a `Clone` method that starts with `c := *x` and then replaces only the must-duplicate fields, using `slices.Clone`, `maps.Clone` or a nested `Clone`.',
      'Preserve nil: a nil slice or pointer should stay nil in the clone.',
      'Write a test that mutates the clone and checks the original is unchanged.',
    ],
    rulesOfThumb: [
      'Shallow copies are fine when nobody mutates the shared parts; immutability is cheaper than copying.',
      'Copy at trust boundaries: when you accept a slice or map you will keep, or return internal state to callers.',
      'Avoid reflection-based generic deep-copy libraries; they copy things that should be shared and struggle with cycles and unexported fields.',
      'When you add a reference-typed field to a struct with a `Clone` method, update `Clone` in the same change.',
    ],
    misconceptions: [
      {
        myth: 'Assigning one struct to another makes a deep copy.',
        reality: 'It is shallow. Inline values are copied, but slices, maps and pointees are shared.',
      },
      {
        myth: 'Strings inside a copied struct are shared and therefore risky.',
        reality: 'Strings are immutable, so sharing their bytes is always safe.',
      },
    ],
    models: ['where-is-the-state', 'one-owner-per-resource', 'name-the-tradeoff'],
  },
}
