import type { Lesson } from '../../../../types/content.ts'
import { fence, md } from './md.ts'

export const lesson: Lesson = {
  id: 'b4-consensus-raft-log',
  moduleId: 'b4-m4-consensus',
  title: 'Raft log replication and safety',
  minutes: 18,
  objectives: [
    'Describe the AppendEntries RPC and the follower\'s consistency check',
    'Explain the Log Matching property and how a leader repairs a divergent follower log',
    'State Raft\'s commit rule, including why a leader only counts replicas for entries from its own term',
    'Explain why a newly elected leader always holds every committed entry (Leader Completeness)',
    'Outline log compaction, membership changes and linearizable reads',
  ],
  skills: ['distributed', 'system-design'],
  glossary: ['sd-raft', 'sd-consensus', 'sd-replicated-state-machine', 'sd-quorum', 'sd-leader-election', 'sd-split-brain'],
  intro: md(
    "Electing a leader (`b4-dist-consensus-election`) is only half of Raft. The point of consensus is a **replicated log**: an ordered list of commands that every server applies to its own copy of a state machine in the same order, so all copies stay identical. A key-value store, a lock service or a configuration database is then just a deterministic state machine fed by that log.",
    "This lesson covers how the leader copies entries to followers, how it repairs followers whose logs diverged after earlier leaders crashed, when an entry counts as **committed**, and the small set of rules that guarantee a committed entry is never lost or changed, whatever crashes and elections follow.",
  ),
  analogy: md(
    "A head chef dictates the evening's orders to several sous-chefs, each writing in a numbered notebook. Every new line is read out with \"this follows line 41, which was from shift 3\". A sous-chef whose line 41 is from a different shift says \"no, that doesn't match\", and the head chef backs up until they agree, then has them tear out everything after that point and copy the correct lines. An order is cooked only once most notebooks have it, so even if the head chef walks out, the next one is guaranteed to have it.",
  ),
  visual: {
    spec: { kind: 'dist', props: { experiment: 'leader-election', nodes: 5 } },
    caption: md(
      "Each server shows its log as `index:term` and its commit index. With client writes on, watch entries appear on the leader, spread to followers, and the commit index advance once a majority has them. Partition the leader into a minority: it keeps appending entries it can never commit. Heal and watch those entries overwritten. **Simulation**: log replication is simplified (see the assumptions panel).",
    ),
  },
  internals: md(
    "### AppendEntries",
    "The leader sends each follower `AppendEntries(term, leaderId, prevLogIndex, prevLogTerm, entries[], leaderCommit)`; with no entries it doubles as a heartbeat. The follower (Raft paper, figure 2):",
    "1. Replies false if `term` < its `currentTerm` (a stale leader).\n2. Replies false if its log has no entry at `prevLogIndex` whose term is `prevLogTerm`: the **consistency check**.\n3. If an existing entry conflicts with a new one (same index, different term), deletes that entry **and all that follow**.\n4. Appends any new entries not already in the log.\n5. If `leaderCommit` > its `commitIndex`, sets `commitIndex = min(leaderCommit, index of last new entry)`.",
    "Step 3 deletes only on a real conflict. A delayed, duplicated AppendEntries that carries entries the follower already has must not truncate later entries it has also received.",
    "### Log Matching",
    "Because a leader creates at most one entry per index in its term and never changes it, and because of the consistency check, Raft guarantees: **if two logs contain an entry with the same index and term, the logs are identical in all entries up to that index**. So when the check succeeds at `prevLogIndex`, everything before it already agrees.",
    "### Repairing followers",
    "The leader keeps a `nextIndex` per follower, initialised to its last index + 1. On a rejection it decrements `nextIndex` and retries; eventually the check succeeds at the last matching entry, the follower deletes its conflicting suffix and takes the leader's. (Real implementations skip back faster using a conflict hint from the follower; etcd's raft does.) The leader **never** deletes or overwrites its own entries (Leader Append-Only).",
    "### Commitment",
    "An entry is **committed** once the leader that created it has stored it on a majority. The leader tracks `matchIndex` per follower, advances `commitIndex` to the highest N replicated on a majority **whose entry is from the current term**, and includes `leaderCommit` in later messages so followers learn it. Servers apply committed entries to their state machines in order.",
    "The current-term restriction matters (the paper's figure 8): an entry from an older term can be on a majority and still be overwritten by a later leader that never had it. So a new leader does not count replicas for old-term entries directly; once an entry from **its own** term is committed, all earlier entries are committed with it. This is why leaders append a no-op entry at the start of their term.",
    "### Why committed entries survive elections",
    "A candidate wins only with votes from a majority, and a voter refuses any candidate whose log is **less up to date** (compare last entry's term, then log length). A committed entry is on a majority; any two majorities overlap; so every possible winner's log is at least as up to date as some server holding the entry, which (with Log Matching) means the winner has it. This is **Leader Completeness**, and with it **State Machine Safety**: no two servers apply different commands at the same index.",
    fence(`index:   1  2  3  4  5
leader:  1  1  2  4  4       (term of each entry)
f1:      1  1  2  4  4  ✓ match
f2:      1  1  2           missing 4,5: check at prev=3 succeeds, append
f3:      1  1  3  3        uncommitted term-3 entries: deleted, replaced`, 'text'),
    "### Beyond the core",
    "- **Persistence**: `currentTerm`, `votedFor` and the log are fsynced before replying; commit and apply state may be rebuilt.\n- **Log compaction**: servers snapshot the state machine and discard the log prefix; a leader sends `InstallSnapshot` to followers too far behind.\n- **Membership changes**: the paper uses **joint consensus** (old and new configurations both must agree during the transition); Ongaro's thesis also describes single-server changes, which most implementations use.\n- **Linearizable reads**: a leader may have been deposed without knowing it, so reads either go through the log, or use **ReadIndex** (record commitIndex, confirm leadership with a heartbeat round to a majority, then read), or a **lease** that relies on bounded clock drift.",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'A replicated key-value store on Raft',
        design: {
          nodes: [
            { id: 'client', kind: 'client', label: 'Clients', x: 80, y: 300 },
            { id: 'leader', kind: 'go-service', label: 'Server 1 (leader)', x: 380, y: 300, config: { state: 'log + KV state machine', commitIndex: 7 } },
            { id: 'f1', kind: 'go-service', label: 'Server 2 (follower)', x: 700, y: 120 },
            { id: 'f2', kind: 'go-service', label: 'Server 3 (follower)', x: 700, y: 480 },
            { id: 'disk', kind: 'object-storage', label: 'Snapshots', x: 380, y: 520 },
          ],
          edges: [
            { id: 'e1', from: 'client', to: 'leader', protocol: 'grpc', label: 'Put(k, v)' },
            { id: 'e2', from: 'leader', to: 'f1', protocol: 'grpc', label: 'AppendEntries' },
            { id: 'e3', from: 'leader', to: 'f2', protocol: 'grpc', label: 'AppendEntries' },
            { id: 'e4', from: 'leader', to: 'disk', protocol: 's3', async: true },
          ],
          flows: [
            {
              id: 'f1', name: 'Put x=5',
              steps: [
                { edge: 'e1', note: 'The client sends the command to the leader (followers redirect).' },
                { edge: 'e2', note: 'Leader appends entry 8 (term 4) to its log, fsyncs, and sends it with prevLogIndex=7, prevLogTerm=4.' },
                { edge: 'e3' },
                { edge: 'e2', reverse: true, note: 'Server 2 passes the consistency check, appends, fsyncs, acks. Leader + server 2 = majority of 3.' },
                { edge: 'e1', reverse: true, note: 'commitIndex = 8: the leader applies x=5 to its state machine and answers the client. Followers learn commitIndex in the next AppendEntries and apply too.' },
                { edge: 'e3', reverse: true, note: 'Server 3 acks later; it was not needed for the commit.' },
                { edge: 'e4', note: 'Periodically each server snapshots its state machine and truncates the log prefix.' },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "Each write costs one round trip from the leader to the fastest majority plus an fsync on each of them. A slow or dead minority does not slow commits; losing the majority stops them.",
    ),
  },
  tradeoffs: md(
    "- **Raft vs Multi-Paxos**: equivalent fault tolerance and message complexity in the normal case; Raft was designed for understandability with a strong leader and a single log-repair mechanism, which is why most new systems (etcd, Consul, CockroachDB, TiKV, Kafka's KRaft) use it or a close variant.\n- **Cluster size**: 3 servers tolerate 1 failure, 5 tolerate 2. More servers add fault tolerance but each commit waits for a larger majority, and every write goes to every server.\n- **Batching and pipelining** amortise fsync and round trips for throughput, at some latency cost.\n- **Reads**: through the log (simplest, slowest), ReadIndex (one heartbeat round, no disk write), leases (no round trip, depends on clock-drift bounds), or follower reads with ReadIndex (spreads load).\n- **Consensus vs simpler replication**: consensus gives a single agreed order and automatic, safe failover; it costs a majority round trip per write and is unavailable without a majority. Many systems use it only for metadata and leader election and replicate bulk data more cheaply.",
  ),
  example: {
    runnable: true,
    code: `package main

import "fmt"

type Entry struct {
	Term int
	Cmd  string
}

// termAt returns the term of the entry at 1-based index i (0 for i == 0).
func termAt(log []Entry, i int) int {
	if i == 0 {
		return 0
	}
	return log[i-1].Term
}

// appendEntries is the follower side: consistency check, then repair.
func appendEntries(log []Entry, prevIndex, prevTerm int, entries []Entry) ([]Entry, bool) {
	if prevIndex > len(log) || termAt(log, prevIndex) != prevTerm {
		return log, false // log does not contain the leader's previous entry
	}
	for j, e := range entries {
		i := prevIndex + 1 + j
		if i <= len(log) && log[i-1].Term != e.Term {
			log = log[:i-1] // conflict: drop this entry and everything after it
		}
		if i > len(log) {
			log = append(log, e)
		}
	}
	return log, true
}

func show(name string, log []Entry) {
	fmt.Printf("%-8s", name)
	for i, e := range log {
		fmt.Printf(" %d:%d%s", i+1, e.Term, e.Cmd)
	}
	fmt.Println()
}

func main() {
	leader := []Entry{{1, "x"}, {1, "y"}, {2, "z"}, {4, "a"}, {4, "b"}}
	// The follower was briefly leader in term 3 and appended entries nobody else has.
	follower := []Entry{{1, "x"}, {1, "y"}, {3, "p"}, {3, "q"}}
	show("leader", leader)
	show("follower", follower)

	next := len(leader) + 1 // leader's nextIndex for this follower, initially optimistic
	for {
		prev := next - 1
		var ok bool
		follower, ok = appendEntries(follower, prev, termAt(leader, prev), leader[prev:])
		fmt.Printf("AppendEntries(prevIndex=%d, prevTerm=%d, %d entries) -> %v\\n",
			prev, termAt(leader, prev), len(leader)-prev, ok)
		if ok {
			break
		}
		next-- // back off one entry and retry
	}
	show("follower", follower)
}`,
    expectedOutput: `leader   1:1x 2:1y 3:2z 4:4a 5:4b
follower 1:1x 2:1y 3:3p 4:3q
AppendEntries(prevIndex=5, prevTerm=4, 0 entries) -> false
AppendEntries(prevIndex=4, prevTerm=4, 1 entries) -> false
AppendEntries(prevIndex=3, prevTerm=2, 2 entries) -> false
AppendEntries(prevIndex=2, prevTerm=1, 3 entries) -> true
follower 1:1x 2:1y 3:2z 4:4a 5:4b`,
  },
  walkthrough: [
    { lines: [5, 16], text: "Entries carry the term in which a leader created them. Indexes are 1-based as in the paper; index 0 is a virtual entry with term 0, so the check at prevIndex 0 always succeeds." },
    { lines: [18, 22], text: "The consistency check: if the follower has no entry at `prevIndex`, or it has one from a different term, it rejects. Log Matching then guarantees that a successful check means the whole prefix agrees." },
    { lines: [23, 33], text: "For each new entry: if the follower already has an entry at that index from a **different** term, cut the log there (the conflicting entry and everything after it). Append whatever is missing. Entries that already match are left alone." },
    { lines: [43, 48], text: "The follower was leader in term 3 and appended entries 3 and 4 that never reached a majority, so they were never committed. The term-4 leader has different entries at those indexes." },
    { lines: [50, 61], text: "The leader starts with an optimistic `nextIndex` and backs off one entry per rejection. At prevIndex 2 (term 1) the logs match." },
    { lines: [62, 62], text: "The follower's uncommitted term-3 entries are replaced by the leader's. Nothing committed was lost: committed entries are on a majority, and the election rule guarantees the leader has them." },
  ],
  failureExperiment: {
    spec: { kind: 'dist', props: { experiment: 'leader-election', nodes: 5 } },
    instructions: md(
      "Create divergent logs and watch Raft repair them. **Simulation**: AppendEntries carries up to 4 entries; nextIndex backs off using the follower's log length as a hint.",
      "1. Play with **client writes** on until the leader has committed a few entries. **Expect:** every server's log ends with the same `index:term` pairs up to the commit index.\n2. Press **Partition the leader into a minority**. **Expect:** the old leader keeps appending client entries in its old term, but its commit index stops moving (no majority acks). The majority elects a new leader in a higher term and commits new entries.\n3. **Heal.** **Expect:** the old leader sees the higher term and steps down; its uncommitted entries at the conflicting indexes are deleted and replaced by the new leader's. Were any **committed** entries lost?\n4. Crash two followers of five. **Expect:** commits continue (3 of 5). Crash a third. **Expect:** the leader appends but cannot commit.\n5. Advanced: restart a crashed server with **empty** state. Why does Raft require the log to be durable, not just the vote?",
    ),
  },
  production: md(
    "- **Use a proven library**: `go.etcd.io/raft` (used by etcd, CockroachDB and others) or `github.com/hashicorp/raft` (Consul, Nomad, Vault). Writing Raft from scratch is a classic source of subtle bugs.\n- **fsync is on the critical path**: put the log on fast disks; monitor fsync and commit latency (etcd exposes `etcd_disk_wal_fsync_duration_seconds` and `etcd_disk_backend_commit_duration_seconds` histograms).\n- **Size and place the cluster deliberately**: 3 or 5 voters, spread over zones; cross-region voters add a cross-region round trip to every commit.\n- **Snapshot regularly** and cap the log size, or restarts and slow followers replay forever.\n- **Test with fault injection**: Jepsen-style partitions, clock skew and process pauses have found safety bugs in several real consensus systems.",
  ),
  mistakes: [
    {
      title: 'Truncating the log on every AppendEntries',
      wrong: `if ok {
	log = append(log[:prevIndex], entries...) // always cut after prevIndex
}`,
      right: `for j, e := range entries {
	i := prevIndex + 1 + j
	if i <= len(log) && log[i-1].Term != e.Term {
		log = log[:i-1] // only on a real conflict
	}
	if i > len(log) {
		log = append(log, e)
	}
}`,
      explanation: "Networks reorder and duplicate messages. An old AppendEntries carrying entries 5–6 can arrive after a newer one carrying 5–9; cutting after prevIndex would delete 7–9, which the follower already acknowledged and the leader may have counted towards a commit. The paper's step 3 deletes only conflicting entries.",
    },
    {
      title: 'Committing old-term entries by counting replicas',
      explanation: "A new leader that sees an entry from term 2 on a majority must not mark it committed on that basis alone: a server holding a different entry at that index from term 3 could still win a later election and overwrite it (figure 8). Commit an entry from the current term (a no-op if there is nothing else); earlier entries are then committed indirectly.",
    },
    {
      title: 'Serving reads from the leader\'s local state without checking leadership',
      explanation: "A leader cut off by a partition does not know it has been replaced, and will happily serve stale reads. Use ReadIndex (confirm leadership with a majority before answering), route reads through the log, or use leases only with a safety margin for clock drift.",
    },
  ],
  bestPractices: [
    "Persist term, vote and log entries before acknowledging any RPC.",
    "Delete follower entries only on an actual term conflict.",
    "Commit by majority only for entries from the leader's current term; append a no-op on election.",
    "Serve linearizable reads with ReadIndex or through the log.",
    "Use a battle-tested Raft library and test it under partitions and pauses.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: "A follower receives AppendEntries with prevLogIndex = 7, prevLogTerm = 3. Its entry at index 7 has term 2. What does it do?",
      options: [
        'Overwrites entry 7 with term 3 and appends the new entries',
        'Rejects the request; the leader will retry with a lower prevLogIndex',
        'Accepts and ignores the term mismatch',
        'Starts an election because the leader is inconsistent',
      ],
      answer: 1,
      explanation: "The consistency check fails, so the follower replies false. The leader decrements nextIndex and retries until it finds the point where the logs agree; conflicting entries are then replaced.",
    },
    {
      kind: 'mcq',
      prompt: "Why must a vote be refused to a candidate whose log is less up to date?",
      options: [
        'To make elections faster',
        'So that any elected leader already holds every committed entry',
        'To prevent split votes',
        'Because followers cannot store long logs',
      ],
      answer: 1,
      explanation: "Committed entries are on a majority; a winner needs a majority of votes; the overlap includes a server with the entry that would refuse a less up-to-date candidate. This gives Leader Completeness.",
    },
    {
      kind: 'predict',
      prompt: "A leader in a 5-server cluster has matchIndex values (including itself) 9, 9, 7, 5, 4. All entries up to 9 are from the current term. What is the highest index it can commit?",
      code: `package main

import (
	"fmt"
	"slices"
)

func main() {
	match := []int{9, 9, 7, 5, 4}
	slices.Sort(match)
	majority := len(match)/2 + 1
	// the value at position len-majority is stored on at least 'majority' servers
	fmt.Println(match[len(match)-majority])
}`,
      answer: `7`,
      explanation: "Sorted: 4 5 7 9 9. Index 7 is stored on three servers (7, 9, 9), a majority of five; index 9 only on two.",
    },
    {
      kind: 'mcq',
      prompt: "A Raft leader is partitioned into a minority but does not yet know it. A client reads from it without ReadIndex. What can happen?",
      options: [
        'Nothing: leaders always have the latest data',
        'The read can return a stale value, because a new leader may already have committed newer writes',
        'The read blocks forever',
        'The read triggers an election',
      ],
      answer: 1,
      explanation: "The majority may have elected a new leader and committed writes the old one never saw. ReadIndex confirms leadership with a majority before answering.",
    },
  ],
  exercises: [
    {
      id: 'b4-raft-append-entries',
      title: 'The AppendEntries receiver',
      kind: 'complete',
      difficulty: 'hard',
      prompt: md(
        "Implement `(*Follower).HandleAppend(a AppendArgs) bool` following the Raft paper's receiver rules:",
        "1. If `a.Term < f.CurrentTerm`, return false. If `a.Term > f.CurrentTerm`, adopt it.\n2. If the log has no entry at `a.PrevIndex` with term `a.PrevTerm`, return false (index 0 always matches).\n3. For each entry in `a.Entries` at index `a.PrevIndex+1+j`: if the log already has an entry there with a **different** term, delete it and everything after it; append any entries the log does not have.\n4. If `a.LeaderCommit > f.CommitIndex`, set `f.CommitIndex = min(a.LeaderCommit, index of the last new entry)`, where the last new entry is `a.PrevIndex + len(a.Entries)`.\n5. Return true.",
        "Logs are 1-based: entry i is `f.Log[i-1]`.",
      ),
      starter: `package main

import "fmt"

type Entry struct {
	Term int
	Cmd  string
}

type AppendArgs struct {
	Term         int
	PrevIndex    int
	PrevTerm     int
	Entries      []Entry
	LeaderCommit int
}

type Follower struct {
	CurrentTerm int
	Log         []Entry
	CommitIndex int
}

func (f *Follower) HandleAppend(a AppendArgs) bool {
	// TODO: term check, consistency check, conflict handling, append, commit
	f.Log = append(f.Log, a.Entries...)
	return true
}

func main() {
	f := &Follower{CurrentTerm: 1, Log: []Entry{{1, "a"}}}
	ok := f.HandleAppend(AppendArgs{Term: 1, PrevIndex: 1, PrevTerm: 1, Entries: []Entry{{1, "b"}}, LeaderCommit: 2})
	fmt.Println(ok, f.Log, f.CommitIndex)
}`,
      solution: `package main

import "fmt"

type Entry struct {
	Term int
	Cmd  string
}

type AppendArgs struct {
	Term         int
	PrevIndex    int
	PrevTerm     int
	Entries      []Entry
	LeaderCommit int
}

type Follower struct {
	CurrentTerm int
	Log         []Entry
	CommitIndex int
}

func (f *Follower) termAt(i int) int {
	if i == 0 {
		return 0
	}
	return f.Log[i-1].Term
}

func (f *Follower) HandleAppend(a AppendArgs) bool {
	if a.Term < f.CurrentTerm {
		return false
	}
	f.CurrentTerm = a.Term
	if a.PrevIndex > len(f.Log) || f.termAt(a.PrevIndex) != a.PrevTerm {
		return false
	}
	for j, e := range a.Entries {
		i := a.PrevIndex + 1 + j
		if i <= len(f.Log) && f.Log[i-1].Term != e.Term {
			f.Log = f.Log[:i-1]
		}
		if i > len(f.Log) {
			f.Log = append(f.Log, e)
		}
	}
	if a.LeaderCommit > f.CommitIndex {
		f.CommitIndex = min(a.LeaderCommit, a.PrevIndex+len(a.Entries))
	}
	return true
}

func main() {
	f := &Follower{CurrentTerm: 1, Log: []Entry{{1, "a"}}}
	ok := f.HandleAppend(AppendArgs{Term: 1, PrevIndex: 1, PrevTerm: 1, Entries: []Entry{{1, "b"}}, LeaderCommit: 2})
	fmt.Println(ok, f.Log, f.CommitIndex)
}`,
      hints: [
        "Write a helper termAt(i) that returns 0 for i == 0 and Log[i-1].Term otherwise.",
        "The consistency check fails if PrevIndex is beyond the end of the log or the terms differ.",
        "Truncate only when an existing entry's term differs from the incoming one; then append if the index is past the end.",
        "The commit index uses the last index covered by this message, not the log length.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"reflect"
	"testing"
)

func e(t int, c string) Entry { return Entry{t, c} }

func TestStaleTerm(t *testing.T) {
	f := &Follower{CurrentTerm: 5, Log: []Entry{e(1, "a")}}
	if f.HandleAppend(AppendArgs{Term: 4, PrevIndex: 1, PrevTerm: 1, Entries: []Entry{e(4, "x")}}) {
		t.Fatal("accepted AppendEntries from a stale term")
	}
	if len(f.Log) != 1 {
		t.Fatal("log changed on rejection")
	}
}

func TestAdoptsTermAndAppends(t *testing.T) {
	f := &Follower{CurrentTerm: 1}
	if !f.HandleAppend(AppendArgs{Term: 2, PrevIndex: 0, PrevTerm: 0, Entries: []Entry{e(1, "a"), e(2, "b")}, LeaderCommit: 1}) {
		t.Fatal("rejected a valid append at index 0")
	}
	if f.CurrentTerm != 2 || !reflect.DeepEqual(f.Log, []Entry{e(1, "a"), e(2, "b")}) || f.CommitIndex != 1 {
		t.Fatalf("got term %d log %v commit %d", f.CurrentTerm, f.Log, f.CommitIndex)
	}
}

func TestConsistencyCheck(t *testing.T) {
	f := &Follower{CurrentTerm: 3, Log: []Entry{e(1, "a"), e(2, "b")}}
	if f.HandleAppend(AppendArgs{Term: 3, PrevIndex: 3, PrevTerm: 3}) {
		t.Fatal("accepted with prevIndex beyond the log")
	}
	if f.HandleAppend(AppendArgs{Term: 3, PrevIndex: 2, PrevTerm: 3}) {
		t.Fatal("accepted with mismatched prevTerm")
	}
}

func TestConflictTruncates(t *testing.T) {
	f := &Follower{CurrentTerm: 3, Log: []Entry{e(1, "a"), e(1, "b"), e(3, "p"), e(3, "q")}}
	ok := f.HandleAppend(AppendArgs{Term: 4, PrevIndex: 2, PrevTerm: 1, Entries: []Entry{e(2, "z")}})
	want := []Entry{e(1, "a"), e(1, "b"), e(2, "z")}
	if !ok || !reflect.DeepEqual(f.Log, want) {
		t.Fatalf("got %v %v, want %v", ok, f.Log, want)
	}
}

func TestStaleDuplicateDoesNotTruncate(t *testing.T) {
	f := &Follower{CurrentTerm: 2, Log: []Entry{e(1, "a"), e(2, "b"), e(2, "c"), e(2, "d")}}
	// a delayed message carrying only entry 2, which the follower already has
	ok := f.HandleAppend(AppendArgs{Term: 2, PrevIndex: 1, PrevTerm: 1, Entries: []Entry{e(2, "b")}})
	if !ok || len(f.Log) != 4 {
		t.Fatalf("stale duplicate truncated the log: %v", f.Log)
	}
}

func TestCommitIndex(t *testing.T) {
	f := &Follower{CurrentTerm: 2, Log: []Entry{e(1, "a"), e(2, "b"), e(2, "c")}, CommitIndex: 1}
	f.HandleAppend(AppendArgs{Term: 2, PrevIndex: 1, PrevTerm: 1, Entries: []Entry{e(2, "b")}, LeaderCommit: 3})
	if f.CommitIndex != 2 {
		t.Fatalf("commit %d, want min(leaderCommit=3, last new entry=2) = 2", f.CommitIndex)
	}
	f.HandleAppend(AppendArgs{Term: 2, PrevIndex: 3, PrevTerm: 2, LeaderCommit: 3})
	if f.CommitIndex != 3 {
		t.Fatalf("commit %d after heartbeat, want 3", f.CommitIndex)
	}
	f.HandleAppend(AppendArgs{Term: 2, PrevIndex: 3, PrevTerm: 2, LeaderCommit: 1})
	if f.CommitIndex != 3 {
		t.Fatal("commit index went backwards")
	}
}` },
      expectedOutputDescription: "All six tests pass: stale terms, consistency check, conflict truncation, duplicate messages and commit index.",
    },
  ],
  realWorld: md(
    "- **The Raft paper** (Ongaro and Ousterhout, USENIX ATC 2014) gives the complete rules in figure 2 and the safety argument in section 5.4 ([PDF](https://raft.github.io/raft.pdf), [conference page](https://www.usenix.org/conference/atc14/technical-sessions/presentation/ongaro)). [raft.github.io](https://raft.github.io/) lists implementations and an interactive visualization.\n- **etcd's Raft library** implements log replication, snapshots, ReadIndex and membership changes as a library driven by the application ([etcd-io/raft](https://github.com/etcd-io/raft)).\n- **Jepsen's etcd 3.4.3 analysis** tested linearizability of etcd's key-value operations under partitions and process pauses ([Jepsen: etcd 3.4.3](https://jepsen.io/analyses/etcd-3.4.3)).",
  ),
  goConnection: {
    lessons: ['l4-select-basics', 'l4-channels-ownership', 'l3-table-tests', 'l3-io-safe-writes', 'l7-grpc-basics'],
    note: md(
      "`go.etcd.io/raft` is a good model of Go design for protocols: the core is a deterministic state machine with no I/O, and the application loop (`select` over a ticker, incoming messages and a `Ready` channel, `l4-select-basics`) persists entries, sends messages and applies commits. That separation is what makes table-driven tests like the exercise possible (`l3-table-tests`). Durable writes before acknowledging are the `fsync` discipline from `l3-io-safe-writes`; the RPCs are typically gRPC (`l7-grpc-basics`).",
    ),
  },
  summary: [
    "Raft replicates a log; every server applies the same commands in the same order to a deterministic state machine.",
    "AppendEntries carries prevLogIndex/prevLogTerm; the consistency check plus Log Matching keeps prefixes identical.",
    "Leaders repair followers by backing off nextIndex and replacing conflicting suffixes; leaders never rewrite their own logs.",
    "An entry is committed when a current-term entry at or after it is on a majority; old-term entries commit indirectly.",
    "The up-to-date voting rule makes every new leader hold all committed entries; reads need ReadIndex, the log, or careful leases.",
  ],
  furtherReading: [
    { title: 'Ongaro & Ousterhout: In Search of an Understandable Consensus Algorithm (Raft)', url: 'https://raft.github.io/raft.pdf', kind: 'spec' },
    { title: 'raft.github.io: visualization, implementations, talks', url: 'https://raft.github.io/', kind: 'official' },
    { title: 'Ongaro: Consensus: Bridging Theory and Practice (PhD thesis)', url: 'https://github.com/ongardie/dissertation', kind: 'spec' },
    { title: 'etcd-io/raft (Go Raft library)', url: 'https://github.com/etcd-io/raft', kind: 'repo' },
    { title: 'Patterns of Distributed Systems: Replicated Log', url: 'https://martinfowler.com/articles/patterns-of-distributed-systems/replicated-log.html', kind: 'blog' },
  ],
  thinking: {
    model: 'Raft makes a group of servers act like one by agreeing on a single, numbered list of commands. Each entry is stamped with the term of the leader that created it, and the pair (index, term) is a fingerprint: if two logs share one fingerprint, everything before it is identical too.',
    questions: [
      'What do `prevLogIndex` and `prevLogTerm` prove when a follower accepts an entry?',
      'When is an entry committed, and why can a new leader not commit old-term entries by counting copies?',
      'Why is a newly elected leader guaranteed to hold every committed entry?',
      'Where can a follower\'s log disagree with the leader\'s, and what gets overwritten?',
      'How does a read know it is not being served by a leader that has already been replaced?',
    ],
    approach: [
      'Draw the logs of every server as rows of (index, term) boxes.',
      'Apply AppendEntries step by step: run the consistency check, back off `nextIndex` on failure, and truncate only from the first conflict.',
      'Mark an entry committed only when an entry from the current term at or after it is on a majority.',
      'For an election, check the voting rule: grant a vote only to a candidate whose last log term, then length, is at least as up to date.',
      'For reads, confirm leadership first with ReadIndex or by going through the log, unless clock-bounded leases are acceptable.',
    ],
    rulesOfThumb: [
      'Leaders never rewrite their own logs; followers rewrite only conflicting suffixes.',
      'Use a well-tested library (such as etcd\'s raft package) instead of writing Raft for production.',
      'Run 3 or 5 voters; more voters means slower commits without much more safety.',
      'Snapshots and log compaction are part of running Raft, not an optional extra.',
    ],
    misconceptions: [
      { myth: 'An entry stored on a majority of servers is committed.', reality: 'Only for entries from the current leader\'s term; an old-term entry on a majority can still be overwritten after another election.' },
    ],
    models: ['invariants-first', 'run-it-in-your-head', 'what-if-it-fails'],
  },
}
