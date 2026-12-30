import type { Lesson } from '../../../../types/content.ts'
import type { ArchDesign } from '../../../../types/viz.ts'
import { fence, md } from '../b6/md.ts'

const exampleCode = `package main

import (
	"context"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"math/rand/v2"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
)

// SpanContext is the part of a span that crosses process boundaries.
type SpanContext struct {
	TraceID [16]byte
	SpanID  [8]byte
	Sampled bool
}

var errBadHeader = errors.New("invalid traceparent")

// Parse reads a W3C traceparent header: version-traceid-parentid-flags.
func Parse(h string) (SpanContext, error) {
	var sc SpanContext
	p := strings.Split(h, "-")
	if len(p) != 4 || p[0] != "00" || len(p[1]) != 32 || len(p[2]) != 16 || len(p[3]) != 2 || strings.ToLower(h) != h {
		return sc, errBadHeader
	}
	flags, err := hex.DecodeString(p[3])
	if err != nil {
		return sc, errBadHeader
	}
	if _, err := hex.Decode(sc.TraceID[:], []byte(p[1])); err != nil {
		return sc, errBadHeader
	}
	if _, err := hex.Decode(sc.SpanID[:], []byte(p[2])); err != nil {
		return sc, errBadHeader
	}
	if sc.TraceID == [16]byte{} || sc.SpanID == [8]byte{} {
		return sc, errBadHeader // all-zero ids are invalid
	}
	sc.Sampled = flags[0]&0x01 == 1
	return sc, nil
}

func (sc SpanContext) Header() string {
	flags := 0
	if sc.Sampled {
		flags = 1
	}
	return fmt.Sprintf("00-%x-%x-%02x", sc.TraceID, sc.SpanID, flags)
}

type Span struct {
	Name, Kind, Status string
	Ctx                SpanContext
	Parent             [8]byte
	StatusCode         int
}

type spanKey struct{}

// Tracer is a toy SDK: seeded id generator plus an in-memory "exporter".
type Tracer struct {
	mu    sync.Mutex
	rnd   *rand.Rand
	Spans []*Span
}

func (t *Tracer) Start(ctx context.Context, name, kind string) (context.Context, *Span) {
	t.mu.Lock()
	defer t.mu.Unlock()
	s := &Span{Name: name, Kind: kind, Status: "Unset"}
	if parent, ok := ctx.Value(spanKey{}).(SpanContext); ok {
		s.Ctx.TraceID, s.Ctx.Sampled, s.Parent = parent.TraceID, parent.Sampled, parent.SpanID
	} else {
		for i := range s.Ctx.TraceID {
			s.Ctx.TraceID[i] = byte(t.rnd.Uint32())
		}
		s.Ctx.Sampled = true
	}
	for i := range s.Ctx.SpanID {
		s.Ctx.SpanID[i] = byte(t.rnd.Uint32())
	}
	return context.WithValue(ctx, spanKey{}, s.Ctx), s
}

func (t *Tracer) End(s *Span) {
	t.mu.Lock()
	defer t.mu.Unlock()
	t.Spans = append(t.Spans, s)
}

type statusRecorder struct {
	http.ResponseWriter
	status int
}

func (r *statusRecorder) WriteHeader(code int) {
	r.status = code
	r.ResponseWriter.WriteHeader(code)
}

// Middleware extracts the remote parent and wraps the handler in a server span.
func (t *Tracer) Middleware(route string, next http.HandlerFunc) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		ctx := r.Context()
		if sc, err := Parse(r.Header.Get("traceparent")); err == nil {
			ctx = context.WithValue(ctx, spanKey{}, sc)
		}
		ctx, span := t.Start(ctx, route, "server")
		rec := &statusRecorder{ResponseWriter: w, status: http.StatusOK}
		next(rec, r.WithContext(ctx))
		span.StatusCode = rec.status
		if rec.status >= 500 { // server spans: only 5xx are errors
			span.Status = "Error"
		}
		t.End(span)
	})
}

// Get makes an outgoing call in a client span and injects traceparent.
func (t *Tracer) Get(ctx context.Context, url string) (int, error) {
	ctx, span := t.Start(ctx, "GET", "client")
	defer t.End(span)
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return 0, err
	}
	req.Header.Set("traceparent", span.Ctx.Header())
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		span.Status = "Error"
		return 0, err
	}
	defer resp.Body.Close()
	io.Copy(io.Discard, resp.Body)
	span.StatusCode = resp.StatusCode
	if resp.StatusCode >= 400 { // client spans: 4xx and 5xx are errors
		span.Status = "Error"
	}
	return resp.StatusCode, nil
}

func short(b []byte) string {
	if len(b) == 8 && [8]byte(b) == [8]byte{} {
		return "-"
	}
	return hex.EncodeToString(b)[:8]
}

func main() {
	t := &Tracer{rnd: rand.New(rand.NewPCG(7, 7))}

	backendMux := http.NewServeMux()
	backendMux.Handle("GET /stock/{sku}", t.Middleware("GET /stock/{sku}", func(w http.ResponseWriter, r *http.Request) {
		fmt.Println("backend got traceparent:", r.Header.Get("traceparent"))
		if r.PathValue("sku") == "sold-out" {
			w.WriteHeader(http.StatusServiceUnavailable)
		}
	}))
	backend := httptest.NewServer(backendMux)
	defer backend.Close()

	frontMux := http.NewServeMux()
	frontMux.Handle("GET /checkout", t.Middleware("GET /checkout", func(w http.ResponseWriter, r *http.Request) {
		code, err := t.Get(r.Context(), backend.URL+"/stock/"+r.URL.Query().Get("sku"))
		if err != nil || code != http.StatusOK {
			w.WriteHeader(http.StatusBadGateway)
		}
	}))
	front := httptest.NewServer(frontMux)
	defer front.Close()

	call := func(sku, traceparent string) {
		req, _ := http.NewRequest(http.MethodGet, front.URL+"/checkout?sku="+sku, nil)
		if traceparent != "" {
			req.Header.Set("traceparent", traceparent)
		}
		resp, err := http.DefaultClient.Do(req)
		if err != nil {
			fmt.Println("error:", err)
			return
		}
		resp.Body.Close()
	}
	call("book", "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01")     // caller already traced
	call("sold-out", "00-4BF92F3577B34DA6A3CE929D0E0E4736-00F067AA0BA902B7-01") // invalid: uppercase

	fmt.Println("exported spans (in end order):")
	for _, s := range t.Spans {
		fmt.Printf("  %-17s %-6s trace=%s span=%s parent=%s code=%d status=%s\\n",
			s.Name, s.Kind, short(s.Ctx.TraceID[:]), short(s.Ctx.SpanID[:]), short(s.Parent[:]), s.StatusCode, s.Status)
	}
}
`

