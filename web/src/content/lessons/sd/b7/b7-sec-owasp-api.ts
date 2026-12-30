import type { Lesson } from '../../../../types/content.ts'
import { fence, md } from '../b6/md.ts'

const exampleCode = `package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
)

type User struct {
	ID   string
	Role string
}

type ctxKey struct{}

// authn stands in for real session or JWT verification (API2): no valid token, no request.
func authn(tokens map[string]User, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		u, ok := tokens[strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer ")]
		if !ok {
			http.Error(w, "unauthenticated", http.StatusUnauthorized)
			return
		}
		next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), ctxKey{}, u)))
	})
}

func userFrom(r *http.Request) User { return r.Context().Value(ctxKey{}).(User) }

type Invoice struct {
	ID, Owner    string
	Amount       int
	InternalNote string // never leaves the server
}

// invoiceView is the explicit response shape (API3: no accidental fields).
type invoiceView struct {
	ID     string \`json:"id"\`
	Amount int    \`json:"amount"\`
}

type API struct {
	invoices     map[string]Invoice
	webhookHosts map[string]bool
}

// API1 BOLA: the object must belong to the caller. 404 avoids confirming the ID exists.
func (a *API) getInvoice(w http.ResponseWriter, r *http.Request) {
	inv, ok := a.invoices[r.PathValue("id")]
	if !ok || inv.Owner != userFrom(r).ID {
		http.Error(w, "not found", http.StatusNotFound)
		return
	}
	json.NewEncoder(w).Encode(invoiceView{ID: inv.ID, Amount: inv.Amount})
}

// API5 BFLA: admin functions check the role on the server, every time.
func (a *API) listAllInvoices(w http.ResponseWriter, r *http.Request) {
	if userFrom(r).Role != "admin" {
		http.Error(w, "forbidden", http.StatusForbidden)
		return
	}
	fmt.Fprintf(w, "%d invoices\\n", len(a.invoices))
}

// API4 Unrestricted Resource Consumption: cap the body (and, elsewhere, page sizes and rates).
// API7 SSRF: only call webhook URLs on an allowlist of https hosts.
func (a *API) registerWebhook(w http.ResponseWriter, r *http.Request) {
	r.Body = http.MaxBytesReader(w, r.Body, 1<<10)
	var in struct {
		URL string \`json:"url"\`
	}
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		if _, ok := errors.AsType[*http.MaxBytesError](err); ok {
			http.Error(w, "body too large", http.StatusRequestEntityTooLarge)
			return
		}
		http.Error(w, "bad json", http.StatusBadRequest)
		return
	}
	u, err := url.Parse(in.URL)
	if err != nil || u.Scheme != "https" || !a.webhookHosts[u.Hostname()] || u.User != nil {
		http.Error(w, "url not allowed", http.StatusBadRequest)
		return
	}
	fmt.Fprintf(w, "webhook registered for %s\\n", u.Hostname())
}

func main() {
	a := &API{
		invoices: map[string]Invoice{
			"inv-1": {ID: "inv-1", Owner: "alice", Amount: 120, InternalNote: "VIP discount"},
			"inv-2": {ID: "inv-2", Owner: "bob", Amount: 75},
		},
		webhookHosts: map[string]bool{"hooks.partner.example": true},
	}
	mux := http.NewServeMux()
	mux.HandleFunc("GET /invoices/{id}", a.getInvoice)
	mux.HandleFunc("GET /admin/invoices", a.listAllInvoices)
	mux.HandleFunc("POST /webhooks", a.registerWebhook)
	h := authn(map[string]User{"tok-alice": {"alice", "user"}, "tok-root": {"root", "admin"}}, mux)

	do := func(method, path, token, body string) {
		req := httptest.NewRequest(method, path, strings.NewReader(body))
		if token != "" {
			req.Header.Set("Authorization", "Bearer "+token)
		}
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		fmt.Printf("%-4s %-28s %-9s -> %d %s", method, path, token, rec.Code, rec.Body.String())
	}
	do("GET", "/invoices/inv-1", "", "")
	do("GET", "/invoices/inv-1", "tok-alice", "")
	do("GET", "/invoices/inv-2", "tok-alice", "")
	do("GET", "/admin/invoices", "tok-alice", "")
	do("GET", "/admin/invoices", "tok-root", "")
	do("POST", "/webhooks", "tok-alice", \`{"url":"https://hooks.partner.example/x"}\`)
	do("POST", "/webhooks", "tok-alice", \`{"url":"http://169.254.169.254/latest/meta-data/"}\`)
	do("POST", "/webhooks", "tok-alice", \`{"url":"https://\`+strings.Repeat("a", 2000)+\`"}\`)
}`

const bolaStarter = `package main

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
)

type ctxKey struct{}

// WithUser is what the (already written) authentication middleware does.
func WithUser(ctx context.Context, userID string) context.Context {
	return context.WithValue(ctx, ctxKey{}, userID)
}

func UserID(r *http.Request) string { id, _ := r.Context().Value(ctxKey{}).(string); return id }

type Document struct {
	ID         string   \`json:"id"\`
	Owner      string   \`json:"owner"\`
	OwnerEmail string   \`json:"owner_email"\`
	Title      string   \`json:"title"\`
	Body       string   \`json:"body"\`
	Viewers    []string \`json:"viewers"\`
}

type Store struct{ Docs map[string]Document }

// GetDocument serves GET /docs/{id}.
// TODO (API1 BOLA): only the owner or a listed viewer may read it; everyone
// else (and unknown ids) gets 404.
// TODO (API3): respond with exactly {"id","title","body"}, nothing else.
func (s *Store) GetDocument(w http.ResponseWriter, r *http.Request) {
	doc, ok := s.Docs[r.PathValue("id")]
	if !ok {
		http.Error(w, "not found", http.StatusNotFound)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(doc)
}

func main() {
	s := &Store{Docs: map[string]Document{
		"d1": {ID: "d1", Owner: "alice", OwnerEmail: "alice@example.com", Title: "Plan", Body: "...", Viewers: []string{"bob"}},
	}}
	mux := http.NewServeMux()
	mux.HandleFunc("GET /docs/{id}", s.GetDocument)
	for _, user := range []string{"alice", "bob", "mallory"} {
		req := httptest.NewRequest("GET", "/docs/d1", nil)
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, req.WithContext(WithUser(req.Context(), user)))
		fmt.Print(user, " ", rec.Code, " ", rec.Body.String())
	}
}`

