import type { Lesson } from '../../../../types/content.ts'
import { md } from './md.ts'

const exampleCode = `package main

import (
	"errors"
	"fmt"
	"time"
)

// APIError is what a managed service's API returns on failure.
type APIError struct {
	Status int
	Code   string
}

func (e *APIError) Error() string { return fmt.Sprintf("%d %s", e.Status, e.Code) }

// retryable: throttling and server-side/transient failures are worth
// retrying; client errors (bad input, no permission) never are.
func retryable(err error) bool {
	var ae *APIError
	if errors.As(err, &ae) {
		return ae.Status == 429 || ae.Status >= 500
	}
	return false
}

// script replays a fixed sequence of outcomes, standing in for a managed
// service (no network, so the run is deterministic).
func script(outcomes ...error) func() error {
	i := 0
	return func() error {
		err := outcomes[min(i, len(outcomes)-1)]
		i++
		return err
	}
}

func call(name string, op func() error) {
	const maxAttempts = 5
	backoff := 100 * time.Millisecond
	waited := time.Duration(0)
	for attempt := 1; ; attempt++ {
		err := op()
		switch {
		case err == nil:
			fmt.Printf("%-10s ok after %d attempt(s), waited %v\\n", name, attempt, waited)
			return
		case !retryable(err):
			fmt.Printf("%-10s gave up: %v is not retryable\\n", name, err)
			return
		case attempt == maxAttempts:
			fmt.Printf("%-10s gave up after %d attempts: %v\\n", name, attempt, err)
			return
		}
		waited += backoff // a real client sleeps here, with jitter
		backoff = min(2*backoff, time.Second)
	}
}

func main() {
	unavailable := &APIError{503, "ServiceUnavailable"}
	throttled := &APIError{429, "ThrottlingException"}
	invalid := &APIError{400, "ValidationException"}

	// A managed database failing over: the endpoint is briefly unavailable.
	call("failover", script(unavailable, unavailable, unavailable, nil))
	// A queue enforcing your account's request quota.
	call("throttled", script(throttled, nil))
	// A bug in our request: retrying only adds load.
	call("invalid", script(invalid, nil))
	// A real outage: bounded attempts, then surface the error.
	call("outage", script(unavailable))
}`

const callStarter = `package main

import (
	"context"
	"errors"
	"fmt"
	"time"
)

// APIError is returned by a managed service's client.
type APIError struct {
	Status     int           // HTTP status
	Code       string        // service error code, e.g. "ThrottlingException"
	RetryAfter time.Duration // server-suggested wait; 0 if none
}

func (e *APIError) Error() string { return fmt.Sprintf("%d %s", e.Status, e.Code) }

type Policy struct {
	MaxAttempts int           // total attempts, including the first
	Base        time.Duration // wait before the 2nd attempt
	Cap         time.Duration // maximum computed backoff
	// Jitter maps a computed backoff to the wait actually used
	// (e.g. a random value in [0, d]). nil means no jitter.
	Jitter func(d time.Duration) time.Duration
}

// Retryable reports whether err (possibly wrapped) is an *APIError with
// status 429 or 5xx.
func Retryable(err error) bool {
	// TODO
	return false
}

// Call runs op until it succeeds, fails with a non-retryable error, or
// p.MaxAttempts attempts have been made; it returns op's last error.
// Before attempt n+1 it calls sleep with:
//   - the error's RetryAfter, if it is an *APIError with RetryAfter > 0
//     (the server knows best; no jitter applied);
//   - otherwise min(p.Cap, p.Base * 2^(n-1)), passed through p.Jitter.
//
// If ctx is done before an attempt, Call returns ctx.Err() instead.
func Call(ctx context.Context, p Policy, sleep func(time.Duration), op func() error) error {
	// TODO: retry with capped exponential backoff.
	_ = errors.As
	return op()
}

func main() {
	n := 0
	err := Call(context.Background(), Policy{MaxAttempts: 4, Base: 100 * time.Millisecond, Cap: time.Second},
		func(d time.Duration) { fmt.Println("sleep", d) },
		func() error {
			n++
			if n < 3 {
				return &APIError{Status: 503, Code: "ServiceUnavailable"}
			}
			return nil
		})
	fmt.Println(n, err)
}
`

