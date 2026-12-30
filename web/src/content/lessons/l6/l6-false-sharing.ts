import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l6a.ts'

const exampleCode = `package main

import (
	"fmt"
	"sync"
	"sync/atomic"
	"unsafe"
)

const cacheLine = 64 // bytes, typical for amd64

type Shared struct {
	a atomic.Int64
	b atomic.Int64
}

type Padded struct {
	a atomic.Int64
	_ [cacheLine - 8]byte // push b at least one full line away from a
	b atomic.Int64
}

func main() {
	var s Shared
	var p Padded
	fmt.Println("Shared: a at", unsafe.Offsetof(s.a), "b at", unsafe.Offsetof(s.b),
		"distance", unsafe.Offsetof(s.b)-unsafe.Offsetof(s.a))
	fmt.Println("Padded: a at", unsafe.Offsetof(p.a), "b at", unsafe.Offsetof(p.b),
		"distance", unsafe.Offsetof(p.b)-unsafe.Offsetof(p.a))
	fmt.Println("sizes:", unsafe.Sizeof(s), unsafe.Sizeof(p))

	// Two goroutines, each owning one counter: no data race either way;
	// only the speed differs (see the recorded benchmark).
	var wg sync.WaitGroup
	wg.Go(func() {
		for range 100_000 {
			p.a.Add(1)
		}
	})
	wg.Go(func() {
		for range 100_000 {
			p.b.Add(1)
		}
	})
	wg.Wait()
	fmt.Println("counts:", p.a.Load(), p.b.Load())
}`

