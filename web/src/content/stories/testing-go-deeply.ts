import type { Scene, SceneEntity, SceneFlow, SceneLink, SceneTag, Story } from '../../types/story.ts'

// --- scene helpers (local to this story) -----------------------------------
// Left to right: a developer pushes, CI fans out to test jobs, every job drives the
// same Go package. Jobs sit in one column at x = 0 so new ones fade in below the last.
const dev = (extra: Partial<SceneEntity> = {}): SceneEntity => ({ kind: 'user', x: -18, y: 0, label: 'Developer', sub: 'git push', ...extra })
const ci = (tags: SceneTag[] = [], extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'ci', x: -11, y: 0, label: 'CI pipeline', sub: 'on every push', tags, ...extra,
})
const pkg = (tags: SceneTag[] = [], extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'service', x: 13, y: -4, label: 'payments-api', sub: 'money · notify · retry', go: 'money.Parse', tags, ...extra,
})
// jobs step down a slanted column (1.5 units right per 6 down) so each one's tags and label clear its neighbours
const job = (y: number, label: string, sub: string, tags: SceneTag[] = [], extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'worker', x: y / 4, y, label, sub, tags, ...extra,
})
const unit = (tags: SceneTag[] = [], extra: Partial<SceneEntity> = {}) => job(-12, 'example tests', '40 table cases', tags, extra)
const prop = (tags: SceneTag[] = [], extra: Partial<SceneEntity> = {}) => job(-6, 'property tests', '10,000 generated', tags, extra)
const fuzz = (tags: SceneTag[] = [], extra: Partial<SceneEntity> = {}) => job(0, 'fuzz target', 'FuzzParse', tags, { kind: 'job', ...extra })
const race = (tags: SceneTag[] = [], extra: Partial<SceneEntity> = {}) => job(6, 'race + leak check', 'go test -race', tags, extra)
const mut = (tags: SceneTag[] = [], extra: Partial<SceneEntity> = {}) => job(12, 'mutation run', 'nightly', tags, { kind: 'job', ...extra })
const corpus = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'storage', x: 7, y: -13, label: 'testdata/fuzz', sub: 'saved failing inputs', ...extra,
})

type JobId = 'unit' | 'prop' | 'fuzz' | 'race' | 'mut'
const JOB_Y: Record<JobId, number> = { unit: -12, prop: -6, fuzz: 0, race: 6, mut: 12 }
const short: Record<JobId, string> = { unit: 'u', prop: 'p', fuzz: 'f', race: 'r', mut: 'm' }

/** dev → ci, ci → each job, each job → package. */
const linksFor = (jobs: JobId[], extra: Record<string, SceneLink> = {}): Record<string, SceneLink> => {
  const out: Record<string, SceneLink> = { dc: { from: 'dev', to: 'ci' } }
  // combs: CI's wires run along x = −11 and turn into each job; results gather on x = 7 into the package
  for (const j of jobs) {
    out[`c${short[j]}`] = { from: 'ci', to: j, via: JOB_Y[j] ? [[-11, JOB_Y[j]]] : undefined }
    out[`${short[j]}p`] = { from: j, to: 'pkg', via: [[7, JOB_Y[j]], [7, -4]] }
  }
  return { ...out, ...extra }
}
/** One flow per job: inputs go out, results come back. */
const drive = (j: JobId, rate: number, extra: Partial<SceneFlow> = {}): SceneFlow => ({
  route: [`c${short[j]}`, `${short[j]}p`], rate, back: true, ...extra,
})
const push = (rate = 0.6): SceneFlow => ({ route: ['dc'], rate })

const allJobs: JobId[] = ['unit', 'prop', 'fuzz', 'race', 'mut']
const finalScene = (): Scene => ({
  entities: {
    dev: dev(),
    ci: ci([{ text: 'green, and meaningful', tone: 'green', icon: 'check' }]),
    unit: unit([{ text: 'synctest clocks', icon: 'clock' }]),
    prop: prop([{ text: 'round trip · invariants', icon: 'refresh' }]),
    fuzz: fuzz([{ text: 'seeds on PR', icon: 'bug' }]),
    race: race([{ text: '-race · goleak', icon: 'shield' }]),
    mut: mut([{ text: 'few survivors', tone: 'green' }]),
    corpus: corpus(),
    pkg: pkg([{ text: 'invariants hold', tone: 'green', icon: 'check' }]),
  },
  links: linksFor(allJobs, { fc: { from: 'fuzz', to: 'corpus', via: [[3, 0], [3, -13]], style: 'dashed' } }),
  flows: [push(), drive('unit', 1.2), drive('prop', 1.6, { kind: 'heavy' }), drive('fuzz', 1.6, { kind: 'heavy' }), drive('race', 1), drive('mut', 0.8)],
})

