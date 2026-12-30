import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l3a.ts'

const traceCode = `package main

import (
	"fmt"
	"strings"
)

func main() {
	r := strings.NewReader("hello, go")
	buf := make([]byte, 4)
	for {
		n, err := r.Read(buf)
		fmt.Printf("n=%d %q err=%v\\n", n, buf[:n], err)
		if err != nil {
			break
		}
	}
	fmt.Printf("%q\\n", buf)
}`

const reader = (i: number, changed = false) => ({
  id: 'sr',
  label: 'strings.Reader',
  fields: [
    { name: 's', type: 'string', value: '"hello, go"' },
    { name: 'i', type: 'int64', value: String(i), changed },
  ],
})

export const lesson: Lesson = {
  id: 'l3-io-readers-writers',
  moduleId: 'l3-m06-file-io',
  title: 'io.Reader and io.Writer',
  minutes: 16,
  glossary: ['io-reader', 'io-writer', 'io-eof', 'bufio'],
  objectives: [
    'State the io.Reader and io.Writer contracts precisely, including n > 0 together with an error',
    'Write a correct read loop and recognise io.EOF as a normal end of stream',
    'Compose streams with io.Copy, MultiReader, MultiWriter, TeeReader and LimitReader',
    'Implement a Reader that wraps another Reader, and test it with testing/iotest',
  ],
  skills: ['interfaces', 'fundamentals'],
  intro: md(
    "Almost every byte that moves through a Go program moves through two one-method interfaces: `io.Reader` (`Read(p []byte) (n int, err error)`) and `io.Writer` (`Write(p []byte) (n int, err error)`). Files, network connections, HTTP bodies, `bytes.Buffer`, `strings.Reader`, gzip streams, hashes and `os.Stdout` all implement one or both.",
    "Because they are so small, they compose. A function that takes an `io.Reader` can parse a file, a socket or a string in a test, and wrappers such as `gzip.NewReader`, `io.LimitReader` or a hash `io.MultiWriter` stack like pipes in a shell. Streaming also keeps memory flat: `io.Copy` moves a 10 GB file through a 32 KB buffer.",
  ),
  analogy: md(
    "A Reader is a tap and `Read` is holding out a cup: you say how big the cup is (`len(p)`), the tap fills **some** of it and tells you how much (`n`). It may give you less than a full cup even when more water is coming, and when the tank is empty it says so (`io.EOF`). A Writer is a drain that must swallow the whole bucket or complain. `io.Copy` is a person carrying cups from tap to drain until the tank is empty.",
  ),
  visual: {
    spec: {
      kind: 'exec',
      props: {
        title: 'Draining a strings.Reader with a 4-byte buffer',
        code: traceCode,
        steps: [
          { line: 9, note: '`strings.NewReader` returns a `*strings.Reader`: the string plus a read offset `i`.', frames: [{ func: 'main', vars: [{ name: 'r', type: '*strings.Reader', value: '0xc000010018', pointsTo: 'sr', changed: true }] }], heap: [reader(0)] },
          { line: 10, note: 'A 4-byte buffer: the size of the "cup" each `Read` may fill.', frames: [{ func: 'main', vars: [{ name: 'r', type: '*strings.Reader', value: '0xc000010018', pointsTo: 'sr' }, { name: 'buf', type: '[]byte', value: '"\\x00\\x00\\x00\\x00"', changed: true }] }], heap: [reader(0)] },
          { line: 12, note: 'First `Read` copies 4 bytes and advances `i` to 4. `err` is nil: more data may follow.', frames: [{ func: 'main', vars: [{ name: 'r', type: '*strings.Reader', value: '0xc000010018', pointsTo: 'sr' }, { name: 'buf', type: '[]byte', value: '"hell"', changed: true }, { name: 'n', type: 'int', value: '4', changed: true }, { name: 'err', type: 'error', value: '<nil>', changed: true }] }], heap: [reader(4, true)] },
          { line: 13, note: 'Only `buf[:n]` is valid data; print it.', frames: [{ func: 'main', vars: [{ name: 'r', type: '*strings.Reader', value: '0xc000010018', pointsTo: 'sr' }, { name: 'buf', type: '[]byte', value: '"hell"' }, { name: 'n', type: 'int', value: '4' }, { name: 'err', type: 'error', value: '<nil>' }] }], heap: [reader(4)], output: 'n=4 "hell" err=<nil>\n' },
          { line: 12, note: 'Second `Read`: the next 4 bytes, `i` = 8.', frames: [{ func: 'main', vars: [{ name: 'r', type: '*strings.Reader', value: '0xc000010018', pointsTo: 'sr' }, { name: 'buf', type: '[]byte', value: '"o, g"', changed: true }, { name: 'n', type: 'int', value: '4', changed: true }, { name: 'err', type: 'error', value: '<nil>' }] }], heap: [reader(8, true)], output: 'n=4 "hell" err=<nil>\n' },
          { line: 13, note: 'Print the second chunk.', frames: [{ func: 'main', vars: [{ name: 'r', type: '*strings.Reader', value: '0xc000010018', pointsTo: 'sr' }, { name: 'buf', type: '[]byte', value: '"o, g"' }, { name: 'n', type: 'int', value: '4' }, { name: 'err', type: 'error', value: '<nil>' }] }], heap: [reader(8)], output: 'n=4 "hell" err=<nil>\nn=4 "o, g" err=<nil>\n' },
          { line: 12, note: 'Only one byte is left. `Read` returns `n=1` and overwrites just `buf[0]`; bytes 1–3 still hold `", g"` from the previous read. That is why you must use `buf[:n]`.', frames: [{ func: 'main', vars: [{ name: 'r', type: '*strings.Reader', value: '0xc000010018', pointsTo: 'sr' }, { name: 'buf', type: '[]byte', value: '"o, g"', changed: true }, { name: 'n', type: 'int', value: '1', changed: true }, { name: 'err', type: 'error', value: '<nil>' }] }], heap: [reader(9, true)], output: 'n=4 "hell" err=<nil>\nn=4 "o, g" err=<nil>\n' },
          { line: 13, note: '`buf[:1]` is `"o"`.', frames: [{ func: 'main', vars: [{ name: 'r', type: '*strings.Reader', value: '0xc000010018', pointsTo: 'sr' }, { name: 'buf', type: '[]byte', value: '"o, g"' }, { name: 'n', type: 'int', value: '1' }, { name: 'err', type: 'error', value: '<nil>' }] }], heap: [reader(9)], output: 'n=4 "hell" err=<nil>\nn=4 "o, g" err=<nil>\nn=1 "o" err=<nil>\n' },
          { line: 12, note: 'The reader is exhausted: `n=0, err=io.EOF`. (Other readers may return the last bytes **and** `io.EOF` in one call.)', frames: [{ func: 'main', vars: [{ name: 'r', type: '*strings.Reader', value: '0xc000010018', pointsTo: 'sr' }, { name: 'buf', type: '[]byte', value: '"o, g"' }, { name: 'n', type: 'int', value: '0', changed: true }, { name: 'err', type: 'error', value: 'EOF', changed: true }] }], heap: [reader(9)], output: 'n=4 "hell" err=<nil>\nn=4 "o, g" err=<nil>\nn=1 "o" err=<nil>\n' },
          { line: 15, note: 'Print, then `err != nil` ends the loop. EOF is the normal end of a stream, not a failure.', frames: [{ func: 'main', vars: [{ name: 'r', type: '*strings.Reader', value: '0xc000010018', pointsTo: 'sr' }, { name: 'buf', type: '[]byte', value: '"o, g"' }, { name: 'n', type: 'int', value: '0' }, { name: 'err', type: 'error', value: 'EOF' }] }], heap: [reader(9)], output: 'n=4 "hell" err=<nil>\nn=4 "o, g" err=<nil>\nn=1 "o" err=<nil>\nn=0 "" err=EOF\n' },
          { line: 18, note: 'The whole buffer still contains `"o, g"`: stale bytes past `n` are never cleared.', frames: [{ func: 'main', vars: [{ name: 'r', type: '*strings.Reader', value: '0xc000010018', pointsTo: 'sr' }, { name: 'buf', type: '[]byte', value: '"o, g"' }] }], heap: [reader(9)], output: 'n=4 "hell" err=<nil>\nn=4 "o, g" err=<nil>\nn=1 "o" err=<nil>\nn=0 "" err=EOF\n"o, g"\n' },
        ],
      },
    },
    caption: md(
      "Step through a manual read loop. Each `Read` fills **up to** `len(buf)` bytes and reports `n`; the reader's offset `i` advances. Watch the third read: only one byte is new, and the rest of `buf` is left over from before. Buffer contents are shown as `%q` strings for readability; the address is illustrative.",
    ),
  },
  internals: md(
    "### The contracts (package io documentation)",
    "- `Read` reads **up to** `len(p)` bytes into `p` and returns `0 <= n <= len(p)`. It may return fewer bytes than requested even if more are coming; it does not wait to fill the buffer.\n- A Read may return `n > 0` **and** a non-nil error (including `io.EOF`) in the same call. Callers must **process the `n` bytes before looking at `err`**.\n- At end of input, Read returns `io.EOF` (either with the last bytes or on the following call with `n == 0`). Returning `0, nil` is discouraged and means \"nothing happened\", not EOF.\n- Implementations must not retain `p`.\n- `Write` writes `len(p)` bytes or returns a non-nil error explaining why `n < len(p)`. It must not modify the slice data, even temporarily.\n- `io.EOF` is a sentinel compared with `==` (or `errors.Is`); functions that read **exactly** N bytes, such as `io.ReadFull`, turn a premature end into `io.ErrUnexpectedEOF`.",
    "### How io.Copy works (implementation)",
    "`io.Copy(dst, src)` allocates a 32 KB buffer and loops `Read` → `Write` until EOF, returning the byte count and the first non-EOF error (a clean EOF yields `err == nil`). Before that it checks two optional interfaces: if `src` implements `io.WriterTo` or `dst` implements `io.ReaderFrom`, it delegates, which lets `*os.File` → network copies use `sendfile`/`splice` on Linux and lets `bytes.Buffer` avoid the intermediate buffer.",
    "### The toolbox",
    "`io.MultiReader` (concatenate), `io.TeeReader` (copy everything read to a Writer), `io.LimitReader` (stop after N bytes), `io.MultiWriter` (fan out writes), `io.SectionReader` (a window of a `ReaderAt`), `io.Pipe` (connect a writer goroutine to a reader goroutine), `io.Discard`, `io.ReadAll`, `io.ReadFull`, `io.WriteString`.",
  ),
  deepDive: md(
    "### Why not return []byte?",
    "`Read(p []byte)` lets the **caller** own the buffer. One buffer can be reused across millions of reads, so streaming code allocates nothing per call. A `Read() []byte` API would force an allocation (or a hidden shared buffer) every time.",
    "### Testing readers",
    "`testing/iotest` provides adversarial readers: `OneByteReader` and `HalfReader` return short reads, `DataErrReader` returns the final data **with** `io.EOF`, `ErrReader` always fails, `TimeoutReader` fails on the second read. `iotest.TestReader(r, content)` checks that a Reader honours the contract (and `ReaderAt`/`Seeker` if implemented).",
    fence(`if err := iotest.TestReader(myReader, []byte("expected content")); err != nil {
	t.Fatal(err)
}`),
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"bytes"
	"crypto/sha256"
	"fmt"
	"io"
	"os"
	"strings"
)

// upper wraps a Reader and upper-cases ASCII letters as they stream through.
type upper struct {
	r io.Reader
}

func (u upper) Read(p []byte) (int, error) {
	n, err := u.r.Read(p)
	for i := range n {
		if 'a' <= p[i] && p[i] <= 'z' {
			p[i] -= 'a' - 'A'
		}
	}
	return n, err
}

func main() {
	r := strings.NewReader("hello, go")
	buf := make([]byte, 4)
	for {
		n, err := r.Read(buf)
		fmt.Printf("n=%d %q err=%v\\n", n, buf[:n], err)
		if err != nil {
			break // io.EOF, or a real error
		}
	}

	var out bytes.Buffer
	h := sha256.New()
	src := io.MultiReader(strings.NewReader("one "), strings.NewReader("two"))
	n, err := io.Copy(io.MultiWriter(&out, h), upper{src})
	fmt.Println(n, err, out.String())
	fmt.Printf("%x\\n", h.Sum(nil)[:4])

	io.Copy(os.Stdout, io.LimitReader(strings.NewReader("truncated stream\\n"), 9))
	fmt.Println()
}`,
    expectedOutput: `n=4 "hell" err=<nil>
n=4 "o, g" err=<nil>
n=1 "o" err=<nil>
n=0 "" err=EOF
7 <nil> ONE TWO
6f277dc4
truncated`,
  },
  walkthrough: [
    { lines: [12, 25], text: "`upper` is a Reader that wraps a Reader: it calls the inner `Read`, transforms only the `n` bytes it received, and returns `n, err` unchanged. That is the whole recipe for a streaming filter." },
    { lines: [28, 36], text: "A manual read loop over a 4-byte buffer (the trace above). Print `buf[:n]` first, then stop on any error; `io.EOF` arrives on the fourth call with `n == 0`." },
    { lines: [38, 41], text: "`io.MultiReader` makes two readers look like one stream; `upper` transforms it; `io.MultiWriter` sends every write to both a `bytes.Buffer` and a SHA-256 hash. `io.Copy` drives the whole pipeline and reports 7 bytes with a nil error (clean EOF is not an error)." },
    { lines: [42, 43], text: "The buffer holds the transformed text; the hash saw the same bytes, so the digest is of `\"ONE TWO\"` (first 4 bytes shown)." },
    { lines: [45, 46], text: "`io.LimitReader` stops after 9 bytes, so only `truncated` reaches `os.Stdout`, which is itself just an `io.Writer`." },
  ],
  mistakes: [
    {
      title: 'Checking err before using n',
      wrong: `n, err := r.Read(buf)
if err != nil {
	return err // drops the last n bytes when they come with io.EOF
}
process(buf[:n])`,
      right: `n, err := r.Read(buf)
if n > 0 {
	process(buf[:n])
}
if err == io.EOF {
	return nil
}
if err != nil {
	return err
}`,
      explanation: "Readers are allowed to return the final bytes together with `io.EOF` (gzip, many network readers and `iotest.DataErrReader` do). Process `buf[:n]` first. Better still, avoid hand-written loops: `io.Copy`, `io.ReadAll`, `io.ReadFull` and `bufio.Scanner` already get this right.",
    },
    {
      title: 'Using the whole buffer instead of buf[:n]',
      wrong: `n, _ := r.Read(buf)
out.Write(buf) // writes stale bytes after n`,
      right: `n, err := r.Read(buf)
out.Write(buf[:n])`,
      explanation: "`Read` only overwrites the first `n` bytes. The rest holds leftovers from earlier reads (or zeros), which then corrupt the output, as the trace's third step shows.",
    },
    {
      title: 'Assuming one Read fills the buffer',
      wrong: `header := make([]byte, 8)
r.Read(header) // may read 3 bytes and return nil`,
      right: `header := make([]byte, 8)
if _, err := io.ReadFull(r, header); err != nil {
	return err // io.ErrUnexpectedEOF if the stream was short
}`,
      explanation: "Short reads are normal for network connections, pipes and decompressors. When you need exactly N bytes, use `io.ReadFull`, which loops until the buffer is full and reports `io.ErrUnexpectedEOF` for a truncated stream.",
    },
    {
      title: 'Treating io.EOF from io.Copy as an error',
      wrong: `if _, err := io.Copy(dst, src); err == io.EOF {
	// never happens
}`,
      right: `if _, err := io.Copy(dst, src); err != nil {
	return err // a real failure
}`,
      explanation: "`io.Copy` and `io.ReadAll` consume `io.EOF` as the normal end of input and return `nil`. Any error they return is a genuine failure.",
    },
  ],
  bestPractices: [
    "Accept `io.Reader` / `io.Writer` parameters instead of `*os.File` or `[]byte` so callers can stream from anything, including tests.",
    "Prefer `io.Copy`, `io.ReadAll`, `io.ReadFull` and `bufio` over hand-written `Read` loops.",
    "In a wrapper Reader, transform only `p[:n]` and return the inner `n, err` unchanged.",
    "Bound untrusted input with `io.LimitReader` (or `http.MaxBytesReader`) before `io.ReadAll`.",
    "Test custom readers with `testing/iotest` (`HalfReader`, `DataErrReader`, `TestReader`).",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: '`io.ReadFull` insists on filling the buffer. What does this print? (Mind the empty string on the last line.)',
      code: `package main

import (
	"fmt"
	"io"
	"strings"
)

func main() {
	r := strings.NewReader("abcdefg")
	buf := make([]byte, 3)
	for range 4 {
		n, err := io.ReadFull(r, buf)
		fmt.Println(n, string(buf[:n]), err)
	}
}`,
      answer: `3 abc <nil>
3 def <nil>
1 g unexpected EOF
0  EOF`,
      explanation: "The first two calls fill all 3 bytes. Then only `g` is left: ReadFull returns `n=1` with `io.ErrUnexpectedEOF` because the stream ended partway through. With nothing left at all it returns `0, io.EOF`.",
    },
    {
      kind: 'mcq',
      prompt: 'A Read call returns `n = 5, err = io.EOF`. What should the caller do?',
      options: [
        'Discard the 5 bytes; the error means the read failed',
        'Process the 5 bytes, then treat the stream as finished',
        'Call Read again; EOF with data is a bug in the reader',
        'Panic, because n must be 0 when err is non-nil',
      ],
      answer: 1,
      explanation: "The contract explicitly allows `n > 0` with an error. Always consume `p[:n]` first, then handle `err`; `io.EOF` means the stream ended normally.",
    },
    {
      kind: 'findbug',
      prompt: 'This copies a reader to a writer but the output sometimes ends with garbage. Click the buggy line.',
      code: `func copyAll(dst io.Writer, src io.Reader) error {
	buf := make([]byte, 1024)
	for {
		n, err := src.Read(buf)
		if n > 0 {
			if _, werr := dst.Write(buf); werr != nil {
				return werr
			}
		}
		if err == io.EOF {
			return nil
		}
		if err != nil {
			return err
		}
	}
}`,
      bugLines: [6],
      explanation: "It writes the whole 1024-byte buffer, including stale bytes past `n`. It must write `buf[:n]`. (Or just call `io.Copy(dst, src)`.)",
    },
    {
      kind: 'mcq',
      prompt: 'You want to save an upload to disk **and** compute its SHA-256 in a single pass. Which composition fits?',
      options: [
        '`io.Copy(io.MultiWriter(file, hasher), body)`',
        '`io.Copy(file, io.MultiReader(body, hasher))`',
        '`io.ReadAll(body)` twice',
        '`io.Copy(file, io.LimitReader(body, hasher))`',
      ],
      answer: 0,
      explanation: "`io.MultiWriter` duplicates every write to each writer, and a `hash.Hash` is an `io.Writer`. (`io.TeeReader(body, hasher)` as the source would work too.) A body can only be read once, so reading it twice fails.",
    },
  ],
  exercises: [
    {
      id: 'l3-io-readers-writers-ex1',
      title: 'A byte-counting Reader',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement `Read` for `*CountingReader`: it reads from the wrapped `R` into `p`, adds the number of bytes read to `N`, and returns **exactly** what `R` returned.",
        "The tests copy through it with `io.Copy`, use `iotest.DataErrReader` (which returns the last bytes together with `io.EOF`), and run `iotest.TestReader` over a reader that only ever returns half of what is asked.",
      ),
      starter: `package main

import (
	"fmt"
	"io"
	"os"
	"strings"
)

// CountingReader passes reads through to R and counts the bytes in N.
type CountingReader struct {
	R io.Reader
	N int64
}

func (c *CountingReader) Read(p []byte) (int, error) {
	// TODO: read from c.R into p, add the byte count to c.N,
	// and return exactly what c.R returned.
	return 0, io.EOF
}

func main() {
	cr := &CountingReader{R: strings.NewReader("streams compose\\n")}
	if _, err := io.Copy(os.Stdout, cr); err != nil {
		fmt.Println(err)
	}
	fmt.Println(cr.N, "bytes")
}`,
      solution: `package main

import (
	"fmt"
	"io"
	"os"
	"strings"
)

// CountingReader passes reads through to R and counts the bytes in N.
type CountingReader struct {
	R io.Reader
	N int64
}

func (c *CountingReader) Read(p []byte) (int, error) {
	n, err := c.R.Read(p)
	c.N += int64(n)
	return n, err
}

func main() {
	cr := &CountingReader{R: strings.NewReader("streams compose\\n")}
	if _, err := io.Copy(os.Stdout, cr); err != nil {
		fmt.Println(err)
	}
	fmt.Println(cr.N, "bytes")
}`,
      hints: [
        "Call `c.R.Read(p)` and keep both results.",
        "Add `int64(n)` to `c.N` **before** looking at the error: bytes that arrive with `io.EOF` still count.",
        "Return `n, err` unchanged; don't turn `io.EOF` into nil or drop `n`.",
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

func TestCountingReaderCopy(t *testing.T) {
	cr := &CountingReader{R: strings.NewReader("hello, reader")}
	var sb strings.Builder
	n, err := io.Copy(&sb, cr)
	if err != nil {
		t.Fatal(err)
	}
	if sb.String() != "hello, reader" || n != 13 || cr.N != 13 {
		t.Fatalf("copied %q (n=%d), N=%d; want %q, 13, 13", sb.String(), n, cr.N, "hello, reader")
	}
}

func TestCountingReaderDataWithEOF(t *testing.T) {
	// DataErrReader returns the final bytes together with io.EOF.
	cr := &CountingReader{R: iotest.DataErrReader(strings.NewReader("abc"))}
	data, err := io.ReadAll(cr)
	if err != nil {
		t.Fatal(err)
	}
	if string(data) != "abc" || cr.N != 3 {
		t.Fatalf("read %q, N=%d; want \\"abc\\", 3 (bytes returned with io.EOF still count)", data, cr.N)
	}
}

func TestCountingReaderContract(t *testing.T) {
	const s = "a reader must behave like any other reader"
	if err := iotest.TestReader(&CountingReader{R: iotest.HalfReader(strings.NewReader(s))}, []byte(s)); err != nil {
		t.Fatal(err)
	}
}`,
      },
      expectedOutputDescription: 'All three tests pass, including the io.EOF-with-data case and iotest.TestReader.',
    },
  ],
  summary: [
    'io.Reader and io.Writer are one-method interfaces implemented by files, sockets, buffers, hashes and compressors.',
    'Read fills up to len(p) bytes; short reads are normal; always use p[:n].',
    'n > 0 may come together with an error: process the bytes, then handle err. io.EOF is the normal end.',
    'io.Copy, io.ReadAll and io.ReadFull handle the loop for you; io.Copy returns nil on clean EOF.',
    'MultiReader, MultiWriter, TeeReader and LimitReader compose streams like shell pipes.',
    'A wrapping Reader transforms p[:n] and returns the inner n, err unchanged.',
  ],
  furtherReading: [
    { title: 'Package io', url: 'https://pkg.go.dev/io', kind: 'package' },
    { title: 'Package testing/iotest', url: 'https://pkg.go.dev/testing/iotest', kind: 'package' },
    { title: 'A Tour of Go: Readers', url: 'https://go.dev/tour/methods/21', kind: 'tutorial' },
    { title: 'Effective Go: Interfaces and other types', url: 'https://go.dev/doc/effective_go#interfaces_and_types', kind: 'official' },
  ],
  thinking: {
    model: md(
      'The Reader contract is about one call, not the whole stream: each Read hands you some bytes, possibly fewer than you asked for, possibly together with an error. Code that keeps that in mind (use `p[:n]`, then look at `err`) works on every stream in the language.',
    ),
    questions: [
      'Am I using only `p[:n]`, never the rest of the buffer?',
      'Do I process the `n` bytes before deciding what `err` means?',
      'Is `io.EOF` here the normal end, or did the data stop too early (`io.ErrUnexpectedEOF`)?',
      'Does a helper already write this loop: `io.Copy`, `io.ReadFull`, `io.ReadAll`?',
      'How much memory does this hold at once: one buffer, or the whole stream?',
    ],
    approach: [
      'Decide what you need: the whole thing (`io.ReadAll`, with a limit in front), an exact count (`io.ReadFull`), or a stream (`io.Copy`).',
      'If you must write the loop: Read, use `p[:n]`, then handle `err`, with `io.EOF` ending the loop.',
      'Build pipelines by wrapping: limit, decompress, tee into a hash, then copy to the destination.',
      'In a wrapping Reader, transform `p[:n]` and pass the inner `n` and `err` through unchanged.',
      'Test with `testing/iotest` (`OneByteReader`, `HalfReader`, `DataErrReader`) to prove short reads and n-with-error are handled.',
    ],
    rulesOfThumb: [
      'If your tests never produce a short read, they are too kind: network and pipe reads are short all the time.',
      'Put `io.LimitReader` (or `http.MaxBytesReader`) in front of anything that reads untrusted input to the end.',
      'Write must return a non-nil error whenever `n < len(p)`, so a nil error means everything was written; Read makes no promise to fill `p`.',
    ],
    misconceptions: [
      {
        myth: 'If `err != nil`, the bytes from that call can be ignored.',
        reality: 'A Read may return `n > 0` together with `io.EOF` or another error; drop those bytes and you lose the end of the data.',
      },
      {
        myth: '`io.Copy` returns `io.EOF` when it reaches the end.',
        reality: '`io.Copy` treats EOF as success and returns nil, so any non-nil error from it is a real failure.',
      },
    ],
    models: ['run-it-in-your-head', 'small-interfaces'],
  },
}