const bolaSolution = `package main

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"slices"
)

type ctxKey struct{}

// WithUser is what the (already written) authentication middleware does.
func WithUser(ctx context.Context, userID string) context.Context {
	return context.WithValue(ctx, ctxKey{}, userID)
}

func UserID(r *http.Request) string { id, _ := r.Context().Value(ctxKey{}).(string); return id }

type Document struct {
	ID         string   \`json:"id"\`
	Owner      string   \`json:"owner"\`
	OwnerEmail string   \`json:"owner_email"\`
	Title      string   \`json:"title"\`
	Body       string   \`json:"body"\`
	Viewers    []string \`json:"viewers"\`
}

type Store struct{ Docs map[string]Document }

// GetDocument serves GET /docs/{id}.
// API1 BOLA: only the owner or a listed viewer may read it; everyone
// else (and unknown ids) gets 404.
// API3: respond with exactly {"id","title","body"}, nothing else.
func (s *Store) GetDocument(w http.ResponseWriter, r *http.Request) {
	doc, ok := s.Docs[r.PathValue("id")]
	user := UserID(r)
	if !ok || user == "" || (doc.Owner != user && !slices.Contains(doc.Viewers, user)) {
		http.Error(w, "not found", http.StatusNotFound)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(struct {
		ID    string \`json:"id"\`
		Title string \`json:"title"\`
		Body  string \`json:"body"\`
	}{doc.ID, doc.Title, doc.Body})
}

func main() {
	s := &Store{Docs: map[string]Document{
		"d1": {ID: "d1", Owner: "alice", OwnerEmail: "alice@example.com", Title: "Plan", Body: "...", Viewers: []string{"bob"}},
	}}
	mux := http.NewServeMux()
	mux.HandleFunc("GET /docs/{id}", s.GetDocument)
	for _, user := range []string{"alice", "bob", "mallory"} {
		req := httptest.NewRequest("GET", "/docs/d1", nil)
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, req.WithContext(WithUser(req.Context(), user)))
		fmt.Print(user, " ", rec.Code, " ", rec.Body.String())
	}
}`

const bolaTest = `package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"slices"
	"testing"
)

func get(t *testing.T, user, id string) *httptest.ResponseRecorder {
	t.Helper()
	s := &Store{Docs: map[string]Document{
		"d1": {ID: "d1", Owner: "alice", OwnerEmail: "alice@example.com", Title: "Plan", Body: "secret plan", Viewers: []string{"bob"}},
		"d2": {ID: "d2", Owner: "carol", Title: "Other", Body: "x"},
	}}
	mux := http.NewServeMux()
	mux.HandleFunc("GET /docs/{id}", s.GetDocument)
	req := httptest.NewRequest("GET", "/docs/"+id, nil)
	if user != "" {
		req = req.WithContext(WithUser(req.Context(), user))
	}
	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	return rec
}

func TestOwnerAndViewerCanRead(t *testing.T) {
	for _, user := range []string{"alice", "bob"} {
		rec := get(t, user, "d1")
		if rec.Code != http.StatusOK {
			t.Fatalf("%s reading d1: status %d, want 200", user, rec.Code)
		}
		var got map[string]any
		if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil {
			t.Fatalf("response is not JSON: %v", err)
		}
		keys := make([]string, 0, len(got))
		for k := range got {
			keys = append(keys, k)
		}
		slices.Sort(keys)
		if !slices.Equal(keys, []string{"body", "id", "title"}) {
			t.Errorf("response fields = %v, want exactly [body id title] (no owner, email or viewers)", keys)
		}
		if got["body"] != "secret plan" {
			t.Errorf("body = %v", got["body"])
		}
	}
}

func TestOthersGet404(t *testing.T) {
	cases := []struct{ user, id string }{
		{"mallory", "d1"}, // exists, not theirs: must look exactly like a missing id
		{"bob", "d2"},     // viewer of d1 only
		{"alice", "nope"}, // missing
		{"", "d1"},        // no user in context at all
	}
	for _, c := range cases {
		if rec := get(t, c.user, c.id); rec.Code != http.StatusNotFound {
			t.Errorf("user %q reading %s: status %d, want 404", c.user, c.id, rec.Code)
		}
	}
}`

const limitStarter = `package main

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"unicode/utf8"
)

const (
	MaxBodyBytes = 4 << 10 // 4 KiB
	MaxTextRunes = 280
)

// CreateComment serves POST /comments with a JSON body {"text": "..."}.
//   - body larger than MaxBodyBytes -> 413, without reading the whole body
//   - malformed JSON                 -> 400
//   - empty text or more than MaxTextRunes characters -> 422
//   - otherwise                      -> 201 and "created\\n"
//
// TODO: the size limit is missing, so a client can send a 1 GB body.
func CreateComment(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Text string \`json:"text"\`
	}
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		http.Error(w, "bad json", http.StatusBadRequest)
		return
	}
	if n := utf8.RuneCountInString(in.Text); n == 0 || n > MaxTextRunes {
		http.Error(w, "text must be 1-280 characters", http.StatusUnprocessableEntity)
		return
	}
	w.WriteHeader(http.StatusCreated)
	fmt.Fprintln(w, "created")
}

func main() {
	for _, body := range []string{\`{"text":"hi"}\`, \`{"text":"\` + strings.Repeat("x", 5000) + \`"}\`, \`{\`} {
		rec := httptest.NewRecorder()
		CreateComment(rec, httptest.NewRequest("POST", "/comments", strings.NewReader(body)))
		fmt.Println(len(body), rec.Code)
	}
}`

