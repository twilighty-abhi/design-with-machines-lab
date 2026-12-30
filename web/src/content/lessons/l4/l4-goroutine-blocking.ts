import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l4a.ts'

export const lesson: Lesson = {
  id: 'l4-goroutine-blocking',
  moduleId: 'l4-m04-goroutine-internals',
  title: 'What happens when a goroutine blocks',
  minutes: 14,
  objectives: [
    'Explain parking: a goroutine blocked on a channel, lock, timer or WaitGroup releases its thread',
    'Explain how the network poller lets blocking-style network code run on a few threads',
    'Explain what happens to the thread and the P during a blocking system call or cgo call',
    'Read goroutine wait states such as [chan receive] and [sync.Mutex.Lock] in a goroutine dump',
  ],
  skills: ['concurrency', 'performance'],
  intro: md(
    "Go code looks blocking: `v := <-ch`, `mu.Lock()`, `conn.Read(buf)`, `time.Sleep(d)`. In a thread-per-task world each of those would freeze an OS thread. In Go, a blocked goroutine is **parked**: the runtime takes it off its thread, remembers what it is waiting for, and runs some other goroutine on that thread. When the event happens, the goroutine is made runnable again.",
    "That is how Go gets event-loop efficiency with straight-line code. You write one goroutine per connection doing simple blocking reads; underneath, a handful of threads and the OS's readiness API (epoll, kqueue, IOCP) do the work of an async server.",
    "There is one case where a thread really does block: a system call the runtime can't turn into a readiness event (most file I/O, cgo calls). Then the runtime hands the goroutine's scheduling slot to another thread so the rest of the program keeps going.",
  ),
  analogy: md(
    "A restaurant with three waiters and fifty tables. When a table is still reading the menu, the waiter does not stand there waiting; they note \"table 7: waiting to order\" and go serve someone else. A host (the network poller) watches the room and tells a free waiter when table 7 raises a hand. Only when a waiter has to personally drive to the supplier (a blocking syscall) are they truly gone, so the manager calls in another waiter to cover their tables.",
  ),
  visual: {
    spec: { kind: 'concurrency', props: { scenario: 'unbuffered' } },
    caption: md(
      "**Conceptual simulation.** Watch G2's lane when it reaches `ch <- 42` before `main` is ready: it changes to *blocked* and stops using any CPU. In the real runtime that goroutine is parked and its thread runs other goroutines. When `main` reaches `<-ch`, the runtime makes G2 runnable again and both continue.",
    ),
  },
  moreVisuals: [
    {
      spec: { kind: 'concurrency', props: { scenario: 'scheduler', workers: 2 } },
      caption: md(
        "**Conceptual simulation** of the G-M-P scheduler (module 5). Look for goroutines that leave the *running* slot to wait and later come back through a run queue, and for an M that goes off to a system call while its P is handed to another M.",
      ),
    },
  ],
  internals: md(
    "### Spec guarantees",
    "The spec defines *when* operations block: a send on a full or unbuffered channel without a ready receiver, a receive with nothing to receive, a `select` with no ready case and no `default`, and so on. It says nothing about threads. Everything below is the **gc implementation**.",
    "### Parking (channels, locks, timers, WaitGroup)",
    "When a goroutine must wait, the runtime records it on the object's wait queue (a channel's queue of senders or receivers, a mutex's semaphore, a timer), marks it *waiting* with a reason, and calls into the scheduler, which picks another runnable goroutine for the same thread. The parked goroutine uses no CPU. When another goroutine sends, unlocks or the timer fires, the runtime moves the waiter back to a run queue.",
    "### The network poller",
    "Sockets created by package `net` are put in non-blocking mode and registered with the OS readiness API (epoll on Linux, kqueue on BSD/macOS, IOCP on Windows). A `conn.Read` with no data available parks the goroutine with reason `IO wait`. The scheduler regularly asks the poller which descriptors became ready and makes those goroutines runnable. Result: ten thousand idle connections are ten thousand parked goroutines and zero blocked threads.",
    fence(`// One goroutine per connection, plain blocking calls.
// Underneath: non-blocking sockets + epoll/kqueue.
for {
	conn, err := ln.Accept() // parks until a connection arrives
	if err != nil {
		return err
	}
	go func() {
		defer conn.Close()
		io.Copy(conn, conn) // each Read parks while no data is available
	}()
}`),
    "### Blocking system calls and cgo",
    "Regular file reads, many other syscalls, and cgo calls block the OS thread itself. Before entering such a call the goroutine's thread (M) gives up a claim on its processor (P). If the call takes longer than a short moment (the runtime's background monitor checks every 20 µs or more), the P is handed to another thread, starting a new one if necessary, so other goroutines keep running. When the call returns, the thread tries to get a P back; if none is free, the goroutine goes to a run queue.",
    "That is why a Go program doing lots of slow blocking syscalls can have many more threads than GOMAXPROCS. The default cap is 10,000 threads (`runtime/debug.SetMaxThreads`); exceeding it is fatal: `runtime: program exceeds 10000-thread limit`.",
  ),
  deepDive: md(
    "### Reading wait states in a goroutine dump",
    "A full goroutine dump (`runtime.Stack(buf, true)`, a crash, `SIGQUIT`, or the `goroutine` pprof profile) prints each goroutine's state in brackets. Recorded with Go 1.27.5 for a program with goroutines blocked in different ways:",
    fence(`goroutine 1 [running]:
goroutine 9 [chan receive]:
goroutine 10 [sync.Mutex.Lock]:
goroutine 11 [sync.Mutex.Lock]:
goroutine 12 [sleep]:
goroutine 14 [sync.WaitGroup.Wait]:
goroutine 15 [select (no cases)]:`, 'text'),
    "Other common states: `chan send`, `select`, `IO wait` (network poller), `syscall`, `runnable`. A goroutine that has been waiting a long time also shows the duration, for example `[chan receive, 12 minutes]`, which is a strong hint of a leak.",
    "### The goroutine leak profile (Go 1.27)",
    "Go 1.27 made the `goroutineleak` profile generally available (in `runtime/pprof` and at `/debug/pprof/goroutineleak`). It uses the garbage collector to find goroutines blocked on a channel or lock that no runnable goroutine can ever reach, which means they can never wake up.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"runtime"
	"strings"
	"sync"
	"time"
)

// waitStates counts goroutines per state, read from a full goroutine dump.
func waitStates() map[string]int {
	buf := make([]byte, 1<<20)
	buf = buf[:runtime.Stack(buf, true)]
	counts := map[string]int{}
	for _, line := range strings.Split(string(buf), "\\n") {
		if !strings.HasPrefix(line, "goroutine ") {
			continue
		}
		state := line[strings.Index(line, "[")+1 : strings.Index(line, "]")]
		state, _, _ = strings.Cut(state, ",") // drop ", 2 minutes"
		counts[state]++
	}
	return counts
}

func main() {
	ch := make(chan int)
	var mu sync.Mutex
	mu.Lock()

	var wg sync.WaitGroup
	for range 3 {
		wg.Go(func() { <-ch }) // parks: chan receive
	}
	for range 2 {
		wg.Go(func() { mu.Lock(); mu.Unlock() }) // parks: sync.Mutex.Lock
	}

	// Give them a moment to reach their blocking points.
	deadline := time.Now().Add(2 * time.Second)
	s := waitStates()
	for (s["chan receive"] < 3 || s["sync.Mutex.Lock"] < 2) && time.Now().Before(deadline) {
		time.Sleep(time.Millisecond)
		s = waitStates()
	}
	fmt.Println("running:        ", s["running"])
	fmt.Println("chan receive:   ", s["chan receive"])
	fmt.Println("sync.Mutex.Lock:", s["sync.Mutex.Lock"])

	close(ch)   // wakes all three receivers
	mu.Unlock() // lets the lock waiters through, one at a time
	wg.Wait()
	fmt.Println("all five woke up and finished")
}`,
    expectedOutput: `running:         1
chan receive:    3
sync.Mutex.Lock: 2
all five woke up and finished`,
  },
  walkthrough: [
    { lines: [11, 25], text: "`runtime.Stack(buf, true)` writes a dump of every goroutine; each one starts with a header like `goroutine 9 [chan receive]:`. The helper counts the states in brackets. This is a debugging technique, fine for a demo, not something production logic should depend on." },
    { lines: [27, 38], text: "Three goroutines block receiving from a channel nobody sends on, two block on a mutex `main` already holds. None of them occupies a thread while waiting." },
    { lines: [40, 46], text: "Goroutines start asynchronously, so `main` polls until all five have parked (with a deadline so it can never hang)." },
    { lines: [47, 49], text: "Only `main` is running. Five goroutines are parked, each recorded with the reason it is waiting." },
    { lines: [51, 54], text: "`close(ch)` makes every receiver runnable at once; `mu.Unlock()` hands the lock to one waiter, which unlocks for the next. `wg.Wait()` returns once all five have finished." },
  ],
  mistakes: [
    {
      title: 'Building an async callback layer to avoid "blocking"',
      wrong: `// Callback-style I/O to "not block a thread"
readAsync(conn, func(data []byte, err error) {
	parseAsync(data, func(msg Msg, err error) { /* ... */ })
})`,
      right: `go func() {
	data, err := read(conn) // parks the goroutine, not a thread
	if err != nil {
		return
	}
	msg := parse(data)
	handle(msg)
}()`,
      explanation: "In Go, blocking a goroutine is cheap: it is parked and its thread runs other work. Plain sequential code in its own goroutine is the idiom; callback chains add complexity without saving threads.",
    },
    {
      title: 'Thousands of goroutines doing slow blocking syscalls or cgo calls',
      explanation: "Unlike channel waits and network I/O, a blocking syscall or cgo call holds a real OS thread. With thousands in flight the runtime creates thousands of threads, and past 10,000 the program dies with `runtime: program exceeds 10000-thread limit`. Bound concurrency for file I/O and cgo with a semaphore or worker pool.",
    },
    {
      title: 'Spinning instead of blocking',
      wrong: `for !ready.Load() {
	// busy-wait: burns a whole CPU until ready flips
}`,
      right: `<-readyCh // parks until another goroutine closes or sends on readyCh`,
      explanation: "A busy loop never parks, so it keeps a P and a CPU core busy doing nothing. Wait on a channel, a `sync.Cond` or a WaitGroup, which park the goroutine until the event happens.",
    },
  ],
  bestPractices: [
    "Write straightforward blocking code in its own goroutine; the runtime turns it into parking and readiness events.",
    "Bound concurrency around blocking syscalls and cgo calls, which tie up real OS threads.",
    "Never busy-wait; block on a channel or a sync primitive.",
    "When a program hangs, take a goroutine dump and read the wait states; long-waiting goroutines point at leaks.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'A goroutine executes `v := <-ch` and nothing has been sent yet. In the gc runtime, what happens to the OS thread it was running on?',
      options: [
        'The thread blocks in the kernel until a value arrives',
        'The goroutine is parked on the channel\'s wait queue and the thread runs another goroutine',
        'The runtime spins the thread until the value arrives',
        'The program panics',
      ],
      answer: 1,
      explanation: "Channel waits are handled entirely by the runtime: the goroutine is parked and the thread (with its P) picks the next runnable goroutine.",
    },
    {
      kind: 'mcq',
      prompt: 'Why can a Go server keep 50,000 idle TCP connections, one goroutine each, on a few OS threads?',
      options: [
        'Go uses one thread per connection but threads are cheap on Linux',
        'Sockets are non-blocking and registered with the network poller; goroutines waiting for data are parked until the poller reports them ready',
        'The goroutines busy-poll their sockets',
        'Idle connections are closed automatically',
      ],
      answer: 1,
      explanation: "The netpoller (epoll/kqueue/IOCP) watches all the sockets. A Read with no data parks the goroutine with state `IO wait`; readiness makes it runnable again.",
    },
    {
      kind: 'mcq',
      prompt: 'A goroutine is stuck in a slow blocking `read` system call on a file. What does the runtime do so other goroutines keep running?',
      options: [
        'Nothing: the whole program waits',
        'It preempts the system call',
        'It hands that thread\'s P to another OS thread (creating one if needed)',
        'It converts the file read to a network poll',
      ],
      answer: 2,
      explanation: "The thread is really blocked in the kernel, so the runtime detaches the P from it and gives it to another M. That is why syscall-heavy programs can have more threads than GOMAXPROCS.",
    },
    {
      kind: 'predict',
      prompt: 'Closing a channel wakes every goroutine parked on it. What does this print?',
      code: `package main

import (
	"fmt"
	"sync"
)

func main() {
	start := make(chan struct{})
	results := make([]int, 4)
	var wg sync.WaitGroup
	for i := range 4 {
		wg.Go(func() {
			<-start // all four park here
			results[i] = i * i
		})
	}
	close(start)
	wg.Wait()
	fmt.Println(results)
}`,
      answer: '[0 1 4 9]',
      explanation: "All four goroutines park on `<-start`. `close(start)` makes every one of them runnable; each writes its own slot, and `Wait` makes the writes visible to `main`.",
    },
  ],
  exercises: [
    {
      id: 'l4-goroutine-blocking-ex1',
      title: 'A gate that parks goroutines',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement a `Gate`. `Wait()` must **park** the calling goroutine until the gate is opened (no busy-waiting). `Open()` releases every goroutine currently waiting, and any later `Wait()` returns immediately. `Open()` must be safe to call more than once.",
        "The struct already has a channel and a `sync.Once`. Closing a channel wakes every goroutine blocked receiving from it, and a receive from a closed channel never blocks; `sync.Once` makes sure the close happens only once (closing a channel twice panics).",
      ),
      starter: `package main

import (
	"fmt"
	"sync"
)

type Gate struct {
	ch   chan struct{}
	once sync.Once
}

func NewGate() *Gate {
	return &Gate{ch: make(chan struct{})}
}

// Wait parks the caller until the gate is opened.
func (g *Gate) Wait() {
	// TODO
}

// Open releases all current and future waiters. Safe to call repeatedly.
func (g *Gate) Open() {
	// TODO
}

func main() {
	g := NewGate()
	var wg sync.WaitGroup
	results := make([]string, 3)
	for i := range 3 {
		wg.Go(func() {
			g.Wait()
			results[i] = fmt.Sprint("runner ", i)
		})
	}
	g.Open()
	g.Open()
	wg.Wait()
	fmt.Println(results)
}`,
      solution: `package main

import (
	"fmt"
	"sync"
)

type Gate struct {
	ch   chan struct{}
	once sync.Once
}

func NewGate() *Gate {
	return &Gate{ch: make(chan struct{})}
}

// Wait parks the caller until the gate is opened.
func (g *Gate) Wait() {
	<-g.ch
}

// Open releases all current and future waiters. Safe to call repeatedly.
func (g *Gate) Open() {
	g.once.Do(func() { close(g.ch) })
}

func main() {
	g := NewGate()
	var wg sync.WaitGroup
	results := make([]string, 3)
	for i := range 3 {
		wg.Go(func() {
			g.Wait()
			results[i] = fmt.Sprint("runner ", i)
		})
	}
	g.Open()
	g.Open()
	wg.Wait()
	fmt.Println(results)
}`,
      hints: [
        "`Wait` is a single receive: `<-g.ch` parks until the channel is closed.",
        "`Open` closes the channel, which wakes every parked receiver at once.",
        "Wrap the close in `g.once.Do(func() { close(g.ch) })` so a second `Open` does not panic.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

func TestGate(t *testing.T) {
	g := NewGate()
	var passed atomic.Int32
	var wg sync.WaitGroup
	for range 10 {
		wg.Go(func() {
			g.Wait()
			passed.Add(1)
		})
	}
	time.Sleep(50 * time.Millisecond)
	if n := passed.Load(); n != 0 {
		t.Fatalf("%d goroutines got past Wait before Open", n)
	}
	g.Open()
	g.Open() // must not panic
	done := make(chan struct{})
	go func() {
		wg.Wait()
		close(done)
	}()
	select {
	case <-done:
	case <-time.After(2 * time.Second):
		t.Fatalf("only %d of 10 waiters were released by Open", passed.Load())
	}
	late := make(chan struct{})
	go func() {
		g.Wait() // gate already open: must not block
		close(late)
	}()
	select {
	case <-late:
	case <-time.After(2 * time.Second):
		t.Fatal("Wait after Open blocked")
	}
}`,
      },
      expectedOutputDescription: '`TestGate` passes; `main` prints `[runner 0 runner 1 runner 2]`.',
    },
  ],
  summary: [
    'Blocking on a channel, lock, timer, select or WaitGroup parks the goroutine; its thread runs other goroutines.',
    'Network I/O uses non-blocking sockets and the netpoller (epoll/kqueue/IOCP), so blocking-style code scales to many connections.',
    'Blocking syscalls and cgo calls do hold a thread; the runtime hands the P to another thread, so thread counts can exceed GOMAXPROCS (cap 10,000 by default).',
    'Goroutine dumps show each goroutine\'s wait state; Go 1.27\'s goroutineleak profile finds goroutines that can never wake up.',
  ],
  furtherReading: [
    { title: 'Go FAQ: Why goroutines instead of threads?', url: 'https://go.dev/doc/faq#goroutines', kind: 'official' },
    { title: 'runtime/pprof (goroutine and goroutineleak profiles)', url: 'https://pkg.go.dev/runtime/pprof', kind: 'package' },
    { title: 'Diagnostics (goroutine dumps, profiles, traces)', url: 'https://go.dev/doc/diagnostics', kind: 'official' },
    { title: 'Go 1.27 release notes', url: 'https://go.dev/doc/go1.27', kind: 'official' },
  ],
  glossary: ['network-poller', 'scheduler', 'goroutine-leak', 'channel', 'cgo'],
  thinking: {
    model: 'Blocking in Go parks the goroutine, not the thread. Channels, locks, timers and network I/O just take the goroutine off its thread so another can run; only syscalls and cgo calls the runtime cannot intercept really tie up an OS thread.',
    questions: [
      'What exactly is this goroutine blocked on: a channel, a lock, the network, a file syscall, or cgo?',
      'Does that kind of wait park the goroutine or hold an OS thread?',
      'Which event wakes it up, and is that event guaranteed to happen?',
      'What wait state would a goroutine dump show for it ([chan receive], [IO wait], [syscall], [sync.Mutex.Lock])?',
    ],
    approach: [
      'Write plain blocking code first; do not build callbacks to avoid blocking.',
      'For each blocking point, name the event that releases it and the code path that guarantees that event.',
      'If many goroutines will sit in raw syscalls or cgo, cap their number, since each can hold a thread.',
      'When something hangs, take a goroutine dump and group goroutines by wait state before guessing.',
    ],
    rulesOfThumb: [
      'One goroutine per network connection is fine; the network poller makes it cheap.',
      'A loop that never blocks (busy-waiting) burns a CPU and a P; block on a channel or condition instead.',
      'Hundreds of goroutines in [syscall] or cgo point at thread growth; put a semaphore in front of them.',
    ],
    misconceptions: [
      {
        myth: 'Go needs async/await or callbacks for scalable I/O.',
        reality: 'Network waits park on the netpoller and the thread moves on, so straightforward blocking code scales.',
      },
      {
        myth: 'Reading a file behaves like reading a socket.',
        reality: 'Regular file I/O generally uses blocking syscalls; the runtime hands the P to another thread meanwhile, but the blocked thread is real.',
      },
    ],
    models: ['run-it-in-your-head', 'everything-is-a-queue'],
  },
}
