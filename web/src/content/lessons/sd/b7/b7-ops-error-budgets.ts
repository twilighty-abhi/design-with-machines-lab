import type { Lesson } from '../../../../types/content.ts'
import { fence, md } from '../b6/md.ts'

const exampleCode = `package main

import (
	"fmt"
	"time"
)

type Day struct{ Total, Failed int }

type Decision string

const (
	Ship   Decision = "ship: normal release cadence"
	Slow   Decision = "caution: smaller canaries, extra review"
	Freeze Decision = "freeze: only reliability and security fixes"
)

// Consumed is the share of the error budget used: failures / allowed failures.
func Consumed(slo float64, days []Day) float64 {
	var total, failed int
	for _, d := range days {
		total += d.Total
		failed += d.Failed
	}
	if total == 0 {
		return 0
	}
	return float64(failed) / ((1 - slo) * float64(total))
}

// Gate is the release policy the team agreed on in advance.
func Gate(consumed float64) Decision {
	switch {
	case consumed >= 1:
		return Freeze
	case consumed >= 0.75:
		return Slow
	default:
		return Ship
	}
}

func main() {
	const slo = 0.999
	window := 28 * 24 * time.Hour
	fmt.Println("time-based budget:", time.Duration((1-slo)*float64(window)).Round(time.Second))

	days := make([]Day, 28)
	for i := range days {
		days[i] = Day{Total: 1_000_000, Failed: 300} // steady background errors
	}
	budget := (1 - slo) * 28 * 1_000_000
	fmt.Printf("request budget: %.0f failed requests\\n", budget)
	fmt.Printf("day 14: consumed %.0f%% -> %s\\n", 100*Consumed(slo, days[:14]), Gate(Consumed(slo, days[:14])))

	days[15].Failed += 9_000 // a bad deploy
	days[20].Failed += 4_000 // a dependency outage
	for i, d := range days {
		if share := float64(d.Failed) / budget; share > 0.20 {
			fmt.Printf("day %d used %.0f%% of the budget -> postmortem required\\n", i+1, 100*share)
		}
	}
	c := Consumed(slo, days)
	fmt.Printf("day 28: consumed %.0f%% -> %s\\n", 100*c, Gate(c))
}
`

const policyStarter = `package main

import "fmt"

// Day holds one day's request counts for the SLI (good = Total - Failed).
type Day struct{ Total, Failed int }

type Decision int

const (
	Ship   Decision = iota // normal release cadence
	Slow                   // budget mostly spent: smaller canaries, extra review
	Freeze                 // budget exhausted: only reliability and security fixes
)

func (d Decision) String() string { return [...]string{"ship", "slow", "freeze"}[d] }

// Policy is the error budget policy the team agreed on in advance.
type Policy struct {
	SLO            float64 // e.g. 0.999
	SlowAt         float64 // share of budget consumed at which releases slow down, e.g. 0.75
	PostmortemOver float64 // a single day using MORE than this share of the window's budget needs a postmortem, e.g. 0.20
}

// Consumed returns failed / allowed failures over the whole window, where
// allowed failures = (1 - SLO) * total requests. No traffic means 0.
func Consumed(p Policy, days []Day) float64 {
	// TODO
	return 0
}

// Gate returns Freeze when consumed >= 1, Slow when consumed >= p.SlowAt, else Ship.
func Gate(p Policy, days []Day) Decision {
	// TODO
	return Ship
}

// Postmortems returns the 0-based indexes of days whose failures exceed
// p.PostmortemOver of the WHOLE window's error budget.
func Postmortems(p Policy, days []Day) []int {
	// TODO
	return nil
}

func main() {
	p := Policy{SLO: 0.999, SlowAt: 0.75, PostmortemOver: 0.20}
	days := []Day{{100_000, 50}, {100_000, 90}, {100_000, 40}}
	fmt.Printf("%.2f %v %v\\n", Consumed(p, days), Gate(p, days), Postmortems(p, days))
}
`

