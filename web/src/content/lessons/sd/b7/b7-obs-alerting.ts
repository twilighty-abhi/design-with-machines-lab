import type { Lesson } from '../../../../types/content.ts'
import type { ArchDesign } from '../../../../types/viz.ts'
import { fence, md } from '../b6/md.ts'

const exampleCode = `package main

import "fmt"

const slo = 0.999 // 99.9% of requests succeed, over 30 days
const budget = 1 - slo

// Rule fires when the error ratio is above Burn x budget over BOTH windows.
type Rule struct {
	Name        string
	Long, Short int // window lengths in minutes
	Burn        float64
}

// ratio returns errors/total over the last n minutes ending at minute t.
func ratio(total, errs []int, t, n int) float64 {
	var tot, bad int
	for m := max(0, t-n+1); m <= t; m++ {
		tot += total[m]
		bad += errs[m]
	}
	if tot == 0 {
		return 0
	}
	return float64(bad) / float64(tot)
}

func main() {
	const minutes = 1200
	total := make([]int, minutes)
	errs := make([]int, minutes)
	for m := range minutes {
		total[m] = 1000 // 1,000 requests per minute
		errs[m] = m % 2 // background noise: 0.05% errors
		switch {
		case m >= 400 && m < 420: // incident A: hard failure, 20% errors
			errs[m] = 200
		case m >= 540 && m < 542: // a blip: 2% for two minutes
			errs[m] = 20
		case m >= 800 && m < 1080: // incident B: slow burn, 1% errors
			errs[m] = 10
		}
	}

	rules := []Rule{
		{"page: fast burn", 60, 5, 14.4},   // 2% of the 30-day budget in 1h
		{"page: slow burn", 360, 30, 6},    // 5% of the budget in 6h
		{"naive: 5m ratio > SLO", 5, 5, 1}, // "error rate above 0.1%"
	}
	firing := make([]bool, len(rules))
	for t := 360; t < minutes; t++ { // start once 6h of history exists
		for i, r := range rules {
			long, short := ratio(total, errs, t, r.Long), ratio(total, errs, t, r.Short)
			now := long > r.Burn*budget && short > r.Burn*budget
			if now != firing[i] {
				state := "RESOLVED"
				if now {
					state = "FIRING"
				}
				fmt.Printf("min %4d %-8s %-22s long=%.2f%% short=%.2f%%\\n", t, state, r.Name, long*100, short*100)
				firing[i] = now
			}
		}
	}

	var bad int
	for _, e := range errs {
		bad += e
	}
	monthBudget := budget * 1000 * 60 * 24 * 30
	fmt.Printf("errors: %d of a %.0f-error monthly budget (%.1f%% spent)\\n", bad, monthBudget, 100*float64(bad)/monthBudget)
}
`

const evaluateStarter = `package main

import "fmt"

// Window holds request counts over one look-back window.
type Window struct{ Total, Errors int }

func (w Window) Ratio() float64 {
	if w.Total == 0 {
		return 0
	}
	return float64(w.Errors) / float64(w.Total)
}

// Counts maps a window name ("5m", "30m", "1h", "6h", "3d") to its counts.
type Counts map[string]Window

// Evaluate applies the SRE Workbook's recommended multiwindow, multi-burn-rate
// rules for a 30-day SLO and returns "page", "ticket" or "none":
//
//	page:   1h and 5m  both above 14.4 x budget
//	page:   6h and 30m both above 6 x budget
//	ticket: 3d and 6h  both above 1 x budget
func Evaluate(c Counts, slo float64) string {
	// TODO: compute the budget (1 - slo) and check the three rules in order.
	return "none"
}

func main() {
	c := Counts{
		"5m": {5000, 900}, "30m": {30000, 1000}, "1h": {60000, 1000},
		"6h": {360000, 1100}, "3d": {4320000, 3000},
	}
	fmt.Println(Evaluate(c, 0.999))
}
`

const evaluateSolution = `package main

import "fmt"

// Window holds request counts over one look-back window.
type Window struct{ Total, Errors int }

func (w Window) Ratio() float64 {
	if w.Total == 0 {
		return 0
	}
	return float64(w.Errors) / float64(w.Total)
}

// Counts maps a window name ("5m", "30m", "1h", "6h", "3d") to its counts.
type Counts map[string]Window

// Evaluate applies the SRE Workbook's recommended multiwindow, multi-burn-rate
// rules for a 30-day SLO and returns "page", "ticket" or "none":
//
//	page:   1h and 5m  both above 14.4 x budget
//	page:   6h and 30m both above 6 x budget
//	ticket: 3d and 6h  both above 1 x budget
func Evaluate(c Counts, slo float64) string {
	budget := 1 - slo
	above := func(long, short string, burn float64) bool {
		return c[long].Ratio() > burn*budget && c[short].Ratio() > burn*budget
	}
	switch {
	case above("1h", "5m", 14.4), above("6h", "30m", 6):
		return "page"
	case above("3d", "6h", 1):
		return "ticket"
	}
	return "none"
}

func main() {
	c := Counts{
		"5m": {5000, 900}, "30m": {30000, 1000}, "1h": {60000, 1000},
		"6h": {360000, 1100}, "3d": {4320000, 3000},
	}
	fmt.Println(Evaluate(c, 0.999))
}
`

