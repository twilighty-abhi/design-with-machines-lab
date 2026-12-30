import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l6c.ts'

const traceCode = `package main

import (
	"fmt"
	"unsafe"
)

func main() {
	buf := []byte("hello")
	s := unsafe.String(unsafe.SliceData(buf), len(buf))
	c := string(buf)
	buf[0] = 'J'
	fmt.Println(s, c)
}`

const A = 'arr1'
const C = 'arr2'
const arr = (first: string, changed = false) => ({ id: A, label: '[5]byte (buf backing array)', fields: [{ name: 'bytes', type: '[5]byte', value: `"${first}ello"`, changed }] })
const copyArr = { id: C, label: '[5]byte (copy made by string(buf))', fields: [{ name: 'bytes', type: '[5]byte', value: '"hello"' }] }

export const lesson: Lesson = {
  id: 'l6-unsafe-slice-string',
  moduleId: 'l6-m17-unsafe',
  title: 'Zero-copy with unsafe.Slice and unsafe.String',
  minutes: 12,
  glossary: ['unsafe', 'slice', 'string', 'backing-array'],
  objectives: [
    'Explain why string(b) and []byte(s) copy, and when the compiler already avoids the copy',
    'Convert between []byte and string without copying using unsafe.String, unsafe.StringData, unsafe.Slice and unsafe.SliceData',
    'State the immutability promise that zero-copy conversion requires, and what breaks if you violate it',
    'Measure the saved allocation with testing.AllocsPerRun',
  ],
  skills: ['performance'],
  intro: md(
    "A Go string is an immutable byte sequence; a `[]byte` is mutable. Because of that, the conversions `string(b)` and `[]byte(s)` **copy** the bytes: otherwise a later write to the slice would change a string that the language promises never changes. For most code that copy is cheap and correct.",
    "In a hot path that converts large buffers many times, though, the copies show up in profiles as allocation and GC work. Go 1.20 added four functions that build one representation from the other's pointer **without copying**: `unsafe.String(ptr, len)`, `unsafe.StringData(s)`, `unsafe.Slice(ptr, len)` and `unsafe.SliceData(b)`. (`unsafe.Slice` itself arrived in Go 1.17.) They replace the old, now-deprecated `reflect.StringHeader`/`SliceHeader` tricks.",
    "The catch: you take over the compiler's job of keeping strings immutable. If the bytes change while the string exists, your program's behavior is wrong in ways nothing will report.",
  ),
  analogy: md(
    "`string(b)` is photocopying a whiteboard so others can read a version nobody can erase. `unsafe.String` is pointing a camera at the whiteboard and calling the live feed a \"photo\". It's instant and free, but if anyone picks up the marker, everyone holding your \"photo\" sees the change.",
  ),
  visual: {
    spec: {
      kind: 'exec',
      props: {
        title: 'unsafe.String shares memory; string(buf) copies it',
        code: traceCode,
        steps: [
          {
            line: 9,
            note: '`buf` is a slice header (pointer, len 5, cap 5) whose backing array holds `hello`.',
            frames: [{ func: 'main', vars: [{ name: 'buf', type: '[]byte', value: 'len=5 cap=5', pointsTo: A, changed: true }] }],
            heap: [arr('h', true)],
          },
          {
            line: 10,
            note: '`unsafe.String(unsafe.SliceData(buf), len(buf))` builds a string header that points at the **same** array. No bytes are copied.',
            frames: [{ func: 'main', vars: [
              { name: 'buf', type: '[]byte', value: 'len=5 cap=5', pointsTo: A },
              { name: 's', type: 'string', value: '"hello"', pointsTo: A, changed: true },
            ] }],
            heap: [arr('h')],
          },
          {
            line: 11,
            note: '`string(buf)` allocates a new array and copies the bytes into it. `c` owns its memory.',
            frames: [{ func: 'main', vars: [
              { name: 'buf', type: '[]byte', value: 'len=5 cap=5', pointsTo: A },
              { name: 's', type: 'string', value: '"hello"', pointsTo: A },
              { name: 'c', type: 'string', value: '"hello"', pointsTo: C, changed: true },
            ] }],
            heap: [arr('h'), copyArr],
          },
          {
            line: 12,
            note: 'Writing `buf[0]` changes the shared array. `s`, a supposedly immutable string, now reads `Jello`. This is the promise being broken.',
            frames: [{ func: 'main', vars: [
              { name: 'buf', type: '[]byte', value: 'len=5 cap=5', pointsTo: A },
              { name: 's', type: 'string', value: '"Jello"', pointsTo: A, changed: true },
              { name: 'c', type: 'string', value: '"hello"', pointsTo: C },
            ] }],
            heap: [arr('J', true), copyArr],
          },
          {
            line: 13,
            note: 'The output shows both: the shared string changed, the copy did not.',
            frames: [{ func: 'main', vars: [
              { name: 'buf', type: '[]byte', value: 'len=5 cap=5', pointsTo: A },
              { name: 's', type: 'string', value: '"Jello"', pointsTo: A },
              { name: 'c', type: 'string', value: '"hello"', pointsTo: C },
            ] }],
            heap: [arr('J'), copyArr],
            output: 'Jello hello\n',
          },
        ],
      },
    },
    caption: md(
      "Two strings built from the same buffer: one shares the bytes, one copies them. The program really prints `Jello hello`. Whether the arrays live on the heap or the stack is decided by escape analysis; the heap boxes here just show which memory is shared.",
    ),
  },
  internals: md(
    "### The four functions (spec and package docs)",
    "- `unsafe.String(ptr *byte, len) string`: a string whose bytes start at `ptr`. *\"Since Go strings are immutable, the bytes passed to String must not be modified as long as the returned string value exists.\"*\n- `unsafe.StringData(s) *byte`: pointer to a string's bytes. They *\"must not be modified\"*. For an empty string the result is unspecified and may be nil.\n- `unsafe.Slice(ptr *T, len) []T`: a slice with that pointer, length and capacity `len`. `unsafe.Slice(nil, 0)` returns nil; a negative `len`, or nil with a non-zero `len`, panics at run time.\n- `unsafe.SliceData(s) *T`: pointer to a slice's backing array (nil for a nil slice).",
    "These are documented builtins, so they don't need the `uintptr` dance from the previous lesson. They do still require that `ptr` points to at least `len` valid elements.",
    "### Where the standard library does this",
    "`strings.Builder.String` is implemented as `unsafe.String(unsafe.SliceData(b.buf), len(b.buf))`. It is safe because `Builder` only ever appends: bytes already handed out in a string are never overwritten, and growth copies to a new array.",
    "### gc implementation detail: copies the compiler already removes",
    "Before reaching for `unsafe`, know that the gc compiler already avoids the copy in several common shapes, because it can see the temporary string never escapes:",
    "- map lookups `m[string(b)]`\n- comparisons such as `string(b) == \"GET\"`\n- `for i, c := range []byte(s)`\n- `switch string(b) { ... }`\n- concatenations such as `\"key:\" + string(b)` that include a non-empty literal (only the result is allocated)",
    "Short conversions whose result doesn't escape can also use a small stack buffer. These are optimizations, not spec guarantees, but they are long-standing. The quiz below measures some of them.",
    "### Why writing to a string's bytes can crash",
    "String literals are stored in the binary's **read-only data segment**. Turning one into a `[]byte` with `unsafe.Slice(unsafe.StringData(s), len(s))` and writing to it is a hardware memory fault, not a Go panic, so `recover` can't catch it. Recorded with Go 1.27.5 on linux/amd64:",
    fence(`unexpected fault address 0x47e571
fatal error: fault
[signal SIGSEGV: segmentation violation code=0x2 addr=0x47e571 pc=0x47db7a]`, 'text'),
  ),
  deepDive: md(
    "### Reinterpreting a slice of numbers as bytes",
    "`unsafe.Slice` with a different element type gives you a byte view of a `[]uint32` (for hashing or writing it out):",
    fence(`raw := unsafe.Slice((*byte)(unsafe.Pointer(&nums[0])), len(nums)*4)`),
    "The byte order you see is the machine's: little-endian on amd64 and arm64, big-endian on s390x. Code that writes these bytes to a file or the network is no longer portable; `encoding/binary` (`binary.LittleEndian.AppendUint32` and friends) is the safe choice.",
    "### Lifetime",
    "A string from `unsafe.String` keeps its backing array alive like any pointer does, so there is no use-after-free. The danger is only mutation: if the slice is reused, say a pooled buffer or a `bufio.Reader`'s internal buffer, the string silently changes. Map keys are the worst case: a key that changes after insertion corrupts the map's hash invariants.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"testing"
	"unsafe"
)

// bytesToString returns a string that shares b's memory.
// The caller must never modify b afterwards.
func bytesToString(b []byte) string {
	return unsafe.String(unsafe.SliceData(b), len(b))
}

// stringToBytes returns a view of s's bytes that must never be written.
func stringToBytes(s string) []byte {
	return unsafe.Slice(unsafe.StringData(s), len(s))
}

var sink string

func main() {
	buf := []byte("hello, gopher")
	s := bytesToString(buf)
	fmt.Println(s, len(s))
	fmt.Println(unsafe.StringData(s) == &buf[0])

	view := stringToBytes("abc")
	fmt.Println(view, len(view), cap(view))

	nums := []uint32{1, 2}
	raw := unsafe.Slice((*byte)(unsafe.Pointer(&nums[0])), len(nums)*4)
	fmt.Println(len(raw), raw[:4])

	copying := testing.AllocsPerRun(100, func() { sink = string(buf) })
	zeroCopy := testing.AllocsPerRun(100, func() { sink = bytesToString(buf) })
	fmt.Println(copying, zeroCopy)

	// Breaking the promise: the "immutable" string changes.
	buf[0] = 'J'
	fmt.Println(s)
}`,
    expectedOutput: `hello, gopher 13
true
[97 98 99] 3 3
8 [1 0 0 0]
1 0
Jello, gopher`,
  },
  walkthrough: [
    { lines: [9, 18], text: "The two helpers every zero-copy codebase ends up with. `SliceData` + `String` goes one way, `StringData` + `Slice` goes the other. Comments state the contract, because the compiler can't enforce it." },
    { lines: [23, 26], text: "`s` and `buf` share their first byte's address: proof that nothing was copied." },
    { lines: [28, 29], text: "`stringToBytes` gives a slice with len and cap 3 over the literal's bytes. Reading is fine; writing would fault, because literals live in read-only memory." },
    { lines: [31, 33], text: "`unsafe.Slice` with a different element type reinterprets two `uint32`s as 8 bytes. `[1 0 0 0]` is little-endian, which is what the sandbox (amd64) uses." },
    { lines: [35, 37], text: "`testing.AllocsPerRun` works outside tests too. Because `sink` is a global, `string(buf)` must allocate a copy (1 allocation); the zero-copy version allocates nothing (0)." },
    { lines: [39, 41], text: "Writing to `buf` changes `s`. That is the bug class you accept with `unsafe.String`: here it is deliberate, in real code it is a silent data corruption." },
  ],
  mistakes: [
    {
      title: 'Converting a reused buffer',
      wrong: `for scanner.Scan() {
	key := unsafe.String(unsafe.SliceData(scanner.Bytes()), len(scanner.Bytes()))
	seen[key] = true // the scanner overwrites these bytes on the next Scan
}`,
      right: `for scanner.Scan() {
	seen[scanner.Text()] = true // Text() copies
}`,
      explanation: "`bufio.Scanner.Bytes` documents that the slice *may be overwritten by a subsequent call to Scan*. Every key in the map ends up pointing into the same buffer, so the keys change under the map. Only use zero-copy when you own the bytes and know they will never be written again.",
    },
    {
      title: 'Writing through StringData',
      wrong: `b := unsafe.Slice(unsafe.StringData(s), len(s))
b[0] = 'C' // "make the string uppercase in place"`,
      right: `b := []byte(s) // a private, writable copy
b[0] = 'C'
s = string(b)`,
      explanation: md(
        "If `s` is a literal, its bytes are in read-only memory and the write kills the process with a fault that `recover` can't catch:",
        fence(`unexpected fault address 0x47e571
fatal error: fault
[signal SIGSEGV: segmentation violation code=0x2 addr=0x47e571 pc=0x47db7a]`, 'text'),
        "If `s` was built at run time, the write succeeds and silently changes every copy of that string, including map keys.",
      ),
    },
    {
      title: 'Using unsafe where the compiler already avoids the copy',
      wrong: `if n, ok := counts[unsafe.String(unsafe.SliceData(b), len(b))]; ok { ... }`,
      right: `if n, ok := counts[string(b)]; ok { ... } // no allocation in gc`,
      explanation: "The gc compiler doesn't allocate for `m[string(b)]` lookups or for `string(b) == \"...\"` comparisons. Measure with `testing.AllocsPerRun` or a benchmark before adding `unsafe`; often the copy you're trying to remove isn't there.",
    },
    {
      title: 'Using the deprecated reflect headers',
      wrong: `hdr := (*reflect.StringHeader)(unsafe.Pointer(&s))
hdr.Data = uintptr(unsafe.Pointer(&b[0]))
hdr.Len = len(b)`,
      right: `s := unsafe.String(&b[0], len(b))`,
      explanation: "`reflect.StringHeader` and `SliceHeader` are deprecated in favor of these functions. The header code is easy to get wrong (declaring a header value instead of pointing at a real one loses the reference), and the `Data` field is a `uintptr` the GC doesn't track.",
    },
  ],
  bestPractices: [
    "Start with plain `string(b)` / `[]byte(s)`. Switch to zero-copy only after a profile or `testing.AllocsPerRun` shows the copy matters.",
    "Wrap zero-copy conversions in two small named helpers, and document the ownership rule (\"b must never be modified afterwards\") at every call site.",
    "Never apply zero-copy to buffers you don't own: `bufio` buffers, pooled buffers, `http.Request` bodies read into reused slices.",
    "Treat bytes from `unsafe.StringData` as read-only, always.",
    "Use `encoding/binary` instead of reinterpreting numeric slices when the bytes leave the process.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'Which conversions does the gc compiler (Go 1.27) perform without allocating? The key is longer than 32 bytes, so no small stack buffer can be used. What is printed?',
      code: `package main

import (
	"fmt"
	"testing"
)

var m = map[string]int{"hello, gopher, longer than 32 bytes!": 1}
var key = []byte("hello, gopher, longer than 32 bytes!")
var n int
var sink string

func main() {
	fmt.Println(testing.AllocsPerRun(100, func() { n = m[string(key)] }))
	fmt.Println(testing.AllocsPerRun(100, func() {
		if string(key) == "hello, gopher, longer than 32 bytes!" {
			n++
		}
	}))
	fmt.Println(testing.AllocsPerRun(100, func() { sink = string(key) }))
}`,
      answer: `0
0
1`,
      explanation: "Map lookups and comparisons with `string(b)` use the bytes in place, because the temporary string never escapes. Storing the string in a global must copy, since the string has to outlive any later change to `key`.",
    },
    {
      kind: 'mcq',
      prompt: 'You call `s := unsafe.String(&b[0], len(b))`. Which statement is true?',
      options: [
        '`b`\'s backing array may be freed by the GC while `s` is still in use',
        '`s` keeps the array alive, but you must not modify `b`\'s bytes while `s` exists',
        '`s` is a copy, so modifying `b` is harmless',
        'The conversion is only valid if `b` was allocated with `make`',
      ],
      answer: 1,
      explanation: "The string's data pointer is a real pointer, so the GC keeps the array alive. The contract is about mutation: the package docs say the bytes must not be modified as long as the string exists.",
    },
    {
      kind: 'findbug',
      prompt: 'This function caches parsed headers, but cached names sometimes change to other names. Click the buggy line.',
      code: `func (c *cache) add(r *bufio.Reader) error {
	line, err := r.ReadSlice('\\n')
	if err != nil {
		return err
	}
	name := unsafe.String(&line[0], len(line)-1)
	c.names[name] = struct{}{}
	return nil
}`,
      bugLines: [6],
      explanation: "`ReadSlice` returns a view into the reader's internal buffer, which is overwritten by the next read. The map key shares that memory and changes later. Use `string(line[:len(line)-1])` to copy.",
    },
    {
      kind: 'mcq',
      prompt: 'What does `unsafe.Slice((*byte)(nil), 0)` return?',
      options: ['It panics', 'A nil `[]byte`', 'An empty, non-nil `[]byte`', 'It does not compile'],
      answer: 1,
      explanation: "The docs give a special case: if `ptr` is nil and `len` is zero, `Slice` returns nil. A nil pointer with a non-zero length panics at run time.",
    },
  ],
  exercises: [
    {
      id: 'l6-unsafe-slice-string-ex1',
      title: 'A zero-copy BytesToString',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Implement `BytesToString(b []byte) string` so that it **does not copy**: the result must share `b`'s memory and the conversion must allocate nothing. An empty or nil slice must return `\"\"`.",
        "The test checks `unsafe.StringData(result) == &b[0]`, uses `testing.AllocsPerRun` to require 0 allocations, and checks the empty cases. The starter's `string(b)` fails because it copies.",
      ),
      starter: `package main

import "fmt"

// BytesToString returns a string sharing b's bytes. b must not be modified afterwards.
func BytesToString(b []byte) string {
	return string(b) // TODO: make this zero-copy
}

func main() {
	fmt.Println(BytesToString([]byte("zero copy")))
}`,
      solution: `package main

import (
	"fmt"
	"unsafe"
)

// BytesToString returns a string sharing b's bytes. b must not be modified afterwards.
func BytesToString(b []byte) string {
	return unsafe.String(unsafe.SliceData(b), len(b))
}

func main() {
	fmt.Println(BytesToString([]byte("zero copy")))
}`,
      hints: [
        "You need the pointer to the slice's first byte and its length.",
        "`unsafe.SliceData(b)` returns that pointer, and is nil for a nil slice.",
        "`unsafe.String(unsafe.SliceData(b), len(b))`. `unsafe.String(nil, 0)` is allowed and gives `\"\"`.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"testing"
	"unsafe"
)

var sink string

func TestShares(t *testing.T) {
	b := []byte("a buffer that is longer than thirty-two bytes")
	s := BytesToString(b)
	if s != string(b) {
		t.Fatalf("got %q", s)
	}
	if unsafe.StringData(s) != &b[0] {
		t.Fatal("result does not share b's memory (it was copied)")
	}
}

func TestNoAlloc(t *testing.T) {
	b := []byte("a buffer that is longer than thirty-two bytes")
	if n := testing.AllocsPerRun(50, func() { sink = BytesToString(b) }); n != 0 {
		t.Fatalf("BytesToString allocated %v times per call, want 0", n)
	}
}

func TestEmpty(t *testing.T) {
	if BytesToString(nil) != "" || BytesToString([]byte{}) != "" {
		t.Fatal("empty input should give an empty string")
	}
}`,
      },
      expectedOutputDescription: 'All three tests pass.',
    },
    {
      id: 'l6-unsafe-slice-string-ex2',
      title: 'Byte view of a []uint16',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "Implement `AsBytes(s []uint16) []byte`, returning a byte view of the same memory: length `2*len(s)`, and writing to the result must change `s`. Return nil for an empty input.",
        "Use `unsafe.Slice` with a `*byte` that points at the first element. The test runs on little-endian hardware, so `AsBytes([]uint16{0x0102})` is `[0x02 0x01]`.",
      ),
      starter: `package main

import "fmt"

// AsBytes returns a byte view sharing s's memory.
func AsBytes(s []uint16) []byte {
	// TODO
	return nil
}

func main() {
	fmt.Println(AsBytes([]uint16{0x0102, 0x0304}))
}`,
      solution: `package main

import (
	"fmt"
	"unsafe"
)

// AsBytes returns a byte view sharing s's memory.
func AsBytes(s []uint16) []byte {
	if len(s) == 0 {
		return nil
	}
	return unsafe.Slice((*byte)(unsafe.Pointer(&s[0])), len(s)*2)
}

func main() {
	fmt.Println(AsBytes([]uint16{0x0102, 0x0304}))
}`,
      hints: [
        "Handle `len(s) == 0` first; `&s[0]` would panic on an empty slice.",
        "Convert `&s[0]` (a `*uint16`) to `*byte` through `unsafe.Pointer`.",
        "`unsafe.Slice((*byte)(unsafe.Pointer(&s[0])), len(s)*2)`",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"bytes"
	"testing"
)

func TestView(t *testing.T) {
	s := []uint16{0x0102, 0x0304}
	b := AsBytes(s)
	if !bytes.Equal(b, []byte{0x02, 0x01, 0x04, 0x03}) {
		t.Fatalf("AsBytes = %#v", b)
	}
	b[0] = 0xff
	if s[0] != 0x01ff {
		t.Fatalf("writing the view should change s; s[0] = %#x", s[0])
	}
}

func TestEmpty(t *testing.T) {
	if AsBytes(nil) != nil || AsBytes([]uint16{}) != nil {
		t.Fatal("empty input should give nil")
	}
}`,
      },
      expectedOutputDescription: 'Both tests pass.',
    },
  ],
  summary: [
    'string(b) and []byte(s) copy because strings are immutable; the compiler already skips the copy for map lookups, comparisons and range loops.',
    'unsafe.String/StringData and unsafe.Slice/SliceData convert without copying (Go 1.20; unsafe.Slice since 1.17).',
    'The contract: bytes behind a string must never change while the string exists. Violations corrupt data silently, or fault on read-only literals.',
    'Only use zero-copy on bytes you own and will never write again; never on reused buffers.',
    'Measure first with testing.AllocsPerRun or a benchmark.',
  ],
  furtherReading: [
    { title: 'Package unsafe: String, StringData, Slice, SliceData', url: 'https://pkg.go.dev/unsafe', kind: 'package' },
    { title: 'Go 1.20 release notes (new unsafe functions)', url: 'https://go.dev/doc/go1.20', kind: 'official' },
    { title: 'Strings, bytes, runes and characters in Go', url: 'https://go.dev/blog/strings', kind: 'blog' },
    { title: 'testing.AllocsPerRun', url: 'https://pkg.go.dev/testing#AllocsPerRun', kind: 'package' },
  ],
  thinking: {
    model: 'A string is a promise that its bytes never change. Converting a []byte to a string without copying hands that promise to you: from then on, nobody may write to those bytes while the string is in use.',
    questions: [
      'Does the copy actually cost anything measurable here, or does the compiler already avoid it?',
      'Who else holds the byte slice, and could anyone write to it while the string lives?',
      'Is the buffer reused (pooled, read into again) after this call?',
      'How long does the resulting string live, and where can it travel (map keys, logs, other goroutines)?',
    ],
    approach: [
      'Measure the allocation with AllocsPerRun; check whether the compiler already elides it (map lookups with string(b), comparisons, range).',
      'If it is real and hot, prove the bytes are immutable for the string\'s whole life.',
      'Use unsafe.String(unsafe.SliceData(b), len(b)) and unsafe.Slice(unsafe.StringData(s), len(s)), not the old reflect headers.',
      'Confine the conversion to one documented helper and cover it with a test.',
    ],
    rulesOfThumb: [
      'Never zero-copy convert a buffer you will reuse; the string will change under its holders.',
      'Never write through StringData; string literals may be in read-only memory.',
      'string(b) in a map index or comparison usually does not allocate already.',
    ],
    misconceptions: [
      { myth: 'Zero-copy conversion is a free speedup.', reality: 'It trades a small allocation for a lifetime invariant that the compiler cannot check, and violating it gives silently changing strings.' },
    ],
    models: ['invariants-first', 'one-owner-per-resource', 'measure-before-optimizing'],
  },
}
