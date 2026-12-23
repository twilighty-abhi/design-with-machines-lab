import type { Lesson } from '../../../types/content.ts'
import { lesson as whyDistributed } from './b4/b4-fund-why-distributed.ts'
import { lesson as failureModels } from './b4/b4-fund-failure-models.ts'
import { lesson as timeClocks } from './b4/b4-fund-time-clocks.ts'
import { lesson as sessionGuarantees } from './b4/b4-cons-session-guarantees.ts'
import { lesson as eventualCrdts } from './b4/b4-cons-eventual-crdts.ts'
import { lesson as multiLeaderLeaderless } from './b4/b4-repl-multi-leader-leaderless.ts'
import { lesson as consistentHashing } from './b4/b4-repl-consistent-hashing.ts'
import { lesson as raftLog } from './b4/b4-consensus-raft-log.ts'
import { lesson as coordination } from './b4/b4-consensus-coordination.ts'
import { lesson as twoPhaseCommit } from './b4/b4-dtx-two-phase-commit.ts'
import { lesson as outboxCdc } from './b4/b4-dtx-outbox-cdc.ts'
import { lesson as distributedLocks } from './b4/b4-coord-distributed-locks.ts'
import { lesson as failureDetection } from './b4/b4-coord-failure-detection.ts'
import { lesson as deliverySemantics } from './b4/b4-msg-delivery-semantics.ts'
import { lesson as orderingPartitions } from './b4/b4-msg-ordering-partitions.ts'
import { lesson as inboxDedup } from './b4/b4-msg-inbox-dedup.ts'

// Level B4 remaining lessons (issue #9).
// Import each lesson file (with the .ts extension) and list it here in curriculum order.
export const lessons: Lesson[] = [whyDistributed, failureModels, timeClocks, sessionGuarantees, eventualCrdts, multiLeaderLeaderless, consistentHashing, raftLog, coordination, twoPhaseCommit, outboxCdc, distributedLocks, failureDetection, deliverySemantics, orderingPartitions, inboxDedup]
