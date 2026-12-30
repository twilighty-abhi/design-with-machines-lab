import type { Lesson } from '../../../../types/content.ts'
import { md } from '../b2/md.ts'

export const lesson: Lesson = {
  id: 'b8-method-estimation-drills',
  moduleId: 'b8-m1-method',
  title: 'Estimation drills',
  minutes: 16,
  glossary: ['sd-back-of-envelope', 'sd-littles-law', 'sd-throughput', 'sd-headroom'],
  objectives: [
    'Go from daily active users and actions per user to average and peak QPS in under a minute',
    'Estimate storage per year, egress bandwidth in bits per second, memory and fleet size, with every assumption stated',
    'Keep units straight: decimal prefixes, bytes vs bits, per day vs per second',
    'Turn each number into a design decision, and know which number to recheck first',
  ],
  skills: ['system-design', 'scalability'],
  intro: md(
    "The method lesson (`b8-sd-method`) showed *why* estimates come before boxes and arrows. This lesson is practice. Estimation is a skill like mental arithmetic: slow and error-prone the first few times, then fast once you have a handful of conversion facts and a fixed order of operations.",
    "Every drill below has the same shape: **state the assumptions, compute, sanity-check, decide.** You will practise the five numbers that come up in almost every design: requests per second (average and peak), storage per year, bandwidth, memory and the number of servers. The goal is not precision. A number within a factor of two or three is good enough if it lands on the right side of a decision, such as \"one database primary is fine\" or \"this needs a CDN\".",
  ),
  analogy: md(
    "A carpenter estimating a deck does not count every screw. They know roughly how many boards cover a square metre, how many screws per board, and add 10% for waste. The result is wrong by a few screws and right about whether to buy one box or five. System estimates work the same way: a few memorised ratios, multiplied in a fixed order, accurate enough to choose the right size of box.",
  ),
  visual: {
    spec: { kind: 'scale', props: { scenario: 'custom' } },
    caption: md(
      "Check an estimate against a model. Set the arrival rate to your peak QPS, give the servers the per-request work you assumed, and see which tier the analytic table says saturates first. If the simulation disagrees with your back-of-the-envelope server count, one of your assumptions (usually per-server capacity or the cache hit rate) is off. This is a queueing-model simulation with documented assumptions, not a benchmark.",
    ),
  },
  moreVisuals: [
    {
      spec: { kind: 'net', props: { scenario: 'latency-numbers' } },
      caption: md(
        "Latency budgets are estimates too. A request with a 200 ms budget can afford several same-datacenter round trips but only one or two cross-continent ones. These are order-of-magnitude reference values, not measurements of particular hardware.",
      ),
    },
  ],
  internals: md(
    "### Facts worth memorising",
    "- **Seconds per day:** 86,400, about **10^5**. The shortcut overestimates the denominator by about 16%, so shortcut QPS comes out about 14% low. Fine for decisions; say so if the number is near a threshold.\n- **Per month:** about 2.5 × 10^6 s. **Per year:** about 3 × 10^7 s.\n- **Decimal prefixes:** K = 10^3, M = 10^6, G = 10^9, T = 10^12, P = 10^15. Use them throughout. Binary units (KiB, MiB) matter for RAM sizing at the last step, not in estimates.\n- **Bits vs bytes:** network links are quoted in **bits** per second; storage in **bytes**. Multiply bytes by 8. 125 MB/s is 1 Gbit/s.\n- **Typical payload sizes** (assumptions you should state, not facts): a short text record 100 B–1 KB; a JSON API response 1–10 KB; a compressed photo 100 KB–2 MB; a minute of HD video tens of MB.",
    "### The order of operations",
    "1. **Writes per day** = DAU × writes per user per day.\n2. **Average write QPS** = writes per day ÷ 86,400.\n3. **Peak QPS** = average × peak factor. A diurnal consumer app is often 2–5×; spiky events (a sale, a match) can be far higher. State it.\n4. **Read QPS** = write QPS × read:write ratio (or reads per user per day ÷ 86,400 if you know it directly).\n5. **Storage per year** = writes per day × bytes per write × 365, then × replication factor and × years of retention.\n6. **Egress** = peak read QPS × response bytes × 8 bits.\n7. **Memory** for a cache = hot items × bytes per item; for connections = concurrent connections × bytes per connection.\n8. **Servers** = peak QPS ÷ (measured per-server QPS × target utilization), rounded up, plus spares for failures and deploys.",
    "### Sanity checks",
    "- **Order of magnitude against something known.** Does your answer imply every user on Earth posting hourly? Then an input is wrong.\n- **Units in names.** `StoragePerYear` in bytes, `EgressBitsPerSec` in bits. Most estimation errors are unit errors: a forgotten × 8, a per-minute number used as per-second, or 1,024 mixed with 1,000.\n- **Which input dominates?** If doubling one assumption doubles the answer and you are unsure of it, that is the assumption to validate first.",
  ),
  deepDive: md(
    "### Three drills, done by hand",
    "These match the Go example below, so you can check your arithmetic.",
    "**Drill 1: text posts.** 100M DAU, 2 posts per user per day, 1 KB per post, 50 reads per write, 10 KB per read response (a page of posts), peak factor 3.",
    "- Writes: 2 × 10^8 per day ÷ 10^5 ≈ 2,000/s (exact: 2,315/s). Peak ≈ 7,000/s.\n- Reads: 50 × 7,000 ≈ 350,000/s at peak. **Decision:** the read path dominates by 50×; cache timelines and replicate reads.\n- Storage: 2 × 10^8 × 1 KB × 365 ≈ 73 TB/year for one copy, about 220 TB with three replicas. **Decision:** more than one database node will hold; plan partitioning.\n- Egress: 350,000/s × 10 KB × 8 ≈ 28 Gbit/s. **Decision:** spread across many servers and regions.",
    "**Drill 2: chat messages.** 50M DAU, 40 messages per user per day, 200 B each, each message read about once, peak factor 5 (evenings).",
    "- Writes: 2 × 10^9 per day ≈ 23,000/s; peak ≈ 115,000/s. **Decision:** writes, not reads, are the hard part; choose a write-optimised store partitioned by conversation.\n- Storage: 2 × 10^9 × 200 B × 365 ≈ 146 TB/year.\n- Memory for connections: if 10% of DAU are online at peak, that is 5M concurrent WebSockets. At an *assumed* 20 KB per connection for buffers and state, about 100 GB of RAM across the gateway fleet. **Decision:** connection gateways are a separate, horizontally scaled tier.",
    "**Drill 3: photo uploads.** 10M DAU, 1 upload per user per day, 2 MB per photo, 20 views per upload, 200 KB per view (a resized variant), peak factor 2.",
    "- Writes: 10^7 per day ≈ 116/s; peak ≈ 230/s. Small.\n- Storage: 10^7 × 2 MB × 365 ≈ 7.3 PB/year before replication. **Decision:** object storage, not a database; lifecycle rules for old originals.\n- Egress: 4,600 views/s × 200 KB × 8 ≈ 7.4 Gbit/s. **Decision:** a CDN in front of the bucket.",
    "Notice that each drill's \"hard part\" is different: reads in drill 1, writes and connections in drill 2, bytes in drill 3. That is the real output of estimation.",
    "### Fleet size, honestly",
    "Per-server capacity is the least trustworthy input. Nobody can tell you how many requests per second \"a server\" handles without knowing what each request does. In a design discussion state the number you assume, and say it will be replaced by a load-test result. Then add headroom: run at about 60–70% utilization at peak, and add enough spares to lose a zone or roll a deploy (N+1 or N+2).",
  ),
  tradeoffs: md(
    "- **Precision vs speed.** Rounding to one significant figure lets you do the arithmetic in your head and keep the conversation moving. Compute precisely only when a number sits near a threshold that changes the design (for example, close to what one primary can write).\n- **Average vs peak vs worst case.** Sizing for average guarantees overload at peak; sizing for a once-a-year spike wastes money the rest of the year. Size for the expected daily peak plus headroom, and handle rarer spikes with autoscaling, queues or load shedding.\n- **Top-down vs bottom-up.** Top-down (DAU × actions) is fast and good for new systems. Bottom-up (measure a real server, count real records) is slower and more accurate. For an existing system, use bottom-up numbers whenever you have them.\n- **Estimating vs measuring.** An estimate is a hypothesis. Once a prototype exists, a load test beats any amount of arithmetic.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"math"
)

const secondsPerDay = 86_400 // ≈ 10^5 for mental math

// Drill holds the assumptions for one estimate. Each field is something
// you say out loud, so a reviewer can challenge it.
type Drill struct {
	Name          string
	DAU           float64 // daily active users
	WritesPerUser float64 // writes per user per day
	BytesPerWrite float64 // stored per write
	ReadsPerWrite float64 // read:write ratio
	ResponseBytes float64 // bytes sent per read
	PeakFactor    float64 // peak / average
	PerServerQPS  float64 // measured capacity of one server
}

type Result struct {
	WriteQPS, PeakWriteQPS, PeakReadQPS float64
	StoragePerYear                      float64 // bytes, one copy
	EgressBitsPerSec                    float64 // at peak
	Servers                             int     // at 70% target utilization
}

func Run(d Drill) Result {
	writesPerDay := d.DAU * d.WritesPerUser
	var r Result
	r.WriteQPS = writesPerDay / secondsPerDay
	r.PeakWriteQPS = r.WriteQPS * d.PeakFactor
	r.PeakReadQPS = r.PeakWriteQPS * d.ReadsPerWrite
	r.StoragePerYear = writesPerDay * d.BytesPerWrite * 365
	r.EgressBitsPerSec = r.PeakReadQPS * d.ResponseBytes * 8 // bytes -> bits
	r.Servers = int(math.Ceil((r.PeakWriteQPS + r.PeakReadQPS) / (d.PerServerQPS * 0.7)))
	return r
}

// si formats with decimal prefixes: 1 KB = 1000 B in estimates.
func si(x float64, unit string) string {
	p := []string{"", "K", "M", "G", "T", "P"}
	i := 0
	for x >= 1000 && i < len(p)-1 {
		x /= 1000
		i++
	}
	return fmt.Sprintf("%.1f %s%s", x, p[i], unit)
}

func main() {
	drills := []Drill{
		{"text posts", 100e6, 2, 1_000, 50, 10_000, 3, 2_000},
		{"chat messages", 50e6, 40, 200, 1, 200, 5, 5_000},
		{"photo uploads", 10e6, 1, 2e6, 20, 200e3, 2, 500},
	}
	for _, d := range drills {
		r := Run(d)
		fmt.Printf("== %s\\n", d.Name)
		fmt.Printf("writes: %s avg, %s peak\\n", si(r.WriteQPS, "/s"), si(r.PeakWriteQPS, "/s"))
		fmt.Printf("reads:  %s peak\\n", si(r.PeakReadQPS, "/s"))
		fmt.Printf("storage/year: %s   egress: %s   servers: %d\\n",
			si(r.StoragePerYear, "B"), si(r.EgressBitsPerSec, "bit/s"), r.Servers)
	}
	// The 10^5 shortcut: 100M users x 2 posts = 2x10^8/day -> ~2,000/s.
	fmt.Printf("shortcut %.0f/s vs exact %.0f/s\\n", 2e8/1e5, 2e8/secondsPerDay)
}`,
    expectedOutput: `== text posts
writes: 2.3 K/s avg, 6.9 K/s peak
reads:  347.2 K/s peak
storage/year: 73.0 TB   egress: 27.8 Gbit/s   servers: 253
== chat messages
writes: 23.1 K/s avg, 115.7 K/s peak
reads:  115.7 K/s peak
storage/year: 146.0 TB   egress: 185.2 Mbit/s   servers: 67
== photo uploads
writes: 115.7 /s avg, 231.5 /s peak
reads:  4.6 K/s peak
storage/year: 7.3 PB   egress: 7.4 Gbit/s   servers: 14
shortcut 2000/s vs exact 2315/s`,
  },
  walkthrough: [
    { lines: [10, 21], text: "Every assumption is a named field. When someone asks \"why 50 reads per write?\", you point at one line, change it and rerun." },
    { lines: [23, 28], text: "Results carry their units in their names and comments: `StoragePerYear` is bytes for one copy, `EgressBitsPerSec` is bits. That alone prevents most estimation bugs." },
    { lines: [30, 40], text: "`Run` follows the fixed order: writes per day, average QPS, peak, reads, storage, egress (× 8 for bits), then servers at 70% target utilization, rounded **up**." },
    { lines: [42, 51], text: "`si` prints decimal prefixes, which is what estimates use. Mixing 1,000 and 1,024 is a 2.4% error per prefix step; mixing bits and bytes is 8×." },
    { lines: [53, 66], text: "Three drills with very different shapes. Text posts are read-heavy (347K reads/s), chat is write-heavy (116K writes/s), photos are byte-heavy (7.3 PB/year, 7.4 Gbit/s)." },
    { lines: [67, 68], text: "The 10^5 shortcut gives 2,000/s against an exact 2,315/s: about 14% low, close enough unless the number sits right at a decision threshold." },
  ],
  failureExperiment: {
    spec: { kind: 'scale', props: { scenario: 'custom' } },
    instructions: md(
      "**Simulation: break your own estimate.**",
      "1. In the simulator, set the arrival rate to a peak you estimated and the server count from the formula. Note the utilization of each tier.\n2. Halve the per-request capacity of the app tier (as if your per-server QPS assumption was twice too optimistic). How many servers do you need now, and does latency explode before or after you add them?\n3. Lower the cache hit rate from 0.9 to 0.7. The database receives 3× as many misses. Which tier becomes the bottleneck?",
      "**Try it in Go:** in the example, change the photo drill's `PeakFactor` from 2 to 6 (a viral evening). Which outputs change and which do not? (Storage per year does not depend on the peak factor. Egress and servers scale with it.) Then change chat's `BytesPerWrite` from 200 to 2,000 to model attachments stored inline. Which decision changes?",
    ),
  },
  production: md(
    "- **Replace guesses with measurements** as soon as possible: per-server QPS from a load test, payload sizes from real logs, the peak factor from last month's traffic graph.\n- **Keep the estimate as code or a spreadsheet** in the design doc, with the assumptions at the top. When traffic doubles, rerun it instead of redoing the arithmetic from memory.\n- **Track the inputs as metrics** (DAU, writes per user, average object size). When a metric drifts far from the assumption, the capacity plan is out of date.\n- **Cost follows from the same numbers:** storage per year × price per GB-month, egress per month × price per GB. Estimate cost in the same pass; it often decides between designs.",
  ),
  mistakes: [
    {
      title: 'Bytes where bits were needed',
      wrong: `egress := peakQPS * responseBytes          // 5e9 "per second"
fmt.Println(egress/1e9, "Gbps")            // prints 5, the link needs 40`,
      right: `egressBits := peakQPS * responseBytes * 8
fmt.Println(egressBits/1e9, "Gbit/s")`,
      explanation: "Network capacity is sold in bits per second. Forgetting the × 8 undersizes links and NICs by 8×.",
    },
    {
      title: 'Averages without a peak',
      explanation: "\"2,000 writes/s\" is meaningless for sizing if evening traffic is 3× that. Always state the peak factor and size for peak plus headroom.",
    },
    {
      title: 'Forgetting replication and retention',
      explanation: "73 TB per year of raw data is about 220 TB per year with three replicas, and about 1 PB after five years of retention, before indexes and backups. Multiply them in, or say explicitly that you are leaving them out.",
    },
    {
      title: 'False precision',
      explanation: "\"We need 252.7 servers\" implies a precision the inputs do not have. Round, give a range if the inputs are uncertain, and spend the saved time on the decision the number drives.",
    },
  ],
  bestPractices: [
    "Write the assumptions first, as a list, before any arithmetic.",
    "Use decimal prefixes and powers of ten; keep the unit next to every number.",
    "Compute average, then peak, then reads, storage, bandwidth, memory and servers, in that order.",
    "After each number, say the decision it supports.",
    "Name the assumption the result is most sensitive to, and how you would measure it.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'Bandwidth and memory drills in Go. What does this print?',
      code: `package main

import "fmt"

func main() {
	peakReads := 20_000.0 // per second
	imageBytes := 250e3   // 250 KB per response

	bytesPerSec := peakReads * imageBytes
	fmt.Printf("%.0f GB/s\\n", bytesPerSec/1e9)
	fmt.Printf("%.0f Gbit/s\\n", bytesPerSec*8/1e9)

	conns := 2_000_000.0 // concurrent WebSocket connections
	perConn := 20e3      // 20 KB of buffers and state each (assumed)
	fmt.Printf("%.0f GB RAM\\n", conns*perConn/1e9)
}`,
      answer: `5 GB/s
40 Gbit/s
40 GB RAM`,
      explanation: "20,000 × 250 KB = 5 × 10^9 bytes/s = 5 GB/s, which is 40 Gbit/s on the wire. 2M connections × 20 KB = 4 × 10^10 bytes = 40 GB of RAM across the gateway fleet (with an assumed 20 KB per connection).",
    },
    {
      kind: 'mcq',
      prompt: 'An app has 20M DAU, each making 5 writes a day. Using the 10^5 seconds-per-day shortcut, what is the average write QPS?',
      options: ['about 100/s', 'about 1,000/s', 'about 10,000/s', 'about 100,000/s'],
      answer: 1,
      explanation: "20M × 5 = 10^8 writes per day; 10^8 ÷ 10^5 = 1,000/s (exact: about 1,157/s).",
    },
    {
      kind: 'mcq',
      prompt: 'Photo storage estimates come out at 7 PB per year while peak upload QPS is 230/s. What does that suggest?',
      options: [
        'Shard the relational database by user id immediately',
        'Store photo bytes in object storage, keep only metadata in the database, and put a CDN in front for reads',
        'Use a bigger single database server',
        'Compress photos to 1 KB each',
      ],
      answer: 1,
      explanation: "The request rate is small but the bytes are huge. That is the profile of object storage plus a metadata database, with a CDN to carry the read bandwidth.",
    },
    {
      kind: 'findbug',
      prompt: 'This helper should return average QPS from a daily count. Which line is wrong?',
      code: `func AvgQPS(perDay float64) float64 {
	const hours = 24
	const minutes = 60
	perHour := perDay / hours
	perMinute := perHour / minutes
	return perMinute
}`,
      bugLines: [6],
      explanation: "It returns requests per **minute**, 60× too high. It needs one more division by 60 seconds, or simply `perDay / 86400`. A unit test such as `AvgQPS(86400) == 1` catches it.",
    },
  ],
  exercises: [
    {
      id: 'b8-drills-compute',
      title: 'From DAU to QPS, peak and storage',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Implement the estimation helper used in every drill:",
        "- `Compute(a Assumptions) Estimate`: average actions per second (DAU × actions per user ÷ 86,400), peak QPS (average × `PeakFactor`) and bytes stored per year (one copy, 365 days).\n- `Gbps(bytesPerSec)`: convert **bytes** per second to **gigabits** per second (decimal, 8 bits per byte).",
        "The tests are table-driven with stated assumptions, the same way you would check a capacity plan.",
      ),
      starter: `package main

import "fmt"

const secondsPerDay = 86400

// Assumptions you state before estimating.
type Assumptions struct {
	DAU            float64 // daily active users
	ActionsPerUser float64 // actions (requests that write) per user per day
	BytesPerAction float64 // bytes stored per action
	PeakFactor     float64 // peak QPS / average QPS
}

type Estimate struct {
	QPS          float64 // average actions per second
	PeakQPS      float64 // QPS × PeakFactor
	BytesPerYear float64 // one copy, 365-day year
}

// Compute turns the assumptions into numbers.
func Compute(a Assumptions) Estimate {
	return Estimate{} // TODO
}

// Gbps converts a rate in BYTES per second to GIGABITS per second
// (decimal: 1 Gbit = 10^9 bits).
func Gbps(bytesPerSec float64) float64 {
	return 0 // TODO
}

func main() {
	e := Compute(Assumptions{DAU: 10e6, ActionsPerUser: 5, BytesPerAction: 1000, PeakFactor: 3})
	fmt.Printf("%.0f/s avg, %.0f/s peak, %.1f TB/year\\n", e.QPS, e.PeakQPS, e.BytesPerYear/1e12)
	fmt.Printf("%.1f Gbps\\n", Gbps(250e6))
}`,
      solution: `package main

import "fmt"

const secondsPerDay = 86400

// Assumptions you state before estimating.
type Assumptions struct {
	DAU            float64 // daily active users
	ActionsPerUser float64 // actions (requests that write) per user per day
	BytesPerAction float64 // bytes stored per action
	PeakFactor     float64 // peak QPS / average QPS
}

type Estimate struct {
	QPS          float64 // average actions per second
	PeakQPS      float64 // QPS × PeakFactor
	BytesPerYear float64 // one copy, 365-day year
}

// Compute turns the assumptions into numbers.
func Compute(a Assumptions) Estimate {
	perDay := a.DAU * a.ActionsPerUser
	qps := perDay / secondsPerDay
	return Estimate{
		QPS:          qps,
		PeakQPS:      qps * a.PeakFactor,
		BytesPerYear: perDay * a.BytesPerAction * 365,
	}
}

// Gbps converts a rate in BYTES per second to GIGABITS per second
// (decimal: 1 Gbit = 10^9 bits).
func Gbps(bytesPerSec float64) float64 {
	return bytesPerSec * 8 / 1e9
}

func main() {
	e := Compute(Assumptions{DAU: 10e6, ActionsPerUser: 5, BytesPerAction: 1000, PeakFactor: 3})
	fmt.Printf("%.0f/s avg, %.0f/s peak, %.1f TB/year\\n", e.QPS, e.PeakQPS, e.BytesPerYear/1e12)
	fmt.Printf("%.1f Gbps\\n", Gbps(250e6))
}`,
      hints: [
        "Actions per day = DAU × ActionsPerUser; divide by `secondsPerDay` for the average.",
        "The peak factor multiplies QPS only; storage per year does not depend on it.",
        "Gbps = bytes per second × 8 ÷ 10^9.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"math"
	"testing"
)

func near(got, want float64) bool {
	return math.Abs(got-want) <= 1e-9*math.Max(1, math.Abs(want))
}

func TestCompute(t *testing.T) {
	cases := []struct {
		name string
		a    Assumptions
		want Estimate
	}{
		{"one per second", Assumptions{DAU: 86400, ActionsPerUser: 1, BytesPerAction: 1, PeakFactor: 1},
			Estimate{QPS: 1, PeakQPS: 1, BytesPerYear: 86400 * 365}},
		{"10M users x 5 actions", Assumptions{DAU: 10e6, ActionsPerUser: 5, BytesPerAction: 1000, PeakFactor: 3},
			Estimate{QPS: 5e7 / 86400, PeakQPS: 3 * 5e7 / 86400, BytesPerYear: 5e7 * 1000 * 365}},
		{"peak factor applies to QPS only", Assumptions{DAU: 1e6, ActionsPerUser: 10, BytesPerAction: 200, PeakFactor: 10},
			Estimate{QPS: 1e7 / 86400, PeakQPS: 1e8 / 86400, BytesPerYear: 1e7 * 200 * 365}},
		{"no users", Assumptions{PeakFactor: 3}, Estimate{}},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			got := Compute(c.a)
			if !near(got.QPS, c.want.QPS) || !near(got.PeakQPS, c.want.PeakQPS) || !near(got.BytesPerYear, c.want.BytesPerYear) {
				t.Fatalf("Compute(%+v) = %+v, want %+v", c.a, got, c.want)
			}
		})
	}
}

