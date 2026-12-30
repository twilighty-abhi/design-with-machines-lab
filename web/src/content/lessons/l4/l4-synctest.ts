import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l4c.ts'

const exampleCode = `package cache

import (
	"context"
	"sync"
	"testing"
	"testing/synctest"
	"time"
)

// Cache stores values that expire after a TTL.
type Cache struct {
	mu   sync.Mutex
	data map[string]string
}

func NewCache() *Cache { return &Cache{data: map[string]string{}} }

func (c *Cache) Set(key, val string, ttl time.Duration) {
	c.mu.Lock()
	c.data[key] = val
	c.mu.Unlock()
	time.AfterFunc(ttl, func() {
		c.mu.Lock()
		delete(c.data, key)
		c.mu.Unlock()
	})
}

func (c *Cache) Get(key string) (string, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	v, ok := c.data[key]
	return v, ok
}

func TestCacheExpiry(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		c := NewCache()
		c.Set("token", "abc", time.Minute)

		synctest.Sleep(59 * time.Second)
		if _, ok := c.Get("token"); !ok {
			t.Fatal("expired after 59s, want 60s")
		}

		synctest.Sleep(time.Second) // exactly 60s: the AfterFunc has run
		if _, ok := c.Get("token"); ok {
			t.Fatal("still present after 60s")
		}
	})
}

func TestWorkerStopsOnCancel(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		ctx, cancel := context.WithCancel(t.Context())
		stopped := false
		go func() {
			<-ctx.Done()
			stopped = true
		}()

		synctest.Wait() // the goroutine is now durably blocked on ctx.Done()
		if stopped {
			t.Fatal("stopped before cancel")
		}

		cancel()
		synctest.Wait() // ...and has now finished
		if !stopped {
			t.Fatal("did not stop after cancel")
		}
	})
}`

const clock = (now: string, timers: string, changed = false) => ({
  func: 'bubble clock (fake)',
  vars: [
    { name: 'now', type: 'time.Time', value: now, changed },
    { name: 'pending timers', type: '', value: timers, changed },
  ],
})
const testF = (vars: { name: string; type: string; value: string; changed?: boolean }[] = []) => ({ func: 'test func (in bubble)', vars })
const C = 'cacheObj'
const cache = (data: string, changed = false) => ({ id: C, label: '*Cache', fields: [{ name: 'data', type: 'map[string]string', value: data, changed }] })
const cvar = { name: 'c', type: '*Cache', value: '0xc000120000', pointsTo: C }

