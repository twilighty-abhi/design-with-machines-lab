import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l4c.ts'

export const lesson: Lesson = {
  id: 'l4-deadlocks',
  moduleId: 'l4-m24-deadlocks',
  title: 'Deadlocks and how to avoid them',
  minutes: 14,
  glossary: ['deadlock', 'mutex', 'unbuffered-channel', 'rwmutex', 'writer-preference'],
  objectives: [
    'Explain the four conditions for deadlock and which one Go programs usually break',
    'Read the runtime\'s "all goroutines are asleep - deadlock!" report and know when it fires',
    'Recognize partial deadlocks the runtime cannot detect',
    'Prevent lock-ordering deadlocks with a global lock order, and channel deadlocks by structuring senders, receivers and close',
    'Tell deadlock apart from livelock and starvation',
  ],
  skills: ['concurrency'],
  intro: md(
    "A **deadlock** is a set of goroutines each waiting for something only another goroutine in the set can provide, so none of them ever proceeds. In Go the \"something\" is usually a mutex held by someone else, a channel send with no receiver, or a receive with no sender.",
    "Go's runtime has a built-in safety net: if **every** goroutine in the program is blocked and nothing (like a timer) can wake one up, it stops the program with `fatal error: all goroutines are asleep - deadlock!` and prints what each goroutine was waiting on. That catches mistakes in small programs and tests quickly.",
    "But the net has a big hole. In a real server there is almost always *some* goroutine alive (the HTTP listener, a ticker, a signal handler). If only a few goroutines deadlock among themselves, the runtime sees a healthy program, and those goroutines simply hang forever. That is a **partial deadlock**, and preventing it is a matter of design: consistent lock ordering, clear ownership of channels, and timeouts or cancellation on waits.",
  ),
  analogy: md(
    "Two cars meet on a one-lane bridge from opposite ends. Each needs the part of the bridge the other occupies, neither will reverse, and they wait forever. Lock ordering is a traffic rule: \"always enter from the north end first\". With everyone following the same order, a circular wait can't form.",
  ),
  visual: {
    spec: { kind: 'concurrency', props: { scenario: 'deadlock', workers: 2 } },
    caption: md(
      "A **conceptual simulation** of a channel deadlock: workers send results on an unbuffered channel, but `main` waits for the workers before it starts receiving. Everyone waits for someone else, so the simulated runtime reports \"all goroutines are asleep\". Toggle **apply fix** to move `wg.Wait()` and `close` into their own goroutine, so `main` can receive while workers send.",
    ),
  },
  internals: md(
    "### The four conditions (Coffman)",
    "A deadlock needs all four: **mutual exclusion** (a resource has one holder), **hold and wait** (holding one resource while waiting for another), **no preemption** (nobody can take a lock away from its holder), and **circular wait** (A waits for B, B waits for A). Go's mutexes give you the first three by design, so the practical defense is breaking **circular wait**: acquire locks in one global order.",
    "### The runtime's detector (gc implementation)",
    "The scheduler counts goroutines that could make progress. When none can, it aborts with `fatal error: all goroutines are asleep - deadlock!` and prints every goroutine with its wait reason. Recorded output (Go 1.27.5, file paths trimmed) for two opposite transfers that lock accounts in opposite orders:",
    fence(`fatal error: all goroutines are asleep - deadlock!

goroutine 1 [sync.WaitGroup.Wait]:
sync.(*WaitGroup).Wait(0xaf2a9a08040)
main.main()

goroutine 19 [sync.Mutex.Lock]:
sync.(*Mutex).Lock(...)
main.transfer(0xaf2a9a08020, 0xaf2a9a08030, 0xa)
main.main.func1()

goroutine 20 [sync.Mutex.Lock]:
sync.(*Mutex).Lock(...)
main.transfer(0xaf2a9a08030, 0xaf2a9a08020, 0x14)
main.main.func2()
exit status 2`, 'text'),
    "Read it bottom-up per goroutine: the bracket shows what it waits on (`chan send`, `chan receive`, `sync.Mutex.Lock`, `select (no cases)`...), the frames show where. Here goroutine 19 holds account `...020` and wants `...030`; goroutine 20 holds `...030` and wants `...020`: a cycle.",
    "**What disables the detector:** any goroutine that is running or runnable, any goroutine blocked in a system call (network poller, file I/O, `os/signal`), and pending timers that could wake something. That is why `go test` binaries and servers rarely report it: the deadlocked goroutines just sit there. A deadlock is a `fatal error`, not a panic, so `recover` cannot catch it.",
    "Go 1.27's `goroutineleak` profile (see the goroutine-leaks lesson) can find many partial deadlocks by checking whether blocked goroutines are still reachable from running ones.",
  ),
  deepDive: md(
    "### Channel deadlock shapes",
    "- Sending on an unbuffered channel in the same goroutine that should receive: `ch <- 1; <-ch`.\n- `wg.Wait()` before receiving from the channel the workers send to (the visual above).\n- `for v := range ch` where nobody ever calls `close(ch)`: the loop waits forever after the last value.\n- Receiving from or sending to a `nil` channel blocks forever; `select {}` with no cases blocks forever too.",
    "### RWMutex and recursive read locks",
    "`sync.RWMutex` is not reentrant for readers either: once a writer is waiting in `Lock`, new `RLock` calls block (to prevent writer starvation). So a goroutine that holds `RLock` and calls `RLock` again can deadlock against a waiting writer. Never acquire the same lock twice in one call path.",
    "### Livelock and starvation",
    "- **Livelock**: goroutines keep running but make no progress, for example two goroutines that each back off and retry in lockstep forever. The runtime can't detect it; CPU is busy.\n- **Starvation**: progress happens, but one goroutine rarely gets the resource. Go's `sync.Mutex` has a *starvation mode* (an implementation detail since Go 1.9): if a waiter has waited more than 1 ms, the mutex hands ownership directly to waiters in FIFO order until the queue drains.",
    "### Timeouts as a backstop",
    "Waits that cross a trust boundary (other services, user code) should be cancellable: `select` with `ctx.Done()` or a timer. A timeout doesn't fix the bug, but it turns an invisible hang into an error you can see and log.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"sync"
	"time"
)

type Account struct {
	id      int
	mu      sync.Mutex
	balance int
}

// transfer always locks the account with the lower id first, so two
// opposite transfers can never each hold the lock the other needs.
func transfer(from, to *Account, n int) {
	first, second := from, to
	if to.id < from.id {
		first, second = to, from
	}
	first.mu.Lock()
	defer first.mu.Unlock()
	time.Sleep(time.Millisecond) // widen the window: still safe
	second.mu.Lock()
	defer second.mu.Unlock()
	from.balance -= n
	to.balance += n
}

func main() {
	a := &Account{id: 1, balance: 100}
	b := &Account{id: 2, balance: 100}
	var wg sync.WaitGroup
	for range 5 {
		wg.Go(func() { transfer(a, b, 10) })
		wg.Go(func() { transfer(b, a, 20) })
	}
	wg.Wait()
	fmt.Println("a:", a.balance, "b:", b.balance)

	// A partial deadlock: one goroutine blocks forever while main
	// keeps running, so the runtime's detector stays silent.
	stuck := make(chan int)
	done := make(chan struct{})
	go func() {
		stuck <- 42 // nobody ever receives
		close(done)
	}()
	select {
	case <-done:
		fmt.Println("finished")
	case <-time.After(50 * time.Millisecond):
		fmt.Println("gave up after 50ms: the sender is stuck forever")
	}
}`,
    expectedOutput: `a: 150 b: 50
gave up after 50ms: the sender is stuck forever`,
  },
  walkthrough: [
    { lines: [9, 13], text: "Each account has its own mutex and a unique `id` that defines the global lock order." },
    { lines: [17, 21], text: "Whatever the direction of the transfer, `first` is the account with the lower id. `transfer(a, b)` and `transfer(b, a)` both lock `a` first." },
    { lines: [22, 28], text: "Lock first, sleep a millisecond (holding it, to make the dangerous window as wide as possible), lock second, update both. Without the ordering, two opposite transfers would each grab one lock and wait for the other: the exact report shown in Internals." },
    { lines: [31, 40], text: "Ten concurrent transfers in opposite directions. With ordering they serialize on account `a` and always finish: `a` gains 5×20 and loses 5×10." },
    { lines: [42, 49], text: "A partial deadlock: the goroutine sends on an unbuffered channel nobody reads. It blocks forever." },
    { lines: [50, 55], text: "`main` waits in a `select` that includes a pending timer, so the runtime does not consider the program dead and reports nothing. Only the timeout makes the hang visible. Here the stuck goroutine vanishes when `main` returns; in a server it would leak silently." },
  ],
  mistakes: [
    {
      title: 'Locking two mutexes in different orders',
      wrong: `func transfer(from, to *Account, n int) {
	from.mu.Lock()
	defer from.mu.Unlock()
	to.mu.Lock() // transfer(b, a) locks in the opposite order
	defer to.mu.Unlock()
	from.balance -= n
	to.balance += n
}`,
      right: `func transfer(from, to *Account, n int) {
	first, second := from, to
	if to.id < from.id {
		first, second = to, from
	}
	first.mu.Lock()
	defer first.mu.Unlock()
	second.mu.Lock()
	defer second.mu.Unlock()
	from.balance -= n
	to.balance += n
}`,
      explanation: "`transfer(a, b)` holds `a` and wants `b` while `transfer(b, a)` holds `b` and wants `a`: a circular wait. It only happens when the two calls overlap, so it may pass tests and hang in production. Pick one global order (by id, by address of a stable key) and always follow it. (A transfer to the same account would need a special case, since locking one mutex twice deadlocks too.)",
    },
    {
      title: 'Sending on an unbuffered channel with no receiver ready',
      wrong: `func main() {
	ch := make(chan int)
	ch <- 1 // blocks: nobody is receiving yet
	fmt.Println(<-ch)
}`,
      right: `func main() {
	ch := make(chan int, 1) // or send from another goroutine
	ch <- 1
	fmt.Println(<-ch)
}`,
      explanation: md(
        "An unbuffered send waits for a receiver; the only goroutine that could receive is the sender itself. Recorded output:",
        fence(`fatal error: all goroutines are asleep - deadlock!

goroutine 1 [chan send]:
main.main()
	/tmp/play/main.go:7 +0x36
exit status 2`, 'text'),
      ),
    },
    {
      title: 'Waiting for workers before draining their channel',
      wrong: `for _, j := range jobs {
	wg.Go(func() { results <- process(j) })
}
wg.Wait() // workers are blocked sending; Wait never returns
close(results)
for r := range results { ... }`,
      right: `for _, j := range jobs {
	wg.Go(func() { results <- process(j) })
}
go func() {
	wg.Wait()
	close(results)
}()
for r := range results { ... }`,
      explanation: "With an unbuffered (or too small) `results` channel, workers block until someone receives, and the only receiver is stuck in `Wait`. Run the wait-and-close in its own goroutine so `main` drains results concurrently. This is exactly the scenario in the visualization.",
    },
    {
      title: 'Calling a locking method while holding the same lock',
      wrong: `func (c *Cache) Refresh() {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.Len() == 0 { // Len also calls c.mu.Lock()
		c.load()
	}
}`,
      right: `func (c *Cache) Refresh() {
	c.mu.Lock()
	defer c.mu.Unlock()
	if len(c.items) == 0 { // use an unexported, lock-free helper
		c.load()
	}
}`,
      explanation: "`sync.Mutex` is not reentrant: the second `Lock` in the same goroutine waits for itself forever. A common convention is that exported methods lock and unexported helpers (documented as \"must hold c.mu\") don't.",
    },
  ],
  bestPractices: [
    "When you must hold two locks, define a global order and document it; better, design so one lock suffices.",
    "Don't call unknown code (callbacks, interface methods, channel sends) while holding a lock.",
    "Give every channel a clear owner who closes it, and drain results concurrently with waiting for producers.",
    "Put timeouts or `ctx.Done()` on waits that depend on other goroutines or services, so hangs become visible errors.",
    "Use `defer mu.Unlock()` right after `Lock()` so early returns and panics can't leave a lock held.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'An HTTP server has two goroutines deadlocked on each other\'s mutexes. What does the Go runtime do?',
      options: [
        'Prints "all goroutines are asleep - deadlock!" and exits',
        'Nothing: other goroutines (like the listener) are still able to run, so the two just hang forever',
        'Panics in one of the two goroutines so the other can proceed',
        'Breaks the deadlock by releasing the older lock',
      ],
      answer: 1,
      explanation: "The detector only fires when every goroutine is blocked. A server's listener is waiting in the network poller, which counts as able to make progress. Partial deadlocks are silent; find them with goroutine dumps or the goroutineleak profile.",
    },
    {
      kind: 'findbug',
      prompt: 'This program dies with "all goroutines are asleep - deadlock!". Click the line that blocks forever.',
      code: `func main() {
	results := make(chan int)
	var wg sync.WaitGroup
	for i := 1; i <= 3; i++ {
		wg.Go(func() { results <- i * i })
	}
	wg.Wait()
	close(results)
	for r := range results {
		fmt.Println(r)
	}
}`,
      bugLines: [7],
      explanation: "The workers block on line 5 waiting for a receiver, and `main` blocks on line 7 waiting for the workers. Move `wg.Wait(); close(results)` into a separate goroutine so `main` reaches the `range` loop.",
    },
    {
      kind: 'mcq',
      prompt: 'Which of the four deadlock conditions does a global lock order eliminate?',
      options: ['Mutual exclusion', 'Hold and wait', 'No preemption', 'Circular wait'],
      answer: 3,
      explanation: "If everyone acquires locks in the same order, nobody can hold a later lock while waiting for an earlier one, so a cycle in the wait-for graph can't form.",
    },
    {
      kind: 'mcq',
      prompt: 'Can you `recover()` from "fatal error: all goroutines are asleep - deadlock!"?',
      options: [
        'Yes, in a deferred function in main',
        'Yes, but only in the goroutine that blocked first',
        'No: it is a fatal runtime error, not a panic; the process exits with status 2',
        'No, but setting GOMAXPROCS=1 prevents it',
      ],
      answer: 2,
      explanation: "Fatal errors bypass `defer`/`recover` and terminate the program.",
    },
  ],
  exercises: [
    {
      id: 'l4-deadlocks-ex1',
      title: 'Fix the transfer deadlock',
      kind: 'debug',
      difficulty: 'medium',
      prompt: md(
        "`Transfer` locks `from` then `to`. When two transfers run in opposite directions at the same time, each holds one lock and waits for the other forever. (The `time.Sleep` while holding the first lock simulates work and makes the bad timing certain.)",
        "Fix `Transfer` so concurrent transfers in any direction never deadlock, by always locking the account with the **smaller `ID`** first. Keep the sleep. The test runs opposite transfers concurrently and fails if they haven't finished within 2 seconds.",
      ),
      starter: `package main

import (
	"fmt"
	"sync"
	"time"
)

type Account struct {
	ID      int
	mu      sync.Mutex
	Balance int
}

func Transfer(from, to *Account, amount int) {
	from.mu.Lock()
	defer from.mu.Unlock()
	time.Sleep(time.Millisecond) // simulated work while holding the lock
	to.mu.Lock()
	defer to.mu.Unlock()
	from.Balance -= amount
	to.Balance += amount
}

func main() {
	a := &Account{ID: 1, Balance: 100}
	b := &Account{ID: 2, Balance: 100}
	Transfer(a, b, 30)
	Transfer(b, a, 10)
	fmt.Println(a.Balance, b.Balance)
}`,
      solution: `package main

import (
	"fmt"
	"sync"
	"time"
)

type Account struct {
	ID      int
	mu      sync.Mutex
	Balance int
}

func Transfer(from, to *Account, amount int) {
	first, second := from, to
	if to.ID < from.ID {
		first, second = to, from
	}
	first.mu.Lock()
	defer first.mu.Unlock()
	time.Sleep(time.Millisecond) // simulated work while holding the lock
	second.mu.Lock()
	defer second.mu.Unlock()
	from.Balance -= amount
	to.Balance += amount
}

func main() {
	a := &Account{ID: 1, Balance: 100}
	b := &Account{ID: 2, Balance: 100}
	Transfer(a, b, 30)
	Transfer(b, a, 10)
	fmt.Println(a.Balance, b.Balance)
}`,
      hints: [
        "The deadlock is a circular wait: `Transfer(a, b)` holds `a` and wants `b`; `Transfer(b, a)` holds `b` and wants `a`.",
        "Compute `first, second := from, to` and swap them when `to.ID < from.ID`.",
        "Lock `first`, then `second`. The balance updates still use `from` and `to`, since only the lock order changes.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"sync"
	"testing"
	"time"
)

func TestTransferNoDeadlock(t *testing.T) {
	a := &Account{ID: 1, Balance: 100}
	b := &Account{ID: 2, Balance: 100}
	done := make(chan struct{})
	go func() {
		var wg sync.WaitGroup
		for range 5 {
			wg.Go(func() { Transfer(a, b, 10) })
			wg.Go(func() { Transfer(b, a, 20) })
		}
		wg.Wait()
		close(done)
	}()
	select {
	case <-done:
	case <-time.After(2 * time.Second):
		t.Fatal("transfers did not finish within 2s: deadlock")
	}
	if a.Balance != 150 || b.Balance != 50 {
		t.Fatalf("balances = %d, %d; want 150, 50", a.Balance, b.Balance)
	}
}`,
      },
      expectedOutputDescription: '`TestTransferNoDeadlock` passes.',
    },
    {
      id: 'l4-deadlocks-ex2',
      title: 'Collect results without deadlocking',
      kind: 'debug',
      difficulty: 'easy',
      prompt: md(
        "`SumSquares(n)` starts one goroutine per number from 1 to n, each sending its square on `results`, then sums them. Running it crashes with `fatal error: all goroutines are asleep - deadlock!`.",
        "Fix it without making `results` buffered: keep one goroutine per number and an unbuffered channel. The program should print `385`.",
      ),
      starter: `package main

import (
	"fmt"
	"sync"
)

func SumSquares(n int) int {
	results := make(chan int)
	var wg sync.WaitGroup
	for i := 1; i <= n; i++ {
		wg.Go(func() {
			results <- i * i
		})
	}
	wg.Wait()
	close(results)

	sum := 0
	for r := range results {
		sum += r
	}
	return sum
}

func main() {
	fmt.Println(SumSquares(10))
}`,
      solution: `package main

import (
	"fmt"
	"sync"
)

func SumSquares(n int) int {
	results := make(chan int)
	var wg sync.WaitGroup
	for i := 1; i <= n; i++ {
		wg.Go(func() {
			results <- i * i
		})
	}
	go func() {
		wg.Wait()
		close(results)
	}()

	sum := 0
	for r := range results {
		sum += r
	}
	return sum
}

func main() {
	fmt.Println(SumSquares(10))
}`,
      hints: [
        "Who is waiting for whom? The workers wait for a receiver; `SumSquares` waits in `wg.Wait()` before it ever receives.",
        "The `range` loop needs `close(results)` to end, and `close` must happen only after every worker has sent.",
        "Move `wg.Wait()` and `close(results)` into a new goroutine: `go func() { wg.Wait(); close(results) }()`.",
      ],
      check: { type: 'output', expected: '385' },
      expectedOutputDescription: 'Prints `385`.',
    },
  ],
  summary: [
    'A deadlock is a cycle of goroutines each waiting for another; breaking circular wait is the practical cure.',
    'The runtime reports "all goroutines are asleep - deadlock!" only when every goroutine is blocked; it is fatal and unrecoverable.',
    'Partial deadlocks in servers are silent: they show up as hung requests and leaked goroutines.',
    'Acquire multiple locks in one global order; never re-lock a sync.Mutex you already hold.',
    'Drain channels concurrently with waiting for their producers, and close each channel from its single owner.',
    'Timeouts and cancellation turn invisible hangs into visible errors.',
  ],
  furtherReading: [
    { title: 'sync.Mutex', url: 'https://pkg.go.dev/sync#Mutex', kind: 'package' },
    { title: 'Effective Go: Channels', url: 'https://go.dev/doc/effective_go#channels', kind: 'official' },
    { title: 'Go Concurrency Patterns: Pipelines and cancellation', url: 'https://go.dev/blog/pipelines', kind: 'blog' },
  ],
  thinking: {
    model: 'A deadlock is a cycle of waiting: each goroutine holds or needs something only another waiting goroutine can provide. Break the cycle by design: one global lock order, and channel layouts where no receiver is itself waiting on its sender.',
    questions: [
      'What is each stuck goroutine waiting for, and who would provide it?',
      "Does that chain of 'waits for' loop back on itself?",
      'Do two code paths take the same locks in different orders?',
      'Is the whole program stuck (the runtime reports it) or only some goroutines (silent)?',
      'Is it really deadlock, or livelock or starvation?',
    ],
    approach: [
      "Take a goroutine dump and note each goroutine's wait state.",
      "Draw the 'waits for' graph and find the cycle.",
      'For locks, impose a global order (for example by ID) and always acquire in it.',
      'For channels, make receivers run concurrently with senders and keep each close in one place.',
      'Put timeouts or cancellation at boundaries so a partial deadlock cannot hold a request forever.',
    ],
    rulesOfThumb: [
      'The runtime only reports total deadlock; in a server with other goroutines alive, a stuck subset hangs silently.',
      'Holding a lock while sending on a channel or calling out is a common way to start a cycle.',
      'Lock two objects in a stable key order (by ID), never in argument order.',
    ],
    misconceptions: [
      {
        myth: 'Go will tell me if my program deadlocks.',
        reality: 'Only when every goroutine is blocked; a service with a listener or timer still running will just hang.',
      },
    ],
    models: ['run-it-in-your-head', 'what-if-it-fails'],
  },
}
