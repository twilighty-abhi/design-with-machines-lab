import type { Lesson } from '../../../../types/content.ts'
import { fence, md } from '../b6/md.ts'

const exampleCode = `package main

import (
	"fmt"
	"hash/fnv"
	"net/http"
	"net/http/httptest"
)

// Experiment injects a fault into a bounded share of requests.
type Experiment struct {
	Name     string
	Percent  uint32      // blast radius: share of requests affected, 0-100
	FailWith int         // HTTP status returned instead of calling the real handler
	Enabled  func() bool // kill switch, checked on every request
}

// InScope picks requests by hashing their ID, so a request is always in the
// same group and the experiment group is a stable, bounded slice of traffic.
func (e *Experiment) InScope(r *http.Request) bool {
	id := r.Header.Get("X-Request-Id")
	if id == "" || !e.Enabled() {
		return false
	}
	h := fnv.New32a()
	h.Write([]byte(e.Name + "/" + id))
	return h.Sum32()%100 < e.Percent
}

// Inject wraps a dependency with the fault.
func Inject(e *Experiment, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !e.InScope(r) {
			next.ServeHTTP(w, r)
			return
		}
		http.Error(w, "injected fault: "+e.Name, e.FailWith)
	})
}

var inventory = http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
	fmt.Fprint(w, "in stock: 7")
})

// productPage calls the inventory dependency and, if allowed, degrades.
func productPage(dep http.Handler, fallback bool) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		req := httptest.NewRequest("GET", "/stock/42", nil)
		req.Header.Set("X-Request-Id", r.Header.Get("X-Request-Id")) // propagate the ID
		rec := httptest.NewRecorder()
		dep.ServeHTTP(rec, req)
		switch {
		case rec.Code == http.StatusOK:
			fmt.Fprintf(w, "product 42 (%s)", rec.Body)
		case fallback:
			fmt.Fprint(w, "product 42 (stock unknown)")
		default:
			http.Error(w, "inventory unavailable", http.StatusBadGateway)
		}
	})
}

type Stats struct{ Requests, Errors int }

func (s Stats) Rate() float64 {
	if s.Requests == 0 {
		return 0
	}
	return float64(s.Errors) / float64(s.Requests)
}

func run(fallback bool) {
	aborted := false
	exp := &Experiment{Name: "inventory-503", Percent: 10, FailWith: http.StatusServiceUnavailable,
		Enabled: func() bool { return !aborted }}
	svc := productPage(Inject(exp, inventory), fallback)

	var control, experiment Stats
	for i := 1; i <= 1000; i++ {
		r := httptest.NewRequest("GET", "/product/42", nil)
		r.Header.Set("X-Request-Id", fmt.Sprintf("req-%d", i))
		g := &control
		if exp.InScope(r) {
			g = &experiment
		}
		w := httptest.NewRecorder()
		svc.ServeHTTP(w, r)
		g.Requests++
		if w.Code >= 500 {
			g.Errors++
		}
		// Abort condition: the experiment group is clearly worse than control.
		if experiment.Requests >= 20 && experiment.Rate()-control.Rate() > 0.05 {
			aborted = true // kill switch: InScope is now false for every request
			fmt.Printf("  ABORT after %d requests: experiment errors %.0f%% vs control %.0f%%\\n",
				i, 100*experiment.Rate(), 100*control.Rate())
			return
		}
	}
	verdict := "steady state held"
	switch {
	case experiment.Requests < 20:
		verdict = "inconclusive, too few experiment requests"
	case experiment.Rate()-control.Rate() > 0.05:
		verdict = "hypothesis disproved"
	}
	fmt.Printf("  %s: control %d req, %.1f%% errors; experiment %d req, %.1f%% errors\\n",
		verdict, control.Requests, 100*control.Rate(), experiment.Requests, 100*experiment.Rate())
}

func main() {
	fmt.Println("hypothesis: product pages stay error-free when 10% of inventory calls fail")
	fmt.Println("run 1 (fallback on):")
	run(true)
	fmt.Println("run 2 (fallback removed by a refactor):")
	run(false)
}`

