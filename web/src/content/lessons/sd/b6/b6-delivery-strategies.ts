import type { Lesson } from '../../../../types/content.ts'
import { fence, md } from './md.ts'

const exampleCode = `package main

import (
	"fmt"
	"hash/fnv"
)

// bucket maps a user id to a stable number in [0, 100).
func bucket(userID string) uint32 {
	h := fnv.New32a()
	h.Write([]byte(userID))
	return h.Sum32() % 100
}

// route sends a user to the canary if their bucket is below the percentage.
// The same user always gets the same answer for the same percentage.
func route(userID string, percent uint32) string {
	if bucket(userID) < percent {
		return "v2"
	}
	return "v1"
}

// serve simulates one request. v2 has a bug that breaks requests for
// users whose id ends in 7 (about 10% of users); both versions fail 1 request in 1000.
func serve(version string, n int) bool {
	if version == "v2" && n%10 == 7 {
		return false
	}
	return n%1000 != 999
}

func main() {
	const users = 20000
	for _, pct := range []uint32{5, 25, 50} {
		req := map[string]int{}
		errs := map[string]int{}
		for n := range users {
			v := route(fmt.Sprintf("user-%d", n), pct)
			req[v]++
			if !serve(v, n) {
				errs[v]++
			}
		}
		rate := func(v string) float64 { return float64(errs[v]) / float64(req[v]) }
		fmt.Printf("canary %3d%%: v2 got %5d users, error rate v1 %.2f%% v2 %.2f%%\\n",
			pct, req["v2"], 100*rate("v1"), 100*rate("v2"))
		if req["v2"] >= 500 && rate("v2") > rate("v1")+0.01 {
			fmt.Println("rollback: canary error rate exceeds the baseline by more than 1 point")
			fmt.Printf("users exposed to v2: %d of %d\\n", req["v2"], users)
			return
		}
	}
	fmt.Println("all stages healthy: promote v2 to 100%")
}
`

const canaryStarter = `package main

import (
	"fmt"
)

// InCanary reports whether userID belongs to the canary group of the rollout
// called name when percent (0-100) of users should get the new version.
// The bucket is the 32-bit FNV-1a hash of name + "/" + userID, modulo 100;
// the user is in the canary when bucket < percent.
func InCanary(name, userID string, percent int) bool {
	// TODO: use hash/fnv (fnv.New32a) for a stable bucket.
	return false
}

func main() {
	for _, u := range []string{"alice", "bob", "carol"} {
		fmt.Println(u, InCanary("checkout-v2", u, 50))
	}
}
`

const canarySolution = `package main

import (
	"fmt"
	"hash/fnv"
)

// InCanary reports whether userID belongs to the canary group of the rollout
// called name when percent (0-100) of users should get the new version.
// The bucket is the 32-bit FNV-1a hash of name + "/" + userID, modulo 100;
// the user is in the canary when bucket < percent.
func InCanary(name, userID string, percent int) bool {
	if percent <= 0 {
		return false
	}
	if percent >= 100 {
		return true
	}
	h := fnv.New32a()
	h.Write([]byte(name + "/" + userID))
	return h.Sum32()%100 < uint32(percent)
}

func main() {
	for _, u := range []string{"alice", "bob", "carol"} {
		fmt.Println(u, InCanary("checkout-v2", u, 50))
	}
}
`

const canaryTest = `package main

import (
	"fmt"
	"hash/fnv"
	"testing"
)

func refBucket(name, user string) uint32 {
	h := fnv.New32a()
	h.Write([]byte(name + "/" + user))
	return h.Sum32() % 100
}

func TestExactBucketing(t *testing.T) {
	for i := range 200 {
		user := fmt.Sprintf("u%d", i)
		b := int(refBucket("checkout-v2", user))
		for _, p := range []int{1, 10, 37, 50, 99} {
			if got, want := InCanary("checkout-v2", user, p), b < p; got != want {
				t.Fatalf("InCanary(checkout-v2, %s, %d) = %v, want %v (bucket %d)", user, p, got, want, b)
			}
		}
	}
}

func TestEdges(t *testing.T) {
	for i := range 100 {
		u := fmt.Sprintf("u%d", i)
		if InCanary("r", u, 0) || InCanary("r", u, -5) {
			t.Fatalf("percent <= 0 must exclude everyone (%s)", u)
		}
		if !InCanary("r", u, 100) || !InCanary("r", u, 150) {
			t.Fatalf("percent >= 100 must include everyone (%s)", u)
		}
	}
}

func TestShareAndMonotonic(t *testing.T) {
	in := 0
	for i := range 10000 {
		u := fmt.Sprintf("user-%d", i)
		if InCanary("search-v3", u, 10) {
			in++
			if !InCanary("search-v3", u, 25) {
				t.Fatalf("%s is in the canary at 10%% but not at 25%%: ramping up must not move users back", u)
			}
		}
	}
	if in < 850 || in > 1150 {
		t.Fatalf("%d of 10000 users at 10%%, want about 1000", in)
	}
}

func TestRolloutsAreIndependent(t *testing.T) {
	both, a := 0, 0
	for i := range 10000 {
		u := fmt.Sprintf("user-%d", i)
		x := InCanary("search-v3", u, 10)
		y := InCanary("checkout-v2", u, 10)
		if x {
			a++
		}
		if x && y {
			both++
		}
	}
	if both > a/2 {
		t.Fatalf("%d of %d users are in both canaries: different rollouts should pick different users", both, a)
	}
}
`

