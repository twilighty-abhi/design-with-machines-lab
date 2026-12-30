import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l5b.ts'

export const lesson: Lesson = {
  id: 'l5-authz',
  moduleId: 'l5-m11-authorization',
  title: 'Roles, permissions and ownership',
  minutes: 14,
  objectives: [
    'Separate authentication (who are you?) from authorization (may you do this?)',
    'Model roles as sets of permissions and check permissions, not role names',
    'Enforce per-resource ownership checks in the service layer, not only in middleware',
    'Choose deliberately between 403 Forbidden and 404 Not Found',
    'Recognize and fix insecure direct object references (IDOR)',
  ],
  skills: ['backend'],
  intro: md(
    "Authentication tells you **who** the caller is. Authorization decides **what** they may do. A request can pass authentication and still be refused: a logged-in viewer may read documents but not delete them, and a logged-in editor may edit *their own* documents but not someone else's.",
    "Most real APIs need two layers. **Coarse** checks ask \"can this caller do this kind of thing at all?\" (does the role grant `doc:write`?) and fit naturally in middleware or at route registration. **Fine-grained** checks ask \"can this caller do it to *this* resource?\" (does this user own document 42?). They need the resource, so they live next to the data in the service layer.",
    "Go has no built-in authorization framework, and you rarely need one. Plain functions, a map from roles to permissions and the request context cover most services. Authorization bugs are among the most common serious vulnerabilities in web APIs (OWASP ranks broken access control first), and almost all of them are a check someone forgot.",
  ),
  analogy: md(
    "A hotel key card. The front desk (authentication) confirms your identity and issues a card. The card's *role* lets you into the gym and the lift (coarse permissions). The door of room 412 checks that the card is for **room 412** (ownership). A card that opens the gym doesn't open every bedroom, and a hotel that only checked \"is this a valid card?\" at the lift would let any guest into any room.",
  ),
  visual: {
    spec: {
      kind: 'http',
      props: {
        routes: ['GET /docs/{id}', 'PUT /docs/{id}', 'DELETE /docs/{id}'],
        middleware: ['logging', 'auth'],
        withDB: true,
      },
    },
    caption: md(
      "Send requests with and without an `Authorization` header. The `auth` middleware only answers *who* (or rejects with 401). Everything about *what* happens later: a permission check wrapped around each route, and an ownership check inside the handler once the document has been loaded from the database. Where in this chain could a missing check let user B delete user A's document?",
    ),
  },
  internals: md(
    "### The building blocks",
    "- **Identity in the context.** Authentication middleware stores the user in `r.Context()` under an unexported key type (lesson `l5-authn-middleware`). Authorization code reads it back with a type assertion; a missing user means a wiring bug, so treat it as \"deny\".\n- **Permissions, not role names.** Code asks `u.Can(DocWrite)`, and a single table maps roles to permissions. Adding a `moderator` role then changes one map entry instead of every `if role == \"admin\" || role == \"editor\"`.\n- **Route-level checks.** Wrap handlers at registration: `mux.Handle(\"PUT /docs/{id}\", require(DocWrite, h))`. The route table then documents who may call what.\n- **Resource-level checks.** The service loads the resource and asks a **policy function**, such as `authorize(user, action, doc) error`. Policy functions are pure, so they are easy to table-test.",
    "### 403 or 404?",
    "`403 Forbidden` means \"I know who you are and the answer is no\". Use it when the caller is allowed to know that the resource exists: a viewer trying to edit a shared document. `404 Not Found` hides existence. Use it when even confirming that `/invoices/1007` exists leaks information to a stranger. A common rule is: if the caller can't **read** it, respond 404; if they can read it but not change it, respond 403. `401 Unauthorized` is only for missing or invalid credentials, despite its name.",
    "### Defense in depth",
    "Check in more than one layer. The route-level permission keeps clearly unauthorized calls away from the service; the service-level ownership check protects every caller of the service (HTTP handlers, gRPC, background jobs). Scoping queries by owner (`WHERE id = $1 AND owner_id = $2`) adds a third line that also stops accidental leaks in list endpoints.",
    "> None of this is Go-specific behavior with spec guarantees: it is application design. The Go parts you rely on are `context.WithValue`, `Request.PathValue` (Go 1.22) and ordinary interfaces and functions.",
  ),
  deepDive: md(
    "### RBAC, ABAC and policy engines",
    "**Role-based access control (RBAC)** grants permissions to roles and roles to users. **Attribute-based access control (ABAC)** decides from attributes of the user, the resource and the environment (\"owner may edit until the document is locked\"). Real systems mix both: the role table answers the coarse question and a policy function handles attributes such as ownership, team membership or document state.",
    "When rules become numerous or must be managed outside the code, teams move them into a policy engine such as Open Policy Agent (Rego policies) or a relationship-based system modelled on Google's Zanzibar paper. Start with plain Go functions; they are faster, typed and testable, and are easy to move behind an interface later:",
    fence(`type Authorizer interface {
	Authorize(ctx context.Context, u User, action Action, resource Resource) error
}`),
    "### Multi-tenant scoping",
    "In multi-tenant SaaS, every query should be scoped by tenant. A useful trick is to make the repository methods take the tenant ID as a required argument (`ListInvoices(ctx, tenantID)`) so forgetting the scope is a compile error rather than a data leak.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
)

type Role string

type Permission string

const (
	DocRead   Permission = "doc:read"
	DocWrite  Permission = "doc:write"
	DocDelete Permission = "doc:delete"
)

var rolePerms = map[Role][]Permission{
	"viewer": {DocRead},
	"editor": {DocRead, DocWrite},
	"admin":  {DocRead, DocWrite, DocDelete},
}

type User struct {
	ID   int
	Role Role
}

func (u User) Can(p Permission) bool { return slices.Contains(rolePerms[u.Role], p) }

type Doc struct {
	ID      string
	OwnerID int
	Title   string
}

var ErrNotFound = errors.New("not found")

// canSee is the ownership policy, used by the service layer.
func canSee(u User, d Doc) bool { return u.Role == "admin" || d.OwnerID == u.ID }

type ctxKey struct{}

// authenticate stands in for the session or JWT middleware.
func authenticate(users map[string]User, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		u, ok := users[r.Header.Get("X-User")]
		if !ok {
			http.Error(w, "unauthorized", http.StatusUnauthorized)
			return
		}
		next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), ctxKey{}, u)))
	})
}

