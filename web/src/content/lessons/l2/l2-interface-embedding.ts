import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md.ts'

export const lesson: Lesson = {
  id: 'l2-interface-embedding',
  moduleId: 'l2-m22-embedding',
  title: 'Embedding interfaces and composing behavior',
  minutes: 12,
  glossary: ['embedding', 'interface', 'method-set', 'io-reader', 'io-writer'],
  objectives: [
    'Compose larger interfaces from small ones, io.ReadWriter style',
    'Use an interface value as an implementation of a smaller interface it embeds',
    'Embed an interface in a struct to build decorators that override one method',
    'Explain why embedding is delegation, not inheritance, and what wrapping hides',
  ],
  skills: ['interfaces'],
  intro: md(
    "An interface can list other interfaces among its elements. `type ReadWriter interface { Reader; Writer }` means \"the methods of `Reader` plus the methods of `Writer`\". This is how the `io` package builds `ReadWriter`, `ReadCloser`, `ReadWriteCloser` and friends out of one-method interfaces.",
    "Composition keeps interfaces small at the point of use. A function that only reads asks for an `io.Reader`; one that reads and writes asks for an `io.ReadWriter`. Any `io.ReadWriter` is automatically an `io.Reader`, so values flow from big interfaces to small ones without conversions.",
    "You can also embed an interface **in a struct**. The struct then gets all of the interface's methods, forwarded to whatever value is stored in that field, and you override just the ones you want to change. It's the idiomatic way to write a decorator, and a good illustration that embedding is delegation: the struct holds a value and passes calls to it.",
  ),
  analogy: md(
    "Job descriptions built from skills. \"Driver\" needs a licence; \"courier\" is \"driver + can carry parcels\". Anyone hired as a courier can be sent on a pure driving job without retraining. Struct embedding is the agency temp: the agency answers the phone in its own name for one task it cares about (say, logging every booking) and forwards everything else to the worker it placed. If no worker is placed, forwarded calls go nowhere.",
  ),
  visual: {
    spec: {
      kind: 'interface',
      props: {
        interfaces: [
          { name: 'io.Reader', methods: [{ sig: 'Read(p []byte) (n int, err error)' }] },
          { name: 'io.Writer', methods: [{ sig: 'Write(p []byte) (n int, err error)' }] },
          { name: 'io.ReadWriter', methods: [
            { sig: 'Read(p []byte) (n int, err error)' },
            { sig: 'Write(p []byte) (n int, err error)' },
          ] },
        ],
        types: [
          { name: 'bytes.Buffer', methods: [
            { sig: 'Read(p []byte) (n int, err error)', receiver: 'pointer' },
            { sig: 'Write(p []byte) (n int, err error)', receiver: 'pointer' },
          ] },
          { name: 'strings.Reader', methods: [
            { sig: 'Read(p []byte) (n int, err error)', receiver: 'pointer' },
          ] },
          { name: 'countingWriter', methods: [
            { sig: 'Write(p []byte) (n int, err error)', receiver: 'pointer' },
          ] },
        ],
      },
    },
    caption: md(
      "`io.ReadWriter` is written as `interface { Reader; Writer }`; its method set is the union, shown expanded here. Connect the types: `*bytes.Buffer` satisfies all three interfaces, `*strings.Reader` only `io.Reader`, and the lesson's `*countingWriter` only `io.Writer`. Anything that satisfies `io.ReadWriter` necessarily satisfies both of its parts.",
    ),
  },
  internals: md(
    "### Spec guarantees",
    "- Embedding interface `E` in interface `I` adds `E`'s methods to `I`'s method set. The result is the union of the methods.\n- Since Go 1.14, embedded interfaces may share methods as long as the signatures are **identical** (so `interface{ io.ReadCloser; io.WriteCloser }` is fine). Same name with different signatures is a `duplicate method` compile error.\n- Assigning an `io.ReadWriter` to an `io.Reader` is an ordinary implicit conversion: the dynamic type and value are carried over. The reverse direction needs a type assertion.\n- A struct field of interface type can be embedded; the interface's methods are promoted to the struct (and to its pointer). Calling a promoted method calls it on the field's current value. If the field is nil, the call panics.",
    "### gc implementation detail",
    "An embedded interface is just a two-word interface field inside the struct. The compiler generates wrapper methods on the struct that load that field and make a normal dynamic call through its itab. Converting a bigger interface to a smaller one builds (or fetches from cache) the itab for the smaller interface and the same dynamic type; the data word is copied unchanged, so no new allocation is needed.",
  ),
  deepDive: md(
    "### Decorators and the optional-interface problem",
    "`io.Copy` speeds things up when the destination implements `io.ReaderFrom`. `*bufio.Writer` has `Flush`. A decorator that embeds only `io.Writer` promotes only `Write`, so those extra methods disappear behind it. The example prints `false` for exactly this reason. When it matters, expose what you need explicitly:",
    fence(`func (c *countingWriter) Flush() error {
	if f, ok := c.Writer.(interface{ Flush() error }); ok {
		return f.Flush()
	}
	return nil
}`),
    "### Embedding an interface for test fakes",
    fence(`type fakeStore struct {
	MutableStore // nil: any method not overridden panics if called
	sets int
}

func (f *fakeStore) Set(k, v string) { f.sets++ }`),
    "This satisfies `MutableStore` with one method written, which is handy in tests: a call you didn't expect crashes loudly instead of silently returning zero values. Don't do this in production code.",
    "### Where to define composed interfaces",
    "Define interfaces where they are **used**, and only as large as that use needs. `io.ReadWriteCloser` exists because many callers need all three; a one-off `UserStoreReaderWriterDeleter` for one implementation usually doesn't.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"bufio"
	"bytes"
	"fmt"
	"io"
	"os"
	"strings"
)

type Store interface {
	Get(key string) (string, bool)
}

type MutableStore interface {
	Store
	Set(key, value string)
}

type mapStore map[string]string

func (m mapStore) Get(k string) (string, bool) {
	v, ok := m[k]
	return v, ok
}

func (m mapStore) Set(k, v string) { m[k] = v }

type countingWriter struct {
	io.Writer
	n int
}

func (c *countingWriter) Write(p []byte) (int, error) {
	n, err := c.Writer.Write(p)
	c.n += n
	return n, err
}

func main() {
	ms := mapStore{}
	var w MutableStore = ms
	w.Set("lang", "go")
	var r Store = w
	fmt.Println(r.Get("lang"))

	var sb strings.Builder
	cw := &countingWriter{Writer: &sb}
	fmt.Fprintf(cw, "hello %s\\n", "gopher")
	io.WriteString(cw, "bye\\n")
	fmt.Print(sb.String())
	fmt.Println(cw.n)

	var rw io.ReadWriter = &bytes.Buffer{}
	io.WriteString(rw, "abc")
	var rd io.Reader = rw
	b, _ := io.ReadAll(rd)
	fmt.Println(string(b))

	bw := bufio.NewWriter(os.Stdout)
	var dst io.Writer = &countingWriter{Writer: bw}
	_, canFlush := dst.(interface{ Flush() error })
	fmt.Println(canFlush)
}`,
    expectedOutput: `go true
hello gopher
bye
17
abc
false`,
  },
  walkthrough: [
    { lines: [12, 19], text: "`MutableStore` embeds `Store` and adds `Set`. Its method set is `Get` + `Set`." },
    { lines: [21, 28], text: "`mapStore` implements both methods, so it satisfies `MutableStore` and therefore also `Store`." },
    { lines: [42, 46], text: "Values move from the bigger interface to the smaller one with a plain assignment. Code that only reads can take a `Store` and never be able to write." },
    { lines: [30, 39], text: "`countingWriter` embeds the `io.Writer` **interface**. It overrides `Write` to count bytes and delegates the actual writing to `c.Writer.Write`, whatever writer was plugged in." },
    { lines: [48, 53], text: "`fmt.Fprintf` and `io.WriteString` only need an `io.Writer`, so they accept the decorator. 13 + 4 = 17 bytes went through it into the `strings.Builder`." },
    { lines: [55, 59], text: "A `*bytes.Buffer` stored as an `io.ReadWriter` is written to, then narrowed to an `io.Reader` and read back." },
    { lines: [61, 64], text: "`*bufio.Writer` has a `Flush` method, but the decorator only promotes what its embedded **field type** (`io.Writer`) declares. Wrapping hid `Flush`: the assertion fails. (Nothing was written to `bw`, so not flushing loses nothing here.)" },
  ],
  mistakes: [
    {
      title: 'Leaving an embedded interface field nil',
      wrong: `type quiet struct{ io.ReadWriter }

func (quiet) Write(p []byte) (int, error) { return len(p), nil }

q := quiet{}
q.Read(make([]byte, 1))`,
      right: `q := quiet{ReadWriter: &bytes.Buffer{}}
q.Read(make([]byte, 1))`,
      explanation: md(
        "The struct compiles and satisfies `io.ReadWriter`, but `Read` is forwarded to a nil interface:",
        fence(`panic: runtime error: invalid memory address or nil pointer dereference`, 'text'),
        "Always set the embedded interface, typically in a constructor such as `newQuiet(rw io.ReadWriter)`.",
      ),
    },
    {
      title: 'Composing interfaces with conflicting signatures',
      wrong: `type A interface{ M() }
type B interface{ M() int }
type C interface {
	A
	B
}`,
      right: `type B interface{ M() } // identical signatures may overlap (Go 1.14+)`,
      explanation: md(
        "Overlap is allowed only when the methods are identical:",
        fence(`./main.go:7:2: duplicate method M`, 'text'),
      ),
    },
    {
      title: 'Expecting a decorator to keep the wrapped value’s extra methods',
      wrong: `var w io.Writer = &countingWriter{Writer: bufio.NewWriter(os.Stdout)}
if f, ok := w.(interface{ Flush() error }); ok {
	f.Flush() // never runs: ok is false
}`,
      right: `bw := bufio.NewWriter(os.Stdout)
w := &countingWriter{Writer: bw}
// ... write through w ...
bw.Flush() // keep a handle to the concrete writer`,
      explanation: "Only the methods of the embedded field's *static* type are promoted. Output buffered in `bw` is silently lost if nobody flushes it. Keep a reference to the concrete value, or add the forwarding method to the decorator.",
    },
    {
      title: 'Asking for a bigger interface than you use',
      wrong: `func checksum(rwc io.ReadWriteCloser) uint32 {
	data, _ := io.ReadAll(rwc)
	return crc32.ChecksumIEEE(data)
}`,
      right: `func checksum(r io.Reader) uint32 {
	data, _ := io.ReadAll(r)
	return crc32.ChecksumIEEE(data)
}`,
      explanation: "The function only reads, yet the wrong version refuses a `*strings.Reader`, a `*bytes.Buffer`... anything that can't also write and close. Composed interfaces are for callers that need all the parts.",
    },
  ],
  bestPractices: [
    "Build bigger interfaces by embedding small ones (`interface{ Reader; Writer }`) instead of repeating method lists.",
    "Accept the smallest interface a function needs; let callers pass bigger ones.",
    "Write decorators by embedding the interface and overriding only the methods whose behavior changes.",
    "Initialize embedded interface fields in a constructor so forwarded calls never hit nil.",
    "Remember what wrapping hides: forward optional methods (`Flush`, `ReadFrom`) explicitly when callers rely on them.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'A decorator that overrides one method and delegates the rest. What is printed?',
      code: `package main

import (
	"fmt"
	"strings"
)

type Greeter interface {
	Hello() string
	Bye() string
}

type english struct{}

func (english) Hello() string { return "hello" }
func (english) Bye() string   { return "bye" }

type loud struct {
	Greeter
}

func (l loud) Hello() string { return strings.ToUpper(l.Greeter.Hello()) + "!" }

func main() {
	var g Greeter = loud{english{}}
	fmt.Println(g.Hello(), g.Bye())
}`,
      answer: `HELLO! bye`,
      explanation: "`loud` satisfies `Greeter`: `Hello` is its own, `Bye` is promoted from the embedded `Greeter` and forwarded to `english`.",
    },
    {
      kind: 'mcq',
      prompt: 'Given `var rw io.ReadWriter = &bytes.Buffer{}`, which statement compiles?',
      options: [
        'var r io.Reader = rw',
        'var c io.ReadWriteCloser = rw',
        'var b *bytes.Buffer = rw',
        'None without a type assertion',
      ],
      answer: 0,
      explanation: "Every `io.ReadWriter` has `Read`, so it can be assigned to `io.Reader` directly. Going to a bigger interface or to the concrete type needs an assertion (`rw.(io.ReadWriteCloser)` would fail at run time, since `*bytes.Buffer` has no `Close`).",
    },
    {
      kind: 'findbug',
      prompt: 'This program panics. Click the line that causes it.',
      code: `type logged struct {
	io.Writer
	lines int
}

func (l *logged) Write(p []byte) (int, error) {
	l.lines++
	return l.Writer.Write(p)
}

func main() {
	l := &logged{}
	fmt.Fprintln(l, "hi")
	fmt.Println(l.lines)
}`,
      bugLines: [12],
      explanation: "`&logged{}` leaves the embedded `io.Writer` nil, so `l.Writer.Write(p)` panics. Construct it with a real writer: `&logged{Writer: os.Stdout}`.",
    },
    {
      kind: 'mcq',
      prompt: 'Which statement about embedding an interface in a struct is true?',
      options: [
        'The struct inherits the implementation of the interface’s methods at compile time',
        'Calls to non-overridden methods are forwarded to the value stored in the field at run time',
        'The struct can no longer declare a method with the same name',
        'The struct must implement every method itself',
      ],
      answer: 1,
      explanation: "It's delegation: the promoted methods call through the field's current value. You can override any of them by declaring a method on the struct.",
    },
  ],
  exercises: [
    {
      id: 'l2-interface-embedding-ex1',
      title: 'A prefixing writer',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "`prefixWriter` embeds an `io.Writer`. Override `Write` so that every call writes `Prefix` followed by `p` to the embedded writer.",
        "Follow the `io.Writer` contract: on success, return `len(p)` (the bytes of `p` consumed), **not** the number of bytes including the prefix. If writing the prefix fails, return `0` and that error.",
      ),
      starter: `package main

import (
	"fmt"
	"io"
	"os"
)

type prefixWriter struct {
	io.Writer
	Prefix string
}

// TODO: override Write on *prefixWriter.

func main() {
	w := &prefixWriter{Writer: os.Stdout, Prefix: "> "}
	n, err := fmt.Fprintln(w, "hello")
	fmt.Println(n, err)
}`,
      solution: `package main

import (
	"fmt"
	"io"
	"os"
)

type prefixWriter struct {
	io.Writer
	Prefix string
}

// Write writes Prefix and then p to the embedded writer.
func (w *prefixWriter) Write(p []byte) (int, error) {
	if _, err := io.WriteString(w.Writer, w.Prefix); err != nil {
		return 0, err
	}
	return w.Writer.Write(p)
}

func main() {
	w := &prefixWriter{Writer: os.Stdout, Prefix: "> "}
	n, err := fmt.Fprintln(w, "hello")
	fmt.Println(n, err)
}`,
      hints: [
        "Without your own method, `Write` is promoted from the embedded writer and the prefix is never written.",
        "Write the prefix first with `io.WriteString(w.Writer, w.Prefix)`, then delegate `p` to `w.Writer.Write(p)`.",
        "Return what the second write returns: its count refers to `p` alone, which is what callers expect.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"bytes"
	"errors"
	"fmt"
	"testing"
)

type failWriter struct{}

func (failWriter) Write(p []byte) (int, error) { return 0, errors.New("disk full") }

func TestPrefixWriter(t *testing.T) {
	var buf bytes.Buffer
	w := &prefixWriter{Writer: &buf, Prefix: "> "}
	n, err := fmt.Fprint(w, "one")
	if err != nil || n != 3 {
		t.Errorf("Fprint returned %d, %v; want 3, nil", n, err)
	}
	fmt.Fprint(w, "two")
	if got := buf.String(); got != "> one> two" {
		t.Errorf("buffer = %q, want %q", got, "> one> two")
	}

	fw := &prefixWriter{Writer: failWriter{}, Prefix: "x"}
	n, err = fw.Write([]byte("abc"))
	if err == nil || n != 0 {
		t.Errorf("on failure got %d, %v; want 0 and an error", n, err)
	}
}`,
      },
      expectedOutputDescription: '`TestPrefixWriter` passes.',
    },
  ],
  summary: [
    'Interfaces compose by embedding: interface{ Reader; Writer } has the union of the methods.',
    'A value of a bigger interface can be assigned to any smaller interface it contains.',
    'Identical overlapping methods are allowed (Go 1.14+); conflicting signatures are a compile error.',
    'Embedding an interface in a struct forwards calls to the stored value: override what you need, delegate the rest.',
    'Embedding is delegation, not inheritance: a nil embedded interface panics, and wrappers hide methods the field type does not declare.',
  ],
  furtherReading: [
    { title: 'Effective Go: Embedding', url: 'https://go.dev/doc/effective_go#embedding', kind: 'official' },
    { title: 'Language spec: Embedded interfaces', url: 'https://go.dev/ref/spec#Embedded_interfaces', kind: 'spec' },
    { title: 'Package io', url: 'https://pkg.go.dev/io', kind: 'package' },
    { title: 'Go 1.14 release notes: overlapping interfaces', url: 'https://go.dev/doc/go1.14#language', kind: 'official' },
  ],
  thinking: {
    model:
      'Interfaces compose like sets of skills: `ReadWriter` is the union of `Reader` and `Writer`, so values flow from bigger interfaces to smaller ones for free. Embedding an interface in a struct builds a decorator: override the one method you care about, forward the rest to whatever value fills the field.',
    questions: [
      'What is the smallest interface this function really needs?',
      'Can I build it from existing small interfaces instead of listing methods again?',
      'In my decorator, is the embedded interface field always set?',
      'Does the wrapped value have extra methods (`Flush`, `ReadFrom`, `http.Flusher`) that my wrapper now hides?',
    ],
    approach: [
      'Ask for the narrowest interface each function uses; compose bigger ones only where both abilities are needed.',
      'For a decorator, define a struct that embeds the interface, and implement only the methods you change.',
      'Construct it with the inner value set, never as a zero-value literal.',
      'List the optional interfaces callers might type-assert for, and decide whether the wrapper must forward them too.',
    ],
    rulesOfThumb: [
      'Name composed interfaces after their parts (`ReadCloser`) and keep them in the package that needs them.',
      'A nil embedded interface compiles fine and panics on the first forwarded call.',
      'Wrapping an `http.ResponseWriter` hides `Flusher` and friends unless you forward them (or give the wrapper an `Unwrap` method so `http.ResponseController` can reach the original).',
    ],
    misconceptions: [
      {
        myth: 'A decorator that embeds an interface keeps all the methods of the value it wraps.',
        reality: 'It has only the methods of the embedded interface type, plus its own. Extra methods on the concrete value become invisible.',
      },
    ],
    models: ['small-interfaces', 'boundaries-and-contracts'],
  },
}
