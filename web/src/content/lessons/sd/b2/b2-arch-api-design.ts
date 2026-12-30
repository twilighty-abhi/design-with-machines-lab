import type { Lesson } from '../../../../types/content.ts'
import { fence, md } from './md.ts'

export const lesson: Lesson = {
  id: 'b2-arch-api-design',
  moduleId: 'b2-m4-api-design',
  title: 'API design: REST, gRPC and events',
  minutes: 45,
  glossary: ['sd-rest', 'sd-grpc', 'sd-protobuf', 'sd-problem-details', 'sd-idempotency-key', 'sd-event-driven-architecture'],
  objectives: [
    'Choose between REST, gRPC and asynchronous events for a given interaction, with explicit criteria',
    'Design resource-oriented HTTP APIs: methods, status codes, problem details and versioning',
    'Implement cursor pagination and explain why it beats offset pagination under concurrent writes',
    'Make unsafe requests retry-safe with idempotency keys, and know the HTTP idempotency rules',
    'Evolve an API without breaking existing clients',
  ],
  skills: ['architecture', 'networking', 'backend'],
  intro: md(
    "An API is a contract between code you control and code you don't. Once clients depend on it, every field name, status code and error shape is hard to change. Good API design is mostly about **making the contract explicit and evolvable**, and about **making failure safe**: networks drop responses, clients retry, and the server must not charge a card twice.",
    "Three interaction styles dominate backend systems. **REST over HTTP** exposes resources (`/orders/42`) manipulated with standard methods; it is universal, cacheable and easy to debug with curl. **gRPC** exposes typed procedures defined in Protocol Buffers over HTTP/2; it is compact, fast and strongly typed, popular between internal services. **Events** (messages on Kafka or RabbitMQ) announce facts (`OrderPlaced`) to whoever cares, asynchronously, decoupling producer from consumers.",
    "This lesson covers how to choose among them, then builds a small but production-shaped REST API in Go: versioned routes, cursor pagination, RFC 9457 problem details and an `Idempotency-Key` that makes `POST` safe to retry.",
  ),
  analogy: md(
    "REST is a **library catalog**: well-known nouns (books, members, loans) and a few standard verbs (look up, add, update, remove). Anyone can walk in and use it without a manual.",
    "gRPC is a **direct phone line to a specific department** with a scripted form: fast and precise, but both sides need the same form (the `.proto` file).",
    "Events are the **noticeboard**: \"Book 42 was returned.\" The person pinning the notice doesn't know who will read it or when, and doesn't wait for anyone.",
    "An idempotency key is the **reference number on a bank transfer form**: if you're not sure the first one went through and submit it again with the same reference, the bank recognizes it instead of paying twice.",
  ),
  visual: {
    spec: {
      kind: 'http',
      props: {
        routes: ['POST /v1/orders', 'GET /v1/orders', 'GET /v2/orders/{id}'],
        middleware: ['request-id', 'auth', 'idempotency'],
        withDB: true,
      },
    },
    caption: md(
      "The request path of the REST API built in this lesson. Middleware runs first (request ID for tracing, authentication, idempotency-key lookup), then Go 1.22+ `ServeMux` patterns pick the handler by **method and path**, including the `{id}` wildcard. Send a `POST` twice with the same key: the idempotency step answers the retry from its store without running the handler again.",
    ),
  },
  internals: md(
    "### REST: resources, methods, status codes",
    "Model the domain as **resources** with stable URLs (`/v1/orders`, `/v1/orders/{id}`) and use HTTP methods for their defined semantics ([RFC 9110](https://www.rfc-editor.org/rfc/rfc9110)):",
    "- `GET` is **safe** (no side effects) and therefore cacheable and retryable.\n- `PUT` and `DELETE` are **idempotent**: sending the same request twice has the same effect as once ([RFC 9110 §9.2.2](https://www.rfc-editor.org/rfc/rfc9110.html#name-idempotent-methods)).\n- `POST` is neither; creating an order twice creates two orders. That is why `POST` needs an idempotency key to be retried safely.",
    "Status codes are part of the contract: `201 Created` + `Location` for creates, `204 No Content`, `400` for malformed input, `404`, `409 Conflict` for state conflicts, `422` for semantically invalid input, `429` for rate limits, `503` when overloaded. Return errors in one machine-readable shape; [RFC 9457 problem details](https://www.rfc-editor.org/rfc/rfc9457) (`application/problem+json` with `type`, `title`, `status`, `detail`) is the standard one.",
    "### Pagination",
    "**Offset pagination** (`?offset=40&limit=20`) is simple but skips or repeats items when rows are inserted or deleted between requests, and deep offsets are slow because the database still walks the skipped rows. **Cursor (keyset) pagination** returns a `next_cursor` that encodes the position (e.g. \"after id 42\"); the next query is `WHERE id > 42 ORDER BY id LIMIT 20`, which uses the index and is stable under concurrent writes. Google's [AIP-158](https://google.aip.dev/158) specifies `page_size` / `page_token` / `next_page_token` and requires tokens to be **opaque** so clients can't depend on their format.",
    "### Idempotency keys",
    "The client generates a unique key per logical operation (a UUID) and sends it as `Idempotency-Key`. The server stores the key with a fingerprint of the request and the response. A retry with the same key and body gets the stored response; the same key with a different body is an error. The IETF Internet-Draft [The Idempotency-Key HTTP Header Field](https://datatracker.ietf.org/doc/draft-ietf-httpapi-idempotency-key-header/) (work in progress) recommends **422** for key reuse with a different payload and **409** when a retry arrives while the original is still processing.",
    "### Versioning and evolution",
    "Additive changes (new optional fields, new endpoints) are backward compatible if clients ignore unknown fields. Breaking changes (renaming, changing types or meaning) need a new **major version**, commonly in the path (`/v2/...`) as in Google's [versioning guidance](https://cloud.google.com/apis/design/versioning), run side by side with the old one until clients migrate.",
    "### gRPC",
    "gRPC services are defined in `.proto` files; code generators produce typed Go clients and servers. It runs over HTTP/2, uses compact Protocol Buffers encoding by default, and supports unary calls plus client, server and bidirectional **streaming** ([core concepts](https://grpc.io/docs/what-is-grpc/core-concepts/)). Deadlines propagate with the call. Protobuf evolves by field **numbers**: never reuse or renumber a field, add new ones.",
    fence(`service Orders {
  rpc CreateOrder(CreateOrderRequest) returns (Order);
  rpc ListOrders(ListOrdersRequest) returns (ListOrdersResponse);
}
message ListOrdersRequest {
  int32 page_size = 1;
  string page_token = 2;
}`, 'protobuf'),
    "### Events",
    "An event is an immutable fact in past tense with an ID, a type, a timestamp and a versioned payload. Consumers must tolerate **duplicates** (at-least-once delivery is the common guarantee) and **reordering** across partitions, so they dedupe by event ID and design handlers to be idempotent.",
    fence(`{"id":"evt_8f2c","type":"order.placed","version":1,"occurred_at":"2026-01-01T12:00:00Z",
 "data":{"order_id":"ord_3","amount":{"value":"8.99","currency":"EUR"}}}`, 'json'),
  ),
  deepDive: md(
    "### Implementing idempotency for real",
    "The in-memory map in the example is the idea; production needs more:",
    "1. Store keys in the same database as the side effect, ideally in the **same transaction** (insert the key row, create the order, commit). Otherwise a crash between the two leaves them inconsistent.\n2. Handle **concurrent duplicates**: insert the key with status `in_progress` under a unique constraint; a second request that hits the constraint waits or gets 409.\n3. **Scope** keys per client/account so one client can't replay another's response, and **expire** them (hours to days).\n4. Fingerprint the request (method, path, body hash) so reuse with a different payload is detected.",
    "### Designing list endpoints",
    "Always paginate from day one (adding it later is a breaking change), cap `limit`, define a stable sort order with a unique tiebreaker (e.g. `created_at, id`), and make filters part of the cursor so a client can't change filters mid-scan.",
    "### Why REST APIs version in the path",
    "Header- or media-type-based versioning is also used, but a path version is visible in logs, easy to route at a gateway, and easy for clients to discover. Whatever you choose, keep major versions rare by making additive changes the norm.",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'REST at the edge, gRPC inside, events for side effects',
        design: {
          nodes: [
            { id: 'mobile', kind: 'client', label: 'Mobile app', x: 70, y: 200 },
            { id: 'partner', kind: 'client', label: 'Partner integration', x: 70, y: 420 },
            { id: 'gw', kind: 'api-gateway', label: 'API gateway', x: 260, y: 300, replicas: 2, config: { exposes: 'REST /v1, /v2', auth: 'OAuth2 / API keys', limits: 'per-client rate limits' } },
            { id: 'orders', kind: 'go-service', label: 'orders', x: 480, y: 300, replicas: 3, config: { idempotency: 'keys in Postgres, 24h TTL' } },
            { id: 'pricing', kind: 'microservice', label: 'pricing', x: 700, y: 140, replicas: 2 },
            { id: 'db', kind: 'postgres', label: 'orders DB', x: 700, y: 300 },
            { id: 'bus', kind: 'kafka', label: 'Kafka: order.* events', x: 700, y: 460 },
            { id: 'ship', kind: 'worker', label: 'shipping consumer', x: 910, y: 400 },
            { id: 'analytics', kind: 'worker', label: 'analytics consumer', x: 910, y: 530 },
          ],
          edges: [
            { id: 'm-g', from: 'mobile', to: 'gw', protocol: 'https' },
            { id: 'p-g', from: 'partner', to: 'gw', protocol: 'https' },
            { id: 'g-o', from: 'gw', to: 'orders', protocol: 'http', label: 'REST' },
            { id: 'o-p', from: 'orders', to: 'pricing', protocol: 'grpc', label: 'Quote (deadline 200ms)' },
            { id: 'o-db', from: 'orders', to: 'db', protocol: 'sql' },
            { id: 'o-bus', from: 'orders', to: 'bus', protocol: 'kafka', async: true, label: 'order.placed' },
            { id: 'b-s', from: 'bus', to: 'ship', protocol: 'kafka', async: true },
            { id: 'b-a', from: 'bus', to: 'analytics', protocol: 'kafka', async: true },
          ],
          flows: [
            {
              id: 'create', name: 'POST /v1/orders with Idempotency-Key', steps: [
                { edge: 'm-g', note: 'Idempotency-Key: 7d1e…' },
                { edge: 'g-o' },
                { edge: 'o-db', note: 'key seen? replay stored response' },
                { edge: 'o-db', reverse: true, note: 'not seen' },
                { edge: 'o-p', note: 'typed, low-latency internal call' },
                { edge: 'o-p', reverse: true },
                { edge: 'o-db', note: 'one transaction: order + idempotency key + outbox row' },
                { edge: 'o-bus', note: 'relay publishes order.placed' },
                { edge: 'b-s', note: 'consumers dedupe by event id' },
                { edge: 'b-a' },
                { edge: 'g-o', reverse: true },
                { edge: 'm-g', reverse: true, note: '201 Created, Location: /v1/orders/3' },
              ],
            },
            {
              id: 'retry', name: 'Client retry after a lost response', steps: [
                { edge: 'm-g', note: 'same Idempotency-Key, same body' },
                { edge: 'g-o' },
                { edge: 'o-db', note: 'key found with stored 201 response' },
                { edge: 'o-db', reverse: true },
                { edge: 'g-o', reverse: true },
                { edge: 'm-g', reverse: true, note: 'same 201, no second order, no second event' },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "A common split: **REST** at the public edge (any client, any language, cacheable, easy to debug), **gRPC** for latency-sensitive internal calls with deadlines, and **events** for side effects that should not make checkout wait or fail (shipping, analytics). Play both flows: the retry never reaches pricing or Kafka because the idempotency key short-circuits it.",
    ),
  },
  tradeoffs: md(
    "### REST vs gRPC vs events",
    "- **REST/JSON over HTTP**: choose for public and partner APIs, browsers, and anything that benefits from HTTP caching, ubiquitous tooling and human-readable payloads. Costs: verbose payloads, loose typing unless you add OpenAPI, no built-in streaming beyond SSE/WebSockets.\n- **gRPC**: choose for internal service-to-service calls where latency, payload size, strict contracts, streaming and deadline propagation matter, and you control both sides. Costs: needs HTTP/2 end to end, browsers need gRPC-Web or a proxy, binary payloads are harder to inspect, schema tooling is mandatory.\n- **Events**: choose when the producer should not know or wait for consumers, for fan-out to several consumers, to absorb bursts, and for audit/replay. Costs: eventual consistency, duplicates and reordering to handle, harder end-to-end debugging, and a broker to operate. Events are a poor fit when the caller needs an answer now (\"is this card valid?\").",
    "A useful rule: **queries and commands that need an immediate answer are synchronous** (REST or gRPC); **notifications that something happened are events**.",
    "### Pagination: offset vs cursor",
    "Offset is fine for small, mostly static admin tables and when users need \"jump to page 7\". Cursor pagination is the default for feeds, large tables and APIs consumed by programs: stable under writes and fast at depth, but no random page access and the sort order is fixed by the cursor.",
    "### Versioning",
    "Path versions are explicit and easy to route; every major version is code you maintain until the last client moves. Prefer additive evolution and keep majors rare.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"sync"
)

type Order struct {
	ID    int
	Item  string
	Cents int
}

type stored struct {
	bodyHash [32]byte
	order    Order
}

type API struct {
	mu     sync.Mutex // handlers run concurrently
	orders []Order
	idem   map[string]stored // Idempotency-Key -> first result
}

// v1 and v2 are two representations of the same resource.
type orderV1 struct {
	ID    int    \`json:"id"\`
	Item  string \`json:"item"\`
	Cents int    \`json:"amount_cents"\`
}
type money struct {
	Value    string \`json:"value"\`
	Currency string \`json:"currency"\`
}
type orderV2 struct {
	ID     string \`json:"id"\`
	Item   string \`json:"item"\`
	Amount money  \`json:"amount"\`
}

func toV2(o Order) orderV2 {
	return orderV2{ID: fmt.Sprintf("ord_%d", o.ID), Item: o.Item,
		Amount: money{Value: fmt.Sprintf("%d.%02d", o.Cents/100, o.Cents%100), Currency: "EUR"}}
}

func problem(w http.ResponseWriter, status int, detail string) {
	w.Header().Set("Content-Type", "application/problem+json")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(map[string]any{"title": http.StatusText(status), "status": status, "detail": detail})
}

func (a *API) create(w http.ResponseWriter, r *http.Request) {
	key := r.Header.Get("Idempotency-Key")
	if key == "" {
		problem(w, http.StatusBadRequest, "Idempotency-Key header required")
		return
	}
	body, _ := io.ReadAll(r.Body)
	sum := sha256.Sum256(body)
	a.mu.Lock()
	defer a.mu.Unlock()
	if prev, ok := a.idem[key]; ok {
		if prev.bodyHash != sum {
			problem(w, http.StatusUnprocessableEntity, "key reused with a different body")
			return
		}
		w.Header().Set("Location", fmt.Sprintf("/v1/orders/%d", prev.order.ID))
		w.WriteHeader(http.StatusCreated) // replay: same response, no second order
		json.NewEncoder(w).Encode(orderV1(prev.order))
		return
	}
	var in struct {
		Item  string \`json:"item"\`
		Cents int    \`json:"amount_cents"\`
	}
	if err := json.Unmarshal(body, &in); err != nil || in.Item == "" || in.Cents <= 0 {
		problem(w, http.StatusBadRequest, "need item and positive amount_cents")
		return
	}
	o := Order{ID: len(a.orders) + 1, Item: in.Item, Cents: in.Cents}
	a.orders = append(a.orders, o)
	a.idem[key] = stored{bodyHash: sum, order: o}
	w.Header().Set("Location", fmt.Sprintf("/v1/orders/%d", o.ID))
	w.WriteHeader(http.StatusCreated)
	json.NewEncoder(w).Encode(orderV1(o))
}

// list uses cursor pagination: the cursor is an opaque token for "after this id".
func (a *API) list(w http.ResponseWriter, r *http.Request) {
	limit, err := strconv.Atoi(r.URL.Query().Get("limit"))
	if err != nil || limit < 1 || limit > 100 {
		limit = 2
	}
	after := 0
	if c := r.URL.Query().Get("cursor"); c != "" {
		raw, err := base64.RawURLEncoding.DecodeString(c)
		if err != nil {
			problem(w, http.StatusBadRequest, "invalid cursor")
			return
		}
		after, _ = strconv.Atoi(strings.TrimPrefix(string(raw), "after:"))
	}
	a.mu.Lock()
	defer a.mu.Unlock()
	page := []orderV1{}
	next := ""
	for _, o := range a.orders {
		if o.ID <= after {
			continue
		}
		if len(page) == limit {
			next = base64.RawURLEncoding.EncodeToString([]byte(fmt.Sprintf("after:%d", page[len(page)-1].ID)))
			break
		}
		page = append(page, orderV1(o))
	}
	json.NewEncoder(w).Encode(map[string]any{"data": page, "next_cursor": next})
}

func (a *API) getV2(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.Atoi(r.PathValue("id"))
	a.mu.Lock()
	defer a.mu.Unlock()
	if err != nil || id < 1 || id > len(a.orders) {
		problem(w, http.StatusNotFound, "no such order")
		return
	}
	json.NewEncoder(w).Encode(toV2(a.orders[id-1]))
}

func call(c *http.Client, method, url, key, body string) {
	req, _ := http.NewRequest(method, url, strings.NewReader(body))
	if key != "" {
		req.Header.Set("Idempotency-Key", key)
	}
	resp, err := c.Do(req)
	if err != nil {
		fmt.Println(err)
		return
	}
	defer resp.Body.Close()
	out, _ := io.ReadAll(resp.Body)
	fmt.Printf("%d %s", resp.StatusCode, out)
}

func main() {
	a := &API{idem: map[string]stored{}}
	mux := http.NewServeMux()
	mux.HandleFunc("POST /v1/orders", a.create)
	mux.HandleFunc("GET /v1/orders", a.list)
	mux.HandleFunc("GET /v2/orders/{id}", a.getV2)
	srv := httptest.NewServer(mux)
	defer srv.Close()
	c, u := srv.Client(), srv.URL

	call(c, "POST", u+"/v1/orders", "k-1", \`{"item":"book","amount_cents":1250}\`)
	call(c, "POST", u+"/v1/orders", "k-1", \`{"item":"book","amount_cents":1250}\`) // client retry
	call(c, "POST", u+"/v1/orders", "k-1", \`{"item":"pen","amount_cents":300}\`)
	call(c, "POST", u+"/v1/orders", "", \`{"item":"pen","amount_cents":300}\`)
	call(c, "POST", u+"/v1/orders", "k-2", \`{"item":"pen","amount_cents":300}\`)
	call(c, "POST", u+"/v1/orders", "k-3", \`{"item":"ink","amount_cents":899}\`)

	call(c, "GET", u+"/v1/orders?limit=2", "", "")
	call(c, "GET", u+"/v1/orders?limit=2&cursor=YWZ0ZXI6Mg", "", "")
	call(c, "GET", u+"/v2/orders/3", "", "")
}`,
    expectedOutput: `201 {"id":1,"item":"book","amount_cents":1250}
201 {"id":1,"item":"book","amount_cents":1250}
422 {"detail":"key reused with a different body","status":422,"title":"Unprocessable Entity"}
400 {"detail":"Idempotency-Key header required","status":400,"title":"Bad Request"}
201 {"id":2,"item":"pen","amount_cents":300}
201 {"id":3,"item":"ink","amount_cents":899}
200 {"data":[{"id":1,"item":"book","amount_cents":1250},{"id":2,"item":"pen","amount_cents":300}],"next_cursor":"YWZ0ZXI6Mg"}
200 {"data":[{"id":3,"item":"ink","amount_cents":899}],"next_cursor":""}
200 {"id":"ord_3","item":"ink","amount":{"value":"8.99","currency":"EUR"}}`,
  },
  walkthrough: [
    { lines: [16, 52], text: "One internal `Order` model and two **wire representations**. v1 exposes cents as an integer; v2 (a breaking change) uses a string id and a money object. `orderV1(o)` is a plain conversion: Go allows converting between struct types with identical fields, ignoring tags." },
    { lines: [54, 58], text: "Errors use **RFC 9457 problem details**: one machine-readable shape with `application/problem+json`." },
    { lines: [60, 95], text: "`create` requires an `Idempotency-Key`. It hashes the body; a replay with the same key and body returns the **stored** order with `201` without creating anything; the same key with a different body gets `422`, as the IETF draft recommends. The mutex covers the whole check-and-create so two concurrent duplicates can't both create." },
    { lines: [97, 126], text: "`list` implements **cursor pagination**: the cursor is a base64 token meaning \"after id N\". It walks forward from there and emits `next_cursor` only if more items remain. (Production tokens should be opaque and tamper-proof, e.g. signed.)" },
    { lines: [128, 137], text: "`getV2` serves the v2 representation of the same data. Go 1.22+ patterns route by method and path and expose `{id}` through `r.PathValue`." },
    { lines: [154, 162], text: "Routes are registered with method-qualified patterns, and the API runs on a loopback `httptest` server." },
    { lines: [164, 169], text: "Creates: the retry with key `k-1` returns the **same** order 1; reusing `k-1` for a different body is rejected with 422; a missing key is 400. Only three orders exist afterwards." },
    { lines: [171, 173], text: "Page 1 returns orders 1 and 2 plus `next_cursor` `YWZ0ZXI6Mg` (base64 of `after:2`); passing it back returns order 3 with an empty cursor (last page). Finally the v2 endpoint renders order 3 in the new shape." },
  ],
  failureExperiment: {
    spec: { kind: 'dist', props: { experiment: 'idempotency' } },
    instructions: md(
      "**Simulation.** A client sends `POST /payments`; the server processes it, but the **response is lost** on the way back.",
      "1. Without idempotency: let the client time out and retry. Count how many payments the server recorded. (Two: the client cannot tell \"never arrived\" from \"processed, reply lost\".)\n2. Turn on idempotency keys and repeat. The retry carries the same key; the server returns the stored result and records one payment.\n3. Now send the retry **while the first request is still processing**. What should the server answer? (The IETF draft suggests 409 Conflict; the client retries later and then gets the stored response.)",
      "**Try it in Go:** in the example, delete the `if prev, ok := a.idem[key]; ok { ... }` block and run again. The client retry on line 165 now creates order 2, and every later id shifts. Then restore it, and change line 166 to reuse key `k-2` instead: which status do you get and why?",
    ),
  },
  production: md(
    "- **Contracts as code**: describe REST APIs with OpenAPI and gRPC with `.proto` files in version control; generate clients and run contract tests in CI so breaking changes fail the build.\n- **Compatibility rules**: never remove or rename fields or change their meaning in a major version; in protobuf never reuse field numbers (mark removed ones `reserved`).\n- **Timeouts and deadlines** on every call; gRPC propagates deadlines across hops, for HTTP pass `context` deadlines into outbound requests.\n- **Idempotency storage**: durable, transactional with the side effect, scoped per client, expiring. Document which endpoints accept keys and for how long.\n- **Limits and abuse**: cap page sizes and body sizes (`http.MaxBytesReader`), rate-limit per client (see the rate limiting lesson), authenticate at the gateway and authorize in the service.\n- **Observability**: log a request ID per call, record latency and status per route; for events, record consumer lag and dead-letter counts.\n- **Deprecation**: announce sunset dates, measure remaining traffic per version, and keep the old version until it is near zero.",
  ),
  mistakes: [
    {
      title: 'Retrying a POST without an idempotency key',
      wrong: `for attempt := 0; attempt < 3; attempt++ {
	resp, err := client.Post(url+"/v1/payments", "application/json", body)
	if err == nil && resp.StatusCode < 500 {
		break
	}
}`,
      right: `req.Header.Set("Idempotency-Key", key) // same key on every attempt
// and the server stores key -> response`,
      explanation: "A timeout does not mean the request failed; it may have succeeded with the response lost. Retrying a non-idempotent request without a key can double-charge. (Also: each retry must rebuild the body reader, since the first attempt consumed it.)",
    },
    {
      title: 'Offset pagination over a table that changes',
      wrong: `SELECT * FROM orders ORDER BY id LIMIT 20 OFFSET 40`,
      right: `SELECT * FROM orders WHERE id > $1 ORDER BY id LIMIT 20`,
      explanation: "If two rows on earlier pages are deleted between requests, OFFSET 40 now skips two rows the client never saw; inserts cause duplicates. The keyset query continues from the last seen id regardless, and an index on `id` makes it fast at any depth.",
    },
    {
      title: 'Writing the body before the status code',
      wrong: `w.Write([]byte(\`{"error":"slow down"}\`))
w.WriteHeader(http.StatusTooManyRequests)`,
      right: `w.Header().Set("Content-Type", "application/json")
w.WriteHeader(http.StatusTooManyRequests)
w.Write([]byte(\`{"error":"slow down"}\`))`,
      explanation: md(
        "The first `Write` sends an implicit `200 OK`; the later `WriteHeader` is ignored and the server logs:",
        fence(`http: superfluous response.WriteHeader call from main.main.func1 (main.go:12)`, 'text'),
        "Set headers, then the status, then write the body.",
      ),
    },
    {
      title: 'Breaking clients in place',
      explanation: "Renaming `amount_cents` to `amount` in `/v1` breaks every deployed mobile app that can't be force-updated. Add the new field alongside the old one, or ship the new shape as `/v2` and run both until v1 traffic drains.",
    },
  ],
  bestPractices: [
    "Use synchronous APIs (REST or gRPC) when the caller needs an answer now; publish events for facts others react to.",
    "Make every unsafe operation retry-safe: idempotency keys for POST, idempotent PUT/DELETE semantics, deduplicating consumers.",
    "Paginate every list endpoint from day one with opaque cursors and a capped page size.",
    "Return one structured error format (RFC 9457 problem details) and meaningful status codes.",
    "Evolve additively; reserve new major versions for unavoidable breaking changes, run them side by side, and measure before sunsetting.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'Each request below is delivered twice because the client retried after a lost response. What is printed?',
      code: `package main

import "fmt"

func main() {
	balance := 100
	seen := map[string]bool{}

	put := func(v int) { balance = v }   // PUT /balance   {"value": v}
	post := func(d int) { balance += d } // POST /deposits {"amount": d}
	postWithKey := func(key string, d int) {
		if seen[key] {
			return // replay: already applied
		}
		seen[key] = true
		balance += d
	}

	// Each request is sent twice: the first response was lost and the client retried.
	for range 2 {
		put(150)
	}
	fmt.Print(balance, " ")
	for range 2 {
		post(50)
	}
	fmt.Print(balance, " ")
	for range 2 {
		postWithKey("dep-1", 50)
	}
	fmt.Println(balance)
}`,
      answer: `150 250 300`,
      explanation: "Setting a value (PUT semantics) twice gives the same result: 150. Adding (POST semantics) twice applies the deposit twice: 250. With an idempotency key, the second delivery is recognized and skipped: 300 (one more deposit of 50).",
    },
    {
      kind: 'mcq',
      prompt: 'A checkout service must ask a fraud service "is this payment risky?" before confirming, with a 100 ms budget. Both are internal Go services. Which style fits best?',
      options: [
        'Publish a `payment.requested` event and wait for a `fraud.checked` event',
        'A synchronous gRPC call with a deadline',
        'A nightly batch export',
        'Polling a shared database table',
      ],
      answer: 1,
      explanation: "The caller needs an answer now, within a tight budget, between services you control: a typed synchronous call with deadline propagation. Events suit facts others react to later, not request-response on a hot path.",
    },
    {
      kind: 'mcq',
      prompt: 'Why should page tokens be opaque to clients?',
      options: [
        'Opaque tokens are shorter',
        'So clients cannot build on the token format, leaving the server free to change its pagination implementation',
        'HTTP requires base64 in query strings',
        'Opaque tokens make pagination faster in the database',
      ],
      answer: 1,
      explanation: "If clients can parse tokens, they will, and the format becomes part of the contract. AIP-158 requires opaque, URL-safe tokens for exactly this reason.",
    },
    {
      kind: 'findbug',
      prompt: 'This handler is meant to make order creation retry-safe. Which line is the bug?',
      code: `func (a *API) create(w http.ResponseWriter, r *http.Request) {
	key := r.Header.Get("Idempotency-Key")
	order, err := a.store.CreateOrder(r.Context(), r.Body)
	if err != nil {
		problem(w, http.StatusBadRequest, err.Error())
		return
	}
	if prev, ok := a.idem.Get(key); ok {
		writeJSON(w, http.StatusCreated, prev)
		return
	}
	a.idem.Put(key, order)
	writeJSON(w, http.StatusCreated, order)
}`,
      bugLines: [3],
      explanation: "The order is created **before** the key is checked, so every retry still creates a new order; the replay only changes what is returned. Look up the key first (atomically with the create), and only create when it is new.",
    },
  ],
  exercises: [
    {
      id: 'b2-api-cursor-page',
      title: 'Cursor pagination',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement `Page(items, cursor, limit)` over items sorted by ascending `ID`:",
        "- Empty cursor → start from the beginning. Otherwise the cursor is `base64.RawURLEncoding` of `after:<id>`; anything else returns `ErrBadCursor`.\n- `limit < 1` means 20; `limit > 100` is clamped to 100.\n- Return items with `ID > after`, at most `limit` of them, and `next` = the cursor after the last returned item, or `\"\"` when nothing follows.",
        "One test deletes items between two page requests: keyset pagination must still return the right next items.",
      ),
      starter: `package main

import (
	"encoding/base64"
	"errors"
	"fmt"
	"strconv"
)

type Item struct {
	ID   int
	Name string
}

var ErrBadCursor = errors.New("invalid cursor")

func encodeCursor(id int) string {
	return base64.RawURLEncoding.EncodeToString([]byte("after:" + strconv.Itoa(id)))
}

// Page returns up to limit items with ID greater than the one encoded in
// cursor (items are sorted by ascending ID). An empty cursor means "from the
// start". limit < 1 means 20; limit > 100 is clamped to 100. next is the
// cursor for the following page, or "" when there are no more items.
func Page(items []Item, cursor string, limit int) (page []Item, next string, err error) {
	// TODO: decode the cursor (use ErrBadCursor), skip IDs <= after, fill the page, build next.
	return nil, "", nil
}

func main() {
	items := []Item{{1, "a"}, {2, "b"}, {3, "c"}}
	p, next, _ := Page(items, "", 2)
	fmt.Println(p, next)
}`,
      solution: `package main

import (
	"encoding/base64"
	"errors"
	"fmt"
	"strconv"
	"strings"
)

type Item struct {
	ID   int
	Name string
}

var ErrBadCursor = errors.New("invalid cursor")

func encodeCursor(id int) string {
	return base64.RawURLEncoding.EncodeToString([]byte("after:" + strconv.Itoa(id)))
}

// Page returns up to limit items with ID greater than the one encoded in
// cursor (items are sorted by ascending ID). An empty cursor means "from the
// start". limit < 1 means 20; limit > 100 is clamped to 100. next is the
// cursor for the following page, or "" when there are no more items.
func Page(items []Item, cursor string, limit int) (page []Item, next string, err error) {
	if limit < 1 {
		limit = 20
	}
	limit = min(limit, 100)
	after := 0
	if cursor != "" {
		raw, err := base64.RawURLEncoding.DecodeString(cursor)
		if err != nil {
			return nil, "", ErrBadCursor
		}
		s, ok := strings.CutPrefix(string(raw), "after:")
		if !ok {
			return nil, "", ErrBadCursor
		}
		if after, err = strconv.Atoi(s); err != nil {
			return nil, "", ErrBadCursor
		}
	}
	for _, it := range items {
		if it.ID <= after {
			continue
		}
		if len(page) == limit {
			return page, encodeCursor(page[len(page)-1].ID), nil
		}
		page = append(page, it)
	}
	return page, "", nil
}

func main() {
	items := []Item{{1, "a"}, {2, "b"}, {3, "c"}}
	p, next, _ := Page(items, "", 2)
	fmt.Println(p, next)
}`,
      hints: [
        "Decode with `base64.RawURLEncoding.DecodeString`, then `strings.CutPrefix(s, \"after:\")` and `strconv.Atoi`.",
        "Loop over items, skipping `it.ID <= after`. When the page is already full and you meet another item, that proves there is a next page.",
        "`encodeCursor` is already written for you.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"encoding/base64"
	"errors"
	"slices"
	"testing"
)

func items(ids ...int) []Item {
	var out []Item
	for _, id := range ids {
		out = append(out, Item{ID: id})
	}
	return out
}

func ids(page []Item) []int {
	var out []int
	for _, it := range page {
		out = append(out, it.ID)
	}
	return out
}

func TestWalkAllPages(t *testing.T) {
	data := items(1, 2, 3, 4, 5)
	var got []int
	cursor := ""
	for range 10 {
		page, next, err := Page(data, cursor, 2)
		if err != nil {
			t.Fatal(err)
		}
		got = append(got, ids(page)...)
		if next == "" {
			break
		}
		cursor = next
	}
	if !slices.Equal(got, []int{1, 2, 3, 4, 5}) {
		t.Fatalf("walked %v, want [1 2 3 4 5]", got)
	}
}

func TestStableUnderDeletes(t *testing.T) {
	data := items(1, 2, 3, 4, 5)
	page, next, _ := Page(data, "", 2) // [1 2]
	if !slices.Equal(ids(page), []int{1, 2}) || next == "" {
		t.Fatalf("first page = %v next=%q", ids(page), next)
	}
	data = items(3, 4, 5) // 1 and 2 deleted between requests: offset paging would skip 3 and 4
	page, _, _ = Page(data, next, 2)
	if !slices.Equal(ids(page), []int{3, 4}) {
		t.Fatalf("second page after deletes = %v, want [3 4]", ids(page))
	}
}

func TestLastPageHasNoCursor(t *testing.T) {
	_, next, _ := Page(items(1, 2), "", 2)
	if next != "" {
		t.Fatalf("next = %q on the last page, want empty", next)
	}
}

func TestLimits(t *testing.T) {
	var many []Item
	for i := 1; i <= 150; i++ {
		many = append(many, Item{ID: i})
	}
	if p, _, _ := Page(many, "", 0); len(p) != 20 {
		t.Fatalf("limit 0 gave %d items, want default 20", len(p))
	}
	if p, _, _ := Page(many, "", 1000); len(p) != 100 {
		t.Fatalf("limit 1000 gave %d items, want max 100", len(p))
	}
}

func TestBadCursor(t *testing.T) {
	for _, c := range []string{"%%%", encodeCursorRaw("before:3"), encodeCursorRaw("after:x")} {
		if _, _, err := Page(items(1), c, 2); !errors.Is(err, ErrBadCursor) {
			t.Fatalf("cursor %q: err = %v, want ErrBadCursor", c, err)
		}
	}
}

func encodeCursorRaw(s string) string {
	return base64.RawURLEncoding.EncodeToString([]byte(s))
}` },
      expectedOutputDescription: 'All pages walk the full set exactly once, even when earlier items are deleted mid-scan.',
    },
    {
      id: 'b2-api-idempotency',
      title: 'Idempotency-Key middleware',
      kind: 'challenge',
      difficulty: 'hard',
      prompt: md(
        "Write `Idempotent(next http.Handler) http.Handler`, middleware that makes any handler retry-safe:",
        "- No `Idempotency-Key` → `400`, and `next` is not called.\n- First request for a key → call `next`, record its status code and body, keyed by the idempotency key, together with a SHA-256 of the request body.\n- Same key and same body → write the recorded status and body again with header `Idempotent-Replayed: true`; `next` is **not** called.\n- Same key, different body → `422`.",
        "The provided `recorder` wraps the `ResponseWriter` to capture what `next` writes. The tests run real HTTP requests against an `httptest.Server`.",
      ),
      starter: `package main

import (
	"bytes"
	"fmt"
	"net/http"
)

// recorder captures what the wrapped handler writes.
type recorder struct {
	http.ResponseWriter
	status int
	body   bytes.Buffer
}

func (r *recorder) WriteHeader(code int) { r.status = code; r.ResponseWriter.WriteHeader(code) }
func (r *recorder) Write(b []byte) (int, error) {
	if r.status == 0 {
		r.status = http.StatusOK
	}
	r.body.Write(b)
	return r.ResponseWriter.Write(b)
}

type saved struct {
	hash   [32]byte // e.g. sha256.Sum256(body)
	status int
	body   []byte
}

// Idempotent wraps a handler for unsafe requests:
//   - no Idempotency-Key header          -> 400, next is not called
//   - first request for a key            -> call next, remember status + body
//   - same key, same request body        -> replay status + body with header
//     "Idempotent-Replayed: true"; next is NOT called again
//   - same key, different request body   -> 422, next is not called
func Idempotent(next http.Handler) http.Handler {
	// TODO: remember the first response per key and replay it.
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		next.ServeHTTP(w, r)
	})
}

func main() {
	fmt.Println("run the tests")
}`,
      solution: `package main

import (
	"bytes"
	"crypto/sha256"
	"fmt"
	"io"
	"net/http"
	"sync"
)

// recorder captures what the wrapped handler writes.
type recorder struct {
	http.ResponseWriter
	status int
	body   bytes.Buffer
}

func (r *recorder) WriteHeader(code int) { r.status = code; r.ResponseWriter.WriteHeader(code) }
func (r *recorder) Write(b []byte) (int, error) {
	if r.status == 0 {
		r.status = http.StatusOK
	}
	r.body.Write(b)
	return r.ResponseWriter.Write(b)
}

type saved struct {
	hash   [32]byte
	status int
	body   []byte
}

// Idempotent wraps a handler for unsafe requests:
//   - no Idempotency-Key header          -> 400, next is not called
//   - first request for a key            -> call next, remember status + body
//   - same key, same request body        -> replay status + body with header
//     "Idempotent-Replayed: true"; next is NOT called again
//   - same key, different request body   -> 422, next is not called
func Idempotent(next http.Handler) http.Handler {
	var mu sync.Mutex
	seen := map[string]saved{}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		key := r.Header.Get("Idempotency-Key")
		if key == "" {
			http.Error(w, "Idempotency-Key required", http.StatusBadRequest)
			return
		}
		body, _ := io.ReadAll(r.Body)
		r.Body = io.NopCloser(bytes.NewReader(body))
		sum := sha256.Sum256(body)

		mu.Lock() // held across next: simple, serializes keyed requests
		defer mu.Unlock()
		if s, ok := seen[key]; ok {
			if s.hash != sum {
				http.Error(w, "key reused with a different body", http.StatusUnprocessableEntity)
				return
			}
			w.Header().Set("Idempotent-Replayed", "true")
			w.WriteHeader(s.status)
			w.Write(s.body)
			return
		}
		rec := &recorder{ResponseWriter: w}
		next.ServeHTTP(rec, r)
		seen[key] = saved{hash: sum, status: rec.status, body: rec.body.Bytes()}
	})
}

