import type { Scene, SceneEntity, SceneLink, Story } from '../../types/story.ts'

// --- scene helpers (local to this story) -----------------------------------
const app = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'server', x: 0, y: -8, label: 'shop-api', sub: 'Go service', go: '*sql.DB', load: 0.4, ...extra,
})
const primary = (load: number, extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'db', x: 0, y: -1, label: 'Primary', sub: 'orders · takes writes', load, ...extra,
})
const replica = (x: number, label: string, load: number, extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'replica', x, y: 5, label, sub: 'read-only copy', load, ...extra,
})

const links = (extra: Record<string, Partial<SceneLink>> = {}): Record<string, SceneLink> => ({
  ap: { from: 'app', to: 'primary', label: 'writes', ...extra.ap },
  pa: { from: 'primary', to: 'ra', style: 'dashed', label: 'WAL stream', ...extra.pa },
  pb: { from: 'primary', to: 'rb', style: 'dashed', ...extra.pb },
  aa: { from: 'app', to: 'ra', via: [[-7, -8]], label: 'reads', ...extra.aa },
  ab: { from: 'app', to: 'rb', via: [[7, -8]], ...extra.ab },
})
const split = (ra: Partial<SceneEntity> = {}, rb: Partial<SceneEntity> = {}, p: Partial<SceneEntity> = {}): Scene => ({
  entities: { app: app(), primary: primary(0.3, p), ra: replica(-7, 'Replica A', 0.45, ra), rb: replica(7, 'Replica B', 0.45, rb) },
  links: links(),
  flows: [
    { route: ['ap'], kind: 'write', rate: 1, back: true },
    { route: [['aa', 'ab']], pick: 'rr', rate: 3.5, back: true },
    { route: [['pa', 'pb']], pick: 'rr', kind: 'write', rate: 2 },
  ],
})

