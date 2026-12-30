import type { Lesson } from '../../../../types/content.ts'
import { fence, md } from '../b2/md.ts'

export const lesson: Lesson = {
  id: 'b8-critique-case-studies',
  moduleId: 'b8-m6-critique',
  title: 'Reading architecture case studies',
  minutes: 14,
  glossary: ['sd-adr', 'sd-postmortem', 'sd-sloppy-quorum'],
  objectives: [
    'Read an engineering write-up for its constraints, decisions, trade-offs and results, not just its diagram',
    'Separate what the authors state from what you infer, and check numbers before repeating them',
    'Decide which lessons transfer to your context and which depend on the authors\' scale, team and era',
    'Record a case study as a structured card you can review and compare',
  ],
  skills: ['system-design', 'architecture'],
  intro: md(
    "Published engineering write-ups (company blogs, conference talks, papers) are the closest most of us get to seeing large systems from the inside. They are also easy to misread. A post titled \"How we scaled X\" is a story told after the fact, by the team that made the decisions, about the parts that worked, often years before you read it. Copying its architecture without its constraints is how teams end up running a Kafka cluster for 30 messages a second.",
    "This lesson gives you a reading method: extract **constraints** (what forced their hand), **decisions** (what they chose and what they rejected), **trade-offs** (what it cost them) and **results** (what they measured), keep **stated** facts apart from **your inferences**, and finish by asking what transfers. We apply it to three public write-ups whose content was checked for this lesson, and the Go program turns the reading notes into a decision table.",
  ),
  analogy: md(
    "Reading a case study is like reading someone else's travel diary before planning your own trip. \"We took the night train and it was perfect\" is useful only once you know they travelled in summer, with no luggage, on a flexible budget. You take away the reasoning (\"night trains save a hotel night\") rather than the itinerary, and you note which parts were their opinion and which were facts you can check, like the timetable.",
  ),
  visual: {
    spec: { kind: 'concept', props: { concept: 'consistent-hashing' } },
    caption: md(
      "A primitive that shows up in many case studies, for different reasons. The Dynamo paper uses consistent hashing with virtual nodes to partition data across storage nodes. Discord's 2023 messages post describes consistent hash-based routing by channel ID to its data services so that concurrent requests for the same channel reach the same instance and can be coalesced. Same mechanism, different constraint: that is why you extract the *why*, not just the *what*.",
    ),
  },
  moreVisuals: [
    {
      spec: { kind: 'dist', props: { experiment: 'quorum' } },
      caption: md(
        "Quorum reads and writes, which appear in both Dynamo (configurable N, R, W) and in Discord's account of why a hot partition hurt: with quorum consistency, every query to the replicas serving the hot partition slowed down. Change R and W in the simulation and watch what a single slow or failed replica does to latency and availability.",
      ),
    },
  ],
  internals: md(
    "### The reading method",
    "1. **Context.** Who wrote it, when, at what scale, with what team and stack? A 2007 paper about a company's internal store and a 2023 blog post about a chat app answer different questions.\n2. **Constraints.** What forced the change? Look for numbers (\"177 nodes\", \"p99\"), pain (on-call pages, outages) and hard requirements (\"always writeable\").\n3. **Decisions and alternatives.** What did they choose? What did they consider and reject, and why? If no alternatives are mentioned, note that: you are seeing one branch of the tree.\n4. **Trade-offs.** What got worse or more expensive? Write-ups often under-report these; infer them yourself, and label them as inferred.\n5. **Results.** What did they measure, how, and compared to what baseline? \"Latency improved\" without a percentile and a baseline is a claim, not a result.\n6. **Transfer.** Which constraints do *you* share? Keep the reasoning that depends on shared constraints; discard the rest.",
    "### Stated vs inferred",
    "For every note, record whether the authors stated it (you could point to the sentence) or you inferred it. When you later cite the case study, cite only stated facts as facts. \"Company X uses Y for Z\" is frequently an inference from a job ad or a conference slide, and frequently out of date.",
    "### Three worked readings",
    "**Amazon Dynamo (SOSP 2007 paper).** *Constraints:* some services, such as the shopping cart, must accept writes even during failures; strict latency targets measured at the 99.9th percentile; a large fleet where component failure is normal. *Decisions:* consistent hashing with virtual nodes for partitioning; replication with configurable N, R and W; sloppy quorum with hinted handoff; vector clocks with conflicting versions returned to the application to reconcile; Merkle trees for anti-entropy; gossip-based membership. *Trade-offs (stated):* applications must handle divergent versions, and the paper notes that merging carts can make deleted items reappear. *Transfer:* the reasoning (\"choose availability for this data, push reconciliation to the application\") transfers to any system with the same requirement; the exact mechanisms are one point in a large design space.",
    "**Discord, How Discord Stores Trillions of Messages (2023).** *Constraints (stated):* by early 2022, 177 Cassandra nodes storing trillions of messages; hot partitions (one busy channel and time bucket) raising latency across the cluster under quorum reads and writes; JVM garbage collection pauses and heavy on-call toil. *Decisions:* migrate to ScyllaDB (Cassandra-compatible, written in C++, no garbage collector); add data services written in Rust between the API and the database, with request coalescing so concurrent requests for the same row query the database once; route requests to data services by consistent hashing on channel ID. *Results (stated):* 177 Cassandra nodes became 72 ScyllaDB nodes, and tail latencies improved. *Trade-offs (largely inferred):* a large migration, and a new service tier to own.",
    "**Figma, How Figma's multiplayer technology works (2019).** *Constraints:* real-time collaborative editing of design documents in the browser. *Decisions (stated):* a client/server architecture with WebSockets and a separate server process per multiplayer document; rather than operational transforms, an approach informed by CRDTs but not a true CRDT, because a central server can define the order of events; conflicting edits to the same property resolve like a last-writer-wins register. *Transfer:* \"if you have a central authority, you can drop much of the complexity decentralized algorithms need\" applies far beyond design tools.",
  ),
  deepDive: md(
    "### A case-study card",
    "Write the reading down as a card. It forces you to fill every slot, and it makes two case studies comparable.",
    fence(`source:      Discord, "How Discord Stores Trillions of Messages", March 2023
context:     chat platform; messages partitioned by (channel, time bucket); 12 Cassandra nodes in 2017
constraints: C1 177 nodes, trillions of messages (stated)
             C2 hot partitions slowed the cluster under quorum consistency (stated)
             C3 GC pauses, on-call toil (stated)
decisions:   D1 ScyllaDB  ← C1, C3      D2 data services + request coalescing  ← C2
             D3 consistent-hash routing by channel ID  ← C2
trade-offs:  T1 big migration, upstream DB fixes needed first (stated)
             T2 a new service tier to build and run (inferred)
results:     R1 177 → 72 nodes (stated)     R2 tail latency improved (stated)
transfer:    coalescing + key-affinity routing helps any read-hot-key workload;
             the database choice depends on their GC pain and Cassandra compatibility`, 'text'),
    "### Red flags while reading",
    "- **Survivorship**: you read about the migration that worked, not the two that were abandoned.\n- **Missing baseline**: \"10× faster\" than what, measured how, at which percentile?\n- **Scale mismatch**: a solution for trillions of rows is a liability at millions.\n- **Vendor or recruiting angle**: posts are also marketing. That doesn't make them wrong; it makes the trade-offs section thinner.\n- **Age**: systems change; a 2016 post is history, not a description of today. Quote it with its date.\n- **Arithmetic you can do yourself**: Discord's numbers (177 nodes at ~4 TB average to 72 nodes at 9 TB) mean raw disk stayed in the same range. The win was density and operability, not less data. Checking numbers like this is part of reading.",
    "### Comparing case studies",
    "Put two cards side by side and compare constraints first. Dynamo and Discord both use quorum replication and consistent hashing, but Dynamo's driving constraint is write availability during failures, while Discord's is tail latency under hot partitions and operational toil. Similar mechanisms, different reasons; a design for your system should cite the reason that matches yours.",
  ),
  tradeoffs: md(
    "- **Case studies vs first principles**: case studies show what worked under real constraints and reveal failure modes you wouldn't think of; first-principles reasoning fits your actual constraints. Use case studies to generate options and questions, and your own numbers to choose.\n- **Papers vs blog posts**: papers (Dynamo, Spanner, Raft) are reviewed and precise but describe a system at one point in time; blog posts are current and candid about operations but less rigorous and rarely list alternatives.\n- **Breadth vs depth**: skimming many posts builds a vocabulary of patterns; reading a few deeply (with cards) builds judgment. A design review benefits most from one or two deeply understood precedents.\n- **Citing vs copying**: citing a case study in a design doc strengthens an argument only when you also show that your constraints match.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"slices"
	"strings"
)

// Note is one thing extracted from a case study. Stated says whether the
// authors wrote it (with a quote or page you could point to) or whether it
// is your own inference. Refs links a note to the notes it relates to.
type Note struct {
	ID     string
	Kind   string // constraint, decision, tradeoff, result
	Text   string
	Refs   []string
	Stated bool
}

type Card struct {
	Source string
	Notes  []Note
}

func label(n Note) string {
	s := n.ID + " " + n.Text
	if !n.Stated {
		s += " [inferred]"
	}
	return s
}

// DecisionTable prints, for every decision, the constraints it answers,
// the trade-offs it accepted and the results attributed to it.
func (c Card) DecisionTable() {
	fmt.Println("source:", c.Source)
	for _, d := range c.Notes {
		if d.Kind != "decision" {
			continue
		}
		fmt.Println(label(d))
		fmt.Println("  because:", strings.Join(d.Refs, ", "))
		for _, kind := range []string{"tradeoff", "result"} {
			var ids []string
			for _, n := range c.Notes {
				if n.Kind == kind && slices.Contains(n.Refs, d.ID) {
					ids = append(ids, n.ID)
				}
			}
			fmt.Printf("  %ss: %s\\n", kind, strings.Join(ids, ", "))
		}
	}
}

func main() {
	c := Card{
		Source: "Discord, How Discord Stores Trillions of Messages (2023)",
		Notes: []Note{
			{"C1", "constraint", "trillions of messages; 177 Cassandra nodes by early 2022", nil, true},
			{"C2", "constraint", "hot partitions: one busy channel+bucket slowed the cluster", nil, true},
			{"C3", "constraint", "JVM GC pauses caused latency spikes and on-call toil", nil, true},
			{"D1", "decision", "migrate to ScyllaDB (Cassandra-compatible, C++, no GC)", []string{"C1", "C3"}, true},
			{"D2", "decision", "data services with request coalescing in front of the DB", []string{"C2"}, true},
			{"D3", "decision", "consistent-hash routing by channel ID to data services", []string{"C2"}, true},
			{"T1", "tradeoff", "a large data migration plus database fixes needed first", []string{"D1"}, true},
			{"T2", "tradeoff", "an extra service hop to build, deploy and operate", []string{"D2", "D3"}, false},
			{"R1", "result", "177 Cassandra nodes became 72 ScyllaDB nodes", []string{"D1"}, true},
			{"R2", "result", "tail latencies improved", []string{"D1", "D2"}, true},
		},
	}
	c.DecisionTable()
	for _, n := range c.Notes {
		if !n.Stated {
			fmt.Println("check before repeating:", label(n))
		}
	}
}`,
    expectedOutput: `source: Discord, How Discord Stores Trillions of Messages (2023)
D1 migrate to ScyllaDB (Cassandra-compatible, C++, no GC)
  because: C1, C3
  tradeoffs: T1
  results: R1, R2
D2 data services with request coalescing in front of the DB
  because: C2
  tradeoffs: T2
  results: R2
D3 consistent-hash routing by channel ID to data services
  because: C2
  tradeoffs: T2
  results:
check before repeating: T2 an extra service hop to build, deploy and operate [inferred]`,
  },
  walkthrough: [
    { lines: [9, 23], text: "A `Note` is one extracted fact with a kind (constraint, decision, trade-off, result), links to related notes, and a `Stated` flag: did the authors write it, or did you infer it? A `Card` is the notes for one source." },
    { lines: [25, 31], text: "`label` prints a note and marks inferences, so they can never be mistaken for the authors' claims." },
    { lines: [33, 53], text: "`DecisionTable` pivots the notes around decisions: for each one, the constraints that motivated it (its `Refs`), and the trade-offs and results that point back at it. This is the shape of an ADR: context, decision, consequences." },
    { lines: [55, 77], text: "The card for Discord's 2023 post, with the inferred trade-off T2 flagged. The output shows a gap immediately: D3 (routing) has no result of its own; the post credits coalescing and routing together. That is a precise way to say \"I can't attribute the improvement to this decision\"." },
  ],
  failureExperiment: {
    spec: { kind: 'dist', props: { experiment: 'quorum' } },
    instructions: md(
      "**Simulation: why a hot or slow replica hurts quorum systems.** Set N=3 and use quorum reads and writes (R=W=2). Fail one replica: reads and writes still succeed. Now fail a second one: quorum operations fail. Relate this to the case studies: Dynamo's sloppy quorum and hinted handoff exist to keep writes available when preferred replicas are down; Discord describes how a replica struggling with a hot partition slowed every quorum query that touched it.",
      "**Reading drill:** pick one write-up you know (or one from this lesson's further reading) and fill a card: context, three constraints, the decisions, at least one trade-off, results with baselines. Mark every note stated or inferred. Then write two sentences: what transfers to your system, and what does not.",
      "**Try it in Go:** add a fourth decision to the example card with no constraint, and a result that is your inference. Run the exercise's `Gaps` over it and check it flags both.",
    ),
  },
  production: md(
    "- **In design docs**: cite case studies with title and date, quote the stated claim, and state which of your constraints match. \"Discord did X\" is not an argument; \"we have the same hot-key read pattern Discord describes, so request coalescing by key should help; here is our measurement\" is.\n- **Keep a team library**: short cards for the write-ups your team relies on, reviewed when you revisit decisions.\n- **Learn from incident write-ups too**: public postmortems are case studies of failure, often more candid than architecture posts. The Google SRE book's chapter on [postmortem culture](https://sre.google/sre-book/postmortem-culture/) explains how to write and read them.\n- **Verify before you repeat**: numbers and claims travel and mutate. Go back to the source before putting them in a slide.",
  ),
  mistakes: [
    {
      title: 'Copying the architecture without the constraints',
      explanation: "Adopting a design built for trillions of messages and a large on-call rotation at a small scale gives you its costs (more services, more operations) without the problem it solves. Start from your own estimates.",
    },
    {
      title: 'Treating inferences as facts',
      explanation: "\"They must be using X\" becomes \"X uses Y\" two retellings later. Keep stated and inferred notes apart, and only cite what the source says.",
    },
    {
      title: 'Reading only the decision, not the alternatives and costs',
      explanation: "A decision means little without what was rejected and what it cost. If the write-up doesn't say, write \"alternatives not discussed\" on your card rather than assuming there were none.",
    },
    {
      title: 'Ignoring the date',
      explanation: "Architectures evolve; a post from years ago may describe a system that has since been replaced (Discord's own 2023 post follows an earlier one about moving to Cassandra). Always cite the date and treat old posts as history.",
    },
  ],
  bestPractices: [
    "Extract constraints, decisions, alternatives, trade-offs and results; the diagram is the least important part.",
    "Label every note stated or inferred, and cite only stated facts.",
    "Check the arithmetic and look for baselines behind every claimed improvement.",
    "Compare case studies by their constraints first, mechanisms second.",
    "Write down what transfers to your system and what doesn't, with reasons.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'Check a write-up\'s numbers yourself. Discord\'s post reports 177 Cassandra nodes averaging 4 TB of disk, replaced by 72 ScyllaDB nodes with 9 TB each. What does this print?',
      code: `package main

import "fmt"

func main() {
	// Numbers as published in the write-up.
	beforeNodes, beforeTBPerNode := 177.0, 4.0 // average disk per node
	afterNodes, afterTBPerNode := 72.0, 9.0

	fmt.Printf("nodes: -%.0f%%\\n", 100*(beforeNodes-afterNodes)/beforeNodes)
	fmt.Printf("raw disk before: %.0f TB\\n", beforeNodes*beforeTBPerNode)
	fmt.Printf("raw disk after:  %.0f TB\\n", afterNodes*afterTBPerNode)
}`,
      answer: `nodes: -59%
raw disk before: 708 TB
raw disk after:  648 TB`,
      explanation: "Node count fell by about 59%, but raw disk stayed in the same range (708 TB vs 648 TB). The improvement is denser, better-performing nodes and less operational toil, not less data. Doing this arithmetic stops you from repeating \"they cut their database by 60%\" as if it meant capacity.",
    },
    {
      kind: 'mcq',
      prompt: 'A write-up says "we moved to an event-driven architecture and latency dropped 40%". What is the most important thing to find out before citing it in your design doc?',
      options: [
        'Which message broker they used',
        'The baseline and percentile measured, the load at the time, and whether your constraints match theirs',
        'How many engineers worked on it',
        'Whether the post has many likes',
      ],
      answer: 1,
      explanation: "A result without a baseline, a percentile and context can't be compared to anything, and it only supports your design if the constraints that produced it apply to you.",
    },
    {
      kind: 'mcq',
      prompt: 'Both the Dynamo paper and Discord\'s post use consistent hashing. What is the best conclusion?',
      options: [
        'Every database should use consistent hashing',
        'The same mechanism served different constraints: partitioning data across a fleet in Dynamo, routing requests by channel for coalescing at Discord',
        'Discord copied Dynamo',
        'Consistent hashing is required for quorum reads',
      ],
      answer: 1,
      explanation: "Mechanisms recur across systems for different reasons. Extracting the reason is what lets you decide whether it applies to you.",
    },
    {
      kind: 'mcq',
      prompt: 'Your notes say: "Figma uses CRDTs for multiplayer." What does Figma\'s 2019 post actually say?',
      options: [
        'Figma uses operational transforms like Google Docs',
        'Figma uses a fully decentralized CRDT with peer-to-peer sync',
        'Figma\'s approach was informed by CRDTs but is not a true CRDT, because its central server defines the order of events',
        'The post does not discuss the algorithm',
      ],
      answer: 2,
      explanation: "The post says Figma isn't using true CRDTs: CRDTs are designed for systems without a central authority, and Figma's servers provide one, which simplifies conflict handling (last value received by the server wins per property). A one-word summary in your notes lost the most interesting part.",
    },
  ],
  exercises: [
    {
      id: 'b8-case-study-gaps',
      title: 'Find the gaps in your case-study notes',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Implement `Gaps(notes)`, a reviewer for your own reading notes. Return these messages, **sorted**:",
        "- `\"<D> has no constraint\"` for a decision whose `Refs` name no note of kind `constraint`;\n- `\"<D> has no trade-off\"` for a decision that no `tradeoff` note refers to;\n- `\"<R> is not stated\"` for a `result` with `Stated == false` (results you cite must come from the source; inferred trade-offs are fine);\n- `\"<X> refers to unknown <Y>\"` for every ref `Y` on note `X` that names no note.",
      ),
      starter: `package main

import (
	"fmt"
	"slices"
)

type Note struct {
	ID     string
	Kind   string // constraint, decision, tradeoff, result
	Text   string
	Refs   []string
	Stated bool // written by the authors (true) or your inference (false)
}

// Gaps reviews your notes on a case study and returns, sorted:
//
//	"<D> has no constraint"   a decision whose Refs name no constraint note
//	"<D> has no trade-off"    a decision no tradeoff note refers to
//	"<R> is not stated"       a result that is your inference, not the authors'
//	"<X> refers to unknown <Y>" for every Ref that names no note
func Gaps(notes []Note) []string {
	// TODO: index notes by ID first (map ID -> Kind), then check each note.
	_ = slices.Sort[[]string]
	return nil
}

func main() {
	notes := []Note{
		{ID: "C1", Kind: "constraint", Text: "writes must succeed during failures", Stated: true},
		{ID: "D1", Kind: "decision", Text: "sloppy quorum with hinted handoff", Refs: []string{"C1"}, Stated: true},
		{ID: "D2", Kind: "decision", Text: "rewrite in a new language", Stated: true},
		{ID: "T1", Kind: "tradeoff", Text: "reads may be stale", Refs: []string{"D1"}, Stated: true},
		{ID: "R1", Kind: "result", Text: "costs went down", Refs: []string{"D2"}, Stated: false},
	}
	for _, g := range Gaps(notes) {
		fmt.Println(g)
	}
}`,
      solution: `package main

import (
	"fmt"
	"slices"
)

type Note struct {
	ID     string
	Kind   string // constraint, decision, tradeoff, result
	Text   string
	Refs   []string
	Stated bool // written by the authors (true) or your inference (false)
}

// Gaps reviews your notes on a case study and returns, sorted:
//
//	"<D> has no constraint"   a decision whose Refs name no constraint note
//	"<D> has no trade-off"    a decision no tradeoff note refers to
//	"<R> is not stated"       a result that is your inference, not the authors'
//	"<X> refers to unknown <Y>" for every Ref that names no note
func Gaps(notes []Note) []string {
	kind := map[string]string{}
	for _, n := range notes {
		kind[n.ID] = n.Kind
	}
	var out []string
	for _, n := range notes {
		for _, r := range n.Refs {
			if _, ok := kind[r]; !ok {
				out = append(out, n.ID+" refers to unknown "+r)
			}
		}
		switch n.Kind {
		case "decision":
			if !slices.ContainsFunc(n.Refs, func(r string) bool { return kind[r] == "constraint" }) {
				out = append(out, n.ID+" has no constraint")
			}
			if !slices.ContainsFunc(notes, func(t Note) bool { return t.Kind == "tradeoff" && slices.Contains(t.Refs, n.ID) }) {
				out = append(out, n.ID+" has no trade-off")
			}
		case "result":
			if !n.Stated {
				out = append(out, n.ID+" is not stated")
			}
		}
	}
	slices.Sort(out)
	return out
}

func main() {
	notes := []Note{
		{ID: "C1", Kind: "constraint", Text: "writes must succeed during failures", Stated: true},
		{ID: "D1", Kind: "decision", Text: "sloppy quorum with hinted handoff", Refs: []string{"C1"}, Stated: true},
		{ID: "D2", Kind: "decision", Text: "rewrite in a new language", Stated: true},
		{ID: "T1", Kind: "tradeoff", Text: "reads may be stale", Refs: []string{"D1"}, Stated: true},
		{ID: "R1", Kind: "result", Text: "costs went down", Refs: []string{"D2"}, Stated: false},
	}
	for _, g := range Gaps(notes) {
		fmt.Println(g)
	}
}`,
      hints: [
        "Build `kind := map[string]string{}` from ID to Kind first; unknown refs are the ones missing from it.",
        "`slices.ContainsFunc` answers both \"does any ref point at a constraint?\" and \"does any trade-off refer to this decision?\".",
        "Collect everything into one slice and `slices.Sort` it at the end.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"slices"
	"testing"
)

