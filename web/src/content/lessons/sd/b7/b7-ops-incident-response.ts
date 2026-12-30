import type { Lesson } from '../../../../types/content.ts'
import type { ArchDesign } from '../../../../types/viz.ts'
import { fence, md } from '../b6/md.ts'

const exampleCode = `package main

import (
	"fmt"
	"slices"
	"time"
)

type Event struct {
	At   time.Time
	Kind string // impact-start, alert, declared, mitigated, resolved, or note
	Note string
}

func main() {
	day := time.Date(2026, 3, 14, 0, 0, 0, 0, time.UTC)
	at := func(hhmm string) time.Time {
		t, err := time.Parse("15:04", hhmm)
		if err != nil {
			panic(err)
		}
		return day.Add(time.Duration(t.Hour())*time.Hour + time.Duration(t.Minute())*time.Minute)
	}
	// Collected from chat, deploy and alert logs, in whatever order they were found.
	log := []Event{
		{at("14:31"), "mitigated", "rollback to v412 complete, error ratio back to baseline"},
		{at("14:02"), "impact-start", "v413 rollout reaches 50%; checkout 5xx starts rising"},
		{at("14:07"), "alert", "page: checkout fast burn (1h and 5m above 14.4x)"},
		{at("14:11"), "declared", "on-call declares SEV-2, takes IC, opens incident channel"},
		{at("14:15"), "note", "comms lead posts first status page update"},
		{at("14:19"), "note", "ops lead: errors only on v413 pods; decision: roll back"},
		{at("15:40"), "resolved", "fix for nil config field merged; v414 rolled out"},
	}
	slices.SortFunc(log, func(a, b Event) int { return a.At.Compare(b.At) })

	first := map[string]time.Time{}
	for _, e := range log {
		if _, seen := first[e.Kind]; !seen {
			first[e.Kind] = e.At
		}
	}
	start := first["impact-start"]

	fmt.Println("| Time (UTC) | Event | Detail |")
	fmt.Println("|---|---|---|")
	for _, e := range log {
		fmt.Printf("| %s | %s | %s |\\n", e.At.Format("15:04"), e.Kind, e.Note)
	}
	fmt.Println()
	fmt.Println("time to detect:   ", first["alert"].Sub(start))
	fmt.Println("time to declare:  ", first["declared"].Sub(start))
	fmt.Println("time to mitigate: ", first["mitigated"].Sub(start))
	fmt.Println("time to resolve:  ", first["resolved"].Sub(start))

	// Impact: 1,000 req/min with ~22% failing between impact start and mitigation.
	impactMin := int(first["mitigated"].Sub(start).Minutes())
	failed := impactMin * 220
	monthBudget := 0.001 * 1000 * 60 * 24 * 30
	fmt.Printf("failed requests:   %d (%.1f%% of the 30-day error budget)\\n", failed, 100*float64(failed)/monthBudget)
}
`

const analyzeStarter = `package main

import (
	"errors"
	"fmt"
	"time"
)

type Event struct {
	At   time.Time
	Kind string // impact-start, alert, report, declared, mitigated, resolved, note
}

type Metrics struct {
	DetectedBy string        // "alert" or "report", whichever came first
	TTD        time.Duration // impact start -> detection
	TTM        time.Duration // impact start -> mitigated
	TTR        time.Duration // impact start -> resolved (0 if not resolved yet)
}

var (
	ErrIncomplete = errors.New("timeline is missing impact-start, detection or mitigation")
	ErrOrder      = errors.New("detection or mitigation is before impact start")
)

// Analyze computes incident metrics from an unordered event log, using the
// first occurrence of each kind.
func Analyze(events []Event) (Metrics, error) {
	// TODO: sort a copy by time, take the first occurrence of each kind,
	// detection = first "alert" or "report", validate, compute durations.
	return Metrics{}, ErrIncomplete
}

func main() {
	t0 := time.Date(2026, 3, 14, 14, 0, 0, 0, time.UTC)
	m, err := Analyze([]Event{
		{t0.Add(31 * time.Minute), "mitigated"},
		{t0.Add(2 * time.Minute), "impact-start"},
		{t0.Add(7 * time.Minute), "alert"},
	})
	fmt.Println(m, err)
}
`

