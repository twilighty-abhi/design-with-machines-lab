import type { Scene, SceneEntity, SceneLink, SceneFlow, Story } from '../../types/story.ts'

// --- scene helpers (local to this story) -----------------------------------
type E = Partial<SceneEntity>
const users = (x: E = {}): SceneEntity => ({ kind: 'users', x: -12, y: 0, count: 6, label: 'photo uploads', sub: '8 per second', ...x })
const server = (x: E = {}): SceneEntity => ({ kind: 'server', x: -5, y: -1, label: 'photos API', sub: 'POST /photos', go: 'http.Server', load: 0.2, ...x })
const jobs = (count: number, x: E = {}): SceneEntity => ({ kind: 'channel', x: -1, y: 0, label: 'jobs', go: 'chan Job', count, capacity: 16, ...x })
const WX = [6, 9, 6, 6]
const WY = [-9, -3, 4, 9]
const worker = (i: number, x: E = {}): SceneEntity => ({
  kind: 'goroutine', x: WX[i], y: WY[i], label: `worker ${i + 1}`, go: 'for job := range jobs', load: 0.6, ...x,
})
const store = (x: E = {}): SceneEntity => ({ kind: 'storage', x: 13, y: 0, label: 'thumbnails', sub: 'object storage', ...x })
const workers = (x: E = {}) => ({ w0: worker(0, x), w1: worker(1, x), w2: worker(2, x), w3: worker(3, x) })

const poolLinks = (extra: Record<string, Partial<SceneLink>> = {}): Record<string, SceneLink> => ({
  us: { from: 'users', to: 'server', ...extra.us },
  sc: { from: 'server', to: 'jobs', ...extra.sc },
  c0: { from: 'jobs', to: 'w0' },
  c1: { from: 'jobs', to: 'w1' },
  c2: { from: 'jobs', to: 'w2' },
  c3: { from: 'jobs', to: 'w3' },
  o0: { from: 'w0', to: 'store' },
  o1: { from: 'w1', to: 'store' },
  o2: { from: 'w2', to: 'store' },
  o3: { from: 'w3', to: 'store' },
})
const uploads = (rate: number, extra: Partial<SceneFlow> = {}): SceneFlow => ({ route: ['us'], rate, back: true, ...extra })
const drain = (rate: number, extra: Partial<SceneFlow> = {}): SceneFlow => ({ route: ['sc', ['c0', 'c1', 'c2', 'c3']], pick: 'rr', rate, kind: 'msg', ...extra })
const output = (rate: number): SceneFlow => ({ route: [['o0', 'o1', 'o2', 'o3']], pick: 'rr', rate, kind: 'write' })
const poolScene = (o: { count: number; u?: E; s?: E; j?: E; w?: E; up?: number; dr?: number; extraFlows?: SceneFlow[]; links?: Record<string, Partial<SceneLink>> }): Scene => ({
  entities: { users: users(o.u), server: server(o.s), jobs: jobs(o.count, o.j), ...workers(o.w), store: store() },
  links: poolLinks(o.links),
  flows: [...(o.up === 0 ? [] : [uploads(o.up ?? 2)]), o.up === 0 ? { route: [['c0', 'c1', 'c2', 'c3']], pick: 'rr', rate: o.dr ?? 2, kind: 'msg' } : drain(o.dr ?? 2), output(o.dr ?? 2), ...(o.extraFlows ?? [])],
})