const traceparentStarter = `package main

import (
	"errors"
	"fmt"
)

var ErrInvalid = errors.New("invalid traceparent")

// ParseTraceparent validates a version-00 W3C traceparent header and returns
// its trace id, parent (span) id and whether the sampled flag is set.
func ParseTraceparent(h string) (traceID, parentID string, sampled bool, err error) {
	// TODO: split on "-", check version "00" and field lengths (32, 16, 2),
	// lowercase hex only, reject all-zero ids, read bit 0 of the flags.
	return "", "", false, ErrInvalid
}

// Child returns the header to send downstream: same trace id and flags,
// with spanID (the caller's own span) as the new parent id.
func Child(h, spanID string) (string, error) {
	// TODO
	return "", ErrInvalid
}

func main() {
	fmt.Println(ParseTraceparent("00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01"))
	fmt.Println(Child("00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01", "b7ad6b7169203331"))
}
`

const traceparentSolution = `package main

import (
	"encoding/hex"
	"errors"
	"fmt"
	"strings"
)

var ErrInvalid = errors.New("invalid traceparent")

// ParseTraceparent validates a version-00 W3C traceparent header and returns
// its trace id, parent (span) id and whether the sampled flag is set.
func ParseTraceparent(h string) (traceID, parentID string, sampled bool, err error) {
	p := strings.Split(h, "-")
	if len(p) != 4 || p[0] != "00" || len(p[1]) != 32 || len(p[2]) != 16 || len(p[3]) != 2 {
		return "", "", false, ErrInvalid
	}
	for _, f := range p[1:] {
		if strings.ToLower(f) != f {
			return "", "", false, ErrInvalid
		}
		if _, err := hex.DecodeString(f); err != nil {
			return "", "", false, ErrInvalid
		}
	}
	if p[1] == strings.Repeat("0", 32) || p[2] == strings.Repeat("0", 16) {
		return "", "", false, ErrInvalid
	}
	flags, _ := hex.DecodeString(p[3])
	return p[1], p[2], flags[0]&0x01 == 1, nil
}

// Child returns the header to send downstream: same trace id and flags,
// with spanID (the caller's own span) as the new parent id.
func Child(h, spanID string) (string, error) {
	traceID, _, sampled, err := ParseTraceparent(h)
	if err != nil {
		return "", err
	}
	flags := "00"
	if sampled {
		flags = "01"
	}
	return "00-" + traceID + "-" + spanID + "-" + flags, nil
}

func main() {
	fmt.Println(ParseTraceparent("00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01"))
	fmt.Println(Child("00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01", "b7ad6b7169203331"))
}
`

const traceparentTest = `package main

import (
	"errors"
	"testing"
)

const valid = "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01"

func TestParseValid(t *testing.T) {
	tid, pid, sampled, err := ParseTraceparent(valid)
	if err != nil || tid != "4bf92f3577b34da6a3ce929d0e0e4736" || pid != "00f067aa0ba902b7" || !sampled {
		t.Fatalf("ParseTraceparent(valid) = %q, %q, %v, %v", tid, pid, sampled, err)
	}
	_, _, sampled, err = ParseTraceparent("00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-00")
	if err != nil || sampled {
		t.Fatalf("flags 00: sampled = %v, err = %v; want false, nil", sampled, err)
	}
	_, _, sampled, err = ParseTraceparent("00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-03")
	if err != nil || !sampled {
		t.Fatalf("flags 03: sampled = %v, err = %v; want true (bit 0 set), nil", sampled, err)
	}
}

func TestParseInvalid(t *testing.T) {
	bad := map[string]string{
		"empty":            "",
		"uppercase":        "00-4BF92F3577B34DA6A3CE929D0E0E4736-00f067aa0ba902b7-01",
		"version ff":       "ff-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01",
		"zero trace id":    "00-00000000000000000000000000000000-00f067aa0ba902b7-01",
		"zero parent id":   "00-4bf92f3577b34da6a3ce929d0e0e4736-0000000000000000-01",
		"short trace id":   "00-4bf92f3577b34da6a3ce929d0e0e47-00f067aa0ba902b7aa-01",
		"not hex":          "00-4bf92f3577b34da6a3ce929d0e0e47zz-00f067aa0ba902b7-01",
		"bad flags":        "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-0x",
		"extra field":      valid + "-01",
		"trailing garbage": valid + "x",
	}
	for name, h := range bad {
		if _, _, _, err := ParseTraceparent(h); !errors.Is(err, ErrInvalid) {
			t.Errorf("%s: err = %v, want ErrInvalid", name, err)
		}
	}
}

func TestChild(t *testing.T) {
	got, err := Child(valid, "b7ad6b7169203331")
	if want := "00-4bf92f3577b34da6a3ce929d0e0e4736-b7ad6b7169203331-01"; err != nil || got != want {
		t.Fatalf("Child = %q, %v; want %q", got, err, want)
	}
	got, err = Child("00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-00", "b7ad6b7169203331")
	if want := "00-4bf92f3577b34da6a3ce929d0e0e4736-b7ad6b7169203331-00"; err != nil || got != want {
		t.Fatalf("unsampled Child = %q, %v; want %q", got, err, want)
	}
	if _, err := Child("garbage", "b7ad6b7169203331"); !errors.Is(err, ErrInvalid) {
		t.Fatalf("Child(garbage) err = %v, want ErrInvalid", err)
	}
}
`

const redStarter = `package main

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"time"
)

// Histogram is an explicit-bucket histogram in the OpenTelemetry style:
// Counts[i] counts values v with Bounds[i-1] < v <= Bounds[i] (non-cumulative);
// the last element, Counts[len(Bounds)], counts values above the last bound.
type Histogram struct {
	Bounds []float64
	Counts []uint64
	Sum    float64
	Count  uint64
}

func NewHistogram(bounds ...float64) *Histogram {
	return &Histogram{Bounds: bounds, Counts: make([]uint64, len(bounds)+1)}
}

func (h *Histogram) Observe(v float64) {
	// TODO: find the first bucket whose bound is >= v (or the overflow bucket),
	// increment it, and update Sum and Count.
}

// RED records Rate, Errors and Duration per route.
type RED struct {
	Now      func() time.Time
	Bounds   []float64             // latency bucket bounds in seconds
	Requests map[string]int        // key: route + " " + status class, e.g. "GET /orders/{id} 5xx"
	Duration map[string]*Histogram // key: route
}

func NewRED(now func() time.Time, bounds ...float64) *RED {
	return &RED{Now: now, Bounds: bounds, Requests: map[string]int{}, Duration: map[string]*Histogram{}}
}

// Instrument wraps next, counting each request under its route and status
// class and recording its duration (seconds) in the route's histogram.
func (m *RED) Instrument(route string, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		// TODO: read m.Now() before and after, capture the status code with a
		// wrapping ResponseWriter (default 200), update m.Requests and m.Duration.
		next.ServeHTTP(w, r)
	})
}

func main() {
	now := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	m := NewRED(func() time.Time { return now }, 0.1, 0.5)
	h := m.Instrument("GET /orders/{id}", http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		now = now.Add(200 * time.Millisecond)
		w.WriteHeader(http.StatusTeapot)
	}))
	h.ServeHTTP(httptest.NewRecorder(), httptest.NewRequest("GET", "/orders/1", nil))
	fmt.Println(m.Requests, m.Duration["GET /orders/{id}"].Counts)
}
`

