import type { Lesson } from '../../../../types/content.ts'
import { fence, md } from './md.ts'

const exampleCode = `package main

import (
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
)

// l4Balancer imitates a ClusterIP: it picks a backend per TCP CONNECTION
// (round robin here) and then just copies bytes. It never sees requests.
func l4Balancer(backends []string) net.Listener {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		panic(err)
	}
	go func() {
		for i := 0; ; i++ {
			c, err := ln.Accept()
			if err != nil {
				return
			}
			b, err := net.Dial("tcp", backends[i%len(backends)])
			if err != nil {
				c.Close()
				continue
			}
			go func() { io.Copy(b, c); b.Close() }()
			go func() { io.Copy(c, b); c.Close() }()
		}
	}()
	return ln
}

func get(client *http.Client, url string) string {
	resp, err := client.Get(url)
	if err != nil {
		return "error"
	}
	defer resp.Body.Close()
	b, _ := io.ReadAll(resp.Body)
	return string(b)
}

func main() {
	var addrs []string
	for _, name := range []string{"pod-a", "pod-b", "pod-c"} {
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			io.WriteString(w, name)
		}))
		defer srv.Close()
		addrs = append(addrs, srv.Listener.Addr().String())
	}

	// Server-side discovery: one virtual address, balanced per connection.
	vip := l4Balancer(addrs)
	defer vip.Close()
	client := &http.Client{} // keep-alive on, like almost every real client
	var hits []string
	for range 6 {
		hits = append(hits, get(client, "http://"+vip.Addr().String()+"/"))
	}
	fmt.Println("via virtual IP, keep-alive:", strings.Join(hits, " "))

	// Client-side discovery: resolve all endpoints (a headless Service
	// returns one A record per ready pod) and balance per REQUEST.
	hits = hits[:0]
	for i := range 6 {
		hits = append(hits, get(client, "http://"+addrs[i%len(addrs)]+"/"))
	}
	fmt.Println("client-side round robin:   ", strings.Join(hits, " "))
}
`

const rrStarter = `package main

import (
	"errors"
	"fmt"
	"sync"
)

var ErrNoEndpoints = errors.New("no ready endpoints")

type Endpoint struct {
	Addr  string
	Ready bool
}

// RoundRobin is a client-side load balancer over the endpoints a discovery
// source (a headless Service, an EndpointSlice watch, a registry) reports.
// It is safe for concurrent use.
type RoundRobin struct {
	mu    sync.Mutex
	addrs []string
	next  int
}

// Update replaces the endpoint set. Only Ready endpoints are kept, in the
// given order, and the next call to Next starts again at the first of them.
func (b *RoundRobin) Update(eps []Endpoint) {
	// TODO: keep only ready endpoints; reset the cursor.
}

// Next returns the next ready endpoint in round-robin order, or
// ErrNoEndpoints when there is none.
func (b *RoundRobin) Next() (string, error) {
	// TODO
	return "", nil
}

func main() {
	var b RoundRobin
	b.Update([]Endpoint{{"10.244.1.7:8080", true}, {"10.244.2.4:8080", false}, {"10.244.3.9:8080", true}})
	for range 3 {
		fmt.Println(b.Next())
	}
}
`

const rrSolution = `package main

import (
	"errors"
	"fmt"
	"sync"
)

var ErrNoEndpoints = errors.New("no ready endpoints")

type Endpoint struct {
	Addr  string
	Ready bool
}

// RoundRobin is a client-side load balancer over the endpoints a discovery
// source (a headless Service, an EndpointSlice watch, a registry) reports.
// It is safe for concurrent use.
type RoundRobin struct {
	mu    sync.Mutex
	addrs []string
	next  int
}

// Update replaces the endpoint set. Only Ready endpoints are kept, in the
// given order, and the next call to Next starts again at the first of them.
func (b *RoundRobin) Update(eps []Endpoint) {
	var ready []string
	for _, e := range eps {
		if e.Ready {
			ready = append(ready, e.Addr)
		}
	}
	b.mu.Lock()
	b.addrs, b.next = ready, 0
	b.mu.Unlock()
}

// Next returns the next ready endpoint in round-robin order, or
// ErrNoEndpoints when there is none.
func (b *RoundRobin) Next() (string, error) {
	b.mu.Lock()
	defer b.mu.Unlock()
	if len(b.addrs) == 0 {
		return "", ErrNoEndpoints
	}
	a := b.addrs[b.next%len(b.addrs)]
	b.next++
	return a, nil
}

func main() {
	var b RoundRobin
	b.Update([]Endpoint{{"10.244.1.7:8080", true}, {"10.244.2.4:8080", false}, {"10.244.3.9:8080", true}})
	for range 3 {
		fmt.Println(b.Next())
	}
}
`