const policySolution = `package main

import "fmt"

// Day holds one day's request counts for the SLI (good = Total - Failed).
type Day struct{ Total, Failed int }

type Decision int

const (
	Ship   Decision = iota // normal release cadence
	Slow                   // budget mostly spent: smaller canaries, extra review
	Freeze                 // budget exhausted: only reliability and security fixes
)

func (d Decision) String() string { return [...]string{"ship", "slow", "freeze"}[d] }

// Policy is the error budget policy the team agreed on in advance.
type Policy struct {
	SLO            float64 // e.g. 0.999
	SlowAt         float64 // share of budget consumed at which releases slow down, e.g. 0.75
	PostmortemOver float64 // a single day using MORE than this share of the window's budget needs a postmortem, e.g. 0.20
}

// Consumed returns failed / allowed failures over the whole window, where
// allowed failures = (1 - SLO) * total requests. No traffic means 0.
func Consumed(p Policy, days []Day) float64 {
	var total, failed int
	for _, d := range days {
		total += d.Total
		failed += d.Failed
	}
	if total == 0 {
		return 0
	}
	return float64(failed) / ((1 - p.SLO) * float64(total))
}

// Gate returns Freeze when consumed >= 1, Slow when consumed >= p.SlowAt, else Ship.
func Gate(p Policy, days []Day) Decision {
	c := Consumed(p, days)
	switch {
	case c >= 1:
		return Freeze
	case c >= p.SlowAt:
		return Slow
	default:
		return Ship
	}
}

// Postmortems returns the 0-based indexes of days whose failures exceed
// p.PostmortemOver of the WHOLE window's error budget.
func Postmortems(p Policy, days []Day) []int {
	var total int
	for _, d := range days {
		total += d.Total
	}
	budget := (1 - p.SLO) * float64(total)
	var out []int
	for i, d := range days {
		if budget > 0 && float64(d.Failed) > p.PostmortemOver*budget {
			out = append(out, i)
		}
	}
	return out
}

func main() {
	p := Policy{SLO: 0.999, SlowAt: 0.75, PostmortemOver: 0.20}
	days := []Day{{100_000, 50}, {100_000, 90}, {100_000, 40}}
	fmt.Printf("%.2f %v %v\\n", Consumed(p, days), Gate(p, days), Postmortems(p, days))
}
`

const policyTest = `package main

import (
	"math"
	"slices"
	"testing"
)

var policy = Policy{SLO: 0.999, SlowAt: 0.75, PostmortemOver: 0.20}

func month(failedPerDay int) []Day {
	days := make([]Day, 28)
	for i := range days {
		days[i] = Day{Total: 1_000_000, Failed: failedPerDay}
	}
	return days
}

func TestConsumed(t *testing.T) {
	if got := Consumed(policy, month(500)); math.Abs(got-0.5) > 1e-9 {
		t.Fatalf("Consumed = %v, want 0.5 (14,000 of 28,000 allowed failures)", got)
	}
	if got := Consumed(policy, nil); got != 0 {
		t.Fatalf("Consumed with no traffic = %v, want 0", got)
	}
	if got := Consumed(policy, []Day{{0, 0}}); got != 0 {
		t.Fatalf("Consumed with zero requests = %v, want 0", got)
	}
}

func TestGate(t *testing.T) {
	for _, tt := range []struct {
		perDay int
		want   Decision
	}{
		{0, Ship},
		{700, Ship},    // 70%
		{760, Slow},    // 76%
		{999, Slow},    // 99.9%
		{1001, Freeze}, // just over 100%
		{2000, Freeze},
	} {
		if got := Gate(policy, month(tt.perDay)); got != tt.want {
			t.Errorf("Gate with %d failures/day = %v, want %v", tt.perDay, got, tt.want)
		}
	}
}

func TestPostmortems(t *testing.T) {
	days := month(100)
	days[3].Failed = 5_500  // 19.6% of 28,000: under the threshold
	days[9].Failed = 5_700  // 20.4%: over
	days[20].Failed = 9_000 // a big incident
	got := Postmortems(policy, days)
	if want := []int{9, 20}; !slices.Equal(got, want) {
		t.Fatalf("Postmortems = %v, want %v", got, want)
	}
	if got := Postmortems(policy, nil); len(got) != 0 {
		t.Fatalf("Postmortems(nil) = %v, want none", got)
	}
}
`