const redSolution = `package main

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"time"
)

// Histogram is an explicit-bucket histogram in the OpenTelemetry style:
// Counts[i] counts values v with Bounds[i-1] < v <= Bounds[i] (non-cumulative);
// the last element, Counts[len(Bounds)], counts values above the last bound.
type Histogram struct {
	Bounds []float64
	Counts []uint64
	Sum    float64
	Count  uint64
}

func NewHistogram(bounds ...float64) *Histogram {
	return &Histogram{Bounds: bounds, Counts: make([]uint64, len(bounds)+1)}
}

func (h *Histogram) Observe(v float64) {
	i := 0
	for i < len(h.Bounds) && v > h.Bounds[i] {
		i++
	}
	h.Counts[i]++
	h.Sum += v
	h.Count++
}

// RED records Rate, Errors and Duration per route.
type RED struct {
	Now      func() time.Time
	Bounds   []float64             // latency bucket bounds in seconds
	Requests map[string]int        // key: route + " " + status class, e.g. "GET /orders/{id} 5xx"
	Duration map[string]*Histogram // key: route
}

func NewRED(now func() time.Time, bounds ...float64) *RED {
	return &RED{Now: now, Bounds: bounds, Requests: map[string]int{}, Duration: map[string]*Histogram{}}
}

type recorder struct {
	http.ResponseWriter
	status int
}

func (r *recorder) WriteHeader(code int) {
	if r.status == 0 {
		r.status = code
	}
	r.ResponseWriter.WriteHeader(code)
}

func (r *recorder) Write(b []byte) (int, error) {
	if r.status == 0 {
		r.status = http.StatusOK
	}
	return r.ResponseWriter.Write(b)
}

// Instrument wraps next, counting each request under its route and status
// class and recording its duration (seconds) in the route's histogram.
func (m *RED) Instrument(route string, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		start := m.Now()
		rec := &recorder{ResponseWriter: w}
		next.ServeHTTP(rec, r)
		if rec.status == 0 {
			rec.status = http.StatusOK
		}
		m.Requests[fmt.Sprintf("%s %dxx", route, rec.status/100)]++
		h, ok := m.Duration[route]
		if !ok {
			h = NewHistogram(m.Bounds...)
			m.Duration[route] = h
		}
		h.Observe(m.Now().Sub(start).Seconds())
	})
}

func main() {
	now := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	m := NewRED(func() time.Time { return now }, 0.1, 0.5)
	h := m.Instrument("GET /orders/{id}", http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		now = now.Add(200 * time.Millisecond)
		w.WriteHeader(http.StatusTeapot)
	}))
	h.ServeHTTP(httptest.NewRecorder(), httptest.NewRequest("GET", "/orders/1", nil))
	fmt.Println(m.Requests, m.Duration["GET /orders/{id}"].Counts)
}
`

const redTest = `package main

import (
	"math"
	"net/http"
	"net/http/httptest"
	"slices"
	"testing"
	"time"
)

func TestHistogramBuckets(t *testing.T) {
	h := NewHistogram(0.1, 0.5, 1)
	for _, v := range []float64{0.05, 0.1, 0.2, 0.5, 0.7, 3} {
		h.Observe(v)
	}
	if want := []uint64{2, 2, 1, 1}; !slices.Equal(h.Counts, want) {
		t.Fatalf("Counts = %v, want %v (upper bounds are inclusive)", h.Counts, want)
	}
	if h.Count != 6 || math.Abs(h.Sum-4.55) > 1e-9 {
		t.Fatalf("Count, Sum = %d, %v; want 6, 4.55", h.Count, h.Sum)
	}
}

func TestInstrument(t *testing.T) {
	now := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	m := NewRED(func() time.Time { return now }, 0.1, 0.5)
	h := m.Instrument("GET /orders/{id}", http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Query().Get("case") {
		case "fast": // implicit 200 via Write
			now = now.Add(50 * time.Millisecond)
			w.Write([]byte("ok"))
		case "notfound":
			now = now.Add(100 * time.Millisecond)
			http.NotFound(w, r)
		case "fail":
			now = now.Add(800 * time.Millisecond)
			w.WriteHeader(http.StatusServiceUnavailable)
		default: // writes nothing at all: still a 200
			now = now.Add(300 * time.Millisecond)
		}
	}))
	for _, c := range []string{"fast", "fast", "notfound", "fail", "silent"} {
		h.ServeHTTP(httptest.NewRecorder(), httptest.NewRequest("GET", "/orders/1?case="+c, nil))
	}
	want := map[string]int{"GET /orders/{id} 2xx": 3, "GET /orders/{id} 4xx": 1, "GET /orders/{id} 5xx": 1}
	for k, v := range want {
		if m.Requests[k] != v {
			t.Errorf("Requests[%q] = %d, want %d (all: %v)", k, m.Requests[k], v, m.Requests)
		}
	}
	if len(m.Requests) != len(want) {
		t.Errorf("Requests has keys %v, want exactly %v", m.Requests, want)
	}
	d := m.Duration["GET /orders/{id}"]
	if d == nil {
		t.Fatal(\`Duration["GET /orders/{id}"] is nil\`)
	}
	if wantC := []uint64{3, 1, 1}; !slices.Equal(d.Counts, wantC) {
		t.Fatalf("duration Counts = %v, want %v", d.Counts, wantC)
	}
	if math.Abs(d.Sum-1.3) > 1e-9 {
		t.Fatalf("duration Sum = %v s, want 1.3", d.Sum)
	}
}

func TestRoutesAreSeparate(t *testing.T) {
	now := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	m := NewRED(func() time.Time { return now }, 1)
	ok := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {})
	m.Instrument("GET /a", ok).ServeHTTP(httptest.NewRecorder(), httptest.NewRequest("GET", "/a", nil))
	m.Instrument("GET /b", ok).ServeHTTP(httptest.NewRecorder(), httptest.NewRequest("GET", "/b", nil))
	if m.Requests["GET /a 2xx"] != 1 || m.Requests["GET /b 2xx"] != 1 || len(m.Duration) != 2 {
		t.Fatalf("Requests = %v, %d duration histograms; want one per route", m.Requests, len(m.Duration))
	}
}
`

