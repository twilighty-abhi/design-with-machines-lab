import type { Lesson } from '../../../../types/content.ts'

export const lesson: Lesson = {
	id: 'b1-web-http',
	moduleId: 'b1-m3-web',
	title: 'HTTP/1.1, HTTP/2 and HTTP/3',
	minutes: 16,
	glossary: ['sd-http2', 'sd-http3-quic', 'sd-head-of-line-blocking', 'sd-tcp', 'sd-tls', 'idempotent-method', 'sd-etag'],
	objectives: [
		'Read and write an HTTP/1.1 message by hand: request line, headers, body, framing',
		'Use methods and status codes by their defined semantics (safe, idempotent, cacheable)',
		'Explain persistent connections, head-of-line blocking, and how HTTP/2 multiplexing and HTTP/3 over QUIC address them',
		'Choose protocol versions at each hop of an architecture',
	],
	skills: ['networking', 'backend'],
	intro: `HTTP is the request/response protocol of the web and of most service-to-service APIs. Its **semantics** — methods, status codes, headers, caching rules — are defined once ([RFC 9110](https://www.rfc-editor.org/rfc/rfc9110)) and carried by three different **wire formats**:

- **HTTP/1.1** ([RFC 9112](https://www.rfc-editor.org/rfc/rfc9112)): human-readable text over TCP. One request at a time per connection; connections are reused (keep-alive).
- **HTTP/2** ([RFC 9113](https://www.rfc-editor.org/rfc/rfc9113)): the same messages as binary **frames**, with many concurrent **streams multiplexed** over one TCP connection and compressed headers.
- **HTTP/3** ([RFC 9114](https://www.rfc-editor.org/rfc/rfc9114)): HTTP/2's ideas mapped onto **QUIC**, a transport over UDP with independent streams and TLS 1.3 built in.

Because the semantics are shared, a Go handler doesn't care which version delivered the request: \`r.Method\`, \`r.URL\`, \`r.Header\` look the same. The versions differ in **performance under latency and loss** — which is exactly what system design cares about.`,
	analogy: `HTTP/1.1 is a **single-lane drive-through**: one order at a time per lane; to serve more cars at once you open more lanes (browsers open several connections). HTTP/2 is **one lane where many orders are interleaved** in small pieces — but if one car stalls (a lost TCP packet), every order behind it waits. HTTP/3 gives **each order its own lane** sharing the same entrance: a stall in one lane doesn't block the others.`,
	visual: {
		spec: { kind: 'net', props: { scenario: 'http-evolution' } },
		caption: `Load the same page over HTTP/1.1 (several connections, one request each at a time), HTTP/2 (one connection, interleaved streams) and HTTP/3 (QUIC streams over UDP), then add packet loss. A **model**: it shows the shape of the behavior (head-of-line blocking, handshake round trips), not measured timings.`,
	},
	moreVisuals: [
		{
			spec: { kind: 'http', props: { routes: ['GET /hello/{name}', 'POST /echo'], middleware: ['logging'] } },
			caption: `The server side in Go: a request arrives on a connection, \`net/http\` parses it into an \`*http.Request\`, the ServeMux matches method and path pattern, and the handler writes status, headers and body. Same routes as this lesson's example. Conceptual simulation.`,
		},
	],
	internals: `### An HTTP/1.1 message
${'```'}text
POST /orders HTTP/1.1            <- request line: method, target, version
Host: api.example.com            <- headers: name: value, CRLF-terminated
Content-Type: application/json
Content-Length: 18
                                 <- empty line ends the headers
{"sku":"A1","n":2}               <- body: exactly Content-Length bytes
${'```'}
The response starts with a **status line** (\`HTTP/1.1 201 Created\`), then headers and a body. Because TCP is a byte stream, HTTP/1.1 must **frame** the body: \`Content-Length\`, or \`Transfer-Encoding: chunked\` when the length isn't known in advance. \`Host\` is mandatory in HTTP/1.1 — it is how one IP serves many sites.

### Semantics (RFC 9110)
- **Safe** methods don't request state changes: GET, HEAD, OPTIONS. **Idempotent** methods can be repeated with the same effect: the safe ones plus PUT and DELETE. **POST is neither** — retrying a POST can create duplicates unless you add idempotency keys.
- Status classes: 1xx informational, 2xx success, 3xx redirection, 4xx client error (fix the request), 5xx server error (maybe retry).
- Caching is driven by headers: \`Cache-Control\`, \`ETag\` + \`If-None-Match\` → \`304 Not Modified\`.

### Connections and head-of-line blocking
HTTP/1.1 keeps connections open by default, but each connection carries **one outstanding request at a time** in practice (pipelining exists in the spec but is effectively unused because responses must come back in order). Browsers therefore open several connections per origin, each paying TCP and TLS handshakes.

**HTTP/2** splits messages into binary frames tagged with a stream ID and interleaves many streams on one connection; headers are compressed with HPACK. That removes HTTP-level head-of-line blocking — but all streams share one TCP byte stream, so **one lost packet stalls every stream** until it is retransmitted.

**HTTP/3** runs over **QUIC** ([RFC 9000](https://www.rfc-editor.org/rfc/rfc9000)): streams are independent at the transport layer, so loss on one stream doesn't block the others. QUIC integrates TLS 1.3, so a new connection needs one round trip before the request (instead of TCP's handshake **plus** TLS's), and it can migrate connections across network changes (Wi-Fi → cellular) using connection IDs. Clients usually discover HTTP/3 support from an \`Alt-Svc\` header or DNS HTTPS records and fall back to HTTP/2 when UDP is blocked.

### In Go
\`net/http\` speaks HTTP/1.1 and HTTP/2: over TLS, the client and server negotiate HTTP/2 automatically via ALPN. Since Go 1.24, \`Server.Protocols\` / \`Transport.Protocols\` configure which protocols are used, including unencrypted HTTP/2. The standard library does not include an HTTP/3 server or client; \`crypto/tls\` exposes the QUIC-TLS building blocks and third-party packages such as quic-go implement HTTP/3.`,
	architecture: {
		spec: {
			kind: 'arch',
			props: {
				title: 'Different HTTP versions on different hops',
				design: {
					nodes: [
						{ id: 'b', kind: 'client', label: 'Browser / mobile app', x: 90, y: 300 },
						{ id: 'edge', kind: 'cdn', label: 'CDN / edge proxy', x: 340, y: 300, config: { clientSide: 'HTTP/3 or HTTP/2 over TLS', originSide: 'HTTP/2 or HTTP/1.1, pooled' } },
						{ id: 'lb', kind: 'load-balancer', label: 'Regional L7 load balancer', x: 590, y: 300 },
						{ id: 'api', kind: 'go-service', label: 'Go API (net/http)', x: 840, y: 200, replicas: 3 },
						{ id: 'svc', kind: 'microservice', label: 'Internal service (gRPC = HTTP/2)', x: 840, y: 440 },
					],
					edges: [
						{ id: 'e1', from: 'b', to: 'edge', protocol: 'https', label: 'HTTP/3 (QUIC) or HTTP/2' },
						{ id: 'e2', from: 'edge', to: 'lb', protocol: 'https', label: 'long-lived pooled connections' },
						{ id: 'e3', from: 'lb', to: 'api', protocol: 'http', label: 'HTTP/1.1 keep-alive' },
						{ id: 'e4', from: 'api', to: 'svc', protocol: 'grpc' },
					],
					flows: [
						{
							id: 'f1',
							name: 'GET /hello/gopher',
							steps: [
								{ edge: 'e1', note: 'Last mile: high latency and loss — HTTP/3 helps most here.' },
								{ edge: 'e2', note: 'Edge to origin: few, warm, reused connections.' },
								{ edge: 'e3', note: 'Inside the data center: HTTP/1.1 keep-alive is often perfectly fine.' },
								{ edge: 'e4', note: 'Service-to-service RPC over HTTP/2 streams.' },
								{ edge: 'e4', reverse: true },
								{ edge: 'e3', reverse: true },
								{ edge: 'e2', reverse: true },
								{ edge: 'e1', reverse: true },
							],
						},
					],
				},
			},
		},
		caption: `Protocol choice is per hop. The newest protocol matters most on the lossy, high-latency last mile; inside a data center, warm HTTP/1.1 or HTTP/2 connections are usually enough.`,
	},
	tradeoffs: `| | HTTP/1.1 | HTTP/2 | HTTP/3 |
|---|---|---|---|
| Transport | TCP | TCP | QUIC over UDP |
| Concurrency per connection | 1 request at a time | Many multiplexed streams | Many independent streams |
| Head-of-line blocking | HTTP and TCP level | TCP level | Per stream only |
| New connection (with TLS 1.3) | TCP 1 RTT + TLS 1 RTT | Same as 1.1 | 1 RTT combined |
| Debuggability | Plain text, \`curl -v\`, \`nc\` | Binary, needs tools | Binary, encrypted transport, UDP |
| Middlebox support | Universal | Universal over TLS | UDP sometimes blocked → fallback |

- **HTTP/1.1** remains a great choice for simple internal hops and debugging; its weakness is many parallel requests over high-latency links.
- **HTTP/2** suits browsers loading many resources and RPC (gRPC requires it). On lossy links, one TCP connection can do worse than several HTTP/1.1 connections.
- **HTTP/3** shines on mobile and lossy networks and for connection setup latency; it costs more CPU (user-space transport, per-packet encryption) and needs UDP to pass firewalls. Terminating it at a CDN or edge proxy is the common approach.`,
	example: {
		code: `package main

import (
	"bufio"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"net/textproto"
	"strconv"
)

func main() {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /hello/{name}", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/plain")
		fmt.Fprintf(w, "hello, %s (via %s)", r.PathValue("name"), r.Proto)
	})
	mux.HandleFunc("POST /echo", func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		w.WriteHeader(http.StatusCreated)
		w.Write(body)
	})
	srv := httptest.NewServer(mux) // a real net/http server on 127.0.0.1
	defer srv.Close()

	// HTTP/1.1 is text over one TCP connection. Speak it by hand.
	conn, err := net.Dial("tcp", srv.Listener.Addr().String())
	if err != nil {
		fmt.Println(err)
		return
	}
	defer conn.Close()
	br := bufio.NewReader(conn)

	// Request 1: write the request line, headers, blank line.
	fmt.Fprint(conn, "GET /hello/gopher HTTP/1.1\\r\\nHost: example.test\\r\\n\\r\\n")

	// Parse the response by hand: status line, headers, then exactly Content-Length bytes.
	tp := textproto.NewReader(br)
	status, _ := tp.ReadLine()
	hdr, _ := tp.ReadMIMEHeader()
	n, _ := strconv.Atoi(hdr.Get("Content-Length"))
	body := make([]byte, n)
	io.ReadFull(br, body)
	fmt.Println(status)
	fmt.Println("Content-Type:", hdr.Get("Content-Type"), "| Content-Length:", n)
	fmt.Printf("body: %q\\n", body)

	// Request 2, same connection (keep-alive): a POST with a body.
	fmt.Fprint(conn, "POST /echo HTTP/1.1\\r\\nHost: example.test\\r\\nContent-Length: 5\\r\\n\\r\\nping!")
	resp, err := http.ReadResponse(br, nil) // the library does the same parsing
	if err != nil {
		fmt.Println(err)
		return
	}
	b, _ := io.ReadAll(resp.Body)
	resp.Body.Close()
	fmt.Println(resp.Proto, resp.Status, "| body:", string(b))

	// Request 3: an unknown path, and ask the server to close afterwards.
	fmt.Fprint(conn, "GET /missing HTTP/1.1\\r\\nHost: example.test\\r\\nConnection: close\\r\\n\\r\\n")
	resp, err = http.ReadResponse(br, nil)
	if err != nil {
		fmt.Println(err)
		return
	}
	b, _ = io.ReadAll(resp.Body)
	resp.Body.Close()
	fmt.Printf("%s | close=%v | body: %q\\n", resp.Status, resp.Close, b)
}
`,
		runnable: true,
		expectedOutput: `HTTP/1.1 200 OK
Content-Type: text/plain | Content-Length: 28
body: "hello, gopher (via HTTP/1.1)"
HTTP/1.1 201 Created | body: ping!
404 Not Found | close=true | body: "404 page not found\\n"`,
	},
	walkthrough: [
		{ lines: [15, 26], text: 'A real `net/http` server on loopback (`httptest.NewServer`) with Go 1.22+ method-and-pattern routes. The handler prints `r.Proto` — the wire version that carried the request.' },
		{ lines: [28, 35], text: 'Instead of `http.Client`, open a raw TCP connection. Everything below is what a client library does for you.' },
		{ lines: [37, 38], text: 'An HTTP/1.1 request is text: request line, `Host` header, and an empty line (`\\r\\n\\r\\n`) ending the headers. A GET has no body.' },
		{ lines: [40, 49], text: 'Parse the response by hand with `net/textproto`: one status line, MIME-style headers up to the blank line, then **exactly `Content-Length` bytes** of body. That length is the framing; without it we wouldn\'t know where this response ends and the next begins.' },
		{ lines: [51, 60], text: 'A second request on the **same TCP connection** — keep-alive, no new handshake. This POST carries a 5-byte body announced by `Content-Length`. `http.ReadResponse` performs the same parsing as the manual code above.' },
		{ lines: [62, 71], text: 'An unknown path returns `404` from the ServeMux. `Connection: close` asks the server to close after this response, and `resp.Close` reports it.' },
	],
	failureExperiment: {
		instructions: `Break HTTP framing and semantics by hand (all on loopback, runs in the playground):

1. **Drop the Host header** from request 1. The Go server answers with the status line \`HTTP/1.1 400 Bad Request: missing required Host header\` and closes the connection: HTTP/1.1 requires \`Host\`.
2. **Lie about the length.** In request 2 send \`Content-Length: 10\` but only \`ping!\` (5 bytes). The server waits for 5 more bytes that never come; the client waits for a response. Add \`conn.SetReadDeadline(time.Now().Add(500 * time.Millisecond))\` before reading to see \`i/o timeout\` instead of a hang. Framing errors look like hangs, not errors.
3. **Send two requests before reading.** Write requests 1 and 2 back-to-back, then read two responses. They come back **in order** on the same connection: if request 1 were slow, response 2 would wait behind it — HTTP/1.1 head-of-line blocking. HTTP/2 avoids this by tagging frames with stream IDs.`,
	},
	production: `- **Set server timeouts**: \`ReadHeaderTimeout\` (Slowloris protection), \`ReadTimeout\`, \`WriteTimeout\`, \`IdleTimeout\`. The zero-value \`http.Server\` has none.
- **Reuse client connections**: share one \`http.Client\`/\`Transport\`, always read the body to EOF and close it so the connection returns to the pool, and size \`MaxIdleConnsPerHost\` (default 2) for busy upstreams.
- **Respect idempotency** when retrying: retry GET/PUT/DELETE safely; make POST retryable with an idempotency key.
- **Terminate HTTP/3 at the edge** (CDN, proxy) unless you have a specific reason to run QUIC in your service.
- **Limit request sizes** (\`http.MaxBytesReader\`) and header sizes (\`MaxHeaderBytes\`).
- **Observe per status class**: rates of 4xx vs 5xx, and latency percentiles per route.`,
	mistakes: [
		{
			title: 'Writing the status code after the body',
			wrong: `json.NewEncoder(w).Encode(u)
w.WriteHeader(http.StatusCreated) // too late: 200 was already sent`,
			right: `w.Header().Set("Content-Type", "application/json")
w.WriteHeader(http.StatusCreated)
json.NewEncoder(w).Encode(u)`,
			explanation: 'The first `Write` sends the status line and headers (implicitly `200 OK`). A later `WriteHeader` is ignored and logs `http: superfluous response.WriteHeader call`. Order: headers, status, body.',
		},
		{
			title: 'Not closing (and draining) response bodies',
			wrong: `resp, err := client.Get(url)
if err != nil { return err }
// forgot resp.Body.Close()`,
			right: `resp, err := client.Get(url)
if err != nil { return err }
defer resp.Body.Close()
_, err = io.Copy(io.Discard, resp.Body) // or decode it fully`,
			explanation: 'An unclosed body leaks the connection; an unread body prevents keep-alive reuse, so every request pays a new TCP (and TLS) handshake.',
		},
		{
			title: 'Using GET for actions with side effects',
			explanation: 'GET is defined as safe: caches, prefetchers, crawlers and retry logic assume repeating it changes nothing. `GET /delete?id=7` will eventually be triggered by something that isn\'t a user. Use POST/PUT/DELETE for changes.',
		},
	],
	bestPractices: [
		'Use methods and status codes by their RFC 9110 meaning; it is what proxies, caches and clients rely on.',
		'Share one `http.Client` per upstream; close and drain bodies; set timeouts on both client and server.',
		'Let `net/http` negotiate HTTP/2 over TLS; terminate HTTP/3 at the edge.',
		'Design retries around idempotency: safe methods freely, POST only with an idempotency key.',
		'Debug HTTP/1.1 with `curl -v` and read raw messages; it demystifies every higher layer.',
	],
	quiz: [
		{
			kind: 'mcq',
			prompt: 'An HTTP/2 connection carries 20 concurrent streams. One TCP packet carrying a frame for stream 7 is lost. What happens?',
			options: [
				'Only stream 7 waits for the retransmission',
				'All 20 streams wait, because TCP delivers bytes in order and the lost bytes block the ones after them',
				'The connection is closed and all requests fail',
				'Nothing — HTTP/2 uses UDP',
			],
			answer: 1,
			explanation: 'HTTP/2 multiplexes streams over one TCP byte stream, so a missing segment blocks delivery of everything after it — TCP head-of-line blocking. HTTP/3 over QUIC keeps streams independent so only stream 7 would wait.',
		},
		{
			kind: 'mcq',
			prompt: 'Per RFC 9110, which method is **not** idempotent?',
			options: ['GET', 'PUT', 'DELETE', 'POST'],
			answer: 3,
			explanation: 'GET, HEAD, OPTIONS, PUT and DELETE are idempotent: repeating them has the same intended effect. POST is not — a blind retry may create a second order. Idempotency keys make POST safe to retry.',
		},
		{
			kind: 'predict',
			prompt: 'Go canonicalizes header names. What does this print?',
			code: `package main

import (
	"fmt"
	"net/textproto"
)

func main() {
	for _, k := range []string{"content-type", "X-REQUEST-ID", "etag"} {
		fmt.Println(textproto.CanonicalMIMEHeaderKey(k))
	}
}
`,
			answer: `Content-Type
X-Request-Id
Etag`,
			explanation: '`textproto.CanonicalMIMEHeaderKey` uppercases the first letter and any letter after a hyphen, lowercasing the rest. HTTP header names are case-insensitive, so `http.Header.Get` canonicalizes for you. (HTTP/2 and HTTP/3 send names in lowercase on the wire.)',
		},
		{
			kind: 'findbug',
			prompt: 'Clients receive `200 OK` instead of `201 Created`. Click the line with the bug.',
			code: `package main

import (
	"encoding/json"
	"net/http"
)

func createUser(w http.ResponseWriter, r *http.Request) {
	var u struct{ Name string }
	if err := json.NewDecoder(r.Body).Decode(&u); err != nil {
		http.Error(w, "bad json", http.StatusBadRequest)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(u)
	w.WriteHeader(http.StatusCreated)
}
`,
			bugLines: [16],
			explanation: '`Encode` writes the body, which commits the status line as `200 OK`. The later `WriteHeader(201)` is a no-op (Go logs a "superfluous WriteHeader" warning). Call `WriteHeader` after setting headers and before writing the body.',
		},
	],
	exercises: [
		{
			id: 'b1-http-request-line',
			title: 'Parse an HTTP/1.1 request line',
			kind: 'complete',
			difficulty: 'easy',
			prompt: `Implement \`ParseRequestLine(line string) (method, target, version string, err error)\` for HTTP/1.x request lines such as \`GET /users/42?x=1 HTTP/1.1\`. Return \`ErrMalformed\` unless:

- the line has **exactly three parts separated by single spaces** (no leading, trailing or double spaces);
- the method is non-empty;
- the target is origin-form (starts with \`/\`), \`*\` (for \`OPTIONS *\`), or absolute-form (starts with \`http://\` or \`https://\`);
- the version is exactly \`HTTP/1.1\` or \`HTTP/1.0\` (case-sensitive — and HTTP/2 never uses a text request line).`,
			starter: `package main

import (
	"errors"
	"fmt"
	"strings"
)

var ErrMalformed = errors.New("malformed request line")

// ParseRequestLine parses an HTTP/1.x request line such as "GET /index.html HTTP/1.1".
func ParseRequestLine(line string) (method, target, version string, err error) {
	// TODO: exactly three parts separated by single spaces; validate target and version.
	parts := strings.Fields(line)
	if len(parts) < 3 {
		return "", "", "", ErrMalformed
	}
	return parts[0], parts[1], parts[2], nil
}

func main() {
	fmt.Println(ParseRequestLine("GET /users/42?fields=name HTTP/1.1"))
	fmt.Println(ParseRequestLine("GET /users/42"))
}
`,
			solution: `package main

import (
	"errors"
	"fmt"
	"strings"
)

var ErrMalformed = errors.New("malformed request line")

// ParseRequestLine parses an HTTP/1.x request line such as "GET /index.html HTTP/1.1".
func ParseRequestLine(line string) (method, target, version string, err error) {
	parts := strings.Split(line, " ")
	if len(parts) != 3 {
		return "", "", "", ErrMalformed
	}
	method, target, version = parts[0], parts[1], parts[2]
	if method == "" || strings.ContainsAny(method, "\\t\\r\\n") {
		return "", "", "", ErrMalformed
	}
	switch {
	case strings.HasPrefix(target, "/"), target == "*",
		strings.HasPrefix(target, "http://"), strings.HasPrefix(target, "https://"):
	default:
		return "", "", "", ErrMalformed
	}
	if version != "HTTP/1.1" && version != "HTTP/1.0" {
		return "", "", "", ErrMalformed
	}
	return method, target, version, nil
}

func main() {
	fmt.Println(ParseRequestLine("GET /users/42?fields=name HTTP/1.1"))
	fmt.Println(ParseRequestLine("GET /users/42"))
}
`,
			hints: [
				'`strings.Split(line, " ")` keeps empty strings for double spaces, which is what you want here; `strings.Fields` would hide them.',
				'Check `len(parts) == 3` first, then validate each part.',
				'A `switch` with several `strings.HasPrefix` cases keeps the target check readable.',
			],
			check: {
				type: 'test',
				testCode: `package main

import (
	"errors"
	"testing"
)

func TestParseRequestLine(t *testing.T) {
	ok := []struct{ line, m, tgt, v string }{
		{"GET / HTTP/1.1", "GET", "/", "HTTP/1.1"},
		{"GET /users/42?fields=name HTTP/1.1", "GET", "/users/42?fields=name", "HTTP/1.1"},
		{"POST /orders HTTP/1.0", "POST", "/orders", "HTTP/1.0"},
		{"OPTIONS * HTTP/1.1", "OPTIONS", "*", "HTTP/1.1"},
		{"GET http://example.com/x HTTP/1.1", "GET", "http://example.com/x", "HTTP/1.1"},
	}
	for _, c := range ok {
		m, tgt, v, err := ParseRequestLine(c.line)
		if err != nil || m != c.m || tgt != c.tgt || v != c.v {
			t.Errorf("ParseRequestLine(%q) = %q, %q, %q, %v; want %q, %q, %q, nil", c.line, m, tgt, v, err, c.m, c.tgt, c.v)
		}
	}
	bad := []string{
		"",
		"GET /",
		"GET / HTTP/1.1 extra",
		"GET  / HTTP/1.1", // two spaces
		"GET / HTTP/2.0",  // HTTP/2 is binary, never a text request line
		"GET / http/1.1",  // version is case-sensitive
		"GET users HTTP/1.1",
		" / HTTP/1.1",
	}
	for _, line := range bad {
		if _, _, _, err := ParseRequestLine(line); !errors.Is(err, ErrMalformed) {
			t.Errorf("ParseRequestLine(%q): err = %v, want ErrMalformed", line, err)
		}
	}
}
`,
			},
			expectedOutputDescription: 'Valid HTTP/1.x request lines split into method, target and version; anything malformed returns `ErrMalformed`.',
		},
	],
	realWorld: `- Cloudflare describes the motivations for HTTP/3 — avoiding TCP head-of-line blocking and combining transport and TLS handshakes — in [HTTP/3: the past, the present, and the future](https://blog.cloudflare.com/http3-the-past-present-and-future/).
- **gRPC** is built on HTTP/2: each RPC is a stream, which is why gRPC needs HTTP/2 end to end (or a proxy that speaks it).
- MDN's [Evolution of HTTP](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/Evolution_of_HTTP) traces the history from HTTP/0.9 to HTTP/3.
- Generic pattern: CDNs and edge proxies speak HTTP/3 and HTTP/2 to browsers and keep pools of warm connections to origins, so origin servers mostly see a modest number of long-lived connections.`,
	goConnection: {
		lessons: ['l3-http-protocol', 'l3-http-handlers', 'l3-http-server-config', 'l3-http-client-production', 'l3-routing-patterns'],
		note: `The Go track builds on exactly this: \`l3-http-protocol\` covers the message format from Go's side, \`l3-http-handlers\` and \`l3-routing-patterns\` the server API (ServeMux method/path patterns), and \`l3-http-server-config\` / \`l3-http-client-production\` the timeouts, connection pooling and body handling that this lesson's production notes call for.`,
	},
	summary: [
		'HTTP semantics (RFC 9110) are shared by three wire formats: HTTP/1.1 text, HTTP/2 binary frames, HTTP/3 over QUIC.',
		'HTTP/1.1 frames bodies with Content-Length or chunked encoding; Host is mandatory; connections are kept alive and reused.',
		'HTTP/2 multiplexes streams on one TCP connection but still suffers TCP head-of-line blocking on loss.',
		'HTTP/3 uses QUIC over UDP: independent streams and a combined 1-RTT transport+TLS handshake.',
		'Safe and idempotent methods determine what can be cached and retried; POST needs idempotency keys.',
	],
	furtherReading: [
		{ title: 'RFC 9110: HTTP Semantics', url: 'https://www.rfc-editor.org/rfc/rfc9110', kind: 'spec' },
		{ title: 'RFC 9113: HTTP/2', url: 'https://www.rfc-editor.org/rfc/rfc9113', kind: 'spec' },
		{ title: 'RFC 9114: HTTP/3', url: 'https://www.rfc-editor.org/rfc/rfc9114', kind: 'spec' },
		{ title: 'MDN: An overview of HTTP', url: 'https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/Overview', kind: 'official' },
		{ title: 'net/http package', url: 'https://pkg.go.dev/net/http', kind: 'package' },
	],
	thinking: {
		model: 'HTTP is one contract (methods, status codes, headers, caching rules) carried by three different trucks: HTTP/1.1 text, HTTP/2 binary streams over one TCP connection, and HTTP/3 streams over QUIC. Reason about meaning with the contract and about performance with the truck.',
		questions: [
			'Is this method safe and idempotent, so a cache, proxy or client may repeat it?',
			'How does the receiver know where the body ends (Content-Length, chunked, frame boundaries)?',
			'Which HTTP version runs on each hop, and who terminates it?',
			'What does the status code promise to intermediaries (cacheable, retryable, redirect)?',
			'Are connections reused, and are response bodies fully read and closed so they can be?',
		],
		approach: [
			'Start from semantics: pick the method and status code by what they promise (RFC 9110), not by habit.',
			'Decide caching and retry behaviour from those semantics, adding idempotency keys where POST must be retried.',
			'Choose the wire version per hop: HTTP/2 or HTTP/3 at the edge for many parallel requests, plain HTTP/1.1 or HTTP/2 inside the datacenter.',
			'Check connection handling in Go: one shared client, bodies drained and closed, timeouts set.',
			'Read a raw exchange (curl -v or httptrace) when behaviour surprises you.',
		],
		rulesOfThumb: [
			'GET must not change state; crawlers, prefetchers and retries will call it.',
			'In a Go handler, set headers, then `WriteHeader`, then the body; anything after the first body byte is too late.',
			'Always `defer resp.Body.Close()` and drain the body when you want the connection reused.',
			'HTTP/2 fixes head-of-line blocking between requests but not TCP loss; HTTP/3 helps most on lossy mobile links.',
		],
		misconceptions: [
			{ myth: 'HTTP/2 or HTTP/3 changes how an API should be designed.', reality: 'Methods, status codes and headers mean the same in every version; only framing, multiplexing and connection setup differ.' },
		],
		models: ['boundaries-and-contracts', 'assume-it-happens-twice', 'follow-one-request'],
	},
}
