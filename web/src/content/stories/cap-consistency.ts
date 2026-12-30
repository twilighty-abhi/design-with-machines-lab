import type { Scene, SceneEntity, SceneLink, SceneTag, Story } from '../../types/story.ts'

// --- scene helpers (local to this story) -----------------------------------
// Two regions of a Go game backend. Mumbai holds the primary copy of every player's gem
// balance; Frankfurt holds a second copy. Entity ids stay the same in every step.
const regions = (): Record<string, SceneEntity> => ({
  rM: { kind: 'region', x: -7, y: -1, w: 10, h: 21, label: 'Mumbai', sub: 'ap-south' },
  rF: { kind: 'region', x: 7, y: -1, w: 10, h: 21, label: 'Frankfurt', sub: 'eu-central' },
})
const players = (side: 'M' | 'F', extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'users', x: side === 'M' ? -7 : 7, y: -9, count: 6,
  label: side === 'M' ? 'Players in Asia' : 'Players in Europe', ...extra,
})
const api = (side: 'M' | 'F', extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'server', x: side === 'M' ? -7 : 7, y: -1, label: side === 'M' ? 'API Mumbai' : 'API Frankfurt',
  sub: 'Go game API', go: 'http.Server', load: 0.4, ...extra,
})
const copy = (side: 'M' | 'F', tags?: SceneTag[], extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'db', x: side === 'M' ? -7 : 7, y: 7, label: side === 'M' ? 'gems (Mumbai)' : 'gems (Frankfurt)',
  sub: side === 'M' ? 'primary copy' : 'second copy', tags, ...extra,
})
const base = (
  m: { api?: Partial<SceneEntity>; db?: SceneTag[]; dbx?: Partial<SceneEntity> } = {},
  f: { api?: Partial<SceneEntity>; db?: SceneTag[]; dbx?: Partial<SceneEntity> } = {},
): Record<string, SceneEntity> => ({
  ...regions(),
  uM: players('M'),
  uF: players('F'),
  apiM: api('M', m.api),
  apiF: api('F', f.api),
  dbM: copy('M', m.db, m.dbx),
  dbF: copy('F', f.db, f.dbx),
})
const links = (wan: Partial<SceneLink> = {}): Record<string, SceneLink> => ({
  uMa: { from: 'uM', to: 'apiM' },
  uFa: { from: 'uF', to: 'apiF' },
  aM: { from: 'apiM', to: 'dbM' },
  aF: { from: 'apiF', to: 'dbF' },
  wan: { from: 'dbM', to: 'dbF', label: 'WAN', ...wan },
})
const cut = links({ style: 'cut', label: 'partition' })
const reads = (rate = 1.6) => [
  { route: ['uMa', 'aM'], rate, back: true },
  { route: ['uFa', 'aF'], rate, back: true },
]
const syncWrites = (rate = 0.8) => [
  { route: ['uMa', 'aM', 'wan'], kind: 'write' as const, rate, back: true },
  { route: ['uFa', 'aF', 'wan'], kind: 'write' as const, rate, back: true },
]
const normal = (tagM?: SceneTag[], tagF?: SceneTag[]): Scene => ({
  entities: base({ db: tagM }, { db: tagF }),
  links: links(),
  flows: [...reads(), ...syncWrites()],
})

