import type { Lesson } from '../../../../types/content.ts'
import { fence, md } from './md.ts'

export const lesson: Lesson = {
  id: 'b4-dist-replication-quorums',
  moduleId: 'b4-m3-replication',
  title: 'Leader-follower replication and quorums',
  minutes: 40,
  objectives: [
    'Compare single-leader, multi-leader and leaderless replication and what each costs',
    'Explain failover and its hazards: lost writes, split brain, and fencing with generation numbers',
    'Use the quorum condition W + R > N, and explain what it does and does not guarantee',
    'Describe read repair, hinted handoff and anti-entropy in leaderless stores',
    'Simulate N/W/R quorums in Go and implement a quorum read that picks the newest version',
  ],
  skills: ['distributed', 'system-design'],
  glossary: ['sd-leader-follower', 'sd-multi-leader-replication', 'sd-leaderless-replication', 'sd-quorum', 'sd-read-repair', 'sd-hinted-handoff', 'sd-split-brain', 'sd-failover', 'sd-replication-lag', 'sd-anti-entropy', 'sd-sloppy-quorum'],
  intro: md(
    "Replication keeps copies of the same data on several nodes so the system survives node failures and serves more reads. The hard part is keeping the copies in agreement while nodes crash, restart and lose messages.",
    "**Leader-follower** (single-leader) replication sends every write through one node, which orders writes and streams them to followers. It is simple to reason about, and it is how PostgreSQL, MySQL, MongoDB replica sets and Kafka partitions replicate. Its weak point is the leader: when it fails, someone must promote a follower without losing data or ending up with two leaders.",
    "**Leaderless** replication (Dynamo-style: Cassandra, Riak) lets clients write to several replicas directly and uses **quorums**: a write must reach W of the N replicas, a read must hear from R of them, and if W + R > N, every read overlaps every successful write. This lesson builds both mental models and shows where each breaks.",
  ),
  analogy: md(
    "Single-leader replication is a newsroom with one editor: reporters send changes to the editor, who publishes them in order to every printing press. If the editor collapses, the newsroom must pick a new one, and must stop the old one from sending corrections if they wake up confused.",
    "Quorums are a committee of three keeping copies of the minutes. A change is official once two members have written it down (W = 2). To find the current minutes you ask any two members (R = 2) and take the newest version: since any two of three overlap, at least one of them saw the latest change.",
  ),
  visual: {
    spec: { kind: 'dist', props: { experiment: 'leader-follower', nodes: 3 } },
    caption: md(
      "Writes go to the leader and are replicated to followers. Toggle synchronous vs asynchronous acknowledgement, add latency to one follower, and crash the leader just after a write. Watch which writes survive the failover and whether the old leader, on restart, still believes it is in charge. **Simulation** with configurable delays; not a real database.",
    ),
  },
  moreVisuals: [
    {
      spec: { kind: 'dist', props: { experiment: 'quorum', nodes: 5 } },
      caption: md(
        "Five replicas, adjustable W and R. Take replicas down and see when writes or reads fail for lack of a quorum, and whether a read can miss the latest write when W + R <= N. Simulation.",
      ),
    },
  ],
  internals: md(
    "### Single-leader replication (general theory)",
    "- The leader appends writes to a **replication log** and followers apply it in order, so every replica moves through the same sequence of states.\n- **Synchronous** followers must acknowledge before the leader confirms the write: no acknowledged write is lost if the leader dies, but a slow or dead synchronous follower blocks writes. **Asynchronous** followers never block the leader but may be missing the latest writes at failover. A common compromise is one synchronous follower (or a quorum of followers) and the rest async.\n- **Failover** = detect the leader is dead (usually a timeout, which cannot distinguish dead from slow), pick the most up-to-date follower, redirect writes. Hazards: with async replication the new leader may lack acknowledged writes; if the old leader was only slow, it may keep accepting writes (**split brain**).\n- **Fencing** prevents split brain: every leadership change increments a **generation** (term, epoch) number, followers and storage reject requests stamped with an older generation, and the old leader steps down when it sees a higher one. Raft's *term* (next lesson) is exactly this.",
    "### Leaderless replication and quorums (general theory)",
    "- N replicas per key. A write is sent to all N and succeeds after **W** acknowledgements; a read is sent to (at least) **R** replicas and returns the value with the highest version.\n- If **W + R > N**, every read set intersects every successful write set, so a read sees at least one replica with the latest *successfully written* value. Writes tolerate N − W unavailable replicas, reads N − R. Typical: N = 3, W = 2, R = 2.\n- Replicas that missed writes catch up through **read repair** (a read that sees stale replicas writes the newest value back), **hinted handoff** (a node temporarily stores writes for an unreachable replica and forwards them later) and **anti-entropy** (background comparison of replicas, e.g. with Merkle trees), all described in the Dynamo paper.",
    "### What quorums do not guarantee",
    "W + R > N is about overlap, not linearizability:\n- A write that **failed** (fewer than W acks) may still be stored on some replicas and later returned by reads, or spread by read repair. The example shows exactly this.\n- **Concurrent writes** to the same key need a conflict rule (LWW loses one; version vectors keep both).\n- **Sloppy quorums** (writing to stand-in nodes during failures, with hinted handoff) keep writes available but break the overlap guarantee until hints are delivered.\n- A reader can see a new value and a later reader an old one while a write is still in flight. Making quorum reads linearizable needs extra steps (for example, the reader writing back what it read before returning).",
    "### PostgreSQL specifically (documented)",
    "PostgreSQL is single-leader: one primary streams WAL to standbys. `synchronous_standby_names = 'ANY 2 (s1, s2, s3)'` makes commits wait for any two of three standbys, a quorum-style rule for durability. It does not make standby reads fresh: by default a standby confirms when the WAL is flushed, not replayed, and even with `synchronous_commit = remote_apply` only the standbys that made up the quorum are guaranteed to show the commit; the third may still be behind. Failover is left to external tooling (previous level's lesson).",
    "### Simplifications in the Go example",
    "Replicas are structs in one process; the \"first W live replicas in preference order\" are the ones that answer in time; versions come from a single counter, so there are no concurrent writes to resolve. Real coordinators send to all N in parallel and wait for the fastest W.",
  ),
  deepDive: md(
    "### Choosing N, W, R",
    fence(`N W R   overlap  write tolerates  read tolerates  typical use
3 2 2   yes      1 down           1 down          balanced default
3 3 1   yes      0 down           2 down          read-heavy, writes block on any failure
3 1 3   yes      2 down           0 down          write-heavy, reads block on any failure
3 1 1   no       2 down           2 down          fastest, stale reads expected
5 3 3   yes      2 down           2 down          more failures tolerated, more traffic`, 'text'),
    "In Cassandra these appear as per-query consistency levels (`ONE`, `QUORUM`, `ALL`, `LOCAL_QUORUM`), with the replication factor as N.",
    "### Replication log formats",
    "Followers can replay a **physical** log (PostgreSQL WAL: byte-level page changes, same major version required), a **logical** log (row-level changes, used for logical replication and change data capture), or **statements** (fragile: `now()`, random values and triggers can differ). Logical logs decouple replicas from storage formats, which is why CDC tools build on them.",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Primary + replicas behind a Go service, with fenced failover',
        design: {
          nodes: [
            { id: 'client', kind: 'client', label: 'Clients', x: 80, y: 300 },
            { id: 'lb', kind: 'load-balancer', label: 'Load balancer', x: 250, y: 300, replicas: 2 },
            { id: 'api', kind: 'go-service', label: 'API (Go)', x: 450, y: 300, replicas: 3, config: { pools: 'writer + reader', readYourWrites: true } },
            { id: 'primary', kind: 'postgres', label: 'Primary', x: 740, y: 160, replicas: 1, config: { role: 'leader', synchronous_standby_names: 'ANY 1 (r1, r2)' } },
            { id: 'replicas', kind: 'postgres', label: 'Replicas r1, r2', x: 740, y: 420, replicas: 2, config: { role: 'followers', hot_standby: 'on' } },
            { id: 'ha', kind: 'microservice', label: 'Failover manager', x: 450, y: 90, replicas: 3, config: { decides: 'leader via consensus store', fencing: 'generation number' } },
            { id: 'mon', kind: 'monitoring', label: 'Monitoring', x: 450, y: 520 },
          ],
          edges: [
            { id: 'e1', from: 'client', to: 'lb', protocol: 'https' },
            { id: 'e2', from: 'lb', to: 'api', protocol: 'http' },
            { id: 'e3', from: 'api', to: 'primary', protocol: 'sql', label: 'writes' },
            { id: 'e4', from: 'api', to: 'replicas', protocol: 'sql', label: 'reads' },
            { id: 'e5', from: 'primary', to: 'replicas', protocol: 'tcp', async: true, label: 'WAL stream' },
            { id: 'e6', from: 'ha', to: 'primary', protocol: 'tcp', label: 'health checks' },
            { id: 'e7', from: 'ha', to: 'replicas', protocol: 'tcp', label: 'promote' },
            { id: 'e8', from: 'api', to: 'mon', protocol: 'otlp', async: true, label: 'lag, failovers' },
          ],
          flows: [
            {
              id: 'f1', name: 'Write, replicate, read',
              steps: [
                { edge: 'e1' }, { edge: 'e2' },
                { edge: 'e3', note: 'The write goes to the single leader, which orders it.' },
                { edge: 'e5', note: 'WAL streams to r1 and r2; with ANY 1, the commit waits for one of them to flush.' },
                { edge: 'e3', reverse: true, note: 'Committed. The API records the commit position for this session.' },
                { edge: 'e4', note: 'A later read goes to a replica that has replayed past that position; otherwise to the primary.' },
                { edge: 'e4', reverse: true },
              ],
            },
            {
              id: 'f2', name: 'Leader failure',
              steps: [
                { edge: 'e6', note: 'Health checks time out. Dead, or just slow? A timeout cannot tell.' },
                { edge: 'e7', note: 'The manager promotes the most caught-up replica under a new generation number and fences the old primary so it cannot accept writes if it comes back.' },
                { edge: 'e3', note: 'Writers reconnect to the new leader (DNS, proxy or virtual IP update).' },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "The data path (API → primary → replicas) is simple; the hard part is the control path. The failover manager is itself replicated and must agree on who the leader is (consensus, next lesson) and fence the old one. A leaderless store would replace the primary with N equal replicas and push quorum logic into the client or coordinator.",
    ),
  },
  tradeoffs: md(
    "- **Single-leader** gives one order of writes, simple conflict-free reasoning and easy transactions. Costs: write throughput and latency bound by one node, and failover is a risky, time-sensitive operation.\n- **Multi-leader** (one leader per region, or offline-capable clients) gives local write latency and partition tolerance between leaders. Cost: concurrent writes to the same data **conflict** and need resolution rules; many teams avoid it unless they need it.\n- **Leaderless quorums** need no failover at all (any W replicas will do), tunable latency/consistency per request and good tolerance of slow nodes. Costs: conflict handling, read repair/anti-entropy machinery, weaker guarantees than they appear (not linearizable by default).\n- **Sync vs async followers.** Sync: zero loss of acknowledged writes, latency and availability tied to followers. Async: fast and resilient, but failover can lose recent writes (RPO > 0). Quorum-style sync (`ANY k`) tolerates slow followers.\n- **Higher W vs higher R.** Raise W for durability and fresher reads with small R; raise R when writes must stay fast and available.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"errors"
	"fmt"
)

type Versioned struct {
	Version int
	Value   string
}

type Replica struct {
	Name string
	Up   bool
	Data Versioned
}

// Cluster is a leaderless N-replica register. Requests go to replicas in a
// fixed preference order; the first W (or R) live replicas are the ones that
// answer in time in this simulation.
type Cluster struct {
	Replicas []*Replica
	version  int
}

var ErrNoQuorum = errors.New("not enough replicas")

func (c *Cluster) Write(value string, w int, order ...int) error {
	c.version++
	acks := 0
	for _, i := range order {
		r := c.Replicas[i]
		if !r.Up || acks == w {
			continue
		}
		r.Data = Versioned{c.version, value}
		acks++
	}
	if acks < w {
		return fmt.Errorf("write %q: %d/%d acks: %w", value, acks, w, ErrNoQuorum)
	}
	return nil
}

// Read asks R live replicas, returns the highest version, and repairs any
// stale replica it contacted (read repair).
func (c *Cluster) Read(r int, order ...int) (Versioned, error) {
	var got []*Replica
	for _, i := range order {
		if c.Replicas[i].Up && len(got) < r {
			got = append(got, c.Replicas[i])
		}
	}
	if len(got) < r {
		return Versioned{}, fmt.Errorf("read: %d/%d replies: %w", len(got), r, ErrNoQuorum)
	}
	best := got[0].Data
	for _, rep := range got[1:] {
		if rep.Data.Version > best.Version {
			best = rep.Data
		}
	}
	for _, rep := range got {
		if rep.Data.Version < best.Version {
			fmt.Printf("  read repair: %s v%d -> v%d\\n", rep.Name, rep.Data.Version, best.Version)
			rep.Data = best
		}
	}
	return best, nil
}

func (c *Cluster) state() string {
	s := ""
	for _, r := range c.Replicas {
		up := ""
		if !r.Up {
			up = "(down)"
		}
		s += fmt.Sprintf(" %s%s=v%d:%s", r.Name, up, r.Data.Version, r.Data.Value)
	}
	return s
}

func main() {
	c := &Cluster{Replicas: []*Replica{{Name: "r1", Up: true}, {Name: "r2", Up: true}, {Name: "r3", Up: true}}}

	_ = c.Write("white", 3, 0, 1, 2)
	fmt.Println("N=3, W=1, R=1 (W+R=2, not > N)")
	_ = c.Write("blue", 1, 0, 1, 2)
	v, _ := c.Read(1, 2)
	fmt.Printf("  read from r3: v%d %q (stale)   state:%s\\n", v.Version, v.Value, c.state())

	fmt.Println("N=3, W=2, R=2 (W+R=4 > N)")
	_ = c.Write("green", 2, 0, 1, 2)
	v, _ = c.Read(2, 2, 1)
	fmt.Printf("  read from r3,r2: v%d %q   state:%s\\n", v.Version, v.Value, c.state())

	fmt.Println("r1 crashes")
	c.Replicas[0].Up = false
	fmt.Println("  W=2:", c.Write("red", 2, 0, 1, 2))
	fmt.Println("  W=3:", c.Write("pink", 3, 0, 1, 2))
	v, err := c.Read(2, 0, 1, 2)
	fmt.Printf("  R=2 after the failed write: v%d %q err=%v   state:%s\\n", v.Version, v.Value, err, c.state())
}`,
    expectedOutput: `N=3, W=1, R=1 (W+R=2, not > N)
  read from r3: v1 "white" (stale)   state: r1=v2:blue r2=v1:white r3=v1:white
N=3, W=2, R=2 (W+R=4 > N)
  read repair: r3 v1 -> v3
  read from r3,r2: v3 "green"   state: r1=v3:green r2=v3:green r3=v3:green
r1 crashes
  W=2: <nil>
  W=3: write "pink": 2/3 acks: not enough replicas
  R=2 after the failed write: v5 "pink" err=<nil>   state: r1(down)=v3:green r2=v5:pink r3=v5:pink`,
  },
  walkthrough: [
    { lines: [8, 25], text: "A `Versioned` value pairs data with a version number. The `Cluster` is a leaderless register over three replicas; a counter hands out increasing versions (a stand-in for a coordinator's timestamps)." },
    { lines: [29, 44], text: "`Write` assigns the next version and stores it on the first `w` live replicas in the given order: in this simulation those are the ones that answered in time. Fewer than `w` acknowledgements is an error wrapping `ErrNoQuorum`. Note that the replicas that did store the value keep it even when the write as a whole fails." },
    { lines: [46, 71], text: "`Read` contacts the first `r` live replicas, returns the highest version among them, and **read-repairs** any contacted replica that was behind." },
    { lines: [73, 83], text: "`state` prints every replica so you can see divergence and repair happen." },
    { lines: [85, 92], text: "N = 3, W = 1, R = 1: `blue` lands only on r1, and a read that happens to ask r3 returns the old `white`. W + R = 2 is not greater than 3, so read and write sets need not overlap." },
    { lines: [94, 97], text: "W = 2, R = 2: `green` reaches r1 and r2; the read asks r3 and r2. They overlap at r2, so the read returns version 3, and r3 is repaired on the way." },
    { lines: [99, 105], text: "r1 crashes. W = 2 still succeeds (r2, r3): quorums tolerate N − W failures without any failover. W = 3 fails, **but** r2 and r3 stored `pink` anyway, so the next quorum read returns a value whose write was reported as failed. Quorum overlap is not the same as atomicity." },
  ],
  failureExperiment: {
    spec: { kind: 'dist', props: { experiment: 'leader-follower', nodes: 3 } },
    instructions: md(
      "Break single-leader replication in the two classic ways.",
      "1. **Lost write.** Use asynchronous replication and add 2 s latency to both followers. Write `x = 5` to the leader (acknowledged), then crash the leader within 2 s. Promote a follower and read `x`. **Expect:** the old value. An acknowledged write vanished, because it existed only on the dead leader.\n2. Repeat with **synchronous** replication to one follower. **Expect:** the write takes longer to acknowledge, and after failover `x = 5` is present on the promoted (synchronous) follower.\n3. **Split brain.** Instead of crashing the leader, *partition* it from the followers but not from one client. Promote a follower. Have the isolated client keep writing to the old leader. **Expect:** two nodes accepting writes for the same data, diverging. Then enable generation numbers/fencing and repeat. **Expect:** once the old leader sees the higher generation (or storage rejects its stale generation), its writes are refused.\n4. Switch to the **quorum** experiment with N = 5. Set W = 3, R = 3 and take two replicas down. **Expect:** reads and writes still succeed. Take a third down. **Expect:** both fail: the price of guaranteed overlap.",
    ),
  },
  production: md(
    "- **Know your RPO and RTO.** Async replicas mean failover can lose the last few seconds of acknowledged writes; decide whether that is acceptable per dataset and configure sync/quorum commits where it is not.\n- **Monitor replication lag** (bytes and seconds) per replica and alert before it exceeds your staleness budget or the window your failover can afford to lose.\n- **Rehearse failover.** Run it regularly in staging and production game days; measure time to detect, promote and redirect clients. Test the split-brain case, not just a clean crash.\n- **Fence.** Whatever does failover must guarantee the old leader stops accepting writes: generation numbers checked by clients/storage, STONITH (power off), or revoking its network access.\n- **In leaderless stores, schedule anti-entropy** (Cassandra: regular repairs) so rarely read keys converge too, and monitor hinted-handoff backlogs.\n- **From Go:** hold separate pools for leader and followers, retry writes on a new leader only when the operation is idempotent (or carries an idempotency key), and treat `context.DeadlineExceeded` during failover as \"outcome unknown\", not \"failed\".",
  ),
  mistakes: [
    {
      title: 'Returning the first quorum response instead of the newest',
      wrong: `func quorumRead(resps []Response, r int) (Response, error) {
	if len(resps) < r {
		return Response{}, ErrNoQuorum
	}
	return resps[0], nil // whichever replica answered first
}`,
      right: `best := resps[0]
for _, resp := range resps[1:] {
	if resp.Version > best.Version {
		best = resp
	}
}
return best, nil`,
      explanation: "The fastest replica is often the one that did the least work, for example one that missed the latest write. Quorum overlap only helps if you compare versions across all R responses and return the newest (then repair the stale ones).",
    },
    {
      title: 'Treating a timed-out write as a failed write',
      wrong: `if err := replicate(ctx, w); errors.Is(err, context.DeadlineExceeded) {
	return rollback() // assumes nothing was written
}`,
      right: `// outcome unknown: some replicas may have it
// retry with the same version/idempotency key, or read back to check`,
      explanation: "A timeout means you do not know what happened. Some replicas may have stored the write (as in the example, where a \"failed\" W = 3 write became visible). Design writes to be safely retryable and never assume a timed-out write had no effect.",
    },
    {
      title: 'Promoting a follower without fencing the old leader',
      explanation: "If the old leader was only slow or partitioned, it may still accept writes from clients that can reach it, giving two leaders and divergent data that is very hard to merge. Every promotion must come with a higher generation number that the rest of the system enforces, or with a guarantee the old leader is down (STONITH). PostgreSQL's docs call this out explicitly for standby promotion.",
    },
  ],
  bestPractices: [
    "Default to single-leader replication; adopt multi-leader or leaderless designs only for a concrete need (multi-region writes, extreme availability).",
    "Choose W and R from the failures you must tolerate, and keep W + R > N when reads must see the latest successful write.",
    "Compare versions on every quorum read, and repair stale replicas (read repair plus background anti-entropy).",
    "Stamp leadership with generation numbers and fence old leaders on every failover.",
    "Treat timeouts as unknown outcomes and make replicated writes idempotent.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: "For each N/W/R configuration, the program prints: whether read and write quorums always overlap, how many replicas can be down for writes, and for reads.",
      code: `package main

import "fmt"

// Quorum describes an N/W/R configuration.
type Quorum struct{ N, W, R int }

// Overlaps reports whether every read quorum must intersect every write quorum.
func (q Quorum) Overlaps() bool { return q.W+q.R > q.N }

// WriteTolerates is how many replicas can be unavailable while writes still succeed.
func (q Quorum) WriteTolerates() int { return q.N - q.W }

// ReadTolerates is how many replicas can be unavailable while reads still succeed.
func (q Quorum) ReadTolerates() int { return q.N - q.R }

func main() {
	for _, q := range []Quorum{{3, 2, 2}, {3, 3, 1}, {3, 1, 1}, {5, 3, 3}} {
		fmt.Println(q, q.Overlaps(), q.WriteTolerates(), q.ReadTolerates())
	}
}`,
      answer: `{3 2 2} true 1 1
{3 3 1} true 0 2
{3 1 1} false 2 2
{5 3 3} true 2 2`,
      explanation: "Overlap needs W + R > N. Writes survive N − W failed replicas, reads N − R. N = 3, W = 1, R = 1 is the fastest and most available but gives no overlap; N = 5 with W = R = 3 tolerates two failures for both.",
    },
    {
      kind: 'mcq',
      prompt: "A leader acknowledges a write, then crashes before its asynchronous followers receive it. A follower is promoted. What happens to the write?",
      options: [
        'It is replayed from the client automatically',
        'It is lost (unless the old leader\'s data is later recovered and reconciled)',
        'The new leader rejects all writes until it arrives',
        'Quorum rules guarantee it is on at least one follower',
      ],
      answer: 1,
      explanation: "With asynchronous replication, an acknowledged write can exist only on the leader. Promotion makes the most up-to-date follower authoritative, and that follower never saw it. Synchronous (or quorum) replication is how you avoid this, at a latency cost.",
    },
    {
      kind: 'mcq',
      prompt: "N = 3, W = 2, R = 2. Which statement is true?",
      options: [
        'Reads are linearizable',
        'Every read contacts at least one replica that stored the latest successful write',
        'Writes still succeed with two replicas down',
        'Read repair is unnecessary',
      ],
      answer: 1,
      explanation: "Any 2 of 3 overlap with any other 2 of 3, so a read always hears from a replica with the latest *successful* write. That is weaker than linearizability (in-flight and failed writes can still be observed inconsistently), writes need 2 live replicas, and stale replicas still need repair.",
    },
    {
      kind: 'findbug',
      prompt: "This failover routine promotes a new leader. Which line allows split brain?",
      code: `func failover(old, candidate *Node, gen int) {
	if old.Healthy() {
		return
	}
	candidate.Promote(gen)
	router.SetLeader(candidate)
	// old leader keeps its generation; clients that still reach it keep writing
}`,
      bugLines: [5],
      explanation: "The promotion uses the same generation number `gen` instead of a strictly higher one, and nothing fences the old leader. If the old node was only partitioned or slow (a failed health check proves nothing more), it can keep accepting writes. Promote with `gen+1`, have clients/storage reject lower generations, and fence the old node.",
    },
  ],
  exercises: [
    {
      id: 'b4-quorum-read',
      title: 'Quorum read with read-repair targets',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement `QuorumRead(responses, r)`.",
        "- Ignore responses with a non-nil `Err` (failed or timed-out replicas).\n- With fewer than `r` successful responses (or none at all), return `ErrNoQuorum`.\n- Otherwise return the successful response with the highest `Version`, plus the names of successful replicas that returned an older version (in input order): the read-repair targets.",
      ),
      starter: `package main

import (
	"errors"
	"fmt"
)

// Response is one replica's answer to a read. Err != nil means the replica
// failed or timed out; its other fields are meaningless.
type Response struct {
	Replica string
	Version int
	Value   string
	Err     error
}

var ErrNoQuorum = errors.New("read quorum not reached")

// QuorumRead needs at least r successful responses. It returns the value with
// the highest Version among the successful ones, plus the names of successful
// replicas that returned an older version (candidates for read repair), in
// the order they appear. With fewer than r successes it returns ErrNoQuorum.
func QuorumRead(responses []Response, r int) (Response, []string, error) {
	// TODO
	return Response{}, nil, nil
}

func main() {
	best, stale, err := QuorumRead([]Response{
		{"r1", 4, "old", nil},
		{"r2", 0, "", errors.New("timeout")},
		{"r3", 5, "new", nil},
	}, 2)
	fmt.Println(best.Value, stale, err)
}`,
      solution: `package main

import (
	"errors"
	"fmt"
)

// Response is one replica's answer to a read. Err != nil means the replica
// failed or timed out; its other fields are meaningless.
type Response struct {
	Replica string
	Version int
	Value   string
	Err     error
}

var ErrNoQuorum = errors.New("read quorum not reached")

// QuorumRead needs at least r successful responses. It returns the value with
// the highest Version among the successful ones, plus the names of successful
// replicas that returned an older version (candidates for read repair), in
// the order they appear. With fewer than r successes it returns ErrNoQuorum.
func QuorumRead(responses []Response, r int) (Response, []string, error) {
	var ok []Response
	for _, resp := range responses {
		if resp.Err == nil {
			ok = append(ok, resp)
		}
	}
	if len(ok) < r || len(ok) == 0 {
		return Response{}, nil, ErrNoQuorum
	}
	best := ok[0]
	for _, resp := range ok[1:] {
		if resp.Version > best.Version {
			best = resp
		}
	}
	var stale []string
	for _, resp := range ok {
		if resp.Version < best.Version {
			stale = append(stale, resp.Replica)
		}
	}
	return best, stale, nil
}

func main() {
	best, stale, err := QuorumRead([]Response{
		{"r1", 4, "old", nil},
		{"r2", 0, "", errors.New("timeout")},
		{"r3", 5, "new", nil},
	}, 2)
	fmt.Println(best.Value, stale, err)
}`,
      hints: [
        "First filter into a slice of successful responses.",
        "Check the quorum before looking at versions; a single fresh-looking response is not enough when R = 2.",
        "Find the best version in one pass, then collect replicas with `Version < best.Version` in a second pass.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"errors"
	"slices"
	"testing"
)

var timeout = errors.New("timeout")

func TestHighestVersionWins(t *testing.T) {
	best, stale, err := QuorumRead([]Response{
		{"r1", 4, "old", nil},
		{"r2", 9, "bogus", timeout},
		{"r3", 5, "new", nil},
	}, 2)
	if err != nil || best.Value != "new" || best.Replica != "r3" {
		t.Fatalf("got %+v, %v; want r3's version 5 (failed responses must be ignored)", best, err)
	}
	if !slices.Equal(stale, []string{"r1"}) {
		t.Fatalf("stale = %v, want [r1]", stale)
	}
}

func TestOrderDoesNotMatter(t *testing.T) {
	best, stale, err := QuorumRead([]Response{
		{"r3", 7, "c", nil}, {"r1", 2, "a", nil}, {"r2", 3, "b", nil},
	}, 3)
	if err != nil || best.Version != 7 {
		t.Fatalf("got %+v, %v; want version 7", best, err)
	}
	if !slices.Equal(stale, []string{"r1", "r2"}) {
		t.Fatalf("stale = %v, want [r1 r2]", stale)
	}
}

func TestAllFresh(t *testing.T) {
	_, stale, err := QuorumRead([]Response{{"r1", 3, "x", nil}, {"r2", 3, "x", nil}}, 2)
	if err != nil || len(stale) != 0 {
		t.Fatalf("got stale=%v err=%v; want no stale replicas", stale, err)
	}
}

func TestNoQuorum(t *testing.T) {
	_, _, err := QuorumRead([]Response{
		{"r1", 4, "a", nil}, {"r2", 0, "", timeout}, {"r3", 0, "", timeout},
	}, 2)
	if !errors.Is(err, ErrNoQuorum) {
		t.Fatalf("1 success with R=2: got %v, want ErrNoQuorum", err)
	}
	if _, _, err := QuorumRead(nil, 1); !errors.Is(err, ErrNoQuorum) {
		t.Fatalf("no responses: got %v, want ErrNoQuorum", err)
	}
}` },
      expectedOutputDescription: "All four tests pass: newest version wins, failed responses ignored, stale replicas listed, quorum enforced.",
    },
  ],
  realWorld: md(
    "- **Amazon's Dynamo** introduced the N/R/W quorum model with sloppy quorums, hinted handoff, read repair and Merkle-tree anti-entropy for its shopping-cart store, explicitly favouring availability for writes ([Dynamo paper, SOSP 2007](https://www.allthingsdistributed.com/files/amazon-dynamo-sosp2007.pdf)).\n- **Apache Cassandra** documents the same design: replication factor N, tunable per-query consistency levels as a version of R + W > N, read repair and hinted handoff ([Cassandra: Dynamo architecture](https://cassandra.apache.org/doc/latest/cassandra/architecture/dynamo.html)).\n- **PostgreSQL** is single-leader; its docs describe synchronous replication with `FIRST` and `ANY` (quorum-based) standby lists, and warn that failover tooling must prevent the old primary from continuing as primary ([PostgreSQL: Synchronous replication](https://www.postgresql.org/docs/current/warm-standby.html#SYNCHRONOUS-REPLICATION), [Failover](https://www.postgresql.org/docs/current/warm-standby-failover.html)).\n- **Martin Fowler's Patterns of Distributed Systems** catalogues the building blocks used here: Leader and Followers, Majority Quorum, Generation Clock, High-Water Mark and Follower Reads.",
  ),
  goConnection: {
    lessons: ['l2-errors-wrapping', 'l2-sentinel-errors', 'l2-structs', 'l4-errgroup-semaphore', 'l4-timeouts', 'l4-context-cancel'],
    note: md(
      "A real quorum client in Go fans out to N replicas concurrently and returns once W (or R) have answered: `errgroup` or a results channel plus a counter (`l4-errgroup-semaphore`), each call bounded by a `context` deadline and the rest cancelled when the quorum is reached (`l4-context-cancel`, `l4-timeouts`).",
      "The error design matters as much: a sentinel `ErrNoQuorum` wrapped with detail via `%w` (`l2-sentinel-errors`, `l2-errors-wrapping`) lets callers test `errors.Is(err, ErrNoQuorum)` without parsing strings.",
    ),
  },
  summary: [
    "Single-leader replication orders all writes through one node; followers replay its log synchronously or asynchronously.",
    "Failover must detect failure (by timeout), promote the most up-to-date follower, and fence the old leader with a higher generation; async failover can lose acknowledged writes.",
    "Leaderless quorums: writes need W acks, reads R replies; W + R > N guarantees overlap with the latest successful write.",
    "Quorums are not linearizability: failed writes can surface, concurrent writes conflict, sloppy quorums weaken overlap.",
    "Stale replicas converge through read repair, hinted handoff and anti-entropy.",
  ],
  furtherReading: [
    { title: 'Patterns of Distributed Systems: Leader and Followers', url: 'https://martinfowler.com/articles/patterns-of-distributed-systems/leader-follower.html', kind: 'blog' },
    { title: 'Patterns of Distributed Systems: Majority Quorum', url: 'https://martinfowler.com/articles/patterns-of-distributed-systems/majority-quorum.html', kind: 'blog' },
    { title: 'Patterns of Distributed Systems: Generation Clock', url: 'https://martinfowler.com/articles/patterns-of-distributed-systems/generation-clock.html', kind: 'blog' },
    { title: 'Amazon Dynamo paper (SOSP 2007)', url: 'https://www.allthingsdistributed.com/files/amazon-dynamo-sosp2007.pdf', kind: 'spec' },
    { title: 'PostgreSQL: Log-shipping standby servers (streaming and synchronous replication)', url: 'https://www.postgresql.org/docs/current/warm-standby.html', kind: 'official' },
  ],
	thinking: {
		model: 'Replication is about who is allowed to say yes to a write. With one leader, one node decides and others copy; with quorums, enough nodes must agree that any read group and any write group always share at least one member. Every hazard (lost writes, split brain, conflicts) comes from two nodes both believing they may say yes.',
		questions: [
			'Who may accept a write: one leader, several leaders, or any replica?',
			'When the leader looks dead, how do we know it is not just slow, and what stops it from accepting writes after a new leader exists?',
			'Do W and R overlap (W + R > N), and what happens when fewer than W nodes are reachable?',
			'When a write times out, did it fail or succeed somewhere? How does the system find out?',
			'How do stale replicas catch up: read repair, hinted handoff, anti-entropy?',
		],
		approach: [
			'Choose the topology from the write pattern: single leader by default, multi-leader for multi-region writes, leaderless for high write availability.',
			'For failover, define detection timeout, promotion rule (most up-to-date follower) and fencing (generation numbers checked by storage).',
			'For quorums, pick N, W and R from the latency and durability you need, and decide how conflicting versions are resolved.',
			'Treat a timeout as "unknown", make writes idempotent, and let reads pick the newest version they see.',
			'Test with partitions and paused nodes, not only crashed ones.',
		],
		rulesOfThumb: [
			'A common choice is N = 3 with W = 2 and R = 2: tolerates one slow or dead replica on both reads and writes.',
			'Without fencing, a paused old leader that wakes up will corrupt data; a generation number on every write stops it.',
			'Asynchronous followers make failover lossy; synchronous ones make writes wait for the slowest of them.',
			'A quorum read must return the newest version among the replies, not the first reply.',
		],
		misconceptions: [
			{ myth: 'W + R > N makes a leaderless store linearizable.', reality: 'Overlap guarantees you see the latest successful write, but concurrent writes, partially failed writes and sloppy quorums can still produce anomalies.' },
		],
		models: ['what-if-it-fails', 'coordination-is-expensive', 'clocks-lie'],
	},
}
