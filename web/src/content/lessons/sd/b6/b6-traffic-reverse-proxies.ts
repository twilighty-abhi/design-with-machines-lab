import type { Lesson } from '../../../../types/content.ts'
import { fence, md } from './md.ts'

const exampleCode = `package main

import (
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"net/http/httputil"
	"net/url"
	"strings"
)

// backend echoes what it received, so we can see what the proxy changed.
func backend(name string) *httptest.Server {
	return httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprintf(w, "%s saw path=%s xff=%s xfh=%s xfp=%s",
			name, r.URL.Path, r.Header.Get("X-Forwarded-For"),
			r.Header.Get("X-Forwarded-Host"), r.Header.Get("X-Forwarded-Proto"))
	}))
}

func proxyTo(target string, stripPrefix string) http.Handler {
	u, _ := url.Parse(target)
	return &httputil.ReverseProxy{
		Rewrite: func(pr *httputil.ProxyRequest) {
			pr.SetURL(u) // scheme + host of the upstream
			pr.Out.URL.Path = strings.TrimPrefix(pr.In.URL.Path, stripPrefix)
			pr.Out.URL.RawPath = ""
			pr.SetXForwarded() // client IP, original host, http/https
		},
		ErrorHandler: func(w http.ResponseWriter, r *http.Request, err error) {
			http.Error(w, "upstream unavailable", http.StatusBadGateway)
		},
	}
}

func main() {
	api, web := backend("api"), backend("web")
	defer api.Close()
	defer web.Close()
	dead := httptest.NewServer(http.NotFoundHandler())
	dead.Close() // nothing listens there any more

	mux := http.NewServeMux()
	mux.Handle("/api/", proxyTo(api.URL, "/api"))
	mux.Handle("/legacy/", proxyTo(dead.URL, ""))
	mux.Handle("/", proxyTo(web.URL, ""))
	proxy := httptest.NewServer(mux)
	defer proxy.Close()

	for _, path := range []string{"/api/orders/7", "/index.html", "/legacy/report"} {
		req, _ := http.NewRequest("GET", proxy.URL+path, nil)
		req.Host = "shop.example.com"
		req.Header.Set("X-Forwarded-For", "6.6.6.6") // forged by the client
		resp, err := http.DefaultClient.Do(req)
		if err != nil {
			panic(err)
		}
		body, _ := io.ReadAll(resp.Body)
		resp.Body.Close()
		fmt.Printf("%-15s -> %d %s\\n", path, resp.StatusCode, strings.TrimSpace(string(body)))
	}
}
`

const proxyStarter = `package main

import (
	"net/http"
	"net/http/httputil"
	"net/url"
	"strings"
)

// NewPrefixProxy forwards requests whose path is prefix or starts with
// prefix+"/" to target, with the prefix stripped ("/api/x" -> "/x",
// "/api" -> "/"). The query string and the client's Host header are kept,
// and X-Forwarded-For/-Host/-Proto are set from the real connection.
// Any other path gets 404.
func NewPrefixProxy(prefix string, target *url.URL) http.Handler {
	// TODO: build an httputil.ReverseProxy with a Rewrite function
	// (SetURL, keep Host, strip the prefix, keep the query, SetXForwarded)
	// and wrap it in a handler that 404s non-matching paths.
	_ = strings.TrimPrefix
	_ = httputil.ProxyRequest{}
	return http.NotFoundHandler()
}

func main() {}
`

const proxySolution = `package main

import (
	"net/http"
	"net/http/httputil"
	"net/url"
	"strings"
)

// NewPrefixProxy forwards requests whose path is prefix or starts with
// prefix+"/" to target, with the prefix stripped ("/api/x" -> "/x",
// "/api" -> "/"). The query string and the client's Host header are kept,
// and X-Forwarded-For/-Host/-Proto are set from the real connection.
// Any other path gets 404.
func NewPrefixProxy(prefix string, target *url.URL) http.Handler {
	rp := &httputil.ReverseProxy{
		Rewrite: func(pr *httputil.ProxyRequest) {
			pr.SetURL(target)
			pr.Out.Host = pr.In.Host
			p := strings.TrimPrefix(pr.In.URL.Path, prefix)
			if p == "" {
				p = "/"
			}
			pr.Out.URL.Path, pr.Out.URL.RawPath = p, ""
			pr.Out.URL.RawQuery = pr.In.URL.RawQuery
			pr.SetXForwarded()
		},
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != prefix && !strings.HasPrefix(r.URL.Path, prefix+"/") {
			http.NotFound(w, r)
			return
		}
		rp.ServeHTTP(w, r)
	})
}

func main() {}
`

