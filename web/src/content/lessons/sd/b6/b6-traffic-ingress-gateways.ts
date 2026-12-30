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
	"sync"
)

type Route struct {
	Host, Prefix string
	Upstream     http.Handler
}

// Gateway = routing (what an Ingress does) + API concerns (auth, quotas).
type Gateway struct {
	Routes []Route
	Keys   map[string]string // API key -> client id
	Quota  int               // requests per client (per window, simplified)
	mu     sync.Mutex
	used   map[string]int
}

func (g *Gateway) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	var route *Route
	for i, rt := range g.Routes {
		if r.Host == rt.Host && strings.HasPrefix(r.URL.Path, rt.Prefix) {
			route = &g.Routes[i]
			break
		}
	}
	if route == nil {
		http.Error(w, "no route", http.StatusNotFound)
		return
	}
	client, ok := g.Keys[r.Header.Get("X-API-Key")]
	if !ok {
		http.Error(w, "missing or invalid API key", http.StatusUnauthorized)
		return
	}
	g.mu.Lock()
	over := g.used[client] >= g.Quota
	if !over {
		g.used[client]++
	}
	g.mu.Unlock()
	if over {
		w.Header().Set("Retry-After", "60")
		http.Error(w, "quota exceeded", http.StatusTooManyRequests)
		return
	}
	out := r.Clone(r.Context())           // handlers must not modify r itself
	out.Header.Del("X-API-Key")           // the secret stops at the edge
	out.Header.Set("X-Client-Id", client) // upstreams trust the gateway
	route.Upstream.ServeHTTP(w, out)
}

func upstream(name string) (*httptest.Server, http.Handler) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprintf(w, "%s: %s client=%s key-leaked=%t", name, r.URL.Path,
			r.Header.Get("X-Client-Id"), r.Header.Get("X-API-Key") != "")
	}))
	u, _ := url.Parse(srv.URL)
	return srv, &httputil.ReverseProxy{Rewrite: func(pr *httputil.ProxyRequest) {
		pr.SetURL(u)
		pr.SetXForwarded()
	}}
}

func main() {
	ordersSrv, orders := upstream("orders")
	defer ordersSrv.Close()
	adminSrv, admin := upstream("admin")
	defer adminSrv.Close()

	gw := &Gateway{
		Routes: []Route{
			{Host: "api.example.com", Prefix: "/orders", Upstream: orders},
			{Host: "admin.example.com", Prefix: "/", Upstream: admin},
		},
		Keys:  map[string]string{"k-123": "alice", "k-456": "bob"},
		Quota: 2,
		used:  map[string]int{},
	}
	front := httptest.NewServer(gw)
	defer front.Close()

	calls := []struct{ host, path, key string }{
		{"api.example.com", "/orders/7", "k-123"},
		{"api.example.com", "/orders/8", ""},
		{"api.example.com", "/orders/9", "k-123"},
		{"api.example.com", "/orders/10", "k-123"},
		{"api.example.com", "/orders/10", "k-456"},
		{"admin.example.com", "/users", "k-456"},
		{"api.example.com", "/payments", "k-456"},
	}
	for _, c := range calls {
		req, _ := http.NewRequest("GET", front.URL+c.path, nil)
		req.Host = c.host
		if c.key != "" {
			req.Header.Set("X-API-Key", c.key)
		}
		resp, err := http.DefaultClient.Do(req)
		if err != nil {
			panic(err)
		}
		body, _ := io.ReadAll(resp.Body)
		resp.Body.Close()
		fmt.Printf("%s%s [%s] -> %d %s\\n", c.host, c.path, c.key, resp.StatusCode, strings.TrimSpace(string(body)))
	}
}
`

const matchStarter = `package main

import (
	"fmt"
	"strings"
)

type PathType string

const (
	Exact  PathType = "Exact"
	Prefix PathType = "Prefix"
)

type Path struct {
	Path    string
	Type    PathType
	Backend string
}

// HostMatches reports whether a request host matches an Ingress rule host.
// "" matches every host; "*.example.com" matches exactly one extra DNS label
// ("a.example.com" yes, "a.b.example.com" and "example.com" no); anything
// else must be equal.
func HostMatches(ruleHost, host string) bool {
	// TODO
	return ruleHost == host
}

func segments(p string) []string {
	var out []string
	for _, s := range strings.Split(p, "/") {
		if s != "" {
			out = append(out, s)
		}
	}
	return out
}

func prefixMatch(prefix, path string) bool {
	// TODO: compare segments(prefix) with segments(path) element by element.
	return strings.HasPrefix(path, prefix)
}