const rrTest = `package main

import (
	"errors"
	"sync"
	"testing"
)

func next(t *testing.T, b *RoundRobin, n int) []string {
	t.Helper()
	var out []string
	for range n {
		a, err := b.Next()
		if err != nil {
			t.Fatalf("Next: %v", err)
		}
		out = append(out, a)
	}
	return out
}

func equal(a, b []string) bool {
	if len(a) != len(b) {
		return false
	}
	for i := range a {
		if a[i] != b[i] {
			return false
		}
	}
	return true
}

func TestRoundRobin(t *testing.T) {
	var b RoundRobin
	if _, err := b.Next(); !errors.Is(err, ErrNoEndpoints) {
		t.Fatalf("Next on empty balancer: err = %v, want ErrNoEndpoints", err)
	}
	b.Update([]Endpoint{{"a", true}, {"b", false}, {"c", true}, {"d", true}})
	if got, want := next(t, &b, 7), []string{"a", "c", "d", "a", "c", "d", "a"}; !equal(got, want) {
		t.Fatalf("got %v, want %v (not-ready b must be skipped)", got, want)
	}
	// A pod became ready, another one is terminating.
	b.Update([]Endpoint{{"a", false}, {"b", true}, {"c", true}})
	if got, want := next(t, &b, 4), []string{"b", "c", "b", "c"}; !equal(got, want) {
		t.Fatalf("after Update got %v, want %v", got, want)
	}
	b.Update([]Endpoint{{"a", false}})
	if _, err := b.Next(); !errors.Is(err, ErrNoEndpoints) {
		t.Fatalf("no ready endpoints: err = %v, want ErrNoEndpoints", err)
	}
}

func TestConcurrentNextIsFair(t *testing.T) {
	var b RoundRobin
	b.Update([]Endpoint{{"a", true}, {"b", true}, {"c", true}})
	var mu sync.Mutex
	counts := map[string]int{}
	var wg sync.WaitGroup
	for range 10 {
		wg.Go(func() {
			for range 30 {
				a, err := b.Next()
				if err != nil {
					t.Error(err)
					return
				}
				mu.Lock()
				counts[a]++
				mu.Unlock()
			}
		})
	}
	wg.Wait()
	for _, a := range []string{"a", "b", "c"} {
		if counts[a] != 100 {
			t.Fatalf("counts = %v, want exactly 100 each (is Next safe for concurrent use?)", counts)
		}
	}
}
`

const searchStarter = `package main

import (
	"fmt"
	"strings"
)

// SearchList returns the fully qualified names (with a trailing dot) a stub
// resolver tries, in order, for name, given the resolv.conf search domains
// (written without trailing dots) and the ndots option:
//   - a name ending in "." is already absolute: try only it;
//   - a name with at least ndots dots is tried as-is FIRST, then with each
//     search domain appended;
//   - otherwise each search domain is tried first and the name as-is LAST.
func SearchList(name string, search []string, ndots int) []string {
	// TODO
	_ = strings.Count
	return []string{name + "."}
}

func main() {
	search := []string{"shop.svc.cluster.local", "svc.cluster.local", "cluster.local"}
	for _, n := range SearchList("api.example.com", search, 5) {
		fmt.Println(n)
	}
}
`

