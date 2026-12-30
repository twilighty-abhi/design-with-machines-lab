import type { Scene, SceneEntity, SceneFlow, SceneLink, Story } from '../../types/story.ts'

// --- scene helpers (local to this story) -----------------------------------
const sellers = (count = 6): SceneEntity => ({ kind: 'users', x: -15, y: -1, count, label: 'Sellers', sub: 'uploading photos' })
const api = (load: number, extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'server', x: -9, y: -1, label: 'listings API', sub: 'Go', go: 'http.Server', load, ...extra,
})
const queue = (count: number, extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'queue', x: 0, y: -1, label: 'resize jobs', sub: 'durable queue', count, capacity: 12, ...extra,
})
const worker = (y: number, name: string, extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'worker', x: 10, y, label: name, sub: 'Go consumer', go: 'for job := range', load: 0.7, ...extra,
})
const storage = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'storage', x: 17, y: -1, label: 'photo storage', sub: '6 sizes per photo', ...extra,
})
const dlq = (count: number, extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'queue', x: 0, y: 13, label: 'dead letters', sub: 'DLQ', count, capacity: 6, ...extra,
})

const front = (): Record<string, SceneLink> => ({
  ua: { from: 'sellers', to: 'api' },
  aq: { from: 'api', to: 'q' },
})
const workerLinks = (ids: string[]): Record<string, SceneLink> =>
  Object.fromEntries(ids.flatMap((w) => [
    [`q${w}`, { from: 'q', to: w }],
    [`${w}s`, { from: w, to: 'storage' }],
  ]))

const accept = (rate = 2): SceneFlow[] => [
  { route: ['ua'], rate, back: true, speed: 1.5 },
  { route: ['aq'], rate, kind: 'msg' },
]
const drain = (ids: string[], rate: number): SceneFlow[] => [
  { route: [ids.map((w) => `q${w}`)], pick: 'rr', rate, kind: 'msg' },
  { route: [ids.map((w) => `${w}s`)], pick: 'rr', rate, kind: 'write' },
]

const three = (q: number, extra: Record<string, Partial<SceneEntity>> = {}): Scene => ({
  entities: {
    sellers: sellers(),
    api: api(0.2),
    q: queue(q),
    w1: worker(-8, 'worker 2', extra.w1),
    w2: worker(-1, 'worker 1', extra.w2),
    w3: worker(6, 'worker 3', extra.w3),
    storage: storage(),
  },
  links: { ...front(), ...workerLinks(['w1', 'w2', 'w3']) },
  flows: [...accept(2), ...drain(['w1', 'w2', 'w3'], 2.4)],
})