const limitSolution = `package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"unicode/utf8"
)

const (
	MaxBodyBytes = 4 << 10 // 4 KiB
	MaxTextRunes = 280
)

// CreateComment serves POST /comments with a JSON body {"text": "..."}.
//   - body larger than MaxBodyBytes -> 413, without reading the whole body
//   - malformed JSON                 -> 400
//   - empty text or more than MaxTextRunes characters -> 422
//   - otherwise                      -> 201 and "created\\n"
func CreateComment(w http.ResponseWriter, r *http.Request) {
	r.Body = http.MaxBytesReader(w, r.Body, MaxBodyBytes)
	var in struct {
		Text string \`json:"text"\`
	}
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		if _, ok := errors.AsType[*http.MaxBytesError](err); ok {
			http.Error(w, "body too large", http.StatusRequestEntityTooLarge)
			return
		}
		http.Error(w, "bad json", http.StatusBadRequest)
		return
	}
	if n := utf8.RuneCountInString(in.Text); n == 0 || n > MaxTextRunes {
		http.Error(w, "text must be 1-280 characters", http.StatusUnprocessableEntity)
		return
	}
	w.WriteHeader(http.StatusCreated)
	fmt.Fprintln(w, "created")
}

func main() {
	for _, body := range []string{\`{"text":"hi"}\`, \`{"text":"\` + strings.Repeat("x", 5000) + \`"}\`, \`{\`} {
		rec := httptest.NewRecorder()
		CreateComment(rec, httptest.NewRequest("POST", "/comments", strings.NewReader(body)))
		fmt.Println(len(body), rec.Code)
	}
}`

const limitTest = `package main

import (
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

// endless is a body that never ends: the handler must stop reading on its own.
type endless struct{ read int }

func (e *endless) Read(p []byte) (int, error) {
	for i := range p {
		p[i] = ' '
	}
	e.read += len(p)
	if e.read > 64<<20 {
		return 0, io.ErrUnexpectedEOF // safety net so a broken handler fails instead of hanging
	}
	return len(p), nil
}

func post(body io.Reader) *httptest.ResponseRecorder {
	rec := httptest.NewRecorder()
	CreateComment(rec, httptest.NewRequest("POST", "/comments", body))
	return rec
}

func TestValid(t *testing.T) {
	if rec := post(strings.NewReader(\`{"text":"hello, world"}\`)); rec.Code != http.StatusCreated {
		t.Errorf("valid comment: status %d, want 201", rec.Code)
	}
	// 280 multi-byte characters are allowed (counted as characters, not bytes).
	if rec := post(strings.NewReader(\`{"text":"\` + strings.Repeat("é", 280) + \`"}\`)); rec.Code != http.StatusCreated {
		t.Errorf("280 characters: status %d, want 201", rec.Code)
	}
}

func TestTooLargeIs413(t *testing.T) {
	big := \`{"text":"\` + strings.Repeat("x", 5000) + \`"}\`
	if rec := post(strings.NewReader(big)); rec.Code != http.StatusRequestEntityTooLarge {
		t.Errorf("5 KB body: status %d, want 413", rec.Code)
	}
	e := &endless{}
	if rec := post(e); rec.Code != http.StatusRequestEntityTooLarge {
		t.Errorf("endless body: status %d, want 413", rec.Code)
	}
	if e.read > 1<<20 {
		t.Errorf("handler read %d bytes of an endless body; it must stop near the 4 KiB limit", e.read)
	}
}

func TestBadInput(t *testing.T) {
	if rec := post(strings.NewReader(\`{"text":\`)); rec.Code != http.StatusBadRequest {
		t.Errorf("malformed JSON: status %d, want 400", rec.Code)
	}
	for _, body := range []string{\`{"text":""}\`, \`{"text":"\` + strings.Repeat("x", 281) + \`"}\`} {
		if rec := post(strings.NewReader(body)); rec.Code != http.StatusUnprocessableEntity {
			t.Errorf("body of %d bytes: status %d, want 422", len(body), rec.Code)
		}
	}
}`