const searchSolution = `package main

import (
	"fmt"
	"strings"
)

// SearchList returns the fully qualified names (with a trailing dot) a stub
// resolver tries, in order, for name, given the resolv.conf search domains
// (written without trailing dots) and the ndots option:
//   - a name ending in "." is already absolute: try only it;
//   - a name with at least ndots dots is tried as-is FIRST, then with each
//     search domain appended;
//   - otherwise each search domain is tried first and the name as-is LAST.
func SearchList(name string, search []string, ndots int) []string {
	if strings.HasSuffix(name, ".") {
		return []string{name}
	}
	hasNdots := strings.Count(name, ".") >= ndots
	var out []string
	if hasNdots {
		out = append(out, name+".")
	}
	for _, s := range search {
		out = append(out, name+"."+s+".")
	}
	if !hasNdots {
		out = append(out, name+".")
	}
	return out
}

func main() {
	search := []string{"shop.svc.cluster.local", "svc.cluster.local", "cluster.local"}
	for _, n := range SearchList("api.example.com", search, 5) {
		fmt.Println(n)
	}
}
`

const searchTest = `package main

import (
	"slices"
	"testing"
)

var k8s = []string{"shop.svc.cluster.local", "svc.cluster.local", "cluster.local"}

func TestSearchList(t *testing.T) {
	tests := []struct {
		name   string
		search []string
		ndots  int
		want   []string
	}{
		{"orders", k8s, 5, []string{"orders.shop.svc.cluster.local.", "orders.svc.cluster.local.", "orders.cluster.local.", "orders."}},
		{"orders.payments", k8s, 5, []string{"orders.payments.shop.svc.cluster.local.", "orders.payments.svc.cluster.local.", "orders.payments.cluster.local.", "orders.payments."}},
		{"api.example.com", k8s, 5, []string{"api.example.com.shop.svc.cluster.local.", "api.example.com.svc.cluster.local.", "api.example.com.cluster.local.", "api.example.com."}},
		{"api.example.com.", k8s, 5, []string{"api.example.com."}},
		{"api.example.com", k8s, 2, []string{"api.example.com.", "api.example.com.shop.svc.cluster.local.", "api.example.com.svc.cluster.local.", "api.example.com.cluster.local."}},
		{"db", nil, 1, []string{"db."}},
		{"a.b", []string{"corp.example"}, 1, []string{"a.b.", "a.b.corp.example."}},
	}
	for _, tt := range tests {
		if got := SearchList(tt.name, tt.search, tt.ndots); !slices.Equal(got, tt.want) {
			t.Errorf("SearchList(%q, ndots=%d) =\\n  %q\\nwant\\n  %q", tt.name, tt.ndots, got, tt.want)
		}
	}
}
`

