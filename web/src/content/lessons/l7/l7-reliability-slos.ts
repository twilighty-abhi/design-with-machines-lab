import type { Lesson } from '../../../types/content.ts'
import { md } from './md-l7d.ts'

const traceCode = `package main

import "fmt"

func main() {
	slo := 0.999
	budget := 1 - slo
	requests := 1_000_000
	allowed := budget * float64(requests)
	failed := 250
	burn := float64(failed) / float64(requests) / budget
	fmt.Println(budget, allowed, burn)
	fmt.Printf("allowed %.0f, failed %d, burn rate %.2f\\n", allowed, failed, burn)
}`

export const lesson: Lesson = {
  id: 'l7-reliability-slos',
  moduleId: 'l7-m27-reliability',
  title: 'SLOs and error budgets',
  minutes: 14,
  glossary: ['sd-sli', 'sd-slo', 'sd-sla', 'sd-error-budget', 'sd-burn-rate', 'sd-error-budget-policy', 'sd-multiwindow-alert'],
  objectives: [
    'Define SLIs as good events over valid events, and set SLO targets with a window',
    'Compute an error budget in requests and in minutes, and how much of it is spent',
    'Compute burn rates and explain multi-window burn-rate alerts',
    'Use an error budget policy to balance shipping features against reliability work',
  ],
  skills: ['reliability', 'production'],
  intro: md(
    "\"Make it reliable\" is not a goal you can finish. **Service level objectives** turn it into a number that users would notice: \"99.9% of checkout requests succeed and 99% complete within 300 ms, over 30 days\". The measurement behind it is the **SLI** (service level indicator), the target is the **SLO**, and a contract with penalties attached is an SLA.",
    "The most useful idea is the one hiding in the arithmetic: 99.9% means 0.1% of requests are *allowed* to fail. That allowance is the **error budget**. While budget remains, the team can ship, experiment and take risks; when it runs out, reliability work comes first. Alerting on how fast the budget is being consumed (the **burn rate**) gives pages that are both fast for real outages and quiet for blips.",
  ),
  analogy: md(
    "An error budget is a monthly spending allowance. Spending it is fine, that is what it is for: deploys, migrations, experiments. What matters is the rate: spending a week's allowance in an hour is an emergency, spending a little more than planned on one day is not.",
  ),
  visual: {
    spec: {
      kind: 'exec',
      props: {
        title: 'Error budget arithmetic, with real float64 values',
        code: traceCode,
        steps: [
          {
            line: 6,
            note: 'The SLO target: 99.9% of requests succeed.',
            frames: [{ func: 'main', vars: [{ name: 'slo', type: 'float64', value: '0.999', changed: true }] }],
          },
          {
            line: 7,
            note: 'The error budget is `1 - slo`. In binary floating point that is `0.0010000000000000009`, not exactly 0.001: format numbers for display, and never compare budgets with `==`.',
            frames: [{ func: 'main', vars: [
              { name: 'slo', type: 'float64', value: '0.999' },
              { name: 'budget', type: 'float64', value: '0.0010000000000000009', changed: true },
            ] }],
          },
          {
            line: 9,
            note: 'Over a million requests, about 1,000 may fail.',
            frames: [{ func: 'main', vars: [
              { name: 'slo', type: 'float64', value: '0.999' },
              { name: 'budget', type: 'float64', value: '0.0010000000000000009' },
              { name: 'requests', type: 'int', value: '1000000', changed: true },
              { name: 'allowed', type: 'float64', value: '1000.0000000000009', changed: true },
            ] }],
          },
          {
            line: 11,
            note: '250 failures in this window is an error ratio of 0.025%. Divided by the budget ratio that is a **burn rate** of 0.25: spending at a quarter of the sustainable pace.',
            frames: [{ func: 'main', vars: [
              { name: 'slo', type: 'float64', value: '0.999' },
              { name: 'budget', type: 'float64', value: '0.0010000000000000009' },
              { name: 'requests', type: 'int', value: '1000000' },
              { name: 'allowed', type: 'float64', value: '1000.0000000000009' },
              { name: 'failed', type: 'int', value: '250', changed: true },
              { name: 'burn', type: 'float64', value: '0.24999999999999978', changed: true },
            ] }],
          },
          {
            line: 12,
            note: '`fmt.Println` shows the full float64 values...',
            frames: [{ func: 'main', vars: [
              { name: 'slo', type: 'float64', value: '0.999' },
              { name: 'budget', type: 'float64', value: '0.0010000000000000009' },
              { name: 'requests', type: 'int', value: '1000000' },
              { name: 'allowed', type: 'float64', value: '1000.0000000000009' },
              { name: 'failed', type: 'int', value: '250' },
              { name: 'burn', type: 'float64', value: '0.24999999999999978' },
            ] }],
            output: '0.0010000000000000009 1000.0000000000009 0.24999999999999978\n',
          },
          {
            line: 13,
            note: '...while `%.0f` and `%.2f` print what a dashboard should show.',
            frames: [{ func: 'main', vars: [
              { name: 'slo', type: 'float64', value: '0.999' },
              { name: 'budget', type: 'float64', value: '0.0010000000000000009' },
              { name: 'requests', type: 'int', value: '1000000' },
              { name: 'allowed', type: 'float64', value: '1000.0000000000009' },
              { name: 'failed', type: 'int', value: '250' },
              { name: 'burn', type: 'float64', value: '0.24999999999999978' },
            ] }],
            output: '0.0010000000000000009 1000.0000000000009 0.24999999999999978\nallowed 1000, failed 250, burn rate 0.25\n',
          },
        ],
      },
    },
    caption: md(
      "Every value here is what the real program computes (it is verified by running it). Budget math is simple ratios, but in `float64` a target like 0.999 is not exact, so tests should compare with a tolerance and displays should round.",
    ),
  },
  internals: md(
    "### SLIs: good events over valid events",
    "An SLI is a ratio: **good events / valid events**, measured as close to the user as practical (the load balancer, or the client, rather than deep inside the service). Typical SLIs:",
    "- **Availability:** requests that did not fail with a server error (5xx, timeouts) / all requests. Client errors (4xx) are usually *valid but good*, or excluded, by explicit decision.\n- **Latency:** requests faster than a threshold / all requests. \"99% under 300 ms\" is a latency SLO expressed as a ratio, which makes it budgetable like availability.\n- **Freshness or correctness** for pipelines: records processed within N minutes / all records.",
    "### SLOs: target plus window",
    "An SLO is a target for an SLI over a window, typically a **rolling 30 days** (or 28, to contain whole weeks). Choose targets from user expectations and what dependencies can support, not from what the dashboard shows today. Each extra nine costs roughly ten times more: 99.9% allows 43 minutes of full outage a month, 99.99% about 4 minutes, which rules out human response for many failures.",
    "### Error budget and burn rate",
    "- Error budget = `1 − SLO` of valid events in the window. For 99.9% over 10M requests: 10,000 failed requests.\n- Budget spent = failed / allowed.\n- **Burn rate** = observed error ratio / `(1 − SLO)`. A burn rate of 1 spends exactly the whole budget over the window; 14.4 spends 2% of a 30-day budget in one hour (because 30 days is 720 hours, and 14.4 / 720 = 2%).",
    "### Multi-window, multi-burn-rate alerts",
    "Alerting on \"error ratio > 0.1% for 5 minutes\" pages on every blip and also misses slow leaks. The approach in Google's SRE workbook pages on a **high burn rate over a long window** (significant budget is gone) **and** the same rate over a short window (it is still happening, so the alert resets quickly after recovery). Typical starting points for a 30-day SLO:",
    "- Page: burn rate > 14.4 over 1 h and 5 m (2% of budget in an hour).\n- Page: burn rate > 6 over 6 h and 30 m (5% in six hours).\n- Ticket: burn rate > 1 over 3 days and 6 h (10% in three days).",
  ),
  deepDive: md(
    "### Error budget policy",
    "The budget only changes behavior if the organization agrees in advance what happens when it runs out. A typical policy: if the 30-day budget is exhausted, freeze non-critical feature releases until the service is back within SLO; any single incident that consumes more than 20% of the budget gets a postmortem with priority action items. Write it down and have product and engineering leadership sign it, before the first freeze.",
    "### Choosing what not to count",
    "Decide explicitly: are 429 (rate limited) responses failures? Health-check traffic? Requests from a misbehaving client? Planned maintenance? Each exclusion should be defensible to a user. And a dependency's outage still counts: users don't care whose fault it was.",
    "### SLOs for dependencies",
    "A service cannot be more available than the product of its hard dependencies' availabilities. Three serial dependencies at 99.9% each give at most about 99.7%. Either set a lower target, or design so dependencies are not hard (caching, fallbacks, graceful degradation; next lesson).",
    "### Implementing SLIs in Go",
    "In a Go service the raw material is a request counter labeled by outcome and a latency histogram with a bucket at the SLO threshold (previous modules). The SLI and burn-rate calculations usually live in the monitoring system as recording rules; the service's job is to emit honest, low-cardinality metrics.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"time"
)

// SLO: 99.9% of requests succeed, measured over a rolling 30-day window.
const (
	target = 0.999
	window = 30 * 24 * time.Hour
)

// burnRate is how fast the budget is being spent: 1 means exactly on
// pace to use the whole budget by the end of the window.
func burnRate(errorRatio float64) float64 {
	return errorRatio / (1 - target)
}

func main() {
	budget := 1 - target // 0.1% of requests may fail
	fmt.Printf("budget: %.1f%% of requests, or %v of full downtime per 30 days\\n",
		budget*100, time.Duration(budget*float64(window)).Round(time.Second))

	// 20 days into the window.
	total, failed := 8_000_000.0, 5_600.0
	allowed := budget * total
	fmt.Printf("so far: %.0f failed of %.0f allowed (%.0f%% of budget spent)\\n",
		failed, allowed, failed/allowed*100)

	// Multi-window burn-rate alerting (Google SRE workbook): page when
	// both the 1h and 5m burn rates exceed 14.4, i.e. 2% of a 30-day
	// budget gone in one hour, and the problem is still happening.
	for _, w := range []struct {
		name            string
		ratio1h, ratio5 float64
	}{
		{"steady", 0.0008, 0.0009},
		{"outage", 0.0200, 0.0350},
		{"recovered", 0.0200, 0.0004},
	} {
		b1, b5 := burnRate(w.ratio1h), burnRate(w.ratio5)
		page := b1 > 14.4 && b5 > 14.4
		fmt.Printf("%-9s burn 1h=%5.1f 5m=%5.1f page=%v\\n", w.name, b1, b5, page)
	}
}`,
    expectedOutput: `budget: 0.1% of requests, or 43m12s of full downtime per 30 days
so far: 5600 failed of 8000 allowed (70% of budget spent)
steady    burn 1h=  0.8 5m=  0.9 page=false
outage    burn 1h= 20.0 5m= 35.0 page=true
recovered burn 1h= 20.0 5m=  0.4 page=false`,
  },
  walkthrough: [
    { lines: [8, 12], text: "The SLO is a target plus a window. Typed constants make the units explicit: `window` is a `time.Duration`." },
    { lines: [14, 18], text: "Burn rate is the observed error ratio divided by the budget ratio. It is unitless and independent of traffic volume, which is what makes it a good alerting signal." },
    { lines: [21, 23], text: "0.1% of 30 days is 43m12s: the time a *total* outage could last before the SLO is broken. Partial outages spend it more slowly (a 10% error rate for 7 hours spends about the same)." },
    { lines: [25, 29], text: "Twenty days in, 5,600 of the 8,000 allowed failures are used: 70% of the budget with a third of the window left. Not an emergency, but the error budget policy may already ask for caution with risky changes." },
    { lines: [31, 45], text: "Three situations. **Steady**: burning below 1, all good. **Outage**: 2% errors over the last hour (burn 20) and still 3.5% in the last 5 minutes (burn 35): page. **Recovered**: the hour still looks bad but the last 5 minutes are healthy, so no page: the short window lets the alert clear as soon as the problem stops." },
  ],
  mistakes: [
    {
      title: 'Aiming for 100%',
      explanation: "100% is unachievable (networks, dependencies and deploys all fail sometimes) and makes every change a violation, so teams stop shipping or stop trusting the SLO. Users also can't tell 99.999% from 100% through their own flaky Wi-Fi. Pick the lowest target that keeps users happy; the gap to 100% is the budget you spend on velocity.",
    },
    {
      title: 'Paging on raw error ratio over a short window',
      wrong: `# page if more than 0.1% of requests failed in the last 5 minutes
error_ratio_5m > 0.001`,
      right: `# page on fast burn in both a long and a short window
error_ratio_1h > (14.4 * 0.001) and error_ratio_5m > (14.4 * 0.001)`,
      explanation: "The single short-window rule fires on every small blip (a deploy, one bad pod) and still misses a slow 0.5% leak that quietly spends the whole budget. Multi-window burn-rate alerts page in proportion to budget impact and reset quickly after recovery.",
    },
    {
      title: 'Measuring the SLI where it flatters you',
      wrong: `// counted inside the handler, after routing and auth succeeded
func handler(w http.ResponseWriter, r *http.Request) {
	requests.Inc()
	...`,
      right: `// counted at the edge (load balancer / outermost middleware),
// including timeouts, panics recovered by middleware and 503s from load shedding`,
      explanation: "Requests that time out in a queue, are rejected by an overloaded server, or crash before reaching the handler are failures users see but the handler never counts. Measure as close to the user as you can.",
    },
  ],
  bestPractices: [
    "Express SLIs as good events / valid events, measured close to the user.",
    "Set SLO targets from user needs, with an explicit rolling window; fewer, meaningful SLOs beat many.",
    "Alert on burn rate with multiple windows, not on raw error ratios or individual symptoms.",
    "Agree an error budget policy before you need it, and use the budget for planned risk.",
    "Compare floating-point SLO math with a tolerance and round for display.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'Error-budget math. What does this print?',
      code: `package main

import (
	"fmt"
	"time"
)

func main() {
	target := 0.995
	month := 30 * 24 * time.Hour
	budget := time.Duration((1 - target) * float64(month)).Round(time.Minute)
	fmt.Println(budget)

	allowed := (1 - target) * 2_000_000
	fmt.Printf("%.0f %.0f%%\\n", allowed, 4_000/allowed*100)
}`,
      answer: '3h36m0s\n10000 40%',
      explanation: "0.5% of 720 hours is 3.6 hours = 3h36m. 0.5% of 2,000,000 requests is 10,000 allowed failures; 4,000 failures have used 40% of the budget.",
    },
    {
      kind: 'mcq',
      prompt: 'An SLO of 99.9% over 30 days. The last hour had a 1.44% error ratio. What is the burn rate, and what fraction of the 30-day budget did that hour use?',
      options: ['Burn rate 1.44; 0.2%', 'Burn rate 14.4; 2%', 'Burn rate 144; 20%', 'Burn rate 14.4; 14.4%'],
      answer: 1,
      explanation: "1.44% / 0.1% = 14.4. One hour is 1/720 of 30 days, so it used 14.4 / 720 = 2% of the budget.",
    },
    {
      kind: 'mcq',
      prompt: 'Why does a multi-window burn-rate alert also require the **short** window (e.g. 5 minutes) to exceed the threshold?',
      options: [
        'To detect problems faster than the long window could',
        'So the alert stops firing soon after the problem is fixed, instead of for the rest of the long window',
        'Because short windows have less noise',
        'It is required by Prometheus',
      ],
      answer: 1,
      explanation: "The long window establishes that significant budget was spent; the short window confirms it is still happening. Without it, an alert would keep firing for up to an hour after recovery.",
    },
    {
      kind: 'mcq',
      prompt: 'A service has three hard dependencies called in series, each with 99.9% availability. What is the best availability it can promise without fallbacks?',
      options: ['99.9%', 'About 99.7%', '99.99%', 'About 97%'],
      answer: 1,
      explanation: "If every request needs all three, availability is at most 0.999³ ≈ 0.997. Higher targets require reducing hard dependencies: caching, fallbacks, asynchronous work.",
    },
  ],
  exercises: [
    {
      id: 'l7-reliability-slos-ex1',
      title: 'Budget remaining and a burn-rate pager',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement two functions:",
        "- `BudgetRemaining(target float64, total, failed int64) float64`: the fraction of the error budget left. `1` means untouched, `0` exactly spent, negative overspent. With `total == 0`, return `1`.\n- `ShouldPage(target, longRatio, shortRatio, threshold float64) bool`: `true` only if **both** windows' burn rates (error ratio / (1 − target)) are **strictly greater** than `threshold`.",
        "The tests compare floats with a tolerance of `1e-9`.",
      ),
      starter: `package main

import "fmt"

// BudgetRemaining returns the fraction of the error budget left for an
// SLO target (e.g. 0.999) after \`failed\` of \`total\` requests failed.
// 1 means untouched, 0 means exactly spent, negative means overspent.
// With no traffic yet, the whole budget remains.
func BudgetRemaining(target float64, total, failed int64) float64 {
	// TODO: allowed failures = (1 - target) * total; handle total == 0.
	return 0
}

// ShouldPage implements a multi-window burn-rate alert: page only if
// both the long-window and the short-window burn rates exceed threshold.
// Error ratios are failed/total over each window.
func ShouldPage(target, longRatio, shortRatio, threshold float64) bool {
	// TODO: burn rate = error ratio / (1 - target); both windows must exceed threshold.
	return false
}

func main() {
	fmt.Printf("%.2f\\n", BudgetRemaining(0.999, 8_000_000, 5_600))
	fmt.Println(ShouldPage(0.999, 0.02, 0.035, 14.4), ShouldPage(0.999, 0.02, 0.0004, 14.4))
}`,
      solution: `package main

import "fmt"

// BudgetRemaining returns the fraction of the error budget left for an
// SLO target (e.g. 0.999) after \`failed\` of \`total\` requests failed.
// 1 means untouched, 0 means exactly spent, negative means overspent.
// With no traffic yet, the whole budget remains.
func BudgetRemaining(target float64, total, failed int64) float64 {
	if total == 0 {
		return 1
	}
	allowed := (1 - target) * float64(total)
	return 1 - float64(failed)/allowed
}

// ShouldPage implements a multi-window burn-rate alert: page only if
// both the long-window and the short-window burn rates exceed threshold.
// Error ratios are failed/total over each window.
func ShouldPage(target, longRatio, shortRatio, threshold float64) bool {
	budget := 1 - target
	return longRatio/budget > threshold && shortRatio/budget > threshold
}

func main() {
	fmt.Printf("%.2f\\n", BudgetRemaining(0.999, 8_000_000, 5_600))
	fmt.Println(ShouldPage(0.999, 0.02, 0.035, 14.4), ShouldPage(0.999, 0.02, 0.0004, 14.4))
}`,
      hints: [
        "Allowed failures are `(1 - target) * float64(total)`.",
        "Remaining is `1 - failed/allowed`; do the division in float64.",
        "Burn rate for each window is `ratio / (1 - target)`; combine the two comparisons with `&&`.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"math"
	"testing"
)

func near(a, b float64) bool { return math.Abs(a-b) < 1e-9 }

func TestBudgetRemaining(t *testing.T) {
	cases := []struct {
		target        float64
		total, failed int64
		want          float64
	}{
		{0.999, 8_000_000, 5_600, 0.30},
		{0.999, 1_000_000, 0, 1},
		{0.999, 1_000_000, 1_000, 0},
		{0.999, 1_000_000, 1_500, -0.5},
		{0.99, 10_000, 25, 0.75},
		{0.999, 0, 0, 1},
	}
	for _, c := range cases {
		if got := BudgetRemaining(c.target, c.total, c.failed); !near(got, c.want) {
			t.Errorf("BudgetRemaining(%v, %d, %d) = %v, want %v", c.target, c.total, c.failed, got, c.want)
		}
	}
}

func TestShouldPage(t *testing.T) {
	cases := []struct {
		name        string
		long, short float64
		want        bool
	}{
		{"healthy", 0.0008, 0.0009, false},
		{"ongoing outage", 0.02, 0.035, true},
		{"already recovered", 0.02, 0.0004, false},
		{"brief spike only", 0.001, 0.5, false},
		{"exactly at threshold does not page", 0.0144, 0.0144 * 2, false},
	}
	for _, c := range cases {
		if got := ShouldPage(0.999, c.long, c.short, 14.4); got != c.want {
			t.Errorf("%s: ShouldPage(0.999, %v, %v, 14.4) = %v, want %v", c.name, c.long, c.short, got, c.want)
		}
	}
	// 99% SLO: budget 1%, so a 20% error ratio is a burn rate of 20.
	if !ShouldPage(0.99, 0.2, 0.2, 14.4) {
		t.Error("99% SLO with 20% errors in both windows should page")
	}
	if ShouldPage(0.99, 0.1, 0.1, 14.4) {
		t.Error("99% SLO with 10% errors (burn rate 10) should not page at threshold 14.4")
	}
}` },
      expectedOutputDescription: '`TestBudgetRemaining` and `TestShouldPage` pass; the program prints `0.30` and `true false`.',
    },
  ],
  summary: [
    'SLI = good events / valid events, measured close to users; SLO = target for an SLI over a window.',
    'Error budget = 1 − SLO: 99.9% over 30 days allows 0.1% of requests, or 43m12s of full outage.',
    'Burn rate = error ratio / (1 − SLO); 14.4 for an hour spends 2% of a 30-day budget.',
    'Page on multi-window burn rates: a long window for significance, a short one so alerts clear quickly.',
    'An agreed error budget policy is what turns the numbers into decisions about shipping vs reliability work.',
  ],
  furtherReading: [
    { title: 'Google SRE book: Service Level Objectives', url: 'https://sre.google/sre-book/service-level-objectives/', kind: 'book' },
    { title: 'Google SRE workbook: Implementing SLOs', url: 'https://sre.google/workbook/implementing-slos/', kind: 'book' },
    { title: 'Google SRE workbook: Alerting on SLOs', url: 'https://sre.google/workbook/alerting-on-slos/', kind: 'book' },
    { title: 'Google SRE workbook: Example error budget policy', url: 'https://sre.google/workbook/error-budget-policy/', kind: 'book' },
  ],
  thinking: {
    model:
      'An SLO turns "reliable enough" into a budget you spend. 99.9% is not a promise of perfection; it is permission for 0.1% of requests to fail, and the team\'s job is to spend that permission on changes and experiments instead of wasting it on avoidable incidents.',
    questions: [
      'What do users actually notice, and what is the closest place to them where we can measure it?',
      'Which events are valid, which count as good, and what is excluded?',
      'Which target and window match what users tolerate and what our dependencies allow?',
      'How fast is the budget burning right now, and how long until it runs out?',
      'What has the team agreed to do when it does run out?',
    ],
    approach: [
      'Pick one or two SLIs per user journey (availability, latency), each as good events over valid events.',
      'Measure at the load balancer or the client edge, not deep inside the happy path.',
      'Set a target slightly below what you achieve today, over a 28- or 30-day window.',
      'Work out the budget in requests and in minutes, and set multi-window burn-rate alerts.',
      'Agree an error budget policy with product before you need it.',
    ],
    rulesOfThumb: [
      'Each extra nine often costs around ten times more effort; choose the cheapest target users are happy with.',
      'Your SLO cannot be higher than the combined availability of your hard dependencies.',
      'Page on fast burn (budget gone in hours or a few days); open a ticket for slow burn.',
      'Exclude only what users would not count, such as health checks and requests rejected for bad input.',
    ],
    misconceptions: [
      {
        myth: 'The goal is 100%.',
        reality: 'Users cannot tell 99.99% from 100% through their own networks and devices, and chasing it stops all change. A budget is what lets you ship.',
      },
      {
        myth: 'Alert whenever the error rate goes above the SLO.',
        reality: 'Short windows page on blips and long ones page too late. Burn-rate alerts over two windows measure how fast the budget is actually going.',
      },
    ],
    models: ['name-the-tradeoff', 'estimate-first', 'tails-not-averages'],
  },
}
