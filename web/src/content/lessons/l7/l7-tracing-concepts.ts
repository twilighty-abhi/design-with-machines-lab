import type { Lesson } from '../../../types/content.ts'
import { fence, go, list, md } from './md-l7b.ts'

export const lesson: Lesson = {
  id: 'l7-tracing-concepts',
  moduleId: 'l7-m12-distributed-tracing',
  title: 'Tracing a request across services',
  minutes: 14,
  glossary: ['sd-trace', 'sd-traceparent', 'sd-context-propagation', 'sd-critical-path', 'sd-opentelemetry'],
  objectives: [
    'Define traces, spans, span context, attributes and events',
    'Explain parent/child relationships and how a span tree forms across services',
    'Read and write the W3C traceparent header and propagate it through context',
    'Correlate logs with traces using the trace ID',
  ],
  skills: ['production', 'distributed', 'networking'],
  intro: md(
    "Logs tell you what one process did; metrics tell you how a fleet is doing. Neither tells you why **one particular request** took 2 seconds when it passed through six services. **Distributed tracing** does: every unit of work records a **span** (name, start, duration, attributes, status), and all spans of one request share a **trace ID** and point to their **parent span**, forming a tree you can draw as a waterfall.",
    "The magic is **context propagation**. Each service reads the trace context from the incoming request, makes it the parent of its own spans, and writes it into every outgoing request. The W3C Trace Context standard defines the header for this, `traceparent`, so services written in different languages with different tracing libraries still produce one connected trace. In Go the trace context rides in `context.Context`, which is one more reason to pass ctx everywhere.",
  ),
  analogy: md(
    "A parcel with a tracking number. Every depot that handles it scans it, recording when it arrived and left, and which depot it came from. The tracking number is the trace ID; each scan is a span; \"came from\" is the parent span ID. If one depot doesn't scan (doesn't propagate), the history has a gap and later scans can't be connected to the first part of the journey.",
  ),
  visual: {
    spec: {
      kind: 'arch',
      props: {
        title: 'One trace, three services',
        showValidation: false,
        design: {
          nodes: [
            { id: 'gw', kind: 'api-gateway', label: 'gateway (root span)', x: 120, y: 260 },
            { id: 'orders', kind: 'go-service', label: 'orders', x: 400, y: 260 },
            { id: 'pay', kind: 'microservice', label: 'payments', x: 700, y: 130 },
            { id: 'inv', kind: 'microservice', label: 'inventory', x: 700, y: 390 },
            { id: 'col', kind: 'monitoring', label: 'trace backend', x: 400, y: 520 },
          ],
          edges: [
            { id: 'e1', from: 'gw', to: 'orders', protocol: 'http', label: 'traceparent: 00-4bf9…-00f0…-01' },
            { id: 'e2', from: 'orders', to: 'pay', protocol: 'grpc', label: 'traceparent: same trace, new parent' },
            { id: 'e3', from: 'orders', to: 'inv', protocol: 'grpc', label: 'traceparent' },
            { id: 'e4', from: 'orders', to: 'col', protocol: 'otlp', async: true, label: 'finished spans' },
          ],
          flows: [
            {
              id: 'f1',
              name: 'POST /checkout',
              steps: [
                { edge: 'e1', note: 'Gateway started the trace and sends its span ID as parent' },
                { edge: 'e2', note: 'orders: server span is the child of the gateway span; client span is parent of payments' },
                { edge: 'e2', reverse: true },
                { edge: 'e3' },
                { edge: 'e3', reverse: true },
                { edge: 'e1', reverse: true },
                { edge: 'e4', note: 'Spans are exported asynchronously, in batches' },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "The trace ID stays the same on every hop; the parent ID changes to whichever span made the call. Spans are sent to the backend separately and assembled there by trace ID. A model of the data flow.",
    ),
  },
  moreVisuals: [
    {
      spec: { kind: 'trace-waterfall', props: { preset: 'checkout' } },
      caption: md(
        "The same kind of request as the backend shows it once the spans are assembled by trace ID: one row per span, indented under its parent, drawn on a shared time axis. Each hop appears twice, as the caller's **client** span and the callee's **server** span; the gap between them is network and queueing time. Step through the spans, and note the highlighted **critical path** and the span with the largest **self time**. The timings are illustrative, not recorded.",
      ),
    },
  ],
  internals: md(
    "### Vocabulary",
    list(
      "**Trace**: all spans for one request, identified by a 16-byte trace ID.",
      "**Span**: one operation: name, start and end time, **kind** (server, client, internal, producer, consumer), status, **attributes** (key/value facts such as `http.request.method`), **events** (timestamped annotations, for example an exception), and the 8-byte span ID of its parent.",
      "**Span context**: the part that propagates: trace ID, span ID, trace flags (the `sampled` bit), and optional vendor `tracestate`.",
      "**Root span**: the one with no parent, usually created by the first service that sees the request.",
    ),
    "### The traceparent header",
    fence(`traceparent: 00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01
             |  |                                |                |
         version  trace-id (16 bytes, hex)   parent-id (8 bytes)  flags (01 = sampled)`, 'text'),
    "All hex is lowercase. An all-zero trace ID or parent ID is invalid, and version `ff` is forbidden. A receiver that gets an invalid header ignores it and starts a new trace. The companion `tracestate` header carries vendor-specific data and is passed along unchanged.",
    "### Propagation in Go",
    "Inside a process the current span travels in `context.Context`. OpenTelemetry's `trace.SpanFromContext(ctx)` reads it, and `tracer.Start(ctx, name)` returns a new ctx whose span is a child of the one in `ctx`. At process boundaries a **propagator** extracts the span context from incoming headers into ctx and injects it from ctx into outgoing headers. Instrumentation for `net/http` and gRPC does both for you, but only if you pass the request's ctx to your outgoing calls.",
    "### Correlating logs",
    "Add the trace ID and span ID to every log line written while handling a request (for example as slog attributes taken from the ctx). Then you can jump from a slow span to its logs, or from an error log to the full trace.",
  ),
  example: {
    runnable: true,
    code: go`package main

import (
	"fmt"
	"net/http"
	"strings"
)

type SpanContext struct {
	TraceID string // 32 hex chars, shared by every span in the trace
	SpanID  string // 16 hex chars, unique per span
	Sampled bool
}

type Span struct {
	Name     string
	SC       SpanContext
	ParentID string
}

var recorded []Span
var nextID = 0

func newSpanID() string { nextID++; return fmt.Sprintf("%016x", nextID) } // deterministic for the demo

func extract(h http.Header) (SpanContext, bool) {
	parts := strings.Split(h.Get("traceparent"), "-")
	if len(parts) != 4 || parts[0] != "00" || len(parts[1]) != 32 || len(parts[2]) != 16 {
		return SpanContext{}, false
	}
	return SpanContext{TraceID: parts[1], SpanID: parts[2], Sampled: parts[3] == "01"}, true
}

func inject(sc SpanContext, h http.Header) {
	flags := "00"
	if sc.Sampled {
		flags = "01"
	}
	h.Set("traceparent", "00-"+sc.TraceID+"-"+sc.SpanID+"-"+flags)
}

// startSpan creates a child of parent: same trace, new span ID.
func startSpan(name string, parent SpanContext) Span {
	return Span{Name: name, SC: SpanContext{parent.TraceID, newSpanID(), parent.Sampled}, ParentID: parent.SpanID}
}

func end(s Span) { recorded = append(recorded, s) }

// handleCheckout is the orders service: one server span, two client calls.
func handleCheckout(in http.Header) {
	parent, _ := extract(in)
	server := startSpan("POST /checkout", parent)
	for _, dep := range []string{"payments.Charge", "inventory.Reserve"} {
		client := startSpan(dep, server.SC)
		out := http.Header{}
		inject(client.SC, out) // the downstream service continues from here
		fmt.Println("->", dep, out.Get("traceparent"))
		end(client)
	}
	end(server)
}

func main() {
	in := http.Header{}
	in.Set("traceparent", "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01")
	handleCheckout(in)
	for _, s := range recorded {
		fmt.Printf("%-18s span=%s parent=%s\n", s.Name, s.SC.SpanID, s.ParentID)
	}
}`,
    expectedOutput: `-> payments.Charge 00-4bf92f3577b34da6a3ce929d0e0e4736-0000000000000002-01
-> inventory.Reserve 00-4bf92f3577b34da6a3ce929d0e0e4736-0000000000000003-01
payments.Charge    span=0000000000000002 parent=0000000000000001
inventory.Reserve  span=0000000000000003 parent=0000000000000001
POST /checkout     span=0000000000000001 parent=00f067aa0ba902b7`,
  },
  walkthrough: [
    { lines: [9, 19], text: "A span context (what propagates) and a span (what gets recorded). Real span IDs are random; this demo numbers them so the output is reproducible." },
    { lines: [26, 32], text: "**Extract**: parse the incoming `traceparent`. (The exercise does full validation.)" },
    { lines: [34, 40], text: "**Inject**: write the span context of the span making the call into the outgoing headers." },
    { lines: [42, 47], text: "A child span keeps the trace ID and sampling decision, gets a new span ID, and records its parent's span ID." },
    { lines: [49, 61], text: "The orders handler: a server span whose parent is the caller's span, then one client span per downstream call. Each outgoing request carries the **client** span's ID as the parent for the next service." },
    { lines: [63, 70], text: "Spans are recorded as they end, so children finish before their parent. A backend rebuilds the tree from the parent IDs: both client spans hang under `POST /checkout`, which hangs under the gateway's span `00f067aa0ba902b7`." },
  ],
  mistakes: [
    {
      title: 'Breaking the chain with context.Background()',
      wrong: go`func (h *Handler) Checkout(w http.ResponseWriter, r *http.Request) {
	err := h.payments.Charge(context.Background(), req) // trace context lost
}`,
      right: go`func (h *Handler) Checkout(w http.ResponseWriter, r *http.Request) {
	err := h.payments.Charge(r.Context(), req)
}`,
      explanation: "The current span lives in the request's ctx. Starting from `Background()` means the payments call becomes the root of a new, disconnected trace, and you lose the deadline too.",
    },
    {
      title: 'Propagating the trace across goroutines incorrectly',
      wrong: go`go func() {
	sendAuditEvent(context.Background(), evt)
}()`,
      right: go`ctx := context.WithoutCancel(r.Context()) // keep values (trace), drop cancellation
go func() {
	sendAuditEvent(ctx, evt)
}()`,
      explanation: "Background work started by a request should still link to its trace. `context.WithoutCancel` (Go 1.21) keeps ctx values such as the span while detaching from the request's cancellation.",
    },
    {
      title: 'Using high-cardinality data as span names',
      wrong: go`ctx, span := tracer.Start(ctx, "GET /users/"+id)`,
      right: go`ctx, span := tracer.Start(ctx, "GET /users/{id}")
span.SetAttributes(attribute.String("user.id", id))`,
      explanation: "Span names should identify a class of operation so backends can group and aggregate them. Put specific values in attributes.",
    },
  ],
  bestPractices: [
    "Pass the request ctx to every downstream call, goroutine and log statement.",
    "Use W3C Trace Context (`traceparent`/`tracestate`) for interoperability.",
    "Name spans by operation (route template, RPC method), put specifics in attributes.",
    "Record errors on spans and set the span status, so failed requests stand out.",
    "Put trace and span IDs in logs to correlate the two signals.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'Service A calls B, which calls C. Which value is identical in the traceparent headers of A→B and B→C?',
      options: ['The parent-id', 'The trace-id', 'Both', 'Neither'],
      answer: 1,
      explanation: "The trace ID is shared by the whole request. The parent-id is the span ID of whichever span made that particular call, so it changes on every hop.",
    },
    {
      kind: 'mcq',
      prompt: 'A service receives `traceparent: 00-00000000000000000000000000000000-00f067aa0ba902b7-01`. What should it do?',
      options: [
        'Use it as-is',
        'Reject the request with 400',
        'Treat the header as invalid and start a new trace',
        'Replace only the trace-id with zeros in outgoing calls',
      ],
      answer: 2,
      explanation: "An all-zero trace ID is invalid per the W3C spec. Tracing must never break requests, so the receiver ignores the header and starts fresh.",
    },
    {
      kind: 'findbug',
      prompt: 'Traces for this handler show the inventory call as a separate trace. Click the line responsible.',
      code: go`func (s *Server) Reserve(w http.ResponseWriter, r *http.Request) {
	ctx, span := tracer.Start(r.Context(), "reserve")
	defer span.End()
	items, err := s.parse(ctx, r.Body)
	if err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	req, _ := http.NewRequest(http.MethodPost, s.inventoryURL, encode(items))
	resp, err := s.client.Do(req)
	// ...
}`,
      bugLines: [9],
      explanation: "`http.NewRequest` uses `context.Background()`, so the instrumented client has no parent span to propagate. Use `http.NewRequestWithContext(ctx, ...)`.",
    },
  ],
  exercises: [
    {
      id: 'l7-tracing-concepts-ex1',
      title: 'Parse and format traceparent',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "Implement `ParseTraceparent` for version `00` of the W3C header: `00-<32 hex trace-id>-<16 hex parent-id>-<2 hex flags>`, exactly 55 characters. Return `ErrInvalid` when:",
        list(
          "the length or the `-` separators are wrong, or the version is not `00`;",
          "any field contains anything other than **lowercase** hex (`0-9a-f`);",
          "the trace ID or the parent ID is all zeros.",
        ),
        "Otherwise decode the IDs into the byte arrays and the flags into `Flags`. `Format` and `Sampled` are done for you. (Real parsers also accept future versions by reading the version-00 prefix; you may reject them here.)",
      ),
      starter: go`package main

import (
	"encoding/hex"
	"errors"
	"fmt"
)

type SpanContext struct {
	TraceID [16]byte
	SpanID  [8]byte
	Flags   byte
}

func (sc SpanContext) Sampled() bool { return sc.Flags&0x01 != 0 }

var ErrInvalid = errors.New("invalid traceparent")

func isLowerHex(s string) bool {
	for i := 0; i < len(s); i++ {
		c := s[i]
		if !('0' <= c && c <= '9' || 'a' <= c && c <= 'f') {
			return false
		}
	}
	return true
}

func allZero(b []byte) bool {
	for _, x := range b {
		if x != 0 {
			return false
		}
	}
	return true
}

// ParseTraceparent parses a version-00 W3C traceparent header:
// "00-" + 32 hex trace-id + "-" + 16 hex parent-id + "-" + 2 hex flags.
func ParseTraceparent(h string) (SpanContext, error) {
	// TODO: check length, separators, version, lowercase hex, and all-zero IDs.
	var sc SpanContext
	hex.Decode(sc.TraceID[:], []byte(h[3:35]))
	hex.Decode(sc.SpanID[:], []byte(h[36:52]))
	sc.Flags = 1
	return sc, nil
}

// Format renders sc as a version-00 traceparent header.
func (sc SpanContext) Format() string {
	return fmt.Sprintf("00-%x-%x-%02x", sc.TraceID, sc.SpanID, sc.Flags)
}

func main() {
	sc, err := ParseTraceparent("00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01")
	fmt.Println(sc.Format(), sc.Sampled(), err)
	_, err = ParseTraceparent("00-00000000000000000000000000000000-00f067aa0ba902b7-01")
	fmt.Println(err)
}`,
      solution: go`package main

import (
	"encoding/hex"
	"errors"
	"fmt"
)

type SpanContext struct {
	TraceID [16]byte
	SpanID  [8]byte
	Flags   byte
}

func (sc SpanContext) Sampled() bool { return sc.Flags&0x01 != 0 }

var ErrInvalid = errors.New("invalid traceparent")

func isLowerHex(s string) bool {
	for i := 0; i < len(s); i++ {
		c := s[i]
		if !('0' <= c && c <= '9' || 'a' <= c && c <= 'f') {
			return false
		}
	}
	return true
}

func allZero(b []byte) bool {
	for _, x := range b {
		if x != 0 {
			return false
		}
	}
	return true
}

// ParseTraceparent parses a version-00 W3C traceparent header:
// "00-" + 32 hex trace-id + "-" + 16 hex parent-id + "-" + 2 hex flags.
func ParseTraceparent(h string) (SpanContext, error) {
	var sc SpanContext
	if len(h) != 55 || h[2] != '-' || h[35] != '-' || h[52] != '-' {
		return sc, ErrInvalid
	}
	version, traceID, spanID, flags := h[0:2], h[3:35], h[36:52], h[53:55]
	if version != "00" || !isLowerHex(traceID) || !isLowerHex(spanID) || !isLowerHex(flags) {
		return sc, ErrInvalid
	}
	hex.Decode(sc.TraceID[:], []byte(traceID))
	hex.Decode(sc.SpanID[:], []byte(spanID))
	var f [1]byte
	hex.Decode(f[:], []byte(flags))
	sc.Flags = f[0]
	if allZero(sc.TraceID[:]) || allZero(sc.SpanID[:]) {
		return SpanContext{}, ErrInvalid
	}
	return sc, nil
}

// Format renders sc as a version-00 traceparent header.
func (sc SpanContext) Format() string {
	return fmt.Sprintf("00-%x-%x-%02x", sc.TraceID, sc.SpanID, sc.Flags)
}

func main() {
	sc, err := ParseTraceparent("00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01")
	fmt.Println(sc.Format(), sc.Sampled(), err)
	_, err = ParseTraceparent("00-00000000000000000000000000000000-00f067aa0ba902b7-01")
	fmt.Println(err)
}`,
      hints: [
        "Check `len(h) == 55` and the dashes at indexes 2, 35 and 52 before slicing.",
        "`encoding/hex` accepts uppercase, so validate characters yourself first, then decode.",
        "Decode the flags into a one-byte array: `var f [1]byte; hex.Decode(f[:], []byte(h[53:55]))`.",
      ],
      check: { type: 'test', testCode: go`package main

import (
	"errors"
	"testing"
)

const valid = "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01"

func TestParseValid(t *testing.T) {
	sc, err := ParseTraceparent(valid)
	if err != nil {
		t.Fatalf("ParseTraceparent(valid) error: %v", err)
	}
	if sc.TraceID[0] != 0x4b || sc.TraceID[15] != 0x36 || sc.SpanID[0] != 0x00 || sc.SpanID[7] != 0xb7 {
		t.Fatalf("decoded IDs wrong: %x %x", sc.TraceID, sc.SpanID)
	}
	if !sc.Sampled() || sc.Flags != 1 {
		t.Fatalf("flags = %02x, want 01 (sampled)", sc.Flags)
	}
	if got := sc.Format(); got != valid {
		t.Fatalf("Format() = %q, want %q", got, valid)
	}
	sc, err = ParseTraceparent("00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-00")
	if err != nil || sc.Sampled() {
		t.Fatalf("flags 00: sampled=%v err=%v, want false, nil", sc.Sampled(), err)
	}
}

func TestParseInvalid(t *testing.T) {
	bad := map[string]string{
		"empty":           "",
		"too short":       "00-4bf92f3577b34da6a3ce929d0e0e473-00f067aa0ba902b7-01",
		"too long":        valid + "-x",
		"uppercase hex":   "00-4BF92F3577B34DA6A3CE929D0E0E4736-00f067aa0ba902b7-01",
		"non-hex":         "00-4bf92f3577b34da6a3ce929d0e0e473g-00f067aa0ba902b7-01",
		"zero trace-id":   "00-00000000000000000000000000000000-00f067aa0ba902b7-01",
		"zero parent-id":  "00-4bf92f3577b34da6a3ce929d0e0e4736-0000000000000000-01",
		"bad separators":  "00_4bf92f3577b34da6a3ce929d0e0e4736_00f067aa0ba902b7_01",
		"version ff":      "ff-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01",
		"non-hex flags":   "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-0z",
		"non-hex version": "0x-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01",
	}
	for name, h := range bad {
		if _, err := ParseTraceparent(h); !errors.Is(err, ErrInvalid) {
			t.Errorf("%s: ParseTraceparent(%q) err = %v, want ErrInvalid", name, h, err)
		}
	}
}` },
      expectedOutputDescription: '`TestParseValid` and `TestParseInvalid` pass.',
    },
  ],
  summary: [
    'A trace is a tree of spans sharing a trace ID; each span records its parent span ID.',
    'Context propagation carries the span context in-process (ctx) and across the wire (traceparent).',
    'traceparent = version-traceid-parentid-flags, lowercase hex; invalid headers start a new trace.',
    'Passing context.Background() anywhere breaks the trace (and the deadline).',
    'Put trace IDs in logs to correlate logs and traces.',
  ],
  furtherReading: [
    { title: 'W3C Trace Context (traceparent header)', url: 'https://www.w3.org/TR/trace-context/#traceparent-header', kind: 'spec' },
    { title: 'OpenTelemetry: Traces', url: 'https://opentelemetry.io/docs/concepts/signals/traces/', kind: 'official' },
    { title: 'OpenTelemetry: Context propagation', url: 'https://opentelemetry.io/docs/concepts/context-propagation/', kind: 'official' },
    { title: 'Dapper, a Large-Scale Distributed Systems Tracing Infrastructure', url: 'https://research.google/pubs/dapper-a-large-scale-distributed-systems-tracing-infrastructure/', kind: 'book', note: 'The 2010 Google paper behind modern tracing.' },
  ],
  thinking: {
    model:
      'A trace is a relay baton passed from hand to hand: each unit of work receives the baton (trace ID plus parent span ID), records its own leg, and hands it on. Any code that does work without taking the baton, or starts a fresh one, breaks the race into pieces nobody can join afterwards.',
    questions: [
      'Where does trace context enter this process, and where does it leave?',
      'Is the `ctx` that carries the span passed all the way down, including into goroutines and outbound clients?',
      'Which spans are children of which, and does the tree match the real call structure?',
      'Is each span name a low-cardinality operation, with the variable parts in attributes?',
      'Can I jump from a log line to its trace and back?',
    ],
    approach: [
      'Follow one request through the code and mark every boundary: incoming handler, outgoing HTTP or gRPC call, queue publish, goroutine spawn.',
      'At each inbound boundary check that context is extracted; at each outbound one, that it is injected.',
      'Search request paths for `context.Background()` and `context.TODO()`; each one is a likely break.',
      'Send one test request and inspect the resulting tree for orphan roots or suspiciously flat spans.',
      'Add the trace ID to the request logger so logs and spans share a key.',
    ],
    rulesOfThumb: [
      'Name spans after the operation (`GET /orders/{id}`), never after the data (`GET /orders/123`).',
      'A goroutine doing request work should receive the request `ctx`; work that outlives the request gets its own trace with a span link.',
      'An orphan root span in the middle of a request almost always means a dropped `ctx` or a missing propagator.',
    ],
    misconceptions: [
      {
        myth: 'Tracing works once each service has an SDK installed.',
        reality: 'Spans from different services join into one trace only if context is propagated across every hop, in a header format both sides agree on.',
      },
      {
        myth: 'A trace ID is just a request ID that each service can generate.',
        reality: 'It must come from the incoming `traceparent` when one is present; generating a fresh one per service splits the trace.',
      },
    ],
    models: ['follow-one-request', 'boundaries-and-contracts'],
  },
}
