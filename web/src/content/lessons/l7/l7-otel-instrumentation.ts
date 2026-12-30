import type { Lesson } from '../../../types/content.ts'
import { fence, go, list, md } from './md-l7b.ts'

export const lesson: Lesson = {
  id: 'l7-otel-instrumentation',
  moduleId: 'l7-m14-opentelemetry',
  title: 'Instrumenting HTTP, gRPC and your code',
  minutes: 16,
  glossary: ['sd-opentelemetry', 'sd-trace', 'sd-context-propagation', 'sd-traceparent', 'sd-cardinality', 'middleware'],
  objectives: [
    'Add library instrumentation for net/http servers and clients and for gRPC',
    'Create manual spans with attributes, events, errors and status where they add insight',
    'Record business metrics with OpenTelemetry counters and histograms',
    'Explain how server and client instrumentation cooperate to propagate context',
  ],
  skills: ['production', 'backend', 'networking'],
  intro: md(
    "With the SDK installed, most telemetry comes for free from **instrumentation libraries**: wrappers in `go.opentelemetry.io/contrib` for `net/http`, gRPC, database drivers and more. They create a server span for every incoming request, a client span for every outgoing call, inject and extract `traceparent`, and record standard RED metrics using OpenTelemetry's semantic conventions.",
    "Manual instrumentation fills the gaps: a span around an expensive computation or a cache lookup, attributes that identify the business entity (`order.id` as an attribute, never as a span name or metric label), and business metrics such as orders placed. The skill is knowing where extra spans add insight and where they're just noise.",
  ),
  analogy: md(
    "Library instrumentation is the building's CCTV covering every entrance and corridor. Manual spans are the notes a detective adds at the few places where the cameras can't see what matters: which safe was opened and what was inside. Putting a camera in every drawer just buries the useful footage.",
  ),
  visual: {
    spec: { kind: 'http', props: { routes: ['POST /orders'], middleware: ['otelhttp', 'auth'], withDB: true } },
    caption: md(
      "`otelhttp.NewHandler` is middleware: it extracts the caller's trace context, starts the server span, and puts it in `r.Context()`. Everything below, including the DB query and outgoing calls through an instrumented transport, becomes a child as long as you pass that ctx. Conceptual model.",
    ),
  },
  internals: md(
    "### HTTP",
    fence(go`// server: one span per request, named by the operation
mux := http.NewServeMux()
mux.HandleFunc("POST /orders", placeOrder)
handler := otelhttp.NewHandler(mux, "orders-api")

// client: one span per outgoing request, traceparent injected
client := &http.Client{
	Transport: otelhttp.NewTransport(http.DefaultTransport),
	Timeout:   2 * time.Second,
}
req, _ := http.NewRequestWithContext(ctx, http.MethodPost, inventoryURL, body) // ctx carries the parent span
resp, err := client.Do(req)`),
    "The handler wrapper also records request-duration histograms. Keep span names low-cardinality and meaningful. Wrapping the whole mux runs before routing, so the span can't know the route yet; one option is wrapping per route, `mux.Handle(\"POST /orders\", otelhttp.NewHandler(h, \"POST /orders\"))`, so the operation name is the pattern.",
    "### gRPC",
    fence(go`srv := grpc.NewServer(grpc.StatsHandler(otelgrpc.NewServerHandler()))
conn, err := grpc.NewClient(target,
	grpc.WithTransportCredentials(creds),
	grpc.WithStatsHandler(otelgrpc.NewClientHandler()))`),
    "`otelgrpc` (in `go.opentelemetry.io/contrib/instrumentation/google.golang.org/grpc/otelgrpc`) uses gRPC's stats-handler hooks rather than interceptors; it propagates context through gRPC metadata.",
    "### Manual spans",
    fence(go`var tracer = otel.Tracer("example.com/orders")

func (s *Service) Place(ctx context.Context, o Order) error {
	ctx, span := tracer.Start(ctx, "Service.Place")
	defer span.End()
	span.SetAttributes(attribute.String("order.id", o.ID), attribute.Int("order.items", len(o.Items)))

	if err := s.reserve(ctx, o); err != nil { // child spans come from ctx
		span.RecordError(err)
		span.SetStatus(codes.Error, "reserve failed") // otel/codes, not gRPC codes
		return err
	}
	span.AddEvent("stock reserved")
	return nil
}`),
    list(
      "Always `defer span.End()`; a span that never ends is never exported.",
      "Use the ctx **returned** by `Start` for nested work, or children attach to the wrong parent.",
      "`RecordError` adds an exception event; `SetStatus(codes.Error, ...)` marks the span failed. Do both for real failures.",
      "Name the tracer after the instrumenting package (its import path).",
    ),
    "### Metrics with the OTel API",
    fence(go`var meter = otel.Meter("example.com/orders")

var ordersPlaced, _ = meter.Int64Counter("orders.placed",
	metric.WithDescription("Orders successfully placed."))
var orderValue, _ = meter.Float64Histogram("orders.value",
	metric.WithUnit("{USD}"))

ordersPlaced.Add(ctx, 1, metric.WithAttributes(attribute.String("payment.method", o.Method)))
orderValue.Record(ctx, o.Total)`),
    "Instruments are created once (package level or in a constructor). The same cardinality rules as Prometheus apply to attributes. Passing `ctx` lets the SDK attach exemplars that link a metric point to the trace that produced it.",
  ),
  deepDive: md(
    "### What not to instrument",
    "A span per function call, per loop iteration, or per cache `Get` on a hot path costs allocations and export bandwidth and makes traces unreadable. Instrument boundaries (network, disk, queues), expensive operations, and decisions that explain latency. For CPU-level detail use profiles, not spans.",
    "### Semantic conventions",
    "OpenTelemetry standardises attribute names (`http.request.method`, `http.response.status_code`, `url.path`, `db.system`, `rpc.method`, ...). Instrumentation libraries emit them; using the same names in manual spans lets backends build consistent views. The conventions are versioned, so pin the `semconv` package version you use.",
  ),
  example: {
    runnable: true,
    code: go`package main

import (
	"context"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
)

type SpanContext struct{ TraceID, SpanID string }

type Span struct {
	Name, Kind string
	SC         SpanContext
	Parent     string
	Status     string
}

var (
	finished []Span
	ids      int
)

func newID(n int) string { ids++; return fmt.Sprintf("%0*x", n, ids) }

type ctxKey struct{}

func spanFrom(ctx context.Context) (SpanContext, bool) {
	sc, ok := ctx.Value(ctxKey{}).(SpanContext)
	return sc, ok
}

func start(ctx context.Context, name, kind string) (context.Context, *Span) {
	parent, ok := spanFrom(ctx)
	if !ok {
		parent = SpanContext{TraceID: newID(32)} // root: new trace
	}
	s := &Span{Name: name, Kind: kind, Parent: parent.SpanID, Status: "ok",
		SC: SpanContext{parent.TraceID, newID(16)}}
	return context.WithValue(ctx, ctxKey{}, s.SC), s
}

// Server instrumentation, like otelhttp.NewHandler.
func traced(name string, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		ctx := r.Context()
		if p := strings.Split(r.Header.Get("traceparent"), "-"); len(p) == 4 {
			ctx = context.WithValue(ctx, ctxKey{}, SpanContext{p[1], p[2]})
		}
		ctx, span := start(ctx, name+" "+r.Method, "server")
		next.ServeHTTP(w, r.WithContext(ctx))
		finished = append(finished, *span)
	})
}

// Client instrumentation, like otelhttp.NewTransport.
type tracingTransport struct{ base http.RoundTripper }

func (t tracingTransport) RoundTrip(r *http.Request) (*http.Response, error) {
	ctx, span := start(r.Context(), "HTTP "+r.Method, "client")
	r = r.Clone(ctx)
	r.Header.Set("traceparent", "00-"+span.SC.TraceID+"-"+span.SC.SpanID+"-01")
	resp, err := t.base.RoundTrip(r)
	if err != nil || resp.StatusCode >= 500 {
		span.Status = "error"
	}
	finished = append(finished, *span)
	return resp, err
}

// inProcess delivers requests straight to a handler: no network needed.
type inProcess struct{ h http.Handler }

func (p inProcess) RoundTrip(r *http.Request) (*http.Response, error) {
	rec := httptest.NewRecorder()
	p.h.ServeHTTP(rec, r)
	return rec.Result(), nil
}

func main() {
	inventory := traced("inventory", http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, span := start(r.Context(), "reserve stock", "internal") // a manual span
		finished = append(finished, *span)
		w.WriteHeader(http.StatusServiceUnavailable)
	}))
	client := &http.Client{Transport: tracingTransport{inProcess{inventory}}}

	orders := traced("orders", http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		req, _ := http.NewRequestWithContext(r.Context(), "POST", "http://inventory.example.com/reserve", nil)
		resp, err := client.Do(req)
		if err == nil {
			io.Copy(io.Discard, resp.Body)
			resp.Body.Close()
		}
		fmt.Fprintln(w, "ok")
	}))

	orders.ServeHTTP(httptest.NewRecorder(), httptest.NewRequest("POST", "/orders", nil))
	for _, s := range finished {
		fmt.Printf("%-18s %-8s span=%s parent=%-16s %s\n", s.Name, s.Kind, s.SC.SpanID, s.Parent, s.Status)
	}
}`,
    expectedOutput: `reserve stock      internal span=0000000000000005 parent=0000000000000004 ok
inventory POST     server   span=0000000000000004 parent=0000000000000003 ok
HTTP POST          client   span=0000000000000003 parent=0000000000000002 error
orders POST        server   span=0000000000000002 parent=                 ok`,
  },
  walkthrough: [
    { lines: [12, 26], text: "A toy tracer with sequential IDs so the output is reproducible (real IDs are random)." },
    { lines: [28, 43], text: "The current span context lives in `context.Context`. `start` creates a child of whatever span is in ctx, or a new root, and returns a ctx carrying the new span." },
    { lines: [45, 56], text: "Server-side instrumentation (what `otelhttp.NewHandler` does): extract `traceparent`, start a server span, and hand the handler a request whose ctx holds it." },
    { lines: [58, 71], text: "Client-side instrumentation (what `otelhttp.NewTransport` does): start a client span from the request's ctx, inject its ID into a **clone** of the request, and mark the span failed on a 5xx or transport error." },
    { lines: [73, 80], text: "Test plumbing: a RoundTripper that calls a handler directly, so the two \"services\" talk without a network." },
    { lines: [82, 98], text: "Inventory adds one manual span and returns 503. Orders calls it with `NewRequestWithContext(r.Context(), ...)`: that ctx is the only thing linking the client span to the orders server span. (Real `otelhttp` would also mark the inventory server span as an error for a 5xx; this toy doesn't.)" },
    { lines: [100, 104], text: "Spans finish innermost first. Reading parents bottom-up: orders server → HTTP client → inventory server → manual span, all in one trace." },
  ],
  mistakes: [
    {
      title: 'Discarding the ctx returned by Start',
      wrong: go`_, span := tracer.Start(ctx, "load")
defer span.End()
rows, err := db.QueryContext(ctx, q) // DB span attaches to the outer parent`,
      right: go`ctx, span := tracer.Start(ctx, "load")
defer span.End()
rows, err := db.QueryContext(ctx, q) // child of "load"`,
      explanation: "The new span is only in the returned ctx. Using the old one makes the tree wrong: work appears as siblings instead of children.",
    },
    {
      title: 'Forgetting to end spans on early returns',
      wrong: go`ctx, span := tracer.Start(ctx, "validate")
if err := check(o); err != nil {
	return err // span never ends, never exported
}
span.End()`,
      right: go`ctx, span := tracer.Start(ctx, "validate")
defer span.End()
if err := check(o); err != nil {
	span.RecordError(err)
	span.SetStatus(codes.Error, "invalid order")
	return err
}`,
      explanation: "`defer span.End()` right after `Start` is the only pattern that survives every return path and panic.",
    },
    {
      title: 'Wrapping the transport but not passing ctx',
      wrong: go`client := &http.Client{Transport: otelhttp.NewTransport(http.DefaultTransport)}
resp, err := client.Get(url) // no ctx: client span is a new root`,
      right: go`req, _ := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
resp, err := client.Do(req)`,
      explanation: "Instrumentation can only find the parent span through the request's context. `client.Get` uses `context.Background()`.",
    },
    {
      title: 'High-cardinality attributes on metrics',
      wrong: go`ordersPlaced.Add(ctx, 1, metric.WithAttributes(attribute.String("customer.id", c.ID)))`,
      right: go`ordersPlaced.Add(ctx, 1, metric.WithAttributes(attribute.String("payment.method", o.Method)))
span.SetAttributes(attribute.String("customer.id", c.ID)) // per-request detail goes on the span`,
      explanation: "Each metric attribute combination is a separate series. Span attributes are per-event and can carry IDs freely.",
    },
  ],
  bestPractices: [
    "Start with library instrumentation (otelhttp, otelgrpc, DB) before writing manual spans.",
    "Add manual spans at boundaries and expensive operations, not around every function.",
    "Always use the returned ctx and `defer span.End()`.",
    "Record errors and set the span status for real failures.",
    "Keep metric attributes bounded; put IDs on spans.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'How do you add OpenTelemetry tracing to a gRPC-Go server with the contrib library?',
      options: [
        '`grpc.NewServer(grpc.StatsHandler(otelgrpc.NewServerHandler()))`',
        '`otelhttp.NewHandler(grpcServer, "grpc")`',
        'Call `tracer.Start` at the top of every handler',
        'gRPC-Go traces automatically once the SDK is installed',
      ],
      answer: 0,
      explanation: "otelgrpc plugs into gRPC's stats handler hooks on both server (`grpc.StatsHandler`) and client (`grpc.WithStatsHandler`).",
    },
    {
      kind: 'mcq',
      prompt: 'A function calls `tracer.Start(ctx, "a")` and ignores the returned ctx, then calls `tracer.Start(ctx, "b")` with the original ctx. How do the spans relate?',
      options: [
        '"b" is a child of "a"',
        '"a" and "b" are siblings under the original parent',
        '"b" replaces "a"',
        'They are in different traces',
      ],
      answer: 1,
      explanation: "Only the returned ctx carries span \"a\". Starting from the original ctx gives \"b\" the original parent.",
    },
    {
      kind: 'findbug',
      prompt: 'This span is never exported when validation fails. Click the line that should change.',
      code: go`func (s *Service) Place(ctx context.Context, o Order) error {
	ctx, span := tracer.Start(ctx, "Service.Place")
	if err := validate(o); err != nil {
		return err
	}
	err := s.repo.Save(ctx, o)
	span.End()
	return err
}`,
      bugLines: [7],
      explanation: "`span.End()` only runs on the success path. Replace it with `defer span.End()` directly after `Start` (line 2).",
    },
  ],
  exercises: [
    {
      id: 'l7-otel-instrumentation-ex1',
      title: 'A tracing http.RoundTripper',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "Implement `Transport.RoundTrip`, the heart of `otelhttp.NewTransport`:",
        list(
          "Start a span named `HTTP <METHOD>`: a child of the span in `req.Context()` (same trace ID, `Parent` = its span ID), or a root with a new 32-char trace ID when there is none. Get IDs from `t.Tracer.id(32)` / `t.Tracer.id(16)`.",
          "Send a **clone** of the request (never modify the caller's) whose `traceparent` header is `00-<trace>-<this span's id>-01`.",
          "Set `Attrs[\"http.response.status_code\"]` from the response; mark `Error` on a transport error or a status ≥ 500.",
          "End the span with `t.Tracer.End(span)` on every path, and return the base transport's response and error.",
        ),
        "Note the starter doesn't import `strconv`; add it if you use it.",
      ),
      starter: go`package main

import (
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"sync"
)

type SpanContext struct{ TraceID, SpanID string }

type Span struct {
	Name   string
	SC     SpanContext
	Parent string
	Attrs  map[string]string
	Error  bool
}

type ctxKey struct{}

func ContextWithSpan(ctx context.Context, sc SpanContext) context.Context {
	return context.WithValue(ctx, ctxKey{}, sc)
}

func SpanFromContext(ctx context.Context) (SpanContext, bool) {
	sc, ok := ctx.Value(ctxKey{}).(SpanContext)
	return sc, ok
}

// Tracer hands out deterministic IDs and collects finished spans.
type Tracer struct {
	mu    sync.Mutex
	next  int
	Spans []Span
}

func (t *Tracer) id(width int) string {
	t.mu.Lock()
	defer t.mu.Unlock()
	t.next++
	return fmt.Sprintf("%0*x", width, t.next)
}

func (t *Tracer) End(s Span) {
	t.mu.Lock()
	defer t.mu.Unlock()
	t.Spans = append(t.Spans, s)
}

// Transport is client-side HTTP instrumentation, like otelhttp.NewTransport.
type Transport struct {
	Base   http.RoundTripper
	Tracer *Tracer
}

// RoundTrip starts a client span named "HTTP <method>" as a child of the span
// in the request's context (or as a new root), sends the request with a
// traceparent header for that span without modifying the caller's request,
// records the status code in Attrs["http.response.status_code"], marks the
// span Error on a transport error or a 5xx response, and ends it.
func (t *Transport) RoundTrip(req *http.Request) (*http.Response, error) {
	// TODO: start a client span, inject traceparent into a clone of req,
	// call t.Base, record the outcome and end the span.
	return t.Base.RoundTrip(req)
}

type handlerRT struct{ h http.Handler }

func (rt handlerRT) RoundTrip(r *http.Request) (*http.Response, error) {
	rec := httptest.NewRecorder()
	rt.h.ServeHTTP(rec, r)
	return rec.Result(), nil
}

func main() {
	tr := &Tracer{}
	backend := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		fmt.Println("backend saw traceparent:", r.Header.Get("traceparent"))
	})
	client := &http.Client{Transport: &Transport{Base: handlerRT{backend}, Tracer: tr}}
	ctx := ContextWithSpan(context.Background(), SpanContext{"4bf92f3577b34da6a3ce929d0e0e4736", "00f067aa0ba902b7"})
	req, _ := http.NewRequestWithContext(ctx, "GET", "http://backend.example.com/items", nil)
	if resp, err := client.Do(req); err == nil {
		resp.Body.Close()
	}
	fmt.Printf("%+v\n", tr.Spans)
}`,
      solution: go`package main

import (
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strconv"
	"sync"
)

type SpanContext struct{ TraceID, SpanID string }

type Span struct {
	Name   string
	SC     SpanContext
	Parent string
	Attrs  map[string]string
	Error  bool
}

type ctxKey struct{}

func ContextWithSpan(ctx context.Context, sc SpanContext) context.Context {
	return context.WithValue(ctx, ctxKey{}, sc)
}

func SpanFromContext(ctx context.Context) (SpanContext, bool) {
	sc, ok := ctx.Value(ctxKey{}).(SpanContext)
	return sc, ok
}

// Tracer hands out deterministic IDs and collects finished spans.
type Tracer struct {
	mu    sync.Mutex
	next  int
	Spans []Span
}

func (t *Tracer) id(width int) string {
	t.mu.Lock()
	defer t.mu.Unlock()
	t.next++
	return fmt.Sprintf("%0*x", width, t.next)
}

func (t *Tracer) End(s Span) {
	t.mu.Lock()
	defer t.mu.Unlock()
	t.Spans = append(t.Spans, s)
}

// Transport is client-side HTTP instrumentation, like otelhttp.NewTransport.
type Transport struct {
	Base   http.RoundTripper
	Tracer *Tracer
}

// RoundTrip starts a client span named "HTTP <method>" as a child of the span
// in the request's context (or as a new root), sends the request with a
// traceparent header for that span without modifying the caller's request,
// records the status code in Attrs["http.response.status_code"], marks the
// span Error on a transport error or a 5xx response, and ends it.
func (t *Transport) RoundTrip(req *http.Request) (*http.Response, error) {
	parent, ok := SpanFromContext(req.Context())
	if !ok {
		parent = SpanContext{TraceID: t.Tracer.id(32)}
	}
	span := Span{
		Name:   "HTTP " + req.Method,
		SC:     SpanContext{TraceID: parent.TraceID, SpanID: t.Tracer.id(16)},
		Parent: parent.SpanID,
		Attrs:  map[string]string{},
	}
	defer func() { t.Tracer.End(span) }()

	out := req.Clone(ContextWithSpan(req.Context(), span.SC))
	out.Header.Set("traceparent", "00-"+span.SC.TraceID+"-"+span.SC.SpanID+"-01")
	resp, err := t.Base.RoundTrip(out)
	if err != nil {
		span.Error = true
		return nil, err
	}
	span.Attrs["http.response.status_code"] = strconv.Itoa(resp.StatusCode)
	span.Error = resp.StatusCode >= 500
	return resp, nil
}

type handlerRT struct{ h http.Handler }

func (rt handlerRT) RoundTrip(r *http.Request) (*http.Response, error) {
	rec := httptest.NewRecorder()
	rt.h.ServeHTTP(rec, r)
	return rec.Result(), nil
}

func main() {
	tr := &Tracer{}
	backend := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		fmt.Println("backend saw traceparent:", r.Header.Get("traceparent"))
	})
	client := &http.Client{Transport: &Transport{Base: handlerRT{backend}, Tracer: tr}}
	ctx := ContextWithSpan(context.Background(), SpanContext{"4bf92f3577b34da6a3ce929d0e0e4736", "00f067aa0ba902b7"})
	req, _ := http.NewRequestWithContext(ctx, "GET", "http://backend.example.com/items", nil)
	if resp, err := client.Do(req); err == nil {
		resp.Body.Close()
	}
	fmt.Printf("%+v\n", tr.Spans)
}`,
      hints: [
        "`req.Clone(ctx)` deep-copies headers, so setting a header on the clone leaves the original untouched.",
        "Build the span first and `defer func() { t.Tracer.End(span) }()` so it ends on every path with its final fields.",
        "Initialise `Attrs` with `map[string]string{}` before writing to it.",
      ],
      check: { type: 'test', testCode: go`package main

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"
)

type captureRT struct {
	got  *http.Request
	code int
	err  error
}

func (c *captureRT) RoundTrip(r *http.Request) (*http.Response, error) {
	c.got = r
	if c.err != nil {
		return nil, c.err
	}
	rec := httptest.NewRecorder()
	rec.WriteHeader(c.code)
	return rec.Result(), nil
}

func TestChildSpanAndInjection(t *testing.T) {
	tr := &Tracer{}
	base := &captureRT{code: 200}
	rt := &Transport{Base: base, Tracer: tr}
	ctx := ContextWithSpan(context.Background(), SpanContext{"4bf92f3577b34da6a3ce929d0e0e4736", "00f067aa0ba902b7"})
	req := httptest.NewRequestWithContext(ctx, "GET", "http://inventory.example.com/items/1", nil)

	resp, err := rt.RoundTrip(req)
	if err != nil || resp.StatusCode != 200 {
		t.Fatalf("RoundTrip = %v, %v", resp, err)
	}
	if req.Header.Get("traceparent") != "" {
		t.Fatal("the caller's request was modified; clone it before setting headers")
	}
	if len(tr.Spans) != 1 {
		t.Fatalf("recorded %d spans, want 1", len(tr.Spans))
	}
	s := tr.Spans[0]
	if s.Name != "HTTP GET" || s.Parent != "00f067aa0ba902b7" || s.SC.TraceID != "4bf92f3577b34da6a3ce929d0e0e4736" || s.SC.SpanID == "" {
		t.Fatalf("span = %+v, want child of the context span in the same trace", s)
	}
	want := "00-4bf92f3577b34da6a3ce929d0e0e4736-" + s.SC.SpanID + "-01"
	if got := base.got.Header.Get("traceparent"); got != want {
		t.Fatalf("outgoing traceparent = %q, want %q (the client span is the downstream parent)", got, want)
	}
	if s.Attrs["http.response.status_code"] != "200" || s.Error {
		t.Fatalf("attrs=%v error=%v, want status 200 and no error", s.Attrs, s.Error)
	}
}

func TestRootAndErrors(t *testing.T) {
	tr := &Tracer{}
	rt := &Transport{Base: &captureRT{code: 503}, Tracer: tr}
	if _, err := rt.RoundTrip(httptest.NewRequest("POST", "http://api.example.com/", nil)); err != nil {
		t.Fatal(err)
	}
	s := tr.Spans[0]
	if s.Parent != "" || len(s.SC.TraceID) != 32 || s.Name != "HTTP POST" {
		t.Fatalf("no span in ctx: want a root span with a 32-char trace ID, got %+v", s)
	}
	if !s.Error || s.Attrs["http.response.status_code"] != "503" {
		t.Fatalf("503 must mark the span as an error and record the code: %+v", s)
	}

	boom := errors.New("connection refused")
	rt = &Transport{Base: &captureRT{err: boom}, Tracer: tr}
	if _, err := rt.RoundTrip(httptest.NewRequest("GET", "http://api.example.com/", nil)); !errors.Is(err, boom) {
		t.Fatalf("transport error must be returned, got %v", err)
	}
	if len(tr.Spans) != 2 || !tr.Spans[1].Error {
		t.Fatalf("transport error must still end the span, marked as error: %+v", tr.Spans)
	}
	var _ http.RoundTripper = rt
}` },
      expectedOutputDescription: '`TestChildSpanAndInjection` and `TestRootAndErrors` pass.',
    },
  ],
  summary: [
    'otelhttp.NewHandler / NewTransport and otelgrpc stats handlers give spans, propagation and RED metrics.',
    'Server instrumentation extracts context; client instrumentation injects it; your ctx connects them.',
    'Manual spans: use the returned ctx, defer End, record errors and set status.',
    'OTel counters and histograms record business metrics with bounded attributes.',
    'Instrument boundaries and expensive work; use profiles for fine-grained CPU detail.',
  ],
  furtherReading: [
    { title: 'OpenTelemetry Go: Instrumentation', url: 'https://opentelemetry.io/docs/languages/go/instrumentation/', kind: 'official' },
    { title: 'Package otelhttp', url: 'https://pkg.go.dev/go.opentelemetry.io/contrib/instrumentation/net/http/otelhttp', kind: 'package' },
    { title: 'Package go.opentelemetry.io/otel', url: 'https://pkg.go.dev/go.opentelemetry.io/otel', kind: 'package' },
    { title: 'OpenTelemetry: Context propagation', url: 'https://opentelemetry.io/docs/concepts/context-propagation/', kind: 'official' },
  ],
  thinking: {
    model:
      'Instrument the boundaries, and let libraries do it: a server span where a request arrives, a client span where one leaves. Your own code adds a span only where someone debugging an incident would ask "how long did this step take?", and an attribute where they would ask "for which order?".',
    questions: [
      'Are the HTTP server, HTTP client, gRPC and database layers already covered by contrib instrumentation?',
      'Is the `ctx` returned by `Start` the one used for the work inside the span?',
      'Does the span end on every path, including errors and early returns?',
      'Would this extra span change a debugging decision, or is it noise?',
      'Is this attribute bounded enough for a metric, or only suitable for a span?',
    ],
    approach: [
      'Wrap the server handler, the client transport and the gRPC stats handlers first.',
      'Send a request and read the tree to find steps that are slow but invisible.',
      'Add manual spans around those steps with `ctx, span := tracer.Start(ctx, name)` and `defer span.End()`.',
      'On error, record it and set the span status; add attributes that identify the business entity.',
      'Add business metrics, with bounded attributes, for the questions the business asks (orders placed, payment outcomes).',
    ],
    rulesOfThumb: [
      'Always shadow `ctx` with the one `Start` returns, or child spans attach to the wrong parent.',
      'High-cardinality values such as order IDs can go on spans, never on metric attributes.',
      'Do not wrap tight loops or cheap functions in spans; use profiles for CPU detail.',
      'Use the semantic-convention attribute names so backends recognise them.',
    ],
    misconceptions: [
      {
        myth: 'More spans means better observability.',
        reality: 'Spans cost money to ship and store, and clutter makes waterfalls harder to read. A span should mark a step someone would actually investigate.',
      },
      {
        myth: 'Wrapping the HTTP transport is enough for outgoing calls to join the trace.',
        reality: 'The transport can only inject what is in the request\'s context, so the request must be built with the current `ctx` (`http.NewRequestWithContext`).',
      },
    ],
    models: ['follow-one-request', 'boundaries-and-contracts', 'measure-before-optimizing'],
  },
}
