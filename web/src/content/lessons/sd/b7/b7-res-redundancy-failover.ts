import type { Lesson } from '../../../../types/content.ts'
import { md } from '../b6/md.ts'

const exampleCode = `package main

import (
	"errors"
	"fmt"
	"time"
)

// Serial: every component must be up (the request passes through all of them).
func Serial(as ...float64) float64 {
	p := 1.0
	for _, a := range as {
		p *= a
	}
	return p
}

// Parallel: up if at least one replica is up (assumes independent failures).
func Parallel(as ...float64) float64 {
	down := 1.0
	for _, a := range as {
		down *= 1 - a
	}
	return 1 - down
}

func Downtime(a float64, period time.Duration) time.Duration {
	return time.Duration((1 - a) * float64(period)).Round(time.Second)
}

// Store accepts writes only from the newest leader epoch (a fencing token).
type Store struct{ epoch int }

var ErrStaleLeader = errors.New("rejected: stale epoch")

func (s *Store) Write(epoch int, v string) error {
	if epoch < s.epoch {
		return ErrStaleLeader
	}
	s.epoch = epoch
	return nil
}

func main() {
	month := 30 * 24 * time.Hour
	for _, a := range []float64{0.99, 0.999, 0.9999} {
		fmt.Printf("%.2f%% -> %v down per 30 days\\n", a*100, Downtime(a, month))
	}

	one := Serial(0.9999, 0.999, 0.999) // LB, app, database: all single
	fmt.Printf("single app + single DB: %.4f%%\\n", one*100)
	two := Serial(0.9999, Parallel(0.999, 0.999), Parallel(0.999, 0.999))
	fmt.Printf("2 apps + DB with standby: %.4f%%\\n", two*100)

	// Active-passive failover: promote after 3 consecutive failed health checks.
	checks := []bool{true, false, false, true, false, false, false}
	failed, epoch := 0, 1
	for i, ok := range checks {
		if ok {
			failed = 0
			continue
		}
		failed++
		if failed == 3 {
			epoch++
			fmt.Printf("check %d: 3 failures in a row -> promote standby, epoch %d\\n", i+1, epoch)
		}
	}

	st := &Store{}
	fmt.Println("new leader write:", st.Write(epoch, "x=2"))
	fmt.Println("old leader write:", st.Write(1, "x=1"))
}
`

const availStarter = `package main

import (
	"fmt"
	"time"
)

// Serial returns the availability of components that must ALL be up.
// With no components the result is 1 (nothing can fail).
func Serial(as ...float64) float64 {
	// TODO
	return 0
}

// Parallel returns the availability of redundant replicas where ANY one being
// up is enough, assuming independent failures. With no replicas the result is 0.
func Parallel(as ...float64) float64 {
	// TODO: think about the probability that ALL replicas are down.
	return 0
}

// AllowedDowntime returns how long a service may be down in period while still
// meeting availability target slo (e.g. 0.999).
func AllowedDowntime(slo float64, period time.Duration) time.Duration {
	// TODO
	return 0
}

func main() {
	fmt.Printf("%.6f %.6f %v\\n", Serial(0.99, 0.99), Parallel(0.99, 0.99), AllowedDowntime(0.999, 30*24*time.Hour))
}
`

const availSolution = `package main

import (
	"fmt"
	"time"
)

// Serial returns the availability of components that must ALL be up.
// With no components the result is 1 (nothing can fail).
func Serial(as ...float64) float64 {
	p := 1.0
	for _, a := range as {
		p *= a
	}
	return p
}

// Parallel returns the availability of redundant replicas where ANY one being
// up is enough, assuming independent failures. With no replicas the result is 0.
func Parallel(as ...float64) float64 {
	down := 1.0
	for _, a := range as {
		down *= 1 - a
	}
	return 1 - down
}

// AllowedDowntime returns how long a service may be down in period while still
// meeting availability target slo (e.g. 0.999).
func AllowedDowntime(slo float64, period time.Duration) time.Duration {
	return time.Duration((1 - slo) * float64(period))
}

func main() {
	fmt.Printf("%.6f %.6f %v\\n", Serial(0.99, 0.99), Parallel(0.99, 0.99), AllowedDowntime(0.999, 30*24*time.Hour))
}
`