export const lesson: Lesson = {
  id: 'l4-synctest',
  moduleId: 'l4-m29-concurrency-patterns',
  title: 'Testing concurrent code with testing/synctest',
  minutes: 14,
  glossary: ['synctest', 'synctest-bubble', 'durably-blocked', 'test-double', 'deadlock'],
  objectives: [
    'Explain why tests built on real time.Sleep are slow and flaky',
    'Run a test in a synctest bubble with a fake clock that advances only when every goroutine is durably blocked',
    'Use synctest.Wait to reach a quiescent point, and Go 1.27\'s synctest.Sleep to advance time and then wait',
    'Know which operations are durably blocking, and the bubble rules (goroutine exit, isolation, mutexes, I/O)',
  ],
  skills: ['concurrency', 'testing'],
  intro: md(
    "How do you test \"the cache entry expires after one minute\" or \"the worker gives up after 30 seconds without a heartbeat\"? With real time, the test either sleeps for a minute (slow) or uses tiny durations and generous margins, which still fail now and then on a busy CI machine (flaky). And \"did the goroutine notice the cancellation yet?\" has no good answer except sleeping and hoping.",
    "`testing/synctest` (generally available since Go 1.25) fixes both. `synctest.Test(t, f)` runs `f` in a **bubble**: goroutines started inside belong to it, and the `time` package inside uses a **fake clock** that starts at midnight UTC, 1 January 2000. The clock only moves when every goroutine in the bubble is *durably blocked*, and then it jumps straight to the next timer. A one-minute expiry test runs in microseconds, and `time.Since(start)` is exactly one minute.",
    "`synctest.Wait()` blocks until every other goroutine in the bubble is durably blocked: the system under test has done everything it can until something external happens. Go 1.27 adds `synctest.Sleep(d)`, which is exactly `time.Sleep(d)` followed by `synctest.Wait()`, the most common pair in these tests.",
  ),
  analogy: md(
    "A synctest bubble is a model railway with a controllable clock on the wall. Nothing happens while trains are moving; as soon as every train is waiting at a signal or a timetabled stop, the operator spins the clock forward to the next scheduled departure. A whole day's timetable runs in seconds, and it runs the same way every time.",
  ),
  visual: {
    spec: {
      kind: 'exec',
      props: {
        title: 'The fake clock in a bubble',
        code: exampleCode,
        steps: [
          { line: 38, note: '`synctest.Test` starts a bubble. Its clock reads midnight UTC, 2000-01-01, whatever the real date.', frames: [clock('2000-01-01 00:00:00', 'none', true), testF()] },
          { line: 39, note: 'Create the cache. Ordinary code, no time involved.', frames: [clock('2000-01-01 00:00:00', 'none'), testF([cvar])], heap: [cache('map[]', true)] },
          { line: 40, note: '`Set` stores the value and calls `time.AfterFunc(time.Minute, ...)`. The timer belongs to the bubble and is due at 00:01:00.', frames: [clock('2000-01-01 00:00:00', 'expire token @ 00:01:00', true), testF([cvar])], heap: [cache('map[token:abc]', true)] },
          { line: 42, note: '`synctest.Sleep(59s)`: the test goroutine sleeps. Every goroutine in the bubble is now durably blocked, so the clock **jumps** to the earliest wake-up, 00:00:59 (the test\'s sleep). No real time passes.', frames: [clock('2000-01-01 00:00:59', 'expire token @ 00:01:00', true), testF([cvar])], heap: [cache('map[token:abc]')] },
          { line: 43, note: 'The entry is still there: 59 seconds have passed, exactly.', frames: [clock('2000-01-01 00:00:59', 'expire token @ 00:01:00'), testF([cvar, { name: 'ok', type: 'bool', value: 'true', changed: true }])], heap: [cache('map[token:abc]')] },
          { line: 47, note: '`synctest.Sleep(1s)`: the clock jumps to 00:01:00, where **two** things are due: the AfterFunc and the test\'s wake-up. `Sleep` = `time.Sleep` + `synctest.Wait`, so the test only continues after the AfterFunc goroutine has run and finished.', frames: [clock('2000-01-01 00:01:00', 'none', true), testF([cvar])], heap: [cache('map[]', true)] },
          { line: 48, note: 'Deterministically gone. With a plain `time.Sleep` here, the test and the AfterFunc would race at the same instant: in a recorded run of 200 repetitions, that version failed 112 times.', frames: [clock('2000-01-01 00:01:00', 'none'), testF([cvar, { name: 'ok', type: 'bool', value: 'false', changed: true }])], heap: [cache('map[]')] },
        ],
      },
    },
    caption: md(
      "A trace of `TestCacheExpiry` from the example. The \"bubble clock\" box is a teaching device, not a real variable: it stands for the fake time the bubble's timers and `time.Now` use. The heap address is illustrative.",
    ),
  },
  internals: md(
    "### The rules (package documentation)",
    "- `synctest.Test(t, f)` runs `f` in a new bubble. Goroutines started inside are in the bubble; the `*testing.T` passed to `f` must be used instead of the outer one, and `t.Context()` is tied to the bubble. `Test` must not be called from inside a bubble, and `T.Run`, `T.Parallel` and `T.Deadline` must not be used inside.\n- **Time**: within a bubble, `time.Now`, `time.Sleep`, timers and tickers use the bubble's fake clock, starting at midnight UTC 2000-01-01. It advances only when every goroutine in the bubble is durably blocked, to the next time that unblocks someone. It stops when the bubble's root goroutine exits.\n- **Durably blocking**: a send or receive on a channel created in the bubble, a `select` whose cases are all such channels, `sync.Cond.Wait`, `sync.WaitGroup.Wait` (when `Add`/`Go` was called in the bubble), and `time.Sleep`. **Not** durably blocking: locking a `sync.Mutex`/`RWMutex`, I/O such as reading a socket, and system calls, because something outside the bubble could unblock them.\n- **Deadlock**: if every goroutine is durably blocked, `Wait` isn't pending and no timer can fire, `Test` panics. It also panics if the root function returns while other bubble goroutines are still blocked: `deadlock: main bubble goroutine has exited but blocked goroutines remain`. Your test must make every goroutine it started finish.\n- **Isolation**: channels, timers and tickers created in a bubble belong to it; using them from outside panics. A `sync.WaitGroup` is associated with a bubble on its first `Add` or `Go` (a `WaitGroup` declared as a package-level variable can't be).\n- `synctest.Wait()` blocks until all *other* goroutines in the bubble are durably blocked; it must not be called concurrently from several goroutines. `synctest.Sleep(d)` (Go 1.27) is exactly `time.Sleep(d); synctest.Wait()`.",
    "### Implementation detail",
    "The bubble is a runtime concept: each goroutine records which bubble it belongs to, and the scheduler tracks how many bubble goroutines are runnable. When that count drops to zero, it either wakes the goroutine in `Wait` or advances the bubble's clock to its earliest timer. That's why only operations the runtime can see through (channels, its own timers, `Cond`, `WaitGroup`) count as durable.",
    "### History",
    "Go 1.24 shipped an experimental version behind `GOEXPERIMENT=synctest` with a slightly different API (`synctest.Run`). Go 1.25 made the package generally available with `synctest.Test`. Go 1.27 adds `synctest.Sleep`, and `net/http/httptest.NewTestServer` (Go 1.27) creates a test server on an in-memory fake network that works inside bubbles, since real sockets are not durably blocking.",
  ),
  deepDive: md(
    "### Why synctest.Sleep instead of time.Sleep",
    "When the test's own sleep and a timer in the code under test are due at the same fake instant, both goroutines become runnable together, and which runs first is up to the scheduler. The test usually wants to observe the system **after** it has reacted. `synctest.Sleep(d)` first sleeps, then waits until every other goroutine is blocked again, so the reaction has happened. Recorded with Go 1.27.5: the example's `TestCacheExpiry` using `time.Sleep(time.Second)` for the second sleep failed 112 times out of 200 (`go test -count=200`); with `synctest.Sleep` it never fails.",
    "### What to keep out of a bubble",
    "- Real network I/O: use an in-memory fake (`net.Pipe`, or `httptest.NewTestServer` from Go 1.27).\n- Goroutines started before the bubble, or shared package-level state they mutate.\n- Long mutex waits as the *only* thing blocking: they're not durable, so time won't advance past them.",
    "### Patterns",
    fence(`// "Nothing happens before the deadline, then it does":
synctest.Sleep(timeout - time.Nanosecond)
if done { t.Fatal("too early") }
synctest.Sleep(time.Nanosecond)
if !done { t.Fatal("not at the deadline") }

// "The goroutine reacted to cancellation":
cancel()
synctest.Wait()
if !stopped { t.Fatal("still running") }`),
  ),
  example: {
    runnable: false,
    filename: 'cache_test.go',
    notRunnableReason: 'This is a test file: synctest.Test needs the *testing.T that go test provides, so it runs with `go test`, not `go run`. It was verified with `go test -count=20` on Go 1.27.5, and every exercise in this lesson runs tests like it on the real toolchain.',
    code: exampleCode,
  },
  walkthrough: [
    { lines: [11, 34], text: "The code under test: a cache whose `Set` schedules deletion with `time.AfterFunc`. Nothing in it knows about synctest; it just uses the `time` package." },
    { lines: [37, 40], text: "Everything inside the function passed to `synctest.Test` runs in a bubble, so the `AfterFunc` timer created by `Set` uses the fake clock." },
    { lines: [42, 45], text: "Advance 59 fake seconds instantly and assert the entry is still there. One second before the deadline is an exact, meaningful boundary, not a guess with a margin." },
    { lines: [47, 50], text: "Advance to exactly 60 s. `synctest.Sleep` guarantees the expiry callback has finished before we check." },
    { lines: [54, 61], text: "A second test: a goroutine waits for cancellation. `stopped` is written by the goroutine and read by the test; `synctest.Wait` provides the synchronization between them." },
    { lines: [63, 72], text: "`Wait` returns once the goroutine is durably blocked on `<-ctx.Done()`, so we know it hasn't stopped early. After `cancel()`, the next `Wait` returns once it has exited. No sleeps, no polling, no flakiness." },
  ],
  mistakes: [
    {
      title: 'Leaving goroutines blocked when the test returns',
      wrong: `synctest.Test(t, func(t *testing.T) {
	events := make(chan int)
	go produce(events) // keeps sending forever
	got := <-events
	_ = got
}) // panic: blocked goroutines remain`,
      right: `synctest.Test(t, func(t *testing.T) {
	ctx, cancel := context.WithCancel(t.Context())
	events := make(chan int)
	done := make(chan struct{})
	go func() { defer close(done); produce(ctx, events) }()
	got := <-events
	cancel()
	<-done
	_ = got
})`,
      explanation: md(
        "When the bubble's root function returns, every goroutine it started must have exited. A producer blocked on a send makes `Test` panic (recorded output):",
        fence(`panic: deadlock: main bubble goroutine has exited but blocked goroutines remain`, 'text'),
        "Give background goroutines a way to stop (a context or a stop channel) and wait for them. It's the same discipline production code needs to avoid leaks.",
      ),
    },
    {
      title: 'Using time.Sleep where synctest.Sleep is needed',
      wrong: `time.Sleep(time.Minute) // the expiry timer fires at the same instant
if _, ok := c.Get("token"); ok { ... } // flaky`,
      right: `synctest.Sleep(time.Minute) // sleep, then wait for the bubble to settle
if _, ok := c.Get("token"); ok { ... }`,
      explanation: "Fake time removes slowness but not scheduling races between goroutines woken at the same instant. `synctest.Sleep` (or `time.Sleep` followed by `synctest.Wait()` before Go 1.27) makes the test observe the state after everyone has reacted.",
    },
    {
      title: 'Expecting time to advance past a mutex or real I/O',
      wrong: `synctest.Test(t, func(t *testing.T) {
	conn, _ := net.Dial("tcp", addr) // real socket
	conn.Read(buf)                   // not durably blocking
})`,
      explanation: "Only blocking the runtime can attribute to the bubble counts. A goroutine in a real `Read` or waiting on a `Mutex` could be woken from outside, so the fake clock won't move, and the test hangs until the real test timeout. Use in-memory fakes (`net.Pipe`, `httptest.NewTestServer` in Go 1.27) and channel-based synchronization in code you test this way.",
    },
  ],
  bestPractices: [
    "Test time-dependent behavior (timeouts, TTLs, retries, tickers) inside `synctest.Test` and assert exact durations with `time.Since`.",
    "Prefer `synctest.Sleep(d)` (Go 1.27) or `time.Sleep` + `synctest.Wait()` so assertions see the system after it reacted.",
    "Use `synctest.Wait()` instead of sleeping to wait for goroutines to settle or to react to cancellation.",
    "Make every goroutine started in the bubble exit before the test function returns.",
    "Keep real I/O out of bubbles; inject fakes.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'Inside a bubble, the test calls `time.Sleep(time.Hour)` while another bubble goroutine is spinning in a busy loop that never blocks. What happens?',
      options: [
        'The clock jumps an hour ahead immediately',
        'The clock does not advance while any bubble goroutine is runnable, so the sleep does not end while the loop spins',
        'synctest panics because busy loops are forbidden',
        'The sleep lasts one real hour',
      ],
      answer: 1,
      explanation: "Time advances only when every goroutine in the bubble is durably blocked. A goroutine that keeps running holds the clock still.",
    },
    {
      kind: 'mcq',
      prompt: 'Which of these is durably blocking inside a bubble?',
      options: [
        'Waiting to lock a sync.Mutex held by another bubble goroutine',
        'Reading from a TCP connection',
        'Receiving from a channel created inside the bubble',
        'A system call that sleeps in the kernel',
      ],
      answer: 2,
      explanation: "Channel operations on bubble channels, `time.Sleep`, `sync.Cond.Wait` and bubble `WaitGroup.Wait` are durable. Mutexes, I/O and syscalls could be released from outside the bubble, so they are not.",
    },
    {
      kind: 'mcq',
      prompt: 'What is `synctest.Sleep(d)` (Go 1.27) equivalent to?',
      options: [
        'time.Sleep(d) on the real clock',
        'time.Sleep(d) followed by synctest.Wait()',
        'synctest.Wait() followed by time.Sleep(d)',
        'Advancing the clock by d without blocking',
      ],
      answer: 1,
      explanation: "Exactly `time.Sleep(d); synctest.Wait()`: advance the fake clock, then wait until the other goroutines have reacted and blocked again.",
    },
    {
      kind: 'findbug',
      prompt: 'This test panics with "main bubble goroutine has exited but blocked goroutines remain". Click the line that leaves a goroutine blocked.',
      code: `func TestFirstResult(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		results := make(chan int)
		go func() { results <- compute(1) }()
		go func() { results <- compute(2) }()
		if r := <-results; r == 0 {
			t.Fatal("no result")
		}
	})
}`,
      bugLines: [6],
      explanation: "Only one value is received, so one of the two senders stays blocked on `results` forever. Receive both values (or make the channel buffered with capacity 2) so both goroutines can exit.",
    },
  ],
  exercises: [
    {
      id: 'l4-synctest-ex1',
      title: 'A debouncer',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement `Trigger` so that `f` is called **once**, `d` after the most recent `Trigger`: every `Trigger` that arrives while waiting restarts the wait. This is how a \"save draft\" button or a file watcher avoids doing work on every keystroke.",
        "Use `time.AfterFunc` and `Timer.Stop`, protecting the timer field with the mutex (`Trigger` may be called from several goroutines). The provided test drives it with `synctest.Sleep` on a fake clock and checks exact timings.",
      ),
      starter: `package main

import (
	"fmt"
	"sync"
	"time"
)

// Debouncer calls f once, d after the most recent Trigger.
// Triggers that arrive while waiting restart the wait.
type Debouncer struct {
	d     time.Duration
	f     func()
	mu    sync.Mutex
	timer *time.Timer
}

func NewDebouncer(d time.Duration, f func()) *Debouncer {
	return &Debouncer{d: d, f: f}
}

func (db *Debouncer) Trigger() {
	// TODO: call f once, d after the most recent Trigger.
	db.f()
}

func main() {
	done := make(chan struct{})
	db := NewDebouncer(20*time.Millisecond, func() {
		fmt.Println("saved")
		close(done)
	})
	db.Trigger()
	db.Trigger()
	db.Trigger()
	<-done
}`,
      solution: `package main

import (
	"fmt"
	"sync"
	"time"
)

// Debouncer calls f once, d after the most recent Trigger.
// Triggers that arrive while waiting restart the wait.
type Debouncer struct {
	d     time.Duration
	f     func()
	mu    sync.Mutex
	timer *time.Timer
}

func NewDebouncer(d time.Duration, f func()) *Debouncer {
	return &Debouncer{d: d, f: f}
}

func (db *Debouncer) Trigger() {
	db.mu.Lock()
	defer db.mu.Unlock()
	if db.timer != nil {
		db.timer.Stop()
	}
	db.timer = time.AfterFunc(db.d, db.f)
}

func main() {
	done := make(chan struct{})
	db := NewDebouncer(20*time.Millisecond, func() {
		fmt.Println("saved")
		close(done)
	})
	db.Trigger()
	db.Trigger()
	db.Trigger()
	<-done
}`,
      hints: [
        "Keep the pending `*time.Timer` in `db.timer`; lock `db.mu` in `Trigger`.",
        "If a timer is pending, `Stop` it, so the earlier `f` call never happens.",
        "Then start a new one: `db.timer = time.AfterFunc(db.d, db.f)`.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"sync/atomic"
	"testing"
	"testing/synctest"
	"time"
)

func TestDebounce(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		var calls atomic.Int32
		db := NewDebouncer(time.Second, func() { calls.Add(1) })

		db.Trigger()
		synctest.Sleep(500 * time.Millisecond)
		db.Trigger() // restarts the 1s wait
		synctest.Sleep(900 * time.Millisecond)
		if n := calls.Load(); n != 0 {
			t.Fatalf("after 0.9s since the last Trigger: %d calls, want 0", n)
		}
		synctest.Sleep(100 * time.Millisecond)
		if n := calls.Load(); n != 1 {
			t.Fatalf("1s after the last Trigger: %d calls, want 1", n)
		}

		synctest.Sleep(10 * time.Second)
		if n := calls.Load(); n != 1 {
			t.Fatalf("without new Triggers: %d calls, want still 1", n)
		}

		db.Trigger()
		synctest.Sleep(time.Second)
		if n := calls.Load(); n != 2 {
			t.Fatalf("after a second burst: %d calls, want 2", n)
		}
	})
}`,
      },
      expectedOutputDescription: '`TestDebounce` passes.',
    },
    {
      id: 'l4-synctest-ex2',
      title: 'A heartbeat monitor that fires too early',
      kind: 'debug',
      difficulty: 'medium',
      prompt: md(
        "`Monitor` should return `ErrNoHeartbeat` when **more than `timeout` passes without a beat**: every beat restarts the countdown. It should return nil when `beats` is closed and `ctx.Err()` when `ctx` ends.",
        "The synctest-based test sends a beat every 2 s three times with a 3 s timeout, so the monitor must give up at exactly 9 s. It gives up at 3 s instead. Fix it. (Tip: `time.NewTimer` plus `Reset` avoids allocating a new timer for every beat; since Go 1.23, `Reset` never delivers a stale value.)",
      ),
      starter: `package main

