import type { Lesson } from '../../../../types/content.ts'

export const lesson: Lesson = {
	id: 'b1-net-tcp-udp',
	moduleId: 'b1-m2-networking',
	title: 'TCP and UDP',
	minutes: 16,
	glossary: ['sd-tcp', 'sd-udp', 'sd-head-of-line-blocking', 'sd-http3-quic', 'sd-listen-backlog'],
	objectives: [
		'Walk through the TCP three-way handshake and teardown, and say what each costs in round trips',
		'Explain how TCP provides reliability (sequence numbers, ACKs, retransmission), flow control and congestion control',
		'Explain why TCP is a byte stream and how applications frame messages on top of it',
		'Decide when UDP (or QUIC over UDP) is the better transport',
	],
	skills: ['cs-foundations', 'networking'],
	intro: `IP delivers packets to a machine on a **best-effort** basis: packets can be dropped, duplicated, delayed or reordered. The two classic transport protocols on top of IP make opposite choices about what to do with that.

**TCP** ([RFC 9293](https://www.rfc-editor.org/rfc/rfc9293)) builds a **connection**: a reliable, ordered, flow- and congestion-controlled **byte stream** between two sockets. It costs a handshake before any data, per-connection state on both ends, and **head-of-line blocking**: one lost packet stalls everything behind it until it is retransmitted. HTTP/1.1, HTTP/2, TLS, PostgreSQL, Redis and gRPC all ride on TCP.

**UDP** ([RFC 768](https://www.rfc-editor.org/rfc/rfc768)) sends independent **datagrams** with just ports, a length and a checksum. No handshake, no retransmission, no ordering, no congestion control. Each send is one message — delivered whole or not at all. DNS queries, real-time voice and video, games, and **QUIC** (the transport under HTTP/3) use UDP and add exactly the guarantees they need themselves.`,
	analogy: `TCP is a **phone call**: you dial and wait for "hello?" before speaking (handshake), the line delivers your words in order, and if something garbles you say "sorry, say again?" (retransmission). UDP is **sending postcards**: no setup, each card stands alone, most arrive, some may arrive out of order or never — and nobody tells you which.`,
	visual: {
		spec: { kind: 'net', props: { scenario: 'tcp-handshake' } },
		caption: `Step through SYN → SYN-ACK → ACK, data with sequence numbers and ACKs, a lost segment and its retransmission, and the FIN teardown. A **model**: real sequence numbers start at a random value, and real stacks coalesce ACKs and use selective acknowledgments.`,
	},
	internals: `### Handshake and teardown
1. Client → **SYN** (initial sequence number x).
2. Server → **SYN-ACK** (its own sequence number y, acknowledging x+1).
3. Client → **ACK** (y+1) — and it may send data in the same flight.

So a new TCP connection costs **one round trip before the first request byte** can be sent. Closing uses **FIN** in each direction (a connection can be half-closed: "I'm done sending, still reading"). The side that closes first keeps the connection in **TIME_WAIT** for a while so stray late packets aren't mistaken for a new connection. TCP Fast Open (RFC 7413) can carry data in the SYN on repeat connections, but it is not widely relied on.

### Reliability
Every byte has a **sequence number**. The receiver **ACKs** the next byte it expects. If an ACK doesn't arrive within the retransmission timeout, or duplicate ACKs signal a gap, the sender **retransmits**. The receiver reorders segments and delivers a contiguous stream to the application. A 20-byte minimum header carries ports, sequence and ack numbers, flags, window and checksum.

### Flow control vs congestion control
- **Flow control** protects the **receiver**: each ACK advertises a receive **window** — how many more bytes the receiver can buffer. A slow reader makes a fast writer block.
- **Congestion control** protects the **network**: the sender keeps a congestion window that starts small (**slow start**), grows while ACKs flow, and shrinks on loss ([RFC 5681](https://www.rfc-editor.org/rfc/rfc5681)). Linux defaults to **CUBIC** ([RFC 9438](https://www.rfc-editor.org/rfc/rfc9438)); BBR is a common alternative. Consequence: a brand-new connection can't use the full bandwidth immediately — another reason to reuse connections.

### A byte stream, not messages
TCP preserves bytes and their order, **not write boundaries**. Two \`Write\` calls may arrive in one \`Read\`, and one \`Write\` may arrive split across several. Applications must **frame** messages: a delimiter (newline, as in Redis's protocol and HTTP/1.1 headers), a length prefix (as in HTTP/2 frames and PostgreSQL messages), or a self-delimiting encoding.

### Go specifics
Go's \`net\` package sets **TCP_NODELAY** by default (\`TCPConn.SetNoDelay\` documents the default as true), disabling Nagle's algorithm so small writes go out immediately; buffer writes yourself (\`bufio.Writer\`) if you produce many tiny ones. \`net.Dial\` returns after the handshake completes; \`Read\` blocks the goroutine (not a thread) until data arrives.

### UDP
8-byte header: source port, destination port, length, checksum. No state, so one server socket can talk to any number of peers with \`ReadFrom\`/\`WriteTo\`. Datagrams larger than the path MTU get IP-fragmented (or dropped), so protocols keep them small; DNS historically limited UDP responses to 512 bytes and falls back to TCP for larger answers.`,
	tradeoffs: `| | TCP | UDP |
|---|---|---|
| Setup | 1 RTT handshake | None |
| Delivery | Reliable, ordered | Best effort, unordered |
| Unit | Byte stream (you frame messages) | Datagram (boundaries preserved) |
| Congestion control | Built in | None — the application must behave |
| Loss impact | Head-of-line blocking: later data waits | Only the lost datagram is gone |
| State | Per connection in kernel | Stateless |

- Choose **TCP** for anything that must arrive completely and in order and where a retransmission delay is acceptable: APIs, databases, file transfer.
- Choose **UDP** when stale data is worse than lost data (live audio/video, game state — the next update supersedes the lost one), for tiny request/response exchanges where a handshake would double latency (DNS), or to build a custom transport.
- **QUIC** (RFC 9000) is the modern middle path: it runs over UDP but implements reliable, encrypted, multiplexed **streams** in user space, so a lost packet only blocks its own stream, and its handshake is combined with TLS 1.3. HTTP/3 uses it.
- Neither is "faster" in general: TCP over a clean network with a warm connection is excellent; UDP only wins when you exploit what it doesn't do.`,
	example: {
		code: `package main

import (
	"bufio"
	"errors"
	"fmt"
	"net"
	"strings"
	"syscall"
	"time"
)

// echoUpper serves each TCP connection: newline-framed messages in, uppercased out.
func echoUpper(ln net.Listener) {
	for {
		conn, err := ln.Accept()
		if err != nil {
			return
		}
		go func() {
			defer conn.Close()
			sc := bufio.NewScanner(conn) // TCP is a byte stream: we frame by newline
			for sc.Scan() {
				fmt.Fprintf(conn, "%s\\n", strings.ToUpper(sc.Text()))
			}
		}()
	}
}

func main() {
	// TCP: connection-oriented, reliable, ordered byte stream.
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		fmt.Println(err)
		return
	}
	defer ln.Close()
	go echoUpper(ln)

	conn, err := net.Dial("tcp", ln.Addr().String()) // the 3-way handshake happens here
	if err != nil {
		fmt.Println(err)
		return
	}
	fmt.Fprint(conn, "hello\\nwor")   // one message and a half...
	fmt.Fprint(conn, "ld\\n")         // ...the rest later: the stream has no message boundaries
	conn.(*net.TCPConn).CloseWrite() // send FIN: "I'm done sending"
	replies := bufio.NewScanner(conn)
	for replies.Scan() {
		fmt.Println("tcp reply:", replies.Text())
	}
	conn.Close()

	// UDP: connectionless datagrams; each Write is one message.
	pc, err := net.ListenPacket("udp", "127.0.0.1:0")
	if err != nil {
		fmt.Println(err)
		return
	}
	defer pc.Close()
	client, err := net.Dial("udp", pc.LocalAddr().String()) // no handshake: just sets the destination
	if err != nil {
		fmt.Println(err)
		return
	}
	for _, m := range []string{"one", "two", "three"} {
		client.Write([]byte(m))
	}
	pc.SetReadDeadline(time.Now().Add(2 * time.Second)) // UDP may lose packets: never wait forever
	buf := make([]byte, 1500)
	for range 3 {
		n, _, err := pc.ReadFrom(buf)
		if err != nil {
			fmt.Println("udp:", err)
			break
		}
		fmt.Printf("udp datagram: %q (%d bytes)\\n", buf[:n], n)
	}
	client.Close()

	// Nobody listening: TCP is refused at connect time; UDP "succeeds".
	tmp, _ := net.Listen("tcp", "127.0.0.1:0")
	addr := tmp.Addr().String()
	tmp.Close()
	_, err = net.Dial("tcp", addr)
	fmt.Println("tcp dial to closed port refused:", errors.Is(err, syscall.ECONNREFUSED))
	u, err := net.Dial("udp", addr)
	if err == nil {
		_, err = u.Write([]byte("anyone?"))
		u.Close()
	}
	fmt.Println("udp write to closed port, err:", err)
}
`,
		runnable: true,
		expectedOutput: `tcp reply: HELLO
tcp reply: WORLD
udp datagram: "one" (3 bytes)
udp datagram: "two" (3 bytes)
udp datagram: "three" (5 bytes)
tcp dial to closed port refused: true
udp write to closed port, err: <nil>`,
	},
	walkthrough: [
		{ lines: [13, 28], text: 'A TCP server: accept connections, one goroutine each. Because TCP is a byte stream, the server **frames** messages itself — here with `bufio.Scanner`, one message per line.' },
		{ lines: [30, 40], text: '`net.Dial("tcp", …)` returns only after the three-way handshake completes: one round trip before any request byte is sent (negligible on loopback, ~150 ms across an ocean).' },
		{ lines: [45, 46], text: 'Write "one and a half" messages, then the rest. The server still sees exactly `hello` and `world`: TCP delivers the bytes in order and the newline framing reassembles them. Write boundaries are not preserved — framing is the application\'s job.' },
		{ lines: [47, 52], text: '`CloseWrite` sends a FIN (half-close): "no more data from me". The server\'s scanner hits EOF, it closes its side, and our reading loop ends. Then both ends are closed.' },
		{ lines: [54, 68], text: 'UDP: `ListenPacket` opens a datagram socket. Dialing UDP sends **nothing** — it only records a default destination. Each `Write` is one datagram.' },
		{ lines: [69, 79], text: 'Each `ReadFrom` returns exactly one datagram, whole: boundaries are preserved. The read deadline matters: with UDP a lost datagram would otherwise block forever. (On loopback, loss and reordering practically never happen; on real networks they do.)' },
		{ lines: [81, 86], text: 'Dial TCP to a port with no listener: the kernel answers the SYN with a reset, so the error is `ECONNREFUSED` (checked with `errors.Is`, which unwraps `*net.OpError`).' },
		{ lines: [87, 92], text: 'UDP to the same closed port: the write **succeeds**. There is no handshake, so nothing tells the sender the message went nowhere (at best a later ICMP error surfaces on a subsequent read). Reliability is entirely your problem with UDP.' },
	],
	failureExperiment: {
		instructions: `Real failures, on loopback, in the playground:

1. **Forget the framing.** Replace the server's \`bufio.Scanner\` loop with a single \`conn.Read(buf)\` and echo whatever it returns. Locally, depending on timing, you may see \`HELLO\\nWOR\` as one reply — a "message" cut in half. Bugs like this pass on a laptop and fail under load or across a WAN, where segments split differently.
2. **Never answer.** Make the server \`Accept\` but never read or write. In the client, set \`conn.SetReadDeadline(time.Now().Add(200 * time.Millisecond))\` before reading. You get \`i/o timeout\` — the connection is up (the kernel completed the handshake) but the application is stuck. Without the deadline, the client would wait forever.
3. **Drop the UDP deadline** and send only 2 datagrams while reading 3. The program hangs until the sandbox kills it. On a real network one lost datagram does the same thing to a naive UDP client.

Why: TCP guarantees bytes, not messages and not progress; UDP guarantees almost nothing. Deadlines and framing are not optional.`,
	},
	production: `- **Reuse connections**: handshakes cost an RTT and new connections start in slow start. HTTP keep-alive, gRPC channels and DB pools exist for this.
- **Always set deadlines/timeouts** on network I/O (\`SetDeadline\`, \`http.Server\` timeouts, \`context\`). TCP keepalive detects dead peers only after a long time.
- **TIME_WAIT and ephemeral ports**: high rates of short-lived outbound connections can exhaust source ports. Pool connections.
- **Accept queue and backlog**: a server that can't \`Accept\` fast enough sees connection timeouts on clients even though the process is "up".
- **UDP services need their own congestion and abuse controls**: rate limiting, small responses (to avoid amplification attacks — a reason DNS servers rate-limit), and application-level retries with timeouts.
- **Retransmissions show up as tail latency**: a single lost packet costs at least one RTT, often much more after a timeout. Watch retransmission counters (\`ss -ti\`, \`netstat -s\`).`,
	mistakes: [
		{
			title: 'Assuming one Read returns one message',
			wrong: `n, _ := conn.Read(buf)
handle(buf[:n]) // may be half a message, or two`,
			right: `r := bufio.NewReader(conn)
line, err := r.ReadString('\\n') // newline framing
// or: io.ReadFull for a fixed-size length prefix, then the body`,
			explanation: 'TCP is a byte stream; `Read` returns whatever bytes are available. Use delimiters or length prefixes, and `io.ReadFull` to read exact sizes.',
		},
		{
			title: 'No deadline on a network read',
			wrong: `line, err := bufio.NewReader(conn).ReadString('\\n') // waits forever if the peer stalls`,
			right: `conn.SetReadDeadline(time.Now().Add(5 * time.Second))
line, err := bufio.NewReader(conn).ReadString('\\n')`,
			explanation: 'A peer that stops sending (bug, overload, or a dead host behind a NAT) leaves the goroutine blocked indefinitely, leaking memory and file descriptors. Set deadlines or use context-aware APIs.',
		},
		{
			title: 'Treating UDP as reliable',
			explanation: 'A successful `Write` on a UDP socket only means the datagram left your machine. If you need delivery, add acknowledgments, retries with timeouts and idempotency — or use TCP/QUIC, which already did that work.',
		},
	],
	bestPractices: [
		'Frame every TCP protocol explicitly (delimiter or length prefix) and cap message sizes.',
		'Set read/write deadlines on every connection; prefer context-aware APIs.',
		'Reuse connections (keep-alive, pools) to avoid handshakes and slow start.',
		'Use UDP only when you will handle loss, ordering and rate control yourself — or use QUIC.',
		'Check errors with `errors.Is(err, syscall.ECONNREFUSED)` / `os.ErrDeadlineExceeded` instead of matching strings.',
	],
	quiz: [
		{
			kind: 'mcq',
			prompt: 'A client opens a **new** TCP connection to a server 40 ms away (RTT). Ignoring TLS, about how long until the server receives the first request byte?',
			options: ['About 20 ms', 'About 60 ms (one RTT for the handshake, then half an RTT for the data)', 'About 120 ms', '0 ms — TCP sends data with the SYN'],
			answer: 1,
			explanation: 'SYN → SYN-ACK takes one RTT (40 ms); the client then sends the ACK together with the request, which arrives half an RTT later (~20 ms). Standard TCP does not carry data in the SYN (TCP Fast Open is an optional extension).',
		},
		{
			kind: 'mcq',
			prompt: 'Which mechanism stops a fast sender from overflowing a **slow receiver\'s** buffer?',
			options: ['Congestion control (slow start, cwnd)', 'Flow control (the advertised receive window)', 'The three-way handshake', 'TIME_WAIT'],
			answer: 1,
			explanation: 'Flow control is receiver-driven: every ACK advertises how much buffer space is left. Congestion control protects the network between them.',
		},
		{
			kind: 'mcq',
			prompt: 'Which workload is the best fit for UDP?',
			options: ['Uploading a database backup', 'A bank transfer API', 'Live voice chat, where a late audio packet is useless', 'Streaming a large log file to storage'],
			answer: 2,
			explanation: 'For live audio, retransmitting a lost packet arrives too late to play; it is better to skip it. The others need every byte, in order.',
		},
		{
			kind: 'predict',
			prompt: 'A length-prefixed frame for the message "hi". What does this print?',
			code: `package main

import (
	"encoding/binary"
	"fmt"
)

func main() {
	msg := []byte("hi")
	frame := binary.BigEndian.AppendUint32(nil, uint32(len(msg)))
	frame = append(frame, msg...)
	fmt.Println(frame, len(frame))
}
`,
			answer: '[0 0 0 2 104 105] 6',
			explanation: 'A 4-byte big-endian length (2) followed by the bytes of "hi" (104, 105). The receiver reads exactly 4 bytes, learns the length, then reads exactly that many — framing on top of a byte stream.',
		},
		{
			kind: 'findbug',
			prompt: 'This TCP server works in local tests but sometimes fails to parse large requests in production. Click the line with the root cause.',
			code: `func handle(conn net.Conn) {
	defer conn.Close()
	buf := make([]byte, 4096)
	n, err := conn.Read(buf)
	if err != nil {
		return
	}
	var req Request
	if err := json.Unmarshal(buf[:n], &req); err != nil {
		log.Println("bad request:", err)
		return
	}
	process(req)
}
`,
			bugLines: [4],
			explanation: 'A single `conn.Read` returns whatever bytes have arrived — possibly part of the JSON document. The protocol needs framing (e.g. a length prefix read with `io.ReadFull`, or newline-delimited JSON read with `bufio`), and a size limit.',
		},
	],
	exercises: [
		{
			id: 'b1-tcp-framing',
			title: 'Length-prefixed framing',
			kind: 'complete',
			difficulty: 'medium',
			prompt: `TCP gives you a byte stream; you need messages. Implement a length-prefixed framing protocol:

- \`WriteFrame(w io.Writer, payload []byte) error\`: write a **4-byte big-endian length**, then the payload. Return \`ErrFrameTooLarge\` if the payload exceeds \`MaxFrame\`.
- \`ReadFrame(r io.Reader) ([]byte, error)\`: read exactly one frame. Return \`io.EOF\` if the stream ends cleanly before a new frame, \`io.ErrUnexpectedEOF\` if it ends mid-frame, and \`ErrFrameTooLarge\` if the header claims more than \`MaxFrame\` (without allocating that much).

The tests also run your code over a real TCP connection on loopback where the sender dribbles 3 bytes at a time.`,
			starter: `package main

import (
	"bytes"
	"errors"
	"fmt"
	"io"
)

const MaxFrame = 1 << 20 // refuse frames larger than 1 MiB

var ErrFrameTooLarge = errors.New("frame too large")

// WriteFrame writes a 4-byte big-endian length followed by payload.
func WriteFrame(w io.Writer, payload []byte) error {
	// TODO: reject payloads over MaxFrame, write the header, then the payload.
	_, err := w.Write(payload)
	return err
}

// ReadFrame reads one frame written by WriteFrame.
func ReadFrame(r io.Reader) ([]byte, error) {
	// TODO: read exactly 4 header bytes, check the size, read exactly n bytes.
	buf := make([]byte, 1024)
	n, err := r.Read(buf)
	return buf[:n], err
}

func main() {
	var stream bytes.Buffer // stands in for a TCP connection
	WriteFrame(&stream, []byte("hello"))
	WriteFrame(&stream, []byte("world!"))
	for {
		msg, err := ReadFrame(&stream)
		if err != nil {
			fmt.Println("end:", err)
			return
		}
		fmt.Printf("%q\\n", msg)
	}
}
`,
			solution: `package main

import (
	"bytes"
	"encoding/binary"
	"errors"
	"fmt"
	"io"
)

const MaxFrame = 1 << 20 // refuse frames larger than 1 MiB

var ErrFrameTooLarge = errors.New("frame too large")

// WriteFrame writes a 4-byte big-endian length followed by payload.
func WriteFrame(w io.Writer, payload []byte) error {
	if len(payload) > MaxFrame {
		return ErrFrameTooLarge
	}
	var hdr [4]byte
	binary.BigEndian.PutUint32(hdr[:], uint32(len(payload)))
	if _, err := w.Write(hdr[:]); err != nil {
		return err
	}
	_, err := w.Write(payload)
	return err
}

// ReadFrame reads one frame written by WriteFrame.
func ReadFrame(r io.Reader) ([]byte, error) {
	var hdr [4]byte
	if _, err := io.ReadFull(r, hdr[:]); err != nil {
		return nil, err // io.EOF on a clean end of stream
	}
	n := binary.BigEndian.Uint32(hdr[:])
	if n > MaxFrame {
		return nil, ErrFrameTooLarge
	}
	buf := make([]byte, n)
	if _, err := io.ReadFull(r, buf); err != nil {
		if err == io.EOF {
			err = io.ErrUnexpectedEOF
		}
		return nil, err
	}
	return buf, nil
}

func main() {
	var stream bytes.Buffer // stands in for a TCP connection
	WriteFrame(&stream, []byte("hello"))
	WriteFrame(&stream, []byte("world!"))
	for {
		msg, err := ReadFrame(&stream)
		if err != nil {
			fmt.Println("end:", err)
			return
		}
		fmt.Printf("%q\\n", msg)
	}
}
`,
			hints: [
				'`binary.BigEndian.PutUint32(hdr[:], uint32(len(payload)))` builds the header; `binary.BigEndian.Uint32(hdr[:])` decodes it.',
				'`io.ReadFull(r, buf)` keeps reading until `buf` is full. It returns `io.EOF` if nothing was read and `io.ErrUnexpectedEOF` if only part was.',
				'Check the decoded length against `MaxFrame` **before** `make([]byte, n)`. For the payload read, turn a bare `io.EOF` into `io.ErrUnexpectedEOF` (a frame with a header but no body is truncated).',
			],
			check: {
				type: 'test',
				testCode: `package main

import (
	"bytes"
	"errors"
	"io"
	"net"
	"testing"
)

func TestRoundTrip(t *testing.T) {
	var buf bytes.Buffer
	msgs := [][]byte{[]byte("hello"), {}, []byte("a longer message\\nwith a newline")}
	for _, m := range msgs {
		if err := WriteFrame(&buf, m); err != nil {
			t.Fatalf("WriteFrame: %v", err)
		}
	}
	if got := buf.Bytes()[:4]; !bytes.Equal(got, []byte{0, 0, 0, 5}) {
		t.Fatalf("header for \\"hello\\" = %v, want [0 0 0 5] (4-byte big-endian length)", got)
	}
	for i, want := range msgs {
		got, err := ReadFrame(&buf)
		if err != nil || !bytes.Equal(got, want) {
			t.Fatalf("frame %d = %q, %v; want %q, nil", i, got, err, want)
		}
	}
	if _, err := ReadFrame(&buf); err != io.EOF {
		t.Fatalf("after last frame: err = %v, want io.EOF", err)
	}
}

func TestTruncated(t *testing.T) {
	r := bytes.NewReader([]byte{0, 0, 0, 10, 'a', 'b'})
	if _, err := ReadFrame(r); !errors.Is(err, io.ErrUnexpectedEOF) {
		t.Fatalf("truncated payload: err = %v, want io.ErrUnexpectedEOF", err)
	}
}

func TestTooLarge(t *testing.T) {
	r := bytes.NewReader([]byte{0x40, 0, 0, 0}) // claims 1 GiB
	if _, err := ReadFrame(r); !errors.Is(err, ErrFrameTooLarge) {
		t.Fatalf("huge length: err = %v, want ErrFrameTooLarge", err)
	}
	if err := WriteFrame(io.Discard, make([]byte, MaxFrame+1)); !errors.Is(err, ErrFrameTooLarge) {
		t.Fatalf("WriteFrame over MaxFrame: err = %v, want ErrFrameTooLarge", err)
	}
}

// Over a real TCP connection on loopback, writes in odd-sized pieces.
func TestOverTCP(t *testing.T) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer ln.Close()
	go func() {
		c, err := ln.Accept()
		if err != nil {
			return
		}
		defer c.Close()
		var buf bytes.Buffer
		WriteFrame(&buf, []byte("over"))
		WriteFrame(&buf, []byte("tcp"))
		b := buf.Bytes()
		for i := 0; i < len(b); i += 3 { // dribble 3 bytes at a time
			c.Write(b[i:min(i+3, len(b))])
		}
	}()
	c, err := net.Dial("tcp", ln.Addr().String())
	if err != nil {
		t.Fatal(err)
	}
	defer c.Close()
	for _, want := range []string{"over", "tcp"} {
		got, err := ReadFrame(c)
		if err != nil || string(got) != want {
			t.Fatalf("ReadFrame over TCP = %q, %v; want %q", got, err, want)
		}
	}
}
`,
			},
			expectedOutputDescription: 'Frames round-trip exactly (including empty ones), truncation and oversize headers are reported, and reading works over a real TCP connection that delivers bytes in small pieces.',
		},
	],
	realWorld: `- **HTTP/3** runs over QUIC, a UDP-based transport, specifically to avoid TCP's head-of-line blocking and to combine the transport and TLS handshakes ([RFC 9000](https://www.rfc-editor.org/rfc/rfc9000), [RFC 9114](https://www.rfc-editor.org/rfc/rfc9114); see Cloudflare's [HTTP/3: the past, the present, and the future](https://blog.cloudflare.com/http3-the-past-present-and-future/)).
- **DNS** uses UDP for ordinary queries and TCP when responses are too large or for zone transfers ([RFC 1035](https://www.rfc-editor.org/rfc/rfc1035)).
- **PostgreSQL's wire protocol** frames every message with a type byte and a 4-byte length — the same length-prefix idea as this lesson's exercise. HTTP/2 frames carry a length field too ([RFC 9113](https://www.rfc-editor.org/rfc/rfc9113)).
- Generic pattern: real-time games send frequent state snapshots over UDP and simply ignore stale ones, using reliable channels only for events that must arrive.`,
	goConnection: {
		lessons: ['l3-io-readers-writers', 'l3-io-bufio', 'l4-goroutines-intro', 'l4-timeouts', 'l2-errors-is-as'],
		note: `\`net.Conn\` is an \`io.Reader\` and \`io.Writer\`, so every Go I/O tool applies: \`bufio\` for buffering and line framing, \`io.ReadFull\` for exact-size reads, \`encoding/binary\` for headers. One goroutine per connection is the standard server shape, deadlines and contexts bound every wait, and \`errors.Is\` classifies network errors.`,
	},
	summary: [
		'TCP: connection (1-RTT handshake), reliable ordered byte stream, flow control (receiver) and congestion control (network).',
		'TCP preserves bytes, not message boundaries — frame messages with delimiters or length prefixes.',
		'UDP: independent datagrams, no handshake, no reliability, boundaries preserved.',
		'Loss in TCP causes head-of-line blocking; QUIC (HTTP/3) runs reliable streams over UDP to avoid it.',
		'Always set deadlines; reuse connections to skip handshakes and slow start.',
	],
	furtherReading: [
		{ title: 'RFC 9293: Transmission Control Protocol (TCP)', url: 'https://www.rfc-editor.org/rfc/rfc9293', kind: 'spec' },
		{ title: 'RFC 768: User Datagram Protocol', url: 'https://www.rfc-editor.org/rfc/rfc768', kind: 'spec' },
		{ title: 'RFC 9000: QUIC', url: 'https://www.rfc-editor.org/rfc/rfc9000', kind: 'spec' },
		{ title: 'net package (Dial, Listen, TCPConn, UDPConn)', url: 'https://pkg.go.dev/net', kind: 'package' },
		{ title: 'tcp(7) — Linux TCP implementation', url: 'https://man7.org/linux/man-pages/man7/tcp.7.html', kind: 'official' },
	],
	thinking: {
		model: 'TCP is a pipe of bytes, not a box of messages: what goes in comes out in order and complete, but in chunks of any size. UDP is a stack of postcards: each arrives whole or not at all, in any order. Every protocol choice is about which of those two promises your data needs.',
		questions: [
			'Does the data need every byte in order, or is fresh data better than late data?',
			'How does the receiver know where one message ends and the next begins?',
			'What deadline protects every read and write on this connection?',
			'How many new connections (handshakes, slow start) does each request pay for, and can they be reused?',
			'What happens to everything behind a lost packet: does it wait (head-of-line blocking)?',
		],
		approach: [
			'Decide the delivery promise: reliable and ordered (TCP or QUIC) or best-effort and latest-wins (UDP).',
			'Define framing on top of the byte stream: a length prefix or a delimiter, and a maximum message size.',
			'Count round trips for a cold request (handshake, TLS, request) and decide where connection reuse removes them.',
			'Set read and write deadlines, and decide how the code reacts to a timeout versus a reset.',
			'Test with packet loss and slow links, not only on localhost.',
		],
		rulesOfThumb: [
			'Read in a loop until you have a full frame; `io.ReadFull` with a length prefix is the standard Go answer.',
			'Reuse connections; a fresh TCP plus TLS connection costs about two round trips before the first byte of data.',
			'Use UDP only when you would rather drop data than wait for it, or when you are building on QUIC.',
			'Every network read needs a deadline or a context; the default is to wait forever.',
		],
		misconceptions: [
			{ myth: 'One `Write` on the sender becomes one `Read` on the receiver.', reality: 'TCP may split or merge writes. One read can return half a message or three messages; only your framing restores boundaries.' },
			{ myth: 'TCP guarantees the other side received and processed my data.', reality: 'An ACK means the peer kernel has the bytes, not that the application read or acted on them. Application-level acknowledgements are still needed.' },
		],
		models: ['run-it-in-your-head', 'what-if-it-fails', 'name-the-tradeoff'],
	},
}