const callSolution = `package main

import (
	"context"
	"errors"
	"fmt"
	"time"
)

// APIError is returned by a managed service's client.
type APIError struct {
	Status     int           // HTTP status
	Code       string        // service error code, e.g. "ThrottlingException"
	RetryAfter time.Duration // server-suggested wait; 0 if none
}

func (e *APIError) Error() string { return fmt.Sprintf("%d %s", e.Status, e.Code) }

type Policy struct {
	MaxAttempts int           // total attempts, including the first
	Base        time.Duration // wait before the 2nd attempt
	Cap         time.Duration // maximum computed backoff
	// Jitter maps a computed backoff to the wait actually used
	// (e.g. a random value in [0, d]). nil means no jitter.
	Jitter func(d time.Duration) time.Duration
}

// Retryable reports whether err (possibly wrapped) is an *APIError with
// status 429 or 5xx.
func Retryable(err error) bool {
	var ae *APIError
	return errors.As(err, &ae) && (ae.Status == 429 || ae.Status >= 500)
}

// Call runs op until it succeeds, fails with a non-retryable error, or
// p.MaxAttempts attempts have been made; it returns op's last error.
// Before attempt n+1 it calls sleep with:
//   - the error's RetryAfter, if it is an *APIError with RetryAfter > 0
//     (the server knows best; no jitter applied);
//   - otherwise min(p.Cap, p.Base * 2^(n-1)), passed through p.Jitter.
//
// If ctx is done before an attempt, Call returns ctx.Err() instead.
func Call(ctx context.Context, p Policy, sleep func(time.Duration), op func() error) error {
	var err error
	for attempt := 1; attempt <= p.MaxAttempts; attempt++ {
		if cerr := ctx.Err(); cerr != nil {
			return cerr
		}
		if err = op(); err == nil || !Retryable(err) {
			return err
		}
		if attempt == p.MaxAttempts {
			break
		}
		var ae *APIError
		if errors.As(err, &ae) && ae.RetryAfter > 0 {
			sleep(ae.RetryAfter)
			continue
		}
		d := min(p.Cap, p.Base<<(attempt-1))
		if p.Jitter != nil {
			d = p.Jitter(d)
		}
		sleep(d)
	}
	return err
}

func main() {
	n := 0
	err := Call(context.Background(), Policy{MaxAttempts: 4, Base: 100 * time.Millisecond, Cap: time.Second},
		func(d time.Duration) { fmt.Println("sleep", d) },
		func() error {
			n++
			if n < 3 {
				return &APIError{Status: 503, Code: "ServiceUnavailable"}
			}
			return nil
		})
	fmt.Println(n, err)
}
`

const callTest = `package main

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"testing"
	"time"
)

const ms = time.Millisecond

var (
	unavailable = &APIError{Status: 503, Code: "ServiceUnavailable"}
	throttled   = &APIError{Status: 429, Code: "ThrottlingException"}
	invalid     = &APIError{Status: 400, Code: "ValidationException"}
)

// run calls Call with a recording sleep and a scripted op; the last outcome repeats.
func run(ctx context.Context, p Policy, outcomes ...error) (calls int, sleeps []time.Duration, err error) {
	err = Call(ctx, p, func(d time.Duration) { sleeps = append(sleeps, d) }, func() error {
		e := outcomes[min(calls, len(outcomes)-1)]
		calls++
		return e
	})
	return calls, sleeps, err
}

var policy = Policy{MaxAttempts: 5, Base: 100 * ms, Cap: 300 * ms}

func TestRetryable(t *testing.T) {
	cases := map[error]bool{
		unavailable:                             true,
		throttled:                               true,
		&APIError{Status: 500}:                  true,
		fmt.Errorf("put item: %w", unavailable): true,
		invalid:                                 false,
		&APIError{Status: 403}:                  false,
		errors.New("plain error"):               false,
		nil:                                     false,
	}
	for err, want := range cases {
		if got := Retryable(err); got != want {
			t.Errorf("Retryable(%v) = %v, want %v", err, got, want)
		}
	}
}

func TestBackoffIsExponentialAndCapped(t *testing.T) {
	calls, sleeps, err := run(context.Background(), policy, unavailable)
	if calls != 5 || err != unavailable {
		t.Fatalf("calls = %d, err = %v; want 5 attempts and the last error", calls, err)
	}
	if want := []time.Duration{100 * ms, 200 * ms, 300 * ms, 300 * ms}; !slices.Equal(sleeps, want) {
		t.Fatalf("sleeps = %v, want %v (no sleep after the last attempt)", sleeps, want)
	}
}

func TestSucceedsAfterFailover(t *testing.T) {
	calls, sleeps, err := run(context.Background(), policy, unavailable, unavailable, nil)
	if err != nil || calls != 3 || len(sleeps) != 2 {
		t.Fatalf("calls = %d, sleeps = %v, err = %v; want 3 calls, 2 sleeps, nil", calls, sleeps, err)
	}
}

func TestNonRetryableStopsImmediately(t *testing.T) {
	calls, sleeps, err := run(context.Background(), policy, fmt.Errorf("wrapped: %w", invalid), nil)
	if calls != 1 || len(sleeps) != 0 || !errors.Is(err, invalid) {
		t.Fatalf("calls = %d, sleeps = %v, err = %v; want 1 call, no sleep, the validation error", calls, sleeps, err)
	}
}

func TestRetryAfterWins(t *testing.T) {
	slowDown := &APIError{Status: 429, Code: "ThrottlingException", RetryAfter: 2 * time.Second}
	p := policy
	p.Jitter = func(d time.Duration) time.Duration { return d / 2 }
	_, sleeps, err := run(context.Background(), p, slowDown, unavailable, nil)
	if err != nil {
		t.Fatalf("err = %v, want nil", err)
	}
	if want := []time.Duration{2 * time.Second, 100 * ms}; !slices.Equal(sleeps, want) {
		t.Fatalf("sleeps = %v, want %v (RetryAfter as is, then jittered backoff 200ms/2)", sleeps, want)
	}
}

func TestContextCanceledDuringBackoff(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	calls := 0
	err := Call(ctx, policy, func(time.Duration) { cancel() }, func() error {
		calls++
		return unavailable
	})
	if !errors.Is(err, context.Canceled) || calls != 1 {
		t.Fatalf("calls = %d, err = %v; want 1 call and context.Canceled", calls, err)
	}
}
`

