import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l3c.ts'

export const lesson: Lesson = {
  id: 'l3-strings-building',
  moduleId: 'l3-m16-strings',
  title: 'Building strings efficiently',
  minutes: 10,
  objectives: [
    'Explain why s += x in a loop copies the whole string each time (quadratic work)',
    'Build strings with strings.Builder, pre-sizing it with Grow',
    'Use strings.Join and fmt.Fprintf for common cases',
    'Work in []byte with append and strconv.AppendInt when building hot-path output',
    'Measure allocations with testing.AllocsPerRun instead of guessing',
  ],
  skills: ['fundamentals', 'performance'],
  intro: md(
    "Strings are immutable, so `s += \"x\"` can't append in place: it allocates a new string of `len(s)+1` bytes and copies both parts into it. In a loop of `n` iterations that's `n` allocations and roughly `n²/2` bytes copied. For ten pieces nobody notices; for ten thousand log lines it dominates the profile.",
    "`strings.Builder` solves this the same way `append` does for slices: it keeps a growable `[]byte` buffer with spare capacity, appends into it, and at the end hands the bytes over as a string **without copying them**. If you know the final size, `Grow` makes the whole build a single allocation.",
  ),
  analogy: md(
    "`+=` in a loop is rewriting a whole letter by hand every time you want to add a sentence. A `strings.Builder` is a notebook with blank pages: you keep writing at the end, and when the notebook is full you move to a bigger one (doubling). `Grow` is buying a notebook of the right size up front.",
  ),
  visual: {
    spec: {
      kind: 'exec',
      props: {
        title: 'strings.Builder: one buffer, appended in place',
        code: `package main

import (
	"fmt"
	"strings"
)

func main() {
	var b strings.Builder
	b.Grow(16)
	for i := 0; i < 3; i++ {
		fmt.Fprintf(&b, "%d,", i)
	}
	b.WriteString("go")
	s := b.String()
	fmt.Println(s, b.Len())
}`,
        steps: [
          {
            line: 9,
            note: "The zero `Builder` is ready to use: no buffer yet, length 0.",
            frames: [{ func: 'main', vars: [{ name: 'b', type: 'strings.Builder', value: '{buf: nil}', changed: true }] }],
          },
          {
            line: 10,
            note: "`Grow(16)` allocates a backing array with room for at least 16 more bytes. This is the only allocation the builder makes in this program.",
            frames: [{ func: 'main', vars: [{ name: 'b', type: 'strings.Builder', value: '{buf: len 0, cap 16}', pointsTo: 'arr', changed: true }] }],
            heap: [{ id: 'arr', label: '[16]byte (buffer)', fields: [{ name: 'bytes', type: '', value: '""' }] }],
          },
          {
            line: 12,
            note: "`*strings.Builder` implements `io.Writer`, so `fmt.Fprintf` can format straight into it. Iteration `i = 0` appends `\"0,\"` into spare capacity: no new allocation.",
            frames: [{ func: 'main', vars: [
              { name: 'b', type: 'strings.Builder', value: '{buf: len 2, cap 16}', pointsTo: 'arr', changed: true },
              { name: 'i', type: 'int', value: '0', changed: true },
            ] }],
            heap: [{ id: 'arr', label: '[16]byte (buffer)', fields: [{ name: 'bytes', type: '', value: '"0,"', changed: true }] }],
          },
          {
            line: 12,
            note: "`i = 2`, after `i = 1`: the same array keeps filling up.",
            frames: [{ func: 'main', vars: [
              { name: 'b', type: 'strings.Builder', value: '{buf: len 6, cap 16}', pointsTo: 'arr', changed: true },
              { name: 'i', type: 'int', value: '2', changed: true },
            ] }],
            heap: [{ id: 'arr', label: '[16]byte (buffer)', fields: [{ name: 'bytes', type: '', value: '"0,1,2,"', changed: true }] }],
          },
          {
            line: 14,
            note: "`WriteString` appends 2 more bytes. Length 8, still within capacity.",
            frames: [{ func: 'main', vars: [{ name: 'b', type: 'strings.Builder', value: '{buf: len 8, cap 16}', pointsTo: 'arr', changed: true }] }],
            heap: [{ id: 'arr', label: '[16]byte (buffer)', fields: [{ name: 'bytes', type: '', value: '"0,1,2,go"', changed: true }] }],
          },
          {
            line: 15,
            note: "`String()` returns a string header pointing at the **same** bytes: no copy. That's safe because the builder only ever appends after this point, never overwrites.",
            frames: [{ func: 'main', vars: [
              { name: 'b', type: 'strings.Builder', value: '{buf: len 8, cap 16}', pointsTo: 'arr' },
              { name: 's', type: 'string', value: '"0,1,2,go"', pointsTo: 'arr', changed: true },
            ] }],
            heap: [{ id: 'arr', label: '[16]byte (buffer)', fields: [{ name: 'bytes', type: '', value: '"0,1,2,go"' }] }],
          },
          {
            line: 16,
            note: "Print the result and the builder's length.",
            frames: [{ func: 'main', vars: [
              { name: 'b', type: 'strings.Builder', value: '{buf: len 8, cap 16}', pointsTo: 'arr' },
              { name: 's', type: 'string', value: '"0,1,2,go"', pointsTo: 'arr' },
            ] }],
            heap: [{ id: 'arr', label: '[16]byte (buffer)', fields: [{ name: 'bytes', type: '', value: '"0,1,2,go"' }] }],
            output: '0,1,2,go 8\n',
          },
        ],
      },
    },
    caption: md(
      "The builder appends into one buffer and `String()` shares it with the result. Compare this with `+=`, where every step would allocate a fresh string and copy everything so far. The buffer is shown on the heap because it outlives the appends; whether it actually lands on the heap is decided by escape analysis. The `{buf: …}` notation is a simplified view of the builder's unexported fields.",
    ),
  },
  internals: md(
    "### Package guarantees",
    "- The zero `strings.Builder` is ready to use. `Grow(n)` guarantees space for `n` more bytes without another allocation.\n- `*Builder` implements `io.Writer`, `io.ByteWriter` and `io.StringWriter`; its `Write*` methods always return a nil error.\n- **A non-zero `Builder` must not be copied.** It records its own address on first use and panics if a copy is written to: `strings: illegal use of non-zero Builder copied by value`. Pass `*strings.Builder`, never `strings.Builder`.\n- `strings.Join(elems, sep)` computes the exact total length first, so it makes one allocation.",
    "### gc implementation detail",
    "`Builder` wraps a `[]byte` and grows it with `append` (amortized doubling, the same policy as slices). `String()` uses `unsafe.String` to reinterpret the bytes as a string without copying, which is safe only because the builder never modifies bytes it has already written. That's the trick `bytes.Buffer` can't use: its `String()` must copy, because the buffer can be read from and rewritten.",
    "The compiler optimizes some cases of concatenation: `a + b + c` in one expression is a single allocation, and converting `[]byte` to `string` for a map lookup (`m[string(b)]`) or a comparison doesn't allocate. Repeated `+=` in a loop is not optimized.",
  ),
  deepDive: md(
    "### Choosing a tool",
    "- A few pieces, once: `a + \":\" + b` or `fmt.Sprintf` is clearest.\n- A slice of strings with one separator: `strings.Join`.\n- A loop that builds text: `strings.Builder`, with `Grow` if you can estimate the size.\n- Formatted pieces: `fmt.Fprintf(&b, ...)` writes into the builder directly.\n- Bytes you will write to a file, socket or hash anyway: stay in `[]byte` (`append`, `strconv.AppendInt`, `strconv.AppendQuote`) or use `bytes.Buffer`, which can also be read from.",
    "### Appending numbers without allocating",
    fence(`var tmp [20]byte // enough for any int64 in base 10
b.Write(strconv.AppendInt(tmp[:0], int64(x), 10))`),
    "`strconv.Itoa` returns a new string (it allocates for values of 100 and above); `AppendInt` writes digits into a buffer you provide.",
    "### Measure, don't guess",
    "`testing.AllocsPerRun(runs, f)` reports the average number of heap allocations per call of `f`. It works in tests and in plain programs, and it's how the exercise below is graded. Benchmarks with `b.ReportAllocs()` give the same number plus time.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"strconv"
	"strings"
	"testing"
)

var words = strings.Fields("the quick brown fox jumps over the lazy dog again and again")

func concat() string {
	s := ""
	for _, w := range words {
		s += w + " "
	}
	return s
}

func build() string {
	var b strings.Builder
	for _, w := range words {
		b.WriteString(w)
		b.WriteByte(' ')
	}
	return b.String()
}

func buildGrow() string {
	n := 0
	for _, w := range words {
		n += len(w) + 1
	}
	var b strings.Builder
	b.Grow(n)
	for _, w := range words {
		b.WriteString(w)
		b.WriteByte(' ')
	}
	return b.String()
}

func main() {
	fmt.Println(concat() == build(), build() == buildGrow())
	fmt.Println("+=      allocs:", testing.AllocsPerRun(100, func() { _ = concat() }))
	fmt.Println("Builder allocs:", testing.AllocsPerRun(100, func() { _ = build() }))
	fmt.Println("Grow    allocs:", testing.AllocsPerRun(100, func() { _ = buildGrow() }))
	fmt.Println("Join    allocs:", testing.AllocsPerRun(100, func() { _ = strings.Join(words, " ") }))
	buf := []byte("id=")
	buf = strconv.AppendInt(buf, 42, 10)
	fmt.Println(string(buf))
}`,
    expectedOutput: `true true
+=      allocs: 12
Builder allocs: 4
Grow    allocs: 1
Join    allocs: 1
id=42`,
  },
  walkthrough: [
    { lines: [12, 18], text: "`concat` uses `+=`. Each iteration allocates a new string holding everything so far plus the next word: 12 words, 12 allocations, and the bytes copied grow quadratically." },
    { lines: [20, 27], text: "`build` appends into a `Builder`. The buffer doubles when it fills, so 60 bytes take only a handful of allocations (4 with Go 1.27's growth policy)." },
    { lines: [29, 41], text: "`buildGrow` first computes the exact size, then `Grow(n)` allocates once. All writes fit; `String()` shares the buffer, so the total is **one** allocation." },
    { lines: [44, 48], text: "All three produce the same text. `testing.AllocsPerRun` measures allocations per call. `strings.Join` also computes the size first, so it's one allocation. The exact counts are gc implementation details for this toolchain; the ratios are what matter." },
    { lines: [49, 51], text: "In `[]byte`, `strconv.AppendInt` writes digits straight into the slice, with no temporary string." },
  ],
  mistakes: [
    {
      title: 'Concatenating with += in a loop',
      wrong: `s := ""
for _, line := range lines {
	s += line + "\\n"
}`,
      right: `var b strings.Builder
for _, line := range lines {
	b.WriteString(line)
	b.WriteByte('\\n')
}
s := b.String()`,
      explanation: "Each `+=` copies the whole accumulated string into a new allocation: O(n²) bytes copied overall. It's fine for a handful of pieces and disastrous for thousands. (Here `strings.Join(lines, \"\\n\") + \"\\n\"` would also work.)",
    },
    {
      title: 'Copying a Builder by value',
      wrong: `func writeHeader(b strings.Builder) { // copy!
	b.WriteString("# report\\n")
}

var b strings.Builder
b.WriteString("x")
writeHeader(b)`,
      right: `func writeHeader(b *strings.Builder) {
	b.WriteString("# report\\n")
}

writeHeader(&b)`,
      explanation: md(
        "Once a builder has been written to, writing to a copy panics at run time:",
        fence(`panic: strings: illegal use of non-zero Builder copied by value`, 'text'),
        "Even without the check, the copy's appends would be invisible to the caller. Pass a pointer, or accept an `io.Writer` (or `io.StringWriter`).",
      ),
    },
    {
      title: 'Formatting numbers with Sprintf in a hot loop',
      wrong: `for _, x := range xs {
	b.WriteString(fmt.Sprintf("%d,", x))
}`,
      right: `var tmp [20]byte
for _, x := range xs {
	b.Write(strconv.AppendInt(tmp[:0], int64(x), 10))
	b.WriteByte(',')
}`,
      explanation: "`Sprintf` allocates a new string per call and goes through fmt's general-purpose formatting machinery (verb parsing, interface boxing of `x`). `fmt.Fprintf(&b, \"%d,\", x)` avoids the intermediate string; `strconv.AppendInt` avoids formatting overhead entirely. Use the simple version until a profile says this loop matters.",
    },
  ],
  bestPractices: [
    "Use `strings.Builder` (or `strings.Join`) whenever a loop builds a string.",
    "Call `Grow` when you can estimate the final size; it turns many allocations into one.",
    "Pass builders as `*strings.Builder` or as an `io.Writer`; never copy one after use.",
    "Stay in `[]byte` with `append` and the `strconv.Append*` functions when the result goes to an `io.Writer` anyway.",
    "Check allocation claims with `testing.AllocsPerRun` or `b.ReportAllocs()` rather than intuition.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'Why is `s += piece` inside a loop of n iterations O(n²) in total bytes copied?',
      options: [
        'Because Go strings are UTF-16 internally',
        'Because strings are immutable, so each += allocates a new string and copies everything accumulated so far',
        'Because += takes a lock on the string',
        'It isn\'t: the compiler turns it into a Builder',
      ],
      answer: 1,
      explanation: "Each step copies the current length plus the new piece. Summed over n steps that's 1 + 2 + … + n pieces worth of copying. The compiler does not rewrite loop concatenation into a builder.",
    },
    {
      kind: 'predict',
      prompt: '`Builder` implements `io.Writer`, and `String()` reflects everything written so far. What is printed?',
      code: `package main

import (
	"fmt"
	"strings"
)

func main() {
	var b strings.Builder
	fmt.Fprintf(&b, "%03d|", 7)
	b.WriteString("go")
	b.WriteByte('!')
	b.WriteRune('é')
	fmt.Println(b.String(), b.Len())
}`,
      answer: `007|go!é 9`,
      explanation: "`%03d` pads to three digits. `WriteRune` encodes `é` as two UTF-8 bytes, so the length is 4 + 2 + 1 + 2 = 9 bytes.",
    },
    {
      kind: 'findbug',
      prompt: 'This program panics with `illegal use of non-zero Builder copied by value`. Click the line that makes the copy.',
      code: `type Report struct {
	b strings.Builder
}

func (r Report) Add(line string) {
	r.b.WriteString(line)
	r.b.WriteByte('\\n')
}

func main() {
	var r Report
	r.b.WriteString("# title\\n")
	r.Add("row 1")
}`,
      bugLines: [5],
      explanation: "`Add` has a value receiver, so `r` (including its non-zero builder) is copied on each call, and writing to the copy panics. Use `func (r *Report) Add(...)`.",
    },
    {
      kind: 'mcq',
      prompt: 'Why can `strings.Builder.String()` avoid copying, while `bytes.Buffer.String()` must copy?',
      options: [
        'Builder stores a string internally; Buffer stores bytes',
        'Builder only ever appends, so bytes already exposed as a string are never modified; a Buffer can be read from and its bytes reused',
        'Buffer is safe for concurrent use and Builder is not',
        'Both copy; the difference is only in naming',
      ],
      answer: 1,
      explanation: "Sharing bytes with an immutable string is only safe if nobody writes those bytes again. A `Builder` guarantees that (`Reset` drops the buffer instead of reusing it); a `Buffer` can `Truncate`, `Reset` and overwrite.",
    },
  ],
  exercises: [
    {
      id: 'l3-strings-building-ex1',
      title: 'Join integers in one allocation',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "`JoinInts(xs []int, sep string) string` should return the decimal numbers joined by `sep`, e.g. `JoinInts([]int{1, -20, 300}, \", \")` is `\"1, -20, 300\"`.",
        "The starter is correct but slow: it uses `+=` and `strconv.Itoa`. Rewrite it so that joining 1000 numbers makes **at most 2 heap allocations** (the test measures this with `testing.AllocsPerRun`).",
      ),
      starter: `package main

import (
	"fmt"
	"strconv"
)

// JoinInts joins the decimal forms of xs with sep.
func JoinInts(xs []int, sep string) string {
	s := ""
	for i, x := range xs {
		if i > 0 {
			s += sep
		}
		s += strconv.Itoa(x)
	}
	return s
}

func main() {
	fmt.Println(JoinInts([]int{1, -20, 300}, ", "))
}`,
      solution: `package main

import (
	"fmt"
	"strconv"
	"strings"
)

// JoinInts joins the decimal forms of xs with sep.
func JoinInts(xs []int, sep string) string {
	var b strings.Builder
	// An int64 needs at most 20 bytes in base 10 (19 digits and a sign).
	b.Grow(len(xs) * (20 + len(sep)))
	var tmp [20]byte
	for i, x := range xs {
		if i > 0 {
			b.WriteString(sep)
		}
		b.Write(strconv.AppendInt(tmp[:0], int64(x), 10))
	}
	return b.String()
}

func main() {
	fmt.Println(JoinInts([]int{1, -20, 300}, ", "))
}`,
      hints: [
        "Use a `strings.Builder` and call `Grow` once with an upper bound: each number needs at most 20 bytes, plus the separator.",
        "`strconv.Itoa` allocates a string per number. `strconv.AppendInt(tmp[:0], int64(x), 10)` writes into a stack array `var tmp [20]byte` instead.",
        "`b.Write(...)` copies those bytes into the builder; `b.String()` at the end doesn't copy.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"testing"
)

func TestJoinInts(t *testing.T) {
	cases := []struct {
		xs   []int
		sep  string
		want string
	}{
		{[]int{1, -20, 300}, ", ", "1, -20, 300"},
		{nil, ",", ""},
		{[]int{42}, "|", "42"},
		{[]int{-9223372036854775808, 9223372036854775807}, " ", "-9223372036854775808 9223372036854775807"},
	}
	for _, c := range cases {
		if got := JoinInts(c.xs, c.sep); got != c.want {
			t.Errorf("JoinInts(%v, %q) = %q, want %q", c.xs, c.sep, got, c.want)
		}
	}
}

func TestJoinIntsAllocs(t *testing.T) {
	xs := make([]int, 1000)
	for i := range xs {
		xs[i] = i * 997
	}
	allocs := testing.AllocsPerRun(20, func() { _ = JoinInts(xs, ", ") })
	if allocs > 2 {
		t.Fatalf("JoinInts made %.0f allocations for 1000 numbers; want at most 2", allocs)
	}
}`,
      },
      expectedOutputDescription: 'Both tests pass: correct output (including the int64 extremes) and at most 2 allocations for 1000 numbers.',
    },
  ],
  summary: [
    'Strings are immutable: += in a loop reallocates and recopies, O(n²) bytes overall.',
    'strings.Builder appends into a growable buffer and String() shares it without copying.',
    'Grow with a size estimate makes building a single allocation; strings.Join does this for you.',
    'Never copy a non-zero Builder: pass *strings.Builder or an io.Writer.',
    'In hot paths, stay in []byte with append and strconv.Append*; measure with testing.AllocsPerRun.',
  ],
  furtherReading: [
    { title: 'Package strings: Builder', url: 'https://pkg.go.dev/strings#Builder', kind: 'package' },
    { title: 'Package strconv: AppendInt', url: 'https://pkg.go.dev/strconv#AppendInt', kind: 'package' },
    { title: 'Package testing: AllocsPerRun', url: 'https://pkg.go.dev/testing#AllocsPerRun', kind: 'package' },
    { title: 'Package bytes: Buffer', url: 'https://pkg.go.dev/bytes#Buffer', kind: 'package' },
  ],
  glossary: ['strings-builder', 'string', 'allocation', 'backing-array', 'io-writer', 'conversion'],
  thinking: {
    model:
      'Strings cannot grow, so every `+=` builds a brand-new string and copies everything so far: n appends cost about n²/2 byte copies. A `strings.Builder` is a growable byte buffer you write into once and freeze at the end, so the cost stays linear.',
    questions: [
      'Is this built once or in a loop, and how large can it get?',
      'Do I know (roughly) the final size, so I can `Grow` once?',
      'Is this on a hot path where allocations show up in profiles?',
      'Could I write straight to the destination (`io.Writer`) and skip building a string at all?',
    ],
    approach: [
      'For a handful of fixed pieces, plain `+` or `fmt.Sprintf` is fine; stop there.',
      'For a loop, use a `strings.Builder`, calling `Grow` with an estimate before the loop.',
      'For a list of strings, use `strings.Join`, which sizes the result once.',
      'In a measured hot path, append into a `[]byte` with `strconv.AppendInt` and friends.',
      'Confirm with a benchmark using `-benchmem` or `testing.AllocsPerRun` before and after.',
    ],
    rulesOfThumb: [
      'Two or three concatenations are not worth optimising; loops over input are.',
      'Pass `*strings.Builder` or an `io.Writer`, never a `Builder` by value; copying a used one panics.',
      'If the output goes to a file, socket or response, write to it directly with `fmt.Fprintf` or a `bufio.Writer`.',
    ],
    misconceptions: [
      {
        myth: 'The compiler turns `+=` in a loop into a builder for you.',
        reality: 'It optimises a single expression like `a + b + c` into one allocation, but each loop iteration is still a new string and a full copy.',
      },
    ],
    models: ['measure-before-optimizing', 'estimate-first', 'run-it-in-your-head'],
  },
}
