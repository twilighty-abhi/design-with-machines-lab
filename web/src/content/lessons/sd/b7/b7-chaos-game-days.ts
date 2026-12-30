import type { Lesson } from '../../../../types/content.ts'
import { md } from '../b6/md.ts'

const exampleCode = `package main

import (
	"fmt"
	"time"
)

type Kind string

const (
	Injected  Kind = "injected"  // facilitator starts the scenario
	Alerted   Kind = "alerted"   // first page or alert fires
	Acked     Kind = "acked"     // a responder acknowledges and starts working
	Mitigated Kind = "mitigated" // user impact stops (steady state restored)
	Note      Kind = "note"      // scribe's observation
)

type Event struct {
	At   time.Time
	Kind Kind
	Text string
}

// first returns the earliest event of a kind.
func first(log []Event, k Kind) (time.Time, bool) {
	var t time.Time
	found := false
	for _, e := range log {
		if e.Kind == k && (!found || e.At.Before(t)) {
			t, found = e.At, true
		}
	}
	return t, found
}

func main() {
	start := time.Date(2026, 3, 10, 14, 0, 0, 0, time.UTC)
	at := func(m, s int) time.Time { return start.Add(time.Duration(m)*time.Minute + time.Duration(s)*time.Second) }

	// Scribe's log from a game day: "the primary database of orders fails".
	log := []Event{
		{at(0, 0), Injected, "facilitator stops the orders primary (production-like environment)"},
		{at(4, 30), Alerted, "page: checkout error rate SLO burn"},
		{at(6, 10), Acked, "on-call acknowledges, opens incident channel"},
		{at(9, 0), Note, "runbook link in the alert points to a deleted wiki page"},
		{at(14, 45), Note, "failover command needed a credential only the DB team has"},
		{at(21, 20), Mitigated, "replica promoted, error rate back to normal"},
	}

	targets := map[string]time.Duration{"detect": 5 * time.Minute, "acknowledge": 5 * time.Minute, "mitigate": 15 * time.Minute}
	injected, _ := first(log, Injected)
	for _, m := range []struct {
		name     string
		from, to Kind
	}{{"detect", Injected, Alerted}, {"acknowledge", Alerted, Acked}, {"mitigate", Injected, Mitigated}} {
		from, okFrom := first(log, m.from)
		to, okTo := first(log, m.to)
		if !okFrom || !okTo {
			missing := m.to
			if !okFrom {
				missing = m.from
			}
			fmt.Printf("%-12s no %s event (finding!)\\n", m.name, missing)
			continue
		}
		d := to.Sub(from)
		verdict := "ok"
		if d > targets[m.name] {
			verdict = "MISSED target " + targets[m.name].String()
		}
		fmt.Printf("%-12s %8v  %s\\n", m.name, d, verdict)
	}

	fmt.Println("follow-ups:")
	for _, e := range log {
		if e.Kind == Note {
			fmt.Printf("- [%s] %s\\n", e.At.Sub(injected), e.Text)
		}
	}
}`

const measureStarter = `package main

import (
	"errors"
	"fmt"
	"time"
)

type Kind string

const (
	Injected  Kind = "injected"
	Alerted   Kind = "alerted"
	Acked     Kind = "acked"
	Mitigated Kind = "mitigated"
	Note      Kind = "note"
)

type Event struct {
	At   time.Time
	Kind Kind
}

type Report struct {
	Detect   time.Duration // first Alerted - first Injected
	Ack      time.Duration // first Acked - first Alerted
	Mitigate time.Duration // first Mitigated - first Injected
	Missing  []Kind        // absent stages, in the order Alerted, Acked, Mitigated
}

var ErrNoInjection = errors.New("no injected event")

// Measure computes the game-day timings. Events may be in any order; use the
// earliest event of each kind. A duration whose events are missing stays 0
// (Ack also stays 0 when Alerted is missing). Return ErrNoInjection when there
// is no Injected event.
func Measure(log []Event) (Report, error) {
	// TODO: find the earliest event of each kind, then compute the report.
	return Report{}, nil
}

func main() {
	t0 := time.Date(2026, 3, 10, 14, 0, 0, 0, time.UTC)
	r, err := Measure([]Event{
		{t0.Add(21 * time.Minute), Mitigated},
		{t0, Injected},
		{t0.Add(4 * time.Minute), Alerted},
		{t0.Add(6 * time.Minute), Acked},
	})
	fmt.Println(r.Detect, r.Ack, r.Mitigate, r.Missing, err)
}
`

