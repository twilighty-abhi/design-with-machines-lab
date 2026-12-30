import type { Lesson } from '../../../../types/content.ts'
import { fence, md } from '../b2/md.ts'

export const lesson: Lesson = {
  id: 'b5-scale-queues-backpressure',
  moduleId: 'b5-m3-async-processing',
  title: 'Queues and backpressure',
  minutes: 45,
  glossary: ['sd-backpressure', 'sd-message-queue', 'sd-queue-based-load-leveling', 'sd-littles-law', 'sd-load-shedding', 'sd-dead-letter-queue', 'sd-consumer-lag', 'sd-competing-consumers'],
  objectives: [
    'Explain what a queue buys (decoupling, burst absorption, retries) and what it cannot do (create capacity)',
    'Use Little\'s law to relate backlog, throughput and waiting time',
    'Choose an overload policy: block the producer (backpressure), reject (load shedding) or drop old work',
    'Implement a bounded queue and worker pool in Go with blocking and non-blocking submission',
    'Compare broker semantics (Kafka log vs RabbitMQ queue), delivery guarantees and dead-letter handling',
  ],
  skills: ['scalability', 'concurrency', 'system-design'],
  intro: md(
    "A queue sits between work that **arrives** and work that **gets done**. It lets an API accept a request in milliseconds and do the slow part (sending email, resizing images, calling a flaky partner) in background workers. It smooths bursts: a spike of 10,000 requests becomes a backlog that workers chew through at their own pace. And it isolates failures: if the email provider is down, jobs wait instead of failing the user's checkout.",
    "But a queue only **moves** waiting; it does not remove it. If work arrives faster than workers finish it **on average**, the backlog grows forever, every job waits longer, memory or disk runs out, and by the time old jobs run nobody wants their results. **Backpressure** is the set of mechanisms that push the \"slow down\" signal back toward producers: bounded queues, blocking sends, rejections with `429`/`503`, and admission limits.",
    "This lesson connects the theory (Little's law, overload policies, broker semantics) to Go, where a buffered channel **is** a bounded queue and `select` with `default` **is** load shedding.",
  ),
  analogy: md(
    "A coffee shop. The order counter takes orders fast; baristas make drinks slowly. The line of cups on the counter is the queue. During the morning rush it absorbs the spike and everyone gets coffee a bit later.",
    "If the shop takes orders all day faster than baristas can make them, the line of cups grows to the door, and people wait 40 minutes for a drink they gave up on. A sensible shop **caps** the counter: when it's full, the cashier either says \"one moment\" and stops taking orders (backpressure: the line of customers waits outside) or says \"sorry, we can't take more orders right now\" (load shedding). Both are better than accepting orders that can't be honored in time.",
  ),
  visual: {
    spec: { kind: 'concept', props: { concept: 'message-queue' } },
    caption: md(
      "Producers publish into a queue, consumers take messages and acknowledge them. Speed up producers or slow down consumers and watch the backlog; crash a consumer mid-message and watch the unacknowledged message get redelivered (at-least-once delivery). Conceptual simulation with its assumptions listed.",
    ),
  },
  moreVisuals: [
    {
      spec: { kind: 'concurrency', props: { scenario: 'worker-pool', workers: 3, buffer: 3 } },
      caption: md(
        "The same idea inside one Go process: a buffered `jobs` channel (capacity 3) feeding a fixed pool of worker goroutines. When the buffer is full, a plain send **blocks** the producer: that's backpressure for free. Conceptual model of the Go runtime.",
      ),
    },
    {
      spec: { kind: 'dist', props: { experiment: 'backpressure' } },
      caption: md(
        "Backpressure across services: a fast producer, a slow consumer and a bounded buffer between them. Compare dropping, blocking and rejecting when the buffer fills, and watch end-to-end latency for each.",
      ),
    },
  ],
  internals: md(
    "### Little's law",
    "For a stable system, **L = λ × W**: the average number of items in the system equals the arrival rate times the average time each spends in it. Rearranged, **W = L / λ**: a backlog of 10,000 jobs drained at 500 jobs/s means about 20 s of waiting for a newly arrived job. It also shows why an unbounded queue is dangerous: if arrivals λ exceed service capacity μ, L grows without limit and so does W.",
    "### Utilization and latency",
    "Queueing theory's other lesson: as utilization ρ = λ/μ approaches 1, waiting time grows sharply (in the simplest M/M/1 model, proportional to ρ/(1−ρ)). Running workers at 95% busy means long queues from ordinary randomness. Leave headroom.",
    "### Overload policies",
    "When the queue is full, something has to give:",
    "- **Block the producer** (backpressure): the send waits for space. Natural inside a process (a full Go channel) and in TCP flow control; RabbitMQ applies flow control to publishing connections when nodes fall behind ([RabbitMQ flow control](https://www.rabbitmq.com/docs/flow-control)). Must be bounded by a timeout, or blocked producers pile up upstream.\n- **Reject new work** (load shedding): fail fast with `503`/`429` so clients back off or go elsewhere. Keeps latency for accepted work low.\n- **Drop old work**: evict the oldest queued items (RabbitMQ's default `drop-head` overflow when a max length is set, [queue length limit](https://www.rabbitmq.com/docs/maxlength)). Useful when fresh data matters more than old (telemetry, real-time feeds).\n- **Grow** (unbounded queue): no immediate decision, which means an outage later.",
    "### Delivery guarantees",
    "Brokers typically offer **at-least-once** delivery: a message is redelivered if the consumer doesn't acknowledge it (crash, timeout). So consumers must be **idempotent** (dedupe by message ID or make the effect naturally repeatable). At-most-once (ack before processing) can lose messages. End-to-end exactly-once effects come from idempotent processing, not from the transport alone.",
    "### Two broker models",
    "- **Log (Kafka)**: a topic is split into **partitions**; messages with the same key go to the same partition and are read in order within it; consumers track their offset and messages are retained by time or size, not deleted on consumption ([Kafka introduction](https://kafka.apache.org/intro)). Parallelism within a consumer group is bounded by the partition count. Replay is easy.\n- **Queue (RabbitMQ)**: messages are routed to queues and removed when acknowledged; **prefetch** limits how many unacknowledged messages each consumer holds ([consumer prefetch](https://www.rabbitmq.com/docs/consumer-prefetch)), which is itself a backpressure mechanism. Rich routing, per-message acks, dead-lettering.",
  ),
  deepDive: md(
    "### Poison messages and dead-letter queues",
    "A message that always fails (bad payload, a bug) is retried forever and blocks or wastes workers. Cap attempts (with backoff), then move the message to a **dead-letter queue** for inspection and replay after a fix. Alert on DLQ growth.",
    "### Backlogs you can't drain",
    "After an outage, a huge backlog can take hours to drain while new work keeps arriving; meanwhile fresh requests wait behind stale ones. AWS describes strategies such as separating fresh from backlogged work, preferring newer work (LIFO-ish) for latency-sensitive systems, and putting TTLs on messages ([Avoiding insurmountable queue backlogs](https://aws.amazon.com/builders-library/avoiding-insurmountable-queue-backlogs/)).",
    "### Sizing workers",
    "Throughput ≈ workers / time-per-job. If a job takes 200 ms mostly waiting on I/O, 50 workers give about 250 jobs/s. More workers only help until the downstream (database, partner API) saturates; then extra concurrency just moves the queue downstream and adds contention. Bound concurrency to what the slowest dependency can take.",
    fence(`// A semaphore bounds in-flight calls to a fragile dependency.
sem := make(chan struct{}, 10)

func callPartner(ctx context.Context) error {
	select {
	case sem <- struct{}{}:
		defer func() { <-sem }()
	case <-ctx.Done():
		return ctx.Err() // waited too long for a slot
	}
	return partner.Do(ctx)
}`),
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'API → broker → worker pool, with a dead-letter queue',
        design: {
          nodes: [
            { id: 'client', kind: 'client', label: 'Clients', x: 70, y: 300 },
            { id: 'api', kind: 'go-service', label: 'upload API', x: 260, y: 300, replicas: 3, config: { onFull: '503 + Retry-After', accept: '202 Accepted + job id' } },
            { id: 'kafka', kind: 'kafka', label: 'Kafka: image-jobs (12 partitions)', x: 480, y: 300, config: { retention: '7d', key: 'user id' } },
            { id: 'workers', kind: 'worker', label: 'resize workers (consumer group)', x: 700, y: 300, replicas: 6, config: { concurrencyPerPod: 8, maxAttempts: 5 } },
            { id: 's3', kind: 'object-storage', label: 'Object storage', x: 920, y: 160 },
            { id: 'db', kind: 'postgres', label: 'jobs table (status)', x: 920, y: 300 },
            { id: 'dlq', kind: 'rabbitmq', label: 'dead-letter queue', x: 700, y: 500 },
            { id: 'mon', kind: 'monitoring', label: 'Consumer lag, DLQ depth', x: 480, y: 500 },
          ],
          edges: [
            { id: 'c-api', from: 'client', to: 'api', protocol: 'https' },
            { id: 'api-k', from: 'api', to: 'kafka', protocol: 'kafka', async: true, label: 'produce' },
            { id: 'k-w', from: 'kafka', to: 'workers', protocol: 'kafka', async: true, label: 'consume' },
            { id: 'w-s3', from: 'workers', to: 's3', protocol: 's3' },
            { id: 'w-db', from: 'workers', to: 'db', protocol: 'sql' },
            { id: 'w-dlq', from: 'workers', to: 'dlq', protocol: 'amqp', async: true, label: 'after 5 failures' },
            { id: 'k-mon', from: 'kafka', to: 'mon', protocol: 'otlp', async: true },
          ],
          flows: [
            {
              id: 'job', name: 'Accept fast, process later', steps: [
                { edge: 'c-api', note: 'POST /images' },
                { edge: 'api-k', note: 'enqueue; if the producer buffer is full, answer 503 instead of waiting forever' },
                { edge: 'c-api', reverse: true, note: '202 Accepted, job id' },
                { edge: 'k-w', note: 'a worker pulls the next message from its partitions' },
                { edge: 'w-s3', note: 'resize and store' },
                { edge: 'w-db', note: 'mark job done (idempotent: keyed by job id)' },
              ],
            },
            {
              id: 'poison', name: 'Poison message', steps: [
                { edge: 'k-w', note: 'corrupt image' },
                { edge: 'w-s3', note: 'fails, retried with backoff' },
                { edge: 'w-dlq', note: 'after max attempts: park it, alert, keep the partition moving' },
                { edge: 'k-mon', note: 'lag and DLQ depth are the key health signals' },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "The API answers `202 Accepted` as soon as the job is durably queued; workers process at their own pace. Partitions bound consumer parallelism (12 partitions → at most 12 active consumers in the group). Play both flows: normal processing, and a poison message that is parked in a dead-letter queue instead of blocking everything behind it. **Consumer lag** (how far workers are behind the log) is the metric that tells you whether the system keeps up.",
    ),
  },
  tradeoffs: md(
    "- **Synchronous vs queued**: do work inline when the user needs the result now and it is fast and reliable. Queue it when it is slow, retryable, bursty, or can complete after the response. Cost of queuing: eventual completion, a status API or notification, idempotent consumers, and a broker to operate.\n- **Block vs reject vs drop**: block inside a process or service when the producer can afford to wait (with a deadline); reject at system edges so clients back off and latency for accepted work stays low; drop oldest when stale work is worthless. Never \"grow forever\".\n- **Kafka vs RabbitMQ** (and managed equivalents): a log suits high-throughput streams, multiple independent consumer groups, ordering per key and replay; a traditional queue suits task distribution with per-message acks, priorities, flexible routing and delayed retries. Both can do the other's job less comfortably.\n- **In-process channel vs external broker**: a Go channel is the fastest queue there is, but its contents die with the process and only that process's workers can drain it. Use an external broker when jobs must survive restarts or be shared across instances.\n- **Queue size**: large buffers absorb bigger bursts but hide overload longer and increase worst-case latency (Little's law). Size from the latency you can tolerate: max queue ≈ acceptable wait × drain rate.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"sync"
	"time"
)

var ErrQueueFull = errors.New("queue full")

// Queue is a bounded job queue in front of a fixed worker pool.
type Queue struct {
	jobs chan int
}

// TrySubmit never blocks: if the buffer is full the caller hears "no" now
// (load shedding; an HTTP handler would answer 503 or 429).
func (q *Queue) TrySubmit(job int) error {
	select {
	case q.jobs <- job:
		return nil
	default:
		return ErrQueueFull
	}
}

// Submit blocks until there is room or ctx ends (backpressure: the producer slows down).
func (q *Queue) Submit(ctx context.Context, job int) error {
	select {
	case q.jobs <- job:
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}

func main() {
	q := &Queue{jobs: make(chan int, 3)}
	start := make(chan struct{}) // workers are stalled until we close this
	var (
		mu   sync.Mutex
		done []int
		wg   sync.WaitGroup
	)
	for range 2 {
		wg.Go(func() {
			<-start
			for j := range q.jobs {
				mu.Lock()
				done = append(done, j)
				mu.Unlock()
			}
		})
	}

	fmt.Println("-- consumers stalled, buffer of 3 --")
	for j := 1; j <= 5; j++ {
		fmt.Printf("TrySubmit(%d): %v\\n", j, q.TrySubmit(j))
	}
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Millisecond)
	fmt.Println("Submit(6) with 20ms deadline:", q.Submit(ctx, 6))
	cancel()

	close(start) // consumers recover
	ctx, cancel = context.WithTimeout(context.Background(), time.Second)
	fmt.Println("Submit(7) after recovery:", q.Submit(ctx, 7))
	cancel()
	close(q.jobs)
	wg.Wait()
	slices.Sort(done)
	fmt.Println("processed:", done)

	fmt.Println("-- model: 10 arrivals/tick, capacity 8/tick, 50 ticks --")
	unbounded, bounded, dropped := 0, 0, 0
	const limit = 40
	for range 50 {
		unbounded += 10 - 8 // the backlog only grows
		bounded += 10 - 8
		if bounded > limit { // the buffer is full: shed the excess
			dropped += bounded - limit
			bounded = limit
		}
	}
	fmt.Printf("unbounded: backlog %d, newest job waits %.1f ticks\\n", unbounded, float64(unbounded)/8)
	fmt.Printf("bounded(%d): backlog %d, newest job waits %.1f ticks, dropped %d\\n", limit, bounded, float64(bounded)/8, dropped)
}`,
    expectedOutput: `-- consumers stalled, buffer of 3 --
TrySubmit(1): <nil>
TrySubmit(2): <nil>
TrySubmit(3): <nil>
TrySubmit(4): queue full
TrySubmit(5): queue full
Submit(6) with 20ms deadline: context deadline exceeded
Submit(7) after recovery: <nil>
processed: [1 2 3 7]
-- model: 10 arrivals/tick, capacity 8/tick, 50 ticks --
unbounded: backlog 100, newest job waits 12.5 ticks
bounded(40): backlog 40, newest job waits 5.0 ticks, dropped 60`,
  },
  walkthrough: [
    { lines: [14, 28], text: "The queue is a buffered channel. `TrySubmit` uses `select` with `default`: if the send can't proceed immediately, it returns `ErrQueueFull` right away. That is **load shedding**: the caller learns \"no\" instantly and can answer `503`." },
    { lines: [30, 38], text: "`Submit` is **backpressure**: the send blocks while the buffer is full, but never longer than the context allows. An unbounded wait would just move the pile-up to the producers." },
    { lines: [40, 57], text: "Two workers (`sync.WaitGroup.Go`, Go 1.25+) range over the jobs channel. They first wait on `start`, simulating consumers that are stalled (a slow dependency, a deploy), which makes the following output deterministic." },
    { lines: [59, 65], text: "With consumers stalled, the 3-slot buffer accepts jobs 1–3 and sheds 4 and 5. A blocking `Submit(6)` waits 20 ms for room that never comes and returns `context deadline exceeded`." },
    { lines: [67, 74], text: "Consumers recover: `Submit(7)` waits only until a worker frees a slot. Closing `q.jobs` ends the workers' `range` loops; `wg.Wait` waits for them. Workers append in nondeterministic order, so the result is sorted before printing." },
    { lines: [76, 88], text: "A tiny arithmetic model of sustained overload: 10 arrivals and 8 completions per tick. Unbounded, the backlog grows by 2 every tick forever (and with Little's law, the wait for a new job grows with it). Bounded at 40, the wait is capped at 5 ticks and the excess, 60 jobs, is rejected explicitly instead of silently delayed." },
  ],
  failureExperiment: {
    spec: { kind: 'scale', props: { scenario: 'queue-backpressure' } },
    instructions: md(
      "**Simulation: unbounded vs bounded queue under overload.**",
      "1. Set the arrival rate slightly **below** worker capacity. The queue stays short; latency is stable.\n2. Raise arrivals to about 120% of capacity with an **unbounded** queue. Watch queue length and latency climb linearly with time and never come back while the overload lasts. Note the memory used by the backlog.\n3. Switch to a **bounded** queue that rejects when full. Latency for accepted jobs now plateaus; the excess is rejected immediately. Which would your users rather have: a fast \"try again\" or an answer in ten minutes?\n4. Drop arrivals back below capacity. How long does the unbounded backlog take to drain? (Little's law: backlog ÷ spare capacity.)",
      "**Try it in Go:** in the example, change the buffer to `make(chan int, 1000)` and submit 1,000 jobs while workers are stalled: nothing is rejected, and the last job will wait behind 999 others. Then change `TrySubmit` to a plain `q.jobs <- job` with the original buffer of 3: the program deadlocks (`fatal error: all goroutines are asleep - deadlock!`) because the producer blocks with no consumer able to run.",
    ),
  },
  production: md(
    "- **Monitor the queue, not just the workers**: depth, age of the oldest message, consumer lag (Kafka), processing rate, retry and DLQ counts. Alert on lag growth and on oldest-message age, which reflect user-visible delay.\n- **Bound everything**: queue length, message size, retries per message, concurrency per worker, and time a producer may block.\n- **Idempotent consumers**: dedupe by message or job ID in the same transaction as the effect (an `INSERT ... ON CONFLICT DO NOTHING` on a processed-messages table is a common way).\n- **Publish reliably**: writing to the database and publishing to the broker are two systems; use the transactional outbox pattern so a crash between them doesn't lose or invent events (Level B4).\n- **Graceful shutdown**: stop pulling new messages, finish or nack in-flight ones, then exit, so deploys don't cause redelivery storms or lost work.\n- **Autoscale on backlog**, not CPU: scale workers on lag or queue age, within the limit the downstream can handle.\n- **Retention and DLQ hygiene**: decide how long messages may wait and what happens to parked messages; a DLQ no one looks at is data loss with extra steps.",
  ),
  mistakes: [
    {
      title: 'An unbounded queue (or a goroutine per request)',
      wrong: `for req := range incoming {
	go handle(req) // no limit: memory grows with the backlog
}`,
      right: `jobs := make(chan Request, 100)
for range 8 {
	go func() {
		for r := range jobs {
			handle(r)
		}
	}()
}`,
      explanation: "Spawning a goroutine per item, or appending to a slice-backed queue, is an unbounded queue in disguise. Under sustained overload it grows until the process is OOM-killed, and latency grows with it. Fix the number of workers and the buffer size, and decide what happens when it's full.",
    },
    {
      title: 'Blocking forever on a full queue',
      wrong: `q.jobs <- job // handler goroutine waits as long as it takes`,
      right: `ctx, cancel := context.WithTimeout(r.Context(), 100*time.Millisecond)
defer cancel()
select {
case q.jobs <- job:
case <-ctx.Done():
	http.Error(w, "busy, retry later", http.StatusServiceUnavailable)
	return
}`,
      explanation: "A blocking send with no deadline turns a slow consumer into stuck HTTP handlers, exhausted connections and timeouts upstream. If nothing can ever receive, Go reports `fatal error: all goroutines are asleep - deadlock!`; in a server with other goroutines alive, it simply hangs. Always bound the wait with a context deadline or use `select` with `default`. The request context alone is not enough: it ends only when the client disconnects (or a server timeout fires), which may be much later than you want a handler to wait.",
    },
    {
      title: 'Closing a channel while producers may still send',
      explanation: md(
        "Closing `jobs` to stop workers while a handler can still call `Submit` crashes the process:",
        fence(`panic: send on closed channel`, 'text'),
        "Only the owner that knows all sends have finished may close. During shutdown, stop accepting new work first (fail readiness, reject in handlers), wait for producers, then close.",
      ),
    },
    {
      title: 'Non-idempotent consumers with at-least-once delivery',
      explanation: "If a worker sends the email, then crashes before acknowledging, the broker redelivers and the email goes out twice. Record processed message IDs (or make the effect itself idempotent) so a redelivery is harmless.",
    },
  ],
  bestPractices: [
    "Bound every queue and decide explicitly whether a full queue blocks (with a deadline), rejects or drops oldest.",
    "Use Little's law to size queues from the latency you can tolerate, and leave utilization headroom.",
    "Make consumers idempotent and cap retries, with a monitored dead-letter queue.",
    "Monitor consumer lag and the age of the oldest message; autoscale on backlog within downstream limits.",
    "In Go, express queues as buffered channels, shedding as `select` with `default`, and bounded waits with `ctx.Done()`.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'A non-blocking offer into a buffered channel. What is printed?',
      code: `package main

import "fmt"

func main() {
	ch := make(chan int, 2)
	sent, dropped := 0, 0
	offer := func(v int) {
		select {
		case ch <- v:
			sent++
		default:
			dropped++
		}
	}

	for i := range 5 {
		offer(i)
	}
	<-ch // a worker takes one job
	offer(99)
	fmt.Println(sent, dropped, len(ch), cap(ch))
	fmt.Println(<-ch, <-ch)
}`,
      answer: `3 3 2 2
1 99`,
      explanation: "The buffer holds 2: values 0 and 1 are sent, 2, 3 and 4 are dropped by `default`. A worker takes 0, which frees a slot for 99. So 3 sent, 3 dropped, 2 queued in a channel of capacity 2, and the remaining contents in FIFO order are 1 then 99.",
    },
    {
      kind: 'mcq',
      prompt: 'Workers process 400 jobs/s. The queue currently holds 12,000 jobs. Roughly how long will a job enqueued now wait before processing starts?',
      options: ['About 3 s', 'About 30 s', 'About 300 s', 'It depends only on the number of workers'],
      answer: 1,
      explanation: "Little's law: W ≈ L / throughput = 12,000 / 400 = 30 s (assuming FIFO and that arrivals don't outpace processing in the meantime).",
    },
    {
      kind: 'mcq',
      prompt: 'Image uploads arrive at 1,200/s; resize workers sustain 1,000/s. The team proposes a bigger queue. What does that achieve?',
      options: [
        'It fixes the overload',
        'It delays the point of failure: the backlog still grows by 200/s, and every job waits longer',
        'It reduces latency',
        'It makes processing exactly-once',
      ],
      answer: 1,
      explanation: "A queue absorbs bursts whose **average** fits capacity. With sustained arrivals above capacity, any finite queue eventually fills; it only buys time. Add capacity, shed load, or reduce work per job.",
    },
    {
      kind: 'findbug',
      prompt: 'This handler is supposed to shed load when the job queue is full. Which line defeats that?',
      code: `func (s *Server) enqueue(w http.ResponseWriter, r *http.Request) {
	job, err := decodeJob(r)
	if err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	s.jobs <- job
	select {
	case s.jobs <- job:
		w.WriteHeader(http.StatusAccepted)
	default:
		http.Error(w, "queue full", http.StatusServiceUnavailable)
	}
}`,
      bugLines: [7],
      explanation: "Line 7 is a leftover blocking send: when the queue is full the handler blocks there and never reaches the non-blocking `select`. When it does get through, the job is enqueued **twice**. Delete it.",
    },
  ],
  exercises: [
    {
      id: 'b5-queue-bounded',
      title: 'A bounded queue with Offer and Put',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement the two submission modes of `BoundedQueue`:",
        "- `Offer(job) bool` must **never block**. Enqueue and return `true` if there is room; otherwise count a drop (`q.dropped.Add(1)`) and return `false`.\n- `Put(ctx, job) error` waits until there is room (return `nil`) or until `ctx` is done (return `ctx.Err()`).",
        "The tests fill the queue with no consumer, check drops and FIFO order, check that `Put` times out, and check that `Put` succeeds once a worker frees a slot.",
      ),
      starter: `package main

import (
	"context"
	"fmt"
	"sync/atomic"
)

// BoundedQueue is a fixed-size job buffer between producers and workers.
type BoundedQueue struct {
	ch      chan int
	dropped atomic.Int64
}

func NewBoundedQueue(size int) *BoundedQueue {
	return &BoundedQueue{ch: make(chan int, size)}
}

// Jobs is what workers range over.
func (q *BoundedQueue) Jobs() <-chan int { return q.ch }

// Dropped reports how many jobs Offer has rejected.
func (q *BoundedQueue) Dropped() int64 { return q.dropped.Load() }

// Offer enqueues job if there is room and returns true. It must never block:
// when the buffer is full it counts a drop and returns false.
func (q *BoundedQueue) Offer(job int) bool {
	// TODO: non-blocking send with select + default; count drops.
	return false
}

// Put waits until there is room for job or ctx is done, returning ctx.Err() then.
func (q *BoundedQueue) Put(ctx context.Context, job int) error {
	// TODO: block on the send or on ctx.Done().
	return nil
}

func main() {
	q := NewBoundedQueue(1)
	fmt.Println(q.Offer(1), q.Offer(2), q.Dropped())
}`,
      solution: `package main

import (
	"context"
	"fmt"
	"sync/atomic"
)

// BoundedQueue is a fixed-size job buffer between producers and workers.
type BoundedQueue struct {
	ch      chan int
	dropped atomic.Int64
}

func NewBoundedQueue(size int) *BoundedQueue {
	return &BoundedQueue{ch: make(chan int, size)}
}

// Jobs is what workers range over.
func (q *BoundedQueue) Jobs() <-chan int { return q.ch }

// Dropped reports how many jobs Offer has rejected.
func (q *BoundedQueue) Dropped() int64 { return q.dropped.Load() }

// Offer enqueues job if there is room and returns true. It must never block:
// when the buffer is full it counts a drop and returns false.
func (q *BoundedQueue) Offer(job int) bool {
	select {
	case q.ch <- job:
		return true
	default:
		q.dropped.Add(1)
		return false
	}
}

// Put waits until there is room for job or ctx is done, returning ctx.Err() then.
func (q *BoundedQueue) Put(ctx context.Context, job int) error {
	select {
	case q.ch <- job:
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}

func main() {
	q := NewBoundedQueue(1)
	fmt.Println(q.Offer(1), q.Offer(2), q.Dropped())
}`,
      hints: [
        "Both are a `select` on `case q.ch <- job:`.",
        "`Offer` adds a `default:` case, which runs only when no other case is ready.",
        "`Put` adds `case <-ctx.Done(): return ctx.Err()` instead.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"context"
	"errors"
	"testing"
	"time"
)

func TestOfferShedsWhenFull(t *testing.T) {
	q := NewBoundedQueue(2)
	got := []bool{q.Offer(1), q.Offer(2), q.Offer(3), q.Offer(4)}
	want := []bool{true, true, false, false}
	for i := range want {
		if got[i] != want[i] {
			t.Fatalf("Offer results = %v, want %v", got, want)
		}
	}
	if q.Dropped() != 2 {
		t.Fatalf("Dropped = %d, want 2", q.Dropped())
	}
	if a, b := <-q.Jobs(), <-q.Jobs(); a != 1 || b != 2 {
		t.Fatalf("queued jobs = %d, %d; want 1, 2 in FIFO order", a, b)
	}
}

func TestPutTimesOutWhenFull(t *testing.T) {
	q := NewBoundedQueue(1)
	if err := q.Put(context.Background(), 1); err != nil {
		t.Fatalf("Put into empty queue: %v", err)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Millisecond)
	defer cancel()
	if err := q.Put(ctx, 2); !errors.Is(err, context.DeadlineExceeded) {
		t.Fatalf("Put into full queue = %v, want context.DeadlineExceeded", err)
	}
}

func TestPutWaitsForRoom(t *testing.T) {
	q := NewBoundedQueue(1)
	if !q.Offer(1) {
		t.Fatal("Offer into an empty queue must succeed")
	}
	go func() {
		time.Sleep(10 * time.Millisecond)
		<-q.Jobs() // a worker frees a slot
	}()
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	if err := q.Put(ctx, 2); err != nil {
		t.Fatalf("Put should succeed once a worker takes a job, got %v", err)
	}
	select {
	case j := <-q.Jobs():
		if j != 2 {
			t.Fatalf("queued job = %d, want 2", j)
		}
	case <-time.After(time.Second):
		t.Fatal("job 2 was never queued")
	}
}` },
      expectedOutputDescription: 'Offer sheds when full and counts drops; Put times out on a stuck queue and succeeds when a slot frees up.',
    },
  ],
  realWorld: md(
    "- **AWS** describes how queue backlogs after outages can become \"insurmountable\" and the techniques used in its services: measuring age of work, separating fresh from backlogged traffic, and preferring fresh work ([Avoiding insurmountable queue backlogs](https://aws.amazon.com/builders-library/avoiding-insurmountable-queue-backlogs/)); a companion article covers rejecting excess work early ([Using load shedding to avoid overload](https://aws.amazon.com/builders-library/using-load-shedding-to-avoid-overload/)).\n- **RabbitMQ** builds backpressure into the broker: flow control throttles fast publishers, max-length policies choose between dropping the head or rejecting publishes, and prefetch bounds unacknowledged messages per consumer ([flow control](https://www.rabbitmq.com/docs/flow-control), [queue length limit](https://www.rabbitmq.com/docs/maxlength), [consumer prefetch](https://www.rabbitmq.com/docs/consumer-prefetch)).\n- **Kafka** stores events in partitioned, retained logs; events with the same key land in the same partition and are read in order ([Introduction](https://kafka.apache.org/intro)).\n- **Google**'s SRE book treats overload and cascading failures in depth, including queue management and load shedding ([Handling Overload](https://sre.google/sre-book/handling-overload/), [Addressing Cascading Failures](https://sre.google/sre-book/addressing-cascading-failures/)).",
  ),
  goConnection: {
    lessons: ['l4-buffered-channels', 'l4-select-basics', 'l4-select-timeouts', 'l4-worker-pool', 'l4-closing-channels', 'l4-waitgroup-go', 'l3-context-basics', 'l5-background-jobs', 'l5-message-queues', 'l7-reliability-overload'],
    note: md(
      "Go has the vocabulary built in. A **buffered channel** is a bounded FIFO queue; a full buffer **blocks** the sender (backpressure); `select` with `default` is a **non-blocking offer** (load shedding); `select` with `<-ctx.Done()` is a **bounded wait**. A **worker pool** is N goroutines ranging over a jobs channel, stopped by closing it after the last send, and waited for with a `sync.WaitGroup`. External brokers replace the channel when jobs must survive restarts; the consumer loop keeps the same shape.",
    ),
  },
  summary: [
    'Queues decouple producers from consumers and absorb bursts, but cannot fix sustained arrival rates above capacity.',
    'Little\'s law (L = λW) turns backlog into waiting time; high utilization means long queues.',
    'On overload, block with a deadline, reject early, or drop oldest; never grow without bound.',
    'Brokers deliver at least once: consumers must be idempotent, retries capped, poison messages dead-lettered.',
    'In Go: buffered channels, select/default and context deadlines express all of this directly.',
  ],
  furtherReading: [
    { title: 'Avoiding insurmountable queue backlogs (AWS Builders\' Library)', url: 'https://aws.amazon.com/builders-library/avoiding-insurmountable-queue-backlogs/', kind: 'blog' },
    { title: 'Google SRE book: Handling Overload', url: 'https://sre.google/sre-book/handling-overload/', kind: 'book' },
    { title: 'Kafka: Introduction', url: 'https://kafka.apache.org/intro', kind: 'official' },
    { title: 'RabbitMQ: Flow control', url: 'https://www.rabbitmq.com/docs/flow-control', kind: 'official' },
    { title: 'System Design Primer: Back pressure', url: 'https://github.com/donnemartin/system-design-primer#back-pressure', kind: 'repo' },
  ],
	thinking: {
		model: 'A queue is a waiting room. It smooths bursts, but if people arrive faster than they are served for long, the room overflows no matter how big it is, and the wait grows with its length. Backpressure means telling people at the door to come back later instead of letting the room grow forever.',
		questions: [
			'Over a long window, is the arrival rate below the processing rate? If not, no queue size helps.',
			'How long may an item wait before it is useless, and what does the queue length imply about that wait (Little\'s law)?',
			'When the queue is full, what happens: the producer blocks, the request is rejected, or old work is dropped?',
			'Can a message be delivered twice, and is the consumer idempotent?',
			'Where do messages that always fail end up?',
		],
		approach: [
			'Measure arrival and service rates; add consumers or reduce work if arrivals exceed capacity on average.',
			'Bound every queue, including buffered channels and goroutine counts.',
			'Pick the overload policy per workload: block with a deadline for internal producers, reject fast for user requests, drop oldest for live data.',
			'Make consumers idempotent, cap retries with backoff and send poison messages to a dead-letter queue.',
			'Alert on queue age (oldest item), not only queue length.',
		],
		rulesOfThumb: [
			'Waiting time is roughly queue length divided by throughput; 10,000 items at 100 per second is a 100-second wait.',
			'An unbounded queue turns an overload into an out-of-memory crash, later and harder to debug.',
			'Rejecting early is kinder than accepting work you will finish after the client gave up.',
			'In Go, `select` with a `default` is a non-blocking submit; `select` with `ctx.Done()` is a bounded wait.',
		],
		misconceptions: [
			{ myth: 'Adding a queue increases capacity.', reality: 'It absorbs bursts and decouples timing; sustained overload just becomes a longer wait and eventually a full queue.' },
		],
		models: ['everything-is-a-queue', 'find-the-bottleneck', 'assume-it-happens-twice'],
	},
}
