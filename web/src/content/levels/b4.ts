import type { Level } from '../../types/content.ts'

/**
 * TRACK B · LEVEL 4 structure (planned). Lesson ids are the contract for lesson files in
 * lessons/sd/b4/<id>.ts; status is derived at runtime from the lesson registry.
 */
export const levelB4: Level = {
  id: 'b4',
  track: 'sd',
  number: 4,
  title: 'Distributed Systems',
  goal: 'Reason precisely about systems of machines that fail independently and talk over an unreliable network — and build the Go pieces that keep them correct.',
  objectives: [
    'Name the failure models (crash, omission, timing, Byzantine) and the fallacies of distributed computing',
    'Order events with Lamport and vector clocks and explain why wall clocks cannot be trusted for ordering',
    'State CAP and PACELC precisely and place real systems on the consistency spectrum',
    'Explain leader-follower, multi-leader and leaderless replication and compute quorum overlaps',
    'Walk through Raft leader election and log replication and explain why majorities are required',
    'Choose between 2PC, sagas and the transactional outbox, and design idempotent consumers',
    'Use leases and fencing tokens so a paused process cannot corrupt data',
    'Explain at-most-once, at-least-once and effectively-once processing and message ordering guarantees',
  ],
  prerequisites: ['b1', 'b3', 'l4'],
  estimatedHours: 30,
  completionCriteria: [
    'All Level B4 lessons completed',
    'Average quiz score of 70% or better',
    'Every dist guided experiment run, including at least one partition and one node failure',
    'Quorum, vector clock and saga exercises passed',
    'Track C project "Message queue producer and consumer" finished',
  ],
  projectIds: ['pc-message-queue', 'pc-service-communication', 'pc-microservices-system'],
  status: 'planned',
  contentPlan: `Level B4 is taught through the distributed systems simulator (\`dist\`, a deterministic discrete-event simulation, labeled as such, with its assumptions listed: message delays, drop rules, clock model). Each lesson has a failure experiment with a concrete script ("partition node C, write x=2 on A, read on C — what do you see and why?"). Go programs simulate nodes as goroutines or as plain structs stepped by a deterministic scheduler, so outputs are reproducible.

### Visuals and labs by module
- **m1 fundamentals**: \`dist\` \`retries\` (lost request vs lost response — the client cannot tell); \`net\` \`latency-numbers\` for why cross-region round trips dominate.
- **m2 consistency**: \`dist\` \`cap\`, \`eventual-consistency\`, \`strong-consistency\`.
- **m3 replication**: \`dist\` \`leader-follower\` and \`quorum\` (tune N, R, W; partition a replica); \`concept\` \`consistent-hashing\` for partitioning; \`dblab\` \`replication\`.
- **m4 consensus**: \`dist\` \`leader-election\` (kill the leader, partition the minority, watch terms increase).
- **m5 distributed transactions**: \`dist\` \`two-phase-commit\` (coordinator crash after prepare), \`saga\` (compensation), \`idempotency\`; \`arch\` design of the transactional outbox (\`go-service\` → \`postgres\` → relay \`worker\` → \`kafka\`).
- **m6 coordination**: \`dist\` \`distributed-lock\` (GC pause past lease expiry; fencing token rejects the stale writer).
- **m7 messaging**: \`concept\` \`message-queue\`; \`dist\` \`retries\` and \`backpressure\`; \`arch\` consumer-group layout with \`kafka\` and \`worker\` replicas.

### Go implementation exercises (graded by real Go, deterministic)
- m1: classify a timeout as "maybe executed" and make a client retry safe with request ids.
- m1 (time): Lamport clock \`Tick/Send/Recv\`; vector clock \`Compare\` returning before/after/concurrent.
- m2: a last-writer-wins register and a G-Counter CRDT that converge regardless of merge order.
- m3: quorum read/write over N in-memory replicas with versioned values and read repair; \`Owner(key)\` on a consistent-hash ring with virtual nodes.
- m4: a Raft-style election step function (term, votedFor, log up-to-date check) driven by a seeded scheduler.
- m5: a saga orchestrator that runs steps and compensations in reverse on failure; an outbox relay that publishes each row exactly once per id; an idempotent consumer with a processed-ids store.
- m6: a lease-based lock with fencing tokens and a storage that rejects stale tokens.
- m7: an at-least-once consumer with ack/redelivery and per-key ordering using partitioned channels.

### Cross-links
Go track: goroutines, channels, select and context (l4-m03, l4-m07, l4-m12, l4-m26), timeouts (l4-m27), mutexes and atomics (l4-m18, l4-m22), message queues and outbox (l5-m24), distributed systems and consistency in production Go (l7-m08), service communication (l7-m11).`,
  modules: [
    {
      id: 'b4-m1-fundamentals',
      number: 1,
      title: 'Fundamentals: failure and time',
      summary: 'Why distribution is hard: partial failure, unbounded delay and clocks that disagree.',
      concepts: ['Partial failure', 'Fallacies of distributed computing', 'Crash-stop / crash-recovery', 'Omission and timing failures', 'Byzantine faults', 'Clock skew', 'NTP', 'Lamport clocks', 'Vector clocks', 'Happens-before'],
      dependsOn: ['b1-m2-networking', 'b1-m4-estimation', 'l4-m27-timeouts-deadlines'],
      lessons: [
        { id: 'b4-fund-why-distributed', title: 'Why distribute, and the fallacies', summary: 'Scale, availability and locality as reasons; the eight fallacies as the price.', minutes: 12, status: 'planned' },
        { id: 'b4-fund-failure-models', title: 'Failure models and partial failure', summary: 'Crash, omission, timing and Byzantine failures; why a timeout tells you almost nothing.', minutes: 16, status: 'planned' },
        { id: 'b4-fund-time-clocks', title: 'Time, clocks and ordering', summary: 'Physical clock skew, monotonic clocks, Lamport timestamps and vector clocks.', minutes: 18, status: 'planned' },
      ],
    },
    {
      id: 'b4-m2-consistency',
      number: 2,
      title: 'Consistency models',
      summary: 'What a read is allowed to return: linearizability to eventual consistency, CAP and PACELC.',
      concepts: ['Linearizability', 'Sequential consistency', 'Causal consistency', 'Eventual consistency', 'Read-your-writes', 'Monotonic reads', 'CAP', 'PACELC', 'CRDTs', 'Conflict resolution'],
      dependsOn: ['b4-m1-fundamentals'],
      lessons: [
        { id: 'b4-dist-cap-consistency', title: 'CAP, PACELC and consistency models', summary: 'The consistency spectrum, what CAP actually says (and does not), and the latency trade-off PACELC adds.', minutes: 22, status: 'planned' },
        { id: 'b4-cons-session-guarantees', title: 'Session guarantees', summary: 'Read-your-writes, monotonic reads and consistent prefix: cheap guarantees users notice.', minutes: 12, status: 'planned' },
        { id: 'b4-cons-eventual-crdts', title: 'Eventual consistency, conflicts and CRDTs', summary: 'Last-writer-wins and its data loss, siblings, and CRDTs that merge without coordination.', minutes: 16, status: 'planned' },
      ],
    },
    {
      id: 'b4-m3-replication',
      number: 3,
      title: 'Replication and partitioning',
      summary: 'Copies for availability and reads; partitions for size; quorums to stay consistent enough.',
      concepts: ['Leader-follower', 'Synchronous vs asynchronous replication', 'Failover', 'Split brain', 'Multi-leader', 'Leaderless', 'Quorum (R + W > N)', 'Read repair', 'Hinted handoff', 'Consistent hashing', 'Virtual nodes'],
      dependsOn: ['b4-m2-consistency', 'b3-m6-scaling-databases'],
      lessons: [
        { id: 'b4-dist-replication-quorums', title: 'Leader-follower replication and quorums', summary: 'Replication logs, lag and failover; quorum reads and writes and what R + W > N does and does not guarantee.', minutes: 22, status: 'planned' },
        { id: 'b4-repl-multi-leader-leaderless', title: 'Multi-leader and leaderless replication', summary: 'Write conflicts across leaders, Dynamo-style leaderless stores, sloppy quorums and anti-entropy.', minutes: 16, status: 'planned' },
        { id: 'b4-repl-consistent-hashing', title: 'Partitioning and consistent hashing', summary: 'Mapping keys to nodes so that adding a node moves only a fraction of the keys.', minutes: 16, status: 'planned' },
      ],
    },
    {
      id: 'b4-m4-consensus',
      number: 4,
      title: 'Consensus',
      summary: 'Getting a group of nodes to agree despite failures: Raft and the coordination services built on it.',
      concepts: ['Consensus', 'FLP impossibility', 'Majority quorum', 'Term', 'Leader election', 'Log replication', 'Commit index', 'Replicated state machine', 'etcd', 'ZooKeeper'],
      dependsOn: ['b4-m3-replication'],
      lessons: [
        { id: 'b4-dist-consensus-election', title: 'Consensus and leader election', summary: 'Why agreement needs a majority, Raft terms and elections, and what happens during a partition.', minutes: 22, status: 'planned' },
        { id: 'b4-consensus-raft-log', title: 'Raft log replication and safety', summary: 'AppendEntries, commit rules, log matching, and why a new leader never loses committed entries.', minutes: 18, status: 'planned' },
        { id: 'b4-consensus-coordination', title: 'Coordination services: etcd and ZooKeeper', summary: 'Using a consensus store for configuration, leader election, membership and watches — and not as a database.', minutes: 12, status: 'planned' },
      ],
    },
    {
      id: 'b4-m5-distributed-transactions',
      number: 5,
      title: 'Distributed transactions',
      summary: 'Keeping data consistent across services and stores: 2PC, sagas, outbox and idempotency.',
      concepts: ['Two-phase commit', 'Coordinator failure', 'Saga', 'Compensating action', 'Orchestration vs choreography', 'Transactional outbox', 'Change data capture', 'Idempotency key', 'Dual-write problem'],
      dependsOn: ['b4-m3-replication', 'b3-m4-transactions', 'l5-m24-message-queues'],
      lessons: [
        { id: 'b4-dtx-two-phase-commit', title: 'Two-phase commit and its limits', summary: 'Prepare and commit, the blocking problem when the coordinator dies, and where 2PC is still used.', minutes: 16, status: 'planned' },
        { id: 'b4-dist-sagas-idempotency', title: 'Distributed transactions, sagas and idempotency', summary: 'Sagas with compensations, orchestrated or choreographed, made safe by idempotent steps.', minutes: 22, status: 'planned' },
        { id: 'b4-dtx-outbox-cdc', title: 'Transactional outbox and change data capture', summary: 'Solving the dual-write problem: write the event in the same transaction, relay it later.', minutes: 16, status: 'planned' },
      ],
    },
    {
      id: 'b4-m6-coordination',
      number: 6,
      title: 'Locks, leases and membership',
      summary: 'Mutual exclusion and failure detection across machines.',
      concepts: ['Distributed lock', 'Lease', 'Fencing token', 'Process pause', 'Heartbeat', 'Failure detector', 'Gossip', 'Membership'],
      dependsOn: ['b4-m4-consensus', 'l4-m18-mutex'],
      lessons: [
        { id: 'b4-coord-distributed-locks', title: 'Distributed locks, leases and fencing', summary: 'Why a lock without fencing is only advisory, and how leases plus fencing tokens make it safe.', minutes: 18, status: 'planned' },
        { id: 'b4-coord-failure-detection', title: 'Heartbeats, failure detection and gossip', summary: 'Timeouts as suspicion, phi-accrual detectors and gossip-based membership.', minutes: 14, status: 'planned' },
      ],
    },
    {
      id: 'b4-m7-messaging',
      number: 7,
      title: 'Messaging semantics',
      summary: 'Delivery guarantees, ordering and deduplication — and why "exactly once" is about effects, not delivery.',
      concepts: ['At-most-once', 'At-least-once', 'Exactly-once effect', 'Acknowledgement', 'Redelivery', 'Partition ordering', 'Consumer group', 'Dead-letter queue', 'Inbox pattern', 'Deduplication window'],
      dependsOn: ['b4-m5-distributed-transactions', 'l5-m24-message-queues'],
      lessons: [
        { id: 'b4-msg-delivery-semantics', title: 'Delivery semantics and the exactly-once myth', summary: 'Where messages are lost or duplicated, and how idempotence plus atomic offset commits give effectively-once processing.', minutes: 18, status: 'planned' },
        { id: 'b4-msg-ordering-partitions', title: 'Ordering, partitions and consumer groups', summary: 'Per-partition ordering, keying for order, rebalancing, and poison messages.', minutes: 16, status: 'planned' },
        { id: 'b4-msg-inbox-dedup', title: 'The inbox pattern and deduplication', summary: 'Recording processed message ids in the same transaction as the effect; windows and retention.', minutes: 12, status: 'planned' },
      ],
    },
  ],
}