export const lesson: Lesson = {
  id: 'b6-cloud-managed-services',
  moduleId: 'b6-m7-cloud-building-blocks',
  title: 'Managed services and shared responsibility',
  minutes: 12,
  glossary: ['sd-shared-responsibility', 'sd-pitr', 'sd-availability-zone'],
  objectives: [
    'State what a managed database, cache or queue takes off your plate and what remains yours',
    'Apply the shared responsibility model to a concrete service and name the customer-side duties that never move',
    'Write Go client code that survives managed-service failovers and throttling without amplifying them',
    'Reason about lock-in as a cost to weigh, not a reason to avoid managed services by default',
  ],
  skills: ['cloud', 'reliability', 'security'],
  intro: md(
    "Running PostgreSQL well means provisioning disks, patching the OS and the engine, configuring replication, taking and testing backups, failing over at 3 a.m., and upgrading without data loss. A **managed service** (Amazon RDS or Aurora, Cloud SQL, Azure Database for PostgreSQL; managed Redis, Kafka, queues and object storage) does much of that for an hourly price. For most teams, most of the time, that is a very good deal: the provider's operators have automated failure modes you have not met yet.",
    "But \"managed\" never means \"not my problem\". Your schema, queries, credentials, network rules, capacity choices and the code that talks to the service remain yours, and the service will still fail over, throttle you and go through maintenance. The **shared responsibility model** draws that line explicitly. This lesson walks the line for typical services and shows the Go side of the bargain: clients that ride through failovers and throttling instead of turning them into outages.",
  ),
  analogy: md(
    "Renting a flat versus owning a house. The landlord (the provider) fixes the roof, the boiler and the wiring, and you no longer need a plumber's phone number. You still lock the door, decide who gets a key, keep your valuables insured, and do not flood the bathroom. When the landlord shuts off the water for scheduled maintenance, it is your job to have planned for a morning without a shower. And moving out is harder the more you have built into the walls: that is lock-in.",
  ),
  visual: {
    spec: {
      kind: 'arch',
      props: {
        title: 'A Go service built on managed services',
        design: {
          nodes: [
            { id: 'client', kind: 'client', label: 'Users', x: 70, y: 300 },
            { id: 'cdn', kind: 'cdn', label: 'Managed CDN', x: 210, y: 300 },
            { id: 'lb', kind: 'load-balancer', label: 'Managed load balancer', x: 370, y: 300, config: { zones: 'a, b', managed: 'scaling, patching, TLS certificates' } },
            { id: 'api', kind: 'go-service', label: 'orders (your code)', x: 560, y: 300, replicas: 4, config: { zones: '2 per zone', yours: 'code, retries, timeouts, pool sizes' } },
            { id: 'db', kind: 'postgres', label: 'Managed PostgreSQL', x: 820, y: 140, replicas: 2, config: { primary: 'zone a', standby: 'zone b (automatic failover)', yours: 'schema, queries, indexes, users, restore tests' } },
            { id: 'cache', kind: 'redis', label: 'Managed Redis', x: 820, y: 300, config: { zones: 'a, b', yours: 'key design, TTLs, eviction policy' } },
            { id: 'q', kind: 'rabbitmq', label: 'Managed queue', x: 820, y: 460, config: { yours: 'idempotent consumers, dead-letter handling' } },
            { id: 'worker', kind: 'worker', label: 'email worker', x: 560, y: 520, replicas: 2, config: { zones: 'a, b' } },
            { id: 's3', kind: 'object-storage', label: 'Object storage', x: 370, y: 520, config: { scope: 'regional', yours: 'bucket policy, versioning, lifecycle' } },
          ],
          edges: [
            { id: 'e1', from: 'client', to: 'cdn', protocol: 'https' },
            { id: 'e2', from: 'cdn', to: 'lb', protocol: 'https' },
            { id: 'e3', from: 'lb', to: 'api', protocol: 'http' },
            { id: 'e4', from: 'api', to: 'db', protocol: 'sql' },
            { id: 'e5', from: 'api', to: 'cache', protocol: 'redis' },
            { id: 'e6', from: 'api', to: 'q', protocol: 'amqp', async: true, label: 'order placed' },
            { id: 'e7', from: 'q', to: 'worker', protocol: 'amqp', async: true },
            { id: 'e8', from: 'worker', to: 's3', protocol: 's3', label: 'invoice PDF' },
          ],
          flows: [
            {
              id: 'f1',
              name: 'Place an order',
              steps: [
                { edge: 'e1' },
                { edge: 'e2' },
                { edge: 'e3' },
                { edge: 'e5', note: 'Cache read: a miss or a cache failover must not fail the request.' },
                { edge: 'e5', reverse: true },
                { edge: 'e4', note: 'During a database failover this returns errors for a short while: retry with backoff, within the request deadline.' },
                { edge: 'e4', reverse: true },
                { edge: 'e6', note: 'Publish after commit (or via an outbox); the queue may throttle bursts.' },
                { edge: 'e3', reverse: true },
                { edge: 'e2', reverse: true },
                { edge: 'e1', reverse: true },
                { edge: 'e7', note: 'At-least-once delivery: the worker must be idempotent.' },
                { edge: 'e8' },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "Every box except the Go code is a managed service, spread across two zones. Each node's config lists what stays **yours** even though the provider runs the machines. Step through the flow: the notes mark where managed-service behaviour (failover, throttling, at-least-once delivery) reaches into your code.",
    ),
  },
  moreVisuals: [
    {
      spec: { kind: 'dblab', props: { scenario: 'replication' } },
      caption: md(
        "Simulation (model). The replication and failover machinery a managed PostgreSQL runs for you: WAL streaming to standbys, synchronous vs asynchronous commit, and what a failover can lose. \"Managed\" automates these steps; it does not change their physics, so your settings (synchronous standby or not, read replicas or not) still decide the trade-offs.",
      ),
    },
  ],
  internals: md(
    "### What the provider takes on",
    "For a managed relational database, typically: hardware and its failures; OS and database engine installation and patching (within a maintenance window you choose); automated backups and point-in-time recovery up to a retention period you set; replication to a standby in another zone and **automatic failover** (RDS Multi-AZ docs); monitoring of the host; storage scaling. Managed caches, queues and streams are similar: provisioning, patching, replication and node replacement.",
    "### What stays yours",
    "- **Data and access**: who can connect (network rules, IAM or database users), credentials and their rotation, encryption choices, what you store and for how long.\n- **Design and usage**: schema, indexes, queries, key design and TTLs in a cache, partitioning in a stream, consumer idempotency for a queue.\n- **Capacity and limits**: instance size, connection limits, provisioned throughput or quotas, and staying within them (a managed database still has a `max_connections`).\n- **Resilience of your code**: timeouts, retries with backoff, reconnecting after failover, behaviour during maintenance.\n- **Recovery**: choosing backup retention, testing restores, deciding whether you need cross-region copies; the provider makes backups, only you can prove they restore.",
    "### The shared responsibility model",
    "AWS phrases it as \"security **of** the cloud\" (the provider: facilities, hardware, the virtualization layer, the managed service's software) versus \"security **in** the cloud\" (the customer: data, identity and access, configuration, network rules, the guest OS on VMs). Microsoft's version shows the line moving with the service model: on IaaS you patch the OS; on PaaS the provider does; on SaaS even less is yours. In every model the customer keeps responsibility for **data, accounts and identities, and access** (Azure shared responsibility docs). Most cloud breaches sit on the customer side of the line: a public bucket, a leaked key, an over-broad role.",
    "### Failover and throttling are part of the contract",
    "A managed database failover means the primary disappears and the standby is promoted; the service endpoint's DNS name moves to the new primary. For a short window (usually tens of seconds to a few minutes, depending on the engine and workload) connections drop and new ones fail. Managed APIs also enforce **quotas**: exceed them and you get throttling errors (HTTP 429 or service-specific codes) rather than slower responses. Both are designed behaviours: your client must expect them, retry the safe ones with backoff and jitter, reconnect (not cache DNS forever), and give up within its deadline (AWS SDK retry behaviour docs).",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Database failover across zones',
        design: {
          nodes: [
            { id: 'api', kind: 'go-service', label: 'orders', x: 200, y: 300, replicas: 4, config: { zones: 'a, b', pool: 'MaxOpenConns 20, ConnMaxLifetime 5m' } },
            { id: 'dns', kind: 'dns', label: 'DB endpoint name', x: 480, y: 140, config: { record: 'points at the current primary', ttl: 'short' } },
            { id: 'pa', kind: 'postgres', label: 'primary (zone a)', x: 760, y: 220, config: { zone: 'eu-west-1a', role: 'primary until failover' } },
            { id: 'pb', kind: 'postgres', label: 'standby (zone b)', x: 760, y: 420, config: { zone: 'eu-west-1b', role: 'synchronous standby, promoted on failover' } },
            { id: 'mon', kind: 'monitoring', label: 'Alerts', x: 480, y: 500 },
          ],
          edges: [
            { id: 'e1', from: 'api', to: 'dns', protocol: 'udp', label: 'resolve endpoint' },
            { id: 'e2', from: 'api', to: 'pa', protocol: 'sql' },
            { id: 'e3', from: 'pa', to: 'pb', protocol: 'tcp', label: 'synchronous replication' },
            { id: 'e4', from: 'api', to: 'pb', protocol: 'sql', label: 'after failover' },
            { id: 'e5', from: 'api', to: 'mon', protocol: 'otlp', async: true, label: 'retry and error metrics' },
          ],
          flows: [
            {
              id: 'f1',
              name: 'Failover',
              steps: [
                { edge: 'e2', note: 'Normal operation: writes go to the primary in zone a.' },
                { edge: 'e3', note: 'Each commit is replicated to the standby before it is acknowledged.' },
                { edge: 'e2', note: 'Zone a fails: connections break, queries fail with connection errors.' },
                { edge: 'e5', note: 'Retries and errors are visible in metrics while the service promotes the standby.' },
                { edge: 'e1', note: 'The endpoint name now resolves to the promoted standby.' },
                { edge: 'e4', note: 'New connections from the pool reach the new primary; retried requests succeed.' },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "The provider performs the failover; your service decides whether users notice. With bounded retries, a pool that replaces broken connections, and no long-lived DNS caching, the failover becomes a short latency bump and a spike in a retry metric instead of an outage.",
    ),
  },
  tradeoffs: md(
    "### Managed vs self-hosted",
    "- **Managed** buys faster delivery, battle-tested failover and backups, and less on-call load, for a higher unit price, less control (engine versions, extensions, kernel and configuration knobs are limited to what the provider exposes), maintenance windows you must accept, and quotas you cannot raise at will.\n- **Self-hosted** (on VMs or Kubernetes with an operator) buys full control and often lower raw infrastructure cost at large scale, for the people and expertise to run it at the reliability the business needs. The team's on-call time is part of the bill.",
    "A common pattern: managed for anything stateful (databases, queues, object storage), your own code on containers. Teams self-host when they need something the managed offering lacks or when scale makes the price difference worth a dedicated team.",
    "### The lock-in question",
    "Lock-in is a migration cost, and it varies by service. Services that speak an **open protocol** (managed PostgreSQL, MySQL, Redis-compatible caches, Kafka-compatible streams, S3-compatible object APIs) are cheap to leave: your code and drivers do not change. **Proprietary APIs** (a provider's own NoSQL database, queue or workflow service) may be excellent, but leaving means rewriting the code that uses them and migrating data. Weigh the migration cost against what you gain now; do not pay for a full abstraction layer over every service \"just in case\". A small interface at the edge of your Go code (a port) keeps the cost of switching contained without hiding useful features.",
  ),
  example: {
    runnable: true,
    code: exampleCode,
    expectedOutput: `failover   ok after 4 attempt(s), waited 700ms
throttled  ok after 2 attempt(s), waited 100ms
invalid    gave up: 400 ValidationException is not retryable
outage     gave up after 5 attempts: 503 ServiceUnavailable`,
  },
  walkthrough: [
    { lines: [9, 15], text: "Managed-service SDKs return structured errors: an HTTP status and a service error code. Pointer receiver on `Error`, so the error value is `*APIError`." },
    { lines: [17, 25], text: "The single most important decision: **is this error worth retrying?** Throttling (429) and server-side failures (5xx) are transient by design. Validation and permission errors (4xx) will fail identically every time; retrying them only adds load. `errors.As` finds the `*APIError` even when it is wrapped." },
    { lines: [27, 36], text: "A scripted stand-in for the service, so the run is deterministic and needs no network. The last outcome repeats forever, which models a real outage." },
    { lines: [38, 58], text: "A bounded retry loop with capped exponential backoff (100 ms, 200 ms, 400 ms, ... up to 1 s). The example only adds up the waits; a real client sleeps, adds **jitter** so thousands of clients do not retry in lockstep, and stops when the request's context deadline would be exceeded." },
    { lines: [60, 66], text: "A failover: three 503s, then the standby is promoted and the call succeeds after 700 ms of waiting. Without retries, those three requests would have been user-visible errors." },
    { lines: [67, 72], text: "Throttling clears after one backoff. The validation error stops at once. A real outage is bounded at five attempts and then surfaced, so callers and alerts see it instead of requests hanging." },
  ],
  failureExperiment: {
    spec: { kind: 'dist', props: { experiment: 'retries' } },
    instructions: md(
      "**In the simulation:** compare immediate retries with backoff, jitter and a retry budget against an overloaded dependency. Immediate retries multiply the load on a service that is already struggling (a retry storm); backoff with jitter spreads the retries out; a budget caps the extra load. A managed service under throttling is exactly that struggling dependency.",
      "**In the Go example (real execution):**",
      "1. Make every error retryable: change line 22 to `return true`. Run it: `invalid` now retries a request that can never succeed, five times. Multiply by every instance and every user and you have turned a bug into extra load on a shared, quota-limited service.\n2. Change `maxAttempts` on line 39 to `50` and look at the `outage` line: with a 1 s cap the client would keep a user waiting for most of a minute. Retries must fit inside the caller's deadline; long outages should fail fast and alert.\n3. Change the failover script on line 66 to have eight `unavailable` outcomes before `nil`. With 5 attempts the call now fails. Is that the right answer? It depends on the request's deadline: a background job can wait out a two-minute failover, an interactive request cannot.",
    ),
  },
  production: md(
    "- **Know the limits**: connection limits, request quotas, payload sizes, maintenance windows. Size your Go `database/sql` pool so that replicas × `MaxOpenConns` stays well under the database's connection limit, and set `ConnMaxLifetime` so connections are recycled after a failover.\n- **Timeouts everywhere**: every call to a managed service gets a context deadline; retries happen inside that deadline.\n- **Use the SDK's retryer deliberately**: official SDKs ship standard retry modes with backoff and jitter (AWS SDK retry behaviour docs). Do not stack your own retries on top of the SDK's and the HTTP client's, or attempts multiply.\n- **Identity, not passwords**: prefer workload identity and IAM-based authentication to long-lived keys; least-privilege roles per service.\n- **Test the bad days**: trigger a failover in staging (managed databases offer a reboot-with-failover action), restore a backup to a new instance, and watch your service's error rate while you do it.\n- **Watch cost and quotas**: alert on throttling metrics and approaching quotas; request quota increases before launches, not during them.",
  ),
  mistakes: [
    {
      title: 'Assuming "managed" means backups are handled',
      explanation: "The service takes automated backups for the retention period you configured; it does not test that you can restore them into a working system, protect against someone deleting the instance together with its automated backups, or keep a copy in another account or region. Restores you have never practised take far longer than your recovery objective. Schedule restore drills and keep independent copies for critical data.",
    },
    {
      title: 'Retrying every error, immediately and forever',
      wrong: `for {
	if err := client.Put(ctx, item); err == nil {
		break
	}
}`,
      right: `err := Call(ctx, Policy{MaxAttempts: 4, Base: 100 * time.Millisecond, Cap: 2 * time.Second, Jitter: fullJitter},
	sleep, func() error { return client.Put(ctx, item) })`,
      explanation: "A tight retry loop turns throttling into more throttling and a failover into a self-inflicted overload, and it retries validation errors that will never succeed. Retry only transient errors, with capped exponential backoff and jitter, a bounded number of times within the request's deadline.",
    },
    {
      title: 'Opening the managed database to the internet',
      explanation: "Making a managed database \"publicly accessible\" so a laptop can connect puts the provider's security of the cloud next to a customer-side hole: the database endpoint is now reachable by every scanner. Keep it in private subnets and reach it through a bastion, a VPN or the provider's session tooling; the configuration is your side of the shared responsibility line.",
    },
    {
      title: 'Caching the database IP address',
      explanation: "After a failover, the endpoint's DNS name points at the new primary. Code or configuration that resolved the name once and kept the IP (or a pool that never recycles connections) keeps talking to the old, dead or demoted instance. Connect by the endpoint name, keep DNS caching short, and set `ConnMaxLifetime`.",
    },
  ],
  bestPractices: [
    "Default to managed services for stateful infrastructure unless you have a specific need and the team to run it yourself.",
    "Write down, per service, what the provider does and what remains yours: access, configuration, data, capacity, client resilience and restore tests.",
    "Retry only transient errors (throttling, 5xx, connection loss), with capped exponential backoff, jitter and a deadline; honour server-provided retry hints.",
    "Size connection pools and request rates against the service's documented limits, and alert on throttling.",
    "Prefer open-protocol services where the portability matters, and keep proprietary APIs behind a small Go interface.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: "Your team uses a managed PostgreSQL service. Which task is still your responsibility?",
      options: [
        'Replacing failed disks in the database host',
        'Patching the host operating system',
        'Deciding who can connect and with which privileges',
        'Running the replication process to the standby',
      ],
      answer: 2,
      explanation: "Hardware, host OS patching and the replication machinery are the provider's side. Access control (network rules, users, roles, credentials) is always the customer's side of the shared responsibility line, as are data and schema.",
    },
    {
      kind: 'predict',
      prompt: "Availability of dependencies in series multiplies. What does this print?",
      code: `package main

import "fmt"

func main() {
	// Hypothetical monthly availability targets of three managed services
	// that every request depends on, in series.
	deps := []float64{0.9999, 0.9995, 0.9995}
	total := 1.0
	for _, a := range deps {
		total *= a
	}
	fmt.Printf("%.2f%%\\n", total*100)
	fmt.Printf("%.0f minutes down per 30 days\\n", (1-total)*30*24*60)
}`,
      answer: `99.89%
48 minutes down per 30 days`,
      explanation: "0.9999 × 0.9995 × 0.9995 ≈ 0.9989. If every request needs all three services, your service cannot promise more than about 99.89% from them alone, around 48 minutes a month, before counting your own bugs and deploys. That is why caches should fail open and non-critical calls should be asynchronous: removing a hard dependency raises the ceiling.",
    },
    {
      kind: 'findbug',
      prompt: "During a managed-database failover this service kept failing for 20 minutes after the database was healthy again. Which line is most likely responsible?",
      code: `func openDB(dsn string) (*sql.DB, error) {
	db, err := sql.Open("pgx", dsn)
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(20)
	db.SetMaxIdleConns(20)
	db.SetConnMaxLifetime(0)
	return db, db.Ping()
}`,
      bugLines: [8],
      explanation: "`SetConnMaxLifetime(0)` means connections are reused forever. Connections that survived to the old (now demoted or unreachable) instance can linger in the pool until they error out. A finite lifetime (minutes) makes the pool re-resolve and reconnect to the endpoint's new primary. Error handling that discards bad connections helps too; `database/sql` does this when a driver reports a bad connection.",
    },
    {
      kind: 'mcq',
      prompt: "Which choice keeps the cost of leaving a cloud provider lowest, without giving up a managed service?",
      options: [
        'A managed service that speaks an open protocol, such as managed PostgreSQL',
        'The provider\'s proprietary NoSQL database behind no abstraction',
        'Self-hosting every database on VMs',
        'Writing a generic database abstraction that hides all vendor features',
      ],
      answer: 0,
      explanation: "An open wire protocol means your drivers, SQL and tools work against any PostgreSQL. A proprietary API means rewriting code to leave. Self-hosting removes the managed benefits, and a lowest-common-denominator abstraction costs features and effort up front for a migration that may never happen.",
    },
  ],
  exercises: [
    {
      id: 'b6-managed-ex1',
      title: 'A retry policy for managed-service calls',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "Implement `Retryable(err)` and `Call(ctx, p, sleep, op)`:",
        "- `Retryable`: true only for an `*APIError` (possibly wrapped) with status 429 or 5xx.\n- `Call`: run `op` up to `p.MaxAttempts` times. Return immediately on success or a non-retryable error. Before the next attempt, call `sleep` with the error's `RetryAfter` if it has one, otherwise `min(p.Cap, p.Base × 2^(n-1))` after attempt `n`, passed through `p.Jitter` when it is not nil. Do not sleep after the last attempt. Before each attempt, if `ctx` is done, return `ctx.Err()`. Otherwise return `op`'s last error unchanged.",
        "`sleep` and `Jitter` are injected so the tests are instant and deterministic; in production `sleep` would wait on a timer and `ctx.Done()`, and `Jitter` would be full jitter (a random duration in `[0, d]`).",
      ),
      starter: callStarter,
      solution: callSolution,
      hints: [
        "`var ae *APIError; errors.As(err, &ae)` works through wrapping.",
        "Exponential backoff after attempt n: `p.Base << (n-1)`, then `min(p.Cap, ...)`.",
        "Check `ctx.Err()` at the top of each loop iteration, and `break` before sleeping when `attempt == p.MaxAttempts`.",
      ],
      check: { type: 'test', testCode: callTest },
      expectedOutputDescription: "`go test` passes `TestRetryable`, `TestBackoffIsExponentialAndCapped`, `TestSucceedsAfterFailover`, `TestNonRetryableStopsImmediately`, `TestRetryAfterWins` and `TestContextCanceledDuringBackoff`.",
    },
  ],
  realWorld: md(
    "- **Shared responsibility**: AWS publishes its model as security \"of\" versus \"in\" the cloud; Microsoft documents how the division shifts across on-premises, IaaS, PaaS and SaaS and which responsibilities always stay with the customer.\n- **Managed failover**: the Amazon RDS Multi-AZ documentation describes the synchronous standby in another zone, automatic failover and the DNS endpoint that moves to the new primary, which is why clients must reconnect by name.\n- **Retries**: the AWS SDKs implement standard retry modes with exponential backoff and jitter and distinguish throttling and transient errors (SDK retry behaviour reference); the Amazon Builders' Library article on timeouts, retries and backoff with jitter explains why unbounded, synchronized retries cause overload.\n- **Well-Architected**: providers publish frameworks (AWS Well-Architected, with equivalents from Google Cloud and Azure) that turn these responsibilities into review checklists.",
  ),
  goConnection: {
    lessons: ['l2-errors', 'l4-context-cancel', 'l4-timeouts', 'l5-connection-pooling', 'l5-database-sql-pitfalls', 'l7-communication-resilience', 'l7-secrets'],
    note: md(
      "The Go side of shared responsibility is ordinary, careful code: typed errors inspected with `errors.As`, `context` deadlines around every call, a `database/sql` pool sized and recycled for the service's limits, and retries with injected sleep and jitter so they are testable. The Go track's resilience and secrets lessons go further: circuit breakers, retry budgets, and loading credentials from a secret store instead of environment files.",
    ),
  },
  summary: [
    'Managed services take on hardware, patching, replication, backups and failover; you keep data, access, configuration, capacity and client resilience.',
    'The shared responsibility line moves with the service model, but data, identities and access are always yours.',
    'Failovers and throttling are normal, documented behaviour: retry transient errors with capped backoff and jitter inside a deadline, and reconnect by endpoint name.',
    'Availability of hard dependencies multiplies; fewer synchronous dependencies means a higher ceiling.',
    'Lock-in is a migration cost: open-protocol services are cheap to leave, proprietary APIs are not; contain them behind small interfaces.',
  ],
  furtherReading: [
    { title: 'AWS Shared Responsibility Model', url: 'https://aws.amazon.com/compliance/shared-responsibility-model/', kind: 'official' },
    { title: 'Shared responsibility in the cloud (Microsoft Azure)', url: 'https://learn.microsoft.com/en-us/azure/security/fundamentals/shared-responsibility', kind: 'official' },
    { title: 'Amazon RDS Multi-AZ deployments', url: 'https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/Concepts.MultiAZ.html', kind: 'official' },
    { title: 'AWS SDKs and Tools: retry behavior', url: 'https://docs.aws.amazon.com/sdkref/latest/guide/feature-retry-behavior.html', kind: 'official' },
    { title: 'Timeouts, retries and backoff with jitter (Amazon Builders\' Library)', url: 'https://aws.amazon.com/builders-library/timeouts-retries-and-backoff-with-jitter/', kind: 'blog' },
    { title: 'AWS Well-Architected Framework', url: 'https://docs.aws.amazon.com/wellarchitected/latest/framework/welcome.html', kind: 'official' },
  ],
  thinking: {
    model:
      "Managed services move the line, not the responsibility: the provider runs the machine, but your data, your access rules and your client's behaviour during their failovers are still yours. Draw the line explicitly for every service, and own everything on your side of it.",
    questions: [
      'Which tasks does the provider do (patching, replication, failover) and which remain ours (backups policy, access, capacity, client retries)?',
      'What does the service do during a failover or throttling, and how does our client react?',
      'How many hard dependencies does this request path have, and what does their combined availability allow?',
      'Who can reach this service over the network, and with which identities?',
      'How hard would it be to leave this service, and is that cost contained behind an interface?',
    ],
    approach: [
      'Write a responsibility table per service: provider, us, shared.',
      'Configure backups, retention and restore tests yourself, even when snapshots are automatic.',
      'Retry transient errors with capped exponential backoff and jitter inside the request deadline, and reconnect by endpoint name.',
      'Keep managed databases on private networks with least-privilege identities.',
      'Wrap proprietary APIs behind small interfaces in your Go code so a migration touches one package.',
    ],
    rulesOfThumb: [
      'Managed does not mean backed up the way you need.',
      'Failovers and throttling are normal; design the client for them.',
      'Multiply the availability of hard dependencies to find your ceiling.',
      'Open protocols are cheap to leave; proprietary APIs are not.',
    ],
    misconceptions: [
      {
        myth: 'A managed database will never go down.',
        reality: 'It fails over, gets throttled and has maintenance windows; the client must handle short outages.',
      },
      {
        myth: 'The provider is responsible for security.',
        reality: 'The provider secures the platform; access control, network exposure and data handling stay with you.',
      },
    ],
    models: ['boundaries-and-contracts', 'what-if-it-fails', 'reversible-decisions'],
  },
}