export const lesson: Lesson = {
  id: 'b7-ops-error-budgets',
  moduleId: 'b7-m3-operations',
  title: 'Error budgets and release policy',
  minutes: 12,
  glossary: ['sd-error-budget', 'sd-error-budget-policy', 'sd-toil', 'sd-slo'],
  objectives: [
    'Turn an SLO into an error budget, in failed requests or in minutes, over a rolling window',
    'Write an error budget policy that says in advance what happens when the budget runs low or runs out',
    'Use the budget to decide release pace, and to trigger postmortems for incidents that consume a large share',
    'Recognize toil and explain why SRE teams cap it',
  ],
  skills: ['reliability', 'production'],
  intro: md(
    "**Observability and SLOs** defined the SLO and showed how to compute the remaining budget and the burn rate. This lesson is about what the number is **for**. An SLO of 99.9% says users can tolerate 0.1% failures; that 0.1% is an **error budget** the team may spend, on risky releases, experiments, migrations and plain bad luck. While budget remains, ship. When it is gone, stop adding risk and work on reliability until the service is back within its SLO.",
    "The budget only works if this is agreed **before** an incident, in writing, by product, development and operations: an **error budget policy**. Then the release decision becomes a reading of data rather than an argument between \"ship faster\" and \"be careful\".",
  ),
  analogy: md(
    "A household budget for a month. Spending is allowed and expected; that is what the money is for. If an unexpected car repair eats most of it in the first week, the family does not ban spending forever, but it skips the weekend trip until next month. Everyone agreed to the rule beforehand, so nobody has to win an argument at the shop.",
  ),
  visual: {
    spec: { kind: 'scale', props: { scenario: 'custom' } },
    caption: md(
      "Simulation (model, synthetic numbers). Push the request rate up or turn on a slow database until the **error rate** chart rises. Every percentage point of errors for a minute spends budget; an SLO of 99.9% means only 0.1% of the window's requests may fail. A short spike can spend a large share of a month's budget.",
    ),
  },
  moreVisuals: [
    {
      spec: { kind: 'cloud', props: { scenario: 'cicd' } },
      caption: md("Simulation (model). A delivery pipeline. The error budget policy acts as a gate on the deploy stages: normal cadence when budget remains, smaller canaries and extra review when it is low, and only reliability or security fixes when it is exhausted."),
    },
  ],
  internals: md(
    "### From SLO to budget",
    "- **Request-based**: budget = (1 − SLO) × requests in the window. At 99.9% and 28 million requests in 28 days, 28,000 requests may fail.\n- **Time-based**: budget = (1 − SLO) × window. At 99.9% over 28 days, about **40 minutes** of \"bad minutes\". Request-based budgets weight busy hours more, which usually matches user impact better.\n- **Rolling window** (e.g. the last 28 or 30 days) is the common choice: an incident stays in the budget for exactly one window. A calendar window resets on the 1st, which encourages risk at the start of the month and does not match how users remember outages.",
    "### The error budget policy",
    "The SRE Workbook's example policy (Appendix B) is a good template. Paraphrased:\n- If the service meets its SLO, releases proceed according to the normal release policy.\n- If it has exceeded its error budget over the preceding four weeks, **halt all changes and releases other than P0 issues and security fixes** until it is back within SLO.\n- If a **single incident consumes more than 20%** of the four-week budget, run a postmortem with at least one P0 action item.\n- If a single **class** of outage consumes more than 20% of the budget over a quarter, plan a P0 item to fix it next quarter.\n- Exemptions are written down: e.g. an outage caused by a company-wide network problem, or budget consumed by out-of-scope traffic such as load tests, need not stop the team's feature work.\n- An escalation path for disagreements.",
    "Intermediate steps are common too: at, say, 75% consumed, require smaller canaries, slower rollouts, or extra review instead of a binary ship/freeze.",
    "### What the budget changes",
    "- **Release pace**: plenty of budget → faster pushes, bigger experiments. Little budget → slower, more tested changes. The SRE book notes that the development team itself tends to ask for more testing when the budget is nearly drained, because it does not want to be the one that stops launches.\n- **Too much budget left** is also a signal: if you finish every window with most of it unspent, the SLO may be stricter than users need (or you are not shipping enough), and you might relax it or move faster.\n- **Shared responsibility**: outages from dependencies or infrastructure also spend the budget. Whether they freeze your releases is a policy decision, written down in advance.",
    "### Toil and on-call",
    "Error budgets fund engineering time for reliability; **toil** eats it. The SRE book defines toil as manual, repetitive, automatable, tactical work with no enduring value that grows with the service (restarting pods by hand, approving routine tickets). Google's SRE organization caps operational work at **50%** of each SRE's time so at least half goes to engineering that removes future toil, and caps on-call at 25%. A team drowning in toil cannot spend its budget wisely, because it has no time to fix anything.",
  ),
  deepDive: md(
    "### Budgets per SLI and per dependency",
    "A service often has several SLOs (availability, latency, freshness), each with its own budget; the policy should say whether exhausting **any** of them triggers the freeze. Teams sometimes split budget between causes (\"our code\" vs \"dependencies\") to see who is spending it, which also feeds decisions such as softening a hard dependency.",
    "### Budgets and deployment strategy",
    "Canary releases and progressive rollouts make each change spend less budget when it is bad: a broken release that reaches 1% of traffic for 10 minutes costs far less than one that reaches everyone. That is why a policy at \"low budget\" typically shrinks the canary and lengthens the bake time rather than simply stopping (see **l7-deployment-strategies**).",
    "### Gaming the number",
    "Budgets measured on the wrong SLI (e.g. server-side success when clients see timeouts at the load balancer), errors silently miscategorized as client errors, or synthetic traffic in the denominator can all make a burning service look healthy. The SRE Workbook policy explicitly lists \"miscategorized errors\" as a reason the team must work on reliability.",
  ),
  tradeoffs: md(
    "### Strict freeze vs graduated response",
    "A hard freeze at 100% is simple and credible but blunt: it can block an important launch because of an incident the team could not control. Graduated steps (slow down at 75%, freeze at 100%) keep releases flowing with less risk, but need more judgment. Whichever you choose, write it down and apply it consistently, or the budget stops meaning anything.",
    "### Window length",
    "Short windows (7 days) react fast but punish one bad day heavily; long windows (a quarter) are stable but let a team stay frozen, or keep shipping, for too long. Four weeks is a common compromise because it contains whole weeks and a typical release cycle.",
    "### Tight vs loose SLO",
    "A tighter SLO means a smaller budget and slower releases; a looser one lets more failures reach users. Set the target from what users need and what the business can afford, not from what the system happened to achieve last quarter.",
  ),
  example: {
    runnable: true,
    code: exampleCode,
    expectedOutput: `time-based budget: 40m19s
request budget: 28000 failed requests
day 14: consumed 30% -> ship: normal release cadence
day 16 used 33% of the budget -> postmortem required
day 28: consumed 76% -> caution: smaller canaries, extra review`,
  },
  walkthrough: [
    { lines: [8, 16], text: "Daily request counts are the raw data (in production, from your metrics system). The three possible decisions are named after what the policy says the team does." },
    { lines: [18, 29], text: "`Consumed` divides actual failures by allowed failures, `(1 - SLO) × total`, over the requests seen so far. 1.0 means the budget is exactly used up; above 1.0 the SLO is missed." },
    { lines: [31, 41], text: "`Gate` is the written policy turned into code: freeze at 100%, slow down at 75%, otherwise ship. Keeping it this boring is the point: the decision was made before anyone was under pressure." },
    { lines: [44, 46], text: "A time-based view of the same SLO: 0.1% of 28 days is about 40 minutes of full outage." },
    { lines: [48, 54], text: "28 days of 1 million requests with 300 background failures each. The budget is 28,000 failed requests. Halfway through, 30% of the budget for the requests served so far is used: ship normally." },
    { lines: [56, 62], text: "Two incidents. The bad deploy on day 16 adds 9,000 failures (9,300 that day with the background errors), 33% of the whole window's budget, over the 20% threshold, so a postmortem is required. The day-21 outage (4,300 failures in total that day, about 15%) is below it." },
    { lines: [63, 64], text: "At the end of the window 76% is consumed: releases continue, but under the policy's cautious rules until old failures roll out of the window." },
  ],
  failureExperiment: {
    spec: { kind: 'scale', props: { scenario: 'custom' } },
    instructions: md(
      "**In the simulation (model):**",
      "1. Find a configuration with an error rate near 0%, then raise **Requests / s** until errors appear. Read the error rate off the chart and estimate: at 99.9%, how many minutes at that error rate would use a 28-day budget? (Budget minutes ÷ error fraction: at a 5% error rate, 40 min ÷ 0.05 ≈ 13.5 hours of 5% errors, or about 40 minutes of total outage.)\n2. Turn on the bounded queue and client timeout. Errors change from slow timeouts to fast rejections. Both spend budget equally if your SLI counts them; that is a decision to write into the SLI definition.",
      "**In the Go example (real execution):**",
      "1. On line 56 change `9_000` to `16_000`. Consumption goes above 100% and the decision becomes `freeze`.\n2. On line 50 change the background failures from `300` to `100`. Even with both incidents, consumption is now below 75% (about 56%): the same incidents are affordable when the baseline is healthy. Reducing background errors buys room for risk.",
    ),
  },
  production: md(
    "- **Publish the budget** on a dashboard next to the SLO: remaining budget, burn rate, and the biggest consumers (incidents, endpoints, dependencies).\n- **Automate the gate** where practical: the deploy pipeline reads the remaining budget and requires an override (with a reason, logged) to deploy features when the policy says freeze.\n- **Alert on burn rate**, not on remaining budget, so you hear about fast burns while there is still budget to save (see **Alerting on symptoms and burn rates**).\n- **Review monthly**: which incidents consumed budget, whether exemptions were applied fairly, whether the SLO still matches what users need.\n- **Track toil** (time spent on manual operational work) and fund automation from the reliability time the policy frees up.",
    fence(`# Example policy summary kept next to the SLO (YAML is illustrative)
slo: { sli: "successful checkout requests / all checkout requests", target: 99.9%, window: 28d rolling }
policy:
  - when: budget_consumed >= 100%
    then: "freeze feature releases; only P0 and security fixes; reliability work first"
  - when: budget_consumed >= 75%
    then: "canary 1% for 1h, one release per day, on-call approval"
  - when: single_incident_consumed > 20%
    then: "postmortem with at least one P0 action item"
exemptions: ["company-wide network outages", "load tests and other out-of-scope traffic"]
escalation: "VP Engineering decides disputes"`, 'yaml'),
  ),
  mistakes: [
    {
      title: 'Agreeing on the policy during the incident',
      explanation: "If the freeze rule is negotiated when the budget is already gone, whoever has the most urgent launch usually wins and the budget becomes decoration. Write the policy, get product and engineering leadership to sign it, and apply it as written.",
    },
    {
      title: 'Treating the budget as a target to hit zero',
      explanation: "An unspent budget every month is not a success: it means the SLO is stricter than needed or the team is shipping too cautiously. The budget exists to be spent on change and experimentation.",
    },
    {
      title: 'Comparing floats at exact policy thresholds',
      wrong: `if float64(failed)/((1-0.999)*float64(total)) >= 1 { freeze() }`,
      right: `// 1-0.999 is 0.0010000000000000009 in float64. Compare in integers where it matters:
// failed*1000 >= total*1 for a 99.9% SLO, or accept a tiny tolerance.
if failed*1000 >= total { freeze() }`,
      explanation: "`1 - 0.999` is not exactly 0.001 in binary floating point, so a service at exactly the budget can land on either side of `>= 1`. For thresholds that trigger real actions, compute with integers (or decimal fixed-point) or define the boundary with a tolerance.",
    },
    {
      title: 'A budget nobody can see',
      explanation: "If the remaining budget is buried in a query only SREs can run, product teams cannot plan around it. Put it on the team's main dashboard and in release tooling.",
    },
  ],
  bestPractices: [
    "Define the budget from a user-facing SLI over a rolling window, and show it next to the SLO on a shared dashboard.",
    "Write an error budget policy in advance: what happens at low and at exhausted budget, the postmortem threshold for single incidents, exemptions and escalation.",
    "Prefer graduated responses (smaller canaries, slower rollouts) before a full freeze, and always allow P0 and security fixes.",
    "Review budget consumption regularly; loosen the SLO if budget is always unspent, invest in reliability if it is always exhausted.",
    "Measure and cap toil so the team has time to do the reliability work the budget asks for.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: "An SLO of 99.95% over a 30-day window. What does this print?",
      code: `package main

import (
	"fmt"
	"time"
)

func main() {
	window := 30 * 24 * time.Hour
	budget := time.Duration((1 - 0.9995) * float64(window)).Round(time.Second)
	fmt.Println(budget)
	fmt.Println(int((1 - 0.9995) * 2_000_000))
}`,
      answer: `21m36s
1000`,
      explanation: "0.05% of 30 days (2,592,000 s) is 1,296 s = 21 min 36 s. With 2 million requests in the window, 0.05% is 1,000 failed requests. (Both are exact here for a Go-specific reason: `1 - 0.9995` and `(1 - 0.9995) * 2_000_000` are untyped **constant** expressions, which the compiler evaluates with arbitrary precision. The same arithmetic on a `float64` variable at run time, `1 - slo`, is not exact, as the third mistake above shows.)",
    },
    {
      kind: 'mcq',
      prompt: "The service has exhausted its four-week error budget. Under the SRE Workbook's example policy, what happens?",
      options: [
        'Nothing until the quarter ends',
        'All changes and releases halt except P0 issues and security fixes until the service is back within its SLO',
        'The SLO is lowered so that the budget is no longer exhausted',
        'The on-call engineer is replaced',
      ],
      answer: 1,
      explanation: "The example policy halts other releases until the service is back within SLO, and explicitly says it is not a punishment: it gives the team permission to focus on reliability.",
    },
    {
      kind: 'mcq',
      prompt: "A 99.9% service has a 28-day budget of 28,000 failed requests. One incident caused 7,000 failures. Under the example policy, what is required?",
      options: [
        'Nothing: the budget is not exhausted',
        'A release freeze',
        'A postmortem with at least one P0 action item, because one incident consumed 25% (> 20%) of the budget',
        'Lowering the SLO to 99.8%',
      ],
      answer: 2,
      explanation: "7,000 / 28,000 = 25%, above the 20% single-incident threshold. The budget is not exhausted, so releases continue, but the incident needs a postmortem.",
    },
    {
      kind: 'mcq',
      prompt: "Every month the team ends with about 90% of its error budget unspent. What does this most likely suggest?",
      options: [
        'The service is perfect and nothing should change',
        'The SLO may be stricter than users need, or the team could ship faster and take more risk',
        'The SLI is broken and must be deleted',
        'The window is too long',
      ],
      answer: 1,
      explanation: "The budget is meant to be spent on change. Consistently unspent budget is a signal to reconsider the target or release pace (after confirming the SLI really reflects user experience).",
    },
  ],
  exercises: [
    {
      id: 'b7-error-budget-ex1',
      title: 'Turn an error budget policy into code',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "Implement the three functions of a release gate from daily request counts:",
        "- `Consumed(p, days)`: total failed ÷ ((1 − SLO) × total requests); 0 with no traffic.\n- `Gate(p, days)`: `Freeze` when consumed ≥ 1, `Slow` when consumed ≥ `p.SlowAt`, otherwise `Ship`.\n- `Postmortems(p, days)`: the 0-based indexes of days whose failures are **more than** `p.PostmortemOver` × the whole window's budget.",
        "The tests use a 28-day window of 1 million requests per day at a 99.9% SLO (budget 28,000).",
      ),
      starter: policyStarter,
      solution: policySolution,
      hints: [
        "Sum totals and failures first; guard the division when the total is zero.",
        "`Gate` can call `Consumed` and use a `switch { case c >= 1: ... }`, checking Freeze before Slow.",
        "For `Postmortems`, compute the window budget once, then compare each day's failures with `p.PostmortemOver * budget` using `>`.",
      ],
      check: { type: 'test', testCode: policyTest },
      expectedOutputDescription: "`go test` passes for consumption, all three gate outcomes and the postmortem trigger.",
    },
  ],
  realWorld: md(
    "- **Google SRE**: the SRE book chapter \"Embracing Risk\" introduced error budgets as the mechanism that aligns product development and SRE: releases continue while the SLO is met and slow or stop when the budget is spent. The SRE Workbook's Appendix B, \"Example Error Budget Policy\", provides the policy template paraphrased in this lesson, including the 20% single-incident postmortem rule.\n- **Toil**: the SRE book chapter \"Eliminating Toil\" defines toil and states Google SRE's goal of keeping it below 50% of each SRE's time; \"Being On-Call\" caps on-call work at 25%.\n- **Generic pattern**: many organizations wire SLO tooling into deployment pipelines so that a release during an exhausted budget requires an explicit, logged override.",
  ),
  goConnection: {
    lessons: ['l7-reliability-slos', 'l7-deployment-strategies', 'l7-incident-response', 'b7-rel-observability-slos'],
    note: md(
      "The numbers come from the metrics your Go services export (request counters by status, as in **b7-rel-observability-slos** and the Go track's metrics lessons). The policy itself is a few lines of pure Go that are easy to test: integer counts in, a decision out. Keep threshold logic deterministic and table-tested, and watch floating-point boundaries when a decision blocks deploys.",
    ),
  },
  summary: [
    'An error budget is 1 − SLO of the requests (or time) in a rolling window: the failures the team is allowed to spend.',
    'An error budget policy, agreed in advance, decides release pace: normal while budget remains, cautious when it is low, frozen (except P0 and security fixes) when it is gone.',
    'A single incident that consumes more than 20% of the budget triggers a postmortem with a P0 action item in the SRE Workbook\'s example policy.',
    'Unspent budget is a signal too: the SLO may be stricter than users need.',
    'Toil competes with reliability work; Google SRE caps operational work at 50% of an SRE\'s time.',
  ],
  furtherReading: [
    { title: 'Google SRE Workbook: Example Error Budget Policy', url: 'https://sre.google/workbook/error-budget-policy/', kind: 'book' },
    { title: 'Google SRE book: Embracing Risk', url: 'https://sre.google/sre-book/embracing-risk/', kind: 'book' },
    { title: 'Google SRE Workbook: Implementing SLOs', url: 'https://sre.google/workbook/implementing-slos/', kind: 'book' },
    { title: 'Google SRE book: Eliminating Toil', url: 'https://sre.google/sre-book/eliminating-toil/', kind: 'book' },
    { title: 'Google SRE book: Being On-Call', url: 'https://sre.google/sre-book/being-on-call/', kind: 'book' },
  ],
  thinking: {
    model:
      'An error budget turns reliability from an argument into a bank balance: the SLO says how much failure users tolerate, and the remaining budget says whether the team can spend more risk on shipping. The policy is the spending rule, agreed while everyone is calm.',
    questions: [
      'What is the SLO, and over which rolling window is the budget measured?',
      'How much budget is left right now, and how fast is it being spent?',
      'What does the agreed policy say we do at this level of budget?',
      'Did one incident consume a large share, triggering a postmortem?',
      'If the budget is never spent, is the SLO stricter than users need?',
    ],
    approach: [
      'Compute the budget as 1 minus the SLO times the eligible requests (or minutes) in the window.',
      'Write the policy in advance with product and engineering: normal, cautious and frozen states and their exceptions.',
      'Show the remaining budget on a dashboard everyone can see.',
      'When the budget runs out, shift effort to reliability work until it recovers, as the policy says.',
      'Review the SLO each quarter against user feedback and unspent budget.',
    ],
    rulesOfThumb: [
      'Agree on the policy before the incident, never during it.',
      'The budget is meant to be spent on change; a budget at 100% unused is a signal too.',
      'Large single incidents deserve a postmortem even if budget remains.',
      'Toil competes with reliability work; track it.',
    ],
    misconceptions: [
      {
        myth: 'The goal is to never spend the error budget.',
        reality: 'Unspent budget means you could ship faster or relax the SLO; the budget exists to be used.',
      },
      {
        myth: 'Error budgets are an SRE-only concern.',
        reality: 'They only work when product and engineering agree to the policy and follow it.',
      },
    ],
    models: ['name-the-tradeoff', 'estimate-first', 'reversible-decisions'],
  },
}
