/**
 * Guided scenarios: goal, steps, what to observe, explanation, assumptions,
 * options, charts and defaults for every experiment. Protocol code lives in
 * kv.ts / raft.ts / txn.ts / patterns.ts; this file is presentation data.
 */
import type { DistExperiment } from '../../types/viz.ts'
import type { Experiment, NetCfg, OptVal } from './engine.ts'
import { cap, eventual, leaderFollower, quorum, strong } from './kv.ts'
import { raft } from './raft.ts'
import { saga, twoPhase } from './txn.ts'
import { backpressure, distLock, idempotency, retries } from './patterns.ts'
import { SNIPPETS } from './snippets.ts'

export type OptDef =
  | { key: string; label: string; type: 'select'; choices: { value: string; label: string }[]; def: string; help?: string }
  | { key: string; label: string; type: 'toggle'; def: boolean; help?: string }
  | { key: string; label: string; type: 'range'; min: number; max: number; step?: number; def: number; help?: string }

export interface ChartDef {
  title: string
  series: { key: string; label: string }[]
}

export interface ExpMeta {
  title: string
  short: string
  goal: string
  steps: string[]
  observe: string[]
  explain: string[]
  assumptions: string[]
  options: OptDef[]
  nodes?: { min: number; max: number; def: number; label: string }
  net: NetCfg
  charts: ChartDef[]
  /** Text for the two restart buttons. */
  durable?: string
  /** Show generic network controls (latency/jitter/loss/partition). Aggregate models hide them. */
  network: boolean
  skew?: boolean
  snippetTitle: string
  refs?: { label: string; url: string }[]
}

const auto: OptDef = { key: 'auto', label: 'Automatic client workload', type: 'toggle', def: true }

const COMMON = [
  'Simulation, not a real cluster: simplified protocol, abstract time units ("ticks"), deterministic seeded randomness.',
  'Messages take link latency ± jitter (at least 1 tick); they may be lost, are dropped across a partition, and are dropped if the receiver is down when they arrive.',
  'Nodes fail by crashing (stop) — no Byzantine/corrupt behavior. A restart either keeps durable state or comes back empty.',
]

