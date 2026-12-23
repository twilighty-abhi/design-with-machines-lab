import type { Lesson } from '../../../types/content.ts'
import { lesson as b3IndexesBtree } from './b3/b3-db-indexes-btree.ts'
import { lesson as b3TransactionsIsolation } from './b3/b3-db-transactions-isolation.ts'
import { lesson as b3MvccLocking } from './b3/b3-db-mvcc-locking.ts'
import { lesson as b3ReplicationSharding } from './b3/b3-db-replication-sharding.ts'
import { lesson as b4CapConsistency } from './b4/b4-dist-cap-consistency.ts'
import { lesson as b4ReplicationQuorums } from './b4/b4-dist-replication-quorums.ts'
import { lesson as b4ConsensusElection } from './b4/b4-dist-consensus-election.ts'
import { lesson as b4SagasIdempotency } from './b4/b4-dist-sagas-idempotency.ts'

// Registry for levels B3 (databases) and B4 (distributed systems), in curriculum order.
export const lessons: Lesson[] = [
  b3IndexesBtree,
  b3TransactionsIsolation,
  b3MvccLocking,
  b3ReplicationSharding,
  b4CapConsistency,
  b4ReplicationQuorums,
  b4ConsensusElection,
  b4SagasIdempotency,
]