// MatchPath returns the backend for path following the Ingress rules:
// Exact matches the whole path (case-sensitive, trailing slash matters);
// Prefix matches element by element on "/"-separated segments (trailing
// slash ignored, "/" matches everything). The longest matching Path wins;
// on a tie, Exact beats Prefix. ok is false when nothing matches.
func MatchPath(paths []Path, path string) (backend string, ok bool) {
	// TODO: find every matching Path and keep the best one.
	for _, p := range paths {
		if p.Path == path {
			return p.Backend, true
		}
	}
	return "", false
}

func main() {
	paths := []Path{{"/", Prefix, "web"}, {"/api", Prefix, "api"}, {"/api/health", Exact, "health"}}
	fmt.Println(MatchPath(paths, "/api/orders"))
	fmt.Println(HostMatches("*.example.com", "shop.example.com"))
}
`

const matchSolution = `package main

import (
	"fmt"
	"strings"
)

type PathType string

const (
	Exact  PathType = "Exact"
	Prefix PathType = "Prefix"
)

type Path struct {
	Path    string
	Type    PathType
	Backend string
}

// HostMatches reports whether a request host matches an Ingress rule host.
// "" matches every host; "*.example.com" matches exactly one extra DNS label
// ("a.example.com" yes, "a.b.example.com" and "example.com" no); anything
// else must be equal.
func HostMatches(ruleHost, host string) bool {
	if ruleHost == "" {
		return true
	}
	if suffix, ok := strings.CutPrefix(ruleHost, "*"); ok {
		label, rest, found := strings.Cut(host, ".")
		return found && label != "" && "."+rest == suffix
	}
	return ruleHost == host
}

func segments(p string) []string {
	var out []string
	for _, s := range strings.Split(p, "/") {
		if s != "" {
			out = append(out, s)
		}
	}
	return out
}

func prefixMatch(prefix, path string) bool {
	ps, rs := segments(prefix), segments(path)
	if len(ps) > len(rs) {
		return false
	}
	for i := range ps {
		if ps[i] != rs[i] {
			return false
		}
	}
	return true
}

// MatchPath returns the backend for path following the Ingress rules:
// Exact matches the whole path (case-sensitive, trailing slash matters);
// Prefix matches element by element on "/"-separated segments (trailing
// slash ignored, "/" matches everything). The longest matching Path wins;
// on a tie, Exact beats Prefix. ok is false when nothing matches.
func MatchPath(paths []Path, path string) (backend string, ok bool) {
	var best *Path
	for i := range paths {
		p := &paths[i]
		var m bool
		switch p.Type {
		case Exact:
			m = p.Path == path
		case Prefix:
			m = prefixMatch(p.Path, path)
		}
		if !m {
			continue
		}
		if best == nil || len(p.Path) > len(best.Path) ||
			(len(p.Path) == len(best.Path) && p.Type == Exact && best.Type == Prefix) {
			best = p
		}
	}
	if best == nil {
		return "", false
	}
	return best.Backend, true
}

func main() {
	paths := []Path{{"/", Prefix, "web"}, {"/api", Prefix, "api"}, {"/api/health", Exact, "health"}}
	fmt.Println(MatchPath(paths, "/api/orders"))
	fmt.Println(HostMatches("*.example.com", "shop.example.com"))
}
`

const matchTest = `package main

import "testing"

func TestHostMatches(t *testing.T) {
	tests := []struct {
		rule, host string
		want       bool
	}{
		{"", "anything.test", true},
		{"shop.example.com", "shop.example.com", true},
		{"shop.example.com", "admin.example.com", false},
		{"*.example.com", "shop.example.com", true},
		{"*.example.com", "a.shop.example.com", false},
		{"*.example.com", "example.com", false},
		{"*.example.com", ".example.com", false},
	}
	for _, tt := range tests {
		if got := HostMatches(tt.rule, tt.host); got != tt.want {
			t.Errorf("HostMatches(%q, %q) = %v, want %v", tt.rule, tt.host, got, tt.want)
		}
	}
}

