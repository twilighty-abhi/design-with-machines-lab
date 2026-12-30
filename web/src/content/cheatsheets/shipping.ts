import type { Cheatsheet } from '../../types/cheatsheet.ts'

export const cheatsheet: Cheatsheet = {
  part: 'shipping',
  title: 'Shipping',
  blurb: 'Getting changes to production safely: catch bugs at the cheapest layer, build once, roll out a little at a time, and always keep a way back.',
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
              ],
            },
          ],
          see: [{ story: 'testing', step: 8 }, { story: 'cicd-deployments', step: 6 }, { story: 'cicd-deployments', step: 9 }],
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
              ],
            },
          ],
          see: [{ story: 'testing', step: 8 }, { story: 'cicd-deployments', step: 2 }, { story: 'cicd-deployments', step: 7 }],
          lessons: ['b6-delivery-strategies', 'l7-deployment-migrations'],
        },
      ],
    },
  ],
}
