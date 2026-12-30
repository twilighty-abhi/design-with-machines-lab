import type { SceneEntity, SceneFlow, SceneLink, Story } from '../../types/story.ts'

// --- scene helpers (local to this story) -----------------------------------
// Positions are in screen units (sx right, sy down); `at` turns them into board x/y.
// Write path across the top, read path across the bottom.
const at = (sx: number, sy: number) => ({ x: (sx - sy) / 2, y: (sx + sy) / 2 })
const base: Record<string, SceneEntity> = {
  author: { kind: 'user', ...at(-28, -14), label: 'Maya', sub: '300 followers' },
  readers: { kind: 'users', ...at(-26, 12), count: 9, label: 'readers', sub: '150M a day' },
  postsvc: { kind: 'service', ...at(-14, -6), label: 'post-svc', go: 'http.Server', load: 0.2 },
  feedsvc: { kind: 'service', ...at(-14, 12), label: 'feed-svc', go: 'http.Server', load: 0.3 },
  postsdb: { kind: 'db', ...at(-14, -20), label: 'posts', sub: 'source of truth', load: 0.3 },
  queue: { kind: 'queue', ...at(-2, -6), label: 'new posts', count: 2 },
  fanout: { kind: 'worker', ...at(10, -6), label: 'fan-out workers', go: 'goroutines', load: 0.4 },
  graph: { kind: 'db', ...at(10, -20), label: 'follow graph', sub: 'who follows whom', load: 0.3 },
  feedcache: { kind: 'cache', ...at(10, 10), label: 'feed cache', sub: 'user → post ids', load: 0.4 },
  postcache: { kind: 'cache', ...at(-2, 24), label: 'post cache', sub: 'id → post', load: 0.3 },
}

const allLinks: Record<string, SceneLink> = {
  ap: { from: 'author', to: 'postsvc' },
  rf: { from: 'readers', to: 'feedsvc' },
  pd: { from: 'postsvc', to: 'postsdb' },
  pq: { from: 'postsvc', to: 'queue', style: 'dashed' },
  qf: { from: 'queue', to: 'fanout' },
  fg: { from: 'fanout', to: 'graph' },
  fc: { from: 'fanout', to: 'feedcache' },
  ff: { from: 'feedsvc', to: 'feedcache' },
  fp: { from: 'feedsvc', to: 'postcache' },
  fgr: { from: 'feedsvc', to: 'graph', via: [[6, 0]] },
  fdb: { from: 'feedsvc', to: 'postsdb', via: [[-13, -17]] },
}

type Over = Partial<Record<string, Partial<SceneEntity>>>
const ents = (ids: string[], o: Over = {}): Record<string, SceneEntity> =>
  Object.fromEntries(ids.map((id) => [id, { ...base[id], ...o[id] }]))
const links = (ids: string[], o: Record<string, Partial<SceneLink>> = {}): Record<string, SceneLink> =>
  Object.fromEntries(ids.map((id) => [id, { ...allLinks[id], ...o[id] }]))

const pullIds = ['author', 'readers', 'postsvc', 'feedsvc', 'postsdb', 'graph']
const pullLinks = ['ap', 'rf', 'pd', 'fgr', 'fdb']
const pushIds = ['author', 'readers', 'postsvc', 'feedsvc', 'postsdb', 'queue', 'fanout', 'graph', 'feedcache', 'postcache']
const pushLinks = ['ap', 'rf', 'pd', 'pq', 'qf', 'fg', 'fc', 'ff', 'fp']

const writePath = (rate = 0.6): SceneFlow[] => [
  { route: ['ap', 'pd'], kind: 'write', rate },
  { route: ['pq', 'qf', 'fc'], kind: 'msg', rate: rate * 3 },
  { route: ['fg'], kind: 'req', rate: rate, back: true },
]
const readPath = (rate = 3): SceneFlow[] => [
  { route: ['rf', 'ff'], rate, back: true },
  { route: ['fp'], rate: rate / 2, back: true },
]

