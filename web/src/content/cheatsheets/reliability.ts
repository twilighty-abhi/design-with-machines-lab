import type { Cheatsheet } from '../../types/cheatsheet.ts'

export const cheatsheet: Cheatsheet = {
  part: 'reliability',
  title: 'Reliability',
  blurb: 'Parts will fail, get slow and get flooded. Keep a spare, cap what each client can take, give up on time, retry with care, and measure what users feel.',
  sections: [
    {
      title: 'Redundancy & Failover',
      story: 'redundancy-failover',
      cards: [
        {
          title: 'Chains multiply, spares add',
          blocks: [
            { kind: 'list', items: ['**In series** (all needed): multiply. 99.95% × 99.9% × 99.9% ≈ 99.75%, about 22 hours down a year.', '**In parallel** (any one is enough): 1 − (1 − a)². Two independent 99% copies give 99.99%.', 'The weakest single part sets the ceiling. Find each one with no spare.'] },
            { kind: 'tip', text: 'Walk the diagram box by box and ask: **if this one dies right now, what happens?** Every "everything stops" is a single point of failure.' },
          ],
          see: [{ story: 'redundancy-failover', step: 0 }, { story: 'redundancy-failover', step: 1 }],
          lessons: ['b7-res-redundancy-failover', 'b2-found-quality-attributes'],
        },
        {
          title: 'Active-active or active-passive',
          blocks: [
            {
              kind: 'table',
              head: ['', 'Active-active', 'Active-passive'],
              rows: [
                ['Fits', 'Stateless servers, read replicas', 'Databases and anything with one writer'],
                ['On failure', 'Traffic just stops going to the dead copy', 'Detect, fence the old primary, promote the standby'],
                ['Downtime', 'Near zero', 'Seconds to minutes'],
                ['Cost', 'Each copy needs room for the others: two at ≤ 50%', 'A standby that mostly waits'],
                ['Risk', 'Silent overload when one copy dies', 'Split brain if the old primary is not fenced'],
              ],
            },
          ],
          see: [{ story: 'redundancy-failover', step: 2 }, { story: 'redundancy-failover', step: 3 }, { story: 'redundancy-failover', step: 4 }],
          lessons: ['b7-res-redundancy-failover', 'b4-coord-failure-detection'],
        },
        {
          title: 'Fail on several misses',
          blocks: [
            {
              kind: 'code',
              code: `misses := 0
for range ticker.C {
	// pingWithin wraps ping in context.WithTimeout.
	if err := pingWithin(ctx, 500*time.Millisecond); err == nil {
		misses = 0
		continue
	}
	misses++
	if misses >= 3 {
		fence() // the old primary must not write again
		promote()
		return
	}
}`,
              caption: 'A short timeout per ping and a threshold of consecutive misses, so one slow ping does not trigger a failover.',
            },
          ],
          see: [{ story: 'redundancy-failover', step: 3 }],
          lessons: ['b4-coord-failure-detection', 'b4-coord-distributed-locks'],
        },
        {
          title: 'Copies must fail apart',
          blocks: [
            { kind: 'table', head: ['Shared fate', 'Spread it'], rows: [['One rack or hall', 'Availability zones: separate power, cooling, network'], ['One region', 'Two regions behind global DNS or anycast (costly: data replication, latency)'], ['One release', 'Canary and staged rollouts: a bad build reaches a few servers first'], ['One config push', 'Roll config like code, zone by zone'], ['One dependency (DNS, auth, cloud API)', 'Caches, static fallbacks, longer TTLs']] },
            { kind: 'warn', text: 'Redundancy does not protect against a bug that is in every copy. Most outages start with a change: deploy slowly and keep rollback one click away.' },
          ],
          see: [{ story: 'redundancy-failover', step: 5 }, { story: 'redundancy-failover', step: 6 }, { story: 'redundancy-failover', step: 8 }],
          lessons: ['b7-res-redundancy-failover', 'b6-delivery-strategies'],
        },
        {
          title: 'Prove the failover',
          blocks: [
            { kind: 'steps', items: ['Write down the expected failover time and data loss (RTO, RPO).', 'Kill a zone or primary in staging, then in production during working hours.', 'Measure: detection time, promotion time, errors seen by users.', 'Fix what surprised you; repeat each quarter.'] },
            { kind: 'tip', text: 'A failover nobody has tested is a hope, not a plan. Game days turn it into a fact.' },
          ],
          see: [{ story: 'redundancy-failover', step: 7 }, { story: 'redundancy-failover', step: 9 }],
          lessons: ['b7-chaos-game-days', 'b7-ops-disaster-recovery'],
        },
      ],
    },
    {
      title: 'Rate Limiting',
      story: 'rate-limiting',
      cards: [
        {
          title: 'How it counts',
          blocks: [
            {
              kind: 'table',
              head: ['Algorithm', 'How', 'Good', 'Weak spot'],
              rows: [
                ['Token bucket', 'Refill at rate r up to capacity b; each request takes a token', 'Allows bursts, caps the average', 'Two numbers to tune'],
                ['Leaky bucket', 'Queue drains at a fixed rate', 'Smooth output', 'Adds waiting; bursts queue up'],
                ['Fixed window', 'One counter per key per minute', 'Cheapest', 'Up to 2× the limit across a window edge'],
                ['Sliding log', 'Store every timestamp', 'Exact', 'Memory grows with traffic'],
                ['Sliding window counter', 'Weight this and last window', 'Close to exact, two counters', 'Approximate at edges'],
              ],
            },
          ],
          see: [{ story: 'rate-limiting', step: 2 }, { story: 'rate-limiting', step: 3 }],
          lessons: ['b5-scale-rate-limiting', 'b8-design-rate-limiter'],
        },
        {
          title: 'A token bucket',
          blocks: [
            {
              kind: 'code',
              code: `func (b *Bucket) Allow(now time.Time) bool {
	b.mu.Lock()
	defer b.mu.Unlock()
	elapsed := now.Sub(b.last).Seconds()
	b.tokens = min(b.burst, b.tokens+elapsed*b.rate)
	b.last = now
	if b.tokens < 1 {
		return false
	}
	b.tokens--
	return true
}`,
              caption: 'Pass `now` in so tests can use a fake clock. In production `golang.org/x/time/rate` is a tested token bucket.',
            },
          ],
          see: [{ story: 'rate-limiting', step: 2 }, { story: 'rate-limiting', step: 6 }],
          lessons: ['l5-rate-limiting', 'b5-scale-rate-limiting'],
        },
        {
          title: 'Where and by what key',
          blocks: [
            { kind: 'list', items: ['Enforce at the door (gateway or middleware), before expensive work.', 'Key by who pays: API key or user id; client IP only as a fallback (NAT puts many people behind one IP).', 'Many gateways: keep counters in a shared store (Redis) with one atomic increment-and-expire per request, or split the budget per instance and accept some drift.', 'Layer limits: per user, per tenant, per endpoint, and a global cap.', 'If the shared store is down, decide in advance: fail open (stay up) or fail closed (stay safe).'] },
          ],
          see: [{ story: 'rate-limiting', step: 1 }, { story: 'rate-limiting', step: 4 }, { story: 'rate-limiting', step: 5 }, { story: 'rate-limiting', step: 7 }],
          lessons: ['b8-design-rate-limiter', 'b3-access-redis-caching'],
        },
        {
          title: 'Limit or shed?',
          blocks: [
            { kind: 'table', head: ['', 'Rate limit', 'Load shedding'], rows: [['Protects', 'Fairness between clients', 'The server itself'], ['Trigger', 'One key over its budget', 'Total work over capacity'], ['Answer', '`429` + `Retry-After`', '`503` early and cheap, or drop low-priority work first'], ['Go shape', 'Per-key bucket', 'A semaphore: buffered channel with `select` / `default`']] },
            { kind: 'tip', text: 'A useful `429` says when to come back. Good clients wait; well-behaved SDKs add jitter so they do not return all at once.' },
          ],
          see: [{ story: 'rate-limiting', step: 6 }, { story: 'rate-limiting', step: 8 }],
          lessons: ['b5-traffic-load-shedding', 'l7-reliability-overload'],
        },
      ],
    },
    {
      title: 'Timeouts & Retries',
      story: 'timeouts-retries',
      cards: [
        {
          title: 'Timeouts',
          blocks: [
            { kind: 'list', items: ['Every remote call gets one. The default in many clients is "forever"; Go\'s `http.Client{}` has no timeout.', 'Set it a little above the dependency\'s normal p99 (p99 400 ms → about 600 ms), not at a round number like 30 s.', 'Have a plan B: a cached value, a default, a degraded page, or a clear error.', 'Pass one deadline down with `context`; do not start a call that cannot finish in the time left.'] },
            {
              kind: 'code',
              code: `ctx, cancel := context.WithTimeout(r.Context(), 600*time.Millisecond)
defer cancel()
q, err := shipping.Quote(ctx, cart)
if err != nil {
	q = flatRateQuote(cart) // plan B
}`,
              caption: 'The derived context also ends when the shopper\'s own request is cancelled.',
            },
          ],
          see: [{ story: 'timeouts-retries', step: 0 }, { story: 'timeouts-retries', step: 1 }, { story: 'timeouts-retries', step: 8 }],
          lessons: ['l4-timeouts', 'l3-http-client-production'],
        },
        {
          title: 'Retries that help',
          blocks: [
            { kind: 'steps', items: ['Retry only transient failures: connection reset, `503`, `429`, timeouts on idempotent calls. Never `400`.', 'Wait with capped exponential backoff: ~100 ms, 200, 400 … capped at a few seconds.', 'Add **full jitter**: sleep a random time up to the backoff, so clients spread out.', 'Cap attempts (2–3) and cap retries as a share of traffic (a retry budget, ~10%).', 'Retry at one layer only. Three layers retrying three times is 27 calls.'] },
            { kind: 'warn', text: 'Retries without backoff turn a struggling service into a dead one. They multiply load exactly when capacity is lowest.' },
          ],
          see: [{ story: 'timeouts-retries', step: 2 }, { story: 'timeouts-retries', step: 3 }, { story: 'timeouts-retries', step: 4 }, { story: 'timeouts-retries', step: 5 }],
          lessons: ['b7-rel-resilience-patterns', 'l7-communication-resilience'],
        },
        {
          title: 'Circuit breaker',
          blocks: [
            { kind: 'table', head: ['State', 'Behaviour', 'Moves when'], rows: [['Closed', 'Calls pass; failures are counted', 'Failure rate over a threshold in a window → Open'], ['Open', 'Fail fast, no calls, use plan B', 'A cool-down passes → Half-open'], ['Half-open', 'Let a few trial calls through', 'They succeed → Closed; they fail → Open']] },
            { kind: 'tip', text: 'A breaker saves the caller\'s threads and gives the dependency room to recover. Alert when one opens.' },
          ],
          see: [{ story: 'timeouts-retries', step: 6 }],
          lessons: ['b7-rel-resilience-patterns', 'l7-distributed-failure'],
        },
        {
          title: 'Retries need idempotency',
          blocks: [
            { kind: 'list', items: ['A lost response means **unknown**, not failed. The work may have happened.', 'The client sends an `Idempotency-Key` per action and reuses it on every retry.', 'The server stores the key with the result under a unique constraint; a repeat returns the stored result.', 'Keep keys long enough to cover the retry window (hours to a day).'] },
            {
              kind: 'code',
              code: `err := db.QueryRowContext(ctx, \`
	INSERT INTO shipments (idem_key, order_id) VALUES ($1, $2)
	ON CONFLICT (idem_key) DO NOTHING
	RETURNING id\`, key, orderID).Scan(&id)
if errors.Is(err, sql.ErrNoRows) {
	return s.byKey(ctx, key) // duplicate: return the first result
}`,
              caption: 'PostgreSQL: the unique constraint picks one winner even when two retries race.',
            },
          ],
          see: [{ story: 'timeouts-retries', step: 7 }],
          lessons: ['b2-api-pagination-idempotency', 'b4-dist-sagas-idempotency'],
        },
        {
          title: 'Bulkheads',
          blocks: [
            { kind: 'list', items: ['Cap what each dependency may use: in-flight calls, connection pool, goroutines.', 'When shipping is slow, only shipping\'s 50 slots fill; checkout keeps serving everything else.', 'Separate pools for critical and best-effort work (checkout vs recommendations).'] },
          ],
          see: [{ story: 'timeouts-retries', step: 9 }],
          lessons: ['b7-res-bulkheads-degradation', 'l4-errgroup-semaphore'],
        },
      ],
    },
    {
      title: 'Observability',
      story: 'observability',
      cards: [
        {
          title: 'Three signals',
          blocks: [
            { kind: 'table', head: ['Signal', 'Answers', 'Cost to watch'], rows: [['Metrics', 'Is something wrong? How much? Since when?', 'Cheap: a few numbers per route; keep label cardinality low'], ['Traces', 'Where in the request did the time go?', 'Medium: sample most requests, keep errors and slow ones'], ['Logs', 'Why did this request fail?', 'Expensive at volume: structured, levelled, with trace id']] },
            { kind: 'tip', text: 'Move from coarse to fine: metric says **something**, trace says **where**, log says **why**.' },
          ],
          see: [{ story: 'observability', step: 2 }, { story: 'observability', step: 3 }, { story: 'observability', step: 4 }],
          lessons: ['b7-rel-observability-slos', 'l7-tracing-concepts'],
        },
        {
          title: 'What to measure',
          blocks: [
            { kind: 'list', items: ['**RED** per service and route: Rate, Errors, Duration (as a histogram).', '**USE** per resource: Utilisation, Saturation (queue, wait), Errors. CPU, memory, pool, disk, network.', 'Percentiles from histograms: p50, p95, p99. Never average latencies; never average percentiles across servers.', 'Go runtime: goroutines, heap, GC pauses, `database/sql` pool wait (`db.Stats()`).'] },
            { kind: 'warn', text: 'A label like `user_id` on a metric creates a time series per user and can take down your metrics system. Put ids in traces and logs.' },
          ],
          see: [{ story: 'observability', step: 1 }, { story: 'observability', step: 2 }],
          lessons: ['l7-metrics-types', 'b5-perf-bottlenecks'],
        },
        {
          title: 'Logs that join up',
          blocks: [
            {
              kind: 'code',
              code: `log := h.log.With(
	"trace_id", trace.SpanContextFromContext(ctx).TraceID().String(),
	"order_id", order.ID,
)
log.InfoContext(ctx, "dispatch requested", "restaurant", order.RestaurantID)
if err != nil {
	log.ErrorContext(ctx, "dispatch failed", "err", err)
}`,
              caption: '`slog` with a JSON handler. The trace id (from OpenTelemetry) on every line lets you jump from a slow span to its logs.',
            },
          ],
          see: [{ story: 'observability', step: 4 }],
          lessons: ['l3-slog-basics', 'l7-logging-production'],
        },
        {
          title: 'Alert on what users feel',
          blocks: [
            { kind: 'steps', items: ['Pick an **SLI** users feel: share of orders placed under 1 s without error.', 'Set an **SLO**: 99.9% over 30 days. The 0.1% left is the **error budget**.', 'Page on **burn rate**: budget burning 14× faster than allowed over an hour pages now; 2× over days opens a ticket.', 'Every page links a dashboard and a runbook. No page without an action.'] },
            { kind: 'tip', text: 'CPU at 80% is a cause, not a symptom. Graph it, do not page on it.' },
          ],
          see: [{ story: 'observability', step: 6 }, { story: 'observability', step: 7 }],
          lessons: ['b7-obs-alerting', 'b7-ops-error-budgets', 'l7-reliability-slos'],
        },
        {
          title: 'In an incident',
          blocks: [
            { kind: 'steps', items: ['Declare it, name an incident lead, open one channel.', '**Mitigate first**: roll back the last change, fail over, shed load, turn off a flag.', 'Ask "what changed?": deploys, config, traffic, dependencies. Put deploy markers on graphs.', 'Confirm recovery on the SLI, not on a hunch.', 'Blameless post-mortem: timeline, impact, causes, owned action items with dates.'] },
          ],
          see: [{ story: 'observability', step: 7 }, { story: 'observability', step: 8 }],
          lessons: ['b7-ops-incident-response', 'l7-postmortems'],
        },
      ],
    },
    {
      title: 'Numbers to remember',
      cards: [
        {
          title: 'Availability',
          blocks: [
            {
              kind: 'numbers',
              items: [
                { value: '99%', label: '~3.65 days down a year, ~7.2 hours a month' },
                { value: '99.9%', label: '~8.8 hours a year, ~43 minutes a month' },
                { value: '99.99%', label: '~53 minutes a year, ~4.3 minutes a month' },
                { value: '99.999%', label: '~5 minutes a year: needs automation, no human in the loop' },
                { value: '× per part', label: 'Series: multiply availabilities; three 99.9% parts ≈ 99.7%' },
                { value: '1 − (1 − a)²', label: 'Two independent copies in parallel' },
              ],
            },
          ],
          see: [{ story: 'redundancy-failover', step: 1 }],
          lessons: ['b7-res-redundancy-failover', 'l7-reliability-slos'],
        },
        {
          title: 'Timeouts, retries, alerts',
          blocks: [
            {
              kind: 'numbers',
              items: [
                { value: '~1.5× p99', label: 'A sensible starting timeout for a dependency (rule of thumb)' },
                { value: '2–3', label: 'Retry attempts at most, at one layer' },
                { value: '100 ms → 2 s', label: 'Typical backoff start and cap, with full jitter (illustrative)' },
                { value: '~10%', label: 'Retry budget: retries as a share of all calls' },
                { value: '3 misses', label: 'Consecutive failed heartbeats before failover (illustrative)' },
                { value: '14×', label: 'A common fast-burn paging threshold over 1 hour for a 30-day SLO' },
                { value: '≤ 50%', label: 'Steady utilisation per copy when two active copies must cover each other' },
              ],
            },
          ],
          see: [{ story: 'timeouts-retries', step: 4 }, { story: 'timeouts-retries', step: 5 }, { story: 'observability', step: 6 }],
          lessons: ['b7-rel-resilience-patterns', 'b7-obs-alerting'],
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
                { see: 'One dependency is slow and every endpoint times out', likely: 'No timeout or bulkhead; goroutines and pool slots pile up', act: 'Timeouts near p99, per-dependency concurrency caps, a fallback' },
                { see: 'A small blip becomes a long outage', likely: 'Retry storm: immediate retries at several layers', act: 'Backoff with jitter, one retry layer, a retry budget, a breaker' },
                { see: 'Customers charged twice after timeouts', likely: 'Non-idempotent call retried', act: 'Idempotency keys stored under a unique constraint' },
                { see: 'One client\'s bug slows everyone', likely: 'No per-client limit', act: 'Token bucket per API key at the gateway; `429` + `Retry-After`' },
                { see: 'Limit is 100/s but clients get ~300/s', likely: 'Per-instance counters behind three gateways', act: 'Shared counter store, or divide the budget per instance' },
                { see: 'Everyone within limits, server still melting', likely: 'Total demand over capacity', act: 'Load shedding: reject early with `503`, drop low-priority work first' },
                { see: 'Failover took 20 minutes and lost writes', likely: 'Untested, manual failover; async replication', act: 'Automate, fence, measure RTO/RPO in game days' },
                { see: 'Both zones down after a release', likely: 'Same bad build everywhere at once', act: 'Canary and zone-by-zone rollout; fast rollback' },
                { see: 'Average latency fine, users complain', likely: 'Tail latency hidden by the mean', act: 'Graph p95/p99 from histograms; trace the slow ones' },
                { see: 'Pages every night, nobody acts', likely: 'Alerts on causes (CPU, disk) not symptoms', act: 'Page on SLO burn rate; demote the rest to dashboards' },
                { see: 'Metrics bill or memory explodes', likely: 'High-cardinality labels (user id, URL with ids)', act: 'Bound label values; ids go in traces and logs' },
                { see: 'Error spike right after a deploy', likely: 'The change', act: 'Roll back first, investigate after' },
              ],
            },
          ],
          see: [{ story: 'timeouts-retries', step: 3 }, { story: 'rate-limiting', step: 4 }, { story: 'observability', step: 7 }],
          lessons: ['l7-reliability-overload', 'b7-ops-incident-response'],
        },
      ],
    },
  ],
}