const scopeStarter = `package main

import (
	"fmt"
	"hash/fnv"
)

var _ = fnv.New32a

// Experiment describes a fault-injection experiment's scope.
type Experiment struct {
	Name    string
	Percent uint32 // blast radius: 0-100 percent of eligible requests
	Enabled bool   // kill switch
	// Allow lists the tenants that opted in; an empty list means nobody.
	Allow map[string]bool
}

// InScope reports whether the request (tenant, requestID) gets the fault.
//   - false if the kill switch is off, the request ID is empty or the tenant is not allowed
//   - otherwise hash Name+"/"+requestID with FNV-1a (32-bit) and return hash%100 < Percent,
//     so the decision is stable for a given request and covers about Percent% of requests.
func (e *Experiment) InScope(tenant, requestID string) bool {
	// TODO: kill switch, empty ID and tenant allow-list first.
	// TODO: hash e.Name+"/"+requestID with fnv.New32a and compare with Percent.
	return true
}

func main() {
	e := &Experiment{Name: "db-latency", Percent: 5, Enabled: true, Allow: map[string]bool{"internal": true}}
	n := 0
	for i := range 1000 {
		if e.InScope("internal", fmt.Sprint("req-", i)) {
			n++
		}
	}
	fmt.Println("in scope:", n, "of 1000")
	fmt.Println("other tenant:", e.InScope("acme", "req-1"))
}
`

const scopeSolution = `package main

import (
	"fmt"
	"hash/fnv"
)

// Experiment describes a fault-injection experiment's scope.
type Experiment struct {
	Name    string
	Percent uint32 // blast radius: 0-100 percent of eligible requests
	Enabled bool   // kill switch
	// Allow lists the tenants that opted in; an empty list means nobody.
	Allow map[string]bool
}

// InScope reports whether the request (tenant, requestID) gets the fault.
//   - false if the kill switch is off, the request ID is empty or the tenant is not allowed
//   - otherwise hash Name+"/"+requestID with FNV-1a (32-bit) and return hash%100 < Percent,
//     so the decision is stable for a given request and covers about Percent% of requests.
func (e *Experiment) InScope(tenant, requestID string) bool {
	if !e.Enabled || requestID == "" || !e.Allow[tenant] {
		return false
	}
	h := fnv.New32a()
	h.Write([]byte(e.Name + "/" + requestID))
	return h.Sum32()%100 < e.Percent
}

func main() {
	e := &Experiment{Name: "db-latency", Percent: 5, Enabled: true, Allow: map[string]bool{"internal": true}}
	n := 0
	for i := range 1000 {
		if e.InScope("internal", fmt.Sprint("req-", i)) {
			n++
		}
	}
	fmt.Println("in scope:", n, "of 1000")
	fmt.Println("other tenant:", e.InScope("acme", "req-1"))
}
`

const scopeTest = `package main

import (
	"fmt"
	"testing"
)

func count(e *Experiment, tenant string) int {
	n := 0
	for i := range 2000 {
		if e.InScope(tenant, fmt.Sprintf("req-%d", i)) {
			n++
		}
	}
	return n
}

func TestBlastRadiusIsBounded(t *testing.T) {
	e := &Experiment{Name: "cache-miss", Percent: 10, Enabled: true, Allow: map[string]bool{"internal": true}}
	if n := count(e, "internal"); n < 120 || n > 280 {
		t.Fatalf("Percent=10 put %d of 2000 requests in scope, want about 200", n)
	}
	e.Percent = 0
	if n := count(e, "internal"); n != 0 {
		t.Fatalf("Percent=0 put %d requests in scope, want 0", n)
	}
	e.Percent = 100
	if n := count(e, "internal"); n != 2000 {
		t.Fatalf("Percent=100 put %d of 2000 requests in scope, want all", n)
	}
}

func TestDecisionIsStable(t *testing.T) {
	e := &Experiment{Name: "cache-miss", Percent: 50, Enabled: true, Allow: map[string]bool{"internal": true}}
	for i := range 200 {
		id := fmt.Sprintf("req-%d", i)
		if e.InScope("internal", id) != e.InScope("internal", id) {
			t.Fatalf("InScope(%q) changed between calls; groups must be stable", id)
		}
	}
}

func TestGuards(t *testing.T) {
	e := &Experiment{Name: "cache-miss", Percent: 100, Enabled: true, Allow: map[string]bool{"internal": true}}
	if e.InScope("acme", "req-1") {
		t.Error("a tenant that did not opt in was put in scope")
	}
	if e.InScope("internal", "") {
		t.Error("a request without an ID was put in scope")
	}
	e.Enabled = false
	if count(e, "internal") != 0 {
		t.Error("the kill switch did not stop injection")
	}
}
`

const abortStarter = `package main

import "fmt"

type Stats struct{ Requests, Errors int }

func (s Stats) Rate() float64 {
	if s.Requests == 0 {
		return 0
	}
	return float64(s.Errors) / float64(s.Requests)
}

type Verdict string

const (
	Continue Verdict = "continue"
	Abort    Verdict = "abort"
)

// Decide is the abort condition checked during an experiment.
//   - Abort if the control group itself is unhealthy (control error rate > maxControl):
//     the system is already in trouble, so stop adding faults.
//   - Continue while the experiment group has fewer than minRequests (not enough data).
//   - Abort if experiment rate - control rate > maxDelta.
//   - Otherwise Continue.
func Decide(control, experiment Stats, minRequests int, maxDelta, maxControl float64) Verdict {
	// TODO: check the control group first, then the sample size, then the delta.
	return Continue
}

func main() {
	fmt.Println(Decide(Stats{900, 9}, Stats{100, 2}, 50, 0.02, 0.05))
	fmt.Println(Decide(Stats{900, 9}, Stats{100, 20}, 50, 0.02, 0.05))
}
`