const availTest = `package main

import (
	"math"
	"testing"
	"time"
)

func near(a, b float64) bool { return math.Abs(a-b) < 1e-9 }

func TestSerial(t *testing.T) {
	if got := Serial(0.99, 0.99); !near(got, 0.9801) {
		t.Fatalf("Serial(0.99, 0.99) = %v, want 0.9801", got)
	}
	if got := Serial(0.9999, 0.999, 0.999); !near(got, 0.9979011999) {
		t.Fatalf("Serial(0.9999, 0.999, 0.999) = %v, want 0.9979011999", got)
	}
	if got := Serial(); got != 1 {
		t.Fatalf("Serial() = %v, want 1", got)
	}
}

func TestParallel(t *testing.T) {
	if got := Parallel(0.99, 0.99); !near(got, 0.9999) {
		t.Fatalf("Parallel(0.99, 0.99) = %v, want 0.9999", got)
	}
	if got := Parallel(0.9, 0.9, 0.9); !near(got, 0.999) {
		t.Fatalf("Parallel(0.9, 0.9, 0.9) = %v, want 0.999", got)
	}
	if got := Parallel(); got != 0 {
		t.Fatalf("Parallel() = %v, want 0", got)
	}
}

func TestComposition(t *testing.T) {
	got := Serial(0.9999, Parallel(0.999, 0.999))
	if !near(got, 0.9999*(1-0.000001)) {
		t.Fatalf("LB + two app replicas = %v, want %v", got, 0.9999*(1-0.000001))
	}
}

func TestAllowedDowntime(t *testing.T) {
	month := 30 * 24 * time.Hour
	for _, tt := range []struct {
		slo  float64
		want time.Duration
	}{
		{0.99, 7*time.Hour + 12*time.Minute},
		{0.999, 43*time.Minute + 12*time.Second},
		{0.9999, 4*time.Minute + 19200*time.Millisecond},
	} {
		got := AllowedDowntime(tt.slo, month)
		if d := got - tt.want; d < -time.Second || d > time.Second {
			t.Errorf("AllowedDowntime(%v, 30d) = %v, want about %v", tt.slo, got, tt.want)
		}
	}
}
`

const failoverStarter = `package main

import (
	"errors"
	"fmt"
)

// Monitor watches the primary's health checks and decides when to fail over.
type Monitor struct {
	Threshold int // consecutive failed checks before promoting the standby
	Epoch     int // the current leader's epoch; starts at 1

	failed int
}

// Observe records one health check. It returns true exactly when this check
// triggers a failover: Threshold consecutive failures. A failover increments
// Epoch. A healthy check resets the streak; a streak that continues past the
// threshold must not trigger a second failover.
func (m *Monitor) Observe(healthy bool) bool {
	if healthy {
		return false
	}
	m.failed++
	if m.failed >= m.Threshold {
		m.Epoch++
		return true
	}
	return false
}

var ErrStaleEpoch = errors.New("stale epoch")

// Store is the shared state both leaders write to. It remembers the highest
// epoch it has seen and rejects writes that carry a lower one (fencing).
type Store struct {
	highest int
	data    map[string]string
}

func (s *Store) Write(epoch int, key, val string) error {
	if s.data == nil {
		s.data = map[string]string{}
	}
	s.data[key] = val
	return nil
}

func (s *Store) Get(key string) string { return s.data[key] }

func main() {
	m := &Monitor{Threshold: 3, Epoch: 1}
	for _, ok := range []bool{false, true, false, false, false, false} {
		fmt.Print(m.Observe(ok), " ")
	}
	fmt.Println("epoch", m.Epoch)
	s := &Store{}
	fmt.Println(s.Write(2, "x", "new"), s.Write(1, "x", "old"), s.Get("x"))
}
`

const failoverSolution = `package main

import (
	"errors"
	"fmt"
)

// Monitor watches the primary's health checks and decides when to fail over.
type Monitor struct {
	Threshold int // consecutive failed checks before promoting the standby
	Epoch     int // the current leader's epoch; starts at 1

	failed int
}

// Observe records one health check. It returns true exactly when this check
// triggers a failover: Threshold consecutive failures. A failover increments
// Epoch. A healthy check resets the streak; a streak that continues past the
// threshold must not trigger a second failover.
func (m *Monitor) Observe(healthy bool) bool {
	if healthy {
		m.failed = 0
		return false
	}
	m.failed++
	if m.failed == m.Threshold {
		m.Epoch++
		return true
	}
	return false
}

var ErrStaleEpoch = errors.New("stale epoch")

// Store is the shared state both leaders write to. It remembers the highest
// epoch it has seen and rejects writes that carry a lower one (fencing).
type Store struct {
	highest int
	data    map[string]string
}

func (s *Store) Write(epoch int, key, val string) error {
	if epoch < s.highest {
		return ErrStaleEpoch
	}
	s.highest = epoch
	if s.data == nil {
		s.data = map[string]string{}
	}
	s.data[key] = val
	return nil
}

func (s *Store) Get(key string) string { return s.data[key] }

func main() {
	m := &Monitor{Threshold: 3, Epoch: 1}
	for _, ok := range []bool{false, true, false, false, false, false} {
		fmt.Print(m.Observe(ok), " ")
	}
	fmt.Println("epoch", m.Epoch)
	s := &Store{}
	fmt.Println(s.Write(2, "x", "new"), s.Write(1, "x", "old"), s.Get("x"))
}
`