const proxyTest = `package main

import (
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"testing"
)

func setup(t *testing.T) *httptest.Server {
	t.Helper()
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprintf(w, "path=%s query=%s host=%s xff=%s xfh=%s xfp=%s",
			r.URL.Path, r.URL.RawQuery, r.Host, r.Header.Get("X-Forwarded-For"),
			r.Header.Get("X-Forwarded-Host"), r.Header.Get("X-Forwarded-Proto"))
	}))
	t.Cleanup(upstream.Close)
	u, _ := url.Parse(upstream.URL)
	front := httptest.NewServer(NewPrefixProxy("/api", u))
	t.Cleanup(front.Close)
	return front
}

func get(t *testing.T, front *httptest.Server, path string, forgedXFF string) (int, string) {
	t.Helper()
	req, _ := http.NewRequest("GET", front.URL+path, nil)
	req.Host = "shop.example.com"
	if forgedXFF != "" {
		req.Header.Set("X-Forwarded-For", forgedXFF)
	}
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	b, _ := io.ReadAll(resp.Body)
	return resp.StatusCode, string(b)
}

func TestStripsPrefixAndForwards(t *testing.T) {
	front := setup(t)
	tests := []struct{ path, want string }{
		{"/api/orders/7?expand=items", "path=/orders/7 query=expand=items host=shop.example.com xff=127.0.0.1 xfh=shop.example.com xfp=http"},
		{"/api", "path=/ query= host=shop.example.com xff=127.0.0.1 xfh=shop.example.com xfp=http"},
		{"/api/", "path=/ query= host=shop.example.com xff=127.0.0.1 xfh=shop.example.com xfp=http"},
	}
	for _, tt := range tests {
		code, body := get(t, front, tt.path, "")
		if code != 200 || body != tt.want {
			t.Errorf("GET %s = %d %q\\nwant 200 %q", tt.path, code, body, tt.want)
		}
	}
}

func TestDropsForgedXFF(t *testing.T) {
	front := setup(t)
	code, body := get(t, front, "/api/me", "6.6.6.6")
	want := "path=/me query= host=shop.example.com xff=127.0.0.1 xfh=shop.example.com xfp=http"
	if code != 200 || body != want {
		t.Errorf("forged X-Forwarded-For: got %d %q\\nwant 200 %q", code, body, want)
	}
}

func TestOtherPaths404(t *testing.T) {
	front := setup(t)
	for _, p := range []string{"/", "/apix", "/v1/api/x"} {
		if code, _ := get(t, front, p, ""); code != http.StatusNotFound {
			t.Errorf("GET %s = %d, want 404", p, code)
		}
	}
}
`

const ipStarter = `package main

import (
	"errors"
	"fmt"
	"net"
	"strings"
)

var ErrNoClientIP = errors.New("no trustworthy client IP")

// ClientIP returns the real client IP for a request that passed through
// \`trusted\` proxies you operate (0 = clients connect to the app directly).
// The chain is the X-Forwarded-For entries (comma-separated, left to right)
// followed by the IP of RemoteAddr ("host:port"). Each trusted proxy appended
// one entry, so the client is the entry \`trusted\` places left of the end.
// Entries left of that were written by the client and cannot be trusted.
// Too short a chain, or an invalid IP at the chosen position: ErrNoClientIP.
func ClientIP(xff, remoteAddr string, trusted int) (string, error) {
	// TODO
	_, _ = net.SplitHostPort, strings.Split
	return "", nil
}

func main() {
	fmt.Println(ClientIP("6.6.6.6, 203.0.113.9", "10.0.0.5:41000", 1))
}
`

const ipSolution = `package main

import (
	"errors"
	"fmt"
	"net"
	"strings"
)

var ErrNoClientIP = errors.New("no trustworthy client IP")

// ClientIP returns the real client IP for a request that passed through
// \`trusted\` proxies you operate (0 = clients connect to the app directly).
// The chain is the X-Forwarded-For entries (comma-separated, left to right)
// followed by the IP of RemoteAddr ("host:port"). Each trusted proxy appended
// one entry, so the client is the entry \`trusted\` places left of the end.
// Entries left of that were written by the client and cannot be trusted.
// Too short a chain, or an invalid IP at the chosen position: ErrNoClientIP.
func ClientIP(xff, remoteAddr string, trusted int) (string, error) {
	host, _, err := net.SplitHostPort(remoteAddr)
	if err != nil {
		return "", fmt.Errorf("%w: remote addr %q", ErrNoClientIP, remoteAddr)
	}
	var chain []string
	if strings.TrimSpace(xff) != "" {
		for _, e := range strings.Split(xff, ",") {
			chain = append(chain, strings.TrimSpace(e))
		}
	}
	chain = append(chain, host)
	i := len(chain) - 1 - trusted
	if trusted < 0 || i < 0 {
		return "", fmt.Errorf("%w: %d entries for %d trusted proxies", ErrNoClientIP, len(chain), trusted)
	}
	if net.ParseIP(chain[i]) == nil {
		return "", fmt.Errorf("%w: %q is not an IP", ErrNoClientIP, chain[i])
	}
	return chain[i], nil
}

func main() {
	fmt.Println(ClientIP("6.6.6.6, 203.0.113.9", "10.0.0.5:41000", 1))
}
`