export const story: Story = {
  id: 'go-channels-backpressure',
  part: 'go-service',
  title: 'Channels as Queues',
  summary: 'Buffered channels, worker pools and what to do when work arrives faster than you can finish it.',
  minutes: 11,
  level: 'intermediate',
  metrics: [
    { id: 'queued', label: 'Jobs in channel', unit: 'count' },
    { id: 'running', label: 'Resizes running', unit: 'count' },
    { id: 'done', label: 'Thumbnails', unit: 'rps', good: 'high' },
    { id: 'p95', label: 'Upload p95', unit: 'ms', good: 'low' },
    { id: 'rejected', label: 'Rejected', unit: 'pct', good: 'low' },
  ],
  legend: [
    { kind: 'req', label: 'upload' },
    { kind: 'res', label: 'reply' },
    { kind: 'msg', label: 'resize job' },
    { kind: 'write', label: 'thumbnail' },
    { kind: 'heavy', label: 'resize (300 ms CPU)' },
    { kind: 'slow', label: 'blocked send' },
    { kind: 'fail', label: '503 / lost job' },
    { kind: 'poison', label: 'corrupt photo' },
  ],
  goals: [
    { text: 'Why `go doWork()` per job is unbounded', step: 1 },
    { text: 'Unbuffered hand-off and a worker pool', step: 2 },
    { text: 'What a buffer buys you, and what it hides', step: 3 },
    { text: 'Blocking sends as backpressure', step: 4 },
    { text: 'Shedding load with select and default', step: 5 },
    { text: 'Sizing the buffer from the wait you accept', step: 7 },
    { text: 'Keeping one bad job from killing the pool', step: 8 },
    { text: 'Closing and draining a channel safely', step: 9 },
  ],
  steps: [
    {
      short: 'Inline',
      chapter: 'setup',
      title: 'Work that can wait',
      body: [
        'Our photos API stores an upload and makes a thumbnail. Resizing takes about 300 ms of CPU, and right now the handler does it before replying, so every user watches a spinner for a third of a second.',
        'Nobody needs the thumbnail *before* we reply. We can answer `202 Accepted` as soon as the original is stored and resize in the background.',
      ],
      metrics: { queued: 0, running: 3, done: 8, p95: 340, rejected: 0 },
      scene: {
        entities: { users: users(), server: server({ load: 0.6, tags: [{ text: 'resizes inline', icon: 'hourglass' }] }), store: store() },
        links: { us: { from: 'users', to: 'server' }, ss: { from: 'server', to: 'store' } },
        flows: [{ route: ['us'], rate: 2, kind: 'heavy', back: true, speed: 0.5 }, { route: ['ss'], rate: 2, kind: 'write' }],
      },
    },
    {
      short: 'go per job',
      chapter: 'problem',
      title: 'A goroutine per job',
      predict: {
        question: 'Uploads jump from 8 to 40 a second and every upload starts its own resize goroutine on a 4-CPU box. What runs out first?',
        hint: 'Each resize holds a decoded image of about 50 MB until it finishes.',
      },
      body: [
        'The quick fix is `go resize(job)` in the handler. Replies drop to 20 ms. Then a school uploads its yearbook: 40 photos a second for a minute.',
        'Every upload starts another resize. Hundreds run at once on four CPUs, so each one crawls, and each holds a decoded image of around 50 MB. Memory climbs past the container limit and the process dies, taking every half-finished job with it.',
      ],
      callout: { kind: 'warn', text: 'A bare `go` statement in a request path is an unbounded queue in disguise. The queue is your memory.' },
      changes: ['+ go resize(job) per upload', '~ Burst: 8/s → 40/s', '~ 400 resizes at once'],
      metrics: { queued: 0, running: 400, done: 13, p95: 20, rejected: 0 },
      scene: {
        entities: {
          users: users({ sub: '40 per second', count: 10 }),
          server: server({ load: 1, state: 'hot', tags: [{ text: 'memory 19 GB', tone: 'red', icon: 'alert' }] }),
          ...workers({ state: 'hot', load: 1, label: 'resize goroutines', go: 'go resize(job)', sub: '×100' }),
          store: store(),
        },
        links: {
          us: { from: 'users', to: 'server' },
          g0: { from: 'server', to: 'w0', style: 'dashed' },
          g1: { from: 'server', to: 'w1', style: 'dashed' },
          g2: { from: 'server', to: 'w2', style: 'dashed' },
          g3: { from: 'server', to: 'w3', style: 'dashed' },
          o0: { from: 'w0', to: 'store' },
          o1: { from: 'w1', to: 'store' },
          o2: { from: 'w2', to: 'store' },
          o3: { from: 'w3', to: 'store' },
        },
        flows: [
          uploads(5),
          { route: [['g0', 'g1', 'g2', 'g3']], pick: 'rr', rate: 5, kind: 'heavy' },
          { route: [['o0', 'o1', 'o2', 'o3']], pick: 'rr', rate: 0.6, kind: 'write', speed: 0.4 },
        ],
      },
    },
    {
      short: 'Worker pool',
      chapter: 'technique',
      title: 'A pool of workers on a hand-off',
      body: [
        'Start four worker goroutines once, at startup. Each loops over a shared channel with `for job := range jobs`. The handler sends each job into the channel. Now at most four resizes ever run, one per CPU, and memory is bounded to four images.',
        'An **unbuffered** channel is a hand-off: a send completes only when a worker is ready to receive. If all four are busy, the handler waits until one frees up, which at 8 uploads a second happens now and then.',
      ],
      callout: { kind: 'insight', text: 'For CPU-bound work, about one worker per P (`runtime.GOMAXPROCS(0)`) is a good start. For I/O-bound work, size the pool from the downstream\'s limit instead.' },
      changes: ['− go per job', '+ 4 workers, started once', '+ jobs channel (unbuffered)', '~ Running resizes 400 → 4'],
      metrics: { queued: 0, running: 4, done: 8, p95: 280, rejected: 0 },
      scene: poolScene({ count: 0, j: { capacity: 0, sub: 'unbuffered' }, up: 2, dr: 2 }),
      go: {
        code: `jobs := make(chan Job) // unbuffered: a hand-off
var wg sync.WaitGroup
for range runtime.GOMAXPROCS(0) {
	wg.Go(func() {
		for job := range jobs {
			resize(job)
		}
	})
}

// In the handler: jobs <- job

// At shutdown the owner closes the channel and waits:
close(jobs)
wg.Wait()`,
        caption: 'Workers `range` over the channel until it is closed and empty. Closing is the producer\'s job: it is how the workers learn there is no more work.',
        lesson: 'l4-worker-pool',
      },
    },
    {
      short: 'Buffer',
      chapter: 'technique',
      title: 'Buffered: room for a burst',
      body: [
        '`make(chan Job, 16)` gives the channel 16 slots. A send succeeds at once while there is a free slot, so a short burst of uploads no longer waits for a worker. The workers catch up when the burst passes.',
        'Four workers finish about 13 jobs a second. At 8 uploads a second the buffer mostly holds a few jobs and replies are back to 25 ms.',
      ],
      callout: { kind: 'tip', text: 'A buffer smooths bursts. It does not add capacity: over a long enough time, work must arrive no faster than workers finish it.' },
      changes: ['~ jobs: unbuffered → 16 slots', '~ Upload p95 280 ms → 25 ms'],
      metrics: { queued: 3, running: 4, done: 8, p95: 25, rejected: 0 },
      scene: poolScene({ count: 3, j: { sub: 'cap 16' }, up: 2, dr: 2 }),
    },
    {
      short: 'Backpressure',
      chapter: 'problem',
      title: 'When the burst does not stop',
      predict: {
        question: 'The buffer has 16 slots, workers finish 13 jobs a second and 40 arrive each second. How soon is it full, and what does the next `jobs <- job` do?',
      },
      body: [
        'The yearbook arrives again: 40 uploads a second against 13 finished. The buffer fills in well under a second. After that every send blocks, so every upload handler waits on `jobs <- job`.',
        'That is **backpressure**: a full channel pushes slowness back to whoever is sending. Between two pipeline stages, that is exactly right. But our senders are HTTP handlers with users behind them, and blocked handlers pile up as goroutines while replies take seconds.',
      ],
      callout: { kind: 'warn', text: 'A blocking send just moves the queue: from the channel into goroutines waiting to send.' },
      changes: ['~ Arrivals 8/s → 40/s', '~ Channel full: 16 / 16', '~ Upload p95 25 ms → 4 s'],
      metrics: { queued: 16, running: 4, done: 13, p95: 4000, rejected: 0 },
      scene: poolScene({
        count: 16,
        u: { sub: '40 per second', count: 10 },
        s: { load: 0.9, state: 'slow', tags: [{ text: 'handlers blocked', tone: 'amber', icon: 'hourglass' }] },
        j: { sub: 'cap 16', state: 'hot', tags: [{ text: 'full', tone: 'red' }] },
        w: { load: 1 },
        up: 1,
        dr: 3,
        extraFlows: [{ route: ['us', 'sc'], rate: 3, kind: 'slow', speed: 0.4 }],
      }),
    },
    {
      short: 'Shed',
      chapter: 'solution',
      title: 'Say no quickly',
      body: [
        'A `select` with a `default` case makes the send non-blocking. If the channel has room, the job goes in. If it is full, `default` runs at once and we reply `503` with a `Retry-After` header.',
        'About two thirds of the burst is turned away, but it is turned away in milliseconds. Accepted uploads stay fast, the workers stay at full speed, and the client knows to try again later instead of hanging.',
      ],
      callout: { kind: 'insight', text: 'A fast "no" is kinder than a slow "maybe". It keeps the system healthy for the work it can actually do.' },
      changes: ['+ select with default', '+ 503 when full', '~ Upload p95 4 s → 25 ms'],
      metrics: { queued: 16, running: 4, done: 13, p95: 25, rejected: 67 },
      scene: poolScene({
        count: 16,
        u: { sub: '40 per second', count: 10 },
        s: { tags: [{ text: 'full → 503', tone: 'amber', icon: 'ban' }] },
        j: { sub: 'cap 16', tags: [{ text: 'full', tone: 'amber' }] },
        w: { load: 1 },
        up: 1.5,
        dr: 3,
        extraFlows: [{ route: ['us'], rate: 3, kind: 'fail' }],
      }),
      go: {
        code: `func (s *Server) upload(w http.ResponseWriter, r *http.Request) {
	job, err := decodeJob(r)
	if err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	select {
	case s.jobs <- job:
		w.WriteHeader(http.StatusAccepted)
	default: // channel full: shed instead of waiting
		w.Header().Set("Retry-After", "5")
		http.Error(w, "busy, try later", http.StatusServiceUnavailable)
	}
}`,
        caption: '`select` picks a ready case; `default` is always ready, so it runs only when the send would block. That one case turns a blocking queue into load shedding.',
        lesson: 'l4-select-basics',
      },
    },
    {
      short: 'Bounded wait',
      chapter: 'technique',
      title: 'Wait a little, then give up',
      body: [
        'Rejecting the instant the buffer is full can be too strict: a worker may free a slot 10 ms later. A middle ground is a short bounded wait. `select` on the send, a timer and the request context, whichever happens first.',
        'Now a job waits up to 200 ms for room, and gives up early if the client disconnects. Brief spikes get absorbed; sustained overload still gets a quick `503`.',
      ],
      changes: ['+ Up to 200 ms wait for a slot', '+ Gives up if the client leaves', '~ Rejected 67% → 65%'],
      metrics: { queued: 16, running: 4, done: 13, p95: 210, rejected: 65 },
      scene: poolScene({
        count: 16,
        u: { sub: '40 per second', count: 10 },
        s: { tags: [{ text: 'wait ≤ 200 ms', tone: 'amber', icon: 'timer' }] },
        j: { sub: 'cap 16', tags: [{ text: 'full', tone: 'amber' }] },
        w: { load: 1 },
        up: 1.5,
        dr: 3,
        extraFlows: [{ route: ['us'], rate: 2.8, kind: 'fail' }, { route: ['us', 'sc'], rate: 0.8, kind: 'slow', speed: 0.6 }],
      }),
      go: {
        code: `func enqueue(ctx context.Context, jobs chan<- Job, job Job) error {
	t := time.NewTimer(200 * time.Millisecond)
	defer t.Stop()
	select {
	case jobs <- job:
		return nil
	case <-t.C:
		return ErrBusy
	case <-ctx.Done():
		return ctx.Err()
	}
}`,
        caption: 'The send-only type `chan<- Job` documents that this function only produces. Passing `r.Context()` means a departed client stops waiting too.',
        lesson: 'l4-select-timeouts',
      },
    },
    {
      short: 'Sizing',
      chapter: 'insight',
      title: 'How big should the buffer be?',
      predict: {
        question: 'Workers drain 13 jobs a second. If the buffer held 10,000 jobs and was full, how long would a new job wait before a worker even starts it?',
        hint: 'Wait ≈ queue length ÷ drain rate.',
      },
      body: [
        'A full buffer is a waiting line, and the wait is its length divided by how fast it drains: 16 jobs ÷ 13 per second ≈ **1.2 s** before a new job even starts. A 10,000-slot buffer would mean a 12-minute wait, plus 10,000 jobs held in memory.',
        'So pick the size from the wait you are willing to accept, not from "big enough to never fill". A huge buffer does not prevent overload; it hides it until the backlog is too old to be useful.',
        'The queue needs its own dashboard: depth, rejections per second, job duration, and the **age of the oldest job**. Age is the number users feel, and it is the one to alert on.',
      ],
      callout: { kind: 'tip', text: 'Export `len(jobs)` as a gauge. It is only a snapshot, which is fine for a metric, but never use it to decide whether a send will block: use `select` for that.' },
      changes: ['~ Wait = queue length ÷ drain rate', '~ 16 slots ≈ 1.2 s wait'],
      metrics: { queued: 16, running: 4, done: 13, p95: 210, rejected: 65 },
      scene: poolScene({
        count: 16,
        u: { sub: '40 per second', count: 10 },
        j: { sub: 'cap 16', tags: [{ text: 'wait ≈ 1.2 s', icon: 'clock' }] },
        w: { load: 1, tags: [{ text: '13 / s total', icon: 'gauge' }] },
        up: 1.5,
        dr: 3,
      }),
    },
    {
      short: 'Bad job',
      chapter: 'case',
      title: 'Case: one corrupt photo',
      predict: {
        question: 'A corrupt photo makes resize panic inside worker 2. What happens to the other workers and to the HTTP server?',
        hint: 'net/http recovers panics only on the goroutines it started.',
      },
      body: [
        'Someone uploads a truncated JPEG and the decoder panics inside worker 2. Nothing recovers a panic in a goroutine *we* started, so the whole process exits: all four workers, every buffered job and every in-flight HTTP request.',
        'Wrap each job, not the whole loop, in a function with a deferred `recover`. The worker logs the job ID, counts the failure and moves on to the next job. Give each job its own timeout too, so a photo that makes the decoder spin forever cannot hold a worker hostage.',
        'Jobs that fail every time are **poison**. Retrying them forever just burns a worker. Mark them failed after a few attempts and keep them somewhere you can inspect.',
      ],
      callout: { kind: 'warn', text: 'Recover is a last line of defence, not error handling. Fix the bug the panic points at; the recover only stops one bad input from taking everyone down.' },
      changes: ['+ Corrupt upload', '+ recover per job', '+ 5 s timeout per job', '~ Worker 2 survives, job marked failed'],
      metrics: { queued: 6, running: 4, done: 8, p95: 25, rejected: 0 },
      scene: {
        entities: {
          users: users(),
          server: server(),
          jobs: jobs(6, { sub: 'cap 16' }),
          ...workers(),
          w1: worker(1, { state: 'slow', tags: [{ text: 'panic recovered', tone: 'amber', icon: 'shield' }] }),
          store: store(),
        },
        links: poolLinks(),
        flows: [uploads(2), drain(2), output(1.6), { route: ['sc', 'c1'], rate: 0.4, kind: 'poison' }],
      },
      go: {
        code: `func process(ctx context.Context, job Job) {
	defer func() {
		if p := recover(); p != nil {
			slog.Error("resize panicked", "job", job.ID, "panic", p)
			failedJobs.Add(1)
		}
	}()
	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	if err := resize(ctx, job); err != nil {
		slog.Warn("resize failed", "job", job.ID, "err", err)
		failedJobs.Add(1)
	}
}`,
        caption: 'The worker loop calls `process(ctx, job)` for each job. Because `recover` runs in a deferred call per job, a panic ends only that job, and the loop continues.',
        lesson: 'l4-worker-pool-errors',
      },
    },
    {
      short: 'Close',
      chapter: 'technique',
      title: 'Closing the queue cleanly',
      body: [
        'At shutdown the HTTP server stops taking uploads, then the code that owns the channel calls `close(jobs)`. Workers finish the jobs still in the buffer, their `range` loops end, and `wg.Wait()` returns.',
        'Only the sender closes. Sending on a closed channel panics, while receiving from one returns the zero value and `ok == false`. One owner per channel keeps those rules easy to follow.',
        'Draining must fit the shutdown budget your platform gives you. Wait for `wg.Wait()` with a deadline; if it runs out, cancel the workers\' context and let the next start pick up what was left.',
      ],
      callout: { kind: 'warn', text: 'If several goroutines send, none of them can safely close. Close after all senders are done, for example after the HTTP server has shut down.' },
      changes: ['~ Server stops accepting', '+ close(jobs)', '~ Workers drain 5 left, then exit'],
      metrics: { queued: 5, running: 4, done: 13, p95: 0, rejected: 0 },
      scene: poolScene({
        count: 5,
        u: { count: 4, sub: 'sent elsewhere' },
        s: { state: 'off', load: 0, tags: [{ text: 'closed', tone: 'gray', icon: 'lock' }] },
        j: { sub: 'closed', state: 'slow', tags: [{ text: 'draining', tone: 'amber', icon: 'hourglass' }] },
        links: { us: { style: 'off' }, sc: { style: 'off' } },
        up: 0,
        dr: 2,
      }),
    },
    {
      short: 'Durability',
      chapter: 'tradeoff',
      title: 'A channel lives in memory',
      body: [
        'A channel is a queue inside one process. If the process crashes or is killed before draining, the jobs in the buffer are simply gone, and their uploads never get thumbnails.',
        'For thumbnails, a periodic sweep for photos with no thumbnail is enough. For work that must not be lost, such as charging a card or sending a receipt, record the job durably first (a table row, an outbox, a message broker) and let the channel be only the local hand-off to workers.',
      ],
      changes: ['− Process crashed', '− 16 buffered jobs lost', '+ Durable job table as the source of truth'],
      metrics: { queued: 0, running: 0, done: 0, p95: 0, rejected: 100 },
      scene: {
        entities: {
          users: users(),
          server: server({ state: 'down', load: 0, tags: [{ text: 'crashed', tone: 'red', icon: 'alert' }] }),
          jobs: jobs(0, { state: 'ghost', sub: '16 jobs lost' }),
          ...workers({ state: 'down', load: 0 }),
          store: store(),
          durable: { kind: 'queue', x: -6, y: 9, label: 'jobs table', sub: 'survives restarts', count: 16, state: 'new', tags: [{ text: 'durable', tone: 'green', icon: 'database' }] },
        },
        links: { ...poolLinks({ sc: { style: 'cut' } }), sd: { from: 'server', to: 'durable', style: 'dashed' } },
        flows: [{ route: ['us'], rate: 1.5, kind: 'fail' }, { route: ['sc'], rate: 1, kind: 'fail' }],
      },
    },
    {
      short: 'Recap',
      chapter: 'recap',
      title: 'Recap',
      body: [
        'A goroutine per job is an unbounded queue. A worker pool reading a channel bounds concurrency; a buffer absorbs bursts; a blocking send is backpressure; `select` with `default` or a timer turns overload into quick, honest rejections. Size the buffer from the wait you accept, recover and time out each job so one bad input cannot stop the pool, close from the single owner, and keep anything precious somewhere durable.',
        'The bounded wait used a timer and a context. Next we follow one deadline through a whole request: **Deadlines with context**.',
      ],
      metrics: { queued: 3, running: 4, done: 8, p95: 25, rejected: 0 },
      scene: poolScene({ count: 3, j: { sub: 'cap 16' }, up: 2, dr: 2 }),
    },
  ],
  lessons: ['l4-buffered-channels', 'l4-worker-pool', 'l4-select-basics', 'l4-closing-channels', 'l5-background-jobs', 'b5-scale-queues-backpressure'],
  goTakeaway:
    'In Go a bounded queue is one line, `make(chan Job, n)`, and a worker pool is a loop that starts N goroutines ranging over it. The decisions that matter are around it: what a sender does when the channel is full (block for backpressure, `select` with `default` to shed, or a timer and `ctx.Done()` for a bounded wait), who owns and closes the channel, how big the buffer is in terms of seconds of waiting, and whether losing the buffer in a crash is acceptable.',
  thinking: {
    model: 'A channel is a bounded queue between a producer and its consumers. Throughput is set by the consumers; the buffer only decides how much waiting you store and where. When arrivals beat throughput, you must choose: block the sender, reject, or wait a bounded time.',
    questions: [
      'How fast does work arrive, and how fast can the consumers finish it?',
      'When the channel is full, what should the sender do: wait, give up, or wait a little?',
      'Who is the sender? A pipeline stage can wait; an HTTP handler with a user behind it usually should not.',
      'Who owns the channel and closes it, and how do workers stop?',
      'What happens to queued and in-flight jobs if the process dies?',
    ],
    approach: [
      'Measure or estimate the arrival rate and the per-job time; compute workers × (1 ÷ job time) for throughput.',
      'Size the worker count from the bottleneck: CPUs for CPU work, the downstream limit for I/O work.',
      'Size the buffer from the longest wait you accept: buffer ≈ drain rate × acceptable wait.',
      'Choose the full-channel policy per sender and make rejections visible as a metric.',
      'Make each job safe: its own timeout, panic recovery, and a durable record if losing it matters.',
    ],
    rulesOfThumb: [
      'A bare `go` per job in a request path is an unbounded queue; use a fixed pool or a semaphore.',
      'Buffers absorb bursts, not sustained overload. If the buffer is always full, you need more consumers or less work.',
      'Alert on the age of the oldest job, not just queue depth.',
      'Only the sole sender closes a channel. With many senders, close after they have all stopped.',
    ],
    misconceptions: [
      { myth: 'A bigger buffer makes the system handle more load.', reality: 'It only stores more waiting. Throughput is still the workers\' rate, and a big backlog makes every job late.' },
      { myth: 'A buffered channel is a safe place to keep jobs.', reality: 'It lives in process memory. A crash or deploy loses whatever is in it.' },
    ],
    models: ['everything-is-a-queue', 'one-owner-per-resource', 'share-by-communicating'],
  },
  modelNote: 'A conceptual model: rates, resize times and memory sizes are illustrative, packets are slowed down, and one burst of uploads stands in for real, uneven traffic.',
}
