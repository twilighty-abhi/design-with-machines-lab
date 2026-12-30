import type { Lesson } from '../../../types/content.ts'
import { fence, go, md } from './md-l5a.ts'

export const lesson: Lesson = {
  id: 'l5-responses-streaming',
  moduleId: 'l5-m06-responses',
  title: 'Streaming responses',
  minutes: 12,
  glossary: ['sd-sse', 'response-controller', 'request-context'],
  objectives: [
    'Explain response buffering and why streamed data needs an explicit flush',
    'Flush with http.ResponseController and handle http.ErrNotSupported',
    'Write server-sent events (SSE) in the correct wire format',
    'Stop streaming when the client disconnects, and give long streams their own write deadline',
  ],
  skills: ['backend', 'networking'],
  intro: md(
    "Most handlers build a whole response and return. Some can't: progress updates for a long job, a live feed of events, a large export generated row by row. For those you write the response in pieces, and you need each piece to reach the client **now**, not when a buffer fills up.",
    "`net/http` buffers response writes (a few KB) for efficiency. To push buffered data to the client you **flush**. Since Go 1.20, the clean way is `http.NewResponseController(w).Flush()`. On top of flushing, the simplest standard protocol for pushing events to browsers is **server-sent events** (SSE): a long-lived `text/event-stream` response that `EventSource` in the browser understands.",
  ),
  analogy: md(
    "A buffered response is a delivery van that leaves only when it's full. Fine for bulk shipping, useless for breaking news. Flushing is telling the driver \"leave now with what you have\". SSE is a newspaper subscription: one long-lived route on which you keep dropping off short, labelled bulletins.",
  ),
  visual: {
    spec: {
      kind: 'http',
      props: {
        routes: ['GET /events', 'GET /jobs/{id}/progress'],
        middleware: ['logging'],
        withDB: false,
      },
    },
    caption: md(
      "The visual shows a single request and response. For a stream, imagine the \"response\" step repeating: the handler stays inside `ServeHTTP`, writing and flushing events, and the connection goroutine stays busy until the handler returns or the client goes away. Every open stream costs one goroutine and one connection.",
    ),
  },
  internals: md(
    "### Buffering and flushing",
    "The server wraps the connection in a buffered writer. Data you `Write` sits in the buffer until it fills, the handler returns, or you flush. If you never set `Content-Length`, HTTP/1.1 responses are sent with chunked transfer encoding, so the client can read each flushed chunk as it arrives.",
    "### http.ResponseController (Go 1.20+)",
    "`http.NewResponseController(w)` gives you `Flush`, `SetReadDeadline`, `SetWriteDeadline`, `Hijack` and `EnableFullDuplex`. It finds these capabilities on the ResponseWriter itself, or by following `Unwrap() http.ResponseWriter` methods through middleware wrappers. If nothing supports the operation, it returns an error matching `http.ErrNotSupported`. This replaces the older `w.(http.Flusher)` type assertion, which breaks as soon as a middleware wraps `w` without forwarding `Flush`.",
    "### Server-sent events wire format",
    "An SSE response has `Content-Type: text/event-stream`. Each event is a block of `field: value` lines ended by a **blank line**:",
    fence(`id: 1
event: progress
data: {"pct": 40}

`, 'text'),
    "`data` may repeat for multi-line payloads (the client joins them with newlines); `id` lets a reconnecting browser send `Last-Event-ID`; `retry` sets the reconnect delay in milliseconds; lines starting with `:` are comments, useful as keep-alives. The format is defined in the HTML Living Standard.",
    "### Lifetime and limits",
    "A stream runs inside `ServeHTTP`, so it ties up the connection goroutine. Watch `r.Context().Done()`: it closes when the client disconnects (or the server shuts down), and that's your signal to stop. The server's `WriteTimeout` applies to streams too; call `SetWriteDeadline(time.Time{})` (zero means no deadline) or push the deadline forward on each event for stream endpoints only. Proxies may buffer or time out idle streams, so send periodic comment lines.",
  ),
  deepDive: md(
    "### Streaming large downloads",
    "Exports don't need SSE: set `Content-Type` (for example `text/csv`) and `Content-Disposition`, write rows as you read them, and flush every few hundred rows. Memory stays flat no matter how large the export.",
    "### When not to use SSE",
    "SSE is one-way (server → client) over plain HTTP, which makes it proxy-friendly and simple. If the client needs to send a high rate of messages back, use WebSockets (covered later in this level). For a request that just takes a while, consider returning `202 Accepted` with a job URL that the client polls.",
    "### Testing",
    "`httptest.ResponseRecorder` has a `Flush` method and a `Flushed` field, so `ResponseController.Flush` works with it in tests. To assert *when* flushes happen, wrap the recorder in a type that records the body at each flush, as the example does.",
  ),
  example: {
    runnable: true,
    code: go`
package main

import (
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
)

// flushLog records what the client would have received at each flush.
type flushLog struct {
	*httptest.ResponseRecorder
	seen []string
}

func (f *flushLog) Flush() {
	f.ResponseRecorder.Flush()
	f.seen = append(f.seen, f.Body.String())
}

func progress(w http.ResponseWriter, r *http.Request) {
	rc := http.NewResponseController(w)
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-cache")

	for i, pct := range []int{0, 50, 100} {
		select {
		case <-r.Context().Done():
			return // client went away: stop working
		default:
		}
		fmt.Fprintf(w, "id: %d\nevent: progress\ndata: {\"pct\":%d}\n\n", i+1, pct)
		if err := rc.Flush(); err != nil {
			return // streaming not supported by this writer
		}
	}
}

func main() {
	f := &flushLog{ResponseRecorder: httptest.NewRecorder()}
	progress(f, httptest.NewRequest("GET", "/jobs/7/progress", nil))

	fmt.Println(f.Code, f.Header().Get("Content-Type"), "flushes:", len(f.seen))
	fmt.Printf("after first flush: %q\n", f.seen[0])
	fmt.Println("events in body:", strings.Count(f.Body.String(), "\n\n"))

	// A wrapper without Flush or Unwrap hides the capability.
	err := http.NewResponseController(plain{f}).Flush()
	fmt.Println(err, errors.Is(err, http.ErrNotSupported))
}

type plain struct{ http.ResponseWriter }
`,
    expectedOutput: String.raw`200 text/event-stream flushes: 3
after first flush: "id: 1\nevent: progress\ndata: {\"pct\":0}\n\n"
events in body: 3
feature not supported true`,
  },
  walkthrough: [
    { lines: [11, 20], text: "A test helper: it embeds the recorder (so it is a ResponseWriter) and overrides `Flush` to snapshot the body each time. `ResponseController` finds this `Flush` method." },
    { lines: [22, 25], text: "Create the controller once. Set SSE headers before the first write; the first write sends status 200 with them." },
    { lines: [27, 32], text: "Before each event, check whether the client has gone away. A non-blocking `select` with `default` polls the context without waiting." },
    { lines: [33, 36], text: "One event per iteration in SSE format, ending with a blank line, then flush so it reaches the client immediately. A flush error means the writer can't stream; stop." },
    { lines: [40, 46], text: "Three flushes, and after the first one the client had exactly one complete event. That's the point of flushing." },
    { lines: [48, 53], text: "A wrapper with no `Flush` and no `Unwrap` method hides the capability: `Flush` returns an error matching `http.ErrNotSupported` (its text is `feature not supported`). Middleware that wraps ResponseWriter must provide `Unwrap` (m07)." },
  ],
  mistakes: [
    {
      title: 'Asserting http.Flusher directly',
      wrong: go`
f, ok := w.(http.Flusher)
if !ok {
	http.Error(w, "streaming unsupported", 500) // fails behind any wrapping middleware
	return
}
f.Flush()`,
      right: go`
rc := http.NewResponseController(w)
if err := rc.Flush(); err != nil {
	return // errors.Is(err, http.ErrNotSupported)
}`,
      explanation: "A logging middleware that wraps `w` in its own struct hides the `Flush` method from a type assertion. `ResponseController` follows `Unwrap` chains, so it keeps working as long as wrappers implement `Unwrap`.",
    },
    {
      title: 'Forgetting the blank line after an SSE event',
      wrong: go`
fmt.Fprintf(w, "data: %s\n", msg) // the browser waits for the event to end`,
      right: go`
fmt.Fprintf(w, "data: %s\n\n", msg)`,
      explanation: "An event is dispatched only when the client sees the empty line. Without it, `EventSource` buffers forever and your stream looks dead.",
    },
    {
      title: 'Ignoring client disconnects',
      wrong: go`
for ev := range events { // keeps going after the tab is closed
	fmt.Fprintf(w, "data: %s\n\n", ev)
	rc.Flush()
}`,
      right: go`
for {
	select {
	case <-r.Context().Done():
		return
	case ev := <-events:
		fmt.Fprintf(w, "data: %s\n\n", ev)
		if err := rc.Flush(); err != nil {
			return
		}
	}
}`,
      explanation: "Without watching the context, a handler for a closed browser tab keeps producing events (and holding subscriptions) until the next write fails, if it ever does. Leaked stream handlers are a common source of goroutine growth.",
    },
    {
      title: 'A global WriteTimeout killing streams',
      explanation: "With `WriteTimeout: 30 * time.Second`, every SSE stream is cut after 30 seconds and the browser reconnects in a loop. Keep the strict server-wide `WriteTimeout` for ordinary endpoints and, in the streaming handler only, call `rc.SetWriteDeadline(time.Time{})` or extend the deadline before each write.",
    },
  ],
  bestPractices: [
    "Use `http.NewResponseController(w)` for flushing and per-request deadlines; check its errors.",
    "Set `Content-Type: text/event-stream` and `Cache-Control: no-cache` for SSE, and end every event with a blank line.",
    "Watch `r.Context().Done()` in every streaming loop.",
    "Send periodic comment lines (`: ping`) so proxies don't close idle streams.",
    "Give streaming endpoints their own write deadline instead of loosening the server-wide `WriteTimeout`.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'Why does `http.NewResponseController(w).Flush()` keep working behind middleware where `w.(http.Flusher)` fails?',
      options: [
        'It uses reflection to find any method named Flush',
        'It follows Unwrap() methods on wrapped ResponseWriters to find the capability',
        'It bypasses the ResponseWriter and writes to the socket',
        'It doesn\'t; both fail the same way',
      ],
      answer: 1,
      explanation: "ResponseController checks the writer for `Flush`/`FlushError`, and if absent calls `Unwrap()` to reach the inner writer, repeating as needed. Wrappers must implement `Unwrap` for this to work.",
    },
    {
      kind: 'predict',
      prompt: 'An SSE helper. What does this print?',
      code: go`
package main

import (
	"fmt"
	"strings"
)

func event(name string, data string) string {
	var b strings.Builder
	fmt.Fprintf(&b, "event: %s\n", name)
	for _, line := range strings.Split(data, "\n") {
		fmt.Fprintf(&b, "data: %s\n", line)
	}
	b.WriteString("\n")
	return b.String()
}

func main() {
	fmt.Printf("%q\n", event("note", "hello\nworld"))
}
`,
      answer: String.raw`"event: note\ndata: hello\ndata: world\n\n"`,
      explanation: "Multi-line data is sent as repeated `data:` lines (the client joins them with `\\n`), and the event ends with a blank line.",
    },
    {
      kind: 'findbug',
      prompt: 'Users see no events until the stream ends. Click the line responsible.',
      code: go`
func feed(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "text/event-stream")
	rc := http.NewResponseController(w)
	for i := range 10 {
		fmt.Fprintf(w, "data: tick %d\n\n", i)
		time.Sleep(time.Second)
	}
	rc.Flush()
}`,
      bugLines: [8],
      explanation: "The flush happens once, after the loop. Each event sits in the server's buffer until then. Flush inside the loop, after each event (and check `r.Context().Done()`).",
    },
  ],
  exercises: [
    {
      id: 'l5-responses-streaming-ex1',
      title: 'An SSE event stream',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Write `streamEvents(w http.ResponseWriter, r *http.Request, msgs []string)`:",
        "- set `Content-Type: text/event-stream` and `Cache-Control: no-cache`;\n- for each message `msgs[i]`, write an event with `id: <i+1>` and one `data:` line per line of the message (split on `\\n`), followed by a blank line;\n- flush after **every** event with `http.NewResponseController(w)`;\n- stop early (without writing more) if `r.Context()` is done.",
        "Example for `[]string{\"hi\"}`: `id: 1\\ndata: hi\\n\\n`.",
      ),
      starter: go`
package main

import (
	"fmt"
	"net/http"
	"net/http/httptest"
)

func streamEvents(w http.ResponseWriter, r *http.Request, msgs []string) {
	// TODO
}

func main() {
	rec := httptest.NewRecorder()
	streamEvents(rec, httptest.NewRequest("GET", "/events", nil), []string{"hi", "a\nb"})
	fmt.Printf("%q\n", rec.Body.String())
}
`,
      solution: go`
package main

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
)

func streamEvents(w http.ResponseWriter, r *http.Request, msgs []string) {
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-cache")
	rc := http.NewResponseController(w)
	for i, m := range msgs {
		if r.Context().Err() != nil {
			return
		}
		fmt.Fprintf(w, "id: %d\n", i+1)
		for _, line := range strings.Split(m, "\n") {
			fmt.Fprintf(w, "data: %s\n", line)
		}
		fmt.Fprint(w, "\n")
		if err := rc.Flush(); err != nil {
			return
		}
	}
}

func main() {
	rec := httptest.NewRecorder()
	streamEvents(rec, httptest.NewRequest("GET", "/events", nil), []string{"hi", "a\nb"})
	fmt.Printf("%q\n", rec.Body.String())
}
`,
      hints: [
        "Headers first. Then loop over `msgs` with the index for the `id:` line.",
        "`strings.Split(m, \"\\n\")` gives the lines; write `data: <line>\\n` for each and then a single `\\n`.",
        "`r.Context().Err() != nil` is a quick non-blocking check for cancellation; call `rc.Flush()` after each event.",
      ],
      check: {
        type: 'test',
        testCode: go`
package main

import (
	"context"
	"net/http/httptest"
	"testing"
)

type flushCounter struct {
	*httptest.ResponseRecorder
	snapshots []string
}

func (f *flushCounter) Flush() {
	f.snapshots = append(f.snapshots, f.Body.String())
}

func TestFormatAndFlushes(t *testing.T) {
	f := &flushCounter{ResponseRecorder: httptest.NewRecorder()}
	streamEvents(f, httptest.NewRequest("GET", "/events", nil), []string{"hi", "a\nb"})
	want := "id: 1\ndata: hi\n\nid: 2\ndata: a\ndata: b\n\n"
	if f.Body.String() != want {
		t.Fatalf("body = %q, want %q", f.Body.String(), want)
	}
	if ct := f.Header().Get("Content-Type"); ct != "text/event-stream" {
		t.Fatalf("Content-Type = %q", ct)
	}
	if f.Header().Get("Cache-Control") != "no-cache" {
		t.Fatalf("Cache-Control not set")
	}
	if len(f.snapshots) != 2 || f.snapshots[0] != "id: 1\ndata: hi\n\n" {
		t.Fatalf("flush snapshots = %q, want one flush after each event", f.snapshots)
	}
}

func TestStopsWhenCanceled(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	req := httptest.NewRequest("GET", "/events", nil).WithContext(ctx)
	rec := httptest.NewRecorder()
	streamEvents(rec, req, []string{"x", "y"})
	if rec.Body.Len() != 0 {
		t.Fatalf("wrote %q after the client went away", rec.Body.String())
	}
}
`,
      },
      expectedOutputDescription: 'Events are correctly formatted, flushed one by one, and nothing is written for a canceled request.',
    },
  ],
  summary: [
    'Response writes are buffered; flush to push partial output to the client.',
    'http.NewResponseController(w) provides Flush and per-request deadlines and follows Unwrap through wrappers.',
    'SSE: Content-Type text/event-stream, field lines (id, event, data), and a blank line per event.',
    'Stop streaming when r.Context() is done; every open stream holds a goroutine and a connection.',
    'Give stream endpoints their own write deadline instead of disabling WriteTimeout globally.',
  ],
  furtherReading: [
    { title: 'net/http: ResponseController', url: 'https://pkg.go.dev/net/http#ResponseController', kind: 'package' },
    { title: 'HTML Living Standard: Server-sent events', url: 'https://html.spec.whatwg.org/multipage/server-sent-events.html', kind: 'spec' },
    { title: 'MDN: Using server-sent events', url: 'https://developer.mozilla.org/en-US/docs/Web/API/Server-sent_events/Using_server-sent_events', kind: 'tutorial' },
  ],
  thinking: {
    model:
      'A streaming response is a long-lived conversation that holds a goroutine and a connection the whole time. Your job is to push bytes out when they are ready (flush), and to notice the moment the other side has hung up so you can let go.',
    questions: [
      'Does the client need partial results now, or is a normal response fine?',
      'Is anything between me and the client (a wrapper, a proxy) buffering my writes?',
      'How do I find out the client has gone, and do I stop promptly when it does?',
      'How long may one stream live, and how many can be open at once?',
      'Will the client reconnect, and can it resume where it left off?',
    ],
    approach: [
      'Choose the format first: SSE for server-to-browser events, chunked lines (NDJSON) for API clients.',
      'Get a ResponseController and check that Flush works through every wrapper in the chain.',
      'Write the loop as a select on the next event and r.Context().Done().',
      'Give the stream its own write deadline and extend it as you go, instead of turning off the server-wide WriteTimeout.',
      'Load test with many idle streams to see the goroutine and memory cost per open connection.',
    ],
    rulesOfThumb: [
      'Every write you want the client to see now needs a flush.',
      'Send periodic heartbeats so proxies do not cut idle streams and you notice dead clients.',
      'If you need two-way messages, consider WebSockets; if one-way and text, SSE is simpler and works over plain HTTP.',
    ],
    misconceptions: [
      {
        myth: 'Writing to the ResponseWriter sends the data immediately.',
        reality: 'Writes are buffered; without a flush the client may see nothing until the buffer fills or the handler returns.',
      },
    ],
    models: ['everything-is-a-queue', 'one-owner-per-resource', 'what-if-it-fails'],
  },
}