// Cases from the "Examples" table in the Kubernetes Ingress docs.
func TestMatchPath(t *testing.T) {
	tests := []struct {
		name  string
		paths []Path
		req   string
		want  string // "" = no match
	}{
		{"prefix root", []Path{{"/", Prefix, "a"}}, "/anything/here", "a"},
		{"exact equal", []Path{{"/foo", Exact, "a"}}, "/foo", "a"},
		{"exact no trailing slash", []Path{{"/foo", Exact, "a"}}, "/foo/", ""},
		{"exact trailing slash", []Path{{"/foo/", Exact, "a"}}, "/foo", ""},
		{"prefix equal", []Path{{"/foo", Prefix, "a"}}, "/foo", "a"},
		{"prefix with slash", []Path{{"/foo", Prefix, "a"}}, "/foo/", "a"},
		{"prefix slash ignored", []Path{{"/foo/", Prefix, "a"}}, "/foo", "a"},
		{"prefix segment", []Path{{"/aaa/bb", Prefix, "a"}}, "/aaa/bbb", ""},
		{"prefix deeper", []Path{{"/aaa/bbb", Prefix, "a"}}, "/aaa/bbb/ccc", "a"},
		{"prefix not substring", []Path{{"/aaa/bbb", Prefix, "a"}}, "/aaa/bbbxyz", ""},
		{"longest wins", []Path{{"/", Prefix, "root"}, {"/aaa", Prefix, "aaa"}}, "/aaa/ccc", "aaa"},
		{"longest wins any order", []Path{{"/aaa", Prefix, "aaa"}, {"/", Prefix, "root"}, {"/aaa/bbb", Prefix, "bbb"}}, "/aaa/bbb", "bbb"},
		{"exact beats prefix on tie", []Path{{"/foo", Prefix, "p"}, {"/foo", Exact, "e"}}, "/foo", "e"},
		{"exact beats prefix on tie, reversed", []Path{{"/foo", Exact, "e"}, {"/foo", Prefix, "p"}}, "/foo", "e"},
		{"case sensitive", []Path{{"/foo", Prefix, "a"}}, "/FOO", ""},
		{"no paths", nil, "/", ""},
	}
	for _, tt := range tests {
		got, ok := MatchPath(tt.paths, tt.req)
		if ok != (tt.want != "") || got != tt.want {
			t.Errorf("%s: MatchPath(%q) = %q, %v; want %q", tt.name, tt.req, got, ok, tt.want)
		}
	}
}
`

export const lesson: Lesson = {
  id: 'b6-traffic-ingress-gateways',
  moduleId: 'b6-m4-traffic',
  title: 'Ingress, Gateway API and API gateways',
  minutes: 14,
  glossary: ['sd-ingress', 'sd-gateway-api', 'sd-api-gateway', 'sd-reverse-proxy'],
  objectives: [
    'Explain how external HTTP traffic enters a Kubernetes cluster: LoadBalancer Service, ingress controller, Ingress rules',
    'Apply the Ingress host and path matching rules (Exact, Prefix, wildcards, precedence)',
    'Describe what Gateway API adds over Ingress: role-oriented resources, richer matching, traffic splitting',
    'Separate an API gateway\'s concerns (authentication, quotas, API keys, request shaping) from plain routing',
  ],
  skills: ['cloud', 'networking', 'architecture'],
  intro: md(
    "A Service of type `LoadBalancer` gives you one external IP per Service, which gets expensive and unmanageable as soon as you have a dozen services, and it routes at layer 4: it cannot look at a hostname or a path. What you usually want is one entry point that terminates TLS and sends `shop.example.com/api` to the API, `shop.example.com/` to the web front end and `admin.example.com` to the admin app.",
    "Kubernetes models that entry point declaratively. An **Ingress** (or its successor, the **Gateway API**) is a set of HTTP routing rules; an **ingress/gateway controller** (a reverse proxy such as Envoy, NGINX, HAProxy or a cloud load balancer, plus a controller that configures it) implements them. An **API gateway** goes further: it also knows about API clients, keys, quotas and authentication. This lesson separates the three.",
  ),
  analogy: md(
    "An Ingress is the **signpost at the entrance** of a business park: \"Shop: building A, Admin: building B\". The ingress controller is the **gatehouse** that actually reads the signpost and waves cars through. Gateway API turns the signpost into a proper **lease system**: the park owner runs the gate (Gateway), and each tenant manages their own sign (HTTPRoute) without touching anyone else's. An API gateway is a **reception desk** that also checks badges, counts visits per company, and turns people away when their quota for the day is used up.",
  ),
  visual: {
    spec: { kind: 'cloud', props: { scenario: 'ingress' } },
    caption: md(
      "Simulation (model). Send requests for different hosts and paths through an ingress controller: DNS points at the controller's load balancer, TLS is terminated with the certificate from a Secret (or fails for a host without one), and the rules pick a Service using the real Ingress semantics (Prefix matches whole path segments, the longest path wins, Exact beats Prefix on a tie). Requests that match no rule go to the default backend. The Gateway API equivalent is shown alongside.",
    ),
  },
  moreVisuals: [
    {
      spec: { kind: 'cloud', props: { scenario: 'services' } },
      caption: md("Simulation (model). Behind the ingress controller, each rule's backend is an ordinary Service: a stable virtual IP, an EndpointSlice of ready pods, and kube-proxy rules on every node. The controller is itself usually exposed with a single Service of type LoadBalancer."),
    },
  ],
  internals: md(
    "### Ingress (networking.k8s.io/v1)",
    fence(`apiVersion: networking.k8s.io/v1
