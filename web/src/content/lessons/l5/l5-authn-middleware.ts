import type { Lesson } from '../../../types/content.ts'
import { fence, go, md } from './md-l5a.ts'

export const lesson: Lesson = {
  id: 'l5-authn-middleware',
  moduleId: 'l5-m09-authentication',
  title: 'Authentication middleware',
  minutes: 12,
  glossary: ['middleware', 'request-context', 'context', 'http-handler'],
  objectives: [
    'Resolve the caller once per request in middleware and store it in the context',
    'Use an unexported context key type with typed accessor functions',
    'Separate "identify if possible" from "require a user" so public and private routes share one stack',
    'Support several credential types (session cookie, bearer token) behind one interface',
  ],
  skills: ['backend', 'security'],
  intro: md(
    "Every protected handler needs to know who is calling. Parsing the cookie or token, looking up the session and loading the user in each handler would be repetitive and easy to get subtly wrong. Instead, an **authentication middleware** does it once, early in the chain, and passes the result down in `r.Context()`.",
    "A clean design splits the job in two. `authenticate` *identifies* the caller if credentials are present (and rejects credentials that are present but invalid). `requireUser` *enforces* that a caller was identified, answering 401 otherwise. Public routes use only the first; private routes add the second. Handlers then call a typed accessor, `UserFrom(ctx)`, and never touch cookies or headers themselves.",
  ),
  analogy: md(
    "At a conference, registration checks your ID once and gives you a badge (authenticate). After that, each room's door staff only glance at the badge (requireUser), and speakers can read your name from it (UserFrom). Nobody re-checks your passport at every session, and the badge format is the same whether you registered online or at the desk.",
  ),
  visual: {
    spec: {
      kind: 'http',
      props: {
        routes: ['GET /news', 'GET /me'],
        middleware: ['logging', 'auth'],
        withDB: false,
        auth: 'identify',
        protected: ['GET /me'],
      },
    },
    caption: md(
      "Send `GET /news` and `GET /me` with each credential. **None**: `authenticate` calls `next` unchanged, so `/news` answers as a guest and `requireUser` stops `/me` with 401 `login required` and a `WWW-Authenticate: Bearer` challenge. **Bearer expired**: `authenticate` answers 401 `invalid credentials` itself, even on the public `/news`; the mux never runs and `logging` still records the request on the way out. **Bearer s-ada**: `authenticate` stores Ada in a derived context and passes `r.WithContext(ctx)` on, so `UserFrom(r.Context())` finds her in both handlers.",
    ),
  },
  internals: md(
    "### Context keys and accessors",
    fence(`type userCtxKey struct{}

func WithUser(ctx context.Context, u *User) context.Context {
	return context.WithValue(ctx, userCtxKey{}, u)
}

func UserFrom(ctx context.Context) (*User, bool) {
	u, ok := ctx.Value(userCtxKey{}).(*User)
	return u, ok && u != nil
}`),
    "The key type is unexported, so only this package can set or read the value, and its type is enforced by the accessors. `context.WithValue` returns a **new** context; pass `r.WithContext(ctx)` to `next`. Lookups walk the chain of parent contexts, which is cheap for the handful of values a request carries.",
    "### Identify vs require",
    "- **No credentials**: `authenticate` calls `next` unchanged (anonymous). `requireUser` then answers 401 on protected routes.\n- **Invalid or expired credentials**: answer 401 immediately, even on public routes. Silently treating a bad token as anonymous hides client bugs and expired sessions.\n- **The check itself failed** (session store down, database timeout): that's a server error, so answer 500 or 503, not 401. Otherwise an outage logs every user out and clients throw away valid tokens.\n\nEvery 401 must carry a `WWW-Authenticate` header naming the scheme (RFC 9110, section 15.5.2), e.g. `WWW-Authenticate: Bearer`.\n- **Valid credentials**: attach the user and call `next`.",
    "### One interface, several credential types",
    "Browsers send a session cookie; API clients send `Authorization: Bearer`. Define `type Authenticator interface { Authenticate(r *http.Request) (*User, error) }` and try implementations in order, or pick by which credential is present. The rest of the app only sees `*User`.",
    "### Where it sits in the chain",
    "After request ID, logging and recovery (so failures are logged and panics in the session store are caught), before authorization and the router. Add the user ID to the request's log attributes once known, so access logs show who made each call.",
  ),
  deepDive: md(
    "### Don't put the whole world in the context",
    "Context values are for request-scoped data that crosses API boundaries: the user, request ID, trace span. Dependencies like the database or logger belong in struct fields, set up in `main`. A handler that pulls its DB from the context hides a dependency and makes tests guess what to inject.",
    "### Caching the user",
    "Loading the user from the database on every request costs one query. For hot paths, cache sessions in Redis or in memory with a short TTL, accepting that revocations take up to that TTL to apply. Signed tokens (next module) avoid the lookup entirely and pay for it with harder revocation.",
  ),
  example: {
    runnable: true,
    code: go`
package main

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
)

type User struct {
	ID   int
	Name string
}

type userCtxKey struct{}

func UserFrom(ctx context.Context) (*User, bool) {
	u, ok := ctx.Value(userCtxKey{}).(*User)
	return u, ok && u != nil
}

var errBadCredentials = errors.New("invalid credentials")

// sessions stands in for a session store or token verifier.
var sessions = map[string]*User{"s-ada": {1, "Ada"}}

func authenticate(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		token, found := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
		if !found {
			next.ServeHTTP(w, r) // anonymous
			return
		}
		u, ok := sessions[token]
		if !ok {
			w.Header().Set("WWW-Authenticate", ´Bearer error="invalid_token"´)
			http.Error(w, errBadCredentials.Error(), http.StatusUnauthorized)
			return
		}
		ctx := context.WithValue(r.Context(), userCtxKey{}, u)
		next.ServeHTTP(w, r.WithContext(ctx))
	})
}

func requireUser(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if _, ok := UserFrom(r.Context()); !ok {
			w.Header().Set("WWW-Authenticate", "Bearer")
			http.Error(w, "login required", http.StatusUnauthorized)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func main() {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /news", func(w http.ResponseWriter, r *http.Request) {
		if u, ok := UserFrom(r.Context()); ok {
			fmt.Fprintf(w, "news for %s", u.Name)
			return
		}
		fmt.Fprint(w, "news for guests")
	})
	mux.Handle("GET /me", requireUser(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		u, _ := UserFrom(r.Context())
		fmt.Fprintf(w, "you are #%d %s", u.ID, u.Name)
	})))
	h := authenticate(mux)

	for _, c := range []struct{ path, auth string }{
		{"/news", ""}, {"/news", "Bearer s-ada"}, {"/me", ""}, {"/me", "Bearer s-ada"}, {"/news", "Bearer expired"},
	} {
		req := httptest.NewRequest("GET", c.path, nil)
		if c.auth != "" {
			req.Header.Set("Authorization", c.auth)
		}
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		fmt.Printf("%-5s %-14q %d %s\n", c.path, c.auth, rec.Code, strings.TrimSpace(rec.Body.String()))
	}
}
`,
    expectedOutput: `/news ""             200 news for guests
/news "Bearer s-ada" 200 news for Ada
/me   ""             401 login required
/me   "Bearer s-ada" 200 you are #1 Ada
/news "Bearer expired" 401 invalid credentials`,
  },
  walkthrough: [
    { lines: [17, 22], text: "The unexported key type and a typed accessor. The `u != nil` check also guards against someone storing a nil `*User`." },
    { lines: [27, 27], text: "A map stands in for the session store or token verifier. Real code would call an `Authenticator` interface here." },
    { lines: [29, 45], text: "`authenticate` identifies: no credentials means anonymous and continue; credentials that don't verify mean an immediate 401 (with a `WWW-Authenticate` challenge; the `invalid_token` error code comes from RFC 6750, the Bearer token spec); valid credentials put the user into a derived context." },
    { lines: [47, 56], text: "`requireUser` enforces: if no user is in the context, 401 with a `WWW-Authenticate` challenge. It never parses credentials itself." },
    { lines: [58, 71], text: "`/news` works for everyone but personalizes when a user is present. `/me` wraps its handler with `requireUser`. `authenticate` wraps the whole mux so every route gets identification." },
    { lines: [73, 83], text: "Guests and users both read news; only users see `/me`; a bad token is rejected even on the public route." },
  ],
  mistakes: [
    {
      title: 'Treating invalid credentials as anonymous',
      wrong: go`
u, err := auth.Authenticate(r)
if err != nil {
	next.ServeHTTP(w, r) // bad token? just carry on as a guest
	return
}`,
      right: go`
u, err := auth.Authenticate(r)
if errors.Is(err, ErrNoCredentials) {
	next.ServeHTTP(w, r) // genuinely anonymous
	return
}
if err != nil {
	w.Header().Set("WWW-Authenticate", "Bearer")
	http.Error(w, "invalid credentials", http.StatusUnauthorized)
	return
}`,
      explanation: "A client with an expired token gets confusing \"guest\" responses instead of a 401 that would trigger a re-login or token refresh. Distinguish \"no credentials\" from \"bad credentials\".",
    },
    {
      title: 'Exported or string context keys',
      wrong: go`
ctx := context.WithValue(r.Context(), "user", u)
// elsewhere:
u := r.Context().Value("user").(*User) // panics if absent or another package used "user"`,
      right: go`
u, ok := UserFrom(r.Context())
if !ok {
	// handle anonymous
}`,
      explanation: "String keys can collide across packages, and an unchecked type assertion panics when the value is missing. A private key type plus a comma-ok accessor makes both impossible.",
    },
    {
      title: 'Parsing credentials in every handler',
      explanation: "Copy-pasted token parsing drifts: one handler forgets to check expiry, another accepts a query-string token. Centralize identification in one middleware so there is exactly one implementation to audit and fix.",
    },
  ],
  bestPractices: [
    "Identify the caller once in middleware; handlers only call `UserFrom(r.Context())`.",
    "Use an unexported context key type and comma-ok accessors.",
    "Split identification (`authenticate`) from enforcement (`requireUser`) so public and private routes share one stack.",
    "Reject present-but-invalid credentials with 401 instead of downgrading to anonymous.",
    "Hide credential formats behind an `Authenticator` interface so cookies and tokens yield the same `*User`.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'What does this print?',
      code: go`
package main

import (
	"context"
	"fmt"
)

type key struct{}
type otherKey struct{}

func main() {
	ctx := context.WithValue(context.Background(), key{}, "ada")
	child := context.WithValue(ctx, otherKey{}, 42)
	fmt.Println(child.Value(key{}), child.Value(otherKey{}))
	fmt.Println(ctx.Value(otherKey{}))
	s, ok := ctx.Value(otherKey{}).(string)
	fmt.Printf("%q %v\n", s, ok)
}
`,
      answer: `ada 42
<nil>
"" false`,
      explanation: "A child context sees its parents' values; a parent never sees values added below it. The comma-ok assertion on a missing value yields the zero value and false instead of panicking.",
    },
    {
      kind: 'mcq',
      prompt: 'A request to a **public** route carries an expired session token. What should the authentication middleware do?',
      options: [
        'Treat the request as anonymous and continue',
        'Respond 401 so the client knows to re-authenticate',
        'Respond 403',
        'Extend the session automatically',
      ],
      answer: 1,
      explanation: "Credentials were presented and are invalid; telling the client (401) lets it refresh or re-login. Anonymous access is for requests with no credentials at all.",
    },
    {
      kind: 'findbug',
      prompt: 'Handlers behind this middleware never find a user. Click the buggy line.',
      code: go`
func authenticate(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		u, err := verify(r)
		if err != nil {
			http.Error(w, "unauthorized", http.StatusUnauthorized)
			return
		}
		ctx := context.WithValue(r.Context(), userCtxKey{}, u)
		_ = ctx
		next.ServeHTTP(w, r)
	})
}`,
      bugLines: [10],
      explanation: "The new context is created but the original request is passed on. `WithValue` doesn't modify `r`; call `next.ServeHTTP(w, r.WithContext(ctx))`.",
    },
  ],
  exercises: [
    {
      id: 'l5-authn-middleware-ex1',
      title: 'Identify, require, read',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Using the given `Authenticator` interface, implement:",
        "- `authenticate(a Authenticator) func(http.Handler) http.Handler`: call `a.Authenticate(r)`. If it returns `ErrNoCredentials`, continue anonymously. Any other error → **401**. On success, store the user in the context and continue.\n- `requireUser(next http.Handler) http.Handler`: **401** if no user is in the context.\n- `UserFrom(ctx) (*User, bool)`.",
        "Use an unexported key type.",
      ),
      starter: go`
package main

import (
	"context"
	"errors"
	"fmt"
	"net/http"
)

type User struct{ Name string }

var ErrNoCredentials = errors.New("no credentials")

type Authenticator interface {
	Authenticate(r *http.Request) (*User, error)
}

func authenticate(a Authenticator) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return next // TODO
	}
}

func requireUser(next http.Handler) http.Handler {
	return next // TODO
}

func UserFrom(ctx context.Context) (*User, bool) {
	return nil, false // TODO
}

func main() {
	fmt.Println(UserFrom(context.Background()))
}
`,
      solution: go`
package main

import (
	"context"
	"errors"
	"fmt"
	"net/http"
)

type User struct{ Name string }

var ErrNoCredentials = errors.New("no credentials")

type Authenticator interface {
	Authenticate(r *http.Request) (*User, error)
}

type userKey struct{}

func authenticate(a Authenticator) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			u, err := a.Authenticate(r)
			if errors.Is(err, ErrNoCredentials) {
				next.ServeHTTP(w, r)
				return
			}
			if err != nil {
				w.Header().Set("WWW-Authenticate", "Bearer")
				http.Error(w, "invalid credentials", http.StatusUnauthorized)
				return
			}
			next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), userKey{}, u)))
		})
	}
}

func requireUser(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if _, ok := UserFrom(r.Context()); !ok {
			w.Header().Set("WWW-Authenticate", "Bearer")
			http.Error(w, "login required", http.StatusUnauthorized)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func UserFrom(ctx context.Context) (*User, bool) {
	u, ok := ctx.Value(userKey{}).(*User)
	return u, ok && u != nil
}

func main() {
	fmt.Println(UserFrom(context.Background()))
}
`,
      hints: [
        "Declare `type userKey struct{}` and use `context.WithValue(r.Context(), userKey{}, u)`.",
        "Check `errors.Is(err, ErrNoCredentials)` before the generic `err != nil` branch.",
        "`UserFrom` uses the comma-ok type assertion `ctx.Value(userKey{}).(*User)`.",
      ],
      check: {
        type: 'test',
        testCode: go`
package main

import (
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"
)

type fakeAuth struct{}

func (fakeAuth) Authenticate(r *http.Request) (*User, error) {
	switch r.Header.Get("Authorization") {
	case "":
		return nil, ErrNoCredentials
	case "good":
		return &User{Name: "ada"}, nil
	default:
		return nil, errors.New("expired")
	}
}

func app() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /public", func(w http.ResponseWriter, r *http.Request) {
		if u, ok := UserFrom(r.Context()); ok {
			fmt.Fprint(w, "hi ", u.Name)
			return
		}
		fmt.Fprint(w, "hi guest")
	})
	mux.Handle("GET /private", requireUser(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		u, _ := UserFrom(r.Context())
		fmt.Fprint(w, "secret for ", u.Name)
	})))
	return authenticate(fakeAuth{})(mux)
}

func TestFlows(t *testing.T) {
	cases := []struct {
		path, auth string
		code       int
		body       string
	}{
		{"/public", "", 200, "hi guest"},
		{"/public", "good", 200, "hi ada"},
		{"/private", "good", 200, "secret for ada"},
	}
	for _, c := range cases {
		req := httptest.NewRequest("GET", c.path, nil)
		if c.auth != "" {
			req.Header.Set("Authorization", c.auth)
		}
		rec := httptest.NewRecorder()
		app().ServeHTTP(rec, req)
		if rec.Code != c.code || rec.Body.String() != c.body {
			t.Errorf("%s auth=%q: got %d %q, want %d %q", c.path, c.auth, rec.Code, rec.Body.String(), c.code, c.body)
		}
	}
}

func TestRejections(t *testing.T) {
	for _, c := range []struct{ path, auth string }{{"/private", ""}, {"/public", "bad"}, {"/private", "bad"}} {
		req := httptest.NewRequest("GET", c.path, nil)
		if c.auth != "" {
			req.Header.Set("Authorization", c.auth)
		}
		rec := httptest.NewRecorder()
		app().ServeHTTP(rec, req)
		if rec.Code != 401 {
			t.Errorf("%s auth=%q: status %d, want 401", c.path, c.auth, rec.Code)
		}
	}
}
`,
      },
      expectedOutputDescription: 'Guests reach public routes, users reach private ones, and missing or invalid credentials on protected or credentialed requests get 401.',
    },
  ],
  summary: [
    'Identify the caller once in middleware and pass it down with context.WithValue and r.WithContext.',
    'Use an unexported key type and comma-ok accessors like UserFrom(ctx).',
    'authenticate identifies (anonymous if no credentials, 401 if invalid); requireUser enforces.',
    'Hide cookie vs token differences behind an Authenticator interface.',
    'Keep dependencies in structs; reserve context values for request-scoped data.',
  ],
  furtherReading: [
    { title: 'context: WithValue', url: 'https://pkg.go.dev/context#WithValue', kind: 'package' },
    { title: 'net/http: Request.WithContext', url: 'https://pkg.go.dev/net/http#Request.WithContext', kind: 'package' },
    { title: 'Go Concurrency Patterns: Context (Go blog)', url: 'https://go.dev/blog/context', kind: 'blog' },
  ],
  thinking: {
    model:
      'Identify the caller once, at the edge, and hand everyone downstream a trusted answer in the context. Keep two questions apart: "who is this, if anyone?" (every request) and "must this be a logged-in user?" (only some routes).',
    questions: [
      'Where in the chain is the caller identified, and is it exactly once?',
      'What happens with no credentials, versus wrong or expired credentials?',
      'Which routes are public, and which require a user?',
      'How do handlers read the identity, and can another package forge it?',
      'If I add a new credential type tomorrow, how much code changes?',
    ],
    approach: [
      'Write one authenticate middleware that reads any supported credential and stores the result (or anonymous) in the context.',
      'Make invalid credentials a 401, never a silent downgrade to anonymous.',
      'Add a separate requireUser wrapper for private routes.',
      'Expose the identity only through typed accessors on an unexported key type.',
      'Put each credential type behind a small Authenticator interface so they can be tried in turn.',
    ],
    rulesOfThumb: [
      'Handlers should never parse cookies or Authorization headers themselves.',
      'Context values are for request-scoped facts like the caller; databases and loggers go in struct fields.',
      'Test the three cases for each route: no credentials, bad credentials, good credentials.',
    ],
    misconceptions: [
      {
        myth: 'Treating a bad token as anonymous is the friendly choice.',
        reality: 'It hides attacks and client bugs, and can expose public-tier behaviour to a caller who meant to be someone else; return 401.',
      },
    ],
    models: ['boundaries-and-contracts', 'think-like-an-attacker', 'follow-one-request'],
  },
}
