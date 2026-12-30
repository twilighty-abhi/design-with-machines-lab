import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l7d.ts'

export const lesson: Lesson = {
  id: 'l7-incident-response',
  moduleId: 'l7-m29-incident-handling',
  title: 'Running an incident',
  minutes: 14,
  glossary: ['sd-incident-commander', 'sd-burn-rate', 'sd-error-budget', 'sd-postmortem', 'sd-feature-flag', 'sd-blast-radius'],
  objectives: [
    'Alert on user-visible symptoms rather than causes, and route pages to an on-call rotation',
    'Run an incident with clear roles: incident commander, operations, communications',
    'Mitigate before diagnosing: rollback, failover, shed load, disable a flag',
    'Write runbooks that work at 3 a.m. and keep a timeline from which to measure detection and mitigation',
  ],
  skills: ['production', 'reliability'],
  intro: md(
    "An **incident** is an unplanned event that hurts users or threatens to: checkout failing, data being corrupted, a security breach, an error budget burning fast. Handling one well is a skill, separate from debugging. The goal during an incident is not to find the root cause; it is to **stop the user impact as quickly as possible**, communicate clearly, and preserve enough evidence to find the cause afterwards.",
    "Good incident response is mostly preparation: symptom-based alerts that page the right person, a severity scale everyone shares, predefined roles, runbooks for known failure modes, and mitigation levers that already exist (one-step rollback, feature-flag kill switches, load shedding). Under stress people do what they have practiced.",
  ),
  analogy: md(
    "A fire brigade at a house fire puts the fire out and gets people out first; the investigator determines the cause afterwards. One officer is in command and does not hold a hose, someone keeps the neighbors informed, and every crew follows procedures they drilled long before.",
  ),
  visual: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Detect on symptoms at the edge, mitigate with prepared levers',
        showValidation: false,
        design: {
          nodes: [
            { id: 'users', kind: 'client', label: 'Users', x: 80, y: 300 },
            { id: 'lb', kind: 'load-balancer', label: 'Load balancer (SLI measured here)', x: 280, y: 300 },
            { id: 'orders', kind: 'go-service', label: 'orders v1.42 → v1.41', x: 500, y: 300, replicas: 3, config: { rollback: 'one command', flags: 'discounts kill switch' } },
            { id: 'db', kind: 'postgres', label: 'orders DB', x: 740, y: 300 },
            { id: 'mon', kind: 'monitoring', label: 'Metrics + burn-rate alerts', x: 500, y: 500, config: { page: 'burn 1h>14.4 and 5m>14.4' } },
          ],
          edges: [
            { id: 'u-lb', from: 'users', to: 'lb', protocol: 'https' },
            { id: 'lb-o', from: 'lb', to: 'orders', protocol: 'http' },
            { id: 'o-db', from: 'orders', to: 'db', protocol: 'sql' },
            { id: 'lb-mon', from: 'lb', to: 'mon', protocol: 'otlp', async: true, label: 'request outcomes' },
            { id: 'o-mon', from: 'orders', to: 'mon', protocol: 'otlp', async: true, label: 'metrics, traces' },
          ],
          flows: [
            {
              id: 'detect', name: 'Detect', steps: [
                { edge: 'u-lb', note: 'checkouts with discount codes start failing' },
                { edge: 'lb-o', note: 'orders v1.42 returns 500 for those requests' },
                { edge: 'lb-mon', note: 'availability SLI drops at the edge; burn rate passes 14.4 in both windows: page' },
              ],
            },
            {
              id: 'mitigate', name: 'Mitigate', steps: [
                { edge: 'lb-o', note: 'roll back to v1.41 (or flip the discounts kill switch)' },
                { edge: 'o-mon', note: 'watch error rate return to baseline before declaring mitigated' },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "Architecture model of the incident in this lesson's example. Play the two flows: the page is triggered by a **symptom** measured where users are (the load balancer), and mitigation uses a lever prepared in advance (rollback or kill switch) rather than a code fix written under pressure.",
    ),
  },
  internals: md(
    "### Detection: alert on symptoms",
    "Page on what users experience: error-budget burn rate, failed checkouts, latency SLO violations. Don't page on causes such as high CPU, one pod restarting or a full disk on a replica; those belong on dashboards or in tickets, because they often don't hurt users and when they do, the symptom alert fires anyway. Every page should be **actionable** and **urgent**; a pager that cries wolf trains people to ignore it.",
    "### Severity",
    "A shared severity scale sets expectations: who gets pulled in, how often to post updates, whether a postmortem is mandatory. A common shape: **SEV1** major outage, data loss or security breach (all hands, executive updates); **SEV2** significant degradation of a core flow; **SEV3** minor or partial impact; **SEV4** no user impact yet. Declare early and adjust: downgrading is cheap, a late upgrade costs time.",
    "### Roles",
    "- **Incident commander (IC):** owns the incident. Coordinates, decides, delegates; does **not** debug. Keeps asking \"what is the impact, what are we trying, what's next\".\n- **Operations lead:** the people changing production. One person, or one small team, makes changes, announced in the channel before they are made.\n- **Communications lead:** status page and stakeholder updates on a fixed cadence (every 30 minutes for a SEV1), even when the update is \"no change\".\n- **Scribe** (often the IC early on): the timeline, with times, of what was observed and done.",
    "In a small team one person may hold several roles, but the IC role should be explicit, and handed over explicitly if someone else takes it.",
    "### Mitigate first",
    "Ask \"what changed?\" (deploys, flag flips, config, traffic, dependencies) and reach for the generic levers before understanding the bug: **roll back** the recent deploy, **disable** the feature flag, **fail over** to another region, **shed** or rate-limit load, **scale up**, **drain** a bad instance. Mitigation that is fast and reversible beats a perfect fix in an hour. Capture evidence first if it takes a minute (goroutine dump, profiles from a bad instance), then act.",
    "### Runbooks",
    "A runbook is a short, specific page linked from the alert: what the alert means, how to confirm the impact (dashboard links), safe mitigation steps with exact commands, and who to escalate to. Write them for someone who is tired and has never seen this service. Test them, and update them in every postmortem.",
    fence(`# Runbook: CheckoutAvailabilityFastBurn
Meaning: checkout error budget burning > 14.4x in 1h and 5m windows.
Confirm: Checkout SLO dashboard; error breakdown by status and version.
Mitigate (in order):
  1. Deploy in the last 2h?  -> roll back:  deployctl rollback orders
  2. Errors only on discount codes? -> flag off: flags set discounts.enabled=false
  3. DB saturation (pool waits up)? -> enable read-only mode for /orders/export
Escalate: payments on-call if errors are from the payment provider.
Then: post in #incidents, update the status page if > 5 min of user impact.`, 'text'),
  ),
  deepDive: md(
    "### Communication",
    "Status updates follow a template: current impact (who, what, since when), what we are doing, when the next update is. Avoid speculation about cause in external updates. Internally, keep one incident channel and one bridge; side conversations lose information.",
    "### Ending an incident",
    "Declare **mitigated** when user impact stops, and **resolved** when the system is back in a stable, understood state (the temporary mitigation may stay for days). Then schedule the postmortem while memories are fresh.",
    "### On-call health",
    "Track pages per shift and the share that were actionable. More than a couple of pages per shift, or frequent non-actionable pages, means the alerting or the system needs work, not the on-call engineer. Rotations need enough people (Google's SRE book suggests a minimum of eight engineers for a single-site 24/7 rotation) and compensation for the burden.",
    "### Metrics from the timeline",
    "Time to detect, acknowledge, mitigate and resolve, measured from impact start, come straight from the timeline. They are useful for spotting trends (are we detecting faster this quarter?) but poor targets for individual incidents: optimizing \"mean time to resolve\" invites declaring victory early.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"slices"
	"time"
)

type Event struct {
	At   time.Time
	Kind string // impact-start, alert, ack, mitigated, resolved, or note
	Note string
}

func at(hhmm string) time.Time {
	t, err := time.Parse("2006-01-02 15:04", "2026-03-14 "+hhmm)
	if err != nil {
		panic(err)
	}
	return t
}

func main() {
	// Collected from alerts, chat and the deploy log, in no particular order.
	events := []Event{
		{at("14:21"), "mitigated", "rolled back orders v1.42 -> v1.41; errors back to baseline"},
		{at("14:02"), "impact-start", "orders v1.42 reaches 100%; checkouts with discount codes fail"},
		{at("14:09"), "alert", "page: checkout availability burn rate 1h=14.6 5m=120"},
		{at("14:12"), "ack", "on-call acknowledges, declares SEV2, opens #inc-checkout"},
		{at("14:15"), "note", "incident commander: roll back the 14:00 deploy first"},
		{at("15:40"), "resolved", "fix for nil map in discount code merged and deployed"},
	}
	slices.SortFunc(events, func(a, b Event) int { return a.At.Compare(b.At) })

	first := map[string]time.Time{}
	for _, e := range events {
		fmt.Printf("%s  %-12s %s\\n", e.At.Format("15:04"), e.Kind, e.Note)
		if _, ok := first[e.Kind]; !ok {
			first[e.Kind] = e.At
		}
	}

	start := first["impact-start"]
	fmt.Println()
	for _, m := range []struct{ name, kind string }{
		{"time to detect", "alert"},
		{"time to acknowledge", "ack"},
		{"time to mitigate", "mitigated"},
		{"time to resolve", "resolved"},
	} {
		fmt.Printf("%-20s %v\\n", m.name, first[m.kind].Sub(start))
	}
}`,
    expectedOutput: `14:02  impact-start orders v1.42 reaches 100%; checkouts with discount codes fail
14:09  alert        page: checkout availability burn rate 1h=14.6 5m=120
14:12  ack          on-call acknowledges, declares SEV2, opens #inc-checkout
14:15  note         incident commander: roll back the 14:00 deploy first
14:21  mitigated    rolled back orders v1.42 -> v1.41; errors back to baseline
15:40  resolved     fix for nil map in discount code merged and deployed

time to detect       7m0s
time to acknowledge  10m0s
time to mitigate     19m0s
time to resolve      1h38m0s`,
  },
  walkthrough: [
    { lines: [9, 21], text: "An `Event` is one timeline entry. `at` parses a clock time on a fixed date with `time.Parse` and the reference layout `2006-01-02 15:04`; a fixed date keeps the output deterministic." },
    { lines: [24, 33], text: "Timeline entries arrive from many sources in any order (alerting system, chat, deploy log). `slices.SortFunc` with `Time.Compare` puts them in order: the raw material for the postmortem." },
    { lines: [35, 41], text: "Print the timeline and remember the first time each kind of event happened." },
    { lines: [43, 52], text: "Durations from impact start: detected in 7 minutes, mitigated in 19 by **rolling back**, resolved (the real fix) after 1h38m. Mitigation did not wait for the fix: users were hurt for 19 minutes, not 98." },
  ],
  mistakes: [
    {
      title: 'Debugging while users are still affected',
      explanation: "The most common incident anti-pattern: the on-call engineer starts reading code to find the bug while errors continue. If anything changed recently, roll it back or flag it off first; the bug will still be there to investigate afterwards, in a staging environment or from the evidence you captured.",
    },
    {
      title: 'Paging on causes instead of symptoms',
      wrong: `alert: HighCPU
expr: cpu_utilization > 0.8
# pages at 3 a.m. during a batch job nobody noticed`,
      right: `alert: CheckoutAvailabilityFastBurn
expr: burn_rate_1h > 14.4 and burn_rate_5m > 14.4
# pages only when users are losing checkouts`,
      explanation: "Cause-based alerts are noisy (high CPU is often fine) and incomplete (many failures never touch the metric you guessed). Page on SLO symptoms; keep cause metrics on dashboards to diagnose after the page.",
    },
    {
      title: 'Nobody in charge',
      explanation: "Five engineers each try a different fix at the same time, nobody updates support, and two changes interfere. Name an incident commander in the first minutes, route all production changes through the operations lead, and announce each change before making it.",
    },
  ],
  bestPractices: [
    "Page on user-visible symptoms (SLO burn rate); every page actionable, every alert linked to a runbook.",
    "Declare severity and an incident commander early; separate command, operations and communication.",
    "Mitigate first with prepared, reversible levers: rollback, kill switch, failover, load shedding.",
    "Keep a timestamped timeline as you go; it drives updates, metrics and the postmortem.",
    "Communicate on a fixed cadence, even when there's nothing new.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'Checkout errors started 10 minutes after a deploy. The cause is not yet known. What should happen first?',
      options: [
        'Read the diff to find the bug and ship a fix',
        'Roll back the deploy (after grabbing evidence if it takes a minute), then investigate',
        'Wait to see if it resolves itself',
        'Restart the database',
      ],
      answer: 1,
      explanation: "A recent change is the most likely cause, and rolling back is fast and reversible. Fixing forward under pressure takes longer and risks a second bad deploy.",
    },
    {
      kind: 'mcq',
      prompt: 'What is the incident commander\'s main job?',
      options: [
        'Find the root cause personally',
        'Coordinate: keep the picture of impact and actions, make decisions, delegate, ensure communication',
        'Write the postmortem during the incident',
        'Approve every code change in the repository',
      ],
      answer: 1,
      explanation: "The IC deliberately stays out of the weeds so someone has the whole picture. Debugging is delegated to the operations role.",
    },
    {
      kind: 'predict',
      prompt: 'Timeline durations. What does this print?',
      code: `package main

import (
	"fmt"
	"time"
)

func main() {
	layout := "15:04"
	start, _ := time.Parse(layout, "23:50")
	alert, _ := time.Parse(layout, "23:58")
	mitigated, _ := time.Parse(layout, "00:20")
	mitigated = mitigated.Add(24 * time.Hour) // the incident crossed midnight
	fmt.Println(alert.Sub(start), mitigated.Sub(start))
}`,
      answer: '8m0s 30m0s',
      explanation: "From 23:50 to 23:58 is 8 minutes. Parsing \"00:20\" alone gives a time on the same (zero) date, before 23:50, so the program adds 24 hours: 23:50 to 00:20 the next day is 30 minutes. Always record full timestamps (with date and zone) in real timelines.",
    },
  ],
  exercises: [
    {
      id: 'l7-incident-response-ex1',
      title: 'Encode a severity policy',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Teams argue about severity during incidents unless the policy is written down. Implement `Severity(im Impact) string` for this policy, checking the most severe level first:",
        "- **SEV1:** data loss, a security breach, or a core flow down with `UsersAffectedPct >= 10`.\n- **SEV2:** a core flow down (any share), `UsersAffectedPct >= 5`, or `BurnRate >= 14.4`.\n- **SEV3:** `UsersAffectedPct > 0` or `BurnRate >= 1`.\n- **SEV4:** otherwise (no user impact yet).",
      ),
      starter: `package main

import "fmt"

type Impact struct {
	UsersAffectedPct float64 // share of active users affected, 0..100
	CoreFlowDown     bool    // login, checkout or another critical flow fails
	DataLoss         bool
	SecurityBreach   bool
	BurnRate         float64 // current 1h error-budget burn rate
}

// Severity classifies an incident using the team's policy:
//
//	SEV1: data loss, a security breach, or a core flow down for >= 10% of users
//	SEV2: a core flow down (any share), >= 5% of users affected, or burn rate >= 14.4
//	SEV3: any users affected, or burn rate >= 1
//	SEV4: no user impact yet
func Severity(im Impact) string {
	// TODO: apply the policy, most severe level first.
	return "SEV4"
}

func main() {
	fmt.Println(
		Severity(Impact{UsersAffectedPct: 30, CoreFlowDown: true}),
		Severity(Impact{UsersAffectedPct: 2, BurnRate: 31}),
		Severity(Impact{BurnRate: 0.5}),
	)
}`,
      solution: `package main

import "fmt"

type Impact struct {
	UsersAffectedPct float64 // share of active users affected, 0..100
	CoreFlowDown     bool    // login, checkout or another critical flow fails
	DataLoss         bool
	SecurityBreach   bool
	BurnRate         float64 // current 1h error-budget burn rate
}

// Severity classifies an incident using the team's policy:
//
//	SEV1: data loss, a security breach, or a core flow down for >= 10% of users
//	SEV2: a core flow down (any share), >= 5% of users affected, or burn rate >= 14.4
//	SEV3: any users affected, or burn rate >= 1
//	SEV4: no user impact yet
func Severity(im Impact) string {
	switch {
	case im.DataLoss || im.SecurityBreach || (im.CoreFlowDown && im.UsersAffectedPct >= 10):
		return "SEV1"
	case im.CoreFlowDown || im.UsersAffectedPct >= 5 || im.BurnRate >= 14.4:
		return "SEV2"
	case im.UsersAffectedPct > 0 || im.BurnRate >= 1:
		return "SEV3"
	}
	return "SEV4"
}

func main() {
	fmt.Println(
		Severity(Impact{UsersAffectedPct: 30, CoreFlowDown: true}),
		Severity(Impact{UsersAffectedPct: 2, BurnRate: 31}),
		Severity(Impact{BurnRate: 0.5}),
	)
}`,
      hints: [
        "A tagless `switch { case ...: }` checks the cases top to bottom: put SEV1 first.",
        "Watch the boundaries: `>= 10`, `>= 5`, `>= 14.4` and `>= 1` include the threshold; `UsersAffectedPct > 0` does not include 0.",
        "Group the SEV1 core-flow rule with parentheses: `im.CoreFlowDown && im.UsersAffectedPct >= 10`.",
      ],
      check: { type: 'test', testCode: `package main

import "testing"

func TestSeverity(t *testing.T) {
	cases := []struct {
		name string
		im   Impact
		want string
	}{
		{"checkout down for 30%", Impact{UsersAffectedPct: 30, CoreFlowDown: true}, "SEV1"},
		{"checkout down for exactly 10%", Impact{UsersAffectedPct: 10, CoreFlowDown: true}, "SEV1"},
		{"checkout down for 3%", Impact{UsersAffectedPct: 3, CoreFlowDown: true}, "SEV2"},
		{"data loss, tiny scope", Impact{UsersAffectedPct: 0.1, DataLoss: true}, "SEV1"},
		{"security breach, no visible impact", Impact{SecurityBreach: true}, "SEV1"},
		{"40% see slow search", Impact{UsersAffectedPct: 40}, "SEV2"},
		{"fast burn, few users", Impact{UsersAffectedPct: 2, BurnRate: 31}, "SEV2"},
		{"burn exactly 14.4", Impact{BurnRate: 14.4}, "SEV2"},
		{"minor degradation", Impact{UsersAffectedPct: 1, BurnRate: 2}, "SEV3"},
		{"slow burn only", Impact{BurnRate: 1}, "SEV3"},
		{"no user impact", Impact{BurnRate: 0.5}, "SEV4"},
		{"nothing at all", Impact{}, "SEV4"},
	}
	for _, c := range cases {
		if got := Severity(c.im); got != c.want {
			t.Errorf("%s: Severity(%+v) = %s, want %s", c.name, c.im, got, c.want)
		}
	}
}` },
      expectedOutputDescription: '`TestSeverity` passes; the program prints `SEV1 SEV2 SEV4`.',
    },
  ],
  summary: [
    'Incidents are about stopping user impact fast; root cause comes later.',
    'Page on symptoms (SLO burn rate) with runbooks attached; keep cause metrics for diagnosis.',
    'Declare severity and roles early: incident commander, operations, communications, scribe.',
    'Mitigate with prepared, reversible levers: rollback, kill switches, failover, load shedding.',
    'A timestamped timeline gives detection, mitigation and resolution times and feeds the postmortem.',
  ],
  furtherReading: [
    { title: 'Google SRE book: Managing Incidents', url: 'https://sre.google/sre-book/managing-incidents/', kind: 'book' },
    { title: 'Google SRE workbook: Incident Response', url: 'https://sre.google/workbook/incident-response/', kind: 'book' },
    { title: 'Google SRE book: Being On-Call', url: 'https://sre.google/sre-book/being-on-call/', kind: 'book' },
    { title: 'PagerDuty Incident Response documentation', url: 'https://response.pagerduty.com/', kind: 'official' },
  ],
  thinking: {
    model:
      'During an incident you are a firefighter, not a detective. The goal is to stop user harm with whichever lever is fastest and reversible (rollback, flag off, failover, shed load), while one person coordinates and someone keeps the timeline; finding the cause is tomorrow\'s job.',
    questions: [
      'What are users experiencing right now, and how many of them?',
      'Who is incident commander, and who handles operations and communications?',
      'What changed recently, and can we undo it?',
      'Which prepared lever stops the harm fastest with the least risk?',
      'Who needs to hear what, and when is the next update due?',
    ],
    approach: [
      'Declare the incident and its severity early, and name a commander.',
      'State the impact in user terms and start a timestamped timeline.',
      'Try the cheapest reversible mitigation first, usually rolling back the latest change.',
      'Preserve evidence (a held-back instance, logs, profiles) while mitigating.',
      'Send updates on a fixed cadence until resolved, then hand over to the postmortem.',
    ],
    rulesOfThumb: [
      'If something was deployed in the last few hours, roll it back before debugging.',
      'Page on symptoms users feel; keep cause metrics for diagnosis.',
      'Declaring an incident that turns out to be small is cheap; declaring one late is expensive.',
      'The commander coordinates and decides, and should not be the person typing commands.',
    ],
    misconceptions: [
      {
        myth: 'Finding the root cause is the fastest way to end an incident.',
        reality: 'Diagnosis can take hours; a rollback or kill switch can end user impact in minutes, and the cause can be found afterwards.',
      },
      {
        myth: 'The most senior engineer should lead and debug at the same time.',
        reality: 'Coordination and hands-on work compete for attention; splitting the roles keeps both effective.',
      },
    ],
    models: ['what-if-it-fails', 'reversible-decisions', 'blast-radius'],
  },
}
