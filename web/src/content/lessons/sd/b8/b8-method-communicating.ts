import type { Lesson } from '../../../../types/content.ts'
import { md } from '../b2/md.ts'

export const lesson: Lesson = {
  id: 'b8-method-communicating',
  moduleId: 'b8-m1-method',
  title: 'Presenting and defending a design',
  minutes: 12,
  glossary: ['sd-c4-model', 'sd-adr', 'sd-tradeoff-point'],
  objectives: [
    'Drive a design discussion: set the agenda, time-box each step and check in with the audience',
    'Present a design in versions (simplest working design first, then scale it) instead of the final diagram at once',
    'Name trade-offs as "I chose X over Y because of number Z; I would switch if Z changed"',
    'Respond to challenges by revisiting assumptions, and change your mind visibly when the numbers say so',
  ],
  skills: ['system-design', 'architecture'],
  intro: md(
    "A correct design that nobody can follow does not get built, and an interview answer the interviewer cannot follow does not get credit. Presenting a design is a separate skill from producing one. It has three parts: **driving** the conversation so the important ground gets covered, **naming trade-offs** so others can check your reasoning, and **updating** the design when someone shows you a number or a requirement you missed.",
    "This lesson is short and practical. It shows a way to pace a 45–60 minute discussion, a way to grow a diagram from version 1 to version 3, a sentence pattern for trade-offs, and a small Go program that records decisions with the numbers that would change them.",
  ),
  analogy: md(
    "A good tour guide in a museum does not walk you past every painting at the same speed. They say where the tour is going, stop longest at the pieces that matter, check whether the group is keeping up, and change the route if half the group wants to see the sculptures. A design presentation is a guided tour of your reasoning: agenda, emphasis, check-ins, and a willingness to reroute.",
  ),
  visual: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Version 1: the simplest design that works',
        showValidation: true,
        design: {
          nodes: [
            { id: 'user', kind: 'client', label: 'Users', x: 120, y: 300 },
            { id: 'svc', kind: 'go-service', label: 'App server', x: 450, y: 300 },
            { id: 'db', kind: 'postgres', label: 'Postgres', x: 780, y: 300 },
          ],
          edges: [
            { id: 'u-s', from: 'user', to: 'svc', protocol: 'https' },
            { id: 's-db', from: 'svc', to: 'db', protocol: 'sql' },
          ],
          flows: [
            { id: 'req', name: 'A request', steps: [{ edge: 'u-s' }, { edge: 's-db' }, { edge: 's-db', reverse: true }, { edge: 'u-s', reverse: true }] },
          ],
        },
      },
    },
    caption: md(
      "Start here, even when you know the final design is bigger. Version 1 shows you understand the core request path and data. The validator's findings (single points of failure, no replica, no monitoring) are not embarrassing: they are your agenda for version 2. Saying \"here is v1; its problems are X and Y; v2 fixes them\" is clearer than drawing twelve boxes at once.",
    ),
  },
  moreVisuals: [
    {
      spec: {
        kind: 'arch',
        props: {
          title: 'Version 2: remove single points of failure',
          showValidation: true,
          design: {
            nodes: [
              { id: 'user', kind: 'client', label: 'Users', x: 100, y: 300 },
              { id: 'lb', kind: 'load-balancer', label: 'Load balancer', x: 300, y: 300, replicas: 2 },
              { id: 'svc', kind: 'go-service', label: 'App servers (stateless)', x: 520, y: 300, replicas: 3 },
              { id: 'db', kind: 'postgres', label: 'Postgres primary + standby', x: 780, y: 300, replicas: 2 },
              { id: 'mon', kind: 'monitoring', label: 'Metrics and alerts', x: 520, y: 480 },
            ],
            edges: [
              { id: 'u-lb', from: 'user', to: 'lb', protocol: 'https' },
              { id: 'lb-s', from: 'lb', to: 'svc', protocol: 'http' },
              { id: 's-db', from: 'svc', to: 'db', protocol: 'sql' },
              { id: 's-mon', from: 'svc', to: 'mon', protocol: 'otlp', async: true },
            ],
            flows: [
              { id: 'req', name: 'A request', steps: [{ edge: 'u-lb' }, { edge: 'lb-s' }, { edge: 's-db' }, { edge: 's-db', reverse: true }, { edge: 'lb-s', reverse: true }, { edge: 'u-lb', reverse: true }] },
            ],
          },
        },
      },
      caption: md(
        "Version 2 answers the v1 findings: two load balancer instances, three stateless app replicas, a standby database with failover, and monitoring. Every change is tied to a finding or a requirement, which is easy to explain.",
      ),
    },
  ],
  internals: md(
    "### Driving the conversation",
    "- **Open with the agenda and a time plan.** \"I'll spend about 5 minutes on requirements, 5 on estimates, 10 on the API, data and a first design, 15 on deep dives, and leave time for failures and trade-offs. Is there an area you want me to focus on?\" This is the method from `b8-sd-method`, said out loud.\n- **Write requirements and numbers where everyone can see them.** Later decisions point back to them: \"35 writes per second, so one primary.\"\n- **Check in at step boundaries.** \"Does this API cover what you had in mind before I go into storage?\" A one-line check-in costs seconds and can save ten minutes spent on the wrong problem.\n- **Go deep where the risk is**, and say why you chose that area: \"The hard part here is id uniqueness and the redirect latency, so I'll go deep on those.\"",
    "### Growing the diagram in versions",
    "Present **v1** (the simplest design that meets the functional requirements), list its problems, then **v2** (fix single points of failure and obvious bottlenecks), then **v3** (scale the parts the estimates say need it: caches, partitions, queues). Each version is justified by the previous version's problems. This also protects you when time runs out: you always have a complete, working design on the board.",
    "### The trade-off sentence",
    "> I chose **X** over **Y** because **[requirement or number]**. It costs **[downside]**. I would switch to Y if **[observable condition]**.",
    "For example: \"I chose a single Postgres primary over sharding because peak writes are about 35 per second. It costs a write ceiling and a failover pause. I would shard if peak writes approached what one primary sustains in our load tests.\" The last clause is the important one. It turns a preference into a testable claim.",
    "### Being challenged",
    "- **Separate the claim from the assumption.** If someone says \"that cache won't help\", ask which assumption they doubt: the hit rate, the hot-set size or the read ratio. Then reason from that number.\n- **Change your mind visibly.** \"You're right, if 30% of reads are for links created in the last minute, the replica lag matters. Let me read those from the primary.\" Updating on evidence is a strength in a review, not a loss.\n- **Disagree with reasons when you still disagree.** \"Kafka would work, but at 35 events per second a table-backed outbox is simpler to operate. I'd revisit at about 100× the volume.\"\n- **Say \"I don't know\" and how you would find out**, rather than inventing a fact about a technology or a company.",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Version 3: scale what the estimates say needs scaling',
        design: {
          nodes: [
            { id: 'user', kind: 'client', label: 'Users', x: 80, y: 300 },
            { id: 'lb', kind: 'load-balancer', label: 'Load balancer', x: 240, y: 300, replicas: 2 },
            { id: 'svc', kind: 'go-service', label: 'App servers (stateless)', x: 450, y: 300, replicas: 6, config: { why: 'peak reads grew 100x' } },
            { id: 'cache', kind: 'redis', label: 'Redis cluster (hot set)', x: 700, y: 130, replicas: 3, config: { pattern: 'cache-aside', why: 'hot set no longer fits one node' } },
            { id: 'shardA', kind: 'postgres', label: 'Shard A (keys a–m)', x: 720, y: 330, replicas: 2 },
            { id: 'shardB', kind: 'postgres', label: 'Shard B (keys n–z)', x: 900, y: 450, replicas: 2 },
            { id: 'mon', kind: 'monitoring', label: 'Metrics, traces, alerts', x: 450, y: 500 },
          ],
          edges: [
            { id: 'u-lb', from: 'user', to: 'lb', protocol: 'https' },
            { id: 'lb-s', from: 'lb', to: 'svc', protocol: 'http' },
            { id: 's-c', from: 'svc', to: 'cache', protocol: 'redis' },
            { id: 's-a', from: 'svc', to: 'shardA', protocol: 'sql', label: 'route by key' },
            { id: 's-b', from: 'svc', to: 'shardB', protocol: 'sql', label: 'route by key' },
            { id: 's-mon', from: 'svc', to: 'mon', protocol: 'otlp', async: true },
          ],
          flows: [
            {
              id: 'hit', name: 'Read (cache hit)', steps: [
                { edge: 'u-lb' }, { edge: 'lb-s' },
                { edge: 's-c', note: 'most reads end here' }, { edge: 's-c', reverse: true },
                { edge: 'lb-s', reverse: true }, { edge: 'u-lb', reverse: true },
              ],
            },
            {
              id: 'write', name: 'Write', steps: [
                { edge: 'u-lb' }, { edge: 'lb-s' },
                { edge: 's-b', note: 'the key hashes to shard B' }, { edge: 's-b', reverse: true },
                { edge: 'lb-s', reverse: true }, { edge: 'u-lb', reverse: true },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "Version 3 appears only because the numbers changed: peak writes passed what one primary sustains, and the hot set outgrew one cache node. When you present it, name the trigger for each new box (the Go example prints exactly these triggers). If the interviewer's numbers never cross those thresholds, stop at version 2 and say why.",
    ),
  },
  tradeoffs: md(
    "- **Breadth first vs depth first.** Covering every step briefly guarantees a complete design; going deep early shows expertise but risks running out of time with no data model. Default to breadth, then pick one or two deep dives, and ask the audience which they prefer.\n- **Leading vs following.** Driving the discussion keeps it efficient, but a reviewer or interviewer may have a specific concern. Lead, and check in at each step boundary so you can follow when it matters.\n- **Committing vs hedging.** \"It depends\" is true but not an answer. Commit to a choice for the stated requirements and state the condition that would change it. That is both decisive and honest.\n- **Diagram detail.** Too few boxes hides the decisions; too many hides the request path. Show components that a requirement or number justifies, and put details (TTL, partition key) in labels.",
  ),
  example: {
    runnable: true,
    code: `package main

import "fmt"

// Estimates are the numbers the design rests on.
type Estimates struct {
	PeakWriteQPS float64
	PeakReadQPS  float64
	HotSetGB     float64
	StorageTB    float64
}

// A Rule records a decision the way you present it: the simple default,
// the alternative, and the number that would make you switch. The
// thresholds are assumptions for this example; measure your own.
type Rule struct {
	Topic   string
	Simple  string
	Instead string
	Switch  func(Estimates) bool // true: the numbers say use Instead
	Because string
}

var rules = []Rule{
	{"writes", "one Postgres primary", "shard by key",
		func(e Estimates) bool { return e.PeakWriteQPS > 5_000 },
		"peak writes > 5K/s, our measured primary limit"},
	{"reads", "primary + read replicas", "add a cache tier",
		func(e Estimates) bool { return e.PeakReadQPS > 10*e.PeakWriteQPS },
		"reads exceed 10x writes"},
	{"cache", "one Redis node + replica", "Redis cluster",
		func(e Estimates) bool { return e.HotSetGB > 50 },
		"hot set > 50 GB per node"},
	{"storage", "one database node", "partition across nodes",
		func(e Estimates) bool { return e.StorageTB > 10 },
		"data above ~10 TB per node"},
}

func present(label string, e Estimates) map[string]string {
	fmt.Printf("-- %s: %+v\\n", label, e)
	chosen := map[string]string{}
	for _, r := range rules {
		choice := r.Simple
		if r.Switch(e) {
			choice = r.Instead + " (" + r.Because + ")"
		}
		chosen[r.Topic] = choice
		fmt.Printf("%-8s %s\\n", r.Topic+":", choice)
	}
	return chosen
}

func main() {
	v1 := Estimates{PeakWriteQPS: 35, PeakReadQPS: 3_500, HotSetGB: 10, StorageTB: 3}
	v2 := Estimates{PeakWriteQPS: 7_000, PeakReadQPS: 350_000, HotSetGB: 200, StorageTB: 12}

	before := present("launch", v1)
	after := present("after 200x growth", v2)
	for _, r := range rules { // fixed order, not map order
		if before[r.Topic] != after[r.Topic] {
			fmt.Println("changed my mind on:", r.Topic)
		}
	}
}`,
    expectedOutput: `-- launch: {PeakWriteQPS:35 PeakReadQPS:3500 HotSetGB:10 StorageTB:3}
writes:  one Postgres primary
reads:   add a cache tier (reads exceed 10x writes)
cache:   one Redis node + replica
storage: one database node
-- after 200x growth: {PeakWriteQPS:7000 PeakReadQPS:350000 HotSetGB:200 StorageTB:12}
writes:  shard by key (peak writes > 5K/s, our measured primary limit)
reads:   add a cache tier (reads exceed 10x writes)
cache:   Redis cluster (hot set > 50 GB per node)
storage: partition across nodes (data above ~10 TB per node)
changed my mind on: writes
changed my mind on: cache
changed my mind on: storage`,
  },
  walkthrough: [
    { lines: [5, 11], text: "The handful of numbers the design rests on. When someone challenges the design, they are usually challenging one of these." },
    { lines: [13, 22], text: "A `Rule` is the trade-off sentence as data: the simple choice, the alternative, the condition that triggers a switch, and the reason you would give." },
    { lines: [24, 37], text: "Four decisions with explicit thresholds. The thresholds are labelled as assumptions. In a real design they come from load tests and the capacity of the hardware you actually run." },
    { lines: [39, 51], text: "`present` walks the rules in order and prints the choice plus the reason, which is roughly what you say out loud while drawing each box." },
    { lines: [53, 64], text: "The same rules evaluated at launch and after 200× growth. The program reports which decisions changed. That is \"changing your mind when the numbers say so\", made explicit and repeatable." },
  ],
  failureExperiment: {
    instructions: md(
      "**Exercise in presenting: a mock review.**",
      "1. Pick any design challenge (for example `ch-url-shortener`). Set a 30-minute timer and present it aloud, or to a colleague, using the agenda from this lesson. Note where you ran over.\n2. Have your colleague challenge one assumption (\"what if reads are 1,000:1, not 100:1?\"). Respond with the trade-off sentence and say which part of your diagram changes.\n3. Draw v1 in the architecture designer and read the validator findings. Present each finding as the motivation for a v2 change.",
      "**Try it in Go:** in the example, change `v2` so that only `PeakReadQPS` grows 100× and nothing else. Which decisions change? (None, because reads already trigger the cache rule.) Then lower the writes threshold to 3,000. What does that tell you about how sensitive the design is to that one assumption?",
    ),
  },
  production: md(
    "- **Write a design doc before the meeting.** Put requirements, estimates with assumptions, the v1→v3 diagrams, alternatives considered and open questions in it. Reviewers can read ahead and the meeting can focus on disagreements.\n- **Record decisions as ADRs** (see `b2-doc-adrs`) with the \"would switch if\" clause. Months later, when the condition fires, the team knows the decision is up for review instead of treating it as permanent.\n- **Turn switch conditions into alerts or dashboards** where possible: peak write QPS against the measured primary limit, cache memory against node size. The design then tells you when it is outgrowing itself.\n- **Invite the dissent early.** Ask the person most likely to disagree to review first; it is cheaper to change a document than a system.",
  ),
  mistakes: [
    {
      title: 'Drawing the final architecture first',
      explanation: "Starting with twenty boxes makes it impossible to see which ones are necessary and why. Start with v1 and justify each addition with a finding or a number.",
    },
    {
      title: 'Monologue without check-ins',
      explanation: "Talking for 20 minutes without a question to the audience risks solving the wrong problem in great detail. Check in at each step boundary.",
    },
    {
      title: '"It depends" with no decision',
      explanation: "Listing options without choosing leaves the audience to do the design. Choose one for the stated requirements, give the cost, and state the condition that would change your choice.",
    },
    {
      title: 'Defending a choice after its premise is gone',
      explanation: "If a reviewer shows the read ratio is 10× higher than you assumed, the cache sizing changes. Arguing for the old design protects your ego, not the system. Say what changes and update the diagram.",
    },
  ],
  bestPractices: [
    "State the agenda and time plan at the start, and ask where to focus.",
    "Keep requirements and estimates visible; refer back to them for every decision.",
    "Present v1, its problems, then v2 and v3, each change justified.",
    "Use the trade-off sentence: chose X over Y because Z, costs W, would switch if V.",
    "When challenged, find the assumption under dispute, reason from it, and update visibly.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'A decision rule evaluated at several growth factors. What does this print?',
      code: `package main

import "fmt"

func main() {
	limit := 5000.0 // assumed peak writes one primary handles
	growth := []float64{1, 10, 100, 200}
	peak := 35.0
	for _, g := range growth {
		w := peak * g
		choice := "single primary"
		if w > limit {
			choice = "shard"
		}
		fmt.Printf("%gx: %g writes/s -> %s\\n", g, w, choice)
	}
}`,
      answer: `1x: 35 writes/s -> single primary
10x: 350 writes/s -> single primary
100x: 3500 writes/s -> single primary
200x: 7000 writes/s -> shard`,
      explanation: "The decision only flips when peak writes cross the assumed 5,000/s limit, between 100× and 200× growth. Saying \"I'd shard at roughly 150× today's traffic\" is far more useful in a review than \"we might need to shard eventually\".",
    },
    {
      kind: 'mcq',
      prompt: 'Which statement best presents a trade-off?',
      options: [
        '"Cassandra is better than Postgres at scale."',
        '"We could use Postgres or Cassandra; it depends."',
        '"I chose Postgres over Cassandra because we need multi-row transactions and peak writes are ~500/s. It caps write throughput on one primary. I\'d revisit if writes approached what our primary sustains in load tests."',
        '"Postgres, because the team likes it."',
      ],
      answer: 2,
      explanation: "It names the choice, the alternative, the reason tied to a requirement and a number, the cost, and the condition for switching. The others are universal claims, non-answers or unexamined preferences.",
    },
    {
      kind: 'mcq',
      prompt: 'Ten minutes in, the interviewer says "assume reads are 1,000× writes, not 100×". What is the best response?',
      options: [
        'Keep the current design; the difference is small',
        'Restart the design from scratch',
        'Recompute the affected numbers (read QPS, cache size), say which components change (bigger cache, more replicas) and which do not (write path), and update the diagram',
        'Add Kafka to handle the extra reads',
      ],
      answer: 2,
      explanation: "A new assumption should flow through the estimates to specific components. Most of the design survives; the read path grows. That shows the design is driven by numbers.",
    },
    {
      kind: 'mcq',
      prompt: 'Why present a design as v1 → v2 → v3 rather than the final diagram?',
      options: [
        'It takes longer, which looks thorough',
        'Each addition is justified by a problem in the previous version, the audience can follow the reasoning, and there is always a complete design on the board if time runs out',
        'Interviewers require exactly three versions',
        'Version 1 is always the one that gets built',
      ],
      answer: 1,
      explanation: "Versions make the reasoning visible and keep the design complete at every point.",
    },
  ],
  exercises: [
    {
      id: 'b8-communicating-switch',
      title: 'Decisions that know when to change',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Make the trade-off sentence executable.",
        "- `Decide(r, e)` returns `r.Instead` when `r.Switch(e)` is true, otherwise `r.Simple`.\n- `Changed(rules, before, after)` returns the topics whose decision differs between the two sets of estimates, **in rule order** (not map order).",
        "The tests include thresholds that are hit exactly (still the simple choice) and a decision that flips back to the simple option when a number drops.",
      ),
      starter: `package main

import "fmt"

type Estimates struct {
	PeakWriteQPS float64
	PeakReadQPS  float64
	HotSetGB     float64
}

// A Rule is one presented decision: the simple choice, the alternative,
// and the condition under which the numbers say to switch.
type Rule struct {
	Topic   string
	Simple  string
	Instead string
	Switch  func(Estimates) bool
}

// Decide returns r.Instead when r.Switch reports true for e, otherwise r.Simple.
func Decide(r Rule, e Estimates) string {
	return "" // TODO
}

// Changed returns, in rule order, the topics whose decision differs
// between the before and after estimates. It returns an empty (nil is
// fine) slice when nothing changed.
func Changed(rules []Rule, before, after Estimates) []string {
	return nil // TODO
}

func main() {
	rules := []Rule{
		{"writes", "single primary", "shard", func(e Estimates) bool { return e.PeakWriteQPS > 5000 }},
		{"cache", "one node", "cluster", func(e Estimates) bool { return e.HotSetGB > 50 }},
	}
	v1 := Estimates{PeakWriteQPS: 35, HotSetGB: 10}
	v2 := Estimates{PeakWriteQPS: 35, HotSetGB: 200}
	fmt.Println(Decide(rules[1], v2), Changed(rules, v1, v2))
}`,
      solution: `package main

import "fmt"

type Estimates struct {
	PeakWriteQPS float64
	PeakReadQPS  float64
	HotSetGB     float64
}

// A Rule is one presented decision: the simple choice, the alternative,
// and the condition under which the numbers say to switch.
type Rule struct {
	Topic   string
	Simple  string
	Instead string
	Switch  func(Estimates) bool
}

// Decide returns r.Instead when r.Switch reports true for e, otherwise r.Simple.
func Decide(r Rule, e Estimates) string {
	if r.Switch(e) {
		return r.Instead
	}
	return r.Simple
}

// Changed returns, in rule order, the topics whose decision differs
// between the before and after estimates. It returns an empty (nil is
// fine) slice when nothing changed.
func Changed(rules []Rule, before, after Estimates) []string {
	var out []string
	for _, r := range rules {
		if Decide(r, before) != Decide(r, after) {
			out = append(out, r.Topic)
		}
	}
	return out
}

func main() {
	rules := []Rule{
		{"writes", "single primary", "shard", func(e Estimates) bool { return e.PeakWriteQPS > 5000 }},
		{"cache", "one node", "cluster", func(e Estimates) bool { return e.HotSetGB > 50 }},
	}
	v1 := Estimates{PeakWriteQPS: 35, HotSetGB: 10}
	v2 := Estimates{PeakWriteQPS: 35, HotSetGB: 200}
	fmt.Println(Decide(rules[1], v2), Changed(rules, v1, v2))
}`,
      hints: [
        "`Decide` is a single `if` on `r.Switch(e)`.",
        "In `Changed`, loop over `rules` (a slice, so the order is fixed) and compare `Decide(r, before)` with `Decide(r, after)`.",
        "Append the topic to a result slice when they differ.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"slices"
	"testing"
)

var testRules = []Rule{
	{"writes", "single primary", "shard", func(e Estimates) bool { return e.PeakWriteQPS > 5000 }},
	{"reads", "replicas", "cache tier", func(e Estimates) bool { return e.PeakReadQPS > 10*e.PeakWriteQPS }},
	{"cache", "one node", "cluster", func(e Estimates) bool { return e.HotSetGB > 50 }},
}

func TestDecide(t *testing.T) {
	cases := []struct {
		rule int
		e    Estimates
		want string
	}{
		{0, Estimates{PeakWriteQPS: 35}, "single primary"},
		{0, Estimates{PeakWriteQPS: 5000}, "single primary"}, // at the threshold: still simple
		{0, Estimates{PeakWriteQPS: 5001}, "shard"},
		{1, Estimates{PeakWriteQPS: 100, PeakReadQPS: 500}, "replicas"},
		{1, Estimates{PeakWriteQPS: 100, PeakReadQPS: 5000}, "cache tier"},
		{2, Estimates{HotSetGB: 200}, "cluster"},
	}
	for _, c := range cases {
		if got := Decide(testRules[c.rule], c.e); got != c.want {
			t.Errorf("Decide(%s, %+v) = %q, want %q", testRules[c.rule].Topic, c.e, got, c.want)
		}
	}
}

func TestChanged(t *testing.T) {
	launch := Estimates{PeakWriteQPS: 35, PeakReadQPS: 3500, HotSetGB: 10}
	cases := []struct {
		name  string
		after Estimates
		want  []string
	}{
		{"nothing moved", launch, nil},
		{"small growth", Estimates{PeakWriteQPS: 70, PeakReadQPS: 7000, HotSetGB: 20}, nil},
		{"hot set grew", Estimates{PeakWriteQPS: 35, PeakReadQPS: 3500, HotSetGB: 80}, []string{"cache"}},
		{"200x", Estimates{PeakWriteQPS: 7000, PeakReadQPS: 350000, HotSetGB: 200}, []string{"writes", "cache"}},
		{"reads dropped", Estimates{PeakWriteQPS: 35, PeakReadQPS: 100, HotSetGB: 10}, []string{"reads"}},
	}
	for _, c := range cases {
		got := Changed(testRules, launch, c.after)
		if len(got) == 0 && len(c.want) == 0 {
			continue
		}
		if !slices.Equal(got, c.want) {
			t.Errorf("%s: Changed = %q, want %q (in rule order)", c.name, got, c.want)
		}
	}
}` },
      expectedOutputDescription: 'Decide picks the right option at, below and above each threshold; Changed lists flipped topics in rule order.',
    },
  ],
  realWorld: md(
    "- Google's SRE workbook chapter on [Non-Abstract Large System Design](https://sre.google/workbook/non-abstract-design/) presents a design as successive iterations, each one motivated by what was wrong with the previous one: the same v1 → v2 → v3 structure.\n- Michael Nygard's post [Documenting Architecture Decisions](https://cognitect.com/blog/2011/11/15/documenting-architecture-decisions) introduced the lightweight ADR format (context, decision, status, consequences), which is the written form of the trade-off sentence.\n- The C4 model ([c4model.com](https://c4model.com/)) gives a vocabulary for showing a design at different zoom levels, which helps keep a presentation's diagrams to the right amount of detail.",
  ),
  goConnection: {
    lessons: ['l2-structs', 'l1-func-values-closures', 'l3-table-tests'],
    note: md(
      "The example stores each trade-off as a struct with a function field (`Switch func(Estimates) bool`): a decision and its trigger travel together, and table-driven tests pin the thresholds. Iterating a slice rather than a map keeps the output order deterministic, which matters both for tests and for a presentation that should say things in the same order every time.",
    ),
  },
  summary: [
    'Drive the discussion: agenda, time plan, visible requirements and numbers, check-ins at step boundaries.',
    'Present v1, its problems, then v2 and v3; justify every new component.',
    'Name trade-offs as: chose X over Y because Z, it costs W, would switch if V.',
    'When challenged, find the disputed assumption, reason from it, and update the design visibly.',
    'Record decisions with their switch conditions so the team knows when to revisit them.',
  ],
  furtherReading: [
    { title: 'Google SRE workbook: Non-Abstract Large System Design', url: 'https://sre.google/workbook/non-abstract-design/', kind: 'book' },
    { title: 'Michael Nygard: Documenting Architecture Decisions', url: 'https://cognitect.com/blog/2011/11/15/documenting-architecture-decisions', kind: 'blog' },
    { title: 'The C4 model for visualising software architecture', url: 'https://c4model.com/', kind: 'official' },
    { title: 'System Design Primer: how to approach a system design interview question', url: 'https://github.com/donnemartin/system-design-primer#how-to-approach-a-system-design-interview-question', kind: 'repo' },
  ],
  thinking: {
    model:
      'Presenting a design is **making your reasoning auditable in real time**: the listener should always know where you are on the map, why each box exists, and what number would make you change it. A trade-off stated with its switch condition is worth more than a perfect diagram.',
    questions: [
      'Does my audience know the agenda and how far through it we are?',
      'Is the simplest version that works on the board before any scaling component?',
      'For each new box, can I name the number or requirement that forced it?',
      'For each choice, what did I give up, and what would make me switch?',
      'When challenged, which of my assumptions is actually in dispute?',
    ],
    approach: [
      'Open with the agenda and the time you will spend on requirements, estimates, design and deep dives.',
      'Write requirements and key numbers where everyone can see them, and refer back to them.',
      'Draw version 1, find its first bottleneck out loud, then add only what fixes it (version 2, version 3).',
      'Phrase each trade-off as "chose X over Y because Z, it costs W, would switch if V".',
      'Check in at each step boundary, and when a premise changes, update the diagram visibly instead of defending it.',
    ],
    rulesOfThumb: [
      'If you have talked for three minutes without a check-in, stop and ask.',
      '"It depends" is a start, not an answer: finish with what it depends on and which way you would go.',
      'Changing your mind when given a new number is a strength; reviewers trust designers who update.',
      'Spend the most time on the part that is hardest or riskiest for this problem, not on the part you know best.',
    ],
    misconceptions: [
      {
        myth: 'Showing the full final architecture up front proves expertise.',
        reality: 'It hides the reasoning. Growing the design from a simple version shows why each piece is there.',
      },
    ],
    models: ['name-the-tradeoff', 'simplest-thing-then-evolve', 'explain-it-simply'],
  },
}
