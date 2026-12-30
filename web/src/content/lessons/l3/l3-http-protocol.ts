import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l3b.ts'

export const lesson: Lesson = {
  id: 'l3-http-protocol',
  moduleId: 'l3-m09-http-fundamentals',
  title: 'HTTP for Go programmers',
  minutes: 14,
  objectives: [
    'Read an HTTP/1.1 request and response on the wire: start line, headers, blank line, body',
    'Map each part onto http.Request, http.Response, http.Header and io.ReadCloser bodies',
    'Choose methods and status codes by their semantics (safe, idempotent, 2xx/3xx/4xx/5xx)',
    'Explain header canonicalization and why bodies are streams you read once',
  ],
  skills: ['networking', 'backend'],
  intro: md(
    "HTTP is a text protocol for request/response exchanges. A client sends a **method**, a **target** (path and query), **headers** and an optional **body**; the server answers with a **status code**, headers and an optional body. Everything else, such as REST, JSON APIs and webhooks, is a convention layered on that shape.",
    "Go's `net/http` models the protocol with a handful of types: `*http.Request`, `*http.Response`, `http.Header` (a `map[string][]string`) and bodies typed as `io.ReadCloser`. Learn how the wire format maps onto these types and the rest of the package reads naturally. Clients build a `Request` and get a `Response`; servers receive a `Request` and write through an `http.ResponseWriter`.",
    "This lesson is about the protocol itself. The next modules build clients, servers, routing and middleware on top of it.",
  ),
  analogy: md(
    "An HTTP message is a parcel. The start line is the address label (\"POST to /items\"), the headers are the customs form (what's inside, how big, who sent it), and the body is the contents. The courier, which is TCP, does not care what is inside. The status code on the reply is the delivery receipt: 2xx delivered, 3xx \"moved, try this address\", 4xx \"your parcel was wrong\", 5xx \"our depot failed\".",
  ),
  visual: {
    spec: {
      kind: 'http',
      props: { routes: ['GET /items/{id}', 'POST /items'] },
    },
    caption: md(
      "Send `GET /items/42` and `POST /items` with a JSON body through a Go server and watch each step: the connection, the per-connection goroutine, the router choosing a handler, and the status, headers and body coming back. Then try `DELETE /items/42` (405 with an `Allow` header) and `GET /nope` (404). The flow is a conceptual model; the routing decisions and status codes match the real `ServeMux`.",
    ),
  },
  internals: md(
    "### The wire format (HTTP/1.1)",
    fence(`POST /items?draft=1 HTTP/1.1          ← request line: method, target, version
Host: api.example.com                  ← headers: Name: value, one per line
Content-Type: application/json
Content-Length: 16
                                       ← empty line ends the headers
{"name":"lamp"}                        ← body: exactly Content-Length bytes

HTTP/1.1 201 Created                   ← status line
Location: /items/42
Content-Type: application/json

{"id":42,"name":"lamp"}`, 'text'),
    "Lines end in CRLF (`\\r\\n`). The body length comes from `Content-Length` or from chunked `Transfer-Encoding`. HTTP/2 and HTTP/3 carry the same **semantics** (methods, status codes, headers, bodies) in binary frames, so your Go code does not change. `net/http` negotiates HTTP/2 automatically over TLS.",
    "### Methods and their guarantees (RFC 9110)",
    "- **Safe** methods (`GET`, `HEAD`, `OPTIONS`) must not change server state. Crawlers and prefetchers rely on this.\n- **Idempotent** methods (`GET`, `HEAD`, `PUT`, `DELETE`, `OPTIONS`) have the same effect whether sent once or many times, so a client may retry them after a network failure. `POST` and `PATCH` are not idempotent: retrying a `POST /payments` might charge twice.\n- `HEAD` is `GET` without the response body.",
    "### Status codes",
    "The first digit is the class: **2xx** success (`200 OK`, `201 Created`, `204 No Content`), **3xx** redirection (`301`, `304 Not Modified`, `307`), **4xx** client error (`400`, `401`, `403`, `404`, `405 Method Not Allowed`, `409`, `429`), **5xx** server error (`500`, `502`, `503`). `net/http` has a constant for each (`http.StatusCreated`) and `http.StatusText(code)` for the reason phrase.",
    "### How net/http represents it",
    "- `http.Header` is `map[string][]string` keyed by the **canonical** form of the name: `content-type` becomes `Content-Type`. `Get`, `Set`, `Add`, `Values` and `Del` canonicalize for you; indexing the map directly does not.\n- `Request.Body` and `Response.Body` are `io.ReadCloser`s. They stream from the connection: you can read them **once**, and someone must `Close` them. For server requests the server closes `Request.Body`; for client responses **you** close `Response.Body`.\n- `Request.URL` is a parsed `*url.URL`, so use `r.URL.Path` and `r.URL.Query()`. `Request.Host` holds the `Host` header separately.",
    "### Spec vs implementation",
    "The method and status semantics are defined by the HTTP RFCs (RFC 9110 for semantics, RFC 9112 for HTTP/1.1 framing). `net/http` defaults, such as sniffing a `Content-Type` when you don't set one or the 1 MB `DefaultMaxHeaderBytes`, are package behavior documented on pkg.go.dev, not protocol rules.",
  ),
  deepDive: md(
    "### Bodies are streams, not strings",
    "A 2 GB upload is not loaded into memory before your handler runs. `r.Body` reads straight from the socket as you consume it. That is why you can wrap it with `http.MaxBytesReader` to cap the size, decode JSON from it incrementally, or copy it to a file with `io.Copy`. It's also why you can't read it twice: if you need the bytes again, read them once into a `[]byte`.",
    "### Connection reuse",
    "HTTP/1.1 keeps connections open (keep-alive) so many requests share one TCP connection. A client can only reuse a connection after the previous response body has been fully read and closed. Since Go 1.27, closing an HTTP/1 `Response.Body` automatically drains a limited amount of unread content to make reuse more likely, but you still must close it.",
    "### HTTP/1.1 vs HTTP/2",
    "HTTP/2 multiplexes many concurrent requests over one connection as binary frames and compresses headers (HPACK). In Go, a server started with `ListenAndServeTLS` and the default `http.Transport` both speak HTTP/2 when the peer supports it. Handlers see the same `*http.Request`; `r.Proto` tells you which version was used.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"bufio"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
)

const raw = "POST /items?draft=1 HTTP/1.1\\r\\n" +
	"Host: api.example.com\\r\\n" +
	"Content-Type: application/json\\r\\n" +
	"Content-Length: 16\\r\\n" +
	"\\r\\n" +
	\`{"name":"lamp"}\` + "\\n"

func main() {
	req, err := http.ReadRequest(bufio.NewReader(strings.NewReader(raw)))
	if err != nil {
		fmt.Println("parse:", err)
		return
	}
	fmt.Println(req.Method, req.URL.Path, req.URL.Query().Get("draft"))
	fmt.Println(req.Proto, req.Host)
	fmt.Println(req.Header.Get("content-type"), req.ContentLength)
	body, _ := io.ReadAll(req.Body)
	fmt.Printf("body: %s", body)

	rec := httptest.NewRecorder()
	rec.Header().Set("Content-Type", "application/json")
	rec.Header().Set("Location", "/items/42")
	rec.WriteHeader(http.StatusCreated)
	fmt.Fprintln(rec, \`{"id":42,"name":"lamp"}\`)

	resp := rec.Result()
	fmt.Println(resp.Status)
	fmt.Println(resp.Header.Get("Location"))
	out, _ := io.ReadAll(resp.Body)
	fmt.Print(string(out))
}`,
    expectedOutput: `POST /items 1
HTTP/1.1 api.example.com
application/json 16
body: {"name":"lamp"}
201 Created
/items/42
{"id":42,"name":"lamp"}`,
  },
  walkthrough: [
    { lines: [12, 17], text: "A real HTTP/1.1 request as bytes: request line, three headers, an empty line, then a 16-byte body. Note the `\\r\\n` line endings." },
    { lines: [19, 24], text: "`http.ReadRequest` is the parser the server uses on every connection. Here it reads from a `strings.Reader` instead of a socket, so no network is needed." },
    { lines: [25, 27], text: "The start line becomes `Method`, `URL` (parsed, with the query string available via `Query()`) and `Proto`. The `Host` header moves to `req.Host`. Header lookup is case-insensitive because `Get` canonicalizes `content-type` to `Content-Type`." },
    { lines: [28, 29], text: "The body is an `io.ReadCloser`. `io.ReadAll` drains it; a second read would return nothing." },
    { lines: [31, 35], text: "`httptest.NewRecorder` is an in-memory `http.ResponseWriter`. A server sets headers first, then the status with `WriteHeader`, then writes the body. This order matters, as the handlers lesson shows." },
    { lines: [37, 41], text: "`Result()` turns the recording into an `*http.Response`, exactly what a client would receive: `Status` is `\"201 Created\"`, headers and a body stream." },
  ],
  mistakes: [
    {
      title: 'Indexing http.Header with a non-canonical name',
      wrong: `ct := r.Header["content-type"] // always nil`,
      right: `ct := r.Header.Get("Content-Type") // case-insensitive`,
      explanation: "Headers are stored under their canonical key (`Content-Type`, `X-Request-Id`). Direct map indexing skips canonicalization, so lower-case keys find nothing. Use `Get`, `Values`, `Set`, `Add` and `Del`.",
    },
    {
      title: 'Using GET for actions that change state',
      wrong: `GET /orders/42/cancel`,
      right: `POST /orders/42/cancel   (or DELETE /orders/42)`,
      explanation: "`GET` is defined as safe. Link prefetchers, crawlers and caches will happily issue it, and clients may retry it. State changes belong in `POST`, `PUT`, `PATCH` or `DELETE`.",
    },
    {
      title: 'Returning 200 with an error message in the body',
      wrong: `w.Write([]byte(\`{"error":"not found"}\`)) // status defaults to 200`,
      right: `http.Error(w, "item not found", http.StatusNotFound)`,
      explanation: "Clients, proxies, monitoring and retry logic all key off the status code. A 200 that means failure breaks every one of them. Use 4xx for caller mistakes and 5xx for server failures.",
    },
    {
      title: 'Reading a body twice',
      wrong: `json.NewDecoder(r.Body).Decode(&a)
json.NewDecoder(r.Body).Decode(&b) // EOF`,
      right: `data, err := io.ReadAll(r.Body)
// decode data as many times as needed`,
      explanation: "A body is a one-shot stream from the connection. If two consumers need it, read it once into a `[]byte` (with a size limit) and share the bytes.",
    },
  ],
  bestPractices: [
    "Pick methods by semantics: `GET` to read, `POST` to create, `PUT` to replace, `PATCH` to modify, `DELETE` to remove. Only retry idempotent ones automatically.",
    "Return precise status codes (`201` + `Location` on create, `204` for empty success, `404`, `409`, `422`/`400` for bad input) and use the `http.Status*` constants instead of bare numbers.",
    "Access headers through `Header.Get`/`Set`/`Add`, never by indexing the map with a hand-typed key.",
    "Treat bodies as streams: limit their size, read them once, and close client response bodies.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'Header names are canonicalized. What does this print?',
      code: `package main

import (
	"fmt"
	"net/http"
)

func main() {
	h := http.Header{}
	h.Add("x-request-id", "a")
	h.Add("X-REQUEST-ID", "b")
	h.Set("content-type", "text/plain")
	fmt.Println(len(h), h.Values("X-Request-Id"))
	fmt.Println(h["x-request-id"] == nil, h.Get("Content-Type"))
	fmt.Println(http.StatusText(http.StatusTeapot), http.StatusNoContent)
}`,
      answer: `2 [a b]
true text/plain
I'm a teapot 204`,
      explanation: "Both `Add` calls canonicalize to `X-Request-Id`, so there are two keys in total and that key holds two values. Direct indexing with a lower-case key finds nothing. `StatusTeapot` (418) really exists, and `StatusNoContent` is the untyped constant 204.",
    },
    {
      kind: 'mcq',
      prompt: 'A client times out waiting for a response. Which request is it always safe to retry automatically?',
      options: ['POST /payments', 'PATCH /users/7', 'PUT /users/7 with the full new representation', 'Any request, as long as it carries a JSON body'],
      answer: 2,
      explanation: "`PUT` is idempotent: replacing a resource with the same representation twice has the same effect as once. `POST` and `PATCH` are not idempotent and may duplicate side effects unless the API adds idempotency keys.",
    },
    {
      kind: 'mcq',
      prompt: 'Which status code best fits "the request body was valid JSON but `email` is missing"?',
      options: ['200 OK with {"error": ...}', '400 Bad Request (or 422)', '404 Not Found', '500 Internal Server Error'],
      answer: 1,
      explanation: "It's the client's mistake, so it belongs in 4xx. `400` is the general choice; many APIs use `422 Unprocessable Content` for well-formed but invalid input. `500` would blame the server.",
    },
    {
      kind: 'findbug',
      prompt: 'This handler logs the request body and then decodes it. Decoding always fails with EOF. Click the line that must change.',
      code: `func create(w http.ResponseWriter, r *http.Request) {
	raw, _ := io.ReadAll(r.Body)
	log.Printf("body: %s", raw)
	var it Item
	if err := json.NewDecoder(r.Body).Decode(&it); err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	w.WriteHeader(http.StatusCreated)
}`,
      bugLines: [5],
      explanation: "`io.ReadAll` already consumed the stream, so the decoder reads from an exhausted body and gets EOF. Decode from the bytes you have: `json.Unmarshal(raw, &it)`.",
    },
  ],
  exercises: [
    {
      id: 'l3-http-protocol-ex1',
      title: 'Classify statuses and methods',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Write two helpers a retrying client could use:",
        "- `StatusClass(code int) string` returns `\"informational\"` (100–199), `\"success\"` (200–299), `\"redirect\"` (300–399), `\"client error\"` (400–499), `\"server error\"` (500–599), or `\"invalid\"` for anything else.\n- `Idempotent(method string) bool` reports whether the method is idempotent per RFC 9110: `GET`, `HEAD`, `PUT`, `DELETE`, `OPTIONS` and `TRACE`. Use the `http.Method*` constants. Methods are case-sensitive, so `\"get\"` is not `GET`.",
      ),
      starter: `package main

import (
	"fmt"
	"net/http"
)

func StatusClass(code int) string {
	// TODO
	return ""
}

func Idempotent(method string) bool {
	// TODO: use http.MethodGet, http.MethodPut, ...
	_ = http.MethodGet
	return false
}

func main() {
	fmt.Println(StatusClass(201), StatusClass(503), Idempotent("PUT"), Idempotent("POST"))
}`,
      solution: `package main

import (
	"fmt"
	"net/http"
)

func StatusClass(code int) string {
	switch {
	case code >= 100 && code < 200:
		return "informational"
	case code >= 200 && code < 300:
		return "success"
	case code >= 300 && code < 400:
		return "redirect"
	case code >= 400 && code < 500:
		return "client error"
	case code >= 500 && code < 600:
		return "server error"
	}
	return "invalid"
}

func Idempotent(method string) bool {
	switch method {
	case http.MethodGet, http.MethodHead, http.MethodPut,
		http.MethodDelete, http.MethodOptions, http.MethodTrace:
		return true
	}
	return false
}

func main() {
	fmt.Println(StatusClass(201), StatusClass(503), Idempotent("PUT"), Idempotent("POST"))
}`,
      hints: [
        "A tagless `switch { case code >= 200 && code < 300: ... }` reads well for ranges.",
        "For methods, one `case` can list several constants: `case http.MethodGet, http.MethodHead, ...:`.",
        "Don't upper-case the input: HTTP method names are case-sensitive, so `\"get\"` must return false.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import "testing"

func TestStatusClass(t *testing.T) {
	cases := map[int]string{
		100: "informational", 101: "informational", 200: "success", 204: "success", 299: "success",
		301: "redirect", 307: "redirect", 400: "client error", 404: "client error", 499: "client error",
		500: "server error", 503: "server error", 599: "server error", 99: "invalid", 600: "invalid", 0: "invalid",
	}
	for code, want := range cases {
		if got := StatusClass(code); got != want {
			t.Errorf("StatusClass(%d) = %q, want %q", code, got, want)
		}
	}
}

func TestIdempotent(t *testing.T) {
	yes := []string{"GET", "HEAD", "PUT", "DELETE", "OPTIONS", "TRACE"}
	no := []string{"POST", "PATCH", "CONNECT", "get", "put", ""}
	for _, m := range yes {
		if !Idempotent(m) {
			t.Errorf("Idempotent(%q) = false, want true", m)
		}
	}
	for _, m := range no {
		if Idempotent(m) {
			t.Errorf("Idempotent(%q) = true, want false", m)
		}
	}
}`,
      },
      expectedOutputDescription: '`TestStatusClass` and `TestIdempotent` pass.',
    },
  ],
  summary: [
    'An HTTP message is a start line, headers, an empty line and an optional body; HTTP/2 keeps the same semantics in binary frames.',
    'Safe methods (GET, HEAD) must not change state; idempotent methods (also PUT, DELETE) can be retried; POST and PATCH cannot be blindly retried.',
    'The status code class (2xx–5xx) is the contract clients and infrastructure act on: never signal failure with 200.',
    'net/http maps the protocol onto Request, Response, Header (canonicalized keys) and io.ReadCloser bodies.',
    'Bodies are one-shot streams: read once, limit size, and close client response bodies.',
  ],
  furtherReading: [
    { title: 'Package net/http', url: 'https://pkg.go.dev/net/http', kind: 'package' },
    { title: 'RFC 9110: HTTP Semantics', url: 'https://www.rfc-editor.org/rfc/rfc9110', kind: 'spec', note: 'Methods, status codes and headers; sections 9.2 (method properties) and 15 (status codes).' },
    { title: 'MDN: HTTP response status codes', url: 'https://developer.mozilla.org/en-US/docs/Web/HTTP/Status', kind: 'tutorial' },
    { title: 'Go 1.27 release notes', url: 'https://go.dev/doc/go1.27', kind: 'official', note: 'HTTP/1 Response.Body now drains unread content on Close.' },
  ],
  glossary: ['net-http', 'idempotent-method', 'sd-http2', 'sd-tcp'],
  thinking: {
    model:
      'HTTP is a contract with a fixed shape: a start line that says *what* and *how*, headers that describe, a blank line, then a body that is a one-way stream. Methods and status codes are promises that proxies, caches, retry logic and clients act on **without reading your body**.',
    questions: [
      'Is this operation safe, idempotent, or neither? That decides the method.',
      'What should the caller do next: fix the request, retry later, or stop? That decides the status class.',
      'What sits between client and server (proxy, CDN, load balancer), and what will it do with these headers?',
      'How large can the body be, and who reads and closes it?',
      'Which header name am I reading, and does it go through canonicalization?',
    ],
    approach: [
      'Sketch the raw request and response on paper: start line, headers, blank line, body.',
      'Choose the method from what the operation does to server state, not from what is convenient to call.',
      'Choose the status from what the caller should do next; put details in the body, never in place of the class.',
      'Decide body handling up front: content type, size limit, read once, close.',
      'Confirm the wire matches your picture with `curl -v` or `httputil.DumpRequest`.',
    ],
    rulesOfThumb: [
      'If repeating the request could charge a card twice, it is not idempotent: use POST plus an idempotency key.',
      '4xx means the caller must change something; 5xx means the server failed and a later retry may succeed.',
      'Use `Header.Get` and `Header.Set` rather than indexing the map, so names are canonicalized for you.',
      'HTTP/2 and HTTP/3 change the framing, not the meaning: reason about methods, statuses and headers the same way.',
    ],
    misconceptions: [
      {
        myth: 'The status code is cosmetic; clients read the JSON.',
        reality: 'Load balancers, caches, retry logic, dashboards and SDKs act on the status alone. A 200 carrying an error hides the failure from all of them.',
      },
      {
        myth: 'PUT and POST are interchangeable.',
        reality: 'PUT promises that repeating the same request leaves the same state; POST promises nothing, so clients and proxies must not retry it automatically.',
      },
    ],
    models: ['boundaries-and-contracts', 'assume-it-happens-twice', 'follow-one-request'],
  },
}