func TestGapsCleanCard(t *testing.T) {
	notes := []Note{
		{ID: "C1", Kind: "constraint", Stated: true},
		{ID: "D1", Kind: "decision", Refs: []string{"C1"}, Stated: true},
		{ID: "T1", Kind: "tradeoff", Refs: []string{"D1"}, Stated: false}, // inferred trade-offs are fine
		{ID: "R1", Kind: "result", Refs: []string{"D1"}, Stated: true},
	}
	if got := Gaps(notes); len(got) != 0 {
		t.Fatalf("Gaps(clean card) = %v, want none", got)
	}
}

func TestGapsFindsEverything(t *testing.T) {
	notes := []Note{
		{ID: "C1", Kind: "constraint", Stated: true},
		{ID: "D1", Kind: "decision", Refs: []string{"C1"}, Stated: true},
		{ID: "D2", Kind: "decision", Refs: []string{"R1"}, Stated: true}, // refers to a result, not a constraint
		{ID: "D3", Kind: "decision", Refs: []string{"C9"}, Stated: true},
		{ID: "T1", Kind: "tradeoff", Refs: []string{"D1", "D2"}, Stated: true},
		{ID: "R1", Kind: "result", Refs: []string{"D1"}, Stated: false},
		{ID: "R2", Kind: "result", Refs: []string{"D2"}, Stated: true},
	}
	want := []string{
		"D2 has no constraint",
		"D3 has no constraint",
		"D3 has no trade-off",
		"D3 refers to unknown C9",
		"R1 is not stated",
	}
	if got := Gaps(notes); !slices.Equal(got, want) {
		t.Fatalf("Gaps =\\n%q\\nwant\\n%q", got, want)
	}
}` },
      expectedOutputDescription: 'A clean card returns nothing; a messy one returns exactly the five expected gaps in sorted order.',
    },
  ],
  realWorld: md(
    "- **Dynamo**: DeCandia et al., [Dynamo: Amazon's Highly Available Key-value Store](https://www.allthingsdistributed.com/files/amazon-dynamo-sosp2007.pdf), SOSP 2007. One of the most-cited systems papers; its sections on design considerations and lessons learned are a model of stating constraints and trade-offs.\n- **Discord**: [How Discord Stores Trillions of Messages](https://discord.com/blog/how-discord-stores-trillions-of-messages) (March 2023), the Cassandra to ScyllaDB migration, data services with request coalescing, and the measured node reduction.\n- **Figma**: [How Figma's multiplayer technology works](https://www.figma.com/blog/how-figmas-multiplayer-technology-works/) (2019), a clear explanation of why OT was rejected and how a central server simplifies CRDT-style conflict resolution.\n- **Stripe**: [Designing robust and predictable APIs with idempotency](https://stripe.com/blog/idempotency), idempotency keys plus exponential backoff with jitter, written from the API provider's side.\n- **AWS Builders' Library** ([aws.amazon.com/builders-library](https://aws.amazon.com/builders-library/)): articles by Amazon engineers on how they approach timeouts, load shedding, deployments and more, written as practices rather than single-system stories.",
  ),
  goConnection: {
    lessons: ['l2-structs', 'l2-slices-package', 'l2-maps-idioms', 'l3-table-tests'],
    note: md(
      "Turning reading notes into data is a small modelling exercise: a struct per note, slices for references, a map for lookup by ID, and `slices.ContainsFunc` for the cross-checks. Table-driven tests then encode your reading rubric, so the same checks run over every card. The point is not the code but the discipline: structured notes are reviewable in a way that highlighted PDFs are not.",
    ),
  },
  summary: [
    'Read case studies for constraints, decisions, alternatives, trade-offs and results, not for the diagram.',
    'Keep stated facts apart from your inferences, and cite only what the source says, with its date.',
    'Check the numbers and look for baselines behind every claimed improvement.',
    'The same mechanism often serves different constraints in different systems; transfer the reasoning, not the architecture.',
    'Structured cards make case studies reviewable and comparable.',
  ],
  furtherReading: [
    { title: 'Dynamo: Amazon\'s Highly Available Key-value Store (SOSP 2007)', url: 'https://www.allthingsdistributed.com/files/amazon-dynamo-sosp2007.pdf', kind: 'spec' },
    { title: 'Discord: How Discord Stores Trillions of Messages', url: 'https://discord.com/blog/how-discord-stores-trillions-of-messages', kind: 'blog' },
    { title: 'Figma: How Figma\'s multiplayer technology works', url: 'https://www.figma.com/blog/how-figmas-multiplayer-technology-works/', kind: 'blog' },
    { title: 'Stripe: Designing robust and predictable APIs with idempotency', url: 'https://stripe.com/blog/idempotency', kind: 'blog' },
    { title: 'Amazon Builders\' Library', url: 'https://aws.amazon.com/builders-library/', kind: 'blog' },
    { title: 'Google SRE book: Postmortem Culture', url: 'https://sre.google/sre-book/postmortem-culture/', kind: 'book' },
  ],
  thinking: {
    model: 'A case study is a travel diary written after the trip, by the travellers, about the parts that went well. Take home the constraints and the reasoning rather than the architecture, and keep what they stated apart from what you are inferring.',
    questions: [
      'What constraints forced their hand: scale, team, era, existing systems?',
      'What did they reject, and what did their choice cost them?',
      'What did they actually measure, and which numbers can I check?',
      'Which claims are theirs, and which are my inferences?',
      'When was it written, and is it still true?',
      'Are my constraints close enough to theirs for the lesson to transfer?',
    ],
    approach: [
      'Note the date, the authors and their context before looking at the diagram.',
      'Extract constraints, decisions, rejected alternatives, trade-offs and results onto a card.',
      'Mark every line as stated or inferred, and check numbers against the source.',
      'Compare your scale, team and requirements with theirs.',
      'Keep only the reasoning that survives that comparison.',
    ],
    rulesOfThumb: [
      'If you cannot name their constraint, you are not ready to copy their solution.',
      'Write-ups describe successes; assume failed attempts and rejected options were left out.',
      'The older the post, the more its why still applies and the less its what does.',
    ],
    misconceptions: [
      {
        myth: 'If a large company uses an architecture, it is best practice.',
        reality: 'It solved their constraints at their scale with their team; at a smaller scale the same design is often pure cost.',
      },
      {
        myth: 'Numbers in a well-known post are safe to quote.',
        reality: 'They are often approximate, specific to one context or out of date; quote them with source and date, or not at all.',
      },
    ],
    models: ['name-the-tradeoff', 'simplest-thing-then-evolve'],
  },
}
