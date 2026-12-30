import type { Lesson } from '../../../../types/content.ts'
import type { ArchDesign } from '../../../../types/viz.ts'
import { md } from '../b6/md.ts'

const exampleCode = `package main

import "fmt"

type Kind int

const (
	External Kind = iota // a user or system outside our control
	Process              // code we run
	Store                // a database, bucket, queue or log
	Flow                 // data moving between two elements
)

type Element struct {
	ID, Zone string // Zone: which trust zone the element runs in
	Kind     Kind
	Log      bool // a store that holds audit logs
}

type DataFlow struct{ From, To, Data string }

// STRIDE per element: which threat categories apply to each kind of DFD element.
func Threats(k Kind, log bool) string {
	switch k {
	case External:
		return "SR"
	case Process:
		return "STRIDE"
	case Store:
		if log {
			return "TRID" // repudiation matters when the store is the evidence
		}
		return "TID"
	default: // Flow
		return "TID"
	}
}

var mitigation = map[byte]string{
	'S': "authenticate (OIDC, mTLS)",
	'T': "integrity (TLS, signatures, validation)",
	'R': "audit log with who/what/when",
	'I': "encrypt, least privilege, minimal data",
	'D': "rate limits, quotas, timeouts",
	'E': "authorize every object, least privilege",
}

func main() {
	elems := map[string]Element{
		"user":     {ID: "user", Zone: "internet", Kind: External},
		"gateway":  {ID: "gateway", Zone: "edge", Kind: Process},
		"photos":   {ID: "photos", Zone: "internal", Kind: Process},
		"db":       {ID: "db", Zone: "internal", Kind: Store},
		"bucket":   {ID: "bucket", Zone: "cloud-storage", Kind: Store},
		"audit":    {ID: "audit", Zone: "internal", Kind: Store, Log: true},
		"payments": {ID: "payments", Zone: "third-party", Kind: External},
	}
	flows := []DataFlow{
		{"user", "gateway", "credentials, photo uploads"},
		{"gateway", "photos", "authenticated requests"},
		{"photos", "db", "photo metadata"},
		{"photos", "bucket", "image bytes"},
		{"photos", "audit", "audit events"},
		{"photos", "payments", "card token, amount"},
	}

	fmt.Println("flows crossing a trust boundary:")
	review := map[string]bool{}
	var order []string
	total := 0
	for _, f := range flows {
		from, to := elems[f.From], elems[f.To]
		if from.Zone == to.Zone {
			continue // same zone: lower priority, not listed here
		}
		fmt.Printf("  %s -> %s (%s -> %s): %s  [%s]\\n", f.From, f.To, from.Zone, to.Zone, f.Data, Threats(Flow, false))
		total += len(Threats(Flow, false))
		for _, id := range []string{f.From, f.To} {
			if !review[id] {
				review[id] = true
				order = append(order, id)
			}
		}
	}

	fmt.Print("elements at a boundary:")
	for _, id := range order {
		e := elems[id]
		fmt.Printf(" %s=%s", id, Threats(e.Kind, e.Log))
		total += len(Threats(e.Kind, e.Log))
	}
	fmt.Println()
	fmt.Println("threats to triage:", total)
	for _, c := range []byte("STRIDE") {
		fmt.Printf("  %c -> %s\\n", c, mitigation[c])
	}
}`

const analyzeStarter = `package main

import "fmt"

type Kind int

const (
	External Kind = iota
	Process
	Store
	Flow
)

type Element struct {
	Zone string
	Kind Kind
	Log  bool // a store holding audit logs
}

type DataFlow struct{ From, To string }

// Threat is one STRIDE category applied to one target. Target is an element
// ID, or "from->to" for a data flow.
type Threat struct {
	Target   string
	Category byte // one of 'S','T','R','I','D','E'
}

// Categories implements STRIDE per element:
// External "SR", Process "STRIDE", Store "TID" ("TRID" if it holds logs), Flow "TID".
func Categories(k Kind, log bool) string {
	// TODO
	return ""
}

// Analyze returns the threats to review for flows that cross a trust boundary
// (From and To in different zones). For each such flow, in input order, emit
// the flow's threats ("from->to"), then the threats of From and of To, each
// element only the first time it is seen. Flows inside one zone are skipped.
func Analyze(elems map[string]Element, flows []DataFlow) []Threat {
	// TODO
	return nil
}

func main() {
	elems := map[string]Element{
		"user": {Zone: "internet", Kind: External},
		"api":  {Zone: "internal", Kind: Process},
		"db":   {Zone: "internal", Kind: Store},
	}
	for _, t := range Analyze(elems, []DataFlow{{"user", "api"}, {"api", "db"}}) {
		fmt.Printf("%s:%c ", t.Target, t.Category)
	}
	fmt.Println()
}
`