// require is coarse, role-based authorization: may this caller do this kind of thing at all?
func require(p Permission, next http.HandlerFunc) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		u, ok := r.Context().Value(ctxKey{}).(User)
		if !ok || !u.Can(p) {
			http.Error(w, "forbidden", http.StatusForbidden)
			return
		}
		next(w, r)
	})
}

type docs map[string]Doc

// find is fine-grained authorization: may this caller touch this particular document?
func (ds docs) find(u User, id string) (Doc, error) {
	d, ok := ds[id]
	if !ok || !canSee(u, d) {
		return Doc{}, ErrNotFound // don't reveal that someone else's doc exists
	}
	return d, nil
}

func (ds docs) handle(w http.ResponseWriter, r *http.Request) {
	u := r.Context().Value(ctxKey{}).(User)
	d, err := ds.find(u, r.PathValue("id"))
	if err != nil {
		http.Error(w, "not found", http.StatusNotFound)
		return
	}
	switch r.Method {
	case http.MethodGet:
		fmt.Fprint(w, d.Title)
	default:
		w.WriteHeader(http.StatusNoContent)
	}
}

func main() {
	users := map[string]User{
		"ada":  {ID: 1, Role: "editor"},
		"bob":  {ID: 2, Role: "viewer"},
		"root": {ID: 3, Role: "admin"},
	}
	ds := docs{
		"a1": {ID: "a1", OwnerID: 1, Title: "Ada's plan"},
		"b1": {ID: "b1", OwnerID: 2, Title: "Bob's notes"},
	}
	mux := http.NewServeMux()
	mux.Handle("GET /docs/{id}", require(DocRead, ds.handle))
	mux.Handle("PUT /docs/{id}", require(DocWrite, ds.handle))
	mux.Handle("DELETE /docs/{id}", require(DocDelete, ds.handle))
	srv := authenticate(users, mux)

	reqs := []struct{ user, method, path string }{
		{"ada", "GET", "/docs/a1"},
		{"ada", "GET", "/docs/b1"},
		{"bob", "PUT", "/docs/b1"},
		{"ada", "PUT", "/docs/a1"},
		{"ada", "DELETE", "/docs/a1"},
		{"root", "GET", "/docs/b1"},
		{"eve", "GET", "/docs/a1"},
	}
	for _, q := range reqs {
		r := httptest.NewRequest(q.method, q.path, nil)
		r.Header.Set("X-User", q.user)
		w := httptest.NewRecorder()
		srv.ServeHTTP(w, r)
		fmt.Printf("%-4s %-6s %s -> %d %s\\n", q.user, q.method, q.path, w.Code, strings.TrimSpace(w.Body.String()))
	}
}`,
    expectedOutput: `ada  GET    /docs/a1 -> 200 Ada's plan