export const story: Story = {
  id: 'testing-go-deeply',
  part: 'engineering',
  title: 'Testing Go Beyond Examples',
  summary: 'Property-based tests, fuzzing, goroutine-leak checks, race-enabled CI and mutation testing: tests that find the bugs you did not imagine.',
  minutes: 10,
  level: 'intermediate',
  metrics: [
    { id: 'coverage', label: 'Line coverage', unit: 'pct' },
    { id: 'caught', label: 'Bugs caught in CI', unit: 'count', good: 'high' },
    { id: 'ci', label: 'PR test time', unit: 'none' },
    { id: 'flaky', label: 'Flaky CI runs', unit: 'pct', good: 'low' },
  ],
  legend: [
    { kind: 'req', label: 'test input' },
    'res',
    { kind: 'heavy', label: 'generated input' },
    { kind: 'mine', label: 'input that breaks it' },
    { kind: 'write', label: 'shared memory write' },
    { kind: 'retry', label: 'repeated run' },
    'fail',
  ],
  goals: [
    { text: 'Why example tests only check the inputs you thought of', step: 1 },
    { text: 'Property-based tests: round trips, invariants and oracles', step: 2 },
    { text: 'Fuzzing with testing.F and keeping what it finds', step: 4 },
    { text: 'Catching goroutine leaks and data races in CI', step: 6 },
    { text: 'Testing time-based code with testing/synctest', step: 8 },
    { text: 'Mutation testing, and why coverage is not test quality', step: 9 },
    { text: 'Hunting flaky tests with -count and -shuffle', step: 10 },
  ],
  steps: [
    {
      short: 'All green',
      chapter: 'setup',
      title: 'Ninety-one percent and green',
      body: [
        'Our Go service `payments-api` has a small `money` package: `Format(cents int64) string` turns 1234 into "12.34", and `Parse` turns it back. It also has a `notify` package that sends webhooks and a `retry` package with exponential backoff.',
        'CI runs `go test ./...` on every push: 40 table-driven cases, all passing, 91% line coverage. The team feels safe. The rest of this story is about why that feeling is only partly earned.',
      ],
      callout: { kind: 'insight', text: 'An example test checks one input you chose. It can only find bugs you were already half expecting.' },
      metrics: { coverage: 91, caught: 0, ci: '2 min', flaky: 2.5 },
      scene: {
        entities: {
          dev: dev(),
          ci: ci([{ text: 'all green', tone: 'green', icon: 'check' }]),
          unit: unit([{ text: '40 / 40 pass', tone: 'green' }, { text: 'coverage 91%', icon: 'gauge' }]),
          pkg: pkg(),
        },
        links: linksFor(['unit']),
        flows: [push(), drive('unit', 1.4)],
      },
    },
    {
      short: 'Escaped bug',
      chapter: 'problem',
      title: 'The refund that changed sign',
      body: [
        'A support ticket: a customer was refunded 50 cents and got *charged* 50 cents. `Format(-50)` correctly returns "-0.50". But `Parse` splits on the dot, converts "-0" to the integer 0, and the minus sign vanishes: it returns +50.',
        'Every table case used whole amounts like "12.34" or "-5.00". Nobody wrote "a negative amount smaller than one unit", because nobody imagined it. The line was covered; the *input* never was.',
      ],
      callout: { kind: 'warn', text: 'Coverage says a line ran. It says nothing about which values flowed through it.' },
      changes: ['+ Real users hit the bug in production', '~ Parse("-0.50") returns +50', '~ Table tests never tried |amount| < 1.00'],
      metrics: { coverage: 91, caught: 0, ci: '2 min', flaky: 2.5 },
      scene: {
        entities: {
          dev: dev(),
          ci: ci([{ text: 'all green', tone: 'green', icon: 'check' }]),
          unit: unit([{ text: '40 / 40 pass', tone: 'green' }]),
          pkg: pkg([{ text: '"-0.50" → +50', tone: 'red', icon: 'bug' }], { state: 'hot' }),
          users: { kind: 'users', x: 17, y: 4, count: 6, label: 'customers', sub: 'refunds', state: 'new' },
        },
        links: linksFor(['unit'], { up2: { from: 'users', to: 'pkg', fail: 0.3 } }),
        flows: [push(), drive('unit', 1.2), { route: ['up2'], rate: 1.6, back: true }],
      },
    },
    {
      short: 'Properties',
      chapter: 'technique',
      title: 'State a rule, let the machine pick inputs',
      body: [
        'A **property-based test** states something that must hold for *every* input, then generates thousands of inputs to try to break it. The obvious rule here is a **round trip**: for any amount `c`, `Parse(Format(c))` must equal `c`.',
        'The standard library has `testing/quick`: `quick.Check(f, nil)` calls a `func(int64) bool` with random values. But it draws uniformly from the whole int64 range, so it almost never tries a small negative number, and it does not shrink a failure to a simple one (the package is frozen). A hand-written generator biased towards **edges** (0, ±1, ±99, ±100, the int64 limits, small values of both signs) found `-50` within milliseconds.',
      ],
      callout: { kind: 'tip', text: 'Always print the seed on failure. A random test you cannot replay is a rumour, not a bug report.' },
      changes: ['+ Property job: 10,000 generated amounts', '+ Generator biased towards edge values', '~ Found: Parse(Format(-50)) = 50'],
      metrics: { coverage: 91, caught: 1, ci: '2 min', flaky: 2.5 },
      scene: {
        entities: {
          dev: dev(),
          ci: ci([{ text: 'failed: round trip', tone: 'red', icon: 'alert' }]),
          unit: unit([{ text: '40 / 40 pass', tone: 'green' }]),
          prop: prop([{ text: 'Parse(Format(c)) == c', icon: 'refresh' }, { text: 'found c = -50', tone: 'red', icon: 'bug' }], { state: 'new' }),
          pkg: pkg([{ text: 'sign lost < 1.00', tone: 'red', icon: 'bug' }]),
        },
        links: linksFor(['unit', 'prop']),
        flows: [push(), drive('unit', 1), drive('prop', 2.4, { pattern: ['heavy', 'heavy', 'heavy', 'heavy', 'heavy', 'mine'] })],
      },
      go: {
        code: `// cents draws amounts biased towards the edges where bugs live.
func cents(r *rand.Rand) int64 {
	switch r.IntN(3) {
	case 0:
		edges := []int64{0, 1, -1, 99, -99, 100, -100, math.MaxInt64, math.MinInt64}
		return edges[r.IntN(len(edges))]
	case 1:
		return r.Int64N(2001) - 1000 // small, both signs
	default:
		return int64(r.Uint64()) // anywhere in range
	}
}

func TestFormatParseRoundTrip(t *testing.T) {
	seed := uint64(time.Now().UnixNano()) // or a fixed seed in CI
	r := rand.New(rand.NewPCG(seed, 0))
	for range 10_000 {
		c := cents(r)
		s := money.Format(c)
		if got, err := money.Parse(s); err != nil || got != c {
			t.Fatalf("seed %d: Format(%d) = %q, Parse gave %d, %v", seed, c, s, got, err)
		}
	}
}`,
        caption: 'A hand-rolled property test with `math/rand/v2`. The generator decides what the test explores; the seed in the failure message makes any find replayable. Third-party libraries add automatic shrinking if you need it.',
        lesson: 'l3-table-tests',
      },
    },
    {
      short: 'Which rules',
      chapter: 'technique',
      title: 'Where good properties come from',
      body: [
        'Finding the rule is the hard part. Four shapes cover most code. **Round trip**: decode(encode(x)) == x, for parsers, codecs, serialisers. **Invariants**: things that are always true of the output, such as "a sorted slice has the same length and elements" or "split shares add up to the total". **Oracle**: compare against a slow, obviously correct version (`math/big`, a linear scan, the old implementation). **Metamorphic**: change the input in a known way and predict the output change, such as "adding a discount never raises the price".',
        'The invariant test on `money.Split(total, n)` found the second bug at once: `Split(1000, 3)` returned three shares of 333, and one cent disappeared from every three-way split.',
      ],
      callout: { kind: 'insight', text: 'Properties say *what* must be true, not *which* answer to expect. That is why they keep working on inputs nobody wrote down.' },
      changes: ['+ Invariant: shares sum to the total', '+ Oracle: compare with math/big', '~ Found: Split loses a cent'],
      metrics: { coverage: 91, caught: 2, ci: '2 min', flaky: 2.5 },
      scene: {
        entities: {
          dev: dev(),
          ci: ci([{ text: 'failed: invariant', tone: 'red', icon: 'alert' }]),
          unit: unit(),
          prop: prop([{ text: 'round trip', icon: 'refresh' }, { text: 'sum(shares) == total', icon: 'check' }, { text: 'oracle: math/big', icon: 'search' }]),
          pkg: pkg([{ text: 'Split(1000, 3) = 999', tone: 'red', icon: 'bug' }]),
        },
        links: linksFor(['unit', 'prop']),
        flows: [push(), drive('unit', 1), drive('prop', 2.4, { pattern: ['heavy', 'heavy', 'heavy', 'heavy', 'mine'] })],
      },
    },
    {
      short: 'Fuzzing',
      chapter: 'technique',
      title: 'Fuzzing: let coverage guide the inputs',
      body: [
        'A property test draws inputs blindly. A **fuzzer** watches which code paths each input reaches and mutates the inputs that found new paths. Go has this built in: write `func FuzzParse(f *testing.F)`, give it seed inputs with `f.Add`, and put your checks inside `f.Fuzz`. Then run `go test -run=^$ -fuzz=FuzzParse -fuzztime=10m ./money`.',
        'Within a minute it found that `Parse("5.")` **panics** with an index out of range: the code assumed two digits after a dot. Go minimised the input and wrote it to `testdata/fuzz/FuzzParse/`. Commit that file: from now on plain `go test` runs it as a regression case, with no fuzzing engine needed.',
      ],
      callout: { kind: 'warn', text: 'Fuzz anything that parses input you do not control: request bodies, headers, file formats, query strings. A panic there is a crash an attacker can trigger.' },
      changes: ['+ FuzzParse with 4 seed inputs', '+ Failing input saved in testdata/fuzz', '~ Found: Parse("5.") panics'],
      metrics: { coverage: 93, caught: 3, ci: '2 min', flaky: 2.5 },
      predict: {
        question: 'The fuzz target passes for an hour with no failures. Does that prove `Parse` has no bugs?',
        hint: 'What exactly does the fuzz function check?',
      },
      scene: {
        entities: {
          dev: dev(),
          ci: ci([{ text: 'failed: panic', tone: 'red', icon: 'alert' }]),
          unit: unit(),
          prop: prop(),
          fuzz: fuzz([{ text: 'coverage-guided', icon: 'search' }, { text: 'panic on "5."', tone: 'red', icon: 'bug' }], { state: 'new' }),
          corpus: corpus({ state: 'new', tags: [{ text: '+1 crasher', tone: 'amber', icon: 'file' }] }),
          pkg: pkg([{ text: 'index out of range', tone: 'red', icon: 'alert' }], { state: 'hot' }),
        },
        links: linksFor(['unit', 'prop', 'fuzz'], { fc: { from: 'fuzz', to: 'corpus', via: [[3, 0], [3, -13]], style: 'dashed', label: 'minimised' } }),
        flows: [
          push(), drive('unit', 0.8), drive('prop', 1.2, { kind: 'heavy' }),
          drive('fuzz', 3.6, { pattern: ['heavy', 'heavy', 'heavy', 'heavy', 'heavy', 'heavy', 'mine'], speed: 1.6 }),
          { route: ['fc'], rate: 0.4, kind: 'mine' },
        ],
      },
      go: {
        code: `func FuzzParse(f *testing.F) {
	for _, s := range []string{"0.00", "-0.50", "12.34", "1000000.00"} {
		f.Add(s) // seed corpus: plain go test runs these too
	}
	f.Fuzz(func(t *testing.T, s string) {
		c, err := money.Parse(s) // must never panic, whatever s is
		if err != nil {
			return // rejecting junk is fine
		}
		back, err := money.Parse(money.Format(c))
		if err != nil || back != c {
			t.Fatalf("Parse(%q) = %d, round trip gave %d, %v", s, c, back, err)
		}
	})
}`,
        caption: 'The fuzz body is a property: never panic, and anything accepted must survive a round trip. The fuzz function must be fast and deterministic, and it may only use `*testing.T` methods.',
        lesson: 'l3-fuzzing',
      },
    },
    {
      short: 'Fuzz in CI',
      chapter: 'case',
      title: 'Where fuzzing fits in the pipeline',
      body: [
        'Fuzzing never "finishes", so it does not belong in the pull request gate. Split it: every PR runs the **seed corpus** (the `f.Add` values plus `testdata/fuzz`) as ordinary tests, which takes milliseconds. A **nightly** job runs each fuzz target for a fixed time, for example `-fuzztime=30m`, one target per `go test` call (the `-fuzz` flag must match exactly one target in one package).',
        'When the nightly job finds a failure, it uploads the new `testdata/fuzz` file as an artifact and opens an issue. A human checks it, fixes the bug, and commits the file with the fix, so the bug can never return quietly. The engine\'s own generated corpus lives in the build cache (`$GOCACHE/fuzz`); keep that cache between nightly runs so the fuzzer does not start from zero each time.',
      ],
      callout: { kind: 'tip', text: 'Budget fuzzing like any other compute: a few CPU-hours a night on the parsers that face the internet is cheap; fuzzing every helper is not worth it.' },
      changes: ['~ PR gate: seed corpus only', '+ Nightly: 30 min per fuzz target', '+ Fuzz cache kept between runs', '+ New crashers become committed tests'],
      metrics: { coverage: 93, caught: 3, ci: '2 min', flaky: 2.5 },
      scene: {
        entities: {
          dev: dev(),
          ci: ci([{ text: 'PR: seeds only', icon: 'check' }, { text: 'nightly: -fuzztime 30m', icon: 'clock' }]),
          unit: unit(),
          prop: prop(),
          fuzz: fuzz([{ text: 'nightly', icon: 'clock' }, { text: 'cache kept', icon: 'database' }], { sub: 'FuzzParse, 30 min' }),
          corpus: corpus({ tags: [{ text: 'committed with fix', tone: 'green', icon: 'check' }] }),
          pkg: pkg([{ text: 'fixed: "5." rejected', tone: 'green', icon: 'check' }]),
        },
        links: linksFor(['unit', 'prop', 'fuzz'], { fc: { from: 'fuzz', to: 'corpus', via: [[3, 0], [3, -13]], style: 'dashed' }, cc: { from: 'corpus', to: 'unit', style: 'dashed', label: 'regression cases' } }),
        flows: [
          push(), drive('unit', 1), drive('prop', 1.4, { kind: 'heavy' }), drive('fuzz', 2.4, { kind: 'heavy' }),
          { route: ['cc'], rate: 0.5 },
        ],
      },
    },
    {
      short: 'Leaks',
      chapter: 'technique',
      title: 'The goroutine that never returns',
      body: [
        'After a week in production, `payments-api` holds 4,800 goroutines and climbing. The `notify` package sends each webhook in a goroutine that writes its result to an unbuffered channel. When the caller gives up after its timeout, nobody reads that channel, so the goroutine blocks on the send forever, holding its memory and its HTTP connection.',
        'The fix is one character (a buffered channel of size 1), but the *lesson* is to check for leaks in tests. The third-party library `go.uber.org/goleak` does this: call `goleak.VerifyTestMain(m)` in `TestMain`, or `defer goleak.VerifyNone(t)` in one test, and the test fails, printing the stack of every goroutine still running at the end. A crude stdlib version compares `runtime.NumGoroutine()` before and after, with a short wait.',
      ],
      callout: { kind: 'tip', text: 'Test the timeout path, not just the happy path. Leaks hide in the branch where the caller stops listening.' },
      changes: ['+ Leak check after every test (goleak)', '+ Test for the webhook timeout path', '~ Found: goroutine blocked on send', '~ Fix: result channel buffered (size 1)'],
      metrics: { coverage: 93, caught: 4, ci: '2.5 min', flaky: 2.5 },
      predict: {
        question: 'A goroutine sends its result on an unbuffered channel, but the caller has already returned after a timeout. What happens to that goroutine?',
        hint: 'An unbuffered send waits for a receiver.',
      },
      scene: {
        entities: {
          dev: dev(),
          ci: ci([{ text: 'failed: leak', tone: 'red', icon: 'alert' }]),
          unit: unit(),
          prop: prop(),
          fuzz: fuzz(),
          race: race([{ text: 'goleak.VerifyTestMain', icon: 'search' }, { text: '1 goroutine left', tone: 'red', icon: 'bug' }], { state: 'new', label: 'leak check', sub: 'after every test' }),
          pkg: pkg([{ text: 'goroutines 4,800 ↑', tone: 'red', icon: 'trend' }], { state: 'slow' }),
          leaked: { kind: 'goroutine', x: 17, y: 0, label: 'webhook sender', sub: 'blocked on send', go: 'ch <- res', state: 'hot', tags: [{ text: '+1 per timeout', tone: 'red' }] },
        },
        links: linksFor(['unit', 'prop', 'fuzz', 'race'], { lk: { from: 'pkg', to: 'leaked', style: 'cut' } }),
        flows: [push(), drive('unit', 0.8), drive('prop', 1, { kind: 'heavy' }), drive('fuzz', 1, { kind: 'heavy' }), drive('race', 1.2, { pattern: ['req', 'req', 'mine'] })],
      },
    },
    {
      short: 'Race detector',
      chapter: 'technique',
      title: 'Turn on -race, and give it something to see',
      body: [
        'The `notify` package keeps per-endpoint failure counts in a plain map. Two webhook goroutines update it at once: a **data race**, which in Go is undefined behaviour and can even crash with "concurrent map writes". `go test -race ./...` instruments every memory access and reports both stacks the moment two goroutines touch the same memory without synchronisation.',
        'Two limits matter. The detector only sees races on code paths that **actually run concurrently in the test**, so write tests that call the code from several goroutines, or use parallel subtests. And it is expensive: the Go docs say memory may grow 5–10× and run time 2–20×. Run it on every PR anyway, in its own job, and run your service in staging with a `-race` build now and then.',
      ],
      callout: { kind: 'warn', text: 'No race report means no race was *executed*, not that the code is race-free.' },
      changes: ['~ Leak job also runs with -race', '+ Concurrent test: 8 goroutines notify at once', '~ Found: map written by two goroutines', '~ Fix: sync.Mutex around the counts'],
      metrics: { coverage: 93, caught: 5, ci: '4 min', flaky: 2.5 },
      scene: {
        entities: {
          dev: dev(),
          ci: ci([{ text: 'failed: DATA RACE', tone: 'red', icon: 'alert' }]),
          unit: unit(),
          prop: prop(),
          fuzz: fuzz(),
          race: race([{ text: '2–20× slower', tone: 'amber' }, { text: 'map race', tone: 'red', icon: 'bug' }]),
          pkg: pkg([{ text: 'failures map', tone: 'amber', icon: 'hash' }]),
          g1: { kind: 'goroutine', x: 9, y: -10, label: 'sender A', go: 'counts[url]++', state: 'new' },
          g2: { kind: 'goroutine', x: 15, y: 3, label: 'sender B', go: 'counts[url]++', state: 'new' },
        },
        links: linksFor(['unit', 'prop', 'fuzz', 'race'], { a: { from: 'g1', to: 'pkg', label: 'write' }, b: { from: 'g2', to: 'pkg', label: 'write' } }),
        flows: [
          push(), drive('unit', 0.8), drive('prop', 1, { kind: 'heavy' }), drive('fuzz', 1, { kind: 'heavy' }), drive('race', 1, { speed: 0.6 }),
          { route: ['a'], rate: 1.4, kind: 'write' },
          { route: ['b'], rate: 1.4, kind: 'write' },
        ],
      },
    },
    {
      short: 'Fake time',
      chapter: 'technique',
      title: 'Testing backoff without waiting for it',
      body: [
        'The `retry` tests used real time: a backoff of 1 s, 2 s and 4 s means a 7-second test, and checks like "after 1.5 s there should be two calls" fail when a busy CI machine runs slow. Those tests caused most of our flaky runs.',
        '`testing/synctest` (stable since Go 1.25) fixes this. `synctest.Test(t, f)` runs `f` in a **bubble** with a fake clock: time only moves when every goroutine in the bubble is blocked, and then it jumps straight to the next timer. `synctest.Wait()` blocks until every other goroutine in the bubble is durably blocked, so you can assert on settled state. The 7-second test now takes microseconds and asserts the timing *exactly*.',
      ],
      callout: { kind: 'insight', text: 'Sleeping in a test is a guess about how fast the machine is. A fake clock replaces the guess with a fact.' },
      changes: ['− time.Sleep-based assertions', '+ synctest.Test bubble with a fake clock', '~ Retry test 7 s → under 1 ms', '~ Timing asserted exactly, not roughly'],
      metrics: { coverage: 93, caught: 5, ci: '3 min', flaky: 1.2 },
      predict: {
        question: 'Inside a synctest bubble, a goroutine sleeps for one hour and nothing else is running. How long does the test take on the wall clock?',
        hint: 'When does the fake clock advance?',
      },
      scene: {
        entities: {
          dev: dev(),
          ci: ci([{ text: 'green', tone: 'green', icon: 'check' }]),
          unit: unit([{ text: 'synctest bubble', icon: 'clock' }, { text: '7 s → 0.3 ms', tone: 'green', icon: 'timer' }], { sub: 'incl. retry backoff' }),
          prop: prop(),
          fuzz: fuzz(),
          race: race(),
          pkg: pkg([{ text: 'retry: 1 s, 2 s, 4 s', icon: 'refresh' }]),
        },
        links: linksFor(['unit', 'prop', 'fuzz', 'race']),
        flows: [push(), drive('unit', 2.4, { speed: 2 }), drive('prop', 1, { kind: 'heavy' }), drive('fuzz', 1, { kind: 'heavy' }), drive('race', 0.8, { speed: 0.6 })],
      },
      go: {
        code: `func TestRetryBacksOff(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		var calls atomic.Int32
		start := time.Now() // the bubble's fake clock
		errc := make(chan error, 1)
		go func() {
			errc <- retry.Do(t.Context(), 4, time.Second, func() error {
				calls.Add(1)
				return errUnavailable
			})
		}()
		time.Sleep(2 * time.Second) // instant: tries ran at 0 s and 1 s
		synctest.Wait()             // let the retry goroutine settle
		if n := calls.Load(); n != 2 {
			t.Fatalf("after 2 s: %d calls, want 2", n)
		}
		err := <-errc // tries at 3 s and 7 s, then it gives up
		if !errors.Is(err, errUnavailable) || time.Since(start) != 7*time.Second {
			t.Fatalf("err %v after %v, want 7 s", err, time.Since(start))
		}
	})
}`,
        caption: '`retry.Do` here is our own package: 4 attempts, doubling from 1 s. Inside the bubble `time.Now`, `time.Sleep` and timers use the fake clock, so the elapsed time is exactly 7 s and the test runs in well under a millisecond.',
        lesson: 'l4-synctest',
      },
    },
    {
      short: 'Mutants',
      chapter: 'insight',
      title: 'Who tests the tests?',
      body: [
        '**Mutation testing** changes the code on purpose and checks that some test notices. A tool makes small edits, one at a time: `>=` becomes `>`, `+` becomes `-`, a `return err` becomes `return nil`, a call is deleted. Each edited version is a *mutant*. If the suite still passes, the mutant **survived**: those lines ran, but no assertion cared what they did.',
        'Our nightly run produced 40 mutants of the `money` and `notify` packages; 6 survived. One flipped the refund limit check from `amount >= limit` to `amount > limit` and every test still passed, because no case used an amount exactly at the limit. Another removed a whole error check; the test called the function but only asserted `err == nil`. Go has third-party mutation tools; whichever you use, run it nightly or only on changed packages, because every mutant costs a test run.',
      ],
      callout: { kind: 'insight', text: 'Coverage measures what your tests *execute*. Mutation testing measures what your tests *check*. 100% coverage with zero assertions is possible.' },
      changes: ['+ Nightly mutation run: 40 mutants', '~ 34 killed, 6 survived', '+ Boundary case: amount == limit', '+ Assertions on the error paths'],
      metrics: { coverage: 93, caught: 6, ci: '3 min', flaky: 1.2 },
      predict: {
        question: 'Every line of `CheckLimit` is covered. A tool flips `>=` to `>` and all tests still pass. What does that tell you about the tests?',
        hint: 'Which input would behave differently under the two operators?',
      },
      scene: {
        entities: {
          dev: dev(),
          ci: ci([{ text: 'nightly: 6 survivors', tone: 'amber', icon: 'alert' }]),
          unit: unit([{ text: 'coverage 93%', icon: 'gauge' }]),
          prop: prop(),
          fuzz: fuzz(),
          race: race(),
          mut: mut([{ text: '34 / 40 killed', tone: 'green' }, { text: '>= → > survived', tone: 'amber', icon: 'bug' }], { state: 'new' }),
          pkg: pkg([{ text: 'mutant applied', tone: 'amber', icon: 'split' }]),
        },
        links: linksFor(allJobs),
        flows: [push(), drive('unit', 0.8), drive('prop', 0.8, { kind: 'heavy' }), drive('fuzz', 0.8, { kind: 'heavy' }), drive('race', 0.6), drive('mut', 1.6, { pattern: ['fail', 'fail', 'fail', 'fail', 'fail', 'mine'] })],
      },
    },
    {
      short: 'Flaky hunt',
      chapter: 'case',
      title: 'Case: the test that fails one run in forty',
      body: [
        '`TestLimiterResets` fails about once in 40 CI runs and never on a laptop. Retrying until green would hide a real bug, so we hunt it. Step one, reproduce: `go test -run=TestLimiterResets -count=500 -race ./notify` runs it 500 times (and `-count` also bypasses the test cache). It passes 500 times alone. Step two, change the order: `go test -shuffle=on -count=20 ./notify` randomises test order and prints the seed it used. It fails on run 7; `-shuffle=1735041122` (that printed seed) now fails every time.',
        'The cause: another test sets the package-level `defaultLimiter` and never restores it, so the limiter test only fails when it runs *after* that one. The fix is no shared mutable globals in tests: build a fresh value per test, restore with `t.Cleanup`, use `t.TempDir` and port 0. Also try `-cpu=1,4` to change scheduling. While a flaky test is being fixed, quarantine it with a named owner and a deadline instead of retrying it forever.',
      ],
      callout: { kind: 'tip', text: 'Common flake causes in Go: test order and shared globals, real time, map iteration order, fixed ports, parallel subtests sharing state, and goroutines still running after the test ends.' },
      changes: ['+ -count=500 to reproduce', '+ -shuffle=on, seed printed and replayed', '~ Cause: test mutated a package global', '~ Fix: fresh value per test, t.Cleanup'],
      metrics: { coverage: 93, caught: 7, ci: '3 min', flaky: 0.2 },
      scene: {
        entities: {
          dev: dev({ tags: [{ text: 'no blind retries', icon: 'ban' }] }),
          ci: ci([{ text: '-shuffle=1735041122', icon: 'hash' }, { text: 'fails every time', tone: 'red', icon: 'replay' }]),
          unit: unit([{ text: '-count=500 -race', icon: 'replay' }, { text: 'order-dependent', tone: 'amber', icon: 'bug' }], { label: 'TestLimiterResets', sub: 'reproduce, then shuffle', state: 'slow' }),
          prop: prop(),
          fuzz: fuzz(),
          race: race(),
          pkg: pkg([{ text: 'global defaultLimiter', tone: 'amber', icon: 'alert' }]),
        },
        links: linksFor(['unit', 'prop', 'fuzz', 'race'], { cu: { from: 'ci', to: 'unit', via: [[-11, -12]] }, up: { from: 'unit', to: 'pkg', via: [[7, -12], [7, -4]], fail: 0.15 } }),
        flows: [push(), drive('unit', 3, { pattern: ['retry', 'retry', 'retry', 'retry', 'retry', 'retry', 'fail'] }), drive('prop', 0.6, { kind: 'heavy' }), drive('fuzz', 0.6, { kind: 'heavy' }), drive('race', 0.5)],
      },
    },
    {
      short: 'Recap',
      chapter: 'recap',
      title: 'Recap',
      body: [
        'Example tests check what you imagined. **Property tests** state rules (round trip, invariants, oracles) and generate inputs with a replayable seed. **Fuzzing** with `testing.F` follows coverage into odd corners, and every failure it finds becomes a committed regression case. **goleak** and **-race** catch the concurrency bugs examples never trigger, but only on paths your tests run. **synctest** makes time-based code fast and exact. **Mutation testing** checks that your assertions care, which coverage cannot.',
        'Run the cheap checks on every PR and the expensive ones nightly, and treat a flaky test as a bug to hunt with `-count` and `-shuffle`, not a retry to add. For the wider map of unit, integration, contract and end-to-end tests, step back to **Testing**.',
      ],
      metrics: { coverage: 93, caught: 7, ci: '3 min', flaky: 0.2 },
      scene: finalScene(),
    },
  ],
  lessons: ['l3-fuzzing', 'l4-synctest', 'l4-goroutine-leaks', 'l4-race-detector', 'l3-table-tests', 'l7-cicd-pipeline'],
  goTakeaway:
    'Go ships most of this toolkit in the standard toolchain: `testing.F` for coverage-guided fuzzing with a corpus in `testdata/fuzz`, `-race` for the race detector, `testing/synctest` for fake time, `-count`, `-shuffle` and `-cpu` for shaking out flakes, and `math/rand/v2` with a printed seed for hand-rolled property tests (`testing/quick` works for simple cases but is frozen). Leak checking needs a small third-party library such as `go.uber.org/goleak`, or a goroutine count before and after. Design code to be testable this way: keep parsers pure, pass a `context.Context` so goroutines can stop, avoid package-level mutable state, and buffer result channels that a caller may abandon.',
  modelNote: 'A conceptual model: coverage figures, bug counts, CI times, flake rates and mutant counts are illustrative, not measurements. The packages, bugs and seed value are invented for the story. Race-detector overheads are the ranges given in the Go documentation; real overhead depends on the code. Packet rates are slowed down so you can follow them.',
  thinking: {
    model: 'A test suite is a search for counterexamples. Example tests search only where you already looked; properties, fuzzers, race and leak checks and mutants each widen the search in a different direction. The question is never "is it green?" but "what could be wrong that this suite would not notice?"',
    questions: [
      'What must be true for every input here: a round trip, an invariant, or agreement with a simpler oracle?',
      'Which inputs come from outside my control and could reach a panic or a slow path?',
      'Does this code start goroutines or share memory, and does any test exercise that concurrently?',
      'Does the code depend on time, and am I sleeping in tests instead of controlling the clock?',
      'If I broke this line on purpose, which test would fail?',
      'When a test is flaky, what hidden input changes between runs: order, time, scheduling, globals?',
    ],
    approach: [
      'Write the property first, in words, before choosing a tool: what is always true of the output?',
      'Generate inputs biased towards edges and print the seed; add a fuzz target where input is untrusted.',
      'Commit every failing input as a regression case, then fix the code.',
      'Run -race and a leak check on every PR, with at least one test that calls the code from several goroutines.',
      'Replace real sleeps with synctest, and check assertion strength with a periodic mutation run.',
      'Treat each flake as a bug: reproduce with -count, vary order with -shuffle and scheduling with -cpu, then remove the shared state.',
    ],
    rulesOfThumb: [
      'Parsers, codecs and anything handling untrusted input deserve a fuzz target; small internal helpers usually do not.',
      'Round-trip and invariant properties are the cheapest to write and catch the most; reach for an oracle when a slow correct version is easy.',
      'Keep the PR gate fast (minutes): seed corpora and -race on every push, long fuzzing and mutation runs nightly.',
      'A test that needs time.Sleep to pass is a flake waiting to happen; use synctest or inject the clock.',
      'Coverage below about 70% says something is untested; coverage above it says little about quality, so look at mutants instead.',
    ],
    misconceptions: [
      { myth: 'High coverage means the code is well tested.', reality: 'Coverage counts lines executed, not values tried or results checked. A covered line can hide both a missed input and a missing assertion.' },
      { myth: 'If go test -race passes, the code has no data races.', reality: 'The detector only reports races that actually happen during the run. Code paths that never run concurrently in tests are not checked.' },
      { myth: 'A flaky test is just noise; retry it and move on.', reality: 'Flakes usually point at shared state, time or ordering bugs that can also bite in production, and blind retries teach the team to ignore red builds.' },
    ],
    models: ['what-if-it-fails', 'predict-then-check', 'invariants-first'],
  },
}
