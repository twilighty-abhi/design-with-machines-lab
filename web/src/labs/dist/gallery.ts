import type { DistExperiment, VizSpec } from '../../types/viz.ts'

// Kept free of engine imports so it stays tiny when bundled eagerly.
// engine.test.ts checks these titles match content.ts.
const TITLES: [DistExperiment, string][] = [
  ['cap', 'CAP: consistency vs availability under a partition'],
  ['eventual-consistency', 'Eventual consistency and read-your-writes'],
  ['strong-consistency', 'Strong consistency: a linearizable register'],
  ['leader-follower', 'Leader-follower replication and failover'],
  ['quorum', 'Quorums: N, W, R'],
  ['leader-election', 'Leader election (Raft)'],
  ['two-phase-commit', 'Two-phase commit'],
  ['saga', 'Saga: order → payment → inventory → shipping'],
  ['idempotency', 'Idempotency keys'],
  ['backpressure', 'Backpressure'],
  ['distributed-lock', 'Distributed lock: leases and fencing tokens'],
  ['retries', 'Retries: storms vs backoff, jitter and budgets'],
  ['gossip', 'Gossip heartbeats and failure detection'],
  ['hash-ring', 'Consistent hashing: adding and removing nodes'],
  ['outbox', 'Transactional outbox vs dual write'],
]

/** One spec per guided experiment (default node counts). */
export const distGallery: { title: string; spec: VizSpec }[] = TITLES.map(([experiment, title]) => ({
  title,
  spec: { kind: 'dist', props: { experiment } },
}))
