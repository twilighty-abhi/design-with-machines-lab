import type { Lesson } from '../../../types/content.ts'
import { fence, go, list, md } from './md-l7b.ts'

export const lesson: Lesson = {
  id: 'l7-grpc-streaming',
  moduleId: 'l7-m09-grpc',
  title: 'Streaming RPCs',
  minutes: 16,
  glossary: ['sd-grpc', 'io-eof', 'sd-backpressure', 'sd-http2'],
  objectives: [
    'Choose between unary, server-streaming, client-streaming and bidirectional RPCs',
    'Write the Send/Recv loops for each kind, ending streams correctly with io.EOF',
    'Explain how HTTP/2 flow control applies backpressure to a fast sender',
    'Stop producing when the client cancels, and follow gRPC-Go\'s stream concurrency rules',
  ],
  skills: ['networking', 'concurrency', 'backend'],
  intro: md(
    "A unary RPC is one request and one response. gRPC also lets either side send a **sequence** of messages on a single call: the server streams results (`returns (stream Order)`), the client streams uploads (`rpc Upload(stream Chunk)`), or both stream independently (bidirectional).",
    "Streams avoid buffering a whole result set in memory, deliver the first item early, and keep one long-lived call for things like live updates or chat. In Go the generated stream objects have `Send` and `Recv` methods; `Recv` returning `io.EOF` means the other side finished cleanly. Under the hood HTTP/2 **flow control** stops a fast sender from overwhelming a slow receiver: `Send` simply blocks.",
  ),
  analogy: md(
    "A unary call is ordering one dish. Server streaming is a tasting menu: one order, courses arrive as they're ready, and the kitchen pauses when your table is full (flow control). Client streaming is dictating a long letter and getting one reply at the end. Bidirectional is a phone call: both people talk whenever they like, and either can hang up.",
  ),
  visual: {
    spec: { kind: 'concurrency', props: { scenario: 'buffered', buffer: 2 } },
    caption: md(
      "A buffered channel is a good mental model for a stream's flow-control window. The producer (server `Send`) runs ahead until the buffer is full, then blocks until the consumer (client `Recv`) takes an item. Real HTTP/2 windows count bytes, not messages, and gRPC-Go sizes them dynamically; the simulation is a conceptual model.",
    ),
  },
  internals: md(
    "### Four kinds of RPC",
    fence(`service OrderService {
  rpc GetOrder(GetOrderRequest) returns (Order);                 // unary
  rpc ListOrders(ListOrdersRequest) returns (stream Order);      // server streaming
  rpc UploadEvents(stream Event) returns (UploadSummary);        // client streaming
  rpc Chat(stream ChatMessage) returns (stream ChatMessage);     // bidirectional
}`, 'proto'),
    "### Ending a stream",
    list(
      "**Server → client**: the server handler *returns*. A `nil` return sends status OK and the client's next `Recv` returns `io.EOF`; a status error makes `Recv` return that error.",
      "**Client → server**: the client calls `CloseSend()` (or `CloseAndRecv()` for client streaming). The server's next `Recv` returns `io.EOF`.",
      "Either side can stop early: the client cancels its ctx; the server returns an error. Every later `Send` / `Recv` fails.",
    ),
    "### Flow control",
    "Each HTTP/2 stream and connection has a receive **window** in bytes. The sender may only send that many unacknowledged bytes; the receiver grants more as the application reads. If the client stops calling `Recv`, the window fills and the server's `Send` blocks. That is backpressure for free, and it is also why a handler that ignores ctx can sit blocked in `Send` holding resources. gRPC-Go adjusts window sizes dynamically by default (BDP estimation); options such as `grpc.InitialWindowSize` override that.",
    "### Concurrency rules (gRPC-Go)",
    "On one stream it is safe for one goroutine to call `Send` while another calls `Recv`. It is **not** safe to call `Send` from several goroutines at once, or `Recv` from several at once. Fan results from multiple goroutines into a channel and have a single goroutine send.",
    "### Deadlines on streams",
    "A stream's deadline covers the **whole** call, not each message. A 5-second deadline on a long-lived watch stream ends it after 5 seconds. For long streams, use cancellation instead of a short deadline, plus keepalives to detect dead peers.",
  ),
  deepDive: md(
    "### Server streaming",
    fence(go`func (s *server) ListOrders(req *pb.ListOrdersRequest, stream pb.OrderService_ListOrdersServer) error {
	ctx := stream.Context() // carries the client's deadline and cancellation
	rows, err := s.db.QueryContext(ctx, listSQL, req.GetCustomerId())
	if err != nil {
		return status.Error(codes.Internal, "query failed")
	}
	defer rows.Close()
	for rows.Next() {
		o, err := scanOrder(rows)
		if err != nil {
			return status.Error(codes.Internal, "scan failed")
		}
		if err := stream.Send(o); err != nil {
			return err // client gone or deadline hit
		}
	}
	return rows.Err()
}`),
    "Recent versions of `protoc-gen-go-grpc` generate `OrderService_ListOrdersServer` as an alias for the generic `grpc.ServerStreamingServer[pb.Order]`; older ones generate an interface. Either way it has `Send` and `Context`.",
    "### Client side",
    fence(go`stream, err := client.ListOrders(ctx, &pb.ListOrdersRequest{CustomerId: "c1"})
if err != nil {
	return err
}
for {
	o, err := stream.Recv()
	if errors.Is(err, io.EOF) {
		break // server returned OK
	}
	if err != nil {
		return err // status error
	}
	handle(o)
}`),
    "### Bidirectional",
    fence(go`stream, err := client.Chat(ctx)
if err != nil {
	return err
}
go func() { // the only goroutine that calls Recv
	for {
		in, err := stream.Recv()
		if err != nil {
			return
		}
		fmt.Println(in.GetText())
	}
}()
for _, text := range outgoing { // only this goroutine calls Send
	if err := stream.Send(&pb.ChatMessage{Text: text}); err != nil {
		return err
	}
}
return stream.CloseSend()`),
  ),
  example: {
    runnable: true,
    code: go`package main

import (
	"context"
	"errors"
	"fmt"
	"io"
)

// stream models one server-streaming RPC. The buffered channel plays the
// role of HTTP/2 flow control: Send blocks once the window is full.
type stream[T any] struct {
	ctx  context.Context
	ch   chan T
	done chan error
}

func (s *stream[T]) Send(m T) error { // server side
	select {
	case s.ch <- m:
		return nil
	case <-s.ctx.Done():
		return s.ctx.Err()
	}
}

func (s *stream[T]) Recv() (T, error) { // client side
	if m, ok := <-s.ch; ok {
		return m, nil
	}
	var zero T
	if err := <-s.done; err != nil {
		return zero, err
	}
	return zero, io.EOF // clean end of stream (status OK)
}

func call[T any](ctx context.Context, window int, handler func(*stream[T]) error) *stream[T] {
	s := &stream[T]{ctx: ctx, ch: make(chan T, window), done: make(chan error, 1)}
	go func() {
		err := handler(s)
		close(s.ch)
		s.done <- err
	}()
	return s
}

// listOrders is the server handler: send n orders, then return.
func listOrders(n int) func(*stream[string]) error {
	return func(s *stream[string]) error {
		for i := 1; i <= n; i++ {
			if err := s.Send(fmt.Sprintf("order-%d", i)); err != nil {
				return err // client went away: stop producing
			}
		}
		return nil
	}
}

func main() {
	st := call(context.Background(), 2, listOrders(3))
	for {
		m, err := st.Recv()
		if errors.Is(err, io.EOF) {
			fmt.Println("stream done")
			break
		}
		fmt.Println("got", m)
	}

	ctx, cancel := context.WithCancel(context.Background())
	st = call(ctx, 2, listOrders(1000))
	for range 2 {
		m, _ := st.Recv()
		fmt.Println("got", m)
	}
	cancel() // client loses interest
	for {
		if _, err := st.Recv(); err != nil {
			fmt.Println("server stopped:", err)
			break
		}
	}
}`,
    expectedOutput: `got order-1
got order-2
got order-3
stream done
got order-1
got order-2
server stopped: context canceled`,
  },
  walkthrough: [
    { lines: [10, 16], text: "A stdlib model of one server-streaming call: a buffered channel (the flow-control window, 2 messages here), the call's ctx, and a channel for the final status." },
    { lines: [18, 25], text: "`Send` blocks while the window is full, and gives up if the call's ctx is cancelled, which is what gRPC-Go's `Send` does too." },
    { lines: [27, 36], text: "`Recv` returns messages, then after the handler finishes either its error or `io.EOF` for a clean end." },
    { lines: [38, 46], text: "The handler runs in its own goroutine, like on a real server. When it returns, the stream is closed and the status recorded." },
    { lines: [48, 58], text: "The handler checks every `Send` error: that is how it learns the client went away and stops producing." },
    { lines: [60, 69], text: "Normal case: three orders, then `io.EOF`." },
    { lines: [71, 84], text: "The client reads two, then cancels. The server is producing 1000 orders but `Send` soon fails with `context.Canceled`; the client drains what was buffered and sees that status." },
  ],
  mistakes: [
    {
      title: 'Treating io.EOF as an error (or ignoring it)',
      wrong: go`for {
	o, err := stream.Recv()
	if err != nil {
		return fmt.Errorf("stream failed: %w", err)
	}
	handle(o)
}`,
      right: go`for {
	o, err := stream.Recv()
	if errors.Is(err, io.EOF) {
		return nil
	}
	if err != nil {
		return err
	}
	handle(o)
}`,
      explanation: "`io.EOF` from `Recv` is the normal end of the stream. Wrapping it as a failure makes every successful call look broken.",
    },
    {
      title: 'Calling Send from several goroutines',
      wrong: go`for _, shard := range shards {
	go func() {
		for o := range query(shard) {
			stream.Send(o) // concurrent Sends on one stream
		}
	}()
}`,
      right: go`results := make(chan *pb.Order)
// workers write to results; one loop sends
for o := range results {
	if err := stream.Send(o); err != nil {
		return err
	}
}`,
      explanation: "gRPC-Go documents that calling `SendMsg` on the same stream from different goroutines is not safe. Messages can interleave and corrupt the stream. Funnel through a channel to one sender.",
    },
    {
      title: 'Ignoring Send errors in a server stream',
      wrong: go`for _, o := range orders {
	stream.Send(o)
}
return nil`,
      right: go`for _, o := range orders {
	if err := stream.Send(o); err != nil {
		return err
	}
}
return nil`,
      explanation: "When the client cancels, `Send` returns an error. Ignoring it keeps the handler producing (and querying) for nobody.",
    },
    {
      title: 'A short deadline on a long-lived stream',
      explanation: "`context.WithTimeout(ctx, 2*time.Second)` around a `Watch` stream that should run for hours kills it after 2 seconds with `DEADLINE_EXCEEDED`. The deadline covers the whole RPC. Use a cancellable ctx and cancel it when you're done.",
    },
  ],
  bestPractices: [
    "Use server streaming for large or incremental results, client streaming for uploads, bidi for conversations; default to unary.",
    "Check every `Send` error and stop producing when it fails.",
    "Treat `io.EOF` from `Recv` as the clean end of stream.",
    "One goroutine sends and one receives per stream; fan in through a channel.",
    "Use `stream.Context()` on the server for deadlines and cancellation.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'A server streams results faster than the client calls `Recv`. What happens?',
      options: [
        'Messages are dropped once a buffer fills',
        'The server\'s memory grows without bound',
        'HTTP/2 flow control exhausts the window and the server\'s `Send` blocks',
        'The RPC fails with RESOURCE_EXHAUSTED immediately',
      ],
      answer: 2,
      explanation: "The receiver only grants more window as data is consumed, so a slow client naturally slows the server down.",
    },
    {
      kind: 'mcq',
      prompt: 'In a client-streaming RPC, how does the server know the client has finished sending?',
      options: [
        'The client sends an empty message',
        'The server\'s `Recv` returns `io.EOF` after the client calls `CloseAndRecv`/`CloseSend`',
        'The deadline expires',
        'The server counts messages',
      ],
      answer: 1,
      explanation: "Closing the client's send direction half-closes the HTTP/2 stream; the server sees `io.EOF` and replies with `SendAndClose`.",
    },
    {
      kind: 'findbug',
      prompt: 'This bidirectional handler occasionally corrupts the stream under load. Click the line responsible.',
      code: go`func (s *server) Chat(stream pb.Chat_ChatServer) error {
	for {
		in, err := stream.Recv()
		if errors.Is(err, io.EOF) {
			return nil
		}
		if err != nil {
			return err
		}
		go func() {
			stream.Send(&pb.ChatMessage{Text: reply(in.GetText())})
		}()
	}
}`,
      bugLines: [11],
      explanation: "Each message spawns a goroutine that calls `Send`, so several goroutines send on the same stream concurrently, which gRPC-Go does not allow. Send from one goroutine (and check its error).",
    },
  ],
  exercises: [
    {
      id: 'l7-grpc-streaming-ex1',
      title: 'A client-streaming RecordRoute handler',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "`PointStream` has the same shape as the server stream `protoc-gen-go-grpc` generates for `rpc RecordRoute(stream Point) returns (Summary)`.",
        "Implement `RecordRoute`: call `Recv` until it returns `io.EOF`, counting points and adding up the Manhattan distance `|dx|+|dy|` between consecutive points. On `io.EOF` reply once with `SendAndClose`. If `Recv` fails with any other error, return it **without** calling `SendAndClose`.",
      ),
      starter: go`package main

import (
	"fmt"
	"io"
)

type Point struct{ X, Y int }

type Summary struct {
	Points   int
	Distance int // sum of |dx|+|dy| between consecutive points
}

// PointStream is the server side of a client-streaming RPC, shaped like the
// interface protoc-gen-go-grpc generates.
type PointStream interface {
	Recv() (*Point, error)
	SendAndClose(*Summary) error
}

// RecordRoute reads points until the client closes its side (io.EOF), then
// replies once with a summary. Any other Recv error is returned as is.
func RecordRoute(stream PointStream) error {
	// TODO: loop on Recv; on io.EOF reply with SendAndClose; return other errors.
	return nil
}

// fakeStream feeds points from a slice, then returns end.
type fakeStream struct {
	pts  []Point
	end  error
	sent *Summary
}

func (f *fakeStream) Recv() (*Point, error) {
	if len(f.pts) == 0 {
		return nil, f.end
	}
	p := f.pts[0]
	f.pts = f.pts[1:]
	return &p, nil
}

func (f *fakeStream) SendAndClose(s *Summary) error { f.sent = s; return nil }

func main() {
	f := &fakeStream{pts: []Point{{0, 0}, {3, 4}, {3, 0}}, end: io.EOF}
	err := RecordRoute(f)
	fmt.Println(err, f.sent)
}`,
      solution: go`package main

import (
	"errors"
	"fmt"
	"io"
)

type Point struct{ X, Y int }

type Summary struct {
	Points   int
	Distance int // sum of |dx|+|dy| between consecutive points
}

// PointStream is the server side of a client-streaming RPC, shaped like the
// interface protoc-gen-go-grpc generates.
type PointStream interface {
	Recv() (*Point, error)
	SendAndClose(*Summary) error
}

func abs(n int) int {
	if n < 0 {
		return -n
	}
	return n
}

// RecordRoute reads points until the client closes its side (io.EOF), then
// replies once with a summary. Any other Recv error is returned as is.
func RecordRoute(stream PointStream) error {
	var sum Summary
	var prev *Point
	for {
		p, err := stream.Recv()
		if errors.Is(err, io.EOF) {
			return stream.SendAndClose(&sum)
		}
		if err != nil {
			return err
		}
		sum.Points++
		if prev != nil {
			sum.Distance += abs(p.X-prev.X) + abs(p.Y-prev.Y)
		}
		prev = p
	}
}

// fakeStream feeds points from a slice, then returns end.
type fakeStream struct {
	pts  []Point
	end  error
	sent *Summary
}

func (f *fakeStream) Recv() (*Point, error) {
	if len(f.pts) == 0 {
		return nil, f.end
	}
	p := f.pts[0]
	f.pts = f.pts[1:]
	return &p, nil
}

func (f *fakeStream) SendAndClose(s *Summary) error { f.sent = s; return nil }

func main() {
	f := &fakeStream{pts: []Point{{0, 0}, {3, 4}, {3, 0}}, end: io.EOF}
	err := RecordRoute(f)
	fmt.Println(err, f.sent)
}`,
      hints: [
        "Use `errors.Is(err, io.EOF)` to recognise the clean end.",
        "Keep a `prev *Point`; skip the distance for the first point.",
        "Write a small `abs` helper for ints.",
      ],
      check: { type: 'test', testCode: go`package main

import (
	"errors"
	"io"
	"testing"
)

func TestRecordRoute(t *testing.T) {
	f := &fakeStream{pts: []Point{{0, 0}, {3, 4}, {3, 0}, {-2, 0}}, end: io.EOF}
	if err := RecordRoute(f); err != nil {
		t.Fatalf("RecordRoute = %v, want nil", err)
	}
	if f.sent == nil || *f.sent != (Summary{Points: 4, Distance: 16}) {
		t.Fatalf("summary = %+v, want {Points:4 Distance:16}", f.sent)
	}

	empty := &fakeStream{end: io.EOF}
	if err := RecordRoute(empty); err != nil || empty.sent == nil || *empty.sent != (Summary{}) {
		t.Fatalf("empty stream: err=%v summary=%+v, want nil and a zero summary", err, empty.sent)
	}
}

func TestRecordRouteError(t *testing.T) {
	broken := errors.New("rpc error: code = Canceled")
	f := &fakeStream{pts: []Point{{1, 1}}, end: broken}
	if err := RecordRoute(f); !errors.Is(err, broken) {
		t.Fatalf("RecordRoute = %v, want the stream error", err)
	}
	if f.sent != nil {
		t.Fatalf("SendAndClose must not be called after a failed Recv, got %+v", f.sent)
	}
}` },
      expectedOutputDescription: '`TestRecordRoute` and `TestRecordRouteError` pass.',
    },
  ],
  summary: [
    'gRPC supports unary, server-streaming, client-streaming and bidirectional RPCs on one HTTP/2 stream each.',
    'Recv returning io.EOF is a clean end; any other error is the call\'s status.',
    'HTTP/2 flow control blocks Send when the receiver falls behind: backpressure by default.',
    'Check Send errors and honour stream.Context() so cancelled calls stop work.',
    'One sender goroutine and one receiver goroutine per stream.',
  ],
  furtherReading: [
    { title: 'gRPC: Core concepts (RPC life cycle, streaming)', url: 'https://grpc.io/docs/what-is-grpc/core-concepts/', kind: 'official' },
    { title: 'gRPC: Basics tutorial (Go) with all four RPC kinds', url: 'https://grpc.io/docs/languages/go/basics/', kind: 'official' },
    { title: 'gRPC: Flow control', url: 'https://grpc.io/docs/guides/flow-control/', kind: 'official' },
    { title: 'gRPC on HTTP/2: Engineering a robust, high-performance protocol', url: 'https://grpc.io/blog/grpc-on-http2/', kind: 'blog' },
  ],
  thinking: {
    model:
      "A stream is a long-lived pipe with a valve. Send blocks when the receiver falls behind (HTTP/2 flow control), Recv returns io.EOF when the other side finishes cleanly, and the stream's context is the off switch both sides must watch.",
    questions: [
      'Does this data need a stream at all, or would a unary call with paging be simpler?',
      'Which side sends, which side receives, and who ends the stream?',
      'What happens to the producer when the client is slow or disconnects?',
      'Which goroutine calls Send, and which calls Recv?',
      'Does the deadline make sense for a call that may live for minutes or hours?',
    ],
    approach: [
      'Pick the RPC kind from the shape of the data: one-to-many, many-to-one, or both ways.',
      'Write the loops: Recv until io.EOF (clean end) or another error (the final status), and check every Send error.',
      'Select on `stream.Context().Done()` in producers so cancelled calls stop work.',
      'Use one goroutine for sending and at most one for receiving on each stream.',
      'Give long-lived streams cancellation and keepalives instead of a short timeout.',
    ],
    rulesOfThumb: [
      'io.EOF from Recv is success; any other error is the call ending with a status.',
      'A failed Send means the stream is finished; stop producing.',
      'Let flow control provide backpressure instead of putting an unbounded buffer in front of Send.',
      'For long-lived streams, plan reconnection with a resume point.',
    ],
    misconceptions: [
      {
        myth: 'Calling Send from several goroutines is fine.',
        reality: 'gRPC-Go allows one sender and one receiver at a time per stream; anything more needs your own locking or a single sending goroutine.',
      },
      {
        myth: 'Streaming is always faster than unary calls.',
        reality: 'Streams avoid buffering and deliver early items sooner, but they complicate load balancing, retries and error handling.',
      },
    ],
    models: ['everything-is-a-queue', 'one-owner-per-resource', 'what-if-it-fails'],
  },
}