func main() {
	fmt.Println("run the tests")
}`,
      hints: [
        "Read the body with `io.ReadAll`, then put it back with `r.Body = io.NopCloser(bytes.NewReader(body))` so `next` can read it too.",
        "Keep a `map[string]saved` and a `sync.Mutex` in the closure. Headers must be set before `WriteHeader`.",
        "After `next.ServeHTTP(rec, r)`, store `rec.status` and `rec.body.Bytes()`.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func newServer(t *testing.T) (*httptest.Server, *int) {
	calls := 0
	create := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls++
		b, _ := io.ReadAll(r.Body)
		w.WriteHeader(http.StatusCreated)
		fmt.Fprintf(w, "order %d for %s", calls, b)
	})
	srv := httptest.NewServer(Idempotent(create))
	t.Cleanup(srv.Close)
	return srv, &calls
}

func post(t *testing.T, srv *httptest.Server, key, body string) (int, string, http.Header) {
	t.Helper()
	req, _ := http.NewRequest("POST", srv.URL+"/orders", strings.NewReader(body))
	if key != "" {
		req.Header.Set("Idempotency-Key", key)
	}
	resp, err := srv.Client().Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	b, _ := io.ReadAll(resp.Body)
	return resp.StatusCode, string(b), resp.Header
}

func TestReplay(t *testing.T) {
	srv, calls := newServer(t)
	c1, b1, h1 := post(t, srv, "k1", "book")
	c2, b2, h2 := post(t, srv, "k1", "book")
	if c1 != 201 || c2 != 201 || b1 != "order 1 for book" || b2 != b1 {
		t.Fatalf("got (%d %q) then (%d %q), want the same 201 response twice", c1, b1, c2, b2)
	}
	if *calls != 1 {
		t.Fatalf("handler ran %d times, want 1", *calls)
	}
	if h1.Get("Idempotent-Replayed") != "" || h2.Get("Idempotent-Replayed") != "true" {
		t.Fatalf("Idempotent-Replayed headers = %q, %q; want \\"\\", \\"true\\"", h1.Get("Idempotent-Replayed"), h2.Get("Idempotent-Replayed"))
	}
}

func TestDifferentKeysAreDifferentRequests(t *testing.T) {
	srv, calls := newServer(t)
	post(t, srv, "k1", "book")
	if _, b, _ := post(t, srv, "k2", "book"); b != "order 2 for book" || *calls != 2 {
		t.Fatalf("second key: body %q calls %d", b, *calls)
	}
}

func TestKeyReuseWithDifferentBody(t *testing.T) {
	srv, calls := newServer(t)
	post(t, srv, "k1", "book")
	if c, _, _ := post(t, srv, "k1", "pen"); c != http.StatusUnprocessableEntity {
		t.Fatalf("status = %d, want 422", c)
	}
	if *calls != 1 {
		t.Fatalf("handler ran %d times, want 1", *calls)
	}
}

func TestMissingKey(t *testing.T) {
	srv, calls := newServer(t)
	if c, _, _ := post(t, srv, "", "book"); c != http.StatusBadRequest || *calls != 0 {
		t.Fatalf("status = %d calls = %d, want 400 and 0", c, *calls)
	}
}` },
      expectedOutputDescription: 'Replays return the identical response without re-running the handler; key reuse with a different body gets 422.',
    },
  ],
  realWorld: md(
    "- **Stripe** documents idempotency keys for its API: for its v1 API the server saves the status code and body of the first request made with a key and returns that saved response to retries (including 500 errors), compares parameters to catch accidental key reuse, and removes keys once they are at least 24 hours old ([Idempotent requests](https://docs.stripe.com/api/idempotent_requests)); the design rationale is in their engineering post [Designing robust and predictable APIs with idempotency](https://stripe.com/blog/idempotency).\n- **Google** publishes its API design rules: resource-oriented design, the major version as the first path segment for REST, and opaque `page_token` pagination ([API design guide](https://cloud.google.com/apis/design), [AIP-158](https://google.aip.dev/158)).\n- **gRPC** documents deadline propagation and why every call should have one ([Deadlines guide](https://grpc.io/docs/guides/deadlines/)).\n- The `Idempotency-Key` header itself is being standardized at the IETF ([draft-ietf-httpapi-idempotency-key-header](https://datatracker.ietf.org/doc/draft-ietf-httpapi-idempotency-key-header/), an Internet-Draft, not yet an RFC).",
  ),
  goConnection: {
    lessons: ['l5-rest-resources', 'l5-rest-conventions', 'l5-routing-servemux', 'l5-request-json', 'l5-responses-json', 'l5-middleware-essentials', 'l3-http-handlers', 'l3-http-testing-handlers', 'l3-json-basics', 'l7-grpc-basics', 'l7-protobuf-evolution', 'l7-communication-choosing'],
    note: md(
      "Everything here is standard library Go. `http.ServeMux` (Go 1.22+) routes by method and path with `{id}` wildcards and `r.PathValue`. `encoding/json` struct tags define the wire contract, and struct conversion maps one internal model to several versioned DTOs. Idempotency is a **middleware**: a function from `http.Handler` to `http.Handler` with a wrapped `ResponseWriter` to capture the response. `net/http/httptest` lets you test handlers with a recorder or a real loopback server. For gRPC you'd add `google.golang.org/grpc` and generated code; the service methods are ordinary Go methods taking a `context.Context`.",
    ),
  },
  summary: [
    'REST suits public, cacheable, resource-oriented APIs; gRPC suits typed, low-latency internal calls with deadlines; events suit facts that others react to asynchronously.',
    'GET is safe, PUT and DELETE are idempotent, POST is neither: use idempotency keys to make it retry-safe.',
    'Cursor (keyset) pagination is stable under writes and fast at depth; keep tokens opaque and page sizes capped.',
    'Return one structured error format (RFC 9457) with meaningful status codes.',
    'Evolve APIs additively; use a new major version only for breaking changes and run versions side by side.',
  ],
  furtherReading: [
    { title: 'RFC 9110: HTTP Semantics', url: 'https://www.rfc-editor.org/rfc/rfc9110', kind: 'spec' },
    { title: 'RFC 9457: Problem Details for HTTP APIs', url: 'https://www.rfc-editor.org/rfc/rfc9457', kind: 'spec' },
    { title: 'Google API design guide', url: 'https://cloud.google.com/apis/design', kind: 'official' },
    { title: 'gRPC: Introduction', url: 'https://grpc.io/docs/what-is-grpc/introduction/', kind: 'official' },
    { title: 'The Idempotency-Key HTTP Header Field (IETF draft)', url: 'https://datatracker.ietf.org/doc/draft-ietf-httpapi-idempotency-key-header/', kind: 'spec', note: 'Internet-Draft, work in progress' },
  ],
	thinking: {
		model: 'An API is a promise to strangers that outlives your code. Design it from the client\'s side: what they will call, what they will retry, what they will cache, and what they will break on if you change it. Once published, you can add to it, but you cannot take anything back.',
		questions: [
			'Who are the clients (public, partner, internal), and how quickly can they upgrade?',
			'Is this request-response that needs an answer now, or a fact others react to later (an event)?',
			'If the client retries this request after a timeout, what happens?',
			'How does a client page through a list that changes while it reads?',
			'What does an error look like, and can a program act on it without parsing prose?',
		],
		approach: [
			'Pick the style from the interaction: REST for resource-oriented and public, gRPC for typed internal calls with deadlines, events for facts.',
			'Model resources and operations first, then map them to methods whose semantics match (safe, idempotent).',
			'Make unsafe operations retry-safe with idempotency keys; use cursor pagination for lists.',
			'Define one error format and a small set of meaningful status codes.',
			'Write down the compatibility rules (additive only, unknown fields ignored) before the first release.',
		],
		rulesOfThumb: [
			'Adding an optional field is safe; removing, renaming or changing the meaning of one is a breaking change.',
			'Every POST that creates something should accept an idempotency key.',
			'Offset pagination drifts under concurrent writes and slows at depth; use an opaque cursor.',
			'Cap page sizes and request sizes on the server, whatever the client asks for.',
		],
		misconceptions: [
			{ myth: 'Versioning the URL (`/v2`) solves API evolution.', reality: 'It is a last resort that doubles maintenance; most change should be additive and compatible within one version.' },
		],
		models: ['boundaries-and-contracts', 'assume-it-happens-twice', 'data-outlives-code'],
	},
}