const abortSolution = `package main

import "fmt"

type Stats struct{ Requests, Errors int }

func (s Stats) Rate() float64 {
	if s.Requests == 0 {
		return 0
	}
	return float64(s.Errors) / float64(s.Requests)
}

type Verdict string

const (
	Continue Verdict = "continue"
	Abort    Verdict = "abort"
)

// Decide is the abort condition checked during an experiment.
//   - Abort if the control group itself is unhealthy (control error rate > maxControl):
//     the system is already in trouble, so stop adding faults.
//   - Continue while the experiment group has fewer than minRequests (not enough data).
//   - Abort if experiment rate - control rate > maxDelta.
//   - Otherwise Continue.
func Decide(control, experiment Stats, minRequests int, maxDelta, maxControl float64) Verdict {
	if control.Rate() > maxControl {
		return Abort
	}
	if experiment.Requests < minRequests {
		return Continue
	}
	if experiment.Rate()-control.Rate() > maxDelta {
		return Abort
	}
	return Continue
}

func main() {
	fmt.Println(Decide(Stats{900, 9}, Stats{100, 2}, 50, 0.02, 0.05))
	fmt.Println(Decide(Stats{900, 9}, Stats{100, 20}, 50, 0.02, 0.05))
}
`

const abortTest = `package main

import "testing"

func TestDecide(t *testing.T) {
	cases := []struct {
		name             string
		control, exp     Stats
		want             Verdict
	}{
		{"healthy", Stats{1000, 5}, Stats{100, 1}, Continue},
		{"too few samples to judge", Stats{1000, 5}, Stats{10, 10}, Continue},
		{"experiment clearly worse", Stats{1000, 5}, Stats{100, 9}, Abort},
		{"exactly at the delta is fine", Stats{1000, 0}, Stats{100, 2}, Continue},
		{"control unhealthy: stop even with no samples", Stats{100, 10}, Stats{0, 0}, Abort},
	}
	for _, c := range cases {
		if got := Decide(c.control, c.exp, 50, 0.02, 0.05); got != c.want {
			t.Errorf("%s: Decide = %s, want %s", c.name, got, c.want)
		}
	}
}
`

