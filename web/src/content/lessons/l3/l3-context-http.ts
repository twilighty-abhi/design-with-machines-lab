import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l3b.ts'

export const lesson: Lesson = {
  id: 'l3-context-http',
  moduleId: 'l3-m14-context',
  title: 'Context in HTTP clients and servers',
  minutes: 12,
  objectives: [
    'Use r.Context() in handlers so work stops when the client disconnects or the request ends',
    'Give outbound calls their own deadline with NewRequestWithContext, derived from the incoming request',
    'Map context errors to responses: 504 for an exhausted budget, nothing for a vanished client',
    'Use context values only for request-scoped data, behind typed accessors',
  ],
  skills: ['backend', 'networking', 'concurrency'],
  intro: md(
    "`net/http` wires `context` into both sides of every exchange. On the server, each `*http.Request` carries a context that is **cancelled when the client's connection closes, when an HTTP/2 stream is reset, or when `ServeHTTP` returns**. On the client, `http.NewRequestWithContext` attaches a context whose cancellation or deadline aborts the request at whatever stage it's in: dialing, waiting for headers, or reading the body.",
    "Connecting the two is how a Go service stays responsive under load: a handler derives a context from `r.Context()`, tightens the deadline for each downstream call, and passes it to the database and HTTP clients. When the user gives up, all that work stops instead of finishing for nobody.",
  ),
  analogy: md(
    "A restaurant order ticket. When the customer walks out, the waiter tears up the ticket (`r.Context()` is cancelled) and the kitchen stops cooking that order. Each station gets a copy of the ticket with its own time limit (\"grill: 5 minutes\"), but no station's limit can exceed the ticket's. If a station runs out of time, the waiter tells the customer \"the kitchen is too slow today\" (504), not \"you ordered wrong\" (4xx).",
  ),
  visual: {
    spec: {
      kind: 'http',
      props: { routes: ['GET /items/{id}', 'POST /items'], middleware: ['logging'], withDB: true },
    },
    caption: md(
      "Follow `GET /items/42` down to the database step. The handler passes `r.Context()` into `QueryRowContext`, so if the client disconnects mid-query, the query is cancelled too. The flow is a conceptual model; real `net/http` cancels the request context when the connection closes or the handler returns.",
    ),
  },
  internals: md(
    "### Server side: r.Context()",
    "The server creates each request's context from `Server.BaseContext` (default `context.Background()`), then `ConnContext`, then a per-request cancel. It is cancelled when:",
    "- the client closes the connection (detected by a background read on HTTP/1, or by stream reset on HTTP/2);\n- the handler's `ServeHTTP` returns.",
    "So any goroutine you start from a handler with `r.Context()` sees it cancelled once the handler returns. That's correct for work that belongs to the request, and wrong for fire-and-forget work; use `context.WithoutCancel(r.Context())` (Go 1.21) or a server-lifetime context for the latter.",
    "### Client side: NewRequestWithContext",
    "`http.NewRequestWithContext(ctx, method, url, body)` binds the request to `ctx`. When `ctx` is done, `Client.Do` returns an error wrapping `ctx.Err()`, or, if the response already arrived, reading `resp.Body` fails. A per-request context deadline and `Client.Timeout` both apply; the earlier one wins. Use `req.WithContext(ctx)` to make a copy with a different context. `http.NewRequest` uses `context.Background()`.",
    "### Propagating deadlines",
    fence(`func (s *Server) handleOrder(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), 800*time.Millisecond) // whole-request budget
	defer cancel()

	user, err := s.users.Get(ctx, userID)        // database honors ctx
	// ...
	stock, err := s.inventory.Check(ctx, items)  // outbound HTTP honors ctx
	// ...
}`),
    "Each downstream call inherits the remaining budget, and a child timeout can only shorten it. If the client disconnects, every in-flight call is cancelled at once.",
    "### Mapping errors to status codes",
    "- `errors.Is(err, context.DeadlineExceeded)` from your own budget → `504 Gateway Timeout` (or `503`), and log it.\n- `r.Context().Err() != nil` → the client is gone. Writing a response is pointless; just return. (Some proxies log this as the non-standard 499.)\n- Other upstream errors → `502 Bad Gateway` or `500`.",
    "### Context values in HTTP",
    "Values put on the request context by middleware (request ID, authenticated user, a request-scoped logger) are the main legitimate use of `WithValue`. Use an unexported key type and typed accessors. Don't use context values to pass optional parameters or dependencies such as a database handle; those belong in function arguments or the handler's struct.",
  ),
  deepDive: md(
    "### Detecting disconnects without a context-aware dependency",
    "If a handler loops over a long computation that doesn't take a context, check `r.Context().Err()` between iterations, or `select` on `r.Context().Done()` alongside a result channel.",
    "### Shutdown and BaseContext",
    "`Server.Shutdown` does **not** cancel request contexts; it waits for handlers to finish. To make long-running handlers notice a shutdown, set `BaseContext` to return a context you cancel when shutdown starts (or after a grace period).",
    "### Timeouts on the server vs per-handler budgets",
    "`WriteTimeout` is a connection deadline that doesn't cancel `r.Context()`. A handler-level `context.WithTimeout(r.Context(), d)` (or `http.TimeoutHandler`) is what actually stops downstream work.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"time"
)

// lookup stands in for a database query that honors ctx.
func lookup(ctx context.Context, id string) (string, error) {
	select {
	case <-time.After(500 * time.Millisecond):
		return "item " + id, nil
	case <-ctx.Done():
		return "", ctx.Err()
	}
}

func main() {
	serverSaw := make(chan error, 1)

	mux := http.NewServeMux()
	mux.HandleFunc("GET /items/{id}", func(w http.ResponseWriter, r *http.Request) {
		// r.Context() is cancelled when the client disconnects or the request ends.
		v, err := lookup(r.Context(), r.PathValue("id"))
		if err != nil {
			serverSaw <- err
			return // the client is gone; nobody will read a response
		}
		fmt.Fprintln(w, v)
	})
	srv := httptest.NewServer(mux)
	defer srv.Close()

	// fetch makes an outbound call bounded by its own deadline.
	fetch := func(parent context.Context, timeout time.Duration) (string, error) {
		ctx, cancel := context.WithTimeout(parent, timeout)
		defer cancel()
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, srv.URL+"/items/7", nil)
		if err != nil {
			return "", err
		}
		resp, err := srv.Client().Do(req)
		if err != nil {
			return "", err
		}
		defer resp.Body.Close()
		b, err := io.ReadAll(resp.Body)
		return string(b), err
	}

	v, err := fetch(context.Background(), 2*time.Second)
	fmt.Printf("generous deadline: %q %v\\n", v, err)

	_, err = fetch(context.Background(), 50*time.Millisecond)
	fmt.Println("tight deadline, client:", errors.Is(err, context.DeadlineExceeded))
	fmt.Println("tight deadline, server handler got:", <-serverSaw)
}`,
    expectedOutput: `generous deadline: "item 7\\n" <nil>
