import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l4b.ts'

export const lesson: Lesson = {
  id: 'l4-worker-pool',
  moduleId: 'l4-m14-worker-pools',
  title: 'Building a worker pool',
  minutes: 16,
  objectives: [
    'Build a pool of N workers that share a jobs channel and send to a results channel',
    'Close `jobs` and `results` at the right moment, from the right goroutine',
    'Restore input order from results that arrive in any order',
    'Choose a pool size for CPU-bound vs I/O-bound work',
  ],
  skills: ['concurrency'],
  intro: md(
    "Goroutines are cheap, but the things they use are not: CPU cores, database connections, file descriptors, an API's rate limit. Starting one goroutine per item of a million-item list gives you a million goroutines fighting over those resources. A **worker pool** bounds concurrency: a fixed number of goroutines (the workers) pull jobs from a shared channel until it is closed, and push their results onto another channel.",
    "The pattern is short but has one hard part: **shutdown**. Workers must learn that there are no more jobs, and the consumer must learn that there are no more results, without anyone sending on a closed channel. Get the two closes right and the pool is leak-free; get them wrong and you get deadlocks or panics.",
  ),
  analogy: md(
    "A bakery with three bakers and one order spike. Orders go into a single queue; whichever baker is free takes the next ticket. You don't hire a new baker per order. When the shop stops taking orders (close the queue), each baker finishes their current ticket and goes home. The counter staff knows the last cake is out only when the **last** baker has left, not when the first one does.",
  ),
  visual: {
    spec: { kind: 'concurrency', props: { scenario: 'worker-pool', workers: 3, buffer: 2 } },
    caption: md(
      "**Conceptual simulation** (not real execution). Three workers range over one `jobs` channel; each job is received by exactly one worker. main sends five jobs and closes `jobs`; each worker's loop ends after the last job. A separate goroutine waits for all workers and then closes `results`, which ends main's `range results`.",
      "Try 1 worker vs 5, and a jobs buffer of 0 vs 5. With one worker everything is sequential; with more, jobs finish out of order. The final sum never changes.",
    ),
  },
  internals: md(
    "### The shape",
    fence(`jobs := make(chan Job)        // main → workers
results := make(chan Result)  // workers → main
for range N { wg.Go(func() { worker(jobs, results) }) }
go func() { for ... { jobs <- j }; close(jobs) }()  // 1. producer closes jobs
go func() { wg.Wait(); close(results) }()           // 2. closer waits for ALL workers
for r := range results { ... }                      // 3. main consumes`),
    "### Why each close is where it is",
    "- **`close(jobs)`** is done by the only goroutine that sends on `jobs`, after its last send. That ends every worker's `for j := range jobs`.\n- **`close(results)`** has many senders (all workers), so no single worker may close it: the first one to finish would close it while others are still sending, and they would panic with `send on closed channel`. Instead a separate goroutine waits for **all** workers (`wg.Wait()`), and only then closes.\n- The closer runs in its own goroutine so that main can start consuming `results` immediately. If main called `wg.Wait()` itself before reading, the workers would block sending results nobody reads, and nobody would ever call `Done`: a deadlock.",
    "### What is guaranteed",
    "**Spec:** each value sent on a channel is received by exactly one receiver, so each job is handled exactly once. The spec says nothing about **which** worker gets a job, or the order results come back. **gc implementation detail:** goroutines blocked on a channel are woken in FIFO order, which spreads jobs fairly evenly, but do not depend on it.",
    "### Sizing the pool",
    "For **CPU-bound** work, more workers than `runtime.GOMAXPROCS(0)` just adds scheduling overhead; start there. For **I/O-bound** work (HTTP calls, database queries) workers spend most of their time parked, so the right size is set by the downstream limit: the database pool size, the API's rate limit, what the remote service can take. Measure; don't guess.",
  ),
  deepDive: md(
    "### Buffer sizes",
    "An unbuffered `jobs` channel hands each job straight to an idle worker; a small buffer lets the producer run slightly ahead. Neither changes correctness. Buffering `results` to the number of jobs means workers never block on sending, which is convenient when the total is known, but it is not a fix for a consumer that isn't reading.",
    "### Pool or semaphore?",
    "A pool reuses N long-lived goroutines. The alternative is one goroutine per job, with a buffered channel of size N used as a **semaphore** (`sem <- struct{}{}` before work, `<-sem` after) to bound how many run at once. Both bound concurrency; the semaphore version is simpler when jobs are already in a slice, while a pool fits a stream of jobs. `golang.org/x/sync/errgroup` with `SetLimit` packages the semaphore idea (module 29).",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"sync"
)

type job struct {
	id int
	n  int
}

type result struct {
	id     int
	square int
}

func worker(jobs <-chan job, results chan<- result) {
	for j := range jobs { // ends when jobs is closed and drained
		results <- result{id: j.id, square: j.n * j.n}
	}
}

func main() {
	inputs := []int{3, 1, 4, 1, 5, 9, 2, 6}
	const numWorkers = 3

	jobs := make(chan job)
	results := make(chan result)

	var wg sync.WaitGroup
	for range numWorkers {
		wg.Go(func() { worker(jobs, results) })
	}

	go func() {
		for i, n := range inputs {
			jobs <- job{id: i, n: n}
		}
		close(jobs) // no more work: workers' range loops will end
	}()

	go func() {
		wg.Wait()      // every worker has returned...
		close(results) // ...so nobody can send on results any more
	}()

	out := make([]int, len(inputs))
	for r := range results { // arrives in any order
		out[r.id] = r.square // put it back in input order
	}
	fmt.Println(out)
}`,
    expectedOutput: `[9 1 16 1 25 81 4 36]`,
  },
  walkthrough: [
    { lines: [8, 16], text: "Each job carries its **index** in the input. Results arrive in whatever order workers finish, so the id is how we put them back in order later." },
    { lines: [18, 22], text: "A worker is just a range loop: receive a job, compute, send the result. The directional types say workers only read `jobs` and only write `results`; they can't close `jobs` by mistake." },
    { lines: [31, 34], text: "Start exactly three workers. `wg.Go` (Go 1.25) starts the function in a goroutine and does the `Add(1)` / `Done()` bookkeeping; module 20 covers it. Older code writes `wg.Add(1); go func() { defer wg.Done(); ... }()`." },
    { lines: [36, 41], text: "The producer sends eight jobs and then closes `jobs`. It runs in its own goroutine so main can get on with collecting results." },
    { lines: [43, 46], text: "The closer: wait for **every** worker, then close `results`. After `wg.Wait()` returns, no goroutine can send on `results` again, so closing is safe." },
    { lines: [48, 52], text: "main ranges over `results` until it is closed, storing each square at its original index. The printed slice is the same on every run, even though the processing order is not." },
  ],
  mistakes: [
    {
      title: 'A worker closes the shared results channel',
      wrong: `func worker(jobs <-chan int, results chan int) {
	for j := range jobs {
		results <- j * j
	}
	close(results) // the first worker to finish closes it
}`,
      right: `// in main:
go func() {
	wg.Wait()
	close(results)
}()`,
      explanation: md(
        "With several workers, the first one to run out of jobs closes `results` while others are still sending. They crash:",
        fence(`panic: send on closed channel`, 'text'),
        "(or `panic: close of closed channel` when the second worker reaches `close`). A channel with many senders is closed by a coordinator after all of them are done.",
      ),
    },
    {
      title: 'Waiting for workers before reading results',
      wrong: `for range 3 {
	wg.Go(func() { worker(jobs, results) }) // results is unbuffered
}
// ... send jobs, close(jobs) ...
wg.Wait() // workers are stuck sending results nobody reads
close(results)
for r := range results { ... }`,
      right: `go func() {
	wg.Wait()
	close(results)
}()
for r := range results { ... }`,
      explanation: md(
        "Workers block on `results <- r` because main isn't receiving yet, so they never return and `wg.Wait()` never returns. If nothing else can run, the runtime reports:",
        fence(`fatal error: all goroutines are asleep - deadlock!`, 'text'),
        "Move wait-and-close into its own goroutine so main can consume concurrently.",
      ),
    },
    {
      title: 'Forgetting to close the jobs channel',
      wrong: `for _, j := range work {
	jobs <- j
}
// no close(jobs)`,
      right: `for _, j := range work {
	jobs <- j
}
close(jobs)`,
      explanation: "Workers finish the last job and then wait on `range jobs` forever. `wg.Wait()` never returns, `results` is never closed, and main blocks on `range results`: a deadlock, or in a long-running server, N leaked goroutines.",
    },
    {
      title: 'One goroutine per job, unbounded',
      wrong: `for _, url := range urls { // 100,000 urls
	go fetch(url)
}`,
      right: `jobs := make(chan string)
for range 16 {
	wg.Go(func() {
		for url := range jobs {
			fetch(url)
		}
	})
}`,
      explanation: "It compiles and may work in tests, but in production it opens 100,000 connections at once, exhausts file descriptors or memory, and hammers the remote service. Bounding concurrency is the whole point of a pool.",
    },
  ],
  bestPractices: [
    "Close `jobs` from the single goroutine that sends on it; close `results` from a separate goroutine after `wg.Wait()`.",
    "Use directional parameters for workers: `jobs <-chan Job, results chan<- Result`.",
    "Carry an index or key in each job when the output order matters, and reassemble on the consumer side.",
    "Size CPU-bound pools around `runtime.GOMAXPROCS(0)`; size I/O-bound pools by the limits of the resource they call.",
    "Keep the pool's lifetime clear: start workers, feed, close, drain. The pool is finished only when `results` is closed.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'In a pool with several workers sending on one `results` channel, who should close `results`?',
      options: [
        'Each worker, when its range loop ends',
        'The last line of main, after the range over results',
        'A goroutine that calls wg.Wait() and then close(results)',
        'Nobody: results channels never need closing',
      ],
      answer: 2,
      explanation: "Only after every sender has finished is it safe to close. A coordinator that waits on the WaitGroup knows that moment. Without a close, `range results` never ends.",
    },
    {
      kind: 'predict',
      prompt: 'Results arrive in any order, but the program only prints order-independent facts. What does it print?',
      code: `package main

import (
	"fmt"
	"sync"
)

func main() {
	jobs := make(chan int, 10)
	results := make(chan int, 10)
	var wg sync.WaitGroup
	for range 4 {
		wg.Go(func() {
			for j := range jobs {
				results <- j * 10
			}
		})
	}
	for i := 1; i <= 5; i++ {
		jobs <- i
	}
	close(jobs)
	wg.Wait()
	close(results)
	count, sum := 0, 0
	for r := range results {
		count++
		sum += r
	}
	fmt.Println(count, sum)
}`,
      answer: '5 150',
      explanation: "Each of the five jobs is received by exactly one worker, so there are exactly five results: 10 + 20 + 30 + 40 + 50 = 150. Here `wg.Wait()` before reading is safe only because `results` has room for all five values.",
    },
    {
      kind: 'findbug',
      prompt: 'This pool sometimes panics with `send on closed channel`. Click the buggy line.',
      code: `func worker(jobs <-chan int, results chan<- int, wg *sync.WaitGroup) {
	defer wg.Done()
	for j := range jobs {
		results <- j * 2
	}
	close(results)
}`,
      bugLines: [6],
      explanation: "The first worker to finish closes `results` while the others may still be sending. Remove the close from the worker and close `results` once, after `wg.Wait()`.",
    },
    {
      kind: 'mcq',
      prompt: 'Workers call a remote API that allows 10 concurrent requests. Your machine has 8 cores. A reasonable starting pool size is:',
      options: ['8, to match the cores', '10, to match the downstream limit', '1,000, because goroutines are cheap', 'len(jobs)'],
      answer: 1,
      explanation: "The work is I/O-bound: workers spend nearly all their time waiting on the network, not using CPU. The real constraint is what the remote side allows.",
    },
  ],
  exercises: [
    {
      id: 'l4-worker-pool-ex1',
      title: 'An order-preserving parallel map',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "Implement `ParallelMap(nums, workers, f)`. It returns a slice where `out[i] == f(nums[i])`, computed by **exactly `workers` goroutines** pulling from a jobs channel.",
        "The test checks the result order, that no more than `workers` calls to `f` ever run at the same time, that some calls do overlap, and that no goroutines are left running after `ParallelMap` returns.",
      ),
      starter: `package main

import "fmt"

// ParallelMap returns f applied to every element of nums, in input order,
// using a pool of exactly workers goroutines.
func ParallelMap(nums []int, workers int, f func(int) int) []int {
	// TODO: jobs channel, workers, results, close in the right order
	return nil
}

func main() {
	double := func(n int) int { return n * 2 }
	fmt.Println(ParallelMap([]int{1, 2, 3, 4}, 2, double))
}`,
      solution: `package main

import (
	"fmt"
	"sync"
)

// ParallelMap returns f applied to every element of nums, in input order,
// using a pool of exactly workers goroutines.
func ParallelMap(nums []int, workers int, f func(int) int) []int {
	type result struct{ i, v int }
	jobs := make(chan int)
	results := make(chan result)

	var wg sync.WaitGroup
	for range workers {
		wg.Go(func() {
			for i := range jobs {
				results <- result{i, f(nums[i])}
			}
		})
	}
	go func() {
		for i := range nums {
			jobs <- i
		}
		close(jobs)
	}()
	go func() {
		wg.Wait()
		close(results)
	}()

	out := make([]int, len(nums))
	for r := range results {
		out[r.i] = r.v
	}
	return out
}

func main() {
	double := func(n int) int { return n * 2 }
	fmt.Println(ParallelMap([]int{1, 2, 3, 4}, 2, double))
}`,
      hints: [
        "Send **indexes** on the jobs channel; each worker computes `f(nums[i])` and sends back both `i` and the value.",
        "Close `jobs` after sending every index. Close `results` from a goroutine that waits on a WaitGroup covering all workers.",
        "Collect into `out := make([]int, len(nums))` with `out[r.i] = r.v`; that restores input order.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"runtime"
	"slices"
	"sync/atomic"
	"testing"
	"time"
)

func TestParallelMap(t *testing.T) {
	before := runtime.NumGoroutine()
	var inFlight, maxInFlight atomic.Int64
	f := func(n int) int {
		cur := inFlight.Add(1)
		for {
			m := maxInFlight.Load()
			if cur <= m || maxInFlight.CompareAndSwap(m, cur) {
				break
			}
		}
		time.Sleep(20 * time.Millisecond)
		inFlight.Add(-1)
		return n * n
	}
	nums := []int{5, 3, 8, 1, 9, 2, 7, 4, 6, 10, 12, 11}
	got := ParallelMap(nums, 3, f)
	want := []int{25, 9, 64, 1, 81, 4, 49, 16, 36, 100, 144, 121}
	if !slices.Equal(got, want) {
		t.Fatalf("ParallelMap = %v, want %v", got, want)
	}
	if m := maxInFlight.Load(); m > 3 {
		t.Fatalf("%d calls ran at once, want at most 3 workers", m)
	} else if m < 2 {
		t.Fatalf("calls never overlapped (max %d at once): the work is not running in parallel", m)
	}
	deadline := time.Now().Add(2 * time.Second)
	for runtime.NumGoroutine() > before && time.Now().Before(deadline) {
		time.Sleep(10 * time.Millisecond)
	}
	if n := runtime.NumGoroutine(); n > before {
		t.Fatalf("%d goroutines still running after ParallelMap returned (started with %d): a worker leaked", n, before)
	}
}

func TestParallelMapEmpty(t *testing.T) {
	if got := ParallelMap(nil, 4, func(n int) int { return n }); len(got) != 0 {
		t.Fatalf("ParallelMap(nil) = %v, want empty", got)
	}
}`,
      },
      expectedOutputDescription: 'Both tests pass: correct order, at most 3 concurrent calls, and no leaked goroutines.',
    },
  ],
  summary: [
    'A worker pool bounds concurrency: N goroutines range over one jobs channel and send to one results channel.',
    'The single producer closes `jobs`; that ends every worker loop.',
    'Many workers send on `results`, so a separate goroutine closes it after `wg.Wait()`; main consumes concurrently.',
    'Results arrive in any order; carry an index to reassemble input order.',
    'Size CPU-bound pools near GOMAXPROCS and I/O-bound pools by the downstream limit.',
  ],
  furtherReading: [
    { title: 'Go by Example: Worker Pools', url: 'https://gobyexample.com/worker-pools', kind: 'tutorial' },
    { title: 'Go Concurrency Patterns: Pipelines and cancellation (bounded parallelism)', url: 'https://go.dev/blog/pipelines', kind: 'blog' },
    { title: 'Package sync: WaitGroup', url: 'https://pkg.go.dev/sync#WaitGroup', kind: 'package' },
  ],
  glossary: ['worker-pool', 'waitgroup', 'channel-direction', 'close-channel', 'deadlock', 'semaphore', 'buffered-channel'],
  thinking: {
    model: 'A worker pool is a fixed crew pulling from one job queue: N goroutines range over `jobs`, send to `results`, and a separate closer waits for the whole crew before closing `results`. N, not the size of the input, sets how much runs at once.',
    questions: [
      'Is the work CPU-bound or I/O-bound, and therefore what should N be?',
      'Who closes `jobs` (the producer) and who closes `results` (after every worker is done)?',
      'Is someone reading results while workers run, so their sends cannot block?',
      'Does the caller need results in input order?',
    ],
    approach: [
      'Start N workers that range over jobs and send to results.',
      'Feed jobs from a producer that closes jobs when it runs out.',
      'Start a closer goroutine: `wg.Wait()`, then `close(results)`.',
      'Consume results in the caller; carry the input index if order matters.',
      "Choose N from the bottleneck: CPU count for CPU work, the downstream's limit for I/O work.",
    ],
    rulesOfThumb: [
      'Never close results from a worker; the one that finishes last cannot know it is last.',
      'Calling `wg.Wait()` before reading results deadlocks once results fills; wait in a separate goroutine.',
      'For CPU-bound work, more workers than GOMAXPROCS adds overhead, not speed.',
    ],
    misconceptions: [
      {
        myth: 'One goroutine per job is always fine because goroutines are cheap.',
        reality: 'The goroutines are cheap; what they hit (memory, sockets, a database) is not. A pool caps the load on the downstream.',
      },
    ],
    models: ['find-the-bottleneck', 'everything-is-a-queue', 'one-owner-per-resource'],
  },
}
