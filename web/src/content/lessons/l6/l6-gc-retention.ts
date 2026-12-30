import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l6a.ts'

export const lesson: Lesson = {
  id: 'l6-gc-retention',
  moduleId: 'l6-m04-garbage-collection',
  title: 'Memory that never becomes garbage',
  minutes: 14,
  objectives: [
    'Explain why a "memory leak" in a garbage-collected language is always unintended reachability',
    'Recognize the classic retention patterns: subslices and substrings, popped pointers, maps that never shrink, unbounded caches, leaked goroutines',
    'Fix them with slices.Clone / strings.Clone, clearing references, rebuilding maps, bounded caches and cancellation',
  ],
  skills: ['performance', 'production'],
  intro: md(
    "A garbage collector frees what is unreachable. It can't free what is still reachable but no longer *useful*. In Go, every \"memory leak\" is that second case: some root still reaches data you've finished with, often through a reference you didn't know you were keeping.",
    "The usual suspects are few and recognizable: a tiny subslice keeping a huge backing array alive, a slice used as a queue that still references popped elements, a map that grew during a spike and never shrinks, a cache with no eviction, and goroutines blocked forever while holding references. Each has a simple fix once you see it.",
  ),
  analogy: md(
    "Keeping a single page of a 500-page book by leaving the whole book on your desk with a bookmark in it. The page is all you need, but the desk (heap) holds the whole book because your bookmark (the subslice) is *in* the book. Photocopy the page (`slices.Clone`) and the book can go back to the library.",
  ),
  visual: {
    spec: { kind: 'gc', props: { preset: 'slice-leak' } },
    caption: md(
      "A **conceptual model**: a small slice header that points into a large backing array keeps the whole array reachable, so marking colors it black and sweep can't free it. Cloning the few bytes you need into a new, small array removes the last reference to the big one.",
    ),
  },
  internals: md(
    "### Why subslices pin their arrays (spec + gc detail)",
    "A slice is (pointer, len, cap) into a backing array. The spec guarantees `s[i:j]` shares that array. The gc collector marks **whole objects**: any pointer into an object, even to its first byte, keeps the entire allocation alive. So `header := data[:9]` of an 8 MiB `data` keeps 8 MiB reachable for as long as `header` lives. Strings behave the same way: `s[:9]` of a huge string shares its bytes.",
    "Fixes: `slices.Clone(sub)` (Go 1.21), `bytes.Clone` (1.20), `strings.Clone` (1.20), or an explicit `append([]byte(nil), sub...)`. They copy the bytes into a new, right-sized allocation.",
    "### Popped pointers in a slice-based queue",
    fence(`queue = queue[1:] // the old queue[0] is still in the backing array`),
    "The element is no longer visible through `queue`, but it is still stored in the backing array, which is reachable. If elements are pointers (or contain pointers), what they point to stays alive until the slot is overwritten. Clear the slot first: `queue[0] = nil` (or the zero value), then reslice. Since Go 1.22, `slices.Delete`, `slices.Compact` and friends zero the vacated tail elements for you.",
    "### Maps don't shrink (gc implementation detail)",
    "Deleting keys frees the *values* they referenced, but not the map's own table: a map that once held 10 million entries keeps its large table even after you delete them all. (In Go 1.27's Swiss-table implementation there is still no shrinking; the source even carries a `TODO: shrink directory?`.) If a map's size spikes and then drops for good, copy the survivors into a new map, or `clear` it and let it be replaced.",
    "### Unbounded caches and global registries",
    "A package-level `map[string]*Result` that only ever gets inserts is a root that grows forever. Give caches a size bound or TTL, and remove entries from registries when their owners are done (for example in a `Close` method).",
    "### Leaked goroutines",
    "A goroutine blocked forever (on a channel nobody will send to, a mutex nobody unlocks) is never collected, and its stack is a root: everything it references stays alive. Go 1.27 makes the **`goroutineleak` profile** generally available (`runtime/pprof`, and `/debug/pprof/goroutineleak` via `net/http/pprof`). It uses the GC itself: a goroutine blocked on a primitive that no runnable goroutine can reach can never wake up. The profiling module covers it.",
    "### No longer a leak: unstopped timers",
    "Since Go 1.23 the GC can reclaim `time.Timer` and `time.Ticker` values that are unreferenced, even if never stopped. Old advice about leaking tickers referred to earlier releases. (`Stop` is still how you stop ticks.)",
  ),
  deepDive: md(
    "### Finding retention",
    "A heap profile's **inuse_space** view shows where retained memory was *allocated*, which for the subslice case points at the code that created the big array, not at the code that keeps the small slice. Combine it with reasoning about who holds the references, or take two heap profiles over time and compare them with `-base` to see what grows (profiling module).",
    "### Weak references",
    "Sometimes you want a cache that doesn't keep its entries alive. Go 1.24 added the `weak` package and `runtime.AddCleanup` for exactly this; see the next module's lesson on cleanups and weak pointers.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"bytes"
	"fmt"
	"runtime"
	"slices"
)

var kept [][]byte // headers we keep around

func liveMiB() uint64 {
	runtime.GC()
	var m runtime.MemStats
	runtime.ReadMemStats(&m)
	return m.HeapAlloc >> 20
}

// loadFile simulates reading a large file.
func loadFile() []byte {
	data := bytes.Repeat([]byte("x"), 8<<20) // 8 MiB
	copy(data, "HEADER:v1\\n")
	return data
}

func header(data []byte) []byte {
	return data[:bytes.IndexByte(data, '\\n')]
}

func main() {
	base := liveMiB()

	// Leak: a 9-byte subslice pins the whole 8 MiB array.
	for range 4 {
		kept = append(kept, header(loadFile()))
	}
	fmt.Printf("%q len=%d cap=%d\\n", kept[0], len(kept[0]), cap(kept[0]))
	fmt.Println("32 MiB retained:", liveMiB()-base >= 32)

	// Fix: copy the small part; the big array becomes garbage.
	kept = nil
	for range 4 {
		kept = append(kept, slices.Clone(header(loadFile())))
	}
	fmt.Printf("%q len=%d cap=%d\\n", kept[0], len(kept[0]), cap(kept[0]))
	fmt.Println("under 1 MiB retained:", liveMiB()-base < 1)
}`,
    expectedOutput: `"HEADER:v1" len=9 cap=8388608
32 MiB retained: true
"HEADER:v1" len=9 cap=16
under 1 MiB retained: true`,
  },
  walkthrough: [
    { lines: [19, 28], text: "`loadFile` returns an 8 MiB slice; `header` returns the bytes up to the first newline as a **subslice**, sharing the big array." },
    { lines: [33, 38], text: "The kept header has `len=9` but `cap=8388608`: the capacity gives the game away. After a full GC, four headers keep 32 MiB alive." },
    { lines: [40, 46], text: "With `slices.Clone`, each header is a fresh 9-byte allocation (cap 16: the allocator rounds up to its 16-byte size class). Nothing references the 8 MiB arrays any more, and the GC frees them." },
  ],
  mistakes: [
    {
      title: 'Keeping a substring of a huge string',
      wrong: `func firstWord(doc string) string {
	i := strings.IndexByte(doc, ' ')
	return doc[:i] // shares doc's bytes
}

index[id] = firstWord(hugeDocument)`,
      right: `func firstWord(doc string) string {
	i := strings.IndexByte(doc, ' ')
	return strings.Clone(doc[:i])
}`,
      explanation: "Substrings share memory just like subslices. A long-lived map of small substrings can retain every document they came from. `strings.Clone` (Go 1.20) copies only the bytes you keep.",
    },
    {
      title: 'Popping from a slice of pointers without clearing',
      wrong: `func (q *Queue) Pop() *Job {
	j := q.items[0]
	q.items = q.items[1:]
	return j
}`,
      right: `func (q *Queue) Pop() *Job {
	j := q.items[0]
	q.items[0] = nil // drop the backing array's reference
	q.items = q.items[1:]
	return j
}`,
      explanation: "The popped `*Job` is still stored in the backing array until that slot is overwritten or the array is reallocated, so the job (and everything it references) stays reachable long after it's done.",
    },
    {
      title: 'A process-wide cache with no bound',
      wrong: `var cache = map[string][]byte{}

func get(key string) []byte {
	if v, ok := cache[key]; ok {
		return v
	}
	v := load(key)
	cache[key] = v // grows forever, and maps never shrink
	return v
}`,
      right: `// Bound it: an LRU with a max size or TTL, guarded by a mutex,
// or weak references (Go 1.24 weak package) when appropriate.`,
      explanation: "A global map is a root; everything in it is live forever. With unique keys (user IDs, URLs), memory grows with traffic until the process is killed.",
    },
  ],
  bestPractices: [
    "When keeping a small piece of a large slice or string long-term, clone it.",
    "Zero slots before reslicing a slice of pointers, or use `slices.Delete`, which zeroes the tail since Go 1.22.",
    "Bound every cache; give registries an explicit removal path.",
    "Rebuild maps after a one-off spike instead of expecting them to shrink.",
    "Make every goroutine's exit path explicit (context cancellation, closing channels), and check the goroutineleak profile.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: '`id := line[:16]` where `line` is a 1 MiB `[]byte`, and `id` is stored in a long-lived map. How much memory does each map entry keep alive?',
      options: ['16 bytes', '16 bytes rounded up to a size class', 'About 1 MiB: the whole backing array', 'Nothing; the GC copies the 16 bytes'],
      answer: 2,
      explanation: "A slice points into its backing array, and the GC keeps whole objects alive. Use `slices.Clone(line[:16])` to keep just the bytes you need.",
    },
    {
      kind: 'predict',
      prompt: 'What does this print?',
      code: `package main

import (
	"fmt"
	"slices"
)

func main() {
	big := make([]byte, 1<<20)
	a := big[:10]
	b := slices.Clone(big[:10])
	fmt.Println(len(a), cap(a) == len(big), len(b), cap(b) < 64)
}`,
      answer: '10 true 10 true',
      explanation: "`a` shares `big`'s array, so its capacity is the full 1 MiB. `b` is a fresh small allocation (its capacity is rounded up to a small size class, 16).",
    },
    {
      kind: 'findbug',
      prompt: 'This service\'s memory grows steadily even though each request\'s data is "done" after processing. Click the line that keeps old requests reachable.',
      code: `package main

type Request struct {
	Body []byte
}

var pending []*Request

func enqueue(r *Request) {
	pending = append(pending, r)
}

func next() *Request {
	r := pending[0]
	pending = pending[1:]
	return r
}

func main() {
	enqueue(&Request{Body: make([]byte, 1<<20)})
	_ = next()
}`,
      bugLines: [15],
      explanation: "Reslicing hides the element but leaves the pointer in the backing array. Set `pending[0] = nil` before `pending = pending[1:]`. (Because `append` eventually reallocates, the leak is bounded per array, but under a steady queue it keeps many finished requests alive.)",
    },
  ],
  exercises: [
    {
      id: 'l6-gc-retention-ex1',
      title: 'Stop pinning the input',
      kind: 'debug',
      difficulty: 'easy',
      prompt: md(
        "`FirstLine` returns the first line of a (possibly huge) input without the newline. Callers keep the result for a long time, and the input is often megabytes, so returning a subslice pins the entire input.",
        "Fix `FirstLine` so its result **doesn't share** the input's backing array. The test checks the content, that modifying the input doesn't change the result, and that the result's capacity is small.",
      ),
      starter: `package main

import (
	"bytes"
	"fmt"
)

// FirstLine returns the bytes before the first '\\n' (or all of data).
func FirstLine(data []byte) []byte {
	if i := bytes.IndexByte(data, '\\n'); i >= 0 {
		return data[:i]
	}
	return data
}

func main() {
	big := append([]byte("title\\n"), make([]byte, 1<<20)...)
	line := FirstLine(big)
	fmt.Println(string(line), cap(line) < 1024)
}`,
      solution: `package main

import (
	"bytes"
	"fmt"
	"slices"
)

// FirstLine returns the bytes before the first '\\n' (or all of data).
func FirstLine(data []byte) []byte {
	if i := bytes.IndexByte(data, '\\n'); i >= 0 {
		data = data[:i]
	}
	return slices.Clone(data)
}

func main() {
	big := append([]byte("title\\n"), make([]byte, 1<<20)...)
	line := FirstLine(big)
	fmt.Println(string(line), cap(line) < 1024)
}`,
      hints: [
        "The result must be a *new* allocation holding just the line's bytes.",
        "`slices.Clone(s)` or `bytes.Clone(s)` copies a slice into a right-sized array.",
        "Clone in both branches: the no-newline case also returns a slice of the input.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import "testing"

func TestFirstLine(t *testing.T) {
	big := append([]byte("title\\n"), make([]byte, 1<<20)...)
	line := FirstLine(big)
	if string(line) != "title" {
		t.Fatalf("FirstLine = %q, want %q", line, "title")
	}
	if cap(line) >= 1024 {
		t.Fatalf("cap(result) = %d: the result still pins the 1 MiB input", cap(line))
	}
	big[0] = 'X'
	if string(line) != "title" {
		t.Fatal("result shares memory with the input")
	}
	small := []byte("no newline here")
	got := FirstLine(small)
	if string(got) != "no newline here" {
		t.Fatalf("FirstLine without newline = %q", got)
	}
	small[0] = 'X'
	if got[0] == 'X' {
		t.Fatal("result without newline shares memory with the input")
	}
}`,
      },
      expectedOutputDescription: '`TestFirstLine` passes.',
    },
  ],
  summary: [
    'GC leaks are unintended reachability: something still references data you no longer need.',
    'Subslices and substrings pin their whole backing array; clone what you keep.',
    'Clear popped pointer slots; slices.Delete zeroes the tail since Go 1.22.',
    'Maps don\'t shrink; caches and registries need bounds and removal.',
    'Blocked goroutines keep their stacks\' references alive; Go 1.27\'s goroutineleak profile finds many of them.',
  ],
  furtherReading: [
    { title: 'Go Slices: usage and internals (gotcha section)', url: 'https://go.dev/blog/slices-intro', kind: 'blog' },
    { title: 'slices.Clone', url: 'https://pkg.go.dev/slices#Clone', kind: 'package' },
    { title: 'strings.Clone', url: 'https://pkg.go.dev/strings#Clone', kind: 'package' },
    { title: 'Go 1.27 release notes', url: 'https://go.dev/doc/go1.27', kind: 'official' },
  ],
  glossary: ['backing-array', 'goroutine-leak', 'garbage-collector', 'heap-profile', 'runtime-cleanup', 'slice'],
  thinking: {
    model: 'In a garbage-collected program a leak is just memory you forgot you are still pointing at. Find the path from a root to the memory and cut it; the collector does the rest.',
    questions: [
      'Is the memory still reachable, and from which root (a global, a long-lived struct, a goroutine)?',
      'Is a small value (substring, subslice) pinning a huge backing array?',
      'Does this map, cache or slice ever shrink, or only grow?',
      'Are goroutines blocked forever, holding their stacks and everything they reference?',
    ],
    approach: [
      'Confirm growth with in-use heap metrics over time, not a single snapshot.',
      'Take two heap profiles (inuse_space) some time apart and diff them with -base to see what grew.',
      'Check the goroutine count and profile for goroutines piling up on the same line.',
      'Cut the path: clone small slices of big buffers, nil out popped pointers, bound caches, rebuild maps that shrank, cancel goroutines.',
    ],
    rulesOfThumb: [
      'Anything stored in a long-lived structure needs a removal rule as well as an insertion rule.',
      'A rising goroutine count is a leak until proven otherwise.',
      'A map does not release its buckets when you delete keys; rebuild it if it shrank a lot.',
      'Clone when you keep a small piece of a big input for a long time; do not clone everywhere.',
    ],
    misconceptions: [
      { myth: 'Go has a GC, so it cannot leak memory.', reality: 'It frees only unreachable memory; anything you keep a path to, by design or by accident, stays forever.' },
    ],
    models: ['where-is-the-state', 'one-owner-per-resource'],
  },
}
