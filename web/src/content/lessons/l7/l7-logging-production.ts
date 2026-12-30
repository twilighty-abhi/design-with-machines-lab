import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l7c.ts'

export const lesson: Lesson = {
  id: 'l7-logging-production',
  moduleId: 'l7-m15-structured-logging',
  title: 'Production logging with slog',
  minutes: 14,
  objectives: [
    'Configure a slog.JSONHandler with consistent service-wide fields',
    'Attach a request-scoped logger (request ID, method, path) in middleware and retrieve it from the context',
    'Change the log level at run time with slog.LevelVar',
    'Keep secrets out of logs with LogValuer and ReplaceAttr',
    'Write a handler wrapper that adds context values (request or trace IDs) and survives Logger.With',
  ],
  skills: ['production', 'backend'],
  intro: md(
    "In development you read logs line by line. In production, logs go to a pipeline (Loki, Elasticsearch, Cloud Logging and so on) and you **query** them: \"every error for request `req-7f3a`\", \"all 5xx responses from version 1.4.2\". That only works if every line is machine-readable and every service uses the same field names. That is what structured logging gives you.",
    "`log/slog` (standard library since Go 1.21) is Go's answer. A `Logger` builds `Record`s (time, level, message, key-value `Attr`s), and a `Handler` decides how to encode and where to write them. In production you almost always want `slog.NewJSONHandler` writing to stdout, so the container runtime collects one JSON object per line.",
    "This lesson covers the four things that separate a production logger from `fmt.Println` with extra steps: service-wide fields, request-scoped fields, run-time level control, and redaction.",
  ),
  analogy: md(
    "Think of a shipping label printer in a warehouse. The **handler** is the printer: it decides the label format. `Logger.With` is a pre-printed sticker roll: every label from this roll already carries the warehouse code and the order number. `LevelVar` is the dial on the wall that sets how much detail goes on the label, and you can turn it without restarting the printer. `LogValuer` is the rule that the printer never prints a full credit-card number, no matter who sends the job.",
  ),
  visual: {
    spec: {
      kind: 'http',
      props: {
        routes: ['POST /orders', 'GET /orders/{id}'],
        middleware: ['request-id', 'logging', 'recover'],
        withDB: true,
      },
    },
    caption: md(
      "Follow a request through the middleware chain. The **request-id** middleware reads `X-Request-ID` (or generates one) and stores a logger built with `base.With(\"request_id\", id, ...)` in the request context. Every later layer (logging, handler, repository) pulls that logger from `r.Context()`, so all of the request's lines share the same `request_id` and can be found with one query.",
    ),
  },
  internals: md(
    "### Spec and documented API guarantees",
    "- A `Logger` calls `Handler.Enabled` **before** building the record. Disabled levels cost one method call and an atomic load; the attributes aren't formatted. (Arguments are still evaluated by Go before the call, so an expensive `fmt.Sprintf` argument still runs.)\n- `HandlerOptions.Level` is a `Leveler`. A `*slog.LevelVar` is a `Leveler` whose value can change concurrently, so `lv.Set(slog.LevelDebug)` takes effect for every logger that shares that handler.\n- `Logger.With(args...)` returns a new logger whose handler has those attributes pre-attached (`Handler.WithAttrs`). The built-in handlers **pre-format** them once, so per-call cost doesn't grow with them.\n- If an attribute's value implements `slog.LogValuer`, handlers call `LogValue()` (recursively, with a depth limit) before output. That's the hook for redaction and for lazy, expensive values.\n- `ReplaceAttr` is called for every non-group attribute, including the built-in `time`, `level`, `msg` and `source` keys. Returning a zero `Attr` drops it.",
    "### gc / stdlib implementation details",
    "The JSON handler writes each record with a single `Write` call to the `io.Writer`, guarded by a mutex shared by all loggers derived from that handler, so concurrent goroutines don't interleave lines. `Record` stores the first few attributes inline, which is why `slog` usually avoids allocation for small calls. These are implementation details; don't rely on exact allocation counts.",
    "### Where context comes in",
    "`InfoContext(ctx, ...)` and friends pass `ctx` to `Handler.Handle`. The built-in handlers ignore it, but a wrapper handler can read values from it, such as a request ID or an OpenTelemetry span context, and add them as attributes. That's how logs get correlated with traces without threading IDs through every function call.",
  ),
  deepDive: md(
    "### Correlating logs with traces",
    "With OpenTelemetry (`go.opentelemetry.io/otel/trace`), the active span lives in the context. A wrapper handler can copy its IDs into every record. This snippet is static (the sandbox has no third-party modules):",
    fence(`func (h TraceHandler) Handle(ctx context.Context, r slog.Record) error {
	if sc := trace.SpanContextFromContext(ctx); sc.IsValid() {
		r.AddAttrs(
			slog.String("trace_id", sc.TraceID().String()),
			slog.String("span_id", sc.SpanID().String()),
		)
	}
	return h.Handler.Handle(ctx, r)
}`),
    "Your log backend can then link a log line to its trace and back. OpenTelemetry also publishes an slog bridge (`go.opentelemetry.io/contrib/bridges/otelslog`) that sends records to an OTLP log exporter, if you'd rather ship logs through the collector than through stdout.",
    "### Fan-out and volume control",
    "`slog.NewMultiHandler` (Go 1.26) sends each record to several handlers, for example JSON to stdout plus errors to an alerting sink. For volume, remember that **levels are the first filter**: keep `Info` for one line per request or business event, and use `Debug` for detail you only turn on (via `LevelVar`) while investigating. If one hot path logs too much, sample it in a wrapper handler (log 1 in N records per key) rather than deleting the log line.",
    "### Exposing the level safely",
    "A small admin endpoint that calls `lv.Set` is common. Put it on an internal port or behind authentication: an attacker who can turn on `Debug` can fill your disks and expose whatever debug lines contain.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"context"
	"crypto/rand"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
)

type ctxKey struct{}

func withLogger(ctx context.Context, l *slog.Logger) context.Context {
	return context.WithValue(ctx, ctxKey{}, l)
}

func loggerFrom(ctx context.Context) *slog.Logger {
	if l, ok := ctx.Value(ctxKey{}).(*slog.Logger); ok {
		return l
	}
	return slog.Default()
}

// Token is a secret; LogValue makes every handler print it redacted.
type Token string

func (Token) LogValue() slog.Value { return slog.StringValue("REDACTED") }

func requestLogger(base *slog.Logger, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		id := r.Header.Get("X-Request-ID")
		if id == "" {
			id = rand.Text()
		}
		l := base.With("request_id", id, "method", r.Method, "path", r.URL.Path)
		next.ServeHTTP(w, r.WithContext(withLogger(r.Context(), l)))
	})
}