export const lesson: Lesson = {
  id: 'b6-traffic-service-discovery',
  moduleId: 'b6-m4-traffic',
  title: 'Service discovery',
  minutes: 14,
  glossary: ['sd-service-discovery', 'sd-k8s-service', 'sd-headless-service', 'sd-dns', 'sd-ndots', 'sd-service-mesh', 'sd-sidecar'],
  objectives: [
    'Explain how a pod finds another service through cluster DNS, search domains and ndots',
    'Compare server-side discovery (a virtual IP) with client-side discovery (headless Services, registries) and their load-balancing behaviour',
    'Explain why long-lived connections (HTTP keep-alive, gRPC) defeat per-connection balancing, and how to fix it',
    'Place service meshes and external registries in the picture and know what they add',
  ],
  skills: ['cloud', 'networking', 'distributed'],
  intro: md(
    "In a cluster, instances come and go all the time: rollouts replace pods, autoscalers add and remove them, nodes fail. Pod IPs are therefore useless as configuration. **Service discovery** is the mechanism that turns a stable *name* (`orders`) into the *current* set of healthy addresses, and decides who picks one of them: the network (server-side) or the caller (client-side).",
    "Kubernetes builds discovery in: every Service gets a DNS name, and the EndpointSlice controller keeps the list of ready pod IPs behind it up to date. Most of the time that just works. The interesting failures are at the edges: a DNS lookup that quietly makes four queries, a gRPC client whose traffic all lands on one pod, a cached IP that points at a pod deleted an hour ago.",
  ),
  analogy: md(
    "Server-side discovery is a **company switchboard**: you call one number and the operator connects you to whoever is free. Once connected, though, you stay on that line for the whole call: if you keep the line open all day, you talk to the same person all day. Client-side discovery is the **staff directory**: you look up everyone in the team yourself and decide whom to call each time, which spreads the load but means you must keep your copy of the directory current.",
  ),
  visual: {
    spec: { kind: 'cloud', props: { scenario: 'service-discovery' } },
    caption: md(
      "Simulation (model). Resolve names from a pod in namespace `shop` and watch the search list and `ndots:5` expand them into queries; compare the environment-variable method (which only sees Services that existed before the pod started); query a headless Service and get one A record per ready pod; and switch between server-side discovery (one virtual IP) and client-side discovery (the client picks a pod).",
    ),
  },
  moreVisuals: [
    {
      spec: { kind: 'net', props: { scenario: 'dns-resolution' } },
      caption: md("Simulation (model). The general DNS resolution path (stub, recursive resolver, root, TLD, authoritative) with TTL caching. Inside a cluster, CoreDNS answers `*.cluster.local` names itself from the Kubernetes API and forwards everything else upstream along this path."),
    },
    {
      spec: { kind: 'cloud', props: { scenario: 'services' } },
      caption: md("Simulation (model). Server-side discovery in Kubernetes: the ClusterIP is a virtual address; kube-proxy's rules on each node pick a ready endpoint per new **connection**."),
    },
  ],
  internals: md(
    "### Cluster DNS",
    "CoreDNS (the cluster DNS server) watches Services and EndpointSlices and answers:",
    "- `orders.shop.svc.cluster.local` → **A/AAAA record of the ClusterIP** for a normal Service.\n- For a **headless** Service (`clusterIP: None`) → **one A/AAAA record per ready pod**; with a StatefulSet each pod also gets a stable name such as `db-0.db.shop.svc.cluster.local`.\n- `_http._tcp.orders.shop.svc.cluster.local` → **SRV records** for named ports.\n- Anything else is forwarded to upstream resolvers.",
    "Each pod's `/etc/resolv.conf` makes short names work:",
    fence(`search shop.svc.cluster.local svc.cluster.local cluster.local
nameserver 10.96.0.10
options ndots:5`, 'text'),
    "A name with **fewer than `ndots` dots** is tried with each search domain first, and as-is last. So `orders` resolves on the first query (`orders.shop.svc.cluster.local.`), and `orders.payments` (Service `orders` in namespace `payments`) fails on the first candidate and succeeds on the second, `orders.payments.svc.cluster.local.`. But an external name like `api.example.com` (2 dots < 5) is tried as `api.example.com.shop.svc.cluster.local.`, `...svc.cluster.local.`, `...cluster.local.` and only then as `api.example.com.`: four lookups, each usually for both A and AAAA. Writing the name with a trailing dot (`api.example.com.`) makes it absolute and skips the search list. Go's pure-Go resolver follows the same rules (exercise 2 mirrors its logic).",
    "### Environment variables",
    "The kubelet also injects `ORDERS_SERVICE_HOST` and `ORDERS_SERVICE_PORT` for every Service in the namespace that **existed when the pod started**. Services created later are invisible until the pod restarts, which is why DNS is the recommended method.",
    "### Server-side vs client-side discovery",
    "- **Server-side** (ClusterIP, a cloud load balancer, a proxy): the client knows one address; the infrastructure picks a backend. In Kubernetes, kube-proxy chooses a backend when a **connection** is opened (randomly in iptables/nftables mode) and the connection then stays on that pod. Simple and language-agnostic.\n- **Client-side** (headless Service, a registry such as Consul or Eureka, or the EndpointSlice API itself): the client gets all endpoints and balances itself, per request, with its own policy (round robin, least-loaded, zone-aware). Better balancing and no extra hop, but every client library must implement it and keep the list fresh.\n- **Service mesh** (Istio, Linkerd, Cilium): a proxy next to every pod (or in the node) does client-side discovery and per-request balancing for the application, plus retries, mTLS and telemetry, without code changes. Cost: more moving parts, CPU and memory per pod, and some added latency.",
    "### The long-lived connection problem",
    "HTTP/1.1 keep-alive and especially HTTP/2 and gRPC reuse one connection for many requests. Behind a ClusterIP, that means a client sends **all** its requests to the pod it happened to connect to; new pods added by the autoscaler get no traffic from existing clients. Fixes: client-side balancing over a headless Service (gRPC's `round_robin` policy with a `dns:///` target), a mesh or L7 proxy that balances per request, or bounding connection lifetime (Go's `http.Server` can close idle connections; gRPC servers can set a maximum connection age) so clients periodically reconnect and re-spread.",
  ),
  tradeoffs: md(
    "- **ClusterIP + DNS**: zero client code, works for any TCP protocol; balancing per connection, so long-lived connections pin to pods.\n- **Headless + client-side balancing**: per-request balancing, no extra hop; the client must re-resolve or watch for changes, handle DNS TTLs and caching, and you need a library in every language.\n- **Registry (Consul, Eureka, cloud service registries)**: works across clusters, VMs and clouds and can carry metadata and health; another critical system to run, and registration/deregistration must be reliable.\n- **Service mesh**: per-request balancing, retries, mTLS and metrics for every language with no code; real operational and resource overhead, and a new layer to debug.",
    "For a handful of HTTP services, ClusterIP + DNS with sensible connection lifetimes is usually enough. gRPC-heavy systems need client-side balancing or a mesh. Multi-cluster or hybrid VM + Kubernetes estates are where registries and meshes earn their cost.",
  ),
  example: {
    runnable: true,
    code: exampleCode,
    expectedOutput: `via virtual IP, keep-alive: pod-a pod-a pod-a pod-a pod-a pod-a
client-side round robin:    pod-a pod-b pod-c pod-a pod-b pod-c`,
  },
  walkthrough: [
    { lines: [12, 35], text: "`l4Balancer` imitates what a ClusterIP does: for each new TCP connection it picks the next backend and then only copies bytes in both directions. Like kube-proxy, it never sees individual HTTP requests. (kube-proxy picks randomly rather than round robin; the effect on reused connections is the same.)" },
    { lines: [47, 55], text: "Three real HTTP servers on loopback play three ready pods of the same Service; each answers with its name." },
    { lines: [57, 65], text: "Six requests through the virtual address with a normal `http.Client`. The first request opens a connection that lands on `pod-a`; keep-alive reuses that connection for the next five, so **every** request hits `pod-a`. This is exactly what happens to gRPC and HTTP/2 clients behind a ClusterIP." },
    { lines: [67, 73], text: "Client-side discovery: the client knows all endpoint addresses (as a headless Service's DNS answer or an EndpointSlice watch would give it) and chooses one **per request**. The same keep-alive client now spreads evenly, keeping one connection per pod." },
  ],
  failureExperiment: {
    spec: { kind: 'cloud', props: { scenario: 'service-discovery' } },
    instructions: md(
      "**In the simulation:**",
      "1. Resolve `hello`, `hello.payments`, `hello.payments.svc.cluster.local` and `api.github.com`, and count the queries each one costs with `ndots:5`. Then resolve the absolute form `hello.payments.svc.cluster.local.` (trailing dot) and compare.\n2. In the env-var view, leave **create Service cache before the Pod** off and look for the `cache` Service's variables in the pod; then run the rollout restart and look again. In the headless view, untick a db pod's **Ready** box and resolve `db` again: it disappears from the answer.",
      "**In the Go example (real execution):**",
      "1. Replace line 60 with `client := &http.Client{Transport: &http.Transport{DisableKeepAlives: true}}`. Now the virtual-IP line also prints `pod-a pod-b pod-c pod-a pod-b pod-c`: every request opens a new connection and is balanced. Balance restored, but each request now pays a TCP (and in production, TLS) handshake, which is why disabling keep-alive is not the fix; per-request balancing is.\n2. Restore line 60 and imagine `pod-d` being added after the loop started: with the virtual IP it gets nothing until the client opens a new connection. What would make existing clients reconnect? (Hint: connection max age on the server, or client-side balancing that watches endpoints.)",
    ),
  },
  production: md(
    "- **External names**: write external hostnames fully qualified with a trailing dot, or lower `ndots` in the pod's `dnsConfig` (for example to 2), to avoid search-list query storms; NodeLocal DNSCache reduces load and latency on CoreDNS.\n- **Do not cache IPs forever**: resolve again when connecting. Go's resolver does not cache results, but your code might (a resolved IP stored at startup) and so might long-lived connection pools; bound connection lifetimes.\n- **gRPC**: use a headless Service with `dns:///orders.shop.svc.cluster.local:50051` and the `round_robin` load-balancing policy, or a mesh; set a server-side maximum connection age so clients re-resolve.\n- **Termination**: client-side balancers should drop endpoints that become not-ready or terminating (EndpointSlice conditions) quickly; DNS-based clients only learn about changes after re-resolving, so combine with retries on connection errors.\n- **Observability**: per-endpoint request counts reveal imbalance; CoreDNS metrics reveal NXDOMAIN storms from the search list.",
  ),
  mistakes: [
    {
      title: 'Resolving once at startup',
      wrong: `addrs, _ := net.LookupHost("orders-headless.shop.svc.cluster.local")
backends := addrs // used for the life of the process`,
      right: `// re-resolve periodically (respecting a short interval) or watch EndpointSlices,
// and Update the balancer with the fresh set`,
      explanation: "Pod IPs change on every rollout. A list resolved at startup points at deleted pods within hours and never includes new ones. Re-resolve on a timer, or use a balancer that watches the API, and retry connection errors on another endpoint.",
    },
    {
      title: 'gRPC through a ClusterIP and wondering why one pod is hot',
      explanation: "A gRPC client opens one HTTP/2 connection and multiplexes every call over it. kube-proxy balances that one connection, so all calls from that client hit one pod, and scaling out does not help existing clients. Use client-side balancing over a headless Service, a mesh, or server-side connection age limits.",
    },
    {
      title: 'Relying on Service environment variables',
      explanation: "`PAYMENTS_SERVICE_HOST` exists only if the `payments` Service was created before this pod started. Deploying both together makes the variable appear or not depending on ordering. Use the DNS name (`payments` or `payments.<namespace>`).",
    },
    {
      title: 'External lookups with ndots:5 and no trailing dot',
      explanation: "Every call to `api.stripe.com` first tries three cluster-internal suffixes, each for A and AAAA: several wasted queries per connection, extra latency, and load on CoreDNS that grows with traffic. Use `api.stripe.com.` or lower `ndots` for pods that mostly talk to external hosts.",
    },
  ],
  bestPractices: [
    "Address services by DNS name (`orders`, `orders.payments`), never by pod IP or env vars.",
    "Know your balancing granularity: per connection behind a ClusterIP, per request with client-side balancing or a mesh.",
    "For gRPC and other long-lived connections, use client-side balancing over a headless Service or a mesh, and cap connection age.",
    "Keep endpoint lists fresh (re-resolve or watch) and retry connection failures on another endpoint.",
    "Make external names absolute or lower ndots for pods that talk mostly to the outside.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: "A pod in namespace `shop` (default `ndots:5`) looks up `payments.billing`. What is the first name its resolver queries?",
      options: ['payments.billing.', 'payments.billing.shop.svc.cluster.local.', 'payments.billing.svc.cluster.local.', 'payments.shop.svc.cluster.local.'],
      answer: 1,
      explanation: "The name has 1 dot, fewer than 5, so the search domains are tried first, in order: `shop.svc.cluster.local` first (NXDOMAIN), then `svc.cluster.local`, which matches the Service `payments` in namespace `billing`.",
    },
    {
      kind: 'mcq',
      prompt: "A Deployment of a gRPC service is scaled from 3 to 6 pods because of high CPU, but the original 3 stay hot and the new ones are almost idle. Clients connect through a normal ClusterIP Service. Why?",
      options: [
        'The new pods failed their readiness probes',
        'kube-proxy balances connections, and the existing clients keep their long-lived HTTP/2 connections to the original pods',
        'DNS TTLs are too long',
        'The scheduler put all new pods on the same node',
      ],
      answer: 1,
      explanation: "The virtual IP balances at connection time. gRPC clients hold one connection open and multiplex all calls over it, so they keep talking to the pod they first reached. Only new connections can land on the new pods.",
    },
    {
      kind: 'findbug',
      prompt: "This client spreads requests over a headless Service. Hours after a rollout, every request fails. Which line is the bug?",
      code: `func newClient() *Client {
	ips, err := net.LookupHost("orders-headless.shop.svc.cluster.local")
	if err != nil {
		log.Fatal(err)
	}
	c := &Client{}
	c.balancer.Update(toEndpoints(ips))
	return c
}

func (c *Client) Do(req *http.Request) (*http.Response, error) {
	addr, err := c.balancer.Next()
	if err != nil {
		return nil, err
	}
	req.URL.Host = addr + ":8080"
	return http.DefaultClient.Do(req)
}`,
      bugLines: [2],
      explanation: "The endpoints are resolved once, when the client is created. After a rollout every pod has a new IP and the balancer only knows dead ones. Re-resolve periodically (or watch EndpointSlices) and call `Update` with the fresh set, and retry on connection errors.",
    },
    {
      kind: 'mcq',
      prompt: "Which discovery approach gives per-request load balancing, mTLS and retries for services written in four languages without changing their code?",
      options: ['ClusterIP Services with DNS', 'Headless Services with a client library per language', 'A service mesh with a proxy per pod (or per node)', 'Environment variables'],
      answer: 2,
      explanation: "A mesh moves discovery, balancing, retries and mTLS into proxies that sit in the data path, so application code does not change. The cost is the extra infrastructure and per-pod overhead.",
    },
  ],
  exercises: [
    {
      id: 'b6-discovery-ex1',
      title: 'A round-robin balancer over discovered endpoints',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Implement the client side of client-side discovery. `Update(eps)` receives the current endpoint list (as from a headless Service or an EndpointSlice watch) and keeps only `Ready` endpoints, in order, resetting the cursor so the next `Next` returns the first of them. `Next()` returns endpoints in round-robin order, or `ErrNoEndpoints` when none is ready.",
        "`Next` and `Update` are called from many goroutines: the tests check that 300 concurrent calls over 3 endpoints give exactly 100 each.",
      ),
      starter: rrStarter,
      solution: rrSolution,
      hints: [
        "Filter into a new slice in `Update`, then assign it and reset `next` under the mutex.",
        "In `Next`, lock, check for an empty list, take `addrs[next%len(addrs)]`, increment `next`.",
      ],
      check: { type: 'test', testCode: rrTest },
      expectedOutputDescription: "`go test` passes `TestRoundRobin` and `TestConcurrentNextIsFair`.",
    },
    {
      id: 'b6-discovery-ex2',
      title: 'The resolver search list',
      kind: 'challenge',
      difficulty: 'easy',
      prompt: md(
        "Implement `SearchList(name, search, ndots)`: the fully qualified names (each ending in `.`) a stub resolver queries, in order. A name ending in `.` is absolute and tried alone. A name with at least `ndots` dots is tried as-is first, then with each search domain. Otherwise the search domains come first and the bare name last. This is the logic in Go's own resolver (`net/dnsclient_unix.go`), minus its length checks.",
      ),
      starter: searchStarter,
      solution: searchSolution,
      hints: [
        "`strings.Count(name, \".\")` counts the dots; `strings.HasSuffix(name, \".\")` detects an absolute name.",
        "Build the list in three steps: maybe the bare name, then every `name + \".\" + domain + \".\"`, then maybe the bare name.",
      ],
      check: { type: 'test', testCode: searchTest },
      expectedOutputDescription: "`go test` passes `TestSearchList`.",
    },
  ],
  realWorld: md(
    "- **Kubernetes DNS**: the \"DNS for Services and Pods\" page documents the record types (A/AAAA for ClusterIP and headless Services, SRV for named ports), the pod `resolv.conf` with `ndots:5`, and `dnsConfig` for overriding it; the Service page documents headless Services and the environment-variable method's ordering caveat.\n- **gRPC**: the gRPC blog post \"gRPC Load Balancing\" explains why connection-level (L4) balancing fails for long-lived HTTP/2 connections and compares proxy and client-side balancing.\n- **Patterns**: microservices.io describes client-side and server-side discovery as named patterns; meshes such as Istio document their sidecar or ambient data planes that implement discovery and per-request balancing transparently.",
  ),
  goConnection: {
    lessons: ['l5-connection-pooling', 'l5-net-http-server-config', 'l4-mutex', 'l4-waitgroup-go', 'l7-grpc-basics', 'l7-communication-resilience'],
    note: md(
      "Go's `net` package has a pure-Go DNS resolver that reads `/etc/resolv.conf` (search, ndots) and does no caching of its own; `http.Transport` pools connections per host, which is precisely what pins traffic behind a virtual IP. The balancer exercise uses a `sync.Mutex` and the test uses `sync.WaitGroup.Go` (Go 1.25+). Level 7's gRPC lessons connect this to `grpc.NewClient` targets and load-balancing policies.",
    ),
  },
  summary: [
    'Service discovery maps a stable name to the current healthy endpoints; in Kubernetes, CoreDNS and EndpointSlices do this for every Service.',
    'Short names expand through the pod search list; ndots:5 makes external names cost several extra queries unless written with a trailing dot.',
    'Normal Services resolve to a ClusterIP (server-side, per-connection balancing); headless Services return pod IPs (client-side, per-request balancing).',
    'Long-lived connections (keep-alive, HTTP/2, gRPC) pin to one pod behind a ClusterIP; fix with client-side balancing, a mesh or connection age limits.',
    'Keep endpoint lists fresh, retry on another endpoint, and prefer DNS names over env vars and cached IPs.',
  ],
  furtherReading: [
    { title: 'Kubernetes docs: DNS for Services and Pods', url: 'https://kubernetes.io/docs/concepts/services-networking/dns-pod-service/', kind: 'official' },
    { title: 'Kubernetes docs: Headless Services', url: 'https://kubernetes.io/docs/concepts/services-networking/service/#headless-services', kind: 'official' },
    { title: 'Kubernetes docs: EndpointSlices', url: 'https://kubernetes.io/docs/concepts/services-networking/endpoint-slices/', kind: 'official' },
    { title: 'gRPC Load Balancing (gRPC blog)', url: 'https://grpc.io/blog/grpc-load-balancing/', kind: 'blog' },
    { title: 'Go net package: Name Resolution', url: 'https://pkg.go.dev/net#hdr-Name_Resolution', kind: 'package' },
    { title: 'resolv.conf(5) — Linux manual page', url: 'https://man7.org/linux/man-pages/man5/resolv.conf.5.html', kind: 'official' },
  ],
  thinking: {
    model:
      'Service discovery is a phone book that changes every minute. The name is stable, the numbers behind it are not, so the important question is how stale your copy of the page is and how long you keep calling a number that no longer answers.',
    questions: [
      'Does the client resolve the name per connection, or once at startup?',
      "Does the name resolve to one virtual IP or to every pod's IP?",
      'Are connections long-lived (HTTP/2, gRPC, keep-alive), so they stick to one backend?',
      'How quickly does the endpoint list update when pods come and go?',
      "How many DNS queries does an external name trigger with the pod's search list and ndots setting?",
    ],
    approach: [
      'Identify the Service type: ClusterIP balances per connection; headless returns pod IPs for client-side balancing.',
      'For long-lived connections, use client-side balancing over a headless Service, a mesh, or a maximum connection age.',
      "Resolve names at connection time and let the resolver's TTL govern caching; never cache IPs forever.",
      'Retry failed connections on a different endpoint, within the request deadline.',
      'Write external hostnames with a trailing dot or tune ndots to avoid wasted search-domain lookups.',
    ],
    rulesOfThumb: [
      'gRPC over a ClusterIP pins to one pod; plan for it.',
      'DNS names over environment variables, which only list Services that existed at pod start.',
      'A name is stable; an IP behind it is not.',
      'Measure DNS query volume; ndots:5 can multiply it several times for external names.',
    ],
    misconceptions: [
      {
        myth: 'A Kubernetes Service load-balances every request.',
        reality: 'A ClusterIP balances connections; requests on one long-lived connection all go to the same pod.',
      },
      {
        myth: 'Resolving the address once at startup is an optimization.',
        reality: 'Endpoints change with deploys and scaling; a cached IP eventually points at nothing or the wrong pod.',
      },
    ],
    models: ['clocks-lie', 'follow-one-request', 'what-if-it-fails'],
  },
}
