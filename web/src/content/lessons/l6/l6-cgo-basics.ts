import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l6c.ts'

const cgoProgram = `package main

/*
#include <stdlib.h>
#include <string.h>

static int count_vowels(const char *s) {
	int n = 0;
	for (; *s; s++) {
		if (strchr("aeiouAEIOU", *s)) n++;
	}
	return n;
}

static void fill_squares(int *out, int n) {
	for (int i = 0; i < n; i++) out[i] = i * i;
}
*/
import "C"

import (
	"fmt"
	"unsafe"
)

func main() {
	cs := C.CString("hello, cgo")
	defer C.free(unsafe.Pointer(cs))
	fmt.Println(int(C.count_vowels(cs)))

	nums := make([]C.int, 5)
	C.fill_squares(&nums[0], C.int(len(nums)))
	fmt.Println(nums)

	fmt.Println(C.GoString(cs))
	fmt.Println(string(C.GoBytes(unsafe.Pointer(cs), 5)))
}`

const traceCode = `package main

// #include <stdlib.h>
// static void fill_squares(int *out, int n) {
// 	for (int i = 0; i < n; i++) out[i] = i * i;
// }
import "C"

import (
	"fmt"
	"unsafe"
)

func main() {
	cs := C.CString("hi")
	nums := make([]C.int, 3)
	C.fill_squares(&nums[0], 3)
	s := C.GoString(cs)
	C.free(unsafe.Pointer(cs))
	fmt.Println(s, nums)
}`

const cheap = (live = true) => ({ id: 'cmem', label: 'C heap (malloc): char[3], invisible to the Go GC', fields: [{ name: 'bytes', type: 'char[3]', value: live ? '"hi\\0"' : '(freed)' }], reachable: live })
const goArr = (v: string, changed = false) => ({ id: 'garr', label: 'Go heap: [3]C.int backing array', fields: [{ name: 'elems', type: '[3]C.int', value: v, changed }] })

