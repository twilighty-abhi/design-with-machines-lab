import type { Lesson } from '../../../../types/content.ts'
import { fence, md } from '../b2/md.ts'

export const lesson: Lesson = {
  id: 'b8-design-job-scheduler',
  moduleId: 'b8-m5-transactions-coordination',
  title: 'Designing a distributed job scheduler',
  minutes: 22,
  glossary: ['sd-lease', 'sd-fencing-token', 'sd-skip-locked', 'sd-visibility-timeout', 'sd-heartbeat'],
  objectives: [
    'Separate schedule definitions from individual executions and store both durably',
    'Find due work efficiently with a time index (a min-heap in memory, an index on run_at in a database)',
    'Hand work to workers with leases, detect dead workers by lease expiry, and fence stale lease holders',
    'Explain why execution is at-least-once and make job handlers safe to run twice',
    'Compare leader-based dispatch, database row locking (SKIP LOCKED) and broker-based designs',
  ],
  skills: ['system-design', 'distributed', 'reliability'],
  intro: md(
    "\"Run this report every night at 02:00\", \"send this reminder in 3 days\", \"retry this webhook in 5 minutes\": nearly every product grows a need for **work that runs later**. On one machine, cron does it. The trouble starts when that machine is a single point of failure, when there are millions of schedules, or when a job runs for 20 minutes and the worker dies halfway.",
    "A distributed scheduler has to answer three questions: **what is due** (a time-ordered index), **who runs it** (handing out work so each execution has one owner at a time), and **what if the owner dies** (detect it and run the job again). The honest answer to the last question is that a job may run **more than once**: the scheduler provides at-least-once execution, and handlers make duplicates harmless. This lesson works the `ch-job-scheduler` challenge and implements the core in Go: a min-heap of due jobs, leases with fencing tokens, and a reaper that re-queues expired leases with backoff.",
  ),
  analogy: md(
    "A library's holds shelf. Each reserved book has a pickup-by date on a slip (the lease). If you don't collect it by then, the librarian puts it back into circulation for the next person (lease expiry and re-queue). If you turn up a day late waving your old slip, the librarian checks the slip number against the current one and says no (the fencing token). And the library would rather occasionally put the same book on hold twice than lose a reservation, so the people collecting books must cope with that (idempotent handlers).",
  ),
  visual: {
    spec: { kind: 'dist', props: { experiment: 'leader-election' } },
    caption: md(
      "One classic design has a single **leader** dispatcher that scans for due jobs, with standbys ready to take over. Kill the leader in the simulation and watch the election: for a short window nobody dispatches (jobs run late, not lost), and a stale leader that doesn't know it was replaced could dispatch the same job twice, which is why leadership needs terms or fencing. A simulation of the general algorithm, not of a specific product.",
    ),
  },
  moreVisuals: [
    {
      spec: { kind: 'dist', props: { experiment: 'distributed-lock' } },
      caption: md(
        "A **lease** on a job is a lock with an expiry. Pause the holder past the expiry and another worker acquires it; when the paused one resumes, only a **fencing token** check at the storage layer stops it from overwriting the newer result. The Go example implements exactly this with an increasing `Token` per lease.",
      ),
    },
  ],
  internals: md(
    "### Requirements",
    "**Functional:** create, update, pause and delete schedules (one-off at a time, or recurring by cron expression or interval); run each due execution on a worker; retries with backoff and a maximum number of attempts; a dead-letter list for jobs that keep failing; execution history and status.",
    "**Non-functional:** no due execution is ever silently lost (durable); executions start within a few seconds of their due time; a dead worker's job is retried automatically; the scheduler itself has no single point of failure; tolerate the **top-of-the-hour spike** when many cron schedules fire at once.",
    "### Estimates (stated assumptions)",
    "- 10M schedules; 20M executions/day → ~230/s average. Cron alignment is the real peak: assume 20K schedules (hourly ones, plus daily ones that happen to fall on this hour) fire exactly at `:00`; that is a burst of 20K jobs in the first seconds of the hour, against an average of ~230/s. Design for the burst (queue it and drain at worker capacity), not the average.\n- Schedule definitions ~1 KB → ~10 GB: one relational database holds them easily.\n- Execution history ~500 B × 20M/day ≈ 10 GB/day: partition by day and expire old partitions.\n- Worker capacity: if a job averages 2 s and the burst must drain in 60 s, 20K jobs need ~670 concurrent workers (20K × 2 / 60).",
    "### The core loop",
    "1. **Due index.** Executions sit in a structure ordered by `run_at`: a min-heap in memory, or a B-tree index on `(state, run_at)` in a database. \"What is due?\" is \"peek the minimum\" or `WHERE state='due' AND run_at <= now() ORDER BY run_at LIMIT 100`.\n2. **Lease.** Dispatching an execution marks it `leased` with `lease_until = now + lease` and a **fencing token**, a number that increases with every lease. Workers heartbeat to extend long leases.\n3. **Complete.** The worker reports success **with its token**; the store accepts it only if the token is still current.\n4. **Reap.** Executions whose lease expired go back to `due` with exponential backoff, or to the dead-letter list after the last attempt.\n5. **Recurring schedules** create the next execution when one is created or finishes, computed from the cron expression, so the schedule table never needs a full scan.",
    "### Why at-least-once is the honest guarantee",
    "A worker can finish a job's side effect (send the email) and crash before it reports completion. The scheduler cannot tell this apart from a worker that crashed before doing anything, so it must run the job again. **Exactly-once execution is not achievable in general; exactly-once *effect* is**, by making handlers idempotent: an idempotency key per execution (`schedule_id + scheduled_time`) that downstream systems dedupe on, or a conditional write keyed on the token.",
  ),
  deepDive: md(
    "### API",
    fence(`POST   /v1/schedules           {"name":"nightly-report","cron":"0 2 * * *","tz":"Europe/Berlin",
                                 "target":{"type":"http","url":"https://reports.example.com/run"},
                                 "retry":{"max_attempts":5,"backoff":"exponential"}}
POST   /v1/jobs                {"run_at":"2026-12-24T09:00:00Z","target":{...}}   Idempotency-Key: <uuid>
PATCH  /v1/schedules/{id}      {"paused": true}
GET    /v1/schedules/{id}/executions?status=failed
-- worker protocol (internal)
lease(n) → [{execution_id, token, payload}]   heartbeat(id, token)   complete(id, token, result)`, 'text'),
    "### Data model",
    fence(`schedules(id PK, cron, tz, target, retry_policy, paused, next_run_at)
executions(id PK, schedule_id, scheduled_for, run_at, state, attempt, lease_until, token, last_error,
           UNIQUE (schedule_id, scheduled_for))          -- one execution per slot, even if created twice
CREATE INDEX ON executions (run_at) WHERE state = 'due';  -- the due index
CREATE INDEX ON executions (lease_until) WHERE state = 'leased';`, 'sql'),
    "### High-level design (reference)",
    "The API writes schedules and executions to Postgres. Several **dispatcher** replicas loop: claim a batch of due rows with `SELECT … FOR UPDATE SKIP LOCKED`, mark them leased with a new token, and publish them to a broker. **Executors** consume, run the job against its target with a timeout, and complete with their token. Dispatchers also reap expired leases. Because `SKIP LOCKED` makes concurrent dispatchers skip each other's rows, there is no leader to elect.",
    "### Alternatives",
    "- **A. Leader-elected dispatcher** (a lease in etcd/ZooKeeper or a database row): one process scans and dispatches; standbys take over. Simple reasoning, one scanner; but the leader is a throughput ceiling and failover leaves a gap. Google's SRE book describes a replicated cron service that uses Paxos to agree on which jobs have launched, to avoid both skipping and double-launching across failover ([Distributed Periodic Scheduling with Cron](https://sre.google/sre-book/distributed-periodic-scheduling/)).\n- **B. Database row locking (reference)**: Postgres [`FOR UPDATE SKIP LOCKED`](https://www.postgresql.org/docs/current/sql-select.html#SQL-FOR-UPDATE-SHARE) lets many dispatchers claim disjoint rows. No coordination service; the database is the bottleneck at very high rates, so partition `executions` (e.g. by hash of id) when needed.\n- **C. Broker-native delays**: put jobs on a queue with a delivery delay or a visibility timeout (SQS's [visibility timeout](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/sqs-visibility-timeout.html) is a lease by another name). Little code; limited maximum delays, weak querying (\"show me all failed jobs for customer X\") and cron logic still lives elsewhere.\n- **D. Time-bucketed partitions**: shard the due index by time bucket (one partition per minute) and by hash, each owned by one dispatcher. Scales furthest, most moving parts.",
    "### Bottlenecks and failures",
    "- **Top-of-the-hour burst**: dispatch fast into the broker and let executors drain at their pace; optionally add jitter to schedules that don't need exact times (\"any time in the 02:00 hour\").\n- **Executor dies mid-job**: lease expires, reaper re-queues, a different executor runs it again; the old executor's late completion is rejected by token.\n- **Dispatcher dies after claiming**: its rows stay leased with no consumer; the lease expiry returns them. Keep dispatch leases short.\n- **Database primary down**: no new dispatch until failover; jobs run late, none are lost. Track \"dispatch lag\" (now − oldest due `run_at`).\n- **Poison job** that crashes executors: bounded attempts then dead letter, or it eats capacity forever.\n- **Clock skew**: compare `run_at` and `lease_until` against **one** clock (the database's `now()`), not each worker's.",
    "### Trade-offs",
    "The reference design trades peak throughput for simplicity: one Postgres cluster is the source of truth, the due index and the lock manager. That is the right call up to thousands of dispatches per second; past that, partition the executions table or move to time-bucketed sharding.",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Job scheduler: Postgres as due index and lock manager, broker for dispatch',
        design: {
          nodes: [
            { id: 'client', kind: 'client', label: 'Services and admins', x: 70, y: 200 },
            { id: 'lb', kind: 'load-balancer', label: 'Load balancer', x: 230, y: 200, replicas: 2 },
            { id: 'api', kind: 'go-service', label: 'Scheduler API', x: 420, y: 200, replicas: 3 },
            { id: 'pg', kind: 'postgres', label: 'Postgres (schedules, executions)', x: 650, y: 200, replicas: 2, config: { dueIndex: '(run_at) WHERE state = due', claim: 'FOR UPDATE SKIP LOCKED' } },
            { id: 'disp', kind: 'worker', label: 'Dispatchers + reaper', x: 650, y: 420, replicas: 3, config: { schedule: 'poll every 1s', lease: '30s, heartbeat extends' } },
            { id: 'mq', kind: 'rabbitmq', label: 'Dispatch queue', x: 420, y: 440, replicas: 3 },
            { id: 'exec', kind: 'worker', label: 'Executors', x: 230, y: 440, replicas: 20, config: { concurrency: '50 jobs each' } },
            { id: 'target', kind: 'external-api', label: 'Job targets (HTTP)', x: 90, y: 540, config: { timeout: 'per job, default 60s' } },
            { id: 'mon', kind: 'monitoring', label: 'Metrics: dispatch lag, failures', x: 880, y: 420 },
          ],
          edges: [
            { id: 'c-lb', from: 'client', to: 'lb', protocol: 'https' },
            { id: 'lb-api', from: 'lb', to: 'api', protocol: 'http' },
            { id: 'api-pg', from: 'api', to: 'pg', protocol: 'sql' },
            { id: 'disp-pg', from: 'disp', to: 'pg', protocol: 'sql', label: 'claim due, reap expired' },
            { id: 'disp-mq', from: 'disp', to: 'mq', protocol: 'amqp', async: true, label: 'dispatch (id, token)' },
            { id: 'mq-exec', from: 'mq', to: 'exec', protocol: 'amqp', async: true },
            { id: 'exec-target', from: 'exec', to: 'target', protocol: 'https', label: 'run job' },
            { id: 'exec-pg', from: 'exec', to: 'pg', protocol: 'sql', label: 'heartbeat / complete with token' },
            { id: 'api-mon', from: 'api', to: 'mon', protocol: 'otlp', async: true },
            { id: 'disp-mon', from: 'disp', to: 'mon', protocol: 'otlp', async: true },
            { id: 'exec-mon', from: 'exec', to: 'mon', protocol: 'otlp', async: true },
          ],
          flows: [
            {
              id: 'create', name: 'Create a schedule', steps: [
                { edge: 'c-lb', note: 'POST /v1/schedules' },
                { edge: 'lb-api' },
                { edge: 'api-pg', note: 'INSERT schedule + first execution (next run_at from cron)' },
                { edge: 'api-pg', reverse: true },
                { edge: 'lb-api', reverse: true },
                { edge: 'c-lb', reverse: true, note: '201 Created' },
              ],
            },
            {
              id: 'run', name: 'Dispatch and execute', steps: [
                { edge: 'disp-pg', note: 'SELECT … WHERE state=due AND run_at<=now() FOR UPDATE SKIP LOCKED LIMIT 100; mark leased, token++' },
                { edge: 'disp-pg', reverse: true },
                { edge: 'disp-mq', note: 'publish (execution id, token)' },
                { edge: 'mq-exec' },
                { edge: 'exec-target', note: 'run with timeout and idempotency key' },
                { edge: 'exec-target', reverse: true },
                { edge: 'exec-pg', note: 'UPDATE … SET state=done WHERE id=$1 AND token=$2' },
                { edge: 'exec-pg', reverse: true, note: '0 rows: lease was lost, result discarded' },
              ],
            },
            {
              id: 'reap', name: 'Executor died: reap the lease', steps: [
                { edge: 'disp-pg', note: 'UPDATE … SET state=due, run_at=now()+backoff WHERE state=leased AND lease_until<now() AND attempt<max' },
                { edge: 'disp-pg', reverse: true, note: 'job will be dispatched again' },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "Postgres is the single source of truth: schedules, executions, the due index and the row locks that keep dispatchers from claiming the same row. The broker only smooths bursts between dispatchers and executors; if a message is lost, the lease expires and the reaper re-queues the execution, so nothing depends on the broker being perfect. Play the reap flow and ask: what happens to the executor that was merely slow, not dead? (Its completion carries an old token, matches 0 rows, and is discarded; its side effect must be idempotent.)",
    ),
  },
  tradeoffs: md(
    "- **Database-centric vs coordination service vs broker-native**: a database with `SKIP LOCKED` gives queryable state and transactions with no extra infrastructure, but caps throughput at what one cluster can do. A leader in etcd/ZooKeeper keeps one scanner but adds a dependency and failover gaps. Broker delay/visibility features minimize code but make visibility (\"what is scheduled for tomorrow?\") and long delays hard.\n- **Lease length**: short leases detect dead workers quickly but need frequent heartbeats and risk expiring during GC pauses or slow I/O (duplicates); long leases cause long delays after a crash. Pick from the job duration distribution and use heartbeats for long jobs.\n- **Polling vs push**: polling the due index every second is simple and robust, costs some idle queries, and adds up to one poll interval of latency; an in-memory timer wheel/heap per dispatcher is precise but must be rebuilt after restarts and kept consistent with the database.\n- **Precision vs smoothing**: exact cron times produce bursts; adding jitter flattens load but changes semantics, so make it opt-in.\n- **Build vs adopt**: Kubernetes [CronJobs](https://kubernetes.io/docs/concepts/workloads/controllers/cron-jobs/), workflow engines such as Temporal, and queue libraries already solve much of this. Build your own only when the requirements (scale, multi-tenancy, querying) clearly don't fit.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"container/heap"
	"errors"
	"fmt"
	"slices"
)

// Job is one execution of a scheduled task. Times are seconds on an
// injected clock, so the simulation is deterministic.
type Job struct {
	ID         string
	RunAt      int64 // when it becomes due (heap key)
	Attempt    int
	LeaseUntil int64
	Token      int64 // fencing token of the current lease
}

// dueHeap is a min-heap of jobs ordered by RunAt (container/heap).
type dueHeap []*Job

func (h dueHeap) Len() int           { return len(h) }
func (h dueHeap) Less(i, j int) bool { return h[i].RunAt < h[j].RunAt }
func (h dueHeap) Swap(i, j int)      { h[i], h[j] = h[j], h[i] }
func (h *dueHeap) Push(x any)        { *h = append(*h, x.(*Job)) }
func (h *dueHeap) Pop() any {
	old := *h
	j := old[len(old)-1]
	*h = old[:len(old)-1]
	return j
}

var ErrStaleLease = errors.New("stale lease: job was re-leased or finished")

type Scheduler struct {
	due         dueHeap
	leased      map[string]*Job
	lease       int64 // lease duration in seconds
	maxAttempts int
	tokens      int64
	Dead        []string
}

func NewScheduler(lease int64, maxAttempts int) *Scheduler {
	return &Scheduler{leased: map[string]*Job{}, lease: lease, maxAttempts: maxAttempts}
}

func (s *Scheduler) Schedule(id string, at int64) {
	heap.Push(&s.due, &Job{ID: id, RunAt: at})
}

// Lease hands the earliest due job to a worker for s.lease seconds.
func (s *Scheduler) Lease(now int64) (Job, bool) {
	if s.due.Len() == 0 || s.due[0].RunAt > now {
		return Job{}, false
	}
	j := heap.Pop(&s.due).(*Job)
	s.tokens++
	j.Attempt++
	j.Token = s.tokens
	j.LeaseUntil = now + s.lease
	s.leased[j.ID] = j
	return *j, true
}

// Complete succeeds only for the current lease holder (fencing).
func (s *Scheduler) Complete(id string, token int64) error {
	j, ok := s.leased[id]
	if !ok || j.Token != token {
		return ErrStaleLease
	}
	delete(s.leased, id)
	return nil
}

// Reap re-queues jobs whose lease expired (the worker died or hung), with
// exponential backoff, or dead-letters them after maxAttempts.
func (s *Scheduler) Reap(now int64) {
	var expired []string
	for id, j := range s.leased {
		if j.LeaseUntil <= now {
			expired = append(expired, id)
		}
	}
	slices.Sort(expired) // map order is random; keep the output deterministic
	for _, id := range expired {
		j := s.leased[id]
		delete(s.leased, id)
		if j.Attempt >= s.maxAttempts {
			s.Dead = append(s.Dead, id)
			fmt.Printf("t=%d reap %s: attempt %d expired -> dead letter\\n", now, id, j.Attempt)
			continue
		}
		j.RunAt = now + int64(1)<<j.Attempt // 2s, 4s, 8s...
		heap.Push(&s.due, j)
		fmt.Printf("t=%d reap %s: attempt %d expired -> retry at t=%d\\n", now, id, j.Attempt, j.RunAt)
	}
}

func main() {
	s := NewScheduler(30, 3)
	s.Schedule("report", 10)
	s.Schedule("invoice", 0)
	s.Schedule("cleanup", 5)

	lease := func(t int64, worker string) Job {
		j, ok := s.Lease(t)
		if ok {
			fmt.Printf("t=%d %s leases %s (attempt %d, token %d, until t=%d)\\n", t, worker, j.ID, j.Attempt, j.Token, j.LeaseUntil)
		}
		return j
	}

	inv := lease(0, "w1") // w1 will hang (GC pause, network partition...)
	cl := lease(5, "w2")
	fmt.Println("t=6 w2 completes cleanup:", s.Complete(cl.ID, cl.Token))
	rep := lease(10, "w2")
	fmt.Println("t=12 w2 completes report:", s.Complete(rep.ID, rep.Token))

	s.Reap(30)      // invoice's lease ran out
	lease(31, "w2") // not due yet: backoff until t=32
	inv2 := lease(32, "w2")
	fmt.Println("t=33 w1 wakes up, completes invoice:", s.Complete(inv.ID, inv.Token))
	fmt.Println("t=34 w2 completes invoice:", s.Complete(inv2.ID, inv2.Token))
	fmt.Println("dead letters:", s.Dead)
}`,
    expectedOutput: `t=0 w1 leases invoice (attempt 1, token 1, until t=30)
t=5 w2 leases cleanup (attempt 1, token 2, until t=35)
t=6 w2 completes cleanup: <nil>
t=10 w2 leases report (attempt 1, token 3, until t=40)
t=12 w2 completes report: <nil>
t=30 reap invoice: attempt 1 expired -> retry at t=32
t=32 w2 leases invoice (attempt 2, token 4, until t=62)
t=33 w1 wakes up, completes invoice: stale lease: job was re-leased or finished
t=34 w2 completes invoice: <nil>
dead letters: []`,
  },
  walkthrough: [
    { lines: [10, 18], text: "An execution carries its due time, attempt count, lease deadline and **fencing token**. All times are integers on an injected clock, so the run is deterministic; production code would take a clock interface (or use the database's `now()`)." },
    { lines: [20, 32], text: "The due index is a min-heap via `container/heap`: `Less` compares `RunAt`, so `due[0]` is always the next job to run, and push/pop are O(log n). In a database the same role is played by an index on `run_at`." },
    { lines: [34, 51], text: "The scheduler holds the heap, the currently leased jobs, the lease length, the attempt limit, a token counter and the dead-letter list." },
    { lines: [53, 65], text: "`Lease` only hands out a job whose `RunAt` has passed. It increments the attempt, issues a **new, larger token** and records the lease deadline. The returned `Job` is a copy, as a worker would receive over the network." },
    { lines: [67, 75], text: "`Complete` is the fencing check: it succeeds only if the caller's token is the current one. This is the in-memory version of `UPDATE … WHERE id=$1 AND token=$2` and checking rows affected." },
    { lines: [77, 99], text: "`Reap` finds expired leases (sorted, since map iteration order is random), and either re-queues them with exponential backoff (2 s, 4 s, 8 s…) or dead-letters them after `maxAttempts`." },
    { lines: [101, 127], text: "The timeline: w1 leases `invoice` and hangs. At t=30 its lease expires and the job is re-queued for t=32; at t=31 it is not due yet. w2 runs it with token 4. When w1 wakes at t=33 and tries to complete with token 1, it is rejected. The job ran (at least) twice, which is why the handler itself must be idempotent." },
  ],
  failureExperiment: {
    spec: { kind: 'dist', props: { experiment: 'idempotency' } },
    instructions: md(
      "**Simulation: at-least-once delivery meets side effects.** Send a request, drop the response, and let the client retry. Without an idempotency key the effect happens twice; with one, the server recognizes the duplicate. A job re-run after an expired lease is exactly this situation.",
      "**Try it in Go:**\n1. In `main`, change the lease to 5 s. Which jobs now expire before their workers complete them, and how many attempts does each get?\n2. Set `maxAttempts` to 1 and repeat the w1 hang. Where does `invoice` end up?\n3. Remove the token check from `Complete` (accept any caller). Replay the timeline: w1's late completion is now accepted, even though w2 holds the current lease. In a real system, which result would be stored, and why is that dangerous for a job such as \"charge the customer\"?",
    ),
  },
  production: md(
    "- **Key metrics**: dispatch lag (now − oldest due `run_at`), executions by state, lease expiries per minute (rising means workers are dying or leases are too short), attempts distribution, dead-letter count, per-target error rate.\n- **Time zones and DST**: store the schedule's time zone and compute the next run in that zone; decide what happens to 02:30 on the night clocks skip it, and on the night it happens twice. Document it.\n- **Multi-tenancy**: per-tenant concurrency limits and fair queuing, or one tenant's 100K-job burst starves everyone.\n- **Operations**: pause/resume schedules, re-drive dead letters, and \"run now\" buttons; all audited.\n- **History retention**: partition executions by day and drop old partitions instead of mass `DELETE`.\n- **Security**: targets are effectively remote code triggers. Authenticate the API, restrict target URLs (no internal metadata endpoints), and sign requests to targets.",
  ),
  mistakes: [
    {
      title: 'Cron on one machine as the production scheduler',
      explanation: "When that VM is down or being replaced, jobs silently don't run, and nobody notices until a report is missing. If two machines run the same crontab for redundancy, every job runs twice. A durable store of executions plus leases fixes both.",
    },
    {
      title: 'Assuming a job runs exactly once',
      explanation: "A worker can complete the side effect and crash before acknowledging. Retries will run it again. Give each execution an idempotency key (`schedule_id` + `scheduled_for`) and make the target dedupe, or design the job to be naturally idempotent (\"set status to X\", not \"add 1\").",
    },
    {
      title: 'Completing without a fencing check',
      wrong: `UPDATE executions SET state = 'done', result = $2 WHERE id = $1`,
      right: `UPDATE executions SET state = 'done', result = $3
WHERE id = $1 AND token = $2 AND state = 'leased'   -- 0 rows: you lost the lease`,
      explanation: "A worker that was paused past its lease will otherwise overwrite the result of the worker that legitimately re-ran the job, or mark a re-queued job done before it ran.",
    },
    {
      title: 'Retrying forever without backoff',
      explanation: "A failing target retried immediately and indefinitely turns into a self-inflicted load test, and a poison job consumes executor capacity forever. Use capped exponential backoff with jitter and a maximum number of attempts, then dead-letter.",
    },
  ],
  bestPractices: [
    "Store executions durably and index them by due time; never rely on in-memory timers as the only record.",
    "Hand out work as leases with fencing tokens; check the token on every write a worker makes.",
    "Treat execution as at-least-once and make every handler idempotent.",
    "Use one clock (the database's) for due times and lease expiry.",
    "Bound retries with capped, jittered backoff and a dead-letter list that operators can inspect and re-drive.",
    "Measure dispatch lag and lease expiries; they are the scheduler's SLIs.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'Capped exponential backoff. A job fails at t=0 and every retry fails too. At which times does it run again (cumulative)?',
      code: `package main

import "fmt"

// backoff returns the delay before retry number attempt (1-based),
// doubling from base and capped at limit.
func backoff(attempt int, base, limit int64) int64 {
	d := base << (attempt - 1)
	return min(d, limit)
}

func main() {
	at := int64(0)
	for attempt := 1; attempt <= 5; attempt++ {
		at += backoff(attempt, 10, 60)
		fmt.Print(at, " ")
	}
	fmt.Println()
}`,
      answer: `10 30 70 130 190`,
      explanation: "Delays are 10, 20, 40, then capped at 60, 60. Cumulative: 10, 30, 70, 130, 190. In production add jitter so that many jobs that failed together don't all retry in the same second.",
    },
    {
      kind: 'mcq',
      prompt: 'An executor finishes sending an email, then crashes before reporting completion. What does a correct scheduler do?',
      options: [
        'Nothing: the email was sent, so the job is done',
        'Mark the job as failed permanently',
        'After the lease expires, run the job again; the handler must use an idempotency key so the email is not sent twice',
        'Ask the email provider whether it was sent before every run',
      ],
      answer: 2,
      explanation: "The scheduler can't distinguish \"crashed after the side effect\" from \"crashed before it\", so it retries (at-least-once). Duplicates are made harmless by idempotency, not prevented by the scheduler.",
    },
    {
      kind: 'mcq',
      prompt: 'Several dispatcher replicas poll the same Postgres table for due jobs. What stops two of them claiming the same row without a leader?',
      options: [
        'Polling at different intervals',
        'SELECT … FOR UPDATE SKIP LOCKED inside a transaction that marks the rows leased',
        'A unique index on run_at',
        'READ UNCOMMITTED isolation',
      ],
      answer: 1,
      explanation: "`FOR UPDATE` locks the selected rows and `SKIP LOCKED` makes other transactions skip rows already locked instead of waiting, so concurrent dispatchers claim disjoint batches.",
    },
    {
      kind: 'findbug',
      prompt: 'This reaper is meant to re-queue executions whose lease has expired. Which line causes healthy, still-running jobs to be run twice?',
      code: `func (s *Scheduler) Reap(now int64) {
	for id, j := range s.leased {
		if j.LeaseUntil > now {
			delete(s.leased, id)
			j.RunAt = now + backoff(j.Attempt)
			heap.Push(&s.due, j)
		}
	}
}`,
      bugLines: [3],
      explanation: "The comparison is inverted: it re-queues every job whose lease is still valid, so running jobs get dispatched again while their workers are still working. It should be `j.LeaseUntil <= now`.",
    },
  ],
  exercises: [
    {
      id: 'b8-job-scheduler-leases',
      title: 'A min-heap scheduler with leases',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "The heap, `Job`, `Schedule` and the constructor are written. Implement the lease protocol:",
        "- `Acquire(now)`: if the earliest job is due (`RunAt <= now`), pop it, increment `Attempt`, give it a new strictly increasing `Token`, set `LeaseUntil = now + s.Lease`, record it in `s.leased` and return a copy. Otherwise return `false`.\n- `Complete(id, token)`: succeed only if `id` is leased with exactly that token; otherwise return `ErrStaleLease`.\n- `Reap(now)`: for every leased job with `LeaseUntil <= now`, in ID order: remove it from `leased`; if `Attempt >= MaxAttempts` append its ID to `Dead`, else set `RunAt = now + 2^Attempt` and push it back on the heap.",
      ),
      starter: `package main

import (
	"container/heap"
	"errors"
	"fmt"
	"slices"
)

type Job struct {
	ID         string
	RunAt      int64
	Attempt    int
	LeaseUntil int64
	Token      int64
}

type dueHeap []*Job

func (h dueHeap) Len() int { return len(h) }
func (h dueHeap) Less(i, j int) bool {
	if h[i].RunAt != h[j].RunAt {
		return h[i].RunAt < h[j].RunAt
	}
	return h[i].ID < h[j].ID // deterministic tie-break
}
func (h dueHeap) Swap(i, j int) { h[i], h[j] = h[j], h[i] }
func (h *dueHeap) Push(x any)   { *h = append(*h, x.(*Job)) }
func (h *dueHeap) Pop() any {
	old := *h
	j := old[len(old)-1]
	*h = old[:len(old)-1]
	return j
}

var ErrStaleLease = errors.New("stale lease")

type Scheduler struct {
	due         dueHeap
	leased      map[string]*Job
	Lease       int64 // lease duration
	MaxAttempts int
	tokens      int64
	Dead        []string
}

func NewScheduler(lease int64, maxAttempts int) *Scheduler {
	return &Scheduler{leased: map[string]*Job{}, Lease: lease, MaxAttempts: maxAttempts}
}

// Schedule adds a job that becomes due at time at.
func (s *Scheduler) Schedule(id string, at int64) {
	heap.Push(&s.due, &Job{ID: id, RunAt: at})
}

// Acquire leases the earliest due job (RunAt <= now): increment Attempt,
// assign a new, strictly increasing Token, set LeaseUntil = now + s.Lease and
// remember it as leased. ok is false if no job is due.
func (s *Scheduler) Acquire(now int64) (Job, bool) {
	// TODO: peek s.due[0], heap.Pop, fill in the lease, store in s.leased.
	return Job{}, false
}

// Complete finishes a leased job. It returns ErrStaleLease unless id is
// currently leased with exactly this token.
func (s *Scheduler) Complete(id string, token int64) error {
	// TODO
	return nil
}

// Reap handles every leased job with LeaseUntil <= now, in ID order: if its
// Attempt has reached MaxAttempts it is appended to Dead; otherwise it is
// re-queued with RunAt = now + 2^Attempt.
func (s *Scheduler) Reap(now int64) {
	// TODO: collect expired IDs, sort them (slices.Sort), then re-queue or dead-letter.
	_ = slices.Sort[[]string]
}

func main() {
	s := NewScheduler(30, 2)
	s.Schedule("a", 0)
	j, _ := s.Acquire(0)
	fmt.Println(j.ID, j.Attempt, j.Token, j.LeaseUntil)
	s.Reap(30)
	_, ok := s.Acquire(31)
	fmt.Println("due at 31:", ok)
	j2, _ := s.Acquire(32)
	fmt.Println("old token:", s.Complete("a", j.Token))
	fmt.Println("new token:", s.Complete("a", j2.Token))
}`,
      solution: `package main

import (
	"container/heap"
	"errors"
	"fmt"
	"slices"
)

type Job struct {
	ID         string
	RunAt      int64
	Attempt    int
	LeaseUntil int64
	Token      int64
}

type dueHeap []*Job

func (h dueHeap) Len() int { return len(h) }
func (h dueHeap) Less(i, j int) bool {
	if h[i].RunAt != h[j].RunAt {
		return h[i].RunAt < h[j].RunAt
	}
	return h[i].ID < h[j].ID // deterministic tie-break
}
func (h dueHeap) Swap(i, j int) { h[i], h[j] = h[j], h[i] }
func (h *dueHeap) Push(x any)   { *h = append(*h, x.(*Job)) }
func (h *dueHeap) Pop() any {
	old := *h
	j := old[len(old)-1]
	*h = old[:len(old)-1]
	return j
}

var ErrStaleLease = errors.New("stale lease")

type Scheduler struct {
	due         dueHeap
	leased      map[string]*Job
	Lease       int64 // lease duration
	MaxAttempts int
	tokens      int64
	Dead        []string
}

func NewScheduler(lease int64, maxAttempts int) *Scheduler {
	return &Scheduler{leased: map[string]*Job{}, Lease: lease, MaxAttempts: maxAttempts}
}

// Schedule adds a job that becomes due at time at.
func (s *Scheduler) Schedule(id string, at int64) {
	heap.Push(&s.due, &Job{ID: id, RunAt: at})
}

// Acquire leases the earliest due job (RunAt <= now): increment Attempt,
// assign a new, strictly increasing Token, set LeaseUntil = now + s.Lease and
// remember it as leased. ok is false if no job is due.
func (s *Scheduler) Acquire(now int64) (Job, bool) {
	if s.due.Len() == 0 || s.due[0].RunAt > now {
		return Job{}, false
	}
	j := heap.Pop(&s.due).(*Job)
	s.tokens++
	j.Attempt++
	j.Token = s.tokens
	j.LeaseUntil = now + s.Lease
	s.leased[j.ID] = j
	return *j, true
}

// Complete finishes a leased job. It returns ErrStaleLease unless id is
// currently leased with exactly this token.
func (s *Scheduler) Complete(id string, token int64) error {
	j, ok := s.leased[id]
	if !ok || j.Token != token {
		return ErrStaleLease
	}
	delete(s.leased, id)
	return nil
}

// Reap handles every leased job with LeaseUntil <= now, in ID order: if its
// Attempt has reached MaxAttempts it is appended to Dead; otherwise it is
// re-queued with RunAt = now + 2^Attempt.
func (s *Scheduler) Reap(now int64) {
	var expired []string
	for id, j := range s.leased {
		if j.LeaseUntil <= now {
			expired = append(expired, id)
		}
	}
	slices.Sort(expired)
	for _, id := range expired {
		j := s.leased[id]
		delete(s.leased, id)
		if j.Attempt >= s.MaxAttempts {
			s.Dead = append(s.Dead, id)
			continue
		}
		j.RunAt = now + int64(1)<<j.Attempt
		heap.Push(&s.due, j)
	}
}

func main() {
	s := NewScheduler(30, 2)
	s.Schedule("a", 0)
	j, _ := s.Acquire(0)
	fmt.Println(j.ID, j.Attempt, j.Token, j.LeaseUntil)
	s.Reap(30)
	_, ok := s.Acquire(31)
	fmt.Println("due at 31:", ok)
	j2, _ := s.Acquire(32)
	fmt.Println("old token:", s.Complete("a", j.Token))
	fmt.Println("new token:", s.Complete("a", j2.Token))
}`,
      hints: [
        "`s.due[0]` is the minimum; check `s.due.Len() > 0` first, then `heap.Pop(&s.due).(*Job)`.",
        "Increment `s.tokens` and assign it, so every lease gets a token larger than any before it.",
        "Collect expired IDs into a slice, `slices.Sort` it, then process; `int64(1) << j.Attempt` is 2^Attempt.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"errors"
	"slices"
	"testing"
)

func TestAcquireOrderAndLease(t *testing.T) {
	s := NewScheduler(30, 3)
	s.Schedule("b", 5)
	s.Schedule("a", 0)
	s.Schedule("c", 100)
	if _, ok := s.Acquire(-1); ok {
		t.Fatal("nothing is due at t=-1")
	}
	j, ok := s.Acquire(10)
	if !ok || j.ID != "a" || j.Attempt != 1 || j.LeaseUntil != 40 {
		t.Fatalf("first Acquire(10) = %+v %v, want job a, attempt 1, lease until 40", j, ok)
	}
	k, ok := s.Acquire(10)
	if !ok || k.ID != "b" || k.Token <= j.Token {
		t.Fatalf("second Acquire(10) = %+v %v, want job b with a larger token than %d", k, ok, j.Token)
	}
	if _, ok := s.Acquire(10); ok {
		t.Fatal("c is not due until t=100")
	}
}

func TestCompleteFencing(t *testing.T) {
	s := NewScheduler(30, 3)
	s.Schedule("a", 0)
	j, _ := s.Acquire(0)
	if err := s.Complete("a", j.Token+1); !errors.Is(err, ErrStaleLease) {
		t.Fatalf("Complete with wrong token = %v, want ErrStaleLease", err)
	}
	if err := s.Complete("a", j.Token); err != nil {
		t.Fatalf("Complete with right token = %v, want nil", err)
	}
	if err := s.Complete("a", j.Token); !errors.Is(err, ErrStaleLease) {
		t.Fatalf("second Complete = %v, want ErrStaleLease (already finished)", err)
	}
	if err := s.Complete("nope", 1); !errors.Is(err, ErrStaleLease) {
		t.Fatalf("Complete unknown job = %v, want ErrStaleLease", err)
	}
}

func TestReapRetriesThenDeadLetters(t *testing.T) {
	s := NewScheduler(10, 2)
	s.Schedule("a", 0)
	j1, _ := s.Acquire(0) // attempt 1, lease until 10
	s.Reap(9)
	if _, ok := s.Acquire(9); ok {
		t.Fatal("lease has not expired at t=9; nothing should be re-queued")
	}
	s.Reap(10) // expired -> retry at 10 + 2^1 = 12
	if _, ok := s.Acquire(11); ok {
		t.Fatal("retry must wait for backoff until t=12")
	}
	j2, ok := s.Acquire(12)
	if !ok || j2.Attempt != 2 || j2.Token == j1.Token {
		t.Fatalf("Acquire(12) = %+v %v, want attempt 2 with a new token", j2, ok)
	}
	if err := s.Complete("a", j1.Token); !errors.Is(err, ErrStaleLease) {
		t.Fatalf("old lease holder Complete = %v, want ErrStaleLease", err)
	}
	s.Reap(22) // attempt 2 == MaxAttempts -> dead letter
	if !slices.Equal(s.Dead, []string{"a"}) {
		t.Fatalf("Dead = %v, want [a]", s.Dead)
	}
	if _, ok := s.Acquire(1000); ok {
		t.Fatal("a dead-lettered job must not run again")
	}
}

func TestReapOrderDeterministic(t *testing.T) {
	s := NewScheduler(5, 1)
	for _, id := range []string{"z", "m", "a"} {
		s.Schedule(id, 0)
		s.Acquire(0)
	}
	s.Reap(5)
	if !slices.Equal(s.Dead, []string{"a", "m", "z"}) {
		t.Fatalf("Dead = %v, want [a m z] (sorted by ID)", s.Dead)
	}
}` },
      expectedOutputDescription: 'Jobs are leased in due order, stale tokens are rejected, expired leases are retried with backoff and dead-lettered after the last attempt.',
    },
  ],
  realWorld: md(
    "- Google's SRE book chapter [Distributed Periodic Scheduling with Cron](https://sre.google/sre-book/distributed-periodic-scheduling/) explains why a datacenter-scale cron must decide, consistently across replicas, whether each launch happened, and discusses the trade-off between skipping a launch and launching twice.\n- Slack's engineering blog post [Scaling Slack's Job Queue](https://slack.engineering/scaling-slacks-job-queue/) describes putting Kafka in front of their existing Redis-based job queue to absorb load and protect it during incidents: the same \"buffer the burst\" idea as the dispatch queue here.\n- Kubernetes [CronJobs](https://kubernetes.io/docs/concepts/workloads/controllers/cron-jobs/) document a concurrency policy (allow, forbid, replace) and warn that jobs should be idempotent because a job may be created more than once or not at all in some failure cases.\n- Martin Kleppmann's [How to do distributed locking](https://martin.kleppmann.com/2016/02/08/how-to-do-distributed-locking.html) is the standard explanation of why leases need fencing tokens.",
  ),
  goConnection: {
    lessons: ['l2-slices-package', 'l4-context-cancel', 'l4-timeouts', 'l5-background-jobs', 'l5-transactions', 'l4-synctest'],
    note: md(
      "`container/heap` turns any slice type with `Len/Less/Swap/Push/Pop` into a priority queue, which is exactly a due index. Executors run each job under `context.WithTimeout` so a stuck target can't hold a lease forever, and heartbeat from a goroutine with a `time.Ticker` until the job's context ends. The claim query is a `database/sql` transaction (`SELECT … FOR UPDATE SKIP LOCKED` then `UPDATE`), and completion checks `RowsAffected()` for the fencing condition. Because the scheduler is all about time, inject the clock (or use `testing/synctest`) so tests are fast and deterministic.",
    ),
  },
  summary: [
    'A scheduler needs a durable due index, a way to hand each execution to one worker at a time, and recovery when that worker dies.',
    'Leases with fencing tokens hand out work and reject late results from workers that lost their lease.',
    'Execution is at-least-once; exactly-once effect comes from idempotent handlers.',
    'Postgres with FOR UPDATE SKIP LOCKED is a simple leaderless dispatcher; leaders, broker delays and time-bucketed shards are alternatives with different limits.',
    'Design for the top-of-the-hour burst, bound retries with backoff and dead letters, and monitor dispatch lag.',
  ],
  furtherReading: [
    { title: 'Google SRE book: Distributed Periodic Scheduling with Cron', url: 'https://sre.google/sre-book/distributed-periodic-scheduling/', kind: 'book' },
    { title: 'PostgreSQL: SELECT, the locking clause (FOR UPDATE, SKIP LOCKED)', url: 'https://www.postgresql.org/docs/current/sql-select.html#SQL-FOR-UPDATE-SHARE', kind: 'official' },
    { title: 'How to do distributed locking (Martin Kleppmann)', url: 'https://martin.kleppmann.com/2016/02/08/how-to-do-distributed-locking.html', kind: 'blog' },
    { title: 'Amazon SQS visibility timeout', url: 'https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/sqs-visibility-timeout.html', kind: 'official' },
    { title: 'Kubernetes CronJob', url: 'https://kubernetes.io/docs/concepts/workloads/controllers/cron-jobs/', kind: 'official' },
    { title: 'container/heap', url: 'https://pkg.go.dev/container/heap', kind: 'package' },
  ],
  thinking: {
    model: 'A scheduler is a time-ordered queue plus a lending desk: each due execution is lent to one worker under a lease, and lent again when the lease runs out. That makes every job at-least-once, so the handler, not the scheduler, is what makes duplicates harmless.',
    questions: [
      'Is the schedule definition stored separately from each execution?',
      'How do we find what is due now without scanning every job?',
      'Who owns this execution right now, and until when?',
      'If the worker dies or pauses mid-job, what happens, and how quickly?',
      'Can the handler run twice safely, and can a stale worker still record a result?',
    ],
    approach: [
      'Store schedules and executions durably, and materialise the next execution from each schedule.',
      'Index executions by run time: a min-heap in memory or an index on run_at in a database.',
      'Hand out work under a lease carrying a fencing token that increases on every attempt.',
      'Reap expired leases and re-queue them with backoff, up to a retry cap.',
      'Reject completions whose token is not current, and make every handler idempotent.',
    ],
    rulesOfThumb: [
      'Make leases much longer than a normal run, and heartbeat to extend them for long jobs.',
      'Exactly-once execution is not on offer; design for at-least-once plus idempotent handlers.',
      'Start with the database you already run (SELECT ... FOR UPDATE SKIP LOCKED) before adding a broker or leader election.',
      'Every retry needs backoff and a cap, or one broken job turns into a storm.',
    ],
    misconceptions: [
      {
        myth: 'A lease guarantees only one worker is running the job.',
        reality: 'A paused or partitioned worker can outlive its lease and keep running; fencing tokens stop its writes from counting, not the work itself.',
      },
      {
        myth: 'Cron on one reliable server is good enough.',
        reality: 'It is a single point of failure that silently skips runs while it is down and cannot spread load.',
      },
    ],
    models: ['assume-it-happens-twice', 'clocks-lie', 'one-owner-per-resource'],
  },
}