const measureSolution = `package main

import (
	"errors"
	"fmt"
	"time"
)

type Kind string

const (
	Injected  Kind = "injected"
	Alerted   Kind = "alerted"
	Acked     Kind = "acked"
	Mitigated Kind = "mitigated"
	Note      Kind = "note"
)

type Event struct {
	At   time.Time
	Kind Kind
}

type Report struct {
	Detect   time.Duration // first Alerted - first Injected
	Ack      time.Duration // first Acked - first Alerted
	Mitigate time.Duration // first Mitigated - first Injected
	Missing  []Kind        // absent stages, in the order Alerted, Acked, Mitigated
}

var ErrNoInjection = errors.New("no injected event")

// Measure computes the game-day timings. Events may be in any order; use the
// earliest event of each kind. A duration whose events are missing stays 0
// (Ack also stays 0 when Alerted is missing). Return ErrNoInjection when there
// is no Injected event.
func Measure(log []Event) (Report, error) {
	first := map[Kind]time.Time{}
	for _, e := range log {
		if t, ok := first[e.Kind]; !ok || e.At.Before(t) {
			first[e.Kind] = e.At
		}
	}
	inj, ok := first[Injected]
	if !ok {
		return Report{}, ErrNoInjection
	}
	var r Report
	for _, k := range []Kind{Alerted, Acked, Mitigated} {
		if _, ok := first[k]; !ok {
			r.Missing = append(r.Missing, k)
		}
	}
	if t, ok := first[Alerted]; ok {
		r.Detect = t.Sub(inj)
		if a, ok := first[Acked]; ok {
			r.Ack = a.Sub(t)
		}
	}
	if t, ok := first[Mitigated]; ok {
		r.Mitigate = t.Sub(inj)
	}
	return r, nil
}

func main() {
	t0 := time.Date(2026, 3, 10, 14, 0, 0, 0, time.UTC)
	r, err := Measure([]Event{
		{t0.Add(21 * time.Minute), Mitigated},
		{t0, Injected},
		{t0.Add(4 * time.Minute), Alerted},
		{t0.Add(6 * time.Minute), Acked},
	})
	fmt.Println(r.Detect, r.Ack, r.Mitigate, r.Missing, err)
}
`

const measureTest = `package main

import (
	"errors"
	"slices"
	"testing"
	"time"
)

var t0 = time.Date(2026, 3, 10, 14, 0, 0, 0, time.UTC)

func at(m int) time.Time { return t0.Add(time.Duration(m) * time.Minute) }

func TestFullTimelineOutOfOrder(t *testing.T) {
	r, err := Measure([]Event{
		{at(20), Mitigated},
		{at(5), Alerted},
		{at(0), Injected},
		{at(3), Alerted}, // earliest alert wins
		{at(7), Acked},
		{at(12), Note},
	})
	if err != nil {
		t.Fatal(err)
	}
	if r.Detect != 3*time.Minute || r.Ack != 4*time.Minute || r.Mitigate != 20*time.Minute {
		t.Fatalf("got detect=%v ack=%v mitigate=%v, want 3m0s 4m0s 20m0s", r.Detect, r.Ack, r.Mitigate)
	}
	if len(r.Missing) != 0 {
		t.Fatalf("Missing = %v, want none", r.Missing)
	}
}

func TestNoAlertIsAFinding(t *testing.T) {
	r, err := Measure([]Event{{at(0), Injected}, {at(9), Acked}, {at(30), Mitigated}})
	if err != nil {
		t.Fatal(err)
	}
	if !slices.Equal(r.Missing, []Kind{Alerted}) {
		t.Fatalf("Missing = %v, want [alerted]", r.Missing)
	}
	if r.Detect != 0 || r.Ack != 0 || r.Mitigate != 30*time.Minute {
		t.Fatalf("got detect=%v ack=%v mitigate=%v, want 0s 0s 30m0s", r.Detect, r.Ack, r.Mitigate)
	}
}

func TestNeverMitigated(t *testing.T) {
	r, _ := Measure([]Event{{at(0), Injected}})
	if !slices.Equal(r.Missing, []Kind{Alerted, Acked, Mitigated}) {
		t.Fatalf("Missing = %v, want [alerted acked mitigated]", r.Missing)
	}
}

func TestNoInjection(t *testing.T) {
	if _, err := Measure([]Event{{at(1), Alerted}}); !errors.Is(err, ErrNoInjection) {
		t.Fatalf("err = %v, want ErrNoInjection", err)
	}
}
`

