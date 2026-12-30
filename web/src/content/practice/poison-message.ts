import type { Incident } from '../../types/practice.ts'
import type { Scene, SceneEntity, SceneFlow, SceneLink } from '../../types/story.ts'

// A podcast host transcodes every uploaded episode in background workers fed by a queue.
// One upload has a broken tag header; the parser panics on it and takes the whole worker down.
type E = Partial<SceneEntity>

const api = (x: E = {}): SceneEntity => ({ kind: 'service', x: -16, y: 0, label: 'Upload API', sub: 'Go, net/http', ...x })
const queue = (count: number, x: E = {}): SceneEntity => ({ kind: 'queue', x: -6, y: 0, label: 'transcode jobs', sub: 'visibility timeout 60 s', count, capacity: 10, ...x })
const WY = [-14, -5, 4, 13]
const worker = (n: number, x: E = {}): SceneEntity => ({ kind: 'worker', x: 8, y: WY[n - 1], label: `Worker ${n}`, sub: 'prefetch 10 jobs', load: 0.6, ...x })
const store = (x: E = {}): SceneEntity => ({ kind: 'storage', x: 16, y: 0, label: 'episode audio', sub: 'transcoded files', ...x })

const down = (text: string): E => ({ state: 'down', load: 0, tags: [{ text, tone: 'red', icon: 'alert' }] })
const booting: E = { state: 'slow', load: 0.2, tags: [{ text: 'booting · 40 s', tone: 'amber', icon: 'hourglass' }] }
const busy = (load = 0.9): E => ({ load, state: load > 0.85 ? 'hot' : 'ok' })

interface Opts {
  depth: number
  q?: E
  w?: [E, E, E, E]
  /** workers that receive good jobs (1-based) */
  healthy: number[]
  /** workers the poison message reaches next (1-based); empty when it is parked */
  poisoned: number[]
  rate?: number
  extra?: { entities?: Record<string, SceneEntity>; links?: Record<string, SceneLink>; flows?: SceneFlow[] }
}

const scene = (o: Opts): Scene => {
  const w = o.w ?? [{}, {}, {}, {}]
  const links: Record<string, SceneLink> = { aq: { from: 'api', to: 'queue', label: 'new uploads' } }
  for (let n = 1; n <= 4; n++) {
    links[`q${n}`] = { from: 'queue', to: `w${n}`, fail: o.poisoned.includes(n) ? 0.6 : 0 }
    links[`s${n}`] = { from: `w${n}`, to: 'store', via: n === 1 ? [[16, WY[0]]] : n === 4 ? [[16, WY[3]]] : undefined }
  }
  const flows: SceneFlow[] = [{ route: ['aq'], rate: 2, kind: 'msg' }]
  if (o.healthy.length) {
    flows.push({ route: [o.healthy.map((n) => `q${n}`)], pick: 'rr', rate: o.rate ?? 1.6, kind: 'msg' })
    flows.push({ route: [o.healthy.map((n) => `s${n}`)], pick: 'rr', rate: (o.rate ?? 1.6) * 0.8, kind: 'write' })
  }
  if (o.poisoned.length) flows.push({ route: [o.poisoned.map((n) => `q${n}`)], pick: 'rr', rate: 0.5, kind: 'poison' })
  return {
    entities: {
      api: api(),
      queue: queue(o.depth, o.q),
      w1: worker(1, w[0]),
      w2: worker(2, w[1]),
      w3: worker(3, w[2]),
      w4: worker(4, w[3]),
      store: store(),
      ...o.extra?.entities,
    },
    links: { ...links, ...o.extra?.links },
    flows: [...flows, ...(o.extra?.flows ?? [])],
  }
}

const growing: E = { state: 'hot', tags: [{ text: 'depth 18k ▲', tone: 'red', icon: 'list' }, { text: 'ep-55120 delivered 214×', tone: 'red', icon: 'replay' }] }