const evaluateTest = `package main

import "testing"

func steady(total int, ratio float64) Counts {
	c := Counts{}
	for name, mins := range map[string]int{"5m": 5, "30m": 30, "1h": 60, "6h": 360, "3d": 4320} {
		n := total * mins
		c[name] = Window{Total: n, Errors: int(float64(n) * ratio)}
	}
	return c
}

func TestSteadyRates(t *testing.T) {
	cases := []struct {
		ratio float64
		want  string
	}{
		{0, "none"},
		{0.0005, "none"},   // burn 0.5
		{0.0009, "none"},   // burn 0.9
		{0.002, "ticket"},  // burn 2
		{0.0059, "ticket"}, // burn 5.9: below the 6x page
		{0.008, "page"},    // burn 8: slow-burn page
		{0.02, "page"},     // burn 20
	}
	for _, c := range cases {
		if got := Evaluate(steady(1000, c.ratio), 0.999); got != c.want {
			t.Errorf("steady error ratio %v: Evaluate = %q, want %q", c.ratio, got, c.want)
		}
	}
}

func TestShortWindowResetsPage(t *testing.T) {
	// A big outage that ended 10 minutes ago: the 1h window is still hot,
	// the 5m and 30m windows are clean, so nothing should page any more.
	c := steady(1000, 0)
	c["1h"] = Window{60000, 6000}
	c["6h"] = Window{360000, 6000}
	if got := Evaluate(c, 0.999); got == "page" {
		t.Fatalf("Evaluate = %q after the errors stopped; the short windows must reset the page", got)
	}
}

func TestFastBurnNeedsBothWindows(t *testing.T) {
	c := steady(1000, 0)
	c["5m"] = Window{5000, 1000} // 20% right now
	if got := Evaluate(c, 0.999); got != "none" {
		t.Fatalf("a 5-minute spike alone: Evaluate = %q, want none", got)
	}
	c["1h"] = Window{60000, 1000}
	if got := Evaluate(c, 0.999); got != "page" {
		t.Fatalf("5m and 1h both above 14.4x: Evaluate = %q, want page", got)
	}
}

func TestNoTrafficAndOtherSLO(t *testing.T) {
	if got := Evaluate(Counts{}, 0.999); got != "none" {
		t.Fatalf("no traffic: Evaluate = %q, want none", got)
	}
	// 99% SLO: budget 1%, so 5% errors (burn 5) is a ticket, not a page.
	if got := Evaluate(steady(1000, 0.05), 0.99); got != "ticket" {
		t.Fatalf("99%% SLO, 5%% errors: Evaluate = %q, want ticket", got)
	}
}
`

const detectionStarter = `package main

import (
	"fmt"
	"time"
)

// DetectionTime is how long a constant error ratio takes to trip a burn-rate
// alert evaluated over window: (1-slo)/errorRatio x window x burn.
// ok is false when the error ratio never exceeds burn x (1-slo).
func DetectionTime(slo, errorRatio float64, window time.Duration, burn float64) (d time.Duration, ok bool) {
	// TODO
	return 0, false
}

// BudgetSpent is the fraction of the period's error budget consumed by the
// time the alert fires: burn x window / period.
func BudgetSpent(burn float64, window, period time.Duration) float64 {
	// TODO
	return 0
}

func main() {
	d, ok := DetectionTime(0.999, 1.0, time.Hour, 14.4)
	fmt.Println(d.Round(time.Millisecond), ok)
	fmt.Printf("%.3f\\n", BudgetSpent(14.4, time.Hour, 30*24*time.Hour))
}
`

const detectionSolution = `package main

import (
	"fmt"
	"time"
)

// DetectionTime is how long a constant error ratio takes to trip a burn-rate
// alert evaluated over window: (1-slo)/errorRatio x window x burn.
// ok is false when the error ratio never exceeds burn x (1-slo).
func DetectionTime(slo, errorRatio float64, window time.Duration, burn float64) (d time.Duration, ok bool) {
	budget := 1 - slo
	if errorRatio <= burn*budget {
		return 0, false
	}
	return time.Duration(budget / errorRatio * burn * float64(window)), true
}

// BudgetSpent is the fraction of the period's error budget consumed by the
// time the alert fires: burn x window / period.
func BudgetSpent(burn float64, window, period time.Duration) float64 {
	return burn * float64(window) / float64(period)
}

func main() {
	d, ok := DetectionTime(0.999, 1.0, time.Hour, 14.4)
	fmt.Println(d.Round(time.Millisecond), ok)
	fmt.Printf("%.3f\\n", BudgetSpent(14.4, time.Hour, 30*24*time.Hour))
}
`

