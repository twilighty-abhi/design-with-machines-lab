import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l6d.ts'

export const lesson: Lesson = {
  id: 'l6-concurrency-pool-map-unique',
  moduleId: 'l6-m26-advanced-concurrency',
  title: 'sync.Pool, sync.Map and unique',
  minutes: 14,
  glossary: ['sync-pool', 'sync-pool-victim-cache', 'unique-interning', 'map'],
  objectives: [
    'Use sync.Pool correctly: reset on Get, never retain pooled memory, bound what you Put back',
    'Explain how the GC interacts with pools (per-P caches and the victim cache)',
    'Pick sync.Map only for its two documented workloads, and a mutex-guarded map otherwise',
    'Intern values with unique.Make for cheap comparisons and deduplicated memory',
  ],
  skills: ['concurrency', 'performance'],
  intro: md(
    "Three specialized tools in the standard library each solve one narrow problem. Each is easy to misuse when applied outside that problem.",
    "**`sync.Pool`** is a cache of *temporary* objects (buffers, encoders, scratch slices) that lets busy code reuse allocations instead of making new garbage on every call. **`sync.Map`** is a concurrent map tuned for two specific access patterns. **`unique`** (Go 1.23) *interns* comparable values: equal values share one canonical copy, and comparing two `unique.Handle`s is a single pointer comparison.",
  ),
  analogy: md(
    "`sync.Pool` is the tray of clean mugs in an office kitchen. Take one, **rinse it** (it may have someone's coffee in it), use it, put it back. The cleaner clears the tray every night (the GC), so never count on a particular mug still being there. And don't take a mug home: once it's back on the tray, someone else is drinking from it.",
    "`unique` is a library catalog number: two people holding the same catalog number are talking about the same book, and checking that takes a glance rather than comparing every page.",
  ),
  internals: md(
    "### sync.Pool: library contract",
    "- `Get` returns *some* previously `Put` item or, if none is available, the result of `New` (or nil without `New`). Any item may be dropped **at any time** without notice.\n- A `Put(x)` *synchronizes before* a `Get` that returns that same `x`, so handing objects between goroutines through a pool is race-free.\n- A Pool must not be copied after first use.",
    "### sync.Pool: gc runtime detail",
    "Each P (logical processor) has a private slot plus a shared list, so `Get`/`Put` usually touch only the current P's data with no lock. On each GC cycle, the pool's contents move to a **victim cache** and the previous victim cache is dropped (since Go 1.13). An object therefore survives one GC in the pool but not two. That's why pools shrink by themselves when load drops, and why a pool is no substitute for a real free list or connection pool.",
    "### sync.Map: contract",
    "The docs name exactly two workloads where `sync.Map` beats a `map` plus `Mutex`: (1) a key is **written once and read many times** (caches that only grow), and (2) goroutines read and write **disjoint sets of keys**. For anything else, including mixed reads and writes on the same keys, use a plain map with a mutex (sharded if contended). `sync.Map` is untyped (`any` keys and values), so you also give up type safety. Go 1.24 reimplemented it on a concurrent hash-trie, which improved performance, but the guidance in the docs is unchanged.",
    "### unique: contract",
    "`unique.Make(v)` returns a `Handle[T]`. Two handles are equal **if and only if** the values that made them are equal, and comparing handles is cheap. `h.Value()` returns a shallow copy of the canonical value. The canonical copy is kept only while some handle refers to it; when all handles are unreachable, the runtime may reclaim the entry. `net/netip` uses it internally to canonicalize each address's details (family and IPv6 zone).",
  ),
  deepDive: md(
    "### Bounding what goes back into a pool",
    "If one request builds a 10 MiB buffer and you `Put` it back, the pool now pins 10 MiB for the next user, who probably needs 2 KiB. `fmt` guards against this by dropping printer buffers larger than 64 KiB instead of pooling them:",
    fence(`func putBuffer(b *bytes.Buffer) {
	if b.Cap() > 64<<10 { // don't pool unusually large buffers
		return
	}
	bufPool.Put(b)
}`),
    "### Pool pointers, not values",
    "Pool `*bytes.Buffer`, not `bytes.Buffer`. `Put` takes an `any`, and converting a non-pointer value to `any` allocates, which defeats the purpose. Linters such as staticcheck flag non-pointer `Put` calls (SA6002).",
    "### Typed wrappers",
    "Both `sync.Pool` and `sync.Map` predate generics. A small typed wrapper keeps the assertions in one place:",
    fence(`type Cache[K comparable, V any] struct{ m sync.Map }

func (c *Cache[K, V]) Load(k K) (V, bool) {
	v, ok := c.m.Load(k)
	if !ok {
		var zero V
		return zero, false
	}
	return v.(V), true
}

func (c *Cache[K, V]) LoadOrStore(k K, v V) V {
	actual, _ := c.m.LoadOrStore(k, v)
	return actual.(V)
}`),
    "### When interning pays off",
    "`unique` helps when the same values recur a lot and are compared or used as map keys often: hostnames in logs, label sets in metrics, tokens in a parser. Each `Make` call does a lookup in a global concurrent map, so interning values you compare once is a net loss.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"bytes"
	"fmt"
	"runtime"
	"strings"
	"sync"
	"unique"
)

var created int // how many times the pool had to allocate

var bufPool = sync.Pool{
	New: func() any {
		created++
		return new(bytes.Buffer)
	},
}

func greet(name string) string {
	buf := bufPool.Get().(*bytes.Buffer)
	buf.Reset() // a pooled buffer still holds its old contents
	defer bufPool.Put(buf)
	fmt.Fprintf(buf, "hello, %s", name)
	return buf.String() // copies the bytes before the buffer goes back
}

// lengths is a grow-only cache: each key is written once, read many times.
var lengths sync.Map // string -> int

func cachedLen(s string) int {
	if v, ok := lengths.Load(s); ok {
		return v.(int)
	}
	v, _ := lengths.LoadOrStore(s, len(s))
	return v.(int)
}

func main() {
	// One P, so this demo always reuses from the same per-P pool slot.
	runtime.GOMAXPROCS(1)

	fmt.Println(greet("gopher"), greet("ada"), "| buffers created:", created)

	runtime.GC()
	runtime.GC() // pooled items survive one GC (victim cache), not two
	fmt.Println(greet("again"), "| buffers created:", created)

	var wg sync.WaitGroup
	words := []string{"go", "pool", "map"}
	for i := range 30 {
		wg.Go(func() { cachedLen(words[i%len(words)]) })
	}
	wg.Wait()
	keys := 0
	lengths.Range(func(k, v any) bool { keys++; return true })
	fmt.Println("cached keys:", keys, "len(pool) =", cachedLen("pool"))

	a := unique.Make("api.example.com")
	b := unique.Make(strings.Join([]string{"api", "example", "com"}, "."))
	c := unique.Make("go.dev")
	fmt.Println(a == b, a == c, b.Value())
}`,
    expectedOutput: `hello, gopher hello, ada | buffers created: 1
hello, again | buffers created: 2
cached keys: 3 len(pool) = 4
true false api.example.com`,
  },
  walkthrough: [
    { lines: [12, 19], text: "The pool's `New` allocates a fresh `*bytes.Buffer` when the pool is empty. The `created` counter (only touched by `main` here) shows how often that happens." },
    { lines: [21, 27], text: "The safe pattern: `Get`, **`Reset`** (a reused buffer still holds old bytes), `defer Put`, then return `buf.String()`, which **copies** the bytes. Nothing that refers to the buffer's memory escapes." },
    { lines: [29, 38], text: "`lengths` is a grow-only cache, sync.Map's first documented use case. `LoadOrStore` handles two goroutines racing to fill the same key: both get the same stored value." },
    { lines: [40, 44], text: "`GOMAXPROCS(1)` keeps this demo deterministic: with a single P, the buffer that `greet(\"gopher\")` put back is the one `greet(\"ada\")` gets. One buffer was created for two calls." },
    { lines: [46, 48], text: "Two GCs: the first moves the buffer to the victim cache, the second drops it. The next `greet` has to call `New` again, so `created` becomes 2." },
    { lines: [50, 58], text: "30 goroutines hit three keys. The cache ends with exactly three entries, however the goroutines interleave." },
    { lines: [60, 63], text: "`a` and `b` were made from equal strings built differently, so their handles are equal. Comparing them is a pointer comparison, not a byte-by-byte string comparison." },
  ],
  mistakes: [
    {
      title: 'Forgetting to Reset a pooled object',
      wrong: `buf := bufPool.Get().(*bytes.Buffer)
defer bufPool.Put(buf)
buf.WriteString(line) // appends to whatever the last user wrote`,
      right: `buf := bufPool.Get().(*bytes.Buffer)
buf.Reset()
defer bufPool.Put(buf)
buf.WriteString(line)`,
      explanation: "Pooled objects come back in whatever state the previous user left them. Without `Reset`, output from an earlier request leaks into this one: a correctness bug and potentially a data leak between users.",
    },
    {
      title: 'Returning memory that belongs to a pooled object',
      wrong: `func Format(msg string) []byte {
	buf := bufPool.Get().(*bytes.Buffer)
	buf.Reset()
	defer bufPool.Put(buf)
	buf.WriteString(msg)
	return buf.Bytes() // aliases the pooled buffer
}`,
      right: `	return bytes.Clone(buf.Bytes()) // or buf.String()`,
      explanation: "`buf.Bytes()` is a view into the buffer's internal array. After `Put`, the next `Get` reuses that array and overwrites the caller's \"result\". Copy anything that outlives the pooled object.",
    },
    {
      title: 'Using a pool as a resource pool',
      wrong: `var connPool = sync.Pool{
	New: func() any { c, _ := net.Dial("tcp", addr); return c },
}`,
      right: `// Use a real bounded pool (database/sql has one built in),
// or a buffered channel of connections that you close explicitly.`,
      explanation: "`sync.Pool` drops items silently on GC, without closing them. Pooled connections or files would leak file descriptors and give no bound on how many exist. Pools are only for memory that the GC can reclaim.",
    },
    {
      title: 'Using sync.Map as a general-purpose concurrent map',
      wrong: `var sessions sync.Map // read, updated and deleted constantly, same keys

v, _ := sessions.Load(id)
s := v.(*Session) // type assertions everywhere`,
      right: `type Sessions struct {
	mu sync.Mutex
	m  map[string]*Session
}`,
      explanation: "Outside its two documented workloads, `sync.Map` is usually no faster than a map plus mutex, and you lose type safety and the ability to keep other invariants under the same lock. Start with a mutex; shard it if the mutex profile says so.",
    },
  ],
  bestPractices: [
    "Pool pointers to temporary objects, `Reset` after `Get`, and copy out anything that outlives the pooled object.",
    "Don't `Put` back unusually large objects; cap what the pool can retain.",
    "Never rely on a pool for correctness: code must work if every `Get` calls `New`.",
    "Use `sync.Map` only for grow-only caches or disjoint-key workloads; otherwise use a typed map with a mutex.",
    "Intern with `unique.Make` when the same values repeat and are compared or used as keys often.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'Interning a struct with `unique`. What is printed?',
      code: `package main

import (
	"fmt"
	"unique"
)

type endpoint struct {
	host string
	port int
}

func main() {
	a := unique.Make(endpoint{"db.internal", 5432})
	b := unique.Make(endpoint{"db.internal", 5432})
	c := unique.Make(endpoint{"db.internal", 5433})
	fmt.Println(a == b, a == c)

	v := a.Value()
	v.port = 1
	fmt.Println(a.Value().port, v.port)
}`,
      answer: `true false
5432 1`,
      explanation: "Handles are equal exactly when the values are equal: `a == b` but `a != c`. `Value()` returns a shallow **copy**, so changing `v.port` doesn't affect the canonical value.",
    },
    {
      kind: 'mcq',
      prompt: 'Which workload is a documented good fit for `sync.Map`?',
      options: [
        'A shopping-cart map where every request reads, updates and deletes the same few keys',
        'A cache of compiled templates where each name is stored once and then read by many goroutines',
        'A counter map where all goroutines increment the same key',
        'Any map accessed from more than one goroutine',
      ],
      answer: 1,
      explanation: "Write-once, read-many (grow-only caches) is use case (1) in the docs. The other use case is goroutines working on disjoint key sets. Hot shared keys and mixed workloads are better served by a map plus mutex.",
    },
    {
      kind: 'mcq',
      prompt: 'A buffer is `Put` into a `sync.Pool`, then two garbage collections run without any `Get`. What does the next `Get` return?',
      options: [
        'The same buffer: pools are never cleared',
        'nil, always',
        'A new object from `New`: the first GC moved the buffer to the victim cache and the second dropped it',
        'It blocks until another goroutine calls Put',
      ],
      answer: 2,
      explanation: "Since Go 1.13 pooled items survive one GC in the victim cache and are dropped by the next. With `New` set, `Get` then allocates a fresh object. (This is runtime behavior, not a guarantee: the contract says items may disappear at any time.)",
    },
    {
      kind: 'findbug',
      prompt: 'Under load, some responses contain text from other users\' requests. Click the line that causes it.',
      code: `func render(w io.Writer, user string) error {
	buf := bufPool.Get().(*bytes.Buffer)
	defer bufPool.Put(buf)
	if err := tmpl.Execute(buf, user); err != nil {
		return err
	}
	_, err := w.Write(buf.Bytes())
	return err
}`,
      bugLines: [2, 3],
      explanation: "The buffer is never reset after `Get`, so it may still contain an earlier user's output. Add `buf.Reset()` right after `Get` (line 2 or 3). Writing `buf.Bytes()` to `w` before returning is fine, because `Put` runs only after the write completes.",
    },
  ],
  exercises: [
    {
      id: 'l6-concurrency-pool-map-unique-ex1',
      title: 'Fix a leaky buffer pool',
      kind: 'debug',
      difficulty: 'medium',
      prompt: md(
        "`Format` renders log lines with a pooled `*bytes.Buffer`. Run it: the second line contains the first. There are **two** pool bugs here:",
        "1. A reused buffer still contains the previous line.\n2. The returned `[]byte` points into the pooled buffer, so later calls can overwrite earlier results.",
        "Fix both, keeping the pool and the function signature. The test calls `Format` three times and checks every earlier result stays intact.",
      ),
      starter: `package main

import (
	"bytes"
	"fmt"
	"sync"
)

var bufPool = sync.Pool{
	New: func() any { return new(bytes.Buffer) },
}

// Format renders one log line, reusing buffers from bufPool.
// The returned slice must stay valid after later calls.
func Format(level, msg string) []byte {
	buf := bufPool.Get().(*bytes.Buffer)
	defer bufPool.Put(buf)
	buf.WriteString(level)
	buf.WriteByte(' ')
	buf.WriteString(msg)
	return buf.Bytes()
}

func main() {
	a := Format("INFO", "started")
	b := Format("WARN", "slow disk")
	fmt.Printf("%s\\n%s\\n", a, b)
}`,
      solution: `package main

import (
	"bytes"
	"fmt"
	"sync"
)

var bufPool = sync.Pool{
	New: func() any { return new(bytes.Buffer) },
}

// Format renders one log line, reusing buffers from bufPool.
// The returned slice must stay valid after later calls.
func Format(level, msg string) []byte {
	buf := bufPool.Get().(*bytes.Buffer)
	buf.Reset() // a pooled buffer may still hold an earlier line
	defer bufPool.Put(buf)
	buf.WriteString(level)
	buf.WriteByte(' ')
	buf.WriteString(msg)
	return bytes.Clone(buf.Bytes()) // don't hand out memory the pool will reuse
}

func main() {
	a := Format("INFO", "started")
	b := Format("WARN", "slow disk")
	fmt.Printf("%s\\n%s\\n", a, b)
}`,
      hints: [
        "What state is a buffer in when `Get` hands back one that someone else used?",
        "Call `buf.Reset()` right after `Get`.",
        "`buf.Bytes()` aliases the buffer's internal array. Return `bytes.Clone(buf.Bytes())` so the caller owns its own copy.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"runtime"
	"testing"
)

func TestFormat(t *testing.T) {
	defer runtime.GOMAXPROCS(runtime.GOMAXPROCS(1)) // keep pool reuse on one P
	a := Format("INFO", "started")
	if string(a) != "INFO started" {
		t.Fatalf("first line = %q, want %q", a, "INFO started")
	}
	b := Format("WARN", "slow disk")
	if string(b) != "WARN slow disk" {
		t.Fatalf("second line = %q, want %q (was the pooled buffer reset?)", b, "WARN slow disk")
	}
	c := Format("INFO", "stopped")
	if string(a) != "INFO started" || string(b) != "WARN slow disk" || string(c) != "INFO stopped" {
		t.Fatalf("earlier results changed after later calls: a=%q b=%q c=%q (do they share the pooled buffer's memory?)", a, b, c)
	}
}` },
      expectedOutputDescription: '`TestFormat` passes: three independent lines, none overwritten.',
    },
  ],
  summary: [
    'sync.Pool caches temporary objects per P; items may vanish at any time and survive at most one GC (victim cache).',
    'Reset pooled objects after Get, copy out results, and don\'t pool huge objects or real resources like connections.',
    'sync.Map fits grow-only caches and disjoint-key workloads; otherwise prefer a typed map with a mutex.',
    'unique.Make (Go 1.23) interns comparable values; handle comparison is cheap and equal values share one copy.',
  ],
  furtherReading: [
    { title: 'Package sync: Pool', url: 'https://pkg.go.dev/sync#Pool', kind: 'package' },
    { title: 'Package sync: Map', url: 'https://pkg.go.dev/sync#Map', kind: 'package' },
    { title: 'Package unique', url: 'https://pkg.go.dev/unique', kind: 'package' },
    { title: 'Go blog: New unique package', url: 'https://go.dev/blog/unique', kind: 'blog' },
  ],
  thinking: {
    model:
      'These are three specialists, each with one job: Pool recycles scratch memory that may vanish at any GC, sync.Map serves two specific access patterns, and unique turns equal values into one shared copy you compare by pointer. Before reaching for one, name the exact problem it solves and confirm a profile says you have it.',
    questions: [
      'Does an allocation profile show this object being created on a hot path?',
      'Is the object pure scratch, or a real resource (connection, file) that needs a lifecycle?',
      'Does anything keep a reference into the pooled object after Put?',
      'Is the map workload grow-only or disjoint-key? If not, why not a typed map with a mutex?',
      'Are there many repeated equal values (hostnames, label sets) that interning would shrink and make cheaper to compare?',
    ],
    approach: [
      'Profile allocations (or heap size, for interning) to confirm the problem before picking a tool.',
      'For a pool: Get, Reset, use, copy the result out, Put; drop oversized objects instead of returning them.',
      'For a concurrent map: start with a struct holding a sync.Mutex and a `map[K]V`, and move to sync.Map only for its two documented patterns.',
      'For interning: call unique.Make where values enter the program and pass handles inside it.',
      'Measure allocations, memory and latency again to confirm the change paid off.',
    ],
    rulesOfThumb: [
      'Reset right after Get, because whoever Put it back may have left it dirty.',
      'Never return a slice or pointer into a pooled buffer; copy out what you need.',
      'Cap the size of what you Put back so one huge request does not pin memory.',
      'A typed map behind a mutex is the default concurrent map; sync.Map gives up type safety and is slower for mixed workloads.',
    ],
    misconceptions: [
      {
        myth: 'sync.Pool works as a connection pool.',
        reality: 'Items can be dropped at any GC without notice, so a pool must never hold anything that needs closing.',
      },
      {
        myth: 'sync.Map is the thread-safe map to use everywhere.',
        reality: 'It is tuned for grow-only caches and disjoint keys; elsewhere a mutex-guarded map is simpler and often faster.',
      },
    ],
    models: ['measure-before-optimizing', 'one-owner-per-resource', 'name-the-tradeoff'],
  },
}