const collectorDesign: ArchDesign = {
  nodes: [
    { id: 'client', kind: 'client', label: 'Browser', x: 80, y: 300 },
    { id: 'checkout', kind: 'go-service', label: 'checkout (Go, OTel SDK)', x: 300, y: 200, replicas: 3 },
    { id: 'inventory', kind: 'go-service', label: 'inventory (Go, OTel SDK)', x: 300, y: 420, replicas: 2 },
    { id: 'db', kind: 'postgres', label: 'Postgres', x: 520, y: 420 },
    { id: 'agent', kind: 'monitoring', label: 'Collector (agent per node)', x: 560, y: 170, config: { receivers: 'otlp', processors: 'memory_limiter, batch' } },
    { id: 'gateway', kind: 'monitoring', label: 'Collector (gateway tier)', x: 760, y: 170, replicas: 2, config: { processors: 'tail_sampling, attributes' } },
    { id: 'traces', kind: 'monitoring', label: 'Trace backend', x: 920, y: 80 },
    { id: 'metrics', kind: 'monitoring', label: 'Metrics backend', x: 920, y: 270 },
  ],
  edges: [
    { id: 'e1', from: 'client', to: 'checkout', protocol: 'https', label: 'traceparent (optional)' },
    { id: 'e2', from: 'checkout', to: 'inventory', protocol: 'http', label: 'traceparent injected' },
    { id: 'e3', from: 'inventory', to: 'db', protocol: 'sql' },
    { id: 'e4', from: 'checkout', to: 'agent', protocol: 'otlp', async: true, label: 'spans + metrics' },
    { id: 'e5', from: 'inventory', to: 'agent', protocol: 'otlp', async: true },
    { id: 'e6', from: 'agent', to: 'gateway', protocol: 'otlp', async: true },
    { id: 'e7', from: 'gateway', to: 'traces', protocol: 'otlp', async: true },
    { id: 'e8', from: 'gateway', to: 'metrics', protocol: 'otlp', async: true },
  ],
  flows: [
    {
      id: 'f1',
      name: 'One request, one trace, exported asynchronously',
      steps: [
        { edge: 'e1', note: 'Server span "GET /checkout" starts; a new trace id unless a valid traceparent arrived.' },
        { edge: 'e2', note: 'Client span "GET"; its span id becomes the parent id in the outgoing traceparent.' },
        { edge: 'e3', note: 'Server span in inventory (same trace id) plus a DB client span.' },
        { edge: 'e3', reverse: true },
        { edge: 'e2', reverse: true },
        { edge: 'e1', reverse: true, note: 'The user has the answer before any telemetry leaves the process.' },
        { edge: 'e4', note: 'The batch span processor exports finished spans every few seconds over OTLP.' },
        { edge: 'e6', note: 'Agent forwards to the gateway; all spans of one trace must reach the same gateway instance for tail sampling.' },
        { edge: 'e7' },
        { edge: 'e8' },
      ],
    },
  ],
}

