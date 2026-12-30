import type { Lesson } from '../../../../types/content.ts'
import { fence, md } from '../b2/md.ts'

export const lesson: Lesson = {
  id: 'b8-design-news-feed',
  moduleId: 'b8-m3-realtime-social',
  title: 'Designing a news feed',
  minutes: 22,
  glossary: ['sd-fan-out-on-write', 'sd-fan-out-on-read', 'sd-cursor-pagination', 'sd-cache-aside'],
  objectives: [
    'Scope a home feed: who sees what, how fresh, chronological or ranked',
    'Compare fan-out on write (push) and fan-out on read (pull) with numbers, and explain the hybrid for high-follower accounts',
    'Design the post, graph, fan-out and timeline-cache components and their failure behavior',
    'Separate candidate generation from ranking, and caching from the source of truth',
    'Merge k sorted timelines with a heap in Go',
  ],
  skills: ['system-design', 'scalability', 'architecture'],
  intro: md(
    "A home feed answers one query, constantly: *show me the newest (or best) posts from the accounts I follow*. Written as SQL it is innocent: join `follows` with `posts`, order by time, limit 50. At a few thousand users that query is fine. At hundreds of millions, with users opening the app many times a day and some accounts followed by tens of millions, it is the most expensive query in the company.",
    "The central design decision is **when to do the join**. **Fan-out on write** (push) copies each new post's id into every follower's precomputed timeline when it is published, so reading is a single cache lookup. **Fan-out on read** (pull) does nothing at write time and merges the followed accounts' recent posts at read time. Push makes reads cheap and writes expensive in proportion to follower count; pull is the reverse. Real systems combine them: push for ordinary accounts, pull for the few accounts whose follower counts would make a push absurd.",
    "This lesson works through the `ch-news-feed` challenge with the method from `b8-sd-method`, quantifies the push/pull trade-off, adds ranking on top, and implements the read-time merge in Go.",
  ),
  analogy: md(
    "Newspapers and a news stand. **Push** is home delivery: every subscriber gets a copy at their door when the paper is printed. Reading is instant, but a paper with 50 million subscribers needs a fleet of trucks every morning. **Pull** is the news stand: nothing is delivered, and each reader walks past the stands of every paper they like and picks up the latest. Cheap for publishers, slow for readers who like many papers. The **hybrid**: home delivery for local papers, plus a stop at the one stand that sells the national paper everyone reads.",
  ),
  visual: {
    spec: { kind: 'scale', props: { scenario: 'queue-backpressure' } },
    caption: md(
      "Fan-out on write runs through a queue. When a popular account posts, millions of timeline inserts land in the fan-out queue at once. Raise the arrival rate above the workers' service rate and watch the queue (and therefore feed staleness) grow; add workers or shed work to recover. A queueing-model simulation with listed assumptions, not measurements of any real system.",
    ),
  },
  moreVisuals: [
    {
      spec: { kind: 'concept', props: { concept: 'cache-patterns' } },
      caption: md(
        "Timelines live in a cache that can be rebuilt from the source of truth (posts and the follow graph). Compare cache-aside and write-through here: fan-out on write is effectively write-through into per-user timeline lists, and a missing timeline is rebuilt with a pull (cache-aside).",
      ),
    },
  ],
  internals: md(
    "### Push, pull and the numbers that decide",
    "- **Fan-out on write (push).** Publish = store the post, then for each follower insert `post_id` at the head of `timeline:{follower}` and trim to N entries. Read = fetch the list, hydrate the post ids from a post cache. Read cost is O(1) lookups; write cost is O(followers). Storing ids (8 bytes) rather than whole posts keeps timelines small and edits/deletes cheap.\n- **Fan-out on read (pull).** Publish = store the post. Read = for each followed account, fetch its recent posts, merge newest first, take N. Write cost is O(1); read cost is O(following) fetches plus a k-way merge, O(N log k) with a heap.\n- **The skew problem.** Follower counts are heavy-tailed: most accounts have hundreds of followers, a few have tens of millions. One post from a 50M-follower account is 50M timeline writes; if the fan-out fleet does 1M inserts/s, that single post takes ~50 s to reach everyone, and a handful of such posts can back the queue up for minutes.\n- **The hybrid.** Mark accounts above a follower threshold as *pulled*. Their posts are not fanned out; at read time, the feed service merges the user's precomputed timeline with the recent posts of the (few) pulled accounts they follow. Most users follow only a handful of such accounts, so the merge stays cheap, and the worst-case write disappears.\n- **Inactive users.** Pushing into the timelines of users who haven't opened the app in months wastes most fan-out work. Only maintain timelines for recently active users and rebuild a timeline with a pull when an inactive user returns.",
    "### Ranking",
    "A ranked feed adds two stages: **candidate generation** (the merged timeline plus other sources such as recommended posts, typically a few hundred to a few thousand candidates) and **ranking** (a model scores each candidate on predicted engagement; the top N are returned, often with diversity rules). Fan-out still matters: it is how candidates from followed accounts are gathered cheaply. Ranking adds latency and cost per read, so results are usually cached for a short time per user and paged with a cursor.",
    "### Pagination",
    "Use a cursor (\"posts older than id X\"), not offsets: new posts arrive at the head while the user scrolls, so `OFFSET 50` would show duplicates or skip posts.",
  ),
  deepDive: md(
    "### Worked design (the method, step by step)",
    "**1. Requirements.** Functional: publish a post (text, optional media); follow/unfollow; home feed of followed accounts, newest first (ranking as an extension); paginate backwards. Non-functional: feed load p99 under ~200 ms at the server; a new post visible to followers within seconds (minutes acceptable for very large accounts); the feed may be slightly stale or out of order (eventual consistency is fine), but a user must see their **own** post immediately; high availability for reads. Out of scope: search, comments, ads.",
    "**2. Estimates** (assumptions stated): 300M DAU opening the feed 10 times/day → 3B feed reads/day ≈ 35K/s, peak ×3 ≈ 100K/s. 10% of DAU post once a day → 30M posts/day ≈ 350/s, ~1K/s peak. Average 200 followers → 6B timeline inserts/day ≈ 70K/s average, ~200K/s peak (before the hybrid removes the extreme accounts). Timeline cache: 800 post ids × ~16 B (id plus overhead) per active user ≈ 12.8 KB × 300M ≈ 3.8 TB, which means a sharded in-memory cluster, keyed by user id. Posts: 30M/day × 1 KB ≈ 30 GB/day of post records (media separately in object storage). Conclusions: **reads dominate**, so precompute; fan-out volume is large but parallelizable; the follower-count tail must be handled separately.",
    "**3. API.**",
    fence(`POST /v1/posts                          {"text": "...", "media_ids": [...]}  → 201 {"id": "..."}
GET  /v1/feed?limit=20&cursor=<opaque>  → {"posts": [...hydrated...], "next_cursor": "..."}
POST /v1/users/{id}/follow              → 204
DELETE /v1/users/{id}/follow            → 204`, 'text'),
    "**4. Data model.** `posts(post_id, author_id, created_at, body, media)` partitioned by `author_id` (\"recent posts by author\" is the pull query) with a post-by-id cache for hydration. `follows(follower_id, followee_id)` stored in both directions (followers of X for fan-out; following of Y for pull and rebuilds). `timeline:{user_id}` in Redis: a list or sorted set of post ids, capped at ~800. Post ids are time-ordered (Snowflake-style), so sorting by id is sorting by time.",
    "**5. High-level design.** See the diagram: the post service stores the post and publishes a `post_created` event; fan-out workers read the author's followers from the graph store and push the id into active followers' timelines (skipping pulled authors). The feed service reads the timeline, merges pulled authors' recent posts, hydrates ids from the post cache/store, optionally ranks, and returns a page. Media goes through object storage and a CDN.",
    "**6. Deep dives.** *Threshold*: choose the follower threshold where push cost (followers × inserts) exceeds the extra read cost it saves; it can also be dynamic (pull for accounts whose followers are mostly inactive). *Read-your-own-writes*: the feed service merges the user's own latest posts at read time, so their post shows up even before fan-out reaches them. *Deletes and edits*: timelines hold ids; hydration drops deleted posts and fetches the current version, so no fan-out of deletes is needed. *Unfollow*: filter at read time against the follow set and let old entries age out, rather than scrubbing timelines synchronously.",
    "**7. Bottlenecks and failures.** *Fan-out backlog* after a burst: feeds become stale but still load; prioritize active users and recent posts, and alert on queue lag. *Timeline cache node loss*: the affected users' timelines are rebuilt by pull on next read (more expensive reads for a while, so rate-limit rebuilds). *Hot post hydration*: a viral post is read by millions; cache it in-process in the feed service. *Graph store*: fan-out reads millions of follower ids per large account; page through them in batches.",
    "**8. Trade-offs.** Hybrid push/pull over pure push (bounded worst-case writes) or pure pull (bounded reads). Ids in timelines over full copies (smaller cache, cheap deletes; costs a hydration multiget). Eventual consistency for others' posts with read-your-own-writes for yours. Chronological first; ranking as a separate stage that can be added without changing fan-out.",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'News feed: hybrid fan-out with timeline cache, graph store and media CDN',
        design: {
          nodes: [
            { id: 'user', kind: 'client', label: 'Mobile & web clients', x: 70, y: 260 },
            { id: 'cdn', kind: 'cdn', label: 'CDN (images, video)', x: 220, y: 500, replicas: 2 },
            { id: 'lb', kind: 'load-balancer', label: 'Load balancer', x: 220, y: 260, replicas: 2 },
            { id: 'postsvc', kind: 'go-service', label: 'Post service', x: 420, y: 120, replicas: 6 },
            { id: 'feedsvc', kind: 'go-service', label: 'Feed service', x: 420, y: 360, replicas: 30, config: { merges: 'timeline + pulled authors + own posts', page: 'cursor' } },
            { id: 'postdb', kind: 'postgres', label: 'Posts (partitioned by author)', x: 680, y: 80, replicas: 3 },
            { id: 'bus', kind: 'kafka', label: 'Kafka (post_created)', x: 680, y: 220, replicas: 3 },
            { id: 'fanout', kind: 'worker', label: 'Fan-out workers', x: 900, y: 220, replicas: 50, config: { skip: 'authors over follower threshold', target: 'active users only' } },
            { id: 'graph', kind: 'postgres', label: 'Follow graph', x: 900, y: 400, replicas: 3 },
            { id: 'tl', kind: 'redis', label: 'Timeline cache (ids, sharded)', x: 680, y: 400, replicas: 3, config: { cap: '800 ids per user', key: 'timeline:{user_id}' } },
            { id: 'media', kind: 'object-storage', label: 'Media objects', x: 420, y: 540 },
            { id: 'mon', kind: 'monitoring', label: 'Metrics (fan-out lag)', x: 680, y: 540 },
          ],
          edges: [
            { id: 'u-lb', from: 'user', to: 'lb', protocol: 'https' },
            { id: 'u-cdn', from: 'user', to: 'cdn', protocol: 'https', label: 'media' },
            { id: 'cdn-media', from: 'cdn', to: 'media', protocol: 's3', label: 'origin fetch' },
            { id: 'lb-post', from: 'lb', to: 'postsvc', protocol: 'http' },
            { id: 'lb-feed', from: 'lb', to: 'feedsvc', protocol: 'http' },
            { id: 'post-db', from: 'postsvc', to: 'postdb', protocol: 'sql' },
            { id: 'post-bus', from: 'postsvc', to: 'bus', protocol: 'kafka', async: true, label: 'post_created' },
            { id: 'bus-fan', from: 'bus', to: 'fanout', protocol: 'kafka', async: true },
            { id: 'fan-graph', from: 'fanout', to: 'graph', protocol: 'sql', label: 'followers, in pages' },
            { id: 'fan-tl', from: 'fanout', to: 'tl', protocol: 'redis', label: 'LPUSH + LTRIM' },
            { id: 'feed-tl', from: 'feedsvc', to: 'tl', protocol: 'redis', label: 'LRANGE' },
            { id: 'feed-db', from: 'feedsvc', to: 'postdb', protocol: 'sql', label: 'hydrate, pulled authors' },
            { id: 'feed-graph', from: 'feedsvc', to: 'graph', protocol: 'sql', label: 'who do I follow (rebuilds)' },
            { id: 'post-mon', from: 'postsvc', to: 'mon', protocol: 'otlp', async: true },
            { id: 'feed-mon', from: 'feedsvc', to: 'mon', protocol: 'otlp', async: true },
            { id: 'fan-mon', from: 'fanout', to: 'mon', protocol: 'otlp', async: true },
          ],
          flows: [
            {
              id: 'publish', name: 'Publish a post (normal account)', steps: [
                { edge: 'u-lb', note: 'POST /v1/posts' },
                { edge: 'lb-post' },
                { edge: 'post-db', note: 'INSERT post' },
                { edge: 'post-db', reverse: true },
                { edge: 'post-bus', note: 'post_created {id, author}' },
                { edge: 'lb-post', reverse: true },
                { edge: 'u-lb', reverse: true, note: '201: the author sees it at once (merged at read)' },
                { edge: 'bus-fan', note: 'a fan-out worker takes the event' },
                { edge: 'fan-graph', note: 'followers of the author, 10K per page' },
                { edge: 'fan-graph', reverse: true },
                { edge: 'fan-tl', note: 'push id into each active follower timeline, trim to 800' },
              ],
            },
            {
              id: 'read', name: 'Load the home feed', steps: [
                { edge: 'u-lb', note: 'GET /v1/feed' },
                { edge: 'lb-feed' },
                { edge: 'feed-tl', note: 'precomputed ids' },
                { edge: 'feed-tl', reverse: true },
                { edge: 'feed-db', note: 'recent posts of followed high-follower accounts + hydrate ids' },
                { edge: 'feed-db', reverse: true, note: 'k-way merge, newest first' },
                { edge: 'lb-feed', reverse: true },
                { edge: 'u-lb', reverse: true, note: 'page of posts + next_cursor' },
                { edge: 'u-cdn', note: 'images and video from the edge' },
                { edge: 'cdn-media', note: 'only on a CDN miss' },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "Writes and reads are separate paths. Publishing returns as soon as the post is stored and the event is queued; fan-out happens behind Kafka, so a burst only makes timelines a little stale. Reading is a timeline lookup plus a small merge with the few high-follower accounts the user follows. The timeline cache is rebuildable from the posts and the follow graph, which is why it can be a cache rather than a durable store. Play both flows, then imagine the Redis shard for your user is lost: the feed service rebuilds the timeline with a pull from the graph and posts.",
    ),
  },
  tradeoffs: md(
    "- **Read cost.** Push: one list fetch plus hydration. Pull: one fetch per followed account plus a merge. Hybrid: the list plus the few pulled accounts.\n- **Write cost.** Push: O(followers) inserts per post. Pull: O(1). Hybrid: O(followers) only for ordinary accounts.\n- **Freshness.** Push lags by the fan-out queue delay; pull is always fresh; the hybrid mixes both.\n- **Wasted work.** Push fills timelines of users who may never read them; pull wastes nothing; the hybrid limits pushes to active users.\n- **Worst case.** Push: a celebrity post is millions of writes. Pull: a user following thousands of accounts gets a slow read. Hybrid: bounded both ways, at the cost of two code paths.",
    "None of these is the right answer everywhere. A product with few users, or one where most users follow few accounts, can run pure pull for a long time (one indexed query) and avoid the fan-out machinery entirely. A product with a very skewed graph and read-heavy traffic needs the hybrid. **Ranked vs chronological** is a product decision with a cost: ranking adds model serving, more candidates per read and harder debugging (\"why didn't I see this?\").",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"container/heap"
	"fmt"
)

type Post struct {
	ID     int
	Author string
	TS     int // seconds; larger is newer
}

const (
	celebrityFollowers = 3 // toy threshold; real systems use thousands or more
	timelineCap        = 4 // keep only the newest N ids per user
)

type Feed struct {
	followers map[string][]string // author -> followers
	following map[string][]string // user -> authors
	posts     map[string][]Post   // author -> own posts, newest first
	timeline  map[string][]Post   // user -> precomputed home timeline
	writes    int                 // timeline inserts done by fan-out
}

func (f *Feed) Follow(user, author string) {
	f.followers[author] = append(f.followers[author], user)
	f.following[user] = append(f.following[user], author)
}

func (f *Feed) celebrity(author string) bool {
	return len(f.followers[author]) > celebrityFollowers
}

// Publish stores the post and, for normal authors, pushes it into every
// follower's timeline (fan-out on write). Celebrity posts are not pushed.
func (f *Feed) Publish(p Post) {
	f.posts[p.Author] = append([]Post{p}, f.posts[p.Author]...)
	if f.celebrity(p.Author) {
		return
	}
	for _, u := range f.followers[p.Author] {
		t := append([]Post{p}, f.timeline[u]...)
		f.timeline[u] = t[:min(len(t), timelineCap)]
		f.writes++
	}
}

// Read merges the precomputed timeline with the recent posts of followed
// celebrities (fan-out on read), newest first.
func (f *Feed) Read(user string, n int) []Post {
	lists := [][]Post{f.timeline[user]}
	for _, a := range f.following[user] {
		if f.celebrity(a) {
			lists = append(lists, f.posts[a])
		}
	}
	return merge(lists, n)
}

// cursor points at the next unread post of one list.
type cursor struct {
	list []Post
	i    int
}
type maxHeap []cursor

func (h maxHeap) Len() int           { return len(h) }
func (h maxHeap) Less(a, b int) bool { return h[a].list[h[a].i].TS > h[b].list[h[b].i].TS }
func (h maxHeap) Swap(a, b int)      { h[a], h[b] = h[b], h[a] }
func (h *maxHeap) Push(x any)        { *h = append(*h, x.(cursor)) }
func (h *maxHeap) Pop() any {
	old := *h
	c := old[len(old)-1]
	*h = old[:len(old)-1]
	return c
}

// merge is a k-way merge of newest-first lists: O(n log k).
func merge(lists [][]Post, n int) []Post {
	h := &maxHeap{}
	for _, l := range lists {
		if len(l) > 0 {
			*h = append(*h, cursor{l, 0})
		}
	}
	heap.Init(h)
	var out []Post
	for h.Len() > 0 && len(out) < n {
		c := (*h)[0]
		out = append(out, c.list[c.i])
		if c.i+1 < len(c.list) {
			(*h)[0].i++
			heap.Fix(h, 0)
		} else {
			heap.Pop(h)
		}
	}
	return out
}

func main() {
	f := &Feed{followers: map[string][]string{}, following: map[string][]string{},
		posts: map[string][]Post{}, timeline: map[string][]Post{}}
	for _, u := range []string{"ana", "ben", "cai", "dev", "eve"} {
		f.Follow(u, "star") // 5 followers: a celebrity
	}
	f.Follow("ana", "bob")
	f.Follow("ana", "kim")
	f.Follow("ben", "bob")

	f.Publish(Post{1, "bob", 100})
	f.Publish(Post{2, "star", 110})
	f.Publish(Post{3, "kim", 120})
	f.Publish(Post{4, "star", 130})
	f.Publish(Post{5, "bob", 140})

	fmt.Println("fan-out writes:", f.writes, "(star's posts were not pushed)")
	for _, u := range []string{"ana", "ben", "eve"} {
		fmt.Print(u, ":")
		for _, p := range f.Read(u, 4) {
			fmt.Printf(" %s@%d", p.Author, p.TS)
		}
		fmt.Println()
	}
}`,
    expectedOutput: `fan-out writes: 5 (star's posts were not pushed)
ana: bob@140 star@130 kim@120 star@110
ben: bob@140 star@130 star@110 bob@100
eve: star@130 star@110`,
  },
  walkthrough: [
    { lines: [8, 25], text: "Posts carry a timestamp (in a real system, a time-ordered id). The feed keeps the follow graph in both directions, each author's own posts, and one precomputed, **capped** timeline per user." },
    { lines: [27, 35], text: "`Follow` updates both directions of the graph. `celebrity` is the hybrid's switch: authors above the threshold are pulled at read time instead of pushed." },
    { lines: [36, 48], text: "`Publish` always stores the post, then for normal authors does fan-out on write: prepend the post to every follower's timeline and trim it to `timelineCap`. The `writes` counter is the cost that grows with follower count." },
    { lines: [50, 60], text: "`Read` gathers the user's precomputed timeline plus the post lists of every celebrity they follow, and merges them." },
    { lines: [62, 78], text: "A max-heap of cursors, one per list, ordered by the timestamp each cursor points at. This is the `container/heap` interface: `Len`, `Less`, `Swap`, `Push`, `Pop`." },
    { lines: [80, 101], text: "The k-way merge: take the newest head, advance that cursor and `heap.Fix` it (or pop the list when it is exhausted). Producing n posts from k lists costs O(n log k), independent of how long the lists are." },
    { lines: [103, 117], text: "Five users follow `star`, so `star` counts as a celebrity under the toy threshold. Ana follows bob and kim; Ben follows bob. Five posts are published in time order." },
    { lines: [119, 126], text: "Only 5 timeline inserts happened, because star's posts were never pushed. Each user's feed is still complete and newest-first: their timeline (bob, kim) is merged with star's posts at read time. Eve follows only star, so her feed is entirely pulled." },
  ],
  failureExperiment: {
    spec: { kind: 'scale', props: { scenario: 'queue-backpressure' } },
    instructions: md(
      "**Simulation: a fan-out burst.**",
      "1. Set the workers' service rate just above the normal arrival rate. Now inject a burst 50× larger (a celebrity post under pure push). How long does the queue take to drain? That delay is how stale everyone's feed becomes, including posts from friends that arrive after the burst.\n2. Add workers. Does it help linearly? What else would saturate (the timeline cache's write capacity)?\n3. Now model the hybrid: remove the burst entirely and add a small per-read cost instead. Which design keeps p99 feed freshness bounded?",
      "**Try it in Go:** set `celebrityFollowers` to 10 so `star` is pushed like everyone else. How many fan-out writes now? Then cap timelines at 2 and read Ana's feed: which post disappears, and how would a real feed service fetch older posts when the user scrolls past the cap?",
    ),
  },
  production: md(
    "- **Monitor fan-out lag** (time from post to last timeline insert, per percentile) and queue depth; alert on lag, not just errors.\n- **Prioritize**: process fan-out for recently active users first; drop or defer inactive ones.\n- **Capacity**: the timeline cluster is sized by memory (active users × cap × bytes per entry) and by insert rate at peak; plan resharding.\n- **Abuse and limits**: rate-limit posting and following; bot accounts that follow millions inflate the graph and fan-out.\n- **Privacy**: blocked users, private accounts and deleted posts must be filtered at read (hydration) time, because timelines are caches of ids that may be stale.\n- **Cost**: fan-out on write spends compute and memory on reads that may never happen; measure the fraction of timeline entries that are ever viewed.",
  ),
  mistakes: [
    {
      title: 'Pure fan-out on write with no plan for huge accounts',
      explanation: "It works in testing and on day one. The first account with millions of followers turns one post into millions of writes, the fan-out queue backs up, and everyone's feed goes stale. Decide the threshold and the pull path from the start.",
    },
    {
      title: 'Offset pagination on a feed',
      wrong: `GET /v1/feed?offset=20&limit=20`,
      right: `GET /v1/feed?limit=20&cursor=<id of last post seen>`,
      explanation: "New posts are added at the head while the user scrolls, so page 2 by offset repeats posts from page 1. A cursor anchored on the last seen (time-ordered) id is stable.",
    },
    {
      title: 'Copying whole posts into every timeline',
      explanation: "Duplicating post bodies into millions of timelines multiplies memory, and edits or deletes must be fanned out again. Store ids and hydrate from a post cache at read time.",
    },
    {
      title: 'Forgetting the author\'s own post',
      explanation: "With asynchronous fan-out, the author refreshes and doesn't see the post they just made. Merge the user's own recent posts at read time (read-your-own-writes) instead of waiting for fan-out.",
    },
  ],
  bestPractices: [
    "Do the estimate: read/write ratio and the follower-count distribution decide push, pull or hybrid.",
    "Store ids in capped timelines; hydrate and filter (deletes, blocks, privacy) at read time.",
    "Keep timelines rebuildable from the posts and the graph; treat them as a cache.",
    "Use time-ordered ids and cursor pagination.",
    "Fan out asynchronously through a queue; monitor lag; skip inactive users.",
    "Keep ranking a separate stage on top of candidate generation.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'A hybrid feed pushes posts from accounts with up to 1M followers and pulls the rest. Four accounts post once. What is printed?',
      code: `package main

import "fmt"

func main() {
	// Followers of four accounts that each post once.
	followers := []int{120, 80, 50_000_000, 300}
	const threshold = 1_000_000

	writes, pulled := 0, 0
	for _, f := range followers {
		if f > threshold {
			pulled++ // merged at read time instead
			continue
		}
		writes += f
	}
	fmt.Println("timeline writes:", writes)
	fmt.Println("authors merged at read time:", pulled)
}`,
      answer: `timeline writes: 500
authors merged at read time: 1`,
      explanation: "120 + 80 + 300 = 500 inserts for the three normal accounts; the 50M-follower account is not fanned out at all and is merged into its followers' feeds when they read. Under pure push, the same four posts would cost 50,000,500 writes.",
    },
    {
      kind: 'mcq',
      prompt: 'Which situation favours fan-out on read (pull) over fan-out on write (push)?',
      options: [
        'Read-heavy traffic and users who follow many ordinary accounts',
        'An account with tens of millions of followers that posts often',
        'A requirement for very low read latency',
        'Users who open the app many times a day',
      ],
      answer: 1,
      explanation: "Pushing a very large account's posts costs millions of writes each; pulling them at read time costs one extra list per follower read. The other options all favour precomputing timelines.",
    },
    {
      kind: 'mcq',
      prompt: 'Timelines store post ids, not post bodies. What does that buy?',
      options: [
        'Feeds no longer need a cache',
        'Smaller timelines, and edits/deletes take effect at hydration without re-fanning out',
        'Strong consistency between timelines and posts',
        'No need for a follow graph',
      ],
      answer: 1,
      explanation: "Ids are a few bytes and point at the current version of the post; hydration at read time drops deleted posts and shows edits. The cost is a multiget to a post cache on every read.",
    },
    {
      kind: 'findbug',
      prompt: 'This fan-out step should add a post to a follower\'s timeline and keep only the newest 800 ids. Which line is the bug?',
      code: `func push(tl map[string][]int, follower string, postID int) {
	t := append(tl[follower], postID)
	tl[follower] = t[:min(len(t), 800)]
}`,
      bugLines: [2],
      explanation: "It appends at the end, so the newest post goes to the tail, and the trim keeps the *oldest* 800. Timelines are newest-first: prepend (`append([]int{postID}, tl[follower]...)`, or `LPUSH` in Redis) and then trim.",
    },
  ],
  exercises: [
    {
      id: 'b8-feed-merge-k',
      title: 'Merge k timelines with a heap',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "At read time the feed service merges the user's precomputed timeline with the post lists of the high-follower accounts they follow. Implement `MergeFeeds(lists, n)`:",
        "- Each list is sorted newest first: by `TS` descending, then `ID` descending (the given `newer` function).\n- Return at most `n` posts in that same order.\n- A post can appear in more than one list (it was pushed *and* it is in the author's list); return each `ID` once.\n- Aim for O(n log k) using `container/heap` with one cursor per list. The tests also compare against a full sort for 50 lists.",
      ),
      starter: `package main

import (
	"fmt"
)

type Post struct {
	ID int
	TS int // larger is newer
}

// newer reports whether a should come before b in a feed.
func newer(a, b Post) bool {
	if a.TS != b.TS {
		return a.TS > b.TS
	}
	return a.ID > b.ID
}

// MergeFeeds merges k timelines, each already sorted newest first (by TS, then
// by ID descending), and returns at most n posts newest first. A post that
// appears in several lists (same ID) is returned once.
//
// Aim for O(n log k): keep one cursor per list in a container/heap ordered by
// the post each cursor points at.
func MergeFeeds(lists [][]Post, n int) []Post {
	// TODO
	return nil
}

func main() {
	fmt.Println(MergeFeeds([][]Post{
		{{5, 140}, {3, 120}, {1, 100}},
		{{4, 130}, {2, 110}},
	}, 4))
}`,
      solution: `package main

import (
	"container/heap"
	"fmt"
)

type Post struct {
	ID int
	TS int // larger is newer
}

// newer reports whether a should come before b in a feed.
func newer(a, b Post) bool {
	if a.TS != b.TS {
		return a.TS > b.TS
	}
	return a.ID > b.ID
}

type cursor struct {
	list []Post
	i    int
}

type postHeap []cursor

func (h postHeap) Len() int           { return len(h) }
func (h postHeap) Less(a, b int) bool { return newer(h[a].list[h[a].i], h[b].list[h[b].i]) }
func (h postHeap) Swap(a, b int)      { h[a], h[b] = h[b], h[a] }
func (h *postHeap) Push(x any)        { *h = append(*h, x.(cursor)) }
func (h *postHeap) Pop() any {
	old := *h
	c := old[len(old)-1]
	*h = old[:len(old)-1]
	return c
}

// MergeFeeds merges k timelines, each already sorted newest first (by TS, then
// by ID descending), and returns at most n posts newest first. A post that
// appears in several lists (same ID) is returned once.
func MergeFeeds(lists [][]Post, n int) []Post {
	h := &postHeap{}
	for _, l := range lists {
		if len(l) > 0 {
			*h = append(*h, cursor{l, 0})
		}
	}
	heap.Init(h)
	seen := map[int]bool{}
	var out []Post
	for h.Len() > 0 && len(out) < n {
		c := &(*h)[0]
		p := c.list[c.i]
		if !seen[p.ID] {
			seen[p.ID] = true
			out = append(out, p)
		}
		if c.i+1 < len(c.list) {
			c.i++
			heap.Fix(h, 0)
		} else {
			heap.Pop(h)
		}
	}
	return out
}

func main() {
	fmt.Println(MergeFeeds([][]Post{
		{{5, 140}, {3, 120}, {1, 100}},
		{{4, 130}, {2, 110}},
	}, 4))
}`,
      hints: [
        "A cursor is `{list []Post; i int}`; the heap orders cursors by `newer(list[i])`.",
        "Pop nothing until you need to: look at `(*h)[0]`, emit its post, then advance `i` and call `heap.Fix(h, 0)`, or `heap.Pop(h)` when that list is exhausted.",
        "Keep a `map[int]bool` of emitted ids and skip duplicates, but still advance the cursor.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"slices"
	"sort"
	"testing"
)

func ids(ps []Post) []int {
	var out []int
	for _, p := range ps {
		out = append(out, p.ID)
	}
	return out
}

func TestMergeBasic(t *testing.T) {
	got := MergeFeeds([][]Post{
		{{5, 140}, {3, 120}, {1, 100}},
		{{4, 130}, {2, 110}},
	}, 4)
	if want := []int{5, 4, 3, 2}; !slices.Equal(ids(got), want) {
		t.Fatalf("ids = %v, want %v", ids(got), want)
	}
}

func TestMergeEdgeCases(t *testing.T) {
	if got := MergeFeeds(nil, 10); len(got) != 0 {
		t.Fatalf("no lists: got %v", got)
	}
	if got := MergeFeeds([][]Post{{}, {{1, 5}}, {}}, 10); !slices.Equal(ids(got), []int{1}) {
		t.Fatalf("empty lists mixed in: got %v", ids(got))
	}
	if got := MergeFeeds([][]Post{{{1, 5}, {2, 4}}}, 0); len(got) != 0 {
		t.Fatalf("n = 0: got %v", got)
	}
	// Ties on TS: higher ID first.
	got := MergeFeeds([][]Post{{{7, 50}}, {{9, 50}}, {{8, 50}}}, 3)
	if want := []int{9, 8, 7}; !slices.Equal(ids(got), want) {
		t.Fatalf("ties: ids = %v, want %v", ids(got), want)
	}
}

func TestMergeDedup(t *testing.T) {
	// Post 3 is in the precomputed timeline and in a celebrity's list.
	got := MergeFeeds([][]Post{
		{{4, 40}, {3, 30}, {1, 10}},
		{{3, 30}, {2, 20}},
	}, 10)
	if want := []int{4, 3, 2, 1}; !slices.Equal(ids(got), want) {
		t.Fatalf("ids = %v, want %v", ids(got), want)
	}
}

func TestMergeManyLists(t *testing.T) {
	var lists [][]Post
	var all []Post
	id := 0
	for k := range 50 {
		var l []Post
		for j := range 20 {
			id++
			p := Post{ID: id, TS: (k*7 + j*13) % 97}
			l = append(l, p)
			all = append(all, p)
		}
		sort.Slice(l, func(a, b int) bool { return newer(l[a], l[b]) })
		lists = append(lists, l)
	}
	sort.Slice(all, func(a, b int) bool { return newer(all[a], all[b]) })
	got := MergeFeeds(lists, 100)
	if !slices.Equal(ids(got), ids(all[:100])) {
		t.Fatalf("50 lists: first 100 ids differ from a full sort")
	}
}` },
      expectedOutputDescription: 'Posts come out newest first with ID tie-breaks, duplicates are removed, edge cases (no lists, empty lists, n = 0) work, and 50 lists match a full sort.',
    },
  ],
  realWorld: md(
    "- **Twitter (2013).** Raffi Krikorian's talk [Timelines at Scale](https://www.infoq.com/presentations/Twitter-Timeline-Scalability/) describes how Twitter's home timelines worked at the time: fan-out of tweet ids into in-memory per-user timelines on write, with high-follower accounts handled differently. It is a talk about one company at one point in time, so treat the details as a case study rather than a recipe.\n- **Twitter's recommendation algorithm (2023).** Twitter published source code for parts of its ranked \"For You\" pipeline, organized as candidate sourcing, ranking and filtering stages ([twitter/the-algorithm](https://github.com/twitter/the-algorithm)).\n- **Facebook TAO.** The social graph that feeds are built from is a hard storage problem of its own; Facebook's [TAO paper (USENIX ATC 2013)](https://www.usenix.org/conference/atc13/technical-sessions/presentation/bronson) describes a geographically distributed, read-optimized graph store with caching tiers.\n- **Redis lists** (`LPUSH`, `LTRIM`, `LRANGE`) are the textbook primitive for capped timelines ([Redis lists](https://redis.io/docs/latest/develop/data-types/lists/)).",
  ),
  goConnection: {
    lessons: ['l2-slices-internals', 'l2-maps-idioms', 'l2-interfaces-stdlib', 'l4-worker-pool-errors', 'l5-redis', 'l5-rest-conventions'],
    note: md(
      "The read path's merge is `container/heap` with a small cursor type implementing `heap.Interface` (an example of the stdlib interfaces in `l2-interfaces-stdlib`). Fan-out workers are a worker pool consuming events and writing batches to Redis with pipelining (`l5-redis`). Capped prepend-and-trim on a slice shows the aliasing rules from `l2-slices-internals`: `append([]Post{p}, t...)` allocates a new slice, so trimming never corrupts another user's timeline. Cursor pagination is covered in `l5-rest-conventions`.",
    ),
  },
  summary: [
    'A feed is the follow-graph join done either at write time (push) or at read time (pull).',
    'Push makes reads cheap and writes proportional to followers; pull is the opposite.',
    'Heavy-tailed follower counts force a hybrid: push for most accounts, pull for the few huge ones.',
    'Timelines are capped lists of ids in a rebuildable cache; hydrate and filter at read time.',
    'Read time merges k sorted lists with a heap in O(n log k); ranking is a separate stage on top.',
  ],
  furtherReading: [
    { title: 'Timelines at Scale (Raffi Krikorian, QCon 2013)', url: 'https://www.infoq.com/presentations/Twitter-Timeline-Scalability/', kind: 'video' },
    { title: 'TAO: Facebook\'s Distributed Data Store for the Social Graph', url: 'https://www.usenix.org/conference/atc13/technical-sessions/presentation/bronson', kind: 'spec' },
    { title: 'twitter/the-algorithm (source)', url: 'https://github.com/twitter/the-algorithm', kind: 'repo' },
    { title: 'Go: container/heap', url: 'https://pkg.go.dev/container/heap', kind: 'package' },
    { title: 'Redis lists', url: 'https://redis.io/docs/latest/develop/data-types/lists/', kind: 'official' },
  ],
  thinking: {
    model: 'A feed is one expensive join, and the only real choice is *when* you pay for it: at publish time, once per follower, or at read time, once per followed account. Every design decision moves that cost to whichever side is cheaper for this author and this reader.',
    questions: [
      'What is the read/write ratio, and how skewed are follower counts?',
      'When one post is published, how many timelines must change, and how long may that take?',
      'What may be stale or out of order, and what must the author see immediately?',
      'What is the source of truth, and how is a lost timeline rebuilt from it?',
      'Is ranking needed now, or can a chronological feed ship first?',
    ],
    approach: [
      'Estimate feed reads per second and timeline inserts per second, and note the follower-count tail.',
      'Pick the default side of the join from the ratio; reads usually dominate, so precompute (push).',
      'Find where the default is absurd (huge authors, dormant readers) and switch those cases to the other side.',
      'Store post ids, not copies, and handle hydration, deletes and unfollows at read time.',
      'Walk the failure cases: fan-out backlog, a lost cache node, a viral post read by millions.',
    ],
    rulesOfThumb: [
      'Precompute what is read far more often than it is written; social feeds are the textbook case.',
      'The worst case is set by the largest account, not the average; design for the tail, then check the average still works.',
      'A timeline cache is disposable: if you cannot rebuild it from posts and the follow graph, it is not a cache.',
      'Push work only to people likely to read it; maintaining timelines for dormant users is mostly waste.',
    ],
    misconceptions: [
      {
        myth: 'Fan-out on write is always better because reads become one lookup.',
        reality: 'One post from an account with tens of millions of followers becomes tens of millions of writes and minutes of queue lag; pure push breaks on the tail.',
      },
      {
        myth: 'A feed has to be strongly consistent.',
        reality: 'Other people\'s posts may arrive seconds late or slightly out of order without anyone noticing; the guarantee users do notice is seeing their own post at once.',
      },
    ],
    models: ['read-write-ratio', 'estimate-first', 'name-the-tradeoff'],
  },
}
