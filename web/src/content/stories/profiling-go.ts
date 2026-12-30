import type { PacketKind, Scene, SceneEntity, SceneLink, SceneTag, Story } from '../../types/story.ts'

// --- scene helpers (local to this story) -----------------------------------
const clients = (): SceneEntity => ({ kind: 'users', x: -11, y: 0, count: 7, label: 'clients', sub: '2,000 req/s' })
const api = (load: number, extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'server', x: -3, y: 0, label: 'search-api', sub: 'Go service, v1.42', go: 'http.Server', load, ...extra,
})
const db = (extra: Partial<SceneEntity> = {}): SceneEntity => ({ kind: 'db', x: 6, y: -5, label: 'docs db', sub: 'PostgreSQL', load: 0.3, ...extra })
const you = (extra: Partial<SceneEntity> = {}): SceneEntity => ({ kind: 'user', x: -3, y: 8, label: 'You', sub: 'go tool pprof', ...extra })
const profiler = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'monitor', x: 6, y: 6, label: 'Profiles', sub: 'stored per version', ...extra,
})

const baseLinks = (extra: Record<string, Partial<SceneLink>> = {}): Record<string, SceneLink> => ({
  ca: { from: 'clients', to: 'api', ...extra.ca },
  ad: { from: 'api', to: 'db', ...extra.ad },
})
const adminLink: Record<string, SceneLink> = { ya: { from: 'you', to: 'api', style: 'dashed', label: ':6060 admin' } }

const slowMix: PacketKind[] = ['req', 'req', 'slow']

/** The service with optional admin access and tags on the API box. */
const service = (load: number, tags: SceneTag[], opts: { admin?: boolean; state?: SceneEntity['state']; rate?: number } = {}): Scene => ({
  entities: {
    clients: clients(),
    api: api(load, { tags, state: opts.state }),
    db: db(),
    ...(opts.admin ? { you: you() } : {}),
  },
  links: { ...baseLinks(), ...(opts.admin ? adminLink : {}) },
  flows: [
    { route: ['ca'], rate: opts.rate ?? 3, back: true, ...(opts.state === 'slow' || opts.state === 'hot' ? { pattern: slowMix } : {}) },
    { route: ['ad'], rate: 1, back: true },
    ...(opts.admin ? [{ route: ['ya'], kind: 'heavy' as const, rate: 0.5, back: true }] : []),
  ],
})

const healthyTags: SceneTag[] = [{ text: 'CPU 38%', tone: 'green' }, { text: 'p99 48 ms', tone: 'green' }]