const failoverTest = `package main

import (
	"errors"
	"testing"
)

func run(m *Monitor, checks ...bool) (promotions int) {
	for _, ok := range checks {
		if m.Observe(ok) {
			promotions++
		}
	}
	return promotions
}

func TestSingleBlipDoesNotFailOver(t *testing.T) {
	m := &Monitor{Threshold: 3, Epoch: 1}
	if n := run(m, false, true, false, false, true, false, true); n != 0 {
		t.Fatalf("%d failovers for blips shorter than the threshold, want 0", n)
	}
	if m.Epoch != 1 {
		t.Fatalf("Epoch = %d, want 1", m.Epoch)
	}
}

func TestThresholdTriggersOnce(t *testing.T) {
	m := &Monitor{Threshold: 3, Epoch: 1}
	if n := run(m, false, false, false, false, false, false); n != 1 {
		t.Fatalf("%d failovers for one long outage, want exactly 1", n)
	}
	if m.Epoch != 2 {
		t.Fatalf("Epoch = %d, want 2", m.Epoch)
	}
}

func TestNewStreakCanFailOverAgain(t *testing.T) {
	m := &Monitor{Threshold: 2, Epoch: 1}
	if n := run(m, false, false, true, false, false); n != 2 {
		t.Fatalf("%d failovers, want 2 (one per streak)", n)
	}
	if m.Epoch != 3 {
		t.Fatalf("Epoch = %d, want 3", m.Epoch)
	}
}

func TestFencingRejectsOldLeader(t *testing.T) {
	s := &Store{}
	if err := s.Write(1, "x", "a"); err != nil {
		t.Fatalf("first write: %v", err)
	}
	if err := s.Write(2, "x", "b"); err != nil {
		t.Fatalf("write from newer epoch: %v", err)
	}
	err := s.Write(1, "x", "zombie")
	if !errors.Is(err, ErrStaleEpoch) {
		t.Fatalf("write from old epoch = %v, want ErrStaleEpoch", err)
	}
	if got := s.Get("x"); got != "b" {
		t.Fatalf("x = %q after a rejected write, want b", got)
	}
	if err := s.Write(2, "y", "c"); err != nil {
		t.Fatalf("second write from the current epoch: %v", err)
	}
}
`