const analyzeSolution = `package main

import "fmt"

type Kind int

const (
	External Kind = iota
	Process
	Store
	Flow
)

type Element struct {
	Zone string
	Kind Kind
	Log  bool // a store holding audit logs
}

type DataFlow struct{ From, To string }

// Threat is one STRIDE category applied to one target. Target is an element
// ID, or "from->to" for a data flow.
type Threat struct {
	Target   string
	Category byte // one of 'S','T','R','I','D','E'
}

// Categories implements STRIDE per element:
// External "SR", Process "STRIDE", Store "TID" ("TRID" if it holds logs), Flow "TID".
func Categories(k Kind, log bool) string {
	switch k {
	case External:
		return "SR"
	case Process:
		return "STRIDE"
	case Store:
		if log {
			return "TRID"
		}
		return "TID"
	default:
		return "TID"
	}
}

// Analyze returns the threats to review for flows that cross a trust boundary
// (From and To in different zones). For each such flow, in input order, emit
// the flow's threats ("from->to"), then the threats of From and of To, each
// element only the first time it is seen. Flows inside one zone are skipped.
func Analyze(elems map[string]Element, flows []DataFlow) []Threat {
	var out []Threat
	seen := map[string]bool{}
	add := func(target, cats string) {
		for i := range len(cats) {
			out = append(out, Threat{target, cats[i]})
		}
	}
	for _, f := range flows {
		from, to := elems[f.From], elems[f.To]
		if from.Zone == to.Zone {
			continue
		}
		add(f.From+"->"+f.To, Categories(Flow, false))
		for _, id := range []string{f.From, f.To} {
			if !seen[id] {
				seen[id] = true
				e := elems[id]
				add(id, Categories(e.Kind, e.Log))
			}
		}
	}
	return out
}

func main() {
	elems := map[string]Element{
		"user": {Zone: "internet", Kind: External},
		"api":  {Zone: "internal", Kind: Process},
		"db":   {Zone: "internal", Kind: Store},
	}
	for _, t := range Analyze(elems, []DataFlow{{"user", "api"}, {"api", "db"}}) {
		fmt.Printf("%s:%c ", t.Target, t.Category)
	}
	fmt.Println()
}
`

const analyzeTest = `package main

import (
	"slices"
	"testing"
)

func TestCategories(t *testing.T) {
	cases := []struct {
		k    Kind
		log  bool
		want string
	}{
		{External, false, "SR"},
		{Process, false, "STRIDE"},
		{Store, false, "TID"},
		{Store, true, "TRID"},
		{Flow, false, "TID"},
	}
	for _, c := range cases {
		if got := Categories(c.k, c.log); got != c.want {
			t.Errorf("Categories(%d, %v) = %q, want %q", c.k, c.log, got, c.want)
		}
	}
}

func targets(ts []Threat) []string {
	var out []string
	for _, t := range ts {
		out = append(out, t.Target+":"+string(t.Category))
	}
	return out
}

func TestAnalyze(t *testing.T) {
	elems := map[string]Element{
		"user":   {Zone: "internet", Kind: External},
		"api":    {Zone: "internal", Kind: Process},
		"db":     {Zone: "internal", Kind: Store},
		"audit":  {Zone: "logging", Kind: Store, Log: true},
		"worker": {Zone: "internal", Kind: Process},
	}
	flows := []DataFlow{
		{"user", "api"},
		{"api", "db"},    // same zone: skipped
		{"worker", "db"}, // same zone: skipped
		{"api", "audit"}, // api already listed
	}
	got := targets(Analyze(elems, flows))
	want := []string{
		"user->api:T", "user->api:I", "user->api:D",
		"user:S", "user:R",
		"api:S", "api:T", "api:R", "api:I", "api:D", "api:E",
		"api->audit:T", "api->audit:I", "api->audit:D",
		"audit:T", "audit:R", "audit:I", "audit:D",
	}
	if !slices.Equal(got, want) {
		t.Fatalf("Analyze =\\n%v\\nwant\\n%v", got, want)
	}
}

func TestNoBoundaryNoThreats(t *testing.T) {
	elems := map[string]Element{"a": {Zone: "z", Kind: Process}, "b": {Zone: "z", Kind: Store}}
	if got := Analyze(elems, []DataFlow{{"a", "b"}}); len(got) != 0 {
		t.Fatalf("flows inside one zone produced %v, want none", targets(got))
	}
}
`

