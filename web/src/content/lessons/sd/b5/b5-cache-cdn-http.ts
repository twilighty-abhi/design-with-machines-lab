import type { Lesson } from '../../../../types/content.ts'
import { md } from '../b2/md.ts'

export const lesson: Lesson = {
  id: 'b5-cache-cdn-http',
  moduleId: 'b5-m2-caching',
  title: 'CDNs and HTTP caching',
  minutes: 14,
  objectives: [
    'Read and write Cache-Control directives (max-age, s-maxage, no-cache, no-store, private, immutable) correctly',
    'Explain revalidation with ETag and If-None-Match, and what a 304 saves',
    'Decide what a CDN can cache: fingerprinted static assets, public dynamic pages, and what must never be cached',
    'Choose between TTL expiry, versioned URLs and purging for getting new content to users',
  ],
  skills: ['scalability', 'networking', 'backend'],
  intro: md(
    "The cheapest request is one that never reaches your servers. HTTP has a caching model built into the protocol: the origin says, with headers, how long a response may be reused and by whom, and every cache on the path (the browser, a corporate proxy, a **CDN** edge, your own reverse proxy) follows the same rules ([RFC 9111](https://www.rfc-editor.org/rfc/rfc9111)).",
    "A **content delivery network** is a fleet of shared caches (points of presence, PoPs) placed close to users. A hit at the edge is fast for the user, because it saves the long round trip to your region, and free for you, because the origin does no work. The design questions are which responses are safe to share, how long they stay fresh, and how you get a new version out when content changes.",
  ),
  analogy: md(
    "A newspaper with printing plants in every city. The head office (origin) sends each plant the edition along with a note: *valid until 6 am*. Until then, local readers get copies from the local plant. After that, the plant phones head office: *is edition 42 still current?* A one-word *yes* (304) is far cheaper than sending the whole paper again. For a major correction, head office can call every plant and say *pulp edition 42 now* (a purge).",
  ),
  visual: {
    spec: { kind: 'concept', props: { concept: 'cdn' } },
    caption: md(
      "Requests from different locations go to their nearest edge. Watch the first request miss and travel to the origin, then later nearby requests hit at the edge. Change the TTL and see the hit ratio and origin load change. Conceptual simulation; assumptions are listed in the panel.",
    ),
  },
  moreVisuals: [
    {
      spec: { kind: 'scale', props: { scenario: 'add-cache' } },
      caption: md(
        "The same arithmetic one tier further in: every hit is a request the tier behind the cache never sees. Raise the hit rate and watch the database utilization fall. A CDN does this for your whole origin, including the app servers. Queueing-model simulation, not a benchmark.",
      ),
    },
  ],
  internals: md(
    "### Freshness: how long a copy may be reused",
    "- `Cache-Control: max-age=N`: fresh for N seconds after it was generated. Applies to every cache.\n- `s-maxage=N`: overrides `max-age` for **shared** caches only (CDNs, proxies), so you can let the browser keep something for 60 s and the CDN for 10 minutes.\n- `public` / `private`: `private` means only the user's own browser may store it. Use it for anything personalized. A shared cache must not store it.\n- `no-cache`: may be stored, but must be **revalidated** with the origin before every reuse. Not the same as `no-store`.\n- `no-store`: never store at all. Use it for sensitive responses.\n- `immutable` ([RFC 8246](https://www.rfc-editor.org/rfc/rfc8246)): the content at this URL will never change, so the browser need not even revalidate on reload.\n- `stale-while-revalidate=N` ([RFC 5861](https://www.rfc-editor.org/rfc/rfc5861)): after expiry, serve the stale copy for up to N more seconds while refreshing in the background, which hides origin latency from users.",
    "### Validation: is my stale copy still good?",
    "When a stored response expires, the cache doesn't have to download it again. It sends a **conditional request** with the validator it has: `If-None-Match: \"<etag>\"` (or `If-Modified-Since: <date>`). If the content has not changed, the origin answers **304 Not Modified** with no body, and the cache marks its copy fresh again ([RFC 9110, conditional requests](https://www.rfc-editor.org/rfc/rfc9110#name-conditional-requests)). The origin still handles a request, but it may skip rendering and the body transfer.",
    "### The cache key",
    "By default a cache keys on method and URL. `Vary: Accept-Encoding` tells it to keep separate copies per compression. `Vary` on a high-cardinality header such as `Cookie` or `User-Agent` effectively disables sharing. CDNs let you shape the key (drop tracking query parameters, include a device class) because the key decides the hit ratio.",
    "### Getting new content out",
    "1. **Wait for the TTL.** Simple; users see old content for up to the TTL.\n2. **Version the URL.** Put a content hash in static file names (`app.3f9a.js`) and cache them for a year with `immutable`. A deploy changes the HTML to reference new names, so old and new never conflict. Only the HTML needs a short TTL.\n3. **Purge.** Ask the CDN to drop a URL (or a tag/group of URLs) at every edge. Fast, but it is an API call that can fail or lag, and purging a popular object sends a burst of misses to the origin.",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'CDN in front of the origin: static assets from object storage, dynamic pages from Go',
        design: {
          nodes: [
            { id: 'browser', kind: 'client', label: 'Browser (private cache)', x: 80, y: 300 },
            { id: 'cdn', kind: 'cdn', label: 'CDN edge (shared cache)', x: 300, y: 300, replicas: 3, config: { key: 'host + path + selected query', purge: 'by URL or tag' } },
            { id: 'lb', kind: 'load-balancer', label: 'Origin LB', x: 520, y: 200 },
            { id: 'api', kind: 'go-service', label: 'Go app: sets Cache-Control, ETag', x: 740, y: 200, replicas: 3 },
            { id: 's3', kind: 'object-storage', label: 'Static assets (fingerprinted)', x: 600, y: 450 },
            { id: 'db', kind: 'postgres', label: 'Postgres', x: 920, y: 330 },
          ],
          edges: [
            { id: 'b-cdn', from: 'browser', to: 'cdn', protocol: 'https' },
            { id: 'cdn-lb', from: 'cdn', to: 'lb', protocol: 'https', label: 'misses + revalidations' },
            { id: 'lb-api', from: 'lb', to: 'api', protocol: 'http' },
            { id: 'cdn-s3', from: 'cdn', to: 's3', protocol: 's3', label: 'misses only' },
            { id: 'api-db', from: 'api', to: 'db', protocol: 'sql' },
          ],
          flows: [
            {
              id: 'static', name: 'GET /static/app.3f9a.js', steps: [
                { edge: 'b-cdn', note: 'max-age=31536000, immutable: an edge hit almost always' },
                { edge: 'b-cdn', reverse: true },
              ],
            },
            {
              id: 'reval', name: 'GET /products/7 after expiry', steps: [
                { edge: 'b-cdn', note: 'edge copy is stale (s-maxage passed)' },
                { edge: 'cdn-lb', note: 'If-None-Match: "a1b2"' },
                { edge: 'lb-api' },
                { edge: 'api-db', note: 'read version only' },
                { edge: 'api-db', reverse: true },
                { edge: 'lb-api', reverse: true, note: '304 Not Modified, no body' },
                { edge: 'cdn-lb', reverse: true },
                { edge: 'b-cdn', reverse: true, note: 'edge serves its copy, now fresh again' },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "Fingerprinted static assets come from object storage through the CDN and almost never reach the origin. Public dynamic pages carry an `s-maxage` and an ETag, so after expiry the edge revalidates cheaply. Personalized responses are marked `private` and pass straight through.",
    ),
  },
  tradeoffs: md(
    "- **Long TTL**: highest hit ratio and lowest origin load; users may see stale content for up to the TTL unless you purge. Best for versioned static files.\n- **Short TTL + revalidation (ETag)**: content is never older than the TTL and unchanged content costs only a 304. The origin still takes a request per object per edge per TTL.\n- **`no-cache`**: always correct, but every request still costs an origin round trip, though a cheap one.\n- **Versioned URLs**: instant, conflict-free rollout for assets; requires a build step and HTML that must itself be short-lived.\n- **Purge**: precise and fast; an extra failure mode (purge API down or slow), and a purge of a hot object creates a miss burst. Pair with request coalescing at the edge.\n- **Caching dynamic pages at the edge**: big wins for public pages (product pages, articles). Risky for anything that could be personalized: one wrong header can show one user's page to another.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"crypto/sha256"
	"fmt"
	"strconv"
	"strings"
)

type Response struct {
	Status       int
	Body         string
	ETag         string
	CacheControl string
}

// Origin is the application server. It sets Cache-Control and ETag and
// answers a matching If-None-Match with 304 Not Modified (no body).
type Origin struct {
	content map[string]string
	hits    int
}

func etagOf(body string) string {
	sum := sha256.Sum256([]byte(body))
	return fmt.Sprintf("%q", fmt.Sprintf("%x", sum[:4]))
}

func (o *Origin) Serve(path, ifNoneMatch string) Response {
	o.hits++
	body := o.content[path]
	tag := etagOf(body)
	cc := "public, max-age=60"
	if strings.HasPrefix(path, "/static/") { // fingerprinted file names never change
		cc = "public, max-age=31536000, immutable"
	}
	if ifNoneMatch == tag {
		return Response{Status: 304, ETag: tag, CacheControl: cc}
	}
	return Response{Status: 200, Body: body, ETag: tag, CacheControl: cc}
}

func maxAge(cc string) int {
	for d := range strings.SplitSeq(cc, ",") {
		if v, ok := strings.CutPrefix(strings.TrimSpace(d), "max-age="); ok {
			n, _ := strconv.Atoi(v)
			return n
		}
	}
	return 0
}

type entry struct {
	resp     Response
	storedAt int // seconds, from an injected clock
}

// Edge is one CDN point of presence: a shared cache in front of the origin.
type Edge struct {
	origin *Origin
	cache  map[string]entry
}

func (e *Edge) Get(now int, path string) string {
	ent, ok := e.cache[path]
	switch {
	case ok && now-ent.storedAt < maxAge(ent.resp.CacheControl):
		return "HIT         " + ent.resp.Body
	case ok: // stale: ask the origin whether our copy is still current
		r := e.origin.Serve(path, ent.resp.ETag)
		if r.Status == 304 {
			ent.storedAt = now
			e.cache[path] = ent
			return "REVALIDATED " + ent.resp.Body
		}
		e.cache[path] = entry{r, now}
		return "REFRESHED   " + r.Body
	}
	r := e.origin.Serve(path, "")
	e.cache[path] = entry{r, now}
	return "MISS        " + r.Body
}

func (e *Edge) Purge(path string) { delete(e.cache, path) }

func main() {
	o := &Origin{content: map[string]string{
		"/price":              "price=10",
		"/static/app.3f9a.js": "console.log(1)",
	}}
	edge := &Edge{origin: o, cache: map[string]entry{}}
	requests := 0
	get := func(t int, p string) {
		requests++
		fmt.Printf("t=%-6d %-20s %s\\n", t, p, edge.Get(t, p))
	}

	get(0, "/price")
	get(10, "/price")
	get(70, "/price") // stale after 60 s; ETag still matches
	o.content["/price"] = "price=12"
	get(100, "/price") // fresh copy from t=70 is served: stale data!
	get(131, "/price")
	o.content["/price"] = "price=15"
	edge.Purge("/price") // explicit invalidation after the write
	get(140, "/price")
	for _, t := range []int{0, 3600, 86400} {
		get(t, "/static/app.3f9a.js")
	}
	fmt.Printf("origin saw %d of %d requests\\n", o.hits, requests)
}`,
    expectedOutput: `t=0      /price               MISS        price=10
t=10     /price               HIT         price=10
t=70     /price               REVALIDATED price=10
t=100    /price               HIT         price=10
t=131    /price               REFRESHED   price=12
t=140    /price               MISS        price=15
t=0      /static/app.3f9a.js  MISS        console.log(1)
t=3600   /static/app.3f9a.js  HIT         console.log(1)
t=86400  /static/app.3f9a.js  HIT         console.log(1)
origin saw 5 of 9 requests`,
  },
  walkthrough: [
    { lines: [17, 41], text: "The origin sets `Cache-Control` per path and an `ETag` derived from the body (a short SHA-256 prefix). If the request's `If-None-Match` equals the current tag, it answers **304** with no body." },
    { lines: [43, 51], text: "A minimal `max-age` parser using `strings.SplitSeq` and `strings.CutPrefix`. Real caches also honor `s-maxage`, `no-store`, `private` and more; the exercise covers those." },
    { lines: [53, 84], text: "The edge: a map from path to stored response and the time it was stored, read against an **injected** clock (`now`) so the output is deterministic. Fresh means a hit; stale means a conditional request; a 304 refreshes the stored time, a 200 replaces the copy. `Purge` simply deletes the entry." },
    { lines: [98, 103], text: "`/price` misses at t=0, hits at t=10, and at t=70 is stale but unchanged, so a 304 revalidates it. The origin then changes the price, but at t=100 the edge still serves `price=10`: it is within 60 s of the revalidation. That window is the price of a TTL. At t=131 the copy is stale again and the changed ETag brings back the new body." },
    { lines: [104, 106], text: "After the next change the application **purges** the path, so the very next request misses and sees `price=15` with no stale window." },
    { lines: [107, 111], text: "The fingerprinted script is cached for a year: one miss, then hits a day later. Overall the origin handled 5 of 9 requests, and one of those was a body-less 304." },
  ],
  failureExperiment: {
    spec: { kind: 'concept', props: { concept: 'cdn' } },
    instructions: md(
      "**Simulation**, then Go.",
      "1. In the CDN visual, set a very short TTL and watch the origin request rate climb with the number of edges: each PoP misses independently, so origin load grows with PoP count × objects ÷ TTL.\n2. In the Go example, change the origin's `max-age=60` to `no-cache` (and make `maxAge` return 0 for it). Predict how many requests reach the origin now. Every request after the first becomes a revalidation, so all 6 `/price` requests reach the origin, although only 3 return a body.\n3. Remove the `Purge` call and predict what t=140 returns. The edge revalidated at t=131, so it serves `price=12`, now stale, until t=191.\n4. Thought experiment: the app adds `Set-Cookie` and personalized prices to `/price` but keeps `public, max-age=60`. What does the second user from the same PoP see? Mark it `private`, or remove the personalization from the cached response.",
    ),
  },
  production: md(
    "- **Default to safe**: let the application set explicit `Cache-Control` on every response, and make authenticated responses `private, no-store` or `private, no-cache` unless you have reasoned otherwise. A misconfigured edge caching personalized pages is a data leak.\n- **Fingerprint static assets** in the build and serve them with a one-year TTL and `immutable`; keep HTML short-lived.\n- **Watch hit ratio per path** at the CDN, origin request rate, and 304 rate. A sudden drop in hit ratio (a new query parameter, a `Vary: Cookie`) shows up as origin load.\n- **Shape the cache key**: strip tracking parameters, normalize case, and avoid `Vary` on high-cardinality headers.\n- **Protect the origin from miss bursts**: enable request coalescing at the edge (many CDNs collapse concurrent misses for the same key into one origin fetch), use `stale-while-revalidate`, and consider an origin shield (a mid-tier cache) so not every edge goes to the origin.\n- **Errors**: `stale-if-error` ([RFC 5861](https://www.rfc-editor.org/rfc/rfc5861)) lets caches serve a stale copy when the origin fails, turning an outage into staleness.",
  ),
  mistakes: [
    {
      title: 'Confusing no-cache with no-store',
      wrong: `w.Header().Set("Cache-Control", "no-cache") // "don't cache the bank balance"`,
      right: `w.Header().Set("Cache-Control", "private, no-store")`,
      explanation: "`no-cache` allows storing and requires revalidation before reuse. For sensitive data that must never be written to a cache, use `no-store` (and `private` so no shared cache keeps it).",
    },
    {
      title: 'Caching personalized responses as public',
      explanation: "A page that depends on the cookie but carries `public, max-age=...` is shared between users at the edge. Either mark it `private`, or split it: a cacheable public shell plus a small private API call for the user-specific part.",
    },
    {
      title: 'Long TTLs on unversioned URLs',
      explanation: "`/app.js` with `max-age=31536000` cannot be updated: browsers will keep the old file for a year, and purging the CDN does not purge browsers. Long TTLs belong on URLs whose content never changes, i.e. fingerprinted names.",
    },
    {
      title: 'ETags that change on every response',
      explanation: "An ETag built from something that changes per request (a timestamp, a random id, a per-server value behind a load balancer) never matches, so every revalidation returns a full 200. Derive it from the content or a content version.",
    },
  ],
  bestPractices: [
    "Set Cache-Control explicitly on every response; never rely on a cache's heuristics.",
    "Fingerprint static assets and cache them for a year with `immutable`; keep HTML and APIs short-lived with ETags.",
    "Use `s-maxage` to give the CDN a longer TTL than browsers when you can purge the CDN but not browsers.",
    "Mark anything user-specific `private`, and sensitive data `no-store`.",
    "Monitor edge hit ratio and origin request rate per path; treat cache-key changes as performance changes.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'A cache stores a response with `max-age=30` and refetches once it is 30 seconds old or older. Requests arrive at the listed times. How many reach the origin?',
      code: `package main

import "fmt"

func main() {
	maxAge := 30 // Cache-Control: max-age=30 on every response
	storedAt := -1
	origin := 0
	for _, t := range []int{0, 10, 29, 30, 45, 61} {
		if storedAt < 0 || t-storedAt >= maxAge {
			origin++
			storedAt = t
		}
	}
	fmt.Println("origin requests:", origin)
}`,
      answer: `origin requests: 3`,
      explanation: "t=0 misses and stores. t=10 and t=29 are fresh. t=30 is exactly 30 s old, so it refetches and stores at 30. t=45 is fresh. t=61 is 31 s old and refetches. Three origin requests.",
    },
    {
      kind: 'mcq',
      prompt: 'A response has `Cache-Control: public, max-age=60, s-maxage=600`. How long may a CDN edge serve it without revalidating, and how long may the browser?',
      options: ['60 s and 60 s', '600 s and 60 s', '600 s and 600 s', '60 s and 600 s'],
      answer: 1,
      explanation: "`s-maxage` applies only to shared caches and overrides `max-age` there. The browser is a private cache and uses `max-age`.",
    },
    {
      kind: 'mcq',
      prompt: 'What does a 304 Not Modified response save compared with a 200?',
      options: [
        'The round trip to the origin',
        'The response body transfer (and often the rendering work); the request still reaches the origin',
        'Nothing; it is just a different status code',
        'The TLS handshake',
      ],
      answer: 1,
      explanation: "Revalidation still costs a round trip and an origin request. What it saves is regenerating and transferring the body, which matters for large or expensive responses.",
    },
    {
      kind: 'mcq',
      prompt: 'You deploy a new `app.js` but users keep running the old version for days, even after you purge the CDN. Most likely cause?',
      options: [
        'The CDN purge failed',
        'Browsers cached `/app.js` with a long max-age; purging the CDN does not clear browser caches. Use fingerprinted file names.',
        'ETags are disabled',
        'The origin returned 304',
      ],
      answer: 1,
      explanation: "Private caches are out of your reach. Long TTLs are only safe on URLs whose content never changes.",
    },
  ],
  exercises: [
    {
      id: 'b5-cdn-shared-ttl',
      title: 'SharedTTL: how long may a CDN keep this?',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement `SharedTTL(cacheControl string) (ttl int, storable bool)` from the point of view of a **shared** cache:",
        "- `no-store` or `private` anywhere means not storable: `(0, false)`.\n- `s-maxage=N` takes precedence over `max-age=N`.\n- Otherwise `max-age=N`.\n- No freshness directive (including plain `no-cache`) means storable but immediately stale: `(0, true)`.",
        "Directives are comma-separated, case-insensitive and may be surrounded by spaces. The value may be quoted (`max-age=\"30\"`); a malformed value counts as 0. Ignore directives you don't know (`public`, `immutable`).",
      ),
      starter: `package main

import (
	"fmt"
	"strconv"
	"strings"
)

// SharedTTL decides how a shared cache (a CDN or reverse proxy) may store a
// response, given its Cache-Control header value.
//
//   - "no-store" or "private" anywhere: not storable -> (0, false)
//   - "s-maxage=N" (shared caches only) takes precedence over "max-age=N"
//   - otherwise "max-age=N"
//   - "no-cache" without the above: storable, but must revalidate -> (0, true)
//   - no freshness directive at all: (0, true)
//
// Directives are comma-separated, case-insensitive, and may have spaces.
// A malformed number counts as 0.
func SharedTTL(cacheControl string) (ttl int, storable bool) {
	// TODO: split on ",", trim, lower-case, and handle each directive.
	_ = strings.Split
	_ = strconv.Atoi
	return 0, true
}

func main() {
	fmt.Println(SharedTTL("public, max-age=60, s-maxage=300"))
}`,
      solution: `package main

import (
	"fmt"
	"strconv"
	"strings"
)

// SharedTTL decides how a shared cache (a CDN or reverse proxy) may store a
// response, given its Cache-Control header value.
//
//   - "no-store" or "private" anywhere: not storable -> (0, false)
//   - "s-maxage=N" (shared caches only) takes precedence over "max-age=N"
//   - otherwise "max-age=N"
//   - "no-cache" without the above: storable, but must revalidate -> (0, true)
//   - no freshness directive at all: (0, true)
//
// Directives are comma-separated, case-insensitive, and may have spaces.
// A malformed number counts as 0.
func SharedTTL(cacheControl string) (ttl int, storable bool) {
	maxAge, sMaxAge := -1, -1
	for d := range strings.SplitSeq(cacheControl, ",") {
		d = strings.ToLower(strings.TrimSpace(d))
		name, val, _ := strings.Cut(d, "=")
		switch name {
		case "no-store", "private":
			return 0, false
		case "max-age":
			maxAge = atoi(val)
		case "s-maxage":
			sMaxAge = atoi(val)
		}
	}
	switch {
	case sMaxAge >= 0:
		return sMaxAge, true
	case maxAge >= 0:
		return maxAge, true
	}
	return 0, true
}

func atoi(s string) int {
	n, err := strconv.Atoi(strings.Trim(s, \`"\`))
	if err != nil || n < 0 {
		return 0
	}
	return n
}

func main() {
	fmt.Println(SharedTTL("public, max-age=60, s-maxage=300"))
}`,
      hints: [
        "`strings.SplitSeq(cc, \",\")` iterates directives; `strings.Cut(d, \"=\")` separates name from value.",
        "Lower-case and trim each directive before comparing. Return immediately on `no-store` or `private`.",
        "Remember `s-maxage` and `max-age` separately (start at -1 for 'absent'), and decide after the loop.",
      ],
      check: { type: 'test', testCode: `package main

import "testing"

func TestSharedTTL(t *testing.T) {
	tests := []struct {
		cc       string
		ttl      int
		storable bool
	}{
		{"public, max-age=60", 60, true},
		{"max-age=60, s-maxage=300", 300, true},
		{"s-maxage=0, max-age=600", 0, true},
		{"  Max-Age=120 ", 120, true},
		{"private, max-age=60", 0, false},
		{"max-age=60, no-store", 0, false},
		{"NO-STORE", 0, false},
		{"no-cache", 0, true},
		{"", 0, true},
		{"max-age=abc", 0, true},
		{\`max-age="30"\`, 30, true},
		{"public, max-age=31536000, immutable", 31536000, true},
	}
	for _, tc := range tests {
		ttl, ok := SharedTTL(tc.cc)
		if ttl != tc.ttl || ok != tc.storable {
			t.Errorf("SharedTTL(%q) = (%d, %v), want (%d, %v)", tc.cc, ttl, ok, tc.ttl, tc.storable)
		}
	}
}` },
      expectedOutputDescription: 'All header cases pass, including s-maxage precedence, private, no-store, quoted values and malformed numbers.',
    },
  ],
  realWorld: md(
    "- **RFC 9111** is the current HTTP caching standard, defining freshness, `s-maxage`, `private`, `no-store` and how shared and private caches differ ([RFC 9111](https://www.rfc-editor.org/rfc/rfc9111)).\n- **web.dev** describes the common pattern of long-lived fingerprinted assets plus short-lived, revalidated HTML ([Prevent unnecessary network requests with the HTTP Cache](https://web.dev/articles/http-cache)).\n- **MDN** documents every `Cache-Control` directive with browser support notes ([Cache-Control](https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Cache-Control)).",
  ),
  goConnection: {
    lessons: ['l5-net-http-handlers', 'l5-middleware-essentials', 'l5-responses-json', 'l5-caching-strategies'],
    note: md(
      "In Go you set caching headers with `w.Header().Set(\"Cache-Control\", ...)` and `w.Header().Set(\"ETag\", ...)` before writing the body. `http.ServeContent` (used by `http.FileServer`) already implements conditional requests: given a modification time or an ETag header it answers `If-None-Match` / `If-Modified-Since` with 304 for you. A small middleware that sets `Cache-Control` per route group keeps the policy in one place, and `httptest.NewRecorder` makes it easy to test that authenticated routes never get `public`.",
    ),
  },
  summary: [
    'HTTP caching is controlled by the origin through Cache-Control; every cache on the path follows the same rules.',
    'max-age is for everyone, s-maxage for shared caches; private keeps responses out of CDNs; no-store keeps them out of every cache.',
    'ETag plus If-None-Match turns an expired copy into a cheap 304 instead of a full download.',
    'Fingerprinted static assets can be cached for a year; HTML and APIs need short TTLs, revalidation or purges.',
    'Every edge hit is load the origin never sees, but one wrong header can share private data.',
  ],
  furtherReading: [
    { title: 'RFC 9111: HTTP Caching', url: 'https://www.rfc-editor.org/rfc/rfc9111', kind: 'spec' },
    { title: 'RFC 9110: HTTP Semantics (conditional requests)', url: 'https://www.rfc-editor.org/rfc/rfc9110', kind: 'spec' },
    { title: 'RFC 5861: stale-while-revalidate and stale-if-error', url: 'https://www.rfc-editor.org/rfc/rfc5861', kind: 'spec' },
    { title: 'web.dev: Prevent unnecessary network requests with the HTTP Cache', url: 'https://web.dev/articles/http-cache', kind: 'tutorial' },
    { title: 'MDN: Cache-Control', url: 'https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Cache-Control', kind: 'official' },
  ],
  glossary: ['sd-cdn', 'sd-http-caching', 'sd-ttl', 'sd-cache-hit-ratio', 'sd-etag'],
  thinking: {
    model:
      "Every response carries its own instructions to every cache between you and the user. Write `Cache-Control` as if a stranger's CDN will obey it literally, because it will: the question is always who may keep this copy, for how long, and how they check it is still good.",
    questions: [
      'Is this response the same for every user, or does it depend on cookies, auth or headers?',
      'If a stale copy is served for the whole TTL, what is the worst that happens?',
      'Does the URL change when the content changes (a fingerprint or version in the path)?',
      'Can an expired copy be revalidated cheaply with an ETag or Last-Modified?',
      'Which request headers change the response, and are they listed in Vary or part of the cache key?',
    ],
    approach: [
      'Sort responses into three buckets: per-user (private or no-store), shared but changing (short s-maxage plus revalidation), immutable assets (long max-age with a fingerprinted URL).',
      'Decide the staleness each bucket can tolerate and turn it into max-age and s-maxage values.',
      'Add a strong, content-derived ETag so expired copies come back as 304s instead of full bodies.',
      'Check Vary and the CDN cache key so variants (language, encoding) never mix and per-user data never lands in a shared key.',
      'Plan how to fix a mistake: purge by URL or tag, and keep TTLs on unversioned URLs short enough to wait out.',
    ],
    rulesOfThumb: [
      'Fingerprinted assets: cache for a year with immutable. HTML: short TTL or no-cache plus revalidation.',
      'Anything that reads a cookie or Authorization header is private unless you have proved otherwise.',
      "no-cache means 'revalidate before use', not 'do not store'; no-store is the one that keeps data out of caches.",
      'An ETag must be derived from content; one that changes on every response turns revalidation into full downloads.',
    ],
    misconceptions: [
      {
        myth: 'no-cache stops the response from being cached.',
        reality: 'no-cache allows storing but requires revalidation before each use; no-store forbids storing.',
      },
      {
        myth: 'A CDN only caches what you configure in the CDN console.',
        reality: 'Most CDNs honour origin Cache-Control headers by default, so one wrong header on a personalized page can share it.',
      },
    ],
    models: ['read-write-ratio', 'think-like-an-attacker', 'boundaries-and-contracts'],
  },
}