export const lesson: Lesson = {
  id: 'b7-chaos-game-days',
  moduleId: 'b7-m4-chaos',
  title: 'Game days',
  minutes: 10,
  glossary: ['sd-game-day', 'sd-chaos-engineering', 'sd-steady-state', 'sd-abort-condition'],
  objectives: [
    'Explain what a game day tests that an automated chaos experiment does not: people, runbooks, access and communication',
    'Plan a game day: scenario, roles, scope, abort plan and what to measure',
    'Measure time to detect, acknowledge and mitigate from a scribe\'s timeline, and turn observations into follow-ups',
  ],
  skills: ['reliability'],
  intro: md(
    "A chaos experiment asks whether the **software** survives a fault. A **game day** asks whether the **whole socio-technical system** does: does the alert fire, does it reach the right person, does the runbook still describe reality, does the on-call engineer have the access the fix needs, does anyone tell customers? Those questions only get answered with people in the loop.",
    "AWS's Well-Architected reliability guidance describes game days as simulating events in production-like environments so teams \"perform the same actions the team would perform as if the event actually occurred\", run regularly so the response becomes habit. Google runs company-wide Disaster Recovery Testing (DiRT), creating controlled emergencies that teams respond to as if they were real, and smaller tabletop exercises called Wheel of Misfortune (SRE Workbook, \"Incident Response\").",
  ),
  analogy: md(
    "A flight-simulator session for pilots. The aircraft (your system) is only part of what is tested: the crew's checklists, their communication and their decisions under time pressure are the point. An instructor chooses the failure, watches, can stop the session at any time, and the debrief afterwards is where most of the learning happens.",
  ),
  visual: {
    spec: { kind: 'dist', props: { experiment: 'leader-follower' } },
    caption: md(
      "Simulation (model). A typical game-day scenario: \"the database leader fails\". Before touching it, ask the team: what alert fires first? Who gets paged? Which command promotes a follower, and who is allowed to run it? Then kill the leader and compare what happens with the answers.",
    ),
  },
  internals: md(
    "### Kinds of game day",
    "- **Tabletop (Wheel of Misfortune)**: a facilitator describes a past or invented incident step by step; a responder talks through what they would check and do; the facilitator reveals what they would see. No system is touched. Cheap, safe, great for onboarding and for testing runbooks and judgment.\n- **Live, in a production-like environment**: a real fault is injected (stop a database, block a dependency, fill a disk) and responders work it with real tools. Tests alerts, dashboards, access and automation.\n- **Live, in production**: the most realistic and the riskiest; only with mature abort plans, after the first two have gone well.",
    "### Roles",
    "- **Facilitator** (game master): designs the scenario, injects the fault, keeps time and can call **stop** at any moment.\n- **Responders**: the people who would really be on call, working as they would in a real incident (same tools, same channels, same runbooks). Not the person who designed the scenario.\n- **Scribe / observers**: record a timestamped timeline and every surprise (\"the runbook link is dead\", \"needed a credential\").\n- **Stakeholders** told in advance: other on-call teams, support, anyone who might see the effects.",
    "### Planning checklist",
    "1. **Objective**: what you want to learn (\"can the orders team fail over the database within 15 minutes using only the runbook?\").\n2. **Scenario** grounded in your risks: past incidents, single points of failure, recent architecture changes.\n3. **Scope and safety**: environment, blast radius, abort criteria, the rollback (how to undo the fault), and a code word that ends the exercise if a real incident starts.\n4. **Measurements**: time to detect (fault → alert), time to acknowledge (alert → a human starts), time to mitigate (fault → user impact stops), plus every manual step and surprise.\n5. **Debrief**: same day, blameless, producing follow-up actions with owners, tracked exactly like postmortem actions.",
  ),
  tradeoffs: md(
    "### Tabletop vs live",
    "Tabletops are nearly free and risk nothing, but they test what people **believe** the system does: a responder will happily \"run the failover script\" that, in reality, was deleted last quarter. Live exercises find those gaps and cost preparation time, a production-like environment and some risk. Most teams alternate: frequent tabletops, periodic live game days.",
    "### Announced vs unannounced",
    "Announced game days let people prepare and focus on learning; they under-test detection (everyone is watching). Unannounced exercises test detection and paging honestly, and need stronger safeguards and leadership support, because responders will treat them as real incidents (which is the point).",
    "### Game day vs automated chaos",
    "Automated experiments run continuously and check the software's response to known faults. Game days are occasional, expensive in people's time, and test the parts automation cannot: judgment, communication, access, runbooks and the handoffs between teams.",
  ),
  example: {
    runnable: true,
    code: exampleCode,
    expectedOutput: `detect          4m30s  ok
acknowledge     1m40s  ok
mitigate       21m20s  MISSED target 15m0s
follow-ups:
- [9m0s] runbook link in the alert points to a deleted wiki page
- [14m45s] failover command needed a credential only the DB team has`,
  },
  walkthrough: [
    { lines: [8, 22], text: "The scribe's timeline is a list of typed, timestamped events: the fault injection, the first alert, the first human acknowledgement, the moment user impact stopped, and free-text notes about surprises." },
    { lines: [24, 34], text: "`first` returns the earliest event of a kind, so a second alert or a later acknowledgement does not distort the timings." },
    { lines: [36, 48], text: "A deterministic log from a game day where the orders database primary is stopped. Times are offsets from a fixed start, not `time.Now()`." },
    { lines: [50, 72], text: "Detection and mitigation are measured from the injection, acknowledgement from the first alert (the usual definition of time to acknowledge), and each is compared against the team's target. A stage that never happened (no alert at all) is itself the most important finding." },
    { lines: [74, 79], text: "The scribe's notes become the follow-up list. Here the alert's runbook link was dead and the failover needed a credential the on-call engineer did not have: both explain the missed mitigation target and both are cheap to fix now, expensive to discover at 3 a.m." },
  ],
  failureExperiment: {
    spec: { kind: 'dist', props: { experiment: 'backpressure' } },
    instructions: md(
      "**Run a two-person tabletop with the simulation:** one person is the facilitator, one the responder.",
      "1. Facilitator (privately): plan to slow the consumer to a crawl. Responder: before anything happens, write down which signal you expect to notice first and what your first action will be.\n2. Facilitator slows the consumer and narrates only what the responder's dashboards would show (queue depth, producer latency), not the cause. Scribe notes the time of each step.\n3. Responder diagnoses and mitigates in the simulation. Debrief: was the expected first signal the one that appeared? Which step would have needed access, a runbook or another team in real life?",
      "**In the Go example (real execution):**",
      "1. Delete the `Alerted` event (line 43). Detection and acknowledgement now print `no alerted event (finding!)`: the scenario went undetected by monitoring, which outranks every other finding.\n2. Change the mitigation time on line 47 to `at(12, 0)`. All three timings now meet their targets; the follow-up notes still matter, because the next responder may not be as lucky.",
    ),
  },
  production: md(
    "- **Schedule them** (for example quarterly per team) and after major architecture changes; a new failover path that has never been exercised is untested.\n- **Use real tools and channels**: the paging system, the incident channel, the status-page workflow. Prefix messages so nobody mistakes the exercise for a real incident, and agree on a phrase that means \"this is now real, stop the exercise\".\n- **Rotate responders**: the expert who built the system is the worst choice of responder; the newest on-call engineer learns the most and exposes the most gaps.\n- **Track follow-ups like postmortem actions**, with owners and dates; re-run the scenario after they are done to confirm the fix.\n- **Measure trends**, not single runs: time to detect, acknowledge and mitigate across exercises shows whether readiness improves.",
  ),
  mistakes: [
    {
      title: 'The system designer plays the responder',
      explanation: "The person who wrote the failover script knows the undocumented steps, has every credential and does not need the runbook, so the exercise proves nothing about the 3 a.m. on-call engineer. Responders should be the people who would really be paged.",
    },
    {
      title: 'No abort plan or rollback',
      explanation: "A game day that cannot be stopped is just an outage you scheduled. Decide in advance how to undo the injected fault, who can call stop, and what happens if a real incident starts in the middle.",
    },
    {
      title: 'Findings without owners',
      explanation: "\"The runbook link was dead\" written in a document nobody reads changes nothing. Every observation becomes a ticket with an owner and a date, reviewed like postmortem action items, and the scenario is re-run once they are done.",
    },
    {
      title: 'Blaming people for slow responses',
      explanation: "If responders fear being judged, they will avoid exercises or perform for the audience. Game days follow the same blameless norms as postmortems: a slow response points at missing alerts, documentation, access or training.",
    },
  ],
  bestPractices: [
    "State one learning objective per game day and design the scenario around a real risk.",
    "Assign facilitator, responders and scribe explicitly; responders are the real on-call people.",
    "Use production tools and communication channels, clearly labeled as an exercise, with a stop phrase.",
    "Record a timestamped timeline; measure time to detect, acknowledge and mitigate against targets.",
    "Debrief the same day, blamelessly, and track every follow-up to completion; re-run the scenario to verify.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: "Which problem is a game day **much more likely** to find than an automated chaos experiment?",
      options: [
        'The fallback returns an error under 10% injected failures',
        'The failover requires a credential that the on-call engineer does not have',
        'A circuit breaker opens too slowly',
        'p99 latency rises when a dependency is slow',
      ],
      answer: 1,
      explanation: "Automated experiments test the software's reaction. Access, runbooks, paging and communication only get tested when a human has to perform the response, which is what a game day exercises.",
    },
    {
      kind: 'predict',
      prompt: "A scribe recorded these events. What does the program print?",
      code: `package main

import (
	"fmt"
	"time"
)

func main() {
	start := time.Date(2026, 5, 1, 9, 0, 0, 0, time.UTC)
	alert := start.Add(7*time.Minute + 30*time.Second)
	mitigated := start.Add(18 * time.Minute)
	fmt.Println("detect:", alert.Sub(start))
	fmt.Println("mitigate after alert:", mitigated.Sub(alert))
	fmt.Println("detect target met:", alert.Sub(start) <= 5*time.Minute)
}`,
      answer: `detect: 7m30s
mitigate after alert: 10m30s
detect target met: false`,
      explanation: "`Time.Sub` returns a `time.Duration`, which prints as `7m30s`. Detection took 7.5 minutes, so a 5-minute target is missed: a finding about alerting, not about the responder.",
    },
    {
      kind: 'mcq',
      prompt: "During a live game day, a real, unrelated production incident starts. What should happen?",
      options: [
        'Continue: the extra pressure makes the exercise more realistic',
        'Stop the exercise using the agreed stop phrase, roll back the injected fault, and handle the real incident',
        'Ask the responders to handle both at once to test multitasking',
        'Pause the real incident until the exercise ends',
      ],
      answer: 1,
      explanation: "The abort plan exists for exactly this. The injected fault is rolled back so responders face one problem, and the real incident gets full attention. The exercise can be rescheduled.",
    },
  ],
  exercises: [
    {
      id: 'b7-gameday-ex1',
      title: 'Measure a game day from the scribe\'s log',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement `Measure(log)`. Use the **earliest** event of each kind (events may be in any order).",
        "- `Detect` = first `Alerted` − first `Injected`\n- `Ack` = first `Acked` − first `Alerted` (time to acknowledge is measured from the alert)\n- `Mitigate` = first `Mitigated` − first `Injected`\n- `Missing` lists absent stages in the order `Alerted`, `Acked`, `Mitigated`; durations whose events are missing stay 0 (`Ack` also stays 0 without an alert).\n- Return `ErrNoInjection` if there is no `Injected` event.",
      ),
      starter: measureStarter,
      solution: measureSolution,
      hints: [
        "Build a `map[Kind]time.Time` of earliest times in one pass: store when the kind is absent or the event is earlier.",
        "Loop over `[]Kind{Alerted, Acked, Mitigated}` to fill `Missing` in the right order.",
        "Only compute `Ack` inside the branch where the alert exists.",
      ],
      check: { type: 'test', testCode: measureTest },
      expectedOutputDescription: "`go test` passes: out-of-order events, a missing alert, a scenario never mitigated, and a log without an injection.",
    },
  ],
  realWorld: md(
    "- **Google**: the SRE Workbook's \"Incident Response\" chapter describes company-wide Disaster Recovery Testing (DiRT), controlled emergencies that teams respond to as if real followed by a review, and Wheel of Misfortune exercises for specific incidents. The SRE book's \"Accelerating SREs to On-Call and Beyond\" chapter describes disaster role playing as a training technique.\n- **AWS**: the Well-Architected Reliability Pillar best practice REL12-BP05 \"Conduct game days regularly\" recommends involving the teams who would handle real events and running the exercises on a schedule; AWS Fault Injection Service is often the injection mechanism for live AWS game days.\n- Many organizations run tabletop exercises for **security** incidents with the same structure: a facilitator, a scenario revealed in steps, and a debrief with actions.",
  ),
  goConnection: {
    lessons: ['l7-incident-response', 'l7-postmortems', 'l3-table-tests'],
    note: md(
      "The Go side of a game day is small but useful: the example turns a scribe's timeline into metrics with `time.Time.Sub` and fixed timestamps, and the same code could read an incident channel export. Go-specific runbooks are worth rehearsing too: capturing a goroutine dump or a `pprof` profile from a live service, and finding the build version of a running binary (`go version -m`).",
    ),
  },
  summary: [
    'Game days rehearse failures with people in the loop, testing alerts, runbooks, access and communication as well as software.',
    'Tabletop exercises are cheap and test judgment; live game days find gaps in tooling, access and automation.',
    'Assign a facilitator who can stop the exercise, real on-call responders, and a scribe who keeps a timestamped timeline.',
    'Measure time to detect, acknowledge and mitigate against targets; an undetected fault is the top finding.',
    'Debrief blamelessly the same day and track follow-ups with owners, then re-run the scenario.',
  ],
  furtherReading: [
    { title: 'Google SRE Workbook: Incident Response', url: 'https://sre.google/workbook/incident-response/', kind: 'book' },
    { title: 'Google SRE book: Accelerating SREs to On-Call and Beyond', url: 'https://sre.google/sre-book/accelerating-sre-on-call/', kind: 'book' },
    { title: 'AWS Well-Architected REL12-BP05: Conduct game days regularly', url: 'https://docs.aws.amazon.com/wellarchitected/latest/reliability-pillar/rel_testing_resiliency_game_days_resiliency.html', kind: 'official' },
    { title: 'Principles of Chaos Engineering', url: 'https://principlesofchaos.org/', kind: 'official' },
  ],
  thinking: {
    model:
      'A game day is a fire drill for a sociotechnical system: the software, the alerts, the runbooks, the access and the people. The goal is to find the gaps while the fire is fake and the stakes are low.',
    questions: [
      'What scenario are we rehearsing, and what should happen at each step?',
      'Will the alert fire, and will it reach the right person?',
      'Do responders have the access and runbooks they need, right now?',
      'Who can stop the exercise, and what is the rollback plan?',
      'How will we measure time to detect, acknowledge and mitigate?',
    ],
    approach: [
      'Pick a realistic scenario and write expected detection and response times.',
      'Choose the format: a tabletop to test judgment, or a live exercise to test tooling and access.',
      'Assign a facilitator with authority to stop, real on-call responders, and a scribe.',
      'Run it, keeping a timestamped timeline and noting every surprise.',
      'Debrief blamelessly the same day, assign owners to follow-ups, and schedule a re-run.',
    ],
    rulesOfThumb: [
      'The people who built the system should not be the responders.',
      'An undetected fault is the most important finding.',
      'Findings without owners and dates do not get fixed.',
      'Slow responses point at missing tools or docs, not at slow people.',
    ],
    misconceptions: [
      {
        myth: 'Game days test the software.',
        reality: 'They test the whole response: detection, paging, runbooks, access and communication.',
      },
      {
        myth: 'A game day that goes smoothly was a waste.',
        reality: 'It confirms the response works and builds confidence; then increase the difficulty.',
      },
    ],
    models: ['predict-then-check', 'short-feedback-loops', 'what-if-it-fails'],
  },
}