const photoDesign: ArchDesign = {
  nodes: [
    { id: 'user', kind: 'client', label: 'User (internet)', x: 70, y: 280, config: { 'trust zone': 'internet', stride: 'S R' } },
    { id: 'cdn', kind: 'cdn', label: 'CDN', x: 230, y: 140, config: { 'trust zone': 'edge', serves: 'public thumbnails only' } },
    { id: 'gw', kind: 'api-gateway', label: 'API gateway', x: 260, y: 280, replicas: 2, config: { 'trust zone': 'edge', controls: 'TLS, OIDC token check, rate limit, body size limit' } },
    { id: 'photos', kind: 'go-service', label: 'photos service', x: 490, y: 280, replicas: 3, config: { 'trust zone': 'internal', controls: 'object-level authz, input validation' } },
    { id: 'db', kind: 'postgres', label: 'Metadata DB', x: 720, y: 400, config: { 'trust zone': 'internal', controls: 'least-privilege role, encryption at rest' } },
    { id: 'bucket', kind: 'object-storage', label: 'Photo bucket', x: 720, y: 160, config: { 'trust zone': 'cloud storage', controls: 'private, signed URLs, encryption' } },
    { id: 'audit', kind: 'monitoring', label: 'Audit log', x: 490, y: 500, config: { 'trust zone': 'logging (append-only)', stride: 'T R I D' } },
    { id: 'pay', kind: 'external-api', label: 'Payment provider', x: 900, y: 280, config: { 'trust zone': 'third party', data: 'card token only' } },
  ],
  edges: [
    { id: 'e1', from: 'user', to: 'gw', protocol: 'https', label: 'boundary: internet → edge' },
    { id: 'e0', from: 'user', to: 'cdn', protocol: 'https' },
    { id: 'e2', from: 'gw', to: 'photos', protocol: 'grpc', label: 'boundary: edge → internal' },
    { id: 'e3', from: 'photos', to: 'db', protocol: 'sql' },
    { id: 'e4', from: 'photos', to: 'bucket', protocol: 's3', label: 'boundary' },
    { id: 'e5', from: 'photos', to: 'audit', protocol: 'otlp', async: true },
    { id: 'e6', from: 'photos', to: 'pay', protocol: 'https', label: 'boundary: internal → third party' },
  ],
  flows: [
    {
      id: 'f1',
      name: 'Upload a photo (walk STRIDE along the path)',
      steps: [
        { edge: 'e1', note: 'Crosses internet → edge. S: who is this? (OIDC access token). T/I: TLS. D: rate limit and body size limit at the gateway.' },
        { edge: 'e2', note: 'Crosses edge → internal. S: is this really the gateway? (mTLS). E: the service still checks that the user owns the album (never trust the gateway alone).' },
        { edge: 'e4', note: 'Crosses into cloud storage. I: the bucket is private; T: content type and size validated before upload.' },
        { edge: 'e5', note: 'R: who uploaded what, when, from where, in an append-only log the service cannot rewrite.' },
        { edge: 'e2', reverse: true },
        { edge: 'e1', reverse: true },
      ],
    },
  ],
}