const analyzeSolution = `package main

import (
	"errors"
	"fmt"
	"slices"
	"time"
)

type Event struct {
	At   time.Time
	Kind string // impact-start, alert, report, declared, mitigated, resolved, note
}

type Metrics struct {
	DetectedBy string        // "alert" or "report", whichever came first
	TTD        time.Duration // impact start -> detection
	TTM        time.Duration // impact start -> mitigated
	TTR        time.Duration // impact start -> resolved (0 if not resolved yet)
}

var (
	ErrIncomplete = errors.New("timeline is missing impact-start, detection or mitigation")
	ErrOrder      = errors.New("detection or mitigation is before impact start")
)

// Analyze computes incident metrics from an unordered event log, using the
// first occurrence of each kind.
func Analyze(events []Event) (Metrics, error) {
	sorted := slices.Clone(events)
	slices.SortStableFunc(sorted, func(a, b Event) int { return a.At.Compare(b.At) })
	first := map[string]time.Time{}
	var m Metrics
	for _, e := range sorted {
		if _, seen := first[e.Kind]; !seen {
			first[e.Kind] = e.At
		}
		if m.DetectedBy == "" && (e.Kind == "alert" || e.Kind == "report") {
			m.DetectedBy = e.Kind
		}
	}
	start, okStart := first["impact-start"]
	mitigated, okMit := first["mitigated"]
	if !okStart || !okMit || m.DetectedBy == "" {
		return Metrics{}, ErrIncomplete
	}
	detected := first[m.DetectedBy]
	if detected.Before(start) || mitigated.Before(start) {
		return Metrics{}, ErrOrder
	}
	m.TTD, m.TTM = detected.Sub(start), mitigated.Sub(start)
	if resolved, ok := first["resolved"]; ok {
		m.TTR = resolved.Sub(start)
	}
	return m, nil
}

func main() {
	t0 := time.Date(2026, 3, 14, 14, 0, 0, 0, time.UTC)
	m, err := Analyze([]Event{
		{t0.Add(31 * time.Minute), "mitigated"},
		{t0.Add(2 * time.Minute), "impact-start"},
		{t0.Add(7 * time.Minute), "alert"},
	})
	fmt.Println(m, err)
}
`

const analyzeTest = `package main

import (
	"errors"
	"testing"
	"time"
)

var t0 = time.Date(2026, 3, 14, 14, 0, 0, 0, time.UTC)

func ev(min int, kind string) Event { return Event{t0.Add(time.Duration(min) * time.Minute), kind} }

func TestUnorderedLog(t *testing.T) {
	m, err := Analyze([]Event{
		ev(98, "resolved"), ev(29, "mitigated"), ev(9, "declared"),
		ev(0, "impact-start"), ev(5, "alert"), ev(40, "alert"), ev(12, "note"),
	})
	want := Metrics{DetectedBy: "alert", TTD: 5 * time.Minute, TTM: 29 * time.Minute, TTR: 98 * time.Minute}
	if err != nil || m != want {
		t.Fatalf("Analyze = %+v, %v; want %+v, nil", m, err, want)
	}
}

func TestCustomerReportedFirst(t *testing.T) {
	m, err := Analyze([]Event{ev(0, "impact-start"), ev(50, "alert"), ev(35, "report"), ev(70, "mitigated")})
	if err != nil || m.DetectedBy != "report" || m.TTD != 35*time.Minute || m.TTR != 0 {
		t.Fatalf("Analyze = %+v, %v; want detection by report after 35m and TTR 0 (unresolved)", m, err)
	}
}

func TestIncomplete(t *testing.T) {
	cases := [][]Event{
		{ev(5, "alert"), ev(20, "mitigated")},                       // no impact-start
		{ev(0, "impact-start"), ev(20, "mitigated")},                // never detected
		{ev(0, "impact-start"), ev(5, "alert"), ev(90, "resolved")}, // no mitigation
		nil,
	}
	for i, c := range cases {
		if _, err := Analyze(c); !errors.Is(err, ErrIncomplete) {
			t.Errorf("case %d: err = %v, want ErrIncomplete", i, err)
		}
	}
}

func TestOrder(t *testing.T) {
	if _, err := Analyze([]Event{ev(10, "impact-start"), ev(5, "alert"), ev(20, "mitigated")}); !errors.Is(err, ErrOrder) {
		t.Fatalf("alert before impact start: err = %v, want ErrOrder", err)
	}
}

func TestDoesNotModifyInput(t *testing.T) {
	in := []Event{ev(20, "mitigated"), ev(0, "impact-start"), ev(5, "alert")}
	Analyze(in)
	if in[0].Kind != "mitigated" {
		t.Fatal("Analyze reordered the caller's slice; sort a copy")
	}
}
`

const triggersStarter = `package main

import (
	"fmt"
	"time"
)

type Incident struct {
	UserImpact    time.Duration // how long users saw errors or degradation
	DataLoss      bool
	OnCallAction  bool // rollback, traffic drain, manual fix...
	TimeToResolve time.Duration
	DetectedBy    string // "alert", "report", "engineer"...
}

type Policy struct {
	MaxUserImpact time.Duration // impact longer than this needs a postmortem
	MaxResolve    time.Duration // resolution slower than this needs a postmortem
}

// PostmortemReasons returns the triggers that apply, in this order:
// "user-visible impact", "data loss", "on-call intervention",
// "slow resolution", "monitoring failure" (not detected by an alert).
func PostmortemReasons(inc Incident, p Policy) []string {
	// TODO
	return nil
}

func main() {
	p := Policy{MaxUserImpact: 10 * time.Minute, MaxResolve: 4 * time.Hour}
	fmt.Println(PostmortemReasons(Incident{UserImpact: 29 * time.Minute, OnCallAction: true, TimeToResolve: 98 * time.Minute, DetectedBy: "alert"}, p))
}
`