export const lesson: Lesson = {
  id: 'b7-res-redundancy-failover',
  moduleId: 'b7-m1-resilience',
  title: 'Redundancy, failover and multi-region',
  minutes: 16,
  glossary: ['sd-failover', 'sd-active-passive', 'sd-active-active', 'sd-static-stability', 'sd-split-brain', 'sd-fencing-token', 'sd-availability-zone', 'sd-spof'],
  objectives: [
    'Find single points of failure in a design and remove them with redundancy',
    'Compute availability of serial and redundant components, and know the independence assumption behind the math',
    'Compare active-passive and active-active, and explain failure detection, promotion and fencing',
    'Choose between single-AZ, multi-AZ and multi-region deployments based on the cost of each extra nine',
  ],
  skills: ['reliability', 'distributed', 'cloud'],
  intro: md(
    "Timeouts, retries, breakers and bulkheads keep a failure from spreading. They do not help if the only copy of something is gone: one database server, one load balancer, one availability zone. **Redundancy** means having more than one of every component on the critical path, and **failover** is the act of moving work from a failed copy to a healthy one.",
    "Redundancy is not free and not automatic. Stateless services are easy to replicate behind a load balancer. Stateful ones (databases, queues, leaders of any kind) need replication, failure detection, promotion of a new primary and protection against two primaries at once. And every extra \"nine\" of availability costs more: a second zone, a second region, more replicas, and much more operational complexity.",
  ),
  analogy: md(
    "A hospital has a mains supply and a diesel generator (active-passive): the generator only runs when the mains fails, and it must be tested regularly or it will not start when needed. A two-engine aircraft flies on both engines all the time (active-active) and is designed so either one alone can land it, which means each engine is oversized for normal flight. Redundancy that is never tested, or that cannot carry the full load alone, only looks like redundancy.",
  ),
  visual: {
    spec: { kind: 'dist', props: { experiment: 'leader-follower' } },
    caption: md(
      "Simulation (model). A leader replicates writes to followers. Crash the leader: after a detection delay the failover monitor promotes the most up-to-date follower. With asynchronous replication, acknowledged writes that had not reached the new leader are lost; with synchronous replication nothing is lost, but a slow or failed follower stalls writes.",
    ),
  },
  internals: md(
    "### Single points of failure",
    "Walk every request path and ask \"if this one thing disappears, does the request fail?\" Typical SPOFs: a single database primary, a single load balancer or NAT gateway, one AZ, one DNS provider, one region, a shared config service, a certificate that expires everywhere at once, and people (the one engineer who knows how to restore backups).",
    "### Availability math",
    "- **Serial** (all must work): A = A₁ × A₂ × … A chain of 99.99% LB, 99.9% app and 99.9% DB gives about **99.79%**: worse than any single part.\n- **Parallel** (any one is enough): A = 1 − (1 − A₁)(1 − A₂)… Two 99.9% replicas give 99.9999%.\n- These formulas assume **independent** failures. Replicas in one rack, one zone, running the same buggy release or the same expired certificate fail together, and the real number is much lower. Correlated failure is why redundancy is spread across zones and why deployments are rolled out gradually.\n- Downtime budgets (30-day month): 99% ≈ 7 h 12 min, 99.9% ≈ 43 min, 99.99% ≈ 4.3 min, 99.999% ≈ 26 s. The SRE book's availability table lists these for several periods.",
    "### Active-passive vs active-active",
    "- **Active-passive (primary/standby)**: one copy serves; a standby (warm or hot) receives replicated state and takes over on failure. Simple consistency (one writer), but the standby's capacity is idle, failover takes time (detection + promotion + clients reconnecting), and data written to the primary but not yet replicated can be lost (asynchronous replication).\n- **Active-active**: all copies serve traffic. Stateless tiers do this trivially behind a load balancer. For writable state it requires partitioning (each key has one home) or multi-leader/leaderless replication with conflict resolution (Level B4). Each copy must have headroom to absorb the others' load when one fails (N+1 or N+2 capacity).",
    "### Failover mechanics",
    "1. **Detect**: health checks or heartbeats; declare failure after several consecutive misses, to avoid flapping on a single blip. Detection time is the larger part of failover time.\n2. **Decide**: one decider (a consensus-based system such as etcd or ZooKeeper, a cloud-managed control plane, or a quorum of monitors). Two independent watchdogs can each decide to promote a different standby.\n3. **Promote and fence**: give the new primary a higher **epoch** (term, generation, fencing token) and make the shared resources reject requests carrying an older one. A paused old primary that wakes up is then harmless (no **split brain**).\n4. **Redirect**: update DNS, a virtual IP, a service registry or the proxy's backend list; clients reconnect. DNS TTLs and client connection pools add delay.",
    "### Zones and regions",
    "Cloud providers offer **availability zones**: physically separate data centres in one region, with independent power and networking and low-latency links, so synchronous replication across zones is practical. **Regions** are far apart: they protect against regional disasters and regional control-plane outages, but cross-region latency (tens to hundreds of milliseconds) usually forces asynchronous replication, so a regional failover can lose recent writes (a non-zero RPO; see the disaster recovery lesson).",
  ),
  deepDive: md(
    "### Static stability",
    "The Amazon Builders' Library article \"Static stability using Availability Zones\" describes designing so that, when a zone fails, the remaining zones **already have** enough capacity and do not need to launch anything or call a control plane to recover. Pre-provisioning capacity in every zone costs money, but recovery then depends only on the data plane, which is simpler and more reliable than \"scale up during the incident\".",
    "### Cells",
    "Large services split their fleet into independent **cells** (complete copies of the stack serving a subset of customers). A bad deployment or poison request then affects one cell's customers, not all of them. It combines redundancy with the bulkhead idea from the previous lesson.",
    "### Fencing and leases",
    "A lock or lease with a timeout is not enough on its own: a process can pause (GC, VM migration) past its lease and keep writing. Martin Kleppmann's \"How to do distributed locking\" explains why the storage system must check a monotonically increasing fencing token. Raft terms and PostgreSQL timeline IDs play the same role in their systems.",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'One region, three availability zones',
        design: {
          nodes: [
            { id: 'client', kind: 'client', label: 'Users', x: 60, y: 300 },
            { id: 'dns', kind: 'dns', label: 'DNS (health-checked)', x: 200, y: 140 },
            { id: 'lb', kind: 'load-balancer', label: 'Regional LB (all AZs)', x: 250, y: 300, replicas: 3, config: { 'cross-zone': true } },
            { id: 'appA', kind: 'go-service', label: 'api (AZ a)', x: 470, y: 150, replicas: 2, config: { zone: 'a' } },
            { id: 'appB', kind: 'go-service', label: 'api (AZ b)', x: 470, y: 300, replicas: 2, config: { zone: 'b' } },
            { id: 'appC', kind: 'go-service', label: 'api (AZ c)', x: 470, y: 450, replicas: 2, config: { zone: 'c' } },
            { id: 'pg1', kind: 'postgres', label: 'Postgres primary (AZ a)', x: 760, y: 200, config: { zone: 'a', replication: 'synchronous to one standby' } },
            { id: 'pg2', kind: 'postgres', label: 'Postgres standby (AZ b)', x: 760, y: 400, config: { zone: 'b', role: 'hot standby, promoted on failure' } },
            { id: 'redis', kind: 'redis', label: 'Cache (replicated)', x: 760, y: 540, replicas: 3 },
            { id: 'mon', kind: 'monitoring', label: 'Failover controller + monitoring', x: 900, y: 300 },
          ],
          edges: [
            { id: 'e0', from: 'client', to: 'dns', protocol: 'udp' },
            { id: 'e1', from: 'client', to: 'lb', protocol: 'https' },
            { id: 'e2', from: 'lb', to: 'appA', protocol: 'http' },
            { id: 'e3', from: 'lb', to: 'appB', protocol: 'http' },
            { id: 'e4', from: 'lb', to: 'appC', protocol: 'http' },
            { id: 'e5', from: 'appA', to: 'pg1', protocol: 'sql' },
            { id: 'e6', from: 'appB', to: 'pg1', protocol: 'sql' },
            { id: 'e7', from: 'appC', to: 'pg1', protocol: 'sql' },
            { id: 'e8', from: 'pg1', to: 'pg2', protocol: 'tcp', async: false, label: 'WAL streaming' },
            { id: 'e9', from: 'appB', to: 'redis', protocol: 'redis' },
            { id: 'e10', from: 'mon', to: 'pg2', protocol: 'tcp', label: 'promote + new epoch' },
          ],
          flows: [
            {
              id: 'f1',
              name: 'AZ a fails',
              steps: [
                { edge: 'e1', note: 'The load balancer health checks mark AZ a targets unhealthy and stop routing to them.' },
                { edge: 'e3', note: 'AZ b and c already have capacity for the full load (static stability).' },
                { edge: 'e10', note: 'The primary in AZ a is unreachable: after several missed checks the controller promotes the standby and bumps the epoch.' },
                { edge: 'e6', note: 'Apps reconnect to the new primary (via a DNS name or proxy that now points to it).' },
                { edge: 'e6', reverse: true },
                { edge: 'e3', reverse: true },
                { edge: 'e1', reverse: true, note: 'Users see a short blip of errors or latency during detection and promotion, then normal service.' },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "Stateless API replicas in every zone behind a cross-zone load balancer; a database primary with a synchronous standby in another zone and a controller that promotes and fences. Each zone's API capacity must cover the load when another zone is lost. The diagram is a single region: it survives a zone failure, not a regional one.",
    ),
  },
  tradeoffs: md(
    "### Each nine costs more",
    "Going from one instance to several in one zone is cheap and removes most hardware SPOFs. Multi-AZ adds cross-zone traffic cost and a standby database, but is the common default for production. Multi-region roughly doubles infrastructure, adds cross-region data transfer, and forces hard choices about consistency (asynchronous replication and possible data loss on failover, or synchronous replication with a large latency cost). Choose based on the SLO and the business cost of downtime, not on \"more is better\".",
    "### Active-passive vs active-active",
    "Active-passive is simpler to reason about (one writer) and cheaper to build, but wastes standby capacity and has a failover gap; the standby path is also less exercised, so it may not work when needed. Active-active uses all capacity and has no failover step for stateless tiers, but writable state across sites needs partitioning or conflict resolution, and every site needs headroom to absorb a failed site's traffic.",
    "### Automatic vs manual failover",
    "Automatic failover is fast but can be triggered by a network partition or a slow node (a false positive), causing unnecessary data loss or split brain if fencing is weak. Manual failover is slow but deliberate. Common practice: automatic within a region (fast detection, proven tooling), human-approved for regional failover.",
  ),
  example: {
    runnable: true,
    code: exampleCode,
    expectedOutput: `99.00% -> 7h12m0s down per 30 days
99.90% -> 43m12s down per 30 days
99.99% -> 4m19s down per 30 days
single app + single DB: 99.7901%
2 apps + DB with standby: 99.9898%
check 7: 3 failures in a row -> promote standby, epoch 2
new leader write: <nil>
old leader write: rejected: stale epoch`,
  },
  walkthrough: [
    { lines: [9, 25], text: "Two composition rules. **Serial**: multiply availabilities (every hop must work). **Parallel**: the system is down only if **every** replica is down, so multiply the unavailabilities and subtract from 1. Parallel assumes failures are independent." },
    { lines: [27, 29], text: "Allowed downtime is the unavailable fraction of the period, rounded to whole seconds for display." },
    { lines: [31, 42], text: "A **fencing** check: the store remembers the highest epoch it has seen and rejects any write carrying an older one." },
    { lines: [45, 48], text: "The downtime table for a 30-day month: 7 h 12 min at 99%, 43 min 12 s at 99.9%, about 4 min 19 s at 99.99%." },
    { lines: [50, 53], text: "A chain of single components is less available than any of them (99.79%). Duplicating the app and the database raises it to about 99.99%, under two big assumptions: independent failures, and an instant, always-successful failover. Real numbers are lower." },
    { lines: [55, 68], text: "Failure detection: count **consecutive** failed health checks and promote only at the threshold. The two failures at checks 2-3 are reset by the healthy check 4 and do not trigger a failover; checks 5-7 do, once. The new primary gets epoch 2." },
    { lines: [70, 72], text: "The new leader writes with epoch 2 and is accepted. The old leader, which may only have been paused, tries to write with epoch 1 and is rejected, preventing split brain." },
  ],
  failureExperiment: {
    spec: { kind: 'dist', props: { experiment: 'leader-follower' } },
    instructions: md(
      "**In the simulation (model):**",
      "1. Use asynchronous replication with some lag, let writes flow, then crash the leader. After the detection delay a follower is promoted. Check the table of acknowledged writes: which ones were lost, and why does replication lag decide how many?\n2. Restart the old leader. It rejoins as a follower and discards writes the new leader never had: the old leader must not keep accepting writes (fencing).\n3. Switch to synchronous replication and repeat: nothing is lost. Now crash a follower instead and watch writes stall. Try semi-synchronous replication: one follower must confirm, so one follower failure no longer blocks writes.",
      "**In the Go example (real execution):**",
      "1. On line 64 change the threshold from `3` to `1`. Now the blip at check 2 triggers a failover too (check 2 and check 5 each promote, and the epoch ends at 3; the message text still says \"3 failures\" because it is hard-coded): an over-sensitive detector causes needless failovers, each with its own risk of losing writes.\n2. On line 37 change `epoch < s.epoch` to `false`. The old leader's write is accepted: without fencing, a paused primary can overwrite the new primary's data.",
    ),
  },
  production: md(
    "- **Test failover regularly** (game days, chaos experiments, scheduled switchovers). A standby that has never been promoted under load is a hope, not a plan.\n- **Capacity**: with N zones, each must handle the load of N−1 (or the full load with one zone down). Monitor headroom per zone, not only the total.\n- **Health checks**: separate liveness (restart me) from readiness (send me traffic), and make readiness check what the request path needs without cascading (a readiness check that fails when a shared database is slow can remove every instance at once).\n- **Managed services** (multi-AZ database offerings, regional load balancers) handle detection, promotion and DNS updates for you; know their documented failover time and whether replication is synchronous.\n- **DNS-based failover** is limited by TTLs and by resolvers and clients that cache answers longer than the TTL. Long-lived connections (including idle connections kept by Go's `http.Transport` or a `database/sql` pool) keep talking to the old address until they are closed, so set connection lifetimes (`SetConnMaxLifetime`) and make clients reconnect on errors.\n- **Alerting**: page on user-visible symptoms; record failovers as events and alert when replication lag (the data-loss window) or standby health degrades.",
  ),
  mistakes: [
    {
      title: 'Replicas that share a failure domain',
      explanation: "Three replicas on one host, in one rack, or in one zone fail together. So do replicas that all received the same bad deploy or share one expiring certificate. Spread replicas across zones, roll out changes gradually, and treat config and certificates as possible correlated failures.",
    },
    {
      title: 'Failing over on a single missed heartbeat',
      wrong: `if !healthy {
	promoteStandby()
}`,
      right: `if healthy {
	failed = 0
} else if failed++; failed == threshold {
	promoteStandby() // once per outage, after several misses
}`,
      explanation: "One dropped packet or GC pause triggers a failover, which may lose unreplicated writes and causes a reconnection storm. Require several consecutive misses (and preferably agreement from more than one observer) before promoting.",
    },
    {
      title: 'Promotion without fencing',
      explanation: "If the old primary was only partitioned or paused, it may still accept writes after the standby is promoted: two primaries (split brain) and diverging data. Fence it: an epoch checked by storage, revoking its access, or shutting it down (\"STONITH\") before or as part of promotion.",
    },
    {
      title: 'No headroom for a lost zone',
      explanation: "Two zones each running at 70% utilization look healthy, but when one fails the other receives 140% and collapses. Size so the surviving zones can carry the whole load, or accept that you will shed load during a zone failure.",
    },
  ],
  bestPractices: [
    "Run at least two instances of every critical component, spread across availability zones.",
    "Keep stateless services stateless so they can be active-active behind a load balancer; concentrate the hard problems in a few well-managed stateful systems.",
    "Detect failure with several consecutive checks, decide with a single authority, and fence the old primary with an epoch or token.",
    "Provision enough capacity in the surviving zones to absorb a zone loss without scaling up during the incident (static stability).",
    "Practise failover regularly and measure how long it takes and how much data it loses.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: "Two app replicas (99% each) sit behind one load balancer (99.9%). What does this print?",
      code: `package main

import "fmt"

func main() {
	app := 1 - (1-0.99)*(1-0.99)
	total := 0.999 * app
	fmt.Printf("%.4f %.4f\\n", app, total)
}`,
      answer: `0.9999 0.9989`,
      explanation: "In parallel the two replicas are down together only 0.01 × 0.01 = 0.0001 of the time (assuming independence). In series with the load balancer: 0.999 × 0.9999 ≈ 0.9989, which is dominated by the single load balancer.",
    },
    {
      kind: 'mcq',
      prompt: "Why do the parallel-availability formulas often overestimate real availability?",
      options: [
        'They ignore network latency',
        'They assume replicas fail independently, but replicas often share zones, releases, configuration and dependencies',
        'They only apply to databases',
        'They count planned maintenance as downtime',
      ],
      answer: 1,
      explanation: "Correlated failures (same zone, same bad deploy, same expired certificate) take down all replicas at once, which the independence assumption rules out.",
    },
    {
      kind: 'mcq',
      prompt: "A database primary is partitioned from the failover controller but still reachable by some app servers. The standby is promoted. What prevents both from accepting writes?",
      options: [
        'A shorter DNS TTL',
        'Synchronous replication',
        'Fencing: the new primary gets a higher epoch and the old one is cut off or its writes are rejected',
        'Running more replicas',
      ],
      answer: 2,
      explanation: "Without fencing you get split brain. Shorter TTLs and more replicas do not stop an old primary from accepting writes from clients that still reach it.",
    },
    {
      kind: 'mcq',
      prompt: "A service runs in two zones at 65% CPU each. What happens when one zone fails?",
      options: [
        'Nothing: the other zone has 35% spare',
        'The surviving zone receives about 130% of its capacity and overloads unless load is shed or capacity was pre-provisioned',
        'The load balancer queues the excess until the zone returns',
        'Autoscaling always adds capacity before users notice',
      ],
      answer: 1,
      explanation: "The full load moves to one zone: 2 × 65% = 130%. Static stability means provisioning so this does not happen; autoscaling during the incident is slower and itself depends on control planes that may be impaired.",
    },
  ],
  exercises: [
    {
      id: 'b7-redundancy-ex1',
      title: 'Availability of serial and redundant components',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Implement `Serial(as...)` (all must be up), `Parallel(as...)` (any one up is enough, independent failures) and `AllowedDowntime(slo, period)`.",
        "`Serial()` with no arguments is 1; `Parallel()` with no arguments is 0. Combine them to model real designs, e.g. `Serial(lb, Parallel(app, app))`.",
      ),
      starter: availStarter,
      solution: availSolution,
      hints: [
        "Serial: start from 1.0 and multiply.",
        "Parallel: start with `down := 1.0`, multiply by `1 - a` for each replica, return `1 - down`.",
        "Allowed downtime is `(1 - slo) × period`; convert with `time.Duration(... * float64(period))`.",
      ],
      check: { type: 'test', testCode: availTest },
      expectedOutputDescription: "`go test` passes for serial, parallel, composition and the downtime table.",
    },
    {
      id: 'b7-redundancy-ex2',
      title: 'Fix the failover monitor and add fencing',
      kind: 'debug',
      difficulty: 'medium',
      prompt: md(
        "This failover monitor has three bugs:",
        "1. A healthy check does not reset the failure streak, so occasional blips add up to a failover.\n2. Once the threshold is reached, **every** further failed check triggers another failover (and bumps the epoch).\n3. The store accepts writes from any epoch, so a stale primary can overwrite data.",
        "Fix `Observe` so it fires exactly once per streak of `Threshold` consecutive failures, and make `Store.Write` reject an epoch lower than the highest it has seen with `ErrStaleEpoch` (leaving the data unchanged).",
      ),
      starter: failoverStarter,
      solution: failoverSolution,
      hints: [
        "Reset `m.failed = 0` on a healthy check.",
        "Use `==` instead of `>=` so only the check that reaches the threshold fires.",
        "In `Write`, compare `epoch < s.highest` before touching the data, and update `s.highest` on success.",
      ],
      check: { type: 'test', testCode: failoverTest },
      expectedOutputDescription: "`go test` passes: blips ignored, one failover per outage, and stale-epoch writes rejected.",
    },
  ],
  realWorld: md(
    "- **AWS**: the Well-Architected Reliability Pillar recommends deploying across multiple Availability Zones and describes failure isolation, and the Builders' Library article \"Static stability using Availability Zones\" explains pre-provisioning so a zone loss needs no control-plane actions. AWS's disaster recovery whitepaper describes backup-and-restore, pilot light, warm standby and multi-site active-active as increasing points on the cost/recovery curve.\n- **Azure** documents availability zones and zone-redundant services in its reliability documentation.\n- **PostgreSQL** provides streaming replication, synchronous standbys and promotion (`pg_promote()`); tools such as Patroni add automated failover using a consensus store (etcd, Consul or ZooKeeper) to avoid split brain.\n- **Google SRE**: \"Embracing Risk\" argues that each extra nine costs much more than the last and that 100% is the wrong target.",
  ),
  goConnection: {
    lessons: ['l4-graceful-shutdown', 'l7-distributed-failure', 'l7-k8s-deploying', 'b4-dist-replication-quorums', 'b4-dist-consensus-election', 'b7-rel-resilience-patterns'],
    note: md(
      "Go services make the stateless tier easy to replicate: a single static binary, readiness and liveness endpoints, and graceful shutdown (`http.Server.Shutdown`) so instances leave the load balancer without dropping requests. Failure detection and fencing are small state machines like the one in this lesson; in production, Go programs usually delegate leader election to etcd (itself written in Go, using Raft) or to Kubernetes leases (`k8s.io/client-go/tools/leaderelection`), and pass the term or lease generation to storage as a fencing token.",
    ),
  },
  summary: [
    'Redundancy removes single points of failure; failover moves work to a healthy copy.',
    'Serial availabilities multiply (chains get worse); parallel redundancy multiplies unavailabilities, assuming independent failures, which correlated failures break.',
    'Active-passive is simple but has a failover gap and idle capacity; active-active uses everything but needs partitioning or conflict handling for writable state.',
    'Failover = detect with several checks, decide with one authority, promote and fence with an epoch, then redirect clients.',
    'Multi-AZ is the usual production baseline; multi-region buys protection against regional failures at a large cost in money, latency and consistency.',
  ],
  furtherReading: [
    { title: 'Google SRE book: Embracing Risk', url: 'https://sre.google/sre-book/embracing-risk/', kind: 'book' },
    { title: 'Google SRE book: Availability Table', url: 'https://sre.google/sre-book/availability-table/', kind: 'book' },
    { title: "Static stability using Availability Zones (Amazon Builders' Library)", url: 'https://aws.amazon.com/builders-library/static-stability-using-availability-zones/', kind: 'blog' },
    { title: 'AWS Well-Architected Framework: Reliability Pillar', url: 'https://docs.aws.amazon.com/wellarchitected/latest/reliability-pillar/welcome.html', kind: 'official' },
    { title: 'PostgreSQL: High Availability, Load Balancing, and Replication', url: 'https://www.postgresql.org/docs/current/high-availability.html', kind: 'official' },
    { title: 'Martin Kleppmann: How to do distributed locking', url: 'https://martin.kleppmann.com/2016/02/08/how-to-do-distributed-locking.html', kind: 'blog' },
  ],
  thinking: {
    model:
      'Redundancy only helps if the copies fail independently, and failover only helps if exactly one copy is in charge afterwards. For every spare, ask what it shares with the primary and who decides when it takes over.',
    questions: [
      'What do the primary and replica share: rack, zone, region, power, config, software version?',
      'How is failure detected, and how many independent signals must agree?',
      'Who decides to promote, and how is the old primary stopped from accepting writes (fencing)?',
      'How do clients find the new primary, and how long does that take?',
      'Does the remaining capacity handle full load after the failure?',
    ],
    approach: [
      'Draw the dependency chain and multiply serial availabilities to find the weakest link.',
      'Place redundant copies in separate failure domains, at least separate zones for production.',
      'Detect with several checks over a time window, never a single missed heartbeat.',
      'Promote through one authority, fence the old primary with an epoch or lease, then redirect clients.',
      'Size for N plus one failure domain, and rehearse the failover regularly.',
    ],
    rulesOfThumb: [
      'Parallel redundancy assumes independent failures; shared config and shared bugs break that assumption.',
      'Two primaries are worse than none; fencing is not optional.',
      'Multi-AZ is the baseline; multi-region is a large step in cost and complexity.',
      'A failover you have not tested is a hypothesis.',
    ],
    misconceptions: [
      {
        myth: 'Two replicas make a system twice as available.',
        reality: 'Only if failures are independent; correlated failures (bad deploy, shared zone) take both down.',
      },
      {
        myth: 'Active-active is always better than active-passive.',
        reality: 'It uses all capacity, but writable state then needs partitioning or conflict handling.',
      },
    ],
    models: ['what-if-it-fails', 'blast-radius', 'coordination-is-expensive'],
  },
}
