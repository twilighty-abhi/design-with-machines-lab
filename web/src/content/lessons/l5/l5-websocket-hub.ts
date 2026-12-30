import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l5c.ts'

export const lesson: Lesson = {
  id: 'l5-websocket-hub',
  moduleId: 'l5-m25-websockets',
  title: 'Broadcasting with a hub',
  minutes: 14,
  glossary: ['sd-websocket', 'channel', 'fan-out-fan-in', 'data-race'],
  objectives: [
    'Own shared state (the set of connected clients) in a single hub goroutine instead of behind a mutex',
    'Fan a message out to many clients through per-client buffered channels',
    'Protect the hub from slow consumers with non-blocking sends that drop the client',
    'Close client channels exactly once, from the hub, on leave, drop and shutdown',
  ],
  skills: ['backend', 'concurrency'],
  intro: md(
    "A chat room, a live scoreboard or a dashboard sends each event to **many** connections. Each WebSocket connection already has its own read and write loops (previous lesson). What is missing is the piece in the middle that knows who is connected and hands every message to every one of them: the **hub**.",
    "The classic Go design gives the hub its own goroutine that **owns** the client set. Joins, leaves and broadcasts arrive as messages on channels, so the map is only ever touched by one goroutine: *share memory by communicating*. The hard part is not the fan-out but the **slow consumer**: one client on a bad mobile connection must not stall the broadcast for everyone else.",
  ),
  analogy: md(
    "A radio studio (the hub) reads the news once; each listener has a small answering machine (a buffered channel) that their own assistant (the write loop) empties. If someone's tape is full, the studio does not stop broadcasting to wait for them: it cancels their subscription and moves on. They can reconnect and catch up later.",
  ),
  visual: {
    spec: { kind: 'concurrency', props: { scenario: 'buffered', buffer: 2 } },
    caption: md(
      "Each client's `send` channel is a buffer like this one. While the receiver keeps up, sends complete immediately. When the buffer is full, a plain send **blocks**, which in a hub would freeze every other client. The hub therefore uses `select` with `default`: if the buffer is full, it drops the client instead of waiting. This is a **conceptual simulation** of channel buffering.",
    ),
  },
  internals: md(
    "### The hub goroutine",
    "The hub is a `for { select { ... } }` loop over three channels: `register`, `unregister` and `broadcast`, plus `ctx.Done()` for shutdown. Because only this goroutine reads or writes `clients`, there is no mutex and no lock ordering to get wrong. Other goroutines never touch the map; they send requests to the hub.",
    "### Fan-out without blocking",
    fence(`case msg := <-h.broadcast:
	for c := range h.clients {
		select {
		case c.send <- msg: // room in the buffer
		default: // full: the client is not keeping up
			delete(h.clients, c)
			close(c.send) // its write loop sees the close and hangs up
		}
	}`),
    "Each client's buffer absorbs short bursts. A client whose buffer is full has fallen behind by `cap(send)` messages; waiting for it would make everyone as slow as the slowest client. Dropping (and letting the client reconnect and resync) bounds memory and keeps the hub responsive. Deleting from a map while ranging over it is permitted in Go.",
    "### Who closes the channel",
    "The rule for channels is that only the sender closes them, and only once. The hub is the only sender on `c.send`, so the hub closes it: on unregister (guarded by `if h.clients[c]`, so a second unregister is harmless), on drop, and on shutdown. The client's write loop ranges over `c.send`; when the range ends it sends a close frame and returns, and its read loop then sends `unregister` (which is now a no-op if the hub had already dropped it).",
    "### Wiring it to WebSockets",
    fence(`func (s *Server) handleWS(w http.ResponseWriter, r *http.Request) {
	conn, err := websocket.Accept(w, r, nil)
	if err != nil {
		return
	}
	defer conn.CloseNow()
	c := &Client{send: make(chan string, 16)}
	s.hub.register <- c
	defer func() { s.hub.unregister <- c }()

	ctx := conn.CloseRead(r.Context()) // this example only pushes; reads are discarded
	for msg := range c.send {        // the write loop: ends when the hub closes send
		if err := conn.Write(ctx, websocket.MessageText, []byte(msg)); err != nil {
			return
		}
	}
	conn.Close(websocket.StatusPolicyViolation, "too slow")
}`),
    "If the hub has stopped (its context was cancelled), sends on `register` and `unregister` would block forever. Production hubs make these sends `select` on the hub's done channel too.",
  ),
  deepDive: md(
    "### Mutex instead of a goroutine?",
    "A `sync.RWMutex` around the client map works too, and is sometimes simpler (no channels to wire). The trap is doing the fan-out while holding the lock with *blocking* sends; the non-blocking send rule applies to either design. Choose the hub goroutine when the hub has more state and logic (rooms, presence, history); choose the mutex for a plain set.",
    "### Rooms and many instances",
    "Rooms are a `map[string]map[*Client]bool`. Once you run several server instances, a client on instance A must see messages published on instance B, so each instance's hub also subscribes to a shared channel (Redis Pub/Sub, NATS) and rebroadcasts locally. Those buses are at-most-once; clients that need every message resync from a durable store on reconnect.",
    "### Choosing the buffer size",
    "A buffer of 16 to 256 messages per client is typical. Larger buffers tolerate longer hiccups but hold more memory per connection (buffer × message size × connections). Dropping can also be per-message (skip stale updates such as cursor positions) instead of per-client.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"context"
	"fmt"
)

type Client struct {
	name string
	send chan string // buffered: the client's write loop drains it
}

// Hub owns the set of clients. Only the Run goroutine touches the map,
// so it needs no mutex: other goroutines talk to it through channels.
type Hub struct {
	register   chan *Client
	unregister chan *Client
	broadcast  chan string
	clients    map[*Client]bool
}

func NewHub() *Hub {
	return &Hub{
		register:   make(chan *Client),
		unregister: make(chan *Client),
		broadcast:  make(chan string),
		clients:    make(map[*Client]bool),
	}
}

func (h *Hub) Run(ctx context.Context) {
	for {
		select {
		case <-ctx.Done():
			for c := range h.clients {
				close(c.send)
			}
			return
		case c := <-h.register:
			h.clients[c] = true
		case c := <-h.unregister:
			if h.clients[c] {
				delete(h.clients, c)
				close(c.send)
			}
		case msg := <-h.broadcast:
			for c := range h.clients {
				select {
				case c.send <- msg:
				default: // buffer full: this client is too slow, drop it
					delete(h.clients, c)
					close(c.send)
				}
			}
		}
	}
}

func drain(c *Client) []string {
	var got []string
	for m := range c.send {
		got = append(got, m)
	}
	return got
}

func main() {
	ctx, cancel := context.WithCancel(context.Background())
	h := NewHub()
	stopped := make(chan struct{})
	go func() {
		h.Run(ctx)
		close(stopped)
	}()

	alice := &Client{name: "alice", send: make(chan string, 2)}
	bob := &Client{name: "bob", send: make(chan string, 2)} // never reads
	carol := &Client{name: "carol", send: make(chan string, 2)}
	h.register <- alice
	h.register <- bob
	h.register <- carol

	h.broadcast <- "m1"
	fmt.Println("alice got", <-alice.send)
	h.unregister <- carol
	fmt.Println("carol got", drain(carol), "and left")

	for _, m := range []string{"m2", "m3"} {
		h.broadcast <- m
		fmt.Println("alice got", <-alice.send)
	}
	fmt.Println("bob got", drain(bob), "and was dropped as too slow")

	cancel()
	<-stopped
	fmt.Println("alice after shutdown:", drain(alice))
}`,
    expectedOutput: `alice got m1
carol got [m1] and left
alice got m2
alice got m3
bob got [m1 m2] and was dropped as too slow
alice after shutdown: []`,
  },
  walkthrough: [
    { lines: [8, 29], text: "A client is just a name and a buffered `send` channel. The hub's channels are unbuffered: each `register <- c` hands the request to the hub goroutine, and the hub handles requests one at a time." },
    { lines: [31, 45], text: "The hub loop. Shutdown closes every client's channel. Register adds to the map; unregister removes and closes, but only if the client is still present, so leaving twice never double-closes." },
    { lines: [46, 54], text: "Broadcast: a non-blocking send to each client. A full buffer means the client is too slow; the hub drops it and closes its channel instead of waiting." },
    { lines: [59, 65], text: "`drain` stands in for a client's write loop: it receives until the hub closes the channel." },
    { lines: [83, 86], text: "Everyone receives `m1`. Carol leaves; the hub closes her channel, so draining it yields the one buffered message and ends." },
    { lines: [88, 92], text: "Bob never reads. His buffer of 2 holds `m1` and `m2`; on `m3` the send would block, so the hub drops him. Alice is unaffected and receives every message." },
    { lines: [94, 96], text: "Cancelling the context stops the hub, which closes the remaining clients' channels. Alice's drain ends immediately with nothing pending." },
  ],
  mistakes: [
    {
      title: 'Blocking sends in the broadcast loop',
      wrong: `case msg := <-h.broadcast:
	for c := range h.clients {
		c.send <- msg // one stalled client freezes the hub
	}`,
      right: `case msg := <-h.broadcast:
	for c := range h.clients {
		select {
		case c.send <- msg:
		default:
			delete(h.clients, c)
			close(c.send)
		}
	}`,
      explanation: "When one client's buffer fills, a blocking send parks the hub goroutine. No one else gets messages, and registrations and unregistrations stall too, so the whole service appears hung because of one bad connection.",
    },
    {
      title: 'Closing the client channel from the wrong goroutine',
      wrong: `// in the client's read loop, on disconnect:
close(c.send)
hub.unregister <- c`,
      right: `// in the client's read loop, on disconnect:
hub.unregister <- c // the hub is the only sender, so it closes send`,
      explanation: "The hub may be sending on `c.send` at that moment: sending on a closed channel panics (`panic: send on closed channel`), and the hub would later close it again (`panic: close of closed channel`). Only the sole sender closes.",
    },
    {
      title: 'Touching the client map from handlers',
      wrong: `func (s *Server) handleWS(w http.ResponseWriter, r *http.Request) {
	c := newClient(w, r)
	s.hub.clients[c] = true // data race with the hub goroutine
}`,
      right: `func (s *Server) handleWS(w http.ResponseWriter, r *http.Request) {
	c := newClient(w, r)
	s.hub.register <- c
}`,
      explanation: "The point of the hub goroutine is that it owns the map. Writing it from a handler goroutine is a data race and can crash with `fatal error: concurrent map writes`.",
    },
  ],
  bestPractices: [
    "Give the client set a single owner: a hub goroutine fed by channels (or a mutex, but never both).",
    "Use per-client buffered channels and non-blocking sends; drop clients that fall behind.",
    "Only the hub closes `send`, exactly once, on leave, drop and shutdown; guard unregister with a membership check.",
    "Let each client's write loop range over `send` and close the WebSocket when the range ends.",
    "Size buffers deliberately and count drops, so you can tell a slow-network problem from a slow-server one.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'A non-blocking send into a buffer of 2. What is printed?',
      code: `package main

import "fmt"

func main() {
	send := make(chan string, 2)
	for _, m := range []string{"a", "b", "c", "d"} {
		select {
		case send <- m:
			fmt.Println("queued", m)
		default:
			fmt.Println("full, dropped", m)
		}
	}
	fmt.Println(len(send), cap(send))
}`,
      answer: `queued a
queued b
full, dropped c
full, dropped d
2 2`,
      explanation: "The first two sends fit in the buffer. With nobody receiving, the next sends would block, so `select` takes `default` immediately.",
    },
    {
      kind: 'mcq',
      prompt: 'Why does the hub need no mutex around its `clients` map?',
      options: [
        'Maps are safe for concurrent use in Go',
        'Only the hub goroutine ever reads or writes the map; others communicate via channels',
        'Because the channels are buffered',
        'Because `select` locks the map automatically',
      ],
      answer: 1,
      explanation: "Confining state to one goroutine is an alternative to locking. Maps are not safe for concurrent writes.",
    },
    {
      kind: 'findbug',
      prompt: 'This hub sometimes crashes with `panic: close of closed channel` when a dropped client disconnects. Click the line that should be guarded.',
      code: `for {
	select {
	case c := <-h.register:
		h.clients[c] = true
	case c := <-h.unregister:
		delete(h.clients, c)
		close(c.send)
	case msg := <-h.broadcast:
		for c := range h.clients {
			select {
			case c.send <- msg:
			default:
				delete(h.clients, c)
				close(c.send)
			}
		}
	}
}`,
      bugLines: [7],
      explanation: "A dropped client's channel was already closed by the broadcast case. When its read loop later sends `unregister`, line 7 closes it again. Only close if the client is still in the map: `if h.clients[c] { delete(...); close(c.send) }`.",
    },
  ],
  exercises: [
    {
      id: 'l5-websocket-hub-ex1',
      title: 'Fix the hub that one slow client can freeze',
      kind: 'debug',
      difficulty: 'medium',
      prompt: md(
        "This hub works in a demo with fast clients. In production, a single client on a bad connection stops all broadcasts, and clients that leave are never told (their write loops wait forever).",
        "Fix `Run` so that:",
        "- a broadcast never blocks: a client whose `Send` buffer is full is removed and its `Send` channel closed;\n- `Unregister` removes the client and closes its `Send`, and unregistering an unknown or already-removed client does nothing;\n- shutdown (context cancelled) closes every remaining client's `Send` and returns (this part already works).",
        "The tests run in a `testing/synctest` bubble, so a hub that blocks forever fails immediately with a deadlock report instead of hanging.",
      ),
      starter: `package main

import (
	"context"
	"fmt"
)

type Client struct {
	Name string
	Send chan string
}

type Hub struct {
	Register   chan *Client
	Unregister chan *Client
	Broadcast  chan string
	clients    map[*Client]bool
}

func NewHub() *Hub {
	return &Hub{
		Register:   make(chan *Client),
		Unregister: make(chan *Client),
		Broadcast:  make(chan string),
		clients:    make(map[*Client]bool),
	}
}

// Run is the only goroutine that touches h.clients.
// BUG: one slow client freezes everyone, and leaving clients are never told.
func (h *Hub) Run(ctx context.Context) {
	for {
		select {
		case <-ctx.Done():
			for c := range h.clients {
				close(c.Send)
			}
			return
		case c := <-h.Register:
			h.clients[c] = true
		case c := <-h.Unregister:
			delete(h.clients, c)
		case msg := <-h.Broadcast:
			for c := range h.clients {
				c.Send <- msg
			}
		}
	}
}

func main() {
	ctx, cancel := context.WithCancel(context.Background())
	h := NewHub()
	go h.Run(ctx)
	c := &Client{Name: "ada", Send: make(chan string, 1)}
	h.Register <- c
	h.Broadcast <- "hello"
	fmt.Println(<-c.Send)
	cancel()
}`,
      solution: `package main

import (
	"context"
	"fmt"
)

type Client struct {
	Name string
	Send chan string
}

type Hub struct {
	Register   chan *Client
	Unregister chan *Client
	Broadcast  chan string
	clients    map[*Client]bool
}

func NewHub() *Hub {
	return &Hub{
		Register:   make(chan *Client),
		Unregister: make(chan *Client),
		Broadcast:  make(chan string),
		clients:    make(map[*Client]bool),
	}
}

// Run is the only goroutine that touches h.clients.
func (h *Hub) Run(ctx context.Context) {
	for {
		select {
		case <-ctx.Done():
			for c := range h.clients {
				close(c.Send)
			}
			return
		case c := <-h.Register:
			h.clients[c] = true
		case c := <-h.Unregister:
			if h.clients[c] {
				delete(h.clients, c)
				close(c.Send)
			}
		case msg := <-h.Broadcast:
			for c := range h.clients {
				select {
				case c.Send <- msg:
				default:
					delete(h.clients, c)
					close(c.Send)
				}
			}
		}
	}
}

func main() {
	ctx, cancel := context.WithCancel(context.Background())
	h := NewHub()
	go h.Run(ctx)
	c := &Client{Name: "ada", Send: make(chan string, 1)}
	h.Register <- c
	h.Broadcast <- "hello"
	fmt.Println(<-c.Send)
	cancel()
}`,
      hints: [
        "Replace `c.Send <- msg` with a `select` that has a `default` case.",
        "In the `default` case, `delete(h.clients, c)` and `close(c.Send)`; deleting during `range` over a map is allowed.",
        "In the unregister case, only delete and close when `h.clients[c]` is true; that also makes a second unregister harmless.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"context"
	"testing"
	"testing/synctest"
)

// Each test runs in a synctest bubble: if the hub blocks forever, the bubble
// deadlocks and the test fails immediately instead of hanging.

func startHub() (*Hub, func()) {
	ctx, cancel := context.WithCancel(context.Background())
	h := NewHub()
	done := make(chan struct{})
	go func() {
		h.Run(ctx)
		close(done)
	}()
	return h, func() {
		cancel()
		<-done
	}
}

func TestSlowClientIsDropped(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		h, stop := startHub()
		fast := &Client{Name: "fast", Send: make(chan string, 1)}
		slow := &Client{Name: "slow", Send: make(chan string, 1)} // never reads
		h.Register <- fast
		h.Register <- slow
		for _, m := range []string{"a", "b", "c"} {
			h.Broadcast <- m
			if got := <-fast.Send; got != m {
				t.Fatalf("fast client got %q, want %q", got, m)
			}
		}
		if m, ok := <-slow.Send; !ok || m != "a" {
			t.Fatalf("slow client: first message %q (open=%v), want \\"a\\"", m, ok)
		}
		if _, ok := <-slow.Send; ok {
			t.Fatal("slow client's channel should be closed once its buffer overflowed")
		}
		stop()
	})
}

