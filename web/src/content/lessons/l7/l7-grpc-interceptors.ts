import type { Lesson } from '../../../types/content.ts'
import { fence, go, list, md } from './md-l7b.ts'

export const lesson: Lesson = {
  id: 'l7-grpc-interceptors',
  moduleId: 'l7-m09-grpc',
  title: 'Interceptors, errors and metadata',
  minutes: 14,
  glossary: ['sd-grpc', 'middleware', 'errors-as', 'context', 'recover'],
  objectives: [
    'Write unary server interceptors and chain them in a deliberate order',
    'Read and send metadata (headers) for auth tokens and request ids',
    'Choose the right gRPC status code and map domain errors to it in one place',
    'Recover from handler panics without leaking internals to clients',
  ],
  skills: ['networking', 'backend', 'errors'],
  intro: md(
    "Interceptors are gRPC's middleware: functions that wrap every RPC so logging, authentication, metrics, tracing and panic recovery live in one place instead of in every handler. There are four flavours (unary/stream × server/client), all with the same idea: receive the call, optionally do work, invoke `handler` (or `invoker`), and inspect the result.",
    "The result of an RPC is a **status**: a code from a fixed set of 17 plus a message. Clients branch on the code, so choosing codes carefully is API design. Request-scoped data that isn't part of the message, such as tokens and request IDs, travels as **metadata**, which is HTTP/2 headers exposed through the `ctx`.",
  ),
  analogy: md(
    "Interceptors are the layers of security and reception a visitor passes through before reaching an office: a guard checks the badge (auth), a receptionist logs the visit (logging), and a first-aider stands by in case something goes wrong (recovery). The status code is the standard form everyone fills in on the way out, so any visitor can read \"not found\" or \"come back later\" regardless of which office they visited.",
  ),
  visual: {
    spec: { kind: 'http', props: { routes: ['POST /users.v1.UserService/GetUser'], middleware: ['logging', 'recovery', 'auth'] } },
    caption: md(
      "A request passing through a middleware chain. gRPC interceptors chained with `grpc.ChainUnaryInterceptor(logging, recovery, auth)` nest exactly like this: the first listed is outermost, so logging sees the final status, including auth failures and recovered panics. (The panel draws an HTTP request; a gRPC call is an HTTP/2 POST to `/package.Service/Method`.)",
    ),
  },
  internals: md(
    "### Server interceptor signatures (gRPC-Go)",
    fence(go`type UnaryServerInterceptor func(ctx context.Context, req any, info *UnaryServerInfo, handler UnaryHandler) (resp any, err error)
type StreamServerInterceptor func(srv any, ss ServerStream, info *StreamServerInfo, handler StreamHandler) error`),
    "Install them with `grpc.NewServer(grpc.ChainUnaryInterceptor(a, b, c), grpc.ChainStreamInterceptor(...))`. `a` runs first on the way in and last on the way out. Client-side equivalents are installed with `grpc.WithChainUnaryInterceptor` and receive an `invoker` instead of a `handler`. `info.FullMethod` is `/package.Service/Method`, handy for per-method policy (for example skipping auth for health checks).",
    "### Status codes worth knowing",
    list(
      "`OK` (0), `Canceled` (1): the caller cancelled. `Unknown` (2): what a plain Go error becomes.",
      "`InvalidArgument` (3): bad input regardless of system state. `FailedPrecondition` (9): valid input, wrong state (for example deleting a non-empty folder).",
      "`DeadlineExceeded` (4). `NotFound` (5). `AlreadyExists` (6). `PermissionDenied` (7) vs `Unauthenticated` (16): known caller not allowed vs no valid credentials.",
      "`ResourceExhausted` (8): quota or rate limit. `Aborted` (10): concurrency conflict, retry at a higher level. `Unimplemented` (12).",
      "`Internal` (13): a bug or broken invariant. `Unavailable` (14): transient, **the** code that says retrying is safe. `DataLoss` (15).",
    ),
    "Codes drive client behaviour: retry policies retry `Unavailable`, not `InvalidArgument`. Returning `Internal` for a missing row tells clients something is broken when nothing is.",
    "### Metadata",
    "Server: `md, ok := metadata.FromIncomingContext(ctx)` then `md.Get(\"authorization\")` (keys are lower-cased, values are `[]string`). Client: `ctx = metadata.AppendToOutgoingContext(ctx, \"x-request-id\", id)`. Keys ending in `-bin` carry binary values. Incoming metadata is **not** automatically forwarded on outgoing calls; propagate what you need explicitly (tracing does this for trace context).",
    "### Panics",
    "gRPC-Go does not recover panics in handlers: a panic crashes the whole server process. A recovery interceptor turns it into `codes.Internal`, logs the stack, and keeps serving.",
  ),
  deepDive: md(
    "### The real thing",
    fence(go`func logging(ctx context.Context, req any, info *grpc.UnaryServerInfo, handler grpc.UnaryHandler) (any, error) {
	start := time.Now()
	resp, err := handler(ctx, req)
	slog.InfoContext(ctx, "rpc",
		"method", info.FullMethod,
		"code", status.Code(err).String(),
		"duration", time.Since(start))
	return resp, err
}

func auth(ctx context.Context, req any, info *grpc.UnaryServerInfo, handler grpc.UnaryHandler) (any, error) {
	md, _ := metadata.FromIncomingContext(ctx)
	user, err := verify(md.Get("authorization"))
	if err != nil {
		return nil, status.Error(codes.Unauthenticated, "invalid token")
	}
	return handler(withUser(ctx, user), req)
}

srv := grpc.NewServer(grpc.ChainUnaryInterceptor(logging, recovery, auth))`),
    "### Errors on the client",
    fence(go`resp, err := client.GetUser(ctx, req)
if st, ok := status.FromError(err); ok {
	switch st.Code() {
	case codes.NotFound:
		// show 404 page
	case codes.Unavailable:
		// retry with backoff
	}
}`),
    "`status.Code(err)` is a shortcut returning `codes.OK` for nil and `codes.Unknown` for non-status errors. For structured details (which field failed validation, retry delay), attach messages from `google.golang.org/genproto/googleapis/rpc/errdetails` with `st.WithDetails(...)`.",
    "Libraries such as `github.com/grpc-ecosystem/go-grpc-middleware` provide ready-made logging, recovery, auth and retry interceptors.",
  ),
  example: {
    runnable: true,
    code: go`package main

import (
	"context"
	"errors"
	"fmt"
)

// Stdlib stand-ins with the same shapes as google.golang.org/grpc.
type Code int

const (
	OK              Code = 0
	NotFound        Code = 5
	Internal        Code = 13
	Unauthenticated Code = 16
)

var codeNames = map[Code]string{OK: "OK", NotFound: "NotFound", Internal: "Internal", Unauthenticated: "Unauthenticated"}

type Status struct {
	Code Code
	Msg  string
}

func (s *Status) Error() string {
	return fmt.Sprintf("rpc error: code = %s desc = %s", codeNames[s.Code], s.Msg)
}

func codeOf(err error) Code {
	if err == nil {
		return OK
	}
	var s *Status
	if errors.As(err, &s) {
		return s.Code
	}
	return 2 // Unknown
}

type mdKey struct{}

type UnaryServerInfo struct{ FullMethod string }
type UnaryHandler func(ctx context.Context, req any) (any, error)
type UnaryServerInterceptor func(ctx context.Context, req any, info *UnaryServerInfo, handler UnaryHandler) (any, error)

// chain composes interceptors so the first one listed runs outermost.
func chain(ics ...UnaryServerInterceptor) UnaryServerInterceptor {
	return func(ctx context.Context, req any, info *UnaryServerInfo, h UnaryHandler) (any, error) {
		for i := len(ics) - 1; i >= 0; i-- {
			ic, next := ics[i], h
			h = func(ctx context.Context, req any) (any, error) { return ic(ctx, req, info, next) }
		}
		return h(ctx, req)
	}
}

func logging(ctx context.Context, req any, info *UnaryServerInfo, h UnaryHandler) (any, error) {
	resp, err := h(ctx, req)
	fmt.Printf("log: %s code=%s\n", info.FullMethod, codeNames[codeOf(err)])
	return resp, err
}

func recovery(ctx context.Context, req any, info *UnaryServerInfo, h UnaryHandler) (resp any, err error) {
	defer func() {
		if r := recover(); r != nil {
			err = &Status{Internal, "internal error"} // don't leak the panic value
		}
	}()
	return h(ctx, req)
}

func auth(ctx context.Context, req any, info *UnaryServerInfo, h UnaryHandler) (any, error) {
	md, _ := ctx.Value(mdKey{}).(map[string]string)
	if md["authorization"] != "Bearer s3cret" {
		return nil, &Status{Unauthenticated, "missing or bad token"}
	}
	return h(ctx, req)
}

func getUser(ctx context.Context, req any) (any, error) {
	switch id := req.(string); id {
	case "42":
		return "gopher", nil
	case "boom":
		panic("nil map write")
	default:
		return nil, &Status{NotFound, "user " + id + " not found"}
	}
}

func main() {
	server := chain(logging, recovery, auth)
	info := &UnaryServerInfo{FullMethod: "/users.v1.UserService/GetUser"}
	good := context.WithValue(context.Background(), mdKey{}, map[string]string{"authorization": "Bearer s3cret"})

	for _, c := range []struct {
		ctx context.Context
		id  string
	}{{good, "42"}, {good, "7"}, {context.Background(), "42"}, {good, "boom"}} {
		resp, err := server(c.ctx, c.id, info, getUser)
		fmt.Println(" ->", resp, err)
	}
}`,
    expectedOutput: `log: /users.v1.UserService/GetUser code=OK
 -> gopher <nil>
log: /users.v1.UserService/GetUser code=NotFound
 -> <nil> rpc error: code = NotFound desc = user 7 not found
log: /users.v1.UserService/GetUser code=Unauthenticated
 -> <nil> rpc error: code = Unauthenticated desc = missing or bad token
log: /users.v1.UserService/GetUser code=Internal
 -> <nil> rpc error: code = Internal desc = internal error`,
  },
  walkthrough: [
    { lines: [9, 39], text: "Stdlib stand-ins for `codes`, `status` and `status.Code`, with the real numeric codes and the same error text format as gRPC-Go (`rpc error: code = ... desc = ...`)." },
    { lines: [41, 45], text: "The interceptor and handler types have the same shape as gRPC-Go's. Metadata is stored in the ctx under a private key type, as `metadata.FromIncomingContext` does." },
    { lines: [47, 56], text: "`chain` wraps from the last interceptor inward, so the **first** listed runs outermost, matching `grpc.ChainUnaryInterceptor`." },
    { lines: [58, 62], text: "Logging calls the rest of the chain first, then records the final code, so it sees every outcome." },
    { lines: [64, 71], text: "Recovery converts a panic into `Internal` with a generic message (the panic text could contain secrets or internals). Real code also logs the stack." },
    { lines: [73, 79], text: "Auth reads the `authorization` metadata and rejects the call before the handler runs." },
    { lines: [81, 90], text: "The handler returns a status error for a missing user; it never builds codes inline elsewhere." },
    { lines: [92, 104], text: "Four calls: success, not found, no token (rejected by auth, still logged), and a panic recovered as Internal." },
  ],
  mistakes: [
    {
      title: 'Leaking internal error text to clients',
      wrong: go`if err != nil {
	return nil, status.Error(codes.Internal, err.Error()) // "pq: password authentication failed for user admin"
}`,
      right: go`if err != nil {
	slog.ErrorContext(ctx, "get user", "err", err) // full detail in your logs
	return nil, status.Error(codes.Internal, "internal error")
}`,
      explanation: "Error strings from drivers and libraries can include hostnames, SQL and credentials. Log the detail server-side; send clients a code and a safe message.",
    },
    {
      title: 'Wrong interceptor order',
      wrong: go`grpc.NewServer(grpc.ChainUnaryInterceptor(auth, recovery, logging))`,
      right: go`grpc.NewServer(grpc.ChainUnaryInterceptor(logging, recovery, auth))`,
      explanation: "With auth outermost, rejected calls never reach logging, so attacks are invisible; and a panic inside auth isn't recovered. Put logging/metrics outermost, recovery next, then auth.",
    },
    {
      title: 'Returning Unavailable for permanent errors',
      wrong: go`if !valid(req.GetEmail()) {
	return nil, status.Error(codes.Unavailable, "bad email")
}`,
      right: go`if !valid(req.GetEmail()) {
	return nil, status.Error(codes.InvalidArgument, "email is not valid")
}`,
      explanation: "`Unavailable` tells clients and retry policies the call is safe to retry. A bad email will fail identically every time, so the client retries pointlessly.",
    },
    {
      title: 'Expecting metadata to flow through automatically',
      explanation: "A server that receives `x-request-id` and then calls another service does not forward it: incoming and outgoing metadata are separate. Copy what you need with `metadata.AppendToOutgoingContext`, or let a tracing propagator handle trace headers.",
    },
  ],
  bestPractices: [
    "Map domain errors to status codes in one function or interceptor, not ad hoc in every handler.",
    "Order interceptors: logging/metrics/tracing outermost, then recovery, then auth.",
    "Send safe messages to clients; log full error detail server-side.",
    "Use `Unavailable` only for transient conditions; it means retry is safe.",
    "Keep metadata for cross-cutting data (auth, request IDs); put business data in messages.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'A request is well formed, but the order it refers to is already shipped and can no longer be cancelled. Which code fits best?',
      options: ['InvalidArgument', 'FailedPrecondition', 'NotFound', 'Internal'],
      answer: 1,
      explanation: "The input is valid; the system's state forbids the operation. `InvalidArgument` is for input that is wrong regardless of state.",
    },
    {
      kind: 'mcq',
      prompt: 'A handler returns `errors.New("boom")`. What code does the client see?',
      options: ['Internal', 'Unknown', 'Unavailable', 'OK with an empty response'],
      answer: 1,
      explanation: "Errors that aren't status errors become `codes.Unknown` (and `status.Code` returns Unknown for them).",
    },
    {
      kind: 'mcq',
      prompt: 'With `grpc.ChainUnaryInterceptor(a, b, c)`, in which order do the interceptors start running for a call?',
      options: ['c, b, a', 'a, b, c', 'Concurrently', 'Only `a` runs; it must call the others'],
      answer: 1,
      explanation: "The first interceptor is outermost: `a` runs, calls into `b`, which calls into `c`, which calls the handler. They unwind in reverse.",
    },
    {
      kind: 'findbug',
      prompt: 'This recovery interceptor never actually returns the Internal status. Click the line with the bug.',
      code: go`func recovery(ctx context.Context, req any, info *grpc.UnaryServerInfo, handler grpc.UnaryHandler) (any, error) {
	var err error
	defer func() {
		if r := recover(); r != nil {
			slog.Error("panic", "method", info.FullMethod, "value", r)
			err = status.Error(codes.Internal, "internal error")
		}
	}()
	return handler(ctx, req)
}`,
      bugLines: [1, 2],
      explanation: "A deferred function can change what the caller receives only through **named** results. Here `err` is a local variable, so after a panic the function returns `nil, nil`. Declare `(resp any, err error)` and drop the local `var err`.",
    },
  ],
  exercises: [
    {
      id: 'l7-grpc-interceptors-ex1',
      title: 'Map domain errors to status codes',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement `ToStatus(err)`, the function an error-mapping interceptor would call on every handler result. Use `errors.Is`/`errors.As` so wrapped errors are recognised:",
        list(
          "`nil` → `nil`; an error that already wraps a `*Status` → that same `*Status`.",
          "`*ValidationError` → `InvalidArgument`, with a message that names the field.",
          "`ErrNotFound` → `NotFound`; `ErrConflict` → `AlreadyExists`.",
          "`context.DeadlineExceeded` → `DeadlineExceeded`; `context.Canceled` → `Canceled`.",
          "Anything else → `Internal` with the message `internal error` (never the original text).",
        ),
      ),
      starter: go`package main

import (
	"context"
	"errors"
	"fmt"
)

// Code values match google.golang.org/grpc/codes.
type Code int

const (
	OK               Code = 0
	Canceled         Code = 1
	InvalidArgument  Code = 3
	DeadlineExceeded Code = 4
	NotFound         Code = 5
	AlreadyExists    Code = 6
	Internal         Code = 13
)

type Status struct {
	Code Code
	Msg  string
}

func (s *Status) Error() string { return fmt.Sprintf("rpc error: code = %d desc = %s", s.Code, s.Msg) }

// Domain errors from the service layer.
var (
	ErrNotFound = errors.New("not found")
	ErrConflict = errors.New("conflict")
)

type ValidationError struct{ Field string }

func (e *ValidationError) Error() string { return "invalid " + e.Field }

// ToStatus maps an error from the service layer to a gRPC status.
func ToStatus(err error) *Status {
	// TODO: map domain errors (also when wrapped) to codes.
	if err == nil {
		return nil
	}
	return &Status{Internal, err.Error()}
}

func main() {
	errs := []error{
		nil,
		fmt.Errorf("get user 7: %w", ErrNotFound),
		&ValidationError{Field: "email"},
		fmt.Errorf("query: %w", context.DeadlineExceeded),
		errors.New("pq: connection refused at 10.0.0.5"),
	}
	for _, err := range errs {
		fmt.Println(ToStatus(err))
	}
}`,
      solution: go`package main

import (
	"context"
	"errors"
	"fmt"
)

// Code values match google.golang.org/grpc/codes.
type Code int

const (
	OK               Code = 0
	Canceled         Code = 1
	InvalidArgument  Code = 3
	DeadlineExceeded Code = 4
	NotFound         Code = 5
	AlreadyExists    Code = 6
	Internal         Code = 13
)

type Status struct {
	Code Code
	Msg  string
}

func (s *Status) Error() string { return fmt.Sprintf("rpc error: code = %d desc = %s", s.Code, s.Msg) }

// Domain errors from the service layer.
var (
	ErrNotFound = errors.New("not found")
	ErrConflict = errors.New("conflict")
)

type ValidationError struct{ Field string }

func (e *ValidationError) Error() string { return "invalid " + e.Field }

// ToStatus maps an error from the service layer to a gRPC status.
func ToStatus(err error) *Status {
	if err == nil {
		return nil
	}
	var st *Status
	if errors.As(err, &st) {
		return st
	}
	var ve *ValidationError
	switch {
	case errors.As(err, &ve):
		return &Status{InvalidArgument, ve.Error()}
	case errors.Is(err, ErrNotFound):
		return &Status{NotFound, err.Error()}
	case errors.Is(err, ErrConflict):
		return &Status{AlreadyExists, err.Error()}
	case errors.Is(err, context.DeadlineExceeded):
		return &Status{DeadlineExceeded, "deadline exceeded"}
	case errors.Is(err, context.Canceled):
		return &Status{Canceled, "canceled"}
	default:
		return &Status{Internal, "internal error"} // never leak internals
	}
}

func main() {
	errs := []error{
		nil,
		fmt.Errorf("get user 7: %w", ErrNotFound),
		&ValidationError{Field: "email"},
		fmt.Errorf("query: %w", context.DeadlineExceeded),
		errors.New("pq: connection refused at 10.0.0.5"),
	}
	for _, err := range errs {
		fmt.Println(ToStatus(err))
	}
}`,
      hints: [
        "`var st *Status; if errors.As(err, &st) { return st }` handles the pass-through case.",
        "`*ValidationError` has a pointer receiver, so use `var ve *ValidationError` with `errors.As`.",
        "A `switch { case errors.Is(...): ... }` keeps the mapping readable; put the generic Internal in `default`.",
      ],
      check: { type: 'test', testCode: go`package main

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"testing"
)

func TestToStatus(t *testing.T) {
	if ToStatus(nil) != nil {
		t.Fatal("ToStatus(nil) must be nil")
	}
	cases := []struct {
		err  error
		code Code
	}{
		{ErrNotFound, NotFound},
		{fmt.Errorf("get user 7: %w", ErrNotFound), NotFound},
		{fmt.Errorf("insert: %w", ErrConflict), AlreadyExists},
		{&ValidationError{Field: "email"}, InvalidArgument},
		{fmt.Errorf("create: %w", &ValidationError{Field: "name"}), InvalidArgument},
		{fmt.Errorf("query: %w", context.DeadlineExceeded), DeadlineExceeded},
		{context.Canceled, Canceled},
		{errors.New("boom"), Internal},
	}
	for _, c := range cases {
		st := ToStatus(c.err)
		if st == nil || st.Code != c.code {
			t.Errorf("ToStatus(%v) = %v, want code %d", c.err, st, c.code)
		}
	}
	pre := &Status{Code: NotFound, Msg: "already a status"}
	if got := ToStatus(fmt.Errorf("wrapped: %w", pre)); got != pre {
		t.Errorf("an existing *Status should pass through unchanged, got %v", got)
	}
	if st := ToStatus(errors.New("pq: password authentication failed for user admin")); strings.Contains(st.Msg, "password") {
		t.Errorf("Internal errors must not leak details to clients, got %q", st.Msg)
	}
	if st := ToStatus(&ValidationError{Field: "email"}); !strings.Contains(st.Msg, "email") {
		t.Errorf("InvalidArgument should tell the client which field, got %q", st.Msg)
	}
}` },
      expectedOutputDescription: '`TestToStatus` passes.',
    },
  ],
  summary: [
    'Interceptors wrap every RPC; ChainUnaryInterceptor runs the first one outermost.',
    'Every RPC ends with a status code; clients and retry policies branch on it.',
    'Plain Go errors become Unknown; return status errors with deliberate codes.',
    'Metadata (headers via ctx) carries tokens and IDs; it is not forwarded automatically.',
    'Recover panics in an interceptor and never leak internal error text.',
  ],
  furtherReading: [
    { title: 'gRPC: Interceptors', url: 'https://grpc.io/docs/guides/interceptors/', kind: 'official' },
    { title: 'gRPC: Status codes and their use', url: 'https://grpc.io/docs/guides/status-codes/', kind: 'official' },
    { title: 'gRPC: Metadata', url: 'https://grpc.io/docs/guides/metadata/', kind: 'official' },
    { title: 'Package google.golang.org/grpc/codes', url: 'https://pkg.go.dev/google.golang.org/grpc/codes', kind: 'package' },
    { title: 'Package google.golang.org/grpc/status', url: 'https://pkg.go.dev/google.golang.org/grpc/status', kind: 'package' },
  ],
  thinking: {
    model:
      'Interceptors are onion layers around every RPC: the outermost layer sees the call first and the result last. Choose the order by asking what each layer must see: recovery must wrap everything, logging must see the final status, and auth must run before any business code.',
    questions: [
      'Which concerns belong to every RPC rather than to each handler?',
      'In what order must the layers run, and what does each need to see?',
      'Which status code does each domain error map to, and will clients retry on it?',
      'Which metadata (request ID, auth token) comes in, and must it be forwarded downstream explicitly?',
      'Could any error text leak internals such as SQL or stack traces to clients?',
    ],
    approach: [
      'List the cross-cutting concerns: recovery, logging and metrics, tracing, auth.',
      'Chain them outermost first in ChainUnaryInterceptor: recovery, then observability, then auth.',
      'Map domain errors to status codes in one function at the edge.',
      'Read incoming metadata in an interceptor, put values in ctx, and attach outgoing metadata explicitly on downstream calls.',
      "Test each interceptor alone with a fake handler, then test the chain's order.",
    ],
    rulesOfThumb: [
      'Put recovery outermost, so a panic anywhere becomes Internal instead of a crashed process.',
      'Unavailable tells clients a retry may help; never use it for permanent errors.',
      'Send a generic message with Internal and log the details on the server.',
      'Metadata is never forwarded automatically; copy what you need onto outgoing calls.',
    ],
    misconceptions: [
      {
        myth: 'Returning a plain Go error gives the client a sensible status.',
        reality: 'It arrives as Unknown with the raw error text, internals included; return status errors with deliberate codes.',
      },
      {
        myth: 'Incoming metadata flows on to downstream calls by itself.',
        reality: 'Incoming and outgoing metadata are separate; forwarding is an explicit choice.',
      },
    ],
    models: ['boundaries-and-contracts', 'think-like-an-attacker', 'follow-one-request'],
  },
}
