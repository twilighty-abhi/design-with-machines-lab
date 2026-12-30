import type { Lesson } from '../../../../types/content.ts'

export const lesson: Lesson = {
	id: 'b1-web-url-to-page',
	moduleId: 'b1-m3-web',
	title: 'What happens when you load a URL',
	minutes: 14,
	glossary: ['sd-dns', 'sd-tcp', 'sd-tls', 'sd-http2', 'sd-cdn', 'sd-latency'],
	objectives: [
		'Trace a page load end to end: URL parsing, caches, DNS, TCP, TLS, HTTP, server work, response, rendering',
		'Count the round trips of a cold vs warm load and name what removes each one',
		'Observe each phase from Go with net/http/httptrace',
		'Use this trace as a map for debugging slow or failing requests',
	],
	skills: ['networking', 'backend', 'system-design'],
	intro: `"What happens when you type a URL and press Enter?" is the classic interview question because the answer touches every layer of this level. Roughly, for \`https://shop.example.com/cart\`:

1. **Parse the URL**: scheme \`https\` (so port 443 and TLS), host \`shop.example.com\`, path \`/cart\`. Check caches: the browser may already have the response (HTTP cache), or a warm connection to this host.
2. **DNS**: resolve the host to an IP address — usually answered by a nearby cache.
3. **TCP**: three-way handshake with that IP on port 443 — 1 RTT.
4. **TLS**: TLS 1.3 handshake, certificate verification, ALPN picks HTTP/2 — 1 more RTT. (With HTTP/3, QUIC does transport and TLS together in 1 RTT.)
5. **HTTP**: send \`GET /cart\`; it travels through CDNs, load balancers and proxies to an application server, which may call caches and databases.
6. **Response**: status, headers, HTML body streamed back.
7. **Render**: the browser parses HTML, discovers CSS, JavaScript and images, and fetches them — repeating steps 2–6 for each new origin, reusing connections where it can — then lays out and paints the page.

A system designer's job is mostly to **remove steps from this list** (caching, connection reuse, CDNs, fewer origins) and to make the server part fast and reliable.`,
	analogy: `Ordering from a restaurant you've never been to. You look up the address (**DNS**), walk there and get seated (**TCP**), prove who you are and agree on a private language with the waiter (**TLS**), place your order (**HTTP request**), the kitchen cooks — maybe fetching ingredients from the cellar (**server, cache, database**) — and the plates arrive (**response**), after which you notice you also need cutlery and drinks and order those too (**subresources**). The second visit is faster: you know the address, you're already seated, and the waiter remembers you (**caches and connection reuse**).`,
	visual: {
		spec: { kind: 'net', props: { scenario: 'url-to-page' } },
		caption: `The full timeline of one page load: URL parsing and cache checks, DNS, TCP, TLS, the request through the edge to the origin, the response, and subresource fetches. Toggle a warm cache and connection reuse to see which bars disappear. A **model** with illustrative durations, not a measurement.`,
	},
	internals: `### Before the network
- **URL parsing**: scheme, host, port (default 443 for https, 80 for http), path, query, fragment (the fragment is never sent to the server).
- **HSTS**: if the site has told the browser "HTTPS only", \`http://\` is upgraded locally without a round trip.
- **HTTP cache**: a fresh cached response (per \`Cache-Control\`) is used without any network; a stale one may be revalidated with \`If-None-Match\` → \`304 Not Modified\`.
- **Connection reuse**: an open HTTP/2 or HTTP/3 connection to the origin skips DNS, TCP and TLS entirely.

### The network part (cold, TLS 1.3 over TCP)
| Step | Round trips | Removed by |
|---|---|---|
| DNS | 0–1+ (cached: 0) | Resolver/OS/browser caches, long-enough TTLs |
| TCP handshake | 1 | Connection reuse, HTTP/3 |
| TLS 1.3 handshake | 1 | Connection reuse, session resumption, QUIC (combined) |
| HTTP request → first byte | 1 + server time | CDN caching, faster backend |

At 100 ms RTT, a cold HTTPS load spends roughly 250–350 ms (DNS, TCP and TLS setup, then the request's trip to the server) **before the server even starts working**, and the response needs another half RTT to come back. That is why CDNs terminate connections close to users: the RTT itself shrinks.

### The server part
The request may pass a CDN (serve from cache or forward), a load balancer (pick a healthy instance), a reverse proxy (TLS termination, routing), and finally a Go handler that calls Redis and PostgreSQL. Each hop adds latency and a failure mode; each connection between hops is (ideally) pooled and warm.

### The browser part
The browser parses HTML into the DOM incrementally, fetches CSS (render-blocking) and scripts (parser-blocking unless \`async\`/\`defer\`), builds the CSSOM, lays out and paints. Each subresource on a **new origin** pays DNS + TCP + TLS again — hints like \`<link rel="preconnect">\` start those early. MDN's [How browsers work](https://developer.mozilla.org/en-US/docs/Web/Performance/Guides/How_browsers_work) walks through it.

### Seeing it from Go
\`net/http/httptrace\` exposes the client-side phases as callbacks: \`DNSStart/Done\`, \`ConnectStart/Done\`, \`TLSHandshakeStart/Done\`, \`GotConn\` (with \`Reused\`), \`WroteRequest\`, \`GotFirstResponseByte\`. It is the programmatic equivalent of the browser's network waterfall or \`curl -w\` timings.`,
	architecture: {
		spec: {
			kind: 'arch',
			props: {
				title: 'The path of https://shop.example.com/cart',
				design: {
					nodes: [
						{ id: 'b', kind: 'client', label: 'Browser', x: 70, y: 300 },
						{ id: 'dns', kind: 'dns', label: 'Recursive resolver', x: 230, y: 90 },
						{ id: 'cdn', kind: 'cdn', label: 'CDN edge', x: 300, y: 300, config: { caches: 'static assets, cacheable HTML' } },
						{ id: 'lb', kind: 'load-balancer', label: 'Load balancer', x: 500, y: 300 },
						{ id: 'api', kind: 'go-service', label: 'Go web app', x: 690, y: 300, replicas: 3 },
						{ id: 'r', kind: 'redis', label: 'Redis (sessions, cart)', x: 890, y: 170 },
						{ id: 'db', kind: 'postgres', label: 'PostgreSQL', x: 890, y: 430 },
						{ id: 's3', kind: 'object-storage', label: 'Object storage (images)', x: 500, y: 510 },
					],
					edges: [
						{ id: 'q', from: 'b', to: 'dns', protocol: 'udp', label: 'DNS query (UDP/53)' },
						{ id: 'e1', from: 'b', to: 'cdn', protocol: 'https', label: 'TCP + TLS + HTTP/2 (or HTTP/3)' },
						{ id: 'e2', from: 'cdn', to: 'lb', protocol: 'https', label: 'cache miss → origin' },
						{ id: 'e3', from: 'lb', to: 'api', protocol: 'http' },
						{ id: 'e4', from: 'api', to: 'r', protocol: 'redis' },
						{ id: 'e5', from: 'api', to: 'db', protocol: 'sql' },
						{ id: 'e6', from: 'cdn', to: 's3', protocol: 's3', label: 'asset origin' },
					],
					flows: [
						{
							id: 'cold',
							name: 'Cold load of /cart',
							steps: [
								{ edge: 'q', note: 'Resolve shop.example.com (often a cache hit at the resolver).' },
								{ edge: 'q', reverse: true },
								{ edge: 'e1', note: 'TCP handshake, TLS 1.3 handshake, then GET /cart to the nearest edge.' },
								{ edge: 'e2', note: 'Personalized HTML is not cacheable: forward to the origin over a warm connection.' },
								{ edge: 'e3', note: 'The load balancer picks a healthy Go instance.' },
								{ edge: 'e4', note: 'Session and cart from Redis.' },
								{ edge: 'e4', reverse: true },
								{ edge: 'e5', note: 'Product details from PostgreSQL.' },
								{ edge: 'e5', reverse: true },
								{ edge: 'e3', reverse: true },
								{ edge: 'e2', reverse: true },
								{ edge: 'e1', reverse: true, note: 'HTML streams back; the browser starts parsing.' },
							],
						},
						{
							id: 'asset',
							name: 'Product image (subresource)',
							steps: [
								{ edge: 'e1', note: 'Reuses the existing connection to the edge — no new handshakes.' },
								{ edge: 'e6', note: 'Only on an edge cache miss.' },
								{ edge: 'e6', reverse: true },
								{ edge: 'e1', reverse: true },
							],
						},
					],
				},
			},
		},
		caption: `Every box is a place where latency is added and where things fail. (The designer has no UDP protocol type, so the DNS edge is labeled; real DNS queries use UDP port 53.)`,
	},
	tradeoffs: `- **CDN in front of everything** cuts RTT and origin load for cacheable content, but adds a vendor, cache-invalidation work and another hop for uncacheable requests.
- **Fewer origins** (serving assets from the same host) means fewer DNS/TCP/TLS setups, but loses some isolation (cookies, independent scaling). With HTTP/2 and HTTP/3, splitting assets across many hostnames for parallelism ("domain sharding") is counterproductive.
- **Server-side rendering vs client-side rendering**: SSR returns useful HTML in the first response (good first paint) at the cost of server work per request; CSR ships an app shell and fetches data with extra round trips.
- **Long cache lifetimes** for versioned assets (\`app.3f9a.js\`) are free speed; for HTML they risk stale pages — use short lifetimes plus revalidation.`,
	example: {
		code: `package main

import (
	"crypto/tls"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"net/http/httptrace"
	"net/url"
)

func main() {
	// The "origin server": a real HTTPS server on loopback with a test certificate.
	srv := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		io.WriteString(w, "<h1>hello</h1>")
	}))
	defer srv.Close()
	client := srv.Client() // trusts the test certificate

	u, _ := url.Parse(srv.URL + "/index.html?lang=en")
	fmt.Println("scheme:", u.Scheme, "| path:", u.Path, "| query:", u.RawQuery)

	for i := 1; i <= 2; i++ {
		fmt.Printf("--- request %d\\n", i)
		trace := &httptrace.ClientTrace{
			DNSStart:          func(httptrace.DNSStartInfo) { fmt.Println("dns lookup") },
			ConnectStart:      func(_, _ string) { fmt.Println("tcp connect start") },
			ConnectDone:       func(_, _ string, err error) { fmt.Println("tcp connected, err =", err) },
			TLSHandshakeStart: func() { fmt.Println("tls handshake start") },
			TLSHandshakeDone: func(cs tls.ConnectionState, err error) {
				fmt.Println("tls done:", tls.VersionName(cs.Version), "err =", err)
			},
			GotConn:              func(info httptrace.GotConnInfo) { fmt.Println("got conn, reused =", info.Reused) },
			WroteRequest:         func(httptrace.WroteRequestInfo) { fmt.Println("request written") },
			GotFirstResponseByte: func() { fmt.Println("first response byte") },
		}
		req, _ := http.NewRequest("GET", u.String(), nil)
		req = req.WithContext(httptrace.WithClientTrace(req.Context(), trace))
		resp, err := client.Do(req)
		if err != nil {
			fmt.Println("error:", err)
			return
		}
		body, _ := io.ReadAll(resp.Body)
		resp.Body.Close()
		fmt.Println(resp.Proto, resp.Status, resp.Header.Get("Content-Type"))
		fmt.Printf("body: %s\\n", body)
	}
}
`,
		runnable: true,
		expectedOutput: `scheme: https | path: /index.html | query: lang=en
--- request 1
tcp connect start
tcp connected, err = <nil>
tls handshake start
tls done: TLS 1.3 err = <nil>
got conn, reused = false
request written
first response byte
HTTP/1.1 200 OK text/html; charset=utf-8
body: <h1>hello</h1>
--- request 2
got conn, reused = true
request written
first response byte
HTTP/1.1 200 OK text/html; charset=utf-8
body: <h1>hello</h1>`,
	},
	walkthrough: [
		{ lines: [14, 20], text: 'A real HTTPS origin on loopback: `httptest.NewTLSServer` uses a test certificate, and `srv.Client()` returns an `http.Client` that trusts it.' },
		{ lines: [22, 23], text: 'Step 1, parse the URL. `net/url` splits scheme, host, path and query. The host here is an IP literal (`127.0.0.1:port`), so no DNS lookup will happen — note that `dns lookup` never prints.' },
		{ lines: [25, 38], text: 'An `httptrace.ClientTrace` registers callbacks for each phase of the client\'s work: DNS, TCP connect, TLS handshake, getting a connection, writing the request, and the first response byte.' },
		{ lines: [39, 45], text: 'Attach the trace to the request\'s context and send it. Request 1 runs every phase in order: TCP connect, TLS 1.3 handshake, `got conn, reused = false`, request written, first byte.' },
		{ lines: [46, 49], text: 'Read and **close** the body. Reading to EOF and closing returns the connection to the pool — the prerequisite for reuse.' },
		{ lines: [25, 26], text: 'Request 2 (second loop iteration) skips TCP and TLS entirely: `got conn, reused = true`. That is the single biggest latency win in this lesson — the browser does the same with keep-alive and HTTP/2 connections.' },
	],
	failureExperiment: {
		instructions: `Use the trace to watch phases appear and disappear (real requests on loopback):

1. **Kill connection reuse**: before the loop, add \`client.Transport.(*http.Transport).DisableKeepAlives = true\`. Request 2 now repeats \`tcp connect\` and \`tls handshake\` — every request pays full setup. Multiply by a 100 ms RTT to see the cost on a real network.
2. **Forget to close the body**: remove \`resp.Body.Close()\`, the \`io.ReadAll\` and the \`body:\` print. Request 2 can no longer reuse the connection (it is still "busy" with the unread body) and opens a new one.
3. **Slow server**: add \`time.Sleep(300 * time.Millisecond)\` in the handler and print \`time.Since\` between \`WroteRequest\` and \`GotFirstResponseByte\` (record \`time.Now()\` in both callbacks). That gap is **server time** (time to first byte minus network) — the part your Go code owns.
4. Locally (not in the sandbox), change the URL host from \`127.0.0.1\` to \`localhost\` and watch \`dns lookup\` appear — followed by a certificate error, because the httptest certificate covers \`127.0.0.1\`, \`::1\` and \`example.com\` but not \`localhost\`. Hostname verification at work.

Map each symptom to a layer: no reuse → connection handling; long \`ConnectStart\` → network/firewall; TLS errors → certificates; long wait for first byte → the server.`,
	},
	production: `- **Measure the phases**: real-user monitoring (browser Navigation/Resource Timing), synthetic checks with \`curl -w\`, and server-side tracing. Without phase timings, "the site is slow" is undebuggable.
- **Keep connections warm** between every hop (CDN→origin, LB→app, app→DB) and size pools appropriately.
- **Put a CDN in front of public traffic**; cache versioned static assets for a long time and HTML briefly.
- **Budget the server part**: if the target is a 200 ms p95 page load, and the network takes 120 ms, your handler, cache and DB calls must fit in the remainder.
- **Every hop needs timeouts** and an error story (what does the user see if Redis is down?).
- **Redirect chains** (\`http://\` → \`https://\` → \`www.\`) each cost a full round trip; use HSTS and canonical URLs.`,
	mistakes: [
		{
			title: 'Creating a new http.Client (and Transport) per request',
			wrong: `func fetch(url string) (*http.Response, error) {
	c := &http.Client{Transport: &http.Transport{}} // new pool every call
	return c.Get(url)
}`,
			right: `var client = &http.Client{Timeout: 10 * time.Second} // shared, reuses connections

func fetch(url string) (*http.Response, error) {
	return client.Get(url)
}`,
			explanation: 'Each new `Transport` has an empty connection pool, so every request pays DNS, TCP and TLS again and leaks idle connections. Share one client per upstream.',
		},
		{
			title: 'Blaming the server for network time (or vice versa)',
			explanation: 'Total latency = client-side work + DNS + connection setup + request transfer + **server time** + response transfer + rendering. Look at phase timings (`httptrace`, browser waterfall) before optimizing; a 20 ms handler won\'t fix a 400 ms cold-connection problem.',
		},
		{
			title: 'Too many origins and redirects',
			explanation: 'Each extra hostname costs DNS + TCP + TLS on first use, and each redirect a full round trip. Consolidate where it makes sense, use HSTS, and link directly to canonical URLs.',
		},
	],
	bestPractices: [
		'Reason about page loads as a sequence of round trips; remove them with caching, reuse and proximity.',
		'Share HTTP clients, always close bodies, and keep connections warm between hops.',
		'Use a CDN for public content; version static assets and cache them aggressively.',
		'Instrument phase timings on both client (httptrace, RUM) and server (tracing).',
		'Know which hop owns each failure mode, and give each hop a timeout.',
	],
	quiz: [
		{
			kind: 'mcq',
			prompt: 'The RTT to a server is 80 ms. Ignoring server time and bandwidth, roughly how long until the first response byte on a **completely cold** HTTPS load (DNS miss of one RTT, TCP, TLS 1.3, request)?',
			options: ['About 80 ms', 'About 160 ms', 'About 320 ms', 'About 800 ms'],
			answer: 2,
			explanation: 'DNS (1) + TCP (1) + TLS 1.3 (1) + request/response (1) = 4 RTTs ≈ 320 ms. A warm, reused connection needs only the last one: ~80 ms.',
		},
		{
			kind: 'mcq',
			prompt: 'Which change removes the most round trips for a **returning** visitor\'s next page view on the same site?',
			options: ['A faster database', 'Reusing the existing HTTP/2 connection (keep-alive)', 'Gzip compression', 'More application servers'],
			answer: 1,
			explanation: 'A reused connection skips DNS, TCP and TLS. The other options help server time or bandwidth, not round trips.',
		},
		{
			kind: 'predict',
			prompt: 'What does this print?',
			code: `package main

import (
	"fmt"
	"net/url"
)

func main() {
	u, err := url.Parse("https://shop.example.com:8443/cart/items?id=7&q=go#reviews")
	if err != nil {
		panic(err)
	}
	fmt.Println(u.Scheme, u.Hostname(), u.Port())
	fmt.Println(u.Path, u.Query().Get("id"), u.Fragment)
}
`,
			answer: `https shop.example.com 8443
/cart/items 7 reviews`,
			explanation: '`Hostname()` and `Port()` split the host; `Path` excludes the query; `Query()` decodes it. The fragment (`#reviews`) is parsed but browsers never send it to the server.',
		},
	],
	exercises: [
		{
			id: 'b1-url-round-trips',
			title: 'Count the round trips',
			kind: 'challenge',
			difficulty: 'medium',
			prompt: `Implement two helpers a performance tool might use:

- \`TargetPort(rawURL string) (string, error)\`: the explicit port if present, otherwise \`80\` for \`http\` and \`443\` for \`https\`; any other scheme is an error.
- \`RoundTrips(rawURL string, dnsCached, http3 bool) (int, error)\`: round trips needed **before the request can be sent** on a brand-new connection, assuming TLS 1.3 and no resumption:
  - DNS costs 1, unless \`dnsCached\` or the host is an IP literal (use \`netip.ParseAddr\` on \`u.Hostname()\`);
  - \`http\`: TCP = 1; \`https\`: TCP + TLS = 2; \`https\` with \`http3\`: QUIC = 1 (transport and TLS combined);
  - errors for unsupported schemes, unparsable URLs, and \`http3\` with plain \`http\` (QUIC always uses TLS).`,
			starter: `package main

import (
	"errors"
	"fmt"
	"net/url"
)

var ErrUnsupported = errors.New("unsupported URL or protocol combination")

// TargetPort returns the port a client connects to for rawURL.
func TargetPort(rawURL string) (string, error) {
	u, err := url.Parse(rawURL)
	if err != nil {
		return "", err
	}
	// TODO: explicit port, else the scheme's default; error for other schemes.
	return u.Port(), nil
}

// RoundTrips counts the network round trips needed before the HTTP request
// can be sent on a brand-new connection (TLS 1.3, no session resumption).
func RoundTrips(rawURL string, dnsCached, http3 bool) (int, error) {
	// TODO: DNS (unless cached or an IP literal), then TCP, TLS or QUIC.
	return 0, nil
}

func main() {
	fmt.Println(TargetPort("https://example.com/cart"))
	fmt.Println(RoundTrips("https://example.com/cart", false, false))
	fmt.Println(RoundTrips("https://example.com/cart", true, true))
}
`,
			solution: `package main

import (
	"errors"
	"fmt"
	"net/netip"
	"net/url"
)

var ErrUnsupported = errors.New("unsupported URL or protocol combination")

// TargetPort returns the port a client connects to for rawURL.
func TargetPort(rawURL string) (string, error) {
	u, err := url.Parse(rawURL)
	if err != nil {
		return "", err
	}
	if p := u.Port(); p != "" {
		return p, nil
	}
	switch u.Scheme {
	case "http":
		return "80", nil
	case "https":
		return "443", nil
	}
	return "", ErrUnsupported
}

// RoundTrips counts the network round trips needed before the HTTP request
// can be sent on a brand-new connection (TLS 1.3, no session resumption).
func RoundTrips(rawURL string, dnsCached, http3 bool) (int, error) {
	u, err := url.Parse(rawURL)
	if err != nil {
		return 0, err
	}
	if u.Scheme != "http" && u.Scheme != "https" {
		return 0, ErrUnsupported
	}
	if http3 && u.Scheme != "https" {
		return 0, ErrUnsupported // QUIC always includes TLS
	}
	n := 0
	if _, err := netip.ParseAddr(u.Hostname()); err != nil && !dnsCached {
		n++ // DNS lookup
	}
	switch {
	case http3:
		n++ // QUIC + TLS 1.3 combined
	case u.Scheme == "https":
		n += 2 // TCP handshake, then TLS 1.3 handshake
	default:
		n++ // TCP handshake
	}
	return n, nil
}

func main() {
	fmt.Println(TargetPort("https://example.com/cart"))
	fmt.Println(RoundTrips("https://example.com/cart", false, false))
	fmt.Println(RoundTrips("https://example.com/cart", true, true))
}
`,
			hints: [
				'`url.Parse` gives you `u.Scheme`, `u.Hostname()` (brackets removed for IPv6) and `u.Port()` (empty if not given).',
				'`netip.ParseAddr(u.Hostname())` returns an error for names like `example.com` and succeeds for `192.0.2.1` or `2001:db8::1`.',
				'Validate the scheme and the http3/scheme combination first, then add up: DNS (maybe), then 1 for QUIC, 2 for TCP+TLS, or 1 for plain TCP.',
			],
			check: {
				type: 'test',
				testCode: `package main

import "testing"

func TestTargetPort(t *testing.T) {
	cases := map[string]string{
		"https://example.com/":           "443",
		"http://example.com":             "80",
		"http://example.com:8080/x":      "8080",
		"https://[2001:db8::1]:8443/api": "8443",
	}
	for in, want := range cases {
		if got, err := TargetPort(in); err != nil || got != want {
			t.Errorf("TargetPort(%q) = %q, %v; want %q", in, got, err, want)
		}
	}
	if _, err := TargetPort("ftp://example.com/file"); err == nil {
		t.Error("TargetPort(ftp://...) should fail: no default port for this scheme")
	}
}

func TestRoundTrips(t *testing.T) {
	cases := []struct {
		url              string
		dnsCached, http3 bool
		want             int
	}{
		{"https://example.com/", false, false, 3},
		{"https://example.com/", true, false, 2},
		{"http://example.com/", false, false, 2},
		{"http://example.com/", true, false, 1},
		{"https://192.0.2.1/", false, false, 2},
		{"http://[2001:db8::1]:8080/x", false, false, 1},
		{"https://example.com/", false, true, 2},
		{"https://example.com/", true, true, 1},
	}
	for _, c := range cases {
		got, err := RoundTrips(c.url, c.dnsCached, c.http3)
		if err != nil || got != c.want {
			t.Errorf("RoundTrips(%q, dnsCached=%v, http3=%v) = %d, %v; want %d", c.url, c.dnsCached, c.http3, got, err, c.want)
		}
	}
	for _, bad := range []struct {
		url   string
		http3 bool
	}{{"ftp://example.com/", false}, {"http://example.com/", true}, {"://nope", false}} {
		if _, err := RoundTrips(bad.url, false, bad.http3); err == nil {
			t.Errorf("RoundTrips(%q, http3=%v): want an error", bad.url, bad.http3)
		}
	}
}
`,
			},
			expectedOutputDescription: 'A cold `https://example.com/` needs 3 round trips (DNS, TCP, TLS); with cached DNS and HTTP/3 it needs 1.',
		},
	],
	realWorld: `- MDN's [How browsers work](https://developer.mozilla.org/en-US/docs/Web/Performance/Guides/How_browsers_work) describes the browser side — DNS, TCP, TLS, parsing, render tree, layout and paint — in detail.
- The browser [Resource Timing API](https://developer.mozilla.org/en-US/docs/Web/API/Performance_API/Resource_timing) exposes the same phases as Go's \`httptrace\` (domain lookup, connect, secure connection, request, response) for real-user monitoring.
- Cloudflare's [HTTP/3 article](https://blog.cloudflare.com/http3-the-past-present-and-future/) explains how QUIC collapses the TCP and TLS handshakes for the first request.
- Generic pattern: e-commerce sites put product images and scripts on a CDN with long-lived versioned URLs and keep only personalized HTML and API calls going to the origin.`,
	goConnection: {
		lessons: ['l3-http-client-basics', 'l3-http-client-production', 'l3-context-http', 'l3-http-handlers', 'l3-http-testing-handlers'],
		note: `Every phase in this lesson has a Go handle: \`net/url\` parses, \`http.Client\`/\`Transport\` dials, handshakes and pools connections, \`httptrace\` observes them via the request \`context\`, and on the server side your handler is the "server time" box. \`httptest\` lets you run the whole flow — including TLS — inside a test.`,
	},
	summary: [
		'A cold HTTPS load: URL parse and cache checks → DNS → TCP (1 RTT) → TLS 1.3 (1 RTT) → request/response → render and subresources.',
		'Caches (HTTP, DNS), connection reuse and CDNs remove whole steps; HTTP/3 merges TCP and TLS setup.',
		'Server time is only one slice of total latency; measure phases before optimizing.',
		'In Go, httptrace exposes each client phase; reused connections show `Reused = true`.',
		'Every hop adds latency and a failure mode — pool connections and set timeouts at each.',
	],
	furtherReading: [
		{ title: 'MDN: How browsers work', url: 'https://developer.mozilla.org/en-US/docs/Web/Performance/Guides/How_browsers_work', kind: 'official' },
		{ title: 'net/http/httptrace package', url: 'https://pkg.go.dev/net/http/httptrace', kind: 'package' },
		{ title: 'MDN: Resource timing', url: 'https://developer.mozilla.org/en-US/docs/Web/API/Performance_API/Resource_timing', kind: 'official' },
		{ title: 'RFC 9110: HTTP Semantics', url: 'https://www.rfc-editor.org/rfc/rfc9110', kind: 'spec' },
		{ title: 'System Design Primer', url: 'https://github.com/donnemartin/system-design-primer', kind: 'repo' },
	],
	thinking: {
		model: 'A page load is a relay race with many runners: cache check, DNS, TCP, TLS, request, server work, response, render. The total time is the sum of the legs that run in sequence, and the fastest win is usually removing a whole leg (caching, reuse, CDN), not making one runner faster.',
		questions: [
			'Is this a cold load or a warm one: which legs (DNS, TCP, TLS) are skipped thanks to caches and reused connections?',
			'How many round trips happen before the first byte arrives, and how long is one round trip for this user?',
			'How much of the total is server time versus network time?',
			'How many origins and redirects does the page touch, each with its own setup cost?',
			'Which leg failed or stalled, according to a per-phase trace?',
		],
		approach: [
			'Write out the legs in order for a cold load, then cross out those a warm load skips.',
			'Multiply the round trips by the user RTT to get the network floor before any server work.',
			'Measure each phase (browser devtools waterfall, or `httptrace` in Go) instead of guessing.',
			'Attack the biggest leg: CDN for distance, connection reuse for handshakes, caching for whole requests, then server time.',
			'Use the same list as a debugging map when a request fails: find the last leg that succeeded.',
		],
		rulesOfThumb: [
			'Create one `http.Client` and reuse it; a client per request throws away the pool and pays every handshake again.',
			'Each redirect and each new origin costs at least one more round trip, often three on a cold connection.',
			'If the server log says 20 ms and the user sees 800 ms, the time is in the network or the browser, not your handler.',
			'A CDN helps by being close: it shortens every round trip, not only the download.',
		],
		misconceptions: [
			{ myth: 'Page speed is mostly about how fast the server responds.', reality: 'On a cold mobile load, DNS, TCP, TLS and subresource round trips often take longer than the server work itself.' },
		],
		models: ['follow-one-request', 'measure-before-optimizing', 'first-principles-physics'],
	},
}
