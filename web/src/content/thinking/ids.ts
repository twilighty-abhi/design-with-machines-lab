/**
 * The fixed list of Thinking toolkit models: id → name and group. Lessons and stories reference
 * these ids in `thinking.models`; src/content/thinking/models.ts holds the full entry for each.
 * Add ids here first; never rename one (content points at it).
 */
export const thinkingGroupIds = ['systems', 'numbers', 'failure', 'decisions', 'go', 'learning'] as const

export const mentalModelIds = {
  // Seeing the system
  'follow-one-request': { name: 'Follow one request', group: 'systems' },
  'where-is-the-state': { name: 'Where does the state live?', group: 'systems' },
  'find-the-bottleneck': { name: 'Find the bottleneck', group: 'systems' },
  'everything-is-a-queue': { name: 'Everything is a queue', group: 'systems' },
  'read-write-ratio': { name: 'Reads and writes shape the design', group: 'systems' },
  'boundaries-and-contracts': { name: 'Boundaries and contracts', group: 'systems' },
  'data-outlives-code': { name: 'Data outlives code', group: 'systems' },
  // Numbers
  'estimate-first': { name: 'Estimate before you build', group: 'numbers' },
  'first-principles-physics': { name: 'Start from the physics', group: 'numbers' },
  'tails-not-averages': { name: 'Percentiles, not averages', group: 'numbers' },
  'measure-before-optimizing': { name: 'Measure before you optimise', group: 'numbers' },
  // Failure
  'what-if-it-fails': { name: 'Ask what happens when it fails', group: 'failure' },
  'blast-radius': { name: 'Limit the blast radius', group: 'failure' },
  'assume-it-happens-twice': { name: 'Assume it happens twice', group: 'failure' },
  'clocks-lie': { name: 'Clocks lie', group: 'failure' },
  'think-like-an-attacker': { name: 'Think like an attacker', group: 'failure' },
  // Decisions
  'name-the-tradeoff': { name: 'Name what you give up', group: 'decisions' },
  'invariants-first': { name: 'Name the invariant', group: 'decisions' },
  'coordination-is-expensive': { name: 'Coordination is expensive', group: 'decisions' },
  'simplest-thing-then-evolve': { name: 'Simplest thing, then evolve on signals', group: 'decisions' },
  'reversible-decisions': { name: 'One-way and two-way doors', group: 'decisions' },
  'short-feedback-loops': { name: 'Shorten the feedback loop', group: 'decisions' },
  // Go
  'run-it-in-your-head': { name: 'Run the code in your head', group: 'go' },
  'one-owner-per-resource': { name: 'Every resource has one owner', group: 'go' },
  'share-by-communicating': { name: 'Share memory by communicating', group: 'go' },
  'errors-are-values': { name: 'Errors are values', group: 'go' },
  'small-interfaces': { name: 'Small interfaces, concrete types', group: 'go' },
  'zero-value-useful': { name: 'Make the zero value useful', group: 'go' },
  // Learning
  'predict-then-check': { name: 'Predict, then check', group: 'learning' },
  'change-one-thing': { name: 'Change one thing', group: 'learning' },
  'explain-it-simply': { name: 'Explain it simply', group: 'learning' },
} as const

export type MentalModelId = keyof typeof mentalModelIds
