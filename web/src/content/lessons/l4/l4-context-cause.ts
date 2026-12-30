import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l4c.ts'

const traceCode = `package main

import (
	"context"
	"errors"
	"fmt"
)

var ErrShutdown = errors.New("shutting down")

func main() {
	parent, cancel := context.WithCancelCause(context.Background())
	child, stop := context.WithCancel(parent)
	defer stop()
	cancel(ErrShutdown)
	fmt.Println(child.Err())
	fmt.Println(context.Cause(child))
}`

const P = 'parentCtx'
const C = 'childCtx'
const pObj = (err: string, cause: string, done: string, children: string, changed = false) => ({
  id: P,
  label: '*context.cancelCtx (parent)',
  fields: [
    { name: 'done', type: 'chan struct{}', value: done, changed },
    { name: 'err', type: 'error', value: err, changed },
    { name: 'cause', type: 'error', value: cause, changed },
    { name: 'children', type: 'map', value: children, changed },
  ],
})
const cObj = (err: string, cause: string, done: string, changed = false) => ({
  id: C,
  label: '*context.cancelCtx (child)',
  fields: [
    { name: 'done', type: 'chan struct{}', value: done, changed },
    { name: 'err', type: 'error', value: err, changed },
    { name: 'cause', type: 'error', value: cause, changed },
  ],
})
const mainF = (withChild: boolean, changed: 'p' | 'c' | '' = '') => ({
  func: 'main',
  vars: [
    { name: 'parent', type: 'context.Context', value: '0xc000100000', pointsTo: P, changed: changed === 'p' },
    ...(withChild ? [{ name: 'child', type: 'context.Context', value: '0xc000100080', pointsTo: C, changed: changed === 'c' }] : []),
  ],
  deferred: withChild ? ['stop()'] : [],
})