kind: Ingress
metadata:
  name: shop
spec:
  ingressClassName: example-ingress     # which controller implements this
  tls:
    - hosts:
        - shop.example.com
      secretName: shop-example-tls      # kubernetes.io/tls Secret
  defaultBackend:
    service:
      name: not-found
      port:
        number: 80
  rules:
    - host: shop.example.com
      http:
        paths:
          - path: /api
            pathType: Prefix
            backend:
              service:
                name: api
                port:
                  number: 80
          - path: /
            pathType: Prefix
            backend:
              service:
                name: web
                port:
                  number: 80
    - host: "*.admin.example.com"
      http:
        paths:
          - path: /
            pathType: Prefix
            backend:
              service:
                name: admin
                port:
                  name: http`, 'yaml'),
    "Matching rules from the Ingress spec:",
    "- **Host**: exact, or a wildcard `*.example.com` that matches exactly **one** extra DNS label (`a.example.com`, not `a.b.example.com` nor `example.com`). A rule without `host` matches every host.\n- **pathType** is required. `Exact` matches the whole path, case-sensitively (`/foo` does not match `/foo/`). `Prefix` matches element by element on `/`-separated segments, ignoring a trailing slash: `/aaa/bbb` matches `/aaa/bbb/ccc` but not `/aaa/bbbxyz`. `ImplementationSpecific` leaves it to the controller.\n- **Precedence**: the longest matching path wins; on a tie, `Exact` beats `Prefix`. Requests that match nothing go to `defaultBackend` (or the controller's own default, usually a 404).\n- Anything beyond host/path/TLS (rewrites, timeouts, auth, rate limits, canaries) was historically done with **controller-specific annotations**, which are not portable between controllers. That limitation is why the Ingress API is now **frozen**: stable and supported, but getting no new features.",
    "### Gateway API (gateway.networking.k8s.io/v1)",
    "Gateway API splits the same job into role-oriented resources: a **GatewayClass** (installed by the infrastructure provider: which controller), a **Gateway** (owned by the platform team: listeners, ports, TLS certificates, which namespaces may attach routes) and **HTTPRoute**/**GRPCRoute** objects (owned by application teams: hostnames, matches, filters, backends). Features that were annotations are now typed fields: header, query-parameter and method matches; request/response header modification; URL rewrites and redirects; and weighted backends for traffic splitting.",
    fence(`apiVersion: gateway.networking.k8s.io/v1
kind: Gateway
metadata:
  name: web
  namespace: infra
spec:
  gatewayClassName: example-gateway-class
  listeners:
    - name: https
      protocol: HTTPS
      port: 443
      hostname: "*.example.com"
      tls:
        mode: Terminate
        certificateRefs:
          - name: wildcard-example-com
      allowedRoutes:
        namespaces:
          from: All
---
apiVersion: gateway.networking.k8s.io/v1
kind: HTTPRoute
metadata:
  name: shop
  namespace: shop