func createOrder(w http.ResponseWriter, r *http.Request) {
	log := loggerFrom(r.Context())
	log.Debug("validating order")
	log.Info("order created", "order_id", 42, "token", Token("s3cr3t"))
	w.WriteHeader(http.StatusCreated)
}

func main() {
	level := new(slog.LevelVar) // zero value: Info
	h := slog.NewJSONHandler(os.Stdout, &slog.HandlerOptions{
		Level: level,
		ReplaceAttr: func(groups []string, a slog.Attr) slog.Attr {
			if a.Key == slog.TimeKey && len(groups) == 0 {
				return slog.Attr{} // drop time so the output is reproducible
			}
			return a
		},
	})
	base := slog.New(h).With("service", "orders", "version", "1.4.2")
	srv := requestLogger(base, http.HandlerFunc(createOrder))

	req := httptest.NewRequest(http.MethodPost, "/orders", nil)
	req.Header.Set("X-Request-ID", "req-7f3a")
	srv.ServeHTTP(httptest.NewRecorder(), req)

	level.Set(slog.LevelDebug) // e.g. flipped by an admin endpoint
	srv.ServeHTTP(httptest.NewRecorder(), req)
}`,
    expectedOutput: `{"level":"INFO","msg":"order created","service":"orders","version":"1.4.2","request_id":"req-7f3a","method":"POST","path":"/orders","order_id":42,"token":"REDACTED"}
{"level":"DEBUG","msg":"validating order","service":"orders","version":"1.4.2","request_id":"req-7f3a","method":"POST","path":"/orders"}
{"level":"INFO","msg":"order created","service":"orders","version":"1.4.2","request_id":"req-7f3a","method":"POST","path":"/orders","order_id":42,"token":"REDACTED"}`,
  },
  walkthrough: [
    { lines: [12, 23], text: "An unexported key type (`ctxKey{}`) means no other package can collide with or overwrite our context value. `loggerFrom` falls back to `slog.Default()` so code still logs if the middleware wasn't installed, for example in a unit test." },
    { lines: [25, 28], text: "`Token` implements `slog.LogValuer`. Any handler (JSON, text, or a third-party one) calls `LogValue()` before encoding, so the secret can't leak even if someone logs it by accident." },
    { lines: [30, 39], text: "The middleware derives a request-scoped logger once per request with `base.With(...)`. It trusts an incoming `X-Request-ID` (useful behind a proxy that sets it) and otherwise generates one with `crypto/rand.Text()` (Go 1.24). In a public-facing service, validate the length and characters of a client-supplied ID before logging it." },
    { lines: [41, 46], text: "The handler never builds the request fields itself; it just asks the context for the logger. The `Debug` line is filtered out by the handler's level until someone raises verbosity." },
    { lines: [49, 58], text: "One JSON handler for the whole process. `LevelVar`'s zero value is `Info`. `ReplaceAttr` drops the top-level `time` key here only so the output is reproducible; in production keep the timestamp." },
    { lines: [59, 60], text: "Service-wide fields (`service`, `version`) are attached once at startup. Every line now carries them, so a dashboard can split errors by version during a rollout." },
    { lines: [62, 67], text: "The first request logs one line. After `level.Set(slog.LevelDebug)` the **same** loggers, with no restart, also emit the debug line. That's the whole point of `LevelVar`." },
  ],
  mistakes: [
    {
      title: 'Logging secrets or personal data directly',
      wrong: `log.Info("login", "user", u.Email, "password", req.Password)`,
      right: `type Password string

