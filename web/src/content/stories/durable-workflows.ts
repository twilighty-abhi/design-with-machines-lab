import type { Scene, SceneEntity, SceneLink, SceneTag, Story } from '../../types/story.ts'

// --- scene helpers (local to this story) -----------------------------------
// A Go billing service for a note-taking app. Every signup starts a 14-day trial: a reminder
// on day 13, a charge on day 14, and a week of payment retries ("dunning") if the card fails.
// The customer can cancel at any moment. One trial lives for weeks; we deploy every day.
const customer = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'phone', x: 0, y: -16, label: 'Customer', sub: 'trial #812', ...extra,
})
const api = (tags: SceneTag[] = [], extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'service', x: 0, y: -10, label: 'Billing API', sub: 'Go service', go: 'http.Server', load: 0.3, tags, ...extra,
})
const pay = (tags: SceneTag[] = [], extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'service', x: 10, y: 3, label: 'Payment provider', sub: 'external API', tags, ...extra,
})
const mail = (tags: SceneTag[] = [], extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'service', x: 10, y: 11, label: 'Email provider', sub: 'external API', tags, ...extra,
})

// The hand-rolled version: a status column, a next_run_at column and a cron-style sweeper.
const subs = (tags: SceneTag[] = [], extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'db', x: 0, y: -1, label: 'subscriptions', sub: 'state, next_run_at', tags, ...extra,
})
const sweeper = (tags: SceneTag[] = [], extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'job', x: -8, y: 5, label: 'Sweeper', sub: 'every minute', go: 'time.Ticker', load: 0.4, tags, ...extra,
})
const handRolled = (o: { api?: SceneTag[]; subs?: SceneTag[]; sw?: SceneTag[]; swX?: Partial<SceneEntity>; pay?: SceneTag[]; mail?: SceneTag[] } = {}): Record<string, SceneEntity> => ({
  user: customer(),
  api: api(o.api),
  subs: subs(o.subs),
  sw: sweeper(o.sw, o.swX),
  pay: pay(o.pay),
  mail: mail(o.mail),
})
const handLinks = (extra: Record<string, Partial<SceneLink>> = {}): Record<string, SceneLink> => ({
  ua: { from: 'user', to: 'api' },
  as: { from: 'api', to: 'subs' },
  ss: { from: 'sw', to: 'subs', via: [[-8, -1]], ...extra.ss },
  sp: { from: 'sw', to: 'pay', ...extra.sp },
  sm: { from: 'sw', to: 'mail', via: [[-8, 11]], ...extra.sm },
})

// The durable version: an engine that stores each workflow's event history and timers,
// a task queue, and Go workers that run workflow code and activities.
type EngineOpts = {
  api?: SceneTag[]
  engine?: SceneTag[]
  engineX?: Partial<SceneEntity>
  hist?: SceneTag[]
  tq?: Partial<SceneEntity>
  worker?: SceneTag[]
  workerX?: Partial<SceneEntity>
  pay?: SceneTag[]
  payX?: Partial<SceneEntity>
  mail?: SceneTag[]
}
const engineWorld = (o: EngineOpts = {}): Record<string, SceneEntity> => ({
  user: customer(),
  api: api(o.api),
  engine: { kind: 'server', x: 0, y: -1, label: 'Workflow engine', sub: 'history, timers, queues', load: 0.35, tags: o.engine, ...o.engineX },
  hist: { kind: 'log', x: -11, y: 0, label: 'Event history', sub: 'one per workflow', tags: o.hist },
  tq: { kind: 'queue', x: 0, y: 7, label: 'Task queue', sub: 'billing', count: 2, capacity: 8, ...o.tq },
  worker: { kind: 'worker', x: 0, y: 16, label: 'Go worker', sub: 'workflows + activities', go: 'worker.Worker', load: 0.3, tags: o.worker, ...o.workerX },
  pay: pay(o.pay, o.payX),
  mail: mail(o.mail),
})
const engineLinks = (extra: Record<string, Partial<SceneLink>> = {}): Record<string, SceneLink> => ({
  ua: { from: 'user', to: 'api' },
  ae: { from: 'api', to: 'engine', label: 'start / signal', ...extra.ae },
  eh: { from: 'engine', to: 'hist', ...extra.eh },
  et: { from: 'engine', to: 'tq', ...extra.et },
  tw: { from: 'tq', to: 'worker', label: 'poll', ...extra.tw },
  wp: { from: 'worker', to: 'pay', via: [[4, 16], [4, 3]], ...extra.wp },
  wm: { from: 'worker', to: 'mail', via: [[4, 16], [4, 11]], ...extra.wm },
})
const engineScene = (o: EngineOpts = {}, flows: Scene['flows'] = [], links: Record<string, Partial<SceneLink>> = {}): Scene => ({
  entities: engineWorld(o),
  links: engineLinks(links),
  flows,
})

