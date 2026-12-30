import type { Scene, SceneEntity, SceneLink, SceneTag, Story } from '../../types/story.ts'

// --- scene helpers (local to this story) -----------------------------------
// A Go app where teams register for a hackathon through a three-page form.
const priya = (tags?: SceneTag[]): SceneEntity => ({ kind: 'user', x: -1, y: -14, label: 'Priya', sub: 'registering a team', tags })
const lb = (tag?: SceneTag): SceneEntity => ({ kind: 'lb', x: 0, y: -7, label: 'Load balancer', tags: tag ? [tag] : undefined })
const srv = (x: number, name: string, extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'server', x, y: 2, label: name, sub: 'Go app', go: 'http.Server', load: 0.35, ...extra,
})
const memTag: SceneTag = { text: 'session in memory', tone: 'amber', icon: 'key' }
const statelessTag: SceneTag = { text: 'stateless', tone: 'green', icon: 'check' }
const trio = (a: Partial<SceneEntity> = {}, b: Partial<SceneEntity> = {}, c: Partial<SceneEntity> = {}) => ({
  a: srv(-7, 'Server A', a),
  b: srv(0, 'Server B', b),
  c: srv(7, 'Server C', c),
})
const stateless = (a: Partial<SceneEntity> = {}, b: Partial<SceneEntity> = {}, c: Partial<SceneEntity> = {}) =>
  trio({ tags: [statelessTag], ...a }, { tags: [statelessTag], ...b }, { tags: [statelessTag], ...c })
const kv = (extra: Partial<SceneEntity> = {}): SceneEntity => ({ kind: 'kv', x: -5, y: 10, label: 'Session store', sub: 'Redis', go: 'SessionStore', ...extra })
const blobs = (extra: Partial<SceneEntity> = {}): SceneEntity => ({ kind: 'storage', x: 5, y: 10, label: 'Object storage', sub: 'logos and files', ...extra })
const front = (extra: Record<string, Partial<SceneLink>> = {}): Record<string, SceneLink> => ({
  pl: { from: 'user', to: 'lb' },
  la: { from: 'lb', to: 'a', via: [[-7, -7]], ...extra.la },
  lb2: { from: 'lb', to: 'b', ...extra.lb2 },
  lc: { from: 'lb', to: 'c', via: [[7, -7]], ...extra.lc },
})
const storeLinks: Record<string, SceneLink> = {
  ak: { from: 'a', to: 'kv' },
  bk: { from: 'b', to: 'kv' },
  ck: { from: 'c', to: 'kv', via: [[7, 5.5], [-5, 5.5]] },
}
const rr = (rate = 1.5, links = ['la', 'lb2', 'lc']) => ({ route: ['pl', links], pick: 'rr' as const, rate, back: true })
const withStore = (user = priya(), servers = stateless()): Scene => ({
  entities: { user, lb: lb({ text: 'round robin', icon: 'replay' }), ...servers, kv: kv() },
  links: { ...front(), ...storeLinks },
  flows: [rr(), { route: [['ak', 'bk', 'ck']], pick: 'rr', rate: 1.5, back: true }],
})

