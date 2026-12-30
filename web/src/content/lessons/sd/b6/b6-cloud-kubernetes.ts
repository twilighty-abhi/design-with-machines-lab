import type { Lesson } from '../../../../types/content.ts'
import { fence, md } from './md.ts'

const exampleCode = `package main

import (
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
)

type Probes struct {
	ready atomic.Bool
}

// Healthz is the liveness probe: "is this process able to make progress?"
func (p *Probes) Healthz(w http.ResponseWriter, r *http.Request) {
	fmt.Fprintln(w, "ok")
}

// Readyz is the readiness probe: "should this pod receive traffic right now?"
func (p *Probes) Readyz(w http.ResponseWriter, r *http.Request) {
	if !p.ready.Load() {
		http.Error(w, "not ready", http.StatusServiceUnavailable)
		return
	}
	fmt.Fprintln(w, "ready")
}

func probe(base, path string) string {
	resp, err := http.Get(base + path)
	if err != nil {
		return "error"
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(resp.Body)
	return fmt.Sprintf("%d %s", resp.StatusCode, strings.TrimSpace(string(body)))
}

func main() {
	p := &Probes{}
	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", p.Healthz)
	mux.HandleFunc("GET /readyz", p.Readyz)
	srv := httptest.NewServer(mux)
	defer srv.Close()

	report := func(phase string) {
		live := probe(srv.URL, "/healthz")
		ready := probe(srv.URL, "/readyz")
		endpoints := "excluded"
		if strings.HasPrefix(ready, "200") {
			endpoints = "included"
		}
		fmt.Printf("%-9s liveness=%-6s readiness=%-13s endpoints=%s\\n", phase, live, ready, endpoints)
	}

	report("starting") // warming caches, connecting to the database...
	p.ready.Store(true)
	report("serving")
	p.ready.Store(false) // SIGTERM received: stop taking new traffic first
	report("draining")
}`

const probesStarter = `package main

import (
	"net/http"
	"sync/atomic"
)

// Probes serves Kubernetes health endpoints.
type Probes struct {
	ready atomic.Bool
}

// SetReady flips readiness (true after startup, false when draining).
func (p *Probes) SetReady(v bool) {
	// TODO
}

// Handler returns a mux with:
//   GET /healthz -> 200 "ok\\n" (always, while the process runs)
//   GET /readyz  -> 200 "ready\\n" when ready, otherwise 503 "not ready\\n"
func (p *Probes) Handler() http.Handler {
	mux := http.NewServeMux()
	// TODO: register both routes (GET only)
	return mux
}

func main() {}
`

const probesSolution = `package main

import (
	"fmt"
	"net/http"
	"sync/atomic"
)

// Probes serves Kubernetes health endpoints.
type Probes struct {
	ready atomic.Bool
}

// SetReady flips readiness (true after startup, false when draining).
func (p *Probes) SetReady(v bool) {
	p.ready.Store(v)
}

// Handler returns a mux with:
//   GET /healthz -> 200 "ok\\n" (always, while the process runs)
//   GET /readyz  -> 200 "ready\\n" when ready, otherwise 503 "not ready\\n"
func (p *Probes) Handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprintln(w, "ok")
	})
	mux.HandleFunc("GET /readyz", func(w http.ResponseWriter, r *http.Request) {
		if !p.ready.Load() {
			http.Error(w, "not ready", http.StatusServiceUnavailable)
			return
		}
		fmt.Fprintln(w, "ready")
	})
	return mux
}

func main() {}
`

const probesTest = `package main

import (
	"io"
	"net/http"
	"net/http/httptest"
	"testing"
)

func get(t *testing.T, method, url string) (int, string) {
	t.Helper()
	req, _ := http.NewRequest(method, url, nil)
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	b, _ := io.ReadAll(resp.Body)
	return resp.StatusCode, string(b)
}

func TestLifecycle(t *testing.T) {
	p := &Probes{}
	srv := httptest.NewServer(p.Handler())
	defer srv.Close()

	steps := []struct {
		name       string
		ready      bool
		liveCode   int
		readyCode  int
		readyBody  string
	}{
		{"starting", false, 200, 503, "not ready\\n"},
		{"serving", true, 200, 200, "ready\\n"},
		{"draining", false, 200, 503, "not ready\\n"},
	}
	for _, s := range steps {
		p.SetReady(s.ready)
		if code, body := get(t, "GET", srv.URL+"/healthz"); code != s.liveCode || body != "ok\\n" {
			t.Errorf("%s: /healthz = %d %q, want %d %q", s.name, code, body, s.liveCode, "ok\\n")
		}
		if code, body := get(t, "GET", srv.URL+"/readyz"); code != s.readyCode || body != s.readyBody {
			t.Errorf("%s: /readyz = %d %q, want %d %q", s.name, code, body, s.readyCode, s.readyBody)
		}
	}
}

func TestOnlyGET(t *testing.T) {
	p := &Probes{}
	p.SetReady(true)
	srv := httptest.NewServer(p.Handler())
	defer srv.Close()
	if code, _ := get(t, "POST", srv.URL+"/readyz"); code != http.StatusMethodNotAllowed {
		t.Errorf("POST /readyz = %d, want 405", code)
	}
}
`

