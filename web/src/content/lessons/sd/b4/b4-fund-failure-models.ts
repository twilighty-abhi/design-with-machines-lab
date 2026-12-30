import type { Lesson } from '../../../../types/content.ts'
import { fence, md } from './md.ts'

export const lesson: Lesson = {
  id: 'b4-fund-failure-models',
  moduleId: 'b4-m1-fundamentals',
  title: 'Failure models and partial failure',
  minutes: 16,
  objectives: [
    'Distinguish crash-stop, crash-recovery, omission, timing and Byzantine failures',
    'Describe the synchronous, asynchronous and partially synchronous system models and why real systems assume the last',
    'Explain why a timeout cannot distinguish a lost request, a crashed server, a slow server and a lost response',
    'Make a retried operation safe with client-generated request ids',
  ],
  skills: ['distributed', 'reliability'],
  glossary: ['sd-partial-failure', 'sd-byzantine-fault', 'sd-network-partition', 'sd-timeout', 'sd-retry', 'sd-idempotency', 'sd-idempotency-key', 'sd-heartbeat'],
  intro: md(
    "Every algorithm in this level comes with a sentence like \"tolerates f crash failures\" or \"assumes partial synchrony\". Those sentences are the **failure model**: the precise list of things that are allowed to go wrong. An algorithm is only correct relative to its model; if reality does something the model excludes, all bets are off.",
    "The uncomfortable core of this lesson is that, from the caller's side, most failures look identical. You send a request and nothing comes back before your deadline. The request may have been lost, the server may have crashed before or **after** doing the work, it may still be working, or the reply may have been lost. A **timeout tells you only that you do not know**. Everything else, from retries to leader election, is built on handling that uncertainty safely.",
  ),
  analogy: md(
    "You post a cheque to a supplier and hear nothing for two weeks. Did the letter get lost? Did they cash it and forget to write back? Is their accounts team on holiday? Sending a second cheque fixes the first case and double-pays in the second. Writing \"invoice #4471\" on both cheques lets the supplier recognise the duplicate: that invoice number is a request id.",
  ),
  visual: {
    spec: { kind: 'dist', props: { experiment: 'idempotency' } },
    caption: md(
      "A client charges a card; the first **response** is lost. The client cannot tell this from a lost **request**, so it retries. Without an idempotency key the ledger shows two charges. Turn the key on and the retry returns the stored result. **Simulation** with configurable loss and timeouts.",
    ),
  },
  internals: md(
    "### Process failure models (weakest assumption last)",
    "- **Crash-stop (fail-stop)**: a process works correctly until it halts, and never comes back. Simple to reason about; unrealistic for servers that reboot.\n- **Crash-recovery**: a process may crash and later restart, losing its memory but keeping what it wrote to **stable storage**. This is the model Raft and most databases assume: what must survive a crash (Raft's `currentTerm`, `votedFor`, log) must be fsynced before the process acts on it.\n- **Omission**: a process or link fails to send or receive some messages while otherwise working (full buffers, dropped packets, a firewall rule).\n- **Timing (performance)**: a process or message is correct but late, beyond an assumed bound: GC pauses, VM migration, a saturated disk, a congested link.\n- **Byzantine (arbitrary)**: a process may do anything, including lie, send conflicting messages to different peers, or corrupt data. Tolerating f Byzantine nodes needs at least 3f + 1 nodes (Lamport, Shostak and Pease). Most datacenter systems assume nodes are not malicious and use checksums and authentication for the corruption cases instead.",
    "### Timing models",
    "- **Synchronous**: known upper bounds on message delay and processing time. Timeouts are perfect failure detectors. Real networks do not give you this.\n- **Asynchronous**: no bounds at all. Fischer, Lynch and Paterson (FLP, 1985) proved that no deterministic algorithm can guarantee consensus in this model if even one process may crash.\n- **Partially synchronous** (Dwork, Lynch and Stockmeyer, 1988): the system behaves asynchronously for unknown periods but eventually bounds hold. Practical protocols such as Raft and Paxos are designed for this: they are **always safe** and make **progress when the network behaves**.",
    "### What a timeout means",
    fence(`client --request--> X                       lost request:   not executed
client --request--> server (crashes)        crash before:   not executed
client --request--> server, executes, crash crash after:    EXECUTED
client --request--> server (GC pause 5 s)   slow:           maybe later
client --request--> server --response--> X  lost response:  EXECUTED
             ...all five look the same to the client: no reply by the deadline`, 'text'),
    "So a timeout produces a third result besides success and failure: **unknown**. Code that treats a timeout as \"failed, safe to retry\" will duplicate effects; code that treats it as \"succeeded\" will lose them. The robust pattern is: give every logical operation a unique **request id** chosen by the client, reuse it on every retry, and have the server store `id → result` atomically with the effect so a repeat returns the original result.",
    "### Failure detectors",
    "Because delay is unbounded, any timeout-based detector can be wrong in both directions: it can suspect a live but slow node, and it can take a while to suspect a dead one. Chandra and Toueg formalised **unreliable failure detectors** by their completeness (eventually suspect every crashed node) and accuracy (how often they wrongly suspect a live one). Lesson `b4-coord-failure-detection` builds them; for now, treat \"node X is down\" as \"node X is **suspected**\".",
  ),
  deepDive: md(
    "### Gray failure",
    "Real failures are often partial *within* a node: a disk that serves reads but times out on writes, a NIC that drops 5% of packets, a process whose health-check endpoint answers while its request path deadlocks. Microsoft researchers called this **gray failure** (Huang et al., HotOS 2017): the failure detector and the clients disagree about whether the node is healthy. Health checks that exercise the real request path, and client-side outlier detection, catch more of it than a ping does.",
    "### Correlated failure",
    "Models usually say \"up to f nodes fail\". Real incidents are correlated: a bad configuration pushed everywhere, a certificate expiring on every node at once, a leap second, a dependency all replicas share. Staged rollouts and diverse failure domains turn correlated failures back into the independent kind the algorithms were proven against.",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Where a payment request can fail',
        design: {
          nodes: [
            { id: 'client', kind: 'client', label: 'Mobile app', x: 80, y: 300 },
            { id: 'gw', kind: 'api-gateway', label: 'API gateway', x: 280, y: 300 },
            { id: 'pay', kind: 'go-service', label: 'Payments (Go)', x: 500, y: 300, replicas: 3, config: { timeout: '2s', idempotency: 'Idempotency-Key header' } },
            { id: 'db', kind: 'postgres', label: 'Ledger + keys', x: 740, y: 200, config: { note: 'key row and charge in one transaction' } },
            { id: 'psp', kind: 'external-api', label: 'Card processor', x: 740, y: 420 },
          ],
          edges: [
            { id: 'e1', from: 'client', to: 'gw', protocol: 'https' },
            { id: 'e2', from: 'gw', to: 'pay', protocol: 'grpc' },
            { id: 'e3', from: 'pay', to: 'db', protocol: 'sql' },
            { id: 'e4', from: 'pay', to: 'psp', protocol: 'https', label: 'processor idempotency key' },
          ],
          flows: [
            {
              id: 'f1', name: 'Charge with a lost response',
              steps: [
                { edge: 'e1', note: 'The app sends POST /charges with Idempotency-Key: k-81.' },
                { edge: 'e2' },
                { edge: 'e3', note: 'Payments checks k-81: unseen, so it records "in progress".' },
                { edge: 'e4', note: 'It forwards its own idempotency key to the processor, so its retries are safe too.' },
                { edge: 'e4', reverse: true },
                { edge: 'e3', note: 'Charge and key result committed in one transaction.' },
                { edge: 'e2', reverse: true },
                { edge: 'e1', reverse: true, note: 'This response is lost (phone goes into a tunnel). The app retries with the same key and gets the stored result, not a second charge.' },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "Every arrow is a place where a request or a response can be lost, and every box can crash between receiving and replying. The request id travels end to end, so each hop can deduplicate retries from the hop before it.",
    ),
  },
  tradeoffs: md(
    "- **Assume crash-recovery, not crash-stop**, for anything with a disk. It costs fsyncs on the critical path, and it is what lets a rebooted node rejoin without breaking invariants.\n- **Byzantine tolerance** costs 3f + 1 replicas and several message rounds; it is used where participants do not trust each other (blockchains, some aerospace systems). Inside one organisation, checksums, authentication and careful deployment are far cheaper.\n- **Short timeouts** detect failures quickly but misfire on slow nodes, triggering needless retries and failovers. **Long timeouts** avoid false alarms but leave users waiting. Choose from measured latency percentiles, and make the action on timeout safe.\n- **Retrying** is the only way to make progress after an unknown outcome, but it requires idempotent operations and bounded retry budgets, or it multiplies load during an outage.",
  ),
  example: {
    runnable: true,
    code: `package main

import "fmt"

// Fault says what goes wrong with one attempt.
type Fault int

const (
	None         Fault = iota
	LostRequest        // dropped before reaching the server
	CrashBefore        // server crashes before doing the work
	CrashAfter         // server does the work, crashes before replying
	LostResponse       // server does the work, the reply is dropped
)

var names = []string{"ok", "lost request", "crash before", "crash after", "lost response"}

type Server struct {
	balance int
	seen    map[string]int // request id -> balance returned (nil = no dedup)
}

// Charge applies one attempt. ok=false means the client saw a timeout.
func (s *Server) Charge(id string, amount int, f Fault) (int, bool) {
	if f == LostRequest || f == CrashBefore {
		return 0, false
	}
	if s.seen != nil {
		if r, dup := s.seen[id]; dup {
			return r, f == None // already done: return the stored result
		}
	}
	s.balance -= amount // the side effect
	if s.seen != nil {
		s.seen[id] = s.balance // stored atomically with the effect
	}
	return s.balance, f == None
}

// pay retries until it gets a reply, reusing the same request id.
func pay(s *Server, faults []Fault) {
	for attempt, f := range faults {
		bal, ok := s.Charge("req-42", 30, f)
		if ok {
			fmt.Printf("  attempt %d: ok, balance %d\\n", attempt+1, bal)
			return
		}
		fmt.Printf("  attempt %d: timeout (%s) -> retry\\n", attempt+1, names[f])
	}
}

func main() {
	for _, dedup := range []bool{false, true} {
		for _, first := range []Fault{LostRequest, CrashAfter, LostResponse} {
			s := &Server{balance: 100}
			if dedup {
				s.seen = map[string]int{}
			}
			fmt.Printf("dedup=%v, first attempt: %s\\n", dedup, names[first])
			pay(s, []Fault{first, None})
			fmt.Printf("  final balance %d\\n", s.balance)
		}
	}
}`,
    expectedOutput: `dedup=false, first attempt: lost request
  attempt 1: timeout (lost request) -> retry
  attempt 2: ok, balance 70
  final balance 70
dedup=false, first attempt: crash after
  attempt 1: timeout (crash after) -> retry
  attempt 2: ok, balance 40
  final balance 40
dedup=false, first attempt: lost response
  attempt 1: timeout (lost response) -> retry
  attempt 2: ok, balance 40
  final balance 40
dedup=true, first attempt: lost request
  attempt 1: timeout (lost request) -> retry
  attempt 2: ok, balance 70
  final balance 70
dedup=true, first attempt: crash after
  attempt 1: timeout (crash after) -> retry
  attempt 2: ok, balance 70
  final balance 70
dedup=true, first attempt: lost response
  attempt 1: timeout (lost response) -> retry
  attempt 2: ok, balance 70
  final balance 70`,
  },
  walkthrough: [
    { lines: [5, 16], text: "Five outcomes for one attempt. Only `None` produces a reply; the other four all look like a timeout to the client." },
    { lines: [18, 21], text: "The server holds a balance and, optionally, a table of request ids it has already processed with the result it returned." },
    { lines: [23, 27], text: "A lost request or a crash before processing has no effect: the server never did the work." },
    { lines: [28, 32], text: "With deduplication, a request id seen before returns the stored result instead of running the effect again." },
    { lines: [33, 37], text: "The effect, then the record of it. In a real server these two writes must be **one transaction**; here a crash between them is not modelled, so `CrashAfter` means both happened." },
    { lines: [40, 50], text: "The client cannot see the fault; it only sees `ok == false`. It retries with the **same** id, which is the whole trick: the id names the logical operation, not the attempt." },
    { lines: [52, 64], text: "Three first-attempt faults, with and without dedup. Without it, \"crash after\" and \"lost response\" charge twice (balance 40). With it, every case ends at 70." },
  ],
  failureExperiment: {
    spec: { kind: 'dist', props: { experiment: 'idempotency' } },
    instructions: md(
      "Watch a timeout hide what really happened. **Simulation**: abstract ticks, seeded randomness.",
      "1. Keep **Idempotency key OFF** and play. **Expect:** the first response is lost, the client times out and retries, and the ledger shows a **duplicate** charge.\n2. Turn the key **ON** (the same run replays). **Expect:** the retry gets the stored result; one charge.\n3. Press **Make the next charge slow** so processing takes longer than the client timeout. **Expect without key:** a second charge while the first is still running. **With key:** a 409 \"in progress\" answer, then the stored result. Why must the server record the key *before* finishing the work?\n4. Add 20% message loss and let it run for a while. Compare the duplicate count with the key off and on.",
    ),
  },
  production: md(
    "- **Classify every remote call's errors** into: definitely failed (e.g. connection refused before sending, a 4xx validation error), definitely succeeded, and **unknown** (timeout, connection reset after sending, 5xx from a proxy). Only the first may be retried blindly; unknown needs an idempotent operation or a status query.\n- **Propagate request ids** across hops (a header such as `Idempotency-Key`, or a field in the gRPC message) and log them, so an incident can be traced to one logical operation.\n- **Persist state before acting on it** in crash-recovery code: write the vote, the offset, the key record, then send the message that depends on it.\n- **Health checks should exercise the real path** (a cheap query through the same pool), not just return 200, to catch gray failures.\n- **Do not page on single timeouts.** Alert on error-rate and latency SLOs; individual timeouts are normal.",
  ),
  mistakes: [
    {
      title: 'Retrying a non-idempotent call after a timeout',
      wrong: `for i := 0; i < 3; i++ {
	err := payments.Charge(ctx, card, 30) // new charge every attempt
	if err == nil {
		break
	}
}`,
      right: `key := uuid.NewString() // once per logical operation, before the loop
for i := 0; i < 3; i++ {
	err := payments.Charge(ctx, card, 30, key) // same key on every retry
	if err == nil || !retryable(err) {
		break
	}
}`,
      explanation: "If the first attempt succeeded and only the response was lost, each retry charges again. Generate the key once per logical operation, outside the loop, and have the server deduplicate. (The `uuid` package here is `github.com/google/uuid`; any unique id works.)",
    },
    {
      title: 'Treating "no heartbeat" as "dead"',
      explanation: "A missing heartbeat means the node is **suspected**: it could be paused, partitioned or slow. Acting as if it is dead (promoting a new leader, reassigning its work) is fine only if the old node is prevented from continuing as if nothing happened. That is what terms, epochs, leases and fencing tokens are for (`b4-coord-distributed-locks`).",
    },
    {
      title: 'Recording the request id in a separate step from the effect',
      wrong: `db.Exec("UPDATE accounts SET balance = balance - $1 WHERE id = $2", amt, acct)
// crash here: charged, but the key is not recorded, so the retry charges again
db.Exec("INSERT INTO processed(id, result) VALUES ($1, $2)", reqID, result)`,
      right: `tx, _ := db.BeginTx(ctx, nil)
tx.Exec("INSERT INTO processed(id, result) VALUES ($1, $2)", reqID, result) // unique id
tx.Exec("UPDATE accounts SET balance = balance - $1 WHERE id = $2", amt, acct)
tx.Commit() // both or neither`,
      explanation: "Deduplication only works if the record of the request and its effect commit atomically. A unique constraint on the id column also makes two concurrent attempts collide instead of both running (error handling omitted for brevity).",
    },
  ],
  bestPractices: [
    "State the failure model your design assumes (crash-recovery, no Byzantine nodes, partial synchrony) in its design doc.",
    "Treat every timeout as \"unknown outcome\", never as \"failed\".",
    "Give each logical operation a client-generated id and reuse it on every retry.",
    "Store the id and the effect in one transaction.",
    "Persist protocol state (votes, offsets, ids) before acting on it.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: "A client's request times out. Which conclusion is justified?",
      options: [
        'The server did not process the request',
        'The server crashed',
        'The outcome is unknown: the request may or may not have taken effect',
        'The network is partitioned',
      ],
      answer: 2,
      explanation: "Lost request, crash before or after processing, a slow server and a lost response all look the same from the client. A timeout only says the reply did not arrive in time.",
    },
    {
      kind: 'mcq',
      prompt: "Raft requires `currentTerm`, `votedFor` and the log to be on stable storage before responding to RPCs. Which failure model is that designed for?",
      options: ['Crash-stop', 'Crash-recovery', 'Byzantine', 'Synchronous'],
      answer: 1,
      explanation: "In crash-recovery a node can restart having lost memory. If it forgot its vote it could vote twice in one term and allow two leaders. Persisting before replying keeps its promises across restarts.",
    },
    {
      kind: 'predict',
      prompt: "The server deduplicates by request id. The client sends `r1`, the response is lost, then it retries `r1`, then sends a new operation `r2`. What is printed?",
      code: `package main

import "fmt"

func main() {
	balance := 100
	seen := map[string]bool{}
	charge := func(id string, amt int) {
		if seen[id] {
			return
		}
		seen[id] = true
		balance -= amt
	}
	charge("r1", 10) // response lost
	charge("r1", 10) // retry
	charge("r2", 10) // a new purchase
	fmt.Println(balance)
}`,
      answer: `80`,
      explanation: "The retry of `r1` is recognised and skipped; `r2` is a different logical operation and is applied. 100 − 10 − 10 = 80.",
    },
    {
      kind: 'mcq',
      prompt: "What do practical consensus protocols like Raft guarantee under partial synchrony?",
      options: [
        'Progress at all times, safety only when the network is stable',
        'Safety at all times, progress when the network behaves for long enough',
        'Both safety and progress at all times',
        'Neither, unless clocks are synchronized',
      ],
      answer: 1,
      explanation: "FLP rules out guaranteed progress in a fully asynchronous system with crashes. Raft and Paxos never violate safety (no two leaders committing conflicting entries), and make progress once delays are bounded for long enough.",
    },
  ],
  exercises: [
    {
      id: 'b4-failure-dedup-server',
      title: 'Make retries safe with request ids',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement `(*Ledger).Apply(reqID string, amount int) (int, error)`:",
        "- The first time a `reqID` is seen, add `amount` to the balance and return the **new** balance.\n- If the same `reqID` arrives again, do **not** apply it again; return the balance that was returned the first time (even if other operations changed the balance since).\n- If `amount` would make the balance negative, return `ErrInsufficient` and do not record the id (so the client may fix it and retry with the same id).",
      ),
      starter: `package main

import (
	"errors"
	"fmt"
)

var ErrInsufficient = errors.New("insufficient funds")

type Ledger struct {
	Balance int
	results map[string]int
}

func NewLedger(b int) *Ledger { return &Ledger{Balance: b, results: map[string]int{}} }

// Apply adds amount (negative = withdrawal) exactly once per reqID and returns
// the balance right after that request was applied.
func (l *Ledger) Apply(reqID string, amount int) (int, error) {
	// TODO: deduplicate by reqID
	l.Balance += amount
	return l.Balance, nil
}

func main() {
	l := NewLedger(100)
	fmt.Println(l.Apply("a", -30))
	fmt.Println(l.Apply("a", -30)) // retry
	fmt.Println(l.Balance)
}`,
      solution: `package main

import (
	"errors"
	"fmt"
)

var ErrInsufficient = errors.New("insufficient funds")

type Ledger struct {
	Balance int
	results map[string]int
}

func NewLedger(b int) *Ledger { return &Ledger{Balance: b, results: map[string]int{}} }

// Apply adds amount (negative = withdrawal) exactly once per reqID and returns
// the balance right after that request was applied.
func (l *Ledger) Apply(reqID string, amount int) (int, error) {
	if r, ok := l.results[reqID]; ok {
		return r, nil
	}
	if l.Balance+amount < 0 {
		return l.Balance, ErrInsufficient
	}
	l.Balance += amount
	l.results[reqID] = l.Balance
	return l.Balance, nil
}

func main() {
	l := NewLedger(100)
	fmt.Println(l.Apply("a", -30))
	fmt.Println(l.Apply("a", -30)) // retry
	fmt.Println(l.Balance)
}`,
      hints: [
        "Look the id up first; if it is there, return the stored result without touching the balance.",
        "Check for insufficient funds before changing anything, and do not store the id on that path.",
        "Store the new balance under the id right after applying the amount.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"errors"
	"testing"
)

func TestRetryIsDeduplicated(t *testing.T) {
	l := NewLedger(100)
	if b, err := l.Apply("a", -30); err != nil || b != 70 {
		t.Fatalf("first apply = %d, %v; want 70, nil", b, err)
	}
	if b, err := l.Apply("a", -30); err != nil || b != 70 {
		t.Fatalf("retry = %d, %v; want stored 70, nil", b, err)
	}
	if l.Balance != 70 {
		t.Fatalf("balance %d after retry, want 70", l.Balance)
	}
}

func TestStoredResultIsStable(t *testing.T) {
	l := NewLedger(100)
	l.Apply("a", -10)
	l.Apply("b", 50)
	if b, _ := l.Apply("a", -10); b != 90 {
		t.Fatalf("retry of a returned %d, want the original result 90", b)
	}
	if l.Balance != 140 {
		t.Fatalf("balance %d, want 140", l.Balance)
	}
}

func TestInsufficientNotRecorded(t *testing.T) {
	l := NewLedger(20)
	if _, err := l.Apply("x", -50); !errors.Is(err, ErrInsufficient) {
		t.Fatalf("want ErrInsufficient, got %v", err)
	}
	if l.Balance != 20 {
		t.Fatalf("balance changed to %d on failure", l.Balance)
	}
	l.Apply("dep", 40)
	if b, err := l.Apply("x", -50); err != nil || b != 10 {
		t.Fatalf("retry of x after deposit = %d, %v; want 10, nil", b, err)
	}
}` },
      expectedOutputDescription: "All three tests pass: retries are deduplicated, the stored result is returned, and failed requests are not recorded.",
    },
  ],
  realWorld: md(
    "- **Stripe** documents idempotent requests: the client sends an `Idempotency-Key` header, and Stripe saves the status code and body of the first request for that key, returning the same result for retries ([Stripe API: idempotent requests](https://docs.stripe.com/api/idempotent_requests)).\n- **The AWS Builders' Library** describes how Amazon makes retries safe with client request tokens and why the server must record the token atomically with the mutation ([Making retries safe with idempotent APIs](https://aws.amazon.com/builders-library/making-retries-safe-with-idempotent-APIs/)).\n- **Raft's persistence rules** (\"Updated on stable storage before responding to RPCs\") are the crash-recovery model in practice ([Raft paper, figure 2](https://raft.github.io/raft.pdf)).",
  ),
  goConnection: {
    lessons: ['l4-timeouts', 'l3-context-basics', 'l2-errors-is-as', 'l7-distributed-failure', 'l7-communication-resilience'],
    note: md(
      "In Go, the \"unknown\" outcome usually arrives as `context.DeadlineExceeded` or a `net.Error` whose `Timeout()` is true. Classify errors with `errors.Is` / `errors.As` (`l2-errors-is-as`) into retryable-and-safe, retryable-only-if-idempotent, and permanent. `l7-communication-resilience` builds retry policies around that classification, and `l7-distributed-failure` shows partial failure between Go services.",
    ),
  },
  summary: [
    "An algorithm is correct only relative to a failure model: crash-stop, crash-recovery, omission, timing or Byzantine.",
    "Real systems assume crash-recovery and partial synchrony: always safe, live when the network behaves.",
    "A timeout means \"unknown\": the operation may have happened.",
    "Client-generated request ids, reused on retries and stored atomically with the effect, make retries safe.",
    "Failure detection is suspicion; act on it only with mechanisms that stop the suspected node from causing harm.",
  ],
  furtherReading: [
    { title: 'Fischer, Lynch, Paterson: Impossibility of Distributed Consensus with One Faulty Process (1985)', url: 'https://groups.csail.mit.edu/tds/papers/Lynch/jacm85.pdf', kind: 'spec' },
    { title: 'AWS Builders\' Library: Making retries safe with idempotent APIs', url: 'https://aws.amazon.com/builders-library/making-retries-safe-with-idempotent-APIs/', kind: 'official' },
    { title: 'Stripe API: Idempotent requests', url: 'https://docs.stripe.com/api/idempotent_requests', kind: 'official' },
    { title: 'Raft paper (stable-storage rules in figure 2)', url: 'https://raft.github.io/raft.pdf', kind: 'spec' },
    { title: 'Designing Data-Intensive Applications (Kleppmann), chapter 8', url: 'https://dataintensive.net/', kind: 'book' },
  ],
  thinking: {
    model: 'When you send a request and hear nothing back, you are holding a sealed envelope: inside is "never arrived", "server crashed", "server is slow" or "it worked, the reply got lost", and you cannot open it. Design every action so that guessing wrong is harmless.',
    questions: [
      'Which failure model does this design assume: crash-stop, crash-recovery, omission, timing or Byzantine?',
      'After a timeout, what are all the possible states on the other side?',
      'If the client retries, does the operation happen twice?',
      'Is the request id stored in the same transaction as the effect it guards?',
      'When a node is suspected dead, what stops it doing harm if it is actually alive?',
    ],
    approach: [
      'Name the failure model explicitly; most real services assume crash-recovery with partial synchrony.',
      'For each remote call, list the outcomes behind a timeout and decide how the caller resolves each.',
      'Make mutating calls idempotent with a client-generated request id, reused on every retry.',
      'Store the id and the effect atomically, and return the stored result for a repeated id.',
      'Treat failure detection as suspicion, and fence a suspected node before acting on it.',
    ],
    rulesOfThumb: [
      'A timeout means unknown, never "it failed".',
      'Retry only operations that are idempotent or protected by a request id.',
      'Safety must hold no matter how slow the network is; liveness can wait for it to behave.',
      'Byzantine tolerance is rarely needed inside one organisation; crash-recovery plus checksums covers most bugs.',
    ],
    misconceptions: [
      { myth: 'If a server stopped sending heartbeats, it is dead.', reality: 'It might be paused, partitioned or overloaded and still acting; another node taking over without fencing gives you two leaders.' },
    ],
    models: ['what-if-it-fails', 'assume-it-happens-twice'],
  },
}