const ipTest = `package main

import (
	"errors"
	"testing"
)

func TestClientIP(t *testing.T) {
	tests := []struct {
		name, xff, remote string
		trusted           int
		want              string
	}{
		{"direct, no header", "", "203.0.113.9:5000", 0, "203.0.113.9"},
		{"direct, forged header ignored", "6.6.6.6", "203.0.113.9:5000", 0, "203.0.113.9"},
		{"one proxy", "203.0.113.9", "10.0.0.5:41000", 1, "203.0.113.9"},
		{"one proxy, forged entry", "6.6.6.6, 203.0.113.9", "10.0.0.5:41000", 1, "203.0.113.9"},
		{"two proxies", "203.0.113.9, 10.0.0.2", "10.0.0.5:41000", 2, "203.0.113.9"},
		{"two proxies, forged entries", "1.1.1.1,6.6.6.6, 203.0.113.9 ,10.0.0.2", "10.0.0.5:41000", 2, "203.0.113.9"},
		{"ipv6", "2001:db8::1", "[fd00::5]:41000", 1, "2001:db8::1"},
	}
	for _, tt := range tests {
		got, err := ClientIP(tt.xff, tt.remote, tt.trusted)
		if err != nil || got != tt.want {
			t.Errorf("%s: ClientIP = %q, %v; want %q", tt.name, got, err, tt.want)
		}
	}
}

func TestClientIPErrors(t *testing.T) {
	tests := []struct {
		xff, remote string
		trusted     int
	}{
		{"", "10.0.0.5:41000", 1},            // header missing: someone bypassed the proxy
		{"203.0.113.9", "10.0.0.5:41000", 2}, // fewer hops than configured
		{"not-an-ip", "10.0.0.5:41000", 1},
		{"", "garbage", 0},
		{"", "10.0.0.5:41000", -1},
	}
	for _, tt := range tests {
		if got, err := ClientIP(tt.xff, tt.remote, tt.trusted); !errors.Is(err, ErrNoClientIP) {
			t.Errorf("ClientIP(%q, %q, %d) = %q, %v; want ErrNoClientIP", tt.xff, tt.remote, tt.trusted, got, err)
		}
	}
}
`

