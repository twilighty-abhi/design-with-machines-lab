import type { SceneEntity, SceneLink, SceneTag, Story } from '../../types/story.ts'

// --- scene helpers (local to this story) -----------------------------------
const dev = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'user', x: -10, y: 0, label: 'Developer', sub: 'changes weight bands', ...extra,
})
const runner = (tags?: SceneTag[], extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'ci', x: -4, y: 0, label: 'go test ./...', sub: 'on every push', tags, ...extra,
})
const rates = (tags?: SceneTag[], extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'service', x: 3, y: 0, label: 'Rates API', sub: 'prices parcels', go: 'http.Handler', tags, ...extra,
})
const quotesDb = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'db', x: 10, y: 0, label: 'quotes db', sub: 'PostgreSQL', ...extra,
})
const carrier = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'service', x: 10, y: -7, label: 'Carrier API', sub: 'external, paid calls', ...extra,
})
const warehouse = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'service', x: 3, y: -7, label: 'Warehouse service', sub: 'owned by team Ops', ...extra,
})
const link = (from: string, to: string, extra: Partial<SceneLink> = {}): SceneLink => ({ from, to, ...extra })
const layer = (x: number, label: string, sub: string, extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'job', x, y: 7, label, sub, ...extra,
})

export const story: Story = {
  id: 'testing',
  part: 'shipping',
  title: 'Testing',
  summary: 'Many fast unit tests, fewer integration tests, a handful of end-to-end tests: where each bug gets caught.',
  minutes: 10,
  level: 'beginner',
  metrics: [
    { id: 'escaped', label: 'Bugs found by users / month', unit: 'count', good: 'low' },
    { id: 'ciTime', label: 'CI test time', unit: 'none', good: 'low' },
    { id: 'flaky', label: 'Red builds that were flaky', unit: 'pct', good: 'low' },
  ],
  legend: [
    { kind: 'req', label: 'test call' },
    'res',
    { kind: 'fail', label: 'failing check' },
    { kind: 'mine', label: 'the bug we follow' },
    { kind: 'heavy', label: 'load test traffic' },
    { kind: 'slow', label: 'slow dependency' },
    { kind: 'retry', label: 're-run' },
  ],
  goals: [
    { text: 'Unit tests with Go\'s testing package and table-driven cases', step: 1 },
    { text: 'Fakes, stubs and mocks behind small interfaces, and their limits', step: 2 },
    { text: 'Integration, contract and end-to-end tests: what each catches', step: 3 },
    { text: 'The test pyramid, and what coverage does not tell you', step: 6 },
    { text: 'Why flaky tests are dangerous and how to fix them', step: 8 },
  ],
  steps: [
    {
      short: 'Looks fine',
      chapter: 'problem',
      title: 'It worked when I clicked it',
      body: [
        'Our Go **Rates API** prices parcels by weight band, saves each quote in PostgreSQL, buys labels from a carrier, and asks the warehouse team\'s service for box sizes. A developer tidies the band code, opens staging, prices a 500 g and a 5 kg parcel, and ships.',
        'Nobody tried exactly 2,000 g. The new code uses `<` where it needed `<=`, so those parcels jump to the next band and cost more. Customers find it a week later.',
      ],
      callout: { kind: 'warn', text: 'Manual checks are slow, so they are rare, and they only cover what someone thought to try.' },
      metrics: { escaped: 9, ciTime: 'no tests', flaky: 0 },
      scene: {
        entities: {
          dev: dev(),
          rates: rates([{ text: '2,000 g → wrong band', tone: 'red', icon: 'bug' }]),
          db: quotesDb(),
          carrier: carrier(),
          warehouse: warehouse(),
          customers: { kind: 'users', x: -4, y: -7, count: 7, label: 'Customers', tags: [{ text: 'overcharged', tone: 'red', icon: 'alert' }] },
        },
        links: {
          dr: link('dev', 'rates', { style: 'dashed', label: 'manual clicks' }),
          cr: link('customers', 'rates'),
          rd: link('rates', 'db'),
          rc: link('rates', 'carrier', { via: [[10, -3]] }),
          rw: link('rates', 'warehouse'),
        },
        flows: [
          { route: ['dr'], rate: 0.5, back: true },
          { route: ['cr', 'rd'], rate: 2, pattern: ['req', 'req', 'mine'], back: true },
          { route: ['rc'], rate: 0.6, back: true },
        ],
      },
    },
    {
      short: 'Unit tests',
      chapter: 'technique',
      title: 'Unit tests: one function, milliseconds',
      predict: {
        question: 'The bug is a `<` that should be `<=` at the 2 kg band edge. Which three weights would you put in a test to catch it, and bugs like it?',
        hint: 'Bugs cluster at edges. Think one gram either side of the line, and the line itself.',
      },
      body: [
        'A **unit test** calls one piece of code with known inputs and checks the result. `Price(grams)` needs no database and no network, so thousands of such tests run in a second or two, on every push.',
        'In Go, a test is a `TestXxx(t *testing.T)` function in a `_test.go` file, run by `go test`. Boundaries are where bugs hide, so list them explicitly: just under, exactly on, just over.',
      ],
      callout: { kind: 'tip', text: 'Write the failing test for a bug first, then fix it. The test stays as a guard so the bug cannot come back silently.' },
      changes: ['+ Table of weight cases', '+ go test on every push', '~ 2,000 g case fails before release'],
      metrics: { escaped: 5, ciTime: '4 s', flaky: 0 },
      scene: {
        entities: {
          dev: dev({ sub: 'git push' }),
          ci: runner([{ text: '1 test failed', tone: 'red', icon: 'bug' }], { state: 'new' }),
          rates: rates([{ text: 'Price() only', icon: 'zap' }]),
          db: quotesDb({ state: 'off' }),
          carrier: carrier({ state: 'off' }),
        },
        links: { dc: link('dev', 'ci'), cr: link('ci', 'rates', { fail: 0.25 }) },
        flows: [{ route: ['dc'], kind: 'req', rate: 0.5 }, { route: ['cr'], rate: 4, back: true, speed: 2 }],
      },
      go: {
        code: `func TestPrice(t *testing.T) {
	tests := []struct {
		name  string
		grams int
		want  int // cents
	}{
		{"light", 500, 499},
		{"just under 2 kg", 1999, 499},
		{"exactly 2 kg", 2000, 499},
		{"just over 2 kg", 2001, 899},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := Price(tt.grams); got != tt.want {
				t.Errorf("Price(%d) = %d, want %d", tt.grams, got, tt.want)
			}
		})
	}
}`,
        caption: 'A **table-driven test**: one loop, one subtest per row. Adding a case is one line, and `go test -run TestPrice/exactly` reruns just that row.',
        lesson: 'l3-table-tests',
      },
    },
    {
      short: 'Test doubles',
      chapter: 'technique',
      title: 'Stand-ins for the slow and the expensive',
      predict: {
        question: 'We replace the carrier with a hand-written fake in unit tests. If the real carrier renames a field in its response, which of those tests fail?',
        hint: 'Ask what the fake knows about the real carrier, and who updates it.',
      },
      body: [
        'The quote total also calls the carrier, which is slow and charges per call. In tests we swap it for a **test double**: a *stub* returns a canned answer, a *fake* is a working in-memory version (say, a map instead of a database), a *mock* also records how it was called, so we can check "charged exactly once".',
        'In Go this is easy if code depends on a small **interface** it defines itself. The catch: a double only knows what we told it. If the real carrier renames a field, every unit test still passes.',
      ],
      callout: { kind: 'warn', text: 'Mock only what you own the contract for or cannot run. Heavily mocked tests end up testing the mocks.' },
      changes: ['+ fakeCarrier behind an interface', '~ No network in unit tests'],
      metrics: { escaped: 4, ciTime: '5 s', flaky: 0 },
      scene: {
        entities: {
          dev: dev({ sub: 'git push' }),
          ci: runner([{ text: 'all green', tone: 'green', icon: 'check' }]),
          rates: rates([{ text: 'depends on Carrier', icon: 'layers' }]),
          fake: { kind: 'service', x: 10, y: -7, label: 'fakeCarrier', sub: 'in memory', go: 'Carrier', state: 'new', tags: [{ text: 'counts calls', icon: 'list' }] },
          db: quotesDb({ state: 'off' }),
        },
        links: { dc: link('dev', 'ci'), cr: link('ci', 'rates'), rf: link('rates', 'fake', { via: [[10, -3]] }) },
        flows: [{ route: ['dc'], kind: 'req', rate: 0.5 }, { route: ['cr', 'rf'], rate: 3, back: true, speed: 2 }],
      },
      go: {
        code: `type Carrier interface {
	Quote(ctx context.Context, grams int, zone string) (cents int, err error)
}

type fakeCarrier struct {
	cents int
	calls int
}

func (f *fakeCarrier) Quote(ctx context.Context, grams int, zone string) (int, error) {
	f.calls++
	return f.cents, nil
}

func TestTotalAddsHandling(t *testing.T) {
	fc := &fakeCarrier{cents: 700}
	q := NewQuoter(fc)
	got, _ := q.Total(context.Background(), 1500, "EU")
	if got != 750 || fc.calls != 1 {
		t.Fatalf("got %d after %d calls, want 750 after 1", got, fc.calls)
	}
}`,
        caption: 'Go interfaces are satisfied implicitly, so a hand-written fake needs no framework. Define the interface where it is *used*, with only the methods you call.',
        lesson: 'l3-fakes-mocks',
      },
    },
    {
      short: 'Integration',
      chapter: 'technique',
      title: 'Integration tests: the real neighbours',
      body: [
        'An **integration test** runs our code against real dependencies: a fresh PostgreSQL started in a container for the test run, with the real migrations applied. Wrong column names, a broken migration, a `NULL` the code did not expect: these show up here, not in production.',
        'For the HTTP layer, `net/http/httptest` lets a test call the real handler, router and middleware in-process and inspect the response. The carrier stays faked; a small separate suite can hit its sandbox.',
        'Give every test its own data: a fresh schema per package, or a transaction that `t.Cleanup` rolls back. Tests that share rows pass alone and fail together, and they cannot use `t.Parallel()`. Isolation is what lets the suite run in any order, at full speed.',
      ],
      callout: { kind: 'tip', text: 'Guard slow tests with `if testing.Short() { t.Skip(...) }` so `go test -short` stays quick on a laptop while CI runs everything.' },
      changes: ['+ Real PostgreSQL in a container', '+ Handler tests with httptest', '~ CI test time 5 s → 70 s'],
      metrics: { escaped: 2, ciTime: '70 s', flaky: 0 },
      scene: {
        entities: {
          dev: dev({ sub: 'git push' }),
          ci: runner([{ text: 'integration', icon: 'layers' }]),
          rates: rates([{ text: 'httptest', icon: 'go' }]),
          db: quotesDb({ sub: 'real, in a container', state: 'new', tags: [{ text: 'migrations run', icon: 'check', tone: 'green' }] }),
          fake: { kind: 'service', x: 10, y: -7, label: 'fakeCarrier', sub: 'in memory', go: 'Carrier' },
        },
        links: { dc: link('dev', 'ci'), cr: link('ci', 'rates'), rd: link('rates', 'db'), rf: link('rates', 'fake', { via: [[10, -3]] }) },
        flows: [{ route: ['dc'], kind: 'req', rate: 0.5 }, { route: ['cr', 'rd'], rate: 1.6, back: true }, { route: ['rf'], rate: 0.6, back: true }],
      },
      go: {
        code: `func TestQuoteHandler(t *testing.T) {
	srv := NewServer(testDB(t)) // fresh PostgreSQL, migrated
	req := httptest.NewRequest(http.MethodGet, "/quote?grams=2000&zone=EU", nil)
	rec := httptest.NewRecorder()

	srv.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200", rec.Code)
	}
	var body struct{ Cents int }
	if err := json.NewDecoder(rec.Body).Decode(&body); err != nil {
		t.Fatal(err)
	}
	if body.Cents != 499 {
		t.Errorf("cents = %d, want 499", body.Cents)
	}
}`,
        caption: '`httptest.NewRecorder` captures what the handler wrote: status, headers and body. No port, no network, but the real routing, decoding and SQL.',
        lesson: 'l3-http-testing-handlers',
      },
    },
    {
      short: 'Contracts',
      chapter: 'technique',
      title: 'Contract tests between teams',
      body: [
        'The warehouse service belongs to team Ops, who deploy on their own schedule. If they rename `weight_g` to `weightGrams`, our fake never notices, and Rates breaks in production.',
        'A **contract test** writes down what we rely on: this request, a response with these fields and types. The contract is shared, and the *provider\'s* pipeline checks every change against it. A breaking change fails in their build, before it ships, and starts a conversation instead of an incident.',
      ],
      changes: ['+ Shared contract: Rates ↔ Warehouse', '+ Checked in team Ops\' pipeline', '~ Rename caught before deploy'],
      metrics: { escaped: 1, ciTime: '75 s', flaky: 0 },
      scene: {
        entities: {
          rates: rates([{ text: 'consumer', icon: 'user' }]),
          warehouse: warehouse({ tags: [{ text: 'provider', icon: 'server' }] }),
          contract: { kind: 'note', x: -4, y: -7, label: 'Contract', sub: 'GET /box → weight_g:int', state: 'new' },
          opsCi: { kind: 'ci', x: 10, y: -7, label: 'Ops pipeline', sub: 'verifies contract', tags: [{ text: 'rename rejected', tone: 'red', icon: 'ban' }] },
          db: quotesDb(),
        },
        links: {
          rw: link('rates', 'warehouse'),
          cw: link('contract', 'warehouse', { style: 'dashed' }),
          wo: link('warehouse', 'opsCi', { fail: 0.5 }),
          rd: link('rates', 'db'),
        },
        flows: [{ route: ['rw'], rate: 1.2, back: true }, { route: ['wo'], pattern: ['req', 'fail'], rate: 0.8 }, { route: ['rd'], rate: 1, back: true }],
      },
    },
    {
      short: 'End to end',
      chapter: 'technique',
      title: 'A few journeys, end to end',
      body: [
        'An **end-to-end test** drives the whole deployed system the way a customer would: a headless browser opens the shop, enters a parcel, picks a rate, pays with a sandbox card and sees a label.',
        'It is the only test that proves all the parts work together. It is also the slowest and most fragile: many moving pieces, real timing, shared data. Keep a small set for the journeys that matter most, and push everything else lower.',
      ],
      callout: { kind: 'tip', text: 'Run a few of these as **smoke tests** right after each deploy, against the real environment.' },
      changes: ['+ 12 browser journeys on staging', '~ CI test time 75 s → 6 min'],
      metrics: { escaped: 1, ciTime: '6 min', flaky: 18 },
      scene: {
        entities: {
          ci: runner([{ text: 'e2e on staging', icon: 'globe' }]),
          browser: { kind: 'browser', x: -4, y: -7, label: 'Headless browser', sub: '12 journeys', state: 'new' },
          rates: rates(),
          db: quotesDb(),
          carrier: carrier({ sub: 'sandbox' }),
          warehouse: warehouse(),
        },
        links: {
          cb: link('ci', 'browser'),
          br: link('browser', 'rates', { via: [[3, -4]] }),
          rd: link('rates', 'db'),
          rc: link('rates', 'carrier', { via: [[10, -3]] }),
          rw: link('rates', 'warehouse'),
        },
        flows: [{ route: ['cb', 'br', 'rd'], rate: 0.8, back: true, speed: 0.6 }, { route: ['rc'], rate: 0.5, back: true }, { route: ['rw'], rate: 0.5, back: true }],
      },
    },
    {
      short: 'Pyramid',
      chapter: 'insight',
      title: 'The pyramid: push each check down',
      body: [
        'Together the suites form a **test pyramid**: many unit tests at the base, fewer integration and contract tests in the middle, a handful of end-to-end tests on top.',
        'Lower tests are fast, precise ("this function, this input") and cheap to run on every push. Higher tests are slower but closer to what users do. When a bug slips through, add the test at the lowest level that would have caught it.',
      ],
      callout: { kind: 'insight', text: 'An upside-down pyramid (mostly end-to-end) feels thorough but gives slow, vague, flaky feedback.' },
      changes: ['~ 1,800 unit · 240 integration · 12 e2e'],
      metrics: { escaped: 1, ciTime: '6 min', flaky: 24 },
      scene: {
        entities: {
          dev: dev({ sub: 'git push' }),
          ci: runner([{ text: 'three stages', icon: 'layers' }]),
          unit: layer(-6, 'Unit: 1,800', 'about 5 s', { tags: [{ text: 'fast', tone: 'green', icon: 'zap' }] }),
          integ: layer(0, 'Integration: 240', 'about 60 s'),
          e2e: layer(6, 'End to end: 12', 'about 5 min', { tags: [{ text: 'slow', tone: 'amber', icon: 'clock' }] }),
        },
        links: { dc: link('dev', 'ci'), cu: link('ci', 'unit', { via: [[-4, 4], [-6, 4]] }), ci2: link('ci', 'integ', { via: [[-4, 4], [0, 4]] }), ce: link('ci', 'e2e', { via: [[-4, 4], [6, 4]] }) },
        flows: [
          { route: ['dc'], rate: 0.5 },
          { route: ['cu'], rate: 5, speed: 2 },
          { route: ['ci2'], rate: 1.6 },
          { route: ['ce'], rate: 0.4, speed: 0.5 },
        ],
      },
    },
    {
      short: 'Coverage',
      chapter: 'insight',
      title: 'What coverage can and cannot say',
      body: [
        '`go test -cover` reports which statements ran during the tests; `go tool cover -html` paints them green or red. Red lines are useful: nothing exercises that code at all.',
        'Green lines prove much less. A test that calls `Price(2000)` and checks nothing makes the line green. Coverage measures *execution*, not *assertions*, and a number like 80% says nothing about missing boundary cases. Use it to find gaps, not as a grade.',
      ],
      callout: { kind: 'tip', text: 'Go adds two cheap bug finders: `go test -race` for data races, and `go test -fuzz=FuzzX` to hunt inputs nobody thought of.' },
      changes: ['+ Coverage report in CI', '+ go test -race', '+ Fuzz test for the parser'],
      metrics: { escaped: 1, ciTime: '6 min', flaky: 30 },
      scene: {
        entities: {
          dev: dev({ sub: 'reads the report' }),
          ci: runner([{ text: 'coverage 84%', icon: 'gauge' }, { text: '-race', icon: 'zap' }]),
          rates: rates([{ text: 'red: error paths', tone: 'amber', icon: 'eye' }]),
          db: quotesDb(),
        },
        links: { dc: link('dev', 'ci'), cr: link('ci', 'rates'), rd: link('rates', 'db') },
        flows: [{ route: ['dc'], rate: 0.4, back: true }, { route: ['cr', 'rd'], rate: 2.5, back: true, speed: 1.6 }],
      },
    },
    {
      short: 'Flaky',
      chapter: 'case',
      title: 'Case: the test that cried wolf',
      predict: {
        question: 'A test starts an async job, sleeps 500 ms, then checks the database. Why might it fail one run in fifteen on CI but never on your laptop?',
        hint: 'What does a fixed sleep assume about how fast the machine is?',
      },
      body: [
        'One integration test fails about one run in fifteen. It starts an async label job, sleeps 500 ms, then checks the database. On a busy CI machine the job sometimes takes 700 ms. People learn to press "re-run", and one day a real bug turns it red and they re-run that too.',
        'A **flaky test** trains a team to ignore red. Fix the cause: wait for the actual condition with a deadline instead of a fixed sleep, inject the clock, isolate test data. Until it is fixed, quarantine it with an owner and a date, rather than letting it fail randomly.',
      ],
      callout: { kind: 'tip', text: 'For time-based concurrent code, Go\'s `testing/synctest` runs goroutines with a fake clock, so a test that waits "one minute" finishes instantly and deterministically.' },
      changes: ['− time.Sleep(500 * time.Millisecond)', '+ Wait for the row, 5 s deadline', '~ Flaky red builds 30% → 2%'],
      metrics: { escaped: 1, ciTime: '6 min', flaky: 2 },
      scene: {
        entities: {
          dev: dev({ sub: 'presses re-run', tags: [{ text: 're-run ×3', tone: 'amber', icon: 'replay' }] }),
          ci: runner([{ text: 'red, then green', tone: 'amber', icon: 'alert' }], { state: 'slow' }),
          rates: rates(),
          worker: { kind: 'worker', x: 3, y: 7, label: 'Label job', sub: '300–700 ms', go: 'goroutine', state: 'slow' },
          db: quotesDb(),
        },
        links: { dc: link('dev', 'ci'), cr: link('ci', 'rates', { fail: 0.07 }), rw: link('rates', 'worker'), wd: link('worker', 'db', { via: [[10, 7]] }) },
        flows: [
          { route: ['dc'], kind: 'retry', rate: 0.6 },
          { route: ['cr'], pattern: ['req', 'req', 'req', 'fail'], rate: 1.5 },
          { route: ['rw', 'wd'], kind: 'slow', rate: 0.7 },
        ],
      },
    },
    {
      short: 'Load & failure',
      chapter: 'technique',
      title: 'Correct is not enough: load and failure',
      body: [
        'A **load test** sends realistic traffic to a production-like copy and raises it until latency bends upward. Now you know the limit before your customers find it.',
        'A **failure test** breaks things on purpose: make the carrier answer in 5 seconds, stop a database replica, drop the warehouse service. Then check that timeouts, retries and fallbacks behave as designed, not as hoped.',
        'Measure it properly. Read p99 latency and error rate, not the average. Use a generator that keeps sending at the target rate even when responses slow down; one that waits for each reply sends less exactly when the server struggles, and hides the problem. Break things in staging first, with a way to stop at once, before any small, watched experiment in production.',
      ],
      callout: { kind: 'insight', text: 'Run these before big events and after changes to timeouts or capacity, not only on every push: they are slow and need a realistic environment.' },
      changes: ['+ Load test to find the knee', '+ Carrier slowed on purpose', '~ Timeout and fallback verified'],
      metrics: { escaped: 1, ciTime: '6 min', flaky: 2 },
      scene: {
        entities: {
          loadgen: { kind: 'users', x: -10, y: 0, count: 12, label: 'Load generator', sub: 'ramps to 3k/s' },
          rates: rates([{ text: 'p99 bends at 2.4k/s', tone: 'amber', icon: 'trend' }], { load: 0.8 }),
          db: quotesDb({ load: 0.6 }),
          carrier: carrier({ state: 'slow', sub: '5 s on purpose', tags: [{ text: 'injected delay', tone: 'amber', icon: 'clock' }] }),
          warehouse: warehouse(),
        },
        links: { lr: link('loadgen', 'rates'), rd: link('rates', 'db'), rc: link('rates', 'carrier', { via: [[10, -3]] }), rw: link('rates', 'warehouse') },
        flows: [
          { route: ['lr', 'rd'], kind: 'heavy', rate: 4, back: true },
          { route: ['rc'], kind: 'slow', rate: 0.8, speed: 0.4 },
          { route: ['rw'], rate: 0.8, back: true },
        ],
      },
    },
    {
      short: 'Recap',
      chapter: 'recap',
      title: 'Recap',
      body: [
        'Unit tests check one piece quickly, with table-driven cases and small fakes behind interfaces. Integration tests use real neighbours such as a database in a container and `httptest`. Contract tests catch breaking changes between teams, and a few end-to-end journeys prove the whole. Keep the pyramid wide at the bottom, use coverage to find gaps, fix flaky tests at the cause, and test for load and failure too.',
        'Tests only help if they run on every change and gate what ships. That is the next story: **CI/CD & Deployments**.',
      ],
      metrics: { escaped: 1, ciTime: '6 min', flaky: 2 },
      scene: {
        entities: {
          dev: dev({ sub: 'git push' }),
          ci: runner([{ text: 'all green', tone: 'green', icon: 'check' }]),
          unit: layer(-6, 'Unit: 1,800', 'about 5 s'),
          integ: layer(0, 'Integration: 240', 'about 60 s'),
          e2e: layer(6, 'End to end: 12', 'about 5 min'),
        },
        links: { dc: link('dev', 'ci'), cu: link('ci', 'unit', { via: [[-4, 4], [-6, 4]] }), ci2: link('ci', 'integ', { via: [[-4, 4], [0, 4]] }), ce: link('ci', 'e2e', { via: [[-4, 4], [6, 4]] }) },
        flows: [
          { route: ['dc'], rate: 0.5 },
          { route: ['cu'], rate: 4, speed: 2 },
          { route: ['ci2'], rate: 1.4 },
          { route: ['ce'], rate: 0.4, speed: 0.5 },
        ],
      },
    },
  ],
  lessons: ['l3-testing-basics', 'l3-table-tests', 'l3-fakes-mocks', 'l3-http-testing-handlers', 'l3-testing-coverage-examples', 'l3-fuzzing'],
  goTakeaway:
    'Go has testing built in: `_test.go` files, `func TestXxx(t *testing.T)`, and `go test ./...`. Idiomatic Go tests are table-driven with `t.Run` subtests, use small consumer-defined interfaces so a hand-written fake can replace a slow dependency, and test HTTP handlers in-process with `net/http/httptest`. The toolchain adds `-race` for data races, `-cover` for coverage, `-fuzz` for fuzzing, `-short` to skip slow suites, benchmarks with `b.Loop`, and `testing/synctest` for deterministic tests of time-based concurrent code.',
  thinking: {
    model: 'A test is a question you ask the code automatically, forever. Ask each question at the lowest level that can answer it: the lower the level, the faster, cheaper and more precise the answer.',
    questions: [
      'What is the riskiest thing this change could break, and who would notice first?',
      'What is the smallest piece of code that can show the bug: one function, one handler, or only the whole system?',
      'Which dependencies are slow, paid or owned by someone else, and which of them must be real for the test to mean anything?',
      'Where are the edges: empty, zero, one, the limit, one past the limit, the error path?',
      'Will this test give the same answer on every run, on every machine, in any order?',
      'If this test goes red, will the message tell me what broke without opening a debugger?',
    ],
    approach: [
      'Write the failing test that reproduces the bug or describes the new behaviour before changing code.',
      'Start with a table-driven unit test over the boundaries; fake only what is slow, paid or not yours.',
      'Add an integration test where the risk is in the seam: SQL, migrations, HTTP routing, serialisation.',
      'Add a contract test where another team owns one side of the call.',
      'Keep end-to-end tests for the few journeys that make money, and run some as smoke tests after deploys.',
      'When a bug escapes, ask which level would have caught it most cheaply, and add the test there.',
    ],
    rulesOfThumb: [
      'Most tests should be unit tests that run in seconds; if the suite is slow, people stop running it.',
      'Fake what you own the contract for; use the real thing, in a container, for your own database.',
      'A flaky test is a bug. Fix it or quarantine it with an owner and a date, but never just re-run it.',
      'Never `time.Sleep` to wait for something in a test; wait for the condition with a deadline.',
      'Coverage finds untested code; it does not prove the tested code is right. Use it to look, not to grade.',
    ],
    misconceptions: [
      { myth: 'More end-to-end tests make a release safer.', reality: 'Past a handful, they make feedback slow and flaky, and people learn to ignore red. Most safety comes from many fast, precise lower-level tests.' },
      { myth: 'High coverage means the code is well tested.', reality: 'Coverage counts lines that ran, not things that were checked. A test with no assertions still turns lines green.' },
      { myth: 'If all the tests pass with mocks, the integration works.', reality: 'Mocks only know what you told them. Integration and contract tests check the real seams.' },
    ],
    models: ['short-feedback-loops', 'what-if-it-fails', 'boundaries-and-contracts'],
  },
  modelNote: 'A conceptual model: test counts, run times and bug numbers are illustrative, and packets stand for test calls rather than real traffic.',
}