tight deadline, client: true
tight deadline, server handler got: context canceled`,
  },
  walkthrough: [
    { lines: [13, 21], text: "`lookup` simulates a 500 ms database query that, like `database/sql`'s `QueryContext`, returns early when its context is done." },
    { lines: [26, 35], text: "The handler passes `r.Context()` straight into `lookup`. If the client disconnects, the server cancels that context and the lookup returns `context.Canceled`. The handler reports it on a channel (so `main` can print it) and returns without writing." },
    { lines: [39, 54], text: "`fetch` derives a context with its own timeout, builds the request with `NewRequestWithContext`, and follows the client rules from earlier lessons: check `err`, close the body, read." },
    { lines: [56, 57], text: "With 2 s to spare, the 500 ms lookup completes and the body arrives." },
    { lines: [59, 61], text: "With only 50 ms, the client gives up: `Do` returns an error wrapping `context.DeadlineExceeded` and closes the connection. On the server, that disconnect cancels `r.Context()`, and the in-flight lookup stops with `context canceled`, about 450 ms earlier than it would have finished." },
  ],
  mistakes: [
    {
      title: 'Using context.Background() inside a handler',
      wrong: `func getUser(w http.ResponseWriter, r *http.Request) {
	u, err := db.QueryUser(context.Background(), r.PathValue("id"))
	// ...
}`,
      right: `func getUser(w http.ResponseWriter, r *http.Request) {
	u, err := db.QueryUser(r.Context(), r.PathValue("id"))
	// ...
}`,
      explanation: "With `Background()`, a slow query keeps running after the client has gone, holding a pooled database connection. Under load, abandoned requests pile up and starve live ones. Always start from `r.Context()`.",
    },
    {
      title: 'Outbound requests without a context',
      wrong: `req, _ := http.NewRequest("GET", inventoryURL, nil)