const rolloutStarter = `package main

import (
	"fmt"
	"strconv"
	"strings"
)

// resolve turns "2" or "25%" into an absolute pod count for the given
// replica count, rounding percentages up (roundUp) or down.
func resolve(v string, replicas int, roundUp bool) (int, error) {
	// TODO
	_ = strconv.Atoi
	_ = strings.HasSuffix
	return 0, nil
}

// RolloutBounds returns the most pods that may exist and the fewest that
// must be available during a RollingUpdate of a Deployment.
func RolloutBounds(replicas int, maxSurge, maxUnavailable string) (maxPods, minAvailable int, err error) {
	// TODO
	return 0, 0, nil
}

func main() {
	fmt.Println(RolloutBounds(10, "25%", "25%"))
}
`

const rolloutSolution = `package main

import (
	"fmt"
	"strconv"
	"strings"
)

// resolve turns "2" or "25%" into an absolute pod count for the given
// replica count, rounding percentages up (roundUp) or down.
func resolve(v string, replicas int, roundUp bool) (int, error) {
	if pct, ok := strings.CutSuffix(v, "%"); ok {
		p, err := strconv.Atoi(pct)
		if err != nil || p < 0 {
			return 0, fmt.Errorf("invalid percentage %q", v)
		}
		n := p * replicas
		if roundUp {
			return (n + 99) / 100, nil
		}
		return n / 100, nil
	}
	n, err := strconv.Atoi(v)
	if err != nil || n < 0 {
		return 0, fmt.Errorf("invalid value %q", v)
	}
	return n, nil
}

// RolloutBounds returns the most pods that may exist and the fewest that
// must be available during a RollingUpdate of a Deployment.
func RolloutBounds(replicas int, maxSurge, maxUnavailable string) (maxPods, minAvailable int, err error) {
	surge, err := resolve(maxSurge, replicas, true)
	if err != nil {
		return 0, 0, err
	}
	unavailable, err := resolve(maxUnavailable, replicas, false)
	if err != nil {
		return 0, 0, err
	}
	if surge == 0 && unavailable == 0 {
		unavailable = 1 // otherwise the rollout could never make progress
	}
	return replicas + surge, replicas - unavailable, nil
}

func main() {
	fmt.Println(RolloutBounds(10, "25%", "25%"))
}
`

const rolloutTest = `package main

import "testing"

func TestRolloutBounds(t *testing.T) {
	tests := []struct {
		replicas            int
		surge, unavailable  string
		maxPods, minAvail   int
	}{
		{10, "25%", "25%", 13, 8}, // surge 2.5 -> 3 (up), unavailable 2.5 -> 2 (down)
		{3, "25%", "25%", 4, 3},   // surge 0.75 -> 1, unavailable 0.75 -> 0
		{3, "1", "0", 4, 3},
		{4, "0", "1", 4, 3},
		{3, "10%", "0%", 4, 3},
		{1, "0%", "0%", 1, 0},     // both 0: unavailable becomes 1
		{10, "30%", "30%", 13, 7},
	}
	for _, tt := range tests {
		maxPods, minAvail, err := RolloutBounds(tt.replicas, tt.surge, tt.unavailable)
		if err != nil || maxPods != tt.maxPods || minAvail != tt.minAvail {
			t.Errorf("RolloutBounds(%d, %q, %q) = %d, %d, %v; want %d, %d, nil",
				tt.replicas, tt.surge, tt.unavailable, maxPods, minAvail, err, tt.maxPods, tt.minAvail)
		}
	}
}

func TestRolloutBoundsInvalid(t *testing.T) {
	for _, v := range []string{"abc", "x%", "-1"} {
		if _, _, err := RolloutBounds(3, v, "0"); err == nil {
			t.Errorf("RolloutBounds(3, %q, \\"0\\") returned no error", v)
		}
	}
}
`

