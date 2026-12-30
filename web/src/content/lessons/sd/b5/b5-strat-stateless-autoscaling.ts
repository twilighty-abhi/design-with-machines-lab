import type { Lesson } from '../../../../types/content.ts'
import { md } from '../b2/md.ts'

export const lesson: Lesson = {
  id: 'b5-strat-stateless-autoscaling',
  moduleId: 'b5-m5-scaling-strategies',
  title: 'Stateless services and autoscaling',
  minutes: 14,
  objectives: [
    'Identify the state that pins requests to an instance (sessions, local files, in-memory caches, timers) and move it to backing services',
    'Explain the target-tracking rule autoscalers such as the Kubernetes HPA use, including tolerance and stabilization',
    'Choose a scaling metric that tracks demand, and recognize metrics that saturate or lag',
    'Make scale-out fast (warm-up, readiness) and scale-in safe (draining, graceful shutdown)',
  ],
  skills: ['scalability', 'cloud', 'backend'],
  intro: md(
    "Horizontal scaling only works if instances are interchangeable. A **stateless** service keeps nothing between requests that another instance would need: no sessions in a map, no uploaded files on local disk, no in-progress jobs that exist only in memory. Durable state lives in **backing services** (a database, Redis, object storage, a queue), so any instance can serve any request, and any instance can be started or stopped at any moment ([12-factor: processes](https://12factor.net/processes)).",
    "Once instances are disposable, **autoscaling** can add them when load rises and remove them when it falls. That sounds like a thermostat, and has the same problems: the sensor must measure the right thing, the heater takes time to warm up, and reacting too eagerly makes the temperature swing.",
  ),
  analogy: md(
    "Cashiers in a supermarket. If each cashier kept customers' loyalty points in a personal notebook, you would have to queue at *your* cashier, and when they went home your points would go with them. Keep the points in the central system and any cashier can serve anyone. The store manager opens more tills when queues grow, but a new cashier needs a few minutes to log in and count the float, and closing a till means finishing the customers already in line first.",
  ),
  visual: {
    spec: { kind: 'scale', props: { scenario: 'horizontal-scaling' } },
    caption: md(
      "Add app servers behind the load balancer and watch latency recover: this is what an autoscaler does automatically. Then raise the load until the database saturates: adding app servers stops helping, and an autoscaler scaling on app CPU would keep adding instances that cannot help. Queueing-model simulation, not a benchmark.",
    ),
  },
  internals: md(
    "### Where state hides",
    "- **Sessions** in a process map → a session store (Redis, database) or a signed token (cookie, JWT).\n- **Uploaded files** on local disk → object storage, written directly or via presigned URLs.\n- **In-memory caches** → fine as an optimization, as long as a cold cache is only slower, not wrong. Shared caches (Redis) for anything that must be consistent across instances.\n- **Background work and timers** (a goroutine that sends an email in 10 minutes) → a queue or scheduler, so it survives the instance being stopped.\n- **WebSocket and streaming connections** are inherently tied to an instance. Keep the authoritative state elsewhere and let clients reconnect to any instance.\n- **Local counters** (rate limits, idempotency keys) → shared store, or they become per-instance and wrong when you scale.",
    "### Target tracking",
    "Most autoscalers keep a metric near a target. The Kubernetes Horizontal Pod Autoscaler computes ([HPA algorithm](https://kubernetes.io/docs/concepts/workloads/autoscaling/horizontal-pod-autoscale/)):",
    "> desiredReplicas = ceil(currentReplicas × currentMetric / targetMetric)",
    "It skips changes when the ratio is within a **tolerance** (0.1 by default) to avoid flapping, and applies a **scale-down stabilization window** (5 minutes by default): it scales down only to the highest recommendation seen in that window, so a brief dip doesn't remove capacity that is needed again a minute later. Cloud VM autoscaling groups offer the same target-tracking idea ([EC2 Auto Scaling target tracking](https://docs.aws.amazon.com/autoscaling/ec2/userguide/as-scaling-target-tracking.html)).",
    "### Choosing the metric",
    "- **CPU utilization**: the default, and fine for CPU-bound services. It **saturates** at 100%: once instances are maxed out, the metric can no longer say *how much* more is needed, so scale-up happens in steps.\n- **Requests per second per instance, or in-flight requests**: track demand directly and don't saturate. Need a known capacity per instance.\n- **Queue depth or consumer lag** for workers: scale on backlog ÷ throughput per worker.\n- **Latency** is a poor primary signal: it rises for many reasons (a slow database) that more instances will not fix.",
    "### Warm-up and scale-in",
    "New instances need time: scheduling, image pull, process start, cache warm-up, connection pools. During that time the existing ones absorb the load, so keep headroom (a target of 50–70% rather than 90%) and mark instances **ready** only when they can serve. Scale-in must **drain**: stop routing new requests, finish in-flight ones, then exit ([Pod termination](https://kubernetes.io/docs/concepts/workloads/pods/pod-lifecycle/#pod-termination)).",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Stateless replicas with state in backing services, scaled on a demand metric',
        design: {
          nodes: [
            { id: 'client', kind: 'client', label: 'Clients', x: 80, y: 300 },
            { id: 'lb', kind: 'load-balancer', label: 'Load balancer (routes on readiness)', x: 260, y: 300 },
            { id: 'app', kind: 'go-service', label: 'api: 2..20 replicas, target 60% CPU', x: 480, y: 300, replicas: 6, config: { sessions: 'Redis', uploads: 'object storage', shutdown: 'drain on SIGTERM' } },
            { id: 'redis', kind: 'redis', label: 'Sessions + rate-limit counters', x: 740, y: 130 },
            { id: 'pg', kind: 'postgres', label: 'Postgres', x: 760, y: 300 },
            { id: 's3', kind: 'object-storage', label: 'Uploads', x: 740, y: 470 },
            { id: 'kafka', kind: 'kafka', label: 'Jobs topic', x: 480, y: 520 },
            { id: 'worker', kind: 'worker', label: 'workers: scaled on consumer lag', x: 760, y: 560, replicas: 3 },
            { id: 'mon', kind: 'monitoring', label: 'metrics → autoscaler', x: 260, y: 520 },
          ],
          edges: [
            { id: 'c-lb', from: 'client', to: 'lb', protocol: 'https' },
            { id: 'lb-app', from: 'lb', to: 'app', protocol: 'http' },
            { id: 'app-r', from: 'app', to: 'redis', protocol: 'redis' },
            { id: 'app-pg', from: 'app', to: 'pg', protocol: 'sql' },
            { id: 'app-s3', from: 'app', to: 's3', protocol: 's3' },
            { id: 'app-k', from: 'app', to: 'kafka', protocol: 'kafka', async: true, label: 'background work' },
            { id: 'k-w', from: 'kafka', to: 'worker', protocol: 'kafka', async: true },
            { id: 'app-mon', from: 'app', to: 'mon', protocol: 'otlp', async: true },
          ],
          flows: [
            {
              id: 'req', name: 'Any request, any replica', steps: [
                { edge: 'c-lb' },
                { edge: 'lb-app', note: 'the balancer may pick any ready replica' },
                { edge: 'app-r', note: 'session looked up by cookie: no affinity needed' },
                { edge: 'app-r', reverse: true },
                { edge: 'app-pg' },
                { edge: 'app-pg', reverse: true },
                { edge: 'app-k', note: 'slow work handed to a queue, not a goroutine that dies with the pod' },
                { edge: 'lb-app', reverse: true },
                { edge: 'c-lb', reverse: true },
                { edge: 'app-mon', note: 'CPU / RPS per replica drives the replica count' },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "Each replica holds no user state: sessions and counters are in Redis, uploads in object storage, background work in a queue served by separately scaled workers. That is what lets the autoscaler add and remove API replicas freely, and lets the balancer route every request to any ready replica.",
    ),
  },
  tradeoffs: md(
    "- **Stateless + shared store**: any instance serves anyone; easy scaling, deploys and failure recovery. Costs a network hop per state access and a store that must itself be available and scaled.\n- **Signed tokens instead of a session store**: no lookup, nothing to scale. Costs: revocation is hard, tokens grow, and secrets must be rotated carefully.\n- **Local caches**: fast, but each new instance starts cold, so scale-out briefly increases load on the backing store.\n- **Aggressive autoscaling** (low target, short windows): follows load closely and saves money in troughs; risks flapping and churn. **Conservative** (higher headroom, long stabilization): steadier, costs more at idle.\n- **Reactive vs scheduled/predictive scaling**: reactive handles surprises but lags by the warm-up time; scheduled scaling ahead of known peaks (morning traffic, a launch) avoids the lag but needs a forecast.\n- **Scale to zero** (serverless): no idle cost, but the first request pays a cold start.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"math"
	"slices"
)

const (
	perReplica  = 200.0 // req/s one replica handles at 100% CPU
	target      = 0.60  // target CPU utilization
	tolerance   = 0.10  // ignore ratios within 10% of 1.0
	minReplicas = 2
	maxReplicas = 20
	warmUp      = 2 // minutes before a new replica takes traffic
	stabilize   = 5 // minutes of history considered before scaling down
)

// desired is the Kubernetes HPA rule:
// ceil(current * currentUtilization / targetUtilization), skipped when the
// ratio is within the tolerance, clamped to [min, max].
func desired(current int, util float64) int {
	ratio := util / target
	if math.Abs(ratio-1) <= tolerance {
		return current
	}
	n := int(math.Ceil(float64(current) * ratio))
	return min(max(n, minReplicas), maxReplicas)
}

func main() {
	load := []float64{200, 200, 400, 800, 1200, 1600, 1600, 1600, 1600, 800, 400, 200, 200, 200, 200, 200, 200}
	ready := 2
	var starting []int // minute at which each pending replica becomes ready
	var history []int  // recent recommendations, for scale-down stabilization
	fmt.Println("min  load  ready  cpu   recommend  action")
	for m, rps := range load {
		for len(starting) > 0 && starting[0] <= m { // warm-up finished
			starting = starting[1:]
			ready++
		}
		// CPU cannot exceed 100%, so a saturated metric hides true demand.
		util := math.Min(rps/(float64(ready)*perReplica), 1.0)
		rec := desired(ready, util)
		history = append(history, rec)
		if len(history) > stabilize {
			history = history[1:]
		}
		cpu := fmt.Sprintf("%.0f%%", util*100)
		if rps > float64(ready)*perReplica {
			cpu = "OVER" // demand exceeds capacity: queues and errors
		}
		fmt.Printf("%3d %5.0f %6d  %-5s %9d  ", m, rps, ready, cpu, rec)

		total := ready + len(starting)
		if rec > total {
			for range rec - total {
				starting = append(starting, m+warmUp)
			}
			fmt.Printf("+%d, ready at minute %d\\n", rec-total, m+warmUp)
			continue
		}
		// Scale down only to the highest recommendation in the window.
		if to := slices.Max(history); to < total {
			ready -= total - to
			fmt.Printf("-%d\\n", total-to)
			continue
		}
		fmt.Println()
	}
}`,
    expectedOutput: `min  load  ready  cpu   recommend  action
  0   200      2  50%           2
  1   200      2  50%           2
  2   400      2  100%          4  +2, ready at minute 4
  3   800      2  OVER          4
  4  1200      4  OVER          7  +3, ready at minute 6
  5  1600      4  OVER          7
  6  1600      7  OVER         12  +5, ready at minute 8
  7  1600      7  OVER         12
  8  1600     12  67%          14  +2, ready at minute 10
  9   800     12  33%           7
 10   400     14  14%           4
 11   200     14  7%            2
 12   200     14  7%            2
 13   200     14  7%            2  -7
 14   200      7  14%           2  -3
 15   200      4  25%           2  -2
 16   200      2  50%           2`,
  },
  walkthrough: [
    { lines: [9, 17], text: "The model: each replica handles 200 req/s at 100% CPU; the autoscaler targets 60%, ignores changes within 10%, keeps 2–20 replicas. New replicas need 2 minutes before they take traffic; scale-down looks at the last 5 minutes of recommendations." },
    { lines: [19, 29], text: "The HPA rule: `ceil(current × utilization / target)`, unchanged within the tolerance, clamped to the min and max." },
    { lines: [37, 53], text: "Each minute, warmed-up replicas join; utilization is measured on ready replicas and **capped at 100%**, as real CPU is; the recommendation is recorded for the stabilization window. `OVER` marks minutes where demand exceeded capacity." },
    { lines: [55, 62], text: "Scale-up: start the missing replicas; they become ready two minutes later." },
    { lines: [63, 70], text: "Scale-down: only to the highest recommendation in the last five minutes." },
    { lines: [32, 32], text: "Read the output against this load curve. Load jumps from 200 to 1600 req/s. Because CPU saturates at 100%, each step can only ask for 1/0.6 ≈ 1.67× the current replicas, and each step waits two minutes for warm-up: the service is overloaded from minute 3 to minute 7. After the peak, the stabilization window holds 14 replicas until minute 13, then steps down to 2. Faster scale-up needs a metric that does not saturate (requests per second), faster warm-up, or more headroom before the spike." },
  ],
  failureExperiment: {
    spec: { kind: 'scale', props: { scenario: 'horizontal-scaling' } },
    instructions: md(
      "**Simulation**, then Go.",
      "1. In the simulator, raise load beyond what two servers handle and add servers one at a time, as an autoscaler would. Count how many steps it takes before latency recovers, then imagine each step taking two minutes.\n2. Raise load until the database saturates. Adding app servers no longer helps, yet app CPU is still high on every server. An autoscaler on app CPU would scale to its maximum here. What metric, or what cap, would stop it?\n3. In the Go example, change `warmUp` to 0 and rerun. How many minutes are `OVER` now? Then restore it and instead compute utilization *without* the 100% cap (scale on requests per second). How fast does it reach enough replicas?\n4. Change `stabilize` to 1 and add a dip to the load (`..., 1600, 800, 1600, ...`). Watch the replica count drop and immediately climb again: flapping, with every new replica paying the warm-up.",
    ),
  },
  production: md(
    "- **Audit for state** before enabling autoscaling: grep for package-level maps, local file writes, `time.AfterFunc` and goroutines that outlive a request.\n- **Readiness vs liveness**: report ready only after warm-up (config loaded, connection pools filled, caches primed if needed). Liveness should only detect a stuck process.\n- **Graceful shutdown**: on SIGTERM fail readiness, wait for the balancer to stop sending traffic, call `http.Server.Shutdown` with a deadline shorter than the platform's grace period, and stop consumers after acking in-flight work.\n- **Scale on demand metrics** where you can: requests per second or in-flight requests per replica for APIs, consumer lag for workers. Keep CPU as a backstop.\n- **Set sane bounds**: a minimum that survives a zone failure, and a maximum that protects downstream dependencies (and your bill) from a runaway scale-out.\n- **Watch the dependencies**: every new replica opens database connections. Size pools so `maxReplicas × poolSize` stays within the database's connection limit, or put a pooler in between.",
  ),
  mistakes: [
    {
      title: 'Session state in a package-level map',
      wrong: `var sessions = map[string]User{} // lives in this process only`,
      right: `type SessionStore interface {
	Get(ctx context.Context, id string) (User, error)
	Put(ctx context.Context, id string, u User) error
}
// backed by Redis or the database, shared by every replica`,
      explanation: "With several replicas, a user logged in on one is unknown to the others, so the balancer must pin users, and every scale-in or deploy logs people out. A shared store removes the problem.",
    },
    {
      title: 'Autoscaling on a metric more replicas cannot fix',
      explanation: "Scaling the API on latency or on CPU when the real bottleneck is the database adds replicas, connections and load to the database, making things worse. Scale on a metric that more replicas actually reduce, and cap the maximum.",
    },
    {
      title: 'No headroom for warm-up',
      explanation: "A target of 90% CPU leaves almost no room to absorb a spike during the minutes new instances take to become ready. Pick a target that covers the load growth expected within one warm-up period.",
    },
    {
      title: 'Killing instances without draining',
      explanation: "Scale-in that terminates instances immediately drops in-flight requests and unacked jobs, and shows up as error spikes every time load falls. Handle SIGTERM, fail readiness, finish in-flight work, then exit.",
    },
  ],
  bestPractices: [
    "Keep instances disposable: move sessions, files, timers and counters to backing services.",
    "Scale on a demand metric (RPS, in-flight, queue lag) with CPU as a backstop, and keep headroom for warm-up.",
    "Use tolerance and a scale-down stabilization window to avoid flapping.",
    "Report readiness only after warm-up; drain on SIGTERM before exiting.",
    "Bound replica counts so scaling cannot overwhelm downstream dependencies.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'The HPA rule with a 0.1 tolerance and a 60% CPU target. What does it recommend for 4 replicas at 90%, 10 at 63% and 10 at 20%?',
      code: `package main

import (
	"fmt"
	"math"
)

// Kubernetes HPA: desired = ceil(current * metric / target), unless the
// ratio metric/target is within 0.1 of 1.0.
func desired(current int, cpu, target float64) int {
	ratio := cpu / target
	if math.Abs(ratio-1) <= 0.1 {
		return current
	}
	return int(math.Ceil(float64(current) * ratio))
}

func main() {
	fmt.Println(desired(4, 90, 60), desired(10, 63, 60), desired(10, 20, 60))
}`,
      answer: `6 10 4`,
      explanation: "4 × 90/60 = 6. For 10 replicas at 63%, the ratio 1.05 is within the tolerance, so nothing changes. 10 × 20/60 = 3.33, rounded up to 4 (and in a real HPA, applied only after the scale-down stabilization window).",
    },
    {
      kind: 'mcq',
      prompt: 'Why does scaling on CPU utilization tend to scale up in several steps during a sudden 8× spike?',
      options: [
        'The HPA only adds one replica at a time',
        'CPU saturates at 100%, so the measured ratio understates demand; each step adds at most 100%/target times the current replicas',
        'CPU metrics are sampled once an hour',
        'Kubernetes forbids large scale-ups',
      ],
      answer: 1,
      explanation: "A maxed-out instance reports 100% whether demand is 1.2× or 8× its capacity. With a 60% target each step can grow the fleet by at most about 1.67×. A demand metric like requests per second does not saturate.",
    },
    {
      kind: 'mcq',
      prompt: 'Which of these makes a Go service **not** safely horizontally scalable?',
      options: [
        'Reading configuration from environment variables',
        'Storing uploaded files in the container\'s local filesystem for later download',
        'Using a connection pool to Postgres',
        'Logging to stdout',
      ],
      answer: 1,
      explanation: "A later download request may land on a different replica, and the file disappears when the container is replaced. Store uploads in object storage.",
    },
    {
      kind: 'mcq',
      prompt: 'What does a scale-down stabilization window prevent?',
      options: [
        'Scaling up too slowly',
        'Removing capacity during a brief dip that is needed again moments later (flapping)',
        'Pods failing readiness checks',
        'Exceeding the maximum replica count',
      ],
      answer: 1,
      explanation: "Scaling down only to the highest recommendation in the window ignores short dips, so the fleet does not shrink and regrow (paying warm-up each time).",
    },
  ],
  exercises: [
    {
      id: 'b5-stateless-sessions',
      title: 'Make the handler stateless',
      kind: 'debug',
      difficulty: 'easy',
      prompt: md(
        "Every replica of this service keeps logins in its own map, so a user who logged in on replica A gets `401` from replica B. Refactor `App` so that sessions live in the `SessionStore` passed to `NewApp`:",
        "- `NewApp(store)` must use `store` for all session reads and writes.\n- `App` must keep no per-user state of its own.\n- Behaviour is otherwise unchanged: `POST /login?user=NAME&sid=ID` stores the session, `GET /me` with cookie `sid` answers `hello NAME` or `401`.",
        "The tests create several replicas sharing one store and log in on one, then call `/me` on the others.",
      ),
      starter: `package main

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"sync"
)

// SessionStore holds session data outside the process, so any replica can
// serve any request. In production this is Redis or a database; MemStore is
// an in-memory stand-in shared by the replicas in this program and its tests.
type SessionStore interface {
	Get(id string) (user string, ok bool)
	Put(id, user string)
}

type MemStore struct {
	mu   sync.Mutex
	data map[string]string
}

func NewMemStore() *MemStore { return &MemStore{data: map[string]string{}} }

func (s *MemStore) Get(id string) (string, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	u, ok := s.data[id]
	return u, ok
}

func (s *MemStore) Put(id, user string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.data[id] = user
}

// App is one replica.
// BUG: sessions live in this replica's memory, so a user who logged in on
// replica A is unknown to replica B. Move them behind SessionStore.
type App struct {
	sessions map[string]string
}

// NewApp builds a replica that uses the given session store.
// TODO: actually use the store.
func NewApp(store SessionStore) *App { return &App{sessions: map[string]string{}} }

// ServeHTTP handles:
//
//	POST /login?user=NAME&sid=ID  stores the session, responds "ok"
//	GET  /me with cookie sid=ID   responds "hello NAME" or 401 "who are you?"
func (a *App) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	switch r.URL.Path {
	case "/login":
		q := r.URL.Query()
		a.sessions[q.Get("sid")] = q.Get("user")
		fmt.Fprint(w, "ok")
	case "/me":
		c, err := r.Cookie("sid")
		if err == nil {
			if u, ok := a.sessions[c.Value]; ok {
				fmt.Fprint(w, "hello ", u)
				return
			}
		}
		w.WriteHeader(http.StatusUnauthorized)
		fmt.Fprint(w, "who are you?")
	default:
		http.NotFound(w, r)
	}
}

func main() {
	store := NewMemStore()
	replicaA, replicaB := NewApp(store), NewApp(store)

	login := httptest.NewRequest("POST", "/login?user=ada&sid=s1", nil)
	replicaA.ServeHTTP(httptest.NewRecorder(), login)

	me := httptest.NewRequest("GET", "/me", nil)
	me.AddCookie(&http.Cookie{Name: "sid", Value: "s1"})
	rec := httptest.NewRecorder()
	replicaB.ServeHTTP(rec, me) // the balancer picked the other replica
	fmt.Println(rec.Code, rec.Body.String())
}`,
      solution: `package main

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"sync"
)

// SessionStore holds session data outside the process, so any replica can
// serve any request. In production this is Redis or a database; MemStore is
// an in-memory stand-in shared by the replicas in this program and its tests.
type SessionStore interface {
	Get(id string) (user string, ok bool)
	Put(id, user string)
}

type MemStore struct {
	mu   sync.Mutex
	data map[string]string
}

func NewMemStore() *MemStore { return &MemStore{data: map[string]string{}} }

func (s *MemStore) Get(id string) (string, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	u, ok := s.data[id]
	return u, ok
}

func (s *MemStore) Put(id, user string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.data[id] = user
}

// App is one replica. It keeps no per-user state of its own.
type App struct {
	Sessions SessionStore
}

// NewApp builds a replica that uses the given session store.
func NewApp(store SessionStore) *App { return &App{Sessions: store} }

// ServeHTTP handles:
//
//	POST /login?user=NAME&sid=ID  stores the session, responds "ok"
//	GET  /me with cookie sid=ID   responds "hello NAME" or 401 "who are you?"
func (a *App) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	switch r.URL.Path {
	case "/login":
		q := r.URL.Query()
		a.Sessions.Put(q.Get("sid"), q.Get("user"))
		fmt.Fprint(w, "ok")
	case "/me":
		c, err := r.Cookie("sid")
		if err == nil {
			if u, ok := a.Sessions.Get(c.Value); ok {
				fmt.Fprint(w, "hello ", u)
				return
			}
		}
		w.WriteHeader(http.StatusUnauthorized)
		fmt.Fprint(w, "who are you?")
	default:
		http.NotFound(w, r)
	}
}

func main() {
	store := NewMemStore()
	replicaA, replicaB := NewApp(store), NewApp(store)

	login := httptest.NewRequest("POST", "/login?user=ada&sid=s1", nil)
	replicaA.ServeHTTP(httptest.NewRecorder(), login)

	me := httptest.NewRequest("GET", "/me", nil)
	me.AddCookie(&http.Cookie{Name: "sid", Value: "s1"})
	rec := httptest.NewRecorder()
	replicaB.ServeHTTP(rec, me) // the balancer picked the other replica
	fmt.Println(rec.Code, rec.Body.String())
}`,
      hints: [
        "Replace the `sessions map[string]string` field with `Sessions SessionStore`, and set it in `NewApp`.",
        "In the handler, use `a.Sessions.Put(sid, user)` and `a.Sessions.Get(sid)` instead of map operations.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

func do(t *testing.T, h http.Handler, method, target, sid string) (int, string) {
	t.Helper()
	req := httptest.NewRequest(method, target, nil)
	if sid != "" {
		req.AddCookie(&http.Cookie{Name: "sid", Value: sid})
	}
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	return rec.Code, rec.Body.String()
}

func TestAnyReplicaServesAnyUser(t *testing.T) {
	store := NewMemStore()
	a, b, c := NewApp(store), NewApp(store), NewApp(store)
	do(t, a, "POST", "/login?user=ada&sid=s1", "")
	do(t, b, "POST", "/login?user=bob&sid=s2", "")
	for _, tc := range []struct {
		replica http.Handler
		sid     string
		want    string
	}{
		{b, "s1", "hello ada"},
		{c, "s1", "hello ada"},
		{a, "s2", "hello bob"},
		{c, "s2", "hello bob"},
	} {
		if code, body := do(t, tc.replica, "GET", "/me", tc.sid); code != 200 || body != tc.want {
			t.Errorf("GET /me sid=%s = %d %q, want 200 %q", tc.sid, code, body, tc.want)
		}
	}
}

func TestReplacingAReplicaKeepsSessions(t *testing.T) {
	store := NewMemStore()
	old := NewApp(store)
	do(t, old, "POST", "/login?user=ada&sid=s1", "")
	fresh := NewApp(store) // old replica was scaled in; a new one started
	if code, body := do(t, fresh, "GET", "/me", "s1"); code != 200 || body != "hello ada" {
		t.Fatalf("new replica: %d %q, want 200 \\"hello ada\\"", code, body)
	}
}

func TestUnknownSession(t *testing.T) {
	app := NewApp(NewMemStore())
	if code, _ := do(t, app, "GET", "/me", "nope"); code != http.StatusUnauthorized {
		t.Fatalf("unknown session: status %d, want 401", code)
	}
	if code, _ := do(t, app, "GET", "/me", ""); code != http.StatusUnauthorized {
		t.Fatalf("no cookie: status %d, want 401", code)
	}
}` },
      expectedOutputDescription: 'A user logged in on any replica is recognized by every other replica, including one started later; unknown sessions get 401.',
    },
  ],
  realWorld: md(
    "- **Kubernetes** documents the HPA algorithm, its default tolerance, scale-down stabilization and scaling policies ([Horizontal Pod Autoscaling](https://kubernetes.io/docs/concepts/workloads/autoscaling/horizontal-pod-autoscale/)), and the pod termination sequence that enables draining ([Pod lifecycle: termination](https://kubernetes.io/docs/concepts/workloads/pods/pod-lifecycle/#pod-termination)).\n- **Amazon EC2 Auto Scaling** offers target tracking policies and *warm pools* of pre-initialized instances to cut scale-out latency ([Target tracking](https://docs.aws.amazon.com/autoscaling/ec2/userguide/as-scaling-target-tracking.html), [Warm pools](https://docs.aws.amazon.com/autoscaling/ec2/userguide/ec2-auto-scaling-warm-pools.html)).\n- **The Twelve-Factor App** codifies stateless, share-nothing processes and fast startup and graceful shutdown (disposability) ([Processes](https://12factor.net/processes)).",
  ),
  goConnection: {
    lessons: ['l5-sessions', 'l5-redis', 'l5-graceful-shutdown', 'l7-k8s-probes-shutdown', 'l2-interfaces'],
    note: md(
      "The refactor in the exercise is the core Go move: depend on a small **interface** (`SessionStore`) and inject the implementation, so production uses Redis and tests use an in-memory fake. For disposability, `signal.NotifyContext` catches SIGTERM, a readiness flag (an `atomic.Bool` read by `/readyz`) flips to false, and `http.Server.Shutdown(ctx)` waits for in-flight requests. Since Go 1.25 the default `GOMAXPROCS` follows the container's CPU limit, so the runtime doesn't run more threads than the limit allows and get throttled. Note that the HPA measures CPU utilization as a percentage of the pod's CPU **request**, not its limit, so set requests to what a replica really needs.",
    ),
  },
  summary: [
    'Stateless instances keep durable state in backing services, so any instance can serve any request and be stopped at any time.',
    'Autoscalers track a metric toward a target: desired = ceil(current × metric / target), with tolerance and stabilization.',
    'CPU saturates at 100% and hides demand; scale on requests, in-flight work or queue lag when you can.',
    'Warm-up time and headroom decide how long a spike hurts; readiness and draining make scaling invisible to users.',
    'Bound replica counts so scale-out cannot overwhelm shared dependencies.',
  ],
  furtherReading: [
    { title: 'Kubernetes: Horizontal Pod Autoscaling', url: 'https://kubernetes.io/docs/concepts/workloads/autoscaling/horizontal-pod-autoscale/', kind: 'official' },
    { title: 'Kubernetes: Pod lifecycle (termination)', url: 'https://kubernetes.io/docs/concepts/workloads/pods/pod-lifecycle/#pod-termination', kind: 'official' },
    { title: 'Amazon EC2 Auto Scaling: Target tracking scaling policies', url: 'https://docs.aws.amazon.com/autoscaling/ec2/userguide/as-scaling-target-tracking.html', kind: 'official' },
    { title: 'The Twelve-Factor App: Processes', url: 'https://12factor.net/processes', kind: 'official' },
    { title: 'net/http: Server.Shutdown', url: 'https://pkg.go.dev/net/http#Server.Shutdown', kind: 'package' },
  ],
  glossary: ['sd-stateless-service', 'sd-autoscaling', 'sd-horizontal-scaling', 'sd-backing-service', 'sd-disposability', 'sd-connection-draining', 'sd-probe', 'sd-cold-start'],
  thinking: {
    model:
      'A stateless instance is cattle: any one can serve any request and be killed at any moment without anyone noticing. Autoscaling is a thermostat on that herd, and it only works if the thing it measures is something more instances actually fix.',
    questions: [
      'What state lives in this process (sessions, caches, files, in-flight jobs), and what happens to it on kill?',
      'Which metric rises with demand and falls when replicas are added?',
      'How long does a new instance take to become ready and warm?',
      'What happens to requests in flight when an instance is scaled in?',
      'Can the shared dependencies (database, quotas) survive the maximum replica count?',
    ],
    approach: [
      'Move durable and shared state out of process: sessions to a store, files to object storage, jobs to a queue.',
      'Choose the scaling metric: requests per instance, in-flight work or queue lag when available; CPU only if it really tracks load.',
      'Set the target below saturation to leave headroom for the warm-up time.',
      'Wire readiness probes and graceful shutdown (stop accepting, drain, then exit) so scaling is invisible to users.',
      'Set min and max replicas from dependency limits, and test a spike to see how long it hurts.',
    ],
    rulesOfThumb: [
      'If killing a random instance loses user data, the service is not stateless.',
      'Scale on the queue or the request rate, not on symptoms more replicas cannot change.',
      'Headroom must cover demand growth during the time it takes to add capacity.',
      'A max replica count protects the database from your autoscaler.',
    ],
    misconceptions: [
      {
        myth: 'Autoscaling handles any traffic spike.',
        reality: 'It reacts over tens of seconds to minutes; the spike before new instances are ready must be absorbed by headroom or shedding.',
      },
      {
        myth: 'In-memory caches make a service stateful.',
        reality: 'A cache that can be lost without losing correctness is fine; only authoritative state must move out.',
      },
    ],
    models: ['where-is-the-state', 'everything-is-a-queue', 'what-if-it-fails'],
  },
}
