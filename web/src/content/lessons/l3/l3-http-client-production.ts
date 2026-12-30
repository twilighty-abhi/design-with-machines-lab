import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l3b.ts'

export const lesson: Lesson = {
  id: 'l3-http-client-production',
  moduleId: 'l3-m10-http-clients',
  title: 'Production-ready clients',
  minutes: 12,
  objectives: [
    'Explain why the zero-value http.Client is dangerous and set Client.Timeout',
    'Distinguish the whole-request Client.Timeout from Transport-level timeouts and per-request context deadlines',
    'Tune a cloned Transport (MaxIdleConnsPerHost) instead of building one from scratch',
    'Retry only retryable failures, with backoff, closing every discarded response body',
  ],
  skills: ['networking', 'backend', 'production'],
  intro: md(
    "The client from the last lesson works on a laptop. In production the remote server will be slow, overloaded or unreachable at the worst possible moment, and a client without limits turns *their* outage into *yours*: goroutines pile up waiting forever, memory grows, and your own callers time out.",
    "Production clients need three things: a **timeout** on every request, a **tuned connection pool** so concurrent calls to the same host reuse connections, and a **retry policy** that retries only what is safe to retry, with backoff so you don't hammer a struggling server.",
  ),
  analogy: md(
    "Ordering from a supplier. A timeout is \"if it hasn't arrived by Friday, I'll cancel and source elsewhere\", without which you wait forever. The connection pool is keeping a few couriers on retainer instead of hiring a new one per parcel. Retries with backoff are calling back after 1, then 2, then 4 hours, not every ten seconds, and only re-ordering things that are safe to order twice.",
  ),
  internals: md(
    "### The layers of timeouts",
    fence(`http.Client{Timeout}            whole exchange: dial + TLS + request + headers + reading the body
  http.Transport
    DialContext (net.Dialer.Timeout)   TCP connect
    TLSHandshakeTimeout                TLS handshake
    ResponseHeaderTimeout              wait for response headers after the request is written
    IdleConnTimeout                    how long an idle pooled connection is kept
req.Context() deadline          per request, set by the caller (context module)`, 'text'),
    "`Client.Timeout` is the simplest and covers everything, **including reading the body**: if you stream a 2 GB download, the timeout must be long enough for that. The zero value means **no timeout**, and that is what `http.DefaultClient` (used by `http.Get`) has.",
    "When the timeout fires, the error wraps `context.DeadlineExceeded` and implements `net.Error` with `Timeout() == true`, so `errors.Is(err, context.DeadlineExceeded)` and `errors.As(err, &netErr)` both work.",
    "### The connection pool",
    "Each `http.Transport` keeps idle keep-alive connections per host. `http.DefaultTransport` sets `MaxIdleConns: 100` and `IdleConnTimeout: 90s`, but `MaxIdleConnsPerHost` is unset, which means `http.DefaultMaxIdleConnsPerHost` = **2**. A service making 50 concurrent calls to one API keeps only 2 connections warm and re-dials the rest every time. Raise it when you talk to a few hosts heavily.",
    "Build your transport with `http.DefaultTransport.(*http.Transport).Clone()` and adjust fields. A hand-written `&http.Transport{}` silently loses the defaults: proxy from the environment, the 30 s dial timeout, `MaxIdleConns`, `TLSHandshakeTimeout` and `ForceAttemptHTTP2` (which keeps HTTP/2 on once you set a custom dialer or TLS config).",
    "### Retries",
    "`net/http` does not retry for you, apart from replaying certain requests on a reused connection that the server had already closed. Your retry policy should:\n- retry **transport errors** and **429 / 502 / 503 / 504** (and usually other 5xx);\n- never retry other 4xx, since the request itself is wrong;\n- retry non-idempotent methods (`POST`) only if the API supports idempotency keys;\n- wait between attempts with **exponential backoff and jitter**, and honor `Retry-After` when present;\n- **close the body of every response it discards**, or each retry leaks a connection;\n- stop when the caller's context is done.",
  ),
  deepDive: md(
    "### Client.Timeout vs context",
    "`Client.Timeout` is one number for every request the client sends. Per-call deadlines (\"this lookup has 200 ms, that export has 5 minutes\") are expressed with `http.NewRequestWithContext(ctx, ...)` and `context.WithTimeout`. When both are set, whichever fires first wins. The context module covers this in depth.",
    "### Request bodies and retries",
    "A request body is a reader that's consumed on the first attempt. `http.NewRequest` sets `req.GetBody` for `*bytes.Reader`, `*bytes.Buffer` and `*strings.Reader` bodies; a retry loop should create a fresh request (or call `GetBody`) per attempt rather than resend a drained body.",
    "### Limiting response size",
    fence(`const maxBody = 1 << 20 // 1 MiB
data, err := io.ReadAll(io.LimitReader(resp.Body, maxBody+1))
if err != nil { return err }
if len(data) > maxBody { return errors.New("response too large") }`),
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"context"
	"errors"
	"fmt"
	"net"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"time"
)

func newClient() *http.Client {
	t := http.DefaultTransport.(*http.Transport).Clone()
	t.MaxIdleConnsPerHost = 32
	t.ResponseHeaderTimeout = 2 * time.Second
	return &http.Client{Transport: t, Timeout: 100 * time.Millisecond}
}

// getRetry retries a GET on 5xx and 429, up to attempts times.
func getRetry(c *http.Client, url string, attempts int) (int, error) {
	for i := 1; ; i++ {
		resp, err := c.Get(url)
		if err != nil {
			return 0, err
		}
		resp.Body.Close()
		retryable := resp.StatusCode >= 500 || resp.StatusCode == http.StatusTooManyRequests
		if !retryable || i == attempts {
			fmt.Printf("attempt %d: %d\\n", i, resp.StatusCode)
			return resp.StatusCode, nil
		}
		fmt.Printf("attempt %d: %d, retrying\\n", i, resp.StatusCode)
		time.Sleep(time.Duration(i) * 10 * time.Millisecond) // simple linear backoff
	}
}

func main() {
	var calls atomic.Int32
	mux := http.NewServeMux()
	mux.HandleFunc("GET /flaky", func(w http.ResponseWriter, r *http.Request) {
		if calls.Add(1) < 3 {
			http.Error(w, "busy", http.StatusServiceUnavailable)
			return
		}
		fmt.Fprintln(w, "ok")
	})
	mux.HandleFunc("GET /slow", func(w http.ResponseWriter, r *http.Request) {
		select {
		case <-time.After(2 * time.Second):
		case <-r.Context().Done(): // client gave up
		}
	})
	srv := httptest.NewServer(mux)
	defer srv.Close()

	c := newClient()

	code, err := getRetry(c, srv.URL+"/flaky", 5)
	fmt.Println(code, err)

	_, err = c.Get(srv.URL + "/slow")
	var ne net.Error
	fmt.Println("timeout:", errors.As(err, &ne) && ne.Timeout())
	fmt.Println("deadline:", errors.Is(err, context.DeadlineExceeded))
}`,
    expectedOutput: `attempt 1: 503, retrying
attempt 2: 503, retrying
attempt 3: 200
200 <nil>
timeout: true
deadline: true`,
  },
  walkthrough: [
    { lines: [14, 19], text: "Clone the default transport so we keep its proxy, dialer and TLS settings, then raise `MaxIdleConnsPerHost` from the default 2 and add a header timeout. The client-wide `Timeout` caps each whole request at 100 ms (short here so the demo is quick)." },
    { lines: [22, 37], text: "A minimal retry loop. Each discarded response is closed **before** deciding whether to retry. Only 5xx and 429 are retried; anything else, including success, returns immediately. The wait grows with each attempt. Real code adds jitter and honors `Retry-After`." },
    { lines: [41, 48], text: "The fake upstream fails twice with 503 and then succeeds. `atomic.Int32` is needed because each request runs on its own server goroutine." },
    { lines: [49, 54], text: "A handler that takes 2 s unless the client disconnects. Watching `r.Context().Done()` lets it stop work as soon as the client gives up." },
    { lines: [60, 61], text: "The retry loop sees 503, 503, 200." },
    { lines: [63, 66], text: "The slow call exceeds `Client.Timeout`. The error is a `net.Error` with `Timeout() == true` and wraps `context.DeadlineExceeded`, which are the two standard ways to detect a timeout." },
  ],
  mistakes: [
    {
      title: 'A client with no timeout',
      wrong: `client := &http.Client{} // or http.Get, http.DefaultClient`,
      right: `client := &http.Client{Timeout: 10 * time.Second}`,
      explanation: "The zero `Timeout` means wait forever. One upstream that accepts connections but never answers will block every goroutine that calls it, until the process runs out of memory or your own callers time out.",
    },
    {
      title: 'Building a Transport from scratch',
      wrong: `client := &http.Client{
	Transport: &http.Transport{MaxIdleConnsPerHost: 32},
}`,
      right: `t := http.DefaultTransport.(*http.Transport).Clone()
t.MaxIdleConnsPerHost = 32
client := &http.Client{Transport: t, Timeout: 10 * time.Second}`,
      explanation: "A bare `&http.Transport{}` has no `Proxy` (ignores `HTTPS_PROXY`), no dial timeout or keep-alive settings, and no `TLSHandshakeTimeout`. `Clone()` keeps the defaults and changes only what you set.",
    },
    {
      title: 'Retrying without closing the failed response',
      wrong: `for i := 0; i < 3; i++ {
	resp, err = c.Get(url)
	if err == nil && resp.StatusCode < 500 {
		break
	}
}`,
      right: `for i := 0; i < 3; i++ {
	resp, err = c.Get(url)
	if err == nil && resp.StatusCode < 500 {
		break
	}
	if err == nil {
		resp.Body.Close()
	}
	time.Sleep(backoff(i))
}`,
      explanation: "Each 5xx response that's overwritten by the next attempt still holds a connection, so a retry loop without `Close` leaks one connection per failure. It also has no backoff, so it hammers the server exactly when it's overloaded.",
    },
    {
      title: 'Retrying non-idempotent requests blindly',
      wrong: `// retry POST /payments on any error`,
      right: `// retry POST only with an Idempotency-Key header the server de-duplicates on`,
      explanation: "A timeout doesn't tell you whether the server processed the request. Retrying a `POST` can create a second order or charge a card twice. Retry `GET`/`PUT`/`DELETE` freely; retry `POST` only when the API is designed for it.",
    },
  ],
  bestPractices: [
    "Every client gets a `Timeout`; per-call deadlines go in the request context.",
    "Start from `http.DefaultTransport.(*http.Transport).Clone()` and raise `MaxIdleConnsPerHost` for hosts you call heavily.",
    "Share one client per upstream configuration across goroutines; it's safe for concurrent use.",
    "Retry transport errors, 429 and 5xx with exponential backoff and jitter, a small attempt limit and respect for `Retry-After`; close every discarded body.",
    "Detect timeouts with `errors.Is(err, context.DeadlineExceeded)` or a `net.Error` `Timeout()` check, not by matching error strings.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'What timeout does `http.Get(url)` use?',
      options: ['30 seconds', 'The OS TCP timeout only for connecting, then none', 'None: DefaultClient.Timeout is zero', '90 seconds (IdleConnTimeout)'],
      answer: 2,
      explanation: "`http.Get` uses `http.DefaultClient`, whose `Timeout` is zero. The default transport limits the dial and TLS handshake, but a server that connects and never responds blocks forever.",
    },
    {
      kind: 'mcq',
      prompt: 'Your service makes ~40 concurrent requests to one API with a client built on the default transport settings. Metrics show constant new TCP connections. What is the most likely fix?',
      options: [
        'Set Client.Timeout lower',
        'Raise Transport.MaxIdleConnsPerHost (the default per-host idle limit is 2)',
        'Create a new http.Client per request',
        'Call resp.Body.Close() twice',
      ],
      answer: 1,
      explanation: "With `MaxIdleConnsPerHost` unset, only 2 idle connections per host are kept. The other 38 are closed after use and re-dialed next time.",
    },
    {
      kind: 'findbug',
      prompt: 'This retry helper leaks connections when the upstream is failing. Click the buggy line.',
      code: `func get(c *http.Client, url string) (*http.Response, error) {
	var lastErr error
	for i := range 3 {
		resp, err := c.Get(url)
		if err == nil && resp.StatusCode < 500 {
			return resp, nil
		}
		if err == nil {
			lastErr = fmt.Errorf("status %s", resp.Status)
		} else {
			lastErr = err
		}
		time.Sleep(time.Duration(1<<i) * 100 * time.Millisecond)
	}
	return nil, lastErr
}`,
      bugLines: [8, 9],
      explanation: "On a 5xx the response is discarded without `resp.Body.Close()`. Add it in the `err == nil` branch (lines 8–9) before retrying. The backoff itself (100, 200, 400 ms) is fine.",
    },
    {
      kind: 'mcq',
      prompt: 'Which response should a generic retry policy NOT retry?',
      options: ['503 Service Unavailable', '429 Too Many Requests', '400 Bad Request', 'A connection reset error on a GET'],
      answer: 2,
      explanation: "A 400 means the request itself is wrong; sending it again gives the same answer. 503, 429 and transport errors on idempotent requests are transient and worth retrying with backoff.",
    },
  ],
  exercises: [
    {
      id: 'l3-http-client-production-ex1',
      title: 'A retrying GET',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "Implement `GetWithRetry(c *http.Client, url string, attempts int, backoff func(attempt int) time.Duration) (*http.Response, error)`.",
        "- Make up to `attempts` GET requests. Before each retry, `time.Sleep(backoff(n))`, where `n` is the number of attempts made so far (1, 2, ...).\n- **Retry** on a transport error, on `429`, and on any `5xx`.\n- **Don't retry** anything else: return that response right away (even a 404), with a nil error.\n- **Close the body** of every response you discard. Don't close the one you return; the caller does.\n- If all attempts fail, return the last response (if the last failure was a status) with a nil error, or `nil` and the last error (if it was a transport error).",
      ),
      starter: `package main

import (
	"fmt"
	"net/http"
	"time"
)

func GetWithRetry(c *http.Client, url string, attempts int, backoff func(attempt int) time.Duration) (*http.Response, error) {
	// TODO: loop, retry on errors / 429 / 5xx, close discarded bodies
	return c.Get(url)
}

func main() {
	fmt.Println("see the tests")
}`,
      solution: `package main

import (
	"fmt"
	"net/http"
	"time"
)

func retryable(code int) bool {
	return code == http.StatusTooManyRequests || code >= 500
}

func GetWithRetry(c *http.Client, url string, attempts int, backoff func(attempt int) time.Duration) (*http.Response, error) {
	var (
		resp *http.Response
		err  error
	)
	for n := 1; n <= attempts; n++ {
		resp, err = c.Get(url)
		if err == nil && !retryable(resp.StatusCode) {
			return resp, nil
		}
		if n == attempts {
			break
		}
		if err == nil {
			resp.Body.Close()
		}
		time.Sleep(backoff(n))
	}
	return resp, err
}

func main() {
	fmt.Println("see the tests")
}`,
      hints: [
        "Loop `for n := 1; n <= attempts; n++` and keep the latest `resp, err` in variables declared outside the loop.",
        "Return early when `err == nil && !retryable(resp.StatusCode)`. On the final attempt, break out without closing anything and return whatever you have.",
        "Before sleeping, close the body only if `err == nil` (when `err != nil` there is no response to close).",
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
	"time"
)

type body struct {
	io.Reader
	closed *int
}

func (b body) Close() error { *b.closed++; return nil }

// script is a fake transport that plays back a sequence of outcomes.
// A status of 0 means a transport error.
type script struct {
	steps  []int
	calls  int
	closed int
}

func (s *script) RoundTrip(r *http.Request) (*http.Response, error) {
	code := s.steps[s.calls]
	s.calls++
	if code == 0 {
		return nil, errors.New("connection reset")
	}
	return &http.Response{StatusCode: code, Header: http.Header{}, Request: r,
		Body: body{Reader: strings.NewReader("x"), closed: &s.closed}}, nil
}

func run(t *testing.T, steps []int, attempts int) (*script, *http.Response, error, []int) {
	t.Helper()
	s := &script{steps: steps}
	var waits []int
	resp, err := GetWithRetry(&http.Client{Transport: s}, "http://api.example.com/x", attempts,
		func(n int) time.Duration { waits = append(waits, n); return 0 })
	return s, resp, err, waits
}

func TestRetriesThenSucceeds(t *testing.T) {
	s, resp, err, waits := run(t, []int{503, 0, 429, 200}, 5)
	if err != nil || resp == nil || resp.StatusCode != 200 {
		t.Fatalf("got (%v, %v), want 200", resp, err)
	}
	if s.calls != 4 {
		t.Errorf("calls = %d, want 4", s.calls)
	}
	if s.closed != 2 {
		t.Errorf("closed %d discarded bodies, want 2 (the 503 and the 429; the 200 belongs to the caller)", s.closed)
	}
	if len(waits) != 3 || waits[0] != 1 || waits[2] != 3 {
		t.Errorf("backoff called with %v, want [1 2 3]", waits)
	}
}

func TestNoRetryOn404(t *testing.T) {
	s, resp, err, _ := run(t, []int{404, 200}, 3)
	if err != nil || resp.StatusCode != 404 || s.calls != 1 {
		t.Fatalf("got status %v err %v after %d calls; want 404 after 1 call", resp.StatusCode, err, s.calls)
	}
	if s.closed != 0 {
		t.Error("the returned body must not be closed")
	}
}

func TestGivesUpWithLastStatus(t *testing.T) {
	s, resp, err, _ := run(t, []int{500, 502, 503}, 3)
	if err != nil || resp == nil || resp.StatusCode != 503 {
		t.Fatalf("want the last response (503), got %v %v", resp, err)
	}
	if s.calls != 3 || s.closed != 2 {
		t.Errorf("calls=%d closed=%d, want 3 and 2", s.calls, s.closed)
	}
}

func TestGivesUpWithLastError(t *testing.T) {
	s, resp, err, _ := run(t, []int{503, 0}, 2)
	if err == nil || resp != nil {
		t.Fatalf("want nil response and the transport error, got %v %v", resp, err)
	}
	if s.closed != 1 {
		t.Errorf("closed = %d, want 1", s.closed)
	}
}`,
      },
      expectedOutputDescription: 'All four retry tests pass.',
    },
  ],
  summary: [
    'The zero http.Client (and http.Get) has no timeout: always set Client.Timeout.',
    'Client.Timeout covers the whole exchange including the body; Transport timeouts cover phases; contexts set per-request deadlines.',
    'Clone http.DefaultTransport and raise MaxIdleConnsPerHost (default 2) for busy hosts; share the client.',
    'Retry only transient failures (transport errors, 429, 5xx) on idempotent requests, with backoff, closing every discarded body.',
  ],
  furtherReading: [
    { title: 'net/http: Transport', url: 'https://pkg.go.dev/net/http#Transport', kind: 'package' },
    { title: 'net/http: DefaultTransport', url: 'https://pkg.go.dev/net/http#DefaultTransport', kind: 'package' },
    { title: 'Cloudflare: The complete guide to Go net/http timeouts', url: 'https://blog.cloudflare.com/the-complete-guide-to-golang-net-http-timeouts/', kind: 'blog', note: '2016, but the timeout model it diagrams is unchanged.' },
    { title: 'AWS Architecture Blog: Exponential Backoff And Jitter', url: 'https://aws.amazon.com/blogs/architecture/exponential-backoff-and-jitter/', kind: 'blog' },
  ],
  glossary: ['net-http', 'request-context', 'sd-timeout', 'sd-retry', 'sd-exponential-backoff', 'sd-connection-pool', 'sd-idempotency'],
  thinking: {
    model:
      'Every outbound call is a bet that another machine will answer soon. A production client caps the bet in **time** (timeouts and deadlines), caps it in **resources** (the connection pool), and decides **in advance** which losses it may retry.',
    questions: [
      'What is the longest I will wait for this call end to end, including reading the body?',
      'Does the caller\'s context already carry a tighter deadline?',
      'How many concurrent requests go to this host, and does the idle pool fit that number?',
      'Which failures are transient, and is this request safe to repeat?',
      'What happens to the dependency if every client instance retries at the same moment?',
    ],
    approach: [
      'Set `Client.Timeout` as the outer ceiling and pass the request context for per-call deadlines.',
      'Clone `http.DefaultTransport` and change only what you measured a need for, such as `MaxIdleConnsPerHost`.',
      'Classify failures: transport errors, 429 and 5xx may be retried; other 4xx never are.',
      'Retry only idempotent requests (or ones with an idempotency key), with capped exponential backoff and jitter, stopping when the context ends.',
      'Drain and close every discarded response, and count attempts in a metric so retries are visible.',
    ],
    rulesOfThumb: [
      'No timeout is a bug. Pick the number from the dependency\'s measured p99 plus headroom, not from hope.',
      'Retries multiply load: cap attempts (two or three is common) and add jitter so clients do not retry in lockstep.',
      'Honour `Retry-After` on 429 and 503 when the server sends it.',
      'A bare `&http.Transport{}` loses the default proxy, dial timeouts and HTTP/2 setup; clone instead.',
    ],
    misconceptions: [
      {
        myth: '`Client.Timeout` only limits connecting.',
        reality: 'It covers the whole exchange, including redirects and reading the body, so a slow large download can hit it.',
      },
      {
        myth: 'More retries always make a client more reliable.',
        reality: 'During an outage, retries amplify load on the struggling service and can turn a slowdown into a full outage. Bounded retries plus a retry budget or circuit breaker is the reliable choice.',
      },
    ],
    models: ['what-if-it-fails', 'assume-it-happens-twice', 'tails-not-averages'],
  },
}