const analyzeStarter = `package main

import "fmt"

// Counts are the requests and errors observed for one version during a step.
type Counts struct{ Requests, Errors int }

type Verdict string

const (
	Wait     Verdict = "wait"
	Promote  Verdict = "promote"
	Rollback Verdict = "rollback"
)

// Analyze compares a canary with the baseline (the old version, observed
// over the same period).
//   - Fewer than minRequests canary requests: Wait (not enough evidence).
//   - Canary error rate > baseline error rate + maxExtra: Rollback.
//   - Otherwise: Promote to the next step.
//
// A version with zero requests has an error rate of 0.
func Analyze(baseline, canary Counts, minRequests int, maxExtra float64) Verdict {
	// TODO
	return Promote
}

func rate(c Counts) float64 {
	if c.Requests == 0 {
		return 0
	}
	return float64(c.Errors) / float64(c.Requests)
}

func main() {
	base := Counts{Requests: 19000, Errors: 19}
	fmt.Println(Analyze(base, Counts{Requests: 120, Errors: 1}, 500, 0.01))
	fmt.Println(Analyze(base, Counts{Requests: 1000, Errors: 88}, 500, 0.01))
	fmt.Println(Analyze(base, Counts{Requests: 1000, Errors: 3}, 500, 0.01))
}
`

const analyzeSolution = `package main

import "fmt"

// Counts are the requests and errors observed for one version during a step.
type Counts struct{ Requests, Errors int }

type Verdict string

const (
	Wait     Verdict = "wait"
	Promote  Verdict = "promote"
	Rollback Verdict = "rollback"
)

// Analyze compares a canary with the baseline (the old version, observed
// over the same period).
//   - Fewer than minRequests canary requests: Wait (not enough evidence).
//   - Canary error rate > baseline error rate + maxExtra: Rollback.
//   - Otherwise: Promote to the next step.
//
// A version with zero requests has an error rate of 0.
func Analyze(baseline, canary Counts, minRequests int, maxExtra float64) Verdict {
	if canary.Requests < minRequests {
		return Wait
	}
	if rate(canary) > rate(baseline)+maxExtra {
		return Rollback
	}
	return Promote
}

func rate(c Counts) float64 {
	if c.Requests == 0 {
		return 0
	}
	return float64(c.Errors) / float64(c.Requests)
}

func main() {
	base := Counts{Requests: 19000, Errors: 19}
	fmt.Println(Analyze(base, Counts{Requests: 120, Errors: 1}, 500, 0.01))
	fmt.Println(Analyze(base, Counts{Requests: 1000, Errors: 88}, 500, 0.01))
	fmt.Println(Analyze(base, Counts{Requests: 1000, Errors: 3}, 500, 0.01))
}
`

const analyzeTest = `package main

import "testing"

func TestAnalyze(t *testing.T) {
	base := Counts{Requests: 10000, Errors: 10} // 0.1%
	tests := []struct {
		name   string
		base   Counts
		canary Counts
		want   Verdict
	}{
		{"too few requests", base, Counts{499, 0}, Wait},
		{"too few requests even with errors", base, Counts{100, 50}, Wait},
		{"healthy", base, Counts{1000, 5}, Promote},
		{"slightly worse but within the limit", base, Counts{1000, 10}, Promote},
		{"over the limit", base, Counts{1000, 12}, Rollback},
		{"clearly broken", base, Counts{2000, 400}, Rollback},
		{"no baseline traffic, healthy canary", Counts{}, Counts{500, 4}, Promote},
		{"no baseline traffic, failing canary", Counts{}, Counts{500, 6}, Rollback},
	}
	for _, tt := range tests {
		if got := Analyze(tt.base, tt.canary, 500, 0.01); got != tt.want {
			t.Errorf("%s: Analyze(%v, %v) = %q, want %q", tt.name, tt.base, tt.canary, got, tt.want)
		}
	}
}
`