resp, err := client.Do(req)`,
      right: `req, err := http.NewRequestWithContext(r.Context(), "GET", inventoryURL, nil)
if err != nil {
	return err
}
resp, err := client.Do(req)`,
      explanation: "`NewRequest` uses `context.Background()`, so the outbound call ignores the incoming request's cancellation and deadline. Only `Client.Timeout` bounds it.",
    },
    {
      title: 'Starting background work with r.Context()',
      wrong: `go audit.Record(r.Context(), event) // cancelled as soon as the handler returns`,
      right: `go audit.Record(context.WithoutCancel(r.Context()), event)`,
      explanation: "The request context is cancelled when `ServeHTTP` returns, which is usually microseconds after the `go` statement. `WithoutCancel` keeps the values (request ID, trace) but not the cancellation. Give such work its own timeout too.",
    },
    {
      title: 'Replying 500 when the client went away',
      wrong: `if err != nil {
	log.Printf("ERROR: %v", err)
	http.Error(w, "internal error", 500)
}`,
      right: `if err != nil {
	if r.Context().Err() != nil {
		return // client disconnected; not a server failure
	}
	http.Error(w, "internal error", 500)
}`,
      explanation: "Client disconnects are normal. Logging them as server errors floods dashboards and triggers alerts for problems that don't exist. Distinguish \"client gone\" from \"our dependency failed\".",
    },
  ],
  bestPractices: [
    "Every handler passes `r.Context()` (or a child of it) to every call that does I/O.",
    "Give each request a total budget with `context.WithTimeout(r.Context(), d)`, and let downstream calls inherit it.",
    "Build outbound requests with `http.NewRequestWithContext`; keep `Client.Timeout` as a backstop.",
    "Return 504 for your own exhausted budget; return silently when `r.Context().Err() != nil` because the client left.",
    "Use `context.WithoutCancel` for work that must outlive the request, and give it its own deadline.",
  ],
  quiz: [
    {
      kind: 'findbug',
      prompt: 'Under load, database connections stay busy with queries for users who already closed the page. Click the line that ignores the request context.',
      code: `func (s *Server) search(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
	defer cancel()
	q := r.URL.Query().Get("q")
	rows, err := s.db.QueryContext(context.Background(), searchSQL, q)
	if err != nil {
		http.Error(w, "search failed", http.StatusInternalServerError)
		return
	}
	defer rows.Close()
	writeResults(ctx, w, rows)
}`,
      bugLines: [5],
      explanation: "The derived `ctx` exists but the query uses `context.Background()`, so neither the 2 s budget nor client disconnects reach the database. Pass `ctx`.",
    },
    {
      kind: 'mcq',
      prompt: 'When is the context returned by r.Context() in a handler cancelled?',
      options: [
        'Only when the server shuts down',
        'When the client connection closes (or HTTP/2 stream is reset), or when ServeHTTP returns',
        'After Server.WriteTimeout',
        'Never; it is context.Background()',
      ],
      answer: 1,
      explanation: "That's the documented behavior for incoming server requests. `Shutdown` waits for handlers rather than cancelling them, and `WriteTimeout` is a connection deadline that doesn't cancel the context.",
    },
    {
      kind: 'mcq',
      prompt: 'A handler’s own 800 ms budget runs out while waiting on an upstream service. Which response fits best?',
      options: ['400 Bad Request', '404 Not Found', '504 Gateway Timeout', '200 OK with partial data and no indication'],
      answer: 2,
      explanation: "The failure is a slow dependency, not the client's request, so it belongs in 5xx; 504 specifically means an upstream didn't answer in time.",
    },
  ],
  exercises: [
    {
      id: 'l3-context-http-ex1',
      title: 'A quote endpoint with a deadline budget',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "Finish `QuoteHandler`. For `GET /quote/{sym}` it calls `price(ctx, sym)`, where `ctx` must be derived from **the request's context** with a timeout of `budget` (100 ms). Then:",
        "- success → `200` with the price as the body;\n- the client is gone (`r.Context().Err() != nil`) → return without writing anything;\n- the budget ran out (`context.DeadlineExceeded`) → `504`;\n- any other error → `502`.",
        "The tests simulate a disconnected client with `httptest.NewRequestWithContext` and an already-cancelled context.",
      ),
      starter: `package main

import (
	"context"
	"fmt"
	"net/http"
	"time"
)

// PriceFunc looks up a price; it must honor ctx.
type PriceFunc func(ctx context.Context, symbol string) (string, error)

const budget = 100 * time.Millisecond

func QuoteHandler(price PriceFunc) http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /quote/{sym}", func(w http.ResponseWriter, r *http.Request) {
		// TODO: this ignores the client: derive the context from the request instead
		ctx, cancel := context.WithTimeout(context.Background(), budget)
		defer cancel()

		p, err := price(ctx, r.PathValue("sym"))
		if err != nil {
			// TODO: 504 on deadline, 502 otherwise, nothing if the client is gone
			http.Error(w, "upstream error", http.StatusBadGateway)
			return
		}
		fmt.Fprint(w, p)
	})
	return mux
}

func main() { fmt.Println("see the tests") }`,
      solution: `package main

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"time"
)

// PriceFunc looks up a price; it must honor ctx.
type PriceFunc func(ctx context.Context, symbol string) (string, error)

const budget = 100 * time.Millisecond

func QuoteHandler(price PriceFunc) http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /quote/{sym}", func(w http.ResponseWriter, r *http.Request) {
		ctx, cancel := context.WithTimeout(r.Context(), budget)
		defer cancel()

		p, err := price(ctx, r.PathValue("sym"))
		switch {
		case err == nil:
			fmt.Fprint(w, p)
		case r.Context().Err() != nil:
			return // the client went away; don't bother writing
		case errors.Is(err, context.DeadlineExceeded):
			http.Error(w, "upstream timeout", http.StatusGatewayTimeout)
		default:
			http.Error(w, "upstream error", http.StatusBadGateway)
		}
	})
	return mux
}

func main() { fmt.Println("see the tests") }`,
      hints: [
        "`context.WithTimeout(r.Context(), budget)`: the parent is the request's context, so a disconnect cancels the lookup too.",
        "Check the client case **before** the deadline case: if the client left, `r.Context().Err()` is non-nil.",
        "`errors.Is(err, context.DeadlineExceeded)` → `http.StatusGatewayTimeout`; everything else → `http.StatusBadGateway`.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

func blocking(ctx context.Context, sym string) (string, error) {
	<-ctx.Done()
	return "", ctx.Err()
}

func serve(t *testing.T, h http.Handler, req *http.Request) (*httptest.ResponseRecorder, time.Duration) {
	t.Helper()
	rec := httptest.NewRecorder()
	start := time.Now()
	h.ServeHTTP(rec, req)
	return rec, time.Since(start)
}

func TestOK(t *testing.T) {
	var sawDeadline bool
	h := QuoteHandler(func(ctx context.Context, sym string) (string, error) {
		dl, ok := ctx.Deadline()
		sawDeadline = ok && time.Until(dl) <= 100*time.Millisecond
		return sym + "=42", nil
	})
	rec, _ := serve(t, h, httptest.NewRequest("GET", "/quote/GO", nil))
	if rec.Code != 200 || rec.Body.String() != "GO=42" {
		t.Fatalf("got %d %q, want 200 GO=42", rec.Code, rec.Body.String())
	}
	if !sawDeadline {
		t.Error("price func should get a context with a deadline of at most 100ms")
	}
}

func TestTimeout(t *testing.T) {
	rec, took := serve(t, QuoteHandler(blocking), httptest.NewRequest("GET", "/quote/GO", nil))
	if rec.Code != http.StatusGatewayTimeout {
		t.Fatalf("status %d, want 504", rec.Code)
	}
	if took > 2*time.Second {
		t.Fatalf("handler took %v; the 100ms budget was not applied", took)
	}
}

func TestUpstreamError(t *testing.T) {
	h := QuoteHandler(func(ctx context.Context, sym string) (string, error) { return "", errors.New("bad symbol") })
	rec, _ := serve(t, h, httptest.NewRequest("GET", "/quote/XX", nil))
	if rec.Code != http.StatusBadGateway {
		t.Fatalf("status %d, want 502", rec.Code)
	}
}

func TestClientGone(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	cancel() // the client already disconnected
	req := httptest.NewRequestWithContext(ctx, "GET", "/quote/GO", nil)
	var got error
	h := QuoteHandler(func(ctx context.Context, sym string) (string, error) {
		<-ctx.Done()
		got = ctx.Err()
		return "", got
	})
	rec, _ := serve(t, h, req)
	if !errors.Is(got, context.Canceled) {
		t.Errorf("price func saw %v, want context.Canceled: derive its context from r.Context()", got)
	}
	if rec.Body.Len() != 0 || rec.Code != 200 {
		t.Errorf("wrote %d %q; when the client is gone, write nothing", rec.Code, rec.Body.String())
	}
}`,
      },
      expectedOutputDescription: '`TestOK`, `TestTimeout`, `TestUpstreamError` and `TestClientGone` pass.',
    },
  ],
  summary: [
    'r.Context() is cancelled when the client disconnects or the handler returns: pass it to every I/O call.',
    'Derive a per-request budget with context.WithTimeout(r.Context(), d); downstream calls inherit and can only shorten it.',
    'Build outbound requests with http.NewRequestWithContext; Client.Timeout remains a backstop.',
    'Budget exhausted → 504; client gone → write nothing; other upstream failures → 502/500.',
    'Context values are for request-scoped data like IDs and auth info; use WithoutCancel for work that outlives the request.',
  ],
  furtherReading: [
    { title: 'net/http: Request.Context', url: 'https://pkg.go.dev/net/http#Request.Context', kind: 'package', note: 'Documents when the server cancels it.' },
    { title: 'net/http: NewRequestWithContext', url: 'https://pkg.go.dev/net/http#NewRequestWithContext', kind: 'package' },
    { title: 'context.WithoutCancel', url: 'https://pkg.go.dev/context#WithoutCancel', kind: 'package' },
    { title: 'Go blog: Go Concurrency Patterns: Context', url: 'https://go.dev/blog/context', kind: 'blog' },
  ],
  glossary: ['context', 'net-http', 'httptest', 'request-context', 'middleware'],
  thinking: {
    model:
      'A request arrives with a **time budget** attached to `r.Context()`. Every downstream call spends from that same budget, can only make it smaller, and must give up when it runs out or when the client walks away. Work that must outlive the request needs a different budget.',
    questions: [
      'How long is this endpoint allowed to take in total, end to end?',
      'Does each outbound call (HTTP, SQL, RPC) receive the request\'s context or a child of it?',
      'If the budget runs out, what does the client get, and is that different from the client leaving?',
      'Is any work started here meant to continue after the response is sent?',
      'Which values in the context are truly request-scoped, and which belong in parameters?',
    ],
    approach: [
      'Derive the endpoint budget once: `ctx, cancel := context.WithTimeout(r.Context(), d)` with `defer cancel()`.',
      'Pass ctx to every I/O call: `NewRequestWithContext`, `QueryContext`, and your own functions.',
      'When an error comes back, check `errors.Is(err, context.DeadlineExceeded)` for 504 and `context.Canceled` with `r.Context().Err() != nil` for a client that left.',
      'Hand background work a context from `context.WithoutCancel(r.Context())` plus its own timeout, or send it to a worker queue.',
      'Load-test with a slow dependency and confirm requests fail at the budget, not at the client\'s patience.',
    ],
    rulesOfThumb: [
      'Never write `context.Background()` inside a handler.',
      'Give each downstream call less than the remaining budget, leaving time to write an error response.',
      'When the client is gone, log at a low level and write nothing; it is not a server error.',
      'Context values carry request metadata (IDs, auth principal); business inputs go in parameters.',
    ],
    misconceptions: [
      {
        myth: '`Client.Timeout` alone is enough for outbound calls from a handler.',
        reality: 'A fixed client timeout ignores how much of the request\'s budget is left; passing the request context makes the call stop when the caller stops caring.',
      },
      {
        myth: 'A goroutine started with `r.Context()` will finish its job.',
        reality: 'That context is cancelled when the handler returns, so the background work is cancelled too, often silently.',
      },
    ],
    models: ['follow-one-request', 'tails-not-averages', 'what-if-it-fails'],
  },
}