export const lesson: Lesson = {
  id: 'b7-chaos-engineering',
  moduleId: 'b7-m4-chaos',
  title: 'Chaos engineering',
  minutes: 16,
  glossary: ['sd-chaos-engineering', 'sd-steady-state', 'sd-abort-condition', 'sd-blast-radius'],
  objectives: [
    'State the four steps of a chaos experiment: steady state, hypothesis, real-world variables, try to disprove',
    'Write a falsifiable hypothesis in terms of user-visible output (error rate, latency), not internals',
    'Bound the blast radius with scoping, a kill switch and automatic abort conditions',
    'Inject faults into a Go service with middleware and compare an experiment group against a control group',
  ],
  skills: ['reliability', 'distributed'],
  intro: md(
    "Every system in this level has defences: timeouts, retries, breakers, fallbacks, replicas, failover. Each one is code or configuration that only runs when something goes wrong, which means it is the **least exercised** part of the system. A fallback that was broken by a refactor six months ago looks exactly like a working one until the dependency fails for real.",
    "**Chaos engineering** is \"the discipline of experimenting on a system in order to build confidence in the system's capability to withstand turbulent conditions in production\" (Principles of Chaos Engineering). It is not breaking things at random. It is the scientific method applied to resilience: say what \"healthy\" looks like, predict that it stays healthy when a specific, realistic fault happens, inject that fault into a small, controlled slice of the system, and look for evidence that the prediction is wrong.",
  ),
  analogy: md(
    "A fire drill. You do not set the building on fire; you pull one alarm, on a known day, with someone watching the exits and the authority to stop. You learn that the east stairwell door is locked **before** there is a real fire. A chaos experiment is a fire drill for one specific failure, with a stopwatch, a control group and a way to end it immediately.",
  ),
  visual: {
    spec: { kind: 'dist', props: { experiment: 'leader-election' } },
    caption: md(
      "Simulation (model). Treat it as a chaos experiment. **Steady state**: one leader, writes acknowledged. **Hypothesis**: if the leader is killed, a new leader is elected within a few election timeouts and no acknowledged write is lost. Kill the leader and check both parts of the hypothesis; then partition the old leader instead of killing it and see whether the prediction still holds.",
    ),
  },
  moreVisuals: [
    {
      spec: { kind: 'dist', props: { experiment: 'leader-follower' } },
      caption: md("Simulation (model). Hypothesis: \"reads from followers are at most a few seconds stale while one follower is slowed\". Slow a follower, measure staleness, and decide whether the hypothesis survived."),
    },
    {
      spec: { kind: 'dist', props: { experiment: 'backpressure' } },
      caption: md("Simulation (model). Hypothesis: \"when the consumer slows to half speed, the producer is throttled and memory stays bounded\". Slow the consumer and look for unbounded queue growth, which would disprove it."),
    },
  ],
  internals: md(
    "### The experiment loop (principlesofchaos.org)",
    "1. **Define steady state** as a measurable **output** of the system that indicates normal behaviour: requests per second, error rate, latency percentiles, orders per minute. Output, not internals: CPU at 40% is not steady state; 99.9% of checkouts succeeding is.\n2. **Hypothesize** that steady state continues in both a **control group** and an **experimental group**.\n3. **Introduce variables** that reflect real-world events: a server crashes, a disk fills, a dependency returns errors or becomes slow, a network partition, a traffic spike.\n4. **Try to disprove** the hypothesis by looking for a difference in steady state between the two groups. The harder that is, the more confidence you earn; if you find a difference, you found a weakness to fix before it finds your users.",
    "### Advanced principles",
    "- **Vary real-world events**, prioritized by likely impact or frequency (use your incident history).\n- **Run experiments in production**, because traffic, data and configuration there differ from staging. This is the ideal the principles describe; most teams start in staging and earn their way to production.\n- **Automate experiments to run continuously**, so a regression in a fallback is caught by the next run, not by the next incident.\n- **Minimize blast radius**: the experimenter is responsible for containing the fallout.",
    "### Blast radius controls",
    "- **Scope**: a percentage of requests, one tenant that opted in (often internal users), one host, one availability zone. Choose requests by hashing a stable ID, so each request is consistently in one group and the share is predictable.\n- **Kill switch**: a flag checked on **every** request that turns injection off immediately, without a deploy.\n- **Abort conditions**: automatic stop rules on the steady-state metrics (\"experiment error rate more than 2 points above control\", \"SLO burn rate above 10\", \"control group itself unhealthy\"). A human watching a dashboard is too slow and gets distracted.\n- **Time limit**: experiments end on their own.",
    "### Kinds of faults",
    "Process and host faults (kill a process or pod, reboot a node), network faults (latency, packet loss, partition, DNS failure), dependency faults (errors, slow responses, malformed responses), resource faults (CPU, memory, disk pressure) and **non-failure events** (traffic spikes, scaling events, a deploy during the experiment). Injection happens at different layers: infrastructure tools kill pods or add network latency; **application-level** injection (middleware, client wrappers) can target precise requests and dependencies, which is what the Go example does.",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'An application-level chaos experiment',
        design: {
          nodes: [
            { id: 'users', kind: 'client', label: 'Users', x: 70, y: 260 },
            { id: 'lb', kind: 'load-balancer', label: 'Load balancer', x: 230, y: 260 },
            { id: 'web', kind: 'go-service', label: 'product-page', x: 430, y: 260, replicas: 3, config: { fallback: 'stock unknown', 'dependency timeout': '200ms' } },
            { id: 'inv', kind: 'microservice', label: 'inventory', x: 680, y: 180, replicas: 2, config: { 'fault middleware': 'inventory-503', scope: '10% of internal tenant', 'kill switch': 'feature flag' } },
            { id: 'db', kind: 'postgres', label: 'inventory DB', x: 880, y: 180 },
            { id: 'mon', kind: 'monitoring', label: 'Metrics (control vs experiment)', x: 560, y: 450, config: { abort: 'exp errors > control + 2 pts', limit: '30 min' } },
          ],
          edges: [
            { id: 'e1', from: 'users', to: 'lb', protocol: 'https' },
            { id: 'e2', from: 'lb', to: 'web', protocol: 'http' },
            { id: 'e3', from: 'web', to: 'inv', protocol: 'http', label: 'X-Request-Id propagated' },
            { id: 'e4', from: 'inv', to: 'db', protocol: 'sql' },
            { id: 'e5', from: 'web', to: 'mon', protocol: 'otlp', async: true, label: 'errors tagged by group' },
            { id: 'e6', from: 'inv', to: 'mon', protocol: 'otlp', async: true, label: 'injections counted' },
          ],
          flows: [
            {
              id: 'f1',
              name: 'A request in the experiment group',
              steps: [
                { edge: 'e1' },
                { edge: 'e2' },
                { edge: 'e3', note: 'The request ID hashes into the 10% experiment group; the fault middleware returns 503 without calling the real handler.' },
                { edge: 'e3', reverse: true, note: 'product-page should fall back to "stock unknown". If it returns 502 instead, the hypothesis is disproved.' },
                { edge: 'e2', reverse: true },
                { edge: 'e1', reverse: true },
                { edge: 'e5', note: 'Both groups report steady-state metrics; the abort rule compares them continuously.' },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "The fault lives in a middleware on the dependency, scoped by request ID and tenant and guarded by a kill switch. The steady-state metric is measured **at the user-facing service**, separately for control and experiment groups, so the abort rule can compare them.",
    ),
  },
  tradeoffs: md(
    "### Production vs staging",
    "Production gives the only realistic answer (real traffic, real data sizes, real configuration drift) and real users can be hurt. Staging is safe and often unrepresentative: a fallback that works against a 100-row staging table may not work at production scale. A common path: unit-level fault injection in tests, then staging, then production experiments on a tiny, opted-in slice with automatic aborts, growing scope as confidence grows.",
    "### Application-level vs infrastructure-level injection",
    "Middleware and client wrappers can target one dependency, one endpoint or one tenant, and tag results by group; they require code in the service and only exercise the paths you wrapped. Infrastructure tools (killing pods, adding network latency at the node) need no code changes and exercise real failure modes (TCP behaviour, DNS, kernel), with coarser targeting and a larger blast radius.",
    "### Continuous vs one-off",
    "Automated, continuous experiments catch regressions; they need mature abort conditions and on-call buy-in. One-off experiments and game days (next lesson) are cheaper to start and teach people as much as they test systems.",
    "### When not to run one",
    "During an incident, a freeze or while the error budget is exhausted; when you have no steady-state metric or no way to stop; when you already know the answer (if there is no fallback, write the fallback first: an experiment that confirms a known weakness only causes pain).",
  ),
  example: {
    runnable: true,
    code: exampleCode,
    expectedOutput: `hypothesis: product pages stay error-free when 10% of inventory calls fail
run 1 (fallback on):
  steady state held: control 896 req, 0.0% errors; experiment 104 req, 0.0% errors
run 2 (fallback removed by a refactor):
  ABORT after 198 requests: experiment errors 100% vs control 0%`,
  },
  walkthrough: [
    { lines: [10, 28], text: "The experiment's scope: a name, a percentage (the blast radius), the status to inject and a **kill switch** checked on every request. `InScope` hashes `name/requestID` with FNV-1a, so the same request ID always lands in the same group and about `Percent`% of requests are affected. No request ID, or the switch off, means no fault." },
    { lines: [30, 39], text: "`Inject` is ordinary HTTP middleware wrapped around the **dependency**. In-scope requests get an error response without the real handler running; everything else passes through unchanged." },
    { lines: [41, 61], text: "The system under test: `productPage` calls `inventory` (in-process through `httptest`, so this runs without a network) and propagates the request ID so the experiment can scope by it. With `fallback` it degrades to \"stock unknown\"; without it, the dependency error becomes the user's `502`." },
    { lines: [63, 70], text: "Steady state is measured as an **output**: the share of user-facing responses that are 5xx." },
    { lines: [72, 91], text: "1000 requests with deterministic IDs. Each is assigned to the control or experiment group with the same `InScope` rule the middleware uses, then served and counted." },
    { lines: [92, 98], text: "The **abort condition** runs after every request: once the experiment group has at least 20 requests and its error rate is more than 5 points above control, flip the kill switch and stop. Run 2 aborts after the 20th experiment-group request (request 198), long before 1000 users were affected." },
    { lines: [100, 108], text: "If the loop finishes, the verdict compares the groups with the same rule, and refuses to call it a pass when the experiment group is too small to tell." },
    { lines: [111, 117], text: "Run 1 holds the hypothesis: about 10% of requests (104) got the fault and none of them became user errors. Run 2 simulates a refactor that dropped the fallback: the hypothesis is disproved, which is a successful experiment; you found a weakness on 20 requests instead of during an outage." },
  ],
  failureExperiment: {
    spec: { kind: 'dist', props: { experiment: 'leader-follower' } },
    instructions: md(
      "**In the simulation (write the hypothesis first):**",
      "1. Steady state: writes are acknowledged and followers catch up. Hypothesis: \"if one follower is killed, writes keep succeeding and no acknowledged write is lost\". Kill one follower and check.\n2. New hypothesis: \"if the **leader** is killed, writes resume after failover\". Kill the leader. Did writes pause? For how long? Was any acknowledged write missing afterwards (asynchronous replication can lose the tail)?\n3. Partition instead of kill. Partitions are harder than crashes: watch for two nodes that both believe they lead.",
      "**In the Go example (real execution):**",
      "1. On line 74 change `Percent: 10` to `Percent: 1`. Only 9 requests land in the experiment group, the abort rule never has enough evidence, and both runs end **inconclusive**: a smaller blast radius hurts fewer users but needs more traffic or a longer run to reach a conclusion.\n2. Restore it and delete the abort block (lines 92 to 98). Run 2 now serves all 1000 requests and ends `hypothesis disproved` with 104 failed experiment requests instead of 20: the same finding, five times the damage. That is what an experiment without an abort condition does to real users.\n3. Change line 74 to `Percent: 0` (the effect of the kill switch). Both runs report 0 experiment requests: nothing is injected, and nothing is learned.",
    ),
  },
  production: md(
    "### Before the experiment",
    "- Write it down: steady-state metric and its normal range, hypothesis, fault, scope, abort conditions, duration, owner, who is on call and has been told, and how to roll back.\n- Make sure you can **see** the result: metrics split by experiment group (tag spans or metrics with the experiment name), dashboards ready.\n- Start with the smallest scope that can disprove the hypothesis.",
    "### Guarding a fault-injection hook in Go",
    fence(`// Fault injection is a production feature: guard it like one.
func chaosMiddleware(cfg *ChaosConfig, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		e := cfg.Active() // read from a flag service; nil when no experiment runs
		if e == nil || !e.InScope(tenantOf(r), r.Header.Get("X-Request-Id")) {
			next.ServeHTTP(w, r)
			return
		}
		injected.WithLabelValues(e.Name).Inc() // count every injection
		select {
		case <-time.After(e.Latency): // latency fault, still bounded by the request
		case <-r.Context().Done():
			return
		}
		next.ServeHTTP(w, r)
	})
}`),
    "- Configuration comes from a flag service with an expiry, never from a request header an outsider can set (that would be a denial-of-service hook).\n- The default is **off**; an unreachable flag service means off.\n- Count injections, so a stuck experiment is visible.",
    "### After the experiment",
    "Record the result (hypothesis held or disproved), the evidence, and follow-up actions with owners, exactly like a postmortem. A disproved hypothesis is a success; the action items are the value.",
  ),
  mistakes: [
    {
      title: 'Measuring internals instead of user-visible output',
      explanation: "\"CPU stayed under 70%\" or \"the pod restarted\" says nothing about users. A pod can restart perfectly while every request in flight fails. Define steady state in terms of what users or the business see (success rate, latency, orders per minute) and compare control against experiment.",
    },
    {
      title: 'No abort condition, or a human as the abort condition',
      explanation: "Without an automatic stop rule, an experiment that disproves its hypothesis keeps hurting users until someone notices. Encode the rule (experiment error rate vs control, burn rate, absolute latency) and check it continuously, as the example does after every request.",
    },
    {
      title: 'Random breakage without a hypothesis',
      explanation: "Killing things at random and seeing what happens produces outages, not knowledge. Without a prediction, you cannot tell whether the result was good or bad. Every experiment states the fault, the expected outcome and the evidence that would disprove it.",
    },
    {
      title: 'Letting requests choose their own fault',
      wrong: `if r.Header.Get("X-Chaos") == "fail" {
	http.Error(w, "injected", http.StatusServiceUnavailable)
	return
}`,
      right: `e := cfg.Active() // server-side experiment config with scope and expiry
if e != nil && e.InScope(tenantOf(r), requestID(r)) {
	// inject
}`,
      explanation: "A header-triggered fault is an unauthenticated switch anyone on the internet can flip. Keep experiment selection on the server side, behind access control, with scope, expiry and a kill switch.",
    },
    {
      title: 'Starting with production and a large scope',
      explanation: "Production experiments are the goal, not the first step. Begin in tests and staging, then a tiny opted-in production slice, and expand only after the abort conditions and observability have proven themselves.",
    },
  ],
  bestPractices: [
    "Write the hypothesis in terms of a user-visible steady-state metric, and decide in advance what result would disprove it.",
    "Compare an experiment group against a control group running at the same time, not against yesterday's numbers.",
    "Bound the blast radius: stable hash-based scoping, opt-in tenants, a kill switch checked per request, automatic abort rules and a time limit.",
    "Prioritize faults from your incident history and dependency list; include slow responses, which break more systems than clean errors.",
    "Automate experiments that passed, so regressions in fallbacks and timeouts are caught continuously.",
    "Treat disproved hypotheses as findings with owners and due dates.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: "Which is the best **steady-state** definition for a chaos experiment on a checkout service?",
      options: [
        'Average CPU on the checkout pods stays below 70%',
        'At least 99.5% of checkout requests succeed and p99 latency stays under 800 ms, measured per group',
        'No checkout pod restarts during the experiment',
        'The circuit breaker to the payment service opens within 5 seconds',
      ],
      answer: 1,
      explanation: "Steady state is a measurable **output** that reflects normal behaviour for users. CPU, restarts and breaker state are internals; the breaker opening may even be the desired mechanism. Success rate and latency, compared between control and experiment groups, say whether users were affected.",
    },
    {
      kind: 'mcq',
      prompt: "An experiment injects 500 ms of latency into 5% of calls to the search service. The experiment group's error rate rises from 0.1% to 4% and the abort rule stops it. What was the outcome?",
      options: [
        'A failed experiment: it caused errors',
        'A successful experiment: it disproved the hypothesis and found a weakness (probably a missing timeout or fallback) with a small blast radius',
        'An invalid experiment: production experiments must never cause errors',
        'Inconclusive: experiments only count if they run to completion',
      ],
      answer: 1,
      explanation: "The purpose is to try to disprove the hypothesis. Finding a difference between groups, on 5% of traffic, stopped automatically, is exactly the result the discipline is designed to produce. The follow-up is to fix the weakness and re-run.",
    },
    {
      kind: 'mcq',
      prompt: "Why does the example choose the experiment group by **hashing the request ID** rather than calling `rand.Float64() < 0.1` per request?",
      options: [
        'Hashing is faster than generating a random number',
        'Every service the request passes through (and the analysis) makes the same decision, so a request is consistently in one group',
        'Random numbers are not allowed in production code',
        'Hashing guarantees exactly 10% of requests every time',
      ],
      answer: 1,
      explanation: "A stable decision means the dependency's middleware and the measuring code agree about which group a request is in, and retries of the same request behave the same way. The share is approximately, not exactly, the percentage (104 of 1000 in run 1).",
    },
    {
      kind: 'findbug',
      prompt: "This fault-injection middleware is meant to have a small, controllable blast radius. Which line breaks that?",
      code: `func chaos(e *Experiment, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Query().Get("chaos") == "1" || e.InScope(r) {
			http.Error(w, "injected fault", http.StatusServiceUnavailable)
			return
		}
		next.ServeHTTP(w, r)
	})
}`,
      bugLines: [3],
      explanation: "Any client can add `?chaos=1` and receive the fault, bypassing the scope and the kill switch: the blast radius is now \"whoever wants it\", and the hook is a denial-of-service lever. Selection must be server-side only.",
    },
  ],
  exercises: [
    {
      id: 'b7-chaos-ex1',
      title: 'Scope an experiment: tenant opt-in, kill switch and stable hashing',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Implement `InScope(tenant, requestID)` as documented. Return false if the kill switch is off, the request ID is empty or the tenant is not in `Allow`. Otherwise hash `Name + \"/\" + requestID` with `fnv.New32a()` and return `hash % 100 < Percent`.",
        "The tests check that about `Percent`% of requests are selected, that 0 and 100 mean none and all, that the decision is stable for a request, and that the guards work.",
      ),
      starter: scopeStarter,
      solution: scopeSolution,
      hints: [
        "Check the three guards first and return false early.",
        "`h := fnv.New32a(); h.Write([]byte(...)); h.Sum32()` gives a uint32.",
        "`Percent` is a uint32 as well, so `h.Sum32()%100 < e.Percent` needs no conversion.",
      ],
      check: { type: 'test', testCode: scopeTest },
      expectedOutputDescription: "`go test` passes: bounded blast radius, stable decisions, and the tenant, ID and kill-switch guards.",
    },
    {
      id: 'b7-chaos-ex2',
      title: 'Abort conditions',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Implement `Decide(control, experiment, minRequests, maxDelta, maxControl)`, the stop rule checked during an experiment, in this order:",
        "1. **Abort** if the control group's error rate is above `maxControl` (the system is already unhealthy; stop adding faults).\n2. **Continue** if the experiment group has fewer than `minRequests` requests (not enough evidence yet).\n3. **Abort** if experiment rate minus control rate is greater than `maxDelta`.\n4. Otherwise **Continue**.",
      ),
      starter: abortStarter,
      solution: abortSolution,
      hints: [
        "Use the `Rate()` method on both groups.",
        "The order matters: an unhealthy control group aborts even when the experiment group has no requests yet.",
        "\"Greater than\" `maxDelta`: a delta exactly equal to it continues.",
      ],
      check: { type: 'test', testCode: abortTest },
      expectedOutputDescription: "`go test` passes for healthy, too-few-samples, clearly-worse, boundary and unhealthy-control cases.",
    },
  ],
  realWorld: md(
    "- **Netflix** popularized the practice with Chaos Monkey, which terminates instances in production so that services must tolerate instance loss; members of its team wrote the *Principles of Chaos Engineering* (principlesofchaos.org), which this lesson follows.\n- **Managed and open-source tooling**: AWS Fault Injection Service runs experiments against AWS resources with stop conditions tied to CloudWatch alarms; Chaos Mesh and LitmusChaos inject pod, network and resource faults into Kubernetes clusters. All of them encode the same ideas: a target selection (scope), actions (faults), and stop conditions.\n- **Google SRE**: the SRE book's chapter \"Testing for Reliability\" covers the wider testing practice that chaos experiments complement, and Google's company-wide DiRT (Disaster Recovery Testing) exercises, described in the SRE Workbook's Incident Response chapter, rehearse large-scale failures with people in the loop.",
  ),
  goConnection: {
    lessons: ['l5-middleware-essentials', 'l3-http-testing-handlers', 'l3-table-tests', 'l7-communication-resilience', 'l7-reliability-overload'],
    note: md(
      "Application-level fault injection in Go is plain `http.Handler` middleware (or a gRPC interceptor, or a wrapper around a client interface). `net/http/httptest` lets you run the whole experiment in a test without a network, which is how the example and exercises work, and how you should test your fallbacks before any production experiment. Deterministic scoping uses `hash/fnv`; injected clocks and sleeps keep the tests fast and repeatable.",
    ),
  },
  summary: [
    'Chaos engineering is experimentation: define steady state as user-visible output, hypothesize it holds, inject a realistic fault, try to disprove the hypothesis.',
    'Compare an experiment group against a concurrent control group; a difference is a finding, not a failure.',
    'Bound the blast radius with stable scoping, opt-in tenants, a per-request kill switch, automatic abort conditions and a time limit.',
    'Application-level injection (middleware, client wrappers) targets precise paths; infrastructure-level injection exercises real network and host failures.',
    'Start in tests and staging, earn your way to small production experiments, and automate the ones that pass.',
  ],
  furtherReading: [
    { title: 'Principles of Chaos Engineering', url: 'https://principlesofchaos.org/', kind: 'official' },
    { title: 'Google SRE book: Testing for Reliability', url: 'https://sre.google/sre-book/testing-reliability/', kind: 'book' },
    { title: 'AWS Well-Architected: Test reliability', url: 'https://docs.aws.amazon.com/wellarchitected/latest/reliability-pillar/test-reliability.html', kind: 'official' },
    { title: 'AWS Fault Injection Service', url: 'https://aws.amazon.com/fis/', kind: 'official' },
    { title: 'Chaos Mesh', url: 'https://chaos-mesh.org/', kind: 'official' },
    { title: 'Go: package net/http/httptest', url: 'https://pkg.go.dev/net/http/httptest', kind: 'package' },
  ],
  thinking: {
    model:
      'Chaos engineering is the scientific method aimed at your own confidence: state what users should experience, predict that it holds when something breaks, break it in a small controlled way, and look for evidence that you were wrong.',
    questions: [
      'What user-visible steady state are we measuring?',
      'What do we predict will happen when this fault is injected?',
      'Which fault is realistic: latency, errors, a dead instance, a lost zone?',
      'How small can the blast radius be, and what automatically stops the experiment?',
      'Is there a control group to compare against?',
    ],
    approach: [
      'Define steady state from user-facing metrics such as success rate and latency.',
      "Write a hypothesis: 'with X failing, success stays above Y'.",
      'Choose injection at the application level for precise paths or at the infrastructure level for real failures.',
      'Scope tightly (a few hosts or opt-in tenants), set automatic abort conditions and a time limit, and keep a kill switch.',
      'Compare against a control group, record findings, fix them, and automate the experiments that pass.',
    ],
    rulesOfThumb: [
      'No hypothesis, no experiment.',
      'Abort conditions must be automatic, not a person watching a graph.',
      'Start in tests and staging; earn your way into production.',
      'A difference from control is a finding, not a failure of the experiment.',
    ],
    misconceptions: [
      {
        myth: 'Chaos engineering means randomly breaking production.',
        reality: 'It is controlled experimentation with a hypothesis, a small blast radius and automatic abort.',
      },
      {
        myth: 'If nothing broke, the experiment was useless.',
        reality: 'A confirmed hypothesis raises justified confidence and becomes a regression test.',
      },
    ],
    models: ['predict-then-check', 'blast-radius', 'what-if-it-fails'],
  },
}
