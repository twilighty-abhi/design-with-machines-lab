/**
 * Foundations cheatsheet: where the time goes in one request, what load does to latency, and
 * the napkin math that sizes a system before any code exists.
 */
import type { Cheatsheet } from '../../types/cheatsheet.ts'

export const cheatsheet: Cheatsheet = {
  part: 'foundations',
  title: 'Foundations',
  blurb: 'Follow one request hop by hop, learn what busy servers and slow tails do to it, and size a system on a napkin. Write the units on every line and aim for the right power of ten, not the exact digits.',
  sections: [
    {
      title: 'An estimate, start to finish',
      cards: [
        {
          title: 'Eight lines on a napkin',
          blocks: [
            {
              kind: 'steps',
              items: [
                '**Users:** daily active users × actions each per day = requests a day.',
                '**Per second:** divide by 86,400. Round it to 10⁵ and the maths stays in your head.',
                '**Peak:** multiply the average by 2–3 (more for launches and ticket drops). Split reads from writes.',
                '**Servers:** peak ÷ what one instance handles, then keep 30–50% headroom and one spare.',
                '**Storage:** new items a day × size × 365 × years × copies (usually 3), plus indexes.',
                '**Bandwidth:** responses per second × response size. Often the first real limit, and a big line on the bill.',
                '**Memory:** does the hot set fit in RAM? Hot set ≈ the slice of data read today.',
                '**In flight:** rate × latency (Little’s Law). This sizes pools, semaphores and goroutine counts.',
              ],
            },
            { kind: 'tip', text: 'An estimate exists to make a decision: one box or many, cache or not, shard or not. Stop calculating once the answer cannot change the decision.' },
          ],
          see: [{ story: 'napkin-math', step: 1 }, { story: 'napkin-math', step: 7 }],
          lessons: ['b1-est-back-of-envelope', 'b8-method-estimation-drills'],
        },
      ],
    },
    {
      title: 'How a Request Travels',
      story: 'request-journey',
      cards: [
        {
          title: 'The hops of a first visit',
          blocks: [
            {
              kind: 'table',
              head: ['Hop', 'Costs', 'Skipped when'],
              rows: [
                ['DNS lookup', '0 to 1+ round trips to a resolver', 'The answer is cached (browser, OS, resolver) within its TTL'],
                ['TCP handshake', '1 round trip', 'An open keep-alive connection is reused'],
                ['TLS handshake', '1 round trip (TLS 1.3), 2 (TLS 1.2)', 'Connection reused; resumption shortens it'],
                ['Request and response', '1 round trip + server work', 'Never: this is the work itself'],
                ['Server → database', 'In-datacenter round trips + query time, per query', 'The answer is cached, or queries are batched'],
                ['Assets', 'Dozens more requests', 'They come from a nearby CDN, are cached, or are bundled'],
              ],
            },
            { kind: 'tip', text: 'Count **round trips**, not bytes. On a 40 ms link a fresh HTTPS request costs about 3 round trips (TCP, TLS, request) before server work: ~120 ms of pure waiting.' },
          ],
          see: [{ story: 'request-journey', step: 1 }, { story: 'request-journey', step: 2 }, { story: 'request-journey', step: 6 }],
          lessons: ['b1-web-url-to-page', 'b1-net-dns', 'b1-web-tls'],
        },
        {
          title: 'Where the milliseconds went (illustrative)',
          blocks: [
            {
              kind: 'table',
              head: ['Piece', 'First visit', 'Next click'],
              rows: [
                ['DNS', '20 ms', '0 (cached)'],
                ['TCP + TLS 1.3 (2 × 40 ms RTT)', '80 ms', '0 (reused)'],
                ['Request round trip', '40 ms', '40 ms'],
                ['Handler + 2 queries', '30 ms', '30 ms'],
                ['**Total**', '**170 ms**', '**70 ms**'],
              ],
            },
            { kind: 'list', items: ['The server did 30 ms of work. The network took the rest.', 'So: time the handler **and** the client side before deciding what to speed up.'] },
            {
              kind: 'code',
              code: `func timed(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()
		next.ServeHTTP(w, r)
		slog.InfoContext(r.Context(), "request",
			"method", r.Method, "path", r.URL.Path, "took", time.Since(start))
	})
}`,
              caption: 'Server-side timing middleware. It cannot see DNS, handshakes or the trip back: measure those from the client.',
            },
          ],
          see: [{ story: 'request-journey', step: 3 }, { story: 'request-journey', step: 4 }],
          lessons: ['l3-middleware-pattern', 'l3-slog-basics'],
        },
        {
          title: 'Making it faster, in order of payoff',
          blocks: [
            {
              kind: 'list',
              items: [
                '**Reuse connections:** keep-alive and pooled clients skip TCP and TLS on every later request.',
                '**Fewer round trips:** TLS 1.3 needs one; HTTP/2 multiplexes many requests on one connection; HTTP/3 (QUIC) merges transport and TLS setup.',
                '**Move bytes closer:** a CDN edge turns a 150 ms round trip into a 10–20 ms one for static files.',
                '**Fewer, smaller bytes:** compress text (gzip, brotli), modern image formats, lazy-load what is off screen.',
                '**Fix the slow query:** one missing index can outweigh every network trick above.',
              ],
            },
            {
              kind: 'table',
              head: ['Protocol', 'Requests per connection', 'Watch out for'],
              rows: [
                ['HTTP/1.1', 'One at a time; browsers open ~6 per host', 'Queued requests behind a slow one'],
                ['HTTP/2', 'Many streams at once over one TCP connection', 'One lost packet stalls every stream (TCP head-of-line blocking)'],
                ['HTTP/3', 'Many streams over QUIC on UDP', 'Some networks block or throttle UDP; keep a fallback'],
              ],
            },
          ],
          see: [{ story: 'request-journey', step: 5 }, { story: 'request-journey', step: 6 }, { story: 'request-journey', step: 8 }],
          lessons: ['b1-web-http', 'l3-http-protocol', 'b5-cache-cdn-http'],
        },
        {
          title: 'Reuse connections from Go',
          blocks: [
            {
              kind: 'code',
              code: `var client = &http.Client{
	Timeout: 5 * time.Second, // the default client has no timeout at all
	Transport: &http.Transport{
		MaxIdleConns:        200,
		MaxIdleConnsPerHost: 50, // default is 2: too low for a busy upstream
		IdleConnTimeout:     90 * time.Second,
	},
}`,
              caption: 'One shared client for the whole process. A new client per request means a new handshake per request.',
            },
            { kind: 'warn', text: 'A connection only goes back to the pool after the body is read to the end **and** closed: `defer resp.Body.Close()`, and drain with `io.Copy(io.Discard, resp.Body)` if you stop early.' },
            { kind: 'tip', text: '`httptrace.ClientTrace` hooks (`DNSDone`, `TLSHandshakeDone`, `GotConn` with `Reused`, `GotFirstResponseByte`) show exactly which hop is slow.' },
          ],
          see: [{ story: 'request-journey', step: 5 }],
          lessons: ['l3-http-client-production', 'l3-http-client-basics'],
        },
      ],
    },
    {
      title: 'Latency & Throughput',
      story: 'latency-throughput',
      cards: [
        {
          title: 'The words',
          blocks: [
            {
              kind: 'table',
              head: ['Term', 'Means', 'Unit'],
              rows: [
                ['Latency', 'Time for one request, start to finish, as the caller sees it', 'ms'],
                ['Service time', 'Time the server actually works on it (no queueing)', 'ms'],
                ['Throughput', 'Requests completed per second', 'req/s'],
                ['Utilisation (ρ)', 'Fraction of time a resource is busy = arrival rate × service time', '%'],
                ['Saturation', 'Work waiting because the resource is busy (a queue)', 'queue length'],
                ['Concurrency', 'Requests in flight at the same moment', 'count'],
              ],
            },
            { kind: 'tip', text: 'Latency and throughput are different questions. A batch job wants throughput; a checkout page wants latency. Ask which one the user feels before tuning.' },
          ],
          see: [{ story: 'latency-throughput', step: 0 }, { story: 'latency-throughput', step: 1 }],
          lessons: ['b1-est-latency-throughput'],
        },
        {
          title: 'Busy servers slow down before they are full',
          blocks: [
            {
              kind: 'table',
              head: ['Utilisation', 'Wait in queue', 'Total time'],
              rows: [
                ['50%', '1 × service time', '2 ×'],
                ['80%', '4 ×', '5 ×'],
                ['90%', '9 ×', '10 ×'],
                ['95%', '19 ×', '20 ×'],
                ['99%', '99 ×', '100 ×'],
              ],
            },
            { kind: 'list', items: ['From the simplest queue model (M/M/1): total time ≈ service time ÷ (1 − ρ). Real systems differ, the shape does not.', 'The curve is flat, then bends sharply: the **knee** sits around 70–80%.', 'Plan peak utilisation at 50–70%. That spare capacity is what buys low latency.'] },
            { kind: 'warn', text: 'Losing one of N servers moves its load onto the rest: each gets N ÷ (N − 1) times more. Three servers at 70% become two at 105%.' },
          ],
          see: [{ story: 'latency-throughput', step: 2 }, { story: 'latency-throughput', step: 4 }],
          lessons: ['b5-perf-bottlenecks', 'b5-perf-capacity-planning'],
        },
        {
          title: 'The tail is what users feel',
          blocks: [
            {
              kind: 'list',
              items: [
                '**p50** is the typical request; **p99** is the slowest 1 in 100; **p99.9** the slowest 1 in 1,000.',
                'Averages hide tails: 99 requests at 10 ms and one at 2 s average 30 ms, and that one user waited 2 s.',
                'You **cannot average percentiles** across servers. Record histograms and compute percentiles from the merged buckets.',
                'Set SLOs on a percentile: "p99 under 300 ms over 28 days".',
              ],
            },
            {
              kind: 'table',
              head: ['Calls per page (each p99 slow)', 'Pages that hit a slow call'],
              rows: [['1', '1%'], ['10', '~10%'], ['50', '~40%'], ['100', '~63%']],
            },
            { kind: 'tip', text: 'Chance that one page waits on at least one slow call = 1 − 0.99^N. Fewer calls, parallel calls with a shared deadline, and hedged requests shrink it.' },
          ],
          see: [{ story: 'latency-throughput', step: 3 }, { story: 'latency-throughput', step: 8 }],
          lessons: ['b7-rel-observability-slos', 'l7-reliability-slos', 'l7-metrics-types'],
        },
        {
          title: 'Percentiles from a load-test sample',
          blocks: [
            {
              kind: 'code',
              code: `func percentile(ds []time.Duration, p float64) time.Duration {
	if len(ds) == 0 {
		return 0
	}
	s := slices.Clone(ds)
	slices.Sort(s)
	i := int(math.Ceil(p/100*float64(len(s)))) - 1 // nearest rank
	return s[max(i, 0)]
}`,
              caption: 'Fine for a test run. In production, export a histogram (for example a Prometheus histogram) and let the monitoring system compute p99.',
            },
          ],
          see: [{ story: 'latency-throughput', step: 3 }],
          lessons: ['l2-slices-package', 'l7-load-testing-method'],
        },
        {
          title: 'Little’s Law: how much is in flight',
          blocks: [
            { kind: 'list', items: ['**L = λ × W**: items in the system = arrival rate × time each spends there.', 'It holds for any stable system: a server, a pool, a queue, a checkout line.', 'Example: 400 req/s × 0.05 s per DB call = **20 connections busy** on average. Size the pool for bursts: about 2× that.'] },
            {
              kind: 'code',
              code: `sem := make(chan struct{}, 40) // L from Little's Law, with 2x headroom
select {
case sem <- struct{}{}:
	defer func() { <-sem }()
case <-ctx.Done():
	return ctx.Err() // waited too long: give up instead of piling on
}`,
              caption: 'A semaphore caps concurrency at the number the downstream can actually serve.',
            },
            { kind: 'warn', text: 'If W grows (a slow database), L grows with it at the same rate. Without a cap, goroutines, memory and connections pile up until something falls over.' },
          ],
          see: [{ story: 'latency-throughput', step: 7 }, { story: 'napkin-math', step: 7 }],
          lessons: ['l4-errgroup-semaphore', 'l5-connection-pooling', 'b5-traffic-load-shedding'],
        },
        {
          title: 'Batching and distance',
          blocks: [
            {
              kind: 'table',
              head: ['Lever', 'Buys', 'Costs'],
              rows: [
                ['Batch 100 writes into one call', 'Fixed per-call cost paid once: far higher throughput', 'Each item waits up to the batch window; one failure can fail the batch'],
                ['Flush on size **or** timer', 'Bounded extra latency', 'A little more code; flush on shutdown too'],
                ['Serve from a nearer region or edge', 'Fewer ms per round trip, on every round trip', 'More places to deploy, cache and keep in sync'],
              ],
            },
            { kind: 'numbers', items: [{ value: '~200 km/ms', label: 'Light in fibre (about 2/3 of c)' }, { value: '~5 µs/km', label: 'One way, the same fact' }, { value: '~60 ms', label: 'Best-case round trip for 6,000 km; real routes add 20–50%' }] },
            { kind: 'tip', text: 'Distance sets a floor no code can remove. If the floor is too high, move the data or the work closer to the user.' },
          ],
          see: [{ story: 'latency-throughput', step: 9 }, { story: 'latency-throughput', step: 6 }],
          lessons: ['l4-pipelines', 'b1-net-tcp-udp'],
        },
      ],
    },
    {
      title: 'Napkin Math',
      story: 'napkin-math',
      cards: [
        {
          title: 'Requests and servers',
          blocks: [
            {
              kind: 'code',
              code: `const (
	dau        = 5_000_000 // daily active users
	reqPerUser = 20
	secPerDay  = 100_000 // 86,400 rounded up
)
avg := dau * reqPerUser / secPerDay // 1,000 req/s
peak := avg * 3                     // 3,000 req/s
writes := peak / 10                 // 10% writes: 300 req/s
perServer := 1_000                  // measured with a load test, not guessed
servers := peak*2/perServer + 1     // 50% headroom, plus one spare: 7`,
              caption: 'Go makes a fine calculator: underscores in literals keep the zeros readable.',
            },
            { kind: 'warn', text: '"One server handles 1,000 req/s" is a placeholder until you load test your own handler. A JSON endpoint with one indexed query and a heavy report endpoint differ by 100×.' },
          ],
          see: [{ story: 'napkin-math', step: 1 }, { story: 'napkin-math', step: 2 }, { story: 'napkin-math', step: 3 }],
          lessons: ['b1-est-back-of-envelope', 'l1-vars-constants', 'l7-load-testing-method'],
        },
        {
          title: 'Bytes: stored, sent, held in memory',
          blocks: [
            {
              kind: 'table',
              head: ['Question', 'Formula', 'Example (same app)'],
              rows: [
                ['Storage a year', 'writes/day × size × 365 × copies', '10M × 1 KB × 365 × 3 ≈ 11 TB'],
                ['Plus indexes and overhead', '× 1.3 to 2', '≈ 15–20 TB'],
                ['Egress at peak', 'responses/s × size', '3,000 × 20 KB = 60 MB/s ≈ 480 Mbit/s'],
                ['Hot set in memory', 'active items today × size', '5M users × 2 KB = 10 GB: one cache node'],
                ['In flight', 'req/s × latency', '3,000 × 0.05 s = 150 requests at once'],
              ],
            },
            { kind: 'tip', text: 'Bits versus bytes: network links are sold in bits per second. Multiply MB/s by 8.' },
          ],
          see: [{ story: 'napkin-math', step: 4 }, { story: 'napkin-math', step: 5 }, { story: 'napkin-math', step: 6 }],
          lessons: ['b5-perf-capacity-planning', 'b8-method-estimation-drills'],
        },
        {
          title: 'Shortcuts',
          blocks: [
            {
              kind: 'numbers',
              items: [
                { value: '86,400 ≈ 10⁵', label: 'Seconds in a day' },
                { value: '≈ 2.5 × 10⁶', label: 'Seconds in a month' },
                { value: '≈ 3 × 10⁷', label: 'Seconds in a year' },
                { value: '1M/day ≈ 12/s', label: 'A million a day per second' },
                { value: '2¹⁰ ≈ 10³', label: 'KB → MB → GB → TB → PB: each step ×1,000' },
                { value: '2–3×', label: 'Peak over average for most consumer apps' },
              ],
            },
            { kind: 'list', items: ['Round early, keep one significant figure, write the unit on every line.', 'Keep a reads-to-writes ratio: it decides caches, replicas and shard keys.'] },
          ],
          see: [{ story: 'napkin-math', step: 9 }],
          lessons: ['b1-est-back-of-envelope'],
        },
        {
          title: 'Ten times bigger: what breaks first?',
          blocks: [
            {
              kind: 'table',
              head: ['Resource', 'At 1×', 'At 10×', 'First move'],
              rows: [
                ['API servers', '7', '70', 'Nothing new: stateless servers scale out'],
                ['Database writes', '300/s', '3,000/s', 'Batch, then shard; measure the primary first'],
                ['Database reads', '2,700/s', '27,000/s', 'Cache and read replicas'],
                ['Storage', '~15 TB/yr', '~150 TB/yr', 'Tiering, retention, object storage for blobs'],
                ['Egress', '~0.5 Gbit/s', '~5 Gbit/s', 'CDN and compression; watch the bill'],
              ],
            },
            { kind: 'tip', text: 'Redo the napkin at 10× and look for the line that changes **kind**, not just size. Stateless tiers just grow; the single writer is usually the wall.' },
          ],
          see: [{ story: 'napkin-math', step: 9 }, { story: 'napkin-math', step: 10 }],
          lessons: ['b5-perf-capacity-planning', 'b3-scale-partitioning'],
        },
      ],
    },
    {
      title: 'Numbers to remember',
      cards: [
        {
          title: 'How long things take (order of magnitude)',
          blocks: [
            {
              kind: 'numbers',
              items: [
                { value: '~1 ns', label: 'L1 cache reference' },
                { value: '~20 ns', label: 'Uncontended mutex lock + unlock' },
                { value: '~100 ns', label: 'Main memory reference' },
                { value: '~10–100 µs', label: 'Random read from an NVMe SSD' },
                { value: '~0.5 ms', label: 'Round trip inside one datacenter' },
                { value: '~1 ms', label: 'Simple indexed query on a warm database' },
                { value: '~10 ms', label: 'Spinning-disk seek' },
                { value: '~20–50 ms', label: 'Round trip within a continent' },
                { value: '~100–200 ms', label: 'Round trip across an ocean' },
              ],
            },
            { kind: 'tip', text: 'Each step is roughly 10–100× the one before. That is why one network call inside a loop dominates any amount of CPU work.' },
          ],
          see: [{ story: 'napkin-math', step: 9 }, { story: 'latency-throughput', step: 6 }],
          lessons: ['b1-cs-memory-latency'],
        },
        {
          title: 'Load and tails',
          blocks: [
            {
              kind: 'numbers',
              items: [
                { value: '50–70%', label: 'Target peak utilisation' },
                { value: '5×', label: 'Time at 80% busy vs idle (simple queue model)' },
                { value: '63%', label: 'Pages that hit a p99-slow call with 100 calls' },
                { value: '3 RTT', label: 'Fresh HTTPS request before server work (TCP + TLS 1.3 + request)' },
                { value: '1 RTT', label: 'Same request on a reused connection' },
                { value: 'L = λW', label: 'In flight = rate × time in system' },
              ],
            },
          ],
          see: [{ story: 'latency-throughput', step: 2 }, { story: 'latency-throughput', step: 8 }],
          lessons: ['b1-est-latency-throughput'],
        },
      ],
    },
    {
      title: 'If you see this',
      cards: [
        {
          title: 'Symptom → likely cause → what to do',
          blocks: [
            {
              kind: 'symptoms',
              rows: [
                { see: 'p50 is flat but p99 jumped', likely: 'One slow dependency, lock contention, GC pauses or queueing near saturation', act: 'Break p99 down per dependency in traces; check utilisation and pool wait times' },
                { see: 'A 10% traffic rise doubled latency', likely: 'You crossed the knee: utilisation above ~80%', act: 'Add capacity or shed load; plan peaks at 50–70%' },
                { see: 'First request slow, later ones fast', likely: 'Cold DNS, handshakes, connection pools or caches', act: 'Keep-alive, warm pools at start-up, readiness only after warm-up' },
                { see: 'Far-away users slow, server time unchanged', likely: 'Round trips × distance', act: 'CDN or a nearer region; fewer round trips (TLS 1.3, HTTP/2 or 3, bundling)' },
                { see: 'Thousands of short connections, high TLS CPU', likely: 'New `http.Client` per call, or bodies not drained and closed', act: 'One shared client; drain and close bodies; raise `MaxIdleConnsPerHost`' },
                { see: 'Throughput flat while CPU is low', likely: 'Waiting on something capped: DB pool, a lock, an upstream', act: 'Little’s Law: check in-flight vs the cap; read `db.Stats()` `WaitCount` and `WaitDuration`' },
                { see: 'Dashboards green, users complain', likely: 'Averages hide the tail', act: 'Alert on percentiles from histograms, per endpoint' },
                { see: 'Each backend is fast, the page is slow', likely: 'Fan-out: many calls multiply the chance of a slow one', act: 'Fewer calls, parallel with one deadline, hedge the slowest' },
                { see: 'One endpoint slow right after a deploy', likely: 'A new query without a usable index', act: '`EXPLAIN ANALYZE` it; add the index; roll back first if users hurt' },
                { see: 'Disk or bill grows far faster than planned', likely: 'Forgot replicas, indexes, logs, or bits vs bytes', act: 'Redo the napkin with × copies, × overhead and units on every line' },
              ],
            },
          ],
          see: [{ story: 'request-journey', step: 7 }, { story: 'latency-throughput', step: 2 }, { story: 'napkin-math', step: 8 }],
          lessons: ['b5-perf-bottlenecks', 'b3-exec-explain', 'l7-perf-monitoring'],
        },
      ],
    },
  ],
}
