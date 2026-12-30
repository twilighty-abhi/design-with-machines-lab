import type { Cheatsheet } from '../../types/cheatsheet.ts'

export const cheatsheet: Cheatsheet = {
  part: 'engineering',
  title: 'Engineering practice',
  blurb: 'The everyday craft behind a healthy system: load tests, profiles, safe schema changes, backups, incidents, design docs, cost, tenants, APIs, dependencies, search, chaos, dynamic config, readiness reviews, deeper Go testing, trunk-based delivery and serving ML. Numbers are illustrative or order-of-magnitude.',
  sections: [
    // ---------------------------------------------------------------- load testing
    {
      title: 'Load Testing & Capacity Planning',
      story: 'load-testing',
      cards: [
        {
          title: 'Kinds of load test',
          blocks: [
            {
              kind: 'table',
              head: ['Test', 'Shape', 'Answers'],
              rows: [
                ['Baseline', 'Low, steady load', 'What is normal latency with no queueing?'],
                ['Step / ramp', 'Raise load in steps, hold each', 'Where is the knee? What breaks first?'],
                ['Stress', 'Push past the limit', 'Does it fail gracefully (shed, 429) or fall over?'],
                ['Spike', 'Jump from low to high at once', 'Do autoscaling, pools and caches keep up?'],
                ['Soak', 'Normal peak for hours', 'Leaks: memory, goroutines, file descriptors, disk'],
              ],
            },
            { kind: 'tip', text: 'Decide the question before the test. "Can we take 3x Black Friday at p99 under 300 ms?" is a test. "Let us see what happens" is not.' },
          ],
          see: [{ story: 'load-testing', step: 0 }, { story: 'load-testing', step: 1 }, { story: 'load-testing', step: 9 }],
          lessons: ['b5-perf-load-testing', 'l7-load-testing-method'],
        },
        {
          title: 'Open vs closed load',
          blocks: [
            {
              kind: 'table',
              head: ['Model', 'How it sends', 'Hides'],
              rows: [
                ['Closed', 'N virtual users, each waits for its reply before the next', 'Slowness: a slow server gets fewer requests, so latency looks fine'],
                ['Open', 'A fixed arrival rate, replies or not', 'Nothing: queues grow like they do with real users'],
              ],
            },
            { kind: 'warn', text: '**Coordinated omission**: a closed tool that stalls with the server skips the requests it should have sent, and their huge waits never get recorded. Use an open (rate-based) generator and time each request from when it *should* have started.' },
            {
              kind: 'code',
              code: `// Open model: start one request per tick, whether or not the last one finished.
func openLoad(ctx context.Context, rps int, hit func(context.Context)) {
	t := time.NewTicker(time.Second / time.Duration(rps))
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
			go hit(ctx) // time the call from this tick
		}
	}
}`,
            },
          ],
          see: [{ story: 'load-testing', step: 3 }, { story: 'load-testing', step: 4 }],
          lessons: ['l7-load-generator', 'l7-load-testing-method'],
        },
        {
          title: 'Reading the curve',
          blocks: [
            {
              kind: 'steps',
              items: [
                'Plot **p50, p99 and error rate against offered load** (requests per second), not against time.',
                'Find the **knee**: the load where p99 starts to climb fast. Throughput flattens there while latency keeps rising.',
                'Name the resource that ran out at the knee: CPU, a DB pool, a lock, a downstream rate limit. Use USE (utilisation, saturation, errors).',
                'Capacity per instance = load at the knee, minus headroom. Run at **50–70%** of the knee, not 100%.',
                'Check with Little\'s law: in-flight = arrival rate × time in system. 2,000 req/s × 0.05 s = 100 requests in flight at once.',
              ],
            },
          ],
          see: [{ story: 'load-testing', step: 5 }, { story: 'load-testing', step: 6 }],
          lessons: ['b5-perf-bottlenecks', 'b1-est-latency-throughput'],
        },
        {
          title: 'A capacity plan',
          blocks: [
            {
              kind: 'list',
              items: [
                '**Forecast** peak demand: today\'s peak × growth × event multiplier (launches, holidays).',
                '**Per-unit capacity** from the load test at the knee, with headroom of **30–50%**.',
                '**Instances** = peak ÷ per-unit capacity, plus N+1 (or one zone\'s worth) for failure.',
                '**Lead time**: how long to get more (seconds for autoscaling, weeks for a bigger database). Plan the slow parts first.',
                'Re-test after big changes. A plan from last year\'s code is a guess.',
              ],
            },
            { kind: 'warn', text: 'Test against production-like data and dependencies. An empty database and a mocked payment API make every service look fast.' },
          ],
          see: [{ story: 'load-testing', step: 2 }, { story: 'load-testing', step: 7 }, { story: 'load-testing', step: 8 }],
          lessons: ['b5-perf-capacity-planning', 'b5-strat-stateless-autoscaling'],
        },
      ],
    },
    // ---------------------------------------------------------------- profiling
    {
      title: 'Profiling a Slow Go Service',
      story: 'profiling-go',
      cards: [
        {
          title: 'Which profile?',
          blocks: [
            {
              kind: 'table',
              head: ['Symptom', 'Profile', 'Shows'],
              rows: [
                ['High CPU', 'CPU (`profile`)', 'Where on-CPU time goes, sampled ~100 times a second'],
                ['Memory grows, GC busy', 'Heap / allocs', 'Live bytes (inuse) or total allocations (alloc) by call site'],
                ['Goroutine count climbs', '`goroutine`', 'Every goroutine\'s stack: find where thousands are parked'],
                ['Slow but CPU low', 'Mutex / block', 'Time waiting for locks and channel operations'],
                ['Latency spikes, pauses', 'Execution trace', 'Scheduler, GC and syscalls on a timeline'],
              ],
            },
            { kind: 'tip', text: 'CPU low and still slow means you are waiting: on I/O, a lock, a pool or another service. A CPU profile will not show it; a trace or a block profile will.' },
          ],
          see: [{ story: 'profiling-go', step: 1 }, { story: 'profiling-go', step: 7 }],
          lessons: ['l6-cpu-profiling', 'l6-memory-profiling', 'l6-trace-basics'],
        },
        {
          title: 'Profile a live service',
          blocks: [
            {
              kind: 'code',
              code: `import (
	"log"
	"net/http"
	"net/http/pprof"
)

func startAdmin() {
	mux := http.NewServeMux()
	mux.HandleFunc("/debug/pprof/", pprof.Index)
	mux.HandleFunc("/debug/pprof/profile", pprof.Profile)
	mux.HandleFunc("/debug/pprof/trace", pprof.Trace)
	go func() {
		log.Println(http.ListenAndServe("127.0.0.1:6060", mux))
	}()
}`,
              caption: 'Serve pprof on a separate, private listener, never on the public mux. `pprof.Index` also serves heap, goroutine, mutex and block.',
            },
            {
              kind: 'list',
              items: [
                '`go tool pprof -http=:8081 http://host:6060/debug/pprof/profile?seconds=30`',
                'Mutex and block profiles are off by default: `runtime.SetMutexProfileFraction` and `runtime.SetBlockProfileRate` turn them on.',
              ],
            },
          ],
          see: [{ story: 'profiling-go', step: 2 }, { story: 'profiling-go', step: 8 }],
          lessons: ['l6-pprof-live', 'l6-pprof-tool'],
        },
        {
          title: 'Measure, change, compare',
          blocks: [
            {
              kind: 'steps',
              items: [
                'Reproduce the slowness with a number (p99, CPU %, allocs per request).',
                'Profile. Read the **flame graph** top-down: wide boxes are where time goes.',
                'Write a benchmark for the hot function.',
                'Change one thing. Run before and after with `-count=10` and compare with `benchstat`.',
                'Ship behind a canary and check the production metric moved, not just the benchmark.',
              ],
            },
            {
              kind: 'code',
              code: `func BenchmarkRender(b *testing.B) {
	page := loadFixture(b)
	b.ReportAllocs()
	for b.Loop() {
		render(io.Discard, page)
	}
}`,
              caption: '`b.Loop` (Go 1.24+) keeps setup out of the timing. Run `go test -bench=Render -count=10`.',
            },
          ],
          see: [{ story: 'profiling-go', step: 3 }, { story: 'profiling-go', step: 6 }],
          lessons: ['l6-optimization-workflow', 'l3-benchmarks', 'l3-benchmarks-compare'],
        },
        {
          title: 'Usual hot spots',
          blocks: [
            {
              kind: 'list',
              items: [
                '**JSON and reflection** on big payloads: encode once, stream, or cache the bytes.',
                '**Allocations in a loop**: preallocate slices, reuse buffers, watch values escaping to the heap.',
                '**One mutex everyone wants**: shard the map or hold the lock for less time.',
                '**N+1 queries**: the profile shows `database/sql` waits; batch or join instead.',
                '**Regex compiled per request**: compile once at package level.',
                '**GC pressure** in a container: set `GOMEMLIMIT` near the memory limit and allocate less.',
              ],
            },
          ],
          see: [{ story: 'profiling-go', step: 4 }, { story: 'profiling-go', step: 5 }],
          lessons: ['l6-allocation-reducing', 'l6-concurrency-contention', 'l6-gc-tuning'],
        },
      ],
    },
    // ---------------------------------------------------------------- migrations
    {
      title: 'Zero-downtime Schema Changes',
      story: 'zero-downtime-migrations',
      cards: [
        {
          title: 'Expand, migrate, contract',
          blocks: [
            {
              kind: 'steps',
              items: [
                '**Expand**: add the new column or table. Nullable, no rewrite. Old code ignores it.',
                '**Dual write**: deploy code that writes both old and new. Reads still use old.',
                '**Backfill**: copy old rows into the new shape in small batches.',
                '**Switch reads**: deploy code that reads new. Keep writing both, so you can roll back.',
                '**Contract**: stop writing old, wait a release, then drop the old column.',
              ],
            },
            { kind: 'tip', text: 'Ask of every step: "Can the previous version of the code still run against this schema?" During a rolling deploy both versions are live at once.' },
          ],
          see: [{ story: 'zero-downtime-migrations', step: 3 }, { story: 'zero-downtime-migrations', step: 4 }, { story: 'zero-downtime-migrations', step: 5 }, { story: 'zero-downtime-migrations', step: 9 }],
          lessons: ['b3-schema-migrations', 'l7-deployment-migrations'],
        },
        {
          title: 'Backfill in batches',
          blocks: [
            {
              kind: 'code',
              code: `func backfill(ctx context.Context, db *sql.DB) error {
	const q = "UPDATE orders SET total_cents = total * 100 WHERE id IN (SELECT id FROM orders WHERE total_cents IS NULL LIMIT $1)"
	for {
		res, err := db.ExecContext(ctx, q, 1000)
		if err != nil {
			return err
		}
		n, _ := res.RowsAffected()
		if n == 0 {
			return nil
		}
		time.Sleep(200 * time.Millisecond) // let replicas catch up
	}
}`,
              caption: 'Small transactions hold locks briefly and keep replica lag low. Make it resumable and safe to run twice.',
            },
          ],
          see: [{ story: 'zero-downtime-migrations', step: 6 }],
          lessons: ['l5-migrations', 'l5-transactions'],
        },
        {
          title: 'Safe and risky DDL (Postgres)',
          blocks: [
            {
              kind: 'table',
              head: ['Change', 'Risk', 'Safer way'],
              rows: [
                ['Add nullable column', 'Low', 'Just do it, with a `lock_timeout`'],
                ['Add column with a constant default', 'Low on 11+', 'Metadata-only since Postgres 11'],
                ['Create index', 'Blocks writes', '`CREATE INDEX CONCURRENTLY` (not inside a transaction)'],
                ['Add NOT NULL', 'Full scan under lock', 'Add `CHECK ... NOT VALID`, then `VALIDATE CONSTRAINT`'],
                ['Rename / drop column', 'Breaks running code', 'Expand-contract: new column, move code, drop later'],
                ['Change column type', 'Table rewrite', 'New column, dual write, backfill, switch'],
              ],
            },
            { kind: 'warn', text: 'A DDL statement waiting for a lock blocks every query queued behind it. Set `SET lock_timeout = \'2s\'` and retry, instead of freezing the table.' },
          ],
          see: [{ story: 'zero-downtime-migrations', step: 1 }, { story: 'zero-downtime-migrations', step: 2 }, { story: 'zero-downtime-migrations', step: 7 }, { story: 'zero-downtime-migrations', step: 8 }],
          lessons: ['b3-schema-migrations', 'b3-idx-index-design'],
        },
        {
          title: 'Before you run it',
          blocks: [
            {
              kind: 'list',
              items: [
                'Migrations run as their own step, not at app start on every instance.',
                'Rehearse on a copy of production-sized data. Time it.',
                'Watch locks, replica lag and p99 while it runs. Know the abort.',
                'Every step has a rollback; the contract step is the one-way door, so do it last and late.',
                'If `CREATE INDEX CONCURRENTLY` fails it leaves an INVALID index: drop it and retry.',
              ],
            },
          ],
          see: [{ story: 'zero-downtime-migrations', step: 7 }, { story: 'zero-downtime-migrations', step: 9 }],
          lessons: ['l7-deployment-migrations', 'b6-delivery-strategies'],
        },
      ],
    },
    // ---------------------------------------------------------------- backups
    {
      title: 'Backups & Disaster Recovery',
      story: 'backups-recovery',
      cards: [
        {
          title: 'RPO and RTO',
          blocks: [
            {
              kind: 'table',
              head: ['Term', 'Question', 'Set by'],
              rows: [
                ['RPO', 'How much data may we lose?', 'How often data leaves the machine (snapshot, WAL shipping, replication)'],
                ['RTO', 'How long may we be down?', 'How fast you can restore and switch: size, bandwidth, runbook, practice'],
              ],
            },
            { kind: 'tip', text: 'Ask the business per dataset: payments may need RPO of seconds, analytics can lose a day. Lower RPO and RTO cost more.' },
          ],
          see: [{ story: 'backups-recovery', step: 2 }],
          lessons: ['b7-ops-disaster-recovery', 'b7-res-redundancy-failover'],
        },
        {
          title: 'What protects against what',
          blocks: [
            {
              kind: 'table',
              head: ['Threat', 'Replica', 'Snapshot', 'PITR', 'Offsite immutable copy'],
              rows: [
                ['Machine dies', 'Yes', 'Slow', 'Slow', 'Slow'],
                ['Bad `DELETE` or bug corrupts rows', 'No: copies the damage', 'Loses since snapshot', 'Yes: restore to a minute before', 'Yes'],
                ['Region lost', 'If cross-region', 'If copied away', 'If archived away', 'Yes'],
                ['Ransomware / stolen admin keys', 'No', 'Maybe deleted too', 'Maybe deleted too', 'Yes'],
              ],
            },
            { kind: 'warn', text: 'A replica is not a backup. It faithfully replays every mistake within milliseconds.' },
          ],
          see: [{ story: 'backups-recovery', step: 0 }, { story: 'backups-recovery', step: 1 }, { story: 'backups-recovery', step: 6 }],
          lessons: ['b7-ops-disaster-recovery', 'b3-scale-read-replicas'],
        },
        {
          title: 'The 3-2-1 rule and PITR',
          blocks: [
            {
              kind: 'list',
              items: [
                '**3** copies of the data, on **2** kinds of storage, **1** offsite (another account and region).',
                'Make at least one copy **immutable** (object lock, write-once) so a stolen key cannot delete it.',
                '**Point-in-time recovery** = a base backup + every WAL segment since. Replay the log up to just before the mistake.',
                'Encrypt backups and keep the keys somewhere the backups are not.',
              ],
            },
          ],
          see: [{ story: 'backups-recovery', step: 3 }, { story: 'backups-recovery', step: 4 }, { story: 'backups-recovery', step: 5 }, { story: 'backups-recovery', step: 7 }],
          lessons: ['b7-ops-disaster-recovery', 'b3-tx-wal-durability', 'b6-cloud-storage'],
        },
        {
          title: 'The restore drill',
          blocks: [
            {
              kind: 'steps',
              items: [
                'Pick a date, restore the backup into a fresh environment from the runbook alone.',
                'Time each stage: fetch, restore, replay, verify, switch traffic.',
                'Verify the data: row counts, checksums, a few known records, app smoke tests.',
                'Compare the measured time to the RTO. Fix the gap, update the runbook.',
                'Repeat on a schedule (quarterly is common) and automate it if you can.',
              ],
            },
            { kind: 'tip', text: 'Nobody needs backups; everyone needs restores. A backup you have never restored is a hope, not a plan.' },
          ],
          see: [{ story: 'backups-recovery', step: 8 }, { story: 'backups-recovery', step: 10 }],
          lessons: ['b7-chaos-game-days', 'b7-ops-disaster-recovery'],
        },
      ],
    },
    // ---------------------------------------------------------------- incidents
    {
      title: 'Incidents & On-call',
      story: 'incidents-oncall',
      cards: [
        {
          title: 'Alerts worth waking for',
          blocks: [
            {
              kind: 'list',
              items: [
                '**Page on symptoms users feel**: error rate, latency, failed checkouts. Not on CPU at 80%.',
                '**Burn-rate alerts**: page when the error budget burns fast, ticket when it burns slowly.',
                'Every page is **urgent, actionable and real**. If the response is "ignore it", delete or demote the alert.',
                'Every alert links a **runbook**: what it means, how to check, how to mitigate.',
              ],
            },
            {
              kind: 'table',
              head: ['Window', 'Burn rate', 'Budget used', 'Action'],
              rows: [
                ['1 h (5 min check)', '14.4x', '2%', 'Page'],
                ['6 h (30 min check)', '6x', '5%', 'Page'],
                ['3 days (6 h check)', '1x', '10%', 'Ticket'],
              ],
            },
          ],
          see: [{ story: 'incidents-oncall', step: 0 }, { story: 'incidents-oncall', step: 1 }, { story: 'incidents-oncall', step: 6 }],
          lessons: ['b7-obs-alerting', 'b7-ops-error-budgets', 'l7-reliability-slos'],
        },
        {
          title: 'Roles in an incident',
          blocks: [
            {
              kind: 'table',
              head: ['Role', 'Does', 'Does not'],
              rows: [
                ['Incident commander', 'Owns decisions, sets priorities, calls for help', 'Debug at the keyboard'],
                ['Operations lead', 'Investigates and changes production', 'Talk to customers'],
                ['Communications', 'Status page, stakeholders, regular updates', 'Guess at causes in public'],
                ['Scribe', 'Timeline of what was seen and done', 'Edit history later'],
              ],
            },
            { kind: 'tip', text: 'In a small team one person holds two roles. The commander role still exists: someone must decide.' },
          ],
          see: [{ story: 'incidents-oncall', step: 3 }, { story: 'incidents-oncall', step: 5 }, { story: 'incidents-oncall', step: 7 }],
          lessons: ['b7-ops-incident-response', 'l7-incident-response'],
        },
        {
          title: 'Mitigate first',
          blocks: [
            {
              kind: 'steps',
              items: [
                'Declare it, name a commander, open a channel. Set a severity.',
                'Ask **"what changed?"**: deploys, flags, config, traffic, a dependency.',
                'Stop the bleeding: roll back, turn the flag off, shift traffic, shed load, scale up.',
                'Confirm recovery on the user-facing metric.',
                'Only then find the root cause, calmly, with the timeline.',
              ],
            },
            { kind: 'warn', text: 'A rollback you can do in two minutes beats a fix you understand in forty. Debug after users are fine.' },
          ],
          see: [{ story: 'incidents-oncall', step: 2 }, { story: 'incidents-oncall', step: 4 }],
          lessons: ['l7-incident-response', 'b7-ops-incident-response'],
        },
        {
          title: 'The blameless review',
          blocks: [
            {
              kind: 'list',
              items: [
                '**Timeline**: when it started, when we knew, when it was mitigated, when resolved.',
                '**Impact**: users affected, minutes, money, budget burned.',
                '**Contributing factors**, not one "root cause": the change, the missing test, the alert that did not fire.',
                '**What went well** and what was lucky.',
                '**Action items** with owners and dates, which change the system, not "be more careful".',
              ],
            },
            { kind: 'tip', text: 'Ask "how did the system let a reasonable person do this?" instead of "who did this?". People hide facts from a blame review.' },
          ],
          see: [{ story: 'incidents-oncall', step: 8 }, { story: 'incidents-oncall', step: 9 }],
          lessons: ['l7-postmortems', 'b7-ops-incident-response'],
        },
      ],
    },
    // ---------------------------------------------------------------- design docs
    {
      title: 'Design Docs & Code Review',
      story: 'design-docs-reviews',
      cards: [
        {
          title: 'A design doc outline',
          blocks: [
            {
              kind: 'steps',
              items: [
                '**Context**: the problem, who has it, why now. Numbers if you have them.',
                '**Goals and non-goals**: what success looks like and what is out of scope.',
                '**Proposal**: the design at the level a reviewer can attack: diagram, API, data model.',
                '**Alternatives considered**, and why not.',
                '**Cross-cutting**: security, privacy, failure modes, observability, cost, migration and rollback.',
                '**Open questions** and a rollout plan with milestones.',
              ],
            },
            { kind: 'tip', text: 'Write a doc when the change is hard to undo, crosses teams, or costs weeks. Skip it for a change one PR can revert.' },
          ],
          see: [{ story: 'design-docs-reviews', step: 1 }, { story: 'design-docs-reviews', step: 2 }, { story: 'design-docs-reviews', step: 3 }],
          lessons: ['b8-method-communicating', 'b2-doc-c4-diagrams'],
        },
        {
          title: 'Reviewing a design',
          blocks: [
            {
              kind: 'list',
              items: [
                'Do the **numbers** hold? Peak load, data size, growth.',
                'What is the **single point of failure**? What happens when each box or arrow fails?',
                'Where is the **source of truth** for each piece of data, and how do copies catch up?',
                'How is it **rolled out and rolled back**? What is the one-way door?',
                'How will we **know it works** in production? Which metric and alert?',
                'Is there a **simpler** design that meets the goals?',
              ],
            },
          ],
          see: [{ story: 'design-docs-reviews', step: 4 }, { story: 'design-docs-reviews', step: 10 }],
          lessons: ['b8-critique-design-review', 'b2-found-quality-attributes'],
        },
        {
          title: 'ADRs',
          blocks: [
            {
              kind: 'table',
              head: ['Field', 'Holds'],
              rows: [
                ['Title and status', '"Use Postgres for orders": proposed, accepted, superseded by ADR-12'],
                ['Context', 'The forces at the time: load, team, deadlines, constraints'],
                ['Decision', 'What we chose, in one or two sentences'],
                ['Consequences', 'What gets easier, what gets harder, what we must now do'],
              ],
            },
            { kind: 'tip', text: 'ADRs live next to the code and are never edited after acceptance. A changed mind is a new ADR that supersedes the old one.' },
          ],
          see: [{ story: 'design-docs-reviews', step: 5 }],
          lessons: ['b2-doc-adrs'],
        },
        {
          title: 'Pull requests that get reviewed well',
          blocks: [
            {
              kind: 'list',
              items: [
                '**Small**: a few hundred changed lines at most. Big PRs get skimmed and approved.',
                'One purpose per PR. Refactors separate from behaviour changes.',
                'The description says **why**, how it was tested, and how to roll back.',
                'Reviewers look for correctness, failure handling, tests, security and names, in that order. Leave formatting to `gofmt` and linters.',
                'Ship risky changes dark behind a flag so merge is not release.',
              ],
            },
          ],
          see: [{ story: 'design-docs-reviews', step: 6 }, { story: 'design-docs-reviews', step: 7 }, { story: 'design-docs-reviews', step: 8 }],
          lessons: ['l7-cicd-pipeline', 'l3-testing-basics'],
        },
      ],
    },
    // ---------------------------------------------------------------- cost
    {
      title: 'Cost-aware Design',
      story: 'cost-aware-design',
      cards: [
        {
          title: 'Where the bill comes from',
          blocks: [
            {
              kind: 'table',
              head: ['Line', 'Grows with', 'Watch for'],
              rows: [
                ['Compute', 'Instances × hours', 'Idle capacity, oversized machines, always-on dev environments'],
                ['Storage', 'GB × months × copies', 'Old snapshots, logs kept forever, no lifecycle rules'],
                ['Data transfer', 'GB leaving a zone, region or cloud', 'Egress to the internet, cross-zone chatter, NAT gateways'],
                ['Managed services', 'Requests, capacity units, seats', 'Per-request pricing at high volume'],
                ['Observability', 'Log lines, metric series, traces', 'Debug logs in production, high-cardinality labels'],
              ],
            },
          ],
          see: [{ story: 'cost-aware-design', step: 0 }, { story: 'cost-aware-design', step: 1 }, { story: 'cost-aware-design', step: 6 }],
          lessons: ['b6-cloud-managed-services', 'b6-cloud-compute'],
        },
        {
          title: 'Unit cost',
          blocks: [
            {
              kind: 'steps',
              items: [
                'Pick the unit the business sells: a request, an order, an active user, a GB stored.',
                'Unit cost = monthly cost of the service ÷ monthly units. Example: $12,000 ÷ 400M requests = $0.03 per 1,000.',
                'Track it over time. Growth is fine if the unit cost stays flat or falls.',
                'Before a design choice, estimate its unit cost at 10x today\'s volume.',
              ],
            },
            { kind: 'tip', text: 'Ask "which number on the bill grows with each new customer?" That line is where design changes pay off.' },
          ],
          see: [{ story: 'cost-aware-design', step: 1 }, { story: 'cost-aware-design', step: 8 }],
          lessons: ['b1-est-back-of-envelope', 'b5-perf-capacity-planning'],
        },
        {
          title: 'Levers',
          blocks: [
            {
              kind: 'list',
              items: [
                '**Rightsize**: match instance size to measured use; most fleets run far below their CPU.',
                '**Commit** for steady load (reserved or committed-use discounts), **spot** for interruptible batch work.',
                '**Autoscale and turn off**: scale to demand; stop non-production at night.',
                '**Cache and CDN**: a cache hit is cheaper than the database and the egress.',
                '**Keep traffic local**: same zone where safe, compress, avoid moving data between clouds.',
                '**Managed vs self-run**: count the engineer hours, on-call and upgrades, not just the invoice.',
              ],
            },
            { kind: 'warn', text: 'Do not save money by removing the redundancy that keeps you up. Price an outage hour before cutting the spare.' },
          ],
          see: [{ story: 'cost-aware-design', step: 2 }, { story: 'cost-aware-design', step: 3 }, { story: 'cost-aware-design', step: 4 }, { story: 'cost-aware-design', step: 5 }, { story: 'cost-aware-design', step: 7 }],
          lessons: ['b5-strat-stateless-autoscaling', 'b5-cache-cdn-http', 'b6-cloud-managed-services'],
        },
      ],
    },
    // ---------------------------------------------------------------- multi-tenancy
    {
      title: 'Multi-tenant Systems',
      story: 'multi-tenancy',
      cards: [
        {
          title: 'Isolation models',
          blocks: [
            {
              kind: 'table',
              head: ['Model', 'Isolation', 'Cost per tenant', 'Fits'],
              rows: [
                ['Pooled: shared tables + `tenant_id`', 'Logical only', 'Lowest', 'Many small tenants'],
                ['Schema per tenant', 'Better, same server', 'Medium; migrations × N', 'Hundreds of tenants'],
                ['Database per tenant', 'Strong data isolation', 'High', 'Big or regulated tenants'],
                ['Cell: a full stack per group', 'Strong, incl. compute', 'Highest', 'Limit blast radius; a dedicated cell for a giant'],
              ],
            },
            { kind: 'tip', text: 'Most systems mix them: pooled for the long tail, a dedicated database or cell for the few customers who pay for it or need it.' },
          ],
          see: [{ story: 'multi-tenancy', step: 1 }, { story: 'multi-tenancy', step: 7 }],
          lessons: ['b3-nosql-choosing', 'b5-part-partition-keys'],
        },
        {
          title: 'Tenant in every query',
          blocks: [
            {
              kind: 'code',
              code: `func (r *Repo) Invoice(ctx context.Context, tenantID, id int64) (Invoice, error) {
	var inv Invoice
	err := r.db.QueryRowContext(ctx,
		"SELECT id, total_cents FROM invoices WHERE tenant_id = $1 AND id = $2",
		tenantID, id).Scan(&inv.ID, &inv.TotalCents)
	return inv, err
}`,
              caption: 'Take the tenant from the authenticated request, never from the body. Make it impossible to call the repository without it.',
            },
            {
              kind: 'list',
              items: [
                'Add a second lock: Postgres row-level security keyed on a session setting.',
                'Put the tenant in cache keys, object storage paths, logs and traces.',
                'Test it: a request as tenant A for B\'s id must get 404.',
              ],
            },
          ],
          see: [{ story: 'multi-tenancy', step: 2 }, { story: 'multi-tenancy', step: 3 }, { story: 'multi-tenancy', step: 6 }],
          lessons: ['l5-authz', 'l5-repository', 'b7-sec-authz-models'],
        },
        {
          title: 'Noisy neighbours',
          blocks: [
            {
              kind: 'code',
              code: `var inflight sync.Map // tenant ID -> chan struct{}

// acquire caps in-flight requests per tenant; false means answer 429.
func acquire(tenant string) (release func(), ok bool) {
	v, _ := inflight.LoadOrStore(tenant, make(chan struct{}, 20))
	sem := v.(chan struct{})
	select {
	case sem <- struct{}{}:
		return func() { <-sem }, true
	default:
		return nil, false
	}
}`,
            },
            {
              kind: 'list',
              items: [
                '**Per-tenant rate limits and quotas** (requests, storage, jobs), sized by plan.',
                '**Fair queues**: one queue per tenant or weighted round-robin, so one bulk import does not starve everyone.',
                '**Shuffle sharding**: give each tenant a random small set of workers, so one bad tenant hurts few others.',
              ],
            },
          ],
          see: [{ story: 'multi-tenancy', step: 4 }, { story: 'multi-tenancy', step: 5 }],
          lessons: ['b5-scale-rate-limiting', 'b5-traffic-load-shedding', 'b7-res-bulkheads-degradation'],
        },
        {
          title: 'Operating many tenants',
          blocks: [
            {
              kind: 'list',
              items: [
                'Metrics by **plan or cell**, not one series per tenant: thousands of label values blow up the metrics bill.',
                'Keep a per-tenant usage table for billing and for finding the noisy one.',
                'Roll out by cell or tenant cohort: internal, then small, then large.',
                'Plan the move: a tool to migrate one tenant to a new shard or cell with no downtime.',
              ],
            },
          ],
          see: [{ story: 'multi-tenancy', step: 8 }, { story: 'multi-tenancy', step: 10 }],
          lessons: ['l7-metrics-types', 'b5-part-rebalancing'],
        },
      ],
    },
    // ---------------------------------------------------------------- api evolution
    {
      title: 'Evolving an API',
      story: 'api-evolution',
      cards: [
        {
          title: 'Compatible or breaking?',
          blocks: [
            {
              kind: 'table',
              head: ['Change', 'Verdict'],
              rows: [
                ['Add an optional field or a new endpoint', 'Compatible'],
                ['Add an enum value', 'Compatible only if clients handle unknown values'],
                ['Accept more input (looser validation)', 'Compatible'],
                ['Remove or rename a field', 'Breaking'],
                ['Change a type or unit (string to int, dollars to cents)', 'Breaking'],
                ['Make an optional field required', 'Breaking'],
                ['Change a default or the meaning of a field', 'Breaking, and silent'],
              ],
            },
            { kind: 'tip', text: 'Ask "does every client already in the wild still work, unchanged?" Old mobile app versions live for years.' },
          ],
          see: [{ story: 'api-evolution', step: 1 }, { story: 'api-evolution', step: 2 }, { story: 'api-evolution', step: 9 }],
          lessons: ['b2-api-versioning-evolution', 'l5-rest-conventions'],
        },
        {
          title: 'Protobuf and JSON rules',
          blocks: [
            {
              kind: 'list',
              items: [
                '**Never reuse a protobuf field number**. Mark removed ones `reserved` (numbers and names).',
                'Do not change a field\'s type or number. Add a new field instead.',
                'Clients are **tolerant readers**: ignore unknown fields, do not fail on new enum values.',
                'Servers are strict about what they accept in new fields and loose about old clients.',
                'Version only when you must break: `/v2/` path, or a version header.',
              ],
            },
          ],
          see: [{ story: 'api-evolution', step: 3 }, { story: 'api-evolution', step: 4 }],
          lessons: ['l7-protobuf-evolution', 'l7-protobuf-schemas', 'l7-packages-evolution'],
        },
        {
          title: 'Deprecating something',
          blocks: [
            {
              kind: 'steps',
              items: [
                'Ship the replacement and document the migration.',
                'Announce a date. Mark responses with `Deprecation` and `Sunset` headers.',
                'Measure who still calls the old one, per client, and contact them.',
                'Run short planned **brownouts** so forgotten callers notice before the end.',
                'Remove it when usage is near zero and the date has passed.',
              ],
            },
            {
              kind: 'code',
              code: `func deprecated(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Deprecation", "@1798761600") // 2027-01-01
		w.Header().Set("Sunset", "Sat, 01 Jan 2028 00:00:00 GMT")
		w.Header().Set("Link", "</v2/orders>; rel=successor-version")
		deprecatedCalls.Add(1) // count callers before you remove it
		next.ServeHTTP(w, r)
	})
}`,
              caption: '`Sunset` takes an HTTP date (RFC 8594). `Deprecation` (RFC 9745) takes a structured date such as `@1798761600`.',
            },
          ],
          see: [{ story: 'api-evolution', step: 6 }, { story: 'api-evolution', step: 7 }],
          lessons: ['b2-api-versioning-evolution', 'l5-api-docs'],
        },
        {
          title: 'Contract tests',
          blocks: [
            {
              kind: 'list',
              items: [
                'Consumers write down what they rely on; the provider\'s CI checks every change against those contracts.',
                'Check the schema diff in CI too: a removed field or reused number fails the build.',
                'Keep a minimum supported client version, and a way to tell old apps to update.',
              ],
            },
          ],
          see: [{ story: 'api-evolution', step: 8 }],
          lessons: ['l3-http-testing-handlers', 'l7-cicd-pipeline'],
        },
      ],
    },
    // ---------------------------------------------------------------- supply chain
    {
      title: 'Dependencies & Supply Chain',
      story: 'supply-chain',
      cards: [
        {
          title: 'How Go pins dependencies',
          blocks: [
            {
              kind: 'table',
              head: ['Piece', 'Does'],
              rows: [
                ['`go.mod`', 'Lists required modules and minimum versions'],
                ['MVS', 'Builds with the minimum version that satisfies everyone: repeatable, no surprise upgrades'],
                ['`go.sum`', 'Hashes of every module; a changed download fails the build'],
                ['Checksum database', 'A public log of module hashes, so everyone gets the same bytes'],
                ['`go version -m app`', 'Shows the module versions built into a binary'],
              ],
            },
            { kind: 'tip', text: 'Commit `go.sum`. Run `go mod tidy` and `go mod verify` in CI.' },
          ],
          see: [{ story: 'supply-chain', step: 2 }, { story: 'supply-chain', step: 3 }],
          lessons: ['l2-modules-versions', 'l3-deps-upgrading', 'l2-modules-deps'],
        },
        {
          title: 'Keep them healthy',
          blocks: [
            {
              kind: 'list',
              items: [
                'Before adding one, ask: is it maintained, how big, what does it pull in? A few lines of your own may beat a dependency.',
                'Run **`govulncheck`** in CI: it reports known vulnerabilities in code you actually call.',
                'Update little and often with an automated bot; big yearly jumps hurt.',
                'Pin CI actions and base images by digest, not by moving tags.',
              ],
            },
          ],
          see: [{ story: 'supply-chain', step: 0 }, { story: 'supply-chain', step: 1 }, { story: 'supply-chain', step: 4 }, { story: 'supply-chain', step: 5 }],
          lessons: ['l7-govulncheck', 'l7-dependency-hygiene', 'b7-sec-supply-chain'],
        },
        {
          title: 'Small images, signed builds',
          blocks: [
            {
              kind: 'steps',
              items: [
                'Build a static binary (`CGO_ENABLED=0`) in a multi-stage build.',
                'Copy it into a minimal base (distroless static or scratch). Run as non-root.',
                'Generate an **SBOM** (SPDX or CycloneDX) listing what is inside.',
                '**Sign** the image and attach **provenance** (who built it, from which commit), as SLSA describes.',
                'Deploy only signed images from your own pipeline; check it at admission.',
              ],
            },
            { kind: 'warn', text: 'Fewer packages in the image means fewer CVEs to triage and less for an attacker to use. A shell in a production image is a gift.' },
          ],
          see: [{ story: 'supply-chain', step: 6 }, { story: 'supply-chain', step: 7 }, { story: 'supply-chain', step: 8 }],
          lessons: ['l7-container-images', 'l7-docker-multistage', 'b7-sec-supply-chain'],
        },
      ],
    },
    // ---------------------------------------------------------------- search
    {
      title: 'Search at Scale',
      story: 'search-at-scale',
      cards: [
        {
          title: 'Why LIKE stops working',
          blocks: [
            {
              kind: 'list',
              items: [
                '`LIKE \'%shoe%\'` cannot use a B-tree index: the database scans every row.',
                'No ranking: a match in the title counts the same as one in a footnote.',
                'No language: "running" will not find "run"; typos find nothing.',
                'Middle ground: Postgres full-text (`tsvector` + GIN) or trigram indexes, for small and medium data.',
              ],
            },
          ],
          see: [{ story: 'search-at-scale', step: 0 }],
          lessons: ['b3-nosql-search', 'b3-db-indexes-btree'],
        },
        {
          title: 'The inverted index',
          blocks: [
            {
              kind: 'code',
              code: `type Index map[string]map[int64]struct{} // term -> doc IDs

func (ix Index) Add(id int64, text string) {
	for _, term := range strings.Fields(strings.ToLower(text)) {
		if ix[term] == nil {
			ix[term] = map[int64]struct{}{}
		}
		ix[term][id] = struct{}{}
	}
}`,
              caption: 'A toy: real engines also stem, drop stop words, store positions and compress the posting lists.',
            },
            {
              kind: 'list',
              items: [
                'A query looks up each term\'s posting list and intersects them.',
                '**Ranking**: BM25-style text relevance (rare terms count more), then business signals like freshness and popularity.',
                'Shard by document; each shard answers, a coordinator merges the top results.',
              ],
            },
          ],
          see: [{ story: 'search-at-scale', step: 1 }, { story: 'search-at-scale', step: 2 }, { story: 'search-at-scale', step: 3 }, { story: 'search-at-scale', step: 8 }],
          lessons: ['b3-nosql-search', 'b8-design-search-autocomplete'],
        },
        {
          title: 'Keeping the index in sync',
          blocks: [
            {
              kind: 'steps',
              items: [
                'The database stays the source of truth. The index is a derived copy.',
                'Capture changes with **CDC** or an **outbox**, never by dual-writing from the request.',
                'An indexer consumes the change stream and updates the index; it can lag by seconds.',
                'Reindex with an **alias swap**: build a new index, catch it up, flip the alias, drop the old.',
              ],
            },
            { kind: 'tip', text: 'Always keep a full rebuild path. Mapping changes, analyser changes and bugs all end in a reindex.' },
          ],
          see: [{ story: 'search-at-scale', step: 4 }, { story: 'search-at-scale', step: 5 }, { story: 'search-at-scale', step: 6 }],
          lessons: ['b4-dtx-outbox-cdc', 'l5-outbox'],
        },
        {
          title: 'Typeahead',
          blocks: [
            {
              kind: 'list',
              items: [
                'Budget: a suggestion within about **100 ms** of a keystroke, so the round trip must be short.',
                'Precompute: a **prefix trie** with the top few completions stored at each node, or **edge n-grams** in the search engine.',
                'Rank by popularity from query logs, rebuilt offline; filter out what must never be suggested.',
                'Client debounces keystrokes and caches results; the server caches hot prefixes.',
              ],
            },
          ],
          see: [{ story: 'search-at-scale', step: 7 }],
          lessons: ['b8-design-search-autocomplete', 'b5-scale-caching'],
        },
      ],
    },
    // ---------------------------------------------------------------- chaos
    {
      title: 'Chaos Engineering & Game Days',
      story: 'chaos-engineering',
      cards: [
        {
          title: 'An experiment, step by step',
          blocks: [
            {
              kind: 'steps',
              items: [
                '**Steady state**: pick a metric users feel (checkouts per minute, p99).',
                '**Hypothesis**: "If one zone loses its cache nodes, p99 stays under 400 ms."',
                '**Blast radius**: start in staging, then 1% of production traffic or one instance.',
                '**Abort conditions**: the metric value that stops the test at once, and who presses stop.',
                '**Run, watch, stop**. Compare against the hypothesis.',
                '**Fix what you found**, then widen the radius and run again.',
              ],
            },
          ],
          see: [{ story: 'chaos-engineering', step: 1 }, { story: 'chaos-engineering', step: 2 }, { story: 'chaos-engineering', step: 5 }],
          lessons: ['b7-chaos-engineering', 'l7-distributed-failure'],
        },
        {
          title: 'Faults to inject',
          blocks: [
            {
              kind: 'table',
              head: ['Fault', 'Tests'],
              rows: [
                ['Kill an instance or pod', 'Health checks, load balancer, restart, graceful shutdown'],
                ['Add latency to a dependency', 'Timeouts, retries with backoff, circuit breakers'],
                ['Return errors from a dependency', 'Fallbacks, degraded mode, alerts'],
                ['Lose a zone', 'Spread across zones, capacity headroom, failover'],
                ['Fill a disk, expire a certificate, break DNS', 'Alerts and runbooks for the boring failures'],
              ],
            },
          ],
          see: [{ story: 'chaos-engineering', step: 3 }, { story: 'chaos-engineering', step: 4 }],
          lessons: ['b7-chaos-engineering', 'b7-rel-resilience-patterns'],
        },
        {
          title: 'Fault injection in Go',
          blocks: [
            {
              kind: 'code',
              code: `func chaos(next http.Handler, failPct int, delay time.Duration) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("X-Chaos") == "" { // only opted-in test traffic
			next.ServeHTTP(w, r)
			return
		}
		time.Sleep(delay)
		if rand.IntN(100) < failPct {
			http.Error(w, "injected fault", http.StatusServiceUnavailable)
			return
		}
		next.ServeHTTP(w, r)
	})
}`,
            },
            { kind: 'warn', text: 'Strip the opt-in header at the edge so outside callers cannot trigger it, and keep a kill switch for the whole experiment.' },
          ],
          see: [{ story: 'chaos-engineering', step: 2 }, { story: 'chaos-engineering', step: 3 }],
          lessons: ['l3-middleware-pattern', 'b7-chaos-engineering'],
        },
        {
          title: 'Game days',
          blocks: [
            {
              kind: 'list',
              items: [
                'A planned session where the team rehearses a failure for real: a region failover, a restore, a lost on-call laptop.',
                'Tests **people and process** too: did the alert fire, was the runbook right, who knew what to do?',
                'Announce it, have a commander, keep a timeline, write it up like an incident.',
                'Good first game day: restore yesterday\'s backup and time it.',
              ],
            },
          ],
          see: [{ story: 'chaos-engineering', step: 6 }, { story: 'chaos-engineering', step: 7 }, { story: 'chaos-engineering', step: 8 }],
          lessons: ['b7-chaos-game-days', 'b7-ops-incident-response'],
        },
      ],
    },
    // ---------------------------------------------------------------- dynamic config
    {
      title: 'Dynamic Config & Kill Switches',
      story: 'dynamic-config',
      cards: [
        {
          title: 'Swap a whole version, atomically',
          blocks: [
            {
              kind: 'code',
              code: `var current atomic.Pointer[Config]

func apply(raw []byte) error {
	next, err := parseAndValidate(io.LimitReader(bytes.NewReader(raw), 1<<20))
	if err != nil {
		rejected.Add(1) // alert on this; keep serving the current version
		return err
	}
	current.Store(next) // a fresh struct per version, never edited in place
	return saveLastKnownGood(raw)
}

// In a handler: c := current.Load(), then use c for the whole request.`,
              caption: 'Handlers load the pointer once per request, so no request sees half an update. Parsing must return errors, never panic.',
            },
            { kind: 'tip', text: 'Static is fine for what never changes while the process runs (listen port, region). Make dynamic only the knobs you need to turn *during* an incident: timeouts, retry counts, optional features.' },
          ],
          see: [{ story: 'dynamic-config', step: 0 }, { story: 'dynamic-config', step: 1 }, { story: 'dynamic-config', step: 4 }],
          lessons: ['l5-configuration', 'l4-atomics'],
        },
        {
          title: 'A config change is a deploy',
          blocks: [
            {
              kind: 'steps',
              items: [
                '**In git, reviewed**: every change is a pull request with the diff in front of a second person. History is the audit log.',
                '**CI**: check a schema (types, ranges, size, cross-field rules such as retries × timeout < deadline) and load the file with **the service\'s own parser**.',
                '**Each server checks again**: it may run an older or newer binary. On failure it rejects, keeps the current version and counts it.',
                '**Staged push**: one host → one zone → one region → all, with a bake time at each stage and an automatic halt if errors, latency or restarts get worse.',
                '**Rollback is a push** of the previous version through the same machinery, on a fast path, pre-approved.',
                '**Watch config version per host**: alert when versions stay mixed too long or any host rejects.',
              ],
            },
            { kind: 'warn', text: 'Fast, global delivery is what makes config useful, and what turns one malformed entry into a fleet-wide crash loop with no healthy server left.' },
          ],
          see: [{ story: 'dynamic-config', step: 2 }, { story: 'dynamic-config', step: 3 }, { story: 'dynamic-config', step: 5 }, { story: 'dynamic-config', step: 9 }],
          lessons: ['b6-delivery-strategies', 'l5-configuration'],
        },
        {
          title: 'Fail safe: last known good and kill switches',
          blocks: [
            {
              kind: 'list',
              items: [
                '**Last known good**: write each version that passed validation to local disk (temp file, then `os.Rename`). A restart while the config service is down boots from it.',
                '**Static stability**: the data plane keeps serving on what it has while the control plane is broken.',
                '**Defaults on purpose**: no config at all means chosen defaults, never Go zero values. A zero timeout or a zero rate limit is an outage.',
                'Decide the safe direction per knob and write it next to the field: a fraud check defaults on, a widget defaults off.',
              ],
            },
            {
              kind: 'table',
              head: ['', 'Ordinary config', 'Kill switch'],
              rows: [
                ['Purpose', 'Tune behaviour', 'Turn one optional or risky thing off'],
                ['Speed', 'Staged, about an hour', 'Seconds, no staging: "off" is the tested direction'],
                ['Store', 'Config service and pipeline', 'A tiny separate store that works when they are broken'],
                ['Proof', 'Tests and canaries', 'In the runbook, flipped in game days'],
              ],
            },
          ],
          see: [{ story: 'dynamic-config', step: 6 }, { story: 'dynamic-config', step: 7 }, { story: 'dynamic-config', step: 8 }],
          lessons: ['b7-res-bulkheads-degradation', 'b7-ops-incident-response'],
        },
        {
          title: 'What does not belong in it',
          blocks: [
            {
              kind: 'table',
              head: ['Thing', 'Where it goes', 'Why'],
              rows: [
                ['Passwords, API keys', 'A secrets manager', 'Access control, rotation and audit; never in diffs or logs'],
                ['Per-user targeting, experiments', 'Feature-flag tooling', 'Sticky assignment and exposure logging'],
                ['Listen address, sizes fixed at start-up', 'Static config', 'A runtime change would silently do nothing'],
                ['A hand edit on one host', 'Nowhere', 'Drift: the repo is the source of truth, the pipeline the only writer'],
              ],
            },
            { kind: 'tip', text: 'Every dynamic knob is a code path: test both values, give it an owner, delete it when unused. A switch nobody flipped in two years may not do what its name says.' },
          ],
          see: [{ story: 'dynamic-config', step: 10 }],
          lessons: ['b6-k8s-config-probes', 'l5-configuration'],
        },
      ],
    },
    // ---------------------------------------------------------------- production readiness
    {
      title: 'Production Readiness Reviews',
      story: 'production-readiness',
      cards: [
        {
          title: 'The checklist',
          blocks: [
            {
              kind: 'table',
              head: ['Item', 'Question to answer', 'Done looks like'],
              rows: [
                ['SLOs', 'What does good mean to the caller?', 'SLIs at the gateway; a target and an error budget'],
                ['Dashboard', 'Can a stranger read it at 03:00?', 'Budget left, golden signals, dependencies, deploy markers'],
                ['Alerts', 'Who is paged, on what?', 'Burn-rate pages, each with a runbook'],
                ['Capacity', 'Where is the knee, and the forecast peak?', 'A load test and dated fixes for the gap'],
                ['Failure modes', 'What if each dependency is down, slow or wrong?', 'Hard, soft or async, decided on purpose'],
                ['Dependencies', 'Whose limits do we use?', 'Each owner has our forecast'],
                ['Security', 'Who could read what?', 'Threat model, ownership checks, secrets, no PII in logs'],
                ['Rollback', 'How do we undo it, even after a migration?', 'Rehearsed once; expand-contract; version visible'],
                ['Ownership', 'Who carries the pager?', 'A team, a rotation, an escalation path'],
                ['Cost', 'What does it cost per month and per unit?', 'An estimate and a budget alert'],
              ],
            },
            { kind: 'tip', text: 'Run it as a conversation with someone who did not build the service, scaled by risk, and write the answers in the repo. Every incident adds a question, such as "who else reads or writes our data?"' },
          ],
          see: [{ story: 'production-readiness', step: 1 }, { story: 'production-readiness', step: 2 }, { story: 'production-readiness', step: 11 }],
          lessons: ['l7-reliability-slos', 'b7-rel-observability-slos'],
        },
        {
          title: 'Define good, then page on it',
          blocks: [
            {
              kind: 'steps',
              items: [
                'Pick SLIs users feel, measured at the gateway: share of requests that succeed, share answered within 300 ms.',
                'Agree an SLO with the caller: 99.9% over 28 days leaves about **40 minutes** of budget.',
                'One dashboard: SLO and budget on top, then traffic, errors, latency percentiles, saturation (pool, goroutines), then each dependency.',
                'Page on burn rate with a long and a short window (say 1 h and 5 min); slow burns open a ticket.',
                'Every page links a runbook: meaning, first graphs, safe first moves, who to escalate to.',
                'Fire the alert in staging and check it reaches a phone before launch.',
              ],
            },
          ],
          see: [{ story: 'production-readiness', step: 3 }, { story: 'production-readiness', step: 4 }],
          lessons: ['b7-obs-alerting', 'l7-reliability-slos'],
        },
        {
          title: 'Hard, soft and async dependencies',
          blocks: [
            {
              kind: 'table',
              head: ['Kind', 'Example', 'When it fails'],
              rows: [
                ['Hard', 'The service\'s own database', 'Fail fast with a clear `503`; do not hang'],
                ['Soft', 'A tax-rate or pricing lookup', 'Serve the last good value; count every fallback'],
                ['Async', 'An email queue', 'Jobs wait and retry; nobody\'s request blocks on it'],
              ],
            },
            {
              kind: 'list',
              items: [
                '**Liveness**: is this process stuck? **Readiness**: should this instance get traffic, judged on local state only.',
                'A readiness check on a soft dependency pulls every instance out at once when it blips.',
                'Every outbound call gets a deadline inside your own latency target. Go\'s zero-value `http.Client` has no timeout.',
                'Retry only idempotent calls, with backoff, jitter and a budget.',
              ],
            },
          ],
          see: [{ story: 'production-readiness', step: 6 }, { story: 'production-readiness', step: 7 }],
          lessons: ['l7-k8s-probes-shutdown', 'l3-http-client-production'],
        },
        {
          title: 'Capacity, security, rollback, owner, cost',
          blocks: [
            {
              kind: 'list',
              items: [
                '**Capacity**: load test to the knee; check launch peak *and* the yearly sale; count batch readers too. Tell each dependency your forecast.',
                '**Security**: short threat model; test that user A gets 404 for user B\'s object; secrets from a manager; least-privilege DB roles; agreed retention.',
                '**Rollback**: rehearse it once in staging; canary plus a flag for risky paths; expand-contract migrations; if rollback is impossible, write the roll-forward plan.',
                '**Version visible**: stamp the commit into the binary so anyone can see what is running.',
                '**Owner**: a named team and a rotation big enough that nobody is paged every other week.',
                '**Cost**: monthly estimate, cost per thousand requests, a budget alert. Log volume is often the surprise.',
              ],
            },
          ],
          see: [{ story: 'production-readiness', step: 5 }, { story: 'production-readiness', step: 8 }, { story: 'production-readiness', step: 9 }, { story: 'production-readiness', step: 10 }],
          lessons: ['b5-perf-capacity-planning', 'b7-sec-threat-modeling', 'l6-linker-flags'],
        },
      ],
    },
    // ---------------------------------------------------------------- testing deeply
    {
      title: 'Testing Go Beyond Examples',
      story: 'testing-go-deeply',
      cards: [
        {
          title: 'Which technique finds what',
          blocks: [
            {
              kind: 'table',
              head: ['Technique', 'Finds', 'When it runs'],
              rows: [
                ['Example (table) tests', 'Bugs you already imagined', 'Every PR'],
                ['Property tests', 'Inputs that break a stated rule', 'Every PR, fixed iterations, seed printed'],
                ['Fuzzing (`testing.F`)', 'Panics and odd inputs in parsers', 'Seed corpus every PR; fuzzing nightly'],
                ['Leak checks (goleak)', 'Goroutines still running after a test', 'Every PR'],
                ['Race detector (`-race`)', 'Data races on paths that ran concurrently', 'Every PR, in its own job'],
                ['`testing/synctest`', 'Timing logic, without real sleeps', 'Every PR'],
                ['Mutation testing', 'Assertions that check nothing', 'Nightly or on changed packages'],
              ],
            },
            { kind: 'warn', text: 'Coverage says a line ran, not which values went through it, nor whether any assertion cared. 91% coverage can miss a refund that flips sign.' },
          ],
          see: [{ story: 'testing-go-deeply', step: 0 }, { story: 'testing-go-deeply', step: 1 }, { story: 'testing-go-deeply', step: 9 }],
          lessons: ['l3-table-tests', 'l3-testing-coverage-examples'],
        },
        {
          title: 'Properties and fuzz targets',
          blocks: [
            {
              kind: 'list',
              items: [
                '**Round trip**: `decode(encode(x)) == x`, for parsers and codecs.',
                '**Invariant**: always true of the output (shares of a split add up to the total).',
                '**Oracle**: agrees with a slow, obviously correct version.',
                '**Metamorphic**: a known input change predicts the output change (a discount never raises the price).',
                'Bias generators toward edges: 0, ±1, ±99, ±100, the integer limits. `testing/quick` draws uniformly and does not shrink.',
              ],
            },
            {
              kind: 'code',
              code: `func FuzzParse(f *testing.F) {
	for _, s := range []string{"12.34", "-0.50", "0", "5."} {
		f.Add(s)
	}
	f.Fuzz(func(t *testing.T, s string) {
		c, err := Parse(s) // must never panic
		if err != nil {
			return
		}
		back, err := Parse(Format(c))
		if err != nil || back != c {
			t.Fatalf("round trip %q: got %d, %v; want %d", s, back, err, c)
		}
	})
}`,
              caption: 'Run `go test -run=^$ -fuzz=FuzzParse -fuzztime=10m ./money`. Commit the failing inputs Go writes to `testdata/fuzz/`; plain `go test` replays them.',
            },
          ],
          see: [{ story: 'testing-go-deeply', step: 2 }, { story: 'testing-go-deeply', step: 3 }, { story: 'testing-go-deeply', step: 4 }, { story: 'testing-go-deeply', step: 5 }],
          lessons: ['l3-fuzzing', 'l3-fixtures-golden'],
        },
        {
          title: 'Leaks, races and time',
          blocks: [
            {
              kind: 'list',
              items: [
                '**Leaks**: `goleak.VerifyTestMain(m)` (go.uber.org/goleak) fails a test that leaves goroutines behind. Test the timeout path, where the caller stops listening.',
                '**Races**: `-race` only reports races that actually ran concurrently, so call the code from several goroutines. Expect roughly 5–10× memory and 2–20× time.',
                '**Time**: `synctest.Test` (Go 1.25+) runs code in a bubble with a fake clock that jumps when every goroutine is blocked; `synctest.Wait` waits for them to settle.',
              ],
            },
            {
              kind: 'code',
              code: `func TestBackoff(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		start, calls := time.Now(), 0
		_ = retry.Do(context.Background(), func() error {
			calls++
			return errTemporary
		})
		if got := time.Since(start); got != 7*time.Second || calls != 4 {
			t.Fatalf("waited %v over %d calls; want 7s over 4", got, calls)
		}
	})
}`,
              caption: '`retry.Do` is our own package: 4 attempts doubling from 1 s. Exact timing, in microseconds of real time.',
            },
          ],
          see: [{ story: 'testing-go-deeply', step: 6 }, { story: 'testing-go-deeply', step: 7 }, { story: 'testing-go-deeply', step: 8 }],
          lessons: ['l4-goroutine-leaks', 'l4-race-detector', 'l4-synctest'],
        },
        {
          title: 'Hunting a flaky test',
          blocks: [
            {
              kind: 'steps',
              items: [
                'Reproduce: `go test -run=TestX -count=500 -race ./pkg` (`-count` also skips the test cache).',
                'Change the order: `-shuffle=on` prints a seed; `-shuffle=SEED` (the printed number) replays the failing order.',
                'Change scheduling: `-cpu=1,4`.',
                'Fix the cause: no shared mutable globals; fresh values per test, `t.Cleanup`, `t.TempDir`, port 0, fake clocks.',
                'While it is being fixed, quarantine it with an owner and a deadline. Never retry until green.',
              ],
            },
            { kind: 'tip', text: 'Usual Go flake causes: test order and globals, real time, map order, fixed ports, parallel subtests sharing state, goroutines outliving the test.' },
          ],
          see: [{ story: 'testing-go-deeply', step: 10 }],
          lessons: ['l3-table-tests-parallel', 'l3-testing-basics'],
        },
      ],
    },
    // ---------------------------------------------------------------- team delivery
    {
      title: 'Trunk-based Delivery & Tech Debt',
      story: 'team-delivery',
      cards: [
        {
          title: 'Long branches or trunk',
          blocks: [
            {
              kind: 'table',
              head: ['', 'Long-lived branches', 'Trunk-based'],
              rows: [
                ['Branch life', 'Weeks', 'Hours; merged to `main` at least daily'],
                ['Conflicts', 'All on merge day; the worst compile and behave wrong', 'Small, fresh, while the author remembers'],
                ['PR size', 'Thousands of lines, skimmed', 'A few hundred or less, reviewed within hours'],
                ['Unfinished work', 'Hidden on the branch', 'Merged dark behind a flag'],
                ['Price', 'Integration bugs in one big release', 'Fast CI, quick reviews, `main` always green'],
              ],
            },
            { kind: 'tip', text: 'Size test for a PR: can the reviewer say what it does in one sentence without "and"? Split refactor, behaviour and clean-up.' },
          ],
          see: [{ story: 'team-delivery', step: 1 }, { story: 'team-delivery', step: 2 }, { story: 'team-delivery', step: 3 }],
          lessons: ['b6-delivery-cicd', 'l7-cicd-pipeline'],
        },
        {
          title: 'Merge work that is not finished',
          blocks: [
            {
              kind: 'list',
              items: [
                '**Feature flag**: deploy the code switched off; release to staff, then a few percent, then everyone. Deploy and release become separate decisions.',
                'Every flag gets an owner and a removal date when it is added.',
              ],
            },
            {
              kind: 'steps',
              items: [
                '**Branch by abstraction**: put an interface in front of the old part.',
                'Move callers onto the interface, one small PR at a time.',
                'Build the new implementation behind the same interface.',
                'Shift traffic with a flag, a slice at a time.',
                'Delete the old implementation and the flag.',
              ],
            },
          ],
          see: [{ story: 'team-delivery', step: 4 }, { story: 'team-delivery', step: 5 }],
          lessons: ['l7-dependency-inversion', 'b6-delivery-strategies'],
        },
        {
          title: 'Green main, one repo or many',
          blocks: [
            {
              kind: 'list',
              items: [
                'CI in about ten minutes: `go vet`, `go test -race ./...`, a build, with the build cache kept.',
                'A **merge queue** tests each PR on top of those ahead of it. Required checks, a review, `CODEOWNERS`, no direct pushes.',
                '`main` broke? **Revert first, debug second.**',
              ],
            },
            {
              kind: 'table',
              head: ['', 'Monorepo', 'Polyrepo'],
              rows: [
                ['Cross-cutting change', 'One atomic commit', 'A tagged release plus an upgrade PR per repo'],
                ['Versions', 'One of each dependency', 'Drift between services'],
                ['Cost moves into', 'Build tooling, selective CI, ownership files', 'Coordination between repos'],
                ['In Go', 'Start with one module; `go.work` for local multi-module edits', 'Tags and `go get mod@vX.Y.Z`; `/v2` for breaks'],
              ],
            },
          ],
          see: [{ story: 'team-delivery', step: 6 }, { story: 'team-delivery', step: 7 }, { story: 'team-delivery', step: 8 }],
          lessons: ['l3-deps-workspaces-tools', 'l7-cicd-pipeline'],
        },
        {
          title: 'Tech debt, on purpose',
          blocks: [
            {
              kind: 'list',
              items: [
                'Debt is borrowed speed. Deliberate, recorded debt is a tool; hidden debt is an unpriced risk that gets paid by outage.',
                'Keep a **register**: where, interest (incidents, hours, slowed changes, exposure), cost to fix, risk, owner.',
                'Rank by **interest**, not ugliness. An untouched messy package costs little; a hack in the hot path costs every week.',
                'Pay steadily: a fixed slice of each cycle (often 10–20%), using strangler fig and branch by abstraction for big items.',
                '**Fitness functions** keep it paid: CI checks such as "no flag past its removal date" or "nothing imports the deleted package".',
                'Watch the four DORA keys: deploy frequency, lead time, change failure rate, time to restore.',
              ],
            },
            { kind: 'warn', text: 'A date-based check can turn CI red for someone who never touched that flag. Warn early, or run it nightly and open a ticket for the owner.' },
          ],
          see: [{ story: 'team-delivery', step: 9 }, { story: 'team-delivery', step: 10 }, { story: 'team-delivery', step: 11 }],
          lessons: ['b2-evo-fitness-functions', 'b2-evo-strangler-fig'],
        },
      ],
    },
    // ---------------------------------------------------------------- ml serving
    {
      title: 'Serving ML & LLM Features',
      story: 'ml-serving',
      cards: [
        {
          title: 'Size it in tokens',
          blocks: [
            {
              kind: 'steps',
              items: [
                'Peak questions × tokens: 40/s × 1,500 input = 60k tokens/s read; 40/s × 300 output = **12k tokens/s written**.',
                'Output tokens are the expensive part: produced one step at a time.',
                'Measure tokens per second per GPU for *your* model (say ~2,000 when batched, illustrative) → 6 GPUs, 8 with headroom.',
                'Bill: 8 × 730 h × $3 per GPU-hour ≈ $17.5k a month (illustrative).',
                'Track two latencies: **time to first token** (what users feel) and time to last token (how long a GPU is busy).',
              ],
            },
            { kind: 'tip', text: 'Split the work: a stateless Go gateway (auth, prompt building, limits, timeouts, billing) on cheap CPUs, and a model server (vLLM, TGI, Triton and the like) that only owns the GPU.' },
          ],
          see: [{ story: 'ml-serving', step: 0 }, { story: 'ml-serving', step: 1 }, { story: 'ml-serving', step: 2 }],
          lessons: ['b1-est-back-of-envelope', 'b5-perf-capacity-planning'],
        },
        {
          title: 'Batch the GPU, stream the answer',
          blocks: [
            {
              kind: 'list',
              items: [
                'One answer in flight wastes most of the GPU: each token reads all the weights from memory.',
                '**Dynamic batching**: send when `maxSize` requests are waiting or `maxWait` has passed (say 32 or 10 ms). `maxWait` is the latency guard.',
                '**Continuous batching** lets answers join and leave between token steps; the KV cache in GPU memory caps the batch.',
                'Measure tokens per second per GPU, not "utilisation".',
              ],
            },
            {
              kind: 'code',
              code: `w.Header().Set("Content-Type", "text/event-stream")
rc := http.NewResponseController(w)
for tok := range model.Generate(r.Context(), prompt) {
	if _, err := fmt.Fprintf(w, "data: %s\\n\\n", tok); err != nil {
		return // client gone: the cancelled context stops generation
	}
	if err := rc.Flush(); err != nil {
		return
	}
}`,
              caption: 'Server-sent events. Pass `r.Context()` all the way down so a closed tab stops GPU work, and set long-stream write deadlines per route, not with a server-wide `WriteTimeout`.',
            },
          ],
          see: [{ story: 'ml-serving', step: 3 }, { story: 'ml-serving', step: 4 }, { story: 'ml-serving', step: 5 }],
          lessons: ['l5-responses-streaming', 'l4-select-timeouts'],
        },
        {
          title: 'Limits, caches and retrieval',
          blocks: [
            {
              kind: 'table',
              head: ['Piece', 'Do', 'Trap'],
              rows: [
                ['Rate limit', 'Tokens per minute per tenant plus a monthly quota; reserve input + `max_tokens`, refund the unused part', 'Requests-per-second limits let one huge prompt eat the fleet; character counts can be off by 2× or more'],
                ['Exact cache', 'Key on tenant, model version, template version, normalised question, parameters', 'Forgetting a version serves answers from the old model'],
                ['Semantic cache', 'High threshold, per tenant, no personal data, flushed when articles or model change', '"Enable" and "disable" 2FA sit close together: a confident wrong answer'],
                ['Vector search', 'Approximate nearest neighbour (HNSW, IVF); measure recall on a labelled set', 'Filtering by tenant *after* top-k leaves zero results; forgetting it leaks data'],
              ],
            },
          ],
          see: [{ story: 'ml-serving', step: 6 }, { story: 'ml-serving', step: 7 }, { story: 'ml-serving', step: 8 }],
          lessons: ['b5-scale-rate-limiting', 'b5-scale-caching', 'b3-nosql-search'],
        },
        {
          title: 'Overload, new models, day two',
          blocks: [
            {
              kind: 'list',
              items: [
                '**Two deadlines**: first token within ~2 s, whole answer within ~60 s (illustrative). Cap the batcher queue.',
                '**Fallback ladder**: a smaller model, then the matching articles with no generated answer. Shed the free plan before paying customers.',
                'New GPU servers take minutes to load weights: keep headroom for that and pre-warm before planned launches.',
                '**New model**: offline eval on graded real questions → shadow traffic → 5% canary watching thumbs-down, refusals, TTFT and tokens per answer. Keep the old model loaded so rollback is routing.',
                '**Security**: treat model output as untrusted (escape it, no extra permissions); prompt injection can arrive in retrieved text too. Do not log raw prompts by default.',
                '**Watch**: p95 TTFT and errors (page), queue depth, tokens/s per GPU, cache hits, fallback rate, cost per thousand answers.',
              ],
            },
          ],
          see: [{ story: 'ml-serving', step: 9 }, { story: 'ml-serving', step: 10 }, { story: 'ml-serving', step: 11 }],
          lessons: ['b7-res-bulkheads-degradation', 'b6-delivery-strategies', 'b7-sec-threat-modeling'],
        },
      ],
    },
    // ---------------------------------------------------------------- numbers
    {
      title: 'Numbers to remember',
      cards: [
        {
          title: 'Load and capacity',
          blocks: [
            {
              kind: 'numbers',
              items: [
                { value: '30–50%', label: 'Headroom to keep above forecast peak' },
                { value: '~70–80%', label: 'Utilisation where queueing delay starts to climb fast (rule of thumb)' },
                { value: '4x / 9x', label: 'Queue wait vs service time at 80% / 90% busy (simple single-queue model)' },
                { value: 'L = λW', label: 'In flight = arrival rate × time in system (Little\'s law)' },
                { value: 'hours', label: 'Length of a soak test to surface leaks' },
              ],
            },
          ],
          see: [{ story: 'load-testing', step: 5 }, { story: 'load-testing', step: 7 }, { story: 'load-testing', step: 9 }],
          lessons: ['b5-perf-capacity-planning', 'b1-est-latency-throughput'],
        },
        {
          title: 'Profiling and changes',
          blocks: [
            {
              kind: 'numbers',
              items: [
                { value: '~100 Hz', label: 'Go CPU profile sampling rate' },
                { value: '30 s', label: 'Default CPU profile length from `/debug/pprof/profile`' },
                { value: '10', label: 'Benchmark runs (`-count=10`) for a useful benchstat comparison' },
                { value: '1k–10k', label: 'Rows per backfill batch (tune by lock time and replica lag)' },
                { value: '~2 s', label: 'A typical `lock_timeout` for DDL on a busy table (illustrative)' },
              ],
            },
          ],
          see: [{ story: 'profiling-go', step: 6 }, { story: 'zero-downtime-migrations', step: 6 }],
          lessons: ['l6-cpu-profiling', 'l3-benchmarks-compare', 'b3-schema-migrations'],
        },
        {
          title: 'Recovery and reliability',
          blocks: [
            {
              kind: 'numbers',
              items: [
                { value: '43 min', label: 'Monthly error budget at 99.9% (30 days)' },
                { value: '4.3 min', label: 'Monthly error budget at 99.99%' },
                { value: '14.4x', label: 'Burn rate that pages over 1 hour (2% of a 30-day budget)' },
                { value: '~1.5 h', label: 'Time to copy 1 TB at 200 MB/s, before any replay or checks' },
                { value: '3-2-1', label: 'Copies, kinds of storage, offsite copies' },
                { value: 'quarterly', label: 'A common restore-drill cadence' },
              ],
            },
          ],
          see: [{ story: 'incidents-oncall', step: 1 }, { story: 'backups-recovery', step: 5 }, { story: 'backups-recovery', step: 8 }],
          lessons: ['b7-ops-error-budgets', 'b7-ops-disaster-recovery'],
        },
        {
          title: 'Cost, APIs and search',
          blocks: [
            {
              kind: 'numbers',
              items: [
                { value: '~$0.01–0.1 / GB', label: 'Cloud data transfer, cross-zone to internet egress (order of magnitude)' },
                { value: '60–90%', label: 'Typical spot discount, for work that can be interrupted' },
                { value: 'years', label: 'How long old mobile app versions keep calling your API' },
                { value: '~100 ms', label: 'Typeahead budget per keystroke' },
                { value: '~400 lines', label: 'Rough upper bound for a PR that gets a careful review' },
              ],
            },
          ],
          see: [{ story: 'cost-aware-design', step: 7 }, { story: 'api-evolution', step: 9 }, { story: 'search-at-scale', step: 7 }, { story: 'design-docs-reviews', step: 6 }],
          lessons: ['b6-cloud-managed-services', 'b8-design-search-autocomplete'],
        },
        {
          title: 'Config, readiness, tests, delivery, ML',
          blocks: [
            {
              kind: 'numbers',
              items: [
                { value: '~10 s vs ~1 h', label: 'Kill-switch flip vs a staged config push through every stage (illustrative)' },
                { value: '~10 min', label: 'Bake time per config stage before the gate opens (illustrative)' },
                { value: '~40 min', label: 'Error budget for 99.9% over 28 days' },
                { value: '5–10× / 2–20×', label: 'Race-detector memory / run-time overhead (Go docs)' },
                { value: '~10 min', label: 'CI target when everyone merges to trunk daily' },
                { value: '10–20%', label: 'A common share of each cycle reserved for tech debt' },
                { value: '~2,000 tok/s', label: 'Output tokens per GPU when batched (illustrative; measure your model)' },
                { value: '32 / 10 ms', label: 'Dynamic batch size / maximum wait (illustrative)' },
                { value: '~2 s / ~60 s', label: 'First-token and whole-answer deadlines for a chat answer (illustrative)' },
              ],
            },
          ],
          see: [{ story: 'dynamic-config', step: 5 }, { story: 'dynamic-config', step: 7 }, { story: 'production-readiness', step: 3 }, { story: 'testing-go-deeply', step: 7 }, { story: 'team-delivery', step: 11 }, { story: 'ml-serving', step: 4 }],
          lessons: ['l5-configuration', 'l4-race-detector', 'b5-perf-capacity-planning'],
        },
      ],
    },
    // ---------------------------------------------------------------- symptoms
    {
      title: 'If you see this',
      cards: [
        {
          title: 'Performance and capacity',
          blocks: [
            {
              kind: 'symptoms',
              rows: [
                { see: 'Load test looks great, production p99 is awful', likely: 'Closed-model tool hid queueing (coordinated omission), or test data was tiny', act: 'Use an open, rate-based generator and production-sized data' },
                { see: 'Throughput flat while latency climbs', likely: 'Past the knee: one resource is saturated', act: 'Find it with USE; add capacity or remove the bottleneck; shed load above it' },
                { see: 'Slow, but CPU is low', likely: 'Waiting on locks, a pool or a dependency', act: 'Block and mutex profiles, a trace, pool wait metrics' },
                { see: 'Memory and goroutines grow for hours', likely: 'A leak: goroutines blocked forever, unbounded cache', act: 'Goroutine and heap profiles a few hours apart; diff them' },
              ],
            },
          ],
          see: [{ story: 'load-testing', step: 4 }, { story: 'load-testing', step: 5 }, { story: 'profiling-go', step: 7 }],
          lessons: ['b5-perf-bottlenecks', 'l6-pprof-live', 'l4-goroutine-leaks'],
        },
        {
          title: 'Changes and operations',
          blocks: [
            {
              kind: 'symptoms',
              rows: [
                { see: 'All queries on a table hang during a deploy', likely: 'A migration waiting for a lock, blocking everything behind it', act: 'Cancel it; rerun with `lock_timeout`, concurrently, or expand-contract' },
                { see: 'Errors right after a rolling deploy, then they stop', likely: 'Old and new code disagree with the schema or payload', act: 'Make each step compatible with the previous version' },
                { see: 'Restore took far longer than the RTO', likely: 'Never drilled; size and bandwidth grew', act: 'Drill on a schedule; faster restore path or smaller datasets' },
                { see: 'Pager fires all night, nobody acts', likely: 'Alerts on causes, not symptoms; no burn-rate alerting', act: 'Delete or demote; page on SLO burn with a runbook' },
                { see: 'Same incident happens again', likely: 'Review blamed a person; actions had no owner', act: 'Blameless review with owned, dated system fixes' },
              ],
            },
          ],
          see: [{ story: 'zero-downtime-migrations', step: 1 }, { story: 'backups-recovery', step: 8 }, { story: 'incidents-oncall', step: 0 }, { story: 'incidents-oncall', step: 9 }],
          lessons: ['l7-deployment-migrations', 'b7-obs-alerting', 'l7-postmortems'],
        },
        {
          title: 'Tenants, APIs, dependencies, search',
          blocks: [
            {
              kind: 'symptoms',
              rows: [
                { see: 'One customer\'s import slows everyone', likely: 'Shared queue or pool with no per-tenant limits', act: 'Per-tenant limits, fair queues, or move them to their own cell' },
                { see: 'Old app versions crash after a release', likely: 'A breaking change: renamed field, new required field', act: 'Roll back; add, never rename; contract tests in CI' },
                { see: 'Cloud bill grows faster than traffic', likely: 'Egress, cross-zone traffic, logs or idle capacity', act: 'Compute unit cost per line; fix the line that grows' },
                { see: 'Scanner reports a CVE in a dependency', likely: 'Vulnerable version in `go.sum`', act: 'Run govulncheck to see if you call it; upgrade, rebuild, redeploy' },
                { see: 'Search shows deleted or stale items', likely: 'Index fed by dual writes that failed, or indexer lagging', act: 'Feed the index from CDC or an outbox; alert on lag; reindex' },
              ],
            },
          ],
          see: [{ story: 'multi-tenancy', step: 4 }, { story: 'api-evolution', step: 1 }, { story: 'cost-aware-design', step: 0 }, { story: 'supply-chain', step: 4 }, { story: 'search-at-scale', step: 4 }],
          lessons: ['b5-scale-rate-limiting', 'b2-api-versioning-evolution', 'l7-govulncheck'],
        },
        {
          title: 'Config, readiness, tests, delivery, ML',
          blocks: [
            {
              kind: 'symptoms',
              rows: [
                { see: 'Whole fleet crash-loops a minute after a config change', likely: 'A malformed value pushed everywhere at once; the parser panics', act: 'Push the previous version; then server-side validation, last known good, staged pushes' },
                { see: 'A config change does nothing on some hosts', likely: 'A knob read only at start-up, or a hand edit drifted from the repo', act: 'Version-per-host dashboard; keep static knobs static; the pipeline is the only writer' },
                { see: 'Every instance leaves the load balancer when a minor service blips', likely: 'Readiness checks a soft dependency', act: 'Readiness on local state only; degrade on the soft dependency' },
                { see: 'Paged at 03:00 for a service nobody on call knows', likely: 'No readiness review: no runbook, owner or dashboard', act: 'Mitigate, then run the review: SLOs, burn alerts, runbooks, owner' },
                { see: 'A test fails one run in forty, never locally', likely: 'Shared globals and test order, or real time', act: '`-count`, `-shuffle` with the seed, `t.Cleanup`, synctest' },
                { see: 'Goroutines climb for days in production', likely: 'A goroutine blocked on a send after its caller timed out', act: 'Buffered result channel or select on `ctx.Done()`; goleak in tests' },
                { see: 'Merge day breaks production in many ways at once', likely: 'Long-lived branches integrating for the first time', act: 'Daily merges, small PRs, unfinished work behind flags' },
                { see: 'Flipping an old flag causes an outage', likely: 'A code path that has not run in years; untracked debt', act: 'Removal dates, a debt register, fitness functions in CI' },
                { see: 'Twice the GPUs, still a queue', likely: 'One request per model pass', act: 'Dynamic or continuous batching; measure tokens/s per GPU' },
                { see: 'One tenant takes half the model fleet', likely: 'Limits counted in requests, not tokens', act: 'Token buckets and quotas per tenant; cap `max_tokens` on the server' },
              ],
            },
          ],
          see: [{ story: 'dynamic-config', step: 2 }, { story: 'production-readiness', step: 6 }, { story: 'testing-go-deeply', step: 10 }, { story: 'team-delivery', step: 9 }, { story: 'ml-serving', step: 3 }, { story: 'ml-serving', step: 6 }],
          lessons: ['l5-configuration', 'l4-goroutine-leaks', 'b5-scale-rate-limiting'],
        },
      ],
    },
  ],
}