const detectionTest = `package main

import (
	"math"
	"testing"
	"time"
)

func near(a, b time.Duration) bool { return (a - b).Abs() <= time.Millisecond }

func TestDetectionTime(t *testing.T) {
	cases := []struct {
		ratio  float64
		window time.Duration
		burn   float64
		want   time.Duration
	}{
		{1.0, time.Hour, 14.4, 51840 * time.Millisecond}, // total outage: ~52s
		{0.2, time.Hour, 14.4, 4*time.Minute + 19200*time.Millisecond},
		{0.01, 6 * time.Hour, 6, 216 * time.Minute}, // 1% errors vs the 6h rule
		{0.002, 72 * time.Hour, 1, 36 * time.Hour},  // burn 2 vs the 3-day ticket
	}
	for _, c := range cases {
		got, ok := DetectionTime(0.999, c.ratio, c.window, c.burn)
		if !ok || !near(got, c.want) {
			t.Errorf("DetectionTime(0.999, %v, %v, %v) = %v, %v; want %v, true", c.ratio, c.window, c.burn, got, ok, c.want)
		}
	}
}

func TestNeverFires(t *testing.T) {
	for _, ratio := range []float64{0, 0.005, 0.0144} {
		if d, ok := DetectionTime(0.999, ratio, time.Hour, 14.4); ok {
			t.Errorf("error ratio %v vs threshold 1.44%%: got %v, true; want it never to fire", ratio, d)
		}
	}
}

func TestBudgetSpent(t *testing.T) {
	month := 30 * 24 * time.Hour
	for _, c := range []struct {
		burn   float64
		window time.Duration
		want   float64
	}{{14.4, time.Hour, 0.02}, {6, 6 * time.Hour, 0.05}, {1, 72 * time.Hour, 0.10}, {36, time.Hour, 0.05}} {
		if got := BudgetSpent(c.burn, c.window, month); math.Abs(got-c.want) > 1e-9 {
			t.Errorf("BudgetSpent(%v, %v) = %v, want %v", c.burn, c.window, got, c.want)
		}
	}
}
`

const alertDesign: ArchDesign = {
  nodes: [
    { id: 'users', kind: 'client', label: 'Users', x: 80, y: 200 },
    { id: 'prober', kind: 'worker', label: 'Black-box prober', x: 80, y: 420 },
    { id: 'lb', kind: 'load-balancer', label: 'Load balancer', x: 270, y: 300 },
    { id: 'api', kind: 'go-service', label: 'orders API', x: 460, y: 300, replicas: 3 },
    { id: 'prom', kind: 'monitoring', label: 'Prometheus (recording + alert rules)', x: 660, y: 300, config: { evaluation_interval: '1m' } },
    { id: 'am', kind: 'monitoring', label: 'Alertmanager (route, group, silence)', x: 840, y: 300 },
    { id: 'pager', kind: 'external-api', label: 'Paging service', x: 920, y: 140 },
    { id: 'tickets', kind: 'external-api', label: 'Ticket queue', x: 920, y: 470 },
  ],
  edges: [
    { id: 'e1', from: 'users', to: 'lb', protocol: 'https' },
    { id: 'e2', from: 'prober', to: 'lb', protocol: 'https', label: 'synthetic checks' },
    { id: 'e3', from: 'lb', to: 'api', protocol: 'http' },
    { id: 'e4', from: 'prom', to: 'api', protocol: 'http', label: 'scrape /metrics' },
    { id: 'e5', from: 'prom', to: 'am', protocol: 'http', async: true, label: 'firing alerts' },
    { id: 'e6', from: 'am', to: 'pager', protocol: 'https', async: true, label: 'severity=page' },
    { id: 'e7', from: 'am', to: 'tickets', protocol: 'https', async: true, label: 'severity=ticket' },
  ],
  flows: [
    {
      id: 'f1',
      name: 'From user-visible errors to a page',
      steps: [
        { edge: 'e1', note: 'Users hit errors: the SLI (good / valid requests) drops.' },
        { edge: 'e3' },
        { edge: 'e4', note: 'Every minute Prometheus scrapes request counters and evaluates the error-ratio recording rules over 5m, 30m, 1h, 6h and 3d.' },
        { edge: 'e5', note: 'The 1h and 5m ratios are both above 14.4 × 0.1%: the fast-burn rule fires.' },
        { edge: 'e6', note: 'Alertmanager groups related alerts, applies silences and inhibition, and pages the on-call with a runbook link.' },
      ],
    },
  ],
}