const httpRoute = `apiVersion: gateway.networking.k8s.io/v1
kind: HTTPRoute
metadata:
  name: hello
spec:
  parentRefs:
    - name: public-gateway
  hostnames:
    - hello.example.com
  rules:
    - backendRefs:
        - name: hello-stable   # Service selecting the v1 Pods
          port: 80
          weight: 95
        - name: hello-canary   # Service selecting the v2 Pods
          port: 80
          weight: 5`

export const lesson: Lesson = {
  id: 'b6-delivery-strategies',
  moduleId: 'b6-m5-delivery',
  title: 'Rolling, blue-green and canary releases',
  minutes: 16,
  glossary: ['sd-rolling-update', 'sd-blue-green', 'sd-canary', 'sd-feature-flag', 'sd-expand-contract', 'sd-blast-radius'],
  objectives: [
    'Compare rolling, blue-green and canary releases by blast radius, rollback speed and cost',
    'Route a deterministic, sticky percentage of users to a canary with a stable hash',
    'Decide automatically whether to promote or roll back a canary from error rates',
    'Plan database changes with expand/contract so two versions can run at once',
  ],
  skills: ['cloud', 'production', 'reliability'],
  intro: md(
    "A deploy is the riskiest moment in a service's day: most incidents are caused by a change. You cannot make changes risk-free, but you can choose **how many users a bad change reaches** (blast radius) and **how quickly you can undo it** (time to recover). Release strategies are different answers to those two questions.",
    "- **Rolling update**: replace instances a few at a time. Cheap and the Kubernetes default.\n- **Blue-green**: run the new version (green) next to the old (blue) at full size, then switch all traffic at once; switch back to roll back.\n- **Canary**: send a small share of traffic to the new version, compare it with the old, and widen the share step by step only while it stays healthy.",
    "All three share one hard constraint: for some period, **two versions run at once** (or traffic can move back to the old one), so the new version must be compatible with the old one's data and clients. This lesson covers the strategies, how a canary decides, and the database discipline that makes any of them safe.",
  ),
  analogy: md(
    "A restaurant changing its menu has the same choices. It can swap dishes one table at a time over an evening (rolling). It can set up a second kitchen with the new menu and, at 7 pm, send every new order there, keeping the old kitchen warm in case something goes wrong (blue-green). Or it can offer the new dish to one table in twenty, watch whether plates come back half-eaten, and only then put it on every menu (canary).",
    "The kitchen's shared pantry is the database: whichever approach it picks, both menus must work with the same ingredients while the change is under way.",
  ),
  visual: {
    spec: { kind: 'cloud', props: { scenario: 'deployment-rollout' } },
    caption: md(
      "Simulation (model). The **RollingUpdate** tab steps a Deployment from v1 to v2 under `maxSurge`/`maxUnavailable`; tick \"v2 fails readiness\" to see the rollout stall with v1 still serving, then roll back. **Blue/green** walks through deploying green alongside blue, testing it privately and switching the Service selector. **Canary** compares a Service-based split (share follows Pod counts) with a Gateway API HTTPRoute (share follows explicit weights).",
    ),
  },
  internals: md(
    "### Rolling update",
    "The Deployment controller creates a new ReplicaSet and moves Pods from old to new within the `maxSurge`/`maxUnavailable` bounds, waiting for each new Pod to pass readiness (lesson b6-cloud-kubernetes). Every user may hit either version during the rollout, and the blast radius grows automatically as the rollout proceeds: readiness checks only catch a version that cannot start, not one that returns wrong answers or 1% more errors. Rollback (`kubectl rollout undo`) is another rolling update, so it takes as long as the forward rollout.",
    "### Blue-green",
    "Two complete environments (two Deployments, labelled `version: blue` and `version: green`). The Service selector, a load balancer target group or DNS decides which one is live. You deploy and test green with no user traffic, switch in one step, and keep blue running so rollback is the same one-step switch. Costs: double capacity during the switch, and an all-at-once cutover: if green has a bug your tests missed, everyone sees it until you switch back. Long-lived connections (WebSockets, gRPC streams, keep-alive) stay on blue until they reconnect.",
    "### Canary",
    "Run a small number of new-version instances and send them a controlled share of traffic, then compare the canary's **error rate and latency against the baseline** (the old version, measured over the same time window, so time-of-day effects cancel). If they match, widen the share (for example 1% → 5% → 25% → 50% → 100%); if not, send all traffic back. How the share is set matters:",
    "- **By instance count** behind one Service: 1 canary Pod of 10 gets about 10% of connections. Coarse, and per-connection, not per-user.\n- **By weight** at a proxy (Gateway API `HTTPRoute` `backendRefs[].weight`, a service mesh, a cloud load balancer): precise percentages independent of Pod counts.\n- **By user**: hash a stable key (user id, account id) into buckets and route the bucket range to the canary. Each user consistently sees one version, which avoids a user bouncing between old and new UI or semantics on every request, and lets you exclude or target cohorts (employees first).",
    "### Releasing vs deploying: feature flags",
    "A feature flag puts the new behaviour behind a runtime switch, so you can **deploy** code with the feature off and **release** it later, to a percentage of users, without another deploy. Flags give the same per-user canary at the feature level and the fastest rollback (flip the flag). Their cost is code paths that must be tested in both states and removed afterwards.",
    "### The database constraint: expand, migrate, contract",
    "Old and new code share one database. A migration that renames a column breaks the old version the moment it runs, and makes rollback of the code impossible. Split every incompatible change into backward-compatible steps (\"parallel change\"):",
    "1. **Expand**: add the new column/table; old code ignores it. New code writes both old and new, reads old.\n2. **Migrate**: backfill existing rows; switch reads to the new column.\n3. **Contract**: once no running version (and no version you might roll back to) uses the old column, drop it in a later release.",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Canary by weight at the gateway',
        design: {
          nodes: [
            { id: 'client', kind: 'client', label: 'Users', x: 90, y: 300 },
            { id: 'gw', kind: 'api-gateway', label: 'Gateway (HTTPRoute)', x: 300, y: 300, config: { 'weight v1': 95, 'weight v2': 5 } },
            { id: 'v1', kind: 'go-service', label: 'hello v1 (stable)', x: 560, y: 180, replicas: 9 },
            { id: 'v2', kind: 'go-service', label: 'hello v2 (canary)', x: 560, y: 420, replicas: 1 },
            { id: 'db', kind: 'postgres', label: 'PostgreSQL (shared)', x: 820, y: 300, config: { schema: 'expanded: works for v1 and v2' } },
            { id: 'mon', kind: 'monitoring', label: 'Canary analysis', x: 300, y: 520, config: { compare: 'v2 vs v1 error rate, p99' } },
          ],
          edges: [
            { id: 'e1', from: 'client', to: 'gw', protocol: 'https' },
            { id: 'e2', from: 'gw', to: 'v1', protocol: 'http', label: '95%' },
            { id: 'e3', from: 'gw', to: 'v2', protocol: 'http', label: '5%' },
            { id: 'e4', from: 'v1', to: 'db', protocol: 'sql' },
            { id: 'e5', from: 'v2', to: 'db', protocol: 'sql' },
            { id: 'e6', from: 'v1', to: 'mon', protocol: 'otlp', async: true },
            { id: 'e7', from: 'v2', to: 'mon', protocol: 'otlp', async: true },
          ],
          flows: [
            {
              id: 'f1',
              name: 'A request routed to the canary',
              steps: [
                { edge: 'e1' },
                { edge: 'e3', note: 'The gateway sends about 5% of requests to v2.' },
                { edge: 'e5', note: 'Both versions use the same schema, so v2 must not break v1 (expand/contract).' },
                { edge: 'e5', reverse: true },
                { edge: 'e3', reverse: true },
                { edge: 'e1', reverse: true },
                { edge: 'e7', note: 'Metrics are labelled by version, so the analysis compares v2 against v1 over the same window.' },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "The deciding component is not the router but the **analysis**: per-version metrics compared side by side. Without version-labelled metrics, a canary is just a slower rolling update.",
    ),
  },
  tradeoffs: md(
    "### At a glance",
    "- **Rolling**: extra capacity up to `maxSurge`; a bug's blast radius grows with the rollout; rollback is another rollout (minutes); needs good readiness probes.\n- **Blue-green**: 2× capacity during the switch; blast radius is 100% at cutover; rollback is switching back (seconds); needs switchable routing.\n- **Canary**: a few extra instances; blast radius is the canary share; rollback is setting its weight to 0 (seconds); needs weighted or per-user routing, per-version metrics and an analysis.",
    "- **Rolling** fits most internal services and small teams: no extra tooling. Add `minReadySeconds` and good readiness checks; accept that semantic bugs reach everyone.\n- **Blue-green** fits when you need a fast, all-or-nothing switch and a full pre-production test on production infrastructure (e.g. a release coordinated with a client app), and capacity is affordable. It does not limit blast radius at cutover.\n- **Canary** fits high-traffic, user-facing services with good metrics: there is enough traffic for a 1–5% sample to show a difference within minutes. On a service with 10 requests a minute, a 5% canary sees one request every two minutes and tells you nothing; use a longer bake time, a larger step, or rely on tests.",
    "Strategies combine: canary at the traffic layer, feature flags for risky behaviour, and expand/contract for the schema. Whatever you pick, define **in advance** what \"healthy\" means (which metrics, which thresholds, how long), or the decision becomes a judgment call under pressure.",
  ),
  example: {
    runnable: true,
    code: exampleCode,
    expectedOutput: `canary   5%: v2 got  1000 users, error rate v1 0.09% v2 8.80%
rollback: canary error rate exceeds the baseline by more than 1 point
users exposed to v2: 1000 of 20000`,
  },
  walkthrough: [
    { lines: [8, 13], text: "`bucket` hashes the user id with FNV-1a (`hash/fnv`) and takes it modulo 100. The hash is deterministic across processes and machines, unlike Go's map iteration order or `math/rand` without a seed, so every gateway replica routes a given user the same way." },
    { lines: [15, 22], text: "A user is in the canary when their bucket is below the percentage. Raising the percentage only **adds** buckets, so users who already saw v2 keep seeing it as the rollout widens." },
    { lines: [24, 31], text: "A simulated service. v2 has a bug that breaks requests for about 10% of users; both versions fail 1 request in 1000 for unrelated reasons, which is the baseline noise a canary analysis must tolerate." },
    { lines: [33, 47], text: "For each stage (5%, 25%, 50%) send one request per user through the router and count requests and errors **per version**. Comparing against v1 in the same window is what separates \"v2 is broken\" from \"everything is having a bad minute\"." },
    { lines: [48, 52], text: "The decision rule: once the canary has enough requests to be meaningful (500 here), roll back if its error rate exceeds the baseline's by more than one percentage point. At 5% the bug is already obvious (8.80% vs 0.09%), so only 1,000 of 20,000 users ever saw v2." },
    { lines: [54, 54], text: "Only if every stage passes is v2 promoted to everyone. In production each stage also has a minimum bake time, so slow-burning problems (memory leaks, rising latency) have a chance to show up." },
  ],
  failureExperiment: {
    spec: { kind: 'cloud', props: { scenario: 'deployment-rollout' } },
    instructions: md(
      "**In the simulation:**",
      "1. On **RollingUpdate**, tick \"v2 fails readiness\" and step to the end. The rollout stalls with v1 Pods still serving, because readiness gates each step. Now imagine v2 starts and passes readiness but returns wrong prices: a rolling update would carry it to 100%.\n2. On **Blue/green**, step to \"Switch the selector\": every new connection moves at once. Compare with **Canary**, where you choose the share.",
      "**In the Go example (real execution):**",
      "1. Fix the bug: change line 27 to `if version == \"v2\" && n%10 == 7 && false {`. The canary passes 5%, 25% and 50% with error rates around 0.1% for both versions and is promoted.\n2. Restore the bug and change the stages on line 35 to `[]uint32{100}` (a big-bang release). All 20,000 users get v2, the v1 error rate prints `NaN%` because no baseline traffic is left (0/0), the comparison with `NaN` is false, and the program happily prints `all stages healthy`. Every user saw the bug and nothing detected it.\n3. Change `500` on line 48 to `5000`. The 5% stage no longer has enough samples to decide, and neither has the 25% stage (4,998 requests), so the broken version is widened to 50% (9,997 users) before it is caught: a minimum sample size protects against noise but costs exposure.",
      "Why: a canary is only as good as its comparison. You need per-version metrics, a baseline in the same window, a sample big enough to see the difference, and a rule decided before the release.",
    ),
  },
  production: md(
    "### Weighted canary with Gateway API",
    fence(httpRoute, 'yaml'),
    "Two Services (`hello-stable`, `hello-canary`) select the two Deployments; the `HTTPRoute` splits requests 95/5 by weight regardless of how many Pods each side has. Change the weights to widen the canary; set the canary to 0 to roll back. Progressive-delivery controllers such as Argo Rollouts or Flagger automate the steps and run the metric analysis for you.",
    "### Blue-green switch with a Service",
    fence(`kubectl patch service hello -p '{"spec":{"selector":{"app":"hello","version":"green"}}}'`, 'bash'),
    "### Operational checklist",
    "- Label every metric and log line with the version (image tag or build revision), or you cannot compare canary and baseline.\n- Decide the analysis up front: metrics (error rate, p99 latency, saturation), thresholds, minimum requests and bake time per step.\n- Make rollback fast and boring: one command or automatic, practised regularly.\n- Keep schema changes expand/contract and keep the previous release's code compatible, so rolling back the code never requires rolling back the database.\n- Watch long-lived connections: shifting weights only affects new connections or requests, depending on the proxy.",
  ),
  mistakes: [
    {
      title: 'Random per-request routing for a canary',
      wrong: `if rand.IntN(100) < canaryPercent {
	return v2
}`,
      right: `h := fnv.New32a()
h.Write([]byte(userID))
if h.Sum32()%100 < uint32(canaryPercent) {
	return v2
}`,
      explanation: "Random per-request routing sends the same user to v1 and v2 alternately: a user can create an object in the new format and then read it with the old code, see UI elements appear and disappear, or hit the bug on one request in twenty, which is hard to reproduce. Hash a stable key so each user consistently gets one version (and widening the percentage keeps them there).",
    },
    {
      title: 'Renaming a column in the same release as the code',
      wrong: `-- release 42, deployed with a rolling update
ALTER TABLE users RENAME COLUMN name TO full_name;`,
      right: `-- release 42: expand
ALTER TABLE users ADD COLUMN full_name text;
-- code writes name and full_name, reads name; backfill full_name
-- release 43: read full_name
-- release 44 (after 43 is stable): contract
ALTER TABLE users DROP COLUMN name;`,
      explanation: "During any rollout, old Pods still run queries against `name` and fail as soon as the rename lands. Rolling back the code does not help, because the old code also expects `name`. Expand/contract keeps every intermediate state compatible with the versions that may be running.",
    },
    {
      title: 'Canary without a baseline comparison',
      explanation: "\"The canary's error rate is 0.5%, looks fine\" means nothing if the baseline is 0.05% (10× worse) or 2% (an incident affecting everyone). Compare canary and baseline over the same window, using the same metrics, and with enough requests on the canary side to tell a difference from noise.",
    },
    {
      title: 'Deleting blue straight after the switch',
      explanation: "The value of blue-green is the instant rollback. If blue is scaled to zero the moment green goes live, rolling back means a cold start of the old version under full traffic. Keep blue ready until green has handled a full peak, then remove it.",
    },
  ],
  bestPractices: [
    "Pick the strategy per service: rolling by default, blue-green for fast all-or-nothing switches, canary where traffic and metrics allow real comparison.",
    "Route canaries by a stable hash of a user or account id, so users stick to one version and widening the share only adds users.",
    "Compare canary with baseline over the same window, per version, with a predefined threshold, minimum sample and bake time; automate the rollback.",
    "Decouple deploy from release with feature flags for risky behaviour, and remove flags once released.",
    "Use expand/contract for every schema change so the current and previous code both work with the database.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: "Which strategy gives the fastest rollback but exposes **all** users to a bug at the moment of cutover?",
      options: ['Rolling update', 'Blue-green', 'Canary', 'Recreate'],
      answer: 1,
      explanation: "Blue-green switches all traffic at once, so a bug the pre-switch tests missed hits everyone, but rollback is just switching back to the still-running blue. A canary limits exposure to its share; a rolling update's rollback is another rollout; Recreate has downtime.",
    },
    {
      kind: 'predict',
      prompt: "A canary router widens from 10% to 30%. How many of the users who were in the canary at 10% are still in it at 30%?",
      code: `package main

import (
	"fmt"
	"hash/fnv"
)

func inCanary(user string, pct uint32) bool {
	h := fnv.New32a()
	h.Write([]byte(user))
	return h.Sum32()%100 < pct
}

func main() {
	at10, stillIn := 0, 0
	for i := range 1000 {
		u := fmt.Sprintf("u%d", i)
		if inCanary(u, 10) {
			at10++
			if inCanary(u, 30) {
				stillIn++
			}
		}
	}
	fmt.Println(at10 == stillIn)
}`,
      answer: `true`,
      explanation: "A user's bucket never changes, and `bucket < 10` implies `bucket < 30`. Widening the share only adds users; nobody who has seen v2 is moved back to v1. The exact count at 10% depends on the hash, but the property holds for every user.",
    },
    {
      kind: 'mcq',
      prompt: "You need to rename the column `users.name` to `full_name` in a service deployed with rolling updates. What is the safe plan?",
      options: [
        'Rename the column in a migration that runs just before the new code rolls out',
        'Add full_name, have new code write both and backfill, switch reads to full_name, and drop name in a later release',
        'Use blue-green so both versions never run at the same time',
        'Rename it during a low-traffic window; rolling back the code will restore it',
      ],
      answer: 1,
      explanation: "Expand/contract keeps every step compatible with old and new code. Blue-green still has both versions talking to the same database (and you may switch back to blue), and rolling back code never reverts a schema change.",
    },
    {
      kind: 'mcq',
      prompt: "A service gets 20 requests per minute. A 1% canary with an automatic analysis after 10 minutes is proposed. What is the problem?",
      options: [
        'Canaries only work with blue-green',
        'The canary will see about 2 requests in 10 minutes: far too few to distinguish its error rate from the baseline',
        'FNV hashing is too slow for this traffic',
        '1% is too large a blast radius',
      ],
      answer: 1,
      explanation: "A canary decision needs enough samples. At 20 req/min, 1% for 10 minutes is about 2 requests; one error looks like a 50% error rate, zero errors proves nothing. Use larger steps, longer bake times or synthetic traffic, or rely on other safeguards.",
    },
  ],
  exercises: [
    {
      id: 'b6-strategies-ex1',
      title: 'A sticky canary router',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Implement `InCanary(name, userID, percent)`:",
        "- compute the 32-bit FNV-1a hash (`hash/fnv`, `fnv.New32a`) of `name + \"/\" + userID`, modulo 100: that is the user's bucket for this rollout;\n- return `true` when bucket < percent;\n- `percent <= 0` excludes everyone and `percent >= 100` includes everyone.",
        "Including the rollout name means different rollouts pick different users, so the same unlucky 5% are not the canary for every release. The tests check the exact bucketing, the edges, that about 10% of 10,000 users are selected, that widening never removes a user, and that two rollouts pick mostly different users.",
      ),
      starter: canaryStarter,
      solution: canarySolution,
      hints: [
        "`h := fnv.New32a()`, then `h.Write([]byte(name + \"/\" + userID))` and `h.Sum32()`.",
        "Handle `percent <= 0` and `percent >= 100` before hashing; compare with `uint32(percent)`.",
      ],
      check: { type: 'test', testCode: canaryTest },
      expectedOutputDescription: "`go test` passes `TestExactBucketing`, `TestEdges`, `TestShareAndMonotonic` and `TestRolloutsAreIndependent`.",
    },
    {
      id: 'b6-strategies-ex2',
      title: 'Canary analysis',
      kind: 'challenge',
      difficulty: 'easy',
      prompt: md(
        "Implement `Analyze(baseline, canary, minRequests, maxExtra)` returning `Wait`, `Promote` or `Rollback`:",
        "- if the canary has fewer than `minRequests` requests, return `Wait`, even if it has errors (not enough evidence yet);\n- if the canary's error rate exceeds the baseline's error rate plus `maxExtra` (an absolute fraction: `0.01` = one percentage point), return `Rollback`;\n- otherwise return `Promote`.",
        "A version with zero requests has an error rate of 0.",
      ),
      starter: analyzeStarter,
      solution: analyzeSolution,
      hints: [
        "The `rate` helper is already written; guard the zero-request case there.",
        "Check the sample size first, then compare `rate(canary) > rate(baseline)+maxExtra`.",
      ],
      check: { type: 'test', testCode: analyzeTest },
      expectedOutputDescription: "`go test` passes `TestAnalyze`.",
    },
  ],
  realWorld: md(
    "- **Definitions**: Martin Fowler's bliki entries on blue-green deployment and canary release describe both patterns, and \"Parallel Change\" describes the expand/migrate/contract sequence for incompatible changes.\n- **Canarying at Google**: the Site Reliability Workbook's chapter \"Canarying Releases\" discusses canary population size, duration, comparing against a control population, and choosing metrics that actually indicate user-visible problems.\n- **Kubernetes tooling**: the Deployment docs define RollingUpdate and rollback; the Gateway API traffic-splitting guide shows weighted `backendRefs` as used above; Argo Rollouts and Flagger are open-source controllers that automate canary and blue-green steps with metric analysis.\n- **Feature flags**: Pete Hodgson's article on martinfowler.com categorizes release, experiment, ops and permission toggles and warns about the carrying cost of long-lived flags.",
  ),
  goConnection: {
    lessons: ['l7-deployment-strategies', 'l7-deployment-migrations', 'l7-k8s-probes-shutdown', 'l5-migrations', 'l7-metrics-prometheus'],
    note: md(
      "The router is a few lines of standard library: `hash/fnv` gives a stable, fast, non-cryptographic hash, which is exactly what bucketing needs (a cryptographic hash would also work, just slower). In a Go service the same function sits in middleware or in the feature-flag client. The Go track covers deployment strategies and zero-downtime migrations for a Go service, and Prometheus metrics labelled by version for the analysis.",
    ),
  },
  summary: [
    'Release strategies trade blast radius, rollback speed and cost; none is universally best.',
    'Rolling is cheap but a semantic bug reaches everyone; blue-green rolls back instantly but cuts over all at once; canary limits exposure but needs traffic, per-version metrics and analysis.',
    'Route canaries by a stable hash of a user id so users stick to one version and widening only adds users.',
    'A canary decision compares against the baseline in the same window, with a minimum sample, a threshold and a bake time decided in advance.',
    'Two versions share the database during any release: use expand/contract so old and new code both work and code rollback stays possible.',
  ],
  furtherReading: [
    { title: 'Kubernetes docs: Deployments (rolling update, rollback)', url: 'https://kubernetes.io/docs/concepts/workloads/controllers/deployment/', kind: 'official' },
    { title: 'Gateway API: HTTP traffic splitting', url: 'https://gateway-api.sigs.k8s.io/guides/traffic-splitting/', kind: 'official' },
    { title: 'Martin Fowler: Blue Green Deployment', url: 'https://martinfowler.com/bliki/BlueGreenDeployment.html', kind: 'blog' },
    { title: 'Martin Fowler: Canary Release', url: 'https://martinfowler.com/bliki/CanaryRelease.html', kind: 'blog' },
    { title: 'Martin Fowler: Parallel Change (expand/contract)', url: 'https://martinfowler.com/bliki/ParallelChange.html', kind: 'blog' },
    { title: 'Google SRE Workbook: Canarying Releases', url: 'https://sre.google/workbook/canarying-releases/', kind: 'book' },
    { title: 'Feature Toggles (aka Feature Flags)', url: 'https://martinfowler.com/articles/feature-toggles.html', kind: 'blog' },
  ],
  thinking: {
    model:
      'Every release is a bet, and the strategy decides how much you stake and how fast you can take it back. Rolling stakes everyone gradually, blue-green stakes everyone at once with a fast undo, and canary stakes a few users and watches them.',
    questions: [
      'If this version is broken, how many users see it, and for how long?',
      'How fast can we go back, and does the database still work with the old code?',
      'Do we have enough traffic and per-version metrics to judge a canary?',
      'Will each user stay on one version, or flip between versions per request?',
      'What is the decision rule (metric, threshold, sample size, bake time), written before the release?',
    ],
    approach: [
      'Pick the strategy from risk and rollback need: rolling for routine changes, blue-green for fast all-or-nothing switches, canary for risky ones.',
      'Make every schema change backward compatible with expand and contract, so old and new code can run side by side.',
      'Route canaries by a stable hash of user id, so users stick to one version and widening only adds users.',
      'Compare the canary against a baseline in the same time window, with a minimum sample and an agreed threshold.',
      'Keep the old version ready until the bake time passes, then retire it.',
    ],
    rulesOfThumb: [
      'Code rollback is only possible if the data still fits the old code.',
      'Compare canary to baseline, not to last week.',
      'Small blast radius first, then widen; automate the abort.',
      'Keep blue around until you are sure green is good.',
    ],
    misconceptions: [
      {
        myth: 'A canary at 1% catches every problem.',
        reality: 'Low-traffic paths and slow-building issues may not show at 1% within the bake time.',
      },
      {
        myth: 'Blue-green makes rollback free.',
        reality: 'If the new version changed data or schema in a breaking way, switching back does not undo that.',
      },
    ],
    models: ['blast-radius', 'reversible-decisions', 'data-outlives-code'],
  },
}
