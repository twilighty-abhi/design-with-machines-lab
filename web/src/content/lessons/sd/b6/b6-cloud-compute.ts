import type { Lesson } from '../../../../types/content.ts'
import { fence, md } from './md.ts'

const exampleCode = `package main

import (
	"fmt"
	"math"
)

// Hypothetical round prices, for illustration only. Real prices differ by
// provider, region and date: always use the provider's pricing page.
const (
	hoursPerMonth = 730.0

	vmPerHour     = 0.05 // $ per VM-hour
	vmCapacityRPS = 500  // req/s one VM sustains at target utilization
	vmMinCount    = 2    // two VMs in two zones for availability

	fnPerMillion  = 0.20    // $ per 1M invocations
	fnPerGBSecond = 0.00002 // $ per GB-second of execution
	fnMemoryGB    = 0.5
	fnDurationSec = 0.050 // 50 ms average billed duration
)

func vmMonthly(rps float64) (cost float64, vms int) {
	vms = max(int(math.Ceil(rps/vmCapacityRPS)), vmMinCount)
	return float64(vms) * vmPerHour * hoursPerMonth, vms
}

func fnMonthly(rps float64) float64 {
	requests := rps * 3600 * hoursPerMonth
	perRequest := fnPerMillion/1e6 + fnPerGBSecond*fnMemoryGB*fnDurationSec
	return requests * perRequest
}

func main() {
	fmt.Printf("%7s %13s %10s\\n", "req/s", "VMs $/month", "fn $/month")
	for _, rps := range []float64{0.1, 1, 10, 100, 1000, 2000} {
		vm, n := vmMonthly(rps)
		fmt.Printf("%7g %9.2f (%d) %10.2f\\n", rps, vm, n, fnMonthly(rps))
	}
	floor, _ := vmMonthly(0)
	fmt.Printf("break-even: %.1f req/s sustained\\n", floor/fnMonthly(1))
}`

const simStarter = `package main

import (
	"fmt"
	"time"
)

// Simulate counts cold starts for a function platform where each instance
// serves one request at a time. arrivals are sorted offsets from the start.
// A request reuses any warm instance that is free at its arrival time;
// otherwise a new instance starts (a cold start) and is busy for
// coldStart+duration. A warm instance is busy for duration. An instance that
// has been idle for more than idleTimeout is reclaimed before it can be
// reused. peak is the largest number of instances alive at once.
func Simulate(arrivals []time.Duration, duration, coldStart, idleTimeout time.Duration) (cold, peak int) {
	// TODO: keep one "busy until" time per live instance.
	return 0, 0
}

func main() {
	ms := time.Millisecond
	fmt.Println(Simulate([]time.Duration{0, 0, 0, 100 * ms}, 50*ms, 300*ms, time.Minute))
}
`

const simSolution = `package main

import (
	"fmt"
	"time"
)

// Simulate counts cold starts for a function platform where each instance
// serves one request at a time. arrivals are sorted offsets from the start.
// A request reuses any warm instance that is free at its arrival time;
// otherwise a new instance starts (a cold start) and is busy for
// coldStart+duration. A warm instance is busy for duration. An instance that
// has been idle for more than idleTimeout is reclaimed before it can be
// reused. peak is the largest number of instances alive at once.
func Simulate(arrivals []time.Duration, duration, coldStart, idleTimeout time.Duration) (cold, peak int) {
	var busyUntil []time.Duration // one entry per live instance
	for _, t := range arrivals {
		// Reclaim instances idle for longer than idleTimeout.
		live := busyUntil[:0]
		for _, b := range busyUntil {
			if t-b <= idleTimeout {
				live = append(live, b)
			}
		}
		busyUntil = live

		reused := false
		for i, b := range busyUntil {
			if b <= t {
				busyUntil[i] = t + duration
				reused = true
				break
			}
		}
		if !reused {
			cold++
			busyUntil = append(busyUntil, t+coldStart+duration)
		}
		peak = max(peak, len(busyUntil))
	}
	return cold, peak
}

func main() {
	ms := time.Millisecond
	fmt.Println(Simulate([]time.Duration{0, 0, 0, 100 * ms}, 50*ms, 300*ms, time.Minute))
}
`

