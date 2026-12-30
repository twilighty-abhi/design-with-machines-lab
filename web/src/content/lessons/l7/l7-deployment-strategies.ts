import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l7d.ts'

export const lesson: Lesson = {
  id: 'l7-deployment-strategies',
  moduleId: 'l7-m28-deployment-strategies',
  title: 'Rolling, blue-green and canary',
  minutes: 14,
  glossary: ['sd-rolling-update', 'sd-blue-green', 'sd-canary', 'sd-feature-flag', 'sd-blast-radius', 'sd-probe'],
  objectives: [
    'Compare rolling, blue-green and canary deployments by blast radius, cost and rollback speed',
    'Make a Go service safe to roll: readiness, graceful shutdown on SIGTERM, version compatibility',
    'Automate canary analysis by comparing a canary against a concurrent baseline',
    'Plan rollbacks so they are fast, boring and rehearsed',
  ],
  skills: ['production', 'reliability', 'cloud'],
  intro: md(
    "Most outages are caused by changes, and the riskiest change is a deploy. Deployment strategies exist to limit the **blast radius** of a bad release (how many users it hurts, and for how long) and to make getting back to the previous version fast.",
    "- **Rolling update:** replace instances a few at a time. Cheap, the default in Kubernetes, but old and new versions run side by side for a while, and a rollback is another rolling update.\n- **Blue-green:** run the new version (green) next to the old (blue) at full size, then switch all traffic at once. Rollback is switching back, in seconds. Costs double capacity during the switch.\n- **Canary:** send a small share of traffic (1%, then 5%, 25%...) to the new version, compare its health with the old version, and only continue if it is as good. Smallest blast radius; needs traffic splitting and good metrics.",
    "None of these work unless the service itself cooperates. A Go service must start up and report ready correctly, shut down gracefully without dropping requests, and stay compatible with the version running next to it.",
  ),
  analogy: md(
    "Rolling is replacing the planks of a bridge while people walk on it. Blue-green is building a second bridge next to the first and moving the signs. Canary is letting a few people try the new bridge, watching them closely, and only then opening it to everyone.",
  ),
  visual: {
    spec: { kind: 'cloud', props: { scenario: 'deployment-rollout' } },
    caption: md(
      "Simulated Kubernetes rolling update (a model). Pods of the new ReplicaSet start, become **ready**, receive traffic, and only then are old pods terminated, within the limits set by `maxSurge` and `maxUnavailable`. Watch what happens if new pods never become ready: the rollout stalls instead of taking the service down. That safety net depends on your readiness probe telling the truth.",
    ),
  },
  internals: md(
    "### What a Go service must do to be rollable",
    "- **Readiness vs liveness.** Readiness says \"send me traffic\" and should be false until caches are warm and connections are up, and again during shutdown. Liveness says \"I am not wedged\" and should be cheap; a liveness probe that checks the database will restart every pod when the database blips.\n- **Graceful shutdown.** On `SIGTERM`, stop advertising readiness, keep serving while the load balancer notices, then call `http.Server.Shutdown`, which stops accepting new connections and waits for in-flight requests.\n- **Compatibility.** During a rollout, old and new versions serve together and share the database, caches and queues. Every change must work with both (next lesson: expand/contract).",
    fence(`func main() {
	srv := &http.Server{Addr: ":8080", Handler: mux}
	var ready atomic.Bool
	mux.HandleFunc("GET /readyz", func(w http.ResponseWriter, r *http.Request) {
		if !ready.Load() {
			http.Error(w, "not ready", http.StatusServiceUnavailable)
			return
		}
		w.WriteHeader(http.StatusOK)
	})

	go func() {
		if err := srv.ListenAndServe(); !errors.Is(err, http.ErrServerClosed) {
			log.Fatal(err)
		}
	}()
	ready.Store(true)

	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGTERM, os.Interrupt)
	defer stop()
	<-ctx.Done() // Kubernetes sends SIGTERM when it terminates the pod

	ready.Store(false)          // fail readiness so endpoints stop routing here
	time.Sleep(5 * time.Second) // let load balancers observe it

	shutdownCtx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	if err := srv.Shutdown(shutdownCtx); err != nil { // drains in-flight requests
		log.Printf("shutdown: %v", err)
	}
}`),
    "Keep the total under the pod's `terminationGracePeriodSeconds` (30 s by default), after which Kubernetes sends `SIGKILL`.",
    "### Canary analysis",
    "A canary is only as good as its comparison. Compare the canary with a **baseline**: instances of the *old* version receiving the same share of traffic at the same time, not with last week's numbers. Then traffic mix, time of day and dependency health affect both equally. Typical checks: error rate, latency percentiles, saturation (CPU, memory), and business metrics (checkouts per minute). Require a minimum sample size before judging, and fail fast on obvious breakage. Tools such as Argo Rollouts, Flagger and Spinnaker's Kayenta automate the steps and the analysis.",
  ),
  deepDive: md(
    "### Choosing",
    "- **Rolling:** stateless services with good readiness probes and backward-compatible changes. Cheapest; fine for most deploys.\n- **Blue-green:** when you need an instant, complete switch and instant rollback, or when old and new versions must not mix (some protocol changes). Costs double capacity and needs warm-up of the green environment before switching.\n- **Canary:** high-traffic, high-stakes services where small regressions matter and there is enough traffic for statistics at 1–5%. Needs traffic splitting (service mesh, ingress weights) and automated analysis.",
    "### Rollback",
    "A rollback should be the fastest, most practiced operation you have: one command or button, no build, no approvals during an incident. Keep the previous image and config available, keep database changes backward compatible so the old binary still works, and practice it. When a deploy coincides with an incident, roll back first and investigate later; most of the time the deploy was the cause.",
    "### Version skew",
    "In a rolling update, a user's first request may hit v2 and the next one v1. Sessions, cache entries, message formats and API responses must be readable by both. Additive changes (new optional JSON fields, new endpoints) are safe; renames and removals need two releases.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"time"
)

type Metrics struct {
	Requests, Errors int
	P99              time.Duration
}

func (m Metrics) ErrorRate() float64 {
	if m.Requests == 0 {
		return 0
	}
	return float64(m.Errors) / float64(m.Requests)
}

type Verdict string

const (
	Pass         Verdict = "pass"
	Fail         Verdict = "fail"
	Inconclusive Verdict = "inconclusive"
)

// judge compares the canary with the baseline running the old version
// at the same time, so both see the same traffic and the same
// dependencies.
func judge(base, canary Metrics) Verdict {
	switch {
	case canary.Requests < 500:
		return Inconclusive // too little data to tell
	case canary.ErrorRate()-base.ErrorRate() > 0.005:
		return Fail // more than 0.5 percentage points worse
	case canary.P99 > base.P99*12/10:
		return Fail // p99 more than 20% slower
	}
	return Pass
}

// rollout walks the traffic steps, judging each one before moving on.
func rollout(version string, observe func(pct int) (base, canary Metrics)) {
	for _, pct := range []int{1, 5, 25, 50} {
		base, canary := observe(pct)
		v := judge(base, canary)
		fmt.Printf("%s at %3d%%: %-12s (err %.2f%% vs %.2f%%, p99 %v vs %v)\\n", version, pct, v,
			canary.ErrorRate()*100, base.ErrorRate()*100, canary.P99, base.P99)
		switch v {
		case Fail:
			fmt.Printf("%s: rolling back to 0%%\\n", version)
			return
		case Inconclusive:
			fmt.Printf("%s: holding at %d%% for more data\\n", version, pct)
			return
		}
	}
	fmt.Printf("%s: promoted to 100%%\\n", version)
}

func main() {
	ms := time.Millisecond
	base := Metrics{Requests: 20_000, Errors: 40, P99: 180 * ms}

	rollout("v2", func(pct int) (Metrics, Metrics) {
		return base, Metrics{Requests: pct * 1000, Errors: pct * 2, P99: 185 * ms}
	})
	rollout("v3", func(pct int) (Metrics, Metrics) {
		// slower only under load: p99 grows with its share of traffic
		p99 := 180*ms + time.Duration(pct)*4*ms
		return base, Metrics{Requests: pct * 1000, Errors: pct * 2, P99: p99}
	})
	rollout("v4", func(pct int) (Metrics, Metrics) {
		return base, Metrics{Requests: 120, Errors: 0, P99: 170 * ms}
	})
}`,
    expectedOutput: `v2 at   1%: pass         (err 0.20% vs 0.20%, p99 185ms vs 180ms)
v2 at   5%: pass         (err 0.20% vs 0.20%, p99 185ms vs 180ms)
v2 at  25%: pass         (err 0.20% vs 0.20%, p99 185ms vs 180ms)
v2 at  50%: pass         (err 0.20% vs 0.20%, p99 185ms vs 180ms)
v2: promoted to 100%
v3 at   1%: pass         (err 0.20% vs 0.20%, p99 184ms vs 180ms)
v3 at   5%: pass         (err 0.20% vs 0.20%, p99 200ms vs 180ms)
v3 at  25%: fail         (err 0.20% vs 0.20%, p99 280ms vs 180ms)
v3: rolling back to 0%
v4 at   1%: inconclusive (err 0.00% vs 0.20%, p99 170ms vs 180ms)
v4: holding at 1% for more data`,
  },
  walkthrough: [
    { lines: [8, 26], text: "`Metrics` is what the monitoring system reports for one group of instances over the analysis window. `Verdict` is a string type with three named constants, so it prints readably." },
    { lines: [28, 41], text: "`judge` applies fixed rules: too few requests is *inconclusive*, not *pass*; then an absolute error-rate margin (0.5 percentage points) and a relative latency margin (20%). `base.P99*12/10` keeps the arithmetic in integer `Duration`s." },
    { lines: [43, 60], text: "`rollout` is the controller loop: 1% → 5% → 25% → 50%, judging each step. Fail means roll back immediately; inconclusive means wait (here: stop and report). Only four passes promote to 100%." },
    { lines: [66, 68], text: "v2 is slightly slower (185 vs 180 ms) but within the margin at every step: promoted." },
    { lines: [69, 73], text: "v3 is a regression that only appears under load: at 1% and 5% its p99 is within 20%, at 25% it is 280 ms, 56% slower. It is rolled back having hurt a quarter of traffic for one analysis window instead of everyone." },
    { lines: [74, 76], text: "v4's canary got only 120 requests. Its numbers look *better* than baseline, but 120 samples say almost nothing about p99 or a 0.2% error rate, so the controller holds rather than promoting on noise." },
  ],
  mistakes: [
    {
      title: 'Comparing the canary with historical data instead of a live baseline',
      explanation: "\"Canary error rate 0.4%, yesterday's was 0.2%: fail\" might just mean today a dependency is flaky for everyone. \"Canary p99 is better than last week\" might be the quiet Sunday traffic. Compare with old-version instances serving the same traffic at the same time, so shared conditions cancel out.",
    },
    {
      title: 'Exiting immediately on SIGTERM',
      wrong: `<-ctx.Done()
os.Exit(0) // in-flight requests are cut off; new ones may still be routed here`,
      right: `<-ctx.Done()
ready.Store(false)
time.Sleep(5 * time.Second)
srv.Shutdown(shutdownCtx) // stop accepting, drain in-flight requests`,
      explanation: "Endpoint removal is asynchronous: for a few seconds after SIGTERM, load balancers may still send requests to the pod. Exiting at once turns every rolling update into a burst of connection errors. Fail readiness, wait, then drain with `Shutdown`.",
    },
    {
      title: 'A liveness probe that checks dependencies',
      wrong: `mux.HandleFunc("GET /livez", func(w http.ResponseWriter, r *http.Request) {
	if err := db.PingContext(r.Context()); err != nil {
		http.Error(w, "db down", http.StatusServiceUnavailable) // kubelet restarts the pod
		return
	}
})`,
      right: `// liveness: is this process healthy? (cheap, no dependencies)
// readiness: should it get traffic right now? (may consider dependencies, carefully)`,
      explanation: "If the database has a short outage, every pod fails liveness and is restarted at the same time, turning a dependency blip into a full outage with cold caches. Keep liveness local; use readiness, and even then think about whether failing readiness everywhere at once helps anyone.",
    },
  ],
  bestPractices: [
    "Make every deploy backward compatible with the version running next to it.",
    "Implement readiness honestly and shut down gracefully: fail readiness, wait, then `http.Server.Shutdown`.",
    "Use canaries with automated analysis against a live baseline for high-stakes services; require a minimum sample size.",
    "Keep rollback one fast, practiced step, and roll back first when a deploy coincides with an incident.",
    "Deploy small changes often: smaller diffs make failures rarer and easier to attribute.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'Which strategy gives the fastest, most complete rollback, at the cost of running two full environments?',
      options: ['Rolling update', 'Blue-green', 'Canary', 'Recreate (stop all, start all)'],
      answer: 1,
      explanation: "Blue-green keeps the old environment running at full size, so rollback is flipping traffic back. Rolling rollbacks are another rollout; canary rollbacks are fast but only cover the canary share.",
    },
    {
      kind: 'mcq',
      prompt: 'A canary at 1% served 150 requests with zero errors and a p99 lower than baseline. What should an automated analysis do?',
      options: [
        'Promote: it is strictly better',
        'Treat it as inconclusive and keep collecting data',
        'Roll back: low traffic means it is broken',
        'Skip straight to 100%',
      ],
      answer: 1,
      explanation: "150 requests cannot show a 0.2% error rate or a stable p99. Without a minimum sample size the analysis would promote on noise. (A canary that fails most of its few requests is different: fail fast.)",
    },
    {
      kind: 'findbug',
      prompt: 'Rolling updates of this service cause a short burst of connection errors every time. Which line is the problem?',
      code: `ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGTERM)
defer stop()
go srv.ListenAndServe()
ready.Store(true)
<-ctx.Done()
srv.Close()`,
      bugLines: [6],
      explanation: "`Close` immediately closes all listeners and connections, cutting off in-flight requests. Use `Shutdown` with a timeout context (after failing readiness and waiting briefly) so in-flight requests complete.",
    },
  ],
  exercises: [
    {
      id: 'l7-deployment-strategies-ex1',
      title: 'A canary judge with fail-fast',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement `Judge(base, canary Metrics, minRequests int) Verdict`. Apply these rules **in this order** and return the first that matches:",
        "1. **Fail** if the canary has at least 20 requests and an error rate of 50% or more (obviously broken: don't wait for more data).\n2. **Inconclusive** if the canary has fewer than `minRequests` requests.\n3. **Fail** if the canary error rate exceeds the baseline's by more than 0.005 (0.5 percentage points).\n4. **Fail** if the canary p99 is more than 20% above the baseline p99.\n5. Otherwise **Pass**.",
      ),
      starter: `package main

import (
	"fmt"
	"time"
)

type Metrics struct {
	Requests, Errors int
	P99              time.Duration
}

func (m Metrics) ErrorRate() float64 {
	if m.Requests == 0 {
		return 0
	}
	return float64(m.Errors) / float64(m.Requests)
}

type Verdict string

const (
	Pass         Verdict = "pass"
	Fail         Verdict = "fail"
	Inconclusive Verdict = "inconclusive"
)

// Judge decides a canary step. Rules, in priority order:
//  1. Fail fast: at least 20 canary requests and an error rate >= 50%.
//  2. Inconclusive: fewer than minRequests canary requests.
//  3. Fail: canary error rate more than 0.5 percentage points above baseline.
//  4. Fail: canary p99 more than 20% above baseline p99.
//  5. Otherwise Pass.
func Judge(base, canary Metrics, minRequests int) Verdict {
	// TODO: apply the rules above, in order.
	return Pass
}

func main() {
	ms := time.Millisecond
	base := Metrics{Requests: 20_000, Errors: 40, P99: 200 * ms}
	fmt.Println(
		Judge(base, Metrics{Requests: 30, Errors: 30, P99: 5 * ms}, 500),
		Judge(base, Metrics{Requests: 300, Errors: 0, P99: 150 * ms}, 500),
		Judge(base, Metrics{Requests: 1000, Errors: 2, P99: 210 * ms}, 500),
	)
}`,
      solution: `package main

import (
	"fmt"
	"time"
)

type Metrics struct {
	Requests, Errors int
	P99              time.Duration
}

func (m Metrics) ErrorRate() float64 {
	if m.Requests == 0 {
		return 0
	}
	return float64(m.Errors) / float64(m.Requests)
}

type Verdict string

const (
	Pass         Verdict = "pass"
	Fail         Verdict = "fail"
	Inconclusive Verdict = "inconclusive"
)

// Judge decides a canary step. Rules, in priority order:
//  1. Fail fast: at least 20 canary requests and an error rate >= 50%.
//  2. Inconclusive: fewer than minRequests canary requests.
//  3. Fail: canary error rate more than 0.5 percentage points above baseline.
//  4. Fail: canary p99 more than 20% above baseline p99.
//  5. Otherwise Pass.
func Judge(base, canary Metrics, minRequests int) Verdict {
	switch {
	case canary.Requests >= 20 && canary.ErrorRate() >= 0.5:
		return Fail
	case canary.Requests < minRequests:
		return Inconclusive
	case canary.ErrorRate()-base.ErrorRate() > 0.005:
		return Fail
	case canary.P99 > base.P99*12/10:
		return Fail
	}
	return Pass
}

func main() {
	ms := time.Millisecond
	base := Metrics{Requests: 20_000, Errors: 40, P99: 200 * ms}
	fmt.Println(
		Judge(base, Metrics{Requests: 30, Errors: 30, P99: 5 * ms}, 500),
		Judge(base, Metrics{Requests: 300, Errors: 0, P99: 150 * ms}, 500),
		Judge(base, Metrics{Requests: 1000, Errors: 2, P99: 210 * ms}, 500),
	)
}`,
      hints: [
        "A `switch` with no tag (`switch { case cond: ... }`) evaluates cases top to bottom, which encodes the rule order directly.",
        "Use the `ErrorRate` method for both groups.",
        "For the latency rule, `canary.P99 > base.P99*12/10` stays in integer durations; `*12/10` is 1.2×.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"testing"
	"time"
)

func TestJudge(t *testing.T) {
	ms := time.Millisecond
	base := Metrics{Requests: 20_000, Errors: 40, P99: 200 * ms} // 0.2% errors
	cases := []struct {
		name   string
		canary Metrics
		want   Verdict
	}{
		{"healthy", Metrics{1000, 2, 210 * ms}, Pass},
		{"too little data", Metrics{300, 0, 150 * ms}, Inconclusive},
		{"crashing canary fails before min requests", Metrics{30, 30, 5 * ms}, Fail},
		{"fail-fast needs 20 requests", Metrics{10, 10, 5 * ms}, Inconclusive},
		{"exactly half failing", Metrics{40, 20, 100 * ms}, Fail},
		{"error rate +0.4pp is still ok", Metrics{1000, 6, 200 * ms}, Pass},
		{"error rate +0.6pp fails", Metrics{1000, 8, 200 * ms}, Fail},
		{"p99 exactly +20% is ok", Metrics{1000, 2, 240 * ms}, Pass},
		{"p99 +20.5% fails", Metrics{1000, 2, 241 * ms}, Fail},
		{"better than baseline", Metrics{5000, 0, 150 * ms}, Pass},
	}
	for _, c := range cases {
		if got := Judge(base, c.canary, 500); got != c.want {
			t.Errorf("%s: Judge(%+v) = %s, want %s", c.name, c.canary, got, c.want)
		}
	}
}` },
      expectedOutputDescription: '`TestJudge` passes; the program prints `fail inconclusive pass`.',
    },
  ],
  summary: [
    'Rolling is cheap and gradual, blue-green switches and rolls back instantly at double cost, canary minimizes blast radius with analysis.',
    'Services must cooperate: honest readiness, graceful shutdown on SIGTERM, compatibility with the version beside them.',
    'Judge canaries against a live baseline with minimum sample sizes and fail-fast rules.',
    'Rollback should be one practiced step, possible because changes stay backward compatible.',
  ],
  furtherReading: [
    { title: 'Kubernetes: Deployments (rolling update strategy)', url: 'https://kubernetes.io/docs/concepts/workloads/controllers/deployment/', kind: 'official' },
    { title: 'Kubernetes: Configure liveness, readiness and startup probes', url: 'https://kubernetes.io/docs/tasks/configure-pod-container/configure-liveness-readiness-startup-probes/', kind: 'official' },
    { title: 'net/http: Server.Shutdown', url: 'https://pkg.go.dev/net/http#Server.Shutdown', kind: 'package' },
    { title: 'Google SRE workbook: Canarying releases', url: 'https://sre.google/workbook/canarying-releases/', kind: 'book' },
    { title: 'Argo Rollouts', url: 'https://argoproj.github.io/rollouts/', kind: 'official' },
  ],
  thinking: {
    model:
      'A deploy is a controlled experiment on live users. The strategy decides how many users are in the experiment at once (blast radius), how quickly you can tell it went wrong (detection) and how quickly you can undo it (rollback); each option trades those against cost.',
    questions: [
      'If this release is bad, how many users does it hurt, and for how long?',
      'Can the old and new versions run side by side against the same database, caches and queues?',
      'Which signal will show it is bad, compared against which baseline?',
      'Is rollback one practised command, and how long does it take?',
      'Can we afford double capacity for a blue-green switch?',
    ],
    approach: [
      'Check the service is rollable: honest readiness, graceful SIGTERM handling, compatibility with the previous version.',
      'Match the strategy to the risk: rolling for routine changes, canary for risky ones, blue-green when you need an instant switch back.',
      'For a canary, compare against a concurrent baseline with minimum sample sizes and automatic abort rules.',
      'Advance in steps, and pause long enough at each to catch slow failures.',
      'Rehearse rollback regularly so it is boring when it is needed.',
    ],
    rulesOfThumb: [
      'Compare a canary with a live baseline, not with last week\'s numbers.',
      'A rolling update means minutes of version skew; design every change to tolerate it.',
      'If rolling back needs a meeting, it is too slow.',
    ],
    misconceptions: [
      {
        myth: 'Blue-green removes the need for backward compatibility.',
        reality: 'Both versions still share data stores, and switching back after the new version has written data requires the old version to read it.',
      },
      {
        myth: 'A canary at 1% for five minutes proves a release safe.',
        reality: 'Low traffic gives too few samples to detect small regressions, and slow failures such as leaks show up later. Size steps and pauses for both.',
      },
    ],
    models: ['blast-radius', 'reversible-decisions', 'name-the-tradeoff'],
  },
}
