import type { Lesson } from '../../../types/content.ts'
import { fence, go, list, md } from './md-l7b.ts'

export const lesson: Lesson = {
  id: 'l7-grpc-basics',
  moduleId: 'l7-m09-grpc',
  title: 'A gRPC service in Go',
  minutes: 18,
  glossary: ['sd-grpc', 'sd-protobuf', 'sd-http2', 'context', 'sd-timeout'],
  objectives: [
    'Describe what gRPC adds on top of HTTP/2 and Protocol Buffers',
    'Generate Go code from a .proto service and implement the server interface',
    'Call a service from a Go client with a deadline and inspect the status code',
    'Explain how a context deadline travels to the server as the grpc-timeout header',
  ],
  skills: ['networking', 'backend', 'distributed'],
  intro: md(
    "gRPC is an RPC framework: you describe a service and its messages in a `.proto` file, a code generator writes typed Go client and server stubs, and calls travel as Protocol Buffers over HTTP/2. The Go implementation is the module `google.golang.org/grpc` (gRPC-Go).",
    "Compared with hand-written HTTP/JSON, you get a schema both sides compile against, compact binary messages, streaming in both directions, and a standard set of status codes. **Deadlines** are part of the protocol: a client's `context` deadline is sent to the server, which gets a `ctx` that expires at the same moment. That last point is the one Go developers most need to internalise, so this lesson's runnable example rebuilds it with the standard library.",
  ),
  analogy: md(
    "A `.proto` file is a printed order form both a restaurant and its customers agree on: which boxes exist and what goes in them. Generated code is the pad of forms. The deadline is the customer writing \"must leave by 8:15\" at the top: every cook who touches the order sees it and can stop early instead of plating food nobody will eat.",
  ),
  visual: {
    spec: {
      kind: 'arch',
      props: {
        title: 'A deadline flowing through gRPC calls',
        showValidation: false,
        design: {
          nodes: [
            { id: 'web', kind: 'client', label: 'BFF / web client', x: 120, y: 300 },
            { id: 'orders', kind: 'go-service', label: 'orders (gRPC server)', x: 420, y: 300, config: { deadline: 'ctx from grpc-timeout' } },
            { id: 'users', kind: 'microservice', label: 'users (gRPC)', x: 720, y: 180 },
            { id: 'db', kind: 'postgres', label: 'orders DB', x: 720, y: 440 },
          ],
          edges: [
            { id: 'e1', from: 'web', to: 'orders', protocol: 'grpc', label: 'grpc-timeout: 800m' },
            { id: 'e2', from: 'orders', to: 'users', protocol: 'grpc', label: 'remaining budget' },
            { id: 'e3', from: 'orders', to: 'db', protocol: 'sql', label: 'QueryContext(ctx)' },
          ],
          flows: [
            {
              id: 'f1',
              name: 'GetOrder with an 800 ms deadline',
              steps: [
                { edge: 'e1', note: 'Client ctx has 800 ms left; the stub sends grpc-timeout' },
                { edge: 'e2', note: 'Server passes the same ctx: users sees what is left (less than 800 ms)' },
                { edge: 'e2', reverse: true },
                { edge: 'e3', note: 'database/sql honours ctx too' },
                { edge: 'e3', reverse: true },
                { edge: 'e1', reverse: true, note: 'Response, or DEADLINE_EXCEEDED if the budget ran out' },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "Play the flow. The client's deadline crosses the wire as a header, becomes the server handler's `ctx`, and the server passes that `ctx` on to its own gRPC and SQL calls, so the whole tree of work shares one budget. Diagram is a model of the call path.",
    ),
  },
  internals: md(
    "### The pieces",
    list(
      "**`.proto` service definition**: messages plus `service UserService { rpc GetUser(GetUserRequest) returns (GetUserResponse); }`.",
      "**`protoc-gen-go`** (from `google.golang.org/protobuf`) generates message types (`users.pb.go`); **`protoc-gen-go-grpc`** (from `google.golang.org/grpc`) generates the client and server interfaces (`users_grpc.pb.go`).",
      "**Server**: implement the generated `UserServiceServer` interface, register it on a `*grpc.Server`, and `Serve` a `net.Listener`.",
      "**Client**: create a `*grpc.ClientConn` with `grpc.NewClient`, wrap it with the generated `NewUserServiceClient`, and call methods with a `ctx`.",
    ),
    "### On the wire",
    "Each RPC is an HTTP/2 stream. Request headers include `:path` = `/users.v1.UserService/GetUser`, `content-type: application/grpc`, and, when the client ctx has a deadline, `grpc-timeout`. The value is at most 8 digits plus a unit (`H`, `M`, `S`, `m`, `u`, `n`), for example `800m`. Messages are length-prefixed protobuf bytes. The response ends with **trailers** carrying `grpc-status` (a code such as 0 for OK or 4 for DEADLINE_EXCEEDED) and `grpc-message`.",
    "### Deadlines and cancellation",
    "gRPC-Go converts the remaining time on the client `ctx` into `grpc-timeout`, and the server builds the handler's `ctx` with that timeout. When it expires, or the client cancels, the server ctx is cancelled; the client sees `codes.DeadlineExceeded` or `codes.Canceled`. The server keeps running your handler unless your code checks `ctx`, so pass `ctx` to every downstream call. A sent *timeout* (not an absolute time) means clock skew between machines doesn't matter, but network latency is silently subtracted from the budget.",
    "### Connections",
    "A `ClientConn` is a long-lived, concurrency-safe object that manages connections, name resolution and load balancing. Create one per target at startup and share it; don't dial per request. `grpc.NewClient` doesn't connect immediately: the first RPC (or an explicit `Connect`) does.",
  ),
  deepDive: md(
    "### The service definition",
    fence(`syntax = "proto3";

package users.v1;

option go_package = "example.com/users/gen/usersv1;usersv1";

service UserService {
  rpc GetUser(GetUserRequest) returns (GetUserResponse);
}

message GetUserRequest {
  string id = 1;
}

message GetUserResponse {
  User user = 1;
}

message User {
  string id = 1;
  string name = 2;
}`, 'proto'),
    "### Generating code",
    fence(`go install google.golang.org/protobuf/cmd/protoc-gen-go@latest
go install google.golang.org/grpc/cmd/protoc-gen-go-grpc@latest

protoc --go_out=. --go_opt=paths=source_relative \\
  --go-grpc_out=. --go-grpc_opt=paths=source_relative \\
  users/v1/users.proto`, 'bash'),
    "Many teams use [buf](https://buf.build/docs/breaking/) (`buf generate`) instead of invoking `protoc` directly; the generated Go is the same.",
    "### Server",
    fence(go`type userServer struct {
	usersv1.UnimplementedUserServiceServer // forward compatibility: new RPCs return Unimplemented
	store Store
}

func (s *userServer) GetUser(ctx context.Context, req *usersv1.GetUserRequest) (*usersv1.GetUserResponse, error) {
	u, err := s.store.Get(ctx, req.GetId()) // ctx carries the client's deadline
	if errors.Is(err, ErrNotFound) {
		return nil, status.Errorf(codes.NotFound, "user %q not found", req.GetId())
	}
	if err != nil {
		return nil, status.Error(codes.Internal, "lookup failed")
	}
	return &usersv1.GetUserResponse{User: &usersv1.User{Id: u.ID, Name: u.Name}}, nil
}

func main() {
	lis, err := net.Listen("tcp", ":50051")
	if err != nil {
		log.Fatal(err)
	}
	s := grpc.NewServer()
	usersv1.RegisterUserServiceServer(s, &userServer{store: newStore()})
	log.Fatal(s.Serve(lis))
}`),
    "### Client",
    fence(go`conn, err := grpc.NewClient("localhost:50051",
	grpc.WithTransportCredentials(insecure.NewCredentials())) // TLS in production
if err != nil {
	log.Fatal(err)
}
defer conn.Close()
client := usersv1.NewUserServiceClient(conn)

ctx, cancel := context.WithTimeout(context.Background(), 800*time.Millisecond)
defer cancel()
resp, err := client.GetUser(ctx, &usersv1.GetUserRequest{Id: "42"})
switch status.Code(err) {
case codes.OK:
	fmt.Println(resp.GetUser().GetName())
case codes.NotFound:
	fmt.Println("no such user")
case codes.DeadlineExceeded:
	fmt.Println("too slow")
default:
	log.Print(err)
}`),
    "Generated getters like `req.GetId()` are nil-safe: they return the zero value on a nil message, which is why idiomatic gRPC code uses them instead of field access.",
  ),
  example: {
    runnable: true,
    code: go`package main

import (
	"context"
	"errors"
	"fmt"
	"strconv"
	"time"
)

// metadata travels as HTTP/2 headers; gRPC sends the deadline as grpc-timeout.
type metadata map[string]string

func encodeTimeout(d time.Duration) string {
	units := []struct {
		d    time.Duration
		name string
	}{{time.Nanosecond, "n"}, {time.Microsecond, "u"}, {time.Millisecond, "m"}, {time.Second, "S"}, {time.Minute, "M"}}
	for _, u := range units {
		if v := (d + u.d - 1) / u.d; v <= 99999999 { // round up, at most 8 digits
			return strconv.FormatInt(int64(v), 10) + u.name
		}
	}
	return strconv.FormatInt(int64((d+time.Hour-1)/time.Hour), 10) + "H"
}

func decodeTimeout(s string) time.Duration {
	n, _ := strconv.ParseInt(s[:len(s)-1], 10, 64)
	unit := map[byte]time.Duration{'n': time.Nanosecond, 'u': time.Microsecond, 'm': time.Millisecond, 'S': time.Second, 'M': time.Minute, 'H': time.Hour}
	return time.Duration(n) * unit[s[len(s)-1]]
}

// invoke plays the client stub plus the network: it turns the caller's
// deadline into a header, and the server side turns it back into a context.
func invoke(ctx context.Context, md metadata, handler func(context.Context) error) error {
	if dl, ok := ctx.Deadline(); ok {
		md["grpc-timeout"] = encodeTimeout(time.Until(dl))
	}
	srvCtx := context.Background()
	if t, ok := md["grpc-timeout"]; ok {
		var cancel context.CancelFunc
		srvCtx, cancel = context.WithTimeout(srvCtx, decodeTimeout(t))
		defer cancel()
		fmt.Println("server: deadline from grpc-timeout header")
	}
	return handler(srvCtx)
}

func getUser(work time.Duration) func(context.Context) error {
	return func(ctx context.Context) error {
		select {
		case <-time.After(work): // e.g. a database query
			return nil
		case <-ctx.Done():
			return ctx.Err() // stop working: the client has given up
		}
	}
}

func main() {
	fmt.Println(encodeTimeout(2*time.Second), encodeTimeout(250*time.Millisecond), encodeTimeout(48*time.Hour))

	ctx, cancel := context.WithTimeout(context.Background(), time.Second)
	err := invoke(ctx, metadata{}, getUser(10*time.Millisecond))
	cancel()
	fmt.Println("fast call:", err)

	ctx, cancel = context.WithTimeout(context.Background(), 50*time.Millisecond)
	err = invoke(ctx, metadata{}, getUser(500*time.Millisecond))
	cancel()
	fmt.Println("slow call:", err, errors.Is(err, context.DeadlineExceeded))
}`,
    expectedOutput: `2000000u 250000u 172800S
server: deadline from grpc-timeout header
fast call: <nil>
server: deadline from grpc-timeout header
slow call: context deadline exceeded true`,
  },
  walkthrough: [
    { lines: [11, 12], text: "gRPC metadata is HTTP/2 headers. This stdlib-only program models the stub and the wire so you can see the deadline mechanics; real gRPC-Go needs modules the sandbox doesn't have." },
    { lines: [14, 25], text: "Encode a duration as `grpc-timeout`: the finest unit whose value fits in 8 digits, **rounded up**. 2 s is too many nanoseconds, so it becomes `2000000u`." },
    { lines: [27, 31], text: "The server side reverses it. (Real code validates the input; the exercise does.)" },
    { lines: [35, 38], text: "Client half: if the caller's ctx has a deadline, send the time remaining." },
    { lines: [39, 46], text: "Server half: a fresh context with that timeout becomes the handler's ctx. The server never sees the client's ctx object, only the header." },
    { lines: [49, 58], text: "A handler that respects ctx: whichever finishes first, the work or the deadline, wins." },
    { lines: [63, 66], text: "1 s budget, 10 ms of work: success." },
    { lines: [68, 71], text: "50 ms budget, 500 ms of work: the server ctx expires and the handler returns `context.DeadlineExceeded` instead of finishing useless work. Real gRPC maps that to `codes.DeadlineExceeded` for the client." },
  ],
  mistakes: [
    {
      title: 'Calling without a deadline',
      wrong: go`resp, err := client.GetUser(context.Background(), req)`,
      right: go`ctx, cancel := context.WithTimeout(ctx, 800*time.Millisecond)
defer cancel()
resp, err := client.GetUser(ctx, req)`,
      explanation: "gRPC has no default deadline. If the server hangs, the call waits forever and holds a goroutine and a stream. The gRPC docs recommend always setting one.",
    },
    {
      title: 'Ignoring ctx in the server handler',
      wrong: go`func (s *server) Report(ctx context.Context, req *pb.ReportRequest) (*pb.ReportResponse, error) {
	rows, err := s.db.Query("SELECT ...") // no ctx
	// ...
}`,
      right: go`func (s *server) Report(ctx context.Context, req *pb.ReportRequest) (*pb.ReportResponse, error) {
	rows, err := s.db.QueryContext(ctx, "SELECT ...")
	// ...
}`,
      explanation: "The client gave up long ago, yet the query runs to completion and holds a connection. Pass the handler's `ctx` to every call so cancellation propagates.",
    },
    {
      title: 'Creating a ClientConn per request',
      wrong: go`func (h *Handler) get(ctx context.Context, id string) (*pb.User, error) {
	conn, _ := grpc.NewClient(h.addr, opts...)
	defer conn.Close()
	return pb.NewUserServiceClient(conn).GetUser(ctx, &pb.GetUserRequest{Id: id})
}`,
      right: go`// at startup
conn, err := grpc.NewClient(addr, opts...)
users := pb.NewUserServiceClient(conn) // share; safe for concurrent use`,
      explanation: "Each new `ClientConn` pays for name resolution, TCP and TLS handshakes and HTTP/2 setup, and throws away load-balancing state. Create one per target and reuse it.",
    },
    {
      title: 'Returning plain Go errors from handlers',
      wrong: go`return nil, fmt.Errorf("user %s not found", id)`,
      right: go`return nil, status.Errorf(codes.NotFound, "user %s not found", id)`,
      explanation: "A non-status error reaches the client as `codes.Unknown`, so clients can't tell \"not found\" from \"bug\". The interceptors lesson maps domain errors to codes in one place.",
    },
  ],
  bestPractices: [
    "Set a deadline on every client call; derive it from the incoming request's ctx.",
    "Pass the handler's ctx to every downstream call (DB, HTTP, other RPCs).",
    "Create one `ClientConn` per target at startup and share it.",
    "Embed `Unimplemented<Service>Server` by value in server structs.",
    "Return `status` errors with a meaningful code; use the generated nil-safe getters.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'A child context asks for a longer timeout than its parent. What is printed?',
      code: go`package main

import (
	"context"
	"fmt"
	"time"
)

func main() {
	parent, cancel1 := context.WithTimeout(context.Background(), 100*time.Millisecond)
	defer cancel1()
	child, cancel2 := context.WithTimeout(parent, time.Hour)
	defer cancel2()

	dp, _ := parent.Deadline()
	dc, _ := child.Deadline()
	fmt.Println(dc.Equal(dp))

	cancel1()
	<-child.Done()
	fmt.Println(child.Err())
}`,
      answer: `true
context canceled`,
      explanation: "`WithTimeout` never extends a parent's deadline: the child keeps the parent's earlier one. Cancelling the parent also cancels the child, with `context.Canceled`. This is exactly how a gRPC server's ctx bounds everything it calls.",
    },
    {
      kind: 'mcq',
      prompt: 'How does a gRPC server learn the client\'s deadline?',
      options: [
        'It doesn\'t; servers must configure their own timeout',
        'The client sends the remaining time in the grpc-timeout request header',
        'The client sends an absolute UTC timestamp in the message body',
        'Through a separate keepalive ping',
      ],
      answer: 1,
      explanation: "The client sends a relative timeout (for example `800m`), so the two machines' clocks don't need to agree. The server derives the handler's ctx from it.",
    },
    {
      kind: 'mcq',
      prompt: 'Which generator produces the `UserServiceClient` and `UserServiceServer` interfaces?',
      options: ['protoc-gen-go', 'protoc-gen-go-grpc', 'go generate', 'protoc itself, with no plugin'],
      answer: 1,
      explanation: "`protoc-gen-go` generates message types; `protoc-gen-go-grpc` generates the service client and server code. They are separate plugins from separate modules.",
    },
    {
      kind: 'findbug',
      prompt: 'This handler keeps the database busy after clients time out. Click the line to fix.',
      code: go`func (s *server) Search(ctx context.Context, req *pb.SearchRequest) (*pb.SearchResponse, error) {
	if req.GetQuery() == "" {
		return nil, status.Error(codes.InvalidArgument, "empty query")
	}
	rows, err := s.db.QueryContext(context.Background(), searchSQL, req.GetQuery())
	if err != nil {
		return nil, status.Error(codes.Internal, "search failed")
	}
	return collect(rows)
}`,
      bugLines: [5],
      explanation: "`context.Background()` discards the client's deadline and cancellation. Pass the handler's `ctx`.",
    },
  ],
  exercises: [
    {
      id: 'l7-grpc-basics-ex1',
      title: 'Encode and parse grpc-timeout',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "The gRPC HTTP/2 protocol sends deadlines as `grpc-timeout`: a positive integer of **at most 8 ASCII digits** followed by one unit: `H` (hours), `M` (minutes), `S` (seconds), `m` (milliseconds), `u` (microseconds) or `n` (nanoseconds).",
        list(
          "`EncodeTimeout(d)`: return `\"0n\"` for `d <= 0`. Otherwise use the finest unit (try `n`, `u`, `m`, `S`, `M`, then `H`) whose value fits in 8 digits, **rounding up** so the server never gets more time than the client has.",
          "`ParseTimeout(s)`: accept only 1–8 digits followed by a valid unit; reject signs, spaces, decimals, unknown units and empty input with an error.",
        ),
      ),
      starter: go`package main

import (
	"fmt"
	"time"
)

// EncodeTimeout formats d as a grpc-timeout value using the finest unit whose
// value fits in 8 digits, rounding up. Non-positive durations encode as "0n".
func EncodeTimeout(d time.Duration) string {
	// TODO: try units n, u, m, S, M, H in that order.
	return ""
}

// ParseTimeout parses a grpc-timeout value: 1 to 8 ASCII digits followed by
// one of the units H M S m u n.
func ParseTimeout(s string) (time.Duration, error) {
	// TODO: validate the digits and the unit, then convert.
	return 0, nil
}

func main() {
	for _, d := range []time.Duration{1500 * time.Millisecond, time.Minute, 3 * time.Nanosecond} {
		s := EncodeTimeout(d)
		back, err := ParseTimeout(s)
		fmt.Println(d, "->", s, "->", back, err)
	}
}`,
      solution: go`package main

import (
	"errors"
	"fmt"
	"strconv"
	"time"
)

var units = []struct {
	unit time.Duration
	name byte
}{
	{time.Nanosecond, 'n'}, {time.Microsecond, 'u'}, {time.Millisecond, 'm'},
	{time.Second, 'S'}, {time.Minute, 'M'}, {time.Hour, 'H'},
}

const maxValue = 99999999 // at most 8 digits

// EncodeTimeout formats d as a grpc-timeout value using the finest unit whose
// value fits in 8 digits, rounding up. Non-positive durations encode as "0n".
func EncodeTimeout(d time.Duration) string {
	if d <= 0 {
		return "0n"
	}
	for _, u := range units {
		v := d / u.unit
		if d%u.unit != 0 {
			v++
		}
		if v <= maxValue {
			return strconv.FormatInt(int64(v), 10) + string(u.name)
		}
	}
	return strconv.FormatInt(int64(d/time.Hour+1), 10) + "H"
}

// ParseTimeout parses a grpc-timeout value: 1 to 8 ASCII digits followed by
// one of the units H M S m u n.
func ParseTimeout(s string) (time.Duration, error) {
	if len(s) < 2 || len(s) > 9 {
		return 0, errors.New("bad grpc-timeout length")
	}
	digits, unit := s[:len(s)-1], s[len(s)-1]
	for _, c := range []byte(digits) {
		if c < '0' || c > '9' {
			return 0, fmt.Errorf("bad grpc-timeout value %q", digits)
		}
	}
	n, err := strconv.ParseInt(digits, 10, 64)
	if err != nil {
		return 0, err
	}
	for _, u := range units {
		if u.name == unit {
			return time.Duration(n) * u.unit, nil
		}
	}
	return 0, fmt.Errorf("bad grpc-timeout unit %q", unit)
}

func main() {
	for _, d := range []time.Duration{1500 * time.Millisecond, time.Minute, 3 * time.Nanosecond} {
		s := EncodeTimeout(d)
		back, err := ParseTimeout(s)
		fmt.Println(d, "->", s, "->", back, err)
	}
}`,
      hints: [
        "Rounding up: `v := d / unit; if d%unit != 0 { v++ }`.",
        "A table of `{unit time.Duration; name byte}` in finest-first order serves both functions.",
        "`strconv.ParseInt` accepts a leading `+` or `-`, so check every byte is `'0'..'9'` yourself first.",
      ],
      check: { type: 'test', testCode: go`package main

import (
	"testing"
	"time"
)

func TestEncodeTimeout(t *testing.T) {
	cases := []struct {
		d    time.Duration
		want string
	}{
		{0, "0n"},
		{-time.Second, "0n"},
		{5 * time.Nanosecond, "5n"},
		{99999999 * time.Nanosecond, "99999999n"},
		{100 * time.Millisecond, "100000u"},
		{100*time.Millisecond + 1, "100001u"}, // rounds up, never shrinks the budget
		{2 * time.Second, "2000000u"},
		{time.Hour, "3600000m"},
		{48 * time.Hour, "172800S"},
		{50000 * time.Hour, "3000000M"},
	}
	for _, c := range cases {
		if got := EncodeTimeout(c.d); got != c.want {
			t.Errorf("EncodeTimeout(%v) = %q, want %q", c.d, got, c.want)
		}
	}
}

func TestParseTimeout(t *testing.T) {
	ok := map[string]time.Duration{
		"1H": time.Hour, "2M": 2 * time.Minute, "30S": 30 * time.Second,
		"250m": 250 * time.Millisecond, "7u": 7 * time.Microsecond, "99999999n": 99999999,
	}
	for in, want := range ok {
		got, err := ParseTimeout(in)
		if err != nil || got != want {
			t.Errorf("ParseTimeout(%q) = %v, %v; want %v, nil", in, got, err, want)
		}
	}
	for _, in := range []string{"", "m", "10", "10s", "10x", "123456789m", "-5m", "+5m", "1.5S", " 5m"} {
		if _, err := ParseTimeout(in); err == nil {
			t.Errorf("ParseTimeout(%q) returned no error", in)
		}
	}
	for _, d := range []time.Duration{time.Nanosecond, 3 * time.Second, 90 * time.Minute, 1234567 * time.Microsecond} {
		got, err := ParseTimeout(EncodeTimeout(d))
		if err != nil || got != d {
			t.Errorf("round trip %v gave %v, %v", d, got, err)
		}
	}
}` },
      expectedOutputDescription: '`TestEncodeTimeout` and `TestParseTimeout` pass.',
    },
  ],
  summary: [
    'gRPC = .proto service contract + generated Go stubs + protobuf messages over HTTP/2.',
    'protoc-gen-go generates messages; protoc-gen-go-grpc generates client and server code.',
    'A client ctx deadline travels as grpc-timeout and becomes the server handler\'s ctx.',
    'Always set deadlines, pass ctx downstream, and share one ClientConn per target.',
    'Return status errors with proper codes; the client checks them with status.Code.',
  ],
  furtherReading: [
    { title: 'gRPC: Go quick start', url: 'https://grpc.io/docs/languages/go/quickstart/', kind: 'official' },
    { title: 'gRPC: Basics tutorial (Go)', url: 'https://grpc.io/docs/languages/go/basics/', kind: 'official' },
    { title: 'gRPC: Deadlines', url: 'https://grpc.io/docs/guides/deadlines/', kind: 'official' },
    { title: 'gRPC over HTTP/2 protocol (grpc-timeout, trailers)', url: 'https://github.com/grpc/grpc/blob/master/doc/PROTOCOL-HTTP2.md', kind: 'spec' },
    { title: 'Package google.golang.org/grpc', url: 'https://pkg.go.dev/google.golang.org/grpc', kind: 'package' },
  ],
  thinking: {
    model:
      'gRPC is a contract-first phone line. The .proto is the contract both sides compile against, the ClientConn is the long-lived line, and the context deadline is a timer that travels with each call so every server down the chain knows when to stop working.',
    questions: [
      "What deadline does this call carry, and does the server's work respect ctx?",
      'Is the ClientConn created once and shared, or created per request?',
      'Which status code should each failure return, and does the client branch on it?',
      'Is the .proto the source of truth, with Go code regenerated from it?',
    ],
    approach: [
      'Write the .proto service and messages first, then generate code with protoc-gen-go and protoc-gen-go-grpc.',
      'Implement the server by embedding the generated Unimplemented server type and filling in the methods.',
      'In each handler, pass ctx to every downstream call and return status errors with deliberate codes.',
      'On the client, create one ClientConn per target at startup and reuse it everywhere.',
      'Call with `context.WithTimeout` and inspect `status.Code(err)` on failure.',
    ],
    rulesOfThumb: [
      'Every call gets a deadline; without one, a stuck server can hold the client indefinitely.',
      'Share one ClientConn per target across goroutines; it multiplexes calls over HTTP/2.',
      'Return `status.Error` with a specific code; a plain error arrives as Unknown.',
      'Embedding the Unimplemented type keeps the build working when RPCs are added to the .proto.',
    ],
    misconceptions: [
      {
        myth: 'gRPC calls have a sensible default timeout.',
        reality: 'Without a deadline on the context, a call can wait forever.',
      },
      {
        myth: 'A ClientConn is a single connection to open for each request.',
        reality: 'It is a long-lived, concurrency-safe handle that manages connections and should be reused.',
      },
    ],
    models: ['boundaries-and-contracts', 'follow-one-request', 'what-if-it-fails'],
  },
}
