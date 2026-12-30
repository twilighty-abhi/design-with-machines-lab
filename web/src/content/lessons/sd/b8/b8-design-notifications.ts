import type { Lesson } from '../../../../types/content.ts'
import { fence, md } from '../b2/md.ts'

export const lesson: Lesson = {
  id: 'b8-design-notifications',
  moduleId: 'b8-m3-realtime-social',
  title: 'Designing a notification system',
  minutes: 20,
  glossary: ['sd-collapse-key', 'sd-dead-letter-queue', 'sd-idempotency-key', 'sd-exponential-backoff', 'sd-retry'],
  objectives: [
    'Scope a multi-channel notification service: push, email and SMS, transactional and bulk',
    'Design an asynchronous pipeline with per-channel queues, workers and third-party providers',
    'Make delivery safe under at-least-once processing with idempotency keys, and bounded with retries, backoff and dead-letter queues',
    'Enforce user preferences, quiet hours and per-user rate limits before anything is sent',
    'Implement a dedup, opt-out and rate-limit gate in Go with an injected clock',
  ],
  skills: ['system-design', 'distributed', 'reliability'],
  intro: md(
    "Every product eventually needs to tell users things: your order shipped, someone replied, your password was changed, here is your weekly summary. A **notification system** is the shared service that does that across channels (mobile push, email, SMS, in-app) so that each product team doesn't reinvent retries, unsubscribe links and provider integrations.",
    "What makes it a design problem is that the last hop is **someone else's system**. Apple's and Google's push services, email providers and SMS gateways have their own rate limits, outages and latency, and they don't take part in your transactions. You can't make sending exactly-once; you can make it **at-least-once with deduplication**, retried with backoff, bounded by rate limits, filtered by user preferences, and observable end to end. Done badly, users get the same SMS three times at 3 a.m., or a password-reset email never arrives.",
    "This lesson works through the `ch-notification-system` challenge using the method from `b8-sd-method`, compares the main alternatives, and implements the gate every notification passes through: dedup, opt-out and rate limit.",
  ),
  analogy: md(
    "A company mailroom. Departments drop letters in the outbox with a reference number (**idempotency key**). The mailroom checks the recipient's instructions (\"no post on weekends\", \"email only\": **preferences**), sorts letters into trays per courier (**per-channel queues**), and hands them to external couriers (**providers**). If a courier is closed, the letter goes back in the tray with a note to try again later, waiting longer each time (**backoff**); after several failures it goes into a \"problem\" box someone reviews (**dead-letter queue**). If a department accidentally drops the same letter twice, the reference number gives it away.",
  ),
  visual: {
    spec: { kind: 'dist', props: { experiment: 'idempotency' } },
    caption: md(
      "Queues and retries deliver some events more than once. Watch a consumer process a redelivered message with and without an idempotency key: without it, the side effect (here, sending a notification) happens twice. A simulation of the general pattern.",
    ),
  },
  moreVisuals: [
    {
      spec: { kind: 'dist', props: { experiment: 'retries' } },
      caption: md(
        "Retrying a failing dependency. Compare immediate retries, exponential backoff and backoff with jitter while a provider is degraded: immediate retries amplify the load on the provider exactly when it is struggling, and synchronized retries arrive in waves. A simulation, not a model of any specific provider.",
      ),
    },
  ],
  internals: md(
    "### The pipeline",
    "1. **Ingest.** Product services call `POST /v1/notifications` with a template id, a user id, parameters and an **idempotency key** derived from the business event (`order-17-shipped`), not a random id per call. The API validates, records the request and returns `202 Accepted`. Nothing is sent synchronously.\n2. **Resolve.** Look up the user's preferences (channels enabled per category, quiet hours, time zone, locale) and contact points (device tokens, email, phone). Render the template per channel. Drop what the user has opted out of; schedule what falls into quiet hours.\n3. **Queue per channel and priority.** One topic per channel (push, email, SMS) and a separate lane for **transactional** (password reset, 2FA codes) vs **bulk** (marketing, digests), so a 50M-recipient campaign never delays a login code.\n4. **Workers send.** Each channel's workers check dedup and per-user limits, call the provider with a timeout, and record the outcome. Transient failures (timeouts, 429, 5xx) are retried with exponential backoff and jitter, via delayed retry topics so a worker isn't blocked sleeping; permanent failures (invalid token, hard bounce) are not retried and update the user's contact data.\n5. **Feedback.** Providers report delivery, bounces and complaints asynchronously (webhooks). Invalid device tokens and bouncing addresses are suppressed so you stop paying for, and being penalized for, undeliverable sends.",
    "### Why exactly-once is impossible here, and what to do instead",
    "The worker calls the provider and then records \"sent\". If it crashes between the two, the queue redelivers and the notification is sent again. Recording first and sending second just moves the problem: a crash after recording loses the notification. Unless the provider itself accepts an idempotency key, you cannot close this window; you can keep it small and stop *concurrent* duplicates. Claim the key atomically before sending as a short **lease** (a Redis `SET key NX EX <seconds>` or a row with a `claimed_until` column), send, then mark the key done with a long TTL. A second copy of the message that finds the key done skips it; one that finds a live claim backs off and retries later instead of dropping it, because the claimant may still crash before sending. If the claimant crashes, the lease expires and a redelivery sends again. Duplicates then happen only when a worker crashes between the provider's success and marking done. For channels where the provider supports it, **collapse keys** (APNs `apns-collapse-id`, FCM collapsible messages) make a repeated push replace the earlier one on the device instead of stacking.",
    "### Rate limits, in three directions",
    "- **Per user**: no more than N notifications per hour per user (or per category), with excess dropped or folded into a digest. Protects users from noisy features and from bugs.\n- **Per provider**: providers enforce quotas; workers should rate-limit themselves below them (token bucket per provider account) and treat 429s as backpressure.\n- **Per producer**: a buggy upstream service must not be able to enqueue 100M notifications; quota producers at the API.",
  ),
  deepDive: md(
    "### Worked design (the method, step by step)",
    "**1. Requirements.** Functional: send notifications to users via push, email and SMS from templates; per-user preferences per category and channel; quiet hours by time zone; scheduled sends; bulk campaigns; delivery status per notification. Non-functional: transactional notifications delivered within seconds (p99 under ~10 s to provider hand-off); no notification lost once accepted; duplicates rare; never send to someone who opted out (this is also a legal requirement in many jurisdictions); survive any single provider's outage; cost-aware (SMS costs real money per message). Out of scope: building our own push/email/SMS delivery infrastructure.",
    "**2. Estimates** (assumptions stated): 100M users, 10 notifications per user per day → 1B/day ≈ 11.6K/s average. Channel mix 80% push, 18% email, 2% SMS → SMS ≈ 20M/day, which dominates the bill. Campaigns are the peak: 50M recipients sent over 10 minutes ≈ 83K/s, about 7× average, so bulk must be throttled and queued, never inline. Notification log: 1B × 200 B ≈ 200 GB/day; keep 90 days ≈ 18 TB (partition by day and drop old partitions). Dedup keys: 1B/day × ~50 B with a 24 h TTL ≈ 50 GB in memory, i.e. a small Redis cluster.",
    "**3. API.**",
    fence(`POST /v1/notifications
  {"idempotency_key": "order-17-shipped", "user_id": "u42", "category": "orders",
   "template": "order_shipped", "params": {"order": "17"}, "priority": "transactional"}
  → 202 {"notification_id": "n_9f..."}          (same key again → 202 with the same id)
GET  /v1/notifications/{id}                     → status per channel: queued | sent | delivered | failed
PUT  /v1/users/{id}/preferences                 {"orders": ["push","email"], "marketing": [], "quiet_hours": "22:00-07:00"}
POST /v1/providers/{name}/webhooks              (delivery receipts, bounces; signature verified)`, 'text'),
    "**4. Data model.** `notifications(id, idempotency_key UNIQUE, user_id, category, template, params, created_at)`, `deliveries(notification_id, channel, status, attempts, provider_message_id, updated_at)` partitioned by day, `preferences(user_id, category, channels, quiet_hours, tz)`, `contacts(user_id, channel, address/token, verified, suppressed)`. Dedup keys and rate counters live in Redis with TTLs; the database's unique constraint is the durable backstop.",
    "**5. High-level design.** See the diagram: product services → load balancer → notification API (validate, dedup, resolve preferences, render, enqueue) → Kafka topics per channel and priority → channel workers → providers. Retries go through delayed retry topics; exhausted messages go to a dead-letter topic. Provider webhooks come back through the API to update status and suppress bad contacts.",
    "**6. Deep dives.** *Dedup*: claim the idempotency key at ingest (`INSERT ... ON CONFLICT DO NOTHING` returning the existing id) so producer retries are harmless; claim a per-delivery key again in the worker so queue redeliveries are harmless. *Retries*: exponential backoff with full jitter, a cap, and a maximum number of attempts or a deadline (a 2FA code that arrives after 10 minutes is useless, so transactional messages carry an expiry). *Provider failover*: for email and SMS keep a second provider and switch on error rate (circuit breaker); for push there is only one provider per platform, so you queue and wait. *Quiet hours and scheduling*: a scheduler holds deferred notifications and releases them into the queues at the right local time.",
    "**7. Bottlenecks and failures.** *Provider outage*: the retry topic grows; transactional lanes keep their own workers so they aren't starved; alert on age of oldest message. *Campaign bursts*: throttle bulk sends below provider quotas and spread them over time. *Redis loss*: dedup falls back to the database unique constraint (slower) and rate limits may briefly over-allow; fail open for transactional, closed for marketing. *Bad deploy of a template*: version templates and validate rendering at ingest so a broken template fails fast instead of in every worker.",
    "**8. Trade-offs.** Async with `202 Accepted` over synchronous sending (callers aren't coupled to provider latency; status is queried or pushed back later). Per-channel, per-priority topics over one queue (isolation; more topics to operate). At-least-once plus dedup over attempting exactly-once (honest about third-party limits). Build the orchestration and buy the last mile (APNs/FCM are mandatory for push; email and SMS delivery infrastructure is a business of its own).",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Notification service: ingest, per-channel queues, workers, providers and feedback',
        design: {
          nodes: [
            { id: 'svc', kind: 'client', label: 'Product services (orders, social, auth)', x: 80, y: 170 },
            { id: 'app', kind: 'client', label: 'User app (preferences)', x: 80, y: 420 },
            { id: 'lb', kind: 'load-balancer', label: 'Load balancer', x: 240, y: 300, replicas: 2 },
            { id: 'api', kind: 'go-service', label: 'Notification API', x: 420, y: 300, replicas: 4, config: { ingest: 'validate, dedup, resolve prefs, render', returns: '202 Accepted' } },
            { id: 'redis', kind: 'redis', label: 'Dedup keys & rate counters', x: 620, y: 110, replicas: 2, config: { role: 'dedup keys + rate counters (TTL)' } },
            { id: 'db', kind: 'postgres', label: 'Prefs, contacts, delivery log', x: 620, y: 490, replicas: 2 },
            { id: 'bus', kind: 'kafka', label: 'Kafka: topics per channel × priority, retry, DLQ', x: 620, y: 300, replicas: 3 },
            { id: 'workers', kind: 'worker', label: 'Channel workers', x: 800, y: 300, replicas: 12, config: { retries: 'exp. backoff + jitter, max 6', providerTimeout: '5s' } },
            { id: 'push', kind: 'external-api', label: 'APNs / FCM', x: 940, y: 130, config: { timeout: '5s' } },
            { id: 'email', kind: 'external-api', label: 'Email provider', x: 940, y: 300, config: { timeout: '5s' } },
            { id: 'sms', kind: 'external-api', label: 'SMS provider', x: 940, y: 470, config: { timeout: '5s' } },
            { id: 'mon', kind: 'monitoring', label: 'Metrics (queue age, send rate)', x: 420, y: 540 },
          ],
          edges: [
            { id: 'svc-lb', from: 'svc', to: 'lb', protocol: 'https', label: 'POST /v1/notifications' },
            { id: 'app-lb', from: 'app', to: 'lb', protocol: 'https', label: 'preferences' },
            { id: 'lb-api', from: 'lb', to: 'api', protocol: 'http' },
            { id: 'api-redis', from: 'api', to: 'redis', protocol: 'redis', label: 'SET key NX' },
            { id: 'api-db', from: 'api', to: 'db', protocol: 'sql', label: 'prefs, contacts, log' },
            { id: 'api-bus', from: 'api', to: 'bus', protocol: 'kafka', async: true, label: 'enqueue per channel' },
            { id: 'bus-w', from: 'bus', to: 'workers', protocol: 'kafka', async: true },
            { id: 'w-bus', from: 'workers', to: 'bus', protocol: 'kafka', async: true, label: 'retry later / dead-letter' },
            { id: 'w-redis', from: 'workers', to: 'redis', protocol: 'redis', label: 'claim delivery, rate limit' },
            { id: 'w-db', from: 'workers', to: 'db', protocol: 'sql', label: 'status' },
            { id: 'w-push', from: 'workers', to: 'push', protocol: 'https' },
            { id: 'w-email', from: 'workers', to: 'email', protocol: 'https' },
            { id: 'w-sms', from: 'workers', to: 'sms', protocol: 'https' },
            { id: 'email-lb', from: 'email', to: 'lb', protocol: 'https', label: 'webhooks: delivered, bounced' },
            { id: 'api-mon', from: 'api', to: 'mon', protocol: 'otlp', async: true },
            { id: 'w-mon', from: 'workers', to: 'mon', protocol: 'otlp', async: true },
          ],
          flows: [
            {
              id: 'transactional', name: 'Order shipped → push notification', steps: [
                { edge: 'svc-lb', note: 'idempotency_key = order-17-shipped' },
                { edge: 'lb-api' },
                { edge: 'api-redis', note: 'claim the key; a retry from the producer stops here' },
                { edge: 'api-redis', reverse: true },
                { edge: 'api-db', note: 'preferences: orders → push, email; record the notification' },
                { edge: 'api-db', reverse: true },
                { edge: 'api-bus', note: 'push.transactional topic' },
                { edge: 'lb-api', reverse: true },
                { edge: 'svc-lb', reverse: true, note: '202 Accepted' },
                { edge: 'bus-w', note: 'a push worker consumes it' },
                { edge: 'w-redis', note: 'claim delivery key, per-user limit' },
                { edge: 'w-redis', reverse: true },
                { edge: 'w-push', note: 'send with a collapse id, 5 s timeout' },
                { edge: 'w-push', reverse: true, note: '200' },
                { edge: 'w-db', note: 'status = sent' },
              ],
            },
            {
              id: 'retry', name: 'SMS provider outage: retry with backoff', steps: [
                { edge: 'bus-w', note: 'sms.transactional message' },
                { edge: 'w-sms', note: 'send' },
                { edge: 'w-sms', reverse: true, note: '503' },
                { edge: 'w-bus', note: 'republish to the retry topic, due in 200 ms × 2^attempt + jitter' },
                { edge: 'bus-w', note: 'redelivered when due' },
                { edge: 'w-sms', note: 'attempt 2' },
                { edge: 'w-sms', reverse: true, note: '200' },
                { edge: 'w-db', note: 'status = sent, attempts = 2' },
              ],
            },
            {
              id: 'bounce', name: 'Bounce webhook suppresses an address', steps: [
                { edge: 'email-lb', note: 'signed webhook: hard bounce for u42' },
                { edge: 'lb-api', note: 'verify the signature' },
                { edge: 'api-db', note: 'delivery failed; contacts.suppressed = true' },
                { edge: 'api-db', reverse: true },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "Ingest is synchronous and cheap (dedup, preferences, enqueue, `202`); everything slow or unreliable happens behind Kafka. Topics are split by channel and priority so a marketing campaign can't delay a login code. Workers are the only callers of third parties, always with timeouts, and they retry through a delayed retry topic instead of sleeping. Play the three flows: a normal send, a provider outage, and the feedback loop that stops you paying to email an address that bounces.",
    ),
  },
  tradeoffs: md(
    "- **Synchronous vs asynchronous sending.** Sending inline from the product service is simple and gives an immediate result, but couples every caller to provider latency and outages. A queue decouples them and absorbs campaign bursts, at the cost of eventual status and more infrastructure.\n- **One queue vs per-channel/per-priority topics.** One queue is easy to operate but one slow provider or one huge campaign delays everything. Separate topics isolate failures and priorities; you operate and monitor more of them.\n- **Dedup in Redis vs in the database.** Redis `SET NX` with a TTL is fast and cheap but can lose keys on failover; a unique constraint is durable but adds load to the database. Many designs use both: Redis as the fast path, the database as the backstop.\n- **Drop vs digest when rate-limited.** Dropping is simple; digesting (\"you have 7 new likes\") preserves information but needs a scheduler and aggregation state.\n- **Build vs buy.** Managed services (Amazon SNS/Pinpoint, Firebase, Twilio, SendGrid and others) cover much of this. Building your own orchestration makes sense when you need cross-channel preferences, custom routing and one delivery log across providers; the last mile (APNs, FCM, email and SMS delivery) is almost always bought.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"errors"
	"fmt"
	"time"
)

type Notification struct {
	Key     string // idempotency key: same event => same key
	User    string
	Channel string // "push", "email", "sms"
	Text    string
}

var errTransient = errors.New("provider 503")

// flakyProvider fails the first \`failures\` calls, then succeeds.
type flakyProvider struct {
	failures int
	calls    int
}

func (p *flakyProvider) Send(n Notification) error {
	p.calls++
	if p.calls <= p.failures {
		return errTransient
	}
	return nil
}

type Worker struct {
	provider    *flakyProvider
	optedOut    map[string]bool        // "user/channel" -> true
	delivered   map[string]time.Time   // idempotency key -> when sent
	sentPerUser map[string][]time.Time // for a per-user cap
	maxPerHour  int
	maxAttempts int
	backoff     func(attempt int) time.Duration
	sleep       func(time.Duration) // injected so the demo needs no real waiting
}

// Handle processes one event from the queue. It returns a short outcome.
func (w *Worker) Handle(n Notification, now time.Time) string {
	if _, dup := w.delivered[n.Key]; dup {
		return "duplicate: skipped"
	}
	if w.optedOut[n.User+"/"+n.Channel] {
		return "opted out: skipped"
	}
	recent := 0
	for _, t := range w.sentPerUser[n.User] {
		if now.Sub(t) < time.Hour {
			recent++
		}
	}
	if recent >= w.maxPerHour {
		return "rate limited: dropped (or digest later)"
	}
	for attempt := 1; attempt <= w.maxAttempts; attempt++ {
		err := w.provider.Send(n)
		if err == nil {
			w.delivered[n.Key] = now
			w.sentPerUser[n.User] = append(w.sentPerUser[n.User], now)
			return fmt.Sprintf("sent on attempt %d", attempt)
		}
		if attempt < w.maxAttempts {
			d := w.backoff(attempt)
			fmt.Printf("    attempt %d: %v, retry in %v\\n", attempt, err, d)
			w.sleep(d)
		}
	}
	return "failed: moved to dead-letter queue"
}

func main() {
	w := &Worker{
		provider:    &flakyProvider{failures: 2},
		optedOut:    map[string]bool{"ben/email": true},
		delivered:   map[string]time.Time{},
		sentPerUser: map[string][]time.Time{},
		maxPerHour:  2,
		maxAttempts: 4,
		// Exponential backoff; real code adds random jitter.
		backoff: func(a int) time.Duration { return 100 * time.Millisecond << (a - 1) },
		sleep:   func(time.Duration) {},
	}
	t0 := time.Date(2026, 1, 1, 9, 0, 0, 0, time.UTC)
	events := []Notification{
		{"order-17-shipped", "ana", "push", "Your order shipped"},
		{"order-17-shipped", "ana", "push", "Your order shipped"}, // redelivered by the queue
		{"weekly-digest-ben", "ben", "email", "Your week"},
		{"like-1", "ana", "push", "Kim liked your photo"},
		{"like-2", "ana", "push", "Lee liked your photo"},
	}
	for i, e := range events {
		fmt.Printf("%-18s -> %s\\n", e.Key, w.Handle(e, t0.Add(time.Duration(i)*time.Minute)))
	}
	fmt.Println("provider calls:", w.provider.calls)
}`,
    expectedOutput: `    attempt 1: provider 503, retry in 100ms
    attempt 2: provider 503, retry in 200ms
order-17-shipped   -> sent on attempt 3
order-17-shipped   -> duplicate: skipped
weekly-digest-ben  -> opted out: skipped
like-1             -> sent on attempt 1
like-2             -> rate limited: dropped (or digest later)
provider calls: 4`,
  },
  walkthrough: [
    { lines: [9, 30], text: "A notification carries an **idempotency key** derived from the business event. The fake provider fails its first two calls with a transient error, like a provider having a bad minute." },
    { lines: [32, 41], text: "The worker's state: opt-outs per user and channel, delivered keys, recent sends per user, limits, and two injected functions: `backoff` computes the delay and `sleep` waits. Injecting `sleep` lets the demo (and tests) run instantly and deterministically." },
    { lines: [43, 59], text: "The gate, in a deliberate order: a key already delivered is a duplicate (cheapest check, and a redelivery must not count against the user's limit); then opt-out; then the per-user hourly cap." },
    { lines: [60, 74], text: "The send loop: call the provider; on success record the key and the send time; on failure back off exponentially (100 ms, 200 ms, ...) and try again, up to `maxAttempts`. After that the message goes to a dead-letter queue for inspection instead of being retried forever." },
    { lines: [76, 87], text: "Configuration: Ben has opted out of email, users get at most 2 notifications an hour, and backoff doubles from 100 ms. Real backoff adds random jitter and runs as a delayed retry rather than a sleeping worker." },
    { lines: [88, 99], text: "Five events a minute apart. The first needs three attempts; the second is the queue redelivering the same event and is skipped; Ben's email is filtered by preference; the first like is sent; the second like exceeds Ana's 2-per-hour cap. The provider was called only 4 times for 5 events." },
  ],
  failureExperiment: {
    spec: { kind: 'dist', props: { experiment: 'retries' } },
    instructions: md(
      "**Simulation: retry storms.**",
      "1. Make the downstream dependency fail for a while with many clients retrying immediately. What happens to its load when it starts recovering?\n2. Switch to exponential backoff, then add jitter. Compare the shape of the retry traffic.\n3. In notification terms: a provider is down for 5 minutes while a 1M-recipient campaign is in flight. Which messages should wait, which should fail over to a second provider, and which should expire unsent?",
      "**Try it in Go:** set `failures: 5` in the example. What happens to the first event with `maxAttempts: 4`? Then remove the duplicate check at the top of `Handle` and re-run: count the provider calls and the messages Ana receives. Finally, move the `w.delivered[n.Key] = now` line *before* the send loop and think through what a crash between recording and sending would do.",
    ),
  },
  production: md(
    "- **Observe the pipeline**: accepted, sent, delivered, failed and suppressed counts per channel and category; age of the oldest message per topic; provider latency and error rate; dead-letter depth. Alert on queue age for transactional lanes.\n- **Expire what is stale**: every message gets a deadline (2FA codes in minutes, digests in hours). Sending late can be worse than not sending.\n- **Compliance**: honour unsubscribes immediately (one-click unsubscribe for bulk email, RFC 8058), keep consent records, respect quiet hours and regional rules for marketing messages.\n- **Security**: verify provider webhook signatures; keep provider credentials in a secret manager; never put secrets or full personal data in notification payloads (lock screens show them); rate-limit producers.\n- **Cost**: SMS is the expensive channel; prefer push or email where the user allows it, and alert on unusual SMS volume (bugs and SMS-pumping fraud both show up as spikes).\n- **Testing**: a sandbox provider mode that records instead of sending, and per-environment allowlists so staging can never message real users.",
  ),
  mistakes: [
    {
      title: 'A new random idempotency key on every retry',
      wrong: `key := rand.Text() // crypto/rand: a new random key on every attempt`,
      right: `key := fmt.Sprintf("order-%d-shipped", orderID) // derived from the event`,
      explanation: "The key must identify the *event*, so every retry of the same event carries the same key. A key generated per attempt dedups nothing.",
    },
    {
      title: 'Sending from the request path',
      explanation: "Calling the email or SMS provider inside the user's checkout request ties checkout latency and availability to a third party. Enqueue and return; let workers deal with provider slowness and retries.",
    },
    {
      title: 'Retrying everything, immediately, forever',
      explanation: "Immediate retries hammer a struggling provider; retrying permanent errors (invalid token, hard bounce) wastes money and harms sender reputation; infinite retries deliver a 2FA code an hour late. Classify errors, back off with jitter, cap attempts, set deadlines, and dead-letter the rest.",
    },
    {
      title: 'One queue for transactional and bulk',
      explanation: "A 50M-recipient campaign fills the queue, and password-reset emails wait behind it. Separate lanes (topics and worker pools) by priority.",
    },
  ],
  bestPractices: [
    "Accept asynchronously (`202`) and send from workers; never call providers on a user's request path.",
    "Derive idempotency keys from business events; dedup at ingest and again at delivery.",
    "Check preferences, quiet hours and rate limits before sending, in a cheap-first order.",
    "Split queues by channel and priority; give transactional traffic its own capacity.",
    "Retry only transient errors, with capped exponential backoff, jitter and a deadline; dead-letter the rest.",
    "Close the loop with provider feedback: suppress invalid tokens and bouncing addresses.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'Capped exponential backoff for a notification worker. What does this print?',
      code: `package main

import (
	"fmt"
	"time"
)

func main() {
	base := 100 * time.Millisecond
	limit := 2 * time.Second
	for attempt := 1; attempt <= 6; attempt++ {
		d := base << (attempt - 1)
		if d > limit {
			d = limit
		}
		fmt.Println(attempt, d)
	}
}`,
      answer: `1 100ms
2 200ms
3 400ms
4 800ms
5 1.6s
6 2s`,
      explanation: "The delay doubles from 100 ms (a left shift by attempt-1) and is capped at 2 s. `time.Duration` prints in the most readable unit. Production code would also add random jitter so many workers don't retry in lockstep.",
    },
    {
      kind: 'mcq',
      prompt: 'A worker sends a push successfully but crashes before recording it; the queue redelivers. With a dedup check at the start of the worker, what happens?',
      options: [
        'Nothing is sent again, because the queue knows it was delivered',
        'The push is sent again, because the dedup key was never recorded; a collapse key can make the device replace rather than stack it',
        'The provider rejects the duplicate automatically',
        'The notification is lost',
      ],
      answer: 1,
      explanation: "This is the window at-least-once processing can't close without the provider's cooperation. Recording the key immediately after the provider returns keeps the window small, and claiming it as a lease before sending stops two workers sending the same message concurrently, but a crash between send and record still causes a resend. Collapse ids on push reduce the visible effect.",
    },
    {
      kind: 'mcq',
      prompt: 'Which error should a notification worker NOT retry?',
      options: ['HTTP 503 from the provider', 'A timeout', 'HTTP 429 Too Many Requests', 'The provider says the device token is no longer valid'],
      answer: 3,
      explanation: "An invalid or unregistered token is permanent: retrying can never succeed. Mark the token invalid and stop. The others are transient (429 means back off before retrying).",
    },
    {
      kind: 'mcq',
      prompt: 'A marketing campaign to 50M users is delaying password-reset emails. What is the best structural fix?',
      options: [
        'Add more database replicas',
        'Separate queues and worker pools for transactional and bulk traffic, and throttle bulk',
        'Send password resets synchronously from the auth service',
        'Increase the dedup TTL',
      ],
      answer: 1,
      explanation: "Priority isolation keeps critical messages flowing regardless of campaign size. Synchronous sending from the auth service would couple login to the email provider instead.",
    },
  ],
  exercises: [
    {
      id: 'b8-notif-gate',
      title: 'The send gate: dedup, opt-out and rate limit',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement `Gate.Decide(n, now)`, which every notification passes through before a worker calls a provider. Time is injected, so tests are deterministic.",
        "Check, in this order:\n1. **Duplicate**: the same `Key` was *sent* less than `Window` ago (`now - then < Window`). Keys older than the window are forgotten, so the same key can be sent again.\n2. **OptedOut**: `OptOut[user + \"/\" + channel]` is true.\n3. **RateLimited**: the user already has `MaxPerHour` sends within the last hour (`now - t < 1h`).\n4. Otherwise **Send**, and record the key and the send time.",
        "Only `Send` decisions are recorded: a rate-limited or opted-out event must not mark its key as seen. The zero value of the private maps must work (initialise them lazily).",
      ),
      starter: `package main

import (
	"fmt"
	"time"
)

type Notification struct {
	Key     string // idempotency key
	User    string
	Channel string
}

type Decision int

const (
	Send Decision = iota
	Duplicate
	OptedOut
	RateLimited
)

func (d Decision) String() string {
	return [...]string{"send", "duplicate", "opted-out", "rate-limited"}[d]
}

// Gate decides whether a notification event should be sent. Checks run in
// this order: duplicate, opted out, rate limited. Only a Send decision is
// recorded (its key and its time for the user's hourly count).
type Gate struct {
	Window     time.Duration   // a key seen within Window is a duplicate
	MaxPerHour int             // sends per user in the last hour
	OptOut     map[string]bool // "user/channel" -> opted out
	seen       map[string]time.Time
	sent       map[string][]time.Time
}

func (g *Gate) Decide(n Notification, now time.Time) Decision {
	// TODO: initialise the maps, then check duplicate, opted out and rate
	// limited in that order; record only when the decision is Send.
	return Send
}

func main() {
	g := &Gate{Window: 24 * time.Hour, MaxPerHour: 2, OptOut: map[string]bool{"ben/email": true}}
	t0 := time.Date(2026, 1, 1, 9, 0, 0, 0, time.UTC)
	fmt.Println(g.Decide(Notification{"k1", "ana", "push"}, t0))
	fmt.Println(g.Decide(Notification{"k1", "ana", "push"}, t0.Add(time.Minute)))
	fmt.Println(g.Decide(Notification{"k2", "ben", "email"}, t0))
}`,
      solution: `package main

import (
	"fmt"
	"time"
)

type Notification struct {
	Key     string // idempotency key
	User    string
	Channel string
}

type Decision int

const (
	Send Decision = iota
	Duplicate
	OptedOut
	RateLimited
)

func (d Decision) String() string {
	return [...]string{"send", "duplicate", "opted-out", "rate-limited"}[d]
}

// Gate decides whether a notification event should be sent. Checks run in
// this order: duplicate, opted out, rate limited. Only a Send decision is
// recorded (its key and its time for the user's hourly count).
type Gate struct {
	Window     time.Duration   // a key seen within Window is a duplicate
	MaxPerHour int             // sends per user in the last hour
	OptOut     map[string]bool // "user/channel" -> opted out
	seen       map[string]time.Time
	sent       map[string][]time.Time
}

func (g *Gate) Decide(n Notification, now time.Time) Decision {
	if g.seen == nil {
		g.seen = map[string]time.Time{}
		g.sent = map[string][]time.Time{}
	}
	if t, ok := g.seen[n.Key]; ok && now.Sub(t) < g.Window {
		return Duplicate
	}
	if g.OptOut[n.User+"/"+n.Channel] {
		return OptedOut
	}
	var recent []time.Time
	for _, t := range g.sent[n.User] {
		if now.Sub(t) < time.Hour {
			recent = append(recent, t)
		}
	}
	g.sent[n.User] = recent // forget sends older than an hour
	if len(recent) >= g.MaxPerHour {
		return RateLimited
	}
	g.seen[n.Key] = now
	g.sent[n.User] = append(g.sent[n.User], now)
	return Send
}

func main() {
	g := &Gate{Window: 24 * time.Hour, MaxPerHour: 2, OptOut: map[string]bool{"ben/email": true}}
	t0 := time.Date(2026, 1, 1, 9, 0, 0, 0, time.UTC)
	fmt.Println(g.Decide(Notification{"k1", "ana", "push"}, t0))
	fmt.Println(g.Decide(Notification{"k1", "ana", "push"}, t0.Add(time.Minute)))
	fmt.Println(g.Decide(Notification{"k2", "ben", "email"}, t0))
}`,
      hints: [
        "Initialise `g.seen` and `g.sent` when `g.seen == nil`.",
        "Duplicate: `t, ok := g.seen[n.Key]; ok && now.Sub(t) < g.Window`.",
        "Count `g.sent[n.User]` entries with `now.Sub(t) < time.Hour`; you can also drop the older ones to keep memory bounded.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"testing"
	"time"
)

var t0 = time.Date(2026, 1, 1, 9, 0, 0, 0, time.UTC)

func at(m int) time.Time { return t0.Add(time.Duration(m) * time.Minute) }

func TestDuplicateWithinWindow(t *testing.T) {
	g := &Gate{Window: 10 * time.Minute, MaxPerHour: 100}
	n := Notification{"order-17-shipped", "ana", "push"}
	steps := []struct {
		min  int
		want Decision
	}{
		{0, Send},
		{1, Duplicate}, // queue redelivery
		{9, Duplicate},
		{10, Send}, // window expired: the key is forgotten
		{11, Duplicate},
	}
	for _, s := range steps {
		if got := g.Decide(n, at(s.min)); got != s.want {
			t.Fatalf("minute %d: got %v, want %v", s.min, got, s.want)
		}
	}
}

func TestOptOut(t *testing.T) {
	g := &Gate{Window: time.Hour, MaxPerHour: 100, OptOut: map[string]bool{"ben/email": true}}
	if got := g.Decide(Notification{"a", "ben", "email"}, at(0)); got != OptedOut {
		t.Fatalf("ben/email: got %v, want opted-out", got)
	}
	if got := g.Decide(Notification{"b", "ben", "push"}, at(0)); got != Send {
		t.Fatalf("ben/push: got %v, want send (opt-out is per channel)", got)
	}
}

func TestRateLimitSlidingHour(t *testing.T) {
	g := &Gate{Window: 24 * time.Hour, MaxPerHour: 2}
	want := []struct {
		key  string
		min  int
		want Decision
	}{
		{"l1", 0, Send},
		{"l2", 10, Send},
		{"l3", 20, RateLimited},
		{"l3", 59, RateLimited}, // l1 is still within the hour
		{"l3", 60, Send},        // l1 (minute 0) left the window; not a duplicate since it was never sent
		{"l4", 65, RateLimited}, // l2 (10) and l3 (60) are within the hour
		{"l4", 70, Send},
	}
	for _, w := range want {
		if got := g.Decide(Notification{w.key, "ana", "push"}, at(w.min)); got != w.want {
			t.Fatalf("%s at minute %d: got %v, want %v", w.key, w.min, got, w.want)
		}
	}
	if got := g.Decide(Notification{"other", "ben", "push"}, at(70)); got != Send {
		t.Fatalf("limits are per user: got %v for ben", got)
	}
}

func TestDuplicateCheckedFirst(t *testing.T) {
	g := &Gate{Window: time.Hour, MaxPerHour: 1, OptOut: map[string]bool{}}
	g.Decide(Notification{"k", "ana", "push"}, at(0))
	if got := g.Decide(Notification{"k", "ana", "push"}, at(1)); got != Duplicate {
		t.Fatalf("got %v, want duplicate (a redelivery must not count against the limit)", got)
	}
}` },
      expectedOutputDescription: 'Duplicates are caught within the window and forgotten after it, opt-outs are per channel, the hourly cap slides with time and is per user, and redeliveries never count against the cap.',
    },
  ],
  realWorld: md(
    "- **Apple Push Notification service** documents request headers such as `apns-collapse-id` (replace an earlier notification on the device), `apns-expiration` and `apns-priority`, and the error responses for invalid device tokens ([Sending notification requests to APNs](https://developer.apple.com/documentation/usernotifications/sending-notification-requests-to-apns)).\n- **Firebase Cloud Messaging** documents collapsible vs non-collapsible messages, message lifetime and priorities for Android, iOS and web ([FCM documentation](https://firebase.google.com/docs/cloud-messaging)).\n- **Stripe's** article on idempotency keys explains the client-generated key pattern and retries with exponential backoff and jitter from the caller's side ([Designing robust and predictable APIs with idempotency](https://stripe.com/blog/idempotency)).\n- **Web Push** for browsers is standardized in [RFC 8030](https://www.rfc-editor.org/rfc/rfc8030), and one-click unsubscribe for bulk email in [RFC 8058](https://www.rfc-editor.org/rfc/rfc8058).",
  ),
  goConnection: {
    lessons: ['l3-time-basics', 'l3-di-constructor', 'l4-timeouts', 'l4-context-cancel', 'l5-background-jobs', 'l5-message-queues', 'l7-communication-resilience'],
    note: md(
      "The worker is a consumer loop over a queue (`l5-background-jobs`, `l5-message-queues`). Every provider call takes a `context.Context` with a deadline (`l4-timeouts`), so a hung provider can't pin a goroutine. The example injects `backoff` and `sleep` as function fields and the exercise injects `now`, the dependency-injection style from `l3-di-constructor` that makes time-dependent logic testable without real waiting. Retry, backoff and circuit-breaker clients are covered in `l7-communication-resilience`.",
    ),
  },
  summary: [
    'A notification system is an asynchronous pipeline: ingest, resolve preferences, queue per channel and priority, send through providers, process feedback.',
    'Third-party providers make exactly-once impossible; use at-least-once with event-derived idempotency keys, plus collapse keys where available.',
    'Retry only transient errors, with capped exponential backoff, jitter and deadlines; dead-letter the rest.',
    'Enforce opt-outs, quiet hours and per-user rate limits before sending.',
    'Isolate transactional from bulk traffic and monitor queue age, not just errors.',
  ],
  furtherReading: [
    { title: 'Apple: Sending notification requests to APNs', url: 'https://developer.apple.com/documentation/usernotifications/sending-notification-requests-to-apns', kind: 'official' },
    { title: 'Firebase Cloud Messaging documentation', url: 'https://firebase.google.com/docs/cloud-messaging', kind: 'official' },
    { title: 'Stripe: Designing robust and predictable APIs with idempotency', url: 'https://stripe.com/blog/idempotency', kind: 'blog' },
    { title: 'RFC 8030: Generic Event Delivery Using HTTP Push', url: 'https://www.rfc-editor.org/rfc/rfc8030', kind: 'spec' },
    { title: 'RFC 8058: Signaling One-Click Functionality for List Email Headers', url: 'https://www.rfc-editor.org/rfc/rfc8058', kind: 'spec' },
  ],
  thinking: {
    model: 'The last hop belongs to someone else, so you can never be sure a message went out exactly once. Design every step on the assumption that it may run twice, fail or stall, and check what the user wants before any of it happens.',
    questions: [
      'Is this transactional (must arrive, fast) or bulk (can wait, can be dropped)?',
      'What is the idempotency key, and is it created once by the caller, before any retry?',
      'Do the user\'s preferences, opt-outs and quiet hours allow this channel right now?',
      'When the provider times out, did the message go out or not, and how would we tell?',
      'How will we know whether a message was delivered, delayed or dead-lettered?',
    ],
    approach: [
      'Accept the request, persist it with its idempotency key and return; never call a provider on the request path.',
      'Run the gate in order: dedup, preferences and opt-out, per-user rate limit.',
      'Route to a queue per channel and priority so bulk sends never block a password reset.',
      'Send with timeouts, retry only retryable errors with exponential backoff and jitter, and dead-letter after a cap.',
      'Record every state change (queued, sent, delivered, failed) so a single complaint can be traced end to end.',
    ],
    rulesOfThumb: [
      'Derive the dedup key from the business event (order id plus template), never a fresh random id per attempt.',
      'Treat a provider timeout as unknown, not failed; resend only when a dedup key makes a duplicate harmless.',
      'Separate queues by priority; a marketing blast should never sit in front of a one-time login code.',
      'Treat provider rate limits as hard capacity; going over them buys errors and possibly a suspended account.',
    ],
    misconceptions: [
      {
        myth: 'A message queue gives exactly-once sending.',
        reality: 'Queues deliver at least once; only a dedup check right before the side effect stops duplicates, and the external provider can still duplicate on its side.',
      },
      {
        myth: 'Retrying harder makes delivery more reliable.',
        reality: 'Immediate, unbounded retries amplify a provider outage and get you throttled; backoff, caps and a dead-letter queue are what make delivery reliable.',
      },
    ],
    models: ['assume-it-happens-twice', 'what-if-it-fails', 'everything-is-a-queue'],
  },
}