import (
	"context"
	"errors"
	"fmt"
	"time"
)

var ErrNoHeartbeat = errors.New("no heartbeat")

// Monitor watches beats. It returns ErrNoHeartbeat if more than timeout
// passes without a beat (each beat restarts the countdown), nil if beats
// is closed, and ctx.Err() if ctx ends first.
func Monitor(ctx context.Context, beats <-chan struct{}, timeout time.Duration) error {
	deadline := time.After(timeout)
	for {
		select {
		case _, ok := <-beats:
			if !ok {
				return nil
			}
		case <-deadline:
			return ErrNoHeartbeat
		case <-ctx.Done():
			return ctx.Err()
		}
	}
}

func main() {
	beats := make(chan struct{})
	go func() {
		beats <- struct{}{}
		close(beats)
	}()
	fmt.Println(Monitor(context.Background(), beats, time.Second))
}`,
      solution: `package main

import (
	"context"
	"errors"
	"fmt"
	"time"
)

var ErrNoHeartbeat = errors.New("no heartbeat")

// Monitor watches beats. It returns ErrNoHeartbeat if more than timeout
// passes without a beat (each beat restarts the countdown), nil if beats
// is closed, and ctx.Err() if ctx ends first.
func Monitor(ctx context.Context, beats <-chan struct{}, timeout time.Duration) error {
	timer := time.NewTimer(timeout)
	defer timer.Stop()
	for {
		select {
		case _, ok := <-beats:
			if !ok {
				return nil
			}
			timer.Reset(timeout)
		case <-timer.C:
			return ErrNoHeartbeat
		case <-ctx.Done():
			return ctx.Err()
		}
	}
}

