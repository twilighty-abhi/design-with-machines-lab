import type { Lesson } from '../../../types/content.ts'
import { md } from './md-l6a.ts'

const layoutCode = `package main

import (
	"fmt"
	"unsafe"
)

type Loose struct {
	Active bool  // 1 byte
	ID     int64 // 8 bytes
	Flag   bool  // 1 byte
	Count  int32 // 4 bytes
}

type Tight struct {
	ID     int64
	Count  int32
	Active bool
	Flag   bool
}

func main() {
	fmt.Println(unsafe.Sizeof(Loose{}), unsafe.Sizeof(Tight{}))
}`

export const lesson: Lesson = {
  id: 'l6-struct-layout',
  moduleId: 'l6-m07-struct-layout',
  title: 'Struct layout in memory',
  minutes: 14,
  objectives: [
    'Measure a struct\'s size, alignment and field offsets with unsafe.Sizeof, Alignof and Offsetof',
    'Explain where padding comes from and why field order changes a struct\'s size',
    'Reorder fields to shrink a struct, and know when that\'s worth doing',
    'Know the special cases: zero-size fields and trailing zero-size fields',
  ],
  skills: ['performance'],
  intro: md(
    "A struct is laid out as a contiguous block of memory, one field after another. But fields can't start at just any byte: an `int64` wants an address that is a multiple of 8 on 64-bit platforms, an `int32` a multiple of 4. When a small field is followed by a bigger one, the compiler inserts **padding** bytes to reach the next aligned offset, and it pads the end so that arrays of the struct keep every element aligned.",
    "So the same fields in a different order can produce a different size. That's invisible in normal code, but it matters for types you hold millions of in memory, and for understanding cache behavior (next lesson). Package `unsafe` lets you measure it exactly, without any unsafe pointer tricks: `Sizeof`, `Alignof` and `Offsetof` are compile-time constants.",
    "All numbers in this lesson are for **amd64** (the same on arm64 and other 64-bit platforms that Go supports). 32-bit platforms differ: the alignment module covers that.",
  ),
  analogy: md(
    "Parking a mix of motorbikes and buses in a lot where buses may only park at bays numbered 0, 8, 16, .... A motorbike in bay 0 followed by a bus forces the bus to bay 8, leaving 7 empty spaces. Park both buses first and the motorbikes right behind them, and the same vehicles fit in far fewer bays.",
  ),
  visual: {
    spec: {
      kind: 'exec',
      props: {
        title: 'Field offsets and padding on amd64',
        code: layoutCode,
        steps: [
          {
            line: 9,
            note: '`Loose`: `Active` (1 byte) at offset 0. `ID` needs 8-byte alignment, so **7 bytes of padding** follow, and `ID` starts at offset 8.',
            frames: [{ func: 'Loose (24 bytes)', vars: [
              { name: 'Active', type: 'bool', value: 'offset 0, size 1', changed: true },
              { name: '(padding)', type: '7 bytes', value: 'offsets 1–7', changed: true },
              { name: 'ID', type: 'int64', value: 'offset 8, size 8', changed: true },
            ] }],
          },
          {
            line: 12,
            note: '`Flag` at 16, then 3 bytes of padding so `Count` (4-byte aligned) starts at 20. The struct ends at 24, a multiple of its alignment (8), so no tail padding is needed.',
            frames: [{ func: 'Loose (24 bytes)', vars: [
              { name: 'Active', type: 'bool', value: 'offset 0, size 1' },
              { name: '(padding)', type: '7 bytes', value: 'offsets 1–7' },
              { name: 'ID', type: 'int64', value: 'offset 8, size 8' },
              { name: 'Flag', type: 'bool', value: 'offset 16, size 1', changed: true },
              { name: '(padding)', type: '3 bytes', value: 'offsets 17–19', changed: true },
              { name: 'Count', type: 'int32', value: 'offset 20, size 4', changed: true },
            ] }],
          },
          {
            line: 16,
            note: '`Tight` has the same fields sorted from largest alignment to smallest: `ID` 0, `Count` 8, `Active` 12, `Flag` 13. The size is rounded up to a multiple of 8: **2 bytes of tail padding**, 16 bytes total.',
            frames: [{ func: 'Tight (16 bytes)', vars: [
              { name: 'ID', type: 'int64', value: 'offset 0, size 8', changed: true },
              { name: 'Count', type: 'int32', value: 'offset 8, size 4', changed: true },
              { name: 'Active', type: 'bool', value: 'offset 12, size 1', changed: true },
              { name: 'Flag', type: 'bool', value: 'offset 13, size 1', changed: true },
              { name: '(tail padding)', type: '2 bytes', value: 'offsets 14–15', changed: true },
            ] }],
          },
          {
            line: 23,
            note: 'Prints `24 16`: a third less memory for every `Tight` value, from reordering alone.',
            frames: [{ func: 'main', vars: [] }],
            output: '24 16\n',
          },
        ],
      },
    },
    caption: md(
      "Offsets and sizes are real values printed by `unsafe.Offsetof`/`Sizeof` on linux/amd64 with Go 1.27.5 (see the example). Each \"frame\" here is a struct's memory, top to bottom by offset, not a call frame.",
    ),
  },
  internals: md(
    "### Spec guarantees",
    "- `unsafe.Sizeof(x)`, `unsafe.Alignof(x)` and `unsafe.Offsetof(s.f)` are compile-time constants of type `uintptr`. They don't evaluate `x` and need no unsafe pointer use.\n- The spec's *Size and alignment guarantees* give minimums: e.g. `unsafe.Alignof` of a struct is the largest alignment of its fields; for any variable, `Alignof(x) >= 1`; an array's alignment equals its element's. Exact sizes of `int`, `uintptr` and pointers are platform-dependent.\n- A struct or array type has size zero if it contains no fields (or elements) of size greater than zero, and two distinct zero-size variables may have the same address.",
    "### gc implementation detail",
    "- Fields are laid out **in declaration order**; the gc compiler never reorders them. Each field is placed at the next offset that is a multiple of its alignment.\n- The struct's size is rounded up to a multiple of its alignment, so that in a `[]T` every element is aligned.\n- On amd64: `bool`, `int8`, `uint8` align to 1; `int16` to 2; `int32`, `float32` to 4; `int64`, `float64`, `int`, pointers, and therefore strings, slices, interfaces and maps (headers of pointer-aligned words) to 8.\n- A **trailing zero-size field** (e.g. `_ struct{}` at the end) gets one byte of padding plus alignment, because a pointer to it would otherwise point past the end of the struct into the next object: `struct{ N int64; _ struct{} }` is 16 bytes, not 8.",
    "### When reordering is worth it",
    "Sorting fields by decreasing alignment minimizes padding. Do it for types that exist in large numbers (millions of elements in slices or maps, per-request objects in hot paths), or when a smaller size drops the type into a smaller allocator size class. For ordinary types, prefer the field order that reads best: grouping related fields matters more to maintainers than 8 bytes. The `fieldalignment` analyzer from `golang.org/x/tools` reports structs that could be smaller (alignment module).",
  ),
  deepDive: md(
    "### Layout and the GC",
    "For pointer-containing types, the runtime records which words hold pointers. Putting pointer fields first means the pointer-containing prefix is shorter, so the GC can stop scanning an object earlier. The effect is small, and it's another gc implementation detail, but you'll see it in some standard library types.",
    "### Layout as a contract",
    "Because gc lays out fields in declaration order, code that must match an external binary layout (syscall structures, memory-mapped file formats, cgo) declares fields in exactly the external order and uses explicit `_ [N]byte` padding fields where needed. Never reorder such structs for size.",
    "### Measuring without unsafe in tests",
    "`reflect.TypeFor[T]().Size()` and `Field(i).Offset` (Go 1.22's `TypeFor`) give the same numbers through reflection, which is handy for table-driven layout tests.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"unsafe"
)

type Loose struct {
	Active bool  // 1 byte
	ID     int64 // 8 bytes
	Flag   bool  // 1 byte
	Count  int32 // 4 bytes
}

type Tight struct {
	ID     int64
	Count  int32
	Active bool
	Flag   bool
}

type WithEmpty struct {
	N int64
	_ struct{}
}

func main() {
	var l Loose
	fmt.Println("Loose size:", unsafe.Sizeof(l), "align:", unsafe.Alignof(l))
	fmt.Println("  Active", unsafe.Offsetof(l.Active), unsafe.Sizeof(l.Active))
	fmt.Println("  ID    ", unsafe.Offsetof(l.ID), unsafe.Sizeof(l.ID))
	fmt.Println("  Flag  ", unsafe.Offsetof(l.Flag), unsafe.Sizeof(l.Flag))
	fmt.Println("  Count ", unsafe.Offsetof(l.Count), unsafe.Sizeof(l.Count))

	var t Tight
	fmt.Println("Tight size:", unsafe.Sizeof(t), "align:", unsafe.Alignof(t))
	fmt.Println("  ID    ", unsafe.Offsetof(t.ID))
	fmt.Println("  Count ", unsafe.Offsetof(t.Count))
	fmt.Println("  Active", unsafe.Offsetof(t.Active))
	fmt.Println("  Flag  ", unsafe.Offsetof(t.Flag))

	fmt.Println("[]Loose x1000:", 1000*unsafe.Sizeof(l), "bytes")
	fmt.Println("[]Tight x1000:", 1000*unsafe.Sizeof(t), "bytes")
	fmt.Println("trailing zero-size field:", unsafe.Sizeof(WithEmpty{}))
	fmt.Println("struct{}:", unsafe.Sizeof(struct{}{}))
}`,
    expectedOutput: `Loose size: 24 align: 8
  Active 0 1
  ID     8 8
  Flag   16 1
  Count  20 4
Tight size: 16 align: 8
  ID     0
  Count  8
  Active 12
  Flag   13
[]Loose x1000: 24000 bytes
[]Tight x1000: 16000 bytes
trailing zero-size field: 16
struct{}: 0`,
  },
  walkthrough: [
    { lines: [8, 13], text: "Small, big, small, medium: the worst order. 1 + 7 (padding) + 8 + 1 + 3 (padding) + 4 = 24 bytes, of which 10 are padding." },
    { lines: [15, 20], text: "Largest alignment first: 8 + 4 + 1 + 1 = 14 bytes of data, rounded up to a multiple of 8: 16 bytes." },
    { lines: [28, 33], text: "`Offsetof` takes a selector expression `l.Field` and reports the field's byte offset from the start of the struct. These are constants evaluated at compile time." },
    { lines: [42, 43], text: "Per element the saving is 8 bytes; across a slice of a thousand values it is 8000 bytes, and the smaller array also fits more elements per cache line." },
    { lines: [22, 25], text: "A zero-size field at the end still costs padding: without it, `&w._` would point just past the struct, possibly at the next object, which would confuse the GC." },
    { lines: [45, 45], text: "`struct{}` itself takes no space, which is why `map[string]struct{}` sets and `chan struct{}` signals are free in memory." },
  ],
  mistakes: [
    {
      title: 'Interleaving small and large fields in a hot type',
      wrong: `type Point struct {
	Visible bool
	X       float64
	Dirty   bool
	Y       float64
	Layer   uint8
	Z       float64
} // 48 bytes on amd64`,
      right: `type Point struct {
	X, Y, Z float64
	Visible bool
	Dirty   bool
	Layer   uint8
} // 32 bytes on amd64`,
      explanation: "Each `bool` before a `float64` costs 7 bytes of padding. For a type stored by the million (geometry, particles, index entries), that's a third of the memory and a third more cache misses.",
    },
    {
      title: 'Reordering a struct that mirrors an external layout',
      wrong: `// Header matches a C struct / file format.
type Header struct {
	Version uint8
	Length  uint32 // reordered "for alignment"
	Magic   [3]byte
}`,
      right: `// Keep the external order; add explicit padding if needed.
type Header struct {
	Magic   [3]byte
	Version uint8
	Length  uint32
}`,
      explanation: "When a struct must match bytes defined elsewhere, its field order is a contract. Reordering silently breaks decoding. (Prefer `encoding/binary` over casting memory anyway.)",
    },
    {
      title: 'Assuming sizes are the same on every platform',
      wrong: `const recordSize = 24 // unsafe.Sizeof(Record{}) on my laptop`,
      right: `var recordSize = unsafe.Sizeof(Record{}) // computed per platform`,
      explanation: "`int`, `uintptr` and pointers are 4 bytes on 32-bit platforms, and alignment of 64-bit fields differs there too. Compute sizes, never hard-code them.",
    },
  ],
  bestPractices: [
    "Measure with `unsafe.Sizeof`/`Offsetof`; don't guess.",
    "For types held in large numbers, order fields from largest to smallest alignment.",
    "Elsewhere, keep the most readable field order; don't sacrifice clarity for a few bytes.",
    "Never reorder structs that mirror external layouts.",
    "Avoid trailing zero-size fields in compact types; put `_ struct{}` markers first if you need them.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'On amd64, what does this print?',
      code: `package main

import (
	"fmt"
	"unsafe"
)

type A struct {
	a bool
	b int32
	c bool
}

type B struct {
	b int32
	a bool
	c bool
}

type C struct {
	s string
	n int8
}

func main() {
	fmt.Println(unsafe.Sizeof(A{}), unsafe.Sizeof(B{}), unsafe.Sizeof(C{}))
}`,
      answer: '12 8 24',
      explanation: "A: bool at 0, 3 padding, int32 at 4, bool at 8, then tail padding to a multiple of 4 → 12. B: int32, bool, bool = 6 → rounded to 8. C: a string header is 16 bytes (pointer + length), plus 1 byte, rounded to a multiple of 8 → 24.",
    },
    {
      kind: 'mcq',
      prompt: 'Which statement is a **gc implementation detail** rather than a spec guarantee?',
      options: [
        'unsafe.Sizeof is a compile-time constant',
        'A struct\'s alignment is at least as large as each field\'s alignment',
        'Struct fields are laid out in memory in declaration order',
        'An array\'s alignment equals its element type\'s alignment',
      ],
      answer: 2,
      explanation: "The spec defines `unsafe.Sizeof` as constant and gives the alignment guarantees, but it doesn't require any particular field order in memory. The gc compiler happens to (and reliably does) use declaration order.",
    },
    {
      kind: 'mcq',
      prompt: 'Why does a struct ending in a zero-size field get extra padding?',
      options: [
        'Because zero-size types are illegal at the end of a struct',
        'So that a pointer to that field doesn\'t point past the end of the struct into another object',
        'To make the struct comparable',
        'Because the spec requires all structs to be at least 16 bytes',
      ],
      answer: 1,
      explanation: "A pointer to a trailing zero-size field would equal the address just past the struct, which could belong to a different object and keep it alive in the GC. The compiler pads to avoid that.",
    },
  ],
  exercises: [
    {
      id: 'l6-struct-layout-ex1',
      title: 'Shrink the Event struct',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "`Event` is stored by the million. On amd64 it currently takes 40 bytes. **Reorder its fields** (keep the same names and types) so that `unsafe.Sizeof(Event{})` is **24** on 64-bit platforms.",
        "The test checks the size and that every field still holds its value.",
      ),
      starter: `package main

import (
	"fmt"
	"unsafe"
)

// TODO: reorder the fields to minimize padding.
type Event struct {
	Valid   bool
	At      int64
	Kind    uint8
	ID      int64
	Retries uint16
	Code    int32
}

func main() {
	fmt.Println(unsafe.Sizeof(Event{}))
}`,
      solution: `package main

import (
	"fmt"
	"unsafe"
)

type Event struct {
	At      int64
	ID      int64
	Code    int32
	Retries uint16
	Valid   bool
	Kind    uint8
}

func main() {
	fmt.Println(unsafe.Sizeof(Event{}))
}`,
      hints: [
        "Write down each field's size and alignment: int64 = 8, int32 = 4, uint16 = 2, bool and uint8 = 1.",
        "Order from largest alignment to smallest so no field needs padding before it.",
        "8 + 8 + 4 + 2 + 1 + 1 = 24, already a multiple of 8.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"testing"
	"unsafe"
)

func TestEventSize(t *testing.T) {
	if unsafe.Sizeof(uintptr(0)) != 8 {
		t.Skip("size target applies to 64-bit platforms")
	}
	if got := unsafe.Sizeof(Event{}); got != 24 {
		t.Fatalf("unsafe.Sizeof(Event{}) = %d, want 24", got)
	}
}

func TestEventFields(t *testing.T) {
	e := Event{Valid: true, At: 1, Kind: 2, ID: 3, Retries: 4, Code: 5}
	if !e.Valid || e.At != 1 || e.Kind != 2 || e.ID != 3 || e.Retries != 4 || e.Code != 5 {
		t.Fatalf("fields lost their values: %+v", e)
	}
}`,
      },
      expectedOutputDescription: 'Both tests pass.',
    },
  ],
  summary: [
    'unsafe.Sizeof, Alignof and Offsetof are compile-time constants that reveal layout exactly.',
    'Each field starts at a multiple of its alignment; the struct size is rounded to a multiple of the struct\'s alignment.',
    'gc lays out fields in declaration order, so ordering from largest to smallest alignment minimizes padding.',
    'A trailing zero-size field adds padding; struct{} alone is free.',
    'Shrink structs that exist in large numbers; keep readable order elsewhere and never reorder external layouts.',
  ],
  furtherReading: [
    { title: 'Language spec: Size and alignment guarantees', url: 'https://go.dev/ref/spec#Size_and_alignment_guarantees', kind: 'spec' },
    { title: 'Package unsafe', url: 'https://pkg.go.dev/unsafe', kind: 'package' },
    { title: 'fieldalignment analyzer', url: 'https://pkg.go.dev/golang.org/x/tools/go/analysis/passes/fieldalignment', kind: 'package' },
  ],
  glossary: ['struct-padding', 'unsafe', 'struct', 'comparable'],
  thinking: {
    model: 'A struct is its fields laid out in declaration order, each placed at the next offset that suits its alignment, with gaps filled by padding. Field order is a size decision you make every time you write a struct, whether you notice or not.',
    questions: [
      'What is the size, alignment and offset of each field on the target platform?',
      'Where is the padding, and would reordering remove it?',
      'How many of these values exist at once: a few, or millions in a slice?',
      'Does this layout have to match something external (a file format, C struct, wire protocol)?',
    ],
    approach: [
      'Print unsafe.Sizeof, Alignof and Offsetof for the struct, or run the fieldalignment analyzer.',
      'Mark the gaps between fields and at the end.',
      'If the type is numerous or hot, reorder fields from largest to smallest alignment and measure the new size.',
      'Keep logical grouping for types that are few or that mirror an external layout; document why.',
    ],
    rulesOfThumb: [
      'Ordering fields by decreasing alignment usually gives the smallest struct.',
      'Shrinking a struct matters when there are many of them; for a config type, readability wins.',
      'Sizes differ between 32-bit and 64-bit targets because int, uintptr and pointers change width.',
      'Never reorder a struct used with unsafe, cgo or binary encoding that depends on its layout.',
    ],
    misconceptions: [
      { myth: 'The compiler reorders fields to remove padding.', reality: 'Go keeps fields in declaration order; packing them well is your job.' },
    ],
    models: ['first-principles-physics', 'estimate-first'],
  },
}
