import type { Lesson } from '../../../types/content.ts'
import { fence, go, list, md } from './md-l7b.ts'

export const lesson: Lesson = {
  id: 'l7-distributed-failure',
  moduleId: 'l7-m08-distributed-systems',
  title: 'Designing for partial failure',
  minutes: 16,
  glossary: ['sd-partial-failure', 'sd-retry', 'sd-exponential-backoff', 'sd-jitter', 'sd-idempotency-key', 'sd-timeout', 'sd-retry-storm'],
  objectives: [
    'Explain partial failure and why a timeout cannot tell you whether a remote call happened',
    'Put a deadline on every remote call with context',
    'Implement retries with capped exponential backoff and full jitter, deterministically testable',
    'Decide which errors are safe to retry and why retries require idempotent operations',
  ],
  skills: ['distributed', 'reliability', 'concurrency'],
  intro: md(
    "In one process a function call either returns or the whole program dies. Between services there is a third outcome: **partial failure**. The request may be lost on the way, the server may crash halfway, or the reply may be lost on the way back. From the caller's side all three look the same: silence.",
    "Go gives you the building blocks to handle this explicitly: `context` deadlines bound how long you wait, errors carry *what kind* of failure happened, and small functions like a retrier can be tested with injected randomness and sleep. This lesson builds the core loop every resilient client needs: **timeout, classify, back off with jitter, retry, give up**.",
  ),
  analogy: md(
    "You post a letter asking your bank to transfer money and hear nothing back. Was the letter lost, did the bank process it and lose the reply, or is it still in a queue? Sending a second letter is safe only if the bank recognises duplicates (a reference number on the letter). And if everyone whose letter went unanswered re-sends at exactly 9:00 the next morning, the bank's mailroom drowns. Jitter is everyone picking a random time instead.",
  ),
  visual: {
    spec: { kind: 'dist', props: { experiment: 'retries' } },
    caption: md(
      "A simulation of clients retrying against a struggling service. Compare immediate retries, fixed delays and exponential backoff with jitter: synchronized retries arrive in waves and keep the server overloaded, while jittered backoff spreads them out. It is a model with stated assumptions, not a measurement.",
    ),
  },
  internals: md(
    "### What a timeout tells you",
    "A timeout means *you stopped waiting*, not that the operation failed. The server may still complete the work. That is why retries and **idempotency** are inseparable: retrying a non-idempotent call (charge a card, append a row) after a timeout can do it twice. Make the operation idempotent (a client-generated idempotency key the server deduplicates on) or don't retry it automatically.",
    "### Classify before you retry",
    list(
      "**Retry**: timeouts, connection refused/reset, HTTP 503, 429 (honour `Retry-After`), gRPC `UNAVAILABLE`.",
      "**Don't retry**: validation errors (400, `INVALID_ARGUMENT`), auth failures, 404, anything that will fail identically next time.",
      "**Depends**: HTTP 500 and gRPC `DEADLINE_EXCEEDED`: only if the operation is idempotent and the caller's overall deadline has room.",
    ),
    "In Go, express the class with a sentinel or type the retrier can test with `errors.Is` / `errors.As`, so wrapping with `%w` keeps it visible.",
    "### Exponential backoff with full jitter",
    "Wait `rand(0, min(cap, base·2^attempt))` before retry *attempt*. Exponential growth gives a struggling dependency room to recover; the cap bounds the worst wait; **full jitter** (a uniformly random fraction of the ceiling) de-synchronises clients that failed at the same moment. The AWS Architecture Blog's analysis found full jitter does about as well as more elaborate schemes with less work for the server.",
    "### Deadlines bound everything",
    "Retries happen *inside* the caller's deadline, not on top of it. Pass the same `ctx` to every attempt and make the sleep select on `ctx.Done()`, so a cancelled request stops retrying immediately. `context.WithTimeout` on a context that already has an earlier deadline keeps the earlier one: deadlines only shrink as they propagate.",
    "### What Go itself guarantees",
    "Nothing here is language-level: `context`, `errors.Is`, `time.Duration` are standard library. `net/http`'s client has no automatic retries for your requests (its `Transport` only retries some idempotent requests on a reused connection that failed before any response, an implementation detail you should not rely on).",
  ),
  deepDive: md(
    "### A sleep that respects cancellation",
    fence(go`func sleepCtx(ctx context.Context, d time.Duration) error {
	t := time.NewTimer(d)
	defer t.Stop()
	select {
	case <-t.C:
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}`),
    "Production code injects this as the `Sleep` function; tests inject one that records the duration and returns immediately.",
    "### Retry amplification",
    "If each of three layers retries 3 times, one user request can become 3 × 3 × 3 = 27 calls to the bottom service, exactly when it is least able to handle them. Retry at **one** layer (usually the one closest to the user that knows the deadline), or use a retry *budget* (for example, retries may be at most 10% of requests). The resilient-clients lesson in module 11 builds that budget.",
  ),
  example: {
    runnable: true,
    code: go`package main

import (
	"context"
	"errors"
	"fmt"
	"time"
)

var errUnavailable = errors.New("unavailable")
var errBadRequest = errors.New("bad request")

type Retrier struct {
	Base, Max time.Duration
	Attempts  int
	Rand      func() float64 // in [0,1); injected so tests are deterministic
	Sleep     func(context.Context, time.Duration) error
}

func (r Retrier) backoff(attempt int) time.Duration {
	d := r.Base << attempt // Base * 2^attempt
	if d > r.Max || d <= 0 {
		d = r.Max
	}
	return time.Duration(r.Rand() * float64(d)) // full jitter
}

func (r Retrier) Do(ctx context.Context, op func(context.Context) error) error {
	var err error
	for attempt := 0; attempt < r.Attempts; attempt++ {
		if err = op(ctx); err == nil || !errors.Is(err, errUnavailable) {
			return err
		}
		if attempt == r.Attempts-1 {
			break
		}
		wait := r.backoff(attempt)
		fmt.Printf("attempt %d failed (%v), waiting %v\n", attempt+1, err, wait)
		if err := r.Sleep(ctx, wait); err != nil {
			return err
		}
	}
	return fmt.Errorf("giving up after %d attempts: %w", r.Attempts, err)
}

func main() {
	seq, i := []float64{0.5, 0.25, 0.9, 0.1}, 0
	r := Retrier{
		Base: 100 * time.Millisecond, Max: time.Second, Attempts: 4,
		Rand:  func() float64 { i++; return seq[(i-1)%len(seq)] },
		Sleep: func(context.Context, time.Duration) error { return nil },
	}

	calls := 0
	flaky := func(context.Context) error {
		calls++
		if calls < 3 {
			return errUnavailable
		}
		return nil
	}
	err := r.Do(context.Background(), flaky)
	fmt.Println("result:", err, "calls:", calls)

	bad := func(context.Context) error { return errBadRequest }
	fmt.Println("result:", r.Do(context.Background(), bad))

	down := func(context.Context) error { return errUnavailable }
	fmt.Println("result:", r.Do(context.Background(), down))
}`,
    expectedOutput: `attempt 1 failed (unavailable), waiting 50ms
attempt 2 failed (unavailable), waiting 50ms
result: <nil> calls: 3
result: bad request
attempt 1 failed (unavailable), waiting 90ms
attempt 2 failed (unavailable), waiting 20ms
attempt 3 failed (unavailable), waiting 200ms
result: giving up after 4 attempts: unavailable`,
  },
  walkthrough: [
    { lines: [10, 11], text: "Two error classes: `errUnavailable` is transient and worth retrying, `errBadRequest` is permanent." },
    { lines: [13, 18], text: "Randomness and sleeping are **fields**, not hard-coded calls to `math/rand` and `time.Sleep`. Production wires real ones; this program (and tests) wire deterministic ones." },
    { lines: [20, 26], text: "Ceiling = `Base << attempt` (100ms, 200ms, 400ms…), capped at `Max`. `d <= 0` guards against shift overflow at huge attempt counts. Full jitter multiplies by a random fraction." },
    { lines: [28, 33], text: "Each attempt gets the same `ctx`. A success or a non-transient error returns immediately: retrying `bad request` would just fail again." },
    { lines: [34, 41], text: "No sleep after the final attempt. The sleep takes `ctx` so a cancelled caller stops waiting." },
    { lines: [43, 43], text: "Wrapping with `%w` keeps the last cause inspectable with `errors.Is`." },
    { lines: [47, 52], text: "The scripted random values 0.5, 0.25, 0.9, 0.1 make waits predictable: 100ms·0.5 = 50ms, 200ms·0.25 = 50ms, then 100ms·0.9 = 90ms, 200ms·0.1 = 20ms, 400ms·0.5 = 200ms." },
    { lines: [54, 70], text: "Three scenarios: flaky (succeeds on call 3), permanently bad (one call), and down (four calls, then give up)." },
  ],
  mistakes: [
    {
      title: 'Retrying every error',
      wrong: go`for i := 0; i < 5; i++ {
	if err = call(ctx); err == nil {
		return nil
	}
	time.Sleep(time.Second)
}`,
      right: go`for i := 0; i < 5; i++ {
	err = call(ctx)
	if err == nil || !isRetryable(err) {
		return err
	}
	if err := sleepCtx(ctx, backoff(i)); err != nil {
		return err
	}
}`,
      explanation: "Retrying a 400 or a permission error wastes five round trips and delays the real error. The fixed `time.Sleep` also ignores cancellation and synchronises every client into waves.",
    },
    {
      title: 'Retrying a non-idempotent operation after a timeout',
      wrong: go`// POST /payments with no idempotency key, retried on timeout
err := retry(ctx, func(ctx context.Context) error { return charge(ctx, card, 4999) })`,
      right: go`key := newIdempotencyKey() // generated once, reused on every attempt
err := retry(ctx, func(ctx context.Context) error { return charge(ctx, key, card, 4999) })`,
      explanation: "The first attempt may have succeeded and only its reply was lost. Without a key the server can't tell a retry from a new payment, so the customer is charged twice. Generate the key **outside** the retry loop.",
    },
    {
      title: 'Creating a fresh timeout per attempt from context.Background()',
      wrong: go`for i := range 3 {
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	err = call(ctx)
	cancel()
	// ...
}`,
      right: go`for i := range 3 {
	attemptCtx, cancel := context.WithTimeout(ctx, 2*time.Second) // derived from the caller
	err = call(attemptCtx)
	cancel()
	// ...
}`,
      explanation: "Starting from `Background()` discards the caller's deadline and cancellation: a user who gave up 5 seconds ago still has three 2-second attempts running on their behalf. Derive per-attempt timeouts from the incoming `ctx`.",
    },
  ],
  bestPractices: [
    "Every remote call gets a deadline, derived from the incoming request's `ctx`.",
    "Classify errors with `errors.Is`/`errors.As` and retry only transient ones.",
    "Use capped exponential backoff with full jitter, and cap total attempts.",
    "Only retry idempotent operations, or make them idempotent with a client-generated key.",
    "Inject randomness and sleep so retry logic is unit-tested without real time.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'Capped exponential ceilings (no jitter yet). What is printed?',
      code: go`package main

import (
	"fmt"
	"time"
)

func main() {
	base, max := 50*time.Millisecond, time.Second
	for attempt := range 6 {
		d := base << attempt
		if d > max {
			d = max
		}
		fmt.Print(d, " ")
	}
	fmt.Println()
}`,
      answer: '50ms 100ms 200ms 400ms 800ms 1s',
      explanation: "`base << attempt` doubles: 50, 100, 200, 400, 800ms, then 1600ms is capped at 1s. `time.Duration`'s `String` method prints `50ms` and `1s`.",
    },
    {
      kind: 'mcq',
      prompt: 'A call to the payments service times out after 2 s. What do you actually know?',
      options: [
        'The payment failed and can safely be retried',
        'The payment succeeded but the reply was slow',
        'Only that no reply arrived within 2 s: the payment may or may not have happened',
        'The payments service is down',
      ],
      answer: 2,
      explanation: "A timeout is the caller giving up. The request may be lost, still running, or done with the reply lost. Safe retries need idempotency.",
    },
    {
      kind: 'mcq',
      prompt: 'Why add jitter to exponential backoff?',
      options: [
        'It makes each retry faster on average',
        'It de-synchronises clients that failed together so retries do not arrive in waves',
        'It is required by the HTTP specification',
        'It lets you skip the maximum delay cap',
      ],
      answer: 1,
      explanation: "Without jitter, every client that failed at time t retries at t+100ms, t+300ms, … together, recreating the overload that caused the failure.",
    },
    {
      kind: 'findbug',
      prompt: 'This retry loop keeps running long after the user cancelled the request. Click the culprit line.',
      code: go`func fetch(ctx context.Context, url string) ([]byte, error) {
	var lastErr error
	for i := range 4 {
		body, err := get(ctx, url)
		if err == nil {
			return body, nil
		}
		lastErr = err
		time.Sleep(backoff(i))
	}
	return nil, lastErr
}`,
      bugLines: [9],
      explanation: "`time.Sleep` ignores `ctx`. Use a timer in a `select` with `ctx.Done()` and return `ctx.Err()` when the caller cancels.",
    },
  ],
  exercises: [
    {
      id: 'l7-distributed-failure-ex1',
      title: 'Backoff with full jitter and a retry loop',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "Implement two functions:",
        list(
          "`Backoff(attempt, base, max, rnd)`: the ceiling is `base·2^attempt` capped at `max` (also when the shift overflows for large `attempt`); return `rnd() × ceiling`.",
          "`Retry(ctx, attempts, base, max, rnd, sleep, op)`: call `op` up to `attempts` times. Return `nil` on success and return a non-transient error (one that doesn't wrap `ErrTransient`) immediately. Between attempts call `sleep(ctx, Backoff(i, ...))` (not after the last one), and return its error if it fails. Before each attempt, return `ctx.Err()` if the context is already done. If all attempts fail, return the last error.",
        ),
        "The tests inject `rnd` and `sleep`, so no real time passes.",
      ),
      starter: go`package main

import (
	"context"
	"errors"
	"fmt"
	"time"
)

// ErrTransient marks failures worth retrying (timeouts, 503s, dropped connections).
var ErrTransient = errors.New("transient")

// Backoff returns the wait before retry number attempt (0-based):
// full jitter over min(max, base*2^attempt).
func Backoff(attempt int, base, max time.Duration, rnd func() float64) time.Duration {
	// TODO: compute the capped exponential ceiling (beware overflow for large attempt)
	// and return rnd() * ceiling.
	return 0
}

// Retry calls op up to attempts times. It retries only errors that wrap
// ErrTransient, waits Backoff(i, ...) between tries using sleep, and stops
// early if ctx is done.
func Retry(ctx context.Context, attempts int, base, max time.Duration,
	rnd func() float64, sleep func(context.Context, time.Duration) error,
	op func(context.Context) error) error {
	// TODO: loop, classify errors, back off, respect ctx.
	return op(ctx)
}

func main() {
	half := func() float64 { return 0.5 }
	for i := range 5 {
		fmt.Println(Backoff(i, 100*time.Millisecond, time.Second, half))
	}
}`,
      solution: go`package main

import (
	"context"
	"errors"
	"fmt"
	"time"
)

// ErrTransient marks failures worth retrying (timeouts, 503s, dropped connections).
var ErrTransient = errors.New("transient")

// Backoff returns the wait before retry number attempt (0-based):
// full jitter over min(max, base*2^attempt).
func Backoff(attempt int, base, max time.Duration, rnd func() float64) time.Duration {
	ceil := max
	if attempt < 62 {
		if d := base << attempt; d > 0 && d < max {
			ceil = d
		}
	}
	return time.Duration(rnd() * float64(ceil))
}

// Retry calls op up to attempts times. It retries only errors that wrap
// ErrTransient, waits Backoff(i, ...) between tries using sleep, and stops
// early if ctx is done.
func Retry(ctx context.Context, attempts int, base, max time.Duration,
	rnd func() float64, sleep func(context.Context, time.Duration) error,
	op func(context.Context) error) error {
	var err error
	for i := 0; i < attempts; i++ {
		if cerr := ctx.Err(); cerr != nil {
			return cerr
		}
		err = op(ctx)
		if err == nil || !errors.Is(err, ErrTransient) {
			return err
		}
		if i < attempts-1 {
			if serr := sleep(ctx, Backoff(i, base, max, rnd)); serr != nil {
				return serr
			}
		}
	}
	return err
}

func main() {
	half := func() float64 { return 0.5 }
	for i := range 5 {
		fmt.Println(Backoff(i, 100*time.Millisecond, time.Second, half))
	}
}`,
      hints: [
        "`base << attempt` can overflow to zero or a negative value once `attempt` is large; check `attempt < 62` and `d > 0` before trusting it.",
        "Use `errors.Is(err, ErrTransient)` so wrapped errors (`fmt.Errorf(\"...: %w\", ErrTransient)`) are recognised.",
        "Check `ctx.Err()` at the top of each loop iteration; skip the sleep when `i == attempts-1`.",
      ],
      check: { type: 'test', testCode: go`package main

import (
	"context"
	"errors"
	"fmt"
	"testing"
	"time"
)

func one() float64 { return 1 }

func TestBackoffGrowsAndCaps(t *testing.T) {
	base, max := 100*time.Millisecond, time.Second
	want := []time.Duration{100 * time.Millisecond, 200 * time.Millisecond, 400 * time.Millisecond, 800 * time.Millisecond, time.Second, time.Second}
	for i, w := range want {
		if got := Backoff(i, base, max, one); got != w {
			t.Errorf("Backoff(%d) with rnd=1 = %v, want %v", i, got, w)
		}
	}
	if got := Backoff(70, base, max, one); got != max {
		t.Errorf("Backoff(70) = %v, want the cap %v (watch out for shift overflow)", got, max)
	}
	if got := Backoff(3, base, max, func() float64 { return 0.25 }); got != 200*time.Millisecond {
		t.Errorf("Backoff(3) with rnd=0.25 = %v, want 200ms (full jitter: rnd * ceiling)", got)
	}
}

func TestRetry(t *testing.T) {
	var waits []time.Duration
	sleep := func(_ context.Context, d time.Duration) error { waits = append(waits, d); return nil }
	calls := 0
	op := func(context.Context) error {
		calls++
		if calls < 3 {
			return fmt.Errorf("call %d: %w", calls, ErrTransient)
		}
		return nil
	}
	if err := Retry(context.Background(), 5, 100*time.Millisecond, time.Second, one, sleep, op); err != nil {
		t.Fatalf("Retry = %v, want nil after the third call succeeds", err)
	}
	if calls != 3 || len(waits) != 2 || waits[0] != 100*time.Millisecond || waits[1] != 200*time.Millisecond {
		t.Fatalf("calls=%d waits=%v, want 3 calls and waits [100ms 200ms]", calls, waits)
	}

	permanent := errors.New("invalid argument")
	calls = 0
	err := Retry(context.Background(), 5, time.Millisecond, time.Second, one, sleep, func(context.Context) error { calls++; return permanent })
	if !errors.Is(err, permanent) || calls != 1 {
		t.Fatalf("permanent error: err=%v calls=%d, want the error after exactly 1 call", err, calls)
	}

	calls, waits = 0, nil
	err = Retry(context.Background(), 3, time.Millisecond, time.Second, one, sleep, func(context.Context) error { calls++; return ErrTransient })
	if !errors.Is(err, ErrTransient) || calls != 3 || len(waits) != 2 {
		t.Fatalf("always failing: err=%v calls=%d waits=%d, want ErrTransient, 3 calls, 2 waits (no wait after the last)", err, calls, len(waits))
	}

	ctx, cancel := context.WithCancel(context.Background())
	calls = 0
	err = Retry(ctx, 5, time.Millisecond, time.Second, one, sleep, func(context.Context) error { calls++; cancel(); return ErrTransient })
	if !errors.Is(err, context.Canceled) || calls != 1 {
		t.Fatalf("cancelled ctx: err=%v calls=%d, want context.Canceled after 1 call", err, calls)
	}
}` },
      expectedOutputDescription: '`TestBackoffGrowsAndCaps` and `TestRetry` pass.',
    },
  ],
  summary: [
    'Remote calls can fail partially: a timeout does not tell you whether the work happened.',
    'Bound every call with a context deadline derived from the caller.',
    'Retry only transient errors, with capped exponential backoff and full jitter.',
    'Retries are only safe for idempotent operations; use idempotency keys otherwise.',
    'Inject randomness and sleep so retry logic is deterministic under test.',
  ],
  furtherReading: [
    { title: 'AWS Architecture Blog: Exponential Backoff And Jitter', url: 'https://aws.amazon.com/blogs/architecture/exponential-backoff-and-jitter/', kind: 'blog' },
    { title: 'Google SRE book: Addressing Cascading Failures', url: 'https://sre.google/sre-book/addressing-cascading-failures/', kind: 'book', note: 'Retry amplification, deadlines and load.' },
    { title: 'Stripe: Designing robust and predictable APIs with idempotency', url: 'https://stripe.com/blog/idempotency', kind: 'blog' },
    { title: 'Package context', url: 'https://pkg.go.dev/context', kind: 'package' },
  ],
  thinking: {
    model:
      "A remote call has three outcomes, not two: it worked, it failed, or you don't know. A timeout is the \"don't know\" case, so every retry decision rests on one question: is it safe if the first attempt actually happened?",
    questions: [
      "What is this call's deadline, and is it derived from the caller's context?",
      'Which errors are transient (unavailable, timed out) and which are permanent (invalid, not found)?',
      'If this request ran twice, what would happen?',
      'How much load can all clients retrying together add during an outage?',
      'When do we give up, and what does the user see then?',
    ],
    approach: [
      "Derive each call's context from the incoming one, with a timeout inside the remaining budget.",
      'Classify the error: retry only transient ones, and stop on permanent errors or a cancelled parent context.',
      'Make the operation idempotent, for example with an idempotency key, before allowing retries after timeouts.',
      'Back off exponentially with a cap and full jitter, and limit total attempts.',
      'Inject sleep and randomness so tests can assert the exact retry schedule.',
    ],
    rulesOfThumb: [
      'Every remote call gets a deadline, with no exceptions.',
      'Two or three attempts are usually enough; more mostly adds load during outages.',
      'Retry at one layer only, because retries at every layer multiply.',
      'Full jitter beats fixed backoff because it spreads clients out in time.',
    ],
    misconceptions: [
      {
        myth: 'A timeout means the request failed.',
        reality: 'It means you stopped waiting; the server may have done the work anyway.',
      },
      {
        myth: 'More retries always make a system more reliable.',
        reality: 'Uncapped, unjittered retries can turn a brief slowdown into an overload that keeps the service down.',
      },
    ],
    models: ['what-if-it-fails', 'assume-it-happens-twice', 'blast-radius'],
  },
}