export const story: Story = {
  id: 'profiling-go',
  part: 'engineering',
  title: 'Profiling a Slow Go Service',
  summary: 'CPU, heap, goroutine and mutex profiles: measure where the time and memory go, fix the hot spot, prove it with a benchmark.',
  minutes: 12,
  level: 'intermediate',
  metrics: [
    { id: 'p99', label: 'p99 latency', unit: 'ms', good: 'low' },
    { id: 'cpu', label: 'CPU per instance', unit: 'pct', good: 'low' },
    { id: 'alloc', label: 'Allocated per second', unit: 'bytes', good: 'low' },
    { id: 'gc', label: 'GC share of CPU', unit: 'pct', good: 'low' },
  ],
  legend: [
    'req',
    'res',
    { kind: 'slow', label: 'slow request' },
    { kind: 'heavy', label: 'profile download' },
    { kind: 'write', label: 'profile sample' },
  ],
  goals: [
    { text: 'Which profile answers which symptom', step: 1 },
    { text: 'Exposing pprof safely on an admin port', step: 2 },
    { text: 'Reading a CPU flame graph and an allocation profile', step: 3 },
    { text: 'Proving a fix with testing.B and benchstat', step: 6 },
    { text: 'Finding time spent waiting: goroutine, block and mutex profiles', step: 7 },
    { text: 'Continuous profiling and profile-guided optimisation', step: 8 },
  ],
  steps: [
    {
      short: 'It got slow',
      chapter: 'problem',
      title: 'Slow after a release',
      body: [
        'Release v1.42 of `search-api` went out this morning. Since then p99 latency has risen from 40 ms to 380 ms and CPU from 45% to 88%. Nothing else changed: same traffic, same database load.',
        'The team starts guessing. "It\'s the new JSON library." "It\'s the database." Each guess costs a day to try. Instead of guessing, we will ask the running program where its time goes.',
      ],
      callout: { kind: 'insight', text: 'Intuition about performance is wrong surprisingly often, even for experienced engineers. A profile turns an argument into a measurement.' },
      metrics: { p99: 380, cpu: 88, alloc: 900000000, gc: 22 },
      scene: service(0.88, [{ text: 'CPU 88%', tone: 'red', icon: 'alert' }, { text: 'p99 380 ms', tone: 'red' }], { state: 'hot' }),
    },
    {
      short: 'Pick a profile',
      chapter: 'technique',
      title: 'Symptom first, then the profile',
      body: [
        'Go ships several profiles, each answering one question. **CPU**: where is the processor busy? **Heap** (in use) and **allocs** (everything allocated since start): what holds memory, and what makes the garbage collector work? **Goroutine**: what is every goroutine doing right now? **Block** and **mutex**: where do goroutines wait on channels, locks and conditions?',
        'Match the symptom to the profile. High CPU: CPU profile. Memory growing: heap. GC eating CPU: allocs. Goroutine count climbing or requests hanging: goroutine profile. Slow but CPU idle: block, mutex, or an **execution trace**, which records scheduling, syscalls and GC pauses over time.',
      ],
      callout: { kind: 'tip', text: 'Look at the dashboards first: CPU, memory, GC share, goroutine count and latency together usually point at the right profile in a minute.' },
      changes: ['+ Symptom → profile map', '~ CPU 88% and GC 22%: start with CPU, then allocs'],
      metrics: { p99: 380, cpu: 88, alloc: 900000000, gc: 22 },
      predict: {
        question: 'Latency doubled but CPU is flat at 20%. Will a CPU profile show you the cause?',
        hint: 'A CPU profile samples goroutines that are running on a CPU.',
      },
      scene: service(0.88, [{ text: 'CPU 88%', tone: 'red', icon: 'alert' }, { text: 'GC 22%', tone: 'amber' }, { text: 'goroutines 410', tone: 'gray' }], { state: 'hot' }),
    },
    {
      short: 'Admin port',
      chapter: 'technique',
      title: 'Turn on pprof, privately',
      body: [
        'Importing `net/http/pprof` registers handlers under `/debug/pprof/` on `http.DefaultServeMux`. Serve that mux on a separate **admin port** bound to localhost or a private network, and give the public API its own mux. Profiles reveal code paths, and anyone who can request a 30-second CPU profile can make you spend CPU on it.',
        'Block and mutex profiles are off by default because they cost a little on every event. Turn them on at a sampled rate when you need them, with `runtime.SetBlockProfileRate` and `runtime.SetMutexProfileFraction`.',
      ],
      callout: { kind: 'warn', text: 'Never expose `/debug/pprof` on a public listener. Reach the admin port through a VPN, a bastion or `kubectl port-forward`.' },
      changes: ['+ Admin listener on localhost:6060', '+ pprof handlers on the admin mux only', '~ Public API keeps its own mux'],
      metrics: { p99: 380, cpu: 88, alloc: 900000000, gc: 22 },
      scene: service(0.88, [{ text: 'CPU 88%', tone: 'red', icon: 'alert' }, { text: 'admin :6060', icon: 'lock' }], { admin: true, state: 'hot' }),
      go: {
        code: `import (
	"log"
	"net/http"
	_ "net/http/pprof" // registers /debug/pprof/* on http.DefaultServeMux
)

func main() {
	go func() {
		// Admin listener: loopback only, never the public port.
		log.Println(http.ListenAndServe("localhost:6060", nil))
	}()

	api := http.NewServeMux() // the public mux has no pprof handlers
	api.HandleFunc("GET /search", search)
	log.Fatal(http.ListenAndServe(":8080", api))
}`,
        caption: 'Passing `nil` serves `http.DefaultServeMux`, where the blank import put the pprof handlers. The public server uses its own `ServeMux`, so it never exposes them.',
        lesson: 'l6-pprof-live',
      },
    },
    {
      short: 'Flame graph',
      chapter: 'technique',
      title: 'Read the CPU profile',
      body: [
        'Run `go tool pprof -http=:8081 \'http://localhost:6060/debug/pprof/profile?seconds=30\'` during real traffic. The profiler samples the running goroutines\' stacks about 100 times a second and opens a browser view. In the **flame graph**, width is the share of samples: wide boxes are where CPU time goes, and children sit under their callers.',
        'One plateau stands out: `snippet`, new in v1.42, is 46% of all samples. Under it, `runtime.mallocgc` and string concatenation dominate, and the GC\'s background workers take another 15% elsewhere. The new code builds each search-result snippet with `s += "**" + w + "** "` in a loop over every word.',
      ],
      callout: { kind: 'tip', text: 'Use the `top` view sorted by **cum** (time in a function and everything it calls) to find the expensive subtree, and **flat** to find the leaf that actually burns cycles.' },
      changes: ['+ 30 s CPU profile under real traffic', '~ snippet() is 46% of samples', '~ Most of it: allocation and copying'],
      metrics: { p99: 380, cpu: 88, alloc: 900000000, gc: 22 },
      scene: service(0.88, [{ text: 'snippet 46%', tone: 'red', icon: 'search' }, { text: 'mallocgc 18%', tone: 'amber' }, { text: 'GC workers 15%', tone: 'amber' }], { admin: true, state: 'hot' }),
    },
    {
      short: 'Allocations',
      chapter: 'technique',
      title: 'Follow the bytes',
      body: [
        'A big `mallocgc` share means the code allocates too much. Ask the **allocs** profile, weighted by bytes: `go tool pprof -sample_index=alloc_space http://localhost:6060/debug/pprof/allocs`. `snippet` allocated 71% of all bytes. Each `+=` builds a brand-new string and copies everything so far, so a 400-word snippet copies its prefix 400 times: the work grows with the square of its length.',
        'The heap profile has two views. **inuse_space** is memory still live now: use it to find leaks and growth. **alloc_space** is everything allocated since the program started, even if already freed: use it to find GC pressure. Here memory in use is flat; the problem is churn.',
      ],
      callout: { kind: 'insight', text: 'Allocation costs twice: once to allocate, and again later when the garbage collector has to find and free it.' },
      changes: ['+ Allocation profile by bytes', '~ snippet() 71% of allocated bytes', '~ In-use memory flat: churn, not a leak'],
      metrics: { p99: 380, cpu: 88, alloc: 900000000, gc: 22 },
      predict: {
        question: 'Memory in use is flat at 300 MB, but the GC uses 22% of CPU. Will the in-use heap view or the allocated-bytes view show the culprit?',
        hint: 'Garbage that is freed quickly never shows up as memory in use.',
      },
      scene: service(0.88, [{ text: 'snippet 71% bytes', tone: 'red', icon: 'layers' }, { text: 'in use: flat', tone: 'gray' }], { admin: true, state: 'hot' }),
    },
    {
      short: 'Fix it',
      chapter: 'solution',
      title: 'Fix the hot path',
      body: [
        'Replace repeated concatenation with a `strings.Builder` that grows once and appends in place. The output is identical; the work is now linear in the snippet length.',
        'We fix only what the profile pointed at. The new JSON library everyone suspected is 3% of samples, so we leave it alone. After the deploy, CPU drops to 41%, the allocation rate falls by about 85% and p99 returns to 95 ms.',
      ],
      callout: { kind: 'tip', text: 'Other common allocation fixes: preallocate slices with `make([]T, 0, n)`, reuse buffers (carefully) with `sync.Pool`, avoid converting between `[]byte` and `string` in loops, and compile regular expressions once at package level.' },
      changes: ['~ s += … → strings.Builder', '~ CPU 88% → 41%', '~ Allocated 900 MB/s → 120 MB/s', '~ p99 380 → 95 ms'],
      metrics: { p99: 95, cpu: 41, alloc: 120000000, gc: 4 },
      scene: service(0.41, [{ text: 'CPU 41%', tone: 'green' }, { text: 'GC 4%', tone: 'green' }], { admin: true }),
      go: {
        code: `// Before: s += "**" + w + "** " copied the whole snippet for every word.
func snippet(words []string, terms map[string]bool) string {
	var b strings.Builder
	b.Grow(len(words) * 8) // rough size guess: one allocation, not hundreds
	for i, w := range words {
		if i > 0 {
			b.WriteByte(' ')
		}
		if terms[strings.ToLower(w)] {
			b.WriteString("**")
			b.WriteString(w)
			b.WriteString("**")
		} else {
			b.WriteString(w)
		}
	}
	return b.String()
}`,
        caption: '`strings.Builder` appends into one growing buffer and `String()` returns it without another copy. `Grow` with a rough estimate avoids most of the re-allocations as the buffer grows.',
        lesson: 'l6-allocation-reducing',
      },
    },
    {
      short: 'Prove it',
      chapter: 'technique',
      title: 'Prove it with a benchmark',
      body: [
        'A faster dashboard after a deploy is encouraging, but traffic changes every hour. Prove the fix in isolation: a benchmark with realistic input, run ten times before and ten times after, compared with `benchstat` (from `golang.org/x/perf`), which reports the change and whether it is statistically meaningful.',
        'Ours reports roughly 48 µs → 6 µs per call and about 820 → 3 allocations per call (illustrative). Commit the benchmark with the fix, so the next person who touches `snippet` can see if they bring the problem back.',
      ],
      callout: { kind: 'warn', text: 'Benchmark on a quiet machine with the same input both times, and use `-count` so noise shows up as variance instead of as a fake speed-up.' },
      changes: ['+ BenchmarkSnippet with a real document', '+ 10 runs before, 10 after', '~ benchstat: ~8× faster, allocations ~820 → 3'],
      metrics: { p99: 95, cpu: 41, alloc: 120000000, gc: 4 },
      scene: {
        entities: {
          you: you({ sub: 'go test -bench', x: -3, y: 8 }),
          ci: { kind: 'ci', x: -11, y: 8, label: 'CI', sub: 'benchmarks on PRs', state: 'new', tags: [{ text: 'benchstat', icon: 'gauge' }] },
          api: api(0.41, { tags: [{ text: '6 µs/op', tone: 'green' }, { text: '3 allocs/op', tone: 'green' }] }),
          clients: clients(),
          db: db(),
        },
        links: { ...baseLinks(), yc: { from: 'you', to: 'ci' } },
        flows: [{ route: ['ca'], rate: 2, back: true }, { route: ['ad'], rate: 0.8, back: true }, { route: ['yc'], kind: 'write', rate: 0.6 }],
      },
      go: {
        code: `func BenchmarkSnippet(b *testing.B) {
	words := strings.Fields(sampleDoc) // a realistic 400-word document
	terms := map[string]bool{"latency": true, "goroutine": true}
	b.ReportAllocs()
	for b.Loop() {
		snippet(words, terms)
	}
}

// go test -run='^$' -bench=Snippet -count=10 > old.txt   (before the fix)
// go test -run='^$' -bench=Snippet -count=10 > new.txt   (after the fix)
// benchstat old.txt new.txt`,
        caption: '`b.Loop` (Go 1.24+) runs the body enough times for a stable measurement and keeps setup outside the timed part. `ReportAllocs` adds bytes and allocations per operation to the output.',
        lesson: 'l3-benchmarks-compare',
      },
    },
    {
      short: 'Waiting',
      chapter: 'case',
      title: 'Slow, but not busy',
      body: [
        'A week later p99 is still 95 ms at peak while CPU sits at 41%, and the flame graph has no wide box left. The time is going somewhere the CPU profile cannot see: **waiting**. The goroutine profile (`/debug/pprof/goroutine?debug=2` prints every stack) shows 300 goroutines parked in `sync.(*Mutex).Lock`, all inside `resultCache.Get`.',
        'With mutex profiling switched on, the mutex profile confirms it: one global lock around a map, held while each entry is *built*, including a database call. Fix: build the value outside the lock and hold it only to read or store the map entry. p99 falls to 48 ms. For waits that are not locks (scheduling delays, syscalls, GC pauses), record a few seconds of execution trace and open it with `go tool trace`.',
      ],
      callout: { kind: 'insight', text: 'CPU profiles show work. Goroutine, block, mutex profiles and traces show waiting. Latency is the sum of both.' },
      changes: ['+ Mutex profiling at a sampled rate', '~ 300 goroutines waiting on one lock', '~ Fix: no I/O while holding the lock', '~ Next: p99 95 → 48 ms'],
      metrics: { p99: 95, cpu: 41, alloc: 120000000, gc: 4 },
      predict: {
        question: 'CPU is at 41% and the flame graph is flat, yet p99 is 95 ms. Where would you look next?',
        hint: 'A goroutine that is waiting is not on a CPU, so the CPU profiler never samples it.',
      },
      scene: {
        entities: {
          clients: clients(),
          api: api(0.41, { tags: [{ text: 'goroutines 640', tone: 'amber', icon: 'go' }] }),
          g1: { kind: 'goroutine', x: 3, y: -6, label: 'handler', state: 'slow', tags: [{ text: 'Lock()', tone: 'amber', icon: 'hourglass' }] },
          g2: { kind: 'goroutine', x: 3, y: 0, label: 'handler', state: 'slow', tags: [{ text: 'Lock()', tone: 'amber', icon: 'hourglass' }] },
          g3: { kind: 'goroutine', x: 3, y: 6, label: 'handler', tags: [{ text: 'holds lock + DB call', tone: 'red', icon: 'lock' }] },
          mu: { kind: 'mutex', x: 10, y: 0, label: 'resultCache.mu', go: 'sync.Mutex', state: 'hot', tags: [{ text: '300 waiting', tone: 'red', icon: 'users' }] },
          you: you(),
        },
        links: {
          ca: { from: 'clients', to: 'api' },
          a1: { from: 'api', to: 'g1' },
          a2: { from: 'api', to: 'g2' },
          a3: { from: 'api', to: 'g3' },
          m1: { from: 'g1', to: 'mu' },
          m2: { from: 'g2', to: 'mu' },
          m3: { from: 'g3', to: 'mu' },
          ...adminLink,
        },
        flows: [
          { route: ['ca', ['a1', 'a2', 'a3']], pick: 'rr', rate: 2.4, back: true },
          { route: [['m1', 'm2']], pick: 'rr', kind: 'slow', rate: 1.2, speed: 0.4 },
          { route: ['m3'], rate: 0.5, back: true },
          { route: ['ya'], kind: 'heavy', rate: 0.4, back: true },
        ],
      },
    },
    {
      short: 'Continuous',
      chapter: 'technique',
      title: 'Profile all the time',
      body: [
        'We found v1.42\'s problem only after users felt it. **Continuous profiling** collects short, low-rate profiles from every instance all day and stores them by service, version and time. Open-source tools such as Pyroscope and Parca and the major cloud providers\' profilers do this; their overhead is usually small, often around a percent or two of CPU, but measure it for your service.',
        'Then a regression is one query away: compare v1.41 with v1.42 as a **diff**, which `go tool pprof -diff_base=old.pprof new.pprof` also does locally. The `snippet` plateau would have been the first red box. You also get the profile from 3 a.m. last Tuesday, when nobody was awake to run pprof.',
      ],
      callout: { kind: 'tip', text: 'Label profiles with the version and instance. A profile you cannot tie to a release is much less useful.' },
      changes: ['+ Continuous profiler on every instance', '+ Profiles stored by version', '~ Regressions found by diffing versions'],
      metrics: { p99: 48, cpu: 38, alloc: 120000000, gc: 4 },
      scene: {
        entities: {
          clients: clients(),
          api: api(0.38, { sub: 'Go service, v1.44', tags: healthyTags }),
          db: db(),
          prof: profiler({ state: 'new', tags: [{ text: 'diff v1.41 → v1.42', icon: 'split' }] }),
          you: you({ sub: 'reads diffs' }),
        },
        links: { ...baseLinks(), ap: { from: 'api', to: 'prof', style: 'dashed' }, yp: { from: 'you', to: 'prof' } },
        flows: [
          { route: ['ca'], rate: 3, back: true },
          { route: ['ad'], rate: 1, back: true },
          { route: ['ap'], kind: 'write', rate: 0.8 },
          { route: ['yp'], rate: 0.4, back: true },
        ],
      },
    },
    {
      short: 'PGO',
      chapter: 'technique',
      title: 'Let the compiler use the profile',
      body: [
        'Since Go 1.21 the compiler supports **profile-guided optimisation**. Save a representative CPU profile from production as `default.pgo` in the main package\'s directory, commit it, and `go build` uses it automatically (the default is `-pgo=auto`). The compiler then inlines hot calls more aggressively and can turn hot interface calls into direct ones.',
        'Gains are typically in the single-digit to low double-digit percent range of CPU, at the cost of somewhat longer builds. A slightly old profile still helps, so refreshing it every few releases is enough. Merge profiles from several instances with `go tool pprof -proto a.pprof b.pprof > default.pgo`.',
      ],
      callout: { kind: 'warn', text: 'PGO polishes code that is already reasonable. It will never rescue an algorithm that does quadratic work, like the old `snippet`.' },
      changes: ['+ default.pgo from production', '~ CI builds with PGO automatically', '~ CPU 38% → 35%'],
      metrics: { p99: 45, cpu: 35, alloc: 120000000, gc: 4 },
      scene: {
        entities: {
          clients: clients(),
          api: api(0.35, { sub: 'built with PGO', tags: [{ text: 'CPU 35%', tone: 'green' }] }),
          db: db(),
          prof: profiler(),
          ci: { kind: 'ci', x: -11, y: 8, label: 'CI build', sub: 'default.pgo committed', state: 'new', tags: [{ text: '-pgo=auto', icon: 'zap' }] },
        },
        links: { ...baseLinks(), ap: { from: 'api', to: 'prof', style: 'dashed' }, pc: { from: 'prof', to: 'ci', via: [[6, 12], [-11, 12]] }, cpi: { from: 'ci', to: 'api' } },
        flows: [
          { route: ['ca'], rate: 3, back: true },
          { route: ['ad'], rate: 1, back: true },
          { route: ['ap'], kind: 'write', rate: 0.6 },
          { route: ['pc', 'cpi'], kind: 'heavy', rate: 0.3 },
        ],
      },
    },
    {
      short: 'Recap',
      chapter: 'recap',
      title: 'Recap',
      body: [
        'Start from the symptom and pick the matching profile: CPU for busy, allocs for GC pressure, heap for growth, goroutine, block, mutex and traces for waiting. Expose pprof only on a private admin port. Read the flame graph for wide plateaus, fix only what the profile shows, and prove the fix with a benchmark and `benchstat`.',
        'Keep profiling continuously so regressions show up as a diff between versions, and feed a production profile back into the compiler with PGO. To find out how much load the faster service can now take, see **Load Testing & Capacity Planning**.',
      ],
      metrics: { p99: 45, cpu: 35, alloc: 120000000, gc: 4 },
      scene: service(0.35, [{ text: 'CPU 35%', tone: 'green' }, { text: 'p99 45 ms', tone: 'green' }], { admin: true }),
    },
  ],
  lessons: ['l6-cpu-profiling', 'l6-memory-profiling', 'l6-pprof-tool', 'l6-pprof-live', 'l6-optimization-pgo', 'l3-benchmarks-compare'],
  goTakeaway:
    'In Go, profiling is built in: a blank import of `net/http/pprof` on a private admin listener gives you CPU, heap, allocs, goroutine, block and mutex profiles from a live service, and `go tool pprof` reads them. The usual fixes for what profiles find are plain Go: `strings.Builder` and preallocated slices instead of repeated appends and concatenation, work done outside a `sync.Mutex` instead of under it, and values that stay on the stack. Every fix comes with a `testing.B` benchmark using `b.Loop` and `b.ReportAllocs`, compared with `benchstat`, and a production profile committed as `default.pgo` lets the compiler optimise the paths that matter.',
  modelNote: 'A conceptual model: percentages, latencies, allocation rates and benchmark results are illustrative, not measurements of a real service. Profiler overheads and PGO gains vary by program; measure your own. Packet rates are slowed down so you can follow them.',
  thinking: {
    model: 'Performance work is a loop: observe a symptom, pick the profile that answers it, find the widest part of the picture, change one thing, and prove the change with a benchmark. Time is either spent working (CPU profile) or waiting (goroutine, block, mutex, trace), and you need to know which before you look.',
    questions: [
      'What exactly got worse, since when, and did a deploy, config change or traffic change happen then?',
      'Is the time spent working or waiting: is CPU high, or is CPU low while latency is high?',
      'Is memory growing (a leak: heap in use) or churning (GC pressure: bytes allocated)?',
      'What is the widest box in the profile, and is it code we own and changed recently?',
      'How will I prove the fix: which benchmark or production number should move, and by how much?',
    ],
    approach: [
      'Read the dashboards together (CPU, GC share, memory, goroutines, latency) and write down the symptom.',
      'Capture the matching profile from production under real traffic, through a private admin port.',
      'Find the widest plateau by cumulative time or bytes, then read the code at that spot.',
      'Make one change, add or update a benchmark, and compare before and after with benchstat.',
      'Deploy, confirm the production numbers moved, and keep continuous profiles to catch the next regression.',
    ],
    rulesOfThumb: [
      'Optimise the top one or two boxes in the profile; a 3% function is rarely worth touching.',
      'High GC share usually means too many allocations, not too little memory; check alloc_space before raising GOGC or GOMEMLIMIT.',
      'Low CPU with high latency means waiting: reach for goroutine, block and mutex profiles or a trace, not the CPU profile.',
      'Never do I/O while holding a mutex; build the value first, then lock briefly to publish it.',
    ],
    misconceptions: [
      { myth: 'I know which part is slow; profiling is for when I am stuck.', reality: 'The real hot spot is often somewhere nobody suspected. Profile first and the guessing rounds disappear.' },
      { myth: 'A CPU profile shows where all the latency goes.', reality: 'It only samples goroutines running on a CPU. Time spent blocked on locks, channels, the network or the database is invisible to it.' },
      { myth: 'Profiling in production is too risky.', reality: 'Sampled CPU and heap profiles are designed to run in production with low overhead; the real risk is exposing the endpoint publicly, so keep it on a private port.' },
    ],
    models: ['measure-before-optimizing', 'change-one-thing', 'find-the-bottleneck'],
  },
}
