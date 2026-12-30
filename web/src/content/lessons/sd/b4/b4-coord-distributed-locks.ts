import type { Lesson } from '../../../../types/content.ts'
import { fence, md } from './md.ts'

export const lesson: Lesson = {
  id: 'b4-coord-distributed-locks',
  moduleId: 'b4-m6-coordination',
  title: 'Distributed locks, leases and fencing',
  minutes: 18,
  objectives: [
    'Distinguish locks for efficiency from locks for correctness',
    'Explain why a lock needs a lease, and why a lease alone cannot guarantee mutual exclusion',
    'Implement fencing tokens and a storage layer that rejects stale writers',
    'Evaluate lock services (etcd, ZooKeeper, a database, Redis) against those requirements',
  ],
  skills: ['distributed', 'concurrency'],
  glossary: ['sd-distributed-lock', 'sd-lease', 'sd-fencing-token', 'sd-clock-skew', 'sd-coordination-service', 'sd-split-brain', 'sd-optimistic-locking'],
  intro: md(
    "Inside one process, `sync.Mutex` guarantees that only one goroutine runs a critical section. Across machines you want the same thing: only one worker sends tonight's invoices, only one node compacts this file, only one leader writes to this table. A **distributed lock** is a lock held in some shared service that every worker checks.",
    "Two complications make it fundamentally different from a mutex. A holder can **crash**, so the lock must expire (a **lease**). And a holder can be **paused** (GC, VM migration, a slow disk) or cut off for longer than the lease, then resume and act as if it still held the lock while someone else does. A lease alone therefore cannot guarantee that at most one client acts at a time. **Fencing tokens** close the gap, by having the protected resource itself reject the stale holder.",
  ),
  analogy: md(
    "A hotel key card that expires at checkout. A guest who oversleeps past checkout still has the card in their hand and may walk to the room believing it is theirs, even though the room was reassigned an hour ago. The fix is not a better alarm clock: the door lock remembers the newest card issued for the room and refuses any older card.",
  ),
  visual: {
    spec: { kind: 'dist', props: { experiment: 'distributed-lock' } },
    caption: md(
      "Two clients take turns acquiring a lease, writing to storage, and releasing. Pause one client past its lease expiry and watch two clients believe they hold the lock. Turn on fencing and the storage rejects the stale write. **Simulation**; tokens start at 34.",
    ),
  },
  internals: md(
    "### Efficiency or correctness?",
    "Martin Kleppmann's distinction: a lock for **efficiency** prevents duplicate work (two nodes sending the same report); if it occasionally fails, the cost is some wasted effort or a duplicate email. A lock for **correctness** protects an invariant (no two writers corrupting a file, no double payment); if it fails, data is wrong. For efficiency, almost any lock with a TTL is fine. For correctness, you need the guarantees below, and you should ask whether a lock is the right tool at all (a conditional write or a database transaction is often simpler).",
    "### Leases",
    "A lease is a lock with an expiry. The lock service grants it for a TTL; the holder renews it periodically; if the holder dies, the lease expires and someone else can acquire it. This prevents a crashed holder from blocking everyone forever, and is how etcd leases, ZooKeeper sessions, Chubby and Kubernetes Lease objects work.",
    "### Why a lease is not enough",
    fence(`C1: acquire lease (token 34) ... check "lease still valid" ... [GC pause 30 s] ... write(x)
                                            lease expires
C2:                                         acquire lease (token 35) ... write(y)
                                                                                 C1's write(x) arrives
                                                                                 -> overwrites y`, 'text'),
    "Checking the lease right before writing does not help: the pause can happen **between** the check and the write, or the write can sit in a network buffer. Clock problems make it worse: if the lock service's clock jumps forward, or the client's runs slow, the client believes its lease is valid when the service has already expired it. Any scheme that relies only on timing can be broken by an unlucky pause.",
    "### Fencing tokens",
    "Each grant returns a **token** that strictly increases (etcd revision, ZooKeeper zxid or znode version, a database sequence, Chubby's *sequencer*). The client sends the token with every write to the protected resource, and the resource **rejects any token lower than the highest it has seen**. When C1 wakes up with token 34 after C2 wrote with 35, its write is refused. Safety now depends on the resource, not on timing.",
    "Fencing requires the resource to cooperate. A database can do it with a conditional update (`WHERE fence <= $token`); an object store with conditional writes; your own service by storing the highest token. If the resource cannot check tokens (a third-party API), fall back to idempotency keys and designs that tolerate occasional duplicates.",
    "### Lock service requirements for correctness",
    "- **Linearizable state** so two clients cannot both be granted the lock: a consensus-backed store (etcd, ZooKeeper, Consul) or a single strongly consistent database.\n- **Monotonic tokens** returned with every grant.\n- **Leases** with sensible TTLs and renewal.\n- **Release only by the current holder**: release must check the token or holder id, or a stale client can release a lock someone else now holds.",
    "### The Redlock debate",
    "Redis's Redlock algorithm acquires a lock on a majority of independent Redis nodes with a TTL. Kleppmann argued (2016) that it is unsafe for correctness because it relies on bounded pauses and clock drift and does not produce fencing tokens; Redis's author Salvatore Sanfilippo replied defending its assumptions. Both posts are worth reading. The practical conclusion most teams draw: Redis locks are fine for efficiency; for correctness, use a consensus-backed store and fencing.",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Workers coordinating through a lock with fencing',
        design: {
          nodes: [
            { id: 'w1', kind: 'worker', label: 'Worker 1', x: 120, y: 180 },
            { id: 'w2', kind: 'worker', label: 'Worker 2', x: 120, y: 420 },
            { id: 'lock', kind: 'etcd', label: 'Lock service (etcd)', x: 440, y: 300, replicas: 3, config: { ttl: '15s', token: 'key create revision' } },
            { id: 'db', kind: 'postgres', label: 'Protected table', x: 780, y: 300, config: { check: 'UPDATE ... WHERE fence <= $token' } },
          ],
          edges: [
            { id: 'e1', from: 'w1', to: 'lock', protocol: 'grpc', label: 'acquire / renew' },
            { id: 'e2', from: 'w2', to: 'lock', protocol: 'grpc' },
            { id: 'e3', from: 'w1', to: 'db', protocol: 'sql', label: 'write + token' },
            { id: 'e4', from: 'w2', to: 'db', protocol: 'sql', label: 'write + token' },
          ],
          flows: [
            {
              id: 'f1', name: 'Paused holder is fenced off',
              steps: [
                { edge: 'e1', note: 'Worker 1 acquires the lock: token 34.' },
                { edge: 'e1', reverse: true, note: 'Then it stalls in a long GC pause and stops renewing.' },
                { edge: 'e2', note: 'The lease expires; worker 2 acquires: token 35.' },
                { edge: 'e4', note: 'Worker 2 writes with token 35; the table records fence = 35.' },
                { edge: 'e3', note: 'Worker 1 resumes and writes with token 34: 0 rows updated. It learns it lost the lock and stops.' },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "The lock service decides who should act; the database enforces it. Without the token check in the database, the diagram would end with worker 1 overwriting worker 2.",
    ),
  },
  tradeoffs: md(
    "- **No distributed lock, just conditional writes**: if the critical section is one database update, optimistic concurrency (`WHERE version = $v`) or a row lock inside a transaction is simpler and safe.\n- **Database row or advisory locks**: strongly consistent if the database is; PostgreSQL session-level advisory locks are released when the connection drops, which ties the lock's life to a connection, not to the work.\n- **Consensus-backed lock (etcd, ZooKeeper)**: linearizable, gives tokens; an extra critical dependency and a majority round trip per acquire.\n- **Redis single-instance or Redlock**: fast and simple; acceptable for efficiency locks; for correctness, its safety depends on timing assumptions and it provides no fencing token by itself.\n- **TTL length**: short TTLs recover quickly from crashes but expire during pauses (more lost work, more fencing rejections); long TTLs block progress longer when a holder really dies.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"errors"
	"fmt"
)

// LockService grants a lease with a TTL and a fencing token that increases
// with every grant. Time is a simulated clock owned by the lock service.
type LockService struct {
	holder  string
	expires int
	token   int
}

func (l *LockService) Acquire(client string, now, ttl int) (int, bool) {
	if l.holder != "" && now < l.expires {
		return 0, false
	}
	l.token++
	l.holder, l.expires = client, now+ttl
	return l.token, true
}

// Storage optionally checks fencing tokens.
type Storage struct {
	fencing bool
	maxSeen int
	data    string
}

var ErrStale = errors.New("rejected: stale fencing token")

func (s *Storage) Write(token int, v string) error {
	if s.fencing && token < s.maxSeen {
		return ErrStale
	}
	s.maxSeen = max(s.maxSeen, token)
	s.data = v
	return nil
}

func run(fencing bool) {
	ls := &LockService{token: 33}
	st := &Storage{fencing: fencing}
	fmt.Printf("fencing=%v\\n", fencing)

	t1, _ := ls.Acquire("C1", 0, 10)
	fmt.Printf("  t=0  C1 acquires lease (ttl 10), token %d, then pauses (GC)\\n", t1)

	if _, ok := ls.Acquire("C2", 5, 10); !ok {
		fmt.Println("  t=5  C2 tries: lock held")
	}
	t2, _ := ls.Acquire("C2", 12, 10)
	fmt.Printf("  t=12 lease expired; C2 acquires, token %d\\n", t2)
	fmt.Printf("  t=13 C2 writes: %v\\n", errOrOK(st.Write(t2, "C2's data")))

	// C1 wakes up believing it still holds the lock.
	fmt.Printf("  t=15 C1 wakes, writes with token %d: %v\\n", t1, errOrOK(st.Write(t1, "C1's stale data")))
	fmt.Printf("  storage = %q\\n", st.data)
}

func errOrOK(err error) string {
	if err != nil {
		return err.Error()
	}
	return "ok"
}

func main() {
	run(false)
	run(true)
}`,
    expectedOutput: `fencing=false
  t=0  C1 acquires lease (ttl 10), token 34, then pauses (GC)
  t=5  C2 tries: lock held
  t=12 lease expired; C2 acquires, token 35
  t=13 C2 writes: ok
  t=15 C1 wakes, writes with token 34: ok
  storage = "C1's stale data"
fencing=true
  t=0  C1 acquires lease (ttl 10), token 34, then pauses (GC)
  t=5  C2 tries: lock held
  t=12 lease expired; C2 acquires, token 35
  t=13 C2 writes: ok
  t=15 C1 wakes, writes with token 34: rejected: stale fencing token
  storage = "C2's data"`,
  },
  walkthrough: [
    { lines: [8, 23], text: "The lock service keeps the holder, the lease expiry on **its own** clock, and a counter. Every successful grant increments the token, so later holders always have larger tokens." },
    { lines: [25, 41], text: "The storage remembers the highest token it has accepted. With fencing on, a write carrying a smaller token is rejected; otherwise every write is accepted." },
    { lines: [43, 56], text: "C1 acquires with a 10-tick TTL and then pauses. C2 is refused at t=5 (lease still valid) but succeeds at t=12, after expiry, receiving token 35, and writes." },
    { lines: [58, 60], text: "C1 wakes at t=15. From its point of view nothing happened: it acquired the lock and is about to write. It has no way to notice the pause." },
    { lines: [70, 73], text: "Without fencing the stale write overwrites C2's data. With fencing the storage refuses token 34 because it has seen 35. The lease did its job (C2 could make progress); the token kept the data correct." },
  ],
  failureExperiment: {
    spec: { kind: 'dist', props: { experiment: 'distributed-lock' } },
    instructions: md(
      "Break mutual exclusion with a pause and a clock jump, then repair it with fencing. **Simulation.**",
      "1. Fencing **off**. Play. **Expect:** C1 and C2 take turns: acquire, write, release.\n2. Press **GC pause C1 before its next write**. **Expect:** C1 checks its lease (valid), freezes for 40 ticks, the lease expires, C2 acquires and writes, then C1 wakes and writes with its old token. The storage table shows the stale write **accepted**: corruption. Two clients show \"Holder (thinks)\" at once.\n3. Turn fencing **on** (the run replays). **Expect:** the same pause, but C1's write is **rejected**: the storage has already seen a higher token.\n4. Press **Lock service clock jumps +25**. **Expect:** the service expires leases early by its own clock, so two clients hold the lock again; fencing still protects the data.\n5. Shorten the lease TTL to 15 and raise the work time to 20. What happens to throughput and rejections, and why?",
    ),
  },
  production: md(
    "- **Decide whether the lock is for efficiency or correctness** and write it down; only the latter needs consensus and fencing.\n- **Pass the token everywhere the lock matters**: as a column in conditional updates, a header to downstream services, or object-store conditional write metadata.\n- **Stop work when the lease is lost**: in Go, cancel the work's `context.Context` when the session's `Done()` channel closes, and check `ctx.Err()` between steps.\n- **Choose TTLs from measured pause times** (GC pauses, deploys, network blips), with renewal at a fraction of the TTL (for example every third).\n- **Alert on fencing rejections**: each one is a near miss where two holders overlapped.\n- **Release by token**, and release on graceful shutdown so the next holder does not wait for expiry.",
  ),
  mistakes: [
    {
      title: 'Checking the lease right before writing and assuming that is enough',
      wrong: `if lease.Valid() {          // true at this instant
	runtime.GC()             // or any pause: GC, page fault, VM migration
	storage.Write(data)      // the lease may have expired by now
}`,
      right: `if lease.Valid() {
	storage.Write(lease.Token(), data) // storage rejects tokens older than the newest it has seen
}`,
      explanation: "No check performed by the client can cover the time between the check and the write arriving at the resource. Only the resource can make the final decision, and it needs a token to do so.",
    },
    {
      title: 'Releasing a lock without checking ownership',
      wrong: `// DEL lock:invoices  (whoever holds it)
redis.Del(ctx, "lock:invoices")`,
      right: `// delete only if the value is still my unique token (atomically, e.g. a Lua script or a transaction)
if current == myToken {
	delete(lock)
}`,
      explanation: "After a pause, the client's lease may have expired and someone else may hold the lock. An unconditional release removes the new holder's lock and lets a third client in. Compare-and-delete on the holder's token, atomically.",
    },
    {
      title: 'Using the wall clock of the client to decide expiry',
      explanation: "The lock service decides expiry on its clock. A client counting with its own wall clock can be off by skew or steps. Clients should count conservatively with a **monotonic** clock from the moment they **sent** the acquire request, stop well before the TTL, and still rely on fencing.",
    },
  ],
  bestPractices: [
    "Prefer conditional writes or a database transaction over a distributed lock when the critical section is one store.",
    "For correctness, use a linearizable lock service that returns monotonically increasing tokens.",
    "Make the protected resource reject stale tokens.",
    "Release locks only with a compare-and-delete on your own token.",
    "Cancel in-flight work when the lease is lost, and alert on fencing rejections.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: "Why can't a client guarantee mutual exclusion by checking that its lease is still valid immediately before each write?",
      options: [
        'Because checking a lease is too slow',
        'Because the client can pause or its write can be delayed after the check, past the lease expiry',
        'Because leases cannot be renewed',
        'Because the lock service may lose the lock',
      ],
      answer: 1,
      explanation: "Any delay between the check and the write reaching the resource (GC, scheduling, network) can outlast the lease. The resource, not the client, must reject stale writers.",
    },
    {
      kind: 'predict',
      prompt: "A storage accepts a write only if its token is at least the highest token seen. Writes arrive in this order. What is printed?",
      code: `package main

import "fmt"

func main() {
	maxSeen := 0
	for _, tok := range []int{34, 35, 34, 36, 35} {
		if tok < maxSeen {
			fmt.Print("x ")
			continue
		}
		maxSeen = tok
		fmt.Print("ok ")
	}
	fmt.Println()
}`,
      answer: `ok ok x ok x`,
      explanation: "34 ok, 35 ok, 34 is older than 35: rejected, 36 ok, 35 is older than 36: rejected.",
    },
    {
      kind: 'mcq',
      prompt: "A nightly job uses a Redis lock with a TTL so that only one instance sends a summary email. If the lock occasionally fails, two emails go out. Is a consensus-backed lock with fencing required?",
      options: [
        'Yes, every distributed lock needs fencing',
        'No: this is an efficiency lock; an occasional duplicate is acceptable, so a simple TTL lock is reasonable',
        'Yes, because Redis has no TTLs',
        'No, because emails cannot be duplicated',
      ],
      answer: 1,
      explanation: "Kleppmann's distinction: for efficiency, the cost of failure is wasted work, so a simple lock is fine. For correctness, you need linearizable grants and fencing.",
    },
    {
      kind: 'mcq',
      prompt: "Which value can serve as a fencing token from etcd?",
      options: [
        'The lease TTL',
        'The create revision of the lock key, which increases with every new grant',
        'The client\'s hostname',
        'The wall-clock time of acquisition',
      ],
      answer: 1,
      explanation: "etcd revisions are assigned by the replicated log in order, so a later lock holder always has a higher revision. Wall-clock times are not monotonic across machines.",
    },
  ],
  exercises: [
    {
      id: 'b4-lock-fencing',
      title: 'A lease lock with fencing tokens',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement three methods:",
        "- `(*Lock).Acquire(client string, now int) (token int, ok bool)`: grant if the lock is free or the current lease has expired (`now >= expires`). Each grant increments the token and sets `expires = now + TTL`. Re-acquiring by the current holder while the lease is valid fails like any other acquire.\n- `(*Lock).Release(client string, token int) bool`: release only if `client` is the current holder **and** `token` is the current token; otherwise return false and change nothing.\n- `(*Store).Write(token int, v string) error`: return `ErrStale` if `token` is lower than the highest token previously accepted; otherwise store `v` and remember the token.",
      ),
      starter: `package main

import (
	"errors"
	"fmt"
)

var ErrStale = errors.New("stale fencing token")

type Lock struct {
	TTL     int
	holder  string
	token   int
	expires int
}

func (l *Lock) Acquire(client string, now int) (int, bool) {
	l.token++
	l.holder = client
	return l.token, true
}

func (l *Lock) Release(client string, token int) bool {
	l.holder = ""
	return true
}

type Store struct {
	maxToken int
	Value    string
}

func (s *Store) Write(token int, v string) error {
	s.Value = v
	return nil
}

func main() {
	l := &Lock{TTL: 10}
	s := &Store{}
	t1, _ := l.Acquire("a", 0)
	t2, ok := l.Acquire("b", 11)
	fmt.Println(t1, t2, ok, s.Write(t2, "b"), s.Write(t1, "a"), s.Value)
}`,
      solution: `package main

import (
	"errors"
	"fmt"
)

var ErrStale = errors.New("stale fencing token")

type Lock struct {
	TTL     int
	holder  string
	token   int
	expires int
}

func (l *Lock) Acquire(client string, now int) (int, bool) {
	if l.holder != "" && now < l.expires {
		return 0, false
	}
	l.token++
	l.holder = client
	l.expires = now + l.TTL
	return l.token, true
}

func (l *Lock) Release(client string, token int) bool {
	if l.holder != client || l.token != token {
		return false
	}
	l.holder = ""
	return true
}

type Store struct {
	maxToken int
	Value    string
}

func (s *Store) Write(token int, v string) error {
	if token < s.maxToken {
		return ErrStale
	}
	s.maxToken = token
	s.Value = v
	return nil
}

func main() {
	l := &Lock{TTL: 10}
	s := &Store{}
	t1, _ := l.Acquire("a", 0)
	t2, ok := l.Acquire("b", 11)
	fmt.Println(t1, t2, ok, s.Write(t2, "b"), s.Write(t1, "a"), s.Value)
}`,
      hints: [
        "Acquire fails only when there is a holder and now < expires.",
        "Release must compare both the client and the token with the current ones.",
        "Write compares with the highest accepted token, then updates it.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"errors"
	"testing"
)

func TestLeaseExclusionAndExpiry(t *testing.T) {
	l := &Lock{TTL: 10}
	t1, ok := l.Acquire("a", 0)
	if !ok {
		t.Fatal("first acquire failed")
	}
	if _, ok := l.Acquire("b", 9); ok {
		t.Fatal("acquired while lease still valid")
	}
	if _, ok := l.Acquire("a", 5); ok {
		t.Fatal("holder re-acquired while lease valid; should fail like any other acquire")
	}
	t2, ok := l.Acquire("b", 10)
	if !ok || t2 <= t1 {
		t.Fatalf("after expiry: ok=%v token %d (previous %d); want a larger token", ok, t2, t1)
	}
}

func TestReleaseChecksOwnership(t *testing.T) {
	l := &Lock{TTL: 10}
	t1, _ := l.Acquire("a", 0)
	t2, _ := l.Acquire("b", 20) // a's lease expired
	if l.Release("a", t1) {
		t.Fatal("stale holder released the new holder's lock")
	}
	if _, ok := l.Acquire("c", 21); ok {
		t.Fatal("lock should still be held by b")
	}
	if l.Release("b", t1) {
		t.Fatal("release with the wrong token succeeded")
	}
	if !l.Release("b", t2) {
		t.Fatal("holder could not release its own lock")
	}
	if _, ok := l.Acquire("c", 22); !ok {
		t.Fatal("lock not free after release")
	}
}

func TestStoreFencing(t *testing.T) {
	s := &Store{}
	if err := s.Write(35, "new"); err != nil {
		t.Fatal(err)
	}
	if err := s.Write(34, "old"); !errors.Is(err, ErrStale) {
		t.Fatalf("stale write: got %v, want ErrStale", err)
	}
	if s.Value != "new" {
		t.Fatalf("value %q, stale write must not apply", s.Value)
	}
	if err := s.Write(35, "again"); err != nil {
		t.Fatalf("same token should be accepted: %v", err)
	}
	if err := s.Write(36, "newer"); err != nil || s.Value != "newer" {
		t.Fatalf("newer token: %v %q", err, s.Value)
	}
}` },
      expectedOutputDescription: "All three tests pass: lease exclusion and expiry, ownership-checked release, and storage fencing.",
    },
  ],
  realWorld: md(
    "- **Martin Kleppmann's *How to do distributed locking*** introduces the efficiency/correctness distinction and fencing tokens, and critiques Redlock ([kleppmann.com](https://martin.kleppmann.com/2016/02/08/how-to-do-distributed-locking.html)); **Salvatore Sanfilippo's reply** argues Redlock's assumptions are reasonable ([Is Redlock safe?](https://antirez.com/news/101)). Redis documents the algorithm ([Distributed locks with Redis](https://redis.io/docs/latest/develop/use/patterns/distributed-locks/)).\n- **Google's Chubby** paper describes *sequencers*, opaque tokens that lock holders pass to servers so they can check the lock is still held ([Chubby](https://research.google/pubs/the-chubby-lock-service-for-loosely-coupled-distributed-systems/)).\n- **Kubernetes** uses Lease objects in the `coordination.k8s.io` API group for leader election of control-plane components ([Leases](https://kubernetes.io/docs/concepts/architecture/leases/)).",
  ),
  goConnection: {
    lessons: ['l4-mutex', 'l4-context-cancel', 'l4-atomics', 'l6-gc-tuning', 'l7-distributed-failure'],
    note: md(
      "`sync.Mutex` (`l4-mutex`) is safe because every goroutine shares one memory and one clock; none of that holds across machines. GC pauses (`l6-gc-tuning`) are short in Go but not zero, and VM pauses can be far longer. In a Go worker, derive the work's context from the lock session and cancel it when the lease is lost (`l4-context-cancel`), and keep the token in the request so every write can carry it.",
    ),
  },
  summary: [
    "Decide whether a lock is for efficiency (duplicates tolerable) or correctness (invariants at stake).",
    "Leases stop a crashed holder from blocking forever, but a paused holder can outlive its lease.",
    "Fencing tokens increase with every grant; the resource rejects tokens older than the newest it has seen.",
    "Correctness locks need a linearizable lock service and cooperating resources; release must check ownership.",
    "Often the simplest correct design is a conditional write or a transaction, not a lock.",
  ],
  furtherReading: [
    { title: 'Kleppmann: How to do distributed locking', url: 'https://martin.kleppmann.com/2016/02/08/how-to-do-distributed-locking.html', kind: 'blog' },
    { title: 'Sanfilippo: Is Redlock safe?', url: 'https://antirez.com/news/101', kind: 'blog' },
    { title: 'Burrows: The Chubby lock service (OSDI 2006)', url: 'https://research.google/pubs/the-chubby-lock-service-for-loosely-coupled-distributed-systems/', kind: 'spec' },
    { title: 'Patterns of Distributed Systems: Lease', url: 'https://martinfowler.com/articles/patterns-of-distributed-systems/lease.html', kind: 'blog' },
    { title: 'etcd Go client: concurrency (Mutex, Session)', url: 'https://pkg.go.dev/go.etcd.io/etcd/client/v3/concurrency', kind: 'package' },
  ],
  thinking: {
    model: 'A distributed lock is a hall pass with an expiry time, and a holder can fall asleep in the corridor without knowing the pass expired. The only real protection is at the door: the resource checks a number on the pass and refuses anyone holding an older number than the last one it saw.',
    questions: [
      'Is this lock for efficiency (a duplicate run is only wasteful) or for correctness (a duplicate run corrupts data)?',
      'What happens if the holder pauses longer than its lease: GC, VM migration, a slow disk?',
      'Can the protected resource check a fencing token and reject stale writers?',
      'Is the lock service linearizable, and does expiry depend on any client\'s clock?',
      'Could a conditional write or a database transaction replace the lock entirely?',
    ],
    approach: [
      'Classify the lock: efficiency or correctness.',
      'For efficiency, a simple lease in Redis or a database row is usually fine.',
      'For correctness, get leases from a linearizable service and use the grant\'s increasing revision as a fencing token.',
      'Make the resource store the highest token it has seen and reject writes with a lower one.',
      'Release only if you still own the lock, checked atomically.',
    ],
    rulesOfThumb: [
      'Checking the lease just before writing does not help; the pause can happen between the check and the write.',
      'If the resource cannot check a token, the lock cannot guarantee correctness.',
      'Prefer `UPDATE ... WHERE version = ?` or a unique constraint to a lock when the data lives in one database.',
      'Expiry should be measured by the lock service with monotonic time, not by the client\'s wall clock.',
    ],
    misconceptions: [
      { myth: 'With a lock and a short lease, only one worker can ever act at a time.', reality: 'A paused worker can resume after its lease has gone to someone else, and both act unless the resource rejects stale tokens.' },
    ],
    models: ['clocks-lie', 'invariants-first', 'one-owner-per-resource'],
  },
}