export const lesson: Lesson = {
  id: 'l6-cgo-basics',
  moduleId: 'l6-m20-cgo',
  title: 'Calling C from Go',
  minutes: 16,
  glossary: ['cgo', 'cgo-handle', 'unsafe'],
  objectives: [
    'Write a cgo preamble and call C functions, types and constants through the C pseudo-package',
    'Convert strings and byte slices with C.CString, C.GoString and C.GoBytes, and free what C allocated',
    'Apply the cgo pointer-passing rules: what Go memory C may see, and for how long',
    'Explain what the go command and runtime do around a cgo call',
  ],
  skills: ['production', 'performance'],
  intro: md(
    "**cgo** lets a Go package call C. You write `import \"C\"` and put C code, usually `#include` lines, in a comment directly above it. The go command then runs the `cgo` tool, which generates Go and C glue, compiles the C part with the system C compiler (gcc or clang), and links everything into one binary.",
    "Go has cgo because the world has decades of C: SQLite, system libraries, GPU drivers, codecs, vendor SDKs. Rewriting them isn't always realistic, and cgo makes them usable from Go.",
    "But C and Go disagree about memory. Go has a moving-stack, garbage-collected heap; C has `malloc`/`free` and keeps raw pointers wherever it likes. Most of cgo's rules exist to stop C from holding pointers the Go GC doesn't know about. This lesson covers the mechanics and those rules. The next one covers what cgo costs you.",
    "> The course sandbox **rejects `import \"C\"`**: letting user code drive the C compiler would widen what it can reach, so cgo programs can't run in the browser. Their output was recorded with Go 1.27.5 and gcc on linux/amd64. The exercises practice the same ownership rules in pure Go.",
  ),
  analogy: md(
    "Go and C are two countries with different property laws. In Go-land a caretaker (the GC) tracks every house and can move houses around. In C-land you own what you buy and you must demolish it yourself. cgo is the border crossing: you can carry copies of documents across (`C.CString`, `C.GoString`), you can show a C official your Go house for the length of a visit (passing a Go pointer during a call), but the official may not keep the address after you leave, because the caretaker might move or demolish the house.",
  ),
  visual: {
    spec: {
      kind: 'exec',
      props: {
        title: 'Go memory vs C memory across a cgo call (recorded trace: cgo cannot run in the sandbox)',
        code: traceCode,
        steps: [
          {
            line: 15,
            note: '`C.CString("hi")` **copies** the Go string into memory obtained from C `malloc`, adding the trailing NUL. `cs` is a `*C.char` pointing into the C heap, which the Go GC never scans or frees.',
            frames: [{ func: 'main', vars: [{ name: 'cs', type: '*C.char', value: '0x1c2b3a0', pointsTo: 'cmem', changed: true }] }],
            heap: [cheap()],
          },
          {
            line: 16,
            note: '`make([]C.int, 3)` is ordinary Go memory, managed by the GC. `C.int` is a Go type that matches C `int` (4 bytes here).',
            frames: [{ func: 'main', vars: [
              { name: 'cs', type: '*C.char', value: '0x1c2b3a0', pointsTo: 'cmem' },
              { name: 'nums', type: '[]C.int', value: 'len=3 cap=3', pointsTo: 'garr', changed: true },
            ] }],
            heap: [cheap(), goArr('[0 0 0]', true)],
          },
          {
            line: 17,
            note: 'Passing `&nums[0]` hands C a **Go pointer**. It is allowed because the memory is pinned for the duration of the call and contains no Go pointers. C fills it in; it must not keep the pointer after returning.',
            frames: [
              { func: 'main', vars: [
                { name: 'cs', type: '*C.char', value: '0x1c2b3a0', pointsTo: 'cmem' },
                { name: 'nums', type: '[]C.int', value: 'len=3 cap=3', pointsTo: 'garr' },
              ] },
              { func: 'C.fill_squares (on the system stack)', vars: [
                { name: 'out', type: 'int *', value: '0xc000014090', pointsTo: 'garr' },
                { name: 'n', type: 'int', value: '3' },
              ] },
            ],
            heap: [cheap(), goArr('[0 1 4]', true)],
          },
          {
            line: 18,
            note: '`C.GoString(cs)` **copies** the C bytes (up to the NUL) into a new Go string. `s` no longer depends on C memory.',
            frames: [{ func: 'main', vars: [
              { name: 'cs', type: '*C.char', value: '0x1c2b3a0', pointsTo: 'cmem' },
              { name: 'nums', type: '[]C.int', value: 'len=3 cap=3', pointsTo: 'garr' },
              { name: 's', type: 'string', value: '"hi"', changed: true },
            ] }],
            heap: [cheap(), goArr('[0 1 4]')],
          },
          {
            line: 19,
            note: 'C memory must be freed by hand. After `C.free`, `cs` dangles: using it again is undefined behavior, exactly as in C.',
            frames: [{ func: 'main', vars: [
              { name: 'cs', type: '*C.char', value: '0x1c2b3a0 (dangling)', changed: true },
              { name: 'nums', type: '[]C.int', value: 'len=3 cap=3', pointsTo: 'garr' },
              { name: 's', type: 'string', value: '"hi"' },
            ] }],
            heap: [cheap(false), goArr('[0 1 4]')],
          },
          {
            line: 20,
            note: 'The Go values survive: the string was copied, the slice was Go memory all along.',
            frames: [{ func: 'main', vars: [
              { name: 'nums', type: '[]C.int', value: 'len=3 cap=3', pointsTo: 'garr' },
              { name: 's', type: 'string', value: '"hi"' },
            ] }],
            heap: [goArr('[0 1 4]')],
            output: 'hi [0 1 4]\n',
          },
        ],
      },
    },
    caption: md(
      "Two heaps: one Go manages, one C manages. Conversions copy across the border; Go pointers may visit C only for the duration of a call. The output `hi [0 1 4]` is recorded from a real run of this program (go1.27.5 with gcc, `CGO_ENABLED=1`); the browser sandbox still cannot build cgo, so it is shown as a trace. Addresses are illustrative.",
    ),
  },
  internals: md(
    "### The preamble and the C pseudo-package",
    "The comment immediately above `import \"C\"` (no blank line in between) is the **preamble**: it is compiled as a C header for the package. Everything it declares is reachable as `C.name`, even lower-case names. `#cgo` lines in it set compiler and linker flags, optionally per platform:",
    fence(`// #cgo CFLAGS: -DPNG_DEBUG=1
// #cgo linux LDFLAGS: -lpng
// #cgo pkg-config: cairo
// #include <png.h>
import "C"`),
    "Types map by name: `C.char`, `C.int`, `C.long`, `C.double`, `C.size_t`, structs as `C.struct_stat`, sizes as `C.sizeof_struct_stat`. C `void*` is `unsafe.Pointer`. These are distinct Go types, so you convert explicitly: `C.int(len(s))`, `int(r)`. They are also **unexported** per package, so never put C types in an exported API.",
    "### Conversions copy",
    "- `C.CString(string) *C.char` mallocs a NUL-terminated copy. **You must `C.free` it** (include `<stdlib.h>`).\n- `C.CBytes([]byte) unsafe.Pointer` mallocs a copy of a slice. Also yours to free.\n- `C.GoString(*C.char)`, `C.GoStringN(*C.char, C.int)` and `C.GoBytes(unsafe.Pointer, C.int)` copy C memory into new Go values.",
    "Any C function can be called with two results to also get `errno`: `n, err := C.setenv(k, v, 1)`. Check `n` first, since `errno` may be non-zero even on success. Variadic C functions such as `printf` can't be called directly; wrap them in a small C function in the preamble.",
    "### The pointer-passing rules (cmd/cgo contract)",
    "1. Go may pass a Go pointer to C if the memory it points to **contains no pointers to unpinned Go memory**. Passing `&nums[0]` of a `[]C.int` is fine; passing a struct that contains a Go string, slice or map is not.\n2. The memory is **implicitly pinned for the duration of the call**. C **must not keep** the pointer after returning, unless the program pins it with `runtime.Pinner` and keeps it pinned.\n3. Strings, slices, maps, channels and funcs can't be pinned, so C can never retain them.\n4. To give C a long-lived reference to a Go value, pass a `runtime/cgo.Handle`, an integer that Go maps back to the value (next lesson).",
    "The runtime checks rule 1 at each call under the default `GODEBUG=cgocheck=1`; violations panic with a message beginning `runtime error: argument of cgo function has Go pointer to unpinned Go ...` (wording from `runtime/cgocall.go`). `GOEXPERIMENT=cgocheck2` adds expensive full checking.",
    "### What happens during a call (gc runtime implementation)",
    "From `runtime/cgocall.go`: the generated code calls `runtime.cgocall`, which calls `entersyscall` so the scheduler and GC treat the goroutine like it's in a system call, then `asmcgocall` switches to the OS thread's **system stack** (C code can't run on a small, movable goroutine stack), runs the C function, switches back and calls `exitsyscall`. A C function that blocks therefore ties up an OS thread, and the runtime will start other threads to keep running goroutines.",
  ),
  deepDive: md(
    "### Calling Go from C",
    "Mark a Go function with `//export Name` and C code can call it; cgo generates `_cgo_export.h` with its C prototype. A file using `//export` may only have **declarations** in its preamble, because the preamble is copied into two C files and definitions would be duplicated at link time.",
    fence(`//export goLog
func goLog(msg *C.char) {
	log.Println(C.GoString(msg))
}`),
    "The callback path is the reverse of the call path: `crosscall2` adapts from the C ABI, `cgocallback` switches back from the system stack to the goroutine's stack and calls `exitsyscall` before Go code runs. Callbacks are noticeably more expensive than calls.",
    "### #cgo noescape and nocallback",
    "Since Go 1.24, `#cgo noescape fn` promises that `fn` doesn't keep Go pointers, so arguments don't have to be moved to the heap, and `#cgo nocallback fn` promises it never calls back into Go, which saves some setup. If the promise is false, the program may crash (noescape) or panic (nocallback).",
  ),
  example: {
    runnable: false,
    notRunnableReason: 'The sandbox rejects `import "C"`, so cgo programs cannot run here. The output below was recorded with `go run .` (Go 1.27.5, gcc 13, linux/amd64).',
    code: cgoProgram,
    expectedOutput: `3
[0 1 4 9 16]
hello, cgo
hello`,
  },
  walkthrough: [
    { lines: [3, 18], text: "The preamble: two `#include`s and two `static` C functions. Static functions may be called from Go; static *variables* may not be referenced." },
    { lines: [19, 19], text: "`import \"C\"` must come immediately after the preamble, in its own import declaration. It also makes the file cgo-only: with `CGO_ENABLED=0` this file is excluded from the build." },
    { lines: [27, 29], text: "`C.CString` mallocs a NUL-terminated copy; `defer C.free(...)` releases it on every return path. `count_vowels` sees `e`, `o`, `o` and returns 3." },
    { lines: [31, 33], text: "A `[]C.int` is Go memory with C-compatible elements. Passing `&nums[0]` is allowed: it's pinned during the call and holds no Go pointers. C writes 0, 1, 4, 9, 16 into it." },
    { lines: [35, 36], text: "`C.GoString` copies up to the NUL; `C.GoBytes` copies exactly 5 bytes. Both produce ordinary Go values that remain valid after `C.free`." },
  ],
  mistakes: [
    {
      title: 'Forgetting to free C.CString',
      wrong: `func lookup(name string) int {
	return int(C.lookup(C.CString(name))) // leaks every call
}`,
      right: `func lookup(name string) int {
	cs := C.CString(name)
	defer C.free(unsafe.Pointer(cs))
	return int(C.lookup(cs))
}`,
      explanation: "The C heap is invisible to the Go GC, so the copy is never reclaimed. The leak doesn't show in Go heap profiles (`pprof` heap) either, only in the process RSS. Pair every `CString`/`CBytes`/`malloc` with a `free`, usually via `defer`.",
    },
    {
      title: 'Passing Go memory that contains Go pointers',
      wrong: `type req struct {
	name string // contains a Go pointer
	n    C.int
}
r := req{name: userName, n: 1}
C.process(unsafe.Pointer(&r))`,
      right: `cname := C.CString(userName)
defer C.free(unsafe.Pointer(cname))
r := C.struct_req{name: cname, n: 1} // a C struct holding a C pointer
C.process(&r)`,
      explanation: md(
        "The struct contains a Go string, i.e. a pointer to Go memory that isn't pinned. When that string's bytes live in the Go heap, the default `cgocheck=1` check panics at the call. Recorded with Go 1.27.5 and gcc:",
        fence(`panic: runtime error: argument of cgo function has Go pointer to unpinned Go string`, 'text'),
        "Build C-side structs with C memory.",
      ),
    },
    {
      title: 'Letting C keep a Go pointer',
      wrong: `buf := make([]byte, 4096)
C.register_buffer(unsafe.Pointer(&buf[0])) // C stores it for later callbacks`,
      right: `buf := C.malloc(4096) // C memory: C may keep it
defer C.free(buf)
C.register_buffer(buf)`,
      explanation: "The Go memory is pinned only while `register_buffer` runs. Afterwards the GC may free it once Go stops referencing it, and C writes into memory that now belongs to something else. Either give C memory it owns (`C.malloc`), pin it with `runtime.Pinner` for as long as C holds it, or pass a `cgo.Handle`.",
    },
    {
      title: 'Exposing C types in an exported API',
      wrong: `func Width(img *C.struct_image) C.int // exported`,
      right: `type Image struct{ c *C.struct_image } // keep C inside

func (i *Image) Width() int { return int(i.c.width) }`,
      explanation: "cgo translates C types into **unexported** Go types per package, so `C.int` in your package and `C.int` in the caller's package are different types, and callers can't use your API without cgo themselves. Wrap C in Go types at the package boundary.",
    },
  ],
  bestPractices: [
    "Keep all cgo in one small internal package with a pure-Go API; nothing outside it should see `C.` types.",
    "Pair every C allocation with `defer C.free(...)` in the same function.",
    "Convert at the boundary (`C.GoString`, `C.GoBytes`) so Go code works only with Go values.",
    "Give C long-lived references only through `C.malloc`'d memory, `runtime.Pinner`, or `cgo.Handle`.",
    "Leave `GODEBUG=cgocheck` at its default and run tests with `-race` when a C toolchain is available.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'Which call violates the cgo pointer-passing rules?',
      options: [
        '`C.sum(&xs[0], C.int(len(xs)))` where `xs` is a `[]C.int`',
        '`C.use(unsafe.Pointer(&cfg))` where `cfg` is a Go struct with a `map[string]int` field',
        '`C.puts(cs)` where `cs` came from `C.CString`',
        '`C.fill(unsafe.Pointer(&buf[0]), C.int(len(buf)))` where `buf` is a `[]byte` and C does not keep the pointer',
      ],
      answer: 1,
      explanation: "A map value is always a Go pointer, so the struct contains a pointer to unpinned Go memory. The other calls pass pointer-free Go memory for the duration of the call, or C memory.",
    },
    {
      kind: 'findbug',
      prompt: 'This wrapper slowly grows the process RSS forever. Click the line responsible.',
      code: `func Hash(s string) uint32 {
	cs := C.CString(s)
	h := C.fnv1a(cs, C.size_t(len(s)))
	return uint32(h)
}`,
      bugLines: [2],
      explanation: "`C.CString` mallocs a copy that the Go GC never frees. Add `defer C.free(unsafe.Pointer(cs))` right after it.",
    },
    {
      kind: 'mcq',
      prompt: 'Why does the runtime switch to the system (g0) stack before running C code?',
      options: [
        'C code runs faster on that stack',
        'Goroutine stacks are small and can be moved when they grow; C expects a large, fixed stack and holds raw pointers into it',
        'So that the GC can scan the C frames',
        'To prevent C from calling back into Go',
      ],
      answer: 1,
      explanation: "Goroutine stacks start small and are copied to grow. C code has no stack-growth checks and keeps raw addresses of locals, so it must run on an OS-allocated stack. The comment at the top of `runtime/cgocall.go` describes this switch.",
    },
    {
      kind: 'mcq',
      prompt: '`C.GoString(p)` returns a Go string. Can you `C.free(p)` immediately afterwards?',
      options: [
        'Yes: GoString copied the bytes into Go memory',
        'No: the Go string still points at p',
        'Only if the string is shorter than 32 bytes',
        'Only with GODEBUG=cgocheck=0',
      ],
      answer: 0,
      explanation: "All the `C.Go*` helpers copy. The resulting Go value is independent of the C buffer.",
    },
  ],
  exercises: [
    {
      id: 'l6-cgo-basics-ex1',
      title: 'Model CString and GoString',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Without cgo, model the two conversions on byte slices that stand in for C memory:",
        "- `CString(s string) []byte` returns a **new** slice holding the bytes of `s` followed by a NUL (0) byte.\n- `GoString(c []byte) string` returns the bytes before the first NUL, or all of `c` if there is none. The result must be a copy: changing `c` afterwards must not change it.",
        "Notice what happens to a Go string containing a NUL: C will only ever see the part before it.",
      ),
      starter: `package main

import "fmt"

// CString returns a NUL-terminated copy of s.
func CString(s string) []byte {
	// TODO
	return nil
}

// GoString copies the bytes of c up to the first NUL.
func GoString(c []byte) string {
	// TODO
	return ""
}

func main() {
	c := CString("hi")
	fmt.Println(c, GoString(c))
}`,
      solution: `package main

import (
	"bytes"
	"fmt"
)

// CString returns a NUL-terminated copy of s.
func CString(s string) []byte {
	c := make([]byte, len(s)+1)
	copy(c, s)
	return c
}

// GoString copies the bytes of c up to the first NUL.
func GoString(c []byte) string {
	if i := bytes.IndexByte(c, 0); i >= 0 {
		c = c[:i]
	}
	return string(c)
}

func main() {
	c := CString("hi")
	fmt.Println(c, GoString(c))
}`,
      hints: [
        "`make([]byte, len(s)+1)` is zeroed, so after copying `s` in, the last byte is already NUL.",
        "`bytes.IndexByte(c, 0)` finds the terminator, or returns -1.",
        "`string(c[:i])` copies, so later writes to `c` don't affect it.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"bytes"
	"testing"
)

func TestCString(t *testing.T) {
	if got := CString("hi"); !bytes.Equal(got, []byte{'h', 'i', 0}) {
		t.Fatalf("CString(\\"hi\\") = %v", got)
	}
	if got := CString(""); !bytes.Equal(got, []byte{0}) {
		t.Fatalf("CString(\\"\\") = %v", got)
	}
}

func TestGoString(t *testing.T) {
	c := []byte{'a', 'b', 0, 'z'}
	s := GoString(c)
	if s != "ab" {
		t.Fatalf("GoString = %q, want \\"ab\\"", s)
	}
	c[0] = 'X'
	if s != "ab" {
		t.Fatal("GoString must copy")
	}
	if GoString([]byte("no-nul")) != "no-nul" {
		t.Fatal("without a NUL, use the whole slice")
	}
}

func TestEmbeddedNul(t *testing.T) {
	if got := GoString(CString("a\\x00b")); got != "a" {
		t.Fatalf("round trip of a string with a NUL = %q, want \\"a\\"", got)
	}
}`,
      },
      expectedOutputDescription: 'All three tests pass.',
    },
    {
      id: 'l6-cgo-basics-ex2',
      title: 'Free on every path',
      kind: 'debug',
      difficulty: 'medium',
      prompt: md(
        "`Allocator` stands in for C's `malloc`/`free` and counts live allocations. `Greeting` allocates a C string, calls a fake C function, and must release the allocation on **every** path, including the error path. The current code leaks when the C call fails. Fix it so `a.Live()` is 0 after every call.",
      ),
      starter: `package main

import (
	"errors"
	"fmt"
)

type Allocator struct{ live int }

func (a *Allocator) Malloc(n int) []byte { a.live++; return make([]byte, n) }
func (a *Allocator) Free(b []byte)       { a.live-- }
func (a *Allocator) Live() int           { return a.live }

// cGreet stands in for a C function that fails on empty input.
func cGreet(c []byte) (int, error) {
	if len(c) <= 1 {
		return -1, errors.New("EINVAL")
	}
	return len(c) - 1, nil
}

// Greeting returns the length C reports for name.
func Greeting(a *Allocator, name string) (int, error) {
	c := a.Malloc(len(name) + 1)
	copy(c, name)
	n, err := cGreet(c)
	if err != nil {
		return 0, err
	}
	a.Free(c)
	return n, nil
}

func main() {
	a := &Allocator{}
	fmt.Println(Greeting(a, "gopher"))
	fmt.Println(Greeting(a, ""))
	fmt.Println("live:", a.Live())
}`,
      solution: `package main

import (
	"errors"
	"fmt"
)

type Allocator struct{ live int }

func (a *Allocator) Malloc(n int) []byte { a.live++; return make([]byte, n) }
func (a *Allocator) Free(b []byte)       { a.live-- }
func (a *Allocator) Live() int           { return a.live }

// cGreet stands in for a C function that fails on empty input.
func cGreet(c []byte) (int, error) {
	if len(c) <= 1 {
		return -1, errors.New("EINVAL")
	}
	return len(c) - 1, nil
}

// Greeting returns the length C reports for name.
func Greeting(a *Allocator, name string) (int, error) {
	c := a.Malloc(len(name) + 1)
	defer a.Free(c)
	copy(c, name)
	n, err := cGreet(c)
	if err != nil {
		return 0, err
	}
	return n, nil
}

func main() {
	a := &Allocator{}
	fmt.Println(Greeting(a, "gopher"))
	fmt.Println(Greeting(a, ""))
	fmt.Println("live:", a.Live())
}`,
      hints: [
        "Which return statement skips `a.Free(c)`?",
        "The idiomatic cgo pattern is to free immediately after allocating, with `defer`.",
        "Put `defer a.Free(c)` right after `Malloc` and delete the later `Free` call.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import "testing"

func TestNoLeak(t *testing.T) {
	a := &Allocator{}
	if n, err := Greeting(a, "gopher"); err != nil || n != 6 {
		t.Fatalf("Greeting(gopher) = %d, %v", n, err)
	}
	if _, err := Greeting(a, ""); err == nil {
		t.Fatal("Greeting(\\"\\") should fail")
	}
	if a.Live() != 0 {
		t.Fatalf("%d allocation(s) leaked", a.Live())
	}
}`,
      },
      expectedOutputDescription: '`TestNoLeak` passes.',
    },
  ],
  summary: [
    'import "C" plus a preamble comment lets Go call C; the go command runs cgo and the system C compiler.',
    'C types are distinct, unexported Go types; convert explicitly and keep them out of exported APIs.',
    'C.CString/C.CBytes allocate C memory you must free; C.GoString/GoBytes copy into Go memory.',
    'Go pointers may be passed to C only if they point to memory without unpinned Go pointers, and only for the duration of the call.',
    'Each call switches to the system stack inside entersyscall/exitsyscall; the cgocheck runtime checks enforce the pointer rules.',
  ],
  furtherReading: [
    { title: 'cmd/cgo documentation', url: 'https://pkg.go.dev/cmd/cgo', kind: 'official', note: 'Types, conversions and the pointer-passing rules.' },
    { title: 'C? Go? Cgo!', url: 'https://go.dev/blog/cgo', kind: 'blog' },
    { title: 'runtime.Pinner', url: 'https://pkg.go.dev/runtime#Pinner', kind: 'package' },
    { title: 'Go wiki: cgo', url: 'https://go.dev/wiki/cgo', kind: 'official' },
  ],
  thinking: {
    model: 'cgo is a border crossing between two memory worlds. C memory is managed by hand and invisible to the Go collector; Go memory may move or be freed by the collector. Every value that crosses needs a rule for who owns it and how long the other side may look at it.',
    questions: [
      'Who allocated this memory, Go or C, and who frees it?',
      'Does the Go memory passed to C contain any Go pointers?',
      'Does C keep a pointer after the call returns?',
      'Are C types leaking into my package\'s exported API?',
    ],
    approach: [
      'For each crossing value, write down the allocator, the owner and the lifetime.',
      'Convert strings with C.CString and pair each call with a deferred C.free; copy back with C.GoString or C.GoBytes.',
      'Pass Go memory to C only for the duration of the call, and only if it contains no Go pointers (or is pinned as documented).',
      'Wrap the C API in a small Go package that exposes Go types and handles all conversions and frees inside.',
      'Keep the runtime\'s default cgo pointer checks on (never set GODEBUG=cgocheck=0) and run the tests under -race.',
    ],
    rulesOfThumb: [
      'Every C.CString needs a C.free; defer it on the next line.',
      'C may not keep a Go pointer after the call; if it needs a long-lived reference, give it a cgo.Handle instead.',
      'Keep the cgo surface small and in one package; everything above it should be plain Go.',
    ],
    misconceptions: [
      { myth: 'Memory returned from C is garbage collected like any other.', reality: 'The Go collector does not know about C allocations; anything malloc\'d in C must be freed explicitly.' },
    ],
    models: ['one-owner-per-resource', 'boundaries-and-contracts'],
  },
}