export const story: Story = {
  id: 'design-news-feed',
  part: 'whole-systems',
  title: 'Design a News Feed',
  summary: 'Fan-out on write or on read, and the hybrid that handles accounts with millions of followers.',
  minutes: 14,
  level: 'advanced',
  metrics: [
    { id: 'p99', label: 'Feed load p99', unit: 'ms', good: 'low' },
    { id: 'dbReads', label: 'Post DB reads', unit: 'rps', good: 'low' },
    { id: 'fanout', label: 'Feed list writes', unit: 'rps', good: 'low' },
    { id: 'lag', label: 'Post to feed', unit: 'none', good: 'low' },
  ],
  legend: [
    'req',
    'res',
    { kind: 'heavy', label: 'merge of many timelines' },
    { kind: 'write', label: 'new post' },
    { kind: 'msg', label: 'id pushed to a feed' },
    { kind: 'retry', label: 'redelivered post' },
    'fail',
  ],
  goals: [
    { text: 'Size feed reads and post writes before choosing', step: 1 },
    { text: 'Fan-out on read versus fan-out on write', step: 4 },
    { text: 'Store post ids, not posts, and hydrate on read', step: 5 },
    { text: 'Why celebrities break pure push, and the hybrid fix', step: 7 },
    { text: 'Cursors instead of page numbers', step: 9 },
    { text: 'Which data is the truth, and rebuilding the rest', step: 10 },
    { text: 'Idempotent fan-out and alerting on lag', step: 12 },
  ],
  steps: [
    {
      short: 'The brief',
      chapter: 'setup',
      title: 'The brief: a home feed',
      body: [
        'A photo app wants a home feed: open the app and see recent posts from the accounts you follow, newest first, with endless scrolling. Ranking by interest is a later project.',
        '**Must be:** the feed opens fast (p99 under 200 ms), works during traffic peaks, and a new post reaches followers within seconds. What is *not* required matters as much: a post can show up a few seconds late, and two followers may briefly see slightly different feeds.',
      ],
      callout: { kind: 'insight', text: 'Every "it may be a little late" in a brief is room to precompute, cache and batch.' },
      scene: {
        entities: ents(['author', 'readers', 'feedsvc'], { feedsvc: { label: 'home feed', sub: 'not designed yet', state: 'ghost', go: undefined, load: undefined } }),
        links: { af: { from: 'author', to: 'feedsvc', style: 'dashed' }, rf: { from: 'readers', to: 'feedsvc', style: 'dashed' } },
        flows: [{ route: ['af'], kind: 'write', rate: 0.5 }, { route: ['rf'], rate: 2, back: true }],
      },
    },
    {
      short: 'Numbers',
      chapter: 'setup',
      title: 'Put numbers on it',
      body: [
        '150 million people use the app each day and open the feed about 6 times: 900 million feed loads a day, around **10,000 a second** on average. They write about 40 million posts a day, around **460 a second**. Reads outnumber writes more than 20 to 1.',
        'The typical account follows about **300** others and is followed by about 300. So one feed load draws on 300 sources, and one post is relevant to 300 feeds. Those two numbers decide where the work should happen.',
      ],
      changes: ['+ ~10k feed loads/s, ~460 posts/s', '+ ~300 follows per account', '~ Reads : writes ≈ 22 : 1'],
      scene: {
        entities: ents(['author', 'readers', 'feedsvc'], {
          author: { tags: [{ text: '460 posts/s', icon: 'trend' }] },
          readers: { tags: [{ text: '10k feed loads/s', icon: 'trend' }] },
          feedsvc: { label: 'home feed', sub: '300 sources per feed', state: 'ghost', go: undefined, load: undefined },
        }),
        links: { af: { from: 'author', to: 'feedsvc', style: 'dashed' }, rf: { from: 'readers', to: 'feedsvc', style: 'dashed' } },
        flows: [{ route: ['af'], kind: 'write', rate: 0.5 }, { route: ['rf'], rate: 5, back: true }],
      },
    },
    {
      short: 'Pull',
      chapter: 'solution',
      title: 'First draft: build the feed on request',
      body: [
        '**Fan-out on read** (pull): when you open the app, feed-svc asks the follow graph who you follow, fetches each one\'s latest posts, merges them by time and returns the top 20. Posting is just one insert into a posts table indexed by `(author_id, created_at)` and sharded by author, so "latest posts of X" is one short index scan.',
        'Nothing is precomputed, so nothing is ever stale and nothing needs repair. At 100,000 users this is the right design, and it is how we launch.',
      ],
      callout: { kind: 'tip', text: 'Start with the design that has the fewest moving parts, then find where it breaks.' },
      changes: ['+ post-svc writes posts', '+ feed-svc merges timelines on each load', '+ Follow graph'],
      metrics: { p99: 120, dbReads: 30000, fanout: 0, lag: 'instant' },
      scene: {
        entities: ents(pullIds, { postsvc: { state: 'new' }, feedsvc: { state: 'new' }, postsdb: { state: 'new' }, graph: { state: 'new' }, readers: { sub: '100k a day', count: 4 } }),
        links: links(pullLinks),
        flows: [
          { route: ['ap', 'pd'], kind: 'write', rate: 0.5 },
          { route: ['rf', 'fgr'], rate: 1.2, back: true },
          { route: ['fdb'], kind: 'heavy', rate: 1.5, back: true },
        ],
      },
    },
    {
      short: 'Reads hurt',
      chapter: 'problem',
      title: 'At full size, every read pays',
      body: [
        'Now scale to the real numbers: 10,000 feed loads a second, each reading 300 timelines, is about **3 million timeline reads a second**, all to show 20 posts that barely changed since the last open.',
        'The posts database is on fire and feed loads take seconds. Worse, those 300 reads land on many shards and the feed waits for the **slowest** of them, so one sluggish shard slows almost every feed. Meanwhile writes, the rare operation, cost almost nothing. The work is on the wrong side.',
      ],
      callout: { kind: 'warn', text: 'When reads far outnumber writes, doing the expensive part at read time multiplies it by the read rate.' },
      changes: ['~ Feed loads 100k/day → 900M/day', '~ Post DB reads → ~3.1M/s', '~ Feed p99 120 ms → 2.4 s'],
      metrics: { p99: 2400, dbReads: 3100000, fanout: 0, lag: 'instant' },
      scene: {
        entities: ents(pullIds, {
          postsdb: { state: 'hot', load: 1, tags: [{ text: '3.1M reads/s', tone: 'red', icon: 'alert' }] },
          graph: { load: 0.8 },
          feedsvc: { load: 0.9, state: 'slow' },
        }),
        links: links(pullLinks, { fdb: { fail: 0.15 } }),
        flows: [
          { route: ['ap', 'pd'], kind: 'write', rate: 0.5 },
          { route: ['rf', 'fgr'], rate: 2.5, back: true },
          { route: ['fdb'], kind: 'heavy', rate: 5, back: true },
        ],
      },
    },
    {
      short: 'Push',
      chapter: 'solution',
      title: 'Flip it: deliver at write time',
      body: [
        '**Fan-out on write** (push): when Maya posts, post-svc saves it and drops a message on a queue. Fan-out workers look up her 300 followers and prepend the post id to each follower\'s feed list in a cache. Opening the app becomes one read of one list.',
        'The cost moves to writes: 460 posts a second × 300 followers ≈ **138,000 small list writes a second**. That sounds big, but each is a cheap in-memory prepend, far cheaper than 3 million timeline reads.',
      ],
      callout: { kind: 'insight', text: 'Push trades extra writes, which happen once, for cheap reads, which happen many times.' },
      changes: ['+ Queue of new posts', '+ Fan-out workers', '+ Feed cache: one list per user', '~ Feed p99 2.4 s → 40 ms'],
      metrics: { p99: 40, dbReads: 12000, fanout: 138000, lag: '~2 s' },
      scene: {
        entities: ents(pushIds, { queue: { state: 'new' }, fanout: { state: 'new' }, feedcache: { state: 'new' }, postcache: { state: 'new' } }),
        links: links(pushLinks),
        flows: [...writePath(), ...readPath()],
      },
      go: {
        code: `func (f *Fanout) Run(ctx context.Context, posts <-chan Post) {
	sem := make(chan struct{}, 64) // at most 64 posts fanning out at once
	for p := range posts {
		sem <- struct{}{}
		go func() {
			defer func() { <-sem }()
			err := f.graph.EachFollowerPage(ctx, p.AuthorID, 1000, func(ids []int64) error {
				return f.feeds.PrependMany(ctx, ids, p.ID, 500) // keep the newest 500
			})
			if err != nil {
				f.log.Error("fan-out failed", "post", p.ID, "err", err)
			}
		}()
	}
}`,
        caption: 'A buffered channel used as a semaphore caps how many posts fan out at once; followers are read in pages so one post never loads a huge list into memory.',
        lesson: 'l4-fan-out-fan-in',
      },
    },
    {
      short: 'Ids only',
      chapter: 'technique',
      title: 'Store ids, then hydrate',
      body: [
        'Each feed list holds post **ids** only, 8 bytes each, capped at the newest 500. 150 million lists × 500 × 8 bytes is about **600 GB** of ids: a large cache cluster, but a normal one. Copying whole posts into every follower\'s list would cost a hundred times more.',
        'To show a page, feed-svc reads 20 ids, then fetches those posts (and their authors) from the post cache in **one batched call**, not 20. This step is called *hydration*. Edits show up everywhere at once, because every feed points at the same post.',
      ],
      callout: { kind: 'tip', text: 'One batch of 20 beats 20 round trips. Most caches have a multi-get for exactly this.' },
      changes: ['~ Feed lists hold ids, max 500', '+ Batched hydrate from the post cache', '~ ~600 GB of ids in memory'],
      metrics: { p99: 35, dbReads: 12000, fanout: 138000, lag: '~2 s' },
      scene: {
        entities: ents(pushIds, {
          feedcache: { tags: [{ text: 'maya: [9041, 9038, …]', icon: 'list' }] },
          postcache: { tags: [{ text: '20 posts, 1 call', tone: 'green', icon: 'layers' }] },
        }),
        links: links(pushLinks),
        flows: [...writePath(0.5), ...readPath(2)],
      },
    },
    {
      short: 'Celebrity',
      chapter: 'problem',
      title: 'Case: one post, thirty million deliveries',
      predict: {
        question: 'Rio has 30 million followers and posts. Under pure push, what happens to a post Maya writes one second later?',
        hint: 'Both posts go through the same queue and the same fan-out workers.',
      },
      body: [
        'Averages hide the tail. Most accounts have a few hundred followers, but a few thousand have millions. Rio, a singer with **30 million followers**, posts during a live show.',
        'Push turns that one post into 30 million list writes. At our fan-out capacity that is well over a minute of work for one post. Other big accounts post during the same show, everyone else\'s posts wait in the queue behind them, and Maya\'s friends see her post six minutes late. It is the **hot key** problem again: one key far heavier than the rest, in a design tuned for the average.',
      ],
      callout: { kind: 'warn', text: 'A design sized for the average account can be broken by one account in the tail.' },
      changes: ['+ Celebrity account, 30M followers', '~ Queue backs up', '~ Post to feed ~2 s → ~6 min'],
      metrics: { p99: 35, dbReads: 12000, fanout: 360000, lag: '~6 min' },
      scene: {
        entities: ents(pushIds, {
          author: { label: 'Rio', sub: 'celebrity', tags: [{ text: '30M followers', tone: 'amber', icon: 'users' }] },
          queue: { state: 'hot', count: 9, capacity: 10, tags: [{ text: 'backlog: 30M', tone: 'red', icon: 'hourglass' }] },
          fanout: { state: 'hot', load: 1 },
          feedcache: { load: 0.9 },
        }),
        links: links(pushLinks),
        flows: [
          { route: ['ap', 'pd'], kind: 'write', rate: 0.5 },
          { route: ['pq', 'qf', 'fc'], kind: 'msg', rate: 6 },
          ...readPath(2),
        ],
      },
    },
    {
      short: 'Hybrid',
      chapter: 'solution',
      title: 'Push for most, pull for the famous',
      body: [
        'Split by the thing that is skewed: follower count. Accounts under a threshold, say 500,000 followers, are pushed as before. Accounts above it are **not fanned out** at all.',
        'When you open your feed, feed-svc reads your pushed list and, separately, the latest posts of the few celebrities you follow, then merges them by id. A handful of extra reads per feed load replaces tens of millions of writes per celebrity post.',
      ],
      callout: { kind: 'insight', text: 'Neither pure strategy survives real data. Large systems often end up hybrid, split along the dimension that is skewed.' },
      changes: ['+ Celebrity flag (over 500k followers)', '− No fan-out for celebrities', '+ Merge celebrity posts at read time', '~ Post to feed back to ~2 s'],
      metrics: { p99: 45, dbReads: 14000, fanout: 125000, lag: '~2 s' },
      scene: {
        entities: ents(pushIds, {
          author: { label: 'Rio', sub: 'celebrity', tags: [{ text: 'not fanned out', tone: 'violet', icon: 'ban' }] },
          feedsvc: { tags: [{ text: 'my list + celebrities', icon: 'merge' }] },
          queue: { count: 2 },
        }),
        links: links([...pushLinks, 'fdb'], { pq: { style: 'off', label: 'skipped' } }),
        flows: [
          { route: ['ap', 'pd'], kind: 'write', rate: 0.5 },
          { route: ['qf', 'fc'], kind: 'msg', rate: 1.2 },
          { route: ['rf', 'ff'], rate: 2.5, back: true },
          { route: ['fdb'], rate: 1, back: true },
          { route: ['fp'], rate: 1.2, back: true },
        ],
      },
      go: {
        code: `// merge combines two newest-first id lists. Post ids are
// time-ordered, so a bigger id is a newer post.
func merge(a, b []int64, limit int) []int64 {
	out := make([]int64, 0, limit)
	for len(out) < limit && (len(a) > 0 || len(b) > 0) {
		if len(b) == 0 || (len(a) > 0 && a[0] > b[0]) {
			out, a = append(out, a[0]), a[1:]
		} else {
			out, b = append(out, b[0]), b[1:]
		}
	}
	return out
}`,
        caption: 'Time-ordered ids turn "newest first" into a plain comparison. Merging several celebrity lists is the same loop, or a small heap.',
        lesson: 'b8-design-news-feed',
      },
    },
    {
      short: 'Idle users',
      chapter: 'technique',
      title: 'Do not deliver to empty houses',
      body: [
        'Many followers have not opened the app in weeks. Fanning out to them fills memory with lists nobody reads. So fan-out workers skip users who were not active in the last 30 days, and their lists expire from the cache.',
        'When one of them comes back, feed-svc builds their list once with the old pull path, stores it, and push takes over again. In our numbers that halves the list writes.',
      ],
      callout: { kind: 'insight', text: 'Pull never goes away. It is how feeds are created and repaired; push is an optimisation on top of it.' },
      changes: ['+ Skip users idle for 30 days', '+ Idle lists expire', '+ Returning users rebuilt by pull', '~ List writes 125k/s → 65k/s'],
      metrics: { p99: 45, dbReads: 15000, fanout: 65000, lag: '~2 s' },
      scene: {
        entities: ents(pushIds, {
          fanout: { load: 0.25, tags: [{ text: 'active 30 days only', icon: 'filter' }] },
          feedcache: { load: 0.25, tags: [{ text: 'idle lists expire', icon: 'timer' }] },
        }),
        links: links([...pushLinks, 'fgr', 'fdb'], { fgr: { style: 'dashed' }, fdb: { style: 'dashed' } }),
        flows: [
          ...writePath(0.4),
          ...readPath(2),
          { route: ['fgr'], kind: 'heavy', rate: 0.4, back: true },
        ],
      },
    },
    {
      short: 'Cursors',
      chapter: 'technique',
      title: 'Scrolling: cursors, not page numbers',
      predict: {
        question: 'You read page 1 and three new posts arrive at the top. If page 2 means "skip 20, take 20", what do you see?',
      },
      body: [
        'With `?page=2` the server skips the first 20 items. But new posts arrive at the top while you scroll, everything shifts down, and page 2 repeats posts you just saw.',
        'A **cursor** says where you stopped instead: "posts older than id 9017". New posts at the top do not move that point. The server hands it back as an opaque token, so clients cannot depend on what is inside.',
      ],
      callout: { kind: 'tip', text: 'Time-ordered ids from **Unique IDs at Scale** make "older than" a simple "id less than".' },
      changes: ['~ Pagination by cursor', '+ Opaque next-page token'],
      metrics: { p99: 45, dbReads: 15000, fanout: 65000, lag: '~2 s' },
      scene: {
        entities: ents(pushIds, { readers: { tags: [{ text: 'next: before 9017', icon: 'list' }] } }),
        links: links(pushLinks),
        flows: [...writePath(0.4), ...readPath(2.5)],
      },
      go: {
        code: `type Page struct {
	Posts []Post \`json:"posts"\`
	Next  string \`json:"next,omitempty"\` // opaque cursor
}

func (s *Server) feed(w http.ResponseWriter, r *http.Request) {
	before := int64(math.MaxInt64)
	if c := r.URL.Query().Get("cursor"); c != "" {
		id, err := decodeCursor(c)
		if err != nil {
			http.Error(w, "bad cursor", http.StatusBadRequest)
			return
		}
		before = id
	}
	ids := s.feeds.Before(r.Context(), userID(r), before, 20)
	page := Page{Posts: s.hydrate(r.Context(), ids)}
	if len(ids) == 20 {
		page.Next = encodeCursor(ids[len(ids)-1])
	}
	json.NewEncoder(w).Encode(page)
}`,
        caption: 'The cursor is the last id on the page, encoded (for example with `base64.RawURLEncoding`). An empty `next` tells the client it reached the end.',
        lesson: 'b2-api-pagination-idempotency',
      },
    },
    {
      short: 'Cache lost',
      chapter: 'case',
      title: 'Case: the feed cache is wiped',
      predict: {
        question: 'Every feed list in the cache is gone. Did we lose any user data, and what is the real danger in the next five minutes?',
        hint: 'Ask which data is the source of truth and which was computed from it.',
      },
      body: [
        'A bad config push restarts the feed cache cluster and every list is gone. Nothing is lost for good: posts and follows live in their databases. The feed lists were always **derived data**, a convenience we can rebuild.',
        'But rebuilding 150 million feeds at once would flatten the databases. So feed-svc rebuilds a list only when its owner opens the app, allows at most 500 rebuilds at a time, and collapses duplicate requests for the same user into one. Users who wait past the limit get a thinner feed (celebrity posts plus a few close follows) instead of an error. For a few minutes feeds are slower; then the cache is warm again.',
      ],
      callout: { kind: 'insight', text: 'Know which data is the truth and which is derived. You can be relaxed about the second only because you are strict about the first.' },
      changes: ['− Feed lists lost', '+ Lazy rebuild on open', '+ At most 500 rebuilds at once', '~ p99 45 ms → 600 ms for a few minutes'],
      metrics: { p99: 600, dbReads: 60000, fanout: 65000, lag: '~2 s' },
      scene: {
        entities: ents(pushIds, {
          feedcache: { state: 'slow', load: 0.1, tags: [{ text: 'empty: warming up', tone: 'amber', icon: 'refresh' }] },
          feedsvc: { load: 0.7, tags: [{ text: '≤ 500 rebuilds', icon: 'gauge' }] },
          postsdb: { load: 0.75 },
          graph: { load: 0.7 },
        }),
        links: links([...pushLinks, 'fgr', 'fdb']),
        flows: [
          ...writePath(0.4),
          { route: ['rf', 'ff'], rate: 2, back: true },
          { route: ['fgr'], kind: 'heavy', rate: 1, back: true },
          { route: ['fdb'], kind: 'heavy', rate: 1.2, back: true },
        ],
      },
    },
    {
      short: 'Deletes',
      chapter: 'insight',
      title: 'Deletes and unfollows stay cheap',
      body: [
        'Because lists hold ids, deleting a post does not touch 300 or 30 million lists. The post is marked deleted at the source; hydration finds it gone and simply skips it, then fills the page from the next ids.',
        'Unfollow works the same way: filter that author out at read time and let old ids age out of the list. Pushing deletes everywhere would cost as much as the original fan-out.',
        'Privacy rides on the same rule. An id was pushed under yesterday\'s permissions, so hydration checks today\'s: a post from an account that has since blocked you, or gone private, is dropped at read time. Never trust a precomputed list for access control.',
      ],
      changes: ['~ Deleted posts skipped at hydration', '~ Unfollows filtered at read time'],
      metrics: { p99: 45, dbReads: 15000, fanout: 65000, lag: '~2 s' },
      scene: {
        entities: ents(pushIds, {
          author: { tags: [{ text: 'deletes post 9038', icon: 'ban' }] },
          postcache: { tags: [{ text: '9038: deleted → skip', tone: 'gray', icon: 'filter' }] },
        }),
        links: links(pushLinks, { pq: { style: 'off' } }),
        flows: [{ route: ['ap', 'pd'], kind: 'write', rate: 0.5 }, ...readPath(2.5)],
      },
    },
    {
      short: 'Redelivery',
      chapter: 'case',
      title: 'Case: a worker dies mid fan-out',
      body: [
        'Lena, with 200,000 followers, posts. A fan-out worker writes the id into 120,000 feeds, then its machine is replaced. It never acked the queue, so the post is delivered again and another worker starts from the first page. With a plain list prepend, 120,000 people would see post 9041 twice.',
        'So make the write **idempotent**: store each feed as a set ordered by post id (a Redis sorted set, for example). Adding an id that is already there changes nothing, and a late or out-of-order delivery still lands in the right place. Trim to 500 after each add, ack only after the last follower page, and keep the last finished page with the message so a retry resumes instead of starting over.',
        'Then measure what users feel: **post-to-feed lag**. Alert on the age of the oldest message in the queue, not on its length, and give large-but-not-celebrity accounts their own lane so they cannot starve everyone else.',
      ],
      callout: { kind: 'warn', text: 'Queues deliver at least once. If running a message twice would show something twice, the bug is in the receiver.' },
      changes: ['+ Redelivery after a worker crash', '~ Feed lists → sets ordered by post id', '+ Ack after the last follower page', '+ Alert on oldest message age'],
      metrics: { p99: 45, dbReads: 15000, fanout: 66000, lag: '~4 s' },
      scene: {
        entities: ents(pushIds, {
          author: { label: 'Lena', sub: '200k followers' },
          queue: { tags: [{ text: 'redelivered: 9041', tone: 'amber', icon: 'replay' }] },
          fanout: { state: 'slow', tags: [{ text: 'resume at page 121', icon: 'list' }] },
          feedcache: { tags: [{ text: '9041 present → no-op', tone: 'green', icon: 'check' }] },
        }),
        links: links(pushLinks),
        flows: [
          { route: ['ap', 'pd'], kind: 'write', rate: 0.4 },
          { route: ['pq', 'qf'], kind: 'retry', rate: 0.8 },
          { route: ['fc'], kind: 'msg', rate: 1.6 },
          { route: ['fg'], kind: 'req', rate: 0.5, back: true },
          ...readPath(2),
        ],
      },
    },
    {
      short: 'Recap',
      chapter: 'recap',
      title: 'The finished design',
      body: [
        'Numbers first: reads beat writes 22 to 1 and each feed draws on 300 sources, so work moves to write time. Posts are pushed as ids into per-user lists and hydrated in one batch; celebrities are pulled and merged at read time; idle users are skipped and rebuilt on return; cursors keep scrolling stable; permissions are checked at read time; fan-out writes are idempotent and watched by lag; and because the lists are derived, losing them costs minutes, not data.',
        'Next, a system that cannot be late or approximate at all: **Design a Chat System**.',
      ],
      metrics: { p99: 45, dbReads: 15000, fanout: 65000, lag: '~2 s' },
      scene: {
        entities: ents(pushIds),
        links: links([...pushLinks, 'fdb']),
        flows: [...writePath(0.5), ...readPath(2.5), { route: ['fdb'], rate: 0.6, back: true }],
      },
    },
  ],
  lessons: ['b8-design-news-feed', 'b1-est-back-of-envelope', 'l4-fan-out-fan-in', 'b3-access-redis-structures', 'b2-api-pagination-idempotency', 'b5-cache-invalidation-stampede'],
  goTakeaway:
    'In Go the push path is a consumer that reads posts from a queue and fans out with goroutines bounded by a semaphore channel (or `errgroup` with `SetLimit`), paging through followers so memory stays flat. The read path is a handler that reads a list of `int64` ids, hydrates them with one batched cache call, merges in celebrity posts with a simple newest-first merge, and returns an opaque cursor. When the cache is cold, `golang.org/x/sync/singleflight` collapses concurrent rebuilds for the same user and a buffered channel caps how many rebuilds run at once.',
  thinking: {
    model: 'A feed is a question of *when* to do the work: when a post is written, or when a feed is read. Put the expensive part on the side that runs less often, and give the skewed cases (celebrities, idle users) a path of their own.',
    questions: [
      'How many reads per write, and how many sources does one feed draw from?',
      'Which side runs more often, and can the expensive work move to the other side?',
      'What does the tail look like: who has millions of followers, and who never comes back?',
      'Which data is the source of truth, and which is derived and can be rebuilt?',
      'How late may a post be, and how will we know when it is later than that?',
    ],
    approach: [
      'Size feed loads, posts, follows and followers before choosing push or pull.',
      'Start with pull, cost its reads at full size, and find where it breaks.',
      'Move work to write time, store ids only, and hydrate each page in one batch.',
      'Look at the distribution, not the average: split celebrities and idle users onto their own paths.',
      'Make every fan-out write safe to repeat, and plan how to rebuild derived data without a stampede.',
    ],
    rulesOfThumb: [
      'When reads outnumber writes 10 to 1 or more, precompute at write time, unless one write fans out to millions.',
      'Keep references in per-user structures and one copy of the real object.',
      'Use cursors, not offsets, for any list that grows at the top.',
      'Anything a queue can redeliver must be idempotent where it lands.',
    ],
    misconceptions: [
      { myth: 'Fan-out on write is simply the faster design.', reality: 'It makes reads cheap but makes one celebrity post cost millions of writes. Real feeds end up hybrid.' },
      { myth: 'Losing the feed cache means losing user data.', reality: 'Feed lists are derived from posts and follows. The danger is everyone rebuilding at once, not data loss.' },
    ],
    models: ['read-write-ratio', 'tails-not-averages', 'assume-it-happens-twice'],
  },
  modelNote: 'A conceptual model: user counts, ratios, sizes and latencies are illustrative round numbers, the fan-out is drawn as a few packets instead of thousands, and timings are slowed down so they can be followed.',
}
