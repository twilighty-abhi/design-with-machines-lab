import type { Lesson } from '../../../../types/content.ts'
import { fence, md } from './md.ts'

export const lesson: Lesson = {
  id: 'b2-doc-c4-diagrams',
  moduleId: 'b2-m7-documentation',
  title: 'Diagrams that communicate: the C4 model',
  minutes: 12,
  glossary: ['sd-c4-model', 'sd-system-context-diagram', 'sd-container-diagram'],
  objectives: [
    'Name the C4 abstractions (person, software system, container, component, code) and the diagram for each level',
    'Draw a system context diagram and a container diagram for the same system, each for its audience',
    'Apply the C4 notation rules that make a diagram readable on its own: titles, legends, labeled one-way relationships, technologies',
    'Keep diagrams honest by deriving them from one model and checking them against reality',
  ],
  skills: ['architecture'],
  intro: md(
    "Most architecture diagrams fail in the same ways: boxes with no explanation, unlabeled arrows that could mean \"calls\", \"depends on\" or \"sends data to\", and a mix of levels (a user, a Kafka topic and a Go struct on the same page). The reader cannot tell what they are looking at, and the diagram goes out of date the week after it is drawn.",
    "The **C4 model**, created by Simon Brown ([c4model.com](https://c4model.com/)), fixes the first problem with a small set of **abstractions** and a **zoom level** for each. People use **software systems**; a software system is made of **containers** (applications and data stores, each a separately running thing); a container is made of **components**; components are implemented by **code**. Each level gets one diagram type: system context, container, component, code.",
    "C4 is notation- and tool-independent: boxes and lines are fine, as long as every diagram has a title, a key, labeled one-way relationships and the technology of each container. The second problem, staleness, is handled by keeping fewer diagrams and generating them from a model where possible.",
  ),
  analogy: md(
    "Think of an online map. Zoomed out, you see countries and the roads between them; zoom in and you see a city's districts; zoom in again and you see streets, then buildings. Each zoom level answers different questions for different people, and nobody expects a country map to show house numbers.",
    "C4 does the same for software: the context diagram is the country map (for everyone), the container diagram is the city map (for engineers and operators), and component diagrams are street maps you only print when you need to navigate one area.",
  ),
  visual: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Level 1, system context: the Shop and its neighbours',
        design: {
          nodes: [
            { id: 'customer', kind: 'client', label: 'Customer [person]', x: 130, y: 300, config: { description: 'Buys products online' } },
            { id: 'shop', kind: 'go-service', label: 'Shop [software system]', x: 470, y: 300, config: { description: 'Lets customers browse, order and pay', scope: 'the system this diagram is about' } },
            { id: 'psp', kind: 'external-api', label: 'Payment provider [external system]', x: 820, y: 170, config: { description: 'Charges cards' } },
            { id: 'mail', kind: 'external-api', label: 'Email service [external system]', x: 820, y: 430, config: { description: 'Delivers receipts' } },
          ],
          edges: [
            { id: 'c-s', from: 'customer', to: 'shop', protocol: 'https', label: 'places orders using' },
            { id: 's-p', from: 'shop', to: 'psp', protocol: 'https', label: 'charges cards using' },
            { id: 's-m', from: 'shop', to: 'mail', protocol: 'tcp', label: 'sends receipts using (SMTP)' },
          ],
          flows: [
            {
              id: 'order', name: 'A customer places an order', steps: [
                { edge: 'c-s', note: 'the whole Shop is one box at this level' },
                { edge: 's-p', note: 'external dependency: who owns it, what if it is down?' },
                { edge: 's-p', reverse: true },
                { edge: 's-m', note: 'receipt' },
                { edge: 's-m', reverse: true },
                { edge: 'c-s', reverse: true },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "A system context diagram shows **one** software system as a single box, the people who use it and the other systems it depends on. No technologies inside the box, no databases, no queues: it is meant for everyone, including non-technical stakeholders. C4 recommends it for every team. The useful questions it answers are about scope and dependencies: which external systems can break us, and whose are they?",
    ),
  },
  internals: md(
    "### The abstractions",
    "- **Person**: a human user or role (customer, support agent).\n- **Software system**: the highest level of abstraction that delivers value, usually owned by one team. Yours, or an external one you depend on.\n- **Container**: in C4's words, \"something that needs to be running in order for the overall software system to work\": a server-side application, a single-page app, a mobile app, a database, a bucket, a queue. **Not** a Docker container; it is a runtime boundary, and deployment is a separate concern.\n- **Component**: a grouping of related functionality behind an interface inside one container (in Go, often a package such as `orders` or `billing`).\n- **Code**: types and functions. C4 does not recommend drawing this level for long-lived documentation; IDEs generate it on demand.",
    "### The four core diagrams",
    "1. **System context**: scope = one software system; for everyone. Recommended for all teams.\n2. **Container**: zoom into the system boundary; shows the containers, their technology choices and how they communicate. Recommended for all teams.\n3. **Component**: zoom into one container. Create it only if it adds value, and consider generating it.\n4. **Code**: usually skipped.",
    "Supporting diagrams cover what the core ones deliberately leave out: **system landscape** (many systems in an organisation), **dynamic** (the order of interactions for one use case, like the flows in this course's diagrams) and **deployment** (how containers map to infrastructure: clusters, replicas, load balancers, regions, per environment).",
    "### Notation rules that make diagrams readable",
    "From C4's notation guidance: every diagram has a **title** naming its type and scope, and a **key/legend**; every element has a name, its **type**, a short **description**, and for containers and components the **technology**; every line is a **one-way** relationship with a **label** consistent with its direction (\"reads from and writes to\", \"sends emails using\"), plus the protocol where relevant. The test: can someone understand the diagram without you in the room?",
  ),
  deepDive: md(
    "### Diagrams as code",
    "Drawing tools produce pictures; a **model** produces views. With a model you define each element and relationship once and derive every diagram from it, so a renamed container changes everywhere. Structurizr (Simon Brown's tooling) uses a DSL for this; PlantUML and Mermaid have C4 extensions. A minimal Structurizr DSL workspace:",
    fence(`workspace {
    model {
        customer = person "Customer"
        shop = softwareSystem "Shop" {
            api = container "API" "Order and payment endpoints" "Go"
            db  = container "Database" "Orders and customers" "PostgreSQL"
        }
        customer -> api "Places orders using" "JSON/HTTPS"
        api -> db "Reads from and writes to" "SQL"
    }
    views {
        systemContext shop { include * }
        container shop { include * }
    }
}`, 'text'),
    "The example program below does the same thing in Go: one model, two derived views.",
    "### Keeping diagrams honest",
    "A diagram is a claim about the system. Compare it with evidence: dependencies declared in code or deployment config, or calls observed in distributed traces. Relationships that are drawn but never observed are **stale**; relationships observed but not drawn are **undocumented** (often a shortcut someone added). This lesson's exercise implements that check.",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Level 2, containers: inside the Shop',
        design: {
          nodes: [
            { id: 'customer', kind: 'client', label: 'Customer [person]', x: 90, y: 150 },
            { id: 'spa', kind: 'client', label: 'Web app [container: TypeScript, React]', x: 90, y: 400, config: { description: 'Runs in the customer\'s browser' } },
            { id: 'api', kind: 'go-service', label: 'API [container: Go, net/http]', x: 380, y: 400, config: { description: 'Order and payment endpoints' } },
            { id: 'db', kind: 'postgres', label: 'Database [container: PostgreSQL]', x: 640, y: 400, config: { description: 'Orders, customers, payments' } },
            { id: 'worker', kind: 'worker', label: 'Billing worker [container: Go]', x: 640, y: 150, config: { description: 'Charges new orders and sends receipts', schedule: 'polls for new orders every minute' } },
            { id: 'psp', kind: 'external-api', label: 'Payment provider [external system]', x: 900, y: 150 },
            { id: 'mail', kind: 'external-api', label: 'Email service [external system]', x: 900, y: 400 },
          ],
          edges: [
            { id: 'c-spa', from: 'customer', to: 'spa', protocol: 'https', label: 'places orders using' },
            { id: 'spa-api', from: 'spa', to: 'api', protocol: 'https', label: 'calls (JSON/HTTPS)' },
            { id: 'api-db', from: 'api', to: 'db', protocol: 'sql', label: 'reads and writes' },
            { id: 'w-db', from: 'worker', to: 'db', protocol: 'sql', label: 'reads new orders' },
            { id: 'w-psp', from: 'worker', to: 'psp', protocol: 'https', label: 'charges cards using' },
            { id: 'w-mail', from: 'worker', to: 'mail', protocol: 'tcp', label: 'sends receipts using (SMTP)' },
          ],
          flows: [
            {
              id: 'order', name: 'Placing an order (dynamic view)', steps: [
                { edge: 'c-spa', note: 'customer clicks "Buy"' },
                { edge: 'spa-api', note: 'POST /orders' },
                { edge: 'api-db', note: 'INSERT order (status: unpaid)' },
                { edge: 'api-db', reverse: true },
                { edge: 'spa-api', reverse: true, note: '201 Created' },
              ],
            },
            {
              id: 'billing', name: 'Billing an order (dynamic view)', steps: [
                { edge: 'w-db', note: 'SELECT unpaid orders' },
                { edge: 'w-db', reverse: true },
                { edge: 'w-psp', note: 'charge' },
                { edge: 'w-psp', reverse: true },
                { edge: 'w-mail', note: 'receipt' },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "The container diagram zooms into the Shop box from the context diagram. Each container names its **technology**, each line says what it means and over which protocol, and the external systems from level 1 reappear at the edges. The validator panel will complain about a single API instance and a database without a replica: that is correct, and it is also **not this diagram's job**. C4 deliberately leaves replication, load balancers and failover to **deployment diagrams**, one per environment, because they differ between production, staging and a laptop.",
    ),
  },
  tradeoffs: md(
    "- **Few diagrams vs many.** Context and container diagrams change rarely and are worth maintaining by hand. Component and code diagrams change with every refactor; draw them only for a specific discussion, or generate them.\n- **Drawing tool vs model as code.** A whiteboard or drawing tool is fastest for exploring options with people in the room. A model (Structurizr DSL, or your own as in the example) costs setup and a learning curve but keeps several views consistent and can be reviewed in pull requests.\n- **Precision vs readability.** Every relationship and every container makes the diagram truer and harder to read. A container diagram with forty boxes is a sign the system boundary is wrong or the audience is unclear; split by subsystem or use a system landscape diagram.\n- **C4 vs other notations.** UML and ArchiMate are richer and standardised, and some organisations require them. C4 trades expressiveness for a low learning curve; its rules about titles, legends and labeled lines improve any notation.",
  ),
  example: {
    runnable: true,
    code: `package main

import "fmt"

// One model, many views: the C4 idea in a few types.
type Element struct {
	ID, Name string
	Kind     string // "person", "system" or "container"
	Tech     string // containers only
	Parent   string // the system a container belongs to
}

type Rel struct{ From, To, Desc string }

var elements = []Element{
	{ID: "customer", Name: "Customer", Kind: "person"},
	{ID: "shop", Name: "Shop", Kind: "system"},
	{ID: "spa", Name: "Web app", Kind: "container", Tech: "TypeScript, React", Parent: "shop"},
	{ID: "api", Name: "API", Kind: "container", Tech: "Go, net/http", Parent: "shop"},
	{ID: "worker", Name: "Billing worker", Kind: "container", Tech: "Go", Parent: "shop"},
	{ID: "db", Name: "Database", Kind: "container", Tech: "PostgreSQL", Parent: "shop"},
	{ID: "psp", Name: "Payment provider", Kind: "system"},
	{ID: "mail", Name: "Email service", Kind: "system"},
}

var rels = []Rel{
	{"customer", "spa", "places orders using"},
	{"spa", "api", "calls (JSON/HTTPS)"},
	{"api", "db", "reads and writes (SQL)"},
	{"worker", "db", "reads new orders (SQL)"},
	{"worker", "psp", "charges cards (HTTPS)"},
	{"worker", "mail", "sends receipts (SMTP)"},
}

var byID = map[string]Element{}

// lift maps an element to what a system context diagram shows: containers
// collapse into their system; people and systems stay as they are.
func lift(id string) Element {
	e := byID[id]
	if e.Kind == "container" {
		return byID[e.Parent]
	}
	return e
}

func contextView(system string) {
	fmt.Println("System context:", byID[system].Name)
	seen := map[[2]string]bool{}
	for _, r := range rels {
		from, to := lift(r.From), lift(r.To)
		key := [2]string{from.ID, to.ID}
		if from.ID == to.ID || seen[key] {
			continue // internal to one system, or already drawn
		}
		seen[key] = true
		fmt.Printf("  %s -> %s: %s\\n", from.Name, to.Name, r.Desc)
	}
}

func containerView(system string) {
	fmt.Println("Containers:", byID[system].Name)
	for _, e := range elements {
		if e.Parent == system {
			fmt.Printf("  [%s] %s\\n", e.Name, e.Tech)
		}
	}
	for _, r := range rels {
		fmt.Printf("  %s -> %s: %s\\n", byID[r.From].Name, byID[r.To].Name, r.Desc)
	}
}

func main() {
	for _, e := range elements {
		byID[e.ID] = e
	}
	contextView("shop")
	containerView("shop")
}`,
    expectedOutput: `System context: Shop
  Customer -> Shop: places orders using
  Shop -> Payment provider: charges cards (HTTPS)
  Shop -> Email service: sends receipts (SMTP)
Containers: Shop
  [Web app] TypeScript, React
  [API] Go, net/http
  [Billing worker] Go
  [Database] PostgreSQL
  Customer -> Web app: places orders using
  Web app -> API: calls (JSON/HTTPS)
  API -> Database: reads and writes (SQL)
  Billing worker -> Database: reads new orders (SQL)
  Billing worker -> Payment provider: charges cards (HTTPS)
  Billing worker -> Email service: sends receipts (SMTP)`,
  },
  walkthrough: [
    { lines: [5, 13], text: "The **model**: elements with a C4 kind, a technology for containers and a parent system; relationships with a one-way description." },
    { lines: [15, 33], text: "The Shop system, its four containers, one person and two external systems, and six relationships. This is the only place anything is defined." },
    { lines: [37, 45], text: "`lift` is the zoom-out: a container is replaced by the system it belongs to. People and systems are already at context level." },
    { lines: [47, 59], text: "The **context view** lifts both ends of every relationship, drops the ones that become internal (API → Database is inside the Shop) and deduplicates by pair, keeping the first description. Six relationships become three." },
    { lines: [61, 71], text: "The **container view** lists the system's containers with their technologies, then every relationship at container level." },
    { lines: [73, 79], text: "Both views come from the same data. Rename the Database container once and both diagrams change; there is no second drawing to forget." },
  ],
  failureExperiment: {
    instructions: md(
      "**Experiment 1 (Go, real execution): a level mix-up.** In the example, change the Database element to `{ID: \"db\", Name: \"Database\", Kind: \"system\"}` (no parent). Run it. The context view now shows `Shop -> Database` as if the database were an external system owned by someone else, and the container view no longer lists it. Mis-classifying an element is the most common C4 mistake, and a model makes it visible immediately.",
      "**Experiment 2 (Go): drift.** Add `{\"api\", \"psp\", \"refunds (HTTPS)\"}` to `rels` as if a developer had added refunds straight from the API. The context view is unchanged (the Shop already depends on the payment provider), but the container view gains a new line. Ask: which diagram would have warned a reviewer that a second container now holds payment credentials? Then do the exercise, which detects such drift automatically.",
      "**Experiment 3 (designer).** Open the container diagram above with the validator findings visible. Sort the findings into \"belongs in a deployment diagram\" (single instances, no replica) and \"might deserve a box on this diagram\" (no monitoring: if operating the Shop depends on an observability system, that is an external system or container worth showing). Only the second kind should change this diagram.",
    ),
  },
  production: md(
    "- **Keep the context and container diagrams next to the code** (in the repository's `docs/`), and update them in the same pull request that changes a container or an external dependency.\n- **Generate where you can**: views from a model, component diagrams from package structure, and drift reports from tracing data or deployment manifests.\n- **Link diagrams and decisions**: put ADR numbers on the elements they shaped, and link the diagrams from the ADRs.\n- **Write for the audience**: the context diagram goes into onboarding docs and incident runbooks (which external systems can take us down?); the container diagram goes into design reviews and on-call docs.\n- **Date or version diagrams** so readers can tell how old the picture is, and delete diagrams nobody maintains: a wrong diagram is worse than none.",
  ),
  mistakes: [
    {
      title: 'Unlabeled, ambiguous arrows',
      explanation: "An arrow from API to Database could mean \"calls\", \"depends on\" or \"data flows\". C4's rule: each line is one-way and labeled with what it does (\"reads from and writes to\") and, for containers, how (\"SQL/TCP\"). Two-way traffic gets two lines or a label that says so.",
    },
    {
      title: 'Mixing abstraction levels on one diagram',
      explanation: "A diagram with a customer, a Kafka topic, the Go `OrderService` struct and the payment provider answers no one's question. Decide the scope (one system, one container) and the level, and draw only elements at that level plus the immediate neighbours.",
    },
    {
      title: 'Treating C4 containers as Docker containers',
      explanation: "A C4 container is a runtime boundary: an application or data store that must be running for the system to work. Three Docker replicas of the API are still **one** container in C4; how many run and where belongs in a deployment diagram.",
    },
    {
      title: 'No title and no legend',
      explanation: "Without a title (\"Container diagram for the Shop\") and a key explaining shapes, colors and line styles, readers guess. Readers who guess differently make different decisions.",
    },
  ],
  bestPractices: [
    "Start every system with a context diagram and a container diagram; add other levels only when they answer a real question.",
    "Give every diagram a title with its type and scope, and a legend.",
    "Name, type, describe and (for containers and components) state the technology of every element.",
    "Make every relationship one-way and labeled, including the protocol between containers.",
    "Derive views from one model where you can, and check them against code, config or traces.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'In the C4 model, which of these is a single **container**?',
      options: [
        'Three Docker replicas of the same Go API behind a load balancer',
        'The `billing` package inside the Go API',
        'The whole online shop, including its database',
        'The customer using the shop',
      ],
      answer: 0,
      explanation: "A C4 container is an application or data store that has to run for the system to work. The number of instances is a deployment detail, so three replicas are one container. The package is a component, the shop is a software system and the customer is a person.",
    },
    {
      kind: 'predict',
      prompt: 'Containers are lifted to their system, internal relationships are dropped and pairs are deduplicated. What does it print?',
      code: `package main

import "fmt"

func main() {
	rels := [][2]string{{"spa", "api"}, {"api", "db"}, {"worker", "db"}, {"worker", "psp"}, {"api", "psp"}}
	parent := map[string]string{"spa": "shop", "api": "shop", "db": "shop", "worker": "shop"}
	lift := func(id string) string {
		if p, ok := parent[id]; ok {
			return p
		}
		return id
	}
	seen := map[[2]string]bool{}
	for _, r := range rels {
		a, b := lift(r[0]), lift(r[1])
		if a == b {
			continue
		}
		seen[[2]string{a, b}] = true
	}
	fmt.Println(len(rels), len(seen))
}`,
      answer: `5 1`,
      explanation: "Three relationships are internal to the shop and disappear at context level. The two calls to the payment provider (from the worker and from the API) both become `shop -> psp`, one line. The context diagram hides **which** container talks to the provider; that is exactly the container diagram's job.",
    },
    {
      kind: 'findbug',
      prompt: "This model generates the Shop's diagrams, but the system context diagram shows the Shop's own database as an external system. Which line is wrong?",
      code: `var elements = []Element{
	{ID: "customer", Name: "Customer", Kind: "person"},
	{ID: "shop", Name: "Shop", Kind: "system"},
	{ID: "api", Name: "API", Kind: "container", Tech: "Go", Parent: "shop"},
	{ID: "db", Name: "Database", Kind: "system", Tech: "PostgreSQL"},
	{ID: "psp", Name: "Payment provider", Kind: "system"},
}`,
      bugLines: [5],
      explanation: "The database is part of the Shop, so it is a **container** with `Parent: \"shop\"`. Modeled as a system, it is drawn on the context diagram as a separate external dependency, and the container diagram omits it.",
    },
    {
      kind: 'mcq',
      prompt: 'Where does C4 put "the API runs 3 replicas behind a load balancer in two availability zones"?',
      options: [
        'The system context diagram',
        'The container diagram',
        'A deployment diagram, one per environment',
        'The code diagram',
      ],
      answer: 2,
      explanation: "Container diagrams deliberately say little about clustering, load balancers, replication and failover, because those vary by environment. Deployment diagrams map containers onto infrastructure for a given environment.",
    },
  ],
  exercises: [
    {
      id: 'b2-c4-drift',
      title: 'Detect diagram drift',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "A container diagram is a claim about the system. Implement `Drift(diagram, observed)`, comparing the relationships drawn in the diagram with the relationships observed in reality (from code, config or traces):",
        "- **stale**: pairs drawn in the diagram but never observed\n- **undocumented**: pairs observed but not drawn\n- compare only `From -> To` (descriptions differ and are ignored); direction matters\n- return each list **sorted** and **without duplicates**, formatted `\"from -> to\"`",
      ),
      starter: `package main

import "fmt"

// Rel is a dependency between two containers: From calls or uses To.
type Rel struct{ From, To, Desc string }

// Drift compares the relationships drawn in the container diagram with the
// ones observed in reality (from code, config or tracing). Descriptions are
// ignored: only the pair From -> To matters.
//
//	stale:        drawn in the diagram but never observed
//	undocumented: observed but missing from the diagram
//
// Both results are sorted, without duplicates, formatted as "from -> to".
func Drift(diagram, observed []Rel) (stale, undocumented []string) {
	// TODO: build a set of "from -> to" pairs for each side, compare them,
	// and sort both results (slices.Sort).
	return nil, nil
}

func main() {
	stale, undoc := Drift(
		[]Rel{{"api", "db", "SQL"}, {"api", "cache", "RESP"}},
		[]Rel{{"api", "db", "SELECT"}, {"api", "search", "HTTP"}},
	)
	fmt.Println("stale:", stale)
	fmt.Println("undocumented:", undoc)
}`,
      solution: `package main

import (
	"fmt"
	"slices"
)

// Rel is a dependency between two containers: From calls or uses To.
type Rel struct{ From, To, Desc string }

// Drift compares the relationships drawn in the container diagram with the
// ones observed in reality (from code, config or tracing). Descriptions are
// ignored: only the pair From -> To matters.
//
//	stale:        drawn in the diagram but never observed
//	undocumented: observed but missing from the diagram
//
// Both results are sorted, without duplicates, formatted as "from -> to".
func Drift(diagram, observed []Rel) (stale, undocumented []string) {
	pairs := func(rs []Rel) map[string]bool {
		m := map[string]bool{}
		for _, r := range rs {
			m[r.From+" -> "+r.To] = true
		}
		return m
	}
	drawn, seen := pairs(diagram), pairs(observed)
	for p := range drawn {
		if !seen[p] {
			stale = append(stale, p)
		}
	}
	for p := range seen {
		if !drawn[p] {
			undocumented = append(undocumented, p)
		}
	}
	slices.Sort(stale)
	slices.Sort(undocumented)
	return stale, undocumented
}

func main() {
	stale, undoc := Drift(
		[]Rel{{"api", "db", "SQL"}, {"api", "cache", "RESP"}},
		[]Rel{{"api", "db", "SELECT"}, {"api", "search", "HTTP"}},
	)
	fmt.Println("stale:", stale)
	fmt.Println("undocumented:", undoc)
}`,
      hints: [
        "Build a `map[string]bool` of `r.From + \" -> \" + r.To` for each side; duplicates collapse automatically.",
        "Walk one set and look each pair up in the other, in both directions.",
        "Map iteration order is random: sort both results with `slices.Sort` before returning.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"slices"
	"testing"
)

func TestDrift(t *testing.T) {
	diagram := []Rel{
		{"spa", "api", "JSON/HTTPS"},
		{"api", "db", "SQL"},
		{"api", "cache", "RESP"},        // removed from the code last year
		{"worker", "psp", "HTTPS"},
		{"worker", "mail", "SMTP"},
	}
	observed := []Rel{
		{"spa", "api", "GET /orders"},
		{"spa", "api", "POST /orders"}, // same pair twice
		{"api", "db", "SELECT"},
		{"worker", "psp", "POST /charges"},
		{"worker", "mail", "SMTP"},
		{"api", "psp", "POST /refunds"}, // a shortcut nobody drew
		{"worker", "db", "SELECT"},
		{"worker", "db", "UPDATE"},
	}
	stale, undoc := Drift(diagram, observed)
	if want := []string{"api -> cache"}; !slices.Equal(stale, want) {
		t.Errorf("stale = %q, want %q", stale, want)
	}
	if want := []string{"api -> psp", "worker -> db"}; !slices.Equal(undoc, want) {
		t.Errorf("undocumented = %q, want %q", undoc, want)
	}
}

func TestNoDrift(t *testing.T) {
	rels := []Rel{{"a", "b", "x"}, {"b", "c", "y"}}
	stale, undoc := Drift(rels, []Rel{{"b", "c", "other words"}, {"a", "b", ""}})
	if len(stale) != 0 || len(undoc) != 0 {
		t.Fatalf("got stale=%q undocumented=%q, want none (descriptions are ignored)", stale, undoc)
	}
}

func TestDirectionMatters(t *testing.T) {
	stale, undoc := Drift([]Rel{{"a", "b", ""}}, []Rel{{"b", "a", ""}})
	if !slices.Equal(stale, []string{"a -> b"}) || !slices.Equal(undoc, []string{"b -> a"}) {
		t.Fatalf("got stale=%q undocumented=%q; a -> b and b -> a are different relationships", stale, undoc)
	}
}` },
      expectedOutputDescription: 'The removed cache shows up as stale; the API shortcut to the payment provider and the worker writing to the database show up as undocumented.',
    },
  ],
  realWorld: md(
    "- [c4model.com](https://c4model.com/) is the official site by Simon Brown, with definitions of each abstraction, each diagram type (including its scope, audience and whether it is recommended), the [notation](https://c4model.com/diagrams/notation) guidance and a review checklist.\n- [Structurizr](https://structurizr.com/) is Simon Brown's \"models as code\" tooling for C4: a DSL from which several views are generated, so they cannot contradict each other.\n- A generic pattern in larger organisations: each team keeps its system's context and container diagrams in its repository, and a system landscape view is assembled from all of them for architecture reviews.",
  ),
  goConnection: {
    lessons: ['l2-structs', 'l2-maps', 'l3-package-api', 'l7-tracing-concepts', 'l3-testing-basics'],
    note: md(
      "In Go projects the C4 levels map neatly onto things you can see: each `cmd/<name>` binary (and each datastore) is a **container**, packages inside it are **components**, and types and functions are **code**. That makes the lower levels easy to generate: `go list` gives the package graph for component diagrams, and distributed traces (OpenTelemetry spans between services) give observed container relationships, the input of this lesson's drift check.",
    ),
  },
  summary: [
    'C4 has four abstractions (software system, container, component, code) plus people, and one diagram per zoom level.',
    'System context and container diagrams are worth keeping for every system; component and code diagrams only when needed.',
    'A C4 container is a runtime boundary (application or data store), not a Docker container; deployment is a separate diagram.',
    'Readable diagrams have a title, a legend, typed and described elements, technologies and labeled one-way relationships.',
    'Derive views from one model and check them against reality to stop them drifting.',
  ],
  furtherReading: [
    { title: 'The C4 model (Simon Brown)', url: 'https://c4model.com/', kind: 'official' },
    { title: 'C4: System context diagram', url: 'https://c4model.com/diagrams/system-context', kind: 'official' },
    { title: 'C4: Container diagram', url: 'https://c4model.com/diagrams/container', kind: 'official' },
    { title: 'C4: Notation', url: 'https://c4model.com/diagrams/notation', kind: 'official' },
    { title: 'Structurizr', url: 'https://structurizr.com/', kind: 'official' },
  ],
  thinking: {
    model: 'A diagram is a map at one zoom level for one audience. Like a road atlas, you never draw street names on the country page; each C4 level answers one question, and mixing levels is what makes most architecture diagrams unreadable.',
    questions: [
      'Who will read this diagram, and what decision or question should it help them with?',
      'Which zoom level does that need: the system among its users and neighbours, or the deployable parts inside it?',
      'Does every box say what kind of thing it is and what technology it uses?',
      'Does every arrow say what it means, which way it goes and how it travels?',
      'Can someone understand it with no presenter in the room?',
    ],
    approach: [
      'Name the audience and the question first, then pick the single C4 level that answers it.',
      'List the elements at that level only; anything from another level goes on another diagram.',
      'Label each element with name, type, technology and a one-line purpose.',
      'Draw one-way relationships labelled with a verb phrase and protocol.',
      'Add a title and a legend, then check the diagram against the running system or the deployment config.',
    ],
    rulesOfThumb: [
      'Keep a context diagram and a container diagram for every system; draw component diagrams only for a part people struggle to understand.',
      'If you need two arrows between the same boxes, they probably mean different things; label both.',
      'A diagram generated from one model, or kept next to the code, stays honest longer than a drawing in a slide deck.',
      'If the diagram needs a narrator, it is missing labels, not slides.',
    ],
    misconceptions: [
      { myth: 'A C4 container is a Docker container.', reality: 'It is any separately running application or data store; how it is packaged and deployed belongs on a deployment diagram.' },
    ],
    models: ['explain-it-simply', 'boundaries-and-contracts'],
  },
}