export const lesson: Lesson = {
  id: 'b6-cloud-kubernetes',
  moduleId: 'b6-m3-kubernetes',
  title: 'Kubernetes: pods, deployments and services',
  minutes: 55,
  glossary: ['sd-pod', 'sd-deployment', 'sd-k8s-service', 'sd-ingress', 'sd-probe', 'sd-reconciliation-loop'],
  objectives: [
    'Explain Kubernetes as a set of control loops reconciling desired state stored in the API server',
    'Describe pods, Deployments/ReplicaSets, Services, EndpointSlices and Ingress and how a request reaches a pod',
    'Configure liveness, readiness and startup probes correctly and implement them in Go',
    'Reason about rolling updates (maxSurge/maxUnavailable) and graceful pod termination',
    'Decide when Kubernetes is worth its operational cost and when it is overkill',
  ],
  skills: ['cloud', 'production'],
  intro: md(
    "Containers answer \"how do I package and isolate one process?\". Running a real service raises the next questions: which machine runs each copy, what restarts a crashed copy, how do other services find the copies that are alive, and how do you replace version 1.4 with 1.5 without dropping requests? **Kubernetes** is a system that answers those questions declaratively.",
    "You do not tell Kubernetes *what to do* (\"start a container on node 3\"). You tell it *what should be true* (\"3 replicas of `orders:1.5` should be running, reachable as `orders` on port 80\") by writing objects to its API. Independent **controllers** then keep comparing that **desired state** with the **actual state** and act to close the gap, forever. A crashed pod, a lost node or a new image version are all just differences to reconcile.",
    "This lesson covers the objects you meet on day one (Pod, Deployment, Service, Ingress), the control loop behind them, and the contract your Go service must honour: health endpoints that tell the truth and a clean shutdown.",
  ),
  analogy: md(
    "Kubernetes is a **thermostat**, not a light switch (the Kubernetes docs use the same image). You set a target temperature (desired state). The thermostat keeps measuring the room (actual state) and turns the heating on or off to close the gap. If someone opens a window, you do nothing: the loop notices and compensates.",
    "A **Service** is the company's switchboard number: callers dial one stable number, and the switchboard forwards to whichever employees are at their desks right now (ready pods). The **readiness probe** is each employee's \"available\" light; the **liveness probe** is the check that they are still conscious at all.",
  ),
  visual: {
    spec: { kind: 'cloud', props: { scenario: 'k8s-architecture' } },
    caption: md(
      "Simulation (model). The control plane (API server backed by etcd, scheduler, controller manager) stores and reconciles desired state; each node's kubelet runs the pods assigned to it. Delete a pod or take a node away and watch the ReplicaSet controller notice the difference and create a replacement, which the scheduler places on a healthy node.",
    ),
  },
  moreVisuals: [
    {
      spec: { kind: 'cloud', props: { scenario: 'pods' } },
      caption: md("Simulation (model). A pod is one or more containers sharing a network namespace (one IP, `localhost` between them) and volumes. Fail the readiness probe and the pod stays running but stops receiving traffic; fail the liveness probe and the kubelet restarts the container; a startup probe holds the other two off until a slow start completes."),
    },
    {
      spec: { kind: 'cloud', props: { scenario: 'deployment-rollout' } },
      caption: md("Simulation (model). A Deployment rolls out a new ReplicaSet while scaling the old one down, bounded by `maxSurge` (extra pods allowed) and `maxUnavailable` (pods allowed to be missing). Make the new version fail readiness and watch the rollout halt instead of replacing healthy pods; then roll back."),
    },
    {
      spec: { kind: 'cloud', props: { scenario: 'services' } },
      caption: md("Simulation (model). A Service's label selector picks pods; the EndpointSlice controller lists the **ready** ones; kube-proxy (or an eBPF dataplane) programs each node to load-balance the stable ClusterIP across them. Compare ClusterIP, NodePort and LoadBalancer types."),
    },
    {
      spec: { kind: 'cloud', props: { scenario: 'ingress' } },
      caption: md("Simulation (model). An Ingress maps hosts and paths to Services; an ingress controller (a reverse proxy such as NGINX or Envoy running in the cluster) implements those rules and usually terminates TLS."),
    },
    {
      spec: { kind: 'cloud', props: { scenario: 'service-discovery' } },
      caption: md("Simulation (model). Inside the cluster a Service is found by DNS: `orders.shop.svc.cluster.local`, or just `orders` from the same namespace thanks to the pod's DNS search path. Compare server-side discovery (a stable virtual IP) with client-side discovery (a headless Service returns pod IPs and the client balances)."),
    },
  ],
  internals: md(
    "### Everything is an object in the API server",
    "The **kube-apiserver** is the only component that talks to **etcd**, a consistent key-value store holding every object. Each object has `spec` (desired state, written by you) and `status` (observed state, written by controllers). Components never call each other directly: they **watch** the API server for changes and write back. This makes the system level-triggered: a controller that restarts simply re-reads the current state and continues.",
    "### The control loop",
    fence(`for {
	desired := read spec      // e.g. replicas: 3, selector app=orders, template v1.5
	actual := observe status  // e.g. 2 pods match and are running
	act to move actual toward desired (create 1 pod)
}`, 'text'),
    "- The **Deployment controller** turns a Deployment into ReplicaSets (one per pod template version) and scales them during rollouts.\n- The **ReplicaSet controller** creates or deletes pods so the count matches.\n- The **scheduler** assigns unscheduled pods to nodes that satisfy their resource **requests**, affinity and taints.\n- The **kubelet** on each node starts the pod's containers through the container runtime (CRI), runs probes and reports status.\n- The **EndpointSlice controller** keeps, for each Service, the list of matching pod IPs and their `ready`/`serving`/`terminating` conditions; **kube-proxy** programs the node's packet rules from it.",
    "### Pods, probes and restarts",
    "A **pod** is the unit of scheduling: containers that share a network namespace and volumes and always land on the same node. Pods are disposable; you rarely create them directly. Probes (run by the kubelet; for HTTP, a status code from 200 to 399 is success):",
    "- **startupProbe**: until it succeeds, the other probes are not run. Protects slow starters from being killed.\n- **livenessProbe**: on `failureThreshold` consecutive failures the kubelet **restarts the container**. Defaults: `periodSeconds` 10, `timeoutSeconds` 1, `failureThreshold` 3.\n- **readinessProbe**: on failure the pod's address is marked not ready in the EndpointSlices of every matching Service, so it **stops receiving traffic** but keeps running.",
    "### Termination",
    "When a pod is deleted (rollout, scale-down, node drain), its endpoints are marked `terminating` (and always `ready: false`), the kubelet runs any `preStop` hook, sends `SIGTERM`, waits up to `terminationGracePeriodSeconds` (default 30) and then sends `SIGKILL`. Endpoint updates reach kube-proxy, ingress controllers and cloud load balancers **asynchronously**, so for a few seconds after `SIGTERM` new requests may still arrive. Keep accepting them briefly (a `preStop` sleep or a short delay before `Shutdown`), then drain.",
    "### Services and Ingress",
    "A **ClusterIP** Service gives a stable virtual IP and DNS name in front of a changing set of pods. **NodePort** additionally opens a port on every node; **LoadBalancer** additionally asks the cloud provider for an external load balancer. A **headless** Service (`clusterIP: None`) has no virtual IP; DNS returns the pod IPs directly. **Ingress** (`networking.k8s.io/v1`) routes external HTTP(S) by host and path to Services through an ingress controller. The Ingress API is frozen (stable, not removed, no new features); the Kubernetes project recommends the **Gateway API** for new work.",
  ),
  deepDive: md(
    "### Requests, limits and QoS",
    "The scheduler places pods by **requests** only. **Limits** are enforced at run time by cgroups: exceeding the CPU limit throttles; exceeding the memory limit gets the container OOM-killed. A pod whose containers have requests equal to limits for both CPU and memory is in the `Guaranteed` QoS class and is the last to be evicted under node memory pressure; with requests below limits it is `Burstable`; with neither it is `BestEffort` and goes first.",
    "### Why level-triggered matters",
    "Because controllers compare whole states instead of reacting to individual events, a missed event does no harm: the next resync sees the difference. The cost is eventual consistency: after `kubectl apply` returns, nothing has happened yet; the change is merely recorded. `kubectl rollout status` watches the controllers catch up.",
    "### How a rollout stays safe",
    "A RollingUpdate only scales the old ReplicaSet down as new pods become **ready** (and stay ready for `minReadySeconds`). If new pods never become ready, the rollout stops within the `maxSurge`/`maxUnavailable` budget and, after `progressDeadlineSeconds` (default 600), the Deployment reports `Progressing=False`. Nothing rolls back automatically: `kubectl rollout undo` or your delivery tool does that. Readiness is therefore what makes rollouts safe.",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Ingress → Service → pods → PostgreSQL',
        design: {
          nodes: [
            { id: 'client', kind: 'client', label: 'Users', x: 60, y: 260 },
            { id: 'lb', kind: 'load-balancer', label: 'Cloud LB (Service type LoadBalancer)', x: 240, y: 260, replicas: 2, config: { managed: true } },
            { id: 'ing', kind: 'reverse-proxy', label: 'Ingress controller', x: 440, y: 260, replicas: 2, config: { tls: 'terminates', rule: 'shop.example.com/api → orders:80' } },
            { id: 'orders', kind: 'go-service', label: 'orders (Deployment, 3 pods)', x: 660, y: 260, replicas: 3, config: { service: 'ClusterIP orders:80 → pod :8080', readiness: 'GET /readyz', liveness: 'GET /healthz', strategy: 'maxSurge 1, maxUnavailable 0' } },
            { id: 'dns', kind: 'dns', label: 'Cluster DNS (CoreDNS)', x: 660, y: 470, replicas: 2 },
            { id: 'db', kind: 'postgres', label: 'PostgreSQL (managed)', x: 900, y: 260, replicas: 2 },
            { id: 'mon', kind: 'monitoring', label: 'Prometheus / OTel', x: 900, y: 470 },
          ],
          edges: [
            { id: 'e1', from: 'client', to: 'lb', protocol: 'https' },
            { id: 'e2', from: 'lb', to: 'ing', protocol: 'https' },
            { id: 'e3', from: 'ing', to: 'orders', protocol: 'http', label: 'to ready endpoints only' },
            { id: 'e4', from: 'orders', to: 'db', protocol: 'sql' },
            { id: 'e5', from: 'orders', to: 'dns', protocol: 'udp', label: 'resolve db host' },
            { id: 'e6', from: 'orders', to: 'mon', protocol: 'otlp', async: true },
          ],
          flows: [
            {
              id: 'f1',
              name: 'GET /api/orders/42',
              steps: [
                { edge: 'e1', note: 'DNS for shop.example.com points at the cloud load balancer.' },
                { edge: 'e2', note: 'The LB forwards to the ingress controller pods.' },
                { edge: 'e3', note: 'The controller matched host + path to Service orders and picks a ready pod from its EndpointSlices.' },
                { edge: 'e4', note: 'The pod queries Postgres; the pod itself holds no state.' },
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
    caption: md(
      "The request path is all data plane: load balancer, ingress controller, a ready pod, the database. The control plane is not on it: if the API server is briefly unavailable, existing pods keep serving, they just cannot be changed. The database is usually a managed service or a carefully operated StatefulSet; stateless Go pods are where Kubernetes shines.",
    ),
  },
  tradeoffs: md(
    "### When Kubernetes earns its cost",
    "- Many services (say 10+) and several teams that benefit from one deployment model, one way to do config, secrets, autoscaling, rollouts and service discovery.\n- Need for portability across clouds or on-premises, or a rich ecosystem (operators, service meshes, GitOps).\n- Bin-packing many workloads onto shared nodes to save cost.",
    "### When it is overkill",
    "- One to a handful of services run by a small team: a PaaS or serverless container platform (Cloud Run, App Runner, Fly.io, Heroku-style), or even VMs with systemd behind a load balancer, gives health checks, rolling deploys and autoscaling with far less to learn and operate.\n- Mostly-stateful systems run by people without Kubernetes storage experience.\n- Even a managed control plane (EKS, GKE, AKS) leaves you owning upgrades every few months, node pools, networking (CNI), ingress, RBAC, policies and the YAML. That is a real, recurring cost, often a part-time or full-time role.",
    "### Deployment strategies",
    "- **RollingUpdate** (default): no extra capacity beyond `maxSurge`; both versions serve at once, so changes must be backward compatible (API and database schema).\n- **Recreate**: all old pods stop before new ones start; downtime, but never two versions at once.\n- **Blue/green** and **canary** (via two Deployments and Service/Ingress weights, or tools like Argo Rollouts): instant rollback or gradual exposure, at the cost of extra capacity and tooling.",
    "### Readiness that checks dependencies?",
    "Making `/readyz` fail when the database is down sounds right, but if every pod shares that database, every pod goes unready at once, the Service has zero endpoints and clients get connection errors instead of a clear `503` from your app. Check dependencies the pod **alone** can fix by not receiving traffic (still warming up, overloaded, draining); report shared-dependency failures through errors and metrics.",
  ),
  example: {
    runnable: true,
    code: exampleCode,
    expectedOutput: `starting  liveness=200 ok readiness=503 not ready endpoints=excluded
serving   liveness=200 ok readiness=200 ready     endpoints=included
draining  liveness=200 ok readiness=503 not ready endpoints=excluded`,
  },
  walkthrough: [
    { lines: [12, 14], text: "Readiness is a single `atomic.Bool`: probe handlers run on their own goroutines, concurrently with whatever flips the flag (startup code, the signal handler), so plain `bool` would be a data race." },
    { lines: [16, 19], text: "**Liveness** answers only \"can this process still serve HTTP at all?\". It deliberately checks nothing external: if the database is down, restarting this container will not fix it, and restarting every pod at once makes things worse." },
    { lines: [21, 28], text: "**Readiness** answers \"should I get traffic now?\". `503 Service Unavailable` is outside the 200–399 success range, so the kubelet records a failure; after `failureThreshold` failures the pod's endpoint is marked not ready." },
    { lines: [30, 38], text: "A tiny probe client standing in for the kubelet: it performs a GET and reports status code and body." },
    { lines: [40, 46], text: "Go 1.22+ method patterns (`GET /healthz`) on a `ServeMux`, served by `httptest.NewServer` on a real loopback port." },
    { lines: [48, 56], text: "For each phase we probe both endpoints and show what the EndpointSlice controller would do with the readiness result." },
    { lines: [58, 62], text: "The lifecycle: **starting** (alive but not ready: warming caches, opening DB pools), **serving**, and **draining** after `SIGTERM` (still alive, but no longer accepting new traffic). Liveness stays 200 throughout, which is exactly why the kubelet never restarts this pod mid-drain." },
  ],
  failureExperiment: {
    spec: { kind: 'cloud', props: { scenario: 'deployment-rollout' } },
    instructions: md(
      "**In the simulation:**",
      "1. Start a rollout of 4 replicas with `maxSurge: 1, maxUnavailable: 0`. Watch at most 5 pods exist and never fewer than 4 ready.\n2. Make the new version fail its readiness probe. The rollout creates one new pod, which never becomes ready, and stops: the 4 old pods keep serving. This is a **halted rollout**, and it is the safety net that readiness gives you.\n3. Now set `maxUnavailable: 2` and repeat. Two old pods are removed immediately, so capacity drops to 2 ready pods while the broken version sits there. Roll back.",
      "**In the Go example (real execution):**",
      "1. Delete line 59 (`p.ready.Store(true)`). Every phase now reports `readiness=503 not ready endpoints=excluded`. In a cluster, this pod would run forever without ever receiving traffic, and a rollout to this version would halt.\n2. Restore it, and in `Healthz` (line 18) replace the body with `http.Error(w, \"db down\", http.StatusServiceUnavailable)`. Liveness now fails in every phase: the kubelet would restart the container after 3 failures × 10 s, again and again with growing back-off, during a database outage that restarts cannot fix.",
      "Why: liveness failures cause restarts, readiness failures cause traffic removal. Wiring an external dependency into liveness turns a partial outage into a full one.",
    ),
  },
  production: md(
    "### Manifests that encode the contract",
    fence(`apiVersion: apps/v1
kind: Deployment
metadata:
  name: orders
  labels:
    app: orders
spec:
  replicas: 3
  selector:
    matchLabels:
      app: orders
  strategy:
    type: RollingUpdate
    rollingUpdate:
      maxSurge: 1
      maxUnavailable: 0
  template:
    metadata:
      labels:
        app: orders
    spec:
      terminationGracePeriodSeconds: 30
      containers:
        - name: orders
          image: registry.example.com/orders:1.5.0
          ports:
            - name: http
              containerPort: 8080
          env:
            - name: GOMEMLIMIT
              value: "230MiB"
          resources:
            requests:
              cpu: 500m
              memory: 256Mi
            limits:
              cpu: "1"
              memory: 256Mi
          startupProbe:
            httpGet:
              path: /healthz
              port: http
            periodSeconds: 2
            failureThreshold: 30
          readinessProbe:
            httpGet:
              path: /readyz
              port: http
            periodSeconds: 5
            failureThreshold: 2
          livenessProbe:
            httpGet:
              path: /healthz
              port: http
            periodSeconds: 10
            failureThreshold: 3
          lifecycle:
            preStop:
              sleep:
                seconds: 5`, 'yaml'),
    fence(`apiVersion: v1
kind: Service
metadata:
  name: orders
spec:
  selector:
    app: orders
  ports:
    - name: http
      port: 80
      targetPort: http
---
apiVersion: networking.k8s.io/v1
kind: Ingress
metadata:
  name: shop
spec:
  ingressClassName: example-ingress   # your controller; the community ingress-nginx was retired in 2026
  tls:
    - hosts:
        - shop.example.com
      secretName: shop-tls
  rules:
    - host: shop.example.com
      http:
        paths:
          - path: /api
            pathType: Prefix
            backend:
              service:
                name: orders
                port:
                  number: 80`, 'yaml'),
    "- **Timing budget**: `preStop` sleep (5 s, so endpoint removal propagates) + your `Shutdown` deadline (say 20 s) must fit inside `terminationGracePeriodSeconds` (30 s). The `sleep` preStop action is executed by the kubelet, so it works in distroless images with no `sleep` binary; on clusters too old for it, sleep in Go after `SIGTERM` before calling `Shutdown`.\n- **Resources**: requests drive scheduling and must reflect real usage; a memory limit equal to the request avoids surprise OOM kills under node pressure. CPU limits are debated: they cause throttling but make Go 1.25+ choose a matching `GOMAXPROCS`; without a CPU limit, consider setting `GOMAXPROCS` from the request yourself. Always set `GOMEMLIMIT` below the memory limit.\n- **Availability**: add a `PodDisruptionBudget` so node drains cannot take down all replicas, spread replicas across zones (`topologySpreadConstraints`), and scale with a HorizontalPodAutoscaler on CPU or a request-rate metric.\n- **Observability**: alert on `CrashLoopBackOff`, `OOMKilled`, restarts, Deployments with `Progressing=False`, and Services with zero ready endpoints.\n- **Security**: run as non-root with a read-only root filesystem, use namespaces + RBAC + NetworkPolicies, keep secrets out of images.",
  ),
  mistakes: [
    {
      title: 'Liveness probe checks the database',
      wrong: `func healthz(w http.ResponseWriter, r *http.Request) {
	if err := db.PingContext(r.Context()); err != nil {
		http.Error(w, "db down", http.StatusServiceUnavailable)
		return
	}
	fmt.Fprintln(w, "ok")
}`,
      right: `func healthz(w http.ResponseWriter, r *http.Request) {
	fmt.Fprintln(w, "ok") // the process can serve HTTP: that's all liveness means
}`,
      explanation: "When the database has a brief outage, every pod fails liveness together, and the kubelet restarts all of them. The pods come back into `CrashLoopBackOff` with growing back-off delays, so when the database recovers your service is still down. `kubectl describe pod` shows `Liveness probe failed: HTTP probe failed with statuscode: 503`. Liveness should detect only states a restart fixes (deadlock, wedged event loop).",
    },
    {
      title: 'Selector does not match the pod template labels',
      wrong: `spec:
  selector:
    matchLabels:
      app: orders
  template:
    metadata:
      labels:
        app: order`,
      right: `spec:
  selector:
    matchLabels:
      app: orders
  template:
    metadata:
      labels:
        app: orders`,
      explanation: "The API server rejects this Deployment with `The Deployment \"orders\" is invalid: spec.template.metadata.labels: Invalid value: ...`, explaining that the selector does not match the template labels. The silent version of this bug is a **Service** whose selector has a typo: it is accepted, but has no endpoints, and callers get connection refused or timeouts. Check with `kubectl get endpointslices -l kubernetes.io/service-name=orders`.",
    },
    {
      title: 'Grace period shorter than the shutdown it must contain',
      wrong: `terminationGracePeriodSeconds: 10
# app: Shutdown deadline 30s, requests up to 20s`,
      right: `terminationGracePeriodSeconds: 45
# preStop 5s + Shutdown deadline 30s < 45s`,
      explanation: "After the grace period the kubelet sends `SIGKILL`, regardless of what your Go program is doing. Long requests are cut off and the container exits with code 137. Make the `preStop` time plus your `Shutdown` deadline fit comfortably within the grace period.",
    },
    {
      title: 'Wrong units and port types in probe or resource fields',
      wrong: `resources:
  limits:
    cpu: "1"
    memory: 256MB
readinessProbe:
  httpGet:
    path: /readyz
    port: "8080"`,
      right: `resources:
  limits:
    cpu: "1"
    memory: 256Mi
readinessProbe:
  httpGet:
    path: /readyz
    port: 8080`,
      explanation: "`256MB` is accepted but means 256 × 10⁶ bytes (decimal), about 244 MiB, so your `GOMEMLIMIT` arithmetic is off; use `Mi`/`Gi`. A quoted `port: \"8080\"` is a **string**, which Kubernetes treats as a port *name*, not a number; port names must contain a letter, so the manifest is rejected. Prefer named ports (`port: http`) defined once in `ports`.",
    },
  ],
  bestPractices: [
    "Expose `/healthz` (liveness: process can serve, nothing external) and `/readyz` (readiness: should get traffic now); use a startup probe for slow starts instead of a long `initialDelaySeconds`.",
    "On `SIGTERM`: flip readiness to false, keep serving briefly while endpoint removal propagates, then `http.Server.Shutdown` within the grace period.",
    "Set resource requests from measured usage, memory limit = request, `GOMEMLIMIT` ≈ 90% of the limit; know whether you set a CPU limit and what that does to `GOMAXPROCS`.",
    "Use `maxUnavailable: 0` with a small `maxSurge` for user-facing services, keep changes backward compatible, and watch `kubectl rollout status` in CI.",
    "Adopt Kubernetes when its shared platform pays off; for a few services, a managed container platform is usually cheaper to run.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: "A pod's **readiness** probe starts failing while its liveness probe keeps passing. What does Kubernetes do?",
      options: [
        'Restarts the container after failureThreshold failures',
        'Deletes the pod and the ReplicaSet creates a new one',
        "Marks the pod's endpoint not ready so Services stop routing new traffic to it; the container keeps running",
        'Nothing until the startup probe also fails',
      ],
      answer: 2,
      explanation: "Readiness controls traffic, liveness controls restarts. The EndpointSlice controller marks the pod not ready for every matching Service; once it passes again it is added back. Restarts happen only for liveness (or startup) probe failures.",
    },
    {
      kind: 'predict',
      prompt: "A toy reconcile loop. What does it print?",
      code: `package main

import "fmt"

func reconcile(desired int, actual []string) []string {
	var actions []string
	for i := len(actual); i < desired; i++ {
		actions = append(actions, fmt.Sprintf("create pod-%d", i))
	}
	for i := desired; i < len(actual); i++ {
		actions = append(actions, "delete "+actual[i])
	}
	return actions
}

func main() {
	fmt.Println(reconcile(3, []string{"pod-0"}))
	fmt.Println(reconcile(1, []string{"pod-0", "pod-1", "pod-2"}))
	fmt.Println(len(reconcile(2, []string{"pod-0", "pod-1"})))
}`,
      answer: `[create pod-1 create pod-2]
[delete pod-1 delete pod-2]
0`,
      explanation: "A controller computes the difference between desired and actual state and emits only the actions needed to close it. When they already match it does nothing, which is why running a reconcile loop repeatedly is safe (it is idempotent).",
    },
    {
      kind: 'findbug',
      prompt: "During a database outage every pod of this service ends up in `CrashLoopBackOff`. Which line is the bug?",
      code: `livenessProbe:
  httpGet:
    path: /readyz
    port: http
  periodSeconds: 10
  failureThreshold: 3
readinessProbe:
  httpGet:
    path: /readyz
    port: http
  periodSeconds: 5`,
      bugLines: [3],
      explanation: "The liveness probe points at `/readyz`, which (in this service) checks the database. When the database is down, liveness fails and the kubelet restarts every container, which cannot fix the database. Point liveness at `/healthz`, which checks only the process itself.",
    },
    {
      kind: 'mcq',
      prompt: "A Deployment has `replicas: 10`, `maxSurge: 25%`, `maxUnavailable: 25%`. During a rollout, what are the most pods that can exist and the fewest that must be available?",
      options: ['12 and 8', '13 and 8', '13 and 7', '12 and 7'],
      answer: 1,
      explanation: "maxSurge is converted from a percentage by rounding **up** (2.5 → 3, so at most 13 pods); maxUnavailable by rounding **down** (2.5 → 2, so at least 8 available). The asymmetric rounding errs on the side of availability.",
    },
  ],
  exercises: [
    {
      id: 'b6-k8s-ex1',
      title: 'Liveness and readiness handlers',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Complete `Probes`: `SetReady(v)` stores the readiness flag; `Handler()` returns a mux with `GET /healthz` → `200` and body `ok\\n` (always) and `GET /readyz` → `200 ready\\n` when ready, otherwise `503 not ready\\n` (exactly what `http.Error` writes).",
        "Only `GET` may be routed (a `POST` must get `405 Method Not Allowed`, which `ServeMux` produces for you when you use method patterns). The tests drive the handler through a real `httptest.Server` across the starting → serving → draining lifecycle.",
      ),
      starter: probesStarter,
      solution: probesSolution,
      hints: [
        "`p.ready.Store(v)` and `p.ready.Load()` make the flag safe to use from many goroutines.",
        "Register with method patterns: `mux.HandleFunc(\"GET /readyz\", ...)`.",
        "`http.Error(w, \"not ready\", http.StatusServiceUnavailable)` writes the status and `not ready\\n`.",
      ],
      check: { type: 'test', testCode: probesTest },
      expectedOutputDescription: "`go test` passes `TestLifecycle` and `TestOnlyGET`.",
    },
    {
      id: 'b6-k8s-ex2',
      title: 'Rolling update bounds',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "Implement `RolloutBounds(replicas, maxSurge, maxUnavailable)` the way the Deployment controller interprets these fields. Each value is either an absolute number (`\"2\"`) or a percentage of `replicas` (`\"25%\"`).",
        "- maxSurge percentages round **up**, maxUnavailable percentages round **down** (Kubernetes Deployment docs).\n- If both resolve to 0, use maxUnavailable = 1, as the controller does, so the rollout can progress.\n- Return `maxPods = replicas + surge` and `minAvailable = replicas - unavailable`.\n- Return an error for non-numeric or negative values.",
      ),
      starter: rolloutStarter,
      solution: rolloutSolution,
      hints: [
        "`strings.CutSuffix(v, \"%\")` tells you whether it is a percentage and gives you the number part.",
        "Integer ceiling of `p*replicas/100` is `(p*replicas + 99) / 100`; floor is plain integer division.",
        "Resolve both values first, then apply the \"both zero\" rule.",
      ],
      check: { type: 'test', testCode: rolloutTest },
      expectedOutputDescription: "`go test` passes `TestRolloutBounds` and `TestRolloutBoundsInvalid`.",
    },
  ],
  realWorld: md(
    "- **Origins**: Kubernetes grew out of Google's experience with internal cluster managers (Borg and Omega); the declarative, reconcile-loop design is the central idea carried over. The Kubernetes docs describe controllers explicitly as control loops, using the thermostat example.\n- **Probes and termination**: the Kubernetes docs (\"Configure Liveness, Readiness and Startup Probes\", \"Pod Lifecycle\", and the tutorial \"Explore Termination Behavior for Pods And Their Endpoints\") document the probe semantics, the 30-second default grace period and the `terminating` endpoint condition used above.\n- **Ingress → Gateway API**: the Ingress page now states that the Ingress API is frozen and recommends Gateway API, which splits responsibilities between infrastructure providers (GatewayClass), cluster operators (Gateway) and application teams (HTTPRoute).\n- **Common pattern**: managed Kubernetes (EKS, GKE, AKS) runs the control plane for you, while node upgrades, add-ons and manifests remain your job; many teams standardize manifests with Helm or Kustomize and deploy with GitOps (Argo CD, Flux).",
  ),
  goConnection: {
    lessons: ['l3-http-handlers', 'l3-http-testing-handlers', 'l4-atomics', 'l4-graceful-shutdown', 'l5-graceful-shutdown', 'l7-k8s-deploying', 'l7-k8s-probes-shutdown', 'l7-container-runtime-tuning'],
    note: md(
      "Kubernetes talks to your Go program through three things: HTTP probe endpoints (plain `net/http` handlers, tested with `httptest`), signals (`SIGTERM` handled with `signal.NotifyContext` and `http.Server.Shutdown`), and resource limits (`GOMAXPROCS`, `GOMEMLIMIT`). The readiness flag is a textbook `atomic.Bool`. Level 7's Kubernetes lessons deploy a real Go service with these manifests and wire probes into its shutdown sequence.",
    ),
  },
  summary: [
    'Kubernetes stores desired state in the API server; controllers continuously reconcile actual state toward it.',
    'Deployments manage ReplicaSets that manage pods; Services give a stable name and IP in front of the ready pods; Ingress (or Gateway API) routes external HTTP to Services.',
    'Liveness failure restarts a container; readiness failure removes it from Service endpoints; startup probes protect slow starts.',
    'Termination: endpoints marked terminating, preStop, SIGTERM, grace period (30 s default), SIGKILL; endpoint updates propagate asynchronously.',
    'Rolling updates are bounded by maxSurge (rounded up) and maxUnavailable (rounded down) and halt when new pods never become ready.',
    'Kubernetes pays off for many services and teams; for a few services, a managed container platform is usually simpler.',
  ],
  furtherReading: [
    { title: 'Kubernetes docs: Controllers', url: 'https://kubernetes.io/docs/concepts/architecture/controller/', kind: 'official' },
    { title: 'Configure Liveness, Readiness and Startup Probes', url: 'https://kubernetes.io/docs/tasks/configure-pod-container/configure-liveness-readiness-startup-probes/', kind: 'official' },
    { title: 'Kubernetes docs: Deployments', url: 'https://kubernetes.io/docs/concepts/workloads/controllers/deployment/', kind: 'official' },
    { title: 'Kubernetes docs: Service', url: 'https://kubernetes.io/docs/concepts/services-networking/service/', kind: 'official' },
    { title: 'Explore Termination Behavior for Pods And Their Endpoints', url: 'https://kubernetes.io/docs/tutorials/services/pods-and-endpoint-termination-flow/', kind: 'tutorial' },
  ],
	thinking: {
		model: 'Kubernetes is a thermostat for your whole fleet: you write down the state you want, and many small control loops keep comparing it with reality and nudging reality toward it. Nothing happens "at once"; every change ripples through loops that each act a little later, which is why termination, rollouts and endpoint updates race each other.',
		questions: [
			'What desired state did I declare, and which controller is responsible for making it true?',
			'Do the Service selector and the pod labels actually match?',
			'What does each probe really test: is the process alive (liveness), ready for traffic (readiness), still starting (startup)?',
			'During a rollout or a pod deletion, how long until endpoints stop sending traffic, and does the pod keep serving until then?',
			'Do we run enough services and teams to justify operating Kubernetes, or would a managed container platform do?',
		],
		approach: [
			'Follow a request: Ingress or Gateway to Service to EndpointSlice to a ready pod, checking each link.',
			'Make liveness check only the process itself; make readiness reflect whether this pod can serve now; add a startup probe for slow boots.',
			'On SIGTERM, fail readiness, keep serving briefly while endpoints update, then drain with `Shutdown`, all inside the grace period.',
			'Set `maxSurge` and `maxUnavailable` for the capacity you need during rollouts, and set resource requests from measurements.',
			'When something is stuck, read events and conditions (`kubectl describe`) to see which loop is not converging.',
		],
		rulesOfThumb: [
			'Never put a dependency such as the database in a liveness probe; a blip will restart every pod at once.',
			'The grace period must be longer than your preStop delay plus your longest drain.',
			'A rollout whose new pods never become ready stops by itself; readiness is your safety net, so make it honest.',
			'For a handful of services and one team, a managed container service is usually less work than a cluster.',
		],
		misconceptions: [
			{ myth: 'When a pod is deleted, traffic to it stops immediately.', reality: 'Endpoint removal and SIGTERM happen in parallel; load balancers may route to the pod for a few seconds more, so it must keep serving briefly.' },
		],
		models: ['follow-one-request', 'what-if-it-fails', 'boundaries-and-contracts'],
	},
}
