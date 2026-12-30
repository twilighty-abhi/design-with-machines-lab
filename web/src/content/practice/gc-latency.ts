import type { Incident } from '../../types/practice.ts'
import type { Scene, SceneEntity, SceneFlow, SceneLink } from '../../types/story.ts'

// A Go ingest API accepts JSON event batches. Each request allocates about 1.2 MB of
// short-lived buffers, so the garbage collector runs many times a second and slows requests.
type E = Partial<SceneEntity>

const clients = (x: E = {}): SceneEntity => ({ kind: 'users', x: -14, y: 0, count: 8, label: 'SDK clients', sub: '1,500 batches/s a pod', ...x })
const api = (x: E = {}): SceneEntity => ({ kind: 'server', x: -6, y: 0, label: 'ingest API', sub: '4 vCPU · GOMAXPROCS 4', go: 'http.Server', load: 0.75, ...x })
const store = (x: E = {}): SceneEntity => ({ kind: 'storage', x: 3, y: -5, label: 'event store', sub: 'encoded batches', ...x })
const gc = (load: number, x: E = {}): SceneEntity => ({ kind: 'scheduler', x: 2, y: 7, label: 'Go GC', sub: 'GOGC=100', go: 'runtime', load, ...x })
const prof = (x: E = {}): SceneEntity => ({ kind: 'monitor', x: -8, y: 9, label: 'pprof', sub: 'heap · alloc_space', ...x })

interface Opts {
  /** allocation stream to the GC, packets per second */
  garbage: number
  gcLoad: number
  /** share of requests that are slow */
  slowShare: number
  a?: E
  g?: E
  p?: E
  garbageLabel: string
  extra?: { entities?: Record<string, SceneEntity>; links?: Record<string, SceneLink>; flows?: SceneFlow[] }
}

const scene = (o: Opts): Scene => {
  const pattern = o.slowShare >= 0.25 ? (['req', 'req', 'slow'] as const) : o.slowShare > 0 ? (['req', 'req', 'req', 'req', 'req', 'slow'] as const) : (['req'] as const)
  return {
    entities: { clients: clients(), api: api(o.a), store: store(), gc: gc(o.gcLoad, o.g), prof: prof(o.p), ...o.extra?.entities },
    links: {
      ua: { from: 'clients', to: 'api', label: 'POST /v1/batch' },
      as: { from: 'api', to: 'store' },
      ag: { from: 'api', to: 'gc', style: 'dashed', label: o.garbageLabel },
      ap: { from: 'api', to: 'prof', style: 'dashed' },
      ...o.extra?.links,
    },
    flows: [
      { route: ['ua'], rate: 2.4, pattern: [...pattern], back: true },
      { route: ['as'], rate: 1.6, kind: 'write' },
      { route: ['ag'], rate: o.garbage, kind: 'heavy', speed: 1.4 },
      ...(o.extra?.flows ?? []),
    ],
  }
}

const hotProfile: E = { tags: [{ text: 'make 1 MiB/req: 82%', tone: 'red', icon: 'search' }, { text: 'io.ReadAll 11% · string() 5%', tone: 'amber', icon: 'search' }] }