const simTest = `package main

import (
	"testing"
	"time"
)

const ms = time.Millisecond

func TestSimulate(t *testing.T) {
	tests := []struct {
		name               string
		arrivals           []time.Duration
		dur, cold, idle    time.Duration
		wantCold, wantPeak int
	}{
		{"sequential requests reuse one instance", []time.Duration{0, 100 * ms, 200 * ms, 300 * ms}, 50 * ms, 0, time.Second, 1, 1},
		{"simultaneous requests need one instance each", []time.Duration{0, 0, 0}, 50 * ms, 0, time.Second, 3, 3},
		{"a cold start keeps the first instance busy longer", []time.Duration{0, 100 * ms}, 50 * ms, 300 * ms, time.Second, 2, 2},
		{"an idle instance is reclaimed", []time.Duration{0, 2 * time.Second}, 50 * ms, 0, time.Second, 2, 1},
		{"idle for exactly the timeout is still warm", []time.Duration{0, 1050 * ms}, 50 * ms, 0, time.Second, 1, 1},
		{"burst then trickle", []time.Duration{0, 0, 10 * ms, 500 * ms, 510 * ms, 520 * ms}, 50 * ms, 0, time.Minute, 3, 3},
		{"no requests", nil, 50 * ms, 0, time.Second, 0, 0},
	}
	for _, tt := range tests {
		cold, peak := Simulate(tt.arrivals, tt.dur, tt.cold, tt.idle)
		if cold != tt.wantCold || peak != tt.wantPeak {
			t.Errorf("%s: Simulate = (%d, %d), want (%d, %d)", tt.name, cold, peak, tt.wantCold, tt.wantPeak)
		}
	}
}
`