export const lesson: Lesson = {
  id: 'l6-false-sharing',
  moduleId: 'l6-m07-struct-layout',
  title: 'Cache lines and false sharing',
  minutes: 12,
  objectives: [
    'Explain cache lines and why CPUs transfer memory in 64-byte units',
    'Recognize false sharing: independent variables written by different cores on the same cache line',
    'Fix it with padding or per-goroutine data, and verify with a benchmark',
    'Know when padding is wasted memory',
  ],
  skills: ['performance', 'concurrency'],
  intro: md(
    "CPUs don't read or write single bytes from main memory; they move whole **cache lines**, 64 bytes on typical amd64 processors. To keep caches coherent, a core that writes to a line must own it exclusively, which invalidates that line in every other core's cache.",
    "**False sharing** happens when two goroutines on different cores write to *different* variables that happen to sit on the *same* cache line. There's no data race and no logical sharing, yet the cores keep stealing the line from each other, and each write pays for a cross-core transfer. Two adjacent counters in a struct, or neighboring elements of a `[]int64` used as per-worker counters, are the classic cases.",
    "The fix is layout: put independently written hot variables at least a cache line apart, or better, keep per-goroutine data in per-goroutine variables and combine at the end.",
  ),
  analogy: md(
    "Two people editing different paragraphs of the same page of a shared notebook, with the rule that only the person holding the page may write. Each time one writes a word, they must grab the page from the other. Their edits don't conflict, but they spend most of their time passing the page back and forth. Give each their own page and both write at full speed.",
  ),
  visual: {
    spec: {
      kind: 'exec',
      props: {
        title: 'Two counters on one cache line vs two lines',
        code: exampleCode,
        steps: [
          {
            line: 12,
            note: '`Shared`: `a` at offset 0 and `b` at offset 8. Both lie inside one 64-byte line (or at worst straddle two, depending on where the object starts). Core 1 writes `a`, core 2 writes `b`: every write invalidates the other core\'s copy of the line.',
            frames: [{ func: 'Shared (16 bytes)', vars: [
              { name: 'a', type: 'atomic.Int64', value: 'offset 0 → line X (core 1 writes)', changed: true },
              { name: 'b', type: 'atomic.Int64', value: 'offset 8 → line X (core 2 writes)', changed: true },
            ] }],
          },
          {
            line: 17,
            note: '`Padded`: 56 bytes of padding put `b` 64 bytes after `a`. Two addresses 64 or more bytes apart can never share a 64-byte line, whatever the struct\'s start address.',
            frames: [{ func: 'Padded (72 bytes)', vars: [
              { name: 'a', type: 'atomic.Int64', value: 'offset 0 → line X (core 1 only)', changed: true },
              { name: '_', type: '[56]byte', value: 'padding, offsets 8–63', changed: true },
              { name: 'b', type: 'atomic.Int64', value: 'offset 64 → line X+1 (core 2 only)', changed: true },
            ] }],
          },
          {
            line: 46,
            note: 'Both versions compute the same counts; the padded one avoids the coherence traffic. The difference only shows up in timing (see the recorded benchmark in Internals).',
            frames: [{ func: 'main', vars: [] }],
            output: 'Shared: a at 0 b at 8 distance 8\nPadded: a at 0 b at 64 distance 64\nsizes: 16 72\ncounts: 100000 100000\n',
          },
        ],
      },
    },
    caption: md(
      "Offsets are real (amd64, Go 1.27.5). Which physical line a field lands on depends on the object's address, which the program doesn't control; the 64-byte *distance* is what guarantees separation.",
    ),
  },
  internals: md(
    "### Hardware, not Go",
    "Cache coherence protocols (MESI and variants) track ownership per cache line. Typical line sizes: 64 bytes on amd64; arm64 designs vary between 64 and 128 bytes. The Go runtime's internal padding constant (`internal/cpu.CacheLinePadSize`) is 64 on amd64 and 128 on arm64, and `sync.Pool` pads its per-P slots to a multiple of 128 bytes to be safe on both. None of this is specified by the language.",
    "### Recorded benchmark",
    "Two goroutines each increment their own `atomic.Int64` 10,000 times per iteration, with the counters adjacent (`Shared`) or 64 bytes apart (`Padded`). Recorded with `go test -bench . -count 3 -cpu 2,4` on linux/amd64 (AMD Ryzen 7 7735HS), Go 1.27.5, on a busy shared machine:",
    fence(`BenchmarkShared-2   	    8409	    186172 ns/op
BenchmarkShared-2   	    5384	    217912 ns/op
BenchmarkShared-2   	    3982	    266892 ns/op
BenchmarkShared-4   	    5853	    198509 ns/op
BenchmarkShared-4   	    7794	    205223 ns/op
BenchmarkShared-4   	    6782	    205441 ns/op
BenchmarkPadded-2   	   42062	     28737 ns/op
BenchmarkPadded-2   	   45248	     26973 ns/op
BenchmarkPadded-2   	   45548	     26559 ns/op
BenchmarkPadded-4   	   41726	     41381 ns/op
BenchmarkPadded-4   	   40107	     29300 ns/op
BenchmarkPadded-4   	   40624	     28586 ns/op`, 'text'),
    "Roughly 7× faster with padding, for identical work. Your numbers will differ by CPU and load; the direction won't.",
    "### In Go code",
    "- Padding: `_ [64 - 8]byte` between hot fields, or a `[64]byte`-sized wrapper per element. The standard library has no exported cache-line constant; `golang.org/x/sys/cpu` provides `cpu.CacheLinePad` (a struct sized to the platform's line).\n- Per-worker counters in a `[]int64` indexed by worker ID are the textbook false-sharing bug: elements 0–7 share a line. Pad each slot or, simpler, let each goroutine count in a local variable and add it to a shared total once at the end.\n- The Go runtime itself pads hot per-P and global structures internally, and `sync.Pool`'s per-P storage is padded for exactly this reason.",
    "### When not to pad",
    "Padding multiplies memory: a padded `atomic.Int64` is 64+ bytes instead of 8. It only helps for variables written very frequently by *different* cores at the same time. For read-mostly data, or data written by one goroutine, it's pure waste. Benchmark with `-cpu` set to more than one to see whether it matters.",
  ),
  deepDive: md(
    "### True sharing is worse, and different",
    "If many goroutines increment the *same* counter, padding can't help: they genuinely contend for one line. The fixes are structural: shard the counter (one per P or per worker, each padded), aggregate locally, or batch updates. A sharded counter trades memory and a slower read (summing shards) for fast writes.",
    "### Seeing it in profiles",
    "False sharing doesn't show up as a lock or a hot Go function: the CPU profile shows time in the atomic instruction or plain store itself, often far more than such a simple instruction should take. Hardware performance counters (`perf c2c` on Linux) can attribute cache-line contention directly; that's outside Go's tooling.",
  ),
  example: {
    runnable: true,
    code: exampleCode,
    expectedOutput: `Shared: a at 0 b at 8 distance 8
Padded: a at 0 b at 64 distance 64
sizes: 16 72
counts: 100000 100000`,
  },
  walkthrough: [
    { lines: [10, 10], text: "There is no portable cache-line constant in the standard library; 64 is right for typical amd64 CPUs. `golang.org/x/sys/cpu.CacheLinePad` adapts to the platform." },
    { lines: [12, 21], text: "`Shared` packs both counters into 16 bytes. `Padded` inserts 56 bytes so `b` starts 64 bytes after `a`: 72 bytes total, 4.5 times larger." },
    { lines: [24, 30], text: "`Offsetof` confirms the distances. The struct's start address isn't necessarily 64-byte aligned, which is why a full line of distance (not just \"different halves\") is required." },
    { lines: [32, 46], text: "Each goroutine updates only its own counter with atomics. The result is identical with either layout; only throughput differs, as the recorded benchmark shows." },
  ],
  mistakes: [
    {
      title: 'Per-worker counters in a plain slice',
      wrong: `counts := make([]int64, workers)
for w := range workers {
	wg.Go(func() {
		for _, x := range shard(w) {
			if match(x) {
				counts[w]++ // neighbors share cache lines
			}
		}
	})
}`,
      right: `counts := make([]int64, workers)
for w := range workers {
	wg.Go(func() {
		n := int64(0) // local, in a register or this goroutine's stack
		for _, x := range shard(w) {
			if match(x) {
				n++
			}
		}
		counts[w] = n // one write at the end
	})
}`,
      explanation: "Each element is race-free, but eight `int64`s fit in one 64-byte line, so workers constantly invalidate each other's caches. Accumulating locally removes the problem without any padding.",
    },
    {
      title: 'Padding everything "for performance"',
      wrong: `type Config struct {
	Name string
	_    [64]byte
	Port int
	_    [64]byte
	// ...
}`,
      right: `type Config struct {
	Name string
	Port int
}`,
      explanation: "Config is read-mostly; there's no write contention to avoid. The padding only bloats memory and spreads the struct over more cache lines, which makes reads slower.",
    },
    {
      title: 'Expecting padding to fix a contended single counter',
      wrong: `type Stats struct {
	_    [64]byte
	hits atomic.Int64 // all goroutines Add here
	_    [64]byte
}`,
      right: `// Shard: one padded counter per worker, summed on read,
// or count locally and add once per batch.`,
      explanation: "When every goroutine writes the same variable, that's true sharing. Padding separates different variables; it can't make one variable uncontended.",
    },
  ],
  bestPractices: [
    "Look for false sharing only in hot, concurrently written data; confirm with a multi-CPU benchmark (`-cpu 1,2,4`).",
    "Prefer goroutine-local accumulation over shared per-worker slots.",
    "When you must keep separate hot counters, place them at least 64 bytes apart (128 on arm64, to be safe), e.g. with `cpu.CacheLinePad`.",
    "Don't pad read-mostly or single-writer data.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'What is **false sharing**?',
      options: [
        'Two goroutines writing the same variable without synchronization',
        'Different cores writing different variables that lie on the same cache line, causing the line to bounce between caches',
        'A map shared between goroutines without a mutex',
        'Sharing a pointer to a stack variable with another goroutine',
      ],
      answer: 1,
      explanation: "There's no logical sharing (and no data race), but the hardware tracks ownership per line, so independent writes to one line serialize. The first option is a data race.",
    },
    {
      kind: 'predict',
      prompt: 'On amd64, what does this print?',
      code: `package main

import (
	"fmt"
	"unsafe"
)

type Slot struct {
	n int64
	_ [56]byte
}

func main() {
	var slots [4]Slot
	fmt.Println(unsafe.Sizeof(slots[0]), unsafe.Sizeof(slots))
	fmt.Println(uintptr(unsafe.Pointer(&slots[1])) - uintptr(unsafe.Pointer(&slots[0])))
}`,
      answer: '64 256\n64',
      explanation: "Each `Slot` is 8 + 56 = 64 bytes, so the array is 256 bytes and consecutive counters are exactly 64 bytes apart: no two of them can share a 64-byte cache line.",
    },
    {
      kind: 'mcq',
      prompt: 'Which situation benefits from padding two fields onto separate cache lines?',
      options: [
        'A config struct read by many goroutines and written once at startup',
        'Two counters each incremented millions of times per second by different goroutines in parallel',
        'A counter incremented only by one goroutine',
        'A struct that is only ever accessed while holding one mutex',
      ],
      answer: 1,
      explanation: "False sharing needs concurrent writes to different variables from different cores. Read-mostly data, single-writer data and data serialized by one lock don't have the problem.",
    },
  ],
  exercises: [
    {
      id: 'l6-false-sharing-ex1',
      title: 'Separate the hot counters',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "`Counters` holds `hits` and `misses`, updated in parallel by different goroutines. Add padding so that `misses` starts **at least 64 bytes after** `hits`, keeping both fields as `atomic.Int64` and keeping the methods working.",
        "The test checks the offsets with `unsafe.Offsetof` and the counts after concurrent updates.",
      ),
      starter: `package main

import (
	"fmt"
	"sync/atomic"
	"unsafe"
)

type Counters struct {
	hits   atomic.Int64
	misses atomic.Int64
}

func (c *Counters) Hit()  { c.hits.Add(1) }
func (c *Counters) Miss() { c.misses.Add(1) }

func main() {
	var c Counters
	fmt.Println(unsafe.Offsetof(c.misses) - unsafe.Offsetof(c.hits))
}`,
      solution: `package main

import (
	"fmt"
	"sync/atomic"
	"unsafe"
)

type Counters struct {
	hits   atomic.Int64
	_      [56]byte // keep misses on a different 64-byte cache line
	misses atomic.Int64
}

func (c *Counters) Hit()  { c.hits.Add(1) }
func (c *Counters) Miss() { c.misses.Add(1) }

func main() {
	var c Counters
	fmt.Println(unsafe.Offsetof(c.misses) - unsafe.Offsetof(c.hits))
}`,
      hints: [
        "A blank field `_ [N]byte` reserves space without a usable name.",
        "`hits` occupies 8 bytes, so 56 bytes of padding put `misses` at offset 64.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"sync"
	"testing"
	"unsafe"
)

func TestCountersLayout(t *testing.T) {
	var c Counters
	if d := unsafe.Offsetof(c.misses) - unsafe.Offsetof(c.hits); d < 64 {
		t.Fatalf("misses is %d bytes after hits, want at least 64", d)
	}
}

func TestCountersWork(t *testing.T) {
	var c Counters
	var wg sync.WaitGroup
	wg.Go(func() {
		for range 1000 {
			c.Hit()
		}
	})
	wg.Go(func() {
		for range 500 {
			c.Miss()
		}
	})
	wg.Wait()
	if c.hits.Load() != 1000 || c.misses.Load() != 500 {
		t.Fatalf("got hits=%d misses=%d, want 1000 and 500", c.hits.Load(), c.misses.Load())
	}
}`,
      },
      expectedOutputDescription: 'Both tests pass.',
    },
  ],
  summary: [
    'CPUs move memory in cache lines (64 bytes on typical amd64); a write needs exclusive ownership of the line.',
    'False sharing: different cores writing different variables on one line, forcing the line to bounce between cores.',
    'Fix with goroutine-local accumulation, or by placing hot variables at least a line apart (padding, cpu.CacheLinePad).',
    'Recorded: two adjacent atomic counters were about 7× slower than padded ones under parallel writes.',
    'Padding costs memory; use it only for hot, concurrently written data, and confirm with a benchmark.',
  ],
  furtherReading: [
    { title: 'golang.org/x/sys/cpu: CacheLinePad', url: 'https://pkg.go.dev/golang.org/x/sys/cpu#CacheLinePad', kind: 'package' },
    { title: 'Package sync/atomic', url: 'https://pkg.go.dev/sync/atomic', kind: 'package' },
    { title: 'testing: Benchmarks', url: 'https://pkg.go.dev/testing#hdr-Benchmarks', kind: 'package' },
  ],
  glossary: ['struct-padding', 'atomic', 'benchmark', 'false-sharing', 'lock-sharding'],
  thinking: {
    model: 'CPUs move memory between cores in whole cache lines, commonly 64 bytes. Two goroutines writing different variables that happen to share a line fight over that line as if they shared one variable, and the code never shows it.',
    questions: [
      'Which variables are written frequently, and by which goroutines on which cores?',
      'Do any of those independently written variables sit within the same cache line?',
      'Is the contention really on one shared variable (true sharing), which padding cannot fix?',
      'Does a benchmark with -cpu at several values show scaling stop as cores are added?',
    ],
    approach: [
      'Benchmark the hot path at increasing parallelism and look for poor or negative scaling.',
      'List the hot written fields and their offsets to see which share a line.',
      'Separate them: pad per-worker slots to a cache line, or give each worker its own local variable and merge at the end.',
      'Re-run the scaling benchmark and keep the padding only if it helps.',
    ],
    rulesOfThumb: [
      'False sharing needs frequent writes from several cores; read-only data shares lines happily.',
      'Accumulate in a local variable and publish once, which beats padding and needs no magic numbers.',
      'Padding costs memory per element; apply it to a handful of hot counters, not to every struct.',
      'Cache line size varies by CPU; treat 64 bytes as a common value, not a constant of nature.',
    ],
    misconceptions: [
      { myth: 'Padding a single heavily contended counter will speed it up.', reality: 'That is true sharing; only splitting the counter (sharding per worker) reduces the contention.' },
    ],
    models: ['first-principles-physics', 'find-the-bottleneck', 'measure-before-optimizing'],
  },
}
