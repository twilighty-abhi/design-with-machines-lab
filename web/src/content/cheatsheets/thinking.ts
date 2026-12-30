/**
 * How to think cheatsheet: the methods that work on any system (find the bottleneck, break
 * every part on purpose, name the trade-off) plus the mental models at a glance.
 */
import type { Cheatsheet } from '../../types/cheatsheet.ts'

export const cheatsheet: Cheatsheet = {
  part: 'thinking',
  title: 'How to think',
  blurb: 'Methods that work on any system, whatever the technology: measure before you fix, break every box and arrow on purpose, and say out loud what each choice costs. Use this page before a design review, during an incident, or when you are stuck.',
  sections: [
    {
      title: 'Finding the Bottleneck',
      story: 'think-bottleneck',
      cards: [
        {
          title: 'The loop',
          blocks: [
            {
              kind: 'steps',
              items: [
                '**State the symptom in numbers:** "p99 of `/checkout` went from 180 ms to 2 s at 600 req/s", not "it is slow".',
                '**Draw the path** one request takes: client, load balancer, service, pool, database, cache, upstreams.',
                '**Measure every resource on the path** for utilisation, saturation (a queue or wait) and errors.',
                '**Pick the one constraint:** the resource that is full or has work waiting in front of it.',
                '**Relieve it** with the cheapest change that works: a cap, an index, a cache, more instances.',
                '**Measure again.** The bottleneck has moved. Stop when the numbers meet the goal.',
              ],
            },
            { kind: 'tip', text: 'A system has one constraint at a time. Speeding up anything else changes nothing the user can feel.' },
          ],
          see: [{ story: 'think-bottleneck', step: 2 }, { story: 'think-bottleneck', step: 9 }, { story: 'go-goroutines-under-load', step: 6 }],
          lessons: ['b5-perf-bottlenecks', 'l6-optimization-workflow'],
        },
        {
          title: 'USE for resources, RED for services',
          blocks: [
            {
              kind: 'table',
              head: ['Method', 'Apply to', 'Measure'],
              rows: [
                ['USE', 'CPU, memory, disk, network, pools, locks', '**U**tilisation (% busy), **S**aturation (queue, wait), **E**rrors'],
                ['RED', 'Every service and endpoint', '**R**ate (req/s), **E**rrors (%), **D**uration (latency percentiles)'],
              ],
            },
            {
              kind: 'table',
              head: ['Resource in a Go service', 'Full looks like', 'Where to look'],
              rows: [
                ['CPU', 'Near 100%, or container CPU throttling', 'CPU profile (`pprof`), throttling metrics'],
                ['Memory', 'Heap near the limit, GC using a lot of CPU, OOM kills', 'Heap profile, `GODEBUG=gctrace=1`'],
                ['DB connection pool', 'All connections in use, callers waiting', '`db.Stats()`: `InUse`, `WaitCount`, `WaitDuration`'],
                ['Goroutines', 'Count climbing and never coming down', 'Goroutine profile: where are they blocked?'],
                ['Locks', 'Low CPU, high latency, many goroutines waiting on one mutex', 'Mutex and block profiles'],
                ['Upstream', 'Its latency rises first, then yours', 'Traces: span durations per dependency'],
              ],
            },
          ],
          see: [{ story: 'think-bottleneck', step: 2 }, { story: 'think-bottleneck', step: 3 }, { story: 'observability', step: 2 }],
          lessons: ['b7-rel-observability-slos', 'l6-pprof-tool', 'l7-metrics-types'],
        },
        {
          title: 'Amdahl: why fixing the wrong part fails',
          blocks: [
            { kind: 'list', items: ['If a part takes a fraction **p** of the time and you make it **s** times faster, the whole gets 1 ÷ ((1 − p) + p ÷ s) faster.', 'A part that is 20% of the time can give at most 1.25×, even if you make it free.', 'If 90% of a request is the database, faster JSON encoding is noise.'] },
            { kind: 'numbers', items: [{ value: '1.25×', label: 'Best case for removing 20% of the time' }, { value: '2×', label: 'Best case for removing 50%' }, { value: '10×', label: 'Best case for removing 90%' }] },
            { kind: 'warn', text: 'Fix the constraint, not the thing you already know how to fix. Every optimisation adds code you must keep forever.' },
          ],
          see: [{ story: 'think-bottleneck', step: 8 }, { story: 'request-journey', step: 4 }],
          lessons: ['l6-cpu-profiling', 'l6-optimization-workflow'],
        },
        {
          title: 'Questions that settle it',
          blocks: [
            {
              kind: 'list',
              items: [
                'What is at 100%, or has a line of work waiting in front of it?',
                'Does latency grow with load (saturation) or stay flat (a fixed cost, like distance)?',
                'If I doubled this resource, would throughput double? If not, it is not the constraint.',
                'Is the CPU low while latency is high? Then something is **waiting**: a pool, a lock, an upstream.',
                'What changed just before it got worse? A deploy, a traffic shape, a config, a dependency?',
              ],
            },
            { kind: 'tip', text: 'Little’s Law is the quickest cross-check: in-flight = rate × latency. If in-flight sits exactly at a cap (pool size, semaphore), that cap is the bottleneck.' },
          ],
          see: [{ story: 'think-bottleneck', step: 4 }, { story: 'think-bottleneck', step: 5 }, { story: 'latency-throughput', step: 2 }],
          lessons: ['l7-perf-monitoring', 'b5-perf-load-testing'],
        },
      ],
    },
    {
      title: 'What Happens When It Fails?',
      story: 'think-failure-modes',
      cards: [
        {
          title: 'Walk every box and arrow',
          blocks: [
            {
              kind: 'steps',
              items: [
                'List every box (process, store, queue) and every arrow (call, message, replication).',
                'For each one, ask the six questions below: crash, slow, wrong, split, twice, flooded.',
                'Decide the behaviour **before** it happens: fail fast, degrade, retry, queue, or page a human.',
                'Decide how you will **know**: which metric or alert fires, and who gets woken up.',
                'Prove it: kill it in staging or in a game day, and watch what users would see.',
              ],
            },
            { kind: 'tip', text: 'Arrows fail more often than boxes. Every arrow needs a timeout, a plan for "no answer", and an answer to "is it safe to send twice?"' },
          ],
          see: [{ story: 'think-failure-modes', step: 0 }, { story: 'think-failure-modes', step: 1 }, { story: 'redundancy-failover', step: 0 }],
          lessons: ['b4-fund-failure-models', 'l7-distributed-failure'],
        },
        {
          title: 'Six ways a part fails',
          blocks: [
            {
              kind: 'table',
              head: ['Failure', 'Looks like', 'Default defence'],
              rows: [
                ['Crash', 'Connection refused, 5xx, a missing heartbeat', 'Redundancy, health checks, automatic failover'],
                ['Slow', 'Timeouts, goroutines and connections piling up', 'Deadlines, circuit breaker, bulkheads (the worst failure: it looks alive)'],
                ['Wrong', 'Bad data, the same bug in every copy', 'Validation, canary releases, backups and point-in-time restore'],
                ['Split', 'Nodes cannot see each other, two leaders', 'Majority quorums, fencing tokens, a CP or AP choice per operation'],
                ['Twice', 'A retry or redelivery runs the action again', 'Idempotency keys, unique constraints, dedupe tables'],
                ['Flooded', 'More work than capacity; queues grow', 'Rate limits, load shedding, backpressure, autoscaling'],
              ],
            },
          ],
          see: [{ story: 'think-failure-modes', step: 2 }, { story: 'think-failure-modes', step: 6 }, { story: 'timeouts-retries', step: 6 }],
          lessons: ['b7-rel-resilience-patterns', 'b4-fund-failure-models'],
        },
        {
          title: 'A failure table for one service',
          blocks: [
            {
              kind: 'table',
              head: ['Part', 'Failure', 'User sees', 'We detect by', 'We respond by'],
              rows: [
                ['DB primary', 'Crashes', 'Writes fail for ~30 s', 'Health check, error rate', 'Promote a replica; app retries idempotent writes'],
                ['Payment API', 'Slow (5 s)', 'Checkout hangs', 'p99 of the payment span', '2 s timeout, breaker opens, "try again shortly"'],
                ['Cache', 'Emptied', 'Slower pages; DB load spike', 'Hit rate drops', 'Single-flight, warm-up, DB has headroom'],
                ['Queue worker', 'Dies mid-job', 'Email arrives late', 'Queue age alert', 'Ack after work; redelivery; idempotent handler'],
                ['New release', 'Bug in every pod', 'Errors for everyone', 'Canary error rate', 'Automatic rollback'],
              ],
            },
            { kind: 'tip', text: 'Fill one row per part in a design doc. Any empty "detect by" cell is an outage nobody will notice until users tell you.' },
          ],
          see: [{ story: 'think-failure-modes', step: 9 }, { story: 'replication', step: 6 }, { story: 'caching', step: 7 }],
          lessons: ['b7-res-redundancy-failover', 'b7-res-bulkheads-degradation', 'b7-obs-alerting'],
        },
        {
          title: 'Blast radius and the pre-mortem',
          blocks: [
            {
              kind: 'list',
              items: [
                '**Pre-mortem:** "It is six months from now and this design caused an outage. What happened?" Everyone writes answers before anyone talks.',
                '**Blast radius:** how many users does one fault touch? Shrink it with zones, cells, per-tenant limits and feature flags.',
                '**Shared fate:** two copies on one rack, one region or one config push are one copy.',
                '**Retries multiply:** 3 layers each trying 3 times is up to 27 calls for one click. Retry at one layer, with a budget.',
              ],
            },
            { kind: 'warn', text: 'A spare you have never failed over to is a hope, not a spare. Test failover on a schedule.' },
          ],
          see: [{ story: 'think-failure-modes', step: 4 }, { story: 'think-failure-modes', step: 8 }, { story: 'timeouts-retries', step: 3 }],
          lessons: ['b7-chaos-engineering', 'b7-chaos-game-days', 'b7-ops-incident-response'],
        },
      ],
    },
    {
      title: 'Naming the Trade-off',
      story: 'think-tradeoffs',
      cards: [
        {
          title: 'Common pairs',
          blocks: [
            {
              kind: 'table',
              head: ['You gain', 'You pay with', 'Typical move'],
              rows: [
                ['Lower read latency', 'Stale data, invalidation work', 'A cache with a TTL'],
                ['Strong consistency', 'Write latency, less availability during a split', 'Synchronous replication, a single leader'],
                ['Higher availability', 'Money and operational complexity', 'More copies, more zones or regions'],
                ['Faster reads', 'Slower writes, more storage', 'Indexes, denormalised copies'],
                ['Higher throughput', 'Higher per-item latency', 'Batching, queues'],
                ['Independent deploys and scaling', 'Network calls, harder debugging', 'Splitting into services'],
                ['Simplicity today', 'A rewrite if you outgrow it', 'One box, one database'],
              ],
            },
            { kind: 'tip', text: 'If you cannot name what an option costs, you have not understood it yet. Every row above has a cost column for a reason.' },
          ],
          see: [{ story: 'think-tradeoffs', step: 3 }, { story: 'caching', step: 3 }, { story: 'indexes', step: 4 }],
          lessons: ['b2-found-quality-attributes', 'b8-critique-design-review'],
        },
        {
          title: 'Say it in one sentence',
          blocks: [
            {
              kind: 'steps',
              items: [
                '"We choose **X**…"',
                '"…which gives us **A** (the property we need most)…"',
                '"…at the cost of **B** (what gets worse)."',
                '"B is acceptable because **C** (a number or a fact about users)."',
                '"We will revisit if **D** (the signal that would change our mind)."',
              ],
            },
            { kind: 'tip', text: 'Example: "We cache feeds for 30 s, which cuts DB reads 20×, at the cost of posts showing up to 30 s late; users accept that; we revisit if support tickets about missing posts appear."' },
          ],
          see: [{ story: 'think-tradeoffs', step: 1 }, { story: 'think-tradeoffs', step: 2 }, { story: 'cap-consistency', step: 7 }],
          lessons: ['b8-method-communicating', 'b2-doc-adrs'],
        },
        {
          title: 'One-way and two-way doors',
          blocks: [
            {
              kind: 'table',
              head: ['Decision', 'Door', 'How careful'],
              rows: [
                ['Data model, shard key, ID format', 'One-way: data outlives code', 'Write it down, review it, prototype'],
                ['Public API shape', 'One-way once clients depend on it', 'Design for additive change; version it'],
                ['Cache TTL, instance count, pool size', 'Two-way', 'Pick a sensible value, measure, adjust'],
                ['A library behind your own interface', 'Two-way', 'Decide fast'],
                ['A feature behind a flag', 'Two-way', 'Ship it dark, turn it on gradually'],
              ],
            },
            { kind: 'tip', text: 'Turn one-way doors into two-way ones: interfaces at boundaries, feature flags, expand-then-contract migrations.' },
          ],
          see: [{ story: 'think-tradeoffs', step: 8 }, { story: 'sharding', step: 4 }, { story: 'cicd-deployments', step: 8 }],
          lessons: ['b2-api-versioning-evolution', 'b3-schema-migrations'],
        },
        {
          title: 'An ADR in five headings',
          blocks: [
            {
              kind: 'steps',
              items: [
                '**Context:** the problem and the numbers that matter.',
                '**Options:** at least two, plus "do nothing".',
                '**Decision:** the one sentence above.',
                '**Consequences:** what gets better and what gets worse, honestly.',
                '**Revisit when:** the measurable signal that reopens it.',
              ],
            },
            { kind: 'warn', text: 'An ADR that lists no downsides is a sales pitch. Reviewers should ask "what does this cost?" first.' },
          ],
          see: [{ story: 'think-tradeoffs', step: 9 }, { story: 'hld-lld', step: 11 }],
          lessons: ['b2-doc-adrs', 'b2-doc-c4-diagrams'],
        },
      ],
    },
    {
      title: 'Mental models at a glance',
      cards: [
        {
          title: 'Seeing the system',
          blocks: [
            {
              kind: 'table',
              head: ['Model', 'Ask', 'See it in'],
              rows: [
                ['Follow one request', 'What happens to one request, hop by hop?', 'How a Request Travels'],
                ['Where does the state live?', 'If this box dies, what is lost?', 'Stateless Services'],
                ['Find the bottleneck', 'Which resource runs out first?', 'Goroutines Under Load'],
                ['Everything is a queue', 'Where does work wait, and how long is the line?', 'Channels as Queues'],
                ['Reads and writes shape the design', 'How many reads per write?', 'Caching'],
                ['Boundaries and contracts', 'What does each side promise the other?', 'HLD & LLD'],
                ['Data outlives code', 'Will this shape still make sense in five years?', 'SQL vs NoSQL'],
              ],
            },
          ],
          see: [{ story: 'request-journey', step: 0 }, { story: 'stateless-services', step: 4 }, { story: 'go-channels-backpressure', step: 4 }],
          lessons: ['b1-web-url-to-page', 'b2-ops-stateless-disposable'],
        },
        {
          title: 'Numbers',
          blocks: [
            {
              kind: 'table',
              head: ['Model', 'Ask', 'See it in'],
              rows: [
                ['Estimate before you build', 'How many per second, how many bytes?', 'Napkin Math'],
                ['Start from the physics', 'What floor do distance and hardware set?', 'Latency & Throughput'],
                ['Percentiles, not averages', 'What does the slowest 1% see?', 'Latency & Throughput'],
                ['Measure before you optimise', 'Where does the time actually go?', 'How a Request Travels'],
              ],
            },
          ],
          see: [{ story: 'napkin-math', step: 1 }, { story: 'latency-throughput', step: 6 }, { story: 'latency-throughput', step: 3 }],
          lessons: ['b1-est-back-of-envelope', 'l6-optimization-workflow'],
        },
        {
          title: 'Failure',
          blocks: [
            {
              kind: 'table',
              head: ['Model', 'Ask', 'See it in'],
              rows: [
                ['Ask what happens when it fails', 'What does the user see when this breaks?', 'Redundancy & Failover'],
                ['Limit the blast radius', 'How many users does one fault touch?', 'Redundancy & Failover'],
                ['Assume it happens twice', 'Is it safe if this runs again?', 'Timeouts & Retries'],
                ['Clocks lie', 'Does correctness depend on two clocks agreeing?', 'Unique IDs at Scale'],
                ['Think like an attacker', 'What if the caller lies about who they are or what they own?', 'Authorization'],
              ],
            },
          ],
          see: [{ story: 'timeouts-retries', step: 8 }, { story: 'unique-ids', step: 8 }, { story: 'authorization', step: 3 }],
          lessons: ['b4-fund-failure-models', 'b4-dist-sagas-idempotency', 'b4-fund-time-clocks'],
        },
        {
          title: 'Decisions',
          blocks: [
            {
              kind: 'table',
              head: ['Model', 'Ask', 'See it in'],
              rows: [
                ['Name what you give up', 'What gets worse if I choose this?', 'CAP & Consistency'],
                ['Name the invariant', 'What must never be false, even under concurrency?', 'Transactions & Isolation'],
                ['Coordination is expensive', 'Who has to agree before this completes?', 'Consensus & Leaders'],
                ['Simplest thing, then evolve on signals', 'What is the simplest design that meets today’s numbers?', 'Vertical vs Horizontal'],
                ['One-way and two-way doors', 'How hard is this to undo?', 'CI/CD & Deployments'],
                ['Shorten the feedback loop', 'How soon will I learn I was wrong?', 'CI/CD & Deployments'],
              ],
            },
          ],
          see: [{ story: 'transactions-isolation', step: 1 }, { story: 'consensus-leaders', step: 2 }, { story: 'scale-up-out', step: 2 }],
          lessons: ['b2-doc-adrs', 'b2-found-quality-attributes'],
        },
        {
          title: 'Go',
          blocks: [
            {
              kind: 'table',
              head: ['Model', 'Ask', 'See it in'],
              rows: [
                ['Run the code in your head', 'What is each goroutine doing, line by line?', 'One Request Through net/http'],
                ['Every resource has one owner', 'Who closes this channel, body or connection?', 'Channels as Queues'],
                ['Share memory by communicating', 'Could a channel hand this over instead of a lock guarding it?', 'Channels as Queues'],
                ['Errors are values', 'What should the caller do with this error?', 'Deadlines with context'],
                ['Small interfaces, concrete types', 'What is the smallest method set the caller needs?', 'HLD & LLD'],
                ['Make the zero value useful', 'Does `var x T` work without a constructor?', 'Go lessons on structs'],
              ],
            },
          ],
          see: [{ story: 'go-request-lifecycle', step: 2 }, { story: 'go-channels-backpressure', step: 9 }, { story: 'hld-lld', step: 9 }],
          lessons: ['l4-csp-philosophy', 'l4-channels-ownership', 'l2-errors'],
        },
        {
          title: 'Learning',
          blocks: [
            {
              kind: 'table',
              head: ['Model', 'Ask', 'Use it when'],
              rows: [
                ['Predict, then check', 'What do I expect before I run it?', 'Every story step with a prediction prompt'],
                ['Change one thing', 'Did I change only one variable between runs?', 'Benchmarks, load tests, debugging'],
                ['Explain it simply', 'Can I explain it to a newcomer in three sentences?', 'After each story’s recap'],
              ],
            },
            { kind: 'tip', text: 'Write the prediction down. A wrong guess you wrote down teaches more than a right answer you only read.' },
          ],
          see: [{ story: 'think-bottleneck', step: 2 }, { story: 'think-bottleneck', step: 9 }],
          lessons: ['l3-benchmarks-compare', 'l3-testing-basics'],
        },
      ],
    },
    {
      title: 'Six questions before any design',
      cards: [
        {
          title: 'Ask these first',
          blocks: [
            {
              kind: 'table',
              head: ['Question', 'Why it matters'],
              rows: [
                ['What must it do, and for whom?', 'Keeps scope to the two or three flows that matter'],
                ['How much: users, requests, bytes, growth?', 'Decides one box or many, before anyone draws boxes'],
                ['How many reads per write?', 'Read-heavy wants caches and replicas; write-heavy wants queues and partitions'],
                ['What may be late or stale, and by how much?', 'Every second of allowed staleness buys caches and async copies'],
                ['What must never be wrong?', 'Money, stock, permissions: these get transactions and a single source of truth'],
                ['What breaks first, and what happens then?', 'Points the deep dive at the real risk'],
              ],
            },
          ],
          see: [{ story: 'hld-lld', step: 0 }, { story: 'hld-lld', step: 1 }],
          lessons: ['b8-sd-method', 'b8-method-estimation-drills'],
        },
        {
          title: 'From answers to shapes',
          blocks: [
            {
              kind: 'table',
              head: ['If the answer is…', 'Lean towards'],
              rows: [
                ['100 reads per write', 'Cache-aside, read replicas, a CDN for static bytes'],
                ['Writes dominate', 'Append-friendly storage, batching, partition by the write key'],
                ['A few seconds stale is fine', 'Async replication, TTL caches, events'],
                ['Never wrong (balances, seats)', 'One transactional store, constraints, idempotency keys'],
                ['Spiky traffic', 'A queue in front of the work, autoscaling, rate limits'],
                ['Users on every continent', 'Edge caching, regional reads, careful about cross-region writes'],
              ],
            },
          ],
          see: [{ story: 'caching', step: 1 }, { story: 'message-queues', step: 1 }, { story: 'transactions-isolation', step: 3 }],
          lessons: ['b5-scale-caching', 'b5-scale-queues-backpressure'],
        },
        {
          title: 'A design session, in order',
          blocks: [
            {
              kind: 'steps',
              items: [
                'Requirements: the core flows and the non-functional targets (latency, availability, durability).',
                'Numbers: the napkin estimate.',
                'API and data model: the contracts and what is stored where.',
                'The simplest draft that meets the numbers.',
                'Deep dive on the bottleneck the numbers point at.',
                'Failures: walk every box and arrow.',
                'Trade-offs: say what you gave up and when you would revisit.',
              ],
            },
          ],
          see: [{ story: 'hld-lld', step: 11 }, { story: 'design-news-feed', step: 1 }],
          lessons: ['b8-sd-method', 'b8-method-communicating'],
        },
      ],
    },
    {
      title: 'Numbers to remember',
      cards: [
        {
          title: 'Availability: the nines',
          blocks: [
            {
              kind: 'table',
              head: ['Availability', 'Down per year', 'Down per 30 days'],
              rows: [
                ['99%', '~3.7 days', '~7.2 hours'],
                ['99.9%', '~8.8 hours', '~43 minutes'],
                ['99.95%', '~4.4 hours', '~22 minutes'],
                ['99.99%', '~53 minutes', '~4.3 minutes'],
                ['99.999%', '~5 minutes', '~26 seconds'],
              ],
            },
            { kind: 'list', items: ['**In series**, availabilities multiply: two 99.9% parts give ~99.8%.', '**In parallel** (independent copies), failure chances multiply: two 99% copies give ~99.99%.'] },
          ],
          see: [{ story: 'redundancy-failover', step: 1 }],
          lessons: ['b7-ops-error-budgets', 'l7-reliability-slos'],
        },
        {
          title: 'Rules of thumb',
          blocks: [
            {
              kind: 'numbers',
              items: [
                { value: '1.25×', label: 'Most you gain by removing a part that takes 20% of the time' },
                { value: '27×', label: '3 layers × 3 attempts each: worst-case calls for one click' },
                { value: '5×', label: 'Latency at 80% utilisation vs idle (simple queue model)' },
                { value: '50–70%', label: 'Peak utilisation to plan for' },
                { value: '2–3×', label: 'Peak traffic over the daily average (order of magnitude)' },
                { value: '~63%', label: 'Requests touching 100 backends that hit at least one p99' },
              ],
            },
          ],
          see: [{ story: 'timeouts-retries', step: 3 }, { story: 'latency-throughput', step: 8 }],
          lessons: ['b5-perf-capacity-planning'],
        },
      ],
    },
    {
      title: 'If you see this',
      cards: [
        {
          title: 'Smells in a design or an investigation',
          blocks: [
            {
              kind: 'symptoms',
              rows: [
                { see: '"Let’s add a cache" before anyone measured', likely: 'A fix chosen before the diagnosis', act: 'Find the bottleneck first: USE per resource, RED per service' },
                { see: 'A design with boxes but no numbers', likely: 'Estimate skipped', act: 'Napkin math: per second, peak, bytes, in flight' },
                { see: 'Every box has a spare, no arrow has a timeout', likely: 'Only crashes were considered', act: 'Walk each arrow through crash, slow, wrong, split, twice, flooded' },
                { see: '"Eventually consistent is fine" for money or stock', likely: 'The invariant was never named', act: 'Write the invariant; give it a transaction or a single owner' },
                { see: 'Retries at every layer', likely: 'Retry amplification waiting to happen', act: 'Retry at one layer, with backoff, jitter, a budget and idempotency' },
                { see: 'An optimisation shipped, latency did not move', likely: 'It was not the bottleneck (Amdahl)', act: 'Profile, then fix the biggest slice' },
                { see: 'A debate that will not end', likely: 'Trade-offs unnamed, or a two-way door treated as one-way', act: 'Write the one-sentence trade-off; if reversible, pick and measure' },
                { see: 'Averages look fine, users still complain', likely: 'The tail is hidden', act: 'Look at p99 and p99.9 per endpoint' },
                { see: 'It worked in staging, failed in production', likely: 'Different scale or data, or many changes at once', act: 'Change one thing at a time; load test with realistic data' },
                { see: 'Flaky test, intermittent wrong value', likely: 'Shared state with no single owner', act: 'One owner per resource; run with `-race`' },
                { see: 'Microservices for a three-person team', likely: 'Complexity before any signal asked for it', act: 'Simplest thing first: a modular monolith, split on evidence' },
                { see: 'A post-mortem that names a person', likely: 'The system that allowed the mistake is unexamined', act: 'Ask why the system made the mistake easy; fix that' },
              ],
            },
          ],
          see: [{ story: 'observability', step: 8 }, { story: 'timeouts-retries', step: 5 }, { story: 'monolith-microservices', step: 9 }],
          lessons: ['l7-postmortems', 'b8-critique-design-review', 'l4-race-detector'],
        },
      ],
    },
  ],
}