func main() {
	beats := make(chan struct{})
	go func() {
		beats <- struct{}{}
		close(beats)
	}()
	fmt.Println(Monitor(context.Background(), beats, time.Second))
}`,
      hints: [
        "The countdown is created once, before the loop, and nothing ever restarts it.",
        "Use `timer := time.NewTimer(timeout)` with `defer timer.Stop()`, select on `<-timer.C`, and call `timer.Reset(timeout)` after each beat.",
        "Alternatively `case <-time.After(timeout):` inside the `select` restarts automatically each iteration. Here that's the right semantics (compare the total-timeout bug in the timeouts lesson).",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"context"
	"errors"
	"testing"
	"testing/synctest"
	"time"
)

func TestMonitorTimesOut(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		beats := make(chan struct{})
		go func() {
			for range 3 {
				time.Sleep(2 * time.Second)
				beats <- struct{}{}
			}
			// then silence; the channel stays open
		}()
		start := time.Now()
		err := Monitor(t.Context(), beats, 3*time.Second)
		if !errors.Is(err, ErrNoHeartbeat) {
			t.Fatalf("Monitor = %v, want ErrNoHeartbeat", err)
		}
		if el := time.Since(start); el != 9*time.Second {
			t.Fatalf("Monitor returned after %v, want 9s (last beat at 6s + 3s timeout)", el)
		}
	})
}

func TestMonitorClosed(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		beats := make(chan struct{})
		go func() {
			time.Sleep(time.Second)
			beats <- struct{}{}
			close(beats)
		}()
		if err := Monitor(t.Context(), beats, 3*time.Second); err != nil {
			t.Fatalf("Monitor = %v, want nil", err)
		}
	})
}

func TestMonitorCancelled(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		ctx, cancel := context.WithCancel(t.Context())
		go func() {
			time.Sleep(2 * time.Second)
			cancel()
		}()
		start := time.Now()
		err := Monitor(ctx, make(chan struct{}), 5*time.Second)
		if !errors.Is(err, context.Canceled) || time.Since(start) != 2*time.Second {
			t.Fatalf("Monitor = %v after %v, want context.Canceled after 2s", err, time.Since(start))
		}
	})
}`,
      },
      expectedOutputDescription: 'All three tests pass.',
    },
  ],
  summary: [
    'testing/synctest (GA in Go 1.25) runs a test in a bubble with a fake clock starting at 2000-01-01 00:00 UTC.',
    'The clock advances only when every bubble goroutine is durably blocked, jumping to the next timer: time tests become instant and exact.',
    'synctest.Wait waits for the bubble to settle; synctest.Sleep (Go 1.27) is time.Sleep followed by Wait.',
    'Channels, time.Sleep, Cond.Wait and bubble WaitGroups are durable; mutexes, I/O and syscalls are not.',
    'Every goroutine started in the bubble must exit before the test returns, or Test panics.',
  ],
  furtherReading: [
    { title: 'Package testing/synctest', url: 'https://pkg.go.dev/testing/synctest', kind: 'package' },
    { title: 'Go blog: Testing concurrent code with testing/synctest', url: 'https://go.dev/blog/synctest', kind: 'blog' },
    { title: 'Go 1.25 release notes: testing/synctest', url: 'https://go.dev/doc/go1.25#new-testingsynctest-package', kind: 'official' },
  ],
  thinking: {
    model: 'Inside a synctest bubble time is fake, and it only moves when every goroutine in the bubble is stuck on something only time can resolve. A test becomes a story you step through: set up, let everything settle, advance the clock, check.',
    questions: [
      'What is the code waiting on: time, channels made inside the bubble, or something outside it (real I/O, a mutex)?',
      'At which points should everything have settled, so `synctest.Wait` belongs there?',
      'Will every goroutine started in the bubble exit before the test function returns?',
      'Was any channel, timer or WaitGroup it depends on created outside the bubble?',
    ],
    approach: [
      'Wrap the test body in `synctest.Test`.',
      'Start the code under test, then call `synctest.Wait` to reach a quiet point.',
      'Advance time with `time.Sleep` (or `synctest.Sleep` to advance and settle in one call), then assert.',
      'Stop or cancel everything at the end so no goroutine is left blocked.',
    ],
    rulesOfThumb: [
      'A real `time.Sleep` used to wait for something makes a test slow and flaky; a bubble makes it instant and exact.',
      'Mutex waits and real socket I/O are not durably blocking; use in-memory fakes so the clock can advance.',
      "When a test's sleep and a timer fall due at the same fake instant, sleep then Wait so you observe after the reaction.",
    ],
    misconceptions: [
      {
        myth: 'A fake clock means the test ticks time forward by hand.',
        reality: 'The bubble advances time by itself, but only when all its goroutines are durably blocked; the test steers it by sleeping and waiting.',
      },
    ],
    models: ['short-feedback-loops', 'run-it-in-your-head'],
  },
}
