import type { Lesson } from '../../../../types/content.ts'
import { fence, md } from './md.ts'

export const lesson: Lesson = {
  id: 'b2-api-versioning-evolution',
  moduleId: 'b2-m4-api-design',
  title: 'API versioning and evolution',
  minutes: 16,
  glossary: ['sd-api-versioning', 'sd-breaking-change', 'sd-tolerant-reader', 'sd-deprecation-sunset', 'sd-field-presence', 'sd-expand-contract', 'sd-protobuf'],
  objectives: [
    'Classify API changes as additive (safe) or breaking, for JSON and for Protocol Buffers',
    'Write tolerant readers that keep working when providers add fields',
    'Compare URL, header and date-based versioning, and implement version transforms in Go',
    'Deprecate and retire versions with the Deprecation and Sunset headers and usage data',
    'Apply the protobuf rules for evolving messages: never reuse numbers, reserve deleted fields',
  ],
  skills: ['architecture', 'backend', 'networking'],
  intro: md(
    "You cannot redeploy your clients. Mobile apps stay installed for years, partners integrate once and move on, and other teams' services upgrade on their own schedule. So once an API is published, every change must answer one question: **will an existing client still work?**",
    "Most changes can be made **additively**: a new optional field, a new endpoint, a new enum value that old clients are prepared to ignore. Additive change needs no version at all, provided clients are **tolerant readers**. The rest are **breaking**: removing or renaming a field, changing a type or a meaning, making an optional input required. Those need a **version**: a way for old clients to keep receiving the old contract while new clients get the new one, plus a deprecation process that eventually retires the old one.",
    "The *API design* lesson introduced `/v1/` paths. This lesson goes deeper: which changes break whom, the main versioning schemes, how to serve several versions from one codebase, and the protobuf rules that keep gRPC and event contracts compatible.",
  ),
  analogy: md(
    "Electrical sockets are a versioned API. Adding a USB port to a wall socket is **additive**: old plugs still fit, and new devices can use the extra port. Changing the voltage is **breaking**: every appliance must change. Countries that changed plug standards ran both for years, labeled the old one as deprecated, and announced a date after which new buildings would not have it. That is deprecation and sunset, in copper.",
  ),
  visual: {
    spec: {
      kind: 'http',
      props: {
        routes: ['GET /v1/bank_accounts/{id}', 'GET /v2/bank_accounts/{id}'],
        middleware: ['logging', 'api-version'],
        withDB: true,
      },
    },
    caption: md(
      "Two coexisting major versions in the path. Send requests to both routes and notice that they reach the **same** handler logic and database: versions should differ only at the edge, in how the resource is shaped, not in duplicated business code. The `api-version` middleware is where a header- or date-based scheme would pick the version instead of the path.",
    ),
  },
  internals: md(
    "### What breaks a client",
    "For a JSON HTTP API, from the point of view of an existing client:",
    "- **Safe (additive)**: new endpoint; new optional request field; new response field; new optional query parameter; relaxing a validation rule.\n- **Breaking**: removing or renaming a field; changing a type (`\"42\"` → `42`) or format (cents → decimal); changing meaning or units; making a request field required; tightening validation; changing default behavior, status codes or error shapes; adding an enum value that clients `switch` on exhaustively. Google's API design guide has a precise [compatibility list](https://cloud.google.com/apis/design/compatibility).",
    "Stripe's example ([Brandur Leach, 2017](https://stripe.com/blog/api-versioning)): replacing a bank account's `verified` boolean with a `status` string broke code that read `verified`, even though `status` carries more information.",
    "### Tolerant readers",
    "Additive change only works if clients **ignore what they don't understand**. Fowler's [TolerantReader](https://martinfowler.com/bliki/TolerantReader.html): read only the fields you need, ignore unknown ones, and don't fail on extra enum values. Go's `encoding/json` decoder is tolerant by default; `Decoder.DisallowUnknownFields` makes it strict, which is useful for validating **requests** to your own server but harmful in **clients** of someone else's API.",
    "### Versioning schemes",
    "- **URL path** (`/v1/orders`): visible, easy to route, cache and log; most public REST APIs use it. Each major version tends to be a large jump.\n- **Header** (`API-Version: 2`, or a media type such as `Accept: application/vnd.example.v2+json`): keeps URLs stable and fits HTTP content negotiation, but is invisible in links and easy to forget.\n- **Date-based rolling versions** (Stripe): each version is a date with a few breaking changes. An account is **pinned** to the version current at its first request; a header overrides per request. Internally the code describes only the **newest** shape, and a list of *version change* transforms rewrites responses backwards for older pins.\n- **No versions, additive only**: many internal APIs and event streams simply never break; when a real break is needed they add a new endpoint, field or topic.",
    "### Deprecation and sunset",
    "Announce retirement in-band so clients and their tooling can notice: the `Deprecation` response header ([RFC 9745](https://www.rfc-editor.org/rfc/rfc9745), value a date like `@1767225600`) says the resource or version is deprecated; the `Sunset` header ([RFC 8594](https://www.rfc-editor.org/rfc/rfc8594), an HTTP date) says when it may stop working. Combine with documentation, changelogs, emails to the keys still calling the old version, and **usage metrics per version** so you know when it is safe to turn it off.",
    "### Protocol Buffers rules",
    "Protobuf encodes fields by **number**, not name, which makes many changes safe in binary form. The official [dos and don'ts](https://protobuf.dev/best-practices/dos-donts/) and the [updating rules](https://protobuf.dev/programming-guides/proto3/#updating):",
    "- Adding a field with a new number is safe; old readers skip unknown fields.\n- **Never reuse a field number.** When deleting a field, add its number (and name) to `reserved` so nobody reuses it by accident.\n- Don't change a field's type; only a few types are wire-compatible, and even those can truncate values.\n- Renaming is wire-compatible in binary but breaks the **JSON and text formats**, which serialize names.\n- Don't add `required` fields; give enums a zero value such as `STATUS_UNSPECIFIED`.",
    fence(`message BankAccount {
  reserved 3;                // was: bool verified = 3;
  reserved "verified";
  string id = 1;
  Status status = 4;         // replaces verified
  Bank bank = 5;
}`, 'protobuf'),
  ),
  deepDive: md(
    "### Robustness and Hyrum's law",
    "Clients depend on more than the documented contract: field order, error message text, timing, the fact that lists come back sorted. \"With a sufficient number of users of an API, it does not matter what you promise in the contract: all observable behaviors of your system will be depended on by somebody\" (Hyrum Wright, known as Hyrum's law). Practical consequences: document what is *not* guaranteed, randomize what should not be relied on (Go randomizes map iteration order for exactly this reason), and test compatibility against real recorded client traffic before big changes.",
    "### Events are APIs too",
    "Event schemas on Kafka are read by consumers you may not know about, and old events stay in the log for as long as retention keeps them, so a consumer may read a 6-month-old event tomorrow. Apply the same additive-only discipline, check compatibility in CI before publishing a new schema, and when a break is unavoidable, publish a new event type or topic (`OrderPlaced.v2`) alongside the old one until consumers migrate.",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Many client versions, one implementation, transforms at the edge',
        design: {
          nodes: [
            { id: 'app', kind: 'client', label: 'Mobile app 3.2 (pinned 2024-01-01)', x: 90, y: 160 },
            { id: 'partner', kind: 'client', label: 'Partner integration (2025-06-01)', x: 90, y: 440 },
            { id: 'gw', kind: 'api-gateway', label: 'API gateway', x: 290, y: 300, replicas: 2, config: { logs: 'API-Version per key' } },
            { id: 'api', kind: 'go-service', label: 'Accounts API', x: 500, y: 300, replicas: 3, config: { builds: 'newest shape only', then: 'applies version-change transforms backwards' } },
            { id: 'db', kind: 'postgres', label: 'accounts DB', x: 500, y: 520, replicas: 2 },
            { id: 'risk', kind: 'microservice', label: 'Risk service (gRPC, protobuf)', x: 730, y: 140, replicas: 2 },
            { id: 'k', kind: 'kafka', label: 'Kafka: BankAccountUpdated (additive only)', x: 730, y: 420, replicas: 3 },
            { id: 'ledger', kind: 'microservice', label: 'Ledger (tolerant reader)', x: 920, y: 420, replicas: 2 },
            { id: 'mon', kind: 'monitoring', label: 'Monitoring: calls per version', x: 290, y: 540 },
          ],
          edges: [
            { id: 'a-g', from: 'app', to: 'gw', protocol: 'https' },
            { id: 'p-g', from: 'partner', to: 'gw', protocol: 'https' },
            { id: 'g-api', from: 'gw', to: 'api', protocol: 'https' },
            { id: 'api-db', from: 'api', to: 'db', protocol: 'sql' },
            { id: 'api-risk', from: 'api', to: 'risk', protocol: 'grpc', label: 'field numbers never reused' },
            { id: 'api-k', from: 'api', to: 'k', protocol: 'kafka', async: true },
            { id: 'k-l', from: 'k', to: 'ledger', protocol: 'kafka', async: true, label: 'ignores unknown fields' },
            { id: 'g-mon', from: 'gw', to: 'mon', protocol: 'otlp', async: true },
          ],
          flows: [
            {
              id: 'old', name: 'An old client gets the old shape', steps: [
                { edge: 'a-g', note: 'GET /v1/bank_accounts/ba_1 (no version header: account pinned to 2024-01-01)' },
                { edge: 'g-api', note: 'gateway counts calls per pinned version' },
                { edge: 'api-db' },
                { edge: 'api-db', reverse: true, note: 'resource built in the 2025-06-01 shape' },
                { edge: 'g-api', reverse: true, note: 'transforms: bank → bank_name, status → verified; Deprecation + Sunset headers' },
                { edge: 'a-g', reverse: true },
              ],
            },
            {
              id: 'new', name: 'A current client, plus internal contracts', steps: [
                { edge: 'p-g', note: 'API-Version: 2025-06-01' },
                { edge: 'g-api' },
                { edge: 'api-risk', note: 'protobuf: new fields get new numbers' },
                { edge: 'api-risk', reverse: true },
                { edge: 'api-k', note: 'event schema only grows' },
                { edge: 'g-api', reverse: true, note: 'no transforms applied' },
                { edge: 'p-g', reverse: true },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "Versions exist **only at the edge**. The Accounts API always builds the newest representation; old clients get it rewritten by a chain of small transforms, plus `Deprecation`/`Sunset` headers. Internal contracts (gRPC to Risk, events to the Ledger) avoid versions entirely by following additive-only rules, which works because their readers are tolerant. The gateway's per-version metrics tell you when nobody uses an old version any more.",
    ),
  },
  tradeoffs: md(
    "- **Additive only, no versions**: simplest for everyone; works for most internal APIs and events. Cost: the schema accumulates deprecated fields, and some redesigns are impossible without a new endpoint.\n- **URL major versions** (`/v1`, `/v2`): obvious and cache-friendly; each version can be routed to different code. Cost: big-bang migrations, clients stranded on old versions, and often two code paths to maintain.\n- **Header or media-type versions**: stable URLs. Cost: harder to see, test in a browser and cache correctly (needs `Vary`).\n- **Date-based rolling versions with transforms**: small, frequent breaking changes with cheap upgrades; one code path for business logic. Cost: a transform layer that must be tested for every supported version, and discipline to keep transforms small.",
    "Whatever the scheme, the cheapest breaking change is the one you avoid: design new fields so they can be added later (objects instead of bare strings, enums with an unknown value), and keep the contract smaller than the implementation.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
)

// ===== The resource, always built in the NEWEST shape =====

func currentAccount() map[string]any {
	return map[string]any{
		"id":       "ba_1",
		"status":   "verified",
		"bank":     map[string]any{"name": "Acme Bank", "country": "DE"},
		"currency": "eur", // added later, in place: additive changes need no new version
	}
}

// ===== Breaking changes as small "version change" transforms =====

type versionChange struct {
	version string               // the version that introduced the breaking change
	down    func(map[string]any) // rewrites the newer shape into the older one
}

var changes = []versionChange{ // newest first
	{"2025-06-01", func(m map[string]any) { // bank_name became a bank object
		m["bank_name"] = m["bank"].(map[string]any)["name"]
		delete(m, "bank")
	}},
	{"2024-09-01", func(m map[string]any) { // verified bool became a status enum
		m["verified"] = m["status"] == "verified"
		delete(m, "status")
	}},
}

var versions = []string{"2024-01-01", "2024-09-01", "2025-06-01"}

const pinnedDefault = "2024-01-01" // what a client gets if it sends no version

func render(version string) map[string]any {
	m := currentAccount()
	for _, c := range changes {
		if c.version > version { // ISO dates compare correctly as strings
			c.down(m)
		}
	}
	return m
}

func handler(w http.ResponseWriter, r *http.Request) {
	v := r.Header.Get("API-Version")
	if v == "" {
		v = pinnedDefault
	}
	if !slices.Contains(versions, v) {
		http.Error(w, "unknown API-Version "+v, http.StatusBadRequest)
		return
	}
	if v < "2024-09-01" { // announce retirement (RFC 9745 and RFC 8594)
		w.Header().Set("Deprecation", "@1767225600") // 2026-01-01T00:00:00Z
		w.Header().Set("Sunset", "Thu, 01 Jul 2027 00:00:00 GMT")
	}
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(render(v))
}

func get(url, version string) string {
	req, _ := http.NewRequest("GET", url, nil)
	if version != "" {
		req.Header.Set("API-Version", version)
	}
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		return err.Error()
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(resp.Body)
	label := version
	if label == "" {
		label = "(none)"
	}
	fmt.Printf("%-10s %d %s", label, resp.StatusCode, body)
	if d := resp.Header.Get("Deprecation"); d != "" {
		fmt.Printf("           Deprecation: %s, Sunset: %s\\n", d, resp.Header.Get("Sunset"))
	}
	return string(body)
}

// An old client's view of the resource.
type accountV1 struct {
	ID       string \`json:"id"\`
	Verified bool   \`json:"verified"\`
	BankName string \`json:"bank_name"\`
}

func main() {
	srv := httptest.NewServer(http.HandlerFunc(handler))
	defer srv.Close()

	get(srv.URL, "2025-06-01")
	get(srv.URL, "2024-09-01")
	old := get(srv.URL, "")
	get(srv.URL, "2023-02-30")

	var tolerant accountV1
	err := json.NewDecoder(strings.NewReader(old)).Decode(&tolerant)
	fmt.Printf("tolerant reader: %+v err=%v\\n", tolerant, err)

	var strict accountV1
	dec := json.NewDecoder(strings.NewReader(old))
	dec.DisallowUnknownFields()
	fmt.Println("strict reader:  ", dec.Decode(&strict))
}`,
    expectedOutput: `2025-06-01 200 {"bank":{"country":"DE","name":"Acme Bank"},"currency":"eur","id":"ba_1","status":"verified"}
2024-09-01 200 {"bank_name":"Acme Bank","currency":"eur","id":"ba_1","status":"verified"}
(none)     200 {"bank_name":"Acme Bank","currency":"eur","id":"ba_1","verified":true}
           Deprecation: @1767225600, Sunset: Thu, 01 Jul 2027 00:00:00 GMT
2023-02-30 400 unknown API-Version 2023-02-30
tolerant reader: {ID:ba_1 Verified:true BankName:Acme Bank} err=<nil>
strict reader:   json: unknown field "currency"`,
  },
  walkthrough: [
    { lines: [13, 22], text: "The resource is always built in its **newest** shape. `currency` was added later without a new version: additive changes don't need one." },
    { lines: [24, 40], text: "Each **breaking** change is a small transform tagged with the version that introduced it, newest first. Each one turns the newer shape into the one just before it (the same idea as Stripe's version change modules)." },
    { lines: [42, 54], text: "`render` builds the current shape and applies, in order, every transform introduced **after** the requested version. ISO dates compare correctly as strings." },
    { lines: [56, 71], text: "The handler resolves the version (header, or the pinned default), rejects unknown ones with 400, and marks old versions with `Deprecation` (RFC 9745) and `Sunset` (RFC 8594) headers." },
    { lines: [102, 109], text: "Four requests over loopback. The newest client gets the `bank` object and `status`; `2024-09-01` gets `bank_name`; a client with no header gets the pinned oldest shape plus deprecation headers; an invalid version gets 400." },
    { lines: [111, 118], text: "Two clients of the old shape. The **tolerant reader** ignores the added `currency` field and works. The **strict** reader (`DisallowUnknownFields`) fails on a purely additive change, so strictness on the client side turns safe changes into outages." },
  ],
  failureExperiment: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Find who breaks when a field is renamed',
        editable: true,
        design: {
          nodes: [
            { id: 'web', kind: 'client', label: 'Web app (deploys daily)', x: 100, y: 120 },
            { id: 'mobile', kind: 'client', label: 'Mobile app (users update slowly)', x: 100, y: 300 },
            { id: 'partner', kind: 'client', label: 'Partner (integrated once, 2023)', x: 100, y: 480 },
            { id: 'gw', kind: 'api-gateway', label: 'API gateway', x: 380, y: 300, replicas: 2 },
            { id: 'api', kind: 'go-service', label: 'Accounts API', x: 640, y: 300, replicas: 2 },
            { id: 'db', kind: 'postgres', label: 'accounts DB', x: 880, y: 300, replicas: 2 },
          ],
          edges: [
            { id: 'w', from: 'web', to: 'gw', protocol: 'https' },
            { id: 'm', from: 'mobile', to: 'gw', protocol: 'https' },
            { id: 'p', from: 'partner', to: 'gw', protocol: 'https' },
            { id: 'g', from: 'gw', to: 'api', protocol: 'https' },
            { id: 'd', from: 'api', to: 'db', protocol: 'sql' },
          ],
        },
      },
    },
    instructions: md(
      "**Thought experiment on the diagram.** The team renames `bank_name` to `bank.name` in place and deploys on Monday. For each client, decide when it breaks and how long until it is fixed: the web app (fixed the same day, deploys daily), the mobile app (fixed in the next release, but old installs keep calling for months), the partner (nobody there remembers the integration). The renamed field is a one-line diff; its blast radius is set by the **slowest** client.",
      "**Experiment (Go, real execution).** In the example, delete the `2025-06-01` entry from `changes` (\"we don't need a version for this\") and run it. The `2024-09-01` and unversioned clients now receive `bank` instead of `bank_name`, and an old client decoding `accountV1` silently gets an **empty** `BankName`: no error, just wrong data. Silent breakage like this is worse than a 400, which is why breaking changes must be explicit and tested per version.",
      "Then put the entry back and delete the `currency` line: now the strict reader succeeds too. Add any new field (say `\"nickname\": \"main\"`) and the strict reader fails again, while the tolerant reader never notices.",
    ),
  },
  production: md(
    "- **Contract tests in CI**: diff the OpenAPI document or `.proto` files of every pull request against the released version and fail on breaking changes (tools such as Buf's `buf breaking` do this for protobuf).\n- **Measure usage per version and per client key** before announcing a sunset; contact the keys that still call it.\n- **Test every supported version**: golden responses per version catch transforms that drift.\n- **Treat errors and status codes as contract**: changing a 404 into a 410, or the error body shape, breaks clients too.\n- **Document a deprecation policy** (for example: 12 months' notice, Deprecation and Sunset headers, changelog entry) so clients can plan.\n- **Don't log only the path**: record the resolved API version on every request, or you cannot know who would break.",
  ),
  mistakes: [
    {
      title: 'Renaming a field in place',
      wrong: `type Account struct {
	BankName string \`json:"bank"\` // was "bank_name" last week
}`,
      right: `type Account struct {
	BankName string \`json:"bank_name"\`           // keep for old clients
	Bank     *Bank  \`json:"bank,omitempty"\`      // new, additive
}`,
      explanation: "A rename is a delete plus an add, and the delete breaks every client that reads the old name. Add the new field next to the old one, deprecate the old one, and remove it only in a new version once usage is zero.",
    },
    {
      title: 'Strict decoding in API clients',
      wrong: `dec := json.NewDecoder(resp.Body)
dec.DisallowUnknownFields() // in a client of someone else's API
err := dec.Decode(&account)`,
      right: `err := json.NewDecoder(resp.Body).Decode(&account) // ignore unknown fields`,
      explanation: "Strictness belongs on input you **receive and validate** (requests to your server), not on responses from an API that is allowed to grow. A strict client turns the provider's additive changes into your outage.",
    },
    {
      title: 'Reusing a deleted protobuf field number',
      wrong: `message User {
  string id = 1;
  string phone = 3; // 3 used to be "string email"
}`,
      right: `message User {
  reserved 3;
  reserved "email";
  string id = 1;
  string phone = 4;
}`,
      explanation: "Old producers still send field 3 as an email address and old stored messages still contain it; new readers will decode those emails as phone numbers. Reserving the number makes `protoc` reject reuse.",
    },
  ],
  bestPractices: [
    "Prefer additive change; add new fields beside old ones instead of renaming or retyping.",
    "Be a tolerant reader: ignore unknown fields and unknown enum values in clients and consumers.",
    "Version only at the edge; keep one implementation of business logic and transform representations.",
    "Announce deprecation with Deprecation and Sunset headers, docs and direct contact, driven by per-version usage metrics.",
    "For protobuf: never reuse field numbers, reserve deleted numbers and names, don't change types, no required fields.",
    "Check compatibility automatically in CI for OpenAPI, protobuf and event schemas.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'Which change to a public JSON API is safe for existing clients (assuming they are tolerant readers)?',
      options: [
        'Renaming `created` to `created_at`',
        'Adding an optional `nickname` field to responses',
        'Making the `email` request field required',
        'Changing `amount` from integer cents to a decimal string',
      ],
      answer: 1,
      explanation: "Adding a response field is additive; tolerant readers ignore it. Renaming removes a field clients read, making an input required rejects requests that used to work, and changing a type breaks parsing.",
    },
    {
      kind: 'predict',
      prompt: 'Date-based versioning: how many backward transforms does each pinned client need?',
      code: `package main

import "fmt"

func main() {
	// Breaking changes, by the date-version that introduced them (newest first).
	changes := []string{"2025-06-01", "2024-09-01", "2024-03-15"}
	for _, pinned := range []string{"2024-01-01", "2024-09-01", "2025-06-01"} {
		n := 0
		for _, c := range changes {
			if c > pinned { // this client predates the change: transform it away
				n++
			}
		}
		fmt.Println(pinned, n)
	}
}`,
      answer: `2024-01-01 3
2024-09-01 1
2025-06-01 0`,
      explanation: "A client needs every transform for changes introduced **after** its pinned date. `2024-01-01` predates all three; `2024-09-01` predates only `2025-06-01` (a change dated exactly on the pin is already included in that version); the newest pin needs none.",
    },
    {
      kind: 'mcq',
      prompt: 'You delete `string email = 3;` from a protobuf message. What should you do with number 3?',
      options: [
        'Reuse it for the next new field to keep numbers compact',
        'Add `reserved 3;` (and `reserved "email";`) so it can never be reused',
        'Nothing; numbers only matter inside one binary',
        'Renumber the remaining fields to close the gap',
      ],
      answer: 1,
      explanation: "Field numbers identify data on the wire and in stored messages. Reusing or renumbering makes old data decode into the wrong field. Reserving the number (and the name, for JSON and text format) prevents accidents.",
    },
    {
      kind: 'findbug',
      prompt: 'This handler serves two API versions. Which line breaks the v1 contract?',
      code: `func getAccount(w http.ResponseWriter, r *http.Request) {
	acct := load(r.PathValue("id"))
	if r.Header.Get("API-Version") == "2" {
		json.NewEncoder(w).Encode(map[string]any{"id": acct.ID, "status": acct.Status})
		return
	}
	json.NewEncoder(w).Encode(map[string]any{
		"id":       acct.ID,
		"verified": acct.Status,
	})
}`,
      bugLines: [9],
      explanation: "v1 promised `verified` as a **boolean**; this sends the new status string (`\"verified\"`, `\"errored\"`) under the old name. Old clients either fail to decode or, worse, treat any non-empty string as true. The v1 shape must be `acct.Status == \"verified\"`.",
    },
  ],
  exercises: [
    {
      id: 'b2-api-proto-breaking',
      title: 'A protobuf breaking-change checker',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "CI should reject `.proto` changes that break existing readers. Implement `Breaking(before, after Message) []string` for a simplified message model. Report, sorted by field number:",
        "- a field of `before` missing from `after` whose number is **not** in `after.Reserved`: `field 3 (email) deleted without reserving its number`\n- same number, different type: `field 6 (age) changed type int32 -> string`\n- same number and type, different name (breaks JSON and text format): `field 2 renamed name -> full_name`\n- a field of `after` using a number in `before.Reserved`: `field 4 (nickname) reuses reserved number`",
        "Adding a field with a fresh number is fine. Return `nil` when nothing breaks. (The rules are deliberately conservative: any type change counts as breaking.)",
      ),
      starter: `package main

import "fmt"

// Field is one field of a protobuf message: \`string email = 3;\` is {3, "email", "string"}.
type Field struct {
	Num  int
	Name string
	Type string
}

// Message is a simplified protobuf message definition.
type Message struct {
	Fields   []Field
	Reserved []int // field numbers reserved with \`reserved 4, 7;\`
}

// Breaking compares two versions (before and after) of a message and reports changes that can break
// existing clients, sorted by field number (ties keep the order of the rules below):
//
//   - a field of before is missing in after and its number is not in after.Reserved:
//     "field 3 (email) deleted without reserving its number"
//   - a field keeps its number but changes type:
//     "field 6 (age) changed type int32 -> string"
//   - a field keeps its number and type but changes name (breaks JSON and text format):
//     "field 2 renamed name -> full_name"
//   - a field in after uses a number listed in before.Reserved:
//     "field 4 (nickname) reuses reserved number"
//
// Adding a field with a fresh number is not breaking. Return nil when nothing breaks.
func Breaking(before, after Message) []string {
	// TODO: index after.Fields by number, compare every old field, then check
	// new fields against before.Reserved. Sort the findings by field number.
	return nil
}

func main() {
	v1 := Message{Fields: []Field{{1, "id", "string"}, {2, "name", "string"}, {3, "email", "string"}}}
	v2 := Message{Fields: []Field{{1, "id", "string"}, {2, "full_name", "string"}, {5, "phone", "string"}}}
	for _, b := range Breaking(v1, v2) {
		fmt.Println(b)
	}
}`,
      solution: `package main

import (
	"fmt"
	"slices"
	"sort"
)

// Field is one field of a protobuf message: \`string email = 3;\` is {3, "email", "string"}.
type Field struct {
	Num  int
	Name string
	Type string
}

// Message is a simplified protobuf message definition.
type Message struct {
	Fields   []Field
	Reserved []int // field numbers reserved with \`reserved 4, 7;\`
}

// Breaking compares two versions (before and after) of a message and reports changes that can break
// existing clients, sorted by field number (ties keep the order of the rules below):
//
//   - a field of before is missing in after and its number is not in after.Reserved:
//     "field 3 (email) deleted without reserving its number"
//   - a field keeps its number but changes type:
//     "field 6 (age) changed type int32 -> string"
//   - a field keeps its number and type but changes name (breaks JSON and text format):
//     "field 2 renamed name -> full_name"
//   - a field in after uses a number listed in before.Reserved:
//     "field 4 (nickname) reuses reserved number"
//
// Adding a field with a fresh number is not breaking. Return nil when nothing breaks.
func Breaking(before, after Message) []string {
	type finding struct {
		num int
		msg string
	}
	var out []finding
	byNum := map[int]Field{}
	for _, f := range after.Fields {
		byNum[f.Num] = f
	}
	for _, o := range before.Fields {
		n, ok := byNum[o.Num]
		switch {
		case !ok:
			if !slices.Contains(after.Reserved, o.Num) {
				out = append(out, finding{o.Num, fmt.Sprintf("field %d (%s) deleted without reserving its number", o.Num, o.Name)})
			}
		case n.Type != o.Type:
			out = append(out, finding{o.Num, fmt.Sprintf("field %d (%s) changed type %s -> %s", o.Num, o.Name, o.Type, n.Type)})
		case n.Name != o.Name:
			out = append(out, finding{o.Num, fmt.Sprintf("field %d renamed %s -> %s", o.Num, o.Name, n.Name)})
		}
	}
	for _, n := range after.Fields {
		if slices.Contains(before.Reserved, n.Num) {
			out = append(out, finding{n.Num, fmt.Sprintf("field %d (%s) reuses reserved number", n.Num, n.Name)})
		}
	}
	sort.SliceStable(out, func(i, j int) bool { return out[i].num < out[j].num })
	var msgs []string
	for _, f := range out {
		msgs = append(msgs, f.msg)
	}
	return msgs
}

func main() {
	v1 := Message{Fields: []Field{{1, "id", "string"}, {2, "name", "string"}, {3, "email", "string"}}}
	v2 := Message{Fields: []Field{{1, "id", "string"}, {2, "full_name", "string"}, {5, "phone", "string"}}}
	for _, b := range Breaking(v1, v2) {
		fmt.Println(b)
	}
}`,
      hints: [
        "Build `map[int]Field` from `after.Fields`, then loop over `before.Fields` and look each number up.",
        "Use a tagless `switch`: missing (then check `slices.Contains(after.Reserved, num)`), type differs, name differs.",
        "Collect findings with their field number and use `sort.SliceStable` so ties keep rule order.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"slices"
	"testing"
)

var v1 = Message{
	Fields:   []Field{{1, "id", "string"}, {2, "name", "string"}, {3, "email", "string"}, {6, "age", "int32"}},
	Reserved: []int{4},
}

func check(t *testing.T, name string, got, want []string) {
	t.Helper()
	if !slices.Equal(got, want) {
		t.Errorf("%s:\\n got  %q\\n want %q", name, got, want)
	}
}

func TestAdditiveChangeIsSafe(t *testing.T) {
	v2 := Message{Fields: append(slices.Clone(v1.Fields), Field{7, "phone", "string"}), Reserved: []int{4}}
	check(t, "adding field 7", Breaking(v1, v2), nil)
	check(t, "identical", Breaking(v1, v1), nil)
}

func TestDeletion(t *testing.T) {
	unreserved := Message{Fields: []Field{{1, "id", "string"}, {2, "name", "string"}, {6, "age", "int32"}}, Reserved: []int{4}}
	check(t, "delete email", Breaking(v1, unreserved), []string{"field 3 (email) deleted without reserving its number"})
	reserved := Message{Fields: unreserved.Fields, Reserved: []int{3, 4}}
	check(t, "delete email and reserve 3", Breaking(v1, reserved), nil)
}

func TestTypeAndName(t *testing.T) {
	v2 := Message{Fields: []Field{{1, "id", "string"}, {2, "full_name", "string"}, {3, "email", "string"}, {6, "age", "string"}}, Reserved: []int{4}}
	check(t, "rename and retype", Breaking(v1, v2), []string{
		"field 2 renamed name -> full_name",
		"field 6 (age) changed type int32 -> string",
	})
}

func TestReuseReserved(t *testing.T) {
	v2 := Message{Fields: append(slices.Clone(v1.Fields), Field{4, "nickname", "string"})}
	check(t, "reuse 4", Breaking(v1, v2), []string{"field 4 (nickname) reuses reserved number"})
}

func TestSortedByNumber(t *testing.T) {
	v2 := Message{Fields: []Field{{1, "id", "bytes"}, {4, "nickname", "string"}, {6, "age", "int32"}}}
	check(t, "several", Breaking(v1, v2), []string{
		"field 1 (id) changed type string -> bytes",
		"field 2 (name) deleted without reserving its number",
		"field 3 (email) deleted without reserving its number",
		"field 4 (nickname) reuses reserved number",
	})
}` },
      expectedOutputDescription: 'Additive changes pass; deletions without reservation, type changes, renames and reuse of reserved numbers are reported in field order.',
    },
  ],
  realWorld: md(
    "- **Stripe** uses date-named rolling versions: an account is pinned to the version of its first request, `Stripe-Version` overrides per request, and backwards-incompatible changes are encapsulated as version change modules applied backwards from the current version ([APIs as infrastructure: future-proofing Stripe with versioning](https://stripe.com/blog/api-versioning), 2017).\n- **Google** APIs use major versions in the path and document which changes are compatible in the [API design guide](https://cloud.google.com/apis/design/compatibility).\n- **Protocol Buffers'** official guidance ([dos and don'ts](https://protobuf.dev/best-practices/dos-donts/)) is the reference for evolving gRPC and event schemas: reserve deleted numbers, never reuse them, don't change types.\n- The IETF standardized deprecation signaling in HTTP: `Sunset` in [RFC 8594](https://www.rfc-editor.org/rfc/rfc8594) (2019) and `Deprecation` in [RFC 9745](https://www.rfc-editor.org/rfc/rfc9745) (2025).",
  ),
  goConnection: {
    lessons: ['l3-json-basics', 'l3-json-streaming-custom', 'l3-http-handlers', 'l3-middleware-pattern', 'l5-rest-conventions', 'l5-request-json', 'l5-responses-json', 'l7-protobuf-schemas', 'l7-protobuf-evolution', 'l7-packages-evolution'],
    note: md(
      "`encoding/json` is a tolerant reader by default: unknown fields are ignored and missing ones stay at their zero value, so check explicitly for fields that are required. `Decoder.DisallowUnknownFields` is for validating requests your server receives. A version-resolving **middleware** can put the resolved version in the request context, and transforms are plain functions over maps or per-version DTO structs. The same compatibility thinking applies to Go packages themselves: the Go 1 compatibility promise and semantic import versioning (`/v2` module paths) are additive-change rules for library APIs.",
    ),
  },
  summary: [
    'Additive changes (new optional fields, endpoints) are safe for tolerant readers; removals, renames, type and meaning changes are breaking.',
    'Clients should ignore unknown fields; strict decoding belongs on validated input, not on responses.',
    'Version at the edge: one implementation, with representations transformed per version.',
    'URL, header and date-based schemes trade visibility, URL stability and migration size.',
    'Retire versions with Deprecation and Sunset headers, documentation and per-version usage data.',
    'In protobuf, never reuse field numbers; reserve deleted numbers and names.',
  ],
  furtherReading: [
    { title: 'APIs as infrastructure: future-proofing Stripe with versioning', url: 'https://stripe.com/blog/api-versioning', kind: 'blog' },
    { title: 'TolerantReader (Martin Fowler)', url: 'https://martinfowler.com/bliki/TolerantReader.html', kind: 'blog' },
    { title: 'Google API design guide: compatibility', url: 'https://cloud.google.com/apis/design/compatibility', kind: 'official' },
    { title: 'Protocol Buffers: dos and don\'ts', url: 'https://protobuf.dev/best-practices/dos-donts/', kind: 'official' },
    { title: 'RFC 9745: The Deprecation HTTP Response Header Field', url: 'https://www.rfc-editor.org/rfc/rfc9745', kind: 'spec' },
    { title: 'RFC 8594: The Sunset HTTP Header Field', url: 'https://www.rfc-editor.org/rfc/rfc8594', kind: 'spec' },
  ],
	thinking: {
		model: 'Every published field is a promise to clients you cannot see or update. Evolving an API is like renovating a house while people live in it: you can add rooms freely, but you cannot remove a staircase someone still uses until you have built another, told everyone, and seen that nobody walks on the old one.',
		questions: [
			'Could any existing client, written against the old contract, break with this change?',
			'Do our clients ignore unknown fields, or do they decode strictly?',
			'How do we know who still uses the old version or field (usage data per version and client)?',
			'If a breaking change is unavoidable, can we add the new form alongside the old instead of replacing it?',
			'In protobuf, is this field number or name ever going to be reused?',
		],
		approach: [
			'Classify the change: adding optional fields or endpoints is safe; removing, renaming, retyping or changing meaning is breaking.',
			'Prefer the additive path: add the new field, keep the old one, and populate both.',
			'If a new version is truly needed, keep one implementation and translate representations per version at the edge.',
			'Announce deprecation with docs and `Deprecation` and `Sunset` headers, and track per-version usage.',
			'Retire only when usage reaches an agreed floor and the sunset date has passed.',
		],
		rulesOfThumb: [
			'Clients should be tolerant readers: ignore fields they do not know.',
			'Never change what an existing field means, even if the type stays the same; that is the worst breaking change because nothing fails loudly.',
			'In protobuf, reserve deleted field numbers and names; reusing one silently corrupts old clients.',
			'A version you cannot measure usage of is a version you can never retire.',
		],
		misconceptions: [
			{ myth: 'Bumping to v2 lets you change anything.', reality: 'v1 clients keep running for months or years; every breaking version is another API you must operate and secure until it is truly retired.' },
		],
		models: ['data-outlives-code', 'boundaries-and-contracts', 'reversible-decisions'],
	},
}
