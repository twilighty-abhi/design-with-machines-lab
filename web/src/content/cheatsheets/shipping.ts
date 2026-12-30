import type { Cheatsheet } from '../../types/cheatsheet.ts'

export const cheatsheet: Cheatsheet = {
  part: 'shipping',
  title: 'Shipping',
  blurb: 'Getting changes to production safely: catch bugs at the cheapest layer, build once, roll out a little at a time, release with flags, run on Kubernetes without surprises, and always keep a way back.',
  sections: [
    {
      title: 'Testing',
      story: 'testing',
      cards: [
        {
          title: 'Which test catches it',
          blocks: [
            {
              kind: 'table',
              head: ['Layer', 'Checks', 'Speed', 'Share (illustrative)'],
              rows: [
                ['Unit', 'One function or type, in memory', 'Milliseconds', 'Most of them'],
                ['Integration', 'Your code with a real DB, queue or HTTP server', 'Seconds', 'Some'],
                ['Contract', 'The shape two teams agreed on', 'Seconds', 'One set per API'],
                ['End to end', 'A whole user journey through the deployed system', 'Minutes', 'A handful'],
              ],
            },
            { kind: 'tip', text: 'Push each check down to the lowest layer that can catch the bug. An e2e test that fails tells you something broke; a unit test tells you where.' },
          ],
          see: [{ story: 'testing', step: 0 }, { story: 'testing', step: 6 }],
          lessons: ['l3-testing-basics', 'l3-table-tests'],
        },
        {
          title: 'Unit tests in Go',
          blocks: [
            {
              kind: 'code',
              code: `func TestSlug(t *testing.T) {
\ttests := []struct{ in, want string }{
\t\t{"Hello World", "hello-world"},
\t\t{"  trim me  ", "trim-me"},
\t\t{"", ""},
\t}
\tfor _, tt := range tests {
\t\tif got := Slug(tt.in); got != tt.want {
\t\t\tt.Errorf("Slug(%q) = %q, want %q", tt.in, got, tt.want)
\t\t}
\t}
}`,
              caption: 'A table test: adding a case is one line. Say what you got and what you wanted.',
            },
            {
              kind: 'list',
              items: [
                'Run `go test -race ./...` in CI: it finds data races only on paths the tests run.',
                'Fuzz parsers and decoders (`go test -fuzz=Fuzz`); commit the inputs it finds to `testdata/`.',
                'Test concurrent code with `testing/synctest` instead of `time.Sleep`.',
              ],
            },
          ],
          see: [{ story: 'testing', step: 1 }],
          lessons: ['l3-table-tests', 'l3-fuzzing', 'l4-race-detector'],
        },
        {
          title: 'Stand-ins and neighbours',
          blocks: [
            {
              kind: 'table',
              head: ['Double', 'What it is', 'Use for'],
              rows: [
                ['Stub', 'Returns canned answers', 'Forcing an error or an edge case'],
                ['Fake', 'A small working version (in-memory store)', 'Most tests: fast and realistic enough'],
                ['Mock', 'Asserts which calls happened', 'Checking a side effect, such as "an email was sent once"'],
                ['Real thing in a container', 'The actual Postgres or Redis', 'SQL, migrations, locks, driver quirks'],
              ],
            },
            {
              kind: 'code',
              code: `func TestHealth(t *testing.T) {
\tsrv := httptest.NewServer(newRouter())
\tt.Cleanup(srv.Close)

\tres, err := http.Get(srv.URL + "/healthz")
\tif err != nil {
\t\tt.Fatal(err)
\t}
\tdefer res.Body.Close()
\tif res.StatusCode != http.StatusOK {
\t\tt.Fatalf("status = %d, want 200", res.StatusCode)
\t}
}`,
              caption: '`httptest` runs your real router on a local port: routing, middleware and encoding all get exercised.',
            },
            { kind: 'warn', text: 'Mocks that mirror the implementation break on every refactor. Fake at the edge you own (a small interface), not deep inside a library.' },
          ],
          see: [{ story: 'testing', step: 2 }, { story: 'testing', step: 3 }],
          lessons: ['l3-fakes-mocks', 'l3-http-testing-handlers', 'l3-di-constructor'],
        },
        {
          title: 'Contracts and journeys',
          blocks: [
            {
              kind: 'list',
              items: [
                '**Contract tests:** the consumer writes down the requests it sends and the fields it reads; the provider runs that file in its own CI. A breaking change fails before deploy.',
                'Keep **end-to-end** tests to the journeys that make money or lose trust: sign up, pay, log in.',
                'Give e2e tests their own data and clean up, so runs do not trip over each other.',
                '**Coverage** shows what never ran. It cannot show what was checked. A line can run with no assertion at all.',
              ],
            },
          ],
          see: [{ story: 'testing', step: 4 }, { story: 'testing', step: 5 }, { story: 'testing', step: 7 }],
          lessons: ['l3-testing-coverage-examples', 'l7-protobuf-evolution'],
        },
        {
          title: 'Flaky, load and failure',
          blocks: [
            {
              kind: 'list',
              items: [
                'A flaky test trains people to ignore red builds. Quarantine it within a day, then fix the cause.',
                'Usual causes: sleeps instead of waiting on a signal, shared state between tests, real clocks, map order, network calls.',
                'Correct is not enough: load-test the hot paths against a production-like setup, and inject failures (slow DB, dead dependency) to see the fallback work.',
              ],
            },
            { kind: 'tip', text: 'First question about a flaky test: what does it depend on that it does not control? Time, order, the network, or another test.' },
          ],
          see: [{ story: 'testing', step: 8 }, { story: 'testing', step: 9 }],
          lessons: ['l4-synctest', 'l3-table-tests-parallel', 'l7-load-testing-method'],
        },
      ],
    },
    {
      title: 'CI/CD & Deployments',
      story: 'cicd-deployments',
      cards: [
        {
          title: 'A Go pipeline',
          blocks: [
            {
              kind: 'steps',
              items: [
                '`gofmt -l .` and `go vet ./...`: style and obvious mistakes, seconds.',
                '`go test -race -count=1 ./...`: unit and integration tests.',
                '`govulncheck ./...`: known vulnerabilities in code you actually call.',
                'Build one image (multi-stage, static binary, minimal base), tag it with the commit SHA.',
                'Deploy that image to staging, run smoke tests, then promote the **same** image to production.',
              ],
            },
            { kind: 'tip', text: 'Keep the main branch always shippable: small changes merged daily, behind flags if unfinished. Aim for CI feedback in under ten minutes.' },
          ],
          see: [{ story: 'cicd-deployments', step: 1 }, { story: 'cicd-deployments', step: 3 }],
          lessons: ['l7-cicd-pipeline', 'l7-github-actions-ci', 'b6-delivery-cicd'],
        },
        {
          title: 'Build once, promote',
          blocks: [
            {
              kind: 'list',
              items: [
                'Rebuilding per environment means production runs a binary nobody tested.',
                'Config differs per environment; the artifact does not. Read config from env vars or mounted files.',
                'Deploy by image digest, not by a moving tag such as `latest`.',
                'Every running instance should report which commit it is, so you know what to roll back to.',
              ],
            },
            {
              kind: 'code',
              code: `// go build -ldflags "-X main.version=$GIT_SHA" ./cmd/api
var version = "dev"

func versionHandler(w http.ResponseWriter, r *http.Request) {
\tfmt.Fprintln(w, version)
}`,
              caption: 'Go also embeds the VCS revision in the binary; `runtime/debug.ReadBuildInfo` reads it.',
            },
          ],
          see: [{ story: 'cicd-deployments', step: 2 }],
          lessons: ['l7-docker-multistage', 'l6-linker-flags', 'l7-cicd-delivery'],
        },
        {
          title: 'Rolling, blue-green, canary',
          blocks: [
            {
              kind: 'table',
              head: ['Strategy', 'How', 'Rollback', 'Costs'],
              rows: [
                ['Rolling', 'Replace a few instances at a time', 'Roll forward or back, minutes', 'Old and new run together during the roll'],
                ['Blue-green', 'Start a full new fleet, switch traffic at once', 'Switch back, seconds', 'Double capacity while both exist'],
                ['Canary', 'Send 1–5% of traffic to the new version, watch, widen', 'Stop at 1%: few users hurt', 'Needs good metrics and traffic splitting'],
              ],
            },
            { kind: 'tip', text: 'Decide the abort rule before you start: for example, error rate or p99 of the canary worse than the baseline for 10 minutes means roll back automatically.' },
          ],
          see: [{ story: 'cicd-deployments', step: 4 }, { story: 'cicd-deployments', step: 5 }, { story: 'cicd-deployments', step: 6 }],
          lessons: ['b6-delivery-strategies', 'l7-deployment-strategies'],
        },
        {
          title: 'Expand, then contract',
          blocks: [
            {
              kind: 'steps',
              items: [
                '**Expand:** add the new column or table. Old code ignores it.',
                'Deploy code that writes both old and new, and reads old.',
                'Backfill existing rows in small batches.',
                'Deploy code that reads new. Watch it.',
                '**Contract:** stop writing old, then drop it in a later release.',
              ],
            },
            { kind: 'warn', text: 'During any rollout two versions run at once. Every schema change must work with both, and with a rollback to the old one.' },
          ],
          see: [{ story: 'cicd-deployments', step: 7 }],
          lessons: ['l7-deployment-migrations', 'b3-schema-migrations'],
        },
        {
          title: 'Flags and delivery metrics',
          blocks: [
            {
              kind: 'code',
              code: `// inRollout keeps each user in or out consistently for one flag.
func inRollout(flag, userID string, percent uint32) bool {
\th := fnv.New32a()
\th.Write([]byte(flag + ":" + userID))
\treturn h.Sum32()%100 < percent
}`,
              caption: 'Deploy puts code on servers; a flag decides who sees it. Remove a flag once it reaches 100%.',
            },
            {
              kind: 'table',
              head: ['Delivery metric (DORA)', 'Measures', 'Strong teams (order of magnitude)'],
              rows: [
                ['Deployment frequency', 'How often you ship', 'Several times a day'],
                ['Lead time for changes', 'Commit to production', 'Under a day'],
                ['Change failure rate', 'Deploys that need a fix or rollback', 'Low single digits to ~15%'],
                ['Time to restore', 'Failure to recovery', 'Under an hour'],
              ],
            },
          ],
          see: [{ story: 'cicd-deployments', step: 8 }, { story: 'cicd-deployments', step: 9 }],
          lessons: ['l7-cicd-delivery', 'b7-ops-error-budgets'],
        },
      ],
    },
    {
      title: 'Feature Flags & Experiments',
      story: 'feature-flags-experiments',
      cards: [
        {
          title: 'Evaluate locally, stream changes',
          blocks: [
            { kind: 'list', items: ['**Deploy** moves code onto servers; **release** decides who runs it. A flag lets you do the second later, in steps, undone in seconds.', 'Never call the flag service per check: 3 checks × 2,000 req/s is 6,000 req/s of new dependency on your critical path.', 'Keep the **whole rule set in memory**; the service **pushes** changes over a stream, with a versioned snapshot on reconnect.', 'Startup: wait briefly for the snapshot, then fall back to rules saved on disk, then to **safe defaults in code**.', 'Alert on **rule staleness**: a server whose version stopped moving will ignore your next kill switch.'] },
            {
              kind: 'code',
              code: `var rules atomic.Pointer[map[string]Rule]

func Enabled(key, userID string, def bool) bool {
	m := rules.Load()
	if m == nil {
		return def // no rules yet: the safe path
	}
	r, ok := (*m)[key]
	if !ok {
		return def
	}
	return r.On && bucket(key, userID) < r.Threshold
}`,
              caption: 'The stream goroutine builds a new map and swaps it in with `rules.Store`; readers never see a half-updated set and take no lock.',
            },
          ],
          see: [{ story: 'feature-flags-experiments', step: 0 }, { story: 'feature-flags-experiments', step: 1 }, { story: 'feature-flags-experiments', step: 2 }],
          lessons: ['l4-atomics', 'b6-delivery-strategies'],
        },
        {
          title: 'Flag types, sticky buckets, ramps',
          blocks: [
            {
              kind: 'table',
              head: ['Type', 'Purpose', 'Lifetime', 'Must have'],
              rows: [
                ['Release', 'Hide unproven code', 'Weeks after 100%', 'Owner, expiry'],
                ['Ops / kill switch', 'Turn off a costly or risky path', 'Long', 'Runbook, regular test, flips in seconds'],
                ['Experiment', 'Split users to measure an effect', 'Until decided', 'Owner, plan, expiry'],
                ['Permission', 'Gate by plan, tenant, role', 'As long as the product', 'Often belongs in an entitlements service'],
              ],
            },
            { kind: 'list', items: ['**Sticky**: hash `flagKey + userID` into 10,000 buckets; on below the threshold. Same answer on every server, nothing stored.', 'Raising 5% → 25% only **adds** users. The flag key is the salt, so the same users are not first for everything.', 'Hash on the unit you analyse: user, account, or a stable device id. Never change the hash mid-rollout.', 'Ramp staff → 1% → 5% → 25% → 50% → 100% with **guardrails split by variant** written down first (for example error rate +0.5 points, p99 +20%).', 'Treat a flip as a production change: audit who/what/when/why, restricted access, and a **break-glass** override that works when the flag service is down.'] },
            { kind: 'warn', text: 'Client-side flag rules ship to the browser or phone. Never put secrets, unreleased names or sensitive targeting there.' },
          ],
          see: [{ story: 'feature-flags-experiments', step: 3 }, { story: 'feature-flags-experiments', step: 4 }, { story: 'feature-flags-experiments', step: 5 }, { story: 'feature-flags-experiments', step: 6 }],
          lessons: ['b4-repl-consistent-hashing', 'l7-deployment-strategies', 'b7-rel-observability-slos'],
        },
        {
          title: 'Experiments you can trust',
          blocks: [
            { kind: 'steps', items: ['Write the plan first: hypothesis, **one primary metric**, guardrails, minimum effect worth detecting.', 'Get the **sample size** from a power calculator (80% power, 5% significance are usual); run **whole weeks**.', 'Log an **exposure** where the code branches (flag, variant, user, rule version, time), not at assignment. Non-blocking send; count drops.', 'Before reading any metric, check **sample ratio mismatch**: a configured 50/50 that comes out 50.6/49.4 over 400k users is a bug, not chance.', 'Do not **peek** and stop early; do not fish across 20 metrics (expect ~1 false win at 5%).', 'Then **delete the flag**: code first, deploy, then the flag. Never reuse a flag key.'] },
            { kind: 'tip', text: 'Randomise and analyse on the same unit. Assign per user but count per page view, and one keen shopper\'s twenty views pose as twenty results.' },
          ],
          see: [{ story: 'feature-flags-experiments', step: 7 }, { story: 'feature-flags-experiments', step: 8 }, { story: 'feature-flags-experiments', step: 9 }, { story: 'feature-flags-experiments', step: 10 }],
          lessons: ['l4-select-basics', 'l7-metrics-types'],
        },
      ],
    },
    {
      title: 'Kubernetes in Production',
      story: 'kubernetes-production',
      cards: [
        {
          title: 'Requests, limits, QoS, and the Go runtime',
          blocks: [
            {
              kind: 'table',
              head: ['Setting', 'What it does', 'Over it'],
              rows: [
                ['CPU request', 'Reservation the scheduler places by; HPA % is of this', '—'],
                ['Memory request', 'Reservation; eviction ranks pods above it first', 'Evicted under node pressure'],
                ['CPU limit', 'Kernel quota per 100 ms period', 'Throttled (waits)'],
                ['Memory limit', 'Hard ceiling', 'OOMKilled and restarted'],
              ],
            },
            { kind: 'list', items: ['**QoS**: Guaranteed (limits = requests for CPU and memory), Burstable, BestEffort (nothing: invisible to the scheduler, first to go). QoS is not importance; use a PriorityClass for that.', 'Set requests from **measured** usage under load; memory limit = memory request.', '`GOMAXPROCS`: since Go 1.25 on Linux it follows the cgroup CPU limit; older versions burn the quota early and throttle. Set it yourself there.', '`GOMEMLIMIT` a little **below** the memory limit so the GC works harder before the kill. Not a fix for a real leak.'] },
          ],
          see: [{ story: 'kubernetes-production', step: 1 }, { story: 'kubernetes-production', step: 2 }, { story: 'kubernetes-production', step: 3 }],
          lessons: ['b6-k8s-config-probes', 'l7-container-runtime-tuning', 'l6-gc-tuning'],
        },
        {
          title: 'Surviving drains and zone loss',
          blocks: [
            { kind: 'list', items: ['**PodDisruptionBudget** (`maxUnavailable: 1`): drains go through the eviction API, which refuses (429) while the budget is spent. Covers voluntary disruptions only, not crashes or zone loss.', 'A budget allowing zero disruptions blocks every drain forever. Alert when `disruptionsAllowed` stays 0.', '**Topology spread**: `maxSkew: 1` on `topology.kubernetes.io/zone` with `DoNotSchedule`, plus a soft one on hostname. Checked only at scheduling time, so layouts drift.', 'Size each zone to carry a lost zone\'s load.'] },
            {
              kind: 'code',
              code: `<-ctx.Done()                // SIGTERM arrived (signal.NotifyContext)
time.Sleep(5 * time.Second) // let endpoint removal reach every proxy and LB

shutdownCtx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
defer cancel()
if err := srv.Shutdown(shutdownCtx); err != nil {
	log.Printf("shutdown: %v", err)
}`,
              caption: 'Endpoint removal and `SIGTERM` start at the same time. Wait, then drain: 5 s + 20 s fits the default 30 s `terminationGracePeriodSeconds` (counted from `preStop`).',
            },
          ],
          see: [{ story: 'kubernetes-production', step: 4 }, { story: 'kubernetes-production', step: 5 }, { story: 'kubernetes-production', step: 6 }, { story: 'kubernetes-production', step: 7 }],
          lessons: ['l7-k8s-probes-shutdown', 'l5-graceful-shutdown', 'b6-k8s-architecture'],
        },
        {
          title: 'Autoscalers, network policy, state',
          blocks: [
            {
              kind: 'table',
              head: ['Tool', 'Changes', 'Signal / note'],
              rows: [
                ['HPA', 'Replica count', 'CPU % of request, or a custom metric; waits ~5 min before scaling down'],
                ['VPA (add-on)', 'Requests', 'Often recommendation-only; do not fight the HPA on the same signal'],
                ['Cluster Autoscaler / Karpenter', 'Nodes', 'Pending pods trigger a new node: minutes, not seconds'],
                ['KEDA', 'Replicas via an HPA', 'Queue depth or lag; can scale workers to zero'],
              ],
            },
            { kind: 'list', items: ['Headroom must cover the whole chain: metric → HPA → Pending → new node → image pull → ready. Before a known peak, raise `minReplicas`; keep low-priority **placeholder pods** to preempt.', 'Networking is flat by default. **Default-deny** ingress and egress per namespace, then allow only the arrows on the diagram. Remember DNS on port 53; block the cloud metadata address.', 'NetworkPolicy is enforced by the CNI; on a plugin without support it silently does nothing. Test a denied connection.', '**StatefulSet** gives stable names and disks, not failover or backups. Databases need an operator and people who know it; otherwise use a managed database.'] },
          ],
          see: [{ story: 'kubernetes-production', step: 8 }, { story: 'kubernetes-production', step: 9 }, { story: 'kubernetes-production', step: 10 }, { story: 'kubernetes-production', step: 11 }],
          lessons: ['b5-strat-stateless-autoscaling', 'b6-cloud-kubernetes', 'l7-k8s-deploying'],
        },
      ],
    },
    {
      title: 'Numbers to remember',
      cards: [
        {
          title: 'Shipping numbers',
          blocks: [
            {
              kind: 'numbers',
              items: [
                { value: '~1 ms', label: 'A typical unit test (order of magnitude)' },
                { value: 'seconds', label: 'An integration test against a real DB in a container' },
                { value: 'minutes', label: 'An end-to-end journey through a deployed system' },
                { value: '< 10 min', label: 'CI feedback worth aiming for, push to green' },
                { value: '0.1% × 500', label: 'Tests that each flake 1 run in 1,000 make about 40% of full runs fail' },
                { value: '1–5%', label: 'Typical first canary slice, watched for 10–30 min (illustrative)' },
                { value: '25%', label: 'Kubernetes default maxSurge and maxUnavailable for a rolling update' },
                { value: '2×', label: 'Capacity needed during a blue-green switch' },
                { value: '< 1 day / < 1 h', label: 'Lead time and restore time of strong teams (DORA, order of magnitude)' },
                { value: '~1 µs', label: 'Local flag evaluation (map lookup + hash) vs ~tens of ms for a remote check at p99' },
                { value: '10,000 buckets', label: 'Hash space for sticky rollouts; 5% = buckets below 500 (illustrative)' },
                { value: '80% / 5%', label: 'Usual power and significance when sizing an A/B test; run whole weeks' },
                { value: '~1 in 20', label: 'Metrics that "win" by luck at a 5% threshold when you read many' },
                { value: '30 s', label: 'Default terminationGracePeriodSeconds, counted from the start of preStop' },
                { value: '~5 min', label: 'Default HPA scale-down stabilisation window' },
                { value: 'minutes', label: 'A new node: boot, join, pull image, pass readiness (illustrative)' },
              ],
            },
          ],
          see: [{ story: 'testing', step: 8 }, { story: 'cicd-deployments', step: 6 }, { story: 'cicd-deployments', step: 9 }, { story: 'feature-flags-experiments', step: 8 }, { story: 'kubernetes-production', step: 9 }],
          lessons: ['l7-cicd-delivery', 'l3-testing-basics'],
        },
      ],
    },
    {
      title: 'If you see this',
      cards: [
        {
          title: 'Symptom, cause, action',
          blocks: [
            {
              kind: 'symptoms',
              rows: [
                { see: 'Bugs keep reaching production despite many tests', likely: 'Tests mock the parts that break (SQL, HTTP encoding)', act: 'Add integration tests with a real DB and httptest' },
                { see: 'CI is red so often people merge anyway', likely: 'Flaky tests', act: 'Quarantine, track flake rate, fix sleeps and shared state' },
                { see: 'CI takes 40 minutes', likely: 'Too many e2e tests, no caching, serial jobs', act: 'Push checks down the pyramid, cache modules, run packages in parallel' },
                { see: 'A race appears only in production', likely: 'Tests never ran the concurrent path, or ran without -race', act: 'Run -race in CI with a concurrent test for that path' },
                { see: 'Works in staging, fails in production', likely: 'Artifact rebuilt per environment, or config drift', act: 'Build once, deploy by digest, diff the config' },
                { see: 'Errors spike halfway through a rollout', likely: 'New code and old schema (or old code and new schema) disagree', act: 'Pause and roll back; redo as expand, migrate, contract' },
                { see: 'Rollback does not fix it', likely: 'A migration or data change cannot be undone by old code', act: 'Make migrations backward compatible; fix forward with a flag' },
                { see: 'Canary looks fine, full rollout breaks', likely: 'Canary too small or too short to see the failure', act: 'Compare canary with a baseline, widen in steps, include peak traffic' },
                { see: 'Releases are big, rare and scary', likely: 'Long-lived branches, manual steps', act: 'Trunk-based work, flags, automated pipeline, ship daily' },
                { see: 'Old flags everywhere, nobody knows what is on', likely: 'No flag clean-up', act: 'Give each flag an owner and an expiry; delete at 100%' },
                { see: 'Checkout slows when the flag service slows', likely: 'Remote flag check on every request', act: 'Local evaluation from streamed rules; safe defaults in code' },
                { see: 'Kill switch flipped, some servers ignore it', likely: 'Their rule stream broke; rules are stale', act: 'Alert on rule version staleness; break-glass override' },
                { see: 'Users see the feature appear and vanish', likely: 'Random assignment per request', act: 'Salted deterministic hash of flag key + user id' },
                { see: 'A/B split configured 50/50, counts are not', likely: 'Sample ratio mismatch: a bug drops users from one arm', act: 'Find the bug; trust no metric from the test until SRM passes' },
                { see: 'p99 spikes on one node, no crash', likely: 'Pods without requests packed next to a CPU hog', act: 'Requests from measured usage; limits on batch jobs' },
                { see: 'Sawtooth p99, CPU throttling counters rising', likely: 'GOMAXPROCS above the CPU limit (pre-Go 1.25)', act: 'Upgrade Go or set GOMAXPROCS to the limit' },
                { see: 'Pods OOMKilled with collectable garbage', likely: 'GC paced by GOGC, not the container limit', act: 'GOMEMLIMIT a little below the memory limit' },
                { see: 'Errors during every node upgrade', likely: 'No PDB; process exits on SIGTERM before endpoints update', act: 'PDB maxUnavailable 1; wait, then Shutdown within the grace period' },
                { see: 'A zone outage takes half the pods', likely: 'No topology spread', act: 'Zone spread with maxSkew 1; headroom for a lost zone' },
                { see: 'Pods Pending at the start of a sale', likely: 'Node autoscaling takes minutes', act: 'Raise minReplicas ahead; placeholder pods' },
              ],
            },
          ],
          see: [{ story: 'testing', step: 8 }, { story: 'cicd-deployments', step: 2 }, { story: 'cicd-deployments', step: 7 }, { story: 'feature-flags-experiments', step: 9 }, { story: 'kubernetes-production', step: 5 }],
          lessons: ['b6-delivery-strategies', 'l7-deployment-migrations'],
        },
      ],
    },
  ],
}
