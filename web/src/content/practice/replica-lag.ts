import type { Incident } from '../../types/practice.ts'
import type { Scene, SceneEntity, SceneFlow, SceneLink } from '../../types/story.ts'

// A freelancer marketplace: profiles are edited rarely and viewed constantly.
// Writes go to the Postgres primary; reads go to two async replicas.
type E = Partial<SceneEntity>

const author = (x: E = {}): SceneEntity => ({ kind: 'user', x: 0, y: -11, label: 'Freelancer', sub: 'edits their profile', ...x })
const api = (x: E = {}): SceneEntity => ({ kind: 'server', x: 0, y: -4, label: 'profiles API', sub: 'Go service', go: 'http.Server', load: 0.35, ...x })
const primary = (load: number, x: E = {}): SceneEntity => ({ kind: 'db', x: -9, y: 6, label: 'primary', sub: 'all writes', load, ...x })
const replica = (n: number, rx: number, ry: number, load: number, x: E = {}): SceneEntity => ({
  kind: 'replica', x: rx, y: ry, label: `replica ${n}`, sub: 'async', load, ...x,
})

interface Opts {
  author?: E
  primary?: E
  pLoad?: number
  r1?: E
  r2?: E
  rLoad?: number
  /** share of the author's own reads that come back stale (drawn as failures) */
  stale?: number
  /** reads go to the primary instead of the replicas */
  readsToPrimary?: boolean
  repStyle?: 'dashed' | 'solid'
  repLabel?: string
  extra?: { entities?: Record<string, SceneEntity>; links?: Record<string, SceneLink>; flows?: SceneFlow[] }
}

const scene = (o: Opts): Scene => ({
  entities: {
    author: author(o.author),
    api: api(),
    primary: primary(o.pLoad ?? 0.45, o.primary),
    r1: replica(1, 4, 3, o.rLoad ?? 0.5, o.r1),
    r2: replica(2, 9, 8, o.rLoad ?? 0.5, o.r2),
    ...o.extra?.entities,
  },
  links: {
    ua: { from: 'author', to: 'api' },
    ap: { from: 'api', to: 'primary' },
    ar1: { from: 'api', to: 'r1', fail: o.stale ?? 0, style: o.readsToPrimary ? 'off' : 'solid' },
    ar2: { from: 'api', to: 'r2', via: [[9, -4]], fail: o.stale ?? 0, style: o.readsToPrimary ? 'off' : 'solid' },
    rep1: { from: 'primary', to: 'r1', style: o.repStyle ?? 'dashed', label: o.repLabel ?? 'async' },
    rep2: { from: 'primary', to: 'r2', style: o.repStyle ?? 'dashed', via: [[-9, 12], [9, 12]] },
    ...o.extra?.links,
  },
  flows: [
    { route: ['ua', 'ap'], rate: 0.6, kind: 'write' },
    o.readsToPrimary
      ? { route: ['ua', 'ap'], rate: 3, back: true, kind: 'slow' }
      : { route: ['ua', ['ar1', 'ar2']], pick: 'rr', rate: 3, back: true },
    { route: ['rep1'], rate: 0.6, kind: 'write', speed: 0.4 },
    { route: ['rep2'], rate: 0.6, kind: 'write', speed: 0.4 },
    ...(o.extra?.flows ?? []),
  ],
})

const lagging: Opts = {
  author: { tags: [{ text: 'old bio shown', tone: 'red', icon: 'alert' }] },
  r1: { state: 'slow', tags: [{ text: 'lag 3 s', tone: 'amber', icon: 'clock' }] },
  r2: { state: 'slow', tags: [{ text: 'lag 4 s', tone: 'amber', icon: 'clock' }] },
  stale: 0.3,
}

