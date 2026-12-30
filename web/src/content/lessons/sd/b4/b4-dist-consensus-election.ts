import type { Lesson } from '../../../../types/content.ts'
import { fence, md } from './md.ts'

export const lesson: Lesson = {
  id: 'b4-dist-consensus-election',
  moduleId: 'b4-m4-consensus',
  title: 'Consensus and leader election',
  minutes: 45,
  objectives: [
    'Explain what consensus provides (one agreed sequence of decisions) and why it needs a majority',
    'Walk through a Raft election: terms, randomized timeouts, RequestVote, majorities and split votes',
    'Explain the election restriction and the commit rule that keep committed entries safe',
    'Know when to use a consensus system (etcd, Consul, ZooKeeper) instead of building one, and how leases and fencing tokens fit in',
    'Implement Raft\'s vote-granting and commit-index rules in Go',
  ],
  skills: ['distributed', 'system-design', 'concurrency'],
  glossary: ['sd-consensus', 'sd-raft', 'sd-leader-election', 'sd-replicated-state-machine', 'sd-coordination-service', 'sd-split-brain', 'sd-lease', 'sd-fencing-token', 'sd-heartbeat', 'sd-quorum'],
  intro: md(
    "The previous lesson ended with a hard problem: when a leader dies, *who decides* which follower takes over, and how do we make sure everyone agrees, even if messages are lost and the old leader comes back? That decision is an instance of **consensus**: getting a group of machines to agree on a value (a leader, a configuration, the next log entry) such that once decided, it never changes, despite crashes.",
    "Consensus algorithms such as **Paxos** and **Raft** solve it for crash failures with a simple rule: nothing is decided without a **majority**. Any two majorities overlap, so two conflicting decisions can never both be made. A 5-node cluster keeps working with 2 nodes down; with 3 down it stops making progress rather than risk disagreeing.",
    "Raft was designed to be understandable. It elects a **leader** for each **term**, the leader appends client commands to a **replicated log**, and an entry is **committed** once a majority stores it. Every replica applies committed entries in order to the same state machine, so they all end up in the same state. This lesson focuses on the election, the part you most often need to reason about in production.",
  ),
  analogy: md(
    "A club of five elects a chair. Each meeting period has a number (the term). Any member who has not heard from a chair for a while (their personal, slightly random patience) declares themselves a candidate for the next period and asks for votes. Each member votes for at most one candidate per period, and only for a candidate whose copy of the minutes is at least as complete as their own. Three votes wins. If two candidates split the vote, nobody wins; after another random wait someone tries again for the following period.",
    "A former chair who returns from a long trip and sees a higher period number immediately sits down: higher terms always win.",
  ),
  visual: {
    spec: { kind: 'dist', props: { experiment: 'leader-election', nodes: 5 } },
    caption: md(
      "Five Raft nodes with randomized election timeouts. Watch the first node to time out become a candidate, collect votes and start sending heartbeats. Crash the leader, partition it into a minority, or give two nodes the same timeout to force a split vote, and follow the term number. **Simulation** of Raft's election protocol with message delays you control.",
    ),
  },
  moreVisuals: [
    {
      spec: { kind: 'dist', props: { experiment: 'distributed-lock' } },
      caption: md(
        "Leader election is often used through a *lock with a lease*. Pause the lock holder (a long GC pause) past its lease expiry and see a second client acquire the lock. Then enable fencing tokens and watch the storage reject the paused client's late write. Simulation.",
      ),
    },
  ],
  internals: md(
    "### Raft leader election (from the Raft paper, section 5.2 and Figure 2)",
    "- Each server is a **follower**, **candidate** or **leader**, and stores a `currentTerm` and `votedFor` (persisted to disk before answering).\n- Terms act as a logical clock. **Any** message carrying a higher term makes the receiver update its term and become a follower. Messages with a lower term are rejected.\n- A follower that hears nothing from a leader (no `AppendEntries`, including empty heartbeats) and grants no vote for an **election timeout** becomes a candidate: it increments its term, votes for itself, and sends `RequestVote(term, candidateId, lastLogIndex, lastLogTerm)` to all others.\n- A server grants its vote if the request's term is not older than its own, it has not voted for someone else in this term, and the candidate's log is **at least as up-to-date** as its own: a later last-entry term wins; with equal last terms, the longer log wins. This is the **election restriction**.\n- A candidate that receives votes from a **majority** becomes leader and sends heartbeats to assert authority and prevent new elections. If it hears from a leader with a term at least as large, it steps down. If nobody wins (split vote), candidates time out and start a new election in the next term.\n- Election timeouts are **randomized** (the paper suggests e.g. 150–300 ms) so that usually one server times out first and wins before others start. The paper's timing requirement: broadcastTime ≪ electionTimeout ≪ MTBF.",
    "### Why committed entries survive elections",
    "An entry is committed once the leader has stored it on a majority. Any future leader needs votes from a majority, which overlaps that one, and the election restriction means a voter holding the committed entry will not vote for a candidate whose log lacks it. So every future leader has every committed entry. One subtlety (section 5.4.2): a leader only advances its commit index by counting replicas for entries **from its own current term**; older entries become committed indirectly. The second exercise implements that rule.",
    "### General theory",
    "- **FLP impossibility** (Fischer, Lynch, Paterson, 1985): in a fully asynchronous system with even one crash failure, no deterministic algorithm can guarantee consensus terminates. Raft and Paxos are always *safe* (never decide two different values) and are *live* only when the network is timely enough: during long partitions or message storms they may elect no leader.\n- Majorities mean a cluster of 2f + 1 nodes tolerates f crashed nodes. Even sizes add cost without adding tolerance: 4 nodes tolerate 1 failure, same as 3.\n- These algorithms handle **crash** failures, not malicious (Byzantine) nodes.",
    "### Simplifications in the Go example",
    "Time advances in 10 ms ticks; messages are delivered instantly; timeouts are fixed per node instead of random, so the run is deterministic; log replication is reduced to \"append an entry on three nodes\". Nothing is persisted. It is a teaching model of the election rules, not a Raft implementation.",
  ),
  deepDive: md(
    "### Leases, locks and fencing tokens",
    "Many systems use a consensus store (etcd, ZooKeeper, Consul) to elect a leader among *application* processes: whoever holds a lock/lease is leader. A lease expires after a time, so a crashed holder does not block forever. The danger is a holder that is **paused** (GC, VM migration, swapped out) past its lease and then resumes acting as leader while a new one exists.",
    "The fix is a **fencing token**: every acquisition returns a number that increases with each grant (etcd revisions, ZooKeeper zxids, or your own counter). The protected resource remembers the highest token it has seen and rejects requests with a lower one:",
    fence(`client 1: acquire -> token 33 ... (long GC pause, lease expires) ...  write(token=33) -> REJECTED
client 2:                       acquire -> token 34  write(token=34) -> ok, storage remembers 34`, 'text'),
    "Martin Kleppmann's post *How to do distributed locking* (further reading) walks through this failure in detail. Raft's term number is the same idea built into the protocol.",
    "### Beyond elections",
    "Raft also covers log replication (`AppendEntries` with consistency checks that repair divergent follower logs), membership changes, log compaction with snapshots, and linearizable reads (the leader must confirm it is still leader, e.g. with a round of heartbeats, before answering).",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Go workers electing a leader through etcd',
        design: {
          nodes: [
            { id: 'w', kind: 'worker', label: 'Scheduler workers (Go)', x: 180, y: 300, replicas: 3, config: { role: 'one active leader, others standby', lease: '10s TTL' } },
            { id: 'etcd', kind: 'etcd', label: 'etcd cluster (Raft)', x: 500, y: 150, replicas: 5, config: { quorum: 3, tolerates: '2 member failures' } },
            { id: 'db', kind: 'postgres', label: 'Jobs database', x: 800, y: 300, replicas: 2, config: { fencing: 'reject writes with stale leader token' } },
            { id: 'q', kind: 'kafka', label: 'Task topic', x: 500, y: 470, replicas: 3 },
            { id: 'exec', kind: 'worker', label: 'Executors (Go)', x: 800, y: 470, replicas: 4 },
            { id: 'mon', kind: 'monitoring', label: 'Monitoring', x: 180, y: 110 },
          ],
          edges: [
            { id: 'e1', from: 'w', to: 'etcd', protocol: 'grpc', label: 'campaign / keepalive' },
            { id: 'e2', from: 'w', to: 'db', protocol: 'sql', label: 'schedule (with token)' },
            { id: 'e3', from: 'w', to: 'q', protocol: 'kafka', async: true, label: 'publish tasks' },
            { id: 'e4', from: 'q', to: 'exec', protocol: 'kafka', async: true },
            { id: 'e5', from: 'exec', to: 'db', protocol: 'sql' },
            { id: 'e6', from: 'w', to: 'mon', protocol: 'otlp', async: true, label: 'leader changes' },
          ],
          flows: [
            {
              id: 'f1', name: 'Elect, act, fail over',
              steps: [
                { edge: 'e1', note: 'Each worker campaigns for the leader key under a lease. etcd (itself replicated with Raft) makes exactly one of them leader and returns its revision as a fencing token.' },
                { edge: 'e1', reverse: true, note: 'Worker A is leader with token 1042; B and C watch the key.' },
                { edge: 'e2', note: 'A writes schedule decisions with token 1042; the database rejects any token lower than the highest seen.' },
                { edge: 'e3', note: 'A publishes tasks for executors.' },
                { edge: 'e4' },
                { edge: 'e1', note: 'A stops renewing (crash or long pause). The lease expires; B wins with a higher revision.' },
                { edge: 'e6', note: 'Alert on frequent leader changes: usually timeouts too tight or an unhealthy network.' },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "You rarely implement Raft yourself. Applications get consensus by delegating to a small replicated coordination service (etcd, Consul, ZooKeeper), usually 3 or 5 members, and use it for leader election, configuration and locks. The application's own data path stays outside the consensus cluster, and fencing tokens protect it from deposed leaders.",
    ),
  },
  tradeoffs: md(
    "- **Consensus vs simpler replication.** Consensus gives one authoritative order of decisions and automatic, safe failover. Costs: a majority round trip per decision (latency, especially across regions), unavailability when a majority is unreachable, and operational care (disk latency, member changes).\n- **Cluster size.** 3 members tolerate 1 failure with the lowest write latency; 5 tolerate 2 and are the common choice for critical control planes; larger clusters add read capacity at the cost of slower writes. Prefer odd sizes.\n- **Election timeout.** Short timeouts fail over faster but cause spurious elections under GC pauses or network jitter (each costs a brief write outage). Long timeouts mean longer outages when the leader really dies. Keep it well above the broadcast time and your worst common pause.\n- **Use a coordination service vs embed a Raft library.** etcd/Consul/ZooKeeper are battle-tested and shared; embedding a library such as `hashicorp/raft` or `etcd-io/raft` makes your service self-contained but makes you responsible for persistence, snapshots and membership changes.\n- **Leases vs pure consensus for reads.** A leader lease lets the leader serve reads locally without a round trip, but relies on bounded clock drift; confirming leadership per read is safer and slower.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"strings"
)

type Role int

const (
	Follower Role = iota
	Candidate
	Leader
)

type Node struct {
	ID       string
	Up       bool
	Role     Role
	Term     int
	VotedFor string
	Log      []int // term of each entry
	Timeout  int   // election timeout in ms (randomized in real Raft; fixed here)
	Elapsed  int   // ms since last heartbeat / granted vote
}

func (n *Node) last() (term, index int) {
	if len(n.Log) == 0 {
		return 0, 0
	}
	return n.Log[len(n.Log)-1], len(n.Log)
}

// RequestVote is the receiver side of the RPC (Raft paper, Figure 2).
func (n *Node) RequestVote(term int, cand string, lastTerm, lastIndex int) (bool, string) {
	if term < n.Term {
		return false, "stale term"
	}
	if term > n.Term { // newer term: adopt it and step down
		n.Term, n.VotedFor, n.Role = term, "", Follower
	}
	if n.VotedFor != "" && n.VotedFor != cand {
		return false, "already voted"
	}
	myTerm, myIndex := n.last()
	if lastTerm < myTerm || (lastTerm == myTerm && lastIndex < myIndex) {
		return false, "my log is newer"
	}
	n.VotedFor = cand
	n.Elapsed = 0 // granting a vote resets the election timer
	return true, ""
}

type Cluster struct{ Nodes []*Node }

func (c *Cluster) election(now int, cand *Node) {
	cand.Role, cand.Term, cand.VotedFor, cand.Elapsed = Candidate, cand.Term+1, cand.ID, 0
	votes := 1
	var tally []string
	lt, li := cand.last()
	for _, n := range c.Nodes {
		if n == cand {
			continue
		}
		if !n.Up {
			tally = append(tally, n.ID+":down")
			continue
		}
		ok, why := n.RequestVote(cand.Term, cand.ID, lt, li)
		if ok {
			votes++
			tally = append(tally, n.ID+":yes")
		} else {
			tally = append(tally, n.ID+":no("+why+")")
		}
	}
	result := "lost"
	if votes > len(c.Nodes)/2 {
		cand.Role, result = Leader, "LEADER"
	}
	fmt.Printf("t=%3dms %s term %d: %d/%d votes [%s] -> %s\\n",
		now, cand.ID, cand.Term, votes, len(c.Nodes), strings.Join(tally, " "), result)
}

func (c *Cluster) leader() *Node {
	for _, n := range c.Nodes {
		if n.Up && n.Role == Leader {
			return n
		}
	}
	return nil
}

func (c *Cluster) tick(now int) {
	for _, n := range c.Nodes {
		if !n.Up || n.Role == Leader {
			continue
		}
		n.Elapsed += 10
		if n.Elapsed >= n.Timeout {
			c.election(now, n)
		}
	}
	if l := c.leader(); l != nil && now%50 == 0 { // heartbeat (empty AppendEntries)
		for _, n := range c.Nodes {
			if n.Up && n != l && n.Term <= l.Term {
				n.Term, n.Role, n.Elapsed = l.Term, Follower, 0
			}
		}
	}
}

func main() {
	c := &Cluster{}
	for i, to := range []int{150, 220, 260, 180, 300} {
		c.Nodes = append(c.Nodes, &Node{ID: fmt.Sprintf("n%d", i+1), Up: true, Timeout: to})
	}
	for now := 10; now <= 700; now += 10 {
		if now == 200 { // leader n1 replicates one entry to n2 and n3 only
			for _, n := range c.Nodes[:3] {
				n.Log = append(n.Log, 1)
			}
			fmt.Println("t=200ms n1 appends entry 1 (term 1) on n1 n2 n3: majority, committed")
		}
		if now == 400 {
			c.Nodes[0].Up = false
			fmt.Println("t=400ms n1 crashes")
		}
		c.tick(now)
	}
}`,
    expectedOutput: `t=150ms n1 term 1: 5/5 votes [n2:yes n3:yes n4:yes n5:yes] -> LEADER
t=200ms n1 appends entry 1 (term 1) on n1 n2 n3: majority, committed
t=400ms n1 crashes
t=530ms n4 term 2: 2/5 votes [n1:down n2:no(my log is newer) n3:no(my log is newer) n5:yes] -> lost
t=570ms n2 term 3: 4/5 votes [n1:down n3:yes n4:yes n5:yes] -> LEADER`,
  },
  walkthrough: [
    { lines: [8, 32], text: "A node's state: role, current term, who it voted for this term, its log (the term of each entry), and its election timer. `last` returns the term and index of the last log entry, which candidates send in `RequestVote`." },
    { lines: [34, 52], text: "The receiver side of `RequestVote`, rule by rule from the Raft paper's Figure 2: reject a stale term; adopt a newer term and step down; refuse if already voted for someone else this term; refuse if the candidate's log is less up-to-date (lower last term, or same last term but shorter). Granting a vote resets the election timer." },
    { lines: [54, 83], text: "`election`: the candidate increments its term, votes for itself, and asks every live node. It becomes leader with more than half of **all** nodes (5 here, so 3 votes), counting down nodes as non-votes. The printed tally shows each voter's reason." },
    { lines: [85, 111], text: "Each 10 ms tick advances every follower's timer and starts an election when it reaches the node's timeout. Every 50 ms a live leader sends heartbeats, which reset followers' timers and bring stragglers to its term." },
    { lines: [113, 131], text: "Timeouts are 150, 220, 260, 180 and 300 ms (fixed for determinism; real Raft randomizes them). At 200 ms the leader's entry reaches n1, n2, n3: a majority, so it is committed. At 400 ms n1 crashes." },
    { lines: [125, 131], text: "Read the output: n1 times out first and wins term 1 with all votes. After the crash, n4 (shortest remaining timeout) times out first, but n2 and n3 refuse: their logs hold the committed entry and n4's does not. With only 2 of 5 votes, n4 loses. Then n2 times out, runs for term 3 with an up-to-date log, and wins. The committed entry survived the leader change, which is exactly what the election restriction guarantees." },
  ],
  failureExperiment: {
    spec: { kind: 'dist', props: { experiment: 'leader-election', nodes: 5 } },
    instructions: md(
      "Probe safety and liveness separately.",
      "1. Let the cluster elect a leader and note the term. Crash the leader. **Expect:** after roughly one election timeout, a new leader in a higher term.\n2. **Partition the leader with one follower** (2 nodes) from the other 3. **Expect:** the majority side elects a new leader in a higher term; the old leader keeps believing it leads but cannot commit anything (it cannot reach a majority). Heal the partition. **Expect:** the old leader sees the higher term and steps down; its uncommitted entries are discarded.\n3. **Force a split vote:** give two nodes identical timeouts and crash the leader. **Expect:** both become candidates in the same term, split the votes, nobody wins, and a later election (next term) succeeds. Randomized timeouts make repeated splits unlikely.\n4. **Lose the majority:** crash 3 of 5 nodes. **Expect:** no leader can be elected; terms keep increasing as the survivors retry, and nothing is committed. Safety is preserved by giving up liveness.",
    ),
  },
  production: md(
    "- **Use 3 or 5 members** spread across failure domains (zones); losing a majority means a full outage of whatever depends on the cluster (for Kubernetes, the API server cannot write state to etcd).\n- **Disk and network latency matter.** Raft persists term, vote and log entries before replying; slow fsync shows up as slow writes and missed heartbeats. etcd publishes hardware and tuning guidance; watch its leader-change and proposal-failure metrics.\n- **Tune timeouts to the environment**, especially across regions: heartbeat interval and election timeout must exceed real round trips by a wide margin.\n- **Leader election from Go:** etcd's Go client has a `concurrency` package with sessions (leases kept alive in the background) and an `Election` type; Kubernetes controllers use leases (`client-go`'s leader election). Always pass the fencing token (revision) to the resources you modify, and stop work as soon as your session is lost.\n- **Plan membership changes** (adding/removing members one at a time), backups (etcd snapshots) and disaster recovery from losing a majority, which needs manual intervention.",
  ),
  mistakes: [
    {
      title: 'Running an even number of members',
      explanation: "A 4-member cluster needs 3 for a majority, so it tolerates only 1 failure: the same as 3 members, with more machines to fail and slower writes. A 2-member cluster tolerates none. Use odd sizes (3, 5, 7). The etcd FAQ makes the same recommendation.",
    },
    {
      title: 'Treating a lease as a guarantee that you are still the leader',
      wrong: `if lock.Held() {
	time.Sleep(gcPauseOrSlowIO) // anything can happen here
	db.Exec("UPDATE jobs SET owner = $1", me) // may run after the lease expired
}`,
      right: `token := lock.Token() // monotonically increasing per acquisition
res, err := db.Exec("UPDATE jobs SET owner = $1, token = $2 WHERE token <= $2", me, token)
// storage rejects writes carrying an older token: 0 rows affected means you were deposed`,
      explanation: "Between checking the lease and acting on it, the process can pause for longer than the lease. A new leader is elected, and the old one wakes up and writes anyway. Only the resource can reliably reject the stale leader, so pass a fencing token and make the write conditional on it.",
    },
    {
      title: 'Granting votes without checking whether the candidate\'s log is up-to-date',
      wrong: `if req.Term >= v.CurrentTerm && (v.VotedFor == "" || v.VotedFor == req.CandidateID) {
	v.VotedFor = req.CandidateID
	return true
}`,
      right: `upToDate := req.LastLogTerm > v.LastLogTerm ||
	(req.LastLogTerm == v.LastLogTerm && req.LastLogIndex >= v.LastLogIndex)
if req.Term >= v.CurrentTerm && (v.VotedFor == "" || v.VotedFor == req.CandidateID) && upToDate {
	...
}`,
      explanation: "Without the election restriction, a node that missed committed entries can win an election and then overwrite those entries on everyone else: committed data lost. (The wrong version also forgets to adopt a newer term and clear `VotedFor` first.)",
    },
  ],
  bestPractices: [
    "Do not build consensus yourself; use etcd, Consul or ZooKeeper, or a well-tested Raft library.",
    "Run 3 or 5 members across independent failure domains, on low-latency disks.",
    "Protect every action of an elected leader with a fencing token checked by the resource.",
    "Set election timeouts well above round-trip time and typical pause times, and alert on frequent leader changes.",
    "Keep the consensus cluster small and focused on coordination data, not bulk application data.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: "For each cluster size n, the program prints n, the majority size, and how many failures the cluster tolerates.",
      code: `package main

import "fmt"

func main() {
	for _, n := range []int{3, 4, 5, 6, 7} {
		majority := n/2 + 1
		fmt.Println(n, majority, n-majority)
	}
}`,
      answer: `3 2 1
4 3 1
5 3 2
6 4 2
7 4 3`,
      explanation: "Majority = n/2 + 1 (integer division). Tolerated failures = n − majority. Going from 3 to 4 or from 5 to 6 adds a node without adding tolerance, which is why consensus clusters use odd sizes.",
    },
    {
      kind: 'mcq',
      prompt: "In Raft, a server with `currentTerm = 7` that has already voted for n2 in term 7 receives `RequestVote(term=8, candidate=n4, ...)` with an up-to-date log. What does it do?",
      options: [
        'Rejects: it already voted this term',
        'Updates its term to 8, clears its vote, and grants the vote to n4',
        'Ignores the message until its own timeout fires',
        'Grants the vote but stays in term 7',
      ],
      answer: 1,
      explanation: "Any RPC with a higher term makes the receiver adopt that term and become a follower; `votedFor` applies per term, so in term 8 it has not voted yet and can grant n4's request.",
    },
    {
      kind: 'mcq',
      prompt: "Why does Raft randomize election timeouts?",
      options: [
        'To make elections fair between nodes',
        'To make it unlikely that several followers become candidates at the same moment and split the vote',
        'Because clocks on different machines are not synchronized',
        'To guarantee an election always finishes within 300 ms',
      ],
      answer: 1,
      explanation: "If all followers timed out together they would all vote for themselves and nobody would get a majority, repeatedly. Random timeouts usually let one server time out first and win before others start. No timeout scheme can *guarantee* termination (FLP); randomization makes it overwhelmingly likely.",
    },
    {
      kind: 'findbug',
      prompt: "This leader-side code decides when a log entry is committed. Which line violates Raft's commit rule?",
      code: `func (l *Leader) maybeCommit() {
	for n := len(l.log); n > l.commitIndex; n-- {
		count := 0
		for _, m := range l.matchIndex {
			if m >= n {
				count++
			}
		}
		if count > len(l.matchIndex)/2 { // entry n is on a majority
			l.commitIndex = n
			return
		}
	}
}`,
      bugLines: [9],
      explanation: "A leader may only commit by counting replicas for entries **from its current term** (`l.log[n-1].Term == l.currentTerm`). The Raft paper (section 5.4.2, Figure 8) shows an entry from an older term that is on a majority can still be overwritten by a later leader. The check on line 9 needs that extra condition.",
    },
  ],
  exercises: [
    {
      id: 'b4-raft-vote',
      title: 'Raft RequestVote receiver rules',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement `HandleRequestVote(v, req)` following the four rules in the doc comment (Raft paper, Figure 2 and section 5.4.1). Update `v` exactly as Raft would: adopt a newer term (clearing `VotedFor`) even when the vote is then refused, and record `VotedFor` when granting.",
      ),
      starter: `package main

import "fmt"

// Voter is the persistent state a Raft server consults when asked for a vote.
type Voter struct {
	CurrentTerm  int
	VotedFor     string // "" = no vote cast in CurrentTerm
	LastLogTerm  int
	LastLogIndex int
}

type VoteRequest struct {
	Term         int
	CandidateID  string
	LastLogTerm  int
	LastLogIndex int
}

// HandleRequestVote applies the Raft RequestVote receiver rules and returns
// whether the vote is granted. It updates v as Raft would:
//  1. If req.Term < v.CurrentTerm: reject.
//  2. If req.Term > v.CurrentTerm: adopt req.Term and clear VotedFor.
//  3. Grant only if VotedFor is "" or already req.CandidateID, AND the
//     candidate's log is at least as up-to-date as ours: a higher last term
//     wins; with equal last terms, the longer log wins (or ties).
//  4. When granting, record VotedFor = req.CandidateID.
func HandleRequestVote(v *Voter, req VoteRequest) bool {
	// TODO: rules 1-4
	return false
}

func main() {
	v := &Voter{CurrentTerm: 2, LastLogTerm: 2, LastLogIndex: 5}
	fmt.Println(HandleRequestVote(v, VoteRequest{3, "n4", 1, 9}), v.CurrentTerm, v.VotedFor)
	fmt.Println(HandleRequestVote(v, VoteRequest{3, "n2", 2, 5}), v.VotedFor)
	fmt.Println(HandleRequestVote(v, VoteRequest{3, "n3", 2, 6}), v.VotedFor)
}`,
      solution: `package main

import "fmt"

// Voter is the persistent state a Raft server consults when asked for a vote.
type Voter struct {
	CurrentTerm  int
	VotedFor     string // "" = no vote cast in CurrentTerm
	LastLogTerm  int
	LastLogIndex int
}

type VoteRequest struct {
	Term         int
	CandidateID  string
	LastLogTerm  int
	LastLogIndex int
}

// HandleRequestVote applies the Raft RequestVote receiver rules and returns
// whether the vote is granted. It updates v as Raft would:
//  1. If req.Term < v.CurrentTerm: reject.
//  2. If req.Term > v.CurrentTerm: adopt req.Term and clear VotedFor.
//  3. Grant only if VotedFor is "" or already req.CandidateID, AND the
//     candidate's log is at least as up-to-date as ours: a higher last term
//     wins; with equal last terms, the longer log wins (or ties).
//  4. When granting, record VotedFor = req.CandidateID.
func HandleRequestVote(v *Voter, req VoteRequest) bool {
	if req.Term < v.CurrentTerm {
		return false
	}
	if req.Term > v.CurrentTerm {
		v.CurrentTerm, v.VotedFor = req.Term, ""
	}
	if v.VotedFor != "" && v.VotedFor != req.CandidateID {
		return false
	}
	upToDate := req.LastLogTerm > v.LastLogTerm ||
		(req.LastLogTerm == v.LastLogTerm && req.LastLogIndex >= v.LastLogIndex)
	if !upToDate {
		return false
	}
	v.VotedFor = req.CandidateID
	return true
}

func main() {
	v := &Voter{CurrentTerm: 2, LastLogTerm: 2, LastLogIndex: 5}
	fmt.Println(HandleRequestVote(v, VoteRequest{3, "n4", 1, 9}), v.CurrentTerm, v.VotedFor)
	fmt.Println(HandleRequestVote(v, VoteRequest{3, "n2", 2, 5}), v.VotedFor)
	fmt.Println(HandleRequestVote(v, VoteRequest{3, "n3", 2, 6}), v.VotedFor)
}`,
      hints: [
        "Handle the terms first: reject older terms, adopt newer ones.",
        "Then check `VotedFor`: empty or the same candidate is fine (a candidate may resend its request).",
        "Up-to-date: `req.LastLogTerm > v.LastLogTerm || (req.LastLogTerm == v.LastLogTerm && req.LastLogIndex >= v.LastLogIndex)`.",
      ],
      check: { type: 'test', testCode: `package main

import "testing"

func TestHandleRequestVote(t *testing.T) {
	cases := []struct {
		name      string
		v         Voter
		req       VoteRequest
		grant     bool
		wantTerm  int
		wantVoted string
	}{
		{"stale term rejected", Voter{5, "", 1, 1}, VoteRequest{4, "a", 9, 9}, false, 5, ""},
		{"fresh term, equal log: grant", Voter{1, "", 1, 3}, VoteRequest{2, "a", 1, 3}, true, 2, "a"},
		{"newer term clears old vote", Voter{1, "b", 1, 3}, VoteRequest{2, "a", 1, 3}, true, 2, "a"},
		{"already voted for someone else this term", Voter{2, "b", 1, 3}, VoteRequest{2, "a", 1, 3}, false, 2, "b"},
		{"repeat request from same candidate", Voter{2, "a", 1, 3}, VoteRequest{2, "a", 1, 3}, true, 2, "a"},
		{"candidate's last term older: reject even if longer", Voter{3, "", 3, 2}, VoteRequest{4, "a", 2, 10}, false, 4, ""},
		{"candidate's last term newer: grant even if shorter", Voter{3, "", 2, 10}, VoteRequest{4, "a", 3, 1}, true, 4, "a"},
		{"same last term, shorter log: reject", Voter{3, "", 3, 7}, VoteRequest{4, "a", 3, 6}, false, 4, ""},
		{"same last term, longer log: grant", Voter{3, "", 3, 7}, VoteRequest{4, "a", 3, 8}, true, 4, "a"},
	}
	for _, c := range cases {
		v := c.v
		got := HandleRequestVote(&v, c.req)
		if got != c.grant || v.CurrentTerm != c.wantTerm || v.VotedFor != c.wantVoted {
			t.Errorf("%s: got grant=%t term=%d votedFor=%q; want grant=%t term=%d votedFor=%q",
				c.name, got, v.CurrentTerm, v.VotedFor, c.grant, c.wantTerm, c.wantVoted)
		}
	}
}` },
      expectedOutputDescription: "`TestHandleRequestVote` passes all nine cases, including term adoption on refused votes.",
    },
    {
      id: 'b4-raft-commit',
      title: 'Advance the leader\'s commit index',
      kind: 'challenge',
      difficulty: 'hard',
      prompt: md(
        "Implement `AdvanceCommit(matchIndex, logTerms, currentTerm, commitIndex)`. `matchIndex` has one entry per server **including the leader** (the highest log index known to be stored there). `logTerms[i-1]` is the term of log entry `i`.",
        "Return the largest `N > commitIndex` such that a majority of servers have `matchIndex >= N` **and** `logTerms[N-1] == currentTerm`; if there is none, return `commitIndex` unchanged.",
      ),
      starter: `package main

import "fmt"

// AdvanceCommit returns the leader's new commit index (Raft §5.3/§5.4.2).
// matchIndex holds, for every server INCLUDING the leader, the highest log
// index known to be stored on it. logTerms[i-1] is the term of entry i.
// Find the largest N > commitIndex such that a majority of servers have
// matchIndex >= N and logTerms[N-1] == currentTerm. If none, return commitIndex.
func AdvanceCommit(matchIndex, logTerms []int, currentTerm, commitIndex int) int {
	// TODO
	return commitIndex
}

func main() {
	logTerms := []int{1, 1, 2, 3, 3}
	fmt.Println(AdvanceCommit([]int{5, 4, 4, 1, 0}, logTerms, 3, 2))
}`,
      solution: `package main

import "fmt"

// AdvanceCommit returns the leader's new commit index (Raft §5.3/§5.4.2).
// matchIndex holds, for every server INCLUDING the leader, the highest log
// index known to be stored on it. logTerms[i-1] is the term of entry i.
// Find the largest N > commitIndex such that a majority of servers have
// matchIndex >= N and logTerms[N-1] == currentTerm. If none, return commitIndex.
func AdvanceCommit(matchIndex, logTerms []int, currentTerm, commitIndex int) int {
	for n := len(logTerms); n > commitIndex; n-- {
		if logTerms[n-1] != currentTerm {
			continue
		}
		count := 0
		for _, m := range matchIndex {
			if m >= n {
				count++
			}
		}
		if count > len(matchIndex)/2 {
			return n
		}
	}
	return commitIndex
}

func main() {
	logTerms := []int{1, 1, 2, 3, 3}
	fmt.Println(AdvanceCommit([]int{5, 4, 4, 1, 0}, logTerms, 3, 2))
}`,
      hints: [
        "Try candidates N from the end of the log down to commitIndex + 1; the first that qualifies is the largest.",
        "Skip any N whose entry is from an older term, even if a majority stores it.",
        "Majority means count > len(matchIndex)/2.",
      ],
      check: { type: 'test', testCode: `package main

import "testing"

func TestAdvanceCommit(t *testing.T) {
	logTerms := []int{1, 1, 2, 3, 3} // entries 1..5
	cases := []struct {
		name        string
		match       []int
		term, start int
		want        int
	}{
		{"majority at 4 (term 3)", []int{5, 4, 4, 1, 0}, 3, 2, 4},
		{"majority at 5", []int{5, 5, 5, 1, 0}, 3, 2, 5},
		{"only a minority past 2", []int{5, 5, 2, 2, 0}, 3, 2, 2},
		{"never moves backwards", []int{5, 1, 1, 1, 1}, 3, 3, 3},
		{"entry 3 from an older term is not committed by counting", []int{5, 3, 3, 0, 0}, 3, 2, 2},
		{"three servers, majority is 2", []int{5, 4, 0}, 3, 0, 4},
	}
	for _, c := range cases {
		if got := AdvanceCommit(c.match, logTerms, c.term, c.start); got != c.want {
			t.Errorf("%s: AdvanceCommit(%v, term %d, commit %d) = %d, want %d", c.name, c.match, c.term, c.start, got, c.want)
		}
	}
}` },
      expectedOutputDescription: "`TestAdvanceCommit` passes, including the case where an old-term entry on a majority must not be committed directly.",
    },
  ],
  realWorld: md(
    "- **etcd** is a Raft-based key-value store; its FAQ explains that updates need a majority (quorum = n/2 + 1), recommends odd cluster sizes, and suggests 5 members (tolerating 2 failures) for most deployments ([etcd FAQ](https://etcd.io/docs/v3.5/faq/)). **Kubernetes** keeps all cluster state in etcd ([Kubernetes components](https://kubernetes.io/docs/concepts/overview/components/)), so etcd's quorum is the control plane's availability.\n- **HashiCorp Consul** servers use Raft to agree on state; its docs describe quorum requirements and deployment sizes ([Consul: Consensus](https://developer.hashicorp.com/consul/docs/architecture/consensus)).\n- **The Raft paper** (Ongaro and Ousterhout, *In Search of an Understandable Consensus Algorithm*) and raft.github.io list many open-source implementations, including the Go libraries used by etcd and Consul.\n- **Martin Kleppmann's** *How to do distributed locking* shows how a paused lock holder corrupts data without fencing tokens ([blog post](https://martin.kleppmann.com/2016/02/08/how-to-do-distributed-locking.html)).",
  ),
  goConnection: {
    lessons: ['l2-structs', 'l2-methods-receivers', 'l4-select-timeouts', 'l4-context-cancel', 'l4-goroutines-intro', 'l4-mutex'],
    note: md(
      "Raft maps naturally onto Go: each node's state is a struct with pointer-receiver methods (`l2-methods-receivers`); a real node runs a goroutine with a `for { select { ... } }` loop over incoming RPCs, a heartbeat `time.Ticker` and an election `time.Timer` (`l4-select-timeouts`), with state guarded by a mutex or owned by that one goroutine (`l4-mutex`).",
      "In applications, you use consensus through a client library: an etcd session keeps a lease alive in a background goroutine and cancels a `context.Context` when the lease is lost (`l4-context-cancel`), which is your signal to stop acting as leader immediately.",
    ),
  },
  summary: [
    "Consensus makes a group agree on decisions that never change; majorities guarantee two decisions can never conflict.",
    "Raft elects one leader per term: randomized timeouts, one vote per server per term, majority wins, higher terms always win.",
    "The election restriction (vote only for logs at least as up-to-date) plus the current-term commit rule keep committed entries through leader changes.",
    "2f + 1 nodes tolerate f crashes; without a majority the cluster stops rather than diverges (safety over liveness, per FLP).",
    "Applications should use etcd/Consul/ZooKeeper for election and locks, and protect resources with fencing tokens.",
  ],
  furtherReading: [
    { title: 'The Raft consensus algorithm (raft.github.io)', url: 'https://raft.github.io/', kind: 'official' },
    { title: 'Ongaro & Ousterhout: In Search of an Understandable Consensus Algorithm', url: 'https://raft.github.io/raft.pdf', kind: 'spec' },
    { title: 'Patterns of Distributed Systems: Leader and Followers', url: 'https://martinfowler.com/articles/patterns-of-distributed-systems/leader-follower.html', kind: 'blog' },
    { title: 'Patterns of Distributed Systems: Lease', url: 'https://martinfowler.com/articles/patterns-of-distributed-systems/lease.html', kind: 'blog' },
    { title: 'Kleppmann: How to do distributed locking', url: 'https://martin.kleppmann.com/2016/02/08/how-to-do-distributed-locking.html', kind: 'blog' },
  ],
	thinking: {
		model: 'Consensus is a group vote where any two majorities must share a member, so two conflicting decisions can never both win. When the group cannot form a majority it stops rather than risk a split. The terms (Raft) and fencing tokens are how the group and the outside world tell a current leader from a stale one.',
		questions: [
			'Do I need agreement on a single fact (who is leader, who holds the lock, what is next in the log), or would a simpler mechanism do?',
			'How many members, and how many can fail before the cluster stops accepting writes?',
			'What happens if the old leader is paused, wakes up and still believes it leads?',
			'Does the protected resource check a fencing token, or does it trust whoever calls?',
			'Can I use etcd, Consul or ZooKeeper instead of building this?',
		],
		approach: [
			'State exactly what must be agreed and what goes wrong if two nodes disagree.',
			'Use an existing consensus system for elections, locks and configuration; size it at 3 or 5 members.',
			'Treat leadership as a lease that can be lost at any moment; recheck before acting.',
			'Pass a monotonically increasing fencing token with every write and have storage reject older tokens.',
			'Test with process pauses and partitions, since clocks and timeouts are where the bugs hide.',
		],
		rulesOfThumb: [
			'Use an odd number of members: 4 tolerates no more failures than 3, and needs one more node to agree.',
			'3 members survive 1 failure, 5 survive 2; more members make writes slower, not safer in practice.',
			'A lease tells you that you were leader when you last checked, not that you still are.',
			'Building your own consensus protocol is almost never the right call; using one correctly is hard enough.',
		],
		misconceptions: [
			{ myth: 'A distributed lock guarantees only one holder acts at a time.', reality: 'A holder can pause (GC, swap, network) past its lease while another takes over; only a fencing token checked by the resource makes this safe.' },
		],
		models: ['coordination-is-expensive', 'clocks-lie', 'invariants-first'],
	},
}
