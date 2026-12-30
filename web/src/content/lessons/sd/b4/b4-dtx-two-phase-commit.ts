import type { Lesson } from '../../../../types/content.ts'
import { fence, md } from './md.ts'

export const lesson: Lesson = {
  id: 'b4-dtx-two-phase-commit',
  moduleId: 'b4-m5-distributed-transactions',
  title: 'Two-phase commit and its limits',
  minutes: 16,
  objectives: [
    'Walk through the prepare and commit phases and the durable records each side writes',
    'Explain the commit point and the participant\'s promise after voting yes',
    'Show why 2PC blocks when the coordinator fails, and what presumed abort does on recovery',
    'Compare 3PC, Paxos Commit and consensus-replicated coordinators',
    'Decide where 2PC is appropriate (inside one database system) and where sagas fit better',
  ],
  skills: ['distributed', 'databases'],
  glossary: ['sd-two-phase-commit', 'sd-acid', 'sd-saga', 'sd-consensus', 'sd-row-lock', 'sd-wal', 'sd-sharding', 'sd-commit-point', 'sd-presumed-abort'],
  intro: md(
    "A transaction that touches data on several nodes (two shards, two databases, a database and a message broker) needs all of them to commit, or none. That is **atomic commitment**, and the classic protocol for it is **two-phase commit (2PC)**: a coordinator first asks every participant whether it can commit, and only if all say yes tells them to commit.",
    "2PC is correct and widely used inside distributed databases. Its famous weakness is that it **blocks**: if the coordinator dies at the wrong moment, participants that voted yes must hold their locks and wait, possibly for a long time, because they cannot safely decide on their own. Understanding exactly why is the best way to understand why sagas and outboxes exist.",
  ),
  analogy: md(
    "A wedding. The officiant (coordinator) asks each partner \"do you?\" (prepare). Once a partner says \"I do\" (votes yes), they can no longer walk away on their own; only the officiant's pronouncement (the decision) settles it. If the officiant faints between the second \"I do\" and the pronouncement, the couple is stuck: they cannot declare themselves married (what if the other had said no?) nor leave (what if the officiant had already pronounced?).",
  ),
  visual: {
    spec: { kind: 'dist', props: { experiment: 'two-phase-commit', nodes: 3 } },
    caption: md(
      "PREPARE → votes → decision → COMMIT → acks. Make a participant vote NO, then crash the coordinator right after PREPARE and watch participants sit **in doubt** holding locks until it recovers. **Simulation** with presumed abort.",
    ),
  },
  internals: md(
    "### The protocol",
    "1. **Prepare (voting) phase.** The coordinator sends PREPARE to every participant. A participant that can commit makes its changes durable along with a **prepare record** (force-written to its log), keeps its locks, and votes **YES**. From this moment it has promised to commit if told to, even after a crash. A participant that cannot commit votes **NO** and aborts locally.\n2. **Commit (decision) phase.** If every vote was YES, the coordinator force-writes **COMMIT** to its own log: this is the **commit point**; the transaction is now committed even if no participant knows yet. Otherwise it decides ABORT. It sends the decision to all participants and retries until each acknowledges; participants apply it, release locks and acknowledge.",
    fence(`coordinator            participant A           participant B
  log BEGIN
  PREPARE ------------->  force PREPARED, YES
  PREPARE ------------------------------------->  force PREPARED, YES
  force COMMIT  <-- commit point
  COMMIT -------------->  apply, unlock, ACK
  COMMIT -------------------------------------->  apply, unlock, ACK
  log END (decision can be forgotten)`, 'text'),
    "### Who may decide what, and when",
    "- Before voting, a participant may abort unilaterally (timeout, local error).\n- After voting YES it is **in doubt**: it may neither commit (someone else may have voted NO) nor abort (the coordinator may already have logged COMMIT and another participant may have applied it). It must learn the decision from the coordinator (or from a participant that knows it).\n- The coordinator decides alone, but only once; a logged decision is never changed.",
    "### The blocking problem",
    "If the coordinator crashes after participants voted YES and before they hear the decision, they block with locks held until it recovers. Other transactions touching those rows wait or fail. **Cooperative termination** (asking other participants) helps only if some participant already received the decision, voted NO, or has not voted yet (it can then abort unilaterally, which settles the outcome); if all voted YES and none heard the outcome, nobody can decide.",
    "### Recovery and presumed abort",
    "On restart the coordinator reads its log. A logged COMMIT or ABORT is re-sent. A transaction with no decision record was never committed, so it is safe to abort it: **presumed abort** lets the coordinator answer \"abort\" to any inquiry about a transaction it has no record of, and avoids force-writing ABORT records. This only works if the coordinator's log survives; a coordinator that restarts with an empty log can tell some participants to abort a transaction others already committed.",
    "### Alternatives to a single coordinator",
    "- **Three-phase commit** (Skeen, 1981) adds a pre-commit phase so participants can terminate without the coordinator, but only under assumptions (bounded delays, no partitions) that real networks break; it is rarely used.\n- **Paxos Commit** (Gray and Lamport) and, in practice, systems such as **Spanner** make the coordinator itself a consensus group. The decision is replicated, so a single machine failing does not block participants. 2PC is still the protocol; the coordinator just does not die alone.\n- **Sagas** (`b4-dist-sagas-idempotency`) give up atomic isolation and use local transactions plus compensations, trading consistency for availability and loose coupling.",
    "### Costs",
    "At least two message round trips and several forced log writes per transaction, locks held across those round trips (so contention rises with latency), and the coordinator's availability in the critical path. Across services owned by different teams it also couples their availability and requires every participant to support the prepare state.",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Cross-shard transfer inside a distributed database',
        design: {
          nodes: [
            { id: 'client', kind: 'client', label: 'App', x: 80, y: 300 },
            { id: 'api', kind: 'go-service', label: 'Transfer API (Go)', x: 280, y: 300 },
            { id: 'coord', kind: 'go-service', label: 'Txn coordinator (replicated)', x: 520, y: 300, replicas: 3, config: { decisionLog: 'replicated via Raft' } },
            { id: 's1', kind: 'postgres', label: 'Shard 1 (account A)', x: 800, y: 160 },
            { id: 's2', kind: 'postgres', label: 'Shard 2 (account B)', x: 800, y: 440 },
          ],
          edges: [
            { id: 'e1', from: 'client', to: 'api', protocol: 'https' },
            { id: 'e2', from: 'api', to: 'coord', protocol: 'grpc', label: 'BEGIN / COMMIT' },
            { id: 'e3', from: 'coord', to: 's1', protocol: 'sql', label: 'PREPARE / COMMIT PREPARED' },
            { id: 'e4', from: 'coord', to: 's2', protocol: 'sql', label: 'PREPARE / COMMIT PREPARED' },
          ],
          flows: [
            {
              id: 'f1', name: 'Move 50 from A to B',
              steps: [
                { edge: 'e1' },
                { edge: 'e2', note: 'Debit A on shard 1 and credit B on shard 2 within one global transaction.' },
                { edge: 'e3', note: 'Phase 1: shard 1 makes the debit durable, keeps row locks, votes YES.' },
                { edge: 'e4', note: 'Shard 2 does the same for the credit.' },
                { edge: 'e3', reverse: true },
                { edge: 'e4', reverse: true },
                { edge: 'e3', note: 'Phase 2: the decision COMMIT is first replicated in the coordinator group (commit point), then sent to both shards.' },
                { edge: 'e4' },
                { edge: 'e2', reverse: true },
                { edge: 'e1', reverse: true },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "This is where 2PC belongs: inside one system whose components are designed to prepare, with the coordinator's decision replicated so one crash cannot block the shards. Across independent services, prefer sagas and outboxes.",
    ),
  },
  tradeoffs: md(
    "- **2PC inside a distributed database** (shards of one product, a replicated coordinator): atomic and isolated cross-shard transactions, at the cost of extra round trips and lock hold time. Often the right choice; the database team owns the hard parts.\n- **2PC across services or heterogeneous resources (XA)**: atomicity across a database and a broker or two vendors' databases; every participant must support XA, the transaction manager becomes critical infrastructure, and in-doubt transactions need operator tooling. Many cloud services and brokers do not participate at all.\n- **Sagas**: each step commits locally; failures are undone by compensations; no global isolation, so intermediate states are visible. Better for long-running, cross-team workflows.\n- **Transactional outbox** (`b4-dtx-outbox-cdc`): avoids the most common 2PC use case (database + message broker) by writing the message into the database transaction and relaying it later.\n- **Redesign to avoid it**: put data that must change atomically in one partition (co-locate by key).",
  ),
  example: {
    runnable: true,
    code: `package main

import "fmt"

type State string

const (
	Working   State = "working"
	Prepared  State = "prepared (locks held)"
	Committed State = "committed"
	Aborted   State = "aborted"
)

type Participant struct {
	name  string
	state State
	canOK bool // whether its local work succeeded
}

// Prepare: force a prepare record, then vote. After YES it may not abort alone.
func (p *Participant) Prepare() bool {
	if !p.canOK {
		p.state = Aborted
		return false
	}
	p.state = Prepared
	return true
}

func (p *Participant) Finish(commit bool) {
	if commit {
		p.state = Committed
	} else {
		p.state = Aborted
	}
}

// Coordinator keeps a durable log; "decision" is the commit point.
type Coordinator struct {
	log []string
}

// Run executes 2PC. crashAfterPrepare simulates the coordinator dying after
// collecting votes but before writing its decision.
func (c *Coordinator) Run(ps []*Participant, crashAfterPrepare bool) {
	c.log = append(c.log, "begin")
	all := true
	for _, p := range ps {
		if !p.Prepare() {
			all = false
		}
	}
	if crashAfterPrepare {
		fmt.Println("  coordinator crashed after phase 1")
		return
	}
	decision := map[bool]string{true: "commit", false: "abort"}[all]
	c.log = append(c.log, decision) // forced to disk before phase 2
	for _, p := range ps {
		p.Finish(all)
	}
}

// Recover reads the log: a logged decision is re-sent; no decision = presumed abort.
func (c *Coordinator) Recover(ps []*Participant) {
	commit := c.log[len(c.log)-1] == "commit"
	fmt.Printf("  coordinator recovers, log=%v -> %s\\n", c.log, map[bool]string{true: "re-send commit", false: "presume abort"}[commit])
	for _, p := range ps {
		if p.state == Prepared {
			p.Finish(commit)
		}
	}
}

func show(ps []*Participant) {
	for _, p := range ps {
		fmt.Printf("  %-9s %s\\n", p.name, p.state)
	}
}

func scenario(title string, canOK []bool, crash bool) {
	fmt.Println(title)
	var ps []*Participant
	for i, ok := range canOK {
		ps = append(ps, &Participant{name: fmt.Sprintf("shard-%d", i+1), state: Working, canOK: ok})
	}
	c := &Coordinator{}
	c.Run(ps, crash)
	show(ps)
	if crash {
		c.Recover(ps)
		show(ps)
	}
}

func main() {
	scenario("all vote yes:", []bool{true, true, true}, false)
	scenario("shard-2 votes no:", []bool{true, false, true}, false)
	scenario("coordinator crash after prepare:", []bool{true, true, true}, true)
}`,
    expectedOutput: `all vote yes:
  shard-1   committed
  shard-2   committed
  shard-3   committed
shard-2 votes no:
  shard-1   aborted
  shard-2   aborted
  shard-3   aborted
coordinator crash after prepare:
  coordinator crashed after phase 1
  shard-1   prepared (locks held)
  shard-2   prepared (locks held)
  shard-3   prepared (locks held)
  coordinator recovers, log=[begin] -> presume abort
  shard-1   aborted
  shard-2   aborted
  shard-3   aborted`,
  },
  walkthrough: [
    { lines: [5, 18], text: "A participant moves through working → prepared → committed or aborted. \"Prepared\" is the dangerous state: locks held, outcome unknown." },
    { lines: [20, 28], text: "On PREPARE a participant that cannot commit votes NO and aborts. One that can force-writes a prepare record (modelled by the state change) and votes YES, giving up the right to abort on its own." },
    { lines: [38, 62], text: "The coordinator collects votes. If it survives, it logs the decision **before** telling anyone (the commit point) and then sends it. The `crashAfterPrepare` flag stops it between the two phases." },
    { lines: [64, 73], text: "Recovery reads the coordinator's durable log. A logged decision would be re-sent; here there is none, so presumed abort applies and prepared participants are told to abort." },
    { lines: [81, 94], text: "Each scenario builds fresh participants and a coordinator, runs 2PC, and prints states. In the crash case it also runs recovery." },
    { lines: [96, 100], text: "Unanimous YES commits everywhere; one NO aborts everywhere; a crash between phases leaves all three **prepared with locks held** until the coordinator returns, which is the blocking problem in one screen." },
  ],
  failureExperiment: {
    spec: { kind: 'dist', props: { experiment: 'two-phase-commit', nodes: 3 } },
    instructions: md(
      "Make 2PC block, then unblock it. **Simulation**: presumed abort; a prepared participant holds one lock.",
      "1. Play. **Expect:** each transaction runs PREPARE → YES votes → COMMIT → ACKs; the table shows it atomic.\n2. Press **P2 votes NO next**. **Expect:** the coordinator decides ABORT and every participant aborts, including those that voted YES.\n3. Press **Crash coordinator right after next PREPARE**. **Expect:** participants vote YES and then stay **in doubt**, turning red after 20 ticks; new transactions are refused because rows are still locked.\n4. Switch termination to **cooperative** while blocked. **Expect:** no help: every participant voted YES and none knows the decision.\n5. Restart the coordinator **durable**. **Expect:** no decision in its log, so it presumes abort and participants unblock. Now repeat step 3 but restart it **without** its log. What could go wrong if the crash had happened just after it logged COMMIT and told one participant?",
    ),
  },
  production: md(
    "- **Monitor in-doubt transactions**: in PostgreSQL, `pg_prepared_xacts` lists prepared transactions; an old one holds locks and prevents VACUUM from cleaning up. Alert on age.\n- **PostgreSQL 2PC is off by default**: `max_prepared_transactions` defaults to 0, and the documentation recommends `PREPARE TRANSACTION` only for transaction managers, not applications ([PREPARE TRANSACTION](https://www.postgresql.org/docs/current/sql-prepare-transaction.html)).\n- **Make the coordinator's log durable and replicated**, or accept that a coordinator outage blocks participants.\n- **Have a runbook for heuristic decisions**: when a coordinator is lost for good, an operator may have to commit or roll back prepared transactions manually, accepting a possible atomicity violation, and reconcile afterwards.\n- **Keep 2PC transactions short**: locks are held across network round trips, so contention scales with latency.",
  ),
  mistakes: [
    {
      title: 'Letting a prepared participant abort on timeout',
      wrong: `func (p *Participant) OnTimeout() {
	if p.state != Committed {
		p.abort() // also aborts when Prepared: may contradict a logged COMMIT
	}
}`,
      right: `func (p *Participant) OnTimeout() {
	switch p.state {
	case Working:
		p.abort() // not yet voted: safe
	case Prepared:
		p.askCoordinator() // in doubt: must learn the decision
	}
}`,
      explanation: "After voting YES the participant has promised to commit if told to. If the coordinator already logged COMMIT and another participant applied it, aborting here breaks atomicity. Only participants that have not voted may give up on their own.",
    },
    {
      title: 'Sending COMMIT before logging the decision',
      explanation: "If the coordinator tells participant A to commit and crashes before writing COMMIT to its log, it recovers with no decision, presumes abort, and tells B to abort. A committed, B aborted. The decision must be durable before anyone acts on it.",
    },
    {
      title: 'Using 2PC between microservices owned by different teams',
      explanation: "Every service must implement prepare, hold locks across network calls and accept a shared transaction manager in its critical path. A slow or failed service blocks others. Model the workflow as a saga with idempotent steps and compensations, and use an outbox for messaging.",
    },
  ],
  bestPractices: [
    "Force-write the decision before sending it; force-write the prepare record before voting YES.",
    "Never let a prepared participant decide on its own.",
    "Replicate the coordinator's decision (consensus) if blocking is unacceptable.",
    "Use 2PC inside one database system; prefer sagas and outboxes across services.",
    "Monitor and alert on prepared (in-doubt) transactions.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: "When is a 2PC transaction committed?",
      options: [
        'When every participant has applied the commit',
        'When the coordinator durably logs its COMMIT decision after receiving all YES votes',
        'When the first participant votes YES',
        'When the client receives a response',
      ],
      answer: 1,
      explanation: "The logged decision is the commit point. After it, the coordinator will keep telling participants to commit until they all acknowledge, even across crashes.",
    },
    {
      kind: 'mcq',
      prompt: "Participant P voted YES and then lost contact with the coordinator. The other participants also voted YES and none has heard the decision. What can P do?",
      options: [
        'Abort after a timeout',
        'Commit, since everyone voted YES',
        'Wait (holding its locks) until it learns the decision',
        'Ask the client',
      ],
      answer: 2,
      explanation: "P cannot know whether the coordinator logged COMMIT or ABORT (it might have aborted for its own reasons, such as a timeout). Any unilateral choice could contradict it. This is the blocking problem.",
    },
    {
      kind: 'mcq',
      prompt: "What does presumed abort allow a recovering coordinator to do?",
      options: [
        'Commit all prepared transactions',
        'Answer "abort" for any transaction with no decision record in its log',
        'Skip the prepare phase',
        'Avoid writing COMMIT records',
      ],
      answer: 1,
      explanation: "No logged decision means the commit point was never reached, so abort is safe. It also saves force-writing ABORT records.",
    },
    {
      kind: 'predict',
      prompt: "A coordinator decides from the votes it received. What does it print?",
      code: `package main

import "fmt"

func main() {
	votes := map[string]bool{"a": true, "b": true}
	expected := []string{"a", "b", "c"} // c never answered before the timeout
	decision := "commit"
	for _, p := range expected {
		if yes, ok := votes[p]; !ok || !yes {
			decision = "abort"
		}
	}
	fmt.Println(decision)
}`,
      answer: `abort`,
      explanation: "Commit requires an explicit YES from every participant. A missing vote is treated as NO; the coordinator may abort at any time before it logs COMMIT.",
    },
  ],
  exercises: [
    {
      id: 'b4-2pc-participant',
      title: 'A participant that keeps its promise',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement the participant side of 2PC. States: `Working`, `Prepared`, `Committed`, `Aborted`.",
        "- `Prepare(canCommit bool) bool`: from `Working`, vote YES (→ `Prepared`) if `canCommit`, else vote NO (→ `Aborted`). From any other state, return true only if already `Prepared` or `Committed` (a duplicate PREPARE) and change nothing.\n- `Decide(commit bool)`: from `Prepared`, move to `Committed` or `Aborted`. A decision to abort also applies in `Working`. Duplicate decisions are ignored; never move between `Committed` and `Aborted`.\n- `OnTimeout() string`: in `Working`, abort and return `\"abort\"`; in `Prepared`, return `\"ask-coordinator\"` and stay prepared; otherwise return `\"none\"`.",
      ),
      starter: `package main

import "fmt"

type State int

const (
	Working State = iota
	Prepared
	Committed
	Aborted
)

type Participant struct{ S State }

func (p *Participant) Prepare(canCommit bool) bool {
	p.S = Prepared
	return true
}

func (p *Participant) Decide(commit bool) {
	if commit {
		p.S = Committed
	} else {
		p.S = Aborted
	}
}

func (p *Participant) OnTimeout() string {
	p.S = Aborted
	return "abort"
}

func main() {
	p := &Participant{}
	fmt.Println(p.Prepare(true), p.OnTimeout(), p.S)
}`,
      solution: `package main

import "fmt"

type State int

const (
	Working State = iota
	Prepared
	Committed
	Aborted
)

type Participant struct{ S State }

func (p *Participant) Prepare(canCommit bool) bool {
	switch p.S {
	case Working:
		if canCommit {
			p.S = Prepared
			return true
		}
		p.S = Aborted
		return false
	case Prepared, Committed:
		return true
	default:
		return false
	}
}

func (p *Participant) Decide(commit bool) {
	switch p.S {
	case Prepared:
		if commit {
			p.S = Committed
		} else {
			p.S = Aborted
		}
	case Working:
		if !commit {
			p.S = Aborted
		}
	}
}

func (p *Participant) OnTimeout() string {
	switch p.S {
	case Working:
		p.S = Aborted
		return "abort"
	case Prepared:
		return "ask-coordinator"
	default:
		return "none"
	}
}

func main() {
	p := &Participant{}
	fmt.Println(p.Prepare(true), p.OnTimeout(), p.S)
}`,
      hints: [
        "Switch on the current state in every method; most transitions are only legal from one state.",
        "A timeout in Prepared must not change the state.",
        "Committed and Aborted are final: ignore everything that would move out of them.",
      ],
      check: { type: 'test', testCode: `package main

import "testing"

func TestVotes(t *testing.T) {
	p := &Participant{}
	if !p.Prepare(true) || p.S != Prepared {
		t.Fatal("YES vote should move to Prepared")
	}
	q := &Participant{}
	if q.Prepare(false) || q.S != Aborted {
		t.Fatal("NO vote should move to Aborted")
	}
}

func TestPreparedTimeoutKeepsPromise(t *testing.T) {
	p := &Participant{}
	p.Prepare(true)
	if got := p.OnTimeout(); got != "ask-coordinator" || p.S != Prepared {
		t.Fatalf("timeout in Prepared: got %q, state %v; must stay prepared and ask", got, p.S)
	}
	p.Decide(true)
	if p.S != Committed {
		t.Fatal("should commit after the decision arrives")
	}
}

func TestWorkingTimeoutAborts(t *testing.T) {
	p := &Participant{}
	if got := p.OnTimeout(); got != "abort" || p.S != Aborted {
		t.Fatalf("timeout before voting: got %q, state %v", got, p.S)
	}
	if p.Prepare(true) {
		t.Fatal("an aborted participant must not vote YES")
	}
}

func TestFinalStates(t *testing.T) {
	p := &Participant{}
	p.Prepare(true)
	p.Decide(true)
	p.Decide(false) // duplicate/conflicting message must not undo a commit
	if p.S != Committed {
		t.Fatal("moved out of Committed")
	}
	if !p.Prepare(true) {
		t.Fatal("duplicate PREPARE after commit should still answer YES")
	}
	if p.OnTimeout() != "none" {
		t.Fatal("timeout after decision should do nothing")
	}
	q := &Participant{}
	q.Decide(true) // commit without a vote is ignored
	if q.S != Working {
		t.Fatal("a commit decision cannot apply to a participant that never voted")
	}
	q.Decide(false)
	if q.S != Aborted {
		t.Fatal("abort decision should apply in Working")
	}
}` },
      expectedOutputDescription: "All four tests pass: votes, the in-doubt timeout rule, unilateral abort before voting, and final states.",
    },
  ],
  realWorld: md(
    "- **PostgreSQL** exposes 2PC through `PREPARE TRANSACTION`, `COMMIT PREPARED` and `ROLLBACK PREPARED`, intended for external transaction managers ([PostgreSQL: PREPARE TRANSACTION](https://www.postgresql.org/docs/current/sql-prepare-transaction.html), [two-phase transactions](https://www.postgresql.org/docs/current/two-phase.html)).\n- **Spanner** runs 2PC across Paxos groups, with a group leader as coordinator, so the coordinator's state is replicated ([Spanner, OSDI 2012](https://static.googleusercontent.com/media/research.google.com/en//archive/spanner-osdi2012.pdf)).\n- **Gray and Lamport's *Consensus on Transaction Commit*** shows that 2PC is the degenerate case of Paxos Commit with one coordinator, and how replicating the coordinator removes blocking ([Microsoft Research](https://www.microsoft.com/en-us/research/publication/consensus-on-transaction-commit/)).",
  ),
  goConnection: {
    lessons: ['l5-transactions', 'l5-database-sql-pitfalls', 'l2-errors', 'l4-context-cancel'],
    note: md(
      "From Go, a participant is usually a `*sql.Tx` (`l5-transactions`). Note that `database/sql` has no portable 2PC API: you would issue `PREPARE TRANSACTION 'id'` as SQL on a dedicated connection, and the prepared transaction then outlives that connection, which is exactly why it is easy to leak (`l5-database-sql-pitfalls`). Model protocol participants as explicit state machines with `switch` on state, as in the exercise, so illegal transitions are impossible to write by accident.",
    ),
  },
  summary: [
    "2PC: PREPARE and vote, then a durable decision (the commit point), then COMMIT or ABORT to all.",
    "A YES vote is a promise; a prepared participant may not decide alone.",
    "If the coordinator fails between the phases, participants block with locks held: 2PC is a blocking protocol.",
    "Presumed abort lets a recovering coordinator abort transactions with no logged decision; it requires a durable log.",
    "Replicated coordinators (Paxos Commit, Spanner) remove blocking; across services, sagas and outboxes usually fit better.",
  ],
  furtherReading: [
    { title: 'Gray & Lamport: Consensus on Transaction Commit', url: 'https://www.microsoft.com/en-us/research/publication/consensus-on-transaction-commit/', kind: 'spec' },
    { title: 'PostgreSQL: Two-Phase Transactions', url: 'https://www.postgresql.org/docs/current/two-phase.html', kind: 'official' },
    { title: 'Patterns of Distributed Systems: Two-Phase Commit', url: 'https://martinfowler.com/articles/patterns-of-distributed-systems/two-phase-commit.html', kind: 'blog' },
    { title: 'Two-phase commit protocol (Wikipedia)', url: 'https://en.wikipedia.org/wiki/Two-phase_commit_protocol', kind: 'tutorial' },
    { title: 'Designing Data-Intensive Applications (Kleppmann), chapter 9', url: 'https://dataintensive.net/', kind: 'book' },
  ],
  thinking: {
    model: 'Two-phase commit is a wedding: everyone first says "I do" (and may not change their mind afterwards), then the officiant writes the decision in the register and announces it. If the officiant collapses between the vows and the announcement, every guest waits, holding their locks.',
    questions: [
      'Who is the coordinator, and where is its decision durably recorded?',
      'Once a participant votes yes, what is it promising, and what locks does it hold while it waits?',
      'If the coordinator crashes after the votes, how long are participants stuck?',
      'On recovery, how does the coordinator decide transactions with no logged decision?',
      'Are all participants inside one system or team, or spread across services owned by different teams?',
    ],
    approach: [
      'Draw the timeline: PREPARE, votes, durable decision (the commit point), then COMMIT or ABORT to each participant.',
      'Mark at each point what each side has durably logged and what it may decide on its own.',
      'Inject a coordinator crash at every point and say what each participant does.',
      'If blocking is unacceptable, use a replicated coordinator, or redesign as a saga with compensations and an outbox.',
    ],
    rulesOfThumb: [
      '2PC fits inside one database system or tightly managed group of resources; across team-owned services, prefer sagas.',
      'Log the decision before sending COMMIT; the log entry is the commit point.',
      'A prepared participant must never abort on a timeout.',
      'Monitor prepared transactions that are left hanging; they hold locks and block vacuuming or cleanup.',
    ],
    misconceptions: [
      { myth: '3PC fixes 2PC\'s blocking problem in real networks.', reality: '3PC avoids blocking only under assumptions about timing that real networks break; production systems remove blocking by replicating the coordinator with consensus.' },
    ],
    models: ['coordination-is-expensive', 'what-if-it-fails', 'invariants-first'],
  },
}