export const item: Incident = {
  id: 'replica-lag',
  kind: 'incident',
  title: 'I saved it. Where did it go?',
  blurb: 'Freelancers save their profile, the page reloads, and the old text is back. Support tickets pile up every evening.',
  part: 'data',
  level: 'intermediate',
  minutes: 4,
  legend: ['req', 'res', { kind: 'write', label: 'write or replication' }, { kind: 'slow', label: 'read on the primary' }, { kind: 'mine', label: 'the writer\'s own read' }, { kind: 'fail', label: 'stale read' }],
  gauges: [
    { key: 'stale', label: 'Saves that look lost' },
    { key: 'pcpu', label: 'Primary CPU' },
    { key: 'save', label: 'Save p95' },
    { key: 'read', label: 'Page load p95' },
  ],
  brief: [
    'A freelancer marketplace runs on Postgres: one primary takes every write, and two **asynchronous** read replicas serve every read. About 92% of queries are reads. When a freelancer saves their profile, the Go handler writes to the primary and redirects to the profile page, which reads from a replica.',
    'Replica lag is usually under 100 ms. Between 18:00 and 20:00 a reporting job runs and lag climbs to **3–4 seconds**. In those hours about 7% of saves are followed by a page showing the old text. People save again, or file a ticket saying the site loses their work. Visitors browsing other people\'s profiles have not noticed anything.',
  ],
  ask: 'How do you make saves stick?',
  start: {
    scene: scene(lagging),
    values: { stale: ['7% at peak', 'bad'], pcpu: ['45%', 'good'], save: ['35 ms', 'good'], read: ['22 ms', 'good'] },
  },
  options: [
    {
      text: 'Send every read to the primary',
      verdict: 'bad',
      title: 'No stale reads, and no headroom either',
      why: [
        'The primary now serves the 92% of traffic that the replicas used to, and it would need about two and a half times its CPU to keep up. It saturates, and every query slows down, writes included.',
        'The replicas sit idle while you pay for them. You fixed a problem that hits one person for a few seconds by taking away the read scaling that every visitor depends on.',
      ],
      scene: scene({
        primary: { state: 'hot', tags: [{ text: 'every read + write', tone: 'red', icon: 'alert' }, { text: 'CPU 100%', tone: 'red', icon: 'gauge' }] },
        pLoad: 1,
        r1: { state: 'off', tags: [{ text: 'idle', tone: 'gray' }] },
        r2: { state: 'off', tags: [{ text: 'idle', tone: 'gray' }] },
        rLoad: 0.03,
        readsToPrimary: true,
      }),
      values: { stale: ['0%', 'good'], pcpu: ['100%', 'bad'], save: ['480 ms', 'bad'], read: ['410 ms', 'bad'] },
      see: { story: 'replication', step: 2 },
    },
    {
      text: 'Make replication synchronous to both replicas',
      verdict: 'bad',
      title: 'Every save now waits for the slowest replica',
      why: [
        'To guarantee a replica can show the change, the commit has to wait until both replicas have *applied* it (in Postgres, `synchronous_commit = remote_apply`; the weaker settings only wait for the change to be received or flushed, and a read can still be stale). During the reporting job, applying takes seconds, so every save takes seconds.',
        'It is also fragile: if either replica is down or slow, writes stall for everyone. You made all writes slower and less available to fix a read that matters to one person.',
      ],
      scene: scene({
        primary: { tags: [{ text: 'waits for both', tone: 'amber', icon: 'hourglass' }] },
        r1: { tags: [{ text: 'sync: remote_apply', tone: 'violet', icon: 'lock' }] },
        r2: { state: 'slow', tags: [{ text: 'slow apply', tone: 'amber', icon: 'clock' }] },
        author: { tags: [{ text: 'save spinner 2.6 s', tone: 'amber', icon: 'hourglass' }] },
        repStyle: 'solid',
        repLabel: 'sync',
      }),
      values: { stale: ['0%', 'good'], pcpu: ['47%', 'good'], save: ['2.6 s at peak', 'bad'], read: ['22 ms', 'good'] },
      see: { story: 'replication', step: 5 },
    },
    {
      text: 'Write the new profile into Redis on save and read profiles from Redis first',
      verdict: 'bad',
      title: 'Now the old text can stick for ten minutes',
      why: [
        'The profile page looks right more often, but the search results, the "my profile" sidebar and the review pages still read from replicas, so freelancers still see old text there.',
        'Worse, there is a race: a visitor misses the cache during the lag, reads the old profile from a replica, and writes it into Redis *after* the save did. The stale copy now serves everyone until the 10-minute TTL expires. A cache fixes speed, not consistency.',
      ],
      scene: scene({
        ...lagging,
        stale: 0.2,
        extra: {
          entities: { cache: { kind: 'cache', x: -9, y: -6, label: 'Redis', sub: 'profiles, 10 min TTL', state: 'new', tags: [{ text: 'old copy refilled', tone: 'red', icon: 'refresh' }] } },
          links: { ac: { from: 'api', to: 'cache' } },
          flows: [{ route: ['ac'], rate: 1.2, back: true }],
        },
      }),
      values: { stale: ['4%, some for 10 min', 'bad'], pcpu: ['44%', 'good'], save: ['38 ms', 'good'], read: ['18 ms', 'good'] },
      see: { story: 'caching', step: 3 },
    },
    {
      text: 'For 10 seconds after a user writes, send that user\'s reads to the primary (read-your-writes)',
      verdict: 'best',
      title: 'That is the fix: the writer reads the primary, everyone else reads replicas',
      why: [
        'Only the person who just saved needs to see the change at once. On a successful write the handler sets a short-lived cookie with the write time, and for the next 10 seconds that user\'s reads go to the primary. Everyone else, and the same user later, still reads replicas.',
        'Those few seconds of reads from recent writers add about 3% to the primary\'s load. Stale saves drop to almost nothing; the rest happen only when lag passes 10 seconds, so alert when replica lag goes over 5 seconds. A stricter version stores the primary\'s WAL position at write time and uses a replica only once it has replayed past it.',
      ],
      scene: {
        entities: {
          author: author({ tags: [{ text: 'sees own save', tone: 'green', icon: 'check' }] }),
          api: api({ tags: [{ text: 'recent writer → primary', tone: 'violet', icon: 'split' }] }),
          primary: primary(0.48),
          r1: replica(1, 4, 3, 0.5, { tags: [{ text: 'lag 3 s', tone: 'amber', icon: 'clock' }] }),
          r2: replica(2, 9, 8, 0.5, { tags: [{ text: 'lag 4 s', tone: 'amber', icon: 'clock' }] }),
          visitors: { kind: 'users', x: 12, y: -10, count: 6, label: 'Visitors', sub: 'browsing profiles' },
        },
        links: {
          ua: { from: 'author', to: 'api' },
          va: { from: 'visitors', to: 'api' },
          ap: { from: 'api', to: 'primary' },
          ar1: { from: 'api', to: 'r1' },
          ar2: { from: 'api', to: 'r2', via: [[9, -4]] },
          rep1: { from: 'primary', to: 'r1', style: 'dashed', label: 'async' },
          rep2: { from: 'primary', to: 'r2', style: 'dashed', via: [[-9, 12], [9, 12]] },
        },
        flows: [
          { route: ['ua', 'ap'], rate: 0.6, kind: 'write' },
          { route: ['ua', 'ap'], rate: 0.6, kind: 'mine', back: true },
          { route: ['va', ['ar1', 'ar2']], pick: 'rr', rate: 3, back: true },
          { route: ['rep1'], rate: 0.6, kind: 'write', speed: 0.4 },
          { route: ['rep2'], rate: 0.6, kind: 'write', speed: 0.4 },
        ],
      },
      values: { stale: ['0.02%', 'good'], pcpu: ['48%', 'good'], save: ['35 ms', 'good'], read: ['22 ms', 'good'] },
      see: { story: 'replication', step: 4 },
      go: {
        code: `const recentWrite = 10 * time.Second

// After a successful save: remember when this user last wrote.
func markWrite(w http.ResponseWriter) {
	http.SetCookie(w, &http.Cookie{
		Name: "lw", Value: strconv.FormatInt(time.Now().UnixMilli(), 10),
		Path: "/", MaxAge: 10, HttpOnly: true, Secure: true,
	})
}

// dbFor sends a recent writer's reads to the primary, everyone else to a replica.
func (s *Server) dbFor(r *http.Request) *sql.DB {
	if c, err := r.Cookie("lw"); err == nil {
		ms, err := strconv.ParseInt(c.Value, 10, 64)
		if err == nil && time.Since(time.UnixMilli(ms)) < recentWrite {
			return s.primary
		}
	}
	return s.replicas.Next()
}`,
        caption: 'Read-your-writes with a cookie: no shared state, no change to the database. The window must be longer than the worst lag you alert on.',
        lesson: 'b4-cons-session-guarantees',
      },
    },
  ],
  thinking: [
    'Who sees the stale data: everyone, or only the person who just wrote?',
    'How far behind are the replicas, and when? Is lag steady or does it spike with some job?',
    'What consistency does this page actually need, and for whom?',
    'What does the fix cost every write and every read, not just this one?',
    'Could the fix itself keep old data around longer than the lag did?',
  ],
  takeaway: 'Async replicas are always a little behind, so pick the consistency each read needs. When only the writer must see their change, route just that user\'s reads to the primary for a short window instead of slowing every write or overloading the primary.',
  lessons: ['b4-cons-session-guarantees', 'b3-scale-read-replicas', 'b4-dist-replication-quorums', 'b3-db-replication-sharding'],
}
