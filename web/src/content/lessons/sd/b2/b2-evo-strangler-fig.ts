import type { Lesson } from '../../../../types/content.ts'
import { fence, md } from './md.ts'

export const lesson: Lesson = {
  id: 'b2-evo-strangler-fig',
  moduleId: 'b2-m8-evolution',
  title: 'Incremental migration with the strangler fig',
  minutes: 14,
  glossary: ['sd-strangler-fig', 'sd-branch-by-abstraction', 'sd-parallel-run', 'sd-feature-flag', 'sd-anti-corruption-layer'],
  objectives: [
    'Explain the strangler fig pattern and why incremental replacement beats a big-bang rewrite in most cases',
    'Route traffic slice by slice from a legacy system to a new one through a facade (reverse proxy)',
    'Use branch by abstraction to replace a component inside one codebase without a long-lived branch',
    'Plan data, rollback and the final retirement of the legacy system',
  ],
  skills: ['architecture', 'backend', 'networking'],
  intro: md(
    "Sooner or later you need to replace a system that is still earning money: a monolith with a framework nobody wants to upgrade, or a module that must become its own service. The tempting plan is a **big-bang rewrite**: build the new system beside the old one, then switch over on one weekend. It delivers no value until the very end, has to chase a moving target (the old system keeps changing) and concentrates all the risk in one cut-over.",
    "The **strangler fig** pattern does the opposite. Put a **facade** (usually a reverse proxy or API gateway) in front of the legacy system, then move one slice of behaviour at a time (an endpoint, a page, a use case) to new code and flip the facade's routing for that slice. Each step is small, shipped to production and reversible. When nothing routes to the legacy system any more, you switch it off.",
    "Inside a single codebase the same idea is called **branch by abstraction**: introduce an interface in front of the component you want to replace, move callers onto it, build the new implementation behind it, switch, then delete the old one. All on the main branch.",
  ),
  analogy: md(
    "Martin Fowler named the pattern after strangler figs he saw in the Queensland rain forest: the fig starts as a vine in the branches of a host tree, grows roots down around it, and over years replaces it until the fig stands on its own where the tree used to be. At every moment there is a living tree; there is never a gap.",
    "Renovating a house room by room while you live in it is the everyday version. You never move out, each room is usable as soon as it is done, and if the new kitchen layout is a mistake you find out after one room, not after the whole house.",
  ),
  visual: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Before: every request goes to the legacy monolith',
        design: {
          nodes: [
            { id: 'client', kind: 'client', label: 'Browsers and apps', x: 110, y: 300 },
            { id: 'proxy', kind: 'reverse-proxy', label: 'Facade (reverse proxy)', x: 360, y: 300, replicas: 2, config: { routes: 'everything → legacy' } },
            { id: 'legacy', kind: 'go-service', label: 'Legacy monolith', x: 620, y: 300, replicas: 2, config: { owns: 'orders, invoices, users' } },
            { id: 'db', kind: 'postgres', label: 'Legacy database', x: 870, y: 300, replicas: 2 },
          ],
          edges: [
            { id: 'c-p', from: 'client', to: 'proxy', protocol: 'https' },
            { id: 'p-l', from: 'proxy', to: 'legacy', protocol: 'http' },
            { id: 'l-d', from: 'legacy', to: 'db', protocol: 'sql' },
          ],
          flows: [
            {
              id: 'get-order', name: 'GET /orders/42 (before)', steps: [
                { edge: 'c-p', note: 'clients only know the facade address' },
                { edge: 'p-l', note: 'no migrated prefixes yet' },
                { edge: 'l-d' },
                { edge: 'l-d', reverse: true },
                { edge: 'p-l', reverse: true },
                { edge: 'c-p', reverse: true },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "Step zero of a strangler migration changes **nothing visible**: you put the facade in front of the legacy system and route everything to it. That step alone is worth shipping on its own, because it proves the facade adds no breakage (headers, cookies, timeouts, body sizes) before any real migration starts.",
    ),
  },
  internals: md(
    "### The three moves",
    "Fowler's [Strangler Fig](https://martinfowler.com/bliki/StranglerFigApplication.html) article and Microsoft's [Strangler Fig pattern](https://learn.microsoft.com/en-us/azure/architecture/patterns/strangler-fig) describe the same loop:",
    "1. **Intercept.** Put a facade in front of the legacy system: a reverse proxy, API gateway, or a routing layer inside the monolith. Clients only ever talk to the facade.\n2. **Replace a slice.** Pick a seam (one endpoint, one page, one message type), build it in the new system, and flip the facade's route for that slice. Keep the switch a configuration change so it can be reversed in seconds.\n3. **Retire.** When a slice has run cleanly in the new system for a while, delete the legacy code for it. When no routes point at the legacy system, switch it off.",
    "### Choosing slices",
    "Good first slices are **read-only**, have a clear boundary and are valuable enough to justify the setup work: a product page, an order-status endpoint. Paths are the easiest seam for HTTP systems, but you can also route by tenant, by user cohort (a percentage rollout keyed on a stable user id) or by message type on a queue.",
    "### Branch by abstraction",
    "Fowler's [BranchByAbstraction](https://martinfowler.com/bliki/BranchByAbstraction.html) (a term introduced by Paul Hammant) is the in-process version: (1) add an abstraction (a Go interface) in front of the component; (2) move every caller onto the abstraction; (3) write the new implementation behind it; (4) switch, often with a feature flag; (5) delete the old implementation and, if it no longer earns its keep, the abstraction. Every step is a small commit on the main branch, so there is no long-lived rewrite branch to merge.",
    "### The hard part is data",
    "Routing requests is easy; data is not. While both systems are live, someone must own each piece of data. Common options: the new service reads and writes the **legacy database** at first (fastest, but couples schemas); the legacy system **publishes changes** (events or change data capture) that the new service consumes into its own store; or **dual writes** from the facade or application (risky: the two writes are not atomic). Decide ownership per slice and write it down.",
  ),
  deepDive: md(
    "### Verifying a slice before you trust it",
    "- **Dark launch / shadow traffic:** the facade sends a copy of real read requests to the new system and discards its answers. You learn about load and errors without users seeing anything.\n- **Parallel run:** call both implementations and **compare** results, serving the legacy answer. GitHub's open-source [Scientist](https://github.com/github/scientist) library popularised this for refactoring critical paths (it is Ruby, but the idea is easy to write in Go).\n- **Canary by cohort:** route 1% of users (hash of a stable user id, never random per request) to the new slice, watch error rates and latency, then widen.",
    fence(`// Percentage rollout keyed on a stable id: the same user always lands on the same side.
func inRollout(userID string, percent uint32) bool {
	h := fnv.New32a()
	h.Write([]byte(userID))
	return h.Sum32()%100 < percent
}`),
    "### When the pattern does not fit",
    "If the system is small enough to rewrite in a few weeks, or nothing can be intercepted (a batch job with one giant entry point and no seams), the facade's overhead may not pay off. Fowler is explicit that the gradual approach has costs (the facade, temporary integration code, running two systems) that must be outweighed by the lower risk.",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'During: the facade routes /orders to the new service, the rest to legacy',
        design: {
          nodes: [
            { id: 'client', kind: 'client', label: 'Browsers and apps', x: 90, y: 300 },
            { id: 'proxy', kind: 'reverse-proxy', label: 'Facade (reverse proxy)', x: 300, y: 300, replicas: 2, config: { '/orders/*': 'orders service', '*': 'legacy' } },
            { id: 'legacy', kind: 'go-service', label: 'Legacy monolith', x: 560, y: 150, replicas: 2, config: { owns: 'invoices, users (orders code being deleted)' } },
            { id: 'ldb', kind: 'postgres', label: 'Legacy database', x: 850, y: 150, replicas: 2 },
            { id: 'orders', kind: 'microservice', label: 'Orders service (new)', x: 560, y: 450, replicas: 2 },
            { id: 'odb', kind: 'postgres', label: 'Orders database', x: 850, y: 450, replicas: 2 },
            { id: 'bus', kind: 'kafka', label: 'Kafka: legacy change events', x: 700, y: 300, replicas: 3 },
            { id: 'mon', kind: 'monitoring', label: 'Metrics by route and backend', x: 300, y: 520 },
          ],
          edges: [
            { id: 'c-p', from: 'client', to: 'proxy', protocol: 'https' },
            { id: 'p-l', from: 'proxy', to: 'legacy', protocol: 'http', label: 'everything else' },
            { id: 'p-o', from: 'proxy', to: 'orders', protocol: 'http', label: '/orders/*' },
            { id: 'l-d', from: 'legacy', to: 'ldb', protocol: 'sql' },
            { id: 'o-d', from: 'orders', to: 'odb', protocol: 'sql' },
            { id: 'l-k', from: 'legacy', to: 'bus', protocol: 'kafka', async: true, label: 'customer changes' },
            { id: 'o-k', from: 'orders', to: 'bus', protocol: 'kafka', role: 'consume', label: 'consume customer changes' },
            { id: 'p-m', from: 'proxy', to: 'mon', protocol: 'otlp', async: true },
          ],
          flows: [
            {
              id: 'migrated', name: 'GET /orders/42 (migrated slice)', steps: [
                { edge: 'c-p', note: 'same URL as before; clients did not change' },
                { edge: 'p-o', note: 'prefix /orders matches a migrated route' },
                { edge: 'o-d', note: 'the new service owns order data' },
                { edge: 'o-d', reverse: true },
                { edge: 'p-o', reverse: true },
                { edge: 'c-p', reverse: true },
              ],
            },
            {
              id: 'legacy', name: 'GET /invoices/7 (not yet migrated)', steps: [
                { edge: 'c-p' },
                { edge: 'p-l', note: 'no migrated prefix matches → legacy' },
                { edge: 'l-d' },
                { edge: 'l-d', reverse: true },
                { edge: 'p-l', reverse: true },
                { edge: 'c-p', reverse: true },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "Play both flows. The client calls the same facade for both URLs; only the facade's routing table knows that `/orders` has moved. The orders service has its own database and learns about customer data the legacy system still owns through change events on Kafka. Metrics are split by route **and backend**, so you can compare error rates of the old and new implementation of the same endpoint. Rolling back a slice means removing one route.",
    ),
  },
  tradeoffs: md(
    "- **Strangler fig vs big-bang rewrite.** Strangler: value and feedback after the first slice, small reversible steps, the old system keeps working. Cost: a facade to run, temporary glue (data sync, translation), two systems to operate for months or years, and the discipline to actually finish. Big bang: no glue, but no value until cut-over, a moving target, and one huge risky switch. It can fit a small system with a hard deadline (e.g. a licence ending).\n- **Facade as a reverse proxy vs routing inside the monolith.** A proxy (nginx, Envoy, a Go `httputil.ReverseProxy`) needs no legacy code changes and can route to anything. Routing in the monolith can use richer context (the logged-in user, feature flags) but needs legacy deploys to change routes.\n- **Shared database during migration vs separate stores.** Sharing is quick and keeps data consistent, but couples the new service to the legacy schema, which you then cannot change. Separate stores with change events decouple them at the cost of eventual consistency and sync code.\n- **Branch by abstraction vs a long-lived branch.** Abstraction keeps everyone on trunk and every step deployable; it costs a temporary interface and some indirection. A long branch defers integration pain to one painful merge.",
    "Many strangler projects fail by **stalling**: the easy 80% moves and the hard 20% stays on the legacy system forever, so you now run both. Plan the retirement of the legacy system as an explicit goal with an owner.",
  ),
  example: {
    runnable: true,
    code: `package main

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

// Strangler is the facade in front of both systems. It owns the routing
// table for the whole migration; clients only ever see its address.
type Strangler struct {
	legacy, modern http.Handler

	mu       sync.RWMutex
	migrated []string // path prefixes already served by the new system
}

// Migrate moves a path prefix to the new system (a config change, not a deploy).
func (s *Strangler) Migrate(prefix string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.migrated = append(s.migrated, prefix)
}

func (s *Strangler) isMigrated(path string) bool {
	s.mu.RLock()
	defer s.mu.RUnlock()
	for _, p := range s.migrated {
		// Match whole segments: "/orders" covers "/orders/42" but not "/ordersummary".
		if path == p || strings.HasPrefix(path, p+"/") {
			return true
		}
	}
	return false
}

func (s *Strangler) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if s.isMigrated(r.URL.Path) {
		s.modern.ServeHTTP(w, r)
		return
	}
	s.legacy.ServeHTTP(w, r)
}

// backend fakes a whole system on loopback: it says who handled the request.
func backend(name string) *httptest.Server {
	return httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprintf(w, "%s handled %s %s", name, r.Method, r.URL.Path)
	}))
}

func proxyTo(rawURL string) http.Handler {
	u, err := url.Parse(rawURL)
	if err != nil {
		panic(err)
	}
	return httputil.NewSingleHostReverseProxy(u)
}

func show(c *http.Client, base string, paths []string) {
	for _, p := range paths {
		resp, err := c.Get(base + p)
		if err != nil {
			fmt.Println(p, "error:", err)
			continue
		}
		body, _ := io.ReadAll(resp.Body)
		resp.Body.Close()
		fmt.Printf("  %-14s -> %s\\n", p, body)
	}
}

func main() {
	legacy := backend("legacy")
	defer legacy.Close()
	orders := backend("orders-svc")
	defer orders.Close()

	facade := &Strangler{legacy: proxyTo(legacy.URL), modern: proxyTo(orders.URL)}
	front := httptest.NewServer(facade)
	defer front.Close()

	paths := []string{"/orders/42", "/ordersummary", "/invoices/7"}

	fmt.Println("phase 0: facade in place, nothing migrated")
	show(front.Client(), front.URL, paths)

	facade.Migrate("/orders")
	fmt.Println("phase 1: /orders served by the new service")
	show(front.Client(), front.URL, paths)

	facade.Migrate("/invoices")
	fmt.Println("phase 2: /invoices migrated too")
	show(front.Client(), front.URL, paths)
}`,
    expectedOutput: `phase 0: facade in place, nothing migrated
  /orders/42     -> legacy handled GET /orders/42
  /ordersummary  -> legacy handled GET /ordersummary
  /invoices/7    -> legacy handled GET /invoices/7
phase 1: /orders served by the new service
  /orders/42     -> orders-svc handled GET /orders/42
  /ordersummary  -> legacy handled GET /ordersummary
  /invoices/7    -> legacy handled GET /invoices/7
phase 2: /invoices migrated too
  /orders/42     -> orders-svc handled GET /orders/42
  /ordersummary  -> legacy handled GET /ordersummary
  /invoices/7    -> orders-svc handled GET /invoices/7`,
  },
  walkthrough: [
    { lines: [14, 21], text: "The **facade** holds both backends and the list of migrated prefixes. It is the only component that knows a migration is happening." },
    { lines: [23, 28], text: "`Migrate` changes routing at run time, guarded by a mutex because request goroutines read the table concurrently. In production this is a config reload or a feature flag, so moving (or rolling back) a slice needs no deploy." },
    { lines: [30, 40], text: "Prefix matching on **whole path segments**. A plain `strings.HasPrefix(path, \"/orders\")` would also capture `/ordersummary`, a different legacy feature that has not been migrated." },
    { lines: [42, 48], text: "`ServeHTTP` makes `*Strangler` an `http.Handler`: migrated paths go to the new system, everything else falls through to legacy." },
    { lines: [50, 63], text: "Two real HTTP servers on loopback stand in for the legacy system and the new orders service. `httputil.NewSingleHostReverseProxy` forwards the request unchanged, as nginx or Envoy would." },
    { lines: [78, 99], text: "Three phases of the migration against the same three URLs. Clients never change; only the facade's table does. Note `/ordersummary` stays on legacy throughout." },
  ],
  failureExperiment: {
    spec: { kind: 'cloud', props: { scenario: 'reverse-proxy' } },
    instructions: md(
      "**Experiment 1 (Go, real execution): the prefix bug.** In `isMigrated`, replace the condition with `strings.HasPrefix(path, p)`. Run again: in phase 1, `/ordersummary` is now served by `orders-svc`, which knows nothing about it. In production that is a 404 (or worse, a wrong answer) for a feature nobody meant to move. Route on segment boundaries, and keep a test listing every legacy path that must **not** move.",
      "**Experiment 2 (Go): rollback.** Make the orders backend fail: change `backend` so that when `name == \"orders-svc\"` it calls `http.Error(w, \"boom\", 500)`. Add a `Rollback(prefix string)` method that removes the prefix from `migrated`, call it after phase 1, and show the paths again. The same URLs are served by legacy again within one request. This is the property that makes each strangler step safe: undo is a routing change, not a redeploy.",
      "**Experiment 3 (simulation).** In the reverse proxy lab, watch how a proxy picks a backend per request and what the client sees when a backend is down. Ask: if the facade itself is a single instance, what did the migration just add to every request path?",
    ),
  },
  production: md(
    "- **The facade is now on every request path.** Run it with more than one replica, give it timeouts towards both backends, and load-test it before routing real traffic through it.\n- **Observability per backend:** tag metrics, logs and traces with the route *and* which system served it (a header such as `X-Served-By` helps). You need to compare old vs new for the same endpoint.\n- **Preserve the protocol:** cookies, auth headers, `Host`, client IP (`X-Forwarded-For`), body size limits and redirects all pass through the facade; test them in phase 0.\n- **Sessions and auth across both systems:** the new service must accept the legacy session or token, or the facade must translate. Users should not notice which side served them.\n- **Data ownership:** record which system owns each table during the migration (an ADR is a good place) and how changes flow between them.\n- **Delete aggressively:** once a slice has been stable, remove its legacy code and route. Dead legacy code that \"might be needed\" keeps the old system alive.",
  ),
  mistakes: [
    {
      title: 'Matching prefixes without a segment boundary',
      wrong: `if strings.HasPrefix(r.URL.Path, "/orders") { // also matches /ordersummary
	modern.ServeHTTP(w, r)
	return
}`,
      right: `if p := r.URL.Path; p == "/orders" || strings.HasPrefix(p, "/orders/") {
	modern.ServeHTTP(w, r)
	return
}`,
      explanation: "The facade silently moves features nobody migrated. Match whole segments, or register both `/orders` and `/orders/` on a Go `ServeMux`, whose patterns match whole segments (`/orders/` matches the subtree, never `/ordersummary`).",
    },
    {
      title: 'Migrating writes before reads',
      explanation: "Moving a write path first means two systems now change the same data, and every bug is a data-repair job. Start with read-only slices fed from the existing data, prove the new service under real load, and move writes once data ownership is decided.",
    },
    {
      title: 'A strangler without a finish line',
      explanation: "Teams move the easy slices, the hard ones (billing, reporting) stay on legacy, and the organisation runs two systems plus a facade indefinitely. Track the share of traffic and code still on legacy and plan its retirement explicitly.",
    },
    {
      title: 'Branch by abstraction on a long-lived branch',
      explanation: "The point of branch by abstraction is that every step lands on the main branch behind the interface (and often a flag). Doing the new implementation on a separate branch for months brings back the merge pain the technique exists to avoid.",
    },
  ],
  bestPractices: [
    "Ship the facade first with no routing changes, and prove it is transparent.",
    "Make each slice switch a configuration change that can be rolled back in seconds.",
    "Start with read-only, well-bounded slices; decide data ownership before moving writes.",
    "Compare old and new per endpoint with metrics labeled by backend; use shadow traffic or parallel runs for critical paths.",
    "Inside one codebase, use branch by abstraction on trunk instead of a rewrite branch.",
    "Delete legacy code and routes as soon as a slice is stable, and give retirement an owner and a date.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'What is the main reason to put a facade in front of the legacy system before migrating anything?',
      options: [
        'It makes the legacy system faster',
        'Clients keep one address while routing per slice can change, and be reversed, without client changes',
        'It removes the need to migrate data',
        'It lets you delete the legacy system immediately',
      ],
      answer: 1,
      explanation: "The facade decouples clients from where a feature is implemented. Moving or rolling back a slice is a routing change at the facade; no client needs to know.",
    },
    {
      kind: 'predict',
      prompt: 'This router uses a plain prefix check. What does it print?',
      code: `package main

import (
	"fmt"
	"strings"
)

func route(path string, migrated []string) string {
	for _, p := range migrated {
		if strings.HasPrefix(path, p) {
			return "new"
		}
	}
	return "legacy"
}

func main() {
	m := []string{"/orders", "/api/v2"}
	for _, p := range []string{"/orders/1", "/ordersummary", "/api/v1/users", "/api/v2users"} {
		fmt.Println(p, route(p, m))
	}
}`,
      answer: `/orders/1 new
/ordersummary new
/api/v1/users legacy
/api/v2users new`,
      explanation: "`HasPrefix` compares characters, not path segments, so `/ordersummary` and `/api/v2users` are misrouted to the new system. Compare with `p` exactly or with `p + \"/\"` as a prefix.",
    },
    {
      kind: 'findbug',
      prompt: 'Migrated requests are reaching **both** systems. Which line causes it?',
      code: `func (s *Strangler) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	for _, p := range s.migrated {
		if r.URL.Path == p || strings.HasPrefix(r.URL.Path, p+"/") {
			s.modern.ServeHTTP(w, r)
			break
		}
	}
	s.legacy.ServeHTTP(w, r)
}`,
      bugLines: [5],
      explanation: "`break` only leaves the loop, so execution continues to `s.legacy.ServeHTTP`: the legacy system also handles the request (a duplicate write for POSTs) and tries to write to a response that has already been sent. Use `return` after serving from the new system.",
    },
    {
      kind: 'mcq',
      prompt: 'You must replace the payment client library used by 40 call sites inside one Go monolith, without a long-lived branch. Which technique fits?',
      options: [
        'Strangler fig with a reverse proxy',
        'Branch by abstraction: an interface in front of the client, callers moved onto it, new implementation behind it, then switch and delete',
        'A big-bang rewrite of the payments module',
        'Dual writes to both payment providers',
      ],
      answer: 1,
      explanation: "The seam is inside the process, not at the HTTP edge, so a proxy cannot route it. An interface (the abstraction) gives you the same incremental, reversible switch on the main branch.",
    },
  ],
  exercises: [
    {
      id: 'b2-strangler-router',
      title: 'A strangler router',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Implement `NewStrangler(legacy, modern, migrated)`, the facade's router:",
        "- A request whose path **equals** a migrated prefix, or **continues it with `/`**, goes to `modern`. So `/orders` covers `/orders` and `/orders/42` but not `/ordersummary`.\n- Every other request goes to `legacy`.\n- Before forwarding, set the response header `X-Served-By` to `modern` or `legacy` so dashboards can tell the two apart.",
        "The tests send real requests through an `httptest` server, including a `POST` with a body that must reach the new handler intact.",
      ),
      starter: `package main

import (
	"fmt"
	"net/http"
)

// NewStrangler returns the facade's router.
//   - A request whose path equals a migrated prefix, or continues it with "/",
//     goes to modern ("/orders" covers "/orders" and "/orders/42", not "/ordersummary").
//   - Everything else goes to legacy.
//   - Before forwarding, set the response header X-Served-By to "modern" or "legacy".
func NewStrangler(legacy, modern http.Handler, migrated []string) http.Handler {
	// TODO: route migrated paths to modern; for now everything still goes to legacy.
	return legacy
}

func main() {
	fmt.Println("run the tests")
}`,
      solution: `package main

import (
	"fmt"
	"net/http"
	"strings"
)

// NewStrangler returns the facade's router.
//   - A request whose path equals a migrated prefix, or continues it with "/",
//     goes to modern ("/orders" covers "/orders" and "/orders/42", not "/ordersummary").
//   - Everything else goes to legacy.
//   - Before forwarding, set the response header X-Served-By to "modern" or "legacy".
func NewStrangler(legacy, modern http.Handler, migrated []string) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		for _, p := range migrated {
			if r.URL.Path == p || strings.HasPrefix(r.URL.Path, p+"/") {
				w.Header().Set("X-Served-By", "modern")
				modern.ServeHTTP(w, r)
				return
			}
		}
		w.Header().Set("X-Served-By", "legacy")
		legacy.ServeHTTP(w, r)
	})
}

func main() {
	fmt.Println("run the tests")
}`,
      hints: [
        "Return `http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { ... })`.",
        "Segment-aware match: `r.URL.Path == p || strings.HasPrefix(r.URL.Path, p+\"/\")`.",
        "Set the header with `w.Header().Set(...)` before calling the next handler's `ServeHTTP`, and `return` after serving from `modern`.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func named(name string) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		io.WriteString(w, name+" "+r.Method+" "+r.URL.Path+" "+string(body))
	})
}

func TestStranglerRoutes(t *testing.T) {
	h := NewStrangler(named("legacy"), named("modern"), []string{"/orders", "/api/v2/invoices"})
	srv := httptest.NewServer(h)
	defer srv.Close()

	tests := []struct {
		method, path, body string
		want, served       string
	}{
		{"GET", "/orders", "", "modern GET /orders ", "modern"},
		{"GET", "/orders/42", "", "modern GET /orders/42 ", "modern"},
		{"POST", "/orders/42/cancel", "why=dup", "modern POST /orders/42/cancel why=dup", "modern"},
		{"GET", "/ordersummary", "", "legacy GET /ordersummary ", "legacy"},
		{"GET", "/api/v2/invoices/9", "", "modern GET /api/v2/invoices/9 ", "modern"},
		{"GET", "/api/v2/invoices-old", "", "legacy GET /api/v2/invoices-old ", "legacy"},
		{"GET", "/users/me", "", "legacy GET /users/me ", "legacy"},
		{"GET", "/", "", "legacy GET / ", "legacy"},
	}
	for _, tc := range tests {
		t.Run(tc.method+" "+tc.path, func(t *testing.T) {
			req, _ := http.NewRequest(tc.method, srv.URL+tc.path, strings.NewReader(tc.body))
			resp, err := srv.Client().Do(req)
			if err != nil {
				t.Fatal(err)
			}
			defer resp.Body.Close()
			got, _ := io.ReadAll(resp.Body)
			if string(got) != tc.want {
				t.Errorf("body = %q, want %q", got, tc.want)
			}
			if s := resp.Header.Get("X-Served-By"); s != tc.served {
				t.Errorf("X-Served-By = %q, want %q", s, tc.served)
			}
		})
	}
}

func TestNothingMigrated(t *testing.T) {
	rec := httptest.NewRecorder()
	NewStrangler(named("legacy"), named("modern"), nil).ServeHTTP(rec, httptest.NewRequest("GET", "/orders/1", nil))
	if !strings.HasPrefix(rec.Body.String(), "legacy") || rec.Header().Get("X-Served-By") != "legacy" {
		t.Fatalf("with no migrated prefixes everything must go to legacy, got %q (X-Served-By %q)", rec.Body.String(), rec.Header().Get("X-Served-By"))
	}
}` },
      expectedOutputDescription: 'Migrated prefixes (on segment boundaries) reach the new handler with their method and body intact; everything else reaches legacy; every response says who served it.',
    },
  ],
  realWorld: md(
    "- Martin Fowler's [Strangler Fig](https://martinfowler.com/bliki/StranglerFigApplication.html) (revised in 2024) tells the origin of the name and argues for gradual replacement; his team's [Patterns of Legacy Displacement](https://martinfowler.com/articles/patterns-legacy-displacement/) collects the supporting patterns (event interception, legacy mimic, transitional architecture).\n- Microsoft's [Strangler Fig pattern](https://learn.microsoft.com/en-us/azure/architecture/patterns/strangler-fig) and AWS Prescriptive Guidance's [Strangler fig pattern](https://docs.aws.amazon.com/prescriptive-guidance/latest/cloud-design-patterns/strangler-fig.html) describe the facade (proxy) that routes requests to legacy or new code, the usual shape in cloud migrations.\n- A common generic shape: an nginx or Envoy proxy, or an API gateway, already in front of a monolith gains one route per migrated endpoint; the same gateway later becomes the permanent edge of the new services.",
  ),
  goConnection: {
    lessons: ['l3-http-handlers', 'l3-middleware-pattern', 'l3-routing-patterns', 'l3-http-testing-handlers', 'l2-interfaces', 'l7-deployment-strategies'],
    note: md(
      "A strangler facade in Go is an `http.Handler` that wraps two others, the same composition as middleware. `httputil.ReverseProxy` forwards to a remote system, and `httptest.NewServer` lets you test the whole routing table over loopback. Branch by abstraction is a Go interface introduced in front of the old component; Go's implicit interfaces mean the legacy type satisfies it without being edited, so the first step is a pure refactor.",
    ),
  },
  summary: [
    'A strangler fig migration replaces a live system slice by slice behind a facade, instead of a big-bang cut-over.',
    'Ship the facade first; then each slice is a reversible routing change.',
    'Route on whole path segments (or tenants, or stable user cohorts); test which paths must not move.',
    'Branch by abstraction is the in-process version: interface, move callers, new implementation, switch, delete.',
    'Data ownership during the migration is the hardest decision; start with read-only slices.',
    'Plan and track the retirement of the legacy system, or the migration stalls halfway.',
  ],
  furtherReading: [
    { title: 'Strangler Fig (Martin Fowler)', url: 'https://martinfowler.com/bliki/StranglerFigApplication.html', kind: 'blog' },
    { title: 'BranchByAbstraction (Martin Fowler)', url: 'https://martinfowler.com/bliki/BranchByAbstraction.html', kind: 'blog' },
    { title: 'Patterns of Legacy Displacement', url: 'https://martinfowler.com/articles/patterns-legacy-displacement/', kind: 'blog' },
    { title: 'Strangler Fig pattern (Azure Architecture Center)', url: 'https://learn.microsoft.com/en-us/azure/architecture/patterns/strangler-fig', kind: 'official' },
    { title: 'net/http/httputil (ReverseProxy)', url: 'https://pkg.go.dev/net/http/httputil', kind: 'package' },
  ],
  thinking: {
    model: 'Put a switch in front of the old system first, then move one small, reversible slice of traffic at a time until the old system serves nothing and can be switched off. The migration is a series of routing changes, not a launch day.',
    questions: [
      'Where can I put a facade that sees every request, without changing clients?',
      'Which slice is smallest, lowest risk, and teaches the most: ideally read-only?',
      'Who owns the data for this slice during the migration, and how do the two systems stay consistent?',
      'How do I roll this slice back, and how fast?',
      'What is the finish line, and who is tracking the legacy traffic left?',
    ],
    approach: [
      'Ship the facade with every route pointing at the legacy system, and prove it changes nothing.',
      'Rank slices by risk and value, and start with a read-only slice so data stays owned by the old system.',
      'Move each slice as a config change behind whole-segment or cohort routing, compare results, and keep the old path warm for rollback.',
      'Decide data ownership per slice before moving writes: one writer, with the other side reading a synchronised copy.',
      'Track the share of traffic still hitting legacy, and schedule its deletion as real work.',
    ],
    rulesOfThumb: [
      'Reads before writes; writes before data ownership changes.',
      'Route on whole path segments, tenants or stable user cohorts, never on raw string prefixes.',
      'Inside one codebase, use branch by abstraction on the main branch, not a long-lived feature branch.',
      'A big-bang rewrite is only reasonable when the old system is small enough to replace in weeks.',
    ],
    misconceptions: [
      { myth: 'Once the new system handles most traffic, the migration is basically done.', reality: 'The last slices hold the oddest behaviour and data; without a planned retirement, you run two systems indefinitely.' },
    ],
    models: ['simplest-thing-then-evolve', 'reversible-decisions', 'blast-radius'],
  },
}