spec:
  parentRefs:
    - name: web
      namespace: infra
  hostnames:
    - shop.example.com
  rules:
    - matches:
        - path:
            type: PathPrefix
            value: /api
      filters:
        - type: URLRewrite
          urlRewrite:
            path:
              type: ReplacePrefixMatch
              replacePrefixMatch: /
      backendRefs:
        - name: api
          port: 80
          weight: 90
        - name: api-canary
          port: 80
          weight: 10
    - backendRefs:                      # no matches: defaults to PathPrefix /
        - name: web
          port: 80`, 'yaml'),
    "### API gateways",
    "An **API gateway** (Kong, Tyk, Apigee, AWS API Gateway, Azure API Management, or an Envoy-based gateway with policies) is a reverse proxy with an **API product** view: it authenticates callers (API keys, OAuth 2.0 / JWT validation), enforces per-client quotas and rate limits, transforms or validates requests, aggregates calls, publishes documentation and developer portals, and meters usage for billing. Inside the cluster, Gateway API implementations increasingly cover the routing half; the client-facing policy half is what distinguishes an API gateway.",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Edge: load balancer → gateway → services',
        design: {
          nodes: [
            { id: 'client', kind: 'client', label: 'Partners / apps', x: 70, y: 300 },
            { id: 'dns', kind: 'dns', label: 'DNS', x: 70, y: 110 },
            { id: 'lb', kind: 'load-balancer', label: 'Cloud LB (L4)', x: 250, y: 300, config: { listener: '443/TCP', target: 'gateway pods' } },
            { id: 'gw', kind: 'api-gateway', label: 'Gateway (Envoy)', x: 460, y: 300, replicas: 2, config: { tls: 'terminates *.example.com', auth: 'API key / JWT', quota: 'per client', routes: 'HTTPRoute per team' } },
            { id: 'orders', kind: 'go-service', label: 'orders', x: 720, y: 170, replicas: 3, config: { route: 'api.example.com/orders' } },
            { id: 'admin', kind: 'go-service', label: 'admin', x: 720, y: 430, replicas: 2, config: { route: 'admin.example.com/' } },
            { id: 'redis', kind: 'redis', label: 'Quota counters', x: 460, y: 500 },
          ],
          edges: [
            { id: 'e0', from: 'client', to: 'dns', protocol: 'udp', label: 'resolve api.example.com' },
            { id: 'e1', from: 'client', to: 'lb', protocol: 'https' },
            { id: 'e2', from: 'lb', to: 'gw', protocol: 'tcp', label: 'TLS passthrough to the gateway' },
            { id: 'e3', from: 'gw', to: 'orders', protocol: 'http', label: 'X-Client-Id added, key removed' },
            { id: 'e4', from: 'gw', to: 'admin', protocol: 'http' },
            { id: 'e5', from: 'gw', to: 'redis', protocol: 'redis', label: 'shared counters across replicas' },
          ],
          flows: [
            {
              id: 'f1',
              name: 'GET api.example.com/orders/7 with an API key',
              steps: [
                { edge: 'e0' },
                { edge: 'e0', reverse: true },
                { edge: 'e1' },
                { edge: 'e2', note: 'The L4 load balancer forwards TCP; TLS terminates at the gateway.' },
                { edge: 'e5', note: 'Quota check: increment the client\'s counter for this window.' },
                { edge: 'e5', reverse: true },
                { edge: 'e3', note: 'Host + path matched the orders route; the API key is replaced by a client id.' },
                { edge: 'e3', reverse: true },
                { edge: 'e2', reverse: true },
                { edge: 'e1', reverse: true },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "One cloud load balancer exposes the gateway; the gateway does HTTP routing for every team plus API-level policy. With several gateway replicas, per-client quotas need shared state (here Redis) or they become per-replica limits.",
    ),
  },
  tradeoffs: md(
    "- **Service type LoadBalancer per service**: simplest, works for any TCP/UDP protocol, no HTTP awareness; one cloud load balancer (and bill) per Service.\n- **Ingress**: one entry point, host/path routing and TLS, supported everywhere; anything more is controller-specific annotations, and the API will not grow.\n- **Gateway API**: portable advanced routing (header matches, weights, rewrites), clean separation between platform and app teams, cross-namespace attachment with explicit permission; newer, and feature support varies by implementation (check its conformance report).\n- **Dedicated API gateway**: client identity, quotas, monetization, developer portal and request transformation; another component in every request path (latency, cost, a critical dependency), and a temptation to put business logic where it is hard to test and version.",
    "A common split: Gateway API (or Ingress) for routing and TLS for all traffic, plus API-gateway policies only on the externally published API. Authentication that depends on business data (\"may this user see order 7?\") stays in the service.",
  ),
  example: {
    runnable: true,
    code: exampleCode,
    expectedOutput: `api.example.com/orders/7 [k-123] -> 200 orders: /orders/7 client=alice key-leaked=false
