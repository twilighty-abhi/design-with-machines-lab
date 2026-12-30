import type { SceneEntity, SceneLink, SceneTag, Story } from '../../types/story.ts'

// --- scene helpers (local to this story) -----------------------------------
// A three-node config store written in Go (think a tiny etcd) that also decides which node
// runs the nightly payout job. Node ids n1..n3 stay stable so roles and logs animate.
type Role = 'leader' | 'follower' | 'candidate'
const roleTag = (role: Role, term: number): SceneTag => ({
  text: `${role} · term ${term}`,
  tone: role === 'leader' ? 'green' : role === 'candidate' ? 'amber' : 'gray',
  icon: role === 'leader' ? 'flag' : role === 'candidate' ? 'hourglass' : undefined,
})
const pos: Record<string, [number, number]> = { n1: [-7, 0], n2: [7, 0], n3: [0, 6], n4: [-7, 11], n5: [7, 11] }
const node = (id: string, role: Role, term: number, log: string, extra: Partial<SceneEntity> = {}, more: SceneTag[] = []): SceneEntity => ({
  kind: 'server', x: pos[id][0], y: pos[id][1], label: `Node ${id.slice(1)}`, sub: log, go: 'raft.Node',
  load: role === 'leader' ? 0.45 : 0.2, tags: [roleTag(role, term), ...more], ...extra,
})
const clients = (): Record<string, SceneEntity> => ({
  cW: { kind: 'users', x: -8, y: -8, count: 4, label: 'Clients west' },
  cE: { kind: 'users', x: 8, y: -8, count: 4, label: 'Clients east' },
})
const mesh = (extra: Record<string, Partial<SceneLink>> = {}): Record<string, SceneLink> => ({
  c12: { from: 'n1', to: 'n2', ...extra.c12 },
  c13: { from: 'n1', to: 'n3', ...extra.c13 },
  c23: { from: 'n2', to: 'n3', ...extra.c23 },
})
const toN1 = { wl: { from: 'cW', to: 'n1' }, el: { from: 'cE', to: 'n1', via: [[8, -4], [-7, -4]] as [number, number][] } }
const toN2 = { w2: { from: 'cW', to: 'n2', via: [[-8, -4], [7, -4]] as [number, number][] }, e2: { from: 'cE', to: 'n2' } }
const isolatedN1 = { c12: { style: 'cut' as const, label: 'partition' }, c13: { style: 'cut' as const } }
const beats = (links: string[], rate = 0.6) => links.map((l) => ({ route: [l], kind: 'ping' as const, bounce: true, rate }))