export const lesson: Lesson = {
  id: 'b7-sec-owasp-api',
  moduleId: 'b7-m7-secure-design',
  title: 'The OWASP API Security Top 10',
  minutes: 18,
  objectives: [
    'Name the ten risks of the OWASP API Security Top 10 (2023) and recognize each in a design or code review',
    'Prevent broken object level authorization (BOLA) with an ownership check on every object access',
    'Prevent excessive data exposure and mass assignment with explicit request and response types',
    'Bound resource consumption with body size limits, pagination caps, timeouts and rate limits',
    'Defend outbound calls against SSRF and treat third-party API responses as untrusted input',
  ],
  skills: ['security', 'backend'],
  intro: md(
    "APIs are the main attack surface of modern systems: they expose business objects directly, they are documented (sometimes by the attacker, by watching your mobile app's traffic), and they are called by programs, so an attacker can try a million IDs as easily as one. The **OWASP API Security Top 10** is the community's ranking of the most common and impactful API risks. The current edition, from 2023, is the vocabulary security reviews and pentest reports use.",
    "Most of the list is not about exotic exploits. The top entries are **authorization** mistakes: the code authenticated the caller, then forgot to check that *this* caller may touch *this* object, *this* field, or *this* function. This lesson walks the ten risks and shows defensive Go handler code for the ones you prevent in application code.",
  ),
  analogy: md(
    "A hotel again. Checking ID at the front door (authentication) is necessary, but a guest whose key card opens every room (BOLA), who can read the manager's notes on any booking (property-level exposure), who can walk into the staff office because nobody checks (function-level authorization), or who can order 10,000 room-service meals on one tab (resource consumption) has been authenticated and is still a disaster. Every door, drawer and order needs its own check.",
  ),
  visual: {
    spec: { kind: 'http', props: { routes: ['GET /invoices/{id}', 'GET /admin/invoices', 'POST /webhooks'], middleware: ['logging', 'auth'], withDB: true } },
    caption: md(
      "Model of a Go `net/http` request lifecycle. Middleware handles concerns that apply to every request: logging and authentication here, and in production also rate limiting and body-size caps. Object-level and property-level authorization cannot live in middleware: only the handler knows which object was loaded and which fields it returns.",
    ),
  },
  internals: md(
    "### The OWASP API Security Top 10 (2023)",
    "1. **API1 Broken Object Level Authorization (BOLA)**: an endpoint takes an object ID (`/invoices/{id}`) and returns or changes the object without checking that the caller may access it. Changing the ID is the whole attack.\n2. **API2 Broken Authentication**: weak or missing authentication: credential stuffing without rate limits, tokens not validated (signature, expiry, audience), long-lived tokens in URLs, weak password reset.\n3. **API3 Broken Object Property Level Authorization**: the caller may access the object but not every property: **excessive data exposure** (returning internal fields and relying on the client to hide them) and **mass assignment** (binding a request body straight onto a model, so `\"role\":\"admin\"` or `\"price\":0` gets written).\n4. **API4 Unrestricted Resource Consumption**: no limits on request size, page size, number of operations per request (GraphQL batching), upload size, or rate, so one client exhausts CPU, memory, bandwidth or paid third-party quota (SMS, email).\n5. **API5 Broken Function Level Authorization (BFLA)**: an administrative or privileged function is reachable by ordinary users because the check is missing or done only in the UI.\n6. **API6 Unrestricted Access to Sensitive Business Flows**: a flow that is fine for one human is harmful when automated: buying all the concert tickets, mass-creating accounts, spamming referral credits.\n7. **API7 Server Side Request Forgery (SSRF)**: the API fetches a user-supplied URL (webhooks, image import, link previews) and can be steered to internal services or the cloud metadata endpoint.\n8. **API8 Security Misconfiguration**: verbose errors with stack traces, permissive CORS, missing TLS, default credentials, unnecessary HTTP methods, missing security headers.\n9. **API9 Improper Inventory Management**: forgotten old versions (`/v1` without the fixes in `/v2`), undocumented debug endpoints, staging APIs with production data.\n10. **API10 Unsafe Consumption of APIs**: trusting data from third-party APIs more than user input: no validation, following redirects blindly, no timeouts.",
    "### Where each defence lives",
    "- **Gateway or middleware** (every request): authentication (API2), rate limits and request size caps (API4, API6), TLS and security headers (API8).\n- **Handler and domain code** (per object): object-level checks (API1), explicit response and input types (API3), function-level role checks (API5), business-flow limits (API6).\n- **Outbound clients**: URL allowlists, egress proxies and network policy (API7), validation, timeouts and size limits on responses (API10).\n- **Process**: an API inventory generated from code (OpenAPI), versions retired on a schedule (API9), configuration baselines and scanning (API8).",
    "### BOLA in detail",
    "BOLA is first because it is common, easy to exploit and invisible to generic tools: a scanner cannot know that invoice 7 belongs to Bob. The fix is a check on **every** access, in the data access path: load the object **scoped to the caller** (`WHERE id = $1 AND owner_id = $2`) or compare the owner after loading. Return **404** for objects the caller may not see, so the response does not confirm which IDs exist. Random IDs (UUIDs) make guessing harder but are not a fix: IDs leak through URLs, logs and shared links.",
  ),
  deepDive: md(
    "### SSRF defences in depth",
    "A hostname allowlist is the strongest defence when the set of destinations is known. When users may supply arbitrary URLs (webhooks to any customer endpoint), validation alone is fragile: a hostname can resolve to `10.0.0.5` or `169.254.169.254`, change between your check and the connection (DNS rebinding), or redirect to an internal address. Layer the defences: allow only `https`, resolve and reject private, loopback, link-local and metadata addresses **at connection time** (a custom `net.Dialer` `Control` function sees the actual IP being dialed), disable or re-validate redirects (`http.Client.CheckRedirect`), send outbound calls through an egress proxy in an isolated network, and require IMDSv2-style session tokens for cloud metadata. The OWASP SSRF Prevention Cheat Sheet covers these layers.",
    "### Business-flow abuse (API6)",
    "Rate limits per IP are not enough against distributed bots. Identify the sensitive flows (checkout of limited stock, sign-up, referral redemption), then add limits per account, per payment instrument and per device, plus friction where it is acceptable (CAPTCHA, verification), and monitor for unusual patterns. This is a product decision as much as an engineering one.",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'API defences by layer',
        design: {
          nodes: [
            { id: 'client', kind: 'client', label: 'Mobile app / attacker script', x: 80, y: 260 },
            { id: 'gw', kind: 'api-gateway', label: 'API gateway', x: 290, y: 260, replicas: 2, config: { authn: 'validate JWT: sig, exp, aud, iss', 'rate limit': 'per user + per IP', 'max body': '1 MiB', inventory: 'only routes in the OpenAPI spec' } },
            { id: 'api', kind: 'go-service', label: 'invoices API', x: 520, y: 260, replicas: 3, config: { BOLA: 'owner_id in every query', 'response types': 'explicit DTOs', 'page size': 'max 100' } },
            { id: 'db', kind: 'postgres', label: 'invoices DB', x: 760, y: 140 },
            { id: 'hooks', kind: 'worker', label: 'webhook sender', x: 760, y: 380, config: { SSRF: 'https only, allowlist, no private IPs, no redirects', timeout: '5s' } },
            { id: 'partner', kind: 'external-api', label: 'Partner API', x: 940, y: 260, config: { treat: 'responses as untrusted input' } },
            { id: 'mon', kind: 'monitoring', label: 'Security monitoring', x: 520, y: 500 },
          ],
          edges: [
            { id: 'e1', from: 'client', to: 'gw', protocol: 'https' },
            { id: 'e2', from: 'gw', to: 'api', protocol: 'http', label: 'verified identity' },
            { id: 'e3', from: 'api', to: 'db', protocol: 'sql', label: 'WHERE id=$1 AND owner_id=$2' },
            { id: 'e4', from: 'api', to: 'hooks', protocol: 'kafka', async: true },
            { id: 'e5', from: 'hooks', to: 'partner', protocol: 'https', label: 'via egress proxy' },
            { id: 'e6', from: 'api', to: 'mon', protocol: 'otlp', async: true, label: '401/403/404 spikes, limit hits' },
          ],
          flows: [
            {
              id: 'f1',
              name: 'An attacker enumerates invoice IDs',
              steps: [
                { edge: 'e1', note: 'A script requests /invoices/1, /invoices/2, ... with a valid token for its own account.' },
                { edge: 'e2', note: 'The gateway authenticates the token and applies the per-user rate limit, slowing enumeration.' },
                { edge: 'e3', note: 'The query includes owner_id, so other users’ invoices are simply not found.' },
                { edge: 'e3', reverse: true },
                { edge: 'e2', reverse: true, note: '404 for every invoice that is not the caller’s, identical to a missing ID.' },
                { edge: 'e6', note: 'A burst of 404s from one account is a detection signal.' },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "Trust boundaries: the internet to the gateway, the gateway to the service, and the service to the outside world through the webhook sender. Generic controls sit at the gateway; object- and property-level authorization can only be done in the service, next to the data.",
    ),
  },
  tradeoffs: md(
    "### Gateway vs service enforcement",
    "Gateways centralize authentication, rate limits and size caps, so they are consistent and cannot be forgotten in one handler. But a gateway cannot know object ownership or which fields a role may see; putting coarse authorization there can create a false sense of safety. Use both: generic controls at the edge, object- and property-level checks in the service (and test them).",
    "### 404 vs 403 for unauthorized objects",
    "Returning 404 hides existence and makes enumeration less informative; returning 403 is more honest and easier to debug for legitimate clients (\"you can see this exists but need access\"). For objects whose existence is itself sensitive, use 404; for shared resources where users request access, 403 may be the better product choice.",
    "### Strict vs lenient input",
    "Rejecting unknown JSON fields (`Decoder.DisallowUnknownFields`) catches mass-assignment attempts and client bugs early, but makes adding fields a coordinated change across clients. Explicit input types that list only writable fields give most of the safety with fewer compatibility issues.",
  ),
  example: {
    runnable: true,
    code: exampleCode,
    expectedOutput: `GET  /invoices/inv-1                        -> 401 unauthenticated
GET  /invoices/inv-1              tok-alice -> 200 {"id":"inv-1","amount":120}
GET  /invoices/inv-2              tok-alice -> 404 not found
GET  /admin/invoices              tok-alice -> 403 forbidden
GET  /admin/invoices              tok-root  -> 200 2 invoices
POST /webhooks                    tok-alice -> 200 webhook registered for hooks.partner.example
POST /webhooks                    tok-alice -> 400 url not allowed
POST /webhooks                    tok-alice -> 413 body too large`,
  },
  walkthrough: [
    { lines: [14, 33], text: "`authn` stands in for real authentication (sessions or JWT validation, earlier lessons): an unknown or missing token is `401` before any handler runs, and the verified user goes into the request context under an unexported key type." },
    { lines: [35, 50], text: "The stored `Invoice` has an `InternalNote`; the response type `invoiceView` lists only the fields clients may see (**API3**). Marshalling the stored struct directly would leak every field, now and every time someone adds one." },
    { lines: [52, 60], text: "**API1 BOLA**: the handler loads by ID and checks the owner against the authenticated user. A missing ID and someone else's ID give the same `404`. In a database, put the owner in the query itself: `WHERE id = $1 AND owner_id = $2`." },
    { lines: [62, 69], text: "**API5 BFLA**: the admin endpoint checks the role on the server. Hiding the admin button in the UI protects nothing; the attacker calls the URL directly." },
    { lines: [71, 92], text: "**API4**: `http.MaxBytesReader` caps the body at 1 KiB; when exceeded, decoding fails with a `*http.MaxBytesError` (found with `errors.AsType`, Go 1.26+) and the handler answers `413`. **API7**: the webhook URL must parse, use `https`, carry no credentials and have a host on the allowlist; the cloud metadata address never qualifies." },
    { lines: [94, 106], text: "Wiring: Go 1.22+ `ServeMux` patterns include the method and a `{id}` wildcard read with `r.PathValue`, and the whole mux sits behind the authentication middleware." },
    { lines: [108, 124], text: "Each request runs in-process through `httptest.NewRecorder` (no network). The output shows each defence firing: 401 without a token, 200 for Alice's own invoice, 404 for Bob's, 403 for a non-admin, 400 for the metadata URL and 413 for an oversized body." },
  ],
  failureExperiment: {
    instructions: md(
      "**In the Go example (real execution):** introduce each vulnerability and watch the output change.",
      "1. **BOLA**: on line 55 change the condition to `!ok`. Alice's request for `inv-2` now returns Bob's invoice with `200`. Nothing else in the output changes: no error, no crash. That is why BOLA survives testing that only checks the happy path; you need a test where user A asks for user B's object.\n2. **Excessive data exposure**: on line 59 encode `inv` instead of the view. Alice's response now includes `Owner` and `\"InternalNote\":\"VIP discount\"`.\n3. **BFLA**: delete lines 64-67. Alice gets `200 2 invoices` from the admin endpoint.\n4. **SSRF**: remove `|| !a.webhookHosts[u.Hostname()]` and `u.Scheme != \"https\" ||` from line 87. The metadata URL is accepted; in a real system the next step would be your server fetching cloud credentials for the attacker.\n5. **Resource consumption**: delete line 74. The 2 KB body is now read in full and only rejected afterwards by the URL check (`400` instead of `413`); a 2 GB body would be read into memory the same way.",
    ),
  },
  production: md(
    "### Make the secure path the easy path",
    "- **Data access helpers that require the caller**: `repo.GetInvoice(ctx, userID, id)` instead of `repo.GetInvoice(ctx, id)`, so forgetting the check does not compile. For multi-tenant systems, PostgreSQL row-level security adds a second layer.\n- **Authorization tests for every endpoint**: a table of (user, object, expected status) including other users' objects and other tenants. Many teams generate these from the route list so new endpoints cannot skip them.\n- **Limits everywhere**: `http.Server` timeouts, `MaxBytesReader` (or a gateway body limit), maximum page size, maximum items per batch, per-user rate limits, and quotas on anything that costs money (SMS, email, LLM calls).\n- **Inventory**: generate OpenAPI from code or code from OpenAPI, expose only documented routes at the gateway, and retire old versions on a published schedule.\n- **Errors**: return generic messages to clients and log details server-side with a request ID; never return stack traces or SQL errors.",
    fence(`// Scoped query: the caller's ID is part of the lookup, not an afterthought.
const q = \`SELECT id, amount FROM invoices WHERE id = $1 AND owner_id = $2\`
err := db.QueryRowContext(ctx, q, invoiceID, user.ID).Scan(&v.ID, &v.Amount)
if errors.Is(err, sql.ErrNoRows) {
	return nil, ErrNotFound // same answer for "missing" and "not yours"
}`),
  ),
  mistakes: [
    {
      title: 'Trusting the ID because the user is logged in',
      wrong: `func (a *API) getInvoice(w http.ResponseWriter, r *http.Request) {
	inv, err := a.repo.Get(r.Context(), r.PathValue("id"))
	// ... authenticated by middleware, so it's fine?
	json.NewEncoder(w).Encode(inv)
}`,
      right: `inv, err := a.repo.GetForOwner(r.Context(), userFrom(r).ID, r.PathValue("id"))
if errors.Is(err, ErrNotFound) {
	http.Error(w, "not found", http.StatusNotFound)
	return
}`,
      explanation: "Authentication says who the caller is; it says nothing about whether they may read invoice 42. This is API1 (BOLA), the most common serious API vulnerability, and it also encodes the whole stored struct (API3).",
    },
    {
      title: 'Binding the request body onto the database model (mass assignment)',
      wrong: `var u User // has Role, EmailVerified, Balance...
json.NewDecoder(r.Body).Decode(&u)
repo.Update(ctx, u)`,
      right: `var in struct {
	DisplayName string \`json:"display_name"\`
	Bio         string \`json:"bio"\`
}
json.NewDecoder(r.Body).Decode(&in)
repo.UpdateProfile(ctx, userID, in.DisplayName, in.Bio)`,
      explanation: "Any field the model has becomes writable by the client: `{\"role\":\"admin\",\"balance\":1000000}`. Use a dedicated input type listing only the fields this endpoint may change (API3).",
    },
    {
      title: 'Validating a URL by string prefix',
      wrong: `if strings.HasPrefix(in.URL, "https://hooks.partner.example") { fetch(in.URL) }`,
      right: `u, err := url.Parse(in.URL)
if err != nil || u.Scheme != "https" || !allowed[u.Hostname()] || u.User != nil { reject() }`,
      explanation: "`https://hooks.partner.example.attacker.net/` and `https://hooks.partner.example@169.254.169.254/` both pass a prefix check. Parse the URL and compare the hostname exactly; then also guard the dial and redirects (API7).",
    },
    {
      title: 'Unbounded lists',
      wrong: `limit, _ := strconv.Atoi(r.URL.Query().Get("limit")) // ?limit=10000000`,
      right: `limit, err := strconv.Atoi(r.URL.Query().Get("limit"))
if err != nil || limit <= 0 { limit = 20 }
limit = min(limit, 100)`,
      explanation: "A client-controlled page size lets one request read the whole table into memory and the network (API4). Clamp it server-side, and prefer cursor pagination.",
    },
  ],
  bestPractices: [
    "Check object-level authorization on every access, ideally by scoping the query to the caller; return 404 for objects the caller may not see.",
    "Use explicit response and input types per endpoint; never marshal or bind database models directly.",
    "Check function-level permissions on the server for every privileged route; the UI is not a security boundary.",
    "Bound everything a client controls: body size, page size, batch size, rate, and cost per operation.",
    "Treat outbound URLs and third-party responses as untrusted: allowlists, private-IP blocking at dial time, timeouts, size limits and validation.",
    "Keep an inventory of every API version and endpoint, and retire old ones.",
  ],
  quiz: [
    {
      kind: 'findbug',
      prompt: "This handler is behind authentication middleware. Which line contains the security bug?",
      code: `func (a *API) deleteNote(w http.ResponseWriter, r *http.Request) {
	user := userFrom(r)
	note, ok := a.notes[r.PathValue("id")]
	if !ok {
		http.Error(w, "not found", http.StatusNotFound)
		return
	}
	if user.ID == "" {
		http.Error(w, "unauthenticated", http.StatusUnauthorized)
		return
	}
	delete(a.notes, note.ID)
	w.WriteHeader(http.StatusNoContent)
}`,
      bugLines: [4],
      explanation: "The lookup succeeds for any existing note, and nothing compares `note.Owner` with `user.ID`, so any logged-in user can delete anyone's note by ID (API1, BOLA). The fix belongs in the condition on line 4: `if !ok || note.Owner != user.ID`.",
    },
    {
      kind: 'mcq',
      prompt: "A `PATCH /users/me` handler decodes the JSON body into the full `User` struct and saves it. An attacker sends `{\"is_admin\": true}`. Which OWASP API risk is this?",
      options: ['API1 Broken Object Level Authorization', 'API3 Broken Object Property Level Authorization (mass assignment)', 'API7 Server Side Request Forgery', 'API9 Improper Inventory Management'],
      answer: 1,
      explanation: "The caller may update their own user object (so it is not BOLA) but not every property of it. Mass assignment and excessive data exposure are both API3 in the 2023 edition.",
    },
    {
      kind: 'predict',
      prompt: "Which of these URLs pass a naive `strings.HasPrefix(u, \"https://api.partner.example\")` check, and what does `url.Parse` say the hostname is?",
      code: `package main

import (
	"fmt"
	"net/url"
	"strings"
)

func main() {
	for _, s := range []string{
		"https://api.partner.example/hook",
		"https://api.partner.example.evil.test/hook",
		"https://api.partner.example@169.254.169.254/latest",
	} {
		u, _ := url.Parse(s)
		fmt.Println(strings.HasPrefix(s, "https://api.partner.example"), u.Hostname())
	}
}`,
      answer: `true api.partner.example
true api.partner.example.evil.test
true 169.254.169.254`,
      explanation: "All three pass the prefix check, but only the first goes to the partner. In the third, `api.partner.example` is the **userinfo** part and the real host is the cloud metadata address. Parse the URL, compare `Hostname()` exactly against an allowlist, and reject URLs with userinfo.",
    },
    {
      kind: 'mcq',
      prompt: "Your `/v2` API fixed a BOLA bug, but `/v1` is still deployed for an old mobile app and still has the bug. Which risk describes the underlying problem?",
      options: ['API8 Security Misconfiguration', 'API9 Improper Inventory Management', 'API10 Unsafe Consumption of APIs', 'API2 Broken Authentication'],
      answer: 1,
      explanation: "Old, forgotten or undocumented versions and hosts that do not receive fixes are API9. Keep an inventory and retire versions deliberately.",
    },
  ],
  exercises: [
    {
      id: 'b7-owasp-ex1',
      title: 'Fix BOLA and excessive data exposure',
      kind: 'debug',
      difficulty: 'medium',
      prompt: md(
        "`GET /docs/{id}` returns any document to any logged-in user, with every stored field. Fix `GetDocument`:",
        "- Only the document's `Owner` or a user listed in `Viewers` may read it. Everyone else, a request with no user, and unknown IDs all get **404** (identical responses, so IDs cannot be probed).\n- The response body must be JSON with **exactly** the fields `id`, `title` and `body`: no owner, email or viewer list.",
        "The authenticated user ID is in the request context (`UserID(r)`), put there by middleware that is not part of this exercise.",
      ),
      starter: bolaStarter,
      solution: bolaSolution,
      hints: [
        "`slices.Contains(doc.Viewers, user)` checks the viewer list.",
        "Combine the conditions: `if !ok || user == \"\" || (doc.Owner != user && !slices.Contains(doc.Viewers, user))`.",
        "Encode an anonymous struct (or a named view type) with only the three tagged fields.",
      ],
      check: { type: 'test', testCode: bolaTest },
      expectedOutputDescription: "`go test` passes: owner and viewer get exactly {id, title, body}; other users, anonymous requests and unknown IDs get 404.",
    },
    {
      id: 'b7-owasp-ex2',
      title: 'Bound the request body',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "`CreateComment` reads the whole request body, however large (API4). Add a limit with `http.MaxBytesReader` so that:",
        "- a body over `MaxBodyBytes` (4 KiB) answers **413** and the handler stops reading near the limit, even for an endless body;\n- malformed JSON still answers 400, and the existing 422 and 201 rules are unchanged.",
        "Detect the limit with `errors.AsType[*http.MaxBytesError](err)` (Go 1.26+) or `errors.As`.",
      ),
      starter: limitStarter,
      solution: limitSolution,
      hints: [
        "Wrap the body first thing in the handler: `r.Body = http.MaxBytesReader(w, r.Body, MaxBodyBytes)`.",
        "The JSON decoder returns the reader's error, so check for `*http.MaxBytesError` before answering 400.",
      ],
      check: { type: 'test', testCode: limitTest },
      expectedOutputDescription: "`go test` passes: 201 for valid comments, 413 for a 5 KB or endless body, 400 for malformed JSON, 422 for empty or too-long text.",
    },
  ],
  realWorld: md(
    "- **OWASP** publishes the API Security Top 10 (2023 edition) with a page per risk: example attack scenarios, how to prevent it, and references. The 2023 edition merged excessive data exposure and mass assignment into API3 and added Unrestricted Access to Sensitive Business Flows, SSRF and Unsafe Consumption of APIs.\n- **Cloud metadata SSRF** is a well-known pattern: an SSRF reaching the instance metadata service at `169.254.169.254` can expose temporary cloud credentials. AWS's IMDSv2 requires a session token obtained with a `PUT` request, which most SSRF primitives cannot send; it is a defence in depth, not a substitute for fixing SSRF.\n- **Generic pattern**: public bug bounty reports for APIs are dominated by authorization flaws (IDOR/BOLA), because each one is specific to the application's data model and cannot be caught by a generic scanner.",
  ),
  goConnection: {
    lessons: ['l5-authz', 'l5-validation', 'l5-request-json', 'l5-rate-limiting', 'l5-routing-servemux', 'l3-http-testing-handlers', 'l7-security-web'],
    note: md(
      "Go's standard library has the pieces: `http.MaxBytesReader` and `*http.MaxBytesError` for body limits, `http.Server` timeouts, `ServeMux` method-and-wildcard patterns with `r.PathValue`, `net/url` for parsing URLs, `net.Dialer.Control` to vet the IP actually dialed, and `httptest` to write table-driven authorization tests without a network. Explicit request and response structs with JSON tags are the idiomatic defence against API3.",
    ),
  },
  summary: [
    'The OWASP API Security Top 10 (2023): BOLA, Broken Authentication, Broken Object Property Level Authorization, Unrestricted Resource Consumption, BFLA, Sensitive Business Flows, SSRF, Security Misconfiguration, Improper Inventory Management, Unsafe Consumption of APIs.',
    'BOLA is first: check on every access that the caller may use this object, ideally inside the query, and answer 404 otherwise.',
    'Use explicit input and output types to prevent mass assignment and excessive data exposure.',
    'Bound body size, page size, batch size, rate and cost; MaxBytesReader and server timeouts are the Go basics.',
    'Treat outbound URLs and third-party data as untrusted: parse and allowlist hosts, block internal IPs at dial time, set timeouts.',
    'Test authorization explicitly: user A requesting user B’s objects must be in the test suite.',
  ],
  furtherReading: [
    { title: 'OWASP API Security Top 10 (2023)', url: 'https://owasp.org/API-Security/editions/2023/en/0x11-t10/', kind: 'official' },
    { title: 'OWASP API1:2023 Broken Object Level Authorization', url: 'https://owasp.org/API-Security/editions/2023/en/0xa1-broken-object-level-authorization/', kind: 'official' },
    { title: 'OWASP API3:2023 Broken Object Property Level Authorization', url: 'https://owasp.org/API-Security/editions/2023/en/0xa3-broken-object-property-level-authorization/', kind: 'official' },
    { title: 'OWASP API4:2023 Unrestricted Resource Consumption', url: 'https://owasp.org/API-Security/editions/2023/en/0xa4-unrestricted-resource-consumption/', kind: 'official' },
    { title: 'OWASP Server Side Request Forgery Prevention Cheat Sheet', url: 'https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html', kind: 'official' },
    { title: 'OWASP Mass Assignment Cheat Sheet', url: 'https://cheatsheetseries.owasp.org/cheatsheets/Mass_Assignment_Cheat_Sheet.html', kind: 'official' },
    { title: 'OWASP Authorization Cheat Sheet', url: 'https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html', kind: 'official' },
    { title: 'Go: net/http MaxBytesReader', url: 'https://pkg.go.dev/net/http#MaxBytesReader', kind: 'package' },
    { title: 'Go security best practices', url: 'https://go.dev/doc/security/best-practices', kind: 'official' },
  ],
  glossary: ['sd-owasp-api-top10', 'sd-bola', 'sd-ssrf', 'sd-mass-assignment', 'sd-bfla'],
  thinking: {
    model:
      'Assume the attacker has **your API docs and a script that can try every ID, every field and every endpoint**, because they do. Authentication tells you who knocked; nearly every item on the list is a door, a drawer or a tap that nobody checked after that.',
    questions: [
      'For each ID in the path, query or body, where is the check that this caller may touch that exact object?',
      'Which fields can the caller write, and which can they read? Are both lists explicit?',
      'Is this function meant only for admins or internal callers, and what stops a normal user from calling it?',
      'What is the largest request, page, batch or fan-out a caller can trigger, and what does it cost us?',
      'Does this endpoint fetch a URL or trust data from another API, and what if that input is hostile?',
    ],
    approach: [
      'List every endpoint (including old versions and internal ones) and tag each with who may call it.',
      'Put the ownership or tenant check inside the query for every object access and return 404 when it fails.',
      'Use separate request and response types per endpoint so binding and serialization only touch allowed fields.',
      'Bound everything: body size, page size, batch size, timeouts, rate and cost per caller.',
      'Treat outbound URLs and third-party responses as untrusted input; allowlist hosts and block internal addresses at dial time.',
      'Add tests where user A asks for user B\'s objects and a normal user calls admin functions.',
    ],
    rulesOfThumb: [
      'Random or UUID IDs slow enumeration down but are not authorization; the check is still mandatory.',
      'Never bind a request body straight onto a database model; one extra field like `is_admin` becomes privilege escalation.',
      'An endpoint without a documented owner and version is a forgotten endpoint waiting to be found.',
      'Validate URLs after resolving and at connect time, not by string prefix; redirects and DNS can change the target.',
    ],
    misconceptions: [
      {
        myth: 'The OWASP API Top 10 is mostly about injection.',
        reality: 'The 2023 list is dominated by authorization and resource-limit failures; injection is folded into broader categories.',
      },
      {
        myth: 'Our API is only used by our own app, so nobody will call it directly.',
        reality: 'Anyone can read your app\'s traffic and replay or edit requests. The API itself is the boundary.',
      },
    ],
    models: ['think-like-an-attacker', 'boundaries-and-contracts', 'blast-radius'],
  },
}