export const lesson: Lesson = {
  id: 'b6-traffic-reverse-proxies',
  moduleId: 'b6-m4-traffic',
  title: 'Reverse proxies',
  minutes: 14,
  glossary: ['sd-reverse-proxy', 'sd-l4-vs-l7', 'sd-tls', 'sd-load-balancer', 'sd-connection-draining'],
  objectives: [
    'List what a reverse proxy in front of a Go service does: TLS termination, routing, buffering, timeouts, retries and health checks',
    'Set and trust X-Forwarded-For / -Host / -Proto correctly, and extract the real client IP safely',
    'Build a path-routing reverse proxy in Go with httputil.ReverseProxy and a Rewrite function',
    'Avoid the classic proxy bugs: retried POSTs, missing upstream keepalive, timeouts in the wrong order',
  ],
  skills: ['cloud', 'networking'],
  intro: md(
    "Almost no production Go service accepts connections straight from the internet. In front of it sits a **reverse proxy**: nginx, Envoy, HAProxy, Caddy, a cloud load balancer, or the ingress controller of a Kubernetes cluster. Clients think they are talking to your service; in fact they talk to the proxy, which opens its own connection to one of your instances and relays the request.",
    "That extra hop buys a lot: one place to terminate TLS, route `/api` and `/` to different services, absorb slow clients, enforce timeouts, retry a failed instance, and hide how many instances exist. It also changes what your service sees: the TCP peer is now the proxy, the scheme may be plain HTTP, and the client's real address arrives in a header that a client can forge. This lesson covers both sides.",
  ),
  analogy: md(
    "A reverse proxy is a hotel **front desk**. Guests (clients) never walk into the kitchen or the laundry; they ask the desk, which knows which department handles what (routing), checks their key card (TLS, auth), writes the room number on every request slip it passes back (X-Forwarded-For), and if the laundry does not answer the phone, tries the other laundry room (retries to another upstream). A *forward* proxy is the opposite: a concierge who runs errands to the outside world on the guest's behalf.",
  ),
  visual: {
    spec: { kind: 'cloud', props: { scenario: 'reverse-proxy' } },
    caption: md(
      "Simulation (model). nginx in front of two Go backends, shown as sequence diagrams next to the real config. Switch modes: TLS termination and routing (with an HTTP-to-HTTPS redirect and a static file), how `X-Forwarded-For` is appended and parsed from the right (try a forged header), upstream keepalive, response buffering for a slow client, failover to the next upstream (and why a POST is not retried), and passive vs active health checks.",
    ),
  },
  moreVisuals: [
    {
      spec: { kind: 'net', props: { scenario: 'tls-handshake' } },
      caption: md("Simulation (model). The TLS 1.3 handshake the proxy performs on behalf of every backend. Terminating TLS at the proxy keeps certificates and handshake CPU in one place; the proxy-to-backend hop is then plain HTTP inside the network, or re-encrypted (mTLS) when the network is not trusted."),
    },
  ],
  internals: md(
    "### What the proxy does to each request",
    "1. **Accept and terminate TLS** with the certificate for the requested host (SNI).\n2. **Route**: choose an upstream by host, path, header or method.\n3. **Rewrite the request**: remove hop-by-hop headers (`Connection`, `Keep-Alive`, `Transfer-Encoding`, `Upgrade` and anything named in `Connection`; RFC 9110 §7.6.1), set the upstream `Host` (or keep the client's), append forwarding headers.\n4. **Pick an instance** (round robin, least connections, hashing) among the healthy ones, reusing a pooled upstream connection when possible.\n5. **Relay the response**, often buffering it so a slow client does not hold a backend connection open.\n6. **On failure** (connection refused, timeout, a 502/503) optionally try the next instance, then return `502 Bad Gateway` or `504 Gateway Timeout` to the client.",
    "### Forwarding headers",
    "- `X-Forwarded-For`: a comma-separated list; each proxy **appends** the address it received the connection from. `X-Forwarded-Proto` (`http`/`https`) and `X-Forwarded-Host` (the original `Host`) complete the picture. RFC 7239 standardizes the same information in one `Forwarded` header, but the `X-` versions remain the most widely used.\n- Anything a client sends can be forged, including a whole `X-Forwarded-For` list. Only the entries appended by proxies **you** run are trustworthy, so you parse from the **right**: skip one entry per trusted proxy hop and take the next. Taking the left-most entry lets any client choose its own IP for rate limiting, audit logs and geo rules.",
    "### The nginx view",
    fence(`upstream orders {
    server 10.0.1.11:8080 max_fails=3 fail_timeout=10s;
    server 10.0.1.12:8080 max_fails=3 fail_timeout=10s;
    keepalive 32;                          # pool of idle upstream connections
}

server {
    listen 443 ssl;
    server_name shop.example.com;
    ssl_certificate     /etc/nginx/tls/fullchain.pem;
    ssl_certificate_key /etc/nginx/tls/privkey.pem;

    location /api/ {
        proxy_pass http://orders/;         # trailing slash: /api/x -> /x
        proxy_http_version 1.1;            # default is 1.0: no keepalive
        proxy_set_header Connection "";
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_connect_timeout 2s;
        proxy_read_timeout 30s;
        proxy_next_upstream error timeout http_502 http_503;
    }
}`, 'nginx'),
    "Details that matter: `proxy_pass` with a URI part (`http://orders/`) replaces the matched location prefix, without one it passes the path unchanged; `proxy_http_version` defaults to 1.0, so upstream keepalive needs `1.1` and an empty `Connection` header; `proxy_buffering` is on by default; and `proxy_next_upstream` does not retry non-idempotent methods (POST, PATCH, LOCK) once the request was sent to an upstream unless you add `non_idempotent`.",
    "### The Go view: httputil.ReverseProxy",
    "The standard library ships a production-grade reverse proxy. Configure it with a **`Rewrite`** function: before it runs, the proxy has already removed hop-by-hop headers and any client-supplied `Forwarded`/`X-Forwarded-*` headers from the outbound request. `ProxyRequest.SetURL` points the request at the upstream (and sets the upstream `Host`); `SetXForwarded` sets `X-Forwarded-For`, `-Host` and `-Proto` from the actual connection. The older `Director` hook is deprecated since Go 1.26 because hop-by-hop header removal happens after it runs and can delete what it added; `NewSingleHostReverseProxy` still uses it and passes client-sent `X-Forwarded-*` headers through. Upstream errors go to `ErrorHandler` (default: log and `502`).",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'One proxy, two services, static files',
        design: {
          nodes: [
            { id: 'client', kind: 'client', label: 'Browser', x: 90, y: 300 },
            { id: 'proxy', kind: 'reverse-proxy', label: 'nginx', x: 360, y: 300, replicas: 2, config: { tls: 'terminates (shop.example.com)', '/api/': 'orders (prefix stripped)', '/': 'static files', keepalive: 32 } },
            { id: 'orders', kind: 'go-service', label: 'orders', x: 680, y: 200, replicas: 2, config: { trusts: 'X-Forwarded-For from 1 hop', readiness: 'GET /readyz' } },
            { id: 'static', kind: 'object-storage', label: 'Static assets', x: 680, y: 430 },
            { id: 'db', kind: 'postgres', label: 'PostgreSQL', x: 910, y: 200 },
          ],
          edges: [
            { id: 'e1', from: 'client', to: 'proxy', protocol: 'https' },
            { id: 'e2', from: 'proxy', to: 'orders', protocol: 'http', label: '/api/* (pooled connections)' },
            { id: 'e3', from: 'proxy', to: 'static', protocol: 'http', label: '/*' },
            { id: 'e4', from: 'orders', to: 'db', protocol: 'sql' },
          ],
          flows: [
            {
              id: 'f1',
              name: 'GET /api/orders/7',
              steps: [
                { edge: 'e1', note: 'TLS terminates at the proxy; X-Forwarded-Proto: https is recorded.' },
                { edge: 'e2', note: 'Prefix /api stripped, X-Forwarded-For appended, a pooled keepalive connection reused.' },
                { edge: 'e4' },
                { edge: 'e4', reverse: true },
                { edge: 'e2', reverse: true, note: 'Response buffered at the proxy, freeing the Go handler even if the client is slow.' },
                { edge: 'e1', reverse: true },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "Two proxy replicas remove the proxy as a single point of failure (behind DNS or a cloud load balancer). The Go service trusts exactly one proxy hop when reading the client IP, and its readiness endpoint is what active health checks hit.",
    ),
  },
  tradeoffs: md(
    "### Where to terminate TLS",
    "- **At the edge proxy only**: simplest certificate management, cheapest backends; traffic inside the network is plaintext, acceptable only inside a trusted network segment.\n- **Re-encrypt to backends / mTLS (often via a service mesh)**: protects against an attacker inside the network and authenticates services to each other; costs certificate distribution and some CPU and latency.\n- **TLS passthrough** (proxy routes on SNI without decrypting): end-to-end encryption, but the proxy can no longer route by path, add headers or see HTTP errors.",
    "### Which proxy",
    "nginx and HAProxy: mature, very fast, file-configured. Envoy: dynamic configuration via APIs, rich observability, the data plane of most service meshes and many Gateway API implementations. Caddy: automatic HTTPS, simple config. A Go `httputil.ReverseProxy`: when routing needs business logic (tenant lookup, auth decisions) and you want it in your own code and tests; you then own its performance and hardening.",
    "### Buffering",
    "Buffering protects backends from slow clients (a goroutine and connection per slow download otherwise) but adds memory/disk use at the proxy and breaks streaming responses (server-sent events, long polling) unless disabled for those routes.",
  ),
  example: {
    runnable: true,
    code: exampleCode,
    expectedOutput: `/api/orders/7   -> 200 api saw path=/orders/7 xff=127.0.0.1 xfh=shop.example.com xfp=http
/index.html     -> 200 web saw path=/index.html xff=127.0.0.1 xfh=shop.example.com xfp=http
/legacy/report  -> 502 upstream unavailable`,
  },
  walkthrough: [
    { lines: [13, 20], text: "Each backend is a real `httptest` server on loopback that echoes the path and forwarding headers it received, so we can see exactly what the proxy changed." },
    { lines: [22, 30], text: "The `Rewrite` hook builds the outbound request. `SetURL` points it at the upstream's scheme and host; we then overwrite the path with the prefix stripped (and clear `RawPath` so the escaped form does not disagree). `SetXForwarded` adds `X-Forwarded-For` (the real peer address), `-Host` (the client's `Host`) and `-Proto` (`http` here, `https` behind TLS)." },
    { lines: [31, 33], text: "`ErrorHandler` runs when the upstream cannot be reached. Without it, `ReverseProxy` logs the error and answers `502 Bad Gateway` with an empty body." },
    { lines: [41, 47], text: "A server that is closed immediately gives us an address where nothing listens: a crashed instance. The `ServeMux` routes by path prefix, like nginx `location` blocks; `/` is the catch-all." },
    { lines: [51, 54], text: "Each request claims `Host: shop.example.com` and carries a **forged** `X-Forwarded-For: 6.6.6.6`." },
    { lines: [55, 62], text: "In the output, the `/api` prefix is gone upstream, the forged header has been replaced by the real peer address `127.0.0.1` (Rewrite strips inbound `X-Forwarded-*`), and the dead upstream produces a clean 502 instead of a hung request." },
  ],
  failureExperiment: {
    spec: { kind: 'cloud', props: { scenario: 'reverse-proxy' } },
    instructions: md(
      "**In the simulation:**",
      "1. In the X-Forwarded-For mode, add a forged header and follow how nginx appends to it and how the backend must parse from the right. Which entry would a naive \"take the first one\" rate limiter use?\n2. In failover mode, make backend-1 fail and compare a GET with a POST: the GET is retried on backend-2, the POST is not (it may already have been processed). Then choose the slow-response failure and see the read timeout decide.",
      "**In the Go example (real execution):**",
      "1. Replace the `Rewrite` field with the deprecated style `Director: func(r *http.Request) { r.URL.Scheme = u.Scheme; r.URL.Host = u.Host }` (delete lines 25-30, keep the ErrorHandler). Run it: the upstream now sees `xff=6.6.6.6, 127.0.0.1` (the client's forged entry is kept and the real one appended), `xfh` and `xfp` are empty, and `/api` is no longer stripped.\n2. Restore the example and delete line 28. The output is unchanged here, but for a path with escaped characters such as `/api/a%2Fb`, `RawPath` would still carry the unstripped `/api/a%2Fb`: whenever you change `URL.Path`, keep `RawPath` consistent.",
    ),
  },
  production: md(
    "- **Timeouts, outside in**: client-facing timeouts at the proxy should be at least as long as the proxy's upstream timeouts, which should exceed your Go server's handler deadlines; otherwise the proxy gives up and returns 504 while the backend keeps working on a request nobody will read. Set `ReadHeaderTimeout` and `IdleTimeout` on the Go server, and make its idle timeout longer than the proxy's upstream keepalive timeout so the backend does not close a connection the proxy is about to reuse.\n- **Retries**: only retry idempotent requests, cap the attempts, and remember that a retry at the proxy multiplies with retries in the client and in your service.\n- **Health checks**: passive checks (`max_fails`) react to real traffic errors; active checks (Envoy, HAProxy, NGINX Plus, cloud load balancers) probe `/readyz` and remove instances before users see errors.\n- **Observability**: log the upstream address, upstream response time and status at the proxy, and propagate a request ID (or W3C `traceparent`) so proxy logs join with service traces.\n- **Limits**: request body size (`client_max_body_size`), header size and connection limits at the proxy are your first line of defence against abuse.",
  ),
  mistakes: [
    {
      title: 'Trusting the left-most X-Forwarded-For entry',
      wrong: `ip := strings.TrimSpace(strings.Split(r.Header.Get("X-Forwarded-For"), ",")[0])`,
      right: `// behind exactly one proxy you operate:
ip, err := ClientIP(r.Header.Get("X-Forwarded-For"), r.RemoteAddr, 1)`,
      explanation: "The left-most entry is whatever the client sent. Rate limits keyed on it can be bypassed by sending a random value per request, and audit logs record attacker-chosen addresses. Count your own proxy hops and parse from the right (exercise 2).",
    },
    {
      title: 'Retrying non-idempotent requests at the proxy',
      wrong: `proxy_next_upstream error timeout non_idempotent;`,
      right: `proxy_next_upstream error timeout http_502 http_503;   # GET/HEAD/PUT/DELETE...`,
      explanation: "A timeout does not mean the upstream did nothing: it may have charged the card and then been slow to answer. Retrying the POST on another instance charges twice. Retry only idempotent methods, or make the operation idempotent with an idempotency key (B4).",
    },
    {
      title: 'Prefix stripping with a bare TrimPrefix',
      wrong: `if strings.HasPrefix(r.URL.Path, "/api") { // also true for /apiv2/...
	r.URL.Path = strings.TrimPrefix(r.URL.Path, "/api") // "/apiv2/x" -> "v2/x"
	apiProxy.ServeHTTP(w, r)
}`,
      right: `p := r.URL.Path
if p == "/api" || strings.HasPrefix(p, "/api/") {
	p = strings.TrimPrefix(p, "/api")
	if p == "" {
		p = "/"
	}
	// ... proxy with p
}`,
      explanation: "`strings.TrimPrefix` does not care about path segment boundaries. Route on `/api/` (or check `path == prefix || HasPrefix(path, prefix+\"/\")`) before stripping, and make sure the result still starts with `/`.",
    },
    {
      title: 'No upstream keepalive',
      explanation: "With nginx's default `proxy_http_version 1.0`, every proxied request opens a new TCP connection to the backend: extra latency, CPU, and thousands of sockets in `TIME_WAIT` under load. Configure an `upstream` with `keepalive`, `proxy_http_version 1.1` and `proxy_set_header Connection \"\"`. Go's `ReverseProxy` reuses connections through its `Transport` automatically; tune `MaxIdleConnsPerHost` (default 2) for a busy single upstream.",
    },
  ],
  bestPractices: [
    "Terminate TLS at a proxy you operate; re-encrypt or use mTLS behind it when the internal network is not trusted.",
    "Overwrite (never pass through) forwarding headers at the edge, and read the client IP by counting trusted hops from the right.",
    "In Go, use `httputil.ReverseProxy` with `Rewrite`, `SetURL` and `SetXForwarded`; avoid the deprecated `Director`.",
    "Order timeouts from the outside in, retry only idempotent requests, and keep upstream connections alive.",
    "Run at least two proxy instances and health-check backends on a readiness endpoint.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: "A request passes client → nginx (yours) → Go service. nginx uses `$proxy_add_x_forwarded_for`. The client sent `X-Forwarded-For: 10.0.0.1`. The Go service receives `X-Forwarded-For: 10.0.0.1, 198.51.100.7`. What is the client's real IP?",
      options: ['10.0.0.1', '198.51.100.7', 'The nginx address in RemoteAddr', 'Cannot be determined'],
      answer: 1,
      explanation: "nginx appended the address it actually received the connection from: `198.51.100.7`. Everything left of it came from the client and can be forged. With one trusted hop, the right-most entry is the client.",
    },
    {
      kind: 'predict',
      prompt: "A proxy strips its route prefix with `strings.TrimPrefix`. What does this print?",
      code: `package main

import (
	"fmt"
	"strings"
)

func main() {
	for _, p := range []string{"/api/users", "/api", "/apiv2/users"} {
		fmt.Printf("%q\\n", strings.TrimPrefix(p, "/api"))
	}
}
`,
      answer: `"/users"
""
"v2/users"`,
      explanation: "`TrimPrefix` works on bytes, not path segments: `/api` becomes an empty path and `/apiv2/users` becomes `v2/users`, which is not even an absolute path. Match on segment boundaries first and map an empty result to `/`.",
    },
    {
      kind: 'findbug',
      prompt: "This handler builds the proxy for a multi-tenant API. Clients can make the upstream see any client IP they like. Which line is responsible?",
      code: `func newProxy(target *url.URL) *httputil.ReverseProxy {
	return &httputil.ReverseProxy{
		Rewrite: func(pr *httputil.ProxyRequest) {
			pr.SetURL(target)
			pr.Out.Header["X-Forwarded-For"] = pr.In.Header["X-Forwarded-For"]
			pr.SetXForwarded()
		},
	}
}`,
      bugLines: [5],
      explanation: "Copying the inbound header makes `SetXForwarded` append to the client-supplied list, so the upstream sees the forged entries first. That is right only when this proxy sits behind another trusted proxy (and then the upstream must still parse from the right). At the edge, let `Rewrite` drop inbound forwarding headers and call `SetXForwarded` alone.",
    },
    {
      kind: 'mcq',
      prompt: "nginx returns `504 Gateway Timeout` after 30 s, but your Go service logs show the same requests completing successfully after 45 s. What should you change?",
      options: [
        'Nothing: the client got an answer',
        'Make the timeouts consistent: give the handler a deadline shorter than the proxy\'s read timeout (or raise the proxy timeout), so work is not done for responses nobody receives',
        'Turn off proxy_buffering',
        'Switch to HTTP/2 between nginx and the service',
      ],
      answer: 1,
      explanation: "The proxy gave up at 30 s, so every second the backend spent after that was wasted (and a client retry adds more load). Propagate deadlines: the handler's context deadline should be shorter than the proxy timeout, which should fit within the client's timeout.",
    },
  ],
  exercises: [
    {
      id: 'b6-proxy-ex1',
      title: 'A prefix-stripping reverse proxy',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement `NewPrefixProxy(prefix, target)` with `httputil.ReverseProxy` and a `Rewrite` function:",
        "- Only paths equal to `prefix` or starting with `prefix + \"/\"` are proxied; anything else gets `404` (`http.NotFound`).\n- Strip the prefix: `/api/orders/7` → `/orders/7`, `/api` and `/api/` → `/`.\n- Keep the query string and the client's `Host` header (like nginx `proxy_set_header Host $host`).\n- Set `X-Forwarded-For`, `-Host` and `-Proto` from the real connection; a client-sent `X-Forwarded-For` must not reach the upstream.",
        "Tests run a real upstream and proxy with `httptest` and check what the upstream receives.",
      ),
      starter: proxyStarter,
      solution: proxySolution,
      hints: [
        "In `Rewrite`: `pr.SetURL(target)`, then `pr.Out.Host = pr.In.Host`.",
        "`SetURL` joins paths; overwrite `pr.Out.URL.Path` afterwards (and set `RawPath` to `\"\"`). Copy `pr.In.URL.RawQuery` to `pr.Out.URL.RawQuery`.",
        "Inbound `X-Forwarded-*` headers are already removed before `Rewrite` runs; just call `pr.SetXForwarded()`.",
      ],
      check: { type: 'test', testCode: proxyTest },
      expectedOutputDescription: "`go test` passes `TestStripsPrefixAndForwards`, `TestDropsForgedXFF` and `TestOtherPaths404`.",
    },
    {
      id: 'b6-proxy-ex2',
      title: 'The real client IP behind N proxies',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "Implement `ClientIP(xff, remoteAddr, trusted)`. Build the chain: the `X-Forwarded-For` entries (comma-separated, spaces trimmed) followed by the host part of `remoteAddr`. Each of the `trusted` proxies you operate appended one entry, so the client is `chain[len(chain)-1-trusted]`.",
        "Return an error wrapping `ErrNoClientIP` when `trusted` is negative, the chain is too short (someone bypassed your proxy), `remoteAddr` is not `host:port`, or the chosen entry is not a valid IP (`net.ParseIP`). IPv6 must work (`[fd00::5]:41000`).",
      ),
      starter: ipStarter,
      solution: ipSolution,
      hints: [
        "`net.SplitHostPort` handles both `10.0.0.5:41000` and `[fd00::5]:41000`.",
        "An empty header contributes no entries: check `strings.TrimSpace(xff) != \"\"` before splitting.",
        "Compute the index first, then check bounds, then validate with `net.ParseIP`.",
      ],
      check: { type: 'test', testCode: ipTest },
      expectedOutputDescription: "`go test` passes `TestClientIP` and `TestClientIPErrors`.",
    },
  ],
  realWorld: md(
    "- **Documented behaviour**: the nginx `ngx_http_proxy_module` reference documents the defaults used above (`proxy_http_version 1.0`, buffering on, `proxy_next_upstream` not retrying non-idempotent requests by default) and how `proxy_pass` with a URI replaces the location prefix.\n- **Go standard library**: the `httputil.ReverseProxy` docs describe `Rewrite`, the removal of inbound forwarding headers, `SetXForwarded`, and why `Director` is deprecated.\n- **Standards**: RFC 7239 defines the `Forwarded` header; RFC 9110 defines hop-by-hop handling via the `Connection` header; MDN's `X-Forwarded-For` page explains the right-most-trusted parsing rule and the spoofing risk.\n- **Common pattern**: many platforms chain several proxies (CDN → cloud load balancer → ingress controller → sidecar), so services configure the number of trusted hops or a list of trusted proxy CIDRs rather than guessing.",
  ),
  goConnection: {
    lessons: ['l5-net-http-handlers', 'l5-net-http-server-config', 'l5-routing-servemux', 'l5-middleware-essentials', 'l7-communication-resilience'],
    note: md(
      "A Go reverse proxy is an ordinary `http.Handler`: `httputil.ReverseProxy` plugs into a `ServeMux` or middleware chain like any other handler, and is tested with `httptest` servers on loopback. Server timeouts (`ReadHeaderTimeout`, `IdleTimeout`) and `http.Transport` pooling (`MaxIdleConnsPerHost`) from Level 5 are the same knobs a proxy tunes.",
    ),
  },
  summary: [
    'A reverse proxy terminates TLS, routes, rewrites headers, pools upstream connections, buffers responses, enforces timeouts and retries.',
    'Proxies append to X-Forwarded-For; only entries added by your own proxies are trustworthy, so parse from the right by trusted hop count.',
    'In Go use httputil.ReverseProxy with Rewrite (SetURL, SetXForwarded); inbound forwarding headers are dropped for you. Director is deprecated.',
    'Retry only idempotent requests; order timeouts so the backend gives up before the proxy, and the proxy before the client.',
    'nginx needs proxy_http_version 1.1 and an upstream keepalive pool to reuse backend connections.',
  ],
  furtherReading: [
    { title: 'nginx: ngx_http_proxy_module', url: 'https://nginx.org/en/docs/http/ngx_http_proxy_module.html', kind: 'official' },
    { title: 'Go: httputil.ReverseProxy', url: 'https://pkg.go.dev/net/http/httputil#ReverseProxy', kind: 'package' },
    { title: 'RFC 7239: Forwarded HTTP Extension', url: 'https://www.rfc-editor.org/rfc/rfc7239', kind: 'spec' },
    { title: 'MDN: X-Forwarded-For', url: 'https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/X-Forwarded-For', kind: 'official' },
    { title: 'RFC 9110 §7.6.1: Connection (hop-by-hop headers)', url: 'https://www.rfc-editor.org/rfc/rfc9110#section-7.6.1', kind: 'spec' },
  ],
  thinking: {
    model:
      'A reverse proxy is a doorman who speaks for the backend: it answers the client, opens its own conversation with the backend, and must decide what to pass along, what to rewrite, and when to give up. Every header it forwards is a claim, so trust only claims your own doormen made.',
    questions: [
      'Which hops between the client and this service are ours, and how many?',
      'Which forwarding headers does each hop add or overwrite, and which do we trust?',
      'Is this request idempotent, so a retry at the proxy is safe?',
      'Are timeouts ordered so the backend gives up before the proxy, and the proxy before the client?',
      'Is the proxy reusing upstream connections, or opening a new one per request?',
    ],
    approach: [
      'Map the hops and count trusted proxies; parse X-Forwarded-For from the right by that count.',
      'In Go, use httputil.ReverseProxy with Rewrite, SetURL and SetXForwarded, so client-sent forwarding headers are not trusted.',
      'Allow retries only for idempotent methods or requests carrying idempotency keys.',
      'Set timeouts from the inside out: backend deadline less than proxy timeout less than client timeout.',
      'Enable upstream keep-alive pools and watch connection counts on the backend.',
    ],
    rulesOfThumb: [
      'The left-most X-Forwarded-For entry is whatever the client wanted it to be.',
      'Never let a proxy retry a POST without an idempotency key.',
      'Strip path prefixes on segment boundaries, not as raw string prefixes.',
      'No upstream keep-alive means a TCP and TLS handshake per request and port exhaustion under load.',
    ],
    misconceptions: [
      {
        myth: "X-Forwarded-For tells you the client's real IP.",
        reality: 'Only the entries appended by your own proxies are reliable; earlier ones can be forged.',
      },
      {
        myth: 'Proxy retries make the system more reliable.',
        reality: 'Retrying non-idempotent requests can double side effects, and retrying under overload multiplies load.',
      },
    ],
    models: ['think-like-an-attacker', 'boundaries-and-contracts', 'assume-it-happens-twice'],
  },
}