export const story: Story = {
  id: 'consensus-leaders',
  part: 'data',
  title: 'Consensus & Leaders',
  summary: 'How a group of machines agrees on one leader and one log, even when some of them fail.',
  minutes: 13,
  level: 'advanced',
  metrics: [
    { id: 'leaders', label: 'Acting leaders', unit: 'none' },
    { id: 'term', label: 'Term', unit: 'none' },
    { id: 'writesOk', label: 'Writes committed', unit: 'pct', good: 'high' },
    { id: 'writeMs', label: 'Write latency', unit: 'ms', good: 'low' },
  ],
  legend: [
    'req', 'res',
    { kind: 'write', label: 'log entry' },
    { kind: 'ping', label: 'heartbeat' },
    { kind: 'msg', label: 'vote request' },
    'fail',
  ],
  goals: [
    { text: 'Why failover by timeout alone creates two leaders', step: 1 },
    { text: 'Majority quorums, and why any two majorities overlap', step: 2 },
    { text: 'Raft terms, randomised timeouts and elections', step: 3 },
    { text: 'When a log entry counts as committed', step: 4 },
    { text: 'How many nodes a cluster needs: 2f + 1', step: 6 },
    { text: 'Fencing tokens stop a paused leader from doing damage', step: 8 },
    { text: 'What consensus costs, and how to run a cluster in production', step: 9 },
  ],
  steps: [
    {
      short: 'One leader',
      chapter: 'setup',
      title: 'Three nodes, one in charge',
      body: [
        'Our Go config store runs on three nodes. One is the **leader**: it takes every write, appends it to its log and sends it to the two **followers**. The leader also runs the nightly payout job, so the job runs once, not three times.',
        'The leader sends a small **heartbeat** every 50 ms or so. Followers that keep hearing it stay calm.',
      ],
      callout: { kind: 'insight', text: 'A crashed node, a slow node and a node behind a broken cable look identical from outside: silence.' },
      metrics: { leaders: '1', term: 1, writesOk: 100, writeMs: 8 },
      scene: {
        entities: { ...clients(), n1: node('n1', 'leader', 1, 'log 1–4'), n2: node('n2', 'follower', 1, 'log 1–4'), n3: node('n3', 'follower', 1, 'log 1–4') },
        links: { ...toN1, ...mesh() },
        flows: [
          { route: ['wl', ['c12', 'c13']], pick: 'rr', kind: 'write', rate: 0.8, back: true },
          { route: ['el'], rate: 0.8, back: true },
          ...beats(['c12', 'c13']),
        ],
      },
    },
    {
      short: 'Split brain',
      chapter: 'problem',
      title: 'Two leaders at once',
      body: [
        'A switch fails and Node 1 is cut off. Node 2 stops hearing heartbeats, waits for its timeout and, following a naive rule, **promotes itself**. But Node 1 is alive and still believes it leads.',
        'Now clients in the west write `payouts.enabled = false` to Node 1, while clients in the east write `true` to Node 2. Both say "saved". This is **split brain**: two leaders, two diverging histories, and tonight two payout runs.',
      ],
      callout: { kind: 'warn', text: 'A timeout tells you a node is unreachable. It can never tell you the node is dead.' },
      changes: ['− Node 1 cut off from the others', '+ Node 2 promotes itself', '~ Both leaders accept writes'],
      metrics: { leaders: '2', term: '1 / 1', writesOk: 100, writeMs: 6 },
      scene: {
        entities: {
          ...clients(),
          n1: node('n1', 'leader', 1, 'log 1–4 · 5: false', { state: 'hot' }, [{ text: 'thinks it leads', tone: 'red', icon: 'alert' }]),
          n2: node('n2', 'leader', 1, 'log 1–4 · 5: true', { state: 'hot' }, [{ text: 'self-promoted', tone: 'red', icon: 'alert' }]),
          n3: node('n3', 'follower', 1, 'log 1–4 · 5: true'),
        },
        links: { wl: toN1.wl, e2: toN2.e2, ...mesh(isolatedN1) },
        flows: [
          { route: ['wl'], kind: 'write', rate: 0.9, back: true },
          { route: ['e2', 'c23'], kind: 'write', rate: 0.9, back: true },
        ],
      },
    },
    {
      short: 'Majority',
      chapter: 'solution',
      title: 'Nothing counts without a majority',
      body: [
        'The fix is one rule: a node may lead, and a write may count, only with the agreement of a **majority** of the cluster. With three nodes, that is two.',
        'Any two majorities of the same cluster share at least one node, so two groups can never both win. Node 1 can only count itself, 1 of 3, so it refuses writes. Nodes 2 and 3 make 2 of 3 and carry on.',
      ],
      callout: { kind: 'insight', text: 'This is CAP in action: the minority side gives up availability so the data stays consistent.' },
      changes: ['+ Majority rule for leading and committing', '~ Node 1 refuses writes (1 of 3)', '~ West clients get errors'],
      metrics: { leaders: '1', term: 2, writesOk: 50, writeMs: 9 },
      scene: {
        entities: {
          ...clients(),
          n1: node('n1', 'leader', 1, 'log 1–4', { state: 'off' }, [{ text: '1 of 3 · refusing', tone: 'red', icon: 'ban' }]),
          n2: node('n2', 'leader', 2, 'log 1–4 · 5'),
          n3: node('n3', 'follower', 2, 'log 1–4 · 5'),
        },
        links: { wl: toN1.wl, e2: toN2.e2, ...mesh(isolatedN1) },
        flows: [
          { route: ['wl'], kind: 'fail', rate: 0.9 },
          { route: ['e2', 'c23'], kind: 'write', rate: 0.9, back: true },
          ...beats(['c23']),
        ],
      },
    },
    {
      short: 'Election',
      chapter: 'technique',
      title: 'How a leader is elected',
      body: [
        'This is **Raft**, the consensus algorithm behind etcd and many Go systems. Time is split into numbered **terms**. Each follower has an election timeout picked at random, for example between 150 and 300 ms. Whoever times out first becomes a **candidate**: it adds one to the term, votes for itself and asks the others for votes.',
        'Each node gives one vote per term, and only to a candidate whose log is at least as up to date as its own. A majority of votes makes a leader. If the vote splits, nobody wins, timers restart at new random values and the next term usually settles it.',
      ],
      callout: { kind: 'tip', text: 'The randomness is the trick: it makes it unlikely that two nodes stand for election at the same moment.' },
      changes: ['~ Node 2 times out first', '~ Term 1 → 2', '+ Vote requests to Node 1 and Node 3', '~ Node 3 votes for Node 2'],
      metrics: { leaders: '0', term: 2, writesOk: 0, writeMs: 300 },
      scene: {
        entities: {
          ...clients(),
          n1: node('n1', 'leader', 1, 'log 1–4', { state: 'off' }, [{ text: 'unreachable', tone: 'gray', icon: 'ban' }]),
          n2: node('n2', 'candidate', 2, 'log 1–4', {}, [{ text: 'votes 2 of 3', tone: 'green', icon: 'check' }]),
          n3: node('n3', 'follower', 2, 'log 1–4', {}, [{ text: 'voted for Node 2', tone: 'blue', icon: 'check' }]),
        },
        links: { ...mesh({ c12: { from: 'n2', to: 'n1', style: 'cut', label: 'partition' }, c13: { style: 'cut' } }) },
        flows: [
          { route: ['c23'], kind: 'msg', rate: 0.8, back: true },
          { route: ['c12'], kind: 'fail', rate: 0.6 },
        ],
      },
      go: {
        code: `func (n *Node) follow(ctx context.Context) {
	for {
		timeout := 150*time.Millisecond + rand.N(150*time.Millisecond)
		select {
		case <-n.heartbeats:
			// The leader is alive: start a fresh wait.
		case <-time.After(timeout):
			n.startElection() // term++, vote for self, ask the others
			return
		case <-ctx.Done():
			return
		}
	}
}`,
        caption: 'A follower in Go is a `select` loop: a heartbeat resets the wait, silence for a random `math/rand/v2` duration starts an election.',
        lesson: 'b4-dist-consensus-election',
      },
    },
    {
      short: 'Commit',
      chapter: 'technique',
      title: 'A write commits on a majority',
      body: [
        'A client writes to the leader. The leader appends the entry to its log and sends it to the followers. As soon as a **majority** has stored it on disk, the entry is **committed**: it can never be lost or replaced. Only then does the leader apply it and answer the client.',
        'Every node applies committed entries in the same order, so every node ends in the same state. This is a **replicated state machine**, the idea underneath leader election, distributed locks and config stores.',
      ],
      callout: { kind: 'tip', text: 'Node 1 is still cut off, and it does not matter: 2 of 3 is enough to commit.' },
      changes: ['~ Node 2 leads term 2', '+ Entry 5 stored on Node 2 and Node 3', '~ Entry 5 committed (2 of 3)'],
      metrics: { leaders: '1', term: 2, writesOk: 50, writeMs: 9 },
      scene: {
        entities: {
          ...clients(),
          n1: node('n1', 'leader', 1, 'log 1–4 · 5′ unconfirmed', { state: 'off' }, [{ text: 'cannot commit', tone: 'gray', icon: 'ban' }]),
          n2: node('n2', 'leader', 2, 'log 1–5 · commit 5'),
          n3: node('n3', 'follower', 2, 'log 1–5'),
        },
        links: { wl: toN1.wl, e2: toN2.e2, ...mesh(isolatedN1) },
        flows: [
          { route: ['e2', 'c23'], kind: 'write', rate: 1.2, back: true },
          { route: ['wl'], kind: 'fail', rate: 0.5 },
        ],
      },
      go: {
        code: `// commitIndex returns the highest log index stored on a majority of nodes.
// match[i] is the last index node i has stored (the leader included).
func commitIndex(match []int) int {
	sorted := slices.Clone(match)
	slices.Sort(sorted)
	return sorted[(len(sorted)-1)/2]
}`,
        caption: 'Sort what each node has stored and take the median: everything up to it lives on a majority. Real Raft also requires that entry to come from the current term.',
        lesson: 'b4-consensus-raft-log',
      },
    },
    {
      short: 'Heal',
      chapter: 'case',
      title: 'The old leader steps down',
      predict: {
        question: 'Node 1 comes back holding an entry 5′ that only it ever stored. Is that entry kept or thrown away?',
        hint: 'Did 5′ ever reach a majority? Was anyone told it was saved?',
      },
      body: [
        'The switch is fixed. Node 1 receives a message stamped **term 2**, sees it is behind and immediately becomes a follower. Terms work as a logical clock: nobody compares wall-clock times, only term numbers.',
        'Node 1 had an entry the west clients wrote during the split. It never reached a majority, so it was never committed, and the new leader overwrites it. Those clients were never told "saved", so nothing promised was lost; they retry.',
      ],
      callout: { kind: 'warn', text: 'A client that timed out does not know if its write committed. Make writes safe to retry, for example with a request id.' },
      changes: ['+ Network healed', '~ Node 1: leader → follower', '− Uncommitted entry 5′ discarded', '~ Node 1 catches up to log 1–5'],
      metrics: { leaders: '1', term: 2, writesOk: 100, writeMs: 9 },
      scene: {
        entities: {
          ...clients(),
          n1: node('n1', 'follower', 2, 'log 1–5 · caught up', { state: 'new' }),
          n2: node('n2', 'leader', 2, 'log 1–5'),
          n3: node('n3', 'follower', 2, 'log 1–5'),
        },
        links: { ...toN2, ...mesh({ c12: { from: 'n2', to: 'n1' } }) },
        flows: [
          { route: ['w2', ['c12', 'c23']], pick: 'rr', kind: 'write', rate: 0.6, back: true },
          { route: ['e2', ['c12', 'c23']], pick: 'rr', kind: 'write', rate: 0.6, back: true },
          ...beats(['c12', 'c23'], 0.5),
        ],
      },
    },
    {
      short: 'How many',
      chapter: 'tradeoff',
      title: 'How many nodes?',
      predict: {
        question: 'A three-node cluster survives one failure. How many failures does a four-node cluster survive?',
        hint: 'Work out the majority of four first.',
      },
      body: [
        'To survive **f** failed nodes you need **2f + 1**: three nodes survive one failure, five survive two. Four nodes still survive only one (a majority of four is three), so odd sizes are the norm.',
        'Spread the nodes across three zones so losing a whole zone still leaves a majority. But every write waits for more acknowledgements as the cluster grows: bigger clusters are more fault tolerant, not faster.',
      ],
      callout: { kind: 'tip', text: 'Three or five voting nodes is typical. Extra read capacity is better added with non-voting members or caches.' },
      changes: ['+ Node 4 and Node 5', '~ Majority 2 → 3', '~ Survives 2 failures instead of 1', '~ Write latency 9 → 12 ms'],
      metrics: { leaders: '1', term: 2, writesOk: 100, writeMs: 12 },
      scene: {
        entities: {
          ...clients(),
          n1: node('n1', 'follower', 2, 'zone a'),
          n2: node('n2', 'leader', 2, 'zone b'),
          n3: node('n3', 'follower', 2, 'zone c'),
          n4: node('n4', 'follower', 2, 'zone a', { state: 'new' }),
          n5: node('n5', 'follower', 2, 'zone b', { state: 'new' }),
        },
        links: { ...toN2, ...mesh(), c24: { from: 'n2', to: 'n4', via: [[7, 8], [-7, 8]] }, c25: { from: 'n2', to: 'n5' } },
        flows: [
          { route: ['e2', ['c12', 'c23', 'c24', 'c25']], pick: 'rr', kind: 'write', rate: 1.2, back: true },
          ...beats(['c24', 'c25'], 0.5),
        ],
      },
    },
    {
      short: 'Paused leader',
      chapter: 'case',
      title: 'Case: the leader that froze',
      predict: {
        question: 'The leader\'s VM freezes for 20 s, longer than the election timeout. What does it do in the first millisecond after it wakes?',
        hint: 'From inside the process, how much time has passed?',
      },
      body: [
        'Back to three nodes. Node 2 leads term 2 and starts tonight\'s payout run. Then its virtual machine is frozen for 20 s by a live migration. No heartbeats go out, Node 1 wins an election for **term 3** and, correctly, starts the payout run itself.',
        'Node 2 wakes up mid-function. From inside, no time has passed: it still believes it leads and writes its half-finished payout batch to the ledger. Two runs, two payouts.',
      ],
      callout: { kind: 'warn', text: 'A process cannot notice that it was paused. "I checked a moment ago that I lead" is never proof that you still do.' },
      changes: ['− Node 4 and Node 5 (back to three)', '~ Node 2 frozen for 20 s', '+ Node 1 elected for term 3', '~ Both nodes write payouts'],
      metrics: { leaders: '2', term: '2 / 3', writesOk: 100, writeMs: 9 },
      scene: {
        entities: {
          n1: node('n1', 'leader', 3, 'running payouts'),
          n2: node('n2', 'leader', 2, 'woke after 20 s', { state: 'slow' }, [{ text: 'still thinks it leads', tone: 'red', icon: 'alert' }]),
          n3: node('n3', 'follower', 3, 'voted for Node 1'),
          ledger: { kind: 'db', x: 0, y: -8, label: 'Payout ledger', sub: 'bank transfers', state: 'hot', tags: [{ text: 'paid twice', tone: 'red', icon: 'alert' }] },
        },
        links: { ...mesh(), l1: { from: 'n1', to: 'ledger' }, l2: { from: 'n2', to: 'ledger' } },
        flows: [
          { route: ['l1'], kind: 'write', rate: 0.8, back: true },
          { route: ['l2'], kind: 'write', rate: 0.8, back: true },
          ...beats(['c13']),
        ],
      },
    },
    {
      short: 'Fencing',
      chapter: 'solution',
      title: 'Fencing tokens',
      body: [
        'Give every leadership (or lock) a number that only goes up. In Raft the term number works: Node 1 writes with **token 3**, Node 2 with token 2.',
        'The ledger remembers the highest token it has seen and **refuses anything lower**. Node 2\'s late write bounces, Node 2 learns it is stale and steps down. The protected resource does the checking, because only it sees both writers.',
      ],
      callout: { kind: 'insight', text: 'The same goes for distributed locks: a lock service must hand out increasing tokens, and the resource must check them. A lock that only says "it is yours" is not safe.' },
      changes: ['+ Token on every ledger write', '~ Ledger rejects token 2 (highest is 3)', '~ Node 2 steps down'],
      metrics: { leaders: '1', term: 3, writesOk: 100, writeMs: 9 },
      scene: {
        entities: {
          n1: node('n1', 'leader', 3, 'payouts · token 3'),
          n2: node('n2', 'follower', 3, 'token 2 refused'),
          n3: node('n3', 'follower', 3, 'log 1–7'),
          ledger: { kind: 'db', x: 0, y: -8, label: 'Payout ledger', sub: 'bank transfers', tags: [{ text: 'highest token: 3', tone: 'green', icon: 'shield' }] },
        },
        links: { ...mesh(), l1: { from: 'n1', to: 'ledger' }, l2: { from: 'n2', to: 'ledger', fail: 1 } },
        flows: [
          { route: ['l1'], kind: 'write', rate: 0.8, back: true },
          { route: ['l2'], kind: 'write', rate: 0.5 },
          ...beats(['c12', 'c13']),
        ],
      },
      go: {
        code: `var ErrStaleToken = errors.New("stale fencing token")

type Ledger struct {
	mu      sync.Mutex
	highest uint64
}

// Write runs apply only if token is the newest leadership seen so far.
func (l *Ledger) Write(token uint64, apply func() error) error {
	l.mu.Lock()
	defer l.mu.Unlock()
	if token < l.highest {
		return ErrStaleToken
	}
	l.highest = token
	return apply()
}`,
        caption: 'The check and the write happen under one mutex, so no late writer can slip in between. In a real database the same check is a `WHERE token >= $1` on the update.',
        lesson: 'b4-coord-distributed-locks',
      },
    },
    {
      short: 'Costs',
      chapter: 'tradeoff',
      title: 'What consensus costs',
      body: [
        'Correctness is paid for in three currencies. **Latency**: every write waits for a majority round trip plus a disk flush. In one data center that is a millisecond or two; spread the three nodes over three regions and it becomes tens of milliseconds on *every* write. **Throughput**: all writes funnel through one leader, so one machine caps the cluster. **Availability**: with no majority there are no writes at all, by design, and each election pauses writes for roughly an election timeout plus a round trip.',
        'Running one is its own job. Give nodes fast, dedicated disks, because a slow `fsync` on the leader looks like a dead leader and triggers needless elections. Change membership one node at a time, take regular snapshots so the log does not grow for ever, back up the snapshots, and alert on **leader changes per hour**, **fsync latency** and **proposals failed**. A healthy cluster changes leader rarely; frequent elections are a symptom, not a feature.',
      ],
      callout: { kind: 'warn', text: 'Tune the election timeout well above the worst network round trip plus disk flush. Too short and a slow disk causes leader flapping; too long and real failures take longer to heal.' },
      changes: ['~ What-if: one node per region', '~ Write latency 9 → 80 ms', '+ Alerts: leader changes, fsync p99', '+ Snapshots and backups'],
      metrics: { leaders: '1', term: 3, writesOk: 100, writeMs: 80 },
      scene: {
        entities: {
          n1: node('n1', 'leader', 3, 'us-east · fsync 2 ms'),
          n2: node('n2', 'follower', 3, 'eu-west', { state: 'slow' }, [{ text: '~70 ms away', tone: 'amber', icon: 'clock' }]),
          n3: node('n3', 'follower', 3, 'ap-south', { state: 'slow' }, [{ text: '~90 ms away', tone: 'amber', icon: 'clock' }]),
          mon: { kind: 'monitor', x: 0, y: -8, label: 'Cluster metrics', sub: 'leader changes · fsync', tags: [{ text: '0 elections today', tone: 'green', icon: 'activity' }] },
        },
        links: { ...mesh({ c12: { label: '70 ms' }, c13: { label: '90 ms' } }), m1: { from: 'n1', to: 'mon', style: 'dashed' } },
        flows: [
          { route: [['c12', 'c13']], pick: 'rr', kind: 'write', rate: 0.8, back: true, speed: 0.5 },
          { route: ['m1'], kind: 'ping', rate: 0.4 },
        ],
      },
    },
    {
      short: 'In practice',
      chapter: 'insight',
      title: 'Use it, do not write it',
      body: [
        'Consensus is easy to get subtly wrong, so you almost always *use* it: **etcd** (Raft; it stores all Kubernetes state), **ZooKeeper** (its own protocol, ZAB) and **Consul** (Raft). Your Go services ask them for leases, locks and config.',
        'Much else leans on it: Kafka elects its controllers with a Raft quorum, and databases such as CockroachDB run Raft inside every range of data. Given the costs of the last step, spend consensus on small, critical decisions: who leads, who holds a lock, the current config. Not on every page view.',
      ],
      callout: { kind: 'tip', text: 'Kubernetes controllers elect a leader with a Lease object: whoever holds it renews it, and the others wait for it to expire.' },
      changes: ['+ Payout workers use the store for a lease', '~ The cluster stores small, critical data'],
      metrics: { leaders: '1', term: 3, writesOk: 100, writeMs: 9 },
      scene: {
        entities: {
          wA: { kind: 'worker', x: -8, y: -8, label: 'Payout worker A', go: 'goroutine', tags: [{ text: 'holds lease', tone: 'green', icon: 'key' }] },
          wB: { kind: 'worker', x: 8, y: -8, label: 'Payout worker B', go: 'goroutine', state: 'off', tags: [{ text: 'waiting', tone: 'gray', icon: 'hourglass' }] },
          n1: node('n1', 'leader', 3, 'etcd-style store'),
          n2: node('n2', 'follower', 3, 'etcd-style store'),
          n3: node('n3', 'follower', 3, 'etcd-style store'),
        },
        links: { ...mesh(), a1: { from: 'wA', to: 'n1' }, b1: { from: 'wB', to: 'n1', via: [[8, -4], [-7, -4]], style: 'dashed' } },
        flows: [
          { route: ['a1'], kind: 'ping', bounce: true, rate: 0.6 },
          { route: ['b1'], rate: 0.3, back: true },
          { route: ['c12'], kind: 'write', rate: 0.4 },
          ...beats(['c13']),
        ],
      },
    },
    {
      short: 'Recap',
      chapter: 'recap',
      title: 'Recap',
      body: [
        'Timeouts cannot tell dead from slow, so failover by timeout alone creates two leaders. Requiring a majority fixes it because majorities overlap. Raft adds terms, random election timers, one vote per term and a log that commits on a majority. Odd cluster sizes across zones survive failures, and fencing tokens stop a leader that froze.',
        'It costs a majority round trip per write and stops writes without a majority, so you use etcd or ZooKeeper for the small, critical facts and fence everything else. Consensus keeps *one* system agreeing. Changing several rows correctly inside one database is the next story: **Transactions & Isolation**.',
      ],
      metrics: { leaders: '1', term: 3, writesOk: 100, writeMs: 9 },
      scene: {
        entities: { ...clients(), n1: node('n1', 'leader', 3, 'log 1–7'), n2: node('n2', 'follower', 3, 'log 1–7'), n3: node('n3', 'follower', 3, 'log 1–7') },
        links: { ...toN1, ...mesh() },
        flows: [
          { route: ['wl', ['c12', 'c13']], pick: 'rr', kind: 'write', rate: 0.8, back: true },
          { route: ['el'], rate: 0.8, back: true },
          ...beats(['c12', 'c13']),
        ],
      },
    },
  ],
  lessons: ['b4-dist-consensus-election', 'b4-consensus-raft-log', 'b4-consensus-coordination', 'b4-coord-distributed-locks', 'b4-dist-replication-quorums'],
  goTakeaway:
    'Go is the language of much consensus infrastructure (etcd, Consul and the raft libraries behind them), and the patterns show up in its idioms: a follower is a `select` over a heartbeat channel and a randomised `time.After`, replication is a goroutine per peer feeding acknowledgements back on a channel, and commit is a little arithmetic over match indexes. In application code you rarely build any of this: you take a lease or run an election through a client library, keep the term or lease number as a fencing token, and pass it on every write so the resource can refuse a stale leader.',
  thinking: {
    model: 'Silence is ambiguous, so never act on a guess alone: let a **majority** decide, give every decision a number that only goes up, and make the thing being protected check that number.',
    questions: [
      'What must never happen twice or diverge here: two leaders, two lock holders, two payout runs?',
      'Who decides that a node is dead, and what happens if they are wrong?',
      'How many failures must the cluster survive, and in how many zones?',
      'When a write returns OK, how many nodes have it on disk?',
      'Can a paused or partitioned old leader still touch a shared resource, and what stops it?',
    ],
    approach: [
      'Name the invariant (one leader per term, one payout run per night).',
      'Assume every timeout can be wrong: the node may be slow, paused or cut off, not dead.',
      'Require a majority for leading and committing, and size the cluster as 2f + 1 across zones.',
      'Follow an old leader through a pause or partition and check every write it can still make.',
      'Fence each protected resource with the term or lease number, and make client retries idempotent.',
      'Budget the latency and alert on elections and fsync latency before you go live.',
    ],
    rulesOfThumb: [
      'Use etcd, ZooKeeper or Consul; do not implement consensus yourself unless that is your product.',
      'Three voting nodes for most systems, five when you must survive two failures or a zone plus maintenance.',
      'Keep only small, critical data in the consensus store: leaders, locks, config, membership.',
      'A lock or lease without a fencing token is a hint, not a guarantee.',
    ],
    misconceptions: [
      { myth: 'If the leader stops sending heartbeats, it is dead.', reality: 'It may be paused, slow or partitioned and still believe it leads; only a majority decision plus fencing makes failover safe.' },
      { myth: 'More nodes make a consensus cluster faster.', reality: 'More nodes add fault tolerance but every write waits for a bigger majority, so writes get slower, not faster.' },
    ],
    models: ['what-if-it-fails', 'clocks-lie', 'coordination-is-expensive'],
  },
  modelNote: 'A conceptual model: timings, latencies and log sizes are illustrative, elections and pauses are slowed down so they can be followed, and Raft details such as log matching and snapshots are simplified.',
}
