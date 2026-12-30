import type { Lesson } from '../../../../types/content.ts'
import { md } from './md.ts'

export const lesson: Lesson = {
  id: 'b4-cons-session-guarantees',
  moduleId: 'b4-m2-consistency',
  title: 'Session guarantees',
  minutes: 12,
  objectives: [
    'Define read-your-writes, monotonic reads, monotonic writes, writes-follow-reads and consistent prefix',
    'Recognise each violation from a user-visible symptom',
    'Implement read-your-writes and monotonic reads with a session version token',
    'Compare sticky routing, read-from-leader and version tokens',
  ],
  skills: ['distributed', 'databases'],
  glossary: ['sd-read-your-writes', 'sd-monotonic-reads', 'sd-eventual-consistency', 'sd-causal-consistency', 'sd-read-replica', 'sd-replication-lag', 'sd-sticky-session', 'sd-session'],
  intro: md(
    "Eventual consistency promises only that replicas converge once writes stop. Users notice everything in between: they save a profile and the page shows the old name; they refresh and a comment that was there a second ago disappears; they see a reply before the message it answers.",
    "**Session guarantees** (Terry et al., 1994) fix exactly these anomalies, but only for one client's **session**, not globally. That restriction is what makes them cheap: a replica that is behind only needs to notice it is behind *this* client, and either catch up, forward the read, or wait. No global coordination is required.",
  ),
  analogy: md(
    "A library with several branches that sync their catalogue overnight. You return a book at branch A and walk to branch B, which still shows it on your card (no read-your-writes). Then branch C shows a catalogue older than the one you saw at B (no monotonic reads). A fix that costs almost nothing: the receipt from A carries a date, and any branch whose catalogue is older than your receipt phones A before answering you.",
  ),
  visual: {
    spec: { kind: 'dist', props: { experiment: 'eventual-consistency', nodes: 3 } },
    caption: md(
      "One leader, asynchronous followers with configurable lag. A client writes and then reads. Switch the **read policy** between any replica, sticky follower, leader and **session version token**, and watch the read-your-writes and monotonic-reads violation counters. **Simulation**: abstract ticks, seeded randomness.",
    ),
  },
  internals: md(
    "### The guarantees (per session)",
    "- **Read-your-writes (RYW)**: a read reflects every write the session made earlier. Symptom when broken: \"I saved it and it's gone.\"\n- **Monotonic reads**: once the session has seen a version, later reads never return an older one. Symptom: a refresh makes data go back in time.\n- **Monotonic writes**: the session's writes are applied everywhere in the order it issued them. Symptom: \"set password\" then \"enable 2FA\" applied in the opposite order on some replica.\n- **Writes-follow-reads**: a write made after reading x is ordered after the write that produced x, everywhere. Symptom: a reply visible on a replica that does not yet have the post it answers.\n- **Consistent prefix** (from Terry's later *baseball* paper and DDIA): a reader sees writes in an order that some prefix of the global history could produce, never effects without their causes. All four session guarantees together give **causal consistency** for a session's own operations.",
    "### Implementing them",
    "The common tool is a **session token**: the highest version (log position, LSN, HLC timestamp) the session has written or read. The client sends it with every read; a replica that has applied at least that version may answer, otherwise it waits, forwards to the leader, or the client tries another replica. After each response the client raises its token to the version it saw.",
    "- Token = max version **written** by the session → read-your-writes.\n- Token = max version **read or written** → also monotonic reads.\n- Writes go through a single leader with a per-session sequence number → monotonic writes.",
    "Other techniques: **read from the leader** for anything the user may have just edited (or for a short window after a write); **sticky routing**, where a session always reads the same replica (monotonic reads as long as that replica is up, but not RYW if writes go to the leader and the replica lags).",
    "### Scope and cost",
    "A session is whatever carries the token: a browser cookie, a mobile app's local state, a request header between services. Two devices of the same user are two sessions unless they share the token. The cost is occasional extra latency (waiting or forwarding) only for sessions that are ahead of the replica they hit; everyone else reads locally.",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Read-your-writes with an LSN token over PostgreSQL replicas',
        design: {
          nodes: [
            { id: 'client', kind: 'client', label: 'Browser (token in cookie)', x: 80, y: 300 },
            { id: 'api', kind: 'go-service', label: 'API (Go)', x: 320, y: 300, replicas: 3 },
            { id: 'primary', kind: 'postgres', label: 'Primary', x: 620, y: 160, config: { after_write: 'SELECT pg_current_wal_lsn()' } },
            { id: 'replica', kind: 'postgres', label: 'Read replicas', x: 620, y: 440, replicas: 2, config: { check: 'pg_last_wal_replay_lsn() >= token' } },
          ],
          edges: [
            { id: 'e1', from: 'client', to: 'api', protocol: 'https' },
            { id: 'e2', from: 'api', to: 'primary', protocol: 'sql' },
            { id: 'e3', from: 'api', to: 'replica', protocol: 'sql' },
            { id: 'e4', from: 'primary', to: 'replica', protocol: 'tcp', async: true, label: 'WAL streaming' },
          ],
          flows: [
            {
              id: 'f1', name: 'Write, then read your write',
              steps: [
                { edge: 'e1', note: 'PUT /profile' },
                { edge: 'e2', note: 'Write on the primary, then read the current WAL position (LSN).' },
                { edge: 'e2', reverse: true },
                { edge: 'e1', reverse: true, note: 'Response sets the session token = that LSN.' },
                { edge: 'e4', note: 'Replication is asynchronous; the replica may be behind.' },
                { edge: 'e1', note: 'GET /profile with the token.' },
                { edge: 'e3', note: 'The replica has replayed past the token: answer locally. If not, the API reads from the primary instead.' },
                { edge: 'e3', reverse: true },
                { edge: 'e1', reverse: true },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "The token is just a number the client carries. Most reads still go to replicas; only a session that is ahead of a lagging replica pays the trip to the primary.",
    ),
  },
  tradeoffs: md(
    "- **Read from the leader always**: simplest and strongest, but the leader carries all read load and replicas only serve failover.\n- **Leader for a window after a write** (e.g. the next N seconds): easy, but the window is a guess; replication lag beyond it still violates RYW.\n- **Sticky routing to one replica**: monotonic reads for free while that replica lives; failover to another replica can go back in time; does not give RYW unless writes and reads hit the same node.\n- **Version tokens**: precise and cheap, but the client must carry state, every replica must expose its applied position, and cross-device sessions need a shared token (for example stored server-side per user).\n- **Global strong consistency instead**: gives every guarantee to every reader, at the latency and availability cost discussed in `b4-dist-cap-consistency`. Session guarantees are often the 90% solution.",
  ),
  example: {
    runnable: true,
    code: `package main

import "fmt"

type Replica struct {
	name    string
	version int // highest write applied
	value   string
}

// Session carries the highest version this client has written or read.
type Session struct{ token int }

type Store struct {
	leader    *Replica
	followers []*Replica
	log       []string // log[v-1] is the value written at version v
}

func (s *Store) Write(sess *Session, v string) {
	s.log = append(s.log, v)
	s.leader.version, s.leader.value = len(s.log), v
	sess.token = max(sess.token, s.leader.version)
}

// Replicate lets follower f catch up to version upTo (asynchronous lag).
func (s *Store) Replicate(f *Replica, upTo int) {
	f.version, f.value = upTo, s.log[upTo-1]
}

// Read asks replica r; with useToken, a replica behind the session forwards to the leader.
func (s *Store) Read(sess *Session, r *Replica, useToken bool) string {
	src := r
	if useToken && r.version < sess.token {
		src = s.leader
	}
	sess.token = max(sess.token, src.version)
	return fmt.Sprintf("%s (v%d from %s)", src.value, src.version, src.name)
}

func scenario(useToken bool) {
	l := &Replica{name: "leader"}
	f1, f2 := &Replica{name: "f1"}, &Replica{name: "f2"}
	s := &Store{leader: l, followers: []*Replica{f1, f2}}
	other, me := &Session{}, &Session{}

	s.Write(other, "Ann")
	s.Replicate(f1, 1)
	s.Replicate(f2, 1)
	s.Write(me, "Anne") // I fix the typo
	s.Replicate(f1, 2)  // f1 catches up, f2 lags

	fmt.Printf("token=%v\\n", useToken)
	fmt.Println("  read f2:", s.Read(me, f2, useToken))
	fmt.Println("  read f1:", s.Read(me, f1, useToken))
	fmt.Println("  read f2:", s.Read(me, f2, useToken))
}

func main() {
	scenario(false)
	scenario(true)
}`,
    expectedOutput: `token=false
  read f2: Ann (v1 from f2)
  read f1: Anne (v2 from f1)
  read f2: Ann (v1 from f2)
token=true
  read f2: Anne (v2 from leader)
  read f1: Anne (v2 from f1)
  read f2: Anne (v2 from leader)`,
  },
  walkthrough: [
    { lines: [5, 12], text: "Each replica knows the highest version it has applied. A `Session` is just one number: the highest version this client has written or read." },
    { lines: [20, 24], text: "Writes go to the leader, which assigns the next version. The writer's token jumps to that version." },
    { lines: [26, 29], text: "Replication is asynchronous and driven explicitly here, so the lag is deterministic." },
    { lines: [31, 39], text: "The core rule: a replica that is behind the session's token must not answer; the read is forwarded to the leader. Whatever answers, the token rises to the version seen, which also gives monotonic reads." },
    { lines: [41, 51], text: "Another user wrote \"Ann\" (v1), fully replicated. I correct it to \"Anne\" (v2); f1 catches up, f2 does not." },
    { lines: [53, 56], text: "Three reads in a row, from f2, f1, f2 (as a load balancer might send them)." },
    { lines: [59, 62], text: "Without the token the first read violates **read-your-writes** (I see my typo again), and the third violates **monotonic reads** (v2, then v1). With the token, the lagging f2 forwards to the leader and both anomalies disappear while f1 still serves locally." },
  ],
  failureExperiment: {
    spec: { kind: 'dist', props: { experiment: 'eventual-consistency', nodes: 3 } },
    instructions: md(
      "Break, then restore, each session guarantee. **Simulation.**",
      "1. Read policy **any replica**, replication lag 10. Play. **Expect:** red stale rows and a growing read-your-writes counter: the client reads a follower that has not yet received its write.\n2. Raise lag to 25. **Expect:** more violations. Lag is the window in which RYW can fail.\n3. Switch to **sticky follower**. **Expect:** the monotonic-reads counter stops growing (one replica never goes backwards), but RYW violations continue. Why does stickiness not help RYW here?\n4. Switch to **session version token**. **Expect:** both counters stop growing; lagging followers forward the read to the leader. Compare with **read from leader**: same correctness, but the leader serves every read.\n5. Pause the client workload. **Expect:** followers catch up and the banner says converged: that is all plain eventual consistency promises.",
    ),
  },
  production: md(
    "- **Decide which screens need RYW**: \"my profile\", \"my cart\", \"my last post\" almost always; global feeds and analytics rarely.\n- **Expose replica position**: PostgreSQL's `pg_last_wal_replay_lsn()` on a standby and `pg_current_wal_lsn()` on the primary let an API implement tokens directly ([PostgreSQL recovery information functions](https://www.postgresql.org/docs/current/functions-admin.html#FUNCTIONS-RECOVERY-INFO-TABLE)).\n- **Bound the fallback**: if many sessions are ahead of lagging replicas, forwarding sends load to the leader. Alert on replication lag and on the forward rate.\n- **Carry tokens between services**: if service A writes and then calls service B, which reads the same data from a replica, pass the token in the request (a header) or B will see the past.\n- **Watch failover**: a token is only meaningful within one replication history; after promoting a new primary, tokens from the old timeline may need resetting.",
  ),
  mistakes: [
    {
      title: 'Using sticky sessions and calling it read-your-writes',
      explanation: "Sticky routing pins a session's **reads** to one replica, which gives monotonic reads. But writes go to the leader, and the sticky replica may still be behind them. RYW needs the read path to know about the session's writes: a token, or reading from where the write happened.",
    },
    {
      title: 'Updating the token only on writes',
      wrong: `func (s *Store) Read(sess *Session, r *Replica) string {
	if r.version < sess.token {
		r = s.leader
	}
	return r.value // token not raised to what we just saw
}`,
      right: `func (s *Store) Read(sess *Session, r *Replica) string {
	if r.version < sess.token {
		r = s.leader
	}
	sess.token = max(sess.token, r.version) // also monotonic reads
	return r.value
}`,
      explanation: "If the token only tracks writes, a session can read v9 from an up-to-date replica and then v5 from a lagging one: read-your-writes holds, monotonic reads does not. Raise the token on every response.",
    },
    {
      title: 'Treating a session guarantee as a global one',
      explanation: "RYW means *I* see *my* writes. Another user may still see the old value for a while. If two users must agree (a shared document, an auction), you need a stronger model for that data, not a session guarantee.",
    },
  ],
  bestPractices: [
    "Give users read-your-writes on anything they just edited.",
    "Implement session guarantees with a version token rather than timing heuristics.",
    "Raise the token on every read and write to also get monotonic reads.",
    "Propagate the token across service calls that read what an earlier call wrote.",
    "Monitor replication lag and the rate of reads forwarded to the leader.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: "A user refreshes a comment thread twice. The first refresh shows 12 comments, the second shows 10. Which guarantee was violated?",
      options: ['Read-your-writes', 'Monotonic reads', 'Monotonic writes', 'Linearizability only'],
      answer: 1,
      explanation: "The session saw a newer state and then an older one: time went backwards. Usually caused by two reads hitting replicas with different lag.",
    },
    {
      kind: 'mcq',
      prompt: "Reads are pinned to one follower per session (sticky routing); writes go to the leader. Which guarantee does this give on its own?",
      options: ['Read-your-writes', 'Monotonic reads (while that follower is up)', 'Linearizability', 'Monotonic writes'],
      answer: 1,
      explanation: "One replica applies writes in order and never goes backwards, so reads from it are monotonic. It can still be behind the leader where the session wrote, so RYW is not guaranteed.",
    },
    {
      kind: 'predict',
      prompt: "Session token rule: a replica may answer only if its version ≥ the token, else the read goes to the leader (version 7). The token is raised to the version seen. What is printed?",
      code: `package main

import "fmt"

func main() {
	token := 5
	leader := 7
	for _, replica := range []int{6, 4, 7} {
		v := replica
		if v < token {
			v = leader
		}
		token = max(token, v)
		fmt.Print(v, " ")
	}
	fmt.Println()
}`,
      answer: `6 7 7`,
      explanation: "6 ≥ 5, answer locally, token becomes 6. Replica at 4 is behind, forward to the leader (7), token 7. Replica at 7 ≥ 7 answers.",
    },
    {
      kind: 'mcq',
      prompt: "Which store offers session guarantees as an explicit, named consistency option?",
      options: [
        'Azure Cosmos DB ("Session" consistency level)',
        'A single-node SQLite database',
        'DNS',
        'An HTTP CDN cache',
      ],
      answer: 0,
      explanation: "Cosmos DB offers five consistency levels, one of which is Session: read-your-writes, monotonic reads and writes within a session token. MongoDB's causally consistent sessions provide similar guarantees.",
    },
  ],
  exercises: [
    {
      id: 'b4-session-token-router',
      title: 'Route reads with a session token',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement `(*Session).Read(replicas []Replica, leader Replica) Replica`. It returns the replica that should serve the read:",
        "- the **first** replica in `replicas` whose `Applied` ≥ the session's `Token`;\n- if none qualifies, the `leader`.",
        "Then raise `Token` to the chosen replica's `Applied`. Also implement `(*Session).Wrote(version int)`, which raises the token after a write. Together they must give read-your-writes and monotonic reads.",
      ),
      starter: `package main

import "fmt"

type Replica struct {
	Name    string
	Applied int // highest version applied
}

type Session struct{ Token int }

// Wrote records that this session's write was assigned version v.
func (s *Session) Wrote(v int) {}

// Read picks the first replica that has caught up with the session, or the
// leader, and updates the token to the version that will be read.
func (s *Session) Read(replicas []Replica, leader Replica) Replica {
	return replicas[0]
}

func main() {
	s := &Session{}
	s.Wrote(8)
	r := s.Read([]Replica{{"r1", 5}, {"r2", 9}}, Replica{"leader", 10})
	fmt.Println(r.Name, s.Token)
}`,
      solution: `package main

import "fmt"

type Replica struct {
	Name    string
	Applied int // highest version applied
}

type Session struct{ Token int }

// Wrote records that this session's write was assigned version v.
func (s *Session) Wrote(v int) { s.Token = max(s.Token, v) }

// Read picks the first replica that has caught up with the session, or the
// leader, and updates the token to the version that will be read.
func (s *Session) Read(replicas []Replica, leader Replica) Replica {
	chosen := leader
	for _, r := range replicas {
		if r.Applied >= s.Token {
			chosen = r
			break
		}
	}
	s.Token = max(s.Token, chosen.Applied)
	return chosen
}

func main() {
	s := &Session{}
	s.Wrote(8)
	r := s.Read([]Replica{{"r1", 5}, {"r2", 9}}, Replica{"leader", 10})
	fmt.Println(r.Name, s.Token)
}`,
      hints: [
        "Wrote should never lower the token: use max.",
        "Default to the leader, then scan the replicas in order and stop at the first one that is caught up.",
        "Raise the token to the chosen replica's Applied before returning.",
      ],
      check: { type: 'test', testCode: `package main

import "testing"

func TestReadYourWrites(t *testing.T) {
	s := &Session{}
	s.Wrote(8)
	r := s.Read([]Replica{{"r1", 5}, {"r2", 9}}, Replica{"leader", 10})
	if r.Name != "r2" {
		t.Fatalf("got %s, want r2 (first replica with Applied >= 8)", r.Name)
	}
	if s.Token != 9 {
		t.Fatalf("token %d, want 9", s.Token)
	}
}

func TestFallbackToLeader(t *testing.T) {
	s := &Session{}
	s.Wrote(12)
	if r := s.Read([]Replica{{"r1", 5}, {"r2", 11}}, Replica{"leader", 12}); r.Name != "leader" {
		t.Fatalf("got %s, want leader", r.Name)
	}
}

func TestMonotonicReads(t *testing.T) {
	s := &Session{}
	s.Read([]Replica{{"r1", 7}}, Replica{"leader", 7})
	r := s.Read([]Replica{{"r2", 3}, {"r1", 7}}, Replica{"leader", 7})
	if r.Name != "r1" {
		t.Fatalf("after reading v7, got %s; reading r2 at v3 would go back in time", r.Name)
	}
}

func TestWroteNeverLowers(t *testing.T) {
	s := &Session{Token: 10}
	s.Wrote(4)
	if s.Token != 10 {
		t.Fatalf("token lowered to %d", s.Token)
	}
}

func TestFreshSessionReadsFirst(t *testing.T) {
	s := &Session{}
	if r := s.Read([]Replica{{"r1", 0}, {"r2", 3}}, Replica{"leader", 3}); r.Name != "r1" {
		t.Fatalf("fresh session got %s, want r1", r.Name)
	}
}` },
      expectedOutputDescription: "All five tests pass: read-your-writes, leader fallback, monotonic reads and token handling.",
    },
  ],
  realWorld: md(
    "- **Azure Cosmos DB** offers *Session* as one of five consistency levels: within a session token it guarantees read-your-writes, monotonic reads, monotonic writes and writes-follow-reads ([Consistency levels in Azure Cosmos DB](https://learn.microsoft.com/en-us/azure/cosmos-db/consistency-levels)).\n- **MongoDB** causally consistent client sessions provide the same four guarantees using cluster time tokens passed between operations ([Read isolation, consistency and recency](https://www.mongodb.com/docs/manual/core/read-isolation-consistency-recency/)).\n- **Doug Terry's baseball paper** illustrates six consistency guarantees (strong, eventual, consistent prefix, bounded staleness, monotonic reads, read-my-writes) with the participants of a baseball game ([Replicated Data Consistency Explained Through Baseball](https://www.microsoft.com/en-us/research/publication/replicated-data-consistency-explained-through-baseball/)).",
  ),
  goConnection: {
    lessons: ['l3-middleware-pattern', 'l3-context-http', 'l5-sessions', 'l5-database-sql-basics'],
    note: md(
      "In a Go API a session token fits naturally in middleware (`l3-middleware-pattern`): read it from a cookie or header, put it in the request `context.Context` (`l3-context-http`), and let the repository layer choose a replica or the primary `*sql.DB` based on it (`l5-database-sql-basics`). Write handlers set the new token in the response. `l5-sessions` covers where to keep per-user session state.",
    ),
  },
  summary: [
    "Session guarantees constrain what one client sees, which makes them cheap compared with global strong consistency.",
    "Read-your-writes: see your own writes. Monotonic reads: never go back in time. Plus monotonic writes and writes-follow-reads.",
    "A version token (highest version written or read) implements RYW and monotonic reads; lagging replicas forward or wait.",
    "Sticky routing gives monotonic reads but not read-your-writes when writes go elsewhere.",
    "Tokens must travel with the session, across devices and services, to keep their guarantee.",
  ],
  furtherReading: [
    { title: 'Terry et al.: Session Guarantees for Weakly Consistent Replicated Data (1994)', url: 'https://doi.org/10.1109/PDIS.1994.331722', kind: 'spec' },
    { title: 'Terry: Replicated Data Consistency Explained Through Baseball', url: 'https://www.microsoft.com/en-us/research/publication/replicated-data-consistency-explained-through-baseball/', kind: 'spec' },
    { title: 'Jepsen: Consistency models', url: 'https://jepsen.io/consistency', kind: 'official' },
    { title: 'Azure Cosmos DB consistency levels', url: 'https://learn.microsoft.com/en-us/azure/cosmos-db/consistency-levels', kind: 'official' },
    { title: 'PostgreSQL: recovery information functions', url: 'https://www.postgresql.org/docs/current/functions-admin.html#FUNCTIONS-RECOVERY-INFO-TABLE', kind: 'official' },
  ],
  thinking: {
    model: 'You do not need the whole world to agree; you need each user to see a story that makes sense from where they stand. A session guarantee is a bookmark the client carries: "I have seen up to here", and no server may show it a page before the bookmark.',
    questions: [
      'What did the user just do, and what would look broken to them on the next screen?',
      'Can the next read land on a different replica, device or service than the last one?',
      'What is the highest version this session has written or read, and does every request carry it?',
      'When a replica is behind the token, does it wait, forward to another node, or fail?',
      'Does the guarantee need to cover other users too, or only this one session?',
    ],
    approach: [
      'Turn each user complaint into a named guarantee: "my comment vanished" is read-your-writes, "the count went down" is monotonic reads.',
      'Pick the mechanism: read from the leader, sticky routing, or a version token carried by the client.',
      'Update the token on every read and write response, not only on writes.',
      'Make lagging replicas wait briefly or forward when they are behind the token, with a timeout.',
      'Pass the token across services and devices if the session spans them, for example in a cookie or header.',
    ],
    rulesOfThumb: [
      'Session guarantees are cheap; reach for them before global strong consistency.',
      'Sticky routing gives monotonic reads but not read-your-writes when writes go to a different node.',
      'If a guarantee must hold for other users ("my friend sees my post"), it is not a session guarantee any more.',
    ],
    misconceptions: [
      { myth: 'Pinning a user to one replica gives read-your-writes.', reality: 'Writes go to the leader; the pinned replica may still be behind them, so the user can miss their own change.' },
    ],
    models: ['follow-one-request', 'where-is-the-state'],
  },
}