export const lesson: Lesson = {
  id: 'b7-obs-opentelemetry',
  moduleId: 'b7-m2-observability',
  title: 'Instrumenting with OpenTelemetry',
  minutes: 18,
  glossary: ['sd-opentelemetry', 'sd-otlp', 'sd-otel-collector', 'sd-traceparent', 'sd-trace', 'sd-context-propagation', 'sd-cardinality'],
  objectives: [
    'Separate what libraries do (OpenTelemetry API) from what the application does (SDK setup, exporters, sampling)',
    'Create spans with good names, attributes and status, following the HTTP semantic conventions',
    'Choose the right metric instrument (counter, up-down counter, histogram, observable gauge) and keep attributes low-cardinality',
    'Explain how the W3C traceparent header carries context between services, and implement it',
    'Place the Collector between services and backends, and configure OTLP export from Go',
  ],
  skills: ['reliability', 'production'],
  intro: md(
    "The previous lesson, **Observability and SLOs**, explained the three signals and why OpenTelemetry exists. This lesson is about the work itself: what to put in a Go service so that every request produces a useful trace and a handful of well-shaped metrics, and what happens to that data after it leaves the process.",
    "OpenTelemetry splits the job in two. Code that **produces** telemetry (your handlers, and libraries such as HTTP and database clients) talks only to a small, stable **API**. The **application's `main`** installs an **SDK** behind that API, which decides which spans to keep, batches them and exports them over **OTLP**, usually to a **Collector**. Getting this split right is what lets you change sampling, backends or vendors without touching instrumentation.",
  ),
  analogy: md(
    "Think of a parcel service. Every depot (service) scans the parcel and writes a line on its own log sheet (a **span**). The **tracking number** printed on the label (the **trace id** in `traceparent`) is what lets head office stitch the sheets from twenty depots into one journey. The scanners are standard equipment (the **API**); which sheets get mailed to head office, and how often, is decided by each depot manager (the **SDK** configuration); and the regional sorting office that bundles, filters and forwards them is the **Collector**. If a depot forgets to copy the tracking number onto the next label, the journey breaks into two unrelated pieces.",
  ),
  visual: {
    spec: { kind: 'http', props: { routes: ['GET /checkout', 'GET /stock/{sku}'], middleware: ['otel tracing', 'RED metrics', 'logging'] } },
    caption: md(
      "Model. Instrumentation is middleware: the tracing layer **extracts** `traceparent` from the incoming request, starts a server span named after the **route pattern** and stores it in the request's `context.Context`; the metrics layer times the request and records it by route and status; outgoing calls made with that context **inject** a new `traceparent`. Step through a request and note that the handler itself never touches headers.",
    ),
  },
  moreVisuals: [
    {
      spec: { kind: 'trace-waterfall', props: { preset: 'checkout' } },
      caption: md(
        "Model, illustrative timings. What the trace backend shows once every service's exported spans are assembled by trace id. Every cross-service hop is a **client** span in the caller with a **server** span as its child in the callee; the attributes use semantic-convention keys (`http.route`, `rpc.system`, `db.system`). The ◆ critical path and the largest-self-time span show where the request's time went: here, the payment provider call. Switch to **Async queue** to see a **producer** span whose **consumer** child runs after the request has already returned.",
      ),
    },
  ],
  internals: md(
    "### API, SDK, exporter",
    "- **API** (`go.opentelemetry.io/otel`, `.../otel/trace`, `.../otel/metric`): interfaces such as `trace.Tracer`, `trace.Span`, `metric.Meter`. With no SDK installed, every call is a cheap no-op, which is why libraries can depend on it safely.\n- **SDK** (`go.opentelemetry.io/otel/sdk/trace`, `.../sdk/metric`): `TracerProvider` and `MeterProvider` implementations with a **resource** (who is emitting: `service.name`, `service.version`, `deployment.environment.name`...), a **sampler**, span processors (normally the batching one) and metric readers.\n- **Exporters** (`.../exporters/otlp/otlptrace/otlptracegrpc`, `.../otlpmetric/otlpmetricgrpc` and HTTP variants) speak OTLP. Their endpoint and headers can come from the standard `OTEL_EXPORTER_OTLP_*` environment variables (e.g. `OTEL_EXPORTER_OTLP_ENDPOINT`), and `resource.Default()` reads `OTEL_SERVICE_NAME` and `OTEL_RESOURCE_ATTRIBUTES`.",
    "### Spans: name, kind, attributes, status",
    "- **Name**: low-cardinality. For HTTP servers the semantic conventions use `{method} {route}`, e.g. `GET /orders/{id}`, never the raw path with the id in it.\n- **Kind**: `Server` for handling an incoming request, `Client` for an outgoing call, `Producer`/`Consumer` for messaging, `Internal` otherwise. Backends use kinds to draw service maps.\n- **Attributes** use semantic-convention keys: `http.request.method`, `http.route`, `http.response.status_code`, `server.address`, `db.system`... High-cardinality values (order id, user id) are fine on **spans**, unlike metric attributes.\n- **Status** is `Unset`, `Ok` or `Error`. The HTTP conventions say a **server** span is an error only for `5xx` (a `404` is the client's problem), while a **client** span is an error for `4xx` and `5xx`. Call `span.RecordError(err)` to attach the error as an event and `span.SetStatus(codes.Error, msg)` to mark it; they are separate calls.\n- Always `defer span.End()`: a span that never ends is never exported.",
    "### Metric instruments",
    "- **Counter** (`Int64Counter`, `Float64Counter`): monotonically increasing totals such as requests, bytes sent, retries.\n- **UpDownCounter**: values changed by deltas that go up and down, such as in-flight requests or queue length.\n- **Histogram** (`Float64Histogram`): distributions such as request duration in seconds or payload size.\n- **Observable** (asynchronous) gauges and counters: values read on demand in a callback at collection time, such as pool size, goroutine count or CPU time.",

    "The stable HTTP metric is `http.server.request.duration`, a histogram in **seconds**, whose attributes include method, route and status code. From that one histogram you get all three RED signals: its count is the **R**ate, the count with `5xx` status is the **E**rrors, and the buckets are the **D**uration distribution.",
    "### Propagation",
    "Inside a process the current span travels in `context.Context`, so **every function on the request path must take and pass `ctx`**. Across processes a **propagator** injects it into headers and extracts it on the other side. OpenTelemetry's standard default (`OTEL_PROPAGATORS=tracecontext,baggage`) is W3C Trace Context, but in Go the global propagator is a **no-op until `main` calls `otel.SetTextMapPropagator`** (as in the setup below), a common reason traces silently break at service boundaries. The W3C format is `traceparent: 00-<32 hex trace-id>-<16 hex parent-id>-<2 hex flags>`, where the parent id is the **caller's span id** and flag bit 0 means *sampled*. `tracestate` carries vendor-specific data, and the separate **Baggage** header carries application key/values (which every downstream service can read, so never put secrets in it).",
  ),
  deepDive: md(
    "### What the real API looks like (Go)",
    fence(`// Library or handler code: API only.
var tracer = otel.Tracer("example.com/shop/checkout")
var meter = otel.Meter("example.com/shop/checkout")

func (s *Server) reserve(ctx context.Context, sku string, qty int) error {
	ctx, span := tracer.Start(ctx, "reserve stock",
		trace.WithAttributes(attribute.String("shop.sku", sku), attribute.Int("shop.qty", qty)))
	defer span.End()

	if err := s.inventory.Reserve(ctx, sku, qty); err != nil { // ctx carries the span
		span.RecordError(err)
		span.SetStatus(codes.Error, "reserve failed")
		return err
	}
	s.reserved.Add(ctx, int64(qty), metric.WithAttributes(attribute.String("shop.warehouse", s.region)))
	return nil
}

// Instruments are created once, at startup.
reserved, err := meter.Int64Counter("shop.stock.reserved",
	metric.WithDescription("Units reserved for checkout"), metric.WithUnit("{unit}"))`),
    "### SDK setup in main",
    fence(`res, err := resource.Merge(resource.Default(),
	resource.NewSchemaless(attribute.String("service.version", version)))
if err != nil {
	return err
}
traceExp, err := otlptracegrpc.New(ctx) // OTEL_EXPORTER_OTLP_ENDPOINT, default localhost:4317
if err != nil {
	return err
}
tp := sdktrace.NewTracerProvider(
	sdktrace.WithResource(res),
	sdktrace.WithBatcher(traceExp),
	sdktrace.WithSampler(sdktrace.ParentBased(sdktrace.TraceIDRatioBased(0.1))),
)
metricExp, err := otlpmetricgrpc.New(ctx)
if err != nil {
	return err
}
mp := sdkmetric.NewMeterProvider(
	sdkmetric.WithResource(res),
	sdkmetric.WithReader(sdkmetric.NewPeriodicReader(metricExp)),
)
otel.SetTracerProvider(tp)
otel.SetMeterProvider(mp)
otel.SetTextMapPropagator(propagation.NewCompositeTextMapPropagator(
	propagation.TraceContext{}, propagation.Baggage{}))
defer func() { // flush on shutdown, with a bound
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	_ = tp.Shutdown(ctx)
	_ = mp.Shutdown(ctx)
}()`),
    "The `otelhttp` contrib package (`go.opentelemetry.io/contrib/instrumentation/net/http/otelhttp`) does what this lesson's example does by hand: `otelhttp.NewHandler` creates server spans and the duration histogram, and `otelhttp.NewTransport` creates client spans and injects headers. Its manual equivalent is `otel.GetTextMapPropagator().Inject(ctx, propagation.HeaderCarrier(req.Header))`.",
    "These packages are third-party modules, so they cannot run in this sandbox; the snippets are static. The runnable example below rebuilds the core ideas with the standard library only.",
  ),
  architecture: {
    spec: { kind: 'arch', props: { design: collectorDesign, title: 'Services export OTLP to a Collector pipeline' } },
    caption: md(
      "Model. Each Go service exports over OTLP to a nearby Collector **agent** (sidecar or one per node), which batches and limits memory, then to a **gateway** tier that can tail-sample, scrub attributes and fan out to backends. Services only know one endpoint, so backends can change without a redeploy. All telemetry edges are asynchronous: when the pipeline is down, the SDK drops data, and requests keep working.",
    ),
  },
  tradeoffs: md(
    "### Auto-instrumentation vs manual spans",
    "Wrapping handlers, HTTP transports, gRPC and `database/sql` with contrib instrumentation gives you the request skeleton for almost no code. It cannot know your business steps (\"price cart\", \"reserve stock\"), so add manual spans where latency or failure needs explaining, not around every function: thousands of tiny spans cost more to export and store than they are worth. Go also has an eBPF-based auto-instrumentation project that needs no code change; it trades depth and control for zero effort.",
    "### Export direct vs via a Collector",
    "Exporting straight from the SDK to a vendor is the simplest setup for one service. A Collector adds a component to run, but centralizes credentials, retry and batching, enables tail sampling and attribute redaction, and decouples services from the backend. Most production setups use one.",
    "### gRPC vs HTTP OTLP",
    "OTLP/gRPC (port 4317) is efficient for long-lived connections; OTLP/HTTP (4318, protobuf or JSON) passes through proxies and load balancers that do not speak HTTP/2 well. Both carry the same data.",
    "### Metric attributes",
    "Every distinct attribute set is a separate time series. Route, method and status code are bounded; user id, raw URL and error message are not. Unbounded detail belongs on spans and logs.",
  ),
  example: {
    runnable: true,
    code: exampleCode,
    expectedOutput: `backend got traceparent: 00-4bf92f3577b34da6a3ce929d0e0e4736-0f16963ffe77a583-01
backend got traceparent: 00-18c7169b261e360ec58f3342b9740447-40d951a7b101043e-01
exported spans (in end order):
  GET /stock/{sku}  server trace=4bf92f35 span=fef85112 parent=0f16963f code=200 status=Unset
  GET               client trace=4bf92f35 span=0f16963f parent=1980b593 code=200 status=Unset
  GET /checkout     server trace=4bf92f35 span=1980b593 parent=00f067aa code=200 status=Unset
  GET /stock/{sku}  server trace=18c7169b span=23aa1156 parent=40d951a7 code=503 status=Error
  GET               client trace=18c7169b span=40d951a7 parent=0d396d4f code=503 status=Error
  GET /checkout     server trace=18c7169b span=0d396d4f parent=- code=502 status=Error`,
  },
  walkthrough: [
    { lines: [17, 47], text: "`SpanContext` is the only part of a span that crosses the network. `Parse` validates a version-`00` `traceparent` the way the W3C spec requires: four fields of exact lengths, **lowercase** hex, and neither id all zeros. Anything invalid is ignored and the receiver starts a new trace, rather than failing the request." },
    { lines: [49, 55], text: "`Header` is the inverse: it formats the **current** span's id as the parent id for the next hop. Bit 0 of the flags carries the sampling decision downstream, so every service keeps or drops the same traces (what `ParentBased` sampling does in the real SDK)." },
    { lines: [57, 95], text: "A toy tracer. `Start` looks for a parent in the context: if there is one, the new span joins its trace and records its span id as `Parent`; otherwise it is a **root** span with a fresh trace id. Ids come from a seeded generator so this example's output is reproducible (real SDKs use random ids). `End` hands the span to an in-memory \"exporter\"." },
    { lines: [97, 123], text: "The server middleware: extract, start a server span named after the **route pattern**, run the handler with the new context, and record the status code. A wrapping `ResponseWriter` is the usual way to see the status in Go middleware. Only `5xx` marks a server span as an error." },
    { lines: [125, 146], text: "The client side: a `client` span around the outgoing call, and `traceparent` injected with **this** span's id. The context passed in is the request's context, so the client span becomes a child of the server span. Here `4xx` and `5xx` both mark the span as an error, as the HTTP conventions say for client spans." },
    { lines: [155, 189], text: "Two `httptest` servers on loopback play two services. The handler code never touches tracing headers: it only passes `r.Context()` along, which is the whole contract that instrumentation relies on." },
    { lines: [190, 197], text: "The first call arrives with the W3C spec's example header, so all three spans share trace `4bf92f35...` and the root's parent is the caller's `00f067aa`. The second header is uppercase, which the spec forbids, so a new trace starts (`parent=-`). The `503` from inventory marks both the inventory server span and the checkout client span as errors, and the checkout server span is an error because it answered `502`. Spans are exported in **end** order, innermost first, so a backend must reassemble the tree from parent ids." },
  ],
  failureExperiment: {
    instructions: md(
      "**Break propagation on purpose (real execution):**",
      "1. In `Get` (line 133) comment out the `req.Header.Set(\"traceparent\", ...)` line. Run again: the inventory spans now have their own trace ids and `parent=-`. In a real backend, one request now appears as two unrelated traces, and the slow database call can no longer be tied to the user's checkout. This is the most common instrumentation bug, usually caused by a call that uses `context.Background()` or a client without the instrumented transport.\n2. Restore it, and in the frontend handler replace `r.Context()` with `context.Background()`. The header is still sent, but with a **new** trace id: the client span lost its parent because the context did not carry it.\n3. Change the first call's flags from `-01` to `-00`. The sampled flag propagates (the backend's header ends in `-00`); in a real SDK with `ParentBased` sampling none of those spans would be exported, consistently across services.",
    ),
  },
  production: md(
    "### Checklist for a Go service",
    "- Set `service.name`, `service.version` and `deployment.environment.name` (older semantic-convention versions called it `deployment.environment`) on the resource; without `service.name` most backends show `unknown_service`.\n- Wrap the server with `otelhttp.NewHandler` (or gRPC's stats handler) and every outgoing client with `otelhttp.NewTransport`; instrument `database/sql` and messaging clients the same way.\n- Use the **batch** span processor, never the synchronous one, in production. Call `Shutdown` with a timeout on `SIGTERM` so the last batch is flushed.\n- Sample at the head with `ParentBased(TraceIDRatioBased(p))` and keep errors and slow traces with tail sampling in the Collector.\n- Put `trace_id` and `span_id` into every log line (from `trace.SpanContextFromContext(ctx)`), so a log search leads to the trace.",
    "### A minimal Collector pipeline",
    fence(`receivers:
  otlp:
    protocols:
      grpc:
        endpoint: 0.0.0.0:4317
      http:
        endpoint: 0.0.0.0:4318
processors:
  memory_limiter:
    check_interval: 1s
    limit_mib: 512
  batch: {}
exporters:
  otlphttp:
    endpoint: https://otlp.example.internal
service:
  pipelines:
    traces:
      receivers: [otlp]
      processors: [memory_limiter, batch]
      exporters: [otlphttp]
    metrics:
      receivers: [otlp]
      processors: [memory_limiter, batch]
      exporters: [otlphttp]`, 'yaml'),
    "`memory_limiter` goes first so an overloaded Collector refuses data instead of crashing. Monitor the Collector itself (its own metrics report accepted, refused and dropped items).",
    "### Security and cost",
    "Telemetry is data: span attributes and logs can leak personal data, tokens or SQL with literals. Scrub at the source and again in the Collector, never record `Authorization` headers, and remember that `tracestate` and baggage from an untrusted caller are untrusted input. Trace and log volume is often the largest observability bill; sampling and attribute discipline are cost controls.",
  ),
  mistakes: [
    {
      title: 'Naming spans and metrics after the raw URL',
      wrong: `ctx, span := tracer.Start(ctx, r.Method+" "+r.URL.Path) // "GET /orders/81723"
requests.Add(ctx, 1, metric.WithAttributes(attribute.String("path", r.URL.Path)))`,
      right: `// registered as mux.HandleFunc("/orders/{id}", ...), so r.Pattern is "/orders/{id}"
ctx, span := tracer.Start(ctx, r.Method+" "+r.Pattern, // "GET /orders/{id}"
	trace.WithSpanKind(trace.SpanKindServer))
span.SetAttributes(attribute.String("shop.order_id", r.PathValue("id"))) // detail on the span
requests.Add(ctx, 1, metric.WithAttributes(attribute.String("http.route", r.Pattern)))`,
      explanation: "Every distinct path becomes a separate span name and a separate metric series. Span grouping in the backend breaks, and the metrics backend's series count grows with traffic until it falls over. Name by route pattern (`r.Pattern` is set by `http.ServeMux` since Go 1.23) and put the id in a span attribute. If you register patterns with a method (`\"GET /orders/{id}\"`), `r.Pattern` already includes it: use it as the span name directly, and strip the method for `http.route`.",
    },
    {
      title: 'Starting a span and never ending it',
      wrong: `ctx, span := tracer.Start(ctx, "charge card")
if err := charge(ctx); err != nil {
	return err // span never ends, never exported
}
span.End()`,
      right: `ctx, span := tracer.Start(ctx, "charge card")
defer span.End()
if err := charge(ctx); err != nil {
	span.RecordError(err)
	span.SetStatus(codes.Error, "charge failed")
	return err
}`,
      explanation: "A span is exported only when it ends, so the error path, the one you most need to see, disappears from the trace. `defer span.End()` immediately after `Start`. Also note that `RecordError` alone does not set the status; set `codes.Error` explicitly.",
    },
    {
      title: 'Dropping the context on the way down',
      wrong: `func (s *Server) handle(w http.ResponseWriter, r *http.Request) {
	go s.audit.Record(context.Background(), r.URL.Path)
	rows, err := s.db.Query("SELECT ...") // no ctx
}`,
      right: `func (s *Server) handle(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	go s.audit.Record(context.WithoutCancel(ctx), r.URL.Path) // keeps values, drops cancellation
	rows, err := s.db.QueryContext(ctx, "SELECT ...")
}`,
      explanation: "The current span lives in the context. Calls made without it start new root traces (or no spans at all), so the trace has holes exactly where the time went. For background work that must outlive the request, `context.WithoutCancel` (Go 1.21) keeps the span and other values while removing the request's cancellation.",
    },
    {
      title: 'Calling the SDK from library code',
      explanation: "A library that constructs its own `TracerProvider` or exporter forces a backend and configuration on every application that imports it. Libraries should use only the API (`otel.Tracer(name)`, or accept a `trace.TracerProvider` option) and let `main` decide. With no SDK installed the API is a no-op, so the library costs nothing for users who do not trace.",
    },
  ],
  bestPractices: [
    "Libraries depend on the OpenTelemetry API only; the application's `main` configures the SDK, resource, sampler and exporters once.",
    "Name spans and choose metric attributes from bounded values (route pattern, method, status class); put ids and other high-cardinality detail in span attributes.",
    "Pass `ctx` through every function on the request path and use instrumented HTTP/gRPC/SQL clients so context propagates automatically.",
    "Follow the semantic conventions for attribute names and error status (server spans: 5xx; client spans: 4xx and 5xx).",
    "Export OTLP to a Collector with `memory_limiter` and `batch`; flush the SDK with a bounded `Shutdown` on exit.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: "A reusable Go HTTP client library wants to emit spans. What should it depend on?",
      options: [
        'The OpenTelemetry SDK, with an OTLP exporter configured from environment variables',
        'Only the OpenTelemetry API, optionally accepting a TracerProvider from the caller',
        'A vendor agent, because the API alone cannot produce spans',
        'Nothing; tracing must be added by the application with middleware only',
      ],
      answer: 1,
      explanation: "The API is designed for libraries: it is a no-op until the application installs an SDK, so the library imposes no backend, configuration or cost. Configuring the SDK is the application's job.",
    },
    {
      kind: 'mcq',
      prompt: "A server span for `GET /users/{id}` ends with status `404`. Following the HTTP semantic conventions, what is its span status?",
      options: ['Error, because 4xx is a failure', 'Ok, always set explicitly on success', 'Unset: 4xx on a server span is not an error', 'It depends on the sampler'],
      answer: 2,
      explanation: "For server spans only `5xx` means the server failed; a 404 is a correct answer to a bad request. Client spans differ: for the caller, a 4xx is an error. Instrumentation generally leaves the status `Unset` on success rather than setting `Ok`.",
    },
    {
      kind: 'mcq',
      prompt: "You want to track the number of requests currently being processed. Which instrument fits?",
      options: ['Counter', 'UpDownCounter', 'Histogram', 'A span attribute'],
      answer: 1,
      explanation: "In-flight requests go up and down by deltas (+1 at start, -1 at end): an UpDownCounter. A Counter must only increase; a Histogram records a distribution of values.",
    },
    {
      kind: 'mcq',
      prompt: "Service A receives `traceparent: 00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01`, starts a server span with id `b7ad6b7169203331`, and calls service B. Which header should B receive?",
      options: [
        '00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01',
        '00-4bf92f3577b34da6a3ce929d0e0e4736-b7ad6b7169203331-01',
        '00-b7ad6b7169203331b7ad6b7169203331-00f067aa0ba902b7-01',
        'A new random trace id, because B is a different service',
      ],
      answer: 1,
      explanation: "The trace id stays the same across the whole request; the parent id is the id of the span making the call. (With a client span around the call, as in the example, the parent id would be that client span's id.)",
    },
    {
      kind: 'findbug',
      prompt: "Spans from this handler appear in the backend, but the database spans show up as separate traces. Which line causes it?",
      code: `func (s *Server) getOrder(w http.ResponseWriter, r *http.Request) {
	ctx, span := tracer.Start(r.Context(), "GET /orders/{id}")
	defer span.End()
	id := r.PathValue("id")
	row := s.db.QueryRowContext(context.Background(), "SELECT total FROM orders WHERE id = $1", id)
	var total int
	if err := row.Scan(&total); err != nil {
		span.RecordError(err)
		http.Error(w, "not found", http.StatusNotFound)
		return
	}
	fmt.Fprintln(w, total, ctx.Err())
}`,
      bugLines: [5],
      explanation: "The query uses `context.Background()` instead of `ctx`, so the instrumented driver finds no parent span and starts a new trace. Pass `ctx` (which also makes the query respect the request's cancellation).",
    },
  ],
  exercises: [
    {
      id: 'b7-otel-ex1',
      title: 'Parse and propagate traceparent',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Implement `ParseTraceparent(h)` for version-`00` W3C `traceparent` headers, returning the trace id, parent id and sampled flag, or `ErrInvalid`. Reject: a version other than `00`, wrong field count or lengths (2, 32, 16, 2 hex characters), uppercase or non-hex characters, an all-zero trace id or parent id. The sampled flag is **bit 0** of the flags byte (`03` is sampled).",
        "Then implement `Child(h, spanID)`, the header to send downstream: same trace id and sampled flag (written as `01` or `00`), with `spanID` as the new parent id.",
      ),
      starter: traceparentStarter,
      solution: traceparentSolution,
      hints: [
        "`strings.Split(h, \"-\")` must give exactly 4 parts; check each length before decoding.",
        "`hex.DecodeString` accepts uppercase, so check `strings.ToLower(f) == f` yourself.",
        "Decode the flags with `hex.DecodeString` and test `b[0]&0x01 == 1`.",
      ],
      check: { type: 'test', testCode: traceparentTest },
      expectedOutputDescription: "`go test` passes `TestParseValid`, `TestParseInvalid` and `TestChild`.",
    },
    {
      id: 'b7-otel-ex2',
      title: 'RED middleware with an explicit-bucket histogram',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "Implement `Histogram.Observe` and `RED.Instrument`.",
        "- `Observe(v)`: OpenTelemetry-style explicit buckets, **non-cumulative**: `Counts[i]` counts `Bounds[i-1] < v <= Bounds[i]`, and the last element counts values above the last bound. Update `Sum` and `Count`.\n- `Instrument(route, next)`: time the request with the injected `m.Now` (never `time.Now`), capture the status code (a handler that only calls `Write`, or writes nothing, produced `200`), increment `m.Requests[route + \" \" + class]` where class is `2xx`, `4xx`, `5xx`..., and record the duration in **seconds** in the route's histogram (created on first use with `m.Bounds`).",
        "These are the three RED signals: rate and errors from the counts, duration from the histogram.",
      ),
      starter: redStarter,
      solution: redSolution,
      hints: [
        "Wrap the `ResponseWriter` in a struct with a `status` field; override `WriteHeader` and `Write` (a first `Write` without `WriteHeader` means 200).",
        "The class is `fmt.Sprintf(\"%dxx\", status/100)`.",
        "Upper bounds are inclusive: advance the bucket index while `v > Bounds[i]`.",
      ],
      check: { type: 'test', testCode: redTest },
      expectedOutputDescription: "`go test` passes `TestHistogramBuckets`, `TestInstrument` and `TestRoutesAreSeparate`.",
    },
  ],
  realWorld: md(
    "- **OpenTelemetry** is a CNCF project formed from the merger of OpenTracing and OpenCensus. Its Go documentation lists traces, metrics and logs as stable, and its HTTP semantic conventions define the span names, attributes, error rules and the `http.server.request.duration` histogram used here.\n- **W3C Trace Context** is a W3C Recommendation; that is why a trace started by a browser, a Java gateway or a load balancer can continue in a Go service.\n- Most commercial and open-source observability backends accept **OTLP** directly, and the Collector's contrib distribution ships many receivers and exporters, so instrumentation does not lock a team into a vendor.\n- Go's `net/http` has no built-in tracing; teams use the `otelhttp` contrib package or write middleware like the example, which is a common pattern in Go services.",
  ),
  goConnection: {
    lessons: ['l3-middleware-pattern', 'l3-context-http', 'l3-http-client-production', 'l7-tracing-concepts', 'l7-otel-setup', 'l7-otel-instrumentation', 'l7-metrics-types'],
    note: md(
      "Everything in OpenTelemetry for Go rests on two idioms from the Go track: **`context.Context` as the first parameter** of every function on the request path (the current span is a context value), and **`http.Handler` middleware** plus `http.RoundTripper` wrappers for cross-cutting concerns. Level 7's OpenTelemetry lessons set up the real SDK and exporters against a local Collector.",
    ),
  },
  summary: [
    'Libraries use the OpenTelemetry API (no-op by default); main configures the SDK: resource, sampler, batch processor, OTLP exporters.',
    'Name spans by route pattern, set the right kind, use semantic-convention attributes, and mark errors (server: 5xx; client: 4xx and 5xx).',
    'Pick instruments by shape: counter, up-down counter, histogram, observable; keep metric attributes bounded.',
    'Context propagates in-process via context.Context and across services via traceparent: same trace id, caller span id as parent, sampled flag.',
    'Export through a Collector (memory_limiter, batch, tail sampling) and flush on shutdown.',
  ],
  furtherReading: [
    { title: 'OpenTelemetry: Go', url: 'https://opentelemetry.io/docs/languages/go/', kind: 'official' },
    { title: 'OpenTelemetry: Context propagation', url: 'https://opentelemetry.io/docs/concepts/context-propagation/', kind: 'official' },
    { title: 'Semantic conventions for HTTP spans', url: 'https://opentelemetry.io/docs/specs/semconv/http/http-spans/', kind: 'spec' },
    { title: 'Semantic conventions for HTTP metrics', url: 'https://opentelemetry.io/docs/specs/semconv/http/http-metrics/', kind: 'spec' },
    { title: 'OpenTelemetry Collector', url: 'https://opentelemetry.io/docs/collector/', kind: 'official' },
    { title: 'W3C Trace Context', url: 'https://www.w3.org/TR/trace-context/', kind: 'spec' },
    { title: 'Go: package go.opentelemetry.io/otel', url: 'https://pkg.go.dev/go.opentelemetry.io/otel', kind: 'package' },
  ],
  thinking: {
    model:
      'Instrumentation is a set of breadcrumbs that only helps if every crumb carries the same trail marker. In Go that marker is the context.Context; pass it everywhere, and let main decide where the crumbs are sent.',
    questions: [
      'Is the context passed through every function call and outgoing request on this path?',
      'Does library code use only the OpenTelemetry API, leaving SDK setup to main?',
      'Are span and metric names based on route patterns, not raw URLs with ids?',
      'Are metric attributes bounded, so cardinality cannot explode?',
      'Is the exporter flushed on shutdown, and is sampling decided deliberately?',
    ],
    approach: [
      'In main, set up the resource, sampler, batch span processor and OTLP exporters, and shut them down on exit.',
      'Instrument at boundaries first: incoming HTTP or gRPC, outgoing clients, database calls.',
      'Name spans by operation (route template), set the span kind, and record errors with status.',
      'Choose the instrument by shape: counter for totals, histogram for latencies, up-down counter for in-use values.',
      'Send through a Collector with memory limits, batching and tail sampling, and verify traces end to end.',
    ],
    rulesOfThumb: [
      'Every started span must end, usually with defer span.End().',
      'If a function does I/O, it takes a context.Context as its first parameter.',
      'Never put user ids or raw URLs in metric attributes.',
      'Libraries depend on the API; only the application configures the SDK.',
    ],
    misconceptions: [
      {
        myth: 'Adding the SDK to a library makes it observable.',
        reality: "Libraries should use the API only; the application's SDK setup decides whether and where data goes.",
      },
      {
        myth: 'Tracing every request is always best.',
        reality: 'At scale it is expensive; sampling, especially tail sampling of errors and slow requests, keeps the useful traces.',
      },
    ],
    models: ['follow-one-request', 'boundaries-and-contracts', 'measure-before-optimizing'],
  },
}