ada  GET    /docs/b1 -> 404 not found
bob  PUT    /docs/b1 -> 403 forbidden
ada  PUT    /docs/a1 -> 204
ada  DELETE /docs/a1 -> 403 forbidden
root GET    /docs/b1 -> 200 Bob's notes
eve  GET    /docs/a1 -> 401 unauthorized`,
  },
  walkthrough: [
    { lines: [13, 34], text: "Roles map to **permissions** in one table. Handlers never compare role names; they call `u.Can(DocWrite)`. Adding a role means editing `rolePerms` only." },
    { lines: [36, 45], text: "`canSee` is the ownership policy: admins see everything, other users see only their own documents. It is a pure function of the user and the resource." },
    { lines: [47, 59], text: "`authenticate` stands in for real session or JWT middleware. It answers *who*, rejects unknown callers with 401, and stores the `User` in the request context under an unexported key type." },
    { lines: [61, 71], text: "`require` is the coarse, route-level check. A missing user or a role without the permission gets 403 and the handler never runs." },
    { lines: [73, 82], text: "`find` is the fine-grained check. A document that doesn't exist and a document the caller can't see produce the **same** error, so a stranger can't probe which IDs exist." },
    { lines: [84, 97], text: "The handler maps `ErrNotFound` to 404. Because `find` already enforced ownership, every method on this route is protected, not just GET." },
    { lines: [99, 113], text: "Route registration doubles as documentation of who may call what: read, write and delete each need their own permission." },
    { lines: [115, 131], text: "Seven requests through the real handler stack with `httptest`. Note ada's 404 for bob's document (ownership), bob's 403 for PUT (his role lacks `doc:write`), ada's 403 for DELETE (editors can't delete) and eve's 401 (unknown user)." },
  ],
  mistakes: [
    {
      title: 'Insecure direct object reference (IDOR): checking the role but not the owner',
      wrong: `func (s *Service) DeleteInvoice(ctx context.Context, u User, id int64) error {
	if !u.Can(InvoiceDelete) {
		return ErrForbidden
	}
	return s.repo.Delete(ctx, id) // any customer's invoice!
}`,
      right: `func (s *Service) DeleteInvoice(ctx context.Context, u User, id int64) error {
	inv, err := s.repo.Get(ctx, id)
	if err != nil {
		return err
	}
	if err := authorize(u, Delete, inv); err != nil {
		return err
	}
	return s.repo.Delete(ctx, id)
}`,
      explanation: "The role check passes for every customer, so anyone can delete anyone's invoice by changing the ID in the URL. Every operation on a specific resource needs a check that involves **that** resource. Scoping the SQL by owner (`DELETE ... WHERE id = $1 AND customer_id = $2`) is a good second layer.",
    },
    {
      title: 'Hard-coding role names in handlers',
      wrong: `if u.Role == "admin" || u.Role == "editor" {
	// allow edit
}`,
      right: `if u.Can(DocWrite) {
	// allow edit
}`,
      explanation: "Role comparisons get copied into dozens of handlers and drift apart. When a `moderator` role arrives, some handlers get updated and some don't. Check permissions, and keep the role-to-permission mapping in one place.",
    },
    {
      title: 'Using 401 for "logged in but not allowed"',
      wrong: `if !u.Can(DocDelete) {
	http.Error(w, "unauthorized", http.StatusUnauthorized)
	return
}`,
      right: `if !u.Can(DocDelete) {
	http.Error(w, "forbidden", http.StatusForbidden)
	return
}`,
      explanation: "401 tells the client its credentials are missing or invalid, so well-behaved clients log the user out or retry authentication. For an authenticated caller who lacks permission, respond 403 (or 404 to hide the resource).",
    },
    {
      title: 'Trusting authorization data sent by the client',
      wrong: `var req struct {
	Title   string \`json:"title"\`
	OwnerID int64  \`json:"owner_id"\`
}
// ... create the doc with req.OwnerID`,
      right: `u := userFrom(r.Context())
// ... create the doc with u.ID as the owner`,
      explanation: "Owner IDs, roles, tenant IDs and `is_admin` flags come from the authenticated identity on the server, never from the request body or query string. Otherwise any caller can create documents owned by someone else or promote themselves.",
    },
  ],
  bestPractices: [
    "Deny by default: a missing user in the context, an unknown role or an unknown action means \"no\".",
    "Check permissions (`u.Can(DocWrite)`), and keep the role-to-permission table in one place.",
    "Enforce ownership in the service layer, where the resource is loaded, so every entry point is protected.",
    "Return 404 when the caller may not know the resource exists, 403 when they may see it but not change it, and 401 only for missing or bad credentials.",
    "Table-test policy functions with every role and every action, including the \"stranger\" cases.",
  ],
  quiz: [
    {
      kind: 'findbug',
      prompt: 'Every user is authenticated and the route requires `invoice:read`. Click the line that lets one customer read another customer\'s invoice.',
      code: `func (h *Handler) getInvoice(w http.ResponseWriter, r *http.Request) {
	u := userFrom(r.Context())
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		http.Error(w, "bad id", http.StatusBadRequest)
		return
	}
	inv, err := h.repo.Get(r.Context(), id)
	if err != nil {
		http.Error(w, "not found", http.StatusNotFound)
		return
	}
	_ = u
	writeJSON(w, http.StatusOK, inv)
}`,
      bugLines: [8, 13],
      explanation: "The invoice is loaded by ID alone and returned without comparing `inv.CustomerID` with `u.ID` (the user is even explicitly discarded on line 13). Either scope the query (`GetForCustomer(ctx, u.ID, id)`) or call a policy function after loading and respond 404 on failure.",
    },
    {
      kind: 'mcq',
      prompt: 'A logged-in user who is not a member of team X requests `GET /teams/X/salaries`. Which response best avoids leaking information?',
      options: ['401 Unauthorized', '403 Forbidden', '404 Not Found', '500 Internal Server Error'],
      answer: 2,
      explanation: "The caller is authenticated, so 401 is wrong. 403 confirms that team X and its salary data exist. If outsiders shouldn't learn that, respond as if it didn't exist: 404.",
    },
    {
      kind: 'mcq',
      prompt: 'Where should the check "only the author may edit this comment" live?',
      options: [
        'In a middleware that runs before routing',
        'In the service layer, after loading the comment, using a policy function',
        'In the client, by hiding the Edit button',
        'In the database driver',
      ],
      answer: 1,
      explanation: "The check needs the comment's author, which is only known after loading it. Putting it in the service protects every entry point. Hiding the button is UX, not security; middleware runs before the resource is known.",
    },
    {
      kind: 'mcq',
      prompt: 'Why model authorization as `u.Can(perm)` with a role→permissions table rather than `u.Role == "admin"` checks?',
      options: [
        'It is faster at run time',
        'Go forbids comparing strings in handlers',
        'Changing what a role may do touches one table instead of every handler',
        'It removes the need for ownership checks',
      ],
      answer: 2,
      explanation: "Permissions decouple handlers from the set of roles. Ownership checks are still needed: permissions are coarse and say nothing about which specific resources a user may touch.",
    },
  ],
  exercises: [
    {
      id: 'l5-authz-ex1',
      title: 'A document policy function',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Implement `authorize(u User, a Action, d Doc) error` with these rules:",
        "1. Admins may do anything (`nil`).\n2. A user who is neither the owner nor listed in `d.SharedTo` gets `ErrNotFound`, whatever the action (don't reveal the document exists).\n3. The owner and shared users may `Read`.\n4. Only the owner may `Update` or `Delete`; shared users get `ErrForbidden`.",
      ),
      starter: `package main

import (
	"errors"
	"fmt"
)

var (
	ErrNotFound  = errors.New("not found")
	ErrForbidden = errors.New("forbidden")
)

type Action int

const (
	Read Action = iota
	Update
	Delete
)

type User struct {
	ID    int
	Admin bool
}

type Doc struct {
	OwnerID  int
	SharedTo []int // users who may read the doc
}

// authorize decides whether u may perform a on d.
func authorize(u User, a Action, d Doc) error {
	// TODO: admins may do anything.
	// TODO: users who are neither the owner nor in SharedTo get ErrNotFound.
	// TODO: Read is allowed for owner and shared users; Update and Delete
	// only for the owner (others get ErrForbidden).
	return nil
}

func main() {
	d := Doc{OwnerID: 1, SharedTo: []int{2}}
	fmt.Println(authorize(User{ID: 1}, Delete, d))
	fmt.Println(authorize(User{ID: 2}, Read, d))
	fmt.Println(authorize(User{ID: 2}, Update, d))
	fmt.Println(authorize(User{ID: 3}, Read, d))
	fmt.Println(authorize(User{ID: 9, Admin: true}, Delete, d))
}`,
      solution: `package main

import (
	"errors"
	"fmt"
	"slices"
)

var (
	ErrNotFound  = errors.New("not found")
	ErrForbidden = errors.New("forbidden")
)

type Action int

const (
	Read Action = iota
	Update
	Delete
)

type User struct {
	ID    int
	Admin bool
}

type Doc struct {
	OwnerID  int
	SharedTo []int // users who may read the doc
}

// authorize decides whether u may perform a on d.
func authorize(u User, a Action, d Doc) error {
	if u.Admin {
		return nil
	}
	owner := d.OwnerID == u.ID
	if !owner && !slices.Contains(d.SharedTo, u.ID) {
		return ErrNotFound
	}
	if a == Read || owner {
		return nil
	}
	return ErrForbidden
}

func main() {
	d := Doc{OwnerID: 1, SharedTo: []int{2}}
	fmt.Println(authorize(User{ID: 1}, Delete, d))
	fmt.Println(authorize(User{ID: 2}, Read, d))
	fmt.Println(authorize(User{ID: 2}, Update, d))
	fmt.Println(authorize(User{ID: 3}, Read, d))
	fmt.Println(authorize(User{ID: 9, Admin: true}, Delete, d))
}`,
      hints: [
        "Handle the admin case first and return early.",
        "Compute `owner := d.OwnerID == u.ID` and use `slices.Contains(d.SharedTo, u.ID)` for the shared check.",
        "After the visibility check, `Read` or `owner` means allowed; everything else is `ErrForbidden`.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"errors"
	"testing"
)

func TestAuthorize(t *testing.T) {
	d := Doc{OwnerID: 1, SharedTo: []int{2, 4}}
	cases := []struct {
		name string
		u    User
		a    Action
		want error
	}{
		{"owner reads", User{ID: 1}, Read, nil},
		{"owner updates", User{ID: 1}, Update, nil},
		{"owner deletes", User{ID: 1}, Delete, nil},
		{"shared reads", User{ID: 2}, Read, nil},
		{"other shared reads", User{ID: 4}, Read, nil},
		{"shared updates", User{ID: 2}, Update, ErrForbidden},
		{"shared deletes", User{ID: 4}, Delete, ErrForbidden},
		{"stranger reads", User{ID: 3}, Read, ErrNotFound},
		{"stranger deletes", User{ID: 3}, Delete, ErrNotFound},
		{"admin deletes", User{ID: 9, Admin: true}, Delete, nil},
		{"admin reads", User{ID: 9, Admin: true}, Read, nil},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			got := authorize(c.u, c.a, d)
			if !errors.Is(got, c.want) || (c.want == nil && got != nil) {
				t.Errorf("authorize(%+v, %d) = %v, want %v", c.u, c.a, got, c.want)
			}
		})
	}
}` },
      expectedOutputDescription: 'All `TestAuthorize` subtests pass.',
    },
    {
      id: 'l5-authz-ex2',
      title: 'Fix the IDOR',
      kind: 'debug',
      difficulty: 'easy',
      prompt: md(
        "`DELETE /docs/{id}` lets any user delete any document: running the program shows user 2 deleting user 1's doc `a1` with a 204. Fix `DocService.Delete` so only the owner can delete a document. A document the caller doesn't own must behave exactly like a missing one (`ErrNotFound`, which the handler turns into 404).",
      ),
      starter: `package main