func TestUnregisterClosesSend(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		h, stop := startHub()
		c := &Client{Name: "c", Send: make(chan string, 4)}
		h.Register <- c
		h.Unregister <- c
		if _, ok := <-c.Send; ok {
			t.Fatal("Unregister must close the client's Send channel")
		}
		h.Unregister <- c // unregistering twice must not panic
		stop()
	})
}

func TestShutdownClosesAll(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		h, stop := startHub()
		a := &Client{Name: "a", Send: make(chan string, 1)}
		b := &Client{Name: "b", Send: make(chan string, 1)}
		h.Register <- a
		h.Register <- b
		stop()
		for _, c := range []*Client{a, b} {
			if _, ok := <-c.Send; ok {
				t.Fatalf("client %s: Send still open after shutdown", c.Name)
			}
		}
	})
}` },
      expectedOutputDescription: 'All three tests pass: slow clients are dropped, unregister closes the channel once, shutdown closes all.',
    },
  ],
  summary: [
    'A hub goroutine owns the client set; joins, leaves and broadcasts arrive as channel messages.',
    'Each client gets a buffered send channel drained by its own write loop.',
    'Broadcast with non-blocking sends and drop clients whose buffers are full, so one slow consumer cannot stall the rest.',
    'Only the hub closes a client channel, once, guarded by a membership check.',
    'Across instances, bridge hubs with a pub/sub bus and let clients resync on reconnect.',
  ],
  furtherReading: [
    { title: 'Go blog: Share Memory By Communicating', url: 'https://go.dev/blog/codelab-share', kind: 'blog' },
    { title: 'Language spec: Select statements', url: 'https://go.dev/ref/spec#Select_statements', kind: 'spec' },
    { title: 'gorilla/websocket chat example (hub design)', url: 'https://github.com/gorilla/websocket/tree/main/examples/chat', kind: 'repo' },
    { title: 'coder/websocket chat example', url: 'https://github.com/coder/websocket/tree/master/internal/examples/chat', kind: 'repo' },
  ],
  thinking: {
    model:
      'The set of connected clients belongs to one goroutine, the hub. Everyone else sends it requests (join, leave, broadcast) as messages. Because only the hub touches the set, there is nothing to lock, and the hard part becomes keeping one slow client from slowing everyone else.',
    questions: [
      'Which goroutine owns the client set, and does anyone else touch it?',
      'What happens to a broadcast when one client\'s buffer is full?',
      'Who closes each client\'s channel, and can it happen twice?',
      'What happens on shutdown, and do all goroutines exit?',
      'With several server instances, how does a message reach clients on the others?',
    ],
    approach: [
      'Write the hub as one loop selecting on join, leave, broadcast and shutdown channels.',
      'Give each client a buffered send channel drained by its own writer goroutine.',
      'Broadcast with non-blocking sends and drop any client whose buffer is full.',
      'Close a client channel only in the hub, after checking it is still a member.',
      'For many instances, bridge hubs over pub/sub and let clients resync after reconnecting.',
    ],
    rulesOfThumb: [
      'One owner per piece of shared state removes whole classes of race bugs.',
      'Never let one consumer\'s speed set the pace for all; drop or disconnect slow ones.',
      'The closer of a channel is the one who owns it.',
    ],
    misconceptions: [
      {
        myth: 'A mutex around the client map is simpler and equally safe.',
        reality: 'It can be, but a blocking send while holding it lets one slow client freeze every broadcast; the hub makes that failure mode explicit.',
      },
    ],
    models: ['share-by-communicating', 'one-owner-per-resource', 'blast-radius'],
  },
}
