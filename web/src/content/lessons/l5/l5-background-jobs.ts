import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l5c.ts'

export const lesson: Lesson = {
  id: 'l5-background-jobs',
  moduleId: 'l5-m23-background-jobs',
  title: 'Background jobs',
  minutes: 16,
  glossary: ['worker-pool', 'sd-skip-locked', 'sd-exponential-backoff', 'graceful-shutdown', 'context'],
  objectives: [
    'Explain why `go doWork(r.Context())` in a handler is broken in two different ways',
    'Detach work from a request with context.WithoutCancel while keeping its values',
    'Build a bounded in-process job queue with workers, backoff retries and a clean stop',
    'Design a durable Postgres job table claimed with SELECT ... FOR UPDATE SKIP LOCKED',
    'Write idempotent jobs, because every real queue delivers some jobs twice',
  ],
  skills: ['backend', 'concurrency'],
  intro: md(
    "Some work does not belong in the request path: sending email, resizing images, calling a slow partner API, recomputing a report. The handler should record *what* needs doing, answer quickly (often `202 Accepted`), and let something else do it.",
    "Go makes the first step dangerously easy: `go sendEmail(...)`. That goroutine has no limit (a traffic spike starts thousands), no retry, no visibility, and it dies silently when the process restarts. This lesson goes from that to an **in-process worker pool** with bounded queueing, retries and a clean shutdown, and then to a **durable queue** in Postgres for work that must survive a crash.",
  ),
  analogy: md(
    "A restaurant takes your order (the request), gives you a ticket number and moves on to the next customer; the kitchen (workers) cooks from the ticket rail (the queue). If the rail is full the host stops seating people rather than letting tickets pile up on the floor. An in-memory rail is a whiteboard: fast, but wiped if the power fails. A durable queue is a ticket printer whose tickets survive a power cut, which also means a half-cooked order may be cooked twice, so recipes must be safe to repeat.",
  ),
  visual: {
    spec: { kind: 'concurrency', props: { scenario: 'worker-pool', workers: 3 } },
    caption: md(
      "A jobs channel feeds a fixed number of workers. Change the worker count and watch throughput and queue length: the pool bounds concurrency, so a burst waits in the queue instead of starting unlimited goroutines. This is a **conceptual simulation** of goroutines and channels, not a trace of the runtime scheduler.",
    ),
  },
  internals: md(
    "### Two bugs in `go work(r.Context())`",
    "1. **Cancellation**: `net/http` cancels a request's context when the handler returns (or the client disconnects). A goroutine using `r.Context()` for its database call or HTTP request gets `context canceled` milliseconds later.\n2. **Lifetime**: nothing tracks the goroutine. There is no bound on how many run, no retry if it fails, and graceful shutdown cannot wait for it.",
    "`context.WithoutCancel(ctx)` (Go 1.21) fixes the first: it returns a context that keeps the parent's **values** (request ID, trace span) but is never cancelled and has no deadline. Give the job its own timeout with `context.WithTimeout` on top. The second needs a queue.",
    "### An in-process queue",
    "A buffered channel is the queue, N goroutines are the workers, and `close(jobs)` plus a `sync.WaitGroup` is the shutdown protocol: workers finish what is queued, their `range` loops end, and `Wait` returns. `Enqueue` uses a `select` with `default` so a full queue becomes an error the handler can turn into `503` instead of blocking the request. This is fast and simple, but jobs live in memory: a deploy or crash loses whatever is queued.",
    "### A durable queue in Postgres",
    "For work that must not be lost, insert a row into a `jobs` table, ideally in the **same transaction** as the business write, so the job exists if and only if the data does. Workers claim rows with:",
    fence(`UPDATE jobs SET status = 'running', attempts = attempts + 1, locked_until = now() + interval '5 minutes'
WHERE id = (
	SELECT id FROM jobs
	WHERE status = 'queued' AND run_at <= now()
	ORDER BY run_at
	LIMIT 1
	FOR UPDATE SKIP LOCKED
)
RETURNING id, kind, payload, attempts;`, 'sql'),
    "`FOR UPDATE` locks the chosen row; `SKIP LOCKED` makes other workers skip rows already locked instead of waiting, so many workers can poll the same table without contending. On success mark the row `done`; on failure set `status = 'queued'` and `run_at = now() + backoff`; after too many attempts mark it `dead` for a human to inspect. A reaper requeues `running` rows whose `locked_until` has passed (the worker crashed).",
    "### At-least-once means idempotent",
    "A worker can finish the work and crash before marking the row done; the reaper then runs it again. Durable queues therefore deliver **at least once**, and jobs must be safe to repeat: check-then-act with a unique key (`INSERT ... ON CONFLICT DO NOTHING`), pass idempotency keys to payment APIs, or make the effect naturally idempotent (\"set status to shipped\" rather than \"increment shipped count\").",
  ),
  deepDive: md(
    "### Claiming a job with database/sql",
    fence(`func (w *Worker) claim(ctx context.Context) (Job, error) {
	var j Job
	err := w.db.QueryRowContext(ctx, claimSQL).Scan(&j.ID, &j.Kind, &j.Payload, &j.Attempts)
	if errors.Is(err, sql.ErrNoRows) {
		return Job{}, errNoJob // idle: sleep a little, or wait for LISTEN/NOTIFY
	}
	return j, err
}`),
    "Polling every second is usually fine. To react faster, the enqueuer can `NOTIFY jobs` after inserting and workers `LISTEN` (supported by the `pgx` driver), still polling as a fallback.",
    "### Libraries",
    "You rarely need to write this yourself. `github.com/riverqueue/river` is a Postgres-backed job queue for Go (transactional enqueue, retries, scheduled jobs); `github.com/hibiken/asynq` is a popular Redis-backed one. Knowing the table and the claim query makes their behavior and failure modes predictable.",
    "### Backoff with jitter",
    "Exponential backoff (`base * 2^attempt`) gives a failing dependency room to recover. Adding random jitter prevents every failed job from retrying at the same instant. Cap the delay (for example at an hour) and the attempts.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"sync"
	"time"
)

type Job struct {
	ID  string
	Run func(ctx context.Context) error
}

var ErrQueueFull = errors.New("queue full")

// Queue is an in-process job queue: a bounded channel drained by N workers.
type Queue struct {
	jobs chan Job
	wg   sync.WaitGroup

	mu  sync.Mutex
	log []string
}

func NewQueue(ctx context.Context, workers, size int) *Queue {
	q := &Queue{jobs: make(chan Job, size)}
	for range workers {
		q.wg.Go(func() {
			for job := range q.jobs {
				q.run(ctx, job)
			}
		})
	}
	return q
}

// Enqueue never blocks the caller: a full queue is reported, not waited on.
func (q *Queue) Enqueue(j Job) error {
	select {
	case q.jobs <- j:
		return nil
	default:
		return ErrQueueFull
	}
}

// run retries a job with exponential backoff: 1ms, 2ms, 4ms...
func (q *Queue) run(ctx context.Context, j Job) {
	const maxAttempts = 4
	backoff := time.Millisecond
	for attempt := 1; ; attempt++ {
		err := j.Run(ctx)
		if err == nil {
			q.record(fmt.Sprintf("%s ok after %d attempt(s)", j.ID, attempt))
			return
		}
		if attempt == maxAttempts {
			q.record(fmt.Sprintf("%s failed: %v", j.ID, err))
			return
		}
		time.Sleep(backoff)
		backoff *= 2
	}
}

func (q *Queue) record(s string) {
	q.mu.Lock()
	q.log = append(q.log, s)
	q.mu.Unlock()
}

// Close stops accepting jobs and waits for the workers to drain the queue.
func (q *Queue) Close() []string {
	close(q.jobs)
	q.wg.Wait()
	slices.Sort(q.log)
	return q.log
}

type ctxKey string

func main() {
	// A request context is cancelled when the handler returns.
	// WithoutCancel keeps its values but drops the cancellation.
	reqCtx, cancel := context.WithCancel(context.WithValue(context.Background(), ctxKey("request_id"), "req-7"))
	jobCtx := context.WithoutCancel(reqCtx)
	cancel()
	fmt.Println(reqCtx.Err(), jobCtx.Err(), jobCtx.Value(ctxKey("request_id")))

	q := NewQueue(jobCtx, 2, 4)
	flaky := 0
	jobs := []Job{
		{ID: "email:1", Run: func(context.Context) error { return nil }},
		{ID: "email:2", Run: func(context.Context) error {
			flaky++ // only one worker runs this job, so no lock needed
			if flaky < 3 {
				return errors.New("smtp timeout")
			}
			return nil
		}},
		{ID: "thumb:9", Run: func(context.Context) error { return errors.New("bad image") }},
	}
	for _, j := range jobs {
		if err := q.Enqueue(j); err != nil {
			fmt.Println("enqueue:", err)
		}
	}
	for _, line := range q.Close() {
		fmt.Println(line)
	}
}`,
    expectedOutput: `context canceled <nil> req-7
email:1 ok after 1 attempt(s)
email:2 ok after 3 attempt(s)
thumb:9 failed: bad image`,
  },
  walkthrough: [
    { lines: [19, 37], text: "The queue is a buffered channel (capacity `size`) and a fixed number of workers started with `wg.Go`. Each worker ranges over the channel until it is closed." },
    { lines: [40, 48], text: "`Enqueue` tries to send and falls into `default` if the buffer is full. The handler can map `ErrQueueFull` to `503 Service Unavailable` instead of piling up goroutines." },
    { lines: [50, 67], text: "Retries with exponential backoff: wait 1 ms, 2 ms, 4 ms between attempts, give up after four. Real code would also stop waiting when `ctx` is cancelled (the exercise does)." },
    { lines: [75, 81], text: "`Close` is the shutdown protocol, called after the last `Enqueue` (a send on a closed channel panics): closing the channel ends each worker's `range` after the queue drains; `Wait` returns when all workers have exited. The log is sorted because workers finish in any order." },
    { lines: [85, 91], text: "A request context is cancelled when its handler returns. `context.WithoutCancel` produces a context whose `Err()` stays nil but which still carries the request ID, which is what a job started from a handler needs." },
    { lines: [93, 113], text: "`email:2` fails twice with a timeout, then succeeds on attempt 3. `thumb:9` fails every time and is reported after four attempts; a durable queue would mark it dead for inspection." },
  ],
  mistakes: [
    {
      title: 'Using the request context in a background goroutine',
      wrong: `func (h *Handler) signup(w http.ResponseWriter, r *http.Request) {
	u := createUser(r)
	go h.mailer.SendWelcome(r.Context(), u) // cancelled as soon as we return
	w.WriteHeader(http.StatusCreated)
}`,
      right: `func (h *Handler) signup(w http.ResponseWriter, r *http.Request) {
	u := createUser(r)
	ctx := context.WithoutCancel(r.Context()) // keep values, drop cancellation
	if err := h.queue.Enqueue(welcomeJob(ctx, u)); err != nil {
		// The user already exists; don't fail the signup over an email.
		h.log.Warn("welcome email not queued", "user", u.ID, "err", err)
	}
	w.WriteHeader(http.StatusCreated)
}`,
      explanation: "The server cancels `r.Context()` when `signup` returns, so the send fails with `context canceled` almost every time. Detach with `context.WithoutCancel` and hand the work to a bounded queue that shutdown can wait for. Here the user row is already written, so a full queue is logged rather than turned into a 503 that would invite the client to sign up again; work that must not be lost belongs in a durable queue written in the same transaction.",
    },
    {
      title: 'Unbounded goroutines per request',
      wrong: `for _, img := range upload.Images {
	go resize(img) // 10,000 images = 10,000 goroutines hammering the CPU and disk
}`,
      right: `for _, img := range upload.Images {
	if err := q.Enqueue(resizeJob(img)); err != nil {
		return err // back-pressure instead of overload
	}
}`,
      explanation: "Goroutines are cheap but the resources they use are not. A fixed pool caps concurrency at what the machine can handle, and a bounded queue turns overload into an explicit error.",
    },
    {
      title: 'Non-idempotent jobs on an at-least-once queue',
      wrong: `func chargeJob(ctx context.Context, o Order) error {
	return payments.Charge(ctx, o.Customer, o.Total) // retried after a crash: charged twice
}`,
      right: `func chargeJob(ctx context.Context, o Order) error {
	// The provider deduplicates requests with the same idempotency key.
	return payments.Charge(ctx, o.Customer, o.Total, "order-"+o.ID)
}`,
      explanation: "If the worker crashes after charging but before marking the job done, the job runs again. Make every job safe to repeat: idempotency keys for external calls, unique constraints for inserts, absolute updates instead of increments.",
    },
  ],
  bestPractices: [
    "Never start background work with a bare `go` in a handler; enqueue it on a bounded queue with a fixed number of workers.",
    "Detach from the request with `context.WithoutCancel`, then add the job's own timeout.",
    "Retry with capped exponential backoff and jitter, and park jobs that keep failing (dead letters) instead of retrying forever.",
    "Use a durable queue (a Postgres table with `SKIP LOCKED`, or a library like River) for work that must survive restarts; enqueue it in the same transaction as the data.",
    "Write every job to be idempotent, and make shutdown drain or hand back in-flight jobs.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'What does this print?',
      code: `package main

import (
	"context"
	"fmt"
)

type key string

func main() {
	parent, cancel := context.WithCancel(context.WithValue(context.Background(), key("user"), "ada"))
	detached := context.WithoutCancel(parent)
	cancel()
	fmt.Println(parent.Err())
	fmt.Println(detached.Err(), detached.Value(key("user")))
	fmt.Println(detached.Done() == nil)
}`,
      answer: `context canceled
<nil> ada
true`,
      explanation: "Cancelling the parent does not reach the detached context: its `Err` is nil and its `Done` channel is nil (it can never be cancelled). Values still flow through it.",
    },
    {
      kind: 'mcq',
      prompt: 'What does `SKIP LOCKED` add to `SELECT ... FOR UPDATE` in a job-claiming query?',
      options: [
        'It skips rows that failed previously',
        'Rows locked by another transaction are skipped instead of waited on, so workers claim different jobs concurrently',
        'It releases the lock as soon as the row is read',
        'It makes the query run without a transaction',
      ],
      answer: 1,
      explanation: "Without it, every worker would queue up behind the first worker's lock on the oldest job. With it, each worker takes the next unlocked row.",
    },
    {
      kind: 'mcq',
      prompt: 'A durable job queue guarantees each job runs...',
      options: ['Exactly once', 'At most once', 'At least once, so jobs must be idempotent', 'Once per worker'],
      answer: 2,
      explanation: "A worker can complete the side effect and crash before recording success, so the job is retried. Exactly-once *effects* come from idempotent jobs, not from the queue.",
    },
    {
      kind: 'findbug',
      prompt: 'This worker pool hangs forever in `wg.Wait()`. A statement is missing; click the line it must be inserted before.',
      code: `jobs := make(chan Job, 100)
var wg sync.WaitGroup
for range 4 {
	wg.Go(func() {
		for j := range jobs {
			process(j)
		}
	})
}
for _, j := range pending {
	jobs <- j
}
wg.Wait()`,
      bugLines: [13],
      explanation: "Nobody closes `jobs`, so each worker's `range` waits for more jobs forever and `wg.Wait` never returns. Add `close(jobs)` after the sending loop, before `wg.Wait()`.",
    },
  ],
  exercises: [
    {
      id: 'l5-background-jobs-ex1',
      title: 'Retry with exponential backoff',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement `Retry(ctx, attempts, base, fn)`:",
        "- Call `fn` up to `attempts` times and return `nil` as soon as it succeeds.\n- Between attempts wait `base`, then `2*base`, then `4*base`, and so on. Do not wait after the final attempt.\n- If `ctx` ends while waiting, return `ctx.Err()` immediately.\n- If every attempt fails, return the **last** error from `fn`.",
        "The tests run inside `synctest.Test`, whose fake clock makes waits instant and exact, so they can check that attempt 4 starts at exactly 7 s (1 + 2 + 4).",
      ),
      starter: `package main

import (
	"context"
	"errors"
	"fmt"
	"time"
)

// Retry calls fn up to attempts times. After a failed attempt it waits
// base, then 2*base, then 4*base... before trying again. It returns nil on
// the first success, ctx.Err() if ctx ends while waiting, and otherwise the
// last error from fn.
func Retry(ctx context.Context, attempts int, base time.Duration, fn func(context.Context) error) error {
	// TODO: loop up to attempts times, wait with exponential backoff between
	// attempts, and stop early if ctx is done.
	return fn(ctx)
}

func main() {
	calls := 0
	err := Retry(context.Background(), 5, time.Millisecond, func(context.Context) error {
		calls++
		if calls < 3 {
			return errors.New("temporary")
		}
		return nil
	})
	fmt.Println(calls, err)
}`,
      solution: `package main

import (
	"context"
	"errors"
	"fmt"
	"time"
)

// Retry calls fn up to attempts times. After a failed attempt it waits
// base, then 2*base, then 4*base... before trying again. It returns nil on
// the first success, ctx.Err() if ctx ends while waiting, and otherwise the
// last error from fn.
func Retry(ctx context.Context, attempts int, base time.Duration, fn func(context.Context) error) error {
	var err error
	delay := base
	for i := range attempts {
		if err = fn(ctx); err == nil {
			return nil
		}
		if i == attempts-1 {
			break
		}
		t := time.NewTimer(delay)
		select {
		case <-ctx.Done():
			t.Stop()
			return ctx.Err()
		case <-t.C:
		}
		delay *= 2
	}
	return err
}

func main() {
	calls := 0
	err := Retry(context.Background(), 5, time.Millisecond, func(context.Context) error {
		calls++
		if calls < 3 {
			return errors.New("temporary")
		}
		return nil
	})
	fmt.Println(calls, err)
}`,
      hints: [
        "Loop `for i := range attempts`; call `fn` and return nil on success; `break` without waiting when `i == attempts-1`.",
        "Wait with `t := time.NewTimer(delay)` and a `select` on `<-ctx.Done()` and `<-t.C`; `time.Sleep` cannot be interrupted by the context.",
        "Double `delay` after each wait, and keep the latest error in a variable declared before the loop.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"context"
	"errors"
	"testing"
	"testing/synctest"
	"time"
)

func TestBackoffDoubles(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		start := time.Now()
		var at []time.Duration
		err := Retry(context.Background(), 5, time.Second, func(context.Context) error {
			at = append(at, time.Since(start))
			if len(at) < 4 {
				return errors.New("temporary")
			}
			return nil
		})
		if err != nil {
			t.Fatalf("Retry = %v, want nil after the 4th attempt succeeds", err)
		}
		want := []time.Duration{0, time.Second, 3 * time.Second, 7 * time.Second}
		if len(at) != len(want) {
			t.Fatalf("fn called %d times, want %d", len(at), len(want))
		}
		for i := range want {
			if at[i] != want[i] {
				t.Fatalf("attempt %d started at %v, want %v (waits 1s, 2s, 4s)", i+1, at[i], want[i])
			}
		}
	})
}

func TestGivesUpWithLastError(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		calls := 0
		last := errors.New("still down")
		err := Retry(context.Background(), 3, time.Second, func(context.Context) error {
			calls++
			if calls == 3 {
				return last
			}
			return errors.New("down")
		})
		if calls != 3 {
			t.Fatalf("fn called %d times, want 3", calls)
		}
		if !errors.Is(err, last) {
			t.Fatalf("Retry = %v, want the last error %v", err, last)
		}
	})
}

func TestStopsWhenContextEnds(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		ctx, cancel := context.WithTimeout(context.Background(), 1500*time.Millisecond)
		defer cancel()
		start := time.Now()
		calls := 0
		err := Retry(ctx, 10, time.Second, func(context.Context) error {
			calls++
			return errors.New("down")
		})
		if !errors.Is(err, context.DeadlineExceeded) {
			t.Fatalf("Retry = %v, want context.DeadlineExceeded", err)
		}
		if calls != 2 {
			t.Fatalf("fn called %d times, want 2 (at 0s and 1s; the 2s wait is cut short)", calls)
		}
		if d := time.Since(start); d != 1500*time.Millisecond {
			t.Fatalf("Retry returned after %v, want 1.5s (as soon as ctx ended)", d)
		}
	})
}` },
      expectedOutputDescription: 'All three tests pass: doubling waits, the last error after giving up, and an immediate return when the context ends.',
    },
    {
      id: 'l5-background-jobs-ex2',
      title: 'Fix the leaking worker pool',
      kind: 'debug',
      difficulty: 'medium',
      prompt: md(
        "`Process` fans items out to workers and returns the first error. It produces the right answers, but it **leaks goroutines**: some are still blocked after it returns. In a server that calls it per request, they pile up until the process runs out of memory.",
        "Find both leaks and fix them so that no goroutine is left blocked, whether `Process` succeeds or returns early with an error. The tests run inside `synctest.Test`, which fails if any goroutine started by the test is still blocked when it finishes.",
      ),
      starter: `package main

import (
	"errors"
	"fmt"
)

// Process runs fn over items with a fixed number of workers and returns the
// first error it sees (or nil). It must not leave any goroutine running.
func Process(items []int, workers int, fn func(int) error) error {
	jobs := make(chan int)
	errs := make(chan error)

	for range workers {
		go func() {
			for it := range jobs {
				errs <- fn(it)
			}
		}()
	}

	go func() {
		for _, it := range items {
			jobs <- it
		}
	}()

	for range items {
		if err := <-errs; err != nil {
			return err
		}
	}
	return nil
}

func main() {
	err := Process([]int{1, 2, 3, 4}, 2, func(n int) error {
		if n == 3 {
			return errors.New("item 3 failed")
		}
		return nil
	})
	fmt.Println(err)
}`,
      solution: `package main

import (
	"errors"
	"fmt"
)

// Process runs fn over items with a fixed number of workers and returns the
// first error it sees (or nil). It must not leave any goroutine running.
func Process(items []int, workers int, fn func(int) error) error {
	jobs := make(chan int)
	errs := make(chan error, len(items)) // room for every result: workers never block
	done := make(chan struct{})
	defer close(done) // tells the feeder to stop if we return early

	for range workers {
		go func() {
			for it := range jobs {
				errs <- fn(it)
			}
		}()
	}

	go func() {
		defer close(jobs) // lets the workers' range loops end
		for _, it := range items {
			select {
			case jobs <- it:
			case <-done:
				return
			}
		}
	}()

	for range items {
		if err := <-errs; err != nil {
			return err
		}
	}
	return nil
}

func main() {
	err := Process([]int{1, 2, 3, 4}, 2, func(n int) error {
		if n == 3 {
			return errors.New("item 3 failed")
		}
		return nil
	})
	fmt.Println(err)
}`,
      hints: [
        "Even on success, what ends the workers' `for it := range jobs` loops? Something has to `close(jobs)` after the last item is sent.",
        "On an early `return err`, workers may be stuck sending on the unbuffered `errs`, and the feeder stuck sending on `jobs`. Give `errs` room for every result.",
        "Let the feeder stop early: `defer close(done)` in `Process`, and in the feeder `select` between `jobs <- it` and `<-done`, with `defer close(jobs)`.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"errors"
	"sync/atomic"
	"testing"
	"testing/synctest"
)

// synctest.Test fails the test if any goroutine started inside it is still
// blocked when the test function returns, so leaks are caught deterministically.

func TestAllItemsProcessed(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		var n atomic.Int32
		items := []int{1, 2, 3, 4, 5, 6, 7, 8, 9, 10}
		if err := Process(items, 3, func(int) error { n.Add(1); return nil }); err != nil {
			t.Fatalf("Process = %v, want nil", err)
		}
		if n.Load() != 10 {
			t.Fatalf("processed %d items, want 10", n.Load())
		}
	})
}

