import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l3d.ts'

export const lesson: Lesson = {
  id: 'l3-slog-advanced',
  moduleId: 'l3-m29-structured-logging',
  title: 'Loggers with context, groups and custom handlers',
  minutes: 14,
  objectives: [
    'Derive loggers with Logger.With and WithGroup, and nest attributes with slog.Group',
    'Implement slog.LogValuer so a type controls (and redacts) its own log representation',
    'Use the Context variants (InfoContext, ...) so handlers can read request-scoped values',
    'Wrap a Handler to add attributes, overriding WithAttrs and WithGroup so the wrapper survives',
  ],
  skills: ['production', 'interfaces'],
  intro: md(
    "Real services log the same few facts over and over: which service, which request, which user. Repeating `\"service\", \"checkout\"` on every call is noisy and easy to forget. `slog` lets you **derive** loggers: `logger.With(\"service\", \"checkout\")` returns a new `*Logger` whose records all carry that attribute, and the handler can pre-format it once instead of on every call.",
    "Two more tools keep logs safe and organized. **Groups** nest related attributes (`http.method`, `http.status`) under one key. **`LogValuer`** lets a type decide how it appears in logs, which is the reliable way to keep e-mail addresses and tokens out of them.",
    "Finally, the `Handler` interface is small enough to implement or wrap. A wrapper that reads a request ID from `context.Context` and adds it to every record is a common first custom handler; it relies on the `...Context` logging methods passing the context through.",
  ),
  analogy: md(
    "`With` is a letterhead: print the company name and department once, and every page written on that paper carries it. A group is a labeled envelope that keeps related pages together. A `LogValuer` is a person who answers \"who are you?\" with their employee number rather than their home address. A wrapping handler is the mailroom stamp that adds today's tracking number to every outgoing envelope, taken from the work order (the context) it came with.",
  ),
  visual: {
    spec: {
      kind: 'interface',
      props: {
        interfaces: [
          { name: 'slog.Handler', methods: [
            { sig: 'Enabled(context.Context, slog.Level) bool' },
            { sig: 'Handle(context.Context, slog.Record) error' },
            { sig: 'WithAttrs([]slog.Attr) slog.Handler' },
            { sig: 'WithGroup(string) slog.Handler' },
          ] },
          { name: 'slog.LogValuer', methods: [{ sig: 'LogValue() slog.Value' }] },
        ],
        types: [
          { name: 'requestIDHandler', methods: [
            { sig: 'Enabled(context.Context, slog.Level) bool', receiver: 'value' },
            { sig: 'Handle(context.Context, slog.Record) error', receiver: 'value' },
            { sig: 'WithAttrs([]slog.Attr) slog.Handler', receiver: 'value' },
            { sig: 'WithGroup(string) slog.Handler', receiver: 'value' },
          ] },
          { name: 'User', methods: [{ sig: 'LogValue() slog.Value', receiver: 'value' }] },
        ],
      },
    },
    caption: md(
      "The two interfaces this lesson implements. `requestIDHandler` (from the example) satisfies `slog.Handler`: it embeds the inner handler, which promotes `Enabled`, and defines `Handle`, `WithAttrs` and `WithGroup` itself. `User` satisfies `slog.LogValuer`, so handlers call `LogValue` instead of printing its fields.",
    ),
  },
  internals: md(
    "### Documented behavior",
    "- `Logger.With(args...)` returns a new logger whose handler is `h.WithAttrs(attrs)`. `Logger.WithGroup(name)` returns one whose handler is `h.WithGroup(name)`: all **later** attributes, from `With` calls or individual records, are nested under `name`. Neither changes the original logger.\n- `slog.Group(key, args...)` builds a single attribute whose value is a group. `JSONHandler` renders it as a nested object (`\"http\":{\"status\":201}`); `TextHandler` uses dotted keys (`http.status=201`). An empty group is omitted.\n- When a handler formats an attribute it calls `Value.Resolve`, which calls `LogValue` on values that implement `LogValuer`, repeatedly if the result is again a `LogValuer`. Because this happens only for enabled records, `LogValue` is also a way to defer expensive computation.\n- `InfoContext(ctx, ...)` and friends pass `ctx` to `Handler.Enabled` and `Handler.Handle`. The built-in handlers ignore it; custom handlers can read values from it. `Info` without a context passes `context.Background()`.\n- A `Record` passed to `Handle` may share its attribute storage with copies. A handler may add attributes and pass it on once; if it keeps the record or hands it to several handlers, it must `Clone` it first.",
    "### Implementation detail",
    "The built-in handlers pre-format attributes given to `WithAttrs` into a byte buffer, so `logger.With(\"service\", \"checkout\")` costs its formatting once, not per record. This is why `With` is preferred over passing the same attributes on every call.",
    "### The wrapper trap",
    "If a wrapper only embeds `slog.Handler` and overrides `Handle`, the promoted `WithAttrs` returns the **inner** handler, unwrapped. Any logger made with `With` or `WithGroup` silently loses the wrapper's behavior. Always override `WithAttrs` and `WithGroup` to re-wrap the result.",
  ),
  deepDive: md(
    "### LogValuer limits",
    "`LogValue` is honored when the value is an attribute value, including inside groups. It is not consulted when the value is buried inside another struct, slice or map that the handler formats with `encoding/json` or `fmt`: `slog.Any(\"order\", Order{Buyer: u})` prints `Buyer`'s fields directly. Give the outer type a `LogValue` too, or log the pieces as separate attributes.",
    "### Testing a custom handler",
    "`testing/slogtest` (Go 1.21) checks that a `Handler` follows the rules (groups, `WithAttrs`, empty attributes, resolving `LogValuer`s). `slogtest.Run(t, newHandler, result)` (Go 1.22) runs each rule as a subtest. The Go team's [handler-writing guide](https://github.com/golang/example/tree/master/slog-handler-guide) covers the full contract.",
    "### Passing loggers around",
    "Prefer passing a `*slog.Logger` explicitly (a struct field set by the constructor) over hiding it in the context: the dependency is visible and tests can supply one that writes to a buffer. Put request-scoped *values* (request ID, trace ID) in the context and let a handler add them.",
    fence(`type Server struct {
	log *slog.Logger
}

func NewServer(log *slog.Logger) *Server {
	return &Server{log: log.With("component", "server")}
}`),
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"context"
	"log/slog"
	"os"
)

// User controls how it appears in logs: LogValue replaces the struct.
type User struct {
	ID    int
	Email string
	Token string
}

func (u User) LogValue() slog.Value {
	return slog.GroupValue(slog.Int("id", u.ID)) // no email, no token
}

type ctxKey struct{}

// requestIDHandler wraps another Handler and adds request_id from the context.
type requestIDHandler struct {
	slog.Handler
}

func (h requestIDHandler) Handle(ctx context.Context, r slog.Record) error {
	if id, ok := ctx.Value(ctxKey{}).(string); ok {
		r.AddAttrs(slog.String("request_id", id))
	}
	return h.Handler.Handle(ctx, r)
}

func (h requestIDHandler) WithAttrs(attrs []slog.Attr) slog.Handler {
	return requestIDHandler{h.Handler.WithAttrs(attrs)}
}

func (h requestIDHandler) WithGroup(name string) slog.Handler {
	return requestIDHandler{h.Handler.WithGroup(name)}
}

func main() {
	opts := &slog.HandlerOptions{ReplaceAttr: func(groups []string, a slog.Attr) slog.Attr {
		if a.Key == slog.TimeKey && len(groups) == 0 {
			return slog.Attr{}
		}
		return a
	}}
	base := slog.New(requestIDHandler{slog.NewJSONHandler(os.Stdout, opts)})

	// With: attributes attached to every record from this logger.
	log := base.With("service", "checkout")
	log.Info("started", "version", "1.4.2")

	// Group: nest related attributes under one key.
	log.Info("request", slog.Group("http", "method", "POST", "status", 201))

	// LogValuer: the type decides what is safe to log.
	u := User{ID: 42, Email: "ada@example.com", Token: "s3cr3t"}
	log.Info("login", "user", u)

	// Context-aware calls let the handler read request-scoped values.
	ctx := context.WithValue(context.Background(), ctxKey{}, "r-7f3a")
	log.InfoContext(ctx, "order placed", "order_id", 7)

	// WithGroup: every later attribute goes inside "db".
	log.WithGroup("db").Warn("slow query", "table", "orders", "ms", 830)
}`,
    expectedOutput: `{"level":"INFO","msg":"started","service":"checkout","version":"1.4.2"}
{"level":"INFO","msg":"request","service":"checkout","http":{"method":"POST","status":201}}
{"level":"INFO","msg":"login","service":"checkout","user":{"id":42}}
{"level":"INFO","msg":"order placed","service":"checkout","order_id":7,"request_id":"r-7f3a"}
{"level":"WARN","msg":"slow query","service":"checkout","db":{"table":"orders","ms":830}}`,
  },
  walkthrough: [
    { lines: [9, 18], text: "`User` implements `slog.LogValuer`. Whenever a `User` is an attribute value, the handler logs `LogValue()`'s result, a group with only the ID. The e-mail and token can't leak through this path." },
    { lines: [20, 32], text: "The wrapper embeds the real handler (so `Enabled` is promoted) and overrides `Handle`: if the context carries a request ID, it appends an attribute, then delegates." },
    { lines: [34, 40], text: "`WithAttrs` and `WithGroup` re-wrap the inner handler's result. Without these, `base.With(...)` on line 52 would return a plain `JSONHandler` and the request ID would never appear." },
    { lines: [42, 53], text: "Build the handler chain once: JSON handler (time removed for stable output) inside the wrapper. `With` returns a derived logger; every record it writes starts with `service=checkout`." },
    { lines: [55, 60], text: "`slog.Group` nests attributes into an object. The `user` attribute is resolved through `LogValue`, so the output is `{\"id\":42}`." },
    { lines: [62, 64], text: "`InfoContext` passes `ctx` to the handler, which adds `request_id`. The plain `Info` calls above use `context.Background()`, so they have none." },
    { lines: [66, 67], text: "`WithGroup(\"db\")` opens a group: the record's own attributes land inside `db`, while `service`, added before the group was opened, stays at the top level." },
  ],
  mistakes: [
    {
      title: 'A wrapping handler that forgets WithAttrs and WithGroup',
      wrong: `type requestIDHandler struct{ slog.Handler }

func (h requestIDHandler) Handle(ctx context.Context, r slog.Record) error {
	// ... add request_id ...
	return h.Handler.Handle(ctx, r)
}

log := slog.New(requestIDHandler{inner}).With("service", "api")
log.InfoContext(ctx, "hi") // no request_id!`,
      right: `func (h requestIDHandler) WithAttrs(attrs []slog.Attr) slog.Handler {
	return requestIDHandler{h.Handler.WithAttrs(attrs)}
}

func (h requestIDHandler) WithGroup(name string) slog.Handler {
	return requestIDHandler{h.Handler.WithGroup(name)}
}`,
      explanation: "The promoted `WithAttrs` comes from the embedded handler and returns *its* derived handler, dropping the wrapper. Every logger created with `With` (which is most of them) loses the behavior, and nothing reports an error.",
    },
    {
      title: 'Calling Info instead of InfoContext',
      wrong: `func (s *Server) handle(w http.ResponseWriter, r *http.Request) {
	s.log.Info("request done", "status", 200)
}`,
      right: `func (s *Server) handle(w http.ResponseWriter, r *http.Request) {
	s.log.InfoContext(r.Context(), "request done", "status", 200)
}`,
      explanation: "`Info` passes `context.Background()` to the handler, so a handler that adds request or trace IDs from the context has nothing to read. Use the `...Context` variants wherever a request context exists.",
    },
    {
      title: 'Relying on LogValue for a value nested in another struct',
      wrong: `type Order struct {
	ID    int
	Buyer User // User has a redacting LogValue
}

log.Info("order", "order", Order{ID: 1, Buyer: u}) // Buyer's email is printed`,
      right: `log.Info("order", "order_id", o.ID, "buyer", o.Buyer)
// or give Order its own LogValue method`,
      explanation: "Handlers resolve `LogValuer` only for attribute values. A struct is formatted with `encoding/json` (JSONHandler) or `fmt` (TextHandler), which never call `LogValue` on its fields.",
    },
  ],
  bestPractices: [
    "Create component loggers with `With` once (in constructors) rather than repeating attributes on every call.",
    "Implement `LogValue` on types that contain personal data or secrets, returning only safe fields.",
    "Use `InfoContext` and friends whenever a context is available, so handlers can attach request IDs and trace IDs.",
    "When wrapping a handler, override `Handle`, `WithAttrs` and `WithGroup`, and check it with `testing/slogtest`.",
    "Pass `*slog.Logger` explicitly as a dependency; keep request-scoped values, not loggers, in the context.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'Text handler, time removed. What does this print?',
      code: `package main

import (
	"log/slog"
	"os"
)

type Card struct{ Number string }

func (c Card) LogValue() slog.Value {
	return slog.StringValue("****" + c.Number[len(c.Number)-4:])
}

func main() {
	h := slog.NewTextHandler(os.Stdout, &slog.HandlerOptions{
		ReplaceAttr: func(groups []string, a slog.Attr) slog.Attr {
			if a.Key == slog.TimeKey && len(groups) == 0 {
				return slog.Attr{}
			}
			return a
		},
	})
	log := slog.New(h).With("svc", "pay")
	log.Info("charge", "card", Card{"4242424242424242"})
	log.WithGroup("req").Info("done", "status", 200, slog.Group("user", "id", 7))
}`,
      answer: `level=INFO msg=charge svc=pay card=****4242
level=INFO msg=done svc=pay req.status=200 req.user.id=7`,
      explanation: "`LogValue` replaces the card with a masked string. `TextHandler` renders groups as dotted keys. `svc` was added before `WithGroup`, so it stays top level; the record's attributes go under `req`, and the nested `slog.Group` adds another level.",
    },
    {
      kind: 'mcq',
      prompt: 'Why should a wrapping handler override WithAttrs?',
      options: [
        'Because the Handler interface has no default for it, so it won\'t compile',
        'Because otherwise the embedded handler\'s WithAttrs returns an unwrapped handler, and loggers made with With lose the wrapper',
        'To make WithAttrs faster',
        'It only matters for JSONHandler',
      ],
      answer: 1,
      explanation: "Embedding makes it compile, which is the trap: the promoted method returns the inner handler's result. Re-wrap it: `return wrapper{h.Handler.WithAttrs(attrs)}`.",
    },
    {
      kind: 'findbug',
      prompt: 'The handler adds `trace_id` from the context, yet this line never has one. Click the line.',
      code: `func (s *Store) Save(ctx context.Context, o Order) error {
	if err := s.db.Insert(ctx, o); err != nil {
		return fmt.Errorf("insert order %d: %w", o.ID, err)
	}
	s.log.Info("order saved", "order_id", o.ID)
	return nil
}`,
      bugLines: [5],
      explanation: "`Info` passes `context.Background()`. Use `s.log.InfoContext(ctx, \"order saved\", \"order_id\", o.ID)` so the handler sees the trace ID.",
    },
  ],
  exercises: [
    {
      id: 'l3-slog-advanced-ex1',
      title: 'A request ID handler',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Complete `ctxHandler`, a wrapper around another `slog.Handler`:",
        "1. `Handle` adds the attribute `request_id` when `requestID(ctx)` returns a non-empty ID, then delegates to the wrapped handler.\n2. Loggers derived with `With` and `WithGroup` must keep the behavior, so override `WithAttrs` and `WithGroup`.",
        "The test logs JSON into a buffer through `slog.New(ctxHandler{...}).With(\"svc\", \"api\")` and checks the records.",
      ),
      starter: `package main

import (
	"context"
	"log/slog"
	"os"
)

type ctxKey struct{}

func withRequestID(ctx context.Context, id string) context.Context {
	return context.WithValue(ctx, ctxKey{}, id)
}

func requestID(ctx context.Context) string {
	id, _ := ctx.Value(ctxKey{}).(string)
	return id
}

type ctxHandler struct {
	slog.Handler
}

func (h ctxHandler) Handle(ctx context.Context, r slog.Record) error {
	// TODO: add request_id when the context has one
	return h.Handler.Handle(ctx, r)
}

// TODO: WithAttrs and WithGroup

func main() {
	log := slog.New(ctxHandler{slog.NewJSONHandler(os.Stdout, nil)}).With("svc", "api")
	log.InfoContext(withRequestID(context.Background(), "r-1"), "hello")
}`,
      solution: `package main

import (
	"context"
	"log/slog"
	"os"
)

type ctxKey struct{}

func withRequestID(ctx context.Context, id string) context.Context {
	return context.WithValue(ctx, ctxKey{}, id)
}

func requestID(ctx context.Context) string {
	id, _ := ctx.Value(ctxKey{}).(string)
	return id
}

type ctxHandler struct {
	slog.Handler
}

func (h ctxHandler) Handle(ctx context.Context, r slog.Record) error {
	if id := requestID(ctx); id != "" {
		r.AddAttrs(slog.String("request_id", id))
	}
	return h.Handler.Handle(ctx, r)
}

func (h ctxHandler) WithAttrs(attrs []slog.Attr) slog.Handler {
	return ctxHandler{h.Handler.WithAttrs(attrs)}
}

func (h ctxHandler) WithGroup(name string) slog.Handler {
	return ctxHandler{h.Handler.WithGroup(name)}
}

func main() {
	log := slog.New(ctxHandler{slog.NewJSONHandler(os.Stdout, nil)}).With("svc", "api")
	log.InfoContext(withRequestID(context.Background(), "r-1"), "hello")
}`,
      hints: [
        "`r.AddAttrs(slog.String(\"request_id\", id))` adds an attribute to the record before you delegate.",
        "`slog.Logger.With` calls `WithAttrs` on the handler; the embedded one returns an unwrapped handler.",
        "`func (h ctxHandler) WithAttrs(attrs []slog.Attr) slog.Handler { return ctxHandler{h.Handler.WithAttrs(attrs)} }`, and the same shape for `WithGroup`.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"bytes"
	"context"
	"encoding/json"
	"log/slog"
	"testing"
)

func lastRecord(t *testing.T, buf *bytes.Buffer) map[string]any {
	t.Helper()
	lines := bytes.Split(bytes.TrimSpace(buf.Bytes()), []byte("\\n"))
	var m map[string]any
	if err := json.Unmarshal(lines[len(lines)-1], &m); err != nil {
		t.Fatalf("not JSON: %q: %v", buf.String(), err)
	}
	return m
}

func TestRequestID(t *testing.T) {
	var buf bytes.Buffer
	log := slog.New(ctxHandler{slog.NewJSONHandler(&buf, nil)})
	ctx := withRequestID(context.Background(), "r-42")

	log.InfoContext(ctx, "plain")
	if got := lastRecord(t, &buf)["request_id"]; got != "r-42" {
		t.Errorf("request_id = %v, want r-42", got)
	}

	log.Info("no context")
	if _, ok := lastRecord(t, &buf)["request_id"]; ok {
		t.Error("request_id added although the context has none")
	}

	derived := log.With("svc", "api")
	derived.WarnContext(ctx, "derived")
	rec := lastRecord(t, &buf)
	if rec["svc"] != "api" || rec["request_id"] != "r-42" {
		t.Errorf("logger from With: record = %v; want svc=api and request_id=r-42 (override WithAttrs)", rec)
	}

	log.WithGroup("g").InfoContext(ctx, "grouped", "k", 1)
	g, _ := lastRecord(t, &buf)["g"].(map[string]any)
	if g["request_id"] != "r-42" {
		t.Errorf("logger from WithGroup lost the request id: %s (override WithGroup)", buf.String())
	}
}`,
      },
      expectedOutputDescription: '`TestRequestID` passes.',
    },
    {
      id: 'l3-slog-advanced-ex2',
      title: 'Redact a card with LogValue',
      kind: 'challenge',
      difficulty: 'easy',
      prompt: md(
        "Give `Card` a `LogValue() slog.Value` method so that logging it produces a group with the holder's name and only the last four digits:",
        fence(`{"level":"INFO","msg":"charge","card":{"holder":"Ada","last4":"4242"}}`, 'json'),
        "The full number must never appear in the output.",
      ),
      starter: `package main

import (
	"log/slog"
	"os"
)

type Card struct {
	Holder string
	Number string
}

// TODO: implement LogValue

func main() {
	log := slog.New(slog.NewJSONHandler(os.Stdout, nil))
	log.Info("charge", "card", Card{Holder: "Ada", Number: "4242424242424242"})
}`,
      solution: `package main

import (
	"log/slog"
	"os"
)

type Card struct {
	Holder string
	Number string
}

func (c Card) LogValue() slog.Value {
	last4 := c.Number
	if len(last4) > 4 {
		last4 = last4[len(last4)-4:]
	}
	return slog.GroupValue(
		slog.String("holder", c.Holder),
		slog.String("last4", last4),
	)
}

func main() {
	log := slog.New(slog.NewJSONHandler(os.Stdout, nil))
	log.Info("charge", "card", Card{Holder: "Ada", Number: "4242424242424242"})
}`,
      hints: [
        "The method signature is `func (c Card) LogValue() slog.Value`.",
        "`slog.GroupValue(attrs...)` builds a group; the JSON handler prints it as a nested object.",
        "Guard against numbers shorter than four characters before slicing.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"bytes"
	"encoding/json"
	"log/slog"
	"strings"
	"testing"
)

func TestCardLogValue(t *testing.T) {
	var buf bytes.Buffer
	log := slog.New(slog.NewJSONHandler(&buf, nil))
	log.Info("charge", "card", Card{Holder: "Ada", Number: "5555444433332222"})
	if strings.Contains(buf.String(), "5555444433332222") {
		t.Fatalf("full card number leaked: %s", buf.String())
	}
	var rec struct {
		Card map[string]any
	}
	if err := json.Unmarshal(buf.Bytes(), &rec); err != nil {
		t.Fatal(err)
	}
	if rec.Card["holder"] != "Ada" || rec.Card["last4"] != "2222" || len(rec.Card) != 2 {
		t.Errorf("card = %v; want {holder: Ada, last4: 2222}", rec.Card)
	}
}`,
      },
      expectedOutputDescription: '`TestCardLogValue` passes.',
    },
  ],
  summary: [
    'Logger.With attaches attributes to every record; WithGroup nests later attributes under a key; slog.Group nests a single attribute.',
    'LogValuer lets a type choose its log representation: the standard way to redact, and lazy for disabled records.',
    'The ...Context methods pass ctx to the handler, so it can add request-scoped values like request IDs.',
    'A wrapping handler must override WithAttrs and WithGroup, or derived loggers lose the wrapper.',
    'Pass *slog.Logger explicitly; keep values, not loggers, in the context.',
  ],
  furtherReading: [
    { title: 'Package log/slog', url: 'https://pkg.go.dev/log/slog', kind: 'package' },
    { title: 'A Guide to Writing slog Handlers', url: 'https://github.com/golang/example/tree/master/slog-handler-guide', kind: 'repo' },
    { title: 'Package testing/slogtest', url: 'https://pkg.go.dev/testing/slogtest', kind: 'package' },
    { title: 'Structured Logging with slog (Go blog)', url: 'https://go.dev/blog/slog', kind: 'blog' },
  ],
  glossary: ['slog', 'log-valuer', 'context', 'request-context'],
  thinking: {
    model:
      'A log record is a message plus attributes that flows down a chain of handlers. Every design question is about *where* an attribute joins that flow: at the call site, on a derived logger, from the context inside a handler, or from the value itself via `LogValue`.',
    questions: [
      'Which attributes belong on every line from this component, and which only on this one call?',
      'Is this value request-scoped (it lives in ctx) or component-scoped (it lives on a logger)?',
      'Could this value leak a secret or personal data if logged as-is?',
      'If I wrap the handler, do derived loggers (`With`, `WithGroup`) still pass through my wrapper?',
      'What does this cost when the level is disabled?',
    ],
    approach: [
      'List the attributes you want in a typical log line and tag each one: per call, per component, per request, or per value type.',
      'Put per-component attributes on a logger built once with `With`, and pass that logger in explicitly.',
      'Put per-request values in ctx and call the `...Context` methods, so a handler can read them.',
      'Give sensitive or expensive types a `LogValue` method, then check how they render when nested inside other values.',
      'If you write a handler wrapper, write a test that logs through `logger.With(...)` and asserts your wrapper still ran.',
    ],
    rulesOfThumb: [
      'Attach context once, as high up as possible; repeating the same key at every call site is a sign a derived logger is missing.',
      'Redact by type (`LogValue`), not by remembering at each call site; a reviewer cannot spot a forgotten redaction.',
      'Keep values in the context and loggers in struct fields. The exception is a small request-logger helper that the whole team agrees on.',
      'Group keys are part of your log schema: renaming one breaks dashboards and queries just like renaming a column.',
    ],
    misconceptions: [
      {
        myth: 'Calling `Info` with a ctx value nearby is enough for the request ID to show up.',
        reality: 'Only the `...Context` methods hand ctx to the handler; without them the handler never sees the request ID.',
      },
      {
        myth: 'Embedding a Handler in a wrapper struct is a complete wrapper.',
        reality: 'The embedded `WithAttrs` and `WithGroup` return the inner handler, so any derived logger silently drops your wrapper.',
      },
    ],
    models: ['boundaries-and-contracts', 'think-like-an-attacker', 'run-it-in-your-head'],
  },
}
