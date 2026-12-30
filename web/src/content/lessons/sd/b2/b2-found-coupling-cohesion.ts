import type { Lesson } from '../../../../types/content.ts'
import { fence, md } from './md.ts'

export const lesson: Lesson = {
  id: 'b2-found-coupling-cohesion',
  moduleId: 'b2-m1-foundations',
  title: 'Coupling and cohesion',
  minutes: 16,
  glossary: ['sd-coupling', 'sd-cohesion', 'sd-connascence', 'sd-temporal-coupling', 'sd-afferent-efferent-coupling', 'sd-instability'],
  objectives: [
    'Define coupling and cohesion and explain why "low coupling, high cohesion" makes change cheaper',
    'Recognize kinds of coupling inside code (data, stamp, control, common) and between services (temporal, deployment, schema)',
    'Measure afferent/efferent coupling and instability for Go packages, and find hidden coupling from change history',
    'Redraw a tightly coupled design so that a change in one place stays in one place',
  ],
  skills: ['architecture', 'system-design'],
  intro: md(
    "**Coupling** is how much one module has to know about, or wait for, another. **Cohesion** is how strongly the things inside one module belong together. The two ideas come from Larry Constantine's structured design work in the late 1960s and 1970s, and they are still the most useful lens for judging a structure: a good module changes for one reason, and changing it does not force changes elsewhere.",
    "Coupling is not bad in itself; a system with zero coupling does nothing. The question is **which** coupling you have and whether it is the kind you chose. Calling a function through a small, stable interface is cheap coupling. Two services reading the same database table, or a release that must ship three services in lockstep, is expensive coupling, because a change in one place silently becomes work in another.",
    "This lesson gives you the vocabulary, a way to **measure** coupling in a Go codebase (import graphs and change history), and a picture of the same feature drawn with high and low coupling.",
  ),
  analogy: md(
    "A kitchen. A **cohesive** station has everything for one job: the pastry station has flour, butter, rolling pins and an oven, so a pastry change happens there. A kitchen organized by tool type (all knives in one room, all bowls in another) has low cohesion: every dish needs trips to every room.",
    "**Coupling** is how much stations depend on each other. A grill cook who needs the sauce station to hand over a sauce at the exact second the steak is done is **temporally coupled** to it; if sauce is slow, the steak is ruined. A grill cook who takes sauce from a stocked fridge (a buffer) is coupled only to the sauce's recipe, not to the sauce cook's timing.",
  ),
  visual: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Checkout with high coupling: a synchronous chain and a shared table',
        design: {
          nodes: [
            { id: 'client', kind: 'client', label: 'Shopper', x: 80, y: 300 },
            { id: 'gw', kind: 'api-gateway', label: 'API gateway', x: 230, y: 300, replicas: 2 },
            { id: 'checkout', kind: 'microservice', label: 'checkout', x: 400, y: 300, replicas: 2 },
            { id: 'pricing', kind: 'microservice', label: 'pricing', x: 560, y: 180, replicas: 2, config: { reads: 'products table (owned by inventory!)' } },
            { id: 'inventory', kind: 'microservice', label: 'inventory', x: 720, y: 300, replicas: 2 },
            { id: 'db', kind: 'postgres', label: 'Shared products DB', x: 900, y: 300, replicas: 2, config: { owner: 'unclear' } },
            { id: 'email', kind: 'microservice', label: 'email', x: 560, y: 450, replicas: 2 },
            { id: 'smtp', kind: 'external-api', label: 'Email provider', x: 760, y: 500, config: { timeoutMs: 2000 } },
          ],
          edges: [
            { id: 'c-g', from: 'client', to: 'gw', protocol: 'https' },
            { id: 'g-co', from: 'gw', to: 'checkout', protocol: 'http' },
            { id: 'co-p', from: 'checkout', to: 'pricing', protocol: 'grpc' },
            { id: 'p-i', from: 'pricing', to: 'inventory', protocol: 'grpc', label: 'is it in stock?' },
            { id: 'i-db', from: 'inventory', to: 'db', protocol: 'sql' },
            { id: 'p-db', from: 'pricing', to: 'db', protocol: 'sql', label: 'SELECT cost_price' },
            { id: 'co-e', from: 'checkout', to: 'email', protocol: 'grpc', label: 'send receipt (sync)' },
            { id: 'e-s', from: 'email', to: 'smtp', protocol: 'https' },
          ],
          flows: [
            {
              id: 'checkout', name: 'Place order: everything must be up at once', steps: [
                { edge: 'c-g', note: 'POST /checkout' },
                { edge: 'g-co' },
                { edge: 'co-p', note: 'price the cart' },
                { edge: 'p-i', note: 'pricing needs stock levels' },
                { edge: 'i-db' },
                { edge: 'i-db', reverse: true },
                { edge: 'p-i', reverse: true },
                { edge: 'co-p', reverse: true },
                { edge: 'co-e', note: 'receipt before responding' },
                { edge: 'e-s', note: 'third party on the request path' },
                { edge: 'e-s', reverse: true },
                { edge: 'co-e', reverse: true },
                { edge: 'g-co', reverse: true },
                { edge: 'c-g', reverse: true, note: 'latency = sum of every hop' },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "Play the flow and read the validator's findings. The **deep synchronous chain** (shopper → gateway → checkout → pricing → inventory → DB) is temporal coupling: checkout's availability is roughly the product of every service's, and its latency the sum. Less visible is the **shared table**: pricing reads `cost_price` from a table inventory owns, so an inventory schema migration can break pricing with no code dependency between them. Sending the receipt synchronously couples placing an order to an email provider's uptime.",
    ),
  },
  internals: md(
    "### Kinds of coupling inside a codebase",
    "The classic structured-design scale, from loosest to tightest:",
    "- **Data coupling**: modules share only the simple values they need (`Price(sku string, qty int)`). Usually fine.\n- **Stamp coupling**: a whole record is passed when only part is used (`Price(order Order)` reads two fields). Changes to unrelated fields can ripple.\n- **Control coupling**: a caller passes a flag that steers the callee's logic (`Save(u, true /* skipValidation */)`). The caller must know the callee's internals.\n- **Common coupling**: modules share global mutable state (package-level variables, a shared config map).\n- **Content coupling**: one module reaches into another's internals (in Go, mostly prevented by unexported identifiers and `internal/` packages; across services it reappears as reading another service's tables).",
    "Meilir Page-Jones's **connascence** ([connascence.io](https://connascence.io/)) refines this: two pieces of code are connascent if changing one requires changing the other. Connascence of **name** (call a function by name) is weak; connascence of **position** (argument order), **meaning** (magic values like `status == 3`) and **timing** are stronger. Stronger connascence should be kept close together, ideally inside one module.",
    "### Kinds of coupling between services",
    "- **Temporal**: the caller needs the callee to be up and fast **now** (synchronous calls). Queues and events reduce it.\n- **Deployment**: services must be released together, often because of a breaking contract change. A sign you have a distributed monolith.\n- **Schema/data**: services share a database or a message format they cannot change independently.\n- **Domain**: one service needs to know another's business rules (pricing re-implementing inventory's \"available\" logic).\n- **Location**: hard-coded hosts and ports; solved by service discovery.",
    "### Cohesion",
    "A cohesive module groups things that **change together for the same reason**. Grouping by technical type (`models/`, `controllers/`, `utils/`) is low cohesion: a single feature change touches every folder. Grouping by capability (`orders/`, `pricing/`) is higher cohesion. A package called `util` or `common` that everything imports is both low cohesion and a coupling magnet.",
    "### Measuring coupling in Go",
    "Robert C. Martin's package metrics work directly on Go's import graph (get it with `go list -deps` or `go list -f '{{.ImportPath}}: {{.Imports}}' ./...`):",
    "- **Ca (afferent)**: how many packages import this one (who depends on me).\n- **Ce (efferent)**: how many packages this one imports (whom I depend on).\n- **Instability I = Ce / (Ca + Ce)**: 0 means everything depends on it and it depends on nothing (hard to change, should be stable and abstract); 1 means nothing depends on it (free to change).",
    "Imports only show **explicit** coupling. **Change coupling** (also called logical coupling) from version control finds the rest: if two packages keep changing in the same commits but neither imports the other, they share a hidden assumption, such as a table, a file format or duplicated business rules.",
  ),
  deepDive: md(
    "### Instability is not a quality score",
    "A high I is not bad and a low I is not good. `main` and HTTP handlers should be unstable (I near 1); domain types that many packages use should be stable (I near 0). The problem is a **stable package that depends on an unstable one**: every change to the unstable package now ripples into the thing everyone depends on. Martin's *Stable Dependencies Principle* states it as: depend in the direction of stability. The next lesson shows how Go interfaces reverse an arrow that points the wrong way.",
    "### Getting real data",
    fence(`# import graph of your module (internal packages only)
go list -f '{{.ImportPath}} {{join .Imports " "}}' ./...

# files changed per commit, for change coupling
git log --name-only --pretty=format:'--' --since=6.months`, 'bash'),
    "Feed both into a program like the example. Restrict change coupling to commits that touch only a handful of files; mass renames and formatting commits make everything look coupled.",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'The same checkout with lower coupling',
        design: {
          nodes: [
            { id: 'client', kind: 'client', label: 'Shopper', x: 80, y: 260 },
            { id: 'gw', kind: 'api-gateway', label: 'API gateway', x: 230, y: 260, replicas: 2 },
            { id: 'checkout', kind: 'microservice', label: 'checkout', x: 400, y: 260, replicas: 2, config: { owns: 'orders + local price/stock snapshot' } },
            { id: 'codb', kind: 'postgres', label: 'checkout DB', x: 400, y: 470, replicas: 2 },
            { id: 'bus', kind: 'kafka', label: 'Kafka: order + catalog events', x: 620, y: 260, replicas: 3 },
            { id: 'inventory', kind: 'microservice', label: 'inventory', x: 820, y: 140, replicas: 2 },
            { id: 'invdb', kind: 'postgres', label: 'inventory DB', x: 940, y: 260, replicas: 2 },
            { id: 'email', kind: 'worker', label: 'email worker', x: 820, y: 420, replicas: 2 },
            { id: 'smtp', kind: 'external-api', label: 'Email provider', x: 820, y: 540, config: { timeoutMs: 5000 } },
          ],
          edges: [
            { id: 'c-g', from: 'client', to: 'gw', protocol: 'https' },
            { id: 'g-co', from: 'gw', to: 'checkout', protocol: 'http' },
            { id: 'co-db', from: 'checkout', to: 'codb', protocol: 'sql' },
            { id: 'co-bus', from: 'checkout', to: 'bus', protocol: 'kafka', async: true, label: 'OrderPlaced' },
            { id: 'bus-co', from: 'bus', to: 'checkout', protocol: 'kafka', async: true, label: 'StockChanged, PriceChanged' },
            { id: 'bus-inv', from: 'bus', to: 'inventory', protocol: 'kafka', async: true, label: 'OrderPlaced' },
            { id: 'inv-bus', from: 'inventory', to: 'bus', protocol: 'kafka', async: true, label: 'StockChanged' },
            { id: 'inv-db', from: 'inventory', to: 'invdb', protocol: 'sql' },
            { id: 'bus-em', from: 'bus', to: 'email', protocol: 'kafka', async: true, label: 'OrderPlaced' },
            { id: 'em-s', from: 'email', to: 'smtp', protocol: 'https' },
          ],
          flows: [
            {
              id: 'place', name: 'Place order: one synchronous hop to data', steps: [
                { edge: 'c-g', note: 'POST /checkout' },
                { edge: 'g-co' },
                { edge: 'co-db', note: 'price + stock from the local snapshot; insert order' },
                { edge: 'co-db', reverse: true },
                { edge: 'co-bus', note: 'OrderPlaced (after commit, e.g. via an outbox); nobody waits for consumers' },
                { edge: 'g-co', reverse: true },
                { edge: 'c-g', reverse: true, note: '201 Created' },
                { edge: 'bus-inv', note: 'reserve stock' },
                { edge: 'bus-em', note: 'send the receipt later, with retries' },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "Each service owns its data; nobody reads another's tables. Checkout keeps a **local snapshot** of the prices and stock levels it needs, updated from events, so placing an order needs only checkout and its database. The receipt is an event handled by a worker, so a slow email provider no longer fails checkouts. The price: the snapshot can be **stale** (an item may sell out between the event and the order, so inventory must be able to reject a reservation and checkout must handle that), and there is a broker to run. Lower temporal coupling was bought with eventual consistency.",
    ),
  },
  tradeoffs: md(
    "- **Synchronous call vs event + local copy**: a call always sees the latest data and is simple to reason about, but couples availability and latency. An event-fed copy decouples time but is stale and needs reconciliation logic.\n- **Shared database vs database per service**: sharing is fast to build and gives easy joins and transactions; it couples schemas and deployments. Separate databases decouple them at the cost of duplication and eventual consistency.\n- **Shared library vs duplication**: a shared `models` package avoids duplicated code but couples every importer's release to it. A little duplication of simple types across bounded contexts is often cheaper than a shared kernel (see Level B2 module 3).\n- **Fine-grained vs coarse modules**: many tiny packages have low coupling per package but a large surface; a few cohesive ones are easier to navigate. Cohesion, not size, is the target.",
    "Reduce the coupling that hurts you (the change that always needs three teams, the outage that cascades) rather than all coupling everywhere.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"path"
	"sort"
)

// imports: each package -> the packages it imports (inside one module).
var imports = map[string][]string{
	"checkout":  {"pricing", "inventory", "users", "storage"},
	"pricing":   {"storage"},
	"inventory": {"storage"},
	"users":     {"storage"},
	"report":    {"checkout", "pricing", "inventory", "users", "storage"},
	"storage":   {},
}

// commits: the files each commit touched (from git log --name-only).
var commits = [][]string{
	{"checkout/cart.go", "pricing/rules.go"},
	{"pricing/rules.go", "inventory/stock.go"},
	{"pricing/discount.go", "inventory/reserve.go", "report/daily.go"},
	{"pricing/rules.go", "inventory/stock.go", "storage/schema.sql"},
	{"users/profile.go"},
	{"checkout/cart.go", "checkout/pay.go"},
}

type Metric struct {
	Ca, Ce int     // afferent (incoming) and efferent (outgoing) coupling
	I      float64 // instability = Ce / (Ca + Ce)
}

func metrics(g map[string][]string) map[string]Metric {
	m := map[string]Metric{}
	for pkg, deps := range g {
		x := m[pkg]
		x.Ce = len(deps)
		m[pkg] = x
		for _, d := range deps {
			y := m[d]
			y.Ca++
			m[d] = y
		}
	}
	for pkg, x := range m {
		if x.Ca+x.Ce > 0 {
			x.I = float64(x.Ce) / float64(x.Ca+x.Ce)
		}
		m[pkg] = x
	}
	return m
}

// coChange counts how often two packages change in the same commit.
func coChange(commits [][]string) map[[2]string]int {
	n := map[[2]string]int{}
	for _, files := range commits {
		set := map[string]bool{}
		for _, f := range files {
			set[path.Dir(f)] = true
		}
		var pkgs []string
		for p := range set {
			pkgs = append(pkgs, p)
		}
		sort.Strings(pkgs)
		for i := range pkgs {
			for j := i + 1; j < len(pkgs); j++ {
				n[[2]string{pkgs[i], pkgs[j]}]++
			}
		}
	}
	return n
}

func dependsOn(a, b string) bool {
	for _, d := range imports[a] {
		if d == b {
			return true
		}
	}
	return false
}

func main() {
	m := metrics(imports)
	names := make([]string, 0, len(m))
	for k := range m {
		names = append(names, k)
	}
	sort.Strings(names)
	fmt.Println("package    Ca Ce  I")
	for _, p := range names {
		fmt.Printf("%-10s %2d %2d  %.2f\\n", p, m[p].Ca, m[p].Ce, m[p].I)
	}

	fmt.Println("\\nchanged together (2+ commits):")
	cc := coChange(commits)
	pairs := make([][2]string, 0, len(cc))
	for k := range cc {
		pairs = append(pairs, k)
	}
	sort.Slice(pairs, func(i, j int) bool {
		if cc[pairs[i]] != cc[pairs[j]] {
			return cc[pairs[i]] > cc[pairs[j]]
		}
		return pairs[i][0]+pairs[i][1] < pairs[j][0]+pairs[j][1]
	})
	for _, p := range pairs {
		if cc[p] < 2 {
			continue
		}
		note := "explained by an import"
		if !dependsOn(p[0], p[1]) && !dependsOn(p[1], p[0]) {
			note = "HIDDEN: no import between them"
		}
		fmt.Printf("%s + %s: %d (%s)\\n", p[0], p[1], cc[p], note)
	}
}`,
    expectedOutput: `package    Ca Ce  I
checkout    1  4  0.80
inventory   2  1  0.33
pricing     2  1  0.33
report      0  5  1.00
storage     5  0  0.00
users       2  1  0.33

changed together (2+ commits):
inventory + pricing: 3 (HIDDEN: no import between them)`,
  },
  walkthrough: [
    { lines: [9, 17], text: "The import graph of a small module, as `go list` would report it. `storage` is imported by everything; `report` imports everything." },
    { lines: [19, 27], text: "Change history: the set of files each commit touched. In a real repository this comes from `git log --name-only`." },
    { lines: [29, 53], text: "For each edge `pkg → dep`, `pkg` gains one efferent (outgoing) dependency and `dep` one afferent (incoming). Instability is `Ce / (Ca + Ce)`." },
    { lines: [55, 75], text: "Change coupling: map each file to its package directory, deduplicate per commit, and count every pair of packages that changed together." },
    { lines: [77, 84], text: "A helper to check whether a co-changing pair is explained by an explicit import." },
    { lines: [86, 96], text: "The metrics table, sorted for deterministic output. `storage` (I = 0) is maximally stable: five packages break if it changes. `report` (I = 1) can change freely." },
    { lines: [98, 119], text: "Pairs that changed together at least twice. `pricing` and `inventory` changed together three times with **no import between them**: hidden coupling. In the commits you can see why: one change also touched `storage/schema.sql`. They share assumptions about the same table." },
  ],
  failureExperiment: {
    spec: { kind: 'dist', props: { experiment: 'retries' } },
    instructions: md(
      "**Experiment 1 (simulation).** Temporal coupling under failure: in the retries experiment, make the downstream service slow and let the caller retry. Watch load on the slow service multiply while the caller's own requests pile up. Then imagine that chain is the visual's checkout → pricing → inventory path: one slow service at the end makes every service in front of it slow.",
      "**Experiment 2 (diagram).** Open the visual's design in the architecture designer. Delete the `inventory` node and replay the checkout flow: the flow breaks even though checkout never calls inventory directly. Now do the same in the lower-coupling design: placing an order still works; only stock reservation is delayed until inventory returns.",
      "**Experiment 3 (Go, real execution).** Add a commit `{\"users/profile.go\", \"report/daily.go\"}` twice to `commits` and re-run. The new pair appears as **explained by an import** (`report` imports `users`). Then add `{\"pricing/rules.go\", \"users/profile.go\"}` twice: it is flagged as hidden coupling. Investigate such pairs before they become an incident.",
    ),
  },
  production: md(
    "- **Track the import graph in CI**: generate it with `go list` and fail the build on new edges into packages that should stay stable (see the fitness functions lesson).\n- **Mine change coupling periodically**: a quarterly look at files and packages that change together often finds a misplaced boundary faster than any review.\n- **Watch deployment coupling**: if releases regularly need \"deploy A, then B, then C\", record it; it means a contract changed incompatibly or a boundary is wrong.\n- **Measure temporal coupling with tracing**: distributed traces show the depth and fan-out of synchronous calls per request. Long critical paths are candidates for caching, events or merging services.\n- **Own every table**: one service or module writes each table. Others get data through an API or events, never by reading the table.",
  ),
  mistakes: [
    {
      title: 'A control flag that leaks the callee\'s internals',
      wrong: `// caller must know Save has a validation step it can skip
repo.Save(user, true)`,
      right: `repo.Save(user)              // always validates
repo.ImportTrusted(user)     // a separate, named operation`,
      explanation: "A boolean that changes what a function does is control coupling: every caller depends on the callee's internal steps, and the call site is unreadable. Name the two behaviors as two functions.",
    },
    {
      title: 'Two services sharing one table',
      explanation: "The schema becomes a public API nobody versioned. Inventory renames a column and pricing breaks at runtime, with no compile error and no contract test. Give the table one owner and expose what others need through an API or events.",
    },
    {
      title: 'A `common` or `util` package imported by everything',
      wrong: `import "example.com/shop/common" // money, http helpers, config, user types...`,
      right: `import (
	"example.com/shop/money"
	"example.com/shop/httpx"
)`,
      explanation: "Low cohesion (unrelated things together) plus maximal afferent coupling: any change to `common` rebuilds and risks everything. Split it by purpose; small focused packages can each stay stable.",
    },
    {
      title: 'Mistaking event-driven for decoupled',
      explanation: "Moving a call onto a queue removes temporal coupling but not schema or domain coupling. If every consumer parses every field of `OrderPlaced` and breaks when it changes, the services are still tightly coupled through the message format.",
    },
  ],
  bestPractices: [
    "Group code by the reason it changes (capability), not by technical type.",
    "Prefer narrow data coupling: pass the values a function needs, not whole records or behavior flags.",
    "Make stable, widely imported packages small and abstract; keep volatile code at the edges.",
    "Use the import graph for explicit coupling and change history for hidden coupling.",
    "Between services, remove temporal coupling where staleness is acceptable, and give every table a single owner.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'What instability values does this print?',
      code: `package main

import "fmt"

func main() {
	deps := map[string][]string{"web": {"orders", "auth"}, "orders": {"db"}, "auth": {"db"}}
	ca := map[string]int{}
	for _, ds := range deps {
		for _, d := range ds {
			ca[d]++
		}
	}
	for _, p := range []string{"web", "orders", "db"} {
		ce := len(deps[p])
		fmt.Printf("%s I=%.2f\\n", p, float64(ce)/float64(ce+ca[p]))
	}
}`,
      answer: `web I=1.00
orders I=0.50
db I=0.00`,
      explanation: "`web` imports two packages and nothing imports it (2/2). `orders` imports one and is imported once (1/2). `db` is imported twice and imports nothing (0/2): the most stable package.",
    },
    {
      kind: 'mcq',
      prompt: 'Checkout calls pricing synchronously, and pricing calls inventory synchronously. Inventory is down. What kind of coupling makes checkout fail?',
      options: ['Stamp coupling', 'Temporal coupling', 'Content coupling', 'Location coupling'],
      answer: 1,
      explanation: "Checkout needs inventory to be up at the same moment, through pricing. A queue, a cache or a local snapshot would decouple them in time.",
    },
    {
      kind: 'mcq',
      prompt: 'Two packages changed together in 9 of the last 10 commits that touched either, and neither imports the other. What is the most likely explanation?',
      options: [
        'They are perfectly decoupled',
        'They share a hidden assumption (a table, a file format, a duplicated rule) that is not visible in the code structure',
        'The Go compiler is caching stale builds',
        'They should be merged into `util`',
      ],
      answer: 1,
      explanation: "Change coupling without a code dependency usually means implicit coupling through data or duplicated knowledge. Either make the dependency explicit or move the shared knowledge into one owner.",
    },
    {
      kind: 'findbug',
      prompt: 'Which line introduces control coupling?',
      code: `package billing

func Charge(c Customer, cents int) error {
	return charge(c.ID, cents, false)
}

func Refund(c Customer, cents int) error {
	return charge(c.ID, -cents, true)
}

func charge(id string, cents int, skipFraudCheck bool) error {
	if !skipFraudCheck {
		if err := fraudCheck(id, cents); err != nil {
			return err
		}
	}
	return gateway.Send(id, cents)
}`,
      bugLines: [11],
      explanation: "The `skipFraudCheck` flag steers the callee's internal logic, so every caller must know about the fraud check. Here `charge` is unexported, so the coupling stays inside one package and costs little; exported, it would spread that knowledge to callers everywhere. Splitting into separate operations (or making the check a step the caller composes) removes it.",
    },
  ],
  exercises: [
    {
      id: 'b2-coupling-metrics',
      title: 'Package coupling metrics',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement `Metrics(g)` for an import graph `map[package][]imported`:",
        "- **Ce** of a package: the number of **distinct** packages it imports (ignore a package importing itself).\n- **Ca** of a package: the number of distinct packages that import it.\n- **I** = `Ce / (Ca + Ce)`, or 0 when both are 0.\n- Every package that appears anywhere, as a key or only as a dependency, must be in the result.",
      ),
      starter: `package main

import (
	"fmt"
	"sort"
)

type Metric struct {
	Ca, Ce int     // afferent (incoming) and efferent (outgoing) coupling
	I      float64 // instability = Ce / (Ca + Ce); 0 when Ca+Ce == 0
}

// Metrics computes Ca, Ce and I for every package that appears in g,
// either as a key or as a dependency. Duplicate edges count once and
// a package importing itself is ignored.
func Metrics(g map[string][]string) map[string]Metric {
	// TODO: count each distinct, non-self edge once: Ce for the importer,
	// Ca for the imported package. Include packages that only appear as
	// dependencies. Then compute I.
	return map[string]Metric{}
}

func main() {
	m := Metrics(map[string][]string{"api": {"domain", "db"}, "db": {"domain"}})
	keys := []string{}
	for k := range m {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	for _, k := range keys {
		fmt.Printf("%s Ca=%d Ce=%d I=%.2f\\n", k, m[k].Ca, m[k].Ce, m[k].I)
	}
}`,
      solution: `package main

import (
	"fmt"
	"sort"
)

type Metric struct {
	Ca, Ce int     // afferent (incoming) and efferent (outgoing) coupling
	I      float64 // instability = Ce / (Ca + Ce); 0 when Ca+Ce == 0
}

// Metrics computes Ca, Ce and I for every package that appears in g,
// either as a key or as a dependency. Duplicate edges count once and
// a package importing itself is ignored.
func Metrics(g map[string][]string) map[string]Metric {
	m := map[string]Metric{}
	for pkg, deps := range g {
		if _, ok := m[pkg]; !ok {
			m[pkg] = Metric{}
		}
		seen := map[string]bool{}
		for _, d := range deps {
			if d == pkg || seen[d] {
				continue
			}
			seen[d] = true
			x := m[pkg]
			x.Ce++
			m[pkg] = x
			y := m[d]
			y.Ca++
			m[d] = y
		}
	}
	for pkg, x := range m {
		if x.Ca+x.Ce > 0 {
			x.I = float64(x.Ce) / float64(x.Ca+x.Ce)
		}
		m[pkg] = x
	}
	return m
}

func main() {
	m := Metrics(map[string][]string{"api": {"domain", "db"}, "db": {"domain"}})
	keys := []string{}
	for k := range m {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	for _, k := range keys {
		fmt.Printf("%s Ca=%d Ce=%d I=%.2f\\n", k, m[k].Ca, m[k].Ce, m[k].I)
	}
}`,
      hints: [
        "Initialize `m[pkg]` for every key first so packages with no edges still appear.",
        "Use a `seen` set per package to skip duplicate dependencies, and `continue` when `d == pkg`.",
        "Map values are copies: read `x := m[k]`, modify `x`, write `m[k] = x`.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"math"
	"testing"
)

func TestMetrics(t *testing.T) {
	g := map[string][]string{
		"api":    {"domain", "db", "domain"}, // duplicate edge counts once
		"db":     {"domain", "db"},           // self-import ignored
		"domain": {},
		"tools":  nil,
	}
	m := Metrics(g)
	want := map[string]Metric{
		"api":    {Ca: 0, Ce: 2, I: 1},
		"db":     {Ca: 1, Ce: 1, I: 0.5},
		"domain": {Ca: 2, Ce: 0, I: 0},
		"tools":  {Ca: 0, Ce: 0, I: 0},
	}
	if len(m) != len(want) {
		t.Fatalf("got %d packages %v, want %d", len(m), m, len(want))
	}
	for pkg, w := range want {
		got, ok := m[pkg]
		if !ok {
			t.Fatalf("package %q missing", pkg)
		}
		if got.Ca != w.Ca || got.Ce != w.Ce || math.Abs(got.I-w.I) > 1e-9 {
			t.Errorf("%s = %+v, want %+v", pkg, got, w)
		}
	}
}

func TestDependencyOnlyPackagesAppear(t *testing.T) {
	m := Metrics(map[string][]string{"cmd": {"log"}})
	if got := m["log"]; got.Ca != 1 || got.Ce != 0 || got.I != 0 {
		t.Fatalf("log = %+v, want Ca=1 Ce=0 I=0", got)
	}
	if got := m["cmd"]; got.I != 1 {
		t.Fatalf("cmd = %+v, want I=1", got)
	}
}` },
      expectedOutputDescription: 'Both tests pass: duplicates and self-imports are ignored and dependency-only packages appear.',
    },
  ],
  realWorld: md(
    "- The C2 wiki page [CouplingAndCohesion](https://wiki.c2.com/?CouplingAndCohesion) collects the classic definitions and many practitioners' takes on them.\n- [connascence.io](https://connascence.io/) catalogs the forms of connascence with examples and the rule of thumb that strong connascence should stay local.\n- The \"database per service\" pattern in Chris Richardson's catalog ([microservices.io](https://microservices.io/patterns/data/database-per-service.html)) exists precisely to remove schema coupling between services; the monoliths lesson in this module covers it.\n- In Go, the toolchain itself enforces some cohesion boundaries: `internal/` packages can only be imported from within the tree rooted at their parent ([Go command docs](https://pkg.go.dev/cmd/go#hdr-Internal_packages)), which prevents content coupling from outside a module's subtree.",
  ),
  goConnection: {
    lessons: ['l2-packages', 'l2-exported-identifiers', 'l2-internal-packages', 'l2-maps', 'l3-package-naming', 'l3-package-api', 'l7-packages-api-design'],
    note: md(
      "Go gives you coupling controls at the language level: **unexported identifiers** stop other packages reaching into a package's internals, `internal/` directories stop packages outside the parent's tree (including other modules) from importing it at all, and the compiler **forbids import cycles**, so the package graph is always a DAG you can measure. Package names are part of cohesion: the Go blog's [Package names](https://go.dev/blog/package-names) advice to avoid `util`, `common` and `misc` is a cohesion rule. The example's `map` updates (`x := m[k]; x.Ce++; m[k] = x`) are needed because struct values in maps are not addressable.",
    ),
  },
  summary: [
    'Coupling is how much modules depend on each other; cohesion is how well a module\'s contents belong together.',
    'Inside code: prefer data coupling; avoid control, common and content coupling.',
    'Between services, watch temporal, deployment, schema and domain coupling.',
    'Measure with Ca, Ce and instability on the import graph, and find hidden coupling from change history.',
    'Lowering coupling usually costs something (staleness, duplication, a broker); reduce the coupling that hurts.',
  ],
  furtherReading: [
    { title: 'Connascence', url: 'https://connascence.io/', kind: 'tutorial' },
    { title: 'Coupling and Cohesion (C2 wiki)', url: 'https://wiki.c2.com/?CouplingAndCohesion', kind: 'blog' },
    { title: 'Package names (Go blog)', url: 'https://go.dev/blog/package-names', kind: 'official' },
    { title: 'go list (cmd/go)', url: 'https://pkg.go.dev/cmd/go#hdr-List_packages_or_modules', kind: 'official' },
    { title: 'Pattern: Database per service', url: 'https://microservices.io/patterns/data/database-per-service.html', kind: 'blog', note: "Chris Richardson's pattern catalog" },
  ],
	thinking: {
		model: 'Coupling is how far a change ripples; cohesion is whether the things that change together live together. The test is simple and empirical: pick a likely change and count how many places you must touch. One place means good boundaries; five places across three teams means the boundary is drawn in the wrong spot.',
		questions: [
			'When this feature changes, how many packages, services or teams must change with it?',
			'What does the caller need to know about the callee: just data, a whole struct, or how it works inside?',
			'Must both sides be running at the same time (temporal coupling), deployed together, or share a schema?',
			'Do files that always change together in git history live in different modules?',
			'Which coupling here is actually causing pain, and what would removing it cost?',
		],
		approach: [
			'List the changes you expect in the next year and trace each one through the code to see what it touches.',
			'Use git history to find files and services that change together across boundaries (hidden coupling).',
			'Check the package import graph: what depends on what, and which packages everything imports.',
			'Move code so that things changing together sit together; replace control flags and shared tables with narrower contracts.',
			'Stop when the remaining coupling is cheap; some coupling is the point of a system.',
		],
		rulesOfThumb: [
			'Pass the data a function needs, not a whole struct or a flag telling it how to behave.',
			'A `util` or `common` package imported everywhere couples everything to everything; split it by purpose.',
			'Two services that share a table are coupled at the schema even if they never call each other.',
			'Switching from calls to events removes temporal coupling but keeps schema and semantic coupling.',
		],
		misconceptions: [
			{ myth: 'Event-driven systems are decoupled.', reality: 'Consumers still depend on the event format and meaning; changing them can break consumers you cannot even see.' },
		],
		models: ['boundaries-and-contracts', 'change-one-thing', 'name-the-tradeoff'],
	},
}