export const story: Story = {
  id: 'stateless-services',
  part: 'scaling',
  title: 'Stateless Services',
  summary: 'Move sessions and files out of the server, so any instance can serve anyone and losing one is a non-event.',
  minutes: 9,
  level: 'beginner',
  metrics: [
    { id: 'broken', label: 'Broken requests', unit: 'pct', good: 'low' },
    { id: 'lost', label: 'Lost if one dies', unit: 'pct', good: 'low' },
    { id: 'p50', label: 'p50 latency', unit: 'ms', good: 'low' },
    { id: 'servers', label: 'Servers up', unit: 'none', good: 'high' },
  ],
  legend: ['req', 'res', 'fail', { kind: 'write', label: 'file upload' }, { kind: 'msg', label: 'email' }],
  goals: [
    { text: 'What state is, and why it pins a user to one server', step: 1 },
    { text: 'Sticky sessions, and how they fail', step: 2 },
    { text: 'A shared session store makes servers interchangeable', step: 4 },
    { text: 'Carrying identity in a signed token', step: 6 },
    { text: 'Files go to object storage', step: 8 },
    { text: 'Hidden state: counters and scheduled jobs', step: 9 },
  ],
  steps: [
    {
      short: 'In memory',
      chapter: 'setup',
      title: 'Priya signs in on Server B',
      body: [
        'Priya signs in to register her team for a hackathon. Her request lands on Server B, which stores a **session** in a Go map in its own memory: who she is, and the half-filled form.',
        'Her browser gets a cookie holding the session id, so the next request can find that entry again. That works, as long as the next request reaches Server B.',
      ],
      callout: { kind: 'insight', text: '**State** is anything a server remembers between requests: logins, drafts, carts, uploads, counters.' },
      metrics: { broken: 0, lost: 33, p50: 22, servers: '3 / 3' },
      scene: {
        entities: { user: priya([{ text: 'cookie: sid', icon: 'id' }]), lb: lb(), ...trio({}, { tags: [memTag] }) },
        links: front(),
        flows: [{ route: ['pl', 'lb2'], rate: 0.8, back: true }],
      },
      go: {
        code: `// Sessions live in this process's memory. Only this server knows them.
type Sessions struct {
	mu sync.Mutex
	m  map[string]Session // session id → user and form draft
}

func (s *Sessions) Get(r *http.Request) (Session, bool) {
	c, err := r.Cookie("sid")
	if err != nil {
		return Session{}, false
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	sess, ok := s.m[c.Value]
	return sess, ok
}`,
        caption: 'Perfectly correct Go, and safe for concurrent requests. The problem is not the code: it is that the map exists in one process only.',
        lesson: 'l5-sessions',
      },
    },
    {
      short: 'Signed out',
      chapter: 'problem',
      title: 'Page two lands somewhere else',
      predict: { question: 'The balancer sends Priya’s second request to Server C. What does C know about her session?' },
      body: [
        'The load balancer takes turns, as it should. Priya’s next request goes to Server C, then to A. Neither has ever heard of her session id.',
        'To Priya the app looks broken: page two asks her to sign in again, and the draft is gone. Two of her three requests failed.',
      ],
      callout: { kind: 'warn', text: 'If state lives in one server’s memory, every other server is useless to that user.' },
      changes: ['~ Requests go to C and A', '− "Please sign in again"', '− Form draft not found'],
      metrics: { broken: 67, lost: 33, p50: 22, servers: '3 / 3' },
      scene: {
        entities: {
          user: priya([{ text: 'signed out?', tone: 'red', icon: 'alert' }]),
          lb: lb({ text: 'round robin', icon: 'replay' }),
          ...trio({ tags: [{ text: 'who is Priya?', tone: 'red' }] }, { tags: [memTag] }, { tags: [{ text: 'who is Priya?', tone: 'red' }] }),
        },
        links: front({ la: { fail: 1 }, lc: { fail: 1 } }),
        flows: [{ route: ['pl', ['la', 'lb2', 'lc']], pick: 'rr', rate: 1.2, back: true }],
      },
    },
    {
      short: 'Sticky',
      chapter: 'solution',
      title: 'Quick fix: sticky sessions',
      body: [
        'We tell the load balancer to remember where each user started, usually with its own cookie, and always send them back there. Priya always reaches B, and her form works.',
        'No code changes. But the balancer can no longer move users around: if a few heavy users stick to B, B stays busy while A and C idle.',
      ],
      callout: { kind: 'tip', text: 'Sticky sessions (also called session affinity) are a fine stopgap, and some protocols need them. Do not build on them.' },
      changes: ['~ Balancer pins Priya → B', '~ All her requests succeed'],
      metrics: { broken: 0, lost: 33, p50: 22, servers: '3 / 3' },
      scene: {
        entities: { user: priya(), lb: lb({ text: 'sticky: Priya → B', tone: 'violet', icon: 'lock' }), ...trio({ load: 0.2 }, { load: 0.7, tags: [memTag] }, { load: 0.2 }) },
        links: front({ la: { style: 'dashed' }, lc: { style: 'dashed' } }),
        flows: [{ route: ['pl', 'lb2'], rate: 1.4, back: true }],
      },
    },
    {
      short: 'Deploy',
      chapter: 'problem',
      title: 'Then Server B restarts',
      predict: { question: 'Priya is pinned to Server B by a sticky cookie. B restarts for a deploy. What happens to her half-filled form?', hint: 'Stickiness decides where requests go. It does not copy any memory.' },
      body: [
        'We deploy a new version, and Server B restarts. The balancer moves Priya to A, but her session lived in B’s memory and is gone. She is signed out with an empty form.',
        'So is every other user pinned to B. The same happens when B crashes, or when an autoscaler removes it at night.',
      ],
      callout: { kind: 'warn', text: 'With in-memory sessions, every deploy, crash or scale-in signs people out.' },
      changes: ['− Server B restarting', '− Sessions on B lost', '~ Priya moved to A, signed out'],
      metrics: { broken: 33, lost: 33, p50: 22, servers: '2 / 3' },
      scene: {
        entities: {
          user: priya([{ text: 'form lost', tone: 'red', icon: 'alert' }]),
          lb: lb({ text: 'sticky: Priya → A', tone: 'violet', icon: 'lock' }),
          ...trio({ tags: [{ text: 'no session', tone: 'red' }] }, { state: 'down', load: 0, tags: [{ text: 'restarting', tone: 'gray', icon: 'refresh' }] }, {}),
        },
        links: front({ lb2: { style: 'off' }, la: { fail: 1 } }),
        flows: [{ route: ['pl', 'la'], rate: 1, back: true }],
      },
    },
    {
      short: 'Shared store',
      chapter: 'solution',
      title: 'Move the state out of the server',
      body: [
        'We keep sessions in a shared, fast **session store** such as Redis. Each request carries the session id; whichever server gets it loads the session from the store.',
        'The servers are now **stateless**: they remember nothing between requests. Round robin is back, and Priya’s form survives every hop. The cost is one extra network hop, around a millisecond inside a data centre.',
        'The store is now on every request’s path, so treat it like the database: run it with a replica and failover, watch its latency and memory, and decide what the app does when it is unreachable (usually: refuse to guess, and show a clear error). Make the session id long and random, put it in a cookie marked `HttpOnly`, `Secure` and `SameSite`, and issue a fresh id at sign-in so a stolen pre-login id is useless.',
      ],
      callout: { kind: 'insight', text: 'Give each session a TTL in the store, so abandoned sessions expire on their own, and size the store from sessions × bytes per session.' },
      changes: ['+ Session store', '~ Servers keep nothing between requests', '~ Round robin again', '~ p50 22 → 23 ms'],
      metrics: { broken: 0, lost: 0, p50: 23, servers: '3 / 3' },
      scene: withStore(),
      go: {
        code: `// Any server can load any session: the data lives outside the process.
type SessionStore interface {
	Get(ctx context.Context, id string) (Session, error)
	Put(ctx context.Context, id string, s Session, ttl time.Duration) error
}

func (a *App) requireSession(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		c, err := r.Cookie("sid")
		if err != nil {
			http.Redirect(w, r, "/login", http.StatusSeeOther)
			return
		}
		sess, err := a.sessions.Get(r.Context(), c.Value)
		if err != nil {
			http.Redirect(w, r, "/login", http.StatusSeeOther)
			return
		}
		next.ServeHTTP(w, r.WithContext(withSession(r.Context(), sess)))
	})
}`,
        caption: 'Middleware loads the session from the store and puts it in the request context. Behind the interface you can swap Redis for Postgres, or a fake in tests.',
        lesson: 'l5-redis',
      },
    },
    {
      short: 'Lose one',
      chapter: 'insight',
      title: 'Now losing a server is a non-event',
      predict: { question: 'Sessions now live in the shared store. Server A crashes mid-registration. What does Priya notice?' },
      body: [
        'Server A crashes. The balancer stops sending it traffic, B and C load the same sessions from the store, and Priya does not notice anything.',
        'This is what makes autoscaling safe: servers can be added and removed at any moment. Here the autoscaler starts Server D, which serves Priya on its first request.',
        'Disposable also means: config comes from the environment, not from files edited on one box; logs go to stdout and a central collector, not to a local file nobody will read after the instance is gone; and SIGTERM triggers a drain so in-flight requests finish.',
      ],
      callout: { kind: 'insight', text: 'Treat instances as disposable: quick to start, safe to stop, never the only copy of anything.' },
      changes: ['− Server A down', '+ Server D started', '~ Priya still signed in, draft intact'],
      metrics: { broken: 0, lost: 0, p50: 23, servers: '3 / 4' },
      scene: {
        entities: {
          user: priya([{ text: 'still signed in', tone: 'green', icon: 'check' }]),
          lb: lb({ text: 'round robin', icon: 'replay' }),
          ...stateless({ state: 'down', load: 0, tags: [{ text: 'down', tone: 'red', icon: 'alert' }] }),
          d: srv(13, 'Server D', { state: 'new', load: 0.2, tags: [{ text: 'just started', tone: 'blue' }] }),
          kv: kv(),
        },
        links: { ...front({ la: { style: 'off' } }), ld: { from: 'lb', to: 'd', via: [[14, -7]] }, ...storeLinks, dk: { from: 'd', to: 'kv', via: [[14, 5.5], [-5, 5.5]] } },
        flows: [rr(1.5, ['lb2', 'lc', 'ld']), { route: [['bk', 'ck', 'dk']], pick: 'rr', rate: 1.5, back: true }],
      },
    },
    {
      short: 'Tokens',
      chapter: 'technique',
      title: 'Or let the request carry it',
      body: [
        'Another option: put the state in the request itself, as a **signed token** in a cookie or header (a JWT is one format) saying "this is Priya, valid until 18:00". Any server holding the key can check the signature without a lookup.',
        'No store and no extra hop. But you cannot easily cancel a token before it expires, and it travels with every request, so keep it small and short-lived.',
        'The signing key is now the crown jewel: keep it in a secrets manager, never in the repo. Plan rotation from day one by putting a key id in each token, so servers can accept the old and new key for one token lifetime while you switch over.',
      ],
      callout: { kind: 'tip', text: 'A common split: a signed token for identity, a shared store for anything large or that must change at once (drafts, revoked logins).' },
      changes: ['+ Signed token on each request', '− Lookup for identity', '~ p50 23 → 22 ms'],
      metrics: { broken: 0, lost: 0, p50: 22, servers: '3 / 3' },
      scene: {
        entities: { user: priya([{ text: 'signed token', tone: 'violet', icon: 'shield' }]), lb: lb({ text: 'round robin', icon: 'replay' }), ...stateless(), kv: kv({ state: 'ghost', sub: 'only for drafts' }) },
        links: front(),
        flows: [rr(1.8)],
      },
      go: {
        code: `// sign returns "value.signature". Only holders of key can make one.
func sign(key []byte, value string) string {
	m := hmac.New(sha256.New, key)
	m.Write([]byte(value))
	return value + "." + base64.RawURLEncoding.EncodeToString(m.Sum(nil))
}

// verify returns the value if the signature matches.
func verify(key []byte, token string) (string, bool) {
	i := strings.LastIndexByte(token, '.')
	if i < 0 {
		return "", false
	}
	value := token[:i]
	return value, hmac.Equal([]byte(sign(key, value)), []byte(token))
}`,
        caption: 'Put the user id and an expiry time in `value`, and reject expired values after `verify`. `hmac.Equal` compares in constant time, so timing does not leak the signature.',
        lesson: 'b7-sec-sessions-jwt',
      },
    },
    {
      short: 'Local files',
      chapter: 'case',
      title: 'Case: the team logo',
      body: [
        'Priya uploads her team’s logo. Server A writes `logo.png` to its own disk and shows it. Perfect.',
        'Her next page comes from B, which has no such file: a broken image. And when A is replaced, the file is gone for good. Files are state too.',
      ],
      callout: { kind: 'warn', text: 'Anything on a server’s local disk (uploads, generated PDFs, temp files) is invisible to other servers and lost when the server goes.' },
      changes: ['+ logo.png on A’s local disk', '− Broken image from B and C'],
      metrics: { broken: 67, lost: 33, p50: 23, servers: '3 / 3' },
      scene: {
        entities: {
          user: priya([{ text: 'broken image', tone: 'red', icon: 'alert' }]),
          lb: lb({ text: 'round robin', icon: 'replay' }),
          ...stateless({ tags: [{ text: 'logo.png on disk', tone: 'amber', icon: 'file' }] }, { tags: [{ text: 'logo.png?', tone: 'red' }] }, { tags: [{ text: 'logo.png?', tone: 'red' }] }),
          kv: kv(),
        },
        links: { ...front({ lb2: { fail: 1 }, lc: { fail: 1 } }), ...storeLinks },
        flows: [rr(1.5)],
      },
    },
    {
      short: 'Object store',
      chapter: 'solution',
      title: 'Files belong in object storage',
      body: [
        'Uploads go to shared **object storage** (such as Amazon S3 or Google Cloud Storage): durable, practically unlimited, and reachable from every server. A writes the logo there; B and C read the same object.',
        'Better still, browsers can fetch the image straight from storage through a CDN, so the Go servers never stream the bytes at all.',
        'For big uploads, the server can hand the browser a short-lived **pre-signed URL** so the bytes go straight to storage. Check type and size limits on that URL, keep the bucket private by default, and store only the object key in the database.',
      ],
      callout: { kind: 'insight', text: 'Rule of thumb: sessions go to a store or a token, files to object storage, data to the database. The server keeps only what dies with the request.' },
      changes: ['+ Object storage', '~ Uploads written to storage, not disk', '~ Every server sees every file'],
      metrics: { broken: 0, lost: 0, p50: 23, servers: '3 / 3' },
      scene: {
        entities: {
          user: priya([{ text: 'logo shows', tone: 'green', icon: 'check' }]),
          lb: lb({ text: 'round robin', icon: 'replay' }),
          ...stateless(),
          kv: kv(),
          blobs: blobs({ state: 'new', tags: [{ text: 'logo.png', icon: 'file' }] }),
        },
        links: { ...front(), ...storeLinks, ab: { from: 'a', to: 'blobs', via: [[-7, 6.5], [5, 6.5]] }, bb: { from: 'b', to: 'blobs', via: [[0, 6.5], [5, 6.5]] }, cb: { from: 'c', to: 'blobs', via: [[7, 6.5], [5, 6.5]] } },
        flows: [rr(1.5), { route: ['ab'], kind: 'write', rate: 0.5 }, { route: [['bb', 'cb']], pick: 'rr', rate: 1, back: true }],
      },
    },
    {
      short: 'Hidden state',
      chapter: 'case',
      title: 'Case: state that hides in plain sight',
      predict: { question: 'Every server starts a goroutine that sends a reminder email each evening. With three servers, how many emails does each team get?' },
      body: [
        'Two more surprises. A goroutine on each server sends "registration closes tomorrow" reminders every evening. With three servers, every team gets **three** emails. And the in-memory rate limit of 100 requests a minute is counted per server, so a script really gets 300.',
        'Both are state that assumed one server. Counters that must be global go in the shared store. Scheduled jobs run in one place: a separate worker, or one instance holding a lock with an expiry.',
      ],
      callout: { kind: 'tip', text: 'Ask of every variable and goroutine: what if three copies of this run at once, and what if this copy dies?' },
      changes: ['+ Reminder job on every server', '− Each team gets 3 emails', '~ Rate limit 100/min acts like 300/min'],
      metrics: { broken: 0, lost: 0, p50: 23, servers: '3 / 3' },
      scene: {
        entities: {
          user: priya([{ text: '3 identical emails', tone: 'red', icon: 'mail' }]),
          lb: lb({ text: 'round robin', icon: 'replay' }),
          ...stateless(
            { tags: [{ text: 'reminder job', tone: 'amber', icon: 'clock' }] },
            { tags: [{ text: 'reminder job', tone: 'amber', icon: 'clock' }] },
            { tags: [{ text: 'reminder job', tone: 'amber', icon: 'clock' }] },
          ),
          mail: { kind: 'service', x: 18, y: -4, label: 'Email provider', sub: 'sends to teams' },
          kv: kv(),
        },
        links: { ...front(), ...storeLinks, am: { from: 'a', to: 'mail', via: [[-7, -4]] }, bm: { from: 'b', to: 'mail', via: [[0, -4]] }, cm: { from: 'c', to: 'mail', via: [[7, -4]] }, mp: { from: 'mail', to: 'user', via: [[18, -14]] } },
        flows: [rr(1), { route: [['am', 'bm', 'cm'], 'mp'], pick: 'rr', kind: 'msg', rate: 1.5 }],
      },
    },
    {
      short: 'Recap',
      chapter: 'recap',
      title: 'Recap',
      body: [
        'State in a server’s memory pins a user to that server. Sticky sessions hide the problem until a deploy or a crash. Move sessions to a shared store or carry identity in a signed token, put files in object storage, and keep global counters and scheduled jobs out of individual instances. Then servers can be added, removed and lost freely.',
        'All these stateless servers now lean on the same database. That is the next story: **Caching**.',
      ],
      metrics: { broken: 0, lost: 0, p50: 23, servers: '3 / 3' },
      scene: withStore(priya([{ text: 'any server works', tone: 'green', icon: 'check' }])),
    },
  ],
  lessons: ['b2-ops-stateless-disposable', 'b5-strat-stateless-autoscaling', 'l5-sessions', 'b7-sec-sessions-jwt', 'b6-cloud-storage', 'b5-lb-affinity-global'],
  goTakeaway:
    'In Go, statelessness is a habit about where values live. A package-level `map` guarded by a `sync.Mutex` is fine for a cache you can lose, but not for sessions; put those behind a `SessionStore` interface backed by Redis or Postgres, load them in middleware and pass them through `r.Context()`. Sign small tokens with `crypto/hmac` and compare with `hmac.Equal`. Write uploads to object storage, not `os.Create` on local disk, and do not start scheduled goroutines in every replica unless they coordinate through a lock or a queue.',
  thinking: {
    model: 'A stateless server is a pure function of the request plus shared stores. If you could kill any instance at any moment and no user would notice, it is stateless; if not, find what it remembers.',
    questions: [
      'What does this server remember between two requests: sessions, files, counters, caches, timers?',
      'If the next request lands on a different instance, what breaks?',
      'If this instance dies right now, what is lost for good?',
      'If three copies of this code run at once, what happens twice (or three times)?',
      'Where should each piece of state live instead, and what does that new home cost when it is slow or down?',
    ],
    approach: [
      'List every variable, file and goroutine that outlives a request.',
      'Sort each one: losable cache (fine to keep locally), identity (signed token), shared mutable data (store or database), files (object storage), periodic work (one worker or a lock).',
      'Move them out one at a time, behind small interfaces, so tests can use fakes.',
      'Prove it: kill a random instance under load and restart the whole fleet during a test; nothing user-visible should change.',
      'Only then remove sticky sessions from the balancer.',
    ],
    rulesOfThumb: [
      'A local in-memory cache is fine if losing it only costs speed, never correctness.',
      'Sticky sessions are a stopgap; anything that needs them will hurt on the next deploy.',
      'Prefer a shared store when you need instant revocation or large state; prefer signed tokens for small, read-mostly identity.',
      'Schedules and global limits need one owner: a dedicated worker, a lock with an expiry, or the shared store.',
    ],
    misconceptions: [
      { myth: 'Stateless means the app has no state.', reality: 'The state still exists; it moved to stores built to share and keep it, so the servers can be disposable.' },
      { myth: 'A JWT makes sessions free.', reality: 'You trade the lookup for weak revocation and a signing key you must protect and rotate.' },
    ],
    models: ['where-is-the-state', 'what-if-it-fails', 'assume-it-happens-twice'],
  },
  modelNote: 'A conceptual model: numbers are illustrative, one user stands in for many, and packets are slowed down so you can follow them.',
}
