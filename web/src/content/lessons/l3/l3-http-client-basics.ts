import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l3b.ts'

export const lesson: Lesson = {
  id: 'l3-http-client-basics',
  moduleId: 'l3-m10-http-clients',
  title: 'Making HTTP requests',
  minutes: 14,
  objectives: [
    'Send GET and POST requests with an http.Client and http.NewRequest',
    'Always close Response.Body, and do it only after checking the error',
    'Treat a non-2xx status as an error yourself: a nil error only means "got a response"',
    'Decode a JSON response body straight from the stream',
  ],
  skills: ['networking', 'backend'],
  intro: md(
    "Every Go HTTP call goes through an `*http.Client`. `http.Get(url)` is shorthand for `http.DefaultClient.Get(url)`. For anything beyond a quick script you build a request with `http.NewRequest` (or `NewRequestWithContext`, covered in the context module), set headers, and send it with `client.Do(req)`.",
    "Three rules cover most client bugs. **Check `err` first**: a non-nil error means no response at all (DNS failure, refused connection, timeout). **Then check `resp.StatusCode`**: a 404 or 500 is a successful HTTP exchange, so `err` is nil. **Always close `resp.Body`**: the body holds the underlying connection, and leaking it leaks connections and goroutines.",
  ),
  analogy: md(
    "Calling a restaurant. `err != nil` means nobody picked up the phone. If someone picks up and says \"we're closed\" (a 404 or 503), the call *worked*: `err` is nil, and you must listen to what they said. Closing the body is hanging up. If you forget, the line stays busy and nobody else can use it.",
  ),
  internals: md(
    "### What the client does",
    "`Client.Do` hands the request to its `Transport` (an `http.RoundTripper`; `http.DefaultTransport` if nil). The transport takes an idle connection from its pool or dials a new one, writes the request, reads the status line and headers, and returns. The **body is not read yet**: `resp.Body` streams the rest from the connection as you read it.",
    "When you read the body to EOF and `Close` it, the transport puts the connection back in the idle pool for reuse. If you never close it, the connection and its reader goroutine stay alive. Since Go 1.27, `Close` on an HTTP/1 body drains unread data itself, up to a conservative limit, so a small unread remainder no longer prevents connection reuse. Closing is still required, and a large unread body still costs you the connection.",
    "### Documented guarantees (pkg.go.dev/net/http)",
    "- On error, any `Response` can be ignored; a non-nil `Response` with a non-nil error only occurs when `CheckRedirect` fails, and even then the body is already closed.\n- On success (`err == nil`) the body is always non-nil and **the caller must close it**.\n- A non-2xx status code does **not** cause an error.\n- The client follows up to 10 redirects by default (`CheckRedirect` controls this).\n- `Client` and `Transport` are safe for concurrent use and should be reused, not created per request.",
    "### Which helper to use",
    fence(`http.Get(url)                                  // DefaultClient: no timeout! scripts only
client.Get(url)                                // your client, GET
client.Post(url, "application/json", body)     // your client, POST with Content-Type
req, _ := http.NewRequest(method, url, body)   // full control: headers, method, ...
resp, err := client.Do(req)`),
  ),
  deepDive: md(
    "### Reading error bodies safely",
    "When a server returns an error, its body often explains why. Read a **bounded** amount with `io.LimitReader(resp.Body, 4096)` so a misbehaving server can't make you buffer gigabytes, and include it in your error.",
    "### Request bodies",
    "`NewRequest` accepts any `io.Reader`. When it's a `*bytes.Buffer`, `*bytes.Reader` or `*strings.Reader`, the request gets a `ContentLength` and a `GetBody` function, so the client can replay the body on redirects. For large uploads pass a file or an `io.Pipe` reader to stream without buffering.",
    "### Sending JSON",
    fence(`buf, err := json.Marshal(payload)
if err != nil { return err }
req, err := http.NewRequest(http.MethodPost, url, bytes.NewReader(buf))
if err != nil { return err }
req.Header.Set("Content-Type", "application/json")
req.Header.Set("Accept", "application/json")`),
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"time"
)

type Item struct {
	ID   int    \`json:"id"\`
	Name string \`json:"name"\`
}

func getItem(c *http.Client, base string, id int) (Item, error) {
	resp, err := c.Get(fmt.Sprintf("%s/items/%d", base, id))
	if err != nil {
		return Item{}, err
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		msg, _ := io.ReadAll(io.LimitReader(resp.Body, 512))
		return Item{}, fmt.Errorf("get item %d: %s: %s", id, resp.Status, strings.TrimSpace(string(msg)))
	}
	var it Item
	if err := json.NewDecoder(resp.Body).Decode(&it); err != nil {
		return Item{}, fmt.Errorf("decode item %d: %w", id, err)
	}
	return it, nil
}

func createItem(c *http.Client, base, name string) (string, error) {
	body := strings.NewReader(fmt.Sprintf(\`{"name":%q}\`, name))
	req, err := http.NewRequest(http.MethodPost, base+"/items", body)
	if err != nil {
		return "", err
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := c.Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusCreated {
		return "", fmt.Errorf("create: %s", resp.Status)
	}
	return resp.Header.Get("Location"), nil
}

func main() {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /items/{id}", func(w http.ResponseWriter, r *http.Request) {
		if r.PathValue("id") != "1" {
			http.Error(w, "no such item", http.StatusNotFound)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		fmt.Fprintln(w, \`{"id":1,"name":"lamp"}\`)
	})
	mux.HandleFunc("POST /items", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Location", "/items/2")
		w.WriteHeader(http.StatusCreated)
	})
	srv := httptest.NewServer(mux) // a real server on 127.0.0.1
	defer srv.Close()

	client := &http.Client{Timeout: 5 * time.Second}

	it, err := getItem(client, srv.URL, 1)
	fmt.Println(it, err)
	_, err = getItem(client, srv.URL, 9)
	fmt.Println(err)
	loc, err := createItem(client, srv.URL, "desk")
	fmt.Println(loc, err)
}`,
    expectedOutput: `{1 lamp} <nil>
get item 9: 404 Not Found: no such item
/items/2 <nil>`,
  },
  walkthrough: [
    { lines: [18, 23], text: "`c.Get` returns either an error (no response) or a response. Only after the error check do we `defer resp.Body.Close()`: on error `resp` is nil, and deferring first would panic." },
    { lines: [25, 28], text: "A 404 arrives with `err == nil`. We turn it into an error ourselves, including `resp.Status` and the first 512 bytes of the body that `http.Error` wrote." },
    { lines: [29, 33], text: "On 200 the JSON is decoded directly from the body stream: no intermediate `[]byte`." },
    { lines: [36, 52], text: "For a POST we build the request ourselves so we can set `Content-Type`, then send it with `c.Do`. Same pattern: check `err`, defer `Close`, check the status (here `201 Created`), read what we need." },
    { lines: [55, 69], text: "The \"remote\" API is an `httptest.Server`: a real HTTP server listening on a loopback port inside this process. `srv.URL` is something like `http://127.0.0.1:41234`." },
    { lines: [71, 78], text: "One client with a timeout is created once and reused for every call. It's safe for concurrent use and keeps a pool of idle connections." },
  ],
  mistakes: [
    {
      title: 'Forgetting to close the body',
      wrong: `resp, err := client.Get(url)
if err != nil {
	return err
}
if resp.StatusCode != http.StatusOK {
	return fmt.Errorf("status %s", resp.Status)
}`,
      right: `resp, err := client.Get(url)
if err != nil {
	return err
}
defer resp.Body.Close()
if resp.StatusCode != http.StatusOK {
	return fmt.Errorf("status %s", resp.Status)
}`,
      explanation: "Every successful `Do`/`Get` returns a body you must close, **including** error statuses you don't read. An unclosed body pins its connection, so the pool keeps dialing new ones until you run out of file descriptors. `go vet` does not catch this; the `bodyclose` linter in golangci-lint does.",
    },
    {
      title: 'Deferring Close before checking the error',
      wrong: `resp, err := client.Get(url)
defer resp.Body.Close()
if err != nil {
	return err
}`,
      right: `resp, err := client.Get(url)
if err != nil {
	return err
}
defer resp.Body.Close()`,
      explanation: "When `err != nil`, `resp` is nil. The deferred call evaluates `resp.Body` immediately and panics: `panic: runtime error: invalid memory address or nil pointer dereference`.",
    },
    {
      title: 'Assuming a nil error means success',
      wrong: `resp, err := client.Get(url)
if err != nil {
	return err
}
defer resp.Body.Close()
return json.NewDecoder(resp.Body).Decode(&out)`,
      right: `if resp.StatusCode != http.StatusOK {
	return fmt.Errorf("GET %s: %s", url, resp.Status)
}
return json.NewDecoder(resp.Body).Decode(&out)`,
      explanation: "A 500 with an HTML error page returns `err == nil`. Decoding it gives a confusing `invalid character '<' looking for beginning of value` instead of the real cause. Check the status first.",
    },
    {
      title: 'Using http.Get (DefaultClient) in a service',
      wrong: `resp, err := http.Get(url)`,
      right: `var client = &http.Client{Timeout: 10 * time.Second}

resp, err := client.Get(url)`,
      explanation: "`http.DefaultClient` has no timeout. A server that accepts the connection and never answers blocks the goroutine forever. The next lesson covers timeouts properly.",
    },
  ],
  bestPractices: [
    "Create one `*http.Client` (with a `Timeout`) per service or configuration and reuse it; never one per request.",
    "Order is always: check `err`, `defer resp.Body.Close()`, check `StatusCode`, then read.",
    "Include the method, URL or operation, and `resp.Status` in returned errors; read error bodies through `io.LimitReader`.",
    "Decode JSON with `json.NewDecoder(resp.Body)` rather than `io.ReadAll` + `Unmarshal` when you don't need the raw bytes.",
    "Set `Content-Type` on requests with a body, and `Accept` when the API negotiates formats.",
  ],
  quiz: [
    {
      kind: 'findbug',
      prompt: 'This function is called thousands of times a minute and the process eventually fails with "too many open files". Click the line where the leak happens.',
      code: `func status(c *http.Client, url string) (int, error) {
	resp, err := c.Get(url)
	if err != nil {
		return 0, err
	}
	if resp.StatusCode >= 500 {
		return resp.StatusCode, fmt.Errorf("server error")
	}
	defer resp.Body.Close()
	return resp.StatusCode, nil
}`,
      bugLines: [7],
      explanation: "On a 5xx the function returns before the `defer` is registered, so that body is never closed and its connection leaks. Put `defer resp.Body.Close()` immediately after the error check (line 5).",
    },
    {
      kind: 'mcq',
      prompt: 'The server responds `503 Service Unavailable`. What does `resp, err := client.Do(req)` return?',
      options: [
        'resp == nil and an error mentioning 503',
        'A non-nil resp with StatusCode 503 and err == nil',
        'A non-nil resp and a non-nil error',
        'It retries automatically until it gets a 2xx',
      ],
      answer: 1,
      explanation: "Any complete HTTP response is a success at the transport level. Status handling is your job. `net/http` does not retry on 503.",
    },
    {
      kind: 'mcq',
      prompt: 'Why should one *http.Client be shared rather than created per request?',
      options: [
        'Clients are not garbage collected',
        'A new client per request would require a new TLS certificate',
        'Its Transport keeps a pool of idle keep-alive connections; sharing it reuses TCP/TLS connections, and it is safe for concurrent use',
        'Only one client may exist per process',
      ],
      answer: 2,
      explanation: "Connection reuse lives in the `Transport`. A fresh client with a fresh `Transport` per request pays a TCP (and TLS) handshake every time and can pile up idle connections.",
    },
  ],
  exercises: [
    {
      id: 'l3-http-client-basics-ex1',
      title: 'Fetch a user correctly',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement `FetchUser(c *http.Client, url string) (User, error)`:",
        "1. Send a GET with `Accept: application/json`.\n2. Return any transport error.\n3. Always close the body.\n4. If the status isn't `200`, return an error whose message contains `resp.Status` (e.g. `404 Not Found`).\n5. Otherwise decode the JSON into a `User`.",
        "The tests use a fake `RoundTripper`, so no network is involved, and they check that the body was closed on every path.",
      ),
      starter: `package main

import (
	"encoding/json"
	"fmt"
	"net/http"
)

type User struct {
	ID   int    \`json:"id"\`
	Name string \`json:"name"\`
}

func FetchUser(c *http.Client, url string) (User, error) {
	resp, err := c.Get(url)
	if err != nil {
		return User{}, err
	}
	// TODO: set the Accept header (you'll need http.NewRequest),
	// close the body, and check the status code.
	var u User
	err = json.NewDecoder(resp.Body).Decode(&u)
	return u, err
}

func main() {
	fmt.Println("see the tests")
}`,
      solution: `package main

import (
	"encoding/json"
	"fmt"
	"net/http"
)

type User struct {
	ID   int    \`json:"id"\`
	Name string \`json:"name"\`
}

func FetchUser(c *http.Client, url string) (User, error) {
	req, err := http.NewRequest(http.MethodGet, url, nil)
	if err != nil {
		return User{}, err
	}
	req.Header.Set("Accept", "application/json")
	resp, err := c.Do(req)
	if err != nil {
		return User{}, err
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		return User{}, fmt.Errorf("fetch user: %s", resp.Status)
	}
	var u User
	if err := json.NewDecoder(resp.Body).Decode(&u); err != nil {
		return User{}, fmt.Errorf("decode user: %w", err)
	}
	return u, nil
}

func main() {
	fmt.Println("see the tests")
}`,
      hints: [
        "`http.NewRequest(http.MethodGet, url, nil)` gives you a request whose `Header` you can `Set` before `c.Do(req)`.",
        "Put `defer resp.Body.Close()` right after the error check so it covers every later return.",
        "`resp.Status` is the full text, like `\"404 Not Found\"`; use it in `fmt.Errorf`.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"errors"
	"io"
	"net/http"
	"strings"
	"testing"
)

type trackBody struct {
	io.Reader
	closed bool
}

func (b *trackBody) Close() error { b.closed = true; return nil }

type fakeRT struct {
	status int
	body   *trackBody
	err    error
	accept string
}

func (f *fakeRT) RoundTrip(r *http.Request) (*http.Response, error) {
	f.accept = r.Header.Get("Accept")
	if f.err != nil {
		return nil, f.err
	}
	return &http.Response{
		StatusCode: f.status,
		Status:     http.StatusText(f.status),
		Header:     http.Header{},
		Body:       f.body,
		Request:    r,
	}, nil
}

func newFake(status int, body string) *fakeRT {
	return &fakeRT{status: status, body: &trackBody{Reader: strings.NewReader(body)}}
}

func TestOK(t *testing.T) {
	rt := newFake(200, \`{"id":7,"name":"Ada"}\`)
	u, err := FetchUser(&http.Client{Transport: rt}, "http://api.example.com/users/7")
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if u != (User{ID: 7, Name: "Ada"}) {
		t.Fatalf("got %+v", u)
	}
	if rt.accept != "application/json" {
		t.Errorf("Accept header = %q, want application/json", rt.accept)
	}
	if !rt.body.closed {
		t.Error("body not closed on success")
	}
}

func TestNotFound(t *testing.T) {
	rt := newFake(404, "no such user")
	rt.status = 404
	_, err := FetchUser(&http.Client{Transport: rt}, "http://api.example.com/users/9")
	if err == nil {
		t.Fatal("want an error for a 404")
	}
	if !strings.Contains(err.Error(), "Not Found") {
		t.Errorf("error %q should mention the status", err)
	}
	if !rt.body.closed {
		t.Error("body not closed on 404")
	}
}

func TestBadJSON(t *testing.T) {
	rt := newFake(200, "<html>oops</html>")
	if _, err := FetchUser(&http.Client{Transport: rt}, "http://api.example.com/users/1"); err == nil {
		t.Fatal("want a decode error")
	}
	if !rt.body.closed {
		t.Error("body not closed on decode error")
	}
}

func TestTransportError(t *testing.T) {
	rt := &fakeRT{err: errors.New("connection refused")}
	if _, err := FetchUser(&http.Client{Transport: rt}, "http://api.example.com/users/1"); err == nil {
		t.Fatal("want the transport error")
	}
}`,
      },
      expectedOutputDescription: 'All four tests pass: success, 404, bad JSON and transport error.',
    },
  ],
  summary: [
    'Build requests with http.NewRequest and send them with a shared *http.Client that has a timeout.',
    'err != nil means no response; a 4xx/5xx comes back with err == nil, so check StatusCode yourself.',
    'Check err, then defer resp.Body.Close(), then check the status, then read: in that order.',
    'Unclosed bodies leak connections; Go 1.27 drains on Close, but you still have to call it.',
    'Decode JSON straight from resp.Body and read error bodies through io.LimitReader.',
  ],
  furtherReading: [
    { title: 'net/http: Client', url: 'https://pkg.go.dev/net/http#Client', kind: 'package' },
    { title: 'net/http: Client.Do', url: 'https://pkg.go.dev/net/http#Client.Do', kind: 'package', note: 'Documents exactly when the body must be closed and when errors are returned.' },
    { title: 'net/http/httptest', url: 'https://pkg.go.dev/net/http/httptest', kind: 'package' },
    { title: 'Go by Example: HTTP Client', url: 'https://gobyexample.com/http-client', kind: 'tutorial' },
  ],
  glossary: ['net-http', 'httptest', 'io-reader', 'defer', 'sd-timeout'],
  thinking: {
    model:
      'A response has three layers, each with its own check: did the transport work (`err`), did the server succeed (`StatusCode`), and did the body decode. Holding a response body means holding a connection, so the body is a resource **you** own until you close it.',
    questions: [
      'Did I get a response at all, or a transport error?',
      'Is the status the one I expect, and what do I do with every other class?',
      'Who closes the body, and is it closed on every path, including errors?',
      'Which client sends this, and does it have a timeout?',
      'How big could the body be, especially an error body from a misbehaving server?',
    ],
    approach: [
      'Build the request with `http.NewRequestWithContext` so the caller\'s deadline applies.',
      'Send it with a shared client; if `err != nil`, wrap it and return.',
      'Write `defer resp.Body.Close()` on the very next line.',
      'Check `StatusCode`; on an unexpected status, read a limited snippet of the body into the error message.',
      'Decode the success body straight from the stream into a typed value.',
    ],
    rulesOfThumb: [
      'Error check, deferred Close, status check, decode: always in that order.',
      'A nil error from `Do` says nothing about success; only the status does.',
      'Create one client per dependency and reuse it; never build a client per request.',
      'Keep `http.Get` for scripts and examples; it uses the default client with no timeout.',
    ],
    misconceptions: [
      {
        myth: 'A 404 or 500 makes `client.Do` return an error.',
        reality: 'Any response the server sent comes back with `err == nil`. Errors mean no usable response: network, TLS, timeout or redirect-policy failures.',
      },
      {
        myth: 'If I never read the body, I do not need to close it.',
        reality: 'An unread, unclosed body pins the connection and its goroutines. Close it whether or not you read it.',
      },
    ],
    models: ['one-owner-per-resource', 'errors-are-values', 'what-if-it-fails'],
  },
}