export const story: Story = {
  id: 'message-queues',
  part: 'communication',
  title: 'Message Queues',
  summary: 'Answer now, work later: queues absorb spikes, workers scale, and poison messages go to a dead-letter queue.',
  minutes: 12,
  level: 'intermediate',
  metrics: [
    { id: 'resp', label: 'Upload response', unit: 'ms', good: 'low' },
    { id: 'depth', label: 'Queue depth', unit: 'count', good: 'low' },
    { id: 'workers', label: 'Workers', unit: 'none' },
    { id: 'dlq', label: 'Dead letters', unit: 'count', good: 'low' },
  ],
  legend: [
    { kind: 'req', label: 'upload' },
    { kind: 'res', label: '202 Accepted' },
    { kind: 'msg', label: 'job message' },
    { kind: 'write', label: 'resized image' },
    { kind: 'heavy', label: 'resize in request' },
    'retry',
    { kind: 'poison', label: 'poison message' },
    { kind: 'ping', label: 'metrics scrape' },
    'fail',
  ],
  goals: [
    { text: 'Why slow work does not belong inside a request', step: 0 },
    { text: 'Producers, a queue and consumers that scale on their own', step: 3 },
    { text: 'Acks, visibility timeouts and at-least-once delivery', step: 5 },
    { text: 'Retries, poison messages and the dead-letter queue', step: 6 },
    { text: 'Ordering per key with partitions', step: 7 },
    { text: 'Why a queue buys time, not capacity', step: 8 },
    { text: 'Running a queue: oldest-message age, autoscaling and clean shutdowns', step: 9 },
  ],
  steps: [
    {
      short: 'Slow request',
      chapter: 'problem',
      title: 'Resizing photos while the seller waits',
      body: [
        'Sellers on our marketplace upload listing photos. The Go handler resizes each photo into six sizes before it replies, which takes about 8 seconds. The seller stares at a spinner, and on a weak connection the app times out and uploads again.',
        'Meanwhile each slow request holds a goroutine, memory and a connection. A burst of uploads makes the whole API slow, including pages that have nothing to do with photos.',
      ],
      callout: { kind: 'warn', text: 'Slow, heavy or flaky work inside a request (images, email, reports, third-party calls) makes the user wait for all of it.' },
      metrics: { resp: 8200, depth: '—', workers: '—', dlq: 0 },
      scene: {
        entities: {
          sellers: sellers(),
          api: api(0.95, { state: 'hot', tags: [{ text: 'resizing · 8 s', tone: 'red', icon: 'hourglass' }] }),
          storage: storage(),
        },
        links: { ua: { from: 'sellers', to: 'api' }, as: { from: 'api', to: 'storage' } },
        flows: [
          { route: ['ua'], rate: 1.2, kind: 'heavy', back: true, speed: 0.4 },
          { route: ['as'], rate: 1.2, kind: 'write' },
        ],
      },
    },
    {
      short: 'Add a queue',
      chapter: 'solution',
      title: 'Answer now, resize later',
      body: [
        'Now the handler only saves the original, puts a small message `{photoId: 981}` on a **queue** and replies `202 Accepted` with a status URL. That takes 60 ms.',
        'A separate **worker** takes messages off the queue and does the resizing. The API is the **producer**, the worker is the **consumer**, and the queue between them stores messages durably until someone handles them.',
      ],
      callout: { kind: 'tip', text: 'Common choices: RabbitMQ, Amazon SQS, Google Cloud Pub/Sub, NATS JetStream, or a log such as Kafka used as a queue.' },
      changes: ['+ Durable queue', '+ One worker', '~ Upload response 8.2 s → 60 ms'],
      metrics: { resp: 60, depth: 12, workers: 1, dlq: 0 },
      scene: {
        entities: { sellers: sellers(), api: api(0.2), q: queue(3, { state: 'new' }), w2: worker(-1, 'worker 1'), storage: storage() },
        links: { ...front(), ...workerLinks(['w2']) },
        flows: [...accept(1.4), ...drain(['w2'], 1.4)],
      },
    },
    {
      short: 'Spike',
      chapter: 'case',
      title: 'Sunday evening: a spike becomes a backlog',
      predict: {
        question: 'Uploads jump to ten times normal, and there is still one worker. What happens to the upload response time, and what grows instead?',
        hint: 'The API only enqueues; it no longer does the resizing.',
      },
      body: [
        'Sunday evening everyone lists the things they cleared out at the weekend. Uploads jump to ten times normal. Before, that would have melted the API. Now the API still answers in 60 ms; the extra work simply waits in the queue.',
        'The single worker keeps going at its own steady pace. Thumbnails appear minutes later instead of seconds, but nothing fails and nobody is turned away.',
      ],
      callout: { kind: 'insight', text: 'A queue turns a spike in arrivals into a backlog of work. Users trade a little freshness for a site that stays up.' },
      changes: ['~ Uploads ×10', '~ Queue depth 12 → 4,800', '~ Upload response stays 60 ms'],
      metrics: { resp: 60, depth: 4800, workers: 1, dlq: 0 },
      scene: {
        entities: {
          sellers: sellers(12),
          api: api(0.35),
          q: queue(12, { tags: [{ text: '4,800 waiting', tone: 'amber', icon: 'list' }] }),
          w2: worker(-1, 'worker 1', { load: 0.95, tags: [{ text: 'steady pace', icon: 'gauge' }] }),
          storage: storage(),
        },
        links: { ...front(), ...workerLinks(['w2']) },
        flows: [...accept(5), ...drain(['w2'], 1.4)],
      },
    },
    {
      short: 'More workers',
      chapter: 'technique',
      title: 'Add workers to drain the backlog',
      body: [
        'We start more workers. They all read from the same queue and the queue hands each message to exactly one of them: **competing consumers**. Three workers drain three times as fast.',
        'Producers and consumers now scale independently. Add API servers when there are more visitors, add workers when there is more processing. A common rule is to autoscale workers on queue depth or on the age of the oldest message.',
      ],
      changes: ['+ Workers 2 and 3', '~ Queue depth 4,800 → 900 and falling'],
      metrics: { resp: 60, depth: 900, workers: 3, dlq: 0 },
      scene: three(8, { w1: { state: 'new' }, w3: { state: 'new' } }),
      go: {
        code: `jobs := make(chan Job, 100)

var wg sync.WaitGroup
for range 3 {
	wg.Go(func() {
		for job := range jobs {
			if err := resize(ctx, job); err != nil {
				slog.Error("resize failed", "photo", job.PhotoID, "err", err)
			}
		}
	})
}`,
        caption: 'Inside one Go process the same shape is a channel and a pool of goroutines: each value sent on `jobs` is received by exactly one worker. A real queue adds what a channel cannot: it survives restarts and is shared across machines.',
        lesson: 'l4-worker-pool',
      },
    },
    {
      short: 'Crash',
      chapter: 'problem',
      title: 'A worker dies halfway through a job',
      body: [
        'Worker 2 takes photo 981, starts resizing and is killed by a deploy. If the queue deleted the message the moment it handed it out, photo 981 is gone. The listing shows a grey box forever and nobody knows why.',
      ],
      callout: { kind: 'warn', text: 'Handing out a job is not the same as finishing it.' },
      changes: ['− Worker 2 killed mid-job', '− Photo 981 lost'],
      metrics: { resp: 60, depth: 700, workers: '2 / 3', dlq: 0 },
      scene: {
        ...three(6, { w1: { state: 'down', load: 0, tags: [{ text: 'killed · photo 981', tone: 'red', icon: 'alert' }] } }),
        flows: [
          ...accept(2),
          ...drain(['w2', 'w3'], 1.8),
          { route: ['qw1'], rate: 0.6, kind: 'fail' },
        ],
      },
    },
    {
      short: 'Ack',
      chapter: 'technique',
      title: 'Acknowledge only when the work is done',
      predict: {
        question: 'With acks, a worker stores all six sizes and then crashes before it sends the ack. What happens to that message?',
      },
      body: [
        'Instead, the queue hides a delivered message but keeps it. The worker sends an **ack** after the resized images are stored, and only then is the message deleted. If no ack arrives in time, the message becomes visible again and another worker picks it up. SQS calls that window the *visibility timeout*; RabbitMQ redelivers unacked messages when the consumer\'s connection drops.',
        'The price: a worker that finished but crashed before acking means the job runs twice. This is **at-least-once delivery**, the normal guarantee for queues. So consumers must be **idempotent**: doing photo 981 twice must leave the same result as doing it once.',
      ],
      callout: { kind: 'insight', text: 'Exactly-once delivery is not something a queue can promise end to end. At-least-once plus idempotent consumers gives you exactly-once *effects*.' },
      changes: ['+ Ack after the work is stored', '~ Unacked messages reappear', '~ Photo 981 retried by worker 3'],
      metrics: { resp: 60, depth: 350, workers: 3, dlq: 0 },
      scene: {
        ...three(4, {
          w1: { state: 'new', sub: 'restarted' },
          w3: { tags: [{ text: 'photo 981 · retry', icon: 'replay' }] },
        }),
        flows: [
          ...accept(2),
          ...drain(['w1', 'w2'], 1.8),
          { route: ['qw3'], rate: 0.7, kind: 'retry' },
          { route: ['w3s'], rate: 0.7, kind: 'write' },
        ],
      },
      go: {
        code: `type Delivery struct {
	Job  Job
	Ack  func() error
	Nack func() error // put it back for another try
}

func consume(ctx context.Context, in <-chan Delivery) {
	for d := range in {
		// Idempotent: sizes go to fixed keys like photos/981/320.jpg,
		// so a second run overwrites the same files.
		if err := resize(ctx, d.Job); err != nil {
			d.Nack()
			continue
		}
		d.Ack() // only now is the message deleted
	}
}`,
        caption: 'The shape of every queue consumer: do the work, then ack. Writing results to deterministic keys makes a duplicate delivery harmless.',
        lesson: 'l5-message-queues',
      },
    },
    {
      short: 'Dead letters',
      chapter: 'technique',
      title: 'Poison messages and the dead-letter queue',
      body: [
        'One seller uploads a corrupt file. Every resize fails, the message goes back on the queue, fails again, and loops forever, burning a worker each time. That is a **poison message**.',
        'So we count attempts. Failed jobs are retried with growing delays (a transient storage error often fixes itself), and after 5 attempts the message moves to a **dead-letter queue**. The main queue keeps flowing; someone inspects the dead letters, fixes the bug and replays them.',
      ],
      callout: { kind: 'tip', text: 'Alert on dead-letter queue size. A DLQ that starts growing is often the first sign of a bad deploy. (SQS: redrive policy. RabbitMQ: dead-letter exchange.)' },
      changes: ['+ Retry with backoff', '+ Dead-letter queue after 5 attempts', '~ Corrupt upload parked, not looping'],
      metrics: { resp: 60, depth: 40, workers: 3, dlq: 1 },
      scene: {
        entities: {
          ...three(2).entities,
          w2: worker(-1, 'worker 1', { tags: [{ text: 'attempt 5 of 5', tone: 'amber', icon: 'replay' }] }),
          dlq: dlq(1, { state: 'new', tags: [{ text: 'corrupt.heic', tone: 'red', icon: 'bug' }] }),
        },
        links: { ...front(), ...workerLinks(['w1', 'w2', 'w3']), qd: { from: 'q', to: 'dlq', label: 'after 5 failures' } },
        flows: [
          ...accept(1.6),
          ...drain(['w1', 'w3'], 1.6),
          { route: ['qw2'], rate: 0.8, kind: 'poison', bounce: true },
          { route: ['qd'], rate: 0.4, kind: 'poison' },
        ],
      },
    },
    {
      short: 'Order',
      chapter: 'case',
      title: 'Case: two edits arrive out of order',
      body: [
        'The queue also carries price changes. A seller sets a lamp to 40, then quickly to 35. Two workers grab the two messages; the first is slower, so "40" is written last and the listing ends up wrong.',
        'With many consumers, a plain queue does not promise order. When order matters, give each message a **key** (here the listing id) and route all messages with the same key to the same **partition**, read by one consumer at a time. Order then holds per key, and different listings still run in parallel.',
      ],
      callout: { kind: 'insight', text: 'Order per key is cheap. Global order means one consumer, which means no parallelism. Kafka partitions and SQS FIFO message groups both work per key.' },
      changes: ['+ Partition by listing id', '~ One consumer per partition', '~ Per-listing order kept'],
      metrics: { resp: 60, depth: 40, workers: 3, dlq: 1 },
      scene: {
        entities: {
          sellers: sellers(),
          api: api(0.2, { tags: [{ text: 'key = listing id', icon: 'key' }] }),
          p0: queue(3, { x: 2, y: -9, capacity: 5, label: 'partition 0', sub: 'listings …0, …3' }),
          q: queue(4, { capacity: 5, label: 'partition 1', sub: 'lamp: 40 → 35', tags: [{ text: 'in order', tone: 'green', icon: 'check' }] }),
          p2: queue(2, { y: 6, capacity: 5, label: 'partition 2', sub: 'listings …2, …5' }),
          w1: worker(-8, 'worker 2'),
          w2: worker(-1, 'worker 1'),
          w3: worker(6, 'worker 3'),
          dlq: dlq(1),
        },
        links: {
          ua: { from: 'sellers', to: 'api' },
          a0: { from: 'api', to: 'p0' },
          aq: { from: 'api', to: 'q' },
          a2: { from: 'api', to: 'p2' },
          p0w1: { from: 'p0', to: 'w1' },
          qw2: { from: 'q', to: 'w2' },
          p2w3: { from: 'p2', to: 'w3' },
        },
        flows: [
          { route: ['ua'], rate: 2, back: true, speed: 1.5 },
          { route: [['a0', 'aq', 'a2']], pick: 'rr', rate: 2.4, kind: 'msg' },
          { route: ['p0w1'], rate: 0.8, kind: 'msg' },
          { route: ['qw2'], rate: 0.8, kind: 'msg' },
          { route: ['p2w3'], rate: 0.8, kind: 'msg' },
        ],
      },
    },
    {
      short: 'No drain',
      chapter: 'problem',
      title: 'When the backlog never drains',
      predict: {
        question: 'Jobs arrive at 120 per second and workers finish 100 per second. How many jobs are waiting after one hour?',
        hint: 'The gap times the seconds in an hour.',
      },
      body: [
        'A big retailer starts bulk-uploading. Now 120 jobs arrive per second and the workers finish 100. The queue grows by 20 every second, all day. Delays go from minutes to hours, and eventually the queue hits its limits.',
        'A queue smooths bursts; it cannot fix a permanent gap. Either throughput rises to match arrivals (more workers, faster resizing) or the front door pushes back: when the queue is full, reply `503` with `Retry-After` so clients slow down instead of piling on. That is **backpressure**.',
      ],
      callout: { kind: 'warn', text: 'A queue buys time, not capacity. Over the long run, the processing rate must keep up with the arrival rate.' },
      changes: ['~ Arrivals 120/s, processing 100/s', '~ Queue depth growing without end', '+ 503 with Retry-After when full'],
      metrics: { resp: 60, depth: 52000, workers: 3, dlq: 1 },
      scene: {
        entities: {
          ...three(12).entities,
          sellers: sellers(12),
          api: api(0.5, { tags: [{ text: '503 · Retry-After 30', tone: 'amber', icon: 'ban' }] }),
          q: queue(12, { state: 'hot', tags: [{ text: '+20 / s', tone: 'red', icon: 'trend' }] }),
          w1: worker(-8, 'worker 2', { load: 1 }),
          w2: worker(-1, 'worker 1', { load: 1 }),
          w3: worker(6, 'worker 3', { load: 1 }),
          dlq: dlq(1),
        },
        links: { ...front(), ...workerLinks(['w1', 'w2', 'w3']), ua: { from: 'sellers', to: 'api', fail: 0.2 } },
        flows: [
          { route: ['ua'], rate: 5, back: true, speed: 1.5 },
          { route: ['aq'], rate: 4, kind: 'msg' },
          ...drain(['w1', 'w2', 'w3'], 3),
        ],
      },
      go: {
        code: `func (h *Handler) upload(w http.ResponseWriter, r *http.Request) {
	job, err := h.saveOriginal(r)
	if err != nil {
		http.Error(w, "bad upload", http.StatusBadRequest)
		return
	}
	select {
	case h.jobs <- job:
		w.WriteHeader(http.StatusAccepted)
	default: // queue full: say so now instead of failing later
		w.Header().Set("Retry-After", "30")
		http.Error(w, "busy, try again soon", http.StatusServiceUnavailable)
	}
}`,
        caption: 'A `select` with `default` never blocks: if the bounded channel is full the request is refused at once. The same idea applies to a broker with a maximum queue length.',
        lesson: 'b5-scale-queues-backpressure',
      },
    },
    {
      short: 'Operate it',
      chapter: 'technique',
      title: 'Run it: watch the oldest message, drain on deploy',
      predict: {
        question: 'Which number tells you sellers are hurting: how many messages are waiting, or how old the oldest one is?',
      },
      body: [
        'Depth alone misleads: 5,000 waiting jobs is fine if workers clear them in a minute and terrible if they take an hour. The number users feel is the **age of the oldest message**. We promise thumbnails within 2 minutes, so we alert when the oldest job passes 90 seconds, autoscale workers on age (with a maximum, so a bug cannot buy a thousand machines), and also watch DLQ size, redelivery rate and job time p99.',
        'Deploys are the most common way a worker dies mid-job, so make them boring. On `SIGTERM` a worker stops taking new messages, finishes or nacks what it holds within the grace period, then exits. And set the visibility timeout well above the slowest job (or extend it while working): if a job outlives its timeout, a second worker gets it while the first is still busy.',
      ],
      callout: { kind: 'tip', text: 'A queue hides problems by design: the API stays green while work silently piles up. Put the oldest-message age on the same dashboard as API latency.' },
      changes: ['+ Alert: oldest message > 90 s', '+ Autoscale workers on age, max 20', '+ Graceful shutdown on SIGTERM', '~ Visibility timeout 30 s → 5 min'],
      metrics: { resp: 60, depth: 60, workers: 3, dlq: 0 },
      scene: {
        entities: {
          ...three(3).entities,
          q: queue(3, { tags: [{ text: 'oldest 12 s', tone: 'green', icon: 'clock' }] }),
          w1: worker(-8, 'worker 2', { tags: [{ text: 'SIGTERM · draining', tone: 'amber', icon: 'undo' }], load: 0.3 }),
          mon: { kind: 'monitor', x: -5, y: 8, label: 'metrics + alerts', sub: 'age, depth, DLQ', state: 'new' },
        },
        links: {
          ...front(),
          ...workerLinks(['w1', 'w2', 'w3']),
          qm: { from: 'q', to: 'mon', style: 'dashed' },
        },
        flows: [
          ...accept(2),
          ...drain(['w2', 'w3'], 2),
          { route: ['w1s'], rate: 0.4, kind: 'write' },
          { route: ['qm'], rate: 0.5, kind: 'ping', bounce: true },
        ],
      },
    },
    {
      short: 'Recap',
      chapter: 'recap',
      title: 'Recap',
      body: [
        'A queue lets the API answer in milliseconds and leaves slow work to workers. Spikes become backlog, and workers scale on their own. Acks and visibility timeouts give at-least-once delivery, so consumers must be idempotent. Retries handle blips, a dead-letter queue parks poison messages, partition keys keep order per key, backpressure protects the system when arrivals outrun processing, and the age of the oldest message tells you how users are doing.',
        'A queue says "someone do this job". When one thing happening should trigger many reactions, see the next story: **Pub/Sub & Events**.',
      ],
      metrics: { resp: 60, depth: 40, workers: 3, dlq: 0 },
      scene: three(2),
    },
  ],
  lessons: ['l5-message-queues', 'l5-background-jobs', 'b5-scale-queues-backpressure', 'b4-msg-delivery-semantics', 'l4-worker-pool', 'b4-msg-inbox-dedup'],
  goTakeaway:
    'In Go a queue consumer is a loop in a goroutine: receive a message, do the work with a `context.Context` that has a deadline, then ack, or nack so it is retried. Run several such goroutines (or `errgroup` with a limit) for concurrency, stop them cleanly on SIGTERM so in-flight messages are acked or released, and make the work idempotent with deterministic output keys or a processed-message table. Inside a single process a buffered channel plus a worker pool is the same pattern without durability; `select` with `default` gives you backpressure for free.',
  thinking: {
    model: 'A queue is a buffer between two rates: how fast work arrives and how fast it is done. It moves the waiting from the user to the backlog, and it turns "did the job happen?" into a question you must answer with acks, retries and idempotency.',
    questions: [
      'Does the caller need the result now, or only to know the work will happen?',
      'What is the arrival rate at peak, and what is the processing rate per worker?',
      'What happens if a message is delivered twice, or never acked?',
      'Does order matter, and if so, per what key?',
      'How old can a job get before users notice, and who gets paged then?',
    ],
    approach: [
      'Split the request: what must happen before replying, and what can happen later.',
      'Estimate peak arrivals against per-worker throughput to size workers and see whether bursts or a steady gap is the risk.',
      'Make every consumer idempotent, ack only after the work is stored, and cap retries into a dead-letter queue.',
      'Pick a partition key only if order matters, and keep order per key, not global.',
      'Decide the freshness promise and alert and autoscale on the oldest message age against it.',
    ],
    rulesOfThumb: [
      'Assume at-least-once delivery; design for duplicates rather than hoping for exactly-once.',
      'Visibility timeout comfortably above the slowest job, or extend it while working.',
      'Bound every queue and push back with 503 and Retry-After when it is full.',
      'A dead-letter queue nobody alerts on is a place where data goes to die.',
    ],
    misconceptions: [
      { myth: 'Adding a queue adds capacity.', reality: 'It only absorbs bursts. If arrivals exceed processing for long, the backlog grows without end.' },
      { myth: 'An empty error log means the queue is healthy.', reality: 'The API stays fast while work piles up behind it. Watch oldest-message age and DLQ size.' },
    ],
    models: ['everything-is-a-queue', 'assume-it-happens-twice', 'estimate-first'],
  },
  modelNote: 'A conceptual model: rates, depths and timings are illustrative, packets are slowed down so you can follow them, and broker details (visibility timeouts, redrive policies, partitions) vary by product.',
}
