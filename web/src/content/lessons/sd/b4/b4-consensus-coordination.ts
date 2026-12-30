import type { Lesson } from '../../../../types/content.ts'
import { fence, md } from './md.ts'

export const lesson: Lesson = {
  id: 'b4-consensus-coordination',
  moduleId: 'b4-m4-consensus',
  title: 'Coordination services: etcd and ZooKeeper',
  minutes: 12,
  objectives: [
    'Explain what a coordination service provides on top of consensus: a small linearizable store, leases or sessions, watches and ordered revisions',
    'Build leader election and service membership from ephemeral keys and watches',
    'Avoid the herd effect by watching only your predecessor',
    'Recognise what a coordination service is not: a general database or a message bus',
  ],
  skills: ['distributed', 'cloud'],
  glossary: ['sd-coordination-service', 'sd-consensus', 'sd-raft', 'sd-leader-election', 'sd-lease', 'sd-fencing-token', 'sd-service-discovery', 'sd-distributed-lock'],
  intro: md(
    "Few teams should implement Raft or Paxos. Most need consensus for a handful of small decisions: who is the leader of this job, which nodes are members, what is the current configuration, who holds this lock. **Coordination services** package consensus as a small, strongly consistent key-value store with a few extra primitives, so applications can make those decisions safely with ordinary client calls.",
    "The two best-known are **Apache ZooKeeper** (from Yahoo!, inspired by Google's **Chubby** lock service) and **etcd** (from CoreOS, built on Raft, best known as Kubernetes' backing store). Consul plays a similar role. This lesson covers the primitives they share and the recipes built from them.",
  ),
  analogy: md(
    "A small, very careful registry office. It does not store your furniture, only a few important certificates, and every certificate is stamped with a serial number in the order it was issued. You can register \"I am the shift manager\" only while you keep phoning in every few minutes; stop calling and the registration lapses. Anyone can ask to be told the moment a certificate changes.",
  ),
  visual: {
    spec: { kind: 'dist', props: { experiment: 'leader-election', nodes: 3 } },
    caption: md(
      "Inside a coordination service: three servers running Raft. Crash the leader and watch a new one elected in a higher term; clients of etcd or ZooKeeper only see a short pause. Partition the leader into a minority and it can no longer commit, so the service refuses writes there rather than diverge. **Simulation.**",
    ),
  },
  internals: md(
    "### Primitives",
    "- **Linearizable writes and (optionally) reads** of small keys, ordered by a global **revision** (etcd) or **zxid** (ZooKeeper). Every change gets a higher number, which makes revisions natural fencing tokens.\n- **Conditional updates**: etcd transactions `If(compare...) Then(ops...) Else(ops...)` comparing a key's value, version, `CreateRevision` or `ModRevision`; ZooKeeper `setData`/`delete` with an expected version. This is compare-and-swap.\n- **Leases / sessions**: a client holds a lease (etcd, with a TTL refreshed by `KeepAlive`) or a session (ZooKeeper, kept alive by heartbeats). Keys attached to an etcd lease, or **ephemeral** znodes in ZooKeeper, are deleted when the lease or session expires: the service's way of saying \"this client is gone\".\n- **Watches**: subscribe to changes on a key or prefix. etcd watches stream every event from a given revision, so a client that reconnects can resume without missing changes (as long as that revision has not been compacted). ZooKeeper's classic watches are one-shot triggers that must be re-registered (newer versions add persistent watches).\n- **Sequential keys**: ZooKeeper appends a monotonically increasing counter to **sequential** znodes; in etcd the `CreateRevision` plays that role.",
    "### Recipes",
    "- **Leader election**: each candidate creates an ephemeral key under a prefix (`/election/<id>` with its lease). The key with the **lowest** create revision (or sequence number) is the leader. Each other candidate **watches only its predecessor**; when that key disappears, it rechecks. Watching the leader key alone would wake every candidate on every change: the **herd effect**.\n- **Distributed lock**: the same recipe; holding the lowest key means holding the lock. The key's revision is a fencing token (`b4-coord-distributed-locks`).\n- **Membership / service discovery**: each instance registers an ephemeral key with its address; clients list the prefix and watch it.\n- **Configuration**: store config under a key; services watch it and reload.\n- **Barriers and queues**: possible, but usually better served by other tools.",
    fence(`/election/worker-a  createRev 101  <- leader (lowest)
/election/worker-c  createRev 107  watches worker-a
/election/worker-b  createRev 112  watches worker-c
worker-a's lease expires -> key deleted -> worker-c wakes, finds itself lowest, leads`, 'text'),
    "### What it is not",
    "Every write goes through the Raft (or ZAB, for ZooKeeper) leader, is replicated to a majority and fsynced. Throughput is limited, and the whole dataset is kept small: etcd's default request size limit is 1.5 MiB and its default storage quota 2 GiB, with 8 GiB as the suggested maximum. Do not use it as a general database, a cache, a queue or a log of business events. Store **pointers and decisions** there, data elsewhere.",
    "### A lease is not a guarantee",
    "A client whose lease expired may not know it yet: it may be paused in GC, partitioned, or its clock may run slow. During that window it still believes it is the leader while a new leader has been elected. Any action the leader takes on shared resources must therefore carry a **fencing token** (the revision of its election key) that the resource checks, or be done through the coordination service itself with a transaction that compares the leader key.",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Workers electing a scheduler and discovering each other through etcd',
        design: {
          nodes: [
            { id: 'w1', kind: 'worker', label: 'Worker A (leader)', x: 140, y: 140 },
            { id: 'w2', kind: 'worker', label: 'Worker B', x: 140, y: 300 },
            { id: 'w3', kind: 'worker', label: 'Worker C', x: 140, y: 460 },
            { id: 'etcd', kind: 'etcd', label: 'etcd (3 members, Raft)', x: 480, y: 300, replicas: 3, config: { keys: '/election/*, /members/*, /config/*' } },
            { id: 'db', kind: 'postgres', label: 'Job database', x: 820, y: 140, config: { fencing: 'reject jobs with older leader revision' } },
            { id: 'api', kind: 'go-service', label: 'API', x: 820, y: 460 },
          ],
          edges: [
            { id: 'e1', from: 'w1', to: 'etcd', protocol: 'grpc', label: 'lease keepalive' },
            { id: 'e2', from: 'w2', to: 'etcd', protocol: 'grpc', label: 'watch predecessor' },
            { id: 'e3', from: 'w3', to: 'etcd', protocol: 'grpc' },
            { id: 'e4', from: 'w1', to: 'db', protocol: 'sql', label: 'schedule jobs + token' },
            { id: 'e5', from: 'api', to: 'etcd', protocol: 'grpc', label: 'watch /members' },
          ],
          flows: [
            {
              id: 'f1', name: 'Leader failover',
              steps: [
                { edge: 'e1', note: 'A holds the lowest key under /election/ and refreshes its lease every few seconds.' },
                { edge: 'e4', note: 'A schedules jobs, sending its election key revision as a fencing token.' },
                { edge: 'e2', note: 'B watches only A\'s key. When A stops renewing (crash or pause), the lease expires and etcd deletes the key.' },
                { edge: 'e2', reverse: true, note: 'B receives the DELETE event, finds itself lowest, and becomes leader with a higher revision.' },
                { edge: 'e5', note: 'The API sees membership change through its watch on /members/.' },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "The coordination service makes one decision (who leads) and announces membership. The job database still checks fencing tokens, because a paused worker A can wake up believing it still leads.",
    ),
  },
  tradeoffs: md(
    "- **Coordination service vs database row locks**: if you already have a strongly consistent database, `SELECT ... FOR UPDATE` or an advisory lock may be enough for a single-region app; a coordination service adds an operational dependency but gives leases, watches and failure detection designed for this.\n- **etcd vs ZooKeeper vs Consul**: etcd has a flat key space, MVCC revisions and gRPC watch streams, and is the default for Kubernetes; ZooKeeper has a hierarchical namespace, ephemeral/sequential znodes and a long track record in the Hadoop/Kafka ecosystem; Consul adds service discovery, health checks and DNS. All are CP: during a partition the minority side cannot write.\n- **Short vs long lease TTL**: short TTLs detect failures fast but expire during GC pauses or network blips, causing needless failovers; long TTLs mean longer outages when a leader really dies.\n- **Running your own vs managed**: a 3- or 5-member cluster is small but critical; losing quorum stops every dependent system.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"slices"
	"strings"
)

// KV models the parts of an etcd-like store that coordination needs:
// a global revision, create revisions, leases with TTLs, and watches.
type KV struct {
	rev      int64
	now      int64 // simulated seconds
	keys     map[string]item
	leases   map[int64]int64 // lease id -> expiry time
	watchers []func(event string, key string)
}

type item struct {
	val       string
	createRev int64
	lease     int64
}

func NewKV() *KV { return &KV{keys: map[string]item{}, leases: map[int64]int64{}} }

func (kv *KV) Grant(id, ttl int64)     { kv.leases[id] = kv.now + ttl }
func (kv *KV) KeepAlive(id, ttl int64) { kv.leases[id] = kv.now + ttl }

// CreateIfAbsent is a transaction: If(CreateRevision(key) == 0) Then(Put).
func (kv *KV) CreateIfAbsent(key, val string, lease int64) bool {
	if _, ok := kv.keys[key]; ok {
		return false
	}
	kv.rev++
	kv.keys[key] = item{val, kv.rev, lease}
	kv.notify("PUT", key)
	return true
}

func (kv *KV) notify(ev, key string) {
	for _, w := range kv.watchers {
		w(ev, key)
	}
}

// Advance moves the clock; keys attached to expired leases are deleted.
func (kv *KV) Advance(sec int64) {
	kv.now += sec
	for id, exp := range kv.leases {
		if exp > kv.now {
			continue
		}
		delete(kv.leases, id)
		for _, k := range slices.Sorted(func(yield func(string) bool) {
			for k, it := range kv.keys {
				if it.lease == id && !yield(k) {
					return
				}
			}
		}) {
			kv.rev++
			delete(kv.keys, k)
			kv.notify("DELETE", k)
		}
	}
}

// Leader is the candidate key under prefix with the lowest create revision.
func (kv *KV) Leader(prefix string) (string, int64) {
	best, bestRev := "", int64(0)
	for k, it := range kv.keys {
		if strings.HasPrefix(k, prefix) && (bestRev == 0 || it.createRev < bestRev) {
			best, bestRev = it.val, it.createRev
		}
	}
	return best, bestRev
}

func main() {
	kv := NewKV()
	kv.watchers = append(kv.watchers, func(ev, key string) {
		l, rev := kv.Leader("/election/")
		fmt.Printf("t=%2d watch: %-6s %-18s -> leader %s (rev %d)\\n", kv.now, ev, key, l, rev)
	})

	kv.Grant(1, 10) // worker-a's session lease, TTL 10 s
	kv.Grant(2, 10) // worker-b's session lease
	kv.CreateIfAbsent("/election/a", "worker-a", 1)
	kv.CreateIfAbsent("/election/b", "worker-b", 2)

	for range 3 { // both send keepalives every 4 s
		kv.Advance(4)
		kv.KeepAlive(1, 10)
		kv.KeepAlive(2, 10)
	}
	fmt.Printf("t=%2d worker-a stops sending keepalives (crash or long GC pause)\\n", kv.now)
	for range 4 {
		kv.Advance(4)
		kv.KeepAlive(2, 10)
	}
}`,
    expectedOutput: `t= 0 watch: PUT    /election/a        -> leader worker-a (rev 1)
t= 0 watch: PUT    /election/b        -> leader worker-a (rev 1)
t=12 worker-a stops sending keepalives (crash or long GC pause)
t=24 watch: DELETE /election/a        -> leader worker-b (rev 2)`,
  },
  walkthrough: [
    { lines: [9, 25], text: "A toy model of the parts of etcd that coordination uses: a global revision counter, each key's create revision and lease, lease expiry times on a simulated clock, and watchers. This is a **model**, not etcd: no Raft, no persistence, one process." },
    { lines: [27, 28], text: "Granting and renewing a lease both set its expiry to now + TTL. In etcd a client library sends `KeepAlive` in the background." },
    { lines: [30, 39], text: "Create-if-absent is the transaction `If(CreateRevision(key) == 0) Then(Put)`. Each successful write bumps the global revision, so the create revision records the order in which candidates arrived." },
    { lines: [47, 67], text: "When time passes, expired leases are revoked and every key attached to them is deleted, producing DELETE events. This is how a crashed client's registration disappears without anyone deleting it." },
    { lines: [69, 78], text: "The leader is the candidate with the lowest create revision: first come, first served, and every client computes the same answer." },
    { lines: [80, 90], text: "A watcher prints every event with the current leader. Two workers register under `/election/` with their own leases; worker-a arrived first." },
    { lines: [92, 101], text: "Both renew every 4 s. Then worker-a stops renewing. Its lease (TTL 10 s) expires, its key is deleted at the next check (t=24), and the watch shows worker-b taking over with no message from worker-a at all. Note that worker-a, if merely paused, does not know any of this happened." },
  ],
  failureExperiment: {
    spec: { kind: 'dist', props: { experiment: 'leader-election', nodes: 3 } },
    instructions: md(
      "Watch the consensus group underneath a coordination service. **Simulation** of Raft elections.",
      "1. Play with 3 servers. **Expect:** one leader; client writes commit.\n2. Crash the leader. **Expect:** after an election timeout a new leader appears in a higher term. Clients of the service would see a pause of roughly that timeout, then continue.\n3. Partition the leader into a minority. **Expect:** the majority elects a new leader; the old one cannot commit. A client connected to the old leader gets errors or timeouts, never divergent data: this is why coordination services are CP.\n4. Crash two of three servers. **Expect:** no leader can be elected. Every system that relies on this service for elections or locks would now be stuck. What does that say about the service's own availability requirements and member count?",
    ),
  },
  production: md(
    "- **Run 3 or 5 members** across zones; never 2 or 4 (no extra fault tolerance). Monitor leader changes, proposal failures, fsync latency and database size.\n- **Keep data small** and compact old revisions (etcd auto-compaction, defragmentation); watch the storage quota or the cluster goes read-only when it is exceeded.\n- **Tune lease TTLs to pause behaviour**: a TTL shorter than your worst GC or VM pause causes false failovers.\n- **Always fence** side effects of leadership with the election key's revision, or perform them as transactions that compare the leader key.\n- **Prefer the official recipes** (`concurrency.NewElection`, `concurrency.NewMutex` in etcd's Go client; Apache Curator for ZooKeeper) over hand-rolled ones.",
  ),
  mistakes: [
    {
      title: 'Using the coordination service as a database or queue',
      explanation: "Writing every order, event or metric into etcd or ZooKeeper turns a small consensus group into a bottleneck, grows the data past its quotas and slows the decisions that actually need consensus. Store configuration, membership, leadership and pointers there; store data in a database or log.",
    },
    {
      title: 'Every candidate watching the leader key',
      explanation: "With hundreds of candidates watching one key, every change wakes all of them, and they all hit the service at once (the herd effect). Watch only the key immediately before yours in creation order; only one client wakes per change.",
    },
    {
      title: 'Acting as leader without fencing',
      wrong: `e := concurrency.NewElection(sess, "/scheduler")
if err := e.Campaign(ctx, id); err != nil {
	return err
}
for job := range jobs {
	db.Exec("UPDATE jobs SET owner = $1 WHERE id = $2", id, job) // no token
}`,
      right: `e := concurrency.NewElection(sess, "/scheduler")
if err := e.Campaign(ctx, id); err != nil {
	return err
}
token := e.Rev() // revision of our election key: increases with every new leader
for job := range jobs {
	db.Exec("UPDATE jobs SET owner = $1, token = $2 WHERE id = $3 AND token <= $2", id, token, job)
}`,
      explanation: "After a long pause the old leader may still be inside the loop while a new leader runs. Passing the election revision and having the resource reject smaller tokens makes the stale leader's writes harmless (error handling elided).",
    },
  ],
  bestPractices: [
    "Use a coordination service for small, critical decisions: leadership, locks, membership, configuration.",
    "Build recipes from leases/ephemeral keys, conditional writes and watches; use the official client recipes.",
    "Watch your predecessor, not the leader, to avoid the herd effect.",
    "Treat lease expiry as eventual; fence every side effect with a revision.",
    "Run an odd number of members across failure domains and monitor them as critical infrastructure.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: "In etcd-based leader election, how is the leader determined among keys under the election prefix?",
      options: [
        'The key with the highest value',
        'The key with the lowest create revision',
        'A random key chosen by the etcd leader',
        'The key whose lease has the longest TTL',
      ],
      answer: 1,
      explanation: "Create revisions are assigned in commit order by the replicated log, so every client agrees on which candidate came first.",
    },
    {
      kind: 'mcq',
      prompt: "What happens to a ZooKeeper ephemeral znode when its client's session expires?",
      options: ['It is kept until manually deleted', 'It is deleted by the service', 'It becomes persistent', 'It is moved to a dead-letter path'],
      answer: 1,
      explanation: "Ephemeral znodes live as long as the session. Expiry removes them, which is how membership and election recipes learn that a client is gone.",
    },
    {
      kind: 'mcq',
      prompt: "A 3-member etcd cluster loses two members. What can clients do?",
      options: [
        'Read and write normally through the surviving member',
        'Write, but only with a lease',
        'No linearizable writes (and no linearizable reads) until a majority is back',
        'Writes succeed and are merged later',
      ],
      answer: 2,
      explanation: "One of three is not a majority, so no leader can be elected and nothing can commit. Serializable (possibly stale) reads from the survivor may still be possible, but anything that needs consensus stops.",
    },
    {
      kind: 'predict',
      prompt: "Candidates and their create revisions are listed. Each watches its predecessor (the next lower revision). Who does `c` watch?",
      code: `package main

import "fmt"

func main() {
	revs := map[string]int{"a": 12, "b": 30, "c": 25, "d": 7}
	me := "c"
	pred, best := "", 0
	for k, r := range revs {
		if r < revs[me] && r > best {
			pred, best = k, r
		}
	}
	fmt.Println(pred)
}`,
      answer: `a`,
      explanation: "c has revision 25. Lower revisions are 12 (a) and 7 (d); the largest of those is 12, so c watches a. d (lowest) is the leader.",
    },
  ],
  exercises: [
    {
      id: 'b4-coord-predecessor',
      title: 'Who leads, and whom do I watch?',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Candidates register keys with unique create revisions. Implement `Predecessor(me string, revs map[string]int64) (string, bool)`:",
        "- If `me` has the lowest revision, return `\"\", true`: I am the leader.\n- Otherwise return the key with the **largest revision smaller than mine** and `false`: the one key I should watch.\n- If `me` is not registered, return `\"\", false`.",
      ),
      starter: `package main

import "fmt"

// Predecessor returns the key to watch (the next lower create revision), or
// isLeader=true when me has the lowest revision.
func Predecessor(me string, revs map[string]int64) (watch string, isLeader bool) {
	// TODO
	return "", true
}

func main() {
	revs := map[string]int64{"a": 12, "b": 30, "c": 25, "d": 7}
	fmt.Println(Predecessor("c", revs))
	fmt.Println(Predecessor("d", revs))
}`,
      solution: `package main

import "fmt"

// Predecessor returns the key to watch (the next lower create revision), or
// isLeader=true when me has the lowest revision.
func Predecessor(me string, revs map[string]int64) (watch string, isLeader bool) {
	mine, ok := revs[me]
	if !ok {
		return "", false
	}
	var best int64 = -1
	for k, r := range revs {
		if r < mine && r > best {
			watch, best = k, r
		}
	}
	if best == -1 {
		return "", true
	}
	return watch, false
}

func main() {
	revs := map[string]int64{"a": 12, "b": 30, "c": 25, "d": 7}
	fmt.Println(Predecessor("c", revs))
	fmt.Println(Predecessor("d", revs))
}`,
      hints: [
        "Look up my own revision first; a missing key is not a leader.",
        "Among revisions strictly smaller than mine, keep the largest.",
        "If none is smaller, I am the leader.",
      ],
      check: { type: 'test', testCode: `package main

import "testing"

func TestPredecessor(t *testing.T) {
	revs := map[string]int64{"a": 12, "b": 30, "c": 25, "d": 7}
	cases := []struct {
		me     string
		watch  string
		leader bool
	}{
		{"d", "", true},
		{"a", "d", false},
		{"c", "a", false},
		{"b", "c", false},
		{"zz", "", false},
	}
	for _, c := range cases {
		w, l := Predecessor(c.me, revs)
		if w != c.watch || l != c.leader {
			t.Errorf("Predecessor(%q) = %q, %v; want %q, %v", c.me, w, l, c.watch, c.leader)
		}
	}
}

func TestSingleCandidate(t *testing.T) {
	if w, l := Predecessor("only", map[string]int64{"only": 99}); w != "" || !l {
		t.Fatalf("single candidate: got %q, %v; want leader", w, l)
	}
}

func TestAfterLeaderLeaves(t *testing.T) {
	revs := map[string]int64{"a": 12, "b": 30, "c": 25}
	if _, l := Predecessor("a", revs); !l {
		t.Fatal("after d's key is deleted, a (lowest) should lead")
	}
}` },
      expectedOutputDescription: "All three tests pass: predecessors, single candidate and leadership after the old leader's key disappears.",
    },
  ],
  realWorld: md(
    "- **Kubernetes** stores all cluster state in etcd, and its control-plane components use **Lease** objects for leader election and node heartbeats ([Kubernetes: Leases](https://kubernetes.io/docs/concepts/architecture/leases/)).\n- **etcd** documents its API guarantees (linearizable reads by default, revision ordering) and its size limits ([API guarantees](https://etcd.io/docs/v3.5/learning/api_guarantees/), [system limits](https://etcd.io/docs/v3.5/dev-guide/limit/)). The Go client's [concurrency package](https://pkg.go.dev/go.etcd.io/etcd/client/v3/concurrency) provides `NewSession`, `NewElection` and `NewMutex`.\n- **ZooKeeper** documents its data model, ephemeral and sequential znodes and watches ([ZooKeeper overview](https://zookeeper.apache.org/doc/r3.9.3/zookeeperOver.html)) and the election and lock recipes, including the herd-effect advice ([recipes](https://zookeeper.apache.org/doc/r3.9.3/recipes.html)).\n- **Google's Chubby** paper describes a coarse-grained lock service with **sequencers**, an early form of fencing tokens ([The Chubby lock service](https://research.google/pubs/the-chubby-lock-service-for-loosely-coupled-distributed-systems/)).\n- **Apache Kafka** replaced its ZooKeeper dependency with a built-in Raft-based controller quorum (KRaft); Kafka 4.x runs without ZooKeeper.",
  ),
  goConnection: {
    lessons: ['l3-context-basics', 'l4-select-basics', 'l4-graceful-shutdown', 'l7-k8s-deploying'],
    note: md(
      "etcd's Go client is idiomatic Go: a `concurrency.Session` keeps its lease alive in a background goroutine and exposes `Done()`, a channel closed when the lease is lost. A leader loop should `select` on that channel alongside its work (`l4-select-basics`) and stop acting as leader the moment it fires, passing a `context.Context` derived from it to everything it does (`l3-context-basics`). On shutdown, `Resign` the election so a successor takes over immediately instead of waiting for the TTL (`l4-graceful-shutdown`).",
    ),
  },
  summary: [
    "Coordination services expose consensus as a small linearizable store with revisions, conditional writes, leases or sessions, and watches.",
    "Election, locks and membership are recipes: ephemeral keys, lowest create revision wins, watch your predecessor.",
    "They are CP and small by design: not a database, cache or queue.",
    "Lease expiry tells the service a client is gone, not the client itself; fence side effects with revisions.",
    "Run 3 or 5 members across zones and treat the service as critical infrastructure.",
  ],
  furtherReading: [
    { title: 'etcd: API guarantees', url: 'https://etcd.io/docs/v3.5/learning/api_guarantees/', kind: 'official' },
    { title: 'etcd Go client: concurrency package (sessions, elections, mutexes)', url: 'https://pkg.go.dev/go.etcd.io/etcd/client/v3/concurrency', kind: 'package' },
    { title: 'ZooKeeper recipes (leader election, locks, herd effect)', url: 'https://zookeeper.apache.org/doc/r3.9.3/recipes.html', kind: 'official' },
    { title: 'Burrows: The Chubby lock service for loosely-coupled distributed systems (OSDI 2006)', url: 'https://research.google/pubs/the-chubby-lock-service-for-loosely-coupled-distributed-systems/', kind: 'spec' },
    { title: 'Patterns of Distributed Systems: Consistent Core', url: 'https://martinfowler.com/articles/patterns-of-distributed-systems/consistent-core.html', kind: 'blog' },
  ],
  thinking: {
    model: 'A coordination service is a tiny, very trustworthy notice board run by consensus: a few kilobytes of keys everyone agrees on, with timestamps (revisions), notes that vanish when their author stops checking in (leases), and a bell that rings when a note changes (watches). Leader election and membership are just etiquette for using that board.',
    questions: [
      'Is this data small, rarely changing and something every node must agree on? If not, it does not belong here.',
      'What happens to my key when my process pauses or loses its connection?',
      'How many clients wake up when one key changes?',
      'When I think I am leader, what stops a previous leader from still acting?',
      'Is the cluster spread across zones, sized at 3 or 5 members, and monitored as critical infrastructure?',
    ],
    approach: [
      'Write the recipe in terms of primitives: an ephemeral key with a lease, a conditional create, a watch.',
      'For election or locks, order candidates by create revision and have each one watch only its predecessor.',
      'Pass the revision of your key as a fencing token to every resource you modify.',
      'Handle lease loss: stop acting when the lease is gone or the session expires, and re-campaign.',
      'Keep application data elsewhere; store only pointers, configuration and membership.',
    ],
    rulesOfThumb: [
      'If you are writing many megabytes or thousands of writes per second, use a database or queue instead.',
      'Watching your predecessor avoids waking every client on each change (the herd effect).',
      'Lease expiry tells the service you are gone; your process may not know yet, so fence.',
      'Three members tolerate one failure, five tolerate two; even numbers add cost without tolerance.',
    ],
    misconceptions: [
      { myth: 'Holding the leader key means only I am acting as leader.', reality: 'A paused old leader may wake up and act before noticing its lease expired; only fencing at the resource prevents damage.' },
    ],
    models: ['coordination-is-expensive', 'clocks-lie', 'one-owner-per-resource'],
  },
}