export const story: Story = {
  id: 'durable-workflows',
  part: 'architecture',
  title: 'Durable Workflows',
  summary: 'Long-running business processes that survive crashes: workflow engines, deterministic replay, timers, signals and versioning.',
  minutes: 11,
  level: 'advanced',
  metrics: [
    { id: 'stuck', label: 'Stuck trials', unit: 'count', good: 'low' },
    { id: 'dup', label: 'Double charges', unit: 'count', good: 'low' },
    { id: 'waiting', label: 'Goroutines waiting', unit: 'count', good: 'low' },
    { id: 'hist', label: 'History events (#812)', unit: 'count' },
  ],
  legend: ['req', 'res', { kind: 'write', label: 'history event' }, { kind: 'msg', label: 'task / signal' }, 'retry', 'fail'],
  goals: [
    { text: 'Why a process that lasts weeks cannot live in memory', step: 0 },
    { text: 'The hand-rolled state machine: status column plus sweeper', step: 1 },
    { text: 'Durable execution: an event history and replay', step: 3 },
    { text: 'Why workflow code must be deterministic', step: 5 },
    { text: 'Activities, retry policies and idempotency', step: 6 },
    { text: 'Durable timers, signals and queries', step: 7 },
    { text: 'Changing workflow code while runs are in flight', step: 8 },
    { text: 'Running the engine: limits, monitoring and cost', step: 10 },
  ],
  steps: [
    {
      short: 'Weeks long',
      chapter: 'problem',
      title: 'A process that outlives every deploy',
      body: [
        'A signup starts a trial. On day 13 we email a reminder, on day 14 we charge the card, and if the charge fails we retry over the next week before cancelling. The customer can cancel at any moment. One trial runs for up to three weeks.',
        'The first version starts a goroutine per signup that calls `time.Sleep` for 13 days. It works in the demo. Then we deploy, as we do every day, and every sleeping goroutine dies with the old process. Nothing remembers those trials: no reminder, no charge, and nobody notices until finance asks why revenue dipped.',
      ],
      callout: { kind: 'warn', text: 'Any state that lives only in a process lives only until the next deploy, crash or autoscaler decision. For a process that lasts weeks, that is a certainty, not a risk.' },
      metrics: { stuck: 1900, dup: 0, waiting: 40000, hist: '—' },
      scene: {
        entities: {
          user: customer(),
          api: api([{ text: 'redeployed', tone: 'amber', icon: 'refresh' }], { state: 'new' }),
          gor: { kind: 'goroutine', x: -8, y: -1, label: '40k trial goroutines', sub: 'sleeping 13 days', go: 'time.Sleep', state: 'down', tags: [{ text: 'killed by deploy', tone: 'red', icon: 'alert' }] },
          pay: pay([{ text: 'never charged', tone: 'gray' }], { state: 'ghost' }),
          mail: mail([{ text: 'never reminded', tone: 'gray' }], { state: 'ghost' }),
        },
        links: {
          ua: { from: 'user', to: 'api' },
          ag: { from: 'api', to: 'gor', style: 'cut' },
          gp: { from: 'gor', to: 'pay', style: 'off', via: [[-8, 5]] },
          gm: { from: 'gor', to: 'mail', style: 'off', via: [[-8, 11]] },
        },
        flows: [{ route: ['ua'], rate: 1, back: true }],
      },
    },
    {
      short: 'State machine',
      chapter: 'technique',
      title: 'The hand-rolled fix: a table and a sweeper',
      body: [
        'Move the state to the database. Each subscription row gets a `state` (`trial`, `reminded`, `past_due`, `active`, `cancelled`) and a `next_run_at`. A sweeper runs every minute, locks rows that are due, performs the next step and writes the new state and the next due time.',
        'Now a deploy loses nothing: the rows are still there and the next sweep carries on. This is a saga state machine, and for a flow with two or three steps it is a perfectly good design that many teams run for years.',
      ],
      callout: { kind: 'tip', text: '`FOR UPDATE SKIP LOCKED` lets several sweeper replicas share the work without picking the same row. It is available in Postgres and MySQL 8.' },
      changes: ['+ state and next_run_at columns', '+ Sweeper locks due rows each minute', '− In-memory goroutines', '~ Deploys no longer lose trials'],
      metrics: { stuck: 0, dup: 0, waiting: 0, hist: '—' },
      scene: {
        entities: handRolled({
          subs: [{ text: '#812 trial · due day 13', tone: 'blue', icon: 'clock' }],
          sw: [{ text: 'SKIP LOCKED', tone: 'violet', icon: 'lock' }],
          mail: [{ text: 'reminder sent', tone: 'green', icon: 'check' }],
        }),
        links: handLinks(),
        flows: [
          { route: ['ua', 'as'], kind: 'write', rate: 0.6 },
          { route: ['ss'], rate: 0.8, back: true },
          { route: ['sm'], kind: 'req', rate: 0.5 },
          { route: ['sp'], kind: 'req', rate: 0.5 },
        ],
      },
      go: {
        code: `tx, err := db.BeginTx(ctx, nil)
if err != nil {
	return err
}
defer tx.Rollback()
var id int64
var state string
err = tx.QueryRowContext(ctx, \`SELECT id, state FROM subscriptions WHERE next_run_at <= now()
	ORDER BY next_run_at LIMIT 1 FOR UPDATE SKIP LOCKED\`).Scan(&id, &state)
if errors.Is(err, sql.ErrNoRows) {
	return nil // nothing is due
}
if err != nil {
	return err
}
next, wait, err := advance(ctx, id, state) // send email, charge card...
if err != nil {
	return err // rolled back: the next sweep tries again
}
if _, err := tx.ExecContext(ctx, \`UPDATE subscriptions SET state = $1,
	next_run_at = now() + $2::interval WHERE id = $3\`, next, wait, id); err != nil {
	return err
}
return tx.Commit()`,
        caption: 'One sweep of one row. Notice two flaws we meet next: the row lock is held during a network call, and a crash after `advance` but before `Commit` runs that step again.',
        lesson: 'b4-dist-sagas-idempotency',
      },
    },
    {
      short: 'Where it hurts',
      chapter: 'problem',
      title: 'The flow is smeared across columns and cron jobs',
      body: [
        'A year later the "simple" machine has eleven states, a `retry_count`, a `last_error`, a second sweeper for dunning and a third for stuck rows. The business flow is nowhere in the code as a flow: it is a `switch` on `state` plus the timing hidden in `next_run_at` arithmetic.',
        'Edge cases pile up. A customer cancels while the sweeper is mid-charge, and the card is charged after the cancel. A crash between charging and updating the row charges twice unless every step is idempotent. Support asks "why is #812 stuck?" and the answer takes an engineer an hour of SQL and log searching.',
      ],
      predict: {
        question: 'The sweeper charges #812, then the process crashes before `Commit`. The row is still `reminded` and due. What happens on the next sweep?',
        hint: 'The database never learned that the charge happened.',
      },
      callout: { kind: 'insight', text: 'Every long-running flow needs the same plumbing: durable state, timers, retries with backoff, idempotency, cancellation and a way to see where each run stands. Hand-rolling it once is fine; hand-rolling it for every flow is a platform you did not mean to build.' },
      changes: ['~ 11 states, 3 sweepers', '~ Cancel races the charge', '~ Crash before commit → charged twice'],
      metrics: { stuck: 37, dup: 4, waiting: 0, hist: '—' },
      scene: {
        entities: handRolled({
          api: [{ text: 'cancel #812', tone: 'amber', icon: 'ban' }],
          subs: [{ text: '11 states', tone: 'amber', icon: 'list' }, { text: '37 rows stuck', tone: 'red', icon: 'alert' }],
          sw: [{ text: 'crashed before commit', tone: 'red', icon: 'alert' }],
          swX: { state: 'hot' },
          pay: [{ text: 'charged twice', tone: 'red', icon: 'alert' }],
        }),
        links: handLinks({ sp: { fail: 0.3 } }),
        flows: [
          { route: ['ua', 'as'], kind: 'write', rate: 0.6 },
          { route: ['sp'], kind: 'retry', rate: 0.9 },
          { route: ['ss'], kind: 'req', rate: 0.6, back: true },
        ],
      },
    },
    {
      short: 'Durable code',
      chapter: 'solution',
      title: 'Write the flow as code; let an engine make it durable',
      body: [
        'A **workflow engine** turns ordinary-looking code into a durable process. You write the trial as one function: sleep 13 days, send the reminder, sleep a day, charge. The engine records every step\'s outcome in an append-only **event history** for that run, keeps the timers, and hands work to your Go workers through a **task queue**.',
        'Temporal is a well-known engine with a Go SDK; AWS Step Functions is another, where the flow is described as a state machine definition instead of code. This story uses Temporal\'s Go concepts because they map closely to plain Go. We start each run with a workflow ID taken from the business, `trial-812`, so a double-clicked signup cannot start two trials for the same subscription while one is running.',
      ],
      callout: { kind: 'tip', text: 'Two kinds of code: **workflow** code decides what happens next and must be deterministic; **activity** code does the real work (HTTP calls, emails, database writes) and may fail and be retried.' },
      changes: ['+ Workflow engine with event history', '+ Task queue and Go worker', '− Status columns and sweepers', '~ The flow reads top to bottom'],
      metrics: { stuck: 0, dup: 0, waiting: 0, hist: 6 },
      scene: engineScene(
        {
          engine: [{ text: 'trial-812 running', tone: 'green', icon: 'activity' }],
          engineX: { state: 'new' },
          hist: [{ text: 'started · timer · …', tone: 'blue', icon: 'list' }],
          worker: [{ text: 'TrialWorkflow', tone: 'violet', icon: 'go' }],
          mail: [{ text: 'reminder ✓', tone: 'green', icon: 'check' }],
        },
        [
          { route: ['ua', 'ae'], kind: 'req', rate: 0.6 },
          { route: ['eh'], kind: 'write', rate: 0.8 },
          { route: ['et', 'tw'], kind: 'msg', rate: 0.8 },
          { route: ['wm'], kind: 'req', rate: 0.5, back: true },
        ],
      ),
      go: {
        code: `func TrialWorkflow(ctx workflow.Context, sub Subscription) error {
	ctx = workflow.WithActivityOptions(ctx, workflow.ActivityOptions{
		StartToCloseTimeout: time.Minute,
		RetryPolicy: &temporal.RetryPolicy{
			InitialInterval:    time.Minute,
			BackoffCoefficient: 2,
			MaximumAttempts:    5,
		},
	})
	// A durable timer: no goroutine waits 13 days; the engine does.
	if err := workflow.Sleep(ctx, 13*24*time.Hour); err != nil {
		return err
	}
	if err := workflow.ExecuteActivity(ctx, SendReminder, sub).Get(ctx, nil); err != nil {
		return err
	}
	if err := workflow.Sleep(ctx, 24*time.Hour); err != nil {
		return err
	}
	var receipt Receipt
	return workflow.ExecuteActivity(ctx, ChargeCard, sub).Get(ctx, &receipt)
}`,
        caption: 'The whole trial as one Temporal Go workflow. `SendReminder` and `ChargeCard` are plain Go functions registered as activities; the options give each attempt a timeout and retry with backoff.',
        lesson: 'b4-dist-sagas-idempotency',
      },
    },
    {
      short: 'Replay',
      chapter: 'technique',
      title: 'How it survives a crash: replay the history',
      body: [
        'The worker running trial-812 is killed right after the reminder went out. Nothing is lost, because the worker never held the truth: the history did. It says *started*, *timer fired*, *SendReminder completed*.',
        'Another worker picks up the run and **replays** it: it calls `TrialWorkflow` again from the first line. When the code asks to sleep 13 days, the history says that timer already fired, so it returns at once. When it asks for `SendReminder`, the history already holds the result, so the engine hands back the recorded result instead of sending the email again. At the end of the history the code is exactly where the old worker was, and it carries on: sleep one day, then charge.',
      ],
      predict: {
        question: 'A new worker replays trial-812 from the first line of `TrialWorkflow`. The history shows the reminder activity completed. Does the customer get a second reminder email?',
        hint: 'During replay, does `ExecuteActivity` call the email provider, or read the history?',
      },
      callout: { kind: 'insight', text: 'Local variables, loop counters and branches are rebuilt by re-running the code against recorded results. That is why replay needs the code to make the same decisions every time.' },
      changes: ['− Worker A killed mid-run', '+ Worker B replays from line one', '~ Recorded results returned, not re-run'],
      metrics: { stuck: 0, dup: 0, waiting: 0, hist: 6 },
      scene: engineScene(
        {
          hist: [{ text: 'timer ✓ · reminder ✓', tone: 'blue', icon: 'list' }],
          worker: [{ text: 'replaying from history', tone: 'amber', icon: 'replay' }],
          workerX: { label: 'Go worker B', state: 'new' },
          mail: [{ text: 'not called again', tone: 'gray' }],
        },
        [
          { route: ['eh'], kind: 'write', rate: 0.6, back: true },
          { route: ['et', 'tw'], kind: 'msg', rate: 0.8 },
        ],
        { wm: { style: 'off' } },
      ),
    },
    {
      short: 'Determinism',
      chapter: 'problem',
      title: 'Replay only works if the code decides the same way twice',
      body: [
        'A teammate adds a free-week promotion: `if time.Now().Before(promoEnd)`. A trial that started inside the promo is replayed a week later, after the promo ended. On replay the `if` goes the other way, the code asks for a different step than the history recorded, and the engine stops the run with a **non-determinism error**. 120 trials freeze.',
        'Workflow code must be **deterministic**: same history in, same decisions out. Banned inside workflows: `time.Now`, `math/rand`, ranging over a map (Go randomises its order), direct network or database calls, the `go` statement, `time.Sleep` and native channels or `select`. Each has an engine-aware replacement, so the engine records or orders it: `workflow.Now`, `workflow.SideEffect`, `workflow.Go`, `workflow.Sleep`, and the SDK\'s own channels and selector.',
      ],
      callout: { kind: 'warn', text: 'Sort map keys before ranging in workflow code, and pass anything that comes from the outside world in through an activity or a signal. Activity code has none of these limits.' },
      changes: ['+ time.Now() inside the workflow', '~ Replay takes a different branch', '~ Non-determinism error · 120 stuck'],
      metrics: { stuck: 120, dup: 0, waiting: 0, hist: 7 },
      scene: engineScene(
        {
          engine: [{ text: 'non-determinism error', tone: 'red', icon: 'alert' }],
          engineX: { state: 'hot' },
          hist: [{ text: 'recorded: timer', tone: 'blue', icon: 'list' }],
          worker: [{ text: 'code asks: email', tone: 'red', icon: 'bug' }],
          workerX: { state: 'hot' },
          tq: { count: 7 },
        },
        [
          { route: ['tw'], kind: 'msg', rate: 0.7 },
          { route: ['et'], kind: 'fail', rate: 0.7 },
        ],
      ),
      go: {
        code: `// Breaks replay: each line can differ between the first run and a replay.
func badTrial(ctx workflow.Context, sub Subscription) error {
	ends := time.Now().Add(14 * 24 * time.Hour) // wall clock: new value on replay
	variant := rand.Intn(2)                     // new random value on replay
	go notifySales(sub)                         // a goroutine the engine cannot see
	time.Sleep(time.Hour)                       // holds a worker, forgotten on a crash
	return use(ends, variant)
}

// Replay-safe: the engine records or schedules each of these.
func goodTrial(ctx workflow.Context, sub Subscription) error {
	ends := workflow.Now(ctx).Add(14 * 24 * time.Hour)
	var variant int
	enc := workflow.SideEffect(ctx, func(ctx workflow.Context) interface{} { return rand.Intn(2) })
	if err := enc.Get(&variant); err != nil {
		return err
	}
	workflow.Go(ctx, func(ctx workflow.Context) { notifySalesDurably(ctx, sub) })
	if err := workflow.Sleep(ctx, time.Hour); err != nil {
		return err
	}
	return use(ends, variant)
}`,
        caption: '`workflow.Now` returns the time recorded in the history, and `workflow.SideEffect` records its result once so replay reads it back. Temporal\'s Go SDK also ships a static checker for workflow code (`workflowcheck`) that flags many of these.',
        lesson: 'b4-dist-sagas-idempotency',
      },
    },
    {
      short: 'Activities',
      chapter: 'technique',
      title: 'Activities do the side effects, at least once',
      body: [
        'The charge is an **activity**: a normal Go function that may call HTTP APIs and databases. The engine puts an activity task on the queue, a worker runs it, and the result is written to history. A **retry policy** (initial interval, backoff coefficient, maximum attempts) and timeouts such as `StartToCloseTimeout` say what happens when an attempt fails or hangs. Long activities send heartbeats so the engine notices a dead worker quickly instead of waiting out the whole timeout.',
        'Retries mean an activity is **at least once**. A worker can charge the card and die before reporting success; the engine times the attempt out and runs it again. So `ChargeCard` sends an idempotency key built from the workflow ID and the step, such as `trial-812-charge-1`, and the provider returns the first charge instead of making a second.',
      ],
      callout: { kind: 'tip', text: 'Mark errors that retrying cannot fix (card declined, account closed) as non-retryable so the workflow can react, for example by starting dunning, instead of burning five attempts.' },
      changes: ['+ Retry policy with backoff', '+ Idempotency key per charge step', '~ Timeout after a lost reply → retried safely'],
      metrics: { stuck: 0, dup: 0, waiting: 0, hist: 9 },
      scene: engineScene(
        {
          hist: [{ text: 'charge attempt 2', tone: 'amber', icon: 'refresh' }],
          worker: [{ text: 'ChargeCard', tone: 'violet', icon: 'go' }],
          pay: [{ text: 'key seen → same charge', tone: 'green', icon: 'key' }],
        },
        [
          { route: ['et', 'tw'], kind: 'msg', rate: 0.8 },
          { route: ['wp'], kind: 'retry', rate: 0.8, back: true },
          { route: ['eh'], kind: 'write', rate: 0.5 },
        ],
        { wp: { fail: 0.25 } },
      ),
    },
    {
      short: 'Timers & signals',
      chapter: 'technique',
      title: 'Timers that cost nothing, and events from outside',
      body: [
        '`workflow.Sleep(ctx, 13*24*time.Hour)` is a **durable timer**: the engine stores "wake trial-812 on day 13" and the worker forgets the run entirely until then. Forty thousand sleeping trials are forty thousand rows in the engine, not forty thousand goroutines.',
        'A cancel is a **signal**: the Billing API sends `"cancel"` to workflow ID `trial-812`, and the engine appends it to that run\'s history. Inside, the workflow waits on whichever comes first, the timer or `workflow.GetSignalChannel(ctx, "cancel")`, using the SDK\'s selector. Because the signal and the timer are both events in one ordered history, the cancel-versus-charge race from the hand-rolled version becomes an ordinary `if`. A **query** lets support ask a running workflow "which day are you on?" without changing it.',
      ],
      predict: {
        question: 'Forty thousand trials are sleeping for 13 days. You redeploy the workers twenty times in that window. How many goroutines are waiting on those timers?',
        hint: 'Who stores the timer?',
      },
      changes: ['+ Durable timer stored by the engine', '+ "cancel" signal to trial-812', '+ Query: current day and state'],
      metrics: { stuck: 0, dup: 0, waiting: 0, hist: 11 },
      scene: engineScene(
        {
          api: [{ text: 'signal: cancel', tone: 'amber', icon: 'ban' }],
          engine: [{ text: '40k timers stored', tone: 'blue', icon: 'timer' }],
          hist: [{ text: '+ signal cancel', tone: 'blue', icon: 'list' }],
          worker: [{ text: 'idle until woken', tone: 'gray', icon: 'hourglass' }],
          tq: { count: 0 },
          payX: { state: 'off' },
        },
        [
          { route: ['ua', 'ae'], kind: 'msg', rate: 0.7 },
          { route: ['eh'], kind: 'write', rate: 0.7 },
        ],
        { wp: { style: 'off' } },
      ),
    },
    {
      short: 'Versioning',
      chapter: 'case',
      title: 'Case: adding a step while 40,000 runs are mid-flight',
      body: [
        'Product wants a "halfway there" email on day 7. We add one `ExecuteActivity` call and deploy. Every trial already past day 7 replays the new code, which now asks for an email where its history recorded a timer. Non-determinism errors, at scale. Workflow code is a contract with every run already in the history, and those runs can be weeks old.',
        'The fix is to branch on a version marker: `v := workflow.GetVersion(ctx, "halfway-email", workflow.DefaultVersion, 1)`. New runs record version 1 and send the email; old runs replay as `DefaultVersion` and skip it. Once every old run has finished, delete the old branch. For a large redesign, register a new workflow type for new runs and let the old type drain.',
      ],
      predict: {
        question: 'You add a day-7 email to the workflow code and deploy. What happens to a trial that started ten days ago when its worker next replays it?',
        hint: 'Compare what the new code asks for with what its history recorded.',
      },
      callout: { kind: 'tip', text: 'Keep histories from production runs and replay them against new code in CI before you deploy. A replay test catches the non-determinism error on your laptop instead of in 40,000 live runs.' },
      changes: ['+ Day-7 email behind GetVersion', '~ Old runs replay the default branch', '+ Replay tests in CI'],
      metrics: { stuck: 0, dup: 0, waiting: 0, hist: 11 },
      scene: engineScene(
        {
          engine: [{ text: 'old runs: v default', tone: 'gray', icon: 'replay' }, { text: 'new runs: v1', tone: 'green', icon: 'flag' }],
          worker: [{ text: 'GetVersion branch', tone: 'violet', icon: 'split' }],
          workerX: { state: 'new' },
          mail: [{ text: 'halfway email (v1)', tone: 'green', icon: 'mail' }],
        },
        [
          { route: ['et', 'tw'], kind: 'msg', rate: 0.9 },
          { route: ['wm'], kind: 'req', rate: 0.5, back: true },
          { route: ['eh'], kind: 'write', rate: 0.5 },
        ],
      ),
    },
    {
      short: 'Continue-as-new',
      chapter: 'case',
      title: 'Case: a workflow that never ends',
      body: [
        'Paid members get a monthly loop: charge, sleep a month, repeat, forever. Every iteration adds events, and replay re-reads the whole history, so a run that lives for years gets slow to recover and eventually hits the engine\'s limits on history length and size.',
        'The answer is **continue-as-new**: at the end of each month the workflow returns `workflow.NewContinueAsNewError(ctx, MembershipWorkflow, state)`. The engine closes this run and starts a fresh one under the same workflow ID with the carried-over state as input and an empty history. Keep payloads small too: store invoices and documents elsewhere and pass their IDs, not the bytes.',
      ],
      callout: { kind: 'insight', text: 'Think of a run as a chapter, not a whole book. Anything unbounded (loops, a growing list of signals) needs a point where it hands its state to a fresh run.' },
      changes: ['+ Monthly loop for members', '~ History grows every month', '+ Continue-as-new each month'],
      metrics: { stuck: 0, dup: 0, waiting: 0, hist: 14 },
      scene: engineScene(
        {
          engine: [{ text: 'run 37 → run 38', tone: 'blue', icon: 'refresh' }],
          hist: [{ text: 'fresh history', tone: 'green', icon: 'check' }],
          worker: [{ text: 'MembershipWorkflow', tone: 'violet', icon: 'go' }],
          pay: [{ text: 'monthly charge', tone: 'green', icon: 'check' }],
        },
        [
          { route: ['eh'], kind: 'write', rate: 1 },
          { route: ['et', 'tw'], kind: 'msg', rate: 0.6 },
          { route: ['wp'], kind: 'req', rate: 0.4, back: true },
        ],
      ),
    },
    {
      short: 'Run the engine',
      chapter: 'tradeoff',
      title: 'The engine is now critical infrastructure',
      body: [
        'Every billing flow now depends on the engine and its database. You either run that cluster (capacity, upgrades, backups, on-call) or pay for a managed service. Each step costs several writes in the engine, so a high-volume, millisecond-scale flow may be cheaper as plain queue consumers.',
        'Watch the right signals: workflow task failures (non-determinism usually shows here first), activity attempt counts, how long tasks wait in the task queue before a worker takes them (a growing wait means too few workers), and runs open far longer than expected, found through the engine\'s search over executions. Histories store inputs and results, so customer data lives there: encrypt payloads and set retention for closed runs.',
      ],
      callout: { kind: 'tip', text: 'Honest rule: a status column and a sweeper is enough for a few short flows with simple timing. Reach for an engine when you have many long flows, timers measured in days, human or external signals, and a team that keeps rebuilding the same plumbing.' },
      changes: ['+ Alerts: task failures, queue wait', '+ Search for long-open runs', '+ Payload encryption, retention', '~ Engine on the critical path'],
      metrics: { stuck: 3, dup: 0, waiting: 0, hist: 14 },
      scene: {
        entities: {
          ...engineWorld({
            engine: [{ text: 'critical path', tone: 'amber', icon: 'alert' }, { text: 'payloads encrypted', tone: 'green', icon: 'lock' }],
            tq: { count: 5, tags: [{ text: 'queue wait ↑', tone: 'amber', icon: 'clock' }] },
          }),
          mon: { kind: 'monitor', x: 12, y: -4, label: 'Dashboards', sub: 'search: open > 30 days', state: 'new', tags: [{ text: '3 runs stuck', tone: 'red', icon: 'alert' }] },
        },
        links: { ...engineLinks(), em: { from: 'engine', to: 'mon', style: 'dashed', via: [[12, -1]] } },
        flows: [
          { route: ['et', 'tw'], kind: 'msg', rate: 1.2 },
          { route: ['em'], kind: 'req', rate: 0.5 },
          { route: ['eh'], kind: 'write', rate: 0.8 },
          { route: ['wp'], kind: 'req', rate: 0.5, back: true },
        ],
      },
    },
    {
      short: 'Recap',
      chapter: 'recap',
      title: 'Recap',
      body: [
        'A process that lasts weeks cannot live in a goroutine. A status column plus a sweeper is the hand-rolled fix and is fine for small flows, but the plumbing grows with every step. A workflow engine records an event history and replays your workflow code against it, so the code must be deterministic. Activities do the side effects at least once, so they need idempotency keys and retry policies. Timers are durable, signals and queries reach running workflows, version markers let code change under live runs, and continue-as-new keeps histories short. The engine itself becomes infrastructure you must monitor and pay for.',
        'Durable workflows are the industrial version of an orchestrated saga. For compensations, pivots and the outbox, read **Sagas & Distributed Transactions**.',
      ],
      metrics: { stuck: 0, dup: 0, waiting: 0, hist: 14 },
      scene: engineScene(
        {
          engine: [{ text: 'history + timers', tone: 'blue', icon: 'list' }],
          hist: [{ text: 'source of truth', tone: 'green', icon: 'check' }],
          worker: [{ text: 'deterministic code', tone: 'violet', icon: 'go' }],
          pay: [{ text: 'idempotent activity', tone: 'green', icon: 'key' }],
        },
        [
          { route: ['ua', 'ae'], kind: 'req', rate: 0.6 },
          { route: ['eh'], kind: 'write', rate: 0.7 },
          { route: ['et', 'tw'], kind: 'msg', rate: 0.8 },
          { route: ['wp'], kind: 'req', rate: 0.4, back: true },
        ],
      ),
    },
  ],
  lessons: ['b4-dist-sagas-idempotency', 'b2-api-pagination-idempotency', 'b7-rel-resilience-patterns', 'b4-dtx-outbox-cdc', 'l4-select-timeouts'],
  goTakeaway:
    'With a workflow engine, Go code splits in two. Workflow functions take a `workflow.Context` and must behave like a pure function of their history: no `time.Now`, `math/rand`, `go`, `time.Sleep`, native channels or network calls, only their `workflow` package counterparts, and map keys sorted before ranging. Activities are ordinary functions taking a `context.Context` that honour cancellation, send idempotency keys and return errors marked retryable or not. Without an engine, the same discipline still applies: a `*sql.Tx` per step, `FOR UPDATE SKIP LOCKED` sweepers, state written before moving on, and every external call keyed so a repeat is harmless.',
  thinking: {
    model: 'A durable workflow is a recorded conversation between your code and the world. The history is the truth; the running process is a disposable reader that can be killed and replaced at any line, re-reading the conversation to find its place. Anything not in the history did not happen, and anything that touches the world may happen twice.',
    questions: [
      'How long does one run last, and how many deploys and crashes will it see?',
      'Where does the state of each run live, and could a fresh process find its place from that alone?',
      'Which steps touch the outside world, and what happens if each one runs twice?',
      'Which outside events (cancels, approvals, webhooks) must reach a run that is already waiting?',
      'When the code changes, what happens to runs that started under the old code?',
      'Is the flow big and long enough to justify running an engine, or is a table and a sweeper enough?',
    ],
    approach: [
      'Write the flow as plain steps with the waits between them, and mark which steps have side effects.',
      'Put every side effect in an activity with a timeout, a retry policy and an idempotency key from the workflow ID and step.',
      'Keep workflow code deterministic: engine time, recorded randomness, sorted iteration, engine timers and channels.',
      'Model cancels and approvals as signals, and expose progress through queries or search attributes.',
      'Plan for change: version markers for edits, replay tests in CI, continue-as-new for loops.',
      'Monitor task failures, queue wait and long-open runs, and decide who runs the engine.',
    ],
    rulesOfThumb: [
      'If a step talks to the network, it is an activity; workflow code only decides.',
      'Assume every activity runs at least twice in its lifetime and make that harmless.',
      'Any change to workflow code that alters the sequence of steps needs a version marker while old runs exist.',
      'Two or three steps with short waits: a status column and a sweeper is simpler than a new platform.',
    ],
    misconceptions: [
      { myth: 'A workflow engine gives exactly-once side effects.', reality: 'Workflow decisions are replayed exactly, but activities are retried, so the charge can run twice unless it is idempotent.' },
      { myth: 'Replay means the engine snapshots memory and restores it.', reality: 'It re-runs your code from the start and feeds it recorded results, which is why the code must be deterministic.' },
      { myth: 'Workflow code is normal Go, so any library is fine inside it.', reality: 'Anything that reads the clock, randomness, the network or the scheduler breaks replay; those calls belong in activities or engine APIs.' },
    ],
    models: ['where-is-the-state', 'assume-it-happens-twice', 'run-it-in-your-head'],
  },
  modelNote: 'A conceptual model: counts are illustrative, timers of days are compressed into seconds, and the scene shows one engine and one worker where production runs several of each. API names follow Temporal\'s Go SDK; other engines use different names for similar ideas.',
}
