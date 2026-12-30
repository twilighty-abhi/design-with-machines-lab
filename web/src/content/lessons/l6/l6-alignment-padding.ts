import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l6b.ts'

const vizCode = `package main

import (
	"fmt"
	"unsafe"
)

type Loose struct {
	Active bool
	ID     int64
	Flag   bool
	Count  int32
	Kind   bool
}

type Tight struct {
	ID     int64
	Count  int32
	Active bool
	Flag   bool
	Kind   bool
}

func main() {
	fmt.Println(unsafe.Sizeof(Loose{}), unsafe.Sizeof(Tight{}))
}`

const L = (off: number) => '0xc0000140' + off.toString(16).padStart(2, '0')
const T = (off: number) => '0xc0000160' + off.toString(16).padStart(2, '0')

export const lesson: Lesson = {
  id: 'l6-alignment-padding',
  moduleId: 'l6-m08-alignment-padding',
  title: 'Alignment rules and padding',
  minutes: 14,
  glossary: ['struct-padding', 'unsafe', 'atomic', 'struct'],
  objectives: [
    'State what the spec guarantees about size and alignment, and what it leaves to the implementation',
    'Compute a struct\'s offsets, padding and size by hand, and confirm them with unsafe.Sizeof, Alignof and Offsetof',
    'Shrink a struct by ordering fields from largest to smallest alignment',
    'Explain why 64-bit atomics need care on 32-bit platforms and how atomic.Int64 solves it',
  ],
  skills: ['performance', 'data-structures'],
  intro: md(
    "Every type has an **alignment**: the CPU wants an `int64` to start at an address that is a multiple of 8, an `int32` at a multiple of 4, and so on. To honour that inside a struct, the compiler inserts invisible **padding** bytes between fields, and again at the end so that the next element of an array is also aligned.",
    "Padding is wasted memory. One struct wasting 16 bytes is irrelevant; a slice of ten million of them wastes 160 MB, fits fewer elements per cache line and makes the GC scan more. Reordering fields costs nothing and is one of the cheapest memory wins in Go. This lesson continues [Struct layout in memory](/lesson/l6-struct-layout) by explaining *why* the gaps appear and how to remove them.",
  ),
  analogy: md(
    "Think of a bookshelf where big books may only start at marked positions every 8 cm, and medium books every 4 cm. Put a thin pamphlet first and the next big book must skip to the next 8 cm mark, leaving a gap. Shelve the big books first, then the medium ones, then the pamphlets, and the gaps mostly vanish. The books are the same; only the order changed.",
  ),
  visual: {
    spec: {
      kind: 'exec',
      props: {
        title: 'Field offsets and padding on amd64 (Loose vs Tight)',
        code: vizCode,
        steps: [
          {
            line: 9,
            note: '`Loose` starts at offset 0. `Active` is a `bool`: size 1, alignment 1, so it sits at offset 0. Each row below is one field or one run of padding; the address column shows offset from the struct start.',
            frames: [{ func: 'Loose (32 bytes)', vars: [
              { name: 'Active', type: 'bool @0', value: 'false', addr: L(0), changed: true },
            ] }],
          },
          {
            line: 10,
            note: '`ID` is an `int64` with alignment 8. The next free offset is 1, which is not a multiple of 8, so the compiler inserts **7 bytes of padding** and places `ID` at offset 8.',
            frames: [{ func: 'Loose (32 bytes)', vars: [
              { name: 'Active', type: 'bool @0', value: 'false', addr: L(0) },
              { name: '(padding)', type: '[7]byte @1', value: 'unused', addr: L(1), changed: true },
              { name: 'ID', type: 'int64 @8', value: '0', addr: L(8), changed: true },
            ] }],
          },
          {
            line: 12,
            note: '`Flag` (bool) fits at 16. `Count` is an `int32` (alignment 4): offset 17 is not a multiple of 4, so **3 padding bytes** push it to 20.',
            frames: [{ func: 'Loose (32 bytes)', vars: [
              { name: 'Active', type: 'bool @0', value: 'false', addr: L(0) },
              { name: '(padding)', type: '[7]byte @1', value: 'unused', addr: L(1) },
              { name: 'ID', type: 'int64 @8', value: '0', addr: L(8) },
              { name: 'Flag', type: 'bool @16', value: 'false', addr: L(16), changed: true },
              { name: '(padding)', type: '[3]byte @17', value: 'unused', addr: L(17), changed: true },
              { name: 'Count', type: 'int32 @20', value: '0', addr: L(20), changed: true },
            ] }],
          },
          {
            line: 13,
            note: '`Kind` lands at 24, so the fields end at offset 25. The struct\'s alignment is its largest field alignment (8), and its size must be a multiple of that, so **7 bytes of tail padding** round it up to **32**. 17 of the 32 bytes are padding.',
            frames: [{ func: 'Loose (32 bytes)', vars: [
              { name: 'Active', type: 'bool @0', value: 'false', addr: L(0) },
              { name: '(padding)', type: '[7]byte @1', value: 'unused', addr: L(1) },
              { name: 'ID', type: 'int64 @8', value: '0', addr: L(8) },
              { name: 'Flag', type: 'bool @16', value: 'false', addr: L(16) },
              { name: '(padding)', type: '[3]byte @17', value: 'unused', addr: L(17) },
              { name: 'Count', type: 'int32 @20', value: '0', addr: L(20) },
              { name: 'Kind', type: 'bool @24', value: 'false', addr: L(24), changed: true },
              { name: '(tail padding)', type: '[7]byte @25', value: 'unused', addr: L(25), changed: true },
            ] }],
          },
          {
            line: 17,
            note: '`Tight` has the same fields, largest alignment first. `ID` takes offsets 0–7 with no padding before it.',
            frames: [{ func: 'Tight (16 bytes)', vars: [
              { name: 'ID', type: 'int64 @0', value: '0', addr: T(0), changed: true },
            ] }],
          },
          {
            line: 18,
            note: '`Count` (alignment 4) starts at 8, already a multiple of 4. Still no padding.',
            frames: [{ func: 'Tight (16 bytes)', vars: [
              { name: 'ID', type: 'int64 @0', value: '0', addr: T(0) },
              { name: 'Count', type: 'int32 @8', value: '0', addr: T(8), changed: true },
            ] }],
          },
          {
            line: 21,
            note: 'The three bools pack into 12, 13 and 14. One byte of tail padding rounds 15 up to **16**, a multiple of 8.',
            frames: [{ func: 'Tight (16 bytes)', vars: [
              { name: 'ID', type: 'int64 @0', value: '0', addr: T(0) },
              { name: 'Count', type: 'int32 @8', value: '0', addr: T(8) },
              { name: 'Active', type: 'bool @12', value: 'false', addr: T(12), changed: true },
              { name: 'Flag', type: 'bool @13', value: 'false', addr: T(13), changed: true },
              { name: 'Kind', type: 'bool @14', value: 'false', addr: T(14), changed: true },
              { name: '(tail padding)', type: '[1]byte @15', value: 'unused', addr: T(15), changed: true },
            ] }],
          },
          {
            line: 25,
            note: 'Same data, half the memory: the program prints `32 16`.',
            frames: [{ func: 'main', vars: [] }],
            output: '32 16\n',
          },
        ],
      },
    },
    caption: md(
      "Step through how the gc compiler lays out the two structs on amd64. Each row is a field (or a run of padding) with its offset in the type column. The base addresses are illustrative; the offsets and sizes are the real values `unsafe.Offsetof` and `unsafe.Sizeof` report.",
    ),
  },
  internals: md(
    "### Spec guarantees",
    "The spec's [Size and alignment guarantees](https://go.dev/ref/spec#Size_and_alignment_guarantees) section is short:",
    "- Sizes of the numeric types are fixed: `int8`/`uint8`/`byte` 1, `int16` 2, `int32`/`float32` 4, `int64`/`float64`/`complex64` 8, `complex128` 16.\n- `unsafe.Alignof(x)` is at least 1 for any variable.\n- A struct's alignment is the largest alignment of its fields (at least 1).\n- An array's alignment is the alignment of its element type.\n- A struct or array with no non-zero-size fields/elements has size zero, and two distinct zero-size variables may share an address.",
    "That is all. The spec does **not** give the alignment of `int64` on any particular platform, does not promise that `int` is 8 bytes, and does not even promise declaration-order layout.",
    "### gc implementation detail",
    "The gc compiler lays fields out in declaration order, placing each at the next offset that is a multiple of its alignment, then rounds the total size up to a multiple of the struct's alignment. On 64-bit platforms (amd64, arm64) 8-byte types align to 8. On 32-bit platforms (386, arm, 32-bit mips) `int64`, `uint64`, `float64` and `complex128` align to only **4**, and pointers, `int` and `uintptr` are 4 bytes. Recorded on this machine with the same program built twice:",
    fence(`$ go run .                # amd64
Loose size 32 align 8
Tight size 16 align 8
$ GOARCH=386 go run .     # 32-bit x86, runs on an amd64 Linux host
Loose size 24 align 4
Tight size 16 align 4`, 'text'),
    "If you need C-compatible layout (for example when passing a struct to a system call or to C), mark the struct with a `_ structs.HostLayout` field (Go 1.23+); otherwise treat layout as an implementation detail you measure, not one you assume.",
    "### Two subtleties",
    "- **Trailing zero-size fields get padding.** `struct{ N int64; End struct{} }` is 16 bytes on amd64, not 8, because a pointer to `End` must not point past the object into the next one. Put zero-size fields first if you use them as markers.\n- **Tail padding is per element.** A `[1000]Loose` is exactly `1000 * 32` bytes; arrays never pack elements tighter than `Sizeof`.",
  ),
  deepDive: md(
    "### 64-bit atomics on 32-bit platforms",
    "`atomic.AddInt64` on a plain `int64` field requires that field to be 8-byte aligned, even on 386 and arm where `int64` normally aligns to 4. The `sync/atomic` docs (in the BUGS section) make this the caller's responsibility: only the first word of an allocated struct, array or slice, a global, or a local variable can be relied on to be 64-bit aligned. Code that put a `bool` before an `int64` counter worked on amd64 and **panicked** on 32-bit ARM.",
    "Go 1.19 added `atomic.Int64` and `atomic.Uint64`, which carry an internal alignment marker so the compiler always 8-aligns them. Recorded on 386:",
    fence(`type Stats  struct { Ready bool; Hits int64 }         // Hits at offset 4, size 12
type AStats struct { Ready bool; Hits atomic.Int64 }  // Hits at offset 8, size 16`),
    "That is one more reason to prefer the typed atomics over the `atomic.AddInt64(&x, 1)` functions.",
    "### Tooling",
    "The `fieldalignment` analyzer in `golang.org/x/tools` reports structs that could be smaller and can print the optimal order. It is not part of `go vet`; run it on hot data types, not on every struct. Reordering exported struct fields is also not free: it changes the order of positional composite literals and of `encoding/json` output, so readability and API stability can win over 8 saved bytes.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"unsafe"
)

type Loose struct {
	Active bool
	ID     int64
	Flag   bool
	Count  int32
	Kind   bool
}

type Tight struct {
	ID     int64
	Count  int32
	Active bool
	Flag   bool
	Kind   bool
}

func main() {
	var l Loose
	fmt.Println("Loose size", unsafe.Sizeof(l), "align", unsafe.Alignof(l))
	fmt.Println("  Active", unsafe.Offsetof(l.Active))
	fmt.Println("  ID    ", unsafe.Offsetof(l.ID))
	fmt.Println("  Flag  ", unsafe.Offsetof(l.Flag))
	fmt.Println("  Count ", unsafe.Offsetof(l.Count))
	fmt.Println("  Kind  ", unsafe.Offsetof(l.Kind))

	var t Tight
	fmt.Println("Tight size", unsafe.Sizeof(t), "align", unsafe.Alignof(t))
	fmt.Println("  ID    ", unsafe.Offsetof(t.ID))
	fmt.Println("  Count ", unsafe.Offsetof(t.Count))
	fmt.Println("  Active", unsafe.Offsetof(t.Active))
	fmt.Println("  Flag  ", unsafe.Offsetof(t.Flag))
	fmt.Println("  Kind  ", unsafe.Offsetof(t.Kind))

	fmt.Println("[]Loose x1000:", 1000*unsafe.Sizeof(l), "bytes")
	fmt.Println("[]Tight x1000:", 1000*unsafe.Sizeof(t), "bytes")
}`,
    expectedOutput: `Loose size 32 align 8
  Active 0
  ID     8
  Flag   16
  Count  20
  Kind   24
Tight size 16 align 8
  ID     0
  Count  8
  Active 12
  Flag   13
  Kind   14
[]Loose x1000: 32000 bytes
[]Tight x1000: 16000 bytes`,
  },
  walkthrough: [
    { lines: [8, 14], text: "`Loose` interleaves 1-byte bools with 8- and 4-byte integers, which forces padding before `ID` and `Count` and at the end." },
    { lines: [16, 22], text: "`Tight` holds the same fields sorted by alignment, largest first: 8, 4, then three 1-byte bools." },
    { lines: [25, 31], text: "`unsafe.Sizeof`, `Alignof` and `Offsetof` are evaluated at compile time; the expressions aren't executed. The gaps 1→8 and 17→20 in the offsets are the padding." },
    { lines: [33, 39], text: "`Tight` has no interior padding: 8 + 4 + 1 + 1 + 1 = 15, rounded up to 16 to stay a multiple of the 8-byte alignment." },
    { lines: [41, 42], text: "Multiply by element count to see what padding costs in a slice. The output is for amd64; on 386 `Loose` is 24 bytes because `int64` aligns to 4 there." },
  ],
  mistakes: [
    {
      title: 'Assuming the layout is the same on every platform',
      wrong: `// "Header is 16 bytes", hard-coded into a binary file format
var buf [16]byte
copy(buf[:], unsafe.Slice((*byte)(unsafe.Pointer(&h)), 16))`,
      right: `// Encode fields explicitly with a fixed byte order
buf := binary.LittleEndian.AppendUint64(nil, h.ID)
buf = binary.LittleEndian.AppendUint32(buf, h.Count)`,
      explanation: "Sizes, alignments and padding differ between 32- and 64-bit targets, and padding bytes have unspecified contents. Never treat a Go struct's memory as a wire or file format; encode fields with `encoding/binary` or a real serialization format.",
    },
    {
      title: 'Plain int64 counter used atomically after a smaller field',
      wrong: `type Stats struct {
	ready bool
	hits  int64 // offset 4 on 386 and arm
}

atomic.AddInt64(&s.hits, 1)`,
      right: `type Stats struct {
	ready bool
	hits  atomic.Int64 // always 8-byte aligned
}

s.hits.Add(1)`,
      explanation: "On 32-bit platforms the 64-bit atomic functions panic at run time on an unaligned address (`unaligned 64-bit atomic operation`). `atomic.Int64` is aligned by the compiler on every platform, and its method API also stops anyone from accessing the field non-atomically.",
    },
    {
      title: 'Ending a struct with a zero-size field',
      wrong: `type Node struct {
	Val  int64
	_    struct{} // marker, 8 bytes of padding on amd64
}`,
      right: `type Node struct {
	_   struct{}
	Val int64
}`,
      explanation: "A final zero-size field gets padding so that its address stays inside the object. The first version is 16 bytes on amd64; the second is 8.",
    },
  ],
  bestPractices: [
    "For hot, numerous types, order fields from largest to smallest alignment: 8-byte (pointers, `int64`, `float64`, strings, slices), then 4, 2, 1.",
    "Measure with `unsafe.Sizeof` or the `fieldalignment` analyzer rather than counting in your head, and keep a small test asserting the size of types where it matters.",
    "Use `atomic.Int64`/`atomic.Uint64` instead of plain 64-bit fields with `atomic.AddInt64`.",
    "Group fields for readability first; only reorder for size where there are many instances or the type sits in a hot cache-sensitive loop.",
    "Never depend on struct memory layout for I/O; use `encoding/binary` and mark C-shared layouts with `structs.HostLayout`.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'What does this print on amd64 (the sandbox platform)?',
      code: `package main

import (
	"fmt"
	"unsafe"
)

type Inner struct {
	x bool
	y int32
}

type P struct {
	a [3]byte
	b int16
	c Inner
	d bool
}

func main() {
	var p P
	fmt.Println(unsafe.Offsetof(p.b), unsafe.Offsetof(p.c), unsafe.Sizeof(p), unsafe.Alignof(p))
}`,
      answer: '4 8 20 4',
      explanation: "An array aligns like its element, so `a` (`[3]byte`) has alignment 1 and fills offsets 0–2. `b` (`int16`, alignment 2) can't start at 3, so it goes to 4. A nested struct aligns like its most-aligned field: `Inner` has alignment 4 and size 8 (`x`, 3 bytes padding, `y`), so `c` moves from 6 to 8. `d` lands at 16, and 17 rounds up to 20, a multiple of `P`'s alignment, 4. No field is 8-byte aligned, so `P` never needs 8-byte padding even on amd64.",
    },
    {
      kind: 'mcq',
      prompt: 'Which of these does the Go **spec** guarantee?',
      options: [
        '`int64` is 8-byte aligned on every platform',
        '`int` is 8 bytes on 64-bit platforms',
        'A struct\'s alignment is the largest alignment of its fields',
        'Struct fields are laid out in declaration order with minimal padding',
      ],
      answer: 2,
      explanation: "The spec only fixes numeric type sizes and a few alignment relationships, including that a struct is as aligned as its most-aligned field. `int64` alignment is 4 on 386 and arm; the size of `int` and the field order in memory are implementation choices.",
    },
    {
      kind: 'mcq',
      prompt: 'What is `unsafe.Sizeof([4]struct{ x int64; y bool }{})` on amd64?',
      options: ['36', '40', '64', '72'],
      answer: 2,
      explanation: "Each element is 9 bytes of data rounded up to 16 (alignment 8). Arrays never pack elements tighter than their size, so 4 × 16 = 64.",
    },
    {
      kind: 'findbug',
      prompt: 'This code passes all tests on amd64 but panics on a 32-bit ARM device. Click the line that causes it.',
      code: `type Limiter struct {
	enabled bool
	count   int64
}

func (l *Limiter) Hit() int64 {
	return atomic.AddInt64(&l.count, 1)
}`,
      bugLines: [3],
      explanation: "On 32-bit ARM `count` sits at offset 4, which is not 8-byte aligned, so the 64-bit atomic operation panics. Declare `count atomic.Int64` (or move it first) so it is always 8-aligned.",
    },
  ],
  exercises: [
    {
      id: 'l6-alignment-padding-ex1',
      title: 'Shrink the Event struct',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "`Event` is stored by the million in an in-memory log, and on amd64 it is 40 bytes. Reorder its fields (don't rename, retype, add or remove any) so `unsafe.Sizeof(Event{})` is **32**, the smallest possible size for these fields.",
        "The test checks the size and that every field still exists with its type.",
      ),
      starter: `package main

import (
	"fmt"
	"unsafe"
)

// TODO: reorder the fields to bring the size down to 32 bytes.
type Event struct {
	Seen    bool
	At      int64
	Code    int16
	Retried bool
	Size    int32
	Pri     uint8
	ID      uint64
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
	ID      uint64
	Size    int32
	Code    int16
	Seen    bool
	Retried bool
	Pri     uint8
}

func main() {
	fmt.Println(unsafe.Sizeof(Event{}))
}`,
      hints: [
        "List each field's alignment: `int64`/`uint64` 8, `int32` 4, `int16` 2, `bool`/`uint8` 1.",
        "Place fields in order of decreasing alignment so no field ever needs padding before it.",
        "8 + 8 + 4 + 2 + 1 + 1 + 1 = 25 bytes of data, rounded up to a multiple of 8 gives 32.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"reflect"
	"testing"
	"unsafe"
)

func TestEventSize(t *testing.T) {
	if got := unsafe.Sizeof(Event{}); got != 32 {
		t.Fatalf("unsafe.Sizeof(Event{}) = %d, want 32", got)
	}
	want := map[string]string{
		"Seen": "bool", "At": "int64", "Code": "int16", "Retried": "bool",
		"Size": "int32", "Pri": "uint8", "ID": "uint64",
	}
	rt := reflect.TypeFor[Event]()
	if rt.NumField() != len(want) {
		t.Fatalf("Event has %d fields, want %d", rt.NumField(), len(want))
	}
	for name, typ := range want {
		f, ok := rt.FieldByName(name)
		if !ok || f.Type.String() != typ {
			t.Errorf("field %s missing or not %s", name, typ)
		}
	}
}`,
      },
      expectedOutputDescription: '`TestEventSize` passes: Event is 32 bytes with the same seven fields.',
    },
  ],
  summary: [
    'Every type has an alignment; the compiler pads between fields and at the end of a struct to honour it.',
    'The spec fixes numeric sizes and a few alignment rules; per-platform alignment and field layout are gc implementation details.',
    'Ordering fields from largest to smallest alignment removes most padding at zero cost.',
    'On 32-bit platforms int64 aligns to 4, so use atomic.Int64 for 64-bit atomics.',
    'Measure with unsafe.Sizeof/Alignof/Offsetof and never use struct memory as a serialization format.',
  ],
  furtherReading: [
    { title: 'Language spec: Size and alignment guarantees', url: 'https://go.dev/ref/spec#Size_and_alignment_guarantees', kind: 'spec' },
    { title: 'Package unsafe', url: 'https://pkg.go.dev/unsafe', kind: 'package' },
    { title: 'Package sync/atomic (see the BUGS note on 64-bit alignment)', url: 'https://pkg.go.dev/sync/atomic', kind: 'package' },
    { title: 'Package structs (HostLayout)', url: 'https://pkg.go.dev/structs', kind: 'package' },
    { title: 'fieldalignment analyzer', url: 'https://pkg.go.dev/golang.org/x/tools/go/analysis/passes/fieldalignment', kind: 'package' },
  ],
  thinking: {
    model: 'Alignment is the address rule each type needs, and padding is the space the compiler inserts to keep that rule. The spec guarantees only a few minimum facts; the exact numbers belong to the target platform, so compute them for the target, not your laptop.',
    questions: [
      'What is each field\'s alignment on the platforms I ship to, including 32-bit ones?',
      'Is this field used with 64-bit atomic operations, and is it guaranteed 8-byte aligned?',
      'Does the struct end in a zero-size field that adds unexpected trailing padding?',
      'Is the guarantee I rely on from the spec, or just what gc does today?',
    ],
    approach: [
      'Walk the fields in order: round the offset up to the field\'s alignment, place it, add its size.',
      'Round the total up to the struct\'s alignment (the largest field alignment).',
      'Confirm with unsafe.Offsetof and Sizeof, building for each target GOARCH you support.',
      'Use atomic.Int64 and atomic.Uint64 types for 64-bit atomics so alignment is handled for you.',
    ],
    rulesOfThumb: [
      'A struct\'s alignment is the largest alignment of its fields; its size is a multiple of that.',
      'On 32-bit platforms a plain int64 is not guaranteed 8-byte aligned inside a struct; the atomic types fix that.',
      'Put a zero-size field first, not last, to avoid trailing padding.',
    ],
    misconceptions: [
      { myth: 'unsafe.Sizeof gives the same answer on every platform.', reality: 'It is a compile-time constant for the target; int, pointers and alignments differ between 32-bit and 64-bit builds.' },
    ],
    models: ['run-it-in-your-head', 'first-principles-physics'],
  },
}