const triggersSolution = `package main

import (
	"fmt"
	"time"
)

type Incident struct {
	UserImpact    time.Duration // how long users saw errors or degradation
	DataLoss      bool
	OnCallAction  bool // rollback, traffic drain, manual fix...
	TimeToResolve time.Duration
	DetectedBy    string // "alert", "report", "engineer"...
}

type Policy struct {
	MaxUserImpact time.Duration // impact longer than this needs a postmortem
	MaxResolve    time.Duration // resolution slower than this needs a postmortem
}

// PostmortemReasons returns the triggers that apply, in this order:
// "user-visible impact", "data loss", "on-call intervention",
// "slow resolution", "monitoring failure" (not detected by an alert).
func PostmortemReasons(inc Incident, p Policy) []string {
	var r []string
	if inc.UserImpact > p.MaxUserImpact {
		r = append(r, "user-visible impact")
	}
	if inc.DataLoss {
		r = append(r, "data loss")
	}
	if inc.OnCallAction {
		r = append(r, "on-call intervention")
	}
	if inc.TimeToResolve > p.MaxResolve {
		r = append(r, "slow resolution")
	}
	if inc.DetectedBy != "alert" {
		r = append(r, "monitoring failure")
	}
	return r
}

func main() {
	p := Policy{MaxUserImpact: 10 * time.Minute, MaxResolve: 4 * time.Hour}
	fmt.Println(PostmortemReasons(Incident{UserImpact: 29 * time.Minute, OnCallAction: true, TimeToResolve: 98 * time.Minute, DetectedBy: "alert"}, p))
}
`

const triggersTest = `package main

import (
	"slices"
	"testing"
	"time"
)

var policy = Policy{MaxUserImpact: 10 * time.Minute, MaxResolve: 4 * time.Hour}

func TestReasons(t *testing.T) {
	cases := []struct {
		name string
		inc  Incident
		want []string
	}{
		{"quiet", Incident{UserImpact: 3 * time.Minute, TimeToResolve: time.Hour, DetectedBy: "alert"}, nil},
		{"at the threshold is not beyond it", Incident{UserImpact: 10 * time.Minute, TimeToResolve: 4 * time.Hour, DetectedBy: "alert"}, nil},
		{"rollback", Incident{UserImpact: 29 * time.Minute, OnCallAction: true, TimeToResolve: 98 * time.Minute, DetectedBy: "alert"},
			[]string{"user-visible impact", "on-call intervention"}},
		{"everything", Incident{UserImpact: 3 * time.Hour, DataLoss: true, OnCallAction: true, TimeToResolve: 30 * time.Hour, DetectedBy: "report"},
			[]string{"user-visible impact", "data loss", "on-call intervention", "slow resolution", "monitoring failure"}},
		{"silent data loss found by an engineer", Incident{DataLoss: true, DetectedBy: "engineer"},
			[]string{"data loss", "monitoring failure"}},
	}
	for _, c := range cases {
		if got := PostmortemReasons(c.inc, policy); !slices.Equal(got, c.want) {
			t.Errorf("%s: got %q, want %q", c.name, got, c.want)
		}
	}
}
`

const incidentDesign: ArchDesign = {
  nodes: [
    { id: 'users', kind: 'client', label: 'Shoppers', x: 80, y: 280 },
    { id: 'lb', kind: 'load-balancer', label: 'Load balancer', x: 260, y: 280 },
    { id: 'old', kind: 'go-service', label: 'checkout v412', x: 470, y: 170, replicas: 3 },
    { id: 'new', kind: 'go-service', label: 'checkout v413 (50% rollout)', x: 470, y: 400, replicas: 3, config: { bug: 'nil config field on some carts' } },
    { id: 'db', kind: 'postgres', label: 'Orders DB', x: 700, y: 280 },
    { id: 'mon', kind: 'monitoring', label: 'SLO burn-rate alerts', x: 700, y: 500 },
    { id: 'pager', kind: 'external-api', label: 'Paging + status page', x: 900, y: 500 },
  ],
  edges: [
    { id: 'e1', from: 'users', to: 'lb', protocol: 'https' },
    { id: 'e2', from: 'lb', to: 'old', protocol: 'http' },
    { id: 'e3', from: 'lb', to: 'new', protocol: 'http' },
    { id: 'e4', from: 'old', to: 'db', protocol: 'sql' },
    { id: 'e5', from: 'new', to: 'db', protocol: 'sql' },
    { id: 'e6', from: 'mon', to: 'new', protocol: 'http', label: 'scrape' },
    { id: 'e7', from: 'mon', to: 'pager', protocol: 'https', async: true, label: 'page' },
  ],
  flows: [
    {
      id: 'f1',
      name: 'The incident in the example',
      steps: [
        { edge: 'e1', note: '14:02: v413 reaches 50% of instances; some checkouts start failing with 5xx.' },
        { edge: 'e3' },
        { edge: 'e3', reverse: true, note: 'About a fifth of all requests fail on v413.' },
        { edge: 'e6', note: '14:07: the 1h and 5m error ratios cross 14.4 × budget.' },
        { edge: 'e7', note: 'The on-call is paged, declares a SEV-2 at 14:11 and becomes incident commander.' },
        { edge: 'e2', note: '14:31: mitigation. All traffic goes back to v412 (rollback). Root cause is fixed later, without time pressure.' },
      ],
    },
  ],
}