export const lesson: Lesson = {
  id: 'b7-sec-threat-modeling',
  moduleId: 'b7-m7-secure-design',
  title: 'Threat modeling with STRIDE',
  minutes: 16,
  glossary: ['sd-stride', 'sd-data-flow-diagram', 'sd-trust-boundary'],
  objectives: [
    'Answer the four threat-modeling questions for a design: what are we working on, what can go wrong, what will we do about it, did we do a good job',
    'Draw a data-flow diagram with external entities, processes, data stores, data flows and trust boundaries',
    'Apply STRIDE per element and map each category to the security property it violates and to typical mitigations',
    'Prioritize threats at trust boundaries and turn them into tracked mitigations and tests',
  ],
  skills: ['security', 'architecture'],
  intro: md(
    "Most security bugs are not exotic. They are an endpoint that forgot to check who owns the object, a queue anyone inside the network can write to, an audit log the application itself can edit. They get designed in because nobody asked, at design time, **what can go wrong here?** Threat modeling is the habit of asking that question systematically, while changes are still cheap.",
    "The Threat Modeling Manifesto frames it as four questions: **What are we working on? What can go wrong? What are we going to do about it? Did we do a good job?** This lesson answers the first with a data-flow diagram, the second with **STRIDE**, Microsoft's mnemonic for six threat categories, the third with mitigations matched to each category, and the fourth with tests and review.",
  ),
  analogy: md(
    "Walking through your house before a long trip. You do not list every way a burglar could exist; you walk the boundaries: every door and window (trust boundaries), what crosses them (deliveries, the cat flap), and what is valuable inside. For each one you ask the same short list of questions (could someone pretend to be the courier? could the parcel be swapped? could they get upstairs from the garage?). STRIDE is that short list, for software.",
  ),
  visual: {
    spec: { kind: 'arch', props: { title: 'A photo-sharing API with trust zones', design: photoDesign, showValidation: false } },
    caption: md(
      "Model. Each node's inspector shows its **trust zone** and controls. Data flows that cross from one zone to another are the trust boundaries, where most threats concentrate. Play the upload flow: each hop's note walks the relevant STRIDE categories.",
    ),
  },
  moreVisuals: [
    {
      spec: { kind: 'http', props: { routes: ['POST /albums/{id}/photos', 'GET /photos/{id}'], middleware: ['body-size-limit', 'auth', 'audit-log'] } },
      caption: md("Model. Inside the photos service the boundary checks become middleware: a body-size limit (denial of service), authentication (spoofing) and an audit log (repudiation). Object-level authorization (elevation of privilege) still has to happen in the handler, which is the only place that knows which album the request touches."),
    },
  ],
  internals: md(
    "### Step 1: model the system as a data-flow diagram (DFD)",
    "Four element types, plus boundaries:\n- **External entity**: people or systems outside your control (users, a payment provider).\n- **Process**: code you run (the API gateway, the photos service).\n- **Data store**: databases, buckets, queues, caches, logs.\n- **Data flow**: data moving between two elements (\"credentials and uploads\", \"card token\").\n- **Trust boundary**: a line where the level of trust changes: internet to your edge, edge to internal network, your account to a third party, user space to an admin plane. Draw the zones; every flow that crosses one is a boundary crossing.",
    "### Step 2: what can go wrong? STRIDE",
    "- **Spoofing** violates *authentication*: using another user's credentials or token, a fake internal service. Mitigate with strong authentication (OIDC, MFA), mTLS between services, tokens validated properly.\n- **Tampering** violates *integrity*: modifying data in a database or in transit. Mitigate with TLS, signatures or MACs, input validation, least-privilege write access.\n- **Repudiation** violates *non-repudiation*: a user denies an action and nothing can prove otherwise. Mitigate with audit logs (who, what, when, from where) that the actor cannot alter.\n- **Information disclosure** violates *confidentiality*: reading data one was not granted, sniffing traffic. Mitigate with authorization, encryption in transit and at rest, data minimization, no secrets in logs.\n- **Denial of service** violates *availability*: making the service unusable for valid users. Mitigate with rate limits, quotas, size limits, timeouts, capped autoscaling.\n- **Elevation of privilege** violates *authorization*: an unprivileged user gains privileged access. Mitigate with authorization on every request and object, least privilege, sandboxing.",
    "Category names and definitions follow Microsoft's Threat Modeling Tool documentation.",
    "### STRIDE per element",
    "Not every category applies to every element. The STRIDE-per-element mapping from Microsoft's SDL practice (described in Adam Shostack's *Threat Modeling: Designing for Security*) narrows the questions:\n- External entity: **S, R**\n- Process: **S, T, R, I, D, E**\n- Data store: **T, I, D**, plus **R** when the store holds logs (the logs are the evidence)\n- Data flow: **T, I, D**",
    "### Steps 3 and 4: decide, then check",
    "For each threat, choose: **mitigate** (add a control), **eliminate** (remove the feature or the data), **transfer** (to a provider, by contract), or **accept** (documented, with an owner). Prioritize by impact and likelihood; boundary crossings first. Then check your work: each mitigation becomes a ticket and, ideally, a test (\"a request for another user's photo returns 404\"), and the model is revisited when the design changes.",
  ),
  architecture: {
    spec: { kind: 'arch', props: { title: 'Walk the boundaries', design: photoDesign, editable: true, showValidation: false } },
    caption: md(
      "Editable model (changes are not saved). Try adding a node, for example a `worker` that reads from the bucket and writes thumbnails to the CDN, then ask: which zone does it live in? Which new flows cross a boundary? Which STRIDE categories apply to the worker (a process: all six) and to its flows (T, I, D)?",
    ),
  },
  tradeoffs: md(
    "### Depth vs cadence",
    "A full workshop on every pull request will not happen; never modeling at all is worse. A common balance: a short model (a whiteboard DFD and a STRIDE pass on the boundaries) for every significant design document, a deeper session for systems handling money, credentials or personal data, and a refresh when the architecture changes.",
    "### STRIDE vs other methods",
    "STRIDE is a **prompt list** for engineers: easy to learn and good at finding design flaws. It does not rank risk; pair it with a simple impact × likelihood triage. Attack trees go deep on one goal (\"steal a user's photos\"); privacy-focused methods such as LINDDUN cover threats STRIDE does not name (linkability, identifiability). Use the one your team will actually do.",
    "### Mitigate, transfer or accept",
    "Mitigation costs engineering time and sometimes latency (mTLS everywhere, extra authorization checks). Transferring to a provider (a payment processor handles card data so you only store a token) can remove whole classes of threats and compliance scope. Accepting is legitimate when the impact is low, as long as it is written down with an owner and revisited.",
  ),
  example: {
    runnable: true,
    code: exampleCode,
    expectedOutput: `flows crossing a trust boundary:
  user -> gateway (internet -> edge): credentials, photo uploads  [TID]
  gateway -> photos (edge -> internal): authenticated requests  [TID]
  photos -> bucket (internal -> cloud-storage): image bytes  [TID]
  photos -> payments (internal -> third-party): card token, amount  [TID]
elements at a boundary: user=SR gateway=STRIDE photos=STRIDE bucket=TID payments=SR
threats to triage: 31
  S -> authenticate (OIDC, mTLS)
  T -> integrity (TLS, signatures, validation)
  R -> audit log with who/what/when
  I -> encrypt, least privilege, minimal data
  D -> rate limits, quotas, timeouts
  E -> authorize every object, least privilege`,
  },
  walkthrough: [
    { lines: [5, 20], text: "A DFD as data: four element kinds, a trust **zone** per element, and a `Log` flag for stores that hold audit evidence. A data flow is a pair of element IDs with a description of what moves." },
    { lines: [22, 37], text: "`Threats` is STRIDE per element: external entities can be spoofed or repudiate actions; processes are exposed to all six; data stores and flows to tampering, disclosure and denial of service; a log store adds repudiation." },
    { lines: [39, 46], text: "A starting point for mitigations per category. In a real model each threat gets a **specific** mitigation (\"OIDC access token validated at the gateway, audience = photos-api\"), not a generic one." },
    { lines: [48, 65], text: "The photo app from the diagram: seven elements in five zones and six data flows. Element lookups go through a map, but output order comes from the `flows` slice, so the program is deterministic." },
    { lines: [67, 84], text: "Only flows whose endpoints are in **different zones** are boundary crossings. Each gets the flow categories (T, I, D) and marks both endpoints for review, in first-seen order. `photos -> db` and `photos -> audit` stay inside the internal zone and are skipped by this first pass." },
    { lines: [86, 96], text: "Each element at a boundary adds its STRIDE-per-element categories: 4 flows × 3 + 2 + 6 + 6 + 3 + 2 = **31** threats to triage. A manageable list for one design review, which is the point of starting at the boundaries." },
  ],
  failureExperiment: {
    instructions: md(
      "**In the Go example (real execution):**",
      "1. On line 55 move the audit log to its own zone (`Zone: \"logging\"`). The `photos -> audit` flow now crosses a boundary, and `audit=TRID` appears (31 + 3 + 4 = 38 threats): once the log lives outside the service's control, repudiation is something the design can defend, and the flow into it must be protected from tampering.\n2. Undo that, and on line 54 change the bucket's zone to `\"internal\"`. The bucket drops out of the list. Ask whether that is honest: a cloud bucket reachable through a public URL is not internal because the diagram says so. A threat model is only as good as its boundaries.\n3. Add a flow `{\"user\", \"bucket\", \"direct download\"}` (signed URLs often do exactly this). A new internet → cloud-storage crossing appears with its own T, I, D: who can mint those URLs, for how long, and for which objects?",
      "**In the diagram:** in the editable architecture view, add a public `search` service that indexes photo captions, and walk STRIDE for its new flows.",
    ),
  },
  production: md(
    "- **Make it part of design review**: a DFD and a short STRIDE table in every design document that adds a boundary, a data store or a new kind of data.\n- **Keep the model with the code** (a document or diagram file in the repository) and update it when the architecture changes; a model of last year's system finds last year's threats.\n- **Turn mitigations into tests**: an authorization test per endpoint (\"user B cannot read user A's photo\"), size-limit tests, a check that audit events are emitted for sensitive actions.\n- **Include operations**: admin consoles, CI/CD pipelines, backups and support tooling are processes and stores too, often with more privilege than the product itself.\n- **Tooling**: Microsoft's Threat Modeling Tool and OWASP Threat Dragon draw DFDs and generate STRIDE-based threat lists; a whiteboard works just as well for a first pass.",
  ),
  mistakes: [
    {
      title: 'Trusting everything inside the network',
      explanation: "\"It is internal, so it does not need authentication\" turns one compromised pod, or one server-side request forgery bug, into access to everything. Treat the edge → internal crossing as a real boundary: services authenticate each other (mTLS or signed tokens) and authorize each request.",
    },
    {
      title: 'Authorization only at the gateway',
      wrong: `// gateway: token valid -> forward
// photos service:
func getPhoto(w http.ResponseWriter, r *http.Request) {
	p, _ := store.Photo(r.PathValue("id")) // any valid user, any photo
	json.NewEncoder(w).Encode(p)
}`,
      right: `func getPhoto(w http.ResponseWriter, r *http.Request) {
	user := userFrom(r.Context())
	p, err := store.Photo(r.PathValue("id"))
	if err != nil || !canView(user, p) {
		http.NotFound(w, r) // do not reveal that the photo exists
		return
	}
	json.NewEncoder(w).Encode(p)
}`,
      explanation: "The gateway can tell **who** the user is; only the service knows **which object** is being touched. Elevation of privilege and information disclosure at object level (BOLA, the top OWASP API risk) come from skipping the second check.",
    },
    {
      title: 'Listing threats without decisions',
      explanation: "A spreadsheet of 80 generic threats with no owner, no decision and no priority is not a threat model; it is a report nobody reads. Every threat ends in mitigate, eliminate, transfer or accept, with an owner, and the important ones end in a test.",
    },
    {
      title: 'Logs the attacker can edit',
      explanation: "If the application writes its audit log to a table it can also update and delete, an attacker who controls the application can erase the evidence. Send audit events to an append-only store in a different trust zone with separate credentials.",
    },
  ],
  bestPractices: [
    "Start with the four questions and a data-flow diagram; draw trust zones explicitly.",
    "Walk STRIDE per element, starting with flows and elements at trust boundaries.",
    "Map each threat to a specific mitigation, or an explicit, owned decision to eliminate, transfer or accept it.",
    "Authenticate and authorize at every boundary, including internal service-to-service ones; check object-level access in the service.",
    "Turn mitigations into tests and keep the model in the repository, updated with the design.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: "A user deletes a shared album and later claims they never did; the service has no record of who issued the request. Which STRIDE category is this?",
      options: ['Spoofing', 'Tampering', 'Repudiation', 'Elevation of privilege'],
      answer: 2,
      explanation: "Repudiation: an actor denies an action and the system cannot prove otherwise. The mitigation is an audit trail (who, what, when, from where) that the actor cannot alter.",
    },
    {
      kind: 'mcq',
      prompt: "Using STRIDE per element, which categories apply to a **data flow** from the API to the database?",
      options: ['S and R', 'T, I and D', 'All six', 'Only I'],
      answer: 1,
      explanation: "Data flows can be tampered with, disclosed or disrupted: T, I, D. Spoofing and repudiation are properties of the actors (external entities and processes) at either end.",
    },
    {
      kind: 'mcq',
      prompt: "User A can fetch user B's invoice by changing the ID in the URL. Which STRIDE categories, and which properties, does this map to most directly?",
      options: [
        'Spoofing: authentication',
        'Information disclosure and elevation of privilege: confidentiality and authorization',
        'Denial of service: availability',
        'Tampering: integrity',
      ],
      answer: 1,
      explanation: "The attacker is correctly authenticated as themselves (not spoofing); they gain access beyond their privileges (elevation) and read data not meant for them (disclosure). The mitigation is an authorization check on every object access.",
    },
    {
      kind: 'mcq',
      prompt: "Your team has two days for the security review of a new service. Where should the STRIDE pass start?",
      options: [
        'With every function in the codebase, alphabetically',
        'With the flows that cross trust boundaries and the elements on either side of them',
        'With the internal flows, because attackers target them first',
        'With a penetration test of production',
      ],
      answer: 1,
      explanation: "Trust boundaries are where an attacker's input meets your trust. Starting there finds the highest-value threats first; internal flows come next, especially for high-value data stores.",
    },
  ],
  exercises: [
    {
      id: 'b7-threat-ex1',
      title: 'STRIDE per element over a data-flow diagram',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement two functions:",
        "- `Categories(kind, log)`: STRIDE per element. External `\"SR\"`, Process `\"STRIDE\"`, Store `\"TID\"` (or `\"TRID\"` if it holds logs), Flow `\"TID\"`.\n- `Analyze(elems, flows)`: for each flow, in input order, whose endpoints are in **different zones**, emit the flow's threats with target `\"from->to\"`, then the threats of `From` and then `To`, each element only the **first** time it is seen. Flows within one zone produce nothing.",
        "Each threat is one `Threat{Target, Category}` per letter, in the order of the category string.",
      ),
      starter: analyzeStarter,
      solution: analyzeSolution,
      hints: [
        "`Categories` is a `switch` on the kind with one `if` for logging stores.",
        "Keep a `seen map[string]bool` so an element shared by two crossing flows is only analyzed once.",
        "A small helper `add(target, cats string)` that appends one `Threat` per byte keeps `Analyze` short.",
      ],
      check: { type: 'test', testCode: analyzeTest },
      expectedOutputDescription: "`go test` passes: the per-element mapping, the ordered threat list for a DFD with a logging zone, and no threats for a single-zone design.",
    },
  ],
  realWorld: md(
    "- **Microsoft** introduced STRIDE (Loren Kohnfelder and Praerit Garg) and built threat modeling into its Security Development Lifecycle; its free Threat Modeling Tool generates STRIDE threats from a DFD.\n- The **Threat Modeling Manifesto**, written by a group of practitioners, distills the practice into the four questions used in this lesson plus values and principles.\n- **OWASP** maintains a Threat Modeling Cheat Sheet and Threat Dragon, an open-source modeling tool; its API Security Top 10 (next lesson) is in effect a catalog of the threats that most often survive into production APIs.",
  ),
  goConnection: {
    lessons: ['l7-security-web', 'l5-authz', 'l5-authn-middleware', 'l5-middleware-essentials'],
    note: md(
      "STRIDE mitigations land in very concrete Go code: `http.MaxBytesReader` and server timeouts (denial of service), authentication middleware and `crypto/tls` with client certificates (spoofing), `slog` audit events sent to a separate store (repudiation), and an authorization check that takes the user from `r.Context()` and the object from the store in every handler (elevation of privilege). The Go track's web security and authorization lessons implement these one at a time.",
    ),
  },
  summary: [
    'Threat modeling answers four questions: what are we working on, what can go wrong, what will we do about it, did we do a good job.',
    'Model the system as a data-flow diagram: external entities, processes, stores, flows and trust boundaries.',
    'STRIDE names six threat categories, each violating one property: authentication, integrity, non-repudiation, confidentiality, availability, authorization.',
    'STRIDE per element narrows the questions: entities S R; processes all six; stores T I D (+R for logs); flows T I D.',
    'Start at trust boundaries, end every threat in a decision with an owner, and turn mitigations into tests.',
  ],
  furtherReading: [
    { title: 'Threat Modeling Manifesto', url: 'https://www.threatmodelingmanifesto.org/', kind: 'official' },
    { title: 'Microsoft Threat Modeling Tool: threats (STRIDE)', url: 'https://learn.microsoft.com/en-us/azure/security/develop/threat-modeling-tool-threats', kind: 'official' },
    { title: 'OWASP Threat Modeling Cheat Sheet', url: 'https://cheatsheetseries.owasp.org/cheatsheets/Threat_Modeling_Cheat_Sheet.html', kind: 'official' },
    { title: 'OWASP: Threat Modeling', url: 'https://owasp.org/www-community/Threat_Modeling', kind: 'official' },
    { title: 'Shostack + Associates: threat modeling resources', url: 'https://shostack.org/resources/threat-modeling', kind: 'blog' },
  ],
  thinking: {
    model:
      'Attacks happen where data **crosses a line between two levels of trust**. Draw the lines first and you have already found most of the threats; STRIDE is just a checklist you run at each crossing so you do not rely on imagination.',
    questions: [
      'What are we changing, and what does its data-flow diagram look like right now (not the ideal one)?',
      'Where are the trust boundaries: internet to edge, service to service, app to database, tenant to tenant?',
      'For each element crossing a boundary, which STRIDE letters apply, and what property would break?',
      'For each threat, is the decision mitigate, accept, transfer or eliminate, and who owns it?',
      'What test or alert proves the mitigation still works next quarter?',
    ],
    approach: [
      'Sketch the DFD for the change with external entities, processes, stores and flows; keep it to one page.',
      'Draw trust boundaries and start at the most exposed one (usually the internet edge or a multi-tenant store).',
      'Run STRIDE per element: entities for spoofing and repudiation, flows and stores for tampering, disclosure and denial, processes for all six.',
      'Rank by likelihood times impact, write a decision with an owner for each, and file the work.',
      'Turn each mitigation into a test, a lint or an alert, and revisit the model when the diagram changes.',
    ],
    rulesOfThumb: [
      'An hour of threat modeling on a design doc beats a week of pentest findings after launch.',
      'If a threat ends without a decision and an owner, it was a brainstorm, not a threat model.',
      'Anything an attacker could edit cannot be your evidence: audit logs must be append-only to the app that writes them.',
      'Model the change, not the whole company; small and frequent beats one giant diagram nobody updates.',
    ],
    misconceptions: [
      {
        myth: 'Threat modeling needs a security expert and a special tool.',
        reality: 'The engineers who know the design are the best people to do it. A whiteboard, a DFD and STRIDE are enough to start.',
      },
      {
        myth: 'Traffic behind the gateway is trusted.',
        reality: 'Every internal hop is a boundary too. A single compromised service should not be able to impersonate or read the others.',
      },
    ],
    models: ['think-like-an-attacker', 'boundaries-and-contracts', 'follow-one-request'],
  },
}