export const lesson: Lesson = {
  id: 'l4-context-cause',
  moduleId: 'l4-m26-context-cancellation',
  title: 'Cancellation causes and AfterFunc',
  minutes: 12,
  glossary: ['context', 'errors-is', 'errgroup'],
  objectives: [
    'Record why a context was cancelled with context.WithCancelCause (Go 1.20) and read it with context.Cause',
    'Explain how a cause propagates to child contexts and why ctx.Err() stays context.Canceled',
    'Run cleanup when a context is cancelled with context.AfterFunc (Go 1.21) and use its stop function correctly',
    'Interrupt blocking calls that do not accept a context by closing the underlying resource',
  ],
  skills: ['concurrency', 'backend', 'errors'],
  intro: md(
    "`ctx.Err()` only ever says *that* a context ended: `context.Canceled` or `context.DeadlineExceeded`. In a large program that's often not enough. Was the request cancelled because the client disconnected, because the server is shutting down, or because a sibling task failed? Logs that say \"context canceled\" for all three are painful to debug.",
    "Go 1.20 added **causes**. `ctx, cancel := context.WithCancelCause(parent)` gives you a `cancel func(cause error)`. Call `cancel(ErrShutdown)` and anyone holding the context, or any context derived from it, can ask `context.Cause(ctx)` and get `ErrShutdown`. `ctx.Err()` still returns `context.Canceled`, so existing code keeps working.",
    "Go 1.21 added `context.AfterFunc(ctx, f)`, which runs `f` in its own goroutine once `ctx` is cancelled. It is the clean way to tie a resource's lifetime to a context, most usefully to **unblock** calls that don't take a context at all, by closing the thing they're blocked on.",
  ),
  analogy: md(
    "`ctx.Err()` is a flight board that says \"CANCELLED\". `context.Cause` is the gate agent who tells you *why*: weather, crew, or a technical fault, which decides whether you rebook or go home. `AfterFunc` is the standing instruction to the hotel: \"if my flight is cancelled, keep my room\", carried out automatically without you watching the board.",
  ),
  visual: {
    spec: {
      kind: 'exec',
      props: {
        title: 'A cause flows from parent to child',
        code: traceCode,
        steps: [
          { line: 12, note: '`WithCancelCause` creates a cancellable context. Its `done` channel is created lazily and its `err` and `cause` are nil while it is live.', frames: [mainF(false, 'p')], heap: [pObj('nil', 'nil', 'open', '{}', true)] },
          { line: 13, note: '`WithCancel(parent)` creates a child and registers it in the parent\'s `children` set. That registration is how cancellation will reach it.', frames: [mainF(true, 'c')], heap: [pObj('nil', 'nil', 'open', '{child}', true), cObj('nil', 'nil', 'open', true)] },
          { line: 14, note: '`defer stop()` is registered: the child must be cancelled by whoever created it, even if the parent also does it.', frames: [mainF(true)], heap: [pObj('nil', 'nil', 'open', '{child}'), cObj('nil', 'nil', 'open')] },
          { line: 15, note: '`cancel(ErrShutdown)`: the parent stores `err = context.Canceled` and `cause = ErrShutdown`, closes `done`, then cancels each child **with the same cause**, and clears its children set.', frames: [mainF(true)], heap: [pObj('context.Canceled', 'ErrShutdown', 'closed', '{}', true), cObj('context.Canceled', 'ErrShutdown', 'closed', true)] },
          { line: 16, note: '`child.Err()` is still the generic `context.Canceled`, so code that only checks `Err` behaves as before.', frames: [mainF(true)], heap: [pObj('context.Canceled', 'ErrShutdown', 'closed', '{}'), cObj('context.Canceled', 'ErrShutdown', 'closed')], output: 'context canceled\n' },
          { line: 17, note: '`context.Cause(child)` returns the specific reason, inherited from the parent.', frames: [mainF(true)], heap: [pObj('context.Canceled', 'ErrShutdown', 'closed', '{}'), cObj('context.Canceled', 'ErrShutdown', 'closed')], output: 'context canceled\nshutting down\n' },
          { line: 18, note: 'On return the deferred `stop()` runs. The child is already cancelled, so it does nothing: cancel functions are idempotent.', frames: [mainF(true)], heap: [pObj('context.Canceled', 'ErrShutdown', 'closed', '{}'), cObj('context.Canceled', 'ErrShutdown', 'closed')], output: 'context canceled\nshutting down\n' },
        ],
      },
    },
    caption: md(
      "The boxes show the real unexported fields of `context.cancelCtx` in Go 1.27 (simplified: the mutex and embedded parent are omitted, and `done` and `err` are really stored in `atomic.Value`s). They are an implementation detail; you only use `Err`, `Done` and `context.Cause`. Addresses are illustrative.",
    ),
  },
  internals: md(
    "### Documented behavior",
    "- `WithCancelCause(parent)` (Go 1.20) returns `(Context, CancelCauseFunc)`; `CancelCauseFunc` is `func(cause error)`. Calling it with `nil` sets the cause to `context.Canceled`.\n- `Cause(c)` returns nil while `c` is live. Otherwise: if the **first** cancellation of `c` or one of its parents came from a `CancelCauseFunc(err)`, it returns `err`; otherwise it returns the same value as `c.Err()`. Later cancellations don't overwrite the cause.\n- `WithDeadlineCause` and `WithTimeoutCause` (Go 1.21) attach a cause used when the deadline fires.\n- `AfterFunc(ctx, f)` (Go 1.21) calls `f` in its own goroutine after `ctx` is cancelled, immediately if it already is. It returns `stop func() bool`: `stop()` returns true if it prevented `f` from running, false if `f` has already been started or was already stopped. **`stop` does not wait for `f` to finish**; coordinate explicitly if you need that.\n- Multiple `AfterFunc` registrations on one context are independent.",
    "### Implementation detail",
    "`AfterFunc` doesn't start a goroutine up front. It registers a small context-like node as a child of `ctx`, just like `WithCancel` does, so the cost while waiting is a map entry, not a goroutine. Only when the parent cancels does it start a goroutine to run `f`. (If `ctx` is a custom type with its own `AfterFunc(func()) func() bool` method, the package uses that instead.)",
  ),
  deepDive: md(
    "### Interrupting calls that don't take a context",
    "Many blocking APIs predate contexts: `net.Conn.Read`, `io.Reader`s wrapping pipes, `sync.Cond.Wait`. The pattern is: when the context ends, do whatever makes the blocked call return (close the connection, set a past deadline, broadcast).",
    fence(`func readCtx(ctx context.Context, conn net.Conn, buf []byte) (int, error) {
	stop := context.AfterFunc(ctx, func() {
		// Unblock Read by setting a deadline in the past.
		conn.SetReadDeadline(time.Now())
	})
	defer stop()
	n, err := conn.Read(buf)
	if ctx.Err() != nil {
		return n, context.Cause(ctx)
	}
	return n, err
}`),
    "Here `defer stop()` matters: if `Read` returns normally, `stop` prevents the cleanup from running later and breaking the next read.",
    "### Choosing causes",
    "Causes are ordinary errors, so use sentinels or typed errors and test them with `errors.Is` / `errors.As`. `errgroup.WithContext` in `golang.org/x/sync` cancels the group's context when one task fails, which makes the failing task's error a natural cause for the others; `errgroup` itself is covered in the patterns module.",
    "### Detaching",
    "`context.WithoutCancel(ctx)` (Go 1.21) keeps values but drops cancellation (and causes). Use it for work that must complete after the request ends, like flushing an audit record, and give that work its own timeout.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"context"
	"errors"
	"fmt"
)

var ErrShutdown = errors.New("server shutting down")

func main() {
	ctx, cancel := context.WithCancelCause(context.Background())
	child, cancelChild := context.WithCancel(ctx)
	defer cancelChild()

	fmt.Println("before:", context.Cause(ctx))
	cancel(ErrShutdown)
	cancel(errors.New("ignored: already canceled"))

	fmt.Println("Err:   ", ctx.Err())
	fmt.Println("Cause: ", context.Cause(ctx))
	fmt.Println("child: ", child.Err(), "/", context.Cause(child))
	fmt.Println("is shutdown:", errors.Is(context.Cause(child), ErrShutdown))

	// AfterFunc runs cleanup in its own goroutine once ctx is canceled.
	ctx2, cancel2 := context.WithCancel(context.Background())
	closed := make(chan struct{})
	stop := context.AfterFunc(ctx2, func() {
		fmt.Println("afterfunc: closing connection")
		close(closed)
	})
	cancel2()
	<-closed
	fmt.Println("stop after it ran:", stop())

	// Calling stop before cancellation prevents f from ever running.
	ctx3, cancel3 := context.WithCancel(context.Background())
	stop3 := context.AfterFunc(ctx3, func() {
		fmt.Println("never printed")
	})
	fmt.Println("stop before cancel:", stop3())
	cancel3()
	fmt.Println("plain cancel cause:", context.Cause(ctx3))
}`,
    expectedOutput: `before: <nil>
Err:    context canceled
Cause:  server shutting down
child:  context canceled / server shutting down
is shutdown: true
afterfunc: closing connection
stop after it ran: false
stop before cancel: true
plain cancel cause: context canceled`,
  },
  walkthrough: [
    { lines: [12, 14], text: "A cause-aware parent and an ordinary child derived from it. The child's `cancelChild` is deferred, as always." },
    { lines: [16, 18], text: "`Cause` is nil while the context is live. The first `cancel(ErrShutdown)` sets the cause; the second call is ignored because the context is already cancelled." },
    { lines: [20, 23], text: "`Err()` is the generic `context.Canceled`; `Cause` is the specific reason. The child inherited the cause from its parent, and `errors.Is` works on it like on any error." },
    { lines: [26, 34], text: "`AfterFunc` registers cleanup. After `cancel2()` it runs in its own goroutine; we wait on `closed` so the output order is deterministic. `stop()` now returns false: too late, `f` already started." },
    { lines: [37, 43], text: "Calling `stop3()` first returns true: `f` will never run, even after `cancel3()`. A context cancelled with plain `cancel` has `Cause == Err() == context.Canceled`." },
  ],
  mistakes: [
    {
      title: 'Logging ctx.Err() when the cause is what you need',
      wrong: `if err := ctx.Err(); err != nil {
	log.Printf("request aborted: %v", err) // always "context canceled"
}`,
      right: `if ctx.Err() != nil {
	log.Printf("request aborted: %v", context.Cause(ctx))
}`,
      explanation: "`Err` is limited to two values by contract. If any code up the tree used `WithCancelCause` (or a `...Cause` deadline), `context.Cause` gives the real reason; otherwise it returns the same value as `Err`, so using it costs nothing.",
    },
    {
      title: 'Forgetting to call stop when the operation finishes normally',
      wrong: `context.AfterFunc(ctx, func() { conn.Close() })
n, err := conn.Read(buf) // returns normally...
// ...but later, when ctx ends, conn is closed under the next user`,
      right: `stop := context.AfterFunc(ctx, func() { conn.Close() })
defer stop()
n, err := conn.Read(buf)`,
      explanation: "The registration lives as long as the context. If the operation it protects completes, `stop()` unregisters the cleanup. Otherwise it fires later, possibly closing a connection that has been reused, and the registration itself stays in memory until the context ends.",
    },
    {
      title: 'Assuming stop() waits for f to finish',
      wrong: `stop := context.AfterFunc(ctx, cleanup)
// ...
stop()
useResource() // cleanup may still be running`,
      right: `done := make(chan struct{})
stop := context.AfterFunc(ctx, func() {
	defer close(done)
	cleanup()
})
if !stop() {
	<-done // f was started: wait for it
}
useResource()`,
      explanation: "`stop` returns immediately. If it returns false, `f` may be running concurrently right now. When ordering matters, have `f` signal completion and wait for it.",
    },
  ],
  bestPractices: [
    "Use `WithCancelCause` at boundaries where you know *why* you cancel (shutdown, client gone, sibling failure), and pass a sentinel or typed error.",
    "Log and return `context.Cause(ctx)` rather than `ctx.Err()` when explaining an abort; check `errors.Is(ctx.Err(), context.Canceled)` when you just need the kind.",
    "Use `context.AfterFunc` to unblock APIs that don't take a context, and `defer stop()` right after registering.",
    "Keep `AfterFunc` callbacks short and safe to run concurrently with the code they interrupt.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'Two cancellations and a child. What is printed?',
      code: `package main

import (
	"context"
	"errors"
	"fmt"
)

func main() {
	root, cancelRoot := context.WithCancelCause(context.Background())
	mid, cancelMid := context.WithCancelCause(root)
	leaf, cancelLeaf := context.WithCancel(mid)
	defer cancelLeaf()

	cancelMid(errors.New("mid failed"))
	cancelRoot(errors.New("root stopped"))

	fmt.Println(context.Cause(root))
	fmt.Println(context.Cause(mid))
	fmt.Println(context.Cause(leaf))
	fmt.Println(leaf.Err())
}`,
      answer: `root stopped
mid failed
mid failed
context canceled`,
      explanation: "The first cancellation of a context sets its cause. `mid` (and therefore `leaf`) was cancelled first by `cancelMid`; cancelling `root` later doesn't overwrite their causes. `Err` stays `context canceled` everywhere.",
    },
    {
      kind: 'mcq',
      prompt: '`stop := context.AfterFunc(ctx, f)`. Later `stop()` returns false. What do you know?',
      options: [
        'f has finished running',
        'f has been started (because ctx was cancelled) or was already stopped; it may still be running',
        'ctx is still live and f will never run',
        'stop failed and should be retried',
      ],
      answer: 1,
      explanation: "False means \"I did not prevent it\": either `f` was already launched in its goroutine, or `stop` had been called before. `stop` never waits for `f`.",
    },
    {
      kind: 'mcq',
      prompt: 'A function receives a context cancelled with plain `cancel()` from `context.WithCancel`. What does `context.Cause(ctx)` return?',
      options: ['nil', 'context.Canceled', 'An empty error', 'It panics because no cause was set'],
      answer: 1,
      explanation: "Without a `CancelCauseFunc`, `Cause` returns the same value as `ctx.Err()`, here `context.Canceled`. It returns nil only for a context that hasn't been cancelled.",
    },
  ],
  exercises: [
    {
      id: 'l4-context-cause-ex1',
      title: 'Describe why a context ended',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Implement `Describe(ctx context.Context) string`:",
        "- `\"running\"` if the context has not ended;\n- `\"timed out\"` if `ctx.Err()` is `context.DeadlineExceeded`;\n- otherwise `\"canceled: \"` followed by the cause's message, e.g. `canceled: maintenance window` or `canceled: context canceled`.",
      ),
      starter: `package main

import (
	"context"
	"errors"
	"fmt"
)

var ErrMaintenance = errors.New("maintenance window")

func Describe(ctx context.Context) string {
	// TODO: use ctx.Err(), errors.Is and context.Cause.
	return ""
}

func main() {
	ctx, cancel := context.WithCancelCause(context.Background())
	fmt.Println(Describe(ctx))
	cancel(ErrMaintenance)
	fmt.Println(Describe(ctx))
}`,
      solution: `package main

import (
	"context"
	"errors"
	"fmt"
)

var ErrMaintenance = errors.New("maintenance window")

func Describe(ctx context.Context) string {
	err := ctx.Err()
	switch {
	case err == nil:
		return "running"
	case errors.Is(err, context.DeadlineExceeded):
		return "timed out"
	default:
		return "canceled: " + context.Cause(ctx).Error()
	}
}

func main() {
	ctx, cancel := context.WithCancelCause(context.Background())
	fmt.Println(Describe(ctx))
	cancel(ErrMaintenance)
	fmt.Println(Describe(ctx))
}`,
      hints: [
        "Start with `err := ctx.Err()`; nil means the context is still running.",
        "Compare with `errors.Is(err, context.DeadlineExceeded)` for the timeout case.",
        "For everything else, `context.Cause(ctx).Error()` gives the reason (it falls back to `context canceled`).",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"context"
	"testing"
	"time"
)

func TestDescribe(t *testing.T) {
	live, stopLive := context.WithCancel(context.Background())
	defer stopLive()
	if got := Describe(live); got != "running" {
		t.Errorf("live: got %q, want %q", got, "running")
	}

	withCause, cancel := context.WithCancelCause(context.Background())
	cancel(ErrMaintenance)
	if got := Describe(withCause); got != "canceled: maintenance window" {
		t.Errorf("cause: got %q", got)
	}

	plain, cancelPlain := context.WithCancel(context.Background())
	cancelPlain()
	if got := Describe(plain); got != "canceled: context canceled" {
		t.Errorf("plain: got %q", got)
	}

	expired, cancelExpired := context.WithDeadline(context.Background(), time.Now().Add(-time.Second))
	defer cancelExpired()
	if got := Describe(expired); got != "timed out" {
		t.Errorf("deadline: got %q, want %q", got, "timed out")
	}
}`,
      },
      expectedOutputDescription: '`TestDescribe` passes.',
    },
    {
      id: 'l4-context-cause-ex2',
      title: 'Unblock a read with AfterFunc',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "`Conn.Read` blocks until data arrives or the connection is closed; it knows nothing about contexts. Implement `ReadCtx(ctx, c)`:",
        "- if data arrives first, return it (and the connection must still be open afterwards);\n- if `ctx` is cancelled first, close the connection so `Read` returns, and return `context.Cause(ctx)` as the error.",
        "Use `context.AfterFunc` and its `stop` function.",
      ),
      starter: `package main

import (
	"context"
	"errors"
	"fmt"
	"sync"
)

var ErrClosed = errors.New("connection closed")

type Conn struct {
	data   chan string
	closed chan struct{}
	once   sync.Once
}

func NewConn() *Conn {
	return &Conn{data: make(chan string), closed: make(chan struct{})}
}

func (c *Conn) Read() (string, error) {
	select {
	case s := <-c.data:
		return s, nil
	case <-c.closed:
		return "", ErrClosed
	}
}

func (c *Conn) Close() { c.once.Do(func() { close(c.closed) }) }

// ReadCtx is like c.Read but gives up when ctx is cancelled.
func ReadCtx(ctx context.Context, c *Conn) (string, error) {
	// TODO
	return c.Read()
}

func main() {
	c := NewConn()
	go func() { c.data <- "hello" }()
	fmt.Println(ReadCtx(context.Background(), c))
}`,
      solution: `package main

import (
	"context"
	"errors"
	"fmt"
	"sync"
)

var ErrClosed = errors.New("connection closed")

type Conn struct {
	data   chan string
	closed chan struct{}
	once   sync.Once
}

func NewConn() *Conn {
	return &Conn{data: make(chan string), closed: make(chan struct{})}
}

func (c *Conn) Read() (string, error) {
	select {
	case s := <-c.data:
		return s, nil
	case <-c.closed:
		return "", ErrClosed
	}
}

func (c *Conn) Close() { c.once.Do(func() { close(c.closed) }) }

// ReadCtx is like c.Read but gives up when ctx is cancelled.
func ReadCtx(ctx context.Context, c *Conn) (string, error) {
	stop := context.AfterFunc(ctx, c.Close)
	defer stop()
	s, err := c.Read()
	if err != nil && ctx.Err() != nil {
		return "", context.Cause(ctx)
	}
	return s, err
}

func main() {
	c := NewConn()
	go func() { c.data <- "hello" }()
	fmt.Println(ReadCtx(context.Background(), c))
}`,
      hints: [
        "`stop := context.AfterFunc(ctx, c.Close)` closes the connection when `ctx` is cancelled, which makes the blocked `Read` return `ErrClosed`.",
        "`defer stop()` so a successful read doesn't leave the cleanup armed for later.",
        "If `Read` failed and `ctx.Err() != nil`, the failure was caused by cancellation: return `context.Cause(ctx)`.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"context"
	"errors"
	"testing"
	"time"
)

var errUserLeft = errors.New("user left")

func TestReadCtxData(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	c := NewConn()
	go func() { c.data <- "hi" }()
	s, err := ReadCtx(ctx, c)
	if s != "hi" || err != nil {
		t.Fatalf("ReadCtx = %q, %v; want \\"hi\\", nil", s, err)
	}
	cancel()
	time.Sleep(20 * time.Millisecond)
	select {
	case <-c.closed:
		t.Fatal("connection was closed after a successful read; did you call stop?")
	default:
	}
}

func TestReadCtxCancel(t *testing.T) {
	ctx, cancel := context.WithCancelCause(context.Background())
	c := NewConn()
	type res struct {
		s   string
		err error
	}
	out := make(chan res, 1)
	go func() {
		s, err := ReadCtx(ctx, c)
		out <- res{s, err}
	}()
	time.Sleep(10 * time.Millisecond)
	cancel(errUserLeft)
	select {
	case r := <-out:
		if !errors.Is(r.err, errUserLeft) {
			t.Fatalf("ReadCtx error = %v, want the cause %v", r.err, errUserLeft)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("ReadCtx did not return after cancellation")
	}
}`,
      },
      expectedOutputDescription: 'Both tests pass.',
    },
  ],
  summary: [
    'ctx.Err() says that a context ended; context.Cause(ctx) says why (Go 1.20).',
    'WithCancelCause gives a cancel(cause) function; the first cancellation sets the cause, and children inherit it.',
    'Without an explicit cause, Cause returns the same value as Err.',
    'context.AfterFunc (Go 1.21) runs f in a new goroutine when ctx ends; stop() prevents it but does not wait for it.',
    'AfterFunc plus Close or a past deadline is how you cancel blocking calls that do not take a context.',
  ],
  furtherReading: [
    { title: 'context.WithCancelCause', url: 'https://pkg.go.dev/context#WithCancelCause', kind: 'package' },
    { title: 'context.AfterFunc', url: 'https://pkg.go.dev/context#AfterFunc', kind: 'package' },
    { title: 'Go 1.21 release notes (context)', url: 'https://go.dev/doc/go1.21#contextpkgcontext', kind: 'official' },
  ],
  thinking: {
    model: '`ctx.Err()` tells you that a context ended (Canceled or DeadlineExceeded); `context.Cause` tells you why. `AfterFunc` lets you react to the ending, for example by closing a connection, on behalf of code that cannot watch Done itself.',
    questions: [
      "When this context ends, will logs and errors say why, or only 'context canceled'?",
      'Who knows the reason at the moment of cancelling, and can they pass it to `cancel(cause)`?',
      'Is there a blocking call that ignores ctx, which only closing its resource can interrupt?',
      'If `stop()` returns false, is `f` already running, and does the code cope with that?',
    ],
    approach: [
      'Use `WithCancelCause` wherever the canceller knows a reason, and pass a descriptive error.',
      'Report `context.Cause(ctx)` in logs and wrapped errors; keep checking `ctx.Err()` for the kind.',
      'For blocking calls without ctx support, register `context.AfterFunc` to close the resource or set a deadline on it.',
      'Call the stop function when the operation finishes normally, and use its result to know whether f ran.',
    ],
    rulesOfThumb: [
      '`errors.Is(err, context.Canceled)` still works; the cause adds information, it does not replace the kind.',
      '`stop()` does not wait for f to finish; synchronize separately if you need that.',
      'Closing the resource is the universal way to interrupt I/O that does not take a context.',
    ],
    misconceptions: [
      {
        myth: 'Once a cause is set, `ctx.Err()` returns it.',
        reality: '`ctx.Err()` still returns `context.Canceled` (or `DeadlineExceeded`); only `context.Cause` returns your error.',
      },
    ],
    models: ['errors-are-values', 'what-if-it-fails'],
  },
}
