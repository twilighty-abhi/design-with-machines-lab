import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l4a.ts'

const traceCode = `package main

import "fmt"

func sum(n int) int {
	if n == 0 {
		return 0
	}
	return n + sum(n-1)
}

func main() {
	done := make(chan int)
	go func() {
		done <- sum(3)
	}()
	fmt.Println(<-done)
}`

const G = 'goroutine 2: func1'

export const lesson: Lesson = {
  id: 'l4-goroutine-stacks',
  moduleId: 'l4-m04-goroutine-internals',
  title: 'Goroutine stacks and cost',
  minutes: 12,
  objectives: [
    'Explain why goroutines are cheap: small initial stacks and user-space creation',
    'Describe how the gc runtime grows a goroutine stack by copying it (and shrinks it during GC)',
    'Recognize the fatal "goroutine stack exceeds limit" error and why it cannot be recovered',
    'Explain why Go has no goroutine IDs and what to use instead',
  ],
  skills: ['concurrency', 'performance'],
  intro: md(
    "An OS thread gets a large, fixed-size stack up front. A goroutine starts with a stack of **a few kilobytes** that the runtime grows on demand. That single design choice is why a Go server can have a hundred thousand goroutines where the same program in threads would run out of memory.",
    "Creating a goroutine is also cheap in time: no system call, just allocating a small descriptor and stack in user space and putting it on a run queue. Exact figures vary by machine, but think of a goroutine as costing kilobytes and well under a microsecond to create, against megabytes of reserved address space and a kernel call for a thread.",
    "Everything in this lesson about sizes and growth is a **gc implementation detail**. The spec says nothing about stacks at all; it only promises that recursion and calls work. But knowing the model explains both why goroutines are cheap and why they are not free.",
  ),
  analogy: md(
    "A thread's stack is a warehouse you rent in full on day one, even if you only store one box. A goroutine's stack is a small storage unit; when it fills up, the company moves everything into a unit twice the size and updates every label that pointed into the old one. Moving is occasional, so the average cost stays small.",
  ),
  visual: {
    spec: {
      kind: 'exec',
      props: {
        title: 'The call stack of one new goroutine',
        code: traceCode,
        steps: [
          {
            line: 14,
            note: '`go func()` creates goroutine 2 with its **own** stack (in current gc, starting at 2 KiB, possibly more with adaptive sizing). Only goroutine 2\'s stack is drawn; `main` (goroutine 1) is parked on `<-done`.',
            frames: [{ func: G, vars: [] }],
          },
          {
            line: 9,
            note: 'Calling `sum(3)`. Every non-leaf function starts with a **prologue check**: is there room on this stack for my frame? Yes, so the frame is pushed.',
            frames: [{ func: G, vars: [] }, { func: 'sum(3)', vars: [{ name: 'n', type: 'int', value: '3', changed: true }] }],
          },
          {
            line: 9,
            note: '`sum(2)`: same check, another small frame.',
            frames: [
              { func: G, vars: [] },
              { func: 'sum(3)', vars: [{ name: 'n', type: 'int', value: '3' }] },
              { func: 'sum(2)', vars: [{ name: 'n', type: 'int', value: '2', changed: true }] },
            ],
          },
          {
            line: 9,
            note: '`sum(1)`.',
            frames: [
              { func: G, vars: [] },
              { func: 'sum(3)', vars: [{ name: 'n', type: 'int', value: '3' }] },
              { func: 'sum(2)', vars: [{ name: 'n', type: 'int', value: '2' }] },
              { func: 'sum(1)', vars: [{ name: 'n', type: 'int', value: '1', changed: true }] },
            ],
          },
          {
            line: 7,
            note: '`sum(0)` is the deepest point and returns 0. Four small frames fit easily in the initial stack. With `sum(100000)` they would not: at the call that runs out of room, the prologue check fails, `runtime.morestack` allocates a stack **twice** the size, copies every frame over, fixes up pointers into the stack, and the call proceeds as if nothing happened.',
            frames: [
              { func: G, vars: [] },
              { func: 'sum(3)', vars: [{ name: 'n', type: 'int', value: '3' }] },
              { func: 'sum(2)', vars: [{ name: 'n', type: 'int', value: '2' }] },
              { func: 'sum(1)', vars: [{ name: 'n', type: 'int', value: '1' }] },
              { func: 'sum(0)', vars: [{ name: 'n', type: 'int', value: '0', changed: true }] },
            ],
          },
          {
            line: 9,
            note: 'Frames pop as calls return: `sum(1)` returns 1 + 0 = 1, `sum(2)` returns 3...',
            frames: [
              { func: G, vars: [] },
              { func: 'sum(3)', vars: [{ name: 'n', type: 'int', value: '3' }] },
              { func: 'sum(2)', vars: [{ name: 'n', type: 'int', value: '2' }] },
            ],
          },
          {
            line: 15,
            note: '...and `sum(3)` returns 6, which the goroutine sends on `done`. Then its function returns and the goroutine ends; its stack goes back to the runtime\'s cache for reuse.',
            frames: [{ func: G, vars: [] }],
          },
          {
            line: 17,
            note: '`main` receives 6 and prints it.',
            frames: [{ func: 'main', vars: [] }],
            output: '6\n',
          },
        ],
      },
    },
    caption: md(
      "A trace of the new goroutine's own stack. Every goroutine has a separate stack, which is why two goroutines can each be deep in recursion independently. Stack sizes in the notes describe the current gc runtime and may change between versions.",
    ),
  },
  internals: md(
    "### gc implementation detail: small, growable stacks",
    "- **Initial size.** The minimum goroutine stack is 2 KiB (`stackMin = 2048` in `runtime/stack.go`). It was 8 KiB until Go 1.4 lowered it. Since **Go 1.19** the runtime may start new goroutines with a larger stack based on the average stack usage it observed during GC, to avoid repeated early growth.\n- **Growth by copying.** Since **Go 1.3**, stacks are contiguous: when a function's prologue finds too little room, the runtime allocates a stack twice as large, copies the old one and adjusts every pointer into it. This is why Go never lets you keep a pointer to a stack variable in a place the runtime can't see, and why escape analysis matters.\n- **Shrinking.** During garbage collection, a goroutine using less than a quarter of its stack may have it halved.\n- **Limit.** The maximum stack size is 1 GB on 64-bit systems (250 MB on 32-bit), adjustable with `runtime/debug.SetMaxStack`.",
    "### What happens at the limit",
    "Exceeding the maximum is a **fatal error**, not a panic, so `recover` cannot catch it. Recorded output with Go 1.27.5 for unbounded recursion, with the limit lowered to 1 MiB so it fails quickly (addresses trimmed):",
    fence(`runtime: goroutine stack exceeds 1048576-byte limit
runtime: sp=0x23dc20ce0398 stack=[0x23dc20ce0000, 0x23dc20de0000]
fatal error: stack overflow

runtime stack:
runtime.throw({0x4856fc?, 0x200000008?})
	.../src/runtime/panic.go:1245 +0x48
runtime.newstack()
	.../src/runtime/stack.go:1207 +0x5dd
runtime.morestack()
	.../src/runtime/asm_amd64.s:650 +0x7b`, 'text'),
    "### Where the rest of the cost goes",
    "Besides its stack, each goroutine has a runtime descriptor (the `g` struct, a few hundred bytes) and whatever its closure captures. A parked goroutine costs only memory, no CPU. Dead goroutine descriptors are reused, so steady churn does not grow memory.",
    "### No goroutine IDs, by design",
    "Goroutines have IDs internally (you see them in tracebacks), but the language exposes none. The Go FAQ explains why: IDs invite goroutine-local storage, which ties behavior to *which goroutine* runs the code and breaks when work moves to another goroutine. Pass what a function needs explicitly, for request-scoped values with a `context.Context`.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"runtime"
	"sync"
)

func depth(n int) int {
	if n == 0 {
		return 0
	}
	return 1 + depth(n-1)
}

func main() {
	const n = 10_000
	var before, after runtime.MemStats
	runtime.ReadMemStats(&before)

	release := make(chan struct{})
	var wg sync.WaitGroup
	for range n {
		wg.Go(func() {
			<-release // park until released
		})
	}
	runtime.ReadMemStats(&after)
	perG := (after.StackInuse - before.StackInuse) / n
	fmt.Println("goroutines alive >= 10000:", runtime.NumGoroutine() >= n)
	fmt.Println("stack bytes per goroutine <= 8 KiB:", perG <= 8<<10)

	close(release) // let them all finish
	wg.Wait()

	// One goroutine with a deep call chain: its stack grows as needed.
	var d int
	wg.Go(func() { d = depth(100_000) })
	wg.Wait()
	fmt.Println("recursion depth reached:", d)
}`,
    expectedOutput: `goroutines alive >= 10000: true
stack bytes per goroutine <= 8 KiB: true
recursion depth reached: 100000`,
  },
  walkthrough: [
    { lines: [17, 27], text: "Ten thousand goroutines, each parked on `<-release`. Creating them takes milliseconds. Each one's stack is allocated when the goroutine is created." },
    { lines: [28, 31], text: "`MemStats.StackInuse` shows how much memory stacks use. Divided by 10,000 it comes to about 2 KiB per goroutine on Go 1.27.5 (the program prints a comparison so the output stays stable). Ten thousand OS threads would reserve gigabytes of address space." },
    { lines: [33, 34], text: "Closing `release` wakes every parked goroutine; they return and `Wait` completes. Without this, all 10,000 would leak (module 10 covers broadcast with `close`)." },
    { lines: [9, 14], text: "`depth` recurses `n` levels deep. On a fixed 8 KiB stack this would overflow; on a goroutine stack it is fine." },
    { lines: [36, 40], text: "The goroutine starts small, and its stack is doubled and copied several times as `depth(100_000)` goes deeper. The program never notices." },
  ],
  mistakes: [
    {
      title: 'Treating goroutines as free and spawning without bound',
      wrong: `for _, url := range urls { // 2 million URLs
	go fetch(url) // 2 million goroutines, each holding buffers
}`,
      right: `sem := make(chan struct{}, 100) // at most 100 in flight
for _, url := range urls {
	sem <- struct{}{}
	wg.Go(func() {
		defer func() { <-sem }()
		fetch(url)
	})
}
wg.Wait()`,
      explanation: "A goroutine costs kilobytes; a million of them cost gigabytes, plus whatever each one allocates. Cheap is not free. Bound concurrency with a semaphore channel (module 8) or a worker pool, especially when each task holds memory or a connection.",
    },
    {
      title: 'Expecting recover to catch a stack overflow',
      wrong: `defer func() {
	if r := recover(); r != nil {
		log.Println("recovered:", r) // never runs for a stack overflow
	}
}()
walk(node) // unbounded recursion on a cyclic graph`,
      right: `visited := map[*Node]bool{}
walk(node, visited) // stop on cycles; or iterate with an explicit stack`,
      explanation: "Exceeding the maximum stack size is `fatal error: stack overflow`, which terminates the program without running deferred functions or `recover`. Bound your recursion (cycle detection, depth limits) or convert it to a loop with an explicit stack.",
    },
    {
      title: 'Parsing a goroutine ID out of runtime.Stack',
      wrong: `buf := make([]byte, 64)
buf = buf[:runtime.Stack(buf, false)]
// "goroutine 18 [running]:..." -> parse 18 and use it as a map key`,
      right: `func handle(ctx context.Context, req Request) {
	// pass request-scoped data explicitly via ctx or parameters
}`,
      explanation: "The ID in a traceback is a debugging aid, not an API. Keying state by goroutine breaks as soon as work moves to another goroutine (a pool, a callback) and leaks entries when goroutines exit. Pass data explicitly.",
    },
  ],
  bestPractices: [
    "Use goroutines freely for independent tasks, but bound the number in flight when tasks hold memory, files or connections.",
    "Make every goroutine you start reachable by a shutdown signal; parked goroutines cost memory until they exit.",
    "Bound recursion on untrusted or cyclic input; a stack overflow is fatal, not recoverable.",
    "Treat stack sizes and growth policy as gc implementation details that may change; measure with runtime.MemStats or profiles.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'In the current gc runtime, what happens when a goroutine\'s stack is too small for the next call?',
      options: [
        'The program crashes with a stack overflow',
        'The runtime allocates a larger stack (twice the size), copies the frames and adjusts pointers into it',
        'A new linked stack segment is added and never copied',
        'The call is moved to a new OS thread',
      ],
      answer: 1,
      explanation: "Since Go 1.3 stacks are contiguous and grow by copying into a stack twice as large. Overflow only happens when the configured maximum (1 GB on 64-bit) is exceeded.",
    },
    {
      kind: 'predict',
      prompt: 'A million nested calls inside one goroutine. What does this print?',
      code: `package main

import (
	"fmt"
	"sync"
)

func sum(n int) int {
	if n == 0 {
		return 0
	}
	return n + sum(n-1)
}

func main() {
	var wg sync.WaitGroup
	var total int
	wg.Go(func() { total = sum(1_000_000) })
	wg.Wait()
	fmt.Println(total)
}`,
      answer: '500000500000',
      explanation: "The goroutine's stack grows to tens of MB by repeated doubling, well under the 1 GB limit, so the recursion completes: 1,000,000 × 1,000,001 / 2 = 500000500000.",
    },
    {
      kind: 'mcq',
      prompt: 'Why does Go not expose goroutine IDs?',
      options: [
        'Goroutines have no internal identity at all',
        'To discourage goroutine-local storage, which ties behavior to which goroutine runs the code',
        'Because IDs would be too expensive to compute',
        'They are available as runtime.GoID()',
      ],
      answer: 1,
      explanation: "The FAQ's reasoning: code should not depend on the identity of the goroutine running it. Pass values explicitly or through a context. (There is no `runtime.GoID` function.)",
    },
    {
      kind: 'mcq',
      prompt: 'Which statement about a goroutine\'s initial stack is a **spec** guarantee?',
      options: [
        'It is 2 KiB',
        'It is 8 KiB',
        'It grows by doubling',
        'None of these; the spec does not mention stacks',
      ],
      answer: 3,
      explanation: "Stack size and growth are gc implementation details (2 KiB minimum, doubling, adaptive start since 1.19). The spec only defines what calls and recursion do.",
    },
  ],
  exercises: [
    {
      id: 'l4-goroutine-stacks-ex1',
      title: 'Spawn, count, release',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Implement `Spawn(n)`: start `n` goroutines that each park on a shared `release` channel, return how many **additional** goroutines were alive while they were parked (use `runtime.NumGoroutine()` before and after starting them), and make sure all of them have exited before `Spawn` returns.",
        "The test calls `Spawn(5000)` and then checks that the goroutine count drops back to where it started, so forgetting to release them fails.",
      ),
      starter: `package main

import (
	"fmt"
	"runtime"
	"sync"
)

// Spawn starts n parked goroutines, reports how many extra goroutines
// were alive, then releases them and waits for all to exit.
func Spawn(n int) int {
	base := runtime.NumGoroutine()
	release := make(chan struct{})
	var wg sync.WaitGroup
	// TODO: start n goroutines with wg.Go that each wait on <-release,
	// measure the extra goroutines, then close(release) and wg.Wait().
	_ = release
	_ = &wg
	return runtime.NumGoroutine() - base
}

func main() {
	fmt.Println(Spawn(1000))
}`,
      solution: `package main

import (
	"fmt"
	"runtime"
	"sync"
)

// Spawn starts n parked goroutines, reports how many extra goroutines
// were alive, then releases them and waits for all to exit.
func Spawn(n int) int {
	base := runtime.NumGoroutine()
	release := make(chan struct{})
	var wg sync.WaitGroup
	for range n {
		wg.Go(func() {
			<-release
		})
	}
	alive := runtime.NumGoroutine() - base
	close(release)
	wg.Wait()
	return alive
}

func main() {
	fmt.Println(Spawn(1000))
}`,
      hints: [
        "Loop `for range n { wg.Go(func() { <-release }) }`.",
        "Measure `runtime.NumGoroutine() - base` right after the loop, while every goroutine is still parked, and keep it in a variable.",
        "Then `close(release)` wakes them all; `wg.Wait()` makes sure they have finished before you return the saved count.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"runtime"
	"testing"
	"time"
)

func TestSpawn(t *testing.T) {
	base := runtime.NumGoroutine()
	if got := Spawn(5000); got != 5000 {
		t.Fatalf("Spawn(5000) = %d extra goroutines, want 5000", got)
	}
	deadline := time.Now().Add(2 * time.Second)
	for runtime.NumGoroutine() > base {
		if time.Now().After(deadline) {
			t.Fatalf("goroutines leaked: %d alive, started with %d", runtime.NumGoroutine(), base)
		}
		time.Sleep(time.Millisecond)
	}
	if got := Spawn(0); got != 0 {
		t.Fatalf("Spawn(0) = %d, want 0", got)
	}
}`,
      },
      expectedOutputDescription: '`TestSpawn` passes; `main` prints `1000`.',
    },
  ],
  summary: [
    'A goroutine starts with a small stack (2 KiB minimum in current gc; adaptive since Go 1.19) and costs no system call to create.',
    'Stacks grow by doubling and copying (contiguous stacks since Go 1.3) and may shrink during GC.',
    'Exceeding the maximum stack (1 GB on 64-bit) is a fatal error that recover cannot catch.',
    'Cheap is not free: parked goroutines hold memory until they exit, so bound and release them.',
    'Go deliberately has no goroutine IDs; pass data explicitly or via context.',
  ],
  furtherReading: [
    { title: 'Go FAQ: Why goroutines instead of threads?', url: 'https://go.dev/doc/faq#goroutines', kind: 'official' },
    { title: 'Go FAQ: Why is there no goroutine ID?', url: 'https://go.dev/doc/faq#no_goroutine_id', kind: 'official' },
    { title: 'Go 1.19 release notes (runtime: initial stack size)', url: 'https://go.dev/doc/go1.19', kind: 'official' },
    { title: 'runtime/debug.SetMaxStack', url: 'https://pkg.go.dev/runtime/debug#SetMaxStack', kind: 'package' },
  ],
  glossary: ['goroutine-stack', 'goroutine', 'escape-analysis', 'call-stack', 'stack-allocation'],
  thinking: {
    model: 'A goroutine is a small, movable stack plus a little bookkeeping: cheap to create, not free to keep. Its real cost is everything it holds on to (stack, referenced heap, sockets) for as long as it stays alive.',
    questions: [
      'How many of these goroutines can exist at once, and what bounds that number?',
      'What does each one keep alive while it waits (buffers, connections, large captured values)?',
      'Can input drive recursion deep enough to hit the maximum stack size?',
      'Does anything rely on goroutine identity, which Go deliberately hides?',
    ],
    approach: [
      'Estimate peak count times per-goroutine footprint (stack plus referenced heap), not just the starting stack size.',
      'Check that every goroutine has a clear exit, so the count falls back after a burst.',
      'Confirm under load with `runtime.NumGoroutine` or the goroutine profile.',
      'Replace any need for a goroutine ID with an explicit value: a worker index, a request ID, a context value.',
    ],
    rulesOfThumb: [
      'Thousands of goroutines are routine; millions can work but deserve a measured reason.',
      'One goroutine per external input with no cap is a latent outage; bound it.',
      'Stack overflow is fatal, not a panic; if input controls recursion depth, enforce your own limit.',
    ],
    misconceptions: [
      {
        myth: 'A goroutine costs a fixed couple of kilobytes.',
        reality: 'The small starting stack is a gc implementation detail; stacks grow by copying to whatever the code needs, and a blocked goroutine also pins every heap object it references.',
      },
      {
        myth: '`recover` can rescue runaway recursion.',
        reality: 'Exceeding the stack limit is a fatal runtime error; deferred calls and `recover` do not run.',
      },
    ],
    models: ['estimate-first', 'one-owner-per-resource'],
  },
}