export const story: Story = {
  id: 'cap-consistency',
  part: 'data',
  title: 'CAP & Consistency',
  summary: 'When the network splits, choose between answering and being right, and the shades in between.',
  minutes: 12,
  level: 'intermediate',
  metrics: [
    { id: 'answered', label: 'Requests answered', unit: 'pct', good: 'high' },
    { id: 'stale', label: 'Stale reads', unit: 'pct', good: 'low' },
    { id: 'writeMs', label: 'Write latency', unit: 'ms', good: 'low' },
    { id: 'conflicts', label: 'Conflicting writes', unit: 'count', good: 'low' },
  ],
  legend: ['req', 'res', { kind: 'write', label: 'write / replication' }, { kind: 'heavy', label: 'quorum write' }, 'fail'],
  goals: [
    { text: 'What a network partition does to two copies of your data', step: 1 },
    { text: 'Refusing requests to stay correct, or answering and risking stale data', step: 2 },
    { text: 'Healing after a split: conflicts, last write wins and clocks', step: 4 },
    { text: 'What CAP really says, and the everyday half: PACELC', step: 5 },
    { text: 'Quorums: W + R > N', step: 6 },
    { text: 'Picking consistency per operation, and the models in between', step: 7 },
    { text: 'Measuring lag and conflicts, and rehearsing a partition', step: 9 },
  ],
  steps: [
    {
      short: 'Two copies',
      chapter: 'setup',
      title: 'One balance, two regions',
      body: [
        'Our Go game API runs in Mumbai and Frankfurt so every player gets fast reads from a nearby copy of their **gem balance**. Mumbai holds the primary copy.',
        'Every write is copied to the other region *before* the player sees "done". So both copies always agree, and any read anywhere is correct.',
      ],
      callout: { kind: 'insight', text: 'A second region buys speed for far-away users and survival if one region fails. It also means two copies that must agree.' },
      metrics: { answered: 100, stale: 0, writeMs: 140, conflicts: 0 },
      scene: normal(),
    },
    {
      short: 'Partition',
      chapter: 'problem',
      title: 'The link between regions breaks',
      body: [
        'A fibre cut, a bad router config or an overloaded link: the two regions can no longer talk. Both are healthy and full of players, they just cannot reach each other. This is a **network partition**.',
        'A write in Frankfurt cannot be copied to Mumbai, and a write in Mumbai cannot reach Frankfurt. Each side must decide, on its own, what to do with the next request.',
      ],
      callout: { kind: 'warn', text: 'From inside Frankfurt, "Mumbai is down" and "the link to Mumbai is down" look exactly the same: no answer.' },
      changes: ['− WAN link between regions', '~ Writes wait for a copy that never confirms', '~ Write latency → timeout'],
      metrics: { answered: 70, stale: 0, writeMs: 3000, conflicts: 0 },
      scene: {
        entities: base({ db: [{ text: "can't reach EU", tone: 'red', icon: 'alert' }] }, { db: [{ text: "can't reach Asia", tone: 'red', icon: 'alert' }] }),
        links: cut,
        flows: [
          ...reads(1.2),
          { route: ['uMa', 'aM', 'wan'], kind: 'fail', rate: 0.8 },
          { route: ['uFa', 'aF', 'wan'], kind: 'fail', rate: 0.8 },
        ],
      },
    },
    {
      short: 'Stay right',
      chapter: 'solution',
      predict: { question: 'Frankfurt cannot reach the primary in Mumbai. If it must never show a wrong balance or allow a double spend, what must it do with the next balance request?' },
      title: 'Choice 1: refuse rather than be wrong',
      body: [
        'Mumbai has the primary copy, so it keeps taking writes. Frankfurt knows its copy may now be out of date, so it **refuses** balance reads and writes and tells players to try again shortly.',
        'Nobody ever sees a wrong balance, and nobody can spend the same gems twice. The price: European players get errors until the link heals. This is a **CP** choice: consistent under partition, not fully available.',
      ],
      callout: { kind: 'tip', text: 'Pick this when a wrong answer costs real money: balances, stock counts, seat sales, unique usernames.' },
      changes: ['~ Frankfurt refuses balance requests', '~ Mumbai keeps serving as primary', '~ Answered 70% → 55%'],
      metrics: { answered: 55, stale: 0, writeMs: 12, conflicts: 0 },
      scene: {
        entities: base(
          { db: [{ text: 'primary · serving', tone: 'green', icon: 'check' }] },
          { api: { load: 0.15, tags: [{ text: '503 try later', tone: 'red', icon: 'ban' }] }, db: [{ text: 'may be stale', tone: 'amber', icon: 'lock' }] },
        ),
        links: cut,
        flows: [
          { route: ['uMa', 'aM'], rate: 1.6, back: true },
          { route: ['uMa', 'aM'], kind: 'write', rate: 0.8, back: true },
          { route: ['uFa'], kind: 'fail', rate: 1.6 },
        ],
      },
      go: {
        code: `func (s *Server) spendGems(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), 500*time.Millisecond)
	defer cancel()
	err := s.store.SpendConfirmed(ctx, r.PathValue("player"), 50)
	switch {
	case errors.Is(err, context.DeadlineExceeded):
		// The primary did not confirm in time: refuse, never guess.
		http.Error(w, "try again shortly", http.StatusServiceUnavailable)
	case err != nil:
		http.Error(w, err.Error(), http.StatusConflict)
	default:
		w.WriteHeader(http.StatusNoContent)
	}
}`,
        caption: 'A CP handler in Go: put a deadline on the confirmation and turn "no answer in time" into an honest 503 instead of a guess.',
        lesson: 'b4-dist-cap-consistency',
      },
    },
    {
      short: 'Stay up',
      chapter: 'tradeoff',
      title: 'Choice 2: answer anyway',
      body: [
        'The other option: Frankfurt keeps going on its own. It serves reads from its local copy and accepts writes there too. Every player gets an answer.',
        'But the copies now **diverge**. A European player may see a balance that misses a purchase made in Mumbai a minute ago, and the same player can change their balance on both sides. This is an **AP** choice: available under partition, not consistent.',
      ],
      callout: { kind: 'tip', text: 'Pick this when a brief disagreement is harmless: likes, view counts, "friends online", a shopping cart.' },
      changes: ['~ Frankfurt accepts writes locally', '~ Answered 55% → 100%', '+ Stale reads and conflicting writes'],
      metrics: { answered: 100, stale: 18, writeMs: 10, conflicts: 37 },
      scene: {
        entities: base(
          { db: [{ text: 'v41', tone: 'blue', icon: 'hash' }] },
          { db: [{ text: 'v39 + own writes', tone: 'amber', icon: 'split' }], dbx: { sub: 'now also a leader' } },
        ),
        links: cut,
        flows: [
          ...reads(1.6),
          { route: ['uMa', 'aM'], kind: 'write', rate: 0.8, back: true },
          { route: ['uFa', 'aF'], kind: 'write', rate: 0.8, back: true },
        ],
      },
    },
    {
      short: 'Heal',
      chapter: 'case',
      predict: { question: 'Ravi spent 50 gems in Mumbai at 12:00:04 and got 30 in Frankfurt at 12:00:03, but Frankfurt\'s clock runs 3 s fast. Under last write wins, which change survives?', hint: 'Compare the timestamps each copy actually recorded, not the true times.' },
      title: 'Case: the link returns, so do the conflicts',
      body: [
        'The link heals and the regions swap what they missed. Most changes merge cleanly. But player *Ravi* bought a sword for 50 gems in Mumbai at 12:00:04 while a 30-gem gift landed in Frankfurt at 12:00:03. Both copies changed his balance.',
        'Many stores default to **last write wins**: keep the value with the later timestamp. Frankfurt\'s clock runs 3 s fast, so the gift looks newer and its balance overwrites the purchase. Ravi keeps the sword *and* the gems. The data loss is silent.',
        'Safer merges record *what happened* instead of the final total: "−50" and "+30" combine in any order (a counter **CRDT**). **Version vectors** can also detect that two writes were concurrent so your code decides, instead of a clock.',
      ],
      callout: { kind: 'warn', text: 'Wall clocks on different machines disagree by milliseconds to seconds. "Latest" by timestamp is not the same as "happened last".' },
      changes: ['+ WAN link restored', '~ Copies exchange missed writes', '~ Last write wins drops 9 updates'],
      metrics: { answered: 100, stale: 4, writeMs: 140, conflicts: 9 },
      scene: {
        entities: base(
          { db: [{ text: '12:00:04 −50 sword', tone: 'blue', icon: 'clock' }] },
          { db: [{ text: '12:00:06 +30 gift', tone: 'amber', icon: 'clock' }, { text: 'clock +3 s', tone: 'red', icon: 'alert' }] },
        ),
        links: links({ label: 'syncing' }),
        flows: [...reads(1.2), { route: ['wan'], kind: 'write', rate: 2.5 }],
      },
    },
    {
      short: 'CAP',
      chapter: 'insight',
      title: 'What CAP actually says',
      body: [
        'The **CAP theorem**: when a network partition happens, a replicated system must give up either *consistency* (every read sees the latest write) or *availability* (every request to a working node gets an answer). That is all. It is a statement about behaviour **during a partition**.',
        '"Pick two of three" is misleading: you cannot opt out of partitions, so the real choice is C or A *when one happens*. The rest of the time, CAP says nothing.',
        '**PACELC** fills that gap: if Partitioned, choose A or C; **E**lse, choose **L**atency or **C**onsistency. Our healthy system pays about 130 ms on every write to keep Frankfurt in step. Copying in the background would make writes fast and reads sometimes stale.',
      ],
      callout: { kind: 'insight', text: 'Consistency is never free. Even on a perfect day you pay for it in latency.' },
      changes: ['~ Normal operation again', '~ Each write waits for the far copy'],
      metrics: { answered: 100, stale: 0, writeMs: 140, conflicts: 0 },
      scene: {
        entities: base(
          { db: [{ text: 'P → A or C', tone: 'violet', icon: 'split' }] },
          { db: [{ text: 'else L or C', tone: 'violet', icon: 'timer' }] },
        ),
        links: links({ label: 'sync +130 ms' }),
        flows: [...reads(1.2), ...syncWrites(0.6).map((f) => ({ ...f, speed: 0.5 }))],
      },
    },
    {
      short: 'Quorums',
      chapter: 'technique',
      predict: { question: 'Three copies; a write waits for 2 to confirm and a read asks 2. Can a read miss the latest confirmed write?', hint: 'Can two groups of 2 out of 3 avoid sharing a member?' },
      title: 'Quorums: W + R > N',
      body: [
        'Add a third copy in Singapore. With **N = 3** copies, a write waits for **W** of them to confirm and a read asks **R** of them, keeping the newest version it sees.',
        'If **W + R > N**, every read set overlaps every write set in at least one copy, so a read always meets the latest confirmed write. W = 2, R = 2 survives one lost copy for both. W = 1, R = 1 is fast but may read stale data.',
        'Latency is set by the W-th or R-th fastest reply, not the slowest, so one far or sick copy does not slow every request. Some stores add a *sloppy quorum*: when home copies are unreachable they accept the write on a stand-in node and hand it back later (hinted handoff). That keeps writes available but quietly breaks the overlap guarantee until the hand-back finishes.',
      ],
      callout: { kind: 'tip', text: 'Leaderless stores in the Dynamo style let you tune W and R, sometimes per request. Overlap alone is not full linearizability; edge cases remain around failures and concurrent writes.' },
      changes: ['+ Third copy (Singapore)', '~ Writes wait for 2 of 3', '~ Reads ask 2 of 3'],
      metrics: { answered: 100, stale: 0, writeMs: 70, conflicts: 0 },
      scene: {
        entities: {
          ...base({ db: [{ text: 'v42 ✓', tone: 'green', icon: 'check' }] }, { db: [{ text: 'v41', tone: 'gray' }] }),
          dbS: { kind: 'db', x: 0, y: 15, label: 'gems (Singapore)', sub: 'third copy', state: 'new', tags: [{ text: 'v42 ✓', tone: 'green', icon: 'check' }] },
        },
        links: {
          ...links({ style: 'dashed', label: 'catching up' }),
          mS: { from: 'dbM', to: 'dbS' },
          fS: { from: 'dbF', to: 'dbS' },
        },
        flows: [
          { route: ['uMa', 'aM', 'mS'], kind: 'heavy', rate: 0.8, back: true },
          { route: ['uFa', 'aF', 'fS'], rate: 1.2, back: true },
          { route: ['wan'], kind: 'write', rate: 0.5 },
        ],
      },
      go: {
        code: `func writeQuorum(ctx context.Context, replicas []Replica, v Value, w int) error {
	acks := make(chan error, len(replicas)) // buffered: late replies never block
	for _, r := range replicas {
		go func() { acks <- r.Put(ctx, v) }()
	}
	ok, failed := 0, 0
	for range replicas {
		if err := <-acks; err != nil {
			if failed++; failed > len(replicas)-w {
				break // a quorum is no longer possible
			}
			continue
		}
		if ok++; ok >= w {
			return nil
		}
	}
	return fmt.Errorf("quorum not reached: %d acks, need %d", ok, w)
}`,
        caption: 'Send to every copy at once and return as soon as `w` confirm. The buffered channel lets slow replicas finish without leaking goroutines.',
        lesson: 'b4-dist-replication-quorums',
      },
    },
    {
      short: 'Per operation',
      chapter: 'case',
      title: 'Case: a purchase and a presence dot',
      body: [
        'You do not pick consistency once for the whole system. In our game, **spending gems** uses a quorum write and a quorum read: a double spend costs money.',
        'The green **"friend online"** dot reads whatever the nearest copy says. If it is a few seconds old, nobody is harmed, and the read stays local and fast.',
      ],
      callout: { kind: 'insight', text: 'Ask of every operation: what does a wrong or stale answer cost? Pay for consistency only where the answer is "a lot".' },
      changes: ['~ Purchases: quorum (strong)', '~ Presence: nearest copy (eventual)'],
      metrics: { answered: 100, stale: 2, writeMs: 70, conflicts: 0 },
      scene: {
        entities: {
          ...base(
            { api: { tags: [{ text: 'buy: quorum', tone: 'violet', icon: 'lock' }] } },
            { api: { tags: [{ text: 'presence: local', tone: 'green', icon: 'zap' }] } },
          ),
          dbS: { kind: 'db', x: 0, y: 15, label: 'gems (Singapore)', sub: 'third copy' },
        },
        links: { ...links(), mS: { from: 'dbM', to: 'dbS' }, fS: { from: 'dbF', to: 'dbS' } },
        flows: [
          { route: ['uMa', 'aM', 'mS'], kind: 'heavy', rate: 0.7, back: true },
          { route: ['uFa', 'aF'], rate: 2.4, back: true, speed: 1.6 },
        ],
      },
    },
    {
      short: 'Models',
      chapter: 'technique',
      title: 'Consistency is a spectrum',
      body: [
        'Between "always latest" and "eventually" sit useful middle grounds. Strongest first: **linearizable** (behaves like one copy, in real-time order), **sequential**, **causal** (a reply never appears before the message it answers), then session guarantees like **read-your-writes** and **monotonic reads**, then **eventual**.',
        'Here a European player renames their guild; the write goes to the primary, but the next read hits Frankfurt, which lags 2 s. They see the old name and rename it again. Read-your-writes fixes exactly this: for a few seconds after a write, that player\'s reads go to the primary.',
      ],
      callout: { kind: 'tip', text: 'Many "eventually consistent" products offer read-your-writes per session. For most apps that removes the confusing cases at little cost.' },
      changes: ['~ Replication to Frankfurt now async', '+ Frankfurt lags 2 s', '~ Reads after own write go to primary'],
      metrics: { answered: 100, stale: 3, writeMs: 15, conflicts: 0 },
      scene: {
        entities: base(
          { db: [{ text: 'guild: "Night Owls"', tone: 'green', icon: 'check' }] },
          { db: [{ text: 'lag 2 s', tone: 'amber', icon: 'clock' }, { text: 'old name', tone: 'amber' }], dbx: { state: 'slow' }, api: { tags: [{ text: 'read-your-writes', tone: 'violet', icon: 'user' }] } },
        ),
        links: { ...links({ style: 'dashed', label: 'async' }), fM: { from: 'apiF', to: 'dbM', via: [[0, -1], [0, 7]] } },
        flows: [
          { route: ['uFa', 'fM'], kind: 'write', rate: 0.6, back: true },
          { route: ['uFa', 'fM'], rate: 0.8, back: true },
          { route: ['uFa', 'aF'], rate: 1.2, back: true },
          { route: ['wan'], kind: 'write', rate: 0.6, speed: 0.4 },
        ],
      },
    },
    {
      short: 'Operate it',
      chapter: 'technique',
      title: 'Decide before the split, then rehearse it',
      body: [
        'A partition is the wrong time to choose. Write the choice down per operation (balances refuse, presence answers, chat queues locally) and make it the code path, not an on-call judgement at 3 a.m. Then measure the things that tell you it is happening: **replication lag** per copy, **cross-region error and timeout rates**, **conflicts merged** per minute, and the share of requests refused.',
        'Then rehearse. In staging, and later in a careful production drill, block traffic between regions and watch: does Frankfurt really refuse spends, does it recover on its own when the link returns, do the dashboards show it? Also read your database\'s documentation for what its defaults promise; "consistent" in one product\'s docs is not the same word in another, and independent partition tests have often found the defaults weaker than people assumed.',
      ],
      callout: { kind: 'warn', text: 'A failure detector is a timeout. Too short and a slow link looks like a partition, flipping the system into refusing requests; too long and you serve stale data for longer. Tune it from measured latency, not a guess.' },
      changes: ['+ Monitoring: lag, conflicts, refusals', '+ Partition drill in staging', '~ Choice per operation in code'],
      metrics: { answered: 55, stale: 0, writeMs: 12, conflicts: 0 },
      scene: {
        entities: {
          ...base(
            { db: [{ text: 'lag 0 s', tone: 'green', icon: 'activity' }] },
            { api: { tags: [{ text: 'spends refused', tone: 'amber', icon: 'ban' }] }, db: [{ text: 'lag 41 s', tone: 'red', icon: 'clock' }] },
          ),
          mon: { kind: 'monitor', x: 0, y: -16, label: 'Dashboards', sub: 'lag · conflicts · 503s', state: 'new', tags: [{ text: 'drill running', tone: 'violet', icon: 'flag' }] },
        },
        links: {
          ...links({ style: 'cut', label: 'drill: blocked' }),
          mM: { from: 'mon', to: 'apiM', via: [[-3, -16], [-3, -1]] },
          mF: { from: 'mon', to: 'apiF', via: [[3, -16], [3, -1]] },
        },
        flows: [
          { route: ['uMa', 'aM'], kind: 'write', rate: 0.8, back: true },
          { route: ['uFa', 'aF'], rate: 1.2, back: true },
          { route: [['mM', 'mF']], pick: 'rr', kind: 'req', rate: 0.8, bounce: true },
        ],
      },
    },
    {
      short: 'Recap',
      chapter: 'recap',
      title: 'Recap',
      body: [
        'Copies of data in different places must agree, and networks split. During a partition you choose: refuse some requests and stay correct (CP) or answer everything and reconcile later (AP). The rest of the time, PACELC reminds you that consistency costs latency.',
        'Healing needs a merge rule better than trusting clocks; quorums with W + R > N tune the trade-off; and the right answer differs per operation, decided in advance and rehearsed. How do a group of machines agree on who the primary is in the first place? That is the next story: **Consensus & Leaders**.',
      ],
      metrics: { answered: 100, stale: 0, writeMs: 140, conflicts: 0 },
      scene: normal([{ text: 'CP for balances', tone: 'violet', icon: 'lock' }], [{ text: 'AP for presence', tone: 'green', icon: 'zap' }]),
    },
  ],
  lessons: ['b4-dist-cap-consistency', 'b4-dist-replication-quorums', 'b4-cons-eventual-crdts', 'b4-fund-time-clocks', 'b4-repl-multi-leader-leaderless', 'l7-distributed-consistency'],
  goTakeaway:
    'In Go the CAP choice shows up as a deadline and an error path. Every call to another copy takes a `context.Context` with a timeout, and you decide what a timeout means: a CP handler returns 503 and changes nothing, an AP handler writes locally and records the change for later merging. Quorum reads and writes are a fan-out of goroutines into a buffered channel that returns after W or R replies. And because `time.Now()` on two machines never agrees exactly, conflict resolution should compare version numbers or merge operations, not timestamps.',
  thinking: {
    model: 'Two copies can only agree by talking, and talking can fail. So for every operation, decide in advance what a copy does when it cannot reach the others: wait or refuse (stay right), or answer alone and reconcile later (stay up). The cost of a wrong answer decides which.',
    questions: [
      'Where do the copies live, and how long does it take them to talk on a normal day?',
      'For this operation, what does a stale or conflicting answer cost: money, trust, or nothing?',
      'If a copy cannot reach the others, should it refuse, or answer and merge later?',
      'If writes can conflict, what is the merge rule, and does it depend on clocks?',
      'How will we know a partition or heavy lag is happening right now?',
    ],
    approach: [
      'List the operations and rate each by the cost of a wrong answer.',
      'For high-cost operations require a single leader or a quorum, and accept refusals during a split.',
      'For low-cost ones read locally and replicate in the background.',
      'Pick a merge rule that does not trust wall clocks (operations, CRDTs, version vectors, or app logic).',
      'Add lag, conflict and refusal metrics, then rehearse a partition before production does it for you.',
    ],
    rulesOfThumb: [
      'Partitions are not optional; the real choice is what to do during one.',
      'Even with no partition, stronger consistency costs latency (PACELC).',
      'W + R > N gives overlap; W = R = majority is the common safe default.',
      'Last write wins by timestamp silently loses data unless losing it is truly acceptable.',
      'Read-your-writes removes most user-visible confusion for little cost.',
    ],
    misconceptions: [
      { myth: 'CAP means pick any two of consistency, availability and partition tolerance.', reality: 'You cannot opt out of partitions. CAP only says that during one you give up consistency or availability.' },
      { myth: 'A database is either CP or AP.', reality: 'Many let you choose per request or per table, and their behaviour depends on configuration. Choose per operation.' },
    ],
    models: ['name-the-tradeoff', 'what-if-it-fails', 'clocks-lie'],
  },
  modelNote: 'A conceptual model: latencies, percentages and conflict counts are illustrative, replication is shown slowed down, and real databases differ in exactly how they behave during a partition.',
}