func TestGbps(t *testing.T) {
	cases := []struct{ in, want float64 }{
		{125e6, 1}, // 125 MB/s is 1 Gbit/s
		{250e6, 2},
		{1e9, 8},
		{0, 0},
	}
	for _, c := range cases {
		if got := Gbps(c.in); !near(got, c.want) {
			t.Fatalf("Gbps(%v) = %v, want %v (remember: 8 bits per byte)", c.in, got, c.want)
		}
	}
}` },
      expectedOutputDescription: 'All table cases pass, including the bits-per-byte conversion.',
    },
  ],
  realWorld: md(
    "- The [System Design Primer](https://github.com/donnemartin/system-design-primer#back-of-the-envelope-calculations) collects the conversion facts and powers-of-two tables commonly used for these estimates.\n- The widely shared [latency numbers every programmer should know](https://gist.github.com/jboner/2841832) list (from Jeff Dean's and Peter Norvig's talks and writing) gives order-of-magnitude reference latencies. Treat them as relative scale, since absolute values change with hardware.\n- Google's SRE workbook chapter on [Non-Abstract Large System Design](https://sre.google/workbook/non-abstract-design/) walks a design from an idea to concrete machine counts, showing how estimates drive provisioning in practice.\n- Estimation of this kind is a [Fermi problem](https://en.wikipedia.org/wiki/Fermi_problem): multiply a few rough, independently estimated factors, and errors tend to partly cancel.",
  ),
  goConnection: {
    lessons: ['l3-table-tests', 'l2-structs', 'l3-testing-basics'],
    note: md(
      "An estimate in Go is a struct of assumptions, a pure function and a table-driven test. That makes \"what if\" questions cheap: add a row with the new assumptions and read the result. The pure-function shape (no clock, no I/O) is the same one you use for any logic you want to test exhaustively.",
    ),
  },
  summary: [
    'Memorise a few facts: 86,400 ≈ 10^5 seconds per day, decimal prefixes, 8 bits per byte.',
    'Follow a fixed order: writes/day, average QPS, peak, reads, storage, bandwidth, memory, servers.',
    'State every assumption and keep units in names.',
    'Each number exists to make a decision; say it.',
    'Replace guessed inputs (especially per-server capacity) with measurements as soon as you can.',
  ],
  furtherReading: [
    { title: 'System Design Primer: back-of-the-envelope calculations', url: 'https://github.com/donnemartin/system-design-primer#back-of-the-envelope-calculations', kind: 'repo' },
    { title: 'Latency numbers every programmer should know (gist)', url: 'https://gist.github.com/jboner/2841832', kind: 'repo' },
    { title: 'Google SRE workbook: Non-Abstract Large System Design', url: 'https://sre.google/workbook/non-abstract-design/', kind: 'book' },
    { title: "Little's law", url: 'https://en.wikipedia.org/wiki/Little%27s_law', kind: 'tutorial', note: 'Relates concurrency, throughput and latency: L = λW' },
  ],
  thinking: {
    model:
      'An estimate is a **chain of multiplications with the units written on every link**. You are not trying to be right; you are trying to find out which side of a decision line (one box or many, RAM or disk, CDN or not) the answer lands on, and which input would move it across.',
    questions: [
      'What decision is this number for, and where is the line (one primary, fits in RAM, needs a CDN)?',
      'What are the inputs: users, actions per user, object size, read-to-write ratio, retention, replication?',
      'Am I in bytes or bits, per day or per second, average or peak?',
      'Does the result pass a sanity check against something I know (a disk, a NIC, a known service)?',
      'Which assumption, if off by 10x, would flip the decision?',
    ],
    approach: [
      'Write assumptions down first with units in their names (`writesPerDay`, `bytesPerObject`).',
      'Go in a fixed order: writes per day, average QPS, peak, reads, storage per year, bandwidth, memory, servers.',
      'Round aggressively to powers of ten (a day is about 10^5 seconds) and carry the exponents.',
      'Multiply storage by replication and retention, and peak by a factor (often 2x to 10x) you can justify.',
      'Say the decision each number drives, then name the one input you would measure first.',
    ],
    rulesOfThumb: [
      'Network speeds are quoted in bits, storage in bytes: divide or multiply by 8 at that boundary every time.',
      'One significant figure is usually enough; three is false precision.',
      'If two estimates differ by less than 3x, they probably lead to the same design.',
      'Per-server capacity is the weakest input in most estimates; replace it with a load-test number as soon as you have one.',
    ],
    misconceptions: [
      {
        myth: 'A good estimate is close to the real number.',
        reality: 'A good estimate lands on the right side of the decision and makes its assumptions checkable; being 2x off is usually fine.',
      },
    ],
    models: ['estimate-first', 'first-principles-physics', 'find-the-bottleneck'],
  },
}
