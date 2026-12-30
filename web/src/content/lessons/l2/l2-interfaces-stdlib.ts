import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md.ts'

const rotHelpers = `package main

import (
	"fmt"
	"io"
	"os"
	"strings"
)

// rot13Reader decodes ROT13 text read from r.
type rot13Reader struct {
	r io.Reader
}

func rot13(b byte) byte {
	switch {
	case b >= 'a' && b <= 'z':
		return 'a' + (b-'a'+13)%26
	case b >= 'A' && b <= 'Z':
		return 'A' + (b-'A'+13)%26
	}
	return b
}
`

const rotMain = `
func main() {
	r := rot13Reader{strings.NewReader("Lbh penpxrq gur pbqr!\\n")}
	io.Copy(os.Stdout, r)
	fmt.Println("done")
}`

export const lesson: Lesson = {
  id: 'l2-interfaces-stdlib',
  moduleId: 'l2-m17-interfaces',
  title: 'Interfaces in the standard library',
  minutes: 12,
  glossary: ['io-reader', 'io-writer', 'stringer', 'io-eof', 'bufio', 'interface'],
  objectives: [
    'State the contracts of io.Reader and io.Writer, including how n and err interact',
    'Compose readers and writers with io.Copy, io.MultiWriter, io.LimitReader and bufio.Scanner',
    'Recognise fmt.Stringer and error as one-method interfaces that fmt and callers rely on',
    'Implement a Reader that wraps another Reader',
  ],
  skills: ['interfaces'],
  intro: md(
    "The standard library's most important interfaces have **one method** each: `io.Reader` (`Read(p []byte) (n int, err error)`), `io.Writer` (`Write(p []byte) (n int, err error)`), `fmt.Stringer` (`String() string`) and the built-in `error` (`Error() string`). Hundreds of types implement them: files, network connections, HTTP bodies, `bytes.Buffer`, `strings.Reader`, gzip and base64 streams, SHA-256 hashes, `time.Duration`...",
    "Because the interfaces are tiny and satisfaction is implicit, generic plumbing written once works for all of them: `io.Copy` moves bytes from *any* Reader to *any* Writer; `bufio.Scanner` splits *any* Reader into lines; `fmt.Fprintf` formats into *any* Writer. Learning these contracts is the fastest way to start reading and writing idiomatic Go.",
  ),
  analogy: md(
    "Readers and Writers are standard **pipe fittings**. A tap (file, socket, string) has a Reader outlet; a sink (file, hash, buffer, network) has a Writer inlet. Adapters such as `io.LimitReader` (a flow limiter), `io.MultiWriter` (a splitter) and `gzip.NewWriter` (a filter) have the same fittings on both ends, so you can screw them together in any order without knowing who made each part.",
  ),
  visual: {
    spec: {
      kind: 'interface',
      props: {
        interfaces: [
          { name: 'io.Reader', methods: [{ sig: 'Read(p []byte) (int, error)' }] },
          { name: 'io.Writer', methods: [{ sig: 'Write(p []byte) (int, error)' }] },
          { name: 'fmt.Stringer', methods: [{ sig: 'String() string' }] },
          { name: 'error', methods: [{ sig: 'Error() string' }] },
        ],
        types: [
          { name: 'bytes.Buffer', methods: [
            { sig: 'Read(p []byte) (int, error)', receiver: 'pointer' },
            { sig: 'Write(p []byte) (int, error)', receiver: 'pointer' },
            { sig: 'String() string', receiver: 'pointer' },
          ] },
          { name: 'strings.Reader', methods: [{ sig: 'Read(p []byte) (int, error)', receiver: 'pointer' }] },
          { name: 'os.File', methods: [
            { sig: 'Read(p []byte) (int, error)', receiver: 'pointer' },
            { sig: 'Write(p []byte) (int, error)', receiver: 'pointer' },
          ] },
          { name: 'time.Duration', methods: [{ sig: 'String() string', receiver: 'value' }] },
          { name: 'upperWriter', methods: [{ sig: 'Write(p []byte) (int, error)', receiver: 'value' }] },
        ],
      },
    },
    caption: md(
      "The standard library's I/O types use pointer receivers, so it's `*bytes.Buffer`, `*strings.Reader` and `*os.File` that satisfy `io.Reader`/`io.Writer` (which is why you write `&buf`). `*bytes.Buffer` is a Reader, a Writer **and** a Stringer at once. `time.Duration` satisfies `fmt.Stringer` with a value receiver. `upperWriter` is the example's own type. Only a subset of each type's methods is shown.",
    ),
  },
  internals: md(
    "### The io.Reader contract (from the package docs)",
    "- `Read` reads **up to** `len(p)` bytes into `p` and returns how many (`0 <= n <= len(p)`). It may return fewer than asked, even when more data is coming.\n- At the end of the stream it returns `io.EOF`. It may return `n > 0` **together with** `io.EOF` (or another error), so callers must **process the `n` bytes before looking at `err`**.\n- Returning `0, nil` is discouraged; it means nothing happened, not end of stream.\n- `io.EOF` is not a failure: functions like `io.ReadAll` and `io.Copy` treat it as normal completion and return a nil error.",
    "### The io.Writer contract",
    "- `Write` writes `len(p)` bytes from `p` and returns how many were written. If `n < len(p)` it **must** return a non-nil error.\n- It must not modify `p`, even temporarily, and must not keep a reference to `p` after returning (the caller reuses the buffer).",
    "### fmt.Stringer and error",
    "`fmt` checks whether an operand implements `error` or `fmt.Stringer` and, for string-like verbs, uses `Error()` or `String()` (`Error` wins if a type has both). `error` is a predeclared interface type; any type with `Error() string` is an error.",
    "### Implementation notes",
    "`io.Copy` uses an internal 32 KiB buffer, unless the source implements `io.WriterTo` or the destination implements `io.ReaderFrom`, in which case it lets them move the data directly (for example `*os.File` to a network connection can use `sendfile` on Linux). This **optional interface** pattern, checked with a type assertion, is how small interfaces stay small while still allowing fast paths.",
  ),
  deepDive: md(
    "### Handy adapters",
    "- `io.MultiWriter(w1, w2)`: write to several Writers at once (tee to a file and a hash).\n- `io.TeeReader(r, w)`: everything read from `r` is also written to `w`.\n- `io.LimitReader(r, n)`: stop after `n` bytes, a cheap guard against huge inputs.\n- `io.MultiReader(r1, r2)`: concatenate streams.\n- `io.Pipe()`: connect a Writer in one goroutine to a Reader in another.\n- `bufio.NewReader` / `bufio.NewWriter`: buffering; remember `Flush` on the writer.\n- `io.Discard`: a Writer that throws everything away.",
    "### Testing helpers",
    "`testing/iotest` has Readers that misbehave on purpose: `OneByteReader` returns one byte per call, `DataErrReader` returns the last data together with `io.EOF`, and `TestReader` checks that a Reader honours the contract. The exercise below uses them.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"bufio"
	"bytes"
	"crypto/sha256"
	"fmt"
	"io"
	"os"
	"strings"
	"time"
)

type upperWriter struct {
	w io.Writer
}

func (u upperWriter) Write(p []byte) (int, error) {
	return u.w.Write(bytes.ToUpper(p))
}

func main() {
	src := strings.NewReader("hello, reader\\nsecond line\\n")
	var buf bytes.Buffer
	h := sha256.New()
	n, err := io.Copy(io.MultiWriter(&buf, h), io.LimitReader(src, 13))
	fmt.Println(n, err)
	fmt.Printf("%q %x\\n", buf.String(), h.Sum(nil)[:4])

	sc := bufio.NewScanner(src)
	for sc.Scan() {
		fmt.Printf("line %q\\n", sc.Text())
	}

	var w io.Writer = upperWriter{w: os.Stdout}
	fmt.Fprintf(w, "shout %d\\n", 3)

	var s fmt.Stringer = 1500 * time.Millisecond
	var e error = fmt.Errorf("read config: %w", io.EOF)
	fmt.Println(s.String(), "|", e.Error())
}`,
    expectedOutput: `13 <nil>
"hello, reader" e09d8867
line ""
line "second line"
SHOUT 3
1.5s | read config: EOF`,
  },
  walkthrough: [
    { lines: [14, 20], text: "`upperWriter` is a Writer that wraps another Writer, transforming bytes on the way through. Any Writer can be wrapped, which is how compression, encryption and logging layers are built." },
    { lines: [23, 26], text: "One `io.Copy` call: the source is the first 13 bytes of a `*strings.Reader`; the destination is a `MultiWriter` that feeds both a `bytes.Buffer` (note `&buf`) and a SHA-256 hash, which is also just an `io.Writer`." },
    { lines: [27, 28], text: "13 bytes copied; `io.EOF` from the limited reader is reported as a nil error. The buffer and the hash both saw the same bytes." },
    { lines: [30, 33], text: "Readers are **streams**: the Scanner continues where `io.Copy` stopped, at the `\\n` after `reader`, so the first \"line\" is empty." },
    { lines: [35, 36], text: "`fmt.Fprintf` writes into any `io.Writer`, here our upper-casing wrapper around `os.Stdout`." },
    { lines: [38, 40], text: "`time.Duration` is a `fmt.Stringer`; the value from `fmt.Errorf` is an `error`. Both are one-method interfaces." },
  ],
  mistakes: [
    {
      title: 'Ignoring the bytes returned together with an error',
      wrong: `n, err := r.Read(buf)
if err != nil {
	return err // io.EOF here may come with n > 0 bytes!
}
process(buf[:n])`,
      right: `n, err := r.Read(buf)
process(buf[:n]) // always handle n bytes first
if err == io.EOF {
	return nil
}
if err != nil {
	return err
}`,
      explanation: "A Reader may deliver its last bytes and `io.EOF` in the same call (`testing/iotest.DataErrReader` does exactly that). Checking `err` first silently drops data. Better still: use `io.ReadAll`, `io.Copy` or `bufio.Scanner`, which get this right.",
    },
    {
      title: 'Passing a bytes.Buffer value where a Writer is needed',
      wrong: `var buf bytes.Buffer
io.Copy(buf, r)`,
      right: `var buf bytes.Buffer
io.Copy(&buf, r)`,
      explanation: md(
        "`Write` is declared on `*bytes.Buffer`:",
        fence(`./main.go:11:10: cannot use buf (variable of struct type bytes.Buffer) as io.Writer value in argument to io.Copy: bytes.Buffer does not implement io.Writer (method Write has pointer receiver)`, 'text'),
      ),
    },
    {
      title: 'A Writer that reports a short write without an error',
      wrong: `func (dropWriter) Write(p []byte) (int, error) {
	return len(p) / 2, nil // breaks the contract
}`,
      right: `func (w *countWriter) Write(p []byte) (int, error) {
	w.n += len(p)
	return len(p), nil // consumed everything
}`,
      explanation: md(
        "If `n < len(p)` a Writer must return an error. Callers notice anyway: `io.Copy` turns it into `io.ErrShortWrite`:",
        fence(`2 short write`, 'text'),
      ),
    },
  ],
  bestPractices: [
    "Accept `io.Reader` / `io.Writer` parameters instead of `*os.File` or `[]byte` when a function streams data; callers can then pass files, buffers, network connections or test fakes.",
    "Use `io.Copy`, `io.ReadAll` (for bounded input) and `bufio.Scanner` instead of hand-written `Read` loops.",
    "When implementing `Read`, process and return the `n` bytes you got, together with any error.",
    "When implementing `Write`, never keep `p`, and return an error whenever `n < len(p)`.",
    "Implement `String()` for types users will print, and `Error()` for error types.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'A TeeReader, a LimitReader and a MultiReader. What is printed?',
      code: `package main

import (
	"fmt"
	"io"
	"strings"
)

func main() {
	var seen strings.Builder
	r := io.TeeReader(io.LimitReader(strings.NewReader("abcdef"), 4), &seen)
	all := io.MultiReader(r, strings.NewReader("XY"))
	b, err := io.ReadAll(all)
	fmt.Println(string(b), seen.String(), err)
}`,
      answer: 'abcdXY abcd <nil>',
      explanation: "The LimitReader stops after `abcd`; the TeeReader copies what passes through it into `seen`; the MultiReader then continues with `XY`. `io.ReadAll` treats the final `io.EOF` as success, so `err` is nil.",
    },
    {
      kind: 'mcq',
      prompt: 'A call to `r.Read(p)` returns `n = 5, err = io.EOF`. What should the caller do?',
      options: [
        'Discard the 5 bytes because an error occurred',
        'Use the 5 bytes, then stop reading because the stream has ended',
        'Retry the read until err is nil',
        'Panic: a Reader must never return data with an error',
      ],
      answer: 1,
      explanation: "The contract explicitly allows data and `io.EOF` together. Process `p[:n]` first, then handle `err`.",
    },
    {
      kind: 'findbug',
      prompt: 'This Reader wrapper loses the last chunk of input with some underlying Readers. Click the buggy line.',
      code: `func (u upperReader) Read(p []byte) (int, error) {
	n, err := u.r.Read(p)
	if err != nil {
		return 0, err
	}
	copy(p, bytes.ToUpper(p[:n]))
	return n, nil
}`,
      bugLines: [4],
      explanation: "When the inner Reader returns `n > 0` with `io.EOF`, this returns `0, err` and throws the bytes away. Transform `p[:n]` first, then `return n, err`.",
    },
    {
      kind: 'mcq',
      prompt: 'Which of these is **not** an `io.Writer`?',
      options: ['`os.Stdout`', '`&bytes.Buffer{}`', '`sha256.New()`', '`strings.NewReader("x")`'],
      answer: 3,
      explanation: "`*strings.Reader` reads; it has no `Write` method. `os.Stdout` is an `*os.File`, `*bytes.Buffer` has `Write`, and every `hash.Hash` embeds `io.Writer`.",
    },
  ],
  exercises: [
    {
      id: 'l2-interfaces-stdlib-ex1',
      title: 'A ROT13-decoding Reader',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "`rot13Reader` wraps another `io.Reader`. Implement its `Read` method so that everything read through it is ROT13-decoded (letters rotated by 13 places; other bytes unchanged). The helper `rot13(b byte) byte` is provided.",
        "Your Reader must honour the contract: the tests read through it with `io.ReadAll`, check it with `iotest.TestReader` over an inner Reader that returns one byte per call, and use an inner Reader that returns its final bytes **together with** `io.EOF` (`testing/iotest.DataErrReader`).",
      ),
      starter: rotHelpers + `
func (rr rot13Reader) Read(p []byte) (int, error) {
	// TODO: read from rr.r, then decode the bytes that were read
	return rr.r.Read(p)
}
` + rotMain,
      solution: rotHelpers + `
func (rr rot13Reader) Read(p []byte) (int, error) {
	n, err := rr.r.Read(p)
	for i := range n {
		p[i] = rot13(p[i])
	}
	return n, err
}
` + rotMain,
      hints: [
        "Call `rr.r.Read(p)` to fill `p`; it tells you how many bytes (`n`) are valid.",
        "Decode only `p[:n]`, in place, with the `rot13` helper.",
        "Return `n, err` unchanged, even when `err` is `io.EOF`, so bytes delivered with the error aren't lost.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"io"
	"strings"
	"testing"
	"testing/iotest"
)

const (
	encoded = "Lbh penpxrq gur pbqr! 42 ZNTVP"
	plain   = "You cracked the code! 42 MAGIC"
)

func TestRot13Reader(t *testing.T) {
	got, err := io.ReadAll(rot13Reader{strings.NewReader(encoded)})
	if err != nil {
		t.Fatal(err)
	}
	if string(got) != plain {
		t.Fatalf("got %q, want %q", got, plain)
	}

	// The inner reader returns one byte per call.
	if err := iotest.TestReader(rot13Reader{iotest.OneByteReader(strings.NewReader(encoded))}, []byte(plain)); err != nil {
		t.Errorf("with OneByteReader: %v", err)
	}

	// The inner reader returns its final bytes together with io.EOF.
	got, err = io.ReadAll(rot13Reader{iotest.DataErrReader(strings.NewReader(encoded))})
	if err != nil {
		t.Fatal(err)
	}
	if string(got) != plain {
		t.Errorf("with DataErrReader: got %q, want %q (bytes returned with io.EOF were lost?)", got, plain)
	}
}`,
      },
      expectedOutputDescription: '`TestRot13Reader` passes; the program prints `You cracked the code!` then `done`.',
    },
  ],
  summary: [
    'io.Reader, io.Writer, fmt.Stringer and error are one-method interfaces implemented by hundreds of types.',
    'Read returns up to len(p) bytes and may return data together with io.EOF: process n bytes before checking err.',
    'Write must consume all of p or return an error, and must not keep p.',
    'io.Copy, io.MultiWriter, io.LimitReader, io.TeeReader and bufio.Scanner compose any Readers and Writers.',
    'The standard I/O types use pointer receivers: pass &buf, not buf.',
  ],
  furtherReading: [
    { title: 'Package io', url: 'https://pkg.go.dev/io', kind: 'package' },
    { title: 'Package io: Reader contract', url: 'https://pkg.go.dev/io#Reader', kind: 'package' },
    { title: 'Package testing/iotest', url: 'https://pkg.go.dev/testing/iotest', kind: 'package' },
    { title: 'Package bufio: Scanner', url: 'https://pkg.go.dev/bufio#Scanner', kind: 'package' },
    { title: 'Effective Go: Interfaces and other types', url: 'https://go.dev/doc/effective_go#interfaces_and_types', kind: 'official' },
  ],
  thinking: {
    model:
      'Think of `io.Reader` and `io.Writer` as standard pipe fittings: anything that produces bytes has an outlet, anything that consumes bytes has an inlet, and adapters have both. Most I/O problems in Go are solved by choosing pieces and screwing them together, not by writing loops over bytes.',
    questions: [
      'Is my data a stream (Reader or Writer) or a value I already hold in memory?',
      'Is there already a standard adapter for this: `io.Copy`, `io.LimitReader`, `io.TeeReader`, `io.MultiWriter`, `bufio`?',
      'Am I handling the `n` bytes before looking at `err`?',
      'Does my function need a file, or just something it can read from?',
      'Am I passing a pointer (`&buf`) where the methods have pointer receivers?',
    ],
    approach: [
      'Name the source and the sink, and find their Reader and Writer sides.',
      'Insert adapters for each extra concern: limit size, hash, compress, tee to a log, split into lines.',
      'Let `io.Copy` move the bytes; write a read loop only when you must inspect each chunk.',
      'If you write your own Reader, wrap an inner Reader, honour the n-then-err contract, and return `io.EOF` at the end.',
      'Make your own functions accept `io.Reader` or `io.Writer` so files, buffers and network streams all work.',
    ],
    rulesOfThumb: [
      'Always process `p[:n]` before checking the error; a Reader may return data and `io.EOF` together.',
      'Wrap untrusted input with `io.LimitReader` (or `http.MaxBytesReader`) before reading it all.',
      'Prefer `bufio.Scanner` for lines, but raise its buffer for long lines, or use `bufio.Reader`.',
      'A `Write` that returns `n < len(p)` must also return an error; never keep `p` after returning.',
    ],
    misconceptions: [
      {
        myth: 'A `Read` that returns an error returned no data.',
        reality: 'It may return n > 0 together with an error, including `io.EOF`. Use those bytes first.',
      },
      {
        myth: '`Read` fills the whole buffer unless the stream has ended.',
        reality: 'It may return fewer bytes at any time. Use `io.ReadFull` when you need exactly len(p).',
      },
    ],
    models: ['small-interfaces', 'boundaries-and-contracts'],
  },
}