export const lesson: Lesson = {
  id: 'b6-cloud-compute',
  moduleId: 'b6-m7-cloud-building-blocks',
  title: 'Compute: VMs, containers and serverless',
  minutes: 14,
  glossary: ['sd-serverless', 'sd-cold-start', 'sd-container', 'sd-autoscaling'],
  objectives: [
    'Place VMs, managed containers and serverless functions on a spectrum of control versus operational effort',
    'Explain cold starts and the per-instance concurrency model, and estimate instance counts with Little\'s law',
    'Compare always-on and pay-per-request pricing and find the break-even load for a workload',
    'Choose a compute model for a Go service or job and state what it costs you',
  ],
  skills: ['cloud', 'scalability'],
  intro: md(
    "Every cloud sells the same thing three ways. A **virtual machine** rents you a slice of a physical server by the second or hour: you get a kernel and an OS image and run whatever you like. **Managed containers** (ECS/Fargate, Cloud Run, Azure Container Apps, or your own Kubernetes cluster on managed nodes) run your image and hide the machines. **Serverless functions** (AWS Lambda, Cloud Run functions, Azure Functions) run a handler per event and bill per request and per millisecond of execution.",
    "The [containers lesson](/lesson/b6-cloud-containers) compared the three on isolation and packaging. This lesson looks at what decides the bill and the latency in production: **how capacity is added** (whole VMs, container instances, one environment per concurrent request), **what a cold start costs**, and **where per-request pricing crosses always-on pricing**. Go is a good fit for all three: one static binary starts in milliseconds and needs little memory.",
  ),
  analogy: md(
    "Getting to work: a **VM** is owning a car. You pay for it whether it moves or not, you do the maintenance, and it is ready the moment you sit in it. **Managed containers** are a leased car with servicing included: still yours all day, less upkeep. **Serverless** is a taxi: you pay only per trip, nothing when you stay home, but sometimes you wait for one to arrive (the cold start), and if you commute 50 km every day, taxis cost far more than the car.",
  ),
  visual: {
    spec: { kind: 'scale', props: { scenario: 'horizontal-scaling' } },
    caption: md(
      "Simulation (model). Stateless Go servers behind a load balancer scale out almost linearly until a shared tier (the database) saturates. Every compute model scales this way; they differ in the **unit** you add (a VM, a container instance, a function environment), how fast a new unit is ready, and how you are billed for it. Add servers and watch where the bottleneck moves: no compute choice removes a database bottleneck.",
    ),
  },
  moreVisuals: [
    {
      spec: { kind: 'net', props: { scenario: 'latency-numbers' } },
      caption: md(
        "Model, using the widely shared ~2012 latency figures. A cold start is dominated by pulling code, starting a runtime and running your initialisation: work measured in tens to hundreds of milliseconds, the same order as many network round trips. For a request that otherwise takes 5 ms, one cold start is a very visible tail-latency event.",
      ),
    },
  ],
  internals: md(
    "### The spectrum",
    "- **VMs** (EC2, Compute Engine, Azure VMs): you choose the instance type (vCPUs, memory), the OS image and the disk. Capacity is added a whole VM at a time, typically through an autoscaling group that boots from an image; boot plus your startup is usually tens of seconds to minutes. You patch the OS. Billing is per second or hour of the VM being **on**, regardless of load.\n- **Managed containers**: you supply an image, CPU/memory per instance and scaling bounds. The platform schedules instances onto machines you never see. A new instance needs an image pull and your process start: seconds, often less for a small Go image. Billing is per instance-second (vCPU and memory), sometimes only while handling requests.\n- **Functions**: you supply a handler. The platform creates an **execution environment** on demand, runs your initialisation once, then reuses the environment for later invocations until it is reclaimed after a period of idleness. Billing is per invocation plus **GB-seconds** (memory × billed duration).",
    "### Concurrency per instance is the hidden variable",
    "AWS Lambda runs **one request at a time per execution environment**: 100 concurrent requests need 100 environments (Lambda concurrency docs). Cloud Run and most container platforms let one instance serve many requests at once (Cloud Run's per-instance concurrency is configurable; see its docs for the default and maximum). Go's `net/http` serves each request on its own goroutine, so a single Go instance can comfortably hold hundreds of concurrent I/O-bound requests.",
    "**Little's law** turns this into numbers: requests in flight = arrival rate × latency. At 200 req/s and 250 ms, 50 requests are in flight. With concurrency 1 you need 50 environments; with concurrency 80, one instance (CPU permitting). If a dependency slows to 2.5 s, in-flight requests jump to 500, and a concurrency-1 platform tries to start 450 more environments: scaling follows **latency**, not just traffic.",
    "### Cold starts",
    "A cold start is everything that happens before the first request on a new unit: allocate the sandbox, fetch the code or image, start the runtime, run your `main` initialisation (config, TLS, DB pool). Go keeps the runtime part small (no JIT, no class loading), so **your own init usually dominates**: an eager connection to three services is slower than the Go runtime start. Mitigations: keep init lean and lazy; keep a minimum number of warm instances (Cloud Run min instances, Lambda provisioned concurrency), which you pay for whether or not they serve traffic; keep images small.",
    "### Pricing shapes",
    "- **Always-on** (VMs, provisioned containers): cost is a step function of capacity, flat with load until you add the next unit. Commitments (reserved/savings plans) and interruptible **spot** capacity (reclaimed with short notice) change the rate, not the shape.\n- **Per-request**: cost is linear in requests × duration × memory, and zero at zero traffic.\n- Linear eventually crosses flat. The crossing point is the **break-even load**, and it moves with request duration: halving latency halves the GB-second bill.",
  ),
  deepDive: md(
    "### What actually runs your Go function",
    "On AWS Lambda, Go uses an OS-only runtime: you build a Linux binary named `bootstrap` and the `github.com/aws/aws-lambda-go` library implements the runtime API loop that fetches events and posts results (Lambda Go handler docs). Everything in `main` before `lambda.Start(handler)` runs **once per execution environment**, which is where clients and pools belong. Because the environment can be frozen between invocations, background goroutines do not run while it is idle: do not rely on a ticker to flush metrics.",
    fence(`package main

import (
	"context"

	"github.com/aws/aws-lambda-go/lambda"
)

type Event struct{ ID string }

var store *Store // created once per execution environment

func handler(ctx context.Context, ev Event) (string, error) {
	return store.Lookup(ctx, ev.ID)
}

func main() {
	store = mustOpenStore() // init: runs during the cold start only
	lambda.Start(handler)
}`),
    "### Scaling granularity and headroom",
    "A VM autoscaler adds capacity in coarse steps and reacts in minutes, so you keep headroom (for example target 50 to 60% CPU) to absorb spikes while new VMs boot. Functions add capacity per concurrent request in sub-second steps, so they need little headroom but are subject to account- and region-level **concurrency limits** and scale-up rate limits; a sudden 10× spike can be throttled. Containers sit in between. Headroom is a cost you pay in idle capacity; throttling is a cost you pay in errors.",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Mixing compute models in one system',
        design: {
          nodes: [
            { id: 'client', kind: 'client', label: 'Users', x: 70, y: 260 },
            { id: 'cdn', kind: 'cdn', label: 'CDN', x: 210, y: 260, config: { serves: 'static assets, cached GETs' } },
            { id: 'lb', kind: 'load-balancer', label: 'Regional load balancer', x: 370, y: 260, config: { zones: 'eu-west-1a, eu-west-1b' } },
            { id: 'api', kind: 'go-service', label: 'api (managed containers)', x: 560, y: 180, replicas: 4, config: { compute: 'containers, 2 per zone', zones: 'a, b', concurrency: 'many requests per instance', minInstances: 2 } },
            { id: 'batch', kind: 'go-service', label: 'nightly report (VM, spot)', x: 560, y: 470, config: { compute: 'spot VM, checkpointing', zone: 'any' } },
            { id: 'thumb', kind: 'worker', label: 'thumbnailer (function)', x: 840, y: 470, config: { compute: 'serverless function', trigger: 'object created', concurrency: '1 per environment' } },
            { id: 'db', kind: 'postgres', label: 'Managed PostgreSQL', x: 840, y: 120, replicas: 2, config: { primary: 'zone a', standby: 'zone b' } },
            { id: 's3', kind: 'object-storage', label: 'Object storage', x: 840, y: 300, config: { scope: 'regional (multi-zone)' } },
          ],
          edges: [
            { id: 'e1', from: 'client', to: 'cdn', protocol: 'https' },
            { id: 'e2', from: 'cdn', to: 'lb', protocol: 'https', label: 'cache misses' },
            { id: 'e3', from: 'lb', to: 'api', protocol: 'http' },
            { id: 'e4', from: 'api', to: 'db', protocol: 'sql' },
            { id: 'e5', from: 'api', to: 's3', protocol: 's3', label: 'upload original' },
            { id: 'e6', from: 's3', to: 'thumb', protocol: 'https', async: true, label: 'event notification' },
            { id: 'e7', from: 'thumb', to: 's3', protocol: 's3', label: 'write thumbnail' },
            { id: 'e8', from: 'batch', to: 'db', protocol: 'sql', label: 'read replica' },
          ],
          flows: [
            {
              id: 'f1',
              name: 'Upload a photo',
              steps: [
                { edge: 'e1' },
                { edge: 'e2', note: 'Uploads are never cached; the CDN forwards them.' },
                { edge: 'e3', note: 'Steady API traffic: always-on containers are cheapest and have no cold starts.' },
                { edge: 'e5', note: 'The original goes to object storage, not the container disk.' },
                { edge: 'e6', note: 'Spiky, bursty work: a function scales per upload and costs nothing when idle.' },
                { edge: 'e7' },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "One system, three compute models, each where its pricing and scaling shape fits: steady request traffic on containers spread over two zones, bursty event-driven work on functions, interruptible batch work on cheap spot capacity that can resume from a checkpoint. The data stays in managed services shared by all three.",
    ),
  },
  tradeoffs: md(
    "### Choosing per workload",
    "- **Steady, high request rate, latency-sensitive API**: always-on containers (or VMs). Per-request pricing is linear and loses at sustained load; there are no cold starts in the hot path.\n- **Spiky or low average traffic, idle most of the day**: functions or scale-to-zero containers. Paying for two idle VMs around the clock costs more than a few thousand invocations.\n- **Long-running or stateful processes** (WebSocket hubs, stream consumers holding partitions, jobs over the platform's execution-time limit): VMs or containers. Functions have a maximum duration (15 minutes on Lambda) and are frozen between invocations.\n- **Interruptible batch**: spot/preemptible VMs, if the job checkpoints. Spot capacity is reclaimed with a short warning (see the AWS and Google Cloud spot docs).\n- **Special hardware or kernel needs** (GPUs, kernel modules, huge memory): VMs.",
    "### The cost of each extreme",
    "Running everything on VMs buys control and predictable latency with idle capacity and patching work. Running everything on functions buys zero idle cost with cold starts, concurrency limits, per-invocation fees at scale and platform-specific glue that is harder to test locally. Managed containers are a common middle: the same OCI image you test locally, scale to zero if wanted, many requests per instance. None is cheapest at every load; compute the break-even for your traffic.",
  ),
  example: {
    runnable: true,
    code: exampleCode,
    expectedOutput: `  req/s   VMs $/month fn $/month
    0.1     73.00 (2)       0.18
      1     73.00 (2)       1.84
     10     73.00 (2)      18.40
    100     73.00 (2)     183.96
   1000     73.00 (2)    1839.60
   2000    146.00 (4)    3679.20
break-even: 39.7 req/s sustained`,
  },
  walkthrough: [
    { lines: [8, 21], text: "**Hypothetical** round prices, not any provider's real list price. The point is the shape of the curves; plug in your provider's real numbers and your measured request duration to make a decision." },
    { lines: [23, 26], text: "Always-on cost is a step function: enough VMs for the load at the target utilization, but never fewer than two (one per zone) for availability. Below 1,000 req/s the bill is flat." },
    { lines: [28, 32], text: "Per-request cost is linear: requests per month × (invocation fee + memory × duration × GB-second price). Duration matters as much as traffic: a 100 ms handler costs about 1.7× a 50 ms one here (the GB-second part doubles; the per-invocation fee does not)." },
    { lines: [34, 39], text: "At 0.1 req/s (about 260,000 requests a month) functions cost cents while the VMs cost the same as at 1,000 req/s. At 1,000 req/s functions cost 25× more." },
    { lines: [40, 41], text: "Break-even is the flat floor divided by the per-req/s slope: about 40 req/s **sustained**. Real traffic has daily peaks and quiet nights, so compare monthly request totals, not peak rates." },
  ],
  failureExperiment: {
    spec: { kind: 'scale', props: { scenario: 'horizontal-scaling' } },
    instructions: md(
      "**In the simulation:** set the load to 450 req/s and keep adding servers. Past the point where the database saturates, more compute does nothing. Moving the same code from VMs to functions would not change that: functions scale out even faster and can open more database connections than the database accepts. This is why function-based systems put a connection pooler or proxy in front of relational databases.",
      "**In the Go example (real execution):**",
      "1. Change `fnDurationSec` to `0.200` (a slow dependency) and re-run. Break-even falls from about 40 to about 13 req/s: on per-request pricing, latency is money.\n2. Change `vmMinCount` to `1` and re-run. The VM floor halves and break-even halves, but you now have a single point of failure in one zone. The cheapest configuration is often the one that has not been tested against a zone outage.\n3. In the exercise below, run `Simulate` with a burst of 100 simultaneous arrivals and concurrency 1: every one is a cold start. That is the latency spike a function-based API shows during a traffic surge.",
    ),
  },
  production: md(
    "- **Measure, then model**: take p50 duration and monthly request counts from metrics, not from guesses, and include data transfer, load balancer hours and NAT/egress, which often outweigh compute.\n- **Right-size**: an oversized VM or function memory setting is paid for every second. For functions, memory often also scales CPU, so the cheapest setting is not always the smallest; measure.\n- **Cold-start budget**: track init duration separately from handler duration. Keep Go `main` lean: create clients once but connect lazily; avoid fetching large config at start.\n- **Limits**: know your account's concurrency quotas, the function timeout and payload limits, and the container platform's maximum instances. Set a maximum on purpose so a runaway loop cannot scale your bill or your database connections without bound.\n- **Portability**: building a standard OCI image keeps you able to move between VMs, Kubernetes and managed container platforms (several of which also run container images as functions).",
  ),
  mistakes: [
    {
      title: 'Opening clients inside the function handler',
      wrong: `func handler(ctx context.Context, ev Event) (string, error) {
	db, err := sql.Open("pgx", os.Getenv("DATABASE_URL"))
	if err != nil {
		return "", err
	}
	defer db.Close()
	return lookup(ctx, db, ev.ID)
}`,
      right: `var db *sql.DB

func handler(ctx context.Context, ev Event) (string, error) {
	return lookup(ctx, db, ev.ID)
}

func main() {
	var err error
	db, err = sql.Open("pgx", os.Getenv("DATABASE_URL"))
	if err != nil {
		log.Fatal(err)
	}
	db.SetMaxOpenConns(2) // one request at a time per environment
	lambda.Start(handler)
}`,
      explanation: "Execution environments are reused across invocations, so per-invocation setup throws away the pool and pays the TCP + TLS + auth handshake on every request. Create clients in `main` (once per environment). Also cap the pool: with one request per environment, 500 environments × a default unlimited pool can exhaust the database's connection limit.",
    },
    {
      title: 'Comparing peak rates instead of monthly totals',
      explanation: "\"We peak at 300 req/s, so functions are too expensive\" ignores that the same service may average 5 req/s overnight. Per-request pricing follows the area under the traffic curve; always-on pricing follows the peak (plus headroom). Compute both from a real month of traffic.",
    },
    {
      title: 'Treating the function filesystem or memory as durable',
      explanation: "A function's `/tmp` and global variables survive between invocations on a warm environment, which makes caching tempting and correctness bugs likely: the next request may land on a different environment, and environments disappear without warning. Use them only as a cache that can be rebuilt; keep state in a database or object storage.",
    },
  ],
  bestPractices: [
    "Choose compute per workload: always-on containers for steady APIs, functions for spiky event-driven work, spot VMs for checkpointed batch.",
    "Estimate instances with Little's law (in-flight = rate × latency) and remember that slow dependencies multiply the instances you need.",
    "Do expensive initialisation once per instance (in `main`), lazily where possible, and track cold-start duration as its own metric.",
    "Set explicit maximum instances or concurrency so scaling cannot overwhelm downstream databases or your budget.",
    "Build a standard OCI image even for serverless where supported, to keep the option of moving between platforms.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: "Little's law: how many instances does each configuration need?",
      code: `package main

import (
	"fmt"
	"math"
)

func instances(rps, latencySec float64, concurrency int) int {
	inFlight := rps * latencySec // Little's law: L = λW
	return int(math.Ceil(inFlight / float64(concurrency)))
}

func main() {
	fmt.Println(instances(200, 0.25, 1))  // one request per instance
	fmt.Println(instances(200, 0.25, 80)) // up to 80 per instance
	fmt.Println(instances(200, 2.5, 80))  // a slow dependency
}`,
      answer: `50
1
7`,
      explanation: "In flight = 200 × 0.25 = 50 requests. With one request per instance you need 50 instances; with up to 80 per instance, one. When latency grows to 2.5 s, 500 requests are in flight and even the high-concurrency platform needs 7 instances. Scaling follows latency as well as traffic.",
    },
    {
      kind: 'mcq',
      prompt: "A Go API handles a steady 800 req/s, 24 hours a day, with a 30 ms p50. Which compute model is most likely cheapest?",
      options: [
        'Serverless functions, because they scale per request',
        'Always-on containers or VMs sized for the load',
        'Spot VMs with no fallback capacity',
        'It is always the same; only operational effort differs',
      ],
      answer: 1,
      explanation: "At high sustained load, linear per-request pricing crosses the flat always-on cost; containers or VMs win. Spot capacity can be reclaimed at short notice, so an API needs on-demand capacity as a base. Costs genuinely differ by load shape, so the last option is wrong.",
    },
    {
      kind: 'findbug',
      prompt: "This Lambda function's p99 latency is high and the database reports thousands of short-lived connections. Which line is the problem?",
      code: `var db *sql.DB

func handler(ctx context.Context, ev Event) (string, error) {
	db, err := sql.Open("pgx", os.Getenv("DATABASE_URL"))
	if err != nil {
		return "", err
	}
	defer db.Close()
	return lookup(ctx, db, ev.ID)
}

func main() {
	lambda.Start(handler)
}`,
      bugLines: [4],
      explanation: "Line 4 creates a fresh pool on every invocation (and `:=` shadows the package-level `db`, so it is never reused). Every request pays a new connection. Open the pool once in `main` before `lambda.Start`; the execution environment, and the pool, are reused by later invocations.",
    },
    {
      kind: 'mcq',
      prompt: "What does provisioned concurrency (Lambda) or a minimum instance count (Cloud Run) trade?",
      options: [
        'Lower cold-start latency for paying for idle capacity',
        'Higher durability for lower availability',
        'Unlimited concurrency for a longer timeout',
        'Nothing: it is free and should always be on',
      ],
      answer: 0,
      explanation: "Pre-initialised instances remove cold starts for the traffic they cover, and you pay for them whether or not requests arrive. It moves part of the bill back toward the always-on shape.",
    },
  ],
  exercises: [
    {
      id: 'b6-compute-ex1',
      title: 'Simulate cold starts',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "Model a function platform that runs **one request per instance**. Implement `Simulate(arrivals, duration, coldStart, idleTimeout)`, returning the number of cold starts and the peak number of live instances.",
        "- `arrivals` are sorted offsets from time zero.\n- At each arrival, first reclaim every instance that has been idle for **more than** `idleTimeout` (an instance is idle from its busy-until time).\n- Reuse any remaining instance whose busy-until time is at or before the arrival; it becomes busy for `duration`.\n- Otherwise start a new instance: that is a cold start, and it is busy for `coldStart + duration`.\n- `peak` is the maximum number of live instances after handling any arrival.",
        "No real time passes: the simulation is pure arithmetic on `time.Duration` values, so the tests are deterministic.",
      ),
      starter: simStarter,
      solution: simSolution,
      hints: [
        "Keep a `[]time.Duration` of busy-until times, one per live instance.",
        "Reclaim first: keep only instances with `t - busyUntil <= idleTimeout` (filter in place with `live := busy[:0]`).",
        "Then look for one with `busyUntil <= t`; if none, append `t + coldStart + duration` and count a cold start.",
      ],
      check: { type: 'test', testCode: simTest },
      expectedOutputDescription: "`go test` passes `TestSimulate` (sequential reuse, bursts, cold-start occupancy, idle reclaim and the exact-timeout edge).",
    },
  ],
  realWorld: md(
    "- **Per-environment concurrency**: AWS documents that each Lambda execution environment processes one request at a time and that concurrency is the number of in-flight requests; provisioned concurrency pre-initialises environments (Lambda developer guide). Cloud Run documents per-instance request concurrency and minimum instances for avoiding cold starts.\n- **Execution environment lifecycle**: the Lambda runtime environment docs describe the init phase, reuse of environments between invocations, and freezing while idle, which is why initialisation belongs outside the handler.\n- **Spot capacity**: AWS and Google Cloud both document spot instances as discounted capacity that can be reclaimed with short notice, suited to fault-tolerant and batch workloads.\n- The general pattern of steady APIs on containers plus event-driven functions for bursty side work is common across vendors' reference architectures; the right split is a cost and latency calculation, not a rule.",
  ),
  goConnection: {
    lessons: ['l4-processes-threads', 'l4-goroutine-blocking', 'l5-net-http-server-config', 'l5-connection-pooling', 'l7-container-runtime-tuning'],
    note: md(
      "Go's goroutine-per-request `net/http` model is why one Go container instance can carry high request concurrency cheaply, which matters most on platforms that bill per instance. The connection-pooling lesson explains the `database/sql` pool you must size per instance (tiny for one-request-per-environment functions), and runtime tuning covers `GOMAXPROCS`/`GOMEMLIMIT` for whatever CPU and memory the platform gives you. The exercise is plain slice manipulation on `time.Duration` values.",
    ),
  },
  summary: [
    'VMs, managed containers and functions trade control and predictable latency against operational effort and idle cost.',
    'Capacity units differ: whole VMs (minutes), container instances (seconds), one function environment per concurrent request (sub-second, with cold starts).',
    "Little's law (in flight = rate × latency) gives instance counts; slow dependencies multiply them.",
    'Always-on pricing is a step function, per-request pricing is linear; the break-even load depends on request duration and traffic shape.',
    'Initialise once per instance, cap pools and maximum instances, and measure cold starts separately.',
  ],
  furtherReading: [
    { title: 'AWS Lambda: understanding concurrency', url: 'https://docs.aws.amazon.com/lambda/latest/dg/lambda-concurrency.html', kind: 'official' },
    { title: 'AWS Lambda execution environment lifecycle', url: 'https://docs.aws.amazon.com/lambda/latest/dg/lambda-runtime-environment.html', kind: 'official' },
    { title: 'AWS Lambda: define a function handler in Go', url: 'https://docs.aws.amazon.com/lambda/latest/dg/golang-handler.html', kind: 'official' },
    { title: 'Cloud Run: maximum concurrent requests per instance', url: 'https://cloud.google.com/run/docs/about-concurrency', kind: 'official' },
    { title: 'Cloud Run: about instance autoscaling', url: 'https://cloud.google.com/run/docs/about-instance-autoscaling', kind: 'official' },
    { title: 'Amazon EC2 Spot Instances', url: 'https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/using-spot-instances.html', kind: 'official' },
  ],
  thinking: {
    model:
      'VMs, containers and functions are the same trade at different points: how much of the machine you rent, how long you keep it, and how fast you can get another. Ask what one unit of capacity is, how long it takes to add one, and what you pay while it sits idle.',
    questions: [
      'How spiky is the traffic, and how much does idle capacity cost?',
      'How many requests are in flight at peak (rate times latency), and how many instances does that need?',
      'Is cold-start latency acceptable for this path?',
      'Does the work need long runs, special hardware, or local state that a function cannot provide?',
      'What happens to downstream databases when instances scale to their maximum?',
    ],
    approach: [
      "Estimate in-flight requests with Little's law and convert to instances per compute model.",
      'Compare monthly cost across models for the real traffic shape, not peak rates alone.',
      'Pick the simplest model that meets latency and control needs.',
      'Initialize clients and pools once per instance, and cap max instances to protect dependencies.',
      'Measure cold starts separately from warm latency and decide whether to keep minimum instances warm.',
    ],
    rulesOfThumb: [
      'Steady, high traffic favours always-on instances; spiky, low traffic favours per-request pricing.',
      'Slow dependencies multiply the instances you need; fixing latency is a cost lever.',
      'Function memory and disk are scratch space, not storage.',
      "Cap concurrency at the database's connection limit, not at the platform's maximum.",
    ],
    misconceptions: [
      {
        myth: 'Serverless is always cheaper.',
        reality: 'Per-request pricing grows linearly; at steady high load, always-on instances are often cheaper.',
      },
      {
        myth: 'Functions do not need connection pooling.',
        reality: 'Each concurrent environment opens its own connections, so a burst can exhaust a database quickly.',
      },
    ],
    models: ['estimate-first', 'name-the-tradeoff', 'simplest-thing-then-evolve'],
  },
}