func (Password) LogValue() slog.Value { return slog.StringValue("REDACTED") }

log.Info("login", "user_id", u.ID)`,
      explanation: "Logs are copied to many systems with weaker access controls than your database, and they're kept for a long time. Log stable IDs instead of personal data, and make secret types redact themselves with `LogValuer` so a careless `log.Info(..., \"cfg\", cfg)` can't leak them. A `ReplaceAttr` that drops keys such as `password` or `authorization` is a useful second net.",
    },
    {
      title: 'Embedding slog.Handler in a wrapper without overriding WithAttrs and WithGroup',
      wrong: `type CtxHandler struct{ slog.Handler }

func (h CtxHandler) Handle(ctx context.Context, r slog.Record) error {
	// add request_id from ctx ...
	return h.Handler.Handle(ctx, r)
}`,
      right: `func (h CtxHandler) WithAttrs(as []slog.Attr) slog.Handler {
	return CtxHandler{h.Handler.WithAttrs(as)}
}

func (h CtxHandler) WithGroup(name string) slog.Handler {
	return CtxHandler{h.Handler.WithGroup(name)}
}`,
      explanation: "The promoted `WithAttrs` returns the **inner** handler, so after `logger.With(\"service\", \"orders\")` your wrapper is gone and `request_id` silently stops appearing. It compiles and passes a naive test; it fails in production, where every logger is derived with `With`. Always re-wrap in `WithAttrs` and `WithGroup`.",
    },
    {
      title: 'Odd key-value arguments',
      wrong: `log.Info("login", "user_id", userID, "admin")`,
      right: `log.Info("login", "user_id", userID, "role", "admin")
// or, type-checked:
log.LogAttrs(ctx, slog.LevelInfo, "login",
	slog.Int("user_id", userID), slog.String("role", "admin"))`,
      explanation: md(
        "A dangling key becomes `\"!BADKEY\":\"admin\"` in the output. `go vet` (and so `go test`) catches it:",
        fence(`./main.go:11:2: call to slog.Logger.Info missing a final value`, 'text'),
        "Use `slog.Attr` constructors with `LogAttrs` on hot paths: they're type-checked and avoid boxing values into `any`.",
      ),
    },
    {
      title: 'Putting variable data into the message',
      wrong: `log.Info(fmt.Sprintf("user %d bought %s", id, sku))`,
      right: `log.Info("purchase", "user_id", id, "sku", sku)`,
      explanation: "A message that changes on every call can't be grouped or counted, and the IDs inside it can't be filtered on. Keep `msg` a constant event name and put the variables in attributes. It's also cheaper: the `Sprintf` runs even when the level is disabled.",
    },
  ],
  bestPractices: [
    "Log JSON to stdout, one object per line, and let the platform ship it. Don't manage log files inside containers.",
    "Agree on field names across services (`request_id`, `trace_id`, `user_id`, `status`, `duration_ms`) and attach service-wide fields once with `With`.",
    "Pass loggers (or IDs) through `context.Context` at request boundaries, and use the `...Context` logging methods so handlers can add trace correlation.",
    "Make secret-bearing types implement `slog.LogValuer`; treat logs as data that leaves your security boundary.",
    "Use `slog.LevelVar` so you can raise verbosity during an incident without a redeploy, and protect whatever endpoint changes it.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'A `LevelVar` starts at `Warn` and is lowered to `Info`. `Email` implements `LogValuer`. What is printed?',
      code: `package main

import (
	"log/slog"
	"os"
	"strings"
)

type Email string

func (e Email) LogValue() slog.Value {
	user, domain, ok := strings.Cut(string(e), "@")
	if !ok || user == "" {
		return slog.StringValue("***")
	}
	return slog.StringValue(user[:1] + "***@" + domain)
}

func main() {
	lv := new(slog.LevelVar)
	lv.Set(slog.LevelWarn)
	log := slog.New(slog.NewTextHandler(os.Stdout, &slog.HandlerOptions{
		Level: lv,
		ReplaceAttr: func(_ []string, a slog.Attr) slog.Attr {
			if a.Key == slog.TimeKey {
				return slog.Attr{}
			}
			return a
		},
	}))
	log.Info("signup", "email", Email("ada@example.com"))
	log.Warn("retry", "email", Email("ada@example.com"), "attempt", 2)
	lv.Set(slog.LevelInfo)
	log.Info("signup", "email", Email("bob@example.com"))
}`,
      answer: `level=WARN msg=retry email=a***@example.com attempt=2
level=INFO msg=signup email=b***@example.com`,
      explanation: "The first `Info` is below `Warn` and is dropped. After `lv.Set(slog.LevelInfo)` the same logger emits `Info`. Each `Email` is passed through `LogValue()` before the text handler formats it, and `ReplaceAttr` removed `time`.",
    },
    {
      kind: 'mcq',
      prompt: 'Your service logs with `logger.InfoContext(ctx, ...)`. How do you get the current OpenTelemetry `trace_id` onto every line without passing it to every call?',
      options: [
        'Call `logger.With("trace_id", ...)` once in `main`',
        'Wrap the handler so `Handle` reads the span context from `ctx` and adds `trace_id`',
        'Set `HandlerOptions.AddSource` to true',
        'Use `slog.SetDefault` inside each request',
      ],
      answer: 1,
      explanation: "The trace ID differs per request, so it can't be attached once at startup. A wrapper handler's `Handle(ctx, r)` receives the context of each `...Context` call and can add `trace_id`/`span_id`. `SetDefault` per request would race across concurrent requests.",
    },
    {
      kind: 'findbug',
      prompt: 'This middleware leaks credentials into the logs. Click the line.',
      code: `func logRequests(log *slog.Logger, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()
		next.ServeHTTP(w, r)
		log.Info("request",
			"method", r.Method,
			"path", r.URL.Path,
			"headers", r.Header,
			"duration_ms", time.Since(start).Milliseconds(),
		)
	})
}`,
      bugLines: [8],
      explanation: "`r.Header` includes `Authorization` and `Cookie`. Log an allow-list of headers you need (for example `User-Agent`), or redact sensitive keys in `ReplaceAttr`.",
    },
    {
      kind: 'mcq',
      prompt: 'What does `slog.HandlerOptions.Level` set to a `*slog.LevelVar` give you that a constant `slog.LevelInfo` does not?',
      options: [
        'Faster logging, because LevelVar is cached per goroutine',
        'Per-request log levels',
        'The ability to change the minimum level at run time, safely from any goroutine',
        'Automatic sampling of high-volume lines',
      ],
      answer: 2,
      explanation: "`LevelVar` is a concurrency-safe, mutable `Leveler`. The handler calls `Level()` on each record, so `Set` affects every logger sharing that handler immediately. It doesn't sample or work per request.",
    },
  ],
  exercises: [
    {
      id: 'l7-logging-production-ex1',
      title: 'A context-aware handler that survives With',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Finish `ContextHandler`, a wrapper around any `slog.Handler`:",
        "1. In `Handle`, if `ctx` carries a request ID (stored by `WithRequestID`), add it to the record as `request_id` before delegating.\n2. Override `WithAttrs` and `WithGroup` so they return a `ContextHandler` wrapping the inner handler's result. Otherwise `logger.With(...)` drops your wrapper.",
        "The tests build a JSON handler (with `time` removed) and check exact output, including after `With` and `WithGroup`.",
      ),
      starter: `package main

import (
	"context"
	"log/slog"
	"os"
)

type requestIDKey struct{}

// WithRequestID returns a copy of ctx carrying id.
func WithRequestID(ctx context.Context, id string) context.Context {
	return context.WithValue(ctx, requestIDKey{}, id)
}

// ContextHandler wraps another Handler and adds request_id from the
// context to every record logged with a *Context method.
type ContextHandler struct {
	slog.Handler
}

func (h ContextHandler) Handle(ctx context.Context, r slog.Record) error {
	// TODO: if ctx carries a request ID, add it to r as "request_id".
	return h.Handler.Handle(ctx, r)
}

// TODO: override WithAttrs and WithGroup so the wrapper survives logger.With.

func main() {
	inner := slog.NewJSONHandler(os.Stdout, &slog.HandlerOptions{
		ReplaceAttr: func(groups []string, a slog.Attr) slog.Attr {
			if a.Key == slog.TimeKey && len(groups) == 0 {
				return slog.Attr{}
			}
			return a
		},
	})
	log := slog.New(ContextHandler{inner}).With("service", "orders")
	ctx := WithRequestID(context.Background(), "req-1")
	log.InfoContext(ctx, "order created", "order_id", 42)
	log.Info("no request in scope")
}`,
      solution: `package main

import (
	"context"
	"log/slog"
	"os"
)

type requestIDKey struct{}

// WithRequestID returns a copy of ctx carrying id.
func WithRequestID(ctx context.Context, id string) context.Context {
	return context.WithValue(ctx, requestIDKey{}, id)
}

// ContextHandler wraps another Handler and adds request_id from the
// context to every record logged with a *Context method.
type ContextHandler struct {
	slog.Handler
}

func (h ContextHandler) Handle(ctx context.Context, r slog.Record) error {
	if id, ok := ctx.Value(requestIDKey{}).(string); ok {
		r.AddAttrs(slog.String("request_id", id))
	}
	return h.Handler.Handle(ctx, r)
}

func (h ContextHandler) WithAttrs(attrs []slog.Attr) slog.Handler {
	return ContextHandler{h.Handler.WithAttrs(attrs)}
}

func (h ContextHandler) WithGroup(name string) slog.Handler {
	return ContextHandler{h.Handler.WithGroup(name)}
}

func main() {
	inner := slog.NewJSONHandler(os.Stdout, &slog.HandlerOptions{
		ReplaceAttr: func(groups []string, a slog.Attr) slog.Attr {
			if a.Key == slog.TimeKey && len(groups) == 0 {
				return slog.Attr{}
			}
			return a
		},
	})
	log := slog.New(ContextHandler{inner}).With("service", "orders")
	ctx := WithRequestID(context.Background(), "req-1")
	log.InfoContext(ctx, "order created", "order_id", 42)
	log.Info("no request in scope")
}`,
      hints: [
        "`ctx.Value(requestIDKey{}).(string)` with comma-ok tells you whether an ID is present.",
        "`slog.Record` is passed by value, and `r.AddAttrs(slog.String(\"request_id\", id))` appends to your copy before you call `h.Handler.Handle(ctx, r)`.",
        "`WithAttrs` should be `return ContextHandler{h.Handler.WithAttrs(attrs)}`; `WithGroup` follows the same shape.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"bytes"
	"context"
	"log/slog"
	"strings"
	"testing"
)

func newTestLogger(buf *bytes.Buffer) *slog.Logger {
	inner := slog.NewJSONHandler(buf, &slog.HandlerOptions{
		ReplaceAttr: func(groups []string, a slog.Attr) slog.Attr {
			if a.Key == slog.TimeKey && len(groups) == 0 {
				return slog.Attr{}
			}
			return a
		},
	})
	return slog.New(ContextHandler{inner})
}

func TestAddsRequestID(t *testing.T) {
	var buf bytes.Buffer
	log := newTestLogger(&buf)
	log.InfoContext(WithRequestID(context.Background(), "abc"), "hi")
	want := \`{"level":"INFO","msg":"hi","request_id":"abc"}\`
	if got := strings.TrimSpace(buf.String()); got != want {
		t.Fatalf("got  %s\\nwant %s", got, want)
	}
}

func TestNoRequestID(t *testing.T) {
	var buf bytes.Buffer
	log := newTestLogger(&buf)
	log.Info("hi")
	want := \`{"level":"INFO","msg":"hi"}\`
	if got := strings.TrimSpace(buf.String()); got != want {
		t.Fatalf("got  %s\\nwant %s", got, want)
	}
}

func TestSurvivesWith(t *testing.T) {
	var buf bytes.Buffer
	log := newTestLogger(&buf).With("service", "orders")
	log.InfoContext(WithRequestID(context.Background(), "xyz"), "hi")
	want := \`{"level":"INFO","msg":"hi","service":"orders","request_id":"xyz"}\`
	if got := strings.TrimSpace(buf.String()); got != want {
		t.Fatalf("after With, got  %s\\nwant %s", got, want)
	}
}

func TestSurvivesWithGroup(t *testing.T) {
	var buf bytes.Buffer
	log := newTestLogger(&buf).WithGroup("http")
	log.InfoContext(WithRequestID(context.Background(), "g1"), "hi", "status", 200)
	want := \`{"level":"INFO","msg":"hi","http":{"status":200,"request_id":"g1"}}\`
	if got := strings.TrimSpace(buf.String()); got != want {
		t.Fatalf("after WithGroup, got  %s\\nwant %s", got, want)
	}
}`,
      },
      expectedOutputDescription: 'All four tests pass: `request_id` appears when the context has one, is absent otherwise, and still appears after `With` and `WithGroup`.',
    },
  ],
  summary: [
    'In production, log JSON lines to stdout with consistent field names so logs can be queried, not just read.',
    'Attach service-wide fields once with Logger.With, and request-scoped fields in middleware via the context.',
    'slog.LevelVar changes verbosity at run time for every logger sharing the handler.',
    'LogValuer and ReplaceAttr keep secrets and personal data out of logs.',
    'A wrapper handler can add request or trace IDs from ctx; it must re-wrap in WithAttrs and WithGroup.',
  ],
  furtherReading: [
    { title: 'Package log/slog', url: 'https://pkg.go.dev/log/slog', kind: 'package' },
    { title: 'Go blog: Structured Logging with slog', url: 'https://go.dev/blog/slog', kind: 'blog' },
    { title: 'A Guide to Writing slog Handlers', url: 'https://github.com/golang/example/blob/master/slog-handler-guide/README.md', kind: 'official', note: 'Written by the slog author; covers WithAttrs/WithGroup correctly.' },
    { title: 'OpenTelemetry: Go', url: 'https://opentelemetry.io/docs/languages/go/', kind: 'official' },
  ],
  glossary: ['slog', 'context', 'middleware', 'httptest', 'log-valuer', 'request-context', 'sd-trace'],
  thinking: {
    model:
      'In production nobody reads logs; they query them. Write every line as a database row that a stranger will search at 3 a.m.: a fixed message, consistent keys, the IDs that join it to a request and a trace, and nothing that should never sit in a database.',
    questions: [
      'What query will someone run to find this line, and are the keys they will filter on present?',
      'Does every line from this request carry its request and trace IDs without anyone passing them by hand?',
      'Could any value here be a secret or personal data?',
      'Is the variable data in attributes, with a constant message?',
      'What does this line cost at peak traffic, and is it at the right level?',
    ],
    approach: [
      'Configure one JSON handler on stdout in `main`, with service-wide fields attached via `With`.',
      'In middleware, derive a request-scoped logger (or the IDs) and carry it in the context.',
      'Make types that hold secrets implement `LogValuer`, and add a `ReplaceAttr` safety net for known sensitive keys.',
      'Expose a `LevelVar` so verbosity can change at run time without a deploy.',
      'Test the output by logging into a buffer and asserting on the parsed JSON.',
    ],
    rulesOfThumb: [
      'Constant message, variable attributes: "payment failed" plus `order_id`, not a formatted sentence.',
      'Log an error once, where it is handled, not at every layer it passes through.',
      'Info for events a human cares about; Debug for detail you switch on during an incident.',
      'A wrapper that embeds `slog.Handler` must override `WithAttrs` and `WithGroup`, or it silently falls away after `Logger.With`.',
    ],
    misconceptions: [
      {
        myth: 'Logging more is always safer.',
        reality: 'Volume costs money, buries the signal and raises the chance of leaking secrets. Log what someone will query, and sample the rest.',
      },
      {
        myth: 'Keeping secrets out of logs is a code-review habit.',
        reality: 'Reviews miss things. Make types redact themselves (`LogValuer`) so the safe output is the default.',
      },
    ],
    models: ['follow-one-request', 'think-like-an-attacker'],
  },
}