export const lesson: Lesson = {
  id: 'b7-obs-alerting',
  moduleId: 'b7-m2-observability',
  title: 'Alerting on symptoms and burn rates',
  minutes: 14,
  glossary: ['sd-burn-rate', 'sd-multiwindow-alert', 'sd-slo', 'sd-sli', 'sd-error-budget'],
  objectives: [
    'Explain why pages should fire on user-visible symptoms, not on causes like CPU or memory',
    'Judge an alerting rule by precision, recall, detection time and reset time',
    'Derive burn-rate thresholds from the share of error budget you are willing to lose before someone is told',
    'Implement the multiwindow, multi-burn-rate rules recommended by the SRE Workbook',
    'Handle low-traffic services, and keep alerts actionable with runbooks and the right severity',
  ],
  skills: ['reliability', 'production'],
  intro: md(
    "A page wakes a person up. That is expensive, and every page that turns out not to matter teaches the on-call engineer to trust pages less. The SRE book's philosophy on pages is blunt: every page should be **actionable**, should need a human's **intelligence** rather than a robotic response, should be about a **novel** problem, and should be rare enough that the on-call can still react with urgency. Most noisy alerting fails one of those tests.",
    "The lesson **Observability and SLOs** introduced burn rate. This lesson turns it into alert rules: why thresholds on CPU or a raw error rate page too much or too late, how the SRE Workbook arrives at its **multiwindow, multi-burn-rate** rules step by step, and what to do when a service has too little traffic for any ratio to mean much.",
  ),
  analogy: md(
    "A smoke detector that goes off whenever you make toast gets its battery removed, and then it does not go off for the real fire either. A good detector cares about **how much smoke, for how long** (burn rate over a window), and it stops beeping soon after you open the window (a short reset window). It also does not page the fire brigade because the oven is hot: a hot oven is a **cause** that may or may not lead to a fire; smoke in the hallway is the **symptom** that matters.",
  ),
  visual: {
    spec: { kind: 'arch', props: { design: alertDesign, title: 'Symptom-based alerting pipeline', showValidation: false } },
    caption: md(
      "Model. Play the flow. Alerts are computed from what users experience (request success and latency at the load balancer or service edge, plus synthetic probes), evaluated as burn-rate rules, and routed by **severity**: fast burns page a human now, slow burns open a ticket for working hours.",
    ),
  },
  internals: md(
    "### Symptoms, not causes",
    "Alert on the **SLI**: the fraction of requests that failed or were too slow, measured as close to the user as possible. Causes (high CPU, a full disk on one replica, a restarted pod) belong on dashboards and in tickets: they often do not hurt users (autoscaling, redundancy and retries absorb them), and when users are hurt, the symptom alert fires anyway. The SRE book's monitoring chapter makes the same split with **black-box** (user-visible) and **white-box** (internal) monitoring.",
    "### Four ways to grade a rule (SRE Workbook, \"Alerting on SLOs\")",
    "- **Precision**: the share of alerts that were significant events.\n- **Recall**: the share of significant events that alerted.\n- **Detection time**: how long until the alert fires.\n- **Reset time**: how long it keeps firing after the problem is gone.",
    "### From naive to multiwindow, multi-burn-rate",
    "1. **Error ratio over a short window above the SLO** (e.g. 0.1% over 10 minutes): fast, but fires on every blip. The Workbook notes such a rule could fire up to 144 times a day while each event spends a negligible part of the budget. Poor precision.\n2. **A longer window** (e.g. 36 hours): precise, but after a total outage it keeps firing for the whole window. Terrible reset time.\n3. **Requiring the condition for some duration**: spikes that come and go never trigger it, even if together they spend much of the budget. Poor recall. The Workbook does not recommend durations.\n4. **Burn rate**: fire when the error ratio over a window exceeds *burn × (1 − SLO)*, choosing the burn so that firing means a fixed share of the budget is gone. Budget spent when it fires = burn × window ÷ period. With a 1-hour window and 30-day period, 5% of the budget needs a burn of 36.\n5. **Multiple burn rates**: one fast rule for sudden outages and one slow rule for leaks that a fast rule never sees (a 35× burn never trips a 36× rule, yet empties the budget in under a day).\n6. **Multiple windows**: add a **short window**, about 1/12 of the long one, that must also be above the threshold. The long window gives precision; the short one makes the alert stop a few minutes after the errors do.",
    "### The recommended starting point for a 99.9% SLO over 30 days",
    "- **Page**: 1-hour window **and** 5-minute window above **14.4×** the budget (0.1%), i.e. 1.44% errors. Fires once 2% of the monthly budget is spent.\n- **Page**: 6-hour **and** 30-minute windows above **6×** (0.6% errors). Fires once 5% is spent.\n- **Ticket**: 3-day **and** 6-hour windows above **1×** (0.1% errors). Fires once 10% is spent.",
    "Detection time for a constant error ratio is (1 − SLO) ÷ error ratio × window × burn. A total outage trips the 14.4× rule after about 52 seconds; 20% errors take about 4 minutes 19 seconds.",
  ),
  deepDive: md(
    "### Latency SLOs use the same machinery",
    "Turn latency into a ratio of good events (\"requests served in under 300 ms\") and the same burn-rate rules apply unchanged. With Prometheus histograms, the good count is the `_bucket` series at `le=\"0.3\"`, which is one more reason to place a bucket boundary exactly at the SLO threshold.",
    "### Low-traffic services",
    "With 10 requests an hour, one failure is a 10% hourly error ratio, a 100× burn for a 99.9% SLO (10% ÷ 0.1%), which spends about 13.9% of the 30-day budget in that hour and pages immediately (the Workbook's example; its text says \"1,000x\", but the arithmetic and its 13.9% figure correspond to 100×). Options it lists: generate **synthetic traffic** with probers; **combine** related low-traffic services into one SLO; change the product so one failed request matters less (for example client retries); or accept a lower SLO. Requiring a minimum number of failed requests before paging is a common pragmatic addition.",
    "### Alert on the budget, not on every service",
    "Teams with many endpoints often group them into a few SLOs by user journey (\"checkout\", \"browse\") with a handful of burn-rate rules each, instead of one rule per endpoint. Fewer, better alerts are easier to keep precise.",
  ),
  architecture: {
    spec: { kind: 'arch', props: { design: alertDesign, title: 'Where alerts are computed and routed' } },
    caption: md(
      "Model. Recording rules precompute the error ratio per window once per evaluation; alert rules compare them against burn thresholds. Alertmanager groups, deduplicates, silences during maintenance and routes by the `severity` label. The black-box prober covers the case where no real traffic arrives at all (DNS or load balancer failure), which a ratio of real requests cannot see.",
    ),
  },
  tradeoffs: md(
    "### Fast detection vs few false pages",
    "Every rule trades detection time against precision. Lower burn thresholds and shorter windows catch problems sooner and page more often for things that would have healed themselves. The Workbook's numbers are a **starting point** tied to a 30-day, 99.9% SLO; tune them from your incident history, and change them when you change the SLO.",
    "### Burn-rate rules vs cause-based alerts",
    "Burn-rate rules need a well-defined SLI, enough traffic and recording rules over long windows (a 3-day ratio costs real query time unless precomputed). Some cause-based alerts remain worth having when they predict an outage users will certainly feel and there is time to act: a certificate expiring in 7 days, a disk that will be full in 4 hours at the current rate. Those should usually be **tickets**, not pages.",
    "### Page vs ticket",
    "Paging for slow burns that could wait until morning burns out on-call engineers; ticketing a fast burn wastes the budget. The severity split in the recommended rules exists for exactly this reason.",
  ),
  example: {
    runnable: true,
    code: exampleCode,
    expectedOutput: `min  400 FIRING   naive: 5m ratio > SLO  long=4.04% short=4.04%
min  404 FIRING   page: fast burn        long=1.71% short=20.00%
min  409 FIRING   page: slow burn        long=0.60% short=6.70%
min  424 RESOLVED page: fast burn        long=6.70% short=0.04%
min  424 RESOLVED naive: 5m ratio > SLO  long=0.04% short=0.04%
min  449 RESOLVED page: slow burn        long=1.16% short=0.05%
min  540 FIRING   naive: 5m ratio > SLO  long=0.44% short=0.44%
min  546 RESOLVED naive: 5m ratio > SLO  long=0.04% short=0.04%
min  800 FIRING   naive: 5m ratio > SLO  long=0.24% short=0.24%
min 1008 FIRING   page: slow burn        long=0.60% short=1.00%
min 1084 RESOLVED naive: 5m ratio > SLO  long=0.04% short=0.04%
min 1092 RESOLVED page: slow burn        long=0.79% short=0.59%
errors: 7289 of a 43200-error monthly budget (16.9% spent)`,
  },
  walkthrough: [
    { lines: [1, 26], text: "A `Rule` is a burn rate plus a long and a short window. `ratio` sums per-minute counters over the last *n* minutes, which is what a Prometheus `rate(...[1h])` over request and error counters computes, minute-granular here so the run is reproducible." },
    { lines: [28, 43], text: "Twenty simulated hours at 1,000 requests a minute with 0.05% background errors, plus three events: **A**, a hard failure (20% errors for 20 minutes); a **blip** (2% for 2 minutes); and **B**, a slow leak (1% errors for 280 minutes)." },
    { lines: [45, 49], text: "The two page rules from the SRE Workbook for a 99.9% SLO, and a naive rule for comparison: \"error ratio over 5 minutes above the SLO's 0.1%\"." },
    { lines: [50, 64], text: "Evaluate every minute after six hours of history and print only state changes, as an alert manager would notify them. A rule fires only when **both** of its windows are above the threshold." },
    { lines: [66, 72], text: "Total errors against the monthly budget (0.1% of 43.2 million requests). Incident B alone spent 2,800 errors, 6.5% of the month's budget, which is why it deserved attention even though it never looked dramatic." },
  ],
  failureExperiment: {
    instructions: md(
      "**Read the output (real execution):**",
      "1. **Incident A**: the fast-burn page fires at minute 404, four to five minutes in, matching the formula 0.001 ÷ 0.2 × 60 min × 14.4 ≈ 4.3 min. It resolves at 424, five minutes after the errors stop, although the 1-hour ratio is still 6.70%: the short window did its job. Without it the page would keep firing for most of an hour.\n2. **The blip** at minute 540 trips only the naive rule. It spent 40 errors, under 0.1% of the monthly budget: a page here would be a false alarm.\n3. **Incident B** never trips the fast rule (1% < 1.44%). The slow-burn rule catches it at minute 1008, 208 minutes in. The naive rule fired at minute 800, earlier, but it also fired for the blip and cannot tell the two apart.",
      "**Change it:**",
      "1. On line 47 change the slow rule's windows to `360, 360`: it now resolves much later after incident A (the 6-hour window stays hot). That is the reset-time problem the short window solves.\n2. Delete the slow-burn rule (line 47) and rerun: incident B produces no page at all. A single fast rule has poor recall for slow leaks.\n3. **Low traffic**: replace lines 33-34 with `if m%6 == 0 { total[m] = 1 }` (10 requests an hour, no noise), make the blip case `case m == 540: errs[m] = 1`, and change the conditions of incidents A and B to `false`. A **single** failed request now fires both pages at minute 540 (1-hour ratio 10%, a 100× burn). (The final budget line still assumes 1,000 requests a minute; ignore it.) This is why low-traffic services need a different approach.",
    ),
  },
  production: md(
    "### Prometheus rules",
    fence(`groups:
- name: orders-slo-recording
  rules:
  - record: job:slo_errors_per_request:ratio_rate5m
    expr: |
      sum by (job) (rate(http_requests_total{job="orders", code=~"5.."}[5m]))
        /
      sum by (job) (rate(http_requests_total{job="orders"}[5m]))
  # ...same for 30m, 1h, 6h and 3d windows
- name: orders-slo-alerts
  rules:
  - alert: OrdersErrorBudgetBurn
    expr: |
      (job:slo_errors_per_request:ratio_rate1h{job="orders"} > (14.4*0.001)
        and job:slo_errors_per_request:ratio_rate5m{job="orders"} > (14.4*0.001))
      or
      (job:slo_errors_per_request:ratio_rate6h{job="orders"} > (6*0.001)
        and job:slo_errors_per_request:ratio_rate30m{job="orders"} > (6*0.001))
    labels:
      severity: page
    annotations:
      summary: "orders is burning its 30-day error budget fast"
      runbook_url: "https://runbooks.example.internal/orders/error-budget-burn"
  - alert: OrdersErrorBudgetBurnSlow
    expr: |
      job:slo_errors_per_request:ratio_rate3d{job="orders"} > 0.001
        and job:slo_errors_per_request:ratio_rate6h{job="orders"} > 0.001
    labels:
      severity: ticket`, 'yaml'),
    "The expressions follow the SRE Workbook's examples. Long windows (3 days) are expensive to compute from raw series; recording rules evaluate them once per interval. The runbook URL is a placeholder for your own.",
    "### Keeping pages healthy",
    "- Every page links a **runbook**: what the alert means, the dashboards to open, the first mitigations to try.\n- Review pages regularly (weekly or per on-call shift): each one should have led to action. Delete or demote rules that did not.\n- Use Alertmanager **grouping** and **inhibition** so one outage produces one notification, not forty, and **silences** for planned maintenance.\n- Watch the watcher: alert if metrics stop arriving (`absent(...)` in PromQL) and probe from outside, or an outage of the monitoring itself looks like a quiet night.",
  ),
  mistakes: [
    {
      title: 'Paging on a cause',
      wrong: `- alert: HighCPU
  expr: avg(rate(process_cpu_seconds_total{job="orders"}[5m])) > 0.9
  labels:
    severity: page`,
      right: `- alert: OrdersErrorBudgetBurn
  expr: job:slo_errors_per_request:ratio_rate1h{job="orders"} > (14.4*0.001)
    and job:slo_errors_per_request:ratio_rate5m{job="orders"} > (14.4*0.001)
  labels:
    severity: page`,
      explanation: "High CPU often hurts nobody (a batch job, a GC-heavy but fast service), and many outages happen at low CPU (a dead dependency, a bad config). The page fires on the wrong events and misses the right ones. Page on the SLI; graph CPU for diagnosis and ticket on saturation trends.",
    },
    {
      title: 'One window and no short window',
      wrong: `expr: job:slo_errors_per_request:ratio_rate1h{job="orders"} > (14.4*0.001)`,
      right: `expr: job:slo_errors_per_request:ratio_rate1h{job="orders"} > (14.4*0.001)
  and job:slo_errors_per_request:ratio_rate5m{job="orders"} > (14.4*0.001)`,
      explanation: "After a short total outage the 1-hour ratio stays above the threshold for up to an hour, so the alert keeps firing (and re-notifying) long after the fix. The short window, about 1/12 of the long one, makes it resolve within minutes of recovery.",
    },
    {
      title: "Adding a 'for' duration to suppress noise",
      wrong: `- alert: HighErrorRate
  expr: job:slo_errors_per_request:ratio_rate5m{job="orders"} > 0.001
  for: 10m`,
      explanation: "A duration hides noise by ignoring anything shorter than 10 minutes, including repeated 5-minute outages that together spend a large part of the budget (the Workbook's example: such spikes consumed 35% of the budget without one alert). Burn-rate thresholds remove noise by measuring how much budget is at stake instead.",
    },
    {
      title: 'Alerts without a runbook or owner',
      explanation: "A page that says only `HighErrorRate firing` forces the on-call to rediscover what it means at 3 a.m. Every paging rule needs an owner, a severity and a runbook link; rules nobody can act on should be deleted.",
    },
  ],
  bestPractices: [
    "Page on SLO symptoms (error and latency ratios as users see them); keep cause metrics for dashboards and tickets.",
    "Start from the SRE Workbook's multiwindow, multi-burn-rate rules (14.4× 1h/5m and 6× 6h/30m page, 1× 3d/6h ticket for 99.9% over 30 days) and tune from incident history.",
    "Precompute window ratios with recording rules and alert on them; add a black-box prober and an `absent()` check so silence is not mistaken for health.",
    "Route by severity, group related alerts, and link a runbook from every page.",
    "Give low-traffic services synthetic traffic, a combined SLO, or a minimum-failures condition instead of pages for single errors.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: "For a 99.9%, 30-day SLO, what error ratio does the 14.4× fast-burn rule fire on, and what share of the monthly budget has been spent when it fires on a constant error rate?",
      options: ['0.1%, 14.4%', '1.44%, 2%', '14.4%, 5%', '1.44%, 14.4%'],
      answer: 1,
      explanation: "Threshold = 14.4 × 0.1% = 1.44%. Budget spent = burn × window ÷ period = 14.4 × 1 h ÷ 720 h = 2%.",
    },
    {
      kind: 'mcq',
      prompt: "Why do the recommended rules pair each long window with a short one?",
      options: [
        'To detect problems faster than the long window could',
        'To make the alert stop firing soon after the errors stop, while keeping the precision of the long window',
        'To reduce the cost of evaluating the rule',
        'Because Prometheus cannot evaluate windows longer than one hour',
      ],
      answer: 1,
      explanation: "The long window decides whether enough budget has been spent to matter; the short one (about 1/12 of it) must also be above the threshold, so once errors stop, it drops within minutes and the alert resolves. It improves reset time, not detection time.",
    },
    {
      kind: 'mcq',
      prompt: "A service has a steady 1% error ratio against a 99.9% SLO. Which recommended rule catches it, and roughly when?",
      options: [
        'The 14.4× page, after about 1 hour',
        'The 6× page, after about 3.6 hours',
        'The 1× ticket, after about 3 days',
        'None: 1% is below every threshold',
      ],
      answer: 1,
      explanation: "1% is a 10× burn: below 14.4×, above 6×. Detection time = 0.001 ÷ 0.01 × 6 h × 6 = 3.6 h. Left alone, it would empty the 30-day budget in 3 days.",
    },
    {
      kind: 'mcq',
      prompt: "An internal admin service gets about 10 requests an hour, and every single failed request pages someone. What does the SRE Workbook suggest?",
      options: [
        'Raise the burn-rate threshold to 1,000×',
        'Add synthetic traffic, combine it with related services into one SLO, or reduce the impact of a single failure',
        'Switch to alerting on CPU instead',
        'Add a for: 1h duration to the rule',
      ],
      answer: 1,
      explanation: "With so little traffic, one error is a huge ratio. The Workbook's options are artificial traffic, combining services for monitoring, and product changes so one failure matters less (or accepting a lower SLO). Cause-based or duration-based rules bring back the precision and recall problems.",
    },
  ],
  exercises: [
    {
      id: 'b7-alerting-ex1',
      title: 'Multiwindow, multi-burn-rate evaluator',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement `Evaluate(c, slo)` returning `\"page\"`, `\"ticket\"` or `\"none\"` from request counts over five windows (`5m`, `30m`, `1h`, `6h`, `3d`):",
        "- page if the `1h` **and** `5m` error ratios are both **above** 14.4 × (1 − slo), or `6h` and `30m` both above 6 ×;\n- otherwise ticket if `3d` and `6h` are both above 1 ×;\n- otherwise none.",
        "A window with no requests has ratio 0 (`Window.Ratio` already does this). A missing map key is a zero `Window`.",
      ),
      starter: evaluateStarter,
      solution: evaluateSolution,
      hints: [
        "Compute `budget := 1 - slo` once.",
        "A small closure `above(long, short string, burn float64) bool` keeps the three rules readable.",
        "Check the page rules before the ticket rule.",
      ],
      check: { type: 'test', testCode: evaluateTest },
      expectedOutputDescription: "`go test` passes steady-rate, reset, both-windows and no-traffic cases.",
    },
    {
      id: 'b7-alerting-ex2',
      title: 'Detection time and budget spent',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Implement the two formulas from the SRE Workbook:",
        "- `DetectionTime(slo, errorRatio, window, burn)`: (1 − slo) ÷ errorRatio × window × burn, with `ok = false` when the error ratio is not above burn × (1 − slo) (the rule never fires).\n- `BudgetSpent(burn, window, period)`: burn × window ÷ period.",
        "For a total outage against the 14.4× / 1 h rule, detection is about 51.84 s; that rule fires after 2% of a 30-day budget is spent.",
      ),
      starter: detectionStarter,
      solution: detectionSolution,
      hints: [
        "`time.Duration` is an `int64` of nanoseconds: convert with `float64(window)` and back with `time.Duration(...)`.",
        "Check the never-fires case before dividing.",
      ],
      check: { type: 'test', testCode: detectionTest },
      expectedOutputDescription: "`go test` passes `TestDetectionTime`, `TestNeverFires` and `TestBudgetSpent`.",
    },
  ],
  realWorld: md(
    "- **Google SRE Workbook**, chapter \"Alerting on SLOs\": the six iterations from a naive error-rate alert to multiwindow, multi-burn-rate alerts, the precision/recall/detection/reset criteria, the recommended parameters used here, and the guidance for low-traffic services.\n- **Google SRE book**, \"Monitoring Distributed Systems\": symptoms vs causes, black-box vs white-box monitoring, the four golden signals, and the rule that every page should be actionable and require intelligence.\n- **Prometheus** documents alerting and recording rules (including the `for` clause discussed above), and Alertmanager handles grouping, inhibition, silences and routing to paging and ticketing systems.",
  ),
  goConnection: {
    lessons: ['l7-metrics-prometheus', 'l7-reliability-slos', 'l2-errors'],
    note: md(
      "Alert rules are only as good as the counters behind them. In a Go service, count requests by route and status class in middleware (see **Instrumenting with OpenTelemetry**), count errors where they are returned to the user (not where they happen deep inside, or one failure gets counted three times), and export a latency histogram with a bucket at the SLO threshold. Level 7 wires those metrics to Prometheus and defines SLOs for a real service.",
    ),
  },
  summary: [
    'Page on user-visible symptoms (SLO burn), not on causes such as CPU; causes go to dashboards and tickets.',
    'Judge rules by precision, recall, detection time and reset time.',
    'Burn-rate thresholds tie an alert to budget spent: spent = burn × window ÷ period; detection = (1 − SLO) ÷ error ratio × window × burn.',
    'For 99.9% over 30 days: page on 14.4× (1h and 5m) or 6× (6h and 30m); ticket on 1× (3d and 6h).',
    'Low-traffic services need synthetic traffic, combined SLOs or product changes; every page needs a runbook.',
  ],
  furtherReading: [
    { title: 'Google SRE Workbook: Alerting on SLOs', url: 'https://sre.google/workbook/alerting-on-slos/', kind: 'book' },
    { title: 'Google SRE book: Monitoring Distributed Systems', url: 'https://sre.google/sre-book/monitoring-distributed-systems/', kind: 'book' },
    { title: 'Prometheus: Alerting rules', url: 'https://prometheus.io/docs/prometheus/latest/configuration/alerting_rules/', kind: 'official' },
    { title: 'Prometheus: Recording rules', url: 'https://prometheus.io/docs/prometheus/latest/configuration/recording_rules/', kind: 'official' },
  ],
  thinking: {
    model:
      "A page is a promise that a human must act now because users are hurting. Alert on how fast you are spending the error budget, so the page means 'at this rate we break our promise soon', not 'a number looks odd'.",
    questions: [
      'Does this alert measure something users feel, or an internal cause?',
      'If it fires, what should the on-call person do, and is that written down?',
      'How much of the error budget will be gone by the time this fires?',
      'How quickly does it stop firing once the problem is fixed?',
      'Would it fire on a quiet night with very little traffic for meaningless reasons?',
    ],
    approach: [
      'Start from the SLO and its error budget, not from available metrics.',
      'Define multi-window burn-rate alerts: a fast burn pages, a slow burn opens a ticket.',
      'Pair each long window with a short window so alerts reset quickly after recovery.',
      'Send cause metrics (CPU, queue depth) to dashboards and tickets, not pages.',
      'Give every page an owner and a runbook, and review noisy alerts after each on-call week.',
    ],
    rulesOfThumb: [
      'Page on symptoms; investigate causes.',
      'If an alert fires and nobody needs to act, delete it or downgrade it.',
      "A long 'for' duration mostly delays detection; multi-window burn rates buy precision without that cost.",
      'Low-traffic services need synthetic checks or combined SLOs, or every single error looks like an outage.',
    ],
    misconceptions: [
      {
        myth: 'More alerts means better coverage.',
        reality: 'Noisy alerts train people to ignore pages; a few precise symptom alerts catch more real problems.',
      },
      {
        myth: 'High CPU is a good paging condition.',
        reality: 'High CPU with healthy latency is efficiency; page on what users experience.',
      },
    ],
    models: ['tails-not-averages', 'estimate-first', 'short-feedback-loops'],
  },
}
