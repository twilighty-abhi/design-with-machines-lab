import type { Lesson } from '../../../../types/content.ts'
import { md } from '../b2/md.ts'

export const lesson: Lesson = {
  id: 'b8-critique-design-review',
  moduleId: 'b8-m6-critique',
  title: 'Reviewing a design',
  minutes: 16,
  glossary: ['sd-spof', 'sd-retry-storm', 'sd-stride', 'sd-data-flow-diagram'],
  objectives: [
    'Run a checklist-driven review: requirements fit, single points of failure, hot spots, consistency gaps, retries and timeouts, security, operability and cost',
    'Trace request paths to find failure domains and retry amplification',
    'Separate structural findings a tool can catch from semantic ones only a reviewer can',
    'Write findings that state the risk, the evidence and a proportionate fix',
  ],
  skills: ['system-design', 'architecture', 'reliability'],
  intro: md(
    "Drawing a design is half the job; the other half is finding what's wrong with it before production does. A **design review** is a structured attempt to break a design on paper: where does it fall over, what does it get wrong under load, what happens when a dependency is slow, who can do what they shouldn't, and what will it cost?",
    "Good reviews are not vibes (\"I'd use Kafka\"). They follow a **checklist**, trace concrete request paths, tie every finding to a requirement or a number, and propose a fix proportionate to the risk. This lesson gives you that checklist, two designs with **planted flaws** to practise on, a corrected reference, and a Go program that automates the structural part of the review (single points of failure, sync cycles, missing timeouts, retry amplification) so you can spend your attention on the parts tools can't see.",
  ),
  analogy: md(
    "A building inspector doesn't admire the facade. They walk a checklist (exits, wiring, load-bearing walls, fire doors), follow the paths people take in an emergency, and write each issue with its location, the rule it breaks and what fixes it. Some checks are mechanical (is there a second exit?); others need judgment (will this floor hold a library?). A design review is the same: some findings a linter can produce, the important ones need a person who understands the load and the business.",
  ),
  visual: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Planted flaws #1: a checkout system with structural problems (review it before reading the findings)',
        design: {
          nodes: [
            { id: 'client', kind: 'client', label: 'Web shop', x: 80, y: 300 },
            { id: 'api', kind: 'go-service', label: 'Shop API', x: 330, y: 300 },
            { id: 'inv', kind: 'microservice', label: 'Inventory', x: 600, y: 160, replicas: 2 },
            { id: 'pg', kind: 'postgres', label: 'Orders DB', x: 600, y: 330 },
            { id: 'cart', kind: 'redis', label: 'Cart cache', x: 330, y: 110 },
            { id: 'blob', kind: 'object-storage', label: 'Product images', x: 330, y: 500 },
            { id: 'psp', kind: 'external-api', label: 'Payment provider', x: 850, y: 300 },
            { id: 'mail', kind: 'worker', label: 'Email sender', x: 600, y: 500 },
          ],
          edges: [
            { id: 'c-api', from: 'client', to: 'api', protocol: 'http' },
            { id: 'c-cart', from: 'client', to: 'cart', protocol: 'redis' },
            { id: 'c-blob', from: 'client', to: 'blob', protocol: 's3' },
            { id: 'api-inv', from: 'api', to: 'inv', protocol: 'grpc', label: 'reserve stock' },
            { id: 'inv-api', from: 'inv', to: 'api', protocol: 'grpc', label: 'is order still open?' },
            { id: 'api-pg', from: 'api', to: 'pg', protocol: 'sql' },
            { id: 'inv-pg', from: 'inv', to: 'pg', protocol: 'sql' },
            { id: 'api-psp', from: 'api', to: 'psp', protocol: 'https', label: 'charge card' },
            { id: 'api-mail', from: 'api', to: 'mail', protocol: 'http', label: 'send receipt' },
          ],
        },
      },
    },
    caption: md(
      "**These flaws are deliberate: the validator panel will light up.** First write your own list, then compare. Structural problems: the browser talks to Redis directly; the API is a single instance with no load balancer; traffic from the browser is plain HTTP; the Orders DB has no replica; `Shop API ⇄ Inventory` is a synchronous call cycle; the payment provider is called synchronously with no timeout; images are served straight from the bucket with no CDN; the email worker is called synchronously instead of fed by a queue; nothing is monitored. Count how many you found before looking. The corrected design is in the architecture section below.",
    ),
  },
  moreVisuals: [
    {
      spec: {
        kind: 'arch',
        props: {
          title: 'Planted flaws #2: structurally tidy, still wrong (the validator cannot see these)',
          design: {
            nodes: [
              { id: 'client', kind: 'client', label: 'Mobile app (retries 3x)', x: 80, y: 280 },
              { id: 'lb', kind: 'load-balancer', label: 'Load balancer', x: 250, y: 280, replicas: 2 },
              { id: 'api', kind: 'go-service', label: 'Posts API (retries 3x)', x: 450, y: 280, replicas: 4, config: { likes: 'INCR likes:{postId}', publish: 'write DB, then publish event' } },
              { id: 'redis', kind: 'redis', label: 'Like counters', x: 700, y: 110, replicas: 2, config: { role: 'counter (one key per post)' } },
              { id: 'pg', kind: 'postgres', label: 'Posts DB', x: 700, y: 280, replicas: 2 },
              { id: 'bus', kind: 'kafka', label: 'Post events', x: 450, y: 480, replicas: 3 },
              { id: 'indexer', kind: 'worker', label: 'Search indexer', x: 700, y: 480, replicas: 2 },
              { id: 'search', kind: 'search', label: 'Search index', x: 900, y: 480, replicas: 3 },
              { id: 'mon', kind: 'monitoring', label: 'Metrics', x: 250, y: 500 },
            ],
            edges: [
              { id: 'c-lb', from: 'client', to: 'lb', protocol: 'https' },
              { id: 'lb-api', from: 'lb', to: 'api', protocol: 'http' },
              { id: 'api-redis', from: 'api', to: 'redis', protocol: 'redis' },
              { id: 'api-pg', from: 'api', to: 'pg', protocol: 'sql' },
              { id: 'api-bus', from: 'api', to: 'bus', protocol: 'kafka', async: true },
              { id: 'bus-idx', from: 'bus', to: 'indexer', protocol: 'kafka', async: true },
              { id: 'idx-search', from: 'indexer', to: 'search', protocol: 'http' },
              { id: 'api-mon', from: 'api', to: 'mon', protocol: 'otlp', async: true },
              { id: 'idx-mon', from: 'indexer', to: 'mon', protocol: 'otlp', async: true },
            ],
          },
        },
      },
      caption: md(
        "The validator finds little here, and that's the point: the remaining flaws are **semantic**, visible only from the config and the requirements. (1) **Hot key**: one Redis key per post means a viral post sends all its likes to a single shard; shard the counter or aggregate in memory and flush. (2) **Dual write**: \"write DB, then publish event\" loses the event if the process dies in between, so search silently misses posts; use a transactional outbox. (3) **Retry amplification**: the app retries 3× and the API retries 3×, so a struggling database can receive 9× the load exactly when it is weakest; retry at one layer, with backoff and a budget. (4) **Unanswered requirement**: is \"like count may be a few seconds stale\" acceptable? The diagram can't say; the review must ask.",
      ),
    },
  ],
  internals: md(
    "### The review checklist",
    "Run through these in order; each can produce findings.",
    "1. **Requirements fit.** Does each functional requirement have a path through the diagram? Do the non-functional targets (latency, availability, durability, consistency) have a mechanism behind them, or only a hope? Are the estimates there, and do the components match them (no sharding for 30 writes/s; no single node for 50K writes/s)?\n2. **Single points of failure.** For every component on a request path: what happens if it dies? Count replicas, but also shared dependencies (one AZ, one DNS provider, one secret store).\n3. **Hot spots.** Which key, partition, shard or row gets disproportionate traffic: celebrity accounts, viral posts, the current minute's time bucket, a global counter?\n4. **Consistency gaps.** Dual writes (DB + broker, DB + cache) without an outbox or CDC; reads from replicas right after a write; caches with no invalidation story; operations that must be atomic but span services.\n5. **Timeouts, retries and overload.** Every remote call needs a timeout; retries only for idempotent operations, at one layer, with backoff, jitter and a budget; what sheds load when demand exceeds capacity?\n6. **Security.** Authentication at the edge, authorization per resource, encryption in transit, secrets out of code, least privilege between services, abuse and rate limits. A STRIDE pass on the trust boundaries catches the rest.\n7. **Operability.** Metrics, logs, traces; alerts on SLO burn; safe deploys and rollbacks; backups that have been restored at least once.\n8. **Cost.** The two or three line items that dominate (egress, storage, a managed database tier) and how they grow with load.",
    "### Trace paths, not boxes",
    "The most effective technique is to **walk concrete requests** through the diagram: the hot read path, the write path, and one failure (\"the database primary fails over during checkout\"). For each hop ask: what is the timeout, who retries, what is the fallback, what if this hop is slow rather than down? Slow is worse than down: a dead dependency fails fast, a slow one holds connections and goroutines until callers run out.",
    "### Retry amplification",
    "Retries multiply across layers. If the client tries 3 times, the gateway 2, the service 3 and the database driver 2, a failing database can see **3 × 2 × 3 × 2 = 36** attempts for a single user action, exactly when it is least able to cope. The rule of thumb from the B7 resilience lesson: retry at one layer (usually closest to the caller that knows whether the operation is idempotent), use backoff with jitter, and cap retries with a budget.",
    "### Writing findings",
    "A useful finding has four parts: **risk** (\"checkout fails for all users if the orders DB host fails\"), **evidence** (\"single Postgres node, no replica in the diagram\"), **severity** tied to the requirements (\"availability target is 99.9%; failover by restore takes hours\"), and a **proportionate fix** (\"add a streaming replica with automated failover; test it quarterly\"). Rank findings; a review that lists 40 issues with equal weight gets none of them fixed.",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Corrected checkout design (planted flaws #1 fixed)',
        design: {
          nodes: [
            { id: 'client', kind: 'client', label: 'Web shop', x: 80, y: 300 },
            { id: 'cdn', kind: 'cdn', label: 'CDN (images, static)', x: 240, y: 120 },
            { id: 'blob', kind: 'object-storage', label: 'Product images', x: 460, y: 80 },
            { id: 'lb', kind: 'load-balancer', label: 'Load balancer (TLS)', x: 240, y: 330, replicas: 2 },
            { id: 'api', kind: 'go-service', label: 'Checkout API (owns orders + stock)', x: 460, y: 330, replicas: 3 },
            { id: 'cart', kind: 'redis', label: 'Cart cache', x: 700, y: 170, replicas: 2 },
            { id: 'pg', kind: 'postgres', label: 'Orders + inventory DB', x: 700, y: 330, replicas: 2 },
            { id: 'psp', kind: 'external-api', label: 'Payment provider', x: 900, y: 240, config: { timeout: '3s', idempotencyKey: 'per order' } },
            { id: 'bus', kind: 'kafka', label: 'Order events (outbox relay)', x: 460, y: 520, replicas: 3 },
            { id: 'mail', kind: 'worker', label: 'Email sender', x: 700, y: 520, replicas: 2 },
            { id: 'mon', kind: 'monitoring', label: 'Metrics, logs, traces', x: 900, y: 430 },
          ],
          edges: [
            { id: 'c-cdn', from: 'client', to: 'cdn', protocol: 'https' },
            { id: 'cdn-blob', from: 'cdn', to: 'blob', protocol: 's3', label: 'origin fetch' },
            { id: 'c-lb', from: 'client', to: 'lb', protocol: 'https' },
            { id: 'lb-api', from: 'lb', to: 'api', protocol: 'http' },
            { id: 'api-cart', from: 'api', to: 'cart', protocol: 'redis' },
            { id: 'api-pg', from: 'api', to: 'pg', protocol: 'sql', label: 'order + stock in one transaction' },
            { id: 'api-psp', from: 'api', to: 'psp', protocol: 'https', label: 'charge (idempotent)' },
            { id: 'api-bus', from: 'api', to: 'bus', protocol: 'kafka', async: true, label: 'order.placed' },
            { id: 'bus-mail', from: 'bus', to: 'mail', protocol: 'kafka', async: true },
            { id: 'api-mon', from: 'api', to: 'mon', protocol: 'otlp', async: true },
            { id: 'mail-mon', from: 'mail', to: 'mon', protocol: 'otlp', async: true },
          ],
          flows: [
            {
              id: 'checkout', name: 'Checkout', steps: [
                { edge: 'c-lb', note: 'POST /checkout (Idempotency-Key)' },
                { edge: 'lb-api' },
                { edge: 'api-pg', note: 'reserve stock + create order (one transaction, outbox row)' },
                { edge: 'api-pg', reverse: true },
                { edge: 'api-psp', note: '3 s timeout, idempotency key = order id' },
                { edge: 'api-psp', reverse: true },
                { edge: 'api-bus', note: 'order.placed relayed from the outbox' },
                { edge: 'lb-api', reverse: true },
                { edge: 'c-lb', reverse: true, note: '200 order confirmed' },
                { edge: 'bus-mail', note: 'receipt sent asynchronously, after the response' },
              ],
            },
            {
              id: 'image', name: 'Product image', steps: [
                { edge: 'c-cdn', note: 'GET /img/123.jpg' },
                { edge: 'cdn-blob', note: 'only on a cache miss' },
                { edge: 'cdn-blob', reverse: true },
                { edge: 'c-cdn', reverse: true },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "Each fix maps to a finding. TLS terminates at a redundant load balancer; the API runs 3 replicas; the cart lives behind the API; images go through a CDN. The sync cycle is gone because the boundary was wrong: orders and stock change together, so they live in one service and one transaction (an alternative is to keep two services and replace the call-back with events). The payment call has a timeout and an idempotency key; the receipt goes through an event, so a slow mail provider can't slow checkout. The validator should report nothing here. It still can't tell you whether the payment provider's 3 s timeout fits your latency target: that is a question for the review.",
    ),
  },
  tradeoffs: md(
    "- **Checklist vs open discussion**: a checklist makes reviews consistent and catches the boring, frequent failures; open discussion finds novel risks. Use the checklist first, then leave time for \"what scares you about this?\"\n- **Depth vs breadth**: reviewing everything shallowly misses the one deep risk; deep-diving one component misses the SPOF next to it. Sweep the checklist quickly, then go deep where the requirements put the risk (money, data loss, the hot path).\n- **Automated vs human review**: linters (like the validator here, or policy-as-code on infrastructure) are cheap and tireless but only see structure. Humans see semantics: hot keys, consistency, cost, organizational fit. Automate what you can so humans spend their time on the rest.\n- **Fix now vs accept the risk**: not every finding deserves a fix. A single-instance internal admin tool may be fine; record the accepted risk and its trigger for revisiting (an ADR works well) rather than gold-plating.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"slices"
)

type Node struct {
	ID       string
	Kind     string // client, lb, service, db, cache, external
	Replicas int
	Retries  int // how many times this node retries a failed downstream call
	Timeout  bool
}

type Edge struct {
	From, To string
	Async    bool
}

type Design struct {
	Nodes []Node
	Edges []Edge
}

func (d Design) node(id string) Node {
	for _, n := range d.Nodes {
		if n.ID == id {
			return n
		}
	}
	return Node{}
}

func (d Design) syncOut(id string) []string {
	var out []string
	for _, e := range d.Edges {
		if e.From == id && !e.Async {
			out = append(out, e.To)
		}
	}
	return out
}

// Review walks every synchronous path from the clients and reports
// structural risks. It cannot see load, data or business rules: a human
// review still has to ask about hot keys, consistency and cost.
func Review(d Design) []string {
	var findings []string
	add := func(f string) {
		if !slices.Contains(findings, f) {
			findings = append(findings, f)
		}
	}
	worst := map[string]int{} // highest call multiplier seen per node
	var walk func(id string, path []string, load int)
	walk = func(id string, path []string, load int) {
		n := d.node(id)
		path = append(path, id)
		if n.Kind != "client" && n.Replicas < 2 {
			add("SPOF: " + id + " has 1 replica on the request path")
		}
		if n.Kind == "external" && !d.node(path[len(path)-2]).Timeout {
			add("no timeout: " + path[len(path)-2] + " -> " + id)
		}
		worst[id] = max(worst[id], load)
		for _, next := range d.syncOut(id) {
			if slices.Contains(path, next) {
				add(fmt.Sprintf("sync cycle: %v -> %s", path[slices.Index(path, next):], next))
				continue
			}
			walk(next, path, load*(n.Retries+1))
		}
	}
	for _, n := range d.Nodes {
		if n.Kind == "client" {
			walk(n.ID, nil, 1)
		}
	}
	for _, n := range d.Nodes { // nested retries multiply: 3 layers x 3 tries = 27
		if worst[n.ID] >= 9 {
			add(fmt.Sprintf("retry amplification: %s gets up to %dx the calls", n.ID, worst[n.ID]))
		}
	}
	return findings
}

func main() {
	d := Design{
		Nodes: []Node{
			{ID: "app", Kind: "client", Retries: 2},
			{ID: "lb", Kind: "lb", Replicas: 2},
			{ID: "orders", Kind: "service", Replicas: 3, Retries: 2, Timeout: true},
			{ID: "inventory", Kind: "service", Replicas: 2, Retries: 2},
			{ID: "pg", Kind: "db", Replicas: 1},
			{ID: "psp", Kind: "external", Replicas: 2},
		},
		Edges: []Edge{
			{From: "app", To: "lb"},
			{From: "lb", To: "orders"},
			{From: "orders", To: "inventory"},
			{From: "inventory", To: "orders"}, // "check the order still exists"
			{From: "inventory", To: "pg"},
			{From: "inventory", To: "psp"},
			{From: "orders", To: "pg"},
		},
	}
	for _, f := range Review(d) {
		fmt.Println(f)
	}
}`,
    expectedOutput: `sync cycle: [orders inventory] -> orders
SPOF: pg has 1 replica on the request path
no timeout: inventory -> psp
retry amplification: inventory gets up to 9x the calls
retry amplification: pg gets up to 27x the calls
retry amplification: psp gets up to 27x the calls`,
  },
  walkthrough: [
    { lines: [8, 24], text: "A design is nodes and edges, with just enough attributes for structural checks: kind, replica count, how many times a node retries downstream failures, and whether it sets a timeout. Async edges (queues, events) are not followed, because they don't block the caller." },
    { lines: [26, 43], text: "Two small helpers: look up a node, and list its synchronous downstream calls." },
    { lines: [45, 56], text: "`Review` collects deduplicated findings and tracks the **worst call multiplier** seen at each node, since several paths can reach the same database." },
    { lines: [57, 74], text: "The recursive walk follows every synchronous path from each client. A non-client with one replica is a SPOF; an external call from a node without a timeout is flagged; seeing a node already on the current path is a **sync cycle**. The multiplier passed down is `load × (retries + 1)`: nested retries multiply." },
    { lines: [75, 85], text: "Start from every client, then report nodes that can receive 9× or more calls (two or more retrying layers). The database and the payment provider can get 27 calls for one user action: app (3) × orders (3) × inventory (3)." },
    { lines: [88, 111], text: "The reviewed design: an order service and an inventory service that call each other, a single-instance database, and a payment provider without a timeout. The output is a ranked starting point for the human review, not the review itself." },
  ],
  failureExperiment: {
    spec: { kind: 'dist', props: { experiment: 'retries' } },
    instructions: md(
      "**Simulation: retries under failure.** Make the server fail or slow down, then compare immediate retries with backoff and jitter. Watch the load on the struggling server climb with naive retries: that is retry amplification at one layer; with several retrying layers it multiplies.",
      "**Review drill (no code):** take the planted-flaws #1 design. For each finding, write risk, evidence, severity and fix in one line each. Then rank them: which two would you fix before launch, and which would you accept with a note? Compare with the corrected design.",
      "**Try it in Go:** set `Retries` to 0 everywhere except the app and rerun the example. Which findings disappear? Then add an async edge `orders → queue → email` and confirm the walker ignores it.",
    ),
  },
  production: md(
    "- **When to review**: before building (design doc), before launch (production readiness review) and after significant change. Google's SRE book describes production readiness reviews as part of how SRE teams engage with services ([The Evolving SRE Engagement Model](https://sre.google/sre-book/evolving-sre-engagement-model/)).\n- **Frameworks to borrow from**: the [AWS Well-Architected Framework](https://docs.aws.amazon.com/wellarchitected/latest/framework/welcome.html) and the [Azure Well-Architected Framework](https://learn.microsoft.com/en-us/azure/well-architected/) organize review questions into pillars (reliability, security, cost, performance, operational excellence); they are vendor-flavoured but the questions are general.\n- **Record decisions**: findings you accept become ADRs with a revisit trigger; findings you fix become tickets with owners.\n- **Review the review**: after an incident, check whether the design review should have caught it, and add the question to your checklist.",
  ),
  mistakes: [
    {
      title: 'Reviewing taste instead of risk',
      explanation: "\"I'd have used gRPC\" is not a finding unless it maps to a requirement (latency, schema evolution, client support). Tie every comment to a risk and evidence, or label it explicitly as a preference.",
    },
    {
      title: 'Counting replicas and stopping there',
      explanation: "Three replicas in one availability zone, all reading one config file from one secret store, share failure domains. Ask what they have in common, not only how many there are.",
    },
    {
      title: 'Ignoring the slow-dependency case',
      explanation: "Designs are usually reviewed for \"X is down\". \"X takes 30 s to answer\" is more common and more dangerous: without timeouts and bulkheads it exhausts callers' connection pools and spreads the outage upstream.",
    },
    {
      title: 'Retrying at every layer',
      wrong: `client: 3 attempts → gateway: 3 → service: 3 → driver: 3   // up to 81 calls`,
      right: `client: 1 attempt with deadline → gateway: no retry → service: 2 attempts with jittered backoff and a retry budget → driver: no retry`,
      explanation: "Nested retries multiply load on the failing component. Retry in one place that knows whether the operation is idempotent.",
    },
  ],
  bestPractices: [
    "Use a written checklist (requirements fit, SPOFs, hot spots, consistency, timeouts/retries, security, operability, cost) and trace concrete request paths.",
    "Ask \"what if it's slow?\" as well as \"what if it's down?\" for every dependency.",
    "Write findings as risk, evidence, severity and proportionate fix; rank them.",
    "Automate the structural checks; spend human attention on semantics, load and cost.",
    "Record accepted risks with a trigger for revisiting them.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'Retry amplification across layers. When the database is failing, how many calls can it receive for one tap in the app?',
      code: `package main

import "fmt"

func main() {
	// Each layer makes up to this many attempts per call it receives.
	layers := []struct {
		name     string
		attempts int
	}{
		{"mobile app", 3},
		{"gateway", 2},
		{"orders", 3},
		{"db driver", 2},
	}
	calls := 1
	for _, l := range layers {
		calls *= l.attempts
		fmt.Printf("after %s: %d\\n", l.name, calls)
	}
}`,
      answer: `after mobile app: 3
after gateway: 6
after orders: 18
after db driver: 36`,
      explanation: "Attempts multiply through the layers: 3 × 2 × 3 × 2 = 36 calls for one user action, at the moment the database is least able to cope. Retry at one layer with backoff and a budget.",
    },
    {
      kind: 'mcq',
      prompt: 'A design writes an order row to Postgres and then publishes "order.placed" to Kafka from the same handler. What is the main review finding?',
      options: [
        'Kafka is too slow for orders',
        'Dual write: if the process dies between the two writes, the event is lost (or published for a rolled-back order); use a transactional outbox or CDC',
        'Postgres cannot store orders',
        'The handler should publish first, then write; that is always safe',
      ],
      answer: 1,
      explanation: "Two writes to two systems without a shared transaction can diverge. Writing the event into an outbox table in the same transaction, then relaying it, closes the gap. Reversing the order just moves the failure.",
    },
    {
      kind: 'mcq',
      prompt: 'Which finding can an automated structural validator NOT detect from a box-and-arrow diagram alone?',
      options: [
        'A client connecting directly to a database',
        'A synchronous call cycle between two services',
        'A single database instance with no replica',
        'A celebrity account whose posts all hash to one partition',
      ],
      answer: 3,
      explanation: "Hot keys depend on data distribution and access patterns, which a diagram doesn't contain. The other three are visible in the graph structure.",
    },
    {
      kind: 'findbug',
      prompt: 'A reviewer is checking this Go client used on the checkout path. Which line is the review finding?',
      code: `var psp = &http.Client{}

func charge(ctx context.Context, orderID string, cents int64) error {
	body := fmt.Sprintf(\`{"order":%q,"amount":%d}\`, orderID, cents)
	req, err := http.NewRequestWithContext(ctx, "POST", pspURL, strings.NewReader(body))
	if err != nil {
		return err
	}
	req.Header.Set("Idempotency-Key", orderID)
	resp, err := psp.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	return checkStatus(resp)
}`,
      bugLines: [1],
      explanation: "The zero-value `http.Client` has no timeout. Unless every caller sets a context deadline, a slow payment provider holds checkout goroutines and connections indefinitely. Set `Timeout` on the client (and deadlines on contexts). The idempotency key on line 9 is good practice.",
    },
  ],
  exercises: [
    {
      id: 'b8-review-lint',
      title: 'Automate two review checks',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement two structural checks over a design graph. Only **synchronous** edges count (`Async: true` edges are queues and events and are not followed).",
        "- `SinglePoints(d)`: IDs (sorted) of non-client nodes with `Replicas < 2` that any client can reach through synchronous edges.\n- `Amplification(d, target)`: the worst-case number of calls `target` receives for one client action when it always fails: the maximum, over all synchronous paths from a client to `target`, of the product of `Retries + 1` for every node on the path before `target`. Return 0 if unreachable. You may assume the synchronous graph has no cycles.",
        "The tests use a shop with two clients, an auth service on one path, and a mailer behind a queue.",
      ),
      starter: `package main

import (
	"fmt"
	"slices"
)

type Node struct {
	ID       string
	Client   bool
	Replicas int
	Retries  int // extra attempts this node makes when a downstream call fails
}

type Edge struct {
	From, To string
	Async    bool // async edges (queues, events) do not block and are not followed
}

type Design struct {
	Nodes []Node
	Edges []Edge
}

func (d Design) node(id string) Node {
	for _, n := range d.Nodes {
		if n.ID == id {
			return n
		}
	}
	return Node{}
}

// SinglePoints returns, sorted, the IDs of non-client nodes with fewer than
// 2 replicas that some client reaches through synchronous edges.
func SinglePoints(d Design) []string {
	// TODO: graph search (DFS or BFS) from every client over !Async edges.
	return nil
}

// Amplification returns the worst-case number of calls target receives for
// one client action when target always fails: the maximum, over all
// synchronous paths from a client to target, of the product of (Retries+1)
// of every node on the path before target. 0 if target is unreachable.
// The synchronous graph has no cycles.
func Amplification(d Design, target string) int {
	// TODO: recursion: calls(id) = 1 if id == target, else
	// (Retries(id)+1) * max over sync successors of calls(next).
	_ = slices.Max[[]int]
	return 0
}

func main() {
	d := Design{
		Nodes: []Node{
			{ID: "app", Client: true, Retries: 2},
			{ID: "api", Replicas: 3, Retries: 2},
			{ID: "db", Replicas: 1},
		},
		Edges: []Edge{{From: "app", To: "api"}, {From: "api", To: "db"}},
	}
	fmt.Println(SinglePoints(d), Amplification(d, "db"))
}`,
      solution: `package main

import (
	"fmt"
	"slices"
)

type Node struct {
	ID       string
	Client   bool
	Replicas int
	Retries  int // extra attempts this node makes when a downstream call fails
}

type Edge struct {
	From, To string
	Async    bool // async edges (queues, events) do not block and are not followed
}

type Design struct {
	Nodes []Node
	Edges []Edge
}

func (d Design) node(id string) Node {
	for _, n := range d.Nodes {
		if n.ID == id {
			return n
		}
	}
	return Node{}
}

// SinglePoints returns, sorted, the IDs of non-client nodes with fewer than
// 2 replicas that some client reaches through synchronous edges.
func SinglePoints(d Design) []string {
	seen := map[string]bool{}
	var stack []string
	for _, n := range d.Nodes {
		if n.Client {
			stack = append(stack, n.ID)
			seen[n.ID] = true
		}
	}
	var out []string
	for len(stack) > 0 {
		id := stack[len(stack)-1]
		stack = stack[:len(stack)-1]
		if n := d.node(id); !n.Client && n.Replicas < 2 {
			out = append(out, id)
		}
		for _, e := range d.Edges {
			if e.From == id && !e.Async && !seen[e.To] {
				seen[e.To] = true
				stack = append(stack, e.To)
			}
		}
	}
	slices.Sort(out)
	return out
}

// Amplification returns the worst-case number of calls target receives for
// one client action when target always fails: the maximum, over all
// synchronous paths from a client to target, of the product of (Retries+1)
// of every node on the path before target. 0 if target is unreachable.
// The synchronous graph has no cycles.
func Amplification(d Design, target string) int {
	var calls func(id string) int // calls reaching target per call into id
	calls = func(id string) int {
		if id == target {
			return 1
		}
		best := 0
		for _, e := range d.Edges {
			if e.From == id && !e.Async {
				best = max(best, calls(e.To))
			}
		}
		return best * (d.node(id).Retries + 1)
	}
	worst := 0
	for _, n := range d.Nodes {
		if n.Client {
			worst = max(worst, calls(n.ID))
		}
	}
	return worst
}

func main() {
	d := Design{
		Nodes: []Node{
			{ID: "app", Client: true, Retries: 2},
			{ID: "api", Replicas: 3, Retries: 2},
			{ID: "db", Replicas: 1},
		},
		Edges: []Edge{{From: "app", To: "api"}, {From: "api", To: "db"}},
	}
	fmt.Println(SinglePoints(d), Amplification(d, "db"))
}`,
      hints: [
        "SinglePoints is reachability: a stack or queue seeded with every client, a `seen` map, and only `!e.Async` edges.",
        "Amplification: define `calls(id)` = 1 if `id == target`; otherwise `(Retries(id)+1) × max(calls(next))` over synchronous successors (0 if none reach the target).",
        "Take the maximum of `calls(client)` over all clients.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"slices"
	"testing"
)

func shop() Design {
	return Design{
		Nodes: []Node{
			{ID: "web", Client: true, Retries: 2},
			{ID: "mobile", Client: true, Retries: 0},
			{ID: "lb", Replicas: 2},
			{ID: "api", Replicas: 3, Retries: 2},
			{ID: "auth", Replicas: 1, Retries: 1},
			{ID: "db", Replicas: 1},
			{ID: "queue", Replicas: 3},
			{ID: "mailer", Replicas: 1, Retries: 5},
			{ID: "smtp", Replicas: 1},
		},
		Edges: []Edge{
			{From: "web", To: "lb"},
			{From: "mobile", To: "lb"},
			{From: "lb", To: "api"},
			{From: "api", To: "auth"},
			{From: "auth", To: "db"},
			{From: "api", To: "db"},
			{From: "api", To: "queue", Async: true},
			{From: "queue", To: "mailer", Async: true},
			{From: "mailer", To: "smtp"},
		},
	}
}

func TestSinglePoints(t *testing.T) {
	got := SinglePoints(shop())
	want := []string{"auth", "db"} // mailer and smtp are behind an async edge
	if !slices.Equal(got, want) {
		t.Fatalf("SinglePoints = %v, want %v", got, want)
	}
	none := Design{Nodes: []Node{{ID: "c", Client: true}, {ID: "s", Replicas: 2}}, Edges: []Edge{{From: "c", To: "s"}}}
	if got := SinglePoints(none); len(got) != 0 {
		t.Fatalf("SinglePoints(redundant design) = %v, want none", got)
	}
}

func TestAmplification(t *testing.T) {
	d := shop()
	cases := map[string]int{
		"api":  3,  // web retries 2 -> 3 calls (lb does not retry)
		"auth": 9,  // 3 from web x 3 from api
		"db":   18, // worst path web -> lb -> api -> auth -> db: 3 x 3 x 2
		"smtp": 0,  // only reachable through the queue
	}
	for target, want := range cases {
		if got := Amplification(d, target); got != want {
			t.Errorf("Amplification(%q) = %d, want %d", target, got, want)
		}
	}
}` },
      expectedOutputDescription: 'SinglePoints finds auth and db (not the mailer behind the queue); Amplification computes 3, 9, 18 and 0.',
    },
  ],
  realWorld: md(
    "- Google's SRE book chapter [Addressing Cascading Failures](https://sre.google/sre-book/addressing-cascading-failures/) covers retry amplification, overload and deadline propagation: a good source of review questions for any request path.\n- The AWS Builders' Library article [Timeouts, retries and backoff with jitter](https://aws.amazon.com/builders-library/timeouts-retries-and-backoff-with-jitter/) explains why retries at multiple layers multiply load and how Amazon approaches timeouts and retries.\n- The [AWS](https://docs.aws.amazon.com/wellarchitected/latest/framework/welcome.html) and [Azure](https://learn.microsoft.com/en-us/azure/well-architected/) Well-Architected frameworks are published review checklists organized by pillar.\n- [OWASP Threat Modeling](https://owasp.org/www-community/Threat_Modeling) describes structured security review of a design, which slots into step 6 of the checklist.",
  ),
  goConnection: {
    lessons: ['l2-maps', 'l2-slices-package', 'l3-table-tests', 'l3-http-client-production', 'l7-communication-resilience', 'l6-tooling-analyzers'],
    note: md(
      "The review linter is plain graph code: maps for lookups, a recursive walk, `slices.Contains` and `slices.Sort` for deterministic output, and table-driven tests with designs as fixtures. The same idea scales up as \"architecture fitness functions\" in CI. On the Go side, many review findings land in client code: an `http.Client` without `Timeout`, retries without backoff, contexts without deadlines. The Go track's production HTTP client and resilient client lessons are the code-level checklist that matches this design-level one.",
    ),
  },
  summary: [
    'A design review tries to break the design on paper, following a checklist and tracing concrete request paths.',
    'Check requirements fit, SPOFs, hot spots, consistency gaps, timeouts and retries, security, operability and cost.',
    'Retries multiply across layers; retry in one place with backoff and a budget.',
    'Tools catch structural flaws; people must catch semantic ones such as hot keys, dual writes and unmet requirements.',
    'Write findings as risk, evidence, severity and proportionate fix, and rank them.',
  ],
  furtherReading: [
    { title: 'Google SRE book: Addressing Cascading Failures', url: 'https://sre.google/sre-book/addressing-cascading-failures/', kind: 'book' },
    { title: 'AWS Builders\' Library: Timeouts, retries and backoff with jitter', url: 'https://aws.amazon.com/builders-library/timeouts-retries-and-backoff-with-jitter/', kind: 'blog' },
    { title: 'AWS Well-Architected Framework', url: 'https://docs.aws.amazon.com/wellarchitected/latest/framework/welcome.html', kind: 'official' },
    { title: 'Azure Well-Architected Framework', url: 'https://learn.microsoft.com/en-us/azure/well-architected/', kind: 'official' },
    { title: 'OWASP: Threat Modeling', url: 'https://owasp.org/www-community/Threat_Modeling', kind: 'official' },
  ],
  thinking: {
    model: 'A review is an attempt to break the design on paper before production does. Follow real requests through the boxes and ask at every hop what happens when it is slow, down, doubled or abused; a finding is a risk with evidence, not a preference.',
    questions: [
      'What requirements and numbers is this design meant to meet?',
      'Following one request end to end, which hops are synchronous, and what are their timeouts?',
      'Which single component, if lost, takes the whole path down?',
      'Where do retries stack across layers, and how much do they multiply load?',
      'Who can reach what they should not, and what data crosses which boundary?',
      'How would on-call know it is broken, and what does it cost each month?',
    ],
    approach: [
      'Restate the requirements and load; a design cannot be judged without them.',
      'Trace the top two or three request paths, noting each hop\'s timeout and retry policy.',
      'Walk the checklist: single points of failure, hot spots, consistency gaps, retries and timeouts, security, operability, cost.',
      'Write each finding as risk, evidence and a fix proportionate to the risk.',
      'Rank findings by likelihood times impact, and let tools handle the mechanical checks.',
    ],
    rulesOfThumb: [
      'A slow dependency is more dangerous than a dead one: dead fails fast, slow holds threads and fills queues.',
      'Retry at one layer only; three layers each trying three times is up to 27 attempts at the bottom.',
      'Replicas that share one dependency (a database primary, a config service, a region) are not redundancy.',
      'If you cannot name the requirement a finding threatens, it is probably taste.',
    ],
    misconceptions: [
      {
        myth: 'A good review suggests better technology choices.',
        reality: 'A good review finds risks against stated requirements; swapping a tool with no risk behind it is taste.',
      },
      {
        myth: 'Two replicas of everything means there is no single point of failure.',
        reality: 'Shared DNS, configuration, a single database primary or one region can still take every replica down together.',
      },
    ],
    models: ['follow-one-request', 'what-if-it-fails', 'blast-radius'],
  },
}
