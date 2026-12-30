import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l7d.ts'

export const lesson: Lesson = {
  id: 'l7-postmortems',
  moduleId: 'l7-m29-incident-handling',
  title: 'Blameless postmortems',
  minutes: 12,
  glossary: ['sd-postmortem', 'sd-incident-commander', 'sd-error-budget', 'sd-canary'],
  objectives: [
    'Explain why blameless postmortems produce better fixes than finding someone at fault',
    'Write a postmortem: impact, timeline, contributing factors, what went well, action items',
    'Turn contributing factors into owned, dated, prioritized action items that prevent, detect or mitigate',
    'Track action items to completion and learn across incidents',
  ],
  skills: ['production', 'reliability'],
  intro: md(
    "After an incident is resolved, the most valuable work begins: understanding why it happened and changing the system so it doesn't happen again, or hurts less when it does. The written record of that is the **postmortem** (also called incident review or retrospective).",
    "**Blameless** means the postmortem assumes everyone acted reasonably given what they knew and the tools they had. That is not about being nice. If people expect blame, they hide information, and you lose the details you need. And \"the engineer made a mistake\" is never a useful conclusion: people will always make mistakes, so the question is why the system let a mistake reach users, and what would catch it next time.",
  ),
  analogy: md(
    "Aviation investigators don't stop at \"pilot error\". They ask why the cockpit layout made the wrong switch easy to hit, why the checklist didn't catch it, and why training didn't cover it. Air travel became extremely safe because each accident produced changes to the system, not just a reprimand.",
  ),
  internals: md(
    "### What goes in a postmortem",
    "1. **Summary and impact:** what users experienced, how many, for how long, in numbers (\"12% of checkouts failed for 19 minutes; about 2,300 orders\"), and how much error budget it used.\n2. **Timeline:** timestamped facts from detection to resolution, built from alerts, chat, deploy logs (the timeline from the incident).\n3. **Contributing factors:** usually several. The trigger (a deploy), the latent bug (a nil map), the gaps that let it through (no test, canary didn't measure checkouts), and the things that made it worse or longer (alert went to the wrong team).\n4. **What went well, and where we got lucky:** keep doing the former; the latter are future incidents.\n5. **Action items:** each with an owner, a due date, a priority and a type.",
    "### Contributing factors, not a single root cause",
    "Complex systems rarely fail for one reason. \"Root cause: nil map\" invites one fix to one line. Asking repeatedly *why* (\"why did the nil map reach production? why didn't the canary catch it? why did detection take 7 minutes?\") produces a set of factors and therefore a set of defenses at different layers. Some teams use \"5 whys\"; the point is to keep asking until you reach things you can change in the system.",
    "### Action items that work",
    "Classify each item by what it does:",
    "- **Prevent:** this class of bug can't happen (a constructor that initializes maps, a type that makes the invalid state unrepresentable, a test).\n- **Detect:** we'd notice faster (canary metric for checkout success, a better alert).\n- **Mitigate:** impact would be smaller or shorter (a kill switch, faster rollback, load shedding).\n- **Process:** runbooks, on-call training, review checklists.",
    "\"Be more careful\" and \"improve monitoring\" are not action items: nobody can tell when they are done. Good items are specific, owned, dated and tracked in the normal issue tracker, with incident-derived work given real priority. A postmortem whose action items never get done is just a story.",
    fence(`# Postmortem: Checkout failures for discount codes (2026-03-14)
Severity: SEV2   Status: action items in progress   Author: sam
Impact: 12% of checkouts (those with discount codes) failed with HTTP 500
        for 19 minutes (14:02-14:21 UTC); ~2,300 orders; about 5% of
        the monthly checkout error budget (99.9% SLO).
Trigger: orders v1.42 rollout reached 100% at 14:02.
Contributing factors:
  - DiscountRules zero value had a nil map; v1.42 wrote to it on a new path.
  - No test covered discount codes without per-region rules.
  - Canary analysis compared only HTTP error rate across all endpoints;
    discount checkouts were <1% of canary traffic, so the signal was diluted.
What went well: burn-rate page in 7 min; rollback took 6 min.
Where we got lucky: the bug did not corrupt orders, it only failed them.
Action items: (tracked as ORD-812 ... ORD-816)`, 'text'),
  ),
  deepDive: md(
    "### Running the review meeting",
    "Share the draft first. In the meeting, walk the timeline, ask \"what did you know at that point, and what made that seem like the right action?\", and listen for surprises: places where the system behaved differently from how people believed it worked. Those mismatches between mental models and reality are where the best action items come from.",
    "### Language matters",
    "Write \"the deploy reached 100% while the canary analysis had no checkout metric\", not \"Alex pushed a broken build\". Counterfactuals (\"if only they had...\") describe a world that did not exist; describe what happened and why it made sense at the time. Names can appear in the timeline for clarity, but never as the explanation.",
    "### Learning across incidents",
    "Tag postmortems (component, trigger type, detection method) and review them periodically. Patterns, such as most incidents starting with config changes or detection always coming from customer reports, justify larger investments than any single postmortem could. Share postmortems widely; other teams learn from your incidents for free.",
    "### When to write one",
    "Have clear criteria: every SEV1/SEV2, any incident using more than a set share of the error budget (say 20%), any data loss, any on-call intervention a human had to improvise. Near misses deserve one too: they are incidents that got lucky.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"slices"
	"time"
)

type ActionItem struct {
	Title string
	Owner string
	Kind  string // prevent, detect, mitigate or process
	Due   time.Time
	Done  bool
}

func date(s string) time.Time {
	t, err := time.Parse(time.DateOnly, s)
	if err != nil {
		panic(err)
	}
	return t
}

func main() {
	// Action items from the checkout incident postmortem.
	items := []ActionItem{
		{"Add a test for discounts with a nil rules map", "dana", "prevent", date("2026-03-20"), true},
		{"Canary analysis: add checkout success rate as a metric", "lee", "detect", date("2026-04-10"), false},
		{"Per-rule kill switch for discount evaluation", "sam", "mitigate", date("2026-03-27"), false},
		{"NewDiscountRules constructor that always initializes maps", "dana", "prevent", date("2026-05-01"), false},
		{"Runbook: link discount flag from checkout alert", "lee", "process", date("2026-03-18"), true},
	}
	today := date("2026-04-02")

	slices.SortFunc(items, func(a, b ActionItem) int { return a.Due.Compare(b.Due) })
	open, overdue := 0, 0
	for _, it := range items {
		status := "open"
		switch {
		case it.Done:
			status = "done"
		case it.Due.Before(today):
			status = "OVERDUE"
			overdue++
			open++
		default:
			open++
		}
		fmt.Printf("%s  %-8s %-8s %-5s %s\\n", it.Due.Format(time.DateOnly), status, it.Kind, it.Owner, it.Title)
	}
	fmt.Printf("\\n%d of %d action items open, %d overdue\\n", open, len(items), overdue)
}`,
    expectedOutput: `2026-03-18  done     process  lee   Runbook: link discount flag from checkout alert
2026-03-20  done     prevent  dana  Add a test for discounts with a nil rules map
2026-03-27  OVERDUE  mitigate sam   Per-rule kill switch for discount evaluation
2026-04-10  open     detect   lee   Canary analysis: add checkout success rate as a metric
2026-05-01  open     prevent  dana  NewDiscountRules constructor that always initializes maps

3 of 5 action items open, 1 overdue`,
  },
  walkthrough: [
    { lines: [9, 15], text: "An action item carries exactly what makes it trackable: a specific title, an owner, a kind (prevent, detect, mitigate, process) and a due date." },
    { lines: [17, 23], text: "`time.Parse` with the `time.DateOnly` layout (`\"2006-01-02\"`, Go 1.20+) parses calendar dates; panicking on a bad literal is acceptable for fixed data in `main`." },
    { lines: [25, 33], text: "Five items from the checkout incident cover several layers: two prevent the bug class, one detects it in canaries, one mitigates via a kill switch, one improves the runbook." },
    { lines: [36, 51], text: "Sort by due date and classify each item. The kill switch was due on 27 March and is still open on 2 April: overdue. This is the report to review weekly until everything is done." },
    { lines: [52, 52], text: "The summary line is the metric worth watching across all postmortems: open and overdue action items. A growing overdue count means incidents are being written up but not learned from." },
  ],
  mistakes: [
    {
      title: 'Stopping at "human error"',
      wrong: `Root cause: engineer deployed a bug.
Action item: engineers must be more careful when deploying.`,
      right: `Contributing factors: no test for empty rules; canary analysis
diluted the failing endpoint; zero value of DiscountRules unusable.
Action items: constructor initializes maps (prevent, dana, 05-01);
per-endpoint canary metrics for checkout (detect, lee, 04-10).`,
      explanation: "\"Human error\" is where an investigation should start, not end. People will keep making mistakes; the system should make them hard to make, quick to detect and cheap to undo. \"Be more careful\" can't be verified, owned or completed.",
    },
    {
      title: 'Action items without owners or dates',
      wrong: `Action items:
- Improve monitoring
- Look into canary config
- Add more tests`,
      right: `- [detect] Add checkout success rate to canary analysis. Owner: lee. Due: 2026-04-10. ORD-813
- [prevent] Test discounts with no per-region rules. Owner: dana. Due: 2026-03-20. ORD-812`,
      explanation: "Vague, unowned items never get done, and the same incident happens again. Every item needs a concrete definition of done, a single owner, a due date, and a ticket in the team's normal tracker.",
    },
    {
      title: 'Writing the postmortem weeks later',
      explanation: "Memories fade and chat history scrolls away. Draft the timeline within a day or two while it is fresh, hold the review within about a week, and link the document from the incident channel.",
    },
  ],
  bestPractices: [
    "Assume good intent and ask why the system allowed the failure; never stop at \"human error\".",
    "Quantify impact and error budget used; build the timeline from recorded facts.",
    "List several contributing factors and fix at several layers: prevent, detect, mitigate, process.",
    "Make every action item specific, owned, dated, tracked, and prioritized like product work.",
    "Share postmortems widely and review them periodically for patterns.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'Which is the best action item from a postmortem about a bad config value that took down a service?',
      options: [
        'Engineers should double-check config changes',
        'Validate config at load time and reject the deploy if invalid; owner: priya; due: 2026-05-15',
        'Be more careful on Fridays',
        'Improve config management',
      ],
      answer: 1,
      explanation: "It changes the system (bad config can't be deployed), is specific enough to know when it's done, and has an owner and a date. The others depend on people never making mistakes, or can't be completed.",
    },
    {
      kind: 'mcq',
      prompt: 'Why are blameless postmortems more effective at preventing repeat incidents?',
      options: [
        'Because nobody is ever responsible for anything',
        'People share what they actually saw and did, and the analysis targets system weaknesses that will cause the next failure regardless of who is on call',
        'Because they are shorter to write',
        'Because they don\'t need action items',
      ],
      answer: 1,
      explanation: "Fear of blame hides information. Blamelessness keeps accountability for fixing the system while making honest, detailed accounts possible.",
    },
    {
      kind: 'predict',
      prompt: 'Overdue action items. What does this print?',
      code: `package main

import (
	"fmt"
	"time"
)

func main() {
	today, _ := time.Parse(time.DateOnly, "2026-04-02")
	dues := []string{"2026-03-27", "2026-04-02", "2026-04-10"}
	done := []bool{false, false, true}
	overdue := 0
	for i, d := range dues {
		due, _ := time.Parse(time.DateOnly, d)
		if !done[i] && due.Before(today) {
			overdue++
		}
	}
	fmt.Println(overdue)
}`,
      answer: '1',
      explanation: "Only the 27 March item is open and strictly before today. The item due today is not overdue (`Before` is strict), and the third one is done.",
    },
  ],
  exercises: [
    {
      id: 'l7-postmortems-ex1',
      title: 'Review a postmortem draft automatically',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement `Validate(pm Postmortem) []string` to catch the most common postmortem problems. Return problems in exactly this order (the doc comment has the exact messages):",
        "1. `missing impact` if `Impact` is empty or only whitespace.\n2. `no contributing factors` if the list is empty.\n3. For each contributing factor containing \"human error\" in any letter case: `factor \"<factor>\": blames people; ask why the system allowed it`.\n4. `no action items` if there are none.\n5. For each action item, in order, each that applies: `action \"<title>\": no owner`, `action \"<title>\": no due date` (zero `time.Time`), `action \"<title>\": unknown kind \"<kind>\"` (valid kinds: prevent, detect, mitigate, process).",
      ),
      starter: `package main

import (
	"fmt"
	"time"
)

type ActionItem struct {
	Title string
	Owner string
	Kind  string // prevent, detect, mitigate or process
	Due   time.Time
}

type Postmortem struct {
	Title        string
	Impact       string
	Contributing []string // contributing factors
	Actions      []ActionItem
}

// Validate returns the review problems in a postmortem draft, in this order:
//   - "missing impact" if Impact is empty
//   - "no contributing factors" if there are none
//   - for each factor that mentions "human error" (any case):
//     \`factor "<factor>": blames people; ask why the system allowed it\`
//   - "no action items" if there are none
//   - for each action item, in order, each that applies:
//     \`action "<title>": no owner\`, \`action "<title>": no due date\`,
//     \`action "<title>": unknown kind "<kind>"\`
func Validate(pm Postmortem) []string {
	var problems []string
	// TODO: check impact, contributing factors, then each action item.
	return problems
}

func main() {
	pm := Postmortem{
		Title:        "Checkout failures for discount codes",
		Contributing: []string{"Human error: engineer deployed on a Friday"},
		Actions:      []ActionItem{{Title: "Be more careful", Kind: "hope"}},
	}
	for _, p := range Validate(pm) {
		fmt.Println(p)
	}
}`,
      solution: `package main

import (
	"fmt"
	"strings"
	"time"
)

type ActionItem struct {
	Title string
	Owner string
	Kind  string // prevent, detect, mitigate or process
	Due   time.Time
}

type Postmortem struct {
	Title        string
	Impact       string
	Contributing []string // contributing factors
	Actions      []ActionItem
}

// Validate returns the review problems in a postmortem draft, in this order:
//   - "missing impact" if Impact is empty
//   - "no contributing factors" if there are none
//   - for each factor that mentions "human error" (any case):
//     \`factor "<factor>": blames people; ask why the system allowed it\`
//   - "no action items" if there are none
//   - for each action item, in order, each that applies:
//     \`action "<title>": no owner\`, \`action "<title>": no due date\`,
//     \`action "<title>": unknown kind "<kind>"\`
func Validate(pm Postmortem) []string {
	var problems []string
	if strings.TrimSpace(pm.Impact) == "" {
		problems = append(problems, "missing impact")
	}
	if len(pm.Contributing) == 0 {
		problems = append(problems, "no contributing factors")
	}
	for _, f := range pm.Contributing {
		if strings.Contains(strings.ToLower(f), "human error") {
			problems = append(problems, fmt.Sprintf("factor %q: blames people; ask why the system allowed it", f))
		}
	}
	if len(pm.Actions) == 0 {
		problems = append(problems, "no action items")
	}
	for _, a := range pm.Actions {
		if a.Owner == "" {
			problems = append(problems, fmt.Sprintf("action %q: no owner", a.Title))
		}
		if a.Due.IsZero() {
			problems = append(problems, fmt.Sprintf("action %q: no due date", a.Title))
		}
		switch a.Kind {
		case "prevent", "detect", "mitigate", "process":
		default:
			problems = append(problems, fmt.Sprintf("action %q: unknown kind %q", a.Title, a.Kind))
		}
	}
	return problems
}

func main() {
	pm := Postmortem{
		Title:        "Checkout failures for discount codes",
		Contributing: []string{"Human error: engineer deployed on a Friday"},
		Actions:      []ActionItem{{Title: "Be more careful", Kind: "hope"}},
	}
	for _, p := range Validate(pm) {
		fmt.Println(p)
	}
}`,
      hints: [
        "`strings.TrimSpace(pm.Impact) == \"\"` handles whitespace-only impact; `strings.Contains(strings.ToLower(f), \"human error\")` handles any case.",
        "`fmt.Sprintf(\"action %q: no owner\", a.Title)` produces the quotes for you; `%q` on the kind does the same.",
        "`a.Due.IsZero()` detects a missing date. A `switch a.Kind` with an empty case for the four valid kinds and a `default` is a tidy way to flag unknown kinds.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"slices"
	"testing"
	"time"
)

func TestValidateGood(t *testing.T) {
	pm := Postmortem{
		Title:        "Checkout failures for discount codes",
		Impact:       "12% of checkouts failed for 19 minutes",
		Contributing: []string{"nil map in discount rules", "canary analysis had no checkout metric"},
		Actions: []ActionItem{
			{"Initialize maps in NewDiscountRules", "dana", "prevent", time.Date(2026, 3, 20, 0, 0, 0, 0, time.UTC)},
			{"Add checkout success to canary analysis", "lee", "detect", time.Date(2026, 4, 10, 0, 0, 0, 0, time.UTC)},
		},
	}
	if got := Validate(pm); len(got) != 0 {
		t.Fatalf("a complete postmortem should have no problems, got %q", got)
	}
}

func TestValidateBad(t *testing.T) {
	pm := Postmortem{
		Title:        "Checkout failures for discount codes",
		Impact:       "  ",
		Contributing: []string{"Human Error: engineer deployed on a Friday", "no test for empty rules"},
		Actions: []ActionItem{
			{Title: "Be more careful", Kind: "hope"},
			{Title: "Add test", Owner: "dana", Kind: "prevent", Due: time.Date(2026, 3, 20, 0, 0, 0, 0, time.UTC)},
		},
	}
	want := []string{
		"missing impact",
		\`factor "Human Error: engineer deployed on a Friday": blames people; ask why the system allowed it\`,
		\`action "Be more careful": no owner\`,
		\`action "Be more careful": no due date\`,
		\`action "Be more careful": unknown kind "hope"\`,
	}
	if got := Validate(pm); !slices.Equal(got, want) {
		t.Fatalf("Validate =\\n%q\\nwant\\n%q", got, want)
	}
}

func TestValidateEmpty(t *testing.T) {
	want := []string{"missing impact", "no contributing factors", "no action items"}
	if got := Validate(Postmortem{Title: "x"}); !slices.Equal(got, want) {
		t.Fatalf("Validate(empty) = %q, want %q", got, want)
	}
}` },
      expectedOutputDescription: 'All three `TestValidate*` tests pass; the program prints five problems for the sample draft.',
    },
  ],
  summary: [
    'Postmortems turn incidents into system changes; blamelessness keeps the facts honest.',
    'Include quantified impact, a factual timeline, several contributing factors, what went well and where you got lucky.',
    '"Human error" is a starting point: ask why the system allowed the mistake to reach users.',
    'Action items must be specific, owned, dated, tracked, and spread across prevent, detect, mitigate and process.',
    'Track open and overdue items, and review postmortems together for recurring patterns.',
  ],
  furtherReading: [
    { title: 'Google SRE book: Postmortem Culture: Learning from Failure', url: 'https://sre.google/sre-book/postmortem-culture/', kind: 'book' },
    { title: 'Google SRE book: Example postmortem', url: 'https://sre.google/sre-book/example-postmortem/', kind: 'book' },
    { title: 'Google SRE workbook: Postmortem Culture', url: 'https://sre.google/workbook/postmortem-culture/', kind: 'book' },
    { title: 'PagerDuty Postmortem Documentation', url: 'https://postmortems.pagerduty.com/', kind: 'official' },
  ],
  thinking: {
    model:
      'An incident is the system showing you a path from an ordinary human action to user harm. The postmortem maps that path and adds guard rails along it; blaming the person who walked it only teaches the next person to hide where they stepped.',
    questions: [
      'What exactly happened to users, in numbers: who, how many, for how long?',
      'What did people know and see at each decision point, and why did their actions make sense at the time?',
      'Which factors had to line up for this to happen, and which can we remove cheaply?',
      'How was it detected, and what would have detected it sooner?',
      'Where did we get lucky?',
      'Has this pattern shown up in earlier incidents?',
    ],
    approach: [
      'Build the factual timeline from logs, chat and alerts within a few days.',
      'Quantify the impact and the time to detect, mitigate and resolve.',
      'Ask "why was this possible?" repeatedly until you have several contributing factors.',
      'Write action items that prevent, detect or mitigate, each with an owner, a date and a ticket.',
      'Review together, publish, and track the items until they are closed.',
    ],
    rulesOfThumb: [
      'If the conclusion is "be more careful", the analysis is not finished.',
      'Prefer action items that change the system (a guard, an alert, a safer default) over ones that ask people to behave differently.',
      'Write it within about a week, while memories and logs are fresh.',
    ],
    misconceptions: [
      {
        myth: 'Blameless means nobody is accountable.',
        reality: 'People are accountable for honest reporting and for following through; blameless means not punishing reasonable actions, so the facts come out.',
      },
      {
        myth: 'Every incident has one root cause.',
        reality: 'Incidents in complex systems usually need several factors at once; fixing only one leaves the rest ready for next time.',
      },
    ],
    models: ['what-if-it-fails', 'short-feedback-loops'],
  },
}
