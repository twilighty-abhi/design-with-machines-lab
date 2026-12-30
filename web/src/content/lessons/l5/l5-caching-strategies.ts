import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l5c.ts'

export const lesson: Lesson = {
  id: 'l5-caching-strategies',
  moduleId: 'l5-m21-caching',
  title: 'Caching strategies',
  minutes: 14,
  glossary: ['sd-cache-aside', 'sd-ttl', 'sd-http-caching', 'sd-etag', 'sd-negative-caching', 'sd-cache-stampede', 'sd-jitter'],
  objectives: [
    'Implement cache-aside reads with a TTL in front of a slower store',
    'Choose between invalidate-on-write, write-through and TTL-only expiry',
    'Explain the stale-fill race and why every cached entry needs a TTL',
    'Use ETag, If-None-Match and Cache-Control so clients and proxies cache for you',
  ],
  skills: ['backend', 'performance'],
  intro: md(
    "A cache keeps a copy of data closer to where it is used, so most reads skip the slow path (a database query, a remote API, an expensive computation). The price is that the copy can be **stale**: the source of truth has changed and the cache has not noticed yet. Every caching decision is a decision about how much staleness you can tolerate, and for how long.",
    "Backends cache at three levels. **HTTP caching** lets browsers, CDNs and proxies reuse your responses, so the request never reaches you. An **in-process cache** (a map in your Go server) is fastest but each instance has its own copy. An **out-of-process cache** such as Redis is shared by all instances and survives deploys, at the cost of a network round trip. This lesson covers the patterns that apply to all of them; the next two lessons build an in-process cache and use Redis.",
  ),
  analogy: md(
    "A cache is the sticky note on your monitor with a colleague's phone number. Reading it is instant. If they change numbers, the note is wrong until you notice: either someone tells you (invalidation) or you throw the note away every month and look the number up again (a TTL). The worst case is copying the old number from the directory just as it is being updated, then trusting your note for a year.",
  ),
  visual: {
    spec: { kind: 'concept', props: { concept: 'cache-patterns' } },
    caption: md(
      "Step through **cache-aside** first: a miss reads the database and fills the cache, a hit never touches the database, and a write updates the database then deletes the key. Keep stepping to see the **stale-fill race**: a slow reader caches an old value *after* the writer's delete, and only the TTL repairs it. Compare with read-through, write-through and write-behind, then open the *Thundering herd* tab, which the next lesson solves in Go. This is a conceptual simulation with its assumptions listed under the diagram.",
    ),
  },
  internals: md(
    "### Cache-aside (lazy loading)",
    "The application owns the logic: `get` from the cache; on a miss load from the store and `set` with a TTL. On a write, update the store and **delete** the cached key rather than writing the new value into it. Deleting is safer because two concurrent writers that each `set` can leave the cache holding the older value, while a delete always makes the next reader fetch the truth.",
    "### Other patterns",
    "- **Read-through**: the cache library itself loads on a miss (you give it a loader function). Same semantics as cache-aside, less repeated code.\n- **Write-through**: every write goes to the cache and the store synchronously. Reads are always warm, but writes are slower and the cache fills with data nobody reads.\n- **Write-behind**: write to the cache, flush to the store later. Fast writes, but a crash loses acknowledged data. Rare in request-serving Go code.\n- **TTL only**: never invalidate, accept up to one TTL of staleness. Fine for data like exchange rates or feature lists.",
    "### Why the TTL is not optional",
    "Invalidation can fail: the delete call times out, a code path forgets to invalidate, or the stale-fill race in the visual happens. A TTL bounds how long any of those mistakes lasts. Add a little random **jitter** to TTLs so keys written together do not all expire in the same second.",
    "### HTTP caching (RFC 9111 and RFC 9110)",
    "`Cache-Control: max-age=60` lets any cache reuse the response for 60 seconds; `private` restricts that to the user's browser (use it for per-user data); `no-cache` means *store it but revalidate every time*; `no-store` means *never store it*. An `ETag` is a validator for a version of the representation. The client sends it back in `If-None-Match`; if it still matches you answer `304 Not Modified` with no body, saving bandwidth and serialization even though the request still reaches you.",
    "In Go, `http.ServeContent` and `http.FileServer` handle conditional requests for you when the `ETag` header is set (or a modification time is known). For JSON handlers you compare `If-None-Match` yourself, as in this lesson's exercise.",
  ),
  deepDive: md(
    "### Negative caching",
    "Caching *not found* (for a short TTL) protects the database from clients that hammer non-existent ids. Never cache transient errors such as timeouts: that turns a one-second blip into a minute-long outage.",
    "### Keys and versions",
    "Namespacing keys (`user:v2:42`) lets a deploy that changes the cached struct's shape start with a clean keyspace instead of decoding old bytes. Including a version or `updated_at` in the value lets readers reject entries older than what they already know.",
    "### Weak ETags and lists",
    "`If-None-Match` may hold several tags (`\"a\", \"b\"`), `*`, or weak tags (`W/\"a\"`). RFC 9110 says `If-None-Match` always uses the **weak** comparison function, so `W/\"a\"` matches `\"a\"`. A production handler should parse the list and compare weakly (as `http.ServeContent` does); the exercise uses exact matching to stay focused.",
    fence(`// http.ServeContent does the If-None-Match / If-Modified-Since dance for you.
w.Header().Set("ETag", etag)
http.ServeContent(w, r, "report.csv", modTime, bytes.NewReader(data))`),
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"errors"
	"fmt"
	"time"
)

type User struct {
	ID   int
	Name string
}

// fakeDB stands in for a database and counts its queries.
type fakeDB struct {
	users   map[int]User
	queries int
}

func (db *fakeDB) GetUser(id int) (User, error) {
	db.queries++
	u, ok := db.users[id]
	if !ok {
		return User{}, errors.New("user not found")
	}
	return u, nil
}

func (db *fakeDB) Rename(id int, name string) {
	u := db.users[id]
	u.Name = name
	db.users[id] = u
}

type entry struct {
	user      User
	expiresAt time.Time
}

type UserService struct {
	db    *fakeDB
	cache map[int]entry
	ttl   time.Duration
	now   func() time.Time
}

// Get is cache-aside: check the cache, fall back to the DB, then fill the cache.
func (s *UserService) Get(id int) (User, string, error) {
	if e, ok := s.cache[id]; ok && s.now().Before(e.expiresAt) {
		return e.user, "hit", nil
	}
	u, err := s.db.GetUser(id)
	if err != nil {
		return User{}, "miss", err
	}
	s.cache[id] = entry{user: u, expiresAt: s.now().Add(s.ttl)}
	return u, "miss", nil
}

// Rename writes to the source of truth first, then invalidates the cache.
func (s *UserService) Rename(id int, name string) {
	s.db.Rename(id, name)
	delete(s.cache, id)
}

func main() {
	now := time.Date(2026, 1, 1, 12, 0, 0, 0, time.UTC)
	db := &fakeDB{users: map[int]User{1: {ID: 1, Name: "ada"}}}
	svc := &UserService{
		db:    db,
		cache: map[int]entry{},
		ttl:   time.Minute,
		now:   func() time.Time { return now },
	}

	get := func(step string) {
		u, how, err := svc.Get(1)
		fmt.Printf("%-9s %-5s %-4s queries=%d err=%v\\n", step, u.Name, how, db.queries, err)
	}

	get("first")
	get("second")
	now = now.Add(2 * time.Minute)
	get("expired")
	svc.Rename(1, "grace")
	get("renamed")
	get("again")
}`,
    expectedOutput: `first     ada   miss queries=1 err=<nil>
second    ada   hit  queries=1 err=<nil>
expired   ada   miss queries=2 err=<nil>
renamed   grace miss queries=3 err=<nil>
again     grace hit  queries=3 err=<nil>`,
  },
  walkthrough: [
    { lines: [14, 33], text: "`fakeDB` plays the slow source of truth. Its `queries` counter makes the effect of the cache visible: every miss costs one query." },
    { lines: [35, 45], text: "Each cache entry stores the value and an absolute expiry time. The service takes a `now` function instead of calling `time.Now` directly, so the example (and your tests) can move time forward deterministically." },
    { lines: [47, 58], text: "Cache-aside read: a present, unexpired entry is a **hit**. Otherwise query the database and store the result with `now + ttl`. Errors are returned without being cached." },
    { lines: [60, 64], text: "The write path updates the database **first**, then deletes the key. If the delete happened first, a concurrent reader could refill the cache with the old row before the update lands." },
    { lines: [81, 84], text: "The first read misses (1 query), the second hits (still 1 query). Moving the clock forward two minutes, past the one-minute TTL, makes the third read miss again." },
    { lines: [85, 87], text: "After `Rename`, the next read misses and loads the new name; the one after that is a hit. Without the `delete`, readers would see `ada` until the TTL expired." },
  ],
  mistakes: [
    {
      title: 'Updating the cache before (or instead of) the database',
      wrong: `func (s *UserService) Rename(id int, name string) error {
	s.cache.Set(id, User{ID: id, Name: name}, time.Minute)
	return s.db.Rename(id, name) // if this fails, the cache lies
}`,
      right: `func (s *UserService) Rename(id int, name string) error {
	if err := s.db.Rename(id, name); err != nil {
		return err
	}
	s.cache.Delete(id)
	return nil
}`,
      explanation: "If the database write fails or its transaction rolls back, the cache now serves a value that never existed. Write the source of truth first and invalidate afterwards; deleting is also immune to two writers racing to `Set` in the wrong order.",
    },
    {
      title: 'Caching without a TTL',
      wrong: `cache.Set(key, value, 0) // 0 = keep forever`,
      right: `ttl := 5*time.Minute + time.Duration(rand.Int64N(int64(30*time.Second)))
cache.Set(key, value, ttl)`,
      explanation: "Every invalidation scheme has gaps (failed deletes, forgotten code paths, the stale-fill race). A TTL caps how long a wrong value survives. The random jitter (here up to 30 s with `math/rand/v2`) spreads expiries out so a batch of keys does not expire at once and hit the database together.",
    },
    {
      title: 'Caching errors as if they were values',
      wrong: `u, err := db.GetUser(ctx, id)
cache.Set(id, cached{u, err}, time.Minute) // caches "context deadline exceeded"`,
      right: `u, err := db.GetUser(ctx, id)
switch {
case errors.Is(err, ErrNotFound):
	cache.Set(id, cached{err: err}, 10*time.Second) // short negative cache
case err != nil:
	return User{}, err // transient: do not cache
default:
	cache.Set(id, cached{user: u}, time.Minute)
}`,
      explanation: "A timeout is a property of that moment, not of the data. Caching it turns a brief database hiccup into a minute of errors for every caller. Only cache definitive answers, and keep negative entries short.",
    },
    {
      title: 'Putting per-user responses in shared caches',
      wrong: `w.Header().Set("Cache-Control", "max-age=300") // on GET /me`,
      right: `w.Header().Set("Cache-Control", "private, max-age=300")`,
      explanation: "Without `private`, a CDN or corporate proxy may store one user's `/me` response and serve it to the next user who asks for the same URL. Mark per-user responses `private` (or `no-store` for sensitive data).",
    },
  ],
  bestPractices: [
    "Start without a cache, measure, and add one where reads dominate and some staleness is acceptable; write down the staleness budget next to the TTL.",
    "Use cache-aside with **delete on write**, write the database first, and always set a TTL with jitter.",
    "Inject the clock (`now func() time.Time`) so expiry logic is testable without sleeping.",
    "Cache definitive results only; keep negative caching short and never cache transient errors.",
    "Let HTTP do the work where it can: `Cache-Control`, `ETag` and `304 Not Modified` save requests and bandwidth for free.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'A tiny cache-aside loop. What does it print?',
      code: `package main

import "fmt"

func main() {
	cache := map[string]int{}
	loads := 0
	get := func(k string) int {
		if v, ok := cache[k]; ok {
			return v
		}
		loads++
		v := len(k)
		cache[k] = v
		return v
	}
	get("a")
	get("bb")
	get("a")
	delete(cache, "a")
	get("a")
	fmt.Println(loads, len(cache))
}`,
      answer: '3 2',
      explanation: "`a` and `bb` miss (2 loads), the second `a` hits, the delete invalidates `a`, so the last `get` loads again (3). The cache ends holding `a` and `bb`.",
    },
    {
      kind: 'mcq',
      prompt: 'With cache-aside, what should the write path do after updating the database row?',
      options: [
        'Nothing; the TTL will take care of it',
        'Delete the cached key so the next read loads the new row',
        'Delete the cached key *before* updating the database, never after',
        'Set the cache to the value the client sent, without touching the database',
      ],
      answer: 1,
      explanation: "Write the source of truth, then delete. Deleting first leaves a window in which a reader refills the cache with the old row; relying only on the TTL is valid but serves stale data for up to one TTL.",
    },
    {
      kind: 'mcq',
      prompt: 'Which `Cache-Control` value lets a browser store a response but requires it to revalidate with the server before every reuse?',
      options: ['`no-store`', '`no-cache`', '`private`', '`max-age=0, immutable`'],
      answer: 1,
      explanation: "`no-cache` means *store, but revalidate first* (typically with `If-None-Match`). `no-store` forbids storing at all; `private` restricts storage to the user's own cache.",
    },
    {
      kind: 'findbug',
      prompt: 'This loader is called on a cache miss. Under a short database outage, every caller keeps failing for a full minute after the database recovers. Click the line responsible.',
      code: `func (s *Service) load(ctx context.Context, id int) (Product, error) {
	p, err := s.db.Product(ctx, id)
	s.cache.Set(id, result{p: p, err: err}, time.Minute)
	if err != nil {
		return Product{}, err
	}
	return p, nil
}`,
      bugLines: [3],
      explanation: "It caches the result *including* transient errors such as timeouts, so a one-second outage becomes a one-minute one. Check `err` first and only cache successful (or definitively not-found) results.",
    },
  ],
  exercises: [
    {
      id: 'l5-caching-strategies-ex1',
      title: 'ETag and 304 Not Modified',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Make `serveProfile` cache-friendly:",
        "1. Always set `ETag` to `etagFor(profile)` and `Cache-Control` to `private, max-age=60`.\n2. If the request's `If-None-Match` header equals that ETag, respond `304 Not Modified` with **no body**.\n3. Otherwise set `Content-Type: application/json` and write `profile` with status 200.",
        "The tests drive the handler with `httptest.NewRecorder`.",
      ),
      starter: `package main

import (
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"net/http"
	"net/http/httptest"
)

var profile = []byte(\`{"id":1,"name":"ada"}\`)

// etagFor returns a strong ETag: a quoted hash of the body.
func etagFor(body []byte) string {
	sum := sha256.Sum256(body)
	return \`"\` + hex.EncodeToString(sum[:8]) + \`"\`
}

func serveProfile(w http.ResponseWriter, r *http.Request) {
	// TODO: set ETag and Cache-Control, answer 304 when If-None-Match matches.
	w.Header().Set("Content-Type", "application/json")
	w.Write(profile)
}

func main() {
	rec := httptest.NewRecorder()
	serveProfile(rec, httptest.NewRequest("GET", "/me", nil))
	fmt.Println(rec.Code, rec.Header().Get("ETag"))
}`,
      solution: `package main

import (
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"net/http"
	"net/http/httptest"
)

var profile = []byte(\`{"id":1,"name":"ada"}\`)

// etagFor returns a strong ETag: a quoted hash of the body.
func etagFor(body []byte) string {
	sum := sha256.Sum256(body)
	return \`"\` + hex.EncodeToString(sum[:8]) + \`"\`
}

func serveProfile(w http.ResponseWriter, r *http.Request) {
	tag := etagFor(profile)
	w.Header().Set("ETag", tag)
	w.Header().Set("Cache-Control", "private, max-age=60")
	if r.Header.Get("If-None-Match") == tag {
		w.WriteHeader(http.StatusNotModified)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	w.Write(profile)
}

func main() {
	rec := httptest.NewRecorder()
	serveProfile(rec, httptest.NewRequest("GET", "/me", nil))
	fmt.Println(rec.Code, rec.Header().Get("ETag"))
}`,
      hints: [
        "Headers must be set on `w.Header()` before the first `WriteHeader` or `Write` call, so set both caching headers at the top.",
        "Compare `r.Header.Get(\"If-None-Match\")` with the tag, including its quotes.",
        "For the 304 path call `w.WriteHeader(http.StatusNotModified)` and `return` without writing the body.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestFirstRequest(t *testing.T) {
	rec := httptest.NewRecorder()
	serveProfile(rec, httptest.NewRequest("GET", "/me", nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200", rec.Code)
	}
	if got, want := rec.Header().Get("ETag"), etagFor(profile); got != want {
		t.Fatalf("ETag = %q, want %q", got, want)
	}
	if got := rec.Header().Get("Cache-Control"); got != "private, max-age=60" {
		t.Fatalf("Cache-Control = %q, want %q", got, "private, max-age=60")
	}
	if rec.Body.String() != string(profile) {
		t.Fatalf("body = %q, want the profile JSON", rec.Body.String())
	}
}

func TestConditionalRequest(t *testing.T) {
	req := httptest.NewRequest("GET", "/me", nil)
	req.Header.Set("If-None-Match", etagFor(profile))
	rec := httptest.NewRecorder()
	serveProfile(rec, req)
	if rec.Code != http.StatusNotModified {
		t.Fatalf("status = %d, want 304", rec.Code)
	}
	if rec.Body.Len() != 0 {
		t.Fatalf("a 304 must not have a body, got %d bytes", rec.Body.Len())
	}
	if rec.Header().Get("ETag") == "" {
		t.Fatal("a 304 should still carry the ETag header")
	}
}

func TestStaleTag(t *testing.T) {
	req := httptest.NewRequest("GET", "/me", nil)
	req.Header.Set("If-None-Match", "\\"old\\"")
	rec := httptest.NewRecorder()
	serveProfile(rec, req)
	if rec.Code != http.StatusOK || rec.Body.String() != string(profile) {
		t.Fatalf("stale tag: got %d %q, want 200 with the profile", rec.Code, rec.Body.String())
	}
}`,
      },
      expectedOutputDescription: 'All three tests pass: 200 with headers on the first request, 304 with an empty body for a matching tag, 200 for a stale tag.',
    },
  ],
  summary: [
    'Caching trades freshness for speed; decide the staleness budget first.',
    'Cache-aside: read the cache, load on a miss, fill with a TTL; on writes update the store, then delete the key.',
    'Always set a TTL (with jitter): it repairs failed invalidations and the stale-fill race.',
    'Cache definitive answers only; never cache transient errors.',
    'HTTP caching (Cache-Control, ETag, 304) moves caching to clients and proxies; mark per-user data private.',
  ],
  furtherReading: [
    { title: 'RFC 9111: HTTP Caching', url: 'https://www.rfc-editor.org/rfc/rfc9111', kind: 'spec' },
    { title: 'MDN: HTTP caching', url: 'https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/Caching', kind: 'tutorial' },
    { title: 'net/http: ServeContent', url: 'https://pkg.go.dev/net/http#ServeContent', kind: 'package' },
    { title: 'AWS: Caching best practices', url: 'https://aws.amazon.com/caching/best-practices/', kind: 'official', note: 'Cache-aside, write-through, TTLs and thundering herds.' },
  ],
  thinking: {
    model:
      'A cache is a copy of the truth that is allowed to be wrong for a while. Every caching decision is really two: how long you can tolerate it being wrong (the staleness budget), and what repairs it when your invalidation fails (the TTL).',
    questions: [
      'How stale can this data be before a user or a business rule notices?',
      'What is the read-to-write ratio, and how expensive is a miss?',
      'When the data changes, what updates or deletes the cached copy?',
      'If that invalidation fails or races, what eventually fixes the entry?',
      'Is this response per user or shared, and could a shared cache serve it to the wrong person?',
    ],
    approach: [
      'Measure first: find the hot, expensive, rarely changing reads.',
      'Decide the staleness budget per data type and write it down.',
      'Use cache-aside: read, load on miss, fill with a TTL; on write, update the store, then delete the key.',
      'Give every entry a jittered TTL and never cache transient errors.',
      'Add HTTP caching headers for responses clients and proxies may keep, marking per-user data private.',
    ],
    rulesOfThumb: [
      'Every key needs a TTL, even with perfect invalidation.',
      'Delete on write rather than update on write; it avoids writing stale values in a race.',
      'Watch hit rate; a cache with a low hit rate adds latency and complexity for nothing.',
      'Do not cache what you can make fast with an index first.',
    ],
    misconceptions: [
      {
        myth: 'Adding a cache is a pure performance win.',
        reality: 'It adds a second copy that can be stale or wrong, a new failure mode, and memory cost; it pays off only on hot, tolerant reads.',
      },
    ],
    models: ['read-write-ratio', 'name-the-tradeoff', 'measure-before-optimizing'],
  },
}
