import type { Lesson } from '../../../../types/content.ts'
import { md } from './md.ts'

export const lesson: Lesson = {
  id: 'b2-ddd-bounded-contexts',
  moduleId: 'b2-m3-domain-design',
  title: 'Bounded contexts and context maps',
  minutes: 18,
  glossary: ['sd-bounded-context', 'sd-ubiquitous-language', 'sd-context-map', 'sd-anti-corruption-layer', 'sd-open-host-service', 'sd-published-language', 'sd-conformist', 'sd-shared-kernel'],
  objectives: [
    'Explain ubiquitous language and why one model for the whole business breaks down',
    'Identify bounded contexts from language, ownership and rules, not from database tables',
    'Read and draw a context map: upstream/downstream, customer/supplier, conformist, open host service, published language, anti-corruption layer',
    'Implement an anti-corruption layer in Go that translates a foreign model into your own',
    'Relate bounded contexts to modules and services without assuming one service per context',
  ],
  skills: ['architecture', 'system-design'],
  intro: md(
    "Ask five departments what a **customer** is. Sales says: a company with a credit limit and a sales rep. Shipping says: a name and a delivery address. Support says: a person with tickets and a satisfaction score. Billing says: a legal entity with a tax ID and unpaid invoices. All of them are right, **inside their own context**.",
    "A single shared `Customer` struct that tries to satisfy everyone grows fifty fields, needs four teams to agree on every change, and has rules that contradict each other (is a suspended customer allowed to receive parcels? to be invoiced?). **Domain-driven design** (Eric Evans, *Domain-Driven Design*, 2003) answers with the **bounded context**: an explicit boundary inside which one model and one vocabulary apply consistently. Across boundaries, models are allowed to differ, and the relationships between them are drawn on a **context map**.",
    "This is the strategic half of DDD. It decides where module and service boundaries go, which is the most expensive architecture decision to get wrong.",
  ),
  analogy: md(
    "Think of the word *table* in a restaurant. To the host, a table is a seat count and a reservation time. To the kitchen, \"table 12\" is a batch of tickets to fire together. To the accountant, it is a bill. Each team uses the word precisely and without confusion **inside its own area**; trouble only starts when someone tries to build one form that all three must fill in.",
    "The pass between the kitchen and the floor is a **translation point**: the waiter turns \"two of the usual for the couple by the window\" into ticket codes the kitchen understands. That is an anti-corruption layer.",
  ),
  visual: {
    spec: { kind: 'concept', props: { concept: 'message-queue' } },
    caption: md(
      "Bounded contexts often integrate through a **published language**: events on a queue whose schema is a contract, not anyone's internal model. Watch producers and consumers stay independent: the producer publishes `OrderPlaced` in the agreed shape, each consumer translates it into its own model and can be down without blocking the producer.",
    ),
  },
  internals: md(
    "### Ubiquitous language",
    "Within a context, developers and domain experts use **the same words** in conversation, in code, in tests and in the database: if experts say \"a shipment is *dispatched*\", the method is `Dispatch`, not `UpdateStatus(3)`. Fowler's [UbiquitousLanguage](https://martinfowler.com/bliki/UbiquitousLanguage.html) summarizes Evans: the language is rigorous inside a boundary, and a change in language is a change in the model.",
    "### Bounded context",
    "A [bounded context](https://martinfowler.com/bliki/BoundedContext.html) is the boundary within which a particular model is defined and applicable. Signals that you have crossed one:",
    "- The **same word means different things** (customer, account, product, order status).\n- **Different rules** apply to the same real-world thing (Sales can quote a discontinued product; the Catalog cannot sell it).\n- **Different people** own and change it (different team, different domain expert).\n- **Different rate of change** or different consistency needs.",
    "Contexts are found by listening to language and looking at ownership, **not** by drawing boxes around database tables. A context is a *model* boundary; it may be implemented as a package in a modular monolith, as one service, or (rarely) as several services. One context per team is a common, healthy alignment (Conway's law).",
    "### Context map: how contexts relate",
    "When two contexts integrate, one is usually **upstream** (its model influences the other) and one **downstream** (it depends on the upstream's model). Evans' catalog of relationships (see the [DDD Reference](https://www.domainlanguage.com/ddd/reference/)):",
    "- **Partnership**: two teams succeed or fail together and coordinate changes closely.\n- **Shared kernel**: a small, explicitly shared subset of the model (say, a `Money` type) that both teams change only together.\n- **Customer/supplier**: the downstream team's needs are input to the upstream team's planning.\n- **Conformist**: the downstream simply adopts the upstream model, because it has no leverage or the model is good enough.\n- **Anti-corruption layer (ACL)**: the downstream builds a translation layer so the upstream's model never leaks into its own.\n- **Open host service (OHS)**: the upstream offers a well-defined protocol (an API) for anyone to integrate with.\n- **Published language**: a documented exchange format (an event schema, an industry standard) shared between contexts.\n- **Separate ways**: no integration; duplicate the little you need.",
    "### Anti-corruption layer",
    "An ACL is code in the downstream context that **calls the foreign system and translates** its model into the downstream's terms: renames, unit conversions, status-code mapping, validation and rejection of records it cannot use. The rest of the downstream code never sees the foreign types. Microsoft's [Anti-corruption Layer pattern](https://learn.microsoft.com/en-us/azure/architecture/patterns/anti-corruption-layer) describes the same idea for legacy integration.",
  ),
  deepDive: md(
    "### Bounded context ≠ microservice",
    "Microservice boundaries should not cut through a bounded context (that splits one model across a network). But one context can be a module in a monolith, and a large context can be served by several deployables (an API and a worker sharing the model). Start by finding contexts; decide deployment separately (see *Monoliths, modular monoliths and microservices*).",
    "### Core, supporting and generic subdomains",
    "Evans distinguishes the **core domain** (what makes the business different: pricing for an airline, matching for a marketplace), **supporting** subdomains (necessary, specific, not differentiating) and **generic** ones (auth, invoicing PDFs, email). Invest modeling effort in the core; buy or keep generic ones simple, often integrating as a conformist.",
    "### Event storming",
    "A popular workshop technique (Alberto Brandolini) for discovering contexts: domain experts and engineers put domain events (\"Order placed\", \"Parcel dispatched\") on a wall in time order, then look for clusters where language and ownership change. The clusters are candidate contexts.",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'A context map drawn as services: OHS, published language and an ACL',
        design: {
          nodes: [
            { id: 'shop', kind: 'client', label: 'Web shop', x: 70, y: 300 },
            { id: 'gw', kind: 'api-gateway', label: 'API gateway', x: 220, y: 300, replicas: 2 },
            { id: 'sales', kind: 'microservice', label: 'Sales context', x: 420, y: 170, replicas: 2, config: { owns: 'Order, Customer(credit, rep)', role: 'upstream, open host service' } },
            { id: 'salesdb', kind: 'postgres', label: 'sales DB', x: 420, y: 50, replicas: 2 },
            { id: 'events', kind: 'kafka', label: 'Kafka: OrderPlaced v1 (published language)', x: 620, y: 300, replicas: 3 },
            { id: 'ship', kind: 'microservice', label: 'Shipping context', x: 830, y: 170, replicas: 2, config: { owns: 'Shipment, Recipient', role: 'downstream of Sales and of the CRM' } },
            { id: 'shipdb', kind: 'postgres', label: 'shipping DB', x: 830, y: 50, replicas: 2 },
            { id: 'bill', kind: 'microservice', label: 'Billing context', x: 830, y: 440, replicas: 2, config: { owns: 'Invoice, Account(tax id)', role: 'downstream, conformist to OrderPlaced' } },
            { id: 'billdb', kind: 'postgres', label: 'billing DB', x: 830, y: 560, replicas: 2 },
            { id: 'crm', kind: 'external-api', label: 'Legacy CRM (upstream, no leverage)', x: 600, y: 520 },
            { id: 'mon', kind: 'monitoring', label: 'Monitoring', x: 220, y: 520 },
          ],
          edges: [
            { id: 'c-g', from: 'shop', to: 'gw', protocol: 'https' },
            { id: 'g-s', from: 'gw', to: 'sales', protocol: 'https', label: 'OHS: REST /v1/orders' },
            { id: 's-db', from: 'sales', to: 'salesdb', protocol: 'sql' },
            { id: 's-k', from: 'sales', to: 'events', protocol: 'kafka', async: true, label: 'publishes OrderPlaced' },
            { id: 'k-ship', from: 'events', to: 'ship', protocol: 'kafka', async: true, label: 'translates into Shipment' },
            { id: 'k-bill', from: 'events', to: 'bill', protocol: 'kafka', async: true, label: 'conformist' },
            { id: 'ship-db', from: 'ship', to: 'shipdb', protocol: 'sql' },
            { id: 'bill-db', from: 'bill', to: 'billdb', protocol: 'sql' },
            { id: 'ship-crm', from: 'ship', to: 'crm', protocol: 'https', label: 'ACL: CRM record → Recipient' },
            { id: 's-mon', from: 'sales', to: 'mon', protocol: 'otlp', async: true },
          ],
          flows: [
            {
              id: 'order', name: 'An order crosses three contexts', steps: [
                { edge: 'c-g', note: 'POST /v1/orders' },
                { edge: 'g-s', note: 'Sales speaks its own language: Order, credit check' },
                { edge: 's-db', note: 'order stored in the Sales model' },
                { edge: 's-db', reverse: true },
                { edge: 's-k', note: 'OrderPlaced v1: the published language, not the Sales table' },
                { edge: 'g-s', reverse: true, note: '201 Created; downstream work is asynchronous' },
                { edge: 'c-g', reverse: true },
                { edge: 'k-ship', note: 'Shipping builds a Shipment from the event' },
                { edge: 'ship-crm', note: 'needs the delivery name: asks the CRM through its ACL' },
                { edge: 'ship-crm', reverse: true, note: '"LOVELACE, ADA", country "uk" → Recipient{Ada Lovelace, GB}' },
                { edge: 'ship-db', note: 'Shipment stored in the Shipping model' },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "Each box labeled *context* owns its model and its database. Read the edge labels as a **context map**: Sales is upstream and offers an **open host service** (its REST API) and a **published language** (the `OrderPlaced v1` event schema). Billing is **conformist**: it uses the event as is. Shipping depends on a legacy CRM it cannot influence, so it protects its model with an **anti-corruption layer**. Play the flow and note that no context reads another's tables.",
    ),
  },
  tradeoffs: md(
    "- **Few, large contexts**: less translation code and fewer integration contracts. Cost: the shared model accumulates conflicting rules, and teams block each other on changes.\n- **Many, small contexts**: precise models and independent teams. Cost: every boundary needs a contract, translation, and (if it is a network boundary) eventual consistency and failure handling. Splitting too fine produces contexts that must always change together, which is the sign of a wrong boundary.\n- **Conformist vs ACL**: conforming is cheap and fine when the upstream model is good and stable, or the integration is generic. An ACL costs code and mapping tests but isolates you from a messy, legacy or frequently changing upstream.\n- **Shared kernel**: saves duplication of a genuinely common concept, but couples two teams' release cycles for that part. Keep it tiny.",
    "There is no correct number of contexts. Boundaries follow language and ownership, and they move as the business and team structure change.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"errors"
	"fmt"
	"strconv"
	"strings"
)

// ===== Upstream: the legacy CRM's model (another team owns it) =====

type crmRecord struct {
	CustNo  string // "C-00042"
	Name    string // "LOVELACE, ADA"
	Stat    string // "A" active, "S" suspended, "X" closed
	Country string // "UK", "gb", "DE": not consistently ISO codes
	CredLim string // "1500.00", money as text
}

// ===== Sales context: a customer is someone we extend credit to =====

type SalesCustomer struct {
	ID          string
	CreditCents int
	Billable    bool // suspended customers still pay their invoices
}

// ===== Shipping context: a "customer" is just a parcel recipient =====

type Recipient struct {
	ID      string
	Name    string
	Country string // ISO 3166-1 alpha-2
	CanShip bool
}

// ===== Anti-corruption layer: the only code that knows crmRecord =====

var ErrUnusable = errors.New("crm record unusable")

func customerID(custNo string) (string, error) {
	digits, ok := strings.CutPrefix(custNo, "C-")
	n, err := strconv.Atoi(digits)
	if !ok || err != nil || n <= 0 {
		return "", fmt.Errorf("%w: customer number %q", ErrUnusable, custNo)
	}
	return fmt.Sprintf("cust-%d", n), nil
}

func title(s string) string {
	if s == "" {
		return s
	}
	return strings.ToUpper(s[:1]) + strings.ToLower(s[1:])
}

func toRecipient(r crmRecord) (Recipient, error) {
	id, err := customerID(r.CustNo)
	if err != nil {
		return Recipient{}, err
	}
	last, first, _ := strings.Cut(r.Name, ", ")
	country := strings.ToUpper(r.Country)
	if country == "UK" {
		country = "GB" // the CRM's habit, not ISO 3166
	}
	return Recipient{ID: id, Name: title(first) + " " + title(last), Country: country, CanShip: r.Stat == "A"}, nil
}

func toSalesCustomer(r crmRecord) (SalesCustomer, error) {
	id, err := customerID(r.CustNo)
	if err != nil {
		return SalesCustomer{}, err
	}
	whole, frac, _ := strings.Cut(r.CredLim, ".")
	if len(frac) > 2 {
		return SalesCustomer{}, fmt.Errorf("%w: credit limit %q", ErrUnusable, r.CredLim)
	}
	w, err1 := strconv.Atoi(whole)
	f, err2 := strconv.Atoi((frac + "00")[:2])
	if err1 != nil || err2 != nil {
		return SalesCustomer{}, fmt.Errorf("%w: credit limit %q", ErrUnusable, r.CredLim)
	}
	return SalesCustomer{ID: id, CreditCents: w*100 + f, Billable: r.Stat != "X"}, nil
}

func main() {
	records := []crmRecord{
		{"C-00042", "LOVELACE, ADA", "A", "uk", "1500.00"},
		{"C-00107", "HOPPER, GRACE", "S", "us", "250.5"},
		{"42", "TURING, ALAN", "A", "GB", "0"},
	}
	for _, r := range records {
		rc, err := toRecipient(r)
		if err != nil {
			fmt.Println("shipping:", err)
			continue
		}
		sc, _ := toSalesCustomer(r)
		fmt.Printf("shipping: %s %q %s canShip=%t\\n", rc.ID, rc.Name, rc.Country, rc.CanShip)
		fmt.Printf("sales:    %s credit=%d billable=%t\\n", sc.ID, sc.CreditCents, sc.Billable)
	}
}`,
    expectedOutput: `shipping: cust-42 "Ada Lovelace" GB canShip=true
sales:    cust-42 credit=150000 billable=true
shipping: cust-107 "Grace Hopper" US canShip=false
sales:    cust-107 credit=25050 billable=true
shipping: crm record unusable: customer number "42"`,
  },
  walkthrough: [
    { lines: [10, 18], text: "The **upstream model**: a legacy CRM record. Names in capitals, ad-hoc status letters, non-ISO country codes, money as text. We do not own it and cannot change it." },
    { lines: [20, 26], text: "The **Sales context's** customer: a credit limit in cents and whether it can be invoiced. Suspended customers are still billable." },
    { lines: [28, 35], text: "The **Shipping context's** \"customer\" is a different model with a different name: a `Recipient` with a display name, an ISO country and whether parcels may go out." },
    { lines: [37, 48], text: "The **anti-corruption layer** starts here. `customerID` turns the CRM's `C-00042` into our own id format and rejects records that do not parse, with a domain error." },
    { lines: [57, 68], text: "`toRecipient` translates names (`LOVELACE, ADA` → `Ada Lovelace`), fixes the CRM's `UK` habit to ISO `GB`, and applies **Shipping's rule**: only status `A` can ship." },
    { lines: [70, 85], text: "`toSalesCustomer` translates the **same record** into Sales' model, with Sales' rule (`X` closed is the only non-billable status) and money parsed into integer cents." },
    { lines: [87, 103], text: "Three records through both translations. The suspended customer can be billed but not shipped to; the malformed record is rejected at the boundary and never enters either model." },
  ],
  failureExperiment: {
    spec: { kind: 'dist', props: { experiment: 'eventual-consistency' } },
    instructions: md(
      "**Experiment 1 (Go, real execution): a leaking model.** In the example, delete `Recipient` and make `toRecipient` return the `crmRecord` itself, then use `r.Stat == \"A\"` directly in `main`. It still works. Now the CRM team renames `Stat` to `Status` and adds a new status `\"P\"` (pending). Count how many places in Shipping must change: every one that touched the field. With the ACL, exactly one function changes, and an unknown status can be rejected or mapped there.",
      "**Experiment 2 (simulation): contexts drift apart in time.** Contexts that integrate through events are **eventually consistent**. In the simulator, write a value on one node and read it immediately from another: the read is stale until replication arrives. That is exactly what happens when Sales has accepted an order and Shipping has not yet consumed `OrderPlaced`. Your UI and support processes must tolerate \"order placed, shipment not created yet\".",
    ),
  },
  production: md(
    "- **Make contracts explicit**: version event schemas (`OrderPlaced v1`), document APIs, and run contract tests between upstream and downstream in CI.\n- **Test the ACL hard**: it is where malformed and surprising upstream data arrives. Table-driven tests with real samples of upstream records are cheap and catch most breakages.\n- **Monitor translation failures**: count records rejected by the ACL; a spike usually means the upstream changed.\n- **Database per context**: one context's tables are private. Other contexts get data through its API or its events, never by reading its schema.\n- **Keep a context map document** (a diagram plus a short table of relationships) next to your ADRs. It is the first thing a new engineer should read.",
  ),
  mistakes: [
    {
      title: 'One canonical model for the whole company',
      wrong: `type Customer struct {
	ID, Name, TaxID, SalesRep, DeliveryAddr string
	CreditLimit, SupportScore              int
	Status                                 string // whose status?
	// ... 40 more fields, every team edits this file
}`,
      right: `// sales.Customer, shipping.Recipient, billing.Account:
// each context owns a small model with its own rules,
// linked by a shared identifier (CustomerID).`,
      explanation: "An enterprise-wide model forces every team to agree on every field and rule, and the rules conflict (\"suspended\" means different things to Billing and Shipping). Separate models linked by an id let each context evolve on its own.",
    },
    {
      title: 'Drawing contexts around database tables',
      explanation: "\"The orders table is the Orders context\" leads to boundaries that cut through a single model (order lines in one service, prices in another) and to services that must always change together. Find contexts from language, rules and ownership first; tables follow.",
    },
    {
      title: 'Letting foreign types leak past the boundary',
      wrong: `func (s *Shipping) Dispatch(rec crm.Record) error {
	if rec.Stat == "A" { ... } // CRM vocabulary inside Shipping
}`,
      right: `func (s *Shipping) Dispatch(r Recipient) error {
	if r.CanShip { ... }
}
// crm.Record appears only in the ACL package.`,
      explanation: "Once foreign types are used throughout the downstream, every upstream change ripples through your code, and its odd vocabulary becomes yours. Translate at the edge and keep the foreign package imported by one place.",
    },
  ],
  bestPractices: [
    "Listen for words whose meaning changes between teams; those are context boundaries.",
    "Give each context its own model, its own data store and one owning team.",
    "Draw and maintain a context map that names each relationship (customer/supplier, conformist, ACL, OHS, published language).",
    "Put an anti-corruption layer in front of legacy or third-party models; keep their types inside it.",
    "Integrate through published, versioned contracts (APIs and events), never through another context's tables.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'Which observation is the **strongest** signal that two parts of a system belong in different bounded contexts?',
      options: [
        'They store data in different tables',
        'The same term ("account") has different meanings and rules in each',
        'One is written in Go and the other in Java',
        'They have different response-time requirements',
      ],
      answer: 1,
      explanation: "A bounded context is a boundary of **meaning**: one model and one language apply consistently inside it. A word that changes meaning is the classic sign of a boundary. Tables, languages and latency needs are implementation details.",
    },
    {
      kind: 'mcq',
      prompt: 'Your team depends on a vendor\'s inventory API. The vendor will not change anything for you, and its model is confusing (status codes, odd units). Which relationship fits best?',
      options: [
        'Partnership',
        'Shared kernel',
        'Anti-corruption layer in your context',
        'Customer/supplier with the vendor adapting to you',
      ],
      answer: 2,
      explanation: "You have no leverage over the upstream (so not customer/supplier or partnership), and its model is poor, so conforming would spread it through your code. An ACL translates it into your own model at one boundary.",
    },
    {
      kind: 'predict',
      prompt: 'Two contexts interpret the same upstream status. What does this print?',
      code: `package main

import "fmt"

// One upstream record, two bounded contexts, two meanings.
type crmRow struct{ Stat string }

// Billing: suspended customers still receive (and pay) invoices.
func billable(r crmRow) bool { return r.Stat != "X" }

// Shipping: only active customers get parcels.
func canShip(r crmRow) bool { return r.Stat == "A" }

func main() {
	for _, s := range []string{"A", "S", "X"} {
		r := crmRow{Stat: s}
		fmt.Println(s, billable(r), canShip(r))
	}
}`,
      answer: `A true true
S true false
X false false`,
      explanation: "Billing excludes only closed (`X`) customers, so suspended `S` is still billable; Shipping requires active `A`. The same record gets different answers in different contexts, which is exactly why each context owns its own interpretation.",
    },
    {
      kind: 'findbug',
      prompt: 'This is the Shipping context\'s domain package. Which line breaks the boundary that the anti-corruption layer is supposed to protect?',
      code: `package shipping

import "example.com/legacy/crm"

type Recipient struct {
	Name    string
	Country string
}

func CanShip(rec crm.Record) bool {
	return rec.Stat == "A"
}`,
      bugLines: [3, 10],
      explanation: "The domain package imports the CRM's types and makes a domain decision on its raw `Stat` code. The translation (`crm.Record` → `Recipient` with a `CanShip` field) belongs in the ACL; the domain should only see its own model.",
    },
  ],
  exercises: [
    {
      id: 'b2-ddd-acl-payments',
      title: 'An anti-corruption layer for a legacy payment gateway',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Billing receives payment notifications from a legacy gateway: amounts as decimal text, lower-case currencies and two-digit status codes. Implement `translate`, the anti-corruption layer that turns a `legacyPayment` into Billing's `Payment`:",
        "- `Amt` → integer cents: `\"12\"` → 1200, `\"12.5\"` → 1250, `\"12.50\"` → 1250. Empty, negative, non-numeric or more than two decimals → an error wrapping `ErrBadAmount`.\n- `Cur` → upper case.\n- `Status`: `\"00\"` → `Settled`, `\"05\"` → `Declined`, `\"91\"` → `Retryable`; anything else → an error wrapping `ErrUnknownStatus`.\n- On any error return the zero `Payment`.",
        "Unknown codes are **rejected**, not guessed: a silent default would let a new upstream status (say, a chargeback) be treated as a success.",
      ),
      starter: `package main

import (
	"errors"
	"fmt"
)

// legacyPayment is what the old payment gateway sends us. We cannot change it.
type legacyPayment struct {
	Ref    string // "PAY-000123"
	Amt    string // "12.50": decimal text, at most two decimals
	Cur    string // "eur", "EUR"
	Status string // "00" settled, "05" declined, "91" try again later
}

// ===== Billing context's own model =====

type Status int

const (
	Settled Status = iota + 1
	Declined
	Retryable
)

type Payment struct {
	Ref         string
	AmountCents int64
	Currency    string // upper-case ISO 4217 code, e.g. "EUR"
	Status      Status
}

var (
	ErrBadAmount     = errors.New("bad amount")
	ErrUnknownStatus = errors.New("unknown status")
)

// translate is the anti-corruption layer.
//   - Ref is copied as is.
//   - Amt: "12" -> 1200, "12.5" -> 1250, "12.50" -> 1250. Negative, empty, non-numeric
//     or more than two decimals -> an error wrapping ErrBadAmount.
//   - Cur is upper-cased.
//   - Status "00" -> Settled, "05" -> Declined, "91" -> Retryable,
//     anything else -> an error wrapping ErrUnknownStatus.
func translate(p legacyPayment) (Payment, error) {
	// TODO: parse the amount into cents, map the status code, upper-case the currency.
	return Payment{}, nil
}

func main() {
	p, err := translate(legacyPayment{"PAY-1", "12.5", "eur", "00"})
	fmt.Println(p, err)
}`,
      solution: `package main

import (
	"errors"
	"fmt"
	"strconv"
	"strings"
)

// legacyPayment is what the old payment gateway sends us. We cannot change it.
type legacyPayment struct {
	Ref    string // "PAY-000123"
	Amt    string // "12.50": decimal text, at most two decimals
	Cur    string // "eur", "EUR"
	Status string // "00" settled, "05" declined, "91" try again later
}

// ===== Billing context's own model =====

type Status int

const (
	Settled Status = iota + 1
	Declined
	Retryable
)

type Payment struct {
	Ref         string
	AmountCents int64
	Currency    string // upper-case ISO 4217 code, e.g. "EUR"
	Status      Status
}

var (
	ErrBadAmount     = errors.New("bad amount")
	ErrUnknownStatus = errors.New("unknown status")
)

// translate is the anti-corruption layer.
//   - Ref is copied as is.
//   - Amt: "12" -> 1200, "12.5" -> 1250, "12.50" -> 1250. Negative, empty, non-numeric
//     or more than two decimals -> an error wrapping ErrBadAmount.
//   - Cur is upper-cased.
//   - Status "00" -> Settled, "05" -> Declined, "91" -> Retryable,
//     anything else -> an error wrapping ErrUnknownStatus.
func translate(p legacyPayment) (Payment, error) {
	cents, err := parseCents(p.Amt)
	if err != nil {
		return Payment{}, err
	}
	var st Status
	switch p.Status {
	case "00":
		st = Settled
	case "05":
		st = Declined
	case "91":
		st = Retryable
	default:
		return Payment{}, fmt.Errorf("%w: %q", ErrUnknownStatus, p.Status)
	}
	return Payment{Ref: p.Ref, AmountCents: cents, Currency: strings.ToUpper(p.Cur), Status: st}, nil
}

func parseCents(s string) (int64, error) {
	whole, frac, _ := strings.Cut(s, ".")
	if whole == "" || len(frac) > 2 || strings.HasPrefix(whole, "-") || strings.HasPrefix(whole, "+") {
		return 0, fmt.Errorf("%w: %q", ErrBadAmount, s)
	}
	w, err := strconv.ParseInt(whole, 10, 64)
	if err != nil {
		return 0, fmt.Errorf("%w: %q", ErrBadAmount, s)
	}
	var f int64
	if frac != "" {
		f, err = strconv.ParseInt((frac + "0")[:2], 10, 64)
		if err != nil || strings.HasPrefix(frac, "-") || strings.HasPrefix(frac, "+") {
			return 0, fmt.Errorf("%w: %q", ErrBadAmount, s)
		}
	}
	return w*100 + f, nil
}

func main() {
	p, err := translate(legacyPayment{"PAY-1", "12.5", "eur", "00"})
	fmt.Println(p, err)
}`,
      hints: [
        "`strings.Cut(s, \".\")` splits into whole and fractional parts; check `len(frac) > 2` before anything else.",
        "Pad the fraction to two digits with `(frac + \"0\")[:2]` when it is not empty, then `strconv.ParseInt`.",
        "`strconv.ParseInt` accepts a leading sign, so reject `-` and `+` yourself.",
        "Wrap errors with `fmt.Errorf(\"%w: %q\", ErrBadAmount, s)` so `errors.Is` works.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"errors"
	"testing"
)

func TestTranslateValid(t *testing.T) {
	tests := []struct {
		in   legacyPayment
		want Payment
	}{
		{legacyPayment{"PAY-1", "12.50", "eur", "00"}, Payment{"PAY-1", 1250, "EUR", Settled}},
		{legacyPayment{"PAY-2", "12.5", "EUR", "05"}, Payment{"PAY-2", 1250, "EUR", Declined}},
		{legacyPayment{"PAY-3", "7", "gbp", "91"}, Payment{"PAY-3", 700, "GBP", Retryable}},
		{legacyPayment{"PAY-4", "0.05", "usd", "00"}, Payment{"PAY-4", 5, "USD", Settled}},
	}
	for _, tc := range tests {
		got, err := translate(tc.in)
		if err != nil || got != tc.want {
			t.Errorf("translate(%+v) = %+v, %v; want %+v, nil", tc.in, got, err, tc.want)
		}
	}
}

func TestTranslateRejects(t *testing.T) {
	tests := []struct {
		amt, status string
		want        error
	}{
		{"12.505", "00", ErrBadAmount},
		{"-3.00", "00", ErrBadAmount},
		{"", "00", ErrBadAmount},
		{"abc", "00", ErrBadAmount},
		{"1.x", "00", ErrBadAmount},
		{"10.00", "99", ErrUnknownStatus},
		{"10.00", "", ErrUnknownStatus},
	}
	for _, tc := range tests {
		got, err := translate(legacyPayment{"PAY-9", tc.amt, "eur", tc.status})
		if !errors.Is(err, tc.want) {
			t.Errorf("amt=%q status=%q: err = %v, want %v", tc.amt, tc.status, err, tc.want)
		}
		if got != (Payment{}) {
			t.Errorf("amt=%q status=%q: returned %+v alongside an error; return the zero Payment", tc.amt, tc.status, got)
		}
	}
}` },
      expectedOutputDescription: 'Valid notifications translate exactly; bad amounts and unknown status codes are rejected with the right sentinel error.',
    },
  ],
  realWorld: md(
    "- Eric Evans introduced bounded contexts and context maps in *Domain-Driven Design* (2003); his free [DDD Reference](https://www.domainlanguage.com/ddd/reference/) summarizes every pattern used here, including the relationship names.\n- Martin Fowler's [BoundedContext](https://martinfowler.com/bliki/BoundedContext.html) uses the customer/product example and explains why large organizations end up with several models.\n- The DDD Crew's [context mapping](https://github.com/ddd-crew/context-mapping) repository is a free, practical cheat sheet for drawing context maps with these relationship types.\n- Microsoft's Azure Architecture Center documents the [Anti-corruption Layer pattern](https://learn.microsoft.com/en-us/azure/architecture/patterns/anti-corruption-layer) for integrating with legacy systems during migrations.\n- Lewis and Fowler's [Microservices](https://martinfowler.com/articles/microservices.html) article cites bounded contexts as a guide for drawing service boundaries and describes decentralized data management (each service owning its data).",
  ),
  goConnection: {
    lessons: ['l2-packages', 'l2-internal-packages', 'l2-exported-identifiers', 'l2-errors-wrapping', 'l2-sentinel-errors', 'l3-package-naming', 'l3-package-api', 'l3-table-tests', 'l7-ddd-strategic', 'l7-microservices-boundaries'],
    note: md(
      "In Go a bounded context usually maps to a **package tree**: `internal/sales`, `internal/shipping`, `internal/billing`, each with its own types even when they share names. Go's package-qualified names make this natural: `sales.Customer` and `shipping.Recipient` never collide. `internal/` stops other modules from importing a context's internals, and an ACL is a small package (`internal/shipping/crmacl`) that is the only importer of the foreign client. Translation code is plain functions returning `(T, error)` with sentinel errors checked by `errors.Is`, ideal for table-driven tests.",
    ),
  },
  summary: [
    'A bounded context is a boundary inside which one model and one language apply consistently.',
    'The same word (customer, account) can legitimately mean different things in different contexts.',
    'Find contexts from language, rules and ownership, not from tables.',
    'A context map names relationships: partnership, shared kernel, customer/supplier, conformist, ACL, open host service, published language.',
    'An anti-corruption layer translates a foreign model at one boundary so it never leaks into yours.',
    'Contexts guide module and service boundaries, but a context is not automatically a microservice.',
  ],
  furtherReading: [
    { title: 'BoundedContext (Martin Fowler)', url: 'https://martinfowler.com/bliki/BoundedContext.html', kind: 'blog' },
    { title: 'UbiquitousLanguage (Martin Fowler)', url: 'https://martinfowler.com/bliki/UbiquitousLanguage.html', kind: 'blog' },
    { title: 'Domain-Driven Design Reference (Eric Evans)', url: 'https://www.domainlanguage.com/ddd/reference/', kind: 'book', note: 'Free summary of all DDD patterns' },
    { title: 'Context Mapping (DDD Crew)', url: 'https://github.com/ddd-crew/context-mapping', kind: 'repo' },
    { title: 'Anti-corruption Layer pattern (Azure Architecture Center)', url: 'https://learn.microsoft.com/en-us/azure/architecture/patterns/anti-corruption-layer', kind: 'official' },
  ],
	thinking: {
		model: 'Words mean different things in different rooms of a business: a "customer" in billing is an account with a payment method; in support it is a person with tickets. A bounded context is one room where every word has one meaning, and a context map is the floor plan showing which rooms talk and who translates.',
		questions: [
			'When different teams use this word, do they mean the same thing, with the same rules?',
			'Who owns this model and decides when it changes?',
			'Where does this team\'s language stop and another\'s begin?',
			'When we take data from another context, do we adopt their model (conformist) or translate it (anti-corruption layer)?',
			'Which side changes first when the contract changes: who is upstream, who is downstream?',
		],
		approach: [
			'Listen for words that mean different things to different people; each split meaning hints at a context boundary.',
			'Group rules, language and ownership together, ignoring how the database tables are laid out.',
			'Draw the context map: name each relationship and who adapts to whom.',
			'At each boundary with a foreign model, add a translation layer so foreign types stop there.',
			'Map contexts to modules first; make a context a separate service only when ownership or scaling calls for it.',
		],
		rulesOfThumb: [
			'A company-wide canonical model of "Customer" pleases nobody and changes slowly; let each context have its own.',
			'Contexts follow language and team ownership more than data.',
			'Translate at the edge: foreign DTOs should never appear in your domain code.',
			'One bounded context per microservice is a possible outcome, not a rule.',
		],
		misconceptions: [
			{ myth: 'Bounded contexts are the same as microservices.', reality: 'A context is a model boundary. Several contexts can live in one deployable as modules, and one context can span several services.' },
		],
		models: ['boundaries-and-contracts', 'explain-it-simply', 'data-outlives-code'],
	},
}
