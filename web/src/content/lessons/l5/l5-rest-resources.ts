import type { Lesson } from '../../../types/content.ts'
import { fence, go, md } from './md-l5a.ts'

export const lesson: Lesson = {
  id: 'l5-rest-resources',
  moduleId: 'l5-m02-rest-design',
  title: 'Designing REST resources',
  minutes: 14,
  glossary: ['sd-rest', 'idempotent-method', 'sd-idempotency', 'sd-idempotency-key', 'servemux'],
  objectives: [
    'Model an API as resources (nouns) addressed by URLs, acted on by HTTP methods',
    'Choose methods by their semantics: safe, idempotent, or neither',
    'Return the status codes clients expect: 200, 201 + Location, 204, 400, 404, 409, 422',
    'Make POST retry-safe with an Idempotency-Key header',
  ],
  skills: ['backend', 'networking'],
  intro: md(
    "REST is a style, not a standard: you expose **resources** (users, orders, a user's orders) at URLs and use the HTTP **methods** to act on them. The payoff is predictability. A client that knows `GET /orders/42` can guess `DELETE /orders/42`, and proxies, caches and retry logic already know what `GET` and `PUT` promise.",
    "Most API design arguments are settled by the HTTP specification itself (RFC 9110). It defines which methods are **safe** (no intended side effects) and which are **idempotent** (sending the request twice has the same effect as once). Those two properties decide what a client or proxy may retry automatically, so getting them right is about correctness, not style.",
  ),
  analogy: md(
    "A resource URL is a street address; methods are what you do there. `GET` is looking through the window: you can do it as often as you like. `PUT` is \"make this house look exactly like this blueprint\": doing it twice leaves the same house. `DELETE` is demolition: the second time there's nothing left to demolish, but the end state is the same. `POST` is \"build a new house on this street\": do it twice and you have two houses, unless the builder remembers your order number (an idempotency key).",
  ),
  visual: {
    spec: {
      kind: 'http',
      props: {
        routes: ['GET /orders', 'POST /orders', 'GET /orders/{id}', 'PUT /orders/{id}', 'DELETE /orders/{id}'],
        middleware: ['logging'],
        withDB: true,
      },
    },
    caption: md(
      "One collection (`/orders`) and one item (`/orders/{id}`) cover the full lifecycle. Try `POST /orders` and note the 201; try `PATCH /orders/1`, which isn't registered, and see the mux answer **405 Method Not Allowed** with an `Allow` header listing the methods that are.",
    ),
  },
  internals: md(
    "### Method semantics (RFC 9110, section 9)",
    "| Method | Safe | Idempotent | Typical use |\n|---|---|---|---|\n| GET, HEAD | yes | yes | read a resource or collection |\n| PUT | no | yes | create or fully replace at a known URL |\n| DELETE | no | yes | remove |\n| PATCH | no | not guaranteed | partial update |\n| POST | no | no | create in a collection, or run an action |",
    "**Idempotent** is about the server's state, not the response: a second `DELETE /orders/42` may return 404 instead of 204, but the order is gone either way. Clients, HTTP libraries and proxies may retry idempotent requests after a dropped connection; they must not blindly retry POST.",
    "### Status codes that carry meaning",
    "- **200 OK** with a body; **201 Created** plus a `Location` header pointing at the new resource; **204 No Content** for success with no body (common for DELETE).\n- **400 Bad Request**: the request is malformed (bad JSON, wrong type). **422 Unprocessable Content**: well-formed but fails validation (m08).\n- **401 Unauthorized**: no or bad credentials. **403 Forbidden**: authenticated but not allowed. **404 Not Found**. **405 Method Not Allowed** with an `Allow` header. **409 Conflict**: state conflict, such as a duplicate email or a stale version.\n- **5xx** means the server failed; the client did nothing wrong and may retry later.",
    "### Idempotency keys for POST",
    "Payments and order creation must not happen twice because a mobile network dropped the response. The client generates a unique key per logical operation and sends it as `Idempotency-Key: <uuid>`. The server stores key → response; a repeat with the same key returns the stored response instead of creating again. This header is an IETF draft and a widely used convention (Stripe popularized it), not an RFC yet.",
    "### What Go gives you",
    "Go 1.22's `ServeMux` understands method patterns, so `mux.HandleFunc(\"DELETE /orders/{id}\", ...)` registers exactly that method, and the mux replies 405 with an `Allow` header for other methods on a matching path. A `GET` pattern also matches `HEAD`. Status constants live in `net/http` (`http.StatusCreated`, `http.StatusUnprocessableEntity`, ...).",
  ),
  deepDive: md(
    "### URL design rules of thumb",
    "- Plural nouns for collections: `/orders`, `/orders/{id}`. Verbs belong to methods, not paths (`POST /orders`, not `/createOrder`).\n- Nest only for real ownership and keep it shallow: `/users/{id}/orders` is fine; four levels deep is not.\n- Actions that don't map to CRUD can be sub-resources: `POST /orders/{id}/cancel`. Pragmatism beats purity.\n- IDs should be opaque to clients. Don't let them do arithmetic on them.",
    "### PUT vs PATCH",
    "`PUT` replaces the entire representation: fields you omit are reset. `PATCH` applies a partial change, and its format must be defined: JSON Merge Patch (RFC 7396) is the simplest. If you implement PATCH by decoding into a struct, you can't distinguish \"field absent\" from \"field set to zero\" without pointer fields.",
    fence(`type OrderPatch struct {
	Note     *string ´json:"note"´     // nil = not sent
	Quantity *int    ´json:"quantity"´
}`.replace(/´/g, '`')),
  ),
  example: {
    runnable: true,
    code: go`
package main

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
)

type Order struct {
	ID   string ´json:"id"´
	Item string ´json:"item"´
}

type Store struct {
	mu     sync.Mutex
	next   int
	orders map[string]Order
	byKey  map[string]string // Idempotency-Key -> order ID
}

func (s *Store) create(w http.ResponseWriter, r *http.Request) {
	var in Order
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		http.Error(w, "bad json", http.StatusBadRequest)
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	key := r.Header.Get("Idempotency-Key")
	id, seen := s.byKey[key]
	if !seen || key == "" {
		s.next++
		id = fmt.Sprint(s.next)
		s.orders[id] = Order{ID: id, Item: in.Item}
		if key != "" {
			s.byKey[key] = id
		}
	}
	w.Header().Set("Location", "/orders/"+id)
	w.WriteHeader(http.StatusCreated)
	json.NewEncoder(w).Encode(s.orders[id])
}

func (s *Store) remove(w http.ResponseWriter, r *http.Request) {
	s.mu.Lock()
	defer s.mu.Unlock()
	id := r.PathValue("id")
	if _, ok := s.orders[id]; !ok {
		http.Error(w, "not found", http.StatusNotFound)
		return
	}
	delete(s.orders, id)
	w.WriteHeader(http.StatusNoContent)
}

func main() {
	s := &Store{orders: map[string]Order{}, byKey: map[string]string{}}
	mux := http.NewServeMux()
	mux.HandleFunc("POST /orders", s.create)
	mux.HandleFunc("DELETE /orders/{id}", s.remove)

	do := func(method, path, key, body string) {
		req := httptest.NewRequest(method, path, strings.NewReader(body))
		if key != "" {
			req.Header.Set("Idempotency-Key", key)
		}
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, req)
		fmt.Printf("%s %s -> %d %s %s", method, path, rec.Code,
			rec.Header().Get("Location")+rec.Header().Get("Allow"), rec.Body.String())
		if rec.Body.Len() == 0 {
			fmt.Println()
		}
	}

	do("POST", "/orders", "k-1", ´{"item":"book"}´)
	do("POST", "/orders", "k-1", ´{"item":"book"}´) // retry: same order
	do("POST", "/orders", "k-2", ´{"item":"pen"}´)
	do("DELETE", "/orders/1", "", "")
	do("DELETE", "/orders/1", "", "") // idempotent: still gone
	do("PUT", "/orders/2", "", "")
}
`,
    expectedOutput: `POST /orders -> 201 /orders/1 {"id":"1","item":"book"}
POST /orders -> 201 /orders/1 {"id":"1","item":"book"}
POST /orders -> 201 /orders/2 {"id":"2","item":"pen"}
DELETE /orders/1 -> 204
DELETE /orders/1 -> 404  not found
PUT /orders/2 -> 405 DELETE Method Not Allowed`,
  },
  walkthrough: [
    { lines: [12, 22], text: "An in-memory store. `byKey` remembers which order each `Idempotency-Key` created, so retries can be answered without creating again." },
    { lines: [24, 45], text: "`create` decodes the body, then, under the lock, either reuses the order for a known key or creates a new one. It answers **201 Created** with a `Location` header. Headers must be set **before** `WriteHeader`." },
    { lines: [47, 57], text: "`remove` returns **204 No Content** on success (no body) and 404 when the order isn't there. That's why the second DELETE returns 404 while the state is the same: idempotency is about state, not status." },
    { lines: [59, 63], text: "Method patterns register exactly one method per route. Nothing is registered for `PUT /orders/{id}`." },
    { lines: [65, 77], text: "A small helper that sends a request through the mux and prints the status, the `Location` or `Allow` header and the body." },
    { lines: [79, 81], text: "The retried POST with key `k-1` returns order 1 again instead of creating order 2. A different key creates a new order." },
    { lines: [82, 84], text: "Two DELETEs: 204 then 404. The PUT matches the path `/orders/{id}` but not the method, so the mux itself replies **405** with `Allow: DELETE`." },
  ],
  mistakes: [
    {
      title: 'Verbs in URLs and GET with side effects',
      wrong: `GET  /deleteOrder?id=42
POST /getOrders`,
      right: `DELETE /orders/42
GET    /orders`,
      explanation: "GET is defined as safe. Crawlers, link prefetchers and caches will happily issue it, so `GET /deleteOrder` can delete data nobody meant to delete. Put the action in the method and the noun in the path.",
    },
    {
      title: 'Answering every outcome with 200',
      wrong: go`
w.WriteHeader(http.StatusOK)
json.NewEncoder(w).Encode(map[string]any{"ok": false, "error": "not found"})`,
      right: go`
http.Error(w, "order not found", http.StatusNotFound)`,
      explanation: "Clients, monitoring and load balancers read the status code, not your body. A 200 with `\"ok\": false` hides failures from dashboards and makes retries guess. Use the status code for the outcome and the body for details.",
    },
    {
      title: 'Setting headers after WriteHeader',
      wrong: go`
w.WriteHeader(http.StatusCreated)
w.Header().Set("Location", "/orders/"+id) // too late, silently ignored`,
      right: go`
w.Header().Set("Location", "/orders/"+id)
w.WriteHeader(http.StatusCreated)`,
      explanation: "`WriteHeader` sends the status line and the header map. Changes to `w.Header()` after that (or after the first `Write`) have no effect, and nothing reports an error. Module 6 covers response ordering in detail.",
    },
    {
      title: 'Retrying POST without an idempotency key',
      explanation: "If a `POST /payments` times out, the client cannot know whether the server charged the card. Retrying blindly may charge twice; not retrying may lose the payment. Accept an `Idempotency-Key` header on non-idempotent endpoints that matter, store the result per key (with an expiry), and return the stored result on repeats.",
    },
  ],
  bestPractices: [
    "Name resources with plural nouns and let the method carry the action.",
    "Respect method semantics: GET is safe, PUT and DELETE are idempotent; anything else is POST (or PATCH).",
    "Return 201 with a `Location` header for creations and 204 for success without a body.",
    "Use 4xx for client mistakes and 5xx only for server failures, so clients know whether retrying can help.",
    "Accept `Idempotency-Key` on POST endpoints whose duplicates would be harmful (payments, orders).",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'Which statement about idempotency is correct?',
      options: [
        'An idempotent request always returns the same status code',
        'POST is idempotent if the handler is written carefully',
        'Repeating an idempotent request leaves the server in the same state as sending it once',
        'GET is idempotent but not safe',
      ],
      answer: 2,
      explanation: "Idempotency is defined by the intended effect on server state. A repeated DELETE may return 404 instead of 204, but the resource is gone either way. GET is both safe and idempotent; POST is neither by definition.",
    },
    {
      kind: 'mcq',
      prompt: 'A client POSTs a new user whose email already exists. Which status fits best?',
      options: ['200 OK', '400 Bad Request', '409 Conflict', '500 Internal Server Error'],
      answer: 2,
      explanation: "The request is well-formed, but it conflicts with the current state of the resource collection: 409 Conflict. 400 is for malformed requests; 500 would wrongly blame the server.",
    },
    {
      kind: 'predict',
      prompt: 'Only `GET /items/{id}` is registered. What does a POST to `/items/5` get?',
      code: go`
package main

import (
	"fmt"
	"net/http"
	"net/http/httptest"
)

func main() {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /items/{id}", func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprint(w, "item ", r.PathValue("id"))
	})
	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, httptest.NewRequest("POST", "/items/5", nil))
	fmt.Println(rec.Code, rec.Header().Get("Allow"))
}
`,
      answer: `405 GET, HEAD`,
      explanation: "The path matches a registered pattern but the method doesn't, so the mux answers 405 and lists the allowed methods. A `GET` pattern also serves `HEAD`, so both appear.",
    },
    {
      kind: 'findbug',
      prompt: 'This handler creates an order. Which line breaks the response?',
      code: go`
func create(w http.ResponseWriter, r *http.Request) {
	o, err := svc.Create(r.Context())
	if err != nil {
		http.Error(w, "failed", http.StatusInternalServerError)
		return
	}
	w.WriteHeader(http.StatusCreated)
	w.Header().Set("Location", "/orders/"+o.ID)
	json.NewEncoder(w).Encode(o)
}`,
      bugLines: [8],
      explanation: "The `Location` header is set after `WriteHeader` has already sent the headers, so it is silently dropped. Set headers first, then call `WriteHeader`.",
    },
  ],
  exercises: [
    {
      id: 'l5-rest-resources-ex1',
      title: 'Idempotent payments',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "Implement `(*Payments).create`, the handler for `POST /payments`. The body is JSON `{\"amount\": 500}`.",
        "- If the `Idempotency-Key` header is **missing**, respond **400**.\n- If the key is **new**: assign the next ID (`\"p1\"`, `\"p2\"`, ...), store the payment, set `Location: /payments/<id>`, respond **201** with the payment as JSON.\n- If the key was **seen before**: do not create anything. Respond **201** again with the same payment and `Location`.\n- If the body is not valid JSON, respond **400**.",
        "`p.created` must count only real creations. The handler may run concurrently, so keep the mutex.",
      ),
      starter: go`
package main

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
)

type Payment struct {
	ID     string ´json:"id"´
	Amount int    ´json:"amount"´
}

type Payments struct {
	mu      sync.Mutex
	created int
	byKey   map[string]Payment
}

func (p *Payments) create(w http.ResponseWriter, r *http.Request) {
	// TODO: require Idempotency-Key, decode the body,
	// reuse the stored payment for a known key, otherwise create one.
	http.Error(w, "not implemented", http.StatusNotImplemented)
}

func main() {
	p := &Payments{byKey: map[string]Payment{}}
	for i := 0; i < 2; i++ {
		req := httptest.NewRequest("POST", "/payments", strings.NewReader(´{"amount":500}´))
		req.Header.Set("Idempotency-Key", "abc")
		rec := httptest.NewRecorder()
		p.create(rec, req)
		fmt.Print(rec.Code, " ", rec.Body.String())
	}
	fmt.Println("created:", p.created)
	_ = json.Marshal
}
`,
      solution: go`
package main

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
)

type Payment struct {
	ID     string ´json:"id"´
	Amount int    ´json:"amount"´
}

type Payments struct {
	mu      sync.Mutex
	created int
	byKey   map[string]Payment
}

func (p *Payments) create(w http.ResponseWriter, r *http.Request) {
	key := r.Header.Get("Idempotency-Key")
	if key == "" {
		http.Error(w, "Idempotency-Key header required", http.StatusBadRequest)
		return
	}
	var in Payment
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		http.Error(w, "invalid JSON body", http.StatusBadRequest)
		return
	}
	p.mu.Lock()
	pay, seen := p.byKey[key]
	if !seen {
		p.created++
		pay = Payment{ID: fmt.Sprintf("p%d", p.created), Amount: in.Amount}
		p.byKey[key] = pay
	}
	p.mu.Unlock()

	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Location", "/payments/"+pay.ID)
	w.WriteHeader(http.StatusCreated)
	json.NewEncoder(w).Encode(pay)
}

func main() {
	p := &Payments{byKey: map[string]Payment{}}
	for i := 0; i < 2; i++ {
		req := httptest.NewRequest("POST", "/payments", strings.NewReader(´{"amount":500}´))
		req.Header.Set("Idempotency-Key", "abc")
		rec := httptest.NewRecorder()
		p.create(rec, req)
		fmt.Print(rec.Code, " ", rec.Body.String())
	}
	fmt.Println("created:", p.created)
}
`,
      hints: [
        "Check the header first: `r.Header.Get(\"Idempotency-Key\")` returns \"\" when it's missing.",
        "Under the mutex, look the key up in `p.byKey`; only when it's absent increment `p.created` and build `Payment{ID: fmt.Sprintf(\"p%d\", p.created), ...}`.",
        "Set `Location` (and `Content-Type`) before `w.WriteHeader(http.StatusCreated)`, then encode the payment.",
      ],
      check: {
        type: 'test',
        testCode: go`
package main

import (
	"encoding/json"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
)

func post(p *Payments, key, body string) *httptest.ResponseRecorder {
	req := httptest.NewRequest("POST", "/payments", strings.NewReader(body))
	if key != "" {
		req.Header.Set("Idempotency-Key", key)
	}
	rec := httptest.NewRecorder()
	p.create(rec, req)
	return rec
}

func TestIdempotentRetry(t *testing.T) {
	p := &Payments{byKey: map[string]Payment{}}
	a := post(p, "k1", ´{"amount":500}´)
	b := post(p, "k1", ´{"amount":500}´)
	if a.Code != 201 || b.Code != 201 {
		t.Fatalf("statuses = %d, %d; want 201, 201", a.Code, b.Code)
	}
	if p.created != 1 {
		t.Fatalf("created = %d after a retry, want 1", p.created)
	}
	var pa, pb Payment
	json.Unmarshal(a.Body.Bytes(), &pa)
	json.Unmarshal(b.Body.Bytes(), &pb)
	if pa != pb || pa.ID != "p1" || pa.Amount != 500 {
		t.Fatalf("bodies = %+v and %+v, want the same payment {p1 500}", pa, pb)
	}
	if loc := b.Header().Get("Location"); loc != "/payments/p1" {
		t.Fatalf("Location = %q, want /payments/p1", loc)
	}
}

func TestNewKeyCreates(t *testing.T) {
	p := &Payments{byKey: map[string]Payment{}}
	post(p, "k1", ´{"amount":1}´)
	rec := post(p, "k2", ´{"amount":2}´)
	if p.created != 2 || rec.Header().Get("Location") != "/payments/p2" {
		t.Fatalf("created=%d Location=%q, want 2 and /payments/p2", p.created, rec.Header().Get("Location"))
	}
}

func TestBadRequests(t *testing.T) {
	p := &Payments{byKey: map[string]Payment{}}
	if rec := post(p, "", ´{"amount":1}´); rec.Code != 400 {
		t.Fatalf("missing key: status %d, want 400", rec.Code)
	}
	if rec := post(p, "k", ´{oops´); rec.Code != 400 {
		t.Fatalf("bad JSON: status %d, want 400", rec.Code)
	}
	if p.created != 0 {
		t.Fatalf("created = %d after bad requests, want 0", p.created)
	}
}

func TestConcurrentRetries(t *testing.T) {
	p := &Payments{byKey: map[string]Payment{}}
	var wg sync.WaitGroup
	for i := 0; i < 20; i++ {
		wg.Go(func() { post(p, "same", ´{"amount":9}´) })
	}
	wg.Wait()
	if p.created != 1 {
		t.Fatalf("created = %d after 20 concurrent retries, want 1", p.created)
	}
}
`,
      },
      expectedOutputDescription: 'Retries with the same key return the same payment and create it once; new keys create; missing key or bad JSON gives 400.',
    },
  ],
  summary: [
    'Resources are nouns at URLs; HTTP methods are the verbs.',
    'GET/HEAD are safe; GET, HEAD, PUT and DELETE are idempotent; POST is neither.',
    'Use status codes for outcomes: 201 + Location on create, 204 without body, 4xx client errors, 5xx server errors.',
    'Go 1.22+ ServeMux routes by method and answers 405 with an Allow header automatically.',
    'Idempotency keys make retried POSTs safe for payments and orders.',
  ],
  furtherReading: [
    { title: 'RFC 9110: HTTP Semantics, Methods', url: 'https://www.rfc-editor.org/rfc/rfc9110.html#name-methods', kind: 'spec' },
    { title: 'RFC 9110: Status Codes', url: 'https://www.rfc-editor.org/rfc/rfc9110.html#name-status-codes', kind: 'spec' },
    { title: 'MDN: HTTP request methods', url: 'https://developer.mozilla.org/en-US/docs/Web/HTTP/Methods', kind: 'tutorial' },
    { title: 'Routing Enhancements for Go 1.22', url: 'https://go.dev/blog/routing-enhancements', kind: 'blog' },
  ],
  thinking: {
    model:
      'Design the API as a set of things (resources) with addresses, and let the method say what you do to the thing. A client, a proxy or a retry library should be able to tell from the method and status alone whether repeating a request is safe and what happened.',
    questions: [
      'What are the nouns here, and which ones does a client need to address directly?',
      'Is this operation safe, idempotent, or neither, and does the method I picked promise the same thing?',
      'What happens if the client sends this request twice because the first response got lost?',
      'Which status code tells the client exactly what to do next: retry, fix input, or stop?',
      'Does the response tell the client where the new or changed resource lives?',
    ],
    approach: [
      'Write the domain as nouns and their relationships before writing any route.',
      'Map each user action to a method on a resource; if no method fits, consider a sub-resource (for example an action record) before a verb in the URL.',
      'For every write, decide its retry story: naturally idempotent (PUT, DELETE) or protected by an idempotency key.',
      'List every outcome per endpoint and give each its status code; check that clients can act on the difference.',
      'Try the API from the client side with curl and a flaky network in mind.',
    ],
    rulesOfThumb: [
      'If a URL contains a verb, look for the missing noun.',
      'Any POST that moves money, sends a message or creates an order needs an idempotency key.',
      'Status codes are for machines, bodies are for humans: get the code right first.',
      'Strict REST is a means, not a goal; a clearly named RPC-style endpoint beats a forced resource model for genuinely procedural actions.',
    ],
    misconceptions: [
      {
        myth: 'Idempotent means the response is the same every time.',
        reality: 'It means the effect on the server is the same; a second DELETE may return 404 and still be idempotent.',
      },
      {
        myth: 'PUT and POST are interchangeable ways to save data.',
        reality: 'PUT replaces the resource at a known URL and can be retried; POST asks the server to create or process and is not retry-safe by default.',
      },
    ],
    models: ['assume-it-happens-twice', 'boundaries-and-contracts', 'name-the-tradeoff'],
  },
}