export const story: Story = {
  id: 'replication',
  part: 'data',
  title: 'Replication',
  summary: 'Copies of the data on more machines: read replicas, lag, failover and reading your own writes.',
  minutes: 12,
  level: 'intermediate',
  metrics: [
    { id: 'pload', label: 'Primary load', unit: 'pct', good: 'low' },
    { id: 'readcap', label: 'Read capacity', unit: 'rps', good: 'high' },
    { id: 'lag', label: 'Replica lag', unit: 'ms', good: 'low' },
    { id: 'wlat', label: 'Write latency', unit: 'ms', good: 'low' },
  ],
  legend: ['req', 'res', { kind: 'write', label: 'write / replicated change' }, { kind: 'mine', label: 'the request we follow' }, { kind: 'ping', label: 'heartbeat' }, 'fail'],
  goals: [
    { text: 'How a primary streams its changes to replicas', step: 1 },
    { text: 'Scaling reads by sending them to replicas', step: 2 },
    { text: 'Replication lag and reading your own writes', step: 3 },
    { text: 'Synchronous versus asynchronous replication', step: 5 },
    { text: 'Failover, lost writes and split brain', step: 7 },
    { text: 'Why replicas are not backups', step: 9 },
  ],
  steps: [
    {
      short: 'One box',
      chapter: 'problem',
      title: 'One database does everything',
      body: [
        'Our Go shop runs on one PostgreSQL server. Every product page, cart and order history is a read; every checkout is a write. It sits at 88% CPU, and about 20 of every 21 queries are reads.',
        'It is also a single point of failure. If this one machine dies, the whole shop is down until someone restores it.',
      ],
      callout: { kind: 'insight', text: 'Most apps read far more than they write. That imbalance is what makes replication pay off.' },
      metrics: { pload: 88, readcap: 10000, lag: '—', wlat: 6 },
      scene: {
        entities: {
          app: app({ load: 0.6 }),
          primary: primary(0.88, { state: 'hot', sub: 'reads + writes', tags: [{ text: 'single copy', tone: 'red', icon: 'alert' }] }),
          ra: replica(-7, 'Replica A', 0, { state: 'ghost', sub: 'not yet' }),
          rb: replica(7, 'Replica B', 0, { state: 'ghost', sub: 'not yet' }),
        },
        links: { ap: { from: 'app', to: 'primary', label: 'everything' } },
        flows: [{ route: ['ap'], pattern: ['req', 'req', 'req', 'write'], rate: 4.5, back: true }],
      },
    },
    {
      short: 'Replicas',
      chapter: 'solution',
      title: 'Copy every change to followers',
      body: [
        'Add two **replicas** (also called followers or standbys). The **primary** still takes every write. It records each change in its write-ahead log, and streams that log to the replicas, which replay it and end up with the same data.',
        'Some databases ship the physical log (PostgreSQL streaming replication does); others ship logical row changes, such as MySQL\'s row-based binlog. Either way the replicas follow one ordered stream of changes.',
      ],
      callout: { kind: 'tip', text: 'Replicating whole SQL statements is fragile: `NOW()` or `RANDOM()` give a different answer on each machine. Shipping the resulting changes avoids that.' },
      changes: ['+ Replica A and Replica B', '+ WAL stream from the primary', '~ Reads still go to the primary'],
      metrics: { pload: 88, readcap: 10000, lag: 20, wlat: 6 },
      scene: {
        entities: { app: app({ load: 0.6 }), primary: primary(0.88, { state: 'hot' }), ra: replica(-7, 'Replica A', 0.1, { state: 'new' }), rb: replica(7, 'Replica B', 0.1, { state: 'new' }) },
        links: links({ aa: { style: 'off' }, ab: { style: 'off' } }),
        flows: [
          { route: ['ap'], pattern: ['req', 'req', 'req', 'write'], rate: 4.5, back: true },
          { route: [['pa', 'pb']], pick: 'rr', kind: 'write', rate: 2 },
        ],
      },
    },
    {
      short: 'Split reads',
      chapter: 'technique',
      title: 'Writes to the primary, reads to replicas',
      predict: {
        question: 'Two replicas now take all the reads. Would adding a third replica make checkouts faster?',
        hint: 'Ask which machine every checkout still has to go through.',
      },
      body: [
        'Now `shop-api` keeps two connection pools: writes go to the primary, reads are spread across the replicas. The primary drops to 30% and read capacity triples.',
        'Need more reads? Add another replica. This does nothing for writes, though: every write still goes through one primary.',
        'Watch what else runs on a replica. A 20-minute finance report on a replica that also serves product pages makes those pages slow, and a long query can clash with replay: PostgreSQL then either cancels the query or holds back replay, so the replica falls behind (`max_standby_streaming_delay` picks which, and for how long).',
      ],
      callout: { kind: 'tip', text: 'Give heavy reports their own replica that the app never reads from, so a 20-minute query cannot slow down product pages.' },
      changes: ['~ Reads routed to replicas', '~ Primary load 88% → 30%', '~ Read capacity 10k/s → 30k/s'],
      metrics: { pload: 30, readcap: 30000, lag: 20, wlat: 5 },
      scene: split(),
      go: {
        code: `type Store struct {
	primary  *sql.DB
	replicas []*sql.DB
	next     atomic.Uint64
}

// reader spreads reads over the replicas.
func (s *Store) reader() *sql.DB {
	n := s.next.Add(1)
	return s.replicas[n%uint64(len(s.replicas))]
}

func (s *Store) Order(ctx context.Context, id int64) (Order, error) {
	var o Order
	err := s.reader().QueryRowContext(ctx,
		"SELECT id, status FROM orders WHERE id = $1", id,
	).Scan(&o.ID, &o.Status)
	return o, err
}`,
        caption: 'Each `*sql.DB` is its own pool. Writes and transactions use `s.primary`; plain reads take a replica in turn.',
        lesson: 'b3-scale-read-replicas',
      },
    },
    {
      short: 'Lag',
      chapter: 'problem',
      title: 'Replicas run behind',
      predict: {
        question: 'Priya saves a new address, and the reload is served by a replica 4 seconds behind. What does she see?',
      },
      body: [
        'Replication here is **asynchronous**: the primary confirms the write first and ships it a moment later. Usually that moment is milliseconds. During a bulk import tonight, Replica B is 4 seconds behind.',
        'Priya changes her delivery address and the page reloads. The read lands on Replica B, which has not seen the change yet, so she sees the old address and assumes the save failed. She changes it again.',
      ],
      callout: { kind: 'warn', text: 'Lag has no fixed upper bound. Measure it (in PostgreSQL, `replay_lag` in `pg_stat_replication`), alert on it, and take a replica out of the read pool while it is too far behind.' },
      changes: ['~ Bulk import on the primary', '~ Replica B lag 20 ms → 4 s', '− Users read stale data'],
      metrics: { pload: 45, readcap: 30000, lag: 4000, wlat: 5 },
      scene: {
        ...split({}, { state: 'slow', tags: [{ text: 'lag 4 s', tone: 'amber', icon: 'clock' }] }, { load: 0.45 }),
        flows: [
          { route: ['ap'], kind: 'mine', rate: 0.6, back: true },
          { route: ['ab'], kind: 'mine', rate: 0.6, back: true },
          { route: [['pa', 'pb']], pick: 'rr', kind: 'write', rate: 2, speed: 0.5 },
        ],
      },
    },
    {
      short: 'Own writes',
      chapter: 'technique',
      title: 'Read your own writes',
      body: [
        'Users forgive seeing someone else\'s change late. They do not forgive losing their own. **Read-your-writes** consistency fixes exactly that: for a few seconds after a user writes, send that user\'s reads to the primary. Everyone else keeps using replicas.',
        'A more precise version remembers the log position of the user\'s last write and reads from any replica that has replayed past it, falling back to the primary otherwise.',
      ],
      callout: { kind: 'tip', text: 'A related guarantee is **monotonic reads**: pin each user to one replica so a refresh never shows older data than the last one did.' },
      changes: ['+ Recent writers read from the primary', '~ Priya sees her new address', '~ Other reads stay on replicas'],
      metrics: { pload: 34, readcap: 30000, lag: 4000, wlat: 5 },
      scene: {
        ...split({}, { state: 'slow', tags: [{ text: 'lag 4 s', tone: 'amber', icon: 'clock' }] }, { load: 0.34, tags: [{ text: 'recent writers', icon: 'user' }] }),
        flows: [
          { route: ['ap'], kind: 'mine', rate: 0.8, back: true },
          { route: [['aa', 'ab']], pick: 'rr', rate: 3, back: true },
          { route: [['pa', 'pb']], pick: 'rr', kind: 'write', rate: 2, speed: 0.5 },
        ],
      },
      go: {
        code: `const pinFor = 5 * time.Second

// markWrite is called after a successful write.
func markWrite(w http.ResponseWriter) {
	http.SetCookie(w, &http.Cookie{
		Name: "wrote", Value: "1", Path: "/",
		MaxAge: int(pinFor.Seconds()), HttpOnly: true,
	})
}

// dbFor sends a recent writer's reads to the primary.
func (s *Store) dbFor(r *http.Request) *sql.DB {
	if _, err := r.Cookie("wrote"); err == nil {
		return s.primary
	}
	return s.reader()
}`,
        caption: 'The browser forgets the cookie after five seconds, which ends the pin. If lag can exceed the pin window, compare log positions instead.',
        lesson: 'b4-cons-session-guarantees',
      },
    },
    {
      short: 'Sync or async',
      chapter: 'tradeoff',
      title: 'Wait for a copy, or not?',
      body: [
        'With **synchronous** replication the primary waits until a replica confirms it has the change before saying "saved". That replica can never be behind on committed data, so promoting it loses nothing. The cost is a network round trip on every commit, and if that replica stops answering, writes stall.',
        'A common middle ground: one synchronous replica for safety, the rest asynchronous for speed, and the database switches the sync role to another replica if the first one fails.',
      ],
      callout: { kind: 'insight', text: 'Fully asynchronous means fast writes and a small window of acknowledged writes that a crash can lose. Decide whether your data can accept that.' },
      changes: ['~ Replica A: synchronous', '~ Replica B: asynchronous', '~ Write latency 5 ms → 8 ms'],
      metrics: { pload: 32, readcap: 30000, lag: 30, wlat: 8 },
      scene: {
        entities: {
          app: app(),
          primary: primary(0.32),
          ra: replica(-7, 'Replica A', 0.45, { tags: [{ text: 'sync', tone: 'green', icon: 'lock' }] }),
          rb: replica(7, 'Replica B', 0.45, { tags: [{ text: 'async', tone: 'gray' }] }),
        },
        links: links({ pa: { style: 'solid', label: 'wait for ack' } }),
        flows: [
          { route: ['ap'], kind: 'write', rate: 1, back: true },
          { route: ['pa'], kind: 'write', rate: 1, back: true },
          { route: ['pb'], kind: 'write', rate: 1 },
          { route: [['aa', 'ab']], pick: 'rr', rate: 3, back: true },
        ],
      },
    },
    {
      short: 'Primary dies',
      chapter: 'problem',
      title: 'The primary crashes',
      predict: {
        question: 'The primary is gone but both replicas are healthy. Which requests still work, and which fail?',
      },
      body: [
        'At 02:14 the primary\'s disk controller fails. Product pages still load, because the replicas have the data. But every checkout, sign-up and address change now fails.',
      ],
      callout: { kind: 'warn', text: 'Replicas keep reads alive. Writes need a new primary.' },
      changes: ['− Primary down', '~ Reads still served', '− Writes fail'],
      metrics: { pload: 0, readcap: 30000, lag: '—', wlat: '—' },
      scene: {
        entities: {
          app: app(),
          primary: primary(0, { state: 'down', tags: [{ text: 'down', tone: 'red', icon: 'alert' }] }),
          ra: replica(-7, 'Replica A', 0.5),
          rb: replica(7, 'Replica B', 0.5),
        },
        links: links({ pa: { style: 'off' }, pb: { style: 'off' } }),
        flows: [
          { route: ['ap'], kind: 'fail', rate: 1.2 },
          { route: [['aa', 'ab']], pick: 'rr', rate: 3, back: true },
        ],
      },
    },
    {
      short: 'Failover',
      chapter: 'solution',
      title: 'Failover: promote a replica',
      body: [
        'A watcher sends heartbeats to the primary. After several misses in a row it declares the primary dead, promotes the most caught-up replica (A, the synchronous one), points `shop-api` at it, and tells B to follow A. A new replica is built to restore the spare.',
        'Two risks. If the dead primary had acknowledged writes that no replica received, they are gone. And the timeout is a guess: too long means minutes of failed writes, too short means a busy-but-alive primary gets replaced for nothing.',
        'The app has to find the new primary too: through a proxy, a cluster endpoint or a DNS name with a short TTL. In-flight writes fail during the switch, so clients retry, and the writes must be safe to retry. Rehearse the whole thing on purpose and time it; a failover nobody has run is a hope, not a plan.',
      ],
      callout: { kind: 'tip', text: 'Managed databases and tools such as Patroni automate this, using a consensus store to decide who the primary is.' },
      changes: ['+ Heartbeat watcher', '~ Replica A promoted to primary', '~ Replica B follows A', '+ New replica C'],
      metrics: { pload: 40, readcap: 20000, lag: 30, wlat: 6 },
      scene: {
        entities: {
          app: app(),
          primary: primary(0, { state: 'ghost', label: 'Old primary', tags: [{ text: 'fenced', tone: 'gray', icon: 'ban' }] }),
          ra: replica(-7, 'Replica A', 0.55, { kind: 'db', sub: 'new primary', tags: [{ text: 'promoted', tone: 'green', icon: 'flag' }] }),
          rb: replica(7, 'Replica B', 0.5),
          rc: { kind: 'replica', x: -7, y: 11, label: 'Replica C', sub: 'catching up', state: 'new', load: 0.1 },
        },
        links: {
          aa: { from: 'app', to: 'ra', via: [[-7, -8]], label: 'writes + reads' },
          ab: { from: 'app', to: 'rb', via: [[7, -8]], label: 'reads' },
          ap: { from: 'app', to: 'primary', style: 'beat' },
          arb: { from: 'ra', to: 'rb', style: 'dashed', label: 'WAL stream' },
          arc: { from: 'ra', to: 'rc', style: 'dashed' },
        },
        flows: [
          { route: ['aa'], pattern: ['write', 'req', 'req'], rate: 2, back: true },
          { route: ['ab'], rate: 2, back: true },
          { route: [['arb', 'arc']], pick: 'rr', kind: 'write', rate: 1.6 },
          { route: ['ap'], kind: 'ping', rate: 0.5, bounce: true },
        ],
      },
      go: {
        code: `func watch(ctx context.Context, primary *sql.DB, promote func()) {
	t := time.NewTicker(2 * time.Second)
	defer t.Stop()
	misses := 0
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
		}
		pctx, cancel := context.WithTimeout(ctx, time.Second)
		err := primary.PingContext(pctx)
		cancel()
		if err == nil {
			misses = 0
			continue
		}
		misses++
		if misses == 3 { // about 6 s of silence
			promote()
			return
		}
	}
}`,
        caption: 'The detection half of failover. A single watcher like this can itself be wrong or partitioned, which is why real setups decide by majority vote.',
        lesson: 'b4-coord-failure-detection',
      },
    },
    {
      short: 'Split brain',
      chapter: 'case',
      title: 'Case: the old primary wakes up',
      body: [
        'The "dead" primary was only cut off by a network fault. It comes back still believing it is the primary, and a `shop-api` instance with a stale config sends it checkouts. Now two machines accept writes for the same orders: **split brain**. Their histories diverge and cannot simply be merged.',
        'The cure is **fencing**: before promoting A, make sure the old primary cannot accept writes, by cutting it off or by stamping every leadership with an increasing term number that storage and clients check.',
      ],
      callout: { kind: 'warn', text: 'Never let two nodes believe they lead at once. Deciding leadership safely is the job of consensus, covered in **Consensus & Leaders**.' },
      changes: ['~ Old primary reconnects', '− Two primaries accept writes', '+ Fencing with a term number'],
      metrics: { pload: 40, readcap: 20000, lag: '—', wlat: 6 },
      scene: {
        entities: {
          app: app({ tags: [{ text: 'stale config', tone: 'amber', icon: 'alert' }] }),
          primary: primary(0.3, { state: 'hot', label: 'Old primary', sub: 'term 7', tags: [{ text: 'thinks it leads', tone: 'red', icon: 'alert' }] }),
          ra: replica(-7, 'Replica A', 0.55, { kind: 'db', sub: 'primary · term 8', tags: [{ text: 'leader', tone: 'green', icon: 'flag' }] }),
          rb: replica(7, 'Replica B', 0.5),
        },
        links: {
          aa: { from: 'app', to: 'ra', via: [[-7, -8]], label: 'writes' },
          ap: { from: 'app', to: 'primary', label: 'writes', fail: 0.5 },
          arb: { from: 'ra', to: 'rb', style: 'dashed' },
        },
        flows: [
          { route: ['aa'], kind: 'write', rate: 1.5, back: true },
          { route: ['ap'], kind: 'write', rate: 1.5 },
          { route: ['arb'], kind: 'write', rate: 1.2 },
        ],
      },
    },
    {
      short: 'Not backups',
      chapter: 'case',
      title: 'Case: a bad write copies perfectly',
      predict: {
        question: 'A migration runs an UPDATE with no WHERE clause on the primary. What happens on the replicas?',
      },
      body: [
        'A migration ships with a bug and runs `UPDATE orders SET status = \'cancelled\'` without a `WHERE`. The primary obeys, and replication faithfully copies the damage to every replica in milliseconds.',
        'Replicas protect against a machine failing, not against a wrong write. For that you need **backups**: a regular base snapshot plus the archived log, which together can restore the database to a chosen moment just before the mistake (point-in-time recovery).',
      ],
      callout: { kind: 'tip', text: 'Test restores on a schedule and time them. Some databases can also keep a deliberately delayed replica as an extra safety net.' },
      changes: ['− Bad UPDATE replicated everywhere', '+ Base backups + log archive', '~ Point-in-time restore'],
      metrics: { pload: 35, readcap: 30000, lag: 30, wlat: 6 },
      scene: {
        entities: {
          app: app({ tags: [{ text: 'bad migration', tone: 'red', icon: 'bug' }] }),
          primary: primary(0.35),
          ra: replica(-7, 'Replica A', 0.45, { tags: [{ text: 'same damage', tone: 'red', icon: 'alert' }] }),
          rb: replica(7, 'Replica B', 0.45, { tags: [{ text: 'same damage', tone: 'red', icon: 'alert' }] }),
          backup: { kind: 'storage', x: 9, y: -1, label: 'Backups', sub: 'snapshots + WAL archive', tags: [{ text: 'restore to 09:41', tone: 'green', icon: 'undo' }] },
        },
        links: { ...links(), pk: { from: 'primary', to: 'backup', style: 'dashed', label: 'archive' } },
        flows: [
          { route: ['ap'], kind: 'fail', rate: 1 },
          { route: [['pa', 'pb']], pick: 'rr', kind: 'fail', rate: 1.6 },
          { route: ['pk'], kind: 'write', rate: 0.6 },
        ],
      },
    },
    {
      short: 'Topologies',
      chapter: 'insight',
      title: 'One leader, many leaders, or none',
      body: [
        'Everything so far was **single-leader**: one writer, many readers, one order of changes. It is simple and is what most SQL databases do.',
        '**Multi-leader** puts a writable primary in each region so writes stay local, at the price of conflicts when two regions change the same row. **Leaderless** stores, in the Dynamo style, write to several replicas and read from several; with N copies, a write quorum W and a read quorum R where W + R > N, every read overlaps the latest successful write.',
      ],
      callout: { kind: 'tip', text: 'Stay single-leader until a concrete need, such as low-latency writes in several regions, makes conflict handling worth it.' },
      changes: ['~ Back to single-leader', '~ Other topologies for other needs'],
      metrics: { pload: 30, readcap: 30000, lag: 20, wlat: 5 },
      scene: split(),
    },
    {
      short: 'Recap',
      chapter: 'recap',
      title: 'Recap',
      body: [
        'A primary streams its log to replicas. Reads scale by adding replicas; writes do not. Asynchronous replicas lag, so route a user\'s reads to the primary right after they write. Synchronous replication removes data loss on failover at the cost of slower, stall-prone writes. Failover needs reliable detection and fencing to avoid split brain, and none of it replaces backups.',
        'When writes or data outgrow one primary, the data itself must be split. That is the next story: **Sharding**.',
      ],
      metrics: { pload: 30, readcap: 30000, lag: 20, wlat: 5 },
      scene: split(),
    },
  ],
  lessons: ['b3-db-replication-sharding', 'b3-scale-read-replicas', 'b4-dist-replication-quorums', 'b4-cons-session-guarantees', 'b7-res-redundancy-failover', 'b4-repl-multi-leader-leaderless'],
  goTakeaway:
    'In Go, replication shows up as more than one `*sql.DB`: a primary pool for writes and transactions, and one pool per replica (or one pool behind a read endpoint) for plain reads. Make the routing explicit in a small store type rather than scattering it through handlers, pass `context.Context` so slow replicas time out, and treat "which database may this read use?" as a consistency decision: a recent writer, a read inside a transaction or a read that feeds a write all belong on the primary.',
  modelNote: 'A conceptual model: load, lag and latency numbers are illustrative, replication is shown as discrete packets rather than a continuous stream, and failover and fencing happen instantly here.',
  thinking: {
    model: 'A replica is a copy that is always a little in the past. Replication buys read capacity and survival of a dead machine, and every design choice is about how far in the past a reader may be and what is lost when the primary dies.',
    questions: [
      'What is the read-to-write ratio, and is the pain reads, writes or availability?',
      'Which reads must see the latest write, and which can be a few seconds old?',
      'When the primary dies, how many acknowledged writes may be lost: none, or a little?',
      'Who decides the primary is dead, and what stops the old one from taking writes?',
      'What protects us from a bad write, since replication copies it everywhere?',
    ],
    approach: [
      'Measure the read/write split; replicas only help if reads dominate.',
      'Sort reads into "must be fresh" (after a user\'s own write, inside a transaction) and "may be stale"; route the first to the primary.',
      'Choose synchronous or asynchronous per copy by asking how much loss on failover the business accepts.',
      'Write down failover: detection, promotion, fencing the old primary, and how clients find the new one.',
      'Add backups with point-in-time recovery, and test a restore.',
    ],
    rulesOfThumb: [
      'Replicas scale reads, never writes.',
      'Assume every asynchronous replica can be seconds behind under load; design screens for it.',
      'A failover you have not rehearsed will not go as planned.',
      'Replicas are not backups: test restores on a schedule.',
    ],
    misconceptions: [
      { myth: 'Replication lag is a few milliseconds, so it never matters.', reality: 'Usually it is, but bulk writes, long queries or a slow link push it to seconds or minutes, exactly when people notice.' },
      { myth: 'With replicas I have a backup.', reality: 'A wrong UPDATE is replicated within milliseconds. Only snapshots plus an archived log can undo it.' },
    ],
    models: ['read-write-ratio', 'what-if-it-fails', 'where-is-the-state'],
  },
}