func TestReturnsFirstErrorWithoutLeaking(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		boom := errors.New("boom")
		items := make([]int, 50)
		for i := range items {
			items[i] = i
		}
		err := Process(items, 4, func(n int) error {
			if n == 5 {
				return boom
			}
			return nil
		})
		if !errors.Is(err, boom) {
			t.Fatalf("Process = %v, want %v", err, boom)
		}
	})
}` },
      expectedOutputDescription: 'Both tests pass with no goroutines left blocked in the synctest bubble.',
    },
  ],
  summary: [
    'A bare `go work(r.Context())` is cancelled with the request and is unbounded, unretried and invisible.',
    'context.WithoutCancel keeps request values but drops cancellation; add the job its own timeout.',
    'An in-process queue is a buffered channel, N workers, close + WaitGroup for shutdown, and a non-blocking Enqueue.',
    'Durable jobs live in a table claimed with FOR UPDATE SKIP LOCKED; enqueue them in the same transaction as the data.',
    'Queues deliver at least once: make jobs idempotent and retry with capped, jittered backoff.',
  ],
  furtherReading: [
    { title: 'context.WithoutCancel', url: 'https://pkg.go.dev/context#WithoutCancel', kind: 'package' },
    { title: 'Go blog: Go Concurrency Patterns: Pipelines and cancellation', url: 'https://go.dev/blog/pipelines', kind: 'blog' },
    { title: 'PostgreSQL docs: The Locking Clause (SKIP LOCKED)', url: 'https://www.postgresql.org/docs/current/sql-select.html#SQL-FOR-UPDATE-SHARE', kind: 'official' },
    { title: 'River: a Postgres job queue for Go', url: 'https://riverqueue.com/docs', kind: 'official' },
  ],
  thinking: {
    model:
      'A background job is work whose owner is not the request. Before writing `go`, decide who owns it now: how long it may run, who retries it, who stops it at shutdown, and whether it survives a crash.',
    questions: [
      'Must this work survive a crash or a deploy, or is losing it acceptable?',
      'What cancels it, given the request context dies when the response is sent?',
      'What bounds how many run at once?',
      'What happens if it fails, and what if it runs twice?',
      'How will anyone know it failed?',
    ],
    approach: [
      'Classify the job: best-effort (in-process) or must-happen (durable table or queue).',
      'For in-process work, use a bounded queue with a fixed worker pool and a clean stop on shutdown.',
      'Give each job a context from context.WithoutCancel plus its own timeout.',
      'For durable work, insert the job in the same transaction as the data and claim it with FOR UPDATE SKIP LOCKED.',
      'Make the job idempotent, retry with capped jittered backoff, and expose queue depth and failures as metrics.',
    ],
    rulesOfThumb: [
      'A bare `go f()` in a handler is a bug until proven otherwise.',
      'If losing the work would cause a support ticket, it needs durable storage.',
      'Queues deliver at least once; design every job to be safe to run twice.',
    ],
    misconceptions: [
      {
        myth: 'Passing r.Context() to the goroutine is the right thing.',
        reality: 'That context is cancelled as soon as the handler returns, so the job is killed mid-way.',
      },
    ],
    models: ['one-owner-per-resource', 'assume-it-happens-twice', 'what-if-it-fails'],
  },
}
