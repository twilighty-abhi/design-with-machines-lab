import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l5c.ts'

export const lesson: Lesson = {
  id: 'l5-redis',
  moduleId: 'l5-m22-redis',
  title: 'Redis with go-redis',
  minutes: 14,
  glossary: ['sd-redis-persistence', 'sd-ttl', 'sd-cache-aside', 'sd-eviction-policy', 'sd-distributed-lock', 'sd-connection-pool'],
  objectives: [
    'Connect to Redis with github.com/redis/go-redis/v9 and configure timeouts',
    'Cache JSON values with GET and SET plus an expiry, and tell a miss (redis.Nil) from a failure',
    'Use INCR and pipelines for atomic counters without read-modify-write races',
    'Keep the service working when Redis is slow or down',
  ],
  skills: ['backend', 'performance'],
  intro: md(
    "Redis is an in-memory data structure server: strings, hashes, lists, sets, sorted sets and more, each manipulated by atomic commands over a TCP connection. Go backends use it as a **shared cache** (every instance sees the same entries, and they survive a deploy), for **atomic counters** (rate limits, view counts), for **sessions**, and for lightweight **pub/sub**.",
    "The Go client most teams use is `github.com/redis/go-redis/v9`. Like `database/sql`, a `*redis.Client` is a concurrency-safe **connection pool**: create one at startup, share it, close it at shutdown. Every command takes a `context.Context` and returns a typed command value (`*StringCmd`, `*IntCmd`...) whose `Result`, `Val` or `Err` methods give you the reply.",
    "The sandbox has no network or Redis server, so the Redis code here is shown statically. The exercise builds the same cache-aside logic against a narrow interface, which is also how you make Redis-using code testable.",
  ),
  analogy: md(
    "Redis is a shared whiteboard in the office hallway. Anyone can read or write a cell instantly, and the whiteboard itself does `+1` on a cell, so two people incrementing at once never lose a tally. Notes written with an expiry are wiped automatically. It is fast because it lives in memory; if the building loses power, whatever wasn't copied elsewhere may be gone, so the real records still live in the filing cabinet (your database).",
  ),
  visual: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Cache-aside with Redis',
        showValidation: false,
        design: {
          nodes: [
            { id: 'client', kind: 'client', label: 'Client', x: 120, y: 300 },
            { id: 'api', kind: 'go-service', label: 'Go API', x: 420, y: 300, replicas: 3 },
            { id: 'redis', kind: 'redis', label: 'Redis', x: 760, y: 160, config: { maxmemory: '2gb', policy: 'allkeys-lru' } },
            { id: 'db', kind: 'postgres', label: 'Postgres', x: 760, y: 440 },
          ],
          edges: [
            { id: 'e1', from: 'client', to: 'api', protocol: 'https', label: 'GET /users/42' },
            { id: 'e2', from: 'api', to: 'redis', protocol: 'redis', label: 'GET / SET user:42' },
            { id: 'e3', from: 'api', to: 'db', protocol: 'sql', label: 'SELECT on miss' },
          ],
          flows: [
            {
              id: 'hit',
              name: 'Cache hit',
              steps: [
                { edge: 'e1', note: 'Request reaches any API instance.' },
                { edge: 'e2', note: 'GET user:42 finds the JSON value.' },
                { edge: 'e2', reverse: true, note: 'One fast round trip; the database is not touched.' },
                { edge: 'e1', reverse: true, note: '200 OK from cached data.' },
              ],
            },
            {
              id: 'miss',
              name: 'Cache miss',
              steps: [
                { edge: 'e1', note: 'Request reaches an API instance.' },
                { edge: 'e2', note: 'GET user:42 returns nil (redis.Nil in Go).' },
                { edge: 'e3', note: 'Load the row from the source of truth.' },
                { edge: 'e3', reverse: true, note: 'Row returned.' },
                { edge: 'e2', note: 'SET user:42 <json> EX 600 fills the cache for every instance.' },
                { edge: 'e1', reverse: true, note: '200 OK.' },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "Play the **Cache hit** and **Cache miss** flows. Because Redis sits outside the API processes, a value cached by one instance serves all three replicas, and it survives a deploy. The price is a network round trip per lookup, which is why some services put a small in-process cache in front of Redis too. Diagram positions and config values are illustrative.",
    ),
  },
  internals: md(
    "### The client is a pool",
    "`redis.NewClient(&redis.Options{Addr: ...})` does not connect immediately; connections are dialed on demand and kept in a pool (`PoolSize` defaults to 10 per CPU as reported by `runtime.GOMAXPROCS`). Call `Ping` at startup to fail fast, set `ReadTimeout`/`WriteTimeout` so a stuck Redis cannot stall your handlers, and `Close` the client at shutdown. `redis.ParseURL(\"redis://user:pass@host:6379/0\")` builds `Options` from a URL.",
    "### Commands return typed results",
    "`rdb.Get(ctx, key)` returns a `*redis.StringCmd`. `.Result()` gives `(string, error)`, `.Bytes()` gives `([]byte, error)`, `.Err()` just the error. A missing key is reported as the sentinel error **`redis.Nil`**, not as an empty string. Check it with `errors.Is(err, redis.Nil)` before treating an error as a failure.",
    "### Atomicity",
    "Redis executes commands one at a time, so each command is atomic. `INCR` creates the key at 0 if needed and increments it; two API instances incrementing concurrently never lose an update, unlike `GET` then `SET` from Go. Multi-step logic needs `MULTI/EXEC` (`TxPipeline`), `WATCH` for optimistic locking, or a Lua script.",
    "### Pipelines",
    "Each command normally costs one round trip. A pipeline buffers commands and sends them together; `Exec` returns once all replies arrive. The command values you got from `pipe.Incr(...)` are filled in after `Exec`, so read `.Val()` only then.",
    "### Expiry and memory",
    "`SET key value EX seconds` (the `expiration` argument of `Set`) attaches a TTL; Redis removes expired keys lazily on access and with a background sampler. When `maxmemory` is reached, the configured eviction policy (for a cache, typically `allkeys-lru` or `allkeys-lfu`) decides what goes. Redis persistence (RDB snapshots, AOF) is optional; treat a cache as disposable.",
  ),
  deepDive: md(
    "### Pub/Sub",
    "Pub/Sub delivers each published message to the subscribers connected **at that moment**. Nothing is stored, so a subscriber that is offline misses messages. That is fine for cache-invalidation hints or live UI updates, not for jobs (use Redis Streams or a real queue, next lessons).",
    fence(`sub := rdb.Subscribe(ctx, "user-updated")
defer sub.Close()
go func() {
	for msg := range sub.Channel() {
		cache.Delete(msg.Payload) // drop the local copy
	}
}()

// elsewhere, after a write:
rdb.Publish(ctx, "user-updated", "user:42")`),
    "### SET NX for simple locks and idempotency keys",
    fence(`ok, err := rdb.SetNX(ctx, "idem:"+requestID, "1", 24*time.Hour).Result()
if err != nil {
	return err
}
if !ok {
	return ErrDuplicate // someone already processed this request
}`),
    "A single-instance `SET NX` with a TTL is a reasonable *lease* or deduplication marker. It is not a correct distributed lock under failover; see the system design track before relying on Redis locks for safety.",
    "### Testing",
    "Hide the client behind a small interface with only the calls you use (as in the exercise) and test against an in-memory fake. For integration tests, run a real Redis in a container; tools such as Testcontainers make that scriptable.",
  ),
  example: {
    runnable: false,
    notRunnableReason: 'Needs the third-party module github.com/redis/go-redis/v9 and a Redis server on localhost:6379; the sandbox has neither network nor external modules.',
    code: `package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"time"

	"github.com/redis/go-redis/v9"
)

type User struct {
	ID   int    \`json:"id"\`
	Name string \`json:"name"\`
}

// getUser is cache-aside over Redis: GET, and on redis.Nil load and SET with a TTL.
func getUser(ctx context.Context, rdb *redis.Client, id int) (User, error) {
	key := fmt.Sprintf("user:%d", id)
	b, err := rdb.Get(ctx, key).Bytes()
	switch {
	case err == nil:
		var u User
		if err := json.Unmarshal(b, &u); err == nil {
			return u, nil
		}
	case errors.Is(err, redis.Nil):
		// Miss: the key does not exist (or has expired).
	default:
		log.Printf("redis GET %s: %v; serving from the database", key, err)
	}

	u := User{ID: id, Name: "ada"} // stands in for a database query
	if b, err := json.Marshal(u); err == nil {
		if err := rdb.Set(ctx, key, b, 10*time.Minute).Err(); err != nil {
			log.Printf("redis SET %s: %v", key, err)
		}
	}
	return u, nil
}

func main() {
	ctx := context.Background()
	rdb := redis.NewClient(&redis.Options{
		Addr:         "localhost:6379",
		ReadTimeout:  200 * time.Millisecond,
		WriteTimeout: 200 * time.Millisecond,
	})
	defer rdb.Close()

	if err := rdb.Ping(ctx).Err(); err != nil {
		log.Fatalf("redis: %v", err)
	}

	u, err := getUser(ctx, rdb, 42)
	if err != nil {
		log.Fatal(err)
	}
	fmt.Println("user:", u.Name)

	// INCR is atomic on the server: no read-modify-write race between instances.
	views, err := rdb.Incr(ctx, "views:home").Result()
	if err != nil {
		log.Fatal(err)
	}
	fmt.Println("views:", views)

	// TxPipeline sends both commands in one round trip inside MULTI/EXEC.
	// ExpireNX (Redis 7+) sets the TTL only once, so the window stays fixed.
	pipe := rdb.TxPipeline()
	hits := pipe.Incr(ctx, "rl:203.0.113.7")
	pipe.ExpireNX(ctx, "rl:203.0.113.7", time.Minute)
	if _, err := pipe.Exec(ctx); err != nil {
		log.Fatal(err)
	}
	fmt.Println("requests this minute:", hits.Val())
}`,
  },
  walkthrough: [
    { lines: [20, 33], text: "`GET` returns the value as bytes. Three outcomes: a hit (decode and return), `redis.Nil` (a normal miss, not an error), or a real failure (timeout, connection refused), which is logged while the request carries on from the database." },
    { lines: [35, 42], text: "On a miss, load from the source of truth and `SET` the JSON with a 10-minute expiry. A failed `SET` is logged, not returned: the cache is an optimization, so the user still gets their answer." },
    { lines: [44, 55], text: "One client per process: it owns the connection pool. Short read and write timeouts bound how long a sick Redis can delay a request; `Ping` makes misconfiguration fail at startup instead of on the first request." },
    { lines: [63, 68], text: "`INCR` increments atomically on the server and returns the new value as `int64`. Doing `GET`, `+1`, `SET` in Go would lose updates when two instances race." },
    { lines: [70, 78], text: "A transactional pipeline sends `INCR` and `EXPIRE ... NX` in one round trip and runs them as a unit: a common fixed-window rate-limit counter. The `NX` matters: a plain `EXPIRE` on every request would push the expiry forward each time, so a client that never pauses for a full minute would keep one ever-growing counter. `hits.Val()` is only meaningful after `Exec` returns." },
  ],
  mistakes: [
    {
      title: 'Treating a cache miss as an error',
      wrong: `val, err := rdb.Get(ctx, key).Result()
if err != nil {
	return User{}, err // returns "redis: nil" to the client on every miss
}`,
      right: `val, err := rdb.Get(ctx, key).Result()
switch {
case errors.Is(err, redis.Nil):
	return loadAndFill(ctx, key)
case err != nil:
	log.Printf("redis: %v", err)
	return loadFromDB(ctx, key)
}`,
      explanation: "A missing key is reported as the error `redis.Nil` (its text is `redis: nil`). Code that only checks `err != nil` turns every cold key into a 500. Handle `redis.Nil` as the normal miss path.",
    },
    {
      title: 'Read-modify-write counters from Go',
      wrong: `n, _ := rdb.Get(ctx, "views").Int()
rdb.Set(ctx, "views", n+1, 0)`,
      right: `n, err := rdb.Incr(ctx, "views").Result()`,
      explanation: "Two instances can both read 41 and both write 42, losing a view. `INCR` performs the read and write inside Redis atomically.",
    },
    {
      title: 'Making Redis a hard dependency of every request',
      wrong: `if err := rdb.Get(ctx, key).Err(); err != nil && !errors.Is(err, redis.Nil) {
	http.Error(w, "cache unavailable", http.StatusServiceUnavailable)
	return
}`,
      right: `// Treat cache errors as misses: log, count, and serve from the database.
// Pair this with timeouts so a slow Redis costs milliseconds, not seconds.`,
      explanation: "If a cache outage takes the API down, the cache has made the system *less* available. Degrade to the database with short timeouts, and protect the database with coalescing or rate limiting in case the cache stays down.",
    },
    {
      title: 'Using KEYS in production',
      wrong: `keys, _ := rdb.Keys(ctx, "user:*").Result() // blocks Redis while it walks every key`,
      right: `iter := rdb.Scan(ctx, 0, "user:*", 100).Iterator()
for iter.Next(ctx) {
	fmt.Println(iter.Val())
}
if err := iter.Err(); err != nil {
	return err
}`,
      explanation: "Redis runs commands one at a time, so `KEYS` over millions of keys stalls every other client. `SCAN` walks the keyspace incrementally in small batches.",
    },
  ],
  bestPractices: [
    "Create one `*redis.Client` per process, set read/write timeouts, `Ping` at startup and `Close` at shutdown.",
    "Always give cache keys a TTL and a namespace (`user:42`, `rl:<ip>`).",
    "Handle `redis.Nil` as a miss with `errors.Is`, and treat other cache errors as misses too.",
    "Use server-side atomic commands (`INCR`, `SET NX`, `MULTI/EXEC`) instead of read-modify-write in Go.",
    "Depend on a small interface in your service code so it can be tested with an in-memory fake.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'The same sentinel-error pattern as `redis.Nil`, with a local stand-in. What is printed?',
      code: `package main

import (
	"errors"
	"fmt"
)

var ErrNil = errors.New("redis: nil")

func get(k string) (string, error) {
	if k == "a" {
		return "1", nil
	}
	return "", ErrNil
}

func main() {
	for _, k := range []string{"a", "b"} {
		v, err := get(k)
		switch {
		case err == nil:
			fmt.Println(k, "hit", v)
		case errors.Is(err, ErrNil):
			fmt.Println(k, "miss")
		default:
			fmt.Println(k, "error", err)
		}
	}
	err := fmt.Errorf("get user:1: %w", ErrNil)
	fmt.Println(err == ErrNil, errors.Is(err, ErrNil))
}`,
      answer: `a hit 1
b miss
false true`,
      explanation: "A miss is reported as the sentinel. Once wrapped with `%w`, `==` no longer matches but `errors.Is` still finds it in the chain, which is why `errors.Is(err, redis.Nil)` is the robust check.",
    },
    {
      kind: 'mcq',
      prompt: 'Three API instances each run `rdb.Incr(ctx, "views")` 100 times concurrently, starting from no key. What is the final value?',
      options: ['Exactly 300', 'Somewhere between 100 and 300', 'Exactly 100', 'An error, because the key did not exist'],
      answer: 0,
      explanation: "`INCR` treats a missing key as 0 and each command runs atomically inside Redis, so no increment is lost.",
    },
    {
      kind: 'mcq',
      prompt: 'Your service publishes "user-updated" events with Redis Pub/Sub. A subscriber restarts for 5 seconds during a deploy. What happens to the events published meanwhile?',
      options: [
        'They are queued and delivered when it reconnects',
        'They are lost for that subscriber; Pub/Sub only delivers to currently connected clients',
        'Redis redelivers them after the TTL',
        'Publish returns an error until the subscriber is back',
      ],
      answer: 1,
      explanation: "Pub/Sub is fire-and-forget fan-out with no storage. Use it for hints (like cache invalidation backed by TTLs), and Redis Streams or a broker when messages must not be lost.",
    },
    {
      kind: 'findbug',
      prompt: 'This pipeline should print the number of requests in the current window, but it always prints 0. Click the buggy line.',
      code: `pipe := rdb.TxPipeline()
hits := pipe.Incr(ctx, key)
pipe.ExpireNX(ctx, key, time.Minute)
fmt.Println("requests:", hits.Val())
if _, err := pipe.Exec(ctx); err != nil {
	return err
}`,
      bugLines: [4],
      explanation: "Commands in a pipeline are only queued until `Exec` sends them. `hits.Val()` must be read after `Exec` returns successfully.",
    },
  ],
  exercises: [
    {
      id: 'l5-redis-ex1',
      title: 'Cache-aside behind an interface',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "`KV` is the two-method slice of a Redis client the service needs, and `ErrNil` plays the role of `redis.Nil`. Implement `Users.Get`:",
        "1. Look up key `user:<id>` with `s.KV.Get`. On success, decode the JSON into a `User` and return it **without** calling `Load`.\n2. On `ErrNil` (or any other cache error, or undecodable JSON), call `s.Load`. If `Load` fails, return its error and do not touch the cache.\n3. After a successful load, store the user as JSON (`{\"id\":42,\"name\":\"ada\"}`) under the key with `userTTL`. Ignore `Set` errors: a cache outage must never fail the request.",
      ),
      starter: `package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strconv"
	"time"
)

// ErrNil plays the role of redis.Nil: the key does not exist.
var ErrNil = errors.New("cache: nil")

// KV is the narrow slice of a Redis client this code needs.
type KV interface {
	Get(ctx context.Context, key string) (string, error) // ErrNil on a miss
	Set(ctx context.Context, key, val string, ttl time.Duration) error
}

type User struct {
	ID   int    \`json:"id"\`
	Name string \`json:"name"\`
}

type Users struct {
	KV   KV
	Load func(ctx context.Context, id int) (User, error) // the database
}

const userTTL = 10 * time.Minute

// Get reads user:<id> from the cache, falling back to Load on a miss or a
// cache failure. The cache is an optimization: its errors never fail a request.
func (s *Users) Get(ctx context.Context, id int) (User, error) {
	key := "user:" + strconv.Itoa(id)
	_ = key // TODO: try s.KV.Get(ctx, key) first and decode the JSON on a hit.

	u, err := s.Load(ctx, id)
	if err != nil {
		return User{}, err
	}
	b, _ := json.Marshal(u)
	_ = b // TODO: store b under key with userTTL (best effort).
	return u, nil
}

// mapKV is an in-memory stand-in for Redis.
type mapKV map[string]string

func (m mapKV) Get(_ context.Context, key string) (string, error) {
	v, ok := m[key]
	if !ok {
		return "", ErrNil
	}
	return v, nil
}

func (m mapKV) Set(_ context.Context, key, val string, _ time.Duration) error {
	m[key] = val
	return nil
}

func main() {
	loads := 0
	s := &Users{KV: mapKV{}, Load: func(_ context.Context, id int) (User, error) {
		loads++
		return User{ID: id, Name: "ada"}, nil
	}}
	ctx := context.Background()
	s.Get(ctx, 42)
	u, _ := s.Get(ctx, 42)
	fmt.Println(u.Name, "loads:", loads)
}`,
      solution: `package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strconv"
	"time"
)

// ErrNil plays the role of redis.Nil: the key does not exist.
var ErrNil = errors.New("cache: nil")

// KV is the narrow slice of a Redis client this code needs.
type KV interface {
	Get(ctx context.Context, key string) (string, error) // ErrNil on a miss
	Set(ctx context.Context, key, val string, ttl time.Duration) error
}

type User struct {
	ID   int    \`json:"id"\`
	Name string \`json:"name"\`
}

type Users struct {
	KV   KV
	Load func(ctx context.Context, id int) (User, error) // the database
}

const userTTL = 10 * time.Minute

// Get reads user:<id> from the cache, falling back to Load on a miss or a
// cache failure. The cache is an optimization: its errors never fail a request.
func (s *Users) Get(ctx context.Context, id int) (User, error) {
	key := "user:" + strconv.Itoa(id)
	val, err := s.KV.Get(ctx, key)
	switch {
	case err == nil:
		var u User
		if json.Unmarshal([]byte(val), &u) == nil {
			return u, nil
		}
		// A corrupt entry is treated as a miss.
	case errors.Is(err, ErrNil):
		// A plain miss.
	default:
		// The cache is down or slow. Real code logs err; the request goes on.
	}

	u, err := s.Load(ctx, id)
	if err != nil {
		return User{}, err
	}
	if b, err := json.Marshal(u); err == nil {
		_ = s.KV.Set(ctx, key, string(b), userTTL) // best effort
	}
	return u, nil
}

// mapKV is an in-memory stand-in for Redis.
type mapKV map[string]string

func (m mapKV) Get(_ context.Context, key string) (string, error) {
	v, ok := m[key]
	if !ok {
		return "", ErrNil
	}
	return v, nil
}

func (m mapKV) Set(_ context.Context, key, val string, _ time.Duration) error {
	m[key] = val
	return nil
}

func main() {
	loads := 0
	s := &Users{KV: mapKV{}, Load: func(_ context.Context, id int) (User, error) {
		loads++
		return User{ID: id, Name: "ada"}, nil
	}}
	ctx := context.Background()
	s.Get(ctx, 42)
	u, _ := s.Get(ctx, 42)
	fmt.Println(u.Name, "loads:", loads)
}`,
      hints: [
        "`val, err := s.KV.Get(ctx, key)`; if `err == nil` and `json.Unmarshal([]byte(val), &u)` succeeds, return `u`.",
        "Every other outcome (ErrNil, connection errors, bad JSON) falls through to `s.Load`.",
        "`json.Marshal` of `User` produces `{\"id\":42,\"name\":\"ada\"}` thanks to the struct tags; pass `string(b)` and `userTTL` to `Set` and ignore its error.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"context"
	"errors"
	"testing"
	"time"
)

type fakeKV struct {
	data   map[string]string
	ttls   map[string]time.Duration
	getErr error
	setErr error
	sets   int
}

func newFake() *fakeKV {
	return &fakeKV{data: map[string]string{}, ttls: map[string]time.Duration{}}
}

func (f *fakeKV) Get(_ context.Context, key string) (string, error) {
	if f.getErr != nil {
		return "", f.getErr
	}
	v, ok := f.data[key]
	if !ok {
		return "", ErrNil
	}
	return v, nil
}

func (f *fakeKV) Set(_ context.Context, key, val string, ttl time.Duration) error {
	f.sets++
	if f.setErr != nil {
		return f.setErr
	}
	f.data[key] = val
	f.ttls[key] = ttl
	return nil
}

func newUsers(kv KV, loads *int) *Users {
	return &Users{KV: kv, Load: func(_ context.Context, id int) (User, error) {
		*loads++
		if id == 404 {
			return User{}, errors.New("not found")
		}
		return User{ID: id, Name: "ada"}, nil
	}}
}

func TestMissLoadsAndFills(t *testing.T) {
	kv, loads := newFake(), 0
	s := newUsers(kv, &loads)
	u, err := s.Get(context.Background(), 42)
	if err != nil || u != (User{ID: 42, Name: "ada"}) {
		t.Fatalf("Get = %+v, %v; want {42 ada}, nil", u, err)
	}
	if loads != 1 {
		t.Fatalf("loads = %d, want 1 on a miss", loads)
	}
	if got := kv.data["user:42"]; got != \`{"id":42,"name":"ada"}\` {
		t.Fatalf("cached value for user:42 = %q, want the user as JSON", got)
	}
	if kv.ttls["user:42"] != 10*time.Minute {
		t.Fatalf("TTL = %v, want 10m", kv.ttls["user:42"])
	}
}

func TestHitSkipsDatabase(t *testing.T) {
	kv, loads := newFake(), 0
	kv.data["user:7"] = \`{"id":7,"name":"grace"}\`
	s := newUsers(kv, &loads)
	u, err := s.Get(context.Background(), 7)
	if err != nil || u.Name != "grace" {
		t.Fatalf("Get = %+v, %v; want the cached user", u, err)
	}
	if loads != 0 {
		t.Fatalf("loads = %d, want 0 on a hit", loads)
	}
}

func TestCacheDownFallsBack(t *testing.T) {
	kv, loads := newFake(), 0
	kv.getErr = errors.New("dial tcp: connection refused")
	kv.setErr = errors.New("dial tcp: connection refused")
	s := newUsers(kv, &loads)
	u, err := s.Get(context.Background(), 1)
	if err != nil {
		t.Fatalf("a cache outage must not fail the request, got %v", err)
	}
	if u.ID != 1 || loads != 1 {
		t.Fatalf("got %+v with %d loads; want user 1 from the database", u, loads)
	}
}

func TestDatabaseErrorIsReturnedAndNotCached(t *testing.T) {
	kv, loads := newFake(), 0
	s := newUsers(kv, &loads)
	if _, err := s.Get(context.Background(), 404); err == nil {
		t.Fatal("want the database error")
	}
	if kv.sets != 0 {
		t.Fatalf("Set called %d times after a failed load, want 0", kv.sets)
	}
}` },
      expectedOutputDescription: 'All four tests pass: miss fills the cache with a 10 minute TTL, hits skip the database, cache outages fall back, and failed loads are not cached.',
    },
  ],
  summary: [
    'go-redis v9: one concurrency-safe *redis.Client per process; every command takes a context.',
    'A missing key is the sentinel error redis.Nil; check it with errors.Is and treat it as a miss.',
    'Use SET with an expiration for cache entries, and INCR / MULTI-EXEC for atomic counters.',
    'Pipelines save round trips; read their results only after Exec.',
    'Redis is an optimization: time out quickly and fall back to the database when it fails.',
  ],
  furtherReading: [
    { title: 'go-redis v9 package documentation', url: 'https://pkg.go.dev/github.com/redis/go-redis/v9', kind: 'package' },
    { title: 'Redis docs: Go guide (go-redis)', url: 'https://redis.io/docs/latest/develop/clients/go/', kind: 'official' },
    { title: 'Redis command reference: SET', url: 'https://redis.io/docs/latest/commands/set/', kind: 'official' },
    { title: 'Redis docs: Key eviction', url: 'https://redis.io/docs/latest/develop/reference/eviction/', kind: 'official' },
  ],
  thinking: {
    model:
      'Redis is a fast shared memory across your replicas, reached over the network. Treat it as an accelerator, not a source of truth: every call can be slow or fail, and the service should get slower, not broken, when Redis is unavailable.',
    questions: [
      'Is this data a cache (can be rebuilt) or the only copy?',
      'What happens to each request if Redis is slow or down?',
      'Is this a miss (redis.Nil) or a failure, and do I treat them differently?',
      'Is the counter or update atomic in Redis, or am I doing read-modify-write from Go?',
      'Could this command scan the whole keyspace and block the server?',
    ],
    approach: [
      'Create one client per process with short dial, read and write timeouts.',
      'Treat redis.Nil as a miss, anything else as a failure that falls back to the database.',
      'Use INCR, SET with expiry and MULTI/EXEC or Lua for atomic operations, never get-then-set from Go.',
      'Batch independent commands with a pipeline and read results after Exec.',
      'Test the service with Redis stopped and check it still answers.',
    ],
    rulesOfThumb: [
      'Every key gets an expiry unless you can explain why not.',
      'Never use KEYS in production; use SCAN or design keys you can find directly.',
      'Cache timeouts should be a small fraction of the request budget.',
    ],
    misconceptions: [
      {
        myth: 'Redis is in memory, so calls are effectively free.',
        reality: 'Each call is a network round trip; many small calls add up, which is why pipelines exist.',
      },
    ],
    models: ['what-if-it-fails', 'where-is-the-state', 'tails-not-averages'],
  },
}