api.example.com/orders/8 [] -> 401 missing or invalid API key
api.example.com/orders/9 [k-123] -> 200 orders: /orders/9 client=alice key-leaked=false
api.example.com/orders/10 [k-123] -> 429 quota exceeded
api.example.com/orders/10 [k-456] -> 200 orders: /orders/10 client=bob key-leaked=false
admin.example.com/users [k-456] -> 200 admin: /users client=bob key-leaked=false
api.example.com/payments [k-456] -> 404 no route`,
  },
  walkthrough: [
    { lines: [14, 26], text: "A route is a host plus a path prefix pointing at an upstream: the Ingress part. The `Gateway` adds API concerns: a table of API keys to client ids and a per-client quota, guarded by a mutex because the HTTP server runs handlers concurrently." },
    { lines: [28, 39], text: "Routing first: the request's `Host` and path pick an upstream; no match is a 404 before any authentication work is done. (The exercise implements the real Ingress matching rules; a plain `HasPrefix` would also match `/ordersX`.)" },
    { lines: [40, 44], text: "Authentication: an unknown or missing key is rejected with 401 at the edge, so upstream services never see anonymous traffic." },
    { lines: [45, 55], text: "Quota: count requests per client and answer 429 with `Retry-After` once the budget is used. A real gateway counts per time window (B5 rate limiting) and keeps counters in shared storage when it runs several replicas." },
    { lines: [56, 59], text: "The request is cloned (handlers must not modify the request they were given), the secret API key is removed, and an identity header the upstreams can trust is added. Upstreams must accept that header **only** from the gateway (network policy or mTLS), or anyone could claim to be alice." },
    { lines: [62, 72], text: "Each upstream is a real loopback server behind an `httputil.ReverseProxy`, as in the previous lesson." },
    { lines: [92, 114], text: "The calls show each decision in order: routed and allowed, missing key (401), alice's second call, alice over quota (429), bob unaffected, host-based routing to admin, and a path with no route (404)." },
  ],
  failureExperiment: {
    spec: { kind: 'cloud', props: { scenario: 'ingress' } },
    instructions: md(
      "**In the simulation:**",
      "1. Request a host that has no TLS certificate configured, then one that matches no rule: compare a TLS failure (before any HTTP is seen) with a default-backend 404.\n2. Switch the `/api` rule between `Prefix` and `Exact` and send `/api`, `/api/orders` and `/apix` each time. Predict the backend before sending: with `Exact`, only `/api` itself reaches the API; with `Prefix`, `/api/orders` does too, but `/apix` never does, because segments, not characters, are compared.",
      "**In the Go example (real execution):**",
      "1. Change the quota on line 86 to `1` and predict the new output before running it. Then think about what happens if two gateway replicas each keep their own `used` map behind a load balancer: what limit does a client really get?\n2. Delete line 57 (`out.Header.Del(\"X-API-Key\")`): every upstream now prints `key-leaked=true`. Any upstream that logs headers now stores client credentials.",
    ),
  },
  production: md(
    "- **Controller choice**: the community `ingress-nginx` controller was retired by Kubernetes SIG Network (best-effort maintenance ended in March 2026); prefer a maintained Ingress controller or, for new work, a Gateway API implementation. Check an implementation's conformance and supported features before relying on them.\n- **Expose the edge with redundancy**: at least two gateway/controller replicas across zones behind one cloud load balancer, with a PodDisruptionBudget.\n- **Certificates**: automate issuance and renewal (cert-manager with ACME is the common choice) and alert on expiry.\n- **Limits at the edge**: request size, header size, timeouts and per-client rate limits belong in the gateway; keep them consistent with the service's own timeouts.\n- **Observability**: the gateway sees every request, so its access logs and metrics (per route: rate, errors, latency) are the best single view of user-facing health; propagate trace context.\n- **Trust boundary**: identity headers added by the gateway are only meaningful if services accept traffic from the gateway alone (NetworkPolicy, mTLS).",
  ),
  mistakes: [
    {
      title: 'Using Exact where Prefix was meant',
      wrong: `- path: /api
  pathType: Exact
  backend:
    service:
      name: api
      port:
        number: 80`,
      right: `- path: /api
  pathType: Prefix
  backend:
    service:
      name: api
      port:
        number: 80`,
      explanation: "`Exact` matches only `/api` itself, so `/api/orders` falls through to another rule or the default backend (a 404 from the wrong service). Use `Prefix` for subtrees; use `Exact` only for single endpoints you want to pin.",
    },
    {
      title: 'Relying on controller annotations for core behaviour',
      explanation: "Rewrites, timeouts, CORS, canary weights and auth configured through annotations like `nginx.ingress.kubernetes.io/...` work only with that controller, are not validated by the API server (a typo is silently ignored), and break on migration. Prefer Gateway API fields, or keep a list of every annotation you depend on and test it.",
    },
    {
      title: 'Per-replica quotas presented as global limits',
      explanation: "A gateway with 4 replicas, each allowing 100 requests per minute per client from an in-memory counter, really allows about 400, and the effective limit changes when the gateway scales. Use a shared counter store or a rate-limit service when the number matters (billing, abuse protection).",
    },
    {
      title: 'Doing authorization in the gateway only',
      explanation: "The gateway can verify *who* is calling (a valid key or token) and coarse permissions (scope `orders:read`). It cannot know whether this user owns order 7. Services must still enforce object-level authorization; otherwise any authenticated client can read everyone's data (OWASP API Security: broken object level authorization).",
    },
  ],
  bestPractices: [
    "One entry point per cluster (or per trust zone) with TLS termination and host/path routing; expose it with a single LoadBalancer Service.",
    "Use Gateway API for new routing work; keep Ingress resources simple and portable where they remain.",
    "Use Prefix for subtrees, Exact for single endpoints, and remember the precedence rules: longest path, then Exact over Prefix.",
    "Put client-facing policy (keys, quotas, token validation) at the gateway and business authorization in the services.",
    "Strip credentials at the edge, forward a verified identity, and make services accept that identity only from the gateway.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: "An Ingress has two rules for the same host: `path: /` with `pathType: Prefix` → `web`, and `path: /docs` with `pathType: Prefix` → `docs`. Where do `/docs/install` and `/docsearch` go?",
      options: ['Both to docs', '/docs/install to docs, /docsearch to web', 'Both to web, because / is listed first', '/docs/install to docs, /docsearch gets a 404'],
      answer: 1,
      explanation: "Prefix matching is by path segment: `/docs` matches `/docs/install` but not `/docsearch`. Among matches the longest path wins regardless of order, so `/docs/install` → docs. `/docsearch` matches only `/` → web.",
    },
    {
      kind: 'mcq',
      prompt: "What does Gateway API give you that a plain Ingress does not?",
      options: [
        'TLS termination',
        'Host-based routing',
        'Separate resources for platform and application teams, plus typed fields for header matching, rewrites and weighted traffic splitting',
        'The ability to route to a Service',
      ],
      answer: 2,
      explanation: "Ingress already does TLS, host and path routing to Services. Gateway API's additions are the role split (GatewayClass / Gateway / HTTPRoute) with explicit cross-namespace permissions, and portable typed features that used to require controller-specific annotations.",
    },
    {
      kind: 'findbug',
      prompt: "Requests to `https://shop.example.com/api/orders` return the web front end's 404 page. Which line is the bug?",
      code: `rules:
  - host: shop.example.com
    http:
      paths:
        - path: /api
          pathType: Exact
          backend:
            service:
              name: api
              port:
                number: 80
        - path: /
          pathType: Prefix
          backend:
            service:
              name: web
              port:
                number: 80`,
      bugLines: [6],
      explanation: "`Exact` matches only the path `/api`. `/api/orders` matches only the `/` Prefix rule and goes to `web`, whose router returns 404. Use `pathType: Prefix`.",
    },
    {
      kind: 'mcq',
      prompt: "Which of these belongs in the service rather than in the API gateway?",
      options: ['Rejecting requests without a valid API key', 'A per-client limit of 1,000 requests per hour', 'Checking that the caller owns the order it is asking for', 'Terminating TLS'],
      answer: 2,
      explanation: "Object-level authorization depends on business data that only the service has. Authentication, quotas and TLS are generic edge concerns that a gateway handles well.",
    },
  ],
  exercises: [
    {
      id: 'b6-ingress-ex1',
      title: 'Ingress host and path matching',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement the matching rules of the Kubernetes Ingress spec:",
        "- `HostMatches(ruleHost, host)`: an empty rule host matches everything; `*.example.com` matches exactly one extra label (`shop.example.com`, but not `a.shop.example.com`, `example.com` or `.example.com`); otherwise the hosts must be equal.\n- `MatchPath(paths, path)`: `Exact` compares the whole path (case-sensitive, so `/foo` ≠ `/foo/`); `Prefix` compares `/`-separated segments element by element, ignoring empty segments (so trailing slashes do not matter and `/` matches everything). The longest matching `Path` string wins; on equal length, `Exact` beats `Prefix`. Return `\"\", false` if nothing matches.",
        "The test cases come from the examples table in the Kubernetes Ingress documentation.",
      ),
      starter: matchStarter,
      solution: matchSolution,
      hints: [
        "`strings.CutPrefix(ruleHost, \"*\")` gives you the `.example.com` suffix; `strings.Cut(host, \".\")` splits off the first label.",
        "`segments` already splits a path and drops empty parts; a Prefix matches when the prefix's segments are a leading sub-slice of the path's segments.",
        "Keep a pointer to the best match so far and replace it when the new one is longer, or equally long and Exact while the best is Prefix.",
      ],
      check: { type: 'test', testCode: matchTest },
      expectedOutputDescription: "`go test` passes `TestHostMatches` and `TestMatchPath`.",
    },
  ],
  realWorld: md(
    "- **Kubernetes documentation**: the Ingress page defines the path types, the examples table used by the exercise, wildcard host rules and precedence, and states that the Ingress API is frozen in favour of Gateway API. The Gateway API page and the project site (gateway-api.sigs.k8s.io) describe the role-oriented resources and conformance levels.\n- **ingress-nginx retirement**: in November 2025 Kubernetes SIG Network and the Security Response Committee announced the retirement of the community ingress-nginx controller, with best-effort maintenance until March 2026, recommending migration to Gateway API or another controller (Kubernetes blog).\n- **API gateway pattern**: Chris Richardson's microservices.io describes the API gateway pattern (a single entry point that routes, composes and applies edge policies), and cloud providers offer managed versions (AWS API Gateway, Azure API Management, Google Apigee).",
  ),
  goConnection: {
    lessons: ['l5-routing-servemux', 'l5-middleware-essentials', 'l5-authn-middleware', 'l5-rate-limiting', 'l4-mutex'],
    note: md(
      "A small gateway is a Go `http.Handler` composed from the pieces of Level 5: routing (like `ServeMux` patterns, which also support host-qualified patterns such as `\"api.example.com/orders/\"`), authentication middleware, a rate limiter, and `httputil.ReverseProxy` for upstreams. Shared counters need a mutex or atomics because `net/http` serves requests concurrently. Many production gateways and ingress controllers (Traefik, Contour, Envoy Gateway's control plane) are written in Go.",
    ),
  },
  summary: [
    'Ingress = HTTP routing rules (host, path, TLS); an ingress controller (a reverse proxy) implements them behind one LoadBalancer Service.',
    'Path matching: Exact is whole-path; Prefix is segment-wise; longest path wins; Exact beats Prefix on a tie; wildcards match one DNS label.',
    'The Ingress API is frozen; Gateway API splits GatewayClass / Gateway / HTTPRoute by role and adds typed header matches, rewrites and weights.',
    'An API gateway adds client identity, quotas, transformations and metering on top of routing; business authorization stays in services.',
    'Strip credentials at the edge, forward a verified identity, and use shared counters when quotas must be global.',
  ],
  furtherReading: [
    { title: 'Kubernetes docs: Ingress', url: 'https://kubernetes.io/docs/concepts/services-networking/ingress/', kind: 'official' },
    { title: 'Kubernetes docs: Gateway API', url: 'https://kubernetes.io/docs/concepts/services-networking/gateway/', kind: 'official' },
    { title: 'Gateway API project', url: 'https://gateway-api.sigs.k8s.io/', kind: 'official' },
    { title: 'Kubernetes docs: Ingress Controllers', url: 'https://kubernetes.io/docs/concepts/services-networking/ingress-controllers/', kind: 'official' },
    { title: 'Ingress NGINX Retirement: What You Need to Know', url: 'https://kubernetes.io/blog/2025/11/11/ingress-nginx-retirement/', kind: 'blog' },
    { title: 'Pattern: API Gateway / Backends for Frontends', url: 'https://microservices.io/patterns/apigateway.html', kind: 'blog' },
  ],
  thinking: {
    model:
      'The edge is a sorting office with a security desk: routing rules decide which service gets each request, and the gateway checks who sent it and how much they may send. Keep the desk thin; decisions that need business data belong to the service behind it.',
    questions: [
      'Which host and path rules match this request, and which wins when several match?',
      'Are we relying on controller-specific annotations that another controller would ignore?',
      'Who authenticates the client, and what verified identity reaches the service?',
      'Are quotas and rate limits per replica or global, and which does the contract promise?',
      'What authorization still has to happen inside the service?',
    ],
    approach: [
      'Write routes with the precise match type: Exact for single endpoints, Prefix for subtrees, and test the overlaps.',
      'Prefer Gateway API resources for header matching, weighted splits and rewrites instead of annotations.',
      'Authenticate at the edge, strip client credentials, and forward a signed or trusted identity header.',
      'Use a shared counter store for quotas that must hold across gateway replicas.',
      'Keep resource-level authorization in each service, checked against the forwarded identity.',
    ],
    rulesOfThumb: [
      'Longest matching path wins; Exact beats Prefix on a tie.',
      'Annotations are not portable; anything core should be in the spec.',
      'N gateway replicas with local counters allow up to N times the limit.',
      'The gateway says who you are; the service decides what you may do.',
    ],
    misconceptions: [
      {
        myth: 'The API gateway handles all authorization.',
        reality: 'It can check coarse access, but decisions about specific resources need data only the service has.',
      },
      {
        myth: 'Prefix /api matches /apikeys.',
        reality: 'Ingress Prefix matching is segment-wise, so /api matches /api and /api/x but not /apikeys.',
      },
    ],
    models: ['boundaries-and-contracts', 'think-like-an-attacker', 'blast-radius'],
  },
}
