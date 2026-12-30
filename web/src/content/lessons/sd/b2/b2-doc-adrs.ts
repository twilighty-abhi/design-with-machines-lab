import type { Lesson } from '../../../../types/content.ts'
import { md } from './md.ts'

export const lesson: Lesson = {
  id: 'b2-doc-adrs',
  moduleId: 'b2-m7-documentation',
  title: 'Architecture decision records',
  minutes: 12,
  glossary: ['sd-adr', 'sd-quality-attribute', 'sd-tradeoff-point'],
  objectives: [
    'Explain what an architecture decision record (ADR) is and which decisions deserve one',
    'Write an ADR with context, decision, status and consequences, including the negative consequences',
    'Supersede a decision without rewriting history, and keep the log in the repository',
    'Automate simple ADR checks (required sections, supersession links) in Go',
  ],
  skills: ['architecture', 'production'],
  intro: md(
    "Six months after a team chooses PostgreSQL over MySQL, or a modular monolith over microservices, someone new asks \"why?\". If nobody remembers, they face two bad options: blindly accept the decision, or blindly change it. Both are expensive when the original reasons still hold, or no longer do.",
    "An **architecture decision record (ADR)** is a short document that captures **one** significant decision: the **context** (forces and constraints at the time), the **decision** itself, its **status** and its **consequences**, good and bad. Michael Nygard proposed the format in his 2011 post [Documenting Architecture Decisions](https://www.cognitect.com/blog/2011/11/15/documenting-architecture-decisions): one or two pages, written in Markdown, numbered sequentially, stored in the code repository.",
    "The collection of ADRs is the project's **decision log**. ADRs are not edited when circumstances change; a new ADR **supersedes** the old one, so the log shows how the architecture got where it is.",
  ),
  analogy: md(
    "Court rulings work like this. Each ruling records the facts of the case (context), the decision and the reasoning. A later court can overturn it, but the old ruling is not erased: it is marked as overruled and stays in the record, because understanding why the law changed requires both.",
    "A lab notebook is the other comparison: you never tear out a page with a failed experiment, you write a new entry that refers back to it.",
  ),
  visual: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Today: decisions recorded in ADR 2 and ADR 4',
        design: {
          nodes: [
            { id: 'client', kind: 'client', label: 'Web and mobile', x: 100, y: 300 },
            { id: 'lb', kind: 'load-balancer', label: 'Load balancer', x: 300, y: 300, replicas: 2 },
            { id: 'shop', kind: 'go-service', label: 'Shop (modular monolith)', x: 520, y: 300, replicas: 3, config: { decision: 'ADR 2: modular monolith', modules: 'orders, billing, catalog' } },
            { id: 'db', kind: 'postgres', label: 'PostgreSQL', x: 780, y: 300, replicas: 2, config: { decision: 'ADR 4 (supersedes ADR 3: MySQL)' } },
            { id: 'mon', kind: 'monitoring', label: 'Monitoring', x: 520, y: 500 },
          ],
          edges: [
            { id: 'c-l', from: 'client', to: 'lb', protocol: 'https' },
            { id: 'l-s', from: 'lb', to: 'shop', protocol: 'http' },
            { id: 's-d', from: 'shop', to: 'db', protocol: 'sql', label: 'billing polls orders every minute' },
            { id: 's-m', from: 'shop', to: 'mon', protocol: 'otlp', async: true },
          ],
          flows: [
            {
              id: 'checkout', name: 'Checkout today', steps: [
                { edge: 'c-l' },
                { edge: 'l-s' },
                { edge: 's-d', note: 'orders module writes the order; billing finds it on its next poll' },
                { edge: 's-d', reverse: true },
                { edge: 'l-s', reverse: true },
                { edge: 'c-l', reverse: true },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "Open the inspector on the Shop and PostgreSQL nodes: each structural choice points to the ADR that made it. A diagram shows **what** the architecture is; ADRs record **why**, including the options that were rejected (MySQL, in ADR 3, later superseded). The next diagram is the change proposed in ADR 5.",
    ),
  },
  internals: md(
    "### Nygard's format",
    "- **Title**: a short noun phrase, numbered: `5. Publish order events to Kafka`.\n- **Status**: `Proposed`, `Accepted`, `Deprecated`, or `Superseded` with a reference to its replacement.\n- **Context**: the forces at play (technical, political, social, project-specific), written neutrally. This is the part future readers need most: it lets them check whether the reasons still hold.\n- **Decision**: the response to those forces, in active voice: \"We will...\".\n- **Consequences**: the resulting context after applying the decision. List **all** of them, positive, negative and neutral. An ADR without downsides is a sales pitch.",
    "Popular variants add explicit options: the MADR template ([adr.github.io/madr](https://adr.github.io/madr/)) has *Context and Problem Statement*, *Decision Drivers*, *Considered Options*, *Decision Outcome* and pros and cons per option. Pick one template per repository and stick to it.",
    "### Which decisions get an ADR?",
    "The ones that are **architecturally significant**: expensive to reverse, affecting quality attributes or many teams. Choosing a database, a messaging style, a service boundary, an API versioning policy, an authentication mechanism. Not: a library for string formatting or a variable naming rule. The [adr.github.io](https://adr.github.io/) site frames this as architecturally significant requirements.",
    "### Life cycle",
    "1. Someone writes the ADR as `Proposed` in a pull request; the review **is** the decision discussion.\n2. When merged, it becomes `Accepted`. From then on the body is **immutable**: fixing typos is fine, changing the decision is not.\n3. If the decision is reversed or replaced, a new ADR is written; the old one's status becomes `Superseded by N`, and the new one references the old one in its context.\n4. If the decision simply stops applying (the feature was removed), it becomes `Deprecated`.",
    "Numbers are sequential and never reused, so references like \"ADR 4\" stay valid forever. Nygard suggested keeping them in the repository (his example path is `doc/arch/adr-NNN.md`) so they are versioned and reviewed with the code they describe.",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Proposed in ADR 5: order events instead of polling',
        design: {
          nodes: [
            { id: 'client', kind: 'client', label: 'Web and mobile', x: 100, y: 250 },
            { id: 'lb', kind: 'load-balancer', label: 'Load balancer', x: 280, y: 250, replicas: 2 },
            { id: 'shop', kind: 'go-service', label: 'Shop (orders module)', x: 480, y: 250, replicas: 3, config: { decision: 'ADR 5 (proposed): publish order.placed after commit' } },
            { id: 'db', kind: 'postgres', label: 'PostgreSQL', x: 480, y: 470, replicas: 2 },
            { id: 'bus', kind: 'kafka', label: 'Kafka: order events', x: 700, y: 250, replicas: 3 },
            { id: 'billing', kind: 'worker', label: 'Billing consumer', x: 900, y: 250, replicas: 2 },
            { id: 'mon', kind: 'monitoring', label: 'Monitoring (consumer lag)', x: 900, y: 470 },
          ],
          edges: [
            { id: 'c-l', from: 'client', to: 'lb', protocol: 'https' },
            { id: 'l-s', from: 'lb', to: 'shop', protocol: 'http' },
            { id: 's-d', from: 'shop', to: 'db', protocol: 'sql' },
            { id: 's-k', from: 'shop', to: 'bus', protocol: 'kafka', async: true, label: 'order.placed' },
            { id: 'b-k', from: 'billing', to: 'bus', protocol: 'kafka', role: 'consume', label: 'consume order.placed' },
            { id: 'b-d', from: 'billing', to: 'db', protocol: 'sql' },
            { id: 'b-m', from: 'billing', to: 'mon', protocol: 'otlp', async: true },
          ],
          flows: [
            {
              id: 'checkout', name: 'Checkout under ADR 5', steps: [
                { edge: 'c-l' },
                { edge: 'l-s' },
                { edge: 's-d', note: 'order committed' },
                { edge: 's-d', reverse: true },
                { edge: 's-k', note: 'event published; billing no longer polls' },
                { edge: 'l-s', reverse: true },
                { edge: 'c-l', reverse: true },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "This is the design ADR 5 proposes. The ADR's **consequences** section is where the cost goes: a Kafka cluster to run, at-least-once delivery so billing must be idempotent, consumer lag to monitor, and the dual-write problem between the database commit and the publish (an outbox would solve it, and might be ADR 6). Reviewers argue about those consequences in the pull request that adds the ADR, before anyone writes the code.",
    ),
  },
  tradeoffs: md(
    "- **ADRs vs no written record.** Writing one takes an hour; reconstructing lost reasoning (or repeating a rejected experiment) takes weeks. The cost is discipline: if only some decisions get ADRs, readers cannot trust the log to be complete.\n- **In the repository vs in a wiki.** The repository keeps ADRs versioned and reviewed with the code (the Thoughtworks Technology Radar's *Lightweight Architecture Decision Records* entry recommends source control over a wiki). A wiki is easier for non-engineers to find and comment on. Many teams keep the source in the repo and publish it to a docs site.\n- **Immutable records vs a living document.** Immutability preserves history and makes reviews meaningful, but the current state is spread across several ADRs; a short index (generated, as in the example) answers \"what is in force now?\".\n- **Lightweight template vs detailed template.** Nygard's five sections are quick to write; MADR's options and pros/cons make the comparison explicit but take longer. For a database choice, the detail is worth it; for most decisions, short wins.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"maps"
	"slices"
	"strconv"
	"strings"
)

// The decision log as it sits in the repository: docs/adr/NNNN-title.md.
var files = map[string]string{
	"0001-record-architecture-decisions.md": \`# 1. Record architecture decisions
## Status
Accepted
## Context
We need to remember why the system looks the way it does.
## Decision
We will keep ADRs as Markdown in docs/adr, as described by Michael Nygard.
## Consequences
Reviews of significant changes include an ADR.\`,
	"0003-use-mysql-for-orders.md": \`# 3. Use MySQL for orders
## Status
Superseded by 4
## Context
The team knows MySQL.
## Decision
Orders are stored in MySQL.
## Consequences
JSON queries are limited.\`,
	"0004-use-postgresql-for-orders.md": \`# 4. Use PostgreSQL for orders
## Status
Accepted
## Context
Order search needs JSONB indexes (supersedes ADR 3).
## Decision
Orders move to PostgreSQL.
## Consequences
One-off migration; ops must learn PostgreSQL.\`,
	"0005-publish-order-events.md": \`# 5. Publish order events to Kafka
## Status
Proposed
## Context
Billing polls the orders table every minute.
## Decision
Orders publishes order.placed events.\`,
}

type ADR struct {
	Num          int
	Title        string
	Status       string // Proposed, Accepted, Deprecated or Superseded
	SupersededBy int
	Sections     map[string]bool
}

func parse(text string) (ADR, error) {
	a := ADR{Sections: map[string]bool{}}
	lines := strings.Split(text, "\\n")
	numStr, title, ok := strings.Cut(strings.TrimPrefix(lines[0], "# "), ". ")
	n, err := strconv.Atoi(numStr)
	if !ok || err != nil {
		return a, fmt.Errorf("first line must be \\"# N. Title\\", got %q", lines[0])
	}
	a.Num, a.Title = n, title
	for i, l := range lines {
		if name, ok := strings.CutPrefix(l, "## "); ok {
			a.Sections[name] = true
			if name == "Status" && i+1 < len(lines) {
				a.Status = lines[i+1]
			}
		}
	}
	if by, ok := strings.CutPrefix(a.Status, "Superseded by "); ok {
		a.Status = "Superseded"
		a.SupersededBy, _ = strconv.Atoi(by)
	}
	return a, nil
}

func main() {
	log := map[int]ADR{}
	var problems []string
	for _, name := range slices.Sorted(maps.Keys(files)) {
		a, err := parse(files[name])
		if err != nil {
			problems = append(problems, name+": "+err.Error())
			continue
		}
		for _, s := range []string{"Status", "Context", "Decision", "Consequences"} {
			if !a.Sections[s] {
				problems = append(problems, fmt.Sprintf("ADR %d: missing section %q", a.Num, s))
			}
		}
		log[a.Num] = a
	}
	nums := slices.Sorted(maps.Keys(log))
	for i, n := range nums {
		if i > 0 && n != nums[i-1]+1 {
			problems = append(problems, fmt.Sprintf("ADR %d is missing: ADRs are superseded, never deleted", nums[i-1]+1))
		}
		if a := log[n]; a.Status == "Superseded" {
			if next, ok := log[a.SupersededBy]; !ok || next.Status != "Accepted" {
				problems = append(problems, fmt.Sprintf("ADR %d: superseded by %d, which is not an accepted ADR", n, a.SupersededBy))
			}
		}
	}

	fmt.Printf("%-4s %-15s %s\\n", "ADR", "STATUS", "TITLE")
	for _, n := range nums {
		a := log[n]
		status := a.Status
		if a.SupersededBy != 0 {
			status += " by " + strconv.Itoa(a.SupersededBy)
		}
		fmt.Printf("%04d %-15s %s\\n", n, status, a.Title)
	}
	fmt.Println("problems:")
	for _, p := range problems {
		fmt.Println("  " + p)
	}
}`,
    expectedOutput: `ADR  STATUS          TITLE
0001 Accepted        Record architecture decisions
0003 Superseded by 4 Use MySQL for orders
0004 Accepted        Use PostgreSQL for orders
0005 Proposed        Publish order events to Kafka
problems:
  ADR 5: missing section "Consequences"
  ADR 2 is missing: ADRs are superseded, never deleted`,
  },
  walkthrough: [
    { lines: [11, 47], text: "The **decision log** as it would sit in `docs/adr/`: one Markdown file per decision, file names starting with the zero-padded number so they sort in order. ADR 3 is superseded; ADR 5 is a proposal under review." },
    { lines: [49, 55], text: "What the tooling needs from each record: number, title, status, the superseding ADR and which sections exist." },
    { lines: [57, 79], text: "`parse` reads the `# N. Title` heading, collects `## ` section names and takes the line after `## Status`. `strings.CutPrefix` splits `Superseded by 4` into a status and a link." },
    { lines: [84, 96], text: "Every record must have the four sections. ADR 5 has no **Consequences**: the check catches the most important omission, because a decision without its costs is the one people regret." },
    { lines: [97, 107], text: "Log-level checks over the sorted numbers: a **gap** means someone deleted an ADR (history lost), and a supersession must point at an existing, accepted ADR." },
    { lines: [109, 121], text: "A generated **index**: the current state of every decision at a glance, without editing any immutable record." },
  ],
  failureExperiment: {
    instructions: md(
      "**Experiment 1 (Go, real execution): break the chain.** Change ADR 4's status to `Superseded by 6` and run. The checker reports that ADR 4 is superseded by a non-existent ADR: anyone following the log from ADR 3 now ends nowhere. This is what happens when someone marks an ADR superseded but never merges the replacement.",
      "**Experiment 2 (Go): rewrite history.** Edit ADR 3 in place so its decision says \"Orders are stored in PostgreSQL\" and its status is `Accepted`, then delete ADR 4. The checker is quiet apart from the gap, but the log now claims the team always chose PostgreSQL. The context of the MySQL decision (and why it was reversed) is gone. Restore it and observe that superseding preserves both stories.",
      "**Experiment 3 (team exercise).** Take one decision from your own project made more than six months ago and write its ADR from memory: context, decision, consequences. Then ask a colleague who was there. The gaps you find are what an ADR written at the time would have kept.",
    ),
  },
  production: md(
    "- **Make the ADR part of the change.** Require an ADR (or a link to one) in pull requests that change a boundary, a datastore, a protocol or a security mechanism. The PR review is the decision meeting, and its discussion is linked from the record.\n- **Keep them short and findable**: `docs/adr/NNNN-kebab-title.md`, an index (generated), and links from READMEs, diagrams and code comments where the decision shows up (\"see ADR 4\").\n- **Automate the boring checks** in CI: required sections, valid status values, no number gaps, supersession links resolve. Tools such as `adr-tools` (shell) generate files from a template; a small Go program like this lesson's example works too.\n- **Write consequences you can check later**, such as \"billing latency drops from about a minute to seconds\" or \"we must run a 3-broker Kafka cluster\". A fitness function can then guard the decision.\n- **Review the log periodically**: decisions whose context has changed are candidates for a new, superseding ADR.",
  ),
  mistakes: [
    {
      title: 'Editing an accepted ADR to match the new decision',
      explanation: "Rewriting ADR 3 to say PostgreSQL erases why MySQL was chosen and why that changed, the exact knowledge ADRs exist to keep. Write ADR 4, mark ADR 3 `Superseded by 4`, and reference ADR 3 in ADR 4's context.",
    },
    {
      title: 'Consequences that list only benefits',
      wrong: `## Consequences
Billing gets orders in real time. The architecture is more scalable.`,
      right: `## Consequences
Billing sees orders within seconds instead of up to a minute.
We must operate a Kafka cluster (3 brokers) and monitor consumer lag.
Delivery is at-least-once: billing must deduplicate by order ID.
Publishing after commit can lose events on a crash until we add an outbox.`,
      explanation: "Every decision has costs. Recording them lets future readers see that they were accepted knowingly, and tells them what to watch for.",
    },
    {
      title: 'ADRs for everything, or for nothing important',
      explanation: "An ADR for every library choice buries the significant ones; skipping ADRs for the database and service boundaries defeats the purpose. Use the test: is this expensive to reverse, or does it change a quality attribute or other teams' work?",
    },
    {
      title: 'Writing the ADR after the fact as a formality',
      explanation: "An ADR written after the code ships tends to rationalise. Written as `Proposed` before the work, it invites real review of options and consequences while changing course is still cheap.",
    },
  ],
  bestPractices: [
    "One decision per ADR, one or two pages, numbered sequentially and never renumbered.",
    "Write context neutrally, the decision in active voice, and consequences including the negative ones.",
    "Propose ADRs in pull requests; the review is the decision.",
    "Never rewrite an accepted ADR: supersede it, and link both ways.",
    "Keep ADRs in the repository next to the code, with a generated index and links from diagrams and code.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'The team replaces RabbitMQ (chosen in ADR 7) with Kafka. What should happen to ADR 7?',
      options: [
        'Edit ADR 7 so it says Kafka',
        'Delete ADR 7 and write ADR 12',
        'Write ADR 12 for Kafka (referencing ADR 7 in its context) and set ADR 7\'s status to "Superseded by 12"',
        'Nothing; ADRs are only for new systems',
      ],
      answer: 2,
      explanation: "ADRs are immutable records. A new ADR captures the new decision and why the old one no longer fits; the old one stays, marked superseded, so the history is readable.",
    },
    {
      kind: 'predict',
      prompt: 'An ADR status parser uses `strings.CutPrefix`. What does it print?',
      code: `package main

import (
	"fmt"
	"strings"
)

func main() {
	for _, s := range []string{"Accepted", "Superseded by 12", "superseded by 3"} {
		by, ok := strings.CutPrefix(s, "Superseded by ")
		fmt.Println(ok, by)
	}
}`,
      answer: `false Accepted
true 12
false superseded by 3`,
      explanation: "`CutPrefix` returns the string unchanged and `false` when the prefix is absent, and the match is case-sensitive, so the lowercase status is not recognised. A CI check should reject unknown status values rather than silently treating them as something else.",
    },
    {
      kind: 'findbug',
      prompt: 'This helper supersedes one ADR with another. Which line breaks the rules of a decision log?',
      code: `func Supersede(log map[int]*ADR, old, next int) {
	o := log[old]
	n := log[next]
	o.Decision = n.Decision
	o.Status = fmt.Sprintf("Superseded by %d", next)
	n.Status = "Accepted"
}`,
      bugLines: [4],
      explanation: "Copying the new decision into the old record rewrites history: ADR `old` no longer says what was decided at the time. Only the old record's **status** changes when it is superseded.",
    },
    {
      kind: 'mcq',
      prompt: 'Which section of an ADR is most valuable to someone deciding, years later, whether to reverse the decision?',
      options: [
        'The title',
        'The context: the forces and constraints that applied when it was made',
        'The date of the pull request',
        'The list of people who approved it',
      ],
      answer: 1,
      explanation: "Reversing a decision is safe when the forces that drove it have changed. Only the context tells you what those forces were.",
    },
  ],
  exercises: [
    {
      id: 'b2-adr-effective',
      title: 'Which decision is in force?',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Decisions get superseded, sometimes repeatedly: ADR 3 (MySQL) → ADR 4 (PostgreSQL 15) → ADR 6 (PostgreSQL 17). Implement `Effective(log, n)`, which follows `SupersededBy` links from ADR `n` until it reaches an ADR whose status is not `Superseded`, and returns that ADR's number.",
        "- An ADR that is `Accepted`, `Proposed` or `Deprecated` is its own answer.\n- If `n`, or any ADR on the chain, is missing from `log`, return an error wrapping `ErrUnknown`.\n- If the chain revisits an ADR (a broken log: 8 → 10 → 8), return an error wrapping `ErrCycle` instead of looping forever.",
      ),
      starter: `package main

import (
	"errors"
	"fmt"
)

type ADR struct {
	Num          int
	Title        string
	Status       string // "Proposed", "Accepted", "Deprecated" or "Superseded"
	SupersededBy int    // set when Status is "Superseded"
}

var (
	ErrUnknown = errors.New("unknown ADR")
	ErrCycle   = errors.New("supersession cycle")
)

// Effective answers "which decision is in force for the topic of ADR n?"
// It follows SupersededBy links from n until it reaches an ADR that is not
// superseded, and returns that ADR's number.
//   - n, or any ADR on the chain, missing from log -> an error wrapping ErrUnknown
//   - the chain revisits an ADR                    -> an error wrapping ErrCycle
func Effective(log map[int]ADR, n int) (int, error) {
	// TODO: follow SupersededBy links; detect unknown ADRs and cycles.
	return n, nil
}

func main() {
	log := map[int]ADR{
		3: {3, "Use MySQL for orders", "Superseded", 4},
		4: {4, "Use PostgreSQL for orders", "Accepted", 0},
	}
	fmt.Println(Effective(log, 3))
}`,
      solution: `package main

import (
	"errors"
	"fmt"
)

type ADR struct {
	Num          int
	Title        string
	Status       string // "Proposed", "Accepted", "Deprecated" or "Superseded"
	SupersededBy int    // set when Status is "Superseded"
}

var (
	ErrUnknown = errors.New("unknown ADR")
	ErrCycle   = errors.New("supersession cycle")
)

// Effective answers "which decision is in force for the topic of ADR n?"
// It follows SupersededBy links from n until it reaches an ADR that is not
// superseded, and returns that ADR's number.
//   - n, or any ADR on the chain, missing from log -> an error wrapping ErrUnknown
//   - the chain revisits an ADR                    -> an error wrapping ErrCycle
func Effective(log map[int]ADR, n int) (int, error) {
	seen := map[int]bool{}
	for {
		a, ok := log[n]
		if !ok {
			return 0, fmt.Errorf("ADR %d: %w", n, ErrUnknown)
		}
		if seen[n] {
			return 0, fmt.Errorf("ADR %d: %w", n, ErrCycle)
		}
		seen[n] = true
		if a.Status != "Superseded" {
			return n, nil
		}
		n = a.SupersededBy
	}
}

func main() {
	log := map[int]ADR{
		3: {3, "Use MySQL for orders", "Superseded", 4},
		4: {4, "Use PostgreSQL for orders", "Accepted", 0},
	}
	fmt.Println(Effective(log, 3))
}`,
      hints: [
        "Loop: look up `log[n]`; if it is missing, return a wrapped `ErrUnknown`; if its status is not \"Superseded\", return `n`; otherwise `n = a.SupersededBy`.",
        "Keep a `seen := map[int]bool{}` and return a wrapped `ErrCycle` when you meet a number twice.",
        "Wrap with `fmt.Errorf(\"ADR %d: %w\", n, ErrUnknown)` so `errors.Is` works.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"errors"
	"testing"
)

func decisionLog() map[int]ADR {
	return map[int]ADR{
		1: {1, "Record architecture decisions", "Accepted", 0},
		2: {2, "REST for the public API", "Deprecated", 0},
		3: {3, "Use MySQL for orders", "Superseded", 4},
		4: {4, "Use PostgreSQL 15 for orders", "Superseded", 6},
		5: {5, "Publish order events", "Proposed", 0},
		6: {6, "Use PostgreSQL 17 for orders", "Accepted", 0},
		7: {7, "Cache sessions in Redis", "Superseded", 9},
		8: {8, "Cache A", "Superseded", 10},
		10: {10, "Cache B", "Superseded", 8},
	}
}

func TestEffective(t *testing.T) {
	tests := []struct {
		n, want int
	}{
		{1, 1}, {2, 2}, {5, 5}, {6, 6},
		{4, 6}, // one hop
		{3, 6}, // two hops: 3 -> 4 -> 6
	}
	for _, tc := range tests {
		got, err := Effective(decisionLog(), tc.n)
		if err != nil || got != tc.want {
			t.Errorf("Effective(%d) = %d, %v; want %d, nil", tc.n, got, err, tc.want)
		}
	}
}

func TestEffectiveErrors(t *testing.T) {
	if _, err := Effective(decisionLog(), 42); !errors.Is(err, ErrUnknown) {
		t.Errorf("unknown start: err = %v, want ErrUnknown", err)
	}
	if _, err := Effective(decisionLog(), 7); !errors.Is(err, ErrUnknown) {
		t.Errorf("ADR 7 is superseded by a missing ADR 9: err = %v, want ErrUnknown", err)
	}
	if _, err := Effective(decisionLog(), 8); !errors.Is(err, ErrCycle) {
		t.Errorf("8 -> 10 -> 8: err = %v, want ErrCycle", err)
	}
}` },
      expectedOutputDescription: 'Chains of one and two hops resolve to the accepted ADR; dangling links and cycles return ErrUnknown and ErrCycle.',
    },
  ],
  realWorld: md(
    "- Michael Nygard's [Documenting Architecture Decisions](https://www.cognitect.com/blog/2011/11/15/documenting-architecture-decisions) (Cognitect blog, 2011) defined the format: title, context, decision, status, consequences; sequential numbering; Markdown files in the repository.\n- The Thoughtworks Technology Radar placed [Lightweight Architecture Decision Records](https://www.thoughtworks.com/radar/techniques/lightweight-architecture-decision-records) in its *Adopt* ring, recommending source control over wikis.\n- [adr.github.io](https://adr.github.io/) collects templates (including MADR) and tooling, and [Joel Parker Henderson's ADR repository](https://github.com/joelparkerhenderson/architecture-decision-record) has many example ADRs and templates. Nat Pryce's [adr-tools](https://github.com/npryce/adr-tools) is a small command-line tool that creates numbered ADR files and records supersession.\n- Microsoft's Azure Well-Architected Framework has a page on [maintaining an architecture decision record](https://learn.microsoft.com/en-us/azure/well-architected/architect-role/architecture-decision-record) as part of the architect role.",
  ),
  goConnection: {
    lessons: ['l3-strings-toolkit', 'l3-files-fs-embed', 'l2-errors-wrapping', 'l2-maps', 'l3-testing-basics'],
    note: md(
      "ADRs are prose, but the tooling around them is ordinary Go: `strings.Cut`/`CutPrefix` for parsing headings and status lines, `embed.FS` or `os.ReadDir` to load `docs/adr/*.md`, sorted map keys (`slices.Sorted(maps.Keys(m))`) for deterministic reports, and wrapped sentinel errors for checks a CI job can act on. A Go test that runs the checker over the real `docs/adr` folder turns the log's rules into a fitness function.",
    ),
  },
  summary: [
    'An ADR records one significant decision: context, decision, status and consequences.',
    'Context lets future readers judge whether the decision still holds; consequences must include the costs.',
    'Statuses: Proposed, Accepted, Deprecated, Superseded by N. Accepted ADRs are never rewritten.',
    'Keep ADRs short, numbered and in the repository; propose them in pull requests.',
    'Simple automation (required sections, valid links, an index) keeps the log trustworthy.',
  ],
  furtherReading: [
    { title: 'Documenting Architecture Decisions (Michael Nygard)', url: 'https://www.cognitect.com/blog/2011/11/15/documenting-architecture-decisions', kind: 'blog' },
    { title: 'Architectural Decision Records (adr.github.io)', url: 'https://adr.github.io/', kind: 'official' },
    { title: 'MADR template', url: 'https://adr.github.io/madr/', kind: 'official' },
    { title: 'Lightweight Architecture Decision Records (Thoughtworks Radar)', url: 'https://www.thoughtworks.com/radar/techniques/lightweight-architecture-decision-records', kind: 'blog' },
    { title: 'Architecture decision record examples and templates', url: 'https://github.com/joelparkerhenderson/architecture-decision-record', kind: 'repo' },
  ],
  thinking: {
    model: 'An ADR is a letter to a future engineer who will want to undo your decision. Its job is to let them judge whether the reasons still hold, so the context and the costs matter more than the choice itself.',
    questions: [
      'Would someone in a year reasonably ask "why did we do it this way?" about this choice?',
      'Is the decision expensive to reverse, or does it constrain other teams?',
      'What forces made this the right choice now, and which of them could change?',
      'What did we give up, and what will hurt because of this decision?',
      'Which earlier decision does this replace, and is that link recorded both ways?',
    ],
    approach: [
      'Decide whether it deserves an ADR: hard to reverse, cross-cutting, or surprising to a newcomer.',
      'Write the context as facts and constraints at the time, including the options you rejected and why.',
      'State the decision in one or two active sentences.',
      'List consequences honestly, with at least one cost or risk, and what signal would make you revisit it.',
      'Open it as a pull request so review is the discussion; once accepted, change it only by writing a new ADR that supersedes it.',
    ],
    rulesOfThumb: [
      'If writing the consequences reveals no downside, you have not finished thinking.',
      'One page is enough; a long ADR usually hides two decisions.',
      'Write the ADR before or during the change, not after; afterwards it turns into a justification.',
      'Small, easy-to-reverse choices do not need one; a code comment or commit message is enough.',
    ],
    misconceptions: [
      { myth: 'An ADR must be kept up to date with the current architecture.', reality: 'An accepted ADR is a historical record; when the decision changes, you write a new one and mark the old one superseded.' },
    ],
    models: ['reversible-decisions', 'name-the-tradeoff', 'explain-it-simply'],
  },
}