export const item: Incident = {
  id: 'poison-message',
  kind: 'incident',
  title: 'The episode that kills workers',
  blurb: 'One broken upload crashes a worker every minute while eighteen thousand good jobs pile up behind it.',
  part: 'communication',
  level: 'intermediate',
  minutes: 4,
  legend: [
    { kind: 'msg', label: 'transcode job' },
    { kind: 'poison', label: 'job ep-55120' },
    { kind: 'write', label: 'transcoded file' },
    { kind: 'ping', label: 'alert' },
  ],
  gauges: [
    { key: 'backlog', label: 'Jobs waiting' },
    { key: 'up', label: 'Workers up' },
    { key: 'oldest', label: 'Oldest job' },
    { key: 'lost', label: 'Uploads lost' },
  ],
  brief: [
    'A podcast host transcodes every uploaded episode in the background. The Go upload API puts a job on a queue; four workers take jobs, transcode the audio and **ack** when the file is saved. Each worker **prefetches 10 jobs**. A job that is not acked within the **60-second visibility timeout** goes back on the queue for the next worker.',
    'Since 14:10 workers keep dying. Every crash log ends with the same panic, `index out of range` inside the audio tag parser, and every time the job in hand is **ep-55120**, uploaded at 14:09. Kubernetes restarts crashed pods with a growing back-off, so most of the time only one worker is up. The queue holds **18,000 jobs** and grows by about 60 a minute. Nothing has been lost yet.',
  ],
  ask: 'What do you change?',
  start: {
    scene: scene({
      depth: 10,
      q: growing,
      w: [down('crashed · restart in 4 min'), down('CrashLoopBackOff'), busy(0.95), booting],
      healthy: [3],
      poisoned: [4],
      rate: 1.2,
    }),
    values: { backlog: ['18k, rising', 'bad'], up: ['1 of 4', 'bad'], oldest: ['47 min', 'bad'], lost: ['0', 'good'] },
  },
  options: [
    {
      text: 'Scale the worker pool from 4 to 12 so the backlog drains faster',
      verdict: 'bad',
      title: 'More workers, more crashes',
      why: [
        'For a few minutes the backlog dips. Then ep-55120 comes back after its 60-second timeout and kills a new worker, and it keeps doing that every minute. With twelve pods and a restart back-off of several minutes, about five are always down.',
        'Every crash also throws away the 10 jobs that worker had prefetched, so those episodes are transcoded twice. You pay for three times the workers and the one job that causes it all still never finishes.',
      ],
      scene: scene({
        depth: 8,
        q: { tags: [{ text: 'depth 15k, barely falling', tone: 'amber', icon: 'list' }, { text: 'ep-55120 delivered 231×', tone: 'red', icon: 'replay' }] },
        w: [busy(0.8), down('crashed · 12 pods, 5 down'), busy(0.85), { ...booting, tags: [{ text: '10 prefetched jobs redone', tone: 'amber', icon: 'replay' }] }],
        healthy: [1, 3],
        poisoned: [2, 4],
        rate: 1.8,
      }),
      values: { backlog: ['15k, barely falling', 'warn'], up: ['7 of 12', 'warn'], oldest: ['44 min', 'bad'], lost: ['0', 'good'] },
      see: { story: 'message-queues', step: 3 },
    },
    {
      text: 'Purge the queue so the workers can start fresh',
      verdict: 'bad',
      title: 'The crashes stop. So do 18,000 episodes.',
      why: [
        'Purging deletes every message, good and bad. The workers come back and sit idle, because the 18,214 jobs they were meant to do no longer exist. Those creators see their episodes stuck on "processing" forever, and the upload API has no record of which ones to redo.',
        'It also fixes nothing: the next upload with a broken tag will take the workers down the same way.',
      ],
      scene: scene({
        depth: 0,
        q: { tags: [{ text: 'purged: 18,214 jobs', tone: 'red', icon: 'ban' }] },
        w: [{ load: 0.05 }, { load: 0.05 }, { load: 0.05 }, { load: 0.05 }],
        healthy: [1, 2, 3, 4],
        poisoned: [],
        rate: 0.6,
        extra: {
          entities: { api: api({ tags: [{ text: '18k "processing"', tone: 'red', icon: 'alert' }] }) },
        },
      }),
      values: { backlog: ['0 (deleted)', 'warn'], up: ['4 of 4', 'good'], oldest: ['none', 'none'], lost: ['18,214 uploads', 'bad'] },
      see: { story: 'message-queues', step: 5 },
    },
    {
      text: 'Remove the restart back-off so a crashed worker is back within seconds',
      verdict: 'bad',
      title: 'A faster crash loop',
      why: [
        'Workers now come back in seconds, so on paper more of them are up. But the cycle is untouched: every 60 seconds ep-55120 returns, kills whoever takes it and drops that worker\'s 10 prefetched jobs back on the queue. Each restart spends 40 seconds loading codecs before it does useful work.',
        'The delivery count on the bad job climbs past 300. The dashboards look busier while the backlog keeps growing, which makes the real cause harder to see.',
      ],
      scene: scene({
        depth: 10,
        q: { state: 'hot', tags: [{ text: 'depth 19k ▲', tone: 'red', icon: 'list' }, { text: 'ep-55120 delivered 312×', tone: 'red', icon: 'replay' }] },
        w: [booting, down('crashed · restarting'), busy(0.95), booting],
        healthy: [3],
        poisoned: [1, 2, 4],
        rate: 1.3,
      }),
      values: { backlog: ['19k, still rising', 'bad'], up: ['2 of 4 working', 'warn'], oldest: ['52 min', 'bad'], lost: ['0', 'good'] },
      see: { story: 'message-queues', step: 4 },
    },
    {
      text: 'Cap retries: after 3 failed attempts (with back-off) move the job to a dead-letter queue, turn a panic into a failed job, and alert when dead letters appear',
      verdict: 'best',
      title: 'That\'s the fix',
      why: [
        'The worker now recovers a panic inside one job and reports it as that job\'s failure, so the process survives and its prefetched jobs are safe. The broker counts deliveries; after the third failure ep-55120 is moved to a **dead-letter queue** with the error attached. The other 18,000 jobs flow again and the backlog drains in about twenty minutes.',
        'An alert fires when the dead-letter queue is not empty, so a person looks at ep-55120, fixes the parser (or asks the creator for a new file) and replays it. Nothing is lost and nothing loops. If the crash were in native code that `recover` cannot catch, the broker\'s own delivery limit would still park the job.',
      ],
      scene: scene({
        depth: 4,
        q: { tags: [{ text: 'depth 4k, falling', tone: 'green', icon: 'trend' }, { text: 'max 3 attempts', tone: 'blue', icon: 'shield' }] },
        w: [busy(0.85), busy(0.85), busy(0.85), busy(0.85)],
        healthy: [1, 2, 3, 4],
        poisoned: [],
        rate: 2.6,
        extra: {
          entities: {
            dlq: { kind: 'queue', x: -6, y: 12, label: 'dead letters', sub: 'ep-55120 + its error', count: 1, capacity: 10, state: 'new', tags: [{ text: 'parked after 3 tries', tone: 'amber', icon: 'flag' }] },
            alert: { kind: 'monitor', x: -14, y: 12, label: 'on-call alert', sub: 'dead letters > 0', state: 'new', tags: [{ text: 'paged once', tone: 'blue', icon: 'alert' }] },
          },
          links: {
            qd: { from: 'queue', to: 'dlq', label: 'after 3 failures', style: 'dashed' },
            da: { from: 'dlq', to: 'alert', style: 'beat' },
          },
          flows: [
            { route: ['qd'], rate: 0.3, kind: 'poison', speed: 0.6 },
            { route: ['da'], rate: 0.4, kind: 'ping', bounce: true },
          ],
        },
      }),
      values: { backlog: ['4k, falling', 'good'], up: ['4 of 4', 'good'], oldest: ['11 min, falling', 'good'], lost: ['0 · 1 parked', 'good'] },
      see: { story: 'message-queues', step: 6 },
      go: {
        code: `func (w *Worker) handle(ctx context.Context, m Message) {
	err := w.process(ctx, m)
	switch {
	case err == nil:
		m.Ack()
	case m.Attempts >= maxAttempts:
		w.dlq.Publish(ctx, m, err) // park it with the reason
		m.Ack()
		w.log.Error("job dead-lettered", "id", m.ID, "attempts", m.Attempts, "err", err)
	default:
		m.Retry(backoff(m.Attempts)) // 10 s, 40 s, 2 min, with jitter
	}
}

// process turns a panic in one job into an error for that job.
func (w *Worker) process(ctx context.Context, m Message) (err error) {
	defer func() {
		if r := recover(); r != nil {
			err = fmt.Errorf("panic: %v", r)
		}
	}()
	return w.transcode(ctx, m.Body)
}`,
        caption: 'Ack on success, retry with back-off, dead-letter after the last attempt. `recover` turns a panic in one job into an error for that job. `Message` stands in for your broker client; most brokers also offer a delivery limit with a dead-letter target.',
        lesson: 'l5-message-queues',
      },
    },
    {
      text: 'Find ep-55120 in the logs and delete just that message with the broker\'s admin tool',
      verdict: 'ok',
      title: 'Today is saved, tomorrow is not',
      why: [
        'Deleting the one message stops the crashes and the workers drain the backlog. It is a sensible stopgap at 3 a.m.',
        'But the episode is now gone without a record, so the creator gets no file and no error. And nothing has changed in the system: the next malformed upload starts the same incident, and someone has to be awake to find it by hand.',
      ],
      scene: scene({
        depth: 6,
        q: { tags: [{ text: 'depth 6k, falling', tone: 'green', icon: 'trend' }, { text: 'ep-55120 deleted by hand', tone: 'amber', icon: 'ban' }] },
        w: [busy(0.85), busy(0.85), busy(0.85), busy(0.85)],
        healthy: [1, 2, 3, 4],
        poisoned: [],
        rate: 2.6,
      }),
      values: { backlog: ['6k, falling', 'good'], up: ['4 of 4', 'good'], oldest: ['20 min, falling', 'warn'], lost: ['1 upload, silently', 'warn'] },
      see: { story: 'message-queues', step: 6 },
    },
  ],
  thinking: [
    'Is the backlog growing because work got slower, or because the same work keeps failing? Look at the delivery count per message.',
    'Do the crashes line up with one message id? If yes, it is a poison message, not a capacity problem.',
    'What happens today to a message that can never succeed? Where does it go after N attempts?',
    'When a worker dies, what else dies with it: prefetched jobs, half-written files, other goroutines?',
    'Who finds out when a job is given up on, and how is it replayed after the fix?',
  ],
  takeaway: 'A queue retries forever unless you tell it not to. Bound the attempts, isolate failures to one job, park what cannot succeed in a **dead-letter queue**, and alert on it so a person can fix and replay it.',
  lessons: ['l5-message-queues', 'l5-background-jobs', 'b4-msg-delivery-semantics', 'b5-scale-queues-backpressure'],
}