export const lesson: Lesson = {
  id: 'b7-ops-incident-response',
  moduleId: 'b7-m3-operations',
  title: 'Incident response and postmortems',
  minutes: 16,
  glossary: ['sd-incident-commander', 'sd-postmortem', 'sd-blast-radius'],
  objectives: [
    'Decide when to declare an incident, and assign incident commander, operations and communications roles',
    'Prioritize mitigation (rollback, drain, failover, feature flag) over finding the root cause',
    'Communicate on a fixed cadence to responders, stakeholders and users',
    'Write a blameless postmortem with a timeline, impact, root causes, trigger and owned action items',
    'Measure detection and mitigation times from an incident timeline',
  ],
  skills: ['reliability', 'production'],
  intro: md(
    "Every system that runs long enough has incidents. What separates a 20-minute blip from a 6-hour outage is often not the bug but the **response**: whether someone takes charge, whether people try a known-safe mitigation before debugging, whether customers hear about it from you or from social media, and whether the organization learns anything afterwards.",
    "This lesson covers the structure Google's SRE books describe (and many companies adopted): clear conditions for **declaring** an incident, a small set of **roles** led by an incident commander, **mitigate first**, communication on a cadence, and a **blameless postmortem** whose action items actually get done. The alerting lesson ended with a page; this one starts there.",
  ),
  analogy: md(
    "A fire brigade at a house fire. One person is in command and does not hold a hose; firefighters do the work and only they touch the building; someone else talks to the neighbours and the press. The first job is to **stop the fire spreading** and get people out, not to find out which appliance started it. The investigation happens afterwards, and its purpose is better building codes, not punishing the homeowner.",
  ),
  visual: {
    spec: { kind: 'scale', props: { scenario: 'custom' } },
    caption: md(
      "Simulation (model, documented queueing assumptions). Push the workload past capacity or add failures to produce an SLO burn, then remove the cause. Watch the error and latency curves: everything between the moment users are hurt and the moment the curve returns to normal is budget spent. Incident response is about shortening that interval: detect, decide, mitigate.",
    ),
  },
  internals: md(
    "### When to declare",
    "Declare early: it is cheaper to open an incident and close it after a simple fix than to organize a response hours into a growing problem. The SRE book's chapter on managing incidents gives broad conditions; if any is true, it is an incident:",
    "- you need a **second team** to fix it;\n- the outage is **visible to customers**;\n- the issue is **unsolved after an hour** of concentrated analysis.",
    "Most organizations add **severity levels** (for example SEV-1 for a full outage or data loss, SEV-3 for a minor degradation) that decide who is paged and how often updates go out. The exact scale is a local policy; what matters is that it is written down before the incident.",
    "### Roles",
    "- **Incident commander (IC)**: owns the incident. Assigns roles, keeps the big picture, decides, and holds every role not yet delegated. Does not debug.\n- **Operations lead**: the only group changing production during the incident, so changes do not collide.\n- **Communications lead**: regular updates to responders, stakeholders and customers (status page), and keeps the incident document current.\n- **Planning** (larger incidents): files bugs, arranges handoffs, tracks temporary changes that must be reverted.",
    "The SRE Workbook summarizes the IC's job as the **3Cs**: **coordinate** the response, **communicate**, and keep **control**. A single, recognized place to work (an incident channel) and a **live incident document** (current status, roles, timeline, next update time) keep everyone on the same page. Handoffs are explicit: \"you are now IC\" is said and acknowledged.",
    "### Mitigate first",
    "Restore service with the fastest **safe** lever, then investigate. Typical levers, roughly in order of preference: roll back the last change; turn off a feature flag; drain traffic from a bad zone, region or replica; fail over; scale up; shed load or degrade gracefully. A rollback that fixes the symptom while you still do not understand the bug is a success. Root cause analysis happens in the postmortem, without time pressure.",
    "### The postmortem",
    "A postmortem is a written record of the incident, its impact, the actions taken, the causes, and the follow-ups. The SRE book lists common **triggers**: user-visible downtime or degradation beyond a threshold, **any** data loss, on-call intervention (rollback, traffic rerouting), resolution time above a threshold, and monitoring failure (the incident was found by a human, not an alert). Define them in advance.",
    "It is **blameless**: it assumes everyone acted with good intentions on the information they had, and looks for the gaps in the system (tooling, process, design) that allowed the failure. People who fear punishment hide information, and the next incident is worse.",
  ),
  deepDive: md(
    "### A postmortem template",
    fence(`# Postmortem: checkout errors during v413 rollout (2026-03-14)
Status: action items in progress    Authors: ...    Severity: SEV-2

## Summary
Two sentences: what users saw, for how long, and how it ended.

## Impact
~6,400 failed checkouts over 29 minutes (about 22% of requests); ~15% of the
30-day error budget. No data loss. Support received 41 tickets.

## Root causes and trigger
Trigger: v413 rollout. Root causes: a config field added in v413 is nil for
carts created before 2026-02; no test covered old carts; the canary stage
looked at aggregate error ratio, which hid the regression at 5% traffic.

## Detection / Response / Recovery
Alert fired after 5 min (burn-rate page). Rollback decision at +17 min.

## Timeline (UTC)
14:02 v413 at 50%; 5xx rising ... 14:31 rollback complete ... 15:40 fix shipped

## What went well / what went wrong / where we got lucky

## Action items
| Action                                         | Type     | Owner | Bug    |
| Canary analysis compares canary vs baseline    | prevent  | ...   | ...    |
| Test fixtures include pre-2026 carts           | prevent  | ...   | ...    |
| One-click rollback in the deploy tool          | mitigate | ...   | ...    |`, 'markdown'),
    "The Workbook's guidance on action items: each has an **owner**, a **priority**, a **tracking bug** and a **verifiable end state**, and the set includes items that **prevent** recurrence as well as ones that **detect** and **mitigate** faster. \"Be more careful\" is not an action item.",
    "### Root cause is usually plural",
    "Complex systems rarely fail for one reason. A single \"root cause\" (often \"human error\") stops the analysis just where it gets useful. Ask why the system allowed the error, why it was not caught earlier, why the blast radius was so large, and why recovery took as long as it did. Techniques like \"five whys\" help if you follow several branches, not one chain.",
    "### Metrics across incidents",
    "Track time to detect, time to mitigate and time to resolve, and the share of incidents detected by alerts rather than customers. Averages over a handful of incidents are noisy; use them to spot trends and to choose investments (faster rollback, better alerts), not to grade teams.",
  ),
  architecture: {
    spec: { kind: 'arch', props: { design: incidentDesign, title: 'The example incident: a bad rollout and a rollback' } },
    caption: md(
      "Model. Play the flow. The fastest mitigation is a property of the architecture: when the previous version is still deployable and traffic can be shifted in one step, rollback takes minutes. Systems where a deploy is irreversible (a destructive schema migration, a changed message format already consumed downstream) turn the same bug into a long outage.",
    ),
  },
  tradeoffs: md(
    "### Mitigate now vs understand first",
    "Rolling back destroys some evidence (the bad pods go away) and may not help if the change was not the cause. Debugging live keeps users failing while you think. The usual compromise: capture what is cheap to capture (a heap profile, a few logs, one pod kept out of rotation), then mitigate. Rollback is the default when a change correlates with the start of impact.",
    "### Formal process vs speed",
    "Declaring, assigning roles and posting updates has overhead; for a tiny incident one engineer fixing it quietly is faster. But incidents grow, and process applied late is chaotic. Clear declaration criteria and practice (the SRE book suggests using the process for small incidents too, to keep the skill alive) make the overhead small.",
    "### Customer communication",
    "Early, honest updates (\"we are investigating elevated errors at checkout; next update in 30 minutes\") build trust even before you know the cause. Speculating about causes publicly does the opposite. Commit to update times, not to fix times.",
  ),
  example: {
    runnable: true,
    code: exampleCode,
    expectedOutput: `| Time (UTC) | Event | Detail |
|---|---|---|
| 14:02 | impact-start | v413 rollout reaches 50%; checkout 5xx starts rising |
| 14:07 | alert | page: checkout fast burn (1h and 5m above 14.4x) |
| 14:11 | declared | on-call declares SEV-2, takes IC, opens incident channel |
| 14:15 | note | comms lead posts first status page update |
| 14:19 | note | ops lead: errors only on v413 pods; decision: roll back |
| 14:31 | mitigated | rollback to v412 complete, error ratio back to baseline |
| 15:40 | resolved | fix for nil config field merged; v414 rolled out |

time to detect:    5m0s
time to declare:   9m0s
time to mitigate:  29m0s
time to resolve:   1h38m0s
failed requests:   6380 (14.8% of the 30-day error budget)`,
  },
  walkthrough: [
    { lines: [9, 13], text: "An incident timeline is a list of timestamped events. Marking a few of them with a **kind** (impact start, alert, declared, mitigated, resolved) is what turns notes into measurable response times." },
    { lines: [15, 34], text: "Events arrive from many sources (chat log, deploy history, alert history) in no particular order. Sorting by time (`time.Time.Compare`, Go 1.20) reconstructs the story. Note that **impact start** comes from the data (when errors started rising), not from when someone noticed." },
    { lines: [36, 42], text: "The first occurrence of each kind is what the metrics need: the first alert, not a later re-notification." },
    { lines: [44, 48], text: "The timeline printed as a Markdown table, the format most postmortem templates use." },
    { lines: [49, 53], text: "Response metrics: detected 5 minutes in (consistent with the 14.4× rule at about 22% errors), declared at 9, mitigated at 29, resolved at 1 h 38. The interval that hurts users is impact start → **mitigated**; the fix at 15:40 did not change user impact, which is why mitigation is the priority." },
    { lines: [55, 59], text: "Impact in the SLO's currency: about 6,400 failed requests, 14.8% of the month's error budget in half an hour. That number goes into the postmortem's impact section and into the error-budget policy discussion." },
  ],
  failureExperiment: {
    spec: { kind: 'scale', props: { scenario: 'custom' } },
    instructions: md(
      "**In the simulation:** create an overload (raise arrivals above capacity) and let it run, then try two mitigations: add capacity, and enable load shedding. Note how long the error curve takes to return to normal after each, and what each costs.",
      "**In the Go example (real execution):**",
      "1. Suppose the alert never fired. Replace the `alert` event with `{at(\"14:40\"), \"report\", \"customer reports checkout is broken\"}`, change `first[\"alert\"]` on line 50 to `first[\"report\"]`, and move `declared` to `14:42` and `mitigated` to `14:52`. Detection takes 38 minutes instead of 5, and failed requests rise to 11,000 (25% of the budget) for the same bug. Being told by customers is the \"monitoring failure\" postmortem trigger.\n2. Move the `mitigated` event to `15:40` (no rollback: the team debugs until the fix ships). Failed requests jump to about 21,000, roughly half the monthly budget, for the same bug. Mitigate first.",
    ),
  },
  production: md(
    "### Before the incident",
    "- Written declaration criteria and severity levels; an on-call rotation with a secondary; a paging tool that escalates if the primary does not acknowledge.\n- Runbooks linked from alerts; one-step rollback and feature flags; dashboards per SLO.\n- A place for incidents (a channel naming convention, an incident document template, a status page).\n- Practice: game days and walking through old incidents (see the chaos engineering module).",
    "### During",
    "- IC states roles explicitly and keeps a running summary. Updates on a fixed cadence even when nothing changed.\n- One change at a time, by the operations lead, announced in the channel.\n- Hand off by name when people get tired; long incidents need shifts.",
    "### After",
    "- Postmortem draft within days, reviewed by people outside the team; action items tracked like any other work and reviewed until closed.\n- Share postmortems widely: other teams have the same failure modes.\n- Security incidents follow the same structure plus legal, privacy and evidence-preservation steps, and their communication is usually restricted.",
  ),
  mistakes: [
    {
      title: 'Debugging while users are still failing',
      explanation: "The team suspects the new release but wants to understand the bug first, and spends an hour in logs while a fifth of checkouts fail. Roll back (or drain, or flag off) as soon as a recent change correlates with the impact; investigate with the bad version out of traffic. In the example, waiting for the fix instead of rolling back roughly triples the failed requests.",
    },
    {
      title: 'Everyone debugging, nobody in charge',
      explanation: "Ten engineers join the call, each tries a fix, two of them restart the same service at once, and nobody tells support what is happening. Without an incident commander, effort is duplicated, changes collide and communication stops. The first person to respond is IC until they hand it off.",
    },
    {
      title: 'A postmortem that blames a person',
      wrong: `Root cause: Alex ran the migration against production by mistake.
Action item: Alex to be more careful.`,
      right: `Root causes: the migration tool targets production by default; nothing
asks for confirmation; staging and production credentials are in the same file.
Action items: default to staging (prevent, owner, BUG-1201); require an explicit
--env=production flag and confirmation (prevent, owner, BUG-1202).`,
      explanation: "Naming a person as the cause teaches everyone to hide mistakes and leaves the trap in place for the next engineer. Ask why the system made the mistake easy and the impact large; write action items that change the system and can be verified.",
    },
    {
      title: 'Action items that never close',
      explanation: "Postmortems full of vague items (\"improve monitoring\") with no owner or bug are written and forgotten, and the same incident recurs. Each item needs an owner, a priority, a tracking bug and a verifiable end state, and someone must review open items until they are done.",
    },
  ],
  bestPractices: [
    "Declare early using written criteria (second team needed, customer-visible, unsolved after an hour) and a severity scale.",
    "Name an incident commander immediately; separate operations and communications roles as the incident grows.",
    "Mitigate first with the safest fast lever (rollback, flag, drain, failover); find root causes afterwards.",
    "Communicate on a fixed cadence and keep a live incident document with status, roles and timeline.",
    "Write blameless postmortems for every trigger, with prevent/detect/mitigate action items that have owners and tracking bugs.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: "Twenty minutes after a deploy, error rates rise. The on-call suspects the deploy but does not yet understand the bug. What should happen first?",
      options: [
        'Read the diff until the bug is found, then ship a fix',
        'Roll back the deploy (or disable its feature flag), then investigate',
        'Wait for the error budget alert to confirm it is serious',
        'Restart all instances to clear any bad state',
      ],
      answer: 1,
      explanation: "A change correlated with the start of impact is the prime suspect, and rolling it back is usually fast and safe. Restoring service comes before understanding; the investigation continues with users no longer affected.",
    },
    {
      kind: 'mcq',
      prompt: "What is the incident commander's main job?",
      options: [
        'Find and fix the bug personally, as the most senior engineer',
        'Coordinate the response, keep communication flowing and stay in control, delegating roles',
        'Write the postmortem while the incident is ongoing',
        'Approve every command before it is run',
      ],
      answer: 1,
      explanation: "The IC coordinates, communicates and controls (the Workbook's 3Cs), and holds any role not yet delegated. Debugging hands-on makes it impossible to keep the overall picture.",
    },
    {
      kind: 'mcq',
      prompt: "Which of these is a good postmortem action item?",
      options: [
        'Engineers should test more carefully before deploying',
        'Investigate the outage further',
        'Deploy tool compares canary error ratio against the baseline and halts the rollout automatically (prevent, owner: payments-oncall, BUG-2231)',
        'Blame the vendor in the status page update',
      ],
      answer: 2,
      explanation: "A good item changes the system, has a verifiable end state, an owner and a tracking bug. Exhortations to be careful change nothing, and open-ended investigation needs a concrete deliverable.",
    },
    {
      kind: 'mcq',
      prompt: "A batch job silently dropped 0.01% of records for a week; an engineer noticed by chance. Users never saw errors. Does this need a postmortem?",
      options: [
        'No: there was no user-visible downtime',
        'No: the impact was below 0.1%',
        'Yes: data loss of any kind and a monitoring failure are both postmortem triggers',
        'Only if a customer complains',
      ],
      answer: 2,
      explanation: "The SRE book lists data loss of any kind, and incidents found by humans rather than monitoring, as common triggers. Silent data loss is often worse than a loud outage.",
    },
  ],
  exercises: [
    {
      id: 'b7-incident-ex1',
      title: 'Response metrics from an incident log',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement `Analyze(events)` for an **unordered** event log:",
        "- Work on a **sorted copy** (do not reorder the caller's slice); use the first occurrence of each kind.\n- Detection is whichever comes first of `alert` and `report`; set `DetectedBy` to that kind.\n- Return `ErrIncomplete` if there is no `impact-start`, no detection or no `mitigated`; return `ErrOrder` if detection or mitigation is before impact start.\n- `TTD`, `TTM`, `TTR` are measured from impact start; `TTR` is 0 when there is no `resolved` event.",
      ),
      starter: analyzeStarter,
      solution: analyzeSolution,
      hints: [
        "`slices.Clone` then `slices.SortStableFunc(s, func(a, b Event) int { return a.At.Compare(b.At) })`.",
        "Fill a `map[string]time.Time` only when the kind is not there yet.",
        "While scanning the sorted events, the first `alert` or `report` you meet is the detection.",
      ],
      check: { type: 'test', testCode: analyzeTest },
      expectedOutputDescription: "`go test` passes ordering, customer-report, incomplete, order and no-mutation cases.",
    },
    {
      id: 'b7-incident-ex2',
      title: 'Postmortem triggers',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Encode the SRE book's common postmortem triggers as a function. `PostmortemReasons(inc, policy)` returns, in this order, each that applies:",
        "- `\"user-visible impact\"` when `UserImpact` is **longer than** `MaxUserImpact`;\n- `\"data loss\"` for any data loss;\n- `\"on-call intervention\"` when on-call had to act (rollback, drain...);\n- `\"slow resolution\"` when `TimeToResolve` is longer than `MaxResolve`;\n- `\"monitoring failure\"` when it was not detected by an `\"alert\"`.",
        "Return `nil` when nothing applies.",
      ),
      starter: triggersStarter,
      solution: triggersSolution,
      hints: ["One `if` per trigger, appending to a nil slice in the required order.", "\"Beyond a threshold\" means strictly greater: exactly 10 minutes against a 10-minute policy does not trigger."],
      check: { type: 'test', testCode: triggersTest },
      expectedOutputDescription: "`go test` passes `TestReasons`.",
    },
  ],
  realWorld: md(
    "- **Google SRE book**, \"Managing Incidents\": the roles (incident command, operational work, communication, planning), a recognized command post, a live incident state document, explicit handoffs and the declaration criteria used here; \"Postmortem Culture\" gives the triggers and the case for blamelessness; the book also publishes an example postmortem.\n- **Google SRE Workbook**, \"Incident Response\" (the 3Cs and the IC/CL/OL roles, based on the US Incident Command System) and \"Postmortem Culture\" (a bad and a good postmortem side by side, and action-item guidance).\n- **PagerDuty** publishes its incident response process openly as documentation, with role descriptions and severity definitions that many companies adapt.\n- Public postmortems from cloud and SaaS providers are good reading: note how often the trigger is a configuration change, and how often the fix includes making rollback faster or blast radius smaller.",
  ),
  goConnection: {
    lessons: ['l7-incident-response', 'l7-postmortems', 'l7-deployment-strategies', 'l5-graceful-shutdown', 'l7-k8s-probes-shutdown'],
    note: md(
      "Mitigation levers are code you write before the incident: Go services that shut down gracefully (drain in-flight requests on `SIGTERM`) make rollbacks invisible to users; feature flags read at request time make \"turn it off\" a config change; build info (`runtime/debug.ReadBuildInfo`, the `vcs.revision` setting) exposed on a `/version` endpoint tells responders exactly what is running. Level 7's incident response and postmortem lessons practice the process itself.",
    ),
  },
  summary: [
    'Declare early using written criteria; incidents are cheaper to close than to organize late.',
    'An incident commander coordinates, communicates and controls; operations and communications are separate roles.',
    'Mitigate first (rollback, flag, drain, failover); root-cause analysis happens afterwards.',
    'Blameless postmortems record timeline, impact, causes and trigger, and produce owned, tracked prevent/detect/mitigate action items.',
    'Measure time to detect and time to mitigate; the impact window is impact start to mitigation, not to the final fix.',
  ],
  furtherReading: [
    { title: 'Google SRE book: Managing Incidents', url: 'https://sre.google/sre-book/managing-incidents/', kind: 'book' },
    { title: 'Google SRE book: Postmortem Culture: Learning from Failure', url: 'https://sre.google/sre-book/postmortem-culture/', kind: 'book' },
    { title: 'Google SRE book: Example Postmortem', url: 'https://sre.google/sre-book/example-postmortem/', kind: 'book' },
    { title: 'Google SRE Workbook: Incident Response', url: 'https://sre.google/workbook/incident-response/', kind: 'book' },
    { title: 'Google SRE Workbook: Postmortem Culture', url: 'https://sre.google/workbook/postmortem-culture/', kind: 'book' },
    { title: 'PagerDuty Incident Response documentation', url: 'https://response.pagerduty.com/', kind: 'official' },
  ],
  thinking: {
    model:
      'During an incident, your job is to stop the bleeding, not to understand the wound. One person coordinates, others act, someone communicates, and the cause is studied later in a calm, blameless review.',
    questions: [
      'Are users affected right now, and does that meet our criteria to declare an incident?',
      'Who is the incident commander, and does everyone know?',
      'What is the fastest action that reduces impact: rollback, flag off, drain, failover?',
      'What changed recently?',
      'Who needs to hear what, and when is the next update due?',
    ],
    approach: [
      'Declare early using written criteria and open a dedicated channel.',
      'Assign roles: incident commander, operations lead, communications lead, scribe.',
      'Mitigate first with the safest reversible action, starting with recent changes.',
      'Keep a timestamped timeline and post status updates on a fixed cadence.',
      'After recovery, write a blameless postmortem with owned prevent, detect and mitigate action items, and track them to done.',
    ],
    rulesOfThumb: [
      'Rollback first, debug second.',
      'It is cheaper to close a false alarm than to organize a late incident.',
      'The commander coordinates; they should not be the one typing commands.',
      'Blame stops people from telling you what really happened.',
    ],
    misconceptions: [
      {
        myth: 'Finding the root cause is the first priority.',
        reality: 'Mitigation is; root-cause analysis happens once users are no longer affected.',
      },
      {
        myth: 'Postmortems are about who made the mistake.',
        reality: 'They are about which conditions let a normal mistake cause harm, and how to change those conditions.',
      },
    ],
    models: ['reversible-decisions', 'blast-radius', 'short-feedback-loops'],
  },
}
