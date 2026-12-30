import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l5c.ts'

export const lesson: Lesson = {
  id: 'l5-websockets',
  moduleId: 'l5-m25-websockets',
  title: 'WebSockets in Go',
  minutes: 14,
  glossary: ['sd-websocket', 'sd-backpressure', 'goroutine', 'channel'],
  objectives: [
    'Describe the HTTP/1.1 upgrade handshake and compute Sec-WebSocket-Accept',
    'Accept a WebSocket connection with github.com/coder/websocket',
    'Structure a connection as a read loop plus a single writer goroutine fed by a channel',
    'Detect dead peers with pings and timeouts, and tear both goroutines down together',
  ],
  skills: ['backend', 'networking', 'concurrency'],
  intro: md(
    "HTTP is request/response: the client asks, the server answers. Chat, live dashboards, multiplayer games and collaborative editors need the server to push data whenever it has some. A **WebSocket** (RFC 6455) starts as an ordinary HTTP request that asks to *upgrade*; if the server agrees (`101 Switching Protocols`), the same TCP connection becomes a long-lived, full-duplex channel of framed messages in both directions.",
    "Go's standard library has no WebSocket server, so you use a module. This lesson uses `github.com/coder/websocket` (formerly `nhooyr.io/websocket`), a small, context-aware library; `github.com/gorilla/websocket` is the other common choice. The sandbox has no network, so library code is shown statically, while the runnable example and the exercise cover the parts you write yourself: the concurrency structure and the handshake.",
  ),
  analogy: md(
    "An HTTP request is a letter and its reply. A WebSocket is a phone call that starts with a letter saying \"please call me back on this line\". Once connected, either side can talk at any time. Each side has one ear (the read loop) and one mouth (the writer); two people talking into the same mouthpiece at once produce garbage, so all outgoing words go through a single speaker. Every so often you ask \"still there?\" (a ping); silence for too long means the line is dead.",
  ),
  visual: {
    spec: { kind: 'concurrency', props: { scenario: 'select' } },
    caption: md(
      "A connection's writer goroutine is a `select` loop over several channels: outgoing messages, a ping ticker, and `ctx.Done()` for shutdown. Step through which case fires and what happens when nothing is ready. This is a **conceptual simulation** of `select`; the runtime picks uniformly at random among ready cases.",
    ),
  },
  internals: md(
    "### The opening handshake",
    fence(`GET /ws HTTP/1.1
Host: app.example.com
Connection: Upgrade
Upgrade: websocket
Sec-WebSocket-Version: 13
Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==
Origin: https://app.example.com

HTTP/1.1 101 Switching Protocols
Upgrade: websocket
Connection: Upgrade
Sec-WebSocket-Accept: s3pPLMBiTxaQ9kYGzzhZRbK+xOo=`, 'text'),
    "The server proves it understood the request by returning `base64(SHA-1(key + \"258EAFA5-E914-47DA-95CA-C5AB0DC85B11\"))`. After the `101`, the server takes the raw connection away from `net/http` with `http.Hijacker` and speaks the WebSocket framing protocol: text, binary, ping, pong and close frames, with client-to-server frames masked.",
    "### Accepting with coder/websocket",
    fence(`func handleWS(w http.ResponseWriter, r *http.Request) {
	c, err := websocket.Accept(w, r, &websocket.AcceptOptions{
		OriginPatterns: []string{"app.example.com"},
	})
	if err != nil {
		return // Accept has already written an error response
	}
	defer c.CloseNow()
	c.SetReadLimit(64 << 10) // refuse messages over 64 KiB

	ctx := r.Context()
	for {
		typ, data, err := c.Read(ctx)
		if websocket.CloseStatus(err) == websocket.StatusNormalClosure {
			return // the client said goodbye
		}
		if err != nil {
			log.Printf("ws read: %v", err)
			return
		}
		if err := c.Write(ctx, typ, data); err != nil { // echo
			return
		}
	}
}`),
    "`Accept` checks the handshake, enforces the `Origin` (same host by default, plus `OriginPatterns`), writes the `101` and hijacks the connection. `Read` returns one complete message; `Write` sends one; `Close(code, reason)` performs the closing handshake and `CloseNow` just drops the connection. The `wsjson` subpackage reads and writes JSON messages.",
    "### One reader, one writer",
    "A connection has to be read continuously: control frames (pings, close) are processed while you read, and a client that sends faster than you read fills buffers. Messages to send, though, come from elsewhere (other users, a broadcaster). The robust structure is a **read loop** in the handler goroutine and a **write loop** goroutine that owns all writes, fed by a buffered channel. coder/websocket allows concurrent `Write` calls, but gorilla/websocket does not (one concurrent writer at most), and a single writer is what makes ordering, pings and backpressure easy to reason about with either library.",
    "### Detecting dead peers",
    "TCP can stay \"open\" for a long time after a phone loses signal. Send a ping on a ticker (`c.Ping(ctx)` in coder/websocket waits for the pong, and needs a concurrent read loop to receive it) and give each write a timeout. When either loop fails, cancel a shared context so the other loop exits too, then close the connection.",
  ),
  deepDive: md(
    "### Security checklist",
    "- **Origin**: browsers attach cookies to WebSocket handshakes from any site. Without an Origin check, another site can open a socket as your logged-in user (cross-site WebSocket hijacking). Do not disable the check with `InsecureSkipVerify` except in tests.\n- **Authentication**: authenticate during the HTTP handshake (session cookie or token) and reject before upgrading.\n- **Limits**: set a read limit, cap connections per user, and time out idle connections.",
    "### Proxies and load balancers",
    "Every hop must support the upgrade and long-lived connections. Nginx needs explicit `proxy_set_header Upgrade`/`Connection` configuration, and idle timeouts at load balancers often close quiet sockets, which is one more reason for periodic pings.",
    "### Graceful shutdown",
    "`http.Server.Shutdown` does not track hijacked connections. Use `Server.RegisterOnShutdown` to signal your WebSocket handlers (for example by cancelling a context) so they send close frames and return; the graceful shutdown lesson builds this.",
    "### When not to use WebSockets",
    "For one-way server-to-client streams (notifications, progress), Server-Sent Events over plain HTTP are simpler: a handler that writes `text/event-stream` and calls `http.ResponseController.Flush`.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"context"
	"fmt"
	"io"
	"strings"
	"time"
)

// Conn is the shape of a WebSocket connection (coder/websocket's Conn has
// Read, Write and Close methods along these lines).
type Conn interface {
	Read(ctx context.Context) (string, error)
	Write(ctx context.Context, msg string) error
}

// serve runs one connection: this goroutine reads, a second one writes.
func serve(ctx context.Context, c Conn) error {
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()

	send := make(chan string, 16) // outgoing messages, buffered
	writeErr := make(chan error, 1)
	go func() {
		writeErr <- writeLoop(ctx, c, send)
		cancel() // a failed write also stops the reader
	}()

	for {
		msg, err := c.Read(ctx)
		if err != nil {
			cancel()   // stop the writer...
			<-writeErr // ...and wait for it, so no goroutine leaks
			return err
		}
		fmt.Println("server read:", msg)
		select {
		case send <- strings.ToUpper(msg):
		case <-ctx.Done():
		}
	}
}

// writeLoop is the only goroutine that writes to the connection.
func writeLoop(ctx context.Context, c Conn, send <-chan string) error {
	ping := time.NewTicker(30 * time.Second)
	defer ping.Stop()
	for {
		select {
		case <-ctx.Done():
			return ctx.Err()
		case msg := <-send:
			if err := c.Write(ctx, msg); err != nil {
				return err
			}
		case <-ping.C:
			if err := c.Write(ctx, "ping"); err != nil {
				return err // a dead peer is detected here
			}
		}
	}
}

// pipeConn is an in-memory stand-in for a network connection.
type pipeConn struct {
	in  chan string // client -> server
	out chan string // server -> client
}

func (p *pipeConn) Read(ctx context.Context) (string, error) {
	select {
	case msg, ok := <-p.in:
		if !ok {
			return "", io.EOF
		}
		return msg, nil
	case <-ctx.Done():
		return "", ctx.Err()
	}
}

func (p *pipeConn) Write(ctx context.Context, msg string) error {
	select {
	case p.out <- msg:
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}

func main() {
	c := &pipeConn{in: make(chan string), out: make(chan string)}
	done := make(chan error)
	go func() { done <- serve(context.Background(), c) }()

	for _, msg := range []string{"hello", "bye"} {
		c.in <- msg
		fmt.Println("client got:", <-c.out)
	}
	close(c.in) // the client disconnects
	fmt.Println("serve returned:", <-done)
}`,
    expectedOutput: `server read: hello
client got: HELLO
server read: bye
client got: BYE
serve returned: EOF`,
  },
  walkthrough: [
    { lines: [11, 16], text: "A tiny `Conn` interface with context-aware `Read` and `Write`, the same shape as coder/websocket's methods. Depending on an interface lets the example (and your tests) run without a network." },
    { lines: [19, 28], text: "`serve` owns one connection. It derives a cancellable context shared by both loops and starts the writer. If the writer fails, it cancels the context so the reader stops too." },
    { lines: [30, 43], text: "The read loop runs in the handler goroutine. On a read error (here `io.EOF` when the client disconnects) it cancels the writer and **waits** for it before returning, so the connection never leaks a goroutine. Replies go to the `send` channel, never directly to the connection." },
    { lines: [45, 63], text: "The write loop is the only code that writes. Its `select` waits for an outgoing message, a ping tick (every 30 s, which never fires in this short run) or cancellation. A failed write, such as a ping to a vanished client, ends the loop." },
    { lines: [65, 90], text: "`pipeConn` fakes the network with two unbuffered channels; closing `in` makes `Read` return `io.EOF`, like a closed socket." },
    { lines: [92, 103], text: "The client sends each message and waits for the reply, which makes the output order deterministic. Closing `in` simulates a disconnect, and `serve` returns `EOF` only after both loops have stopped." },
  ],
  mistakes: [
    {
      title: 'Writing from many goroutines at once',
      wrong: `// called from the hub, the handler and a ticker concurrently
func (cl *Client) Notify(msg []byte) {
	cl.conn.WriteMessage(websocket.TextMessage, msg) // gorilla/websocket
}`,
      right: `func (cl *Client) Notify(msg []byte) {
	select {
	case cl.send <- msg: // the write loop is the only writer
	default:
		cl.drop() // buffer full: slow client
	}
}`,
      explanation: "gorilla/websocket supports at most one concurrent writer, and concurrent writes interleave or corrupt frames (the library may panic with `concurrent write to websocket connection`). Even with libraries that serialize writes internally, a single write loop gives you ordering, a place for pings, and a natural point for backpressure.",
    },
    {
      title: 'Not reading from a connection you only write to',
      wrong: `c, _ := websocket.Accept(w, r, nil)
for update := range updates {
	c.Write(ctx, websocket.MessageText, update) // never reads
}`,
      right: `c, _ := websocket.Accept(w, r, nil)
ctx = c.CloseRead(ctx) // read and discard in the background; ctx ends when the peer closes
for update := range updates {
	if err := c.Write(ctx, websocket.MessageText, update); err != nil {
		return
	}
}`,
      explanation: "Control frames (pings and the close handshake) are only processed while something reads. A write-only server never notices the client left and keeps writing into a dead connection. coder/websocket's `CloseRead` starts that background reader for you.",
    },
    {
      title: 'Skipping the Origin check',
      wrong: `c, err := websocket.Accept(w, r, &websocket.AcceptOptions{
	InsecureSkipVerify: true, // "it was blocking my local dev"
})`,
      right: `c, err := websocket.Accept(w, r, &websocket.AcceptOptions{
	OriginPatterns: []string{"app.example.com", "localhost:5173"},
})`,
      explanation: "Browsers send cookies with cross-site WebSocket handshakes. Without an Origin check, any web page the user visits can open an authenticated socket to your API. List the origins you trust instead.",
    },
  ],
  bestPractices: [
    "Authenticate and check `Origin` during the HTTP handshake, before upgrading.",
    "Run one read loop and one write loop per connection, connected by a buffered channel; nothing else writes to the connection.",
    "Share a cancellable context between the loops so either failing tears down both, then close the connection.",
    "Ping periodically and put deadlines on writes to detect dead peers; set a read limit.",
    "Make sure every proxy hop supports upgrades and has idle timeouts longer than your ping interval.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'What status code does a server send to accept a WebSocket upgrade?',
      options: ['200 OK', '101 Switching Protocols', '426 Upgrade Required', '204 No Content'],
      answer: 1,
      explanation: "`101 Switching Protocols` ends HTTP on that connection; from then on both sides speak WebSocket frames. `426` is what a server sends when it requires a different protocol version.",
    },
    {
      kind: 'predict',
      prompt: 'Computing `Sec-WebSocket-Accept` for the RFC 6455 sample key. What is printed?',
      code: `package main

import (
	"crypto/sha1"
	"encoding/base64"
	"fmt"
)

func main() {
	key := "dGhlIHNhbXBsZSBub25jZQ=="
	sum := sha1.Sum([]byte(key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"))
	fmt.Println(len(sum), base64.StdEncoding.EncodeToString(sum[:]))
}`,
      answer: '20 s3pPLMBiTxaQ9kYGzzhZRbK+xOo=',
      explanation: "SHA-1 produces 20 bytes; their base64 encoding is the accept value from the RFC's worked example. The client checks it to confirm the server really speaks WebSocket.",
    },
    {
      kind: 'findbug',
      prompt: 'When the client disconnects, this handler returns but leaks a goroutine. Click the line responsible.',
      code: `func serve(ctx context.Context, c Conn) error {
	send := make(chan string, 16)
	go writeLoop(ctx, c, send)
	for {
		msg, err := c.Read(ctx)
		if err != nil {
			return err
		}
		send <- strings.ToUpper(msg)
	}
}`,
      bugLines: [3],
      explanation: "The writer uses the caller's `ctx`, which nobody cancels when the read loop ends, so `writeLoop` blocks in its `select` forever. Derive `ctx, cancel := context.WithCancel(ctx)`, `defer cancel()`, and wait for the writer to exit before returning.",
    },
    {
      kind: 'mcq',
      prompt: 'Why should a WebSocket server check the `Origin` header?',
      options: [
        'To pick the right compression extension',
        'Because browsers send cookies with cross-site handshakes, so any site could open an authenticated socket',
        'Because the handshake fails without it',
        'To choose between text and binary messages',
      ],
      answer: 1,
      explanation: "This is cross-site WebSocket hijacking. coder/websocket checks Origin by default; keep it on and allow-list trusted origins.",
    },
  ],
  exercises: [
    {
      id: 'l5-websockets-ex1',
      title: 'Validate the opening handshake',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Libraries do this for you, but writing it once makes the protocol concrete. Complete two functions:",
        "1. `acceptKey(key)` returns `base64(SHA-1(key + wsGUID))` using standard base64 encoding.\n2. `upgrade(w, r)` validates the handshake: the method must be `GET`, `Connection` must contain the token `upgrade` and `Upgrade` must contain `websocket` (both case-insensitive; use the provided `headerHasToken`), otherwise respond `400`. If `Sec-WebSocket-Version` is not `13`, respond `426 Upgrade Required` with header `Sec-WebSocket-Version: 13`. A missing `Sec-WebSocket-Key` is a `400`. On success set `Upgrade`, `Connection` and `Sec-WebSocket-Accept` and write `101`.",
        "The tests include the worked example from RFC 6455.",
      ),
      starter: `package main

import (
	"crypto/sha1"
	"encoding/base64"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
)

// The GUID every WebSocket server appends to the client's key (RFC 6455).
const wsGUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"

// acceptKey computes Sec-WebSocket-Accept: base64(SHA-1(key + GUID)).
func acceptKey(key string) string {
	// TODO: the hash must cover key + wsGUID.
	sum := sha1.Sum([]byte(key))
	return base64.StdEncoding.EncodeToString(sum[:])
}

// headerHasToken reports whether a comma-separated header contains token,
// ignoring case ("keep-alive, Upgrade" contains "upgrade").
func headerHasToken(h http.Header, name, token string) bool {
	for _, v := range h.Values(name) {
		for _, part := range strings.Split(v, ",") {
			if strings.EqualFold(strings.TrimSpace(part), token) {
				return true
			}
		}
	}
	return false
}

// upgrade validates the opening handshake and answers 101. A real server
// would then take over the TCP connection (http.Hijacker); libraries do that.
func upgrade(w http.ResponseWriter, r *http.Request) {
	// TODO: reject non-handshakes with 400, a version other than "13" with 426
	// (advertising Sec-WebSocket-Version: 13), and a missing key with 400.
	w.Header().Set("Upgrade", "websocket")
	w.Header().Set("Connection", "Upgrade")
	w.Header().Set("Sec-WebSocket-Accept", acceptKey(r.Header.Get("Sec-WebSocket-Key")))
	w.WriteHeader(http.StatusSwitchingProtocols)
}

func main() {
	r := httptest.NewRequest("GET", "/ws", nil)
	r.Header.Set("Connection", "Upgrade")
	r.Header.Set("Upgrade", "websocket")
	r.Header.Set("Sec-WebSocket-Version", "13")
	r.Header.Set("Sec-WebSocket-Key", "dGhlIHNhbXBsZSBub25jZQ==")
	w := httptest.NewRecorder()
	upgrade(w, r)
	fmt.Println(w.Code, w.Header().Get("Sec-WebSocket-Accept"))
}`,
      solution: `package main

import (
	"crypto/sha1"
	"encoding/base64"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
)

// The GUID every WebSocket server appends to the client's key (RFC 6455).
const wsGUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"

// acceptKey computes Sec-WebSocket-Accept: base64(SHA-1(key + GUID)).
func acceptKey(key string) string {
	sum := sha1.Sum([]byte(key + wsGUID))
	return base64.StdEncoding.EncodeToString(sum[:])
}

// headerHasToken reports whether a comma-separated header contains token,
// ignoring case ("keep-alive, Upgrade" contains "upgrade").
func headerHasToken(h http.Header, name, token string) bool {
	for _, v := range h.Values(name) {
		for _, part := range strings.Split(v, ",") {
			if strings.EqualFold(strings.TrimSpace(part), token) {
				return true
			}
		}
	}
	return false
}

// upgrade validates the opening handshake and answers 101. A real server
// would then take over the TCP connection (http.Hijacker); libraries do that.
func upgrade(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet ||
		!headerHasToken(r.Header, "Connection", "upgrade") ||
		!headerHasToken(r.Header, "Upgrade", "websocket") {
		http.Error(w, "not a websocket handshake", http.StatusBadRequest)
		return
	}
	if r.Header.Get("Sec-WebSocket-Version") != "13" {
		w.Header().Set("Sec-WebSocket-Version", "13")
		http.Error(w, "unsupported websocket version", http.StatusUpgradeRequired)
		return
	}
	key := r.Header.Get("Sec-WebSocket-Key")
	if key == "" {
		http.Error(w, "missing Sec-WebSocket-Key", http.StatusBadRequest)
		return
	}
	w.Header().Set("Upgrade", "websocket")
	w.Header().Set("Connection", "Upgrade")
	w.Header().Set("Sec-WebSocket-Accept", acceptKey(key))
	w.WriteHeader(http.StatusSwitchingProtocols)
}

func main() {
	r := httptest.NewRequest("GET", "/ws", nil)
	r.Header.Set("Connection", "Upgrade")
	r.Header.Set("Upgrade", "websocket")
	r.Header.Set("Sec-WebSocket-Version", "13")
	r.Header.Set("Sec-WebSocket-Key", "dGhlIHNhbXBsZSBub25jZQ==")
	w := httptest.NewRecorder()
	upgrade(w, r)
	fmt.Println(w.Code, w.Header().Get("Sec-WebSocket-Accept"))
}`,
      hints: [
        "`sha1.Sum([]byte(key + wsGUID))` returns a `[20]byte`; encode `sum[:]` with `base64.StdEncoding.EncodeToString`.",
        "Check the conditions in order and `return` after each `http.Error`, so the 101 is never written for a bad request.",
        "Set `w.Header().Set(\"Sec-WebSocket-Version\", \"13\")` *before* `http.Error(w, ..., http.StatusUpgradeRequired)`; headers set after the status is written are ignored.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

func handshake(mut func(r *http.Request)) *httptest.ResponseRecorder {
	r := httptest.NewRequest("GET", "/ws", nil)
	r.Header.Set("Connection", "keep-alive, Upgrade")
	r.Header.Set("Upgrade", "websocket")
	r.Header.Set("Sec-WebSocket-Version", "13")
	r.Header.Set("Sec-WebSocket-Key", "dGhlIHNhbXBsZSBub25jZQ==")
	if mut != nil {
		mut(r)
	}
	w := httptest.NewRecorder()
	upgrade(w, r)
	return w
}

func TestAcceptKeyRFCExample(t *testing.T) {
	// The worked example from RFC 6455, section 1.3.
	if got, want := acceptKey("dGhlIHNhbXBsZSBub25jZQ=="), "s3pPLMBiTxaQ9kYGzzhZRbK+xOo="; got != want {
		t.Fatalf("acceptKey = %q, want %q", got, want)
	}
}

func TestValidHandshake(t *testing.T) {
	w := handshake(nil)
	if w.Code != http.StatusSwitchingProtocols {
		t.Fatalf("status = %d, want 101", w.Code)
	}
	for name, want := range map[string]string{
		"Upgrade":              "websocket",
		"Connection":           "Upgrade",
		"Sec-WebSocket-Accept": "s3pPLMBiTxaQ9kYGzzhZRbK+xOo=",
	} {
		if got := w.Header().Get(name); got != want {
			t.Errorf("%s = %q, want %q", name, got, want)
		}
	}
}

func TestRejectsPlainRequest(t *testing.T) {
	w := handshake(func(r *http.Request) {
		r.Header.Del("Upgrade")
		r.Header.Set("Connection", "keep-alive")
	})
	if w.Code != http.StatusBadRequest {
		t.Fatalf("plain GET: status = %d, want 400", w.Code)
	}
}

func TestRejectsMissingKey(t *testing.T) {
	w := handshake(func(r *http.Request) { r.Header.Del("Sec-WebSocket-Key") })
	if w.Code != http.StatusBadRequest {
		t.Fatalf("missing key: status = %d, want 400", w.Code)
	}
}

func TestRejectsWrongVersion(t *testing.T) {
	w := handshake(func(r *http.Request) { r.Header.Set("Sec-WebSocket-Version", "8") })
	if w.Code != http.StatusUpgradeRequired {
		t.Fatalf("version 8: status = %d, want 426", w.Code)
	}
	if w.Header().Get("Sec-WebSocket-Version") != "13" {
		t.Fatal("a 426 must advertise Sec-WebSocket-Version: 13")
	}
}` },
      expectedOutputDescription: 'All five tests pass, including the RFC 6455 sample key.',
    },
  ],
  summary: [
    'A WebSocket starts as an HTTP GET with Upgrade headers; the server answers 101 and the TCP connection becomes full duplex.',
    'Sec-WebSocket-Accept = base64(SHA-1(key + fixed GUID)).',
    'Use a library (coder/websocket or gorilla/websocket) to accept, frame and close connections.',
    'Structure each connection as one read loop and one write loop joined by a channel and a shared cancellable context.',
    'Check Origin, authenticate before upgrading, set read limits, and ping to detect dead peers.',
  ],
  furtherReading: [
    { title: 'RFC 6455: The WebSocket Protocol', url: 'https://www.rfc-editor.org/rfc/rfc6455', kind: 'spec' },
    { title: 'github.com/coder/websocket', url: 'https://pkg.go.dev/github.com/coder/websocket', kind: 'package' },
    { title: 'github.com/gorilla/websocket', url: 'https://pkg.go.dev/github.com/gorilla/websocket', kind: 'package' },
    { title: 'MDN: The WebSocket API', url: 'https://developer.mozilla.org/en-US/docs/Web/API/WebSockets_API', kind: 'tutorial' },
  ],
  thinking: {
    model:
      'A WebSocket turns one HTTP request into a long-lived, two-way pipe. Each connection then has two jobs that must run at once, reading and writing, and they share one fate: when either side fails, both must stop and the connection must close.',
    questions: [
      'Who is allowed to open this connection (Origin, authentication before the upgrade)?',
      'Which goroutine reads, which writes, and is there exactly one writer?',
      'How do I find out a peer has silently vanished?',
      'What stops a client from sending huge messages or flooding me?',
      'When one loop fails, how does the other learn to stop?',
    ],
    approach: [
      'Authenticate and check Origin on the HTTP request, before upgrading.',
      'Start one read loop and one write loop, sharing a cancellable context.',
      'Send everything through a channel to the single writer.',
      'Set a read limit, ping on an interval, and close on timeout.',
      'On any error, cancel the shared context, close the connection, and let both goroutines exit.',
    ],
    rulesOfThumb: [
      'Exactly one goroutine writes to a connection.',
      'Always read, even if you only write: reading handles control frames and notices closes.',
      'Consider SSE first if the server only pushes to the client.',
    ],
    misconceptions: [
      {
        myth: 'A closed browser tab always tells the server the connection is gone.',
        reality: 'Networks drop silently; without pings and timeouts a dead connection can sit open for a long time.',
      },
    ],
    models: ['one-owner-per-resource', 'share-by-communicating', 'think-like-an-attacker'],
  },
}