export const META: Record<DistExperiment, ExpMeta> = {
  cap: {
    title: 'CAP: consistency vs availability under a partition',
    short: 'Partition 3 replicas; CP refuses the minority, AP diverges and reconciles.',
    goal: 'See that when the network partitions, a replicated register must either refuse some requests (CP) or accept them and let replicas disagree (AP).',
    steps: [
      'Run a few ticks with mode CP: both clients succeed.',
      'Partition: put the last replica (Client 2\'s replica) on side B, then Apply. Client 2 is with it.',
      'Watch Client 2\'s requests fail with "unavailable: no majority" while Client 1 keeps working.',
      'Switch mode to AP (the same partition is replayed): both clients succeed, and the replicas diverge.',
      'Heal the partition. With LWW one side\'s acknowledged writes are silently discarded; switch resolution to "keep siblings" to see the conflict surfaced instead.',
    ],
    observe: [
      'CP: errors only on the minority side; replicas never disagree on what a successful read returns.',
      'AP: no errors, but two different values exist at once; after heal, anti-entropy converges them.',
      'LWW: the log shows which acknowledged writes were thrown away (and with clock skew, the "last" writer may not be the latest).',
    ],
    explain: [
      'CAP (Brewer; formalised by Gilbert & Lynch) says that during a network partition a system cannot be both linearizably consistent and available for every request. Partitions are not optional in practice, so the real choice is what to do *while partitioned*.',
      'The CP mode here is a majority quorum (ABD-style: read the highest version from a majority, then write version+1 to a majority). A side without a majority cannot complete either phase, so it answers with an error.',
      'The AP mode accepts writes locally and replicates asynchronously. Version vectors detect that two writes were concurrent. LWW resolves by timestamp — simple, but it loses acknowledged writes. Keeping siblings pushes the merge to the application (as Dynamo-style stores do).',
      'Outside partitions the more useful trade-off is latency vs consistency (PACELC): see the strong-consistency experiment.',
    ],
    assumptions: [
      ...COMMON,
      'One register x. CP reads do not write back (real ABD does), so concurrent read/write corner cases are simplified.',
      'AP anti-entropy: every replica pushes its full state to peers every 15 ticks.',
      'LWW timestamps come from each replica\'s local clock (use clock skew to bias them).',
    ],
    options: [
      { key: 'mode', label: 'Mode', type: 'select', def: 'CP', choices: [{ value: 'CP', label: 'CP (majority quorum)' }, { value: 'AP', label: 'AP (accept locally)' }] },
      { key: 'resolve', label: 'AP conflict resolution', type: 'select', def: 'lww', choices: [{ value: 'lww', label: 'last-writer-wins' }, { value: 'siblings', label: 'keep siblings (show conflict)' }] },
      auto,
    ],
    nodes: { min: 3, max: 5, def: 3, label: 'Replicas' },
    net: { latency: 3, jitter: 1, loss: 0 },
    charts: [{ title: 'Client results (cumulative)', series: [{ key: 'ok', label: 'succeeded' }, { key: 'fail', label: 'failed / unavailable' }, { key: 'lwwLost', label: 'acked writes lost to LWW' }] }],
    durable: 'value on disk',
    network: true,
    skew: true,
    snippetTitle: 'Version vectors + LWW merge',
    refs: [{ label: 'Gilbert & Lynch: Brewer\'s conjecture (2002)', url: 'https://doi.org/10.1145/564585.564601' }],
  },
  'eventual-consistency': {
    title: 'Eventual consistency and read-your-writes',
    short: 'Async followers lag; stale reads, RYW violations, convergence, fixes.',
    goal: 'See stale reads from lagging followers, a read-your-writes violation, convergence after a quiet period, and two fixes.',
    steps: [
      'Keep read policy "any replica" and play. The client writes to the leader, then reads twice.',
      'Find a red "stale" read in the history: the client read an older version than it just wrote.',
      'Press "Pause client workload" and watch the followers catch up: the banner says Converged.',
      'Switch read policy to "sticky follower": reads never go back in time (monotonic) but can still miss your own write.',
      'Switch to "read from leader" or "session token": no more RYW violations. Raise the replication lag to make it worse first.',
    ],
    observe: [
      'Followers show "N behind" while replication is in flight.',
      'Stale reads appear only when a read reaches a follower before the write does.',
      'With a session token, a lagging follower forwards the read to the leader instead of answering.',
    ],
    explain: [
      'Eventual consistency only promises that if writes stop, all replicas converge. It says nothing about what a read returns meanwhile.',
      'Session guarantees (Terry et al., 1994) make it usable: read-your-writes (you see your own writes), monotonic reads (you never go back in time). They are cheaper than global strong consistency because they only constrain one client\'s view.',
      'A sticky follower gives monotonic reads, but your write went to the leader, so the sticky follower can still be behind it. Reading from the leader fixes RYW but concentrates load; a version token lets any caught-up replica answer.',
    ],
    assumptions: [
      ...COMMON,
      'Single leader, no failover in this experiment. Replication ships the whole value with its version; followers apply only newer versions.',
      'The leader re-sends its latest value to followers every 20 ticks (anti-entropy), which repairs lost messages.',
      '"Replication lag" adds a fixed delay plus random extra to replication messages only.',
    ],
    options: [
      {
        key: 'read',
        label: 'Read policy',
        type: 'select',
        def: 'random',
        choices: [
          { value: 'random', label: 'any replica (random)' },
          { value: 'sticky', label: 'sticky follower (F1)' },
          { value: 'leader', label: 'read from leader' },
          { value: 'token', label: 'session version token' },
        ],
      },
      { key: 'lag', label: 'Replication lag', type: 'range', min: 0, max: 30, def: 10 },
      auto,
    ],
    nodes: { min: 3, max: 5, def: 3, label: 'Replicas' },
    net: { latency: 3, jitter: 1, loss: 0 },
    charts: [
      { title: 'Versions behind the leader', series: [{ key: 'lagF1', label: 'F1' }, { key: 'lagF2', label: 'F2' }, { key: 'lagF3', label: 'F3' }, { key: 'lagF4', label: 'F4' }] },
      { title: 'Violations (cumulative)', series: [{ key: 'ryw', label: 'read-your-writes' }, { key: 'mono', label: 'monotonic reads' }] },
    ],
    durable: 'replica data on disk',
    network: true,
    snippetTitle: 'Read-your-writes with a session token',
    refs: [{ label: 'Terry et al.: Session Guarantees for Weakly Consistent Replicated Data (1994)', url: 'https://doi.org/10.1109/PDIS.1994.331722' }],
  },
  'strong-consistency': {
    title: 'Strong consistency: a linearizable register',
    short: 'Leader + majority acks; latency cost and unavailability under partition.',
    goal: 'See what linearizability costs: every write waits for a majority, every read confirms leadership with a majority, and a leader cut off from the majority stops answering.',
    steps: [
      'Play with mode "linearizable" and look at the latency chart.',
      'Switch to "fast" mode: latency drops, but stale reads appear (red rows) because reads hit lagging followers.',
      'Back in linearizable mode, partition one follower away: requests still succeed (a majority remains).',
      'Now partition the leader away from both followers: requests time out. Heal and watch it recover.',
      'Raise the latency of one link (Network → link latency) and watch every write wait for the second-fastest replica.',
    ],
    observe: [
      'Write latency ≈ one round trip to the closest majority; read latency ≈ one confirmation round trip.',
      'The register never returns an older value after a newer one was acknowledged — it would rather time out.',
    ],
    explain: [
      'Linearizability: every operation appears to take effect at one instant between its call and its response, so once a write is acknowledged every later read sees it.',
      'Here the leader appends a write to its log, replicates it, and acknowledges only after a majority stored it (so any future majority intersects it). Reads use the ReadIndex idea from Raft: note the commit index, confirm with a majority that we are still leader, then answer.',
      'The cost is a majority round trip on every operation, and unavailability whenever no majority is reachable — the C side of CAP and the L/C trade-off of PACELC.',
    ],
    assumptions: [
      ...COMMON,
      'Fixed leader: no election here (see the leader-election experiment). If the leader crashes, the register is unavailable.',
      'Log replication is simplified: the leader re-sends the missing suffix every 6 ticks.',
      'Client timeout is 45 ticks.',
    ],
    options: [
      {
        key: 'mode',
        label: 'Mode',
        type: 'select',
        def: 'linearizable',
        choices: [
          { value: 'linearizable', label: 'linearizable (majority + ReadIndex)' },
          { value: 'fast', label: 'fast (ack early, read any replica)' },
        ],
      },
      auto,
    ],
    nodes: { min: 3, max: 5, def: 3, label: 'Replicas' },
    net: { latency: 4, jitter: 2, loss: 0 },
    charts: [
      { title: 'Latency of the last completed op (ticks)', series: [{ key: 'wlat', label: 'write' }, { key: 'rlat', label: 'read' }] },
      { title: 'Stale reads (cumulative)', series: [{ key: 'stale', label: 'not linearizable' }] },
    ],
    durable: 'log on disk',
    network: true,
    snippetTitle: 'Majority-acknowledged write',
  },
  'leader-follower': {
    title: 'Leader-follower replication and failover',
    short: 'Sync vs async replication; leader crash → data-loss window.',
    goal: 'See why asynchronous replication can lose acknowledged writes on failover, and what synchronous replication costs instead.',
    steps: [
      'Mode async, lag 8. Play ~40 ticks, then crash R1 (the leader).',
      'After 15 ticks the failover monitor promotes the most up-to-date follower. Read the log: acknowledged writes that never reached it are LOST.',
      'Restart R1 (durable): it rejoins as a follower and discards writes the new leader never had.',
      'Repeat with mode sync: nothing is lost — but crash a follower instead and watch every write time out.',
      'Try semi-sync: one follower must confirm; a single follower failure no longer blocks writes.',
    ],
    observe: [
      'The table of acknowledged writes marks the lost ones.',
      'Write latency grows from async → semi-sync → sync.',
    ],
    explain: [
      'With async replication the leader acknowledges as soon as it has written locally. Everything still in flight when it dies is gone from the new leader\'s history — the "data-loss window" equals replication lag.',
      'Synchronous replication waits for followers before acknowledging, so a promoted follower has every acknowledged write — but a slow or dead follower now blocks writes. Semi-sync (wait for at least one) is the common compromise.',
      'Failover itself is hard: deciding the leader is really dead, choosing a follower, and fencing the old leader. Here an idealised monitor does it; the leader-election experiment shows how consensus does it without an oracle.',
    ],
    assumptions: [
      ...COMMON,
      'Failover is done by an idealised monitor that knows after 15 ticks that the leader is down (no false positives) and picks the live follower with the longest log.',
      'A partitioned (not crashed) leader is not failed over here — that is the split-brain problem consensus solves.',
      'The leader periodically sends its full history; followers adopt it and discard anything not in it.',
    ],
    options: [
      {
        key: 'repl',
        label: 'Replication',
        type: 'select',
        def: 'async',
        choices: [
          { value: 'async', label: 'asynchronous' },
          { value: 'semi-sync', label: 'semi-synchronous (≥1 follower)' },
          { value: 'sync', label: 'synchronous (all followers)' },
        ],
      },
      { key: 'lag', label: 'Replication lag', type: 'range', min: 0, max: 30, def: 8 },
      { key: 'failover', label: 'Automatic failover', type: 'toggle', def: true },
      auto,
    ],
    nodes: { min: 3, max: 5, def: 3, label: 'Replicas' },
    net: { latency: 3, jitter: 1, loss: 0 },
    charts: [{ title: 'Acknowledged vs lost writes', series: [{ key: 'acked', label: 'acknowledged' }, { key: 'lost', label: 'lost in failover' }] }],
    durable: 'log on disk',
    network: true,
    snippetTitle: 'Semi-synchronous replication',
  },
  quorum: {
    title: 'Quorums: N, W, R',
    short: 'Leaderless replication; W+R>N overlap; sloppy quorums.',
    goal: 'See why W + R > N guarantees that a read sees the latest acknowledged write, what happens when it does not hold, and how sloppy quorums weaken it under failures.',
    steps: [
      'Start with N=5, W=3, R=3 (overlap). Play: no stale reads.',
      'Set W=1, R=1 (W+R ≤ N) and raise jitter: stale reads appear in red.',
      'Back to W=3, R=3. Crash two replicas: still works. Crash a third: writes fail (fewer than W acks) — a strict quorum chooses consistency.',
      'Turn on "sloppy quorum": spares accept writes for the crashed homes (hinted handoff). Writes succeed again — but reads from the home replicas can now be stale even with W+R>N.',
      'Restart the replicas and watch the spares hand the data back.',
    ],
    observe: [
      'Each replica shows its version; the banner states the overlap condition.',
      'Read results list which replicas answered and with which version.',
    ],
    explain: [
      'Leaderless (Dynamo-style) stores send each write to all N replicas and call it successful after W acknowledgements; a read asks all N and uses the newest of the first R replies.',
      'If W + R > N, every read set intersects every write set, so at least one reply carries the latest acknowledged write. If not, a read may hit only replicas that missed it.',
      'A sloppy quorum counts acknowledgements from nodes outside the N homes when homes are unreachable. That preserves write availability, but the overlap argument no longer holds until hinted handoff moves the data home.',
      'Even with strict quorums this is not full linearizability (concurrent reads and writes can still be observed out of order without read repair and extra rounds).',
    ],
    assumptions: [
      ...COMMON,
      'A single writer assigns increasing versions, so "newest" is well defined (real systems need version vectors or timestamps).',
      '"Stale" means older than a write that was acknowledged before the read started.',
      'Sloppy quorum: if a write has not reached W acks after 10 ticks, spares take hinted copies; they try to hand off every 12 ticks.',
    ],
    options: [
      { key: 'W', label: 'W (write acks)', type: 'range', min: 1, max: 7, def: 3 },
      { key: 'R', label: 'R (read replies)', type: 'range', min: 1, max: 7, def: 3 },
      { key: 'sloppy', label: 'Sloppy quorum + hinted handoff', type: 'toggle', def: false },
      { key: 'repair', label: 'Read repair', type: 'toggle', def: false },
      auto,
    ],
    nodes: { min: 3, max: 7, def: 5, label: 'N (replicas)' },
    net: { latency: 4, jitter: 3, loss: 0 },
    charts: [{ title: 'Cumulative', series: [{ key: 'stale', label: 'stale reads' }, { key: 'failed', label: 'failed ops' }] }],
    durable: 'data on disk',
    network: true,
    snippetTitle: 'Quorum read (newest of R replies)',
    refs: [{ label: 'DeCandia et al.: Dynamo (SOSP 2007)', url: 'https://www.allthingsdistributed.com/files/amazon-dynamo-sosp2007.pdf' }],
  },
  'leader-election': {
    title: 'Leader election (Raft)',
    short: 'Terms, randomized timeouts, RequestVote, split votes, step-down.',
    goal: 'Watch Raft elect a leader, recover from a leader crash, survive split votes, and make a partitioned old leader step down.',
    steps: [
      'Play: one follower times out first, becomes candidate, collects a majority of votes and starts sending heartbeats.',
      'Press "Crash the current leader". After a timeout a new leader is elected in a higher term.',
      'Restart the old leader (durable): it sees the higher term and becomes a follower.',
      'Press "Partition the leader into a minority". The majority elects a new leader; the old one still thinks it leads but cannot commit. Heal: it steps down.',
      'Turn off timeout randomization and reset: candidates time out together and split the vote again and again.',
      'Advanced: crash a node right after it votes, restart it with EMPTY state — it can vote twice in one term. Election safety depends on durable votedFor.',
    ],
    observe: [
      'Each node shows role, term, vote, log (index:term), commit index and time to its election timeout.',
      'The table checks "at most one leader per term" for the whole run.',
    ],
    explain: [
      'Raft divides time into terms. A follower that hears nothing for its election timeout becomes a candidate: it increments its term, votes for itself and sends RequestVote. A node grants at most one vote per term, and only to a candidate whose log is at least as up to date as its own.',
      'A candidate with votes from a majority becomes leader and sends heartbeats (empty AppendEntries) to suppress new elections. Two majorities always overlap, so at most one leader can win a given term.',
      'Randomized timeouts make it likely that one node times out first and wins before others start. Any node that sees a higher term immediately reverts to follower — that is how a partitioned old leader steps down after healing.',
      'Log replication here is simplified (see assumptions); election follows the paper.',
    ],
    assumptions: [
      ...COMMON,
      'Election per the Raft paper. Not modelled: pre-vote, leadership transfer, membership changes, snapshots, the leader\'s no-op entry.',
      'Log replication simplified: up to 4 entries per AppendEntries, nextIndex backs off using the follower\'s log length as a hint.',
      'Heartbeat every 6 ticks; election timeout uniformly random in [T, 2T].',
      'Durable restart keeps currentTerm, votedFor and the log, as the paper requires.',
    ],
    options: [
      { key: 'timeout', label: 'Election timeout T', type: 'range', min: 10, max: 60, def: 25 },
      { key: 'randomized', label: 'Randomize timeouts in [T, 2T]', type: 'toggle', def: true },
      { key: 'clients', label: 'Client writes', type: 'toggle', def: true },
    ],
    nodes: { min: 3, max: 7, def: 5, label: 'Servers' },
    net: { latency: 3, jitter: 1, loss: 0 },
    charts: [{ title: 'Term and elections', series: [{ key: 'term', label: 'highest term' }, { key: 'elections', label: 'elections started' }, { key: 'leaders', label: 'nodes acting as leader' }] }],
    durable: 'term, vote, log',
    network: true,
    snippetTitle: 'RequestVote handler',
    refs: [{ label: 'Raft paper and visualization (raft.github.io)', url: 'https://raft.github.io/' }],
  },
  'two-phase-commit': {
    title: 'Two-phase commit',
    short: 'Prepare/commit; coordinator crash after prepare blocks participants.',
    goal: 'See 2PC make a multi-node transaction atomic — and see why it is a blocking protocol.',
    steps: [
      'Play: each transaction runs PREPARE → votes → decision → COMMIT → acks.',
      'Press "P2 votes NO next": the coordinator decides ABORT and everyone aborts.',
      'Press "Crash coordinator right after next PREPARE". Participants vote YES and then wait: they are IN DOUBT and keep their locks.',
      'Notice the next transactions are refused (rows still locked).',
      'Restart the coordinator with durable state: it finds no decision in its log, presumes abort and unblocks everyone.',
      'Try termination "cooperative": participants ask each other — it only helps if someone knows the outcome.',
    ],
    observe: [
      'The transactions table shows each participant\'s state and whether the outcome is atomic.',
      'In-doubt participants turn red after 20 ticks; the log shows how long locks are held.',
    ],
    explain: [
      'Phase 1: the coordinator asks every participant to PREPARE. A participant that votes YES forces a prepare record to disk and promises it can commit later — from then on it may not abort on its own.',
      'Phase 2: if all voted YES the coordinator logs COMMIT (the commit point) and tells everyone; otherwise ABORT. It retries until all acknowledge.',
      'If the coordinator dies after participants voted YES and before they learn the decision, they are blocked: committing could violate a NO they never heard of, aborting could contradict a COMMIT someone already applied. Locks stay held until the coordinator recovers. That is why 2PC is called blocking, and why consensus-backed coordinators (or 3PC/Paxos Commit) exist.',
    ],
    assumptions: [
      ...COMMON,
      'Presumed abort: a coordinator with no logged decision answers "abort".',
      'Each participant holds one lock while prepared; a second transaction on a locked participant votes NO.',
      'Restarting the coordinator WITHOUT its log breaks the protocol\'s assumptions — try it to see an atomicity violation.',
    ],
    options: [
      { key: 'termination', label: 'In-doubt participants', type: 'select', def: 'wait', choices: [{ value: 'wait', label: 'ask the coordinator only' }, { value: 'cooperative', label: 'cooperative termination (ask peers too)' }] },
      auto,
    ],
    nodes: { min: 2, max: 5, def: 3, label: 'Participants' },
    net: { latency: 3, jitter: 1, loss: 0 },
    charts: [{ title: 'Participants blocked in doubt', series: [{ key: 'blocked', label: 'blocked > 20 ticks' }] }],
    durable: 'logs',
    network: true,
    snippetTitle: '2PC coordinator',
  },
  saga: {
    title: 'Saga: order → payment → inventory → shipping',
    short: 'Local transactions with compensations; inject failure at any step.',
    goal: 'See how a saga replaces one distributed transaction with local steps plus compensations, and what that gives up.',
    steps: [
      'Play: each order runs four local steps in order.',
      'Press "Inventory fails next": the orchestrator refunds the payment and cancels the order, in reverse order.',
      'Press "Payment fails next": only the order is cancelled — exactly the completed steps are compensated.',
      'Crash Payment for a while: the orchestrator retries, gives up, and compensates (including a "nothing to undo" for the unknown step). Restart it.',
      'Crash the orchestrator mid-saga and restart it durable: it resumes from its saga log. Restart it with EMPTY state: the saga is orphaned (money stays charged).',
    ],
    observe: [
      'The saga table shows, per service, whether the step is done (✓), compensated (↩) or failed (✗).',
      'Between steps other requests could see "order created, payment charged" — sagas give no isolation.',
    ],
    explain: [
      'A saga (Garcia-Molina & Salem, 1987) is a sequence of local transactions T1…Tn with compensating transactions C1…Cn−1. If Tk fails, run Ck−1…C1. The last step here (shipping) has no compensation: once it succeeds the saga is committed.',
      'Orchestration: one orchestrator tells each service what to do and records progress in a saga log (shown here). Choreography: services react to each other\'s events with no central coordinator — fewer single points of control, harder to follow.',
      'Compensations are semantic undo (a refund, not a rollback) and must be idempotent and retried until they succeed. Commands carry the saga id so a retried step is not executed twice.',
    ],
    assumptions: [
      ...COMMON,
      'Each service executes a command atomically (local transaction) and records it by saga id, so retries are deduplicated.',
      'A forward step that times out is retried; after the retries it is treated as failed and compensated (compensating something that never happened is a recorded no-op).',
      'Durable restart of the orchestrator keeps its saga log.',
    ],
    options: [{ key: 'retries', label: 'Retries per step', type: 'range', min: 0, max: 4, def: 2 }, auto],
    net: { latency: 3, jitter: 1, loss: 0 },
    charts: [],
    durable: 'logs',
    network: true,
    snippetTitle: 'Saga orchestrator with compensations',
    refs: [{ label: 'Garcia-Molina & Salem: Sagas (SIGMOD 1987)', url: 'https://doi.org/10.1145/38713.38742' }],
  },
  idempotency: {
    title: 'Idempotency keys',
    short: 'Retry after a lost response: double charge vs dedup.',
    goal: 'See why a retry after a timeout can duplicate a side effect, and how an idempotency key makes retries safe.',
    steps: [
      'Idempotency key OFF. Play: the first response is lost, the client times out and retries — the ledger shows a DUPLICATE charge.',
      'Turn the key ON (same run replays): the retry hits the stored result and no second charge happens.',
      'Press "Make the next charge slow": the client retries while the first attempt is still running. Without a key: double charge. With a key: 409 "in progress", then the stored result.',
      'Add 20% message loss and let it run: count duplicates with and without the key.',
    ],
    observe: ['The ledger table lists money actually taken; duplicates are marked.', 'The client cannot tell "request lost" from "response lost" — both look like a timeout.'],
    explain: [
      'A timeout means "I don\'t know": the request may have been lost, may still be running, or may have succeeded with the response lost. Retrying is the only way to make progress, so the operation must be safe to repeat.',
      'An idempotency key is a client-generated unique id per logical operation, reused on every retry. The server stores key → result atomically with the side effect; a repeat returns the stored result. A key still in progress gets a conflict response instead of a second execution.',
      'Keys need an expiry policy, must be scoped per client, and the stored record must be written in the same transaction as the effect — otherwise a crash between the two reopens the window.',
    ],
    assumptions: [
      ...COMMON,
      'The ledger and the key store are written in one atomic step; a crash during processing loses the attempt entirely (no charge, no key).',
      'Client timeout and processing time are configurable; the client gives up after 4 attempts.',
    ],
    options: [
      { key: 'key', label: 'Idempotency key', type: 'toggle', def: false },
      { key: 'timeout', label: 'Client timeout', type: 'range', min: 8, max: 40, def: 16 },
      { key: 'proc', label: 'Processing time', type: 'range', min: 1, max: 20, def: 5 },
      auto,
    ],
    net: { latency: 3, jitter: 1, loss: 0 },
    charts: [{ title: 'Payments vs charges', series: [{ key: 'payments', label: 'payments intended' }, { key: 'charges', label: 'charges in ledger' }, { key: 'dup', label: 'duplicates' }] }],
    durable: 'ledger + key store',
    network: true,
    snippetTitle: 'Idempotency-Key HTTP middleware',
  },
  backpressure: {
    title: 'Backpressure',
    short: 'Producer faster than consumer: unbounded vs bounded vs shedding.',
    goal: 'See what happens when work arrives faster than it can be processed, and compare the ways to push back.',
    steps: [
      'Policy "unbounded", producer 1.5/tick, consumer 1.0/tick: queue length, memory and latency grow without limit.',
      'Switch to "bounded, block producer": the queue stays at its bound and the producer is blocked — the slowdown moves upstream.',
      'Switch to "bounded, drop when full": latency stays bounded; drops are counted explicitly.',
      'Switch to "load shedding": requests that could not finish within the deadline are rejected immediately.',
      'Set producer = 0.8: then try "Traffic spike" and "Consumer stalls" to see a temporary overload absorbed by the queue.',
    ],
    observe: ['Charts: queue length and latency over time.', 'Latency of accepted work is bounded only when the queue is bounded.'],
    explain: [
      'If arrival rate stays above service rate, a queue grows linearly forever (queueing theory: utilisation ρ = λ/μ ≥ 1 has no steady state). Queues only absorb temporary bursts.',
      'Backpressure means the overloaded stage signals upstream to slow down: a bounded buffer that blocks (Go: a full buffered channel blocks the sender), TCP flow control, or reactive-streams demand.',
      'When upstream cannot slow down (users keep clicking), you must drop or shed. Shedding early (fast 503 with Retry-After) is kinder than accepting work that will time out anyway.',
    ],
    assumptions: [
      'Simulation, not a real system: aggregate model in abstract ticks; arrivals are randomized around the producer rate (seeded).',
      'Each item = 1 KB of memory (illustrative). Latency = time from production to completion, averaged over the last 30 items.',
      'Load shedding estimates wait as queue length ÷ consumer rate and rejects if it exceeds the deadline.',
      'No network failures in this model: the generic network controls are hidden.',
    ],
    options: [
      {
        key: 'policy',
        label: 'Policy',
        type: 'select',
        def: 'unbounded',
        choices: [
          { value: 'unbounded', label: 'unbounded queue' },
          { value: 'block', label: 'bounded, block producer' },
          { value: 'drop', label: 'bounded, drop when full' },
          { value: 'shed', label: 'load shedding (deadline)' },
        ],
      },
      { key: 'rate', label: 'Producer rate /tick', type: 'range', min: 0.2, max: 3, step: 0.1, def: 1.5 },
      { key: 'service', label: 'Consumer rate /tick', type: 'range', min: 0.2, max: 3, step: 0.1, def: 1 },
      { key: 'cap', label: 'Queue bound', type: 'range', min: 5, max: 60, def: 20 },
      { key: 'deadline', label: 'Shedding deadline', type: 'range', min: 5, max: 60, def: 20 },
    ],
    net: { latency: 1, jitter: 0, loss: 0 },
    charts: [
      { title: 'Queue length (≈ memory, 1 KB per item)', series: [{ key: 'queue', label: 'queue length' }] },
      { title: 'Latency (ticks)', series: [{ key: 'latency', label: 'avg latency' }] },
      { title: 'Pushed back (cumulative)', series: [{ key: 'throttled', label: 'not produced (producer blocked)' }, { key: 'dropped', label: 'dropped' }, { key: 'shed', label: 'shed' }] },
    ],
    network: false,
    snippetTitle: 'Bounded channel: block with deadline, or shed',
  },
  'distributed-lock': {
    title: 'Distributed lock: leases and fencing tokens',
    short: 'GC pause or clock jump → two holders; fencing tokens fix it.',
    goal: 'See why a lease-based lock cannot by itself guarantee mutual exclusion, and how fencing tokens make the protected resource safe.',
    steps: [
      'Fencing off. Play: C1 and C2 take turns acquiring the lock, writing to storage, releasing.',
      'Press "GC pause C1 before its next write". C1 checks its lease (valid), freezes for 40 ticks, the lease expires, C2 gets the lock and writes — then C1 wakes and writes with its old token: CORRUPTION.',
      'Turn fencing on (same run replays): the storage rejects C1\'s write because it has already seen a higher token.',
      'Press "Lock service clock jumps +25": leases expire early by the lock service\'s clock — two holders again; fencing still protects the data.',
    ],
    observe: ['"Holder (thinks)" on two clients at once = two clients believe they hold the lock.', 'The storage table shows each write\'s token and whether it was accepted.'],
    explain: [
      'A lease is a lock with a timeout so a crashed holder cannot block everyone forever. But the holder cannot know it is still the holder at the instant its write reaches the resource: a process pause (GC, VM migration, page fault), a slow network or a clock jump can stretch the gap between "I checked my lease" and "my write arrives".',
      'Fix (Kleppmann, 2016): the lock service returns a fencing token that increases with every grant, the client sends it with each write, and the storage rejects any token lower than one it has already seen. Safety then depends on the resource, not on timing.',
      'Kleppmann used this to argue that Redlock — which relies on timing assumptions and does not produce fencing tokens — is unsafe when locks protect correctness (as opposed to efficiency). That argument was disputed by Redis\'s author; read both before choosing.',
    ],
    assumptions: [
      ...COMMON,
      'Single lock service (no replication). Lease TTL is checked on the lock service\'s own clock; clients count it conservatively from when they sent the request.',
      'Tokens start at 34 to make them easy to spot.',
    ],
    options: [
      { key: 'fencing', label: 'Fencing tokens checked by storage', type: 'toggle', def: false },
      { key: 'ttl', label: 'Lease TTL', type: 'range', min: 15, max: 60, def: 30 },
      { key: 'work', label: 'Work before write', type: 'range', min: 2, max: 20, def: 8 },
    ],
    net: { latency: 2, jitter: 1, loss: 0 },
    charts: [{ title: 'Safety', series: [{ key: 'both', label: 'two holders now' }, { key: 'corrupt', label: 'stale writes accepted' }, { key: 'rejected', label: 'stale writes rejected' }] }],
    durable: 'lock / storage state',
    network: true,
    skew: true,
    snippetTitle: 'Storage that checks fencing tokens',
    refs: [{ label: 'M. Kleppmann: How to do distributed locking (2016)', url: 'https://martin.kleppmann.com/2016/02/08/how-to-do-distributed-locking.html' }],
  },
  retries: {
    title: 'Retries: storms vs backoff, jitter and budgets',
    short: 'A brownout + naive retries = overload that outlives the outage.',
    goal: 'See how naive retries turn a short brownout into a lasting overload, and how backoff with jitter and a retry budget prevent it.',
    steps: [
      'Policy "retry immediately". Play ~30 ticks (healthy), then press "Server brownout".',
      'After the brownout ends, keep playing: offered load stays far above capacity and goodput stays near zero — the server works on requests whose clients already gave up.',
      'Switch to "no retries" (same brownout replays): some failures during the brownout, then a fast recovery.',
      'Try "exponential backoff + jitter": retries are spread out, yet in this setup it still does not recover — every request still makes up to 5 attempts, so total load stays ~5× while the queue is long.',
      'Try "backoff + jitter + retry budget (10%)": retries are capped at 10% of new requests and the system recovers quickly.',
    ],
    observe: ['Offered load (new + retries) vs capacity; goodput = requests answered before their client timed out; wasted = work for clients that already left.'],
    explain: [
      'Retries multiply load exactly when the server is weakest. With a timeout shorter than the queueing delay, every request times out, is retried up to k times, and the server spends its capacity on abandoned requests — a metastable failure that persists after the trigger is gone.',
      'Exponential backoff spaces retries out; jitter (random delay) prevents synchronized waves. They reduce the peak but not the total amplification.',
      'A retry budget (e.g. retries ≤ 10% of requests, as in gRPC retry throttling and Google SRE guidance) bounds amplification, so the system can drain its queue. Also useful: deadlines propagated to the server so it drops expired work.',
    ],
    assumptions: [
      'Simulation, not a real system: aggregate model in abstract ticks; new requests arrive randomly around the configured rate (seeded).',
      'Client timeout 10 ticks; at most 5 attempts per request. Server: FIFO queue, fixed capacity per tick, no deadline awareness.',
      'Backoff delay = uniform random in [0, min(64, 4·2^(attempt−1))) ticks (full jitter). Budget: +0.1 token per new request (max 20), a retry costs 1.',
      'No network failures in this model: the generic network controls are hidden.',
    ],
    options: [
      {
        key: 'policy',
        label: 'Retry policy',
        type: 'select',
        def: 'immediate',
        choices: [
          { value: 'immediate', label: 'retry immediately' },
          { value: 'none', label: 'no retries' },
          { value: 'backoff', label: 'exponential backoff + jitter' },
          { value: 'budget', label: 'backoff + jitter + retry budget' },
        ],
      },
      { key: 'load', label: 'New requests /tick', type: 'range', min: 2, max: 12, step: 0.5, def: 7 },
      { key: 'capacity', label: 'Server capacity /tick', type: 'range', min: 4, max: 16, def: 10 },
    ],
    net: { latency: 1, jitter: 0, loss: 0 },
    charts: [
      { title: 'Load (per tick, 5-tick average)', series: [{ key: 'offered', label: 'offered (new + retries)' }, { key: 'goodput', label: 'goodput' }, { key: 'wasted', label: 'wasted work' }] },
      { title: 'Server queue', series: [{ key: 'queue', label: 'queued requests' }] },
    ],
    network: false,
    snippetTitle: 'Backoff with full jitter + retry budget',
    refs: [{ label: 'AWS Builders\' Library: Timeouts, retries and backoff with jitter', url: 'https://aws.amazon.com/builders-library/timeouts-retries-and-backoff-with-jitter/' }],
  },
}

export const EXPERIMENTS: Record<DistExperiment, Experiment> = {
  cap,
  'eventual-consistency': eventual,
  'strong-consistency': strong,
  'leader-follower': leaderFollower,
  quorum,
  'leader-election': raft,
  'two-phase-commit': twoPhase,
  saga,
  idempotency,
  backpressure,
  'distributed-lock': distLock,
  retries,
}

export const ORDER: DistExperiment[] = [
  'cap', 'eventual-consistency', 'strong-consistency', 'leader-follower', 'quorum', 'leader-election',
  'two-phase-commit', 'saga', 'idempotency', 'backpressure', 'distributed-lock', 'retries',
]

export function defaultOpts(meta: ExpMeta): Record<string, OptVal> {
  const o: Record<string, OptVal> = {}
  for (const d of meta.options) o[d.key] = d.def
  return o
}

export { SNIPPETS }