import (
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
)

var ErrNotFound = errors.New("not found")

type User struct{ ID int }

type Doc struct {
	ID      string
	OwnerID int
}

type DocService struct {
	docs map[string]Doc
}

// Delete removes a document the caller is allowed to delete.
func (s *DocService) Delete(u User, id string) error {
	if _, ok := s.docs[id]; !ok {
		return ErrNotFound
	}
	delete(s.docs, id)
	return nil
}

// deleteHandler serves DELETE /docs/{id}. The caller's ID arrives in the
// X-User-ID header, standing in for real authentication middleware.
func (s *DocService) deleteHandler(w http.ResponseWriter, r *http.Request) {
	var u User
	fmt.Sscan(r.Header.Get("X-User-ID"), &u.ID)
	if err := s.Delete(u, r.PathValue("id")); err != nil {
		http.Error(w, "not found", http.StatusNotFound)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func main() {
	s := &DocService{docs: map[string]Doc{"a1": {ID: "a1", OwnerID: 1}}}
	mux := http.NewServeMux()
	mux.HandleFunc("DELETE /docs/{id}", s.deleteHandler)

	r := httptest.NewRequest("DELETE", "/docs/a1", nil)
	r.Header.Set("X-User-ID", "2")
	w := httptest.NewRecorder()
	mux.ServeHTTP(w, r)
	fmt.Println("user 2 deletes a1:", w.Code, "docs left:", len(s.docs))
}`,
      solution: `package main

import (
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
)

var ErrNotFound = errors.New("not found")

type User struct{ ID int }

type Doc struct {
	ID      string
	OwnerID int
}

type DocService struct {
	docs map[string]Doc
}

// Delete removes a document the caller is allowed to delete.
func (s *DocService) Delete(u User, id string) error {
	d, ok := s.docs[id]
	if !ok || d.OwnerID != u.ID {
		return ErrNotFound
	}
	delete(s.docs, id)
	return nil
}

// deleteHandler serves DELETE /docs/{id}. The caller's ID arrives in the
// X-User-ID header, standing in for real authentication middleware.
func (s *DocService) deleteHandler(w http.ResponseWriter, r *http.Request) {
	var u User
	fmt.Sscan(r.Header.Get("X-User-ID"), &u.ID)
	if err := s.Delete(u, r.PathValue("id")); err != nil {
		http.Error(w, "not found", http.StatusNotFound)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func main() {
	s := &DocService{docs: map[string]Doc{"a1": {ID: "a1", OwnerID: 1}}}
	mux := http.NewServeMux()
	mux.HandleFunc("DELETE /docs/{id}", s.deleteHandler)

	r := httptest.NewRequest("DELETE", "/docs/a1", nil)
	r.Header.Set("X-User-ID", "2")
	w := httptest.NewRecorder()
	mux.ServeHTTP(w, r)
	fmt.Println("user 2 deletes a1:", w.Code, "docs left:", len(s.docs))
}`,
      hints: [
        "The check belongs in `Delete`, where the document is looked up, not in the handler.",
        "Keep the looked-up value: `d, ok := s.docs[id]`.",
        "Return `ErrNotFound` when `!ok || d.OwnerID != u.ID`.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

func do(s *DocService, user, id string) int {
	mux := http.NewServeMux()
	mux.HandleFunc("DELETE /docs/{id}", s.deleteHandler)
	r := httptest.NewRequest("DELETE", "/docs/"+id, nil)
	r.Header.Set("X-User-ID", user)
	w := httptest.NewRecorder()
	mux.ServeHTTP(w, r)
	return w.Code
}

func TestOnlyOwnerDeletes(t *testing.T) {
	s := &DocService{docs: map[string]Doc{
		"a1": {ID: "a1", OwnerID: 1},
		"b1": {ID: "b1", OwnerID: 2},
	}}
	if code := do(s, "2", "a1"); code != http.StatusNotFound {
		t.Fatalf("user 2 deleting user 1's doc: status %d, want 404", code)
	}
	if _, ok := s.docs["a1"]; !ok {
		t.Fatal("user 2 was able to delete user 1's doc")
	}
	if code := do(s, "1", "a1"); code != http.StatusNoContent {
		t.Fatalf("owner deleting own doc: status %d, want 204", code)
	}
	if _, ok := s.docs["a1"]; ok {
		t.Fatal("owner's delete did not remove the doc")
	}
	if code := do(s, "2", "missing"); code != http.StatusNotFound {
		t.Fatalf("missing doc: status %d, want 404", code)
	}
	if code := do(s, "2", "b1"); code != http.StatusNoContent {
		t.Fatalf("user 2 deleting own doc: status %d, want 204", code)
	}
}` },
      expectedOutputDescription: '`TestOnlyOwnerDeletes` passes: user 2 gets 404 for user 1\'s doc, and owners can delete their own.',
    },
  ],
  summary: [
    'Authentication establishes who the caller is; authorization decides what they may do, on every request.',
    'Map roles to permissions in one table and check permissions, not role names.',
    'Route-level permission checks are coarse; ownership checks need the resource and belong in the service layer.',
    'Use 404 to hide resources the caller may not see, 403 for visible but forbidden actions, 401 only for bad credentials.',
    'Never take owner, tenant or role information from the request body; derive it from the authenticated identity.',
  ],
  furtherReading: [
    { title: 'OWASP Top 10: A01 Broken Access Control', url: 'https://owasp.org/Top10/A01_2021-Broken_Access_Control/', kind: 'official' },
    { title: 'OWASP Authorization Cheat Sheet', url: 'https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html', kind: 'official' },
    { title: 'RFC 9110: 403 Forbidden and 404 Not Found', url: 'https://www.rfc-editor.org/rfc/rfc9110#name-403-forbidden', kind: 'spec' },
    { title: 'Package net/http: Request.PathValue', url: 'https://pkg.go.dev/net/http#Request.PathValue', kind: 'package' },
  ],
  glossary: ['middleware', 'context', 'http-handler', 'sd-rbac', 'sd-bola', 'path-value'],
  thinking: {
    model:
      'Authorization is a question asked about three things at once: this subject, this action, this specific resource. A role check answers only the first two; the bug class that hurts most (IDOR) lives in forgetting the third.',
    questions: [
      'Who is the caller, according to the authenticated identity rather than the request body?',
      'What action are they attempting, as a named permission?',
      'Which specific resource, and who owns it or which tenant does it belong to?',
      'Should a caller who may not see it learn that it exists (404 vs 403)?',
      'Where is this check enforced, and can any other path reach the data without it?',
    ],
    approach: [
      'Define permissions as verbs on resource types and map roles to sets of them in one place.',
      'Check coarse permissions at the route; check ownership in the service, where the resource is loaded.',
      'Scope queries by owner or tenant (WHERE owner_id = $1) so other people\'s rows are never fetched.',
      'Take owner, tenant and role only from the authenticated identity, never from input.',
      'Write tests where user A tries to read, change and delete user B\'s resources by ID.',
    ],
    rulesOfThumb: [
      'Check permissions, not role names; roles change, permissions are what code needs.',
      'Deny by default: a missing rule should mean no access.',
      'Prefer 404 for resources the caller should not know about; 403 when existence is not secret.',
    ],
    misconceptions: [
      {
        myth: 'If the route requires login, the data behind it is protected.',
        reality: 'Any logged-in user can change an ID in the URL; without an ownership check they read other users\' data.',
      },
    ],
    models: ['think-like-an-attacker', 'invariants-first', 'boundaries-and-contracts'],
  },
}