export const item: Incident = {
  id: 'gc-latency',
  kind: 'incident',
  title: 'Paying for garbage',
  blurb: 'p99 spikes line up with garbage collection. The heap profile points at one line. What do you do?',
  part: 'go-service',
  level: 'advanced',
  minutes: 5,
  legend: [
    { kind: 'req', label: 'batch request' },
    'res',
    { kind: 'slow', label: 'request slowed by GC work' },
    { kind: 'heavy', label: 'garbage (short-lived allocations)' },
    { kind: 'write', label: 'stored batch' },
  ],
  gauges: [
    { key: 'p99', label: 'p99 latency (SLO 100 ms)' },
    { key: 'gccpu', label: 'CPU spent on GC' },
    { key: 'mem', label: 'Peak memory (limit 2 GiB)' },
    { key: 'cost', label: 'Fleet' },
  ],
  brief: [
    'A Go ingest API takes JSON batches of events (about 64 KB each) and writes them, re-encoded, to an event store. Each pod has 4 vCPUs, a 2 GiB memory limit and handles about 1,500 batches a second. p50 is 8 ms but **p99 is 220 ms**, against an SLO of 100 ms. Defaults everywhere: `GOGC=100`, no `GOMEMLIMIT`.',
    '`GODEBUG=gctrace=1` shows about **8 collections a second**, each with stop-the-world pauses well under a millisecond, and GC using about **30% of CPU**. An execution trace shows the slow requests spending time in **mark assist**. The heap profile by `alloc_space` (about **1.8 GB/s** allocated) puts 82% on one line in the handler, `make([]byte, 0, 1<<20)` for the re-encode buffer, 11% on `io.ReadAll(r.Body)` and 5% on `string(body)` passed to the logger.',
  ],
  ask: 'What do you do?',
  start: {
    scene: scene({
      garbage: 6,
      gcLoad: 0.9,
      slowShare: 0.3,
      garbageLabel: '1.8 GB/s of garbage',
      a: { state: 'hot', tags: [{ text: 'p99 220 ms', tone: 'red', icon: 'timer' }, { text: 'mark assists', tone: 'amber', icon: 'hourglass' }] },
      g: { state: 'hot', tags: [{ text: '8 cycles/s', tone: 'red', icon: 'refresh' }, { text: '~30% of CPU', tone: 'red', icon: 'gauge' }] },
      p: hotProfile,
    }),
    values: { p99: ['220 ms', 'bad'], gccpu: ['~30%', 'bad'], mem: ['0.6 GiB', 'good'], cost: ['8 pods', 'none'] },
  },
  options: [
    {
      text: 'Set GOGC=400 and GOMEMLIMIT=1600MiB so the GC runs less often',
      verdict: 'ok',
      title: 'Fewer collections, paid for in memory',
      why: [
        'With `GOGC=400` the heap may grow to about five times the live heap before the next cycle, so collections drop from 8 to about 2 a second, GC CPU falls to about 9% and p99 to roughly 95 ms. `GOMEMLIMIT` is a soft cap that makes the GC work harder as total memory nears 1.6 GiB, so the pod is not killed for exceeding its limit.',
        'But nothing allocates less. Peak memory roughly doubles, and when traffic grows or the live heap grows, the limit pulls the GC back to running often, exactly when you are busiest. It is a fair lever once allocation is under control, or as a stopgap while you fix it.',
      ],
      scene: scene({
        garbage: 6,
        gcLoad: 0.45,
        slowShare: 0.1,
        garbageLabel: '1.8 GB/s, still',
        a: { tags: [{ text: 'p99 95 ms', tone: 'amber', icon: 'timer' }] },
        g: { sub: 'GOGC=400 · limit 1.6 GiB', tags: [{ text: '~2 cycles/s', tone: 'amber', icon: 'refresh' }, { text: 'heap 1.2 GiB', tone: 'amber', icon: 'layers' }] },
        p: hotProfile,
      }),
      values: { p99: ['95 ms', 'warn'], gccpu: ['~9%', 'warn'], mem: ['1.2 GiB of 2', 'warn'], cost: ['8 pods', 'none'] },
      see: { story: 'go-goroutines-under-load', step: 6 },
      go: {
        code: `func init() {
	// Same effect as GOGC=400 GOMEMLIMIT=1600MiB in the environment.
	debug.SetGCPercent(400)
	debug.SetMemoryLimit(1600 << 20) // a soft limit, in bytes
}`,
        caption: 'The same two knobs from code, via `runtime/debug`. Setting them in the environment is easier to change without a rebuild.',
        lesson: 'l6-gc-tuning',
      },
    },
    {
      text: 'Give each pod 8 vCPUs instead of 4',
      verdict: 'bad',
      title: 'Twice the bill, same garbage',
      why: [
        'The GC aims to use about a quarter of the available processors for its background work, so with 8 it gets more done in parallel and request goroutines have more room. p99 improves to about 150 ms: still over the SLO.',
        'The handler still allocates 1.2 MB per request, so the GC still runs about 8 times a second and its share of CPU barely moves. You have doubled the cost of every pod to carry the same waste.',
      ],
      scene: scene({
        garbage: 6,
        gcLoad: 0.75,
        slowShare: 0.2,
        garbageLabel: '1.8 GB/s, still',
        a: { sub: '8 vCPU · GOMAXPROCS 8', load: 0.45, tags: [{ text: 'p99 150 ms', tone: 'red', icon: 'timer' }] },
        g: { tags: [{ text: '8 cycles/s', tone: 'red', icon: 'refresh' }, { text: '~28% of CPU', tone: 'red', icon: 'gauge' }] },
        p: hotProfile,
      }),
      values: { p99: ['150 ms', 'bad'], gccpu: ['~28%', 'bad'], mem: ['0.6 GiB', 'good'], cost: ['8 pods at 2× size', 'bad'] },
      see: { story: 'go-goroutines-under-load', step: 2 },
    },
    {
      text: 'Profile the hot path and remove the per-request allocations: stream-decode the body, reuse buffers (sync.Pool where a benchmark shows it helps), stop copying the body into a string for logs',
      verdict: 'best',
      title: 'That\'s the fix',
      why: [
        'The 1 MiB buffer now comes from a `sync.Pool` and is reset, the body is decoded straight from the reader instead of copied with `io.ReadAll`, and the log line records counts instead of `string(body)`. A benchmark with `-benchmem` shows allocation per request falling from about 1.2 MB to about 70 KB, mostly the decoded events themselves.',
        'Allocation drops from 1.8 GB/s to around 110 MB/s, collections from 8 a second to about one every two seconds, and GC CPU to about 3%. p99 falls to roughly 35 ms, memory goes down rather than up, and the freed CPU means two pods can go. Ship it behind a canary and confirm with the same profile in production.',
      ],
      scene: scene({
        garbage: 0.6,
        gcLoad: 0.12,
        slowShare: 0,
        garbageLabel: '~110 MB/s',
        a: { load: 0.5, tags: [{ text: 'p99 35 ms', tone: 'green', icon: 'timer' }, { text: 'sync.Pool buffers', tone: 'blue', icon: 'refresh' }] },
        g: { tags: [{ text: '~0.5 cycles/s', tone: 'green', icon: 'refresh' }, { text: '~3% of CPU', tone: 'green', icon: 'gauge' }] },
        p: { tags: [{ text: '~70 KB/req, was 1.2 MB', tone: 'green', icon: 'check' }] },
      }),
      values: { p99: ['35 ms', 'good'], gccpu: ['~3%', 'good'], mem: ['0.4 GiB', 'good'], cost: ['6 pods (was 8)', 'good'] },
      see: { story: 'go-goroutines-under-load', step: 6 },
      go: {
        code: `var bufPool = sync.Pool{New: func() any { return new(bytes.Buffer) }}

func (s *Server) ingest(w http.ResponseWriter, r *http.Request) {
	var batch Batch
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<20)) // no io.ReadAll copy
	if err := dec.Decode(&batch); err != nil {
		http.Error(w, "bad batch", http.StatusBadRequest)
		return
	}
	buf := bufPool.Get().(*bytes.Buffer)
	buf.Reset()
	defer func() {
		if buf.Cap() <= 4<<20 { // never keep a giant buffer alive
			bufPool.Put(buf)
		}
	}()
	// save encodes into buf and writes it; it must not keep buf's bytes afterwards.
	if err := s.save(r.Context(), buf, &batch); err != nil {
		http.Error(w, "store failed", http.StatusServiceUnavailable)
		return
	}
	s.log.Info("batch stored", "events", len(batch.Events)) // counts, not string(body)
	w.WriteHeader(http.StatusAccepted)
}`,
        caption: 'Decode from the reader, borrow the big buffer from a pool and return it reset, cap what goes back so one giant batch is not kept forever, and log counts, not the body. Nothing may hold `buf`\'s bytes after the handler returns.',
        lesson: 'l6-allocation-reducing',
      },
    },
    {
      text: 'Rewrite the service in a language without a garbage collector',
      verdict: 'bad',
      title: 'Two quarters to move the problem',
      why: [
        'A rewrite takes months, and the SLO stays broken the whole time. The design that hurts, three copies of every body and a fresh 1 MiB buffer per request, would be just as expensive with manual memory management: allocating and freeing that much still costs CPU and cache misses.',
        'The profile already names the line to fix. Rewriting is a large bet made without trying the small, measured change first.',
      ],
      scene: scene({
        garbage: 6,
        gcLoad: 0.9,
        slowShare: 0.3,
        garbageLabel: '1.8 GB/s of garbage',
        a: { state: 'hot', tags: [{ text: 'p99 220 ms, for months', tone: 'red', icon: 'timer' }] },
        g: { state: 'hot', tags: [{ text: '8 cycles/s', tone: 'red', icon: 'refresh' }] },
        p: hotProfile,
        extra: { entities: { rewrite: { kind: 'ci', x: -15, y: 8, label: 'rewrite branch', sub: '4% done', state: 'slow', tags: [{ text: 'ETA: two quarters', tone: 'amber', icon: 'clock' }] } } },
      }),
      values: { p99: ['220 ms for months', 'bad'], gccpu: ['~30% until then', 'bad'], mem: ['0.6 GiB', 'good'], cost: ['8 pods + 2 engineers', 'bad'] },
      see: { story: 'go-goroutines-under-load', step: 6 },
    },
  ],
  thinking: [
    'Is it really GC? Check gctrace or runtime metrics for cycles per second and GC CPU, and an execution trace for mark assists inside the slow requests.',
    'Go\'s pauses are short; what usually hurts is GC CPU and assists. How much is allocated per request, and where?',
    'Which allocations exist only because of how the code is written: copies, growing buffers, conversions between []byte and string?',
    'Can I measure the change before shipping it: a benchmark with -benchmem, then the same profile on a canary?',
    'Am I tuning GOGC and GOMEMLIMIT to buy time, or instead of fixing the allocation rate?',
  ],
  takeaway: 'GC cost in Go follows the **allocation rate**. Measure where the bytes come from with a heap profile, remove the per-request allocations on the hot path, and treat `GOGC`/`GOMEMLIMIT` as a memory-for-CPU trade you make on purpose, not a cure.',
  lessons: ['l6-memory-profiling', 'l6-allocation-reducing', 'l6-gc-pacer-assists', 'l6-gc-tuning'],
}
